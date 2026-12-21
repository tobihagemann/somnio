import { describe, expect, it } from 'vitest';
import { Departures } from '../src/world/departures.ts';
import { NO_TRANSIENT } from '../src/world/spaceActor.ts';
import type { PlayerTransient } from '../src/world/spaceActor.ts';

function ledger() {
  const clock = { ms: 0 };
  return { clock, departures: new Departures(() => clock.ms) };
}

describe('Departures', () => {
  it('gives a returning dreamer their timers shortened by the time away, none below nothing', () => {
    const { clock, departures } = ledger();
    departures.leave('dreamer', {
      ...NO_TRANSIENT,
      globalSeconds: 0.75,
      swapSeconds: 4,
      pushSeconds: 0.25,
      followSeconds: 3,
      swingSeconds: 1,
      mendSeconds: 0.875,
    });
    clock.ms = 500;
    expect(departures.takeReturning('dreamer')).toEqual({
      ...NO_TRANSIENT,
      globalSeconds: 0.25,
      swapSeconds: 3.5,
      pushSeconds: 0,
      followSeconds: 2.5,
      swingSeconds: 0.5,
      mendSeconds: 0.375,
      awaySeconds: 0.5,
    });
  });

  it('gives a returning dreamer who left sheathed their hands drawn', () => {
    const { departures } = ledger();
    departures.leave('dreamer', { ...NO_TRANSIENT, sheathed: true, swingSeconds: 1 });
    expect(departures.takeReturning('dreamer').sheathed).toBe(false);
  });

  it('starts a returning dreamer at placement revision 0, since a new connection reports from it', () => {
    const { departures } = ledger();
    departures.leave('dreamer', { ...NO_TRANSIENT, placementRevision: 5, swingSeconds: 1 });
    expect(departures.takeReturning('dreamer').placementRevision).toBe(0);
  });

  it('forgets, at a later departure, a dreamer who would come back as a first join would', () => {
    const { clock, departures } = ledger();
    departures.leave('settled', { ...NO_TRANSIENT, swingSeconds: 1 });
    departures.leave('waiting', { ...NO_TRANSIENT, swingSeconds: 2 });
    clock.ms = 1500;
    departures.leave('other', NO_TRANSIENT);
    expect(departures.takeReturning('settled')).toEqual(NO_TRANSIENT);
    expect(departures.takeReturning('waiting')).toEqual({ ...NO_TRANSIENT, swingSeconds: 0.5, awaySeconds: 1.5 });
  });

  /** Each leaves one thing running for 2 s or more: what a first join would not have. */
  const stillRunning: [string, Partial<PlayerTransient>][] = [
    ['an effect', { effects: [{ effectId: 'warded', seconds: 2, sourceId: 'healer', rank: 1, shield: 12 }] }],
    ['a cooldown', { cooldowns: [{ abilityId: 'brace', seconds: 2 }] }],
    ['the global cooldown', { globalSeconds: 2 }],
    ['a swap cooldown', { swapSeconds: 2 }],
    ['a push cooldown', { pushSeconds: 2 }],
    ['a follow cooldown', { followSeconds: 2 }],
    ['the touch', { mendSeconds: 2 }],
    ['a spent allowance', { allowance: 0 }],
  ];

  it.each(stillRunning)('keeps, through a later departure, a dreamer who left %s running', (_, running) => {
    const { clock, departures } = ledger();
    departures.leave('dreamer', { ...NO_TRANSIENT, ...running });
    clock.ms = 1500;
    departures.leave('other', NO_TRANSIENT);
    expect(departures.takeReturning('dreamer').awaySeconds).toBe(1.5);
  });

  it('gives a dreamer who left wounded or fallen their wounds and the level that felled them back, however long away', () => {
    const { clock, departures } = ledger();
    const left = { ...NO_TRANSIENT, wounds: { health: 9, level: 2 }, felledLevel: 2 };
    departures.leave('dreamer', left);
    clock.ms = 3_600_000;
    departures.leave('other', NO_TRANSIENT);
    expect(departures.takeReturning('dreamer')).toEqual({ ...left, awaySeconds: 3600 });
  });

  /** The time away refills a spent allowance in 2 s, as `attach` refills it, and not before. */
  it.each([['a spent allowance', { allowance: 0 }, 2000]] as const)(
    'forgets a dreamer who left %s only once the time away has refilled it',
    (_, spent, refilledMs) => {
      const { clock, departures } = ledger();
      departures.leave('early', { ...NO_TRANSIENT, ...spent });
      clock.ms = refilledMs - 100;
      departures.leave('other', NO_TRANSIENT);
      expect(departures.takeReturning('early').awaySeconds).toBe((refilledMs - 100) / 1000);
      departures.leave('late', { ...NO_TRANSIENT, ...spent });
      clock.ms += refilledMs + 100;
      departures.leave('other', NO_TRANSIENT);
      expect(departures.takeReturning('late')).toEqual(NO_TRANSIENT);
    },
  );
});
