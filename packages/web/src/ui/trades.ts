import { fits } from '@somnio/core';
import type { Inventory, Item } from '@somnio/core';
import { t, wholeNumber } from '@/i18n';
import { element, picture, smallButton } from './dom';

/** A button of its price, a coin and a number, after `label` where it has one, under its accessible `name`, since rows share a price. */
export function priceButton(coins: number, name: string, onTrade: () => void, disabled: boolean, label = ''): HTMLButtonElement {
  const trade = smallButton(label, onTrade);
  trade.classList.add('ware-price');
  trade.append(picture('/assets/UI/Kit/coin.png'), element('span', { text: wholeNumber(coins) }));
  trade.setAttribute('aria-label', name);
  trade.disabled = disabled;
  return trade;
}

/** What the purse lacks of the price, as one line, or `undefined` where it covers it. */
export function coinsMissing(coins: number, purse: number): string | undefined {
  return coins > purse ? t('You need %@c more.', wholeNumber(coins - purse)) : undefined;
}

/** Why an item cannot be had for `coins`: the coins the purse lacks, else a bag it does not fit into. */
export function tradeRefusal(item: Item, coins: number, inventory: Inventory): string | undefined {
  return coinsMissing(coins, inventory.coins) ?? (fits(inventory, item) ? undefined : t('Your bag is full.'));
}
