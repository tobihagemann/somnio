import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, groundHeightAt, hasWayOut, isLegalMove, npcsInWalk, resolveMove } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { EDGE_TOLERANCE, distance, distanceToRect, distanceToShape, modelToWorld, outlineShape, rectContains, worldToModel } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { angularDistance } from '../src/heading.ts';
import { bodyPeople, bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { BUD_MODEL_ID, HATCHING, TELEGRAPHS, isBossKindId, monsterKind, rotationMoves } from '../src/monsterKinds.ts';
import { PEOPLES } from '../src/people.ts';
import { findPath, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import { TRIAL_QUESTS } from '../src/progression.ts';
import { quest, reachedAt } from '../src/quests.ts';
import { sectorPointInSpace, sectorRect, spawnArea, spawnRouteLegs } from '../src/sector.ts';
import type { MonsterSpawn, Sector } from '../src/sector.ts';
import { thingChanges } from '../src/things.ts';
import { OUTDOOR_SPACE_ID, buildWorld, doorContains, neighborSectors, resolveDoor, sectorAt } from '../src/world.ts';
import type { Space } from '../src/world.ts';
import { SPRING_BUILT } from './support/committedQuests.ts';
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

/** Whether a dreamer standing at `start` in the room `name` walks, round whatever blocks and `step` meters at a time, to a point `arrived` accepts. */
function walksInRoom(name: string, start: Point, arrived: (point: Point) => boolean, step = 0.1): boolean {
  const space = world.spaces.get(name)!;
  const collision = buildSpaceCollision(space, bundledModelRegistry());
  const npcs = npcsInWalk(space);
  const key = (point: Point): string => `${Math.round((point.x - start.x) / step)},${Math.round((point.z - start.z) / step)}`;
  const seen = new Set([key(start)]);
  const queue = [start];
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    if (arrived(at)) return true;
    for (const [dx, dz] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
      [step, step],
      [step, -step],
      [-step, step],
      [-step, -step],
    ] as const) {
      const next = { x: at.x + dx, z: at.z + dz };
      if (seen.has(key(next))) continue;
      seen.add(key(next));
      if (canStand(collision, next, npcs) && isLegalMove(collision, at, next, SOMNIO_CONSTANTS.playerSlimRadius, npcs)) queue.push(next);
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
    sky: sector.sky,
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

/** How deep two convex outlines cut into each other, the least of any way across them; 0 or below where they stand apart. */
function crossing(one: readonly Point[], other: readonly Point[]): number {
  return Math.min(
    ...[one, other].flatMap((outline) =>
      outline.map((from, index) => {
        const to = outline[(index + 1) % outline.length]!;
        const across = (point: Point): number => ((to.x - from.x) * point.z - (to.z - from.z) * point.x) / distance(from, to);
        const [mine, theirs] = [one.map(across), other.map(across)];
        return Math.min(Math.max(...mine), Math.max(...theirs)) - Math.max(Math.min(...mine), Math.min(...theirs));
      }),
    ),
  );
}

describe('the committed world', () => {
  it('is twenty-seven outdoor lands and thirty-six interiors, each holding what it was authored with', () => {
    expect(Object.fromEntries(sectors.map((sector) => [sector.name, contents(sector)]))).toEqual({
      AestasHeart: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 204.8 },
        backgroundMaterialId: 'white-sand',
        counts: { placements: 119, blockers: 9, doors: 0, npcs: 1, monsterSpawns: 3, marks: 9 },
        doors: {},
        npcs: { litora: 'litora' },
      },
      AutumnWood: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: -81.92, z: -40.96 },
        backgroundMaterialId: 'leaf-litter',
        counts: { placements: 259, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 3, marks: 3 },
        doors: {},
        npcs: {},
      },
      BeeFields: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 81.92, z: 0 },
        backgroundMaterialId: 'clover-meadow',
        counts: { placements: 121, blockers: 0, doors: 0, npcs: 1, monsterSpawns: 7, marks: 17 },
        doors: {},
        npcs: { mellita: 'dreamer-vigils' },
      },
      BlossomMeadow: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 0 },
        backgroundMaterialId: 'petal-meadow',
        counts: { placements: 135, blockers: 6, doors: 0, npcs: 1, monsterSpawns: 5, marks: 22 },
        doors: {},
        npcs: { verna: 'dreamer-vigils' },
      },
      BlossomWood: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 81.92, z: 40.96 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 215, blockers: 23, doors: 0, npcs: 1, monsterSpawns: 6, marks: 98 },
        doors: {},
        npcs: { lupinus: 'lupinus' },
      },
      Bridgewrights: {
        kind: 'interior',
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 16, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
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
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 22, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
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
        counts: { placements: 80, blockers: 6, doors: 0, npcs: 1, monsterSpawns: 11, marks: 7 },
        doors: {},
        npcs: { harena: 'dreamer-lumina' },
      },
      DrownedNave: {
        kind: 'interior',
        size: { width: 14.08, depth: 8.96 },
        brightness: 100,
        backgroundMaterialId: 'drowned-water',
        counts: { placements: 53, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 3, marks: 2 },
        doors: { exit: 'SunkenTemple/to-drownednave' },
        npcs: {},
      },
      EarlySummer: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 40.96 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 183, blockers: 5, doors: 0, npcs: 1, monsterSpawns: 12, marks: 5 },
        doors: {},
        npcs: { faenia: 'dreamer-vigils' },
      },
      EdariaArena: {
        kind: 'interior',
        size: { width: 11.2, depth: 11.2 },
        sky: true,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 16, blockers: 4, doors: 1, npcs: 0, monsterSpawns: 1, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariaarena' },
        npcs: {},
      },
      EdariaDomedHouse: {
        kind: 'interior',
        size: { width: 5.12, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'clay-paving',
        counts: { placements: 11, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariadomedhouse' },
        npcs: {},
      },
      EdariaFighterHall: {
        kind: 'interior',
        size: { width: 8.96, depth: 7.84 },
        brightness: 100,
        backgroundMaterialId: 'nave-paving',
        counts: { placements: 20, blockers: 25, doors: 1, npcs: 3, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariafighterhall' },
        npcs: { pugnax: 'fighter-master', tiro: 'dreamer-lumina', moles: 'dreamer-sopors' },
      },
      EdariaHealerHall: {
        kind: 'interior',
        size: { width: 11.9, depth: 7.2 },
        brightness: 100,
        backgroundMaterialId: 'nave-paving',
        counts: { placements: 32, blockers: 23, doors: 1, npcs: 2, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariahealerhall' },
        npcs: { sana: 'healer-master', lenis: 'dreamer-sopors' },
      },
      EdariaInn: {
        kind: 'interior',
        size: { width: 10.9, depth: 7.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 42, blockers: 1, doors: 1, npcs: 3, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariainn' },
        npcs: { quieta: 'innkeeper', casus: 'dreamer-vigils', vesper: 'dreamer-umbrae' },
      },
      EdariaLibrary: {
        kind: 'interior',
        size: { width: 9.6, depth: 7.2 },
        brightness: 90,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 33, blockers: 0, doors: 1, npcs: 3, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edarialibrary' },
        npcs: { libus: 'libus', pagina: 'dreamer-lumina', tomus: 'dreamer-sopors' },
      },
      EdariaMysticTower: {
        kind: 'interior',
        size: { width: 6.4, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'stone-arena',
        counts: { placements: 18, blockers: 32, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariamystictower' },
        npcs: { tacita: 'mystic-master' },
      },
      EdariaNarrowHouse: {
        kind: 'interior',
        size: { width: 3.84, depth: 7.68 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 21, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edarianarrowhouse' },
        npcs: {},
      },
      EdariaPointedHouse: {
        kind: 'interior',
        size: { width: 3.84, depth: 5.12 },
        brightness: 82,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 11, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariapointedhouse' },
        npcs: {},
      },
      EdariaRedHouse: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 20, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariaredhouse' },
        npcs: {},
      },
      EdariaShop: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 21, blockers: 0, doors: 1, npcs: 1, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariashop' },
        npcs: { mercus: 'merchant' },
      },
      EdariaSquare: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 0 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 181, blockers: 0, doors: 12, npcs: 14, monsterSpawns: 0, marks: 49 },
        doors: {
          'to-edarialibrary': 'EdariaLibrary/exit',
          'to-edariaarena': 'EdariaArena/exit',
          'to-edariashop': 'EdariaShop/exit',
          'to-edariainn': 'EdariaInn/exit',
          'to-edariafighterhall': 'EdariaFighterHall/exit',
          'to-edariahealerhall': 'EdariaHealerHall/exit',
          'to-edariamystictower': 'EdariaMysticTower/exit',
          'to-edariaredhouse': 'EdariaRedHouse/exit',
          'to-edariadomedhouse': 'EdariaDomedHouse/exit',
          'to-edariapointedhouse': 'EdariaPointedHouse/exit',
          'to-edariaturfhouse': 'EdariaTurfHouse/exit',
          'to-edarianarrowhouse': 'EdariaNarrowHouse/exit',
        },
        npcs: {
          oriens: 'dreamer-vigils',
          unda: 'dreamer-lumina',
          nuntius: 'dreamer-umbrae',
          lapis: 'dreamer-sopors',
          novus: 'dreamer-vigils',
          nundinus: 'dreamer-vigils',
          fimbria: 'dreamer-umbrae',
          incus: 'dreamer-sopors',
          ampulla: 'dreamer-lumina',
          clamor: 'dreamer-sopors',
          imago: 'dreamer-vigils',
          radix: 'dreamer-umbrae',
          meridia: 'dreamer-lumina',
          pertinax: 'dreamer-umbrae',
        },
      },
      EdariaTurfHouse: {
        kind: 'interior',
        size: { width: 6.4, depth: 5.12 },
        brightness: 95,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 14, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'EdariaSquare/to-edariaturfhouse' },
        npcs: {},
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
        npcs: { memor: 'memor' },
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
        backgroundMaterialId: 'clover-meadow',
        counts: { placements: 130, blockers: 40, doors: 1, npcs: 1, monsterSpawns: 8, marks: 47 },
        doors: { mound: 'HiveCombs/exit' },
        npcs: { lentus: 'dreamer-sopors' },
      },
      HiveCombs: {
        kind: 'interior',
        size: { width: 15.36, depth: 10.24 },
        brightness: 60,
        backgroundMaterialId: 'honeycomb-wax',
        counts: { placements: 194, blockers: 0, doors: 2, npcs: 0, monsterSpawns: 4, marks: 0 },
        doors: { royal: 'QueensCell/exit', exit: 'Hive/mound' },
        npcs: {},
      },
      HoneyLoft: {
        kind: 'interior',
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 23, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'Orchards/to-honeyloft' },
        npcs: {},
      },
      HornWatch: {
        kind: 'interior',
        size: { width: 5.76, depth: 4.8 },
        brightness: 100,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 18, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-hornwatch' },
        npcs: {},
      },
      Jungle: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 204.8, z: 0 },
        backgroundMaterialId: 'jungle-floor',
        counts: { placements: 221, blockers: 31, doors: 0, npcs: 1, monsterSpawns: 8, marks: 27 },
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
        counts: { placements: 173, blockers: 5, doors: 1, npcs: 1, monsterSpawns: 5, marks: 17 },
        doors: { 'to-gnawedhall': 'GnawedHall/exit' },
        npcs: { domitor: 'domitor' },
      },
      NetMenders: {
        kind: 'interior',
        size: { width: 5.12, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 19, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-netmenders' },
        npcs: {},
      },
      NorthMeadow: {
        kind: 'outdoor',
        size: { width: 30.72, depth: 30.72 },
        origin: { x: 5.12, z: -30.72 },
        backgroundMaterialId: 'grass-meadow',
        counts: { placements: 62, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 1, marks: 4 },
        doors: {},
        npcs: {},
      },
      NorthWood: {
        kind: 'outdoor',
        size: { width: 30.72, depth: 30.72 },
        origin: { x: 5.12, z: -61.44 },
        backgroundMaterialId: 'forest-floor',
        counts: { placements: 146, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 2, marks: 6 },
        doors: {},
        npcs: {},
      },
      Oasis: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 122.88 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 128, blockers: 21, doors: 4, npcs: 1, monsterSpawns: 4, marks: 18 },
        doors: { 'to-caravanserai': 'Caravanserai/exit', 'to-datestore': 'DateStore/exit', 'to-lamploft': 'LampLoft/exit', 'to-waterhouse': 'WaterHouse/exit' },
        npcs: { fontana: 'fontana' },
      },
      Orchards: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 122.88, z: 0 },
        backgroundMaterialId: 'orchard-grass',
        counts: { placements: 169, blockers: 6, doors: 3, npcs: 2, monsterSpawns: 3, marks: 33 },
        doors: { 'to-combdrying': 'CombDrying/exit', 'to-honeyloft': 'HoneyLoft/exit', 'to-pomariaspress': 'PomariasPress/exit' },
        npcs: { pomaria: 'pomaria', sarcina: 'sarcina' },
      },
      OvergrownRuin: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 163.84, z: 0 },
        backgroundMaterialId: 'ruin-moss',
        counts: { placements: 154, blockers: 14, doors: 0, npcs: 1, monsterSpawns: 9, marks: 29 },
        doors: {},
        npcs: { vetus: 'dreamer-umbrae' },
      },
      PirateShore: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 0, z: 204.8 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 107, blockers: 21, doors: 2, npcs: 1, monsterSpawns: 7, marks: 7 },
        doors: { 'to-wreckshold': 'WrecksHold/exit', 'to-wreckershut': 'WreckersHut/exit' },
        npcs: { nauta: 'dreamer-vigils' },
      },
      PomariasPress: {
        kind: 'interior',
        size: { width: 8.96, depth: 6.4 },
        brightness: 100,
        backgroundMaterialId: 'wood-warm',
        counts: { placements: 28, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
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
        size: { width: 6.4, depth: 5.12 },
        brightness: 100,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 20, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-reedcradle' },
        npcs: {},
      },
      RushWeavers: {
        kind: 'interior',
        size: { width: 5.76, depth: 7.2 },
        brightness: 95,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 24, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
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
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 27, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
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
        backgroundMaterialId: 'thaw-meadow',
        counts: { placements: 60, blockers: 74, doors: 0, npcs: 1, monsterSpawns: 13, marks: 20 },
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
        backgroundMaterialId: 'troll-moss',
        counts: { placements: 62, blockers: 87, doors: 7, npcs: 1, monsterSpawns: 8, marks: 24 },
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
        brightness: 92,
        backgroundMaterialId: 'trodden-clay',
        counts: { placements: 39, blockers: 0, doors: 1, npcs: 0, monsterSpawns: 0, marks: 0 },
        doors: { exit: 'TrollVillage/to-twobridges' },
        npcs: {},
      },
      VersHeart: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 204.8, z: -40.96 },
        backgroundMaterialId: 'jungle-floor',
        counts: { placements: 162, blockers: 36, doors: 0, npcs: 1, monsterSpawns: 3, marks: 4 },
        doors: {},
        npcs: { custos: 'custos' },
      },
      Wastes: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: 40.96, z: 163.84 },
        backgroundMaterialId: 'pale-sand',
        counts: { placements: 116, blockers: 7, doors: 0, npcs: 1, monsterSpawns: 10, marks: 9 },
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
        counts: { placements: 58, blockers: 0, doors: 0, npcs: 0, monsterSpawns: 1, marks: 3 },
        doors: {},
        npcs: {},
      },
      WheatFields: {
        kind: 'outdoor',
        size: { width: 40.96, depth: 40.96 },
        origin: { x: -40.96, z: 81.92 },
        backgroundMaterialId: 'stubble',
        counts: { placements: 280, blockers: 5, doors: 1, npcs: 1, monsterSpawns: 7, marks: 9 },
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

  it('gives everyone and everything that offers a service theirs, and the inn a spawn to wake at', () => {
    const services = sectors.flatMap((sector) => [
      ...sector.npcs.flatMap((npc) => (npc.service === undefined ? [] : [[`${sector.name}/${npc.id}`, npc.service]])),
      ...sector.fixtures.map((fixture) => [`${sector.name}/${fixture.placement}`, fixture.service]),
    ]);
    expect(Object.fromEntries(services)).toEqual({
      'Caravanserai/viator': 'shopkeeper',
      'EdariaFighterHall/pugnax': 'fighterMaster',
      'EdariaHealerHall/sana': 'healerMaster',
      'EdariaInn/chest-1': 'chest',
      'EdariaMysticTower/tacita': 'mysticMaster',
      'EdariaShop/mercus': 'shopkeeper',
      'EdariaSquare/incus': 'smith',
      'EdariaSquare/notice-board-1': 'bountyBoard',
      'EdariaSquare/nundinus': 'market',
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

  /**
   * Whoever walks through a door keeps their heading, so its counterpart faces the opposite way. A room's doors
   * face along the axes, so what holds this outdoors stands in quarter turns.
   */
  it('keeps the heading of whoever walks through a door', () => {
    const turning = sectors.flatMap((sector) =>
      sector.doors.flatMap((door) => {
        const target = byName.get(door.target.sector)!;
        const counterpart = target.doors.find(({ id }) => id === door.target.door)!;
        const [out, back] = [resolveDoor(sector, door, bundledModelRegistry())!, resolveDoor(target, counterpart, bundledModelRegistry())!];
        return Math.abs(angularDistance(out.facing, back.facing)) === 180 ? [] : [`${sector.name}/${door.id}`];
      }),
    );
    expect(turning).toEqual([]);
  });

  /** The camera looks down from the south-east, so a door in a house's north or west wall would show a player its back alone. */
  it('turns every outdoor door to the south or the east, toward the camera', () => {
    const away = sectors
      .filter(({ kind }) => kind === 'outdoor')
      .flatMap((sector) =>
        sector.doors.map((door) => ({ door: `${sector.name}/${door.id}`, facing: resolveDoor(sector, door, bundledModelRegistry())!.facing })),
      )
      .filter(({ facing }) => facing !== 0 && facing !== 90);
    expect(away).toEqual([]);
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

  /** By id, since two rows may draw one model: a row no sector places, and nothing in play turns another into, asks the pack for a model nobody sees. */
  it('uses every object model the registry holds somewhere', () => {
    const placed = sectors.flatMap(({ placements }) => placements.map(({ modelId }) => modelId));
    const done = sectors.flatMap(({ things }) => things.flatMap(thingChanges).map(({ doneModelId }) => doneModelId));
    const fought = sectors.flatMap(({ monsterSpawns }) =>
      monsterSpawns.flatMap(({ kind }) => {
        const { charge, buds } = rotationMoves(kind) ?? {};
        return [...(charge === undefined ? [] : [charge.rocks.cracked, charge.rocks.down]), ...(buds === undefined ? [] : [BUD_MODEL_ID])];
      }),
    );
    const { objectModels } = bundledModelRegistry();
    const slept = objectModels.flatMap(({ id, drawn }) => (drawn !== undefined && placed.includes(id) ? [drawn.as] : []));
    const used = new Set<string>([...placed, ...done, ...fought, ...slept]);
    expect(objectModels.flatMap(({ id }) => (used.has(id) ? [] : [id]))).toEqual([]);
  });

  /** The camera looks in over the low front walls, and the door is a threshold of the room's wall set in a gap in them. */
  it.each(['GraveyardBurialChamber', 'GraveyardCrypt'])('walls %s on all four sides with a gap at its door', (name) => {
    const room = byName.get(name)!;
    const { width, depth } = room.size;
    const door = room.placements.find((placement) => placement.id === room.doors[0]!.placement)!;
    expect(door.modelId).toBe('stone-room-threshold');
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

  /**
   * The rooms of Edaria's big houses have two models for their walls, the back and the front the camera looks in over,
   * and the door is the front's.
   */
  it.each(['EdariaArena', 'EdariaFighterHall', 'EdariaHealerHall', 'EdariaInn', 'EdariaLibrary', 'EdariaMysticTower', 'EdariaShop'])(
    'walls %s with the back and the front of its house, its door in the front',
    (name) => {
      const room = byName.get(name)!;
      const front = room.placements.find((placement) => placement.id === room.doors[0]!.placement)!.modelId;
      expect(front).toMatch(/-front$/);
      expect(room.placements.filter(({ modelId }) => modelId === front.replace(/-front$/, '-back'))).toHaveLength(1);
    },
  );

  /**
   * A room's edge stops a dreamer whether they see a wall there or not, so wherever they come up to it a wall stands
   * within a hand's breadth. The Arena's stands begin right at its edge, which blocks for them.
   */
  it.each(['EdariaFighterHall', 'EdariaHealerHall', 'EdariaInn', 'EdariaLibrary', 'EdariaMysticTower', 'EdariaShop'])(
    'closes %s with the walls of its house wherever a dreamer comes up to its edge but at its door',
    (name) => {
      const registry = bundledModelRegistry();
      const room = byName.get(name)!;
      const { width, depth } = room.size;
      const walled = (point: Point): boolean =>
        room.placements.some((placement) =>
          objectModel(registry, placement.modelId)!.colliders.some((outline) => distanceToShape(worldToModel(placement, point), outlineShape(outline)) <= 0.1),
        ) ||
        room.blockers.some(({ x, z, width, depth, yaw }) => {
          const middle = { x: x + width / 2, z: z + depth / 2, yaw };
          return distanceToRect(worldToModel(middle, point), { x: -width / 2, z: -depth / 2, width, depth }) <= 0.1;
        });
      const { doorway, arrival } = resolveDoor(room, room.doors[0]!, registry)!;
      const gap = objectModel(registry, room.placements.find(({ id }) => id === room.doors[0]!.placement)!.modelId)!.doors[0]!.width;
      const open = new Set<string>();
      walksInRoom(name, arrival, (at) => {
        for (const edge of [
          { x: 0, z: at.z },
          { x: width, z: at.z },
          { x: at.x, z: 0 },
          { x: at.x, z: depth },
        ]) {
          if (distance(at, edge) > SOMNIO_CONSTANTS.playerSlimRadius + 0.1 || distance(edge, doorway) < gap / 2) continue;
          if (!walled(edge)) open.add(`${edge.x.toFixed(1)}, ${edge.z.toFixed(1)}`);
        }
        return false;
      });
      expect([...open]).toEqual([]);
    },
  );

  /** A dreamer told to be shut in wakes at the starter spawn instead, so nobody may be who walked there. */
  it.each(sectors.filter(({ kind }) => kind === 'interior').map(({ name }) => name))(
    'takes nobody for shut in who walked to where they stand in %s',
    (name) => {
      const space = world.spaces.get(name)!;
      const collision = buildSpaceCollision(space, bundledModelRegistry());
      const npcs = npcsInWalk(space);
      const { arrival } = resolveDoor(byName.get(name)!, byName.get(name)!.doors[0]!, bundledModelRegistry())!;
      const shutIn: string[] = [];
      let spots = 0;
      walksInRoom(name, arrival, (at) => {
        spots += 1;
        if (!hasWayOut(collision, at, npcs)) shutIn.push(`${at.x.toFixed(2)}, ${at.z.toFixed(2)}`);
        return false;
      });
      expect(spots).toBeGreaterThan(200);
      expect(shutIn).toEqual([]);
    },
  );

  /** A dreamer saved in a room wakes where they stood if a body has a way out there, whatever the room has become since, and must be able to leave. */
  it.each(sectors.filter(({ name, kind }) => kind === 'interior' && name.startsWith('Edaria')).map(({ name }) => name))(
    'shuts nobody in who stands anywhere in %s',
    (name) => {
      const room = byName.get(name)!;
      const space = world.spaces.get(name)!;
      const collision = buildSpaceCollision(space, bundledModelRegistry());
      const npcs = npcsInWalk(space);
      const { arrival, doorway } = resolveDoor(room, room.doors[0]!, bundledModelRegistry())!;
      // The Fighters' towers stand further out than the door between them, and nobody stands before it from within.
      const outside = (at: Point): boolean => at.z > doorway.z && Math.abs(at.x - doorway.x) < 1;
      const step = 0.05;
      const reached = new Set<string>();
      walksInRoom(
        name,
        arrival,
        (at) => {
          reached.add(`${Math.round((at.x - arrival.x) / step)},${Math.round((at.z - arrival.z) / step)}`);
          return false;
        },
        step,
      );
      // The steps above miss a gap a body goes through on one line alone, which the search of a tapped walk takes.
      const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, room))] };
      const leaves = (at: Point): boolean => findPath(grid, at, arrival, npcs, new Set()).reached;
      const shutIn: string[] = [];
      for (let column = Math.ceil(-arrival.x / step); column <= (room.size.width - arrival.x) / step; column += 1) {
        for (let row = Math.ceil(-arrival.z / step); row <= (room.size.depth - arrival.z) / step; row += 1) {
          const at = { x: arrival.x + column * step, z: arrival.z + row * step };
          if (!reached.has(`${column},${row}`) && !outside(at) && hasWayOut(collision, at, npcs) && !leaves(at))
            shutIn.push(`${at.x.toFixed(2)}, ${at.z.toFixed(2)}`);
        }
      }
      expect(shutIn).toEqual([]);
    },
  );

  /** The walls of such a room are one model or two, whose colliders its furniture has to keep off as well. A round body's corner may reach 2 cm into its neighbor's. */
  it("sets no two pieces that stand on the floor of a house of spring's outposts or of Edaria into each other", () => {
    const registry = bundledModelRegistry();
    const rooms = sectors.filter(({ placements }) => placements.some(({ modelId }) => /-(room|back|front)$/.test(modelId)));
    expect(rooms).toHaveLength(22);
    const crossed = rooms.flatMap((room) => {
      const standing = room.placements
        .filter(({ elevation }) => elevation === 0)
        .map((placement) => ({
          id: placement.id,
          // A shell comes in two halves, whose walls end in each other's corner posts.
          half: /-(back|front)$/.test(placement.modelId),
          outlines: objectModel(registry, placement.modelId)!.colliders.map(({ corners }) => corners.map(([x, z]) => modelToWorld(placement, { x, z }))),
        }));
      return standing.flatMap((one, index) =>
        standing
          .slice(index + 1)
          .filter((other) => !(one.half && other.half) && one.outlines.some((mine) => other.outlines.some((theirs) => crossing(mine, theirs) > 0.02)))
          .map((other) => `${room.name}: ${one.id} and ${other.id}`),
      );
    });
    expect(crossed).toEqual([]);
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

  it('lets a dreamer walk up to the chest at the inn, from its door and from where they wake', () => {
    const inn = byName.get('EdariaInn')!;
    const chest = inn.placements.find(({ id }) => id === inn.fixtures[0]!.placement)!;
    const { arrival } = resolveDoor(inn, inn.doors[0]!, bundledModelRegistry())!;
    for (const start of [arrival, inn.spawn!]) expect(walksInRoom('EdariaInn', start, (at) => distance(at, chest) <= 1)).toBe(true);
  });

  /** A new dreamer joins at the starter spawn, and whoever stands within speaking distance of it would greet every one as they arrive. */
  it('starts a fresh dreamer beyond the speaking distance of everyone in the Library', () => {
    const library = byName.get('EdariaLibrary')!;
    expect(library.npcs.filter((npc) => distance(library.spawn!, npc) <= SOMNIO_CONSTANTS.speakingDistance)).toEqual([]);
  });

  /** East of the white line across its floor a dreamer stands beyond the notice of a ghost at rest in its spawn area. */
  it("keeps the ground behind the Arena's white line out of every ghost's notice", () => {
    const arena = byName.get('EdariaArena')!;
    const line = 7.95;
    for (const spawn of arena.monsterSpawns) {
      const area = spawnArea(arena, spawn);
      expect(line - SOMNIO_CONSTANTS.playerRadius - (area.x + area.width)).toBeGreaterThan(monsterKind(spawn.kind).aggroRadius);
    }
    expect(resolveDoor(arena, arena.doors[0]!, bundledModelRegistry())!.arrival.x).toBeGreaterThan(line);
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
    const path = findPath(grid, from, crypt.arrival, npcsInWalk(outdoors), new Set());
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
    const path = findPath(grid, from, beforeMemor, npcsInWalk(outdoors), new Set());
    expect(distance(path.waypoints.at(-1) ?? from, beforeMemor)).toBeLessThan(0.01);
  });

  /** The points a dreamer can stand on of the edges the land shares, by neighbor: a hedge or a wall along one leaves none there. */
  const crossingPoints = (outdoors: Space<Sector>, land: Sector): [string, Point[]][] => {
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const npcs = npcsInWalk(outdoors);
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

  /** A dreamer crossing into a land stands beyond the notice of every nightmare at rest in its spawn area. */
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
  ])('keeps every nightmare of %s beyond notice of the edges it shares', (name) => {
    const land = byName.get(name)!;
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const crossings = crossingPoints(outdoors, land);
    for (const spawn of land.monsterSpawns) {
      const area = spawnArea(land, spawn);
      const notice = noticeOf(spawn);
      for (const [neighbor, points] of crossings)
        expect(Math.min(...points.map((point) => distanceToRect(point, area))), `${spawn.id} by ${neighbor}`).toBeGreaterThan(notice);
    }
  });

  /** An arch narrows toward its crown, and so does a dreamer's head. */
  it("lets a dreamer in and out through each arch of the caravanserai's arcade, on both its open sides", () => {
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const npcs = npcsInWalk(outdoors);
    const oasis = byName.get('Oasis')!;
    const arcade = oasis.placements.find(({ modelId }) => modelId === 'caravanserai')!;
    const at = (x: number, z: number): Point => sectorPointInSpace(oasis, modelToWorld(arcade, { x, z }));
    // The middle of each arch on the ground, a step before it and one behind it.
    const arches = [{ out: at(2.3, 1.9), under: at(2.3, 0.6) }, ...[-1.61, -0.49, 0.63].map((z) => ({ out: at(3.7, z), under: at(2.4, z) }))];
    for (const { out, under } of arches) {
      expect(canStand(collision, under, npcs)).toBe(true);
      for (const [from, to] of [
        [out, under],
        [under, out],
      ] as const)
        expect(resolveMove(collision, from, to, SOMNIO_CONSTANTS.playerSlimRadius, npcs, [])).toEqual({
          position: expect.toSatisfy((end: Point) => distance(end, to) < 1e-6),
          blocked: false,
        });
    }
  });

  /** The hedge stands inside Early Summer, so whoever walks up to it from the Blossom Meadow is on her ground already, with the hedge between them and the way back round. */
  it("keeps every nightmare of Early Summer beyond notice of the ground before the Blossom Meadow's hedge", () => {
    const land = byName.get('EarlySummer')!;
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const npcs = npcsInWalk(outdoors);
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

  /**
   * Whoever stands at a trial's place is left in peace, and so is whoever comes to it from the place before, or to
   * the first from its land's road, from where the walk enters the place's land.
   */
  it('keeps every nightmare beyond notice of the places a trial sends a dreamer to and of the way in to each', () => {
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, bundledModelRegistry());
    const grid = { collision, rasters: outdoors.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) };
    const spawns = outdoors.sectors.flatMap((land) =>
      land.monsterSpawns.map((spawn) => {
        const [area, round] = [spawnArea(land, spawn), spawnRouteLegs(land, spawn).flat()];
        const off = (point: Point): number => Math.min(distanceToRect(point, area), round.length === 0 ? Infinity : nearestOnLine(round, point));
        return { id: `${land.name} ${spawn.id}`, off, notice: noticeOf(spawn) };
      }),
    );
    const trials = Object.values(TRIAL_QUESTS).map((id) =>
      quest(id).objectives.flatMap((objective) =>
        (objective.kind === 'reach' || objective.kind === 'stay') && objective.place !== undefined
          ? [{ land: byName.get(objective.sector)!, radius: objective.place.radius, point: sectorPointInSpace(byName.get(objective.sector)!, objective.place) }]
          : [],
      ),
    );
    expect(trials.flat()).not.toEqual([]);
    const noticed = trials.flatMap((places) =>
      places.flatMap(({ land, radius, point }, index) => {
        const roads = routes([land]).filter(({ id }) => id.startsWith('gen-road-'));
        const from = places[index - 1]?.point ?? roads.flatMap(({ points }) => points).toSorted((a, b) => distance(a, point) - distance(b, point))[0]!;
        const path = findPath(grid, from, point, npcsInWalk(outdoors), new Set());
        expect(path.reached).toBe(true);
        const way = path.waypoints.flatMap((to, leg) => alongLeg(path.waypoints[leg - 1] ?? from, to)).filter((at) => rectContains(sectorRect(land), at));
        return spawns.flatMap(({ id, off, notice }) => [
          ...(off(point) - radius - EDGE_TOLERANCE > notice ? [] : [`${id} by the place in ${land.name}`]),
          ...(Math.min(...way.map(off)) > notice ? [] : [`${id} by the way in to the place in ${land.name}`]),
        ]);
      }),
    );
    expect(noticed).toEqual([]);
  });

  /** The road is safe for whoever stays on it, by day and by night. */
  it.each([
    ...SPRING_BUILT,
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
  ])('keeps every nightmare of %s beyond notice of the roads and trails, a roamer from its whole round', (name) => {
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
  });

  /** Only the Blossom Meadow, a newcomer's land, and Ver's Heart, whose boss it is, go without. */
  it("keeps a named elite in each of spring's other lands", () => {
    const lands = SPRING_BUILT.filter((name) => !['BlossomMeadow', 'VersHeart'].includes(name));
    expect(lands.filter((name) => !byName.get(name)!.monsterSpawns.some(({ named }) => named !== undefined))).toEqual([]);
  });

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
      const path = findPath(grid, from, sectorPointInSpace(byName.get(objective.sector)!, objective.place), npcsInWalk(outdoors), new Set());
      const end = path.waypoints.at(-1) ?? from;
      expect(reachedAt(objective, sectorAt(outdoors, end)!, end), objective.sector).toBe(true);
    }
  });

  /** Her hints name a place by what lies there: fallen petals, tall clover, old stumps. */
  it("lays what Tacita speaks of at every place of the Mystic's trial", () => {
    const named: Record<string, string> = { BlossomMeadow: 'petal-drift-', BeeFields: 'tall-clover-', BlossomWood: 'wood-stump-' };
    const lying = quest('mystic-trial').objectives.map((objective) => {
      if (objective.kind !== 'reach' || objective.place === undefined) throw new Error('the Mystic trial is no longer a round of places');
      const { sector, place } = objective;
      const there = byName
        .get(sector)!
        .placements.filter(({ modelId, x, z }) => modelId.startsWith(named[sector]!) && distance({ x, z }, place) <= place.radius);
      return [sector, there.length > 0];
    });
    expect(lying).toEqual(Object.keys(named).map((sector) => [sector, true]));
  });

  /** A dreamer on foot, who can stand anywhere the town's wall does not close, may leave it through a gate alone. */
  describe("the town's wall", () => {
    const registry = bundledModelRegistry();
    const square = byName.get('EdariaSquare')!;
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(outdoors, registry);
    const npcs = npcsInWalk(outdoors);
    const { width, depth } = square.size;
    const from = resolveDoor(
      square,
      square.doors.find((door) => door.id === 'to-edarialibrary')!,
      registry,
    )!.arrival;
    const step = 0.16;
    const key = (point: Point): string => `${Math.round(point.x / step)},${Math.round(point.z / step)}`;
    /** Every point of a grid a walk from the Library's door comes to inside the town, and each it steps over the edge at. */
    const walked = new Map([[key(from), from]]);
    const out: Point[] = [];
    for (const at of walked.values()) {
      for (const [dx, dz] of [
        [step, 0],
        [-step, 0],
        [0, step],
        [0, -step],
      ] as const) {
        const next = { x: at.x + dx, z: at.z + dz };
        if (walked.has(key(next)) || !canStand(collision, next, npcs) || !isLegalMove(collision, at, next, SOMNIO_CONSTANTS.playerSlimRadius, npcs)) continue;
        if (rectContains({ x: 0, z: 0, width, depth }, next)) walked.set(key(next), next);
        else out.push(next);
      }
    }
    const reached = (point: Point, within: number): boolean => [...walked.values()].some((at) => distance(at, point) <= within);

    it('lets no walk out but through its four gates', () => {
      const gates = [
        { x: width / 2, z: 0 },
        { x: width / 2, z: depth },
        { x: 0, z: depth / 2 },
        { x: width, z: depth / 2 },
      ];
      // Half of a gate's 4.6 m between its piers.
      expect(out.filter((point) => gates.every((gate) => distance(gate, point) > 2.3))).toEqual([]);
      for (const gate of gates)
        expect(
          out.some((point) => distance(gate, point) < 1),
          JSON.stringify(gate),
        ).toBe(true);
    });

    it("leads from the Library's door to every other door, everyone who stands there, and the bounty board", () => {
      const unreached = [
        ...square.doors.filter((door) => !reached(resolveDoor(square, door, registry)!.arrival, step)).map(({ id }) => id),
        ...square.npcs.filter((npc) => !reached(npc, 1)).map(({ id }) => id),
        ...square.fixtures
          .filter(
            ({ placement }) =>
              !reached(
                square.placements.find(({ id }) => id === placement)!,
                1,
              ),
          )
          .map(({ id }) => id),
      ];
      expect(unreached).toEqual([]);
    });
  });

  /** Every dreamer the world shows in a people's body is dressed alike with no other, in whatever order the pieces are listed, and nobody in the town wears a role's set. */
  it('dresses no two NPCs alike, and nobody in Edaria in a set piece', () => {
    const looks = sectors.flatMap((sector) =>
      sector.npcs.flatMap((npc) =>
        npc.outfit === undefined
          ? []
          : [
              npc.outfit
                .map((piece) => [piece.slot, piece.wearId ?? piece.baseId, piece.tier].join(':'))
                .toSorted()
                .join(' '),
            ],
      ),
    );
    expect(new Set(looks).size).toBe(looks.length);
    const registry = bundledModelRegistry();
    const townsfolk = sectors
      .filter(({ name }) => name.startsWith('Edaria'))
      .flatMap(({ npcs }) => npcs)
      .filter((npc) => bodyPeople(registry, npc.characterModelId) !== undefined);
    expect(townsfolk).toHaveLength(21);
    expect(new Set(townsfolk.map((npc) => bodyPeople(registry, npc.characterModelId)))).toEqual(new Set(PEOPLES));
    for (const npc of townsfolk) {
      expect(npc.outfit?.length, npc.id).toBeGreaterThan(0);
      for (const piece of npc.outfit ?? []) expect(piece.line, npc.id).toBeUndefined();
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
