import { NO_TRANSIENT, settledAfterSeconds } from './spaceActor.ts';
import type { PlayerTransient } from './spaceActor.ts';

interface Departure {
  transient: PlayerTransient;
  leftAt: number;
  /** When the dreamer would come back as a first join would, so the entry can go. */
  settledAt: number;
}

/**
 * What each dreamer carried as they left the world, by character id, so a reconnect resumes it
 * rather than starting afresh. One ledger serves every space. An entry goes when its dreamer
 * returns, when the character is deleted, or at the first departure after its dreamer would come
 * back as a first join would. One who left wounded or fallen never would, so their entry stays
 * until they return or are deleted. A restart forgets them all.
 */
export class Departures {
  private readonly byCharacter = new Map<string, Departure>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  leave(characterId: string, transient: PlayerTransient): void {
    const now = this.now();
    for (const [settled, departure] of this.byCharacter) if (departure.settledAt <= now) this.byCharacter.delete(settled);
    this.byCharacter.set(characterId, { transient, leftAt: now, settledAt: now + settledAfterSeconds(transient) * 1000 });
  }

  /** Drops what the character carried as they left, as when the character is deleted and so never returns. */
  forget(characterId: string): void {
    this.byCharacter.delete(characterId);
  }

  /**
   * What the dreamer left with, run on by the time away: every timer and effect is that much
   * shorter, and one run out is gone. A heal over time keeps when it next gives health, counted
   * from the return, so no tick that fell due while away is paid. The allowance refills on arrival
   * by `awaySeconds`. Their hands come back drawn. Their placement revision starts
   * at 0, since no report from the old connection reaches the new one. Their wounds and the level
   * of the nightmare that felled them come back as they left, since nothing heals or raises them
   * away.
   */
  takeReturning(characterId: string): PlayerTransient {
    const departure = this.byCharacter.get(characterId);
    if (departure === undefined) return NO_TRANSIENT;
    this.byCharacter.delete(characterId);
    const { transient } = departure;
    const away = (this.now() - departure.leftAt) / 1000;
    const left = (seconds: number): number => Math.max(0, seconds - away);
    return {
      effects: transient.effects.flatMap((held) => (held.seconds > away ? [{ ...held, seconds: held.seconds - away }] : [])),
      globalSeconds: left(transient.globalSeconds),
      cooldowns: transient.cooldowns.flatMap((cooldown) => (cooldown.seconds > away ? [{ ...cooldown, seconds: cooldown.seconds - away }] : [])),
      talentCooldowns: transient.talentCooldowns.flatMap((cooldown) => (cooldown.seconds > away ? [{ ...cooldown, seconds: cooldown.seconds - away }] : [])),
      swapSeconds: left(transient.swapSeconds),
      pushSeconds: left(transient.pushSeconds),
      followSeconds: left(transient.followSeconds),
      swingSeconds: left(transient.swingSeconds),
      mendSeconds: left(transient.mendSeconds),
      allowance: transient.allowance,
      awaySeconds: away,
      sheathed: false,
      placementRevision: 0,
      wounds: transient.wounds,
      felledLevel: transient.felledLevel,
    };
  }
}
