import { describe, expect, it } from 'vitest';
import { ROLES, SPECS } from '@somnio/protocol';
import { SPEC_LEVEL } from '@somnio/core';
import { median } from '../scripts/balance/bands.ts';
import { BALANCE_TARGETS, TIMING_FIGHTS, isWithin } from '../scripts/balance/targets.ts';
import { buildOf, simulateBossFights } from './support/balance.ts';
import type { BuildLevel, Conduct, Member } from './support/balance.ts';

/**
 * What the Sunmane is held to in his cave, by dreamers who come in at its door and play his real moves:
 * those who lure his charges into his pillars and step out of his roar, those who ignore his warnings,
 * and those who step out but never turn from him.
 */

/** How long a fight may take: a minute longer than one alone should, and long enough for a Healer who leads him into no rock to bring him to half. */
const LIMIT_SECONDS = { heeds: 300, ignores: 300, lockedOn: 600 } as const satisfies Partial<Record<Conduct, number>>;
/** How many fights show that one who plays him badly does not win: each of them, alike but for its rolls. */
const BADLY_PLAYED_FIGHTS = 4;
/** The levels a dreamer comes to him at: the one of his lair's mouth, and his own. */
const LEVELS = [8, 9] as const satisfies readonly BuildLevel[];

const ALONE: readonly (readonly [string, BuildLevel, readonly Member[]])[] = [
  ...LEVELS.flatMap((level) => ROLES.map((role) => [`a ${role} of level ${level}`, level, [role]] as const)),
  ...SPECS.map((spec) => [`a ${spec} of level ${SPEC_LEVEL}`, SPEC_LEVEL, [spec]] as const),
];

function fightsOf(level: BuildLevel, party: readonly Member[], conduct: keyof typeof LIMIT_SECONDS) {
  const fights = simulateBossFights(
    'sunmane',
    party.map((member) => buildOf(member, level)),
    { fights: conduct === 'heeds' ? TIMING_FIGHTS : BADLY_PLAYED_FIGHTS, conduct, limitSeconds: LIMIT_SECONDS[conduct] },
  );
  const share = (counts: (fight: (typeof fights)[number]) => boolean): number => fights.filter(counts).length / fights.length;
  return {
    wonShare: share(({ outcome }) => outcome === 'won'),
    luredShare: share(({ moments }) => moments.includes('crash')),
    halvedShare: share(({ moments }) => moments.includes('rouse')),
    seconds: median(fights.map(({ seconds }) => seconds)),
  };
}

describe('the Sunmane', () => {
  it.each(ALONE)('is won against alone by one who heeds his warnings and lures him: %s', { timeout: 60_000 }, (_who, level, party) => {
    const { wonShare, luredShare, seconds } = fightsOf(level, party, 'heeds');
    expect(isWithin(BALANCE_TARGETS.wonAlone, wonShare), `${wonShare} won`).toBe(true);
    expect(luredShare).toBe(1);
    expect(seconds).toBeLessThanOrEqual(BALANCE_TARGETS.bossAlone.max);
    // A dreamer already on a path is past his level, and may be quicker.
    if (level < SPEC_LEVEL) expect(isWithin(BALANCE_TARGETS.bossAlone, seconds), `${seconds.toFixed(0)} s`).toBe(true);
  });

  it.each(LEVELS)('is won against by three of level %i together within their time', { timeout: 60_000 }, (level) => {
    const { wonShare, seconds } = fightsOf(level, ROLES, 'heeds');
    expect(wonShare).toBe(1);
    expect(isWithin(BALANCE_TARGETS.bossTogether, seconds), `${seconds.toFixed(0)} s`).toBe(true);
  });

  it.each([[['fighter-tank', 'healer-mender', 'mystic-shadow']], [['fighter-blades', 'healer-warden', 'mystic-summoner']]] as const)(
    'is won against sooner by three on a path, who are past his level: %j',
    { timeout: 60_000 },
    (party) => {
      const { wonShare, seconds } = fightsOf(SPEC_LEVEL, party, 'heeds');
      expect(wonShare).toBe(1);
      expect(seconds).toBeLessThan(BALANCE_TARGETS.bossTogether.min);
    },
  );

  it.each(ALONE)('is never won against alone by one who ignores his warnings: %s', { timeout: 60_000 }, (_who, level, party) => {
    expect(fightsOf(level, party, 'ignores').wonShare).toBe(0);
  });

  it.each(ALONE.filter(([, level]) => level < SPEC_LEVEL))(
    'lets one who only backs away, never turning from him, through his first half and not his second: %s',
    { timeout: 60_000 },
    (_who, level, party) => {
      const { wonShare, halvedShare } = fightsOf(level, party, 'lockedOn');
      expect(halvedShare).toBe(1);
      expect(wonShare).toBeLessThan(0.5);
    },
  );
});
