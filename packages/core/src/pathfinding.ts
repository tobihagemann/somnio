import type { SectorView } from '@somnio/protocol';
import { MOVE_SUBSTEP, bodiesBlockLine, collisionNear, isClear } from './collision.ts';
import type { Body, SpaceCollision } from './collision.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { GAP_ROOM, gapsIn } from './gaps.ts';
import type { Gap } from './gaps.ts';
import { distance, rectBetween, rectContains } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import { metersFrom, nearestOfTarget, pointTarget } from './reach.ts';
import type { ReachTarget } from './reach.ts';
import { sectorRect } from './sector.ts';

/**
 * Paths a walker can follow, found on one grid of square cells anchored at the space's origin, so
 * the cells of neighboring sectors line up and a path crosses a border on shared neighbors.
 *
 * Every part judges a step by one rule, `legWalkable`'s: the search over the grid's edges, the legs
 * that join it to the start and the goal, the string-pulling of its cells into legs, and the retry
 * without an edge a leg found unwalkable. A part that judged by a looser rule would hand another a step it refuses. A
 * search applies it over the collision cut into tiles, which answer every point as the whole
 * collision would.
 *
 * A gap a body fits through with centimeters to spare lies between the cell centers. So a dreamer's
 * search also goes through points of its own in each gap (`GapPoint`): the raster's between two
 * things of the world, and the search's beside the bodies it plans round.
 */

export const PATHFINDING = {
  /** The side of a cell. */
  cell: 0.25,
  /** How far beyond the start and the goal a search looks. */
  windowMargin: 10,
  /** The most cells one search expands. */
  maxExpansions: 30_000,
  /** How far from the start a body is planned round. */
  bodyRange: 16,
  /** Room kept between the walker and a body it plans round, and where a goal within that room is moved out to. */
  bodyMargin: 0.05,
  /** How many times one search runs again without an edge its legs could not take. */
  maxRetries: 3,
} as const;

const RADIUS = SOMNIO_CONSTANTS.playerSlimRadius;
/** How far a path keeps a dreamer's center from the edge of a body, another dreamer's or a nightmare's as the walk meets it (`bodyInWalk`). */
export const BODY_CLEARANCE = RADIUS + PATHFINDING.bodyMargin;
const DIAGONAL = PATHFINDING.cell * Math.SQRT2;
/**
 * How far beyond its margin a body can stand from a cell's center and still meet a step out of it,
 * since a step is at most a diagonal long and `clearOfBodies` judges no body wider than its margin.
 */
const STEP_REACH = DIAGONAL + 1e-6;
/** The side of the tiles `isClear` is answered over, each holding only the features near it. */
const TILE = 2;

/** A cell clear at this radius has every edge clear for the walker, since no sample of an edge lies further than a diagonal from its center. */
function roomyRadius(radius: number): number {
  return radius + STEP_REACH;
}

function tileReach(radius: number): number {
  return roomyRadius(radius) + 0.01;
}

const CLEAR = 1;
/** The edges a cell holds, each to a cell after it; the cell an edge leaves in one of these directions holds it. */
const FORWARD_EDGES = [
  { column: 1, row: 0, bit: 2 },
  { column: 1, row: 1, bit: 4 },
  { column: 0, row: 1, bit: 8 },
  { column: -1, row: 1, bit: 16 },
] as const;
/** What a clear cell holds whose every forward edge is walkable. */
const EVERY_EDGE = FORWARD_EDGES.reduce<number>((bits, { bit }) => bits | bit, CLEAR);
/** The eight steps to a neighbor, each with the bit of its edge and whether the cell it leaves holds that bit or the cell it enters does. */
const STEPS = FORWARD_EDGES.flatMap(({ column, row, bit }) => {
  const cost = column !== 0 && row !== 0 ? DIAGONAL : PATHFINDING.cell;
  return [
    { column, row, bit, cost, heldHere: true },
    { column: -column, row: -row, bit, cost, heldHere: false },
  ];
});

/**
 * Where a body can be in one sector, from the static world alone: for each cell whose center lies in
 * the sector's rect, whether a body is clear at its center, and which of its forward edges
 * (`FORWARD_EDGES`) `legWalkable` lets a body take without bodies in the way.
 */
export interface WalkRaster {
  sector: string;
  /** The radius of the body it is for. */
  radius: number;
  /** The grid column and row of the first cell, counted from the space's origin. */
  column: number;
  row: number;
  columns: number;
  rows: number;
  /** Row by row, each cell's bits. */
  cells: Uint8Array;
  /** The points of the ways through the gaps whose middle lies in the sector's rect, where they were asked for. */
  gaps: GapPoint[] | undefined;
}

/** A point on the line through a gap, between the cells of the grid. */
export interface GapPoint {
  point: Point;
  /** The clear cells beside it a leg from it takes, by column and row counted from the space's origin. */
  cells: Cell[];
  /** The other points a leg from it takes, by their place in the list it stands in. */
  next: number[];
}

/** What one sector's raster is computed from. */
export interface WalkRasterInputs {
  sector: string;
  rect: Rect;
  /** The radius of the body it is for. */
  radius: number;
  /** The part of the space's collision the sector's cells, and the ways through its gaps, can touch. */
  collision: SpaceCollision;
  /** Whether the ways through its gaps are found too. */
  gaps: boolean;
}

/**
 * The inputs of the sector's raster for a dreamer, or for a nightmare of `radius`, whose search goes
 * through no gap narrower than the grid shows. The raster reads beyond the sector's rect, the ring of
 * cells round it and as far as a way through a gap leads.
 */
export function walkRasterInputs(collision: SpaceCollision, sector: SectorView, radius?: number): WalkRasterInputs {
  const rect = sectorRect(sector);
  const gaps = radius === undefined;
  const beyond = gaps ? GAP_REACH : PATHFINDING.cell;
  return { sector: sector.name, rect, radius: radius ?? RADIUS, collision: collisionNear(collision, rect, beyond + tileReach(radius ?? RADIUS)), gaps };
}

/** `wider` is the same sector's raster for a wider body, whose cells and edges this body can take too, so only the rest is judged. */
export function rasterizeWalkable({ sector, rect, radius, collision, gaps }: WalkRasterInputs, wider?: WalkRaster): WalkRaster {
  const column = firstCell(rect.x);
  const row = firstCell(rect.z);
  const columns = firstCell(rect.x + rect.width) - column;
  const rows = firstCell(rect.z + rect.depth) - row;
  const clear = tiledClearance(collision, radius);
  const heldWider = (cellColumn: number, cellRow: number): number =>
    wider === undefined || cellColumn < 0 || cellColumn >= columns || cellRow >= rows ? 0 : wider.cells[cellRow * columns + cellColumn]!;
  // Which cell centers are clear: the sector's, and those beyond it where its border cells' forward
  // edges end, a column on either side and the row past its far edge. No forward edge leads back a row.
  const clearColumns = columns + 2;
  const clearCenters = new Uint8Array(clearColumns * (rows + 1));
  for (let clearRow = 0; clearRow < rows + 1; clearRow += 1) {
    for (let clearColumn = 0; clearColumn < clearColumns; clearColumn += 1) {
      if (heldWider(clearColumn - 1, clearRow) !== 0 || clear(cellCenter(column - 1 + clearColumn, row + clearRow), radius))
        clearCenters[clearRow * clearColumns + clearColumn] = 1;
    }
  }
  const cells = new Uint8Array(columns * rows);
  for (let cellRow = 0; cellRow < rows; cellRow += 1) {
    for (let cellColumn = 0; cellColumn < columns; cellColumn += 1) {
      if (clearCenters[cellRow * clearColumns + cellColumn + 1] === 0) continue;
      const center = cellCenter(column + cellColumn, row + cellRow);
      let bits = CLEAR | heldWider(cellColumn, cellRow);
      if (bits === EVERY_EDGE) {
        cells[cellRow * columns + cellColumn] = bits;
        continue;
      }
      const roomy = clear(center, roomyRadius(radius));
      for (const edge of FORWARD_EDGES) {
        if ((bits & edge.bit) !== 0) continue;
        if (clearCenters[(cellRow + edge.row) * clearColumns + cellColumn + 1 + edge.column] === 0) continue;
        const end = cellCenter(column + cellColumn + edge.column, row + cellRow + edge.row);
        if (roomy || everySample(center, end, (sample) => clear(sample, radius))) bits |= edge.bit;
      }
      cells[cellRow * columns + cellColumn] = bits;
    }
  }
  const leg = (from: Point, to: Point): boolean => everySample(from, to, (sample) => clear(sample, radius));
  return { sector, radius, column, row, columns, rows, cells, gaps: gaps ? waysThrough(gapsIn(collision, rect, radius), leg) : undefined };
}

/** How far a way through a gap is followed to either side for the cells that lead on. */
const GAP_REACH = 2;

/**
 * The points of the ways through the gaps: each gap's middle, and on either side the first point of
 * the line through it beside a clear cell a leg takes, which leads on from there. A side with none
 * within `GAP_REACH`, as where something stands across it, ends at the last point the line comes to,
 * joined to the points of other gaps about it.
 */
function waysThrough(gaps: readonly Gap[], leg: (from: Point, to: Point) => boolean): GapPoint[] {
  const points: GapPoint[] = [];
  const ends: number[] = [];
  const add = (point: Point, cells: Cell[]): number => points.push({ point, cells, next: [] }) - 1;
  const join = (a: number, b: number): void => {
    points[a]!.next.push(b);
    points[b]!.next.push(a);
  };
  for (const { middle, through } of gaps) {
    if (!leg(middle, middle)) continue;
    const middleAt = add(middle, []);
    for (const side of [1, -1]) {
      let at = middle;
      let cells: Cell[] = [];
      for (let step = 0; step <= GAP_REACH / MOVE_SUBSTEP; step += 1) {
        const away = side * step * MOVE_SUBSTEP;
        const next = step === 0 ? middle : { x: middle.x + through.x * away, z: middle.z + through.z * away };
        if (!leg(at, next)) break;
        at = next;
        cells = cellsRound(at).filter((cell) => {
          const center = cellCenter(cell.column, cell.row);
          const ahead = (center.x - middle.x) * through.x + (center.z - middle.z) * through.z;
          return ahead * side > 0 && leg(at, center);
        });
        if (cells.length > 0) break;
      }
      const end = at === middle ? middleAt : add(at, cells);
      if (end === middleAt) points[middleAt]!.cells.push(...cells);
      else join(middleAt, end);
      if (cells.length === 0) ends.push(end);
    }
  }
  for (const end of ends) {
    points.forEach(({ point, next }, other) => {
      if (other === end || next.includes(end) || distance(point, points[end]!.point) > GOAL_APPROACH || !leg(points[end]!.point, point)) return;
      join(end, other);
    });
  }
  return points;
}

/** The cell that holds the point and the eight round it. */
function cellsRound(point: Point): Cell[] {
  const column = cellIndex(point.x);
  const row = cellIndex(point.z);
  return [-1, 0, 1].flatMap((down) => [-1, 0, 1].map((across) => ({ column: column + across, row: row + down })));
}

/**
 * The one rule every part of the pathfinder judges a step by. A leg is walkable when every sample
 * along it, at most `MOVE_SUBSTEP` apart, is clear at the walker's full radius, a dreamer's unless
 * said, and the bodies do not stop it by `bodiesBlockLine`. Where the leg starts clear of every body
 * by `bodyMargin`, it judges the bodies at that radius plus that margin, and otherwise at the radius alone. Either way
 * it is the follower's rule at any spacing of its steps, or stricter only by a margin the leg
 * starts clear of, so a leg can always lead out of the bodies the walker touches. The rule uses the
 * full radius, not `isLegalMove`'s path tolerance, because `resolveMove` tests each substep at the
 * full radius, and a leg grazing a corner within the tolerance would stop the walker dead.
 */
export function legWalkable(collision: SpaceCollision, from: Point, to: Point, bodies: readonly Body[], radius: number = RADIUS): boolean {
  const clear = tiledClearance(collision, radius);
  return walkable((point) => clear(point, radius), from, to, bodies, radius);
}

function walkable(clear: (point: Point) => boolean, from: Point, to: Point, bodies: readonly Body[], radius: number): boolean {
  return clearOfBodies(from, to, bodies, radius) && everySample(from, to, clear);
}

function clearOfBodies(from: Point, to: Point, bodies: readonly Body[], radius: number): boolean {
  if (bodies.length === 0) return true;
  const margin = radius + PATHFINDING.bodyMargin;
  return !bodiesBlockLine(from, to, bodies.some((body) => distance(from, body) < margin + body.radius) ? radius : margin, bodies);
}

function everySample(from: Point, to: Point, accept: (sample: Point) => boolean): boolean {
  const count = Math.max(1, Math.ceil(distance(from, to) / MOVE_SUBSTEP));
  for (let index = 1; index <= count; index += 1) {
    const sample = index === count ? to : { x: from.x + ((to.x - from.x) * index) / count, z: from.z + ((to.z - from.z) * index) / count };
    if (!accept(sample)) return false;
  }
  return true;
}

type Clearance = (point: Point, radius: number) => boolean;

/** Each collision's tiles by the radius of the walker they serve, kept as long as the collision is. */
const clearances = new WeakMap<SpaceCollision, Map<number, Clearance>>();

/**
 * `isClear` over the collision cut into tiles, each holding only the features near it, so a call
 * tests a handful. It answers up to the walker's `roomyRadius`.
 */
function tiledClearance(collision: SpaceCollision, walkerRadius: number): Clearance {
  let byRadius = clearances.get(collision);
  if (byRadius === undefined) clearances.set(collision, (byRadius = new Map<number, Clearance>()));
  let clearance = byRadius.get(walkerRadius);
  if (clearance === undefined) byRadius.set(walkerRadius, (clearance = tiled(collision, tileReach(walkerRadius))));
  return clearance;
}

function tiled(collision: SpaceCollision, reach: number): Clearance {
  const tiles = new Map<number, SpaceCollision | 'open'>();
  return (point, radius) => {
    const tileX = Math.floor(point.x / TILE);
    const tileZ = Math.floor(point.z / TILE);
    const key = tileX * 65_536 + tileZ;
    let tile = tiles.get(key);
    if (tile === undefined) {
      const rect = { x: tileX * TILE, z: tileZ * TILE, width: TILE, depth: TILE };
      const near = collisionNear(collision, rect, reach);
      const empty = near.edges.length + near.blockers.length + near.models.length === 0;
      tile = empty && near.sectors.some((sector) => holdsRect(sector, rect)) ? 'open' : near;
      tiles.set(key, tile);
    }
    return tile === 'open' || isClear(tile, point, radius);
  };
}

function holdsRect(outer: Rect, { x, z, width, depth }: Rect): boolean {
  return rectContains(outer, { x, z }) && rectContains(outer, { x: x + width, z: z + depth });
}

/** What a search runs over: the space's collision and the rasters of the sectors held so far. */
export interface PathGrid {
  collision: SpaceCollision;
  rasters: Iterable<WalkRaster>;
  /** The walker's radius, which the rasters are for: a dreamer's unless set. */
  radius?: number;
  /** The ground the path keeps to, searched whole. Without it a search looks `windowMargin` beyond the start and the goal. */
  within?: WalkRegion;
}

/** Ground a path keeps to: the points no further than `reach` from the rect. */
export interface WalkRegion {
  rect: Rect;
  reach: number;
}

export interface FoundPath {
  /** The points to walk through in turn, the start left out; empty where the walker already stands as near as it can come. */
  waypoints: Point[];
  /** The path ends at the goal: at the point itself, moved out of any body's margin, or at the center of its cell where the point cannot be stood on. */
  reached: boolean;
  /** The search stopped at `maxExpansions`, so the path ends at the nearest point toward the goal it had found by then. */
  capped: boolean;
  /** How many times the search ran again without an edge its legs could not take. */
  retries: number;
  /** How many cells the search expanded, the runs again included. */
  expansions: number;
}

/** All the ground a walker can come to on its region: a 1 for each such cell of its window. */
export interface ExploredGround {
  /** The grid column and row of the window's first cell, counted from the space's origin. */
  column: number;
  row: number;
  columns: number;
  rows: number;
  cells: Uint8Array;
}

/**
 * All the ground the walker at `from` can come to round `bodies` on the grid's region, by the steps a
 * search takes, found in far less time than a search that ends up nowhere. `undefined` where that is
 * no more than a pocket (`POCKET_CELLS`), which only a search feels its way out of.
 */
export function exploreGround(grid: PathGrid, from: Point, bodies: readonly Body[]): ExploredGround | undefined {
  const { radius = RADIUS } = grid;
  const window = searchWindow(grid, from, from);
  const { column, row, columns, rows, cells, outside } = window;
  const explored = new Uint8Array(columns * rows);
  const reached: number[] = [];
  for (let ring = 1; ring <= SEED_RINGS && reached.length === 0; ring += 1) {
    for (let down = -ring; down <= ring; down += 1) {
      for (let across = -ring; across <= ring; across += 1) {
        const at = { column: cellIndex(from.x) + across, row: cellIndex(from.z) + down };
        const index = (at.row - row) * columns + at.column - column;
        if ((cells[index]! & CLEAR) === 0 || explored[index] === 1 || outside?.[index] === 1) continue;
        if (!legWalkable(grid.collision, from, cellCenter(at.column, at.row), bodies, radius)) continue;
        explored[index] = 1;
        reached.push(index);
      }
    }
  }
  const eachStep = cellSteps(window, bodies, radius);
  for (let at = 0; at < reached.length; at += 1) {
    eachStep(
      reached[at]!,
      (next) => explored[next] === 0,
      (next) => {
        explored[next] = 1;
        reached.push(next);
      },
    );
  }
  return reached.length <= POCKET_CELLS ? undefined : { column, row, columns, rows, cells: explored };
}

/** The center of the explored cell nearest the point. */
export function nearestExplored({ column, row, columns, rows, cells }: ExploredGround, to: Point): Point {
  let nearest = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let index = 0; index < columns * rows; index += 1) {
    if (cells[index] !== 1) continue;
    const across = (column + (index % columns) + 0.5) * PATHFINDING.cell - to.x;
    const down = (row + Math.floor(index / columns) + 0.5) * PATHFINDING.cell - to.z;
    const away = across * across + down * down;
    if (away >= least) continue;
    nearest = index;
    least = away;
  }
  return cellCenter(column + (nearest % columns), row + Math.floor(nearest / columns));
}

/** Whether the search came to the cell that holds the point. */
export function isExplored({ column, row, columns, rows, cells }: ExploredGround, at: Point): boolean {
  const across = cellIndex(at.x) - column;
  const down = cellIndex(at.z) - row;
  return across >= 0 && across < columns && down >= 0 && down < rows && cells[down * columns + across] === 1;
}

/**
 * A path from `from` toward `to` round the static world and `bodies` (the NPCs, monsters, and other
 * players as they stand), searched within the start and the goal plus `windowMargin`. A goal where
 * the walker would overlap a body or come within `bodyMargin` of it is moved to the nearest point
 * outside every body's margin. Where the goal cannot be reached, the path ends at the expanded cell
 * nearest it, the nearest point toward it the walker can reach in that window, or at one about as near
 * where that saves more than `GOAL_DETOUR` of the way.
 * `excludedEdges` holds the edges a walk found unwalkable; the search leaves them out and adds any
 * it finds, so a walk passes the same set to every re-plan.
 */
export function findPath(grid: PathGrid, from: Point, to: Point, bodies: readonly Body[], excludedEdges: Set<string>): FoundPath {
  const { radius = RADIUS } = grid;
  const near = bodies.filter((body) => distance(body, from) <= PATHFINDING.bodyRange);
  const goal = outsideBodies(to, near, from, radius);
  const clear = tiledClearance(grid.collision, radius);
  return searchPath(grid, from, { at: goal, standable: outsideMargins(goal, near, radius) && clear(goal, radius) }, near, excludedEdges);
}

/** How much nearer than its reach a path to a target ends, so a walker who stops an arrival's tolerance short of its end is still in reach. */
export const REACH_MARGIN = 0.05;

/**
 * A path to the spot in reach of the target (`inReach`) that is the shortest walk away, whichever side of it
 * that is, round the static world and `bodies` as `findPath` searches. From there it steps straight up to the
 * target until it stands within `stance` of it or something stops it. Where no spot in reach can be come to, it
 * ends at the expanded cell nearest the target.
 */
export function findPathBeside(grid: PathGrid, from: Point, target: ReachTarget, bodies: readonly Body[], excludedEdges: Set<string>): FoundPath {
  const near = bodies.filter((body) => distance(body, from) <= PATHFINDING.bodyRange);
  return searchPath(grid, from, { at: target.transform, beside: target }, near, excludedEdges);
}

/** Where a search ends: at one point, which a body may or may not stand on, or at any spot in reach of a target. */
type SearchGoal = { at: Point; standable: boolean; beside?: never } | { at: Point; standable?: never; beside: ReachTarget };

function searchPath(grid: PathGrid, from: Point, goal: SearchGoal, near: readonly Body[], excludedEdges: Set<string>): FoundPath {
  const { radius = RADIUS } = grid;
  const window = searchWindow(grid, from, goal.at);
  const leg = (a: Point, b: Point): boolean => legWalkable(grid.collision, a, b, near, radius);
  if (window.gaps !== undefined) appendGaps(window.gaps, gapsBeside(grid.collision, near, radius, leg));
  let expansions = 0;
  for (let retries = 0; ; retries += 1) {
    const search = searchCells(window, from, goal, near, radius, excludedEdges, leg);
    expansions += search.expansions;
    if (search.reached && goal.beside !== undefined) search.nodes.push(...stepUp(search.nodes.at(-1)?.point ?? from, goal.beside, leg));
    const pulled = pullString(from, search.nodes, leg);
    if (pulled.unwalkable === undefined || retries === PATHFINDING.maxRetries) {
      return {
        waypoints: pulled.waypoints,
        reached: search.reached && pulled.unwalkable === undefined,
        capped: search.capped,
        retries,
        expansions,
      };
    }
    excludedEdges.add(pulled.unwalkable);
  }
}

/** The step from a spot in reach of the target straight toward it, to within its `stance` or as near as a leg takes it: none where it has no stance or stands that near. */
function stepUp(from: Point, target: ReachTarget, leg: (a: Point, b: Point) => boolean): PathNode[] {
  if (target.stance === undefined) return [];
  const to = nearestOfTarget(target, from);
  const away = distance(from, to);
  const steps = Math.ceil((away - target.stance) / MOVE_SUBSTEP);
  let at = from;
  for (let step = 1; step <= steps; step += 1) {
    const share = Math.min(step * MOVE_SUBSTEP, away - target.stance) / away;
    const next = { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share };
    if (!leg(at, next)) break;
    at = next;
  }
  return at === from ? [] : [{ column: cellIndex(at.x), row: cellIndex(at.z), point: at }];
}

/** How near a goal a body can stand on an expanded cell must lie for the search to try a leg from it to the goal. */
export const GOAL_APPROACH = 1;
/**
 * How many rings of cells round the start's own a search may step out to for its first cell. A
 * walker can stand where no cell center within one cell of them is clear, as in the strip between
 * two chairs tucked to a table, and only a leg out to the clear cells further off leaves it.
 */
const SEED_RINGS = 4;
/** The most steps, each `MOVE_SUBSTEP` long, a search takes out of a pocket no straight leg leaves. */
const POCKET_STEPS = 2_000;
/** The most cells such a pocket holds: those its steps could cover. */
const POCKET_CELLS = POCKET_STEPS * (MOVE_SUBSTEP / PATHFINDING.cell) ** 2;
/** How far past the edge of a body's margin a goal inside it is moved, so rounding leaves it outside. */
const GOAL_CLEARANCE = 1e-9;

/** How far apart two points' distances from the goal may lie and still count as as near, so the one nearer the walker wins. */
const GOAL_TIE = 1e-9;

/** How much further than the nearest a place may lie from a goal no walk comes to and still count as about as near, in meters: no tap is more exact. */
const GOAL_ABOUT = 0.1;
/** How much shorter the way to ground about as near the goal has to be for a walk to end there, in meters. */
const GOAL_DETOUR = 1;

/**
 * The nearest point to the goal outside the margin round every body. A goal inside margins is moved
 * to just past the edge of one, straight out from its body, or to just past where the edges of two
 * meet, since the nearest point outside them all lies on one of those. Of points as near the goal,
 * the one nearest the walker at `from` wins. A goal at a body's very center, as a walk toward that
 * body heads, lies as near every point of its edge. So it is moved straight out toward the walker
 * wherever that point lies outside every margin, whatever bodies stand beside it. Where no such
 * point lies outside every margin, the goal stays as it is, and the path ends at the cell nearest it.
 */
function outsideBodies(to: Point, bodies: readonly Body[], from: Point, radius: number): Point {
  if (outsideMargins(to, bodies, radius)) return to;
  const edge = (body: Body): number => radius + PATHFINDING.bodyMargin + body.radius + GOAL_CLEARANCE;
  let goal = to;
  let nearest = Number.POSITIVE_INFINITY;
  for (const [index, body] of bodies.entries()) {
    const out = distance(to, body) === 0 ? from : to;
    const away = distance(out, body);
    const straightOut = away === 0 ? [] : [{ x: body.x + ((out.x - body.x) * edge(body)) / away, z: body.z + ((out.z - body.z) * edge(body)) / away }];
    const crossings = bodies.slice(index + 1).flatMap((other) => edgeCrossings(body, edge(body), other, edge(other)));
    for (const candidate of [...straightOut, ...crossings]) {
      const moved = distance(to, candidate);
      if (moved > nearest + GOAL_TIE || !outsideMargins(candidate, bodies, radius)) continue;
      if (moved >= nearest - GOAL_TIE && distance(candidate, from) >= distance(goal, from)) continue;
      goal = candidate;
      nearest = Math.min(nearest, moved);
    }
  }
  return goal;
}

/** Whether the point lies outside the margin round every body, where a path keeps its goal (`findPath`). */
export function outsideMargins(point: Point, bodies: readonly Body[], radius: number = RADIUS): boolean {
  return bodies.every((body) => distance(point, body) >= radius + PATHFINDING.bodyMargin + body.radius);
}

/** Where the circles of the given radii round the two centers cross, none where they do not. */
function edgeCrossings(a: Point, aRadius: number, b: Point, bRadius: number): Point[] {
  const apart = distance(a, b);
  if (apart >= aRadius + bRadius || apart <= Math.abs(aRadius - bRadius)) return [];
  const along = (apart * apart + aRadius * aRadius - bRadius * bRadius) / (2 * apart);
  const across = Math.sqrt(aRadius * aRadius - along * along);
  const x = (b.x - a.x) / apart;
  const z = (b.z - a.z) / apart;
  const middle = { x: a.x + x * along, z: a.z + z * along };
  return [
    { x: middle.x - z * across, z: middle.z + x * across },
    { x: middle.x + z * across, z: middle.z - x * across },
  ];
}

interface Cell {
  column: number;
  row: number;
}

interface PathNode extends Cell {
  point: Point;
}

/** A step out of a pocket, counted from the start in steps along each axis. */
interface PocketStep {
  across: number;
  down: number;
  /** The step this one was taken from. */
  parent: number;
  walked: number;
}

/** The cells a search may expand, with the bits of the rasters that cover them. */
interface SearchWindow extends Cell {
  columns: number;
  rows: number;
  cells: Uint8Array;
  /** Whether a raster holds the start's own cell. */
  startHeld: boolean;
  /** A 1 for each cell off the ground the path keeps to, none where it keeps to none. */
  outside: Uint8Array | undefined;
  /** The points of the ways through the gaps, `undefined` where the rasters hold none. */
  gaps: GapPoint[] | undefined;
}

/** What a search looks over beyond its start, whatever its region: the cells `SEED_RINGS` steps out to. */
const START_MARGIN = 2;

function searchWindow({ rasters, within }: PathGrid, from: Point, to: Point): SearchWindow {
  const { rect, margin } =
    within === undefined ? { rect: rectBetween(from, to), margin: PATHFINDING.windowMargin } : { rect: within.rect, margin: within.reach };
  const column = firstCell(Math.min(rect.x - margin, from.x - START_MARGIN));
  const row = firstCell(Math.min(rect.z - margin, from.z - START_MARGIN));
  const columns = firstCell(Math.max(rect.x + rect.width + margin, from.x + START_MARGIN)) - column;
  const rows = firstCell(Math.max(rect.z + rect.depth + margin, from.z + START_MARGIN)) - row;
  const cells = new Uint8Array(columns * rows);
  const start = { column: cellIndex(from.x), row: cellIndex(from.z) };
  let startHeld = false;
  let gaps: GapPoint[] | undefined;
  for (const raster of rasters) {
    startHeld ||= rasterHolds(raster, start);
    if (raster.gaps !== undefined) gaps ??= [];
    const left = Math.max(column, raster.column);
    const right = Math.min(column + columns, raster.column + raster.columns);
    if (left >= right) continue;
    if (gaps !== undefined && raster.gaps !== undefined) appendGaps(gaps, raster.gaps);
    for (let at = Math.max(row, raster.row); at < Math.min(row + rows, raster.row + raster.rows); at += 1) {
      const source = (at - raster.row) * raster.columns - raster.column;
      cells.set(raster.cells.subarray(source + left, source + right), (at - row) * columns + left - column);
    }
  }
  const outside = within === undefined ? undefined : cellsOutside(within, { column, row, columns, rows });
  return { column, row, columns, rows, cells, startHeld, outside, gaps };
}

/** Adds the points of another list, each to its neighbors where they come to stand. */
function appendGaps(gaps: GapPoint[], more: readonly GapPoint[]): void {
  const first = gaps.length;
  for (const { point, cells, next } of more) gaps.push({ point, cells, next: next.map((other) => first + other) });
}

/** The points of the ways between a body and what stands beside it. */
function gapsBeside(collision: SpaceCollision, bodies: readonly Body[], radius: number, leg: (from: Point, to: Point) => boolean): GapPoint[] {
  const gaps = bodies.flatMap((body) => {
    const reach = body.radius + radius + GAP_ROOM;
    return gapsIn(collision, { x: body.x - reach, z: body.z - reach, width: 2 * reach, depth: 2 * reach }, radius, bodies, PATHFINDING.bodyMargin);
  });
  return waysThrough(gaps, leg);
}

function cellsOutside({ rect, reach }: WalkRegion, { column, row, columns, rows }: Pick<SearchWindow, 'column' | 'row' | 'columns' | 'rows'>): Uint8Array {
  const outside = new Uint8Array(columns * rows);
  for (let down = 0; down < rows; down += 1) {
    const { x, z } = cellCenter(column, row + down);
    const awayZ = Math.max(0, rect.z - z, z - rect.z - rect.depth);
    // The stretch of the row within reach of the rect.
    const half = awayZ > reach ? Number.NEGATIVE_INFINITY : Math.sqrt(reach * reach - awayZ * awayZ);
    for (let across = 0; across < columns; across += 1) {
      const at = x + across * PATHFINDING.cell;
      if (at < rect.x - half || at > rect.x + rect.width + half) outside[down * columns + across] = 1;
    }
  }
  return outside;
}

function rasterHolds(raster: WalkRaster, { column, row }: Cell): boolean {
  return column >= raster.column && column < raster.column + raster.columns && row >= raster.row && row < raster.row + raster.rows;
}

/**
 * The steps out of a cell of the window: to each neighbor its raster's edge bit allows that lies on
 * the ground the path keeps to, that `wants` it, and that the bodies leave clear, `take` is called with
 * the step's length. A diagonal step also needs both cells beside it clear.
 */
function cellSteps(
  { column: firstColumn, row: firstRow, columns, rows, cells, outside }: SearchWindow,
  bodies: readonly Body[],
  radius: number,
): (index: number, wants: (next: number, length: number) => boolean, take: (next: number, length: number) => void) => void {
  return (index, wants, take) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const center = cellCenter(firstColumn + column, firstRow + row);
    const bodiesInReach =
      bodies.length === 0 ? bodies : bodies.filter((body) => distance(center, body) <= radius + PATHFINDING.bodyMargin + body.radius + STEP_REACH);
    for (const step of STEPS) {
      const nextColumn = column + step.column;
      const nextRow = row + step.row;
      if (nextColumn < 0 || nextRow < 0 || nextColumn >= columns || nextRow >= rows) continue;
      const next = nextRow * columns + nextColumn;
      if ((cells[step.heldHere ? index : next]! & step.bit) === 0 || outside?.[next] === 1 || !wants(next, step.cost)) continue;
      if (step.column !== 0 && step.row !== 0 && ((cells[row * columns + nextColumn]! & CLEAR) === 0 || (cells[nextRow * columns + column]! & CLEAR) === 0))
        continue;
      if (bodiesInReach.length > 0 && !clearOfBodies(center, cellCenter(firstColumn + nextColumn, firstRow + nextRow), bodiesInReach, radius)) continue;
      take(next, step.cost);
    }
  };
}

/**
 * A* from the start point over the window's cells and the points of its gaps. The start steps by `leg` to its own cell and the
 * eight round it, and to the gaps' points within `GOAL_APPROACH`. Where those lead no further and the goal is not reached, it tries the next ring of
 * cells out, and so on to `SEED_RINGS`: the clear cells of a gap between two tables may lead nowhere,
 * and a goal reached by a leg from `GOAL_APPROACH` off is left by the same leg. Where all it has come
 * to is still no more than a pocket (`POCKET_CELLS`), it feels its way out in steps of `MOVE_SUBSTEP`,
 * since a gap a body fits through may lie off every line between cell centers. Both only while a
 * raster holds the start's own cell, so a start in a sector with no raster yet still waits for it. A
 * cell steps to its neighbors by `cellSteps`, and to the gaps' points it is joined to (`GapPoint`).
 *
 * A goal a body can stand on, clear at the full radius and outside every body's margin, is a node of
 * its own, and the search ends as it expands that node. A `leg` joins it to every expanded cell within
 * `GOAL_APPROACH` of it, and to the start once the start has stepped to some cell. So a goal is reached
 * wherever a leg comes to it, though the center of its cell lies in what blocks, as in the strip between
 * two chairs tucked to a table, or under a body's disk. That holds in the notch where two disks meet too,
 * which a leg reaches only from outside both. A goal a body cannot stand on ends the search at its own cell
 * instead, where that cell is clear. A goal beside a target ends it at the first expanded cell in
 * reach, or at the start where that is in reach already. Where none is reached, the nodes run to the
 * expanded cell nearest the goal, or to one about as near by a shorter way (`endShortOf`).
 */
function searchCells(
  window: SearchWindow,
  from: Point,
  { at: to, standable = false, beside }: SearchGoal,
  bodies: readonly Body[],
  radius: number,
  excludedEdges: ReadonlySet<string>,
  leg: (a: Point, b: Point) => boolean,
): { nodes: PathNode[]; reached: boolean; capped: boolean; expansions: number } {
  const { columns, rows, cells, outside, gaps = [] } = window;
  const start = -1;
  const arrival = columns * rows;
  // The gaps' points come after the arrival.
  const firstGap = arrival + 1;
  const cost = new Float64Array(firstGap + gaps.length).fill(Infinity);
  const parent = new Int32Array(firstGap + gaps.length);
  const closed = new Uint8Array(firstGap + gaps.length);
  const open = new CellHeap();
  /** The cell, or where a gap's point stands in cells and fractions of one. Whole numbers are cell centers, so a point on a cell's corner is not taken for that cell (`edgeKey`). */
  const cellAt = (index: number): Cell => {
    if (index < firstGap) return { column: window.column + (index % columns), row: window.row + Math.floor(index / columns) };
    const { x, z } = gaps[index - firstGap]!.point;
    return { column: x / PATHFINDING.cell - 0.5, row: z / PATHFINDING.cell - 0.5 };
  };
  const centerOf = (index: number): Point =>
    index < firstGap ? cellCenter(window.column + (index % columns), window.row + Math.floor(index / columns)) : gaps[index - firstGap]!.point;
  /** The cell's place in the window, `undefined` off it and off the ground the path keeps to. */
  const indexOf = ({ column, row }: Cell): number | undefined => {
    const across = column - window.column;
    const down = row - window.row;
    const index = down * columns + across;
    return across < 0 || down < 0 || across >= columns || down >= rows || outside?.[index] === 1 ? undefined : index;
  };
  const gapsAt = new Map<number, number[]>();
  gaps.forEach((gap, at) => {
    for (const cell of gap.cells) {
      const index = indexOf(cell);
      if (index === undefined) continue;
      const beside = gapsAt.get(index);
      if (beside === undefined) gapsAt.set(index, [firstGap + at]);
      else beside.push(firstGap + at);
    }
  });
  const goalColumn = cellIndex(to.x) - window.column;
  const goalRow = cellIndex(to.z) - window.row;
  let goal = goalRow * columns + goalColumn;
  /** How far the point lies from where the search ends. */
  const awayFrom = (point: Point): number =>
    beside === undefined ? distance(point, to) : Math.max(0, metersFrom(beside, point) - beside.reach + REACH_MARGIN);
  const heuristic = (index: number): number => {
    if (beside !== undefined) return awayFrom(centerOf(index));
    const cell = cellAt(index);
    const across = Math.abs(cell.column - window.column - goalColumn);
    const down = Math.abs(cell.row - window.row - goalRow);
    return (Math.max(across, down) + (Math.SQRT2 - 1) * Math.min(across, down)) * PATHFINDING.cell;
  };
  const excluded = (a: number, b: number): boolean => excludedEdges.size > 0 && excludedEdges.has(edgeKey(cellAt(a), cellAt(b)));

  if (beside !== undefined && awayFrom(from) === 0) return { nodes: [], reached: true, capped: false, expansions: 0 };
  const fromCell = (cellIndex(from.z) - window.row) * columns + cellIndex(from.x) - window.column;
  /** Opens the cell or the gap's point where a leg takes it from the point, a step out of a pocket or the start itself; `through` is what its `parent` holds, the start less the step's index. */
  const seed = (index: number, point: Point, through: number, walked: number): void => {
    if (closed[index] === 1) return;
    const to = centerOf(index);
    if (!leg(point, to)) return;
    cost[index] = walked + distance(point, to);
    parent[index] = through;
    open.push(index, cost[index] + heuristic(index));
  };
  const seedCell = (index: number, point: Point, through: number, walked: number): void => {
    if (index < arrival && (cells[index]! & CLEAR) !== 0 && outside?.[index] !== 1) seed(index, point, through, walked);
  };
  let ring = 0;
  const steps: PocketStep[] = [{ across: 0, down: 0, parent: 0, walked: 0 }];
  const stepped = new Set(['0,0']);
  let taken = 0;
  const stepPoint = ({ across, down }: PocketStep): Point => ({ x: from.x + across * MOVE_SUBSTEP, z: from.z + down * MOVE_SUBSTEP });
  /** Finds the start further cells to go on from once those it has lead nowhere: false where there are none. */
  const widen = (): boolean => {
    while (ring < (window.startHeld ? SEED_RINGS : 1) && open.size === 0) {
      ring += 1;
      if (ring === 1) {
        for (const [at, { point }] of gaps.entries()) if (distance(from, point) <= GOAL_APPROACH) seed(firstGap + at, from, start, 0);
      }
      for (let row = -ring; row <= ring; row += 1) {
        for (let column = -ring; column <= ring; column += 1) {
          if (ring > 1 && Math.max(Math.abs(row), Math.abs(column)) < ring) continue;
          const index = fromCell + row * columns + column;
          if (index < arrival && !excluded(fromCell, index)) seedCell(index, from, start, 0);
        }
      }
    }
    while (window.startHeld && expansions <= POCKET_CELLS && taken < Math.min(steps.length, POCKET_STEPS) && open.size === 0) {
      const step = steps[taken]!;
      const at = stepPoint(step);
      const cell = (cellIndex(at.z) - window.row) * columns + cellIndex(at.x) - window.column;
      for (const row of [-1, 0, 1]) for (const column of [-1, 0, 1]) seedCell(cell + row * columns + column, at, start - taken, step.walked);
      for (const [across, down] of [
        [step.across + 1, step.down],
        [step.across - 1, step.down],
        [step.across, step.down + 1],
        [step.across, step.down - 1],
      ] as const) {
        const next: PocketStep = { across, down, parent: taken, walked: step.walked + MOVE_SUBSTEP };
        if (stepped.has(`${across},${down}`) || !leg(at, stepPoint(next))) continue;
        stepped.add(`${across},${down}`);
        steps.push(next);
      }
      taken += 1;
    }
    return open.size > 0;
  };
  const approach = (index: number, point: Point, through: number): void => {
    if (through >= cost[arrival]! || !leg(point, to)) return;
    cost[arrival] = through;
    parent[arrival] = index;
    open.push(arrival, through);
  };

  const eachStep = cellSteps(window, bodies, radius);
  let best = start;
  let bestDistance = awayFrom(from);
  /** The places nearest the goal so far, and those a cell further. */
  const near: SearchedPlace[] = [{ index: start, point: from, walked: 0 }];
  let expansions = 0;
  let reached = false;
  let capped = false;
  while (open.size > 0 || widen()) {
    if (standable && expansions === 0) approach(start, from, distance(from, to));
    const index = open.pop();
    if (index === arrival) {
      reached = true;
      break;
    }
    if (closed[index] === 1) continue;
    if (expansions === PATHFINDING.maxExpansions) {
      capped = true;
      break;
    }
    closed[index] = 1;
    expansions += 1;
    const center = centerOf(index);
    const away = awayFrom(center);
    if (away < bestDistance) {
      best = index;
      bestDistance = away;
    }
    if (away <= bestDistance + DIAGONAL) near.push({ index, point: center, walked: cost[index]! });
    if (beside === undefined ? !standable && index === goal : away === 0) {
      goal = index;
      reached = true;
      break;
    }
    if (standable && away <= GOAL_APPROACH) approach(index, center, cost[index]! + away);
    const walked = cost[index]!;
    const wants = (next: number, length: number): boolean => closed[next] === 0 && walked + length < cost[next]! && !excluded(index, next);
    const take = (next: number, length: number): void => {
      cost[next] = walked + length;
      parent[next] = index;
      open.push(next, cost[next] + heuristic(next));
    };
    const throughGap = (next: number): void => {
      const to = centerOf(next);
      const length = distance(center, to);
      if (wants(next, length) && clearOfBodies(center, to, bodies, radius)) take(next, length);
    };
    if (index < firstGap) {
      eachStep(index, wants, take);
      gapsAt.get(index)?.forEach(throughGap);
      continue;
    }
    const gap = gaps[index - firstGap]!;
    for (const next of gap.next) throughGap(firstGap + next);
    for (const cell of gap.cells) {
      const next = indexOf(cell);
      if (next !== undefined) throughGap(next);
    }
  }

  if (!reached && !capped && beside === undefined) {
    const places = near.filter(({ point }) => distance(point, to) <= bestDistance + DIAGONAL);
    best = endShortOf(to, places, leg).index;
  }
  const arrives = reached && standable;
  const nodes: PathNode[] = [];
  let index = arrives ? parent[arrival]! : reached ? goal : best;
  for (; index > start; index = parent[index]!) nodes.push({ ...cellAt(index), point: centerOf(index) });
  for (let step = start - index; step > 0; step = steps[step]!.parent) {
    const point = stepPoint(steps[step]!);
    nodes.push({ column: cellIndex(point.x), row: cellIndex(point.z), point });
  }
  nodes.reverse();
  if (arrives) nodes.push({ column: window.column + goalColumn, row: window.row + goalRow, point: to });
  return { nodes, reached, capped, expansions };
}

/** A place a search came to, by its index there, and how far the walk to it is. */
interface SearchedPlace {
  index: number;
  point: Point;
  walked: number;
}

/**
 * Where a walk to a goal it cannot come to ends: at the place nearest it, or, where the way to ground about
 * as near is shorter by more than `GOAL_DETOUR`, as on the walker's own side of a wall, at the place nearest
 * it there. Ground counts by how near the goal a body can step up from the place, since a wall may stand
 * right beside the last clear cell center on one side and most of a cell off it on the other.
 */
function endShortOf(to: Point, places: readonly SearchedPlace[], leg: (a: Point, b: Point) => boolean): SearchedPlace {
  const steppedUp = places.map((place) => {
    const away = distance(place.point, to);
    const target = pointTarget(to, 0, Math.max(0, away - DIAGONAL));
    return { place, away, left: distance(stepUp(place.point, target, leg).at(-1)?.point ?? place.point, to) };
  });
  const least = Math.min(...steppedUp.map(({ left }) => left));
  const about = steppedUp.filter(({ left }) => left <= least + GOAL_ABOUT);
  const shortest = Math.min(...about.map(({ place }) => place.walked));
  const nearestOf = (some: typeof steppedUp): SearchedPlace => some.reduce((best, next) => (next.away < best.away ? next : best)).place;
  const nearest = nearestOf(steppedUp);
  const other = nearestOf(about.filter(({ place }) => place.walked <= shortest + GOAL_DETOUR));
  return other.walked + GOAL_DETOUR < nearest.walked ? other : nearest;
}

/**
 * The nodes as a handful of legs: from each anchor, the leg to the furthest later node `leg` can
 * take. Where it takes not even the next, that edge is what the search must run again without.
 */
function pullString(from: Point, nodes: readonly PathNode[], leg: (a: Point, b: Point) => boolean): { waypoints: Point[]; unwalkable?: string } {
  const waypoints: Point[] = [];
  let anchor: PathNode = { column: cellIndex(from.x), row: cellIndex(from.z), point: from };
  let index = 0;
  while (index < nodes.length) {
    let next = nodes.length - 1;
    while (next >= index && !leg(anchor.point, nodes[next]!.point)) next -= 1;
    if (next < index) return { waypoints, unwalkable: edgeKey(anchor, nodes[index]!) };
    anchor = nodes[next]!;
    waypoints.push(anchor.point);
    index = next + 1;
  }
  return { waypoints };
}

function edgeKey(a: Cell, b: Cell): string {
  const [first, second] = a.row < b.row || (a.row === b.row && a.column <= b.column) ? [a, b] : [b, a];
  return `${first.column},${first.row}:${second.column},${second.row}`;
}

/** The cell holding the coordinate. */
function cellIndex(at: number): number {
  return Math.floor(at / PATHFINDING.cell);
}

/** The first cell whose center lies at or past the coordinate. */
function firstCell(at: number): number {
  return Math.ceil(at / PATHFINDING.cell - 0.5);
}

function cellCenter(column: number, row: number): Point {
  return { x: (column + 0.5) * PATHFINDING.cell, z: (row + 0.5) * PATHFINDING.cell };
}

/** The open cells of a search, the lowest estimate first. */
class CellHeap {
  private readonly indices: number[] = [];
  private readonly estimates: number[] = [];

  get size(): number {
    return this.indices.length;
  }

  push(index: number, estimate: number): void {
    let at = this.indices.length;
    this.indices.push(index);
    this.estimates.push(estimate);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (this.estimates[parent]! <= estimate) break;
      this.indices[at] = this.indices[parent]!;
      this.estimates[at] = this.estimates[parent]!;
      at = parent;
    }
    this.indices[at] = index;
    this.estimates[at] = estimate;
  }

  pop(): number {
    const top = this.indices[0]!;
    const index = this.indices.pop()!;
    const estimate = this.estimates.pop()!;
    const size = this.indices.length;
    if (size === 0) return top;
    let at = 0;
    for (;;) {
      const left = 2 * at + 1;
      if (left >= size) break;
      const child = left + 1 < size && this.estimates[left + 1]! < this.estimates[left]! ? left + 1 : left;
      if (this.estimates[child]! >= estimate) break;
      this.indices[at] = this.indices[child]!;
      this.estimates[at] = this.estimates[child]!;
      at = child;
    }
    this.indices[at] = index;
    this.estimates[at] = estimate;
    return top;
  }
}
