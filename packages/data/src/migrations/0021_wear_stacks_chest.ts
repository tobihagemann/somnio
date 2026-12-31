import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * How many items a stack holds at most, how many shelves a chest has at most, and how many places
 * all of them have, 24 to a shelf. Written here rather than read from core, so this migration keeps
 * doing what it did whatever they later become.
 */
const STACK_MAX = 20;
const SHELVES_MAX = 5;
const CHEST_PLACES = 120;

/**
 * An item carries its wear, in percent, and how many its stack holds, and can lie in the chest an
 * account's characters share, whose shelves the account counts. Every item saved before is whole, one
 * of its kind, and its character's, and every account has the first shelf. An item is a character's,
 * worn or in the bag, or an account's, at a place in the chest, one item to a place. Both are rows of
 * one table, so an item's id is in one place alone.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('accounts')
    .addColumn('chest_shelves', 'integer', (column) => column.notNull().defaultTo(1))
    .execute();
  await db.schema
    .alterTable('accounts')
    .addCheckConstraint('accounts_chest_shelves_check', sql`chest_shelves BETWEEN 1 AND ${sql.lit(SHELVES_MAX)}`)
    .execute();

  await db.schema
    .alterTable('items')
    .addColumn('wear', 'integer', (column) => column.notNull().defaultTo(0))
    .addColumn('count', 'integer', (column) => column.notNull().defaultTo(1))
    .addColumn('account_id', 'uuid', (column) => column.references('accounts.id').onDelete('cascade'))
    .addColumn('chest_place', 'int2')
    .alterColumn('character_id', (column) => column.dropNotNull())
    .execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint('items_wear_check', sql`wear BETWEEN 0 AND 100`)
    .execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint('items_count_check', sql`count BETWEEN 1 AND ${sql.lit(STACK_MAX)}`)
    .execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint('items_chest_place_check', sql`chest_place BETWEEN 0 AND ${sql.lit(CHEST_PLACES - 1)}`)
    .execute();
  await db.schema.alterTable('items').dropConstraint('items_worn_or_bagged_check').execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint(
      'items_owner_place_check',
      sql`(account_id IS NULL AND character_id IS NOT NULL AND chest_place IS NULL AND (equipped_slot IS NULL) <> (bag_place IS NULL))
        OR (account_id IS NOT NULL AND character_id IS NULL AND chest_place IS NOT NULL AND equipped_slot IS NULL AND bag_place IS NULL)`,
    )
    .execute();
  // Leads with `account_id`, which serves loading a chest and the cascade.
  await db.schema.alterTable('items').addUniqueConstraint('items_account_id_chest_place_key', ['account_id', 'chest_place']).execute();
}

/**
 * Drops every chest with what lies in it, and the wear. Every firework goes as well, since the build
 * before knows no such item and could not load the character who carries one.
 */
export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`DELETE FROM items WHERE account_id IS NOT NULL OR base_id = 'fireworks'`.execute(db);
  await db.schema.alterTable('items').dropConstraint('items_owner_place_check').execute();
  await db.schema
    .alterTable('items')
    .dropColumn('chest_place')
    .dropColumn('account_id')
    .dropColumn('count')
    .dropColumn('wear')
    .alterColumn('character_id', (column) => column.setNotNull())
    .execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint('items_worn_or_bagged_check', sql`(equipped_slot IS NULL) <> (bag_place IS NULL)`)
    .execute();
  await db.schema.alterTable('accounts').dropColumn('chest_shelves').execute();
}
