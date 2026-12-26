import type { SectorView } from '@somnio/protocol';
import type { Point } from './geometry.ts';
import type { Tier } from './items.ts';
import { sectorOrigin } from './sector.ts';

/**
 * The lands of the year. Each compass direction out of Edaria is a season, and each season is one
 * tier, the tier of what its nightmares drop. Between two neighboring seasons lies a turn,
 * which takes the lower tier of the two, and behind Edaria's sealed door lies the Sleeper's dungeon,
 * the hardest place of all.
 */

/** The seasons, in the year's order: east, south, west, and north of Edaria. */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Where a land belongs: a season, the turn between two neighboring seasons, or the Sleeper's dungeon. */
export type LandSeason = Season | { turn: readonly [Season, Season] } | 'sleeper';

export interface Land {
  season: LandSeason;
  /**
   * The NPC who tells the land's tale and gives and takes its bounties, by its carrier id. An
   * interior's stands in the first outdoor land its doors lead to, and a dungeon room's inside the
   * dungeon.
   */
  keeper: string;
  /**
   * The level of a quest given or turned in here that asks for no nightmare, that of the land's own
   * nightmares, for a land so far out that they stand well above its season's first level. Without
   * it, such a quest stands at its season's.
   */
  questLevel?: number;
}

/** The lands built for the year, by sector name. A sector outside it is no land of a season yet. */
export const LAND_TABLE = {
  BlossomMeadow: { season: 'spring', keeper: 'npc:BlossomMeadow/verna' },
  BeeFields: { season: 'spring', keeper: 'npc:BeeFields/mellita' },
  BlossomWood: { season: 'spring', keeper: 'npc:BlossomWood/lupinus' },
  Hive: { season: 'spring', keeper: 'npc:Hive/lentus' },
  HiveCombs: { season: 'spring', keeper: 'npc:Hive/lentus' },
  QueensCell: { season: 'spring', keeper: 'npc:Hive/lentus' },
  Orchards: { season: 'spring', keeper: 'npc:Orchards/pomaria' },
  ThawRivers: { season: 'spring', keeper: 'npc:ThawRivers/rivus' },
  TrollVillage: { season: 'spring', keeper: 'npc:TrollVillage/lucilla' },
  OvergrownRuin: { season: 'spring', keeper: 'npc:OvergrownRuin/vetus' },
  Jungle: { season: 'spring', keeper: 'npc:Jungle/semita' },
  VersHeart: { season: 'spring', keeper: 'npc:VersHeart/custos' },
  EarlySummer: { season: { turn: ['spring', 'summer'] }, keeper: 'npc:EarlySummer/faenia' },
  PoppyMeadow: { season: 'summer', keeper: 'npc:PoppyMeadow/flammea' },
  WheatFields: { season: 'summer', keeper: 'npc:WheatFields/messor' },
  Savanna: { season: 'summer', keeper: 'npc:Savanna/venator' },
  LionDen: { season: 'summer', keeper: 'npc:LionDen/domitor' },
  GnawedHall: { season: 'summer', keeper: 'npc:LionDen/domitor' },
  SunmanesRest: { season: 'summer', keeper: 'npc:LionDen/domitor' },
  Desert: { season: 'summer', keeper: 'npc:Desert/harena', questLevel: 10 },
  Oasis: { season: 'summer', keeper: 'npc:Oasis/fontana', questLevel: 10 },
  Wastes: { season: 'summer', keeper: 'npc:Wastes/salinus', questLevel: 11 },
  SunkenTemple: { season: 'summer', keeper: 'npc:SunkenTemple/candela', questLevel: 11 },
  DrownedNave: { season: 'summer', keeper: 'npc:SunkenTemple/candela' },
  PirateShore: { season: 'summer', keeper: 'npc:PirateShore/nauta', questLevel: 12 },
  WrecksHold: { season: 'summer', keeper: 'npc:PirateShore/nauta' },
  WreckersHut: { season: 'summer', keeper: 'npc:PirateShore/nauta' },
  AestasHeart: { season: 'summer', keeper: 'npc:AestasHeart/litora', questLevel: 12 },
} as const satisfies Record<string, Land>;

/** The grid cells a season or a turn holds, each one outdoor land. */
export interface SeasonCells {
  season: Exclude<LandSeason, 'sleeper'>;
  cells: readonly Point[];
}

export const SEASON_CELLS: readonly SeasonCells[] = [
  {
    season: 'spring',
    cells: [
      { x: 1, z: 0 },
      { x: 2, z: -1 },
      { x: 2, z: 0 },
      { x: 2, z: 1 },
      { x: 3, z: -1 },
      { x: 3, z: 0 },
      { x: 4, z: -1 },
      { x: 4, z: 0 },
      { x: 5, z: -1 },
      { x: 5, z: 0 },
    ],
  },
  { season: { turn: ['spring', 'summer'] }, cells: [{ x: 1, z: 1 }] },
  {
    season: 'summer',
    cells: [
      { x: 0, z: 1 },
      { x: -1, z: 2 },
      { x: 0, z: 2 },
      { x: 1, z: 2 },
      { x: 0, z: 3 },
      { x: 1, z: 3 },
      { x: 0, z: 4 },
      { x: 1, z: 4 },
      { x: 0, z: 5 },
      { x: 1, z: 5 },
    ],
  },
];

/** The side of a cell of the grid the outdoor lands lie on, with Edaria's square at cell (0, 0). */
export const LAND_CELL_METERS = 40.96;

const TIERS_BY_SEASON = { spring: 1, summer: 2, autumn: 3, winter: 4, sleeper: 5 } as const satisfies Record<Season | 'sleeper', Tier>;

/** The tier of what a land's nightmares drop: its season's, or the lower of a turn's two. */
export function seasonTier(season: LandSeason): Tier {
  if (typeof season === 'string') return TIERS_BY_SEASON[season];
  return Math.min(...season.turn.map((each) => TIERS_BY_SEASON[each])) as Tier;
}

/** The grid cell an outdoor sector lies in: the one holding its center. */
export function landCell(sector: SectorView): Point {
  const origin = sectorOrigin(sector);
  return {
    x: Math.floor((origin.x + sector.size.width / 2) / LAND_CELL_METERS),
    z: Math.floor((origin.z + sector.size.depth / 2) / LAND_CELL_METERS),
  };
}

/** How many cells out from Edaria's square an outdoor sector lies, diagonals counting as one. */
export function ringOf(sector: SectorView): number {
  const cell = landCell(sector);
  return Math.max(Math.abs(cell.x), Math.abs(cell.z));
}

/** The land the sector is, or `undefined` for a sector outside `LAND_TABLE`. */
export function landOf(sector: string): Land | undefined {
  const lands: Partial<Record<string, Land>> = LAND_TABLE;
  return lands[sector];
}

/** The keeper of the land the sector is, or `undefined` for a sector outside `LAND_TABLE`. */
export function keeperOf(sector: string): string | undefined {
  return landOf(sector)?.keeper;
}
