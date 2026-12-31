import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { SomnioMessage } from '@somnio/protocol';
import { SHELF_PRICES, chestMessage, commonInstance, inventoryMessage } from '@somnio/core';
import type { Character, Chest, Inventory, ItemInstance, Point } from '@somnio/core';
import { arena, carrying, FALLEN, caps } from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeNPC } from './support/sectorFactory.ts';

const CHEST = 'fixture:TestSector/chest';
const MERCUS = 'npc:TestSector/mercus';
const AT_CHEST: Point = { x: 5, z: 5 };
const TOO_FAR: Point = { x: 5, z: 6.1 };
const { chestShelfPlaces, maxBagItems, maxChestShelves, maxStack } = SOMNIO_PROTOCOL_CONSTANTS;

const [CAP, TUNIC]: [ItemInstance, ItemInstance] = [{ ...commonInstance('cap'), wear: 40 }, commonInstance('tunic')];
/** One shelf with a tunic at its fourth place. */
const ONE_SHELF: Chest = { shelves: 1, items: [{ shelf: 0, place: 3, item: TUNIC }] };

/** A dreamer who carries `inventory` and stands at a chest, with a shopkeeper as near. */
function atChest(inventory: Inventory, options: { at?: Point; character?: Partial<Character> } = {}) {
  const { space } = arena(
    {
      placements: [{ id: 'chest-1', modelId: 'board', x: 5, z: 4, yaw: 0, elevation: 0 }],
      fixtures: [{ id: 'chest', placement: 'chest-1', service: 'chest' }],
      npcs: [makeNPC('mercus', { x: 6, z: 4 }, {}, 'shopkeeper')],
    },
    { ghost: false },
  );
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(space, options.at ?? AT_CHEST, 'dreamer', { outbox, inventory, character: options.character ?? {} });
  /** Every frame sent since it was last asked for. */
  const news = (): SomnioMessage[] => sent.splice(0);
  news();
  return { space, id: entityId, news, inventory: () => space.snapshotForPlayer(entityId)!.inventory };
}

const chestFrame = (chest: Chest | undefined): SomnioMessage => ({ tag: 'chest', payload: chestMessage(CHEST, chest) });
const inventoryFrame = (inventory: Inventory): SomnioMessage => ({ tag: 'inventory', payload: inventoryMessage(inventory) });

describe('the chest', () => {
  it('shows its shelves and what lies on them, or that it could not be read', () => {
    const c = atChest({ ...carrying(), chest: ONE_SHELF });
    c.space.handleOpenChest(CHEST, c.id);
    expect(c.news()).toEqual([
      {
        tag: 'chest',
        payload: { carrierId: CHEST, shelves: 1, items: [{ shelf: 0, place: 3, item: expect.objectContaining({ id: TUNIC.id, baseId: 'tunic' }) }] },
      },
    ]);
    const unread = atChest(carrying());
    unread.space.handleOpenChest(CHEST, unread.id);
    expect(unread.news()).toEqual([{ tag: 'chest', payload: { carrierId: CHEST, shelves: 0, items: [], unavailable: true } }]);
  });

  it('takes an item in from the bag and gives it out again, whole, the inventory told before the chest each time', () => {
    const before: Inventory = { ...carrying({ coins: 7, bag: [CAP] }), chest: ONE_SHELF };
    const c = atChest(before);
    c.space.handlePutInChest(CHEST, CAP.id, 0, 1, c.id);
    const held: Chest = { shelves: 1, items: [{ shelf: 0, place: 1, item: CAP }, ...ONE_SHELF.items] };
    expect(c.inventory()).toEqual({ ...carrying({ coins: 7 }), chest: held });
    expect(c.news()).toEqual([inventoryFrame(carrying({ coins: 7 })), chestFrame(held)]);

    c.space.handleTakeFromChest(CHEST, CAP.id, 9, c.id);
    const taken: Inventory = { ...before, bag: [{ place: 9, item: CAP }] };
    expect(c.inventory()).toEqual(taken);
    expect(c.news()).toEqual([inventoryFrame(taken), chestFrame(ONE_SHELF)]);
  });

  it('moves an item within itself with a full bag, telling of the chest alone', () => {
    const c = atChest({ ...carrying({ bag: caps(maxBagItems) }), chest: { ...ONE_SHELF, shelves: 2 } });
    c.space.handlePutInChest(CHEST, TUNIC.id, 1, 20, c.id);
    const moved: Chest = { shelves: 2, items: [{ shelf: 1, place: 20, item: TUNIC }] };
    expect(c.inventory().chest).toEqual(moved);
    expect(c.news()).toEqual([chestFrame(moved)]);
  });

  it('gives a stack out onto one of the bag as far as that has room', () => {
    const stack = (count: number): ItemInstance => ({ ...commonInstance('fireworks'), count });
    const [bagged, chested] = [stack(maxStack - 1), stack(5)];
    const c = atChest({ ...carrying({ bag: [bagged] }), chest: { shelves: 1, items: [{ shelf: 0, place: 0, item: chested }] } });
    c.space.handleTakeFromChest(CHEST, chested.id, undefined, c.id);
    expect(c.inventory()).toEqual({
      ...carrying({
        bag: [
          { ...bagged, count: maxStack },
          { ...chested, count: 4 },
        ],
      }),
      chest: { shelves: 1, items: [] },
    });
  });

  const full: Chest = {
    shelves: maxChestShelves,
    items: Array.from({ length: maxChestShelves * chestShelfPlaces }, (_, index) => ({
      shelf: Math.floor(index / chestShelfPlaces),
      place: index % chestShelfPlaces,
      item: index === 0 ? TUNIC : commonInstance('cap'),
    })),
  };
  type AtChest = ReturnType<typeof atChest>;
  const everything = (c: AtChest, carrierId = CHEST) => {
    c.space.handleOpenChest(carrierId, c.id);
    c.space.handlePutInChest(carrierId, CAP.id, 0, undefined, c.id);
    c.space.handleTakeFromChest(carrierId, TUNIC.id, undefined, c.id);
    c.space.handleBuyShelf(carrierId, 1, c.id);
  };
  const rich: Inventory = { ...carrying({ coins: 100_000, bag: [CAP] }), chest: ONE_SHELF };

  it.each<[string, () => AtChest, (c: AtChest) => void]>([
    ['anything asked from beyond speaking distance', () => atChest(rich, { at: TOO_FAR }), everything],
    ['anything a fallen dreamer asks', () => atChest(rich, { character: FALLEN }), everything],
    ['anything asked of a shopkeeper', () => atChest(rich), (c) => everything(c, MERCUS)],
    ['an item for a chest full to its last shelf', () => atChest({ ...rich, chest: full }), (c) => c.space.handlePutInChest(CHEST, CAP.id, 2, 5, c.id)],
    [
      'an item for a full bag',
      () => atChest({ ...rich, bag: carrying({ bag: caps(maxBagItems) }).bag }),
      (c) => c.space.handleTakeFromChest(CHEST, TUNIC.id, undefined, c.id),
    ],
    [
      'a move or a shelf of a chest that could not be read',
      () => atChest(carrying({ coins: 100_000, bag: [CAP] })),
      (c) => {
        c.space.handlePutInChest(CHEST, CAP.id, 0, undefined, c.id);
        c.space.handleTakeFromChest(CHEST, TUNIC.id, undefined, c.id);
        c.space.handleBuyShelf(CHEST, 1, c.id);
      },
    ],
  ])('refuses %s, changing nothing and answering nothing', (_label, arrive, ask) => {
    const c = arrive();
    const before = c.inventory();
    ask(c);
    expect(c.inventory()).toEqual(before);
    expect(c.news()).toEqual([]);
  });
});

describe('a shelf of the chest', () => {
  it.each([1, 2, 3, 4])('%i costs exactly its price once, however often it is asked for, and comes with the coins gone in one change', (shelf) => {
    const coins = SHELF_PRICES[shelf]!;
    const chest: Chest = { ...ONE_SHELF, shelves: shelf };
    const c = atChest({ ...carrying({ coins: 2 * coins }), chest });
    for (let press = 0; press < 2; press += 1) c.space.handleBuyShelf(CHEST, shelf, c.id);
    const bought: Chest = { ...chest, shelves: shelf + 1 };
    expect(c.inventory()).toEqual({ ...carrying({ coins }), chest: bought });
    expect(c.news()).toEqual([{ tag: 'inventory', payload: inventoryMessage(carrying({ coins }), { trade: { kind: 'shelf', coins } }) }, chestFrame(bought)]);
  });

  it.each([
    ['one coin short', 1, 1, SHELF_PRICES[1] - 1],
    ['that is not the next', 1, 2, 100_000],
    ['past the last', maxChestShelves, maxChestShelves, 100_000],
  ])('%s is not sold', (_label, shelves, shelf, coins) => {
    const before: Inventory = { ...carrying({ coins }), chest: { ...ONE_SHELF, shelves } };
    const c = atChest(before);
    c.space.handleBuyShelf(CHEST, shelf, c.id);
    expect(c.inventory()).toEqual(before);
    expect(c.news()).toEqual([]);
  });
});
