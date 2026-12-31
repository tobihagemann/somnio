import { EQUIP_SLOTS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import {
  addItem,
  bagFreePlaces,
  bagHasRoom,
  buyBackOf,
  equipItem,
  firstFreePlace,
  gearRefusal,
  grantItem,
  grantPlace,
  inventoryMessage,
  inventoryOf,
  moveItem,
  stowedFor,
  unequipItem,
  withItem,
  withoutItem,
  wornBy,
  withRepaired,
} from '../src/domain/inventory.ts';
import type { Inventory } from '../src/domain/inventory.ts';
import type { Chest } from '../src/chest.ts';
import { WEAR, equipSlot, commonInstance, setPieceItem, slotsFor } from '../src/items.ts';
import type { BaseItemId, EquipSlot, ItemInstance } from '../src/items.ts';
import { bagOf } from './support/items.ts';

const capsOf = (count: number) => bagOf(Array.from({ length: count }, (_, index) => ({ ...commonInstance('cap'), id: `cap-${index}` })));
const item = (baseId: Parameters<typeof commonInstance>[0], id: string): ItemInstance => ({ ...commonInstance(baseId), id });
const placesOf = (inventory: Inventory) => inventory.bag.map(({ place, item: { id } }) => [place, id]);

describe('the bag', () => {
  it('has room below its cap and none at it', () => {
    expect(bagHasRoom({ coins: 0, equipped: {}, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1) })).toBe(true);
    expect(bagHasRoom({ coins: 0, equipped: {}, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) })).toBe(false);
    expect(bagFreePlaces({ coins: 0, equipped: {}, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 3) })).toBe(3);
  });

  it('takes a granted item into its empty slot, else into the bag, else nowhere', () => {
    const wand: Inventory['equipped'] = { offHand: commonInstance('wand') };
    expect(grantPlace({ coins: 0, equipped: {}, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) }, commonInstance('moonstone'), 1)).toBe('offHand');
    expect(grantPlace({ coins: 0, equipped: wand, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1) }, commonInstance('moonstone'), 1)).toBe('bag');
    expect(grantPlace({ coins: 0, equipped: wand, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) }, commonInstance('moonstone'), 1)).toBeUndefined();
    expect(
      grantPlace(
        { coins: 0, equipped: { bracelet1: commonInstance('bracelet') }, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) },
        commonInstance('bracelet'),
        1,
      ),
    ).toBe('bracelet2');
  });

  it('gives an item into its empty slot with the bag full and leaves the bag as it was, into the bag else, and nowhere with room in neither', () => {
    const full = capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems);
    const moonstone = item('moonstone', 'moonstone');
    const intoHand = grantItem({ coins: 0, equipped: {}, bag: full }, moonstone, 1)!;
    expect(intoHand.equipped).toEqual({ offHand: moonstone });
    expect(intoHand.bag).toBe(full);
    const wand: Inventory['equipped'] = { offHand: item('wand', 'wand') };
    expect(placesOf(grantItem({ coins: 0, equipped: wand, bag: [{ place: 1, item: item('cap', 'a') }] }, moonstone, 1)!)).toEqual([
      [0, 'moonstone'],
      [1, 'a'],
    ]);
    expect(grantItem({ coins: 0, equipped: wand, bag: full }, moonstone, 1)).toBeUndefined();
  });

  it('puts a new item at the first free place, past the places taken', () => {
    const bag = [
      { place: 0, item: item('cap', 'a') },
      { place: 2, item: item('cap', 'b') },
    ];
    const inventory: Inventory = { coins: 0, equipped: {}, bag };
    expect(firstFreePlace(inventory)).toBe(1);
    expect(placesOf(withItem(inventory, item('boots', 'c')))).toEqual([
      [0, 'a'],
      [1, 'c'],
      [2, 'b'],
    ]);
    expect(firstFreePlace({ coins: 0, equipped: {}, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) })).toBeUndefined();
  });
});

describe('arranging the bag', () => {
  const cap = item('cap', 'cap');
  const boots = item('boots', 'boots');
  const inventory: Inventory = {
    coins: 0,
    equipped: {},
    bag: [
      { place: 0, item: cap },
      { place: 5, item: boots },
    ],
  };

  it('moves an item to a free place, and onto an occupied one swaps the two', () => {
    expect(placesOf(moveItem(inventory, undefined, undefined, 1, 'cap', 9)!)).toEqual([
      [5, 'boots'],
      [9, 'cap'],
    ]);
    expect(placesOf(moveItem(inventory, undefined, undefined, 1, 'cap', 5)!)).toEqual([
      [0, 'boots'],
      [5, 'cap'],
    ]);
    expect(moveItem(inventory, undefined, undefined, 1, 'cap', 0)).toBe(inventory);
  });

  it('refuses an item the dreamer does not have and a place outside the bag', () => {
    expect(moveItem(inventory, undefined, undefined, 1, 'nothing', 3)).toBeUndefined();
    expect([-1, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, 1.5].map((place) => moveItem(inventory, undefined, undefined, 1, 'cap', place))).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('puts a worn item away at the place it is moved to, while the bag has room', () => {
    const sword = item('sword', 'sword');
    const wearing: Inventory = { ...inventory, equipped: { mainHand: sword } };
    const moved = moveItem(wearing, undefined, undefined, 1, 'sword', 7)!;
    expect([moved.equipped, placesOf(moved)]).toEqual([
      {},
      [
        [0, 'cap'],
        [5, 'boots'],
        [7, 'sword'],
      ],
    ]);
    expect(moveItem({ ...wearing, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) }, undefined, undefined, 1, 'sword', 7)).toBeUndefined();
  });

  it('swaps a worn item with the item at the place it is moved to when that one fits its slot, even in a full bag, and else puts it at the first free place', () => {
    const sword = item('sword', 'sword');
    const dagger = item('dagger', 'dagger');
    const full = capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems).map((bagged) => (bagged.place === 4 ? { place: 4, item: dagger } : bagged));
    const swapped = moveItem({ coins: 0, equipped: { mainHand: sword }, bag: full }, undefined, undefined, 1, 'sword', 4)!;
    expect([swapped.equipped.mainHand, swapped.bag.find(({ place }) => place === 4)?.item]).toEqual([dagger, sword]);
    const apart = moveItem({ ...inventory, equipped: { mainHand: sword } }, undefined, undefined, 1, 'sword', 5)!;
    expect([apart.equipped, placesOf(apart)]).toEqual([
      {},
      [
        [0, 'cap'],
        [1, 'sword'],
        [5, 'boots'],
      ],
    ]);
  });
});

describe('equipping and unequipping', () => {
  it('wears an item from the bag, what the slot wore taking its place there', () => {
    const sword = item('sword', 'sword');
    const dagger = item('dagger', 'dagger');
    const worn = equipItem({ coins: 0, equipped: { mainHand: dagger }, bag: [{ place: 6, item: sword }] }, undefined, undefined, 1, 'sword')!;
    expect([worn.equipped.mainHand, placesOf(worn)]).toEqual([sword, [[6, 'dagger']]]);
  });

  it('wears a bracelet in the slot asked for, and moves a worn bracelet to the other bracelet slot, the two changing slots', () => {
    const [first, second, third] = [item('bracelet', 'first'), item('bracelet', 'second'), item('bracelet', 'third')];
    expect(equipItem({ coins: 0, equipped: {}, bag: bagOf([first]) }, undefined, undefined, 1, 'first', 'bracelet2')!.equipped).toEqual({ bracelet2: first });
    expect(equipItem({ coins: 0, equipped: { bracelet1: first }, bag: [] }, undefined, undefined, 1, 'first', 'bracelet2')!.equipped).toEqual({
      bracelet2: first,
    });
    expect(
      equipItem({ coins: 0, equipped: { bracelet1: first, bracelet2: second }, bag: [] }, undefined, undefined, 1, 'first', 'bracelet2')!.equipped,
    ).toEqual({
      bracelet1: second,
      bracelet2: first,
    });
    expect(equipItem({ coins: 0, equipped: { bracelet1: first, bracelet2: second }, bag: bagOf([third]) }, undefined, undefined, 1, 'third')!.equipped).toEqual(
      {
        bracelet1: third,
        bracelet2: second,
      },
    );
  });

  it('refuses a slot the base does not fit and an item the dreamer does not have', () => {
    const bracelet = item('bracelet', 'bracelet');
    expect(equipItem({ coins: 0, equipped: {}, bag: bagOf([bracelet]) }, undefined, undefined, 1, 'bracelet', 'neck')).toBeUndefined();
    expect(equipItem({ coins: 0, equipped: {}, bag: [] }, undefined, undefined, 1, 'bracelet')).toBeUndefined();
  });

  it('puts a worn item at the first free place, and refuses in a full bag', () => {
    const cap = item('cap', 'cap');
    const off = unequipItem({ coins: 0, equipped: { head: cap }, bag: [{ place: 0, item: item('boots', 'boots') }] }, undefined, undefined, 1, 'head')!;
    expect([off.equipped, placesOf(off)]).toEqual([
      {},
      [
        [0, 'boots'],
        [1, 'cap'],
      ],
    ]);
    expect(
      unequipItem({ coins: 0, equipped: { head: cap }, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) }, undefined, undefined, 1, 'head'),
    ).toBeUndefined();
    expect(unequipItem({ coins: 0, equipped: {}, bag: [] }, undefined, undefined, 1, 'head')).toBeUndefined();
  });
});

describe('the wear rule', () => {
  const cap = item('cap', 'cap');
  const wimple = { id: 'wimple', ...setPieceItem('cap', 3, 'healer', 1) };
  const inventory: Inventory = { coins: 0, equipped: { head: cap }, bag: [{ place: 4, item: wimple }] };
  const swapped = { coins: 0, equipped: { head: wimple }, bag: [{ place: 4, item: cap }] };

  it("wears a set piece only for its line's role, from the bag and in a worn piece's swap alike", () => {
    for (const role of ['fighter', 'mystic', undefined] as const) {
      expect([
        equipItem(inventory, role, undefined, 1, 'wimple'),
        unequipItem(inventory, role, undefined, 1, 'head', 4),
        moveItem(inventory, role, undefined, 1, 'cap', 4),
      ]).toEqual([undefined, undefined, undefined]);
    }
    expect([
      equipItem(inventory, 'healer', undefined, 1, 'wimple'),
      unequipItem(inventory, 'healer', undefined, 1, 'head', 4),
      moveItem(inventory, 'healer', undefined, 1, 'cap', 4),
    ]).toEqual([swapped, swapped, swapped]);
  });

  it("wears an item only from the level it requires, from the bag, in a worn piece's swap, and as a grant alike", () => {
    const helm = { ...item('cap', 'helm'), requiredLevel: 13 };
    const below: Inventory = { coins: 0, equipped: { head: cap }, bag: [{ place: 4, item: helm }] };
    const worn = { coins: 0, equipped: { head: helm }, bag: [{ place: 4, item: cap }] };
    expect([
      equipItem(below, undefined, undefined, 12, 'helm'),
      unequipItem(below, undefined, undefined, 12, 'head', 4),
      moveItem(below, undefined, undefined, 12, 'cap', 4),
    ]).toEqual([undefined, undefined, undefined]);
    expect([
      equipItem(below, undefined, undefined, 13, 'helm'),
      unequipItem(below, undefined, undefined, 13, 'head', 4),
      moveItem(below, undefined, undefined, 13, 'cap', 4),
    ]).toEqual([worn, worn, worn]);
    expect([grantPlace({ coins: 0, equipped: {}, bag: [] }, helm, 12), grantPlace({ coins: 0, equipped: {}, bag: [] }, helm, 13)]).toEqual(['bag', 'head']);
  });

  it('keeps an item worn above the level through a change of path', () => {
    const helm = { ...item('cap', 'helm'), requiredLevel: 13 };
    const worn: Inventory = { coins: 0, equipped: { head: helm }, bag: [] };
    expect(stowedFor(worn, 'fighter', 'fighter-tank')).toEqual(worn);
  });

  it('moves a set piece between bag places for any role', () => {
    for (const role of ['fighter', 'healer', 'mystic', undefined] as const)
      expect(placesOf(moveItem(inventory, role, undefined, 1, 'wimple', 9)!)).toEqual([[9, 'wimple']]);
  });
});

describe('the slots', () => {
  it('wear a bracelet on either bracelet slot, a weapon in either hand, and every other base in the one slot of its kind', () => {
    expect((['bracelet', 'amulet', 'shoulders', 'tunic', 'trousers', 'sword', 'shield'] as const).map((baseId) => slotsFor(baseId))).toEqual([
      ['bracelet1', 'bracelet2'],
      ['neck'],
      ['shoulders'],
      ['chest'],
      ['legs'],
      ['mainHand', 'offHand'],
      ['offHand'],
    ]);
  });

  it('equip a bracelet into the free bracelet slot, else into the first, and any other base into its own slot', () => {
    const bracelet = commonInstance('bracelet');
    expect([
      equipSlot({}, 'bracelet', undefined),
      equipSlot({ bracelet1: bracelet }, 'bracelet', undefined),
      equipSlot({ bracelet1: bracelet, bracelet2: bracelet }, 'bracelet', undefined),
      equipSlot({ bracelet2: bracelet }, 'bracelet', undefined),
    ]).toEqual(['bracelet1', 'bracelet2', 'bracelet1', 'bracelet1']);
    expect(equipSlot({ neck: commonInstance('amulet') }, 'amulet', undefined)).toBe('neck');
  });
});

describe('the hands', () => {
  const sword = item('sword', 'sword');
  const dagger = item('dagger', 'dagger');
  const shield = item('shield', 'shield');

  it('put a weapon into a free off hand only for a Fighter of two weapons, and into the main hand for anyone else', () => {
    const inventory: Inventory = { coins: 0, equipped: { mainHand: dagger }, bag: bagOf([sword]) };
    expect(
      (['fighter-tank', 'healer-mender', undefined, 'fighter-blades'] as const).map((spec) => equipItem(inventory, 'fighter', spec, 1, 'sword')!.equipped),
    ).toEqual([{ mainHand: sword }, { mainHand: sword }, { mainHand: sword }, { mainHand: dagger, offHand: sword }]);
    expect(equipItem(inventory, 'fighter', 'fighter-tank', 1, 'sword', 'offHand')).toBeUndefined();
  });

  it('refuse a swap that would put the item it displaces in a slot the dreamer may not wear it in', () => {
    const inventory: Inventory = { coins: 0, equipped: { mainHand: sword, offHand: shield }, bag: [] };
    expect(equipItem(inventory, 'fighter', 'fighter-blades', 1, 'sword', 'offHand')).toBeUndefined();
    expect(equipItem({ ...inventory, equipped: { mainHand: sword, offHand: dagger } }, 'fighter', 'fighter-blades', 1, 'sword', 'offHand')!.equipped).toEqual({
      mainHand: dagger,
      offHand: sword,
    });
  });

  it("put a worn off hand away onto a weapon's place for anyone but a Fighter of two weapons, who takes the weapon into that hand", () => {
    const inventory: Inventory = { coins: 0, equipped: { offHand: shield }, bag: bagOf([sword]) };
    expect([
      moveItem(inventory, 'fighter', 'fighter-tank', 1, 'shield', 0)!.equipped,
      placesOf(moveItem(inventory, 'fighter', 'fighter-tank', 1, 'shield', 0)!),
    ]).toEqual([
      {},
      [
        [0, 'sword'],
        [1, 'shield'],
      ],
    ]);
    expect(moveItem(inventory, 'fighter', 'fighter-blades', 1, 'shield', 0)!.equipped).toEqual({ offHand: sword });
  });

  it('put the off hand’s weapon in the bag on leaving the path of two weapons, and refuse it with no room', () => {
    const twoWeapons: Inventory = { coins: 0, equipped: { mainHand: sword, offHand: dagger }, bag: [] };
    expect(stowedFor(twoWeapons, 'fighter', 'fighter-blades')).toEqual(twoWeapons);
    expect(stowedFor(twoWeapons, 'fighter', 'fighter-tank')).toEqual({ coins: 0, equipped: { mainHand: sword }, bag: [{ place: 0, item: dagger }] });
    expect(stowedFor({ ...twoWeapons, bag: capsOf(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems) }, 'fighter', 'fighter-tank')).toBeUndefined();
  });
});

describe('an item found or bought', () => {
  const { maxBagItems } = SOMNIO_PROTOCOL_CONSTANTS;
  const fireworks = (id: string, count: number): ItemInstance => ({ ...item('fireworks', id), ...(count === 1 ? {} : { count }) });
  /** A full bag, whose last places hold the stacks. */
  const fullWith = (...stacks: ItemInstance[]): Inventory => ({
    coins: 0,
    equipped: {},
    bag: bagOf([...capsOf(maxBagItems - stacks.length).map((bagged) => bagged.item), ...stacks]),
  });
  /** The stacks in the bag, by their ids and counts. */
  const stacksOf = (inventory: Inventory | undefined) =>
    inventory?.bag.flatMap(({ item: { id, baseId, count } }) => (baseId === 'fireworks' ? [[id, count ?? 1]] : []));

  it('goes into a full bag only as far as the stacks of its base have room, whole or not at all', () => {
    expect(stacksOf(addItem(fullWith(fireworks('lying', 18)), fireworks('new', 2)))).toEqual([['lying', 20]]);
    expect(addItem(fullWith(fireworks('lying', 18)), fireworks('new', 5))).toBeUndefined();
    expect(stacksOf(addItem(fullWith(fireworks('first', 18), fireworks('second', 1)), fireworks('new', 5)))).toEqual([
      ['first', 20],
      ['second', 4],
    ]);
    expect(addItem(fullWith(), fireworks('new', 1))).toBeUndefined();
  });

  it('fills the stacks before it takes a free place with what is left, which keeps its id', () => {
    const inventory: Inventory = { coins: 0, equipped: {}, bag: bagOf([fireworks('lying', 18)]) };
    expect(stacksOf(addItem(inventory, fireworks('new', 2)))).toEqual([['lying', 20]]);
    expect(stacksOf(addItem(inventory, fireworks('new', 5)))).toEqual([
      ['lying', 20],
      ['new', 3],
    ]);
    // One left over is a single item again, which carries no count.
    expect(addItem(inventory, fireworks('new', 3))!.bag[1]!.item).toEqual(item('fireworks', 'new'));
  });

  it('never merges two pieces of gear, alike or not', () => {
    const inventory: Inventory = { coins: 0, equipped: {}, bag: bagOf([item('sword', 'first')]) };
    expect(placesOf(addItem(inventory, { ...item('sword', 'second'), wear: 40 })!)).toEqual([
      [0, 'first'],
      [1, 'second'],
    ]);
    expect(addItem(fullWith(), item('cap', 'another-cap'))).toBeUndefined();
  });

  it('is worn nowhere when it is one to use up', () => {
    const inventory: Inventory = { coins: 0, equipped: {}, bag: bagOf([fireworks('stack', 5)]) };
    expect([equipItem(inventory, 'fighter', undefined, 1, 'stack'), equipItem(inventory, 'fighter', undefined, 1, 'stack', 'mainHand')]).toEqual([
      undefined,
      undefined,
    ]);
    expect(grantPlace(inventory, fireworks('new', 1), 1)).toBe('bag');
  });
});

describe('the wear of a fall', () => {
  /** An item in every slot, each worn by `wear`. */
  const dressed = (wear: number, offHand: BaseItemId = 'shield'): Inventory => {
    const bases: Record<EquipSlot, BaseItemId> = {
      mainHand: 'sword',
      offHand,
      head: 'cap',
      shoulders: 'shoulders',
      chest: 'tunic',
      hands: 'gloves',
      legs: 'trousers',
      feet: 'boots',
      neck: 'amulet',
      bracelet1: 'bracelet',
      bracelet2: 'bracelet',
    };
    const equipped = Object.fromEntries(EQUIP_SLOTS.map((slot) => [slot, { ...item(bases[slot], slot), ...(wear === 0 ? {} : { wear }) }]));
    return { coins: 5, equipped, bag: bagOf([item('mace', 'mace')]) };
  };
  const wearsOf = (inventory: Inventory) => EQUIP_SLOTS.map((slot) => inventory.equipped[slot]!.wear ?? 0);

  it.each([
    [0, 10],
    [95, 100],
    [100, 100],
  ])('takes a weapon, an off hand, and armor worn by %i to %i, never past 100, and leaves jewelry and the bag alone', (wear, after) => {
    const worn = wornBy(dressed(wear), WEAR.fall);
    expect(wearsOf(worn)).toEqual([after, after, after, after, after, after, after, after, wear, wear, wear]);
    expect([worn.coins, worn.bag]).toEqual([5, dressed(wear).bag]);
  });

  it('wears a focus and a weapon in the off hand, and never the Moonstone', () => {
    expect((['wand', 'dagger', 'moonstone'] as const).map((offHand) => wornBy(dressed(0, offHand), WEAR.fall).equipped.offHand!.wear)).toEqual([
      10,
      10,
      undefined,
    ]);
  });

  it('gives new gear where anything wore, and the same inventory where nothing did', () => {
    const whole = dressed(0);
    expect(wornBy(whole, WEAR.fall).equipped).not.toBe(whole.equipped);
    expect(whole).toEqual(dressed(0));
    const spent = dressed(100);
    expect(wornBy(spent, WEAR.giveUp)).toBe(spent);
  });
});

describe("the account's chest", () => {
  it('stays with the inventory through a fall, a repair, a change of path, and an item given', () => {
    const chest: Chest = { shelves: 2, items: [{ shelf: 1, place: 4, item: item('mace', 'kept') }] };
    const inventory: Inventory = {
      coins: 5,
      equipped: { mainHand: { ...item('sword', 'sword'), wear: 40 }, offHand: item('dagger', 'dagger') },
      bag: [],
      chest,
    };
    const changed = {
      fall: wornBy(inventory, WEAR.fall),
      repair: withRepaired(inventory),
      path: stowedFor(inventory, 'fighter', 'fighter-tank')!,
      gift: grantItem(inventory, item('wand', 'gift'), 1)!,
    };
    for (const after of Object.values(changed)) expect(after).not.toBe(inventory);
    expect(Object.values(changed).map((after) => after.chest)).toEqual([chest, chest, chest, chest]);
  });
});

describe('when gear can be changed', () => {
  const worn: Inventory = {
    coins: 0,
    equipped: { mainHand: item('sword', 'sword'), offHand: item('shield', 'shield'), head: item('cap', 'cap') },
    bag: bagOf([item('dagger', 'dagger'), item('cap', 'other-cap')]),
  };
  const wear = (itemId: string) => equipItem(worn, 'fighter', undefined, 1, itemId)!;
  const refusals = (after: Inventory) => [gearRefusal(worn, after, false, false), gearRefusal(worn, after, true, false), gearRefusal(worn, after, true, true)];

  it('refuses a fallen dreamer every change of what they wear, and one in a fight all but the hands', () => {
    const changes: Record<string, [Inventory, ...ReturnType<typeof refusals>]> = {
      'a weapon put on': [wear('dagger'), undefined, undefined, 'fallen'],
      'a cap put on': [wear('other-cap'), undefined, 'fight', 'fallen'],
      'a shield put away': [unequipItem(worn, 'fighter', undefined, 1, 'offHand')!, undefined, undefined, 'fallen'],
      'a cap put away': [moveItem(worn, 'fighter', undefined, 1, 'cap', 7)!, undefined, 'fight', 'fallen'],
      'a sword thrown': [withoutItem(worn, 'sword'), undefined, undefined, 'fallen'],
      'a cap thrown': [withoutItem(worn, 'cap'), undefined, 'fight', 'fallen'],
    };
    for (const [change, [after, ...expected]] of Object.entries(changes)) expect(refusals(after), change).toEqual(expected);
  });

  it('leaves the bag to sort in both, and what wears out in place worn', () => {
    expect(refusals(moveItem(worn, 'fighter', undefined, 1, 'dagger', 9)!)).toEqual([undefined, undefined, undefined]);
    expect(refusals(withoutItem(worn, 'dagger'))).toEqual([undefined, undefined, undefined]);
    expect(refusals(wornBy(worn, WEAR.fall))).toEqual([undefined, undefined, undefined]);
  });
});

describe('the inventory frame', () => {
  const sword = { ...commonInstance('sword'), rarity: 'uncommon' as const, affixes: [{ affixId: 'damage' as const, value: 2 }] };
  const wimple = { id: 'wimple', ...setPieceItem('cap', 3, 'healer', 1) };
  const inventory: Inventory = {
    coins: 42,
    equipped: { bracelet2: commonInstance('bracelet'), offHand: commonInstance('moonstone'), mainHand: sword },
    bag: [
      { place: 3, item: commonInstance('cap') },
      { place: 4, item: wimple },
    ],
  };

  it('carries the worn items in slot order, the bag at its places, and reads back what it carries', () => {
    const message = inventoryMessage(inventory, { trade: { kind: 'bought', baseId: 'cap', tier: 1, rarity: 'common', coins: 5 } });
    expect(message.equipped.map(({ slot }) => slot)).toEqual(['mainHand', 'offHand', 'bracelet2']);
    expect(message.bag.map(({ item }) => item.line)).toEqual([undefined, 'healer']);
    expect(message.trade).toEqual({ kind: 'bought', baseId: 'cap', tier: 1, rarity: 'common', coins: 5 });
    expect(inventoryOf(message)).toEqual(inventory);
  });

  it('carries the wear and the count of an item, a set piece included, and leaves both out of a whole single one', () => {
    const used: Inventory = {
      coins: 0,
      equipped: { mainHand: { ...sword, wear: 40 }, head: { ...wimple, wear: 100 } },
      bag: [{ place: 0, item: { ...commonInstance('fireworks'), count: 20 } }],
    };
    const message = inventoryMessage(used, {}, [{ ...commonInstance('fireworks'), count: 3 }]);
    expect(inventoryOf(message)).toEqual(used);
    expect(buyBackOf(message).map(({ count }) => count)).toEqual([3]);
    const [whole] = inventoryMessage({ coins: 0, equipped: { mainHand: { ...sword, wear: 0, count: 1 } }, bag: [] }).equipped;
    expect([Object.hasOwn(whole!.item, 'wear'), Object.hasOwn(whole!.item, 'count')]).toEqual([false, false]);
  });

  /** Only a build the server's items outrun reads such a frame; it shows what it knows rather than what it would mislabel. */
  it('leaves out an item of an unknown base, tier, or affix, one worn where its base does not fit, and a set piece of a base or at a tier with no design', () => {
    const message = inventoryMessage(inventory);
    const { item: cap } = message.bag[0]!;
    const { item: setPiece } = message.bag[1]!;
    const read = inventoryOf({
      ...message,
      equipped: [...message.equipped, { slot: 'head', item: { ...cap, baseId: 'sword' } }, { slot: 'neck', item: { ...cap, baseId: 'bracelet' } }],
      bag: [
        ...message.bag,
        { place: 5, item: { ...cap, baseId: 'longsword' } },
        { place: 6, item: { ...cap, tier: 9 } },
        { place: 7, item: { ...cap, affixes: [{ affixId: 'luck', value: 1 }] } },
        { place: 8, item: { ...setPiece, id: 'tier-4-wimple', tier: 4 } },
        { place: 9, item: { ...setPiece, id: 'healers-sword', baseId: 'sword' } },
      ],
    });
    expect(read).toEqual(inventory);
  });

  it('reads a set piece sent with rolled lines, one this build does not know included, without them', () => {
    const message = inventoryMessage(inventory);
    const { item: setPiece } = message.bag[1]!;
    const sent = {
      ...setPiece,
      affixes: [
        { affixId: 'health', value: 14 },
        { affixId: 'luck', value: 1 },
      ],
    };
    expect(inventoryOf({ ...message, bag: [message.bag[0]!, { place: 4, item: sent }] })).toEqual(inventory);
  });

  it('carries what the shopkeeper holds to buy back while he holds anything, and reads back the items it knows, in order', () => {
    expect(inventoryMessage(inventory).buyBack).toBeUndefined();
    expect(buyBackOf(inventoryMessage(inventory))).toEqual([]);
    const cap = commonInstance('cap');
    const message = inventoryMessage(inventory, {}, [sword, cap]);
    expect(buyBackOf(message)).toEqual([sword, cap]);
    expect(buyBackOf({ ...message, buyBack: [...message.buyBack!, { ...message.buyBack![1]!, id: 'other', baseId: 'longsword' }] })).toEqual([sword, cap]);
  });
});
