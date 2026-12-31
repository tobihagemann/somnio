import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { ChestMessage } from '@somnio/protocol';
import { addItem, itemAtPlace, itemMessage, knownItem, withItem, withoutItem } from './domain/inventory.ts';
import type { Inventory } from './domain/inventory.ts';
import { staysWithDreamer } from './items.ts';
import type { ItemInstance } from './items.ts';

/** A place in the chest: a shelf and the place on it, both counted from 0. */
export interface ChestPlace {
  shelf: number;
  place: number;
}

/** An item in the chest, at its place. */
export interface ChestedItem extends ChestPlace {
  item: ItemInstance;
}

/** The chest an account's characters share: how many shelves it has, and what lies on them in the order of their places, one item to a place. */
export interface Chest {
  shelves: number;
  items: readonly ChestedItem[];
}

/** The place in the chest as one number, counted from 0 through each shelf in turn, as it is saved. */
export function chestPlaceNumber({ shelf, place }: ChestPlace): number {
  return shelf * SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces + place;
}

/** The shelf and the place on it that `chestPlaceNumber` gives the number. */
export function chestPlaceAt(number: number): ChestPlace {
  const { chestShelfPlaces } = SOMNIO_PROTOCOL_CONSTANTS;
  return { shelf: Math.floor(number / chestShelfPlaces), place: number % chestShelfPlaces };
}

/** What a dreamer carries and their chest, which an item moves between. */
interface BagAndChest {
  inventory: Inventory;
  chest: Chest;
}

/**
 * Puts an item of the dreamer's bag on the shelf: at `place` when it is free, else at the first free
 * place of that shelf, of those after it, and then of those before it. An item already in the chest
 * moves to `place`, changing places with what lies there, and stays where it is without one.
 * `undefined` for a shelf the chest does not have, an item in neither, the Moonstone, which stays with
 * its Healer, and a chest with no free place.
 */
export function putInChest(inventory: Inventory, chest: Chest, itemId: string, shelf: number, place?: number): BagAndChest | undefined {
  if (shelf >= chest.shelves) return undefined;
  const chested = chest.items.find(({ item }) => item.id === itemId);
  if (chested !== undefined) return { inventory, chest: place === undefined ? chest : movedInChest(chest, chested, shelf, place) };
  const item = inventory.bag.find((bagged) => bagged.item.id === itemId)?.item;
  if (item === undefined || staysWithDreamer(item.baseId)) return undefined;
  const free = place !== undefined && itemInChest(chest, shelf, place) === undefined ? { shelf, place } : firstFreeFrom(chest, shelf);
  if (free === undefined) return undefined;
  return { inventory: withoutItem(inventory, itemId), chest: withItems(chest, [...chest.items, { ...free, item }]) };
}

/** Takes an item out of the chest into the dreamer's bag: at `place` when it is free, else as `addItem` puts it in. `undefined` when the chest does not hold it or the bag has no room. */
export function takeFromChest(inventory: Inventory, chest: Chest, itemId: string, place?: number): BagAndChest | undefined {
  const chested = chest.items.find(({ item }) => item.id === itemId);
  if (chested === undefined) return undefined;
  const { item } = chested;
  const taken = place !== undefined && itemAtPlace(inventory, place) === undefined ? withItem(inventory, item, place) : addItem(inventory, item);
  return taken === undefined
    ? undefined
    : {
        inventory: taken,
        chest: withItems(
          chest,
          chest.items.filter((other) => other !== chested),
        ),
      };
}

/** The chest with the shelf added, counted from 0: only the one after its last, up to `maxChestShelves`, so asking twice for one adds one. `undefined` for any other. */
export function withShelf(chest: Chest, shelf: number): Chest | undefined {
  return shelf === chest.shelves && shelf < SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves ? { ...chest, shelves: shelf + 1 } : undefined;
}

function itemInChest(chest: Chest, shelf: number, place: number): ChestedItem | undefined {
  return chest.items.find((chested) => chested.shelf === shelf && chested.place === place);
}

function firstFreeFrom(chest: Chest, shelf: number): ChestPlace | undefined {
  for (let step = 0; step < chest.shelves; step += 1) {
    const tried = (shelf + step) % chest.shelves;
    for (let place = 0; place < SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces; place += 1) {
      if (itemInChest(chest, tried, place) === undefined) return { shelf: tried, place };
    }
  }
  return undefined;
}

function movedInChest(chest: Chest, moved: ChestedItem, shelf: number, place: number): Chest {
  const there = itemInChest(chest, shelf, place);
  return withItems(
    chest,
    chest.items.map((chested) => {
      if (chested === moved) return { shelf, place, item: moved.item };
      return chested === there ? { shelf: moved.shelf, place: moved.place, item: there.item } : chested;
    }),
  );
}

function withItems(chest: Chest, items: readonly ChestedItem[]): Chest {
  return { ...chest, items: items.toSorted((a, b) => a.shelf - b.shelf || a.place - b.place) };
}

/** The `chest` frame of the account's chest at the carrier, or, for one that could not be read, one that says it is unavailable. */
export function chestMessage(carrierId: string, chest: Chest | undefined): ChestMessage {
  if (chest === undefined) return { carrierId, shelves: 0, items: [], unavailable: true };
  return { carrierId, shelves: chest.shelves, items: chest.items.map(({ shelf, place, item }) => ({ shelf, place, item: itemMessage(item) })) };
}

/** The chest a `chest` frame says, without any item this build does not know, or `undefined` for one that is unavailable. */
export function chestOf(message: ChestMessage): Chest | undefined {
  if (message.unavailable === true) return undefined;
  const items = message.items.flatMap(({ shelf, place, item }) => {
    const known = knownItem(item);
    return known === undefined ? [] : [{ shelf, place, item: known }];
  });
  return withItems({ shelves: message.shelves, items: [] }, items);
}
