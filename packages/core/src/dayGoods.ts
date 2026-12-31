import type { Role, Spec } from '@somnio/protocol';
import { rollItem } from './affixes.ts';
import { equipItem } from './domain/inventory.ts';
import type { Inventory } from './domain/inventory.ts';
import { hashString, seededSequence, seededShuffle } from './hash.ts';
import { baseItem, commonItem } from './items.ts';
import type { BaseItemId, ItemInstance, NeutralItem, NeutralRarity, SlotKind, Tier } from './items.ts';
import { tierBand } from './levels.ts';
import { droppableBases, usableBy } from './loot.ts';

/**
 * The goods of the day. Each trader shows a dreamer six goods a UTC day, chosen for them: of bases
 * their role and path can use, at a tier and a level they can wear, no two of one kind of slot.
 */

/** The rarities of the goods that are not common, in shelf order. */
const BETTER_GOODS = ['rare', 'rare', 'uncommon', 'uncommon'] as const satisfies readonly NeutralRarity[];

/** How many of the goods are common. */
const COMMON_GOODS = 2;

/** The tiers goods are made at: those the stat lines have ranges at. */
const GOODS_TIERS = [1, 2, 3] as const satisfies readonly Tier[];

/**
 * The goods the trader shows the dreamer on the day, the rare first and the common last. The common
 * ones are of bases that fill an empty slot of the dreamer's (`fillsEmptySlot`) while there are any.
 * They follow from the day, the trader, the dreamer, and what they wear alone.
 */
export function dayGoods(
  day: number,
  carrierId: string,
  { id, level, role, spec }: { id: string; level: number; role?: Role | undefined; spec?: Spec | undefined },
  equipped: Inventory['equipped'],
): NeutralItem[] {
  const random = seededSequence(hashString(`${day}:${carrierId}:${id}:${level}`));
  const tier = GOODS_TIERS.findLast((made) => tierBand(made).first <= level)!;
  const usable = seededShuffle(
    droppableBases(tier).filter((baseId) => usableBy(baseId, role, spec)),
    random,
  );
  const taken = new Set<SlotKind | undefined>();
  const takeOfNewKinds = (bases: readonly BaseItemId[], count: number): BaseItemId[] => {
    const chosen: BaseItemId[] = [];
    for (const baseId of bases) {
      const { slot } = baseItem(baseId);
      if (chosen.length === count || taken.has(slot)) continue;
      taken.add(slot);
      chosen.push(baseId);
    }
    return chosen;
  };
  const common = takeOfNewKinds([...usable.filter((baseId) => fillsEmptySlot(baseId, equipped, role, spec)), ...usable], COMMON_GOODS);
  const better = takeOfNewKinds(usable, BETTER_GOODS.length);
  return [
    ...better.map((baseId, index) => rollItem(baseId, tier, BETTER_GOODS[index]!, level, random)),
    ...common.map((baseId) => rollItem(baseId, tier, 'common', level, random)),
  ];
}

/** Whether a common item of the base, put on as `equipItem` puts it on, leaves everything the dreamer of `role` on `spec` wore still worn. */
export function fillsEmptySlot(baseId: BaseItemId, equipped: Inventory['equipped'], role: Role | undefined, spec: Spec | undefined): boolean {
  const item: ItemInstance = { id: 'offered', ...commonItem(baseId) };
  const after = equipItem({ coins: 0, equipped, bag: [{ place: 0, item }] }, role, spec, item.requiredLevel, item.id);
  if (after === undefined) return false;
  const worn = Object.values(after.equipped);
  return Object.values(equipped).every((before) => worn.includes(before));
}
