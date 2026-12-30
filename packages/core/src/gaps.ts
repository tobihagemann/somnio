import { blockingCorners, collisionNear } from './collision.ts';
import type { Body, SpaceCollision } from './collision.ts';
import { nearestPoints, rectContains } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';

/**
 * The gaps between two things that stand close, which a grid of cell centers may miss: a body with a
 * few centimeters to spare goes through on one line alone. Between two convex outlines the ground
 * straight across the line that joins them where they are nearest is free of both however far one goes,
 * so that is the line a gap is gone through on.
 */
export interface Gap {
  /** The middle of the room a walker's center has where the two are nearest. */
  middle: Point;
  /** The unit direction through, to either side alike. */
  through: Point;
  /** How far across the walker's center can stand there. */
  room: number;
}

/** What a gap has on one side: a convex outline by its corners, one for something round, and how far a walker's center keeps from it. */
interface GapSide {
  corners: readonly Point[];
  keep: number;
}

/** The widest room for a walker's center that is still a gap. In more, a row of the search's cell centers always lies clear. */
export const GAP_ROOM = 0.5;
/** How far off level a side may lie and still run beside the other. */
const FLUSH = 1e-6;
/** The side of the squares the sides are filed by, to compare only those that stand close. */
const FILED = 2;

/**
 * The gaps with their middle in the rect, for a walker of `radius`, between two things of the world or,
 * where `bodies` stand, between one of them and either. A body is kept `margin` clear of.
 */
export function gapsIn(collision: SpaceCollision, rect: Rect, radius: number, bodies: readonly Body[] = [], margin = 0): Gap[] {
  const reach = 2 * radius + GAP_ROOM;
  const things = blockingCorners(collisionNear(collision, rect, reach)).map((corners): GapSide => ({ corners, keep: radius }));
  const round = bodies.map((body): GapSide => ({ corners: [body], keep: radius + body.radius + margin }));
  const files = new Map<string, number[]>();
  const sides = [...round, ...things];
  const gaps: Gap[] = [];
  const met = new Set<number>();
  sides.forEach((side, index) => {
    // Half the room to spare on either side brings any two that make a gap into one square.
    const pad = side.keep + GAP_ROOM / 2;
    const xs = side.corners.map(({ x }) => x);
    const zs = side.corners.map(({ z }) => z);
    const square = (at: number): number => Math.floor(at / FILED);
    for (
      let column = square(Math.max(Math.min(...xs) - pad, rect.x - pad));
      column <= square(Math.min(Math.max(...xs) + pad, rect.x + rect.width + pad));
      column += 1
    ) {
      for (
        let row = square(Math.max(Math.min(...zs) - pad, rect.z - pad));
        row <= square(Math.min(Math.max(...zs) + pad, rect.z + rect.depth + pad));
        row += 1
      ) {
        const key = `${column},${row}`;
        const filed = files.get(key);
        if (filed === undefined) {
          files.set(key, [index]);
          continue;
        }
        for (const other of filed) {
          const pair = other * sides.length + index;
          if (met.has(pair) || (round.length > 0 && other >= round.length)) continue;
          met.add(pair);
          const gap = gapBetween(sides[other]!, side);
          if (gap !== undefined && rectContains(rect, gap.middle)) gaps.push(gap);
        }
        filed.push(index);
      }
    }
  });
  return gaps;
}

/** The gap between the two, `undefined` where a walker does not fit or has more room than a gap's. */
function gapBetween(a: GapSide, b: GapSide): Gap | undefined {
  const { from, to, apart } = nearestPoints(a.corners, b.corners);
  if (apart === 0) return undefined;
  const room = apart - a.keep - b.keep;
  if (room < 0 || room > GAP_ROOM) return undefined;
  const across = { x: (to.x - from.x) / apart, z: (to.z - from.z) / apart };
  const through = { x: across.z, z: -across.x };
  // Two sides that run beside each other are as near all along: the middle of that stretch.
  const spans = [flushSpan(a.corners, from, across, through), flushSpan(b.corners, from, { x: -across.x, z: -across.z }, through)];
  const low = Math.max(...spans.map(([start]) => start));
  const high = Math.min(...spans.map(([, end]) => end));
  const along = (low + high) / 2;
  const off = a.keep + room / 2;
  return { middle: { x: from.x + across.x * off + through.x * along, z: from.z + across.z * off + through.z * along }, through, room };
}

/** How far along `through`, from `from`, the outline runs level with the point of it furthest out that way. */
function flushSpan(corners: readonly Point[], from: Point, out: Point, through: Point): [number, number] {
  const offsets = corners.map((corner) => ({ x: corner.x - from.x, z: corner.z - from.z }));
  const heights = offsets.map(({ x, z }) => x * out.x + z * out.z);
  const furthest = Math.max(...heights);
  const level = offsets.filter((_, index) => heights[index]! >= furthest - FLUSH).map(({ x, z }) => x * through.x + z * through.z);
  return [Math.min(...level), Math.max(...level)];
}
