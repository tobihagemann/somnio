import type { Kysely } from 'kysely';
import { sendHomeFromMovedLands } from './landMoves.ts';
import type { LaidSector } from './landMoves.ts';

/**
 * The outdoor lands before the Autumn Wood moved north of the Graveyard and Blossom Meadow took its
 * place east of Edaria, in the order the server loaded them.
 */
const LAYOUT: readonly LaidSector[] = [
  { name: 'AutumnWood', x: 40.96, z: 0, width: 40.96, depth: 40.96 },
  { name: 'EdariaSquare', x: 0, z: 0, width: 40.96, depth: 40.96 },
  { name: 'Graveyard', x: -71.68, z: 0, width: 40.96, depth: 40.96 },
  { name: 'NorthMeadow', x: 5.12, z: -30.72, width: 30.72, depth: 30.72 },
  { name: 'NorthWood', x: 5.12, z: -61.44, width: 30.72, depth: 30.72 },
  { name: 'SouthMeadow', x: 5.12, z: 40.96, width: 30.72, depth: 30.72 },
  { name: 'WestMeadow', x: -30.72, z: 5.12, width: 30.72, depth: 30.72 },
];

/** Every character saved in the Autumn Wood's old place wakes in the Library rather than in Blossom Meadow. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sendHomeFromMovedLands(db, LAYOUT, ['AutumnWood']);
}

/** Leaves the characters in the Library: where they stood is not kept. */
export function down(): Promise<void> {
  return Promise.resolve();
}
