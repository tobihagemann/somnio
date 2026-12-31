import { inventoryMessage, setPieceItem } from '@somnio/core';
import type { BaseItemId, Chest, Inventory, InventoryChange, ItemInstance, NeutralInstance, SetTier, WardrobeBaseId } from '@somnio/core';
import type { Role, SomnioMessage } from '@somnio/protocol';

export { carrying } from '../../../core/test/support/items.ts';

/** A common tier-1 item of the base, requiring the first level, under an id named for it. */
export function item(baseId: BaseItemId, id = `${baseId}-1`): NeutralInstance {
  return { id, baseId, tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 };
}

/** A base for each armor and jewelry slot, in the order `carrying` wears them into those slots. */
const SET_BASES: readonly WardrobeBaseId[] = ['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet', 'bracelet'];

/** The first `count` pieces of the line's set at the tier, one for each armor and jewelry slot in turn, under ids named for them. */
export function setOf(count: number, line: Role, tier: SetTier = 3): ItemInstance[] {
  return SET_BASES.slice(0, count).map((baseId, index) => ({ id: `${baseId}-${line}-${index}`, ...setPieceItem(baseId, tier, line, 1) }));
}

/** A chest of so many shelves, with each item at its shelf and place, both counted from 0. */
export function chestWith(shelves: number, ...items: [shelf: number, place: number, item: ItemInstance][]): Chest {
  return { shelves, items: items.map(([shelf, place, held]) => ({ shelf, place, item: held })) };
}

/** The `inventory` frame the server sends for the inventory, with what changed hands to produce it and what the shopkeeper holds to buy back. */
export function inventoryFrame(inventory: Inventory, change?: InventoryChange, buyBack?: readonly ItemInstance[]): SomnioMessage {
  return { tag: 'inventory', payload: inventoryMessage(inventory, change, buyBack) };
}
