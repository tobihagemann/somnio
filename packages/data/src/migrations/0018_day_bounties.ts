import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * A dreamer's bounties of the day. Each character's are saved as they were chosen, one row a bounty by its
 * place among them, so a restart or a deploy changes none of them. A character without any, as every one from
 * before this migration, is given the day's as they join. The bounties they hold and turned in that day count
 * among them.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('character_bounties')
    .addColumn('character_id', 'uuid', (column) => column.notNull().references('characters.id').onDelete('cascade'))
    .addColumn('place', 'integer', (column) => column.notNull())
    .addColumn('definition', 'jsonb', (column) => column.notNull())
    .addPrimaryKeyConstraint('character_bounties_pkey', ['character_id', 'place'])
    .addCheckConstraint('character_bounties_place_check', sql`place >= 0`)
    .execute();
}

/** Drops the bounties chosen. Those held and turned in stay in the quest log. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('character_bounties').execute();
}
