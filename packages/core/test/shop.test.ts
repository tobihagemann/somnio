import { ROLES, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { AFFIXES, affix } from '../src/affixes.ts';
import type { AffixId } from '../src/affixes.ts';
import type { Inventory } from '../src/domain/inventory.ts';
import { BASE_ITEMS, SET_TIERS, baseItem, commonInstance, commonItem, isWardrobeBase, setPieceItem } from '../src/items.ts';
import type { BaseItemId, ItemInstance } from '../src/items.ts';
import {
  MARKET_WARES,
  SHELF_PRICES,
  buyBackable,
  buyable,
  goodPrice,
  itemValue,
  repairAllPrice,
  repairPrice,
  resetPrice,
  salePrice,
  sellable,
  sellableItem,
  soldToShopAfterSale,
} from '../src/shop.ts';
import { bagOf, carrying } from './support/items.ts';

const purse = (coins: number): Inventory => ({ coins, equipped: {}, bag: [] });

describe('the shop', () => {
  it('pays half an item value, rounded down', () => {
    expect(salePrice(commonItem('sword'))).toBe(75);
    expect(salePrice(commonItem('cap'))).toBe(12);
  });

  it('pays for a worn piece what it pays for a whole one, and for a stack all it holds', () => {
    const sword = commonItem('sword');
    expect([10, 100].map((wear) => salePrice({ ...sword, wear }))).toEqual([75, 75]);
    expect([1, 2, 20].map((count) => salePrice({ ...commonItem('fireworks'), count }))).toEqual([12, 25, 250]);
  });

  it('adds each rolled line to the value at its worth for each point', () => {
    const trousers = {
      ...commonItem('trousers'),
      rarity: 'uncommon' as const,
      affixes: [
        { affixId: 'health' as const, value: 3 },
        { affixId: 'guard' as const, value: 2 },
      ],
    };
    expect(itemValue(trousers)).toBe(40 + 3 * AFFIXES.health.worth + 2 * AFFIXES.guard.worth);
    expect(salePrice(trousers)).toBe(Math.floor((40 + 15 + 26) / 2));
  });

  it("values a set piece at one and a half times its base and its design's lines", () => {
    const eye = setPieceItem('amulet', 3, 'mystic', 1);
    const lines =
      18 * AFFIXES.spirit.worth +
      30 * AFFIXES['spirit-recovery'].worth +
      30 * AFFIXES['ward-strength'].worth +
      18 * AFFIXES.steadiness.worth +
      18 * AFFIXES.health.worth;
    expect(itemValue(eye)).toBe((70 + lines) * 1.5);
    expect(salePrice(eye)).toBe(390);
  });

  it('sells every set piece above the best rare of its base at its tier', () => {
    for (const tier of SET_TIERS) {
      for (const baseId of (Object.keys(BASE_ITEMS) as BaseItemId[]).filter(isWardrobeBase)) {
        const tops = (Object.keys(AFFIXES) as AffixId[])
          .filter((affixId) => affix(affixId).slots.includes(baseItem(baseId).slot!))
          .map((affixId) => AFFIXES[affixId].tiers[tier][1] * AFFIXES[affixId].worth)
          .sort((a, b) => b - a);
        const bestRare = baseItem(baseId).value + tops.slice(0, 4).reduce((sum, worth) => sum + worth, 0);
        for (const role of ROLES) expect(itemValue(setPieceItem(baseId, tier, role, 1)), `${role} ${baseId} at tier ${tier}`).toBeGreaterThan(bestRare);
      }
    }
  });

  it('never pays less for a line that rolled higher', () => {
    for (const affixId of Object.keys(AFFIXES) as AffixId[]) {
      const [least, most] = AFFIXES[affixId].tiers[3];
      const sales = Array.from({ length: most - least + 1 }, (_, step) =>
        salePrice({ ...commonItem('amulet'), tier: 3, rarity: 'uncommon', affixes: [{ affixId, value: least + step }] }),
      );
      expect(sales).toEqual([...sales].sort((a, b) => a - b));
    }
  });

  it('buys an item of every kind but the Moonstone', () => {
    expect((Object.keys(BASE_ITEMS) as BaseItemId[]).filter((baseId) => !sellable(commonItem(baseId)))).toEqual(['moonstone']);
  });

  it('buys anything from the bag by its id but the Moonstone, and nothing worn', () => {
    const cudgel = commonInstance('cudgel');
    const amulet: ItemInstance = { ...commonInstance('amulet'), rarity: 'rare', affixes: [{ affixId: 'health', value: 5 }] };
    const moonstone = commonInstance('moonstone');
    const sword = commonInstance('sword');
    const inventory: Inventory = { coins: 100, equipped: { mainHand: sword }, bag: bagOf([cudgel, amulet, moonstone]) };
    expect([cudgel.id, amulet.id].map((itemId) => sellableItem(inventory, itemId))).toEqual([cudgel, amulet]);
    expect([moonstone.id, sword.id, 'purse'].map((itemId) => sellableItem(inventory, itemId))).toEqual([undefined, undefined, undefined]);
  });

  it('sells back an item he holds for what he paid, into a bag with room', () => {
    const cap = commonInstance('cap');
    const sold = [commonInstance('sword'), cap];
    expect(buyBackable(purse(12), sold, cap.id)).toBe(cap);
    expect(buyBackable(purse(11), sold, cap.id)).toBeUndefined();
    expect(buyBackable(purse(100), sold, commonInstance('cap').id)).toBeUndefined();
    const full = bagOf(Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, () => commonInstance('cap')));
    expect(buyBackable({ ...purse(100), bag: full }, sold, cap.id)).toBeUndefined();
  });

  it('sells back fireworks into a full bag as far as a stack there has room', () => {
    const stack = (count: number): ItemInstance => ({ ...commonInstance('fireworks'), count });
    const caps = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, () => commonInstance('cap'));
    const inventory = carrying({ coins: 1000, bag: [...caps, stack(18)] });
    const [two, five] = [stack(2), stack(5)];
    expect([two, five].map(({ id }) => buyBackable(inventory, [two, five], id))).toEqual([two, undefined]);
  });

  it('holds the newest sale first, and no more than the cap', () => {
    const sales = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems + 1 }, () => commonInstance('cap'));
    const held = sales.reduce<ItemInstance[]>(soldToShopAfterSale, []);
    expect(held).toEqual(sales.slice(1).reverse());
  });
});

describe("a trader's goods of the day", () => {
  const magic: ItemInstance = { ...commonInstance('sword'), rarity: 'uncommon', affixes: [{ affixId: 'damage', value: 2 }] };

  it('cost a common one its value and any other eight times it, rounded to 5 coins', () => {
    expect(goodPrice(commonItem('sword'))).toBe(150);
    expect(goodPrice(commonItem('cudgel'))).toBe(2);
    expect(itemValue(magic)).toBe(176);
    // Eight times 176 is 1408.
    expect(goodPrice(magic)).toBe(1410);
  });

  it('never sell back for as much as they cost', () => {
    const goods = (Object.keys(BASE_ITEMS) as BaseItemId[])
      .map(commonItem)
      .filter(sellable)
      .flatMap((good) => [good, { ...good, rarity: 'uncommon' as const }]);
    expect(goods.filter((good) => salePrice(good) >= goodPrice(good))).toEqual([]);
  });

  it('are sold for exactly their price, to a dreamer with room for them, and only while on the shelf', () => {
    const goods = [commonInstance('cap'), magic];
    expect(buyable(purse(1410), goods, magic.id)).toBe(magic);
    expect(buyable(purse(1409), goods, magic.id)).toBeUndefined();
    expect(buyable(purse(9999), goods, commonInstance('cap').id)).toBeUndefined();
    const full = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, () => commonInstance('cap'));
    expect(buyable(carrying({ coins: 9999, bag: full }), goods, magic.id)).toBeUndefined();
  });
});

describe('what else coins pay for', () => {
  const worn = (baseId: BaseItemId, wear: number): ItemInstance => ({ ...commonInstance(baseId), ...(wear === 0 ? {} : { wear }) });

  it('repairs a piece for the share of its value it has lost, rounded up, and a whole one for nothing', () => {
    expect([0, 1, 10, 100].map((wear) => repairPrice(worn('sword', wear)))).toEqual([0, 2, 15, 150]);
    expect(repairPrice(worn('cudgel', 10))).toBe(1);
  });

  it('repairs everything worn for what its pieces cost one by one, and nothing in the bag', () => {
    const inventory = carrying({ worn: [worn('sword', 15), worn('cap', 10), worn('amulet', 0)], bag: [worn('mace', 50)] });
    // 22.5 and 2.5, each rounded up by itself.
    expect(repairAllPrice(inventory.equipped)).toBe(23 + 3);
  });

  it('resets talents for 50 coins a level', () => {
    expect([1, 12, 30].map(resetPrice)).toEqual([50, 600, 1500]);
  });

  it('prices every shelf the chest can have, the first free', () => {
    expect(SHELF_PRICES).toEqual([0, 500, 2000, 5000, 10_000]);
    expect(SHELF_PRICES).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves);
  });

  it('sells fireworks at the market for 25 coins, more than a trader pays for them', () => {
    expect(MARKET_WARES).toEqual(['fireworks']);
    expect([goodPrice(commonItem('fireworks')), goodPrice({ ...commonItem('fireworks'), count: 5 })]).toEqual([25, 125]);
    expect(salePrice(commonItem('fireworks'))).toBeLessThan(25);
  });
});
