import type { Kysely, NotNull } from 'kysely';
import { isAffixId, isBagPlace, isBaseItemId, isEquipSlot, isLevel, isRarity, isRole, isTier, itemOf, slotsFor } from '@somnio/core';
import type { BaggedItem, EquipSlot, Inventory, ItemInstance, RolledAffix } from '@somnio/core';
import type { SomnioDatabase } from '../db.ts';
import type { Database } from '../schema.ts';
import { RepositoryDecodingError } from './errors.ts';

/** A character's items are written only with the character: at creation and through `persistCheckpoint`. */
export interface ItemRepository {
  /** The character's coins and items, the bag in place order. */
  load(characterId: string): Promise<Inventory>;
  /** What each of the characters wears and holds, by character id. One with nothing on is left out. */
  loadWorn(characterIds: readonly string[]): Promise<Map<string, Inventory['equipped']>>;
}

const ITEM_COLUMNS = ['id', 'base_id', 'tier', 'rarity', 'line', 'affixes', 'required_level'] as const;

export class PostgresItemRepository implements ItemRepository {
  private readonly db: SomnioDatabase;

  constructor(db: SomnioDatabase) {
    this.db = db;
  }

  async load(characterId: string): Promise<Inventory> {
    const { coins } = await this.db.selectFrom('characters').select('coins').where('id', '=', characterId).executeTakeFirstOrThrow();
    const rows = await this.db
      .selectFrom('items')
      .select([...ITEM_COLUMNS, 'equipped_slot', 'bag_place'])
      .where('character_id', '=', characterId)
      .orderBy('id')
      .execute();
    const equipped: Inventory['equipped'] = {};
    const bag: BaggedItem[] = [];
    for (const row of rows) {
      const item = decodeItem(row);
      if (row.equipped_slot === null) bag.push({ place: decodeBagPlace(row.bag_place, bag), item });
      else equipped[decodeEquippedSlot(row.equipped_slot, item)] = item;
    }
    return { coins, equipped, bag: bag.sort((a, b) => a.place - b.place) };
  }

  async loadWorn(characterIds: readonly string[]): Promise<Map<string, Inventory['equipped']>> {
    const worn = new Map<string, Inventory['equipped']>();
    // Kysely writes an empty list as `in ()`, which Postgres refuses.
    if (characterIds.length === 0) return worn;
    const rows = await this.db
      .selectFrom('items')
      .select([...ITEM_COLUMNS, 'character_id', 'equipped_slot'])
      .where('character_id', 'in', characterIds)
      .where('equipped_slot', 'is not', null)
      .$narrowType<{ equipped_slot: NotNull }>()
      .execute();
    for (const row of rows) {
      const item = decodeItem(row);
      const equipped = worn.get(row.character_id) ?? {};
      equipped[decodeEquippedSlot(row.equipped_slot, item)] = item;
      worn.set(row.character_id, equipped);
    }
    return worn;
  }
}

type ItemRecord = {
  id: string;
  base_id: string;
  tier: number;
  rarity: string;
  line: string | null;
  affixes: unknown;
  required_level: number;
};

/** An item is stored as `itemOf` makes it, with a line exactly when it is epic. An epic's lines are its design's, so the lines a row of one holds are passed over unread. */
function decodeItem(row: ItemRecord): ItemInstance {
  if (!isBaseItemId(row.base_id)) throw new RepositoryDecodingError('base_id', row.base_id);
  if (!isTier(row.tier)) throw new RepositoryDecodingError('tier', String(row.tier));
  if (!isRarity(row.rarity)) throw new RepositoryDecodingError('rarity', row.rarity);
  if (row.line !== null && !isRole(row.line)) throw new RepositoryDecodingError('line', row.line);
  if (!isLevel(row.required_level)) throw new RepositoryDecodingError('required_level', String(row.required_level));
  const item = itemOf({
    baseId: row.base_id,
    tier: row.tier,
    rarity: row.rarity,
    affixes: row.rarity === 'epic' ? [] : decodeAffixes(row.affixes),
    line: row.line ?? undefined,
    requiredLevel: row.required_level,
  });
  if (item === undefined) throw new RepositoryDecodingError('line', String(row.line));
  return { id: row.id, ...item };
}

function decodeAffixes(raw: unknown): RolledAffix[] {
  if (!Array.isArray(raw)) throw new RepositoryDecodingError('affixes', JSON.stringify(raw));
  return raw.map((entry: unknown) => {
    const { affixId, value } = (typeof entry === 'object' && entry !== null ? entry : {}) as { affixId?: unknown; value?: unknown };
    if (typeof affixId !== 'string' || !isAffixId(affixId) || !Number.isInteger(value)) throw new RepositoryDecodingError('affixes', JSON.stringify(raw));
    return { affixId, value: value as number };
  });
}

/** An item is worn only in a slot its base fits. */
function decodeEquippedSlot(raw: string, item: ItemInstance): EquipSlot {
  if (!isEquipSlot(raw) || !slotsFor(item.baseId).includes(raw)) throw new RepositoryDecodingError('equipped_slot', raw);
  return raw;
}

/** A bagged item lies at a place in the bag, one item to a place. */
function decodeBagPlace(raw: number | null, bag: readonly BaggedItem[]): number {
  if (raw === null || !isBagPlace(raw) || bag.some(({ place }) => place === raw)) throw new RepositoryDecodingError('bag_place', String(raw));
  return raw;
}

/** Writes each item of the inventory as a row of the character's: the worn in their slots, the bag's at their places. Its coins are the character row's. */
export async function insertItems(db: Kysely<Database>, characterId: string, inventory: Inventory): Promise<void> {
  const worn = (Object.entries(inventory.equipped) as [EquipSlot, ItemInstance][]).map(([slot, item]) => ({ item, equipped_slot: slot, bag_place: null }));
  const bagged = inventory.bag.map(({ place, item }) => ({ item, equipped_slot: null, bag_place: place }));
  const rows = [...worn, ...bagged].map(({ item: { id, baseId, tier, rarity, line, affixes, requiredLevel }, equipped_slot, bag_place }) => ({
    id,
    character_id: characterId,
    base_id: baseId,
    tier,
    rarity,
    line: line ?? null,
    affixes: JSON.stringify(affixes),
    required_level: requiredLevel,
    equipped_slot,
    bag_place,
  }));
  if (rows.length > 0) await db.insertInto('items').values(rows).execute();
}
