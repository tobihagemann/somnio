import type { Kysely, NotNull } from 'kysely';
import {
  chestPlaceAt,
  chestPlaceNumber,
  countOf,
  isAffixId,
  isBagPlace,
  isBaseItemId,
  isEquipSlot,
  isLevel,
  isRarity,
  isRole,
  isTier,
  itemOf,
  slotsFor,
  wearOf,
} from '@somnio/core';
import type { BaggedItem, Chest, EquipSlot, Inventory, ItemInstance, RolledAffix } from '@somnio/core';
import type { SomnioDatabase } from '../db.ts';
import type { Database } from '../schema.ts';
import { RepositoryDecodingError } from './errors.ts';

/** A character's items, and those in their account's chest, are written only with the character: at creation and through `persistCheckpoint`. */
export interface ItemRepository {
  /** The character's coins and items, the bag in place order, without the chest (`loadChest`). */
  load(characterId: string): Promise<Inventory>;
  /** The chest the account's characters share. */
  loadChest(accountId: string): Promise<Chest>;
  /** What each of the characters wears and holds, by character id. One with nothing on is left out. */
  loadWorn(characterIds: readonly string[]): Promise<Map<string, Inventory['equipped']>>;
}

const ITEM_COLUMNS = ['id', 'base_id', 'tier', 'rarity', 'line', 'affixes', 'required_level', 'wear', 'count'] as const;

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

  async loadChest(accountId: string): Promise<Chest> {
    const { chest_shelves: shelves } = await this.db.selectFrom('accounts').select('chest_shelves').where('id', '=', accountId).executeTakeFirstOrThrow();
    const rows = await this.db
      .selectFrom('items')
      .select([...ITEM_COLUMNS, 'chest_place'])
      .where('account_id', '=', accountId)
      .$narrowType<{ chest_place: NotNull }>()
      .orderBy('chest_place')
      .execute();
    return { shelves, items: rows.map((row) => ({ ...decodeChestPlace(row.chest_place, shelves), item: decodeItem(row) })) };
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
      .$narrowType<{ character_id: NotNull; equipped_slot: NotNull }>()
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
  wear: number;
  count: number;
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
    wear: row.wear,
    count: row.count,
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

/** An item in the chest lies on a shelf the chest has. */
function decodeChestPlace(raw: number, shelves: number): { shelf: number; place: number } {
  const at = chestPlaceAt(raw);
  if (at.shelf >= shelves) throw new RepositoryDecodingError('chest_place', String(raw));
  return at;
}

/**
 * Replaces the character's item rows with the inventory's, and with a chest in it the account's as
 * well. Every old row goes before a new one is written, since an item may have moved between the bag
 * and the chest under its own id. Without a chest the account's rows stay as they are.
 */
export async function replaceItems(db: Kysely<Database>, accountId: string, characterId: string, inventory: Inventory): Promise<void> {
  await db.deleteFrom('items').where('character_id', '=', characterId).execute();
  if (inventory.chest !== undefined) await db.deleteFrom('items').where('account_id', '=', accountId).execute();
  await insertItems(db, accountId, characterId, inventory);
}

/**
 * Writes each item of the inventory as a row: the character's the worn in their slots and the bag's at
 * their places, the account's those in the chest, when the inventory has one. Its coins are the
 * character row's, and the chest's shelves the account row's.
 */
export async function insertItems(db: Kysely<Database>, accountId: string, characterId: string, inventory: Inventory): Promise<void> {
  const own = { character_id: characterId, account_id: null, equipped_slot: null, bag_place: null, chest_place: null };
  const worn = (Object.entries(inventory.equipped) as [EquipSlot, ItemInstance][]).map(([slot, item]) => ({
    ...itemColumns(item),
    ...own,
    equipped_slot: slot,
  }));
  const bagged = inventory.bag.map(({ place, item }) => ({ ...itemColumns(item), ...own, bag_place: place }));
  const chested = (inventory.chest?.items ?? []).map((lying) => ({
    ...itemColumns(lying.item),
    ...own,
    character_id: null,
    account_id: accountId,
    chest_place: chestPlaceNumber(lying),
  }));
  const rows = [...worn, ...bagged, ...chested];
  if (rows.length > 0) await db.insertInto('items').values(rows).execute();
}

function itemColumns(item: ItemInstance) {
  return {
    id: item.id,
    base_id: item.baseId,
    tier: item.tier,
    rarity: item.rarity,
    line: item.line ?? null,
    affixes: JSON.stringify(item.affixes),
    required_level: item.requiredLevel,
    wear: wearOf(item),
    count: countOf(item),
  };
}
