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
 * a line rise from each tier to the next, though neighbouring ranges may overlap. An id is saved with
 * every item that rolled it, so it is kebab-case like a teaching id. The ranges are tuned in play,
 * as `COMBAT`'s numbers are.
 */
export const AFFIXES = {
  health: {
    stat: 'healthMax',
    worth: 5,
    nameKey: '%@ of Vigour',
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
  damage: { stat: 'damage', worth: 13, nameKey: '%@ of Might', slots: ['mainHand', 'hands', 'neck', 'bracelet'], tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] } },
  guard: {
    stat: 'guard',
    worth: 13,
    nameKey: '%@ of the Bulwark',
    slots: ['offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
    tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] },
  },
  'swing-speed': { stat: 'swingSpeed', worth: 5, nameKey: '%@ of Haste', slots: ['mainHand', 'hands'], tiers: { 1: [3, 8], 2: [6, 11], 3: [9, 14] } },
  'balance-recovery': {
    stat: 'balanceRecovery',
    worth: 3,
    nameKey: '%@ of Steadiness',
    slots: ['mainHand', 'head', 'shoulders', 'chest', 'legs', 'feet', 'neck', 'bracelet'],
    tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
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

/**
 * As many affixes as the rarity rolls for an item of the base at the tier, each one allowed on the
 * base's slot at that tier and none twice, each with a value in its range.
 */
function rollAffixes(baseId: BaseItemId, tier: Tier, rarity: NeutralRarity, random: () => number): RolledAffix[] {
  const base = baseItem(baseId);
  const pool = AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes(base.slot) && affix(affixId).tiers[tier] !== undefined);
  const count = rollWithin(AFFIX_COUNTS[rarity], random);
  if (count > pool.length) throw new Error(`${baseId} rolls at most ${pool.length} affixes at tier ${tier}`);
  const affixes: RolledAffix[] = [];
  for (let index = 0; index < count; index += 1) {
    const affixId = pool.splice(Math.floor(random() * pool.length), 1)[0]!;
    affixes.push({ affixId, value: rollWithin(affix(affixId).tiers[tier]!, random) });
  }
  return affixes;
}

/**
 * An item of the base rolled at the tier and rarity, with the affixes the rarity rolls. `random`
 * gives rolls in `[0, 1)`. The Moonstone is never rolled.
 */
export function rollItem(baseId: BaseItemId, tier: Tier, rarity: NeutralRarity, random: () => number): NeutralItem {
  if (baseItem(baseId).trialOnly === true) throw new Error(`${baseId} is never rolled`);
  return { baseId, tier, rarity, affixes: rollAffixes(baseId, tier, rarity, random) };
}

type WardrobeSlot = (typeof BASE_ITEMS)[WardrobeBaseId]['slot'];

/** The kinds of slot a set piece's stat lines are chosen by. */
type SetPieceGroup = 'armour' | 'hands' | 'jewellery';

const SET_PIECE_GROUPS: Record<WardrobeSlot, SetPieceGroup> = {
  head: 'armour',
  shoulders: 'armour',
  chest: 'armour',
  hands: 'hands',
  legs: 'armour',
  feet: 'armour',
  neck: 'jewellery',
  bracelet: 'jewellery',
};

/**
 * The stat lines a role's set piece carries, by its kind of slot: every line a rare of that slot
 * rolls that the role uses, then more of the role's own, five in all. Each is carried at the most
 * it rolls at the piece's tier, so a set piece outdoes every rare of its slot and tier for its role
 * on its lines alone.
 */
const SET_PIECE_AFFIXES: Record<Role, Record<SetPieceGroup, readonly AffixId[]>> = {
  fighter: {
    armour: ['health', 'balance', 'guard', 'balance-recovery', 'damage'],
    hands: ['health', 'balance', 'guard', 'damage', 'swing-speed'],
    jewellery: ['damage', 'balance-recovery', 'health', 'balance', 'guard'],
  },
  healer: {
    armour: ['health', 'balance', 'guard', 'balance-recovery', 'mend-depth'],
    hands: ['health', 'balance', 'guard', 'mend-depth', 'spirit'],
    jewellery: ['spirit', 'spirit-recovery', 'mend-depth', 'balance-recovery', 'health'],
  },
  mystic: {
    armour: ['health', 'balance', 'guard', 'balance-recovery', 'ward-strength'],
    hands: ['health', 'balance', 'guard', 'ward-strength', 'spirit'],
    jewellery: ['spirit', 'spirit-recovery', 'ward-strength', 'balance-recovery', 'health'],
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
