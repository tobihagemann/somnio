import { commonInstance } from '@somnio/core';
import type { Inventory } from '@somnio/core';

/** A new character's kit, and an empty purse. The cudgel starts in the main hand, so they swing it from their first step. */
export function starterInventory(): Inventory {
  return { coins: 0, equipped: { mainHand: commonInstance('cudgel') }, bag: [] };
}
