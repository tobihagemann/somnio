import { npcEntityId, readSectorFile } from '@somnio/core';
import type { Sector } from '@somnio/core';
import aestasHeart from '@somnio/core/fixtures/sectors/AestasHeart.somnio-sector?raw';
import autumnWood from '@somnio/core/fixtures/sectors/AutumnWood.somnio-sector?raw';
import beeFields from '@somnio/core/fixtures/sectors/BeeFields.somnio-sector?raw';
import blossomMeadow from '@somnio/core/fixtures/sectors/BlossomMeadow.somnio-sector?raw';
import blossomWood from '@somnio/core/fixtures/sectors/BlossomWood.somnio-sector?raw';
import bridgewrights from '@somnio/core/fixtures/sectors/Bridgewrights.somnio-sector?raw';
import caravanserai from '@somnio/core/fixtures/sectors/Caravanserai.somnio-sector?raw';
import combDrying from '@somnio/core/fixtures/sectors/CombDrying.somnio-sector?raw';
import dateStore from '@somnio/core/fixtures/sectors/DateStore.somnio-sector?raw';
import desert from '@somnio/core/fixtures/sectors/Desert.somnio-sector?raw';
import drownedNave from '@somnio/core/fixtures/sectors/DrownedNave.somnio-sector?raw';
import earlySummer from '@somnio/core/fixtures/sectors/EarlySummer.somnio-sector?raw';
import edariaArena from '@somnio/core/fixtures/sectors/EdariaArena.somnio-sector?raw';
import edariaDomedHouse from '@somnio/core/fixtures/sectors/EdariaDomedHouse.somnio-sector?raw';
import edariaFighterHall from '@somnio/core/fixtures/sectors/EdariaFighterHall.somnio-sector?raw';
import edariaHealerHall from '@somnio/core/fixtures/sectors/EdariaHealerHall.somnio-sector?raw';
import edariaInn from '@somnio/core/fixtures/sectors/EdariaInn.somnio-sector?raw';
import edariaLibrary from '@somnio/core/fixtures/sectors/EdariaLibrary.somnio-sector?raw';
import edariaMysticTower from '@somnio/core/fixtures/sectors/EdariaMysticTower.somnio-sector?raw';
import edariaNarrowHouse from '@somnio/core/fixtures/sectors/EdariaNarrowHouse.somnio-sector?raw';
import edariaPointedHouse from '@somnio/core/fixtures/sectors/EdariaPointedHouse.somnio-sector?raw';
import edariaRedHouse from '@somnio/core/fixtures/sectors/EdariaRedHouse.somnio-sector?raw';
import edariaShop from '@somnio/core/fixtures/sectors/EdariaShop.somnio-sector?raw';
import edariaSquare from '@somnio/core/fixtures/sectors/EdariaSquare.somnio-sector?raw';
import edariaTurfHouse from '@somnio/core/fixtures/sectors/EdariaTurfHouse.somnio-sector?raw';
import gnawedHall from '@somnio/core/fixtures/sectors/GnawedHall.somnio-sector?raw';
import graveyard from '@somnio/core/fixtures/sectors/Graveyard.somnio-sector?raw';
import graveyardBurialChamber from '@somnio/core/fixtures/sectors/GraveyardBurialChamber.somnio-sector?raw';
import graveyardCrypt from '@somnio/core/fixtures/sectors/GraveyardCrypt.somnio-sector?raw';
import hive from '@somnio/core/fixtures/sectors/Hive.somnio-sector?raw';
import hiveCombs from '@somnio/core/fixtures/sectors/HiveCombs.somnio-sector?raw';
import honeyLoft from '@somnio/core/fixtures/sectors/HoneyLoft.somnio-sector?raw';
import hornWatch from '@somnio/core/fixtures/sectors/HornWatch.somnio-sector?raw';
import jungle from '@somnio/core/fixtures/sectors/Jungle.somnio-sector?raw';
import lampLoft from '@somnio/core/fixtures/sectors/LampLoft.somnio-sector?raw';
import lionDen from '@somnio/core/fixtures/sectors/LionDen.somnio-sector?raw';
import netMenders from '@somnio/core/fixtures/sectors/NetMenders.somnio-sector?raw';
import northMeadow from '@somnio/core/fixtures/sectors/NorthMeadow.somnio-sector?raw';
import northWood from '@somnio/core/fixtures/sectors/NorthWood.somnio-sector?raw';
import oasis from '@somnio/core/fixtures/sectors/Oasis.somnio-sector?raw';
import orchards from '@somnio/core/fixtures/sectors/Orchards.somnio-sector?raw';
import overgrownRuin from '@somnio/core/fixtures/sectors/OvergrownRuin.somnio-sector?raw';
import pirateShore from '@somnio/core/fixtures/sectors/PirateShore.somnio-sector?raw';
import pomariasPress from '@somnio/core/fixtures/sectors/PomariasPress.somnio-sector?raw';
import poppyMeadow from '@somnio/core/fixtures/sectors/PoppyMeadow.somnio-sector?raw';
import queensCell from '@somnio/core/fixtures/sectors/QueensCell.somnio-sector?raw';
import reedCradle from '@somnio/core/fixtures/sectors/ReedCradle.somnio-sector?raw';
import rushWeavers from '@somnio/core/fixtures/sectors/RushWeavers.somnio-sector?raw';
import savanna from '@somnio/core/fixtures/sectors/Savanna.somnio-sector?raw';
import smokeKitchen from '@somnio/core/fixtures/sectors/SmokeKitchen.somnio-sector?raw';
import sunkenTemple from '@somnio/core/fixtures/sectors/SunkenTemple.somnio-sector?raw';
import sunmanesRest from '@somnio/core/fixtures/sectors/SunmanesRest.somnio-sector?raw';
import thawRivers from '@somnio/core/fixtures/sectors/ThawRivers.somnio-sector?raw';
import threshingBarn from '@somnio/core/fixtures/sectors/ThreshingBarn.somnio-sector?raw';
import trollVillage from '@somnio/core/fixtures/sectors/TrollVillage.somnio-sector?raw';
import twoBridges from '@somnio/core/fixtures/sectors/TwoBridges.somnio-sector?raw';
import versHeart from '@somnio/core/fixtures/sectors/VersHeart.somnio-sector?raw';
import wastes from '@somnio/core/fixtures/sectors/Wastes.somnio-sector?raw';
import waterHouse from '@somnio/core/fixtures/sectors/WaterHouse.somnio-sector?raw';
import westMeadow from '@somnio/core/fixtures/sectors/WestMeadow.somnio-sector?raw';
import wheatFields from '@somnio/core/fixtures/sectors/WheatFields.somnio-sector?raw';
import wreckersHut from '@somnio/core/fixtures/sectors/WreckersHut.somnio-sector?raw';
import wrecksHold from '@somnio/core/fixtures/sectors/WrecksHold.somnio-sector?raw';

/** The committed world the server ships, compiled into the bundle, so the splash can stage it with no server and the models load in the order a player can reach them. */
const SECTOR_FILES: Record<string, string> = {
  AestasHeart: aestasHeart,
  AutumnWood: autumnWood,
  BeeFields: beeFields,
  BlossomMeadow: blossomMeadow,
  BlossomWood: blossomWood,
  Bridgewrights: bridgewrights,
  Caravanserai: caravanserai,
  CombDrying: combDrying,
  DateStore: dateStore,
  Desert: desert,
  DrownedNave: drownedNave,
  EarlySummer: earlySummer,
  EdariaArena: edariaArena,
  EdariaDomedHouse: edariaDomedHouse,
  EdariaFighterHall: edariaFighterHall,
  EdariaHealerHall: edariaHealerHall,
  EdariaInn: edariaInn,
  EdariaLibrary: edariaLibrary,
  EdariaMysticTower: edariaMysticTower,
  EdariaNarrowHouse: edariaNarrowHouse,
  EdariaPointedHouse: edariaPointedHouse,
  EdariaRedHouse: edariaRedHouse,
  EdariaShop: edariaShop,
  EdariaSquare: edariaSquare,
  EdariaTurfHouse: edariaTurfHouse,
  GnawedHall: gnawedHall,
  Graveyard: graveyard,
  GraveyardBurialChamber: graveyardBurialChamber,
  GraveyardCrypt: graveyardCrypt,
  Hive: hive,
  HiveCombs: hiveCombs,
  HoneyLoft: honeyLoft,
  HornWatch: hornWatch,
  Jungle: jungle,
  LampLoft: lampLoft,
  LionDen: lionDen,
  NetMenders: netMenders,
  NorthMeadow: northMeadow,
  NorthWood: northWood,
  Oasis: oasis,
  Orchards: orchards,
  OvergrownRuin: overgrownRuin,
  PirateShore: pirateShore,
  PomariasPress: pomariasPress,
  PoppyMeadow: poppyMeadow,
  QueensCell: queensCell,
  ReedCradle: reedCradle,
  RushWeavers: rushWeavers,
  Savanna: savanna,
  SmokeKitchen: smokeKitchen,
  SunkenTemple: sunkenTemple,
  SunmanesRest: sunmanesRest,
  ThawRivers: thawRivers,
  ThreshingBarn: threshingBarn,
  TrollVillage: trollVillage,
  TwoBridges: twoBridges,
  VersHeart: versHeart,
  Wastes: wastes,
  WaterHouse: waterHouse,
  WestMeadow: westMeadow,
  WheatFields: wheatFields,
  WreckersHut: wreckersHut,
  WrecksHold: wrecksHold,
};

let sectors: readonly Sector[] | undefined;

export function committedSectors(): readonly Sector[] {
  sectors ??= Object.entries(SECTOR_FILES).map(([name, text]) => readSectorFile(text, name));
  return sectors;
}

let npcNames: ReadonlyMap<string, string> | undefined;

/** The name of each NPC of the committed world, by its entity id, for one the player has not seen. */
export function committedNPCNames(): ReadonlyMap<string, string> {
  npcNames ??= new Map(committedSectors().flatMap((sector) => sector.npcs.map((npc) => [npcEntityId(sector.name, npc.id), npc.name] as const)));
  return npcNames;
}
