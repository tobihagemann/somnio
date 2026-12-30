import {
  COMBAT,
  MOVE_SUBSTEP,
  SOMNIO_CONSTANTS,
  angularDistance,
  bodyInWalk,
  clamp,
  distance,
  doorContains,
  gaitAllowed,
  gaitMetersPerSecond,
  headingFromVector,
  inReach,
  isLegalMove,
  leapEnd,
  pointAhead,
  relativeDirection,
  resolveMove,
  speedMultiplier,
} from '@somnio/core';
import type { Body, EffectId, Heading, Point, ReachTarget, ResolvedDoor } from '@somnio/core';
import type { ConnectionState, OverlayKind } from './connectionController';
import type { Gait, SeatRef, SomnioMessage } from '@somnio/protocol';
import { drivenOff } from './clientWorld';
import type { ClientDoor, ClientEntity, ClientWorld } from './clientWorld';
import type { RemoteInterpolation } from './remoteInterpolation';
import type { WorldRenderSurface } from './renderSurface';

/**
 * One client-predicted gameplay tick.
 *
 * The local player moves by client-side prediction at frame rate, or in 0.1 s ticks while the tab
 * is hidden, and reports to the server on a 10 Hz heartbeat; the server checks each report with
 * `isLegalMove` from `@somnio/core` over the same sectors and registry. The rule that keeps a client
 * whose reports arrive in time from being corrected is that nothing is reported which this side's
 * own `isLegalMove` refuses: every step is taken through `resolveMove`, and the segment from the
 * last report to each new position is tested before the position is committed.
 *
 * Time is injected — `runTick` takes the timestamp rather than reading a clock — so the whole
 * tick is drivable from a test without a frame loop. That is the repo's testable-time
 * convention, and the deterministic tick suite is what it exists for.
 */

/** Upper bound on one tick's elapsed time, so a stall (or the first tick) cannot teleport. */
export const MAX_TICK_ELAPSED_MS = 100;
/** Position-report heartbeat, 10 Hz. */
export const POSITION_HEARTBEAT_INTERVAL_MS = 100;
/**
 * A facing change below this shortest-arc threshold does not by itself trigger an emit — a
 * cursor jittering by fractions of a degree (including across the 0/360 seam) would otherwise
 * report on every heartbeat.
 */
export const FACING_EMIT_THRESHOLD_DEGREES = 1;

/** How a walk follows its path, and gives it up. */
export const PATH_FOLLOWING = {
  /** How near a waypoint counts as there. */
  arrivalMeters: 0.02,
  /** How long a leg may bring the player no nearer its waypoint before the path is searched again. */
  stallMs: 250,
  /** How long a search that found no way waits before trying again. */
  retryMs: 250,
  /** How many times one destination is searched again, for a stall or for no way, before the walk ends. */
  maxReplans: 4,
} as const;

/**
 * When autorun counts as stopped: once every tick has covered less than `share` of its step, for `meters`
 * of steps in a row. Slipping round a body met nearly in its middle starts as slowly and takes about 1.6 m
 * of steps at any pace. A tree met square on one of its flat sides is a wall.
 */
export const AUTORUN_STALL = { share: 0.1, meters: 2 } as const;

/** Within this distance of the point a held pointer steers toward, the player stands still, so a pointer resting on them does not turn them on the spot. */
const STEER_STANDS_WITHIN_METERS = 0.25;
/** How near the player a point is too near to face. */
const FACING_DEADZONE_METERS = 0.05;
/** Less than this nearer a waypoint in a tick is no progress. */
const PROGRESS_METERS = 1e-3;
/** How far ahead along its heading autorun and the stick's walk aim each tick. */
export const HEADING_AIM_METERS = 8;

/** What a walk does once the player stands within its range, at most once. */
export interface Arrival {
  /**
   * The range the walk acts in: so many meters of its destination, or the reach of a target. With a target
   * the walk heads for the nearest spot in its reach, on any side. A target with a `stance` is walked up
   * to before the walk acts, and any other is acted on as it comes in reach.
   */
  within: number | ReachTarget;
  act: () => void;
  /**
   * The place a walk to a seat sits the player on as it arrives. Sitting down starts from a body
   * standing, so such a walk arrives only once nothing holds the player still.
   */
  seat?: SeatRef;
  /** Whether the player may act from where they stand, besides being in range: short of it the walk goes on. */
  ready?: () => boolean;
  /**
   * The body the walk heads into, which its search leaves out of the bodies the path keeps clear of,
   * so the path comes at the body through open ground rather than ending on the near side of its
   * margin. The body still stops the player at contact.
   */
  towardId?: string;
  /** Whether the walk takes a door whose trigger it ends in, as a press on that door means; `false` keeps a walk that only ends there from asking for it. */
  throughDoors?: boolean;
}

/**
 * Where the player is walking. A path is followed waypoint by waypoint to a destination, and
 * searched again round what stops it. One with an arrival acts as it comes in range, there or short
 * of it. A steer heads straight for a point a held pointer moves. A leap heads straight for its end
 * at a speed of its own, and ends where it stops. Autorun heads on along its heading, and ends once
 * it all but stops (`AUTORUN_STALL`).
 */
export type Walk =
  | {
      kind: 'path';
      destination: Point;
      /** What is left to walk through, the next first. */
      waypoints: Point[];
      /** The edges the walk found unwalkable, which every search for it leaves out. */
      excludedEdges: Set<string>;
      /** How many searches the destination has had: the first, then each re-plan. */
      searches: number;
      /** When the next search is due; `undefined` while a path is being followed. */
      searchAtMs: number | undefined;
      /** When the leg under way last brought the player nearer its waypoint. */
      progressAtMs: number;
      arrive: Arrival | undefined;
    }
  | { kind: 'steer'; toward: Point }
  | { kind: 'leap'; end: Point; metersPerSecond: number }
  | { kind: 'autorun'; heading: Heading };

/** The heading from `from` toward `to`, or `undefined` when there is no `to` or it is too near to face. */
function headingToward(from: Point, to: Point | undefined): Heading | undefined {
  if (to === undefined || distance(from, to) <= FACING_DEADZONE_METERS) return undefined;
  return headingFromVector(to.x - from.x, to.z - from.z);
}

/** Whether a player at the point stands within an arrival's range of the walk's destination. */
function inRange(within: Arrival['within'], destination: Point, at: Point): boolean {
  return typeof within === 'object' ? inReach(within, at) : distance(at, destination) <= within;
}

function doorKeyOf(door: ClientDoor): string {
  return `${door.sector}/${door.doorId}`;
}

export interface EntityBlockers {
  /** Block at contact, on the server too (`npcsInWalk`). */
  npcs: Body[];
  /** Other players and monsters as the walk meets them (`bodyInWalk`), which only this client stops at. */
  bodies: Body[];
}

/**
 * What stands in the local player's way, at the positions the client draws.
 *
 * Other players are always solid; monsters are *soft-solid* — a monster the player is clear of
 * blocks the step, but one already overlapping the player is dropped so the player can always
 * walk free. Monsters chase on the server's tick and can lag onto the player, and a block there
 * would hold them in place. A fallen player still blocks; a nightmare driven off lies inert and
 * blocks nothing, and neither does a seated dreamer or NPC, whose seat blocks round them.
 */
export function entityBlockers(entities: Iterable<ClientEntity>, self: ClientEntity): EntityBlockers {
  const blockers: EntityBlockers = { npcs: [], bodies: [] };
  for (const entity of entities) {
    if (entity.id === self.id) continue;
    // A summon blocks no one.
    if (entity.kind === 'summon' || entity.posture?.seat !== undefined) continue;
    const body = { x: entity.position.x, z: entity.position.z, radius: entity.radius };
    if (entity.kind === 'npc') {
      blockers.npcs.push({ ...body, radius: SOMNIO_CONSTANTS.playerSlimRadius });
      continue;
    }
    if (drivenOff(entity) || (entity.kind === 'monster' && distance(self.position, body) < self.radius + body.radius)) continue;
    blockers.bodies.push(bodyInWalk(body));
  }
  return blockers;
}

/** The live gameplay state the tick reads. Supplied by the connection controller. */
export interface PredictorSession {
  /**
   * Typed rather than `string`/`unknown`: the whole input gate is a comparison against this, and
   * a typo or a renamed state would compile clean against a widened type, leaving the gate silently
   * shut and the character unable to move with nothing objecting.
   */
  readonly connectionState: ConnectionState;
  readonly presentedOverlay: OverlayKind | undefined;
  /** Whether the loading cover hides the world while the player's own body is being dressed. */
  readonly loadingCovered: boolean;
  readonly entities: Map<string, ClientEntity>;
  readonly selfId: string | undefined;
  readonly world: ClientWorld | undefined;
}

export interface PredictorOptions {
  session: PredictorSession;
  renderSurface: WorldRenderSurface;
  interpolation: RemoteInterpolation;
  send: (message: SomnioMessage) => void;
  /** The point the player faces, given whether they travel this tick, or `undefined` to face the way they walk. */
  lookAt: (travelling: boolean) => Point | undefined;
  /** The gait the player asks for: the stick's while it walks them, else the leader's while they follow, else a run unless Walk is on. */
  gait: () => Gait;
  /** The effects the player holds, which may hold them below a run. */
  effects: () => readonly EffectId[];
  /** Whether the player lies fallen, and so does not move or report. */
  fallen: () => boolean;
  /** Whether a swing is still slowing the player at `nowMs`. */
  slowed: (nowMs: number) => boolean;
  /** Whether the player is held still, by their own channel, by a pose drawn or standing up, or by a move's draw: the walk under way waits, kept as it is, until it lets go. */
  heldStill: () => boolean;
  /** Whether the player drags a body, which holds them to a walk. */
  dragging: () => boolean;
  /** Whether the player's build holds Sure Step, which frees their Brace from slowing them (`sureStepped`). */
  sureStepped: () => boolean;
}

export class GameplayPredictor {
  private readonly session: PredictorSession;
  private readonly renderSurface: WorldRenderSurface;
  private readonly interpolation: RemoteInterpolation;
  private readonly send: (message: SomnioMessage) => void;
  private readonly lookAt: (travelling: boolean) => Point | undefined;
  private readonly gait: () => Gait;
  private readonly effects: () => readonly EffectId[];
  private readonly fallen: () => boolean;
  private readonly slowed: (nowMs: number) => boolean;
  private readonly heldStill: () => boolean;
  private readonly dragging: () => boolean;
  private readonly sureStepped: () => boolean;

  private lastTickMs: number | undefined;
  private lastReport: { position: Point; facing: Heading; gait: Gait } | undefined;
  private lastHeartbeatMs: number | undefined;
  /** The placement revision of the last seat move the server made of the player that this client applied, which every report names. */
  private placementRevision = 0;
  private walkUnderWay: Walk | undefined;
  /** How many meters of steps autorun has all but stood still for. */
  private stalledMeters = 0;
  private ended: 'short' | undefined;
  /** Set from sending `useDoor` until the server answers it. */
  private awaitingDoor = false;
  /** The door last asked for, held until a step lands outside every trigger, so leaning on it asks once. */
  private touchedDoor: string | undefined;

  constructor(options: PredictorOptions) {
    this.session = options.session;
    this.renderSurface = options.renderSurface;
    this.interpolation = options.interpolation;
    this.send = options.send;
    this.lookAt = options.lookAt;
    this.gait = options.gait;
    this.effects = options.effects;
    this.fallen = options.fallen;
    this.slowed = options.slowed;
    this.heldStill = options.heldStill;
    this.dragging = options.dragging;
    this.sureStepped = options.sureStepped;
  }

  get walk(): Readonly<Walk> | undefined {
    return this.walking;
  }

  private get walking(): Walk | undefined {
    return this.walkUnderWay;
  }

  /**
   * Every change of the walk comes through here, so a leap that gives way, by arriving, stopping,
   * or being replaced or ended, tells the scene where the player stands as it does.
   */
  private set walking(walk: Walk | undefined) {
    const leap = this.walkUnderWay;
    this.walkUnderWay = walk;
    if (leap?.kind !== 'leap' || walk === leap) return;
    const self = this.session.selfId === undefined ? undefined : this.session.entities.get(this.session.selfId);
    if (self !== undefined) this.renderSurface.showOwnLeap({ kind: 'ended', at: self.position });
  }

  /**
   * How the last walk ended while no walk has started since and the player stands where it left them:
   * `short` once a walk with an arrival ended of itself without acting, out of its range or not yet
   * ready, its path run out of searches or walked to its end as near as the player comes. A correction or a placement
   * forgets it, since it was found from where the player no longer stands.
   */
  get walkEnded(): 'short' | undefined {
    return this.ended;
  }

  private begin(walk: Walk): void {
    this.walking = walk;
    this.ended = undefined;
    this.stalledMeters = 0;
  }

  /**
   * Walks to `destination` along a path searched on the next tick, in place of any walk under way.
   * With `arrive`, the walk ends on the first tick the player stands within its range of the
   * destination, short of it or where the path stops, and `act` runs then, after the report that
   * brought them there. A walk that ends out of range, or that something else ends first, never acts.
   */
  walkTo(destination: Point, arrive?: Arrival): void {
    this.begin({
      kind: 'path',
      destination,
      waypoints: [],
      excludedEdges: new Set(),
      searches: 0,
      searchAtMs: Number.NEGATIVE_INFINITY,
      progressAtMs: Number.NEGATIVE_INFINITY,
      arrive,
    });
  }

  /** The walk under way goes on, but does nothing on arriving. */
  dropArrival(): void {
    if (this.walking?.kind === 'path') this.walking.arrive = undefined;
  }

  /**
   * Heads straight for `point` from the next tick, in place of any path. A steer under way only
   * turns toward it. A leap under way runs on and the steer is dropped, so a held pointer, which
   * asks again each tick, steers once the leap ends.
   */
  steerToward(point: Point): void {
    if (this.walking?.kind === 'steer') this.walking.toward = point;
    else if (this.walking?.kind !== 'leap') this.begin({ kind: 'steer', toward: point });
  }

  /**
   * Walks on along `heading` from the next tick, in place of any walk, a leap included, as a walk the
   * player starts replaces one. It ends once it all but stops (`AUTORUN_STALL`).
   */
  autorun(heading: Heading): void {
    this.begin({ kind: 'autorun', heading });
  }

  /**
   * Leaps from the next tick toward the body until in contact with it, at most `meters`, in place
   * of any walk under way.
   */
  leapAt(target: Body, meters: number, metersPerSecond: number): void {
    const self = this.session.selfId === undefined ? undefined : this.session.entities.get(this.session.selfId);
    if (self === undefined) return;
    this.begin({ kind: 'leap', end: leapEnd({ ...self.position, radius: self.radius }, target, meters), metersPerSecond });
  }

  stop(): void {
    this.walking = undefined;
  }

  /**
   * Sends at once the report the heartbeat is holding back, if one is. A request the server judges
   * by where the player stands then follows the move that brought them there. Like every report it
   * is legal, and none goes out while a door is pending.
   */
  flush(): void {
    const selfId = this.session.selfId;
    const entity = selfId === undefined ? undefined : this.session.entities.get(selfId);
    if (entity === undefined || this.awaitingDoor || !this.changedSinceReport(entity)) return;
    this.report(entity.position, entity.facing, entity.gait);
  }

  /**
   * Clears the tick clock and what was last reported. It leaves a pending door alone: a blur must
   * not release a transfer the server is still answering. The placement revision stays, since the
   * player still stands where the server last placed them.
   */
  reset(): void {
    this.lastTickMs = undefined;
    this.lastReport = undefined;
    this.lastHeartbeatMs = undefined;
  }

  /**
   * Ends the wait on a door. `rearm` is for a new space or a teardown; a refused door stays
   * touched, so the player still leaning on it does not ask again every round trip.
   */
  releaseDoor(rearm: boolean): void {
    this.awaitingDoor = false;
    if (rearm) this.touchedDoor = undefined;
  }

  /**
   * Asks for a door the player stands in, after the report the heartbeat is holding back, if one is.
   * It asks nothing while a door's answer is pending.
   */
  useDoor(door: ClientDoor): void {
    if (this.awaitingDoor) return;
    this.flush();
    this.askDoor(door);
  }

  /**
   * Forgets the door last asked for, while no answer is pending, so a press on a refused door asks
   * for it again. A steer leaning on it then asks once more, not every round trip.
   */
  rearmDoors(): void {
    if (!this.awaitingDoor) this.touchedDoor = undefined;
  }

  /**
   * The server refused a move and answered with the last position it accepted. That replaces the
   * prediction outright, and it is what the next report is measured from. The walk ends there:
   * its path started from where the server says the player is not.
   */
  correct(position: Point): void {
    this.walking = undefined;
    this.place(position);
  }

  /**
   * Takes the placement revision the server last placed the player at, from `enterSpace` or their
   * own `posture`, so every report from now on says it was measured from there.
   */
  adoptPlacement(placementRevision: number): void {
    this.placementRevision = placementRevision;
  }

  /**
   * Stands the player where the server has put them, as it seats them or stands them up off a seat.
   * It is what the next report is measured from, and the walk under way goes on from there, a path
   * searched afresh from where they now stand.
   */
  place(position: Point): void {
    const selfId = this.session.selfId;
    const entity = selfId === undefined ? undefined : this.session.entities.get(selfId);
    if (entity === undefined) return;
    this.ended = undefined;
    const walking = this.walking;
    if (walking?.kind === 'path') {
      walking.waypoints = [];
      walking.searches = 0;
      walking.searchAtMs = Number.NEGATIVE_INFINITY;
    }
    this.session.entities.set(entity.id, { ...entity, position });
    if (this.lastReport !== undefined) this.lastReport = { ...this.lastReport, position };
    this.renderSurface.updatePosition(entity.id, position, entity.facing, undefined);
    this.session.world?.follow(position, this.renderSurface);
  }

  /**
   * The gameplay-input gate, refreshed every tick so opening an overlay or the loading cover ends the
   * walk without an explicit notify path. Typing in chat leaves it open, so a walk goes on.
   */
  gateIsOpen(): boolean {
    return this.session.connectionState === 'attached' && this.session.presentedOverlay === undefined && !this.session.loadingCovered;
  }

  runTick(nowMs: number): void {
    if (!this.gateIsOpen()) this.walking = undefined;
    // Before the local player steps, so that step collides with what this frame draws.
    this.drawRemoteEntities(nowMs);
    const selfId = this.session.selfId;
    const world = this.session.world;
    if (selfId === undefined || world === undefined) return;
    const existing = this.session.entities.get(selfId);
    if (existing === undefined) return;
    if (this.fallen()) {
      this.walking = undefined;
      return;
    }

    const walk = this.walking;
    const selfEntity: ClientEntity = { ...existing };
    const gait = gaitAllowed(this.gait(), this.effects(), this.dragging(), this.sureStepped());

    // A frame's timestamp can precede the last tick a hidden tab's timer ran, so an older timestamp
    // walks nothing and leaves the clock where it stands rather than walking that time again.
    const elapsedMs = this.lastTickMs === undefined ? 0 : clamp(nowMs - this.lastTickMs, 0, MAX_TICK_ELAPSED_MS);
    this.lastTickMs = Math.max(nowMs, this.lastTickMs ?? nowMs);

    const heldStill = this.heldStill();
    // Standing still while held is no stall, so a path's leg is timed afresh from when it lets go.
    if (heldStill && walk?.kind === 'path') walk.progressAtMs = nowMs;
    const course = this.awaitingDoor || heldStill ? undefined : this.course(world, selfEntity, nowMs);
    // Intended (pre-collision) travel: the multiplier below sizes the pre-resolution step, so a
    // wall-slide keeps clip and speed mutually consistent. `undefined` on a stationary tick
    // preserves the renderer's held travel direction.
    const travel = course === undefined ? undefined : headingFromVector(course.x - selfEntity.position.x, course.z - selfEntity.position.z);
    // Refreshed every tick, so a player standing still keeps turning to their target, or with the cursor while their facing is free.
    selfEntity.facing = headingToward(selfEntity.position, this.lookAt(travel !== undefined)) ?? travel ?? selfEntity.facing;
    selfEntity.gait = course === undefined ? 'jog' : gait;
    if (travel !== undefined) {
      const pace = speedMultiplier(relativeDirection(travel, selfEntity.facing)) * (this.slowed(nowMs) ? COMBAT.swingSlow.factor : 1);
      const metersPerSecond = this.walking?.kind === 'leap' ? this.walking.metersPerSecond : gaitMetersPerSecond(gait) * pace;
      selfEntity.position = this.follow(world, selfEntity, course!, metersPerSecond * (elapsedMs / 1000), nowMs);
    }
    const leap = this.walking;
    const moved = selfEntity.position.x !== existing.position.x || selfEntity.position.z !== existing.position.z;
    if (leap?.kind === 'leap' && moved) this.renderSurface.showOwnLeap({ kind: 'underWay', left: distance(selfEntity.position, leap.end) });

    this.session.entities.set(selfId, selfEntity);
    this.renderSurface.updateGait(selfId, selfEntity.gait);
    this.renderSurface.updatePosition(selfId, selfEntity.position, selfEntity.facing, travel);
    world.follow(selfEntity.position, this.renderSurface);

    // No report while a door is pending: the server answers `useDoor` by moving the player to
    // another space, and a trailing `move` would carry this space's coordinates into it.
    if (!this.awaitingDoor) this.reportIfChanged(selfEntity, nowMs);
    if (walk?.kind === 'path') this.arriveIfInRange(walk, selfEntity.position, heldStill);
  }

  /**
   * Whether a door's answer is pending, from sending `useDoor` until `enterSpace` or `doorRefused`. The
   * server moves the player as it takes the door, so a walk's end does not act meanwhile, and the
   * session holds back the requests the space being entered would act on.
   */
  get doorPending(): boolean {
    return this.awaitingDoor;
  }

  /**
   * Acts on the walk's arrival once the player stands in range, while the walk goes on or has just
   * ended of itself, and the arrival is `ready`. A door asked for ends it without acting, and so does
   * anything that ended it between ticks or replaced it. A walk to a seat waits while the player is
   * held still.
   */
  private arriveIfInRange(walk: Extract<Walk, { kind: 'path' }>, position: Point, heldStill: boolean): void {
    const arrive = walk.arrive;
    if (arrive === undefined || this.doorPending || (this.walking !== walk && this.walking !== undefined)) return;
    if (arrive.seat !== undefined && heldStill) return;
    if (!inRange(arrive.within, walk.destination, position) || arrive.ready?.() === false) {
      if (this.walking === undefined) this.ended = 'short';
      return;
    }
    if (typeof arrive.within === 'object' && arrive.within.stance !== undefined && this.walking === walk) return;
    walk.arrive = undefined;
    if (this.walking === walk) this.walking = undefined;
    this.flush();
    arrive.act();
  }

  /** Moves every gliding remote entity to where it stands at `nowMs`, in the session's entities and on the render surface. */
  drawRemoteEntities(nowMs: number): void {
    for (const entity of this.session.entities.values()) {
      const position = this.interpolation.positionAt(entity.id, nowMs);
      if (position === undefined) continue;
      const dx = position.x - entity.position.x;
      const dz = position.z - entity.position.z;
      const moved = dx !== 0 || dz !== 0;
      if (moved) this.session.entities.set(entity.id, { ...entity, position });
      this.renderSurface.updatePosition(entity.id, position, entity.facing, moved ? headingFromVector(dx, dz) : undefined);
    }
  }

  /** The point this tick heads for: the steer's, the leap's end, a point ahead along autorun's heading, or the next waypoint once any search due has run. `undefined` stands the player still. */
  private course(world: ClientWorld, self: ClientEntity, nowMs: number): Point | undefined {
    const walking = this.walking;
    if (walking === undefined) return undefined;
    if (walking.kind === 'steer') return distance(self.position, walking.toward) > STEER_STANDS_WITHIN_METERS ? walking.toward : undefined;
    if (walking.kind === 'leap') {
      if (distance(self.position, walking.end) > PATH_FOLLOWING.arrivalMeters) return walking.end;
      this.walking = undefined;
      return undefined;
    }
    if (walking.kind === 'autorun') return pointAhead(self.position, walking.heading, HEADING_AIM_METERS);
    if (walking.searchAtMs !== undefined && nowMs >= walking.searchAtMs) this.search(world, self, walking, nowMs);
    if (this.walking !== walking) return undefined;
    while (walking.waypoints.length > 0 && distance(self.position, walking.waypoints[0]!) <= PATH_FOLLOWING.arrivalMeters) walking.waypoints.shift();
    if (walking.waypoints.length === 0 && walking.searchAtMs === undefined) this.walking = undefined;
    return walking.waypoints[0];
  }

  /**
   * Searches the path to the walk's destination round the bodies as they now stand, but the one the
   * walk heads into (`Arrival.towardId`). A search that finds no way, as before the player's sector
   * has its walk raster, waits and tries again. The first search and `maxReplans` more are all one
   * destination gets.
   */
  private search(world: ClientWorld, self: ClientEntity, walking: Extract<Walk, { kind: 'path' }>, nowMs: number): void {
    if (walking.searches > PATH_FOLLOWING.maxReplans) {
      this.walking = undefined;
      return;
    }
    walking.searches += 1;
    const towardId = walking.arrive?.towardId;
    const entities = [...this.session.entities.values()].filter((entity) => entity.id !== towardId);
    const { npcs, bodies } = entityBlockers(entities, self);
    const blockers = [...npcs, ...bodies];
    const target = walking.arrive?.within;
    const found =
      typeof target === 'object'
        ? world.findPathBeside(self.position, target, blockers, walking.excludedEdges)
        : world.findPath(self.position, walking.destination, blockers, walking.excludedEdges);
    walking.waypoints = found.waypoints;
    walking.progressAtMs = nowMs;
    if (found.waypoints.length > 0) walking.searchAtMs = undefined;
    else if (found.reached) this.walking = undefined;
    else walking.searchAtMs = nowMs + PATH_FOLLOWING.retryMs;
  }

  /**
   * Walks `meters` of the walk: straight for the tick's `course` on a steer, a leap, or autorun, or
   * through the path's waypoints in turn, dropping each once there. A leg that brings the player no
   * nearer its waypoint for `stallMs`, as when a body steps into it, has the path searched again; a
   * path walked to its end ends the walk, and so do a leap that is stopped and autorun that stalls.
   */
  private follow(world: ClientWorld, self: ClientEntity, course: Point, meters: number, nowMs: number): Point {
    const walking = this.walking!;
    if (walking.kind !== 'path') {
      const position = this.stepToward(world, self, self.position, course, meters);
      if (walking.kind === 'leap' && meters > 0 && position.x === self.position.x && position.z === self.position.z) this.walking = undefined;
      if (walking.kind === 'autorun') this.endStalled(distance(self.position, position), meters);
      return position;
    }
    const leg = walking.waypoints[0]!;
    const before = distance(self.position, leg);
    let position = self.position;
    let left = meters;
    while (left > 0 && this.walking === walking && walking.waypoints.length > 0) {
      const waypoint = walking.waypoints[0]!;
      const length = Math.min(left, distance(position, waypoint));
      position = this.stepToward(world, self, position, waypoint, length);
      left -= length;
      if (distance(position, waypoint) > PATH_FOLLOWING.arrivalMeters) break;
      walking.waypoints.shift();
    }
    if (this.walking !== walking) return position;
    if (walking.waypoints[0] !== leg || distance(position, leg) < before - PROGRESS_METERS) walking.progressAtMs = nowMs;
    else if (nowMs - walking.progressAtMs >= PATH_FOLLOWING.stallMs) walking.searchAtMs = nowMs;
    if (walking.waypoints.length === 0) this.walking = undefined;
    return position;
  }

  /** Ends autorun once its steps have stalled for `AUTORUN_STALL`. A tick that holds it still takes no step, so it counts for nothing here. */
  private endStalled(walked: number, meters: number): void {
    if (meters === 0) return;
    this.stalledMeters = walked < meters * AUTORUN_STALL.share ? this.stalledMeters + meters : 0;
    if (this.stalledMeters >= AUTORUN_STALL.meters) this.walking = undefined;
  }

  private stepToward(world: ClientWorld, self: ClientEntity, from: Point, to: Point, meters: number): Point {
    const away = distance(from, to);
    if (away === 0 || meters <= 0) return from;
    const length = Math.min(meters, away);
    return this.stepAlong(world, { ...self, position: from }, { dx: (to.x - from.x) / away, dz: (to.z - from.z) / away }, length);
  }

  /**
   * Walks `meters` along `direction` in substeps, and returns where the player ends up.
   *
   * Each substep is taken through `resolveMove`, so it slides along what it cannot cross. Before a
   * substep is committed the segment from the last report to it is tested with `isLegalMove`,
   * which is the test the server will run on the next report; where it fails, the position just
   * before is reported first. That waypoint is what carries a slide round a corner: the straight
   * line between two timed reports would cut inside it.
   *
   * A substep that lands in the trigger of a door the walk heads through is not taken; it asks for
   * the door, ends the walk, and stops the player there until the server answers. Any other substep
   * into a trigger is taken, so a path passing a door walks on through it. A door already asked for
   * is not asked for again until a substep has left its trigger.
   */
  private stepAlong(world: ClientWorld, self: ClientEntity, direction: { dx: number; dz: number }, meters: number): Point {
    const { npcs, bodies } = entityBlockers(this.session.entities.values(), self);
    let position = self.position;
    const substeps = Math.ceil(meters / MOVE_SUBSTEP);
    const length = meters / substeps;
    for (let index = 0; index < substeps; index += 1) {
      const target = { x: position.x + direction.dx * length, z: position.z + direction.dz * length };
      const step = resolveMove(world.collision, position, target, SOMNIO_CONSTANTS.playerSlimRadius, npcs, bodies);
      const door = world.doors.find((candidate) => doorContains(candidate.resolved, step.position, 0));
      const doorKey = door === undefined ? undefined : doorKeyOf(door);
      if (door === undefined) this.touchedDoor = undefined;
      else if (doorKey !== this.touchedDoor && this.headsThrough(door.resolved, position, step.position)) {
        this.askDoor(door);
        break;
      }
      if (step.position.x === position.x && step.position.z === position.z) break;
      if (!isLegalMove(world.collision, this.lastReport?.position ?? self.position, step.position, SOMNIO_CONSTANTS.playerSlimRadius, npcs)) {
        this.report(position, self.facing, self.gait);
      }
      position = step.position;
    }
    return position;
  }

  /** Asks for the door, ends the walk, and holds the player and their reports until the server answers. */
  private askDoor(door: ClientDoor): void {
    this.touchedDoor = doorKeyOf(door);
    this.awaitingDoor = true;
    this.walking = undefined;
    this.send({ tag: 'useDoor', payload: { sector: door.sector, doorId: door.doorId } });
  }

  /**
   * Whether a substep from `from` to `to`, which lands in the door's trigger, heads through the door.
   * A path does only where it ends, and not even there when its arrival keeps it from doors, and a
   * leap, which heads for a body, never does. A steer and autorun do on entering the trigger, and
   * within it only toward the doorway, so a player standing in a trigger a path walked them into can
   * steer back out.
   */
  private headsThrough(door: ResolvedDoor, from: Point, to: Point): boolean {
    const walking = this.walking;
    if (walking?.kind === 'leap') return false;
    if (walking?.kind === 'path') {
      const end = walking.waypoints.at(-1);
      return walking.arrive?.throughDoors !== false && end !== undefined && doorContains(door, end, 0);
    }
    return !doorContains(door, from, 0) || distance(to, door.doorway) < distance(from, door.doorway);
  }

  /**
   * `nowMs` is the enclosing tick's single timestamp, so the movement step and the heartbeat gate
   * never see two slightly different instants within one tick.
   */
  private reportIfChanged(entity: ClientEntity, nowMs: number): void {
    if (!this.changedSinceReport(entity)) return;
    // Heartbeat gate. The last report is deliberately left unchanged when throttled, so the next
    // tick past the interval still sees the move as pending and reports the final position rather
    // than dropping it.
    if (this.lastHeartbeatMs !== undefined && nowMs - this.lastHeartbeatMs < POSITION_HEARTBEAT_INTERVAL_MS) {
      return;
    }
    this.lastHeartbeatMs = nowMs;
    this.report(entity.position, entity.facing, entity.gait);
  }

  private changedSinceReport(entity: ClientEntity): boolean {
    const last = this.lastReport;
    return (
      last === undefined ||
      last.position.x !== entity.position.x ||
      last.position.z !== entity.position.z ||
      Math.abs(angularDistance(last.facing, entity.facing)) > FACING_EMIT_THRESHOLD_DEGREES ||
      last.gait !== entity.gait
    );
  }

  private report(position: Point, facing: Heading, gait: Gait): void {
    this.lastReport = { position, facing, gait };
    this.send({ tag: 'move', payload: { x: position.x, z: position.z, facing, gait, placementRevision: this.placementRevision } });
  }
}
