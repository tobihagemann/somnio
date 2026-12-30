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
 * that it does not fall at once to three in the whole set of its tier. It is also held to what its
 * moves leave of a healthy dreamer, and to harming whoever stands far off.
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
/** How long one from afar is fought: the Sunmane, who comes after them, has felled them by then. */
const AFAR_LIMIT_SECONDS = 600;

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

/** Who fights from afar alone: a Mystic, from `SPEC_LEVEL` on a Nightweaver, since a Shadecaller's Shade takes what would reach them. */
function fighterFromAfar(kindId: BossKindId): Member {
  return monsterKind(kindId).level < SPEC_LEVEL ? 'mystic' : 'mystic-shadow';
}

/** The share of their Health a boss takes at the least, over a whole fight, from one alone who heeds every warning from as far off as they can. */
const HARMS_FROM_AFAR = 0.2;
/**
 * The bosses who do not reach one who stands far off, until the balance pass before autumn: the Hive Queen's strikes end at
 * their reach, and every move of hers is stepped out of. She is never won against alone from there either. Each is held to it,
 * so the test tells when it no longer holds.
 */
const HARMLESS_FROM_AFAR: ReadonlySet<BossKindId> = new Set(['hive-queen']);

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

  const harmless = HARMLESS_FROM_AFAR.has(kindId);
  it(`${harmless ? 'leaves unharmed, until it is reworked,' : 'harms'} one alone who fights from as far off as they can`, { timeout: 120_000 }, () => {
    const build = buildOf(fighterFromAfar(kindId), monsterKind(kindId).level as BuildLevel);
    const fights = simulateBossFights(kindId, [build], { fights: FIGHTS, conduct: 'afar', limitSeconds: AFAR_LIMIT_SECONDS });
    const lost = fights.reduce((sum, { healthLost }) => sum + healthLost, 0) / FIGHTS / fullPoolsOf(build).healthMax;
    if (harmless) expect(lost).toBeLessThan(HARMS_FROM_AFAR);
    else expect(lost).toBeGreaterThanOrEqual(HARMS_FROM_AFAR);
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
