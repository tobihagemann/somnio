import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * The bosses' quests that asked for no trophy, written here rather than read from the quest table, so
 * this migration keeps doing what it did whatever they later become.
 */
const BOSS_QUESTS = sql.join(['the-queen-in-the-comb', 'soothing-ver', 'into-the-crypt']);

/**
 * A boss's quest asks for its trophy as well. A held one starts the trophy at what it counts toward
 * driving the boss off, so whoever did so before the trophy was asked for need not go again.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE character_quests SET progress = progress || progress
    WHERE quest_id IN (${BOSS_QUESTS}) AND state = 'active' AND jsonb_array_length(progress) = 1
  `.execute(db);
}

/** Cuts a held boss's quest back to its count toward driving the boss off. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE character_quests SET progress = jsonb_path_query_array(progress, '$[0 to 0]')
    WHERE quest_id IN (${BOSS_QUESTS}) AND state = 'active'
  `.execute(db);
}
