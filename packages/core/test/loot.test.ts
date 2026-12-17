import { ROLES } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { affix } from '../src/affixes.ts';
import { buildSpaceCollision, isLegalMove } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { NEUTRAL_RARITIES, SET_TIERS, baseItem, isSetTier, isWardrobeBase } from '../src/items.ts';
import { distance } from '../src/geometry.ts';
import { headingFromVector } from '../src/heading.ts';
import {
  DROP_ODDS,
  PICKUP_REACH,
  QUEST_GEAR_RARITIES,
  SCATTER_DISTANCE,
  SET_PIECE_CHANCE,
  THROW_DISTANCE,
  droppableBases,
  rollDrops,
  rollQuestGear,
  scatterLandings,
  throwLanding,
  usableBy,
  withinPickupReach,
} from '../src/loot.ts';
import { BOSS_MOVES, MONSTER_KINDS, MONSTER_KIND_IDS, bossMoves } from '../src/monsterKinds.ts';
import { PATHFINDING } from '../src/pathfinding.ts';
import { QUESTS } from '../src/quests.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const SAMPLES = 20_000;
const OPEN_FIELD = buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 })] }, TEST_REGISTRY);

describe.each(['nightmare', 'elite', 'boss'] as const)('rollDrops for a foe of rank %s', (rank) => {
  const odds = DROP_ODDS[rank];
  const random = seededSequence(hashString(`drops ${rank}`));
  const rolled = Array.from({ length: SAMPLES }, () => rollDrops(1, rank, undefined, random));
  const drops = rolled.flat();

  it("drops on each roll by the rank's chance, at most once a roll", () => {
    expect(rolled.every((found) => found.length <= odds.rolls)).toBe(true);
    expect(drops.length / SAMPLES).toBeCloseTo(odds.rolls * odds.chance, 1);
  });

  it('weighs each rarity as the odds say', () => {
    const total = NEUTRAL_RARITIES.reduce((sum, rarity) => sum + odds.rarities[rarity], 0);
    for (const rarity of NEUTRAL_RARITIES) {
      expect(drops.filter((drop) => drop.rarity === rarity).length / drops.length, rarity).toBeCloseTo(odds.rarities[rarity] / total, 1);
    }
  });

  it('drops every base of the tier at the tier, and never the Moonstone', () => {
    expect(new Set(drops.map((drop) => drop.baseId))).toEqual(new Set(droppableBases(1)));
    expect(droppableBases(1)).not.toContain('moonstone');
    expect(droppableBases(1)).toEqual(expect.arrayContaining(['shoulders', 'bracelet']));
    expect(drops.every((drop) => drop.tier === 1 && baseItem(drop.baseId).tier === 1)).toBe(true);
  });
});

describe('rollDrops for a foe of tier 3', () => {
  const random = seededSequence(hashString('drops tier 3'));
  const drops = Array.from({ length: SAMPLES }, () => rollDrops(3, 'elite', undefined, random)).flat();

  it('drops the bases of tier 3 and of every lower tier, and never the Moonstone', () => {
    expect(new Set(drops.map((drop) => drop.baseId))).toEqual(new Set(droppableBases(3)));
    expect(new Set(droppableBases(3).map((baseId) => baseItem(baseId).tier))).toEqual(new Set([1, 3]));
    expect(droppableBases(3)).not.toContain('moonstone');
  });

  it("rolls every drop at tier 3, whatever its base's tier, with tier 3's stat lines", () => {
    expect(drops.every((drop) => drop.tier === 3)).toBe(true);
    for (const { affixId, value } of drops.flatMap((drop) => drop.affixes)) {
      const [least, most] = affix(affixId).tiers[3]!;
      expect(value >= least && value <= most, `${affixId} ${value}`).toBe(true);
    }
  });
});

describe('DROP_ODDS', () => {
  const rareShare = (rank: keyof typeof DROP_ODDS): number => {
    const { rarities } = DROP_ODDS[rank];
    return rarities.rare / NEUTRAL_RARITIES.reduce((sum, rarity) => sum + rarities[rarity], 0);
  };

  it('gives an elite more drops than an ordinary nightmare, and more of them rare', () => {
    expect(DROP_ODDS.elite.rolls * DROP_ODDS.elite.chance).toBeGreaterThan(DROP_ODDS.nightmare.rolls * DROP_ODDS.nightmare.chance);
    expect(rareShare('elite')).toBeGreaterThan(rareShare('nightmare'));
  });

  it('gives a boss more drops than an elite, and more of them rare', () => {
    expect(DROP_ODDS.boss.rolls * DROP_ODDS.boss.chance).toBeGreaterThan(DROP_ODDS.elite.rolls * DROP_ODDS.elite.chance);
    expect(rareShare('boss')).toBeGreaterThan(rareShare('elite'));
  });
});

describe('smart loot', () => {
  it('keeps from each role the off hands its kit has no use for', () => {
    const unusable = (role: (typeof ROLES)[number] | undefined) => droppableBases(3).filter((baseId) => !usableBy(baseId, role));
    expect(unusable('fighter')).toEqual(['wand', 'skull-staff']);
    expect(unusable('healer')).toEqual(['buckler', 'shield', 'wand', 'iron-buckler', 'skull-shield', 'skull-staff']);
    expect(unusable('mystic')).toEqual(['buckler', 'shield', 'iron-buckler', 'skull-shield']);
    expect(unusable(undefined)).toEqual([]);
  });

  it.each([...new Set(Object.values(MONSTER_KINDS).map((kind) => kind.tier))])(
    'has bases of tier %i for every role and none, so a roll always finds one',
    (tier) => {
      const bases = droppableBases(tier);
      expect(bases.length).toBeGreaterThan(0);
      for (const role of [...ROLES, undefined]) expect(bases.filter((baseId) => usableBy(baseId, role)).length).toBeGreaterThan(0);
    },
  );

  it.each(ROLES)('rolls a %s what they cannot use only by the open share', (role) => {
    const random = seededSequence(hashString(`drops-${role}`));
    const drops = Array.from({ length: SAMPLES }, () => rollDrops(3, 'nightmare', role, random)).flat();
    const bases = droppableBases(3);
    const unusable = bases.filter((baseId) => !usableBy(baseId, role));
    const rate = drops.filter((drop) => unusable.includes(drop.baseId)).length / drops.length;
    expect(Math.abs(rate - (DROP_ODDS.nightmare.openShare * unusable.length) / bases.length)).toBeLessThan(0.01);
  });
});

describe('set pieces', () => {
  it.each(SET_TIERS.flatMap((tier) => ROLES.map((role) => [tier, role] as const)))(
    "makes about half a tier-%i boss's armor and jewelry for a %s an epic of their line's set of the tier, and never a weapon",
    (tier, role) => {
      const random = seededSequence(hashString(`set pieces ${tier} ${role}`));
      const drops = Array.from({ length: SAMPLES }, () => rollDrops(tier, 'boss', role, random)).flat();
      const wardrobe = drops.filter((drop) => isWardrobeBase(drop.baseId));
      const epics = drops.filter((drop) => drop.rarity === 'epic');
      expect(epics.length / wardrobe.length).toBeCloseTo(SET_PIECE_CHANCE, 1);
      expect(epics.every((drop) => isWardrobeBase(drop.baseId) && drop.tier === tier && drop.line === role && drop.affixes.length === 0)).toBe(true);
      expect(drops.filter((drop) => drop.rarity !== 'epic').every((drop) => drop.line === undefined)).toBe(true);
    },
  );

  it('makes none for a dreamer with no role, nor from any foe but a boss', () => {
    const random = seededSequence(hashString('no set pieces'));
    const rolls = [
      () => rollDrops(3, 'boss', undefined, random),
      ...ROLES.flatMap((role) => [() => rollDrops(3, 'nightmare', role, random), () => rollDrops(3, 'elite', role, random)]),
    ];
    for (const roll of rolls) {
      expect(
        Array.from({ length: SAMPLES }, roll)
          .flat()
          .some((drop) => drop.rarity === 'epic' || drop.line !== undefined),
      ).toBe(false);
    }
  });
});

describe('rollQuestGear', () => {
  it.each(SET_TIERS.flatMap((tier) => ROLES.map((role) => [tier, role] as const)))(
    "pays a tier-%i set piece reward to a %s as an epic armor or jewelry piece of their line's set of the tier",
    (tier, role) => {
      const random = seededSequence(hashString(`quest set piece ${tier} ${role}`));
      const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(tier, role, random, { setPiece: true }));
      expect(rolled.every((item) => item.rarity === 'epic' && item.line === role && item.tier === tier && isWardrobeBase(item.baseId))).toBe(true);
    },
  );

  it('pays a dreamer with no role a set piece reward as any other gear', () => {
    const random = seededSequence(hashString('quest set piece without a role'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, undefined, random, { setPiece: true }));
    expect(rolled.some((item) => item.rarity === 'epic' || item.line !== undefined)).toBe(false);
  });

  it('rolls an item at the tier, of a base the role can use, at a rarity by the weights, never common', () => {
    const random = seededSequence(hashString('quest gear'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, 'mystic', random));
    expect(rolled.every((item) => item.tier === 3 && usableBy(item.baseId, 'mystic') && droppableBases(3).includes(item.baseId))).toBe(true);
    expect(rolled.filter((item) => item.rarity === 'rare').length / SAMPLES).toBeCloseTo(QUEST_GEAR_RARITIES.rare / 100, 1);
    expect(rolled.some((item) => item.rarity === 'common')).toBe(false);
  });

  it('rolls at the rarity given in place of the weights, as a bounty pays an uncommon item', () => {
    const random = seededSequence(hashString('bounty gear'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, 'fighter', random, { gearRarity: 'uncommon' }));
    expect(rolled.every((item) => item.tier === 3 && item.rarity === 'uncommon' && usableBy(item.baseId, 'fighter'))).toBe(true);
  });
});

describe('set pieces in the data', () => {
  // A set piece is made only at a tier of `SET_TIERS`, so a boss or a set piece reward at another tier would give an ordinary item instead.
  it('come only from a boss and a quest reward at a tier set pieces are made at', () => {
    const bossTiers = Object.keys(BOSS_MOVES).map((kind) => [kind, MONSTER_KINDS[kind as keyof typeof BOSS_MOVES].tier] as const);
    const rewardTiers = Object.entries(QUESTS).flatMap(([questId, quest]) => (quest.reward?.setPiece === true ? [[questId, quest.reward.gear] as const] : []));
    expect(bossTiers.length).toBeGreaterThan(0);
    expect(rewardTiers.length).toBeGreaterThan(0);
    for (const [source, tier] of [...bossTiers, ...rewardTiers]) expect(tier !== undefined && isSetTier(tier), source).toBe(true);
  });
});

describe('PICKUP_REACH', () => {
  /**
   * A path stops where a walker clears a body's disk, which lies up to half a cell's diagonal off the
   * cell it ends on. A boss that holds where it rests is left out: it never steps over a drop, its
   * own drops fall as it lies, and its summons drop nothing.
   */
  it('reaches a drop under the widest nightmare that walks from where a path stops beside it', () => {
    const walkers = MONSTER_KIND_IDS.filter((id) => bossMoves(id)?.schedule !== 'rotation');
    const widest = Math.max(...walkers.map((id) => MONSTER_KINDS[id].radius));
    const pathStop = widest + SOMNIO_CONSTANTS.playerRadius + PATHFINDING.bodyMargin + (PATHFINDING.cell * Math.SQRT2) / 2;
    expect(PICKUP_REACH).toBeGreaterThan(pathStop);
  });
});

describe('throwLanding', () => {
  /** A wall across the throw east from (5, 10), with a gap in it an item passes through and a body does not. */
  const gapped = buildSpaceCollision(
    {
      id: 'outdoors',
      sectors: [
        outdoorSector(
          'Field',
          { x: 0, z: 0 },
          {
            blockers: [
              { id: 'north', x: 5.4, z: 0, width: 0.2, depth: 9.85 },
              { id: 'south', x: 5.4, z: 10.15, width: 0.2, depth: 9.85 },
            ],
          },
        ),
      ],
    },
    TEST_REGISTRY,
  );

  it('lands a throw on open ground within pickup reach of where the thrower stands, whatever the heading', () => {
    const from = { x: 10, z: 10 };
    for (let heading = 0; heading < 360; heading += 1) {
      const landing = throwLanding(OPEN_FIELD, from, heading, THROW_DISTANCE, []);
      expect(distance(from, landing), `heading ${heading}`).toBeCloseTo(THROW_DISTANCE, 9);
      expect(withinPickupReach(from, landing), `heading ${heading}`).toBe(true);
    }
  });

  it('throws through a gap no body passes only as far as the thrower can come within pickup reach of it', () => {
    // Thrown further than the game throws, so the gap rather than the distance stops it.
    const from = { x: 5, z: 10 };
    const distance = 2;
    const landing = throwLanding(gapped, from, 90, distance, []);
    expect(landing.x).toBeGreaterThan(5.6);
    expect(landing.x).toBeLessThan(from.x + distance);
    expect(isLegalMove(gapped, from, { x: landing.x - PICKUP_REACH, z: 10 }, SOMNIO_CONSTANTS.playerRadius, [])).toBe(true);
  });
});

describe('scatterLandings', () => {
  const FROM = { x: 10, z: 10 };
  const random = seededSequence(hashString('scatter'));

  it('fans the drops out round where the nightmare stood, no two on one heading, each the scatter distance out in open ground', () => {
    for (let count = 1; count <= 6; count += 1) {
      for (let sample = 0; sample < 200; sample += 1) {
        const landings = scatterLandings(OPEN_FIELD, FROM, count, [], random);
        expect(landings).toHaveLength(count);
        for (const landing of landings) {
          expect(distance(FROM, landing)).toBeGreaterThanOrEqual(SCATTER_DISTANCE.min - 1e-9);
          expect(distance(FROM, landing)).toBeLessThanOrEqual(SCATTER_DISTANCE.max + 1e-9);
        }
        const headings = landings.map((landing) => headingFromVector(landing.x - FROM.x, landing.z - FROM.z));
        for (const [index, heading] of headings.entries()) {
          for (const other of headings.slice(index + 1)) {
            const apart = Math.abs(((heading - other + 540) % 360) - 180);
            expect(apart).toBeGreaterThanOrEqual(180 / count - 1e-6);
          }
        }
      }
    }
  });

  it('lands every drop short of the walls round where the nightmare stood', () => {
    /** Walls closer than the scatter distance on every side. */
    const walls = [
      { id: 'north', x: 8, z: 8.6, width: 4, depth: 0.2 },
      { id: 'south', x: 8, z: 11.2, width: 4, depth: 0.2 },
      { id: 'west', x: 8.6, z: 8, width: 0.2, depth: 4 },
      { id: 'east', x: 11.2, z: 8, width: 0.2, depth: 4 },
    ];
    const boxed = buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 }, { blockers: walls })] }, TEST_REGISTRY);
    for (let sample = 0; sample < 200; sample += 1) {
      for (const landing of scatterLandings(boxed, FROM, 4, [], random)) {
        expect(Math.abs(landing.x - FROM.x)).toBeLessThan(1.2);
        expect(Math.abs(landing.z - FROM.z)).toBeLessThan(1.2);
      }
    }
  });
});
