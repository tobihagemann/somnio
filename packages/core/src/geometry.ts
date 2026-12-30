/**
 * Ground-plane geometry in meters: `x` runs east and `z` south. Angles are degrees
 * counter-clockwise seen from above.
 */

export interface Point {
  x: number;
  z: number;
}

export interface Size {
  width: number;
  depth: number;
}

/** Axis-aligned rectangle; `x`/`z` is the minimum corner. */
export interface Rect {
  x: number;
  z: number;
  width: number;
  depth: number;
}

export interface Segment {
  a: Point;
  b: Point;
}

/** A stretch of an outline and the unit normal out of it. */
export interface Face extends Segment {
  normal: Point;
}

/** A corner of an outline, as `[x, z]`. */
export type Corner = readonly [x: number, z: number];

/** A convex piece of ground, by its corners in turn, counterclockwise seen from above with north up. */
export interface Outline {
  corners: readonly Corner[];
}

/** An outline as the faces round it, which every measure of it is taken from. */
export type Shape = readonly Face[];

/** Where a model stands: its origin and its yaw. A `Placement` is one. */
export interface Transform {
  x: number;
  z: number;
  yaw: number;
}

/**
 * How far apart two edges may be and still count as one. Origins, sizes, and registry rects are
 * decimal meters, so sums that should meet miss by a rounding error (`5.12 + 30.72` is
 * `35.839999999999996`); every adjacency, overlap, and edge test allows this much.
 */
export const EDGE_TOLERANCE = 0.001;

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** The point of the rect nearest the given one: the point itself on or inside it. */
export function closestOnRect(point: Point, rect: Rect): Point {
  return { x: clamp(point.x, rect.x, rect.x + rect.width), z: clamp(point.z, rect.z, rect.z + rect.depth) };
}

/** How far the point lies from the rect: 0 on or inside it. */
export function distanceToRect(point: Point, rect: Rect): number {
  return distance(point, closestOnRect(point, rect));
}

/**
 * The point of the segment nearest the given one. An axis-aligned segment is clamped like a rect,
 * so a point beside it keeps its coordinate along the segment exactly.
 */
export function closestOnSegment(point: Point, segment: Segment): Point {
  const { a, b } = segment;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx === 0 || dz === 0) return { x: clamp(point.x, Math.min(a.x, b.x), Math.max(a.x, b.x)), z: clamp(point.z, Math.min(a.z, b.z), Math.max(a.z, b.z)) };
  const along = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz), 0, 1);
  return { x: a.x + dx * along, z: a.z + dz * along };
}

/**
 * Where the sides of two outlines, each by its corners in turn, come nearest each other, and how far apart
 * they are there: 0 where they touch or cross. One wholly inside the other is as far from it as their sides are.
 */
export function nearestPoints(a: readonly Point[], b: readonly Point[]): { from: Point; to: Point; apart: number } {
  const [sides, others] = [sidesOf(a), sidesOf(b)];
  for (const side of sides) {
    for (const other of others) {
      const at = crossing(side, other);
      if (at !== undefined) return { from: at, to: at, apart: 0 };
    }
  }
  let nearest = { from: a[0]!, to: b[0]!, apart: Number.POSITIVE_INFINITY };
  const take = (from: Point, to: Point): void => {
    const apart = distance(from, to);
    if (apart < nearest.apart) nearest = { from, to, apart };
  };
  for (const corner of a) for (const side of others) take(corner, closestOnSegment(corner, side));
  for (const corner of b) for (const side of sides) take(closestOnSegment(corner, side), corner);
  return nearest;
}

function sidesOf(corners: readonly Point[]): Segment[] {
  return corners.map((a, index) => ({ a, b: corners[(index + 1) % corners.length]! }));
}

/** Where the two segments cross, `undefined` where they do not or run the same way. */
function crossing(one: Segment, other: Segment): Point | undefined {
  const [dx, dz] = [one.b.x - one.a.x, one.b.z - one.a.z];
  const [otherDx, otherDz] = [other.b.x - other.a.x, other.b.z - other.a.z];
  const slant = dx * otherDz - dz * otherDx;
  if (slant === 0) return undefined;
  const [x, z] = [other.a.x - one.a.x, other.a.z - one.a.z];
  const along = (x * otherDz - z * otherDx) / slant;
  const otherAlong = (x * dz - z * dx) / slant;
  return along < 0 || along > 1 || otherAlong < 0 || otherAlong > 1 ? undefined : { x: one.a.x + dx * along, z: one.a.z + dz * along };
}

/** The rect as an outline. */
export function rectOutline({ x, z, width, depth }: Rect): Outline {
  return {
    corners: [
      [x, z],
      [x, z + depth],
      [x + width, z + depth],
      [x + width, z],
    ],
  };
}

/** The rect round the outline. */
export function outlineBounds({ corners }: Outline): Rect {
  const xs = corners.map(([x]) => x);
  const zs = corners.map(([, z]) => z);
  const [x, z] = [Math.min(...xs), Math.min(...zs)];
  return { x, z, width: Math.max(...xs) - x, depth: Math.max(...zs) - z };
}

/** How far from the origin the outlines reach, 0 for none. */
export function outlinesReach(outlines: readonly Outline[]): number {
  return Math.max(0, ...outlines.flatMap(({ corners }) => corners.map(([x, z]) => Math.hypot(x, z))));
}

export function outlineShape({ corners }: Outline): Shape {
  return corners.map(([x, z], index) => {
    const [toX, toZ] = corners[(index + 1) % corners.length]!;
    const length = Math.hypot(toX - x, toZ - z);
    return { a: { x, z }, b: { x: toX, z: toZ }, normal: { x: (z - toZ) / length, z: (toX - x) / length } };
  });
}

/** How far the point lies out from the line of the face; less than 0 behind it. */
export function outFromFace(point: Point, { a, normal }: Face): number {
  return (point.x - a.x) * normal.x + (point.z - a.z) * normal.z;
}

/** The point of the shape nearest the given one: the point itself on or inside it. */
export function closestOnShape(point: Point, shape: Shape): Point {
  let nearest = point;
  let away = Number.POSITIVE_INFINITY;
  for (const face of shape) {
    if (outFromFace(point, face) <= 0) continue;
    const onFace = closestOnSegment(point, face);
    const off = distance(point, onFace);
    if (off >= away) continue;
    nearest = onFace;
    away = off;
  }
  return nearest;
}

/** How far the point lies from the shape: 0 on or inside it. */
export function distanceToShape(point: Point, shape: Shape): number {
  return distance(point, closestOnShape(point, shape));
}

/** Whether the point lies nearer the shape than `reach`. One face it lies that far out from rules a point out, which spares most the full measure. */
export function isNearShape(point: Point, shape: Shape, reach: number): boolean {
  for (const face of shape) if (outFromFace(point, face) >= reach) return false;
  return distanceToShape(point, shape) < reach;
}

export function rectCenter(rect: Rect): Point {
  return { x: rect.x + rect.width / 2, z: rect.z + rect.depth / 2 };
}

/** The rect of the size round the origin, as a model's footprint lies in its space. */
export function centeredRect({ width, depth }: Size): Rect {
  return { x: -width / 2, z: -depth / 2, width, depth };
}

/** The point as a rect of no size. */
export function pointRect({ x, z }: Point): Rect {
  return { x, z, width: 0, depth: 0 };
}

/** The rect with the two points at opposite corners. */
export function rectBetween(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), z: Math.min(a.z, b.z), width: Math.abs(a.x - b.x), depth: Math.abs(a.z - b.z) };
}

/** The rect with each side moved `by` meters out. */
export function widenedRect({ x, z, width, depth }: Rect, by: number): Rect {
  return { x: x - by, z: z - by, width: width + 2 * by, depth: depth + 2 * by };
}

/** Edges are inclusive; `slack` widens the rect on every side. */
export function rectContains(rect: Rect, point: Point, slack = 0): boolean {
  return point.x >= rect.x - slack && point.x <= rect.x + rect.width + slack && point.z >= rect.z - slack && point.z <= rect.z + rect.depth + slack;
}

/** Whether two rects share ground, beyond `EDGE_TOLERANCE`; rects that only touch do not. */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x + a.width - b.x > EDGE_TOLERANCE && b.x + b.width - a.x > EDGE_TOLERANCE && a.z + a.depth - b.z > EDGE_TOLERANCE && b.z + b.depth - a.z > EDGE_TOLERANCE
  );
}

/** How far apart two rects lie: 0 where they touch or overlap. */
export function rectDistance(a: Rect, b: Rect): number {
  const dx = Math.max(0, a.x - (b.x + b.width), b.x - (a.x + a.width));
  const dz = Math.max(0, a.z - (b.z + b.depth), b.z - (a.z + a.depth));
  return Math.hypot(dx, dz);
}

/**
 * A model-space point (the model's +X east and +Z south at yaw 0) in the space the transform
 * stands in. Together with `worldToModel` this is the one definition of a placement's yaw: a
 * model-space heading `h` faces `h + yaw` in the world.
 */
export function modelToWorld(transform: Transform, point: Point): Point {
  const radians = (transform.yaw * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return {
    x: transform.x + point.x * cos + point.z * sin,
    z: transform.z - point.x * sin + point.z * cos,
  };
}

/** The inverse of `modelToWorld`. */
export function worldToModel(transform: Transform, point: Point): Point {
  const radians = (transform.yaw * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const dx = point.x - transform.x;
  const dz = point.z - transform.z;
  return {
    x: dx * cos - dz * sin,
    z: dx * sin + dz * cos,
  };
}

/** Confines `value` to `[lower, upper]`. */
export function clamp(value: number, lower: number, upper: number): number {
  return Math.min(Math.max(value, lower), upper);
}

/** Eases from 0 to 1 as `value` runs from `from` to `to`, held at either end. */
export function smoothstep(from: number, to: number, value: number): number {
  const share = clamp((value - from) / (to - from), 0, 1);
  return share * share * (3 - 2 * share);
}
