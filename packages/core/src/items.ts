import { EQUIP_SLOTS, HANDS, RARITIES } from '@somnio/protocol';
import type { EquipSlot, Hand, Rarity, Role, Spec } from '@somnio/protocol';
import type { AffixId } from './affixes.ts';
import { tierBand } from './levels.ts';

export type { EquipSlot, Rarity };

export function isEquipSlot(value: string): value is EquipSlot {
  return (EQUIP_SLOTS as readonly string[]).includes(value);
}

export function isRarity(value: string): value is Rarity {
  return (RARITIES as readonly string[]).includes(value);
}

/** The rarities an ordinary roll gives: every one but epic, which only a set piece is. */
export const NEUTRAL_RARITIES = ['common', 'uncommon', 'rare'] as const satisfies readonly Rarity[];
export type NeutralRarity = (typeof NEUTRAL_RARITIES)[number];

/** The steps of the climb, a season's or the Sleeper's dungeon's (`seasonTier`): a higher tier rolls higher. */
export const TIERS = [1, 2, 3, 4, 5] as const;
export type Tier = (typeof TIERS)[number];

export function isTier(value: number): value is Tier {
  return (TIERS as readonly number[]).includes(value);
}

/** The tiers a role's set pieces are made at. */
export const SET_TIERS = [1, 2, 3] as const satisfies readonly Tier[];
export type SetTier = (typeof SET_TIERS)[number];

export function isSetTier(tier: Tier): tier is SetTier {
  return (SET_TIERS as readonly Tier[]).includes(tier);
}

/**
 * What a dreamer's level, people, talents, and gear add to the rules, as whole numbers. A share is in percent.
 */
export interface Stats {
  /** Added to each pool's maximum. */
  healthMax: number;
  balanceMax: number;
  spiritMax: number;
  /** Damage a second added to the swings: each swing's damage gains it for every second the weapon's swing takes (`swingFor`). */
  damage: number;
  /** Each point takes a hundredth off a nightmare's chance to land a strike. */
  guard: number;
  /** The share taken off the pause between swings. */
  swingSpeed: number;
  /** The share added to Spirit's recovery in a fight. */
  spiritRecovery: number;
  /** Added to the health each mend gives. */
  mendDepth: number;
  /** The share added to the shield a ward puts up. */
  wardStrength: number;
  /** The share added to the chance that a dreamer's swing, strike, bolt, harm over time, or heal is a critical strike (`dreamerCritChance`). */
  critChance: number;
  /** The share added to the chance that a heal is a critical strike, beside `critChance`. */
  mendCritChance: number;
}
export type StatId = keyof Stats;

/** The stats of a dreamer at the first level, leaning nowhere, with no talents and nothing worn. */
export const NO_STATS: Stats = {
  healthMax: 0,
  balanceMax: 0,
  spiritMax: 0,
  damage: 0,
  guard: 0,
  swingSpeed: 0,
  spiritRecovery: 0,
  mendDepth: 0,
  wardStrength: 0,
  critChance: 0,
  mendCritChance: 0,
};

export interface Weapon {
  /** The damage one swing does. */
  damage: number;
  /** The balance one swing costs. */
  balanceCost: number;
  /** The pause between swings, before anything shortens it: the weapon's speed. */
  seconds: number;
}

/** The two slots a bracelet is worn in. */
export const BRACELET_SLOTS = ['bracelet1', 'bracelet2'] as const satisfies readonly EquipSlot[];
export type BraceletSlot = (typeof BRACELET_SLOTS)[number];

export function isBraceletSlot(slot: EquipSlot): slot is BraceletSlot {
  return (BRACELET_SLOTS as readonly EquipSlot[]).includes(slot);
}

export function isHand(slot: EquipSlot): slot is Hand {
  return (HANDS as readonly EquipSlot[]).includes(slot);
}

/** The kind of slot a base fits: a slot of its own, or `bracelet`, which fits either bracelet slot. */
export type SlotKind = Exclude<EquipSlot, BraceletSlot> | 'bracelet';

/**
 * Where the base is worn and how the catalog names it: a held item by one name whatever its tier, and
 * armor and jewelry, worn anywhere but in a hand, after their design at each tier, a role's set
 * piece after its line's design at each tier the line has one. An item to use up is worn nowhere and
 * goes by one name.
 */
type BaseItemName =
  | { slot: Hand; labelKey: string; tierLabelKeys?: never; lineLabelKeys?: never }
  | {
      slot: Exclude<SlotKind, Hand>;
      tierLabelKeys: Readonly<Record<Tier, string>>;
      lineLabelKeys: Readonly<Record<Role, Readonly<Record<SetTier, string>>>>;
      labelKey?: never;
    }
  | { slot?: never; labelKey: string; tierLabelKeys?: never; lineLabelKeys?: never };

type BaseItem = BaseItemName & {
  tier: Tier;
  /** The coins an item of the base is worth before its rolls. The Moonstone, never sold, is worth nothing. */
  value: number;
  /** What a weapon in the main hand swings as. */
  weapon?: Weapon;
  /** The stats every item of the base carries before its affixes. */
  implicit?: Partial<Stats>;
  /** A Mystic's focus, which their kit needs in the off hand. */
  focus?: true;
  /** A shield, which a Shieldbearer holds in the off hand. */
  shield?: true;
  /** It comes only from the Healer's trial: it is never rolled, dropped, bought, or sold. */
  trialOnly?: true;
  /** What using one up does. Only such an item stacks (`addItem`), and it is never rolled or dropped by a nightmare. */
  use?: 'firework';
};

/**
 * The kinds of item there are, by id, each with the catalog keys it is named by. An id is saved
 * with every item, so it is kebab-case like a record id.
 */
export const BASE_ITEMS = {
  dagger: { labelKey: 'Dagger', slot: 'mainHand', tier: 1, value: 60, weapon: { damage: 6, balanceCost: 8, seconds: 0.8 } },
  cudgel: { labelKey: 'Cudgel', slot: 'mainHand', tier: 1, value: 2, weapon: { damage: 8, balanceCost: 18, seconds: 1 } },
  sword: { labelKey: 'Short Sword', slot: 'mainHand', tier: 1, value: 150, weapon: { damage: 12, balanceCost: 26, seconds: 1.1 } },
  mace: { labelKey: 'Mace', slot: 'mainHand', tier: 1, value: 240, weapon: { damage: 18, balanceCost: 42, seconds: 1.3 } },
  buckler: { labelKey: 'Buckler', slot: 'offHand', tier: 1, value: 40, shield: true, implicit: { guard: 2 } },
  shield: { labelKey: 'Round Shield', slot: 'offHand', tier: 1, value: 90, shield: true, implicit: { guard: 4 } },
  /** The Healer's tool. In the off hand it lets Mend mend the target and the Healer use their abilities. */
  moonstone: { labelKey: 'Moonstone', slot: 'offHand', tier: 1, value: 0, trialOnly: true },
  wand: { labelKey: 'Wand', slot: 'offHand', tier: 1, value: 80, focus: true },
  'bone-dagger': { labelKey: 'Bone Dagger', slot: 'mainHand', tier: 3, value: 150, weapon: { damage: 9, balanceCost: 10, seconds: 0.85 } },
  sabre: { labelKey: 'Saber', slot: 'mainHand', tier: 3, value: 360, weapon: { damage: 18, balanceCost: 26, seconds: 1 } },
  'war-axe': { labelKey: 'War Axe', slot: 'mainHand', tier: 3, value: 600, weapon: { damage: 36, balanceCost: 54, seconds: 1.5 } },
  'iron-buckler': { labelKey: 'Iron Buckler', slot: 'offHand', tier: 3, value: 100, shield: true, implicit: { guard: 5 } },
  'skull-shield': { labelKey: 'Skull Shield', slot: 'offHand', tier: 3, value: 225, shield: true, implicit: { guard: 9 } },
  'skull-staff': { labelKey: 'Skull Staff', slot: 'offHand', tier: 3, value: 200, focus: true, implicit: { spiritMax: 10 } },
  cap: {
    tierLabelKeys: { 1: 'Courier Straw Hat', 2: 'Oiled Storm Brim', 3: 'Tarred Reed Brim', 4: "Trapper's Hide Band", 5: "Forester's Feather Band" },
    lineLabelKeys: {
      fighter: { 1: 'Watch Browguard', 2: "Salt Corsair's Tricorn", 3: 'Grave Iron Kettle Helm' },
      healer: { 1: 'Willow Garland', 2: 'Tide Diadem', 3: 'Linen Wimple' },
      mystic: { 1: 'Reading Glasses', 2: 'Moon Cowl', 3: 'Marsh Witch Hat' },
    },
    slot: 'head',
    tier: 1,
    value: 25,
    implicit: { spiritRecovery: 5 },
  },
  shoulders: {
    tierLabelKeys: { 1: 'Courier Shoulders', 2: "Navigator's Epaulets", 3: 'Ferry Guards', 4: 'Pelt Guards', 5: 'Leaf Shoulder' },
    lineLabelKeys: {
      fighter: { 1: 'Watch Battlements', 2: 'Corsair Spaulders', 3: 'Crypt Pauldrons' },
      healer: { 1: 'Petal Shoulders', 2: 'Sea-Glass Guards', 3: 'Chapel Shoulders' },
      mystic: { 1: 'Bud Shoulders', 2: 'Broken Tideglass', 3: 'Marsh Shoulders' },
    },
    slot: 'shoulders',
    tier: 1,
    value: 40,
    implicit: { balanceMax: 6 },
  },
  tunic: {
    tierLabelKeys: { 1: 'Courier Tunic', 2: 'Shore Coat', 3: "Ferryman's Raincoat", 4: "Trapper's Baldric", 5: 'Trail Cape' },
    lineLabelKeys: {
      fighter: { 1: 'Watch Jerkin', 2: 'Salt-Scale Coat', 3: 'Burial Hauberk' },
      healer: { 1: "Herbalist's Blouse", 2: 'Tide Stole', 3: 'Chapel Stole' },
      mystic: { 1: "Seer's Half Mantle", 2: 'Moon Coat', 3: 'Marsh Veil' },
    },
    slot: 'chest',
    tier: 1,
    value: 50,
    implicit: { guard: 3 },
  },
  gloves: {
    tierLabelKeys: { 1: 'Dispatch Gloves', 2: "Sailmaker's Gloves", 3: 'Reedwork Gloves', 4: 'Hide Mitts', 5: 'Bark-Grip Gloves' },
    lineLabelKeys: {
      fighter: { 1: 'Watch Gauntlets', 2: 'Boarding Gloves', 3: 'Crypt Gauntlets' },
      healer: { 1: 'Gathering Gloves', 2: 'Tide Gloves', 3: 'Votive Gloves' },
      mystic: { 1: 'Scribe Gloves', 2: 'Lunar Gloves', 3: 'Candle Gloves' },
    },
    slot: 'hands',
    tier: 1,
    value: 25,
    implicit: { swingSpeed: 4 },
  },
  trousers: {
    tierLabelKeys: { 1: 'Field Pants', 2: 'Storm Pants', 3: 'Wader Pants', 4: 'Trail Leathers', 5: 'Brush Pants' },
    lineLabelKeys: {
      fighter: { 1: 'Patrol Pants', 2: 'Deck Leathers', 3: 'Crypt Chausses' },
      healer: { 1: 'Garden Pants', 2: 'Shore Breeches', 3: 'Chapel Pants' },
      mystic: { 1: "Reader's Pants", 2: 'Moon Pants', 3: 'Marsh Pants' },
    },
    slot: 'legs',
    tier: 1,
    value: 40,
    implicit: { healthMax: 6 },
  },
  boots: {
    tierLabelKeys: { 1: 'Trail Boots', 2: 'Deck Boots', 3: 'Fen Boots', 4: 'Climbing Boots', 5: 'Leaf Gaiters' },
    lineLabelKeys: {
      fighter: { 1: 'Patrol Boots', 2: 'Corsair Boots', 3: 'Crypt Sabatons' },
      healer: { 1: 'Garden Boots', 2: 'Tide Boots', 3: 'Chapel Boots' },
      mystic: { 1: "Reader's Slippers", 2: 'Moon Boots', 3: 'Marsh Boots' },
    },
    slot: 'feet',
    tier: 1,
    value: 25,
    implicit: { balanceMax: 5 },
  },
  amulet: {
    tierLabelKeys: { 1: 'Wheat-Ear Pendant', 2: 'Compass Rose', 3: 'Lantern Cage', 4: 'Bear Claw', 5: 'Beech Leaf' },
    lineLabelKeys: {
      fighter: { 1: 'Tower Pendant', 2: 'Fouled Anchor', 3: 'Portcullis' },
      healer: { 1: 'Daisy', 2: 'Scallop', 3: 'Votive Candle' },
      mystic: { 1: 'Bud Pendant', 2: 'Broken Crescent', 3: 'Marsh Eye' },
    },
    slot: 'neck',
    tier: 1,
    value: 70,
    implicit: { spiritMax: 5 },
  },
  bracelet: {
    tierLabelKeys: { 1: 'Dispatch Wristband', 2: 'Sounding Weight', 3: 'Reed Knot', 4: 'Antler Tine', 5: 'Maple Twig' },
    lineLabelKeys: {
      fighter: { 1: 'Gate Rivet', 2: 'Anchor Flukes', 3: 'Crypt Grille' },
      healer: { 1: 'Chamomile', 2: 'Cowrie', 3: 'Wax Taper' },
      mystic: { 1: 'Fern Spiral', 2: 'Crescent Shard', 3: 'Reed Eye' },
    },
    slot: 'bracelet',
    tier: 1,
    value: 50,
    implicit: { damage: 1 },
  },
  fireworks: { labelKey: 'Fireworks', tier: 1, value: 25, use: 'firework' },
} as const satisfies Record<string, BaseItem>;
export type BaseItemId = keyof typeof BASE_ITEMS;

export function isBaseItemId(value: string): value is BaseItemId {
  return Object.hasOwn(BASE_ITEMS, value);
}

export function baseItem(baseId: BaseItemId): BaseItem {
  return BASE_ITEMS[baseId];
}

/** Armor and jewelry: the bases worn anywhere but in a hand, each named after its design at each tier. */
export type WardrobeBaseId = { [Id in BaseItemId]: (typeof BASE_ITEMS)[Id] extends { tierLabelKeys: object } ? Id : never }[BaseItemId];

export function isWardrobeBase(baseId: BaseItemId): baseId is WardrobeBaseId {
  return baseItem(baseId).tierLabelKeys !== undefined;
}

/**
 * The slots an item of the base is worn in, in the order one is taken: a bracelet's two, a weapon's
 * two hands, the main hand first, any other base's one, and none for an item to use up. Which of
 * them a dreamer may wear it in is `mayWear`'s.
 */
export function slotsFor(baseId: BaseItemId): readonly EquipSlot[] {
  const base = baseItem(baseId);
  if (base.slot === undefined) return [];
  if (base.slot === 'bracelet') return BRACELET_SLOTS;
  return base.weapon === undefined ? [base.slot] : HANDS;
}

/** Whether the path lets a weapon into the off hand: the path of two weapons (`fighter-blades`) alone. */
export function offHandTakesWeapons(spec: Spec | undefined): boolean {
  return spec === 'fighter-blades';
}

/** Whether an item of the base fits the slot for a dreamer on the path, or on none: one of its slots, but a weapon in the off hand only for a Fighter of two weapons. */
export function fitsSlot(baseId: BaseItemId, slot: EquipSlot, spec: Spec | undefined): boolean {
  return slotsFor(baseId).includes(slot) && (slot !== 'offHand' || baseItem(baseId).weapon === undefined || offHandTakesWeapons(spec));
}

/**
 * Whether a dreamer of the role and path, or of none, may keep the item worn in the slot, whatever
 * their level: one it fits for the path (`fitsSlot`), and a set piece only by its line's role. A
 * change of path keeps worn only what this allows.
 */
export function mayKeep(item: Item, slot: EquipSlot, role: Role | undefined, spec: Spec | undefined): boolean {
  return fitsSlot(item.baseId, slot, spec) && (item.line === undefined || item.line === role);
}

/**
 * Whether a dreamer of the role and path, or of none, at the level may wear the item in the slot: as
 * `mayKeep` allows, once their level reaches the item's (`reachesLevel`). It is the one rule of
 * wearing, which every way an item comes to be worn reads, the item a swap displaces included.
 */
export function mayWear(item: Item, slot: EquipSlot, role: Role | undefined, spec: Spec | undefined, level: number): boolean {
  return mayKeep(item, slot, role, spec) && reachesLevel(item, level);
}

/** Whether a dreamer of the level reaches the level the item requires: below it, they cannot put it on, and it adds nothing worn. */
export function reachesLevel(item: Item, level: number): boolean {
  return item.requiredLevel <= level;
}

/** One stat line an item rolled, and how much it adds. */
export interface RolledAffix {
  affixId: AffixId;
  value: number;
}

/** How an item stands now, whatever it was made as. */
interface ItemState {
  /** The condition it has lost, in percent from 1 to 100; left out on a whole one. */
  wear?: number;
  /** How many its stack holds, from 2 to `maxStack`; left out for one. */
  count?: number;
}

/** An item of no role's set: its base, the tier it rolled at, and the stat lines its rarity gave it. */
export interface NeutralItem extends ItemState {
  baseId: BaseItemId;
  tier: Tier;
  rarity: NeutralRarity;
  affixes: readonly RolledAffix[];
  line?: undefined;
  /** The level a dreamer must reach to put it on (`reachesLevel`). */
  requiredLevel: number;
}

/** A piece of a role's set: epic, of armor or jewelry, at a tier its line has a design at. Its stat lines are its design's (`itemAffixes`), so it holds none of its own. */
export interface SetPiece extends ItemState {
  baseId: WardrobeBaseId;
  tier: SetTier;
  rarity: 'epic';
  affixes: readonly [];
  /** The role whose set the item is a piece of. */
  line: Role;
  /** The level a dreamer must reach to put it on (`reachesLevel`). */
  requiredLevel: number;
}

/** An item: neutral, or a piece of a role's set. */
export type Item = NeutralItem | SetPiece;

/** An item a dreamer has, named by an id of its own while they keep it. */
export type ItemInstance = Item & { id: string };

/** A neutral item a dreamer has, under its own id. */
export type NeutralInstance = NeutralItem & { id: string };

/**
 * What an item's design goes by, for its name and its icon: its base, its tier, and a set piece's
 * line. It is one `Pick` of each kind of item, so a line stays tied to a set piece's base and tier.
 */
export type ItemDesign = Pick<NeutralItem, 'baseId' | 'tier' | 'line'> | Pick<SetPiece, 'baseId' | 'tier' | 'line'>;

/**
 * A new item id: a UUIDv7, whose leading 48 bits are the milliseconds it was made at, so a
 * dreamer's items sort by id in the order they came by them.
 */
export function newItemId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let ms = Date.now();
  for (let index = 5; index >= 0; index -= 1) {
    bytes[index] = ms % 256;
    ms = Math.floor(ms / 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A common item of the base, at the base's tier, requiring that tier's first level: what the market sells, a trial gives, and a new dreamer holds. */
export function commonItem(baseId: BaseItemId): NeutralItem {
  const { tier } = baseItem(baseId);
  return { baseId, tier, rarity: 'common', affixes: [], requiredLevel: tierBand(tier).first };
}

/** A piece of the role's set of the base, at the tier, requiring the level: the one way an epic is made. */
export function setPieceItem(baseId: WardrobeBaseId, tier: SetTier, role: Role, requiredLevel: number, state: ItemState = {}): SetPiece {
  return { baseId, tier, rarity: 'epic', affixes: [], line: role, requiredLevel, ...state };
}

/** The wear and the count as an item carries them, no wear and a count of one left out. */
export function itemState({ wear = 0, count = 1 }: { wear?: number | undefined; count?: number | undefined }): ItemState {
  return { ...(wear === 0 ? {} : { wear }), ...(count === 1 ? {} : { count }) };
}

/** The condition the item has lost, in percent. */
export function wearOf(item: Item): number {
  return item.wear ?? 0;
}

/** The condition the item has left, in percent: at 0 it adds nothing worn (`countingEquipment`). */
export function itemCondition(item: Item): number {
  return 100 - wearOf(item);
}

/** How many the item is: those in its stack, or one. */
export function countOf(item: Pick<Item, 'count'>): number {
  return item.count ?? 1;
}

/** The condition a fall takes off each worn item that wears out (`wearsOut`), what giving up takes on top, and the condition from which a piece is marked, all in percent. */
export const WEAR = { fall: 10, giveUp: 10, warnAt: 30 } as const;

/** Whether a condition is so low that the piece is marked: `WEAR.warnAt` or less. */
export function isNearlyWornOut(condition: number): boolean {
  return condition <= WEAR.warnAt;
}

/** Whether an item of the base stays with the dreamer who has it, to be neither sold, thrown, nor put in the chest: the Moonstone. */
export function staysWithDreamer(baseId: BaseItemId): boolean {
  return baseItem(baseId).trialOnly === true;
}

/** Whether an item of the base wears out: a weapon, an off hand, or armor, but no jewelry and not the Moonstone. */
export function wearsOut(baseId: BaseItemId): boolean {
  const { slot } = baseItem(baseId);
  return slot !== undefined && slot !== 'neck' && slot !== 'bracelet' && !staysWithDreamer(baseId);
}

/** A common item of the base, at the base's tier, under a new id. */
export function commonInstance(baseId: BaseItemId): NeutralInstance {
  return { id: newItemId(), ...commonItem(baseId) };
}

/**
 * The item of the fields, read from outside: with a line exactly when it is epic, and then only of
 * armor or jewelry at a tier set pieces are made at, so every item it gives has a design. An
 * epic comes without the affixes given, since its lines are its design's, so the lines a set piece
 * once rolled drop out as it is read. Any other fields make no item.
 */
export function itemOf({
  baseId,
  tier,
  rarity,
  affixes,
  line,
  requiredLevel,
  wear,
  count,
}: Pick<Item, 'baseId' | 'tier' | 'requiredLevel'> & {
  rarity: Rarity;
  affixes: readonly RolledAffix[];
  line: Role | undefined;
  wear?: number | undefined;
  count?: number | undefined;
}): Item | undefined {
  const state = itemState({ wear, count });
  if (line === undefined) return rarity === 'epic' ? undefined : { baseId, tier, rarity, affixes, requiredLevel, ...state };
  return rarity === 'epic' && isWardrobeBase(baseId) && isSetTier(tier) ? setPieceItem(baseId, tier, line, requiredLevel, state) : undefined;
}

/** What a dreamer wears, by slot. */
export type Equipment = Partial<Record<EquipSlot, Item>>;

/**
 * What of the equipment counts for a dreamer of the level: each item whose level they reach
 * (`reachesLevel`) and that is not worn out (`itemCondition`). Any other stays worn and held, as
 * `handAllows` reads the hands, but adds nothing to the stats, the swings, or a set until they reach
 * its level or it is repaired.
 */
export function countingEquipment(equipment: Equipment, level: number): Equipment {
  return Object.fromEntries(Object.entries(equipment).filter(([, item]) => reachesLevel(item, level) && itemCondition(item) > 0));
}

/**
 * The slot an item of the base is worn in when a dreamer on the path equips it: the first of the
 * slots it fits for them (`fitsSlot`) that is empty, else the first, whose item it replaces. So a
 * weapon goes to an empty off hand only for a Fighter of two weapons, and replaces the main hand's
 * for anyone else. `undefined` for an item to use up, which is worn nowhere.
 */
export function equipSlot(equipment: Equipment, baseId: BaseItemId, spec: Spec | undefined): EquipSlot | undefined {
  const slots = slotsFor(baseId).filter((slot) => fitsSlot(baseId, slot, spec));
  return slots.find((slot) => equipment[slot] === undefined) ?? slots[0];
}

/** What a dreamer holds in their two hands, which is what slot 1 and the abilities read. */
export type Hands = Pick<Equipment, 'mainHand' | 'offHand'>;

/**
 * The catalog key of the display name of an item of the design, which the consumer resolves in its
 * locale: the base's own name, or the design armor and jewelry are made in at the tier, a set
 * piece's in its line's.
 */
export function itemDesignLabelKey(design: ItemDesign): string {
  if (design.line !== undefined) return BASE_ITEMS[design.baseId].lineLabelKeys[design.line][design.tier];
  return isWardrobeBase(design.baseId) ? BASE_ITEMS[design.baseId].tierLabelKeys[design.tier] : BASE_ITEMS[design.baseId].labelKey;
}

/** An item's base, tier, and line as a frame or a chat line carries them, with the line only on a set piece. */
export function designOf({ baseId, tier, line }: { baseId: string; tier: number; line?: Role | undefined }): { baseId: string; tier: number; line?: Role } {
  return { baseId, tier, ...(line === undefined ? {} : { line }) };
}

/**
 * The catalog key of the display name of an item a frame names by its base, tier, and line, as
 * `itemDesignLabelKey` gives it. An unknown id, a tier outside 1 to 5 for armor and jewelry, or a
 * line on a base or at a tier with no design of it resolves to `undefined` so a missing entry
 * surfaces rather than rendering a wrong label.
 */
export function itemLabelKey(baseId: string, tier: number, line?: Role): string | undefined {
  if (!isBaseItemId(baseId)) return undefined;
  if (!isWardrobeBase(baseId)) return line === undefined ? BASE_ITEMS[baseId].labelKey : undefined;
  if (!isTier(tier)) return undefined;
  if (line === undefined) return itemDesignLabelKey({ baseId, tier });
  return isSetTier(tier) ? itemDesignLabelKey({ baseId, tier, line }) : undefined;
}
