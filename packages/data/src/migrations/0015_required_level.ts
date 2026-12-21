import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * The first level of each tier's band, which every item already carried requires: tier 1 spring's,
 * 2 summer's, 3 autumn's, 4 winter's, and 5 the Sleeper's dungeon's. The levels are written here
 * rather than read from core, so this migration keeps doing what it did whatever the bands later
 * become.
 */
const TIER_FIRST_LEVELS: Readonly<Record<number, number>> = { 1: 1, 2: 7, 3: 13, 4: 19, 5: 25 };

/** The highest level a dreamer reaches, written here for the same reason. */
const LEVEL_CAP = 30;

/**
 * An item requires a level to be worn. Every item already carried requires its tier's first level
 * (`TIER_FIRST_LEVELS`), and nothing else about it changes.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('items').addColumn('required_level', 'integer').execute();
  for (const [tier, level] of Object.entries(TIER_FIRST_LEVELS)) {
    await sql`UPDATE items SET required_level = ${level} WHERE tier = ${Number(tier)}`.execute(db);
  }
  await db.schema
    .alterTable('items')
    .alterColumn('required_level', (column) => column.setNotNull())
    .execute();
  await db.schema
    .alterTable('items')
    .addCheckConstraint('items_required_level_check', sql`required_level BETWEEN 1 AND ${sql.lit(LEVEL_CAP)}`)
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('items').dropColumn('required_level').execute();
}
