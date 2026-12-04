import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FALLEN_BODY_BEHIND, angularDistance, bundledModelRegistry, headingRadians, sectorView } from '@somnio/core';
import type { Heading, People, PlacedSeat, Point } from '@somnio/core';
import { decodeSomnioMessage } from '@somnio/protocol';
import type { Posture, SectorView } from '@somnio/protocol';
import { WorldScene } from '@/scene/worldScene';
import type { ModelAssets } from '@/scene/modelAssets';
import {
  BODY_TURN_SECONDS,
  CLIP_TRANSITION_DURATION,
  DRAW_CONTACT_SECONDS,
  FALL_LANDS,
  FALL_TRAVEL,
  HEAD_LOOK,
  LYING_LIFT,
  MAX_TICK_DELTA,
  POSE_CHANGE_SECONDS,
  POSE_RELEASE_SECONDS,
  POSE_TRAVEL,
  PUSH_CONTACT_SECONDS,
  PUSH_SLIDE_SECONDS,
  SEATED_CLIP,
  SHEATHE_CONTACT_SECONDS,
  SWAP_DRAW,
} from '@/scene/animation';
import { STRIKE_AT } from '@/scene/combatEffects';
import { THROW_ARC } from '@/scene/lootMarkers';
import { REFUSAL_PLATE_NAMES } from '@/scene/refusalPlates';
import { ROPE_NAME } from '@/scene/ropes';
import { CHARACTER_SCALE } from '@/scene/placement';
import { ClientWorld, ConnectionController, REMOTE_INTERPOLATION_SECONDS } from '@/client';
import type { ClientEntity } from '@/client';
import { GameplayTransport } from '@/transport';
import { GOLDEN_FRAMES_PATH } from '../../protocol/test/support/fixtures.ts';
import { entityStateOf } from './helpers/entityState';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { clientEntity, enterSpaceFrame, entityFrame, outfit, sectorFrame } from './helpers/worldFixture';

/**
 * How a dreamer's posture is drawn: the pose's clips in their order, the body moved onto its seat or
 * lifted off the floor, the pick and the plaque following it, and the hands drawn empty.
 */

const REGISTRY = bundledModelRegistry();
const SLICE = 'Melee_1H_Attack_Slice_Horizontal';
const CLIP_SECONDS = 1;
const BLADE_LANDS = CLIP_SECONDS * STRIKE_AT[SLICE]!;

/** Where the pack's bodies carry the hips and the head, in model units: standing, and at the first frame of each pose's loop. */
const STANDING = { hips: [0, 0.169, 0], head: [0, 0.53, 0] } as const;
const SEATED = { hips: [0, 0.208, -SEATED_CLIP.hipsBehind], head: [0, 0.568, -0.197] } as const;
const SITTING = { hips: [0, 0.036, 0.052], head: [0.01, 0.38, -0.055] } as const;
const LYING = { hips: [0, 0.141, 0.052], head: [0.034, 0.134, -0.302] } as const;

/** How tall the pack's bodies stand, in model units. */
const STANDING_TOP = 0.842;

type BonePlaces = { readonly hips: readonly number[]; readonly head: readonly number[] };

/** A clip that carries the hips and the head from one place to another over `seconds`. */
function moving(name: string, seconds: number, from: BonePlaces, to: BonePlaces): THREE.AnimationClip {
  return new THREE.AnimationClip(name, seconds, [
    new THREE.VectorKeyframeTrack('hips.position', [0, seconds], [...from.hips, ...to.hips]),
    new THREE.VectorKeyframeTrack('head.position', [0, seconds], [...from.head, ...to.head]),
  ]);
}

/**
 * A clip that carries the hips and the head from one place to another as the published way down or up
 * does: still outside `window`, a share of its length each, and eased in and out between.
 */
function travelling(name: string, seconds: number, from: BonePlaces, to: BonePlaces, window: readonly [number, number]): THREE.AnimationClip {
  const shares = Array.from({ length: 49 }, (_, step) => step / 48);
  const times = shares.map((share) => share * seconds);
  const track = (bone: keyof BonePlaces): THREE.VectorKeyframeTrack =>
    new THREE.VectorKeyframeTrack(
      `${bone}.position`,
      times,
      shares.flatMap((share) => {
        const eased = THREE.MathUtils.smoothstep(share, window[0], window[1]);
        return from[bone].map((value, axis) => value + (to[bone][axis]! - value) * eased);
      }),
    );
  return new THREE.AnimationClip(name, seconds, [track('hips'), track('head')]);
}

/** A clip that holds the hips and the head in one place. */
function holding(name: string, seconds: number, at: BonePlaces): THREE.AnimationClip {
  return moving(name, seconds, at, at);
}

/** How far `Walking_A` bobs the hips, and the chest turns over its length, in model units and radians. */
const WALK_BOB = 0.02;
const WALK_TURN = 0.2;

/** A walk that bobs the hips and turns the chest back and forth. */
function walking(): THREE.AnimationClip {
  const [x, y, z] = STANDING.hips;
  const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), WALK_TURN).toArray();
  return new THREE.AnimationClip('Walking_A', CLIP_SECONDS, [
    new THREE.VectorKeyframeTrack('hips.position', [0, 0.5, 1], [x, y, z, x, y + WALK_BOB, z, x, y, z]),
    new THREE.QuaternionKeyframeTrack('chest.quaternion', [0, 0.5, 1], [0, 0, 0, 1, ...turned, 0, 0, 0, 1]),
  ]);
}

/** How far `Sheathe` turns the chest at its contact, in radians. */
const SHEATHE_TURN = 0.7;
const SHEATHE_SECONDS = 17 / 24;

/**
 * `Sheathe` at the pack's length, turning the chest away and back with its contact at frame 8 of 17.
 * It also dips the hips, which the pack's clip holds still, so a body that played the hips' track
 * would show it.
 */
function sheathe(): THREE.AnimationClip {
  const [x, y, z] = STANDING.hips;
  const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SHEATHE_TURN).toArray();
  const times = [0, SHEATHE_CONTACT_SECONDS, SHEATHE_SECONDS];
  return new THREE.AnimationClip('Sheathe', SHEATHE_SECONDS, [
    new THREE.QuaternionKeyframeTrack('chest.quaternion', times, [0, 0, 0, 1, ...turned, 0, 0, 0, 1]),
    new THREE.VectorKeyframeTrack('hips.position', times, [x, y, z, x, y - 0.1, z, x, y, z]),
  ]);
}

const DRAW_SECONDS = 15 / 24;

/** `Draw` at the pack's length, turning the chest as `Sheathe` does at its contact, frame 5 of 15, and back. */
function draw(): THREE.AnimationClip {
  const turned = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SHEATHE_TURN).toArray();
  return new THREE.AnimationClip('Draw', DRAW_SECONDS, [
    new THREE.QuaternionKeyframeTrack('chest.quaternion', [0, DRAW_CONTACT_SECONDS, DRAW_SECONDS], [0, 0, 0, 1, ...turned, 0, 0, 0, 1]),
  ]);
}

/** How far `Idle` and `Hit_A` lean the spine, in radians, which the body's rest pose does not, so a frame drawn partly in the rest pose shows there. */
const LEAN = 0.6;

/** `clip` leaning the spine by `LEAN` throughout. */
function leaning(clip: THREE.AnimationClip): THREE.AnimationClip {
  const leant = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), LEAN).toArray();
  clip.tracks.push(new THREE.QuaternionKeyframeTrack('spine.quaternion', [0, clip.duration], [...leant, ...leant]));
  return clip;
}

/** How far `Hit_A` twists the chest over its length, in radians, so a flinch set back in time shows. */
const FLINCH_TWIST = 0.5;

/** `clip` twisting the chest from none to `FLINCH_TWIST` over its length. */
function twisting(clip: THREE.AnimationClip): THREE.AnimationClip {
  const twisted = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), FLINCH_TWIST).toArray();
  clip.tracks.push(new THREE.QuaternionKeyframeTrack('chest.quaternion', [0, clip.duration], [0, 0, 0, 1, ...twisted]));
  return clip;
}

/**
 * How far the hips are turned about the body's side, in degrees: lying on the back, and on the front
 * through a push-up, from the plank tipped a little past flat to the top of the push and back, so a
 * face-up and a face-down body stand about half round from each other.
 */
const FACE_UP = -90;
const FACE_DOWN = [95, 105, 95] as const;

/** `clip` turning the hips about the body's side through `degrees`, keyed evenly over its length. */
function rolling(clip: THREE.AnimationClip, ...degrees: number[]): THREE.AnimationClip {
  return turningHips(clip, new THREE.Vector3(1, 0, 0), ...degrees);
}

/** `clip` turning the hips about `axis` through `degrees`, keyed evenly over its length. */
function turningHips(clip: THREE.AnimationClip, axis: THREE.Vector3, ...degrees: number[]): THREE.AnimationClip {
  const times = degrees.map((_, index) => (index / (degrees.length - 1)) * clip.duration);
  const turns = degrees.flatMap((turn) => new THREE.Quaternion().setFromAxisAngle(axis, THREE.MathUtils.degToRad(turn)).toArray());
  clip.tracks.push(new THREE.QuaternionKeyframeTrack('hips.quaternion', times, turns));
  return clip;
}

/** How long getting up from lying takes, as the pack publishes `Lie_StandUp`. */
const LIE_STAND_UP_SECONDS = 2.3333;

/** How long a shuffle along a bench lasts, and where in it the hips are off the seat, as the pack publishes it: frames 4 to 9 of 12. */
const SHUFFLE_SECONDS = 0.5;
const SHUFFLE_LIFTS = (4 / 12) * SHUFFLE_SECONDS;
const SHUFFLE_LANDS = (9 / 12) * SHUFFLE_SECONDS;

/** Where a cheer lifts the hips and the head by its end, onto the toes, so a cheer started over shows. */
const CHEERED = { hips: [0, 0.25, 0], head: [0, 0.61, 0] } as const;

/** Every clip the scene plays on a posed body, the poses' at the lengths the pack publishes. */
const CLIPS = [
  leaning(holding('Idle', CLIP_SECONDS, STANDING)),
  walking(),
  sheathe(),
  draw(),
  twisting(leaning(holding('Hit_A', CLIP_SECONDS, STANDING))),
  ...[SLICE, 'Death_A', 'Throw'].map((name) => holding(name, CLIP_SECONDS, STANDING)),
  twisting(holding('Waving', CLIP_SECONDS, STANDING)),
  ...['Interact', 'Melee_Block', 'Running_Strafe_Left'].map((name) => holding(name, CLIP_SECONDS, STANDING)),
  moving('Cheering', CLIP_SECONDS, STANDING, CHEERED),
  travelling('Sit_Chair_Down', 0.7917, STANDING, SEATED, POSE_TRAVEL.seated.down),
  holding('Sit_Chair_Idle', 3.5833, SEATED),
  holding('Sit_Shuffle_Left', SHUFFLE_SECONDS, SEATED),
  holding('Sit_Shuffle_Right', SHUFFLE_SECONDS, SEATED),
  travelling('Sit_Chair_StandUp', 0.7917, SEATED, STANDING, POSE_TRAVEL.seated.standUp),
  moving('Sit_Floor_Down', 1, STANDING, SITTING),
  holding('Sit_Floor_Idle', 4, SITTING),
  moving('Sit_Floor_StandUp', 1.125, SITTING, STANDING),
  rolling(moving('Lie_Down', 3, STANDING, LYING), 0, FACE_UP),
  rolling(holding('Lie_Idle', 2.6667, LYING), FACE_UP, FACE_UP),
  rolling(moving('Lie_StandUp', LIE_STAND_UP_SECONDS, LYING, STANDING), FACE_UP, 0),
  rolling(holding('Push_Ups', 1, SITTING), ...FACE_DOWN),
  rolling(holding('Sit_Ups', 1.7083, SITTING), FACE_UP, FACE_UP),
];

/**
 * A body of the pack's shape: a skinned box as tall as the pack's bodies on a root bone, with the hips, the spine,
 * the chest, the head, and both hand slots under it, the hips and the head standing where the pack's do.
 */
function posableBody(): THREE.Object3D {
  const root = Object.assign(new THREE.Bone(), { name: 'root' });
  for (const [name, at] of [
    ['hips', STANDING.hips],
    ['spine', [0, 0.25, 0]],
    ['chest', [0, 0.35, 0]],
    ['head', STANDING.head],
    ['handslotr', [-0.25, 0.4, 0]],
    ['handslotl', [0.25, 0.4, 0]],
  ] as const) {
    const bone = Object.assign(new THREE.Bone(), { name });
    bone.position.fromArray(at);
    root.add(bone);
  }
  const geometry = new THREE.BoxGeometry(0.2, STANDING_TOP, 0.2).translate(0, STANDING_TOP / 2, 0);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array<number>(count * 4).fill(0), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      Array.from({ length: count * 4 }, (_, index) => (index % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(root);
  mesh.bind(new THREE.Skeleton([root]));
  const model = new THREE.Object3D();
  model.add(mesh);
  return model;
}

/** The bench as drawn: a block its footprint's size, as tall as it is sat on. */
function bench(): THREE.Object3D {
  const footprint = REGISTRY.objectModels.find(({ id }) => id === 'bench')!.footprint;
  return new THREE.Mesh(new THREE.BoxGeometry(footprint.width, 0.216, footprint.depth).translate(0, 0.108, 0));
}

function assets(clips: THREE.AnimationClip[] = CLIPS): ModelAssets {
  return {
    prewarm: async () => {},
    character: () => posableBody(),
    hand: (baseId) => Object.assign(new THREE.Object3D(), { name: baseId }),
    ground: () => undefined,
    trophy: () => undefined,
    object: (modelId) => (modelId === 'bench' ? bench() : undefined),
    wear: () => Promise.resolve(undefined),
    retryWear: () => {},
    clipsFor: () => clips,
    prototypeMeshes: () => undefined,
  };
}

/** A committed room, by name. */
function room(name: string): SectorView {
  return sectorView(loadSectorFixtures().find((sector) => sector.name === name)!);
}

/** A scene that entered a space holding `sector`, drawn, with the world that holds its seats, its bodies playing `clips`. */
function roomScene(sector: SectorView, reducedMotion = false, now?: () => number, clips?: THREE.AnimationClip[]): { scene: WorldScene; world: ClientWorld } {
  const scene = new WorldScene(assets(clips), REGISTRY, 16 / 9, reducedMotion, now);
  const world = new ClientWorld(sector.name, REGISTRY);
  scene.enterSpace(world);
  world.addSector(sector);
  scene.addSector(sector);
  return { scene, world };
}

/** A place of the first seat of a model in the room: its first, or `place`. */
function placeOf(world: ClientWorld, modelId: string, sector: SectorView, place = 0): PlacedSeat {
  return world.seats.find(({ ref }) => ref.place === place && sector.placements.find(({ id }) => id === ref.placementId)?.modelId === modelId)!;
}

/** The entry of a place a dreamer sits down from and stands up onto: its first. */
function entryOf(seat: PlacedSeat): Point {
  return seat.entries[0]!.point;
}

function seated(seat: PlacedSeat, sheathed?: true): Posture {
  return { pose: 'seated', seat: seat.ref, ...(sheathed === undefined ? {} : { sheathed }) };
}

function peer(overrides: Partial<ClientEntity> = {}): ClientEntity {
  return clientEntity({ id: 'peer', kind: 'peer', name: 'Mira', ...overrides });
}

/** Runs the scene for exactly `seconds`, in equal steps under the tick's own clamp. */
function run(scene: WorldScene, seconds: number): void {
  const steps = Math.ceil(seconds / MAX_TICK_DELTA);
  for (let step = 0; step < steps; step += 1) scene.tick(seconds / steps);
}

/** The node an entity's body hangs on, read from the scene's own state. */
function nodeOf(scene: WorldScene, entityId: string): THREE.Object3D {
  return entityStateOf(scene, entityId).node;
}

/** Where a named bone of an entity's body is drawn, in the space. */
function boneOf(scene: WorldScene, entityId: string, name: string): THREE.Vector3 {
  const bone = nodeOf(scene, entityId).getObjectByName(name)!;
  bone.updateWorldMatrix(true, false);
  return bone.getWorldPosition(new THREE.Vector3());
}

function viewportOf(scene: WorldScene, point: THREE.Vector3): { x: number; y: number } {
  scene.camera.updateMatrixWorld();
  const projected = point.clone().project(scene.camera);
  return { x: projected.x, y: projected.y };
}

afterEach(() => vi.restoreAllMocks());

/** The clips started on an entity's body, in order, read from every `play` since the spy was set. */
function startedOn(scene: WorldScene, play: ReturnType<typeof spyOnPlay>, entityId: string): string[] {
  const node = nodeOf(scene, entityId);
  return (play.mock.contexts as THREE.AnimationAction[])
    .filter((action) => node.getObjectById(action.getRoot().id) !== undefined)
    .map((action) => action.getClip().name);
}

function spyOnPlay() {
  return vi.spyOn(THREE.AnimationAction.prototype, 'play');
}

/** The mixer that plays an entity's body, read from the scene's own state. */
function mixerOf(scene: WorldScene, entityId: string): THREE.AnimationMixer {
  return entityStateOf(scene, entityId).mixer!;
}

/** Every action an entity's body's mixer holds, each copy of a clip the scene plays included, whether it plays or not. */
function mixerActions(scene: WorldScene, entityId: string): THREE.AnimationAction[] {
  return actionsOf(mixerOf(scene, entityId));
}

/** Every action a mixer holds, whether it plays or not. */
function actionsOf(mixer: THREE.AnimationMixer): THREE.AnimationAction[] {
  return (mixer as unknown as { _actions: THREE.AnimationAction[] })._actions;
}

/** Every action of a named clip on an entity's body, each copy the scene plays it as included. */
function actionsNamed(scene: WorldScene, entityId: string, clipName: string): THREE.AnimationAction[] {
  return mixerActions(scene, entityId).filter((action) => action.getClip().name === clipName);
}

/** The action of a named clip on an entity's body. */
function actionOn(scene: WorldScene, entityId: string, clipName: string): THREE.AnimationAction {
  const model = nodeOf(scene, entityId).getObjectByName('root')!.parent!.parent!;
  return mixerOf(scene, entityId).existingAction(
    CLIPS.find(({ name }) => name === clipName)!,
    model,
  )!;
}

function expectNear(actual: Point, expected: Point, digits = 3): void {
  expect(actual.x).toBeCloseTo(expected.x, digits);
  expect(actual.z).toBeCloseTo(expected.z, digits);
}

describe('a seated body', () => {
  const inn = room('EdariaInn');

  it.each([
    ['its entry', (seat: PlacedSeat) => entryOf(seat)],
    ['the far side of the seat', (seat: PlacedSeat) => ({ x: 2 * seat.point.x - entryOf(seat).x, z: 2 * seat.point.z - entryOf(seat).z })],
    [
      'an entry 4 cm off',
      (seat: PlacedSeat) => {
        const entry = entryOf(seat);
        const away = Math.hypot(entry.x - seat.point.x, entry.z - seat.point.z);
        return { x: entry.x + ((entry.x - seat.point.x) / away) * 0.04, z: entry.z + ((entry.z - seat.point.z) / away) * 0.04 };
      },
    ],
  ])('sits down with its hips over the place and faces the way the seat looks, from %s', (_from, standAt) => {
    for (const modelId of ['chair', 'bench']) {
      const { scene, world } = roomScene(inn);
      const seat = placeOf(world, modelId, inn);
      scene.placeEntity(peer({ position: standAt(seat), facing: headingRadians(0) }));
      scene.tick(MAX_TICK_DELTA);

      scene.updatePosture('peer', seated(seat));
      scene.updatePosition('peer', seat.point, seat.facing, undefined);
      run(scene, 2);

      expectNear(boneOf(scene, 'peer', 'hips'), seat.point);
      const yaw = scene._yawFor('peer')!;
      const facing = headingRadians(seat.facing);
      expect(Math.cos(yaw - facing)).toBeCloseTo(1, 6);
      // Its buttocks rest on the seat.
      expect(nodeOf(scene, 'peer').position.y + SEATED_CLIP.contactHeight * CHARACTER_SCALE).toBeCloseTo(seat.height, 6);
    }
  });

  it('sits on a chair lifted onto raised ground at the height of its sitting surface, counting the ground once, while its ground eases too, and presses it there', () => {
    // A chair lifted onto the town hall's porch, a walk surface 1.03 m up.
    const porch = sectorView(
      interiorSector('Porch', {
        placements: [
          { id: 'townhall-1', modelId: 'building-townhall', x: 5, z: 5, yaw: 0, elevation: 0 },
          { id: 'chair-1', modelId: 'chair', x: 6.92, z: 6.5, yaw: 90, elevation: 1.03 },
        ],
      }),
    );
    const { scene, world } = roomScene(porch);
    const chair = placeOf(world, 'chair', porch);
    expect(chair.height).toBeCloseTo(1.03 + 0.216, 6);
    expect(scene._viewportPointOfSeat(chair.ref)).toEqual(viewportOf(scene, new THREE.Vector3(chair.point.x, chair.height, chair.point.z)));
    scene.placeEntity(peer({ position: entryOf(chair) }));
    run(scene, 1);

    scene.updatePosture('peer', seated(chair));
    scene.updatePosition('peer', chair.point, chair.facing, undefined);
    run(scene, 2);

    const contact = (on: WorldScene): number => nodeOf(on, 'peer').position.y + SEATED_CLIP.contactHeight * CHARACTER_SCALE;
    expect(contact(scene)).toBeCloseTo(chair.height, 6);

    // Seen seated while its moves still have it on lower ground beside the porch, so its ground eases up under it.
    const { scene: late } = roomScene(porch);
    late.placeEntity(peer({ position: { x: 8, z: 6.5 }, posture: seated(chair) }));
    late.updatePosition('peer', chair.point, chair.facing, undefined);
    for (let step = 0; step < 5; step += 1) {
      late.tick(MAX_TICK_DELTA / 4);
      expect(contact(late)).toBeCloseTo(chair.height, 6);
    }
  });

  it('eases onto the seat from its entry over the way down, mostly once the hips go back, and off it onto the entry over the way up', () => {
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    const entry = entryOf(chair);
    const offEntry = (on: WorldScene): number => Math.hypot(nodeOf(on, 'peer').position.x - entry.x, nodeOf(on, 'peer').position.z - entry.z);
    scene.placeEntity(peer({ position: entry }));
    scene.tick(MAX_TICK_DELTA);

    scene.updatePosture('peer', seated(chair));
    scene.updatePosition('peer', chair.point, chair.facing, undefined);
    run(scene, 2);
    const full = offEntry(scene);
    expect(full).toBeGreaterThan(0.3);

    const { scene: again } = roomScene(inn);
    again.placeEntity(peer({ position: entry }));
    again.tick(MAX_TICK_DELTA);
    again.updatePosture('peer', seated(chair));
    again.updatePosition('peer', chair.point, chair.facing, undefined);
    again.tick(0.1);
    expect(offEntry(again)).toBeLessThan(0.05 * full);
    run(again, 2);
    const onSeat = nodeOf(again, 'peer').position.clone();
    again.updatePosture('peer', {});
    again.updatePosition('peer', entry, chair.facing, undefined);
    // The way up moves the hips first from 5% of its length.
    again.tick(0.02);
    expect(nodeOf(again, 'peer').position.distanceTo(onSeat)).toBeLessThan(1e-9);
    run(again, 1);
    expectNear(nodeOf(again, 'peer').position, entry, 6);
    expect(nodeOf(again, 'peer').position.y).toBe(0);
  });

  it("slides onto a chair from every entry of its ring and back off it with its hips never behind the chair's back, which is closed", () => {
    const parlour = sectorView(interiorSector('Parlour', { placements: [{ id: 'chair-1', modelId: 'chair', x: 3, z: 3, yaw: 0, elevation: 0 }] }));
    // The chair looks south, so its back is its footprint's north edge.
    const back = 3 - REGISTRY.objectModels.find(({ id }) => id === 'chair')!.footprint.depth / 2;
    const [chair] = roomScene(parlour).world.seats;
    expect(chair!.entries).toHaveLength(5);
    for (const [index, { point: entry }] of chair!.entries.entries()) {
      const { scene } = roomScene(parlour);
      let northmost = Infinity;
      const follow = (seconds: number): void => {
        for (let step = 0; step < Math.ceil(seconds / MAX_TICK_DELTA); step += 1) {
          scene.tick(MAX_TICK_DELTA);
          northmost = Math.min(northmost, boneOf(scene, 'peer', 'hips').z);
        }
      };
      scene.placeEntity(peer({ position: entry }));
      follow(MAX_TICK_DELTA);
      scene.updatePosture('peer', seated(chair!));
      scene.updatePosition('peer', chair!.point, chair!.facing, undefined);
      follow(2);
      scene.updatePosture('peer', {});
      scene.updatePosition('peer', entry, chair!.facing, undefined);
      follow(2);
      expect(northmost, `entry ${index}`).toBeGreaterThanOrEqual(back);
    }
  });

  /** The shuffle a sitter on `from` plays to slide to `to`: toward their own left, up crossed with the way they look, or their right. */
  function shuffleBetween(from: PlacedSeat, to: PlacedSeat): string {
    const radians = headingRadians(to.facing);
    const left = new THREE.Vector3(0, 1, 0).cross(new THREE.Vector3(Math.sin(radians), 0, Math.cos(radians)));
    return left.dot(new THREE.Vector3(to.point.x - from.point.x, 0, to.point.z - from.point.z)) > 0 ? 'Sit_Shuffle_Left' : 'Sit_Shuffle_Right';
  }

  it.each([
    ['west to east', 0, 1],
    ['east to west', 1, 0],
  ])(
    "shuffles along the Inn's hearth bench %s by the clip for the sitter's own side, sliding only while the hips are off the seat",
    (_way, fromPlace, toPlace) => {
      const { scene, world } = roomScene(inn);
      const from = placeOf(world, 'bench', inn, fromPlace);
      const to = placeOf(world, 'bench', inn, toPlace);
      scene.placeEntity(peer({ position: from.point, posture: seated(from) }));
      scene.tick(MAX_TICK_DELTA);
      const play = spyOnPlay();
      const sitAt = nodeOf(scene, 'peer').position.clone();

      scene.updatePosture('peer', seated(to));
      scene.updatePosition('peer', to.point, to.facing, undefined);
      const shuffle = shuffleBetween(from, to);
      expect(startedOn(scene, play, 'peer')).toEqual([shuffle]);
      run(scene, SHUFFLE_LIFTS - 0.01);
      expect(nodeOf(scene, 'peer').position.distanceTo(sitAt)).toBeLessThan(1e-9);
      run(scene, (SHUFFLE_LIFTS + SHUFFLE_LANDS) / 2 - (SHUFFLE_LIFTS - 0.01));
      expectNear(boneOf(scene, 'peer', 'hips'), { x: (from.point.x + to.point.x) / 2, z: (from.point.z + to.point.z) / 2 }, 2);
      run(scene, SHUFFLE_LANDS + 0.01 - (SHUFFLE_LIFTS + SHUFFLE_LANDS) / 2);
      expectNear(boneOf(scene, 'peer', 'hips'), to.point, 2);

      run(scene, 1);
      expectNear(boneOf(scene, 'peer', 'hips'), to.point);
      expect(startedOn(scene, play, 'peer')).toEqual([shuffle, 'Sit_Chair_Idle']);
      expect(actionOn(scene, 'peer', 'Sit_Chair_Idle').isRunning()).toBe(true);
      expect(actionOn(scene, 'peer', shuffle).isRunning()).toBe(false);
    },
  );

  it('stays on the seat through moves and facing-only ticks, and its plaque and its pick follow it there', () => {
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    scene.placeEntity(clientEntity({ position: { x: 5, z: 3 } }));
    scene.placeEntity(peer({ position: chair.point, posture: seated(chair) }));
    scene.tick(MAX_TICK_DELTA);
    const drawnAt = nodeOf(scene, 'peer').position.clone();

    for (let frame = 0; frame < 5; frame += 1) {
      scene.updatePosition('peer', chair.point, (frame * 70) % 360, undefined);
      scene.tick(MAX_TICK_DELTA);
    }

    expect(nodeOf(scene, 'peer').position.distanceTo(drawnAt)).toBeLessThan(1e-9);
    expectNear(boneOf(scene, 'peer', 'hips'), chair.point);
    const plaque = entityStateOf(scene, 'peer').namePlaque!;
    expectNear(plaque.getWorldPosition(new THREE.Vector3()), drawnAt, 6);
    const body = scene._viewportPointFor('peer')!;
    expect(scene.entityAt(body.x, body.y)).toBe('peer');
    const standingThere = viewportOf(scene, new THREE.Vector3(entryOf(chair).x, 0.3, entryOf(chair).z));
    expect(scene.entityAt(standingThere.x, standingThere.y)).toBeUndefined();
  });

  it('is missed by a press on the air above it, and a lying dreamer is picked by the head', () => {
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    scene.placeEntity(clientEntity({ position: { x: 5, z: 3 } }));
    scene.placeEntity(peer({ position: chair.point, posture: seated(chair) }));
    scene.placeEntity(peer({ id: 'lying', position: { x: 3.5, z: 3.5 }, facing: 90, posture: { pose: 'lying' } }));
    scene.tick(MAX_TICK_DELTA);

    const head = boneOf(scene, 'peer', 'head');
    const onHead = viewportOf(scene, head);
    // 0.4 m up the screen from the head bone, past the top of the head and the reach round it.
    const screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(scene.camera.quaternion);
    const aboveHead = viewportOf(scene, head.clone().addScaledVector(screenUp, 0.4));
    for (const coarse of [false, true]) {
      scene.coarsePointer = coarse;
      expect(scene.entityAt(onHead.x, onHead.y)).toBe('peer');
      expect(scene.entityAt(aboveHead.x, aboveHead.y), `coarse ${coarse}`).toBeUndefined();
    }

    const lyingHead = viewportOf(scene, boneOf(scene, 'lying', 'head'));
    expect(scene.entityAt(lyingHead.x, lyingHead.y)).toBe('lying');
  });

  it("shows a taken place's plate over its seat, at the place", () => {
    const { scene, world } = roomScene(inn);
    const seat = placeOf(world, 'bench', inn, 1);
    scene.placeEntity(clientEntity({ position: { x: 5, z: 3 } }));

    scene.showRefusal({ kind: 'seatTaken', seat: seat.ref });

    const plate = scene.scene.getObjectByName(REFUSAL_PLATE_NAMES.seatTaken)!;
    expect(plate.parent!.visible).toBe(true);
    const at = plate.parent!.position;
    expectNear(at, seat.point, 6);
    expect(at.y).toBeCloseTo(0.216 + 0.15, 6);
  });

  it("shows the plate of a pose with no room over the dreamer's head, and none for a body not drawn", () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(clientEntity({ position: { x: 5, z: 3 } }));
    scene.tick(MAX_TICK_DELTA);

    scene.showRefusal({ kind: 'noRoom', entityId: 'nobody' });
    expect(scene.scene.getObjectByName(REFUSAL_PLATE_NAMES.noRoom)).toBeUndefined();
    scene.showRefusal({ kind: 'noRoom', entityId: 'self' });

    const plate = scene.scene.getObjectByName(REFUSAL_PLATE_NAMES.noRoom)!;
    expect(plate.parent!.visible).toBe(true);
    const at = plate.parent!.position;
    expectNear(at, { x: 5, z: 3 }, 6);
    const top = new THREE.Box3().setFromObject(nodeOf(scene, 'self'), true).max.y;
    expect(at.y).toBeCloseTo(top + 0.15, 3);
  });
});

describe('a press beside a sitter', () => {
  const benches = loadSectorFixtures()
    .map(sectorView)
    .flatMap((sector) => sector.placements.filter(({ modelId }) => modelId === 'bench').map(({ id, yaw }) => [sector.name, id, yaw] as const));

  it.each(benches)("picks the free place of %s's %s (turned %s°), with a press and a tap, whichever place is held", (sectorName, placementId) => {
    for (const held of [0, 1]) {
      const sector = room(sectorName);
      const { scene, world } = roomScene(sector);
      const places = world.seats.filter(({ ref }) => ref.placementId === placementId);
      expect(places).toHaveLength(2);
      const sitter = places[held]!;
      const free = places[1 - held]!;
      scene.placeEntity(clientEntity({ position: entryOf(free) }));
      scene.placeEntity(peer({ position: sitter.point, posture: seated(sitter) }));
      scene.tick(MAX_TICK_DELTA);

      // The free place's half of the bench past its point, which the sitter's body leaves in view from every side.
      const away = Math.hypot(free.point.x - sitter.point.x, free.point.z - sitter.point.z);
      const onFree = { x: free.point.x + ((free.point.x - sitter.point.x) / away) * 0.15, z: free.point.z + ((free.point.z - sitter.point.z) / away) * 0.15 };
      const at = viewportOf(scene, new THREE.Vector3(onFree.x, free.height, onFree.z));
      const body = scene._viewportPointFor('peer')!;
      for (const coarse of [false, true]) {
        scene.coarsePointer = coarse;
        expect(scene.pressTargetAt(at.x, at.y), `${held} held, coarse ${coarse}`).toEqual({ kind: 'seat', seat: free.ref });
        expect(scene.pressTargetAt(body.x, body.y)).toEqual({ kind: 'entity', entityId: 'peer' });
      }
    }
  });
});

describe('hands', () => {
  function handsScene(): WorldScene {
    const { scene } = roomScene(room('EdariaInn'));
    scene.placeEntity(peer({ position: { x: 3.5, z: 3.5 }, outfit: outfit({ mainHand: 'sword', offHand: 'shield' }) }));
    scene.tick(MAX_TICK_DELTA);
    return scene;
  }

  function shown(scene: WorldScene): Record<'mainHand' | 'offHand', boolean[]> {
    const held = (bone: string): boolean[] =>
      nodeOf(scene, 'peer')
        .getObjectByName(bone)!
        .children.map(({ visible }) => visible);
    return { mainHand: held('handslotr'), offHand: held('handslotl') };
  }

  it('draws them empty while posed, through a change of gear, and fills them once the body has stood up', () => {
    const scene = handsScene();
    expect(shown(scene)).toEqual({ mainHand: [true], offHand: [true] });

    scene.updatePosture('peer', { pose: 'sitting' });
    expect(shown(scene)).toEqual({ mainHand: [false], offHand: [false] });
    scene.updateOutfit('peer', outfit({ mainHand: 'mace' }));
    expect(shown(scene)).toEqual({ mainHand: [false], offHand: [] });

    run(scene, 1.5);
    scene.updatePosture('peer', {});
    expect(shown(scene).mainHand).toEqual([false]);
    run(scene, 1.5);
    expect(shown(scene).mainHand).toEqual([true]);
  });

  it('keeps them empty while sheathed, posed or standing, and fills them once drawn again', () => {
    const scene = handsScene();

    scene.updatePosture('peer', { sheathed: true });
    run(scene, 1);
    expect(shown(scene)).toEqual({ mainHand: [false], offHand: [false] });
    scene.updatePosture('peer', { pose: 'sitting', sheathed: true });
    run(scene, 1.5);
    scene.updatePosture('peer', { sheathed: true });
    run(scene, 1.5);
    expect(shown(scene)).toEqual({ mainHand: [false], offHand: [false] });

    scene.updatePosture('peer', {});
    run(scene, 1);
    expect(shown(scene)).toEqual({ mainHand: [true], offHand: [true] });
  });

  it("draws the golden frame's seated, sheathed dreamer, delivered to a fresh controller, in its seat with empty hands", () => {
    const hall = loadSectorFixtures().find(({ name }) => name === 'EdariaFighterHall')!;
    const scene = new WorldScene(assets(), REGISTRY, 16 / 9, false);
    const controller = new ConnectionController({ transport: new GameplayTransport(fakeSocketFactory().factory), registry: REGISTRY, renderSurface: scene });
    controller.dispatch(enterSpaceFrame('EdariaFighterHall'));
    controller.dispatch(sectorFrame(hall));
    controller.dispatch(entityFrame({ x: 4, z: 4 }));
    const play = spyOnPlay();
    const frames = JSON.parse(readFileSync(GOLDEN_FRAMES_PATH, 'utf8')) as Record<string, unknown>;

    const frame = decodeSomnioMessage(JSON.stringify(frames['entity-player-seated']));
    controller.dispatch(frame);
    scene.tick(MAX_TICK_DELTA);

    const id = frame.tag === 'entity' ? frame.payload.id : '';
    const seat = controller.world!.seats.find(({ ref }) => ref.placementId === 'bench-1' && ref.place === 1)!;
    expect(controller.entities.get(id)?.posture).toEqual({ pose: 'seated', seat: seat.ref, turn: 1, sheathed: true });
    expect(startedOn(scene, play, id)).toEqual(['Idle', 'Sit_Chair_Idle']);
    expectNear(boneOf(scene, id, 'hips'), seat.point);
    expect(
      nodeOf(scene, id)
        .getObjectByName('handslotr')!
        .children.map(({ visible }) => visible),
    ).toEqual([false]);
  });

  it('draws a body that comes into view seated and sheathed in its seat, with empty hands', () => {
    const inn = room('EdariaInn');
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    const play = spyOnPlay();
    scene.placeEntity(peer({ position: chair.point, outfit: outfit({ mainHand: 'sword' }), posture: seated(chair, true) }));
    scene.tick(MAX_TICK_DELTA);

    expect(startedOn(scene, play, 'peer')).toEqual(['Idle', 'Sit_Chair_Idle']);
    expect(shown(scene).mainHand).toEqual([false]);
    expectNear(boneOf(scene, 'peer', 'hips'), chair.point);
  });
});

describe('sheathing and drawing', () => {
  /** A peer in the inn beside a Ghost holding `hands`, posed and with its hands as `posture` says, the clips started on it since. */
  function armedPeer(
    posture: Posture = {},
    options: { reducedMotion?: boolean; now?: () => number; hands?: Parameters<typeof outfit>[0]; people?: People; clips?: THREE.AnimationClip[] } = {},
  ): { scene: WorldScene; started: () => string[]; layer: (name?: string) => THREE.AnimationAction | undefined } {
    const { scene } = roomScene(room('EdariaInn'), options.reducedMotion, options.now, options.clips);
    scene.placeEntity(
      peer({ position: { x: 3.5, z: 3.5 }, outfit: outfit(options.hands ?? { mainHand: 'sword', offHand: 'shield' }), posture, people: options.people }),
    );
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 4.3, z: 3.5 } }));
    scene.tick(MAX_TICK_DELTA);
    const play = spyOnPlay();
    const on = (): THREE.AnimationAction[] => {
      const node = nodeOf(scene, 'peer');
      return (play.mock.contexts as THREE.AnimationAction[]).filter((action) => node.getObjectById(action.getRoot().id) !== undefined);
    };
    const before = on().length;
    return {
      scene,
      started: () =>
        on()
          .slice(before)
          .map((action) => action.getClip().name),
      layer: (name = 'Sheathe') => [...on()].reverse().find((action) => action.getClip().name === name),
    };
  }

  /** Whether each hand draws what it holds. */
  function held(scene: WorldScene): { mainHand: boolean; offHand: boolean } {
    const visible = (bone: string): boolean =>
      nodeOf(scene, 'peer')
        .getObjectByName(bone)!
        .children.every(({ visible }) => visible);
    return { mainHand: visible('handslotr'), offHand: visible('handslotl') };
  }

  const DRAWN = { mainHand: true, offHand: true };
  const EMPTY = { mainHand: false, offHand: false };

  it('plays Sheathe standing and empties the hands at its contact, not before', () => {
    const { scene, started, layer } = armedPeer();
    scene.updatePosture('peer', { sheathed: true });

    expect(started()).toEqual(['Sheathe']);
    expect(layer()!.timeScale).toBe(1);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, SHEATHE_CONTACT_SECONDS - 0.02);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, 0.04);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 1);
    expect(held(scene)).toEqual(EMPTY);
    expect(layer()!.isRunning()).toBe(false);
  });

  it('plays Draw forward to draw, and fills the hands at its contact, not before', () => {
    const { scene, started, layer } = armedPeer({ sheathed: true });
    scene.updatePosture('peer', {});

    expect(started()).toEqual(['Draw']);
    expect(layer('Draw')!.timeScale).toBe(1);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, DRAW_CONTACT_SECONDS - 0.02);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 0.04);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, 1);
    expect(held(scene)).toEqual(DRAWN);
    expect(layer('Draw')!.isRunning()).toBe(false);
  });

  it('plays over the upper body alone while walking, so the legs keep the walk and the walk keeps its weight', () => {
    /** Walks the peer east for `seconds`, a move a step, sheathing `sheatheAt` seconds in. */
    const walk = (scene: WorldScene, seconds: number, sheatheAt?: number): void => {
      for (let step = 1; step * 0.05 <= seconds + 1e-9; step += 1) {
        scene.updatePosition('peer', { x: 3.5 + step * 0.05, z: 3.5 }, 90, 90);
        if (sheatheAt !== undefined && Math.abs(step * 0.05 - sheatheAt) < 1e-9) scene.updatePosture('peer', { sheathed: true });
        scene.tick(0.05);
      }
    };
    const sheathing = armedPeer();
    const plain = armedPeer();
    walk(sheathing.scene, 0.6, 0.3);
    walk(plain.scene, 0.6);

    const walkAction = actionOn(sheathing.scene, 'peer', 'Walking_A');
    expect(walkAction.isRunning()).toBe(true);
    expect(walkAction.getEffectiveWeight()).toBe(1);
    const layer = sheathing.layer()!;
    expect(layer.isRunning()).toBe(true);
    expect(layer.getEffectiveWeight()).toBe(1);
    expect(layer.getClip().tracks.map(({ name }) => THREE.PropertyBinding.parseTrackName(name).nodeName)).toEqual(['chest']);
    // The legs, by the hips, go on as the plain walk's; the chest turns on top of the walk's own turn.
    expect(boneOf(sheathing.scene, 'peer', 'hips').distanceTo(boneOf(plain.scene, 'peer', 'hips'))).toBeLessThan(1e-9);
    const chest = (scene: WorldScene): THREE.Quaternion => nodeOf(scene, 'peer').getObjectByName('chest')!.quaternion;
    expect(chest(sheathing.scene).angleTo(chest(plain.scene))).toBeGreaterThan(SHEATHE_TURN / 2);
  });

  it('is cut by a swing during a draw, which fills the hands at once, and by a wave during a sheathe, which empties them', () => {
    const drawing = armedPeer({ sheathed: true });
    drawing.scene.updatePosture('peer', {});
    run(drawing.scene, 0.1);
    drawing.scene.showBlow('peer', 'monster:1', false);

    expect(drawing.started()).toEqual(['Draw', SLICE]);
    expect(held(drawing.scene)).toEqual(DRAWN);
    run(drawing.scene, 0.25);
    expect(drawing.layer('Draw')!.getEffectiveWeight()).toBe(0);
    expect(held(drawing.scene)).toEqual(DRAWN);

    const sheathing = armedPeer();
    sheathing.scene.updatePosture('peer', { sheathed: true });
    run(sheathing.scene, 0.1);
    sheathing.scene.showEmote('peer', 'wave');

    expect(sheathing.started()).toEqual(['Sheathe', 'Waving']);
    expect(held(sheathing.scene)).toEqual(EMPTY);
  });

  it('plays nothing for a body that sits, stands up, or lies fallen, its hands drawn empty all along', () => {
    const { scene, started } = armedPeer();
    scene.updatePosture('peer', { pose: 'sitting' });
    run(scene, 1.5);
    scene.updatePosture('peer', { pose: 'sitting', sheathed: true });
    scene.updatePosture('peer', { sheathed: true });
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 0.3);
    scene.updatePosture('peer', {});
    run(scene, 0.3);
    expect(started()).toEqual(['Sit_Floor_Down', 'Sit_Floor_Idle', 'Sit_Floor_StandUp']);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 1.5);
    expect(held(scene)).toEqual(DRAWN);

    // Fallen while the blow that fells it is still on its way, so no fall plays yet.
    const fallen = armedPeer();
    fallen.scene.showBlow('monster:1', 'peer', true);
    fallen.scene.updateCondition('peer', 'fallen');
    fallen.scene.updatePosture('peer', { sheathed: true });
    expect(fallen.started()).toEqual([]);
    expect(held(fallen.scene)).toEqual(EMPTY);
    run(fallen.scene, 2);
    expect(fallen.started()).toEqual(['Death_A']);
  });

  it('empties the hands as the fall lands, not before, and fills them again as the dreamer is raised', () => {
    const { scene } = armedPeer();
    scene.updateCondition('peer', 'fallen');
    expect(held(scene)).toEqual(DRAWN);
    run(scene, FALL_LANDS * CLIP_SECONDS - 0.02);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, 0.04);
    expect(held(scene)).toEqual(EMPTY);
    scene.updateOutfit('peer', outfit({ mainHand: 'mace', offHand: 'shield' }));
    run(scene, 1);
    expect(held(scene)).toEqual(EMPTY);

    scene.updateCondition('peer', 'hale');
    expect(held(scene)).toEqual(DRAWN);
  });

  it('empties the hands at once for a body that comes into view fallen, and for a fall under reduced motion', () => {
    const { scene } = roomScene(room('EdariaInn'));
    scene.placeEntity(peer({ position: { x: 3.5, z: 3.5 }, outfit: outfit({ mainHand: 'sword', offHand: 'shield' }), condition: 'fallen' }));
    expect(held(scene)).toEqual(EMPTY);
    scene.tick(MAX_TICK_DELTA);
    expect(held(scene)).toEqual(EMPTY);

    const still = armedPeer({}, { reducedMotion: true });
    still.scene.updateCondition('peer', 'fallen');
    expect(held(still.scene)).toEqual(EMPTY);
  });

  it('keeps the hands empty as a dreamer who sheathed while fallen is raised', () => {
    const { scene, started } = armedPeer();
    scene.updateCondition('peer', 'fallen');
    run(scene, 2);
    scene.updatePosture('peer', { sheathed: true });
    scene.updateCondition('peer', 'hale');
    run(scene, 1);

    expect(started()).not.toContain('Draw');
    expect(held(scene)).toEqual(EMPTY);
  });

  it('draws a body that comes into view sheathed with empty hands and no clip, however often its frame comes again', () => {
    const { scene } = roomScene(room('EdariaInn'));
    const play = spyOnPlay();
    const sheathed = peer({ position: { x: 3.5, z: 3.5 }, outfit: outfit({ mainHand: 'sword', offHand: 'shield' }), posture: { sheathed: true } });
    scene.placeEntity(sheathed);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 0.5);
    scene.placeEntity(sheathed);
    run(scene, 0.5);

    expect(startedOn(scene, play, 'peer')).toEqual(['Idle']);
    expect(held(scene)).toEqual(EMPTY);
  });

  it('turns a sheathe or a draw round where it stands on a second press before its contact, the hands never changing', () => {
    const sheathing = armedPeer();
    sheathing.scene.updatePosture('peer', { sheathed: true });
    run(sheathing.scene, 0.2);
    sheathing.scene.updatePosture('peer', {});
    expect(sheathing.layer()!.timeScale).toBe(-1);
    for (let step = 0; step < 10; step += 1) {
      run(sheathing.scene, 0.1);
      expect(held(sheathing.scene)).toEqual(DRAWN);
    }
    expect(sheathing.started()).toEqual(['Sheathe']);

    const drawing = armedPeer({ sheathed: true });
    drawing.scene.updatePosture('peer', {});
    run(drawing.scene, 0.1);
    drawing.scene.updatePosture('peer', { sheathed: true });
    expect(drawing.layer('Draw')!.timeScale).toBe(-1);
    for (let step = 0; step < 10; step += 1) {
      run(drawing.scene, 0.1);
      expect(held(drawing.scene)).toEqual(EMPTY);
    }
    expect(drawing.started()).toEqual(['Draw']);
  });

  it('goes from a sheathe past its contact into Draw on a second press, as far before its contact, and ends drawn', () => {
    const { scene, started, layer } = armedPeer();
    scene.updatePosture('peer', { sheathed: true });
    run(scene, 0.5);
    expect(held(scene)).toEqual(EMPTY);
    scene.updatePosture('peer', {});

    expect(started()).toEqual(['Sheathe', 'Draw']);
    // Sheathe ran from its contact 0.5 - 8/24 s of the 9/24 s after it, so Draw starts that share of its 5/24 s before its contact.
    const before = ((0.5 - SHEATHE_CONTACT_SECONDS) / (SHEATHE_SECONDS - SHEATHE_CONTACT_SECONDS)) * DRAW_CONTACT_SECONDS;
    expect(layer('Draw')!.time).toBeCloseTo(DRAW_CONTACT_SECONDS - before, 9);
    run(scene, before - 0.02);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 0.04);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, 1);
    expect(held(scene)).toEqual(DRAWN);
    expect(layer()!.getEffectiveWeight()).toBe(0);
    expect(layer('Draw')!.isRunning()).toBe(false);
    expect(started()).toEqual(['Sheathe', 'Draw']);
  });

  it('goes from a draw past its contact into Sheathe on a second press, and ends sheathed', () => {
    const { scene, started, layer } = armedPeer({ sheathed: true });
    scene.updatePosture('peer', {});
    run(scene, 0.4);
    expect(held(scene)).toEqual(DRAWN);
    scene.updatePosture('peer', { sheathed: true });

    expect(started()).toEqual(['Draw', 'Sheathe']);
    expect(layer()!.time).toBeLessThan(SHEATHE_CONTACT_SECONDS);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, SHEATHE_CONTACT_SECONDS);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 1);
    expect(held(scene)).toEqual(EMPTY);
    expect(layer()!.isRunning()).toBe(false);
  });

  it('fades a crossfade cut or turned round partway from where it stands, so the hands never add up past whole, and plays whole after', () => {
    /** A peer whose sheathe, past its contact, crossfades three quarters of the way into the draw a second press asked for. */
    const crossfading = (): ReturnType<typeof armedPeer> => {
      const armed = armedPeer();
      armed.scene.updatePosture('peer', { sheathed: true });
      run(armed.scene, 0.5);
      armed.scene.updatePosture('peer', {});
      run(armed.scene, CLIP_TRANSITION_DURATION * 0.75);
      return armed;
    };
    /** Sheathe's and Draw's weights as `act` comes, then each hundredth of a second for 0.4 s. */
    const weightsAfter = ({ scene, layer }: ReturnType<typeof armedPeer>, act: () => void): [number, number][] => {
      const weights = (): [number, number] => [layer()!.getEffectiveWeight(), layer('Draw')!.getEffectiveWeight()];
      const seen = [weights()];
      act();
      for (let step = 0; step < 40; step += 1) {
        scene.tick(0.01);
        seen.push(weights());
      }
      return seen;
    };
    const neverPastWhole = (seen: [number, number][]): void => {
      for (const [sheathe, draw] of seen) expect(sheathe + draw).toBeLessThanOrEqual(1 + 1e-6);
    };
    const neverHeavier = (seen: number[]): void => {
      seen.forEach((weight, index) => expect(weight).toBeLessThanOrEqual(seen[index - 1] ?? weight));
    };

    const cut = crossfading();
    const cutWeights = weightsAfter(cut, () => cut.scene.showBlow('peer', 'monster:1', false));
    neverPastWhole(cutWeights);
    neverHeavier(cutWeights.map(([, draw]) => draw));
    expect(cutWeights.at(-1)).toEqual([0, 0]);
    run(cut.scene, 1);
    cut.scene.updatePosture('peer', { sheathed: true });
    run(cut.scene, 1);
    cut.scene.updatePosture('peer', {});
    run(cut.scene, CLIP_TRANSITION_DURATION + 0.01);
    expect(cut.layer('Draw')!.getEffectiveWeight()).toBe(1);

    const turned = crossfading();
    const turnedWeights = weightsAfter(turned, () => turned.scene.updatePosture('peer', { sheathed: true }));
    expect(turned.started()).toEqual(['Sheathe', 'Draw', 'Sheathe']);
    neverPastWhole(turnedWeights);
    neverHeavier(turnedWeights.map(([, draw]) => draw));
    expect(turnedWeights.at(-1)).toEqual([1, 0]);
  });

  it('fades a draw cut or turned round in the frame its crossfade began from no weight, so the hands never add up past whole', () => {
    /** A peer whose sheathe, `seconds` in, a second press turns into a draw, then `act` in the same frame; Sheathe's and Draw's weights each hundredth of a second for 0.4 s. */
    const weightsAfter = (seconds: number, act: (armed: ReturnType<typeof armedPeer>) => void): [number, number][] => {
      const armed = armedPeer();
      const { scene, layer } = armed;
      scene.updatePosture('peer', { sheathed: true });
      run(scene, seconds);
      scene.updatePosture('peer', {});
      act(armed);
      const seen: [number, number][] = [];
      for (let step = 0; step < 40; step += 1) {
        scene.tick(0.01);
        seen.push([layer()!.getEffectiveWeight(), layer('Draw')!.getEffectiveWeight()]);
      }
      return seen;
    };
    const expectDrawNeverWeighs = (seen: [number, number][]): void => {
      for (const [sheathe, draw] of seen) {
        expect(sheathe + draw).toBeLessThanOrEqual(1 + 1e-6);
        expect(draw).toBe(0);
      }
    };

    expectDrawNeverWeighs(weightsAfter(0.5, ({ scene }) => scene.showBlow('peer', 'monster:1', false)));
    // Turned at Sheathe's very contact, Draw starts at its own, so a second press turns it into Sheathe again rather than playing it back.
    expectDrawNeverWeighs(
      weightsAfter(SHEATHE_CONTACT_SECONDS, ({ scene, layer }) => {
        expect(layer('Draw')!.time).toBe(DRAW_CONTACT_SECONDS);
        scene.updatePosture('peer', { sheathed: true });
      }),
    );
  });

  it('fades out the walk a swing cuts partway into its crossfade from the weight it has, never back from whole, and in whole after', () => {
    const { scene } = armedPeer();
    scene.updatePosition('peer', { x: 3.55, z: 3.5 }, 90, 90);
    scene.tick(CLIP_TRANSITION_DURATION / 2);
    const walk = actionOn(scene, 'peer', 'Walking_A');
    const seen = [walk.getEffectiveWeight()];
    expect(seen[0]).toBeGreaterThan(0);
    expect(seen[0]).toBeLessThan(1);

    scene.showBlow('peer', 'monster:1', false);
    for (let step = 0; step < 30; step += 1) {
      scene.tick(0.01);
      seen.push(walk.getEffectiveWeight());
    }

    seen.forEach((weight, index) => expect(weight).toBeLessThanOrEqual(seen[index - 1] ?? weight));
    expect(seen.at(-1)).toBe(0);
    run(scene, CLIP_SECONDS);
    for (let step = 1; step <= 10; step += 1) {
      scene.updatePosition('peer', { x: 3.55 + step * 0.05, z: 3.5 }, 90, 90);
      scene.tick(0.05);
    }
    expect(walk.getEffectiveWeight()).toBe(1);
  });

  it('fades out the way down a swing cuts in the frame it began from no weight, so the clips never add up past whole', () => {
    const { scene } = armedPeer();
    scene.updatePosture('peer', { pose: 'sitting' });
    scene.showBlow('peer', 'monster:1', false);
    const [idle, down, swing] = ['Idle', 'Sit_Floor_Down', SLICE].map((name) => actionOn(scene, 'peer', name));
    for (let step = 0; step < 30; step += 1) {
      scene.tick(0.01);
      expect(down!.getEffectiveWeight()).toBe(0);
      expect(idle!.getEffectiveWeight() + down!.getEffectiveWeight() + swing!.getEffectiveWeight()).toBeLessThanOrEqual(1 + 1e-6);
    }
  });

  it.each([
    { label: 'a flinch', attackerId: 'monster:1', targetId: 'peer', hit: true, lands: 'Hit_A', ahead: BLADE_LANDS, clips: ['Idle', 'Hit_A'] },
    { label: 'a swing', attackerId: 'peer', targetId: 'monster:1', hit: false, lands: SLICE, ahead: 0, clips: ['Idle', 'Hit_A', SLICE] },
  ])(
    'plays $label landing on a flinch fading out with the clips weighing whole, the spine never dropping toward its rest',
    ({ attackerId, targetId, hit, lands, ahead, clips }) => {
      const { scene, started } = armedPeer();
      const playsOf = (name: string): number => started().filter((each) => each === name).length;
      scene.showBlow('monster:1', 'peer', true);
      for (let step = 0; step < 200 && playsOf('Hit_A') === 0; step += 1) scene.tick(0.01);
      const flinch = actionOn(scene, 'peer', 'Hit_A');
      /** Seconds until the flinch's fade into `Idle` is a quarter in, or since. */
      const quarterIn = (): number =>
        flinch.time < CLIP_SECONDS
          ? CLIP_SECONDS - flinch.time + CLIP_TRANSITION_DURATION / 4
          : CLIP_TRANSITION_DURATION * (flinch.getEffectiveWeight() - 0.75);
      // Struck as far ahead as the striker's clip takes to land it.
      for (let step = 0; step < 200 && quarterIn() > ahead; step += 1) scene.tick(0.01);
      const playsBefore = playsOf(lands);
      scene.showBlow(attackerId, targetId, hit);
      let fading = flinch.getEffectiveWeight();
      for (let step = 0; step < 100 && playsOf(lands) === playsBefore; step += 1) {
        fading = flinch.getEffectiveWeight();
        scene.tick(0.01);
      }
      expect(fading).toBeGreaterThan(0.5);
      expect(fading).toBeLessThan(1);

      const actions = (): THREE.AnimationAction[] => clips.flatMap((name) => actionsNamed(scene, 'peer', name));
      const spine = nodeOf(scene, 'peer').getObjectByName('spine')!;
      let was = spine.quaternion.clone();
      // A swing, which leans no spine, eases it to its rest over its crossfade, under 3° a hundredth of a second.
      for (let step = 0; step < 40; step += 1) {
        scene.tick(0.01);
        expect(actions().reduce((sum, action) => sum + (action.isScheduled() && action.enabled ? action.getEffectiveWeight() : 0), 0)).toBeCloseTo(1, 5);
        expect(THREE.MathUtils.radToDeg(spine.quaternion.angleTo(was))).toBeLessThan(3);
        was = spine.quaternion.clone();
      }
    },
  );

  /** Where the clips put the peer's hips, chest, and head, as drawn. */
  function bonesOf(scene: WorldScene): number[] {
    return ['hips', 'chest', 'head'].flatMap((name) => {
      const bone = nodeOf(scene, 'peer').getObjectByName(name)!;
      return [...bone.position.toArray(), ...bone.quaternion.toArray()];
    });
  }

  /** To within a hair, since three keeps a fade's times in single precision, so a clip it begins fading out weighs a hair under its weight at once. */
  function expectBonesAt(scene: WorldScene, bones: number[]): void {
    bonesOf(scene).forEach((value, index) => expect(value).toBeCloseTo(bones[index]!, 9));
  }

  it('holds a body a hit-pause freezes in its pose as a clip it played before fades in again, never drawing that clip whole', () => {
    const { scene, started } = armedPeer();
    scene.updatePosture('peer', { pose: 'pushups' });
    run(scene, 1);
    scene.updatePosture('peer', {});
    run(scene, 1);
    scene.showBlow('monster:1', 'peer', true);
    for (let step = 0; step < 200 && !started().includes('Hit_A'); step += 1) scene.tick(0.01);
    expect((scene as unknown as { effects: { frozen(entityId: string): boolean } }).effects.frozen('peer')).toBe(true);

    const held = bonesOf(scene);
    scene.updatePosture('peer', { pose: 'pushups' });
    expectBonesAt(scene, held);
  });

  it('turns a sheathe past its contact into Draw with the bones as drawn until the clips move on, so the two never add up past whole', () => {
    const { scene } = armedPeer();
    scene.updatePosture('peer', { sheathed: true });
    run(scene, 0.5);

    const drawn = bonesOf(scene);
    scene.updatePosture('peer', {});
    expectBonesAt(scene, drawn);
  });

  describe('every change of clips', () => {
    /**
     * One action of the peer's mixer as it last drew it: its clip's name, an upper-body layer's after a
     * `+`, how much it weighs, where it is in its clip and how fast it moves, and whether it loops or is an
     * upper-body layer, which adds to the clips under it. A clip drawn twice at once plays as two copies,
     * each an action of its own.
     */
    type Drawn = {
      readonly name: string;
      readonly weight: number;
      readonly time: number;
      readonly timeScale: number;
      readonly duration: number;
      readonly loops: boolean;
      readonly layered: boolean;
    };

    /** Every action the peer's mixer holds, by its clip's id, as drawn now. One no longer played weighs nothing. */
    function drawnClips(scene: WorldScene): Map<string, Drawn> {
      return drawnOn(mixerOf(scene, 'peer'));
    }

    /** Every action a mixer holds, by its clip's id, as drawn now. One no longer played weighs nothing. */
    function drawnOn(mixer: THREE.AnimationMixer): Map<string, Drawn> {
      return new Map(
        actionsOf(mixer).map((action) => {
          const layered = action.blendMode === THREE.AdditiveAnimationBlendMode;
          const drawn = {
            name: `${layered ? '+' : ''}${action.getClip().name}`,
            weight: action.isScheduled() && action.enabled ? action.getEffectiveWeight() : 0,
            time: action.time,
            timeScale: action.timeScale,
            duration: action.getClip().duration,
            loops: action.loop === THREE.LoopRepeat,
            layered,
          };
          return [action.getClip().uuid, drawn];
        }),
      );
    }

    /** The copies of a clip of `name` a frame draws, heaviest first. */
    const copiesIn = (frame: Map<string, Drawn>, name: string): Drawn[] =>
      [...frame.values()].filter((clip) => clip.name === name && clip.weight > 0).sort((a, b) => b.weight - a.weight);

    /** How much the copies of a clip of `name` weigh together in a frame. */
    const weightIn = (frame: Map<string, Drawn>, name: string): number => copiesIn(frame, name).reduce((sum, clip) => sum + clip.weight, 0);

    /** The frames the scene is run in: a millisecond each, so a crossfade, the shortest 0.2 s, moves a falling clip at most 0.005 a frame. */
    const FRAME = 0.001;
    const MOST_A_FRAME = FRAME / CLIP_TRANSITION_DURATION + 1e-5;

    /**
     * How far, at most, a frame moves the body as drawn, in metres: its node, less however far its
     * position moved, and its hips in the space. A shift eases the node a few centimetres over a tenth
     * of a second at the least, and the clips move the hips a fraction of that in a millisecond, so a
     * shift that jumps crosses it.
     */
    const MOST_A_FRAME_DRAWN = { node: 0.002, hips: 0.003 };

    /**
     * How far, at most, a frame moves the bones the test clips move: the hips and the head, in model
     * units, and the spine and the chest, in degrees. A clip's own motion moves them a fraction of that in
     * a millisecond, and a crossfade's a frame's share of the distance between two clips, so a clip drawn
     * set back in time, or a weight that jumps, crosses it.
     */
    const MOST_A_FRAME_MOVES = { metres: 0.002, degrees: 0.5 };

    /**
     * How far, at most, a frame turns the hips, in degrees. A crossfade between standing and push-ups
     * turns them up to 105° over 0.2 s, about half a degree a millisecond, and three blending a face-up
     * clip with a face-down one flips them tens of degrees in one, where the shorter way between the two
     * swaps sides.
     */
    const MOST_A_FRAME_ROLLS = 2;

    /**
     * Where the clips put the peer's hips and head, and how they turn its spine and chest; and where its
     * node stands and its hips are drawn in the space, each less its position, the hips without the jolt
     * a blow staggers the body by.
     */
    function poseOf(scene: WorldScene): {
      places: THREE.Vector3[];
      turns: THREE.Quaternion[];
      roll: THREE.Quaternion;
      node: THREE.Vector3;
      hips: THREE.Vector3;
    } {
      const bone = (name: string): THREE.Object3D => nodeOf(scene, 'peer').getObjectByName(name)!;
      const node = nodeOf(scene, 'peer');
      node.updateWorldMatrix(true, false);
      const { position, jolt } = entityStateOf(scene, 'peer');
      const at = node.getWorldPosition(new THREE.Vector3()).sub(new THREE.Vector3(position.x, 0, position.z));
      return {
        places: ['hips', 'head'].map((name) => bone(name).position.clone()),
        turns: ['spine', 'chest'].map((name) => bone(name).quaternion.clone()),
        roll: bone('hips').quaternion.clone(),
        node: at,
        hips: jolt.worldToLocal(boneOf(scene, 'peer', 'hips')).add(at),
      };
    }

    /**
     * Watches the peer's clips from now on: the answer runs the scene for `seconds` a frame at a time and
     * answers what each frame drew. In every frame, whatever was asked of the scene since the last, no
     * pose drawn jumps:
     * - every action falls by no more than a frame's crossfade, and rises by no more than that on an
     *   upper-body layer, or on the body's own by what its other clips fall by, but an upper-body layer at
     *   either end of its clip, where it adds nothing to the clips under it;
     * - every action drawn in both frames moves on in its clip by no more than the frame, round its loop
     *   for a loop, so none drawn is set back or forward;
     * - the bones move no further than a frame moves them (`MOST_A_FRAME_MOVES`), the hips turn no
     *   further (`MOST_A_FRAME_ROLLS`), and the node and the hips as drawn in the space move no further
     *   (`MOST_A_FRAME_DRAWN`);
     * - the body's own clips weigh whole together, and the upper-body layers no more than whole.
     */
    function seamless(scene: WorldScene): (seconds: number) => Map<string, Drawn>[] {
      let was = drawnClips(scene);
      let pose = poseOf(scene);
      return (seconds) =>
        Array.from({ length: Math.round(seconds / FRAME) }, () => {
          scene.tick(FRAME);
          const is = drawnClips(scene);
          const ids = [...new Set([...was.keys(), ...is.keys()])];
          const change = (id: string): number => (is.get(id)?.weight ?? 0) - (was.get(id)?.weight ?? 0);
          const layered = (id: string): boolean => (is.get(id) ?? was.get(id)!).layered;
          const bodyFalls = ids.reduce((sum, id) => sum + (layered(id) ? 0 : Math.max(0, -change(id))), 0);
          for (const id of ids) {
            const before = was.get(id);
            const now = is.get(id);
            const name = now?.name ?? before!.name;
            const atAnEnd = now !== undefined && now.layered && (now.time <= FRAME * 1.5 || now.time >= now.duration - FRAME * 1.5);
            const most = change(id) > 0 && !layered(id) ? bodyFalls + 1e-9 : MOST_A_FRAME;
            if (!atAnEnd) expect(Math.abs(change(id)), name).toBeLessThanOrEqual(most);
            if (before === undefined || now === undefined || before.weight === 0 || now.weight === 0) continue;
            const moved = Math.abs(now.time - before.time);
            const along = now.loops ? Math.min(moved, now.duration - moved) : moved;
            expect(along, `${name} moved in its clip`).toBeLessThanOrEqual(FRAME * Math.max(Math.abs(before.timeScale), Math.abs(now.timeScale)) + 1e-6);
          }
          const sum = (layered: boolean): number => [...is.values()].reduce((total, clip) => total + (clip.layered === layered ? clip.weight : 0), 0);
          expect(sum(false)).toBeCloseTo(1, 5);
          expect(sum(true)).toBeLessThanOrEqual(1 + 1e-5);
          const next = poseOf(scene);
          next.places.forEach((place, index) => expect(place.distanceTo(pose.places[index]!)).toBeLessThan(MOST_A_FRAME_MOVES.metres));
          next.turns.forEach((turn, index) => expect(THREE.MathUtils.radToDeg(turn.angleTo(pose.turns[index]!))).toBeLessThan(MOST_A_FRAME_MOVES.degrees));
          expect(THREE.MathUtils.radToDeg(next.roll.angleTo(pose.roll)), 'the hips turned').toBeLessThan(MOST_A_FRAME_ROLLS);
          expect(next.node.distanceTo(pose.node), 'the node').toBeLessThan(MOST_A_FRAME_DRAWN.node);
          expect(next.hips.distanceTo(pose.hips), 'the hips').toBeLessThan(MOST_A_FRAME_DRAWN.hips);
          was = is;
          pose = next;
          return is;
        });
    }

    /** Runs `step` a frame at a time until `done`, at most `seconds`, and answers whether it came. */
    function runUntil(step: (seconds: number) => unknown, done: () => boolean, seconds = 2): boolean {
      for (let frame = 0; frame < seconds / FRAME && !done(); frame += 1) step(FRAME);
      return done();
    }

    /**
     * Runs the scene a frame at a time for `seconds`, the peer's node and its hips in the space moving no
     * further a frame than `MOST_A_FRAME_DRAWN`, whatever its position does, for a change whose clips
     * move bones further a frame than `seamless` holds them to.
     */
    function steady(scene: WorldScene): (seconds: number) => void {
      const drawn = (): { node: THREE.Vector3; hips: THREE.Vector3 } => ({ node: nodeOf(scene, 'peer').position.clone(), hips: boneOf(scene, 'peer', 'hips') });
      let was = drawn();
      return (seconds) => {
        for (let frame = 0; frame < Math.round(seconds / FRAME); frame += 1) {
          scene.tick(FRAME);
          const is = drawn();
          expect(is.node.distanceTo(was.node), 'the node').toBeLessThan(MOST_A_FRAME_DRAWN.node);
          expect(is.hips.distanceTo(was.hips), 'the hips').toBeLessThan(MOST_A_FRAME_DRAWN.hips);
          was = is;
        }
      };
    }

    const hips = (scene: WorldScene): number => nodeOf(scene, 'peer').getObjectByName('hips')!.position.y;
    const frozen = (scene: WorldScene): boolean => (scene as unknown as { effects: { frozen(entityId: string): boolean } }).effects.frozen('peer');

    it('stands up 20 ms into push-ups from as far into them as the crossfade came, the hips rising from there and never dropping', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'pushups' });
      step(0.02);
      expect(weightIn(drawnClips(scene), 'Push_Ups')).toBeCloseTo(0.1, 3);
      const released = hips(scene);
      expect(released).toBeCloseTo(STANDING.hips[1] * 0.9 + SITTING.hips[1] * 0.1, 4);

      scene.updatePosture('peer', {});
      const risen: number[] = [];
      const frames = Array.from({ length: (POSE_RELEASE_SECONDS + 0.05) / FRAME }, () => {
        const [frame] = step(FRAME);
        risen.push(hips(scene));
        return frame!;
      });

      expect(weightIn(frames[0]!, 'Push_Ups')).toBeCloseTo(0.1 * (1 - FRAME / POSE_RELEASE_SECONDS), 4);
      expect(weightIn(frames[0]!, 'Idle')).toBeCloseTo(0.9 + 0.1 * (FRAME / POSE_RELEASE_SECONDS), 4);
      risen.forEach((height, index) => expect(height).toBeGreaterThanOrEqual((risen[index - 1] ?? released) - 1e-6));
      expect(weightIn(frames.at(-1)!, 'Idle')).toBe(1);
      expect(risen.at(-1)).toBeCloseTo(STANDING.hips[1], 6);
    });

    /**
     * Strikes the peer twice, the second blow `gap` seconds after the first, and runs it until the second
     * flinch has begun: the flinch's weight in the frame before, and the copies of it drawn in the frame it
     * begins, the one it began as last.
     */
    function flinchTwice(gap: number): { scene: WorldScene; step: (seconds: number) => Map<string, Drawn>[]; before: number; begun: Drawn[] } {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.showBlow('monster:1', 'peer', true);
      step(gap);
      scene.showBlow('monster:1', 'peer', true);
      let before = 0;
      let frame = drawnClips(scene);
      for (let frames = 0; frames < 2 / FRAME && copiesIn(frame, 'Hit_A').length < 2; frames += 1) {
        before = weightIn(frame, 'Hit_A');
        [frame] = step(FRAME) as [Map<string, Drawn>];
      }
      const begun = copiesIn(frame, 'Hit_A').sort((a, b) => b.time - a.time);
      expect(begun).toHaveLength(2);
      return { scene, step, before, begun };
    }

    it.each([
      { label: 'still fading in', gap: 0.15, from: [0.4, 0.6] },
      { label: 'playing whole', gap: 0.5, from: [1, 1] },
    ])('starts a flinch landing on one $label as a copy from no weight, the first playing on as it fades', ({ gap, from: [least, most] }) => {
      const { scene, step, before, begun } = flinchTwice(gap);
      const [first, second] = begun as [Drawn, Drawn];

      expect(before).toBeGreaterThanOrEqual(least! - 1e-6);
      expect(before).toBeLessThanOrEqual(most! + 1e-6);
      // The second starts from its first frame, plus the one frame it has played, and takes up what the
      // first gives up and what is left of Idle, which falls on toward its own deadline.
      const frame = FRAME / CLIP_TRANSITION_DURATION;
      expect(second.time).toBeCloseTo(FRAME, 6);
      expect(first.weight).toBeCloseTo(before * (1 - frame), 4);
      expect(second.weight).toBeCloseTo(before * frame + Math.min(frame, 1 - before), 4);
      expect(first.time).toBeGreaterThan(gap - 0.1);
      expect(runUntil(step, () => weightIn(drawnClips(scene), 'Hit_A') === 1 && copiesIn(drawnClips(scene), 'Hit_A').length === 1, 0.5)).toBe(true);
      expect(copiesIn(drawnClips(scene), 'Hit_A')[0]!.time).toBeCloseTo(CLIP_TRANSITION_DURATION, 1);
    });

    it('starts a third flinch while both before it are still drawn as a third copy, none of the three set back', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.showBlow('monster:1', 'peer', true);
      step(0.15);
      scene.showBlow('monster:1', 'peer', true);
      step(0.15);
      scene.showBlow('monster:1', 'peer', true);
      let most = 0;
      expect(
        runUntil(
          step,
          () => {
            most = Math.max(most, copiesIn(drawnClips(scene), 'Hit_A').length);
            return most === 3;
          },
          BLADE_LANDS + 0.5,
        ),
      ).toBe(true);
      step(CLIP_TRANSITION_DURATION + 0.05);
      expect(copiesIn(drawnClips(scene), 'Hit_A')).toHaveLength(1);
    });

    it('starts a flinch over one still fading out as a copy, the clips weighing whole together', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      const flinch = (): Map<string, Drawn> => drawnClips(scene);
      scene.showBlow('monster:1', 'peer', true);
      expect(runUntil(step, () => weightIn(flinch(), 'Hit_A') > 0)).toBe(true);
      // Struck again as far ahead of the flinch's fade into Idle being a quarter in as the Ghost's swing takes to land.
      expect(runUntil(step, () => copiesIn(flinch(), 'Hit_A')[0]!.time >= CLIP_SECONDS + CLIP_TRANSITION_DURATION / 4 - BLADE_LANDS)).toBe(true);
      scene.showBlow('monster:1', 'peer', true);
      let fading = weightIn(flinch(), 'Hit_A');
      expect(runUntil(step, () => copiesIn(flinch(), 'Hit_A').length === 2 || ((fading = weightIn(flinch(), 'Hit_A')), false))).toBe(true);

      expect(fading).toBeGreaterThan(0.7);
      expect(fading).toBeLessThan(0.8);
      const restarted = flinch();
      expect(weightIn(restarted, 'Hit_A')).toBeCloseTo(fading, 2);
      expect(weightIn(restarted, 'Idle')).toBeCloseTo(1 - fading, 2);
      expect(copiesIn(restarted, 'Hit_A')[1]!.time).toBeCloseTo(FRAME, 6);
      expect(runUntil(step, () => weightIn(flinch(), 'Hit_A') === 1 && copiesIn(flinch(), 'Hit_A').length === 1, CLIP_TRANSITION_DURATION + 0.1)).toBe(true);
    });

    it('sits and swings in one frame, the way down never weighing anything and the swing rising from nothing', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'sitting' });
      scene.showBlow('peer', 'monster:1', false);
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);

      for (const frame of frames) expect(weightIn(frame, 'Sit_Floor_Down')).toBe(0);
      expect(weightIn(frames[0]!, SLICE)).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(weightIn(frames.at(-1)!, SLICE)).toBe(1);
    });

    it('fades out a walk a swing cuts halfway into its crossfade from half, and the idle under it with it', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosition('peer', { x: 3.55, z: 3.5 }, 90, 90);
      step(CLIP_TRANSITION_DURATION / 2);
      expect(weightIn(drawnClips(scene), 'Walking_A')).toBeCloseTo(0.5, 3);

      scene.showBlow('peer', 'monster:1', false);
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);

      expect(weightIn(frames[0]!, 'Walking_A')).toBeCloseTo(0.5 * (1 - FRAME / CLIP_TRANSITION_DURATION), 4);
      // Idle keeps the deadline it began to fall toward as the walk came, and is gone halfway through the swing's crossfade.
      expect(weightIn(frames[0]!, 'Idle')).toBeCloseTo(0.5 - FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(weightIn(frames[CLIP_TRANSITION_DURATION / 2 / FRAME]!, 'Idle')).toBe(0);
      expect(weightIn(frames.at(-1)!, 'Walking_A')).toBe(0);
      expect(weightIn(frames.at(-1)!, SLICE)).toBe(1);
    });

    it('waves again 20 ms into a wave as a copy from no weight, the first playing on as it fades with the idle', () => {
      const { scene } = armedPeer({}, { hands: {} });
      const step = seamless(scene);
      scene.showEmote('peer', 'wave');
      step(0.02);
      expect(weightIn(drawnClips(scene), 'Waving')).toBeCloseTo(0.1, 3);

      scene.showEmote('peer', 'wave');
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);

      const [first, second] = copiesIn(frames[0]!, 'Waving').sort((a, b) => b.time - a.time) as [Drawn, Drawn];
      expect(first.time).toBeCloseTo(0.021, 6);
      expect(first.weight).toBeCloseTo(0.1 * (1 - FRAME / CLIP_TRANSITION_DURATION), 4);
      expect(second.time).toBeCloseTo(FRAME, 6);
      // Idle falls on toward the deadline it had as the first wave came.
      expect(weightIn(frames[0]!, 'Idle')).toBeCloseTo(0.9 - FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(second.weight).toBeCloseTo(1.1 * (FRAME / CLIP_TRANSITION_DURATION), 4);
      expect(weightIn(frames.at(-1)!, 'Waving')).toBe(1);
      expect(copiesIn(frames.at(-1)!, 'Waving')).toHaveLength(1);
    });

    it('holds a body a hit-pause freezes in its pose through every posture that comes during it, writing no bone, and moves it on from there once the pause ends', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.showBlow('monster:1', 'peer', true);
      expect(runUntil(step, () => frozen(scene))).toBe(true);
      const held = bonesOf(scene);
      const mixer = mixerOf(scene, 'peer');
      const update = vi.spyOn(THREE.AnimationMixer.prototype, 'update');
      const updates = (): number => update.mock.contexts.filter((context) => context === mixer).length;

      for (const posture of [{ pose: 'pushups' }, {}, { pose: 'sitting' }, { pose: 'lying' }, { pose: 'pushups' }, {}] as const) {
        scene.updatePosture('peer', posture);
        expectBonesAt(scene, held);
        step(FRAME);
        expect(frozen(scene)).toBe(true);
        expectBonesAt(scene, held);
      }
      // The frame the pause ends in has already passed the body's clips over, so the bones move only in the next.
      while (frozen(scene)) {
        step(FRAME);
        expectBonesAt(scene, held);
      }
      expect(updates()).toBe(0);
      step(FRAME);
      expect(updates()).toBe(1);
      expect(Math.abs(hips(scene) - held[1]!)).toBeLessThan(0.005);
      step(0.5);
    });

    it('holds a body a hit-pause freezes in its pose through a cheer started over during it, the copy rising once the pause ends', () => {
      const { scene } = armedPeer({}, { hands: {} });
      const step = seamless(scene);
      scene.showEmote('peer', 'cheer');
      step(0.4);
      scene.showBlow('monster:1', 'peer', true);
      expect(runUntil(step, () => frozen(scene))).toBe(true);
      expect(weightIn(drawnClips(scene), 'Cheering')).toBe(1);
      expect(hips(scene)).toBeGreaterThan(STANDING.hips[1] + 0.03);
      const held = bonesOf(scene);

      scene.showEmote('peer', 'cheer');
      expectBonesAt(scene, held);
      while (frozen(scene)) {
        step(FRAME);
        expectBonesAt(scene, held);
      }
      const [frame] = step(FRAME) as [Map<string, Drawn>];
      const [first, second] = copiesIn(frame, 'Cheering') as [Drawn, Drawn];
      expect(first.weight).toBeCloseTo(1 - MOST_A_FRAME, 3);
      expect(first.time).toBeGreaterThan(0.4);
      expect(second.time).toBeCloseTo(FRAME, 6);
      expect(Math.abs(hips(scene) - held[1]!)).toBeLessThan(0.001);
    });

    it('lies down again partway into getting up from where the way down is, the hips never jumping', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      step(1);
      scene.updatePosture('peer', {});
      step(0.05);
      const [lyingDown] = copiesIn(drawnClips(scene), 'Lie_Down') as [Drawn];
      expect(lyingDown.weight).toBeCloseTo(0.75, 2);

      scene.updatePosture('peer', { pose: 'lying' });
      const frames = step(POSE_CHANGE_SECONDS);

      const after = frames.at(-1)!;
      expect(copiesIn(after, 'Lie_Down')).toHaveLength(1);
      expect(copiesIn(after, 'Lie_Down')[0]!.time).toBeCloseTo(lyingDown.time + POSE_CHANGE_SECONDS, 4);
      expect(weightIn(after, 'Lie_Down')).toBeCloseTo(1, 6);
      expect(weightIn(after, 'Lie_StandUp')).toBeCloseTo(0, 6);
    });

    it('starts a draw after a draw turned round has played back to its start from nothing, under the sheathe fading out, so the hands never weigh past whole', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { sheathed: true });
      step(0.5);
      scene.updatePosture('peer', {});
      step(0.005);
      scene.updatePosture('peer', { sheathed: true });
      expect(runUntil(step, () => weightIn(drawnClips(scene), '+Draw') === 0)).toBe(true);
      const sheathing = weightIn(drawnClips(scene), '+Sheathe');
      expect(sheathing).toBeGreaterThan(0.3);
      expect(sheathing).toBeLessThan(0.45);

      scene.updatePosture('peer', {});
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);

      const hands = frames.map((frame) => weightIn(frame, '+Sheathe') + weightIn(frame, '+Draw'));
      expect(weightIn(frames[0]!, '+Draw')).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(Math.max(...hands)).toBeCloseTo(1, 5);
      expect(Math.max(...hands)).toBeLessThanOrEqual(1 + 1e-6);
      expect(weightIn(frames.at(-1)!, '+Draw')).toBe(1);
      expect(weightIn(frames.at(-1)!, '+Sheathe')).toBe(0);
    });

    it('turns a sheathe back into a draw while that draw still fades out as a copy, the draw fading out playing on', () => {
      const { scene } = armedPeer({ sheathed: true });
      const step = seamless(scene);
      scene.updatePosture('peer', {});
      step(0.3);
      // Past the draw's contact, so the sheathe takes over, and past the sheathe's in turn before the draw has faded out.
      scene.updatePosture('peer', { sheathed: true });
      step(0.1);
      const [fading] = copiesIn(drawnClips(scene), '+Draw') as [Drawn];
      expect(fading.weight).toBeCloseTo(0.5, 2);
      expect(fading.time).toBeCloseTo(0.4, 2);

      scene.updatePosture('peer', {});
      const [frame] = step(FRAME) as [Map<string, Drawn>];

      const [first, second] = copiesIn(frame, '+Draw').sort((a, b) => b.time - a.time) as [Drawn, Drawn];
      expect(first.time).toBeCloseTo(fading.time + FRAME, 6);
      // It falls on toward the deadline it had as the sheathe took over.
      expect(first.weight).toBeCloseTo(fading.weight - FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(second.time).toBeLessThan(DRAW_CONTACT_SECONDS);
      expect(second.weight).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(weightIn(frame, '+Draw') + weightIn(frame, '+Sheathe')).toBeLessThanOrEqual(1 + 1e-6);
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);
      expect(copiesIn(frames.at(-1)!, '+Draw')).toHaveLength(1);
      expect(weightIn(frames.at(-1)!, '+Draw')).toBe(1);
    });

    it('starts the sheathe a second press turns a draw toward, near its contact, from nothing once the sheathe before has played out, the chest never jumping', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { sheathed: true });
      step(0.57);
      scene.updatePosture('peer', {});
      step(0.14);
      // The sheathe the draw took over from has played to its end, so it is drawn nowhere.
      expect(weightIn(drawnClips(scene), '+Sheathe')).toBe(0);
      const drawing = weightIn(drawnClips(scene), '+Draw');
      expect(drawing).toBeCloseTo(0.7, 3);

      scene.updatePosture('peer', { sheathed: true });
      const [frame] = step(FRAME) as [Map<string, Drawn>];

      const [sheathing] = copiesIn(frame, '+Sheathe') as [Drawn];
      expect(sheathing.time).toBeGreaterThan(SHEATHE_CONTACT_SECONDS - 0.01);
      expect(sheathing.time).toBeLessThan(SHEATHE_CONTACT_SECONDS);
      expect(sheathing.weight).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(weightIn(frame, '+Draw')).toBeCloseTo(drawing * (1 - FRAME / CLIP_TRANSITION_DURATION), 4);
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);
      expect(weightIn(frames.at(-1)!, '+Draw')).toBe(0);
      step(0.5);
    });

    it('lets each wave of a burst 150 ms apart fall by its own deadline, so at most three are drawn at once', () => {
      const { scene } = armedPeer({}, { hands: {} });
      const step = seamless(scene);
      const gap = 0.15;
      const bound = Math.ceil(CLIP_TRANSITION_DURATION / gap) + 1;
      /** When each copy of the wave began to fall, by its clip's id. */
      const fallingSince = new Map<string, number>();
      let clock = 0;
      let last = drawnClips(scene);
      let most = 0;
      const watch = (seconds: number): void => {
        for (const frame of step(seconds)) {
          clock += FRAME;
          for (const [id, drawn] of frame) {
            if (drawn.name !== 'Waving') continue;
            if (drawn.weight === 0) fallingSince.delete(id);
            else if (drawn.weight < (last.get(id)?.weight ?? 0) && !fallingSince.has(id)) fallingSince.set(id, clock - FRAME);
            const since = fallingSince.get(id);
            if (since !== undefined) expect(clock - since, 'falling past its deadline').toBeLessThanOrEqual(CLIP_TRANSITION_DURATION + FRAME * 1.5);
          }
          most = Math.max(most, copiesIn(frame, 'Waving').length);
          last = frame;
        }
      };
      for (let wave = 0; wave < 8; wave += 1) {
        scene.showEmote('peer', 'wave');
        watch(gap);
      }
      watch(CLIP_SECONDS + CLIP_TRANSITION_DURATION + 0.05);

      expect(most).toBe(bound);
      expect(weightIn(last, 'Idle')).toBe(1);
      expect(copiesIn(last, 'Waving')).toHaveLength(0);
    });

    it.each([
      { label: 'a flinch', name: 'Hit_A', act: (scene: WorldScene) => scene.showBlow('monster:1', 'peer', true) },
      { label: 'a wave', name: 'Waving', act: (scene: WorldScene) => scene.showEmote('peer', 'wave') },
    ])('plays $label started over as a copy once through, and ends on Idle whole with no copy drawn', ({ name, act }) => {
      const { scene } = armedPeer({}, { hands: {} });
      const step = seamless(scene);
      act(scene);
      expect(runUntil(step, () => weightIn(drawnClips(scene), name) > 0.5)).toBe(true);
      act(scene);
      expect(runUntil(step, () => copiesIn(drawnClips(scene), name).length === 2)).toBe(true);

      const frames = step(CLIP_SECONDS + CLIP_TRANSITION_DURATION + 0.2);

      expect(weightIn(frames.at(-1)!, 'Idle')).toBe(1);
      expect(copiesIn(frames.at(-1)!, name)).toHaveLength(0);
    });

    it('holds no more copies of a clip than restarts 150 ms apart draw at once, however long they go on', () => {
      const { scene } = armedPeer({}, { hands: {} });
      for (let wave = 0; wave < 40; wave += 1) {
        scene.showEmote('peer', 'wave');
        run(scene, 0.15);
      }
      expect(actionsNamed(scene, 'peer', 'Waving').length).toBeLessThanOrEqual(Math.ceil(CLIP_TRANSITION_DURATION / 0.15) + 1);
    });

    /** How high the peer's node stands over the inn's floor. */
    const liftOf = (scene: WorldScene): number => nodeOf(scene, 'peer').position.y;

    /**
     * Whether a frame draws a face-down clip and a face-up one at once: `Push_Ups` with lying's or
     * sit-ups' clips, a way up held at its end aside, which stands.
     */
    function overturned(frame: Map<string, Drawn>): boolean {
      const faceUp = ['Lie_Down', 'Lie_Idle', 'Lie_StandUp', 'Sit_Ups'].some((name) =>
        copiesIn(frame, name).some((clip) => clip.name !== 'Lie_StandUp' || clip.time < clip.duration),
      );
      return faceUp && weightIn(frame, 'Push_Ups') > 0;
    }

    /** How many seconds into `frames` the clip of `name` is first drawn, or `undefined` for never. */
    function firstDrawn(frames: Map<string, Drawn>[], name: string): number | undefined {
      const index = frames.findIndex((frame) => weightIn(frame, name) > 0);
      return index < 0 ? undefined : (index + 1) * FRAME;
    }

    it('turns over from lying into push-ups by the way up, then fades into push-ups from standing, never drawing the two at once', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      step(3.5);
      scene.updatePosture('peer', { pose: 'pushups' });
      const frames = step(LIE_STAND_UP_SECONDS + CLIP_TRANSITION_DURATION + 0.1);

      expect(weightIn(frames[0]!, 'Lie_StandUp')).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(frames.filter(overturned)).toEqual([]);
      // Push-ups begin once the way up stands, a frame after its end, and take what it leaves free.
      expect(firstDrawn(frames, 'Push_Ups')).toBeCloseTo(LIE_STAND_UP_SECONDS, 2);
      expect(firstDrawn(frames, 'Push_Ups')).toBeGreaterThan(LIE_STAND_UP_SECONDS);
      const midway = frames[Math.round(LIE_STAND_UP_SECONDS / 2 / FRAME)]!;
      expect(weightIn(midway, 'Lie_StandUp')).toBe(1);
      expect(scene.drawnPosed('peer')).toBe(true);
      expect(weightIn(frames.at(-1)!, 'Push_Ups')).toBeCloseTo(1, 6);
    });

    it.each([
      { from: 'pushups', to: 'lying', fromClip: 'Push_Ups', toClip: 'Lie_Down' },
      { from: 'situps', to: 'pushups', fromClip: 'Sit_Ups', toClip: 'Push_Ups' },
    ] as const)('turns over from $from into $to by the release into standing, then the new pose', ({ from, to, fromClip, toClip }) => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: from });
      step(1);
      scene.updatePosture('peer', { pose: to });
      const frames = step(POSE_RELEASE_SECONDS + CLIP_TRANSITION_DURATION + 0.1);

      expect(weightIn(frames[0]!, fromClip)).toBeCloseTo(1 - FRAME / POSE_RELEASE_SECONDS, 4);
      expect(weightIn(frames[0]!, 'Idle')).toBeCloseTo(FRAME / POSE_RELEASE_SECONDS, 4);
      expect(frames.filter(overturned)).toEqual([]);
      expect(firstDrawn(frames, toClip)).toBeCloseTo(POSE_RELEASE_SECONDS, 2);
      expect(firstDrawn(frames, toClip)).toBeGreaterThan(POSE_RELEASE_SECONDS);
      expect(scene.drawnPosed('peer')).toBe(true);
      expect(weightIn(frames.at(-1)!, toClip)).toBeCloseTo(1, 6);
    });

    it('takes lying up again 150 ms after push-ups came 2.8 s into lying down, push-ups never drawn and the hips never flipping', () => {
      const { scene } = armedPeer({}, { people: 'umbrae' });
      const floor = liftOf(scene);
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      step(2.8);
      scene.updatePosture('peer', { pose: 'pushups' });
      const rising = step(0.15);
      // The way up takes over, and holds the lift whole, since it leaves the floor only later.
      expect(weightIn(rising.at(-1)!, 'Lie_StandUp')).toBeCloseTo(0.75, 3);
      expect(weightIn(rising.at(-1)!, 'Lie_Down')).toBeCloseTo(0.25, 3);
      expect(liftOf(scene) - floor).toBeCloseTo(LYING_LIFT.umbrae, 6);
      const lyingDown = actionOn(scene, 'peer', 'Lie_Down');

      scene.updatePosture('peer', { pose: 'lying' });
      expect(lyingDown.time).toBeCloseTo(2.95, 6);
      const lying = step(1);

      expect([...rising, ...lying].map((frame) => weightIn(frame, 'Push_Ups'))).toEqual([...rising, ...lying].map(() => 0));
      expect(weightIn(lying.at(-1)!, 'Lie_Idle')).toBeCloseTo(1, 6);
      expect(liftOf(scene) - floor).toBeCloseTo(LYING_LIFT.umbrae, 6);
    });

    it.each([
      { from: 'lying', to: 'pushups', after: 0.5, then: { pose: 'lying' }, ends: 'Lie_Idle' },
      { from: 'lying', to: 'pushups', after: 0.5, then: {}, ends: 'Idle' },
      { from: 'lying', to: 'pushups', after: 0.5, then: { pose: 'sitting' }, ends: 'Sit_Floor_Idle' },
      { from: 'pushups', to: 'lying', after: 0.1, then: { pose: 'pushups' }, ends: 'Push_Ups' },
      { from: 'pushups', to: 'lying', after: 0.1, then: {}, ends: 'Idle' },
      { from: 'pushups', to: 'lying', after: 0.1, then: { pose: 'situps' }, ends: 'Sit_Ups' },
    ] as const)('takes $then over $after s into turning over from $from into $to, ending in $ends', ({ from, to, after, then, ends }) => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: from });
      step(3.5);
      scene.updatePosture('peer', { pose: to });
      const between = step(after);
      scene.updatePosture('peer', then);
      const frames = step(LIE_STAND_UP_SECONDS + 1.5);

      expect([...between, ...frames].filter(overturned)).toEqual([]);
      expect(weightIn(frames.at(-1)!, ends)).toBeCloseTo(1, 6);
      expect(scene.drawnPosed('peer')).toBe(ends !== 'Idle');
    });

    it('lies down after a wave cut push-ups only once push-ups have fallen, never drawing the two at once', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'pushups' });
      step(1);
      scene.showEmote('peer', 'wave');
      const waving = step(0.05);
      scene.updatePosture('peer', { pose: 'lying' });
      const frames = step(3.5);

      expect([...waving, ...frames].filter(overturned)).toEqual([]);
      // Push-ups fall over the wave's crossfade, and the way down begins a frame after.
      expect(firstDrawn([...waving, ...frames], 'Lie_Down')).toBeCloseTo(CLIP_TRANSITION_DURATION, 2);
      expect(firstDrawn([...waving, ...frames], 'Lie_Down')).toBeGreaterThan(CLIP_TRANSITION_DURATION);
      expect(weightIn(frames.at(-1)!, 'Lie_Idle')).toBeCloseTo(1, 6);
      expect(scene.drawnPosed('peer')).toBe(true);
    });

    it.each([
      { from: 'sitting', to: 'lying', fromClip: 'Sit_Floor_Idle', toClip: 'Lie_Down', standUp: 'Sit_Floor_StandUp' },
      { from: 'lying', to: 'situps', fromClip: 'Lie_Idle', toClip: 'Sit_Ups', standUp: 'Lie_StandUp' },
    ] as const)('fades from $from straight into $to, neither lying the other way up', ({ from, to, fromClip, toClip, standUp }) => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: from });
      step(3.5);
      scene.updatePosture('peer', { pose: to });
      const frames = step(POSE_CHANGE_SECONDS);

      const halfway = frames[Math.round(POSE_CHANGE_SECONDS / 2 / FRAME) - 1]!;
      expect(weightIn(halfway, fromClip)).toBeCloseTo(0.5, 6);
      expect(weightIn(halfway, toClip)).toBeCloseTo(0.5, 6);
      expect(frames.map((frame) => weightIn(frame, standUp))).toEqual(frames.map(() => 0));
      expect(weightIn(frames.at(-1)!, toClip)).toBeCloseTo(1, 6);
    });

    it('stands up again 100 ms after lying down 1.4 s into getting up, the way up going on from where it is and the node never jumping', () => {
      const { scene } = armedPeer({}, { people: 'umbrae' });
      const floor = liftOf(scene);
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      step(3.5);
      expect(liftOf(scene) - floor).toBeCloseTo(LYING_LIFT.umbrae, 6);
      scene.updatePosture('peer', {});
      step(1.4);
      const lifted = liftOf(scene) - floor;
      expect(lifted).toBeGreaterThan(LYING_LIFT.umbrae / 2);
      expect(lifted).toBeLessThan(LYING_LIFT.umbrae);
      scene.updatePosture('peer', { pose: 'lying' });
      step(0.1);

      scene.updatePosture('peer', {});
      const standingUp = actionOn(scene, 'peer', 'Lie_StandUp');
      expect(standingUp.time).toBeCloseTo(1.5, 6);
      expect(runUntil(step, () => standingUp.time === standingUp.getClip().duration)).toBe(true);
      step(0.5);

      expect(liftOf(scene) - floor).toBeCloseTo(0, 6);
      expect(scene.drawnPosed('peer')).toBe(false);
    });

    it.each([
      { from: 'pushups', label: 'lying', then: { pose: 'lying' }, fromClip: 'Push_Ups', first: 'Lie_Down', ends: 'Lie_Idle', seconds: 3.6 },
      { from: 'situps', label: 'push-ups', then: { pose: 'pushups' }, fromClip: 'Sit_Ups', first: 'Push_Ups', ends: 'Push_Ups', seconds: 0.6 },
      { from: 'pushups', label: 'standing', then: {}, fromClip: 'Push_Ups', first: 'Idle', ends: 'Idle', seconds: 0.3 },
      { from: 'situps', label: 'standing', then: {}, fromClip: 'Sit_Ups', first: 'Idle', ends: 'Idle', seconds: 0.3 },
    ] as const)(
      'takes $label from a body that came into view in $from by the release into standing, ending in $ends',
      ({ from, then, fromClip, first, ends, seconds }) => {
        const { scene } = armedPeer({ pose: from });
        const step = seamless(scene);
        expect(weightIn(drawnClips(scene), fromClip)).toBe(1);

        scene.updatePosture('peer', then);
        const frames = step(seconds);

        expect(weightIn(frames[0]!, fromClip)).toBeCloseTo(1 - FRAME / POSE_RELEASE_SECONDS, 4);
        expect(weightIn(frames[0]!, 'Idle')).toBeCloseTo(FRAME / POSE_RELEASE_SECONDS, 4);
        expect(frames.filter(overturned)).toEqual([]);
        if (first !== 'Idle') {
          expect(firstDrawn(frames, first)).toBeCloseTo(POSE_RELEASE_SECONDS, 2);
          expect(firstDrawn(frames, first)).toBeGreaterThan(POSE_RELEASE_SECONDS);
        }
        expect(weightIn(frames.at(-1)!, ends)).toBeCloseTo(1, 6);
        expect(weightIn(frames.at(-1)!, fromClip)).toBe(0);
        expect(scene.drawnPosed('peer')).toBe(ends !== 'Idle');
        expect(held(scene)).toEqual(ends === 'Idle' ? DRAWN : EMPTY);
      },
    );

    it('takes push-ups straight from standing when lying came in the same frame, never drawing a clip of lying', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      scene.updatePosture('peer', { pose: 'pushups' });
      const frames = step(CLIP_TRANSITION_DURATION + 0.05);

      for (const name of ['Lie_Down', 'Lie_Idle', 'Lie_StandUp'])
        expect(
          frames.map((frame) => weightIn(frame, name)),
          name,
        ).toEqual(frames.map(() => 0));
      expect(weightIn(frames[0]!, 'Push_Ups')).toBeCloseTo(FRAME / CLIP_TRANSITION_DURATION, 4);
      expect(weightIn(frames.at(-1)!, 'Push_Ups')).toBe(1);
      expect(scene.drawnPosed('peer')).toBe(true);
    });

    it('takes the last of the poses that come during a hit-pause straight from what the pause holds, drawing none it took over', () => {
      const { scene } = armedPeer();
      const step = seamless(scene);
      scene.showBlow('monster:1', 'peer', true);
      expect(runUntil(step, () => frozen(scene))).toBe(true);
      const frames: Map<string, Drawn>[] = [];
      for (const posture of [{ pose: 'sitting' }, { pose: 'lying' }, { pose: 'pushups' }] as const) {
        scene.updatePosture('peer', posture);
        frames.push(...step(FRAME));
        expect(frozen(scene)).toBe(true);
      }
      while (frozen(scene)) frames.push(...step(FRAME));
      frames.push(...step(CLIP_TRANSITION_DURATION + 0.1));

      for (const name of ['Sit_Floor_Down', 'Lie_Down', 'Lie_StandUp'])
        expect(
          frames.map((frame) => weightIn(frame, name)),
          name,
        ).toEqual(frames.map(() => 0));
      expect(weightIn(frames.at(-1)!, 'Push_Ups')).toBeCloseTo(1, 6);
      expect(scene.drawnPosed('peer')).toBe(true);
    });

    it('stands a body raised while its fall still plays up from where the fall has it, the node never jumping and following its position after', () => {
      const { scene } = armedPeer({}, { people: 'umbrae' });
      const floor = liftOf(scene);
      scene.updatePosture('peer', { pose: 'lying' });
      run(scene, 3.5);
      const step = steady(scene);
      scene.updateCondition('peer', 'fallen');
      scene.updatePosture('peer', {});
      step(0.5);
      const falling = liftOf(scene) - floor;
      expect(falling).toBeGreaterThan(0.01);
      expect(falling).toBeLessThan(LYING_LIFT.umbrae - 0.01);

      scene.updateCondition('peer', 'hale');
      step(1);

      expect(weightIn(drawnClips(scene), 'Idle')).toBe(1);
      expect(liftOf(scene) - floor).toBeCloseTo(0, 6);
      scene.updatePosition('peer', { x: 4.5, z: 3.5 }, 90, 90);
      expectNear(nodeOf(scene, 'peer').position, { x: 4.5, z: 3.5 }, 6);
    });

    it('holds the fall of a lying body a blow fells where the hit-pause holds the clip, the node standing still until it moves on', () => {
      const { scene, started } = armedPeer({}, { people: 'umbrae' });
      scene.updatePosture('peer', { pose: 'lying' });
      run(scene, 3.5);
      const step = (seconds: number): void => run(scene, seconds);
      scene.showBlow('monster:1', 'peer', true);
      scene.updateCondition('peer', 'fallen');
      expect(runUntil(step, () => started().includes('Death_A'))).toBe(true);
      expect(frozen(scene)).toBe(true);

      const held = liftOf(scene);
      let frozenFrames = 0;
      for (; frozen(scene); frozenFrames += 1) {
        step(FRAME);
        expect(liftOf(scene)).toBe(held);
      }
      expect(frozenFrames).toBeGreaterThan(20);
      step(0.3);
      expect(liftOf(scene)).toBeLessThan(held - 0.005);
    });

    it('lets go of a clip fallen to nothing only once none falls drawn, so the hips never turn as three blends the rest in another order', () => {
      // A floor sit that tips the hips sideways and sit-ups that turn them about the up, so the three clips drawn at once turn them
      // about three axes, which three blends by their order.
      const turned = {
        Sit_Floor_Down: turningHips(moving('Sit_Floor_Down', 1, STANDING, SITTING), new THREE.Vector3(0, 0, 1), 90, 90),
        Sit_Ups: turningHips(holding('Sit_Ups', 1.7083, SITTING), new THREE.Vector3(0, 1, 0), 90, 90),
      };
      const { scene } = armedPeer({}, { clips: CLIPS.map((clip) => turned[clip.name as keyof typeof turned] ?? clip) });
      scene.updatePosture('peer', { pose: 'lying' });
      run(scene, 3.5);
      const mixer = mixerOf(scene, 'peer');
      scene.updatePosture('peer', {});
      // Where lying's loop falls to nothing, on the mixer's clock.
      const deadline = mixer.time + CLIP_TRANSITION_DURATION;
      run(scene, 0.05);
      scene.updatePosture('peer', { pose: 'sitting' });
      run(scene, 0.05);
      scene.updatePosture('peer', { pose: 'situps' });
      while (deadline - mixer.time > 0.01) scene.tick(0.005);
      scene.tick(deadline - mixer.time - 1e-6);
      const before = drawnClips(scene);
      expect(weightIn(before, 'Lie_Idle')).toBeGreaterThan(0);
      expect(['Lie_StandUp', 'Sit_Floor_Down', 'Sit_Ups'].map((name) => weightIn(before, name) > 0.05)).toEqual([true, true, true]);
      const hips = nodeOf(scene, 'peer').getObjectByName('hips')!;
      const was = hips.quaternion.clone();

      scene.tick(2e-6);

      expect(weightIn(drawnClips(scene), 'Lie_Idle')).toBe(0);
      expect(THREE.MathUtils.radToDeg(hips.quaternion.angleTo(was))).toBeLessThan(0.2);
      run(scene, 0.5);
      expect(weightIn(drawnClips(scene), 'Sit_Ups')).toBe(1);
      expect(
        mixerActions(scene, 'peer')
          .filter((action) => action.isScheduled())
          .map((action) => action.getClip().name),
      ).toEqual(['Sit_Ups']);
    });

    it.each([
      { label: 'fades', depart: (scene: WorldScene) => scene.fadeEntity('peer') },
      { label: 'crumbles', depart: (scene: WorldScene) => scene.crumbleEntity('peer') },
    ])('moves the clips of a body that $label halfway into its walk on, whole together, until it is gone', ({ depart }) => {
      const { scene } = armedPeer();
      scene.updatePosition('peer', { x: 3.55, z: 3.5 }, 90, 90);
      run(scene, CLIP_TRANSITION_DURATION / 2);
      const mixer = mixerOf(scene, 'peer');
      const node = nodeOf(scene, 'peer');
      const walk = (): number => weightIn(drawnOn(mixer), 'Walking_A');
      expect(walk()).toBeCloseTo(0.5, 3);

      depart(scene);
      let last = walk();
      for (let frame = 0; frame < 300; frame += 1) {
        scene.tick(0.01);
        if (scene.scene.getObjectById(node.id) === undefined) break;
        const drawn = drawnOn(mixer);
        expect([...drawn.values()].reduce((sum, clip) => sum + (clip.layered ? 0 : clip.weight), 0)).toBeCloseTo(1, 5);
        expect(walk()).toBeGreaterThanOrEqual(last);
        last = walk();
      }

      expect(scene.scene.getObjectById(node.id)).toBeUndefined();
      expect(last).toBe(1);
    });

    it("draws a body whose model is swapped halfway into its walk's crossfade into standing in the new model's Idle whole, from its first frame", () => {
      const { scene } = armedPeer();
      const frame = (seconds: number): void => scene.tick(seconds);
      run(scene, 2);
      scene.updatePosition('peer', { x: 3.55, z: 3.5 }, 90, 90);
      expect(runUntil(frame, () => weightIn(drawnClips(scene), 'Walking_A') > 0.7)).toBe(true);
      // The walk gives way to Idle once the body has stood still past the motion grace.
      expect(runUntil(frame, () => weightIn(drawnClips(scene), 'Idle') >= 0.5)).toBe(true);
      expect(weightIn(drawnClips(scene), 'Walking_A')).toBeGreaterThan(0.4);
      const before = mixerOf(scene, 'peer');

      scene.placeEntity(
        peer({ position: { x: 3.55, z: 3.5 }, facing: 90, characterModelId: 'other', outfit: outfit({ mainHand: 'sword', offHand: 'shield' }) }),
      );
      expect(mixerOf(scene, 'peer')).not.toBe(before);
      const step = seamless(scene);
      const frames = [drawnClips(scene), ...step(CLIP_TRANSITION_DURATION)];

      expect(frames.map((frame) => weightIn(frame, 'Idle'))).toEqual(frames.map(() => 1));
    });

    it.each([
      { label: 'lies down', posture: { pose: 'lying' }, down: 'Lie_Down' },
      { label: 'sits on a chair', posture: 'seated', down: 'Sit_Chair_Down' },
    ] as const)('$label again at the very end of its way down, 100 ms into getting up, the node and the hips never jumping', ({ posture, down }) => {
      const { scene, world } = roomScene(room('EdariaInn'), false, undefined);
      const chair = placeOf(world, 'chair', room('EdariaInn'));
      const posed = posture === 'seated' ? seated(chair) : posture;
      const at = posture === 'seated' ? chair.point : entryOf(chair);
      scene.placeEntity(peer({ position: entryOf(chair), people: 'umbrae' }));
      scene.tick(MAX_TICK_DELTA);
      scene.updatePosture('peer', posed);
      scene.updatePosition('peer', at, chair.facing, undefined);
      const way = actionOn(scene, 'peer', down);
      for (let frame = 0; frame < 5000 && way.time < way.getClip().duration; frame += 1) scene.tick(FRAME);
      const node = nodeOf(scene, 'peer').position;
      const watch = steady(scene);
      watch(0.05);

      scene.updatePosture('peer', {});
      scene.updatePosition('peer', entryOf(chair), chair.facing, undefined);
      watch(0.1);
      // Still before the way down has fallen out under the loop that took over at its end.
      expect(weightIn(drawnClips(scene), down)).toBeGreaterThan(0);
      scene.updatePosture('peer', posed);
      scene.updatePosition('peer', at, chair.facing, undefined);
      watch(1);

      const target = posture === 'seated' ? chair.point : at;
      if (posture === 'seated') expectNear(boneOf(scene, 'peer', 'hips'), target);
      else expectNear(node, target, 6);
      expect(scene.drawnPosed('peer')).toBe(true);
    });
  });

  it('plays Sheathe and Draw forward from their starts again after a burst of presses turned them round', () => {
    const { scene, layer } = armedPeer();
    let sheathed = false;
    // Presses before a clip's contact and past it, turning each clip round and handing over between them.
    for (const gap of [0.1, 0.6, 0.05, 0.03, 0.5, 0.1, 0.45, 0.02, 0.2, 0.6, 0.1, 0.6]) {
      sheathed = !sheathed;
      scene.updatePosture('peer', sheathed ? { sheathed: true } : {});
      run(scene, gap);
      // Every clip reaches its contact within its first `SHEATHE_CONTACT_SECONDS`, wherever a press starts it.
      if (gap > SHEATHE_CONTACT_SECONDS) expect(held(scene)).toEqual(sheathed ? EMPTY : DRAWN);
    }
    expect(sheathed).toBe(false);

    scene.updatePosture('peer', { sheathed: true });
    expect(layer()!.timeScale).toBe(1);
    run(scene, SHEATHE_CONTACT_SECONDS - 0.02);
    expect(held(scene)).toEqual(DRAWN);
    run(scene, 1);
    expect(held(scene)).toEqual(EMPTY);

    scene.updatePosture('peer', {});
    expect(layer('Draw')!.timeScale).toBe(1);
    run(scene, DRAW_CONTACT_SECONDS - 0.02);
    expect(held(scene)).toEqual(EMPTY);
    run(scene, 1);
    expect(held(scene)).toEqual(DRAWN);
  });

  it.each([
    ['under reduced motion', () => armedPeer({}, { reducedMotion: true })],
    [
      'in a stalled tab',
      () => {
        const clock = { ms: 0 };
        const armed = armedPeer({}, { now: () => clock.ms });
        clock.ms += 2000;
        return armed;
      },
    ],
  ])('plays nothing %s, the hands changing at once', (_when, arm) => {
    const { scene, started } = arm();
    scene.updatePosture('peer', { sheathed: true });
    expect(held(scene)).toEqual(EMPTY);
    scene.updatePosture('peer', {});
    expect(held(scene)).toEqual(DRAWN);
    expect(started()).toEqual([]);
  });
});

describe('a wave or a cheer with something in hand', () => {
  /** Whether the peer's main hand draws what it holds. */
  const mainHandShown = (scene: WorldScene): boolean =>
    nodeOf(scene, 'peer')
      .getObjectByName('handslotr')!
      .children.every(({ visible }) => visible);

  /** A peer in the inn holding `hands`, standing with its hands as `posture` says, beside a Ghost, and the clips started on it since. */
  function waver(hands: Parameters<typeof outfit>[0], posture: Posture = {}, reducedMotion = false): { scene: WorldScene; started: () => string[] } {
    const { scene } = roomScene(room('EdariaInn'), reducedMotion);
    scene.placeEntity(peer({ position: { x: 3.5, z: 3.5 }, outfit: outfit(hands), posture }));
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 4.3, z: 3.5 } }));
    scene.tick(MAX_TICK_DELTA);
    const play = spyOnPlay();
    const before = startedOn(scene, play, 'peer').length;
    return { scene, started: () => startedOn(scene, play, 'peer').slice(before) };
  }

  it.each(['wave', 'cheer'] as const)('puts a sword away to %s, its hands empty from the sheathe to the draw, and draws it after', (emote) => {
    const gesture = emote === 'wave' ? 'Waving' : 'Cheering';
    const { scene, started } = waver({ mainHand: 'sword', offHand: 'shield' });
    scene.showEmote('peer', emote);

    expect(started()).toEqual(['Sheathe']);
    run(scene, SHEATHE_CONTACT_SECONDS - 0.02);
    expect(mainHandShown(scene)).toBe(true);
    run(scene, 0.04);
    expect(mainHandShown(scene)).toBe(false);
    run(scene, SHEATHE_SECONDS - SHEATHE_CONTACT_SECONDS);
    expect(started()).toEqual(['Sheathe', gesture]);
    for (let tick = 0; tick < 200 && !started().includes('Draw'); tick += 1) {
      expect(mainHandShown(scene)).toBe(false);
      scene.tick(0.01);
    }
    expect(started()).toEqual(['Sheathe', gesture, 'Draw']);
    expect(mainHandShown(scene)).toBe(false);
    run(scene, DRAW_CONTACT_SECONDS - 0.04);
    expect(mainHandShown(scene)).toBe(false);
    run(scene, 0.08);
    expect(mainHandShown(scene)).toBe(true);
    run(scene, 1);
    expect(started()).toEqual(['Sheathe', gesture, 'Draw', 'Idle']);
    expect(mainHandShown(scene)).toBe(true);
  });

  it.each([
    ['empty hands', {}, {}],
    ['sheathed hands', { mainHand: 'sword' as const }, { sheathed: true as const }],
  ])('waves with %s by Waving alone', (_hands, hands, posture) => {
    const { scene, started } = waver(hands, posture);
    scene.showEmote('peer', 'wave');
    run(scene, 2);
    expect(started()).toEqual(['Waving', 'Idle']);
  });

  it('waves sheathed through a draw that comes during the wave, the sword shown only once the wave is done and Draw plays', () => {
    const { scene, started } = waver({ mainHand: 'sword' }, { sheathed: true });
    scene.showEmote('peer', 'wave');
    run(scene, 0.3);
    scene.updatePosture('peer', {});
    for (let tick = 0; tick < 200 && !started().includes('Draw'); tick += 1) {
      expect(mainHandShown(scene)).toBe(false);
      scene.tick(0.01);
    }
    expect(started()).toEqual(['Waving', 'Draw']);
    run(scene, DRAW_CONTACT_SECONDS + 0.04);
    expect(mainHandShown(scene)).toBe(true);
  });

  it.each([
    ['the sheathe', 0.2],
    ['the gesture', SHEATHE_SECONDS + 0.2],
  ])('plays no clip over the wave for a sheathe that comes during %s, and ends it with the hands away', (_during, after) => {
    const { scene, started } = waver({ mainHand: 'sword' });
    scene.showEmote('peer', 'wave');
    run(scene, after);
    scene.updatePosture('peer', { sheathed: true });
    run(scene, 3);
    expect(started()).toEqual(['Sheathe', 'Waving', 'Idle']);
    expect(mainHandShown(scene)).toBe(false);
  });

  it('waves holding a sword under reduced motion with the hand empty at once, and fills it at once after', () => {
    const { scene, started } = waver({ mainHand: 'sword' }, {}, true);
    scene.showEmote('peer', 'wave');
    expect(started()).toEqual(['Waving']);
    expect(mainHandShown(scene)).toBe(false);
    run(scene, CLIP_SECONDS + 0.05);
    expect(mainHandShown(scene)).toBe(true);
    run(scene, 1);
    expect(started()).toEqual(['Waving', 'Idle']);
  });

  it.each([
    ['the sheathe', 0.2],
    ['the gesture', SHEATHE_SECONDS + 0.2],
  ])('is cut by a swing during %s, the hands following the posture at once and no draw played', (_during, after) => {
    const { scene, started } = waver({ mainHand: 'sword' });
    scene.showEmote('peer', 'wave');
    run(scene, after);
    scene.showBlow('peer', 'monster:1', false);

    expect(started().at(-1)).toBe(SLICE);
    expect(mainHandShown(scene)).toBe(true);
    run(scene, 3);
    expect(started()).not.toContain('Draw');
    expect(mainHandShown(scene)).toBe(true);
  });
});

describe("the order a pose's clips give way in", () => {
  const inn = room('EdariaInn');

  /**
   * A peer on the inn's first chair, placed already seated, a nightmare beside it, the clips started
   * on the peer since, and a stand-up as viewers get it: the posture, then the move onto the entry.
   */
  function seatedPeer(): { scene: WorldScene; chair: PlacedSeat; entry: Point; started: () => string[]; standUp: () => void } {
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    const entry = entryOf(chair);
    scene.placeEntity(peer({ position: chair.point, outfit: outfit({ mainHand: 'sword' }), posture: seated(chair) }));
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: entry.x + 0.8, z: entry.z } }));
    scene.tick(MAX_TICK_DELTA);
    const play = spyOnPlay();
    const before = startedOn(scene, play, 'peer').length;
    const standUp = (): void => {
      scene.updatePosture('peer', {});
      scene.updatePosition('peer', entry, chair.facing, undefined);
    };
    return { scene, chair, entry, started: () => startedOn(scene, play, 'peer').slice(before), standUp };
  }

  it('lets a swing during the way up cut it, and plays the swing standing', () => {
    const { scene, entry, started, standUp } = seatedPeer();
    standUp();
    expect(started()).toEqual(['Sit_Chair_StandUp']);
    expect(scene.drawnPosed('peer')).toBe(true);
    run(scene, 0.2);

    scene.showBlow('peer', 'monster:1', false);

    expect(started()).toEqual(['Sit_Chair_StandUp', SLICE]);
    expect(scene.drawnPosed('peer')).toBe(false);
    run(scene, 0.25);
    expectNear(nodeOf(scene, 'peer').position, entry, 6);
    run(scene, 2);
    expect(started()).toEqual(['Sit_Chair_StandUp', SLICE, 'Idle']);
  });

  it('holds a seated body that a blow fells in its seat until the fall starts, then falls with no way up', () => {
    const { scene, chair, entry, started, standUp } = seatedPeer();
    scene.showBlow('monster:1', 'peer', true);
    scene.updateCondition('peer', 'fallen');
    standUp();
    run(scene, BLADE_LANDS - 0.05);
    expect(started()).toEqual([]);
    expectNear(boneOf(scene, 'peer', 'hips'), chair.point);

    run(scene, 0.1);
    expect(started()).toEqual(['Death_A']);
    run(scene, 2);
    expect(started()).toEqual(['Death_A']);
    expectNear(nodeOf(scene, 'peer').position, entry, 6);
  });

  it('lets a wave cut the way up, its sword left away until a draw after, and a drop thrown from the hands it held empty', () => {
    const { scene, started, standUp } = seatedPeer();
    const swordShown = (): boolean[] =>
      nodeOf(scene, 'peer')
        .getObjectByName('handslotr')!
        .children.map(({ visible }) => visible);
    standUp();
    scene.showEmote('peer', 'wave');
    expect(started()).toEqual(['Sit_Chair_StandUp', 'Waving']);
    expect(scene.drawnPosed('peer')).toBe(false);
    expect(swordShown()).toEqual([false]);
    run(scene, CLIP_SECONDS - 0.05);
    expect(swordShown()).toEqual([false]);
    run(scene, 1);
    expect(started()).toEqual(['Sit_Chair_StandUp', 'Waving', 'Draw', 'Idle']);
    expect(swordShown()).toEqual([true]);

    const thrown = seatedPeer();
    thrown.standUp();
    thrown.scene.showLoot({
      lootId: 'loot-1',
      x: thrown.entry.x,
      z: thrown.entry.z + 1,
      contents: { kind: 'item', baseId: 'sword', tier: 1, rarity: 'common' },
      from: { entityId: 'peer', hand: 'mainHand', x: thrown.entry.x, z: thrown.entry.z },
    });
    expect(thrown.started()).toEqual(['Sit_Chair_StandUp', 'Throw']);
    // The hand drew no sword as the body sat, so none shows in it as the throw winds up.
    expect(
      nodeOf(thrown.scene, 'peer')
        .getObjectByName('handslotr')!
        .children.filter(({ visible }) => visible),
    ).toEqual([]);
  });

  it('plays no flinch for a blow that lands on a body seated as it came, and lets one on its way up flinch and cut it', () => {
    const { scene, started, standUp } = seatedPeer();
    scene.showBlow('monster:1', 'peer', true);
    standUp();
    run(scene, BLADE_LANDS + 0.1);
    expect(started()).toEqual(['Sit_Chair_StandUp']);
    expect(actionOn(scene, 'peer', 'Sit_Chair_StandUp').isRunning()).toBe(true);

    scene.showBlow('monster:1', 'peer', true);
    run(scene, BLADE_LANDS + 0.1);
    expect(started()).toEqual(['Sit_Chair_StandUp', 'Hit_A']);
    expect(scene.drawnPosed('peer')).toBe(false);
  });

  it('ends push-ups with a short crossfade into standing', () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ position: { x: 3.5, z: 3.5 } }));
    scene.tick(MAX_TICK_DELTA);
    const play = spyOnPlay();
    scene.updatePosture('peer', { pose: 'pushups' });
    run(scene, 1);

    scene.updatePosture('peer', {});
    expect(startedOn(scene, play, 'peer')).toEqual(['Push_Ups', 'Idle']);
    run(scene, POSE_RELEASE_SECONDS / 2);
    expect(actionOn(scene, 'peer', 'Push_Ups').getEffectiveWeight()).toBeCloseTo(0.5, 6);
    expect(scene.drawnPosed('peer')).toBe(true);
    run(scene, POSE_RELEASE_SECONDS);
    expect(scene.drawnPosed('peer')).toBe(false);
  });

  it('fades from a seat straight into lying down', () => {
    const { scene, started } = seatedPeer();
    scene.updatePosture('peer', { pose: 'lying' });
    expect(started()).toEqual(['Lie_Down']);
    run(scene, POSE_CHANGE_SECONDS / 2);
    expect(actionOn(scene, 'peer', 'Sit_Chair_Idle').getEffectiveWeight()).toBeCloseTo(0.5, 6);
    expect(actionOn(scene, 'peer', 'Lie_Down').getEffectiveWeight()).toBeCloseTo(0.5, 6);
  });

  it('ends a pose at a door with no way up', () => {
    const { scene, world } = roomScene(inn);
    const chair = placeOf(world, 'chair', inn);
    scene.placeEntity(clientEntity({ position: chair.point, posture: seated(chair) }));
    scene.tick(MAX_TICK_DELTA);
    const play = spyOnPlay();

    scene.enterSpace(world);
    scene.addSector(inn);
    scene.placeEntity(clientEntity({ position: { x: 3.5, z: 3.5 } }));
    run(scene, 1);

    expect(startedOn(scene, play, 'self')).toEqual(['Idle']);
    expect(scene.drawnPosed('self')).toBe(false);
    expectNear(nodeOf(scene, 'self').position, { x: 3.5, z: 3.5 }, 9);
  });
});

describe("a sitter's look", () => {
  const inn = room('EdariaInn');

  /** The way a bone of an entity's body points, as a heading in degrees. */
  function boneHeading(scene: WorldScene, entityId: string, name: string): number {
    const bone = nodeOf(scene, entityId).getObjectByName(name)!;
    bone.updateWorldMatrix(true, false);
    const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
    return THREE.MathUtils.radToDeg(Math.atan2(ahead.x, ahead.z));
  }

  /** How far a bone is turned from the way the body is drawn facing, in degrees. */
  function turnedFromBody(scene: WorldScene, entityId: string, name: string): number {
    return angularDistance(THREE.MathUtils.radToDeg(scene._yawFor(entityId)!), boneHeading(scene, entityId, name));
  }

  /** A peer seated on `seat` as it comes into view, looking `look` degrees from the seat's way. */
  function lookingSitter(seat: PlacedSeat, look: number, posture: Posture = seated(seat)): WorldScene {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ position: seat.point, facing: seat.facing, posture }));
    scene.tick(MAX_TICK_DELTA);
    scene.updatePosition('peer', seat.point, (seat.facing + look + 360) % 360, undefined);
    run(scene, 1);
    return scene;
  }

  it.each([
    ['to their left', 40, 40],
    ['to their right', -50, -50],
    ['behind them, as far as a neck turns', 150, HEAD_LOOK.limitDegrees],
    ['behind them the other way', -150, -HEAD_LOOK.limitDegrees],
  ])("turns a seated body's head and chest %s, the head taking its share, the body staying the seat's way", (_label, look, turn) => {
    const chair = placeOf(roomScene(inn).world, 'chair', inn);
    const scene = lookingSitter(chair, look);
    expect(turnedFromBody(scene, 'peer', 'head')).toBeCloseTo(turn * HEAD_LOOK.headShare, 1);
    expect(turnedFromBody(scene, 'peer', 'chest')).toBeCloseTo(turn * (1 - HEAD_LOOK.headShare), 1);
    expect(Math.cos(scene._yawFor('peer')! - headingRadians(chair.facing))).toBeCloseTo(1, 6);
  });

  it("leaves a lying body's head on its body, and eases a sitter's head back once they stand", () => {
    const chair = placeOf(roomScene(inn).world, 'chair', inn);
    const lying = lookingSitter(chair, 60, { pose: 'lying' });
    expect(turnedFromBody(lying, 'peer', 'head')).toBeCloseTo(0, 6);

    const scene = lookingSitter(chair, 60);
    scene.updatePosture('peer', {});
    run(scene, 2);
    expect(turnedFromBody(scene, 'peer', 'head')).toBeCloseTo(0, 2);
  });

  it("draws a stool's sitter turned by their posture's quarters, easing round the place's point rather than popping", () => {
    const { scene, world } = roomScene(inn);
    const stool = placeOf(world, 'stool', inn);
    expect(stool.turns).toContain(1);
    scene.placeEntity(peer({ position: stool.point, facing: stool.facing, posture: seated(stool) }));
    run(scene, 0.5);

    scene.updatePosture('peer', { ...seated(stool), turn: 1 });
    run(scene, BODY_TURN_SECONDS / 2);
    const halfway = angularDistance(stool.facing, THREE.MathUtils.radToDeg(scene._yawFor('peer')!));
    expect(halfway).toBeGreaterThan(20);
    expect(halfway).toBeLessThan(70);
    expectNear(boneOf(scene, 'peer', 'hips'), stool.point);

    run(scene, BODY_TURN_SECONDS);
    expect(angularDistance(stool.facing, THREE.MathUtils.radToDeg(scene._yawFor('peer')!))).toBeCloseTo(90, 6);
    expectNear(boneOf(scene, 'peer', 'hips'), stool.point);
  });

  it('draws a floor sitter turned from the way they sat down facing, whatever they look at', () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ position: { x: 4, z: 3 }, facing: 30, posture: { pose: 'sitting', facing: 30, turn: 3 } }));
    scene.tick(MAX_TICK_DELTA);
    scene.updatePosition('peer', { x: 4, z: 3 }, 280, undefined);
    run(scene, 1);
    expect(angularDistance(300, THREE.MathUtils.radToDeg(scene._yawFor('peer')!))).toBeCloseTo(0, 6);
    expect(turnedFromBody(scene, 'peer', 'head')).toBeCloseTo(-20 * HEAD_LOOK.headShare, 1);
  });
});

describe('a turned sitter standing up', () => {
  const inn = room('EdariaInn');
  const FRAME = 1 / 60;

  /** What a frame draws of a body: its root, the way it faces in degrees, its hips and head, and the way the head points in degrees. */
  interface Drawn {
    root: THREE.Vector3;
    yaw: number;
    hips: THREE.Vector3;
    head: THREE.Vector3;
    look: number;
  }

  function drawn(scene: WorldScene, entityId: string): Drawn {
    const head = nodeOf(scene, entityId).getObjectByName('head')!;
    head.updateWorldMatrix(true, false);
    const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    return {
      root: nodeOf(scene, entityId).position.clone(),
      yaw: THREE.MathUtils.radToDeg(scene._yawFor(entityId)!),
      hips: boneOf(scene, entityId, 'hips'),
      head: boneOf(scene, entityId, 'head'),
      look: THREE.MathUtils.radToDeg(Math.atan2(ahead.x, ahead.z)),
    };
  }

  /** Every frame drawn over `seconds` at 60 a second after `act`, the two frames before it included, so a body setting out from rest counts. */
  function frames(scene: WorldScene, entityId: string, seconds: number, act: () => void): Drawn[] {
    const drawnFrames = [drawn(scene, entityId)];
    scene.tick(FRAME);
    drawnFrames.push(drawn(scene, entityId));
    act();
    for (let frame = 0; frame < Math.ceil(seconds / FRAME); frame += 1) {
      scene.tick(FRAME);
      drawnFrames.push(drawn(scene, entityId));
    }
    return drawnFrames;
  }

  /** How sharply each of a run of values changes its motion between frames: the second difference. */
  function jerks(values: readonly number[]): number[] {
    return values.slice(2).map((value, index) => Math.abs(value - 2 * values[index + 1]! + values[index]!));
  }

  function pointJerks(points: readonly THREE.Vector3[]): number[] {
    return points.slice(2).map((point, index) =>
      point
        .clone()
        .sub(points[index + 1]!.clone().multiplyScalar(2))
        .add(points[index]!)
        .length(),
    );
  }

  /** Headings unwrapped into a run with no step past half a turn, so a heading crossing ±180° reads as the turn it is. */
  function unwrapped(headings: readonly number[]): number[] {
    const run = [headings[0]!];
    for (const heading of headings.slice(1)) run.push(run.at(-1)! + angularDistance(run.at(-1)!, heading));
    return run;
  }

  /** How sharply a body's motion may change from one frame to the next, at 60 frames a second: no snap, start, or stop of a turn or a slide. */
  const MOST_POINT_JERK = 0.01;
  const MOST_TURN_JERK = 1.5;

  function expectContinuous(drawnFrames: readonly Drawn[], label: string): void {
    expect(Math.max(...pointJerks(drawnFrames.map(({ root }) => root))), `${label}: the root`).toBeLessThan(MOST_POINT_JERK);
    expect(Math.max(...pointJerks(drawnFrames.map(({ hips }) => hips))), `${label}: the hips`).toBeLessThan(MOST_POINT_JERK);
    expect(Math.max(...pointJerks(drawnFrames.map(({ head }) => head))), `${label}: the head`).toBeLessThan(MOST_POINT_JERK);
    expect(Math.max(...jerks(unwrapped(drawnFrames.map(({ yaw }) => yaw)))), `${label}: the yaw`).toBeLessThan(MOST_TURN_JERK);
    expect(Math.max(...jerks(unwrapped(drawnFrames.map(({ look }) => look)))), `${label}: the head's way`).toBeLessThan(MOST_TURN_JERK);
  }

  /** How far the hips stray from the straight line between two points. */
  function strayFrom(from: Point, to: Point, hips: THREE.Vector3): number {
    const along = { x: to.x - from.x, z: to.z - from.z };
    const length = Math.hypot(along.x, along.z);
    if (length < 1e-9) return Math.hypot(hips.x - from.x, hips.z - from.z);
    const share = clampShare(((hips.x - from.x) * along.x + (hips.z - from.z) * along.z) / (length * length));
    return Math.hypot(hips.x - (from.x + along.x * share), hips.z - (from.z + along.z * share));
  }

  function clampShare(share: number): number {
    return Math.min(1, Math.max(0, share));
  }

  /** How far a body may move in a frame where a clip's crossfade, not the scene, carries it. */
  const MOST_STEP = 0.03;

  /** Whether the root and the drawn way, which the scene sets, move smoothly, and the hips and the head never jump, where a crossfade into a clip carries them. */
  function expectCrossfadeContinuous(drawnFrames: readonly Drawn[], label: string): void {
    expect(Math.max(...pointJerks(drawnFrames.map(({ root }) => root))), `${label}: the root`).toBeLessThan(MOST_POINT_JERK);
    expect(Math.max(...jerks(unwrapped(drawnFrames.map(({ yaw }) => yaw)))), `${label}: the yaw`).toBeLessThan(MOST_TURN_JERK);
    for (const bone of ['hips', 'head'] as const) {
      const steps = drawnFrames.slice(1).map((frame, index) => frame[bone].distanceTo(drawnFrames[index]![bone]));
      expect(Math.max(...steps), `${label}: the ${bone}' step`).toBeLessThan(MOST_STEP);
    }
  }

  /** A peer seated on `seat` turned `turn` quarters, looking `look`, a heading, settled. */
  function turnedSitter(seat: PlacedSeat, turn: number, look: number): WorldScene {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ position: seat.point, facing: seat.facing, posture: seated(seat) }));
    scene.tick(MAX_TICK_DELTA);
    scene.updatePosture('peer', { ...seated(seat), ...(turn === 0 ? {} : { turn }) });
    scene.updatePosition('peer', seat.point, look, undefined);
    run(scene, 2);
    return scene;
  }

  it.each([
    ['a stool turned a quarter', 'stool', 0, 1],
    ['a stool turned a half', 'stool', 0, 2],
    ['a stool turned three quarters', 'stool', 0, 3],
    ["a bench's place turned to its end", 'bench', 0, 3],
    ["a bench's place turned to its back", 'bench', 1, 2],
  ])('stands up from %s onto any entry, facing any way, with nothing jumping', (_label, modelId, place, turn) => {
    const seat = placeOf(roomScene(inn).world, modelId, inn, place);
    expect(seat.turns).toContain(turn);
    const turned = (seat.facing + turn * 90) % 360;
    for (const [index, entry] of seat.entries.entries()) {
      const toEntry = THREE.MathUtils.radToDeg(Math.atan2(entry.point.x - seat.point.x, entry.point.z - seat.point.z));
      // The sitter looks the way they stand up facing: where they walk, or what they look at.
      for (const facing of [turned + 40, toEntry, turned + 180].map((way) => (way + 360) % 360)) {
        const scene = turnedSitter(seat, turn, facing);
        const label = `entry ${index}, facing ${Math.round(facing)}`;
        const drawnFrames = frames(scene, 'peer', 1.5, () => {
          scene.updatePosture('peer', {});
          scene.updatePosition('peer', entry.point, facing, undefined);
        });
        expectContinuous(drawnFrames, label);
        expect(Math.max(...drawnFrames.map(({ hips }) => strayFrom(seat.point, entry.point, hips))), `${label}: the hips' stray`).toBeLessThan(0.02);
        expect(angularDistance(drawnFrames[2]!.yaw, turned), `${label}: the first frame's way`).toBeCloseTo(0, 0);
        expect(angularDistance(drawnFrames.at(-1)!.yaw, facing), `${label}: the last frame's way`).toBeCloseTo(0, 3);
        expectNear(drawnFrames.at(-1)!.root, entry.point, 6);
      }
    }
  });

  it.each([1, 2, 3])('gets up from the floor turned %i quarters, facing any way, with nothing jumping', (turn) => {
    const at = { x: 4, z: 3 };
    for (const facing of [30 + turn * 90 + 40, 30 + turn * 90 + 180, 30].map((way) => way % 360)) {
      const { scene } = roomScene(inn);
      scene.placeEntity(peer({ position: at, facing: 30, posture: { pose: 'sitting', facing: 30, turn } }));
      scene.tick(MAX_TICK_DELTA);
      scene.updatePosition('peer', at, facing, undefined);
      run(scene, 1);
      const label = `facing ${facing}`;
      const drawnFrames = frames(scene, 'peer', 1.8, () => scene.updatePosture('peer', {}));
      expectContinuous(drawnFrames, label);
      expect(angularDistance(drawnFrames.at(-1)!.yaw, facing), `${label}: the last frame's way`).toBeCloseTo(0, 3);
    }
  });

  it("sits down on a stool and turns there, a turn coming during the way down and others before the last is done, about the stool's point", () => {
    const { scene, world } = roomScene(inn);
    const stool = placeOf(world, 'stool', inn);
    const look = (stool.facing + 150) % 360;
    scene.placeEntity(peer({ position: entryOf(stool), facing: look }));
    scene.tick(MAX_TICK_DELTA);
    const drawnFrames = frames(scene, 'peer', 3, () => {
      scene.updatePosture('peer', seated(stool));
      scene.updatePosition('peer', stool.point, look, undefined);
    });
    const turning = frames(scene, 'peer', 0, () => {});
    // Each turn toward the look, so the body never passes the way behind it, where the head goes round to the other shoulder.
    for (const [turn, seconds] of [
      [1, 0.2],
      [2, 0.3],
      [1, 0.25],
      [2, 1],
    ] as const) {
      turning.push(...frames(scene, 'peer', seconds, () => scene.updatePosture('peer', { ...seated(stool), turn })).slice(1));
    }
    expectContinuous([...drawnFrames, ...turning.slice(1)], 'sitting down and turning');
    for (const { hips } of turning) expectNear(hips, stool.point, 6);
    expect(angularDistance(turning.at(-1)!.yaw, (stool.facing + 180) % 360)).toBeCloseTo(0, 3);

    const { scene: during } = roomScene(inn);
    during.placeEntity(peer({ position: entryOf(stool), facing: look }));
    during.tick(MAX_TICK_DELTA);
    const turnedDown = frames(during, 'peer', 2, () => {
      during.updatePosture('peer', seated(stool));
      during.updatePosition('peer', stool.point, look, undefined);
      during.tick(0.3);
      during.updatePosture('peer', { ...seated(stool), turn: 2 });
    });
    expectContinuous(turnedDown.slice(2), 'turned during the way down');
    expectNear(turnedDown.at(-1)!.hips, stool.point, 6);
  });

  it('lies down from a turned stool onto its exit, the body turning from the way it sat to the way it lies', () => {
    const stool = placeOf(roomScene(inn).world, 'stool', inn);
    const scene = turnedSitter(stool, 2, 45);
    const exit = stool.entries[0]!.point;
    const drawnFrames = frames(scene, 'peer', 3.5, () => {
      scene.updatePosture('peer', { pose: 'lying' });
      scene.updatePosition('peer', exit, 45, undefined);
    });
    expectCrossfadeContinuous(drawnFrames, 'lying down');
    expect(angularDistance(drawnFrames.at(-1)!.yaw, 45)).toBeCloseTo(0, 3);
    expectNear(drawnFrames.at(-1)!.root, exit, 6);
  });

  it('falls from a turned stool onto its exit with no way up, the body easing round as it falls', () => {
    const stool = placeOf(roomScene(inn).world, 'stool', inn);
    const scene = turnedSitter(stool, 1, 200);
    const exit = stool.entries[0]!.point;
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: exit.x + 0.8, z: exit.z } }));
    const play = spyOnPlay();
    const drawnFrames = frames(scene, 'peer', 3, () => {
      scene.showBlow('monster:1', 'peer', true);
      scene.updateCondition('peer', 'fallen');
      scene.updatePosture('peer', {});
      scene.updatePosition('peer', exit, 200, undefined);
    });
    expect(startedOn(scene, play, 'peer')).toEqual(['Death_A']);
    // The blow staggers the body as it lands, so only what the scene sets, the root and the drawn way, is held smooth.
    expect(Math.max(...pointJerks(drawnFrames.map(({ root }) => root)))).toBeLessThan(MOST_POINT_JERK);
    expect(Math.max(...jerks(unwrapped(drawnFrames.map(({ yaw }) => yaw))))).toBeLessThan(MOST_TURN_JERK);
    // Until the fall starts it sits on, turned, its hips over the stool.
    const waiting = drawnFrames.slice(0, Math.floor(BLADE_LANDS / FRAME) - 1);
    for (const { hips, yaw } of waiting) {
      expectNear(hips, stool.point, 6);
      expect(angularDistance(yaw, (stool.facing + 90) % 360)).toBeCloseTo(0, 6);
    }
    expect(angularDistance(drawnFrames.at(-1)!.yaw, 200)).toBeCloseTo(0, 3);
    expectNear(drawnFrames.at(-1)!.root, exit, 6);
  });

  it('takes a turned sitter through a door standing where they arrive, facing the way they came, with no shift or turn left over from the seat', () => {
    const { scene, world } = roomScene(inn);
    const stool = placeOf(world, 'stool', inn);
    scene.placeEntity(clientEntity({ position: stool.point, facing: stool.facing, posture: { ...seated(stool), turn: 2 } }));
    run(scene, 1);

    scene.enterSpace(world);
    scene.addSector(inn);
    scene.placeEntity(clientEntity({ position: { x: 3.5, z: 3.5 }, facing: 90 }));
    const drawnFrames = frames(scene, 'self', 1, () => {});
    for (const { root, yaw } of drawnFrames) {
      expectNear(root, { x: 3.5, z: 3.5 }, 9);
      expect(yaw).toBeCloseTo(90, 9);
    }
  });
});

describe('one dreamer moving another', () => {
  const inn = room('EdariaInn');
  /** Mira and Brin standing in touch, facing each other, and where the server swaps them to. */
  const MIRA = { x: 3, z: 3 };
  const BRIN = { x: 3.65, z: 3 };
  /** How long a swap of the two takes once they set out: half the circle round the point between them, at its pace. */
  const SWAP_SECONDS = (Math.PI * 0.65) / 2 / SWAP_DRAW.metresPerSecond;

  function standingPair(reducedMotion = false): WorldScene {
    const { scene } = roomScene(inn, reducedMotion);
    scene.placeEntity(peer({ id: 'mira', position: MIRA, facing: 90 }));
    scene.placeEntity(peer({ id: 'brin', name: 'Brin', position: BRIN, facing: 270 }));
    run(scene, 0.5);
    return scene;
  }

  /** Where an entity's body is drawn across the ground. */
  function drawnAt(scene: WorldScene, entityId: string): Point {
    const { x, z } = nodeOf(scene, entityId).position;
    return { x, z };
  }

  /** The ropes drawn in the scene. */
  function ropesIn(scene: WorldScene): THREE.Mesh[] {
    const found: THREE.Mesh[] = [];
    scene.scene.traverse((object) => {
      if (object.name === ROPE_NAME && object.parent !== null) found.push(object as THREE.Mesh);
    });
    return found;
  }

  /** Where a rope's last ring stands, at the held body's end. */
  function ropeEnd(rope: THREE.Mesh): THREE.Vector3 {
    const positions = rope.geometry.getAttribute('position');
    const end = new THREE.Vector3();
    for (let side = 1; side <= 6; side += 1) end.add(new THREE.Vector3().fromBufferAttribute(positions, positions.count - side));
    return end.divideScalar(6);
  }

  /** What `moves` says after a move: each body stands where the server put it, facing south unless told otherwise. */
  function arrive(scene: WorldScene, ...placed: [string, Point, Heading?][]): void {
    for (const [entityId, at, facing = 0] of placed) scene.updatePosition(entityId, at, facing, undefined);
  }

  it('holds both bodies of a swap where they were drawn while the positions arrive, then side-steps them half way round the point between them, facing each other, to where the server put them', () => {
    const scene = standingPair();
    const play = spyOnPlay();
    scene.showMove('swap', 'mira', 'brin', BRIN, MIRA);
    arrive(scene, ['mira', BRIN], ['brin', MIRA]);
    run(scene, SWAP_DRAW.reachSeconds - 0.01);
    expectNear(drawnAt(scene, 'mira'), MIRA, 9);
    expectNear(drawnAt(scene, 'brin'), BRIN, 9);
    expect([scene.drawnMoving('mira'), scene.drawnMoving('brin')]).toEqual([true, true]);
    expect([startedOn(scene, play, 'mira'), startedOn(scene, play, 'brin')]).toEqual([['Interact'], []]);

    run(scene, 0.01 + SWAP_SECONDS / 2);
    // Half way, each stands a quarter round, Mira stepping to her left, toward -z, and Brin to his.
    expectNear(drawnAt(scene, 'mira'), { x: 3.325, z: 2.675 }, 3);
    expectNear(drawnAt(scene, 'brin'), { x: 3.325, z: 3.325 }, 3);
    expect(Math.cos(scene._yawFor('mira')! - headingRadians(0))).toBeGreaterThan(0.99);
    expect(Math.cos(scene._yawFor('brin')! - headingRadians(180))).toBeGreaterThan(0.99);
    for (const id of ['mira', 'brin']) {
      expect(startedOn(scene, play, id).at(-1)).toBe('Running_Strafe_Left');
      expect(actionOn(scene, id, 'Running_Strafe_Left').timeScale).toBe(SWAP_DRAW.strafeSpeed);
    }

    run(scene, SWAP_SECONDS / 2 + 0.01);
    expectNear(drawnAt(scene, 'mira'), BRIN, 9);
    expectNear(drawnAt(scene, 'brin'), MIRA, 9);
    expect([scene.drawnMoving('mira'), scene.drawnMoving('brin')]).toEqual([false, false]);
    run(scene, 0.5);
    expect([scene._poseFor('mira'), scene._poseFor('brin')]).toEqual(['idle', 'idle']);
  });

  it('holds a pushed body until the shove meets it, then flinches it and slides it out to where the server put it', () => {
    const away = { x: 4.65, z: 3 };
    const scene = standingPair();
    run(scene, 1);
    const play = spyOnPlay();
    scene.showMove('push', 'mira', 'brin', undefined, away);
    arrive(scene, ['brin', away]);
    run(scene, PUSH_CONTACT_SECONDS - 0.01);
    expectNear(drawnAt(scene, 'brin'), BRIN, 9);
    expect(startedOn(scene, play, 'mira')).toEqual(['Melee_Block']);

    // Moving from its contact, well before the block's strike share would have it.
    run(scene, 0.06);
    expect(drawnAt(scene, 'brin').x).toBeGreaterThan(BRIN.x + 0.1);
    expect(startedOn(scene, play, 'brin')).toEqual(['Hit_A']);
    run(scene, PUSH_SLIDE_SECONDS);
    expectNear(drawnAt(scene, 'brin'), away, 9);
    expectNear(drawnAt(scene, 'mira'), MIRA, 9);
  });

  it('starts a second move of a body mid-draw from where it is drawn then, a swap of one still sliding from a push included, and ends it where the server put it', () => {
    const scene = standingPair();
    const away = { x: 4.65, z: 3 };
    scene.showMove('push', 'mira', 'brin', undefined, away);
    arrive(scene, ['brin', away]);
    run(scene, PUSH_CONTACT_SECONDS + PUSH_SLIDE_SECONDS / 2);
    const sliding = drawnAt(scene, 'brin');
    expect(sliding.x).toBeGreaterThan(BRIN.x + 0.1);
    expect(sliding.x).toBeLessThan(away.x - 0.1);

    scene.showMove('swap', 'mira', 'brin', away, MIRA);
    arrive(scene, ['mira', away], ['brin', MIRA]);
    run(scene, SWAP_DRAW.reachSeconds - 0.01);
    expectNear(drawnAt(scene, 'brin'), sliding, 9);
    expectNear(drawnAt(scene, 'mira'), MIRA, 9);
    run(scene, 3);
    expectNear(drawnAt(scene, 'mira'), away, 9);
    expectNear(drawnAt(scene, 'brin'), MIRA, 9);
  });

  it('stands both bodies where the server put them at once under reduced motion, facing each other, the swapper still reaching out', () => {
    const scene = standingPair(true);
    const play = spyOnPlay();
    scene.showMove('swap', 'mira', 'brin', BRIN, MIRA);
    arrive(scene, ['mira', BRIN, 270], ['brin', MIRA, 90]);
    scene.tick(0.01);
    expectNear(drawnAt(scene, 'mira'), BRIN, 9);
    expectNear(drawnAt(scene, 'brin'), MIRA, 9);
    expect(Math.cos(scene._yawFor('mira')! - headingRadians(270))).toBeCloseTo(1, 9);
    expect(Math.cos(scene._yawFor('brin')! - headingRadians(90))).toBeCloseTo(1, 9);
    expect(scene.drawnMoving('mira')).toBe(false);
    expect(startedOn(scene, play, 'mira')).toEqual(['Interact']);
  });

  it("glides a fallen player's own body to where the server put it over the remote bodies' easing", () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(clientEntity({ position: MIRA, condition: 'fallen' }));
    run(scene, 1);

    const dragged = { x: 3.2, z: 3 };
    scene.easeFromDrawn('self');
    scene.updatePosition('self', dragged, 270, undefined);
    expectNear(drawnAt(scene, 'self'), MIRA, 9);
    scene.tick(REMOTE_INTERPOLATION_SECONDS / 2);
    expectNear(drawnAt(scene, 'self'), { x: 3.1, z: 3 }, 6);
    expect(scene.drawnMoving('self')).toBe(false);
    scene.tick(REMOTE_INTERPOLATION_SECONDS / 2);
    expectNear(drawnAt(scene, 'self'), dragged, 9);
  });

  it("draws a hold's rope from the holder's hand while both bodies are in view, and drops every rope as a new space starts", () => {
    const { scene, world } = roomScene(inn);
    scene.placeEntity(peer({ id: 'mira', position: MIRA, facing: 90 }));
    scene.placeEntity(peer({ id: 'brin', name: 'Brin', position: BRIN, condition: 'fallen' }));
    const ropes = (): THREE.Mesh[] => ropesIn(scene);
    scene.showHold('brin', 'mira');
    scene.tick(0.01);
    const [rope] = ropes();
    const hand = boneOf(scene, 'mira', 'handslotr');
    const first = new THREE.Vector3();
    const positions = rope!.geometry.getAttribute('position');
    for (let side = 0; side < 6; side += 1) first.add(new THREE.Vector3().fromBufferAttribute(positions, side));
    expect(first.divideScalar(6).distanceTo(hand)).toBeCloseTo(0, 6);

    scene.removeEntity('mira');
    scene.tick(0.01);
    expect(ropes()).toHaveLength(0);
    scene.placeEntity(peer({ id: 'mira', position: MIRA, facing: 90 }));
    scene.tick(0.01);
    expect(ropes()).toHaveLength(1);

    scene.enterSpace(world);
    scene.addSector(inn);
    scene.placeEntity(clientEntity({ position: MIRA }));
    scene.placeEntity(peer({ id: 'mira', position: MIRA, facing: 90 }));
    scene.placeEntity(peer({ id: 'brin', name: 'Brin', position: BRIN, condition: 'fallen' }));
    scene.tick(0.01);
    expect(ropes()).toHaveLength(0);
  });

  /** A scene with Mira standing beside Brin lying fallen, her hold of him just taken (`taken`) or told again. */
  function heldPair(taken: boolean, reducedMotion = false): { scene: WorldScene; started: () => string[]; heldEnd: () => THREE.Vector3 } {
    const { scene } = roomScene(inn, reducedMotion);
    scene.placeEntity(peer({ id: 'mira', position: MIRA, facing: 90 }));
    scene.placeEntity(peer({ id: 'brin', name: 'Brin', position: BRIN, condition: 'fallen' }));
    run(scene, 0.5);
    const play = spyOnPlay();
    scene.showHold('brin', 'mira', taken);
    // Brin's body has no wrist bone, so the rope ends over his feet.
    const heldEnd = (): THREE.Vector3 =>
      entityStateOf(scene, 'brin')
        .modelHolder.getWorldPosition(new THREE.Vector3())
        .add(new THREE.Vector3(0, 0.1, 0));
    return { scene, started: () => startedOn(scene, play, 'mira'), heldEnd };
  }

  it('throws the rope as a hold is taken, the holder playing the throw and the rope leaving the hand within its wind-up, then flying out to the wrist', () => {
    const { scene, started, heldEnd } = heldPair(true);
    expect(started()).toEqual(['Throw']);
    run(scene, 0.2);
    expect(ropesIn(scene)).toHaveLength(0);

    run(scene, 0.1);
    const [rope] = ropesIn(scene);
    expect(rope).toBeDefined();
    expect(ropeEnd(rope!).distanceTo(heldEnd())).toBeGreaterThan(0.1);
    run(scene, THROW_ARC.seconds);
    expect(ropeEnd(rope!).distanceTo(heldEnd())).toBeCloseTo(0, 6);
  });

  it.each([
    ['a hold told again', false, false],
    ['a hold taken under reduced motion', true, true],
  ])('hangs the rope at once with no throw for %s', (_label, taken, reducedMotion) => {
    const { scene, started, heldEnd } = heldPair(taken, reducedMotion);
    scene.tick(0.01);
    expect(started()).toEqual([]);
    expect(ropeEnd(ropesIn(scene)[0]!).distanceTo(heldEnd())).toBeCloseTo(0, 6);
  });
});

describe('a fallen dreamer', () => {
  const inn = room('EdariaInn');
  const AT = { x: 3, z: 3 };
  const AHEAD = FALLEN_BODY_BEHIND.vigils;

  /** Where the body's root is drawn once `share` of the way ahead of `at` along `facing`. */
  function rootAhead(at: Point, facing: number, share: number): Point {
    const yaw = headingRadians(facing);
    return { x: at.x + Math.sin(yaw) * AHEAD * share, z: at.z + Math.cos(yaw) * AHEAD * share };
  }

  it('lies centred over where it stands, where the node its rings hang on stays, the body drawn ahead along the way it faces as it is dragged round, and eases back as it is raised', () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ people: 'vigils', position: AT, facing: 90, condition: 'fallen' }));
    scene.tick(0.01);
    expectNear(nodeOf(scene, 'peer').position, AT, 9);
    expectNear(boneOf(scene, 'peer', 'root'), rootAhead(AT, 90, 1), 6);

    const dragged = { x: 3.5, z: 3.5 };
    scene.updatePosition('peer', dragged, 180, undefined);
    run(scene, 1);
    expectNear(nodeOf(scene, 'peer').position, dragged, 9);
    expectNear(boneOf(scene, 'peer', 'root'), rootAhead(dragged, 180, 1), 6);

    scene.updateCondition('peer', 'hale');
    run(scene, CLIP_TRANSITION_DURATION / 2);
    expectNear(boneOf(scene, 'peer', 'root'), rootAhead(dragged, 180, 0.5), 6);
    run(scene, CLIP_TRANSITION_DURATION / 2);
    expectNear(boneOf(scene, 'peer', 'root'), dragged, 9);
  });

  /** Where the server lays a dreamer felled at `AT` facing south: back north by their body. */
  const LIES = { x: AT.x, z: AT.z - AHEAD };

  it("falls with its root where it stood, the node easing back under the body to where it lies along the fall's travel, and stands up there as it is raised", () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ people: 'vigils', position: AT, facing: 0 }));
    run(scene, 0.5);
    scene.updateCondition('peer', 'fallen');
    scene.updatePosition('peer', LIES, 0, undefined);
    const [start, end] = FALL_TRAVEL.map((share) => share * CLIP_SECONDS);
    run(scene, start!);
    expectNear(boneOf(scene, 'peer', 'root'), AT, 9);
    expectNear(nodeOf(scene, 'peer').position, AT, 9);
    run(scene, (end! - start!) / 2);
    expectNear(boneOf(scene, 'peer', 'root'), AT, 6);
    expectNear(nodeOf(scene, 'peer').position, { x: AT.x, z: (AT.z + LIES.z) / 2 }, 6);
    run(scene, (end! - start!) / 2 + 1);
    expectNear(boneOf(scene, 'peer', 'root'), AT, 6);
    expectNear(nodeOf(scene, 'peer').position, LIES, 9);

    scene.updateCondition('peer', 'hale');
    run(scene, CLIP_TRANSITION_DURATION);
    expectNear(boneOf(scene, 'peer', 'root'), LIES, 9);
  });

  it('holds a body a blow fells where it stood until the blow lands, though the server laid it back at once', () => {
    const { scene } = roomScene(inn);
    scene.placeEntity(peer({ people: 'vigils', position: AT, facing: 0, outfit: outfit({ mainHand: 'sword' }) }));
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: AT.x, z: AT.z + 0.8 } }));
    run(scene, 0.5);
    scene.showBlow('monster:1', 'peer', true);
    scene.updateCondition('peer', 'fallen');
    scene.updatePosition('peer', LIES, 0, undefined);
    run(scene, BLADE_LANDS - 0.05);
    expectNear(nodeOf(scene, 'peer').position, AT, 9);
    expectNear(boneOf(scene, 'peer', 'root'), AT, 9);
    run(scene, 0.1 + CLIP_SECONDS + 1);
    expectNear(boneOf(scene, 'peer', 'root'), AT, 6);
    expectNear(nodeOf(scene, 'peer').position, LIES, 9);
  });
});
