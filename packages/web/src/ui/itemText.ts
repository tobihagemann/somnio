import {
  NO_STATS,
  SET_BONUSES,
  SET_SIZE,
  STUMBLE_SWINGS_COUNTED,
  SET_TITLE_KEYS,
  balancePerSecond,
  baseItem,
  countingEquipment,
  countingSetTier,
  damagePerSecond,
  equipSlot,
  fitsSlot,
  heldSetSlots,
  isBraceletSlot,
  itemCondition,
  itemNameKeys,
  itemStats,
  maxPools,
  monsterKind,
  offHandSwing,
  offHandTakesWeapons,
  quest,
  reachesLevel,
  repairPrice,
  salePrice,
  sellable,
  setBosses,
  setLineFor,
  setQuests,
  shownSetPieces,
  slotsFor,
  statsOf,
  swingFor,
  swingsBeforeStumbling,
  wholeAmount,
  isNearlyWornOut,
  ownedItems,
} from '@somnio/core';
import type {
  Equipment,
  EquipSlot,
  HeldTalent,
  Item,
  People,
  Rarity,
  SetStep,
  SetTier,
  SlotKind,
  StatId,
  StumbleReading,
  Swing,
  Inventory,
} from '@somnio/core';
import { EQUIP_SLOTS } from '@somnio/protocol';
import type { ProgressionMessage, Role, Spec } from '@somnio/protocol';
import { currentLocale, decimal, formatNameList, t, wholeNumber, stackName } from '@/i18n';
import type { Tip, TipLine, TipSetLine } from './hudTooltip';

/** Thunks rather than constants so `t` runs after the locale resolves, each key in a literal `t('...')` the catalog test can find. */
const RARITY_NAMES: Record<Rarity, () => string> = {
  common: () => t('Common'),
  uncommon: () => t('Magic'),
  rare: () => t('Rare'),
  epic: () => t('Epic'),
};

/** Each slot's name on the doll, and each kind of slot's in an item's tip, where a bracelet fits either bracelet slot. */
const SLOT_NAMES: Record<EquipSlot | SlotKind, () => string> = {
  mainHand: () => t('Main hand'),
  offHand: () => t('Off hand'),
  head: () => t('Head'),
  shoulders: () => t('Shoulders'),
  chest: () => t('Chest'),
  hands: () => t('Hands'),
  legs: () => t('Legs'),
  feet: () => t('Feet'),
  neck: () => t('Neck'),
  bracelet: () => t('Bracelet'),
  bracelet1: () => t('Bracelet 1'),
  bracelet2: () => t('Bracelet 2'),
};

const STAT_LINES: Record<StatId, (value: string) => string> = {
  healthMax: (value) => t('+%@ Health', value),
  balanceMax: (value) => t('+%@ Balance', value),
  spiritMax: (value) => t('+%@ Spirit', value),
  damage: (value) => t('+%@ Damage a second', value),
  guard: (value) => t('+%@ Guard', value),
  swingSpeed: (value) => t('+%@%% Swing Speed', value),
  spiritRecovery: (value) => t('+%@%% Spirit Recovery', value),
  mendDepth: (value) => t('+%@ Health a Mend', value),
  wardStrength: (value) => t('+%@%% Ward Strength', value),
  critChance: (value) => t('+%@%% Critical Strike', value),
  mendCritChance: (value) => t('+%@%% Critical Mends', value),
};

export function rarityName(rarity: Rarity): string {
  return RARITY_NAMES[rarity]();
}

export function slotName(slot: EquipSlot | SlotKind): string {
  return SLOT_NAMES[slot]();
}

/** What a stat takes away, as one line, as a worn item's differences say it. */
const STAT_LOSS_LINES: Record<StatId, (value: string) => string> = {
  healthMax: (value) => t('−%@ Health', value),
  balanceMax: (value) => t('−%@ Balance', value),
  spiritMax: (value) => t('−%@ Spirit', value),
  damage: (value) => t('−%@ Damage', value),
  guard: (value) => t('−%@ Guard', value),
  swingSpeed: (value) => t('−%@%% Swing Speed', value),
  spiritRecovery: (value) => t('−%@%% Spirit Recovery', value),
  mendDepth: (value) => t('−%@ Health a Mend', value),
  wardStrength: (value) => t('−%@%% Ward Strength', value),
  critChance: (value) => t('−%@%% Critical Strike', value),
  mendCritChance: (value) => t('−%@%% Critical Mends', value),
};

/** What a stat adds, as one line. */
export function statLine(stat: StatId, value: number): string {
  return STAT_LINES[stat](String(value));
}

/** What a stat changes by, gained or lost, as one line. */
function statChangeLine(stat: StatId, change: number): string {
  return change > 0 ? statLine(stat, change) : STAT_LOSS_LINES[stat](String(-change));
}

/** A number to a tenth, as a damage a second is shown. */
export function toTenth(value: number): string {
  return decimal(Math.round(value * 10) / 10);
}

/** What an item to use up does. */
const USE_LINES: Record<'firework', () => string> = {
  firework: () => t('Goes up where you stand. Everyone near sees and hears it.'),
};

/**
 * What an item does, a line each. One to use up says what using it does (`USE_LINES`). A weapon says its swing by its own lines, in the hand it is worn
 * in or else the main hand (`swingIn`): its damage a second, its speed, and its damage a swing. Then
 * it says how many swings the reader makes in a row with it before they stumble (`stumbleLine`),
 * where they wear it or would wear it (`equipSlot`), beside the rest of what they wear as it counts
 * at their level (`countingEquipment`). An off hand's tool says what it allows. Last comes one total
 * for each stat its base and its lines (`itemAffixes`) add to, a weapon's Damage counted in its swing.
 */
export function itemLines(item: Item, reader: ItemReader): string[] {
  const totals = itemStats(item);
  const wornIn = wornSlot(item, reader.equipped);
  const counted = countingEquipment(reader.equipped, reader.level);
  const swing = swingIn(wornIn ?? 'mainHand', item, counted);
  const stats = (Object.keys(NO_STATS) as StatId[]).filter((stat) => totals[stat] !== 0 && !(swing !== undefined && stat === 'damage'));
  const held = wornIn ?? equipSlot(reader.equipped, item.baseId, reader.spec);
  const stumbling = swing === undefined || held === undefined ? undefined : stumbleReading({ ...counted, [held]: item }, reader);
  const { use } = baseItem(item.baseId);
  return [
    ...(use === undefined ? [] : [USE_LINES[use]()]),
    ...(swing === undefined
      ? []
      : [
          t('%@ damage a second', toTenth(damagePerSecond(swing))),
          t('A swing every %@ s', decimal(swing.seconds)),
          t('%@ damage a swing', String(wholeAmount(swing.damage))),
        ]),
    ...(stumbling === undefined ? [] : [stumbleLine(stumbling)]),
    ...(item.baseId === 'moonstone' ? [t('In the off hand, it lets a Healer mend and use their abilities.')] : []),
    ...(baseItem(item.baseId).focus === true ? [t('In the off hand, it lets a Mystic use their abilities.')] : []),
    ...stats.map((stat) => statLine(stat, totals[stat])),
  ];
}

/** The slot the item is worn in, or `undefined` for an item not worn. */
function wornSlot(item: Item, equipped: Equipment): EquipSlot | undefined {
  return EQUIP_SLOTS.find((slot) => equipped[slot] === item);
}

/** An item's name: its base's, with the suffix of its strongest roll for an uncommon or a rare one, and how many its stack holds. */
export function itemTitle(item: Item): string {
  const { labelKey, suffixKey } = itemNameKeys(item);
  const base = t(labelKey);
  const name = suffixKey === undefined ? base : t(suffixKey, base);
  return stackName(name, item.count, t);
}

/**
 * Who reads an item's tip: their role and path, their level, talents, and people, what they wear, and
 * everything they own. Their level, talents, and people, with what they wear, say their Balance. What
 * they wear also says how much of a set they have, and everything they own, worn or in the bag, says
 * which pieces of a set they hold.
 */
export interface ItemReader {
  role: Role | undefined;
  spec: Spec | undefined;
  level: number;
  talents: readonly HeldTalent[];
  people: People | undefined;
  equipped: Equipment;
  owned: readonly Item[];
}

/** The dreamer as an item's lines and its tip read them. */
export function readerOf(
  { role, spec, level, talents }: Pick<ProgressionMessage, 'role' | 'spec' | 'level' | 'talents'>,
  people: People | undefined,
  inventory: Inventory,
): ItemReader {
  return { role, spec, level, talents, people, equipped: inventory.equipped, owned: ownedItems(inventory) };
}

/**
 * What an item's tip shows past its own lines: the differences it would make worn in place of what
 * its slot holds (`compare`), who drops the pieces of its set (`sources`), and else, for a set piece,
 * the small line saying Shift shows them (`shiftHint`).
 */
export interface ItemTipMore {
  compare?: boolean;
  sources?: boolean;
  shiftHint?: boolean;
}

/** Who alone can wear a piece of the line's set: the caption over a place, and the line beside it. */
export function lineRefusal(line: Role): { caption: string; notice: string } {
  switch (line) {
    case 'fighter':
      return { caption: t('Fighters only'), notice: t('Only Fighters can wear this.') };
    case 'healer':
      return { caption: t('Healers only'), notice: t('Only Healers can wear this.') };
    case 'mystic':
      return { caption: t('Mystics only'), notice: t('Only Mystics can wear this.') };
  }
}

/** The level an item requires, as a fact of its tip and the caption over a place; `undefined` for the first level, which every dreamer has reached. */
export function requiredLevelText(item: Item): string | undefined {
  return item.requiredLevel > 1 ? t('Requires level %@', String(item.requiredLevel)) : undefined;
}

/** What an item's mark says of its wear: that it is worn out, or how little is left from `WEAR.warnAt` down; `undefined` above. */
export function wearText(item: Item): string | undefined {
  const condition = itemCondition(item);
  if (condition === 0) return t('Worn out. Adds nothing until it is repaired.');
  return isNearlyWornOut(condition) ? t('Nearly worn out: %@%% left', String(condition)) : undefined;
}

/** How much of an item's condition is left, in its mark's words where it has a mark (`wearText`); `undefined` for a whole one. */
export function conditionText(item: Item): string | undefined {
  const condition = itemCondition(item);
  return condition === 100 ? undefined : (wearText(item) ?? t('Condition: %@%%', String(condition)));
}

/** That an item worn by a dreamer at `level` adds nothing: it is worn out, or they have not reached its level; `undefined` for one that counts. */
export function idleText(item: Item, level: number): string | undefined {
  if (itemCondition(item) === 0) return wearText(item);
  return reachesLevel(item, level) ? undefined : t('Adds nothing until you reach level %@.', String(item.requiredLevel));
}

/** Why a dreamer below the level cannot wear an item: the caption over a place, and the line beside it. */
export function levelRefusal(level: number): { caption: string; notice: string } {
  return { caption: t('Requires level %@', String(level)), notice: t('You need level %@ to wear this.', String(level)) };
}

/** A step of a set as one line, after the pieces that reach it: "(2) Renewal lasts 4 s longer." */
function setStepLine(step: SetStep): string {
  return t('(%1$@) %2$@', String(step.pieces), t(step.textKey));
}

/**
 * The line's set at the tier as the reader reads it, from what they wear that counts at their level
 * (`countingEquipment`). First come its title and how many of its pieces they wear, with how many
 * more the next step needs for a reader of its role. Then come the steps of the line the reader
 * reads (`setLineFor`), their path's where the set is of their role. A step is lit once the reader
 * is of the line's role, the set is the one counting for them (`countingSetTier`), and they wear
 * enough for it.
 */
export function setLines(line: Role, tier: SetTier, reader: Pick<ItemReader, 'role' | 'spec' | 'level' | 'equipped'>): TipSetLine[] {
  const pieces = shownSetPieces(countingEquipment(reader.equipped, reader.level), line, tier);
  const steps = SET_BONUSES[tier][setLineFor(line, reader)];
  const counts = reader.role === line && countingSetTier(reader.equipped, { role: line, level: reader.level }) === tier;
  const next = reader.role === line ? steps.find((step) => step.pieces > pieces) : undefined;
  return [
    { text: t(SET_TITLE_KEYS[line][tier]), on: true },
    {
      text:
        next === undefined
          ? t('%1$@ of %2$@ pieces worn', String(pieces), String(SET_SIZE))
          : t('%1$@ of %2$@ pieces worn · %3$@ more for (%4$@)', String(pieces), String(SET_SIZE), String(next.pieces - pieces), String(next.pieces)),
      on: true,
    },
    ...steps.map((step) => ({ text: setStepLine(step), on: counts && pieces >= step.pieces })),
  ];
}

/** A set piece's set (`setLines`), none for an item of no line. */
export function itemSetLines(item: Item, reader: ItemReader): TipSetLine[] {
  return item.line === undefined ? [] : setLines(item.line, item.tier, reader);
}

/**
 * Who drops the pieces of the line's set at the tier: each boss with how many of its slots the reader
 * holds a piece of, worn or in the bag (`heldSetSlots`), and its slots, those held marked, then the
 * quests that give one.
 */
function setSourceLines(line: Role, tier: SetTier, reader: ItemReader): TipLine[] {
  const held = heldSetSlots(reader.owned, line, tier);
  const titles = setQuests(tier).map((questId) => t(quest(questId).labelKey));
  const quests =
    titles.length === 0
      ? []
      : [
          titles.length === 1
            ? t('The quest %@ gives its neck piece or a bracelet.', titles[0]!)
            : t('The quests %@ each give its neck piece or a bracelet.', formatNameList(titles, currentLocale())),
        ];
  return [
    { text: t('Who drops its pieces'), caption: true },
    ...setBosses(tier).map(({ bossKind, slots }) => ({
      source: t(monsterKind(bossKind).name),
      have: t('You have %1$@ of %2$@', String(slots.filter((slot) => held.has(slot)).length), String(slots.length)),
      slots: slots.map((slot) => ({ name: slotName(slot), held: held.has(slot) })),
    })),
    ...quests,
  ];
}

/** Whether the reader may compare the item with what they wear: a piece worn somewhere that their role can wear. */
export function comparable(item: Item, reader: ItemReader): boolean {
  return slotsFor(item.baseId).length > 0 && (item.line === undefined || item.line === reader.role);
}

/** The slots the item fits for the reader (`fitsSlot`): both bracelets for a bracelet, and both hands for a Twinblade's weapon. */
function slotsFitting(item: Item, reader: ItemReader): EquipSlot[] {
  return slotsFor(item.baseId).filter((slot) => fitsSlot(item.baseId, slot, reader.spec));
}

/**
 * The slots the item compares with: both it fits for the reader while each holds a piece of its own
 * kind, as two bracelets or a Twinblade's two weapons, else the one a double click wears it in (`equipSlot`).
 * An item worn nowhere compares with none.
 */
function compareSlots(item: Item, reader: ItemReader): EquipSlot[] {
  const kind = baseItem(item.baseId).slot;
  const pair = slotsFitting(item, reader).filter((slot) => {
    const worn = reader.equipped[slot];
    return worn !== undefined && baseItem(worn.baseId).slot === kind;
  });
  const into = equipSlot(reader.equipped, item.baseId, reader.spec);
  return pair.length > 1 || into === undefined ? pair : [into];
}

/**
 * The swing a piece makes held in the slot, by its own lines: the main hand's (`swingFor`), bare
 * hands for none, or the off hand's beside the main hand worn, by that one's own lines (`offHandSwing`).
 */
function swingIn(slot: EquipSlot, piece: Item | undefined, equipped: Equipment): Swing | undefined {
  if (slot === 'mainHand') return swingFor(piece, piece === undefined ? NO_STATS : itemStats(piece));
  if (slot !== 'offHand' || piece === undefined) return undefined;
  const { mainHand } = equipped;
  return offHandSwing({ ...equipped, offHand: piece }, mainHand === undefined ? NO_STATS : itemStats(mainHand));
}

/** How many swings the reader makes in a row wearing `equipped` before they stumble (`swingsBeforeStumbling`): their main hand's, then a Twinblade's off hand's. */
function stumbleReading(equipped: Equipment, reader: ItemReader): StumbleReading {
  const stats = statsOf(equipped, reader);
  const main = swingFor(equipped.mainHand, stats)!;
  const off = offHandTakesWeapons(reader.spec) ? offHandSwing(equipped, stats) : undefined;
  return swingsBeforeStumbling(off === undefined ? [main] : [main, off], maxPools(stats).balanceMax, balancePerSecond(reader.role, reader.talents));
}

/** How many swings in a row before the reader stumbles, as one line. */
function stumbleLine(reading: StumbleReading): string {
  switch (reading) {
    case 'never':
      return t("Your Balance keeps up, so you don't stumble.");
    case 'more':
      return t('You stumble only after more than %@ swings in a row.', String(STUMBLE_SWINGS_COUNTED));
    case 0:
      return t('You stumble on your first swing.');
    case 1:
      return t('You stumble on your second swing.');
    default:
      return t('You stumble after about %@ swings in a row.', String(reading));
  }
}

/** A reading of swings before stumbling as a count to compare by, any count below `'more'`, and `'more'` below `'never'`. */
function stumbleRank(reading: StumbleReading): number {
  if (reading === 'never') return Number.POSITIVE_INFINITY;
  return reading === 'more' ? STUMBLE_SWINGS_COUNTED + 1 : reading;
}

/**
 * How swings before stumbling change, as one line, none for no change: by how many more or fewer,
 * else, where either reading is past a count, the new reading.
 */
function stumbleChangeLines(ours: StumbleReading, before: StumbleReading): TipLine[] {
  if (ours === before) return [];
  const better = stumbleRank(ours) > stumbleRank(before);
  if (typeof ours !== 'number' || typeof before !== 'number') return [{ text: stumbleLine(ours), better }];
  const change = Math.abs(ours - before);
  if (better) return [{ text: change === 1 ? t('1 more swing before you stumble') : t('%@ more swings before you stumble', String(change)), better }];
  return [{ text: change === 1 ? t('1 fewer swing before you stumble') : t('%@ fewer swings before you stumble', String(change)), better }];
}

/**
 * What the slot's piece is called in a comparison: by the slot for a bracelet, and for a piece that
 * fits two slots for the reader (`named`) by the hand, so two comparisons are told apart.
 */
function comparisonCaption(slot: EquipSlot, worn: Item | undefined, named: boolean): string {
  if (worn === undefined) return t('Nothing worn · %@', slotName(slot));
  if (isBraceletSlot(slot)) return t('Instead of your %1$@ on %2$@', itemTitle(worn), slotName(slot));
  if (!named) return t('Instead of your %@', itemTitle(worn));
  return slot === 'offHand' ? t('Instead of your %@ in your off hand', itemTitle(worn)) : t('Instead of your %@ in your main hand', itemTitle(worn));
}

/**
 * What wearing the item would change in place of what each slot it compares with holds
 * (`compareSlots`). Each slot has a caption naming its piece, or the slot empty, then each stat the
 * item changes, gained or lost, as `statsOf` counts it over what counts at the reader's level
 * (`countingEquipment`), so a piece worn above that level counts as nothing. Where either piece is a
 * weapon, its swing's damage a second stands for Damage, with its speed in that hand where that
 * changes, and how many more or fewer swings the reader makes in a row before they stumble. A slot
 * where nothing changes says "No change.".
 */
function comparisonLines(item: Item, reader: ItemReader): TipLine[] {
  const named = slotsFitting(item, reader).length > 1;
  const counted = countingEquipment(reader.equipped, reader.level);
  const theirs = statsOf(counted, { talents: [] });
  return compareSlots(item, reader).flatMap((slot) => {
    const worn = reader.equipped[slot];
    const wearing = { ...counted, [slot]: item };
    const mine = statsOf(wearing, { talents: [] });
    const isWeapon = (piece: Item | undefined): boolean => piece !== undefined && baseItem(piece.baseId).weapon !== undefined;
    const swings = isWeapon(item) || isWeapon(worn);
    const ours = swings ? swingIn(slot, item, counted) : undefined;
    const before = swings ? swingIn(slot, counted[slot], counted) : undefined;
    const perSecond = (swing: Swing | undefined): number => (swing === undefined ? 0 : Math.round(damagePerSecond(swing) * 10) / 10);
    const damage = perSecond(ours) - perSecond(before);
    const speedChanged = ours !== undefined && before !== undefined && decimal(ours.seconds) !== decimal(before.seconds);
    const changes: TipLine[] = [
      ...(swings && damage !== 0
        ? [{ text: damage > 0 ? t('+%@ Damage a second', toTenth(damage)) : t('−%@ Damage a second', toTenth(-damage)), better: damage > 0 }]
        : []),
      ...(speedChanged ? [t('A swing every %1$@ s instead of %2$@ s', decimal(ours.seconds), decimal(before.seconds))] : []),
      ...(swings ? stumbleChangeLines(stumbleReading(wearing, reader), stumbleReading(counted, reader)) : []),
      ...(Object.keys(NO_STATS) as StatId[])
        .filter((stat) => !(swings && stat === 'damage') && mine[stat] !== theirs[stat])
        .map((stat) => ({ text: statChangeLine(stat, mine[stat] - theirs[stat]), better: mine[stat] > theirs[stat] })),
    ];
    return [{ text: comparisonCaption(slot, worn, named), caption: true as const }, ...(changes.length === 0 ? [t('No change.')] : changes)];
  });
}

/** What a tip says of an item's condition, nothing for a whole one: how much is left, in red from `WEAR.warnAt` down, or for a worn-out one, which the tip's first line says, only what its repair costs. */
function conditionLines(item: Item): TipLine[] {
  const text = conditionText(item);
  if (text === undefined) return [];
  if (itemCondition(item) === 0) return [{ text: t('Repair it for %@c.', wholeNumber(repairPrice(item))), note: true }];
  return [wearText(item) === undefined ? text : { text, warning: true }];
}

/**
 * What an item's tip says. Its title is its name in its rarity's color, beside its icon. Its facts
 * are its rarity, the slot it is worn in or else its kind of slot if it has one, who alone can wear a set piece,
 * and the level an item above the first requires, the last two in red for a reader they rule out. An
 * item to use up says so in place of its rarity. An item that is worn out, or worn below its level,
 * first says, in red, that it adds nothing until it is repaired or they reach it. Then come what it
 * does, what wearing it would change where `more` asks (`comparisonLines`), a set piece's set
 * (`itemSetLines`) and who drops its pieces where `more` asks (`setSourceLines`), what the shopkeeper
 * pays for it if he buys it, its condition (`conditionLines`), and anything after that. Last, where
 * `more` asks for it in place of the sources, a set piece's small line says Shift shows who drops it.
 * The tips of what is worn in the slots it compares with stand beside it, which a finger's card has no
 * room for.
 */
export function itemTip(item: Item, after: { lines?: readonly string[]; warning?: string }, reader: ItemReader, more: ItemTipMore = {}): Tip {
  const line = item.line;
  const required = requiredLevelText(item);
  const reached = reachesLevel(item, reader.level);
  const wornIn = wornSlot(item, reader.equipped);
  const idle = wornIn === undefined && itemCondition(item) > 0 ? undefined : idleText(item, reader.level);
  const { slot: kind, use } = baseItem(item.baseId);
  const slot = wornIn ?? kind;
  const beside = (more.compare === true ? compareSlots(item, reader) : []).flatMap((slot) => {
    const there = reader.equipped[slot];
    return there === undefined ? [] : [{ caption: t('Worn · %@', slotName(slot)), tip: itemTip(there, {}, reader) }];
  });
  return {
    title: itemTitle(item),
    rarity: item.rarity,
    icon: item,
    facts: [
      { text: use === undefined ? rarityName(item.rarity) : t('To use up') },
      ...(slot === undefined ? [] : [{ text: slotName(slot) }]),
      ...(line === undefined ? [] : [{ text: lineRefusal(line).caption, ...(reader.role === line ? {} : { refused: true as const }) }]),
      ...(required === undefined ? [] : [{ text: required, ...(reached ? {} : { refused: true as const }) }]),
    ],
    lines: [
      ...(idle === undefined ? [] : [{ text: idle, warning: true as const }]),
      ...itemLines(item, reader),
      ...(more.compare === true ? comparisonLines(item, reader) : []),
      ...itemSetLines(item, reader),
      ...(line !== undefined && more.sources === true ? setSourceLines(line, item.tier, reader) : []),
      ...(sellable(item) ? [t('Sells for %@c', wholeNumber(salePrice(item)))] : []),
      ...conditionLines(item),
      ...(after.lines ?? []),
      ...(line !== undefined && more.sources !== true && more.shiftHint === true
        ? [{ text: t('Hold Shift to see who drops the set.'), note: true as const }]
        : []),
    ],
    ...(after.warning === undefined ? {} : { warning: after.warning }),
    ...(beside.length === 0 ? {} : { beside }),
  };
}
