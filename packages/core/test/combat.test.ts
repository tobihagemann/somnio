import { describe, expect, it } from 'vitest';
import { CONDITIONS } from '@somnio/protocol';
import {
  THREAT_CLOSE_SHARE,
  attackRefusal,
  avoidanceOf,
  balancePerSecond,
  criticalAmount,
  dreamerCritChance,
  nightmareCritChance,
  threatStanding,
  offHandSwing,
  sureStepped,
  conditionMidpoint,
  conditionOf,
  engageAction,
  fullPools,
  gaitAllowed,
  handAllows,
  harmTaken,
  shieldedHarm,
  maxPools,
  mendAmount,
  spiritPerSecond,
  listeningRank,
  trueAim,
  statsOf,
  countingStats,
  footingAfterBlow,
  FRESH_FOOTING,
  offHandCostShare,
  swingFreed,
  wardShare,
  raiseSecondsFor,
  raiseWorkOver,
  mendReaches,
  raiseReach,
  raises,
  reaches,
  strikeChance,
  swingAllowed,
  swingFor,
  swingGivenBack,
  swingMeets,
  facesStrike,
  swingsBeforeStumbling,
  wholeAmount,
  wokenEnergy,
} from '../src/combat.ts';
import type { Swing } from '../src/combat.ts';
import { heading } from '../src/heading.ts';
import { NO_STATS, countingEquipment } from '../src/items.ts';
import type { Equipment, Item } from '../src/items.ts';
import type { Progression } from '../src/progression.ts';
import { monsterKind } from '../src/monsterKinds.ts';
import { NO_SET_BONUSES } from '../src/sets.ts';
import type { TalentId } from '../src/talents.ts';
import { holding, common } from './support/items.ts';
import { talents } from './support/talents.ts';

/** The stats of a dreamer of the role holding the talents given and wearing nothing. */
const ranked = (held: Partial<Record<TalentId, number>>, role: Progression['role'] = undefined) => statsOf({}, { role, talents: talents(held) });

describe('conditionOf', () => {
  it.each([
    [100, 'hale'],
    [99, 'grazed'],
    [76, 'grazed'],
    [75, 'wounded'],
    [51, 'wounded'],
    [50, 'hurt'],
    [26, 'hurt'],
    [25, 'failing'],
    [1, 'failing'],
    [0, 'fallen'],
  ] as const)('reads %i of 100 as %s', (current, condition) => {
    expect(conditionOf(current, 100)).toBe(condition);
  });

  it('bands by the share of the maximum, not by the number', () => {
    expect(conditionOf(100, 150)).toBe('wounded');
    expect(conditionOf(113, 150)).toBe('grazed');
    expect(conditionOf(150, 150)).toBe('hale');
  });

  it('takes the middle of each band as what a health known only by its band shows', () => {
    expect(CONDITIONS.map(conditionMidpoint)).toEqual([1, 0.875, 0.625, 0.375, 0.125, 0]);
  });
});

describe('gaitAllowed', () => {
  it('holds a braced dreamer below a run, and leaves every gait else as asked', () => {
    expect(gaitAllowed('run', ['braced'])).toBe('jog');
    expect(gaitAllowed('jog', ['braced'])).toBe('jog');
    expect(gaitAllowed('walk', ['braced'])).toBe('walk');
    expect(gaitAllowed('run', [])).toBe('run');
    expect(gaitAllowed('run', ['challenged'])).toBe('run');
  });

  it('holds a dreamer dragging a body to a walk, whatever they ask for', () => {
    expect(gaitAllowed('run', [], true)).toBe('walk');
    expect(gaitAllowed('jog', ['braced'], true)).toBe('walk');
  });

  it('lets a braced dreamer of Sure Step run', () => {
    expect(sureStepped(talents({ 'sure-step': 1 }))).toBe(true);
    expect(gaitAllowed('run', ['braced'], false, true)).toBe('run');
    expect(gaitAllowed('run', ['braced'], false, sureStepped([]))).toBe('jog');
  });
});

describe('recovery', () => {
  it("is each role's own rate of Balance, the Fighter's fastest, quickened by a quarter with each Balance Recovery rank", () => {
    expect([balancePerSecond('fighter', []), balancePerSecond('healer', []), balancePerSecond('mystic', []), balancePerSecond(undefined, [])]).toEqual([
      14, 13, 7, 13,
    ]);
    expect(balancePerSecond('fighter', talents({ 'balance-recovery': 2 }))).toBe(21);
  });

  it('gives Spirit back slowly in a fight, faster by its share of gear, and quickly outside one for everyone', () => {
    expect(spiritPerSecond(NO_STATS, true)).toBe(1);
    expect(spiritPerSecond({ ...NO_STATS, spiritRecovery: 15 }, true)).toBeCloseTo(1.15, 9);
    expect(spiritPerSecond(NO_STATS, false)).toBe(10);
    expect(spiritPerSecond({ ...NO_STATS, spiritRecovery: 15 }, false)).toBe(10);
  });

  it('gives Spirit back in a fight one more time as fast for each rank of Listening that holds, and outside one as fast as ever', () => {
    expect([0, 1, 2].map((listening) => spiritPerSecond({ ...NO_STATS, spiritRecovery: 50 }, true, listening))).toEqual([1.5, 3, 4.5]);
    expect(spiritPerSecond(NO_STATS, false, 2)).toBe(10);
  });

  it('holds Listening only once its holder has stood still for 2 s', () => {
    const listening = talents({ listening: 2 });
    expect([listeningRank(listening, 1.99), listeningRank(listening, 2), listeningRank(talents({}), 60)]).toEqual([0, 2, 0]);
  });
});

describe('trueAim', () => {
  it('makes the blow after a miss sure to land, and from the second rank free', () => {
    expect(trueAim(talents({ 'true-aim': 1 }), true)).toEqual({ sure: true, free: false });
    expect(trueAim(talents({ 'true-aim': 2 }), true)).toEqual({ sure: true, free: true });
  });

  it('changes nothing after a blow that landed, or without the talent', () => {
    expect(trueAim(talents({ 'true-aim': 2 }), false)).toEqual({ sure: false, free: false });
    expect(trueAim(talents({ momentum: 2 }), true)).toEqual({ sure: false, free: false });
  });
});

describe('swingFor', () => {
  const cudgel = common('cudgel');

  it('swings bare hands for less cost and less harm than the cudgel', () => {
    expect(swingFor(undefined, NO_STATS)).toEqual({ damage: 4, balanceCost: 8, seconds: 1, strike: 4 });
    expect(swingFor(cudgel, NO_STATS)).toEqual({ damage: 8, balanceCost: 18, seconds: 1, strike: 8 });
  });

  it('swings each weapon at its own speed, an ability striking by its damage a second whatever the speed', () => {
    expect(swingFor(common('dagger'), NO_STATS)).toEqual({ damage: 6, balanceCost: 8, seconds: 0.8, strike: 7.5 });
    expect(swingFor(common('war-axe'), NO_STATS)).toEqual({ damage: 36, balanceCost: 54, seconds: 1.5, strike: 24 });
  });

  it('does not swing what is no weapon', () => {
    expect(swingFor(common('moonstone'), NO_STATS)).toBeUndefined();
    expect(swingFor(common('shield'), NO_STATS)).toBeUndefined();
  });

  it('adds damage with Strike and shortens the pause with Follow-Through', () => {
    expect(swingFor(cudgel, ranked({ strike: 2 }))).toMatchObject({ damage: 14, seconds: 1 });
    expect(swingFor(undefined, ranked({ 'follow-through': 3 }))).toMatchObject({ damage: 4, seconds: 0.7 });
  });

  it("adds Strike's damage for each second of the weapon's speed, so as much a second to a quick weapon as to a slow one", () => {
    expect(swingFor(common('dagger'), ranked({ strike: 2 }))).toMatchObject({ damage: 6 + 6 * 0.8, seconds: 0.8, strike: 7.5 + 6 });
    expect(swingFor(common('war-axe'), ranked({ strike: 2 }))).toMatchObject({ damage: 36 + 6 * 1.5, seconds: 1.5, strike: 24 + 6 });
  });

  it('adds the damage and the swing speed of gear', () => {
    expect(swingFor(cudgel, { ...NO_STATS, damage: 2, swingSpeed: 5 })).toEqual({ damage: 10, balanceCost: 18, seconds: 0.95, strike: 10 });
  });

  it("raises a weapon's damage by its rarity, a Magic one's by a tenth and a Rare one's by a fifth, its lines on top", () => {
    expect(swingFor({ ...cudgel, rarity: 'uncommon' }, NO_STATS)).toEqual({ damage: 8.8, balanceCost: 18, seconds: 1, strike: 8.8 });
    expect(swingFor({ ...common('dagger'), rarity: 'rare' }, { ...NO_STATS, damage: 2 })).toEqual({
      damage: expect.closeTo(7.2 + 2 * 0.8),
      balanceCost: 8,
      seconds: 0.8,
      strike: expect.closeTo(9 + 2),
    });
  });
});

describe('a weapon in the off hand', () => {
  const mighty = (baseId: 'dagger' | 'sword', value: number) => ({
    ...common(baseId),
    rarity: 'uncommon' as const,
    affixes: [{ affixId: 'damage' as const, value }],
  });
  const equipment: Equipment = { mainHand: mighty('sword', 3), offHand: mighty('dagger', 2), hands: mighty('dagger', 1) };
  const stats = statsOf(equipment, { role: 'fighter', talents: talents({ strike: 1 }) });

  it("counts toward no swing of the main hand: only the main hand's own lines and the rest of the gear do", () => {
    expect(stats.damage).toBe(3 + 3 + 1);
    expect(swingFor(equipment.mainHand, stats)!.damage).toBeCloseTo(13.2 + 7 * 1.1);
  });

  it('counts its other lines for the dreamer, as any worn item does', () => {
    const poised = {
      ...common('dagger'),
      rarity: 'uncommon' as const,
      affixes: [
        { affixId: 'balance' as const, value: 8 },
        { affixId: 'swing-speed' as const, value: 5 },
      ],
    };
    expect(statsOf({ mainHand: common('sword'), offHand: poised }, { role: 'fighter', talents: [] })).toEqual({ ...NO_STATS, balanceMax: 8 });
  });

  it("swings once each swing of the main hand, for 35% of what it does a second in the main hand, its own lines in the main hand's place, at its own Balance a second", () => {
    // The Magic dagger's 6.6 and 6 Damage a second over its 0.8 s, then its 8 Balance, each taken over the sword's 1.1 s.
    expect(offHandSwing(equipment, stats)).toEqual({
      damage: expect.closeTo((6.6 + 6 * 0.8) * (1.1 / 0.8) * 0.35),
      balanceCost: 11,
      seconds: 1.1,
      strike: expect.closeTo((8.25 + 6) * 0.35),
    });
    expect(offHandSwing({ mainHand: common('sword'), offHand: common('shield') }, NO_STATS)).toBeUndefined();
    expect(offHandSwing({ offHand: common('dagger') }, NO_STATS)).toEqual({ damage: 7.5 * 0.35, balanceCost: 10, seconds: 1, strike: 7.5 * 0.35 });
  });
});

describe('swingFreed', () => {
  const missed = { ...FRESH_FOOTING, lastMissed: true };

  it('frees both hands while an effect held frees the swings, after a miss by True Aim at rank 2, and in a Flurry by Borrowed Time', () => {
    for (const hand of ['mainHand', 'offHand'] as const) {
      expect(swingFreed(hand, FRESH_FOOTING, [], ['rallied']), hand).toBe(true);
      expect([swingFreed(hand, missed, talents({ 'true-aim': 2 }), []), swingFreed(hand, missed, talents({ 'true-aim': 1 }), [])], hand).toEqual([true, false]);
      expect(
        [swingFreed(hand, FRESH_FOOTING, talents({ 'borrowed-time': 1 }), ['flurrying']), swingFreed(hand, FRESH_FOOTING, [], ['flurrying'])],
        hand,
      ).toEqual([true, false]);
    }
    expect(swingFreed('mainHand', FRESH_FOOTING, talents({ 'true-aim': 2, 'borrowed-time': 1 }), [])).toBe(false);
  });

  it("frees the main hand's swing a Riposte left, and the off hand's after a main-hand swing that landed by Alternating Hands at rank 2", () => {
    const riposted = { ...FRESH_FOOTING, riposteFree: true };
    const landed = { ...FRESH_FOOTING, mainLanded: true };
    expect([swingFreed('mainHand', riposted, [], []), swingFreed('offHand', riposted, [], [])]).toEqual([true, false]);
    expect([
      swingFreed('offHand', landed, talents({ 'alternating-hands': 2 }), []),
      swingFreed('mainHand', landed, talents({ 'alternating-hands': 2 }), []),
    ]).toEqual([true, false]);
    expect(swingFreed('offHand', landed, talents({ 'alternating-hands': 1 }), [])).toBe(false);
    expect(swingFreed('offHand', FRESH_FOOTING, talents({ 'alternating-hands': 2 }), [])).toBe(false);
  });

  it("costs a Twinblade's off hand half after a main-hand swing that landed by Alternating Hands, none at rank 2, else all", () => {
    expect([1, 2].map((rank) => offHandCostShare(talents({ 'alternating-hands': rank }), true))).toEqual([0.5, 0]);
    expect([offHandCostShare(talents({ 'alternating-hands': 2 }), false), offHandCostShare([], true)]).toEqual([1, 1]);
  });
});

describe('footingAfterBlow', () => {
  const at = { attackerId: 'self', targetId: 'monster:1' };
  const riposte = talents({ riposte: 2 });

  it('reads whether their own blow missed, unless evaded, and whether their own swing of the main hand landed, spending a Riposte', () => {
    const riposted = { ...FRESH_FOOTING, riposteFree: true };
    expect(footingAfterBlow(riposted, { ...at, hit: false }, 'self', true, [])).toEqual({ lastMissed: true, mainLanded: false, riposteFree: false });
    expect(footingAfterBlow(riposted, { ...at, hit: true }, 'self', true, [])).toEqual({ lastMissed: false, mainLanded: true, riposteFree: false });
    expect(footingAfterBlow({ ...riposted, mainLanded: true }, { ...at, hit: false, evaded: true }, 'self', true, [])).toEqual({
      lastMissed: false,
      mainLanded: false,
      riposteFree: false,
    });
    // An ability's blow and the off hand's swing say only whether it missed.
    expect(footingAfterBlow(riposted, { ...at, hit: true }, 'self', false, [])).toEqual({ ...riposted, lastMissed: false });
    expect(footingAfterBlow(riposted, { ...at, hit: false, hand: 'offHand' }, 'self', true, [])).toEqual({ ...riposted, lastMissed: true });
  });

  it("frees their next main-hand swing on a nightmare's miss at them by Riposte at rank 2, and reads no one else's blow", () => {
    const struck = { attackerId: 'monster:1', targetId: 'self' };
    expect(footingAfterBlow(FRESH_FOOTING, { ...struck, hit: false }, 'self', false, riposte)).toEqual({ ...FRESH_FOOTING, riposteFree: true });
    expect(footingAfterBlow(FRESH_FOOTING, { ...struck, hit: false }, 'self', false, talents({ riposte: 1 }))).toEqual(FRESH_FOOTING);
    expect(footingAfterBlow(FRESH_FOOTING, { ...struck, hit: true }, 'self', false, riposte)).toEqual(FRESH_FOOTING);
    expect(footingAfterBlow(FRESH_FOOTING, { ...at, attackerId: 'other', hit: false }, 'self', true, riposte)).toEqual(FRESH_FOOTING);
  });
});

describe('swingAllowed', () => {
  const cudgel = common('cudgel');

  it('is the swing of what is in the main hand while the balance covers its cost, to the last point', () => {
    expect(swingAllowed([], cudgel, NO_STATS, 18, false)).toEqual(swingFor(cudgel, NO_STATS));
    expect(swingAllowed([], undefined, NO_STATS, 8, false)).toEqual(swingFor(undefined, NO_STATS));
  });

  it('is short with less balance than its cost, spending all that is left, down to a single point, and none with no balance', () => {
    expect(swingAllowed([], cudgel, NO_STATS, 17, false)).toEqual({ ...swingFor(cudgel, NO_STATS), balanceCost: 17, short: true });
    expect(swingAllowed([], cudgel, NO_STATS, 1, false)).toEqual({ ...swingFor(cudgel, NO_STATS), balanceCost: 1, short: true });
    expect(swingAllowed([], cudgel, NO_STATS, 0, false)).toBeUndefined();
  });

  it('costs nothing while the swing is freed of Balance, at any balance', () => {
    expect(swingAllowed([], cudgel, NO_STATS, 0, true)).toEqual({ ...swingFor(cudgel, NO_STATS), balanceCost: 0 });
  });

  it('is none with something in the main hand that does not swing', () => {
    expect(swingAllowed([], common('moonstone'), NO_STATS, 100, true)).toBeUndefined();
  });

  it('is none while a quest held forbids striking, and is not held back by one that does not', () => {
    expect(swingAllowed([{ questId: 'fighter-trial' }, { questId: 'healer-trial' }], cudgel, NO_STATS, 100, false)).toBeUndefined();
    expect(swingAllowed([{ questId: 'fighter-trial' }], cudgel, NO_STATS, 100, false)).toEqual(swingFor(cudgel, NO_STATS));
  });

  it("gives back half a swing's cost as it lands, whole", () => {
    expect([18, 24, 8, 0].map(swingGivenBack)).toEqual([9, 12, 4, 0]);
  });
});

describe('swingsBeforeStumbling', () => {
  const swing = (balanceCost: number, seconds = 1): Swing => ({ damage: 0, balanceCost, seconds, strike: 0 });

  it("counts the swings made in full from a full pool, each costing its Balance less what landing gives back at a dreamer's chance, with recovery between", () => {
    // Each swing of 20 costs 20 less three quarters of 10 back less 5 recovered, 7.5, so the 12th finds less than 20 left.
    expect(swingsBeforeStumbling([swing(20)], 100, 5)).toBe(11);
    expect(swingsBeforeStumbling([swing(120)], 100, 50)).toBe(0);
  });

  it('is never where recovery keeps up, and more past the swings it counts', () => {
    expect(swingsBeforeStumbling([swing(20)], 100, 15)).toBe('never');
    expect(swingsBeforeStumbling([swing(20)], 100, 12)).toBe('more');
  });

  it("takes a Twinblade's two hands in turn, each its own cost", () => {
    // 40, then 33.75 after the main hand's 10, 15 after the off hand's 30, 8.75 after the main hand's, short of the off hand's 30.
    expect(swingsBeforeStumbling([swing(10), swing(30)], 40, 0)).toBe(3);
  });
});

describe('what a swing meets', () => {
  const SOUTH = heading(0);
  const ghost = (x: number, z: number) => ({ x, z, radius: 0.3 });

  it('reaches a body as far as contact and the reach slack, and no further', () => {
    expect(reaches({ x: 0, z: 0 }, ghost(0, 0.85))).toBe(true);
    expect(reaches({ x: 0, z: 0 }, ghost(0, 0.86))).toBe(false);
  });

  it('meets a body in reach inside the arc in front', () => {
    const edge = { x: Math.sin(Math.PI / 3) * 0.8, z: Math.cos(Math.PI / 3) * 0.8 };
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(0, 0.8))).toBe(true);
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(edge.x - 0.01, edge.z))).toBe(true);
    expect(swingMeets({ x: 0, z: 0 }, heading(90), ghost(0.8, 0))).toBe(true);
  });

  it('meets nothing beside, behind, or out of reach', () => {
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(0.8, 0))).toBe(false);
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(0, -0.8))).toBe(false);
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(0, 0.9))).toBe(false);
  });

  it('meets a body the dreamer stands inside wherever they face', () => {
    expect(swingMeets({ x: 0, z: 0 }, SOUTH, ghost(0, -0.2))).toBe(true);
  });
});

describe('facesStrike', () => {
  const SOUTH = heading(0);

  it('faces a strike from the half in front, its edge included', () => {
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: 0, z: 1 })).toBe(true);
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: 1, z: 0 })).toBe(true);
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: -1, z: 0 })).toBe(true);
    expect(facesStrike({ x: 0, z: 0 }, heading(90), { x: 0, z: -1 })).toBe(true);
  });

  it('faces no strike from behind the edge', () => {
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: 1, z: -0.01 })).toBe(false);
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: 0, z: -1 })).toBe(false);
    expect(facesStrike({ x: 0, z: 0 }, heading(90), { x: -1, z: 0 })).toBe(false);
  });

  it('faces a strike from a nightmare the dreamer stands inside wherever they face', () => {
    expect(facesStrike({ x: 0, z: 0 }, SOUTH, { x: 0, z: -0.2 })).toBe(true);
  });
});

describe('engageAction', () => {
  const cudgel = common('cudgel');
  const moonstone = common('moonstone');

  it('attacks a nightmare with the main hand empty or holding a weapon, whatever the off hand holds and whoever engages it', () => {
    expect(engageAction('nightmare', undefined, {}, [])).toBe('attack');
    expect(engageAction('nightmare', 'healer', holding(cudgel, undefined), [])).toBe('attack');
    expect(engageAction('nightmare', 'healer', holding(undefined, moonstone), [])).toBe('attack');
    expect(engageAction('nightmare', 'mystic', holding(undefined, common('wand')), [])).toBe('attack');
    expect(engageAction('nightmare', 'fighter', holding(cudgel, common('shield')), [])).toBe('attack');
  });

  it('does not attack with something in the main hand that does not swing', () => {
    expect(engageAction('nightmare', 'healer', holding(moonstone, undefined), [])).toBeUndefined();
  });

  it('mends a dreamer only for a Healer with the Moonstone in the off hand', () => {
    expect(engageAction('dreamer', 'healer', holding(undefined, moonstone), [])).toBe('mend');
    expect(engageAction('dreamer', 'healer', holding(cudgel, moonstone), [])).toBe('mend');
    expect(engageAction('dreamer', 'healer', {}, [])).toBeUndefined();
    expect(engageAction('dreamer', 'healer', holding(cudgel, undefined), [])).toBeUndefined();
    expect(engageAction('dreamer', 'healer', holding(moonstone, undefined), [])).toBeUndefined();
    expect(engageAction('dreamer', 'fighter', holding(undefined, moonstone), [])).toBeUndefined();
    expect(engageAction('dreamer', 'mystic', holding(undefined, moonstone), [])).toBeUndefined();
    expect(engageAction('dreamer', undefined, holding(undefined, moonstone), [])).toBeUndefined();
  });

  it('attacks or mends, by the target, for a Healer holding a weapon and the Moonstone', () => {
    const both = holding(cudgel, moonstone);
    expect([engageAction('nightmare', 'healer', both, []), engageAction('dreamer', 'healer', both, [])]).toEqual(['attack', 'mend']);
  });

  it('does not attack while a quest held forbids striking, and still mends', () => {
    const trial = [{ questId: 'healer-trial' as const }];
    expect(engageAction('nightmare', undefined, {}, trial)).toBeUndefined();
    expect(engageAction('nightmare', undefined, {}, [{ questId: 'fighter-trial' as const }])).toBe('attack');
    expect(engageAction('dreamer', 'healer', holding(undefined, moonstone), trial)).toBe('mend');
  });

  it('names why it cannot attack, the hand before a quest that forbids striking', () => {
    const trial = [{ questId: 'healer-trial' as const }];
    expect(attackRefusal({}, [])).toBeUndefined();
    expect(attackRefusal({}, trial)).toBe('striking');
    expect(attackRefusal(holding(moonstone, undefined), trial)).toBe('hand');
  });

  it('does nothing without a target it can act on', () => {
    expect(engageAction(undefined, 'healer', holding(cudgel, moonstone), [])).toBeUndefined();
  });
});

describe('mendReaches', () => {
  it.each([
    [1, 3],
    [2, 4],
    [3, 5],
  ])('reaches with Touch at rank %i as far as %f m, center to center, and no further', (touch, meters) => {
    const held = talents({ touch });
    expect(mendReaches({ x: 0, z: 0 }, { x: 0, z: 0 }, held)).toBe(true);
    expect(mendReaches({ x: 0, z: 0 }, { x: meters, z: 0 }, held)).toBe(true);
    expect(mendReaches({ x: 0, z: 0 }, { x: meters + 0.01, z: 0 }, held)).toBe(false);
  });

  it('reaches 2 m further for each rank of Far Light', () => {
    expect(mendReaches({ x: 0, z: 0 }, { x: 7, z: 0 }, talents({ touch: 1, 'far-light': 2 }))).toBe(true);
    expect(mendReaches({ x: 0, z: 0 }, { x: 7.01, z: 0 }, talents({ touch: 1, 'far-light': 2 }))).toBe(false);
  });
});

describe('raises', () => {
  it('takes Drawing Back', () => {
    expect(raises(talents({ touch: 2 }))).toBe(false);
    expect(raises(talents({ touch: 2, 'drawing-back': 1 }))).toBe(true);
  });
});

describe('wokenEnergy', () => {
  const energy = { healthCurrent: 0, healthMax: 101, balanceCurrent: 3, balanceMax: 90, spiritCurrent: 77, spiritMax: 81 };

  it('leaves each pool at a quarter of its maximum, rounded up, and half for a Vigil', () => {
    expect(wokenEnergy(energy, 'sopors')).toEqual({ ...energy, healthCurrent: 26, balanceCurrent: 23, spiritCurrent: 21 });
    expect(wokenEnergy(energy, 'vigils')).toEqual({ ...energy, healthCurrent: 51, balanceCurrent: 45, spiritCurrent: 41 });
  });
});

describe('raiseReach', () => {
  it('is touch, and 5 m, center to center, with Swift Return', () => {
    expect(raiseReach(talents({ touch: 2, 'drawing-back': 1 }))).toBeCloseTo(0.85);
    expect(raiseReach(talents({ touch: 2, 'drawing-back': 1, 'swift-return': 1 }))).toBe(5);
  });
});

describe('strikeChance', () => {
  const ghost = monsterKind('ghost');

  it("is the kind's own, whatever the balance, and rises by 15 in 100 while the dreamer stumbles", () => {
    expect(strikeChance(ghost, NO_STATS, [], true)).toBeCloseTo(0.6, 9);
    expect(strikeChance(ghost, NO_STATS, ['stumbling'], true)).toBeCloseTo(0.75, 9);
  });

  it('falls with Guard, from ranks and from gear', () => {
    expect(strikeChance(ghost, ranked({ guard: 3 }), [], true)).toBeCloseTo(0.36, 9);
    expect(strikeChance(ghost, { ...NO_STATS, guard: 10 }, [], true)).toBeCloseTo(0.5, 9);
  });

  it("is the kind's own from behind, whatever the Guard, and still rises while the dreamer stumbles", () => {
    expect(strikeChance(ghost, ranked({ guard: 3 }), [], false)).toBeCloseTo(0.6, 9);
    expect(strikeChance(ghost, { ...NO_STATS, guard: 10 }, ['stumbling'], false)).toBeCloseTo(0.75, 9);
  });

  it('stays a chance', () => {
    expect(strikeChance({ ...ghost, hitChance: 0.95 }, NO_STATS, ['stumbling'], true)).toBe(1);
    expect(strikeChance({ ...ghost, hitChance: 0.1 }, ranked({ guard: 3 }), [], true)).toBe(0);
  });
});

describe('critical strikes', () => {
  const precise = (critChance: number, mendCritChance = 0) => ({ ...NO_STATS, critChance, mendCritChance });

  it("are a dreamer's 5 in 100, raised by what their talents and gear add", () => {
    expect(dreamerCritChance(NO_STATS, 'harm')).toBeCloseTo(0.05, 9);
    expect(dreamerCritChance(statsOf({}, { role: 'fighter', talents: talents({ 'keen-eye': 3 }) }), 'harm')).toBeCloseTo(0.08, 9);
    const gloves: Item = { baseId: 'gloves', tier: 3, rarity: 'uncommon', affixes: [{ affixId: 'crit', value: 4 }], requiredLevel: 13 };
    expect(dreamerCritChance(statsOf({ hands: gloves }, { role: undefined, talents: [] }), 'harm')).toBeCloseTo(0.09, 9);
  });

  it("raise a Healer's heals alone by Welling Light, and every heal by Critical Strike", () => {
    const healer = statsOf({}, { role: 'healer', talents: talents({ 'welling-light': 2 }) });
    expect(dreamerCritChance(healer, 'heal')).toBeCloseTo(0.07, 9);
    expect(dreamerCritChance(healer, 'harm')).toBeCloseTo(0.05, 9);
    expect(dreamerCritChance(precise(3), 'heal')).toBeCloseTo(0.08, 9);
  });

  it('take no more than 25 in 100 from talents and gear together, a bonus of the moment riding above it', () => {
    expect(dreamerCritChance(precise(40), 'harm')).toBeCloseTo(0.3, 9);
    expect(dreamerCritChance(precise(20, 10), 'heal')).toBeCloseTo(0.3, 9);
    expect(dreamerCritChance(precise(40), 'harm', 15)).toBeCloseTo(0.45, 9);
  });

  it("are a nightmare's 5 in 100 at a dreamer, a fifth of one more for each level it stands above them, none less below", () => {
    expect(nightmareCritChance(10, 10, [])).toBeCloseTo(0.05, 9);
    expect(nightmareCritChance(14, 10, [])).toBeCloseTo(0.058, 9);
    expect(nightmareCritChance(6, 10, [])).toBeCloseTo(0.05, 9);
  });

  it('come 25 in 100 more often at a dreamer who stumbles', () => {
    expect(nightmareCritChance(10, 10, ['stumbling'])).toBeCloseTo(0.3, 9);
    expect(nightmareCritChance(12, 10, ['stumbling', 'braced'])).toBeCloseTo(0.304, 9);
  });

  it('land harm twice over and give a heal half again', () => {
    expect(criticalAmount(13, 'harm')).toBe(26);
    expect(criticalAmount(10, 'heal')).toBe(15);
  });
});

describe('avoidanceOf', () => {
  it('reads a miss at a dreamer as blocked by a shield, else parried by a weapon in either hand, else dodged', () => {
    expect(avoidanceOf(holding(common('sword'), common('shield')), true)).toBe('block');
    expect(avoidanceOf(holding(undefined, common('shield')), true)).toBe('block');
    expect(avoidanceOf(holding(common('sword'), common('moonstone')), true)).toBe('parry');
    expect(avoidanceOf(holding(undefined, common('dagger')), true)).toBe('parry');
    expect(avoidanceOf(holding(undefined, common('wand')), true)).toBe('dodge');
    expect(avoidanceOf({}, true)).toBe('dodge');
  });

  it('reads a miss from behind as a plain miss, whatever the dreamer holds', () => {
    expect(avoidanceOf(holding(common('sword'), common('shield')), false)).toBeUndefined();
    expect(avoidanceOf(holding(undefined, common('dagger')), false)).toBeUndefined();
    expect(avoidanceOf({}, false)).toBeUndefined();
  });
});

describe('threatStanding', () => {
  const table = (entries: Record<string, number>): Map<string, number> => new Map(Object.entries(entries));

  it('holds it firmly while no one comes within nine tenths of their threat, their lead the share', () => {
    expect(THREAT_CLOSE_SHARE).toBe(0.9);
    expect(threatStanding(table({ me: 100, you: 80 }), 'me', 'me')).toEqual({ status: 3, share: 125 });
    expect(threatStanding(table({ me: 100 }), 'me', 'me')).toEqual({ status: 3 });
  });

  it('holds it insecurely once another comes within nine tenths', () => {
    expect(threatStanding(table({ me: 100, you: 90 }), 'me', 'me')).toEqual({ status: 2, share: 111 });
  });

  it('is close to pulling it from another within nine tenths of their threat, and not beyond', () => {
    expect(threatStanding(table({ me: 95, you: 100 }), 'me', 'you')).toEqual({ status: 1, share: 95 });
    expect(threatStanding(table({ me: 60, you: 100 }), 'me', 'you')).toEqual({ status: 0, share: 60 });
  });

  it('reads against whom it is after, though a Challenge holds it on less threat than theirs', () => {
    expect(threatStanding(table({ me: 150, you: 100 }), 'me', 'you')).toEqual({ status: 1, share: 150 });
  });

  it('stands at 0 off its table, and with no one it is after against the highest on it', () => {
    expect(threatStanding(table({ you: 100 }), 'me', 'you')).toEqual({ status: 0 });
    expect(threatStanding(table({ me: 50, you: 100 }), 'me', undefined)).toEqual({ status: 0, share: 50 });
    expect(threatStanding(table({ me: 0, you: 0 }), 'me', 'you')).toEqual({ status: 1 });
  });
});

describe('whole amounts', () => {
  it('rounds an amount once, half up', () => {
    expect(wholeAmount(4.5)).toBe(5);
    expect(wholeAmount(4.49)).toBe(4);
    expect(wholeAmount(3.5)).toBe(4);
    expect(wholeAmount(0.4)).toBe(0);
    expect(wholeAmount(9)).toBe(9);
  });

  it('lands a hit whole by every effect on either side, and never less than 1', () => {
    expect(harmTaken(9, [], [])).toBe(9);
    expect(harmTaken(9, [], ['braced'])).toBe(5);
    expect(harmTaken(7, [], ['braced'])).toBe(4);
    expect(harmTaken(1, [], ['braced'])).toBe(1);
    expect(harmTaken(9, ['braced'], ['challenged'])).toBe(9);
    expect(harmTaken(9, ['weakened'], [])).toBe(5);
    expect(harmTaken(9, ['weakened'], ['braced'])).toBe(3);
  });

  it("lets a shield take what it holds of a hit's share before the rest is made whole", () => {
    expect(shieldedHarm(9, [], [], 12)).toEqual({ landed: 0, absorbed: 9 });
    expect(shieldedHarm(9, [], [], 3)).toEqual({ landed: 6, absorbed: 3 });
    expect(shieldedHarm(9, [], ['braced'], 3)).toEqual({ landed: 2, absorbed: 3 });
    expect(shieldedHarm(9, [], [], 8.8)).toEqual({ landed: 1, absorbed: 8.8 });
    expect(shieldedHarm(9, [], [], 0)).toEqual({ landed: 9, absorbed: 0 });
  });
});

describe('ranks and gear that deepen a pool, a touch, or a ward', () => {
  it('fills every pool to what the role and ranks give', () => {
    expect(fullPools(NO_STATS)).toEqual({ healthCurrent: 100, healthMax: 100, balanceCurrent: 100, balanceMax: 100, spiritCurrent: 100, spiritMax: 100 });
    expect(fullPools(ranked({ toughening: 2, 'healer-spirit-deepening': 1 }, 'healer'))).toMatchObject({
      healthCurrent: 120,
      healthMax: 120,
      spiritCurrent: 110,
      spiritMax: 110,
    });
  });

  it('raises health with Toughening and spirit with Spirit Deepening, and leaves balance alone', () => {
    expect(maxPools(NO_STATS)).toEqual({ healthMax: 100, balanceMax: 100, spiritMax: 100 });
    expect(maxPools(ranked({ toughening: 2, 'healer-spirit-deepening': 3 }, 'healer'))).toEqual({ healthMax: 120, balanceMax: 100, spiritMax: 130 });
  });

  it("reads only the Spirit Deepening of the dreamer's own role", () => {
    expect(maxPools(ranked({ 'healer-spirit-deepening': 3 }, 'fighter')).spiritMax).toBe(100);
    expect(maxPools(ranked({ 'healer-spirit-deepening': 3 })).spiritMax).toBe(100);
    expect(maxPools(ranked({ 'mystic-spirit-deepening': 2 }, 'mystic')).spiritMax).toBe(120);
    expect(maxPools(ranked({ 'healer-spirit-deepening': 3 }, 'mystic')).spiritMax).toBe(100);
    expect(maxPools(ranked({ 'mystic-spirit-deepening': 3 }, 'healer')).spiritMax).toBe(100);
  });

  it('raises each pool by what gear adds to it', () => {
    expect(maxPools({ ...NO_STATS, healthMax: 5, balanceMax: 6, spiritMax: 7 })).toEqual({ healthMax: 105, balanceMax: 106, spiritMax: 107 });
  });

  it('mends more with Depth and with gear', () => {
    expect(mendAmount(NO_STATS)).toBe(10);
    expect(mendAmount(ranked({ depth: 2 }))).toBe(20);
    expect(mendAmount({ ...NO_STATS, mendDepth: 3 })).toBe(13);
  });

  it('puts up a stronger ward by its share of gear, times the set', () => {
    const set = { ...NO_SET_BONUSES, wardAbsorb: 1.25 };
    expect(wardShare(NO_STATS, NO_SET_BONUSES)).toBe(1);
    expect(wardShare({ ...NO_STATS, wardStrength: 10 }, NO_SET_BONUSES)).toBeCloseTo(1.1, 9);
    expect(wardShare(NO_STATS, set)).toBe(1.25);
    expect(wardShare({ ...NO_STATS, wardStrength: 10 }, set)).toBeCloseTo(1.375, 9);
  });
});

describe('statsOf', () => {
  it("adds every worn item's base stats and affixes to what the ranks give", () => {
    const equipment: Equipment = {
      mainHand: { baseId: 'sword', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'swing-speed', value: 4 }], requiredLevel: 1 },
      offHand: common('shield'),
      chest: {
        baseId: 'tunic',
        tier: 1,
        rarity: 'rare',
        affixes: [
          { affixId: 'health', value: 6 },
          { affixId: 'guard', value: 2 },
          { affixId: 'steadiness', value: 9 },
        ],
        requiredLevel: 1,
      },
      neck: common('amulet'),
    };
    expect(statsOf(equipment, { role: 'fighter', talents: talents({ guard: 1, 'follow-through': 1, toughening: 1 }) })).toEqual({
      ...NO_STATS,
      healthMax: 10 + 6,
      spiritMax: 5,
      guard: 8 + 4 + 3 + 2,
      balanceMax: 9,
      swingSpeed: 10 + 4,
    });
  });

  it('gives nothing to a dreamer with no talents who wears nothing', () => {
    expect(statsOf({}, { role: undefined, talents: [] })).toEqual(NO_STATS);
  });

  it('adds what the level gives to what the talents and gear give', () => {
    expect(statsOf({ neck: common('amulet') }, { role: 'fighter', talents: talents({ toughening: 1 }), level: 7 })).toEqual({
      ...NO_STATS,
      healthMax: 10 + 12,
      balanceMax: 6,
      spiritMax: 5 + 6,
    });
  });

  it('counts nothing of an item worn above the level, and swings bare-handed for a weapon above it, until the dreamer reaches its level', () => {
    const amulet = { ...common('amulet'), requiredLevel: 7 };
    const sword = { ...common('sword'), requiredLevel: 7 };
    const equipment: Equipment = { mainHand: sword, neck: amulet };
    expect(countingStats(equipment, { talents: [], level: 6 })).toEqual(statsOf({}, { talents: [], level: 6 }));
    expect(countingStats(equipment, { talents: [], level: 7 })).toEqual(statsOf(equipment, { talents: [], level: 7 }));
    expect(swingFor(countingEquipment(equipment, 6).mainHand, NO_STATS)).toEqual(swingFor(undefined, NO_STATS));
    expect(swingFor(countingEquipment(equipment, 7).mainHand, NO_STATS)).toEqual(swingFor(sword, NO_STATS));
  });

  it('counts nothing of an item worn out, and swings bare-handed for such a weapon, while a worn-out shield still serves the kit', () => {
    const wearing = (wear: number): Equipment => ({ mainHand: { ...common('sword'), wear }, offHand: { ...common('shield'), wear } });
    const whole: Equipment = { mainHand: common('sword'), offHand: common('shield') };
    expect(countingStats(wearing(99), { talents: [], level: 1 })).toEqual(statsOf(whole, { talents: [] }));
    expect(countingStats(wearing(100), { talents: [], level: 1 })).toEqual(NO_STATS);
    expect(swingFor(countingEquipment(wearing(99), 1).mainHand, NO_STATS)).toEqual(swingFor(whole.mainHand, NO_STATS));
    expect(swingFor(countingEquipment(wearing(100), 1).mainHand, NO_STATS)).toEqual(swingFor(undefined, NO_STATS));
    expect(handAllows('shield', wearing(100))).toBe(true);
  });
});

describe('the raise schedule', () => {
  it('adds a pace-second a second for each Healer holding on once their pause is over', () => {
    expect(raiseWorkOver([0], 2)).toBe(2);
    expect(raiseWorkOver([0, 0], 2)).toBe(4);
    // One paused for 1.5 s adds half a second of the two.
    expect(raiseWorkOver([1.5, 0], 2)).toBe(2.5);
    // While every one is paused, nothing moves.
    expect(raiseWorkOver([1, 0.5], 0.5)).toBe(0);
  });

  it('takes as long to add work as its inverse says, whatever order the pauses come in', () => {
    for (const paused of [[0], [0, 0], [1.5, 0], [0, 1.5], [0.4, 2, 1], [3, 3]]) {
      for (const work of [0.25, 1, 2.5, 6]) {
        const seconds = raiseSecondsFor(work, paused);
        expect(raiseWorkOver(paused, seconds)).toBeCloseTo(work, 9);
        // And no sooner: a hundredth of a second before, the work falls short.
        expect(raiseWorkOver(paused, seconds - 0.01)).toBeLessThan(work);
      }
    }
  });

  it('waits out the shortest pause before any work, and never finishes with none holding on', () => {
    expect(raiseSecondsFor(1, [1.5, 2])).toBeCloseTo(1.5 + 1 / 2 + 0.25, 9);
    expect(raiseSecondsFor(0, [0.5])).toBe(0.5);
    expect(raiseSecondsFor(1, [])).toBe(Infinity);
  });
});
