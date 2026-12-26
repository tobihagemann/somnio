import type { Blocker } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, collisionNear, isClear, npcBodies, resolveMove } from '../src/collision.ts';
import type { Body, SpaceCollision } from '../src/collision.ts';
import { reaches } from '../src/combat.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { distance } from '../src/geometry.ts';
import type { Point, Rect } from '../src/geometry.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import { PATHFINDING, findPath, legWalkable, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import type { FoundPath, PathGrid } from '../src/pathfinding.ts';
import { sectorRect } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { placedSeats } from '../src/seats.ts';
import { OUTDOOR_SPACE_ID, buildWorld, resolveDoor } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerRadius;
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
      npcs: npcBodies(held),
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
    { name: 'from the Library door to the well', space: 'outdoors', from: libraryDoor.arrival, to: { x: 20.5, z: 22.5 } },
    { name: 'from the square through the north gate into the North Meadow', space: 'outdoors', from: { x: 20.5, z: 23 }, to: { x: 20, z: -10 } },
    { name: 'across the inn round its table', space: 'EdariaInn', from: { x: 6.4, z: 2 }, to: { x: 1.75, z: 7.2 } },
    // Each of these strips lies between two chairs tucked to the long table, too narrow for any cell center within a cell of it.
    { name: 'out from between the north chairs of the long table to the hearth', space: 'EdariaInn', from: { x: 5.25, z: 5.01 }, to: { x: 3.4, z: 1.6 } },
    { name: 'out from between the south chairs of the long table to the hearth', space: 'EdariaInn', from: { x: 5.25, z: 6.49 }, to: { x: 3.4, z: 1.6 } },
    { name: 'round the townhall', space: 'outdoors', from: { x: 31.5, z: 2 }, to: { x: 38, z: 9.5 } },
  ];

  it.each(routes)('reaches the goal $name and walks there', ({ space: spaceId, from, to }) => {
    const space = committed(spaceId);
    expect(canStand(space.collision, to, space.npcs)).toBe(true);

    const path = search(space, from, to);

    expect(path.reached).toBe(true);
    expect(path.waypoints.at(-1)).toEqual(to);
    expect(distance(walk(space, from, path), to)).toBeLessThan(1e-9);
  });

  it("steps from between two chairs tucked to the inn's long table onto the nearer chair's entry there, though its cell center lies in what blocks", () => {
    const space = committed('EdariaInn');
    const from = { x: 5.25, z: 5.01 };
    const chair = placedSeats(space.sectors[0]!, BUNDLED).find((seat) => seat.ref.placementId === 'chair-2')!;
    const entry = chair.entries.reduce((nearest, candidate) => (distance(candidate.point, from) < distance(nearest.point, from) ? candidate : nearest)).point;
    expect(distance(entry, from)).toBeLessThan(0.1);
    expect(isClear(space.collision, centerOfCell(entry), RADIUS)).toBe(false);

    const path = search(space, from, entry);

    expect(path.reached).toBe(true);
    expect(path.waypoints).toEqual([entry]);
    expect(distance(walk(space, from, path), entry)).toBeLessThan(1e-9);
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
 * same window. The start steps to the nine cells round it. Where none of those takes it and a raster
 * holds its own cell, it steps to the next ring out, up to `SEED_RINGS`. A cell steps to its eight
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
    const rings = this.heldCell(startColumn, startRow) ? SEED_RINGS : 1;
    for (let ring = 1; ring <= rings && queue.length === 0; ring += 1) {
      for (let row = startRow - ring; row <= startRow + ring; row += 1) {
        for (let column = startColumn - ring; column <= startColumn + ring; column += 1) {
          if (ring > 1 && Math.max(Math.abs(row - startRow), Math.abs(column - startColumn)) < ring) continue;
          if (this.clearCell(column, row) && legWalkable(this.space.collision, from, cellCenter(column, row), this.space.npcs)) enter(column, row);
        }
      }
    }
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

describe('the search against a flood fill over the same edge rule', () => {
  const QUERIES_PER_SPACE = 150;
  /** The outdoors is many times any room, so its queries run in as many tests, each within its time. */
  const OUTDOOR_PARTS = 3;
  const runs = [...WORLD.spaces.keys()].flatMap((spaceId) => {
    const parts = spaceId === OUTDOOR_SPACE_ID ? OUTDOOR_PARTS : 1;
    return Array.from({ length: parts }, (_, index) => ({ spaceId, part: index + 1, parts }));
  });

  it.each(runs)(
    'reaches every goal the flood fill reaches in $spaceId, and otherwise ends nearest it ($part of $parts)',
    ({ spaceId, part, parts }) => {
      const space = committed(spaceId);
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
        const nearest = Math.min(distance(from, goal), ...centers.map((center) => distance(center, goal)));
        const outside = space.npcs.every((npc) => distance(goal, npc) >= RADIUS + PATHFINDING.bodyMargin + npc.radius - 1e-6);
        if (outside && isClear(space.collision, goal, RADIUS)) {
          const approaches = [...(reachable.size > 0 ? [from] : []), ...centers.filter((center) => distance(center, goal) <= GOAL_APPROACH)];
          const arrives = approaches.some((approach) => legWalkable(space.collision, approach, goal, space.npcs));
          expect(path.reached).toBe(arrives);
          if (arrives) {
            reached += 1;
            expectNear(end, goal);
          } else expect(distance(end, goal)).toBeCloseTo(nearest, 9);
        } else {
          const goalCenter = reachable.get(`${Math.floor(goal.x / CELL)},${Math.floor(goal.z / CELL)}`);
          expect(path.reached).toBe(goalCenter !== undefined);
          if (goalCenter !== undefined) {
            reached += 1;
            expectNear(end, goalCenter);
          } else expect(distance(end, goal)).toBeCloseTo(nearest, 9);
        }
      }
      expect(reached).toBeGreaterThan(0);
    },
    // Outdoors each part takes some seconds, past the default timeout on a busy runner.
    30_000,
  );
});

describe('the edge rule', () => {
  it('never takes a gap narrower than a body between two clear cells, and goes round it', () => {
    // Two thin walls on one line leave a 0.55 m gap, with the cells either side of the line clear.
    const space = field([blocker('west', 2, 10, 7.85, 0.004), blocker('east', 10.4, 10, 7.6, 0.004)]);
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
    const space = field([blocker('wall', 10.4, 5, 1, 10)]);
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
    const space = field([blocker('wall', 10.4, 5, 1, 10)]);
    const to = { x: 10.3, z: 8.1 };
    expect(isClear(space.collision, to, RADIUS) || isClear(space.collision, centerOfCell(to), RADIUS)).toBe(false);
    const from = { x: 5, z: 8.1 };

    const path = search(space, from, to);

    expect(path.reached).toBe(false);
    expect(path.waypoints.at(-1)).toEqual({ x: 9.875, z: 8.125 });
    expect(distance(walk(space, from, path), { x: 9.875, z: 8.125 })).toBeLessThan(1e-9);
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
      const from = { x: body.x - 0.15, z: lineZ };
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
  });
});
