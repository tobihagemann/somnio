import { closestOnRect, distance, modelToWorld, worldToModel } from './geometry.ts';
import type { Point, Rect, Transform } from './geometry.ts';

/**
 * How a dreamer acts on something that stands still: from any side of it. What they may act from is
 * every clear spot near enough to the ground it takes up, so nothing names one point to stand on.
 * The server judges an act by `inReach`, and the client walks to the spot that is the shortest walk
 * away (`findPathBeside`). A seat (`placedSeats`) and a door (`doorContains`) have rules of their
 * own, since a sitter slides onto their place from beside it and a doorway leads one way.
 */
export interface ReachTarget {
  /** Where it stands, and the way it is turned. */
  transform: Transform;
  /** The ground it takes up, in its model's space. */
  extent: readonly Rect[];
  /** How near that ground a dreamer's center has to come. */
  reach: number;
  /**
   * How near it a walk steps up before it acts, where nothing stands between, so a hand meets what it
   * reaches for. Without it the walk ends as soon as it is in reach.
   */
  stance?: number;
}

/** A target that is one point, as a drop, a fixture, and an NPC are. */
export function pointTarget({ x, z }: Point, reach: number, stance?: number): ReachTarget {
  return { transform: { x, z, yaw: 0 }, extent: [{ x: 0, z: 0, width: 0, depth: 0 }], reach, ...(stance === undefined ? {} : { stance }) };
}

/** The point of the target nearest the given one. */
export function nearestOfTarget({ transform, extent }: ReachTarget, from: Point): Point {
  const at = worldToModel(transform, from);
  const points = extent.map((rect) => closestOnRect(at, rect));
  return modelToWorld(
    transform,
    points.reduce((nearest, point) => (distance(at, point) < distance(at, nearest) ? point : nearest)),
  );
}

/** How far the point lies from the target: 0 on it. */
export function metersFrom({ transform, extent }: ReachTarget, from: Point): number {
  const at = worldToModel(transform, from);
  let away = Number.POSITIVE_INFINITY;
  for (const rect of extent) away = Math.min(away, distance(at, closestOnRect(at, rect)));
  return away;
}

/** Whether a dreamer standing at the point reaches the target. */
export function inReach(target: ReachTarget, from: Point): boolean {
  return metersFrom(target, from) <= target.reach;
}
