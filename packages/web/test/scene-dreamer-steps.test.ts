import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { bundledModelRegistry, gaitMetersPerSecond, headingRadians, speedMultiplier } from '@somnio/core';
import type { Gait } from '@somnio/protocol';
import { CLIP_TRANSITION_DURATION, STEP_METERS_PER_SECOND } from '@/scene/animation';
import { WorldScene } from '@/scene/worldScene';
import { clientEntity } from './helpers/worldFixture';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';

/**
 * How a dreamer's feet meet the ground: a step backward or aside played at the pace the body goes, and no
 * sole sinking while clips blend.
 */

const FRAME = 1 / 60;
const HOME = { x: 10, z: 10 };
const LEG = 0.5;
/** How far each clip swings the leg, to one side or the other. */
const SWING = Math.PI / 6;
/** How far a sole may sink in a blend, in meters. */
const SUNK = 0.004;

/** A body on one leg, the foot at its end flat on the ground and the toes before it. */
function body(): THREE.Object3D {
  const [hips, foot, toes] = ['hips', 'footl', 'toesl'].map((name) => Object.assign(new THREE.Bone(), { name })) as [THREE.Bone, THREE.Bone, THREE.Bone];
  hips.position.y = LEG;
  foot.position.y = -LEG;
  toes.position.z = 0.05;
  hips.add(foot);
  foot.add(toes);
  const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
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
  mesh.add(hips);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([hips, foot, toes]));
  return new THREE.Object3D().add(mesh);
}

/** A clip that holds the leg swung by `angle`, the hips just as low as keeps the foot flat on the ground. */
function planted(name: string, angle: number): THREE.AnimationClip {
  const turn = (by: number): number[] => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), by).toArray();
  return new THREE.AnimationClip(name, 1, [
    new THREE.VectorKeyframeTrack('hips.position', [0], [0, LEG * Math.cos(angle), 0]),
    new THREE.QuaternionKeyframeTrack('hips.quaternion', [0], turn(angle)),
    new THREE.QuaternionKeyframeTrack('footl.quaternion', [0], turn(-angle)),
  ]);
}

const CLIPS = [
  planted('Idle', SWING),
  ...['Walking_A', 'Running_A', 'Sneaking', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right'].map((name) => planted(name, -SWING)),
];

function withDreamer(gait: Gait = 'run'): WorldScene {
  const world = new WorldScene(stubModelAssets({ character: () => body(), clipsFor: () => CLIPS }), bundledModelRegistry(), 1, false, () => 0);
  world.placeEntity(clientEntity({ id: 'peer', kind: 'peer', people: 'vigils', characterModelId: 'dreamer-vigils', position: HOME, gait }));
  world.tick(FRAME);
  return world;
}

/** Moves the dreamer on for a frame along `travel`, facing north. */
function step(world: WorldScene, travel: number): void {
  const { x, z } = entityStateOf(world, 'peer').position;
  const toward = headingRadians(travel);
  world.updatePosition('peer', { x: x + Math.sin(toward) * 0.02, z: z + Math.cos(toward) * 0.02 }, 0, travel);
  world.tick(FRAME);
}

describe("a dreamer's step backward or aside", () => {
  it.each(
    (['run', 'jog', 'walk'] as const).flatMap((gait) =>
      (
        [
          { direction: 'backward', travel: 180, clip: 'Walking_Backwards' },
          { direction: 'strafeLeft', travel: 90, clip: 'Running_Strafe_Left' },
          { direction: 'strafeRight', travel: 270, clip: 'Running_Strafe_Right' },
        ] as const
      ).map((step) => ({ gait, ...step })),
    ),
  )('plays $clip at a $gait as fast as it carries the body over the ground', ({ gait, direction, travel, clip }) => {
    const world = withDreamer(gait);
    step(world, travel);

    const { action } = entityStateOf(world, 'peer');
    expect(action!.getClip().name).toBe(clip);
    expect(action!.timeScale * STEP_METERS_PER_SECOND[clip]!).toBeCloseTo(gaitMetersPerSecond(gait) * speedMultiplier(direction), 9);
  });

  it('follows a change of gait under way, and leaves the way forward at its own pace', () => {
    const world = withDreamer('run');
    step(world, 180);
    expect(entityStateOf(world, 'peer').action!.timeScale).toBe(1);

    world.updateGait('peer', 'jog');
    step(world, 180);
    expect(entityStateOf(world, 'peer').action!.timeScale).toBeCloseTo(2 / 3, 9);

    step(world, 0);
    const { action } = entityStateOf(world, 'peer');
    expect([action!.getClip().name, action!.timeScale]).toEqual(['Walking_A', 1]);
  });
});

describe("a dreamer's soles while clips blend", () => {
  const solesAt = (world: WorldScene): number => {
    const { node, modelHolder } = entityStateOf(world, 'peer');
    return modelHolder.getObjectByName('footl')!.getWorldPosition(new THREE.Vector3()).y - node.position.y;
  };

  it('stay on the ground from standing into a run and back, the body raised only while both are drawn', () => {
    const world = withDreamer();
    const raised = (): number => entityStateOf(world, 'peer').modelHolder.position.y;
    expect(raised()).toBe(0);

    let most = 0;
    const blend = (frame: () => void): void => {
      for (let elapsed = 0; elapsed < CLIP_TRANSITION_DURATION + 2 * FRAME; elapsed += FRAME) {
        frame();
        most = Math.max(most, raised());
        expect(solesAt(world)).toBeGreaterThan(-SUNK);
        expect(solesAt(world)).toBeLessThan(SUNK);
      }
      expect(raised()).toBe(0);
    };
    blend(() => step(world, 0));
    // Left alone, the leg passing through upright half way would sink the foot by what the hips are lowered.
    expect(most).toBeGreaterThan(0.03);

    while (entityStateOf(world, 'peer').action!.getClip().name !== 'Idle') world.tick(FRAME);
    blend(() => world.tick(FRAME));
  });

  it('are left to a body that is no dreamer', () => {
    const world = withDreamer();
    world.placeEntity(clientEntity({ id: 'npc:Glade/first', kind: 'npc', characterModelId: 'libus', position: HOME }));
    world.tick(FRAME);
    world.updatePosition('npc:Glade/first', { x: 10.1, z: 10 }, 90, 90);
    for (let elapsed = 0; elapsed < CLIP_TRANSITION_DURATION / 2; elapsed += FRAME) world.tick(FRAME);

    expect(entityStateOf(world, 'npc:Glade/first').modelHolder.position.y).toBe(0);
  });
});
