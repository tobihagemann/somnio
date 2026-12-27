import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * Explored ground. Each character's is saved whole, as a sector's name to the bits of its cells in base64.
 * Nobody's was kept before, so every character starts with none.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('characters')
    .addColumn('seen_ground', 'jsonb', (column) => column.notNull().defaultTo(sql`'{}'`))
    .execute();
}

/** Drops the ground explored. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('characters').dropColumn('seen_ground').execute();
}
