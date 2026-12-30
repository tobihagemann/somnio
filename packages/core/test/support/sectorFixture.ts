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
  'AestasHeart',
  'AutumnWood',
  'BeeFields',
  'BlossomMeadow',
  'BlossomWood',
  'Bridgewrights',
  'Caravanserai',
  'CombDrying',
  'DateStore',
  'Desert',
  'DrownedNave',
  'EarlySummer',
  'EdariaArena',
  'EdariaDomedHouse',
  'EdariaFighterHall',
  'EdariaHealerHall',
  'EdariaInn',
  'EdariaLibrary',
  'EdariaMysticTower',
  'EdariaNarrowHouse',
  'EdariaPointedHouse',
  'EdariaRedHouse',
  'EdariaShop',
  'EdariaSquare',
  'EdariaTurfHouse',
  'GnawedHall',
  'Graveyard',
  'GraveyardBurialChamber',
  'GraveyardCrypt',
  'Hive',
  'HiveCombs',
  'HoneyLoft',
  'HornWatch',
  'Jungle',
  'LampLoft',
  'LionDen',
  'NetMenders',
  'NorthMeadow',
  'NorthWood',
  'Oasis',
  'Orchards',
  'OvergrownRuin',
  'PirateShore',
  'PomariasPress',
  'PoppyMeadow',
  'QueensCell',
  'ReedCradle',
  'RushWeavers',
  'Savanna',
  'SmokeKitchen',
  'SunkenTemple',
  'SunmanesRest',
  'ThawRivers',
  'ThreshingBarn',
  'TrollVillage',
  'TwoBridges',
  'VersHeart',
  'Wastes',
  'WaterHouse',
  'WestMeadow',
  'WheatFields',
  'WreckersHut',
  'WrecksHold',
] as const;
export type SectorFixtureName = (typeof SECTOR_FIXTURE_NAMES)[number];

/** Reads a committed `.somnio-sector` fixture, decoded as UTF-8. */
export function readSectorFixture(name: SectorFixtureName): string {
  return readFileSync(resolve(SECTOR_FIXTURES_DIRECTORY, `${name}.somnio-sector`), 'utf8');
}

export function loadSectorFixtures(): Sector[] {
  return SECTOR_FIXTURE_NAMES.map((name) => readSectorFile(readSectorFixture(name), name));
}
