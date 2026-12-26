import type { Kysely } from 'kysely';
import { sendHomeFromMovedLands } from './landMoves.ts';
import type { LaidSector } from './landMoves.ts';

/**
 * The outdoor lands before the Poppy Meadow took the South Meadow's place south of Edaria, in the
 * order the server loaded them.
 */
const LAYOUT: readonly LaidSector[] = [
  { name: 'AutumnWood', x: -81.92, z: -40.96, width: 40.96, depth: 40.96 },
  { name: 'BeeFields', x: 81.92, z: 0, width: 40.96, depth: 40.96 },
  { name: 'BlossomMeadow', x: 40.96, z: 0, width: 40.96, depth: 40.96 },
  { name: 'BlossomWood', x: 81.92, z: 40.96, width: 40.96, depth: 40.96 },
  { name: 'EdariaSquare', x: 0, z: 0, width: 40.96, depth: 40.96 },
  { name: 'Graveyard', x: -71.68, z: 0, width: 40.96, depth: 40.96 },
  { name: 'Hive', x: 81.92, z: -40.96, width: 40.96, depth: 40.96 },
  { name: 'Jungle', x: 204.8, z: 0, width: 40.96, depth: 40.96 },
  { name: 'NorthMeadow', x: 5.12, z: -30.72, width: 30.72, depth: 30.72 },
  { name: 'NorthWood', x: 5.12, z: -61.44, width: 30.72, depth: 30.72 },
  { name: 'Orchards', x: 122.88, z: 0, width: 40.96, depth: 40.96 },
  { name: 'OvergrownRuin', x: 163.84, z: 0, width: 40.96, depth: 40.96 },
  { name: 'SouthMeadow', x: 5.12, z: 40.96, width: 30.72, depth: 30.72 },
  { name: 'ThawRivers', x: 122.88, z: -40.96, width: 40.96, depth: 40.96 },
  { name: 'TrollVillage', x: 163.84, z: -40.96, width: 40.96, depth: 40.96 },
  { name: 'VersHeart', x: 204.8, z: -40.96, width: 40.96, depth: 40.96 },
  { name: 'WestMeadow', x: -30.72, z: 5.12, width: 30.72, depth: 30.72 },
];

/** Every character saved in the South Meadow wakes in the Library rather than among the Poppy Meadow's nightmares. */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sendHomeFromMovedLands(db, LAYOUT, ['SouthMeadow']);
}

/** Leaves the characters in the Library: where they stood is not kept. */
export function down(): Promise<void> {
  return Promise.resolve();
}
