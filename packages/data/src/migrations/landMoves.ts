import { sql } from 'kysely';
import type { Kysely, RawBuilder } from 'kysely';

/** An outdoor sector as a layout laid it: its name and its rect in the outdoor space, in meters. */
export interface LaidSector {
  name: string;
  x: number;
  z: number;
  width: number;
  depth: number;
}

/**
 * How far past its rect a sector still holds a point, as the world's `sectorAt` reads it, the
 * outdoor space's id, and the room a character is sent to. Written here rather than read from the world, so a
 * migration that moves a land keeps doing what it did whatever the world later becomes.
 */
const EDGE_TOLERANCE = 0.001;
const OUTDOORS = 'outdoors';
const STARTER = 'EdariaLibrary';

/**
 * Sends every character whose saved place in the outdoor space the old layout gave to one of the
 * `moved` lands to the starter sector's origin, which the join heals to its spawn, since a save
 * holds only its space and position and would otherwise wake in whatever land now covers the spot.
 * `layout` lists the old outdoor sectors in the order the server loaded them, by file name, because
 * a point within the tolerance of an edge two of them share belongs to the first.
 */
export async function sendHomeFromMovedLands(db: Kysely<unknown>, layout: readonly LaidSector[], moved: readonly string[]): Promise<void> {
  for (const name of moved) {
    if (!layout.some((sector) => sector.name === name)) throw new Error(`the old layout has no land named ${name}`);
  }
  const holds = (sector: LaidSector): RawBuilder<unknown> => sql`(
    position_x BETWEEN ${sector.x - EDGE_TOLERANCE} AND ${sector.x + sector.width + EDGE_TOLERANCE}
    AND position_z BETWEEN ${sector.z - EDGE_TOLERANCE} AND ${sector.z + sector.depth + EDGE_TOLERANCE}
  )`;
  const claimed = layout.flatMap((sector, index) => {
    if (!moved.includes(sector.name)) return [];
    const earlier = layout.slice(0, index).map(holds);
    return [earlier.length === 0 ? holds(sector) : sql`(${holds(sector)} AND NOT (${sql.join(earlier, sql` OR `)}))`];
  });
  await sql`
    UPDATE characters SET space = ${STARTER}, position_x = 0, position_z = 0
    WHERE space = ${OUTDOORS} AND (${sql.join(claimed, sql` OR `)})
  `.execute(db);
}
