import type { Spec } from '@somnio/protocol';
import type { BaggedItem, Inventory } from '../../src/domain/inventory.ts';
import { equipSlot } from '../../src/items.ts';
import type { BaseItemId, Hands, Item, ItemInstance, NeutralItem } from '../../src/items.ts';

/** A common tier-1 item of the base, requiring the first level. */
export function common(baseId: BaseItemId): NeutralItem {
  return { baseId, tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 };
}

/** The hands holding what is given, each left empty for `undefined`. */
export function holding(mainHand: Item | undefined, offHand: Item | undefined): Hands {
  return { ...(mainHand === undefined ? {} : { mainHand }), ...(offHand === undefined ? {} : { offHand }) };
}

/** A bag of the items, at the places from 0 in the order given. */
export function bagOf(items: readonly ItemInstance[]): BaggedItem[] {
  return items.map((item, place) => ({ place, item }));
}

/** An inventory of the coins, each item of `worn` in the slot equipping it takes for a dreamer on `spec`, and `bag` at the places from 0 in the order given. */
export function carrying({
  coins = 0,
  worn = [],
  bag = [],
  spec,
}: { coins?: number; worn?: readonly ItemInstance[]; bag?: readonly ItemInstance[]; spec?: Spec } = {}): Inventory {
  const equipped = worn.reduce<Inventory['equipped']>((sofar, item) => ({ ...sofar, [equipSlot(sofar, item.baseId, spec)!]: item }), {});
  return { coins, equipped, bag: bagOf(bag) };
}
