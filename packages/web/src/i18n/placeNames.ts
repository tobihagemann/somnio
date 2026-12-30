import { BOUNTY_LABEL_KEY } from '@somnio/core';

export type Lookup = (key: string, ...args: string[]) => string;

/**
 * The name each committed sector goes by, in the lookup's locale. A sector this table does not know
 * yet, freshly authored, goes by its file name split into words.
 */
const PLACE_NAMES: Record<string, (lookup: Lookup) => string> = {
  AestasHeart: (lookup) => lookup("Aestas' Heart"),
  AutumnWood: (lookup) => lookup('Autumn Wood'),
  BeeFields: (lookup) => lookup('Bee Fields'),
  BlossomMeadow: (lookup) => lookup('Blossom Meadow'),
  BlossomWood: (lookup) => lookup('Blossom Wood'),
  Bridgewrights: (lookup) => lookup('Bridgewrights'),
  Caravanserai: (lookup) => lookup('Caravanserai'),
  CombDrying: (lookup) => lookup('Comb Drying Shed'),
  DateStore: (lookup) => lookup('Date Store'),
  Desert: (lookup) => lookup('Desert'),
  DrownedNave: (lookup) => lookup('Drowned Nave'),
  EarlySummer: (lookup) => lookup('Early Summer'),
  EdariaArena: (lookup) => lookup('Arena'),
  EdariaDomedHouse: (lookup) => lookup('Domed House'),
  EdariaFighterHall: (lookup) => lookup('Fighter Hall'),
  EdariaHealerHall: (lookup) => lookup('Healer Hall'),
  EdariaInn: (lookup) => lookup('Inn'),
  EdariaLibrary: (lookup) => lookup('Library'),
  EdariaMysticTower: (lookup) => lookup('Mystic Tower'),
  EdariaNarrowHouse: (lookup) => lookup('Narrow House'),
  EdariaPointedHouse: (lookup) => lookup('Pointed House'),
  EdariaRedHouse: (lookup) => lookup('Red House'),
  EdariaShop: (lookup) => lookup('Shop'),
  EdariaSquare: (lookup) => lookup('Edaria'),
  EdariaTurfHouse: (lookup) => lookup('Turf House'),
  GnawedHall: (lookup) => lookup('Gnawed Hall'),
  Graveyard: (lookup) => lookup('Graveyard'),
  GraveyardBurialChamber: (lookup) => lookup('Burial Chamber'),
  GraveyardCrypt: (lookup) => lookup('Crypt'),
  Hive: (lookup) => lookup('Hive'),
  HiveCombs: (lookup) => lookup('Hive Combs'),
  HoneyLoft: (lookup) => lookup('Honey Loft'),
  HornWatch: (lookup) => lookup('Horn Watch'),
  Jungle: (lookup) => lookup('Jungle'),
  LampLoft: (lookup) => lookup('Lamp Loft'),
  LionDen: (lookup) => lookup('Lion Den'),
  NetMenders: (lookup) => lookup('Net Menders'),
  NorthMeadow: (lookup) => lookup('North Meadow'),
  NorthWood: (lookup) => lookup('North Wood'),
  Oasis: (lookup) => lookup('Oasis'),
  Orchards: (lookup) => lookup('Orchards'),
  OvergrownRuin: (lookup) => lookup('Overgrown Ruin'),
  PirateShore: (lookup) => lookup('Pirate Shore'),
  PomariasPress: (lookup) => lookup("Pomaria's Press"),
  PoppyMeadow: (lookup) => lookup('Poppy Meadow'),
  QueensCell: (lookup) => lookup("Queen's Cell"),
  ReedCradle: (lookup) => lookup('Reed Cradle'),
  RushWeavers: (lookup) => lookup('Rush Weavers'),
  Savanna: (lookup) => lookup('Savanna'),
  SmokeKitchen: (lookup) => lookup('Smoke Kitchen'),
  SunkenTemple: (lookup) => lookup('Sunken Temple'),
  SunmanesRest: (lookup) => lookup("Sunmane's Rest"),
  ThawRivers: (lookup) => lookup('Thaw Rivers'),
  ThreshingBarn: (lookup) => lookup('Threshing Barn'),
  TrollVillage: (lookup) => lookup('Troll Village'),
  TwoBridges: (lookup) => lookup('Two Bridges'),
  VersHeart: (lookup) => lookup("Ver's Heart"),
  Wastes: (lookup) => lookup('Wastes'),
  WaterHouse: (lookup) => lookup('Water House'),
  WestMeadow: (lookup) => lookup('West Meadow'),
  WheatFields: (lookup) => lookup('Wheat Fields'),
  WreckersHut: (lookup) => lookup("Wreckers' Hut"),
  WrecksHold: (lookup) => lookup("Wreck's Hold"),
};

export function placeNameIn(sector: string, lookup: Lookup): string {
  return Object.hasOwn(PLACE_NAMES, sector) ? PLACE_NAMES[sector]!(lookup) : sector.replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' ');
}

/** A bounty's title in the lookup's locale, naming the land it is set in. */
export function bountyTitleIn(land: string, lookup: Lookup): string {
  return lookup(BOUNTY_LABEL_KEY, placeNameIn(land, lookup));
}

/** The sectors the table names. */
export const NAMED_PLACES: readonly string[] = Object.keys(PLACE_NAMES);
