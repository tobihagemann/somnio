import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { ClientWorld } from '@/client';
import type { TargetMark } from '@/client';
import { FadeOccluders } from '@/scene/fadeOccluders';
import type { ModelAssets } from '@/scene/modelAssets';
import { WorldScene } from '@/scene/worldScene';
import { seededSequence } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { lyingBody } from './helpers/lyingBody';
import { stubModelAssets } from './helpers/modelAssets';
import { programVariants, recordingCompiler } from './helpers/programVariants';
import { clientEntity } from './helpers/worldFixture';

/** The camera's bearing round the up axis, from +z toward +x. At its pitch of 45°, a ray climbs a meter with each meter it goes toward the camera. */
const BEARING = THREE.MathUtils.degToRad(35);
const FRAME = 0.02;
const MARK: TargetMark = { locked: false, acting: false };
const PLAYER_AT = { x: 10, z: 10 };

const BARK = new THREE.MeshStandardMaterial();
/** A column 0.6 m across and 4 m tall, and a slab 0.2 m thick that hangs 3.38 to 3.58 m up. */
const COLUMN = new THREE.BoxGeometry(0.6, 4, 0.6).translate(0, 2, 0);
const SLAB = new THREE.BoxGeometry(0.4, 0.2, 0.4).translate(0, 3.48, 0);
/** A sheet that shows from its front alone, which it turns to +z, 4 m tall. */
const SHEET = new THREE.PlaneGeometry(2, 4).translate(0, 2, 0);

const stands = (id: string) => ({
  id,
  model: { stem: id, expectedClips: [] },
  footprint: { width: 0.6, depth: 0.6 },
  colliders: [],
  walkSurfaces: [],
  doors: [],
});
const REGISTRY = {
  ...TEST_REGISTRY,
  objectModels: [
    ...TEST_REGISTRY.objectModels,
    ...['column', 'slab', 'sheet'].map(stands),
    { ...stands('lamp'), light: { kind: 'lamp' as const, x: 0, y: 3, z: 0 } },
  ],
};

const GEOMETRY: Record<string, THREE.BufferGeometry> = { column: COLUMN, lamp: COLUMN, slab: SLAB, sheet: SHEET };

function assets(overrides: Partial<ModelAssets> = {}): ModelAssets {
  return stubModelAssets({
    character: () => new THREE.Object3D(),
    object: (id) => (GEOMETRY[id] === undefined ? undefined : new THREE.Mesh(GEOMETRY[id], BARK)),
    ...overrides,
  });
}

function makeScene(models: ModelAssets = assets()): WorldScene {
  return new WorldScene(models, REGISTRY, 1, false, () => 0);
}

/** The point `meters` toward the camera from `from` over the ground, and `aside` to the right as the camera sees it. */
function toward(from: { x: number; z: number }, meters: number, aside = 0): { x: number; z: number } {
  return {
    x: from.x + meters * Math.sin(BEARING) + aside * Math.cos(BEARING),
    z: from.z + meters * Math.cos(BEARING) - aside * Math.sin(BEARING),
  };
}

function placement(id: string, modelId: string, at: { x: number; z: number }, yaw = 0): SectorView['placements'][number] {
  return { id, modelId, ...at, yaw, elevation: 0 };
}

function land(...placements: SectorView['placements']): SectorView {
  return outdoorSector('Land', { x: 0, z: 0 }, { placements });
}

function run(scene: WorldScene, seconds: number): void {
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += FRAME) scene.tick(FRAME);
}

function meshOf(scene: WorldScene, id: string, sector = 'Land'): THREE.Mesh {
  return scene.placementNode(sector, id)!.children.find((child) => (child as THREE.Mesh).isMesh) as THREE.Mesh;
}

function opacityOf(scene: WorldScene, id: string, sector = 'Land'): number {
  return (meshOf(scene, id, sector).material as THREE.Material).opacity;
}

/** A scene with the player at `PLAYER_AT` among `placements`. */
function sceneAmong(...placements: SectorView['placements']): WorldScene {
  const scene = makeScene();
  scene.addSector(land(...placements));
  scene.placeEntity(clientEntity({ position: PLAYER_AT }));
  return scene;
}

describe('a placement that hides the player from the camera', () => {
  it('starts to fade within 0.1 s, is down to 0.3 within 0.3 s, and returns once it hides them no longer', () => {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 6)));
    run(scene, 0.5);
    expect(meshOf(scene, 'column-1').material).toBe(BARK);

    const behind = toward(PLAYER_AT, 4);
    scene.updatePosition('self', behind, 0, undefined);
    run(scene, 0.1);
    expect(opacityOf(scene, 'column-1')).toBeLessThan(1);
    run(scene, 0.2);
    expect(opacityOf(scene, 'column-1')).toBeCloseTo(0.3, 9);
    run(scene, 1);
    expect(opacityOf(scene, 'column-1')).toBeCloseTo(0.3, 9);

    const faded = vi.spyOn(meshOf(scene, 'column-1').material as THREE.Material, 'dispose');
    scene.updatePosition('self', PLAYER_AT, 0, undefined);
    run(scene, 0.3);
    expect(meshOf(scene, 'column-1').material).toBe(BARK);
    expect(BARK.opacity).toBe(1);
    expect(faded).toHaveBeenCalledTimes(1);
  });

  it('fades alone: not one beside them, behind them, too low, or of the same model elsewhere', () => {
    const scene = sceneAmong(
      placement('before', 'column', toward(PLAYER_AT, 1.5)),
      placement('beside', 'column', toward(PLAYER_AT, 1.5, 1.2)),
      placement('behind', 'column', toward(PLAYER_AT, -1.5)),
      // The slab hangs over the line to their head.
      placement('over', 'slab', toward(PLAYER_AT, 2)),
      placement('far', 'column', { x: 2, z: 17 }),
    );
    run(scene, 0.3);
    expect(['before', 'beside', 'behind', 'over', 'far'].map((id) => meshOf(scene, id).material === BARK)).toEqual([false, true, true, true, true]);
  });

  it('fades where only a narrow gap down their middle shows them', () => {
    const scene = sceneAmong(placement('left', 'column', toward(PLAYER_AT, 1.5, -0.55)), placement('right', 'column', toward(PLAYER_AT, 1.5, 0.55)));
    run(scene, 0.3);
    expect(['left', 'right'].map((id) => meshOf(scene, id).material === BARK)).toEqual([false, false]);
  });

  it('keeps its shadow and its halo', () => {
    const scene = sceneAmong(placement('lamp-1', 'lamp', toward(PLAYER_AT, 1.5)));
    const halo = scene.placementNode('Land', 'lamp-1')!.children.find((child) => (child as THREE.Sprite).isSprite) as THREE.Sprite;
    const material = halo.material;
    run(scene, 0.3);
    expect(opacityOf(scene, 'lamp-1')).toBeCloseTo(0.3, 9);
    expect(meshOf(scene, 'lamp-1').castShadow).toBe(true);
    expect([halo.material, material.opacity]).toEqual([material, 1]);
  });

  it('is not a lamp whose halo alone is in the way', () => {
    const scene = sceneAmong(placement('lamp-1', 'lamp', toward(PLAYER_AT, 2.3, 0.8)));
    const halo = scene.placementNode('Land', 'lamp-1')!.children.find((child) => (child as THREE.Sprite).isSprite) as THREE.Sprite;
    halo.scale.setScalar(6);
    run(scene, 0.3);
    expect(meshOf(scene, 'lamp-1').material).toBe(BARK);
  });

  it('is found where it was built after the first look', () => {
    const scene = sceneAmong();
    scene.spreadSectors = true;
    run(scene, 0.3);
    scene.addSector(outdoorSector('Late', { x: 0, z: 0 }, { placements: [placement('column-1', 'column', toward(PLAYER_AT, 1.5))] }));
    run(scene, 0.4);
    expect(opacityOf(scene, 'column-1', 'Late')).toBeCloseTo(0.3, 9);
  });

  /** A placeholder stands 0.64 m tall, under the line to the player 1.5 m off, and in it 0.3 m off. */
  it("is found once its model has taken a placeholder's place, and draws the model whole where the placeholder had faded", async () => {
    const models = assets({ object: () => undefined });
    const scene = makeScene(models);
    scene.addSector(land(placement('low', 'column', toward(PLAYER_AT, 1.5)), placement('near', 'slab', toward(PLAYER_AT, 0.1))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    expect([opacityOf(scene, 'low'), opacityOf(scene, 'near')]).toEqual([1, expect.closeTo(0.3, 9)]);
    const placeholder = vi.spyOn(meshOf(scene, 'near').material as THREE.Material, 'dispose');

    models.object = (id) => assets().object(id);
    await scene.prewarm();
    expect(placeholder).toHaveBeenCalledTimes(1);
    expect(meshOf(scene, 'near').material).toBe(BARK);
    run(scene, 0.3);
    expect([opacityOf(scene, 'low'), opacityOf(scene, 'near')]).toEqual([expect.closeTo(0.3, 9), 1]);
  });

  /** The hall's porch stands 1.03 m up. The slab hangs in the line to a body there, and over the line to one on the ground. */
  it('is found before a body on a porch, seen from as high as the porch stands', () => {
    const at = { x: 11.9, z: 11 };
    const view = land(placement('hall-1', 'hall', PLAYER_AT), placement('slab-1', 'slab', toward(at, 2)));
    const world = new ClientWorld('outdoors', REGISTRY);
    const onPorch = makeScene();
    onPorch.enterSpace(world);
    world.addSector(view);
    const onGround = makeScene();
    for (const scene of [onPorch, onGround]) {
      scene.addSector(view);
      scene.placeEntity(clientEntity({ position: at }));
      run(scene, 0.3);
    }
    expect([opacityOf(onPorch, 'slab-1'), opacityOf(onGround, 'slab-1')]).toEqual([expect.closeTo(0.3, 9), 1]);
  });

  it('is found by a one-sided face turned to the camera, and not by one turned away, which it does not draw', () => {
    const at = toward(PLAYER_AT, 1.5);
    const degrees = THREE.MathUtils.radToDeg(BEARING);
    const scene = sceneAmong(placement('facing', 'sheet', at, degrees), placement('away', 'sheet', at, degrees + 180));
    run(scene, 0.3);
    expect([opacityOf(scene, 'facing'), opacityOf(scene, 'away')]).toEqual([expect.closeTo(0.3, 9), 1]);
  });

  it('is looked for all along a posed body, from its feet to its head', () => {
    const lying = lyingBody(
      () => new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0)),
      [2.4 * Math.cos(BEARING), 0.2, -2.4 * Math.sin(BEARING)],
    );
    const at = { x: 5, z: 10 };
    const across = { standing: 0, middle: 0.9, head: 1.8 };
    const faded = [undefined, { pose: 'lying' as const }].map((posture) => {
      const scene = makeScene(assets(lying));
      scene.addSector(land(...Object.entries(across).map(([id, aside]) => placement(id, 'column', toward(at, 1.5, aside)))));
      scene.placeEntity(clientEntity({ position: at, ...(posture === undefined ? {} : { posture }) }));
      run(scene, 0.3);
      return Object.keys(across).map((id) => opacityOf(scene, id) < 1);
    });
    expect(faded).toEqual([
      [true, false, false],
      [false, true, true],
    ]);
  });

  /** The body falls 1.8 m to the camera's right, where the first column no longer stands before it. */
  it('is looked for where a fallen body lies', () => {
    const head = Object.assign(new THREE.Bone(), { name: 'head' });
    head.position.y = 0.9;
    const body = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0)), head);
    const [x, z] = [2.4 * Math.cos(BEARING), -2.4 * Math.sin(BEARING)];
    const fall = new THREE.AnimationClip('Death_A', 1, [new THREE.VectorKeyframeTrack('head.position', [0, 1], [0, 0.9, 0, x, 0.2, z])]);
    const scene = makeScene(assets({ character: (id) => (id === 'ghost' ? body : new THREE.Object3D()), clipsFor: () => [fall] }));
    const fallenAt = { x: 5, z: 10 };
    scene.addSector(land(placement('standing', 'column', toward(fallenAt, 1.5)), placement('lying', 'column', toward(fallenAt, 1.5, 1.8))));
    scene.placeEntity(clientEntity({ position: { x: 16, z: 4 } }));
    scene.placeEntity(clientEntity({ id: 'peer', kind: 'peer', characterModelId: 'ghost', position: fallenAt }));
    scene.showSelection('peer', MARK);
    run(scene, 0.3);
    expect([opacityOf(scene, 'standing'), opacityOf(scene, 'lying')]).toEqual([expect.closeTo(0.3, 9), 1]);
    scene.updateCondition('peer', 'fallen');
    run(scene, 2);
    expect([opacityOf(scene, 'standing'), opacityOf(scene, 'lying')]).toEqual([1, expect.closeTo(0.3, 9)]);
  });
});

describe('a step of the fades', () => {
  it('asks for the points and the placements once, however many rays a long frame casts, and only where one is due', () => {
    const occluders = new FadeOccluders(6);
    const [points, placements] = [vi.fn(() => [new THREE.Vector3()]), vi.fn(() => [])];
    occluders.step(0.1, points, placements);
    expect([points.mock.calls.length, placements.mock.calls.length]).toEqual([1, 1]);
    // Each ray comes round every 0.075 s, so less than a sixth of that casts none.
    occluders.step(0.075 / 24, points, placements);
    occluders.step(0.075 / 24, points, placements);
    expect([points.mock.calls.length, placements.mock.calls.length]).toEqual([1, 1]);
  });

  /** At the slowest pace the detail governor takes as in time, a fade still starts within 0.1 s. */
  it('casts each ray again within 0.1 s over uneven frames of up to 22 ms', () => {
    const occluders = new FadeOccluders(6);
    const looked: number[] = [];
    let elapsed = 0;
    const points = (): THREE.Vector3[] =>
      Array.from({ length: 6 }, (_, ray) => Object.defineProperty(new THREE.Vector3(), 'x', { get: () => (ray === 5 && looked.push(elapsed), 0) }));
    const roll = seededSequence(9);
    for (let frame = 0; frame < 20_000; frame += 1) {
      const dt = 0.016 + 0.006 * roll();
      elapsed += dt;
      occluders.step(dt, points, () => []);
    }
    const waits = looked.slice(1).map((at, index) => at - looked[index]!);
    expect(waits.length).toBeGreaterThan(50);
    expect(Math.max(...waits)).toBeLessThan(0.1);
  });
});

describe('a placement that hides the target', () => {
  const FIRST = { x: 4, z: 5 };
  const SECOND = { x: 12, z: 3 };

  function targeting(): WorldScene {
    const scene = sceneAmong(placement('first', 'column', toward(FIRST, 1.5)), placement('second', 'column', toward(SECOND, 1.5)));
    for (const [id, position] of Object.entries({ one: FIRST, two: SECOND })) scene.placeEntity(clientEntity({ id, kind: 'monster', position }));
    return scene;
  }
  const faded = (scene: WorldScene): boolean[] => ['first', 'second'].map((id) => opacityOf(scene, id) < 0.31);

  it("fades for a new target while the old one's returns, and returns once the target is let go or driven off", () => {
    const scene = targeting();
    run(scene, 0.3);
    expect(faded(scene)).toEqual([false, false]);
    scene.showSelection('one', MARK);
    run(scene, 0.3);
    expect(faded(scene)).toEqual([true, false]);
    scene.showSelection('two', MARK);
    run(scene, 0.3);
    expect(faded(scene)).toEqual([false, true]);
    expect(meshOf(scene, 'first').material).toBe(BARK);
    scene.showSelection(undefined, MARK);
    run(scene, 0.3);
    expect(meshOf(scene, 'second').material).toBe(BARK);

    scene.showSelection('one', MARK);
    run(scene, 0.3);
    scene.fadeEntity('one');
    run(scene, 0.3);
    expect(meshOf(scene, 'first').material).toBe(BARK);
  });

  it('is looked for once while the player targets themselves', () => {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 1.5)));
    const rays = vi.spyOn(THREE.Raycaster.prototype, 'intersectObjects');
    const raysAsLooking = (): number => {
      rays.mockClear();
      run(scene, 1);
      return rays.mock.calls.length;
    };
    const alone = raysAsLooking();
    scene.showSelection('self', MARK);
    expect(alone).toBeGreaterThan(0);
    expect(raysAsLooking()).toBeLessThan(1.5 * alone);
    rays.mockRestore();
  });
});

describe('a fade under way', () => {
  function fading(): { scene: WorldScene; mesh: THREE.Mesh; dispose: MockInstance } {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 1.5)));
    run(scene, 0.16);
    const mesh = meshOf(scene, 'column-1');
    expect(mesh.material).not.toBe(BARK);
    return { scene, mesh, dispose: vi.spyOn(mesh.material as THREE.Material, 'dispose') };
  }

  it('ends as its sector leaves, whether the sector is disposed over frames or at once', () => {
    for (const spreads of [true, false]) {
      const { scene, mesh, dispose } = fading();
      scene.spreadSectors = spreads;
      scene.removeSector('Land');
      expect([mesh.material === BARK, dispose.mock.calls.length]).toEqual([true, 1]);
      run(scene, 0.3);
      expect(mesh.material).toBe(BARK);
    }
  });

  it('holds as it is while a swap keeps the space on screen, and ends at the reveal, which looks at once', () => {
    const { scene, mesh, dispose } = fading();
    const { opacity } = mesh.material as THREE.Material;
    scene.enterSpace(new ClientWorld('Room', REGISTRY));
    scene.addSector(interiorSector('Room', { placements: [placement('column-2', 'column', toward({ x: 5, z: 5 }, 1.5))] }));
    run(scene, 0.3);
    expect([(mesh.material as THREE.Material).opacity, dispose.mock.calls.length]).toEqual([opacity, 0]);

    scene.placeEntity(clientEntity({ position: { x: 5, z: 5 } }));
    expect(dispose).toHaveBeenCalledTimes(1);
    scene.tick(FRAME);
    expect(opacityOf(scene, 'column-2', 'Room')).toBeLessThan(1);
  });

  it('ends as the splash takes the screen, where nothing fades', () => {
    const { scene, dispose } = fading();
    scene.showSplash();
    expect(dispose).toHaveBeenCalledTimes(1);
    scene.addSector(land(placement('column-1', 'column', toward(PLAYER_AT, 1.5))));
    scene.placeEntity(clientEntity({ id: 'walker', kind: 'peer', position: PLAYER_AT }));
    scene.showSelection('walker', MARK);
    run(scene, 0.3);
    expect(meshOf(scene, 'column-1').material).toBe(BARK);
  });
});

describe('the programs a covered placement draws with', () => {
  /** Models as the pack has them: textured, painted by vertex and seen from both sides, both on one mesh, and a lantern's glass. */
  const [textured, painted, glass] = [
    new THREE.MeshStandardMaterial({ map: new THREE.Texture() }),
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
  ];
  const DRAWS: Record<string, THREE.Material | THREE.Material[]> = { column: textured, slab: [textured, painted], lamp: glass };
  const HALVES = COLUMN.clone();
  HALVES.clearGroups();
  HALVES.addGroup(0, 18, 0);
  HALVES.addGroup(18, 18, 1);

  it('were all compiled by the prewarm, and are still held once a fade has ended', async () => {
    const scene = makeScene(assets({ object: (id) => (DRAWS[id] === undefined ? undefined : new THREE.Mesh(HALVES, DRAWS[id])) }));
    const { renderer, uncompiled, unheld } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(land(...Object.keys(DRAWS).map((modelId) => placement(modelId, modelId, toward(PLAYER_AT, 1.5)))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    const nodes = Object.keys(DRAWS).map((id) => scene.placementNode('Land', id)!);
    expect(nodes.map((node) => [(node.children[0] as THREE.Mesh).material].flat()[0]!.opacity)).toEqual(
      [0.3, 0.3, 0.15].map((share) => expect.closeTo(share, 9) as number),
    );
    expect(uncompiled(...nodes)).toEqual([]);

    // Read as they fade, since what the fade gives back draws another program.
    const variants = new Set(nodes.flatMap((node) => [...programVariants(node)]));
    scene.updatePosition('self', { x: 2, z: 2 }, 0, undefined);
    run(scene, 0.3);
    expect(nodes.map((node) => (node.children[0] as THREE.Mesh).material)).toEqual(Object.values(DRAWS));
    expect(unheld(variants)).toEqual([]);
  });

  it('hold that of the box standing for a model that is missing', async () => {
    const scene = makeScene(assets({ object: () => undefined }));
    const { renderer, uncompiled } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(land(placement('missing', 'column', toward(PLAYER_AT, 0.3))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    expect(opacityOf(scene, 'missing')).toBeLessThan(1);
    expect(uncompiled(scene.placementNode('Land', 'missing')!)).toEqual([]);
  });
});
