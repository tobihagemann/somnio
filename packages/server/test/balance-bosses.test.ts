import { describe, expect, it } from 'vitest';
import { BOSS_KIND_IDS, SPEC_LEVEL, TELEGRAPHS, bossHarm, bossMoves, bossTelegraphs, monsterKind } from '@somnio/core';
import type { BossKindId } from '@somnio/core';
import type { TelegraphKind } from '@somnio/protocol';
import { median } from '../scripts/balance/bands.ts';
import { BALANCE_TARGETS, isWithin } from '../scripts/balance/targets.ts';
import { buildOf, fullPoolsOf, inSet, simulateBossFights } from './support/balance.ts';
import type { BuildLevel, Conduct, Member } from './support/balance.ts';

/**
 * What every boss is held to against parties of its level beyond the time a party of three takes, which
 * the bands hold: that it grows with a larger party, that a party who ignores its warnings loses, and
 * that it does not fall at once to three in the whole set of its tier. And what its moves leave of a
 * healthy dreamer.
 */

type Party = readonly Member[];

/** The parties fought by their size: of roles against a boss below `SPEC_LEVEL`, and of paths against any other. */
interface Parties {
  two: readonly Party[];
  three: readonly Party[];
  larger: readonly Party[];
}

const OF_ROLES: Parties = {
  two: [
    ['fighter', 'healer'],
    ['fighter', 'mystic'],
    ['healer', 'mystic'],
  ],
  three: [['fighter', 'healer', 'mystic']],
  larger: [
    ['fighter', 'fighter', 'healer', 'mystic'],
    ['fighter', 'fighter', 'healer', 'mystic', 'mystic'],
    ['fighter', 'fighter', 'fighter', 'healer', 'healer', 'mystic', 'mystic', 'mystic'],
  ],
};

const OF_PATHS: Parties = {
  two: [
    ['fighter-tank', 'healer-mender'],
    ['fighter-blades', 'mystic-shadow'],
    ['healer-warden', 'mystic-summoner'],
  ],
  three: [
    ['fighter-tank', 'healer-mender', 'mystic-shadow'],
    ['fighter-blades', 'healer-warden', 'mystic-shadow'],
    ['fighter-blades', 'healer-mender', 'mystic-summoner'],
  ],
  larger: [
    ['fighter-tank', 'fighter-blades', 'healer-mender', 'mystic-shadow'],
    ['fighter-tank', 'fighter-blades', 'healer-mender', 'mystic-shadow', 'mystic-summoner'],
    ['fighter-tank', 'fighter-blades', 'fighter-blades', 'healer-mender', 'healer-warden', 'mystic-shadow', 'mystic-shadow', 'mystic-summoner'],
  ],
};

/** How many fights a party is measured by. */
const FIGHTS = 6;
/** A party who has not won by then does not. */
const LIMIT_SECONDS = 300;

function partiesAgainst(kindId: BossKindId): Parties {
  return monsterKind(kindId).level < SPEC_LEVEL ? OF_ROLES : OF_PATHS;
}

function fightsOf(kindId: BossKindId, party: Party, { conduct = 'heeds', set = false }: { conduct?: Conduct; set?: boolean } = {}) {
  const { level, tier } = monsterKind(kindId);
  const builds = party.map((member) => buildOf(member, level as BuildLevel));
  const dressed = set ? builds.map((build) => inSet(build, tier as Parameters<typeof inSet>[1])) : builds;
  const fights = simulateBossFights(kindId, dressed, { fights: FIGHTS, conduct, limitSeconds: LIMIT_SECONDS });
  return { won: fights.filter(({ outcome }) => outcome === 'won').length, seconds: median(fights.map(({ seconds }) => seconds)) };
}

/** The one move of a boss that fells a healthy dreamer of its level, and the smallest party it does so in. */
const FELLING: Partial<Record<BossKindId, { move: TelegraphKind; from: number }>> = {
  ver: { move: 'bloom', from: 3 },
  aestas: { move: 'noon', from: 3 },
  necromancer: { move: 'wail', from: 4 },
};

describe.each(BOSS_KIND_IDS)('%s', (kindId) => {
  const { two, three, larger } = partiesAgainst(kindId);

  it('fells a healthy dreamer by its one felling move alone, and only in a larger party', () => {
    const level = monsterKind(kindId).level as BuildLevel;
    const healths = [...new Set(three.flat())].map((member) => fullPoolsOf(buildOf(member, level)).healthMax);
    const { perDreamer } = bossMoves(kindId)!;
    const harm = (move: TelegraphKind, party: number) => TELEGRAPHS[move].damage * bossHarm(perDreamer.moves[move] ?? 0, party);
    const moves = bossTelegraphs(bossMoves(kindId)!).filter((move) => TELEGRAPHS[move].damage > 0);
    expect(Object.keys(perDreamer.moves).toSorted()).toEqual(moves.toSorted());
    const felling = FELLING[kindId];
    if (felling !== undefined) {
      expect(harm(felling.move, felling.from)).toBeGreaterThanOrEqual(Math.max(...healths));
      expect(harm(felling.move, felling.from - 1)).toBeLessThan(Math.min(...healths));
    }
    for (const move of moves) {
      expect(harm(move, 1), `${move} alone`).toBeLessThan(Math.min(...healths) / 2);
      if (move !== felling?.move) expect(harm(move, 4), `${move} in a large party`).toBeLessThanOrEqual(Math.min(...healths) * 0.8);
    }
  });

  it('is won against by two in the time of a party', { timeout: 120_000 }, () => {
    const seconds = median(two.map((party) => fightsOf(kindId, party).seconds));
    expect(isWithin(BALANCE_TARGETS.bossParty, seconds), `${seconds.toFixed(0)} s`).toBe(true);
  });

  it.each(larger.map((party) => [party.length, party] as const))('takes %i as long as any party', { timeout: 120_000 }, (_size, party) => {
    const { won, seconds } = fightsOf(kindId, party);
    // One fight may be lost to an unlucky first move.
    expect(won).toBeGreaterThanOrEqual(FIGHTS - 1);
    expect(isWithin(BALANCE_TARGETS.bossParty, seconds), `${seconds.toFixed(0)} s`).toBe(true);
  });

  it('is lost against by most parties who ignore its warnings', { timeout: 120_000 }, () => {
    const parties = [...three, ...larger];
    const won = parties.reduce((sum, party) => sum + fightsOf(kindId, party, { conduct: 'ignores' }).won, 0);
    expect(isWithin(BALANCE_TARGETS.bossIgnored, won / (parties.length * FIGHTS)), `${won} won`).toBe(true);
  });

  it('does not fall at once to three in the whole set of its tier', { timeout: 120_000 }, () => {
    const seconds = median(three.map((party) => fightsOf(kindId, party, { set: true }).seconds));
    expect(isWithin(BALANCE_TARGETS.bossTogetherInSet, seconds), `${seconds.toFixed(0)} s`).toBe(true);
  });
});
