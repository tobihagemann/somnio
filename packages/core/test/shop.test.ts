import { ROLES, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { AFFIXES, affix } from '../src/affixes.ts';
import type { AffixId } from '../src/affixes.ts';
import type { Inventory } from '../src/domain/inventory.ts';
import { BASE_ITEMS, SET_TIERS, baseItem, commonInstance, commonItem, isWardrobeBase, setPieceItem } from '../src/items.ts';
import type { BaseItemId, ItemInstance } from '../src/items.ts';
import { WARES, buyBackable, canBuy, isWare, itemValue, price, salePrice, sellable, sellableItem, soldToShopAfterSale } from '../src/shop.ts';
import { bagOf } from './support/items.ts';

const purse = (coins: number): Inventory => ({ coins, equipped: {}, bag: [] });

describe('the shop', () => {
  it('shelves every base of tier 1 but the Moonstone, in order', () => {
    expect(WARES).toEqual([
      'dagger',
      'cudgel',
      'sword',
      'mace',
      'buckler',
      'shield',
      'wand',
      'cap',
      'shoulders',
      'tunic',
      'gloves',
      'trousers',
      'boots',
      'amulet',
      'bracelet',
    ]);
    expect((Object.keys(BASE_ITEMS) as BaseItemId[]).filter((baseId) => baseItem(baseId).tier === 1 && !isWare(baseId))).toEqual(['moonstone']);
    expect(WARES.every((ware) => baseItem(ware).tier === 1)).toBe(true);
  });

  it('sells each ware at its base value', () => {
    expect(WARES.map(price)).toEqual([60, 30, 150, 240, 40, 90, 80, 25, 40, 50, 25, 40, 25, 70, 50]);
  });

  it('pays half an item value, rounded down', () => {
    expect(salePrice(commonItem('sword'))).toBe(75);
    expect(salePrice(commonItem('cap'))).toBe(12);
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
          .filter((affixId) => affix(affixId).slots.includes(baseItem(baseId).slot))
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

  it('buys back no ware at its shelf price or more', () => {
    expect(WARES.filter((ware) => salePrice(commonItem(ware)) >= price(ware))).toEqual([]);
  });

  it('deals in nothing inherited from an object', () => {
    expect(['purse', 'moonstone', 'toString'].map(isWare)).toEqual([false, false, false]);
  });

  it('sells a ware the purse covers, however many of it the dreamer carries, into a bag with room', () => {
    expect(canBuy(purse(60), 'dagger')).toBe(true);
    expect(canBuy(purse(59), 'dagger')).toBe(false);
    expect(canBuy({ ...purse(100), equipped: { mainHand: commonInstance('dagger') }, bag: bagOf([commonInstance('dagger')]) }, 'dagger')).toBe(true);
    expect(canBuy(purse(1000), 'moonstone')).toBe(false);
    const full = bagOf(Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, () => commonInstance('cap')));
    expect(canBuy({ ...purse(100), bag: full }, 'dagger')).toBe(false);
    expect(canBuy({ ...purse(100), bag: full.slice(1) }, 'dagger')).toBe(true);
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

  it('holds the newest sale first, and no more than the cap', () => {
    const sales = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems + 1 }, () => commonInstance('cap'));
    const held = sales.reduce<ItemInstance[]>(soldToShopAfterSale, []);
    expect(held).toEqual(sales.slice(1).reverse());
  });
});
