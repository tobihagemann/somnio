import { markPointBounds } from '@somnio/protocol';
import type { GroundMark } from '@somnio/protocol';
import { buildSpaceCollision, isClear, npcBodies } from '../../src/collision.ts';
import type { Body, SpaceCollision } from '../../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../../src/constants.ts';
import { clamp, closestOnSegment, distance, modelToWorld, rectCenter, rectContains, rectDistance } from '../../src/geometry.ts';
import type { Point, Rect } from '../../src/geometry.ts';
import { seededSequence } from '../../src/hash.ts';
import { objectModel } from '../../src/modelRegistry.ts';
import type { ModelRegistry, ObjectModelRule } from '../../src/modelRegistry.ts';
import { monsterKind } from '../../src/monsterKinds.ts';
import { BODY_CLEARANCE, PATHFINDING } from '../../src/pathfinding.ts';
import { QUESTS } from '../../src/quests.ts';
import { sectorPointInSpace, sectorRect, spawnArea, spawnRouteLegs } from '../../src/sector.ts';
import type { MonsterSpawn, Sector } from '../../src/sector.ts';
import { OUTDOOR_SPACE_ID, resolveDoor } from '../../src/world.ts';
import { CAMERA, CORRIDOR, DOOR_PATH, LAMPS, LAMP_MODEL, LINKS, OPENINGS, PLAZA, ROADS, SPLASH_KEEP_OUTS, STREETS, TREE_SHAPES } from './rules.ts';
import type { Circle, ClusteredLand, KeepOut, LandRules, Road, WoodLand } from './rules.ts';

/**
 * Composes the outdoor lands from rules. Roads, worn ground, and a wood's glades are ground marks. Trees,
 * bushes, and rocks are placements, strewn in clusters over most lands and grouped round open floor in a
 * wood, and so are the town's street lamps. Everything it writes carries an id starting `gen-`, and
 * everything else in a sector is left exactly as it is, so a land can be composed again with other seeds
 * or rules and keep what was authored by hand.
 *
 * Every outdoor sector is composed in one run: each is stripped of its `gen-` records first, then
 * dressed against the collision of the whole outdoor space as composed so far, so nothing placed
 * near a border stands in what was placed across it. The lands are dressed in name order, the woods
 * after every other, so a wood's layout can change with its seed and no neighbor's does. The lamps
 * come last, so they can be moved with nothing else changed. The same input composes the same bytes,
 * its own output included.
 */

const GENERATED = 'gen-';
/** How far past a keep-out's edge the dressing thins, from none at the edge to full at the band's far side. */
const THIN_BAND = 3;
/** The share of the draws kept whose crown reaches over a monster spawn's area, so its nightmares rest and wander among thinner dressing. */
const SPAWN_AREA_KEPT = 0.35;
/** How far a placement keeps from a door's doorway and arrival point, the spawn, and an NPC. */
const DOORWAY_CLEARANCE = 2;
/** The dressed window the density targets count per. */
const WINDOW_AREA = 64;
/** In a clustered land, how far a tree keeps from every other generated placement, and a bush or rock from another bush or rock. */
const TREE_SPACING = 1.3;
const PROP_SPACING = 0.9;
/** The room two of a wood's trunks leave between them, a path's clearance off each and one of its cells, so no group closes round a pocket. */
const TRUNK_GAP = 2 * BODY_CLEARANCE + PATHFINDING.cell;
/** The room a wood's trunk leaves to what else blocks, a body's width and a little over. */
const TRUNK_CLEARANCE = 2 * SOMNIO_CONSTANTS.playerRadius + 0.05;
/** How far past a wood's trunk what grows at its foot keeps. */
const TRUNK_SPACING = 0.3;
/** How far past a land's rect the ground is looked at, further than any tree hides and than any circle asked about reaches. */
const FLOOR_REACH = 8;
/** How far off the open floor the middle of a wood's group may stand. */
const GROUP_REACH = 5;
/** How far from the sector's edge a wood's placements stand. */
const EDGE_INSET = 0.3;
/** The spacing of a wood's bushes, stumps, and rocks, and the room they leave to what blocks. */
const UNDERGROWTH_SPACING = 0.55;
const UNDERGROWTH_CLEARANCE = 0.3;
/** The way over the ground toward the camera, and how far the line of sight climbs over each meter of it. */
const TOWARD_CAMERA = { x: Math.sin((CAMERA.yawDegrees * Math.PI) / 180), z: Math.cos((CAMERA.yawDegrees * Math.PI) / 180) };
const SIGHT_CLIMB = Math.tan((CAMERA.pitchDegrees * Math.PI) / 180);
/** Placements are written to the millimeter, a little off where they were judged. */
const WRITTEN_SLACK = 0.001;
/** The spacing of the samples a road is cut into per sector. */
const ROAD_SAMPLE = 1;
/** The grid a path is routed on, how far from its start it may look for a goal, and how far it keeps from what blocks. */
const PATH_CELL = 0.32;
const PATH_SEARCH = 30;
const PATH_CLEARANCE = SOMNIO_CONSTANTS.playerRadius + 0.3;
/** Within this distance of a route's start it needs only a body's clearance from what blocks, since a door or link route starts at an arrival point just before a building. */
const PATH_DOORWAY = 1.5;
/** The clearance past which a path no longer cares how far it is from what blocks, and how much dearer a step at none is. */
const PATH_OPEN = 2;
const PATH_CENTERING = 4;

/** The way on foot from a point to the edge of the nearest of `goals`, across the outdoor space being composed. */
type Route = (start: Point, goals: readonly Road[]) => Point[] | undefined;

export function composeSectors(sectors: readonly Sector[], lands: readonly LandRules[], registry: ModelRegistry): Sector[] {
  const composed = sectors.map((sector) => (sector.kind === 'outdoor' ? strip(sector) : structuredClone(sector)));
  const outdoor = composed.filter((sector) => sector.kind === 'outdoor').toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const placed: Circle[] = [];
  const space = { id: OUTDOOR_SPACE_ID, sectors: outdoor };
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcBodies(space);
  const route: Route = (start, goals) => routeToRoad(collision, npcs, start, goals);
  const doors = doorPaths(outdoor, registry, route);
  const roads = [...doors, ...openingPaths(route, doors), ...linkPaths(route, doors), ...ROADS];
  const painted = new Map(outdoor.map((sector) => [sector, roadMarks(sector, roads)]));
  const keepOuts: KeepOut[] = [
    ...SPLASH_KEEP_OUTS,
    ...roads.map((road) => ({ points: road.points, radius: road.radius + CORRIDOR })),
    // A painted stroke is clamped into the bounds the codec accepts, so it can lie off its road's line.
    ...[...painted].flatMap(([sector, marks]) =>
      marks.flatMap((mark) =>
        mark.shape.kind === 'stroke'
          ? [{ points: mark.shape.points.map((point) => sectorPointInSpace(sector, point)), radius: mark.shape.radius + CORRIDOR }]
          : [],
      ),
    ),
  ];
  const rulesOf = (sector: Sector): LandRules | undefined => lands.find((land) => land.sector === sector.name);
  for (const [sector, marks] of painted) {
    const rules = rulesOf(sector);
    sector.ground.marks = [
      ...(rules?.wood?.glades === true ? gladeMarks(sector, rules) : []),
      ...marks,
      ...plazaMarks(sector),
      ...(rules === undefined ? [] : wornMarks(sector, rules)),
      ...sector.ground.marks,
    ];
    if (rules !== undefined && rules.wood === undefined) dress(sector, rules, outdoor, keepOuts, placed, registry);
  }
  for (const sector of outdoor) {
    const rules = rulesOf(sector);
    if (rules?.wood !== undefined) dressWood(sector, rules, outdoor, keepOuts, placed, registry);
  }
  for (const sector of outdoor) placeLamps(sector, registry);
  return composed;
}

function strip(sector: Sector): Sector {
  const copy = structuredClone(sector);
  copy.placements = copy.placements.filter((placement) => !placement.id.startsWith(GENERATED));
  copy.ground.marks = copy.ground.marks.filter((mark) => !mark.id.startsWith(GENERATED));
  return copy;
}

/**
 * A dirt path from each outdoor door's arrival point to the edge of the nearest road, a street in
 * the town, routed round whatever blocks the way, an NPC included, since a path through a wall would
 * read as a way through it. The paths come before the roads, so a road paints over where one meets it.
 */
function doorPaths(sectors: readonly Sector[], registry: ModelRegistry, route: Route): Road[] {
  return sectors.flatMap((sector) =>
    sector.doors.flatMap((door) => {
      const resolved = resolveDoor(sector, door, registry);
      const points = resolved === undefined ? undefined : route(resolved.arrival, ROADS);
      return resolved === undefined || points === undefined ? [] : [{ id: doorPathId(door.id), ...DOOR_PATH, points: [resolved.doorway, ...points] }];
    }),
  );
}

function doorPathId(doorId: string): string {
  return `${GENERATED}path-${doorId}`;
}

/**
 * A dirt path through each compound opening no door path runs through, from the edge of the
 * nearest door path in its yard, through a point just inside it, to the edge of the nearest street.
 * It comes after the door paths, so it paints over the one it joins.
 */
function openingPaths(route: Route, doors: readonly Road[]): Road[] {
  return OPENINGS.flatMap((opening) => {
    const outward = route(opening.inside, STREETS);
    if (outward === undefined) return [];
    const inward = route(opening.inside, doors);
    return inward === undefined ? [] : [{ id: opening.id, ...DOOR_PATH, points: [...inward.toReversed(), ...outward.slice(1)] }];
  });
}

/** A dirt path joining two doors of a compound whose paths do not meet, from the arrival point of one to the edge of the other's path. */
function linkPaths(route: Route, doors: readonly Road[]): Road[] {
  return LINKS.flatMap((link) => {
    // A door path's second point is its arrival point, after the doorway.
    const start = doors.find((road) => road.id === doorPathId(link.from))?.points[1];
    if (start === undefined) return [];
    const points = route(
      start,
      doors.filter((road) => road.id === doorPathId(link.to)),
    );
    return points === undefined ? [] : [{ id: link.id, ...DOOR_PATH, points }];
  });
}

/**
 * The way on foot from `start` to the edge of the nearest of `goals`, found on a grid where a step
 * costs more the nearer it passes what blocks, so a path keeps to the middle of a gap in a wall. It
 * is then pulled straight wherever a straight line keeps as clear as the stretch of the route it
 * replaces. `undefined` when no goal is within reach or `start` already stands on one.
 */
function routeToRoad(collision: SpaceCollision, npcs: readonly Body[], start: Point, goals: readonly Road[]): Point[] | undefined {
  const onRoad = (point: Point): { center: Point; radius: number } | undefined => {
    for (const road of goals) {
      const center = nearestOnLine(road.points, point);
      if (distance(center, point) <= road.radius) return { center, radius: road.radius };
    }
    return undefined;
  };
  if (onRoad(start) !== undefined) return undefined;
  const nearDoorway = (point: Point): boolean => distance(point, start) < PATH_DOORWAY;
  const clearances = new Map<string, number>();
  /** How far `point` stands from what blocks, at most `PATH_OPEN`: to a tenth of a meter from the collision, exactly from an NPC. */
  const clearance = (point: Point): number => {
    const key = `${round(point.x)},${round(point.z)}`;
    let known = clearances.get(key);
    if (known === undefined) {
      let low = 0;
      let high = PATH_OPEN * 10;
      if (!isClear(collision, point, 0)) high = -1;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (isClear(collision, point, mid / 10)) low = mid;
        else high = mid - 1;
      }
      known = Math.min(high < 0 ? -1 : low / 10, ...npcs.map((npc) => distance(point, npc) - npc.radius));
      clearances.set(key, known);
    }
    return known;
  };
  const walkable = (point: Point): boolean => clearance(point) >= (nearDoorway(point) ? SOMNIO_CONSTANTS.playerRadius : PATH_CLEARANCE);
  const side = Math.ceil((2 * PATH_SEARCH) / PATH_CELL);
  const cellPoint = (cell: number): Point => ({
    x: start.x - PATH_SEARCH + ((cell % side) + 0.5) * PATH_CELL,
    z: start.z - PATH_SEARCH + (Math.floor(cell / side) + 0.5) * PATH_CELL,
  });
  const open = (cell: number): boolean => walkable(cellPoint(cell));
  const first = Math.floor(side / 2) * side + Math.floor(side / 2);
  const cost = new Map([[first, 0]]);
  const from = new Map<number, number>();
  const queue = new MinQueue();
  queue.push(first, 0);
  let goal: number | undefined;
  while (goal === undefined) {
    const cell = queue.pop();
    if (cell === undefined) return undefined;
    if (cell !== first && onRoad(cellPoint(cell)) !== undefined) goal = cell;
    const i = cell % side;
    const j = Math.floor(cell / side);
    for (const [di, dj] of NEIGHBORS) {
      const ni = i + di;
      const nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= side || nj >= side) continue;
      const next = nj * side + ni;
      if (!open(next) || (di !== 0 && dj !== 0 && (!open(j * side + ni) || !open(nj * side + i)))) continue;
      const crowding = (PATH_OPEN - clearance(cellPoint(next))) / PATH_OPEN;
      const reached = cost.get(cell)! + Math.hypot(di, dj) * PATH_CELL * (1 + PATH_CENTERING * crowding);
      if (reached >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, reached);
      from.set(next, cell);
      queue.push(next, reached);
    }
  }
  const cells = [goal];
  while (cells[0] !== first) cells.unshift(from.get(cells[0]!)!);
  const road = onRoad(cellPoint(goal))!;
  const last = cellPoint(goal);
  const across = distance(road.center, last);
  const edge =
    across === 0
      ? last
      : {
          x: road.center.x + ((last.x - road.center.x) * road.radius) / across,
          z: road.center.z + ((last.z - road.center.z) * road.radius) / across,
        };
  const route = [start, ...cells.slice(1, -1).map(cellPoint), edge];
  // A straight line may stand in for the route between two of its points where it keeps at least
  // the least clearance the route keeps between them away from the doorway, less half a grid step.
  const keepsClear = (at: number, reach: number): boolean => {
    const floor = Math.min(PATH_OPEN, ...route.slice(at + 1, reach).flatMap((point) => (nearDoorway(point) ? [] : [clearance(point)]))) - PATH_CELL / 2;
    const a = route[at]!;
    const b = route[reach]!;
    const steps = Math.max(1, Math.ceil(distance(a, b) / (PATH_CELL / 2)));
    for (let step = 1; step < steps; step += 1) {
      const point = { x: a.x + ((b.x - a.x) * step) / steps, z: a.z + ((b.z - a.z) * step) / steps };
      if (!walkable(point) || (!nearDoorway(point) && clearance(point) < floor)) return false;
    }
    return true;
  };
  const pulled = [start];
  for (let at = 0; at < route.length - 1;) {
    let reach = route.length - 1;
    while (reach > at + 1 && !keepsClear(at, reach)) reach -= 1;
    pulled.push(route[reach]!);
    at = reach;
  }
  return pulled.map((point) => ({ x: round(point.x), z: round(point.z) }));
}

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** A binary heap of grid cells by cost, cheapest first. */
class MinQueue {
  private readonly items: { cell: number; cost: number }[] = [];

  push(cell: number, cost: number): void {
    const items = this.items;
    items.push({ cell, cost });
    for (let at = items.length - 1; at > 0;) {
      const parent = (at - 1) >> 1;
      if (items[parent]!.cost <= items[at]!.cost) break;
      [items[parent], items[at]] = [items[at]!, items[parent]!];
      at = parent;
    }
  }

  pop(): number | undefined {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (top === undefined || last === undefined || items.length === 0) return top?.cell;
    items[0] = last;
    for (let at = 0; ;) {
      const left = at * 2 + 1;
      const right = left + 1;
      let least = at;
      if (left < items.length && items[left]!.cost < items[least]!.cost) least = left;
      if (right < items.length && items[right]!.cost < items[least]!.cost) least = right;
      if (least === at) break;
      [items[least], items[at]] = [items[at]!, items[least]!];
      at = least;
    }
    return top.cell;
  }
}

/** Each road's runs across the sector, one stroke per run, each point held where the codec accepts it. */
function roadMarks(sector: Sector, roads: readonly Road[]): GroundMark[] {
  const rect = sectorRect(sector);
  const marks: GroundMark[] = [];
  for (const road of roads) {
    const bounds = markPointBounds(sector.size, { kind: 'stroke', radius: road.radius });
    if (bounds === undefined) continue;
    const runs: Point[][] = [];
    let run: Point[] = [];
    for (const sample of sampled(road.points)) {
      if (rectContains(rect, sample, road.radius)) {
        const local = {
          x: clamp(round(sample.x - rect.x), round(bounds.x + 0.0005), round(bounds.x + bounds.width - 0.0005)),
          z: clamp(round(sample.z - rect.z), round(bounds.z + 0.0005), round(bounds.z + bounds.depth - 0.0005)),
        };
        if (run.length === 0 || distance(run.at(-1)!, local) > 0.001) run.push(local);
      } else if (run.length > 0) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length > 0) runs.push(run);
    runs.forEach((points, index) => {
      marks.push({
        id: runs.length === 1 ? road.id : `${road.id}-${index + 1}`,
        materialId: road.materialId,
        opacity: road.opacity,
        shape: { kind: 'stroke', radius: road.radius, points },
      });
    });
  }
  return marks;
}

function plazaMarks(sector: Sector): GroundMark[] {
  const rect = sectorRect(sector);
  if (!rectContains(rect, PLAZA.center)) return [];
  const points = Array.from({ length: 10 }, (_, index) => {
    const angle = (index / 10) * Math.PI * 2;
    return { x: round(PLAZA.center.x - rect.x + Math.cos(angle) * PLAZA.radius), z: round(PLAZA.center.z - rect.z + Math.sin(angle) * PLAZA.radius) };
  });
  return [{ id: PLAZA.id, materialId: PLAZA.materialId, opacity: 1, shape: { kind: 'polygon', points } }];
}

function wornMarks(sector: Sector, rules: LandRules): GroundMark[] {
  const rect = sectorRect(sector);
  return rules.worn.map((worn, index) => ({
    id: `${GENERATED}worn-${index + 1}`,
    materialId: 'dirt-path',
    opacity: 0.5,
    shape: { kind: 'stroke', radius: worn.radius, points: [{ x: round(worn.x - rect.x), z: round(worn.z - rect.z) }] },
  }));
}

/** Lighter grass over a wood's open floor: a stroke along each spawn area's longer axis, and a dab in each clearing. They come before every road, so no trail thins under one. */
function gladeMarks(sector: Sector, rules: LandRules): GroundMark[] {
  const rect = sectorRect(sector);
  const strokes = [
    ...sector.monsterSpawns.map((spawn) => {
      const area = spawnArea(sector, spawn);
      const radius = 0.42 * Math.min(area.width, area.depth);
      const middle = rectCenter(area);
      const ends =
        area.width >= area.depth
          ? [
              { x: area.x + radius, z: middle.z },
              { x: area.x + area.width - radius, z: middle.z },
            ]
          : [
              { x: middle.x, z: area.z + radius },
              { x: middle.x, z: area.z + area.depth - radius },
            ];
      return { points: ends, radius };
    }),
    ...rules.clearings.map((clearing) => ({ points: [clearing], radius: 0.84 * clearing.radius })),
  ];
  return strokes.map(({ points, radius }, index) => ({
    id: `${GENERATED}glade-${index + 1}`,
    materialId: 'grass-meadow',
    opacity: 0.5,
    shape: { kind: 'stroke', radius: round(radius), points: points.map((point) => ({ x: round(point.x - rect.x), z: round(point.z - rect.z) })) },
  }));
}

/**
 * Clusters of trees with bushes at their rims, then loose bushes and rocks, each drawn at a random
 * spot and yaw and kept only where nothing blocks its trunk and its crown keeps clear of every road
 * as painted, clearing, doorway, splash path, and leg of a monster spawn's route, each leg as wide
 * as its kind's body. Within `THIN_BAND` of a keep-out, a draw is kept with a chance that grows with
 * how far its crown stands from it. A draw whose crown reaches over a monster spawn's area is kept
 * only by the chance `SPAWN_AREA_KEPT`.
 */
function dress(
  sector: Sector,
  rules: ClusteredLand,
  outdoor: readonly Sector[],
  keepOuts: readonly KeepOut[],
  placed: Circle[],
  registry: ModelRegistry,
): void {
  const random = seededSequence(rules.seed);
  const rect = sectorRect(sector);
  const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [...outdoor] }, registry);
  const spawnAreas = outdoor.flatMap((each) => each.monsterSpawns.map((spawn) => spawnArea(each, spawn)));
  const kept = keptClear(rect, rules, outdoor, keepOuts, registry);
  const open = (point: Point, reach: number): boolean => rectContains(rect, point) && !kept(point, reach);

  const add = placer(sector, placed);
  const tryPlace = (models: readonly string[], point: Point, spacing: number): boolean => {
    const modelId = models[Math.floor(random() * models.length)]!;
    const yaw = Math.round(random() * 360) % 360;
    const rule = objectModel(registry, modelId);
    if (rule === undefined) return false;
    const reach = Math.max(colliderReach(rule), 0.1);
    const crown = Math.max(reach, footprintReach(rule));
    const margin = Math.min(...keepOuts.map((keepOut) => distance(point, nearestOnLine(keepOut.points, point)) - keepOut.radius)) - crown;
    if (margin >= 0 && margin < THIN_BAND && random() * THIN_BAND > margin) return false;
    if (!open(point, crown) || !isClear(collision, point, reach + 0.05) || placed.some((other) => distance(point, other) < Math.max(spacing, other.radius)))
      return false;
    if (spawnAreas.some((area) => rectContains(area, point, crown)) && random() >= SPAWN_AREA_KEPT) return false;
    add(modelId, point, yaw, spacing);
    return true;
  };

  const windows = (rect.width * rect.depth * openShare(rect, open, random)) / WINDOW_AREA;
  const clusters = Math.round(windows * rules.clustersPerWindow);
  for (let cluster = 0; cluster < clusters; cluster += 1) {
    let center: Point | undefined;
    for (let attempt = 0; attempt < 40 && center === undefined; attempt += 1) {
      const candidate = { x: rect.x + random() * rect.width, z: rect.z + random() * rect.depth };
      if (open(candidate, 0.5)) center = candidate;
    }
    if (center === undefined) continue;
    const trees = rules.clusterTrees[0] + Math.floor(random() * (rules.clusterTrees[1] - rules.clusterTrees[0] + 1));
    let made = 0;
    for (let attempt = 0; attempt < 30 && made < trees; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const reach = Math.sqrt(random()) * rules.clusterRadius;
      if (tryPlace(rules.trees, { x: center.x + Math.cos(angle) * reach, z: center.z + Math.sin(angle) * reach }, TREE_SPACING)) made += 1;
    }
    for (let bush = 0; bush < made; bush += 1) {
      const angle = random() * Math.PI * 2;
      const reach = rules.clusterRadius * (0.8 + random() * 0.6);
      tryPlace(rules.bushes, { x: center.x + Math.cos(angle) * reach, z: center.z + Math.sin(angle) * reach }, PROP_SPACING);
    }
  }
  const props = Math.round(windows * rules.propsPerWindow);
  for (let prop = 0; prop < props; prop += 1) {
    const point = { x: rect.x + random() * rect.width, z: rect.z + random() * rect.depth };
    tryPlace(random() < 0.5 ? rules.bushes : rules.rocks, point, PROP_SPACING);
  }
}

/**
 * A wood keeps its whole floor open where dreamers and nightmares meet: each spawn area, the places
 * its quests ask a dreamer to reach, and all `keptClear` holds. The camera looks down, so a tree
 * stands only where nothing of its height and width hides that floor. The trees stand in groups set
 * as far from one another as they can be round the open floor, with bushes, stumps, and rocks at
 * their feet. Each of them keeps its whole body off the open floor, though a crown may lean over it.
 * Throws where the wood has no room for every tree its rules ask for.
 */
function dressWood(sector: Sector, rules: WoodLand, outdoor: readonly Sector[], keepOuts: readonly KeepOut[], placed: Circle[], registry: ModelRegistry): void {
  const { trees, groups, reach } = rules.wood;
  const random = seededSequence(rules.seed);
  const rect = sectorRect(sector);
  const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [...outdoor] }, registry);
  const spawnAreas = outdoor
    .flatMap((each) => each.monsterSpawns.map((spawn) => spawnArea(each, spawn)))
    .filter((area) => rectDistance(area, rect) < FLOOR_REACH);
  const kept = keptClear(rect, rules, outdoor, [...keepOuts, ...questPlaces(sector)], registry);
  const touchesFloor = (point: Point, radius: number): boolean => spawnAreas.some((area) => rectContains(area, point, radius)) || kept(point, radius);
  const isFloor = rastered(rect, (point) => touchesFloor(point, 0));
  const hides = (point: Point, modelId: string): boolean => {
    const { height, crownRadius, crownStart } = TREE_SHAPES[modelId]!;
    for (let up = 0; up <= height; up += 0.25) {
      const back = up / SIGHT_CLIMB;
      const half = up < crownStart ? 0.25 : crownRadius;
      for (const side of [-half, -half / 2, 0, half / 2, half]) {
        if (isFloor({ x: point.x - TOWARD_CAMERA.x * back + TOWARD_CAMERA.z * side, z: point.z - TOWARD_CAMERA.z * back - TOWARD_CAMERA.x * side }))
          return true;
      }
    }
    return false;
  };
  const bodyOf = (modelId: string): number => bodyReach(objectModel(registry, modelId)!);
  const add = placer(sector, placed);

  const lowest = rules.trees.toSorted((a, b) => TREE_SHAPES[a]!.height - TREE_SHAPES[b]!.height)[0]!;
  const middles = groupMiddles(rect, groups, random, (point) => touchesFloor(point, GROUP_REACH) && !hides(point, lowest));
  const standing: Circle[] = [];
  /** The spot nearest the group's middle, of 60 drawn round it, where the tree may stand. */
  const spotBeside = (middle: Point, modelId: string, radius: number): Point | undefined => {
    let best: { point: Point; out: number } | undefined;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const angle = random() * Math.PI * 2;
      const out = random() * reach;
      const point = { x: middle.x + Math.cos(angle) * out, z: middle.z + Math.sin(angle) * out };
      if (
        (best === undefined || out < best.out) &&
        rectContains(rect, point, -EDGE_INSET) &&
        !touchesFloor(point, radius + WRITTEN_SLACK) &&
        !hides(point, modelId) &&
        isClear(collision, point, radius + TRUNK_CLEARANCE) &&
        !placed.some((other) => distance(point, other) < Math.max(radius + TRUNK_SPACING, other.radius)) &&
        !standing.some((other) => distance(point, other) < other.radius + radius + TRUNK_GAP)
      ) {
        best = { point, out };
      }
    }
    return best?.point;
  };
  for (let tree = 0; tree < trees; tree += 1) {
    let planted = false;
    for (let turn = 0; turn < middles.length && !planted; turn += 1) {
      const modelId = rules.trees[Math.floor(random() * rules.trees.length)]!;
      const radius = bodyOf(modelId);
      const spot = spotBeside(middles[(tree + turn) % middles.length]!, modelId, radius);
      if (spot === undefined) continue;
      add(modelId, spot, Math.round(random() * 360) % 360, radius + TRUNK_SPACING);
      standing.push({ ...spot, radius });
      planted = true;
    }
    if (!planted) throw new Error(`${sector.name} has room for ${tree} of its ${trees} trees; compose it from another seed`);
  }

  const props = Math.round((rect.width * rect.depth * rules.propsPerWindow) / WINDOW_AREA);
  for (let prop = 0; prop < props; prop += 1) {
    const root = standing[Math.floor(random() * standing.length)]!;
    const angle = random() * Math.PI * 2;
    const out = 0.7 + random() * 1.4;
    const point = { x: root.x + Math.cos(angle) * out, z: root.z + Math.sin(angle) * out };
    const models = random() < 0.6 ? rules.bushes : rules.rocks;
    const modelId = models[Math.floor(random() * models.length)]!;
    if (
      touchesFloor(point, bodyOf(modelId) + WRITTEN_SLACK) ||
      !rectContains(rect, point, -EDGE_INSET) ||
      !isClear(collision, point, UNDERGROWTH_CLEARANCE) ||
      placed.some((other) => distance(point, other) < Math.max(UNDERGROWTH_SPACING, other.radius))
    )
      continue;
    add(modelId, point, Math.round(random() * 360) % 360, UNDERGROWTH_SPACING);
  }
}

/** The street lamps whose posts stand in the sector, each arm turned from its post toward the spot it lights. */
function placeLamps(sector: Sector, registry: ModelRegistry): void {
  const rect = sectorRect(sector);
  for (const { id, post, lights } of LAMPS) {
    if (!rectContains(rect, post)) continue;
    const foot = rectCenter(objectModel(registry, LAMP_MODEL)!.colliders[0]!);
    const yaw = (Math.round((Math.atan2(post.z - lights.z, lights.x - post.x) * 180) / Math.PI) + 360) % 360;
    // The model's middle lies along the arm, off its post.
    const turned = modelToWorld({ x: 0, z: 0, yaw }, foot);
    sector.placements.push({ id, modelId: LAMP_MODEL, x: round(post.x - turned.x - rect.x), z: round(post.z - turned.z - rect.z), yaw, elevation: 0 });
  }
}

/** The middles of `count` groups, one drawn at random among the points of the sector's grid that `fits` and each next one the furthest from those before it. */
function groupMiddles(rect: Rect, count: number, random: () => number, fits: (point: Point) => boolean): Point[] {
  const spots: Point[] = [];
  for (let x = rect.x + 0.9; x < rect.x + rect.width - 0.6; x += 0.6) {
    for (let z = rect.z + 0.9; z < rect.z + rect.depth - 0.6; z += 0.6) if (fits({ x, z })) spots.push({ x, z });
  }
  if (spots.length === 0) return [];
  const middles = [spots[Math.floor(random() * spots.length)]!];
  const apart = spots.map((spot) => distance(spot, middles[0]!));
  while (middles.length < Math.min(count, spots.length)) {
    const next = spots[apart.reduce((furthest, away, index) => (away > apart[furthest]! ? index : furthest), 0)]!;
    middles.push(next);
    spots.forEach((spot, index) => (apart[index] = Math.min(apart[index]!, distance(spot, next))));
  }
  return middles;
}

/** `holds` judged once at the middle of each 0.2 m cell from the sector's rect out to `FLOOR_REACH`, and false past that. */
function rastered(rect: Rect, holds: (point: Point) => boolean): (point: Point) => boolean {
  const cell = 0.2;
  const columns = Math.ceil((rect.width + 2 * FLOOR_REACH) / cell);
  const rows = Math.ceil((rect.depth + 2 * FLOOR_REACH) / cell);
  const west = rect.x - FLOOR_REACH;
  const north = rect.z - FLOOR_REACH;
  const cells = Array.from({ length: columns * rows }, (_, index) =>
    holds({ x: west + ((index % columns) + 0.5) * cell, z: north + (Math.floor(index / columns) + 0.5) * cell }),
  );
  return (point) => {
    const column = Math.floor((point.x - west) / cell);
    const row = Math.floor((point.z - north) / cell);
    return column >= 0 && row >= 0 && column < columns && row < rows && cells[row * columns + column]!;
  };
}

/** Each place of the sector a quest asks a dreamer to reach, whole. */
function questPlaces(sector: Sector): KeepOut[] {
  return Object.values(QUESTS).flatMap((quest) =>
    quest.objectives.flatMap((objective) =>
      objective.kind === 'reach' && objective.sector === sector.name && objective.place !== undefined
        ? [{ points: [sectorPointInSpace(sector, objective.place)], radius: objective.place.radius }]
        : [],
    ),
  );
}

/**
 * Whether a circle touches ground a land's dressing keeps off: a clearing, a road as painted, a
 * splash path, a leg of a monster spawn's route as wide as its kind's body, a doorway, the spawn, or
 * an NPC. It leaves out whatever lies too far off to touch a circle that stays within `FLOOR_REACH` of
 * `rect`, so it is asked only about those.
 */
function keptClear(
  rect: Rect,
  rules: LandRules,
  outdoor: readonly Sector[],
  keepOuts: readonly KeepOut[],
  registry: ModelRegistry,
): (point: Point, radius: number) => boolean {
  const doorways = outdoor.flatMap((each) => [
    ...each.doors.flatMap((door) => {
      const resolved = resolveDoor(each, door, registry);
      return resolved === undefined ? [] : [resolved.arrival, resolved.doorway];
    }),
    ...(each.spawn === undefined ? [] : [sectorPointInSpace(each, each.spawn)]),
    ...each.npcs.map((npc) => sectorPointInSpace(each, npc)),
  ]);
  const near = [
    ...rules.clearings.map((clearing) => ({ points: [clearing], radius: clearing.radius })),
    ...keepOuts,
    ...outdoor.flatMap((each) => each.monsterSpawns.flatMap((spawn) => routeLegs(each, spawn))),
    ...doorways.map((doorway) => ({ points: [doorway], radius: DOORWAY_CLEARANCE })),
  ].filter((line) => rectDistance(boundsOf(line.points), rect) < line.radius + FLOOR_REACH);
  return (point, radius) => near.some((line) => distance(point, nearestOnLine(line.points, point)) < line.radius + radius);
}

/** Adds generated placements to the sector, each with an id counted per model, and notes in `placed` how far the next keep from it. */
function placer(sector: Sector, placed: Circle[]): (modelId: string, point: Point, yaw: number, spacing: number) => void {
  const rect = sectorRect(sector);
  const counter = new Map<string, number>();
  return (modelId, point, yaw, spacing) => {
    const count = (counter.get(modelId) ?? 0) + 1;
    counter.set(modelId, count);
    sector.placements.push({ id: `${GENERATED}${modelId}-${count}`, modelId, x: round(point.x - rect.x), z: round(point.z - rect.z), yaw, elevation: 0 });
    placed.push({ ...point, radius: spacing });
  };
}

/** From a model's middle to the furthest corner of its colliders; 0 for one without. */
function colliderReach(rule: ObjectModelRule): number {
  return Math.max(
    0,
    ...rule.colliders.map((collider) =>
      Math.hypot(Math.max(Math.abs(collider.x), Math.abs(collider.x + collider.width)), Math.max(Math.abs(collider.z), Math.abs(collider.z + collider.depth))),
    ),
  );
}

function footprintReach(rule: ObjectModelRule): number {
  return Math.hypot(rule.footprint.width, rule.footprint.depth) / 2;
}

/** The circle a placement stands on whichever way it is turned: round its colliders, or its footprint without any. */
function bodyReach(rule: ObjectModelRule): number {
  return rule.colliders.length > 0 ? colliderReach(rule) : footprintReach(rule);
}

/** Each leg of the spawn's route, its last point back to its first included, as a line its kind's body walks. */
function routeLegs(sector: Sector, spawn: MonsterSpawn): KeepOut[] {
  const radius = monsterKind(spawn.kind).radius;
  return spawnRouteLegs(sector, spawn).map((points) => ({ points, radius }));
}

/** The share of the sector open to dressing, from a fixed sample. */
function openShare(rect: { x: number; z: number; width: number; depth: number }, open: (point: Point, reach: number) => boolean, random: () => number): number {
  let inside = 0;
  for (let sample = 0; sample < 400; sample += 1) if (open({ x: rect.x + random() * rect.width, z: rect.z + random() * rect.depth }, 0)) inside += 1;
  return inside / 400;
}

function sampled(points: readonly Point[]): Point[] {
  const samples: Point[] = [points[0]!];
  points.slice(1).forEach((to, index) => {
    const from = points[index]!;
    const steps = Math.max(1, Math.ceil(distance(from, to) / ROAD_SAMPLE));
    for (let step = 1; step <= steps; step += 1) samples.push({ x: from.x + ((to.x - from.x) * step) / steps, z: from.z + ((to.z - from.z) * step) / steps });
  });
  return samples;
}

function boundsOf(points: readonly Point[]): Rect {
  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  const x = Math.min(...xs);
  const z = Math.min(...zs);
  return { x, z, width: Math.max(...xs) - x, depth: Math.max(...zs) - z };
}

function nearestOnLine(points: readonly Point[], point: Point): Point {
  if (points.length === 1) return points[0]!;
  let best = points[0]!;
  points.slice(1).forEach((to, index) => {
    const candidate = closestOnSegment(point, { a: points[index]!, b: to });
    if (distance(candidate, point) < distance(best, point)) best = candidate;
  });
  return best;
}

/** To the millimeter, so written files hold short decimals. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
