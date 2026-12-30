import type { Blocker } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { MOVE_SUBSTEP, buildSpaceCollision, canStand, collisionNear, isClear, isLegalMove, npcsInWalk, resolveMove } from '../src/collision.ts';
import type { Body, SpaceCollision } from '../src/collision.ts';
import { reaches } from '../src/combat.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { distance, pointRect, rectBetween } from '../src/geometry.ts';
import type { Point, Rect } from '../src/geometry.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { heading, headingVector } from '../src/heading.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import {
  PATHFINDING,
  exploreGround,
  findPath,
  findPathBeside,
  isExplored,
  legWalkable,
  nearestExplored,
  rasterizeWalkable,
  walkRasterInputs,
} from '../src/pathfinding.ts';
import { pointTarget } from '../src/reach.ts';
import type { FoundPath, PathGrid } from '../src/pathfinding.ts';
import { sectorRect } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { placedSeats } from '../src/seats.ts';
import { OUTDOOR_SPACE_ID, buildWorld, resolveDoor } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerSlimRadius;
const CELL = PATHFINDING.cell;
const BUNDLED = bundledModelRegistry();
const WORLD = buildWorld(loadSectorFixtures(), BUNDLED);

interface Space {
  grid: PathGrid & { rasters: ReturnType<typeof rasterizeWalkable>[] };
  collision: SpaceCollision;
  npcs: Body[];
  sectors: Sector[];
}

const spaces = new Map<string, Space>();

/** A committed space with every sector rasterized, its NPCs as the bodies a search plans round. */
function committed(spaceId: string): Space {
  let space = spaces.get(spaceId);
  if (space === undefined) {
    const held = WORLD.spaces.get(spaceId)!;
    const collision = buildSpaceCollision(held, BUNDLED);
    space = {
      grid: { collision, rasters: held.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) },
      collision,
      npcs: npcsInWalk(held),
      sectors: held.sectors,
    };
    spaces.set(spaceId, space);
  }
  return space;
}

/** One 20 m outdoor sector holding the given blockers, rasterized. */
function field(blockers: Blocker[] = []): Space {
  const sector = outdoorSector('Field', { x: 0, z: 0 }, { blockers });
  const collision = buildSpaceCollision({ id: 'outdoors', sectors: [sector] }, TEST_REGISTRY);
  return { grid: { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, sector))] }, collision, npcs: [], sectors: [sector] };
}

function blocker(id: string, x: number, z: number, width: number, depth: number): Blocker {
  return { id, x, z, width, depth, yaw: 0 };
}

function search(space: Space, from: Point, to: Point, bodies: Body[] = space.npcs): FoundPath {
  return findPath(space.grid, from, to, bodies, new Set());
}

/** Walks the path leg by leg as the follower will, through `resolveMove`, and returns where the walker ends. */
function walk(space: Space, from: Point, path: FoundPath, bodies: Body[] = []): Point {
  let at = from;
  for (const waypoint of path.waypoints) {
    const moved = resolveMove(space.collision, at, waypoint, RADIUS, space.npcs, bodies);
    expect(moved.blocked, `the leg from (${at.x}, ${at.z}) to (${waypoint.x}, ${waypoint.z})`).toBe(false);
    at = moved.position;
  }
  return at;
}

function walkedMeters(from: Point, path: FoundPath): number {
  return legs(from, path).reduce((length, [start, end]) => length + distance(start, end), 0);
}

function legs(from: Point, path: FoundPath): [Point, Point][] {
  return path.waypoints.map((waypoint, index) => [index === 0 ? from : path.waypoints[index - 1]!, waypoint]);
}

function centerOfCell(point: Point): Point {
  return cellCenter(Math.floor(point.x / CELL), Math.floor(point.z / CELL));
}

describe('known routes through the committed world', () => {
  const square = WORLD.spaces.get('outdoors')!.sectors.find((sector) => sector.name === 'EdariaSquare')!;
  const libraryDoor = resolveDoor(
    square,
    square.doors.find((door) => door.id === 'to-edarialibrary')!,
    BUNDLED,
  )!;
  const routes: { name: string; space: string; from: Point; to: Point }[] = [
    { name: 'from the Library door to the well', space: 'outdoors', from: libraryDoor.arrival, to: { x: 20.5, z: 23.2 } },
    { name: 'from the square through the north gate into the North Meadow', space: 'outdoors', from: { x: 20.5, z: 23 }, to: { x: 20, z: -10 } },
    { name: 'across the inn round its table', space: 'EdariaInn', from: { x: 3.24, z: 1.8 }, to: { x: 9, z: 6.6 } },
    // Each of these strips lies between two chairs tucked to the long table, too narrow for any cell center within a cell of it.
    { name: 'out from between the north chairs of the long table to the hearth', space: 'EdariaInn', from: { x: 9, z: 3.91 }, to: { x: 1.3, z: 2.3 } },
    { name: 'out from between the south chairs of the long table to the hearth', space: 'EdariaInn', from: { x: 9, z: 5.39 }, to: { x: 1.3, z: 2.3 } },
    { name: 'round the townhall', space: 'outdoors', from: { x: 31.6, z: 3 }, to: { x: 38, z: 9.5 } },
  ];

  it.each(routes)('reaches the goal $name and walks there', ({ space: spaceId, from, to }) => {
    const space = committed(spaceId);
    expect(canStand(space.collision, to, space.npcs)).toBe(true);

    const path = search(space, from, to);

    expect(path.reached).toBe(true);
    expect(path.waypoints.at(-1)).toEqual(to);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  it("steps along the inn's wall onto the entry in the corner behind a bench, though its cell center lies in what blocks", () => {
    const space = committed('EdariaInn');
    const from = { x: 0.35, z: 3.7 };
    const entries = placedSeats(space.sectors[0]!, BUNDLED).flatMap((seat) =>
      seat.ref.placementId === 'bench-1' ? seat.entries.map(({ point }) => point) : [],
    );
    const entry = entries.reduce((nearest, candidate) => (distance(candidate, from) < distance(nearest, from) ? candidate : nearest));
    expect(distance(entry, from)).toBeLessThan(0.15);
    expect(isClear(space.collision, centerOfCell(entry), RADIUS)).toBe(false);

    const path = search(space, from, entry);

    expect(path.reached).toBe(true);
    expect(path.waypoints).toEqual([entry]);
    expect(distance(walk(space, from, path), entry)).toBeLessThan(1e-9);
  });

  it.each([
    { name: 'two stools of the terrace 0.44 m apart', from: { x: 5.9, z: 8.4 }, to: { x: 7.5, z: 10.2 } },
    { name: "Pertinax and the herb garden's bed beside him", from: { x: 13.2, z: 7.2 }, to: { x: 15.9, z: 8.25 } },
  ])('goes between $name, by a tap and by a press held beyond', ({ from, to }) => {
    const space = committed('outdoors');
    const straight = distance(from, to);
    // Kept to ground that holds no way round, where the grid's cells alone lead nowhere.
    const within = { rect: rectBetween(from, to), reach: 0.3 };
    const over = ({ grid }: Space): FoundPath => findPath({ ...grid, within }, from, to, space.npcs, new Set());

    const path = over(space);

    expect([path.reached, over(gridAlone(space)).reached]).toEqual([true, false]);
    expect(walkedMeters(from, path)).toBeLessThan(straight + 0.1);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);

    let at = from;
    for (let step = 0; step < 1.2 * (straight / MOVE_SUBSTEP) && distance(at, to) > 0.1; step += 1) {
      const share = MOVE_SUBSTEP / distance(at, to);
      const toward = { x: at.x + (to.x - at.x) * share, z: at.z + (to.z - at.z) * share };
      at = resolveMove(space.collision, at, toward, RADIUS, space.npcs, []).position;
    }
    expect(distance(at, to)).toBeLessThan(0.1);
  });

  it('crosses the border between the square and the North Meadow on cells that line up', () => {
    const space = committed('outdoors');
    const square = space.grid.rasters.find((raster) => raster.sector === 'EdariaSquare')!;
    const meadow = space.grid.rasters.find((raster) => raster.sector === 'NorthMeadow')!;
    expect(meadow.row + meadow.rows - square.row).toBe(0);

    const from = { x: 20.5, z: 3 };
    const path = search(space, from, { x: 20.5, z: -3 });

    expect(path.reached).toBe(true);
    expect(path.waypoints).toEqual([{ x: 20.5, z: -3 }]);
    expect(distance(walk(space, from, path), { x: 20.5, z: -3 })).toBeLessThan(1e-9);
  });

  it('ends a tap in the middle of the townhall at a reachable point beside it', () => {
    const space = committed('outdoors');
    const from = { x: 31.5, z: 4 };
    const inside = { x: 37.2, z: 4 };

    const path = search(space, from, inside);

    expect(path.reached).toBe(false);
    const end = walk(space, from, path);
    expect(canStand(space.collision, end, space.npcs)).toBe(true);
    expect(distance(end, inside)).toBeLessThan(distance(from, inside));
  });

  it('bounds the work of a search for a goal it cannot reach by the expansion cap', () => {
    const space = committed('outdoors');
    const from = { x: 20.5, z: 23 };

    const path = search(space, from, { x: 120, z: 120 });

    expect(path.capped).toBe(true);
    expect(path.expansions).toBe(PATHFINDING.maxExpansions);
    expect(path.reached).toBe(false);
    for (const [start, end] of legs(from, path)) expect(legWalkable(space.collision, start, end, [])).toBe(true);
  });
});

/**
 * Whether each goal is reachable, judged apart from the search: a flood fill from the start over the
 * same graph, with every edge judged by `legWalkable` itself rather than by the rasters, inside the
 * same window. The start steps to the nine cells round it, and where a raster holds its own cell to
 * every ring out to `SEED_RINGS`. Where all that is still no more than a pocket, it goes on in steps
 * of `MOVE_SUBSTEP`, each to the nine cells round it. A cell steps to its eight
 * neighbors, a diagonal only between clear cells. A goal a body can stand on is reached where
 * `legWalkable` takes a leg to it from a reachable cell within `GOAL_APPROACH` of it, or from the
 * start once any cell is reachable. Any other goal is reached where its own cell is reachable.
 */
class FloodFill {
  private readonly space: Space;
  private readonly clearCells = new Map<string, boolean>();
  private readonly clearEdges = new Map<string, boolean>();
  private readonly tiles = new Map<string, SpaceCollision>();

  constructor(space: Space) {
    this.space = space;
  }

  /** The centers of the cells reachable from the start within the window of the start and the goal. */
  reachable(from: Point, to: Point): Map<string, Point> {
    const margin = PATHFINDING.windowMargin;
    const firstCell = (at: number): number => Math.ceil(at / CELL - 0.5);
    const columns = [firstCell(Math.min(from.x, to.x) - margin), firstCell(Math.max(from.x, to.x) + margin)] as const;
    const rows = [firstCell(Math.min(from.z, to.z) - margin), firstCell(Math.max(from.z, to.z) + margin)] as const;
    const reachable = new Map<string, Point>();
    const queue: [number, number][] = [];
    const enter = (column: number, row: number): void => {
      reachable.set(`${column},${row}`, cellCenter(column, row));
      queue.push([column, row]);
    };
    const startColumn = Math.floor(from.x / CELL);
    const startRow = Math.floor(from.z / CELL);
    const enterRound = (point: Point, reach: number): void => {
      const [column, row] = [Math.floor(point.x / CELL), Math.floor(point.z / CELL)];
      for (let down = -reach; down <= reach; down += 1) {
        for (let across = -reach; across <= reach; across += 1) {
          if (reachable.has(`${column + across},${row + down}`) || !this.clearCell(column + across, row + down)) continue;
          if (legWalkable(this.space.collision, point, cellCenter(column + across, row + down), this.space.npcs)) enter(column + across, row + down);
        }
      }
    };
    const spread = (): void => {
      while (queue.length > 0) {
        const [column, row] = queue.pop()!;
        for (const [across, down] of NEIGHBORS) {
          const nextColumn = column + across;
          const nextRow = row + down;
          if (nextColumn < columns[0] || nextColumn >= columns[1] || nextRow < rows[0] || nextRow >= rows[1] || reachable.has(`${nextColumn},${nextRow}`))
            continue;
          if (!this.clearCell(nextColumn, nextRow)) continue;
          if (across !== 0 && down !== 0 && (!this.clearCell(nextColumn, row) || !this.clearCell(column, nextRow))) continue;
          if (this.clearEdge(column, row, nextColumn, nextRow)) enter(nextColumn, nextRow);
        }
      }
    };
    const held = this.heldCell(startColumn, startRow);
    enterRound(from, held ? SEED_RINGS : 1);
    spread();
    const steps = held ? [[0, 0]] : [];
    const stepped = new Set(['0,0']);
    for (const [across, down] of steps as [number, number][]) {
      if (reachable.size > POCKET_CELLS) break;
      const at = { x: from.x + across * MOVE_SUBSTEP, z: from.z + down * MOVE_SUBSTEP };
      enterRound(at, 1);
      spread();
      for (const next of [
        [across + 1, down],
        [across - 1, down],
        [across, down + 1],
        [across, down - 1],
      ]) {
        const to = { x: from.x + next[0]! * MOVE_SUBSTEP, z: from.z + next[1]! * MOVE_SUBSTEP };
        if (stepped.has(next.join()) || !legWalkable(this.space.collision, at, to, this.space.npcs)) continue;
        stepped.add(next.join());
        steps.push(next);
      }
    }
    return reachable;
  }

  /** Whether the cell is one a raster holds, its center in a sector's rect. */
  private heldCell(column: number, row: number): boolean {
    const center = cellCenter(column, row);
    return this.space.sectors.some((sector) => inHalfOpen(sectorRect(sector), center));
  }

  /** Whether the cell is one a raster holds and a body is clear there. */
  clearCell(column: number, row: number): boolean {
    const key = `${column},${row}`;
    let clear = this.clearCells.get(key);
    if (clear === undefined) {
      const center = cellCenter(column, row);
      clear = this.heldCell(column, row) && isClear(this.tile(center), center, RADIUS);
      this.clearCells.set(key, clear);
    }
    return clear;
  }

  /** `legWalkable` between two neighboring cells, judged once per edge over the features near it. */
  private clearEdge(column: number, row: number, nextColumn: number, nextRow: number): boolean {
    const from = cellCenter(column, row);
    const to = cellCenter(nextColumn, nextRow);
    const key = `${column},${row}:${nextColumn},${nextRow}`;
    let clear = this.clearEdges.get(key);
    if (clear === undefined) {
      clear = legWalkable(this.tile(from), from, to, this.space.npcs);
      this.clearEdges.set(key, clear);
    }
    return clear;
  }

  /** The features a body within a diagonal of a point in the point's 2 m tile can touch. */
  private tile(point: Point): SpaceCollision {
    const x = Math.floor(point.x / 2) * 2;
    const z = Math.floor(point.z / 2) * 2;
    const key = `${x},${z}`;
    let tile = this.tiles.get(key);
    if (tile === undefined) {
      tile = collisionNear(this.space.collision, { x, z, width: 2, depth: 2 }, RADIUS + CELL * Math.SQRT2);
      this.tiles.set(key, tile);
    }
    return tile;
  }
}

/** How near the goal a reachable cell must lie for the search to try a leg from it, as `GOAL_APPROACH` in the search. */
const GOAL_APPROACH = 1;

/** How many rings of cells round the start's own the search steps out to for its first cell, where a raster holds the start's cell. */
const SEED_RINGS = 4;

/** The most cells the search takes for a pocket it feels its way out of. */
const POCKET_CELLS = 80;

const NEIGHBORS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
] as const;

function cellCenter(column: number, row: number): Point {
  return { x: (column + 0.5) * CELL, z: (row + 0.5) * CELL };
}

/**
 * The nearest point to the goal outside the margin round every body, as a search moves it there:
 * of the points on each margin's edge nearest the goal, or nearest the walker at `from` for a body
 * the goal is the center of, and the points where two edges cross, the nearest outside them all, or
 * the goal itself where it lies outside them or none does.
 */
function expectedGoal(to: Point, bodies: readonly Body[], from: Point): Point {
  const edge = (body: Body): number => RADIUS + PATHFINDING.bodyMargin + body.radius;
  const outside = (point: Point): boolean => bodies.every((body) => distance(point, body) >= edge(body));
  if (outside(to)) return to;
  const onEdge = (body: Body, angle: number): Point => ({ x: body.x + Math.cos(angle) * edge(body), z: body.z + Math.sin(angle) * edge(body) });
  const candidates = bodies.flatMap((body, index) => {
    const out = distance(to, body) > 0 ? to : from;
    const bearing = Math.atan2(out.z - body.z, out.x - body.x);
    const crossings = bodies.slice(index + 1).flatMap((other) => {
      const apart = distance(body, other);
      if (apart >= edge(body) + edge(other) || apart <= Math.abs(edge(body) - edge(other))) return [];
      // The law of cosines gives the angle at the body between the other's center and either crossing.
      const spread = Math.acos((apart ** 2 + edge(body) ** 2 - edge(other) ** 2) / (2 * apart * edge(body)));
      const toOther = Math.atan2(other.z - body.z, other.x - body.x);
      return [onEdge(body, toOther - spread), onEdge(body, toOther + spread)];
    });
    return [...(distance(out, body) > 0 ? [onEdge(body, bearing)] : []), ...crossings];
  });
  const outsideAll = candidates.filter((candidate) => bodies.every((body) => distance(candidate, body) >= edge(body) - 1e-9));
  // Of points as near the goal, the one nearest the walker.
  const better = (candidate: Point, best: Point): boolean => {
    const nearer = distance(best, to) - distance(candidate, to);
    return nearer > 1e-9 || (nearer > -1e-9 && distance(candidate, from) < distance(best, from));
  };
  return outsideAll.reduce<Point | undefined>((best, candidate) => (best === undefined || better(candidate, best) ? candidate : best), undefined) ?? to;
}

function expectNear(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.z).toBeCloseTo(expected.z, 6);
}

function inHalfOpen(rect: Rect, point: Point): boolean {
  return point.x >= rect.x && point.x < rect.x + rect.width && point.z >= rect.z && point.z < rect.z + rect.depth;
}

/** How near the goal a body comes that steps straight up to it from the point, no further than a cell's diagonal. */
function stepUpTo(space: Space, from: Point, goal: Point): number {
  const away = distance(from, goal);
  let left = away;
  while (left > Math.max(0, away - CELL * Math.SQRT2)) {
    const share = 1 - Math.max(0, left - 0.01) / away;
    const next = { x: from.x + (goal.x - from.x) * share, z: from.z + (goal.z - from.z) * share };
    if (!legWalkable(space.collision, from, next, space.npcs)) return left;
    left = Math.max(0, left - 0.01);
  }
  return left;
}

/** The space with no ways through the gaps, which only the grid's cells and edges lead through. */
function gridAlone(space: Space): Space {
  return { ...space, grid: { ...space.grid, rasters: space.grid.rasters.map((raster) => ({ ...raster, gaps: undefined })) } };
}

describe('the search over the grid alone, against a flood fill over the same edge rule', () => {
  const QUERIES_PER_SPACE = 150;
  /** The outdoors is many times any room, so its queries run in as many tests, each within its time. */
  const OUTDOOR_PARTS = 3;
  const runs = [...WORLD.spaces.keys()].flatMap((spaceId) => {
    const parts = spaceId === OUTDOOR_SPACE_ID ? OUTDOOR_PARTS : 1;
    return Array.from({ length: parts }, (_, index) => ({ spaceId, part: index + 1, parts }));
  });

  it.each(runs)(
    'reaches every goal the flood fill reaches in $spaceId, and otherwise ends nearest it, or about as near by a shorter way ($part of $parts)',
    ({ spaceId, part, parts }) => {
      const space = gridAlone(committed(spaceId));
      const flood = new FloodFill(space);
      const random = seededSequence(hashString(`pathfinding ${spaceId} ${part}`));
      // Every seat's entries start a query first, since some lie where no cell center round them is clear, as between two chairs tucked to a table.
      const entries = space.sectors
        .flatMap((sector) => placedSeats(sector, BUNDLED).flatMap((seat) => seat.entries.map(({ point }) => point)))
        .filter((_, index) => index % parts === part - 1);
      let queries = 0;
      let reached = 0;
      while (queries < QUERIES_PER_SPACE / parts) {
        const sector = space.sectors[Math.floor(random() * space.sectors.length)]!;
        const rect = sectorRect(sector);
        const from = entries.shift() ?? { x: rect.x + random() * rect.width, z: rect.z + random() * rect.depth };
        if (!canStand(space.collision, from, space.npcs)) continue;
        const angle = random() * 2 * Math.PI;
        const reach = random() * Math.min(14, Math.max(rect.width, rect.depth));
        const to = { x: from.x + Math.cos(angle) * reach, z: from.z + Math.sin(angle) * reach };
        queries += 1;

        const path = search(space, from, to);
        for (const [start, end] of legs(from, path)) expect(legWalkable(space.collision, start, end, space.npcs)).toBe(true);
        expect(path.capped).toBe(false);
        expect(path.retries).toBe(0);

        const goal = expectedGoal(to, space.npcs, from);
        const reachable = flood.reachable(from, goal);
        const end = path.waypoints.at(-1) ?? from;
        const centers = [...reachable.values()];
        const expectShortOf = (): void => {
          const nearest = [from, ...centers].reduce((best, center) => (distance(center, goal) < distance(best, goal) - 1e-9 ? center : best));
          if (distance(end, goal) < distance(nearest, goal) + 1e-9) return;
          expect([from, ...centers]).toContainEqual(end);
          expect(stepUpTo(space, end, goal)).toBeLessThan(stepUpTo(space, nearest, goal) + 0.1 + MOVE_SUBSTEP);
          expect(walkedMeters(from, path)).toBeLessThan(walkedMeters(from, search(space, from, nearest)));
        };
        const outside = space.npcs.every((npc) => distance(goal, npc) >= RADIUS + PATHFINDING.bodyMargin + npc.radius - 1e-6);
        if (outside && isClear(space.collision, goal, RADIUS)) {
          const approaches = [...(reachable.size > 0 ? [from] : []), ...centers.filter((center) => distance(center, goal) <= GOAL_APPROACH)];
          const arrives = approaches.some((approach) => legWalkable(space.collision, approach, goal, space.npcs));
          expect(path.reached).toBe(arrives);
          if (arrives) {
            reached += 1;
            expectNear(end, goal);
          } else expectShortOf();
        } else {
          const goalCenter = reachable.get(`${Math.floor(goal.x / CELL)},${Math.floor(goal.z / CELL)}`);
          expect(path.reached).toBe(goalCenter !== undefined);
          if (goalCenter !== undefined) {
            reached += 1;
            expectNear(end, goalCenter);
          } else expectShortOf();
        }
      }
      expect(reached).toBeGreaterThan(0);
    },
    // Outdoors each part takes some seconds, past the default timeout on a busy runner.
    30_000,
  );
});

/** A key for a cell or a step of the space's grid, and the pair it was made from. */
const cellKey = (column: number, row: number): number => (column + 50_000) * 100_000 + row + 50_000;
const cellOf = (key: number): [number, number] => [Math.floor(key / 100_000) - 50_000, (key % 100_000) - 50_000];

/** A space's grid as its rasters give it, whole, with legs and steps judged over the features and the NPCs near them. */
class Ground {
  private readonly space: Space;
  private readonly cells = new Map<number, number>();
  private readonly tiles = new Map<number, { collision: SpaceCollision; npcs: Body[] }>();

  constructor(space: Space) {
    this.space = space;
    for (const { column, row, columns, cells } of space.grid.rasters) {
      cells.forEach((bits, index) => {
        if (bits !== 0) this.cells.set(cellKey(column + (index % columns), row + Math.floor(index / columns)), bits);
      });
    }
  }

  /** The cells the grid's edges lead to from the one the point lies in. */
  reachable(from: Point): Set<number> {
    const reachable = new Set([cellKey(Math.floor(from.x / CELL), Math.floor(from.z / CELL))]);
    // A set hands out what is added while it is walked, so this runs until no cell is left to go on to.
    for (const key of reachable) {
      const [column, row] = cellOf(key);
      const crowded = this.near(cellCenter(column, row)).npcs.length > 0;
      for (const [index, [across, down]] of NEIGHBORS.entries()) {
        const next = cellKey(column + across, row + down);
        // The first four neighbors lie along the edges this cell holds, and the last four hold the edge back to it.
        const bits = index < 4 ? this.cells.get(key)! : this.cells.get(next);
        if (reachable.has(next) || !this.cells.has(next) || (bits! & (2 << (index % 4))) === 0) continue;
        if (across !== 0 && down !== 0 && (!this.cells.has(cellKey(column + across, row)) || !this.cells.has(cellKey(column, row + down)))) continue;
        if (!crowded || this.leg(cellCenter(column, row), cellCenter(column + across, row + down))) reachable.add(next);
      }
    }
    return reachable;
  }

  leg(from: Point, to: Point): boolean {
    const { collision, npcs } = this.near(from);
    return legWalkable(collision, from, to, npcs);
  }

  step(from: Point, to: Point): boolean {
    const { collision, npcs } = this.near(from);
    return isLegalMove(collision, from, to, RADIUS, npcs);
  }

  /** What a leg of a cell or two from a point in the point's 2 m tile can touch. */
  private near(point: Point): { collision: SpaceCollision; npcs: Body[] } {
    const middle = { x: (Math.floor(point.x / 2) + 0.5) * 2, z: (Math.floor(point.z / 2) + 0.5) * 2 };
    const key = cellKey(Math.floor(point.x / 2), Math.floor(point.z / 2));
    let tile = this.tiles.get(key);
    if (tile === undefined) {
      tile = {
        collision: collisionNear(this.space.collision, { x: middle.x - 1, z: middle.z - 1, width: 2, depth: 2 }, 1),
        npcs: this.space.npcs.filter((npc) => distance(npc, middle) < 4),
      };
      this.tiles.set(key, tile);
    }
    return tile;
  }
}

describe('a dreamer in a tight spot', () => {
  it('walks out from between two tables, though the clear cells there lead nowhere', () => {
    const turned = (id: string, x: number, z: number, side: number, yaw: number): Blocker => ({ ...blocker(id, x - side / 2, z - side / 2, side, side), yaw });
    const space = field([
      turned('table-north', 7.2, 8.8, 0.84, 0),
      turned('stool-north-east', 7.446, 9.477, 0.32, 20),
      turned('stool-north-west', 6.523, 8.554, 0.32, 250),
      turned('table-south', 6.2, 10.7, 0.84, 0),
      turned('stool-south-east', 6.663, 10.148, 0.32, 140),
      turned('stool-south-west', 5.523, 10.454, 0.32, 250),
    ]);
    const from = { x: 6.88, z: 9.64 };
    expect(isClear(space.collision, centerOfCell(from), RADIUS)).toBe(true);

    for (const to of [
      { x: 4, z: 8 },
      { x: 9, z: 11 },
    ]) {
      const path = search(space, from, to);

      expect(path.reached).toBe(true);
      expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
      expect(search(space, to, from).reached).toBe(true);
    }
  });

  it('goes through a gap whose way out begins on a corner of four cells, though the edges on from one of them are left out', () => {
    // Out of the gap the way leads on from (10, 5.25), a corner of the cell in column 40 and row 21.
    const wide = 2 * RADIUS + 0.02;
    const space = field([blocker('west', 0, 4.8, 10 - wide / 2, 0.4), blocker('east', 10 + wide / 2, 4.8, 10 - wide / 2, 0.4)]);
    expect(space.grid.rasters[0]!.gaps!.map(({ point }) => point)).toContainEqual({ x: 10, z: 5.25 });
    const from = { x: 5, z: 2 };
    const to = { x: 5, z: 8 };

    const path = findPath(space.grid, from, to, [], new Set(['40,21:39,22', '40,21:40,22']));

    expect(path.reached).toBe(true);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  it('feels its way out of a nook whose mouth lies off every cell and every straight line', () => {
    // The mouth is 0.7 m wide and half a meter long, about x 10.25, which lies halfway between two cells.
    const space = field([
      blocker('west', 8.7, 8.2, 0.3, 2.3),
      blocker('north', 8.7, 7.9, 3, 0.3),
      blocker('east', 11.5, 8.2, 0.3, 2.3),
      blocker('mouth-west', 9, 10, 0.9, 0.5),
      blocker('mouth-east', 10.6, 10, 0.9, 0.5),
    ]);
    const from = { x: 11, z: 8.8 };
    const to = { x: 15, z: 5 };

    const path = search(space, from, to);

    expect(path.reached).toBe(true);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  /**
   * Every spot a dreamer comes to in steps from the ground round a door, held against the search: a tap has to
   * lead back out of it. Only the spots no neighboring cell of that ground is a leg away from are searched from.
   */
  it.each([...WORLD.spaces.keys()])(
    'finds a way back out of every spot of %s a dreamer can step to, however narrow',
    (spaceId) => {
      const space = committed(spaceId);
      const held = WORLD.spaces.get(spaceId)!;
      const ground = new Ground(space);
      const doorway = held.sectors.flatMap((sector) => sector.doors.flatMap((door) => resolveDoor(sector, door, BUNDLED)?.arrival ?? []))[0]!;
      const reached = ground.reachable(doorway);
      const joined = (point: Point, reach: number): boolean =>
        [0, ...(reach === 0 ? [] : [-1, 1])].some((across) =>
          [0, ...(reach === 0 ? [] : [-1, 1])].some((down) => {
            const [column, row] = [Math.floor(point.x / CELL) + across, Math.floor(point.z / CELL) + down];
            return reached.has(cellKey(column, row)) && ground.leg(point, cellCenter(column, row));
          }),
        );

      const perCell = Math.round(CELL / MOVE_SUBSTEP);
      const spotAt = ([across, down]: readonly [number, number]): Point => ({ x: (across + 0.5) * MOVE_SUBSTEP, z: (down + 0.5) * MOVE_SUBSTEP });
      const seen = new Set<number>();
      const spots: { at: [number, number]; from: Point }[] = [];
      const stepFrom = (at: readonly [number, number], from: Point): void => {
        for (const [across, down] of NEIGHBORS) {
          const next: [number, number] = [at[0] + across, at[1] + down];
          if ((across !== 0 && down !== 0) || seen.has(cellKey(...next))) continue;
          const off = !joined(spotAt(next), 0);
          if (off && !ground.step(spotAt(at), spotAt(next))) continue;
          seen.add(cellKey(...next));
          if (off) spots.push({ at: next, from });
        }
      };
      for (const key of reached) {
        const [column, row] = cellOf(key);
        if (NEIGHBORS.every(([across, down]) => reached.has(cellKey(column + across, row + down)))) continue;
        for (let across = 0; across < perCell; across += 1) {
          for (let down = 0; down < perCell; down += 1) {
            const at: [number, number] = [column * perCell + across, row * perCell + down];
            if (joined(spotAt(at), 0)) stepFrom(at, cellCenter(column, row));
          }
        }
      }
      for (const { at, from } of spots) stepFrom(at, from);

      const shut = spots.filter(({ at, from }) => !joined(spotAt(at), 1) && !search(space, spotAt(at), from).reached).map(({ at }) => spotAt(at));
      expect(shut).toEqual([]);
    },
    60_000,
  );
});

describe('the edge rule', () => {
  it('never takes a gap narrower than a body between two clear cells, and goes round it', () => {
    // Two thin walls on one line leave a 0.38 m gap, with the cells either side of the line clear.
    const space = field([blocker('west', 2, 10, 7.935, 0.004), blocker('east', 10.315, 10, 7.685, 0.004)]);
    const below = { x: 10.125, z: 9.875 };
    const above = { x: 10.125, z: 10.125 };
    expect(isClear(space.collision, below, RADIUS) && isClear(space.collision, above, RADIUS)).toBe(true);
    const from = { x: 10.125, z: 8 };
    const to = { x: 10.125, z: 12 };

    const path = search(space, from, to);

    expect(path.reached).toBe(true);
    expect(path.retries).toBe(0);
    for (const [start, end] of legs(from, path)) {
      const crossing = start.x + ((end.x - start.x) * (10 - start.z)) / (end.z - start.z);
      if ((start.z - 10) * (end.z - 10) < 0) expect(crossing < 2 || crossing > 18).toBe(true);
    }
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  it('takes a gap a body fits through by centimeters, however it lies to the cells and at whatever slant', () => {
    for (const degrees of [0, 20, 45, 70]) {
      for (const shift of [0, 0.06, 0.12, 0.18]) {
        // Two walls end to end leave a gap 0.42 m wide, turned about its middle.
        const middle = { x: 10 + shift, z: 10 - shift / 2 };
        const along = headingVector(heading(degrees));
        const at = (ahead: number, aside: number): Point => ({
          x: middle.x + along.x * ahead + along.z * aside,
          z: middle.z + along.z * ahead - along.x * aside,
        });
        const wall = (id: string, side: 1 | -1): Blocker => {
          const center = at(side * 2.21, 0);
          return { id, x: center.x - 0.1, z: center.z - 2, width: 0.2, depth: 4, yaw: degrees };
        };
        const space = field([wall('one', 1), wall('other', -1)]);
        const from = at(0, -1.5);
        const to = at(0.8, 1.5);

        const path = search(space, from, to);

        const label = `${degrees} degrees, ${shift} m`;
        expect(path.reached, label).toBe(true);
        expect(walkedMeters(from, path), label).toBeLessThan(3.4);
        expect(distance(walk(space, from, path), to), label).toBeLessThan(1e-9);
      }
    }
  });

  it('has one point where the cells lead on from a gap at once, and each of its ways once', () => {
    // A gap whose middle is the corner of four cells, so a leg takes it to either side.
    const { grid } = field([blocker('west', 0, 9.95, 9.75, 0.1), blocker('east', 10.25, 9.95, 9.75, 0.1)]);
    const points = grid.rasters[0]!.gaps!;
    const middle = points.filter(({ point }) => distance(point, { x: 10, z: 10 }) < 1e-9);
    expect(middle).toHaveLength(1);
    expect(middle[0]!.cells.length).toBeGreaterThan(0);
    expect(points.filter(({ next }) => new Set(next).size < next.length)).toEqual([]);
  });

  it('goes beside a body who stands in an opening by centimeters, however it lies to the cells', () => {
    const missed: string[] = [];
    for (const shift of [0, 0.06, 0.12, 0.18]) {
      for (const spare of [0.02, 0.06, 0.1]) {
        // The guard fills the opening of a wall from edge to edge, but for the walker's own width, the margin they keep, and the spare.
        const west = 10 + shift;
        const guard = { x: west + 2 * RADIUS + PATHFINDING.bodyMargin + spare + RADIUS, z: 10.15, radius: RADIUS };
        const east = guard.x + RADIUS + 0.1;
        const space = field([blocker('west', 0, 10, west, 0.3), blocker('east', east, 10, 20 - east, 0.3)]);
        const from = { x: west, z: 8.5 };
        const to = { x: west + 0.3, z: 11.8 };
        const path = search(space, from, to, [guard]);
        if (!path.reached || distance(walk(space, from, path, [guard]), to) > 1e-9) missed.push(`${spare} m to spare, moved ${shift} m`);
      }
    }
    expect(missed).toEqual([]);
  });

  it('leaves an arrival point another dreamer shares', () => {
    const space = field();
    const shared = { x: 10, z: 10 };
    const dreamer = { ...shared, radius: RADIUS };
    const to = { x: 13, z: 10.4 };

    const path = search(space, shared, to, [dreamer]);

    expect(path.reached).toBe(true);
    expect(path.waypoints.at(-1)).toEqual(to);
    expect(distance(walk(space, shared, path, [dreamer]), to)).toBeLessThan(1e-9);
  });

  it('ends a tap a few centimeters from a wall face at the center of its cell, without running again', () => {
    const space = field([blocker('wall', 10.18, 5, 1, 10)]);
    const to = { x: 9.99, z: 8.1 };
    expect(canStand(space.collision, to, [])).toBe(false);

    const path = search(space, { x: 5, z: 8.1 }, to);

    expect(path.reached).toBe(true);
    expect(path.retries).toBe(0);
    expect(path.waypoints.at(-1)).toEqual(centerOfCell(to));
  });

  it('ends a tap a body can stand on beside a wall at the tap itself, though the center of its cell lies in the wall', () => {
    const space = field([blocker('wall', 10.3, 5, 1, 10)]);
    const to = { x: 10.05, z: 8.1 };
    expect(canStand(space.collision, to, [])).toBe(true);
    expect(isClear(space.collision, centerOfCell(to), RADIUS)).toBe(false);
    const from = { x: 5, z: 8.1 };

    const path = search(space, from, to);

    expect(path.reached).toBe(true);
    expect(path.waypoints).toEqual([to]);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  it('ends a tap no body can stand on, whose cell center lies in the wall too, at the reachable cell nearest it', () => {
    const space = field([blocker('wall', 10.3, 5, 1, 10)]);
    const to = { x: 10.3, z: 8.1 };
    expect(isClear(space.collision, to, RADIUS) || isClear(space.collision, centerOfCell(to), RADIUS)).toBe(false);
    const from = { x: 5, z: 8.1 };

    const path = search(space, from, to);

    expect(path.reached).toBe(false);
    expect(path.waypoints.at(-1)).toEqual({ x: 9.875, z: 8.125 });
    expect(distance(walk(space, from, path), { x: 9.875, z: 8.125 })).toBeLessThan(1e-9);
  });

  it("ends a tap in the middle of a wall on the walker's own side, though the grid comes nearer to it on the other", () => {
    // The wall keeps a body's center out from 10.085 to 11.085, whose middle is 10.585, and has one way round.
    const space = field([blocker('wall', 10.285, 3, 0.6, 17)]);
    const end = (from: Point, x: number): Point => search(space, from, { x, z: 12.9 }).waypoints.at(-1)!;
    const near = { x: 9.875, z: 12.875 };
    const far = { x: 11.125, z: 12.875 };
    const [west, east] = [
      { x: 8.6, z: 12.6 },
      { x: 12.6, z: 12.6 },
    ];

    expect(distance(far, { x: 10.6, z: 12.9 })).toBeLessThan(distance(near, { x: 10.6, z: 12.9 }) - 0.15);
    expect([end(west, 10.6), end(east, 10.6)]).toEqual([near, far]);
    // Nearer the wall's other side, the tap still leads round to it.
    expect([end(west, 10.7), end(east, 10.4)]).toEqual([far, near]);
  });

  it('ends a tap in the middle of a wall on the near side once that saves more than a meter, and goes round for less', () => {
    // The cell nearest the tap lies on the wall's far side. The wall ends level with the walker, or 40 cm further on.
    const from = { x: 9.6, z: 12.9 };
    const [short, long] = [0, 0.4].map((past) => {
      const space = field([blocker('wall', 10.05, 3, 0.1, 9.9 + past)]);
      const { waypoints } = search(space, from, { x: 10.1, z: 12.9 });
      return { end: waypoints.at(-1)!.x, round: walkedMeters(from, search(space, from, { x: 10.375, z: 12.875 })) };
    });

    expect(long!.round).toBeLessThan(2.1);
    expect([short!.end, long!.end]).toEqual([10.125, 9.625]);
  });

  it('takes one straight leg between any two points of an open room', () => {
    const space = field();
    const random = seededSequence(hashString('open room'));
    for (let query = 0; query < 20; query += 1) {
      const from = { x: 0.5 + random() * 19, z: 0.5 + random() * 19 };
      const to = { x: 0.5 + random() * 19, z: 0.5 + random() * 19 };

      expect(search(space, from, to).waypoints).toEqual([to]);
    }
  });

  /** A leg through the body's center nears it before leaving, which the follower's substeps refuse, so the path leaves the other way. */
  it('walks out of a body it overlaps only away from its center, and still arrives', () => {
    const space = field();
    const body = { x: 10, z: 10, radius: SOMNIO_CONSTANTS.playerRadius };
    const from = { x: 10.01, z: 10 };
    const to = { x: 9, z: 10 };

    expect(legWalkable(space.collision, from, to, [body])).toBe(false);
    expect(legWalkable(space.collision, from, { x: 11, z: 10 }, [body])).toBe(true);
    const path = search(space, from, to, [body]);
    expect(path.reached).toBe(true);
    expect(distance(walk(space, from, path, [body]), to)).toBeLessThan(1e-9);
  });

  /** Each leg runs along `z = lineZ`, which passes the body's center within contact plus the margin but not within contact. */
  describe('keeps the margin from a body only where a leg starts clear of it by the margin', () => {
    const body = { x: 10, z: 10, radius: RADIUS };
    const lineZ = body.z + RADIUS + body.radius + PATHFINDING.bodyMargin / 2;

    it('lets a leg starting within the margin pass by in contact', () => {
      const from = { x: body.x - 0.1, z: lineZ };
      expect(distance(from, body)).toBeLessThan(RADIUS + body.radius + PATHFINDING.bodyMargin);

      expect(legWalkable(field().collision, from, { x: 15, z: lineZ }, [body])).toBe(true);
    });

    it('refuses a leg starting clear of it that would pass within the margin', () => {
      const space = field();
      const from = { x: body.x - 3, z: lineZ };
      const to = { x: body.x + 3, z: lineZ };

      expect(legWalkable(space.collision, from, to, [body])).toBe(false);
      expect(search(space, from, to, [body]).waypoints).not.toEqual([to]);
    });
  });

  /**
   * Every leg but one square across their line nears one of the two centers, so a rule judging each
   * body alone leaves almost no way out. Just clear of them, within the margin, a leg toward either
   * would come into contact.
   */
  it.each([
    { name: 'it overlaps', offset: 0.08 },
    { name: 'it is just clear of', offset: 0.61 },
  ])('walks out from between two bodies $name on opposite sides, and arrives', ({ offset }) => {
    const space = committed('EdariaArena');
    const from = { x: 2.882, z: 3.375 };
    const to = { x: 9, z: 3.4 };
    const bodies = [-offset, offset].map((along) => ({ x: from.x + along, z: from.z, radius: RADIUS }));

    const path = search(space, from, to, bodies);

    expect(path.reached).toBe(true);
    expect(distance(walk(space, from, path, bodies), to)).toBeLessThan(1e-9);
  });

  it('ends a tap inside the margins of a fallen dreamer and a Healer beside them outside both, within touch of the fallen', () => {
    const space = field();
    const fallen = { x: 10, z: 10, radius: RADIUS };
    const healer = { x: 10.697, z: 9.434, radius: RADIUS };
    const bodies = [fallen, healer];
    const from = { x: 8, z: 12 };
    const tap = { x: 10.04, z: 9.901 };

    const path = search(space, from, tap, bodies);

    expect(path.reached).toBe(true);
    const end = walk(space, from, path, bodies);
    expectNear(end, expectedGoal(tap, bodies, from));
    for (const body of bodies) expect(distance(end, body)).toBeGreaterThanOrEqual(RADIUS + PATHFINDING.bodyMargin + body.radius);
    expect(reaches(end, fallen)).toBe(true);
  });

  /** The goal is moved up out of the notch between the two, which no cell within reach of it can leg into, only a leg from the south can. */
  it('ends a tap between two bodies by a leg from the start, which no cell near it reaches', () => {
    const space = field();
    const bodies = [9.3505, 10.6495].map((x) => ({ x, z: 10, radius: 0.3 }));
    const from = { x: 10, z: 12 };
    const tap = { x: 10, z: 10.01 };

    const path = search(space, from, tap, bodies);

    expect(path.reached).toBe(true);
    expectNear(walk(space, from, path, bodies), expectedGoal(tap, bodies, from));
  });

  /** A walk toward a body heads for its center, which lies as near every point of its edge. The body aside must not draw the goal to its own edge. */
  it('ends a walk toward the center of a body straight out from it toward the walker, within touch', () => {
    const space = field();
    const target = { x: 14, z: 10, radius: RADIUS };
    const aside = { x: 10, z: 14, radius: RADIUS };
    const bodies = [target, aside];
    const from = { x: 8, z: 10 };

    const path = search(space, from, target, bodies);

    expect(path.reached).toBe(true);
    const end = walk(space, from, path, bodies);
    expectNear(end, expectedGoal(target, bodies, from));
    expectNear(end, { x: 14 - (RADIUS + PATHFINDING.bodyMargin + RADIUS), z: 10 });
    expect(reaches(end, target)).toBe(true);
  });

  /**
   * Every point of the target's edge lies as near its center, where the edges of the two bodies meet too,
   * so only a preference for the walker's side keeps the goal off the target's flank.
   */
  it.each([
    ['listed first', true],
    ['listed second', false],
  ])('ends a walk toward the center of a body straight out toward the walker though a body close beside it is %s', (_order, targetFirst) => {
    const space = field();
    const target = { x: 14, z: 10, radius: RADIUS };
    const beside = { x: 14.6, z: 10.6, radius: RADIUS };
    const bodies = targetFirst ? [target, beside] : [beside, target];
    const from = { x: 8, z: 10 };

    const path = search(space, from, target, bodies);

    expect(path.reached).toBe(true);
    const end = walk(space, from, path, bodies);
    expectNear(end, expectedGoal(target, bodies, from));
    expectNear(end, { x: 14 - (RADIUS + PATHFINDING.bodyMargin + RADIUS), z: 10 });
  });

  it('plans round a body standing on the line and still arrives', () => {
    const space = field();
    const from = { x: 5, z: 10 };
    const to = { x: 15, z: 10 };
    const body = { x: 10, z: 10, radius: SOMNIO_CONSTANTS.npcRadius };

    const path = search(space, from, to, [body]);

    expect(path.reached).toBe(true);
    expect(path.waypoints.length).toBeGreaterThan(1);
    for (const [start, end] of legs(from, path)) {
      for (let sample = 0; sample <= 100; sample += 1) {
        const at = { x: start.x + ((end.x - start.x) * sample) / 100, z: start.z + ((end.z - start.z) * sample) / 100 };
        expect(distance(at, body)).toBeGreaterThanOrEqual(RADIUS + body.radius);
      }
    }
    expect(distance(walk(space, from, path, [body]), to)).toBeLessThan(1e-9);
  });

  it('finds no path from a sector whose raster has not arrived, even to a goal one leg away in a sector whose raster has', () => {
    const west = outdoorSector('West', { x: 0, z: 0 });
    const east = outdoorSector('East', { x: 20, z: 0 });
    const collision = buildSpaceCollision({ id: 'outdoors', sectors: [west, east] }, TEST_REGISTRY);
    const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, east))] };
    // Every cell round the start lies in the sector with no raster.
    const from = { x: 19.6, z: 10 };
    const to = { x: 20.6, z: 10 };
    expect(legWalkable(collision, from, to, [])).toBe(true);

    const path = findPath(grid, from, to, [], new Set());

    expect(path).toMatchObject({ reached: false, waypoints: [] });
  });

  it('leaves out an edge a leg could not take where the rasters are older than the collision, and keeps it out across re-plans', () => {
    const open = field();
    const post = field([blocker('post', 9.9, 9.9, 0.2, 0.2)]);
    const grid = { collision: post.collision, rasters: open.grid.rasters };
    const from = { x: 5, z: 10 };
    const to = { x: 15, z: 10 };
    const excluded = new Set<string>();

    const first = findPath(grid, from, to, [], excluded);
    expect(first.retries).toBe(PATHFINDING.maxRetries);
    expect(first.reached).toBe(false);
    expect(excluded.size).toBe(PATHFINDING.maxRetries);

    let path = first;
    for (let replan = 0; replan < 4 && !path.reached; replan += 1) {
      path = findPath(grid, from, to, [], excluded);
      for (const [start, end] of legs(from, path)) expect(legWalkable(post.collision, start, end, [])).toBe(true);
    }
    expect(path.reached).toBe(true);
    expect(distance(walk(post, from, path), to)).toBeLessThan(1e-9);
    // The last run alone, over the edges left by then: what a search expanded is the work of all its runs.
    const { retries, expansions } = findPath(grid, from, to, [], excluded);
    expect({ retries, dearer: path.expansions > expansions }).toEqual({ retries: 0, dearer: true });
  });
});

describe('a walker of another radius', () => {
  /** A hedge across the field with a gap a dreamer fits through, 0.7 m wide. */
  const GAPPED = [blocker('north', 10, 0, 0.3, 9.65), blocker('south', 10, 10.35, 0.3, 9.65)];
  const from = { x: 8, z: 10 };
  const to = { x: 12, z: 10 };

  function gridFor(radius: number): PathGrid {
    const { collision, sectors } = field(GAPPED);
    return { collision, rasters: sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector, radius))), radius };
  }

  it('comes through a gap wide enough for it alone', () => {
    const passes = (radius: number): boolean => findPath(gridFor(radius), from, to, [], new Set()).reached;
    expect([0.25, 0.3, 0.4].map(passes)).toEqual([true, true, false]);
  });

  it('has the same raster whether it takes over what a wider body can walk or not', () => {
    const { collision, sectors } = field(GAPPED);
    const inputs = (radius: number) => walkRasterInputs(collision, sectors[0]!, radius);
    expect(rasterizeWalkable(inputs(0.25), rasterizeWalkable(inputs(0.4)))).toEqual(rasterizeWalkable(inputs(0.25)));
  });
});

describe('a path that keeps to its region', () => {
  const HEDGE = [blocker('hedge', 10, 4, 0.3, 12)];
  const from = { x: 8, z: 10 };
  const beyond = { x: 13, z: 10 };

  /** The field's grid kept to the points within `reach` of the start. */
  function within(reach: number): PathGrid {
    return { ...field(HEDGE).grid, within: { rect: pointRect(from), reach } };
  }

  it('finds a way round only where the region holds one', () => {
    expect(findPath(within(8), from, beyond, [], new Set()).reached).toBe(true);
    const short = findPath(within(6), from, beyond, [], new Set());
    expect(short.reached).toBe(false);
    expect(short.waypoints.filter((point) => distance(point, from) > 6)).toEqual([]);
  });

  it('explores the ground a search comes to, round the same bodies', () => {
    const targets = Array.from({ length: 24 }, (_, index) => ({ x: from.x + 5 * Math.cos(index / 4), z: from.z + 5 * Math.sin(index / 4) }));
    const body = { x: 10.2, z: 16.9, radius: 0.6 };
    const wrong = [6, 8].flatMap((reach) =>
      [[], [body]].flatMap((bodies) => {
        const ground = exploreGround(within(reach), from, bodies)!;
        expect(isExplored(ground, from)).toBe(true);
        return targets.filter((target) => {
          const { reached } = findPathBeside(within(reach), from, pointTarget(target, 0.8), bodies, new Set());
          return reached !== distance(nearestExplored(ground, target), target) <= 0.75;
        });
      }),
    );
    expect(wrong).toEqual([]);
  });
});
