import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/** Drops the saved world clock: the server reads world time off the wall clock instead. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('world_clock').execute();
}

/** Puts the table back empty, as the first schema made it. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('world_clock')
    .addColumn('id', 'boolean', (column) => column.primaryKey().defaultTo(true))
    .addColumn('world_seconds', 'double precision', (column) => column.notNull())
    .addCheckConstraint('world_clock_single_row', sql`id = TRUE`)
    .execute();
}
