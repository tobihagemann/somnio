import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { affix, itemAffixes } from './affixes.ts';
import { fits } from './domain/inventory.ts';
import type { Inventory } from './domain/inventory.ts';
import { baseItem, countOf, staysWithDreamer, wearOf } from './items.ts';
import type { BaseItemId, Equipment, Item, ItemInstance } from './items.ts';

/**
 * The share of an item's value the shopkeeper pays for it, and the multiple of its base and lines an
 * epic is worth. The numbers are tuned in play, as `COMBAT`'s are.
 */
export const SHOP = { saleShare: 0.5, epicWorth: 1.5 } as const;

/** How many times its worth a trader's good that is not common costs. */
const DAY_GOOD_FACTOR = 8;

/** The coins the price of such a good is rounded to. */
const DAY_GOOD_ROUNDING = 5;

/** What a dreamer pays the master for each of their levels to take their talents back. */
const RESET_PRICE_A_LEVEL = 50;

/** What each shelf of the chest costs, counted from 0: the first is free. */
export const SHELF_PRICES = [0, 500, 2000, 5000, 10_000] as const;

/** What the market sells, each for its `goodPrice`. */
export const MARKET_WARES = ['fireworks'] as const satisfies readonly BaseItemId[];

export type MarketWare = (typeof MARKET_WARES)[number];

export function isMarketWare(baseId: string): baseId is MarketWare {
  return (MARKET_WARES as readonly string[]).includes(baseId);
}

/** What an item is worth, whatever its wear: its base's value and each of its lines (`itemAffixes`) by how high it is, the whole times `SHOP.epicWorth` for an epic, and a stack as many times over as it holds. */
export function itemValue(item: Item): number {
  const value = itemAffixes(item).reduce((sum, line) => sum + line.value * affix(line.affixId).worth, baseItem(item.baseId).value);
  return (item.rarity === 'epic' ? value * SHOP.epicWorth : value) * countOf(item);
}

/** What the shopkeeper pays for the item: his share of its value, rounded down. */
export function salePrice(item: Item): number {
  return Math.floor(itemValue(item) * SHOP.saleShare);
}

/** What a trader sells one of the day's goods for: a common one for its value, any other for `DAY_GOOD_FACTOR` times it, rounded to `DAY_GOOD_ROUNDING` coins. */
export function goodPrice(good: Item): number {
  const value = itemValue(good);
  return good.rarity === 'common' ? value : Math.round((value * DAY_GOOD_FACTOR) / DAY_GOOD_ROUNDING) * DAY_GOOD_ROUNDING;
}

/** What repairing the item costs: the share of its value it has lost, rounded up, so nothing for a whole one. */
export function repairPrice(item: Item): number {
  return Math.ceil((itemValue(item) * wearOf(item)) / 100);
}

/** What repairing everything the dreamer wears costs: each piece's `repairPrice`. */
export function repairAllPrice(equipped: Equipment): number {
  return Object.values(equipped).reduce((sum, item) => sum + repairPrice(item), 0);
}

/** What the master takes for giving a dreamer of the level their talents back. */
export function resetPrice(level: number): number {
  return RESET_PRICE_A_LEVEL * level;
}

/** The good of those a trader shows a dreamer that they can buy, by its id: one their purse covers, with room for it in their bag. */
export function buyable(inventory: Inventory, goods: readonly ItemInstance[], itemId: string): ItemInstance | undefined {
  const good = goods.find((shown) => shown.id === itemId);
  return good !== undefined && inventory.coins >= goodPrice(good) && fits(inventory, good) ? good : undefined;
}

/** Whether the shopkeeper buys an item of its kind: any but the Moonstone. */
export function sellable(item: Item): boolean {
  return !staysWithDreamer(item.baseId);
}

/** The item in a dreamer's bag the shopkeeper buys, by its id: anything there he buys. What they wear is not for sale. */
export function sellableItem(inventory: Inventory, itemId: string): ItemInstance | undefined {
  const item = inventory.bag.find((bagged) => bagged.item.id === itemId)?.item;
  return item !== undefined && sellable(item) ? item : undefined;
}

/** The item a dreamer sold the shopkeeper that they can buy back, by its id: one he still holds for them, for what he paid, with room for it in their bag (`fits`). */
export function buyBackable(inventory: Inventory, soldToShop: readonly ItemInstance[], itemId: string): ItemInstance | undefined {
  const item = soldToShop.find((sold) => sold.id === itemId);
  return item !== undefined && inventory.coins >= salePrice(item) && fits(inventory, item) ? item : undefined;
}

/** What the shopkeeper holds for a dreamer to buy back after a sale: the item just sold at the front, keeping the newest `maxBuyBackItems`. */
export function soldToShopAfterSale(soldToShop: readonly ItemInstance[], sold: ItemInstance): ItemInstance[] {
  return [sold, ...soldToShop].slice(0, SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems);
}
