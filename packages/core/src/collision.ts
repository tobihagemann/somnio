import { SOMNIO_CONSTANTS } from './constants.ts';
import {
  EDGE_TOLERANCE,
  centeredRect,
  clamp,
  closestOnSegment,
  closestOnShape,
  distance,
  distanceToRect,
  isNearShape,
  modelToWorld,
  nearestPoints,
  outlineBounds,
  outlineShape,
  outlinesReach,
  pointRect,
  rectCenter,
  rectContains,
  rectDistance,
  rectOutline,
  worldToModel,
} from './geometry.ts';
import type { Face, Outline, Point, Rect, Segment, Shape, Transform } from './geometry.ts';
import { buildModelGrid, someModelNear } from './modelGrid.ts';
import type { ModelGrid } from './modelGrid.ts';
import { isObstacle, moundHeightAt, moundHeightUnder, objectModel, placementColliders, placementElevation } from './modelRegistry.ts';
import type { ModelRegistry, Mound, ObjectModelRule, WalkSurface } from './modelRegistry.ts';
import { sectorOrigin, sectorPointInSpace, sectorRect } from './sector.ts';
import type { Sector } from './sector.ts';
import type { Space, WorldIssue } from './world.ts';

/**
 * Collision and ground height for one space. The client's predictor and the server's movement
 * check both run on this module over the same sectors and registry, so the two judge a move by
 * the same rule. A client whose reports arrive in time is therefore never corrected. A divergence
 * here shows up as the server rejecting moves the client already drew.
 *
 * A placement is evaluated in its model's space: the point is taken through the placement's
 * inverse position and yaw and tested against the registry's outlines there, those its elevation calls
 * for (`placementColliders`), so any yaw works. A blocker is evaluated the same way, as an outline in
 * the space of its own center and yaw.
 */

/** The longest stretch a move is checked or taken in one piece. */
export const MOVE_SUBSTEP = 0.05;

/** A distance this close to a radius is contact, and contact is clear, so a slide along a wall does not stick. */
export const CONTACT_TOLERANCE = 1e-6;

/** The rounding allowed in the overlap's rise, per meter walked: a step along the line between two bodies the walker overlaps leaves the rise at 0 only up to rounding. */
const OVERLAP_RISE_TOLERANCE = 1e-9;

/** How far a glide may still lean into a face that refused its step: rounding residue, not a push into a wedge. */
const WEDGE_TOLERANCE = 1e-9;

/** A glide shorter than this is what clipping leaves of a head-on step, and would only creep. */
const NEGLIGIBLE_GLIDE = 1e-4;

/** Rounding in a sum or a turn, per meter from the origin: how far a point or a face may miss a face's line and still lie on it. */
const FACE_ROUNDOFF = 128 * Number.EPSILON;

/** Something round that stands in the way: an NPC, a player, or a monster. */
export interface Body extends Point {
  radius: number;
}

/**
 * Another dreamer or a nightmare as a dreamer's walk meets it. The walk judges the dreamer at
 * `playerSlimRadius` against everything, so a body they touch at `playerRadius` is wider by the difference.
 */
export function bodyInWalk(body: Body): Body {
  return { ...body, radius: body.radius + SOMNIO_CONSTANTS.playerRadius - SOMNIO_CONSTANTS.playerSlimRadius };
}

/** One placement's collision geometry, in its model's space. */
export interface PlacedModel {
  sector: string;
  placement: string;
  modelId: string;
  /** Where the model stands in the space. */
  transform: Transform;
  /** How far from the model's origin its geometry reaches. */
  reach: number;
  colliders: readonly Shape[];
  walkSurfaces: readonly WalkSurface[];
  /** The soft rise a body walks over, on a model that is one. */
  mound: Mound | undefined;
  ledges: readonly Segment[];
}

/** One blocker, in the space of its own center and yaw. */
export interface PlacedBlocker {
  transform: Transform;
  /** How far from the center its corners reach. */
  reach: number;
  shape: Shape;
  /** Whether it is water too deep to wade, which a body that swims crosses (`forSwimmers`). */
  deepWater: boolean;
}

export interface SpaceCollision {
  /** The walkable area is the union of these. */
  sectors: Rect[];
  /** The stretches of sector edge with no neighboring sector, which block. */
  edges: Segment[];
  blockers: PlacedBlocker[];
  models: PlacedModel[];
  /** `blockers` and `models` filed by where they reach, built with them, so a check visits only those near it. */
  blockerGrid: ModelGrid<PlacedBlocker>;
  modelGrid: ModelGrid<PlacedModel>;
  /** What the space's content gets wrong; none of it stops the space from loading. */
  issues: WorldIssue[];
}

/** What a model comes to in collision by the outlines it blocks with, kept from one build to the next, since a client builds again at each sector that comes. */
const geometries = new WeakMap<readonly Outline[], Pick<PlacedModel, 'reach' | 'colliders' | 'ledges'>>();

export function buildSpaceCollision(space: Space, registry: ModelRegistry): SpaceCollision {
  const sectors = space.sectors.map(sectorRect);
  const blockers: PlacedBlocker[] = [];
  const models: PlacedModel[] = [];
  const issues: WorldIssue[] = [];
  for (const sector of space.sectors) {
    const origin = sectorOrigin(sector);
    for (const blocker of sector.blockers) {
      const { width, depth, yaw } = blocker;
      const center = rectCenter(blocker);
      blockers.push({
        transform: { x: origin.x + center.x, z: origin.z + center.z, yaw },
        reach: Math.hypot(width, depth) / 2,
        shape: outlineShape(rectOutline(centeredRect(blocker))),
        deepWater: blocker.deepWater === true,
      });
    }
    for (const placement of sector.placements) {
      const rule = objectModel(registry, placement.modelId);
      if (rule === undefined) {
        issues.push(placementIssue(sector.name, placement.id, `model "${placement.modelId}" is not in the registry, so it does not collide`));
        continue;
      }
      if (!isObstacle(rule)) continue;
      const colliders = placementColliders(placement, rule);
      if (rule.solidity === 'solid' && colliders.length === 0) continue;
      if (placement.elevation !== 0 && placementElevation(placement, rule) === 0) {
        const carrier = rule.mound === undefined ? 'has walk surfaces' : 'is a mound';
        issues.push(placementIssue(sector.name, placement.id, `elevation ${placement.elevation} is ignored: model "${rule.id}" ${carrier}`));
      }
      let geometry = geometries.get(colliders);
      if (geometry === undefined) {
        geometry = { reach: modelReach({ ...rule, colliders }), colliders: colliders.map(outlineShape), ledges: walkSurfaceLedges(rule.walkSurfaces) };
        geometries.set(colliders, geometry);
      }
      models.push({
        sector: sector.name,
        placement: placement.id,
        modelId: placement.modelId,
        transform: { x: origin.x + placement.x, z: origin.z + placement.z, yaw: placement.yaw },
        walkSurfaces: rule.walkSurfaces,
        mound: rule.mound,
        ...geometry,
      });
    }
  }
  // Each placement is reported once, naming the first it overlaps, so the issues grow with the placements and not with their pairs.
  // Only models with walk surfaces can overlap, and few have any, so only those are paired.
  const reported = new Set<PlacedModel>();
  const standable = models.filter((model) => model.walkSurfaces.length > 0);
  standable.forEach((model, index) => {
    for (let next = index + 1; next < standable.length; next += 1) {
      const other = standable[next]!;
      if ((reported.has(model) && reported.has(other)) || !walkSurfacesOverlap(model, other)) continue;
      for (const [placed, overlapped] of [
        [model, other],
        [other, model],
      ] as const) {
        if (reported.has(placed)) continue;
        reported.add(placed);
        issues.push(placementIssue(placed.sector, placed.placement, `walk surfaces overlap those of "${overlapped.placement}" in ${overlapped.sector}`));
      }
    }
  });
  return {
    sectors,
    edges: sectors.flatMap((rect) => openEdges(rect, sectors, () => true)),
    blockers,
    models,
    blockerGrid: buildModelGrid(blockers),
    modelGrid: buildModelGrid(models),
    issues,
  };
}

/** The collision as a body that swims meets it: water too deep to wade does not stop it. */
export function forSwimmers(collision: SpaceCollision): SpaceCollision {
  const blockers = collision.blockers.filter(({ deepWater }) => !deepWater);
  return blockers.length === collision.blockers.length ? collision : { ...collision, blockers, blockerGrid: buildModelGrid(blockers) };
}

function placementIssue(sector: string, id: string, message: string): WorldIssue {
  return { sector, record: 'placement', id, message };
}

function modelReach({ colliders, walkSurfaces, mound }: ObjectModelRule): number {
  const rises =
    mound === undefined ? [] : [{ x: mound.x, z: mound.z, width: (mound.rows[0]!.length - 1) * mound.cell, depth: (mound.rows.length - 1) * mound.cell }];
  return outlinesReach([...colliders, ...[...walkSurfaces, ...rises].map(rectOutline)]);
}

/**
 * The ledges of one model: every stretch of a walk surface's edge where the ground beyond lies
 * more than the step height below it. They block like walls, so a body neither hangs over a porch
 * edge nor sinks into the plinth from the ground side. The ground beyond is the adjoining walk
 * surface of the same model, else the floor.
 */
export function walkSurfaceLedges(surfaces: readonly WalkSurface[]): Segment[] {
  return surfaces
    .filter((surface) => surface.height > SOMNIO_CONSTANTS.maxStepHeight)
    .flatMap((surface) => openEdges(surface, surfaces, (other) => surface.height - other.height <= SOMNIO_CONSTANTS.maxStepHeight));
}

/**
 * The stretches of a rect's four edges that no other rect passing `joins` adjoins from outside.
 * Segment ends come from the rects' own edges, never from sampling: an end off by a centimeter
 * leaves a corner a sliding body wedges in.
 */
function openEdges<R extends Rect>(rect: R, others: readonly R[], joins: (other: R) => boolean): Segment[] {
  const maxX = rect.x + rect.width;
  const maxZ = rect.z + rect.depth;
  const neighbors = others.filter((other) => other !== rect && joins(other));
  const segments: Segment[] = [];
  const edge = (gap: (other: R) => number, span: (other: R) => [number, number], from: number, to: number, at: (along: number) => Point): void => {
    const covers = neighbors.filter((other) => Math.abs(gap(other)) <= EDGE_TOLERANCE).map(span);
    for (const [start, end] of uncovered(from, to, covers)) segments.push({ a: at(start), b: at(end) });
  };
  const spanX = (other: R): [number, number] => [other.x, other.x + other.width];
  const spanZ = (other: R): [number, number] => [other.z, other.z + other.depth];
  edge(
    (other) => other.z + other.depth - rect.z,
    spanX,
    rect.x,
    maxX,
    (x) => ({ x, z: rect.z }),
  );
  edge(
    (other) => other.z - maxZ,
    spanX,
    rect.x,
    maxX,
    (x) => ({ x, z: maxZ }),
  );
  edge(
    (other) => other.x + other.width - rect.x,
    spanZ,
    rect.z,
    maxZ,
    (z) => ({ x: rect.x, z }),
  );
  edge(
    (other) => other.x - maxX,
    spanZ,
    rect.z,
    maxZ,
    (z) => ({ x: maxX, z }),
  );
  return segments;
}

/** The stretches of `[from, to]` no cover reaches. A stretch within `EDGE_TOLERANCE` is rounding, not a gap. */
function uncovered(from: number, to: number, covers: readonly [number, number][]): [number, number][] {
  const gaps: [number, number][] = [];
  let cursor = from;
  for (const [start, end] of covers.toSorted((a, b) => a[0] - b[0])) {
    if (end <= cursor || start >= to) continue;
    if (start - cursor > EDGE_TOLERANCE) gaps.push([cursor, start]);
    cursor = end;
  }
  if (to - cursor > EDGE_TOLERANCE) gaps.push([cursor, to]);
  return gaps;
}

/** Walk surfaces of two placements sharing ground. Oriented rects, so the test is a separating-axis one. */
function walkSurfacesOverlap(a: PlacedModel, b: PlacedModel): boolean {
  if (distance(a.transform, b.transform) > a.reach + b.reach) return false;
  const quads = (model: PlacedModel): Point[][] =>
    model.walkSurfaces.map((surface) => rectOutline(surface).corners.map(([x, z]) => modelToWorld(model.transform, { x, z })));
  const others = quads(b);
  return quads(a).some((quad) => others.some((other) => quadsOverlap(quad, other)));
}

function quadsOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  for (const quad of [a, b]) {
    for (const index of [0, 1]) {
      const from = quad[index]!;
      const to = quad[index + 1]!;
      const length = distance(from, to);
      const along = (point: Point): number => ((point.x - from.x) * (to.x - from.x) + (point.z - from.z) * (to.z - from.z)) / length;
      const spanA = a.map(along);
      const spanB = b.map(along);
      if (Math.min(Math.max(...spanA), Math.max(...spanB)) - Math.max(Math.min(...spanA), Math.min(...spanB)) <= EDGE_TOLERANCE) return false;
    }
  }
  return true;
}

function distanceToSegment(point: Point, segment: Segment): number {
  return distance(point, closestOnSegment(point, segment));
}

/** A feature as the glide sees it: where it lies nearest a point, and the faces of its boundary, both in the coordinates the feature is given in. */
interface Feature {
  nearest: (point: Point) => Point;
  faces: () => readonly Face[];
}

function shapeFeature(shape: Shape): Feature {
  return { nearest: (to) => closestOnShape(to, shape), faces: () => shape };
}

/** A segment has a face on each side. */
function segmentFeature(segment: Segment): Feature {
  return {
    nearest: (to) => closestOnSegment(to, segment),
    faces: () => {
      const length = distance(segment.a, segment.b);
      if (length === 0) return [];
      const normal = { x: (segment.a.z - segment.b.z) / length, z: (segment.b.x - segment.a.x) / length };
      return [
        { ...segment, normal },
        { ...segment, normal: { x: -normal.x, z: -normal.z } },
      ];
    },
  };
}

/** A model-space feature taken in the space the model stands in. */
function inModel(transform: Transform, feature: Feature): Feature {
  const turn = { x: 0, z: 0, yaw: transform.yaw };
  return {
    nearest: (to) => modelToWorld(transform, feature.nearest(worldToModel(transform, to))),
    faces: () =>
      feature.faces().map((face) => ({ a: modelToWorld(transform, face.a), b: modelToWorld(transform, face.b), normal: modelToWorld(turn, face.normal) })),
  };
}

/**
 * Whether `visit` accepts one of the edges, blockers, colliders, and ledges that a circle of
 * `radius` centered on the point touches. The walk stops at the first it accepts.
 */
function someFeatureTouched(collision: SpaceCollision, point: Point, radius: number, visit: (feature: Feature) => boolean): boolean {
  const reach = radius - CONTACT_TOLERANCE;
  for (const edge of collision.edges) {
    const { a, b } = edge;
    if (Math.max(a.x, b.x) < point.x - radius || Math.min(a.x, b.x) > point.x + radius) continue;
    if (Math.max(a.z, b.z) < point.z - radius || Math.min(a.z, b.z) > point.z + radius) continue;
    if (distanceToSegment(point, edge) < reach && visit(segmentFeature(edge))) return true;
  }
  if (
    someModelNear(
      collision.blockerGrid,
      pointRect(point),
      radius,
      ({ transform, shape }) => isNearShape(worldToModel(transform, point), shape, reach) && visit(inModel(transform, shapeFeature(shape))),
    )
  )
    return true;
  return someModelNear(collision.modelGrid, pointRect(point), radius, (model) => {
    if (distance(point, model.transform) > model.reach + radius) return false;
    const local = worldToModel(model.transform, point);
    for (const shape of model.colliders) {
      if (isNearShape(local, shape, reach) && visit(inModel(model.transform, shapeFeature(shape)))) return true;
    }
    for (const ledge of model.ledges) {
      if (distanceToSegment(local, ledge) < reach && visit(inModel(model.transform, segmentFeature(ledge)))) return true;
    }
    return false;
  });
}

/** The placed models a circle of `radius` centered on the point touches a collider of. */
export function modelsTouched(collision: SpaceCollision, point: Point, radius: number): PlacedModel[] {
  const touched: PlacedModel[] = [];
  someModelNear(collision.modelGrid, pointRect(point), radius, (model) => {
    const local = worldToModel(model.transform, point);
    if (model.colliders.some((shape) => isNearShape(local, shape, radius - CONTACT_TOLERANCE))) touched.push(model);
    return false;
  });
  return touched;
}

/** Everything that blocks, each as its convex corners where it stands: a collider and a blocker by its outline, an edge and a ledge by its two ends. */
export function blockingCorners(collision: SpaceCollision): Point[][] {
  const ends = ({ a, b }: Segment): Point[] => [a, b];
  const corners = (shape: Shape): Point[] => shape.map((face) => face.a);
  const placed = (transform: Transform, points: readonly Point[]): Point[] => points.map((point) => modelToWorld(transform, point));
  return [
    ...collision.edges.map(ends),
    ...collision.blockers.map(({ transform, shape }) => placed(transform, corners(shape))),
    ...collision.models.flatMap(({ transform, colliders, ledges }) =>
      [...colliders.map(corners), ...ledges.map(ends)].map((points) => placed(transform, points)),
    ),
  ];
}

/**
 * The part of the collision a circle of up to `reach` centered in the rect can touch, so `isClear`
 * judges such a circle the same on either and the part tests fewer features.
 */
export function collisionNear(collision: SpaceCollision, rect: Rect, reach: number): SpaceCollision {
  const near = (minX: number, minZ: number, maxX: number, maxZ: number): boolean =>
    minX <= rect.x + rect.width + reach && maxX >= rect.x - reach && minZ <= rect.z + rect.depth + reach && maxZ >= rect.z - reach;
  const nearRect = <M extends PlacedBlocker | PlacedModel>(grid: ModelGrid<M>): M[] => {
    const kept: M[] = [];
    someModelNear(grid, rect, reach, (model) => {
      if (distanceToRect(model.transform, rect) <= model.reach + reach) kept.push(model);
      return false;
    });
    return kept;
  };
  const blockers = nearRect(collision.blockerGrid);
  const models = nearRect(collision.modelGrid);
  return {
    sectors: collision.sectors.filter((sector) => rectDistance(sector, rect) <= reach + EDGE_TOLERANCE),
    edges: collision.edges.filter(({ a, b }) => near(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z))),
    blockers,
    models,
    blockerGrid: buildModelGrid(blockers),
    modelGrid: buildModelGrid(models),
    issues: [],
  };
}

/** True when a circle of `radius` centered on the point lies inside the space and touches no blocker, collider, or ledge. */
export function isClear(collision: SpaceCollision, point: Point, radius: number): boolean {
  return collision.sectors.some((rect) => rectContains(rect, point, EDGE_TOLERANCE)) && !someFeatureTouched(collision, point, radius, () => true);
}

/**
 * True when the strip within `halfWidth` of a line is clear (`isClear`): the line runs along the unit
 * direction `ahead` from `from` to `to` past `at`, moved `aside` to its left. It is checked by circles
 * at most `MOVE_SUBSTEP` apart, each as much wider than the strip as the circles together need to
 * cover it, so nothing between two is missed.
 */
export function isStripClear(collision: SpaceCollision, at: Point, ahead: Point, from: number, to: number, halfWidth: number, aside = 0): boolean {
  const left = { x: ahead.z, z: -ahead.x };
  const count = Math.max(1, Math.ceil((to - from) / MOVE_SUBSTEP));
  const spacing = (to - from) / count;
  const covering = Math.hypot(halfWidth, spacing / 2);
  for (let index = 0; index <= count; index += 1) {
    const along = from + spacing * index;
    if (!isClear(collision, { x: at.x + ahead.x * along + left.x * aside, z: at.z + ahead.z * along + left.z * aside }, covering)) return false;
  }
  return true;
}

/**
 * The height of the walk surface or the mound under the point, else 0. Where those of two placements
 * overlap the higher one wins, so the result never depends on record order, and two mounds running into
 * each other are walked over as one.
 */
export function groundHeightAt(collision: SpaceCollision, point: Point): number {
  return highestGround(collision, point, 0, moundHeightAt, (surface, local) => rectContains(surface, local, EDGE_TOLERANCE));
}

/** The highest ground under a level disc of `radius` about the point: every walk surface it reaches over and every mound under it, else 0. */
export function groundHeightUnder(collision: SpaceCollision, point: Point, radius: number): number {
  return highestGround(
    collision,
    point,
    radius,
    (mound, local) => moundHeightUnder(mound, local, radius),
    (surface, local) => distanceToRect(local, surface) <= radius + EDGE_TOLERANCE,
  );
}

/** The highest of the mounds and walk surfaces within `radius` of the point, else 0: each mound as `moundHeight` reads it, and each surface that `reaches` says counts. */
function highestGround(
  collision: SpaceCollision,
  point: Point,
  radius: number,
  moundHeight: (mound: Mound, local: Point) => number,
  reaches: (surface: WalkSurface, local: Point) => boolean,
): number {
  let height = 0;
  someModelNear(collision.modelGrid, pointRect(point), radius + EDGE_TOLERANCE, (model) => {
    if ((model.walkSurfaces.length === 0 && model.mound === undefined) || distance(point, model.transform) > model.reach + radius + EDGE_TOLERANCE)
      return false;
    const local = worldToModel(model.transform, point);
    if (model.mound !== undefined) height = Math.max(height, moundHeight(model.mound, local));
    for (const surface of model.walkSurfaces) {
      if (surface.height > height && reaches(surface, local)) height = surface.height;
    }
    return false;
  });
  return height;
}

/** How far out the ground is read for the way it slopes, about a body's foot. */
const SLOPE_REACH = 0.1;

/**
 * How steeply the ground rises toward +X and +Z at a point, in meters a meter: a mound's slope there, and
 * level on the floor and on a walk surface, whose steps are no slope.
 */
export function groundSlopeAt(collision: SpaceCollision, point: Point): Point {
  const onMound = someModelNear(
    collision.modelGrid,
    pointRect(point),
    EDGE_TOLERANCE,
    (model) => model.mound !== undefined && moundHeightAt(model.mound, worldToModel(model.transform, point)) > 0,
  );
  if (!onMound) return { x: 0, z: 0 };
  const rise = (dx: number, dz: number): number =>
    (groundHeightAt(collision, { x: point.x + dx, z: point.z + dz }) - groundHeightAt(collision, { x: point.x - dx, z: point.z - dz })) / (2 * SLOPE_REACH);
  return { x: rise(SLOPE_REACH, 0), z: rise(0, SLOPE_REACH) };
}

function touches(point: Point, radius: number, bodies: readonly Body[]): boolean {
  return bodies.some((body) => distance(point, body) < radius + body.radius - CONTACT_TOLERANCE);
}

/** How far past contact a body of `radius` at the point reaches into another body. */
function overlap(point: Point, radius: number, body: Body): number {
  return Math.max(0, radius + body.radius - CONTACT_TOLERANCE - distance(point, body));
}

/**
 * Whether other bodies stop a step: they do where it deepens the overlap with all of them taken
 * together. A step into a body the walker is clear of deepens it. With one body overlapped, a step
 * deepens it only by bringing the centers closer, so an overlapping pair can always separate.
 * Judged body by body, a walker overlapping two on opposite sides would near one of them with every
 * step but one square across their line. Taken together, a step between them leaves one as far as
 * it nears the other.
 */
export function bodiesBlock(from: Point, to: Point, radius: number, bodies: readonly Body[]): boolean {
  let rise = 0;
  for (const body of bodies) rise += overlap(to, radius, body) - overlap(from, radius, body);
  return rise > OVERLAP_RISE_TOLERANCE * distance(from, to);
}

/**
 * Whether bodies stop some step along the straight line from `from` to `to`, by `bodiesBlock`'s
 * rule at any spacing of steps: the overlap rises somewhere along the line. Its rate is the sum,
 * over the bodies the line is inside, of how squarely the line heads at each center. That only
 * falls while the line stays inside the same bodies, so it can first rise only at the start or
 * where the line enters or leaves a body.
 */
export function bodiesBlockLine(from: Point, to: Point, radius: number, bodies: readonly Body[]): boolean {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dz);
  if (length === 0) return false;
  const spans = bodies.flatMap((body) => {
    const contact = radius + body.radius - CONTACT_TOLERANCE;
    const along = ((body.x - from.x) * dx + (body.z - from.z) * dz) / (length * length);
    const aside = Math.abs((body.x - from.x) * dz - (body.z - from.z) * dx) / length;
    if (aside >= contact) return [];
    const half = Math.sqrt(contact * contact - aside * aside) / length;
    return [{ body, along, enters: along - half, leaves: along + half }];
  });
  const changes = [0, ...spans.flatMap((span) => [span.enters, span.leaves]).filter((at) => at > 0 && at < 1)];
  return changes.some((at) => {
    const point = { x: from.x + dx * at, z: from.z + dz * at };
    let rate = 0;
    for (const span of spans) {
      if (span.enters > at || span.leaves <= at) continue;
      const away = distance(point, span.body);
      rate += away === 0 ? -1 : ((span.along - at) * length) / away;
    }
    return rate > OVERLAP_RISE_TOLERANCE;
  });
}

/**
 * The movement rule both sides share: the server judges a reported move with this, and the client
 * never reports a move this refuses. The endpoint is tested at the full radius. The path is
 * sampled every `MOVE_SUBSTEP` at `pathRadius`, by default the radius less `pathTolerance`, which
 * is the sag of a chord between two positions on a rounded corner. No step between two samples may
 * be higher than `maxStepHeight`. NPCs never move, so they block here too; other players and
 * monsters do not.
 */
export function isLegalMove(
  collision: SpaceCollision,
  from: Point,
  to: Point,
  radius: number,
  npcs: readonly Body[],
  pathRadius = radius - SOMNIO_CONSTANTS.pathTolerance,
): boolean {
  if (!isClear(collision, to, radius) || touches(to, radius, npcs)) return false;
  const count = Math.max(1, Math.ceil(distance(from, to) / MOVE_SUBSTEP));
  let height = groundHeightAt(collision, from);
  for (let index = 1; index <= count; index += 1) {
    const sample = index === count ? to : { x: from.x + ((to.x - from.x) * index) / count, z: from.z + ((to.z - from.z) * index) / count };
    if (index < count && (!isClear(collision, sample, pathRadius) || touches(sample, pathRadius, npcs))) return false;
    const next = groundHeightAt(collision, sample);
    if (Math.abs(next - height) > SOMNIO_CONSTANTS.maxStepHeight) return false;
    height = next;
  }
  return true;
}

/**
 * Whether a body of `radius` walking straight from `from` to `to` arrives, other players and
 * monsters aside: `isLegalMove` with the path sampled at the full radius, as `resolveMove` takes a
 * player's each substep and a monster takes each step. A line grazing a corner or an NPC within
 * `pathTolerance` passes `isLegalMove` and still stops the walker short.
 */
export function straightLegClear(
  collision: SpaceCollision,
  from: Point,
  to: Point,
  npcs: readonly Body[],
  radius: number = SOMNIO_CONSTANTS.playerSlimRadius,
): boolean {
  return isLegalMove(collision, from, to, radius, npcs, radius);
}

/** The space's NPCs as the bodies a dreamer's move is checked against, but for a seated one, whose seat blocks round it. */
export function npcsInWalk(space: Space<Sector>): Body[] {
  return standingNpcs(space, SOMNIO_CONSTANTS.playerSlimRadius);
}

/** The space's NPCs as a nightmare's move and a Shade's are checked against, but for a seated one. */
export function npcBodies(space: Space<Sector>): Body[] {
  return standingNpcs(space, SOMNIO_CONSTANTS.npcRadius);
}

function standingNpcs(space: Space<Sector>, radius: number): Body[] {
  return space.sectors.flatMap((sector) => sector.npcs.flatMap((npc) => (npc.pose === 'seated' ? [] : [{ ...sectorPointInSpace(sector, npc), radius }])));
}

/**
 * Whether a player can stand at the point: a move ending there is legal, so it is clear of the
 * static world and of every NPC (`npcsInWalk`). A body arriving in contact with an NPC could never move again.
 */
export function canStand(collision: SpaceCollision, point: Point, npcs: readonly Body[], radius: number = SOMNIO_CONSTANTS.playerSlimRadius): boolean {
  return isLegalMove(collision, point, point, radius, npcs);
}

/** How far round a player a ring shuts them in. No room is as small. */
const RING_METERS = 2;
/** The sides of the outline that stands for the ground so far round them. */
const RING_SIDES = 16;

/**
 * Whether a player can stand at the point and walk away from it, rather than being shut in by a ring of
 * things round them, each too near the next to pass between.
 *
 * A body's center is kept off a convex outline by a strip of ground round it that is convex too. Where
 * the strips of two things meet, one can go from the one to the other without leaving them, and whichever
 * way one goes, one turns round the point by as much. So each chain of things that meet is gone along
 * from its first, noting how far round the point one has turned at each. A ring is where one comes to
 * the same thing a whole turn on.
 */
export function hasWayOut(collision: SpaceCollision, point: Point, npcs: readonly Body[]): boolean {
  if (!canStand(collision, point, npcs)) return false;
  const reach = RING_METERS + SOMNIO_CONSTANTS.playerSlimRadius;
  const stands = (corners: readonly Point[], radius: number) => {
    const near = cutTo(corners, point, reach + radius);
    if (near.length === 0) return [];
    const bounds = outlineBounds({ corners: near.map(({ x, z }) => [x, z]) });
    return [{ corners: near, bounds, keep: SOMNIO_CONSTANTS.playerSlimRadius + radius - CONTACT_TOLERANCE }];
  };
  const things = [
    ...blockingCorners(collisionNear(collision, pointRect(point), reach)).flatMap((corners) => stands(corners, 0)),
    ...npcs.flatMap((npc) => stands([npc], npc.radius)),
  ];
  const turned = new Map<(typeof things)[number], number>();
  for (const first of things) {
    if (turned.has(first)) continue;
    turned.set(first, 0);
    const chain = [first];
    for (const thing of chain) {
      for (const other of things) {
        const passed = thing.keep + other.keep;
        if (other === thing || rectDistance(thing.bounds, other.bounds) >= passed) continue;
        const { from, to, apart } = nearestPoints(thing.corners, other.corners);
        if (apart >= passed) continue;
        const way = [thing.corners[0]!, from, to, other.corners[0]!];
        const turn = way.slice(1).reduce((sum, at, index) => sum + turnRound(point, way[index]!, at), turned.get(thing)!);
        const before = turned.get(other);
        if (before === undefined) {
          turned.set(other, turn);
          chain.push(other);
        } else if (Math.abs(turn - before) > Math.PI) return false;
      }
    }
  }
  return true;
}

/** The part of a convex outline within `reach` of the center, as near as `RING_SIDES` straight cuts come to it: no corners where none is. */
function cutTo(corners: readonly Point[], center: Point, reach: number): readonly Point[] {
  let kept = corners;
  for (let side = 0; side < RING_SIDES && kept.length > 0; side += 1) {
    const angle = (side / RING_SIDES) * 2 * Math.PI;
    const ahead = { x: Math.sin(angle), z: Math.cos(angle) };
    const beyond = kept.map(({ x, z }) => dot({ x: x - center.x, z: z - center.z }, ahead) - reach);
    if (beyond.every((meters) => meters <= 0)) continue;
    kept = kept.flatMap((corner, index) => {
      const next = (index + 1) % kept.length;
      const share = beyond[index]! / (beyond[index]! - beyond[next]!);
      const { x, z } = kept[next]!;
      const cut = beyond[index]! * beyond[next]! < 0 ? [{ x: corner.x + (x - corner.x) * share, z: corner.z + (z - corner.z) * share }] : [];
      return beyond[index]! <= 0 ? [corner, ...cut] : cut;
    });
  }
  return kept;
}

/** How far one turns round the center on the straight way from one point to the other, in radians, less than half a turn either way. */
function turnRound(center: Point, from: Point, to: Point): number {
  const a = { x: from.x - center.x, z: from.z - center.z };
  const b = { x: to.x - center.x, z: to.z - center.z };
  return Math.atan2(a.x * b.z - a.z * b.x, dot(a, b));
}

export interface ResolvedMove {
  position: Point;
  /** The move was cut short or turned aside. */
  blocked: boolean;
}

/**
 * The client's step from `from` toward `to`, in substeps of at most `MOVE_SUBSTEP`: the full
 * substep where it is legal, else a glide along what refused it, else a slide along one axis,
 * else a stop. `bodies` are the other players and monsters at the positions the client draws them,
 * as the walk meets them (`bodyInWalk`).
 *
 * The glide runs along one face refusing the substep, by exactly the substep's share along it, so a
 * body follows a face at any yaw and rounds a corner or a round body. Of those faces it takes the
 * one that lets the body go furthest toward where it pushed. It never leans into any of them, so in
 * a corner the body glides only where its glide along one face leans into none of the others. A face
 * first counts as the run it makes with the faces in line with it, which keeps a body flush along a
 * wall of pieces. Where that glide is refused, each feature counts as it lies.
 */
export function resolveMove(collision: SpaceCollision, from: Point, to: Point, radius: number, npcs: readonly Body[], bodies: readonly Body[]): ResolvedMove {
  const substeps = Math.max(1, Math.ceil(distance(from, to) / MOVE_SUBSTEP));
  const step = { x: (to.x - from.x) / substeps, z: (to.z - from.z) / substeps };
  let position = from;
  let blocked = false;
  const legal = (next: Point): boolean => isLegalMove(collision, position, next, radius, npcs) && !bodiesBlock(position, next, radius, bodies);
  for (let index = 0; index < substeps; index += 1) {
    const full = { x: position.x + step.x, z: position.z + step.z };
    if (legal(full)) {
      position = full;
      continue;
    }
    blocked = true;
    const { runs, own } = contactNormals(collision, position, full, radius, npcs, bodies);
    const glided = (normals: readonly Point[]): Point | undefined => {
      const glide = glideAlong(step, normals);
      return glide === undefined ? undefined : { x: position.x + glide.x, z: position.z + glide.z };
    };
    const alongX = step.x === 0 ? undefined : { x: position.x + step.x, z: position.z };
    const alongZ = step.z === 0 ? undefined : { x: position.x, z: position.z + step.z };
    const next = [glided(runs), glided(own), alongX, alongZ].find((candidate) => candidate !== undefined && legal(candidate));
    if (next === undefined) break;
    position = next;
  }
  return { position, blocked };
}

/**
 * The glide along the one face that lets the step go furthest, or `undefined` where none qualifies
 * (a wedge) or the longest is too short to count. Each candidate is the step less its push into one
 * normal it pushes into, and qualifies only where it leans into none of the normals. A tie goes to
 * the larger `x`, then the larger `z`, so the order of the normals never matters. A step less its
 * push into one normal makes with the step the square of its own length, so a glide long enough to
 * count heads forward. `WEDGE_TOLERANCE` judges only the glides: a step that grazes a face by less
 * was refused all the same, and its glide along that face is the one to take.
 */
function glideAlong(step: Point, normals: readonly Point[]): Point | undefined {
  let best: Glide | undefined;
  for (const normal of normals) {
    const push = dot(step, normal);
    if (push >= 0) continue;
    const glide = { x: step.x - push * normal.x, z: step.z - push * normal.z };
    if (normals.some((other) => dot(glide, other) < -WEDGE_TOLERANCE)) continue;
    const candidate = { glide, length: Math.hypot(glide.x, glide.z) };
    if (best === undefined || outranks(candidate, best)) best = candidate;
  }
  return best === undefined || best.length < NEGLIGIBLE_GLIDE ? undefined : best.glide;
}

interface Glide {
  glide: Point;
  length: number;
}

function outranks(candidate: Glide, best: Glide): boolean {
  if (candidate.length !== best.length) return candidate.length > best.length;
  if (candidate.glide.x !== best.glide.x) return candidate.glide.x > best.glide.x;
  return candidate.glide.z > best.glide.z;
}

/**
 * For every feature that refuses a step from `at` to `probe`, the unit vector out to `at` from
 * where the feature lies nearest it: `own` as each feature lies, and `runs` with a joint taken as
 * the run it lies in. The static world refuses as `isClear` judges it, an NPC the probe overlaps,
 * and another body only where the step deepens the overlap with it, so an overlapping pair can
 * still separate.
 */
function contactNormals(
  collision: SpaceCollision,
  at: Point,
  probe: Point,
  radius: number,
  npcs: readonly Body[],
  bodies: readonly Body[],
): { runs: Point[]; own: Point[] } {
  // Only the stretch of a run between a refusing feature's nearest point and `at`'s foot on its line
  // decides the normal, and every face there lies this near `at`, whether or not it refuses the step itself.
  const nearby: Face[] = [];
  someFeatureTouched(collision, at, radius + distance(at, probe) + EDGE_TOLERANCE, (feature) => {
    nearby.push(...feature.faces());
    return false;
  });
  const roundoff = FACE_ROUNDOFF * Math.max(1, Math.abs(at.x), Math.abs(at.z));
  const runs: Point[] = [];
  const own: Point[] = [];
  someFeatureTouched(collision, probe, radius, (feature) => {
    const point = feature.nearest(at);
    const normal = outFrom(point, at);
    const run = runNormal(point, at, feature.faces(), nearby, roundoff);
    own.push(...normal);
    runs.push(...(run === undefined ? normal : [run]));
    return false;
  });
  const centers = [
    ...npcs.filter((npc) => touches(probe, radius, [npc])),
    ...bodies.filter((body) => overlap(probe, radius, body) > overlap(at, radius, body)),
  ];
  const fromCenters = centers.flatMap((center) => outFrom(center, at));
  return { runs: [...runs, ...fromCenters], own: [...own, ...fromCenters] };
}

/**
 * The normal at `at` of the run through the point where a feature lies nearest `at`, such as two
 * wall pieces or two sectors' edges in a line. Beside the run it is the run's own normal, and past
 * it the vector out from the run's end, so a joint inside a run is no corner and the run's end still
 * is. Where several of the feature's faces run through the point, as at a corner, the run nearest
 * `at` counts. `undefined` where none runs through it with `at` in front.
 */
function runNormal(point: Point, at: Point, faces: readonly Face[], nearby: readonly Face[], roundoff: number): Point | undefined {
  let best: { normal: Point; length: number } | undefined;
  for (const face of faces) {
    if (distance(point, closestOnSegment(point, face)) > roundoff || offset(at, face, face.normal) < -roundoff) continue;
    const tangent = tangentOf(face);
    const [low, high] = runOf(face, nearby, roundoff);
    const beside = offset(at, face, tangent);
    const end = clamp(beside, low, high);
    const source = { x: face.a.x + tangent.x * end, z: face.a.z + tangent.z * end };
    const length = end === beside ? offset(at, face, face.normal) : distance(source, at);
    if (length <= 0 || (best !== undefined && length >= best.length)) continue;
    best = { normal: end === beside ? face.normal : outFrom(source, at)[0]!, length };
  }
  return best?.normal;
}

/**
 * Where the run the face lies in starts and ends along the face's line, measured from the face's
 * start. The run is the face and the nearby faces on its line, out the same way, that chain to it
 * with gaps of at most `EDGE_TOLERANCE`.
 */
function runOf(face: Face, nearby: readonly Face[], roundoff: number): [number, number] {
  const tangent = tangentOf(face);
  const stretch = (other: Face): [number, number] => {
    const a = offset(other.a, face, tangent);
    const b = offset(other.b, face, tangent);
    return [Math.min(a, b), Math.max(a, b)];
  };
  const own = stretch(face);
  const stretches = [own, ...nearby.filter((other) => inLine(face, other, roundoff)).map(stretch)].sort((one, other) => one[0] - other[0]);
  let [low, high] = stretches[0]!;
  for (const [from, to] of stretches) {
    if (from > high + EDGE_TOLERANCE) {
      if (high >= own[0]) break;
      low = from;
    }
    high = Math.max(high, to);
  }
  return [low, high];
}

/** Whether the other face lies on the face's line, out the same way. */
function inLine(face: Face, other: Face, roundoff: number): boolean {
  return dot(face.normal, other.normal) > 0 && [other.a, other.b].every((end) => Math.abs(offset(end, face, face.normal)) <= roundoff);
}

/** How far the point lies from the face's start in the direction. */
function offset(point: Point, face: Face, direction: Point): number {
  return dot({ x: point.x - face.a.x, z: point.z - face.a.z }, direction);
}

function tangentOf(face: Face): Point {
  return { x: face.normal.z, z: -face.normal.x };
}

/** The unit vector out to `at` from the source, none where the two coincide. */
function outFrom(source: Point, at: Point): Point[] {
  const length = distance(source, at);
  return length === 0 ? [] : [{ x: (at.x - source.x) / length, z: (at.z - source.z) / length }];
}

function dot(a: Point, b: Point): number {
  return a.x * b.x + a.z * b.z;
}
