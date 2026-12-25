import { EQUIP_SLOTS } from '@somnio/protocol';
import type { ItemPiece } from '@somnio/protocol';
import { designOf } from '@somnio/core';
import type { Inventory } from '@somnio/core';

/** The base, tier, and line of everything the dreamer wears and holds, in slot order, which everyone who sees them is shown. */
export function outfitOf({ equipped }: Pick<Inventory, 'equipped'>): ItemPiece[] {
  return EQUIP_SLOTS.flatMap((slot) => {
    const item = equipped[slot];
    return item === undefined ? [] : [{ slot, ...designOf(item) }];
  });
}
