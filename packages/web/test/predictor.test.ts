import { describe, expect, it } from 'vitest';
import {
  ABILITIES,
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  bodyInWalk,
  bundledModelRegistry,
  distance,
  gaitMetersPerSecond,
  headingFromVector,
  isLegalMove,
  neighborSectors,
  rasterizeWalkable,
  reaches,
  resolveDoor,
  sectorView,
} from '@somnio/core';
import type { EffectId, Point } from '@somnio/core';
import type { Gait, SectorView, SomnioMessage } from '@somnio/protocol';
import {
  AUTORUN_STALL,
  ClientWorld,
  FACING_EMIT_THRESHOLD_DEGREES,
  GameplayPredictor,
  MAX_TICK_ELAPSED_MS,
  PATH_FOLLOWING,
  POSITION_HEARTBEAT_INTERVAL_MS,
  RemoteInterpolation,
  entityBlockers,
  noopRenderSurface,
} from '@/client';
import type { ClientEntity, ConnectionState, OverlayKind, OwnLeap, PredictorSession } from '@/client';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { clientEntity, makeDoor } from './helpers/worldFixture';

/**
 * Deterministic prediction-tick suite. Positional expectations are derived here from the gait
 * speeds and the directions walked, never by running the predictor's own arithmetic, so the suite
 * catches the predictor drifting from the shared `@somnio/core` movement rules.
 */

const YAW = (35 * Math.PI) / 180;
/** Heading 215, under the camera's 35-degree yaw. */
const UP_SCREEN = { x: -Math.sin(YAW), z: -Math.cos(YAW) };
/** Heading 35. */
const DOWN_SCREEN = { x: Math.sin(YAW), z: Math.cos(YAW) };

const START = { x: 10, z: 10 };
/** How wide the player is to the world and to an NPC, and an NPC to them. */
const SLIM = SOMNIO_CONSTANTS.playerSlimRadius;

function along(direction: { x: number; z: number }, meters: number, from: Point = START): Point {
  return { x: from.x + direction.x * meters, z: from.z + direction.z * meters };
}

/** A point a meter from `from` at `facing` degrees (0 south, 90 east). */
function toward(facing: number, from: Point = START): Point {
  const radians = (facing * Math.PI) / 180;
  return { x: from.x + Math.sin(radians), z: from.z + Math.cos(radians) };
}

function self(overrides: Partial<ClientEntity> = {}): ClientEntity {
  return clientEntity({ position: START, facing: 210, ...overrides });
}

interface Rig {
  predictor: GameplayPredictor;
  session: PredictorSession & {
    connectionState: ConnectionState;
    presentedOverlay: OverlayKind | undefined;
    loadingCovered: boolean;
  };
  world: ClientWorld;
  interpolation: RemoteInterpolation;
  sent: SomnioMessage[];
  /** What the predictor told the scene of the player's own leap, in order. */
  leaps: OwnLeap[];
  /** The tick time each `move` was sent on. */
  moveTimes: number[];
  /** What the player faces; `undefined` faces the way they walk. */
  lookAt: Point | undefined;
  /** The gait the player asks for. */
  gait: Gait;
  effects: EffectId[];
  fallen: boolean;
  /** Whether a swing is slowing the player. */
  slowed: boolean;
  /** Whether a channel of the player's holds them still. */
  heldStill: boolean;
  /** Whether the player drags a body. */
  dragging: boolean;
  /** Whether the player's build holds Sure Step. */
  sureStepped: boolean;
  /** The timestamp of the latest tick, or `undefined` before the first. */
  lastTickMs: number | undefined;
  self(): ClientEntity;
  moves(): Point[];
  /** Steers toward a point far along `direction` from where the player stands. */
  steer(direction: { x: number; z: number }): void;
}

function makeRig(options: { sector?: Partial<SectorView>; entities?: ClientEntity[]; world?: ClientWorld } = {}): Rig {
  const entities = new Map<string, ClientEntity>();
  for (const each of options.entities ?? [self()]) entities.set(each.id, each);
  const sent: SomnioMessage[] = [];
  const moveTimes: number[] = [];
  const world = options.world ?? new ClientWorld('outdoors', TEST_REGISTRY);
  if (options.world === undefined) world.addSector(outdoorSector('Meadow', { x: 0, z: 0 }, options.sector));
  const interpolation = new RemoteInterpolation();

  // Typed through the mutable shape the rig exposes, so a test assigning a bogus state or overlay is
  // a compile error rather than a silently-closed gate.
  const session: Rig['session'] = {
    connectionState: 'attached',
    presentedOverlay: undefined,
    loadingCovered: false,
    entities,
    selfId: 'self',
    world,
  };

  const rig: Rig = {
    predictor: undefined as unknown as GameplayPredictor,
    session,
    world,
    interpolation,
    sent,
    moveTimes,
    leaps: [],
    lookAt: undefined,
    gait: 'jog',
    effects: [],
    fallen: false,
    slowed: false,
    heldStill: false,
    dragging: false,
    sureStepped: false,
    lastTickMs: undefined,
    self: () => {
      const found = entities.get('self');
      if (found === undefined) throw new Error('self entity missing');
      return found;
    },
    moves: () => sent.flatMap((message) => (message.tag === 'move' ? [{ x: message.payload.x, z: message.payload.z }] : [])),
    steer: (direction) => rig.predictor.steerToward(along(direction, 50, rig.self().position)),
  };

  const predictor = new GameplayPredictor({
    session,
    renderSurface: { ...noopRenderSurface, showOwnLeap: (leap) => rig.leaps.push(leap) },
    interpolation,
    send: (message) => {
      sent.push(message);
      if (message.tag === 'move') moveTimes.push(rig.lastTickMs ?? 0);
    },
    lookAt: () => rig.lookAt,
    gait: () => rig.gait,
    effects: () => rig.effects,
    fallen: () => rig.fallen,
    slowed: () => rig.slowed,
    heldStill: () => rig.heldStill,
    dragging: () => rig.dragging,
    sureStepped: () => rig.sureStepped,
  });
  rig.predictor = predictor;
  const runTick = predictor.runTick.bind(predictor);
  predictor.runTick = (nowMs: number): void => {
    rig.lastTickMs = nowMs;
    runTick(nowMs);
  };
  return rig;
}

/**
 * Runs a priming tick at the rig's latest tick (0 before the first), then `steps` ticks `stepMs`
 * apart from it. The predictor's clock never runs back, so a tick before its latest would walk
 * nothing. The priming tick walks nothing either: it repeats the latest tick, or starts the clock
 * where a reset cleared it or only fallen ticks have run.
 */
function runTicks(rig: Rig, steps: number, stepMs: number): void {
  const fromMs = rig.lastTickMs ?? 0;
  rig.predictor.runTick(fromMs);
  for (let index = 1; index <= steps; index += 1) {
    rig.predictor.runTick(fromMs + index * stepMs);
  }
}

/** Ticks every `stepMs` from the rig's latest tick (0 before the first) until the walk ends, and answers when it ended. Fails 30 s past that first tick. */
function tickUntilWalkEnds(rig: Rig, stepMs: number): number {
  const fromMs = rig.lastTickMs ?? 0;
  for (let time = fromMs; time <= fromMs + 30_000; time += stepMs) {
    rig.predictor.runTick(time);
    if (rig.predictor.walk === undefined) return time;
  }
  throw new Error('the walk never ended');
}

function expectAt(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.z).toBeCloseTo(expected.z, 9);
}

/** Every report a legal move from the one before it, the server's own test, starting from `from`. */
function expectLegalReports(rig: Rig, from: Point, npcs: { x: number; z: number; radius: number }[] = []): void {
  const reports = [from, ...rig.moves()];
  for (let index = 1; index < reports.length; index += 1) {
    expect(isLegalMove(rig.world.collision, reports[index - 1]!, reports[index]!, SLIM, npcs), `report ${index}`).toBe(true);
  }
}

describe('elapsed-time handling', () => {
  it('does not move on the first tick, having no previous timestamp to measure from', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);

    rig.predictor.runTick(0);

    expect(rig.self().position).toEqual(START);
  });

  it('jogs two meters a second by default', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);

    runTicks(rig, 4, 16);

    expectAt(rig.self().position, along(UP_SCREEN, 2 * 0.064));
    expect(rig.self().gait).toBe('jog');
  });

  it('advances by the same distance whether one 100 ms tick or a 5 s stall is reported', () => {
    const stalled = makeRig();
    const clamped = makeRig();
    stalled.steer(UP_SCREEN);
    clamped.steer(UP_SCREEN);

    stalled.predictor.runTick(0);
    stalled.predictor.runTick(5000);
    clamped.predictor.runTick(0);
    clamped.predictor.runTick(MAX_TICK_ELAPSED_MS);

    // A single tick is clamped to 100 ms. Without the clamp the stalled rig would teleport
    // fifty times further.
    expectAt(stalled.self().position, along(UP_SCREEN, 0.2));
    expect(clamped.self().position).toEqual(stalled.self().position);
  });

  it('runs three meters a second at a run', () => {
    const rig = makeRig();
    rig.gait = 'run';
    rig.steer(UP_SCREEN);

    runTicks(rig, 3, 100);

    expectAt(rig.self().position, along(UP_SCREEN, 0.9));
    expect(rig.self().gait).toBe('run');
  });

  it('jogs when standing still at a run, and reports no run', () => {
    const rig = makeRig();
    rig.gait = 'run';
    rig.lookAt = toward(90);

    runTicks(rig, 2, 100);

    expect(rig.self().gait).toBe('jog');
    expect(rig.sent.at(-1)).toMatchObject({ tag: 'move', payload: { gait: 'jog' } });
  });
});

describe('facing', () => {
  it('faces the cursor while walking another way, at the pace of that direction', () => {
    const strafing = makeRig();
    const backing = makeRig();
    // Walking heading 215: the cursor at 125 is a quarter turn to the side, at 35 straight behind.
    strafing.lookAt = toward(125);
    backing.lookAt = toward(35);
    strafing.steer(UP_SCREEN);
    backing.steer(UP_SCREEN);

    runTicks(strafing, 1, 100);
    runTicks(backing, 1, 100);

    expect(strafing.self().facing).toBeCloseTo(125, 9);
    expectAt(strafing.self().position, along(UP_SCREEN, 0.2 * 0.7));
    expect(backing.self().facing).toBeCloseTo(35, 9);
    expectAt(backing.self().position, along(UP_SCREEN, 0.1));
  });

  it('turns toward the cursor while standing still', () => {
    const rig = makeRig();
    rig.lookAt = toward(300);

    rig.predictor.runTick(0);

    expect(rig.self().facing).toBeCloseTo(300, 9);
    expect(rig.self().position).toEqual(START);
  });

  it('faces the way it walks with nothing to look at, and keeps its facing once it stands', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(DOWN_SCREEN, 0.5));

    runTicks(rig, 1, 100);
    expect(rig.self().facing).toBeCloseTo(35, 9);

    tickUntilWalkEnds(rig, 100);
    rig.predictor.runTick(10_000);
    expect(rig.self().facing).toBeCloseTo(35, 9);
  });

  /** A coarse pointer has no cursor; the session hands the predictor the target to look at, which it faces whichever way it walks. */
  it('faces what it is given to look at whichever way it walks', () => {
    const rig = makeRig();
    const target = { x: START.x + 3, z: START.z };
    rig.lookAt = target;
    rig.steer(DOWN_SCREEN);

    runTicks(rig, 2, 100);
    const at = rig.self().position;
    rig.predictor.runTick(300);

    // Facing is taken before the tick's step, from where the player stood.
    expect(distance(at, START)).toBeGreaterThan(0);
    expect(rig.self().facing).toBeCloseTo(headingFromVector(target.x - at.x, target.z - at.z), 9);
  });
});

describe('a path', () => {
  it('walks to the destination straight across open ground and ends the walk there', () => {
    const rig = makeRig();
    const destination = along(UP_SCREEN, 1.5);
    rig.predictor.walkTo(destination);

    const ended = tickUntilWalkEnds(rig, 50);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    // 1.5 m at 2 m/s: the walk ends on the tick that arrives, three quarters of a second in.
    expect(ended).toBe(750);
  });

  it('goes round a wall in its way rather than into it', () => {
    const wall = { id: 'wall', x: 8, z: 11, width: 4, depth: 0.5, yaw: 0 };
    const rig = makeRig({ sector: { blockers: [wall] } });
    const destination = { x: 10, z: 13 };
    rig.predictor.walkTo(destination);

    tickUntilWalkEnds(rig, 50);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    expectLegalReports(rig, START);
  });

  it('walks on straight from where the server places the player past a wall, searching the path again from there', () => {
    const wall = { id: 'wall', x: 8, z: 11, width: 4, depth: 0.5, yaw: 0 };
    const rig = makeRig({ sector: { blockers: [wall] } });
    const destination = { x: 10, z: 13 };
    rig.predictor.walkTo(destination);
    runTicks(rig, 1, 100);

    rig.predictor.place({ x: 10, z: 12.5 });
    const ended = tickUntilWalkEnds(rig, 50);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    // 0.5 m at 2 m/s, a quarter of a second after the tick that placed them.
    expect(ended).toBe(350);
  });

  /** The fallen peer stands on a cell corner, so the cell under each tap has its center within the margin round them. */
  it.each([
    { meters: 0.55, side: 'east', tap: { x: 12.55, z: 10 } },
    { meters: 0.7, side: 'east', tap: { x: 12.7, z: 10 } },
    { meters: 0.55, side: 'north', tap: { x: 12, z: 9.45 } },
    { meters: 0.7, side: 'north', tap: { x: 12, z: 9.3 } },
  ])('ends a tap on the ground $meters m $side of a fallen peer within touch of them', ({ tap }) => {
    const fallen = clientEntity({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 }, condition: 'fallen' });
    const rig = makeRig({ entities: [self(), fallen] });
    rig.predictor.walkTo(tap);

    tickUntilWalkEnds(rig, 50);

    expect(reaches(rig.self().position, { ...fallen.position, radius: fallen.radius })).toBe(true);
    expectLegalReports(rig, START);
  });

  it('is replaced by a new destination', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 5));
    runTicks(rig, 2, 100);

    const destination = along(DOWN_SCREEN, 1, rig.self().position);
    rig.predictor.walkTo(destination);
    tickUntilWalkEnds(rig, 50);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
  });

  it('ends with a stop', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 5));
    runTicks(rig, 2, 100);
    const stopped = rig.self().position;

    rig.predictor.stop();
    runTicks(rig, 3, 100);

    expect(rig.self().position).toEqual(stopped);
  });

  it('waits for a way while its sector has no walk raster yet, then walks', () => {
    const answers: (() => void)[] = [];
    const world = new ClientWorld('outdoors', TEST_REGISTRY, { rasterize: (inputs, done) => answers.push(() => done(rasterizeWalkable(inputs))) });
    world.addSector(sectorView(outdoorSector('Meadow', { x: 0, z: 0 })));
    const rig = makeRig({ world });
    rig.predictor.walkTo(along(UP_SCREEN, 1));

    rig.predictor.runTick(0);
    expect(rig.predictor.walk).toMatchObject({ kind: 'path', waypoints: [], searchAtMs: PATH_FOLLOWING.retryMs });

    for (const answer of answers) answer();
    tickUntilWalkEnds(rig, 50);
    expect(distance(rig.self().position, along(UP_SCREEN, 1))).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
  });
});

describe('re-planning', () => {
  it('searches again round a body that steps into its leg, and arrives', () => {
    const rig = makeRig();
    const destination = { x: 14, z: 10 };
    rig.predictor.walkTo(destination);
    runTicks(rig, 2, 100);
    // A dreamer steps onto the line ahead, a body this client stops at.
    rig.session.entities.set('peer', clientEntity({ id: 'peer', kind: 'peer', position: { x: 11.2, z: 10 } }));

    let searches = 0;
    for (let time = 300; rig.predictor.walk !== undefined && time < 10_000; time += 50) {
      rig.predictor.runTick(time);
      if (rig.predictor.walk?.kind === 'path') searches = rig.predictor.walk.searches;
    }

    expect(searches).toBe(2);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    expect(distance(rig.self().position, { x: 11.2, z: 10 })).toBeGreaterThan(0.6);
  });

  /** Eight dreamers ring the player at touching distance, so no step leads anywhere a body may go. */
  function boxedIn(): Rig {
    const ring = Array.from({ length: 8 }, (_, index) => {
      const step = toward(index * 45);
      return clientEntity({ id: `peer-${index}`, kind: 'peer', position: along({ x: step.x - START.x, z: step.z - START.z }, 0.6) });
    });
    return makeRig({ entities: [self(), ...ring] });
  }

  it('waits and tries again while boxed in, four times, then ends the walk where it stands', () => {
    const rig = boxedIn();
    rig.predictor.walkTo({ x: 14, z: 10 });

    const searchedAt: number[] = [];
    let searches = 0;
    for (let time = 0; rig.predictor.walk !== undefined; time += 50) {
      rig.predictor.runTick(time);
      const walk = rig.predictor.walk;
      if (walk?.kind === 'path' && walk.searches !== searches) {
        searches = walk.searches;
        searchedAt.push(time);
      }
      if (time > 5000) throw new Error('the walk never ended');
    }

    expect(searchedAt).toEqual([0, 250, 500, 750, 1000]);
    expect(1 + PATH_FOLLOWING.maxReplans).toBe(5);
    expect(rig.self().position).toEqual(START);
  });

  it('says a walk with an arrival ended short once it ran out of searches out of range, until another walk starts', () => {
    const rig = boxedIn();
    rig.predictor.walkTo({ x: 14, z: 10 }, { within: 0.5, act: () => {} });
    for (let time = 0; rig.predictor.walk !== undefined; time += 50) {
      rig.predictor.runTick(time);
      expect(rig.predictor.walk === undefined ? 'short' : undefined).toBe(rig.predictor.walkEnded);
    }
    rig.predictor.walkTo({ x: 14, z: 10 });
    expect(rig.predictor.walkEnded).toBeUndefined();
  });

  it('walks on once the bodies boxing it in step away', () => {
    const rig = boxedIn();
    const destination = { x: 14, z: 10 };
    rig.predictor.walkTo(destination);
    runTicks(rig, 6, 50);
    for (let index = 0; index < 8; index += 1) rig.session.entities.delete(`peer-${index}`);

    tickUntilWalkEnds(rig, 50);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
  });
});

describe('a path through the committed square', () => {
  const registry = bundledModelRegistry();
  const outdoor = { id: OUTDOOR_SPACE_ID, sectors: loadSectorFixtures().filter((sector) => sector.kind === 'outdoor') };
  const square = outdoor.sectors.find((sector) => sector.name === 'EdariaSquare')!;
  /** What the server sends a player standing in the square: the square and the sectors touching it. */
  const sent = [square, ...neighborSectors(outdoor, square.name)];
  const libraryDoor = resolveDoor(
    square,
    square.doors.find((door) => door.id === 'to-edarialibrary')!,
    registry,
  )!;

  it.each([
    { name: 'from the Library door to the well', from: libraryDoor.arrival, to: { x: 20.5, z: 23.2 } },
    { name: 'round the townhall', from: { x: 31.6, z: 3 }, to: { x: 38, z: 9.5 } },
  ])('is walked $name with only moves the server accepts', ({ from, to }) => {
    const world = new ClientWorld('outdoors', registry);
    for (const sector of sent) world.addSector(sectorView(sector));
    const rig = makeRig({ world, entities: [self({ position: from })] });
    rig.gait = 'run';
    rig.predictor.walkTo(to);

    tickUntilWalkEnds(rig, 16);

    expect(distance(rig.self().position, to)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    expectLegalReports(rig, from);
  });
});

describe('collision resolution', () => {
  /** A wall whose east face the player stands against, so no step west is clear. */
  const westWall = { id: 'west-wall', x: 8.8, z: 5, width: 1, depth: 10, yaw: 0 };

  it('slides a steer along a blocked axis instead of sticking', () => {
    const rig = makeRig({ sector: { blockers: [westWall] } });
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    // West is refused, north commits: the player glides up the wall's face.
    expectAt(rig.self().position, { x: START.x, z: START.z + UP_SCREEN.z * 0.2 });
  });

  it('treats a peer as solid', () => {
    const peer = clientEntity({ id: 'peer', kind: 'peer', name: 'Peer', position: along(UP_SCREEN, 0.62) });
    const rig = makeRig({ entities: [self(), peer] });
    rig.steer(UP_SCREEN);

    runTicks(rig, 3, 100);

    // A peer is a body the player stops at and slides round, never one walked through.
    expect(distance(rig.self().position, peer.position)).toBeGreaterThanOrEqual(0.6 - 1e-6);
  });

  it('lets the player walk free of a monster already overlapping them', () => {
    const overlapping = clientEntity({ id: 'monster:1', kind: 'monster', characterModelId: 'ghost', position: along(UP_SCREEN, 0.2) });
    const rig = makeRig({ entities: [self(), overlapping] });
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    // Soft-solid: a block here would hold the player in place, because monsters chase on the
    // server's tick and can lag onto the player's own body.
    expectAt(rig.self().position, along(UP_SCREEN, 0.2));
  });

  /** Where a dreamer stood in the Arena with a body drawn on either side of them, and where they retreated to. */
  const PRESSED = { x: 2.882, z: 3.375 };
  const RETREAT = { x: 9, z: 3.4 };

  function pressedInTheArena(): Rig {
    const arena = loadSectorFixtures().find((sector) => sector.name === 'EdariaArena')!;
    const world = new ClientWorld('EdariaArena', bundledModelRegistry());
    world.addSector(sectorView(arena));
    const peers = [-0.08, 0.08].map((offset, index) => clientEntity({ id: `peer-${index}`, kind: 'peer', position: { x: PRESSED.x + offset, z: PRESSED.z } }));
    return makeRig({ world, entities: [self({ position: PRESSED }), ...peers] });
  }

  it('steers out from between two peers it overlaps on opposite sides', () => {
    const rig = pressedInTheArena();
    rig.predictor.steerToward(RETREAT);

    runTicks(rig, 5, 100);

    expect(rig.self().position.x).toBeGreaterThan(PRESSED.x + 0.9);
    expectLegalReports(rig, PRESSED);
  });

  it('walks a path out from between two peers it overlaps on opposite sides, and arrives', () => {
    const rig = pressedInTheArena();
    rig.predictor.walkTo(RETREAT);

    tickUntilWalkEnds(rig, 16);

    expect(distance(rig.self().position, RETREAT)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
    expectLegalReports(rig, PRESSED);
  });

  it('sorts the entities into contact-blocking NPCs and the bodies only this client stops at', () => {
    const player = self();
    const npc = clientEntity({ id: 'npc:Meadow/wirt', kind: 'npc', position: { x: 12, z: 10 } });
    const peer = clientEntity({ id: 'peer', kind: 'peer', position: { x: 10.1, z: 10 } });
    const clear = clientEntity({ id: 'monster:1', kind: 'monster', position: { x: 14, z: 10 }, radius: 0.4 });
    const overlapping = clientEntity({ id: 'monster:2', kind: 'monster', position: { x: 10.5, z: 10 } });

    const blockers = entityBlockers([player, npc, peer, clear, overlapping], player);

    // The distinction between the two monsters is the whole of "soft-solid": one is a body, the
    // other is dropped. An overlapping peer stays, and blocks only a step that closes on it.
    expect(blockers.npcs).toEqual([{ x: 12, z: 10, radius: SLIM }]);
    expect(blockers.bodies).toEqual([bodyInWalk({ x: 10.1, z: 10, radius: 0.3 }), bodyInWalk({ x: 14, z: 10, radius: 0.4 })]);
  });

  it('keeps a fallen peer solid, and drops a nightmare lying driven off and a seated peer or NPC, whose seat blocks round them', () => {
    const player = self();
    const fallen = clientEntity({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 }, condition: 'fallen' });
    const drivenOff = clientEntity({ id: 'monster:1', kind: 'monster', position: { x: 14, z: 10 }, condition: 'fallen' });
    const seated = clientEntity({
      id: 'sitter',
      kind: 'peer',
      position: { x: 10, z: 12 },
      posture: { pose: 'seated', seat: { sector: 'Meadow', placementId: 'chair-1', place: 0 } },
    });

    const guest = { ...seated, id: 'npc:Meadow/guest', kind: 'npc' as const };

    const blockers = entityBlockers([player, fallen, drivenOff, seated, guest], player);

    expect(blockers).toEqual({ npcs: [], bodies: [bodyInWalk({ x: 12, z: 10, radius: 0.3 })] });
  });

  it('stops at a peer where it is drawn, halfway through its glide', () => {
    // The peer was last reported three meters to the west and is gliding there from three meters to
    // the east; at 50 ms it is drawn in the middle, right in the player's path.
    const middle = along(UP_SCREEN, 0.62);
    const peer = clientEntity({ id: 'peer', kind: 'peer', name: 'Peer', position: { x: middle.x + 3, z: middle.z } });
    const blocked = makeRig({ entities: [self(), peer] });
    const control = makeRig({ entities: [self(), peer] });
    blocked.interpolation.retarget('peer', peer.position, { x: middle.x - 3, z: middle.z }, 0);
    blocked.steer(UP_SCREEN);
    control.steer(UP_SCREEN);

    blocked.predictor.runTick(0);
    blocked.predictor.runTick(50);
    control.predictor.runTick(0);
    control.predictor.runTick(50);

    expectAt(blocked.session.entities.get('peer')!.position, middle);
    expect(distance(blocked.self().position, middle)).toBeGreaterThanOrEqual(0.6 - 1e-6);
    // Against the last reported position, or the one before it, nothing stands in the way.
    expectAt(control.self().position, along(UP_SCREEN, 0.1));
    expect(blocked.self().position).not.toEqual(control.self().position);
  });

  it('stands still once a steer is within a step of its point', () => {
    const rig = makeRig();
    rig.predictor.steerToward(along(UP_SCREEN, 0.2));

    runTicks(rig, 3, 100);

    expect(rig.self().position).toEqual(START);
    expect(rig.predictor.walk?.kind).toBe('steer');
  });
});

describe('triggers', () => {
  /** A door standing south of the player, its trigger reaching 0.58 m north from z = 12. */
  const doorSector = makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' });
  const beforeDoor = { x: 9.5, z: 11 };
  const south = { x: 0, z: 1 };
  const north = { x: 0, z: -1 };

  function doorRig(): Rig {
    const rig = makeRig({ sector: doorSector, entities: [self({ position: beforeDoor, facing: 30 })] });
    rig.steer(south);
    return rig;
  }

  it('asks for the door by sector and id when a step lands in its trigger, and ends the walk', () => {
    const rig = doorRig();

    runTicks(rig, 4, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } }]);
    expect(rig.predictor.walk).toBeUndefined();
  });

  it('ends a path at the door it walks into: what it was walking to lies in the space left', () => {
    const rig = makeRig({ sector: doorSector, entities: [self({ position: beforeDoor, facing: 30 })] });
    rig.predictor.walkTo({ x: 9.5, z: 11.8 });

    runTicks(rig, 4, 100);
    rig.predictor.releaseDoor(true);
    runTicks(rig, 4, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
    expect(rig.predictor.walk).toBeUndefined();
  });

  it('walks a path on through the trigger of a door it does not end at', () => {
    const rig = makeRig({ sector: doorSector, entities: [self({ position: { x: 8, z: 11.7 } })] });
    rig.predictor.walkTo({ x: 12, z: 11.7 });

    runTicks(rig, 30, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toEqual([]);
    expect(distance(rig.self().position, { x: 12, z: 11.7 })).toBeLessThan(0.05);
  });

  it('takes the door a path ends at short of a destination it cannot reach', () => {
    const walledBeyond = { ...doorSector, blockers: [{ id: 'wall', x: 9, z: 12.05, width: 2, depth: 1, yaw: 0 }] };
    const rig = makeRig({ sector: walledBeyond, entities: [self({ position: beforeDoor })] });
    rig.predictor.walkTo({ x: 10, z: 12.5 });

    runTicks(rig, 20, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
  });

  it('stops the player outside the trigger and holds them there', () => {
    const rig = doorRig();

    runTicks(rig, 4, 100);
    const held = rig.self().position;
    rig.steer(south);
    runTicks(rig, 4, 100);

    expect(held.z).toBeLessThan(11.42);
    expect(rig.self().position).toEqual(held);
  });

  it('sends no move once the door has been asked for', () => {
    const rig = doorRig();

    runTicks(rig, 10, 100);

    // A trailing `move` would carry this space's coordinates into the one the door leads to.
    const asked = rig.sent.findIndex((message) => message.tag === 'useDoor');
    expect(asked).toBeGreaterThan(-1);
    expect(rig.sent.slice(asked + 1)).toEqual([]);
  });

  /** The doorway in a wall, as every committed door is, so nothing walks on past the trigger. */
  const walledDoor = { ...doorSector, blockers: [{ id: 'wall', x: 8, z: 12.05, width: 4, depth: 1, yaw: 0 }] };

  it("walks into a refused door's trigger without asking again, until a step has left it", () => {
    const rig = makeRig({ sector: walledDoor, entities: [self({ position: beforeDoor, facing: 30 })] });
    rig.steer(south);
    runTicks(rig, 4, 100);
    rig.predictor.releaseDoor(false);
    const held = rig.self().position;

    rig.steer(south);
    for (let time = 500; time <= 900; time += 100) rig.predictor.runTick(time);
    // Still leaning on it: one request, not one per round trip, and the step is taken.
    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
    expect(rig.self().position.z).toBeGreaterThan(held.z + 0.2);

    rig.steer(north);
    for (let time = 1000; time <= 1300; time += 100) rig.predictor.runTick(time);
    rig.steer(south);
    for (let time = 1400; time <= 1800; time += 100) rig.predictor.runTick(time);
    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(2);
  });

  it('asks for a door the player stands in after the report held back, and once while its answer is pending', () => {
    const rig = makeRig({ sector: walledDoor, entities: [self({ position: { x: 10, z: 11.6 } })] });
    rig.predictor.runTick(0);
    rig.session.entities.set('self', self({ position: { x: 10, z: 11.7 } }));
    const [door] = rig.world.doors;

    rig.predictor.useDoor(door!);
    rig.predictor.useDoor(door!);

    expect(rig.sent.slice(1)).toEqual([
      { tag: 'move', payload: expect.objectContaining({ x: 10, z: 11.7 }) },
      { tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } },
    ]);
  });

  it('asks for a door the player stands in with no report when none is held back', () => {
    const rig = makeRig({ sector: walledDoor, entities: [self({ position: { x: 10, z: 11.6 } })] });
    rig.predictor.runTick(0);

    rig.predictor.useDoor(rig.world.doors[0]!);

    expect(rig.sent.slice(1)).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } }]);
  });

  it('asks again for a refused door a walk enters once rearmed', () => {
    const rig = makeRig({ sector: walledDoor, entities: [self({ position: beforeDoor, facing: 30 })] });
    rig.steer(south);
    runTicks(rig, 4, 100);
    rig.predictor.releaseDoor(false);

    rig.predictor.rearmDoors();
    rig.predictor.walkTo({ x: 9.5, z: 11.7 });
    for (let time = 500; time <= 900; time += 100) rig.predictor.runTick(time);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(2);
  });

  /**
   * A path that walks through a trigger can leave the player standing in it, by a stop, a
   * correction, or another walk. A steer from there asks for the door only toward the doorway, while
   * one entering the trigger asks whichever way it heads.
   */
  it.each([
    ['steers out of a trigger it stands in without asking for the door', north, 0, { x: 10, z: 11.6 }],
    ['asks for the door it stands in front of on steering toward the doorway', south, 1, { x: 10, z: 11.6 }],
    ['asks for a door a steer enters at a glance, heading away from the doorway', { x: -0.9, z: 0.44 }, 1, { x: 9.4, z: 11.38 }],
  ])('%s', (_label, direction, asked, from) => {
    const rig = makeRig({ sector: walledDoor, entities: [self({ position: from })] });
    rig.steer(direction);

    runTicks(rig, 4, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(asked);
  });

  it('asks for nothing when a steer out of a trigger is stopped where it stands', () => {
    const boxedIn = { ...walledDoor, blockers: [...walledDoor.blockers, { id: 'beam', x: 8, z: 10.9, width: 4, depth: 0.35, yaw: 0 }] };
    const rig = makeRig({ sector: boxedIn, entities: [self({ position: { x: 10, z: 11.6 } })] });
    rig.steer(north);

    runTicks(rig, 4, 100);

    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toEqual([]);
  });

  it.each<[string, Partial<ClientEntity>]>([
    ['an NPC with something to offer', { id: 'npc:Meadow/pugnax', kind: 'npc', service: 'fighterMaster' }],
    ['a peer', { id: 'peer', kind: 'peer' }],
    ['a nightmare', { id: 'monster:1', kind: 'monster' }],
  ])('asks nothing of %s it walks into: acting on something is a click', (_label, entity) => {
    const rig = makeRig({ entities: [self(), clientEntity({ ...entity, position: along(UP_SCREEN, 0.61) })] });
    rig.steer(UP_SCREEN);

    runTicks(rig, 3, 100);

    expect(rig.sent.every((message) => message.tag === 'move')).toBe(true);
  });

  it('stops at the NPC rather than walking through it', () => {
    const npc = clientEntity({ id: 'npc:Meadow/wirt', kind: 'npc', name: 'Wirt', position: along(UP_SCREEN, 2 * SLIM) });
    const rig = makeRig({ entities: [self(), npc] });
    rig.steer(UP_SCREEN);

    runTicks(rig, 3, 16);

    expect(rig.self().position).toEqual(START);
  });
});

describe('a swing', () => {
  it('slows the player to its share of their pace while it lasts', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);
    rig.slowed = true;
    runTicks(rig, 1, 100);
    expectAt(rig.self().position, along(UP_SCREEN, 0.14));

    rig.slowed = false;
    runTicks(rig, 1, 100);
    expectAt(rig.self().position, along(UP_SCREEN, 0.34));
  });
});

describe('a drag, Brace, and a fall', () => {
  it('walks a player who drags a body whatever gait they ask for', () => {
    const rig = makeRig();
    rig.gait = 'run';
    rig.dragging = true;
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    expectAt(rig.self().position, along(UP_SCREEN, 0.1));
    expect(rig.sent.at(-1)).toMatchObject({ tag: 'move', payload: { gait: 'walk' } });
  });

  it('jogs a braced player who asks for a run', () => {
    const rig = makeRig();
    rig.gait = 'run';
    rig.effects = ['braced'];
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    expectAt(rig.self().position, along(UP_SCREEN, 0.2));
    expect(rig.sent.at(-1)).toMatchObject({ tag: 'move', payload: { gait: 'jog' } });
  });

  it('runs a braced player whose build holds Sure Step', () => {
    const rig = makeRig();
    rig.gait = 'run';
    rig.effects = ['braced'];
    rig.sureStepped = true;
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    expect(rig.sent.at(-1)).toMatchObject({ tag: 'move', payload: { gait: 'run' } });
  });

  it('neither moves nor reports while the player lies fallen, and the fall ends the walk', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 5));
    rig.fallen = true;
    rig.lookAt = toward(90);

    runTicks(rig, 5, 100);
    rig.fallen = false;
    runTicks(rig, 5, 100);

    expect(rig.self()).toMatchObject({ position: START });
    expect(rig.predictor.walk).toBeUndefined();
    expect(rig.moves()).toEqual([START]);
  });
});

describe('a channel holding the player still', () => {
  it('keeps the walk and its arrival, turning the player but moving them nowhere, and walks on to act once it lets go', () => {
    const rig = makeRig();
    const destination = along(UP_SCREEN, 2);
    let acted = 0;
    rig.predictor.walkTo(destination, { within: 0.5, act: () => (acted += 1) });
    rig.heldStill = true;
    rig.lookAt = toward(90);

    runTicks(rig, 5, 100);

    expect(rig.self()).toMatchObject({ position: START });
    expect(rig.self().facing).toBeCloseTo(90, 9);
    expect(rig.moves()).toEqual([START]);
    expect(rig.predictor.walk).toMatchObject({ kind: 'path', destination });
    expect(acted).toBe(0);

    rig.heldStill = false;
    tickUntilWalkEnds(rig, 100);

    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(0.5);
    expect(acted).toBe(1);
  });

  it('counts no stall while it holds, so a leg blocked once it lets go spends no re-plan at once', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 4));
    rig.predictor.runTick(0);
    // A walk whose every re-plan is spent: the next search due ends it.
    (rig.predictor.walk as { searches: number }).searches = 1 + PATH_FOLLOWING.maxReplans;
    rig.heldStill = true;
    for (let time = 100; time <= 1000; time += 100) rig.predictor.runTick(time);
    // A dreamer steps onto the leg, touching the player, so the next steps bring them no nearer.
    rig.session.entities.set('peer', clientEntity({ id: 'peer', kind: 'peer', position: along(UP_SCREEN, 0.6) }));

    rig.heldStill = false;
    rig.predictor.runTick(1050);
    rig.predictor.runTick(1100);

    expect(rig.self().position).toEqual(START);
    expect(rig.predictor.walk).toMatchObject({ kind: 'path' });
  });
});

describe('an arrival not yet ready', () => {
  it('walks on past where the player stands in range, and acts once it is ready', () => {
    const rig = makeRig();
    const destination = along(UP_SCREEN, 3);
    let acted = 0;
    rig.predictor.walkTo(destination, { within: 2, act: () => (acted += 1), ready: () => distance(rig.self().position, destination) <= 0.5 });

    tickUntilWalkEnds(rig, 100);

    expect(acted).toBe(1);
    expect(distance(rig.self().position, destination)).toBeLessThanOrEqual(0.5);
  });
});

describe('emission gates', () => {
  /**
   * A count, not a pattern match: this is the assertion that catches a tick emitting on every
   * frame. Over one second of 16 ms ticks a 10 Hz heartbeat produces the priming emit plus one
   * per interval; an ungated tick would produce 63.
   */
  it('reports the position at 10 Hz over a fixed interval', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);

    runTicks(rig, 62, 16);

    // t = 0 (first change, nothing throttling it yet), then every seventh tick: 112, 224, ... 896.
    expect(rig.moves()).toHaveLength(9);
    expect(POSITION_HEARTBEAT_INTERVAL_MS).toBe(100);
  });

  it('reports meters, the facing, the gait, and the placement revision last adopted, which a reset keeps', () => {
    const rig = makeRig();
    rig.predictor.adoptPlacement(3);
    rig.predictor.reset();
    rig.steer(UP_SCREEN);

    runTicks(rig, 1, 100);

    const report = rig.sent.at(-1);
    if (report?.tag !== 'move') throw new Error('expected a move');
    expect(report.payload).toEqual({ x: rig.self().position.x, z: rig.self().position.z, facing: rig.self().facing, gait: 'jog', placementRevision: 3 });
    expectAt(report.payload, along(UP_SCREEN, 0.2));
    expect(report.payload.facing).toBeCloseTo(215, 9);
  });

  /**
   * The facing threshold needs its own pair of assertions, because a count alone cannot
   * distinguish a 1-degree threshold from 0 or 10 unless the driven sequence happens to straddle
   * it. Both rigs are stationary so position and gait cannot be what changes.
   */
  it('does not emit for a sub-threshold facing change', () => {
    const rig = makeRig();
    rig.lookAt = toward(90);
    rig.predictor.runTick(0);
    const baseline = rig.sent.length;

    rig.lookAt = toward(90.5);
    rig.predictor.runTick(1000);

    // `angularDistance(90 -> 90.5)` is 0.5, at or under the threshold. Without this gate a
    // cursor jittering by fractions of a degree reports on every heartbeat.
    expect(rig.sent).toHaveLength(baseline);
  });

  it('emits exactly once for a super-threshold facing change', () => {
    const rig = makeRig();
    rig.lookAt = toward(90);
    rig.predictor.runTick(0);
    const baseline = rig.sent.length;

    rig.lookAt = toward(91.5);
    rig.predictor.runTick(1000);

    // `angularDistance(90 -> 91.5)` is 1.5, past the threshold.
    expect(rig.sent).toHaveLength(baseline + 1);
    expect(FACING_EMIT_THRESHOLD_DEGREES).toBe(1);
  });

  it('measures the facing delta across the 0/360 seam', () => {
    const rig = makeRig();
    rig.lookAt = toward(359.5);
    rig.predictor.runTick(0);
    const baseline = rig.sent.length;

    rig.lookAt = toward(0.5);
    rig.predictor.runTick(1000);

    // The real turn is 1 degree, not 359. A naive subtraction would report every seam crossing.
    expect(rig.sent).toHaveLength(baseline);
  });

  it('reports the final position after a throttled move rather than dropping it', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);

    // t = 112 is the first tick past the 100 ms interval, so the final tick here is an emit.
    runTicks(rig, 7, 16);

    // The last report is deliberately left unchanged while throttled, so the next tick past the
    // interval still sees the move as pending.
    expect(rig.moves().at(-1)).toEqual(rig.self().position);
  });
});

describe('a leap', () => {
  const ghostAt = (meters: number) => clientEntity({ id: 'monster:1', kind: 'monster', position: along(UP_SCREEN, meters) });

  it('heads for contact with the body at its own speed in place of the walk under way, and ends there, every report legal', () => {
    const ghost = ghostAt(3);
    const rig = makeRig({ entities: [self(), ghost] });
    rig.predictor.walkTo(along(DOWN_SCREEN, 5));
    rig.predictor.leapAt({ ...ghost.position, radius: ghost.radius }, 3, 6);
    // A steer asked for during the leap is dropped.
    rig.steer(DOWN_SCREEN);

    runTicks(rig, 2, 100);
    expectAt(rig.self().position, along(UP_SCREEN, 1.2));
    expect(rig.predictor.walk?.kind).toBe('leap');

    const ended = tickUntilWalkEnds(rig, 100);
    expect(ended).toBe(500);
    expectAt(rig.self().position, along(UP_SCREEN, 2.4));
    expectLegalReports(rig, START);
  });

  it('goes no further than the meters it is given toward a body further off', () => {
    const ghost = ghostAt(5);
    const rig = makeRig({ entities: [self(), ghost] });
    rig.predictor.leapAt({ ...ghost.position, radius: ghost.radius }, 3, 6);
    tickUntilWalkEnds(rig, 100);
    expectAt(rig.self().position, along(UP_SCREEN, 3));
  });

  it("covers Lunge's whole reach at its speed, standing at the leap's end at 750 ms and done on the tick after", () => {
    const ghost = ghostAt(10);
    const rig = makeRig({ entities: [self(), ghost] });
    rig.predictor.leapAt({ ...ghost.position, radius: ghost.radius }, ABILITIES.lunge.range, ABILITIES.lunge.does.metersPerSecond);
    runTicks(rig, 15, 50);
    expectAt(rig.self().position, along(UP_SCREEN, 6));
    expect(rig.predictor.walk?.kind).toBe('leap');
    runTicks(rig, 1, 50);
    expect(rig.predictor.walk).toBeUndefined();
    expectLegalReports(rig, START);
  });

  it('tells the scene of the leap on each tick it moves the player, none while held still, and where it ends as it arrives', () => {
    const ghost = ghostAt(3);
    const rig = makeRig({ entities: [self(), ghost] });
    rig.predictor.leapAt({ ...ghost.position, radius: ghost.radius }, 3, 6);
    rig.heldStill = true;
    runTicks(rig, 3, 100);
    expect(rig.leaps).toEqual([]);

    rig.heldStill = false;
    tickUntilWalkEnds(rig, 100);
    const ended = rig.leaps.at(-1);
    const underWay = rig.leaps.slice(0, -1).map((leap) => (leap.kind === 'underWay' ? leap.left : undefined));
    expect(underWay.map((left) => left?.toFixed(9))).toEqual([1.8, 1.2, 0.6, 0].map((left) => left.toFixed(9)));
    expect(ended?.kind).toBe('ended');
    expectAt(ended?.kind === 'ended' ? ended.at : START, along(UP_SCREEN, 2.4));
  });

  it.each([
    { by: 'a walk', end: (rig: Rig) => rig.predictor.walkTo(along(DOWN_SCREEN, 5)) },
    { by: 'a correction', end: (rig: Rig) => rig.predictor.correct(START) },
  ])('tells the scene the leap ended where the player stood as $by replaced it', ({ end }) => {
    const ghost = ghostAt(5);
    const rig = makeRig({ entities: [self(), ghost] });
    rig.predictor.leapAt({ ...ghost.position, radius: ghost.radius }, 3, 6);
    runTicks(rig, 2, 100);
    end(rig);
    runTicks(rig, 2, 100);

    const ended = rig.leaps.filter((leap) => leap.kind === 'ended');
    expect(ended).toHaveLength(1);
    expectAt(ended[0]!.kind === 'ended' ? ended[0]!.at : START, along(UP_SCREEN, 1.2));
    expect(rig.leaps.at(-1)).toBe(ended[0]);
  });
});

describe('autorun', () => {
  const EAST = { x: 1, z: 0 };

  it('heads on along its heading at the gait Run gives, in place of the walk under way', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(DOWN_SCREEN, 5));
    rig.predictor.autorun(90);

    runTicks(rig, 2, 100);
    expectAt(rig.self().position, along(EAST, 0.4));
    expect(rig.self().facing).toBe(90);
    rig.gait = 'run';
    runTicks(rig, 1, 100);
    expectAt(rig.self().position, along(EAST, 0.7));
    expect(rig.predictor.walk).toEqual({ kind: 'autorun', heading: 90 });
    expectLegalReports(rig, START);
  });

  describe('at a wall', () => {
    /** The most ticks of 50 ms at a run that autorun gets nowhere for and goes on. */
    const STALL_TICKS = Math.ceil(AUTORUN_STALL.meters / (gaitMetersPerSecond('run') * 0.05)) - 1;
    const westWall = { id: 'west-wall', x: 8.7, z: 5, width: 1, depth: 10, yaw: 0 };
    /** The player at the wall, running at it along `heading`. */
    const running = (heading: number): Rig => {
      const rig = makeRig({ sector: { blockers: [westWall] }, entities: [self({ position: { x: 10.01, z: 14 } })] });
      rig.gait = 'run';
      rig.predictor.autorun(heading);
      return rig;
    };

    it('slides on along one it meets at a slant', () => {
      const rig = running(245);
      runTicks(rig, 40, 50);
      expect(rig.self().position.z).toBeLessThan(11.6);
      expect(rig.predictor.walk?.kind).toBe('autorun');
    });

    it.each<[Gait, number, number]>([
      ['run', 270, 650],
      ['run', 267, 650],
      ['jog', 270, 950],
    ])('ends at one it meets head-on or nearly so, at a %s along %i°, once it has got nowhere for over %i ms', (gait, heading, stalledMs) => {
      const rig = running(heading);
      rig.gait = gait;
      runTicks(rig, stalledMs / 50, 50);
      expect(rig.predictor.walk?.kind).toBe('autorun');
      runTicks(rig, 2, 50);
      expect(rig.predictor.walk).toBeUndefined();
      expect(distance(rig.self().position, { x: 10, z: 14 })).toBeLessThan(0.2);
    });

    it('counts none of the time it was held still', () => {
      const rig = running(270);
      runTicks(rig, STALL_TICKS - 1, 50);
      rig.heldStill = true;
      runTicks(rig, 40, 50);
      rig.heldStill = false;
      runTicks(rig, 1, 50);
      expect(rig.predictor.walk?.kind).toBe('autorun');
      runTicks(rig, 2, 50);
      expect(rig.predictor.walk).toBeUndefined();
    });
  });

  it.each<[Gait, string, number | undefined]>([
    ['run', '', undefined],
    ['jog', '', undefined],
    ['run', ', backing away from what they face', 270],
    ['jog', ', backing away from what they face', 270],
  ])('slips round a dreamer it meets nearly in the middle, at a %s%s', (gait, _, facing) => {
    const rig = makeRig({ entities: [self(), clientEntity({ id: 'peer', kind: 'peer', position: { x: 12, z: 10.005 } })] });
    rig.gait = gait;
    rig.lookAt = facing === undefined ? undefined : toward(facing, { x: START.x - 50, z: START.z });
    rig.predictor.autorun(90);
    runTicks(rig, facing === undefined ? 250 : 400, 16);
    expect(rig.self().position.x).toBeGreaterThan(13);
    expect(rig.predictor.walk?.kind).toBe('autorun');
  });
});

describe('a flush', () => {
  it('sends the report the heartbeat holds back at once, so a useAbility sent between two heartbeats arrives after the final move', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);
    // t = 0 reports, and the ticks at 16 and 32 are held back by the heartbeat.
    runTicks(rig, 2, 16);
    expect(rig.moves().at(-1)).not.toEqual(rig.self().position);

    rig.predictor.flush();
    rig.sent.push({ tag: 'useAbility', payload: { abilityId: 'brace' } });

    const last = rig.sent.at(-2);
    if (last?.tag !== 'move') throw new Error('expected a move ahead of the request');
    expect(last.payload).toEqual({ x: rig.self().position.x, z: rig.self().position.z, facing: rig.self().facing, gait: 'jog', placementRevision: 0 });
    expectLegalReports(rig, START);
  });

  it('sends nothing when the last report already holds where the player stands', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);
    runTicks(rig, 2, 16);
    rig.predictor.flush();
    const sent = rig.sent.length;
    rig.predictor.flush();
    expect(rig.sent).toHaveLength(sent);
  });
});

describe('waypoint reports', () => {
  /**
   * A box whose south-west corner the player slides round: a steer screen-up (heading 215) glides
   * the player west under the box's south face and turns north once past the corner.
   */
  const box = { id: 'box', x: 9, z: 8, width: 3, depth: 1, yaw: 0 };
  const start = { x: 9.4, z: 9.2 };

  function slideRoundCorner(frameMs: number): { rig: Rig; reports: Point[] } {
    const rig = makeRig({ sector: { blockers: [box] }, entities: [self({ position: start })] });
    rig.gait = 'run';
    rig.steer(UP_SCREEN);
    runTicks(rig, Math.ceil(1000 / frameMs), frameMs);
    // The slide really went round the corner, to the box's west side.
    expect(rig.self().position.x).toBeLessThan(box.x);
    expect(rig.self().position.z).toBeLessThan(box.z + box.depth);
    return { rig, reports: [start, ...rig.moves()] };
  }

  it.each([16, 50, 99, 150])('reports a corner slide so that every report is a legal move from the last, at %i ms frames', (frameMs) => {
    const { rig } = slideRoundCorner(frameMs);

    expectLegalReports(rig, start);
  });

  /**
   * At 99 ms a frame the heartbeat fires every second frame, which puts more than half a meter
   * between two timed reports: the straight line between them cuts inside the rounded corner.
   */
  it.each([99, 150])('reports the position before the corner when the next beat alone would cut it, at %i ms frames', (frameMs) => {
    const { rig, reports } = slideRoundCorner(frameMs);

    // A waypoint goes out on the tick that needed it, ahead of that tick's own heartbeat.
    const waypoints = rig.moveTimes.flatMap((time, index) => (rig.moveTimes[index + 1] === time ? [index + 1] : []));
    expect(waypoints.length).toBeGreaterThan(0);
    for (const index of waypoints) {
      expect(isLegalMove(rig.world.collision, reports[index - 1]!, reports[index + 1]!, SLIM, []), `skipping report ${index}`).toBe(false);
    }
  });

  /**
   * The same slide round a body instead of a corner: an NPC north of the player, which the player
   * glides west along and passes on its west side. Nothing but the NPC stands between two timed
   * reports, and the server refuses a report whose line from the last one cuts through it.
   */
  it.each([16, 50, 99, 150])('reports a slide round an NPC so that every report is a legal move from the last, at %i ms frames', (frameMs) => {
    const npc = clientEntity({ id: 'npc:Meadow/wirt', kind: 'npc', position: { x: START.x - 0.1, z: START.z - 0.6 } });
    const rig = makeRig({ entities: [self(), npc] });
    rig.gait = 'run';
    rig.steer(UP_SCREEN);

    runTicks(rig, Math.ceil(1000 / frameMs), frameMs);

    // The player ran into the NPC and came out on its far side.
    expect(rig.self().position.x).toBeLessThan(npc.position.x - 2 * SLIM);
    expect(rig.self().position.z).toBeLessThan(npc.position.z);
    expectLegalReports(rig, START, [{ x: npc.position.x, z: npc.position.z, radius: SLIM }]);
  });
});

describe('the input gate', () => {
  it.each<[string, (rig: Rig) => void]>([
    ['an overlay is presented', (rig) => (rig.session.presentedOverlay = { kind: 'gameMenu' })],
    ['the connection is not attached', (rig) => (rig.session.connectionState = 'awaitingEnterSpace')],
    ['the loading cover is up', (rig) => (rig.session.loadingCovered = true)],
  ])('ends the walk when %s', (_label, close) => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 5));
    runTicks(rig, 2, 100);
    const stopped = rig.self().position;

    close(rig);
    rig.predictor.runTick(300);
    rig.session.presentedOverlay = undefined;
    rig.session.connectionState = 'attached';
    rig.session.loadingCovered = false;
    rig.predictor.runTick(400);

    expect(rig.predictor.walk).toBeUndefined();
    expect(rig.self().position).toEqual(stopped);
  });

  it('is open while attached with no overlay', () => {
    const rig = makeRig();

    expect(rig.predictor.gateIsOpen()).toBe(true);
    rig.session.presentedOverlay = { kind: 'gameMenu' };
    expect(rig.predictor.gateIsOpen()).toBe(false);
  });
});

describe('correction', () => {
  it('snaps to the corrected position, measures the next report from it, and ends the walk', () => {
    const rig = makeRig();
    rig.predictor.walkTo(along(UP_SCREEN, 5));
    rig.predictor.runTick(0);
    rig.predictor.runTick(100);
    const baseline = rig.sent.length;

    rig.predictor.correct({ x: 4, z: 4 });
    rig.predictor.runTick(1000);

    expect(rig.self().position).toEqual({ x: 4, z: 4 });
    expect(rig.predictor.walk).toBeUndefined();
    // The server already holds this position, so standing on it is nothing to report.
    expect(rig.sent).toHaveLength(baseline);
  });
});

describe('reset', () => {
  it('drops the tick clock and the last report', () => {
    const rig = makeRig();
    rig.steer(UP_SCREEN);
    runTicks(rig, 4, 16);
    const before = rig.self().position;
    const reports = rig.moves().length;

    rig.predictor.reset();
    rig.predictor.runTick(1000);

    // A stale tick timestamp would move the player on the first tick back; a stale report would
    // leave the server not hearing from the client until something changed.
    expect(rig.self().position).toEqual(before);
    expect(rig.moves()).toHaveLength(reports + 1);
  });
});
