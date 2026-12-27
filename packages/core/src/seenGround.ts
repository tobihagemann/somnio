import type { SectorView } from '@somnio/protocol';
import { EDGE_TOLERANCE, clamp, distance, distanceToRect, rectContains } from './geometry.ts';
import type { Point } from './geometry.ts';
import { sectorOrigin } from './sector.ts';

/**
 * The ground a dreamer has explored: each outdoor sector lies in square cells counted from its
 * north-west corner, and a cell is seen for good once the dreamer stood near its middle. Only the
 * server reveals. A client's predicted position can stand where the server never accepts it, so
 * two sides revealing would drift apart.
 */

export const SEEN_CELL_METERS = 2.56;
/** How far from a dreamer the middle of a cell may lie and still be revealed. */
export const SEEN_REACH_METERS = 11;
/** The town, by its sector, which every dreamer sees whole, whatever they explored. */
export const TOWN_SECTOR = 'EdariaSquare';

/**
 * Sector name to one bit a cell, row by row from the north-west corner, a byte's lowest bit first.
 * It is stored and sent as it is. Bits of another length than the sector's grid takes, as a resized
 * sector leaves them, count as unseen.
 */
export type SeenGround = ReadonlyMap<string, Uint8Array>;

export const NO_SEEN_GROUND: SeenGround = new Map();

/** The cells that cover the sector. The last column and row reach past its edge where its size is no multiple of a cell. */
export function seenGrid(sector: SectorView): { columns: number; rows: number } {
  return {
    columns: Math.ceil((sector.size.width - EDGE_TOLERANCE) / SEEN_CELL_METERS),
    rows: Math.ceil((sector.size.depth - EDGE_TOLERANCE) / SEEN_CELL_METERS),
  };
}

/**
 * The ground with every cell added whose middle lies within `SEEN_REACH_METERS` of the point, in
 * the outdoor space's coordinates, in each outdoor sector of `sectors`, and the names of the
 * sectors that gained any. `seen` stays as it was, and is what comes back when nothing was gained.
 */
export function reveal(seen: SeenGround, sectors: readonly SectorView[], point: Point): { seen: SeenGround; gained: string[] } {
  const added = new Map<string, Uint8Array>();
  for (const sector of sectors) {
    if (sector.kind !== 'outdoor') continue;
    const origin = sectorOrigin(sector);
    const { columns, rows } = seenGrid(sector);
    const middleOf = cellMiddles(sector);
    const held = seenCells(seen, sector);
    let cells = held;
    const firstColumn = Math.max(0, cellAt(point.x - SEEN_REACH_METERS - origin.x));
    const lastColumn = Math.min(columns - 1, cellAt(point.x + SEEN_REACH_METERS - origin.x));
    const firstRow = Math.max(0, cellAt(point.z - SEEN_REACH_METERS - origin.z));
    const lastRow = Math.min(rows - 1, cellAt(point.z + SEEN_REACH_METERS - origin.z));
    for (let row = firstRow; row <= lastRow; row += 1) {
      for (let column = firstColumn; column <= lastColumn; column += 1) {
        const index = row * columns + column;
        if (distance(middleOf(index), point) > SEEN_REACH_METERS || hasCell(cells, index)) continue;
        // Not `held.slice()`, which shares its memory when the bits were decoded into a Node `Buffer`.
        if (cells === undefined || cells === held) cells = held === undefined ? new Uint8Array(seenByteLength(sector)) : new Uint8Array(held);
        cells[index >> 3]! |= 1 << (index & 7);
      }
    }
    if (cells !== undefined && cells !== held) added.set(sector.name, cells);
  }
  return { seen: added.size === 0 ? seen : new Map([...seen, ...added]), gained: [...added.keys()] };
}

/** Whether the point, in the coordinates of the sector's space, lies in a seen cell of the sector. Off its cells it never does. */
export function isSeen(seen: SeenGround, sector: SectorView, point: Point): boolean {
  const origin = sectorOrigin(sector);
  const { columns, rows } = seenGrid(sector);
  if (!rectContains({ ...origin, width: columns * SEEN_CELL_METERS, depth: rows * SEEN_CELL_METERS }, point, EDGE_TOLERANCE)) return false;
  const column = clamp(cellAt(point.x - origin.x), 0, columns - 1);
  const row = clamp(cellAt(point.z - origin.z), 0, rows - 1);
  return seenCellsOf(seen, sector)(row * columns + column);
}

/** Whether the dreamer has explored any of the outdoor sector, or sees it whole by rule. */
export function hasSeenGround(seen: SeenGround, sector: SectorView): boolean {
  return sector.name === TOWN_SECTOR || (seenCells(seen, sector)?.some((bits) => bits !== 0) ?? false);
}

/** Tells the middle of each cell of the sector, in the coordinates of its space, by its place in the sector's bits. */
export function cellMiddles(sector: SectorView): (index: number) => Point {
  const { x, z } = sectorOrigin(sector);
  const { columns } = seenGrid(sector);
  return (index) => ({ x: x + ((index % columns) + 0.5) * SEEN_CELL_METERS, z: z + (Math.floor(index / columns) + 0.5) * SEEN_CELL_METERS });
}

/** Tells of each cell of the outdoor sector, by its place in the sector's bits, whether it is seen. */
export function seenCellsOf(seen: SeenGround, sector: SectorView): (index: number) => boolean {
  if (sector.name === TOWN_SECTOR) return () => true;
  const cells = seenCells(seen, sector);
  return (index) => hasCell(cells, index);
}

/** Whether any seen cell of the outdoor sector reaches into the circle. */
export function isCircleSeen(seen: SeenGround, sector: SectorView, at: Point, radius: number): boolean {
  if (!hasSeenGround(seen, sector)) return false;
  const { columns, rows } = seenGrid(sector);
  const middleOf = cellMiddles(sector);
  const isCellSeen = seenCellsOf(seen, sector);
  const half = SEEN_CELL_METERS / 2;
  for (let index = 0; index < columns * rows; index += 1) {
    if (!isCellSeen(index)) continue;
    const { x, z } = middleOf(index);
    if (distanceToRect(at, { x: x - half, z: z - half, width: SEEN_CELL_METERS, depth: SEEN_CELL_METERS }) <= radius) return true;
  }
  return false;
}

/** The column or row that lies `meters` from the sector's corner. */
function cellAt(meters: number): number {
  return Math.floor(meters / SEEN_CELL_METERS);
}

/** Whether bits are as many as the sector's grid takes. Those of a sector resized since are not, unless its new grid takes as many. */
export function fitsSeenGrid(cells: Uint8Array, sector: SectorView): boolean {
  return cells.length === seenByteLength(sector);
}

function seenByteLength(sector: SectorView): number {
  const { columns, rows } = seenGrid(sector);
  return Math.ceil((columns * rows) / 8);
}

/** The sector's bits, or `undefined` when there are none or they do not fit its grid. */
function seenCells(seen: SeenGround, sector: SectorView): Uint8Array | undefined {
  const cells = seen.get(sector.name);
  return cells !== undefined && fitsSeenGrid(cells, sector) ? cells : undefined;
}

function hasCell(cells: Uint8Array | undefined, index: number): boolean {
  return cells !== undefined && ((cells[index >> 3]! >> (index & 7)) & 1) === 1;
}
