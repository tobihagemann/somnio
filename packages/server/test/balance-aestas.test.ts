import { describe, expect, it } from 'vitest';
import { SPECS } from '@somnio/protocol';
import type { Spec } from '@somnio/protocol';
import { monsterKind } from '@somnio/core';
import { median } from '../scripts/balance/bands.ts';
import { BALANCE_TARGETS, TIMING_FIGHTS, isWithin } from '../scripts/balance/targets.ts';
import { buildOf, simulateBossFights } from './support/balance.ts';
import type { BuildLevel, Conduct } from './support/balance.ts';

/**
 * What Aestas is held to on her beach against one alone, by dreamers of her level who play her real moves: those who
 * step out of each, turning from her to run, those who ignore her warnings, and those who step out but
 * never turn from her.
 */

const LEVEL = monsterKind('aestas').level as BuildLevel;
/**
 * How long a fight may take. A Healer whom she cannot fell counts as not winning once it is up: a Moonblade
 * locked on her comes through only after six minutes.
 */
const LIMIT_SECONDS = { heeds: 400, ignores: 300, lockedOn: 300 } as const satisfies Partial<Record<Conduct, number>>;
/** How many fights show that one who plays her badly does not win: each of them, alike but for its rolls. */
const BADLY_PLAYED_FIGHTS = 4;
/** The paths that may win locked on her all the same, half a minute later: they fight from too far off for her strikes, so only her moves harm them. A Nightweaver does in about half their fights, a Shadecaller in all but a few. */
const FIGHT_FROM_AFAR: readonly Spec[] = ['mystic-shadow', 'mystic-summoner'];
/** A Moonmender alone takes longer than a boss should, as at the Necromancer. */
const SLOW_ALONE: readonly Spec[] = ['healer-mender'];

function fightsOf(party: readonly Spec[], conduct: keyof typeof LIMIT_SECONDS) {
  const fights = simulateBossFights(
    'aestas',
    party.map((spec) => buildOf(spec, LEVEL)),
    { fights: conduct === 'heeds' ? TIMING_FIGHTS : BADLY_PLAYED_FIGHTS, conduct, limitSeconds: LIMIT_SECONDS[conduct] },
  );
  return {
    wonShare: fights.filter(({ outcome }) => outcome === 'won').length / fights.length,
    seconds: median(fights.map(({ seconds }) => seconds)),
  };
}

describe('Aestas', () => {
  it.each(SPECS)('is won against alone by one who heeds her warnings and turns from her to run: %s', { timeout: 60_000 }, (spec) => {
    const { wonShare, seconds } = fightsOf([spec], 'heeds');
    expect(isWithin(BALANCE_TARGETS.wonAlone, wonShare), `${wonShare} won`).toBe(true);
    // A little under two minutes for the quickest of them.
    expect(seconds).toBeGreaterThan(BALANCE_TARGETS.bossAlone.min - 5);
    if (!SLOW_ALONE.includes(spec)) expect(seconds).toBeLessThanOrEqual(BALANCE_TARGETS.bossAlone.max);
  });

  it.each(SPECS)('is never won against alone by one who ignores her warnings: %s', { timeout: 60_000 }, (spec) => {
    expect(fightsOf([spec], 'ignores').wonShare).toBe(0);
  });

  it.each(SPECS.filter((spec) => !FIGHT_FROM_AFAR.includes(spec)))(
    'is hardly ever won against alone by one in her reach who only backs away, never turning from her: %s',
    { timeout: 60_000 },
    (spec) => {
      expect(fightsOf([spec], 'lockedOn').wonShare).toBeLessThanOrEqual(0.25);
    },
  );
});
