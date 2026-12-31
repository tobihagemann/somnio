import { describe, expect, it, vi } from 'vitest';
import {
  ConnectionController,
  FINGER_HOLD_MS,
  GameplaySession,
  HOLD_TO_STEER_MS,
  PATH_FOLLOWING,
  REMOTE_INTERPOLATION_SECONDS,
  chatLineCategory,
  compassPoint,
  noopRenderSurface,
  parseChatInput,
} from '@/client';
import type { ClientDoor, ClientEntity, PathTaken, QuestNews, Refusal, SpeechBubbleRequest, TargetMark, Walk } from '@/client';
import { GameplayTransport } from '@/transport';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { carrying, inventoryFrame, item, setOf } from './helpers/inventory';
import { clientEntity, enterSpaceFrame, entityFrame, makeDoor, progressionFrame, sectorFrame } from './helpers/worldFixture';
import {
  ABILITIES,
  FOLLOW_COOLDOWN_SECONDS,
  NO_STATS,
  PICKUP_REACH,
  PUSH_COOLDOWN_SECONDS,
  QUEST_IDS,
  QUEST_OFFER_SECONDS,
  SEAT_TOLERANCE,
  SOMNIO_CONSTANTS,
  SPEECH_PACE,
  barMessage,
  bountyIdOf,
  bundledModelRegistry,
  bundledSoundRegistry,
  chestMessage,
  distance,
  doorContains,
  entryNearest,
  fullPools,
  gaitMetersPerSecond,
  headingFromVector,
  inReach,
  itemMessage,
  metersFrom,
  pointAhead,
  quest,
  reachDistance,
  samePlacement,
  sameSeat,
  seatOf,
  turnInExperience,
} from '@somnio/core';
import type { AbilityId, CueId, ItemInstance, ModelRegistry, PlacedSeat, Point, QuestMarker, Sector } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, bountyId, encodeBase64 } from '@somnio/protocol';
import type { Blocker, BountyMessage, LootContentsMessage, Posture, RaisingState, Service, SomnioMessage, Spec, TradeMessage } from '@somnio/protocol';
import type * as Lands from '../../core/src/lands.ts';

/** A land of the year that Memor keeps, which the committed land table does not hold yet. */
vi.mock('../../core/src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => (sector === 'Barrow' ? 'npc:Graveyard/memor' : undefined),
}));

/**
 * The gameplay half of the client.
 *
 * The self/remote split of the position frames and the door latch are the places a slip stays
 * invisible until a player notices rubber-banding or lands in the wrong space, which is why they
 * are pinned here.
 */

const FULL = fullPools(NO_STATS);
const EQUIP_SOUNDS = bundledSoundRegistry().equip;
const MOONSTONE_IN_HAND = inventoryFrame(carrying({ worn: [item('moonstone')] }));
const MOONSTONE_PUT_AWAY = inventoryFrame(carrying({ bag: [item('moonstone')] }));
/** A Fighter who has learned Brace and Lunge. */
const FIGHTER_KIT = progressionFrame('fighter', { strike: 2, guard: 1, brace: 1, lunge: 2 });
/** A Healer who has learned Deep Mend and Renewal. */
const HEALER_KIT = progressionFrame('healer', { touch: 2, 'deep-mend': 1, renewal: 1 });

interface Rig {
  session: GameplaySession;
  controller: ConnectionController;
  sent: SomnioMessage[];
  /** Every `updatePosition` call. */
  positions: { id: string; x: number; z: number }[];
  gaits: { id: string; gait: string }[];
  /** Every `showSelection` call's entity. */
  selections: (string | undefined)[];
  /** Every `showSelection` call's mark, in step with `selections`. */
  selectionMarks: TargetMark[];
  /** Every `showQueue` call. */
  queues: (readonly string[])[];
  /** Every `showPickupQueue` call. */
  pickupQueues: (readonly string[])[];
  /** Every `showPickupQueue` call's `headMarked`, in step with `pickupQueues`. */
  pickupHeadMarks: boolean[];
  /** Every effect the scene is asked to show, as the call's name followed by its arguments. */
  shown: unknown[][];
  /** Every `showQuestMarkers` call. */
  questMarkers: ReadonlyMap<string, QuestMarker>[];
  /** Every `showSpeechBubble` call. */
  bubbles: SpeechBubbleRequest[];
  /** Every `showPressMarker` and `liftPressMarker` call, by name. */
  pressMarks: [string, { x: number; z: number }?][];
  /** Whether the scene says it still draws the player's own body posed or standing up out of a pose. */
  drawnPosed: boolean;
  /** Whether the scene says the player's own body plays a gesture. */
  drawnGesturing: boolean;
  /** Whether the scene says it still draws the player's own body swapped or pushed. */
  drawnMoving: boolean;
  /** Every `showMove` and `easeFromDrawn` call, by name. */
  moveDraws: unknown[][];
  /** What the scene answers a bubble with: whether it pinned it at the edge. */
  pinsBubbles: boolean;
  /** The clock remote reports are stamped with. */
  now: number;
  /** The wall clock the world clock runs on, in epoch milliseconds. */
  wallNow: number;
}

function makeRig({
  registry = TEST_REGISTRY,
  standings = [],
  lives = [],
  ...options
}: { coarsePointer?: boolean; registry?: ModelRegistry; standings?: ReadonlyMap<string, string>[]; lives?: boolean[] } = {}): Rig {
  const { factory } = fakeSocketFactory();
  const sent: SomnioMessage[] = [];
  const positions: Rig['positions'] = [];
  const gaits: Rig['gaits'] = [];
  const selections: Rig['selections'] = [];
  const selectionMarks: Rig['selectionMarks'] = [];
  const queues: Rig['queues'] = [];
  const pickupQueues: Rig['pickupQueues'] = [];
  const pickupHeadMarks: Rig['pickupHeadMarks'] = [];
  const shown: Rig['shown'] = [];
  const questMarkers: Rig['questMarkers'] = [];
  const bubbles: Rig['bubbles'] = [];
  const pressMarks: Rig['pressMarks'] = [];
  const moveDraws: Rig['moveDraws'] = [];

  const controller = new ConnectionController({
    transport: new GameplayTransport(factory),
    resolveURL: () => 'ws://test/ws',
    registry,
    wallNow: () => rig.wallNow,
    renderSurface: {
      ...noopRenderSurface,
      updatePosition: (id, position) => positions.push({ id, x: position.x, z: position.z }),
      updateGait: (id, gait) => gaits.push({ id, gait }),
      showSelection: (id, mark) => {
        selections.push(id);
        selectionMarks.push(mark);
      },
      showQueue: (queued) => queues.push([...queued]),
      showPickupQueue: (lootIds, headMarked) => {
        pickupQueues.push([...lootIds]);
        pickupHeadMarks.push(headMarked);
      },
      showBlow: (...blow) => shown.push(['showBlow', ...blow]),
      showBlowFlung: (...flung) => shown.push(['showBlowFlung', ...flung]),
      showRaising: (...raising) => shown.push(['showRaising', ...raising]),
      showMend: (...mend) => shown.push(['showMend', ...mend]),
      showLanded: (...landed) => shown.push(['showLanded', ...landed]),
      showHealthLow: () => shown.push(['showHealthLow']),
      showPoolOfLight: (...pool) => shown.push(['showPoolOfLight', ...pool]),
      showNotice: (...notice) => shown.push(['showNotice', ...notice]),
      showFight: (...fight) => shown.push(['showFight', ...fight]),
      showBudOutcome: (...outcome) => shown.push(['showBudOutcome', ...outcome]),
      showBossMoment: (...moment) => shown.push(['showBossMoment', ...moment]),
      showFirework: (...firework) => shown.push(['showFirework', ...firework]),
      showSensed: (...sensed) => shown.push(['showSensed', ...sensed]),
      showQuestMarkers: (markers) => questMarkers.push(markers),
      showThings: (things, live = false) => {
        standings.push(things);
        lives.push(live);
      },
      showLoot: (...loot) => shown.push(['showLoot', ...loot]),
      removeLoot: (...loot) => shown.push(['removeLoot', ...loot]),
      showRefusal: (...refusal) => shown.push(['showRefusal', ...refusal]),
      showAbility: (...ability) => shown.push(['showAbility', ...ability]),
      showEffects: (...effects) => shown.push(['showEffects', ...effects]),
      showEmote: (...emote) => shown.push(['showEmote', ...emote]),
      drawnPosed: (id) => id === 'self' && rig.drawnPosed,
      gesturing: (id) => id === 'self' && rig.drawnGesturing,
      drawnMoving: (id) => id === 'self' && rig.drawnMoving,
      showMove: (...move) => moveDraws.push(['showMove', ...move]),
      easeFromDrawn: (...ease) => moveDraws.push(['easeFromDrawn', ...ease]),
      updateCondition: (...condition) => shown.push(['updateCondition', ...condition]),
      showPressMarker: (point) => pressMarks.push(['show', point]),
      liftPressMarker: () => pressMarks.push(['lift']),
      showSpeechBubble: (request) => {
        bubbles.push(request);
        return rig.pinsBubbles;
      },
    },
  });

  const rig: Rig = {
    session: undefined as unknown as GameplaySession,
    controller,
    sent,
    positions,
    gaits,
    selections,
    selectionMarks,
    queues,
    pickupQueues,
    pickupHeadMarks,
    shown,
    questMarkers,
    bubbles,
    pressMarks,
    moveDraws,
    drawnPosed: false,
    drawnGesturing: false,
    drawnMoving: false,
    pinsBubbles: false,
    now: 0,
    wallNow: 0,
  };
  rig.session = new GameplaySession({
    controller,
    send: (message) => sent.push(message),
    equipSounds: EQUIP_SOUNDS,
    ...options,
    measureText: (line) => line.length * 6,
    now: () => rig.now,
  });
  return rig;
}

/** A `raising` snapshot of the raise on `targetId`, held by `healerIds`. */
function raisingFrame(targetId: string, healerIds: string[], state: RaisingState, progress = 0, seconds = state === 'holding' ? 6 : 0): SomnioMessage {
  return { tag: 'raising', payload: { targetId, healerIds, state, progress, seconds } };
}

/** Five meters from (10, 10) toward the top of the screen, heading 215. */
const UP_SCREEN = { x: 10 - 5 * Math.sin((35 * Math.PI) / 180), z: 10 - 5 * Math.cos((35 * Math.PI) / 180) };

/** Ticks every 50 ms from `fromMs`, until `done` or `toMs`, and answers the time it stopped at. */
function tickUntil(rig: Rig, fromMs: number, toMs: number, done: () => boolean): number {
  let time = fromMs;
  for (; time <= toMs && !done(); time += 50) rig.session.runTick(time);
  return time;
}

/** A player at (10, 10) with full pools, a nightmare (`monster:1`) 6 m east, an NPC (`npc:Meadow/guard`) 6 m south, and Bren 6 m west. */
function meadowOfBodies(options: { coarsePointer?: boolean } = {}): Rig {
  const rig = makeRig(options);
  rig.controller.dispatch(enterSpaceFrame());
  rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
  rig.controller.dispatch(entityFrame());
  rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 16, z: 10 }));
  rig.controller.dispatch(entityFrame({ id: 'npc:Meadow/guard', kind: 'npc', name: 'Guard', x: 10, z: 16 }));
  rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 4, z: 10 }));
  rig.controller.dispatch({ tag: 'energy', payload: FULL });
  return rig;
}

/** A tap on the ground at `point`: pressed there and let go at once. */
function tapGround(rig: Rig, point: { x: number; z: number }, timeMs = 0): void {
  rig.session.pressGround(point, timeMs);
  rig.session.release(point);
}

/**
 * The report the tick a walk stops on sends: where the player stands, at the standing gait, which differs
 * from the run they walked at. It has no length, so the server takes it as a turn on the spot.
 */
function stopReport(rig: Rig): SomnioMessage {
  return { tag: 'move', payload: expect.objectContaining({ ...rig.controller.entities.get('self')!.position, gait: 'jog' }) };
}

/** A player with full pools who tapped into the trigger of a meadow's door at (10, 12) and stands there, waiting for the server's answer. */
function waitingOnDoor(): Rig {
  const rig = makeRig();
  rig.controller.dispatch(enterSpaceFrame());
  rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' }))));
  rig.controller.dispatch(entityFrame({ x: 9.5, z: 11 }));
  rig.controller.dispatch({ tag: 'energy', payload: FULL });
  tapGround(rig, { x: 9.5, z: 11.8 });
  tickUntil(rig, 0, 2000, () => rig.session.predictor.walk === undefined);
  expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
  expect(rig.session.predictor.doorPending).toBe(true);
  return rig;
}

function attach(rig: Rig, entities: readonly ClientEntity[]): void {
  for (const each of entities) rig.controller.entities.set(each.id, each);
  rig.controller.selfId = 'self';
  rig.controller.connectionState = 'attached';
}

describe('remote moves', () => {
  /**
   * Every remote entity arrives in the same batch, so one cadence serves them all. A separate,
   * longer glide for one kind would leave it trailing its reported position.
   */
  it.each(['peer', 'npc', 'monster'] as const)('glides a %s to its reported position over one batch interval', (kind) => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'other', kind, position: { x: 2, z: 2 } })]);

    rig.now = 1000;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 3, z: 2, facing: 90, gait: 'run' }] } });

    // The record keeps the drawn position until a tick samples the glide.
    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 2, z: 2 });
    rig.session.runTick(1000 + (REMOTE_INTERPOLATION_SECONDS * 1000) / 2);
    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 2.5, z: 2 });
    rig.session.runTick(1000 + REMOTE_INTERPOLATION_SECONDS * 1000);
    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 3, z: 2 });
    expect(rig.positions.filter((write) => write.id === 'other').at(-1)).toEqual({ id: 'other', x: 3, z: 2 });
    expect(REMOTE_INTERPOLATION_SECONDS).toBe(0.1);
  });

  it('takes the facing and gait at once', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'other', kind: 'peer' })]);

    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 3, z: 2, facing: 450, gait: 'run' }] } });

    expect(rig.controller.entities.get('other')).toMatchObject({ facing: 90, gait: 'run' });
    expect(rig.gaits).toEqual([{ id: 'other', gait: 'run' }]);
  });

  it('starts a new glide from where the entity is drawn, not from its last target', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'other', kind: 'peer', position: { x: 2, z: 2 } })]);
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 3, z: 2, facing: 0, gait: 'jog' }] } });
    rig.session.runTick(50);

    rig.now = 50;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 2.5, z: 4, facing: 0, gait: 'jog' }] } });
    rig.session.runTick(100);

    // Halfway from (2.5, 2), where it stood on screen. From (3, 2) it would jump sideways first.
    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 2.5, z: 3 });
  });

  it('starts a new glide from where the last one reached when no tick drew it, as in a hidden tab', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'other', kind: 'peer', position: { x: 2, z: 2 } })]);
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 3, z: 2, facing: 0, gait: 'jog' }] } });

    rig.now = 1000;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 6, z: 2, facing: 0, gait: 'jog' }] } });
    rig.session.runTick(1000 + (REMOTE_INTERPOLATION_SECONDS * 1000) / 2);

    // Halfway from (3, 2), where the first glide ended. From (2, 2), the last drawn spot, it would be (4, 2).
    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 4.5, z: 2 });
  });

  it('drops the glide when the entity is placed again', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'other', kind: 'peer', position: { x: 2, z: 2 } })]);
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'other', x: 3, z: 2, facing: 0, gait: 'jog' }] } });

    rig.controller.dispatch(entityFrame({ id: 'other', x: 8, z: 8 }));
    rig.session.runTick(100);

    expect(rig.controller.entities.get('other')?.position).toEqual({ x: 8, z: 8 });
  });

  it('ignores a move for the local player and for an entity it does not know', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.controller.dispatch({
      tag: 'moves',
      payload: {
        moves: [
          { id: 'self', x: 1, z: 1, facing: 0, gait: 'jog' },
          { id: 'stranger', x: 1, z: 1, facing: 0, gait: 'jog' },
        ],
      },
    });
    rig.session.runTick(100);

    // The local player is predicted; the server's only word on its position is `correction`.
    expect(rig.controller.entities.get('self')?.position).toEqual({ x: 10, z: 10 });
    expect(rig.gaits.filter((write) => write.id === 'stranger')).toEqual([]);
  });
});

describe('correction', () => {
  /**
   * Written directly, never glided: the predictor writes this node every frame and also drives
   * the camera, so an interpolation would fight it and de-center the view.
   */
  it('snaps the local player to the last accepted position', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.controller.dispatch({ tag: 'correction', payload: { x: 4, z: 5 } });

    expect(rig.controller.entities.get('self')?.position).toEqual({ x: 4, z: 5 });
    expect(rig.positions).toEqual([{ id: 'self', x: 4, z: 5 }]);
  });
});

describe('walking', () => {
  /** Joins an empty meadow standing at (10, 10), facing south. */
  function standing(options: { coarsePointer?: boolean } = {}): {
    rig: Rig;
    ticks: (fromMs: number, toMs: number) => void;
    at: () => { x: number; z: number };
  } {
    const rig = makeRig(options);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return {
      rig,
      ticks: (fromMs, toMs) => {
        for (let time = fromMs; time <= toMs; time += 50) rig.session.runTick(time);
      },
      at: () => rig.controller.entities.get('self')!.position,
    };
  }

  const near = (a: { x: number; z: number }, b: { x: number; z: number }): boolean => Math.hypot(a.x - b.x, a.z - b.z) <= PATH_FOLLOWING.arrivalMeters;

  /** A finger never lifts exactly where it landed, so a tap goes where it was meant. */
  it('walks to where a tap on the ground landed, not where it lets go', () => {
    const { rig, ticks, at } = standing();

    rig.session.pressGround({ x: 12, z: 10 }, 0);
    ticks(0, 100);
    expect(at()).toEqual({ x: 10, z: 10 });
    rig.session.release({ x: 12, z: 11 });
    ticks(150, 3000);

    expect(near(at(), { x: 12, z: 10 })).toBe(true);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it('steers at once a press that moved too far to be a tap, and walks on to where it lets go', () => {
    const { rig, ticks } = standing();

    rig.session.pressGround({ x: 14, z: 10 }, 0);
    rig.session.moveHold({ x: 14, z: 12 });
    rig.session.steer();
    ticks(0, 50);
    expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 14, z: 12 } });

    rig.session.release({ x: 13, z: 12 });
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 13, z: 12 } });
  });

  it('steers toward the ground under a press held past the hold, and walks on to where it lets go', () => {
    const { rig, ticks, at } = standing();

    rig.session.pressGround({ x: 14, z: 10 }, 0);
    ticks(0, HOLD_TO_STEER_MS - 50);
    expect(rig.session.predictor.walk).toBeUndefined();
    ticks(HOLD_TO_STEER_MS, 600);
    expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 14, z: 10 } });
    expect(at().x).toBeGreaterThan(10);
    expect(at().z).toBeCloseTo(10, 9);

    rig.session.moveHold({ x: 12, z: 14 });
    ticks(650, 700);
    expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 12, z: 14 } });

    rig.session.release({ x: 11, z: 13 });
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 11, z: 13 } });
    ticks(750, 4000);
    expect(near(at(), { x: 11, z: 13 })).toBe(true);
  });

  it('drops a ring where a tap lands and keeps it there until the walk arrives', () => {
    const { rig, ticks, at } = standing();

    tapGround(rig, { x: 12, z: 10 });
    ticks(0, 100);
    expect(rig.pressMarks).toEqual([['show', { x: 12, z: 10 }]]);

    ticks(150, 3000);
    expect(near(at(), { x: 12, z: 10 })).toBe(true);
    expect(rig.pressMarks).toEqual([['show', { x: 12, z: 10 }], ['lift']]);
  });

  it('moves the ring with a steer, keeps it where the steer lets go, and lifts it as the next press drops its own', () => {
    const { rig, ticks } = standing();

    rig.session.pressGround({ x: 14, z: 10 }, 1000);
    rig.session.moveHold({ x: 14, z: 11 });
    ticks(1000 + HOLD_TO_STEER_MS, 1000 + HOLD_TO_STEER_MS);
    rig.session.moveHold({ x: 14, z: 12 });
    rig.session.release({ x: 13, z: 12 });
    ticks(1250, 1300);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 13, z: 12 } });
    expect(rig.pressMarks).toEqual([
      ['show', { x: 14, z: 10 }],
      ['show', { x: 14, z: 12 }],
      ['show', { x: 13, z: 12 }],
    ]);

    rig.pressMarks.length = 0;
    rig.session.pressGround({ x: 8, z: 10 }, 1350);
    expect(rig.pressMarks).toEqual([['lift'], ['show', { x: 8, z: 10 }]]);
  });

  it('keeps the ring of a walk along a path that a let-go leaves running', () => {
    const { rig, ticks } = standing();
    tapGround(rig, { x: 14, z: 10 });

    rig.session.letGo();
    ticks(0, 100);

    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });
    expect(rig.pressMarks).toEqual([['show', { x: 14, z: 10 }]]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['a fall', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ['a correction', (rig) => rig.controller.dispatch({ tag: 'correction', payload: { x: 10, z: 10 } })],
    ['an overlay closing the gate', (rig) => (rig.controller.presentedOverlay = { kind: 'gameMenu' })],
    ['a new space', (rig) => rig.controller.dispatch(enterSpaceFrame('Hall'))],
  ])('lifts the ring at the destination when the walk ends at %s', (_label, end) => {
    const { rig, ticks } = standing();
    tapGround(rig, { x: 14, z: 10 });
    ticks(0, 100);

    end(rig);
    ticks(150, 150);

    expect(rig.pressMarks).toEqual([['show', { x: 14, z: 10 }], ['lift']]);
  });

  it('lifts the ring at the destination when the path gives up', () => {
    const rig = makeRig();
    // No sector has arrived, so no search finds a way.
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    tapGround(rig, { x: 14, z: 10 });

    const giveUpMs = (PATH_FOLLOWING.maxReplans + 2) * PATH_FOLLOWING.retryMs;
    for (let time = 0; time <= giveUpMs && rig.session.predictor.walk !== undefined; time += 50) rig.session.runTick(time);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(rig.pressMarks).toEqual([['show', { x: 14, z: 10 }], ['lift']]);
  });

  it('drops a ring where a press lands and lifts it when the press ends without a walk', () => {
    const { rig } = standing();

    rig.session.pressGround({ x: 14, z: 10 }, 2000);
    rig.session.letGo();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 10, z: 6 }));
    rig.session.selectEntity('monster:1');
    rig.session.release({ x: 10, z: 6 });
    expect(rig.pressMarks).toEqual([['show', { x: 14, z: 10 }], ['lift']]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['the chat input takes focus', (rig) => rig.controller.setChatInputFocused(true)],
    ['the page loses the pointer', (rig) => rig.session.handleVisibilityLoss()],
    ['the pointer is lost', (rig) => rig.session.letGo()],
  ])('lets go of a steer when %s, and does not take it up again', (_label, lose) => {
    const { rig, ticks, at } = standing();
    rig.session.pressGround({ x: 14, z: 10 }, 0);
    ticks(0, 400);

    lose(rig);
    rig.controller.setChatInputFocused(false);
    const stopped = at();
    ticks(450, 1000);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(at()).toEqual(stopped);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['the chat input takes focus', (rig) => rig.controller.setChatInputFocused(true)],
    ['the page loses the pointer', (rig) => rig.session.handleVisibilityLoss()],
    ['the pointer is lost', (rig) => rig.session.letGo()],
  ])('walks on along a path when %s', (_label, lose) => {
    const { rig, ticks, at } = standing();
    tapGround(rig, { x: 14, z: 10 });
    ticks(0, 300);

    lose(rig);
    ticks(350, 3000);

    expect(at().x).toBeCloseTo(14, 1);
  });

  it('uses an ability after the move the heartbeat held back, since the server judges it where the player stands', () => {
    const { rig, ticks, at } = standing();
    rig.controller.dispatch(FIGHTER_KIT);
    tapGround(rig, { x: 14, z: 10 });
    ticks(0, 50);
    rig.session.runTick(75);

    rig.session.useAbility('brace');

    expect(rig.sent.slice(-2)).toEqual([
      { tag: 'move', payload: expect.objectContaining(at()) },
      { tag: 'useAbility', payload: { abilityId: 'brace' } },
    ]);
  });

  it('shares a quest after the move the heartbeat held back, since the server judges who is near from where the player stands', () => {
    const { rig, ticks, at } = standing();
    tapGround(rig, { x: 14, z: 10 });
    ticks(0, 50);
    rig.session.runTick(75);

    rig.session.shareQuest('restless-graves');

    expect(rig.sent.slice(-2)).toEqual([
      { tag: 'move', payload: expect.objectContaining(at()) },
      { tag: 'shareQuest', payload: { questId: 'restless-graves' } },
    ]);
  });

  it("leaps at the target once the server takes Lunge, by the player's own ability frame, in place of the walk under way", () => {
    const { rig, ticks, at } = standing();
    rig.controller.dispatch(FIGHTER_KIT);
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 10, z: 7 }));
    tapGround(rig, { x: 14, z: 10 });
    rig.session.useAbility('lunge');
    expect(rig.session.predictor.walk?.kind).toBe('path');
    expect(rig.sent.filter((message) => message.tag === 'useAbility')).toEqual([]);

    rig.session.select('monster:1');
    rig.session.useAbility('lunge');
    expect(rig.sent.at(-1)).toEqual({ tag: 'useAbility', payload: { abilityId: 'lunge' } });
    // The press alone moves the player nowhere new: a use the server refuses must not leap.
    expect(rig.session.predictor.walk?.kind).toBe('path');
    // Another's Lunge moves no one but them.
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'peer', abilityId: 'lunge', targetId: 'monster:1' } });
    expect(rig.session.predictor.walk?.kind).toBe('path');

    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'lunge', targetId: 'monster:1' } });
    expect(rig.session.predictor.walk).toEqual({ kind: 'leap', end: { x: 10, z: 7.6 }, metersPerSecond: 8 });
    ticks(0, 1000);
    expect(at().x).toBeCloseTo(10, 9);
    expect(at().z).toBeCloseTo(7.6, 9);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it('leaps at the body the frame names, not at a target chosen since the press', () => {
    const { rig } = standing();
    rig.controller.dispatch(FIGHTER_KIT);
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 10, z: 7 }));
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', x: 10, z: 12.5 }));
    rig.session.select('monster:1');
    rig.session.useAbility('lunge');
    expect(rig.sent.at(-1)).toEqual({ tag: 'useAbility', payload: { abilityId: 'lunge' } });

    rig.session.select('monster:2');
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'lunge', targetId: 'monster:1' } });
    expect(rig.session.predictor.walk).toEqual({ kind: 'leap', end: { x: 10, z: 7.6 }, metersPerSecond: 8 });
  });

  it('jogs while braced, and runs again once the effect ends', () => {
    const { rig, ticks } = standing();
    const gaits = (): string[] => rig.sent.flatMap((message) => (message.tag === 'move' ? [message.payload.gait] : []));
    rig.controller.dispatch({ tag: 'effects', payload: { entityId: 'self', effects: [{ effectId: 'braced', seconds: 4 }] } });
    tapGround(rig, { x: 18, z: 10 });
    ticks(0, 200);
    expect(gaits().at(-1)).toBe('jog');

    rig.controller.dispatch({ tag: 'effects', payload: { entityId: 'self', effects: [] } });
    // Only the player's own effects hold them, not those of a dreamer they target.
    rig.controller.dispatch({ tag: 'effects', payload: { entityId: 'other', effects: [{ effectId: 'braced', seconds: 4 }] } });
    ticks(250, 450);
    expect(gaits().at(-1)).toBe('run');
  });

  it('walks nowhere on a press while fallen', () => {
    const { rig, ticks, at } = standing();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });

    tapGround(rig, { x: 14, z: 10 });
    ticks(0, 500);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(at()).toEqual({ x: 10, z: 10 });
  });

  it('walks while Walk is on, saying so, and runs again once it is off', () => {
    const { rig, ticks } = standing();
    const gaits = (): string[] => rig.sent.flatMap((message) => (message.tag === 'move' ? [message.payload.gait] : []));
    tapGround(rig, { x: 18, z: 10 });

    rig.session.toggleWalk();
    ticks(0, 200);
    expect(rig.session.walking).toBe(true);
    expect(gaits().at(-1)).toBe('jog');

    rig.session.toggleWalk();
    ticks(250, 450);
    expect(gaits().at(-1)).toBe('run');
    expect(rig.controller.chatHistory.slice(-2)).toEqual([{ kind: 'walking' }, { kind: 'running' }]);
  });

  it.each<[string, boolean, boolean, number]>([
    ['the way it walks with the facing held, on a fine pointer', false, false, 90],
    ['the way it walks with the facing held, on a coarse pointer', true, false, 90],
    ['the cursor with the facing freed, on a fine pointer', false, true, 180],
    ['the way it walks with the facing freed, on a coarse pointer', true, true, 90],
  ])('faces %s', (_label, coarsePointer, freed, facing) => {
    const { rig, ticks } = standing({ coarsePointer });
    if (freed) rig.session.toggleGazeLock();
    rig.session.faceCursorAt({ x: 10, z: -1000 });
    tapGround(rig, { x: 14, z: 10 });

    ticks(0, 200);

    expect(rig.controller.entities.get('self')!.facing).toBeCloseTo(facing, 0);
  });

  it('keeps its facing where it stands with the facing held and nothing targeted, wherever the cursor goes', () => {
    const { rig, ticks, at } = standing();
    rig.session.faceCursorAt({ x: 10, z: -1000 });
    ticks(0, 100);
    expect(rig.controller.entities.get('self')!.facing).toBe(0);

    tapGround(rig, { x: 12, z: 10 }, 150);
    ticks(150, 2000);
    expect(near(at(), { x: 12, z: 10 })).toBe(true);
    rig.session.faceCursorAt({ x: 12, z: 1000 });
    ticks(2050, 2300);

    expect(rig.controller.entities.get('self')!.facing).toBeCloseTo(90, 9);
  });

  it.each<[string, boolean]>([
    ['faces a nightmare a finger rested on while it walks another way with the facing held', false],
    ['faces the way it walks past a nightmare a finger rested on with the facing freed', true],
  ])('%s, on a coarse pointer', (_label, freed) => {
    const { rig, ticks } = standing({ coarsePointer: true });
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 10, z: 6 }));
    if (freed) rig.session.toggleGazeLock();
    rig.session.holdEntity('monster:1', 0);
    rig.session.runTick(FINGER_HOLD_MS);
    rig.session.release({ x: 10, z: 6 });
    expect([rig.session.target, rig.session.engaged]).toEqual(['monster:1', false]);

    tapGround(rig, { x: 14, z: 10 }, FINGER_HOLD_MS + 50);
    ticks(FINGER_HOLD_MS + 50, FINGER_HOLD_MS + 200);
    const stepFrom = { ...rig.controller.entities.get('self')!.position };
    ticks(FINGER_HOLD_MS + 250, FINGER_HOLD_MS + 250);

    const self = rig.controller.entities.get('self')!;
    expect(self.position.x).toBeGreaterThan(10.1);
    // Faced from where the last step began, a run's step back.
    const facing = freed ? 90 : headingFromVector(10 - stepFrom.x, 6 - stepFrom.z);
    expect(Math.abs(self.facing - facing)).toBeLessThan(1);
  });
});

describe('the door latch', () => {
  /** Toward the bottom of the screen from wherever the player stands, heading 35. */
  const steerDown = (rig: Rig): void => {
    const at = rig.controller.entities.get('self')!.position;
    rig.session.predictor.steerToward({ x: at.x + 10 * Math.sin((35 * Math.PI) / 180), z: at.z + 10 * Math.cos((35 * Math.PI) / 180) });
  };
  const meadow = outdoorSector('Meadow', { x: 0, z: 0 }, makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' }));

  const NOON = 12 * 3600;
  const SUNSET = 20 * 3600;

  /** Joins the meadow at `worldSeconds`, walks south into the door's trigger, and stops there waiting for the server. */
  function waitAtDoor(sector = meadow, worldSeconds = 0): { rig: Rig; tick: () => void; framesAfter: (count: number) => SomnioMessage[] } {
    const rig = makeRig();
    let time = 0;
    const tick = (): void => {
      rig.session.runTick(time);
      time += 100;
    };
    rig.controller.dispatch(enterSpaceFrame('outdoors', worldSeconds));
    rig.controller.dispatch(sectorFrame(sector));
    rig.controller.dispatch(entityFrame({ x: 9.5, z: 11, facing: 30 }));
    steerDown(rig);
    for (let index = 0; index < 5; index += 1) tick();
    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
    return {
      rig,
      tick,
      framesAfter: (count) => {
        const before = rig.sent.length;
        for (let index = 0; index < count; index += 1) tick();
        return rig.sent.slice(before);
      },
    };
  }

  it('holds through a correction that arrives while the door is pending', () => {
    const { rig, framesAfter } = waitAtDoor();

    rig.controller.dispatch({ tag: 'correction', payload: { x: 9.5, z: 11 } });

    // A correction answers an earlier move, not the door, so it cannot be what releases the wait.
    expect(framesAfter(3)).toEqual([]);
    expect(rig.controller.entities.get('self')?.position).toEqual({ x: 9.5, z: 11 });
  });

  it('holds through a blur', () => {
    const { rig, framesAfter } = waitAtDoor();

    rig.session.handleVisibilityLoss();

    expect(framesAfter(3)).toEqual([]);
  });

  it('is released by doorRefused, without asking again while the player still leans on the door', () => {
    const { rig, framesAfter } = waitAtDoor();

    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } });
    steerDown(rig);

    const frames = framesAfter(3);
    expect(frames.some((message) => message.tag === 'move')).toBe(true);
    expect(frames.some((message) => message.tag === 'useDoor')).toBe(false);
  });

  it('says a door that opens only at night is shut by day, in chat and on the door, once however long the player leans on it', () => {
    const nightOnly = { ...meadow, doors: meadow.doors.map((door) => ({ ...door, nightOnly: true as const })) };
    const { rig, framesAfter } = waitAtDoor(nightOnly, NOON);

    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } });
    steerDown(rig);

    expect(framesAfter(3).some((message) => message.tag === 'useDoor')).toBe(false);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'doorOpensAtNight' }]);
    expect(rig.shown.filter(([name]) => name === 'showRefusal')).toEqual([['showRefusal', { kind: 'doorClosed', sector: 'Meadow', doorId: 'exit' }]]);
  });

  it.each([
    ['a door that opens only at night, refused at night', true, 0, 0],
    ['a door open at every hour, refused by day', false, NOON, 0],
    // A world day runs in a real hour, so the 5 s after a space entered at 19:59 carry its clock past sunset at 20:00.
    ['a door that opens only at night, refused after the sun set since the space was entered', true, SUNSET - 60, 5000],
  ])('says nothing of the night for %s', (_label, nightOnly, worldSeconds, laterMs) => {
    const sector = nightOnly ? { ...meadow, doors: meadow.doors.map((door) => ({ ...door, nightOnly: true as const })) } : meadow;
    const { rig } = waitAtDoor(sector, worldSeconds);
    rig.wallNow += laterMs;

    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } });

    expect(rig.controller.chatHistory).toEqual([]);
    expect(rig.shown.filter(([name]) => name === 'showRefusal')).toEqual([]);
  });

  it('is released by enterSpace, and the door in the new space is armed', () => {
    const { rig, framesAfter } = waitAtDoor();
    const hall = interiorSector('Hall', makeDoor('entry', { x: 5, z: 6 }, { sector: 'Meadow', door: 'exit' }));

    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(sectorFrame(hall));
    rig.controller.dispatch(entityFrame({ x: 4.5, z: 5, facing: 30 }));
    steerDown(rig);

    const frames = framesAfter(5);
    expect(frames[0]).toMatchObject({ tag: 'move', payload: { x: 4.5, z: 5 } });
    expect(frames.filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Hall', doorId: 'entry' } }]);
  });

  it('reports in the new space from the placement revision its enterSpace names', () => {
    const { rig, framesAfter } = waitAtDoor();
    const hall = interiorSector('Hall', makeDoor('entry', { x: 5, z: 6 }, { sector: 'Meadow', door: 'exit' }));

    rig.controller.dispatch(enterSpaceFrame('Hall', 0, 'vigils', 1));
    rig.controller.dispatch(sectorFrame(hall));
    rig.controller.dispatch(entityFrame({ x: 4.5, z: 5, facing: 30 }));
    steerDown(rig);

    const reports = framesAfter(5).flatMap((message) => (message.tag === 'move' ? [message.payload.placementRevision] : []));
    expect(reports.length).toBeGreaterThan(0);
    expect(new Set(reports)).toEqual(new Set([1]));
  });
});

describe('requests while a door is pending', () => {
  const GUARD = 'npc:Meadow/guard';
  const BOARD = 'fixture:Meadow/fixture-1';
  const door = makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' });
  const requests = (rig: Rig): SomnioMessage[] =>
    rig.sent.filter((message) => ['useAbility', 'dropItem', 'shareQuest', 'interact', 'target'].includes(message.tag));

  /** A Fighter carrying a cap who tapped into a meadow door's trigger and waits for the answer, with the bounty board within speaking distance and a guard within reach. */
  function waiting(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(
      sectorFrame(
        outdoorSector(
          'Meadow',
          { x: 0, z: 0 },
          {
            placements: [...door.placements, { id: 'notice-board-1', modelId: 'box', x: 7.8, z: 11, yaw: 0, elevation: 0 }],
            doors: door.doors,
            fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
          },
        ),
      ),
    );
    rig.controller.dispatch(entityFrame({ x: 9.5, z: 11 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(FIGHTER_KIT);
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('cap', 'cap-1')] })));
    tapGround(rig, { x: 9.5, z: 11.8 });
    tickUntil(rig, 0, 2000, () => rig.session.predictor.walk === undefined);
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 9.8, z: 10.8, service: 'fighterMaster' }));
    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toHaveLength(1);
    return rig;
  }

  it('sends no ability, throw, or share, and starts no cooldown', () => {
    const rig = waiting();

    rig.session.useAbility('brace');
    rig.session.dropItem('cap-1');
    rig.session.shareQuest('restless-graves');

    expect(requests(rig)).toEqual([]);
    expect(
      rig.session
        .abilitySlots()
        .filter((slot) => slot !== undefined)
        .map(({ cooldown }) => cooldown),
    ).toEqual([undefined, undefined]);
  });

  it('uses no fixture and asks no NPC from within reach, opening no panel, though the press on the NPC still targets it', () => {
    const rig = waiting();

    rig.session.pressFixture(BOARD);
    rig.session.pressEntity(GUARD);

    expect(requests(rig)).toEqual([{ tag: 'target', payload: { targetId: GUARD } }]);
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it('sends each once the door is refused, and opens the NPC panel on a second press', () => {
    const rig = waiting();
    rig.session.useAbility('brace');
    rig.session.dropItem('cap-1');
    rig.session.shareQuest('restless-graves');
    rig.session.pressFixture(BOARD);
    rig.session.pressEntity(GUARD);
    rig.sent.length = 0;

    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } });
    rig.session.useAbility('brace');
    rig.session.dropItem('cap-1');
    rig.session.shareQuest('restless-graves');
    rig.session.pressFixture(BOARD);
    expect(rig.session.servicePanel?.id).toBe(BOARD);
    rig.session.pressEntity(GUARD);

    expect(requests(rig)).toEqual([
      { tag: 'useAbility', payload: { abilityId: 'brace' } },
      { tag: 'dropItem', payload: { itemId: 'cap-1', heading: expect.any(Number) } },
      { tag: 'shareQuest', payload: { questId: 'restless-graves' } },
      { tag: 'interact', payload: { carrierId: BOARD } },
      { tag: 'interact', payload: { carrierId: GUARD } },
    ]);
    expect(rig.session.servicePanel?.id).toBe(GUARD);
  });
});

describe('a press on a door', () => {
  const registry = bundledModelRegistry();
  const committed = loadSectorFixtures();
  const SHOP = 'to-edariashop';
  const LIBRARY = 'to-edarialibrary';
  const BARN = 'to-threshingbarn';

  /** The player standing `meters` out from a door of a committed sector, `doorId` in `sectorName`, with full pools. */
  function outFromDoor(sectorName: string, doorId: string, meters: number): { rig: Rig; door: ClientDoor; asked: () => SomnioMessage[] } {
    const rig = makeRig({ registry });
    const sector = committed.find((each) => each.name === sectorName)!;
    rig.controller.dispatch(enterSpaceFrame(sector.kind === 'outdoor' ? 'outdoors' : sectorName));
    rig.controller.dispatch(sectorFrame(sector));
    const door = rig.controller.world!.doors.find((each) => each.doorId === doorId)!;
    rig.controller.dispatch(entityFrame(outFrom(door, meters)));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return { rig, door, asked: () => rig.sent.filter((message) => message.tag === 'useDoor') };
  }

  /** The point `meters` out from a door's doorway, toward where a body coming out of it stands; behind the doorway for a negative `meters`. */
  function outFrom(door: ClientDoor, meters: number): Point {
    const { doorway, arrival } = door.resolved;
    const share = meters / distance(doorway, arrival);
    return { x: doorway.x + (arrival.x - doorway.x) * share, z: doorway.z + (arrival.z - doorway.z) * share };
  }

  const self = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  const walkDestination = (rig: Rig): Point | undefined => {
    const walk = rig.session.predictor.walk;
    return walk?.kind === 'path' ? walk.destination : undefined;
  };

  it('walks from the square to a point 0.45 m out from the doorway and asks for the door as the walk enters its trigger, and nothing more while its answer is pending', () => {
    const { rig, door, asked } = outFromDoor('EdariaSquare', SHOP, 3);

    rig.session.pressDoor('EdariaSquare', SHOP);
    const destination = walkDestination(rig)!;
    expect(distance(destination, outFrom(door, 0.45))).toBeLessThan(1e-9);
    expect(rig.pressMarks).toEqual([['show', destination]]);
    tickUntil(rig, 0, 4000, () => asked().length > 0);
    rig.session.pressDoor('EdariaSquare', SHOP);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'EdariaSquare', doorId: SHOP } }]);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it("asks for the shop's door from where a press on the ground 1.5 m behind its doorway left the player, outside its trigger", () => {
    const { rig, door, asked } = outFromDoor('EdariaSquare', SHOP, 3);
    tapGround(rig, outFrom(door, -1.5));
    const time = tickUntil(rig, 0, 4000, () => rig.session.predictor.walk === undefined);
    expect(asked()).toEqual([]);
    expect(doorContains(door.resolved, self(rig), 0)).toBe(false);

    rig.session.pressDoor('EdariaSquare', SHOP);
    tickUntil(rig, time, time + 4000, () => asked().length > 0);

    expect(asked()).toHaveLength(1);
  });

  it('asks again on a press after a refusal, from where the refused walk left the player outside the trigger', () => {
    const { rig, door, asked } = outFromDoor('EdariaSquare', SHOP, 3);
    rig.session.pressDoor('EdariaSquare', SHOP);
    const time = tickUntil(rig, 0, 4000, () => asked().length > 0);
    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'EdariaSquare', doorId: SHOP } });
    expect(doorContains(door.resolved, self(rig), 0)).toBe(false);

    rig.session.pressDoor('EdariaSquare', SHOP);
    tickUntil(rig, time, time + 4000, () => asked().length > 1);

    expect(asked()).toHaveLength(2);
  });

  it('asks at once on a press from inside the trigger, and again after a refusal', () => {
    const { rig, asked } = outFromDoor('EdariaSquare', SHOP, 0.3);
    rig.session.runTick(0);

    rig.session.pressDoor('EdariaSquare', SHOP);
    rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'EdariaSquare', doorId: SHOP } });
    rig.session.pressDoor('EdariaSquare', SHOP);

    expect(asked()).toHaveLength(2);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it("walks to a clear point of the Fighter Hall's threshold while a body stands in its middle, and asks for the door", () => {
    const { rig, door, asked } = outFromDoor('EdariaFighterHall', 'exit', 3);
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', ...outFrom(door, 0.45) }));

    rig.session.pressDoor('EdariaFighterHall', 'exit');
    const destination = walkDestination(rig)!;
    expect(distance(destination, outFrom(door, 0.45))).toBeGreaterThan(0.5);
    expect(doorContains(door.resolved, destination, 0)).toBe(true);
    tickUntil(rig, 0, 4000, () => asked().length > 0);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'EdariaFighterHall', doorId: 'exit' } }]);
  });

  it.each([
    { x: -1.8, z: 0.6 },
    { x: -1.5, z: 0.75 },
  ])("walks into the barn's trigger on the side nearer the player from %o off its doorway while a body stands in its middle, and asks for the door", (off) => {
    const { rig, door, asked } = outFromDoor('WheatFields', BARN, 3);
    const { doorway } = door.resolved;
    rig.controller.dispatch(entityFrame({ x: doorway.x + off.x, z: doorway.z + off.z }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', ...outFrom(door, 0.45) }));

    rig.session.pressDoor('WheatFields', BARN);
    tickUntil(rig, 0, 4000, () => asked().length > 0);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'WheatFields', doorId: BARN } }]);
  });

  it("walks to the clear ground at the edge of the Arena's exit while two bodies stand across its middle, and asks for the door", () => {
    const { rig, asked } = outFromDoor('EdariaArena', 'exit', 3);
    rig.controller.dispatch(entityFrame({ x: 9.04, z: 5.12 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 9.79, z: 5.58 }));
    rig.controller.dispatch(entityFrame({ id: 'alda', kind: 'player', name: 'Alda', x: 9.79, z: 4.86 }));

    rig.session.pressDoor('EdariaArena', 'exit');
    tickUntil(rig, 0, 4000, () => asked().length > 0);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'EdariaArena', doorId: 'exit' } }]);
  });

  it("walks to the one clear stretch of the Arena's exit, between two of the three bodies standing across it, and asks for the door", () => {
    const { rig, asked } = outFromDoor('EdariaArena', 'exit', 3);
    rig.controller.dispatch(entityFrame({ x: 9.04, z: 6.06 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 9.92, z: 5.415 }));
    rig.controller.dispatch(entityFrame({ id: 'alda', kind: 'player', name: 'Alda', x: 9.5, z: 6.66 }));
    rig.controller.dispatch(entityFrame({ id: 'cato', kind: 'player', name: 'Cato', x: 9.79, z: 4.26 }));

    rig.session.pressDoor('EdariaArena', 'exit');
    tickUntil(rig, 0, 4000, () => asked().length > 0);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'EdariaArena', doorId: 'exit' } }]);
  });

  it("walks into the library's trigger clear of an NPC standing beside its middle, and asks for the door", () => {
    const { rig, asked } = outFromDoor('EdariaSquare', LIBRARY, 3);
    rig.controller.dispatch(entityFrame({ x: 36.55, z: 7.6 }));
    rig.controller.dispatch(entityFrame({ id: 'npc:EdariaSquare/crier', kind: 'npc', name: 'Crier', x: 36.24, z: 6.6 }));

    rig.session.pressDoor('EdariaSquare', LIBRARY);
    tickUntil(rig, 0, 4000, () => asked().length > 0);

    expect(asked()).toEqual([{ tag: 'useDoor', payload: { sector: 'EdariaSquare', doorId: LIBRARY } }]);
  });

  describe('by a finger', () => {
    /** The player 3 m out from the shop's door, the frame that first reports them sent, and a finger down on the door, resting over the ground 1 m out from it. */
    function fingerOnDoor(): { rig: Rig; door: ClientDoor; under: Point } {
      const { rig, door } = outFromDoor('EdariaSquare', SHOP, 3);
      rig.session.runTick(0);
      rig.sent.length = 0;
      rig.session.holdPress({ kind: 'door', sector: 'EdariaSquare', doorId: SHOP }, 0);
      const under = outFrom(door, 1);
      rig.session.moveHold(under);
      return { rig, door, under };
    }

    it('walks nowhere and sends nothing while it rests, however long, and presses the door as it lifts', () => {
      const { rig, door, under } = fingerOnDoor();
      const before = self(rig);

      for (let time = 50; time <= FINGER_HOLD_MS + HOLD_TO_STEER_MS; time += 50) rig.session.runTick(time);
      expect([self(rig), rig.session.predictor.walk, rig.sent]).toEqual([before, undefined, []]);

      rig.now = FINGER_HOLD_MS + HOLD_TO_STEER_MS;
      rig.session.release(under);
      expect(distance(walkDestination(rig)!, outFrom(door, 0.45))).toBeLessThan(1e-9);
    });

    it('walks nowhere and sends nothing once let go, as a second finger lets it go', () => {
      const { rig, under } = fingerOnDoor();

      rig.session.letGo();
      rig.session.release(under);
      for (let time = 50; time <= 500; time += 50) rig.session.runTick(time);

      expect([rig.session.predictor.walk, rig.sent]).toEqual([undefined, []]);
    });

    it('steers once it slides past the tap slop', () => {
      const { rig, under } = fingerOnDoor();

      rig.session.steer();
      rig.session.runTick(50);

      expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: under });
    });

    it('is dropped as a space is entered', () => {
      const { rig, door, under } = fingerOnDoor();

      rig.controller.dispatch(enterSpaceFrame());
      rig.controller.dispatch(sectorFrame(committed.find((each) => each.name === 'EdariaSquare')!));
      rig.controller.dispatch(entityFrame(outFrom(door, 3)));
      rig.session.release(under);

      expect(rig.session.predictor.walk).toBeUndefined();
    });
  });
});

describe('a press held through a door', () => {
  const meadow = outdoorSector('Meadow', { x: 0, z: 0 }, makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' }));
  /** Its door's trigger reaches 0.58 m north of (5, 6), and a body arriving through it stands at (5, 5.2). */
  const hall = interiorSector('Hall', makeDoor('entry', { x: 5, z: 6 }, { sector: 'Meadow', door: 'exit' }));
  const ARRIVAL = { x: 5, z: 5.2 };

  /** Joins the meadow north of its door, ticking every 50 ms from then on. */
  function nearDoor(): {
    rig: Rig;
    ticks: (count: number) => void;
    at: () => { x: number; z: number } | undefined;
    doorsAsked: () => number;
    time: () => number;
  } {
    const rig = makeRig();
    let time = 0;
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(meadow));
    rig.controller.dispatch(entityFrame({ x: 9.5, z: 11, facing: 180 }));
    return {
      rig,
      ticks: (count) => {
        for (let index = 0; index < count; index += 1) {
          rig.session.runTick(time);
          time += 50;
        }
      },
      at: () => rig.controller.entities.get('self')?.position,
      doorsAsked: () => rig.sent.filter((message) => message.tag === 'useDoor').length,
      time: () => time,
    };
  }

  /** The door's answer: the hall, and the player standing in it. */
  function enterHall(rig: Rig): void {
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(sectorFrame(hall));
    rig.controller.dispatch(entityFrame({ ...ARRIVAL, facing: 180 }));
  }

  it('steers on in the space it leads to, toward the ground under the pointer once the player stands there', () => {
    const { rig, ticks, at, doorsAsked } = nearDoor();
    rig.session.pressGround({ x: 9.5, z: 16 }, 0);
    expect(rig.session.predictor.doorPending).toBe(false);
    ticks(12);
    expect(doorsAsked()).toBe(1);
    // No walk's end acts while the door's answer is pending, a following walk's included.
    expect(rig.session.predictor.doorPending).toBe(true);

    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(sectorFrame(hall));
    // The camera still frames the meadow, so the ground it finds under the pointer is not the hall's.
    rig.session.moveHold({ x: 9.5, z: 16 });
    ticks(2);
    rig.controller.dispatch(entityFrame({ ...ARRIVAL, facing: 180 }));
    ticks(2);
    expect(rig.session.predictor.walk).toBeUndefined();
    expect(at()).toEqual(ARRIVAL);

    rig.session.moveHold({ x: 5, z: 1 });
    ticks(10);
    expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 5, z: 1 } });
    expect(at()!.z).toBeLessThan(ARRIVAL.z - 0.5);
    expect(doorsAsked()).toBe(1);
    expect(rig.pressMarks.at(-1)).toEqual(['show', { x: 5, z: 1 }]);

    rig.session.release({ x: 5, z: 2 });
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 5, z: 2 } });
    expect(rig.pressMarks.at(-1)).toEqual(['show', { x: 5, z: 2 }]);
  });

  it('takes the player back through the door only when they are steered back into its trigger', () => {
    const { rig, ticks, doorsAsked } = nearDoor();
    rig.session.pressGround({ x: 9.5, z: 16 }, 0);
    ticks(12);
    enterHall(rig);

    rig.session.moveHold({ x: 5, z: 9 });
    ticks(10);

    expect(rig.sent.filter((message) => message.tag === 'useDoor').at(-1)).toEqual({ tag: 'useDoor', payload: { sector: 'Hall', doorId: 'entry' } });
    expect(doorsAsked()).toBe(2);
  });

  it('ends a tapped path at the door, whose destination belongs to the space left', () => {
    const { rig, ticks, at, doorsAsked } = nearDoor();
    tapGround(rig, { x: 9.5, z: 11.8 });
    ticks(12);
    expect(doorsAsked()).toBe(1);

    enterHall(rig);
    ticks(20);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(at()).toEqual(ARRIVAL);
  });

  it("drops a finger's press resting on a drop as the player comes through, so it walks nowhere and asks nothing", () => {
    const { rig, ticks, at, doorsAsked } = nearDoor();
    rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'near', x: 9, z: 11, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
    tapGround(rig, { x: 9.5, z: 11.8 });
    rig.session.holdPress({ kind: 'loot', lootId: 'near' }, 0);
    ticks(12);
    expect(doorsAsked()).toBe(1);

    enterHall(rig);
    const sent = rig.sent.length;
    rig.session.moveHold({ x: 5, z: 1 });
    ticks(10);
    rig.session.release({ x: 5, z: 1 });
    ticks(10);

    expect([rig.session.predictor.walk, at()]).toEqual([undefined, ARRIVAL]);
    expect(rig.sent.slice(sent).filter((message) => message.tag !== 'move')).toEqual([]);
  });

  /** Following Bren, who took the door, up to the door's answer pending, with Mira standing by the door. */
  function followingThroughDoor(): ReturnType<typeof nearDoor> {
    const door = nearDoor();
    const { rig, ticks } = door;
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 9.5, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'mira', kind: 'player', name: 'Mira', x: 8.5, z: 12 }));
    rig.session.selectEntity('bren');
    rig.session.takeMovement('follow');
    rig.session.startFollow();
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } });
    for (let tick = 0; tick < 60 && !rig.session.predictor.doorPending; tick += 1) ticks(1);
    expect(rig.session.predictor.doorPending).toBe(true);
    return door;
  }

  const stopsFollowing = (rig: Rig): boolean => rig.sent.some((message) => message.tag === 'follow' && !message.payload.on);

  describe.each<[string, (rig: Rig, timeMs: number) => void]>([
    ['the ground', (rig, timeMs) => rig.session.holdGround({ x: 9.5, z: 16 }, timeMs)],
    ['a body', (rig, timeMs) => rig.session.holdEntity('mira', timeMs)],
  ])("a finger's press on %s still to resolve as the player comes through", (_label, hold) => {
    it('stays so, so a pinch it begins leaves the follow as it is', () => {
      const { rig, ticks, time } = followingThroughDoor();
      const marks = rig.pressMarks.length;
      hold(rig, time());
      enterHall(rig);
      ticks(1);
      expect(rig.session.followsLeader).toBe(true);
      rig.session.letGo();
      ticks(10);

      expect(stopsFollowing(rig)).toBe(false);
      expect(rig.session.followsLeader).toBe(true);
      expect(rig.pressMarks.slice(marks).filter(([mark]) => mark === 'show')).toEqual([]);
    });

    it("resolves there as any press does: resting on, it steers toward the ground under it, taking the player's movement", () => {
      const { rig, ticks, at, time } = followingThroughDoor();
      const marks = rig.pressMarks.length;
      hold(rig, time());
      enterHall(rig);
      expect(stopsFollowing(rig)).toBe(false);
      rig.session.moveHold({ x: 5, z: 1 });
      ticks(10);

      expect(stopsFollowing(rig)).toBe(true);
      expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 5, z: 1 } });
      expect(at()!.z).toBeLessThan(ARRIVAL.z - 0.5);
      expect(rig.pressMarks.slice(marks).filter(([mark]) => mark === 'show')).toEqual([['show', { x: 5, z: 1 }]]);
    });
  });

  it('walks nowhere when let go of before the player stands in the space it leads to', () => {
    const { rig, ticks, at } = nearDoor();
    rig.session.pressGround({ x: 9.5, z: 16 }, 0);
    ticks(12);
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(sectorFrame(hall));

    rig.session.release({ x: 9.5, z: 16 });
    rig.controller.dispatch(entityFrame({ ...ARRIVAL, facing: 180 }));
    ticks(20);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(at()).toEqual(ARRIVAL);
    expect(rig.pressMarks.at(-1)).toEqual(['lift']);
  });
});

describe('outbound chat', () => {
  it('does not send while unattached, and sends once attached', () => {
    const rig = makeRig();
    rig.controller.selfId = 'self';
    rig.controller.entities.set('self', clientEntity());

    rig.session.submitChat('hello');
    expect(rig.sent).toEqual([]);

    rig.controller.connectionState = 'attached';
    rig.session.submitChat('hello');
    expect(rig.sent).toEqual([{ tag: 'clientSay', payload: { text: 'hello', kind: 'say' } }]);
  });

  it.each([
    ['/w hi', 'whisper', 'hi'],
    ['/flüstern hi', 'whisper', 'hi'],
    ['/Y HI', 'yell', 'HI'],
    ['/schreien  Hilfe!', 'yell', 'Hilfe!'],
    ['/s hallo', 'say', 'hallo'],
    ['  /w hi', 'whisper', 'hi'],
  ] as const)('speaks %j as a %s of %j, for that line alone', (input, kind, text) => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat(input);
    rig.session.submitChat('and now?');

    expect(rig.sent).toEqual([
      { tag: 'clientSay', payload: { text, kind } },
      { tag: 'clientSay', payload: { text: 'and now?', kind: 'say' } },
    ]);
    expect(rig.controller.chatHistory[0]).toMatchObject({ kind: 'spokenByOwn', message: text, speech: kind });
    expect(rig.bubbles[0]).toMatchObject({ entityId: 'self', kind, clarity: 1 });
  });

  /** Counted in graphemes, as every speaker's bubble is: 45 of them read in 4 s, though they take 90 bytes. */
  it("keeps the player's own bubble for the time the line takes to read", () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat('ü'.repeat(45));

    expect(rig.bubbles.at(-1)?.lifetimeMs).toBe(4000);
  });

  it.each(['/x hi', '  /x hi'])('sends nothing for a command it does not know, and says so: %j', (input) => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat(input);

    expect(rig.sent).toEqual([]);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'unknownCommand', command: '/x', finger: false }]);
  });

  it.each(['/w', '/w   ', '/'])('sends nothing, and says nothing, for %j', (input) => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat(input);

    expect(rig.sent).toEqual([]);
    expect(rig.controller.chatHistory).toEqual([]);
  });

  it('drops a blank line rather than sending an empty frame', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat('   ');

    expect(rig.sent).toEqual([]);
  });

  it('sends nothing past the pace the client holds a speaker to, says so, and keeps the line for the field', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    const taken = Array.from({ length: SPEECH_PACE.burst + 1 }, (_, line) => rig.session.submitChat(`line ${line}`));

    expect(taken).toEqual([...Array<boolean>(SPEECH_PACE.burst).fill(true), false]);
    expect(rig.sent).toHaveLength(SPEECH_PACE.burst);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'speakingTooFast' });
    rig.now += 1000 / SPEECH_PACE.perSecond;
    expect(rig.session.submitChat('again')).toBe(true);
    expect(rig.sent.at(-1)).toEqual({ tag: 'clientSay', payload: { text: 'again', kind: 'say' } });
  });

  /** The cap is in UTF-8 bytes, so a string of multi-byte characters truncates well before 256 of them. */
  it('truncates outbound text on byte length, not code-unit length', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);

    rig.session.submitChat('ä'.repeat(200));

    const frame = rig.sent[0];
    if (frame?.tag !== 'clientSay') throw new Error('expected a clientSay frame');
    expect(new TextEncoder().encode(frame.payload.text).length).toBeLessThanOrEqual(256);
  });
});

describe('the Bag', () => {
  it('reports the purse balance to chat', () => {
    const rig = makeRig();
    rig.controller.connectionState = 'attached';
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 7 })));

    rig.session.tellPurse();

    expect(rig.sent).toEqual([]);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'purseBalance', coins: 7 });
  });

  it('wears an item by its id, in the slot asked for when one is, and puts a worn one away by its slot', () => {
    const rig = makeRig();
    rig.controller.connectionState = 'attached';

    rig.session.equip('moonstone-1');
    rig.session.equip('bracelet-1', 'bracelet2');
    rig.session.unequip('head');

    expect(rig.sent).toEqual([
      { tag: 'equip', payload: { itemId: 'moonstone-1' } },
      { tag: 'equip', payload: { itemId: 'bracelet-1', slot: 'bracelet2' } },
      { tag: 'unequip', payload: { slot: 'head' } },
    ]);
  });

  it('moves an item to a place in the bag, and asks nothing the rule refuses', () => {
    const rig = makeRig();
    rig.controller.connectionState = 'attached';
    const full = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('cudgel')], bag: full })));

    rig.session.moveItem('cap-0', 9);
    rig.session.moveItem('cudgel-1', 3);
    rig.session.moveItem('nothing', 3);

    expect(rig.sent).toEqual([{ tag: 'moveItem', payload: { itemId: 'cap-0', place: 9 } }]);
  });

  it("asks to change a worn piece for a set piece in the bag only for the set's role", () => {
    const wimple = setOf(1, 'healer')[0]!;
    const asked = (progression: SomnioMessage) => {
      const rig = makeRig();
      rig.controller.connectionState = 'attached';
      rig.controller.dispatch(progression);
      rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('cap')], bag: [wimple] })));
      rig.session.moveItem('cap-1', 0);
      return rig.sent.filter(({ tag }) => tag === 'moveItem');
    };
    expect(asked(FIGHTER_KIT)).toEqual([]);
    expect(asked(HEALER_KIT)).toEqual([{ tag: 'moveItem', payload: { itemId: 'cap-1', place: 0 } }]);
  });

  it('puts nothing away into a full bag', () => {
    const rig = makeRig();
    rig.controller.connectionState = 'attached';
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('cudgel')], bag })));

    rig.session.unequip('mainHand');

    expect(rig.sent).toEqual([]);
  });

  it('drops an item from the bag by its id, and nothing while the player lies fallen', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.connectionState = 'attached';
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('cap', 'cap-1'), item('cap', 'cap-2')] })));

    rig.session.dropItem('cap-1');
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.dropItem('cap-2');

    expect(rig.sent.filter((message) => message.tag === 'dropItem')).toEqual([{ tag: 'dropItem', payload: { itemId: 'cap-1', heading: 0 } }]);
  });

  it.each<[string, boolean]>([
    ['on a fine pointer, with the facing freed to the cursor', false],
    ['on a coarse pointer', true],
  ])('throws toward where a drag lets go, else the way the player faces %s, facing the throw as it reports', (_label, coarsePointer) => {
    const rig = makeRig({ coarsePointer });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.connectionState = 'attached';
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('cap', 'cap-1'), item('cap', 'cap-2')] })));
    rig.session.toggleGazeLock();

    rig.session.dropItem('cap-1', { x: 12, z: 10 });
    rig.session.faceCursorAt({ x: 10, z: 7 });
    rig.session.dropItem('cap-2');

    expect(rig.sent.filter((message) => message.tag === 'move' || message.tag === 'dropItem')).toEqual([
      { tag: 'move', payload: { x: 10, z: 10, facing: 90, gait: 'jog', placementRevision: 0 } },
      { tag: 'dropItem', payload: { itemId: 'cap-1', heading: 90 } },
      { tag: 'dropItem', payload: { itemId: 'cap-2', heading: 90 } },
    ]);
  });

  it('drops a worn item in one request, whatever room the bag has, and never the Moonstone', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.connectionState = 'attached';
    const full = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('boots', `boots-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword'), item('moonstone')], bag: full })));

    rig.session.dropItem('sword-1');
    rig.session.dropItem('moonstone-1');

    expect(rig.sent.filter((message) => message.tag === 'unequip' || message.tag === 'dropItem')).toEqual([
      { tag: 'dropItem', payload: { itemId: 'sword-1', heading: 0 } },
    ]);
  });

  it('changes only what the hands hold while a nightmare fights the player, and nothing worn while they lie fallen, saying why', () => {
    const SWORD = item('sword');
    const [CAP, BOOTS] = [item('cap'), item('boots')];
    const changes: [string, (session: GameplaySession) => void][] = [
      ['equips boots', (session) => session.equip(BOOTS.id)],
      ['unequips the cap', (session) => session.unequip('head')],
      ['moves the cap to the bag', (session) => session.moveItem(CAP.id, 5)],
      ['throws the cap', (session) => session.dropItem(CAP.id)],
      ['equips the sword', (session) => session.equip(SWORD.id)],
      ['throws the cudgel', (session) => session.dropItem('cudgel-1')],
      ['sorts the bag', (session) => session.moveItem(BOOTS.id, 9)],
    ];
    const outcome = (...before: SomnioMessage[]) =>
      changes.map(([label, change]) => {
        const rig = makeRig();
        const cues: CueId[] = [];
        rig.session.onInterfaceSound = (cue) => cues.push(cue);
        rig.controller.dispatch(enterSpaceFrame());
        rig.controller.dispatch(entityFrame());
        rig.controller.connectionState = 'attached';
        rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('cudgel'), CAP], bag: [BOOTS, SWORD] })));
        for (const message of before) rig.controller.dispatch(message);
        rig.sent.length = 0;
        cues.length = 0;
        const said = rig.controller.chatHistory.length;
        change(rig.session);
        const sent = rig.sent.some(({ tag }) => ['equip', 'unequip', 'moveItem', 'dropItem'].includes(tag));
        return [label, sent ? 'sent' : rig.controller.chatHistory.slice(said), cues];
      });
    const refused = (refusal: string) => [[{ kind: 'gearRefused', refusal }], ['ui-error']];

    expect(outcome({ tag: 'fight', payload: { on: true } })).toEqual([
      ['equips boots', ...refused('fight')],
      ['unequips the cap', ...refused('fight')],
      ['moves the cap to the bag', ...refused('fight')],
      ['throws the cap', ...refused('fight')],
      ['equips the sword', 'sent', []],
      ['throws the cudgel', 'sent', []],
      ['sorts the bag', 'sent', []],
    ]);
    expect(outcome({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })).toEqual([
      ['equips boots', ...refused('fallen')],
      ['unequips the cap', ...refused('fallen')],
      ['moves the cap to the bag', ...refused('fallen')],
      ['throws the cap', ...refused('fallen')],
      ['equips the sword', ...refused('fallen')],
      ['throws the cudgel', ...refused('fallen')],
      ['sorts the bag', 'sent', []],
    ]);
  });

  it('throws coins the purse holds toward the point named, and none it lacks or while the player lies fallen', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 40 })));

    rig.session.dropCoins(40, { x: 12, z: 10 });
    for (const amount of [41, 0, 1.5]) rig.session.dropCoins(amount);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.dropCoins(10);

    expect(rig.sent.filter((message) => message.tag === 'move' || message.tag === 'dropCoins')).toEqual([
      { tag: 'move', payload: { x: 10, z: 10, facing: 90, gait: 'jog', placementRevision: 0 } },
      { tag: 'dropCoins', payload: { amount: 40, heading: 90 } },
    ]);
  });

  it('lights a firework under the open sky, and indoors says that it needs one', () => {
    const lit = (sector: Sector): [SomnioMessage[], unknown[], CueId[]] => {
      const rig = makeRig();
      const cues: CueId[] = [];
      rig.session.onInterfaceSound = (cue) => cues.push(cue);
      rig.controller.dispatch(enterSpaceFrame(sector.name));
      rig.controller.dispatch(sectorFrame(sector));
      rig.controller.dispatch(entityFrame({ x: 5, z: 5 }));
      rig.controller.dispatch(inventoryFrame(carrying({ bag: [{ ...item('fireworks'), count: 5 }, item('cap')] })));
      rig.session.useItem('cap-1');
      rig.session.useItem('fireworks-1');
      return [rig.sent.filter(({ tag }) => tag === 'useItem'), [...rig.controller.chatHistory], cues];
    };
    expect(lit(outdoorSector('Meadow', { x: 0, z: 0 }))).toEqual([[{ tag: 'useItem', payload: { itemId: 'fireworks-1' } }], [], []]);
    expect(lit(interiorSector('Hall'))).toEqual([[], [{ kind: 'openSkyOnly' }], ['ui-error']]);
  });

  it('announces what was dropped', () => {
    const rig = makeRig();
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('cap')] })));
    rig.controller.dispatch(inventoryFrame(carrying(), { dropped: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'common' } }));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'dropped', contents: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'common' } }]);
  });
});

describe('a drop', () => {
  const DAGGER_DROP = { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'uncommon' } as const;
  const lootFrame = (lootId: string, at: { x: number; z: number }): SomnioMessage => ({ tag: 'loot', payload: { lootId, ...at, contents: DAGGER_DROP } });
  const pickUps = (rig: Rig) => rig.sent.filter((message) => message.tag === 'pickUp');
  const at = (rig: Rig) => rig.controller.entities.get('self')!.position;
  const away = (rig: Rig, point: { x: number; z: number }) => Math.hypot(at(rig).x - point.x, at(rig).z - point.z);

  /** Joins an empty meadow standing at (10, 10), with a dagger lying at (14, 10). */
  function nearLoot(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(lootFrame('loot-1', { x: 14, z: 10 }));
    return rig;
  }

  it('is drawn as it arrives, and taken away when it is gone or the space is left', () => {
    const rig = nearLoot();
    rig.controller.dispatch(lootFrame('loot-2', { x: 4, z: 4 }));
    rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'loot-1' } });
    expect(rig.shown).toEqual([
      ['showLoot', { lootId: 'loot-1', x: 14, z: 10, contents: DAGGER_DROP }],
      ['showLoot', { lootId: 'loot-2', x: 4, z: 4, contents: DAGGER_DROP }],
      ['removeLoot', 'loot-1', false],
    ]);
    expect([...rig.session.loot.keys()]).toEqual(['loot-2']);
    rig.controller.dispatch(lootFrame('loot-3', { x: 6, z: 6 }));
    rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'loot-3', taken: true } });
    expect(rig.shown.at(-1)).toEqual(['removeLoot', 'loot-3', true]);
    rig.controller.dispatch(enterSpaceFrame());
    expect(rig.session.loot.size).toBe(0);
  });

  it('is walked to on a press and picked up as soon as the player stands within reach, after the move that brought them there', () => {
    const rig = nearLoot();
    rig.session.pressLoot('loot-1');
    expect(rig.pressMarks).toEqual([['show', { x: 14, z: 10 }]]);
    tickUntil(rig, 0, 3000, () => pickUps(rig).length > 0);

    expect(away(rig, { x: 14, z: 10 })).toBeLessThanOrEqual(PICKUP_REACH);
    expect(away(rig, { x: 14, z: 10 })).toBeGreaterThan(PICKUP_REACH - 0.25);
    expect(rig.sent.slice(-2)).toEqual([
      { tag: 'move', payload: expect.objectContaining(at(rig)) },
      { tag: 'pickUp', payload: { lootId: 'loot-1' } },
    ]);
    expect(rig.session.predictor.walk).toBeUndefined();
    tickUntil(rig, 3000, 4000, () => false);
    expect(pickUps(rig)).toHaveLength(1);
  });

  it('is picked up from beside a body standing on it, where the path round the body stops', () => {
    const rig = nearLoot();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 14, z: 10 }));
    rig.session.pressLoot('loot-1');
    tickUntil(rig, 0, 3000, () => pickUps(rig).length > 0);

    expect(pickUps(rig)).toEqual([{ tag: 'pickUp', payload: { lootId: 'loot-1' } }]);
    expect(away(rig, { x: 14, z: 10 })).toBeLessThanOrEqual(PICKUP_REACH);
    expect(away(rig, { x: 14, z: 10 })).toBeGreaterThan(0.6);
  });

  it('is left lying when a body on it keeps the player out of reach', () => {
    const rig = nearLoot();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', radius: 1.5, x: 14, z: 10 }));
    rig.session.pressLoot('loot-1');
    tickUntil(rig, 0, 4000, () => false);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(away(rig, { x: 14, z: 10 })).toBeGreaterThan(PICKUP_REACH);
    expect(pickUps(rig)).toEqual([]);
  });

  it('acts on a walk that ends of itself in range, and once only', () => {
    const rig = nearLoot();
    let acted = 0;
    rig.session.predictor.walkTo({ x: 12, z: 10 }, { within: PATH_FOLLOWING.arrivalMeters, act: () => (acted += 1) });
    tickUntil(rig, 0, 3000, () => rig.session.predictor.walk === undefined);
    tickUntil(rig, 3000, 3500, () => false);
    expect(acted).toBe(1);
  });

  it('is not picked up once a new press lands on the way, though the walk goes on until it lets go', () => {
    const rig = nearLoot();
    rig.session.pressLoot('loot-1');
    const time = tickUntil(rig, 0, 3000, () => away(rig, { x: 14, z: 10 }) < PICKUP_REACH + 0.4);
    rig.session.pressGround({ x: 14, z: 14 }, time);
    tickUntil(rig, time + 50, time + 150, () => false);
    expect(away(rig, { x: 14, z: 10 })).toBeLessThanOrEqual(PICKUP_REACH);
    rig.session.release({ x: 14, z: 14 });
    tickUntil(rig, time + 200, time + 3000, () => false);

    expect(pickUps(rig)).toEqual([]);
  });

  it('says a full bag is full on arriving, in chat and over the drop, with the refusal cue, and asks for nothing', () => {
    const rig = nearLoot();
    const cues: CueId[] = [];
    rig.session.onInterfaceSound = (cue) => cues.push(cue);
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ bag })));
    rig.session.pressLoot('loot-1');
    tickUntil(rig, 0, 3000, () => rig.session.predictor.walk === undefined);

    expect(pickUps(rig)).toEqual([]);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'bagFull' });
    expect(rig.shown.filter(([name]) => name === 'showRefusal')).toEqual([['showRefusal', { kind: 'bagFull', lootId: 'loot-1' }]]);
    expect(cues).toEqual(['ui-error']);
  });

  it.each<[string, LootContentsMessage]>([
    ['a trophy, which never enters it', { kind: 'trophy', monsterKind: 'ghost' }],
    ['coins, which go into the purse', { kind: 'coins', amount: 40 }],
    ['fireworks a stack has room for', { kind: 'item', baseId: 'fireworks', tier: 1, rarity: 'common', count: 2 }],
  ])('asks for %s with a full bag', (_label, contents) => {
    const rig = nearLoot();
    const caps = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [{ ...item('fireworks'), count: 18 }, ...caps] })));
    rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'loot-2', x: 12, z: 10, contents } });
    rig.session.pressLoot('loot-2');
    tickUntil(rig, 0, 3000, () => pickUps(rig).length > 0);
    expect(pickUps(rig)).toEqual([{ tag: 'pickUp', payload: { lootId: 'loot-2' } }]);
    expect(rig.shown.filter(([name]) => name === 'showRefusal')).toEqual([]);
  });

  it("dropped by a dreamer for anyone is drawn, walked to, and picked up as the player's own is", () => {
    const rig = nearLoot();
    const shared = { lootId: 'loot-3', x: 12, z: 10, contents: DAGGER_DROP, shared: true };
    rig.controller.dispatch({ tag: 'loot', payload: shared });
    expect(rig.shown.at(-1)).toEqual(['showLoot', shared]);
    rig.session.pressLoot('loot-3');
    tickUntil(rig, 0, 3000, () => pickUps(rig).length > 0);
    expect(pickUps(rig)).toEqual([{ tag: 'pickUp', payload: { lootId: 'loot-3' } }]);
  });

  it('announces what was picked up, and not the item it adds', () => {
    const rig = nearLoot();
    rig.controller.dispatch(inventoryFrame(carrying()));
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('dagger')] }), { pickedUp: DAGGER_DROP }));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'pickedUp', contents: DAGGER_DROP }]);
  });
});

describe('inbound gameplay dispatch', () => {
  const SAY = { name: 'Someone', kind: 'say', text: 'Hallo', clarity: 1, x: 0, z: 0 } as const;

  /**
   * NPC dialog arrives as `serverSay`, not on a tag of its own, so this discrimination is the only
   * thing that routes it to the NPC chat style rather than the peer one. Inverting it — or
   * collapsing the two kinds to one — would render every NPC line as a peer line for every player,
   * and no other assertion in the suite would notice.
   */
  it.each([
    ['npc', 'spokenByNPC'],
    ['monster', 'spokenByNPC'],
    ['peer', 'spokenByPeer'],
  ] as const)('routes serverSay from a %s to the %s chat style', (kind, expected) => {
    const rig = makeRig();
    rig.controller.entities.set('npc:Meadow/wirt', clientEntity({ id: 'npc:Meadow/wirt', kind, name: 'Wirt' }));

    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'npc:Meadow/wirt', name: 'Wirt', text: 'Willkommen!' } });

    expect(rig.controller.chatHistory.at(-1)).toEqual({
      kind: expected,
      senderName: 'Wirt',
      message: 'Willkommen!',
      speech: 'say',
    });
  });

  it('hangs the bubble of a speaker on screen over them, faded as the line was heard, and names no direction', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'peer', kind: 'peer', name: 'Bren', position: { x: 14, z: 10 } })]);

    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'peer', name: 'Bren', kind: 'whisper', clarity: 0.4 } });

    // The voice comes from the body where it is drawn, not from where the frame says.
    expect(rig.bubbles).toEqual([{ entityId: 'peer', source: { x: 14, z: 10 }, lines: ['Hallo'], lifetimeMs: 3000, kind: 'whisper', clarity: 0.4 }]);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'spokenByPeer', senderName: 'Bren', message: 'Hallo', speech: 'whisper' });
  });

  it('keeps a bubble for the time its line takes to read', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'peer', kind: 'peer', name: 'Bren', position: { x: 14, z: 10 } })]);

    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'peer', name: 'Bren', text: `${'Hallo '.repeat(16)}Bye` } });

    expect(rig.bubbles.at(-1)?.lifetimeMs).toBe(7600);
  });

  /** A voice through a door, or a speaker this client draws nowhere, still speaks: from where the frame says, for a bubble that follows the speaker once they arrive. */
  it('hears a speaker it draws no body of, and names the direction the voice comes from', () => {
    const rig = makeRig();
    attach(rig, [clientEntity()]);
    rig.pinsBubbles = true;

    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'bren', name: 'Bren', kind: 'yell', x: 13, z: 7 } });
    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'cara', name: 'Cara', x: 4, z: 10 } });

    expect(rig.bubbles.map(({ entityId, source }) => ({ entityId, source }))).toEqual([
      { entityId: 'bren', source: { x: 13, z: 7 } },
      { entityId: 'cara', source: { x: 4, z: 10 } },
    ]);
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'spokenByPeer', senderName: 'Bren', message: 'Hallo', speech: 'yell', direction: 'north-east' },
      { kind: 'spokenByPeer', senderName: 'Cara', message: 'Hallo', speech: 'say', direction: 'west' },
    ]);
  });

  /** A hidden tab runs no tick, so a line heard there would otherwise be placed from where the speaker was when it was hidden. */
  it('places a voice and names its direction from where the speaker stands now, with no frame drawn since they moved', () => {
    const rig = makeRig();
    attach(rig, [clientEntity(), clientEntity({ id: 'peer', kind: 'peer', name: 'Bren', position: { x: 2, z: 10 } })]);
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'peer', x: 20, z: 10, facing: 0, gait: 'jog' }] } });
    rig.now = 1000;
    rig.pinsBubbles = true;

    rig.controller.dispatch({ tag: 'serverSay', payload: { ...SAY, entityId: 'peer', name: 'Bren', kind: 'yell' } });

    expect(rig.positions.filter((write) => write.id === 'peer').at(-1)).toEqual({ id: 'peer', x: 20, z: 10 });
    expect(rig.bubbles.map((bubble) => bubble.source)).toEqual([{ x: 20, z: 10 }]);
    expect(rig.controller.chatHistory.at(-1)).toMatchObject({ direction: 'east' });
  });

  /**
   * `onStateChanged` is the *only* repaint hook `AppShell` wires for session state, so dropping the
   * notification freezes the HUD bars and the Bag window for the rest of the session while the
   * values themselves stay correct. `ui.test.ts` renders both from hand-built values, which is
   * exactly why a broken notification is invisible there.
   */
  it('stores energy and asks for a repaint', () => {
    const rig = makeRig();
    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };
    const energy = { healthCurrent: 40, healthMax: 80, balanceCurrent: 5, balanceMax: 10, spiritCurrent: 1, spiritMax: 4 };

    rig.controller.dispatch({ tag: 'energy', payload: energy });

    expect(rig.session.energy).toEqual(energy);
    expect(repaints).toBe(1);
  });

  it('stores the progression and asks for a repaint', () => {
    const rig = makeRig();
    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };

    rig.controller.dispatch(progressionFrame('mystic', { ward: 1 }, 3, 120.5));

    expect(rig.session.progression).toEqual({
      level: 3,
      experience: 120.5,
      role: 'mystic',
      talents: [{ talentId: 'ward', rank: 1 }],
      bar: [{ abilityId: 'ward' }, {}, {}, {}, {}],
    });
    expect(repaints).toBe(1);
  });

  it('stores the inventory and asks for a repaint', () => {
    const rig = makeRig();
    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };
    const inventory = carrying({ coins: 100, worn: [item('cudgel')], bag: [item('cap')] });

    rig.controller.dispatch(inventoryFrame(inventory));

    expect(rig.session.inventory).toEqual(inventory);
    expect(repaints).toBe(1);
  });

  it('renders an admin broadcast into the scrollback', () => {
    const rig = makeRig();

    rig.controller.dispatch({ tag: 'adminSay', payload: { text: 'Server restarting.' } });

    expect(rig.controller.chatHistory.at(-1)).toEqual({
      kind: 'adminBroadcast',
      message: 'Server restarting.',
    });
  });
});

describe('fallen', () => {
  const energy = (balanceCurrent: number, healthCurrent = 100) => ({
    tag: 'energy' as const,
    payload: { ...FULL, healthCurrent, balanceCurrent },
  });

  it("is fallen by its own entity's condition, never by an energy frame with no health", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(energy(100, 0));
    expect(rig.session.fallen).toBe(false);

    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(rig.session.fallen).toBe(true);
    // Repainted at once: a fallen dreamer's pools do not recover, so no other frame would come.
    expect(repaints).toBe(1);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'fell' });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'failing' } });
    expect(rig.session.fallen).toBe(false);
  });

  it('is fallen from the join when its own entity arrives fallen, and says nothing of it', () => {
    const rig = makeRig();
    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    expect(rig.session.fallen).toBe(true);
    expect(repaints).toBe(1);
    expect(rig.controller.chatHistory).toEqual([]);
  });

  it('asks to wake only while fallen, and reports the waking when the new space arrives', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.session.wake();
    expect(rig.sent).toEqual([]);

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.wake();
    expect(rig.sent).toEqual([{ tag: 'wake', payload: {} }]);
    rig.controller.dispatch(enterSpaceFrame('EdariaInn'));
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'wokeWeakened' });

    // An ordinary door afterwards is no waking.
    rig.controller.dispatch(enterSpaceFrame('outdoors'));
    expect(rig.controller.chatHistory.filter((line) => line.kind === 'wokeWeakened')).toHaveLength(1);
  });

  describe('gear a fall wears', () => {
    const left = (baseId: 'sword' | 'cap' | 'boots', condition: number): ItemInstance => ({ ...item(baseId), wear: 100 - condition });
    const wearing = (sword: number, cap: number, boots: number): SomnioMessage =>
      inventoryFrame(carrying({ worn: [left('sword', sword), left('cap', cap), left('boots', boots)] }));
    const own = (condition: 'hale' | 'fallen' | 'hurt'): SomnioMessage => ({ tag: 'condition', payload: { entityId: 'self', condition } });
    /** A player who stands in a space with the frames taken in, and what the session has told of worn gear: the pieces gone, then those low. */
    function standing(...frames: SomnioMessage[]) {
      const rig = makeRig();
      const told: [string[], string[]][] = [];
      rig.session.onGearWorn = ({ gone, low }) => told.push([gone.map(({ baseId }) => baseId), low.map(({ baseId }) => baseId)]);
      const enter = (...more: SomnioMessage[]): void => [enterSpaceFrame(), entityFrame(), ...more].forEach((frame) => rig.controller.dispatch(frame));
      enter(...frames);
      return { rig, told, enter, take: (...more: SomnioMessage[]) => more.forEach((frame) => rig.controller.dispatch(frame)) };
    }

    it.each([
      ['before', [wearing(0, 30, 90), own('fallen')]],
      ['after', [own('fallen'), wearing(0, 30, 90)]],
    ])('tells once as the player is raised what crossed 30 and 0, where the frame of the wear comes %s the fall', (_when, fall) => {
      const { told, take } = standing(wearing(10, 40, 100));
      take(...fall);
      expect(told).toEqual([]);
      take(own('hurt'));
      take(own('hale'), wearing(0, 30, 90));
      expect(told).toEqual([[['sword'], ['cap']]]);
      // The next fall crosses nothing for them again.
      take(own('fallen'), wearing(0, 20, 80), own('hurt'));
      expect(told).toHaveLength(1);
    });

    it('tells a fall and giving up after it as one, by the first inventory after the wake', () => {
      const { rig, told, enter, take } = standing(wearing(20, 40, 50));
      take(own('fallen'), wearing(10, 30, 40));
      rig.session.wake();
      enter();
      expect(told).toEqual([]);
      take(wearing(0, 20, 30));
      expect(told).toEqual([[['sword'], ['cap', 'boots']]]);
      take(wearing(0, 20, 30));
      enter(wearing(0, 20, 30));
      expect(told).toHaveLength(1);
    });

    it('keeps what a fall wore for later as the player is dragged through a door', () => {
      const { told, enter, take } = standing(wearing(100, 40, 100));
      take(own('fallen'), wearing(90, 30, 90));
      enter(own('fallen'), wearing(90, 30, 90));
      expect(told).toEqual([]);
      take(own('hurt'));
      expect(told).toEqual([[[], ['cap']]]);
    });

    it('tells nothing of a worn piece put on, nor to a dreamer who joins anew, and again once a piece repaired wears down', () => {
      const { rig, told, enter, take } = standing(inventoryFrame(carrying({ worn: [left('sword', 90)], bag: [left('cap', 20)] })));
      take(inventoryFrame(carrying({ worn: [left('sword', 90), left('cap', 20)] })), own('fallen'), own('hurt'));
      rig.controller.leaveGame();
      // The world is let in again once the server has answered with the account's dreamers.
      rig.controller.dispatch({ tag: 'characters', payload: { characters: [] } });
      enter(wearing(0, 20, 30));
      expect(Object.keys(rig.session.inventory.equipped)).toHaveLength(3);
      take(own('hurt'));
      expect(told).toEqual([]);

      take(wearing(100, 100, 100), own('fallen'), wearing(90, 30, 90), own('hurt'));
      expect(told).toEqual([[[], ['cap']]]);
    });

    it('tells a dreamer who joins fallen, once raised or awake, what that fall and giving up wore', () => {
      const raised = standing(entityFrame({ condition: 'fallen' }), wearing(0, 30, 20));
      expect(raised.told).toEqual([]);
      raised.take(own('hurt'));
      expect(raised.told).toEqual([[['sword'], ['cap']]]);

      const woke = standing(entityFrame({ condition: 'fallen' }), wearing(50, 40, 20));
      woke.rig.session.wake();
      woke.enter(wearing(40, 30, 10));
      expect(woke.told).toEqual([[[], ['cap']]]);
    });
  });

  it('keeps the raise given to the player, and reports it breaking and being drawn back', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    rig.controller.dispatch(entityFrame({ id: 'healer', name: 'Lumi' }));
    rig.now = 1000;
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'holding'));
    expect(rig.session.raiseOf('self')).toEqual({ progress: 0, seconds: 6, healerNames: ['Lumi'], atMs: 1000, endsAtMs: 7000 });

    rig.controller.dispatch(raisingFrame('self', ['healer'], 'broken'));
    expect(rig.session.raiseOf('self')).toBeUndefined();
    expect(rig.controller.chatHistory).toEqual([{ kind: 'raiseBroken', healerNames: ['Lumi'] }]);

    rig.controller.dispatch(raisingFrame('self', ['healer'], 'holding'));
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'done', 1));
    expect(rig.session.raiseOf('self')).toBeUndefined();
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'raised', healerNames: ['Lumi'] });
  });

  it('names every Healer holding on to the raise given to the player that it knows, at their pace', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    rig.controller.dispatch(entityFrame({ id: 'healer', name: 'Lumi' }));
    rig.controller.dispatch(entityFrame({ id: 'other', name: 'Bren' }));
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'holding'));
    rig.controller.dispatch(raisingFrame('self', ['healer', 'unseen', 'other'], 'holding', 0, 3));
    expect(rig.session.raiseOf('self')).toMatchObject({ healerNames: ['Lumi', 'Bren'], endsAtMs: 3000 });

    rig.controller.dispatch(raisingFrame('self', ['healer', 'unseen', 'other'], 'done', 1));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'raised', healerNames: ['Lumi', 'Bren'] }]);
  });

  /** The Healer's `leave` comes just before the break it causes. */
  it('names the Healer whose raise broke, though they have already left', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    rig.controller.dispatch(entityFrame({ id: 'healer', name: 'Lumi' }));
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'holding'));
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'healer', leftGame: true } });
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'broken'));
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'raiseBroken', healerNames: ['Lumi'] });
  });

  it('names only the Healers it knows when a raise it never saw under way ends', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    rig.controller.dispatch(entityFrame({ id: 'healer', name: 'Lumi' }));
    rig.controller.dispatch(raisingFrame('self', ['unseen', 'healer'], 'done', 1));
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'raised', healerNames: ['Lumi'] });
  });

  it('keeps each raise in view as its last snapshot states it, for the frames, until it ends or its dreamer leaves', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'peer', kind: 'player', name: 'Mira', condition: 'fallen' }));
    rig.controller.dispatch(entityFrame({ id: 'healer', kind: 'player', name: 'Lumi' }));
    rig.controller.dispatch(entityFrame({ id: 'other', kind: 'player', name: 'Bren' }));
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);

    rig.now = 1000;
    rig.controller.dispatch(raisingFrame('peer', ['healer'], 'holding', 0.25, 4.5));
    expect(rig.session.raiseOf('peer')).toEqual({ progress: 0.25, seconds: 4.5, healerNames: ['Lumi'], atMs: 1000, endsAtMs: 5500 });
    expect(repaints).toBe(1);
    // A second Healer joins while a channel of theirs runs, which holds their pace back.
    rig.now = 2500;
    rig.controller.dispatch({
      tag: 'raising',
      payload: { targetId: 'peer', healerIds: ['healer', 'other', 'unseen'], state: 'holding', progress: 0.5, seconds: 2, pausedSeconds: [0, 1, 0] },
    });
    expect(rig.session.raiseOf('peer')).toEqual({
      progress: 0.5,
      seconds: 2,
      pausedSeconds: [0, 1, 0],
      healerNames: ['Lumi', 'Bren'],
      atMs: 2500,
      endsAtMs: 4500,
    });
    rig.controller.dispatch(raisingFrame('peer', ['healer'], 'broken'));
    expect(rig.session.raiseOf('peer')).toBeUndefined();
    rig.controller.dispatch(raisingFrame('peer', ['healer'], 'holding'));
    rig.controller.dispatch(raisingFrame('peer', ['healer'], 'done', 1));
    expect(rig.session.raiseOf('peer')).toBeUndefined();

    rig.controller.dispatch(raisingFrame('peer', ['healer'], 'holding'));
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'peer', leftGame: false } });
    expect(rig.session.raiseOf('peer')).toBeUndefined();
    rig.controller.dispatch(raisingFrame('self', ['healer'], 'holding'));
    rig.controller.dispatch(enterSpaceFrame());
    expect(rig.session.raiseOf('self')).toBeUndefined();
  });

  it('shows the scene every emote, near enough to hear its line or not', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'peer', kind: 'player' }));
    rig.shown.length = 0;

    rig.controller.dispatch({ tag: 'emoted', payload: { entityId: 'peer', emoteId: 'wave', line: { name: 'Mira' } } });
    rig.controller.dispatch({ tag: 'emoted', payload: { entityId: 'peer', emoteId: 'cheer' } });

    expect(rig.shown).toEqual([
      ['showEmote', 'peer', 'wave'],
      ['showEmote', 'peer', 'cheer'],
    ]);
  });

  it('shows the scene every blow and mend with what its own copy says landed, every raise as it stands and how it ends, what landed with neither, every notice, every fight begun and ended, and every change of condition', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'peer', kind: 'player' }));
    rig.shown.length = 0;

    const blows = [
      { attackerId: 'monster:1', targetId: 'peer', hit: true },
      { attackerId: 'peer', targetId: 'monster:1', hit: false },
      { attackerId: 'peer', targetId: 'monster:1', hit: false, evaded: true },
      { attackerId: 'peer', targetId: 'monster:1', hit: true, hand: 'offHand' },
      { attackerId: 'monster:1', targetId: 'self', hit: true, amount: 6, absorbed: 5, crit: true },
      { attackerId: 'monster:1', targetId: 'self', hit: false, avoided: 'parry' },
    ] as const;
    for (const payload of blows) rig.controller.dispatch({ tag: 'blow', payload });
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'peer', condition: 'fallen' } });
    rig.controller.dispatch(raisingFrame('peer', ['self'], 'holding', 0.25, 4.5));
    rig.controller.dispatch({
      tag: 'raising',
      payload: { targetId: 'peer', healerIds: ['self'], state: 'holding', progress: 0.25, seconds: 6, pausedSeconds: [1.5] },
    });
    rig.controller.dispatch(raisingFrame('peer', ['self'], 'broken'));
    rig.controller.dispatch(raisingFrame('peer', ['self'], 'done', 1));
    rig.controller.dispatch({ tag: 'mend', payload: { targetId: 'peer' } });
    rig.controller.dispatch({ tag: 'mend', payload: { targetId: 'self', amount: 22, crit: true, overheal: 8 } });
    rig.controller.dispatch({ tag: 'landed', payload: { targetId: 'self', kind: 'harm', amount: 28 } });
    rig.controller.dispatch({ tag: 'poolOfLight', payload: { id: 'pool-1', x: 12, z: 10, radius: 2, seconds: 6 } });
    rig.controller.dispatch({ tag: 'notice', payload: { monsterId: 'monster:1' } });
    rig.controller.dispatch({ tag: 'fight', payload: { on: true } });
    rig.controller.dispatch({ tag: 'fight', payload: { on: false } });

    expect(rig.shown).toEqual([
      ['showBlow', 'monster:1', 'peer', true, false, undefined, 0, blows[0]],
      ['showBlow', 'peer', 'monster:1', false, false, undefined, 0, blows[1]],
      ['showBlow', 'peer', 'monster:1', false, true, undefined, 0, blows[2]],
      ['showBlow', 'peer', 'monster:1', true, false, 'offHand', 0, blows[3]],
      ['showBlow', 'monster:1', 'self', true, false, undefined, 0, blows[4]],
      ['showBlow', 'monster:1', 'self', false, false, undefined, 0, blows[5]],
      ['updateCondition', 'peer', 'fallen'],
      ['showRaising', 'peer', { progress: 0.25, seconds: 4.5 }],
      ['showRaising', 'peer', { progress: 0.25, seconds: 6, pausedSeconds: [1.5] }],
      ['showRaising', 'peer', undefined, 'broken'],
      ['showRaising', 'peer', undefined, 'done'],
      ['showMend', 'peer', { targetId: 'peer' }],
      ['showMend', 'self', { targetId: 'self', amount: 22, crit: true, overheal: 8 }],
      ['showLanded', { targetId: 'self', kind: 'harm', amount: 28 }],
      ['showPoolOfLight', { id: 'pool-1', x: 12, z: 10, radius: 2, seconds: 6 }],
      ['showNotice', 'monster:1'],
      ['showFight', true],
      ['showFight', false],
    ]);
  });

  it('shows the scene where each fallen dreamer lies, as the server last said, until a new space', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    const bearings = [{ name: 'Ida', x: 31.5, z: -12.25 }];
    rig.controller.dispatch({ tag: 'sensed', payload: { bearings } });
    expect(rig.session.sensed).toEqual(bearings);
    expect(rig.shown.filter(([name]) => name === 'showSensed')).toEqual([['showSensed', bearings]]);
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect(rig.session.sensed).toEqual([]);
  });

  it('keeps the nightmares after the player, as the server last said, until a new space', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);
    for (const monsterIds of [['monster:1', 'monster:2'], ['monster:2']]) rig.controller.dispatch({ tag: 'hunters', payload: { monsterIds } });
    expect([...rig.session.hunters]).toEqual(['monster:2']);
    // The maps alone read them, each frame, so nothing is drawn anew for them.
    expect(repaints).toBe(0);
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect([...rig.session.hunters]).toEqual([]);
  });

  it('reports no waking after a wake that a raise came ahead of', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ condition: 'fallen' }));
    rig.session.wake();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'failing' } });

    rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect(rig.controller.chatHistory).toEqual([]);
  });
});

describe('the ground explored', () => {
  const seenGround = (lands: Record<string, number[]>): SomnioMessage => ({
    tag: 'seenGround',
    payload: { lands: Object.entries(lands).map(([sector, cells]) => ({ sector, cells: encodeBase64(Uint8Array.from(cells)) })) },
  });
  const held = (rig: Rig) => Object.fromEntries([...rig.session.seenGround].map(([sector, cells]) => [sector, [...cells]]));

  it('takes each land a frame names whole, keeps the others, and tells of it with a new map alone, since a repaint of the page several times a second would cost a walk', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(seenGround({ Meadow: [1, 0], Shore: [255] }));
    const before = rig.session.seenGround;
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);
    rig.controller.dispatch(seenGround({ Meadow: [3, 128] }));
    expect(held(rig)).toEqual({ Meadow: [3, 128], Shore: [255] });
    expect(rig.session.seenGround).not.toBe(before);
    expect(repaints).toBe(0);
  });

  it('stays through a door, and goes with the dreamer, so the next one played starts from their own', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(seenGround({ Meadow: [1], Shore: [255] }));
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect(held(rig)).toEqual({ Meadow: [1], Shore: [255] });

    rig.controller.onTeardown?.();
    rig.controller.dispatch(enterSpaceFrame());
    expect(held(rig)).toEqual({});
    rig.controller.dispatch(seenGround({ Meadow: [2] }));
    expect(held(rig)).toEqual({ Meadow: [2] });
  });
});

describe('chat lines from what changed', () => {
  const purse = (coins: number) => inventoryFrame(carrying({ coins }));

  it('says nothing for the first frames after enterSpace, whatever they hold', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(purse(100));
    rig.controller.dispatch(progressionFrame('fighter', { strike: 3 }));

    expect(rig.controller.chatHistory).toEqual([]);
    expect(rig.session.progression.role).toBe('fighter');

    // Nor after a door: the new space's first frames restate what the player already knew.
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(purse(100));
    rig.controller.dispatch(progressionFrame('fighter', { strike: 3 }));
    expect(rig.controller.chatHistory).toEqual([]);
  });

  it('reports a larger purse by what was gained, and nothing for a smaller one', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(purse(100));
    rig.controller.dispatch(purse(106));
    rig.controller.dispatch(purse(90));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'coinsGained', coins: 6 }]);
  });

  it("reports a turn-in's coins, then each item it gave", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(purse(100));
    const tunic = { kind: 'item', baseId: 'tunic', tier: 1, rarity: 'rare' } as const;
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 160, bag: [item('tunic')] }), { rewarded: [tunic] }));
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'coinsGained', coins: 60 },
      { kind: 'rewarded', contents: tunic },
    ]);
  });

  it("tells of the experience each progression after a space's first gathered, across the levels it rose, and says a level reached in chat", () => {
    const rig = makeRig();
    const heard: [number, { from: number; to: number } | undefined][] = [];
    rig.session.onExperienceGained = (gathered, rose) => heard.push([gathered, rose]);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined, {}, 3, 100));
    rig.controller.dispatch(progressionFrame(undefined, {}, 3, 160));
    // Level 3 asks 2040 and level 4 asks 2275, so rising to 5 with 30 over is 1880 + 2275 + 30.
    rig.controller.dispatch(progressionFrame(undefined, {}, 5, 30));
    expect(heard).toEqual([
      [60, undefined],
      [4185, { from: 3, to: 5 }],
    ]);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'levelReached', level: 5 }]);

    // A door's first progression states where the player stands, and tells of nothing.
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined, {}, 6));
    expect([heard.length, rig.controller.chatHistory.length]).toEqual([2, 1]);
  });

  it('says a nightmare driven off too weak to teach the player anything, of a kind this build knows', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch({ tag: 'noExperience', payload: { monsterKind: 'wolf' } });
    rig.controller.dispatch({ tag: 'noExperience', payload: { monsterKind: 'sand-wyrm' } });
    expect(rig.controller.chatHistory).toEqual([{ kind: 'noExperience', monsterKind: 'wolf' }]);
  });

  it('reports a new role and a new rank', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined, {}, 2));

    rig.controller.dispatch(progressionFrame('fighter', { strike: 1 }, 2));
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'becameRole', role: 'fighter' },
      { kind: 'rankGained', talentId: 'strike', rank: 1 },
    ]);

    // Experience alone is no news here; a rank spent is.
    rig.controller.dispatch(progressionFrame('fighter', { strike: 1 }, 2, 10));
    rig.controller.dispatch(progressionFrame('fighter', { strike: 2 }, 2, 10));
    expect(rig.controller.chatHistory.slice(2)).toEqual([{ kind: 'rankGained', talentId: 'strike', rank: 2 }]);
  });

  /** A `quests` frame holding the quest, with that much done toward each of its objectives. */
  const holding = (questId: string, progress: number[]): SomnioMessage => ({
    tag: 'quests',
    payload: { active: [{ questId, progress }], done: [], bounties: [] },
  });

  it("says each hidden place found, never which, and a quest done with where to turn it in, but not the place that finishes it, nor a join's first frame", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(holding('mystic-trial', [0, 1, 0]));
    expect(rig.controller.chatHistory).toEqual([]);

    rig.controller.dispatch(holding('mystic-trial', [1, 1, 0]));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'placeFound', found: 2, total: 3 }]);
    rig.controller.dispatch(holding('mystic-trial', [1, 1, 1]));
    // Tacita stands in no sector this client holds, so the committed world names her.
    expect(rig.controller.chatHistory.slice(1)).toEqual([{ kind: 'questDone', questId: 'mystic-trial', turnIn: 'Tacita' }]);

    // A quest taken on already done says nothing, nor does one given up.
    rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'fighter-trial', progress: [1] }], done: [], bounties: [] } });
    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [] } });
    expect(rig.controller.chatHistory).toHaveLength(2);

    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(holding('mystic-trial', [1, 1, 1]));
    expect(rig.controller.chatHistory).toHaveLength(2);

    // The hives of the Bee Fields are no hidden places, though they are reached one by one too.
    const news: string[] = [];
    rig.session.onQuestNews = ({ kind }) => news.push(kind);
    rig.controller.dispatch(holding('tell-the-bees', [0, 0, 0]));
    rig.controller.dispatch(holding('tell-the-bees', [0, 1, 0]));
    expect(news).toEqual(['accepted', 'progress']);
    expect(rig.controller.chatHistory).toHaveLength(2);
  });

  it("tells the HUD of each line that came further and each quest done, but not of a join's first frame, nor of a count set back", () => {
    const rig = makeRig();
    const news: unknown[] = [];
    rig.session.onQuestNews = (told) =>
      news.push(
        told.kind === 'freeFacing'
          ? told.kind
          : told.kind === 'progress'
            ? [told.held.questId, told.line.done, told.line.goal]
            : [told.held.questId, told.kind],
      );
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(holding('restless-graves', [1]));
    expect(news).toEqual([]);

    rig.controller.dispatch(holding('restless-graves', [2]));
    rig.controller.dispatch(holding('restless-graves', [2]));
    rig.controller.dispatch(holding('mystic-trial', [0, 1, 0]));
    rig.controller.dispatch(holding('mystic-trial', [1, 1, 0]));
    rig.controller.dispatch(holding('mystic-trial', [1, 1, 1]));
    rig.controller.dispatch(holding('follow-through-task', [2]));
    rig.controller.dispatch(holding('follow-through-task', [0]));
    expect(news).toEqual([
      ['restless-graves', 2, 4],
      ['mystic-trial', 'accepted'],
      ['mystic-trial', 2, 3],
      ['mystic-trial', 'done'],
      ['follow-through-task', 'accepted'],
    ]);
  });

  it("tells the HUD of each quest taken on, and of no line of it however far it has come, but not of the quests a join's first frame holds", () => {
    const rig = makeRig();
    const news: QuestNews[] = [];
    rig.session.onQuestNews = (told) => news.push(told);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(holding('restless-graves', [1]));
    expect(news).toEqual([]);

    // Two taken on in one frame, each its own news in the log's order, the one already part done with no line of it.
    rig.controller.dispatch({
      tag: 'quests',
      payload: {
        active: [
          { questId: 'restless-graves', progress: [1] },
          { questId: 'newcomer-errand', progress: [1, 0, 0, 0, 0] },
          { questId: 'mystic-trial', progress: [0, 1, 0] },
        ],
        done: [],
        bounties: [],
      },
    });
    expect(news).toEqual([
      { kind: 'accepted', held: { questId: 'newcomer-errand', progress: [1, 0, 0, 0, 0] } },
      { kind: 'accepted', held: { questId: 'mystic-trial', progress: [0, 1, 0] } },
    ]);
    // Taking a quest on says nothing in the chat, not even a hidden place already found.
    expect(rig.controller.chatHistory).toEqual([]);

    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(holding('follow-through-task', [0]));
    expect(news).toHaveLength(2);
  });

  it("tells the HUD of a quest turned in once the frames answering it have arrived, with what it paid, but not at a join's first frames", () => {
    const rig = makeRig();
    const news: QuestNews[] = [];
    // Each quest held here is taken on after the baseline, which is news of its own.
    rig.session.onQuestNews = (told) => {
      if (told.kind === 'turnedIn') news.push(told);
    };
    const turnedIn = (questId: string): SomnioMessage => ({ tag: 'quests', payload: { active: [], done: [questId], bounties: [] } });
    const gathered = (experience: number): SomnioMessage => progressionFrame('fighter', { strike: 1 }, 4, experience);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(purse(100));
    rig.controller.dispatch(gathered(0));
    rig.controller.dispatch(holding('into-the-crypt', [1, 1]));

    // The `quests` frame, then the experience's `progression` frame, then the `inventory` frame carrying the coins and the item: one turn-in.
    rig.controller.dispatch(turnedIn('into-the-crypt'));
    rig.controller.dispatch(gathered(60));
    expect(news).toEqual([]);
    const sabre = { kind: 'item', baseId: 'sabre', tier: 3, rarity: 'rare' } as const;
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 350, bag: [item('sabre')] }), { rewarded: [sabre] }));
    expect(news).toEqual([
      {
        kind: 'turnedIn',
        held: { questId: 'into-the-crypt', progress: [1, 1] },
        experience: turnInExperience('into-the-crypt', 4),
        coins: 250,
        items: [sabre],
      },
    ]);
    // The chat says the coins and the item as before.
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'coinsGained', coins: 250 },
      { kind: 'rewarded', contents: sabre },
    ]);

    // A quest that pays nothing but experience sends no `inventory` frame, so its `quests` frame is the turn-in.
    rig.controller.dispatch(holding('follow-through-task', [3]));
    rig.controller.dispatch(turnedIn('follow-through-task'));
    expect(news.slice(1)).toEqual([
      {
        kind: 'turnedIn',
        held: { questId: 'follow-through-task', progress: [3] },
        experience: turnInExperience('follow-through-task', 4),
        coins: undefined,
        items: [],
      },
    ]);

    // A turn-in still waiting as the player changes space is never told, nor is the new space's first `quests` frame.
    rig.controller.dispatch(holding('restless-graves', [4]));
    rig.controller.dispatch(turnedIn('restless-graves'));
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(purse(410));
    rig.controller.dispatch(holding('cracked-skulls', [3]));
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(turnedIn('cracked-skulls'));
    rig.controller.dispatch(purse(500));
    expect(news).toHaveLength(2);
  });

  it('marks every carrier of a quest in view by what it has for the player, and none once the session ends', () => {
    const rig = makeRig();
    const marked = () => rig.questMarkers.at(-1);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined));
    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [] } });
    expect(marked()).toEqual(new Map());
    const npcs = [
      ['npc:EdariaFighterHall/pugnax', 'fighterMaster'],
      ['npc:EdariaHealerHall/sana', 'healerMaster'],
      ['npc:EdariaLibrary/libus', undefined],
      ['npc:EdariaMysticTower/tacita', 'mysticMaster'],
      ['npc:Graveyard/memor', undefined],
      ['npc:EdariaShop/mercus', 'shopkeeper'],
    ] as const;
    for (const [id, service] of npcs) rig.controller.dispatch(entityFrame({ id, kind: 'npc', ...(service === undefined ? {} : { service }) }));
    expect(marked()).toEqual(
      new Map([
        ['npc:EdariaFighterHall/pugnax', 'offer'],
        ['npc:EdariaHealerHall/sana', 'offer'],
        ['npc:EdariaLibrary/libus', 'offer'],
        ['npc:EdariaMysticTower/tacita', 'offer'],
        ['npc:Graveyard/memor', 'offer'],
      ]),
    );
    rig.controller.dispatch(holding('fighter-trial', [0]));
    expect(marked()).toEqual(
      new Map([
        ['npc:EdariaFighterHall/pugnax', 'inProgress'],
        ['npc:EdariaLibrary/libus', 'offer'],
        ['npc:Graveyard/memor', 'offer'],
      ]),
    );
    rig.controller.dispatch(holding('fighter-trial', [1]));
    expect(marked()).toEqual(
      new Map([
        ['npc:EdariaFighterHall/pugnax', 'turnIn'],
        ['npc:EdariaLibrary/libus', 'offer'],
        ['npc:Graveyard/memor', 'offer'],
      ]),
    );
    rig.controller.onTeardown?.();
    expect(marked()).toEqual(new Map());
  });

  it("marks an NPC carrying the bounty board with an offer of the day's bounties as it comes into view, and none once it leaves", () => {
    const bounty = { day: 3, land: 'Meadow', monsterKind: 'ghost', objective: 'driveOff', count: 2, reward: { coins: 24, gear: 1 } } as const;
    const crier = 'npc:Meadow/crier';
    const rig = makeRig();
    const marked = () => rig.questMarkers.at(-1)?.get(crier);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined));
    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [bounty] } });
    expect(marked()).toBeUndefined();
    rig.controller.dispatch(entityFrame({ id: crier, kind: 'npc', name: 'Crier', service: 'bountyBoard' }));
    expect(marked()).toBe('bountyOffer');
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: crier, leftGame: false } });
    expect(marked()).toBeUndefined();
  });
});

describe('interface sounds', () => {
  const SWORD = item('sword');
  const fighter = (talents: Readonly<Record<string, number>>): SomnioMessage => progressionFrame('fighter', talents, 3);
  const holding = (...active: { questId: string; progress: number[] }[]): SomnioMessage => ({ tag: 'quests', payload: { active, done: [], bounties: [] } });
  const turnedIn = (questId: string): SomnioMessage => ({ tag: 'quests', payload: { active: [], done: [questId], bounties: [] } });

  /** A Fighter with a sword in the bag and a quest under way, the join's baseline frames arrived, and every cue the session plays. */
  function joined(): { rig: Rig; cues: CueId[] } {
    const rig = makeRig();
    const cues: CueId[] = [];
    rig.session.onInterfaceSound = (cue) => cues.push(cue);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 100, bag: [SWORD] })));
    rig.controller.dispatch(fighter({ strike: 1 }));
    rig.controller.dispatch(holding({ questId: 'restless-graves', progress: [1] }));
    return { rig, cues };
  }

  it("plays none for a join's baseline frames, nor for a new space's, whatever they hold", () => {
    const { rig, cues } = joined();
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 160, worn: [SWORD] })));
    rig.controller.dispatch(fighter({ strike: 2, guard: 1 }));
    rig.controller.dispatch(holding({ questId: 'restless-graves', progress: [4] }, { questId: 'cracked-skulls', progress: [0] }));
    expect(cues).toEqual([]);
  });

  it.each<[string, SomnioMessage[], SomnioMessage, CueId]>([
    ['an `inventory` frame wearing a sword newly', [], inventoryFrame(carrying({ coins: 100, worn: [SWORD] })), 'ui-equip-blade'],
    [
      'an `inventory` frame picking a drop up',
      [],
      inventoryFrame(carrying({ coins: 100, bag: [SWORD, item('dagger')] }), { pickedUp: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'common' } }),
      'ui-pickup',
    ],
    [
      'an `inventory` frame dropping an item',
      [],
      inventoryFrame(carrying({ coins: 100 }), { dropped: { kind: 'item', baseId: 'sword', tier: 1, rarity: 'common' } }),
      'ui-drop',
    ],
    [
      'an `inventory` frame picking coins up',
      [],
      inventoryFrame(carrying({ coins: 140, bag: [SWORD] }), { pickedUp: { kind: 'coins', amount: 40 } }),
      'ui-coin',
    ],
    ['an `inventory` frame throwing coins', [], inventoryFrame(carrying({ coins: 60, bag: [SWORD] }), { dropped: { kind: 'coins', amount: 40 } }), 'ui-coin'],
    ['a repair', [], inventoryFrame(carrying({ coins: 90, bag: [SWORD] }), { trade: { kind: 'repaired', coins: 10 } }), 'ui-repair'],
    ['a sale', [], inventoryFrame(carrying({ coins: 130 }), { trade: { kind: 'sold', baseId: 'sword', tier: 1, rarity: 'common', coins: 30 } }), 'ui-coin'],
    [
      'a `quests` frame adding a quest',
      [],
      holding({ questId: 'restless-graves', progress: [1] }, { questId: 'cracked-skulls', progress: [0] }),
      'ui-quest-accept',
    ],
    ['a `quests` frame moving a quest to done', [], holding({ questId: 'restless-graves', progress: [4] }), 'ui-quest-ready'],
    [
      "the turn-in's `inventory` frame",
      [holding({ questId: 'restless-graves', progress: [4] }), turnedIn('restless-graves')],
      inventoryFrame(carrying({ coins: 160, bag: [SWORD] })),
      'ui-quest-complete',
    ],
    ["a `progression` frame with a talent's first rank", [], fighter({ strike: 1, guard: 1 }), 'ui-learn'],
    ["a `progression` frame with a further rank in a talent the join's baseline held", [], fighter({ strike: 2 }), 'ui-rank-up'],
    ['a door refused', [], { tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } }, 'ui-error'],
  ])('plays one cue for %s', (_label, before, frame, cue) => {
    const { rig, cues } = joined();
    for (const message of before) rig.controller.dispatch(message);
    cues.length = 0;
    rig.controller.dispatch(frame);
    expect(cues).toEqual([cue]);
  });
});

describe('a quest shared with the player', () => {
  const BOUNTY = { day: 3, land: 'Meadow', monsterKind: 'ghost', objective: 'driveOff', count: 2, reward: { coins: 24 } } as const;
  const offered = (questId: string, offerId = 7): SomnioMessage => ({ tag: 'questOffer', payload: { offerId, fromName: 'Bren', questId } });
  const offeredBounty = (definition: BountyMessage, offerId = 7, questId = bountyId(definition)): SomnioMessage => ({
    tag: 'questOffer',
    payload: { offerId, fromName: 'Bren', questId, definition },
  });
  /** A bounty of the day that is none of the player's own. */
  const SHARED = { ...BOUNTY, land: 'Barrow', monsterKind: 'wolf' } as const;

  /** A player standing in a space whose bounty of the day is `BOUNTY`. */
  function joined(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [BOUNTY] } });
    return rig;
  }

  it('keeps the offer with who shared it and when it ends, and answers it by its id, once', () => {
    const rig = joined();
    rig.now = 1000;
    rig.controller.dispatch(offered('restless-graves'));
    expect(rig.session.questOffer()).toEqual({
      offerId: 7,
      fromName: 'Bren',
      questId: 'restless-graves',
      bounty: undefined,
      endsAtMs: 1000 + QUEST_OFFER_SECONDS * 1000,
    });

    rig.session.answerQuestOffer(7, true);
    expect(rig.sent.at(-1)).toEqual({ tag: 'answerQuestOffer', payload: { offerId: 7, take: true } });
    expect(rig.session.questOffer()).toBeUndefined();
    rig.sent.length = 0;
    rig.session.answerQuestOffer(7, false);
    expect(rig.sent).toEqual([]);
  });

  it('reads a shared bounty from its definition, and leaves one without its own or a quest it does not know unshown, in place of the offer before', () => {
    const rig = joined();
    rig.controller.dispatch(offeredBounty(SHARED, 1));
    expect(rig.session.questOffer()).toMatchObject({ offerId: 1, questId: bountyIdOf(SHARED), bounty: SHARED });

    const unread = [offered(bountyIdOf(SHARED), 2), offeredBounty(BOUNTY, 2, bountyIdOf(SHARED)), offeredBounty({ ...SHARED, monsterKind: 'dragon' }, 2)];
    for (const offer of unread) {
      rig.controller.dispatch(offered('restless-graves', 1));
      rig.controller.dispatch(offer);
      expect(rig.session.questOffer()).toBeUndefined();
    }
    rig.controller.dispatch(offered('restless-graves', 3));
    rig.controller.dispatch(offered('no-such-quest', 4));
    expect(rig.session.questOffer()).toBeUndefined();
  });

  it("lets the offer go at a new space, at a fall, and at a quests frame of the day after its bounty's, which keeps a quest's", () => {
    const door = joined();
    door.controller.dispatch(offered('restless-graves'));
    door.controller.dispatch(enterSpaceFrame('Hall'));
    expect(door.session.questOffer()).toBeUndefined();

    const fall = joined();
    fall.controller.dispatch(offered('restless-graves'));
    fall.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(fall.session.questOffer()).toBeUndefined();

    const [turned, kept] = [joined(), joined()];
    turned.controller.dispatch(offeredBounty(SHARED));
    kept.controller.dispatch(offered('restless-graves'));
    for (const rig of [turned, kept]) rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [BOUNTY] } });
    expect([turned.session.questOffer()?.offerId, kept.session.questOffer()?.offerId]).toEqual([7, 7]);
    for (const rig of [turned, kept]) rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [{ ...BOUNTY, day: 4 }] } });
    expect([turned.session.questOffer(), kept.session.questOffer()?.offerId]).toEqual([undefined, 7]);
  });

  it('holds the offer for its seconds to answer, and answers nothing after', () => {
    const rig = joined();
    rig.controller.dispatch(offered('restless-graves'));
    rig.now = QUEST_OFFER_SECONDS * 1000 - 1;
    expect(rig.session.questOffer()?.offerId).toBe(7);
    rig.now += 1;
    expect(rig.session.questOffer()).toBeUndefined();
    rig.sent.length = 0;
    rig.session.answerQuestOffer(7, true);
    expect(rig.sent).toEqual([]);
  });

  it('says in chat how far a share reached, how each dreamer came out of it, and how many bounties ran out', () => {
    const rig = joined();
    rig.controller.dispatch({ tag: 'questShared', payload: { reached: 2 } });
    rig.controller.dispatch({ tag: 'questShareAnswer', payload: { questId: 'restless-graves', name: 'Cara', outcome: 'took' } });
    rig.controller.dispatch({ tag: 'questShareAnswer', payload: { questId: bountyIdOf(BOUNTY), name: 'Dov', outcome: 'logFull' } });
    rig.controller.dispatch({ tag: 'questShareAnswer', payload: { questId: 'no-such-quest', name: 'Eli', outcome: 'didNotTake' } });
    rig.controller.dispatch({ tag: 'bountiesRanOut', payload: { count: 1 } });
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'questShared', reached: 2 },
      { kind: 'questShareAnswer', name: 'Cara', questId: 'restless-graves', outcome: 'took' },
      { kind: 'questShareAnswer', name: 'Dov', questId: bountyIdOf(BOUNTY), outcome: 'logFull' },
      { kind: 'bountiesRanOut', count: 1 },
    ]);
    expect(rig.controller.chatHistory.map(chatLineCategory)).toEqual(['itemInfo', 'itemInfo', 'itemInfo', 'itemInfo']);
  });

  const holding = (questId: string): SomnioMessage => ({ tag: 'quests', payload: { active: [{ questId, progress: [0] }], done: [], bounties: [BOUNTY] } });

  it('says in chat which quest the player took on from whom once a quests frame holds it, after any frame that does not, and once only', () => {
    const rig = joined();
    const graves = (progress: number) => ({ questId: 'restless-graves', progress: [progress] });
    const withBounty: SomnioMessage = {
      tag: 'quests',
      payload: { active: [graves(1), { questId: bountyIdOf(BOUNTY), progress: [0], definition: BOUNTY }], done: [], bounties: [BOUNTY] },
    };
    rig.controller.dispatch({ tag: 'quests', payload: { active: [graves(0)], done: [], bounties: [BOUNTY] } });
    rig.controller.dispatch(offeredBounty(BOUNTY));
    rig.session.answerQuestOffer(7, true);
    rig.controller.dispatch({ tag: 'quests', payload: { active: [graves(1)], done: [], bounties: [BOUNTY] } });
    expect(rig.controller.chatHistory).toEqual([]);
    rig.controller.dispatch(withBounty);
    rig.controller.dispatch({ tag: 'quests', payload: { active: [graves(1)], done: [], bounties: [BOUNTY] } });
    rig.controller.dispatch(withBounty);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'questTakenFrom', questId: bountyIdOf(BOUNTY), fromName: 'Bren' }]);
    expect(rig.controller.chatHistory.map(chatLineCategory)).toEqual(['itemInfo']);
  });

  it('says nothing of a take the server refused once its seconds to answer ran out, nor of one a new space ended, when the quest is later taken on elsewhere', () => {
    const refused = joined();
    refused.controller.dispatch(offered('restless-graves'));
    refused.session.answerQuestOffer(7, true);
    refused.controller.dispatch(holding('cracked-skulls'));
    refused.now = QUEST_OFFER_SECONDS * 1000;
    refused.controller.dispatch(holding('restless-graves'));

    const door = joined();
    door.controller.dispatch(offered('restless-graves'));
    door.session.answerQuestOffer(7, true);
    door.controller.dispatch(enterSpaceFrame('Hall'));
    door.controller.dispatch({ tag: 'quests', payload: { active: [], done: [], bounties: [BOUNTY] } });
    door.controller.dispatch(holding('restless-graves'));

    const passed = joined();
    passed.controller.dispatch(offered('restless-graves'));
    passed.session.answerQuestOffer(7, false);
    passed.controller.dispatch(holding('restless-graves'));
    expect([refused, door, passed].flatMap((rig) => rig.controller.chatHistory)).toEqual([]);
  });
});

describe('the service panel', () => {
  const MASTER = 'npc:Meadow/pugnax';
  const LIBUS = 'npc:EdariaLibrary/libus';

  /** Joins a meadow with a master a step south of the player, and clicks him. */
  function atMaster(): { rig: Rig; tick: (count?: number) => void } {
    const rig = makeRig();
    let time = 0;
    const tick = (count = 1): void => {
      for (let index = 0; index < count; index += 1) {
        rig.session.runTick(time);
        time += 100;
      }
    };
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame({ facing: 30 }));
    rig.controller.dispatch(entityFrame({ id: MASTER, kind: 'npc', name: 'Pugnax', x: 10.3, z: 10.6, service: 'fighterMaster' }));
    rig.session.pressEntity(MASTER);
    tick(3);
    return { rig, tick };
  }

  it('opens on a click at an NPC with a service, speaking to them, without closing the input gate or stopping the player', () => {
    const { rig, tick } = atMaster();
    expect(rig.sent).toContainEqual({ tag: 'interact', payload: { carrierId: MASTER } });
    expect(rig.session.servicePanel?.id).toBe(MASTER);
    expect(rig.controller.presentedOverlay).toBeUndefined();

    tapGround(rig, UP_SCREEN);
    const before = rig.controller.entities.get('self')!.position;
    tick(2);
    expect(rig.controller.entities.get('self')!.position).not.toEqual(before);
    expect(rig.session.servicePanel?.id).toBe(MASTER);
  });

  it('speaks to an NPC with nothing to offer, and opens nothing', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'npc:Meadow/libus', kind: 'npc', x: 10.3, z: 10.6 }));
    rig.session.pressEntity('npc:Meadow/libus');
    expect(rig.sent.filter((message) => message.tag !== 'move')).toEqual([
      { tag: 'target', payload: { targetId: 'npc:Meadow/libus' } },
      { tag: 'interact', payload: { carrierId: 'npc:Meadow/libus' } },
    ]);
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it('only selects an NPC beyond speaking distance: no word and no panel', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: MASTER, kind: 'npc', x: 10, z: 12.1, service: 'fighterMaster' }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.pressEntity(MASTER);
    rig.session.runTick(0);
    expect(rig.sent.filter((message) => message.tag !== 'move')).toEqual([{ tag: 'target', payload: { targetId: MASTER } }]);
    expect(rig.session.target).toBe(MASTER);
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it('sends each request to the NPC it is open for', () => {
    const { rig } = atMaster();
    rig.sent.length = 0;
    rig.session.acceptQuest('fighter-trial');
    rig.session.turnInQuest('follow-through-task');
    rig.session.resetTalents();
    rig.session.abandonQuest('fighter-trial');
    expect(rig.sent).toEqual([
      { tag: 'acceptQuest', payload: { carrierId: MASTER, questId: 'fighter-trial' } },
      { tag: 'turnInQuest', payload: { carrierId: MASTER, questId: 'follow-through-task' } },
      { tag: 'resetTalents', payload: { carrierId: MASTER } },
      { tag: 'abandonQuest', payload: { questId: 'fighter-trial' } },
    ]);
  });

  it('closes when the player walks out of speaking distance', () => {
    const { rig, tick } = atMaster();
    tapGround(rig, UP_SCREEN);
    tick(4);
    expect(rig.session.servicePanel?.id).toBe(MASTER);
    // Facing the master they leave, the player backs away at half pace.
    tick(12);
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it('closes on a new space and on falling', () => {
    const door = atMaster();
    door.rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect(door.rig.session.servicePanel).toBeUndefined();

    const fall = atMaster();
    fall.rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(fall.rig.session.servicePanel).toBeUndefined();
  });

  it('sends nothing to a master once it is closed', () => {
    const { rig } = atMaster();
    rig.session.closeServicePanel();
    rig.sent.length = 0;
    rig.session.acceptQuest('fighter-trial');
    rig.session.turnInQuest('fighter-trial');
    rig.session.resetTalents();
    expect(rig.sent).toEqual([]);
  });

  /** A level-12 Fighter's progression on the path, or none, holding the talents named at their ranks, with the bar's places. */
  const fighterAt = (spec: Spec | undefined, talents: Record<string, number>, bar: (AbilityId | undefined)[], level = 12): SomnioMessage => ({
    tag: 'progression',
    payload: {
      level,
      experience: 0,
      role: 'fighter',
      ...(spec === undefined ? {} : { spec }),
      talents: Object.entries(talents).map(([talentId, rank]) => ({ talentId, rank })),
      bar: barMessage(bar),
    },
  });

  it("asks the master for one of the role's paths from level 10, outside a fight, and only one a full bag leaves room to take", () => {
    const { rig } = atMaster();
    const chosen = (): SomnioMessage[] => rig.sent.filter((message) => message.tag === 'chooseSpec');
    rig.controller.dispatch(fighterAt(undefined, { strike: 1 }, [], 9));
    rig.session.chooseSpec('fighter-blades');
    rig.controller.dispatch(fighterAt(undefined, { strike: 1 }, []));
    rig.session.chooseSpec('healer-mender');
    rig.controller.dispatch({ tag: 'fight', payload: { on: true } });
    rig.session.chooseSpec('fighter-blades');
    expect(chosen()).toEqual([]);
    rig.controller.dispatch({ tag: 'fight', payload: { on: false } });
    rig.session.chooseSpec('fighter-blades');
    expect(chosen()).toEqual([{ tag: 'chooseSpec', payload: { carrierId: MASTER, spec: 'fighter-blades' } }]);

    // A Twinblade's second sword goes to the bag on the Shieldbearer's path, so a full bag refuses it.
    rig.controller.dispatch(fighterAt('fighter-blades', { strike: 1 }, []));
    const full = Array.from({ length: 24 }, (_, place) => item('cap', `cap-${place}`));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword', 'sword-1'), item('sword', 'sword-2')], bag: full, spec: 'fighter-blades' })));
    rig.sent.length = 0;
    rig.session.chooseSpec('fighter-tank');
    rig.session.chooseSpec('fighter-blades');
    expect(chosen()).toEqual([]);
  });

  it('says a path taken, with what went to the bag and an ability of it that found no empty place, and its talents as left on a return', () => {
    const { rig } = atMaster();
    const taken: PathTaken[] = [];
    rig.session.onPathTaken = (news) => taken.push(news);
    const five = { strike: 1, lunge: 1, brace: 1, rally: 1, cleave: 1, challenge: 1 };
    const full: (AbilityId | undefined)[] = ['lunge', 'brace', 'rally', 'cleave', 'challenge'];
    rig.controller.dispatch(fighterAt('fighter-blades', five, full));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword', 'sword-1'), item('sword', 'sword-2')], spec: 'fighter-blades' })));
    rig.session.chooseSpec('fighter-tank');
    rig.controller.dispatch(fighterAt('fighter-tank', five, full));
    expect(taken).toEqual([{ spec: 'fighter-tank', again: false, stowed: [item('sword', 'sword-2')], waiting: 'shield-wall' }]);
    expect(rig.session.unplacedAbility).toBe('shield-wall');
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'becamePath', spec: 'fighter-tank' });

    rig.controller.dispatch(fighterAt('fighter-tank', five, ['shield-wall', 'brace', 'rally', 'cleave', 'challenge']));
    expect(rig.session.unplacedAbility).toBeUndefined();

    // Back on the path of two weapons, taken before.
    rig.controller.dispatch(fighterAt('fighter-blades', five, full));
    expect(taken.at(-1)).toEqual({ spec: 'fighter-blades', again: true, stowed: [], waiting: 'flurry' });
  });

  it('forgets on a teardown the paths had in use, the ability waiting in the book, and the path asked for, so the next character starts afresh', () => {
    const { rig } = atMaster();
    const taken: PathTaken[] = [];
    rig.session.onPathTaken = (news) => taken.push(news);
    const five = { strike: 1, lunge: 1, brace: 1, rally: 1, cleave: 1, challenge: 1 };
    const full: (AbilityId | undefined)[] = ['lunge', 'brace', 'rally', 'cleave', 'challenge'];
    rig.controller.dispatch(fighterAt('fighter-tank', five, full));
    rig.controller.dispatch(fighterAt('fighter-blades', five, full));
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword', 'sword-1'), item('sword', 'sword-2')], spec: 'fighter-blades' })));
    rig.session.chooseSpec('fighter-tank');
    expect(rig.session.unplacedAbility).toBe('flurry');

    rig.controller.onTeardown?.();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(fighterAt('fighter-blades', five, full));
    expect(rig.session.unplacedAbility).toBeUndefined();
    rig.controller.dispatch(fighterAt('fighter-tank', five, full));
    expect(taken.at(-1)).toEqual({ spec: 'fighter-tank', again: false, stowed: [], waiting: 'shield-wall' });
  });

  it("says the points a reset gave back in the role's tree and the path's in use, and tells the points now left to spend", () => {
    const { rig } = atMaster();
    const resets: number[] = [];
    rig.session.onTalentsReset = (points) => resets.push(points);
    rig.controller.dispatch(fighterAt('fighter-tank', { strike: 3, guard: 2, riposte: 2, 'alternating-hands': 1 }, []));
    rig.controller.dispatch(fighterAt('fighter-tank', { strike: 1, 'alternating-hands': 1 }, []));
    // Four role points and two of the Shieldbearer's come back, and the Twinblade's point stays where it was.
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'talentsReset', master: 'Pugnax', points: 6 });
    expect(resets).toEqual([11]);
  });

  it("puts the bar's five places, but never in a fight or with an ability the build does not know", () => {
    const { rig } = atMaster();
    const set = (): SomnioMessage[] => rig.sent.filter((message) => message.tag === 'setBar');
    rig.controller.dispatch(fighterAt(undefined, { strike: 1, lunge: 1, brace: 1 }, ['lunge', 'brace']));
    rig.session.setBar([undefined, 'brace', undefined, 'lunge', undefined]);
    rig.session.setBar(['cleave', undefined, undefined, undefined, undefined]);
    rig.controller.dispatch({ tag: 'fight', payload: { on: true } });
    rig.session.setBar(['brace', undefined, undefined, undefined, undefined]);
    expect(set()).toEqual([{ tag: 'setBar', payload: { places: [{}, { abilityId: 'brace' }, {}, { abilityId: 'lunge' }, {}] } }]);
  });

  it('keeps a newly learned ability that found no empty place waiting in the book until it has one', () => {
    const { rig } = atMaster();
    const four = { strike: 1, lunge: 1, brace: 1, rally: 1, cleave: 1 };
    rig.controller.dispatch(fighterAt('fighter-blades', four, ['flurry', 'lunge', 'brace', 'rally', 'cleave']));
    rig.controller.dispatch(fighterAt('fighter-blades', { ...four, challenge: 1 }, ['flurry', 'lunge', 'brace', 'rally', 'cleave']));
    expect(rig.session.unplacedAbility).toBe('challenge');
    rig.controller.dispatch(fighterAt('fighter-blades', { ...four, challenge: 1 }, ['flurry', 'lunge', 'challenge', 'rally', 'cleave']));
    expect(rig.session.unplacedAbility).toBeUndefined();
  });

  it('keeps the reminder through a placing the server refuses, and forgets it once a progression shows the ability on the bar', () => {
    const { rig } = atMaster();
    const four = { strike: 1, lunge: 1, brace: 1, rally: 1, cleave: 1 };
    const full: (AbilityId | undefined)[] = ['flurry', 'lunge', 'brace', 'rally', 'cleave'];
    rig.controller.dispatch(fighterAt('fighter-blades', four, full));
    rig.controller.dispatch(fighterAt('fighter-blades', { ...four, challenge: 1 }, full));
    rig.session.setBar(['challenge', 'lunge', 'brace', 'rally', 'cleave']);
    expect(rig.sent.at(-1)?.tag).toBe('setBar');
    expect(rig.session.unplacedAbility).toBe('challenge');

    rig.controller.dispatch(fighterAt('fighter-blades', { ...four, challenge: 1 }, ['challenge', 'lunge', 'brace', 'rally', 'cleave']));
    rig.controller.dispatch(fighterAt('fighter-blades', { ...four, challenge: 1 }, full));
    expect(rig.session.unplacedAbility).toBeUndefined();
  });

  it("says the player's Shade fell as it falls, and nothing as it is sent away standing", () => {
    const { rig } = atMaster();
    const shade = 'summon:self';
    rig.controller.dispatch(entityFrame({ id: shade, kind: 'summon', name: 'Shade', ownerId: 'self', x: 11, z: 10 }));
    expect(rig.session.shade).toEqual({ health: 1, fallen: false });
    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: shade, health: 0.25 } });
    expect(rig.session.shade).toEqual({ health: 0.25, fallen: false });
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: shade, leftGame: false } });
    expect(rig.session.shade).toBeUndefined();
    expect(rig.controller.chatHistory.filter((line) => line.kind === 'shadeFell')).toEqual([]);

    rig.controller.dispatch(entityFrame({ id: shade, kind: 'summon', name: 'Shade', ownerId: 'self', x: 11, z: 10 }));
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: shade, condition: 'fallen' } });
    expect(rig.session.shade).toEqual({ health: 0, fallen: true });
    expect(rig.controller.chatHistory.filter((line) => line.kind === 'shadeFell')).toEqual([{ kind: 'shadeFell', seconds: 30 }]);
  });

  it('trades with no master', () => {
    const { rig } = atMaster();
    rig.sent.length = 0;
    rig.session.buy('dagger');
    rig.session.sell('cudgel');
    expect(rig.sent).toEqual([]);
    expect(rig.session.tradeLocked()).toBe(false);
  });
  it.each([
    ['Libus', 'npc:EdariaLibrary/libus'],
    ['Memor', 'npc:Graveyard/memor'],
  ])('opens at %s, who carries no service of his own but gives and takes quests', (name, carrierId) => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: carrierId, kind: 'npc', name, x: 10.3, z: 10.6 }));
    rig.session.pressEntity(carrierId);
    expect(rig.sent).toContainEqual({ tag: 'interact', payload: { carrierId } });
    expect(rig.session.servicePanel).toEqual({ id: carrierId, name, position: { x: 10.3, z: 10.6 }, service: undefined });
    rig.session.acceptQuest('newcomer-errand');
    expect(rig.sent.at(-1)).toEqual({ tag: 'acceptQuest', payload: { carrierId, questId: 'newcomer-errand' } });
  });

  it("closes a carrier's panel as its last quest for the player is turned in, when it has no service of its own", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    // Verna, her own quests turned in, takes in the word Libus sends east, her last quest for the player.
    const verna = 'npc:BlossomMeadow/verna';
    const vernas = QUEST_IDS.filter((questId) => quest(questId).giver === verna);
    rig.controller.dispatch({
      tag: 'quests',
      payload: { active: [{ questId: 'east-of-the-gate', progress: [1] }], done: ['newcomer-errand', ...vernas], bounties: [] },
    });
    rig.controller.dispatch(entityFrame({ id: verna, kind: 'npc', name: 'Verna', x: 10.3, z: 10.6 }));
    rig.session.pressEntity(verna);
    expect(rig.session.servicePanel?.id).toBe(verna);

    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: ['newcomer-errand', ...vernas, 'east-of-the-gate'], bounties: [] } });
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it('speaks to a carrier of quests with nothing left for the player, and opens nothing', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'quests', payload: { active: [], done: ['newcomer-errand', 'east-of-the-gate'], bounties: [] } });
    rig.controller.dispatch(entityFrame({ id: LIBUS, kind: 'npc', name: 'Libus', x: 10.3, z: 10.6 }));
    rig.session.pressEntity(LIBUS);
    expect(rig.sent).toContainEqual({ tag: 'interact', payload: { carrierId: LIBUS } });
    expect(rig.session.servicePanel).toBeUndefined();
  });
});

describe('a thing a quest asks for', () => {
  const POT = 'thing:EarlySummer/pot-1';
  const POT_AT = { x: 16, z: 10 };
  const smoke = (progress: number, handled: string[] = []): SomnioMessage => ({
    tag: 'quests',
    payload: { active: [{ questId: 'smoke-for-the-swarm', progress: [progress], ...(handled.length === 0 ? {} : { handled }) }], done: [], bounties: [] },
  });
  const handles = (rig: Rig) => rig.sent.filter((message) => message.tag === 'handle');

  /** Joins Early Summer standing at (10, 10), with a smudge pot at (16, 10) that blocks the ground round its center, and the quest that asks for it unless `held` is false. */
  function nearPot({ held = true, blockers = [] as Blocker[], standings = [] as ReadonlyMap<string, string>[], lives = [] as boolean[] } = {}): Rig {
    const rig = makeRig({ standings, lives });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(
      sectorFrame(
        outdoorSector(
          'EarlySummer',
          { x: 0, z: 0 },
          {
            blockers,
            placements: [{ id: 'pot-1', modelId: 'box', ...POT_AT, yaw: 0, elevation: 0 }],
            things: [{ id: 'pot-1', placement: 'pot-1', group: 'smudge-pots', verb: 'light', doneModelId: 'rug' }],
          },
        ),
      ),
    );
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    if (held) rig.controller.dispatch(smoke(0));
    return rig;
  }

  it('is walked to on a press and handled once from within reach, the player turned to it', () => {
    const rig = nearPot();
    rig.session.pressThing(POT);
    expect(rig.pressMarks).toEqual([['show', POT_AT]]);
    tickUntil(rig, 0, 4000, () => handles(rig).length > 0);
    const placed = rig.controller.world!.things[0]!;
    const self = rig.controller.entities.get('self')!;
    expect(inReach(placed, self.position)).toBe(true);
    expect(handles(rig)).toEqual([{ tag: 'handle', payload: { thingId: POT } }]);
    expect(self.facing).toBeCloseTo(headingFromVector(POT_AT.x - self.position.x, POT_AT.z - self.position.z), 6);
    tickUntil(rig, 4000, 5000, () => false);
    expect(handles(rig)).toHaveLength(1);
  });

  it('is handled from the side the player comes from, stepped up to, where a wall runs off either way of it', () => {
    for (const z of [14, 6]) {
      const rig = nearPot({
        blockers: [
          { id: 'west', x: 2, z: 9.8, width: 12.9, depth: 0.4, yaw: 0 },
          { id: 'east', x: 17.1, z: 9.8, width: 2.5, depth: 0.4, yaw: 0 },
        ],
      });
      rig.controller.dispatch(entityFrame({ x: 16, z }));
      rig.session.pressThing(POT);
      tickUntil(rig, 0, 4000, () => handles(rig).length > 0);
      const self = rig.controller.entities.get('self')!;
      expect(handles(rig)).toHaveLength(1);
      expect(Math.sign(self.position.z - POT_AT.z)).toBe(Math.sign(z - POT_AT.z));
      expect(metersFrom(rig.controller.world!.things[0]!, self.position)).toBeLessThan(0.4);
    }
  });

  it('is handled by the pickup key from nearby, where no drop lies, and only while a quest asks for it', () => {
    const rig = nearPot();
    rig.session.queuePickup();
    expect(rig.session.predictor.walk, 'too far for the key').toBeUndefined();
    tapGround(rig, { x: 13.6, z: 10 });
    tickUntil(rig, 0, 4000, () => rig.session.predictor.walk === undefined);
    rig.session.queuePickup();
    tickUntil(rig, 4000, 8000, () => handles(rig).length > 0);
    expect(handles(rig)).toHaveLength(1);

    rig.controller.dispatch(smoke(1, [POT]));
    rig.session.queuePickup();
    rig.session.pressThing(POT);
    expect(handles(rig)).toHaveLength(1);
  });

  it('holds the facing on it from its beginning until it ends, whatever the cursor points at', () => {
    const rig = nearPot();
    rig.controller.dispatch(entityFrame({ x: 14.6, z: 10 }));
    const facing = (): number => rig.controller.entities.get('self')!.facing;
    const handling = (state: 'begun' | 'done'): void =>
      rig.controller.dispatch({ tag: 'handling', payload: { entityId: 'self', thingId: POT, verb: 'light', state } });
    rig.session.toggleGazeLock();
    handling('begun');
    rig.session.faceCursorAt({ x: 14.6, z: 20 });
    rig.session.runTick(0);
    rig.session.runTick(50);
    expect(facing()).toBeCloseTo(90, 6);
    handling('done');
    rig.session.runTick(100);
    expect(facing()).toBeCloseTo(0, 6);
  });

  it('shows how it stands as its sector arrives and as the quests change', () => {
    const standings: ReadonlyMap<string, string>[] = [];
    const rig = nearPot({ held: false, standings });
    expect(standings.at(-1)!.get(POT)).toBe('scenery');
    rig.controller.dispatch(smoke(0));
    expect(standings.at(-1)!.get(POT)).toBe('open');
    rig.controller.dispatch(smoke(1, [POT]));
    expect(standings.at(-1)!.get(POT)).toBe('done');
  });

  it('is told apart as the quests first come or a sector does, and as they change', () => {
    const lives: boolean[] = [];
    const rig = nearPot({ held: false, lives });
    rig.controller.dispatch(smoke(1, [POT]));
    expect(lives.every((live) => !live)).toBe(true);
    rig.controller.dispatch(smoke(2, [POT]));
    expect(lives.at(-1)).toBe(true);
  });
});

it('says how to turn and run the first time a nightmare a quest asks them to lead strikes the player facing it', () => {
  const rig = makeRig();
  const news: string[] = [];
  rig.session.onQuestNews = ({ kind }) => news.push(kind);
  rig.controller.dispatch(enterSpaceFrame());
  rig.controller.dispatch(sectorFrame(outdoorSector('Savanna', { x: 0, z: 0 })));
  rig.controller.dispatch(entityFrame());
  rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Dust Rhino', x: 11, z: 10 }));
  const strike = (hit: boolean) => rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'monster:1', targetId: 'self', hit } });
  rig.session.selectEntity('monster:1');
  strike(true);
  expect(news, 'no quest asks to lead it').toEqual([]);
  rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'show-it-your-back', progress: [0] }], done: [], bounties: [] } });
  strike(false);
  rig.session.toggleGazeLock();
  strike(true);
  expect(news, 'missed, or already turned round').toEqual([]);
  rig.session.toggleGazeLock();
  strike(true);
  strike(true);
  expect(news).toEqual(['freeFacing']);
});

describe('the bounty board', () => {
  const BOARD = 'fixture:Meadow/fixture-1';
  const BOARD_AT = { x: 16, z: 10 };
  const interacts = (rig: Rig) => rig.sent.filter((message) => message.tag === 'interact');
  const at = (rig: Rig) => rig.controller.entities.get('self')!.position;
  const away = (rig: Rig) => Math.hypot(at(rig).x - BOARD_AT.x, at(rig).z - BOARD_AT.z);

  /** Joins a meadow standing at (10, 10), with the board, or a fixture of another service, on a placement at (16, 10) that blocks the ground round its center. */
  function nearBoard(service: Service = 'bountyBoard'): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(
      sectorFrame(
        outdoorSector(
          'Meadow',
          { x: 0, z: 0 },
          {
            placements: [{ id: 'notice-board-1', modelId: 'box', ...BOARD_AT, yaw: 0, elevation: 0 }],
            fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service }],
          },
        ),
      ),
    );
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it('is walked to on a press from afar, though its center lies inside what it blocks, and used once in speaking distance, after the move that brought the player there', () => {
    const rig = nearBoard();
    rig.session.pressFixture(BOARD);
    expect(rig.session.servicePanel).toBeUndefined();
    expect(rig.pressMarks).toEqual([['show', BOARD_AT]]);
    tickUntil(rig, 0, 4000, () => interacts(rig).length > 0);
    rig.session.runTick(4050);
    expect(rig.pressMarks).toEqual([['show', BOARD_AT], ['lift']]);

    expect(away(rig)).toBeLessThanOrEqual(SOMNIO_CONSTANTS.speakingDistance);
    expect(rig.sent.slice(-3)).toEqual([
      { tag: 'move', payload: expect.objectContaining({ ...at(rig), gait: 'run' }) },
      { tag: 'interact', payload: { carrierId: BOARD } },
      stopReport(rig),
    ]);
    expect(rig.session.servicePanel).toEqual({ id: BOARD, name: undefined, position: BOARD_AT, service: 'bountyBoard' });
    expect(rig.session.target).toBeUndefined();
    tickUntil(rig, 4000, 5000, () => false);
    expect(interacts(rig)).toHaveLength(1);
  });

  it.each<[Service, CueId[]]>([
    ['bountyBoard', ['ui-open', 'ui-close']],
    ['chest', ['ui-chest-open', 'ui-chest-close']],
  ])('sounds as what it is as the player opens and closes it: %s', (service, sounds) => {
    const rig = nearBoard(service);
    const cues: CueId[] = [];
    rig.session.onInterfaceSound = (cue) => cues.push(cue);
    rig.session.pressFixture(BOARD);
    tickUntil(rig, 0, 4000, () => interacts(rig).length > 0);
    rig.session.closeServicePanel(true);
    expect(cues).toEqual(sounds);
  });

  it('is used at once on a press from within speaking distance, and closes once the player walks away', () => {
    const rig = nearBoard();
    rig.session.pressFixture(BOARD);
    tickUntil(rig, 0, 4000, () => interacts(rig).length > 0);
    rig.sent.length = 0;
    rig.session.closeServicePanel();
    rig.session.pressFixture(BOARD);
    expect(interacts(rig)).toEqual([{ tag: 'interact', payload: { carrierId: BOARD } }]);
    expect(rig.session.servicePanel?.id).toBe(BOARD);
    expect(rig.session.predictor.walk).toBeUndefined();

    tapGround(rig, { x: 4, z: 10 }, 5000);
    tickUntil(rig, 5100, 9000, () => rig.session.servicePanel === undefined);
    expect(rig.session.servicePanel).toBeUndefined();
  });

  it("is marked with an offer from the day's bounties before it is first opened, as its sector arrives too, and as in progress once they are all taken", () => {
    const bounty = { day: 3, land: 'Meadow', monsterKind: 'ghost', objective: 'driveOff', count: 2, reward: { coins: 24, gear: 1 } } as const;
    const questId = bountyIdOf(bounty);
    const quests = (active: { questId: string; progress: number[]; definition: typeof bounty }[]): SomnioMessage => ({
      tag: 'quests',
      payload: { active, done: [], bounties: [bounty] },
    });
    const rig = makeRig();
    const marked = () => rig.questMarkers.at(-1)?.get(BOARD);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(progressionFrame(undefined));
    rig.controller.dispatch(quests([]));
    expect(marked()).toBeUndefined();
    rig.controller.dispatch(
      sectorFrame(
        outdoorSector(
          'Meadow',
          { x: 0, z: 0 },
          {
            placements: [{ id: 'notice-board-1', modelId: 'box', ...BOARD_AT, yaw: 0, elevation: 0 }],
            fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
          },
        ),
      ),
    );
    expect(marked()).toBe('bountyOffer');
    rig.controller.dispatch(quests([{ questId, progress: [1], definition: bounty }]));
    expect(marked()).toBe('inProgress');
    rig.controller.dispatch(quests([{ questId, progress: [2], definition: bounty }]));
    expect(marked()).toBe('bountyTurnIn');
    expect(rig.controller.chatHistory).toEqual([{ kind: 'bountyDone' }]);
  });

  it("says a bounty done is to be turned in to its land's keeper, by name, or at the board while its land has none", () => {
    const meadow = { day: 3, land: 'Meadow', monsterKind: 'ghost', objective: 'driveOff', count: 2, reward: { coins: 24 } } as const;
    const barrow = { ...meadow, land: 'Barrow' };
    const rig = makeRig();
    const holding = (progress: number): SomnioMessage => ({
      tag: 'quests',
      payload: {
        active: [meadow, barrow].map((bounty) => ({ questId: bountyIdOf(bounty), progress: [progress], definition: bounty })),
        done: [],
        bounties: [meadow, barrow],
      },
    });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(holding(0));
    rig.controller.dispatch(holding(2));
    expect(rig.controller.chatHistory).toEqual([{ kind: 'bountyDone' }, { kind: 'bountyDone', turnIn: 'Memor' }]);
  });

  it('is not used once a new press lands on the way', () => {
    const rig = nearBoard();
    rig.session.pressFixture(BOARD);
    tickUntil(rig, 0, 300, () => false);
    rig.session.pressGround({ x: 10, z: 14 }, 350);
    rig.session.release({ x: 10, z: 14 });
    tickUntil(rig, 400, 4000, () => false);
    expect(interacts(rig)).toEqual([]);
  });
});

describe('the shop', () => {
  const MERCUS = 'npc:Meadow/mercus';
  const CUDGEL = item('cudgel');
  const DAGGER = item('dagger');

  /** A meadow with a carrier of each service named a step south of the player. */
  function among(...services: Service[]): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame({ facing: 30 }));
    for (const service of services)
      rig.controller.dispatch(entityFrame({ id: `npc:Meadow/${service}`, kind: 'npc', name: service, x: 10.3, z: 10.6, service }));
    return rig;
  }

  const sentAs = (rig: Rig, ...tags: SomnioMessage['tag'][]): SomnioMessage[] => rig.sent.filter(({ tag }) => tags.includes(tag));
  const trades = (rig: Rig) => rig.sent.filter((message) => message.tag === 'buy' || message.tag === 'sell' || message.tag === 'buyBack');

  /** Joins a meadow holding a cudgel, with Mercus a step south, and clicks him. */
  function atMercus(): { rig: Rig; repaints: () => number } {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame({ facing: 30 }));
    rig.controller.dispatch(entityFrame({ id: MERCUS, kind: 'npc', name: 'Mercus', x: 10.3, z: 10.6, service: 'shopkeeper' }));
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 100, bag: [CUDGEL] })));
    rig.session.pressEntity(MERCUS);
    rig.sent.length = 0;
    let repaints = 0;
    rig.session.onStateChanged = () => {
      repaints += 1;
    };
    return { rig, repaints: () => repaints };
  }

  it('asks the shopkeeper whose panel is open', () => {
    const { rig } = atMercus();
    rig.session.buy('dagger');
    rig.now = 5000;
    rig.session.sell(CUDGEL.id);
    rig.now = 10_000;
    rig.session.buyBack(CUDGEL.id);
    expect(trades(rig)).toEqual([
      { tag: 'buy', payload: { carrierId: MERCUS, itemId: 'dagger' } },
      { tag: 'sell', payload: { carrierId: MERCUS, itemId: CUDGEL.id } },
      { tag: 'buyBack', payload: { carrierId: MERCUS, itemId: CUDGEL.id } },
    ]);
  });

  it('announces what a trade bought, sold, or bought back, and not the coins it moved, among the item lines', () => {
    const { rig } = atMercus();
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 40, bag: [CUDGEL, DAGGER] }), { trade: { kind: 'bought', baseId: 'dagger', tier: 1, rarity: 'common', coins: 60 } }),
    );
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 70, bag: [CUDGEL] }), { trade: { kind: 'sold', baseId: 'dagger', tier: 1, rarity: 'common', coins: 30 } }),
    );
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 40, bag: [CUDGEL, DAGGER] }), { trade: { kind: 'boughtBack', baseId: 'dagger', tier: 1, rarity: 'common', coins: 30 } }),
    );
    // A set piece is named by its line's design, so its line goes into the chat line.
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 80, bag: [CUDGEL, DAGGER] }), {
        trade: { kind: 'sold', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer', coins: 40 },
      }),
    );
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'bought', baseId: 'dagger', tier: 1, coins: 60 },
      { kind: 'sold', baseId: 'dagger', tier: 1, coins: 30 },
      { kind: 'boughtBack', baseId: 'dagger', tier: 1, coins: 30 },
      { kind: 'sold', baseId: 'cap', tier: 3, line: 'healer', coins: 40 },
    ]);
    expect(rig.controller.chatHistory.map(chatLineCategory)).toEqual(['itemInfo', 'itemInfo', 'itemInfo', 'itemInfo']);
  });

  it('holds what the shopkeeper sells back as each inventory frame says, and nothing once a frame leaves it out', () => {
    const { rig } = atMercus();
    expect(rig.session.buyBackItems).toEqual([]);
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 115 }), { trade: { kind: 'sold', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 15 } }, [
        CUDGEL,
        { ...DAGGER, baseId: 'lantern' as 'dagger' },
      ]),
    );
    expect(rig.session.buyBackItems).toEqual([CUDGEL]);
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 100, bag: [CUDGEL] }), { trade: { kind: 'boughtBack', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 15 } }),
    );
    expect(rig.session.buyBackItems).toEqual([]);
  });

  it('locks every trade from the request until a moment after its answer, and redraws once it gives way', () => {
    const { rig, repaints } = atMercus();
    rig.session.buy('dagger');
    expect(repaints()).toBe(1);
    expect(rig.session.tradeLocked()).toBe(true);
    rig.session.buy('sword');
    rig.session.repair();
    expect(sentAs(rig, 'buy', 'repair')).toHaveLength(1);

    rig.now = 300;
    rig.controller.dispatch(
      inventoryFrame(carrying({ coins: 40, bag: [CUDGEL, DAGGER] }), { trade: { kind: 'bought', baseId: 'dagger', tier: 1, rarity: 'common', coins: 60 } }),
    );
    const answered = repaints();
    rig.now = 799;
    rig.session.runTick(799);
    expect(rig.session.tradeLocked()).toBe(true);
    rig.now = 800;
    rig.session.runTick(800);
    rig.session.runTick(900);
    expect(rig.session.tradeLocked()).toBe(false);
    expect(repaints() - answered).toBe(1);
    rig.session.buy('sword');
    expect(trades(rig)).toHaveLength(2);
  });

  it('sells each item at its own press and buys back at each, whatever is on its way, and settles no purchase by either', () => {
    const { rig } = atMercus();
    rig.controller.dispatch(inventoryFrame(carrying({ coins: 100, bag: [CUDGEL, DAGGER] }), {}, [item('cap')]));
    rig.session.buy('sword');
    rig.session.sell(CUDGEL.id);
    rig.session.sell(CUDGEL.id);
    rig.session.sell(DAGGER.id);
    rig.session.buyBack('cap-1');
    expect(trades(rig).map((message) => [message.tag, message.payload.itemId])).toEqual([
      ['buy', 'sword'],
      ['sell', CUDGEL.id],
      ['sell', DAGGER.id],
      ['buyBack', 'cap-1'],
    ]);

    rig.now = 200;
    for (const kind of ['sold', 'boughtBack'] as const)
      rig.controller.dispatch(
        inventoryFrame(carrying({ coins: 101, bag: [DAGGER] }), { trade: { kind, baseId: 'cudgel', tier: 1, rarity: 'common', coins: 1 } }),
      );
    rig.now = 1499;
    expect(rig.session.tradeLocked()).toBe(true);
    rig.now = 1500;
    expect(rig.session.tradeLocked()).toBe(false);
  });

  it('sells an item again once its answer is overdue, or once it was sold and bought back', () => {
    const { rig } = atMercus();
    rig.session.sell(CUDGEL.id);
    rig.now = 1499;
    rig.session.sell(CUDGEL.id);
    expect(trades(rig)).toHaveLength(1);
    rig.now = 1500;
    rig.session.sell(CUDGEL.id);
    expect(trades(rig)).toHaveLength(2);
    rig.controller.dispatch(inventoryFrame(carrying(), { trade: { kind: 'sold', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 1 } }, [CUDGEL]));
    rig.controller.dispatch(
      inventoryFrame(carrying({ bag: [CUDGEL] }), { trade: { kind: 'boughtBack', baseId: 'cudgel', tier: 1, rarity: 'common', coins: 1 } }),
    );
    rig.session.sell(CUDGEL.id);
    expect(trades(rig)).toHaveLength(3);
  });

  it.each<[Service, (session: GameplaySession) => void, SomnioMessage, TradeMessage]>([
    [
      'market',
      (session) => session.buyWare('fireworks', 5),
      { tag: 'buyWare', payload: { carrierId: 'npc:Meadow/market', baseId: 'fireworks', count: 5 } },
      { kind: 'bought', baseId: 'fireworks', tier: 1, rarity: 'common', count: 5, coins: 125 },
    ],
    [
      'smith',
      (session) => session.repair('cap-1'),
      { tag: 'repair', payload: { carrierId: 'npc:Meadow/smith', itemId: 'cap-1' } },
      { kind: 'repaired', item: { baseId: 'cap', tier: 1, rarity: 'common' }, coins: 4 },
    ],
    ['shopkeeper', (session) => session.repair(), { tag: 'repair', payload: { carrierId: 'npc:Meadow/shopkeeper' } }, { kind: 'repaired', coins: 9 }],
    ['chest', (session) => session.buyShelf(1), { tag: 'buyShelf', payload: { carrierId: 'npc:Meadow/chest', shelf: 1 } }, { kind: 'shelf', coins: 500 }],
    [
      'fighterMaster',
      (session) => session.resetTalents(),
      { tag: 'resetTalents', payload: { carrierId: 'npc:Meadow/fighterMaster' } },
      { kind: 'reset', coins: 600 },
    ],
  ])('sends a purchase from the %s once, however often it is pressed, until a moment after its answer', (service, buy, request, trade) => {
    const rig = among(service);
    rig.session.pressEntity(`npc:Meadow/${service}`);
    rig.sent.length = 0;
    buy(rig.session);
    buy(rig.session);
    expect(rig.sent).toEqual([request]);
    rig.now = 200;
    rig.controller.dispatch(inventoryFrame(carrying(), { trade }));
    rig.now = 699;
    buy(rig.session);
    expect(rig.sent).toHaveLength(1);
    rig.now = 700;
    buy(rig.session);
    expect(rig.sent).toEqual([request, request]);
  });

  it('asks for the goods as the panel opens, as the quests come, and at a new level, role, or path, and keeps them until the space is left', () => {
    const rig = among('shopkeeper');
    const carrierId = 'npc:Meadow/shopkeeper';
    const asked = () => sentAs(rig, 'askGoods').length;
    const progression = (level: number, role?: 'fighter', spec?: Spec, experience = 0): SomnioMessage => ({
      tag: 'progression',
      payload: {
        level,
        experience,
        talents: [],
        bar: barMessage([undefined, undefined, undefined, undefined, undefined]),
        ...(role && { role }),
        ...(spec && { spec }),
      },
    });
    const quests: SomnioMessage = { tag: 'quests', payload: { active: [], done: [], bounties: [] } };
    rig.controller.dispatch(progression(9));
    rig.controller.dispatch(quests);
    expect(asked()).toBe(0);
    rig.session.pressEntity(carrierId);
    expect(sentAs(rig, 'askGoods')).toEqual([{ tag: 'askGoods', payload: { carrierId } }]);
    expect(rig.session.goods).toBeUndefined();

    rig.controller.dispatch({ tag: 'goods', payload: { carrierId, day: 7, goods: [itemMessage(CUDGEL), { ...itemMessage(DAGGER), baseId: 'lantern' }] } });
    expect(rig.session.goods).toMatchObject({ day: 7, items: [CUDGEL] });
    rig.controller.dispatch({ tag: 'goods', payload: { carrierId: 'npc:Meadow/other', day: 7, goods: [] } });
    expect(rig.session.goods).toBeUndefined();
    const counts = [
      quests,
      progression(9, undefined, undefined, 50),
      progression(10),
      progression(10, 'fighter'),
      progression(10, 'fighter', 'fighter-blades'),
    ].map((frame) => {
      rig.controller.dispatch(frame);
      return asked();
    });
    expect(counts).toEqual([2, 2, 3, 4, 5]);

    rig.controller.dispatch({ tag: 'goods', payload: { carrierId, day: 7, goods: [itemMessage(CUDGEL)] } });
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame({ facing: 30 }));
    rig.controller.dispatch(entityFrame({ id: carrierId, kind: 'npc', name: 'Mercus', x: 10.3, z: 10.6, service: 'shopkeeper' }));
    rig.session.pressEntity(carrierId);
    expect([rig.session.servicePanel?.id, rig.session.goods]).toEqual([carrierId, undefined]);
  });

  describe('the chest', () => {
    const CHEST = 'npc:Meadow/chest';
    const CAP = item('cap');
    const chestFrame = (...items: { shelf: number; place: number; item: ItemInstance }[]): SomnioMessage => ({
      tag: 'chest',
      payload: chestMessage(CHEST, { shelves: 2, items }),
    });
    const moves = (rig: Rig) => sentAs(rig, 'putInChest', 'takeFromChest').map(({ tag, payload }) => ({ tag, payload }));

    /** At an open chest of two shelves with a cap on the first, a cudgel and a dagger in the bag. */
    function atChest(): Rig {
      const rig = among('chest');
      rig.controller.dispatch(inventoryFrame(carrying({ bag: [CUDGEL, DAGGER] })));
      rig.session.pressEntity(CHEST);
      rig.controller.dispatch(chestFrame({ shelf: 0, place: 3, item: CAP }));
      return rig;
    }

    it('is asked for as its panel opens, and kept until the space is left, unavailable where the server could not read it', () => {
      const rig = atChest();
      expect(sentAs(rig, 'openChest')).toEqual([{ tag: 'openChest', payload: { carrierId: CHEST } }]);
      expect(rig.session.chest).toEqual({ shelves: 2, items: [{ shelf: 0, place: 3, item: CAP }] });
      rig.controller.dispatch({ tag: 'chest', payload: chestMessage(CHEST, undefined) });
      expect(rig.session.chest).toBe('unavailable');
      rig.session.putInChest(CUDGEL.id, 0);
      expect(moves(rig)).toEqual([]);
      rig.controller.dispatch(enterSpaceFrame('Hall'));
      expect(rig.session.chest).toBeUndefined();
    });

    it('takes a put, a take, and a move within it once each until an answer moved the item, and nothing its rule refuses or that would stay', () => {
      const rig = atChest();
      rig.session.putInChest(CUDGEL.id, 1);
      rig.session.putInChest(CUDGEL.id, 1);
      rig.session.putInChest(DAGGER.id, 0, 5);
      rig.session.putInChest(CAP.id, 1);
      rig.session.putInChest(CAP.id, 0, 3);
      rig.session.putInChest(CAP.id, 2, 0);
      rig.session.takeFromChest('nothing');
      rig.session.takeFromChest(CAP.id, 9);
      rig.session.takeFromChest(CAP.id);
      expect(moves(rig)).toEqual([
        { tag: 'putInChest', payload: { carrierId: CHEST, itemId: CUDGEL.id, shelf: 1 } },
        { tag: 'putInChest', payload: { carrierId: CHEST, itemId: DAGGER.id, shelf: 0, place: 5 } },
        { tag: 'takeFromChest', payload: { carrierId: CHEST, itemId: CAP.id, place: 9 } },
      ]);

      // The put is answered by both frames, and the cudgel may then move on. The take is not yet.
      rig.controller.dispatch(inventoryFrame(carrying({ bag: [DAGGER] })));
      rig.controller.dispatch(chestFrame({ shelf: 0, place: 3, item: CAP }, { shelf: 1, place: 0, item: CUDGEL }));
      expect([CUDGEL, DAGGER, CAP].map(({ id }) => rig.session.itemAsked(id))).toEqual([false, true, true]);
      rig.session.putInChest(CUDGEL.id, 0, 3);
      expect(moves(rig).at(-1)).toEqual({ tag: 'putInChest', payload: { carrierId: CHEST, itemId: CUDGEL.id, shelf: 0, place: 3 } });
      expect(rig.session.itemAsked(CUDGEL.id)).toBe(true);
      rig.controller.dispatch(chestFrame({ shelf: 0, place: 3, item: CUDGEL }, { shelf: 1, place: 0, item: CAP }));
      expect(rig.session.itemAsked(CUDGEL.id)).toBe(false);

      rig.now = 1500;
      expect(rig.session.itemAsked(DAGGER.id)).toBe(false);
    });
  });

  it('lets a trade the server refused go after a while', () => {
    const { rig, repaints } = atMercus();
    rig.session.buy('mace');
    rig.now = 1499;
    rig.session.runTick(1499);
    expect(rig.session.tradeLocked()).toBe(true);
    rig.now = 1500;
    rig.session.runTick(1500);
    expect(rig.session.tradeLocked()).toBe(false);
    expect(repaints()).toBe(2);
  });
});

describe('slot 1 at a nightmare', () => {
  const GHOST = 'monster:1';
  const GUARD = 'npc:Meadow/guard';
  const engages = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'engage' ? [message.payload] : []));

  /** A player at (10, 10) with full pools, a nightmare out of their reach to the east, an NPC, and another dreamer. */
  function fighter(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', x: 14, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 10, z: 14 }));
    rig.controller.dispatch(entityFrame({ id: 'far', kind: 'player', name: 'Far', x: 6, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it.each<[string, (rig: Rig) => void]>([
    ['without a target', () => {}],
    ['with an NPC as the target', (rig) => rig.session.selectEntity(GUARD)],
    ['with another dreamer as the target', (rig) => rig.session.selectEntity('far')],
    ['with themselves as the target', (rig) => rig.session.pressOwnFrame()],
    [
      'with the target driven off',
      (rig) => {
        rig.session.selectEntity(GHOST);
        rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } });
      },
    ],
    [
      'while fallen',
      (rig) => {
        rig.session.selectEntity(GHOST);
        rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
      },
    ],
  ])('cannot be switched on %s by a dreamer who cannot mend', (_label, arrange) => {
    const rig = fighter();
    arrange(rig);
    expect([rig.session.engageable, rig.session.engageAction()]).toEqual([false, undefined]);
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([]);
  });

  it('is no Attack while a quest held forbids striking, as the server judges it, says so, and goes off as one is taken on', () => {
    const rig = fighter();
    rig.session.selectEntity(GHOST);
    rig.session.toggleEngage();
    expect([rig.session.engaged, rig.session.attackRefusal()]).toEqual([true, undefined]);
    rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'healer-trial', progress: [0] }], done: [], bounties: [] } });
    rig.session.runTick(0);
    expect([rig.session.engaged, rig.session.engageAction(), rig.session.attackRefusal()]).toEqual([false, undefined, 'striking']);
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([{ on: true }]);
  });

  it('is Attack, switched on and off by the 1 key at a nightmare selected out of reach, and never walks the player toward it', () => {
    const rig = fighter();
    rig.session.selectEntity(GHOST);
    expect(rig.session.engageAction()).toBe('attack');
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(true);
    for (let time = 0; time <= 1000; time += 100) rig.session.runTick(time);
    expect(rig.session.engaged).toBe(true);
    expect(rig.session.predictor.walk).toBeUndefined();
    expect(rig.controller.entities.get('self')!.position).toEqual({ x: 10, z: 10 });
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([{ on: true }, { on: false }]);
    expect(repaints).toBe(2);
  });

  /** The server switches it off at each of these on its own, so the client sends nothing for it. */
  it.each<[string, (rig: Rig) => void]>([
    ['a change of target to an NPC', (rig) => rig.session.selectEntity(GUARD)],
    ['a change of target to a dreamer, for one who cannot mend', (rig) => rig.session.selectEntity('far')],
    ['the target cleared', (rig) => rig.session.select(undefined)],
    ['the target driven off', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } })],
    ['the target out of view', (rig) => rig.controller.dispatch({ tag: 'leave', payload: { entityId: GHOST, leftGame: false } })],
    ['a fall', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ['a new space', (rig) => rig.controller.dispatch(enterSpaceFrame('Hall'))],
  ])('goes off with %s, sending no engage frame', (_label, end) => {
    const rig = fighter();
    rig.session.selectEntity(GHOST);
    rig.session.toggleEngage();
    end(rig);
    rig.session.runTick(100);
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([{ on: true }]);
  });

  /** The server may have switched it off at the first, driven off before this client heard of it. */
  it('stays on from one nightmare to the next, switching it on again after the target', () => {
    const rig = fighter();
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', x: 14, z: 12 }));
    rig.session.selectEntity(GHOST);
    rig.session.toggleEngage();
    rig.sent.length = 0;
    rig.session.selectEntity('monster:2');
    rig.session.runTick(100);
    expect(rig.session.engaged).toBe(true);
    expect(rig.sent.filter((message) => message.tag === 'target' || message.tag === 'engage')).toEqual([
      { tag: 'target', payload: { targetId: 'monster:2' } },
      { tag: 'engage', payload: { on: true } },
    ]);
  });

  it("slows the player when a blow names them as the attacker, and no longer than a swing slows, and not for anyone else's blow", () => {
    const rig = fighter();
    const stride = (from: number, to: number): number => {
      const before = rig.controller.entities.get('self')!.position;
      for (let time = from; time <= to; time += 100) rig.session.runTick(time);
      const after = rig.controller.entities.get('self')!.position;
      return Math.hypot(after.x - before.x, after.z - before.z);
    };
    tapGround(rig, UP_SCREEN);
    rig.session.runTick(0);
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'far', targetId: GHOST, hit: true } });
    const unslowed = stride(100, 300);
    rig.now = 400;
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit: false } });
    // Three ticks inside the 0.4 s the swing slows, then three after it.
    const slowed = stride(500, 700);
    expect(slowed / unslowed).toBeCloseTo(0.7, 9);
    expect(stride(900, 1100) / unslowed).toBeCloseTo(1, 9);
  });
});

describe('the target', () => {
  const GHOST = 'monster:1';
  const targets = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'target' ? [message.payload] : []));

  /** A player at (10, 10) in a meadow, a nightmare to the east, and Bren beside them. */
  function selecting(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 14, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it('is a nightmare a press lands on, which rings it and starts no walk', () => {
    const rig = selecting();
    rig.selections.length = 0;
    tapGround(rig, { x: 10, z: 14 });
    rig.session.selectEntity(GHOST);
    rig.session.runTick(200);

    expect(rig.session.target).toBe(GHOST);
    expect(targets(rig)).toEqual([{ targetId: GHOST }]);
    expect(rig.selections).toEqual([GHOST]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 14 } });

    const idle = selecting();
    idle.session.selectEntity(GHOST);
    idle.session.runTick(100);
    expect(idle.session.predictor.walk).toBeUndefined();
  });

  it('stays the target through a walk on open ground, and is cleared and unringed on request', () => {
    const rig = selecting();
    rig.selections.length = 0;
    rig.session.selectEntity(GHOST);
    rig.session.release(undefined);
    tapGround(rig, { x: 10, z: 14 }, 100);
    expect(rig.session.target).toBe(GHOST);

    rig.session.select(undefined);
    rig.session.select(undefined);
    expect(targets(rig)).toEqual([{ targetId: GHOST }, {}]);
    expect(rig.selections).toEqual([GHOST, undefined]);
  });

  it('keeps the health the server sends of the target, and of no other', () => {
    const rig = selecting();
    rig.session.selectEntity(GHOST);
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);
    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: GHOST, health: 0.8 } });
    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: 'bren', health: 0.4 } });
    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: 'self', health: 1 } });

    expect([rig.session.vitalsOf(GHOST), rig.session.vitalsOf('bren'), rig.session.vitalsOf('self')]).toEqual([0.8, undefined, undefined]);
    expect(repaints).toBe(1);

    rig.session.pressPlayerName('Bren');
    expect(rig.session.vitalsOf(GHOST)).toBeUndefined();
    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: 'bren', health: 0.4 } });
    expect(rig.session.vitalsOf('bren')).toBe(0.4);
  });

  it("fills a bar to the target's share as sent, a standing one's to a hundredth at least, a fallen one's to none whatever came last, and anyone else's to the middle of their band", () => {
    const rig = selecting();
    const shareOf = (id: string): number => rig.session.healthShareOf(rig.controller.entities.get(id)!);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'hurt' } });
    expect([shareOf('bren'), shareOf(GHOST)]).toEqual([0.375, 1]);

    rig.session.pressPlayerName('Bren');
    const shares = [0.4, 0].map((health) => {
      rig.controller.dispatch({ tag: 'vitals', payload: { entityId: 'bren', health } });
      return shareOf('bren');
    });
    expect(shares).toEqual([0.4, 0.01]);

    rig.controller.dispatch({ tag: 'vitals', payload: { entityId: 'bren', health: 0.4 } });
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
    expect(shareOf('bren')).toBe(0);
  });

  describe('the health of a dreamer near the player', () => {
    const nearby = (...dreamers: { entityId: string; health: number }[]): SomnioMessage => ({ tag: 'nearbyVitals', payload: { dreamers } });
    const shareOf = (rig: Rig, id: string): number => rig.session.healthShareOf(rig.controller.entities.get(id)!);

    it('fills their bar to the share as sent, untargeted, until a list leaves them out, when their band fills it again', () => {
      const rig = selecting();
      rig.controller.dispatch(entityFrame({ id: 'ida', kind: 'player', name: 'Ida', x: 12, z: 10, condition: 'hurt' }));
      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'hurt' } });
      let repaints = 0;
      rig.session.onStateChanged = () => (repaints += 1);
      rig.controller.dispatch(nearby({ entityId: 'bren', health: 0.42 }, { entityId: 'ida', health: 0.31 }));
      expect([shareOf(rig, 'bren'), shareOf(rig, 'ida')]).toEqual([0.42, 0.31]);
      expect([...rig.session.nearbyHealth.keys()]).toEqual(['bren', 'ida']);

      rig.controller.dispatch(nearby({ entityId: 'ida', health: 0.31 }));
      expect([shareOf(rig, 'bren'), shareOf(rig, 'ida')]).toEqual([0.375, 0.31]);
      expect(repaints).toBe(2);
    });

    it('stays known through a leave and a return with no list between them, and goes with the space', () => {
      const rig = selecting();
      const bren = entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10, condition: 'hurt' });
      rig.controller.dispatch(nearby({ entityId: 'bren', health: 0.42 }));
      rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false } });
      rig.controller.dispatch(bren);
      expect(shareOf(rig, 'bren')).toBe(0.42);

      rig.controller.dispatch(enterSpaceFrame('Hall'));
      rig.controller.dispatch(bren);
      expect(shareOf(rig, 'bren')).toBe(0.375);
    });
  });

  it('is the dreamer whose name a press in the Players list lands on, whoever presses it, while they are in view', () => {
    const rig = selecting();
    rig.controller.dispatch(progressionFrame('fighter'));
    rig.selections.length = 0;
    rig.session.pressPlayerName('Bren');
    rig.session.pressPlayerName('Bren');
    rig.session.pressPlayerName('Nobody');
    expect(rig.session.target).toBe('bren');
    expect(targets(rig)).toEqual([{ targetId: 'bren' }]);
    expect(rig.selections).toEqual(['bren']);
  });

  it('is cleared when it leaves, and with every new space, which tells the server nothing', () => {
    const gone = selecting();
    gone.session.selectEntity(GHOST);
    gone.controller.dispatch({ tag: 'leave', payload: { entityId: GHOST, leftGame: false } });
    gone.session.runTick(0);
    expect(gone.session.target).toBeUndefined();
    expect(targets(gone)).toEqual([{ targetId: GHOST }, {}]);

    const door = selecting();
    door.session.selectEntity(GHOST);
    door.controller.dispatch({ tag: 'vitals', payload: { entityId: GHOST, health: 0.5 } });
    door.controller.dispatch(enterSpaceFrame('Hall'));
    expect(door.session.target).toBeUndefined();
    expect(door.session.vitalsOf(GHOST)).toBeUndefined();
    expect(targets(door)).toEqual([{ targetId: GHOST }]);
    expect(door.selections.at(-1)).toBeUndefined();
  });

  it('is let go as the nightmare is driven off, which tells the server', () => {
    const rig = selecting();
    rig.session.selectEntity(GHOST);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } });
    expect(rig.session.target).toBeUndefined();
    expect(targets(rig)).toEqual([{ targetId: GHOST }, {}]);
    expect(rig.selections.at(-1)).toBeUndefined();
  });

  it('stays through a fall, while a press selects nothing', () => {
    const rig = selecting();
    rig.session.selectEntity(GHOST);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.selectEntity('bren');
    expect(rig.session.target).toBe(GHOST);
    expect(targets(rig)).toEqual([{ targetId: GHOST }]);
  });
});

describe('the gaze lock', () => {
  const GHOST = 'monster:1';
  const GUARD = 'npc:Meadow/guard';
  const targets = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'target' ? [message.payload] : []));
  const engages = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'engage' ? [message.payload] : []));

  /** A player at (10, 10) on a fine pointer facing south, a nightmare to the east, Bren to the west, an NPC to the north, and the cursor far to the north. */
  function locking(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 14, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 7, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 10, z: 6 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.faceCursorAt({ x: 10, z: -1000 });
    return rig;
  }

  const facing = (rig: Rig): number => rig.controller.entities.get('self')!.facing;

  it('holds the facing on the target by default, whatever the cursor does, walking too, and the lock toggle frees it to the cursor and holds it again', () => {
    const rig = locking();
    rig.session.selectEntity(GHOST);
    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked]).toEqual([GHOST, false, true]);
    for (let time = 0; time <= 200; time += 50) rig.session.runTick(time);
    expect(facing(rig)).toBeCloseTo(90, 0);

    tapGround(rig, { x: 10, z: 14 }, 250);
    rig.session.faceCursorAt({ x: 10, z: 1000 });
    for (let time = 250; time <= 450; time += 50) rig.session.runTick(time);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 14 } });
    const self = rig.controller.entities.get('self')!;
    // Faced from where the last step began, a few centimeters back.
    expect(Math.abs(facing(rig) - headingFromVector(14 - self.position.x, 10 - self.position.z))).toBeLessThan(2);

    rig.session.toggleGazeLock();
    for (let time = 500; time <= 600; time += 50) rig.session.runTick(time);
    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked]).toEqual([GHOST, true, false]);
    expect(Math.abs(((facing(rig) + 180) % 360) - 180)).toBeLessThan(0.5);

    rig.session.toggleGazeLock();
    for (let time = 650; time <= 750; time += 50) rig.session.runTick(time);
    const turned = rig.controller.entities.get('self')!.position;
    expect([rig.session.facingFree, rig.session.gazeLocked]).toEqual([false, true]);
    expect(Math.abs(facing(rig) - headingFromVector(14 - turned.x, 10 - turned.z))).toBeLessThan(2);
  });

  it('turns the player to a target a right press makes behind them, reporting the turn before slot 1 is switched on', () => {
    const rig = locking();
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 10, z: 9.4 }));
    rig.session.faceCursorAt({ x: -1000, z: 10 });
    rig.session.runTick(0);
    expect(facing(rig)).toBe(0);

    rig.sent.length = 0;
    rig.session.selectEntity('monster:2');
    rig.session.runTick(100);
    rig.session.toggleEngage();

    expect(rig.sent.filter((message) => ['target', 'move', 'engage'].includes(message.tag))).toEqual([
      { tag: 'target', payload: { targetId: 'monster:2' } },
      { tag: 'move', payload: expect.objectContaining({ facing: 180 }) },
      { tag: 'engage', payload: { on: true } },
    ]);
  });

  it('is held again by a left press on a nightmare, which switches slot 1 on after the target, and keeps both through a second left press on it', () => {
    const rig = locking();
    rig.session.toggleGazeLock();
    rig.session.pressEntity(GHOST);
    expect([rig.session.facingFree, rig.session.gazeLocked, rig.session.engaged]).toEqual([false, true, true]);
    expect(rig.sent.filter((message) => message.tag === 'target' || message.tag === 'engage')).toEqual([
      { tag: 'target', payload: { targetId: GHOST } },
      { tag: 'engage', payload: { on: true } },
    ]);

    rig.session.pressEntity(GHOST);
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, true, true]);
    expect(targets(rig)).toEqual([{ targetId: GHOST }]);
    expect(engages(rig)).toEqual([{ on: true }]);
  });

  it('leaves the lock alone when the 1 key switches slot 1, and slot 1 alone when the lock toggle frees the facing', () => {
    const rig = locking();
    rig.session.pressEntity(GHOST);
    rig.session.toggleEngage();
    expect([rig.session.gazeLocked, rig.session.engaged]).toEqual([true, false]);
    rig.session.toggleEngage();
    expect([rig.session.gazeLocked, rig.session.engaged]).toEqual([true, true]);
    rig.session.toggleGazeLock();
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, false, true]);
    expect(engages(rig)).toEqual([{ on: true }, { on: false }, { on: true }]);
  });

  it('sends nothing more for slot 1 when a left press holds the facing on a target it already acts on', () => {
    const rig = locking();
    rig.session.selectEntity(GHOST);
    rig.session.toggleEngage();
    rig.session.toggleGazeLock();
    rig.session.pressEntity(GHOST);
    expect([rig.session.gazeLocked, rig.session.engaged]).toEqual([true, true]);
    expect(engages(rig)).toEqual([{ on: true }]);
  });

  it('is neither held nor freed by a right press, on the target or another body', () => {
    const rig = locking();
    rig.session.toggleGazeLock();
    rig.session.selectEntity(GHOST);
    expect([rig.session.facingFree, rig.session.gazeLocked, rig.session.engaged]).toEqual([true, false, false]);
    rig.session.pressEntity(GHOST);
    rig.session.selectEntity(GHOST);
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, true, true]);
    rig.session.selectEntity('bren');
    expect([rig.session.target, rig.session.facingFree]).toEqual(['bren', false]);
    expect(targets(rig)).toEqual([{ targetId: GHOST }, { targetId: 'bren' }]);
  });

  it('marks a nightmare targeted as locked in the scene while the facing is held on it, and as plain while it is freed, and another dreamer as locked while held', () => {
    const rig = locking();
    const marks = (): [string | undefined, TargetMark][] => rig.selections.map((id, index) => [id, rig.selectionMarks[index]!]);
    const ON = { locked: true, acting: true };
    rig.selections.length = 0;
    rig.selectionMarks.length = 0;

    rig.session.pressEntity(GHOST);
    expect(marks()).toEqual([
      [GHOST, { locked: true, acting: false }],
      [GHOST, ON],
    ]);
    rig.session.toggleGazeLock();
    expect(marks().at(-1)).toEqual([GHOST, { locked: false, acting: true }]);
    rig.session.pressEntity(GHOST);
    expect(marks().at(-1)).toEqual([GHOST, ON]);
    rig.session.selectEntity('bren');
    expect(marks().at(-1)).toEqual(['bren', { locked: true, acting: false }]);
  });

  it('marks slot 1 by color and the lock by the ticks, apart from each other', () => {
    const rig = locking();
    rig.session.selectEntity(GHOST);
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: false });
    rig.session.toggleEngage();
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: true });
    rig.session.toggleGazeLock();
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: false, acting: true });
    rig.session.toggleEngage();
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: false, acting: false });
    rig.session.toggleGazeLock();
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: false });
    rig.session.toggleEngage();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: false });
  });

  it('locks on an NPC or another dreamer a left press targets while held, but a left press there does not hold a freed facing, and switches slot 1 on at neither', () => {
    const rig = locking();
    rig.session.pressEntity(GUARD);
    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked, rig.session.engaged]).toEqual([GUARD, false, true, false]);
    rig.session.toggleGazeLock();
    rig.session.pressEntity('bren');
    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked, rig.session.engaged]).toEqual(['bren', true, false, false]);
    expect(engages(rig)).toEqual([]);
  });

  it.each([
    ['another dreamer', 'bren'],
    ['an NPC', GUARD],
  ])('faces %s targeted with the facing held only on a tick the player does not travel, a steer held on the spot included', (_label, targetId) => {
    const rig = locking();
    rig.session.selectEntity(targetId);
    rig.session.pressGround({ x: 10, z: 14 }, 0);
    const time = tickUntil(rig, 0, 400, () => false);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'steer' });
    expect(facing(rig)).toBeCloseTo(headingFromVector(0, 1), 6);

    rig.session.moveHold({ ...rig.controller.entities.get('self')!.position });
    tickUntil(rig, time, time + 200, () => false);
    const self = rig.controller.entities.get('self')!.position;
    const body = rig.controller.entities.get(targetId)!.position;
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'steer' });
    expect(facing(rig)).toBeCloseTo(headingFromVector(body.x - self.x, body.z - self.z), 6);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['the target is cleared', (rig) => rig.session.clearTarget()],
    ['the target leaves', (rig) => rig.controller.dispatch({ tag: 'leave', payload: { entityId: GHOST, leftGame: false } })],
    ['the target is driven off', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } })],
    ['a new space is entered', (rig) => rig.controller.dispatch(enterSpaceFrame('Hall'))],
  ])('ends when %s, the facing still held', (_label, end) => {
    const rig = locking();
    rig.session.pressEntity(GHOST);
    end(rig);
    rig.session.runTick(0);
    expect([rig.session.facingFree, rig.session.gazeLocked]).toEqual([false, false]);
  });

  it('holds through a left press on the ground and the walk it makes', () => {
    const rig = locking();
    rig.session.pressEntity(GHOST);
    tapGround(rig, { x: 10, z: 14 });
    rig.session.runTick(0);
    expect(rig.session.gazeLocked).toBe(true);
  });

  it('is freed and held again by the lock toggle with nothing targeted, with any body targeted, and while fallen, leaving the target and slot 1 as they are', () => {
    const rig = locking();
    let repaints = 0;
    rig.session.onStateChanged = () => (repaints += 1);
    rig.session.toggleGazeLock();
    expect([rig.session.facingFree, rig.session.gazeLocked, repaints]).toEqual([true, false, 1]);
    rig.session.toggleGazeLock();
    expect([rig.session.facingFree, rig.session.gazeLocked, repaints]).toEqual([false, false, 2]);

    rig.session.pressEntity(GHOST);
    rig.session.toggleGazeLock();
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, false, true]);
    rig.session.toggleGazeLock();
    expect([rig.session.gazeLocked, rig.session.engaged]).toEqual([true, true]);
    expect(engages(rig)).toEqual([{ on: true }]);

    rig.session.pressOwnFrame();
    expect([rig.session.facingFree, rig.session.gazeLocked]).toEqual([false, false]);
    rig.session.toggleGazeLock();
    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked]).toEqual(['self', true, false]);

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.toggleGazeLock();
    expect(rig.session.facingFree).toBe(false);
    expect(targets(rig)).toEqual([{ targetId: GHOST }, { targetId: 'self' }]);
  });

  it('stays freed through a new space, and is held again once the session ends', () => {
    const rig = locking();
    rig.session.toggleGazeLock();
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    expect(rig.session.facingFree).toBe(true);
    rig.controller.onTeardown?.();
    expect(rig.session.facingFree).toBe(false);
  });

  it('locks nothing at a nightmare already driven off', () => {
    const rig = locking();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } });
    rig.session.pressEntity(GHOST);
    expect([rig.session.target, rig.session.gazeLocked]).toEqual([GHOST, false]);
  });
});

describe('a left press on a body', () => {
  const GHOST = 'monster:1';
  const GUARD = 'npc:Meadow/guard';
  const HEALER = progressionFrame('healer', { touch: 1 });
  const at = (rig: Rig) => rig.controller.entities.get('self')!.position;
  const away = (rig: Rig, entityId: string): number => {
    const self = at(rig);
    const body = rig.controller.entities.get(entityId)!.position;
    return Math.hypot(body.x - self.x, body.z - self.z);
  };
  const interacts = (rig: Rig) => rig.sent.filter((message) => message.tag === 'interact');

  it('walks the player into reach of a nightmare and stops there, with slot 1 on', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    tickUntil(rig, 0, 4000, () => rig.session.predictor.walk === undefined);

    const reach = reachDistance(rig.controller.entities.get(GHOST)!.radius);
    expect(away(rig, GHOST)).toBeLessThanOrEqual(reach);
    expect(away(rig, GHOST)).toBeGreaterThan(reach - 0.5);
    expect(rig.session.engaged).toBe(true);
    tickUntil(rig, 4000, 4500, () => false);
    expect(away(rig, GHOST)).toBeLessThanOrEqual(reach);
  });

  it('follows a nightmare that moves on, and stands once in reach though it moves away again', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    let time = tickUntil(rig, 0, 400, () => false);
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 16, z: 16, facing: 0, gait: 'jog' }] } });
    time = tickUntil(rig, time, 5000, () => rig.session.predictor.walk === undefined);

    expect(rig.controller.entities.get(GHOST)!.position).toEqual({ x: 16, z: 16 });
    expect(away(rig, GHOST)).toBeLessThanOrEqual(reachDistance(rig.controller.entities.get(GHOST)!.radius));

    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 22, z: 16, facing: 90, gait: 'jog' }] } });
    const stood = { ...at(rig) };
    tickUntil(rig, time, time + 1000, () => false);
    expect(at(rig)).toEqual(stood);
  });

  it('drops the press ring on the body it walks the player to, moves it with the body, and lifts it in reach, but drops none from within reach', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    expect(rig.pressMarks).toEqual([['show', { x: 16, z: 10 }]]);
    const time = tickUntil(rig, 0, 400, () => false);
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 16, z: 13, facing: 0, gait: 'jog' }] } });
    tickUntil(rig, time, 6000, () => rig.session.predictor.walk === undefined);
    rig.session.runTick(6050);
    expect(rig.pressMarks.filter(([kind]) => kind === 'show').at(-1)).toEqual(['show', { x: 16, z: 13 }]);
    expect(rig.pressMarks.at(-1)).toEqual(['lift']);

    rig.pressMarks.length = 0;
    rig.session.pressEntity(GHOST);
    expect(rig.pressMarks).toEqual([]);
  });

  it('walks on toward a nightmare that stepped back as the player came in range of where it stood', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    const reach = reachDistance(rig.controller.entities.get(GHOST)!.radius);
    const time = tickUntil(rig, 0, 4000, () => away(rig, GHOST) < reach + 0.3);
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 16.45, z: 10, facing: 90, gait: 'jog' }] } });
    tickUntil(rig, time, 6000, () => rig.session.predictor.walk === undefined);

    expect(rig.controller.entities.get(GHOST)!.position).toEqual({ x: 16.45, z: 10 });
    expect(away(rig, GHOST)).toBeLessThanOrEqual(reach);
  });

  it('stops in reach of a nightmare coming to meet the player, short of where the walk heads', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    const reach = reachDistance(rig.controller.entities.get(GHOST)!.radius);
    const time = tickUntil(rig, 0, 4000, () => away(rig, GHOST) < reach + 0.8);
    const heads = (rig.session.predictor.walk as Extract<Walk, { kind: 'path' }>).waypoints.at(-1)!;
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 15.6, z: 10, facing: 270, gait: 'jog' }] } });
    // How far off the nightmare stood before the tick the walk stopped on.
    let before = Number.POSITIVE_INFINITY;
    tickUntil(rig, time, 6000, () => {
      if (rig.session.predictor.walk === undefined) return true;
      before = away(rig, GHOST);
      return false;
    });

    expect(rig.controller.entities.get(GHOST)!.position).toEqual({ x: 15.6, z: 10 });
    expect(away(rig, GHOST)).toBeLessThanOrEqual(reach);
    // It stops on the first tick it stands in reach, short of where the walk heads.
    expect(before).toBeGreaterThan(reach);
    expect(at(rig).x).toBeLessThan(heads.x);
  });

  it('stops the walk toward a body when a right press makes another body the target', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    tickUntil(rig, 0, 300, () => false);
    rig.session.selectEntity('bren');
    expect([rig.session.target, rig.session.predictor.walk]).toEqual(['bren', undefined]);
    const stood = { ...at(rig) };
    tickUntil(rig, 350, 1000, () => false);
    expect(at(rig)).toEqual(stood);
  });

  it('stops on Escape where the player stands, a walk toward a body as a tap on the ground, lifting the ring, and leaves a leap be', () => {
    const rig = meadowOfBodies();
    expect(rig.session.stopWalk()).toBe(false);

    rig.session.pressEntity(GHOST);
    let time = tickUntil(rig, 0, 300, () => false);
    expect(rig.session.stopWalk()).toBe(true);
    expect([rig.session.predictor.walk, rig.pressMarks.at(-1)]).toEqual([undefined, ['lift']]);
    const stood = { ...at(rig) };
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 16, z: 13, facing: 0, gait: 'jog' }] } });
    time = tickUntil(rig, time, time + 1000, () => false);
    expect(at(rig)).toEqual(stood);

    tapGround(rig, { x: 10, z: 4 }, time);
    tickUntil(rig, time, time + 200, () => false);
    expect(rig.session.stopWalk()).toBe(true);
    expect(rig.session.predictor.walk).toBeUndefined();

    rig.session.predictor.leapAt({ x: 16, z: 13, radius: 0.3 }, 3, 12);
    expect(rig.session.stopWalk()).toBe(false);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'leap' });
  });

  it('stops the walk under way and walks nowhere from within reach', () => {
    const rig = meadowOfBodies();
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 10.65, z: 10 }));
    tapGround(rig, { x: 10, z: 4 });
    tickUntil(rig, 0, 100, () => false);
    const stood = { ...at(rig) };
    rig.session.pressEntity('monster:2');
    expect(rig.session.predictor.walk).toBeUndefined();
    tickUntil(rig, 150, 1000, () => false);
    expect(at(rig)).toEqual(stood);
    expect(rig.session.engaged).toBe(true);
  });

  it('ends the following on a press on the ground, whose walk goes where it lets go', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    let time = tickUntil(rig, 0, 300, () => false);
    rig.session.pressGround({ x: 10, z: 4 }, time);
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: GHOST, x: 16, z: 16, facing: 0, gait: 'jog' }] } });
    time = tickUntil(rig, time, time + 150, () => false);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 16, z: 10 } });
    rig.session.release({ x: 10, z: 4 });
    // The gaze stays locked on the nightmare, so the player backs away from it at a walk.
    tickUntil(rig, time, 12000, () => rig.session.predictor.walk === undefined);
    expect(Math.hypot(at(rig).x - 10, at(rig).z - 4)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
  });

  it('only selects a nightmare while a quest held forbids striking, walking nowhere', () => {
    const rig = meadowOfBodies();
    rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'healer-trial', progress: [0] }], done: [], bounties: [] } });
    rig.session.pressEntity(GHOST);
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.predictor.walk]).toEqual([GHOST, true, false, undefined]);
  });

  it('walks one who cannot mend up beside another dreamer without switching slot 1 on', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity('bren');
    expect([rig.session.target, rig.session.engaged]).toEqual(['bren', false]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });
    tickUntil(rig, 0, 4000, () => rig.session.predictor.walk === undefined);
    const beside = reachDistance(rig.controller.entities.get('bren')!.radius);
    expect(away(rig, 'bren')).toBeLessThanOrEqual(beside);
    expect(away(rig, 'bren')).toBeGreaterThan(beside - 0.5);
    expect(rig.sent.filter((message) => message.tag === 'engage' || message.tag === 'interact')).toEqual([]);
  });

  it('walks a Healer with the Moonstone up beside a dreamer with Mend on, a fallen one too', () => {
    const rig = meadowOfBodies();
    rig.controller.dispatch(HEALER);
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.session.pressEntity('bren');
    expect([rig.session.engaged, rig.session.engageAction()]).toEqual([true, 'mend']);
    tickUntil(rig, 0, 4000, () => rig.session.predictor.walk === undefined);
    expect(away(rig, 'bren')).toBeLessThanOrEqual(reachDistance(rig.controller.entities.get('bren')!.radius));

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
    rig.session.pressEntity('bren');
    tickUntil(rig, 4050, 8000, () => rig.session.predictor.walk === undefined);
    expect(away(rig, 'bren')).toBeLessThanOrEqual(reachDistance(rig.controller.entities.get('bren')!.radius));
  });

  it('walks up beside an NPC and asks it to go on as the player comes within speaking distance, after the move that brought them there', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GUARD);
    expect(interacts(rig)).toEqual([]);
    const time = tickUntil(rig, 0, 4000, () => interacts(rig).length > 0);

    expect(away(rig, GUARD)).toBeLessThanOrEqual(SOMNIO_CONSTANTS.speakingDistance);
    expect(rig.sent.slice(-2)).toEqual([
      { tag: 'move', payload: expect.objectContaining(at(rig)) },
      { tag: 'interact', payload: { carrierId: GUARD } },
    ]);
    expect([rig.session.target, rig.session.engaged]).toEqual([GUARD, false]);

    // It asks before the player stands beside the NPC, and the walk goes on there, asking nothing more.
    expect(away(rig, GUARD)).toBeGreaterThan(reachDistance(rig.controller.entities.get(GUARD)!.radius));
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });
    tickUntil(rig, time + 50, time + 4000, () => rig.session.predictor.walk === undefined);
    expect(away(rig, GUARD)).toBeLessThanOrEqual(reachDistance(rig.controller.entities.get(GUARD)!.radius));
    expect(interacts(rig)).toHaveLength(1);
  });

  it('asks an NPC behind a counter as the walk ends within speaking distance, on the step that brings the player there', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    // The walk's nearest cell to the NPC, short of the counter, lies under 1.9 m from it.
    rig.controller.dispatch(
      sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { blockers: [{ id: 'counter', x: 0, z: 14.45, width: 20, depth: 0.95, yaw: 0 }] })),
    );
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 10, z: 16 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.pressEntity(GUARD);
    let time = 0;
    for (; away(rig, GUARD) > SOMNIO_CONSTANTS.speakingDistance + 0.05 && time <= 5000; time += 25) rig.session.runTick(time);
    expect(away(rig, GUARD)).toBeGreaterThan(SOMNIO_CONSTANTS.speakingDistance);
    expect([interacts(rig), rig.session.predictor.walk?.kind]).toEqual([[], 'path']);

    // One step on, the walk reaches its last cell and ends there, within speaking distance.
    rig.session.runTick(time + 75);

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(away(rig, GUARD)).toBeLessThanOrEqual(SOMNIO_CONSTANTS.speakingDistance);
    expect(interacts(rig)).toEqual([{ tag: 'interact', payload: { carrierId: GUARD } }]);
  });

  it('asks nothing of an NPC once a press on a drop takes over its walk, though that walk ends within speaking distance in its first step', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 10, z: 12.05 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch({
      tag: 'loot',
      payload: { lootId: 'loot-1', x: 10, z: 11.02, contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'uncommon' } },
    });
    rig.session.runTick(0);
    rig.session.pressEntity(GUARD);
    rig.session.pressLoot('loot-1');

    rig.session.runTick(50);

    // The step carries the player within speaking distance of the NPC and pickup reach of the drop at once.
    expect(away(rig, GUARD)).toBeLessThanOrEqual(SOMNIO_CONSTANTS.speakingDistance);
    expect(rig.sent.filter((message) => message.tag === 'pickUp')).toEqual([{ tag: 'pickUp', payload: { lootId: 'loot-1' } }]);
    expect([interacts(rig), rig.session.servicePanel]).toEqual([[], undefined]);
  });

  it('stops the walk where the player stands once the nightmare it heads for is driven off', () => {
    const rig = meadowOfBodies();
    rig.session.pressEntity(GHOST);
    const time = tickUntil(rig, 0, 500, () => false);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } });
    rig.session.runTick(time);
    const stood = { ...at(rig) };
    tickUntil(rig, time + 50, time + 1000, () => false);

    expect([rig.session.predictor.walk, at(rig), rig.pressMarks.at(-1)]).toEqual([undefined, stood, ['lift']]);
    expect(away(rig, GHOST)).toBeGreaterThan(reachDistance(rig.controller.entities.get(GHOST)!.radius) + 2);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['while the player lies fallen', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ['under an overlay', (rig) => (rig.controller.presentedOverlay = { kind: 'gameMenu' })],
  ])('neither selects, locks, switches slot 1 on, nor walks on a press on a body %s', (_when, gate) => {
    const rig = meadowOfBodies();
    gate(rig);

    rig.session.pressEntity(GHOST);
    rig.session.pressEntity(GUARD);

    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.predictor.walk]).toEqual([undefined, false, false, undefined]);
    expect(rig.sent.filter((message) => ['target', 'engage', 'interact'].includes(message.tag))).toEqual([]);
  });

  it('stops a held press steering on Escape where the player stands, and the press then walks nowhere', () => {
    const rig = meadowOfBodies();
    rig.session.pressGround({ x: 10, z: 4 }, 0);
    const time = tickUntil(rig, 0, HOLD_TO_STEER_MS + 100, () => false);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'steer' });

    expect(rig.session.stopWalk()).toBe(true);
    const stood = { ...at(rig) };
    tickUntil(rig, time, time + 500, () => false);
    rig.session.release({ x: 10, z: 4 });

    expect([rig.session.predictor.walk, at(rig)]).toEqual([undefined, stood]);
  });
});

describe("a finger's press on a body", () => {
  const GHOST = 'monster:1';
  const engages = (rig: Rig) => rig.sent.filter((message) => message.tag === 'engage');

  it('only selects the body when it lifts after resting there, though no frame has run since', () => {
    const rig = meadowOfBodies({ coarsePointer: true });
    rig.session.holdEntity(GHOST, 0);
    rig.session.runTick(FINGER_HOLD_MS - 10);
    expect(rig.session.target).toBeUndefined();

    rig.now = FINGER_HOLD_MS + 10;
    rig.session.release({ x: 16, z: 10 });

    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.predictor.walk]).toEqual([GHOST, true, false, undefined]);
    expect(engages(rig)).toEqual([]);
  });

  it('leaves the ring of the walk under way when a finger resting on a body is let go', () => {
    const rig = meadowOfBodies({ coarsePointer: true });
    tapGround(rig, { x: 10, z: 4 });
    tickUntil(rig, 0, 100, () => false);
    expect(rig.pressMarks.at(-1)).toEqual(['show', { x: 10, z: 4 }]);

    rig.session.holdEntity(GHOST, 150);
    rig.session.letGo();

    expect(rig.pressMarks.at(-1)).toEqual(['show', { x: 10, z: 4 }]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });
  });

  it('acts as a left press when it lifts before the hold selects', () => {
    const rig = meadowOfBodies({ coarsePointer: true });
    rig.session.holdEntity(GHOST, 0);
    rig.session.runTick(FINGER_HOLD_MS - 50);
    expect(rig.session.target).toBeUndefined();
    rig.session.release({ x: 16, z: 10 });
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, true, true]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path' });
  });

  it('only selects the body once it rests there, and the lift then does nothing', () => {
    const rig = meadowOfBodies({ coarsePointer: true });
    rig.session.holdEntity(GHOST, 0);
    rig.session.runTick(FINGER_HOLD_MS);
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, true, false]);
    rig.session.release({ x: 16, z: 10 });
    expect([rig.session.engaged, rig.session.predictor.walk]).toEqual([false, undefined]);
    expect(engages(rig)).toEqual([]);
  });

  describe('while slot 1 fights a nightmare', () => {
    const OTHER = 'monster:2';
    const THIRD = 'monster:3';

    function tap(rig: Rig, entityId: string): void {
      rig.session.holdEntity(entityId, rig.now);
      rig.session.release(undefined);
    }

    /** A Healer walking up to the nightmare to the east, which slot 1 fights, with another to the north and one to the north-west. */
    function fighting(): Rig {
      const rig = meadowOfBodies({ coarsePointer: true });
      rig.controller.dispatch(MOONSTONE_IN_HAND);
      rig.controller.dispatch(HEALER_KIT);
      rig.controller.dispatch(entityFrame({ id: OTHER, kind: 'monster', name: 'Ghost', x: 10, z: 4 }));
      rig.controller.dispatch(entityFrame({ id: THIRD, kind: 'monster', name: 'Ghost', x: 5, z: 5 }));
      tap(rig, GHOST);
      expect([rig.session.target, rig.session.attacking]).toEqual([GHOST, true]);
      return rig;
    }

    it('lines another up behind it, takes it out again on a second tap, and lets the walk up to the target go on', () => {
      const rig = fighting();
      tap(rig, OTHER);
      tap(rig, THIRD);
      expect(rig.session.queue).toEqual([OTHER, THIRD]);
      tap(rig, OTHER);

      expect([rig.session.target, rig.session.engaged, rig.session.queue]).toEqual([GHOST, true, [THIRD]]);
      expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 16, z: 10 } });
      tickUntil(rig, 0, 5000, () => rig.session.predictor.walk === undefined);
      const [self, ghost] = ['self', GHOST].map((id) => rig.controller.entities.get(id)!);
      expect(distance(self!.position, ghost!.position)).toBeLessThanOrEqual(reachDistance(ghost!.radius));
    });

    it('only selects another it rests on', () => {
      const rig = fighting();
      rig.session.holdEntity(OTHER, rig.now);
      rig.now += FINGER_HOLD_MS;
      rig.session.release(undefined);
      expect([rig.session.target, rig.session.queue]).toEqual([OTHER, []]);
    });

    it('presses the target itself, walking up to it again', () => {
      const rig = fighting();
      rig.session.stopWalk();
      tap(rig, GHOST);
      expect([rig.session.target, rig.session.predictor.walk?.kind]).toEqual([GHOST, 'path']);
    });

    it('presses a friend, whom slot 1 then mends, and a nightmare tapped from there', () => {
      const rig = fighting();
      tap(rig, 'bren');
      expect([rig.session.target, rig.session.engaged, rig.session.attacking, rig.session.queue]).toEqual(['bren', true, false, []]);
      tap(rig, OTHER);
      expect([rig.session.target, rig.session.attacking, rig.session.queue]).toEqual([OTHER, true, []]);
    });

    it('presses another once slot 1 is off', () => {
      const rig = fighting();
      rig.session.toggleEngage();
      tap(rig, OTHER);
      expect([rig.session.target, rig.session.attacking, rig.session.queue]).toEqual([OTHER, true, []]);
    });
  });

  it('steers toward the ground under it once it slides, and walks on to where it lifts, selecting nothing', () => {
    const rig = meadowOfBodies({ coarsePointer: true });
    rig.session.holdEntity(GHOST, 0);
    rig.session.moveHold({ x: 10, z: 4 });
    rig.session.steer();
    rig.session.runTick(FINGER_HOLD_MS + 100);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'steer', toward: { x: 10, z: 4 } });
    rig.session.release({ x: 10, z: 4 });
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 4 } });
    expect(rig.session.target).toBeUndefined();
  });
});

describe('a strike', () => {
  const GHOST = 'monster:1';
  const targets = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'target' ? [message.payload] : []));
  const engages = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'engage' ? [message.payload] : []));
  const facings = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'move' ? [message.payload.facing] : []));

  /** A player standing at (10, 10) with nothing targeted, a nightmare beside them to the east and another to the south, Bren to the west, and the facing freed to a cursor far to the west. */
  function struck(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10.6, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 10, z: 10.6 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 7, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.toggleGazeLock();
    rig.session.faceCursorAt({ x: -1000, z: 10 });
    rig.session.runTick(0);
    expect(facings(rig)).toEqual([270]);
    return rig;
  }

  it.each<[string, boolean]>([
    ['a hit', true],
    ['a miss', false],
  ])('makes a nightmare whose blow at the standing player is %s the target, held faced with slot 1 on, repainting last after the lock', (_label, hit) => {
    const rig = struck();
    const repaints: [string | undefined, boolean, boolean][] = [];
    rig.session.onStateChanged = () => repaints.push([rig.session.target, rig.session.gazeLocked, rig.session.engaged]);

    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit } });

    expect([rig.session.target, rig.session.facingFree, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, false, true, true]);
    expect(rig.sent.filter((message) => message.tag === 'target' || message.tag === 'engage')).toEqual([
      { tag: 'target', payload: { targetId: GHOST } },
      { tag: 'engage', payload: { on: true } },
    ]);
    expect(repaints.at(-1)).toEqual([GHOST, true, true]);
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: true });
    rig.session.runTick(100);
    expect(facings(rig)).toEqual([270, 90]);
  });

  it.each<[string, (rig: Rig) => void, { attackerId: string; targetId: string }]>([
    ['walking', (rig) => tapGround(rig, { x: 10, z: 4 }, 50), { attackerId: GHOST, targetId: 'self' }],
    [
      'steering',
      (rig) => {
        rig.session.pressGround({ x: 10, z: 4 }, 50);
        rig.session.runTick(50 + HOLD_TO_STEER_MS);
      },
      { attackerId: GHOST, targetId: 'self' },
    ],
    ['pressing the ground', (rig) => rig.session.pressGround({ x: 10, z: 4 }, 50), { attackerId: GHOST, targetId: 'self' }],
    ['with a target', (rig) => rig.session.selectEntity('bren'), { attackerId: GHOST, targetId: 'self' }],
    ['under an overlay', (rig) => (rig.controller.presentedOverlay = { kind: 'gameMenu' }), { attackerId: GHOST, targetId: 'self' }],
    ['by a blow at another dreamer', () => {}, { attackerId: GHOST, targetId: 'bren' }],
    ["by a dreamer's blow", () => {}, { attackerId: 'bren', targetId: 'self' }],
  ])('leaves the player as they are when struck %s', (_label, arrange, blow) => {
    const rig = struck();
    arrange(rig);
    const target = rig.session.target;
    rig.sent.length = 0;

    rig.controller.dispatch({ tag: 'blow', payload: { ...blow, hit: true } });

    expect([rig.session.target, rig.session.facingFree, rig.session.engaged]).toEqual([target, true, false]);
    expect(rig.sent.filter((message) => message.tag === 'target' || message.tag === 'engage')).toEqual([]);
  });

  it('leaves the player as they are when struck waiting at a door', () => {
    const rig = waitingOnDoor();
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10.1, z: 11.8 }));
    rig.session.toggleGazeLock();

    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit: true } });

    expect([rig.session.target, rig.session.facingFree, rig.session.engaged]).toEqual([undefined, true, false]);
    expect(targets(rig)).toEqual([]);
  });

  it('keeps the first nightmare to strike as the target when a second strikes', () => {
    const rig = struck();
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit: true } });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'monster:2', targetId: 'self', hit: false } });
    expect(rig.session.target).toBe(GHOST);
    expect(targets(rig)).toEqual([{ targetId: GHOST }]);
  });

  it('makes the nightmare the target with slot 1 off for a player whose quest forbids striking', () => {
    const rig = struck();
    rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'healer-trial', progress: [0] }], done: [], bounties: [] } });

    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit: true } });

    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged]).toEqual([GHOST, true, false]);
    expect(engages(rig)).toEqual([]);
  });
});

describe('the queue', () => {
  const [EAST, SOUTH, WEST, NORTH] = ['monster:1', 'monster:2', 'monster:3', 'monster:4'];
  const GUARD = 'npc:Meadow/guard';
  const targets = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'target' ? [message.payload] : []));

  /** A player at (10, 10) with full pools, a nightmare 6 m off to each side, and an NPC to the south-east. */
  function lined(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 16, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: SOUTH, kind: 'monster', name: 'Ghost', x: 10, z: 16 }));
    rig.controller.dispatch(entityFrame({ id: WEST, kind: 'monster', name: 'Ghost', x: 4, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: NORTH, kind: 'monster', name: 'Ghost', x: 10, z: 4 }));
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 13, z: 13 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  /** Fights the nightmare to the east with the ones to the south and the west lined up behind it. */
  function fighting(): Rig {
    const rig = lined();
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    rig.session.queueEntity(WEST);
    expect(rig.session.queue).toEqual([SOUTH, WEST]);
    return rig;
  }

  it('lines a nightmare up behind the target and takes it off again, leaves the target and what slot 1 cannot attack out, and presses a nightmare with nothing targeted', () => {
    const rig = lined();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: NORTH, condition: 'fallen' } });

    rig.session.queueEntity(EAST);
    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.queue]).toEqual([EAST, true, true, []]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 16, z: 10 } });

    rig.session.queueEntity(SOUTH);
    rig.session.queueEntity(WEST);
    rig.session.queueEntity(EAST);
    rig.session.queueEntity(NORTH);
    rig.session.queueEntity(GUARD);
    expect(rig.session.queue).toEqual([SOUTH, WEST]);
    rig.session.queueEntity(SOUTH);
    expect(rig.session.queue).toEqual([WEST]);
    expect(rig.queues).toEqual([[SOUTH], [SOUTH, WEST], [WEST]]);
    expect(targets(rig)).toEqual([{ targetId: EAST }]);

    rig.controller.presentedOverlay = { kind: 'gameMenu' };
    rig.session.queueEntity(SOUTH);
    expect(rig.session.queue).toEqual([WEST]);
  });

  it('lets go of a nightmare a right press makes the target, keeping the rest in order', () => {
    const rig = fighting();
    rig.session.queueEntity(NORTH);
    rig.session.selectEntity(WEST);
    expect([rig.session.target, rig.session.queue]).toEqual([WEST, [SOUTH, NORTH]]);
    expect(rig.queues.at(-1)).toEqual([SOUTH, NORTH]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['driven off', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } })],
    ['out of view', (rig) => rig.controller.dispatch({ tag: 'leave', payload: { entityId: EAST, leftGame: false } })],
  ])('takes up the first nightmare lined up in the frame the target is %s, held faced and walked to with slot 1 on', (_label, lose) => {
    const rig = fighting();
    const time = tickUntil(rig, 0, 300, () => false);
    rig.session.toggleGazeLock();
    rig.sent.length = 0;

    lose(rig);

    const fightsSouth = (): void => {
      expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, true, [WEST]]);
      expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 16 } });
    };
    fightsSouth();
    expect(targets(rig)).toEqual([{}, { targetId: SOUTH }]);
    expect(rig.queues.at(-1)).toEqual([WEST]);
    rig.session.runTick(time);
    fightsSouth();
  });

  it.each<[string, (rig: Rig) => void]>([
    ['driven off', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } })],
    ['out of view', (rig) => rig.controller.dispatch({ tag: 'leave', payload: { entityId: EAST, leftGame: false } })],
  ])('takes up the next nightmare as the target is %s before a strike in the same frame can claim the player', (_label, lose) => {
    const rig = lined();
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 10.6, z: 10 }));
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    rig.session.runTick(0);
    expect(rig.session.predictor.walk).toBeUndefined();

    lose(rig);
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: NORTH, targetId: 'self', hit: true } });

    expect([rig.session.target, rig.session.queue]).toEqual([SOUTH, []]);
    expect(targets(rig)).toEqual([{ targetId: EAST }, {}, { targetId: SOUTH }]);
  });

  it.each<[string, (rig: Rig) => number, object]>([
    [
      'before the press steers, a walk under way',
      (rig) => {
        const time = tickUntil(rig, 0, 300, () => false);
        rig.session.pressGround({ x: 10, z: 4 }, time);
        return time;
      },
      { kind: 'path', destination: { x: 16, z: 10 } },
    ],
    [
      'steering',
      (rig) => {
        rig.session.pressGround({ x: 10, z: 4 }, 0);
        return tickUntil(rig, 0, HOLD_TO_STEER_MS + 100, () => false);
      },
      { kind: 'steer', toward: { x: 10, z: 4 } },
    ],
  ])('takes up the next nightmare with a press held on the ground %s, leaving the feet to the press', (_label, press, walk) => {
    const rig = fighting();
    const time = press(rig);
    expect(rig.session.predictor.walk).toMatchObject(walk);
    const before = rig.session.predictor.walk;
    const marks = [...rig.pressMarks];

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } });

    expect([rig.session.target, rig.session.gazeLocked, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, true, [WEST]]);
    expect(rig.session.predictor.walk).toBe(before);
    expect(rig.pressMarks).toEqual(marks);
    rig.session.runTick(time);
    expect(rig.session.predictor.walk).toMatchObject(walk);
    rig.session.runTick(time + HOLD_TO_STEER_MS);
    expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 10, z: 4 } });
    expect(rig.session.target).toBe(SOUTH);
  });

  it("takes up the next nightmare during the player's own channel, and walks to it only once the channel lands", () => {
    const rig = lined();
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.controller.dispatch(HEALER_KIT);
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 10.6, z: 10 }));
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    rig.session.runTick(0);
    rig.session.useAbility('deep-mend');
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 1.5, cooldowns: [{ abilityId: 'deep-mend', seconds: 6 }] } });
    const sent = rig.sent.length;
    const at = (): { x: number; z: number } => ({ ...rig.controller.entities.get('self')!.position });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } });
    const time = tickUntil(rig, 50, 1500, () => false);

    expect([rig.session.target, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, []]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 16 } });
    expect([at(), rig.sent.slice(sent).filter((message) => message.tag === 'move' && (message.payload.x !== 10 || message.payload.z !== 10))]).toEqual([
      { x: 10, z: 10 },
      [],
    ]);

    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
    tickUntil(rig, time, time + 500, () => false);
    expect(at().z).toBeGreaterThan(10);
  });

  it("takes up the next nightmare during the player's own channel after Escape stopped the walk it held, and walks to it only once the channel lands", () => {
    const rig = lined();
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.controller.dispatch(HEALER_KIT);
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    const walked = tickUntil(rig, 0, 300, () => false);
    rig.session.useAbility('deep-mend');
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 1.5, cooldowns: [{ abilityId: 'deep-mend', seconds: 6 }] } });
    expect(rig.session.stopWalk()).toBe(true);
    const sent = rig.sent.length;
    const at = (): { x: number; z: number } => ({ ...rig.controller.entities.get('self')!.position });
    const stood = at();
    expect(stood.x).toBeGreaterThan(10);

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } });
    const time = tickUntil(rig, walked, walked + 1500, () => false);

    expect([rig.session.target, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, []]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 16 } });
    expect([
      at(),
      rig.sent.slice(sent).filter((message) => message.tag === 'move' && (message.payload.x !== stood.x || message.payload.z !== stood.z)),
    ]).toEqual([stood, []]);

    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
    tickUntil(rig, time, time + 500, () => false);
    expect(at().z).toBeGreaterThan(stood.z);
  });

  it('takes up the next nightmare before the answer to an ability that channels nothing, and walks to it at once', () => {
    const rig = lined();
    rig.controller.dispatch(FIGHTER_KIT);
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 10.6, z: 10 }));
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    rig.session.runTick(0);
    const sent = rig.sent.length;
    rig.session.useAbility('brace');
    const at = (): { x: number; z: number } => ({ ...rig.controller.entities.get('self')!.position });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } });
    tickUntil(rig, 50, 500, () => false);

    expect([rig.session.target, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, []]);
    expect(at().z).toBeGreaterThan(10);
    const outbox = rig.sent.slice(sent);
    expect(outbox[0]).toEqual({ tag: 'useAbility', payload: { abilityId: 'brace' } });
    expect(outbox.filter((message) => message.tag === 'move' && message.payload.z > 10)).not.toEqual([]);
  });

  it("takes up the next nightmare before the answer to the player's own channel, and walks to it only once the channel lands", () => {
    const rig = lined();
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.controller.dispatch(HEALER_KIT);
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 10.6, z: 10 }));
    rig.session.pressEntity(EAST);
    rig.session.queueEntity(SOUTH);
    rig.session.runTick(0);
    rig.session.useAbility('deep-mend');
    const sent = rig.sent.length;
    const at = (): { x: number; z: number } => ({ ...rig.controller.entities.get('self')!.position });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: EAST, condition: 'fallen' } });
    const time = tickUntil(rig, 50, 500, () => false);

    expect([rig.session.target, rig.session.engaged, rig.session.queue]).toEqual([SOUTH, true, []]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 16 } });
    expect([at(), rig.sent.slice(sent).filter((message) => message.tag === 'move' && (message.payload.x !== 10 || message.payload.z !== 10))]).toEqual([
      { x: 10, z: 10 },
      [],
    ]);

    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 1.5, cooldowns: [{ abilityId: 'deep-mend', seconds: 6 }] } });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
    tickUntil(rig, time, time + 500, () => false);
    expect(at().z).toBeGreaterThan(10);
  });

  it('takes up no nightmare that left view and came back while lined up, though no tick has run since', () => {
    const rig = fighting();
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: SOUTH, leftGame: false } });
    rig.controller.dispatch(entityFrame({ id: SOUTH, kind: 'monster', name: 'Ghost', x: 10, z: 16 }));
    expect(rig.session.queue).toEqual([WEST]);

    rig.controller.dispatch({ tag: 'leave', payload: { entityId: EAST, leftGame: false } });

    expect([rig.session.target, rig.session.queue]).toEqual([WEST, []]);
  });

  it('is cleared as the target is lost under an overlay', () => {
    const rig = fighting();
    rig.controller.presentedOverlay = { kind: 'gameMenu' };

    rig.controller.dispatch({ tag: 'leave', payload: { entityId: EAST, leftGame: false } });

    expect([rig.session.target, rig.session.queue]).toEqual([undefined, []]);
    expect(rig.queues.at(-1)).toEqual([]);
  });

  it('is cleared as the target is lost while the player waits at a door', () => {
    const rig = waitingOnDoor();
    rig.controller.dispatch(entityFrame({ id: EAST, kind: 'monster', name: 'Ghost', x: 16, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: SOUTH, kind: 'monster', name: 'Ghost', x: 10, z: 16 }));
    rig.session.selectEntity(EAST);
    rig.session.queueEntity(SOUTH);
    expect(rig.session.queue).toEqual([SOUTH]);

    rig.controller.dispatch({ tag: 'leave', payload: { entityId: EAST, leftGame: false } });

    expect([rig.session.target, rig.session.queue, rig.session.predictor.walk]).toEqual([undefined, [], undefined]);
  });

  it('lets go on the next tick of every nightmare a quest taken on forbids striking, and takes none back once it ends', () => {
    const rig = fighting();
    const quests = (active: { questId: string; progress: number[] }[]): SomnioMessage => ({ tag: 'quests', payload: { active, done: [], bounties: [] } });

    rig.controller.dispatch(quests([{ questId: 'healer-trial', progress: [0] }]));
    rig.session.runTick(0);
    expect(rig.session.queue).toEqual([]);
    expect(rig.queues.at(-1)).toEqual([]);

    rig.controller.dispatch(quests([]));
    rig.session.runTick(100);
    expect(rig.session.queue).toEqual([]);
  });

  it('is cleared by a fall, and a player raised from it has none', () => {
    const rig = fighting();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(rig.session.queue).toEqual([]);
    expect(rig.queues.at(-1)).toEqual([]);

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'hurt' } });
    rig.session.runTick(0);
    expect([rig.session.target, rig.session.queue]).toEqual([EAST, []]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['the target cleared', (rig) => rig.session.clearTarget()],
    ['a left press on another nightmare', (rig) => rig.session.pressEntity(NORTH)],
    ['a left press on a nightmare lined up', (rig) => rig.session.pressEntity(WEST)],
    ['a left press on an NPC', (rig) => rig.session.pressEntity(GUARD)],
    ['a new space', (rig) => rig.controller.dispatch(enterSpaceFrame('Hall'))],
  ])('is cleared by %s', (_label, cancel) => {
    const rig = fighting();
    cancel(rig);
    rig.session.runTick(0);
    expect(rig.session.queue).toEqual([]);
    expect(rig.queues.at(-1)).toEqual([]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['a tap on the ground', (rig) => tapGround(rig, { x: 10, z: 4 })],
    [
      'a steer',
      (rig) => {
        rig.session.pressGround({ x: 10, z: 4 }, 0);
        rig.session.runTick(HOLD_TO_STEER_MS + 100);
      },
    ],
    ['a right press on another body', (rig) => rig.session.selectEntity(GUARD)],
    ['a left press on the target', (rig) => rig.session.pressEntity(EAST)],
    ['the lock toggle', (rig) => rig.session.toggleGazeLock()],
  ])('is kept through %s', (_label, keep) => {
    const rig = fighting();
    keep(rig);
    rig.session.runTick(HOLD_TO_STEER_MS + 150);
    expect(rig.session.queue).toEqual([SOUTH, WEST]);
  });
});

describe('Tab and Q', () => {
  // From (10, 10): two nightmares due south at 3 m and 6 m, one south-east, one east, one west, and one north that is off the screen.
  const [NEAR_SOUTH, FAR_SOUTH, SOUTH_EAST, EAST, WEST, OFF_SCREEN] = ['monster:1', 'monster:2', 'monster:3', 'monster:4', 'monster:5', 'monster:6'];
  const PLAYER = { x: 10, z: 10 };
  const SOUTH_AIM = { x: 10, z: 20 };
  const onScreen = (entityId: string): boolean => entityId !== OFF_SCREEN;
  const tab = (rig: Rig, step: 1 | -1 = 1, aim: Point = SOUTH_AIM): string | undefined => {
    rig.session.cycleTarget(step, aim, onScreen);
    return rig.session.target;
  };

  /** A player at (10, 10) facing `facing`, with full pools, among the nightmares. */
  function among(facing = 0): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame({ facing }));
    for (const [id, x, z] of [
      [NEAR_SOUTH, 10, 13],
      [FAR_SOUTH, 10, 16],
      [SOUTH_EAST, 13, 13],
      [EAST, 16, 10],
      [WEST, 3, 10],
      [OFF_SCREEN, 10, 8],
    ] as const)
      rig.controller.dispatch(entityFrame({ id, kind: 'monster', name: 'Ghost', x, z }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it('takes the nightmare on screen nearest the aim, then each further in turn before any again, and back on Shift+Tab, walking nowhere', () => {
    const rig = among();
    expect([1, 2, 3, 4, 5, 6].map(() => tab(rig))).toEqual([NEAR_SOUTH, FAR_SOUTH, SOUTH_EAST, EAST, WEST, NEAR_SOUTH]);
    expect([tab(rig, -1), tab(rig, -1)]).toEqual([WEST, EAST]);
    expect(rig.sent.filter((message) => message.tag === 'target')).toHaveLength(8);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it('takes the last first on Shift+Tab, and starts afresh once the aim swings past 20 degrees or the target changes otherwise', () => {
    const rig = among();
    expect(tab(rig, -1)).toBe(WEST);
    // East-south-east, 15 degrees off due east: within the swing of a cycle aimed due east, but not of one aimed south.
    // A fresh cycle aimed east-south-east takes south-east, then the near one due south; one aimed due east would take east first.
    const eastish = { x: 20, z: 10 + 10 * Math.tan((15 * Math.PI) / 180) };
    expect(tab(rig, 1, eastish)).toBe(SOUTH_EAST);
    expect(tab(rig, 1, { x: 20, z: 10 })).toBe(NEAR_SOUTH);
    rig.session.selectEntity(NEAR_SOUTH);
    expect(tab(rig, -1)).toBe(WEST);
  });

  it('counts a nightmare nearer the player against how far it turns off the aim', () => {
    // Aimed 30 degrees east of south, the one 3 m south (30 degrees off) comes before the one 4.2 m south-east (15 degrees off).
    expect(tab(among(), 1, pointAhead(PLAYER, 30, 10))).toBe(NEAR_SOUTH);
    // Aimed due west, the one 7 m west comes before the one 3 m south, which turns 90 degrees off.
    expect(tab(among(), 1, { x: 0, z: 10 })).toBe(WEST);
  });

  it('steps past the target when a fresh cycle would take it first', () => {
    const rig = among();
    rig.session.selectEntity(NEAR_SOUTH);
    expect(tab(rig)).toBe(FAR_SOUTH);
    rig.session.selectEntity(WEST);
    expect(tab(rig, -1)).toBe(EAST);
  });

  it('keeps slot 1 on at the nightmare it takes, as a right press does while fighting', () => {
    const rig = among();
    rig.session.pressEntity(EAST);
    rig.session.stopWalk();
    rig.session.selectEntity(SOUTH_EAST);
    expect([rig.session.target, rig.session.engaged]).toEqual([SOUTH_EAST, true]);

    expect(tab(rig)).toBe(NEAR_SOUTH);
    expect(rig.session.engaged).toBe(true);
    expect(rig.selectionMarks.at(-1)).toEqual({ locked: true, acting: true });
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it.each<[string, (rig: Rig) => void]>([
    ['Tab', (rig) => rig.session.cycleTarget(1, SOUTH_AIM, onScreen)],
    ['Q with nothing targeted', (rig) => rig.session.chainTarget(SOUTH_AIM, onScreen)],
  ])('switches slot 1 on at the nightmare %s takes and holds a freed facing on it, as a left press does, without walking', (_key, take) => {
    const rig = among();
    rig.session.toggleGazeLock();
    expect([rig.session.facingFree, rig.session.engaged]).toEqual([true, false]);

    take(rig);
    expect([rig.session.target, rig.session.queue]).toEqual([NEAR_SOUTH, []]);
    expect([rig.session.facingFree, rig.session.engaged, rig.session.gazeLocked]).toEqual([false, true, true]);
    expect(rig.sent.filter((message) => message.tag === 'engage')).toEqual([{ tag: 'engage', payload: { on: true } }]);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it('takes a nightmare slot 1 cannot attack while a quest held forbids striking, which Q passes over', () => {
    const rig = among();
    rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'healer-trial', progress: [0] }], done: [], bounties: [] } });
    rig.session.chainTarget(SOUTH_AIM, onScreen);
    expect([rig.session.target, rig.session.predictor.walk]).toEqual([undefined, undefined]);

    expect(tab(rig)).toBe(NEAR_SOUTH);
    expect(rig.session.engaged).toBe(false);
    rig.session.chainTarget(SOUTH_AIM, onScreen);
    expect(rig.session.queue).toEqual([]);
  });

  it.each<[string, Point | undefined]>([
    ['with no aim, as the orb gives', undefined],
    ['aimed at the ground beside the player', { x: 10, z: 9.5 }],
  ])('takes two nightmares on two presses %s, the facing turned to the first between them', (_label, aim) => {
    // Facing 60 degrees, one more nightmare, 4.8 m away at 70 degrees, comes after south-east and before the near one due south.
    // Facing 45, as after the first press, a fresh cycle would take the near one due south after south-east instead.
    const rig = among(60);
    const turnedAway = 'monster:7';
    rig.controller.dispatch(entityFrame({ id: turnedAway, kind: 'monster', name: 'Ghost', ...pointAhead(PLAYER, 70, 4.8) }));
    rig.session.cycleTarget(1, aim, onScreen);
    expect(rig.session.target).toBe(SOUTH_EAST);
    rig.session.runTick(0);
    expect(rig.controller.entities.get('self')!.facing).toBeCloseTo(45, 9);
    rig.session.cycleTarget(1, aim, onScreen);
    expect(rig.session.target).toBe(turnedAway);
  });

  it('lines up the next nightmare toward the aim that is neither the target nor queued', () => {
    const rig = among();
    rig.session.pressEntity(NEAR_SOUTH);
    rig.session.queueEntity(FAR_SOUTH);
    rig.session.chainTarget(SOUTH_AIM, onScreen);
    rig.session.chainTarget(SOUTH_AIM, onScreen);
    expect([rig.session.target, rig.session.queue]).toEqual([NEAR_SOUTH, [FAR_SOUTH, SOUTH_EAST, EAST]]);
  });
});

describe('the own frame', () => {
  const HEALER = progressionFrame('healer', { touch: 1 });

  function standing(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, healthCurrent: FULL.healthMax / 4 } });
    return rig;
  }

  it('makes the player their own target on a press, health read from their own pools, and moves on with the next frame', () => {
    const rig = standing();
    expect(rig.session.vitalsOf('self')).toBeUndefined();
    rig.session.pressOwnFrame();
    expect(rig.session.target).toBe('self');
    expect(rig.sent).toContainEqual({ tag: 'target', payload: { targetId: 'self' } });
    expect(rig.session.vitalsOf('self')).toBe(0.25);
    rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, healthCurrent: FULL.healthMax / 2 } });
    expect(rig.session.vitalsOf('self')).toBe(0.5);
    rig.session.pressOwnFrame();
    expect(rig.session.target).toBe('self');
  });

  it('makes a Healer their own target too, keeping Mend on from the dreamer before, so it mends themselves', () => {
    const rig = standing();
    rig.controller.dispatch(HEALER);
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.session.selectEntity('bren');
    rig.session.toggleEngage();
    rig.session.pressOwnFrame();
    rig.session.runTick(0);
    expect([rig.session.target, rig.session.engaged, rig.session.engageAction()]).toEqual(['self', true, 'mend']);
    expect(rig.session.vitalsOf('self')).toBe(0.25);
  });

  it('does nothing while the player lies fallen', () => {
    const rig = standing();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    rig.session.pressOwnFrame();
    expect(rig.session.target).toBeUndefined();
  });
});

describe('slot 1 at a dreamer', () => {
  const HEALER = progressionFrame('healer', { touch: 1 });
  const engages = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'engage' ? [message.payload] : []));

  function healer(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'cara', kind: 'player', name: 'Cara', x: 9, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(HEALER);
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    return rig;
  }

  /** Targets the dreamer and switches Mend on. */
  function mend(rig: Rig, entityId: string): void {
    rig.session.selectEntity(entityId);
    rig.session.toggleEngage();
  }

  it('is Mend for a Healer with the Moonstone in hand, whose right press at a dreamer only targets them', () => {
    const rig = healer();
    rig.selections.length = 0;
    rig.session.selectEntity('bren');
    expect([rig.session.target, rig.session.engaged, rig.session.engageAction()]).toEqual(['bren', false, 'mend']);
    expect(rig.selections).toEqual(['bren']);
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(true);
    rig.session.toggleEngage();
    expect(engages(rig)).toEqual([{ on: true }, { on: false }]);
  });

  it('is switched on as Mend by a left press at a dreamer for a Healer with the Moonstone in hand, and not with it put away', () => {
    const rig = healer();
    rig.session.pressEntity('bren');
    expect([rig.session.target, rig.session.engaged, rig.session.engageAction()]).toEqual(['bren', true, 'mend']);
    expect(engages(rig)).toEqual([{ on: true }]);

    const without = healer();
    without.controller.dispatch(MOONSTONE_PUT_AWAY);
    without.session.pressEntity('bren');
    expect([without.session.target, without.session.engaged]).toEqual(['bren', false]);
    expect(engages(without)).toEqual([]);
  });

  it('lets a Healer mending a dreamer walk off facing the way they walk', () => {
    const rig = healer();
    mend(rig, 'bren');
    tapGround(rig, { x: 10, z: 4 });
    tickUntil(rig, 0, 300, () => false);
    expect([rig.session.engaged, rig.session.engageAction(), rig.session.predictor.walk?.kind]).toEqual([true, 'mend', 'path']);
    expect(rig.controller.entities.get('self')!.facing).toBeCloseTo(headingFromVector(0, -1), 6);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['for a Healer with the Moonstone put away', (rig) => rig.controller.dispatch(MOONSTONE_PUT_AWAY)],
    ['for a Fighter', (rig) => rig.controller.dispatch(progressionFrame('fighter'))],
  ])('cannot be switched on %s', (_label, arrange) => {
    const rig = healer();
    arrange(rig);
    rig.session.selectEntity('bren');
    expect(rig.session.engageAction()).toBeUndefined();
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([]);
  });

  it('is nothing at an NPC, a master included', () => {
    const rig = healer();
    rig.controller.dispatch(entityFrame({ id: 'npc:Meadow/sana', kind: 'npc', name: 'Sana', x: 14, z: 10, service: 'healerMaster' }));
    rig.session.selectEntity('npc:Meadow/sana');
    expect([rig.session.target, rig.session.engageAction()]).toEqual(['npc:Meadow/sana', undefined]);
    rig.session.toggleEngage();
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([]);
  });

  it('stays on from one dreamer to the next, and at a nightmare, which the empty main hand attacks', () => {
    const rig = healer();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 14, z: 10 }));
    mend(rig, 'bren');
    rig.session.pressPlayerName('Cara');
    rig.session.runTick(0);
    expect([rig.session.target, rig.session.engaged]).toEqual(['cara', true]);
    rig.session.selectEntity('monster:1');
    rig.session.runTick(100);
    expect([rig.session.engaged, rig.session.engageAction()]).toEqual([true, 'attack']);
    expect(engages(rig)).toEqual([{ on: true }, { on: true }, { on: true }]);
  });

  it('walks a Healer pressing a fallen dreamer into touch, and one of Swift Return only within the 5 m they raise from', () => {
    const fallenAway = (rank: number): Rig => {
      const rig = healer();
      const talents = [{ talentId: 'touch', rank: 2 }, { talentId: 'drawing-back', rank: 1 }, ...(rank === 0 ? [] : [{ talentId: 'swift-return', rank }])];
      const bar = barMessage(['shared-light', undefined, undefined, undefined, undefined]);
      rig.controller.dispatch({ tag: 'progression', payload: { level: 12, experience: 0, role: 'healer', spec: 'healer-mender', talents, bar } });
      rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 14.5, z: 10, condition: 'fallen' }));
      rig.session.pressEntity('bren');
      return rig;
    };

    const near = fallenAway(1);
    expect([near.session.target, near.session.engaged, near.session.predictor.walk]).toEqual(['bren', true, undefined]);
    expect(fallenAway(0).session.predictor.walk).toMatchObject({ kind: 'path' });
  });

  it('stays on when the dreamer it mends falls, since Mend raises them', () => {
    const rig = healer();
    mend(rig, 'bren');
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'fallen' } });
    rig.session.runTick(0);
    expect([rig.session.engaged, rig.session.engageAction()]).toEqual([true, 'mend']);
  });

  /** The server switches it off at each of these on its own, so the client sends nothing for it. */
  it.each<[string, (rig: Rig) => void]>([
    ['the target out of view', (rig) => rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false } })],
    ['the Moonstone put away', (rig) => rig.controller.dispatch(MOONSTONE_PUT_AWAY)],
    ['a fall', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ['a new space', (rig) => rig.controller.dispatch(enterSpaceFrame('Hall'))],
  ])('goes off with %s, sending no engage frame', (_label, end) => {
    const rig = healer();
    mend(rig, 'bren');
    end(rig);
    rig.session.runTick(0);
    expect(rig.session.engaged).toBe(false);
    expect(engages(rig)).toEqual([{ on: true }]);
  });

  describe('a raise the Healer gives', () => {
    const raising = (state: RaisingState, healerIds = ['self']) => raisingFrame('bren', healerIds, state);

    it('reports it done and broken, and says nothing of taking hold', () => {
      const rig = healer();
      mend(rig, 'bren');
      rig.controller.dispatch(raising('holding'));
      expect(rig.controller.chatHistory).toEqual([]);
      rig.controller.dispatch(raising('broken'));
      rig.controller.dispatch(raising('holding'));
      rig.controller.dispatch(raising('done'));
      expect(rig.controller.chatHistory).toEqual([
        { kind: 'raiseBrokenOther', targetName: 'Bren' },
        { kind: 'raisedOther', targetName: 'Bren' },
      ]);
    });

    it('reports losing hold when a snapshot leaves the Healer out while another holds on, and nothing of the other joining', () => {
      const rig = healer();
      mend(rig, 'bren');
      rig.controller.dispatch(raising('holding'));
      rig.controller.dispatch(raising('holding', ['self', 'cara']));
      expect(rig.controller.chatHistory).toEqual([]);
      rig.controller.dispatch(raising('holding', ['cara']));
      expect(rig.controller.chatHistory).toEqual([{ kind: 'raiseBrokenOther', targetName: 'Bren' }]);
    });

    it('reports losing hold once, and nothing when another Healer then begins anew', () => {
      const rig = healer();
      mend(rig, 'bren');
      rig.controller.dispatch(raising('holding'));
      rig.controller.dispatch(raising('broken'));
      rig.controller.dispatch(raising('holding', ['cara']));
      expect(rig.controller.chatHistory).toEqual([{ kind: 'raiseBrokenOther', targetName: 'Bren' }]);
    });

    it.each<[string, (rig: Rig) => void]>([
      ['switches Mend off', (rig) => rig.session.toggleEngage()],
      ['targets another dreamer', (rig) => rig.session.selectEntity('cara')],
      ['puts the Moonstone away', (rig) => rig.controller.dispatch(MOONSTONE_PUT_AWAY)],
      ['falls', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ])('says nothing of losing hold when the Healer first %s', (_label, letGo) => {
      for (const end of [raising('broken', ['self', 'cara']), raising('holding', ['cara'])]) {
        const rig = healer();
        mend(rig, 'bren');
        rig.controller.dispatch(raising('holding', ['self', 'cara']));
        letGo(rig);
        rig.controller.dispatch(end);
        expect(rig.controller.chatHistory.filter((line) => line.kind !== 'fell')).toEqual([]);
      }
    });

    it('tells every Healer named at the end that it is done, and no one who dropped out before it', () => {
      const named = healer();
      named.controller.dispatch(raising('done', ['cara', 'self']));
      expect(named.controller.chatHistory).toEqual([{ kind: 'raisedOther', targetName: 'Bren' }]);

      const dropped = healer();
      mend(dropped, 'bren');
      dropped.controller.dispatch(raising('holding', ['self', 'cara']));
      dropped.session.toggleEngage();
      dropped.controller.dispatch(raising('holding', ['cara']));
      dropped.controller.dispatch(raising('done', ['cara']));
      expect(dropped.controller.chatHistory).toEqual([]);
    });

    /** The dreamer took their raise along when they left, with no frame to say so. */
    it('says nothing of losing hold of a dreamer who left and came back to another Healer', () => {
      const rig = healer();
      mend(rig, 'bren');
      rig.controller.dispatch(raising('holding'));
      rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: true } });
      rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10, condition: 'fallen' }));
      rig.controller.dispatch(raising('holding', ['cara']));
      expect([rig.session.target, rig.session.engaged]).toEqual([undefined, false]);
      expect(rig.controller.chatHistory.filter((line) => line.kind !== 'left' && line.kind !== 'joined')).toEqual([]);
    });
  });
});

describe('abilities', () => {
  const GHOST = 'monster:1';
  const uses = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'useAbility' ? [message.payload.abilityId] : []));

  /** A Fighter at (10, 10) with Brace and Lunge learned and full pools, a nightmare a leap away to the north, and Bren beside them. */
  function fighter(blockers: Blocker[] = []): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { blockers })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 7 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(FIGHTER_KIT);
    return rig;
  }

  it('shows each ability on its place of the bar, a gap as an empty slot, and uses none the bar does not hold', () => {
    const rig = fighter();
    const { payload } = FIGHTER_KIT as Extract<SomnioMessage, { tag: 'progression' }>;
    rig.controller.dispatch({ tag: 'progression', payload: { ...payload, bar: [{}, {}, { abilityId: 'brace' }, {}, {}] } });
    expect(rig.session.abilitySlots().map((slot) => slot?.abilityId)).toEqual([undefined, undefined, 'brace', undefined, undefined]);
    rig.session.select(GHOST);
    rig.session.useAbility('lunge');
    expect(uses(rig)).toEqual([]);
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['brace']);
  });

  it('fills the belt with the abilities on the bar, in its places', () => {
    const rig = fighter();
    expect(rig.session.bar).toEqual(['brace', 'lunge', undefined, undefined, undefined]);
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)).toEqual([
      { abilityId: 'brace', used: ABILITIES.brace, rank: 1, cost: 15, cooldownSeconds: 15, channelSeconds: undefined, refusal: undefined, cooldown: undefined },
      {
        abilityId: 'lunge',
        used: ABILITIES.lunge,
        rank: 2,
        cost: 12,
        cooldownSeconds: 8,
        channelSeconds: undefined,
        refusal: 'recipient',
        cooldown: undefined,
      },
    ]);
    rig.session.select(GHOST);
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[1]).toEqual({
      abilityId: 'lunge',
      used: ABILITIES.lunge,
      rank: 2,
      cost: 12,
      cooldownSeconds: 8,
      channelSeconds: undefined,
      refusal: undefined,
      cooldown: undefined,
    });
  });

  it.each<[string, (rig: Rig) => void]>([
    ['the ability is not learned', (rig) => rig.controller.dispatch(progressionFrame('fighter'))],
    ['the Spirit is short of its cost', (rig) => rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, spiritCurrent: 11 } })],
    ['the player lies fallen', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
    ['the target stands out of reach', (rig) => rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 2 }))],
    [
      'its own cooldown runs',
      (rig) => rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [{ abilityId: 'lunge', seconds: 2 }] } }),
    ],
    ['the global cooldown runs', (rig) => rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0.5, cooldowns: [] } })],
    [
      'a quest held forbids striking',
      (rig) => rig.controller.dispatch({ tag: 'quests', payload: { active: [{ questId: 'follow-no-water', progress: [0] }], done: [], bounties: [] } }),
    ],
  ])('neither asks for Lunge nor leaps while %s', (_label, arrange) => {
    const rig = fighter();
    rig.session.select(GHOST);
    arrange(rig);
    rig.session.useAbility('lunge');
    expect(uses(rig)).toEqual([]);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  it('neither offers nor asks for Lunge across a wall between the player and where the leap lands, and leaves every other ability be', () => {
    const rig = fighter([{ id: 'wall', x: 9, z: 8.4, width: 2, depth: 0.2, yaw: 0 }]);
    rig.session.select(GHOST);
    expect(
      rig.session
        .abilitySlots()
        .filter((slot) => slot !== undefined)
        .map(({ refusal }) => refusal),
    ).toEqual([undefined, 'wall']);
    rig.session.useAbility('lunge');
    expect(uses(rig)).toEqual([]);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  /** The seat's point lies inside the chair's collider, so the leap's line is open only from the exit the use stands the player onto. */
  it("offers a seated Fighter's Lunge whose line from their seat's exit is open", () => {
    const rig = makeRig({ registry: bundledModelRegistry() });
    rig.controller.dispatch(enterSpaceFrame());
    const placements = [{ id: 'chair-1', modelId: 'chair', x: 10, z: 10, yaw: 0, elevation: 0 }];
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements })));
    const chair = rig.controller.world!.seats[0]!;
    const east = chair.entries.reduce((eastmost, entry) => (entry.point.x > eastmost.point.x ? entry : eastmost));
    rig.controller.dispatch(entityFrame({ x: east.point.x, z: east.point.z }));
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 14, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(FIGHTER_KIT);
    const entry = chair.entries.indexOf(east);
    rig.controller.dispatch({ tag: 'posture', payload: { entityId: 'self', posture: { pose: 'seated', seat: chair.ref }, entry, placementRevision: 1 } });
    expect(rig.controller.entities.get('self')!.position).toEqual(chair.point);
    rig.session.select(GHOST);
    expect(
      rig.session
        .abilitySlots()
        .filter((slot) => slot !== undefined)
        .map(({ refusal }) => refusal),
    ).toEqual([undefined, undefined]);
  });

  it('keeps the walk under way going through an instant use, which holds nothing still', () => {
    const rig = fighter();
    tapGround(rig, { x: 10, z: 14 });
    const at = (): number => rig.controller.entities.get('self')!.position.z;
    for (let ms = 0; ms <= 300; ms += 25) rig.session.runTick(ms);
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['brace']);
    const before = at();

    for (let ms = 325; ms <= 600; ms += 25) rig.session.runTick(ms);

    expect(at()).toBeGreaterThan(before + 0.4);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 14 } });
  });

  it("offers a Moonblade of Heavy Moon a free Moonstrike after three of their swings in a row land, as the server counts them from the player's own blows", () => {
    const rig = fighter();
    const bar = barMessage(['moonstrike', undefined, undefined, undefined, undefined]);
    const talents = [{ talentId: 'heavy-moon', rank: 1 }];
    rig.controller.dispatch({ tag: 'progression', payload: { level: 12, experience: 0, role: 'healer', spec: 'healer-warden', talents, bar } });
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword'), item('moonstone')] })));
    rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, spiritCurrent: 0 } });
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 9.3 }));
    rig.session.select(GHOST);
    const refusal = () => rig.session.abilitySlots()[0]!.refusal;
    const blow = (hit: boolean) => rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit } });
    rig.now = 1000;

    blow(true);
    blow(false);
    blow(true);
    blow(true);
    expect(refusal()).toBe('cost');
    blow(true);
    expect(refusal()).toBeUndefined();

    // The free Moonstrike's own blow is no swing, and it starts the count over.
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'moonstrike', targetId: GHOST } });
    blow(true);
    expect(refusal()).toBe('cost');
    rig.now = 2000;
    blow(true);
    blow(true);
    expect(refusal()).toBe('cost');
    blow(true);
    expect(refusal()).toBeUndefined();
  });

  it("offers a Moonblade in summer's set every third Moonstrike free, as the server counts them from the player's own uses in the space", () => {
    const rig = fighter();
    const bar = barMessage(['moonstrike', undefined, undefined, undefined, undefined]);
    rig.controller.dispatch({ tag: 'progression', payload: { level: 12, experience: 0, role: 'healer', spec: 'healer-warden', talents: [], bar } });
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword'), item('moonstone'), ...setOf(6, 'healer', 2)] })));
    rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, spiritCurrent: 0 } });
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 9.3 }));
    rig.session.select(GHOST);
    const free = () => rig.session.abilitySlots()[0]!.refusal !== 'cost';
    const freeAfterEach = [1, 2, 3, 4, 5].map(() => {
      rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'moonstrike', targetId: GHOST } });
      return free();
    });
    expect(freeAfterEach).toEqual([false, true, false, false, true]);
  });

  it("tells the scene how many dreamers a Moonblade's own swing that lands mends by Moonlit Edge, and none for a miss, a Moonstrike's blow, or another dreamer's swing", () => {
    const rig = fighter();
    const bar = barMessage(['moonstrike', undefined, undefined, undefined, undefined]);
    const talents = [{ talentId: 'wide-moonlight', rank: 1 }];
    rig.controller.dispatch({ tag: 'progression', payload: { level: 12, experience: 0, role: 'healer', spec: 'healer-warden', talents, bar } });
    rig.controller.dispatch(inventoryFrame(carrying({ worn: [item('sword'), item('moonstone')] })));
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 9.3 }));
    rig.now = 1000;
    rig.shown.length = 0;

    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit: true } });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit: false } });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'far', targetId: GHOST, hit: true } });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'moonstrike', targetId: GHOST } });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit: true } });

    expect(rig.shown.filter(([name]) => name === 'showBlow').map((call) => call.at(-2))).toEqual([2, 0, 0, 0]);
  });

  it('flashes Balance given back for a swing of the player that lands, but not for one their talents or effects freed of Balance', () => {
    const rig = fighter();
    let flashes = 0;
    rig.session.onBalanceGivenBack = () => (flashes += 1);
    const on = (spec: Spec, talents: Record<string, number>) =>
      rig.controller.dispatch({
        tag: 'progression',
        payload: {
          level: 12,
          experience: 0,
          role: 'fighter',
          spec,
          talents: Object.entries(talents).map(([talentId, rank]) => ({ talentId, rank })),
          bar: barMessage([]),
        },
      });
    const swing = (hit: boolean, hand?: 'offHand') =>
      rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'self', targetId: GHOST, hit, ...(hand === undefined ? {} : { hand }) } });
    const counted = (act: () => void): number => {
      const before = flashes;
      act();
      return flashes - before;
    };
    rig.now = 1000;

    // True Aim's second rank frees the swing after a miss.
    on('fighter-blades', { strike: 1, 'true-aim': 2 });
    expect(counted(() => swing(true))).toBe(1);
    swing(false);
    expect([counted(() => swing(true)), counted(() => swing(true))]).toEqual([0, 1]);

    // Alternating Hands' second rank frees the off hand's after a swing of the main hand that landed.
    on('fighter-blades', { strike: 1, 'alternating-hands': 2 });
    swing(true);
    expect(counted(() => swing(true, 'offHand'))).toBe(0);
    swing(false);
    expect(counted(() => swing(true, 'offHand'))).toBe(1);

    // Riposte's second rank frees the next swing of the main hand after a nightmare's miss.
    on('fighter-tank', { strike: 1, riposte: 2 });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit: false } });
    expect([counted(() => swing(true)), counted(() => swing(true))]).toEqual([0, 1]);

    // Borrowed Time frees every swing in a Flurry.
    on('fighter-blades', { strike: 1, 'borrowed-time': 1 });
    rig.controller.dispatch({ tag: 'effects', payload: { entityId: 'self', effects: [{ effectId: 'flurrying', seconds: 6 }] } });
    expect(counted(() => swing(true))).toBe(0);
  });

  it('keeps the cooldowns the server sends on its own clock, each begun as long before its end as it runs at the rank held, and asks again once they end', () => {
    const rig = fighter();
    rig.session.select(GHOST);
    rig.now = 1000;
    // Lunge runs 8 s at rank 2, so 6 s left of it began 2 s ago.
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0.5, cooldowns: [{ abilityId: 'lunge', seconds: 6 }] } });
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)).toEqual([
      {
        abilityId: 'brace',
        used: ABILITIES.brace,
        rank: 1,
        cost: 15,
        cooldownSeconds: 15,
        channelSeconds: undefined,
        refusal: undefined,
        cooldown: { startedAtMs: 750, endsAtMs: 1500, global: true },
      },
      {
        abilityId: 'lunge',
        used: ABILITIES.lunge,
        rank: 2,
        cost: 12,
        cooldownSeconds: 8,
        channelSeconds: undefined,
        refusal: undefined,
        cooldown: { startedAtMs: -1000, endsAtMs: 7000, global: false },
      },
    ]);
    rig.now = 1500;
    rig.session.useAbility('brace');
    rig.now = 6999;
    rig.session.useAbility('lunge');
    expect(uses(rig)).toEqual(['brace']);
    rig.now = 7000;
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[1]!.cooldown).toBeUndefined();
    rig.session.useAbility('lunge');
    expect(uses(rig)).toEqual(['brace', 'lunge']);
  });

  it("reads the set worn as the server does, leaving out pieces above the player's level", () => {
    const rig = fighter();
    const lunge = () => rig.session.abilitySlots().find((slot) => slot?.abilityId === 'lunge')!.cooldownSeconds;
    rig.controller.dispatch(inventoryFrame(carrying({ worn: setOf(6, 'fighter').map((piece) => ({ ...piece, requiredLevel: 2 })) })));
    expect(lunge()).toBe(8);
    rig.controller.dispatch(progressionFrame('fighter', { strike: 2, guard: 1, brace: 1, lunge: 2 }, 2));
    expect(lunge()).toBeCloseTo(16 / 3);
  });

  it('times a cooldown by the set worn as it starts, and keeps its start through a later frame once a piece of the set is taken off', () => {
    const rig = fighter();
    rig.session.select(GHOST);
    rig.controller.dispatch(inventoryFrame(carrying({ worn: setOf(6, 'fighter') })));
    // Lunge runs 8 s at rank 2, a third shorter with the Fighters' six pieces.
    const lunge = 16 / 3;
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[1]!.cooldownSeconds).toBeCloseTo(lunge);
    rig.now = 1000;
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0.75, cooldowns: [{ abilityId: 'lunge', seconds: lunge }] } });
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[1]!.cooldown).toEqual({
      startedAtMs: 1000,
      endsAtMs: 1000 + lunge * 1000,
      global: false,
    });

    rig.now = 2000;
    rig.controller.dispatch(inventoryFrame(carrying({ worn: setOf(5, 'fighter') })));
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[1]!.cooldownSeconds).toBe(8);
    rig.now = 3000;
    rig.controller.dispatch({
      tag: 'cooldowns',
      payload: {
        globalSeconds: 0.75,
        cooldowns: [
          { abilityId: 'brace', seconds: 15 },
          { abilityId: 'lunge', seconds: lunge - 2 },
        ],
      },
    });
    const [brace, lunging] = rig.session
      .abilitySlots()
      .filter((slot) => slot !== undefined)
      .map(({ cooldown }) => cooldown);
    expect(brace).toEqual({ startedAtMs: 3000, endsAtMs: 18000, global: false });
    expect(lunging?.startedAtMs).toBe(1000);
    expect(lunging?.endsAtMs).toBeCloseTo(1000 + lunge * 1000);
  });

  it('runs its state hook as an ability comes in reach or leaves its cooldown, and not on a tick that changes neither', () => {
    const rig = fighter();
    let changes = 0;
    rig.session.onStateChanged = () => (changes += 1);
    rig.session.select(GHOST);
    rig.session.runTick(0);
    changes = 0;
    rig.session.runTick(50);
    rig.session.runTick(100);
    expect(changes).toBe(0);
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 10, z: 2 }));
    rig.session.runTick(150);
    expect(changes).toBe(1);
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [{ abilityId: 'brace', seconds: 1 }] } });
    rig.session.runTick(200);
    changes = 0;
    rig.now = 1000;
    rig.session.runTick(250);
    expect(changes).toBe(1);
  });

  it('uses an ability once for two presses inside the round trip, sweeping the global cooldown from the first, until the answer comes', () => {
    const rig = fighter();
    rig.session.select(GHOST);
    rig.now = 1000;
    rig.session.useAbility('lunge');
    rig.now = 1100;
    rig.session.useAbility('lunge');
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['lunge']);
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[0]!.cooldown).toEqual({ startedAtMs: 1000, endsAtMs: 1750, global: true });

    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [{ abilityId: 'lunge', seconds: 7.9 }] } });
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['lunge', 'brace']);
  });

  it('frees the belt once a use the server refused goes unanswered for a while', () => {
    const rig = fighter();
    rig.now = 1000;
    rig.session.useAbility('brace');
    // Past the global cooldown, still awaiting the answer.
    rig.now = 1900;
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['brace']);
    rig.now = 2000;
    rig.session.useAbility('brace');
    expect(uses(rig)).toEqual(['brace', 'brace']);
  });

  it('never leaps for a Lunge the server refuses, which no ability frame answers', () => {
    const rig = fighter();
    rig.session.select(GHOST);
    rig.now = 1000;
    rig.session.useAbility('lunge');
    for (let ms = 1000; ms <= 3000; ms += 50) {
      rig.now = ms;
      rig.session.runTick(ms);
    }
    expect(uses(rig)).toEqual(['lunge']);
    expect(rig.session.predictor.walk).toBeUndefined();
    expect(rig.controller.entities.get('self')!.position).toEqual({ x: 10, z: 10 });
  });

  it('starts a new space with no cooldowns until the snapshot its join sends', () => {
    const rig = fighter();
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0.5, cooldowns: [{ abilityId: 'brace', seconds: 9 }] } });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    expect(
      rig.session
        .abilitySlots()
        .filter((slot) => slot !== undefined)
        .map(({ cooldown }) => cooldown),
    ).toEqual([undefined, undefined]);
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [{ abilityId: 'brace', seconds: 4 }] } });
    expect(rig.session.abilitySlots().filter((slot) => slot !== undefined)[0]!.cooldown).toEqual({ startedAtMs: -11000, endsAtMs: 4000, global: false });
  });

  it('plays an ability on whoever used it, saying when its nightmare evaded it, and ignores one this client does not know', () => {
    const rig = fighter();
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'rally' } });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'dream-bolt', targetId: GHOST, evaded: true } });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'nightmare-song', targetId: GHOST } });
    expect(rig.shown).toEqual([
      ['showAbility', 'bren', 'rally', undefined, undefined],
      ['showAbility', 'bren', 'dream-bolt', GHOST, { evaded: true }],
    ]);
  });
});

describe('a channel', () => {
  const uses = (rig: Rig) => rig.sent.flatMap((message) => (message.tag === 'useAbility' ? [message.payload.abilityId] : []));

  /** A Healer who has learned Deep Mend and Renewal, the Moonstone in hand, at (10, 10), with Bren beside them. */
  function healer(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 12, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(MOONSTONE_IN_HAND);
    rig.controller.dispatch(HEALER_KIT);
    return rig;
  }

  /** Ticks every 25 ms from `fromMs` to `toMs`, the session's clock with them. */
  const ticks = (rig: Rig, fromMs: number, toMs: number): void => {
    for (let ms = fromMs; ms <= toMs; ms += 25) {
      rig.now = ms;
      rig.session.runTick(ms);
    }
  };
  const at = (rig: Rig): { x: number; z: number } => ({ ...rig.controller.entities.get('self')!.position });
  /** The positions of the moves sent from the `from`th message on. */
  const movesFrom = (rig: Rig, from: number) =>
    rig.sent.slice(from).flatMap((message) => (message.tag === 'move' ? [{ x: message.payload.x, z: message.payload.z }] : []));
  /** The moves sent from the `from`th message on. Held still by a channel, the player sends only the report of the tick they stop on, which moves nothing and so breaks nothing. */
  const reportsFrom = (rig: Rig, from: number): SomnioMessage[] => rig.sent.slice(from).filter(({ tag }) => tag === 'move');
  /** The server's answer to a Deep Mend it takes: the channel's start, then the cooldowns. */
  const channelStarts = (rig: Rig): void => {
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 1.5, cooldowns: [{ abilityId: 'deep-mend', seconds: 6 }] } });
  };
  const channelEnds = (rig: Rig, phase: 'done' | 'broken'): void => {
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase } });
  };
  const near = (a: { x: number; z: number }, b: { x: number; z: number }): boolean => Math.hypot(a.x - b.x, a.z - b.z) <= PATH_FOLLOWING.arrivalMeters;

  it.each(['done', 'broken'] as const)(
    'holds a held steer still through the channel, after the report the heartbeat held back, and steers on toward the pointer once it is %s',
    (phase) => {
      const rig = healer();
      rig.session.pressGround({ x: 10, z: 14 }, 0);
      ticks(rig, 0, 300);
      expect(rig.session.predictor.walk?.kind).toBe('steer');
      rig.session.runTick(325);

      rig.session.useAbility('deep-mend');
      expect(rig.sent.slice(-2)).toEqual([
        { tag: 'move', payload: expect.objectContaining(rig.controller.entities.get('self')!.position) },
        { tag: 'useAbility', payload: { abilityId: 'deep-mend' } },
      ]);
      const still = at(rig);
      const sent = rig.sent.length;
      channelStarts(rig);
      rig.session.moveHold({ x: 12, z: 14 });
      ticks(rig, 350, 1800);

      expect(at(rig)).toEqual(still);
      expect(reportsFrom(rig, sent)).toEqual([stopReport(rig)]);
      expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 12, z: 14 } });

      channelEnds(rig, phase);
      ticks(rig, 1825, 2200);
      expect(at(rig).x).toBeGreaterThan(still.x);
      expect(at(rig).z).toBeGreaterThan(still.z);
    },
  );

  it('walks on to where a press let go during the channel once it lands', () => {
    const rig = healer();
    rig.session.pressGround({ x: 10, z: 14 }, 0);
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    channelStarts(rig);
    const still = at(rig);
    const sent = rig.sent.length;

    rig.session.release({ x: 11, z: 13 });
    ticks(rig, 325, 1800);
    expect(at(rig)).toEqual(still);
    expect(reportsFrom(rig, sent)).toEqual([stopReport(rig)]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 11, z: 13 } });

    channelEnds(rig, 'done');
    ticks(rig, 1825, 5000);
    expect(near(at(rig), { x: 11, z: 13 })).toBe(true);
  });

  it('walks a Moonmender of Unhurried on through their Deep Mend, since no move breaks it', () => {
    const rig = healer();
    const talents = [
      { talentId: 'touch', rank: 2 },
      { talentId: 'deep-mend', rank: 1 },
      { talentId: 'renewal', rank: 1 },
      { talentId: 'unhurried', rank: 1 },
    ];
    const bar = barMessage(['deep-mend', 'renewal', undefined, undefined, undefined]);
    rig.controller.dispatch({ tag: 'progression', payload: { level: 12, experience: 0, role: 'healer', spec: 'healer-mender', talents, bar } });
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    expect(uses(rig)).toEqual(['deep-mend']);
    channelStarts(rig);
    const walking = at(rig);

    ticks(rig, 325, 1000);
    expect(at(rig).z).toBeGreaterThan(walking.z);
  });

  it('walks on along a tapped path once the channel breaks', () => {
    const rig = healer();
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    expect(at(rig).z).toBeGreaterThan(10);
    rig.session.useAbility('deep-mend');
    channelStarts(rig);
    const still = at(rig);
    const sent = rig.sent.length;

    ticks(rig, 325, 1800);
    expect(reportsFrom(rig, sent)).toEqual([stopReport(rig)]);
    channelEnds(rig, 'broken');
    ticks(rig, 1825, 5000);
    expect(at(rig)).not.toEqual(still);
    expect(near(at(rig), { x: 10, z: 14 })).toBe(true);
  });

  it('ends the waiting walk on a new press, whose walk moves the player at once and so breaks the channel', () => {
    const rig = healer();
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    channelStarts(rig);
    ticks(rig, 325, 500);
    const sent = rig.sent.length;

    rig.session.pressGround({ x: 8, z: 12 }, 525);
    expect(rig.session.predictor.walk).toBeUndefined();
    rig.session.release({ x: 8, z: 12 });
    ticks(rig, 525, 700);

    expect(rig.session.channelOf('self')).toBeDefined();
    expect(movesFrom(rig, sent).length).toBeGreaterThan(0);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 8, z: 12 } });
  });

  it.each<[string, (rig: Rig) => void]>([
    [
      'lifted as a tap',
      (rig) => {
        rig.now = 600;
        rig.session.release({ x: 8, z: 12 });
        ticks(rig, 600, 800);
      },
    ],
    [`held past ${HOLD_TO_STEER_MS} ms`, (rig) => ticks(rig, 550, 525 + HOLD_TO_STEER_MS + 200)],
  ])("ends the waiting walk on a finger's press on the ground only as it resolves, %s, whose walk breaks the channel", (_label, resolve) => {
    const rig = healer();
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    channelStarts(rig);
    ticks(rig, 325, 500);
    const sent = rig.sent.length;

    rig.session.holdGround({ x: 8, z: 12 }, 525);
    ticks(rig, 525, 525);
    expect(movesFrom(rig, sent)).toEqual([]);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 10, z: 14 } });
    resolve(rig);

    expect(rig.session.channelOf('self')).toBeDefined();
    expect(movesFrom(rig, sent).length).toBeGreaterThan(0);
  });

  it('ends the waiting walk on a press on a drop, walking the player to it and picking it up while the channel is under way', () => {
    const rig = healer();
    rig.controller.dispatch({
      tag: 'loot',
      payload: { lootId: 'loot-1', x: 8, z: 12, contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'uncommon' } },
    });
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    channelStarts(rig);
    ticks(rig, 325, 500);
    const sent = rig.sent.length;

    rig.session.pressLoot('loot-1');
    ticks(rig, 525, 700);
    expect(rig.session.channelOf('self')).toBeDefined();
    expect(movesFrom(rig, sent).length).toBeGreaterThan(0);
    expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 8, z: 12 } });

    ticks(rig, 725, 3000);
    expect(rig.sent.filter((message) => message.tag === 'pickUp')).toEqual([{ tag: 'pickUp', payload: { lootId: 'loot-1' } }]);
  });

  it('walks on once a use the server never answers has waited as long as any use does', () => {
    const rig = healer();
    tapGround(rig, { x: 10, z: 14 });
    ticks(rig, 0, 300);
    rig.session.useAbility('deep-mend');
    const sent = rig.sent.length;

    ticks(rig, 325, 1275);
    expect(reportsFrom(rig, sent)).toEqual([stopReport(rig)]);
    const waited = rig.sent.length;
    const still = at(rig);
    ticks(rig, 1300, 1400);
    expect(movesFrom(rig, waited).at(-1)!.z).toBeGreaterThan(still.z);
  });

  it("keeps each user's channel from its start, or from its seconds left, until it lands or breaks", () => {
    const rig = healer();
    rig.now = 1000;
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', targetId: 'self', phase: 'start', seconds: 1.5 } });
    expect(rig.session.channelOf('bren')).toEqual({ abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 });
    rig.now = 1500;
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', targetId: 'self', phase: 'channel', seconds: 1 } });
    expect(rig.session.channelOf('bren')).toEqual({ abilityId: 'deep-mend', startedAtMs: 1000, endsAtMs: 2500 });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', targetId: 'self', phase: 'done' } });
    expect(rig.session.channelOf('bren')).toBeUndefined();

    // One learned of only under way counts from then.
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', phase: 'channel', seconds: 0.5 } });
    expect(rig.session.channelOf('bren')).toEqual({ abilityId: 'deep-mend', startedAtMs: 1500, endsAtMs: 2000 });
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', phase: 'broken' } });
    expect(rig.session.channelOf('bren')).toBeUndefined();
    expect(rig.shown.filter(([name]) => name === 'showAbility')).toEqual([
      ['showAbility', 'bren', 'deep-mend', 'self', { phase: 'start', seconds: 1.5 }],
      ['showAbility', 'bren', 'deep-mend', 'self', { phase: 'channel', seconds: 1 }],
      ['showAbility', 'bren', 'deep-mend', 'self', { phase: 'done' }],
      ['showAbility', 'bren', 'deep-mend', undefined, { phase: 'channel', seconds: 0.5 }],
      ['showAbility', 'bren', 'deep-mend', undefined, { phase: 'broken' }],
    ]);
  });

  it('forgets a channel whose user leaves, and every channel with the space', () => {
    const rig = healer();
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'bren', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false } });
    expect(rig.session.channelOf('bren')).toBeUndefined();
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    rig.controller.dispatch(enterSpaceFrame());
    expect(rig.session.channelOf('self')).toBeUndefined();
  });

  it('asks for no ability while a channel of the player runs, and grays every slot out', () => {
    const rig = healer();
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
    expect(
      rig.session
        .abilitySlots()
        .filter((slot) => slot !== undefined)
        .map(({ refusal }) => refusal),
    ).toEqual(['channeling', 'channeling']);
    rig.session.useAbility('renewal');
    expect(uses(rig)).toEqual([]);
    rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
    rig.session.useAbility('renewal');
    expect(uses(rig)).toEqual(['renewal']);
  });
});

describe('effects', () => {
  const GHOST = 'monster:1';

  function holding(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 14, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11, z: 10 }));
    return rig;
  }

  it("keeps every body's in view, each ending on the session's clock or lasting while its holder does, and drops a body's as it leaves view", () => {
    const rig = holding();
    rig.now = 1000;
    rig.controller.dispatch({ tag: 'effects', payload: { entityId: 'self', effects: [{ effectId: 'braced', seconds: 4 }, { effectId: 'unknown' }] } });
    rig.controller.dispatch({ tag: 'effects', payload: { entityId: GHOST, effects: [{ effectId: 'challenged', seconds: 6 }] } });
    expect(rig.session.effectsOf('self')).toEqual([{ effectId: 'braced', endsAtMs: 5000 }]);
    // A boss's fight states are drawn on its body for every viewer, so a body nobody targets keeps its own.
    expect(rig.session.effectsOf(GHOST)).toEqual([{ effectId: 'challenged', endsAtMs: 7000 }]);
    // The scene draws each, with the seconds the frame gave.
    expect(rig.shown).toEqual([
      ['showEffects', 'self', [{ effectId: 'braced', seconds: 4 }]],
      ['showEffects', GHOST, [{ effectId: 'challenged', seconds: 6 }]],
    ]);

    rig.session.select(GHOST);
    rig.session.select('bren');
    expect(rig.session.effectsOf(GHOST)).toEqual([{ effectId: 'challenged', endsAtMs: 7000 }]);
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: GHOST, leftGame: false } });
    expect(rig.session.effectsOf(GHOST)).toEqual([]);

    rig.controller.dispatch(enterSpaceFrame());
    expect(rig.session.effectsOf('self')).toEqual([]);
  });
});

describe("a boss fight's moments", () => {
  /** The Sunmane at (10, 10), charging east down 6 m from 2.5 s on. */
  function charging(seconds = 2.5) {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Sunmane', x: 10, z: 10 }));
    const cast = { id: 'telegraph-1', casterId: 'monster:1', kind: 'charge', x: 10, z: 10, heading: 90, reach: 6, totalSeconds: 2.5 } as const;
    rig.controller.dispatch({ tag: 'telegraph', payload: { ...cast, seconds } });
    const xAt = (ms: number): number => {
      rig.now = ms;
      rig.session.predictor.drawRemoteEntities(ms);
      return rig.controller.entities.get('monster:1')!.position.x;
    };
    const report = (x: number): void => rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'monster:1', x, z: 10, facing: 90, gait: 'run' }] } });
    return { xAt, report };
  }

  it('draws a boss running down its charge on the line’s own timing, whatever the reports of it say, and after its end where they say', () => {
    const { xAt, report } = charging();
    expect(xAt(2499)).toBe(10);
    expect(xAt(2700)).toBeCloseTo(11.4);
    report(10.35);
    expect(xAt(2900)).toBeCloseTo(12.8);
    // His middle ends a meter short of the line's end.
    expect(xAt(2500 + 5000 / 7 + 50)).toBeCloseTo(15);
    expect(xAt(4000)).toBeCloseTo(15);
    report(14.8);
    expect(xAt(4050)).toBeCloseTo(14.9);
    expect(xAt(4200)).toBeCloseTo(14.8);
  });

  it("shows a boss's blow flung at a dreamer, and the blow it lands by", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ver', x: 14, z: 10 }));
    rig.controller.dispatch({ tag: 'blowFlung', payload: { attackerId: 'monster:1', targetId: 'self', seconds: 0.9 } });
    expect(rig.shown).toEqual([['showBlowFlung', 'monster:1', 'self', 0.9]]);
  });

  it("shows a bud's outcome, which ends its area among the telegraphs under way, and a boss's moment", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ver', x: 14, z: 10 }));
    const bud = { id: 'telegraph-1', casterId: 'monster:1', kind: 'bud', x: 18, z: 10, heading: 90, seconds: 11, totalSeconds: 11 } as const;
    rig.controller.dispatch({ tag: 'telegraph', payload: bud });
    expect(rig.session.telegraphsUnderWay().map(({ id }) => id)).toEqual(['telegraph-1']);
    rig.controller.dispatch({ tag: 'budOutcome', payload: { id: 'telegraph-1', outcome: 'burst' } });
    rig.controller.dispatch({ tag: 'bossMoment', payload: { bossId: 'monster:1', moment: 'fullBloom' } });
    expect(rig.session.telegraphsUnderWay()).toEqual([]);
    expect(rig.shown).toEqual([
      ['showBudOutcome', 'telegraph-1', 'burst'],
      ['showBossMoment', 'monster:1', 'fullBloom'],
    ]);
  });
});

describe('a firework lit in view', () => {
  it('is shown where it was lit', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch({ tag: 'firework', payload: { x: 12, z: 9, seed: -7 } });
    expect(rig.shown).toEqual([['showFirework', { x: 12, z: 9, seed: -7 }]]);
  });
});

describe("what the HUD reads of a fight: Health Low, threat, and a boss's cast", () => {
  it('says Health Low once as the Health falls through a fifth, again only after it rose past it, and never on a join or a fall', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    const health = (healthCurrent: number) =>
      rig.controller.dispatch({ tag: 'energy', payload: { ...FULL, healthCurrent: Math.round(FULL.healthMax * healthCurrent) } });
    health(0.1);
    health(0.5);
    health(0.21);
    health(0.2);
    health(0.15);
    health(0.3);
    health(0.1);
    health(0.5);
    health(0);
    expect(rig.shown.filter(([name]) => name === 'showHealthLow')).toHaveLength(2);
  });

  it('keeps the threat of the nightmare targeted, and none for another, one driven off, or after a new space', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 9.3 }));
    rig.controller.dispatch(entityFrame({ id: 'peer', kind: 'player', x: 11, z: 10 }));
    rig.session.select('monster:1');
    const threat = { monsterId: 'monster:1', status: 1, share: 92, targetId: 'peer' };
    rig.controller.dispatch({ tag: 'threat', payload: threat });
    expect(rig.session.targetThreat).toEqual(threat);
    rig.session.select('peer');
    expect(rig.session.targetThreat).toBeUndefined();
    rig.session.select('monster:1');
    expect(rig.session.targetThreat).toEqual(threat);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'monster:1', condition: 'fallen' } });
    expect(rig.session.targetThreat).toBeUndefined();
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'monster:1', condition: 'hale' } });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 9.3 }));
    rig.session.select('monster:1');
    expect(rig.session.targetThreat).toBeUndefined();
  });

  it("casts a boss's move under way, the one that strikes first, until it strikes", () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ver', x: 14, z: 10 }));
    rig.now = 1000;
    rig.controller.dispatch({
      tag: 'telegraph',
      payload: { id: 'bud-1', casterId: 'monster:1', kind: 'bud', x: 18, z: 10, heading: 90, seconds: 11, totalSeconds: 11 },
    });
    rig.controller.dispatch({
      tag: 'telegraph',
      payload: { id: 'choke-1', casterId: 'monster:1', kind: 'choke', x: 14, z: 10, heading: 90, seconds: 3, totalSeconds: 4 },
    });
    expect(rig.session.castOf('monster:1')).toMatchObject({ id: 'choke-1', endsAtMs: 4000, totalSeconds: 4 });
    expect(rig.session.castOf('self')).toBeUndefined();
    rig.now = 4000;
    expect(rig.session.castOf('monster:1')).toMatchObject({ id: 'bud-1' });
    rig.now = 12_000;
    expect(rig.session.castOf('monster:1')).toBeUndefined();
  });
});

describe('the chat input', () => {
  it.each([
    ['/wave', 'wave'],
    ['/winken', 'wave'],
    ['/cheer', 'cheer'],
    ['/jubeln', 'cheer'],
    ['/bow', 'bow'],
    ['/verbeugen', 'bow'],
    ['/salute', 'salute'],
    ['/salutieren', 'salute'],
    ['/point', 'point'],
    ['/zeigen', 'point'],
    ['/laugh', 'laugh'],
    ['/lachen', 'laugh'],
    ['/cry', 'cry'],
    ['/weinen', 'cry'],
    ['/dance', 'dance'],
    ['/tanzen', 'dance'],
    ['/kneel', 'kneel'],
    ['/knien', 'kneel'],
    ['/sit', 'sit'],
    ['/sitzen', 'sit'],
    ['/lie', 'lie'],
    ['/sleep', 'lie'],
    ['/liegen', 'lie'],
    ['/schlafen', 'lie'],
    ['/pushups', 'pushups'],
    ['/Liegestütze', 'pushups'],
    ['/situps', 'situps'],
    ['/wave at Mira', 'wave'],
  ] as const)('reads %j as the emote %s, whatever follows it', (input, emote) => {
    expect(parseChatInput(input)).toEqual({ emote });
  });

  it.each(['/stand', '/aufstehen now'])('reads %j as standing up', (input) => {
    expect(parseChatInput(input)).toEqual({ stand: true });
  });

  it.each(['/emotes', '/gesten'])('reads %j as the list of emotes', (input) => {
    expect(parseChatInput(input)).toEqual({ listEmotes: true });
  });

  it.each([
    ['/swap', 'swap'],
    ['/tauschen', 'swap'],
    ['/push', 'push'],
    ['/Schubsen', 'push'],
    ['/drag', 'drag'],
    ['/schleppen her', 'drag'],
  ] as const)('reads %j as the move %s on the target, whatever follows it', (input, move) => {
    expect(parseChatInput(input)).toEqual({ move });
  });
});

describe('emotes, sheathing, and seats', () => {
  /** The tags of what the player asked the server, every report of where they stand left out. */
  const tags = (rig: Rig): string[] => rig.sent.flatMap(({ tag }) => (tag === 'move' ? [] : [tag]));
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  const facing = (rig: Rig): number => rig.controller.entities.get('self')!.facing;
  /** The placement revision of each rig's last seat move of the player, counted as the server counts it. */
  const placements = new WeakMap<Rig, number>();
  /** Where each rig's player sat down from, as the server keeps it: the point of the entry they came to their seat from, which a slide keeps. */
  const satFrom = new WeakMap<Rig, Point>();
  /**
   * A posture frame, a frame leaving a seat naming the index of the entry the server stood the dreamer
   * up onto. The player's own frame that changes their seat carries what the server's does: the next
   * placement revision and, seated, the entry they count as having come from, the one of their place
   * nearest where they sat down from. Sitting down, they sat down from the entry `entry` names, or else
   * the one nearest where they stand. Sliding along a bench, they keep where they sat down from.
   */
  const pose = (rig: Rig, entityId: string, posture: Posture, exit?: number, entry?: number): void => {
    const self = rig.controller.entities.get('self');
    const seatMove: { placementRevision?: number; entry?: number } = {};
    if (entityId === 'self' && self !== undefined && !sameSeat(self.posture?.seat, posture.seat)) {
      seatMove.placementRevision = (placements.get(rig) ?? 0) + 1;
      placements.set(rig, seatMove.placementRevision);
      const seat = seatOf(rig.controller.world?.seats ?? [], posture.seat);
      if (seat === undefined) satFrom.delete(rig);
      else {
        const slides = self.posture?.seat !== undefined && samePlacement(self.posture.seat, seat.ref);
        const from = (slides ? satFrom.get(rig) : undefined) ?? (entry === undefined ? entryNearest(seat, self.position) : seat.entries[entry]!).point;
        satFrom.set(rig, from);
        seatMove.entry = seat.entries.indexOf(entryNearest(seat, from));
      }
    }
    rig.controller.dispatch({ tag: 'posture', payload: { entityId, posture, ...(exit === undefined ? {} : { exit }), ...seatMove } });
  };
  const ticks = (rig: Rig, fromMs: number, toMs: number): void => {
    for (let time = fromMs; time <= toMs; time += 50) rig.session.runTick(time);
  };

  /**
   * A player at (10, 10) with full pools in a meadow with a chair at (12, 10) and a bench at (10.1, 14),
   * both looking south, a bench at (0.4, 3) whose west place the meadow's edge closes on every side
   * but its far end, and Bren standing at (4, 10). The chair's first two entries lie east and west of
   * it, the west one nearer the player.
   */
  function meadowOfSeats(): { rig: Rig; chair: PlacedSeat; bench: PlacedSeat[]; edgeBench: PlacedSeat[]; cues: CueId[] } {
    const rig = makeRig({ registry: bundledModelRegistry() });
    const cues: CueId[] = [];
    rig.session.onInterfaceSound = (cue) => cues.push(cue);
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(
      sectorFrame(
        outdoorSector(
          'Meadow',
          { x: 0, z: 0 },
          {
            placements: [
              { id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 },
              { id: 'bench-1', modelId: 'bench', x: 10.1, z: 14, yaw: 0, elevation: 0 },
              { id: 'bench-2', modelId: 'bench', x: 0.35, z: 3, yaw: 0, elevation: 0 },
            ],
          },
        ),
      ),
    );
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 4, z: 10 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    const seats = rig.controller.world!.seats;
    const placed = (placementId: string): PlacedSeat[] => seats.filter(({ ref }) => ref.placementId === placementId);
    return { rig, chair: placed('chair-1')[0]!, bench: placed('bench-1'), edgeBench: placed('bench-2'), cues };
  }

  /** The player with full pools in the committed Inn, on its floor before the bar, and the first place of its seat `placementId`. */
  function innSeat(placementId: string): { rig: Rig; seat: PlacedSeat } {
    const rig = makeRig({ registry: bundledModelRegistry() });
    const inn = loadSectorFixtures().find(({ name }) => name === 'EdariaInn')!;
    rig.controller.dispatch(enterSpaceFrame('EdariaInn'));
    rig.controller.dispatch(sectorFrame(inn));
    rig.controller.dispatch(entityFrame({ x: 6.4, z: 3.4 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return { rig, seat: rig.controller.world!.seats.find(({ ref }) => ref.placementId === placementId)! };
  }

  /** The player with full pools in a meadow with two stools a meter apart, whose entries between them meet. */
  function twoStools(): { rig: Rig; seat: PlacedSeat; next: PlacedSeat } {
    const rig = makeRig({ registry: bundledModelRegistry() });
    const stool = (id: string, x: number) => ({ id, modelId: 'stool', x, z: 10, yaw: 0, elevation: 0 });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements: [stool('stool-1', 12), stool('stool-2', 13)] })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    const [seat, next] = rig.controller.world!.seats;
    return { rig, seat: seat!, next: next! };
  }

  /** The player seated on `seat` from its entry at `from`, its first unless said, as the server sat them. */
  function seatedOn(rig: Rig, seat: PlacedSeat, from = seat.entries[0]!.point): void {
    rig.controller.dispatch(entityFrame({ x: from.x, z: from.z, facing: 0 }));
    pose(rig, 'self', { pose: 'seated', seat: seat.ref });
  }

  const seatTaken = (rig: Rig): unknown[][] => rig.shown.filter(([name, refusal]) => name === 'showRefusal' && (refusal as Refusal).kind === 'seatTaken');

  describe('an emote', () => {
    it("writes the player's own line only from the server's `emoted`, with no bubble", () => {
      const { rig } = meadowOfSeats();
      rig.session.select('bren');

      rig.session.emote('wave');
      expect(rig.sent.at(-1)).toEqual({ tag: 'emote', payload: { emoteId: 'wave' } });
      expect(rig.controller.chatHistory).toEqual([]);

      rig.controller.dispatch({
        tag: 'emoted',
        payload: { entityId: 'self', emoteId: 'wave', line: { name: 'Tester', target: { id: 'bren', kind: 'player', name: 'Bren' } } },
      });
      expect(rig.controller.chatHistory).toEqual([{ kind: 'emotedByOwn', emoteId: 'wave', target: { name: 'Bren' } }]);
      expect(rig.bubbles).toEqual([]);
    });

    it("lets go of a finger's press still resting on the ground as the player chooses a pose, so it never stands them up out of it", () => {
      const { rig } = meadowOfSeats();
      const from = { ...at(rig) };
      rig.session.holdGround({ x: from.x + 2, z: from.z }, 0);
      rig.session.emote('sit');
      expect(rig.sent.at(-1)).toEqual({ tag: 'emote', payload: { emoteId: 'sit' } });
      pose(rig, 'self', { pose: 'sitting' });
      ticks(rig, 0, 1000);

      expect(tags(rig)).not.toContain('stand');
      expect(rig.session.predictor.walk).toBeUndefined();
      expect(at(rig)).toEqual(from);
    });

    it("writes another's line when it carries one: aimed at the player, at a nightmare by its kind and a trait this build knows, and at no one", () => {
      const { rig } = meadowOfSeats();
      const target = (id: string, kind: 'player' | 'monster', name: string, trait?: string) => ({ id, kind, name, ...(trait === undefined ? {} : { trait }) });

      rig.controller.dispatch({
        tag: 'emoted',
        payload: { entityId: 'bren', emoteId: 'cheer', line: { name: 'Bren', target: target('self', 'player', 'Tester') } },
      });
      rig.controller.dispatch({
        tag: 'emoted',
        payload: { entityId: 'bren', emoteId: 'sit', line: { name: 'Bren', target: target('m', 'monster', 'Ghost', 'stony') } },
      });
      rig.controller.dispatch({
        tag: 'emoted',
        payload: { entityId: 'bren', emoteId: 'lie', line: { name: 'Bren', target: target('m', 'monster', 'Ghost', 'glassy') } },
      });
      rig.controller.dispatch({ tag: 'emoted', payload: { entityId: 'bren', emoteId: 'wave', line: { name: 'Bren' } } });
      rig.controller.dispatch({ tag: 'emoted', payload: { entityId: 'bren', emoteId: 'wave' } });

      expect(rig.controller.chatHistory).toEqual([
        { kind: 'emotedByPeer', name: 'Bren', emoteId: 'cheer', target: { name: 'Tester' }, targetIsYou: true },
        { kind: 'emotedByPeer', name: 'Bren', emoteId: 'sit', target: { nightmare: 'Ghost', trait: 'stony' }, targetIsYou: false },
        { kind: 'emotedByPeer', name: 'Bren', emoteId: 'lie', target: { nightmare: 'Ghost' }, targetIsYou: false },
        { kind: 'emotedByPeer', name: 'Bren', emoteId: 'wave', targetIsYou: false },
      ]);
      expect(rig.shown.filter(([name]) => name === 'showEmote')).toHaveLength(5);
      expect(rig.bubbles).toEqual([]);
    });

    it('sends nothing past the speaking pace and says so, typed or not, and the field keeps a typed one', () => {
      const { rig } = meadowOfSeats();

      for (let line = 0; line < SPEECH_PACE.burst; line++) rig.session.emote('wave');
      expect(rig.session.submitChat('/winken')).toBe(false);
      rig.session.emote('cheer');

      expect(rig.sent.filter(({ tag }) => tag === 'emote')).toHaveLength(SPEECH_PACE.burst);
      expect(rig.controller.chatHistory).toEqual([{ kind: 'speakingTooFast' }, { kind: 'speakingTooFast' }]);
    });

    it('lists the emotes in chat, naming E on a mouse and the menu on a finger, and names `/emotes` for a command it does not know', () => {
      for (const coarsePointer of [false, true]) {
        const rig = makeRig({ coarsePointer });
        attach(rig, [clientEntity()]);

        rig.session.submitChat('/gesten');
        rig.session.submitChat('/tanz');

        expect(rig.controller.chatHistory).toEqual([
          { kind: 'emoteList', finger: coarsePointer },
          { kind: 'unknownCommand', command: '/tanz', finger: coarsePointer },
        ]);
        expect(rig.sent).toEqual([]);
      }
    });

    it('stops and settles a walk before a pose, sending the held-back report first, and leaves it going for a wave', () => {
      const { rig } = meadowOfSeats();
      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 300);
      rig.session.runTick(325);

      rig.session.emote('wave');
      expect(rig.sent.slice(-2)).toEqual([
        { tag: 'move', payload: expect.objectContaining(at(rig)) },
        { tag: 'emote', payload: { emoteId: 'wave' } },
      ]);
      expect(rig.session.predictor.walk?.kind).toBe('path');

      rig.session.runTick(350);
      rig.session.runTick(375);
      rig.session.emote('sit');
      expect(rig.sent.slice(-2)).toEqual([
        { tag: 'move', payload: expect.objectContaining(at(rig)) },
        { tag: 'emote', payload: { emoteId: 'sit' } },
      ]);
      expect(rig.session.predictor.walk).toBeUndefined();
    });

    // A steer has run the player, so the tick they stop on reports the standing gait after the emote.
    it.each([
      ['steers', 300, true],
      ['is not yet steering', 100, false],
    ])('lets go of a held press that %s before X sits the player down, so letting go walks nowhere', (_, heldMs, ran) => {
      const { rig } = meadowOfSeats();
      rig.session.pressGround({ x: 10, z: 4 }, 0);
      ticks(rig, 0, heldMs);

      rig.session.sitOrStand();
      expect(rig.session.groundPressHeld).toBe(false);
      rig.session.release({ x: 10, z: 4 });
      ticks(rig, heldMs + 50, 1000);

      const sitting = { tag: 'emote', payload: { emoteId: 'sit' } };
      expect(rig.sent.slice(ran ? -2 : -1)).toEqual(ran ? [sitting, stopReport(rig)] : [sitting]);
      expect(rig.session.predictor.walk).toBeUndefined();
    });

    it('sends nothing for X or a seat far off during a leap, which carries on to its end', () => {
      const { rig, chair } = meadowOfSeats();
      rig.session.predictor.leapAt({ x: 10, z: 4, radius: 0.3 }, 3, 6);

      rig.session.sitOrStand();
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 2000);

      expect(tags(rig).filter((tag) => tag === 'emote' || tag === 'takeSeat')).toEqual([]);
      expect(at(rig).z).toBeLessThan(8);
    });
  });

  describe('a pose whose body stretches along the floor', () => {
    /** The moves and the emotes the player sent, each move by its facing. */
    const asked = (rig: Rig): unknown[] => rig.sent.map((message) => (message.tag === 'move' ? { facing: message.payload.facing } : message));
    const noRoom = (rig: Rig): unknown[][] => rig.shown.filter(([name, refusal]) => name === 'showRefusal' && (refusal as Refusal).kind === 'noRoom');

    /** The player 0.3 m off the meadow's east edge, facing west, so a body lying down would have its head through the edge. */
    function backToTheWall(): { rig: Rig; cues: CueId[] } {
      const { rig, cues } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ x: 19.7, z: 10, facing: 270 }));
      rig.sent.length = 0;
      return { rig, cues };
    }

    it('turns the player before lying down where their head would lie through what stands behind them, reporting the turn first', () => {
      const { rig } = backToTheWall();

      rig.session.emote('lie');

      const turned = facing(rig);
      expect(turned).not.toBe(270);
      expect(asked(rig)).toEqual([{ facing: turned }, { tag: 'emote', payload: { emoteId: 'lie' } }]);
    });

    it('lies down the way the player faces where the body fits', () => {
      const { rig } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ facing: 270 }));
      rig.sent.length = 0;

      rig.session.emote('lie');

      expect(asked(rig)).toEqual([{ facing: 270 }, { tag: 'emote', payload: { emoteId: 'lie' } }]);
    });

    it('stands a posed player up before the turn, which a posed body would keep the server from taking', () => {
      const { rig } = backToTheWall();
      pose(rig, 'self', { pose: 'sitting', facing: 0 });

      rig.session.emote('lie');

      expect(asked(rig)).toEqual([{ tag: 'stand', payload: {} }, { facing: facing(rig) }, { tag: 'emote', payload: { emoteId: 'lie' } }]);
    });

    it('holds the turn through the cursor and the target until the posture comes, or until it would have come', () => {
      const { rig } = backToTheWall();
      rig.session.select('bren');
      rig.session.emote('lie');
      const turned = facing(rig);

      ticks(rig, 0, 300);
      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: 10, z: 10 });
      ticks(rig, 350, 600);
      expect(facing(rig)).toBeCloseTo(turned, 6);

      // A pose the server refused sends no posture, so the hold gives way on its own.
      rig.now = 1500;
      rig.session.runTick(650);
      expect(facing(rig)).toBeCloseTo(270, 6);
    });

    it('holds the turn through a posture that changes the stance alone', () => {
      const { rig } = backToTheWall();
      rig.session.emote('lie');
      const turned = facing(rig);

      pose(rig, 'self', { attacking: true });
      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: 10, z: 10 });
      ticks(rig, 0, 300);

      expect(turned).not.toBe(270);
      expect(facing(rig)).toBeCloseTo(turned, 6);
    });

    it('turns the player the same way when the emote wheel holds their facing, letting go after the emote as the wheel does', () => {
      const { rig } = backToTheWall();

      rig.session.holdFacing(true);
      rig.session.emote('lie');
      rig.session.holdFacing(false);
      const turned = facing(rig);
      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: 10, z: 10 });
      ticks(rig, 0, 300);

      expect(turned).not.toBe(270);
      expect(asked(rig)).toEqual([{ facing: turned }, { tag: 'emote', payload: { emoteId: 'lie' } }]);
      expect(facing(rig)).toBeCloseTo(turned, 6);
    });

    it('sends nothing where the body fits no way, spends no pace, and says so over the player with the error cue, a floor sit fitting still', () => {
      const rig = makeRig();
      const cues: CueId[] = [];
      rig.session.onInterfaceSound = (cue) => cues.push(cue);
      rig.controller.dispatch(enterSpaceFrame());
      // A pocket 0.62 m square between four blockers, which holds the player standing but no body stretched out.
      const blockers = [
        { id: 'west', x: 8, z: 8, width: 1.69, depth: 4, yaw: 0 },
        { id: 'east', x: 10.31, z: 8, width: 1.69, depth: 4, yaw: 0 },
        { id: 'north', x: 9.69, z: 8, width: 0.62, depth: 1.69, yaw: 0 },
        { id: 'south', x: 9.69, z: 10.31, width: 0.62, depth: 1.69, yaw: 0 },
      ];
      rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { blockers })));
      rig.controller.dispatch(entityFrame());
      rig.controller.dispatch({ tag: 'energy', payload: FULL });

      for (let line = 0; line < SPEECH_PACE.burst; line++) rig.session.emote('lie');
      expect(rig.session.submitChat('/pushups')).toBe(true);
      rig.session.emote('situps');
      expect(rig.sent).toEqual([]);
      expect(noRoom(rig)).toEqual(Array.from({ length: SPEECH_PACE.burst + 2 }, () => ['showRefusal', { kind: 'noRoom', entityId: 'self' }]));
      expect(cues).toEqual(Array.from({ length: SPEECH_PACE.burst + 2 }, () => 'ui-error'));
      expect(rig.controller.chatHistory).toEqual([]);

      rig.session.emote('sit');
      expect(rig.sent.at(-1)).toEqual({ tag: 'emote', payload: { emoteId: 'sit' } });
    });

    it("lies down from a seat where the floor at the seat's exit has room, as the server stands the player onto it first", () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair);
      rig.sent.length = 0;

      rig.session.emote('lie');

      expect(noRoom(rig)).toEqual([]);
      expect(tags(rig)).toEqual(['emote']);
    });

    it("refuses a pose from a seat whose exit has no room for the body, wherever the seat's other entries lie", () => {
      const rig = makeRig({ registry: bundledModelRegistry() });
      rig.controller.dispatch(enterSpaceFrame());
      // A chair at (12, 10) looking south, its east entry at (12.51, 10.035) walled in 0.32 m off on its other three sides.
      const blockers = [
        { id: 'north', x: 12.17, z: 9.615, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'south', x: 12.17, z: 10.355, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'east', x: 12.83, z: 9.615, width: 0.1, depth: 0.84, yaw: 0 },
      ];
      const placements = [{ id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 }];
      rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements, blockers })));
      rig.controller.dispatch(entityFrame());
      rig.controller.dispatch({ tag: 'energy', payload: FULL });
      const [chair] = rig.controller.world!.seats;
      expect(chair!.entries[0]!.point.x).toBeCloseTo(12.51, 6);
      expect(chair!.entries.some(({ point }) => point.x < 12)).toBe(true);
      seatedOn(rig, chair!);
      rig.sent.length = 0;

      rig.session.emote('lie');

      expect(noRoom(rig)).toEqual([['showRefusal', { kind: 'noRoom', entityId: 'self' }]]);
      expect(rig.sent).toEqual([]);
    });

    it('judges the room at the exit of the entry the seated frame names, not of the entry nearest where the player stood as it came', () => {
      const rig = makeRig({ registry: bundledModelRegistry() });
      rig.controller.dispatch(enterSpaceFrame());
      // A chair at (12, 10) looking south, its east entry at (12.51, 10.035) walled in 0.32 m off on its other three sides, and its west entry open.
      const blockers = [
        { id: 'north', x: 12.17, z: 9.615, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'south', x: 12.17, z: 10.355, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'east', x: 12.83, z: 9.615, width: 0.1, depth: 0.84, yaw: 0 },
      ];
      const placements = [{ id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 }];
      rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements, blockers })));
      rig.controller.dispatch({ tag: 'energy', payload: FULL });
      const [chair] = rig.controller.world!.seats;
      const [east, west] = chair!.entries;
      expect(east!.point.x).toBeCloseTo(12.51, 6);
      expect(west!.point.x).toBeLessThan(12);
      // The server sat the player down from the east entry, and they had walked onto the west one as its frame came.
      rig.controller.dispatch(entityFrame({ x: west!.point.x, z: west!.point.z, facing: 0 }));
      expect(entryNearest(chair!, at(rig))).toBe(west);
      pose(rig, 'self', { pose: 'seated', seat: chair!.ref }, undefined, 0);
      rig.sent.length = 0;

      rig.session.emote('lie');

      expect(noRoom(rig)).toEqual([['showRefusal', { kind: 'noRoom', entityId: 'self' }]]);
      expect(rig.sent).toEqual([]);
    });

    it('judges the room at the exit of the turn last sent, before its posture comes and after', () => {
      const rig = makeRig({ registry: bundledModelRegistry() });
      rig.controller.dispatch(enterSpaceFrame());
      // A stool at (12, 10) looking south, its east entry (12.51, 10) walled in 0.32 m off on its other three sides.
      const blockers = [
        { id: 'north', x: 12.17, z: 9.58, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'south', x: 12.17, z: 10.32, width: 0.76, depth: 0.1, yaw: 0 },
        { id: 'east', x: 12.83, z: 9.58, width: 0.1, depth: 0.84, yaw: 0 },
      ];
      const placements = [{ id: 'stool-1', modelId: 'stool', x: 12, z: 10, yaw: 0, elevation: 0 }];
      rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements, blockers })));
      rig.controller.dispatch(entityFrame());
      rig.controller.dispatch({ tag: 'energy', payload: FULL });
      const [stool] = rig.controller.world!.seats;
      const west = stool!.entries.find(({ point }) => point.x < 12 && point.z === 10)!.point;
      seatedOn(rig, stool!, west);
      // Turned a quarter to their left, the sitter faces the walled east entry, which the server stands them onto.
      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: 15, z: 10 });
      ticks(rig, 0, 100);
      expect(rig.sent.filter(({ tag }) => tag === 'turn')).toEqual([{ tag: 'turn', payload: { quarters: 1 } }]);
      rig.sent.length = 0;

      rig.session.emote('lie');
      expect(noRoom(rig)).toHaveLength(1);
      expect(rig.sent).toEqual([]);

      pose(rig, 'self', { pose: 'seated', seat: stool!.ref, turn: 1 });
      rig.session.emote('lie');
      expect(noRoom(rig)).toHaveLength(2);
      expect(rig.sent).toEqual([]);
    });
  });

  describe('a fallen player', () => {
    it('emotes nothing, sheathes nothing, and sits nowhere', () => {
      const { rig, chair } = meadowOfSeats();
      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
      rig.sent.length = 0;

      rig.session.emote('wave');
      rig.session.sitOrStand();
      rig.session.toggleSheathe();
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 3000);

      expect(rig.sent).toEqual([]);
    });
  });

  describe('sheathing', () => {
    it('sends a `sheathe` for each ask, whatever the answers, and leaves the walk going', () => {
      const { rig } = meadowOfSeats();
      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 200);

      rig.session.toggleSheathe();
      rig.session.toggleSheathe();

      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([
        { tag: 'sheathe', payload: {} },
        { tag: 'sheathe', payload: {} },
      ]);
      expect(rig.session.predictor.walk?.kind).toBe('path');
    });

    it('sends nothing while the scene draws the player gesturing, and sends again once it is done', () => {
      const { rig } = meadowOfSeats();
      rig.drawnGesturing = true;
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([]);

      rig.drawnGesturing = false;
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([{ tag: 'sheathe', payload: {} }]);
    });

    it('puts nothing away while slot 1 attacks, though it draws, and puts away again once slot 1 is off', () => {
      const { rig } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', x: 14, z: 10 }));
      rig.session.selectEntity('monster:1');
      rig.session.toggleEngage();
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([]);

      pose(rig, 'self', { sheathed: true });
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([{ tag: 'sheathe', payload: {} }]);

      pose(rig, 'self', {});
      rig.session.toggleEngage();
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([
        { tag: 'sheathe', payload: {} },
        { tag: 'sheathe', payload: {} },
      ]);
    });

    it('puts away while slot 1 mends a dreamer', () => {
      const { rig } = meadowOfSeats();
      rig.controller.dispatch(HEALER_KIT);
      rig.controller.dispatch(MOONSTONE_IN_HAND);
      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'bren', condition: 'wounded' } });
      rig.session.selectEntity('bren');
      rig.session.toggleEngage();
      expect([rig.session.engaged, rig.session.engageAction()]).toEqual([true, 'mend']);
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toEqual([{ tag: 'sheathe', payload: {} }]);
    });
  });

  describe('a posed body', () => {
    it('sends `stand` in place of the first step of a walk, and the walk waits through the stand-up the scene draws', () => {
      const { rig } = meadowOfSeats();
      pose(rig, 'self', { pose: 'sitting', facing: 0 });
      rig.drawnPosed = true;
      rig.sent.length = 0;

      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 500);
      expect(tags(rig)).toEqual(['stand']);
      expect(at(rig)).toEqual({ x: 10, z: 10 });

      pose(rig, 'self', {});
      ticks(rig, 550, 1000);
      expect(at(rig)).toEqual({ x: 10, z: 10 });

      rig.drawnPosed = false;
      ticks(rig, 1050, 1500);
      expect(at(rig).z).toBeLessThan(10);
      expect(tags(rig).filter((tag) => tag === 'stand')).toHaveLength(1);
    });

    it('sends `stand` again when no posture frame answers it in 1.5 s', () => {
      const { rig } = meadowOfSeats();
      pose(rig, 'self', { pose: 'lying' });
      rig.sent.length = 0;
      tapGround(rig, { x: 10, z: 4 });

      ticks(rig, 0, 200);
      rig.now = 1400;
      ticks(rig, 250, 400);
      expect(tags(rig)).toEqual(['stand']);
      rig.now = 1500;
      ticks(rig, 450, 500);
      expect(tags(rig)).toEqual(['stand', 'stand']);
    });

    it('sends `stand` once though a posture answering an earlier turn comes before its answer', () => {
      const { rig, bench } = meadowOfSeats();
      const [west] = bench;
      seatedOn(rig, west!);
      rig.sent.length = 0;
      tapGround(rig, { x: 6, z: 16 });
      ticks(rig, 0, 200);
      expect(tags(rig)).toEqual(['stand']);

      pose(rig, 'self', { pose: 'seated', seat: west!.ref, turn: 3 });
      ticks(rig, 250, 600);
      expect(tags(rig).filter((tag) => tag === 'stand')).toEqual(['stand']);
    });

    it('holds a walk pressed during the stand-up after X until the scene has drawn it', () => {
      const { rig } = meadowOfSeats();
      pose(rig, 'self', { pose: 'sitting', facing: 0 });
      rig.drawnPosed = true;

      rig.session.sitOrStand();
      expect(rig.sent.at(-1)).toEqual({ tag: 'stand', payload: {} });
      pose(rig, 'self', {});
      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 500);
      expect(at(rig)).toEqual({ x: 10, z: 10 });

      rig.drawnPosed = false;
      ticks(rig, 550, 1000);
      expect(at(rig).z).toBeLessThan(10);
      expect(tags(rig).filter((tag) => tag === 'stand')).toHaveLength(1);
    });

    it('holds a walk pressed right after the server ended the pose, as a wail does, and sends no `stand` of its own', () => {
      const { rig } = meadowOfSeats();
      pose(rig, 'self', { pose: 'lying' });
      rig.drawnPosed = true;
      pose(rig, 'self', {});
      rig.sent.length = 0;

      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 500);
      expect(at(rig)).toEqual({ x: 10, z: 10 });

      rig.drawnPosed = false;
      ticks(rig, 550, 1000);
      expect(at(rig).z).toBeLessThan(10);
      expect(tags(rig)).not.toContain('stand');
    });

    it("sends `stand` before slot 1's walk up to a nightmare takes a step", () => {
      const { rig } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 16, z: 10 }));
      pose(rig, 'self', { pose: 'pushups' });
      rig.drawnPosed = true;
      rig.sent.length = 0;

      rig.session.pressEntity('monster:1');
      ticks(rig, 0, 300);

      expect(tags(rig)).toEqual(['target', 'engage', 'stand']);
      expect(at(rig)).toEqual({ x: 10, z: 10 });
    });

    it('sends no `stand` and holds nothing for X standing up or `/stand` while upright', () => {
      const { rig } = meadowOfSeats();
      rig.session.standUp();
      rig.session.submitChat('/aufstehen');
      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 0, 500);

      expect(tags(rig)).not.toContain('stand');
      expect(at(rig).z).toBeLessThan(10);
    });

    it("turns the player to the seat's way on their own seated frame, then looks at their target while the facing is held, and at the cursor once it is freed", () => {
      const { rig, chair } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ x: chair.entries[0]!.point.x, z: chair.entries[0]!.point.z, facing: 270 }));
      rig.drawnPosed = true;

      pose(rig, 'self', { pose: 'seated', seat: chair.ref });
      expect(facing(rig)).toBe(chair.facing);

      rig.session.select('bren');
      rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: 'bren', x: 4, z: 16, facing: 0, gait: 'jog' }] } });
      ticks(rig, 0, 600);
      expect(facing(rig)).toBeCloseTo(headingFromVector(4 - chair.point.x, 16 - chair.point.z), 6);

      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: chair.point.x - 5, z: chair.point.z - 5 });
      ticks(rig, 650, 1000);
      expect(facing(rig)).toBeCloseTo(225, 6);
      expect(rig.sent.findLast(({ tag }) => tag === 'move')).toEqual({
        tag: 'move',
        payload: { ...chair.point, facing: facing(rig), gait: 'jog', placementRevision: 1 },
      });
      expect(at(rig)).toEqual(chair.point);
    });

    /** Points the freed cursor `meters` from the player's own place along the heading `toward`. */
    const lookToward = (rig: Rig, toward: number, meters = 3): void => {
      const radians = (toward * Math.PI) / 180;
      rig.session.faceCursorAt({ x: at(rig).x + Math.sin(radians) * meters, z: at(rig).z + Math.cos(radians) * meters });
    };
    const turnsSent = (rig: Rig): unknown[] => rig.sent.flatMap((message) => (message.tag === 'turn' ? [message.payload.quarters] : []));

    it("turns a sitter's body a quarter toward their look only once it passes the neck's reach by the margin, and back only past it the other way", () => {
      const { rig, bench } = meadowOfSeats();
      const [west] = bench;
      expect(west!.turns).toEqual([2, 3]);
      seatedOn(rig, west!);
      rig.session.toggleGazeLock();

      lookToward(rig, 276);
      ticks(rig, 0, 200);
      expect(turnsSent(rig)).toEqual([]);
      lookToward(rig, 274);
      ticks(rig, 250, 600);
      expect(turnsSent(rig)).toEqual([3]);

      lookToward(rig, 300);
      ticks(rig, 650, 800);
      expect(turnsSent(rig)).toEqual([3]);
      pose(rig, 'self', { pose: 'seated', seat: west!.ref, turn: 3 });
      lookToward(rig, 354);
      ticks(rig, 850, 1000);
      expect(turnsSent(rig)).toEqual([3]);
      lookToward(rig, 356);
      ticks(rig, 1050, 1200);
      expect(turnsSent(rig)).toEqual([3, 0]);
    });

    it('asks a turn once though the posture answering an earlier turn comes after it was asked', () => {
      const { rig, bench } = meadowOfSeats();
      const [west] = bench;
      seatedOn(rig, west!);
      rig.session.toggleGazeLock();
      lookToward(rig, 270);
      ticks(rig, 0, 200);
      lookToward(rig, 180);
      ticks(rig, 250, 400);
      expect(turnsSent(rig)).toEqual([3, 2]);

      pose(rig, 'self', { pose: 'seated', seat: west!.ref, turn: 3 });
      ticks(rig, 450, 800);
      expect(turnsSent(rig)).toEqual([3, 2]);
    });

    it('asks a turn afresh on a new pose, which starts the body unturned, though the turn asked before it was never answered', () => {
      const { rig, bench } = meadowOfSeats();
      const [west] = bench;
      seatedOn(rig, west!);
      rig.session.toggleGazeLock();
      lookToward(rig, 270);
      ticks(rig, 0, 200);
      expect(turnsSent(rig)).toEqual([3]);

      pose(rig, 'self', { pose: 'sitting', facing: 0 }, 0);
      lookToward(rig, 270);
      ticks(rig, 250, 400);
      expect(turnsSent(rig)).toEqual([3, 3]);
    });

    it("never turns a bench's place toward the other place, past which it would turn to face the back, nor a chair, whose sitter's head alone follows the look", () => {
      const { rig, bench, chair } = meadowOfSeats();
      seatedOn(rig, bench[0]!);
      rig.session.toggleGazeLock();
      lookToward(rig, 88);
      ticks(rig, 0, 500);
      expect(turnsSent(rig)).toEqual([]);

      pose(rig, 'self', {});
      seatedOn(rig, chair);
      for (const toward of [100, 180, 260]) {
        lookToward(rig, toward);
        ticks(rig, 550, 1000);
      }
      expect(turnsSent(rig)).toEqual([]);
      expect(facing(rig)).toBeCloseTo(260, 6);
    });

    it('turns a floor sitter from the way they sat down facing, and a held facing toward their target', () => {
      const { rig } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ x: 10, z: 10, facing: 0 }));
      pose(rig, 'self', { pose: 'sitting', facing: 0 });
      rig.session.select('bren');
      ticks(rig, 0, 300);
      expect(facing(rig)).toBeCloseTo(270, 6);
      expect(turnsSent(rig)).toEqual([3]);
    });

    it('holds the facing as it was while asked to, whatever the target or the cursor, and lets it follow them again after', () => {
      const { rig } = meadowOfSeats();
      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: 10, z: 20 });
      ticks(rig, 0, 100);
      expect(facing(rig)).toBeCloseTo(0, 6);

      rig.session.holdFacing(true);
      rig.session.faceCursorAt({ x: 20, z: 10 });
      tapGround(rig, { x: 10, z: 4 });
      ticks(rig, 150, 600);
      expect(facing(rig)).toBeCloseTo(0, 6);

      rig.session.holdFacing(false);
      rig.session.runTick(650);
      // It faces the cursor to the east again, from wherever the walk has brought the player.
      expect(facing(rig)).toBeGreaterThan(80);
    });
  });

  describe('a press on a seat', () => {
    /** The placement revision each report of where the player stands named. */
    const revisions = (rig: Rig): number[] => rig.sent.flatMap((message) => (message.tag === 'move' ? [message.payload.placementRevision] : []));

    it('sits the player at once from an entry, and from further off walks onto the entry with the shorter path, the ring under the place', () => {
      const { rig, chair } = meadowOfSeats();
      const [east, west] = chair.entries;
      rig.controller.dispatch(entityFrame({ x: east!.point.x + 0.04, z: east!.point.z }));
      rig.session.pressSeat(chair.ref);
      expect(rig.sent.at(-1)).toEqual({ tag: 'takeSeat', payload: { seat: chair.ref } });

      const far = meadowOfSeats();
      far.rig.session.pressSeat(far.chair.ref);
      expect(tags(far.rig)).not.toContain('takeSeat');
      expect(far.rig.pressMarks.at(-1)).toEqual(['show', far.chair.point]);
      ticks(far.rig, 0, 3000);
      expect(distance(at(far.rig), west!.point)).toBeLessThanOrEqual(SEAT_TOLERANCE);
      expect(far.rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: far.chair.ref } }, stopReport(far.rig)]);
      expect(far.rig.sent.filter(({ tag }) => tag === 'takeSeat')).toHaveLength(1);
    });

    it("keeps a finger's press on a drop that landed during the walk to a place as the walk sits the player there, and picks the drop up as it lifts", () => {
      const { rig, chair } = meadowOfSeats();
      rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'near', x: 10, z: 11, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 100);
      rig.session.holdPress({ kind: 'loot', lootId: 'near' }, 100);
      ticks(rig, 150, 3000);
      expect(tags(rig)).toEqual(['takeSeat']);

      rig.session.release(undefined);
      ticks(rig, 3050, 6000);
      expect(rig.sent.filter((message) => message.tag === 'pickUp')).toEqual([{ tag: 'pickUp', payload: { lootId: 'near' } }]);
    });

    it('comes to a chair from its other side for a player beyond it', () => {
      const { rig, chair } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ x: 14, z: 10 }));
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 3000);
      expect(distance(at(rig), chair.entries[0]!.point)).toBeLessThanOrEqual(SEAT_TOLERANCE);
      expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: chair.ref } }, stopReport(rig)]);
    });

    it("comes to a bench's place from the far end while the place between is free, and round its own half once it is held", () => {
      const free = meadowOfSeats();
      const [west, east] = free.bench;
      free.rig.controller.dispatch(entityFrame({ x: 8, z: 14 }));
      free.rig.session.pressSeat(east!.ref);
      ticks(free.rig, 0, 3000);
      expect(distance(at(free.rig), east!.entries.at(-1)!.point)).toBeLessThanOrEqual(SEAT_TOLERANCE);
      expect(free.rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: east!.ref } }, stopReport(free.rig)]);

      const held = meadowOfSeats();
      held.rig.controller.dispatch(entityFrame({ x: 8, z: 14 }));
      pose(held.rig, 'bren', { pose: 'seated', seat: west!.ref });
      held.rig.session.pressSeat(east!.ref);
      ticks(held.rig, 0, 4000);
      const reached = east!.entries.filter((entry) => distance(at(held.rig), entry.point) <= SEAT_TOLERANCE);
      expect(reached.map(({ passes }) => passes)).toEqual([[]]);
      expect(held.rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: east!.ref } }, stopReport(held.rig)]);
    });

    it('walks round a body standing on the nearest entry to the next', () => {
      const { rig, chair } = meadowOfSeats();
      const west = chair.entries[1]!.point;
      rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: west.x, z: west.z }));
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 5000);
      expect(chair.entries.some(({ point }) => point !== west && distance(at(rig), point) <= SEAT_TOLERANCE)).toBe(true);
      expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: chair.ref } }, stopReport(rig)]);
    });

    it('comes to a chair tucked to a table from behind it into the strip between it and the next, never over its back', () => {
      // The side toward the next chair is clear back from level with the seat, in a strip too narrow for any clear cell center.
      const { rig, seat } = innSeat('chair-4');
      rig.controller.dispatch(entityFrame({ x: 9, z: 3.6 }));
      rig.session.pressSeat(seat.ref);
      ticks(rig, 0, 3000);
      expect(seatTaken(rig)).toEqual([]);
      expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: seat.ref } }, stopReport(rig)]);
      const side = seat.entries.find(({ point }) => distance(at(rig), point) <= SEAT_TOLERANCE)!;
      expect(side.point.x).toBeLessThan(seat.point.x - 0.3);
    });

    it.each(['chair-3', 'chair-4'])(
      'steps from the strip between two chairs tucked to the table onto the side of %s toward the other, and sits there',
      (placementId) => {
        const { rig, seat } = innSeat(placementId);
        const from = { x: 9, z: 3.91 };
        rig.controller.dispatch(entityFrame(from));
        rig.session.pressSeat(seat.ref);
        ticks(rig, 0, 1000);
        expect(seatTaken(rig)).toEqual([]);
        expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: seat.ref } }, stopReport(rig)]);
        const side = seat.entries.find(({ point }) => distance(at(rig), point) <= SEAT_TOLERANCE)!;
        expect(distance(side.point, from)).toBeLessThan(0.15);
      },
    );

    it("walks out from between two chairs tucked to the Inn's long table to its hearth bench, and sits there with no plate", () => {
      // No clear cell center lies within a cell of where the player stands, between the south chairs.
      const { rig, seat } = innSeat('bench-1');
      rig.controller.dispatch(entityFrame({ x: 9, z: 5.39 }));
      rig.session.pressSeat(seat.ref);
      ticks(rig, 0, 8000);
      expect(seatTaken(rig)).toEqual([]);
      expect(seat.entries.some(({ point }) => distance(at(rig), point) <= SEAT_TOLERANCE)).toBe(true);
      expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: seat.ref } }, stopReport(rig)]);
    });

    it('stands the player on the place as the server seats them, facing its way, and back on the side they came from as it stands them up', () => {
      const { rig, chair } = meadowOfSeats();
      const west = chair.entries[1]!.point;
      seatedOn(rig, chair, { x: west.x - 0.03, z: west.z });
      expect(at(rig)).toEqual(chair.point);
      expect(facing(rig)).toBe(chair.facing);
      ticks(rig, 0, 500);
      expect(rig.sent.flatMap((message) => (message.tag === 'move' ? [{ x: message.payload.x, z: message.payload.z }] : []))).toEqual([chair.point]);

      pose(rig, 'self', {}, 1);
      expect(at(rig)).toEqual(west);
    });

    it("stands a player up off a bar stool and holds the next stool's `takeSeat` until the scene has drawn them standing on its entry", () => {
      const { rig, seat, next } = twoStools();
      seatedOn(rig, seat, seat.entries[0]!.point);
      rig.drawnPosed = true;
      rig.sent.length = 0;

      rig.session.pressSeat(next.ref);
      ticks(rig, 0, 200);
      const [stand] = rig.sent.filter((message) => message.tag === 'stand');
      expect(stand?.tag === 'stand' ? stand.payload.entry : undefined).toBeDefined();
      const exit = stand?.tag === 'stand' ? stand.payload.entry! : 0;
      pose(rig, 'self', {}, exit);
      ticks(rig, 250, 1000);
      expect(tags(rig)).toEqual(['stand']);

      rig.drawnPosed = false;
      ticks(rig, 1050, 3000);
      expect(tags(rig)).toEqual(['stand', 'takeSeat']);
      expect(next.entries.some(({ point }) => distance(at(rig), point) <= SEAT_TOLERANCE)).toBe(true);
    });

    it("holds the next stool's `takeSeat`, pressed during the stand-up onto its entry, until the scene has drawn the player standing", () => {
      const { rig, seat, next } = twoStools();
      const shared = seat.entries.findIndex(({ point }) => next.entries.some((entry) => distance(entry.point, point) <= SEAT_TOLERANCE));
      seatedOn(rig, seat, seat.entries[shared]!.point);
      rig.drawnPosed = true;
      rig.session.sitOrStand();
      pose(rig, 'self', {}, shared);
      rig.sent.length = 0;

      rig.session.pressSeat(next.ref);
      ticks(rig, 0, 1000);
      expect(tags(rig)).toEqual([]);

      rig.drawnPosed = false;
      ticks(rig, 1050, 1500);
      expect(tags(rig)).toEqual(['takeSeat']);
    });

    it('seats the player who walked off its entry before the seat came, then stands them up toward where they walk, reporting each placement the server made', () => {
      const { rig, chair } = meadowOfSeats();
      const west = chair.entries[1]!.point;
      const destination = { x: 10, z: 12 };
      rig.controller.dispatch(entityFrame({ x: west.x, z: west.z, facing: 0 }));
      rig.session.pressSeat(chair.ref);
      tapGround(rig, destination);
      ticks(rig, 0, 300);
      expect(distance(at(rig), west)).toBeGreaterThan(SEAT_TOLERANCE);
      expect(new Set(revisions(rig))).toEqual(new Set([0]));
      rig.sent.length = 0;

      pose(rig, 'self', { pose: 'seated', seat: chair.ref }, undefined, 1);
      expect(at(rig)).toEqual(chair.point);
      rig.drawnPosed = true;
      ticks(rig, 350, 600);
      const [stand] = rig.sent.filter((message) => message.tag === 'stand');
      const exit = stand?.tag === 'stand' ? stand.payload.entry : undefined;
      expect(exit).toBeDefined();
      expect(at(rig)).toEqual(chair.point);
      expect(new Set(revisions(rig))).toEqual(new Set([1]));
      rig.sent.length = 0;

      pose(rig, 'self', {}, exit);
      expect(at(rig)).toEqual(chair.entries[exit!]!.point);
      rig.drawnPosed = false;
      ticks(rig, 650, 4000);
      expect(distance(at(rig), destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
      expect(new Set(revisions(rig))).toEqual(new Set([2]));
    });

    it('takes the placement revision and the entry of a seated frame for the seat the client already shows the player on, moving them nowhere', () => {
      const { rig, chair } = meadowOfSeats();
      const west = chair.entries.findIndex(({ point }) => point.x < chair.point.x);
      const look = 40;
      // Their own `entity` frame shows them seated already, looking round as the server stored it.
      rig.controller.dispatch(entityFrame({ x: chair.point.x, z: chair.point.z, facing: look, posture: { pose: 'seated', seat: chair.ref } }));
      rig.drawnPosed = true;

      rig.controller.dispatch({ tag: 'posture', payload: { entityId: 'self', posture: { pose: 'seated', seat: chair.ref }, entry: 0, placementRevision: 1 } });
      expect(at(rig)).toEqual(chair.point);
      expect(facing(rig)).toBe(look);
      ticks(rig, 0, 300);
      expect(new Set(rig.sent.flatMap((message) => (message.tag === 'move' ? [message.payload.facing] : [])))).toEqual(new Set([look]));
      expect(new Set(revisions(rig))).toEqual(new Set([1]));
      rig.sent.length = 0;

      // Counted as having come from the frame's entry, they stand up toward where they walk.
      const destination = { x: 9, z: 10 };
      tapGround(rig, destination);
      ticks(rig, 350, 600);
      expect(rig.sent.filter(({ tag }) => tag === 'stand')).toEqual([{ tag: 'stand', payload: { entry: west } }]);
      expect(at(rig)).toEqual(chair.point);

      rig.controller.dispatch({ tag: 'posture', payload: { entityId: 'self', posture: {}, exit: west, placementRevision: 2 } });
      expect(at(rig)).toEqual(chair.entries[west]!.point);
      rig.drawnPosed = false;
      rig.sent.length = 0;
      ticks(rig, 650, 3000);
      expect(distance(at(rig), destination)).toBeLessThanOrEqual(PATH_FOLLOWING.arrivalMeters);
      expect(new Set(revisions(rig))).toEqual(new Set([2]));
    });

    it('leaves a player felled off their seat where the lethal correction laid them, judged from the revision of the exit once raised', () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair);
      const exit = chair.entries[0]!.point;
      const away = Math.hypot(exit.x - chair.point.x, exit.z - chair.point.z);
      // Laid back from the exit, away from the chair, where their body lies.
      const lies = { x: exit.x + ((exit.x - chair.point.x) / away) * 0.35, z: exit.z + ((exit.z - chair.point.z) / away) * 0.35 };
      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
      rig.controller.dispatch({ tag: 'correction', payload: lies });
      pose(rig, 'self', {}, 0);
      expect(at(rig)).toEqual(lies);

      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'hale' } });
      rig.sent.length = 0;
      tapGround(rig, { x: lies.x, z: lies.z + 1 });
      ticks(rig, 0, 600);
      expect(new Set(revisions(rig))).toEqual(new Set([2]));
    });

    it('slides the player to the free other place of their bench without standing or walking, and up off its own end', () => {
      const { rig, bench } = meadowOfSeats();
      const [west, east] = bench;
      seatedOn(rig, west!);
      rig.sent.length = 0;

      rig.session.pressSeat(east!.ref);
      expect(tags(rig)).toEqual(['takeSeat']);
      expect(rig.sent.at(-1)).toEqual({ tag: 'takeSeat', payload: { seat: east!.ref } });
      expect(rig.session.predictor.walk).toBeUndefined();

      pose(rig, 'self', { pose: 'seated', seat: east!.ref });
      expect(at(rig)).toEqual(east!.point);
      pose(rig, 'self', {}, 0);
      expect(at(rig)).toEqual(east!.entries[0]!.point);
    });

    it.each([
      ['east', 0, { x: 14, z: 10 }],
      ['west', 1, { x: 10, z: 10 }],
    ])('stands a seated player up to walk onto the entry nearest where they walk, to the %s, naming it in their `stand`', (_side, entry, toward) => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair, chair.entries[2]!.point);
      rig.drawnPosed = true;
      rig.sent.length = 0;

      tapGround(rig, toward);
      ticks(rig, 0, 200);
      expect(rig.sent.filter(({ tag }) => tag === 'stand')).toEqual([{ tag: 'stand', payload: { entry } }]);

      pose(rig, 'self', {}, entry);
      expect(at(rig)).toEqual(chair.entries[entry]!.point);
    });

    it('stands a seated player up toward where a push of the stick points, and walks them on from there', () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair, chair.entries[2]!.point);
      rig.drawnPosed = true;
      rig.sent.length = 0;

      rig.session.pushStick(90, 'run');
      ticks(rig, 0, 200);
      expect(rig.sent.filter(({ tag }) => tag === 'stand')).toEqual([{ tag: 'stand', payload: { entry: 0 } }]);

      pose(rig, 'self', {}, 0);
      rig.drawnPosed = false;
      ticks(rig, 250, 500);
      expect(at(rig).x).toBeGreaterThan(chair.entries[0]!.point.x + 0.5);
    });

    it('stands up onto the entry the frame names, not the one their `stand` named, where a strike stood them up first', () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair, chair.entries[2]!.point);
      rig.drawnPosed = true;
      rig.sent.length = 0;

      tapGround(rig, { x: 14, z: 10 });
      ticks(rig, 0, 200);
      expect(rig.sent.filter(({ tag }) => tag === 'stand')).toEqual([{ tag: 'stand', payload: { entry: 0 } }]);

      pose(rig, 'self', {}, 2);
      expect(at(rig)).toEqual(chair.entries[2]!.point);
    });

    it("names no entry of a bench's place past the other place while another body sits there", () => {
      const { rig, bench } = meadowOfSeats();
      const [west, east] = bench;
      seatedOn(rig, west!);
      pose(rig, 'bren', { pose: 'seated', seat: east!.ref });
      rig.drawnPosed = true;
      rig.sent.length = 0;

      tapGround(rig, { x: 13, z: 14 });
      ticks(rig, 0, 200);
      const [stand] = rig.sent.filter((message) => message.tag === 'stand');
      expect(stand?.tag === 'stand' ? west!.entries[stand.payload.entry!]!.passes : undefined).toEqual([]);
    });

    it('stands a seated player up on X naming no entry, onto the entry they sat down from', () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair, chair.entries[2]!.point);

      rig.session.sitOrStand();
      expect(rig.sent.at(-1)).toEqual({ tag: 'stand', payload: {} });
      pose(rig, 'self', {}, 2);
      expect(at(rig)).toEqual(chair.entries[2]!.point);
    });

    it('says no line for taking a seat or standing up', () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair);
      pose(rig, 'self', {});
      pose(rig, 'bren', { pose: 'seated', seat: chair.ref });

      expect(rig.controller.chatHistory).toEqual([]);
      expect(rig.bubbles).toEqual([]);
    });

    it("does nothing on the player's own place", () => {
      const { rig, chair } = meadowOfSeats();
      seatedOn(rig, chair);
      rig.sent.length = 0;

      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 500);

      expect(tags(rig)).toEqual([]);
      expect(seatTaken(rig)).toEqual([]);
    });

    it('shows a place another body holds as taken, with the error cue, and stops the walk under way where the player stands', () => {
      const { rig, chair, bench, cues } = meadowOfSeats();
      pose(rig, 'bren', { pose: 'seated', seat: bench[0]!.ref });
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 200);
      const stoppedAt = { ...at(rig) };

      rig.session.pressSeat(bench[0]!.ref);
      ticks(rig, 250, 3000);

      expect(seatTaken(rig)).toEqual([['showRefusal', { kind: 'seatTaken', seat: bench[0]!.ref }]]);
      expect(cues).toEqual(['ui-error']);
      expect(at(rig)).toEqual(stoppedAt);
      expect(tags(rig)).not.toContain('takeSeat');
    });

    it('shows a place taken whose every entry passes a place another body holds', () => {
      const { rig, edgeBench, cues } = meadowOfSeats();
      const [west, east] = edgeBench;
      expect(west!.entries.map(({ passes }) => passes)).toEqual([[1]]);
      pose(rig, 'bren', { pose: 'seated', seat: east!.ref });

      rig.session.pressSeat(west!.ref);
      ticks(rig, 0, 1000);

      expect(seatTaken(rig)).toEqual([['showRefusal', { kind: 'seatTaken', seat: west!.ref }]]);
      expect(cues).toEqual(['ui-error']);
      expect(rig.session.predictor.walk).toBeUndefined();
    });

    it('stops the walk to a place and shows it taken as another body sits on it first', () => {
      const { rig, chair, cues } = meadowOfSeats();
      rig.session.pressSeat(chair.ref);
      ticks(rig, 0, 100);

      rig.controller.dispatch({ tag: 'posture', payload: { entityId: 'bren', posture: { pose: 'seated', seat: chair.ref } } });
      ticks(rig, 150, 3000);

      expect(seatTaken(rig)).toEqual([['showRefusal', { kind: 'seatTaken', seat: chair.ref }]]);
      expect(cues).toEqual(['ui-error']);
      expect(rig.session.predictor.walk).toBeUndefined();
      expect(tags(rig)).not.toContain('takeSeat');
    });

    it.each<[string, (rig: Rig, away: Point) => void]>([
      [
        "a mouse's press on the ground",
        (rig, away) => {
          rig.session.pressGround(away, 0);
          rig.session.release(away);
        },
      ],
      [
        "a finger's tap on the ground",
        (rig, away) => {
          rig.session.holdGround(away, 0);
          rig.session.release(away);
        },
      ],
      [
        "a finger's tap on a drop gone by the lift",
        (rig, away) => {
          rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'near', ...away, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
          rig.session.holdPress({ kind: 'loot', lootId: 'near' }, 0);
          rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'near' } });
          rig.session.release(undefined);
        },
      ],
    ])('gives up the place to sit asked for at %s, so another body sitting there later leaves the player be', (_label, press) => {
      const { rig, chair } = meadowOfSeats();
      const east = chair.entries[0]!.point;
      rig.controller.dispatch(entityFrame({ x: east.x + 0.04, z: east.z }));
      rig.session.pressSeat(chair.ref);
      expect(rig.sent.at(-1)).toEqual({ tag: 'takeSeat', payload: { seat: chair.ref } });

      press(rig, { x: east.x + 2, z: east.z });
      ticks(rig, 0, 1000);
      pose(rig, 'bren', { pose: 'seated', seat: chair.ref });
      ticks(rig, 1050, 2000);

      expect(seatTaken(rig)).toEqual([]);
      expect(rig.sent.filter(({ tag }) => tag === 'takeSeat')).toHaveLength(1);
    });

    it('walks on round to another entry of a place from the far end as another body sits on the place between', () => {
      const { rig, bench, cues } = meadowOfSeats();
      const [west, east] = bench;
      rig.controller.dispatch(entityFrame({ x: 8, z: 14 }));
      rig.session.pressSeat(east!.ref);
      ticks(rig, 0, 100);

      pose(rig, 'bren', { pose: 'seated', seat: west!.ref });
      ticks(rig, 150, 5000);

      expect(seatTaken(rig)).toEqual([]);
      expect(cues).toEqual([]);
      const reached = east!.entries.filter((entry) => distance(at(rig), entry.point) <= SEAT_TOLERANCE);
      expect(reached.map(({ passes }) => passes)).toEqual([[]]);
      expect(rig.sent.slice(-2)).toEqual([{ tag: 'takeSeat', payload: { seat: east!.ref } }, stopReport(rig)]);
    });

    it('walks on round to another entry of a place as another body sits on the place between while its `takeSeat` from the far end is on its way', () => {
      const { rig, bench, cues } = meadowOfSeats();
      const [west, east] = bench;
      const farEnd = east!.entries.find(({ passes }) => passes.length > 0)!.point;
      rig.controller.dispatch(entityFrame({ x: farEnd.x, z: farEnd.z }));
      rig.session.pressSeat(east!.ref);
      expect(rig.sent.at(-1)).toEqual({ tag: 'takeSeat', payload: { seat: east!.ref } });

      pose(rig, 'bren', { pose: 'seated', seat: west!.ref });
      ticks(rig, 0, 5000);

      expect(seatTaken(rig)).toEqual([]);
      expect(cues).toEqual([]);
      const reached = east!.entries.filter((entry) => distance(at(rig), entry.point) <= SEAT_TOLERANCE);
      expect(reached.map(({ passes }) => passes)).toEqual([[]]);
      expect(tags(rig)).toEqual(['takeSeat', 'takeSeat']);
    });

    it('stops the walk to a place from the far end and shows it taken as another body sits on the place between, where no other entry reaches it', () => {
      const { rig, edgeBench, cues } = meadowOfSeats();
      const [west, east] = edgeBench;
      rig.controller.dispatch(entityFrame({ x: 4, z: 3 }));
      rig.session.pressSeat(west!.ref);
      ticks(rig, 0, 100);

      pose(rig, 'bren', { pose: 'seated', seat: east!.ref });
      ticks(rig, 150, 3000);

      expect(seatTaken(rig)).toEqual([['showRefusal', { kind: 'seatTaken', seat: west!.ref }]]);
      expect(cues).toEqual(['ui-error']);
      expect(rig.session.predictor.walk).toBeUndefined();
      expect(tags(rig)).not.toContain('takeSeat');
    });

    it('shows a place taken when another body sits on it while its `takeSeat` is on its way, and not once the player sat', () => {
      const { rig, chair, bench } = meadowOfSeats();
      rig.controller.dispatch(entityFrame({ x: chair.entries[0]!.point.x, z: chair.entries[0]!.point.z }));
      rig.session.pressSeat(chair.ref);
      pose(rig, 'bren', { pose: 'seated', seat: chair.ref });
      expect(seatTaken(rig)).toHaveLength(1);

      const sat = meadowOfSeats();
      const entry = sat.bench[1]!.entries[0]!.point;
      sat.rig.controller.dispatch(entityFrame({ x: entry.x, z: entry.z }));
      sat.rig.session.pressSeat(sat.bench[1]!.ref);
      pose(sat.rig, 'self', { pose: 'seated', seat: sat.bench[1]!.ref });
      pose(sat.rig, 'self', {});
      pose(sat.rig, 'bren', { pose: 'seated', seat: sat.bench[1]!.ref });
      expect(seatTaken(sat.rig)).toEqual([]);
      expect(bench).toHaveLength(2);
    });

    it('walks as near a place no path reaches as it can and shows nothing, nor for a walk a correction ended', () => {
      const rig = makeRig({ registry: bundledModelRegistry() });
      const cues: CueId[] = [];
      rig.session.onInterfaceSound = (cue) => cues.push(cue);
      rig.controller.dispatch(enterSpaceFrame());
      // A pen of walls 1.5 m round a chair at (12, 10), with no way in.
      const walls = [
        { id: 'north', x: 10.5, z: 8.5, width: 3, depth: 0.1, yaw: 0 },
        { id: 'south', x: 10.5, z: 11.4, width: 3, depth: 0.1, yaw: 0 },
        { id: 'west', x: 10.5, z: 8.5, width: 0.1, depth: 3, yaw: 0 },
        { id: 'east', x: 13.4, z: 8.5, width: 0.1, depth: 3, yaw: 0 },
      ];
      const chairAt = { id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 };
      rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, { placements: [chairAt], blockers: walls })));
      rig.controller.dispatch(entityFrame({ x: 8, z: 10 }));
      rig.controller.dispatch({ tag: 'energy', payload: FULL });
      const [penned] = rig.controller.world!.seats;
      rig.session.pressSeat(penned!.ref);
      ticks(rig, 0, 5000);
      expect(rig.session.predictor.walk).toBeUndefined();
      expect(at(rig).x).toBeGreaterThan(9.5);
      expect(seatTaken(rig)).toEqual([]);
      expect(cues).toEqual([]);
      expect(tags(rig)).not.toContain('takeSeat');

      const corrected = meadowOfSeats();
      corrected.rig.session.pressSeat(corrected.chair.ref);
      ticks(corrected.rig, 0, 100);
      corrected.rig.controller.dispatch({ tag: 'correction', payload: { x: 10, z: 10 } });
      ticks(corrected.rig, 150, 1000);
      pose(corrected.rig, 'bren', { pose: 'seated', seat: corrected.chair.ref });
      expect(seatTaken(corrected.rig)).toEqual([]);
    });
  });
});

describe('moving another dreamer', () => {
  const MIRA = 'mira';
  const MERCUS = 'npc:Meadow/mercus';
  const requests = (rig: Rig): SomnioMessage[] => rig.sent.filter(({ tag }) => tag === 'swap' || tag === 'push' || tag === 'drag');
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  const held = (targetId: string, holderId?: string, taken?: true): SomnioMessage => ({
    tag: 'held',
    payload: { targetId, ...(holderId === undefined ? {} : { holderId }), ...(taken === undefined ? {} : { taken }) },
  });
  /** The dreamer lying fallen where they are, Mira unless said. */
  const fell = (rig: Rig, entityId = MIRA): void => rig.controller.dispatch({ tag: 'condition', payload: { entityId, condition: 'fallen' } });

  /** A player at (10, 10) with full pools in a meadow with `sector` in it, and Mira standing at `mira`, a step east unless said. */
  function besideMira(mira: Point = { x: 10.7, z: 10 }, sector: Partial<Sector> = {}, registry?: ModelRegistry): Rig {
    const rig = makeRig(registry === undefined ? {} : { registry });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, sector)));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: MIRA, kind: 'player', name: 'Mira', ...mira }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it('hands a `moved` frame to the scene with the points it names', () => {
    const rig = besideMira();
    const swap = { move: 'swap', actorId: 'self', targetId: MIRA, actorTo: { x: 10.7, z: 10 }, targetTo: { x: 10, z: 10 } } as const;
    rig.controller.dispatch({ tag: 'moved', payload: swap });
    expect(rig.moveDraws).toEqual([['showMove', 'swap', 'self', MIRA, swap.actorTo, swap.targetTo]]);
  });

  it.each([
    ['under reduced motion or in a stalled tab, where the scene draws nothing', false],
    ['whose draw ends before the `moves` that says so comes', true],
  ] as const)('stands another body moved at its landing at once, %s', (_label, drawn) => {
    const rig = besideMira();
    rig.now = 1000;
    rig.controller.dispatch({ tag: 'moved', payload: { move: 'push', actorId: 'self', targetId: MIRA, targetTo: { x: 11.7, z: 10 } } });
    expect(rig.moveDraws).toHaveLength(1);
    rig.session.runTick(1000);
    expect(rig.controller.entities.get(MIRA)!.position).toEqual({ x: 11.7, z: 10 });
    // A push's draw ends 0.4 s in; past it, with no batch yet, the body still stands at its landing.
    if (drawn) {
      rig.session.runTick(1450);
      expect(rig.controller.entities.get(MIRA)!.position).toEqual({ x: 11.7, z: 10 });
    }
    // The batch that carries the landing, arriving late, moves the body no further as it glides.
    const arrives = drawn ? 1500 : 1050;
    rig.now = arrives;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: MIRA, x: 11.7, z: 10, facing: 90, gait: 'walk' }] } });
    for (const time of [arrives, arrives + (REMOTE_INTERPOLATION_SECONDS * 1000) / 2, arrives + REMOTE_INTERPOLATION_SECONDS * 1000]) {
      rig.session.runTick(time);
      expect(rig.controller.entities.get(MIRA)!.position).toEqual({ x: 11.7, z: 10 });
    }
  });

  it('stands two other dreamers who swap at their landings at once, facing each other', () => {
    const rig = besideMira();
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 11.4, z: 10 }));
    rig.now = 1000;
    rig.controller.dispatch({
      tag: 'moved',
      payload: { move: 'swap', actorId: MIRA, targetId: 'bren', actorTo: { x: 11.4, z: 10 }, targetTo: { x: 10.7, z: 10 } },
    });
    rig.session.runTick(1000);
    const [mira, bren] = [rig.controller.entities.get(MIRA)!, rig.controller.entities.get('bren')!];
    expect([mira.position, mira.facing]).toEqual([{ x: 11.4, z: 10 }, 270]);
    expect([bren.position, bren.facing]).toEqual([{ x: 10.7, z: 10 }, 90]);
  });

  it("eases a fallen player's own body over from where it was drawn as `placed` moves them, and places a standing one", () => {
    const rig = besideMira();
    rig.controller.dispatch({ tag: 'placed', payload: { x: 10.2, z: 10, facing: 90, placementRevision: 1 } });
    expect(rig.moveDraws).toEqual([]);
    expect(at(rig)).toEqual({ x: 10.2, z: 10 });

    fell(rig, 'self');
    rig.controller.dispatch({ tag: 'placed', payload: { x: 9.6, z: 10, facing: 270, placementRevision: 2 } });
    expect(rig.moveDraws).toEqual([['easeFromDrawn', 'self']]);
  });

  it("holds the player's walk standing while the scene draws their body swapped or pushed", () => {
    const rig = besideMira();
    rig.drawnMoving = true;
    tapGround(rig, { x: 10, z: 6 });
    tickUntil(rig, 0, 500, () => false);
    expect(at(rig)).toEqual({ x: 10, z: 10 });

    rig.drawnMoving = false;
    tickUntil(rig, 550, 1000, () => false);
    expect(at(rig).z).toBeLessThan(10);
  });

  it('swaps places with and pushes a dreamer in touch at once, from a spoke or a command, naming them', () => {
    const rig = besideMira();
    rig.session.select(MIRA);

    rig.session.moveOn('swap');
    expect(rig.session.submitChat('/push')).toBe(true);

    expect(requests(rig)).toEqual([
      { tag: 'swap', payload: { targetId: MIRA } },
      { tag: 'push', payload: { targetId: MIRA } },
    ]);
  });

  it('walks up to a dreamer out of touch and swaps on arriving', () => {
    const rig = besideMira({ x: 13, z: 10 });
    rig.session.select(MIRA);

    rig.session.moveOn('swap');
    expect(requests(rig)).toEqual([]);
    tickUntil(rig, 0, 5000, () => requests(rig).length > 0);

    expect(requests(rig)).toEqual([{ tag: 'swap', payload: { targetId: MIRA } }]);
    expect(distance(at(rig), { x: 13, z: 10 })).toBeLessThanOrEqual(reachDistance(0.3));
  });

  it('sends nothing on arriving once the target changed', () => {
    const rig = besideMira({ x: 13, z: 10 });
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 4, z: 10 }));
    rig.session.select(MIRA);
    rig.session.moveOn('swap');
    tickUntil(rig, 0, 200, () => false);

    rig.session.select('bren');
    tickUntil(rig, 250, 5000, () => false);

    expect(requests(rig)).toEqual([]);
  });

  it('rounds a thin wall to a dreamer just past it, and swaps once, from the clear side', () => {
    const rig = besideMira({ x: 10.8, z: 10 }, { blockers: [{ id: 'wall', x: 10.35, z: 8, width: 0.1, depth: 4, yaw: 0 }] });
    rig.controller.dispatch(entityFrame({ x: 9, z: 10 }));
    rig.session.select(MIRA);

    rig.session.moveOn('swap');
    const sent = tickUntil(rig, 0, 10_000, () => requests(rig).length > 0);
    tickUntil(rig, sent + 50, sent + 1000, () => false);

    expect(requests(rig)).toEqual([{ tag: 'swap', payload: { targetId: MIRA } }]);
    expect(at(rig).x).toBeGreaterThan(10.45);
  });

  it('shows "No room here" over a dreamer a push has no room to move, and sends nothing, where open ground takes the push', () => {
    const cues: CueId[] = [];
    const walled = besideMira({ x: 10.6, z: 10 }, { blockers: [{ id: 'wall', x: 10.82, z: 8, width: 0.5, depth: 4, yaw: 0 }] });
    walled.session.onInterfaceSound = (cue) => cues.push(cue);
    const open = besideMira({ x: 10.6, z: 10 });
    for (const rig of [walled, open]) {
      rig.session.select(MIRA);
      rig.session.moveOn('push');
    }

    expect(requests(walled)).toEqual([]);
    expect(walled.shown).toContainEqual(['showRefusal', { kind: 'noRoom', entityId: MIRA }]);
    expect(cues).toEqual(['ui-error']);
    expect(requests(open)).toEqual([{ tag: 'push', payload: { targetId: MIRA } }]);
  });

  it("grays a move by the cooldown the server gives, in a new space too, and restarts it by the player's own move", () => {
    const rig = besideMira();
    rig.session.select(MIRA);
    rig.now = 1000;
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { swapSeconds: 4 } } });
    expect(rig.session.moveStates().swap).toEqual({ refusal: 'cooldown', readyAtMs: 5000 });
    expect(rig.session.moveStates().push).toEqual({ refusal: undefined, readyAtMs: undefined });

    // Through a door, the join tells of the cooldown again.
    rig.controller.dispatch(enterSpaceFrame('hall'));
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: MIRA, kind: 'player', name: 'Mira', x: 10.7, z: 10 }));
    rig.session.select(MIRA);
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { swapSeconds: 3 } } });
    expect(rig.session.moveStates().swap).toEqual({ refusal: 'cooldown', readyAtMs: 4000 });
    rig.session.moveOn('swap');
    expect(requests(rig)).toEqual([]);

    rig.now = 2000;
    rig.controller.dispatch({ tag: 'moved', payload: { move: 'push', actorId: 'self', targetId: MIRA, targetTo: { x: 11.7, z: 10 } } });
    expect(rig.session.moveStates().push).toEqual({ refusal: 'cooldown', readyAtMs: 2000 + PUSH_COOLDOWN_SECONDS * 1000 });
    rig.controller.dispatch({
      tag: 'moved',
      payload: { move: 'swap', actorId: MIRA, targetId: 'self', actorTo: { x: 10, z: 10 }, targetTo: { x: 10.7, z: 10 } },
    });
    expect(rig.session.moveStates().swap.readyAtMs).toBe(4000);

    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [] } });
    expect([rig.session.moveStates().swap, rig.session.moveStates().push]).toEqual([
      { refusal: undefined, readyAtMs: undefined },
      { refusal: undefined, readyAtMs: undefined },
    ]);
  });

  it('grays Drag on a dreamer standing and Swap and Push on one lying fallen, whom Drag takes hold of', () => {
    const rig = besideMira();
    rig.session.select(MIRA);
    expect(rig.session.moveStates().drag.refusal).toBe('targetStanding');

    fell(rig);

    expect([rig.session.moveStates().swap.refusal, rig.session.moveStates().push.refusal]).toEqual(['targetFallen', 'targetFallen']);
    rig.session.moveOn('push');
    expect(requests(rig)).toEqual([]);
    rig.session.moveOn('drag');
    expect(requests(rig)).toEqual([{ tag: 'drag', payload: { on: true, targetId: MIRA } }]);
  });

  it('says in chat who swapped places with or pushed the player, and who took hold of them as the hold began, not as it is told again', () => {
    const rig = besideMira();
    const lines = (): unknown[] => rig.controller.chatHistory.filter(({ kind }) => kind === 'movedYou' || kind === 'heldYou');
    rig.controller.dispatch({
      tag: 'moved',
      payload: { move: 'swap', actorId: MIRA, targetId: 'self', actorTo: { x: 10, z: 10 }, targetTo: { x: 10.7, z: 10 } },
    });
    rig.controller.dispatch({ tag: 'moved', payload: { move: 'push', actorId: MIRA, targetId: 'self', targetTo: { x: 9, z: 10 } } });
    rig.controller.dispatch({ tag: 'moved', payload: { move: 'push', actorId: 'self', targetId: MIRA, targetTo: { x: 12, z: 10 } } });
    fell(rig, 'self');
    rig.controller.dispatch(held('self', MIRA, true));
    rig.controller.dispatch(held('self', MIRA));

    expect(lines()).toEqual([
      { kind: 'movedYou', name: 'Mira', move: 'swap' },
      { kind: 'movedYou', name: 'Mira', move: 'push' },
      { kind: 'heldYou', name: 'Mira' },
    ]);
  });

  it('has the scene throw the rope as a hold begins, and hang it at once as the hold is told again', () => {
    const rig = besideMira();
    fell(rig);
    const holds: unknown[][] = [];
    rig.controller.renderSurface.showHold = (...hold) => holds.push(hold);
    rig.controller.dispatch(held(MIRA, 'self', true));
    rig.controller.dispatch(held(MIRA, 'self'));
    rig.controller.dispatch(held(MIRA));

    expect(holds).toEqual([
      [MIRA, 'self', true],
      [MIRA, 'self', false],
      [MIRA, undefined, false],
    ]);
  });

  it('stands the player where a `placed` puts them, ending the walk under way, and reports from there under its revision', () => {
    const rig = besideMira({ x: 4, z: 4 });
    tapGround(rig, { x: 14, z: 10 });
    tickUntil(rig, 0, 300, () => false);

    rig.controller.dispatch({ tag: 'placed', payload: { x: 12, z: 12, facing: 90, placementRevision: 3 } });

    expect(rig.session.predictor.walk).toBeUndefined();
    expect(rig.controller.entities.get('self')).toMatchObject({ position: { x: 12, z: 12 }, facing: 90 });
    tapGround(rig, { x: 12, z: 14 });
    tickUntil(rig, 350, 1000, () => false);
    expect(rig.sent.filter(({ tag }) => tag === 'move').at(-1)).toMatchObject({ payload: { placementRevision: 3 } });
  });

  it('lays a fallen player where a `placed` puts them, the drawn sectors following them', () => {
    const rig = besideMira({ x: 4, z: 4 });
    rig.controller.dispatch(sectorFrame(outdoorSector('East', { x: 20, z: 0 })));
    rig.controller.dispatch(entityFrame({ x: 19.8, z: 10 }));
    fell(rig, 'self');
    expect(rig.controller.world?.predictedSector).toBe('Meadow');

    rig.controller.dispatch({ tag: 'placed', payload: { x: 20.4, z: 10, facing: 270, placementRevision: 1 } });

    expect(rig.controller.entities.get('self')).toMatchObject({ position: { x: 20.4, z: 10 }, facing: 270 });
    expect(rig.controller.world?.predictedSector).toBe('East');
  });

  it('lets a dragged player raised where they lie walk off at once', () => {
    const rig = besideMira({ x: 9.4, z: 10 });
    fell(rig, 'self');
    rig.controller.dispatch(held('self', MIRA, true));
    rig.controller.dispatch({ tag: 'placed', payload: { x: 10.2, z: 10, facing: 270, placementRevision: 1 } });
    rig.controller.dispatch({ tag: 'placed', payload: { x: 10.4, z: 10, facing: 270, placementRevision: 2 } });

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'failing' } });
    rig.controller.dispatch(held('self'));
    tapGround(rig, { x: 13, z: 10 });
    tickUntil(rig, 0, 600, () => false);

    // Twelve ticks of 50 ms after the first, at a run's 3 m/s.
    expect(at(rig).x).toBeCloseTo(10.4 + 12 * 0.05 * gaitMetersPerSecond('run'), 6);
    expect(rig.sent.filter(({ tag }) => tag === 'move').at(-1)).toMatchObject({ payload: { gait: 'run', placementRevision: 2 } });
  });

  describe('dragging', () => {
    /**
     * Besides Mira, who lies fallen a step west, a Fighter in a meadow with a chair at (12, 10),
     * Mercus the shopkeeper a step south-east, a nightmare 3 m north, a cap and a firework in the bag,
     * and a trophy at their feet, dragging Mira unless said.
     */
    function dragging(holding = true): { rig: Rig; chair: PlacedSeat } {
      const chair = { id: 'chair-1', modelId: 'chair', x: 12, z: 10, yaw: 0, elevation: 0 };
      const rig = besideMira({ x: 9.4, z: 10 }, { placements: [chair] }, bundledModelRegistry());
      fell(rig);
      rig.controller.dispatch(FIGHTER_KIT);
      rig.controller.dispatch(inventoryFrame(carrying({ bag: [item('cap', 'cap-1'), item('fireworks')] })));
      rig.controller.dispatch(entityFrame({ id: MERCUS, kind: 'npc', name: 'Mercus', x: 10.6, z: 10.6, service: 'shopkeeper' }));
      rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 7 }));
      rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'loot-1', x: 10.1, z: 10.1, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
      if (holding) rig.controller.dispatch(held(MIRA, 'self', true));
      return { rig, chair: rig.controller.world!.seats[0]! };
    }

    it.each<[string, (rig: Rig) => void, (rig: Rig) => boolean]>([
      [
        'slot 1',
        (rig) => {
          rig.session.select('monster:1');
          rig.session.toggleEngage();
        },
        (rig) => rig.sent.some(({ tag }) => tag === 'engage'),
      ],
      ['an ability', (rig) => rig.session.useAbility('brace'), (rig) => rig.sent.some(({ tag }) => tag === 'useAbility')],
    ])('does %s while the player drags a body, as without the hold', (_, act, did) => {
      for (const holding of [true, false]) {
        const { rig } = dragging(holding);
        act(rig);
        expect(did(rig)).toBe(true);
      }
    });

    it.each<[string, (rig: Rig, chair: PlacedSeat) => void, (rig: Rig) => boolean]>([
      [
        'Lunge',
        (rig) => {
          rig.session.select('monster:1');
          rig.session.useAbility('lunge');
        },
        (rig) => rig.sent.some(({ tag }) => tag === 'useAbility'),
      ],
      ['an emote', (rig) => rig.session.emote('wave'), (rig) => rig.sent.some(({ tag }) => tag === 'emote')],
      ['a seat', (rig, chair) => rig.session.pressSeat(chair.ref), (rig) => rig.session.predictor.walk?.kind === 'path'],
      [
        'a carrier',
        (rig) => rig.session.pressEntity(MERCUS),
        (rig) => rig.sent.some(({ tag }) => tag === 'interact') && rig.session.servicePanel !== undefined,
      ],
      [
        'a pick-up',
        (rig) => {
          rig.session.pressLoot('loot-1');
          rig.session.runTick(0);
        },
        (rig) => rig.sent.some(({ tag }) => tag === 'pickUp'),
      ],
      ['a drop', (rig) => rig.session.dropItem('cap-1'), (rig) => rig.sent.some(({ tag }) => tag === 'dropItem')],
      ['a firework', (rig) => rig.session.useItem('fireworks-1'), (rig) => rig.sent.some(({ tag }) => tag === 'useItem')],
    ])('does nothing for %s while the player drags a body, and its usual without the hold', (_, act, did) => {
      for (const holding of [true, false]) {
        const { rig, chair } = dragging(holding);
        act(rig, chair);
        expect(did(rig)).toBe(!holding);
      }
    });

    it('sheathes and draws while the player drags a body', () => {
      const { rig } = dragging();
      rig.session.toggleSheathe();
      rig.session.toggleSheathe();
      expect(rig.sent.filter(({ tag }) => tag === 'sheathe')).toHaveLength(2);
    });

    it('keeps slot 1 on as the hold begins, and grays Lunge and the moves', () => {
      const { rig } = dragging(false);
      rig.session.select('monster:1');
      rig.session.toggleEngage();
      expect(rig.session.engaged).toBe(true);
      expect(
        rig.session
          .abilitySlots()
          .filter((slot) => slot !== undefined)
          .map(({ refusal }) => refusal),
      ).toEqual([undefined, undefined]);

      rig.controller.dispatch(held(MIRA, 'self', true));
      rig.session.runTick(0);

      expect([rig.session.engaged, rig.session.engageAction()]).toEqual([true, 'attack']);
      expect(
        rig.session
          .abilitySlots()
          .filter((slot) => slot !== undefined)
          .map(({ refusal }) => refusal),
      ).toEqual([undefined, 'dragging']);
      expect(rig.session.moveStates().push.refusal).toBe('dragging');
    });

    it('lets go of the dragged body as the target as the player takes hold, but not as another does', () => {
      const { rig } = dragging(false);
      rig.session.select(MIRA);

      rig.controller.dispatch(held(MIRA, 'bren', true));
      expect(rig.session.target).toBe(MIRA);
      rig.controller.dispatch(held(MIRA));
      rig.controller.dispatch(held(MIRA, 'self', true));

      expect(rig.session.target).toBeUndefined();
      expect(rig.sent.at(-1)).toEqual({ tag: 'target', payload: {} });
    });

    it('keeps the body a Healer raises as the target as they take hold, slot 1 on, so the raise goes on', () => {
      const rig = besideMira({ x: 10.6, z: 10 });
      fell(rig);
      rig.controller.dispatch(HEALER_KIT);
      rig.controller.dispatch(MOONSTONE_IN_HAND);
      rig.session.select(MIRA);
      rig.session.toggleEngage();
      expect(rig.session.engaged).toBe(true);
      rig.sent.length = 0;

      rig.controller.dispatch(held(MIRA, 'self', true));
      rig.session.runTick(0);

      expect([rig.session.target, rig.session.engaged]).toEqual([MIRA, true]);
      expect(rig.sent.filter(({ tag }) => tag === 'target' || tag === 'engage')).toEqual([]);
    });

    it('keeps another target as the player takes hold', () => {
      const { rig } = dragging(false);
      rig.session.select('monster:1');

      rig.controller.dispatch(held(MIRA, 'self', true));

      expect(rig.session.target).toBe('monster:1');
    });

    it('closes the shop as the player takes hold, but not as another does', () => {
      const { rig } = dragging(false);
      rig.session.pressEntity(MERCUS);
      expect(rig.session.servicePanel?.id).toBe(MERCUS);

      rig.controller.dispatch(held(MIRA, 'bren', true));
      expect(rig.session.servicePanel?.id).toBe(MERCUS);
      rig.controller.dispatch(held(MIRA));
      rig.controller.dispatch(held(MIRA, 'self', true));

      expect(rig.session.servicePanel).toBeUndefined();
    });

    it('lets go whatever the target, or with none, from the move and from `/drag`', () => {
      const { rig } = dragging();
      const letGo = { tag: 'drag', payload: { on: false } };
      rig.session.select('monster:1');
      rig.session.releaseHold();
      rig.session.clearTarget();
      rig.session.releaseHold();
      rig.session.submitChat('/drag');
      rig.session.submitChat('/schleppen');

      expect(requests(rig)).toEqual([letGo, letGo, letGo, letGo]);
    });

    it('keeps hold through chat focus, a hidden tab, and a released steer', () => {
      const { rig } = dragging();
      rig.session.pressGround({ x: 13, z: 10 }, 0);
      rig.session.steer();
      tickUntil(rig, 0, 200, () => false);
      rig.session.release({ x: 13, z: 10 });
      rig.controller.onGateClosed?.();
      rig.session.handleVisibilityLoss();

      expect(requests(rig)).toEqual([]);
      expect(rig.session.holding).toBe(true);
    });

    it("takes no hold while a leap's answer is pending", () => {
      const { rig } = dragging(false);
      rig.session.select('monster:1');
      rig.session.useAbility('lunge');
      expect(rig.sent.at(-1)).toEqual({ tag: 'useAbility', payload: { abilityId: 'lunge' } });
      rig.session.select(MIRA);

      rig.session.moveOn('drag');
      expect(requests(rig)).toEqual([]);
      rig.now = 1000;
      rig.session.moveOn('drag');

      expect(requests(rig)).toEqual([{ tag: 'drag', payload: { on: true, targetId: MIRA } }]);
    });

    it('faces the target the gaze is locked on while dragging, and the cursor once the facing is freed on a mouse', () => {
      const { rig } = dragging();
      const facing = (): number => rig.controller.entities.get('self')!.facing;
      rig.session.select('monster:1');
      tapGround(rig, { x: 13, z: 12 });
      tickUntil(rig, 0, 200, () => false);

      expect(rig.session.gazeLocked).toBe(true);
      expect(facing()).toBeCloseTo(headingFromVector(10 - at(rig).x, 7 - at(rig).z), -1);

      rig.session.toggleGazeLock();
      rig.session.faceCursorAt({ x: -1000, z: 10 });
      tickUntil(rig, 250, 400, () => false);

      expect(rig.session.gazeLocked).toBe(false);
      expect(facing()).toBeCloseTo(headingFromVector(-1000 - at(rig).x, 10 - at(rig).z), -1);
    });

    it('forgets a hold once neither of its ends is in view', () => {
      const { rig } = dragging(false);
      const holds: unknown[][] = [];
      const backInView = (): void => {
        rig.controller.dispatch(entityFrame({ id: MIRA, kind: 'player', name: 'Mira', x: 9.4, z: 10, condition: 'fallen' }));
        rig.session.select(MIRA);
      };
      rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 4, z: 10 }));
      rig.controller.dispatch(held(MIRA, 'bren', true));

      rig.controller.dispatch({ tag: 'leave', payload: { entityId: MIRA, leftGame: false } });
      backInView();
      expect(rig.session.moveStates().drag.refusal).toBe('targetHeld');

      rig.controller.renderSurface.showHold = (...hold) => holds.push(hold);
      rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false } });
      rig.controller.dispatch({ tag: 'leave', payload: { entityId: MIRA, leftGame: false } });
      backInView();

      expect(holds).toEqual([[MIRA, undefined]]);
      expect(rig.session.moveStates().drag.refusal).toBeUndefined();
    });
  });
});

describe('the pickup key', () => {
  const ITEM = { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'uncommon' } as const;
  const TROPHY = { kind: 'trophy', monsterKind: 'ghost' } as const;
  const pickUps = (rig: Rig): string[] => rig.sent.flatMap((message) => (message.tag === 'pickUp' ? [message.payload.lootId] : []));
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  /** G, as the shell does it: it takes the player's movement for the pickup queue, then queues the next drop. */
  const pressG = (rig: Rig): void => {
    rig.session.takeMovement('pickup');
    rig.session.queuePickup();
  };

  /** A player at (10, 10) with full pools in a meadow, with a drop of their own, a dagger unless said, at each x along z = 10. */
  function amongDrops(drops: Record<string, number>, contents: Record<string, LootContentsMessage> = {}, sector: Partial<Sector> = {}): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, sector)));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    for (const [lootId, x] of Object.entries(drops))
      rig.controller.dispatch({ tag: 'loot', payload: { lootId, x, z: 10, contents: contents[lootId] ?? ITEM } });
    return rig;
  }

  it('asks for one drop a press, the first nearest the player and each later one nearest the drop asked for before it, before any answer', () => {
    const rig = amongDrops({ ahead: 10.7, behind: 9.2, further: 11 });
    let time = 0;
    for (const asked of [1, 2, 3]) {
      pressG(rig);
      time = tickUntil(rig, time, time + 2000, () => pickUps(rig).length === asked);
    }
    expect(pickUps(rig)).toEqual(['ahead', 'further', 'behind']);
  });

  it('queues each later press behind the last drop queued, before the first is reached', () => {
    const rig = amongDrops({ plus4: 14, minus5: 5, plus6: 16 });
    pressG(rig);
    pressG(rig);
    tickUntil(rig, 0, 8000, () => false);
    expect(pickUps(rig)).toEqual(['plus4', 'plus6']);
  });

  it('asks again for a drop the server let lie without an answer, once the answer is overdue', () => {
    const rig = amongDrops({ near: 10.5 });
    pressG(rig);
    rig.session.runTick(0);
    pressG(rig);
    rig.session.runTick(50);
    expect(pickUps(rig)).toEqual(['near']);

    rig.now = 2000;
    pressG(rig);
    rig.session.runTick(100);
    expect(pickUps(rig)).toEqual(['near', 'near']);
  });

  it.each<[string, (rig: Rig) => void, (rig: Rig) => void]>([
    [
      'a press on it asked for',
      (rig) => {
        rig.session.takeMovement('press');
        rig.session.pressLoot('near');
      },
      () => {},
    ],
    [
      'the key asked for, with an overlay opened and closed since',
      pressG,
      (rig) => {
        rig.controller.presentedOverlay = { kind: 'gameMenu' };
        rig.session.clearPickupQueue();
        rig.controller.presentedOverlay = undefined;
      },
    ],
  ])('passes over a drop %s while its answer is awaited', (_label, ask, between) => {
    const rig = amongDrops({ near: 10.5, far: 12 });
    ask(rig);
    rig.session.runTick(0);
    between(rig);
    pressG(rig);
    tickUntil(rig, 50, 3000, () => false);
    expect(pickUps(rig)).toEqual(['near', 'far']);
  });

  it('marks the queue as each press lines a drop up, and as each is reached, until it empties', () => {
    const rig = amongDrops({ plus4: 14, plus6: 16, plus8: 18 }, { plus4: TROPHY, plus6: TROPHY, plus8: TROPHY });
    pressG(rig);
    pressG(rig);
    pressG(rig);
    expect(rig.pickupQueues).toEqual([['plus4'], ['plus4', 'plus6'], ['plus4', 'plus6', 'plus8']]);
    expect(rig.pickupHeadMarks).toEqual([true, true, true]);

    const time = tickUntil(rig, 0, 8000, () => pickUps(rig).length === 1);
    expect(rig.pickupQueues.at(-1)).toEqual(['plus6', 'plus8']);
    rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'plus8' } });
    rig.session.runTick(time + 50);
    expect(rig.pickupQueues.at(-1)).toEqual(['plus6']);

    expect(rig.session.stopWalk()).toBe(true);
    rig.session.runTick(time + 100);
    expect(rig.pickupQueues.at(-1)).toEqual([]);
  });

  it('walks to the drop again when a correction ends the walk there', () => {
    const rig = amongDrops({ far: 14 });
    pressG(rig);
    const time = tickUntil(rig, 0, 3000, () => at(rig).x > 11);
    rig.controller.dispatch({ tag: 'correction', payload: { x: 10, z: 10 } });
    expect(rig.session.predictor.walk).toBeUndefined();
    tickUntil(rig, time, 6000, () => pickUps(rig).length > 0);
    expect(pickUps(rig)).toEqual(['far']);
  });

  it('leaves a dragger where they stand', () => {
    const rig = amongDrops({ far: 14 });
    rig.controller.dispatch(entityFrame({ id: 'mira', kind: 'player', name: 'Mira', x: 9.3, z: 10, condition: 'fallen' }));
    rig.controller.dispatch({ tag: 'held', payload: { targetId: 'mira', holderId: 'self', taken: true } });
    pressG(rig);
    tickUntil(rig, 0, 2000, () => false);
    expect([pickUps(rig), rig.session.predictor.walk, at(rig)]).toEqual([[], undefined, { x: 10, z: 10 }]);
  });

  it('passes items over once the bag has no room past those asked for, and says so over the nearest only with nothing else to take', () => {
    const rig = amongDrops({ near: 10.5, next: 11, trophy: 12, last: 14 }, { trophy: TROPHY });
    const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ bag })));
    pressG(rig);
    const time = tickUntil(rig, 0, 2000, () => pickUps(rig).length === 1);
    pressG(rig);
    tickUntil(rig, time, time + 3000, () => false);
    expect([pickUps(rig), rig.controller.chatHistory]).toEqual([['near', 'trophy'], []]);

    pressG(rig);
    expect(rig.shown.filter(([name]) => name === 'showRefusal')).toEqual([['showRefusal', { kind: 'bagFull', lootId: 'next' }]]);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'bagFull' }]);
  });

  it('counts the room its queued stacks will take', () => {
    const fireworks = (count: number): LootContentsMessage => ({ kind: 'item', baseId: 'fireworks', tier: 1, rarity: 'common', count });
    const rig = amongDrops({ two: 13, three: 14, coins: 15 }, { two: fireworks(2), three: fireworks(3), coins: { kind: 'coins', amount: 40 } });
    const caps = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 }, (_, index) => item('cap', `cap-${index}`));
    rig.controller.dispatch(inventoryFrame(carrying({ bag: [{ ...item('fireworks'), count: 16 }, ...caps] })));
    pressG(rig);
    pressG(rig);
    tickUntil(rig, 0, 6000, () => false);
    expect(pickUps(rig)).toEqual(['two', 'coins']);
  });

  it('never takes coins lying for anyone, though they lie nearest', () => {
    const rig = amongDrops({ own: 13 }, { own: { kind: 'coins', amount: 5 } });
    rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'thrown', x: 10.5, z: 10, contents: { kind: 'coins', amount: 40 }, shared: true } });
    pressG(rig);
    pressG(rig);
    tickUntil(rig, 0, 4000, () => false);
    expect(pickUps(rig)).toEqual(['own']);
  });

  it('lets a leap under way run on, and walks on to the drop after it', () => {
    const rig = amongDrops({ far: 14 });
    pressG(rig);
    const time = tickUntil(rig, 0, 200, () => false);
    rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
    rig.session.runTick(time);
    expect(rig.session.predictor.walk?.kind).toBe('leap');
    tickUntil(rig, time + 50, time + 6000, () => pickUps(rig).length > 0);
    expect(pickUps(rig)).toEqual(['far']);
  });

  it('rings a new head of its own while a leap holds the walk to it back, until that walk starts', () => {
    const rig = amongDrops({ near: 13, far: 16 }, { near: TROPHY, far: TROPHY });
    pressG(rig);
    pressG(rig);
    const time = tickUntil(rig, 0, 200, () => false);
    expect([rig.pickupQueues.at(-1), rig.pickupHeadMarks.at(-1)]).toEqual([['near', 'far'], true]);
    rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
    rig.session.runTick(time);

    rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'near' } });
    rig.session.runTick(time + 50);
    expect([rig.session.predictor.walk?.kind, rig.pickupQueues.at(-1), rig.pickupHeadMarks.at(-1)]).toEqual(['leap', ['far'], false]);

    tickUntil(rig, time + 100, time + 3000, () => rig.session.predictor.walk?.kind === 'path');
    expect([rig.pickupQueues.at(-1), rig.pickupHeadMarks.at(-1)]).toEqual([['far'], true]);
  });

  it('passes over a drop its walk cannot reach for the next', () => {
    const rig = amongDrops({ blocked: 13, trophy: 6 }, { trophy: TROPHY });
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', radius: 1.5, x: 13, z: 10 }));
    pressG(rig);
    pressG(rig);
    tickUntil(rig, 0, 10_000, () => pickUps(rig).length > 0);
    expect(pickUps(rig)).toEqual(['trophy']);
  });

  it.each<[string, (rig: Rig) => void]>([
    [
      'a press on another drop',
      (rig) => {
        rig.session.takeMovement('press');
        rig.session.pressLoot('west');
      },
    ],
    ['Escape at the walk step', (rig) => expect(rig.session.stopWalk()).toBe(true)],
    [
      'a fall',
      (rig) => {
        rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
        rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'hurt' } });
      },
    ],
    [
      'a new space',
      (rig) => {
        rig.controller.dispatch(enterSpaceFrame());
        rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
        rig.controller.dispatch(entityFrame());
        for (const [lootId, x] of [
          ['plus4', 14],
          ['plus6', 16],
        ] as const)
          rig.controller.dispatch({ tag: 'loot', payload: { lootId, x, z: 10, contents: ITEM } });
      },
    ],
  ])('empties the queue on %s', (_label, end) => {
    const rig = amongDrops({ plus4: 14, plus6: 16, west: 6 });
    pressG(rig);
    pressG(rig);
    const time = tickUntil(rig, 0, 200, () => false);
    end(rig);
    tickUntil(rig, time, time + 6000, () => false);
    expect(pickUps(rig).filter((lootId) => lootId !== 'west')).toEqual([]);
  });

  it('empties the queue on a Shift press that only lines a nightmare up, which walks nowhere', () => {
    const rig = amongDrops({ plus4: 14, plus6: 16 });
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 16 }));
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 10, z: 4 }));
    rig.session.selectEntity('monster:1');
    pressG(rig);
    const time = tickUntil(rig, 0, 200, () => false);

    rig.session.takeMovement('press');
    rig.session.queueEntity('monster:2');

    expect([rig.session.queue, rig.session.predictor.walk]).toEqual([['monster:2'], undefined]);
    tickUntil(rig, time, time + 4000, () => false);
    expect(pickUps(rig)).toEqual([]);
  });

  it('empties the queue on a press on a fixture the player can use from where they stand', () => {
    const board = { id: 'board-1', modelId: 'box', x: 10.5, z: 11.5, yaw: 0, elevation: 0 };
    const rig = amongDrops({ west: 6, further: 4 }, {}, { placements: [board], fixtures: [{ id: 'fixture-1', placement: 'board-1', service: 'bountyBoard' }] });
    pressG(rig);
    const time = tickUntil(rig, 0, 200, () => false);

    rig.session.takeMovement('press');
    rig.session.pressFixture('fixture:Meadow/fixture-1');

    expect(rig.sent.filter((message) => message.tag === 'interact')).toEqual([{ tag: 'interact', payload: { carrierId: 'fixture:Meadow/fixture-1' } }]);
    expect(rig.session.predictor.walk).toBeUndefined();
    tickUntil(rig, time, time + 4000, () => false);
    expect(pickUps(rig)).toEqual([]);
  });
});

describe('Follow', () => {
  const BREN = 'bren';
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  const follows = (rig: Rig): SomnioMessage[] => rig.sent.filter((message) => message.tag === 'follow');
  const moveBren = (rig: Rig, time: number, to: Point, gait: 'walk' | 'jog' | 'run' = 'jog'): void => {
    rig.now = time;
    rig.controller.dispatch({ tag: 'moves', payload: { moves: [{ id: BREN, ...to, facing: 0, gait }] } });
  };
  /** Follow from the emote wheel, as the shell does it: it takes the player's movement for Follow, then starts it on the target. */
  const follow = (rig: Rig): void => {
    rig.session.takeMovement('follow');
    rig.session.startFollow();
  };

  /** A player at (10, 10) with full pools in a meadow with `sector` in it, Bren standing at `bren` facing `facing`, and Bren targeted. */
  function withBren(bren: Point = { x: 4, z: 10 }, facing = 0, sector: Partial<Sector> = {}): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, sector)));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: BREN, kind: 'player', name: 'Bren', ...bren, facing }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.selectEntity(BREN);
    return rig;
  }

  it('starts on the dreamer targeted, saying so, and walks to the point behind the way they face', () => {
    const rig = withBren();
    follow(rig);
    expect(follows(rig)).toEqual([{ tag: 'follow', payload: { on: true, leaderId: BREN } }]);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'following', name: 'Bren' }]);
    expect(rig.pressMarks).toEqual([]);

    tickUntil(rig, 0, 6000, () => false);
    expect(distance(at(rig), { x: 4, z: 8.5 })).toBeLessThanOrEqual(0.5);
    expect(rig.pressMarks).toEqual([]);
  });

  it('walks round a leader facing them to the point behind', () => {
    const rig = withBren({ x: 4, z: 10 }, 90);
    follow(rig);
    tickUntil(rig, 0, 8000, () => false);
    expect(distance(at(rig), { x: 2.5, z: 10 })).toBeLessThanOrEqual(0.5);
  });

  it('keeps behind a leader along the way they last travelled, round a corner and once they stop', () => {
    const rig = withBren();
    follow(rig);
    let time = tickUntil(rig, 0, 3000, () => false);
    moveBren(rig, time, { x: 4, z: 7 });
    time = tickUntil(rig, time, time + 3000, () => false);
    moveBren(rig, time, { x: 8, z: 7 });
    tickUntil(rig, time, time + 4000, () => false);
    expect(distance(at(rig), { x: 6.5, z: 7 })).toBeLessThanOrEqual(0.5);
  });

  it("runs while the leader runs, whatever the follower's own Walk says, and walks while the leader walks", () => {
    const rig = withBren();
    rig.session.toggleWalk();
    follow(rig);
    let time = tickUntil(rig, 0, 200, () => false);
    moveBren(rig, time, { x: 4, z: 6 }, 'run');
    time = tickUntil(rig, time, time + 200, () => false);
    expect(rig.gaits.filter(({ id }) => id === 'self').at(-1)).toEqual({ id: 'self', gait: 'run' });

    moveBren(rig, time, { x: 4, z: 2 }, 'walk');
    tickUntil(rig, time, time + 200, () => false);
    expect(rig.gaits.filter(({ id }) => id === 'self').at(-1)).toEqual({ id: 'self', gait: 'walk' });
  });

  /** A meadow whose door at (10, 12) leads to the hall, with Bren standing north of it facing north, the point behind him inside its trigger. */
  const meadow = outdoorSector('Meadow', { x: 0, z: 0 }, makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' }));
  const hall = interiorSector('Hall', makeDoor('entry', { x: 5, z: 6 }, { sector: 'Meadow', door: 'exit' }));
  const doorsAsked = (rig: Rig): SomnioMessage[] => rig.sent.filter((message) => message.tag === 'useDoor');

  function besideTheDoor(): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(meadow));
    rig.controller.dispatch(entityFrame({ x: 9, z: 9 }));
    rig.controller.dispatch(entityFrame({ id: BREN, kind: 'player', name: 'Bren', x: 10.5, z: 10.4, facing: 180 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.selectEntity(BREN);
    follow(rig);
    return rig;
  }

  it('takes no door it only stands in behind the leader, and the door the leader took once they take it, following on through it', () => {
    const rig = besideTheDoor();
    let time = tickUntil(rig, 0, 4000, () => false);
    expect(doorContains(rig.controller.world!.doors[0]!.resolved, at(rig), 0)).toBe(true);
    expect(doorsAsked(rig)).toEqual([]);

    rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } });
    time = tickUntil(rig, time, time + 3000, () => doorsAsked(rig).length > 0);
    expect(doorsAsked(rig)).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } }]);

    rig.now = time;
    rig.controller.dispatch(enterSpaceFrame('Hall'));
    rig.controller.dispatch(sectorFrame(hall));
    rig.controller.dispatch(entityFrame({ x: 5, z: 5.2, facing: 180 }));
    time = tickUntil(rig, time, time + 1000, () => false);
    rig.controller.dispatch(entityFrame({ id: BREN, kind: 'player', name: 'Bren', x: 5, z: 3, facing: 180 }));
    rig.now = time + 5000;
    tickUntil(rig, time, time + 5000, () => false);

    expect(follows(rig)).toEqual([{ tag: 'follow', payload: { on: true, leaderId: BREN } }]);
    expect(rig.controller.chatHistory).toEqual([{ kind: 'following', name: 'Bren' }]);
    expect(distance(at(rig), { x: 5, z: 4.5 })).toBeLessThanOrEqual(0.5);
    expect(doorsAsked(rig)).toHaveLength(1);
  });

  it.each<[string, (rig: Rig, time: number) => number]>([
    ['walks out of view', (rig, time) => (rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: false } }), time)],
    [
      'is not in view 3 s after the follower came through their door',
      (rig, time) => {
        rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } });
        const asked = tickUntil(rig, time, time + 3000, () => doorsAsked(rig).length > 0);
        rig.now = asked;
        rig.controller.dispatch(enterSpaceFrame('Hall'));
        rig.controller.dispatch(sectorFrame(hall));
        rig.controller.dispatch(entityFrame({ x: 5, z: 5.2, facing: 180 }));
        rig.now = asked + 2900;
        rig.session.runTick(asked + 2900);
        expect(follows(rig)).toHaveLength(1);
        rig.now = asked + 3000;
        return asked + 3000;
      },
    ],
    [
      'took a door the server refused the follower',
      (rig, time) => {
        rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } });
        const asked = tickUntil(rig, time, time + 3000, () => doorsAsked(rig).length > 0);
        rig.controller.dispatch({ tag: 'doorRefused', payload: { sector: 'Meadow', doorId: 'exit' } });
        return asked;
      },
    ],
    [
      'took a door an overlay kept the follower from for 5 s',
      (rig, time) => {
        rig.controller.presentedOverlay = { kind: 'gameMenu' };
        rig.now = time;
        rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } });
        rig.now = time + 4900;
        rig.session.runTick(time + 4900);
        expect(follows(rig)).toHaveLength(1);
        rig.now = time + 5000;
        expect(doorsAsked(rig)).toEqual([]);
        return time + 5000;
      },
    ],
  ])('ends, saying the leader was lost, when the leader %s', (_label, lose) => {
    const rig = besideTheDoor();
    const time = lose(
      rig,
      tickUntil(rig, 0, 4000, () => false),
    );
    rig.session.runTick(time);
    expect(follows(rig)).toEqual([
      { tag: 'follow', payload: { on: true, leaderId: BREN } },
      { tag: 'follow', payload: { on: false } },
    ]);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'lostSightOf', name: 'Bren' });
  });

  it('ends with no line of its own when the leader leaves the game in view', () => {
    const rig = withBren();
    follow(rig);
    rig.controller.dispatch({ tag: 'leave', payload: { entityId: BREN, leftGame: true } });
    tickUntil(rig, 0, 4000, () => false);
    expect(follows(rig).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'following', name: 'Bren' },
      { kind: 'left', playerName: 'Bren' },
    ]);
  });

  it.each<[string, (rig: Rig) => void]>([
    ['a press', (rig) => rig.session.takeMovement('press')],
    ['a typed move', (rig) => rig.session.submitChat('/push')],
    ['Escape at the walk step, the follower standing still', (rig) => expect(rig.session.stopWalk()).toBe(true)],
  ])('ends on %s, saying the follower stopped', (_label, end) => {
    const rig = withBren();
    follow(rig);
    const time = tickUntil(rig, 0, 6000, () => false);
    end(rig);
    tickUntil(rig, time, time + 1000, () => false);
    expect(follows(rig).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'stoppedFollowing', name: 'Bren' });
    expect(rig.session.target).toBe(BREN);
  });

  it('goes on through a right press, the facing freed, and the target changed', () => {
    const rig = withBren();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 16, z: 16 }));
    follow(rig);
    rig.session.toggleGazeLock();
    rig.session.selectEntity('monster:1');
    tickUntil(rig, 0, 6000, () => false);
    expect(follows(rig)).toHaveLength(1);
    expect(distance(at(rig), { x: 4, z: 8.5 })).toBeLessThanOrEqual(0.5);
  });

  it('ends silently on a fall, and is forgotten on a teardown without a word', () => {
    const rig = withBren();
    follow(rig);
    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
    expect(follows(rig).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
    expect(rig.controller.chatHistory.map(({ kind }) => kind)).toEqual(['following', 'fell']);

    const again = withBren();
    follow(again);
    again.controller.onTeardown?.();
    expect(follows(again)).toHaveLength(1);
    again.controller.dispatch(enterSpaceFrame());
    again.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    again.controller.dispatch(entityFrame());
    // Past the 3 s a follower waits for a leader out of view, which a follow kept through the teardown would end as lost.
    again.now = 4000;
    tickUntil(again, 0, 4000, () => false);
    expect(follows(again)).toHaveLength(1);
    expect(again.controller.chatHistory).toEqual([{ kind: 'following', name: 'Bren' }]);
  });

  it('leaves the follow and Walk behind with the dreamer as the player leaves the game and plays another', () => {
    const rig = withBren();
    follow(rig);
    rig.session.toggleWalk();
    rig.controller.leaveGame();
    rig.controller.dispatch({ tag: 'characters', payload: { characters: [] } });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    // Past the 3 s a follower waits for a leader out of view, which a follow kept would end as lost.
    rig.now = 4000;
    tickUntil(rig, 0, 4000, () => false);
    expect([follows(rig).length, rig.session.walking, rig.controller.chatHistory]).toEqual([1, false, []]);
  });

  it("forgets on a teardown its own follow's cooldown and who follows the player, taking the next join's cooldowns", () => {
    const rig = withBren();
    rig.controller.dispatch(entityFrame({ id: 'mira', kind: 'player', name: 'Mira', x: 4, z: 12 }));
    follow(rig);
    rig.controller.dispatch({ tag: 'followed', payload: { name: 'Mira', on: true } });
    rig.controller.onTeardown?.();
    rig.now = 1000;
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch(entityFrame({ id: 'mira', kind: 'player', name: 'Mira', x: 4, z: 12 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.session.selectEntity('mira');
    expect(rig.session.moveStates().follow).toEqual({ refusal: undefined, readyAtMs: undefined });

    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { followSeconds: 2 } } });
    expect(rig.session.moveStates().follow).toEqual({ refusal: 'cooldown', readyAtMs: 3000 });
  });

  it('ends its own follow, saying so, when the leader it follows comes to follow the player', () => {
    const rig = withBren();
    follow(rig);
    rig.controller.dispatch({ tag: 'followed', payload: { name: 'Bren', on: true } });
    expect(follows(rig).at(-1)).toEqual({ tag: 'follow', payload: { on: false } });
    expect(rig.controller.chatHistory).toEqual([
      { kind: 'following', name: 'Bren' },
      { kind: 'followsYou', name: 'Bren' },
      { kind: 'stoppedFollowing', name: 'Bren' },
    ]);
  });

  it('walks again behind a standing leader once a correction ends the walk there', () => {
    const rig = withBren();
    follow(rig);
    const time = tickUntil(rig, 0, 3000, () => at(rig).x < 8);
    rig.controller.dispatch({ tag: 'correction', payload: { x: 10, z: 10 } });
    expect(rig.session.predictor.walk).toBeUndefined();
    rig.session.runTick(time);
    expect(rig.session.predictor.walk?.kind).toBe('path');
    tickUntil(rig, time + 50, time + 6000, () => false);
    expect(distance(at(rig), { x: 4, z: 8.5 })).toBeLessThanOrEqual(0.5);
  });

  it('lets a leap under way run on, and follows on after it', () => {
    const rig = withBren();
    follow(rig);
    const time = tickUntil(rig, 0, 200, () => false);
    rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
    rig.session.runTick(time);
    expect(rig.session.predictor.walk?.kind).toBe('leap');
    tickUntil(rig, time + 50, time + 8000, () => false);
    expect(distance(at(rig), { x: 4, z: 8.5 })).toBeLessThanOrEqual(0.5);
  });

  it(`starts again only ${FOLLOW_COOLDOWN_SECONDS} s after the last start`, () => {
    const rig = withBren();
    follow(rig);
    rig.session.takeMovement('press');
    rig.now = FOLLOW_COOLDOWN_SECONDS * 1000 - 1;
    follow(rig);
    expect(follows(rig)).toHaveLength(2);
    rig.now = FOLLOW_COOLDOWN_SECONDS * 1000;
    follow(rig);
    expect(follows(rig).at(-1)).toEqual({ tag: 'follow', payload: { on: true, leaderId: BREN } });
  });

  it.each(['/follow', '/folgen'])('toggles on %s, the toggle off long after the start sending one stop and no new start', (command) => {
    const rig = withBren();
    expect(rig.session.submitChat(command)).toBe(true);
    rig.now = FOLLOW_COOLDOWN_SECONDS * 1000 + 1000;
    rig.session.submitChat(command);
    expect(follows(rig)).toEqual([
      { tag: 'follow', payload: { on: true, leaderId: BREN } },
      { tag: 'follow', payload: { on: false } },
    ]);
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'stoppedFollowing', name: 'Bren' });
  });

  it('follows no dreamer who follows the player, until they stop', () => {
    const rig = withBren();
    rig.controller.dispatch({ tag: 'followed', payload: { name: 'Bren', on: true } });
    rig.session.submitChat('/follow');
    expect(follows(rig)).toEqual([]);

    rig.controller.dispatch({ tag: 'followed', payload: { name: 'Bren', on: false } });
    rig.session.submitChat('/follow');
    expect(follows(rig)).toEqual([{ tag: 'follow', payload: { on: true, leaderId: BREN } }]);
  });

  it("holds Follow back for the seconds a join's cooldowns give, and for a start's own through a later frame in the space", () => {
    const rig = withBren();
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { followSeconds: 3 } } });
    expect(rig.session.moveStates().follow).toEqual({ refusal: 'cooldown', readyAtMs: 3000 });

    rig.now = 3000;
    follow(rig);
    rig.session.stopFollowing();
    rig.controller.dispatch({ tag: 'cooldowns', payload: { globalSeconds: 1, cooldowns: [] } });
    expect(rig.session.moveStates().follow).toEqual({ refusal: 'cooldown', readyAtMs: 3000 + FOLLOW_COOLDOWN_SECONDS * 1000 });
  });

  it('takes the next nightmare queued as the target falls, engaging it but walking nowhere toward it', () => {
    const rig = withBren();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 16, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 10, z: 16 }));
    follow(rig);
    rig.session.selectEntity('monster:1');
    rig.session.queueEntity('monster:2');
    const time = tickUntil(rig, 0, 6000, () => false);

    rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'monster:1', condition: 'fallen' } });
    tickUntil(rig, time, time + 2000, () => false);

    expect([rig.session.target, rig.session.engaged]).toEqual(['monster:2', true]);
    expect(distance(at(rig), { x: 4, z: 8.5 })).toBeLessThanOrEqual(0.5);
    expect(follows(rig)).toHaveLength(1);
  });

  it('fights back as a nightmare strikes a follower standing behind the leader they target, and follows on as the leader walks', () => {
    const rig = withBren();
    rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 4, z: 7.5 }));
    follow(rig);
    const time = tickUntil(rig, 0, 6000, () => false);
    expect(rig.session.predictor.walk).toBeUndefined();

    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: 'monster:1', targetId: 'self', hit: true } });
    expect([rig.session.target, rig.session.engaged, rig.session.gazeLocked]).toEqual(['monster:1', true, true]);

    moveBren(rig, time, { x: 4, z: 13 });
    tickUntil(rig, time, time + 4000, () => false);
    expect(distance(at(rig), { x: 4, z: 11.5 })).toBeLessThanOrEqual(0.5);
    expect(follows(rig)).toHaveLength(1);
  });

  it('searches no more for a point behind a standing leader that lies in a wall', () => {
    const rig = withBren({ x: 4, z: 10 }, 0, { blockers: [{ id: 'wall', x: 2.5, z: 8, width: 3, depth: 1, yaw: 0 }] });
    const world = rig.controller.world!;
    const findPath = world.findPath.bind(world);
    let searches = 0;
    world.findPath = (...search) => {
      searches += 1;
      return findPath(...search);
    };
    follow(rig);
    const time = tickUntil(rig, 0, 4000, () => false);
    const searched = searches;
    tickUntil(rig, time, time + 4000, () => false);
    expect(searched).toBeGreaterThan(0);
    expect(searches).toBe(searched);
  });

  it.each<[string, SomnioMessage]>([
    ['a correction', { tag: 'correction', payload: { x: 6, z: 12 } }],
    ['a placement', { tag: 'placed', payload: { x: 6, z: 12, facing: 0, placementRevision: 1 } }],
  ])('walks again behind a standing leader whose point lies in a wall once %s moves the player', (_label, moved) => {
    const rig = withBren({ x: 4, z: 10 }, 0, { blockers: [{ id: 'wall', x: 2.5, z: 8, width: 3, depth: 1, yaw: 0 }] });
    follow(rig);
    const time = tickUntil(rig, 0, 4000, () => false);
    expect(rig.session.predictor.walk).toBeUndefined();

    rig.controller.dispatch(moved);
    rig.session.runTick(time);
    expect(rig.session.predictor.walk?.kind).toBe('path');
  });
});

describe('autorun', () => {
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  /** T, as the shell does it: it takes the player's movement for autorun, then aims it. */
  const pressT = (rig: Rig, aim: Point | undefined): void => {
    rig.session.takeMovement('autorun');
    rig.session.startAutorun(aim);
  };

  it('walks on along the heading toward the aim, aimed again by each press', () => {
    const rig = meadowOfBodies();
    pressT(rig, { x: 10, z: 20 });
    let time = tickUntil(rig, 0, 1000, () => false);
    expect(at(rig).x).toBeCloseTo(10, 9);
    expect(at(rig).z).toBeGreaterThan(11.5);
    expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: 0 });

    const from = { ...at(rig) };
    pressT(rig, { x: from.x + 10, z: from.z });
    time = tickUntil(rig, time, time + 500, () => false);
    expect(at(rig).z).toBeCloseTo(from.z, 9);
    expect(at(rig).x).toBeGreaterThan(from.x + 0.5);
    rig.session.faceCursorAt({ x: 0, z: 0 });
    tickUntil(rig, time, time + 200, () => false);
    expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: 90 });
  });

  it('aims ahead of the facing with no aim or one beside the player', () => {
    const rig = meadowOfBodies();
    rig.controller.entities.get('self')!.facing = 90;
    pressT(rig, { x: 10, z: 11.4 });
    expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: 90 });
    pressT(rig, undefined);
    expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: 90 });
  });

  it('runs or walks by Walk', () => {
    const rig = meadowOfBodies();
    pressT(rig, { x: 10, z: 20 });
    const time = tickUntil(rig, 0, 100, () => false);
    expect(rig.gaits.filter(({ id }) => id === 'self').at(-1)).toEqual({ id: 'self', gait: 'run' });
    rig.session.toggleWalk();
    tickUntil(rig, time, time + 100, () => false);
    expect(rig.gaits.filter(({ id }) => id === 'self').at(-1)).toEqual({ id: 'self', gait: 'jog' });
  });

  it('runs on after a press held on the ground lets go of it, and through the chat taking the keyboard', () => {
    const rig = meadowOfBodies();
    rig.session.takeMovement('press');
    rig.session.pressGround({ x: 10, z: 4 }, 0);
    const time = tickUntil(rig, 0, 300, () => false);
    expect(rig.session.predictor.walk?.kind).toBe('steer');

    pressT(rig, { x: 10, z: 20 });
    rig.session.release({ x: 10, z: 4 });
    rig.controller.setChatInputFocused(true);
    const from = at(rig).z;
    tickUntil(rig, time, time + 1000, () => false);
    expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: 0 });
    expect(at(rig).z).toBeGreaterThan(from + 1.5);
  });

  it.each<[string, (rig: Rig) => void]>([
    [
      'a press on the ground',
      (rig) => {
        rig.session.takeMovement('press');
        tapGround(rig, { x: 4, z: 4 });
      },
    ],
    [
      'a Shift press that only lines a nightmare up',
      (rig) => {
        rig.session.takeMovement('press');
        rig.session.queueEntity('monster:2');
      },
    ],
    [
      'the pickup key',
      (rig) => {
        rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'loot-1', x: 14, z: 4, contents: { kind: 'trophy', monsterKind: 'ghost' } } });
        rig.session.takeMovement('pickup');
        rig.session.queuePickup();
      },
    ],
    [
      'Follow',
      (rig) => {
        rig.session.selectEntity('bren');
        rig.session.takeMovement('follow');
        rig.session.startFollow();
      },
    ],
    ['Escape at the walk step', (rig) => expect(rig.session.stopWalk()).toBe(true)],
    ['a fall', (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } })],
  ])('ends on %s', (_label, end) => {
    const rig = meadowOfBodies();
    rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 4, z: 4 }));
    rig.session.selectEntity('monster:1');
    pressT(rig, { x: 10, z: 20 });
    const time = tickUntil(rig, 0, 200, () => false);
    end(rig);
    tickUntil(rig, time, time + 100, () => false);
    expect(rig.session.predictor.walk?.kind).not.toBe('autorun');
  });

  it('ends taking a door it heads through', () => {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, makeDoor('exit', { x: 10, z: 12 }, { sector: 'Hall', door: 'entry' }))));
    rig.controller.dispatch(entityFrame({ x: 10, z: 10 }));
    pressT(rig, { x: 10, z: 20 });
    tickUntil(rig, 0, 2000, () => rig.session.predictor.walk === undefined);
    expect(rig.sent.filter((message) => message.tag === 'useDoor')).toEqual([{ tag: 'useDoor', payload: { sector: 'Meadow', doorId: 'exit' } }]);
  });
});

describe('the stick', () => {
  const EAST = 90;
  const GHOST = 'monster:1';
  const OTHER = 'monster:2';
  const GUARD = 'npc:Meadow/guard';
  const TROPHY = { kind: 'trophy', monsterKind: 'ghost' } as const;
  type StickState = 'held' | 'locked';
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;
  const sentBeyondMoves = (rig: Rig): SomnioMessage[] => rig.sent.filter(({ tag }) => tag !== 'move');
  const drop = (rig: Rig, lootId: string, x: number, z = 10): void => rig.controller.dispatch({ tag: 'loot', payload: { lootId, x, z, contents: TROPHY } });

  /**
   * A Fighter on a phone at (4, 10) with full pools, in a meadow with `sector` in it, a nightmare 2.5 m
   * north of them and another further north-east, an NPC and Bren to the south.
   */
  function onPhone(sector: Partial<Sector> = {}): Rig {
    const rig = makeRig({ coarsePointer: true });
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, sector)));
    rig.controller.dispatch(entityFrame({ x: 4, z: 10 }));
    rig.controller.dispatch(entityFrame({ id: GHOST, kind: 'monster', name: 'Ghost', x: 4, z: 7.5 }));
    rig.controller.dispatch(entityFrame({ id: OTHER, kind: 'monster', name: 'Ghost', x: 8, z: 5 }));
    rig.controller.dispatch(entityFrame({ id: GUARD, kind: 'npc', name: 'Guard', x: 8, z: 15 }));
    rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 4, z: 15 }));
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    rig.controller.dispatch(FIGHTER_KIT);
    return rig;
  }

  /** Ticks every 50 ms, the session's clock with them, and answers the time after the last. */
  const ticks = (rig: Rig, fromMs: number, toMs: number): number => {
    let time = fromMs;
    for (; time <= toMs; time += 50) {
      rig.now = time;
      rig.session.runTick(time);
    }
    return time;
  };

  /** The stick pushed east at a run for 0.2 s, and held on or let go to walk on by itself. */
  function pushedEast(state: StickState, rig = onPhone()): { rig: Rig; time: number } {
    rig.session.pushStick(EAST, 'run');
    const time = ticks(rig, 0, 200);
    if (state === 'locked') rig.session.liftStick(true);
    rig.sent.length = 0;
    return { rig, time };
  }

  /** The stick's walk goes on over the next 0.3 s: due east, at a run. */
  function walksOn({ rig, time }: { rig: Rig; time: number }): number {
    const from = { ...at(rig) };
    const end = ticks(rig, time, time + 300);
    expect(at(rig).z).toBeCloseTo(from.z, 6);
    expect(at(rig).x).toBeGreaterThan(from.x + 0.3);
    expect(rig.gaits.filter(({ id }) => id === 'self').at(-1)).toEqual({ id: 'self', gait: 'run' });
    return end;
  }

  it('walks where it points at the gait of the push, turned by each move of it, until it lifts', () => {
    const rig = onPhone();
    rig.session.pushStick(EAST, 'jog');
    let time = ticks(rig, 0, 1000);
    expect(at(rig).z).toBeCloseTo(10, 6);
    expect(at(rig).x - 4).toBeCloseTo(gaitMetersPerSecond('jog'), 6);

    const from = { ...at(rig) };
    rig.session.pushStick(0, 'run');
    time = ticks(rig, time, time + 450);
    expect(at(rig).x).toBeCloseTo(from.x, 6);
    expect(at(rig).z - from.z).toBeCloseTo(gaitMetersPerSecond('run') / 2, 6);

    rig.session.liftStick(false);
    const stood = { ...at(rig) };
    ticks(rig, time, time + 300);
    expect(at(rig)).toEqual(stood);
  });

  describe.each<StickState>(['held', 'locked'])('%s', (state) => {
    it.each<[string, (rig: Rig, time: number) => number | void, (rig: Rig) => void]>([
      [
        'slot 1',
        (rig) => {
          rig.session.selectEntity(GHOST);
          rig.session.takeMovementToAct();
          rig.session.toggleEngage();
        },
        (rig) => expect(rig.session.engaged).toBe(true),
      ],
      [
        'an ability',
        (rig) => {
          rig.session.takeMovementToAct();
          rig.session.useAbility('brace');
        },
        (rig) => expect(sentBeyondMoves(rig)).toEqual([{ tag: 'useAbility', payload: { abilityId: 'brace' } }]),
      ],
      ['next target', (rig) => rig.session.cycleTarget(1, undefined, () => true), (rig) => expect(rig.session.engaged).toBe(true)],
      [
        'a tap on a nightmare',
        (rig, time) => {
          rig.session.holdEntity(GHOST, time);
          rig.session.release(undefined);
        },
        (rig) => expect([rig.session.target, rig.session.engaged]).toEqual([GHOST, true]),
      ],
      [
        'a tap on a dreamer',
        (rig, time) => {
          rig.session.holdEntity('bren', time);
          rig.session.release(undefined);
        },
        (rig) => expect(rig.session.target).toBe('bren'),
      ],
      [
        'a tap that lines a nightmare up',
        (rig, time) => {
          rig.session.selectEntity(GHOST);
          rig.session.toggleEngage();
          rig.session.holdEntity(OTHER, time);
          rig.session.release(undefined);
        },
        (rig) => expect([rig.session.target, rig.session.queue]).toEqual([GHOST, [OTHER]]),
      ],
      [
        'a finger resting on a body past its time before it lifts',
        (rig, time) => {
          rig.session.holdEntity(OTHER, time);
          const end = ticks(rig, time, time + FINGER_HOLD_MS);
          expect(rig.session.target).toBe(OTHER);
          rig.session.release(undefined);
          return end;
        },
        (rig) => expect([rig.session.target, rig.session.engaged]).toEqual([OTHER, false]),
      ],
      [
        'a finger lifted from a body it rested on past its time with no frame since',
        (rig, time) => {
          rig.session.holdEntity(OTHER, time - FINGER_HOLD_MS - 50);
          rig.session.release(undefined);
        },
        (rig) => expect([rig.session.target, rig.session.engaged]).toEqual([OTHER, false]),
      ],
      [
        'the nightmare queued behind a target driven off',
        (rig) => {
          rig.session.selectEntity(GHOST);
          rig.session.queueEntity(OTHER);
          rig.controller.dispatch({ tag: 'condition', payload: { entityId: GHOST, condition: 'fallen' } });
        },
        (rig) => expect([rig.session.target, rig.session.engaged]).toEqual([OTHER, true]),
      ],
      ['the chat taking the keyboard', (rig) => rig.controller.setChatInputFocused(true), () => {}],
      [
        'a pinch begun beside it',
        (rig, time) => {
          rig.session.holdGround({ x: 4, z: 14 }, time);
          rig.session.letGo();
        },
        () => {},
      ],
    ])('walks on through %s', (_label, act, did) => {
      const { rig, time } = pushedEast(state);
      const end = act(rig, time) ?? time;
      did(rig);
      walksOn({ rig, time: end });
      expect(rig.session.predictor.walk?.kind).toBe(state === 'held' ? 'steer' : 'autorun');
    });

    it('walks on once a Lunge has landed', () => {
      const { rig, time } = pushedEast(state);
      rig.session.select(GHOST);
      rig.session.takeMovementToAct();
      rig.session.useAbility('lunge');
      rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'lunge', targetId: GHOST } });
      ticks(rig, time, time);
      expect(rig.session.predictor.walk?.kind).toBe('leap');
      const landed = tickUntil(rig, time + 50, time + 2000, () => rig.session.predictor.walk?.kind !== 'leap');
      expect(at(rig).z).toBeLessThan(9);
      walksOn({ rig, time: landed });
    });

    it('waits out a channel begun meanwhile, whichever way the thumb moves, and then walks on', () => {
      const rig = onPhone();
      rig.controller.dispatch(MOONSTONE_IN_HAND);
      rig.controller.dispatch(HEALER_KIT);
      const { time } = pushedEast(state, rig);
      rig.session.selectEntity('bren');
      rig.session.takeMovementToAct();
      rig.session.useAbility('deep-mend');
      rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
      const still = { ...at(rig) };
      if (state === 'held') rig.session.pushStick(EAST + 40, 'run');
      let end = ticks(rig, time, time + 700);
      if (state === 'held') rig.session.pushStick(EAST, 'run');
      end = ticks(rig, end, end + 700);
      expect(at(rig)).toEqual(still);

      rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'done' } });
      walksOn({ rig, time: end });
    });

    it('backs away from the nightmare the facing is held on at half pace', () => {
      const { rig, time } = pushedEast(state);
      rig.controller.dispatch(entityFrame({ id: 'monster:3', kind: 'monster', name: 'Ghost', x: 1, z: 10 }));
      const from = at(rig).x;
      const freed = ticks(rig, time, time + 450);
      const full = at(rig).x - from;
      rig.session.selectEntity('monster:3');
      ticks(rig, freed, freed + 450);
      expect(at(rig).x - from - full).toBeCloseTo(full / 2, 6);
    });
  });

  /** What asks to walk somewhere, or to stand still for a pose or a move, with what it does once it has the player's movement. */
  const TAKERS: [string, (rig: Rig, time: number) => number | void, (rig: Rig) => void][] = [
    [
      'a tap on the ground',
      (rig, time) => {
        rig.session.holdGround({ x: 6, z: 14 }, time);
        rig.session.release({ x: 6, z: 14 });
      },
      (rig) => expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 6, z: 14 } }),
    ],
    [
      'a press held on the ground',
      (rig, time) => {
        rig.session.holdGround({ x: 6, z: 14 }, time);
        return ticks(rig, time, time + HOLD_TO_STEER_MS + 50);
      },
      (rig) => expect(rig.session.predictor.walk).toEqual({ kind: 'steer', toward: { x: 6, z: 14 } }),
    ],
    [
      'a press slid over the ground',
      (rig, time) => {
        rig.session.holdGround({ x: 6, z: 14 }, time);
        rig.session.moveHold({ x: 7, z: 14 });
        rig.session.steer();
        rig.session.release({ x: 7, z: 14 });
      },
      (rig) => expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 7, z: 14 } }),
    ],
    [
      'a press slid off a body',
      (rig, time) => {
        rig.session.holdEntity(GHOST, time);
        rig.session.moveHold({ x: 6, z: 14 });
        rig.session.steer();
        rig.session.release({ x: 6, z: 14 });
      },
      (rig) => expect([rig.session.target, rig.session.predictor.walk]).toEqual([undefined, expect.objectContaining({ destination: { x: 6, z: 14 } })]),
    ],
    [
      'a tap on a townsperson',
      (rig, time) => {
        rig.session.holdEntity(GUARD, time);
        rig.session.release(undefined);
      },
      (rig) => expect([rig.session.target, rig.session.predictor.walk?.kind]).toEqual([GUARD, 'path']),
    ],
    [
      'a tap on a drop',
      (rig, time) => {
        rig.session.holdPress({ kind: 'loot', lootId: 'far' }, time);
        rig.session.release(undefined);
      },
      (rig) => expect(rig.session.predictor.walk).toMatchObject({ kind: 'path', destination: { x: 4, z: 13 } }),
    ],
    ['a pose', (rig) => void rig.session.submitChat('/sit'), (rig) => expect(sentBeyondMoves(rig)).toEqual([{ tag: 'emote', payload: { emoteId: 'sit' } }])],
    ['Follow', (rig) => void rig.session.submitChat('/follow'), (rig) => expect(rig.session.followsLeader).toBe(true)],
    ['a swap', (rig) => void rig.session.submitChat('/swap'), (rig) => expect(rig.session.predictor.walk?.kind).toBe('path')],
  ];
  /** The stick pushed among what the takers act on. */
  function amongTakers(state: StickState, label: string): { rig: Rig; time: number } {
    const { rig, time } = pushedEast(state);
    drop(rig, 'far', 4, 13);
    if (label === 'Follow' || label === 'a swap') rig.session.selectEntity('bren');
    rig.sent.length = 0;
    return { rig, time };
  }

  it.each(TAKERS)('locked gives way to %s', (label, take, taken) => {
    const { rig, time } = amongTakers('locked', label);
    const end = take(rig, time) ?? time;
    taken(rig);
    const from = at(rig).x;
    ticks(rig, end, end + 300);
    expect(rig.session.predictor.walk?.kind).not.toBe('autorun');
    // 0.3 s of the run east it has given up would be over 1 m.
    expect(at(rig).x - from).toBeLessThan(1);
  });

  it.each(TAKERS)('held lets %s do nothing', (label, take) => {
    const { rig, time } = amongTakers('held', label);
    const target = rig.session.target;
    const end = take(rig, time) ?? time;
    const after = walksOn({ rig, time: end });
    expect([rig.session.target, sentBeyondMoves(rig), rig.pressMarks]).toEqual([target, [], []]);

    rig.session.liftStick(false);
    ticks(rig, after, after + 100);
    expect(rig.session.predictor.walk).toBeUndefined();
  });

  describe('the pickup button', () => {
    const pickUps = (rig: Rig): string[] => rig.sent.flatMap((message) => (message.tag === 'pickUp' ? [message.payload.lootId] : []));
    const pickUp = (rig: Rig): void => {
      rig.session.takeMovement('pickup');
      rig.session.queuePickup();
    };

    it('takes the nearest drop of their own in reach at once while it is held, one a press, and walks on', () => {
      const { rig, time } = pushedEast('held');
      const { x } = at(rig);
      drop(rig, 'behind', x - 0.8);
      drop(rig, 'beside', x, 10.5);
      rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'shared', x, z: 10, contents: TROPHY, shared: true } });
      pickUp(rig);
      expect(pickUps(rig)).toEqual(['beside']);
      pickUp(rig);
      expect(pickUps(rig)).toEqual(['beside', 'behind']);
      walksOn({ rig, time });
      expect(rig.pickupQueues.flat()).toEqual([]);
    });

    it('takes coins from behind an item a full bag has no room for, and then says the bag is full', () => {
      const { rig } = pushedEast('held');
      const { x } = at(rig);
      const bag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => item('cap', `cap-${index}`));
      rig.controller.dispatch(inventoryFrame(carrying({ bag })));
      const contents = { cap: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'common' }, coins: { kind: 'coins', amount: 40 } } as const;
      rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'cap', x, z: 10.2, contents: contents.cap } });
      rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'coins', x, z: 10.6, contents: contents.coins } });
      pickUp(rig);
      expect([pickUps(rig), rig.controller.chatHistory]).toEqual([['coins'], []]);
      pickUp(rig);
      expect([pickUps(rig), rig.controller.chatHistory]).toEqual([['coins'], [{ kind: 'bagFull' }]]);
    });

    it('leaves a drop out of reach while it is held, queuing nothing for after it lifts', () => {
      const { rig, time } = pushedEast('held');
      drop(rig, 'far', at(rig).x, 10 + PICKUP_REACH + 0.1);
      pickUp(rig);
      const end = walksOn({ rig, time });
      rig.session.liftStick(false);
      ticks(rig, end, end + 500);
      expect([pickUps(rig), rig.session.predictor.walk]).toEqual([[], undefined]);
    });

    it('reports where the player stands before it asks for a drop that came into reach since the last report', () => {
      const rig = onPhone();
      rig.session.pushStick(EAST, 'run');
      ticks(rig, 0, 250);
      const reported = rig.sent.filter((message) => message.tag === 'move').at(-1)!.payload;
      expect(reported.x).toBeLessThan(at(rig).x);
      drop(rig, 'ahead', at(rig).x + PICKUP_REACH - 0.01);
      expect(distance(reported, rig.session.loot.get('ahead')!)).toBeGreaterThan(PICKUP_REACH);
      rig.sent.length = 0;
      pickUp(rig);
      expect(rig.sent).toEqual([
        { tag: 'move', payload: expect.objectContaining({ ...at(rig) }) },
        { tag: 'pickUp', payload: { lootId: 'ahead' } },
      ]);
    });

    it('asks for nothing while a door it walked into has yet to answer', () => {
      const rig = onPhone(makeDoor('exit', { x: 4, z: 12 }, { sector: 'Hall', door: 'entry' }));
      rig.session.pushStick(0, 'run');
      tickUntil(rig, 0, 2000, () => rig.session.predictor.doorPending);
      drop(rig, 'near', at(rig).x, at(rig).z);
      pickUp(rig);
      expect(pickUps(rig)).toEqual([]);
    });

    it('ends a locked one and walks to the drop', () => {
      const { rig, time } = pushedEast('locked');
      drop(rig, 'far', 4, 13);
      pickUp(rig);
      expect(rig.session.predictor.walk?.kind).toBe('path');
      tickUntil(rig, time, time + 5000, () => pickUps(rig).length > 0);
      expect(pickUps(rig)).toEqual(['far']);
    });
  });

  it('reads a sight a finger taps beside it, walking on', () => {
    const { rig, time } = pushedEast('held');
    const read: string[] = [];
    rig.session.onSightTapped = (sightId) => read.push(sightId);
    rig.session.holdPress({ kind: 'sight', sightId: 'post' }, time);
    rig.session.release(undefined);
    expect(read).toEqual(['post']);
    walksOn({ rig, time });
  });

  it.each<StickState>(['held', 'locked'])('is struck without the attacker becoming the target while %s', (state) => {
    const { rig, time } = pushedEast(state);
    rig.controller.dispatch({ tag: 'correction', payload: { ...at(rig) } });
    rig.controller.dispatch({ tag: 'blow', payload: { attackerId: GHOST, targetId: 'self', hit: true } });
    expect(rig.session.target).toBeUndefined();
    if (state === 'held') walksOn({ rig, time });
  });

  describe('what ends a locked one, and only holds a held one up', () => {
    it.each<[string, Partial<Sector>, (rig: Rig, time: number) => number, (rig: Rig) => void]>([
      [
        'a wall',
        { blockers: [{ id: 'wall', x: 7, z: 10, width: 1, depth: 8, yaw: 0 }] },
        (rig, time) => ticks(rig, time, time + 2500),
        (rig) => rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }))),
      ],
      [
        'a fall',
        {},
        (rig, time) => {
          rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'fallen' } });
          return ticks(rig, time, time + 200);
        },
        (rig) => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'self', condition: 'hurt' } }),
      ],
      [
        'a correction',
        {},
        (rig, time) => {
          rig.controller.dispatch({ tag: 'correction', payload: { x: 4, z: 10 } });
          return time;
        },
        () => {},
      ],
    ])('%s', (_label, sector, meet, clear) => {
      for (const state of ['held', 'locked'] as const) {
        const { rig, time } = pushedEast(state, onPhone(sector));
        const met = meet(rig, time);
        clear(rig);
        if (state === 'held') walksOn({ rig, time: met });
        else {
          const stood = { ...at(rig) };
          ticks(rig, met, met + 300);
          expect([at(rig), rig.session.predictor.walk]).toEqual([stood, undefined]);
        }
      }
    });

    it('a door', () => {
      for (const state of ['held', 'locked', 'locked on the way'] as const) {
        const rig = onPhone(makeDoor('exit', { x: 4, z: 12 }, { sector: 'Hall', door: 'entry' }));
        rig.session.pushStick(0, 'run');
        if (state === 'locked') rig.session.liftStick(true);
        const time = tickUntil(rig, 0, 2000, () => rig.session.predictor.doorPending);
        expect(rig.sent.filter(({ tag }) => tag === 'useDoor')).toHaveLength(1);
        rig.controller.dispatch(enterSpaceFrame('Hall'));
        rig.controller.dispatch(sectorFrame(interiorSector('Hall')));
        if (state === 'locked on the way') rig.session.liftStick(true);
        rig.controller.dispatch(entityFrame({ x: 3, z: 2 }));
        ticks(rig, time, time + 300);
        if (state === 'held') expect(at(rig).z).toBeGreaterThan(2.5);
        else expect(at(rig)).toEqual({ x: 3, z: 2 });
      }
    });
  });

  describe('a push that begins', () => {
    it.each<[string, (rig: Rig) => void, (rig: Rig) => boolean]>([
      ['a walk toward a body', (rig) => rig.session.pressEntity(GUARD), (rig) => rig.sent.some(({ tag }) => tag === 'interact')],
      [
        'the pickup queue',
        (rig) => {
          drop(rig, 'far', 4, 13);
          rig.session.takeMovement('pickup');
          rig.session.queuePickup();
        },
        (rig) => rig.sent.some(({ tag }) => tag === 'pickUp'),
      ],
      [
        'a follow',
        (rig) => {
          rig.session.selectEntity('bren');
          rig.session.takeMovement('follow');
          rig.session.startFollow();
        },
        (rig) => rig.session.followsLeader,
      ],
      ['a steer', (rig) => rig.session.pressGround({ x: 4, z: 14 }, -HOLD_TO_STEER_MS), () => false],
    ])('ends %s', (_label, start, goesOn) => {
      const rig = onPhone();
      start(rig);
      ticks(rig, 0, 100);
      rig.session.pushStick(EAST, 'run');
      const time = walksOn({ rig, time: 150 });
      rig.session.liftStick(false);
      ticks(rig, time, time + 2000);
      expect([goesOn(rig), rig.session.predictor.walk]).toEqual([false, undefined]);
      expect(rig.pressMarks.at(-1)?.[0]).not.toBe('show');
    });

    it('breaks a channel begun standing, and one begun before it came back into its dead zone', () => {
      const rig = onPhone();
      rig.controller.dispatch(MOONSTONE_IN_HAND);
      rig.controller.dispatch(HEALER_KIT);
      rig.session.pushStick(EAST, 'run');
      const time = ticks(rig, 0, 200);
      rig.session.selectEntity('bren');
      rig.session.takeMovementToAct();
      rig.session.useAbility('deep-mend');
      rig.controller.dispatch({ tag: 'ability', payload: { entityId: 'self', abilityId: 'deep-mend', phase: 'start', seconds: 1.5 } });
      const still = { ...at(rig) };
      rig.session.endStick();
      const end = ticks(rig, time, time + 200);
      expect(at(rig)).toEqual(still);

      rig.session.pushStick(EAST, 'run');
      walksOn({ rig, time: end });
    });

    it('leaves a press of another finger still resting on a body, which acts as it lifts', () => {
      const rig = onPhone();
      rig.session.holdEntity(GHOST, 0);
      rig.session.pushStick(EAST, 'run');
      const time = ticks(rig, 0, 100);
      rig.session.release(undefined);
      expect([rig.session.target, rig.session.engaged]).toEqual([GHOST, true]);
      walksOn({ rig, time });
    });
  });

  describe('lifted to walk on during a leap', () => {
    function lockedInLeap(): { rig: Rig; time: number } {
      const { rig, time } = pushedEast('held');
      rig.session.selectEntity(GHOST);
      rig.session.predictor.leapAt({ x: at(rig).x, z: 14, radius: 0.3 }, 2, 6);
      ticks(rig, time, time);
      rig.session.liftStick(true);
      expect(rig.session.predictor.walk?.kind).toBe('leap');
      return { rig, time: time + 50 };
    }
    const land = (rig: Rig, time: number): number => tickUntil(rig, time, time + 2000, () => rig.session.predictor.walk?.kind !== 'leap');

    it('runs on once it lands', () => {
      const { rig, time } = lockedInLeap();
      walksOn({ rig, time: land(rig, time) });
      expect(rig.session.predictor.walk).toEqual({ kind: 'autorun', heading: EAST });
    });

    it.each<[string, (rig: Rig) => void]>([
      ['Escape, which keeps the target', (rig) => expect(rig.session.stopWalk()).toBe(true)],
      ['an overlay', (rig) => rig.session.endAutorun()],
      ['a touch of the stick', (rig) => rig.session.endStick()],
    ])('stands where it lands after %s', (_label, end) => {
      const { rig, time } = lockedInLeap();
      end(rig);
      const landed = land(rig, time);
      expect(at(rig).z).toBeGreaterThan(11.5);
      const stood = { ...at(rig) };
      ticks(rig, landed, landed + 300);
      expect([at(rig), rig.session.predictor.walk, rig.session.target]).toEqual([stood, undefined, GHOST]);
    });
  });

  it('stops on Escape while locked, and is passed over by it while held', () => {
    const locked = pushedEast('locked');
    expect(locked.rig.session.stopWalk()).toBe(true);
    expect(locked.rig.session.predictor.walk).toBeUndefined();
    expect(locked.rig.session.stopWalk()).toBe(false);

    const held = pushedEast('held');
    expect(held.rig.session.stopWalk()).toBe(false);
    walksOn(held);
  });
});

describe('a leap under way', () => {
  const TROPHY = { kind: 'trophy', monsterKind: 'ghost' } as const;
  const at = (rig: Rig): Point => rig.controller.entities.get('self')!.position;

  /** A player at (10, 10) with full pools in a meadow with `sector` in it. */
  function inMeadow(sector: Partial<Sector> = {}): Rig {
    const rig = makeRig();
    rig.controller.dispatch(enterSpaceFrame());
    rig.controller.dispatch(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 }, sector)));
    rig.controller.dispatch(entityFrame());
    rig.controller.dispatch({ tag: 'energy', payload: FULL });
    return rig;
  }

  it.each<[string, () => { rig: Rig; during: (rig: Rig) => void; after: (rig: Rig) => boolean }]>([
    [
      'the drop at the head of the pickup queue going',
      () => {
        const rig = inMeadow();
        for (const [lootId, x] of [
          ['first', 14],
          ['second', 16],
        ] as const)
          rig.controller.dispatch({ tag: 'loot', payload: { lootId, x, z: 10, contents: TROPHY } });
        for (let presses = 0; presses < 2; presses += 1) {
          rig.session.takeMovement('pickup');
          rig.session.queuePickup();
        }
        return {
          rig,
          during: () => rig.controller.dispatch({ tag: 'lootGone', payload: { lootId: 'first' } }),
          after: () => rig.sent.some((message) => message.tag === 'pickUp' && message.payload.lootId === 'second'),
        };
      },
    ],
    [
      'the leader followed taking a door',
      () => {
        const rig = inMeadow(makeDoor('exit', { x: 4, z: 4 }, { sector: 'Hall', door: 'entry' }));
        rig.controller.dispatch(entityFrame({ id: 'bren', kind: 'player', name: 'Bren', x: 6, z: 10 }));
        rig.session.selectEntity('bren');
        rig.session.takeMovement('follow');
        rig.session.startFollow();
        return {
          rig,
          during: () => rig.controller.dispatch({ tag: 'leave', payload: { entityId: 'bren', leftGame: false, door: { sector: 'Meadow', doorId: 'exit' } } }),
          after: () => rig.sent.some((message) => message.tag === 'useDoor'),
        };
      },
    ],
    [
      'the target driven off with a nightmare queued behind it',
      () => {
        const rig = inMeadow();
        rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 14 }));
        rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', x: 16, z: 16 }));
        rig.session.selectEntity('monster:1');
        rig.session.queueEntity('monster:2');
        return {
          rig,
          during: () => rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'monster:1', condition: 'fallen' } }),
          after: () => distance(at(rig), { x: 16, z: 16 }) <= reachDistance(0.5),
        };
      },
    ],
  ])('runs on through %s, and the walk held back starts once it lands', (_label, setUp) => {
    const { rig, during, after } = setUp();
    const time = tickUntil(rig, 0, 200, () => false);
    rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
    rig.session.runTick(time);
    during(rig);
    expect(rig.session.predictor.walk?.kind).toBe('leap');
    rig.session.runTick(time + 50);
    expect(rig.session.predictor.walk?.kind).toBe('leap');
    expect(tickUntil(rig, time + 100, time + 10_000, () => after(rig))).toBeLessThan(time + 10_000);
  });

  it('gives way to autorun, which T starts in its place as any walk the player starts', () => {
    const rig = inMeadow();
    const time = tickUntil(rig, 0, 200, () => false);
    rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
    rig.session.runTick(time);
    rig.session.takeMovement('autorun');
    rig.session.startAutorun({ x: 20, z: 10 });

    expect(rig.session.predictor.walk?.kind).toBe('autorun');
    const from = { ...at(rig) };
    tickUntil(rig, time + 50, time + 1000, () => false);
    // East along the heading, and not on north-south as the leap was, which would have carried the player to z 12.
    expect(at(rig).x - from.x).toBeGreaterThan(1.5);
    expect(Math.abs(at(rig).z - from.z)).toBeLessThan(0.1);
  });

  describe('the walk the queue held back for it', () => {
    const SECOND = { x: 16, z: 16 };

    /** The target driven off while the player leaps, with `monster:2` queued behind it: the queue takes it up and holds its walk back. */
    function takenUp(): { rig: Rig; time: number } {
      const rig = inMeadow();
      rig.controller.dispatch(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', x: 10, z: 14 }));
      rig.controller.dispatch(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', ...SECOND }));
      rig.session.selectEntity('monster:1');
      rig.session.queueEntity('monster:2');
      const time = tickUntil(rig, 0, 200, () => false);
      rig.session.predictor.leapAt({ x: 10, z: 13, radius: 0.3 }, 2, 6);
      rig.session.runTick(time);
      rig.controller.dispatch({ tag: 'condition', payload: { entityId: 'monster:1', condition: 'fallen' } });
      rig.session.runTick(time + 50);
      expect([rig.session.target, rig.session.predictor.walk?.kind]).toEqual(['monster:2', 'leap']);
      return { rig, time: time + 100 };
    }

    const reaches = (rig: Rig, time: number): boolean =>
      tickUntil(rig, time, time + 5000, () => distance(at(rig), SECOND) <= reachDistance(0.5)) <= time + 5000;

    it('starts after a pinch whose first finger rests on the ground as it was taken up', () => {
      const { rig, time } = takenUp();
      rig.session.holdGround({ x: 12, z: 12 }, time);
      rig.session.runTick(time);
      rig.session.letGo();

      expect(reaches(rig, time + 50)).toBe(true);
    });

    it.each<[string, (rig: Rig) => void]>([
      [
        'a press on a drop, which takes the player there',
        (rig) => {
          rig.controller.dispatch({ tag: 'loot', payload: { lootId: 'near', x: 10, z: 6, contents: TROPHY } });
          rig.session.takeMovement('press');
          rig.session.pressOn({ kind: 'loot', lootId: 'near' });
        },
      ],
      [
        'the target cleared and the same nightmare targeted again',
        (rig) => {
          rig.session.clearTarget();
          rig.session.selectEntity('monster:2');
        },
      ],
    ])('is dropped by %s', (_label, meanwhile) => {
      const { rig, time } = takenUp();
      meanwhile(rig);

      expect(reaches(rig, time)).toBe(false);
      expect(rig.session.target).toBe('monster:2');
    });
  });
});

describe('compassPoint', () => {
  /** `x` runs east and `z` south, so a voice at positive `z` lies to the south. */
  it.each([
    [{ x: 0, z: 5 }, 'south'],
    [{ x: 5, z: 5 }, 'south-east'],
    [{ x: 5, z: 0 }, 'east'],
    [{ x: 5, z: -5 }, 'north-east'],
    [{ x: 0, z: -5 }, 'north'],
    [{ x: -5, z: -5 }, 'north-west'],
    [{ x: -5, z: 0 }, 'west'],
    [{ x: -5, z: 5 }, 'south-west'],
    [{ x: -1, z: 5 }, 'south'],
  ] as const)('names a voice at %j the %s', (to, direction) => {
    expect(compassPoint({ x: 0, z: 0 }, to)).toBe(direction);
  });

  it('names no direction for a voice on the spot', () => {
    expect(compassPoint({ x: 0, z: 0 }, { x: 0.05, z: 0 })).toBeUndefined();
  });
});
