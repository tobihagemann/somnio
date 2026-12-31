import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { chestMessage, chestOf, putInChest, takeFromChest, withShelf } from '../src/chest.ts';
import type { Chest } from '../src/chest.ts';
import type { Inventory } from '../src/domain/inventory.ts';
import { commonInstance, setPieceItem } from '../src/items.ts';
import type { BaseItemId, ItemInstance } from '../src/items.ts';
import { carrying } from './support/items.ts';

const { chestShelfPlaces, maxBagItems, maxChestShelves } = SOMNIO_PROTOCOL_CONSTANTS;
const item = (id: string, baseId: BaseItemId = 'cap'): ItemInstance => ({ ...commonInstance(baseId), id });
/** A chest of the shelves, holding an item by id at each `[shelf, place]`. */
const chestWith = (shelves: number, lying: Record<string, [number, number]>): Chest => ({
  shelves,
  items: Object.entries(lying).map(([id, [shelf, place]]) => ({ shelf, place, item: item(id) })),
});
const fullShelf = (shelf: number): Chest['items'] =>
  Array.from({ length: chestShelfPlaces }, (_, place) => ({ shelf, place, item: item(`lying-${shelf}-${place}`) }));
const placesOf = (chest: Chest | undefined) => chest?.items.map(({ shelf, place, item: { id } }) => [id, shelf, place]);
const bagOfOne = carrying({ bag: [item('cap')] });
const fullBag = (last: ItemInstance = item('last')): Inventory =>
  carrying({ bag: [...Array.from({ length: maxBagItems - 1 }, (_, index) => item(`bagged-${index}`)), last] });

describe('putting an item in the chest', () => {
  it('lays it whole at the free place asked for, out of the bag', () => {
    const worn: ItemInstance = { ...item('cap'), wear: 40 };
    const put = putInChest(carrying({ coins: 7, bag: [worn, item('other')] }), chestWith(2, { lying: [1, 9] }), 'cap', 1, 5)!;
    expect(put.chest).toEqual({ shelves: 2, items: [{ shelf: 1, place: 5, item: worn }, expect.objectContaining({ shelf: 1, place: 9 })] });
    expect([put.inventory.coins, put.inventory.bag.map((bagged) => bagged.item.id)]).toEqual([7, ['other']]);
  });

  it('takes the first free place of the shelf where none is asked for or the one asked for is taken', () => {
    const chest = chestWith(1, { a: [0, 0], b: [0, 2] });
    for (const place of [undefined, 0, 2]) expect(placesOf(putInChest(bagOfOne, chest, 'cap', 0, place)?.chest)).toContainEqual(['cap', 0, 1]);
  });

  it('goes on from a full shelf to those after it, then to those before it, and refuses a full chest', () => {
    const landing = (...full: number[]) =>
      placesOf(putInChest(bagOfOne, { shelves: 3, items: full.flatMap(fullShelf) }, 'cap', 1)?.chest)?.find(([id]) => id === 'cap');
    expect([landing(), landing(1), landing(1, 2), landing(0, 1, 2)]).toEqual([['cap', 1, 0], ['cap', 2, 0], ['cap', 0, 0], undefined]);
  });

  it('refuses the Moonstone, a worn item, one the dreamer does not have, and a shelf the chest does not have', () => {
    const inventory = carrying({ worn: [item('sword', 'sword')], bag: [item('moonstone', 'moonstone'), item('cap')] });
    const chest = chestWith(1, { lying: [0, 0] });
    expect(['moonstone', 'sword', 'gone'].map((itemId) => putInChest(inventory, chest, itemId, 0))).toEqual([undefined, undefined, undefined]);
    expect(['cap', 'lying'].map((itemId) => putInChest(inventory, chest, itemId, 1, 0))).toEqual([undefined, undefined]);
  });
});

describe('moving an item within the chest', () => {
  const chest = chestWith(2, { a: [0, 0], b: [0, 3] });

  it('lays it at the place asked for, changing places with what lies there, a full bag no matter', () => {
    const move = (shelf: number, place: number) => putInChest(fullBag(), chest, 'a', shelf, place)!;
    expect(placesOf(move(1, 7).chest)).toEqual([
      ['b', 0, 3],
      ['a', 1, 7],
    ]);
    expect(placesOf(move(0, 3).chest)).toEqual([
      ['b', 0, 0],
      ['a', 0, 3],
    ]);
    expect(placesOf(move(0, 0).chest)).toEqual(placesOf(chest));
  });

  it('leaves it where it lies without a place asked for', () => {
    expect(putInChest(bagOfOne, chest, 'b', 1)).toEqual({ inventory: bagOfOne, chest });
  });
});

describe('taking an item out of the chest', () => {
  const chest = chestWith(1, { a: [0, 0], b: [0, 1] });

  it('puts it at the bag place asked for when it is free, else at the first free one', () => {
    const at = (place?: number) => {
      const taken = takeFromChest(bagOfOne, chest, 'a', place)!;
      expect(placesOf(taken.chest)).toEqual([['b', 0, 1]]);
      return taken.inventory.bag.find((bagged) => bagged.item.id === 'a')!.place;
    };
    expect([at(9), at(0), at()]).toEqual([9, 1, 1]);
  });

  it('refuses a full bag and an item the chest does not hold', () => {
    expect(takeFromChest(fullBag(), chest, 'a')).toBeUndefined();
    expect(takeFromChest(fullBag(), chest, 'a', 0)).toBeUndefined();
    expect(takeFromChest(bagOfOne, chest, 'cap')).toBeUndefined();
  });

  it('fills a stack of its base in a full bag', () => {
    const stacked: Chest = { shelves: 1, items: [{ shelf: 0, place: 0, item: { ...item('new', 'fireworks'), count: 2 } }] };
    const taken = takeFromChest(fullBag({ ...item('stack', 'fireworks'), count: 18 }), stacked, 'new')!;
    expect(taken.inventory.bag.at(-1)!.item).toMatchObject({ id: 'stack', count: 20 });
    expect(taken.chest.items).toEqual([]);
  });
});

describe('withShelf', () => {
  it('adds only the shelf after the last, so asking twice adds one, up to the most', () => {
    const second = withShelf(chestWith(1, { a: [0, 4] }), 1)!;
    expect([second.shelves, placesOf(second)]).toEqual([2, [['a', 0, 4]]]);
    expect([0, 1, 3].map((shelf) => withShelf(second, shelf))).toEqual([undefined, undefined, undefined]);
    expect(withShelf(chestWith(maxChestShelves, {}), maxChestShelves)).toBeUndefined();
  });
});

describe('the chest frame', () => {
  const chest: Chest = {
    shelves: 3,
    items: [
      { shelf: 0, place: 2, item: { ...item('worn', 'sword'), wear: 30 } },
      { shelf: 0, place: 5, item: { ...item('stack', 'fireworks'), count: 4 } },
      { shelf: 2, place: 0, item: { id: 'piece', ...setPieceItem('cap', 2, 'healer', 9) } },
    ],
  };

  it('carries the shelves and each item at its place, and reads back what it carries, in order', () => {
    const message = chestMessage('fixture:Inn/chest', chest);
    expect(message).toMatchObject({ carrierId: 'fixture:Inn/chest', shelves: 3 });
    expect(message).not.toHaveProperty('unavailable');
    expect(chestOf({ ...message, items: message.items.toReversed() })).toEqual(chest);
  });

  it('leaves out an item this build does not know', () => {
    const message = chestMessage('fixture:Inn/chest', chest);
    const items = message.items.map((lying, index) => (index === 1 ? { ...lying, item: { ...lying.item, baseId: 'lute' } } : lying));
    expect(chestOf({ ...message, items })?.items.map((lying) => lying.item.id)).toEqual(['worn', 'piece']);
  });

  it('says a chest that could not be read is unavailable, which reads back as none', () => {
    const message = chestMessage('fixture:Inn/chest', undefined);
    expect(message).toEqual({ carrierId: 'fixture:Inn/chest', shelves: 0, items: [], unavailable: true });
    expect(chestOf(message)).toBeUndefined();
  });
});
