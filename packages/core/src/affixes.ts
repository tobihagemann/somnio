import type { Role } from '@somnio/protocol';
import { BASE_ITEMS, baseItem, itemDesignLabelKey } from './items.ts';
import type { BaseItemId, Item, NeutralItem, NeutralRarity, RolledAffix, SlotKind, StatId, Tier, WardrobeBaseId } from './items.ts';

/** A stat line an item may roll. */
interface Affix {
  /** The stat it adds to. */
  stat: StatId;
  /** The coins each point of it adds to an item's value. */
  worth: number;
  /** The catalog key of the name of an item whose strongest roll it is, with `%@` for the base's name. */
  nameKey: string;
  /** The kinds of slot of the items it may roll on. */
  slots: readonly SlotKind[];
  /** The least and the most it adds, by the tier it rolls at. A tier left out rolls none of it. */
  tiers: Partial<Record<Tier, readonly [number, number]>>;
}

/**
 * The stat lines items roll, by id. Every kind of slot offers at least the four a rare item rolls at
 * each tier a nightmare drops, since `rollItem` refuses a count its pool cannot fill. Both bounds of
 * a line rise from each tier to the next, though neighboring ranges may overlap. An id is saved with
 * every item that rolled it, so it is kebab-case like a record id. The ranges are tuned in play,
 * as `COMBAT`'s numbers are.
 */
export const AFFIXES = {
  health: {
    stat: 'healthMax',
    worth: 5,
    nameKey: '%@ of Vigor',
    slots: ['offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
    tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] },
  },
  balance: {
    stat: 'balanceMax',
    worth: 5,
    nameKey: '%@ of Poise',
    slots: ['mainHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
    tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] },
  },
  spirit: { stat: 'spiritMax', worth: 5, nameKey: '%@ of Reverie', slots: ['offHand', 'neck', 'bracelet'], tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] } },
  crit: {
    stat: 'critChance',
    worth: 22,
    nameKey: '%@ of Precision',
    slots: ['mainHand', 'hands', 'neck', 'bracelet'],
    tiers: { 1: [1, 2], 2: [2, 3], 3: [3, 4] },
  },
  damage: { stat: 'damage', worth: 13, nameKey: '%@ of Might', slots: ['mainHand', 'hands', 'neck', 'bracelet'], tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] } },
  guard: {
    stat: 'guard',
    worth: 13,
    nameKey: '%@ of the Bulwark',
    slots: ['offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
    tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] },
  },
  'swing-speed': { stat: 'swingSpeed', worth: 5, nameKey: '%@ of Haste', slots: ['mainHand', 'hands'], tiers: { 1: [3, 8], 2: [6, 11], 3: [9, 14] } },
  steadiness: {
    stat: 'balanceMax',
    worth: 5,
    nameKey: '%@ of Steadiness',
    slots: ['mainHand', 'head', 'shoulders', 'chest', 'legs', 'feet', 'neck', 'bracelet'],
    tiers: { 1: [3, 9], 2: [6, 13], 3: [10, 18] },
  },
  'spirit-recovery': {
    stat: 'spiritRecovery',
    worth: 3,
    nameKey: '%@ of Stillness',
    slots: ['offHand', 'neck', 'bracelet'],
    tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
  },
  'mend-depth': { stat: 'mendDepth', worth: 13, nameKey: '%@ of Mending', slots: ['offHand', 'neck', 'bracelet'], tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] } },
  'ward-strength': {
    stat: 'wardStrength',
    worth: 3,
    nameKey: '%@ of Warding',
    slots: ['offHand', 'neck', 'bracelet'],
    tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
  },
} as const satisfies Record<string, Affix>;
export type AffixId = keyof typeof AFFIXES;

const AFFIX_IDS = Object.keys(AFFIXES) as AffixId[];

export function isAffixId(value: string): value is AffixId {
  return Object.hasOwn(AFFIXES, value);
}

export function affix(affixId: AffixId): Affix {
  return AFFIXES[affixId];
}

/** The fewest and the most affixes an item of each rarity rolls. */
const AFFIX_COUNTS = { common: [0, 0], uncommon: [1, 2], rare: [3, 4] } as const satisfies Record<NeutralRarity, readonly [number, number]>;

/** A whole number from the least to the most, both included, by a roll in `[0, 1)`. */
function rollWithin([least, most]: readonly [number, number], random: () => number): number {
  return least + Math.floor(random() * (most - least + 1));
}

/** The share of an item's lines that are one of the lines it leans to, where its slot still offers one. */
const FAVORED_SHARE = 0.5;

/**
 * As many affixes as the rarity rolls for an item of the base at the tier, each one allowed on the
 * base's slot at that tier and none twice, each with a value in its range. Each is, by
 * `FAVORED_SHARE`, one of the `favored` lines the slot offers and the item has not taken yet, where
 * there is one, and otherwise any line left.
 */
function rollAffixes(baseId: BaseItemId, tier: Tier, rarity: NeutralRarity, random: () => number, favored: readonly AffixId[]): RolledAffix[] {
  const { slot } = baseItem(baseId);
  if (slot === undefined) throw new Error(`${baseId} is never rolled`);
  const pool = AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes(slot) && affix(affixId).tiers[tier] !== undefined);
  const count = rollWithin(AFFIX_COUNTS[rarity], random);
  if (count > pool.length) throw new Error(`${baseId} rolls at most ${pool.length} affixes at tier ${tier}`);
  const affixes: RolledAffix[] = [];
  for (let index = 0; index < count; index += 1) {
    const offered = pool.filter((affixId) => favored.includes(affixId));
    const from = offered.length > 0 && random() < FAVORED_SHARE ? offered : pool;
    const affixId = from[Math.floor(random() * from.length)]!;
    pool.splice(pool.indexOf(affixId), 1);
    affixes.push({ affixId, value: rollWithin(affix(affixId).tiers[tier]!, random) });
  }
  return affixes;
}

/**
 * An item of the base rolled at the tier and rarity, requiring the level, with the affixes the
 * rarity rolls, leaning to the `favored` lines. `random` gives rolls in `[0, 1)`. The Moonstone and
 * an item to use up are never rolled.
 */
export function rollItem(
  baseId: BaseItemId,
  tier: Tier,
  rarity: NeutralRarity,
  requiredLevel: number,
  random: () => number,
  favored: readonly AffixId[] = [],
): NeutralItem {
  if (baseItem(baseId).trialOnly === true) throw new Error(`${baseId} is never rolled`);
  return { baseId, tier, rarity, affixes: rollAffixes(baseId, tier, rarity, random, favored), requiredLevel };
}

type WardrobeSlot = (typeof BASE_ITEMS)[WardrobeBaseId]['slot'];

/** The kinds of slot a set piece's stat lines are chosen by. */
type SetPieceGroup = 'armor' | 'hands' | 'jewelry';

const SET_PIECE_GROUPS: Record<WardrobeSlot, SetPieceGroup> = {
  head: 'armor',
  shoulders: 'armor',
  chest: 'armor',
  hands: 'hands',
  legs: 'armor',
  feet: 'armor',
  neck: 'jewelry',
  bracelet: 'jewelry',
};

/**
 * The stat lines a role's set piece carries, by its kind of slot: every line a rare of that slot
 * rolls that the role uses, then more of the role's own, five in all. Each is carried at the most
 * it rolls at the piece's tier, so a set piece outdoes every rare of its slot and tier for its role
 * on its lines alone. No set carries Precision (`crit`), which a rare may hold over a set piece.
 */
const SET_PIECE_AFFIXES: Record<Role, Record<SetPieceGroup, readonly AffixId[]>> = {
  fighter: {
    armor: ['health', 'balance', 'guard', 'steadiness', 'damage'],
    hands: ['health', 'balance', 'guard', 'damage', 'swing-speed'],
    jewelry: ['damage', 'steadiness', 'spirit', 'spirit-recovery', 'health'],
  },
  healer: {
    armor: ['health', 'balance', 'guard', 'steadiness', 'mend-depth'],
    hands: ['health', 'balance', 'guard', 'mend-depth', 'spirit'],
    jewelry: ['spirit', 'spirit-recovery', 'mend-depth', 'steadiness', 'health'],
  },
  mystic: {
    armor: ['health', 'balance', 'guard', 'steadiness', 'ward-strength'],
    hands: ['health', 'balance', 'guard', 'ward-strength', 'spirit'],
    jewelry: ['spirit', 'spirit-recovery', 'ward-strength', 'steadiness', 'health'],
  },
};

/**
 * The stat lines an item adds. A set piece's are its design's, read from `SET_PIECE_AFFIXES` rather
 * than saved, so a change reaches every piece already carried. Any other item's are those it rolled.
 */
export function itemAffixes(item: Item): readonly RolledAffix[] {
  if (item.rarity !== 'epic') return item.affixes;
  const group = SET_PIECE_GROUPS[BASE_ITEMS[item.baseId].slot];
  return SET_PIECE_AFFIXES[item.line][group].map((affixId) => ({ affixId, value: AFFIXES[affixId].tiers[item.tier][1] }));
}

/**
 * The line an item rolled highest: the largest share of the most its affix rolls at the item's
 * tier. A line with no range at that tier does not count. Of two as high, the one `AFFIXES` lists
 * first wins, so the order of the item's lines changes nothing.
 */
function strongestRoll(item: Item): RolledAffix | undefined {
  let strongest: { line: RolledAffix; most: number } | undefined;
  for (const line of item.affixes) {
    const most = affix(line.affixId).tiers[item.tier]?.[1];
    if (most === undefined) continue;
    if (strongest !== undefined) {
      const ahead = line.value * strongest.most - strongest.line.value * most;
      if (ahead < 0 || (ahead === 0 && AFFIX_IDS.indexOf(line.affixId) > AFFIX_IDS.indexOf(strongest.line.affixId))) continue;
    }
    strongest = { line, most };
  }
  return strongest?.line;
}

/** The catalog keys of an item's name: its base's at its tier in its line, and the suffix of its strongest roll when it has one. An epic rolled nothing, so it goes by its design alone. */
export function itemNameKeys(item: Item): { labelKey: string; suffixKey?: string } {
  const labelKey = itemDesignLabelKey(item);
  const strongest = strongestRoll(item);
  return strongest === undefined ? { labelKey } : { labelKey, suffixKey: affix(strongest.affixId).nameKey };
}
