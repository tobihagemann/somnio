import { EQUIP_SLOTS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { InventoryMessage, ItemMessage, Role, Spec } from '@somnio/protocol';
import { isAffixId } from '../affixes.ts';
import {
  baseItem,
  countOf,
  designOf,
  equipSlot,
  fitsSlot,
  isBaseItemId,
  isHand,
  isTier,
  itemCondition,
  itemOf,
  itemState,
  mayKeep,
  mayWear,
  slotsFor,
  wearOf,
  wearsOut,
} from '../items.ts';
import type { Chest } from '../chest.ts';
import type { EquipSlot, Item, ItemInstance } from '../items.ts';

/** An item in the bag, at the place the dreamer keeps it, from 0 to one less than `maxBagItems`. */
export interface BaggedItem {
  place: number;
  item: ItemInstance;
}

/**
 * Everything a dreamer carries: their coins, what they wear by slot, and their bag in place order, one
 * item to a place. With it goes the chest they share with their account's other dreamers, so that the
 * two are saved together.
 */
export interface Inventory {
  coins: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>;
  bag: readonly BaggedItem[];
  /** Absent when it was not read, as on the client or after a read that failed, and then no save touches it. */
  chest?: Chest;
}

export function isBagPlace(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < SOMNIO_PROTOCOL_CONSTANTS.maxBagItems;
}

/** How many more items the dreamer's bag takes before it holds `maxBagItems`. */
export function bagFreePlaces(inventory: Inventory): number {
  return SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - inventory.bag.length;
}

/** Whether the dreamer's bag takes one more item: the one rule every way into the bag reads, so the bag never passes `maxBagItems`. */
export function bagHasRoom(inventory: Inventory): boolean {
  return bagFreePlaces(inventory) > 0;
}

/** The first place in the bag that holds nothing, where a new item goes; `undefined` in a full bag. */
export function firstFreePlace(inventory: Inventory): number | undefined {
  const taken = new Set(inventory.bag.map(({ place }) => place));
  for (let place = 0; place < SOMNIO_PROTOCOL_CONSTANTS.maxBagItems; place += 1) if (!taken.has(place)) return place;
  return undefined;
}

export function itemAtPlace(inventory: Inventory, place: number): ItemInstance | undefined {
  return inventory.bag.find((bagged) => bagged.place === place)?.item;
}

/** Every item the dreamer owns: what they wear, in slot order, then their bag. */
export function ownedItems(inventory: Inventory): ItemInstance[] {
  return [...EQUIP_SLOTS.flatMap((slot) => inventory.equipped[slot] ?? []), ...inventory.bag.map(({ item }) => item)];
}

/** Everything a dreamer carries before the first `inventory` frame says otherwise: nothing. */
export const NO_INVENTORY: Inventory = { coins: 0, equipped: {}, bag: [] };

/**
 * Where an item given to a dreamer of the level goes, as a trial gives one to a dreamer on no path:
 * the first empty slot they may wear it in (`mayWear`), else the bag while it has room, else nowhere.
 */
export function grantPlace(inventory: Inventory, item: Item, level: number): EquipSlot | 'bag' | undefined {
  const slot = slotsFor(item.baseId).find((fits) => mayWear(item, fits, undefined, undefined, level) && inventory.equipped[fits] === undefined);
  if (slot !== undefined) return slot;
  return bagHasRoom(inventory) ? 'bag' : undefined;
}

/** The inventory with the item given to the dreamer of the level where `grantPlace` puts it; `undefined` with room in neither a slot nor the bag. */
export function grantItem(inventory: Inventory, item: ItemInstance, level: number): Inventory | undefined {
  const place = grantPlace(inventory, item, level);
  if (place === undefined) return undefined;
  return place === 'bag' ? withItem(inventory, item) : { ...inventory, equipped: { ...inventory.equipped, [place]: item } };
}

/** The inventory with the item put in the bag, at `place` or else the first free place. The caller checks the bag has room. */
export function withItem(inventory: Inventory, item: ItemInstance, place = firstFreePlace(inventory)!): Inventory {
  return { ...inventory, bag: inBagOrder([...inventory.bag, { place, item }]) };
}

/**
 * Whether the item goes whole into the dreamer's bag: into a free place, or, one to use up, into the
 * room the stacks of its base have left (`maxStack`).
 */
export function fits(inventory: Inventory, item: Pick<Item, 'baseId' | 'count'>): boolean {
  if (bagHasRoom(inventory)) return true;
  if (baseItem(item.baseId).use === undefined) return false;
  const stacks = inventory.bag.filter((bagged) => bagged.item.baseId === item.baseId);
  return stacks.reduce((room, stack) => room + stackRoom(stack.item), 0) >= countOf(item);
}

/** How many more the stack takes before it holds `maxStack`. */
function stackRoom(stack: ItemInstance): number {
  return SOMNIO_PROTOCOL_CONSTANTS.maxStack - countOf(stack);
}

/**
 * The inventory with an item found or bought put in the bag. One to use up first fills the stacks of
 * its base, and what is left takes the first free place, as any other item does. `undefined` where it
 * does not go in whole (`fits`).
 */
export function addItem(inventory: Inventory, item: ItemInstance): Inventory | undefined {
  if (!fits(inventory, item)) return undefined;
  if (baseItem(item.baseId).use === undefined) return withItem(inventory, item);
  let left = countOf(item);
  const bag = inventory.bag.map((bagged) => {
    const added = bagged.item.baseId === item.baseId ? Math.min(left, stackRoom(bagged.item)) : 0;
    left -= added;
    return added === 0 ? bagged : { ...bagged, item: withCount(bagged.item, countOf(bagged.item) + added) };
  });
  return left === 0 ? { ...inventory, bag } : withItem({ ...inventory, bag }, withCount(item, left));
}

/** The stack holding `count`. */
function withCount({ count: _count, ...item }: ItemInstance, count: number): ItemInstance {
  return { ...item, ...itemState({ wear: item.wear, count }) };
}

/** The inventory with one of a stack in the bag used up, the last one taking the stack with it. `undefined` for an item that is not used up, or not in the bag. */
export function withoutOne(inventory: Inventory, itemId: string): Inventory | undefined {
  const stack = inventory.bag.find(({ item }) => item.id === itemId)?.item;
  if (stack === undefined || baseItem(stack.baseId).use === undefined) return undefined;
  const left = countOf(stack) - 1;
  if (left === 0) return withoutItem(inventory, itemId);
  return { ...inventory, bag: inventory.bag.map((bagged) => (bagged.item === stack ? { ...bagged, item: withCount(stack, left) } : bagged)) };
}

/** The inventory without the item, from the bag or from the slot that wears it. */
export function withoutItem(inventory: Inventory, itemId: string): Inventory {
  const equipped = Object.fromEntries(Object.entries(inventory.equipped).filter(([, worn]) => worn.id !== itemId));
  return { ...inventory, equipped, bag: inventory.bag.filter(({ item }) => item.id !== itemId) };
}

/**
 * The inventory with each worn item the dreamer of `role` on `spec` may not keep where it is worn
 * (`mayKeep`) put in the bag at its first free place, as a change of path asks, so leaving the path
 * of two weapons puts the off hand's weapon away; `undefined` when the bag has no room for them all.
 */
export function stowedFor(inventory: Inventory, role: Role | undefined, spec: Spec | undefined): Inventory | undefined {
  let stowed = inventory;
  for (const slot of EQUIP_SLOTS) {
    const worn = inventory.equipped[slot];
    if (worn === undefined || mayKeep(worn, slot, role, spec)) continue;
    if (!bagHasRoom(stowed)) return undefined;
    const equipped = { ...stowed.equipped };
    delete equipped[slot];
    stowed = withItem({ ...stowed, equipped }, worn);
  }
  return stowed;
}

/**
 * Wears an item the dreamer of `role` on `spec` at `level` has in `slot`, or else in the slot `equipSlot`
 * chooses. From the bag, whatever the slot wore takes the item's place there. Worn in the other of
 * its slots, as a bracelet on the other wrist or a weapon in the other hand, the two items change
 * slots. `undefined` when the dreamer has no such item, or may not wear it in the slot, or may not
 * wear the item it displaces in the slot it leaves (`mayWear`), as a shield in the main hand.
 */
export function equipItem(
  inventory: Inventory,
  role: Role | undefined,
  spec: Spec | undefined,
  level: number,
  itemId: string,
  slot?: EquipSlot,
): Inventory | undefined {
  const bagged = inventory.bag.find(({ item }) => item.id === itemId);
  const wornIn = (Object.keys(inventory.equipped) as EquipSlot[]).find((worn) => inventory.equipped[worn]!.id === itemId);
  const item = bagged?.item ?? (wornIn === undefined ? undefined : inventory.equipped[wornIn]);
  if (item === undefined) return undefined;
  const into = slot ?? equipSlot(inventory.equipped, item.baseId, spec);
  if (into === undefined || !mayWear(item, into, role, spec, level)) return undefined;
  if (into === wornIn) return inventory;
  const displaced = inventory.equipped[into];
  const equipped = { ...inventory.equipped, [into]: item };
  if (wornIn !== undefined) {
    if (displaced === undefined) delete equipped[wornIn];
    else if (mayWear(displaced, wornIn, role, spec, level)) equipped[wornIn] = displaced;
    else return undefined;
    return { ...inventory, equipped };
  }
  const bag = inventory.bag.filter((entry) => entry !== bagged);
  return { ...inventory, equipped, bag: displaced === undefined ? bag : inBagOrder([...bag, { place: bagged!.place, item: displaced }]) };
}

/**
 * Puts what the slot wears into the bag: at `place` when it is free, else at the first free place.
 * Onto a place holding an item that fits the slot for the dreamer's path (`fitsSlot`), the two
 * change places, the bag's item worn in the slot, which the dreamer of `role` on `spec` at `level`
 * must be able to wear. `undefined` when the slot is empty, the dreamer cannot wear the item that would change
 * places, or the bag is full and no item changes places.
 */
export function unequipItem(
  inventory: Inventory,
  role: Role | undefined,
  spec: Spec | undefined,
  level: number,
  slot: EquipSlot,
  place?: number,
): Inventory | undefined {
  const worn = inventory.equipped[slot];
  if (worn === undefined) return undefined;
  const there = place === undefined ? undefined : itemAtPlace(inventory, place);
  if (there !== undefined && fitsSlot(there.baseId, slot, spec)) return equipItem(inventory, role, spec, level, there.id, slot);
  if (!bagHasRoom(inventory)) return undefined;
  const equipped = { ...inventory.equipped };
  delete equipped[slot];
  return withItem({ ...inventory, equipped }, worn, there === undefined && place !== undefined ? place : firstFreePlace(inventory)!);
}

/**
 * Moves an item the dreamer has to a place in the bag. From another place, onto an occupied place
 * the two change places. A worn item is put away as `unequipItem` puts it at that place for the
 * dreamer of `role` on `spec` at `level`.
 */
export function moveItem(
  inventory: Inventory,
  role: Role | undefined,
  spec: Spec | undefined,
  level: number,
  itemId: string,
  place: number,
): Inventory | undefined {
  if (!isBagPlace(place)) return undefined;
  const wornIn = (Object.keys(inventory.equipped) as EquipSlot[]).find((slot) => inventory.equipped[slot]!.id === itemId);
  if (wornIn !== undefined) return unequipItem(inventory, role, spec, level, wornIn, place);
  const moved = inventory.bag.find(({ item }) => item.id === itemId);
  if (moved === undefined) return undefined;
  if (moved.place === place) return inventory;
  const bag = inventory.bag.map((bagged) => {
    if (bagged === moved) return { place, item: bagged.item };
    return bagged.place === place ? { place: moved.place, item: bagged.item } : bagged;
  });
  return { ...inventory, bag: inBagOrder(bag) };
}

/** Why a dreamer cannot change what they wear now: `fallen` they lie fallen, `fight` a nightmare fights them, which leaves them only their hands to change. */
export type GearRefusal = 'fallen' | 'fight';

/** Why a dreamer in a fight or fallen may not change what the slot wears, or `undefined` when they may. */
export function gearSlotRefusal(slot: EquipSlot, inFight: boolean, fallen: boolean): GearRefusal | undefined {
  if (fallen) return 'fallen';
  return inFight && !isHand(slot) ? 'fight' : undefined;
}

/** Why a dreamer in a fight or fallen may not make the change from `before` to `after`, by the items worn in each slot, or `undefined` when they may. The bag is theirs to sort in both. */
export function gearRefusal(before: Inventory, after: Inventory, inFight: boolean, fallen: boolean): GearRefusal | undefined {
  const changed = EQUIP_SLOTS.filter((slot) => before.equipped[slot]?.id !== after.equipped[slot]?.id);
  return changed.map((slot) => gearSlotRefusal(slot, inFight, fallen)).find((refusal) => refusal !== undefined);
}

/** The inventory with `points` of condition off each worn item that wears out (`wearsOut`), none below 0, and the same inventory where none changes. */
export function wornBy(inventory: Inventory, points: number): Inventory {
  return withWorn(inventory, (item) => (!wearsOut(item.baseId) || itemCondition(item) === 0 ? item : { ...item, wear: Math.min(wearOf(item) + points, 100) }));
}

function withoutWear({ wear: _wear, ...item }: ItemInstance): ItemInstance {
  return item;
}

/** The inventory with the worn item of the id whole again, or everything worn without one, and the same inventory where none changes. */
export function withRepaired(inventory: Inventory, itemId?: string): Inventory {
  return withWorn(inventory, (item) => ((itemId !== undefined && item.id !== itemId) || wearOf(item) === 0 ? item : withoutWear(item)));
}

/** The inventory with each worn item as `change` answers it, and the same inventory where it answers every one as it was. */
function withWorn(inventory: Inventory, change: (item: ItemInstance) => ItemInstance): Inventory {
  const equipped = { ...inventory.equipped };
  let changed = false;
  for (const slot of EQUIP_SLOTS) {
    const item = equipped[slot];
    if (item === undefined) continue;
    equipped[slot] = change(item);
    changed ||= equipped[slot] !== item;
  }
  return changed ? { ...inventory, equipped } : inventory;
}

function inBagOrder(bag: BaggedItem[]): BaggedItem[] {
  return bag.sort((a, b) => a.place - b.place);
}

/** What changed hands to produce an `inventory` frame, which the frame carries beside what the dreamer now has. */
export type InventoryChange = Pick<InventoryMessage, 'trade' | 'dropped' | 'pickedUp' | 'rewarded'>;

/**
 * The `inventory` frame of what the dreamer carries, worn items in slot order and the bag in place
 * order, and what the shopkeeper holds for them to buy back while he holds anything.
 */
export function inventoryMessage(inventory: Inventory, change: InventoryChange = {}, buyBack: readonly ItemInstance[] = []): InventoryMessage {
  return {
    coins: inventory.coins,
    equipped: EQUIP_SLOTS.flatMap((slot) => {
      const item = inventory.equipped[slot];
      return item === undefined ? [] : [{ slot, item: itemMessage(item) }];
    }),
    bag: inventory.bag.map(({ place, item }) => ({ place, item: itemMessage(item) })),
    ...change,
    ...(buyBack.length === 0 ? {} : { buyBack: buyBack.map(itemMessage) }),
  };
}

/** What an `inventory` frame says the dreamer carries, without any item this build does not know or that is worn in a slot its base does not fit. */
export function inventoryOf(message: InventoryMessage): Inventory {
  const equipped: Inventory['equipped'] = {};
  for (const { slot, item } of message.equipped) {
    const known = knownItem(item);
    if (known !== undefined && slotsFor(known.baseId).includes(slot)) equipped[slot] = known;
  }
  const bag = message.bag.flatMap(({ place, item }) => {
    const known = knownItem(item);
    return known === undefined ? [] : [{ place, item: known }];
  });
  return { coins: message.coins, equipped, bag: inBagOrder(bag) };
}

/** What an `inventory` frame says the shopkeeper holds for the dreamer to buy back, newest first, without any item this build does not know. */
export function buyBackOf(message: InventoryMessage): ItemInstance[] {
  return (message.buyBack ?? []).flatMap((item) => knownItem(item) ?? []);
}

/** The item as a frame carries it. */
export function itemMessage(item: ItemInstance): ItemMessage {
  return {
    id: item.id,
    ...designOf(item),
    rarity: item.rarity,
    affixes: item.affixes.map(({ affixId, value }) => ({ affixId, value })),
    requiredLevel: item.requiredLevel,
    ...itemState(item),
  };
}

/**
 * An item is known only of a base, a tier, and affixes this build knows, and as `itemOf` makes it,
 * so every item past it has a design. An epic's lines are its design's, so the affixes it is sent
 * with are passed over unread.
 */
export function knownItem({ id, baseId, tier, rarity, affixes, line, requiredLevel, wear, count }: ItemMessage): ItemInstance | undefined {
  const rolled = rarity === 'epic' ? [] : affixes;
  const known = rolled.flatMap(({ affixId, value }) => (isAffixId(affixId) ? [{ affixId, value }] : []));
  if (!isBaseItemId(baseId) || !isTier(tier) || known.length < rolled.length) return undefined;
  const item = itemOf({ baseId, tier, rarity, affixes: known, line, requiredLevel, wear, count });
  return item === undefined ? undefined : { id, ...item };
}
