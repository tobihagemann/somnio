import type { Kysely } from 'kysely';

/**
 * Things handled. A quest held may name the things of the land its dreamer handled for it, as a list of thing
 * ids. A row without one, as every row from before this migration, has handled none.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('character_quests').addColumn('handled', 'jsonb').execute();
}

/** Drops the things handled. What they counted toward their quests stays. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('character_quests').dropColumn('handled').execute();
}
