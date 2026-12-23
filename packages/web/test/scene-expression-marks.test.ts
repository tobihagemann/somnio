import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Point } from '@somnio/core';
import type { Posture } from '@somnio/protocol';
import { WorldScene } from '@/scene/worldScene';
import { EXPRESSION_MARK_DREAMERS, EXPRESSION_MARK_NAMES } from '@/scene/expressionMarks';
import { FadeOccluders } from '@/scene/fadeOccluders';
import { CHARACTER_SCALE } from '@/scene/placement';
import type { ClientEntity } from '@/client';
import { TEST_REGISTRY } from '../../core/test/support/worldFixture.ts';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';
import { recordingCompiler, sceneLightCount } from './helpers/programVariants';
import { clientEntity } from './helpers/worldFixture';

/**
 * The marks a laughing or crying dreamer gives off: a "ha" rising beside the head on each of the
 * laugh's three beats, and a tear falling from beside the eyes on each of the cry's four, each on
 * its clip's own time.
 */

const SLICE = 'Melee_1H_Attack_Slice_Horizontal';
const HEAD = [0, 0.53, 0] as const;

/** When each mark appears in its clip's loop, and how long it lasts, as the review page draws them. */
const LAUGH = { seconds: 2, starts: [0.3, 0.66, 1.02], life: 0.79 } as const;
const CRY = { seconds: 3, starts: [0.66, 0.84, 1.17, 1.35], life: 0.63 } as const;

/** A clip of `seconds` that holds the head where it stands. */
function holding(name: string, seconds: number): THREE.AnimationClip {
  return new THREE.AnimationClip(name, seconds, [new THREE.VectorKeyframeTrack('head.position', [0, seconds], [...HEAD, ...HEAD])]);
}

const CLIPS = [
  holding('Idle', 1),
  holding('Laugh', LAUGH.seconds),
  holding('Cry', CRY.seconds),
  holding('Hit_A', 1),
  holding('Death_A', 1),
  holding(SLICE, 1),
  holding('Punch', 1),
];

/** A skinned box on a root bone with a head bone over it, where the pack's bodies carry the head. */
function body(): THREE.Object3D {
  const root = Object.assign(new THREE.Bone(), { name: 'root' });
  const head = Object.assign(new THREE.Bone(), { name: 'head' });
  head.position.fromArray(HEAD);
  root.add(head);
  const geometry = new THREE.BoxGeometry(0.2, 0.8, 0.2).translate(0, 0.4, 0);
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

const ASSETS = stubModelAssets({ character: () => body(), clipsFor: () => CLIPS });

/**
 * A scene whose wall clock runs on with each tick, as a drawing tab's does, and `hide` moves it on
 * with no tick, as a hidden tab's does. `at` runs the scene on to `seconds` after the last pose was
 * taken, in steps of a hundredth at most.
 */
function marksScene(reducedMotion = false): {
  scene: WorldScene;
  pose: (entityId: string, posture: Posture | undefined) => void;
  at: (seconds: number) => void;
  hide: (ms: number) => void;
} {
  let wallMs = 0;
  let posedFor = 0;
  const scene = new WorldScene(ASSETS, TEST_REGISTRY, 16 / 9, reducedMotion, () => wallMs);
  const tick = (seconds: number): void => {
    wallMs += seconds * 1000;
    posedFor += seconds;
    scene.tick(seconds);
  };
  return {
    scene,
    pose: (entityId, posture) => {
      scene.updatePosture(entityId, posture);
      posedFor = 0;
    },
    at: (seconds) => {
      const steps = Math.ceil((seconds - posedFor) / 0.01 - 1e-9);
      const step = (seconds - posedFor) / steps;
      for (let index = 0; index < steps; index += 1) tick(step);
    },
    hide: (ms) => (wallMs += ms),
  };
}

function place(scene: WorldScene, id: string, position: Point, overrides: Partial<ClientEntity> = {}): void {
  scene.placeEntity(clientEntity({ id, kind: id.startsWith('monster:') ? 'monster' : 'peer', name: id, position, ...overrides }));
  scene.tick(0.01);
}

function marks(scene: WorldScene, kind: keyof typeof EXPRESSION_MARK_NAMES): THREE.Sprite[] {
  return scene.scene.getObjectsByProperty('name', EXPRESSION_MARK_NAMES[kind]) as THREE.Sprite[];
}

function shown(scene: WorldScene, kind: keyof typeof EXPRESSION_MARK_NAMES): THREE.Sprite[] {
  return marks(scene, kind).filter((sprite) => sprite.visible);
}

function headBone(scene: WorldScene, entityId: string): THREE.Object3D {
  const head = entityStateOf(scene, entityId).node.getObjectByName('head')!;
  head.updateWorldMatrix(true, false);
  return head;
}

function headOf(scene: WorldScene, entityId: string): THREE.Vector3 {
  return headBone(scene, entityId).getWorldPosition(new THREE.Vector3());
}

/** The action of a named clip on an entity's body. */
function actionOf(scene: WorldScene, entityId: string, clipName: string): THREE.AnimationAction | undefined {
  const mixer = entityStateOf(scene, entityId).mixer as unknown as { _actions: THREE.AnimationAction[] };
  return mixer._actions.find((action) => action.getClip().name === clipName);
}

afterEach(() => vi.restoreAllMocks());

describe("a laughing or crying dreamer's marks", () => {
  it.each([
    ['laughing', LAUGH],
    ['crying', CRY],
  ] as const)('shows each mark while %s from the first frame of its beat to the last of its life, on every loop', (pose, { seconds, starts, life }) => {
    const { scene, pose: take, at } = marksScene();
    place(scene, 'peer', { x: 10, z: 10 });
    take('peer', { pose });
    const expected = (time: number): number => starts.filter((start) => start <= time % seconds && time % seconds < start + life).length;
    const edges = [...starts, ...starts.map((start) => start + life)].sort((a, b) => a - b);
    for (const loop of [0, seconds])
      for (const edge of edges)
        for (const time of [loop + edge - 0.005, loop + edge + 0.005]) {
          at(time);
          expect(shown(scene, pose), `${time} s into the pose`).toHaveLength(expected(time));
        }
  });

  it('grows a "ha" in, fades it out, and tips it outward beside the head to the side of a body facing east, never smaller than 15 px on screen', () => {
    const { scene, pose, at } = marksScene();
    scene.setViewportSize(800, 450);
    place(scene, 'peer', { x: 10, z: 10 }, { facing: 90 });
    pose('peer', { pose: 'laughing' });
    const size = Math.max(0.12 * CHARACTER_SCALE, ((scene.camera.top - scene.camera.bottom) / 450) * 15);
    expect(size).toBeGreaterThan(0.12 * CHARACTER_SCALE);
    const across = size / CHARACTER_SCALE;
    const first = (): THREE.Sprite => marks(scene, 'laughing')[0]!;

    at(0.3 + 0.05 * 0.79);
    expect(first().scale.x).toBeCloseTo(size * 0.35, 6);
    expect(first().material.opacity).toBe(1);

    at(0.3 + 0.5 * 0.79);
    expect(first().scale.x).toBeCloseTo(size, 6);
    expect(first().material.opacity).toBe(1);
    // Facing east, the body's own left (the first mark's side) lies north, toward -z, and its face east.
    const north = new THREE.Vector3(0, 0, -1).applyQuaternion(scene.camera.quaternion.clone().invert()).x;
    expect(first().material.rotation).toBeCloseTo(-north * (0.19 + 0.09), 6);
    const offset = first().position.clone().sub(headOf(scene, 'peer'));
    expect(offset.z).toBeCloseTo(-(0.21 + 0.48 * across + 0.04) * CHARACTER_SCALE, 6);
    expect(offset.y).toBeCloseTo((0.12 + 0.11 + (across - 0.12) * 0.7) * CHARACTER_SCALE, 6);
    expect(offset.x).toBeCloseTo(0.32 * CHARACTER_SCALE, 6);

    at(0.3 + 0.9 * 0.79);
    expect(first().material.opacity).toBeCloseTo(0.3, 6);
  });

  it("sheds a tear from beside the eyes of a body facing east along the body's own side, north and south, drifting on east", () => {
    const { scene, pose, at } = marksScene();
    place(scene, 'peer', { x: 10, z: 10 }, { facing: 90 });
    pose('peer', { pose: 'crying' });
    const time = 0.66 + 0.5 * 0.63;
    at(time);

    const expected = [
      { side: 1, t: 0.5 },
      { side: -1, t: (time - 0.84) / 0.63 },
    ].map(({ side, t }) =>
      headBone(scene, 'peer')
        .localToWorld(new THREE.Vector3(side * 0.21, 0.22, 0.51))
        .add(new THREE.Vector3(0.09 * t, t * (0.24 - 0.49 * t), -side * t * (0.33 + 0.064)).multiplyScalar(CHARACTER_SCALE)),
    );
    const tears = shown(scene, 'crying');
    expect(tears).toHaveLength(2);
    tears.forEach((tear, index) => {
      expect(tear.position.x).toBeCloseTo(expected[index]!.x, 6);
      expect(tear.position.y).toBeCloseTo(expected[index]!.y, 6);
      expect(tear.position.z).toBeCloseTo(expected[index]!.z, 6);
    });
  });

  it.each([
    [0, 0.2],
    [90, 0.5],
    [180, 0.8],
    [270, 0.5],
  ])("trails a tear's point back along the arc it flies on screen, for a body facing %i°, %f into its life", (facing, share) => {
    const { scene, pose, at } = marksScene();
    place(scene, 'peer', { x: 10, z: 10 }, { facing });
    pose('peer', { pose: 'crying' });
    const time = 0.66 + share * 0.63;
    /** Where the first tear is drawn on screen, the camera's stretch of x by the aspect undone. */
    const drawn = (): { at: THREE.Vector2; rotation: number } => {
      const tear = shown(scene, 'crying')[0]!;
      scene.camera.updateMatrixWorld();
      const point = tear.position
        .clone()
        .sub(headOf(scene, 'peer'))
        .add(new THREE.Vector3(10, 0, 10))
        .project(scene.camera);
      return {
        at: new THREE.Vector2(point.x * (scene.camera.right - scene.camera.left), point.y * (scene.camera.top - scene.camera.bottom)),
        rotation: tear.material.rotation,
      };
    };
    at(time - 0.01);
    const before = drawn();
    at(time);
    const { rotation } = drawn();
    at(time + 0.01);
    const after = drawn();

    const flight = after.at.clone().sub(before.at).normalize();
    const tip = new THREE.Vector2(-Math.sin(rotation), Math.cos(rotation));
    expect(tip.dot(flight)).toBeLessThan(-0.999);
  });

  /** A dreamer laughing beside a nightmare, 0.7 s in, with two of its marks shown. */
  function laughingBeside(): WorldScene {
    const { scene, pose, at } = marksScene();
    place(scene, 'monster:1', { x: 10.8, z: 10 });
    place(scene, 'peer', { x: 10, z: 10 });
    pose('peer', { pose: 'laughing' });
    at(0.7);
    expect(shown(scene, 'laughing')).toHaveLength(2);
    return scene;
  }

  it.each([
    ['its pose ends', (scene: WorldScene) => scene.updatePosture('peer', undefined)],
    ['its body leaves', (scene: WorldScene) => scene.removeEntity('peer')],
  ])('takes the marks away the frame %s', (_, end) => {
    const scene = laughingBeside();
    end(scene);
    scene.tick(0.01);
    expect(shown(scene, 'laughing')).toHaveLength(0);
  });

  it("takes the marks away the frame a lethal blow's posture ends the pose, while the laugh plays on until the blow lands", () => {
    const scene = laughingBeside();
    scene.showBlow('monster:1', 'peer', true);
    scene.updateCondition('peer', 'fallen');
    scene.updatePosture('peer', undefined);
    scene.tick(0.01);
    expect(actionOf(scene, 'peer', 'Laugh')!.getEffectiveWeight()).toBe(1);
    expect(shown(scene, 'laughing')).toHaveLength(0);
  });

  it('shows none after a stall until the next loop of the clip', () => {
    const { scene, pose, at, hide } = marksScene();
    place(scene, 'peer', { x: 10, z: 10 });
    pose('peer', { pose: 'laughing' });
    at(0.35);
    expect(shown(scene, 'laughing')).toHaveLength(1);

    hide(2000);
    for (let time = 0.4; time < LAUGH.seconds - 0.01; time += 0.05) {
      at(time);
      expect(shown(scene, 'laughing'), `${time} s into the pose`).toHaveLength(0);
    }
    at(LAUGH.seconds + 0.35);
    expect(shown(scene, 'laughing')).toHaveLength(1);
  });

  it('compiles the program the marks draw in the prewarm, and adds no light', async () => {
    const { scene, pose, at } = marksScene();
    const { renderer, compileAsync, uncompiled } = recordingCompiler();
    const before = sceneLightCount(scene.scene);
    await scene.prewarm(renderer);

    place(scene, 'peer', { x: 10, z: 10 });
    place(scene, 'peer:2', { x: 12, z: 10 });
    pose('peer', { pose: 'laughing' });
    pose('peer:2', { pose: 'crying' });
    at(0.7);
    const drawn = [...shown(scene, 'laughing'), ...shown(scene, 'crying')];
    expect(drawn).toHaveLength(3);
    expect(compileAsync).toHaveBeenCalledWith(drawn[0]!.parent, scene.camera, scene.scene);
    expect(uncompiled(...drawn)).toEqual([]);
    expect(sceneLightCount(scene.scene)).toBe(before);
  });

  it.each([
    ['laughing', LAUGH],
    ['crying', CRY],
  ] as const)('has the marks of one %s draw over the see-through spots as they open and close', (pose, { starts }) => {
    const { scene, pose: take, at } = marksScene();
    place(scene, 'peer', { x: 10, z: 10 });
    take('peer', { pose });
    at(starts[0] + 0.1);
    const [mark] = shown(scene, pose);
    expect(mark!.renderOrder).toBe(0);
    vi.spyOn(FadeOccluders.prototype, 'overSpots').mockImplementation((order) => 20 + order);
    expect(mark!.renderOrder).toBe(20);
  });

  it('shows none under reduced motion', () => {
    const { scene, pose, at } = marksScene(true);
    place(scene, 'peer', { x: 10, z: 10 });
    place(scene, 'peer:2', { x: 12, z: 10 });
    pose('peer', { pose: 'laughing' });
    pose('peer:2', { pose: 'crying' });
    for (let time = 0.1; time < CRY.seconds; time += 0.1) {
      at(time);
      expect([...shown(scene, 'laughing'), ...shown(scene, 'crying')]).toHaveLength(0);
    }
  });

  it('draws the marks of as many laughing dreamers at once as the pool is sized for, and gives one more those of one that stops', () => {
    const { scene, pose, at } = marksScene();
    const ids = Array.from({ length: EXPRESSION_MARK_DREAMERS + 1 }, (_, index) => `peer:${index + 1}`);
    ids.forEach((id, index) => place(scene, id, { x: 10 + 3 * index, z: 10 }));
    for (const id of ids) pose(id, { pose: 'laughing' });
    const laughing = (): string[] => shown(scene, 'laughing').map((mark) => ids.find((id) => mark.position.distanceTo(headOf(scene, id)) < 1)!);

    at(0.5);
    expect(laughing()).toEqual(ids.slice(0, EXPRESSION_MARK_DREAMERS));

    scene.updatePosture('peer:1', undefined);
    scene.tick(0.01);
    expect(laughing()).toEqual(ids.slice(1));
    expect(marks(scene, 'laughing').length).toBeLessThanOrEqual(LAUGH.starts.length * EXPRESSION_MARK_DREAMERS);
  });
});
