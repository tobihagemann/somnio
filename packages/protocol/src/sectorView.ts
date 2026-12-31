import { SOMNIO_PROTOCOL_CONSTANTS } from './constants.ts';
import { WireDecodingError } from './errors.ts';
import {
  PROTOCOL_BYTE_CAPS,
  isAbsent,
  mapArray,
  mapRecords,
  requireArray,
  requireBool,
  requireBoundedString,
  requireFloat,
  requireId,
  requireInt32,
  requireMeters,
  requireNested,
  requirePositiveMeters,
  requireString,
  requireStringEnum,
  requireUnitInterval,
  requireWithinByteCap,
} from './validate.ts';

/**
 * Everything a client needs from a sector, declared once: the wire carries this shape and the
 * sector file is this shape plus the server-side content. Lengths are meters, `x` runs east and
 * `z` south, and angles are degrees counter-clockwise seen from above. Property names are the
 * JSON keys verbatim, so renaming a property changes both the wire and the file.
 */

export const SECTOR_KINDS = ['outdoor', 'interior'] as const;
export type SectorKind = (typeof SECTOR_KINDS)[number];

export const GROUND_SHAPE_KINDS = ['stroke', 'polygon'] as const;
export type GroundShapeKind = (typeof GROUND_SHAPE_KINDS)[number];

export interface GroundPoint {
  x: number;
  z: number;
}

/**
 * A round-capped polyline `radius` wide on each side, a single point making a dab, or a polygon
 * filled even-odd. Points are sector-relative, like every other record's.
 */
export type GroundShape = { kind: 'stroke'; radius: number; points: GroundPoint[] } | { kind: 'polygon'; points: GroundPoint[] };

/** Paint on the ground: one material laid over the background, its edge feathered. */
export interface GroundMark {
  id: string;
  materialId: string;
  /** 0 to 1. */
  opacity: number;
  shape: GroundShape;
}

/** What a sector's ground is painted with: a background material and the marks over it, in paint order. */
export interface Ground {
  backgroundMaterialId: string;
  marks: GroundMark[];
}

export interface Placement {
  id: string;
  modelId: string;
  x: number;
  z: number;
  yaw: number;
  /** Lifts the model visually; collision stays on the ground. */
  elevation: number;
}

export interface Blocker {
  id: string;
  /** The north-west corner as the rect lies before its yaw turns it round its center. */
  x: number;
  z: number;
  width: number;
  depth: number;
  yaw: number;
  /** Water too deep to wade: it stops a body as any blocker does, but not one that swims. */
  deepWater?: true;
}

export interface Door {
  id: string;
  /** The placement whose model carries the door anchor. */
  placement: string;
  anchor: string;
  target: { sector: string; door: string };
  /** Open only while the sun is down. Left out when the door is open at every hour. */
  nightOnly?: true;
}

/** What a carrier, an NPC or a fixture, offers beyond an NPC's dialog. */
export const SERVICES = ['fighterMaster', 'healerMaster', 'mysticMaster', 'shopkeeper', 'bountyBoard', 'smith', 'market', 'chest'] as const;
export type Service = (typeof SERVICES)[number];

/** A service carried by a placement of the sector, as the bounty board is carried by its notice board. */
export interface Fixture {
  id: string;
  /** The placement whose model carries the service. */
  placement: string;
  service: Service;
}

/** What a dreamer does to a thing of the land, which decides the gesture they do it with and how long it takes. */
export const THING_VERBS = ['light', 'douse', 'open', 'dig', 'ring', 'pick', 'brush', 'turn', 'cut', 'set', 'search'] as const;
export type ThingVerb = (typeof THING_VERBS)[number];

/**
 * A placement that stands otherwise for a dreamer who did something for a quest. A quest's objective
 * asks for the `group` the thing is one of, and no sector names a quest. Outside such a quest it is
 * scenery like any other placement.
 */
export interface Thing {
  id: string;
  placement: string;
  group: string;
  /** What a dreamer does to it. Left out for a thing that only shows an objective met, as a gate that falls shut. */
  verb?: ThingVerb;
  /** The model drawn in its placement's stead once done, for that dreamer alone. Left out for one that looks as before, as a bell rung. */
  doneModelId?: string;
  /** What else stands otherwise once it is done, as the ditch behind a sluice that runs with water. Left out for none, and only a thing handled has any. */
  also?: ThingAlso[];
}

/** A further placement a thing changes, for the dreamer who handled it. */
export interface ThingAlso {
  placement: string;
  doneModelId: string;
  /** When its change sets out, in seconds from the beginning of the handling. */
  after: number;
}

/**
 * A placement that says something to whoever rests a mouse on it or taps it, and that nobody does
 * anything to: a wreck, a gravestone, a signpost. One that is a thing as well says it only to a dreamer
 * who has done it.
 */
export interface Sight {
  id: string;
  placement: string;
  /** What it is, or whose, in English. */
  title: string;
  /** What it says, in English. Left out for a signpost, whose arms say it. */
  line?: string;
  /** A signpost's arms, one for each way that leaves it. */
  arms?: SightArm[];
}

/** One arm of a signpost: the placement it is drawn by, and the land it names, by its sector. */
export interface SightArm {
  placement: string;
  land: string;
}

export interface SectorView {
  name: string;
  kind: SectorKind;
  /** Where the sector sits in the outdoor space. Outdoor only: an interior is its own space. */
  origin?: { x: number; z: number };
  /** Percent, 0-100. Interior only, and only under a roof: under the sky, light comes from the world clock. */
  brightness?: number;
  /** An interior that stands open to the sky, in place of `brightness`. */
  sky?: true;
  size: { width: number; depth: number };
  ground: Ground;
  placements: Placement[];
  blockers: Blocker[];
  doors: Door[];
  fixtures: Fixture[];
  things: Thing[];
  sights: Sight[];
}

function decodeOrigin(container: Record<string, unknown>, path: string): NonNullable<SectorView['origin']> {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

function decodeBrightness(container: Record<string, unknown>, path: string): number {
  const brightness = requireInt32(container, 'brightness', path);
  if (brightness < 0 || brightness > 100) {
    throw new WireDecodingError(`${path}.brightness`, `expected a percentage from 0 to 100, got ${brightness}`);
  }
  return brightness;
}

/** What lights an interior: the sky, or a `brightness` of its own, never both. */
function decodeInteriorLight(container: Record<string, unknown>, path: string): Pick<SectorView, 'brightness' | 'sky'> {
  if (isAbsent(container, 'sky') || !requireBool(container, 'sky', path)) return { brightness: decodeBrightness(container, path) };
  if (!isAbsent(container, 'brightness')) throw new WireDecodingError(`${path}.brightness`, 'not allowed on an interior under the sky');
  return { sky: true };
}

function decodeSize(container: Record<string, unknown>, path: string): SectorView['size'] {
  return {
    width: requireSectorExtent(container, 'width', path),
    depth: requireSectorExtent(container, 'depth', path),
  };
}

function requireSectorExtent(container: Record<string, unknown>, key: string, path: string): number {
  const value = requirePositiveMeters(container, key, path);
  if (value > SOMNIO_PROTOCOL_CONSTANTS.maxSectorExtentMeters) {
    throw new WireDecodingError(`${path}.${key}`, `exceeds ${SOMNIO_PROTOCOL_CONSTANTS.maxSectorExtentMeters} meters (got ${value})`);
  }
  return value;
}

/** How far past the sector's rect a mark's paint may reach. Far inside the border blend, so a mark paints only the sector and those touching it. */
const MARK_INFLUENCE_MARGIN_METERS = 1.5;
/** Rounding slack on the point bound, so a point a producer clamped onto it, or a radius capped at `maxMarkRadius`, is never refused. */
const POINT_BOUND_SLACK = 1e-9;

/** How far past its shape's edge a mark can paint: half the feather, plus the most the edge noise moves it. */
export function markReach(): number {
  return SOMNIO_PROTOCOL_CONSTANTS.markFeatherMeters / 2 + SOMNIO_PROTOCOL_CONSTANTS.markEdgeNoiseMeters;
}

/** The sector-relative rect a mark's shape covers: its points' bounds grown by its radius. */
export function markShapeBounds(shape: GroundShape): { x: number; z: number; width: number; depth: number } {
  const xs = shape.points.map((point) => point.x);
  const zs = shape.points.map((point) => point.z);
  const grown = shape.kind === 'stroke' ? shape.radius : 0;
  const x = Math.min(...xs) - grown;
  const z = Math.min(...zs) - grown;
  return { x, z, width: Math.max(...xs) + grown - x, depth: Math.max(...zs) + grown - z };
}

/** The sector-relative rect a mark can paint within: its shape's bounds grown by its reach. */
export function markInfluence(shape: GroundShape): { x: number; z: number; width: number; depth: number } {
  const bounds = markShapeBounds(shape);
  const reach = markReach();
  return { x: bounds.x - reach, z: bounds.z - reach, width: bounds.width + 2 * reach, depth: bounds.depth + 2 * reach };
}

/** The widest stroke a sector of this size takes: the protocol's cap, or less where a wider one would have nowhere its points may lie. */
export function maxMarkRadius(size: SectorView['size']): number {
  return Math.min(SOMNIO_PROTOCOL_CONSTANTS.maxMarkStrokeRadiusMeters, Math.min(size.width, size.depth) / 2 + MARK_INFLUENCE_MARGIN_METERS - markReach());
}

/**
 * The sector-relative rect a shape's points must lie in for its influence to stay within the
 * sector's rect grown by the influence margin: that rect shrunk by the mark's reach, and for a
 * stroke by its radius too. `undefined` for a stroke too wide for the sector to hold anywhere.
 */
export function markPointBounds(
  size: SectorView['size'],
  shape: { kind: GroundShapeKind; radius?: number },
): { x: number; z: number; width: number; depth: number } | undefined {
  const inset = (shape.kind === 'stroke' ? (shape.radius ?? 0) : 0) + markReach() - MARK_INFLUENCE_MARGIN_METERS;
  const width = size.width - 2 * inset;
  const depth = size.depth - 2 * inset;
  if (width < -POINT_BOUND_SLACK || depth < -POINT_BOUND_SLACK) return undefined;
  return { x: inset, z: inset, width: Math.max(width, 0), depth: Math.max(depth, 0) };
}

function decodeGroundPoint(container: Record<string, unknown>, path: string): GroundPoint {
  return { x: requireMeters(container, 'x', path), z: requireMeters(container, 'z', path) };
}

function decodeGroundShape(container: Record<string, unknown>, path: string, size: SectorView['size']): GroundShape {
  const kind = requireStringEnum(container, 'kind', path, GROUND_SHAPE_KINDS);
  const points = mapArray(container, 'points', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundPoints, decodeGroundPoint);
  const fewest = kind === 'stroke' ? 1 : 3;
  if (points.length < fewest) throw new WireDecodingError(`${path}.points`, `a ${kind} needs at least ${fewest} points, got ${points.length}`);
  let shape: GroundShape;
  if (kind === 'stroke') {
    const radius = requireMeters(container, 'radius', path);
    if (radius < 0 || radius > SOMNIO_PROTOCOL_CONSTANTS.maxMarkStrokeRadiusMeters) {
      throw new WireDecodingError(`${path}.radius`, `expected 0 to ${SOMNIO_PROTOCOL_CONSTANTS.maxMarkStrokeRadiusMeters} meters, got ${radius}`);
    }
    shape = { kind, radius, points };
  } else {
    shape = { kind, points };
  }
  const bounds = markPointBounds(size, shape);
  const outside = points.findIndex(
    (point) =>
      bounds === undefined ||
      point.x < bounds.x - POINT_BOUND_SLACK ||
      point.x > bounds.x + bounds.width + POINT_BOUND_SLACK ||
      point.z < bounds.z - POINT_BOUND_SLACK ||
      point.z > bounds.z + bounds.depth + POINT_BOUND_SLACK,
  );
  if (outside !== -1) {
    throw new WireDecodingError(`${path}.points[${outside}]`, `paints more than ${MARK_INFLUENCE_MARGIN_METERS} meters past the sector`);
  }
  return shape;
}

function decodeGroundMark(container: Record<string, unknown>, path: string, size: SectorView['size']): GroundMark {
  return {
    id: requireId(container, 'id', path),
    materialId: requireString(container, 'materialId', path),
    opacity: isAbsent(container, 'opacity') ? 1 : requireUnitInterval(container, 'opacity', path),
    shape: decodeGroundShape(requireNested(container, 'shape', path), `${path}.shape`, size),
  };
}

/**
 * The marks are counted, and so are their points all together, before any mark is decoded: the
 * point cap is on the whole ground, so a decoder that met it mark by mark would already have walked
 * every point.
 */
function decodeGround(container: Record<string, unknown>, path: string, size: SectorView['size']): Ground {
  const marks = isAbsent(container, 'marks') ? [] : requireArray(container, 'marks', path);
  if (marks.length > SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundMarks) {
    throw new WireDecodingError(`${path}.marks`, `exceeds ${SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundMarks} records (got ${marks.length})`);
  }
  let pointCount = 0;
  for (const mark of marks) {
    const points = (mark as { shape?: { points?: unknown } } | null)?.shape?.points;
    if (Array.isArray(points)) pointCount += points.length;
  }
  if (pointCount > SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundPoints) {
    throw new WireDecodingError(`${path}.marks`, `exceeds ${SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundPoints} points in total (got ${pointCount})`);
  }
  return {
    backgroundMaterialId: requireString(container, 'backgroundMaterialId', path),
    marks: mapRecords(container, 'marks', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundMarks, (element, elementPath) =>
      decodeGroundMark(element, elementPath, size),
    ),
  };
}

function decodePlacement(container: Record<string, unknown>, path: string): Placement {
  return {
    id: requireId(container, 'id', path),
    modelId: requireString(container, 'modelId', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    yaw: isAbsent(container, 'yaw') ? 0 : requireFloat(container, 'yaw', path),
    elevation: isAbsent(container, 'elevation') ? 0 : requireMeters(container, 'elevation', path),
  };
}

/** The placements a container lists, as many as a sector may hold at most. */
export function decodePlacements(container: Record<string, unknown>, path: string): Placement[] {
  return mapRecords(container, 'placements', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorPlacements, decodePlacement);
}

function decodeBlocker(container: Record<string, unknown>, path: string): Blocker {
  return {
    id: requireId(container, 'id', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    width: requirePositiveMeters(container, 'width', path),
    depth: requirePositiveMeters(container, 'depth', path),
    yaw: isAbsent(container, 'yaw') ? 0 : requireFloat(container, 'yaw', path),
    ...(isAbsent(container, 'deepWater') || !requireBool(container, 'deepWater', path) ? {} : { deepWater: true }),
  };
}

function decodeDoor(container: Record<string, unknown>, path: string): Door {
  const target = requireNested(container, 'target', path);
  return {
    id: requireId(container, 'id', path),
    placement: requireId(container, 'placement', path),
    anchor: requireString(container, 'anchor', path),
    target: {
      // May be empty: a door that names no counterpart yet is inert, not malformed.
      sector: requireWithinByteCap(requireString(target, 'sector', `${path}.target`), PROTOCOL_BYTE_CAPS.sectorName, `${path}.target.sector`),
      door: requireId(target, 'door', `${path}.target`),
    },
    ...(!isAbsent(container, 'nightOnly') && requireBool(container, 'nightOnly', path) ? { nightOnly: true } : {}),
  };
}

function decodeFixture(container: Record<string, unknown>, path: string): Fixture {
  return {
    id: requireId(container, 'id', path),
    placement: requireId(container, 'placement', path),
    service: requireStringEnum(container, 'service', path, SERVICES),
  };
}

function decodeThing(container: Record<string, unknown>, path: string): Thing {
  const thing: Thing = {
    id: requireId(container, 'id', path),
    placement: requireId(container, 'placement', path),
    group: requireId(container, 'group', path),
    ...(isAbsent(container, 'verb') ? {} : { verb: requireStringEnum(container, 'verb', path, THING_VERBS) }),
    ...(isAbsent(container, 'doneModelId') ? {} : { doneModelId: requireString(container, 'doneModelId', path) }),
    ...(isAbsent(container, 'also') ? {} : { also: mapArray(container, 'also', path, SOMNIO_PROTOCOL_CONSTANTS.maxThingAlso, decodeThingAlso) }),
  };
  if (thing.verb === undefined && thing.doneModelId === undefined) throw new WireDecodingError(path, 'expected a verb, a doneModelId, or both');
  if (thing.also !== undefined && (thing.verb === undefined || thing.doneModelId === undefined)) {
    throw new WireDecodingError(`${path}.also`, 'expected a verb and a doneModelId beside it');
  }
  return thing;
}

function decodeSight(container: Record<string, unknown>, path: string): Sight {
  const sight: Sight = {
    id: requireId(container, 'id', path),
    placement: requireId(container, 'placement', path),
    title: requireBoundedString(container, 'title', path, PROTOCOL_BYTE_CAPS.say),
    ...(isAbsent(container, 'line') ? {} : { line: requireBoundedString(container, 'line', path, PROTOCOL_BYTE_CAPS.say) }),
    ...(isAbsent(container, 'arms') ? {} : { arms: mapArray(container, 'arms', path, SOMNIO_PROTOCOL_CONSTANTS.maxSightArms, decodeSightArm) }),
  };
  if (sight.line === undefined && (sight.arms ?? []).length === 0) throw new WireDecodingError(path, 'expected a line, arms, or both');
  return sight;
}

function decodeSightArm(container: Record<string, unknown>, path: string): SightArm {
  return { placement: requireId(container, 'placement', path), land: requireBoundedString(container, 'land', path, PROTOCOL_BYTE_CAPS.sectorName) };
}

function decodeThingAlso(container: Record<string, unknown>, path: string): ThingAlso {
  const after = requireFloat(container, 'after', path);
  if (after < 0) throw new WireDecodingError(`${path}.after`, `expected no less than 0 seconds, got ${after}`);
  return { placement: requireId(container, 'placement', path), doneModelId: requireString(container, 'doneModelId', path), after };
}

/** Throws on the first further change of a thing to a placement the sector does not have, or that a thing changes already: one placement stands one way. */
function requireOneChangeEach(things: readonly Thing[], placementIds: ReadonlySet<string>, path: string): void {
  const changed = new Set(things.map((thing) => thing.placement));
  things.forEach(({ also = [] }, index) => {
    requirePlacementsIn(also, placementIds, 'also', `${path}.things[${index}]`);
    also.forEach(({ placement }, at) => {
      if (changed.has(placement)) throw new WireDecodingError(`${path}.things[${index}].also[${at}].placement`, `a thing changes "${placement}" already`);
      changed.add(placement);
    });
  });
}

/** Throws on the first record attached to a placement the sector does not have. */
function requirePlacementsIn(records: readonly { placement: string }[], placementIds: ReadonlySet<string>, key: string, path: string): void {
  records.forEach((record, index) => {
    if (!placementIds.has(record.placement)) {
      throw new WireDecodingError(`${path}.${key}[${index}].placement`, `no placement "${record.placement}" in this sector`);
    }
  });
}

/**
 * Decodes a sector from the wire or, with `name` injected, from a sector file. `yaw` and
 * `elevation` default to 0, a mark's `opacity` to 1, and the record arrays and the ground's marks
 * to empty, so the decoded value always carries them whichever form it was read from. A door's
 * `nightOnly` and an interior's `sky` are carried only when true.
 */
export function decodeSectorView(container: Record<string, unknown>, path: string): SectorView {
  const kind = requireStringEnum(container, 'kind', path, SECTOR_KINDS);
  for (const forbidden of kind === 'outdoor' ? ['brightness', 'sky'] : ['origin']) {
    if (!isAbsent(container, forbidden)) throw new WireDecodingError(`${path}.${forbidden}`, `not allowed on an ${kind} sector`);
  }
  const size = decodeSize(requireNested(container, 'size', path), `${path}.size`);
  const placements = decodePlacements(container, path);
  const placementIds = new Set(placements.map((placement) => placement.id));
  const doors = mapRecords(container, 'doors', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorDoors, decodeDoor);
  requirePlacementsIn(doors, placementIds, 'doors', path);
  const fixtures = mapRecords(container, 'fixtures', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorFixtures, decodeFixture);
  requirePlacementsIn(fixtures, placementIds, 'fixtures', path);
  const things = mapRecords(container, 'things', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorThings, decodeThing);
  requirePlacementsIn(things, placementIds, 'things', path);
  requireOneChangeEach(things, placementIds, path);
  const sights = mapRecords(container, 'sights', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorSights, decodeSight);
  requirePlacementsIn(sights, placementIds, 'sights', path);
  sights.forEach(({ arms = [] }, index) => requirePlacementsIn(arms, placementIds, 'arms', `${path}.sights[${index}]`));
  return {
    name: requireBoundedString(container, 'name', path, PROTOCOL_BYTE_CAPS.sectorName),
    kind,
    ...(kind === 'outdoor' ? { origin: decodeOrigin(requireNested(container, 'origin', path), `${path}.origin`) } : decodeInteriorLight(container, path)),
    size,
    ground: decodeGround(requireNested(container, 'ground', path), `${path}.ground`, size),
    placements,
    blockers: mapRecords(container, 'blockers', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorBlockers, decodeBlocker),
    doors,
    fixtures,
    things,
    sights,
  };
}

/**
 * The plain-JSON form with every default left out: `yaw` and `elevation` at 0, a mark's `opacity`
 * at 1, empty record arrays and marks, a door open at every hour, and an unset `origin`,
 * `brightness`, or `sky`. It is the inverse of `decodeSectorView`, so the two together are the one definition
 * of an omitted default. Nothing is validated or dropped here: a `brightness` set on an outdoor
 * sector is emitted, for the decoder to refuse.
 */
export function encodeSectorView(view: SectorView): Record<string, unknown> {
  return {
    name: view.name,
    kind: view.kind,
    ...(view.origin === undefined ? {} : { origin: view.origin }),
    ...(view.brightness === undefined ? {} : { brightness: view.brightness }),
    ...(view.sky === undefined ? {} : { sky: view.sky }),
    size: view.size,
    ground: {
      backgroundMaterialId: view.ground.backgroundMaterialId,
      ...(view.ground.marks.length === 0 ? {} : { marks: view.ground.marks.map(encodeGroundMark) }),
    },
    ...(view.placements.length === 0 ? {} : { placements: view.placements.map(encodePlacement) }),
    ...(view.blockers.length === 0 ? {} : { blockers: view.blockers.map(encodeBlocker) }),
    ...(view.doors.length === 0 ? {} : { doors: view.doors }),
    ...(view.fixtures.length === 0 ? {} : { fixtures: view.fixtures }),
    ...(view.things.length === 0 ? {} : { things: view.things }),
    ...(view.sights.length === 0 ? {} : { sights: view.sights }),
  };
}

function encodePlacement(placement: Placement): Record<string, unknown> {
  return {
    id: placement.id,
    modelId: placement.modelId,
    x: placement.x,
    z: placement.z,
    ...(placement.yaw === 0 ? {} : { yaw: placement.yaw }),
    ...(placement.elevation === 0 ? {} : { elevation: placement.elevation }),
  };
}

function encodeBlocker({ yaw, ...blocker }: Blocker): Record<string, unknown> {
  return { ...blocker, ...(yaw === 0 ? {} : { yaw }) };
}

function encodeGroundMark(mark: GroundMark): Record<string, unknown> {
  return {
    id: mark.id,
    materialId: mark.materialId,
    ...(mark.opacity === 1 ? {} : { opacity: mark.opacity }),
    shape: mark.shape,
  };
}
