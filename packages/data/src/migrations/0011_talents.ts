import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * The talent each role's trial gives at rank 1, free, written here rather than read from core, so
 * this migration keeps doing what it did whatever the talents later become.
 */
const FIRST_TALENTS: Readonly<Record<string, string>> = { fighter: 'strike', healer: 'touch', mystic: 'ward' };

/**
 * Talents replace studying. Every character's ranks and study are dropped and every point their
 * levels give is left unspent: a character with a role holds only the role's first talent, at the
 * free rank its trial gives, and one with no role holds none.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('character_talents')
    .addColumn('character_id', 'uuid', (column) => column.notNull().references('characters.id').onDelete('cascade'))
    .addColumn('talent_id', 'text', (column) => column.notNull())
    .addColumn('rank', 'integer', (column) => column.notNull())
    .addPrimaryKeyConstraint('character_talents_pkey', ['character_id', 'talent_id'])
    .addCheckConstraint('character_talents_rank_check', sql`rank >= 1`)
    .execute();

  const characters = await sql<{ id: string; role: string }>`SELECT id, role FROM characters WHERE role IS NOT NULL`.execute(db);
  for (const { id, role } of characters.rows) {
    const talentId = FIRST_TALENTS[role];
    if (talentId !== undefined) await sql`INSERT INTO character_talents (character_id, talent_id, rank) VALUES (${id}, ${talentId}, 1)`.execute(db);
  }

  await db.schema.dropTable('character_ranks').execute();
  await db.schema.alterTable('characters').dropColumn('study').execute();
}

/** Puts the study column and the rank table back empty, as the first schema made them, and drops the talents. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('characters').addColumn('study', 'text').execute();
  await db.schema
    .createTable('character_ranks')
    .addColumn('character_id', 'uuid', (column) => column.notNull().references('characters.id').onDelete('cascade'))
    .addColumn('teaching_id', 'text', (column) => column.notNull())
    .addColumn('rank', 'integer', (column) => column.notNull())
    .addColumn('practice', 'double precision', (column) => column.notNull())
    .addPrimaryKeyConstraint('character_ranks_pkey', ['character_id', 'teaching_id'])
    .addCheckConstraint('character_ranks_rank_check', sql`rank >= 0`)
    .addCheckConstraint('character_ranks_practice_check', sql`practice >= 0`)
    .execute();
  await db.schema.dropTable('character_talents').execute();
}
