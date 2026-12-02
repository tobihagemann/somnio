import type { Pose, SeatRef, SectorView } from '@somnio/protocol';
import { MOVE_SUBSTEP, buildSpaceCollision, canStand, isStripClear } from './collision.ts';
import type { SpaceCollision } from './collision.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { EDGE_TOLERANCE, distance, modelToWorld, rectContains } from './geometry.ts';
import type { Point, Size } from './geometry.ts';
import { angularDistance, cardinalStep, heading, headingFromVector, headingRadians } from './heading.ts';
import type { Heading } from './heading.ts';
import { objectModel, placementElevation } from './modelRegistry.ts';
import type { ModelRegistry, SeatAnchor, SeatSide } from './modelRegistry.ts';
import { sectorPointInSpace, sectorRect } from './sector.ts';

/** How near an entry of a place a dreamer must stand to sit on it. */
export const SEAT_TOLERANCE = 0.05;

/** The room an entry keeps between a body standing on it and the seat's footprint. */
const ENTRY_MARGIN = 0.05;

/** The longest step a side's entry moves back along the side, from level with its place toward the footprint's back, to find a clear point. */
const SIDE_STEP = 0.05;

/**
 * Where a sitter's legs lie, which a turn of their body needs clear of the static world: within
 * `halfWidth` of a line ahead of their hips, out to `reach` from them. It is a little more than the
 * seated and the floor sit's legs reach, so a turn never sets the feet against a wall.
 */
const LEGS = { reach: 0.6, halfWidth: 0.15 } as const;

/** The quarter turns a floor sit may take from the way it sat down, each where its legs have room (`floorSitTurns`). */
const FLOOR_SIT_TURNS = [1, 2, 3] as const;

/** A point round a seat where a dreamer stands to sit on one of its places, and may stand up onto from it. */
export interface SeatEntry {
  point: Point;
  /** The seat's other places between this entry and the place, every one of which must be free for a dreamer to come to the place from here. */
  passes: number[];
}

/** An entry of a place in model space: the sides of the footprint it lies beyond, and the points it may stand at, the first clear one taken. */
interface EntryCandidate {
  sides: readonly SeatSide[];
  points: Point[];
  passes: number[];
}

/** One place to sit, in the coordinates of its sector's space. */
export interface PlacedSeat {
  ref: SeatRef;
  /** The point a sitter's hips come over, where a seated dreamer stands. */
  point: Point;
  /** The way a sitter looks. */
  facing: Heading;
  /** The sitting surface's height in the space, the placement's elevation included. */
  height: number;
  /** The entries of the place: those with no other place between first, each clear of the sector's own static world. */
  entries: SeatEntry[];
  /** The quarter turns from `facing` the sitter's body may take, those of the model's place whose legs have room in the sector's own static world. */
  turns: number[];
}

/** Whether two references name the same place, or both none. */
export function sameSeat(one: SeatRef | undefined, other: SeatRef | undefined): boolean {
  if (one === undefined || other === undefined) return one === other;
  return one.sector === other.sector && one.placementId === other.placementId && one.place === other.place;
}

/** The pose a body holds and the seat it sits on, of a posture or of a dreamer's own state. */
interface Bodily {
  pose?: Pose | undefined;
  seat?: SeatRef | undefined;
}

/** Whether a posture changes the pose or the seat of the one before it, which starts the body afresh. */
export function reposed(previous: Bodily | undefined, next: Bodily | undefined): boolean {
  return previous?.pose !== next?.pose || !sameSeat(previous?.seat, next?.seat);
}

/** The place of `seats` the reference names, or `undefined` for none. */
export function seatOf(seats: readonly PlacedSeat[], ref: SeatRef | undefined): PlacedSeat | undefined {
  return ref === undefined ? undefined : seats.find((placed) => sameSeat(placed.ref, ref));
}

/** Whether two references name places of the same seat. */
export function samePlacement(one: Pick<SeatRef, 'sector' | 'placementId'>, other: Pick<SeatRef, 'sector' | 'placementId'>): boolean {
  return one.sector === other.sector && one.placementId === other.placementId;
}

/**
 * Every place of the sector's seat placements whose point lies in the sector and that has an entry
 * clear, in placement order and each placement's places in order. Entries and turns are judged
 * against the sector's own static world (its colliders, blockers, ledges, and edges) as though the
 * sector were a space alone. So the server, which holds the whole space, and a client, which holds
 * some of its neighbours, find the same ones. An entry counts where a body is clear, and a turn where
 * the sitter's legs have room past the seat's own footprint.
 */
export function placedSeats(sector: SectorView, registry: ModelRegistry): PlacedSeat[] {
  const seated = sector.placements.flatMap((placement) => {
    const model = objectModel(registry, placement.modelId);
    return model?.seats === undefined ? [] : [{ placement, model, seats: model.seats }];
  });
  if (seated.length === 0) return [];
  const collision = buildSpaceCollision({ id: sector.name, sectors: [sector] }, registry);
  const rect = sectorRect(sector);
  return seated.flatMap(({ placement, model, seats }) => {
    const transform = { ...sectorPointInSpace(sector, placement), yaw: placement.yaw };
    const elevation = placementElevation(placement, model);
    return seats.flatMap((seat, place) => {
      const point = modelToWorld(transform, seat);
      if (!rectContains(rect, point, EDGE_TOLERANCE)) return [];
      const entries = entriesInModel(seats, place, model.footprint).flatMap(({ points, passes }) => {
        const at = points.map((candidate) => modelToWorld(transform, candidate)).find((candidate) => canStand(collision, candidate, []));
        return at === undefined ? [] : [{ point: at, passes }];
      });
      if (entries.length === 0) return [];
      const facing = heading(seat.facing + placement.yaw);
      const turns = seat.turns.filter((quarters) => legRoom(collision, point, turnedFacing(facing, quarters), edgeAhead(seat, quarters, model.footprint)));
      return [{ ref: { sector: sector.name, placementId: placement.id, place }, point, facing, height: seat.y + elevation, entries, turns }];
    });
  });
}

/**
 * In model space, the entries of one place: a ring round the footprint, each point past its edge
 * by `playerRadius` and a margin, and each corner's that far from the corner. A place of a one-place
 * seat has up to eight: at the sitter's left and their right, level with the place along its facing,
 * then behind it and the two back corners, then in front of it and the two front corners. A place of
 * a seat of more has those round its own part of the seat: its own end, the corner behind that end,
 * behind the place, in front of it, and the corner in front of that end, then the far end, which
 * passes the places between.
 *
 * An entry is kept only where every side of the footprint it lies beyond is open, so a sitter slides
 * onto the place over open sides alone.
 *
 * Each comes with the points it may stand at, the first clear one taken: a side's from level with
 * the place back along that side, in steps of at most `SIDE_STEP`, to level with the footprint's
 * back, so a side a table blocks at the place may still be come to further back. Every other entry
 * has one point.
 */
function entriesInModel(seats: readonly SeatAnchor[], place: number, footprint: Size): EntryCandidate[] {
  const ahead = cardinalStep(seats[0]!.facing);
  const left = { x: ahead.z, z: -ahead.x };
  const halfAcross = (Math.abs(left.x) * footprint.width + Math.abs(left.z) * footprint.depth) / 2;
  const halfAhead = (Math.abs(ahead.x) * footprint.width + Math.abs(ahead.z) * footprint.depth) / 2;
  const clearance = SOMNIO_CONSTANTS.playerRadius + ENTRY_MARGIN;
  const corner = clearance / Math.SQRT2;
  const across = (seat: SeatAnchor): number => seat.x * left.x + seat.z * left.z;
  const seat = seats[place]!;
  const depth = seat.x * ahead.x + seat.z * ahead.z;
  const steps = Math.ceil((depth + halfAhead) / SIDE_STEP);
  const depths = Array.from({ length: steps + 1 }, (_, step) => depth - (step * (depth + halfAhead)) / Math.max(steps, 1));
  const at = (side: number, along: number): Point => ({ x: ahead.x * along + left.x * side, z: ahead.z * along + left.z * side });
  const sideOf = (side: number): SeatSide => (side > 0 ? 'left' : 'right');
  const entry = (sides: readonly SeatSide[], points: Point[], passes: number[] = []): EntryCandidate => ({ sides, points, passes });
  const beside = (side: number, passes?: number[]): EntryCandidate =>
    entry(
      [sideOf(side)],
      depths.map((along) => at(side * (halfAcross + clearance), along)),
      passes,
    );
  const behind = entry(['back'], [at(across(seat), -(halfAhead + clearance))]);
  const inFront = entry(['front'], [at(across(seat), halfAhead + clearance)]);
  const backCorner = (side: number): EntryCandidate => entry(['back', sideOf(side)], [at(side * (halfAcross + corner), -(halfAhead + corner))]);
  const frontCorner = (side: number): EntryCandidate => entry(['front', sideOf(side)], [at(side * (halfAcross + corner), halfAhead + corner)]);
  const open = (ring: EntryCandidate[]): EntryCandidate[] => ring.filter(({ sides }) => sides.every((side) => seat.open.includes(side)));
  if (seats.length === 1) return open([beside(1), beside(-1), behind, backCorner(1), backCorner(-1), inFront, frontCorner(1), frontCorner(-1)]);
  const middle = seats.reduce((sum, other) => sum + across(other), 0) / seats.length;
  const own = Math.sign(across(seat) - middle);
  const between = seats.flatMap((other, index) => (index !== place && (across(other) - across(seat)) * -own > 0 ? [index] : []));
  return open([beside(own), backCorner(own), behind, inFront, frontCorner(own), beside(-own, between)]);
}

/** The entry of the place a dreamer standing at the point sits down from: the one within `SEAT_TOLERANCE` of it. */
export function entryAt(seat: PlacedSeat, at: Point): SeatEntry | undefined {
  return seat.entries.find((entry) => distance(entry.point, at) <= SEAT_TOLERANCE);
}

/** Whether a dreamer comes to the place from the entry: every other place of the seat it passes is free, as `held` says of each. */
export function reachedFrom(entry: SeatEntry, held: (place: number) => boolean): boolean {
  return entry.passes.every((place) => !held(place));
}

/**
 * The entry a dreamer seated on the place, their body turned `turn` quarters, stands up onto, having
 * sat down on its seat from the entry `satFrom`. A turned body stands up ahead of itself, onto the
 * entry that lies most nearly the way it faces, less than a quarter turn off it, with no other place
 * between (`entryAhead`). An unturned one, or a turned one with none ahead, stands up onto the
 * place's entry at the side or end it came from, while no other place lies between them. Else it
 * stands up onto the first of the place's entries with no other place between, its own end where
 * that is clear, and only where there is none, back the way it came. It reads no other body, and on
 * a seat of two places it follows the place a dreamer slid to.
 */
export function seatExit(seat: PlacedSeat, satFrom: Point, turn: number): SeatEntry {
  const ahead = turn === 0 ? undefined : entryAhead(seat, turnedFacing(seat.facing, turn));
  if (ahead !== undefined) return ahead;
  const came = entryNearest(seat, satFrom);
  if (came.passes.length === 0) return came;
  return seat.entries.find((entry) => entry.passes.length === 0) ?? came;
}

/**
 * The entry of the place nearest the point, the first of any as near: for a dreamer who sat down
 * from `satFrom`, the entry they count as having come from on the place they sit on now, which on a
 * seat of two places follows the place they slid to.
 */
export function entryNearest(seat: PlacedSeat, satFrom: Point): SeatEntry {
  return seat.entries.reduce((nearest, entry) => (distance(entry.point, satFrom) < distance(nearest.point, satFrom) ? entry : nearest));
}

/** The entry of the place with no other place between that lies most nearly `facing` from the place, less than a quarter turn off it, the first of any as near. */
function entryAhead(seat: PlacedSeat, facing: Heading): SeatEntry | undefined {
  let ahead: { entry: SeatEntry; off: number } | undefined;
  for (const entry of seat.entries) {
    if (entry.passes.length > 0) continue;
    const off = Math.abs(angularDistance(facing, headingFromVector(entry.point.x - seat.point.x, entry.point.z - seat.point.z)));
    if (off < (ahead?.off ?? 90)) ahead = { entry, off };
  }
  return ahead?.entry;
}

/** Whether a sitter's body turns on the spot in the pose, with their head following what they look at: sitting on a seat or on the floor. */
export function looksAround(pose: Pose | undefined): boolean {
  return pose === 'seated' || pose === 'sitting';
}

/** The way a sitter's body faces `quarters` quarter turns from `facing`, toward their left. */
export function turnedFacing(facing: Heading, quarters: number): Heading {
  return heading(facing + quarters * 90);
}

/** The quarter turns a floor sit at `at`, sat down facing `facing`, may take: those whose legs have room in the static world. */
export function floorSitTurns(collision: SpaceCollision, at: Point, facing: Heading): number[] {
  return FLOOR_SIT_TURNS.filter((quarters) => legRoom(collision, at, turnedFacing(facing, quarters), 0));
}

/**
 * Whether the strip `LEGS` describes, ahead of hips at `hips` facing `facing`, is clear of the static
 * world (`isStripClear`) from `from` on: where the seat's own footprint ends that way, 0 on the
 * floor. Its first circle is centred at least its radius past `from`, so the seat's own collider
 * never blocks it.
 */
function legRoom(collision: SpaceCollision, hips: Point, facing: Heading, from: number): boolean {
  const radians = headingRadians(facing);
  const first = from + Math.hypot(LEGS.halfWidth, MOVE_SUBSTEP / 2);
  return isStripClear(collision, hips, { x: Math.sin(radians), z: Math.cos(radians) }, first, Math.max(first, LEGS.reach - LEGS.halfWidth), LEGS.halfWidth);
}

/** How far ahead of the place, `quarters` quarter turns from its facing, the seat's footprint ends: where its sitter's legs leave it. */
function edgeAhead(seat: SeatAnchor, quarters: number, footprint: Size): number {
  const toward = cardinalStep(seat.facing + quarters * 90);
  return toward.x !== 0 ? footprint.width / 2 - seat.x * toward.x : footprint.depth / 2 - seat.z * toward.z;
}
