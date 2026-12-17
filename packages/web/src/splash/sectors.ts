import { npcEntityId, readSectorFile } from '@somnio/core';
import type { Sector } from '@somnio/core';
import autumnWood from '@somnio/core/fixtures/sectors/AutumnWood.somnio-sector?raw';
import beeFields from '@somnio/core/fixtures/sectors/BeeFields.somnio-sector?raw';
import blossomMeadow from '@somnio/core/fixtures/sectors/BlossomMeadow.somnio-sector?raw';
import blossomWood from '@somnio/core/fixtures/sectors/BlossomWood.somnio-sector?raw';
import bridgewrights from '@somnio/core/fixtures/sectors/Bridgewrights.somnio-sector?raw';
import combDrying from '@somnio/core/fixtures/sectors/CombDrying.somnio-sector?raw';
import edariaArena from '@somnio/core/fixtures/sectors/EdariaArena.somnio-sector?raw';
import edariaFighterHall from '@somnio/core/fixtures/sectors/EdariaFighterHall.somnio-sector?raw';
import edariaHealerHall from '@somnio/core/fixtures/sectors/EdariaHealerHall.somnio-sector?raw';
import edariaInn from '@somnio/core/fixtures/sectors/EdariaInn.somnio-sector?raw';
import edariaLibrary from '@somnio/core/fixtures/sectors/EdariaLibrary.somnio-sector?raw';
import edariaMysticTower from '@somnio/core/fixtures/sectors/EdariaMysticTower.somnio-sector?raw';
import edariaShop from '@somnio/core/fixtures/sectors/EdariaShop.somnio-sector?raw';
import edariaSquare from '@somnio/core/fixtures/sectors/EdariaSquare.somnio-sector?raw';
import graveyard from '@somnio/core/fixtures/sectors/Graveyard.somnio-sector?raw';
import graveyardBurialChamber from '@somnio/core/fixtures/sectors/GraveyardBurialChamber.somnio-sector?raw';
import graveyardCrypt from '@somnio/core/fixtures/sectors/GraveyardCrypt.somnio-sector?raw';
import hive from '@somnio/core/fixtures/sectors/Hive.somnio-sector?raw';
import hiveCombs from '@somnio/core/fixtures/sectors/HiveCombs.somnio-sector?raw';
import honeyLoft from '@somnio/core/fixtures/sectors/HoneyLoft.somnio-sector?raw';
import hornWatch from '@somnio/core/fixtures/sectors/HornWatch.somnio-sector?raw';
import jungle from '@somnio/core/fixtures/sectors/Jungle.somnio-sector?raw';
import netMenders from '@somnio/core/fixtures/sectors/NetMenders.somnio-sector?raw';
import northMeadow from '@somnio/core/fixtures/sectors/NorthMeadow.somnio-sector?raw';
import northWood from '@somnio/core/fixtures/sectors/NorthWood.somnio-sector?raw';
import orchards from '@somnio/core/fixtures/sectors/Orchards.somnio-sector?raw';
import overgrownRuin from '@somnio/core/fixtures/sectors/OvergrownRuin.somnio-sector?raw';
import pomariasPress from '@somnio/core/fixtures/sectors/PomariasPress.somnio-sector?raw';
import queensCell from '@somnio/core/fixtures/sectors/QueensCell.somnio-sector?raw';
import reedCradle from '@somnio/core/fixtures/sectors/ReedCradle.somnio-sector?raw';
import rushWeavers from '@somnio/core/fixtures/sectors/RushWeavers.somnio-sector?raw';
import smokeKitchen from '@somnio/core/fixtures/sectors/SmokeKitchen.somnio-sector?raw';
import southMeadow from '@somnio/core/fixtures/sectors/SouthMeadow.somnio-sector?raw';
import thawRivers from '@somnio/core/fixtures/sectors/ThawRivers.somnio-sector?raw';
import trollVillage from '@somnio/core/fixtures/sectors/TrollVillage.somnio-sector?raw';
import twoBridges from '@somnio/core/fixtures/sectors/TwoBridges.somnio-sector?raw';
import versHeart from '@somnio/core/fixtures/sectors/VersHeart.somnio-sector?raw';
import westMeadow from '@somnio/core/fixtures/sectors/WestMeadow.somnio-sector?raw';

/** The committed world the server ships, compiled into the bundle so the splash can stage it with no server. */
const SECTOR_FILES: Record<string, string> = {
  AutumnWood: autumnWood,
  BeeFields: beeFields,
  BlossomMeadow: blossomMeadow,
  BlossomWood: blossomWood,
  Bridgewrights: bridgewrights,
  CombDrying: combDrying,
  EdariaArena: edariaArena,
  EdariaFighterHall: edariaFighterHall,
  EdariaHealerHall: edariaHealerHall,
  EdariaInn: edariaInn,
  EdariaLibrary: edariaLibrary,
  EdariaMysticTower: edariaMysticTower,
  EdariaShop: edariaShop,
  EdariaSquare: edariaSquare,
  Graveyard: graveyard,
  GraveyardBurialChamber: graveyardBurialChamber,
  GraveyardCrypt: graveyardCrypt,
  Hive: hive,
  HiveCombs: hiveCombs,
  HoneyLoft: honeyLoft,
  HornWatch: hornWatch,
  Jungle: jungle,
  NetMenders: netMenders,
  NorthMeadow: northMeadow,
  NorthWood: northWood,
  Orchards: orchards,
  OvergrownRuin: overgrownRuin,
  PomariasPress: pomariasPress,
  QueensCell: queensCell,
  ReedCradle: reedCradle,
  RushWeavers: rushWeavers,
  SmokeKitchen: smokeKitchen,
  SouthMeadow: southMeadow,
  ThawRivers: thawRivers,
  TrollVillage: trollVillage,
  TwoBridges: twoBridges,
  VersHeart: versHeart,
  WestMeadow: westMeadow,
};

export function splashSectors(): Sector[] {
  return Object.entries(SECTOR_FILES).map(([name, text]) => readSectorFile(text, name));
}

let npcNames: ReadonlyMap<string, string> | undefined;

/** The name of each NPC of the committed world, by its entity id, for one the player has not seen. */
export function committedNPCNames(): ReadonlyMap<string, string> {
  npcNames ??= new Map(splashSectors().flatMap((sector) => sector.npcs.map((npc) => [npcEntityId(sector.name, npc.id), npc.name] as const)));
  return npcNames;
}
