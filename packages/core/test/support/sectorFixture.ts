import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSectorFile } from '../../src/sectorFile.ts';
import type { Sector } from '../../src/sector.ts';

/**
 * The committed `.somnio-sector` fixtures, resolved from this file so no test depends on the cwd.
 */
export const SECTOR_FIXTURES_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '../../fixtures/sectors');

export const SECTOR_FIXTURE_NAMES = [
  'AutumnWood',
  'BeeFields',
  'BlossomMeadow',
  'BlossomWood',
  'Bridgewrights',
  'CombDrying',
  'EdariaArena',
  'EdariaFighterHall',
  'EdariaHealerHall',
  'EdariaInn',
  'EdariaLibrary',
  'EdariaMysticTower',
  'EdariaShop',
  'EdariaSquare',
  'Graveyard',
  'GraveyardBurialChamber',
  'GraveyardCrypt',
  'Hive',
  'HiveCombs',
  'HoneyLoft',
  'HornWatch',
  'Jungle',
  'NetMenders',
  'NorthMeadow',
  'NorthWood',
  'Orchards',
  'OvergrownRuin',
  'PomariasPress',
  'QueensCell',
  'ReedCradle',
  'RushWeavers',
  'SmokeKitchen',
  'SouthMeadow',
  'ThawRivers',
  'TrollVillage',
  'TwoBridges',
  'VersHeart',
  'WestMeadow',
] as const;
export type SectorFixtureName = (typeof SECTOR_FIXTURE_NAMES)[number];

/** Reads a committed `.somnio-sector` fixture, decoded as UTF-8. */
export function readSectorFixture(name: SectorFixtureName): string {
  return readFileSync(resolve(SECTOR_FIXTURES_DIRECTORY, `${name}.somnio-sector`), 'utf8');
}

export function loadSectorFixtures(): Sector[] {
  return SECTOR_FIXTURE_NAMES.map((name) => readSectorFile(readSectorFixture(name), name));
}
