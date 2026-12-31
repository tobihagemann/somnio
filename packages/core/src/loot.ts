import { LEVEL_CAP } from '@somnio/protocol';
import type { Hand, NightmareRank, Role, Spec } from '@somnio/protocol';
import { rollItem } from './affixes.ts';
import type { AffixId } from './affixes.ts';
import { MOVE_SUBSTEP, canStand, isClear, isLegalMove } from './collision.ts';
import type { Body, SpaceCollision } from './collision.ts';
import { handAllows } from './combat.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import type { HandNeed } from './combat.ts';
import type { Inventory } from './domain/inventory.ts';
import { EDGE_TOLERANCE, distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import { pointAhead } from './heading.ts';
import type { Heading } from './heading.ts';
import {
  BASE_ITEMS,
  NEUTRAL_RARITIES,
  baseItem,
  isSetTier,
  isWardrobeBase,
  commonItem,
  offHandTakesWeapons,
  setPieceItem,
  slotsFor,
  staysWithDreamer,
} from './items.ts';
import type { BaseItemId, EquipSlot, Item, ItemInstance, NeutralRarity, SetTier, Tier, WardrobeBaseId } from './items.ts';
import { TRIAL_REWARDS } from './progression.ts';
import { monsterKind } from './monsterKinds.ts';
import type { BossKindId } from './monsterKinds.ts';
import { QUESTS } from './quests.ts';
import type { QuestId, QuestReward } from './quests.ts';

/**
 * How far from a dreamer's center a drop lies at most for them to pick it up. It is wider than the
 * nearest a path comes to a standing body's center, so a drop under a body is picked up from where
 * the path stops beside it.
 */
export const PICKUP_REACH = 1;

/**
 * How many drops from nightmares lie for one dreamer at most, across every space, and as many piles
 * of coins, counted apart. Each lies until its owner leaves the world, and a new one past this takes
 * the oldest of its sort away.
 */
export const MAX_PERSONAL_DROPS = 50;

/** How long an item or coins a dreamer dropped lie on the ground for anyone before they are gone: long enough to call a friend over. */
export const SHARED_LOOT_SECONDS = 900;

/**
 * How many items dreamers dropped lie in one space at most, and as many piles of coins. A new one past
 * this takes the oldest of its kind away, so nobody can flood the frames a join sends.
 */
export const MAX_SHARED_DROPS = 100;

/** Whether a dreamer standing at `dreamer` can pick up a drop lying at `loot`. */
export function withinPickupReach(dreamer: Point, loot: Point): boolean {
  return distance(dreamer, loot) <= PICKUP_REACH;
}

/**
 * How far from a dreamer's center an item they drop is thrown: clear of their body, and within their
 * pickup reach where they stand. It lies just inside that reach rather than on its edge, where
 * rounding in the landing's coordinates would put about half of all throws a hair beyond it.
 */
export const THROW_DISTANCE = PICKUP_REACH - EDGE_TOLERANCE;

/** How far the drops a nightmare leaves burst out from where it stood, at least and at most: clear of the bodies fighting over it, as Diablo's loot flies. */
export const SCATTER_DISTANCE = { min: 1, max: 2 } as const;

/** How much room round its point a drop needs: a wall, a collider, or a ledge closer than this leaves no room to lie. */
const DROP_RADIUS = 0.1;

/**
 * Where an item thrown from `from` along `heading` lands: the farthest point up to `meters` out
 * that the throw reaches with room to lie all the way, and that a dreamer standing at `from`
 * comes within pickup reach of by a legal step along the throw. So it never passes through a
 * wall, a collider, or a ledge, or leaves the space, and lands short on the thrower's side of
 * whatever stops it, at `from` itself when nothing past it holds.
 */
export function throwLanding(collision: SpaceCollision, from: Point, heading: Heading, meters: number, npcs: readonly Body[]): Point {
  const count = Math.ceil(meters / MOVE_SUBSTEP);
  let landing = from;
  for (let index = 1; index <= count; index += 1) {
    const length = (meters * index) / count;
    const point = pointAhead(from, heading, length);
    if (!isClear(collision, point, DROP_RADIUS)) break;
    if (length > PICKUP_REACH && !isLegalMove(collision, from, pointAhead(from, heading, length - PICKUP_REACH), SOMNIO_CONSTANTS.playerSlimRadius, npcs))
      break;
    landing = point;
  }
  return landing;
}

/** How far round its point an item or a trophy on the ground keeps other drops off. */
export const ITEM_DROP_RADIUS = 0.35;

/** The sizes a coin pile lies in, by how many coins it holds at least, and how far round its point each keeps other drops off: the farthest rim of its coins. */
const COIN_PILE_SIZES = [
  { id: 'few', from: 1, radius: 0.2 },
  { id: 'handful', from: 16, radius: 0.33 },
  { id: 'heap', from: 61, radius: 0.43 },
  { id: 'pouch', from: 251, radius: 0.66 },
] as const;
export type CoinPileSize = (typeof COIN_PILE_SIZES)[number];

/** The size a pile of `amount` coins lies in, from 1. */
export function coinPileSize(amount: number): CoinPileSize {
  return COIN_PILE_SIZES.findLast((size) => amount >= size.from)!;
}

/** A drop on the ground that another is laid clear of, and how far round its point it keeps others off. */
export interface LyingDrop {
  position: Point;
  radius: number;
}

/** How far out a throw looks for a clear spot, ring by ring, and how many degrees apart the spots of a ring lie. */
const CLEAR_SPOTS = { rings: [THROW_DISTANCE, 1.25, 1.5, 1.75, 2], degrees: 10 } as const;

/**
 * Where a drop of `radius` thrown from `from` lands clear of the drops `lying` there, at least both
 * radii from each: where `throwLanding` lands it, or, where that is not clear, the clear spot of
 * `CLEAR_SPOTS` nearest to it that a throw reaches in full. With none clear, it lands where
 * `throwLanding` lands it, over what lies there.
 */
export function clearLanding(
  collision: SpaceCollision,
  from: Point,
  heading: Heading,
  meters: number,
  npcs: readonly Body[],
  radius: number,
  lying: readonly LyingDrop[],
): Point {
  const landing = throwLanding(collision, from, heading, meters, npcs);
  const clear = (point: Point): boolean => lying.every((drop) => distance(drop.position, point) >= drop.radius + radius);
  if (clear(landing)) return landing;
  const spots = CLEAR_SPOTS.rings.flatMap((ring) =>
    Array.from({ length: 360 / CLEAR_SPOTS.degrees }, (_, index) => {
      const toward = heading + index * CLEAR_SPOTS.degrees;
      return { toward, meters: ring, point: pointAhead(from, toward, ring) };
    }),
  );
  const nearestFirst = spots.filter((spot) => clear(spot.point)).sort((a, b) => distance(a.point, landing) - distance(b.point, landing));
  const reached = nearestFirst.find((spot) => distance(throwLanding(collision, from, spot.toward, spot.meters, npcs), spot.point) < EDGE_TOLERANCE);
  return reached?.point ?? landing;
}

/**
 * Where the drops a nightmare leaves land, one for each of `radii`, scattered from where it stood at
 * `from`: fanned evenly round it from a rolled heading, each nudged on by up to half its share of the
 * turn, and each thrown `SCATTER_DISTANCE` out, clear of the drops `lying` there and of those before
 * it (`clearLanding`). One driven off where no dreamer comes, as a swimmer in deep water, leaves them
 * round the nearest point a dreamer stands at (`nearestShore`). `random` gives rolls in `[0, 1)`.
 */
export function scatterLandings(
  collision: SpaceCollision,
  from: Point,
  radii: readonly number[],
  npcs: readonly Body[],
  lying: readonly LyingDrop[],
  random: () => number,
): Point[] {
  const shore = isClear(collision, from, DROP_RADIUS) ? from : nearestShore(collision, from, npcs);
  const start = random() * 360;
  const spacing = 360 / radii.length;
  const landed: LyingDrop[] = [];
  for (const [index, radius] of radii.entries()) {
    const heading = start + (index + random() / 2) * spacing;
    const meters = SCATTER_DISTANCE.min + random() * (SCATTER_DISTANCE.max - SCATTER_DISTANCE.min);
    landed.push({ position: clearLanding(collision, shore, heading, meters, npcs, radius, [...lying, ...landed]), radius });
  }
  return landed.map((drop) => drop.position);
}

/** How far from a point in deep water a shore is looked for, how far apart the rings of points tried lie, and how many each holds. */
const SHORE_SEARCH = { meters: 6, ring: 0.25, points: 24 };

/** The point nearest `from` that a dreamer stands at, or `from` itself where none lies near. */
function nearestShore(collision: SpaceCollision, from: Point, npcs: readonly Body[]): Point {
  for (let away = SHORE_SEARCH.ring; away <= SHORE_SEARCH.meters; away += SHORE_SEARCH.ring) {
    for (let index = 0; index < SHORE_SEARCH.points; index += 1) {
      const point = pointAhead(from, (index / SHORE_SEARCH.points) * 360, away);
      if (canStand(collision, point, npcs)) return point;
    }
  }
  return from;
}

/**
 * How one dreamer's drops from a foe go: how many rolls they get, each one's chance to drop
 * anything, the share of drops that may be any base rather than one the dreamer's role can use, and
 * each rarity's weight among the drops.
 */
interface DropOdds {
  rolls: number;
  chance: number;
  openShare: number;
  rarities: Readonly<Record<NeutralRarity, number>>;
}

/**
 * The drop odds by the rank of the foe driven off: `nightmare` for an ordinary one, else its
 * `NightmareRank`. Most drops are of a base the dreamer can use (`usableBy`), and the open share is
 * of any, so something to sell or give still turns up. An ordinary nightmare's rare comes apart
 * from its odds, before them (`rareChance`), so they give only Common and Magic, and few of either.
 * The odds are tuned in play, as `COMBAT`'s numbers are.
 */
export const DROP_ODDS = {
  nightmare: { rolls: 1, chance: 0.16, openShare: 0.2, rarities: { common: 25, uncommon: 75, rare: 0 } },
  elite: { rolls: 2, chance: 0.5, openShare: 0.2, rarities: { common: 40, uncommon: 40, rare: 20 } },
  boss: { rolls: 4, chance: 0.9, openShare: 0.2, rarities: { common: 10, uncommon: 50, rare: 40 } },
} as const satisfies Record<'nightmare' | NightmareRank, DropOdds>;
export type DropRank = keyof typeof DROP_ODDS;

/** The piles a boss's coins lie in, and the fewest coins that lie so. */
const BOSS_COIN_PILES = { count: 5, from: 10 } as const;

/**
 * The piles a dreamer's share of a foe's bounty lies in, by their coins, which add up to it: one, or
 * from a boss `BOSS_COIN_PILES`, half the share in the first and the rest split unevenly. A share
 * of none gives no pile. `random` gives rolls in `[0, 1)`.
 */
export function coinPiles(coins: number, rank: DropRank, random: () => number): number[] {
  if (coins < 1) return [];
  if (rank !== 'boss' || coins < BOSS_COIN_PILES.from) return [coins];
  const piles = [Math.round(coins / 2)];
  let left = coins - piles[0]!;
  for (let after = BOSS_COIN_PILES.count - 2; after > 0; after -= 1) {
    const pile = Math.round((left / (after + 1)) * (0.6 + 0.8 * random()));
    piles.push(pile);
    left -= pile;
  }
  return [...piles, left];
}

/**
 * The bases a drop of the tier may be: every base of that tier or a lower one but the Moonstone,
 * which only the Healer's trial gives, and an item to use up, which is only bought. Lower tiers
 * count, so a higher tier still drops the armor and jewelry it has no bases of its own for.
 */
export function droppableBases(tier: Tier): BaseItemId[] {
  return (Object.keys(BASE_ITEMS) as BaseItemId[]).filter((baseId) => {
    const base = baseItem(baseId);
    return base.tier <= tier && base.trialOnly !== true && base.use === undefined;
  });
}

/** The kits that hold the off hand, by what they need there. */
const OFF_HAND_NEEDS = ['moonstone', 'focus'] as const satisfies readonly HandNeed[];

/** What an item of the base serves in the off hand: the kit need it meets there, if any, as `handAllows` judges it. */
function offHandNeed(baseId: BaseItemId): HandNeed | undefined {
  return OFF_HAND_NEEDS.find((need) => handAllows(need, { offHand: commonItem(baseId) }));
}

/**
 * Whether a dreamer of the role and path can use an item of the base. A main hand, armor, and
 * jewelry serve everyone. A Fighter of two weapons (`fighter-blades`) holds a weapon in the off
 * hand, so no off-hand base serves them. A role whose trial gives an off-hand item holds that kind of
 * item there (the Healer's Moonstone, the Mystic's focus). Any other role holds an off hand no kit
 * needs. So a Fighter uses no focus, a Healer neither a focus nor a shield, and a Mystic no shield.
 * A dreamer with no role yet uses anything.
 */
export function usableBy(baseId: BaseItemId, role: Role | undefined, spec: Spec | undefined): boolean {
  if (role === undefined || baseItem(baseId).slot !== 'offHand') return true;
  if (offHandTakesWeapons(spec)) return false;
  const reward = TRIAL_REWARDS[role];
  return offHandNeed(baseId) === (reward === undefined ? undefined : offHandNeed(reward));
}

/** The most ordinary nightmares a dreamer drives off for one rare: the last of them gives it for certain. */
export const RARE_CERTAIN_AT = 60;

/**
 * The chance that an ordinary nightmare's drop for a dreamer is a rare, by the `misses`, the ordinary
 * nightmares they drove off since their last rare from one: 2% at first, rising 0.03% with each, and
 * certain at the `RARE_CERTAIN_AT`th. So about one ordinary nightmare in 31 gives a rare, and no
 * dreamer waits past the certain one.
 */
export function rareChance(misses: number): number {
  return misses + 1 >= RARE_CERTAIN_AT ? 1 : 0.02 + 0.0003 * misses;
}

/**
 * The stat lines a drop's lines lean to (`rollItem`), by the dreamer's path, or their role while
 * they have none: what the path's play wants most. A dreamer with no role has no lean.
 */
export const FAVORED_LINES = {
  fighter: ['damage', 'health', 'guard'],
  'fighter-tank': ['guard', 'health', 'balance'],
  'fighter-blades': ['damage', 'swing-speed', 'steadiness'],
  healer: ['mend-depth', 'spirit', 'spirit-recovery'],
  'healer-mender': ['mend-depth', 'spirit', 'spirit-recovery'],
  'healer-warden': ['damage', 'mend-depth', 'health'],
  mystic: ['spirit', 'spirit-recovery', 'ward-strength'],
  'mystic-shadow': ['spirit', 'spirit-recovery', 'ward-strength'],
  'mystic-summoner': ['health', 'spirit', 'ward-strength'],
} as const satisfies Record<Role | Spec, readonly AffixId[]>;

function favoredLines(role: Role | undefined, spec: Spec | undefined): readonly AffixId[] {
  return role === undefined ? [] : FAVORED_LINES[spec ?? role];
}

/** The slots a set has a piece for: every one but the main hand and the off hand, the two bracelets apart. */
export type SetSlot = Exclude<EquipSlot, Hand>;

/**
 * The slots of its tier's set each boss drops a piece for, so a dreamer knows whom to farm for the
 * piece they lack: the Hive Queen and Ver share spring's set between them, the Sunmane and
 * Aestas summer's, and the Necromancer, the one boss of tier 3, drops all of its set.
 */
export const BOSS_SET_SLOTS = {
  'hive-queen': ['head', 'shoulders', 'hands', 'bracelet1', 'bracelet2'],
  ver: ['chest', 'legs', 'feet', 'neck'],
  sunmane: ['head', 'shoulders', 'hands', 'feet'],
  aestas: ['chest', 'legs', 'neck', 'bracelet1', 'bracelet2'],
  necromancer: ['head', 'shoulders', 'chest', 'hands', 'legs', 'feet', 'neck', 'bracelet1', 'bracelet2'],
} as const satisfies Record<BossKindId, readonly SetSlot[]>;

/** The base a set's piece for the slot is made of. */
export function setSlotBase(slot: SetSlot): WardrobeBaseId {
  return (Object.keys(BASE_ITEMS) as BaseItemId[]).find((baseId): baseId is WardrobeBaseId => isWardrobeBase(baseId) && slotsFor(baseId).includes(slot))!;
}

/**
 * The slots of the line's set at the tier that the items a dreamer owns, worn or in the bag, hold a
 * piece for. Two pieces of one base hold its slots in order, so one bracelet holds `bracelet1` and
 * leaves `bracelet2` lacked, and a second holds both.
 */
export function heldSetSlots(owned: readonly Item[], line: Role, tier: SetTier): Set<SetSlot> {
  const pieces = owned.filter((item) => item.line === line && item.tier === tier);
  const held = new Set<SetSlot>();
  for (const baseId of new Set(pieces.map((item) => item.baseId))) {
    const count = pieces.filter((item) => item.baseId === baseId).length;
    for (const slot of slotsFor(baseId).slice(0, count)) held.add(slot as SetSlot);
  }
  return held;
}

/** The most kills of a boss without a set piece from it: the next after them gives one for certain. */
export const SET_CERTAIN_AFTER = 8;

/**
 * The chance that a boss kill gives a dreamer a piece of their role's set, by the `misses`, their
 * kills of that boss since it last gave them one: a quarter at first, a tenth more with each, and
 * certain after `SET_CERTAIN_AFTER`, so the ninth kill without one gives it.
 */
export function setChance(misses: number): number {
  return misses >= SET_CERTAIN_AFTER ? 1 : 0.25 + 0.1 * misses;
}

/**
 * The tries for each success, on average, of a chance that rises with the misses since the last
 * (`rareChance`, `setChance`): the mean of its waits, which end at the certain one.
 */
export function meanWait(chance: (misses: number) => number): number {
  let tries = 0;
  for (let misses = 0, waiting = 1; waiting > 0; misses += 1) {
    tries += waiting;
    waiting *= 1 - chance(misses);
  }
  return tries;
}

/**
 * What one dreamer's drops from a foe are rolled by: the foe's tier, level, and rank, a boss's kind,
 * the dreamer's role and path, their misses for what the foe reads (`Luck`), and the items they own,
 * worn or in the bag, which a set piece reads for the slots they lack.
 */
export interface DropRoll {
  tier: Tier;
  /** The foe's level, which every item it gives requires (`requiredLevelFrom`). */
  level: number;
  rank: DropRank;
  bossKind?: BossKindId | undefined;
  role: Role | undefined;
  spec: Spec | undefined;
  /** The ordinary nightmares since the dreamer's last rare from one for an ordinary nightmare (`rareChance`), their kills of a boss since its last set piece for them for a boss (`setChance`), and unread for an elite. */
  misses: number;
  owned: readonly Item[];
}

/**
 * What one dreamer finds after a foe is driven off, rolled apart from every other dreamer's, and
 * their misses after it. An ordinary nightmare first gives a rare by `rareChance`, which starts the
 * misses over, and otherwise counts one more. A boss first gives a dreamer with a role, at a tier of
 * `SET_TIERS`, a piece of their role's set by `setChance`, which starts its misses over, and
 * otherwise counts one more. The piece is of one of `BOSS_SET_SLOTS` the dreamer lacks
 * (`heldSetSlots`), or of any of them where they lack none. An elite leaves the misses as they were.
 * Then, with no rare, each of the rank's rolls gives an item by its chance, at a rarity by the
 * weights. Every such item is rolled at the tier. Its base is a droppable one the dreamer can use, or
 * by the open share any droppable base, each base as likely as any other. Its lines lean to the
 * dreamer's `FAVORED_LINES`. `random` gives rolls in `[0, 1)`.
 */
export function rollDrops({ tier, level, rank, bossKind, role, spec, misses, owned }: DropRoll, random: () => number): { items: Item[]; misses: number } {
  const odds: DropOdds = DROP_ODDS[rank];
  const requiredLevel = requiredLevelFrom(level);
  const bases = droppableBases(tier);
  const usable = bases.filter((baseId) => usableBy(baseId, role, spec));
  const favored = favoredLines(role, spec);
  const rollBase = (): BaseItemId => {
    const from = random() < odds.openShare ? bases : usable;
    return from[Math.floor(random() * from.length)]!;
  };
  if (rank === 'nightmare' && random() < rareChance(misses)) return { items: [rollItem(rollBase(), tier, 'rare', requiredLevel, random, favored)], misses: 0 };
  const items: Item[] = [];
  let left = rank === 'nightmare' ? misses + 1 : misses;
  if (rank === 'boss' && bossKind !== undefined && role !== undefined && isSetTier(tier)) {
    if (random() < setChance(misses)) {
      const slots: readonly SetSlot[] = BOSS_SET_SLOTS[bossKind];
      const held = heldSetSlots(owned, role, tier);
      const lacked = slots.filter((slot) => !held.has(slot));
      const from = lacked.length > 0 ? lacked : slots;
      items.push(setPieceItem(setSlotBase(from[Math.floor(random() * from.length)]!), tier, role, requiredLevel));
      left = 0;
    } else {
      left = misses + 1;
    }
  }
  for (let roll = 0; roll < odds.rolls; roll += 1) {
    if (random() >= odds.chance) continue;
    items.push(rollItem(rollBase(), tier, rarityBy(odds.rarities, random()), requiredLevel, random, favored));
  }
  return { items, misses: left };
}

/** The level an item made by a foe or a quest of the level requires: that level, held to 1 to `LEVEL_CAP`. */
function requiredLevelFrom(level: number): number {
  return Math.min(Math.max(level, 1), LEVEL_CAP);
}

/**
 * A dreamer's luck: what makes their next rare and set piece likelier, the `misses` each count is
 * kept by, saved with each checkpoint. `rare` counts toward `rareChance`, and `sets` toward
 * `setChance` at each boss; a boss left out counts none.
 */
export interface Luck {
  rare: number;
  sets: Partial<Record<BossKindId, number>>;
}

export const NO_LUCK: Luck = { rare: 0, sets: {} };

/** The misses of the dreamer's luck that a foe of the rank, of the boss kind for a boss, reads (`DropRoll.misses`): none for an elite. */
export function missesFor(luck: Luck, rank: DropRank, bossKind: BossKindId | undefined): number {
  if (rank === 'nightmare') return luck.rare;
  return rank === 'boss' && bossKind !== undefined ? (luck.sets[bossKind] ?? 0) : 0;
}

/** The dreamer's luck with the misses `rollDrops` gave back for a foe of the rank, of the boss kind for a boss, in place of those `missesFor` read. */
export function withMisses(luck: Luck, rank: DropRank, bossKind: BossKindId | undefined, misses: number): Luck {
  if (rank === 'nightmare') return { ...luck, rare: misses };
  return rank === 'boss' && bossKind !== undefined ? { ...luck, sets: { ...luck.sets, [bossKind]: misses } } : luck;
}

/** The rarities a quest's gear reward rolls at, by weight: never common, since it is paid for a quest done. */
export const QUEST_GEAR_RARITIES = { common: 0, uncommon: 70, rare: 30 } as const satisfies Record<NeutralRarity, number>;

/** The slots a quest's set piece is given for, in the order one lacked is taken: the neck, then a bracelet. */
const QUEST_SET_SLOTS = ['neck', 'bracelet1', 'bracelet2'] as const satisfies readonly SetSlot[];

/**
 * The item a quest's gear reward gives a dreamer of the role and path, who owns the items given,
 * worn or in the bag: one rolled at the tier, requiring the quest's level (`turnInLevel`), of a
 * droppable base they can use, at the reward's `gearRarity` when given, else by
 * `QUEST_GEAR_RARITIES`. A `setPiece` reward to a dreamer with a role, at a tier of `SET_TIERS`, is
 * a piece of the role's set instead, of its jewelry: the neck while they lack it, else a bracelet
 * they lack, else either (`heldSetSlots`). `random` gives rolls in `[0, 1)`.
 */
export function rollQuestGear(
  tier: Tier,
  level: number,
  role: Role | undefined,
  spec: Spec | undefined,
  owned: readonly Item[],
  random: () => number,
  reward: Pick<QuestReward, 'gearRarity' | 'setPiece'> = {},
): Item {
  if (reward.setPiece === true && role !== undefined && isSetTier(tier)) {
    const held = heldSetSlots(owned, role, tier);
    const slot = QUEST_SET_SLOTS.find((lacked) => !held.has(lacked)) ?? (random() < 0.5 ? 'neck' : 'bracelet1');
    return setPieceItem(setSlotBase(slot), tier, role, requiredLevelFrom(level));
  }
  const usable = droppableBases(tier).filter((baseId) => usableBy(baseId, role, spec));
  const baseId = usable[Math.floor(random() * usable.length)]!;
  return rollItem(baseId, tier, reward.gearRarity ?? rarityBy(QUEST_GEAR_RARITIES, random()), requiredLevelFrom(level), random, favoredLines(role, spec));
}

/** The bosses whose kills give a piece of a set at the tier, each with the slots it drops (`BOSS_SET_SLOTS`), in `BOSS_SET_SLOTS`' order. */
export function setBosses(tier: SetTier): { bossKind: BossKindId; slots: readonly SetSlot[] }[] {
  return (Object.keys(BOSS_SET_SLOTS) as BossKindId[])
    .filter((bossKind) => monsterKind(bossKind).tier === tier)
    .map((bossKind) => ({ bossKind, slots: BOSS_SET_SLOTS[bossKind] }));
}

/** The quests whose reward is a piece of a set at the tier (`rollQuestGear`), in `QUESTS`' order. */
export function setQuests(tier: SetTier): QuestId[] {
  return (Object.keys(QUESTS) as QuestId[]).filter((questId) => QUESTS[questId].reward?.setPiece === true && QUESTS[questId].reward.gear === tier);
}

/** The item a dreamer can drop to the ground, by its id: anything they carry or wear but the Moonstone. */
export function droppableItem(inventory: Inventory, itemId: string): ItemInstance | undefined {
  const item = inventory.bag.find((bagged) => bagged.item.id === itemId)?.item ?? Object.values(inventory.equipped).find((worn) => worn.id === itemId);
  return item === undefined || staysWithDreamer(item.baseId) ? undefined : item;
}

/** Whether a dreamer can throw `amount` of their coins to the ground: a whole number, from 1 to all in their purse. */
export function droppableCoins(inventory: Inventory, amount: number): boolean {
  return Number.isInteger(amount) && amount >= 1 && amount <= inventory.coins;
}

/** The rarity a roll in `[0, 1)` lands on, each taking its weight's share of the range in `NEUTRAL_RARITIES` order. */
function rarityBy(weights: Readonly<Record<NeutralRarity, number>>, roll: number): NeutralRarity {
  const total = NEUTRAL_RARITIES.reduce((sum, rarity) => sum + weights[rarity], 0);
  let left = roll * total;
  for (const rarity of NEUTRAL_RARITIES) {
    left -= weights[rarity];
    if (left < 0) return rarity;
  }
  return NEUTRAL_RARITIES.at(-1)!;
}
