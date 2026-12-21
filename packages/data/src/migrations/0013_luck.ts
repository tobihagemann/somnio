import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * Luck. Each character's misses toward their next rare and their next set piece from each boss are
 * saved, one row a count, keyed `rare` or `set:` and the boss's kind, with the count at least 0. A
 * character with no row for a count has missed none, so nobody needs a row now.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('character_luck')
    .addColumn('character_id', 'uuid', (column) => column.notNull().references('characters.id').onDelete('cascade'))
    .addColumn('key', 'text', (column) => column.notNull())
    .addColumn('misses', 'integer', (column) => column.notNull())
    .addPrimaryKeyConstraint('character_luck_pkey', ['character_id', 'key'])
    .addCheckConstraint('character_luck_misses_check', sql`misses >= 0`)
    .execute();
}

/** Drops the luck. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('character_luck').execute();
}
