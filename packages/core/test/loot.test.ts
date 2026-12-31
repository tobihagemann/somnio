import { LEVEL_CAP, ROLES, SPECS } from '@somnio/protocol';
import type { Role, Spec } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { affix } from '../src/affixes.ts';
import { buildSpaceCollision, isClear, isLegalMove } from '../src/collision.ts';
import type { SpaceCollision } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { NO_INVENTORY } from '../src/domain/inventory.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { NEUTRAL_RARITIES, SET_TIERS, baseItem, isSetTier, setPieceItem } from '../src/items.ts';
import type { Item, SetTier } from '../src/items.ts';
import { distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { headingFromVector, pointAhead } from '../src/heading.ts';
import {
  DROP_ODDS,
  FAVORED_LINES,
  ITEM_DROP_RADIUS,
  PICKUP_REACH,
  QUEST_GEAR_RARITIES,
  RARE_CERTAIN_AT,
  SET_CERTAIN_AFTER,
  SCATTER_DISTANCE,
  BOSS_SET_SLOTS,
  NO_LUCK,
  THROW_DISTANCE,
  clearLanding,
  coinPileSize,
  coinPiles,
  droppableBases,
  droppableCoins,
  heldSetSlots,
  meanWait,
  missesFor,
  rareChance,
  rollDrops,
  rollQuestGear,
  scatterLandings,
  setBosses,
  setChance,
  setQuests,
  setSlotBase,
  throwLanding,
  usableBy,
  withMisses,
  withinPickupReach,
} from '../src/loot.ts';
import type { DropRoll, Luck, LyingDrop, SetSlot } from '../src/loot.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import type { BossKindId } from '../src/monsterKinds.ts';
import { BOSS_KIND_IDS, MONSTER_KINDS, MONSTER_KIND_IDS, rotationMoves } from '../src/monsterKinds.ts';
import { PATHFINDING } from '../src/pathfinding.ts';
import { QUESTS } from '../src/quests.ts';
import { readSectorFile } from '../src/sectorFile.ts';
import { specRole } from '../src/specs.ts';
import { loadSectorFixtures, readSectorFixture } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const SAMPLES = 20_000;
const OPEN_FIELD = buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 })] }, TEST_REGISTRY);

/** Every kind of dreamer drops are rolled for: one with no role, each role with no path, and each path. */
const DREAMERS: readonly (readonly [Role | undefined, Spec | undefined])[] = [
  [undefined, undefined],
  ...ROLES.map((role) => [role, undefined] as const),
  ...SPECS.map((spec) => [specRole(spec), spec] as const),
];

/** The drops of each of `count` foes one dreamer who owns `owned` drives off one after another, their misses carried from each to the next. */
function killsOf(count: number, roll: Omit<DropRoll, 'misses' | 'owned'>, random: () => number, owned: readonly Item[] = []): Item[][] {
  let misses = 0;
  return Array.from({ length: count }, () => {
    const rolled = rollDrops({ ...roll, misses, owned }, random);
    misses = rolled.misses;
    return rolled.items;
  });
}

/** Every base of tier 1 among the drops, each at tier 1, and never the Moonstone or fireworks. */
function expectEveryTierOneBase(drops: readonly Item[]): void {
  expect(new Set(drops.map((drop) => drop.baseId))).toEqual(new Set(droppableBases(1)));
  expect(droppableBases(1)).not.toContain('moonstone');
  expect(droppableBases(1)).not.toContain('fireworks');
  expect(droppableBases(1)).toEqual(expect.arrayContaining(['shoulders', 'bracelet']));
  expect(drops.every((drop) => drop.tier === 1 && baseItem(drop.baseId).tier === 1)).toBe(true);
}

describe('rollDrops for a foe of rank nightmare', () => {
  const random = seededSequence(hashString('drops nightmare'));
  const drops = killsOf(SAMPLES, { tier: 1, level: 1, rank: 'nightmare', role: undefined, spec: undefined }, random).flat();

  it('drops every base of the tier at the tier, and never the Moonstone', () => {
    expectEveryTierOneBase(drops);
  });
});

describe('rollDrops for a foe of tier 3', () => {
  const random = seededSequence(hashString('drops tier 3'));
  const drops = killsOf(SAMPLES, { tier: 3, level: 1, rank: 'elite', role: undefined, spec: undefined }, random).flat();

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

describe.each(['elite', 'boss'] as const)('rollDrops for a foe of rank %s', (rank) => {
  const odds = DROP_ODDS[rank];
  const random = seededSequence(hashString(`drops ${rank}`));
  const rolled = Array.from({ length: SAMPLES }, () => rollDrops({ tier: 1, level: 1, rank, role: undefined, spec: undefined, misses: 7, owned: [] }, random));
  const drops = rolled.flatMap(({ items }) => items);

  it('drops every base of the tier at the tier, and never the Moonstone', () => {
    expectEveryTierOneBase(drops);
  });

  it("drops on each roll by the rank's chance, at most once a roll", () => {
    expect(rolled.every(({ items }) => items.length <= odds.rolls)).toBe(true);
    expect(drops.length / SAMPLES).toBeCloseTo(odds.rolls * odds.chance, 1);
  });

  it('weighs each rarity as the odds say', () => {
    const total = NEUTRAL_RARITIES.reduce((sum, rarity) => sum + odds.rarities[rarity], 0);
    for (const rarity of NEUTRAL_RARITIES) {
      expect(drops.filter((drop) => drop.rarity === rarity).length / drops.length, rarity).toBeCloseTo(odds.rarities[rarity] / total, 1);
    }
  });

  it('leaves the misses toward a rare as they were', () => {
    expect(rolled.every(({ misses }) => misses === 7)).toBe(true);
  });
});

describe('rollDrops for an ordinary nightmare', () => {
  /**
   * Two dreamers sharing every foe, ordinary nightmares interleaved with an elite and now and then a
   * boss, each roll from one stream. Each wait is the ordinary nightmares a dreamer drove off up to
   * and including the one that gave them a rare.
   */
  const random = seededSequence(hashString('rare waits'));
  const dreamers: { role: Role; spec: Spec | undefined; luck: Luck; waiting: number; waits: number[]; ordinary: Item[][] }[] = [
    { role: 'fighter', spec: undefined, luck: NO_LUCK, waiting: 0, waits: [], ordinary: [] },
    { role: 'mystic', spec: 'mystic-shadow', luck: NO_LUCK, waiting: 0, waits: [], ordinary: [] },
  ];
  for (let kill = 0; kill < SAMPLES; kill += 1) {
    const rank = kill % 50 === 49 ? 'boss' : kill % 7 === 6 ? 'elite' : 'nightmare';
    const bossKind = rank === 'boss' ? 'hive-queen' : undefined;
    for (const dreamer of dreamers) {
      const misses = missesFor(dreamer.luck, rank, bossKind);
      const rolled = rollDrops({ tier: 1, level: 1, rank, bossKind, role: dreamer.role, spec: dreamer.spec, misses, owned: [] }, random);
      dreamer.luck = withMisses(dreamer.luck, rank, bossKind, rolled.misses);
      if (rank !== 'nightmare') continue;
      dreamer.ordinary.push(rolled.items);
      dreamer.waiting += 1;
      if (rolled.items.some((item) => item.rarity === 'rare')) {
        dreamer.waits.push(dreamer.waiting);
        dreamer.waiting = 0;
      }
    }
  }

  it('gives a rare by a chance that rises with each one that gave none, and is certain at the 60th', () => {
    expect(rareChance(0)).toBe(0.02);
    expect(rareChance(1)).toBeCloseTo(0.0203, 10);
    expect(rareChance(RARE_CERTAIN_AT - 2)).toBeLessThan(1);
    expect(rareChance(RARE_CERTAIN_AT - 1)).toBe(1);
  });

  it('keeps each wait for a rare to 60, the 60th arising, and gives within a tenth of 3% a kill, each dreamer apart', () => {
    expect(1 / meanWait(rareChance)).toBeGreaterThan(0.027);
    expect(1 / meanWait(rareChance)).toBeLessThan(0.033);
    for (const { waits, ordinary } of dreamers) {
      expect(Math.max(...waits)).toBe(RARE_CERTAIN_AT);
      expect(waits.length / ordinary.length).toBeCloseTo(1 / meanWait(rareChance), 2);
    }
  });

  it('gives at most one item, a rare or by its odds a Common or Magic one, Common under 6% a kill', () => {
    for (const { ordinary } of dreamers) {
      expect(ordinary.every((items) => items.length <= 1)).toBe(true);
      const drops = ordinary.flat();
      expect(drops.every((drop) => drop.rarity !== 'epic')).toBe(true);
      expect(drops.filter((drop) => drop.rarity === 'common').length / ordinary.length).toBeLessThan(0.06);
      const lesser = drops.filter((drop) => drop.rarity !== 'rare');
      const withoutRare = ordinary.length - (drops.length - lesser.length);
      expect(Math.abs(lesser.length / withoutRare - DROP_ODDS.nightmare.chance)).toBeLessThan(0.01);
      expect(lesser.filter((drop) => drop.rarity === 'uncommon').length / lesser.length).toBeCloseTo(0.75, 1);
    }
  });
});

describe('DROP_ODDS', () => {
  const rareShare = (rank: keyof typeof DROP_ODDS): number => {
    const { rarities } = DROP_ODDS[rank];
    return rarities.rare / NEUTRAL_RARITIES.reduce((sum, rarity) => sum + rarities[rarity], 0);
  };

  it('gives an elite more drops than an ordinary nightmare, and more rares', () => {
    expect(DROP_ODDS.elite.rolls * DROP_ODDS.elite.chance).toBeGreaterThan(DROP_ODDS.nightmare.rolls * DROP_ODDS.nightmare.chance);
    expect(DROP_ODDS.elite.rolls * DROP_ODDS.elite.chance * rareShare('elite')).toBeGreaterThan(1 / meanWait(rareChance));
  });

  it('gives a boss more drops than an elite, and more of them rare', () => {
    expect(DROP_ODDS.boss.rolls * DROP_ODDS.boss.chance).toBeGreaterThan(DROP_ODDS.elite.rolls * DROP_ODDS.elite.chance);
    expect(rareShare('boss')).toBeGreaterThan(rareShare('elite'));
  });
});

describe('smart loot', () => {
  it('keeps from each role and path the off hands its kit has no use for', () => {
    const unusable = (role: Role | undefined, spec?: Spec) => droppableBases(3).filter((baseId) => !usableBy(baseId, role, spec));
    const offHands = ['buckler', 'shield', 'wand', 'iron-buckler', 'skull-shield', 'skull-staff'];
    expect(unusable('fighter')).toEqual(['wand', 'skull-staff']);
    expect(unusable('fighter', 'fighter-tank')).toEqual(['wand', 'skull-staff']);
    expect(unusable('fighter', 'fighter-blades')).toEqual(offHands);
    expect(unusable('healer')).toEqual(offHands);
    expect(unusable('healer', 'healer-warden')).toEqual(offHands);
    expect(unusable('mystic')).toEqual(['buckler', 'shield', 'iron-buckler', 'skull-shield']);
    expect(unusable('mystic', 'mystic-summoner')).toEqual(['buckler', 'shield', 'iron-buckler', 'skull-shield']);
    expect(unusable(undefined)).toEqual([]);
  });

  it.each([...new Set(Object.values(MONSTER_KINDS).map((kind) => kind.tier))])(
    'has bases of tier %i for every role, path, and none, so a roll always finds one',
    (tier) => {
      const bases = droppableBases(tier);
      expect(bases.length).toBeGreaterThan(0);
      for (const [role, spec] of DREAMERS) expect(bases.filter((baseId) => usableBy(baseId, role, spec)).length).toBeGreaterThan(0);
    },
  );

  it.each(DREAMERS.filter(([role]) => role !== undefined))('rolls a %s of path %s what they cannot use only by the open share', (role, spec) => {
    const random = seededSequence(hashString(`drops-${role}-${spec}`));
    const drops = killsOf(SAMPLES, { tier: 3, level: 1, rank: 'nightmare', role, spec }, random).flat();
    const bases = droppableBases(3);
    const unusable = bases.filter((baseId) => !usableBy(baseId, role, spec));
    const rate = drops.filter((drop) => unusable.includes(drop.baseId)).length / drops.length;
    expect(Math.abs(rate - (DROP_ODDS.nightmare.openShare * unusable.length) / bases.length)).toBeLessThan(0.01);
  });

  it.each(DREAMERS.filter(([role]) => role !== undefined))(
    'leans the lines a %s of path %s finds to their favored lines, each on more of the items they can use than with no lean',
    (role, spec) => {
      /** How often each line comes on an item of a base the dreamer can use, so a dreamer with no role, who finds every base, compares by the same bases. */
      const linesPerItem = (dreamerRole: Role | undefined, dreamerSpec: Spec | undefined): Map<string, number> => {
        const random = seededSequence(hashString(`lean-${dreamerRole}-${dreamerSpec}`));
        const items = killsOf(SAMPLES, { tier: 1, level: 1, rank: 'elite', role: dreamerRole, spec: dreamerSpec }, random)
          .flat()
          .filter((item) => usableBy(item.baseId, role, spec));
        const counts = new Map<string, number>();
        for (const { affixId } of items.flatMap((item) => item.affixes)) counts.set(affixId, (counts.get(affixId) ?? 0) + 1 / items.length);
        return counts;
      };
      const leaning = linesPerItem(role, spec);
      const plain = linesPerItem(undefined, undefined);
      for (const line of FAVORED_LINES[spec ?? role!]) expect(leaning.get(line)! / plain.get(line)!, line).toBeGreaterThan(1.1);
    },
  );
});

/** The set pieces of the kills of a boss of the kind by a dreamer of the role who owns `owned`, their misses carried, and each kill's misses after it. */
function bossKills(
  count: number,
  bossKind: BossKindId,
  role: Role | undefined,
  random: () => number,
  owned: readonly Item[] = [],
): { pieces: Item[]; misses: number }[] {
  let misses = 0;
  return Array.from({ length: count }, () => {
    const rolled = rollDrops(
      { tier: MONSTER_KINDS[bossKind].tier, level: MONSTER_KINDS[bossKind].level, rank: 'boss', bossKind, role, spec: undefined, misses, owned },
      random,
    );
    misses = rolled.misses;
    return { pieces: rolled.items.filter((item) => item.rarity === 'epic'), misses };
  });
}

/** The set pieces of the slots, of the role's set at the tier. */
const piecesOf = (slots: readonly SetSlot[], role: Role, tier: SetTier): Item[] => slots.map((slot) => ({ ...setPieceItem(setSlotBase(slot), tier, role, 1) }));

describe('set pieces', () => {
  it('gives a set piece by a chance that rises a tenth from a quarter with each kill without one, and is certain at the ninth', () => {
    expect([0, 1, SET_CERTAIN_AFTER - 1, SET_CERTAIN_AFTER, SET_CERTAIN_AFTER + 1].map(setChance)).toEqual([0.25, 0.35, expect.closeTo(0.95, 10), 1, 1]);
    expect(SET_CERTAIN_AFTER).toBe(8);
  });

  it.each(BOSS_KIND_IDS)("gives each sharer with a role at most one piece a %s kill, of the boss's own slots, its tier, and their line", (bossKind) => {
    for (const role of ROLES) {
      const random = seededSequence(hashString(`boss set ${bossKind} ${role}`));
      const kills = bossKills(SAMPLES / 4, bossKind, role, random);
      const tier = MONSTER_KINDS[bossKind].tier;
      expect(kills.every(({ pieces }) => pieces.length <= 1)).toBe(true);
      const pieces = kills.flatMap(({ pieces: given }) => given);
      expect(pieces.every((piece) => piece.tier === tier && piece.line === role && piece.affixes.length === 0)).toBe(true);
      const slots: readonly SetSlot[] = BOSS_SET_SLOTS[bossKind];
      expect(new Set(pieces.map((piece) => piece.baseId))).toEqual(new Set(slots.map(setSlotBase)));
    }
  });

  it("starts a boss's count over with a piece, counts one more with a kill that gives none, and gives one for certain at the ninth", () => {
    const random = seededSequence(hashString('set waits'));
    const kills = bossKills(SAMPLES, 'ver', 'healer', random);
    let waiting = 0;
    const waits: number[] = [];
    for (const { pieces, misses } of kills) {
      waiting += 1;
      expect(misses).toBe(pieces.length === 1 ? 0 : waiting);
      if (pieces.length === 1) {
        waits.push(waiting);
        waiting = 0;
      }
    }
    expect(Math.max(...waits)).toBe(9);
    const unlucky = rollDrops({ tier: 1, level: 1, rank: 'boss', bossKind: 'ver', role: 'healer', spec: undefined, misses: 8, owned: [] }, () => 0.999_999);
    expect(unlucky.items.filter((item) => item.rarity === 'epic')).toHaveLength(1);
    expect(unlucky.misses).toBe(0);
  });

  it('gives a slot the dreamer lacks first, worn or in the bag alike, and a second bracelet while they own one', () => {
    const random = seededSequence(hashString('lacked slots'));
    const allButHands = piecesOf(['head', 'shoulders', 'bracelet1', 'bracelet2'], 'fighter', 1);
    expect(new Set(bossKills(500, 'hive-queen', 'fighter', random, allButHands).flatMap(({ pieces }) => pieces.map((piece) => piece.baseId)))).toEqual(
      new Set(['gloves']),
    );
    const oneBracelet = piecesOf(['head', 'shoulders', 'hands', 'bracelet1'], 'fighter', 1);
    expect(new Set(bossKills(500, 'hive-queen', 'fighter', random, oneBracelet).flatMap(({ pieces }) => pieces.map((piece) => piece.baseId)))).toEqual(
      new Set(['bracelet']),
    );
    const otherSets = [...piecesOf(['chest'], 'fighter', 3), ...piecesOf(['chest'], 'mystic', 1)];
    expect(
      new Set(
        bossKills(500, 'ver', 'fighter', random, [...otherSets, ...piecesOf(['legs', 'feet', 'neck'], 'fighter', 1)]).flatMap(({ pieces }) =>
          pieces.map((piece) => piece.baseId),
        ),
      ),
    ).toEqual(new Set(['tunic']));
    const whole = piecesOf(BOSS_SET_SLOTS.ver, 'fighter', 1);
    expect(new Set(bossKills(500, 'ver', 'fighter', random, whole).flatMap(({ pieces }) => pieces.map((piece) => piece.baseId)))).toEqual(
      new Set(BOSS_SET_SLOTS.ver.map(setSlotBase)),
    );
  });

  it('holds the slots of what a dreamer owns, one bracelet holding the first and two both', () => {
    expect(heldSetSlots(piecesOf(['bracelet1'], 'mystic', 3), 'mystic', 3)).toEqual(new Set(['bracelet1']));
    expect(heldSetSlots(piecesOf(['bracelet1', 'bracelet2', 'neck'], 'mystic', 3), 'mystic', 3)).toEqual(new Set(['bracelet1', 'bracelet2', 'neck']));
    expect(heldSetSlots(piecesOf(['neck'], 'mystic', 3), 'mystic', 1)).toEqual(new Set());
    expect(heldSetSlots(piecesOf(['neck'], 'mystic', 3), 'healer', 3)).toEqual(new Set());
  });

  it("rolls no set piece among a boss's own drops, and none for a dreamer with no role, nor from any foe but a boss", () => {
    const random = seededSequence(hashString('no set pieces'));
    expect(bossKills(SAMPLES, 'necromancer', undefined, random).some(({ pieces }) => pieces.length > 0)).toBe(false);
    const rolls = [
      { tier: 3, level: 1, rank: 'boss', role: 'fighter', spec: undefined },
      ...ROLES.flatMap((role) => [
        { tier: 3, level: 1, rank: 'nightmare', role, spec: undefined } as const,
        { tier: 3, level: 1, rank: 'elite', role, spec: undefined } as const,
      ]),
    ] as const satisfies readonly Omit<DropRoll, 'misses' | 'owned'>[];
    for (const roll of rolls) {
      expect(
        killsOf(SAMPLES, roll, random)
          .flat()
          .some((drop) => drop.rarity === 'epic' || drop.line !== undefined),
      ).toBe(false);
    }
  });

  it("names the sources of each set: its tier's bosses and their slots, and the quests that give a piece", () => {
    expect(setBosses(1)).toEqual([
      { bossKind: 'hive-queen', slots: BOSS_SET_SLOTS['hive-queen'] },
      { bossKind: 'ver', slots: BOSS_SET_SLOTS.ver },
    ]);
    expect(setBosses(2)).toEqual([
      { bossKind: 'sunmane', slots: BOSS_SET_SLOTS.sunmane },
      { bossKind: 'aestas', slots: BOSS_SET_SLOTS.aestas },
    ]);
    expect(setBosses(3)).toEqual([{ bossKind: 'necromancer', slots: BOSS_SET_SLOTS.necromancer }]);
    for (const tier of SET_TIERS) {
      const slots = setBosses(tier).flatMap((boss) => boss.slots);
      expect([slots.length, new Set(slots).size], `tier ${tier}`).toEqual([9, 9]);
    }
    expect(setQuests(1)).toEqual(['the-queen-in-the-comb', 'soothing-ver']);
    expect(setQuests(3)).toEqual(['into-the-crypt']);
  });
});

describe('the level what a foe or a quest gives requires', () => {
  it("is the foe's or the quest's level, held to 1 to the cap, a set piece's and a rolled item's alike", () => {
    const random = seededSequence(hashString('required levels'));
    const levelsOf = (level: number) =>
      new Set(
        [
          ...killsOf(200, { tier: 3, level, rank: 'boss', bossKind: 'necromancer', role: 'healer', spec: undefined }, random).flat(),
          rollQuestGear(3, level, 'healer', undefined, [], random),
          rollQuestGear(3, level, 'healer', undefined, [], random, { setPiece: true }),
        ].map((item) => item.requiredLevel),
      );
    expect([levelsOf(18), levelsOf(0), levelsOf(LEVEL_CAP + 5)]).toEqual([new Set([18]), new Set([1]), new Set([LEVEL_CAP])]);
  });
});

describe('rollQuestGear', () => {
  it.each(SET_TIERS.flatMap((tier) => ROLES.map((role) => [tier, role] as const)))(
    "pays a tier-%i set piece reward to a %s as their line's neck piece while they lack it, then a bracelet they lack, then either",
    (tier, role) => {
      const random = seededSequence(hashString(`quest set piece ${tier} ${role}`));
      const given = (owned: readonly Item[]) =>
        new Set(Array.from({ length: 500 }, () => rollQuestGear(tier, 1, role, undefined, owned, random, { setPiece: true }).baseId));
      const pieces = (slots: readonly SetSlot[]) => piecesOf(slots, role, tier);
      expect(given([])).toEqual(new Set(['amulet']));
      expect(given(pieces(['neck']))).toEqual(new Set(['bracelet']));
      expect(given(pieces(['neck', 'bracelet1']))).toEqual(new Set(['bracelet']));
      expect(given(pieces(['neck', 'bracelet1', 'bracelet2']))).toEqual(new Set(['amulet', 'bracelet']));
      const item = rollQuestGear(tier, 1, role, undefined, [], random, { setPiece: true });
      expect(item).toEqual(setPieceItem('amulet', tier, role, 1));
    },
  );

  it('pays a dreamer with no role a set piece reward as any other gear', () => {
    const random = seededSequence(hashString('quest set piece without a role'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, 1, undefined, undefined, [], random, { setPiece: true }));
    expect(rolled.some((item) => item.rarity === 'epic' || item.line !== undefined)).toBe(false);
  });

  it('rolls an item at the tier, of a base the role and path can use, at a rarity by the weights, never common', () => {
    const random = seededSequence(hashString('quest gear'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, 1, 'fighter', 'fighter-blades', [], random));
    expect(rolled.every((item) => item.tier === 3 && usableBy(item.baseId, 'fighter', 'fighter-blades') && droppableBases(3).includes(item.baseId))).toBe(true);
    expect(rolled.filter((item) => item.rarity === 'rare').length / SAMPLES).toBeCloseTo(QUEST_GEAR_RARITIES.rare / 100, 1);
    expect(rolled.some((item) => item.rarity === 'common')).toBe(false);
  });

  it.each(DREAMERS.filter(([role]) => role !== undefined))(
    'leans the lines of the gear a %s of path %s is given to their favored lines, as a drop leans them',
    (role, spec) => {
      /** How often each line comes on quest gear of a base the dreamer can use, so a dreamer with no role compares by the same bases. */
      const linesPerItem = (dreamerRole: Role | undefined, dreamerSpec: Spec | undefined): Map<string, number> => {
        const random = seededSequence(hashString(`quest lean-${dreamerRole}-${dreamerSpec}`));
        const items = Array.from({ length: SAMPLES }, () => rollQuestGear(1, 1, dreamerRole, dreamerSpec, [], random)).filter((item) =>
          usableBy(item.baseId, role, spec),
        );
        const counts = new Map<string, number>();
        for (const { affixId } of items.flatMap((item) => item.affixes)) counts.set(affixId, (counts.get(affixId) ?? 0) + 1 / items.length);
        return counts;
      };
      const leaning = linesPerItem(role, spec);
      const plain = linesPerItem(undefined, undefined);
      for (const line of FAVORED_LINES[spec ?? role!]) expect(leaning.get(line)! / plain.get(line)!, line).toBeGreaterThan(1.1);
    },
  );

  it('rolls at the rarity given in place of the weights, as a bounty pays an uncommon item', () => {
    const random = seededSequence(hashString('bounty gear'));
    const rolled = Array.from({ length: SAMPLES }, () => rollQuestGear(3, 1, 'fighter', undefined, [], random, { gearRarity: 'uncommon' }));
    expect(rolled.every((item) => item.tier === 3 && item.rarity === 'uncommon' && usableBy(item.baseId, 'fighter', undefined))).toBe(true);
  });
});

describe('set pieces in the data', () => {
  // A set piece is made only at a tier of `SET_TIERS`, so a boss or a set piece reward at another tier would give an ordinary item instead.
  it('come only from a boss some sector keeps and a quest reward at a tier set pieces are made at', () => {
    const kept = new Set(loadSectorFixtures().flatMap(({ monsterSpawns }) => monsterSpawns.map(({ kind }) => kind)));
    const bossTiers = BOSS_KIND_IDS.filter((kind) => kept.has(kind)).map((kind) => [kind, MONSTER_KINDS[kind].tier] as const);
    const rewardTiers = Object.entries(QUESTS).flatMap(([questId, quest]) => (quest.reward?.setPiece === true ? [[questId, quest.reward.gear] as const] : []));
    expect(bossTiers.length).toBeGreaterThan(0);
    expect(rewardTiers.length).toBeGreaterThan(0);
    for (const [source, tier] of [...bossTiers, ...rewardTiers]) expect(tier !== undefined && isSetTier(tier), source).toBe(true);
  });
});

describe('coinPiles', () => {
  it("splits a boss's share of 10 coins or more into five piles that add up to it, half in the first, and leaves any other in one", () => {
    const random = seededSequence(hashString('coin piles'));
    const broken: string[] = [];
    let splits = 0;
    for (let coins = 0; coins <= 600; coins += 1) {
      for (const rank of ['nightmare', 'elite', 'boss'] as const) {
        for (let sample = 0; sample < (rank === 'boss' ? 100 : 1); sample += 1) {
          splits += 1;
          const piles = coinPiles(coins, rank, random);
          const count = rank === 'boss' && coins >= 10 ? 5 : Math.min(coins, 1);
          const whole = piles.every((pile) => Number.isInteger(pile) && pile >= 1);
          const sum = piles.reduce((total, pile) => total + pile, 0);
          const half = count < 5 || piles[0] === Math.round(coins / 2);
          if (piles.length !== count || !whole || sum !== coins || !half) broken.push(`${rank} ${coins}: ${piles.join()}`);
        }
      }
    }
    expect(broken).toEqual([]);
    expect(splits).toBe(601 * 102);
  });
});

describe('coinPileSize', () => {
  it('grows at 16, 61, and 251 coins', () => {
    const sizes = [1, 15, 16, 60, 61, 250, 251, 100_000].map((amount) => coinPileSize(amount).id);
    expect(sizes).toEqual(['few', 'few', 'handful', 'handful', 'heap', 'heap', 'pouch', 'pouch']);
  });
});

describe('droppableCoins', () => {
  it('allows a whole number from 1 to the purse', () => {
    const allowed = [-1, 0, 0.5, 1, 40, 41, Number.NaN].filter((amount) => droppableCoins({ ...NO_INVENTORY, coins: 40 }, amount));
    expect(allowed).toEqual([1, 40]);
  });
});

describe('PICKUP_REACH', () => {
  /**
   * A path stops where a walker clears a body's disk, which lies up to half a cell's diagonal off the
   * cell it ends on. A rotation boss is left out, however wide. It is alone in its chamber, its summons
   * drop nothing, and its own drops fall as it lies, so it stands over no drop but one a dreamer threw
   * down there. One that holds where it rests never steps over such a drop, and one that chases steps
   * off it again.
   */
  it('reaches a drop under the widest nightmare that walks from where a path stops beside it', () => {
    const walkers = MONSTER_KIND_IDS.filter((id) => rotationMoves(id) === undefined);
    const widest = Math.max(...walkers.map((id) => MONSTER_KINDS[id].radius));
    const pathStop = widest + SOMNIO_CONSTANTS.playerRadius + PATHFINDING.bodyMargin + (PATHFINDING.cell * Math.SQRT2) / 2;
    expect(PICKUP_REACH).toBeGreaterThan(pathStop);
  });
});

describe('throwLanding', () => {
  /** A wall across the throw east from (5, 10), with a gap in it `width` wide. */
  const gapped = (width: number): SpaceCollision => {
    const depth = 10 - width / 2;
    const blockers = [
      { id: 'north', x: 5.4, z: 0, width: 0.2, depth, yaw: 0 },
      { id: 'south', x: 5.4, z: 10 + width / 2, width: 0.2, depth, yaw: 0 },
    ];
    return buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 }, { blockers })] }, TEST_REGISTRY);
  };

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
    const narrow = gapped(0.3);
    const landing = throwLanding(narrow, from, 90, distance, []);
    expect(landing.x).toBeGreaterThan(5.6);
    expect(landing.x).toBeLessThan(from.x + distance);
    expect(isLegalMove(narrow, from, { x: landing.x - PICKUP_REACH, z: 10 }, SOMNIO_CONSTANTS.playerSlimRadius, [])).toBe(true);
    // One a dreamer slips through, though it is narrower than they are in a fight, stops nothing.
    const slipped = throwLanding(gapped(2 * SOMNIO_CONSTANTS.playerSlimRadius + 0.02), from, 90, distance, []);
    expect(slipped).toEqual({ x: expect.closeTo(from.x + distance, 9) as number, z: expect.closeTo(from.z, 9) as number });
  });
});

/** The square and the inn of Edaria, with everything that stands in them. */
const TOWN = (['EdariaSquare', 'EdariaInn'] as const).map((name) => {
  const sector = readSectorFile(readSectorFixture(name), name);
  return { name, size: sector.size, collision: buildSpaceCollision({ id: name, sectors: [sector] }, bundledModelRegistry()) };
});

/** A point with room round it, at least 1 m in from the space's edge, by `random`. */
function openPoint({ size, collision }: (typeof TOWN)[number], random: () => number): Point {
  for (;;) {
    const point = { x: 1 + random() * (size.width - 2), z: 1 + random() * (size.depth - 2) };
    if (isClear(collision, point, 0.3)) return point;
  }
}

const clearOf = (point: Point, radius: number, lying: readonly LyingDrop[]): boolean =>
  lying.every((drop) => distance(drop.position, point) >= drop.radius + radius);

describe('clearLanding', () => {
  /** Every spot the rule looks at, read apart from it: each ring's, every 10 degrees from the heading. */
  const spotsOf = (from: Point, aimed: number): { toward: number; meters: number; point: Point }[] =>
    [THROW_DISTANCE, 1.25, 1.5, 1.75, 2].flatMap((meters) =>
      Array.from({ length: 36 }, (_, index) => {
        const toward = aimed + index * 10;
        return { toward, meters, point: pointAhead(from, toward, meters) };
      }),
    );

  it.each([
    ['piles of every size, any way', [10, 40, 120, 600], 8, false],
    ['a few coins, one way', [10], 20, true],
    ['handfuls, one way', [40], 12, true],
    ['pouches, any way', [600], 6, false],
  ] as const)('lands %s, on the nearest clear spot a throw reaches, and over another drop only where there is none', (label, amounts, throws, oneWay) => {
    const random = seededSequence(hashString(label));
    const broken: string[] = [];
    let moved = 0;
    let behindWalls = 0;
    for (const space of TOWN) {
      for (let round = 0; round < 8; round += 1) {
        const from = openPoint(space, random);
        const way = random() * 360;
        const lying: LyingDrop[] = Array.from({ length: Math.floor(random() * 3) }, () => ({
          position: throwLanding(space.collision, from, random() * 360, 1 + random(), []),
          radius: ITEM_DROP_RADIUS,
        }));
        for (let thrown = 0; thrown < throws; thrown += 1) {
          const { radius } = coinPileSize(amounts[Math.floor(random() * amounts.length)]!);
          const aimed = oneWay ? way : random() * 360;
          const position = clearLanding(space.collision, from, aimed, THROW_DISTANCE, [], radius, lying);
          const asked = throwLanding(space.collision, from, aimed, THROW_DISTANCE, []);
          const where = `${space.name}, round ${round}, throw ${thrown}`;
          if (clearOf(asked, radius, lying)) {
            if (distance(position, asked) > 0) broken.push(`${where} left a clear landing`);
          } else {
            moved += 1;
            const reached = ({ toward, meters, point }: ReturnType<typeof spotsOf>[number]): boolean =>
              distance(throwLanding(space.collision, from, toward, meters, []), point) < 1e-6;
            const spots = spotsOf(from, aimed).filter((spot) => clearOf(spot.point, radius, lying));
            const taken = spots.find((spot) => distance(spot.point, position) < 1e-6);
            const nearer = taken === undefined ? spots : spots.filter((spot) => distance(spot.point, asked) < distance(position, asked) - 1e-6);
            if (taken !== undefined && nearer.length > 0) behindWalls += 1;
            if (nearer.some(reached)) broken.push(`${where} passed a nearer spot over`);
            if (taken === undefined ? distance(position, asked) > 0 : !reached(taken)) broken.push(`${where} landed on none of the spots`);
          }
          lying.push({ position, radius });
        }
      }
    }
    expect(broken).toEqual([]);
    expect(moved).toBeGreaterThan(60);
    expect(behindWalls).toBeGreaterThan(15);
  });
});

describe('scatterLandings', () => {
  const FROM = { x: 10, z: 10 };
  const random = seededSequence(hashString('scatter'));

  it('fans drops that have the room out round where the nightmare stood, no two on one heading, each the scatter distance out in open ground', () => {
    for (let count = 1; count <= 6; count += 1) {
      for (let sample = 0; sample < 200; sample += 1) {
        const landings = scatterLandings(OPEN_FIELD, FROM, Array<number>(count).fill(0), [], [], random);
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

  it("lays a boss's coins and items clear of each other and of what lies there, but for a burst in twelve", () => {
    const square = TOWN[0]!;
    const bursts = 300;
    let overlapping = 0;
    for (let burst = 0; burst < bursts; burst += 1) {
      const from = openPoint(square, random);
      const lying = [{ position: throwLanding(square.collision, from, random() * 360, 1.5, []), radius: ITEM_DROP_RADIUS }];
      const coins = coinPiles([150, 300, 450][burst % 3]!, 'boss', random).map((pile) => coinPileSize(pile).radius);
      const radii = [...coins, ...Array<number>(4).fill(ITEM_DROP_RADIUS)];
      const landings = scatterLandings(square.collision, from, radii, [], lying, random);
      const laid = [...lying, ...landings.map((position, index) => ({ position, radius: radii[index]! }))];
      if (laid.some((drop, index) => !clearOf(drop.position, drop.radius, laid.slice(0, index)))) overlapping += 1;
    }
    expect(overlapping / bursts).toBeLessThan(0.08);
  });

  it('leaves the drops of one driven off in deep water by the shore, where a dreamer comes', () => {
    const lake = { id: 'lake', x: 8, z: 7, width: 5, depth: 6, yaw: 0, deepWater: true as const };
    const collision = buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 }, { blockers: [lake] })] }, TEST_REGISTRY);
    for (const landing of scatterLandings(collision, FROM, Array<number>(6).fill(ITEM_DROP_RADIUS), [], [], random)) {
      expect(landing.x).toBeLessThan(lake.x);
      const stood = { x: lake.x - SOMNIO_CONSTANTS.playerRadius - 0.1, z: FROM.z };
      expect(distance(stood, landing)).toBeLessThanOrEqual(SCATTER_DISTANCE.max + 0.3);
    }
  });

  it('lands every drop short of the walls round where the nightmare stood', () => {
    /** Walls closer than the scatter distance on every side. */
    const walls = [
      { id: 'north', x: 8, z: 8.6, width: 4, depth: 0.2, yaw: 0 },
      { id: 'south', x: 8, z: 11.2, width: 4, depth: 0.2, yaw: 0 },
      { id: 'west', x: 8.6, z: 8, width: 0.2, depth: 4, yaw: 0 },
      { id: 'east', x: 11.2, z: 8, width: 0.2, depth: 4, yaw: 0 },
    ];
    const boxed = buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 }, { blockers: walls })] }, TEST_REGISTRY);
    for (let sample = 0; sample < 200; sample += 1) {
      for (const landing of scatterLandings(boxed, FROM, Array<number>(4).fill(ITEM_DROP_RADIUS), [], [], random)) {
        expect(Math.abs(landing.x - FROM.x)).toBeLessThan(1.2);
        expect(Math.abs(landing.z - FROM.z)).toBeLessThan(1.2);
      }
    }
  });
});
