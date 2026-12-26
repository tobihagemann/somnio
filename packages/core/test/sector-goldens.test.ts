import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, groundHeightAt, isLegalMove, npcBodies } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { EDGE_TOLERANCE, distance, distanceToRect, rectContains } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bodyPeople, bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { HATCHING, TELEGRAPHS, isBossKindId, monsterKind } from '../src/monsterKinds.ts';
import { PEOPLES } from '../src/people.ts';
import { findPath, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import { quest, reachedAt } from '../src/quests.ts';
import { sectorPointInSpace, sectorRect, spawnArea, spawnRouteLegs } from '../src/sector.ts';
import type { MonsterSpawn, Sector } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID, buildWorld, doorContains, neighborSectors, resolveDoor, sectorAt } from '../src/world.ts';
import type { Space } from '../src/world.ts';
import { nearestOnLine, routes } from './support/composedLands.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/**
 * What the committed sectors promise as a world. These fixtures are the world the image ships, so
 * a failure here is a broken door or a torn border in the live game.
 */

const sectors = loadSectorFixtures();
const byName = new Map(sectors.map((sector) => [sector.name, sector]));
const world = buildWorld(sectors, bundledModelRegistry());

/** The points every quarter of a meter from `from` to `to`, both ends included. */
function alongLeg(from: Point, to: Point): Point[] {
  const steps = Math.max(1, Math.ceil(distance(from, to) / 0.25));
  return Array.from({ length: steps + 1 }, (_, step) => ({ x: from.x + ((to.x - from.x) * step) / steps, z: from.z + ((to.z - from.z) * step) / steps }));
}

/** Whether a dreamer standing at `start` in the room `name` walks, round whatever blocks, to a point `arrived` accepts. */
function walksInRoom(name: string, start: Point, arrived: (point: Point) => boolean): boolean {
  const space = world.spaces.get(name)!;
  const collision = buildSpaceCollision(space, bundledModelRegistry());
  const npcs = npcBodies(space);
  const step = 0.1;
  const key = (point: Point): string => `${Math.round(point.x / step)},${Math.round(point.z / step)}`;
  const seen = new Set([key(start)]);
  const queue = [start];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (arrived(at)) return true;
    for (const [dx, dz] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
    ] as const) {
      const next = { x: at.x + dx, z: at.z + dz };
      if (seen.has(key(next))) continue;
      seen.add(key(next));
      if (canStand(collision, next, npcs) && isLegalMove(collision, at, next, SOMNIO_CONSTANTS.playerRadius, npcs)) queue.push(next);
    }
  }
  return false;
}

/** What a sector holds, short enough to pin: its record counts, where each door leads, and which character model each NPC wears. */
function contents(sector: Sector): object {
  return {
    kind: sector.kind,
    size: sector.size,
    origin: sector.origin,
    brightness: sector.brightness,
    backgroundMaterialId: sector.ground.backgroundMaterialId,
    counts: {
      placements: sector.placements.length,
      blockers: sector.blockers.length,
      doors: sector.doors.length,
      npcs: sector.npcs.length,
      monsterSpawns: sector.monsterSpawns.length,
      marks: sector.ground.marks.length,
    },
    doors: Object.fromEntries(sector.doors.map((door) => [door.id, `${door.target.sector}/${door.target.door}`])),
    npcs: Object.fromEntries(sector.npcs.map((npc) => [npc.id, npc.characterModelId])),
  };
}

describe('the committed world', () => {
  it('is twenty-seven outdoor lands and thirty-one interiors, each holding what it was authored with', () => {
    expect(Object.fromEntries(sectors.map((sector) => [sector.name, contents(sector)]))).toEqual({
      AestasHeart: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 204.8 },
        backgroundMaterialId: 'white-sand',
        counts: { placements: 111, blockers: 4, doors: 0, npcs: 1, monsterSpawns: 3, marks: 9 },
        doors: {},
        npcs: { litora: 'litora' },
      },
      AutumnWood: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: -81.92, z: -40.96 },
        backgroundMaterialId: 'leaf-litter',
        counts: { placements: 268, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 3, marks: 3 },
        doors: {},
        npcs: {},
      },
      BeeFields: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 81.92, z: 0 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 537, blockers: 0, doors: 0, npcs: 1, monsterSpawns: 6, marks: 2 },
        doors: {},
        npcs: { mellita: 'dreamer-vigils' },
      },
      BlossomMeadow: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 0 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 171, blockers: 0, doors: 0, npcs: 1, monsterSpawns: 5, marks: 5 },
        doors: {},
        npcs: { verna: 'dreamer-vigils' },
      },
      BlossomWood: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 81.92, z: 40.96 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 175, blockers: 13, doors: 0, npcs: 1, monsterSpawns: 5, marks: 27 },
        doors: {},
        npcs: { lupinus: 'lupinus' },
      },
      Bridgewrights: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 32, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-bridgewrights' },
        npcs: {},
      },
      Caravanserai: {
        kind: 'interior',
        size: { width: 10.24, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'clay-paving',
        counts: { placements: 57, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Oasis/to-caravanserai' },
        npcs: { viator: 'viator' },
      },
      CombDrying: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 33, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Orchards/to-combdrying' },
        npcs: {},
      },
      DateStore: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 37, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Oasis/to-datestore' },
        npcs: {},
      },
      Desert: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 122.88 },
        backgroundMaterialId: 'desert-sand',
        counts: { placements: 79, blockers: 2, doors: 0, npcs: 1, monsterSpawns: 11, marks: 7 },
        doors: {},
        npcs: { harena: 'dreamer-lumina' },
      },
      DrownedNave: {
        kind: 'interior',
        size: { width: 14.08, depth: 8.96 },
        brightness: 100,
        backgroundMaterialId: 'drowned-water',
        counts: { placements: 54, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 3, marks: 2 },
        doors: { exit: 'SunkenTemple/to-drownednave' },
        npcs: {},
      },
      EarlySummer: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 40.96 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 183, blockers: 2, doors: 0, npcs: 1, monsterSpawns: 12, marks: 4 },
        doors: {},
        npcs: { faenia: 'dreamer-vigils' },
      },
      EdariaArena: {
        kind: 'interior',
        size: { width: 10.24, depth: 10.24 },
        brightness: 75,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 73, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariaarena' },
        npcs: {},
      },
      EdariaFighterHall: {
        kind: 'interior',
        size: { width: 7.68, depth: 7.68 },
        brightness: 85,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 57, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariafighterhall' },
        npcs: { pugnax: 'fighter-master' },
      },
      EdariaHealerHall: {
        kind: 'interior',
        size: { width: 7.68, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 72, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariahealerhall' },
        npcs: { sana: 'healer-master' },
      },
      EdariaInn: {
        kind: 'interior',
        size: { width: 7.68, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 75, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariainn' },
        npcs: { quieta: 'merchant' },
      },
      EdariaLibrary: {
        kind: 'interior',
        size: { width: 7.68, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 60, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edarialibrary' },
        npcs: { libus: 'libus' },
      },
      EdariaMysticTower: {
        kind: 'interior',
        size: { width: 5.12, depth: 5.12 },
        brightness: 70,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 39, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariamystictower' },
        npcs: { tacita: 'mystic-master' },
      },
      EdariaShop: {
        kind: 'interior',
        size: { width: 5.12, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 41, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariashop' },
        npcs: { mercus: 'merchant' },
      },
      EdariaSquare: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 0 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 136, blockers: 0, doors: 7, npcs: 4, monsterSpawns: 0, marks: 21 },
        doors: {
          'to-edarialibrary': 'EdariaLibrary/exit',
          'to-edariaarena': 'EdariaArena/exit',
          'to-edariashop': 'EdariaShop/exit',
          'to-edariainn': 'EdariaInn/exit',
          'to-edariafighterhall': 'EdariaFighterHall/exit',
          'to-edariahealerhall': 'EdariaHealerHall/exit',
          'to-edariamystictower': 'EdariaMysticTower/exit',
        },
        npcs: { oriens: 'dreamer-vigils', unda: 'dreamer-lumina', nuntius: 'dreamer-umbrae', lapis: 'dreamer-sopors' },
      },
      GnawedHall: {
        kind: 'interior',
        size: { width: 24.32, depth: 8.96 },
        brightness: 88,
        backgroundMaterialId: 'den-dust',
        counts: { placements: 79, blockers: 0, doors: 2, npcs: 0, monsterSpawns: 4, marks: 0 },
        doors: { exit: 'LionDen/to-gnawedhall', 'to-sunmanesrest': 'SunmanesRest/exit' },
        npcs: {},
      },
      Graveyard: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: -71.68, z: 0 },
        backgroundMaterialId: 'forest-floor',
        counts: { placements: 244, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 2, marks: 5 },
        doors: { 'to-graveyardcrypt': 'GraveyardCrypt/exit' },
        npcs: { memor: 'libus' },
      },
      GraveyardBurialChamber: {
        kind: 'interior',
        size: { width: 15.36, depth: 11.52 },
        brightness: 45,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 83, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 0 },
        doors: { exit: 'GraveyardCrypt/to-graveyardburialchamber' },
        npcs: {},
      },
      GraveyardCrypt: {
        kind: 'interior',
        size: { width: 15.36, depth: 10.24 },
        brightness: 40,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 99, blockers: 0, doors: 2, npcs: 0, monsterSpawns: 2, marks: 0 },
        doors: { exit: 'Graveyard/to-graveyardcrypt', 'to-graveyardburialchamber': 'GraveyardBurialChamber/exit' },
        npcs: {},
      },
      Hive: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 81.92, z: -40.96 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 269, blockers: 16, doors: 1, npcs: 1, monsterSpawns: 7, marks: 27 },
        doors: { mound: 'HiveCombs/exit' },
        npcs: { lentus: 'dreamer-sopors' },
      },
      HiveCombs: {
        kind: 'interior',
        size: { width: 15.36, depth: 10.24 },
        brightness: 60,
        backgroundMaterialId: 'honeycomb-wax',
        counts: { placements: 191, blockers: 0, doors: 2, npcs: 0, monsterSpawns: 4, marks: 0 },
        doors: { royal: 'QueensCell/exit', exit: 'Hive/mound' },
        npcs: {},
      },
      HoneyLoft: {
        kind: 'interior',
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 34, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Orchards/to-honeyloft' },
        npcs: {},
      },
      HornWatch: {
        kind: 'interior',
        size: { width: 5.12, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 30, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-hornwatch' },
        npcs: {},
      },
      Jungle: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 204.8, z: 0 },
        backgroundMaterialId: 'jungle-floor',
        counts: { placements: 268, blockers: 2, doors: 0, npcs: 1, monsterSpawns: 7, marks: 1 },
        doors: {},
        npcs: { semita: 'dreamer-vigils' },
      },
      LampLoft: {
        kind: 'interior',
        size: { width: 7.68, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 33, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Oasis/to-lamploft' },
        npcs: {},
      },
      LionDen: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 81.92 },
        backgroundMaterialId: 'dry-grass',
        counts: { placements: 173, blockers: 1, doors: 1, npcs: 1, monsterSpawns: 5, marks: 17 },
        doors: { 'to-gnawedhall': 'GnawedHall/exit' },
        npcs: { domitor: 'domitor' },
      },
      NetMenders: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 35, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-netmenders' },
        npcs: {},
      },
      NorthMeadow: {
        kind: 'outdoor',
        size: { width: 30.72, depth: 30.72 },
        origin: { x: 5.12, z: -30.72 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 63, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 1, marks: 4 },
        doors: {},
        npcs: {},
      },
      NorthWood: {
        kind: 'outdoor',
        size: { width: 30.72, depth: 30.72 },
        origin: { x: 5.12, z: -61.44 },
        backgroundMaterialId: 'forest-floor',
        counts: { placements: 158, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 2, marks: 6 },
        doors: {},
        npcs: {},
      },
      Oasis: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 122.88 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 120, blockers: 12, doors: 4, npcs: 1, monsterSpawns: 4, marks: 18 },
        doors: { 'to-caravanserai': 'Caravanserai/exit', 'to-datestore': 'DateStore/exit', 'to-lamploft': 'LampLoft/exit', 'to-waterhouse': 'WaterHouse/exit' },
        npcs: { fontana: 'fontana' },
      },
      Orchards: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 122.88, z: 0 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 177, blockers: 0, doors: 3, npcs: 2, monsterSpawns: 2, marks: 5 },
        doors: { 'to-combdrying': 'CombDrying/exit', 'to-honeyloft': 'HoneyLoft/exit', 'to-pomariaspress': 'PomariasPress/exit' },
        npcs: { pomaria: 'pomaria', sarcina: 'sarcina' },
      },
      OvergrownRuin: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 163.84, z: 0 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 239, blockers: 1, doors: 0, npcs: 1, monsterSpawns: 9, marks: 14 },
        doors: {},
        npcs: { vetus: 'dreamer-umbrae' },
      },
      PirateShore: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 204.8 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 106, blockers: 21, doors: 2, npcs: 1, monsterSpawns: 7, marks: 7 },
        doors: { 'to-wreckshold': 'WrecksHold/exit', 'to-wreckershut': 'WreckersHut/exit' },
        npcs: { nauta: 'dreamer-vigils' },
      },
      PomariasPress: {
        kind: 'interior',
        size: { width: 8.96, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 48, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Orchards/to-pomariaspress' },
        npcs: {},
      },
      PoppyMeadow: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 40.96 },
        backgroundMaterialId: 'poppy-meadow',
        counts: { placements: 329, blockers: 1, doors: 0, npcs: 5, monsterSpawns: 9, marks: 8 },
        doors: {},
        npcs: { flammea: 'dreamer-lumina', iter: 'dreamer-vigils', placida: 'dreamer-lumina', mora: 'dreamer-umbrae', tardus: 'dreamer-sopors' },
      },
      QueensCell: {
        kind: 'interior',
        size: { width: 14.08, depth: 11.52 },
        brightness: 55,
        backgroundMaterialId: 'honeycomb-wax',
        counts: { placements: 190, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 0 },
        doors: { exit: 'HiveCombs/royal' },
        npcs: {},
      },
      ReedCradle: {
        kind: 'interior',
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 32, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-reedcradle' },
        npcs: {},
      },
      RushWeavers: {
        kind: 'interior',
        size: { width: 6.4, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 37, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-rushweavers' },
        npcs: {},
      },
      Savanna: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 81.92 },
        backgroundMaterialId: 'dry-grass',
        counts: { placements: 237, blockers: 0, doors: 0, npcs: 1, monsterSpawns: 8, marks: 47 },
        doors: {},
        npcs: { venator: 'dreamer-lumina' },
      },
      SmokeKitchen: {
        kind: 'interior',
        size: { width: 7.68, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 40, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-smokekitchen' },
        npcs: {},
      },
      SunkenTemple: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 163.84 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 102, blockers: 2, doors: 1, npcs: 1, monsterSpawns: 8, marks: 13 },
        doors: { 'to-drownednave': 'DrownedNave/exit' },
        npcs: { candela: 'dreamer-lumina' },
      },
      SunmanesRest: {
        kind: 'interior',
        size: { width: 15.36, depth: 15.36 },
        brightness: 72,
        backgroundMaterialId: 'den-dust',
        counts: { placements: 72, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 0 },
        doors: { exit: 'GnawedHall/to-sunmanesrest' },
        npcs: {},
      },
      ThawRivers: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 122.88, z: -40.96 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 148, blockers: 5, doors: 0, npcs: 1, monsterSpawns: 7, marks: 34 },
        doors: {},
        npcs: { rivus: 'dreamer-vigils' },
      },
      ThreshingBarn: {
        kind: 'interior',
        size: { width: 10.24, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'dirt-path',
        counts: { placements: 62, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'WheatFields/to-threshingbarn' },
        npcs: {},
      },
      TrollVillage: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 163.84, z: -40.96 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 157, blockers: 4, doors: 7, npcs: 1, monsterSpawns: 8, marks: 43 },
        doors: {
          'to-twobridges': 'TwoBridges/exit',
          'to-hornwatch': 'HornWatch/exit',
          'to-netmenders': 'NetMenders/exit',
          'to-rushweavers': 'RushWeavers/exit',
          'to-bridgewrights': 'Bridgewrights/exit',
          'to-smokekitchen': 'SmokeKitchen/exit',
          'to-reedcradle': 'ReedCradle/exit',
        },
        npcs: { lucilla: 'dreamer-lumina' },
      },
      TwoBridges: {
        kind: 'interior',
        size: { width: 10.24, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 52, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-twobridges' },
        npcs: {},
      },
      VersHeart: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 204.8, z: -40.96 },
        backgroundMaterialId: 'jungle-floor',
        counts: { placements: 179, blockers: 4, doors: 0, npcs: 1, monsterSpawns: 3, marks: 1 },
        doors: {},
        npcs: { custos: 'custos' },
      },
      Wastes: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 163.84 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 117, blockers: 2, doors: 0, npcs: 1, monsterSpawns: 9, marks: 9 },
        doors: {},
        npcs: { salinus: 'dreamer-sopors' },
      },
      WaterHouse: {
        kind: 'interior',
        size: { width: 7.68, depth: 6.4 },
        brightness: 78,
        backgroundMaterialId: 'clay-paving',
        counts: { placements: 41, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Oasis/to-waterhouse' },
        npcs: {},
      },
      WestMeadow: {
        kind: 'outdoor',
        size: { width: 30.72, depth: 30.72 },
        origin: { x: -30.72, z: 5.12 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 62, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 1, marks: 3 },
        doors: {},
        npcs: {},
      },
      WheatFields: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: -40.96, z: 81.92 },
        backgroundMaterialId: 'stubble',
        counts: { placements: 280, blockers: 4, doors: 1, npcs: 1, monsterSpawns: 7, marks: 9 },
        doors: { 'to-threshingbarn': 'ThreshingBarn/exit' },
        npcs: { messor: 'dreamer-umbrae' },
      },
      WreckersHut: {
        kind: 'interior',
        size: { width: 7.68, depth: 7.68 },
        brightness: 92,
        backgroundMaterialId: 'dirt-path',
        counts: { placements: 48, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 1 },
        doors: { exit: 'PirateShore/to-wreckershut' },
        npcs: {},
      },
      WrecksHold: {
        kind: 'interior',
        size: { width: 7.68, depth: 10.24 },
        brightness: 66,
        backgroundMaterialId: 'ship-planks',
        counts: { placements: 45, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 1, marks: 2 },
        doors: { exit: 'PirateShore/to-wreckshold' },
        npcs: {},
      },
    });
  });

  it('gives each master and the shopkeeper their service, and the inn a spawn to wake at', () => {
    const services = sectors.flatMap((sector) => sector.npcs.flatMap((npc) => (npc.service === undefined ? [] : [[`${sector.name}/${npc.id}`, npc.service]])));
    expect(Object.fromEntries(services)).toEqual({
      'Caravanserai/viator': 'shopkeeper',
      'EdariaFighterHall/pugnax': 'fighterMaster',
      'EdariaHealerHall/sana': 'healerMaster',
      'EdariaMysticTower/tacita': 'mysticMaster',
      'EdariaShop/mercus': 'shopkeeper',
      'Orchards/sarcina': 'shopkeeper',
    });
    expect(byName.get('EdariaInn')?.spawn).toBeDefined();
  });

  it('pairs every door with a door that points back', () => {
    const unpaired: string[] = [];
    for (const sector of sectors) {
      for (const door of sector.doors) {
        const target = byName.get(door.target.sector)?.doors.find((candidate) => candidate.id === door.target.door);
        if (target?.target.sector !== sector.name || target.target.door !== door.id) unpaired.push(`${sector.name}/${door.id}`);
      }
    }
    expect(unpaired).toEqual([]);
  });

  /** No committed door shuts by day, so every master is reachable at any hour. */
  it('shuts no door by day', () => {
    const nightOnly = sectors.flatMap((sector) => sector.doors.filter((door) => door.nightOnly === true).map((door) => `${sector.name}/${door.id}`));
    expect(nightOnly).toEqual([]);
  });

  it('tiles the outdoor lands round the town so their openings meet its gates', () => {
    expect(byName.get('EdariaSquare')).toMatchObject({ origin: { x: 0, z: 0 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('NorthMeadow')).toMatchObject({ origin: { x: 5.12, z: -30.72 }, size: { width: 30.72, depth: 30.72 } });
    expect(byName.get('NorthWood')).toMatchObject({ origin: { x: 5.12, z: -61.44 }, size: { width: 30.72, depth: 30.72 } });
    expect(byName.get('WestMeadow')).toMatchObject({ origin: { x: -30.72, z: 5.12 }, size: { width: 30.72, depth: 30.72 } });
    expect(byName.get('PoppyMeadow')).toMatchObject({ origin: { x: 0, z: 40.96 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('EarlySummer')).toMatchObject({ origin: { x: 40.96, z: 40.96 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('WheatFields')).toMatchObject({ origin: { x: -40.96, z: 81.92 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('BlossomMeadow')).toMatchObject({ origin: { x: 40.96, z: 0 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('AutumnWood')).toMatchObject({ origin: { x: -81.92, z: -40.96 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('Hive')).toMatchObject({ origin: { x: 81.92, z: -40.96 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('BeeFields')).toMatchObject({ origin: { x: 81.92, z: 0 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('BlossomWood')).toMatchObject({ origin: { x: 81.92, z: 40.96 }, size: { width: 40.96, depth: 40.96 } });
    expect(byName.get('Graveyard')).toMatchObject({ origin: { x: -71.68, z: 0 }, size: { width: 40.96, depth: 40.96 } });
  });

  /** No land is a lattice of one model: each mixes trees, bushes, and rocks, turned more than one way. */
  it.each(['NorthMeadow', 'WestMeadow', 'NorthWood', 'AutumnWood', 'Graveyard'])('dresses %s with a mix of trees, bushes, and rocks', (name) => {
    const placements = byName.get(name)!.placements;
    const models = new Set(placements.map((placement) => placement.modelId));
    const of = (kind: string): string[] =>
      [...models].filter((model) => (kind === 'tree' ? model.includes('tree') || model.includes('pine') : model.startsWith(kind)));
    expect(of('tree').length).toBeGreaterThanOrEqual(3);
    expect(of('bush').length).toBeGreaterThanOrEqual(1);
    expect(of('rock').length).toBeGreaterThanOrEqual(1);
    expect(new Set(placements.map((placement) => placement.yaw)).size).toBeGreaterThan(1);
  });

  it('places every nature model the registry holds somewhere', () => {
    const placed = new Set(sectors.flatMap((sector) => sector.placements.map((placement) => placement.modelId)));
    const nature = bundledModelRegistry()
      .objectModels.map((rule) => rule.id)
      .filter((id) => /^(tree-|autumn-pine-|pine-tree|bush-|rock-)/.test(id));
    expect(nature.filter((id) => !placed.has(id))).toEqual([]);
  });

  /** The camera looks in over the low front walls, and the door is a threshold of the room's wall set in a gap in them. */
  it.each([
    'EdariaArena',
    'EdariaFighterHall',
    'EdariaHealerHall',
    'EdariaInn',
    'EdariaLibrary',
    'EdariaMysticTower',
    'EdariaShop',
    'GraveyardBurialChamber',
    'GraveyardCrypt',
  ])('walls %s on all four sides with a gap at its door', (name) => {
    const room = byName.get(name)!;
    const { width, depth } = room.size;
    const door = room.placements.find((placement) => placement.id === room.doors[0]!.placement)!;
    expect(door.modelId).toBe(
      ['EdariaFighterHall', 'EdariaMysticTower', 'GraveyardBurialChamber', 'GraveyardCrypt'].includes(name) ? 'stone-room-threshold' : 'timber-room-threshold',
    );
    const walls = room.placements.filter((placement) => placement.modelId.includes('-room-') && !placement.modelId.endsWith('-threshold'));
    const side = (test: (x: number, z: number) => boolean): string[] => walls.filter((wall) => test(wall.x, wall.z)).map((wall) => wall.modelId);
    const north = side((x, z) => z < 0 && x > 0 && x < width);
    const west = side((x, z) => x < 0 && z > 0 && z < depth);
    const south = side((x, z) => z > depth && x > 0 && x < width);
    const east = side((x, z) => x > width && z > 0 && z < depth);
    for (const full of [north, west]) {
      expect(full.length).toBeGreaterThan(0);
      for (const model of full) expect(model).not.toMatch(/-low$/);
    }
    for (const low of [south, east]) {
      expect(low.length).toBeGreaterThan(0);
      for (const model of low) expect(model).toMatch(/-low$/);
    }
    const doorway = resolveDoor(room, room.doors[0]!, bundledModelRegistry())!.doorway;
    expect(walls.filter((wall) => Math.hypot(wall.x - doorway.x, wall.z - doorway.z) < 1.2)).toEqual([]);
  });

  /** Collision comes from the registry's colliders, which the game never draws, so a room whose furniture walls its keeper off would still look fine. */
  it.each(['EdariaFighterHall', 'EdariaHealerHall', 'EdariaInn', 'EdariaLibrary', 'EdariaMysticTower', 'EdariaShop'])(
    'lets a dreamer walk from the door of %s to its keeper',
    (name) => {
      const registry = bundledModelRegistry();
      const room = byName.get(name)!;
      const keeper = room.npcs[0]!;
      const reachesKeeper = (start: Point): boolean =>
        walksInRoom(name, start, (at) => Math.hypot(at.x - keeper.x, at.z - keeper.z) <= SOMNIO_CONSTANTS.speakingDistance);
      expect(reachesKeeper(resolveDoor(room, room.doors[0]!, registry)!.arrival)).toBe(true);
      if (room.spawn !== undefined) expect(reachesKeeper(room.spawn)).toBe(true);
    },
  );

  /** A new dreamer joins at the starter spawn, so with the spawn within Libus's speaking distance, Libus would greet every one as they arrive. */
  it('starts a fresh dreamer beyond the speaking distance of Libus', () => {
    const library = byName.get('EdariaLibrary')!;
    const libus = library.npcs.find((npc) => npc.id === 'libus')!;
    expect(Math.hypot(library.spawn!.x - libus.x, library.spawn!.z - libus.z)).toBeGreaterThan(SOMNIO_CONSTANTS.speakingDistance);
  });

  /** A dreamer anywhere on the boarded refuge stands beyond the notice of a ghost at rest in its spawn area. */
  it("keeps the Arena's boarded refuge out of every ghost's notice", () => {
    const arena = byName.get('EdariaArena')!;
    const boards = arena.placements.filter((placement) => placement.modelId === 'floor-boards');
    const refugeEdge = Math.min(...boards.map((board) => board.x - objectModel(bundledModelRegistry(), board.modelId)!.footprint.width / 2));
    expect(refugeEdge).toBeCloseTo(7.68, 9);
    for (const spawn of arena.monsterSpawns) {
      const area = spawnArea(arena, spawn);
      expect(refugeEdge - SOMNIO_CONSTANTS.playerRadius - (area.x + area.width)).toBeGreaterThan(monsterKind(spawn.kind).aggroRadius);
    }
  });

  it("keeps skeletons among the Graveyard's graves", () => {
    const graveyard = byName.get('Graveyard')!;
    expect(graveyard.monsterSpawns.map((spawn) => spawn.kind).toSorted()).toEqual(['skeleton-minion', 'skeleton-warrior']);
    for (const spawn of graveyard.monsterSpawns) {
      const area = { x: spawn.x, z: spawn.z, width: spawn.width, depth: spawn.depth };
      expect(
        graveyard.placements.filter((placement) => placement.modelId.startsWith('grave') && rectContains(area, placement)).length,
        spawn.id,
      ).toBeGreaterThanOrEqual(6);
    }
  });

  it("lets a dreamer walk from the West Meadow's road through the Graveyard's arch to the crypt's door", () => {
    const registry = bundledModelRegistry();
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, registry);
    const grid = { collision, rasters: outdoors.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) };
    const from = sectorPointInSpace(byName.get('WestMeadow')!, { x: 6, z: 15.28 });
    const graveyard = byName.get('Graveyard')!;
    const crypt = resolveDoor(graveyard, graveyard.doors[0]!, registry)!;
    const path = findPath(grid, from, crypt.arrival, npcBodies(outdoors), new Set());
    expect(distance(path.waypoints.at(-1) ?? from, crypt.arrival)).toBeLessThan(0.01);
  });

  /** Memor gives his quests to whoever speaks with him, so no skeleton at rest may notice a dreamer standing within his speaking distance. */
  it("stands Memor by the Graveyard's church, a walk from the road, beyond every skeleton's notice of a dreamer speaking with him", () => {
    const graveyard = byName.get('Graveyard')!;
    const memor = graveyard.npcs.find((npc) => npc.id === 'memor')!;
    for (const spawn of graveyard.monsterSpawns) {
      const area = { x: spawn.x, z: spawn.z, width: spawn.width, depth: spawn.depth };
      expect(distanceToRect(memor, area) - SOMNIO_CONSTANTS.speakingDistance - EDGE_TOLERANCE, spawn.id).toBeGreaterThan(monsterKind(spawn.kind).aggroRadius);
    }
    const registry = bundledModelRegistry();
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, registry);
    const grid = { collision, rasters: outdoors.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) };
    const from = sectorPointInSpace(byName.get('WestMeadow')!, { x: 6, z: 15.28 });
    const beforeMemor = sectorPointInSpace(graveyard, { x: memor.x, z: memor.z + 1 });
    const path = findPath(grid, from, beforeMemor, npcBodies(outdoors), new Set());
    expect(distance(path.waypoints.at(-1) ?? from, beforeMemor)).toBeLessThan(0.01);
  });

  /** The points a dreamer can stand on of the edges the land shares, by neighbor: a hedge or a wall along one leaves none there. */
  const crossingPoints = (outdoors: Space<Sector>, land: Sector): [string, Point[]][] => {
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const npcs = npcBodies(outdoors);
    const rect = sectorRect(land);
    return neighborSectors(outdoors, land.name).map((neighbor) => {
      const other = sectorRect(neighbor);
      const from = { x: Math.max(rect.x, other.x), z: Math.max(rect.z, other.z) };
      const to = { x: Math.min(rect.x + rect.width, other.x + other.width), z: Math.min(rect.z + rect.depth, other.z + other.depth) };
      const steps = Math.max(1, Math.ceil(distance(from, to) / 0.1));
      const points = Array.from({ length: steps + 1 }, (_, step) => ({
        x: from.x + ((to.x - from.x) * step) / steps,
        z: from.z + ((to.z - from.z) * step) / steps,
      }));
      return [neighbor.name, points.filter((point) => canStand(collision, point, npcs))];
    });
  };

  /** How near its nightmares notice a dreamer, a comb's eggs and what they hatch included. */
  const noticeOf = ({ kind, hatches }: MonsterSpawn): number =>
    hatches === undefined ? monsterKind(kind).aggroRadius : Math.max(HATCHING.withinMeters, monsterKind(hatches.kind).aggroRadius);

  /** A dreamer crossing into a land, or standing at one of Tacita's hidden places, stands beyond the notice of every nightmare at rest in its spawn area. */
  it.each([
    'NorthWood',
    'AutumnWood',
    'BlossomMeadow',
    'BeeFields',
    'Hive',
    'BlossomWood',
    'Orchards',
    'ThawRivers',
    'TrollVillage',
    'OvergrownRuin',
    'Jungle',
    'VersHeart',
    'NorthMeadow',
    'WestMeadow',
    'EarlySummer',
    'PoppyMeadow',
    'WheatFields',
    'Savanna',
    'LionDen',
    'Desert',
    'Oasis',
    'SunkenTemple',
    'Wastes',
    'PirateShore',
    'AestasHeart',
  ])("keeps every nightmare of %s beyond notice of the edges it shares and of Tacita's hidden places there", (name) => {
    const land = byName.get(name)!;
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const crossings = crossingPoints(outdoors, land);
    const places = quest('mystic-trial').objectives.flatMap((objective) =>
      objective.kind === 'reach' && objective.sector === name && objective.place !== undefined ? [objective.place] : [],
    );
    for (const spawn of land.monsterSpawns) {
      const area = spawnArea(land, spawn);
      const notice = noticeOf(spawn);
      for (const [neighbor, points] of crossings)
        expect(Math.min(...points.map((point) => distanceToRect(point, area))), `${spawn.id} by ${neighbor}`).toBeGreaterThan(notice);
      for (const place of places) {
        expect(
          distanceToRect(sectorPointInSpace(land, place), area) - place.radius - EDGE_TOLERANCE,
          `${spawn.id} by (${place.x}, ${place.z})`,
        ).toBeGreaterThan(notice);
      }
    }
  });

  /** The hedge stands inside Early Summer, so whoever walks up to it from the Blossom Meadow is on her ground already, with the hedge between them and the way back round. */
  it("keeps every nightmare of Early Summer beyond notice of the ground before the Blossom Meadow's hedge", () => {
    const land = byName.get('EarlySummer')!;
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const npcs = npcBodies(outdoors);
    const edge = crossingPoints(outdoors, land).find(([neighbor]) => neighbor === 'BlossomMeadow')![1];
    const inward = Array.from({ length: 40 }, (_, step) => step * 0.1);
    const strip = edge.flatMap(({ x, z }) => {
      const column = inward.map((step) => ({ x, z: z + step }));
      const hedge = column.findIndex((point) => !canStand(collision, point, npcs));
      // No hedge stands in the gap.
      return hedge === -1 ? [] : column.slice(0, hedge);
    });
    expect(Math.max(...strip.map(({ z }) => z)) - land.origin!.z).toBeGreaterThan(1.5);
    for (const spawn of land.monsterSpawns) {
      const area = spawnArea(land, spawn);
      expect(Math.min(...strip.map((point) => distanceToRect(point, area))), spawn.id).toBeGreaterThan(noticeOf(spawn));
    }
  });

  /** The road is safe for whoever stays on it, by day and by night. */
  it.each(['EarlySummer', 'PoppyMeadow', 'WheatFields', 'Savanna', 'LionDen', 'Desert', 'Oasis', 'SunkenTemple', 'Wastes', 'PirateShore', 'AestasHeart'])(
    'keeps every nightmare of %s beyond notice of the roads and trails, a roamer from its whole round',
    (name) => {
      const land = byName.get(name)!;
      // A door's path (`gen-path-`) is not one of them: the wreck's leads in through its crew.
      const ways = routes(sectors)
        .filter(({ id }) => /^gen-(road|trail)-/.test(id))
        .map(({ id, points, radius }) => ({ id, radius, points: points.slice(1).flatMap((to, index) => alongLeg(points[index]!, to)) }));
      for (const spawn of land.monsterSpawns.filter(({ kind }) => !isBossKindId(kind))) {
        const area = spawnArea(land, spawn);
        const round = spawnRouteLegs(land, spawn).flat();
        const off = (point: Point): number => (round.length === 0 ? distanceToRect(point, area) : nearestOnLine(round, point));
        for (const { id, radius, points } of ways) expect(Math.min(...points.map(off)) - radius, `${spawn.id} by ${id}`).toBeGreaterThan(noticeOf(spawn));
      }
    },
  );

  it.each([
    ['the crypt hall', 'GraveyardCrypt'],
    ["the lions' cave", 'GnawedHall'],
  ])("lets a dreamer walk through %s from the way in to its boss's chamber", (_room, name) => {
    const registry = bundledModelRegistry();
    const hall = byName.get(name)!;
    const [exit, deeper] = hall.doors.map((door) => resolveDoor(hall, door, registry)!);
    expect(walksInRoom(name, exit!.arrival, (at) => doorContains(deeper!, at, 0))).toBe(true);
  });

  /** Only its two steps lead up to it, and what lies there has to be come to on foot. */
  it("lets a dreamer climb to the ledge at the back of the lions' cave", () => {
    const registry = bundledModelRegistry();
    const hall = byName.get('GnawedHall')!;
    const collision = buildSpaceCollision(world.spaces.get('GnawedHall')!, registry);
    const top = Math.max(...objectModel(registry, 'back-ledge')!.walkSurfaces.map(({ height }) => height));
    const { arrival } = resolveDoor(hall, hall.doors[0]!, registry)!;
    expect(walksInRoom('GnawedHall', arrival, (at) => groundHeightAt(collision, at) === top)).toBe(true);
  });

  /** The Necromancer wails round where it stands, anywhere in its chamber, so a dreamer arriving in its chamber stands beyond the wail. */
  it("keeps the burial chamber's door beyond the Necromancer's wail", () => {
    const chamber = byName.get('GraveyardBurialChamber')!;
    expect(chamber.monsterSpawns).toMatchObject([{ kind: 'necromancer', maxAlive: 1 }]);
    const arrival = resolveDoor(chamber, chamber.doors[0]!, bundledModelRegistry())!.arrival;
    expect(distanceToRect(arrival, spawnArea(chamber, chamber.monsterSpawns[0]!)) - EDGE_TOLERANCE).toBeGreaterThan(TELEGRAPHS.wail.area.radius);
  });

  /** Tacita's trial asks a dreamer to stand at each of its places, so each must be a walk from the town, judged as the server judges a place reached. */
  it("lets a dreamer walk from the Library's door to every place of the Mystic's trial", () => {
    const registry = bundledModelRegistry();
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, registry);
    const grid = { collision, rasters: outdoors.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) };
    const square = byName.get('EdariaSquare')!;
    const from = resolveDoor(
      square,
      square.doors.find((door) => door.id === 'to-edarialibrary')!,
      registry,
    )!.arrival;
    for (const objective of quest('mystic-trial').objectives) {
      if (objective.kind !== 'reach' || objective.place === undefined) throw new Error('the Mystic trial is no longer a round of places');
      const path = findPath(grid, from, sectorPointInSpace(byName.get(objective.sector)!, objective.place), npcBodies(outdoors), new Set());
      const end = path.waypoints.at(-1) ?? from;
      expect(reachedAt(objective, sectorAt(outdoors, end)!, end), objective.sector).toBe(true);
    }
  });

  /** Every dreamer the world shows in a people's body is dressed alike with no other, and the townsfolk wear the wardrobe's plain meadow and forest designs, those of tiers 1 and 5. */
  it("dresses no two NPCs alike, and Edaria's townsfolk each in another people's body and in the wardrobe's meadow and forest pieces alone", () => {
    const looks = sectors.flatMap((sector) =>
      sector.npcs.flatMap((npc) =>
        npc.outfit === undefined ? [] : [npc.outfit.map((piece) => [piece.slot, piece.wearId ?? piece.baseId, piece.tier].join(':')).join(' ')],
      ),
    );
    expect(new Set(looks).size).toBe(looks.length);
    const townsfolk = byName.get('EdariaSquare')!.npcs;
    const registry = bundledModelRegistry();
    expect(townsfolk.map((npc) => bodyPeople(registry, npc.characterModelId)).sort()).toEqual([...PEOPLES].sort());
    for (const npc of townsfolk) {
      expect(npc.outfit?.length, npc.id).toBeGreaterThan(0);
      for (const piece of npc.outfit ?? [])
        expect([piece.wearId, piece.line, piece.tier === 1 || piece.tier === 5], npc.id).toEqual([undefined, undefined, true]);
    }
  });

  it('builds with every door live, no collision issue, and a clear starter spawn', () => {
    expect(world.issues).toEqual([]);
    expect(byName.get('EdariaLibrary')?.spawn).toBeDefined();

    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const neighbors = (name: string): string[] => neighborSectors(outdoors, name).map((sector) => sector.name);
    expect(neighbors('EdariaSquare')).toEqual(['BlossomMeadow', 'EarlySummer', 'NorthMeadow', 'PoppyMeadow', 'WestMeadow']);
    expect(neighbors('NorthMeadow')).toEqual(['EdariaSquare', 'NorthWood']);
    expect(neighbors('NorthWood')).toEqual(['NorthMeadow']);
    expect(neighbors('PoppyMeadow')).toEqual(['BlossomMeadow', 'EarlySummer', 'EdariaSquare', 'LionDen', 'Savanna', 'WheatFields']);
    expect(neighbors('EarlySummer')).toEqual(['BeeFields', 'BlossomMeadow', 'BlossomWood', 'EdariaSquare', 'LionDen', 'PoppyMeadow', 'Savanna']);
    expect(neighbors('WheatFields')).toEqual(['Desert', 'PoppyMeadow', 'Savanna']);
    expect(neighbors('Savanna')).toEqual(['Desert', 'EarlySummer', 'LionDen', 'Oasis', 'PoppyMeadow', 'WheatFields']);
    expect(neighbors('LionDen')).toEqual(['BlossomWood', 'Desert', 'EarlySummer', 'Oasis', 'PoppyMeadow', 'Savanna']);
    expect(neighbors('Desert')).toEqual(['LionDen', 'Oasis', 'Savanna', 'SunkenTemple', 'Wastes', 'WheatFields']);
    expect(neighbors('Oasis')).toEqual(['Desert', 'LionDen', 'Savanna', 'SunkenTemple', 'Wastes']);
    expect(neighbors('SunkenTemple')).toEqual(['AestasHeart', 'Desert', 'Oasis', 'PirateShore', 'Wastes']);
    expect(neighbors('Wastes')).toEqual(['AestasHeart', 'Desert', 'Oasis', 'PirateShore', 'SunkenTemple']);
    expect(neighbors('PirateShore')).toEqual(['AestasHeart', 'SunkenTemple', 'Wastes']);
    expect(neighbors('AestasHeart')).toEqual(['PirateShore', 'SunkenTemple', 'Wastes']);
    expect(neighbors('BlossomMeadow')).toEqual(['BeeFields', 'BlossomWood', 'EarlySummer', 'EdariaSquare', 'Hive', 'PoppyMeadow']);
    expect(neighbors('BeeFields')).toEqual(['BlossomMeadow', 'BlossomWood', 'EarlySummer', 'Hive', 'Orchards', 'ThawRivers']);
    expect(neighbors('Hive')).toEqual(['BeeFields', 'BlossomMeadow', 'Orchards', 'ThawRivers']);
    expect(neighbors('BlossomWood')).toEqual(['BeeFields', 'BlossomMeadow', 'EarlySummer', 'LionDen', 'Orchards']);
    expect(neighbors('Orchards')).toEqual(['BeeFields', 'BlossomWood', 'Hive', 'OvergrownRuin', 'ThawRivers', 'TrollVillage']);
    expect(neighbors('ThawRivers')).toEqual(['BeeFields', 'Hive', 'Orchards', 'OvergrownRuin', 'TrollVillage']);
    expect(neighbors('TrollVillage')).toEqual(['Jungle', 'Orchards', 'OvergrownRuin', 'ThawRivers', 'VersHeart']);
    expect(neighbors('OvergrownRuin')).toEqual(['Jungle', 'Orchards', 'ThawRivers', 'TrollVillage', 'VersHeart']);
    expect(neighbors('Jungle')).toEqual(['OvergrownRuin', 'TrollVillage', 'VersHeart']);
    expect(neighbors('VersHeart')).toEqual(['Jungle', 'OvergrownRuin', 'TrollVillage']);
    expect(neighbors('WestMeadow')).toEqual(['EdariaSquare', 'Graveyard']);
    expect(neighbors('Graveyard')).toEqual(['AutumnWood', 'WestMeadow']);
    expect(neighbors('AutumnWood')).toEqual(['Graveyard']);
  });
});
