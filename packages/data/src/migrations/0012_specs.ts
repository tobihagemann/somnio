import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * Each ability a talent taught, in the order the belt held them, written here rather than read from
 * core, so this migration keeps doing what it did whatever the abilities later become. Each is
 * taught by the talent of its own id.
 */
const BELT_ORDER: readonly string[] = [
  'cleave',
  'challenge',
  'brace',
  'lunge',
  'rally',
  'deep-mend',
  'renewal',
  'radiance',
  'calm',
  'ward',
  'weaken',
  'bind',
  'dream-bolt',
  'veil',
];

/** The places of a bar, one for each of slots 2 to 6. */
const BAR_PLACES = 5;

/**
 * Paths and bars. Every character gets the path column, empty, and their own bar, five places
 * holding the abilities they know in the order the belt held them, then empty places. Nobody's
 * talents move, since each role's abilities stay in its role's tree.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('characters').addColumn('spec', 'text').execute();
  await db.schema
    .createTable('character_bars')
    .addColumn('character_id', 'uuid', (column) => column.notNull().references('characters.id').onDelete('cascade'))
    .addColumn('bar_key', 'text', (column) => column.notNull())
    .addColumn('place', 'integer', (column) => column.notNull())
    .addColumn('ability_id', 'text')
    .addPrimaryKeyConstraint('character_bars_pkey', ['character_id', 'bar_key', 'place'])
    .addCheckConstraint('character_bars_place_check', sql`place >= 0 AND place < ${sql.lit(BAR_PLACES)}`)
    .execute();

  const characters = await sql<{ id: string }>`SELECT id FROM characters`.execute(db);
  const known = await sql<{ character_id: string; talent_id: string }>`SELECT character_id, talent_id FROM character_talents`.execute(db);
  for (const { id } of characters.rows) {
    const held = new Set(known.rows.filter((row) => row.character_id === id).map((row) => row.talent_id));
    const abilities = BELT_ORDER.filter((abilityId) => held.has(abilityId));
    for (let place = 0; place < BAR_PLACES; place += 1) {
      await sql`INSERT INTO character_bars (character_id, bar_key, place, ability_id) VALUES (${id}, 'own', ${place}, ${abilities[place] ?? null})`.execute(db);
    }
  }
}

/** Drops the bars and the path column. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('character_bars').execute();
  await db.schema.alterTable('characters').dropColumn('spec').execute();
}
