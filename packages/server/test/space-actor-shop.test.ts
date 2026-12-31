import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Spec, TradeMessage } from '@somnio/protocol';
import { commonInstance, goodPrice, inventoryMessage, knownItem, repairPrice, setPieceItem } from '@somnio/core';
import type { Character, Inventory, ItemInstance, Point, Sector } from '@somnio/core';
import { bagOf, common } from '../../core/test/support/items.ts';
import { COINS, CUDGEL, MOONSTONE, arena, carrying, characterOf, energy, progression, payloads, FALLEN } from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeNPC } from './support/sectorFactory.ts';

const MERCUS = 'npc:TestSector/mercus';
const PUGNAX = 'npc:TestSector/pugnax';
const INCUS = 'npc:TestSector/incus';
const SARCINA = 'npc:TestSector/sarcina';
const AT_MERCUS: Point = { x: 4, z: 5 };
const AT_PUGNAX: Point = { x: 16, z: 5 };
const AT_INCUS: Point = { x: 16, z: 13 };
const AT_SARCINA: Point = { x: 10, z: 5 };
const DAY_MS = 24 * 60 * 60 * 1000;
const DAGGER: ItemInstance = { id: '00000000-0000-7000-8000-000000000004', ...common('dagger') };
const RARE_AMULET: ItemInstance = {
  id: '00000000-0000-7000-8000-000000000005',
  ...common('amulet'),
  rarity: 'rare',
  affixes: [
    { affixId: 'health', value: 4 },
    { affixId: 'spirit', value: 6 },
    { affixId: 'damage', value: 2 },
  ],
};
const CUDGEL_IN_HAND = carrying({ coins: COINS, worn: [CUDGEL] });
const CUDGEL_IN_BAG = carrying({ coins: COINS, bag: [CUDGEL] });
/** A purse that covers any good twice over. */
const RICH = carrying({ coins: 20_000, worn: [CUDGEL] });
/** A bag with no room left, of caps. */
const FULL_BAG: ItemInstance[] = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({
  id: `00000000-0000-7000-8000-1${String(index).padStart(11, '0')}`,
  ...common('cap'),
}));

const SHOP_FLOOR: Partial<Sector> = {
  npcs: [
    makeNPC('mercus', { x: 4, z: 4 }, {}, 'shopkeeper'),
    makeNPC('sarcina', { x: 10, z: 4 }, {}, 'shopkeeper'),
    makeNPC('pugnax', { x: 16, z: 4 }, {}, 'fighterMaster'),
    makeNPC('incus', { x: 16, z: 12 }, {}, 'smith'),
  ],
};

/** What differs as a dreamer comes back to the space: where they stand, what they carry, and what became of them. */
interface ComingBack {
  at?: Point;
  inventory?: Inventory;
  character?: Partial<Character>;
  /** Whether they left the game, rather than through a door. */
  leftGame?: boolean;
}

function shop(at: Point = AT_MERCUS, options: { inventory?: Inventory; character?: Partial<Character> } = {}) {
  const world = arena(SHOP_FLOOR, { ghost: false });
  const { outbox, sent } = recordingOutbox();
  const dreamer = attachPlayer(world.space, at, 'dreamer', {
    outbox,
    inventory: options.inventory ?? CUDGEL_IN_HAND,
    // The goods hang on the dreamer's id.
    character: { id: '00000000-0000-7000-8000-0000000000d1', ...options.character },
  });
  const inventory = () => world.space.snapshotForPlayer(dreamer.entityId)!.inventory;
  /** Every `inventory` frame after the join's, read once: reading finishes the outbox. */
  const framesAfterJoin = async () => payloads(await collectMessages(dreamer.outbox), 'inventory').slice(1);
  /** Asks the trader for his goods of the day; the frame he answers with, or `undefined` for none. */
  const askGoods = (carrierId = MERCUS) => {
    const before = payloads(sent, 'goods').length;
    world.space.handleAskGoods(carrierId, dreamer.entityId);
    return payloads(sent, 'goods')[before];
  };
  /** Has the dreamer leave the space and join it anew. */
  const comeBack = (changes: ComingBack = {}) => {
    const { checkpoint, transient } = world.space.handOver(dreamer.entityId, changes.leftGame ?? false)!;
    const character = { ...checkpoint.character, ...changes.character, position: changes.at ?? checkpoint.character.position };
    world.space.attach(character, changes.inventory ?? checkpoint.inventory, outbox, 0, 'en', transient);
  };
  return { world, dreamer, sent, inventory, framesAfterJoin, askGoods, comeBack };
}

type Shop = ReturnType<typeof shop>;

describe("the shopkeeper's goods of the day", () => {
  it('are six under ids of their own, the common ones first for what the dreamer wears nothing in', () => {
    const worn = ['cudgel', 'buckler', 'shoulders', 'tunic', 'gloves', 'trousers', 'amulet', 'bracelet', 'bracelet'] as const;
    const s = shop(AT_MERCUS, { inventory: carrying({ worn: worn.map(commonInstance) }) });
    s.world.wall.ms = 7 * DAY_MS;
    const { carrierId, day, goods } = s.askGoods()!;
    expect({ carrierId, day }).toEqual({ carrierId: MERCUS, day: 7 });
    expect(goods.map(({ rarity }) => rarity)).toEqual(['rare', 'rare', 'uncommon', 'uncommon', 'common', 'common']);
    expect(new Set(goods.map(({ id }) => id)).size).toBe(6);
    expect(
      goods
        .slice(4)
        .map(({ baseId }) => baseId)
        .sort(),
    ).toEqual(['boots', 'cap']);
  });

  it.each([true, false])('stay the same once one is bought and put on, and once the dreamer left and came back (out of the game: %s)', (leftGame) => {
    const s = shop(AT_MERCUS, { inventory: RICH });
    const shown = s.askGoods()!;
    s.world.space.handleBuy(MERCUS, shown.goods[5]!.id, s.dreamer.entityId);
    s.world.space.handleEquip(s.inventory().bag[0]!.item.id, undefined, s.dreamer.entityId);
    expect(s.inventory().bag).toEqual([]);
    expect(s.askGoods()).toEqual(shown);
    s.comeBack({ leftGame });
    expect(s.askGoods()).toEqual(shown);
  });

  it('are others on another path and at another level, and the same again back on the path and the level', () => {
    const atLevel = (level: number, spec: Spec) => ({ character: { progression: progression('fighter', { strike: 1 }, { level, spec }) } });
    const s = shop(AT_MERCUS, atLevel(10, 'fighter-tank'));
    const shown = s.askGoods()!;
    for (const other of [atLevel(10, 'fighter-blades'), atLevel(11, 'fighter-tank')]) {
      s.comeBack(other);
      const others = s.askGoods()!.goods.map(({ id }) => id);
      expect(others).toHaveLength(6);
      expect(shown.goods.filter(({ id }) => others.includes(id))).toEqual([]);
    }
    s.comeBack(atLevel(10, 'fighter-tank'));
    expect(s.askGoods()).toEqual(shown);
  });

  it("are new ones from 00:00 UTC, when yesterday's are no longer sold", () => {
    const s = shop(AT_MERCUS, { inventory: RICH });
    s.world.wall.ms = DAY_MS - 1;
    const yesterdays = s.askGoods()!;
    s.world.wall.ms = DAY_MS;
    s.world.space.handleBuy(MERCUS, yesterdays.goods[0]!.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual(RICH);
    const todays = s.askGoods()!;
    expect([yesterdays.day, todays.day]).toEqual([0, 1]);
    expect(yesterdays.goods.filter(({ id }) => todays.goods.some((good) => good.id === id))).toEqual([]);
    s.world.space.handleBuy(MERCUS, yesterdays.goods[0]!.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual(RICH);
    s.world.space.handleBuy(MERCUS, todays.goods[0]!.id, s.dreamer.entityId);
    expect(s.inventory().bag).toHaveLength(1);
  });

  it.each<[string, Point, string, Partial<Character>]>([
    ['from beyond speaking distance', { x: 4, z: 6.1 }, MERCUS, {}],
    ['to a fallen dreamer', AT_MERCUS, MERCUS, FALLEN],
    ['at a master', AT_PUGNAX, PUGNAX, {}],
  ])('are not shown %s', (_label, at, npcId, character) => {
    expect(shop(at, { character }).askGoods(npcId)).toBeUndefined();
  });
});

describe('buying from the shopkeeper', () => {
  it.each([0, 1, 2, 3, 4, 5])(
    'takes exactly the price of good %i and adds one like it to the bag under a new id, in one frame that says what was bought',
    async (index) => {
      const s = shop();
      const { id, ...good } = s.askGoods()!.goods[index]!;
      const price = goodPrice(knownItem({ id, ...good })!);
      s.comeBack({ inventory: carrying({ coins: price }) });
      s.world.space.handleBuy(MERCUS, id, s.dreamer.entityId);
      const bag = [{ place: 0, item: { id: expect.not.stringMatching(id), ...good } }];
      expect(s.inventory()).toEqual({ coins: 0, equipped: {}, bag });
      const { baseId, tier, rarity } = good;
      expect((await s.framesAfterJoin()).slice(1)).toEqual([{ coins: 0, equipped: [], bag, trade: { kind: 'bought', baseId, tier, rarity, coins: price } }]);
    },
  );

  it('sells the same good again, as another item', () => {
    const s = shop(AT_MERCUS, { inventory: RICH });
    const [good] = s.askGoods()!.goods;
    s.world.space.handleBuy(MERCUS, good!.id, s.dreamer.entityId);
    s.world.space.handleBuy(MERCUS, good!.id, s.dreamer.entityId);
    const [first, second] = s.inventory().bag;
    expect({ ...second!.item, id: '' }).toEqual({ ...first!.item, id: '' });
    expect(new Set([good!.id, first!.item.id, second!.item.id]).size).toBe(3);
  });

  /** Asks Mercus for his goods with a purse that covers any, comes back as `changes` say, and asks to buy the first; answers whether anything changed. */
  function buysFirst(changes: ComingBack, npcId = MERCUS): boolean {
    const s = shop(AT_MERCUS, { inventory: RICH });
    const { goods } = s.askGoods()!;
    s.comeBack(changes);
    s.world.space.handleAskGoods(npcId, s.dreamer.entityId);
    const before = s.inventory();
    const heard = payloads(s.sent, 'inventory').length;
    s.world.space.handleBuy(npcId, goods[0]!.id, s.dreamer.entityId);
    const changed = s.inventory() !== before;
    expect(payloads(s.sent, 'inventory').length > heard).toBe(changed);
    return changed;
  }

  it.each<[string, ComingBack, string?]>([
    ['from beyond speaking distance', { at: { x: 4, z: 6.1 } }],
    ['by a fallen dreamer', { character: FALLEN }],
    ['at a master', { at: AT_PUGNAX }, PUGNAX],
    ['at another shopkeeper', { at: AT_SARCINA }, SARCINA],
    ['into a full bag', { inventory: { ...RICH, bag: bagOf(FULL_BAG) } }],
  ])('changes nothing and sends nothing %s', (_label, changes, npcId) => {
    expect(buysFirst({})).toBe(true);
    expect(buysFirst(changes, npcId)).toBe(false);
  });

  it('changes nothing and sends nothing one coin short, or for an id he does not show', async () => {
    const s = shop();
    const { goods } = s.askGoods()!;
    const inventory = carrying({ coins: goodPrice(knownItem(goods[0]!)!) - 1 });
    s.comeBack({ inventory });
    s.world.space.handleBuy(MERCUS, goods[0]!.id, s.dreamer.entityId);
    s.world.space.handleBuy(MERCUS, 'cudgel', s.dreamer.entityId);
    expect(s.inventory()).toEqual(inventory);
    expect(await s.framesAfterJoin()).toHaveLength(1);
  });
});

describe('selling to the shopkeeper', () => {
  it('fills a purse no further than what its frame carries', () => {
    const s = shop(AT_MERCUS, { inventory: { ...CUDGEL_IN_BAG, coins: 2 ** 31 - 1 } });
    s.world.space.handleSell(MERCUS, CUDGEL.id, s.dreamer.entityId);
    expect([s.inventory().coins, s.inventory().bag]).toEqual([2 ** 31 - 1, []]);
  });

  it('buys a common item from the bag for half its value, in one frame that says what was sold and holds it to buy back', async () => {
    const s = shop(AT_MERCUS, { inventory: CUDGEL_IN_BAG });
    s.world.space.handleSell(MERCUS, CUDGEL.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual({ coins: 101, equipped: {}, bag: [] });
    expect(await s.framesAfterJoin()).toEqual([
      { coins: 101, equipped: [], bag: [], trade: { kind: 'sold', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 1 }, buyBack: [CUDGEL] },
    ]);
  });

  it('pays a common sword 75', () => {
    const sword: ItemInstance = { id: '00000000-0000-7000-8000-000000000006', ...common('sword') };
    const s = shop(AT_MERCUS, { inventory: carrying({ bag: [sword] }) });
    s.world.space.handleSell(MERCUS, sword.id, s.dreamer.entityId);
    expect(s.inventory().coins).toBe(75);
  });

  it('pays for a rare item by its value, its rolled lines with it, and leaves the weapon in hand where it is', async () => {
    const s = shop(AT_MERCUS, { inventory: carrying({ coins: COINS, worn: [CUDGEL], bag: [DAGGER, RARE_AMULET] }) });
    s.world.space.handleSell(MERCUS, RARE_AMULET.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual(carrying({ coins: 173, worn: [CUDGEL], bag: [DAGGER] }));
    expect((await s.framesAfterJoin()).map((frame) => frame.trade)).toEqual([{ kind: 'sold', baseId: 'amulet', tier: 1, rarity: 'rare', coins: 73 }]);
  });

  it('holds a full bag of 24 sold, newest first, and lets the first alone go for one more found after', async () => {
    const s = shop(AT_MERCUS, { inventory: carrying({ worn: [CUDGEL], bag: FULL_BAG }) });
    s.world.space.handleDropItem(CUDGEL.id, 0, s.dreamer.entityId);
    for (const cap of FULL_BAG) s.world.space.handleSell(MERCUS, cap.id, s.dreamer.entityId);
    s.world.space.handlePickUp('loot-1', s.dreamer.entityId);
    const found = s.inventory().bag[0]!.item;
    s.world.space.handleSell(MERCUS, found.id, s.dreamer.entityId);
    const held = (await s.framesAfterJoin()).filter(({ trade }) => trade !== undefined).map(({ buyBack }) => buyBack);
    expect(held[0]).toEqual([FULL_BAG[0]]);
    expect(held[23]).toEqual([...FULL_BAG].reverse());
    expect(held[24]).toEqual([found, ...FULL_BAG.slice(1).reverse()]);
  });

  it.each<[string, Point, string, string, Inventory]>([
    ['from beyond speaking distance', { x: 4, z: 6.1 }, MERCUS, CUDGEL.id, CUDGEL_IN_BAG],
    ['at a master', AT_PUGNAX, PUGNAX, CUDGEL.id, CUDGEL_IN_BAG],
    ['of the weapon in hand', AT_MERCUS, MERCUS, CUDGEL.id, CUDGEL_IN_HAND],
    ['of the Moonstone', AT_MERCUS, MERCUS, MOONSTONE.id, carrying({ coins: COINS, bag: [MOONSTONE] })],
    ['of an item not carried', AT_MERCUS, MERCUS, DAGGER.id, CUDGEL_IN_BAG],
  ])('changes nothing and sends nothing %s', async (_label, at, npcId, itemId, inventory) => {
    const s = shop(at, { inventory });
    s.world.space.handleSell(npcId, itemId, s.dreamer.entityId);
    expect(s.inventory()).toEqual(inventory);
    expect(await s.framesAfterJoin()).toEqual([]);
  });

  it('changes nothing for a fallen dreamer', () => {
    const s = shop(AT_MERCUS, { inventory: CUDGEL_IN_BAG, character: { energy: energy({ healthCurrent: 0 }) } });
    s.world.space.handleSell(MERCUS, CUDGEL.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual(CUDGEL_IN_BAG);
  });
});

describe('buying back from the shopkeeper', () => {
  /** A dreamer who sold the rare amulet and the dagger, the dagger last. */
  function sold(inventory: Inventory = carrying({ coins: COINS, worn: [CUDGEL], bag: [DAGGER, RARE_AMULET] })) {
    const s = shop(AT_MERCUS, { inventory });
    s.world.space.handleSell(MERCUS, RARE_AMULET.id, s.dreamer.entityId);
    s.world.space.handleSell(MERCUS, DAGGER.id, s.dreamer.entityId);
    return s;
  }

  it('gives the item back as it was, under its own id, for what he paid, in one frame that says so', async () => {
    const s = sold();
    s.world.space.handleBuyBack(MERCUS, RARE_AMULET.id, s.dreamer.entityId);
    expect(s.inventory()).toEqual(carrying({ coins: 130, worn: [CUDGEL], bag: [RARE_AMULET] }));
    const frames = await s.framesAfterJoin();
    expect(frames.at(-1)).toEqual({
      coins: 130,
      equipped: [{ slot: 'mainHand', item: CUDGEL }],
      bag: [{ place: 0, item: RARE_AMULET }],
      trade: { kind: 'boughtBack', baseId: 'amulet', tier: 1, rarity: 'rare', coins: 73 },
      buyBack: [DAGGER],
    });
  });

  it('says the tier of the item sold and bought back, not that of a like item worn', async () => {
    const worn: ItemInstance = { id: '00000000-0000-7000-8000-000000000007', ...common('tunic') };
    const finer: ItemInstance = { id: '00000000-0000-7000-8000-000000000008', ...common('tunic'), tier: 3 };
    const s = shop(AT_MERCUS, { inventory: carrying({ worn: [worn], bag: [finer] }) });
    s.world.space.handleSell(MERCUS, finer.id, s.dreamer.entityId);
    s.world.space.handleBuyBack(MERCUS, finer.id, s.dreamer.entityId);
    expect((await s.framesAfterJoin()).map(({ trade }) => trade)).toMatchObject([
      { kind: 'sold', tier: 3 },
      { kind: 'boughtBack', tier: 3 },
    ]);
  });

  it('says how many a stack sold and bought back holds, at the price of them all', async () => {
    const stack: ItemInstance = { id: '00000000-0000-7000-8000-00000000000a', ...common('fireworks'), count: 5 };
    const s = shop(AT_MERCUS, { inventory: carrying({ bag: [stack] }) });
    s.world.space.handleSell(MERCUS, stack.id, s.dreamer.entityId);
    s.world.space.handleBuyBack(MERCUS, stack.id, s.dreamer.entityId);
    expect((await s.framesAfterJoin()).map(({ trade }) => trade)).toMatchObject([
      { kind: 'sold', count: 5, coins: 62 },
      { kind: 'boughtBack', count: 5, coins: 62 },
    ]);
  });

  it("says a set piece's line on what was sold and bought back, and gives it back with its line", async () => {
    const wimple: ItemInstance = { id: '00000000-0000-7000-8000-000000000009', ...setPieceItem('cap', 3, 'healer', 1) };
    const s = shop(AT_MERCUS, { inventory: carrying({ coins: COINS, bag: [wimple] }) });
    s.world.space.handleSell(MERCUS, wimple.id, s.dreamer.entityId);
    s.world.space.handleBuyBack(MERCUS, wimple.id, s.dreamer.entityId);
    expect((await s.framesAfterJoin()).map(({ trade }) => trade)).toMatchObject([
      { kind: 'sold', line: 'healer' },
      { kind: 'boughtBack', line: 'healer' },
    ]);
    expect(s.inventory().bag).toEqual([{ place: 0, item: wimple }]);
  });

  it('leaves the frame without the list once he holds nothing to buy back', async () => {
    const s = sold();
    s.world.space.handleBuyBack(MERCUS, RARE_AMULET.id, s.dreamer.entityId);
    s.world.space.handleBuyBack(MERCUS, DAGGER.id, s.dreamer.entityId);
    expect((await s.framesAfterJoin()).at(-1)).not.toHaveProperty('buyBack');
  });

  /**
   * Asks for an item back and expects nothing to change and no frame to answer: the `inventory`
   * frames after the join's are the `before` ones the setup sent. Returns them.
   */
  async function refused(s: Pick<Shop, 'world' | 'dreamer' | 'inventory' | 'framesAfterJoin'>, before: number, carrierId = MERCUS, itemId = RARE_AMULET.id) {
    const held = s.inventory();
    s.world.space.handleBuyBack(carrierId, itemId, s.dreamer.entityId);
    expect(s.inventory()).toEqual(held);
    const frames = await s.framesAfterJoin();
    expect(frames).toHaveLength(before);
    return frames;
  }

  it('changes nothing and sends nothing into a full bag', async () => {
    const boots = commonInstance('boots');
    const s = sold(carrying({ coins: COINS, worn: [CUDGEL, boots], bag: [...FULL_BAG.slice(2), DAGGER, RARE_AMULET] }));
    s.world.space.handleUnequip('mainHand', s.dreamer.entityId);
    s.world.space.handleUnequip('feet', s.dreamer.entityId);
    await refused(s, 4);
  });

  it.each([
    [2, 20],
    [5, 18],
  ])('of %i fireworks into a full bag with a stack of 18, leaves that stack at %i', (count, after) => {
    const stack: ItemInstance = { ...commonInstance('fireworks'), count: 18 };
    const more: ItemInstance = { ...commonInstance('fireworks'), count };
    const s = shop(AT_MERCUS, { inventory: carrying({ coins: COINS, worn: [CUDGEL], bag: [stack, more, ...FULL_BAG.slice(2)] }) });
    s.world.space.handleSell(MERCUS, more.id, s.dreamer.entityId);
    s.world.space.handleUnequip('mainHand', s.dreamer.entityId);
    const { coins, bag } = s.inventory();
    expect(bag).toHaveLength(FULL_BAG.length);
    s.world.space.handleBuyBack(MERCUS, more.id, s.dreamer.entityId);
    const boughtBack = after > 18;
    expect(s.inventory()).toEqual({ coins: boughtBack ? COINS : coins, equipped: {}, bag: [{ place: 0, item: { ...stack, count: after } }, ...bag.slice(1)] });
    expect(payloads(s.sent, 'inventory').at(-1)!.buyBack).toEqual(boughtBack ? undefined : [more]);
  });

  it('changes nothing and sends nothing one coin short', async () => {
    const s = sold(carrying({ bag: [DAGGER, RARE_AMULET] }));
    s.world.space.handleDropCoins(s.inventory().coins - 72, 0, s.dreamer.entityId);
    await refused(s, 3);
  });

  it('changes nothing and sends nothing for an item he does not hold', async () => {
    await refused(sold(), 2, MERCUS, CUDGEL.id);
  });

  it('changes nothing and sends nothing at a master', async () => {
    const world = arena({ npcs: [...SHOP_FLOOR.npcs!.slice(0, 1), makeNPC('pugnax', { x: 5, z: 4 }, {}, 'fighterMaster')] }, { ghost: false });
    const dreamer = attachPlayer(world.space, AT_MERCUS, 'dreamer', { inventory: carrying({ coins: COINS, bag: [RARE_AMULET] }) });
    world.space.handleSell(MERCUS, RARE_AMULET.id, dreamer.entityId);
    const s = {
      world,
      dreamer,
      inventory: () => world.space.snapshotForPlayer(dreamer.entityId)!.inventory,
      framesAfterJoin: async () => payloads(await collectMessages(dreamer.outbox), 'inventory').slice(1),
    };
    await refused(s, 1, PUGNAX);
  });

  it('holds nothing for a dreamer who left the space and came back', async () => {
    const s = sold();
    const { checkpoint, transient } = s.world.space.handOver(s.dreamer.entityId, false)!;
    s.world.space.attach(checkpoint.character, checkpoint.inventory, s.dreamer.outbox, 0, 'en', transient);
    expect((await refused(s, 3, MERCUS, DAGGER.id)).at(-1)).toEqual(inventoryMessage(checkpoint.inventory));
  });

  it('checkpoints the purse and the bag as a sale and a buy-back left them', () => {
    const s = sold();
    const checkpointed = () => s.world.space.snapshotForPlayer(s.dreamer.entityId)!.inventory;
    expect(checkpointed()).toEqual(carrying({ coins: 203, worn: [CUDGEL] }));
    s.world.space.handleBuyBack(MERCUS, RARE_AMULET.id, s.dreamer.entityId);
    expect(checkpointed()).toEqual(carrying({ coins: 130, worn: [CUDGEL], bag: [RARE_AMULET] }));
  });
});

describe('a repair', () => {
  const SWORD: ItemInstance = { id: '00000000-0000-7000-8000-00000000000b', ...common('sword'), wear: 10 };
  /** Trousers that add 46 Health, 6 of it their own, worn out. */
  const TROUSERS: ItemInstance = {
    id: '00000000-0000-7000-8000-00000000000c',
    ...common('trousers'),
    rarity: 'rare',
    affixes: [{ affixId: 'health', value: 40 }],
    wear: 100,
  };
  const BOOTS: ItemInstance = { id: '00000000-0000-7000-8000-00000000000d', ...common('boots'), wear: 50 };
  const whole = ({ wear: _wear, ...item }: ItemInstance): ItemInstance => item;
  /** Worn sword, worn-out trousers, and a whole amulet, with worn boots in the bag. */
  const worn = (coins: number, sword: ItemInstance = SWORD, trousers: ItemInstance = TROUSERS): Inventory =>
    carrying({ coins, worn: [sword, trousers, RARE_AMULET], bag: [BOOTS] });
  /** A tenth of the sword's 150. */
  const SWORD_PRICE = 15;
  const TROUSERS_PRICE = repairPrice(TROUSERS);
  const ALL_PRICE = SWORD_PRICE + TROUSERS_PRICE;

  it.each([
    ['a shopkeeper', AT_MERCUS, MERCUS],
    ['the smith', AT_INCUS, INCUS],
  ])('by %s of one worn piece takes its price alone, once however often it is pressed, and says what it mended', async (_label, at, carrierId) => {
    const s = shop(at, { inventory: worn(SWORD_PRICE * 3) });
    s.world.space.handleRepair(carrierId, SWORD.id, s.dreamer.entityId);
    s.world.space.handleRepair(carrierId, SWORD.id, s.dreamer.entityId);
    const repaired = worn(SWORD_PRICE * 2, whole(SWORD));
    expect(s.inventory()).toEqual(repaired);
    const trade: TradeMessage = { kind: 'repaired', coins: SWORD_PRICE, item: { baseId: 'sword', tier: 1, rarity: 'common' } };
    expect(await s.framesAfterJoin()).toEqual([inventoryMessage(repaired, { trade })]);
  });

  it('of everything worn takes the price of it all, leaves the bag alone, and brings back what a worn-out piece added', async () => {
    const s = shop(AT_INCUS, { inventory: worn(ALL_PRICE) });
    expect(characterOf(s.world.space, s.dreamer.entityId).energy.healthMax).toBe(103 + 4);
    s.world.space.handleRepair(INCUS, undefined, s.dreamer.entityId);
    s.world.space.handleRepair(INCUS, undefined, s.dreamer.entityId);
    const repaired = worn(0, whole(SWORD), whole(TROUSERS));
    expect(s.inventory()).toEqual(repaired);
    expect(await s.framesAfterJoin()).toEqual([inventoryMessage(repaired, { trade: { kind: 'repaired', coins: ALL_PRICE } })]);
    // A Vigil's 103, the amulet's 4, and the trousers' 46.
    expect(characterOf(s.world.space, s.dreamer.entityId).energy.healthMax).toBe(103 + 4 + 46);
  });

  it.each<[string, string, string | undefined, Inventory, Point?, Partial<Character>?]>([
    ['of one piece one coin short', MERCUS, SWORD.id, worn(SWORD_PRICE - 1)],
    ['of everything one coin short', MERCUS, undefined, worn(ALL_PRICE - 1)],
    ['of a piece in the bag', MERCUS, BOOTS.id, worn(1000)],
    ['of a whole piece', MERCUS, RARE_AMULET.id, worn(1000)],
    ['with nothing worn below 100', MERCUS, undefined, carrying({ coins: 1000, worn: [CUDGEL, RARE_AMULET], bag: [BOOTS] })],
    ['at a master', PUGNAX, SWORD.id, worn(1000), AT_PUGNAX],
    ['from beyond speaking distance', MERCUS, SWORD.id, worn(1000), { x: 4, z: 6.1 }],
    ['by a fallen dreamer', MERCUS, SWORD.id, worn(1000), AT_MERCUS, FALLEN],
  ])('%s changes nothing and sends nothing', async (_label, carrierId, itemId, inventory, at = AT_MERCUS, character = {}) => {
    const s = shop(at, { inventory, character });
    s.world.space.handleRepair(carrierId, itemId, s.dreamer.entityId);
    expect(s.inventory()).toEqual(inventory);
    expect(await s.framesAfterJoin()).toEqual([]);
  });
});

describe('the shopkeeper', () => {
  const passed: Partial<Character> = { quests: { active: [{ questId: 'fighter-trial', progress: [1] }], done: [], bounties: [] } };

  it.each<[string, Partial<Character>, (space: Shop['world']['space'], entityId: string) => void]>([
    ['gives no trial', {}, (space, entityId) => space.handleAcceptQuest(MERCUS, 'fighter-trial', entityId)],
    ['takes no trial in', passed, (space, entityId) => space.handleTurnInQuest(MERCUS, 'fighter-trial', entityId)],
    [
      'resets no talents',
      { progression: progression('fighter', { strike: 1, guard: 1 }, { level: 2 }) },
      (space, entityId) => space.handleResetTalents(MERCUS, entityId),
    ],
  ])('%s', (_label, character, request) => {
    const s = shop(AT_MERCUS, { character });
    const { progression: before, quests } = characterOf(s.world.space, s.dreamer.entityId);
    request(s.world.space, s.dreamer.entityId);
    expect(characterOf(s.world.space, s.dreamer.entityId)).toMatchObject({ progression: before, quests });
  });
});
