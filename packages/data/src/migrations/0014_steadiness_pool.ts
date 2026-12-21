import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/**
 * Steadiness becomes a larger Balance pool, since gear no longer speeds Balance's recovery. Each
 * line an item rolled of it (`balance-recovery`, a share of Balance Recovery) becomes a `steadiness`
 * line of Balance at the same coin worth: three coins a point became five, so each value is three
 * fifths of what it was, rounded. Every other line keeps its place, and so does the
 * converted one. The old id, the new one, and the share are written here rather than read from the
 * affixes, so this migration keeps doing what it did whatever they later become.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await convert(db, 'balance-recovery', 'steadiness', 0.6);
}

/** Turns each Steadiness line back into one of Balance Recovery, its value as near to the old one as the rounding left it. */
export async function down(db: Kysely<unknown>): Promise<void> {
  await convert(db, 'steadiness', 'balance-recovery', 5 / 3);
}

async function convert(db: Kysely<unknown>, from: string, to: string, share: number): Promise<void> {
  await sql`
    UPDATE items SET affixes = (
      SELECT jsonb_agg(
        CASE WHEN line ->> 'affixId' = ${from}
          THEN jsonb_build_object('affixId', ${to}::text, 'value', round((line ->> 'value')::numeric * ${share}::numeric)::integer)
          ELSE line
        END
        ORDER BY place
      )
      FROM jsonb_array_elements(affixes) WITH ORDINALITY AS lines (line, place)
    )
    WHERE affixes @> jsonb_build_array(jsonb_build_object('affixId', ${from}::text))
  `.execute(db);
}
