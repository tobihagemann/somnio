import {
  SOMNIO_CONSTANTS,
  clamp,
  distance,
  fbm,
  hash2,
  hashString,
  isObstacle,
  objectModel,
  rectContains,
  resolveDoor,
  sectorOrigin,
  sectorRect,
  seededSequence,
  seededShuffle,
  smoothstep,
  worldToModel,
} from '@somnio/core';
import type { ModelRegistry, Point, Rect, Transform } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { sampleGroundField } from './groundField';
import type { GroundField } from './groundField';
import { indexTufts } from './grassSpring';
import type { TuftIndex } from './grassSpring';
import { GROUND_MATERIAL_IDS, GROUND_USES, TURF_FLOORS } from './groundMaterials';
import type { GroundGrowth, TURF_GROWTHS } from './groundMaterials';

/**
 * What grows on a sector's ground and never blocks: turf, flower clusters, and pebbles, placed by
 * seed from the sector's name, so every consumer that draws the sector with the same neighbors draws
 * the same scatter. It follows the painted ground's weights and keeps off the doors. The flowers and
 * pebbles keep off the whole footprint of what blocks too. The touching neighbors' doors and placements
 * count as the sector's own do, since nothing confines a placement's footprint to its sector. The turf
 * runs on under what blocks, and its shader leaves out the tufts something lies on (see `turf.ts`).
 */

/** The model scatter places, by registry id: it is measured and has no colliders. */
export const PEBBLE_MODEL_ID = 'pebble';

/** The side of a cell of the jittered grid the flowers and pebbles walk, in meters; tuned in the game. */
const CELL_METERS = 0.42;
/** A single knob over how many flowers and pebbles there are. */
const SCATTER_DENSITY = 1;
const FLOWER_COLORS = [0xfff5ee, 0xffd34d, 0xff8fb1, 0x9db8ff] as const;

/**
 * The turf's own jittered grid: how much a cell measures a side, in meters, and the most cells a side of the
 * sector takes. The editor allows sectors of 512 m, so past 62 m a side the cells grow instead.
 */
const TURF_CELL = { meters: 0.155, most: 400 };
/** The side of the tiles a sector's turf is drawn in, in meters. */
const TURF_TILE_METERS = 8;
/** What the thin patches of turf are looked up by, one for the whole world, so a patch runs on over a border. */
const TURF_PATCH_SEED = 31;

/**
 * How turf gives way to a bank, by the bank's share of the ground: where it begins to thin and where it is
 * gone, how far noise of so many cells a meter moves both, the share past which none grows whatever the noise,
 * and how much shorter it stands the wetter the ground. So a pocket of bank painted in part over a meadow
 * keeps a few low tufts.
 */
const BANK_TURF = { thinsFrom: 0.3, goneBy: 0.8, rag: 0.95, cells: 1.6, most: 0.9, stunting: 0.45 };

/** A tuft's blades, in meters: how high they stand before the tuft's own height, how far out from its root they grow, and how far out they lean. */
export const TURF_BLADES = { count: 6, height: [0.13, 0.27], out: [0.015, 0.0925], lean: [0.0425, 0.1275], width: 0.04 } as const;
/** A clump of wheat's stalks, as a tuft's blades, `height` being an ear's tip and `ear` how long and how wide the ears are. */
export const WHEAT_STALKS = {
  count: 4,
  height: [0.34, 0.42],
  out: [0.02, 0.085],
  lean: [0.02, 0.07],
  width: 0.022,
  ear: { length: 0.14, width: 0.05 },
} as const;
/** A tuft's own height, times its blades'. */
const TUFT_HEIGHTS = { turf: [0.75, 1.25], wheat: [0.88, 1.14] } as const;
/** The most a tuft of turf reaches up from its root, and out from it. */
export const TURF_REACH = { height: TURF_BLADES.height[1] * TUFT_HEIGHTS.turf[1], across: TURF_BLADES.out[1] + TURF_BLADES.lean[1] + TURF_BLADES.width / 2 };
/** The most a clump of wheat does. */
export const WHEAT_REACH = {
  height: WHEAT_STALKS.height[1] * TUFT_HEIGHTS.wheat[1],
  across: WHEAT_STALKS.out[1] + WHEAT_STALKS.lean[1] + WHEAT_STALKS.ear.width / 2,
};

/** How thickly each growth of turf stands, as the share of the grid's cells that take a tuft, and how high, times a tuft's own height. */
const SWARDS: Readonly<Record<(typeof TURF_GROWTHS)[number], { density: number; height: number }>> = {
  grass: { density: 0.97, height: 1 },
  forest: { density: 0.75, height: 1 },
  stubble: { density: 0.73, height: 0.5 },
  wheat: { density: 0.82, height: 1 },
};

/** What a tile's tufts are drawn as: blades, or stalks of wheat with their ears. */
export type TuftKind = keyof typeof TUFT_HEIGHTS;

/** The turf of one tile, ready to upload, in shuffled order, so the first tufts of a tile are an even share of it. */
export interface TurfTile {
  kind: TuftKind;
  /** Each tuft's place, turn, and height, a column-major matrix each. */
  matrices: Float32Array;
  /** The floor each tuft stands on, by its place in `TURF_FLOORS`. */
  floors: Float32Array;
  /** Each tuft's x and z. */
  roots: Float32Array;
  index: TuftIndex;
  /** The box the tufts stand upright in, as its two corners. */
  min: [number, number, number];
  max: [number, number, number];
}

export interface ScatterPebble {
  x: number;
  z: number;
  yaw: number;
}

export interface ScatterFlower {
  x: number;
  z: number;
  color: number;
  height: number;
}

/** The spacing of the points, on one grid of the space, whose lean a plant placed as a model reads. */
export const YIELD_CELL_METERS = 0.2;

export interface Scatter {
  turf: TurfTile[];
  /** The points under the sector's plants that give way (`ObjectModelRule.yields`), absent where none stands. */
  plants?: { roots: Float32Array; index: TuftIndex };
  pebbles: ScatterPebble[];
  flowers: ScatterFlower[];
}

export interface ScatterInputs {
  sector: SectorView;
  /** The sectors touching it, whose placements and doors it keeps off too. */
  neighbors: readonly SectorView[];
  field: GroundField;
  registry: ModelRegistry;
}

interface Obstacle {
  transform: Transform;
  rect: Rect;
}

/** How far scatter keeps from a door's arrival point, so an arriving body is not drawn standing in what grows. */
const ARRIVAL_CLEARANCE = 0.5;
/** The side of the buckets the obstacles and doors are filed in, so a point is tested only against those near it. */
const BUCKET_METERS = 2;

/** The weights' indices of the floors of each growth, as `sampleGroundField` answers them. */
const growing = (growth: GroundGrowth): number[] => GROUND_MATERIAL_IDS.flatMap((id, index) => (GROUND_USES[id].growth === growth ? [index] : []));
const GRASS = growing('grass');
const FOREST = growing('forest');
const LITTER = growing('litter');
const DRY = [...growing('stubble'), ...growing('wheat')];
const PATH = growing('path');
const BARE = growing('bare');
const TRODDEN = [...PATH, ...BARE];
const SODDEN = growing('sodden');
const BANK = growing('bank');
/** Where among the weights each floor that grows turf stands, in `TURF_FLOORS` order. */
const TURF = TURF_FLOORS.map((id) => GROUND_MATERIAL_IDS.indexOf(id));
/** How each floor that grows turf grows it, in `TURF_FLOORS` order. */
const TURF_SWARDS = TURF_FLOORS.map((id) => ({ ...SWARDS[growthOf(id)], kind: growthOf(id) === 'wheat' ? ('wheat' as const) : ('turf' as const) }));

function sum(weights: readonly number[], ids: readonly number[]): number {
  return ids.reduce((total, id) => total + weights[id]!, 0);
}

/** The most any one of the floors at `ids` holds. */
function most(weights: readonly number[], ids: readonly number[]): number {
  return ids.reduce((highest, id) => Math.max(highest, weights[id]!), 0);
}

export function scatterSector(inputs: ScatterInputs): Scatter {
  const { sector, field } = inputs;
  const rect = sectorRect(sector);
  const seed = hashString(sector.name);
  // The footprint is centered on the transform, so half its diagonal reaches every corner at any yaw.
  const obstaclesNear = bucketIndex(blockingObstacles(inputs), rect, (obstacle) => Math.hypot(obstacle.rect.width, obstacle.rect.depth) / 2);
  const doors = [sector, ...inputs.neighbors].flatMap((each) =>
    each.doors.flatMap((door) => {
      const resolved = resolveDoor(each, door, inputs.registry);
      return resolved === undefined ? [] : [resolved];
    }),
  );
  const doorsNear = bucketIndex(doors, rect, (door) => {
    // The trigger as `clear` tests it: grown by the player's radius on every side.
    const r = SOMNIO_CONSTANTS.playerRadius;
    const { x, z, width, depth } = door.trigger;
    const corner = Math.max(
      Math.hypot(x - r, z - r),
      Math.hypot(x + width + r, z - r),
      Math.hypot(x - r, z + depth + r),
      Math.hypot(x + width + r, z + depth + r),
    );
    return Math.max(corner, distance(door.arrival, door.transform) + ARRIVAL_CLEARANCE);
  });
  const offDoors = (point: Point): boolean =>
    !doorsNear(point).some(
      (door) =>
        rectContains(door.trigger, worldToModel(door.transform, point), SOMNIO_CONSTANTS.playerRadius) ||
        Math.hypot(point.x - door.arrival.x, point.z - door.arrival.z) < ARRIVAL_CLEARANCE,
    );
  const clear = (point: Point): boolean =>
    !obstaclesNear(point).some((obstacle) => rectContains(obstacle.rect, worldToModel(obstacle.transform, point))) && offDoors(point);

  const plants = plantPoints(inputs);
  const scatter: Scatter = { turf: growTurf(sector, field, offDoors), ...(plants === undefined ? {} : { plants }), pebbles: [], flowers: [] };
  const columns = Math.floor(rect.width / CELL_METERS);
  const rows = Math.floor(rect.depth / CELL_METERS);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const roll = (n: number): number => hash2(i, j, seed + n * 7919);
      const point = { x: rect.x + (i + roll(0)) * CELL_METERS, z: rect.z + (j + roll(1)) * CELL_METERS };
      const weights = sampleGroundField(field, point.x, point.z);
      // No pebble or flower stands on a path or a bare floor, only toward its feathered edge, and none on a sodden floor, a bank, or their fringe.
      if (most(weights, TRODDEN) > 0.5 || sum(weights, SODDEN) + sum(weights, BANK) > 0.12 || !clear(point)) continue;
      const open = Math.max(0, 1 - (sum(weights, PATH) + sum(weights, BARE))) ** 3;
      const onPathEdge = sum(weights, PATH) > 0.12;
      // Hardly a pebble lies along a path through dry turf.
      const pebbly = sum(weights, DRY) > 0.12 ? 0.026 : 0.22;
      const underTrees = sum(weights, FOREST) + sum(weights, LITTER) > 0.6;
      if ((onPathEdge && roll(5) < SCATTER_DENSITY * pebbly) || (underTrees && roll(5) < SCATTER_DENSITY * 0.03)) {
        scatter.pebbles.push({ ...point, yaw: roll(3) * 360 });
      }
      const clump = 0.35 + 1.3 * fbm(point.x * 0.35, point.z * 0.35, seed + 1);
      if (sum(weights, GRASS) > 0.75 && open > 0.8 && roll(6) < SCATTER_DENSITY * 0.035 * clump) {
        const color = FLOWER_COLORS[Math.floor(roll(7) * FLOWER_COLORS.length)]!;
        const heads = 3 + Math.floor(roll(8) * 3);
        for (let head = 0; head < heads; head += 1) {
          const at = { x: point.x + (roll(9 + head * 3) - 0.5) * 0.35, z: point.z + (roll(10 + head * 3) - 0.5) * 0.35 };
          if (rectContains(rect, at) && clear(at)) scatter.flowers.push({ ...at, color, height: 0.08 + roll(11 + head * 3) * 0.05 });
        }
      }
    }
  }
  return scatter;
}

/**
 * Turf over all the floors that grow it, in tiles, wheat in tiles of its own. It ends where a path or a bare
 * floor holds most of the ground, or sodden floors much of it. It thins by its floor's growth, toward a bank,
 * and in some patches. Each tuft stands on one of the floors painted under it, drawn by their shares, so two
 * turfs mingle where they meet.
 */
function growTurf(sector: SectorView, field: GroundField, offDoors: (point: Point) => boolean): TurfTile[] {
  if (!field.materials.some((id) => TURF_FLOORS.includes(id))) return [];
  const rect = sectorRect(sector);
  const seed = hashString(`${sector.name} turf`);
  const columns = Math.min(TURF_CELL.most, Math.ceil(rect.width / TURF_CELL.meters));
  const rows = Math.min(TURF_CELL.most, Math.ceil(rect.depth / TURF_CELL.meters));
  const tileColumns = Math.ceil(rect.width / TURF_TILE_METERS);
  const tiles = Array.from({ length: tileColumns * Math.ceil(rect.depth / TURF_TILE_METERS) }, (): Record<TuftKind, Tuft[]> => ({ turf: [], wheat: [] }));
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const roll = (n: number): number => hash2(i, j, seed + n * 7919);
      const across = ((i + roll(0)) / columns) * rect.width;
      const down = ((j + roll(1)) / rows) * rect.depth;
      const point = { x: rect.x + across, z: rect.z + down };
      const painted = sampleGroundField(field, point.x, point.z);
      // The floors a bank lies thinly over count as they would without it, and the bank thins what they grow.
      const bank = sum(painted, BANK);
      if (bank > BANK_TURF.most) continue;
      const weights = bank === 0 ? painted : painted.map((weight) => weight / (1 - bank));
      const turf = sum(weights, TURF);
      if (turf <= 0.38 || most(weights, TRODDEN) > 0.62 || sum(weights, SODDEN) > 0.4) continue;
      const patch = fbm(point.x * 0.35, point.z * 0.35, TURF_PATCH_SEED) < 0.21 ? 0.55 : 1;
      const thickness = TURF.reduce((total, id, index) => total + weights[id]! * TURF_SWARDS[index]!.density, 0) / turf;
      const density = thickness * Math.min(1, turf / 0.55) * patch * bankTurf(bank, point);
      if (roll(2) >= density || !offDoors(point)) continue;
      const floor = floorAt(weights, roll(5) * turf);
      const { kind, height } = TURF_SWARDS[floor]!;
      const [low, high] = TUFT_HEIGHTS[kind];
      tiles[Math.floor(down / TURF_TILE_METERS) * tileColumns + Math.floor(across / TURF_TILE_METERS)]![kind].push({
        ...point,
        yaw: roll(3) * 2 * Math.PI,
        height: height * (low + (high - low) * roll(4)) * (1 - BANK_TURF.stunting * bank),
        floor,
      });
    }
  }
  // Each tile by a seed of its own, so one thinned keeps the tufts it shows as a neighbor's leaving changes the tiles at the border.
  return tiles.flatMap((grown, tile) =>
    (['turf', 'wheat'] as const).flatMap((kind) =>
      grown[kind].length === 0 ? [] : [packTile(kind, seededShuffle(grown[kind], seededSequence(hashString(`${sector.name} ${kind} ${tile}`))))],
    ),
  );
}

function growthOf(id: (typeof TURF_FLOORS)[number]): (typeof TURF_GROWTHS)[number] {
  return GROUND_USES[id].growth as (typeof TURF_GROWTHS)[number];
}

/** How much of its turf the ground at a point keeps where a bank holds this much of it, from 1 down to 0 in ragged clumps. */
function bankTurf(bank: number, point: Point): number {
  if (bank === 0) return 1;
  const { thinsFrom, goneBy, rag, cells } = BANK_TURF;
  const soaked = bank + rag * (fbm(point.x * cells, point.z * cells, TURF_PATCH_SEED + 1) - 0.5);
  return 1 - smoothstep(thinsFrom, goneBy, soaked);
}

/** The floor, by its place in `TURF_FLOORS`, whose share holds `at` as the shares of the turf's floors are laid end to end. */
function floorAt(weights: readonly number[], at: number): number {
  let covered = 0;
  const floor = TURF.findIndex((id) => (covered += weights[id]!) > at);
  return Math.max(floor, 0);
}

/** A tuft before it is packed: its yaw in radians, and its height times its blades'. */
interface Tuft {
  x: number;
  z: number;
  yaw: number;
  height: number;
  floor: number;
}

function packTile(kind: TuftKind, tufts: readonly Tuft[]): TurfTile {
  const matrices = new Float32Array(tufts.length * 16);
  const roots = new Float32Array(tufts.length * 2);
  tufts.forEach(({ x, z, yaw, height }, tuft) => {
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    matrices.set([cos, 0, -sin, 0, 0, height, 0, 0, sin, 0, cos, 0, x, 0, z, 1], tuft * 16);
    roots.set([x, z], tuft * 2);
  });
  const { height, across } = kind === 'wheat' ? WHEAT_REACH : TURF_REACH;
  const xs = tufts.map((tuft) => tuft.x);
  const zs = tufts.map((tuft) => tuft.z);
  return {
    kind,
    matrices,
    floors: Float32Array.from(tufts, (tuft) => tuft.floor),
    roots,
    index: indexTufts(roots),
    min: [Math.min(...xs) - across, 0, Math.min(...zs) - across],
    max: [Math.max(...xs) + across, height, Math.max(...zs) + across],
  };
}

/** The grid's points under each plant of the sector that gives way, and a point's reach round it, each once. */
function plantPoints({ sector, registry }: ScatterInputs): Scatter['plants'] {
  const origin = sectorOrigin(sector);
  const points = new Map<string, Point>();
  for (const placement of sector.placements) {
    const rule = objectModel(registry, placement.modelId);
    if (rule?.yields === undefined) continue;
    const { width, depth } = rule.footprint;
    const transform = { x: origin.x + placement.x, z: origin.z + placement.z, yaw: placement.yaw };
    const rect = { x: -width / 2, z: -depth / 2, width, depth };
    const reach = Math.ceil(Math.hypot(width, depth) / 2 / YIELD_CELL_METERS) + 1;
    const [column, row] = [Math.round(transform.x / YIELD_CELL_METERS), Math.round(transform.z / YIELD_CELL_METERS)];
    for (let j = row - reach; j <= row + reach; j += 1) {
      for (let i = column - reach; i <= column + reach; i += 1) {
        const point = { x: i * YIELD_CELL_METERS, z: j * YIELD_CELL_METERS };
        if (rectContains(rect, worldToModel(transform, point), YIELD_CELL_METERS)) points.set(`${i} ${j}`, point);
      }
    }
  }
  if (points.size === 0) return undefined;
  const roots = new Float32Array([...points.values()].flatMap(({ x, z }) => [x, z]));
  return { roots, index: indexTufts(roots) };
}

/** The footprints of every placement here and next door that blocks, as rects in each model's space. */
function blockingObstacles(inputs: ScatterInputs): Obstacle[] {
  return [inputs.sector, ...inputs.neighbors].flatMap((sector) => {
    const origin = sectorOrigin(sector);
    return sector.placements.flatMap((placement) => {
      const rule = objectModel(inputs.registry, placement.modelId);
      if (rule === undefined || !isObstacle(rule)) return [];
      const { width, depth } = rule.footprint;
      return [
        { transform: { x: origin.x + placement.x, z: origin.z + placement.z, yaw: placement.yaw }, rect: { x: -width / 2, z: -depth / 2, width, depth } },
      ];
    });
  });
}

/**
 * Files each item in every bucket of the sector that the circle of `reach` round its transform
 * covers, and answers the items of a point's bucket.
 */
function bucketIndex<T extends { transform: Transform }>(items: readonly T[], rect: Rect, reach: (item: T) => number): (point: Point) => readonly T[] {
  const columns = Math.max(1, Math.ceil(rect.width / BUCKET_METERS));
  const rows = Math.max(1, Math.ceil(rect.depth / BUCKET_METERS));
  const column = (x: number): number => clamp(Math.floor((x - rect.x) / BUCKET_METERS), 0, columns - 1);
  const row = (z: number): number => clamp(Math.floor((z - rect.z) / BUCKET_METERS), 0, rows - 1);
  const buckets: T[][] = Array.from({ length: columns * rows }, () => []);
  for (const item of items) {
    const { x, z } = item.transform;
    const radius = reach(item);
    if (x + radius < rect.x || x - radius > rect.x + rect.width || z + radius < rect.z || z - radius > rect.z + rect.depth) continue;
    for (let j = row(z - radius); j <= row(z + radius); j += 1)
      for (let i = column(x - radius); i <= column(x + radius); i += 1) buckets[j * columns + i]!.push(item);
  }
  return (point) => buckets[row(point.z) * columns + column(point.x)]!;
}
