import { closestOnShape, distance, modelToWorld, worldToModel } from './geometry.ts';
import type { Point, Shape, Transform } from './geometry.ts';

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
  /** The ground it takes up, in its model's space: none for a target that is one point, where it stands. */
  extent: readonly Shape[];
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
  return { transform: { x, z, yaw: 0 }, extent: [], reach, ...(stance === undefined ? {} : { stance }) };
}

/** The point of the target nearest the given one. */
export function nearestOfTarget(target: ReachTarget, from: Point): Point {
  return modelToWorld(target.transform, nearestInModel(target, worldToModel(target.transform, from)));
}

/** How far the point lies from the target: 0 on it. */
export function metersFrom(target: ReachTarget, from: Point): number {
  if (target.extent.length === 0) return distance(from, target.transform);
  const at = worldToModel(target.transform, from);
  return distance(at, nearestInModel(target, at));
}

function nearestInModel({ extent }: ReachTarget, at: Point): Point {
  if (extent.length === 0) return { x: 0, z: 0 };
  const points = extent.map((shape) => closestOnShape(at, shape));
  return points.reduce((nearest, point) => (distance(at, point) < distance(at, nearest) ? point : nearest));
}

/** Whether a dreamer standing at the point reaches the target. */
export function inReach(target: ReachTarget, from: Point): boolean {
  return metersFrom(target, from) <= target.reach;
}
