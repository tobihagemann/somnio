import type { SectorFixtureName } from './sectorFixture.ts';

/** The lands of today's world that no season has rebuilt yet, so they keep nightmares outside `LAND_TABLE`. */
export const LEGACY_LANDS = [
  'WestMeadow',
  'NorthMeadow',
  'SouthMeadow',
  'AutumnWood',
  'NorthWood',
  'Graveyard',
  'GraveyardCrypt',
  'GraveyardBurialChamber',
] as const satisfies readonly SectorFixtureName[];
