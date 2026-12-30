import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ClientWorld } from '@/client';
import type { TargetMark } from '@/client';
import { FadeOccluders, SPOT_ORDER } from '@/scene/fadeOccluders';
import type { KeptBody } from '@/scene/fadeOccluders';
import { LOOT_BEAM_NAME, LOOT_LABEL_ORDER } from '@/scene/lootMarkers';
import type { ModelAssets } from '@/scene/modelAssets';
import { joinParts } from '@/scene/movements';
import { CHARACTER_SCALE } from '@/scene/placement';
import { QUEST_MARKER_NAME } from '@/scene/questMarkers';
import { groundDepthMesh, turfMaterial, GROUND_DRAW_ORDER } from '@/scene/turf';
import { WorldScene } from '@/scene/worldScene';
import { FALLEN_BODY_BEHIND, seededSequence } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { entityStateOf } from './helpers/entityState';
import { lyingBody } from './helpers/lyingBody';
import { stubModelAssets } from './helpers/modelAssets';
import { patchedShader } from './helpers/patchedShader';
import { programVariants, recordingCompiler } from './helpers/programVariants';
import { clientEntity } from './helpers/worldFixture';

/** The camera's bearing round the up axis, from +z toward +x. At its pitch of 45°, a ray climbs a meter with each meter it goes toward the camera. */
const BEARING = THREE.MathUtils.degToRad(35);
const FRAME = 0.02;
const MARK: TargetMark = { locked: false, acting: false };
const PLAYER_AT = { x: 10, z: 10 };
/** The yaw that turns a placement's front to the camera. */
const FACING_CAMERA = THREE.MathUtils.radToDeg(BEARING);
/** How tall a body stands as drawn. */
const BODY_METERS = 0.8;

const BARK = new THREE.MeshStandardMaterial();
const MOSS = new THREE.MeshStandardMaterial();
/** A column 0.6 m across and 4 m tall, and a slab 0.2 m thick that hangs 3.38 to 3.58 m up. */
const COLUMN = new THREE.BoxGeometry(0.6, 4, 0.6).translate(0, 2, 0);
const SLAB = new THREE.BoxGeometry(0.4, 0.2, 0.4).translate(0, 3.48, 0);
/** A wall 2 m wide and 0.2 m thick that hides `share` of a body, from its feet up, from 0.6 m before it. */
function wallHiding(share: number): THREE.BufferGeometry {
  const height = 0.5 + share * BODY_METERS;
  return new THREE.BoxGeometry(2, height, 0.2).translate(0, height / 2, 0);
}
const [LOW, HALF] = [wallHiding(0.33), wallHiding(0.5)];
/** A flat tile, which hides nothing. */
const TILE = new THREE.BoxGeometry(1, 0.01, 1).translate(0, 0.005, 0);
/** A sheet that shows from its front alone, which it turns to +z, 4 m tall. */
const SHEET = new THREE.PlaneGeometry(2, 4).translate(0, 2, 0);

const stands = (id: string) => ({
  id,
  model: { stem: id, expectedClips: [] },
  footprint: { width: 0.6, depth: 0.6 },
  solidity: 'aloft' as const,
  colliders: [],
  walkSurfaces: [],
  doors: [],
});
const REGISTRY = {
  ...TEST_REGISTRY,
  objectModels: [
    ...TEST_REGISTRY.objectModels,
    ...['column', 'slab', 'low', 'half', 'tile', 'sheet'].map(stands),
    { ...stands('lamp'), light: { kind: 'lamp' as const, x: 0, y: 3, z: 0 } },
  ],
};

/** A body that stands `meters` tall and half as wide as a dreamer is tall, as drawn. */
function bodyOf(meters: number): THREE.Mesh {
  const height = meters / CHARACTER_SCALE;
  return new THREE.Mesh(new THREE.CylinderGeometry(BODY_METERS / 4 / CHARACTER_SCALE, BODY_METERS / 4 / CHARACTER_SCALE, height).translate(0, height / 2, 0));
}

const GEOMETRY: Record<string, THREE.BufferGeometry> = { column: COLUMN, lamp: COLUMN, slab: SLAB, low: LOW, half: HALF, tile: TILE, sheet: SHEET };

function assets(overrides: Partial<ModelAssets> = {}): ModelAssets {
  return stubModelAssets({
    character: () => bodyOf(BODY_METERS),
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

/** Whether a spot reaches the placement, so that it draws with the spots' materials. */
function isOpened(scene: WorldScene, id: string, sector = 'Land'): boolean {
  return meshOf(scene, id, sector).material !== BARK;
}

interface Spot {
  feet: THREE.Vector3;
  rise: THREE.Vector3;
  open: number;
}

/** The open spots, as the materials of the placements they reach read them. */
function spotsIn(scene: WorldScene): Spot[] {
  const veils = scene.scene.getObjectsByProperty('renderOrder', SPOT_ORDER.veil) as THREE.Mesh[];
  const { spotFeet, spotRise, spotOpen } = veils.length === 0 ? {} : patchedShader(veils[0]!.material as THREE.Material).uniforms;
  const spots = ((spotOpen?.value ?? []) as number[]).map((open, index) => ({
    feet: (spotFeet!.value as THREE.Vector3[])[index]!.clone(),
    rise: (spotRise!.value as THREE.Vector3[])[index]!.clone(),
    open,
  }));
  return spots.filter(({ open }) => open > 0);
}

/** How far open the spot round the body standing at `at` is, 0 for none. */
function openAt(scene: WorldScene, at: { x: number; z: number }): number {
  return spotsIn(scene).find(({ feet }) => Math.hypot(feet.x - at.x, feet.z - at.z) < 1e-6)?.open ?? 0;
}

/** A scene with the player at `PLAYER_AT` among `placements`. */
function sceneAmong(...placements: SectorView['placements']): WorldScene {
  const scene = makeScene();
  scene.addSector(land(...placements));
  scene.placeEntity(clientEntity({ position: PLAYER_AT }));
  return scene;
}

describe('a placement that hides the player from the camera', () => {
  it('opens a spot within 0.1 s, whole within 0.3 s, and draws as it was once it hides them no longer', () => {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 6)));
    run(scene, 0.5);
    expect(isOpened(scene, 'column-1')).toBe(false);

    const behind = toward(PLAYER_AT, 4);
    scene.updatePosition('self', behind, 0, undefined);
    run(scene, 0.1);
    expect(openAt(scene, behind)).toBeGreaterThan(0);
    expect(openAt(scene, behind)).toBeLessThan(1);
    run(scene, 0.2);
    expect(openAt(scene, behind)).toBe(1);
    expect(meshOf(scene, 'column-1').children).toHaveLength(3);

    scene.updatePosition('self', PLAYER_AT, 0, undefined);
    run(scene, 0.3);
    expect([isOpened(scene, 'column-1'), meshOf(scene, 'column-1').children]).toEqual([false, []]);
  });

  it.each([
    { where: 'before them', modelId: 'column', at: toward(PLAYER_AT, 1.5), opens: true },
    // The column stands about 0.84 m wide as the camera sees it, and the body's points up to 0.2 m to either side.
    { where: 'before two thirds of them', modelId: 'column', at: toward(PLAYER_AT, 1.5, -0.35), opens: true },
    { where: 'before a third of them', modelId: 'column', at: toward(PLAYER_AT, 1.5, -0.5), opens: false },
    { where: 'beside them', modelId: 'column', at: toward(PLAYER_AT, 1.5, 1.2), opens: false },
    { where: 'behind them', modelId: 'column', at: toward(PLAYER_AT, -1.5), opens: false },
    // The slab hangs over the line to their head.
    { where: 'over the line to them', modelId: 'slab', at: toward(PLAYER_AT, 2), opens: false },
    { where: 'before their lowest third', modelId: 'low', at: toward(PLAYER_AT, 0.6), opens: false },
    { where: 'before their lower half', modelId: 'half', at: toward(PLAYER_AT, 0.6), opens: true },
    // Its top runs up across them to one side or the other, over the same 27% of them.
    { where: 'before the lowest third at a slant', modelId: 'low', at: toward(PLAYER_AT, 0.67), yaw: FACING_CAMERA + 35, opens: false },
    { where: 'before the lowest third at the other slant', modelId: 'low', at: toward(PLAYER_AT, 0.67), yaw: FACING_CAMERA - 35, opens: false },
  ])('opens a spot where it hides at least 40% of them: $where', ({ modelId, at, yaw, opens }) => {
    const scene = sceneAmong(placement('one', modelId, at, yaw ?? (modelId === 'column' ? 0 : FACING_CAMERA)));
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(opens ? 1 : 0);
  });

  /** The half wall hides the lowest 0.4 m of a body, and the sheet hung 1.3 m up all but its lowest 0.7 m. */
  it('counts how much of them it hides by how tall they stand, and opens from their feet to their head', () => {
    const TALL_METERS = 2.6;
    const at = toward(PLAYER_AT, 0.6);
    const spots = [placement('half', 'half', at, FACING_CAMERA), { ...placement('hung', 'sheet', at, FACING_CAMERA), elevation: 1.3 }].map((stood) => {
      const scene = makeScene(assets({ character: () => bodyOf(TALL_METERS) }));
      scene.addSector(land(stood));
      scene.placeEntity(clientEntity({ position: PLAYER_AT }));
      run(scene, 0.3);
      return spotsIn(scene).map(({ rise }) => rise.y);
    });
    expect(spots).toEqual([[], [expect.closeTo(TALL_METERS, 5)]]);
  });

  it('opens a spot where only a narrow gap down their middle shows them', () => {
    const scene = sceneAmong(placement('left', 'column', toward(PLAYER_AT, 1.5, -0.55)), placement('right', 'column', toward(PLAYER_AT, 1.5, 0.55)));
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(1);
  });

  /** The spot reaches 1.8 m from the player to either side, and a column 0.42 m from its middle as the camera sees it. */
  it('opens with its neighbors that come into the spot, and not with one past it, behind the player, or elsewhere', () => {
    const at = {
      before: toward(PLAYER_AT, 1.5),
      beside: toward(PLAYER_AT, 1.5, 2.1),
      'just behind': toward(PLAYER_AT, -0.6, 1),
      'past it': toward(PLAYER_AT, 1.5, -2.3),
      behind: toward(PLAYER_AT, -1.1),
      elsewhere: { x: 2, z: 17 },
    };
    const scene = sceneAmong(
      placement('tile', 'tile', toward(PLAYER_AT, 0.8)),
      ...Object.entries(at).map(([id, position]) => placement(id, 'column', position)),
    );
    run(scene, 0.3);
    expect(['tile', ...Object.keys(at)].filter((id) => isOpened(scene, id))).toEqual(['before', 'beside', 'just behind']);
  });

  /** The body lies 1.8 m to the camera's right, or 1 m away from it, and the last column stands by its head alone. */
  it.each([
    {
      lies: 'across the view',
      head: [2.4 * Math.cos(BEARING), 0.2, -2.4 * Math.sin(BEARING)] as const,
      before: [0, 0.9, 1.8],
      byHead: toward(PLAYER_AT, 1.5, 2.9),
    },
    {
      lies: 'away from the camera',
      head: [-1.35 * Math.sin(BEARING), 0.2, -1.35 * Math.cos(BEARING)] as const,
      before: [0],
      byHead: toward(PLAYER_AT, -1.1, 1),
    },
  ])('opens with a neighbor by the head of a body lying $lies', ({ head, before, byHead }) => {
    const scene = makeScene(assets(lyingBody(() => bodyOf(BODY_METERS), head)));
    scene.addSector(
      land(...before.map((aside) => placement(`column-${aside}`, 'column', toward(PLAYER_AT, 1.5, aside))), placement('by-head', 'column', byHead)),
    );
    scene.placeEntity(clientEntity({ position: PLAYER_AT, posture: { pose: 'lying' } }));
    run(scene, 0.3);
    expect([openAt(scene, PLAYER_AT), isOpened(scene, 'by-head')]).toEqual([1, true]);
  });

  it('keeps its one shadow and its halo', () => {
    const scene = sceneAmong(placement('lamp-1', 'lamp', toward(PLAYER_AT, 1.5)));
    const halo = scene.placementNode('Land', 'lamp-1')!.children.find((child) => (child as THREE.Sprite).isSprite) as THREE.Sprite;
    const material = halo.material;
    run(scene, 0.3);
    const mesh = meshOf(scene, 'lamp-1');
    expect([mesh, ...mesh.children].map((part) => part.castShadow)).toEqual([true, false, false, false]);
    expect([halo.material, material.opacity]).toEqual([material, 1]);
  });

  it('is not a lamp whose halo alone is in the way', () => {
    const scene = sceneAmong(placement('lamp-1', 'lamp', toward(PLAYER_AT, 2.3, 0.8)));
    const halo = scene.placementNode('Land', 'lamp-1')!.children.find((child) => (child as THREE.Sprite).isSprite) as THREE.Sprite;
    halo.scale.setScalar(6);
    run(scene, 0.3);
    expect(isOpened(scene, 'lamp-1')).toBe(false);
  });

  it('is found where it was built after the first look', () => {
    const scene = sceneAmong();
    scene.spreadSectors = true;
    run(scene, 0.3);
    scene.addSector(outdoorSector('Late', { x: 0, z: 0 }, { placements: [placement('column-1', 'column', toward(PLAYER_AT, 1.5))] }));
    run(scene, 0.4);
    expect(isOpened(scene, 'column-1', 'Late')).toBe(true);
  });

  /** A placeholder stands 0.64 m tall, in the line to the player 0.1 m off, as the column does. */
  it('goes on in the model that takes the place of a placeholder a spot was open in', async () => {
    const models = assets({ object: () => undefined });
    const scene = makeScene(models);
    scene.addSector(land(placement('near', 'column', toward(PLAYER_AT, 0.1))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(1);

    models.object = (id) => assets().object(id);
    await scene.prewarm();
    expect(meshOf(scene, 'near').geometry).toBe(COLUMN);
    scene.tick(FRAME);
    expect([isOpened(scene, 'near'), openAt(scene, PLAYER_AT)]).toEqual([true, 1]);
  });

  /** Its placeholder stands 0.64 m tall, under the line to the player 1.5 m off. */
  it('goes on in what moves in its stead, drawn by the same bones, until its own model shows again', () => {
    const scene = sceneAmong(placement('column', 'column', toward(PLAYER_AT, 1.2)));
    run(scene, 1);
    expect(isOpened(scene, 'column')).toBe(true);
    const { occluders } = scene as unknown as { occluders: FadeOccluders };
    const moving = joinParts(new THREE.Object3D().add(new THREE.Mesh(COLUMN, MOSS)));
    const mesh = moving.children.find((child) => (child as THREE.Mesh).isMesh) as THREE.SkinnedMesh;
    const { material } = mesh;
    const stood = scene.placementNode('Land', 'column')!;
    occluders.carry(stood, moving);
    run(scene, FRAME);
    expect([isOpened(scene, 'column'), mesh.material === material]).toEqual([false, false]);
    // The spot draws it shaded as it is without one.
    const { vertexShader } = patchedShader(mesh.material as THREE.Material, THREE.ShaderLib.standard);
    expect(vertexShader).toBe(patchedShader(material as THREE.Material, THREE.ShaderLib.standard).vertexShader);
    expect(mesh.children.filter((part) => (part as THREE.SkinnedMesh).skeleton === mesh.skeleton)).toHaveLength(3);
    occluders.forget(stood);
    expect([mesh.material, mesh.children.filter((part) => (part as THREE.Mesh).isMesh)]).toEqual([material, []]);
    run(scene, FRAME);
    expect(isOpened(scene, 'column')).toBe(true);
  });

  it("is found once its model has taken a placeholder's place", async () => {
    const models = assets({ object: () => undefined });
    const scene = makeScene(models);
    scene.addSector(land(placement('low', 'column', toward(PLAYER_AT, 1.5))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(0);

    models.object = (id) => assets().object(id);
    await scene.prewarm();
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(1);
  });

  /** The hall's porch stands 1.03 m up. The slab hangs in the line to a body there, and over the line to one on the ground. */
  it('is found before a body on a porch, seen from as high as the porch stands', () => {
    const at = { x: 11.9, z: 11 };
    const slab = placement('slab-1', 'slab', toward(at, 2));
    const view = land(placement('hall-1', 'hall', PLAYER_AT), slab);
    const world = new ClientWorld('outdoors', REGISTRY);
    const onPorch = makeScene();
    onPorch.enterSpace(world);
    world.addSector(view);
    const opens = [
      { scene: onPorch, sector: view },
      { scene: makeScene(), sector: land(slab) },
    ].map(({ scene, sector }) => {
      scene.addSector(sector);
      scene.placeEntity(clientEntity({ position: at }));
      run(scene, 0.3);
      return openAt(scene, at);
    });
    expect(opens).toEqual([1, 0]);
  });

  it('is found by a one-sided face turned to the camera, and not by one turned away, which it does not draw', () => {
    const at = toward(PLAYER_AT, 1.5);
    const degrees = THREE.MathUtils.radToDeg(BEARING);
    const opens = [degrees, degrees + 180].map((yaw) => {
      const scene = sceneAmong(placement('sheet-1', 'sheet', at, yaw));
      run(scene, 0.3);
      return openAt(scene, PLAYER_AT);
    });
    expect(opens).toEqual([1, 0]);
  });

  it('is looked for all along a posed body, from its feet to its head', () => {
    const lying = lyingBody(
      () => new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0)),
      [2.4 * Math.cos(BEARING), 0.2, -2.4 * Math.sin(BEARING)],
    );
    const at = { x: 5, z: 10 };
    const opens = [undefined, { pose: 'lying' as const }].map((posture) =>
      [[0], [0.9, 1.8]].map((asides) => {
        const scene = makeScene(assets(lying));
        scene.addSector(land(...asides.map((aside) => placement(`column-${aside}`, 'column', toward(at, 1.5, aside)))));
        scene.placeEntity(clientEntity({ position: at, ...(posture === undefined ? {} : { posture }) }));
        run(scene, 0.3);
        return openAt(scene, at);
      }),
    );
    expect(opens).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });

  /** The body falls 1.8 m to the camera's right, behind two columns that both stand clear of it while it is up. */
  it('opens along a fallen body, from its feet to its head', () => {
    const head = Object.assign(new THREE.Bone(), { name: 'head' });
    head.position.y = 0.9;
    const body = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0)), head);
    const [x, z] = [2.4 * Math.cos(BEARING), -2.4 * Math.sin(BEARING)];
    const fall = new THREE.AnimationClip('Death_A', 1, [new THREE.VectorKeyframeTrack('head.position', [0, 1], [0, 0.9, 0, x, 0.2, z])]);
    const scene = makeScene(assets({ character: (id) => (id === 'ghost' ? body : bodyOf(BODY_METERS)), clipsFor: () => [fall] }));
    const fallenAt = { x: 5, z: 10 };
    scene.addSector(land(...[0.9, 1.7].map((aside) => placement(`column-${aside}`, 'column', toward(fallenAt, 1.5, aside)))));
    scene.placeEntity(clientEntity({ position: { x: 16, z: 4 } }));
    scene.placeEntity(clientEntity({ id: 'peer', kind: 'peer', characterModelId: 'ghost', people: 'vigils', position: fallenAt }));
    scene.showSelection('peer', MARK);
    run(scene, 0.3);
    expect(spotsIn(scene)).toEqual([]);
    scene.updateCondition('peer', 'fallen');
    run(scene, 2);
    const [spot] = spotsIn(scene);
    // The body faces south and lies back from its feet, its middle where it stands.
    expect([spot!.feet.x, spot!.feet.z]).toEqual([fallenAt.x, expect.closeTo(fallenAt.z + FALLEN_BODY_BEHIND.vigils, 6)]);
    expect([spot!.open, spot!.rise.x, spot!.rise.z]).toEqual([1, expect.closeTo(1.8 * Math.cos(BEARING), 1), expect.closeTo(-1.8 * Math.sin(BEARING), 1)]);
  });
});

describe('a dreamer on their way up from where they fell', () => {
  it('is looked for all along the way from their drawn feet to their head', () => {
    const fall = new THREE.AnimationClip('Death_A', 1, [new THREE.VectorKeyframeTrack('head.position', [0, 1], [0, 0.9, 0, 0, 0.1, -0.9])]);
    const fallen = (): THREE.Group => {
      const head = Object.assign(new THREE.Bone(), { name: 'head' });
      head.position.y = 0.9;
      return new THREE.Group().add(bodyOf(BODY_METERS), head);
    };
    const scene = makeScene(assets({ character: fallen, clipsFor: () => [fall] }));
    scene.addSector(land());
    scene.placeEntity(clientEntity({ position: PLAYER_AT, people: 'vigils' }));
    scene.updateCondition('self', 'fallen');
    run(scene, 2);
    const looked = vi.spyOn(FadeOccluders.prototype, 'step');
    scene.updateCondition('self', 'hale');
    scene.tick(FRAME);
    const [{ points, feet, head }] = looked.mock.calls[0]![1] as [KeptBody];
    looked.mockRestore();
    expect(feet.z - PLAYER_AT.z).toBeGreaterThan(0.1);
    // Halfway up, between the third point and the fourth, the points stand halfway from the feet to the head.
    const middle = points[2]!.clone().add(points[3]!).multiplyScalar(0.5);
    expect(middle.distanceTo(feet.clone().add(head).multiplyScalar(0.5))).toBeLessThan(1e-6);
  });
});

describe('a step of the spots', () => {
  /** Whether the body is seen through what hides it, read past the occluders' privacy. */
  const shows = (occluders: FadeOccluders, id: string): boolean =>
    (occluders as unknown as { spots: { id: string; open: number }[] }).spots.some((spot) => spot.id === id && spot.open > 0);
  const body = (points: THREE.Vector3[], id = 'self'): KeptBody => ({ id, points, feet: new THREE.Vector3(), head: new THREE.Vector3(0, 1, 0) });

  /** The player steps behind the wall as the targets change, so their spot is less open than those of the targets let go. */
  it('draws the spots of the player and their target however little open, and lets those of older targets go for them', () => {
    const occluders = new FadeOccluders(1);
    const mesh = new THREE.Mesh(COLUMN, BARK);
    const wall = new THREE.Group().add(mesh);
    const standing = (id: string, x: number, hidden = true): KeptBody => ({
      ...body([new THREE.Vector3(hidden ? 0 : 20, 0.5, 0)], id),
      feet: new THREE.Vector3(x, 0, 0),
    });
    const drawn = (): number[] => {
      const veil = mesh.children[1] as THREE.Mesh | undefined;
      if (veil === undefined) return [];
      const { spotFeet, spotOpen } = patchedShader(veil.material as THREE.Material).uniforms;
      return (spotFeet!.value as THREE.Vector3[]).map(({ x }) => x).filter((_, index) => (spotOpen!.value as number[])[index]! > 0);
    };
    let most = 0;
    const targets = [
      { id: 'first', x: 0.1, frames: 15, playerHidden: false },
      { id: 'second', x: 0.2, frames: 3, playerHidden: true },
      { id: 'third', x: 0.3, frames: 9, playerHidden: true },
    ];
    for (const { id, x, frames, playerHidden } of targets)
      for (let frame = 0; frame < frames; frame += 1) {
        occluders.step(FRAME, [standing('self', 0, playerHidden), standing(id, x)], () => [wall]);
        const shown = drawn();
        most = Math.max(most, shown.length);
        if (shows(occluders, 'self')) expect(shown).toContain(0);
        if (shows(occluders, id)) expect(shown).toContain(x);
      }
    expect([shows(occluders, 'self'), shows(occluders, 'third'), most]).toEqual([true, true, 3]);
  });

  it('lets a spot finish closing while the newest target needs none', () => {
    const occluders = new FadeOccluders(1);
    const wall = new THREE.Group().add(new THREE.Mesh(COLUMN, BARK));
    const target = (id: string, frames: number, x = 0): boolean[] =>
      Array.from({ length: frames }, () => {
        occluders.step(FRAME, [body([new THREE.Vector3(0, 0.5, 0)]), body([new THREE.Vector3(x, 0.5, 0)], id)], () => [wall]);
        return shows(occluders, 'first');
      });
    target('first', 15);
    target('second', 2);
    expect(target('in the open', 9, 20).filter(Boolean).length).toBeGreaterThanOrEqual(6);
  });

  it('opens nothing for glass, which hides nothing', () => {
    const occluders = new FadeOccluders(1);
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5 });
    const shown = [glass, BARK].map((material, index) => {
      const pane = new THREE.Group().add(new THREE.Mesh(COLUMN, material));
      for (let step = 0; step < 10; step += 1) occluders.step(FRAME, [body([new THREE.Vector3(0, 0.5, 0)], `body-${index}`)], () => [pane]);
      return shows(occluders, `body-${index}`);
    });
    expect(shown).toEqual([false, true]);
  });

  it('asks for the placements once, however many rays a long frame casts, and only where one is due', () => {
    const occluders = new FadeOccluders(3);
    const placements = vi.fn(() => []);
    const bodies = [body([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()])];
    occluders.step(0.1, bodies, placements);
    expect(placements).toHaveBeenCalledTimes(1);
    // Each ray comes round every 0.075 s, so less than a sixth of that casts none.
    occluders.step(0.075 / 24, bodies, placements);
    occluders.step(0.075 / 24, bodies, placements);
    expect(placements).toHaveBeenCalledTimes(1);
  });

  /** At the slowest pace the detail governor takes as in time, a spot still starts to open within 0.1 s. */
  it('casts each ray again within 0.1 s over uneven frames of up to 22 ms', () => {
    const occluders = new FadeOccluders(3);
    const looked: number[] = [];
    let elapsed = 0;
    const last = Object.defineProperty(new THREE.Vector3(), 'x', { get: () => (looked.push(elapsed), 0) });
    const bodies = [body([new THREE.Vector3(), new THREE.Vector3(), last])];
    const roll = seededSequence(9);
    for (let frame = 0; frame < 20_000; frame += 1) {
      const dt = 0.016 + 0.006 * roll();
      elapsed += dt;
      occluders.step(dt, bodies, () => []);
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
  const opens = (scene: WorldScene): number[] => [FIRST, SECOND].map((at) => openAt(scene, at));

  it("opens a spot round a new target while the old one's closes, and closes once the target is let go or driven off", () => {
    const scene = targeting();
    run(scene, 0.3);
    expect(opens(scene)).toEqual([0, 0]);
    scene.showSelection('one', MARK);
    run(scene, 0.3);
    expect(opens(scene)).toEqual([1, 0]);
    scene.showSelection('two', MARK);
    run(scene, 0.14);
    for (const open of opens(scene)) {
      expect(open).toBeGreaterThan(0);
      expect(open).toBeLessThan(1);
    }
    run(scene, 0.16);
    expect(opens(scene)).toEqual([0, 1]);
    expect(isOpened(scene, 'first')).toBe(false);
    scene.showSelection(undefined, MARK);
    run(scene, 0.3);
    expect(isOpened(scene, 'second')).toBe(false);

    scene.showSelection('one', MARK);
    run(scene, 0.3);
    scene.fadeEntity('one');
    run(scene, 0.3);
    expect(isOpened(scene, 'first')).toBe(false);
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

describe('a spot under way', () => {
  function opening(): { scene: WorldScene; mesh: THREE.Mesh } {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 1.5)));
    run(scene, 0.16);
    const mesh = meshOf(scene, 'column-1');
    expect(mesh.material).not.toBe(BARK);
    return { scene, mesh };
  }

  it('ends as its sector leaves, whether the sector is disposed over frames or at once', () => {
    for (const spreads of [true, false]) {
      const { scene, mesh } = opening();
      scene.spreadSectors = spreads;
      scene.removeSector('Land');
      expect(mesh.material).toBe(BARK);
      run(scene, 0.3);
      expect(mesh.material).toBe(BARK);
    }
  });

  it('holds as it is while a swap keeps the space on screen, and ends at the reveal, which looks at once', () => {
    const { scene, mesh } = opening();
    const open = openAt(scene, PLAYER_AT);
    const { material } = mesh;
    scene.enterSpace(new ClientWorld('Room', REGISTRY));
    const roomAt = { x: 5, z: 5 };
    scene.addSector(interiorSector('Room', { placements: [placement('column-2', 'column', toward(roomAt, 1.5))] }));
    run(scene, 0.3);
    expect([mesh.material, openAt(scene, PLAYER_AT)]).toEqual([material, open]);

    scene.placeEntity(clientEntity({ position: roomAt }));
    expect(mesh.material).toBe(BARK);
    scene.tick(FRAME);
    expect(openAt(scene, roomAt)).toBeGreaterThan(0);
  });

  it('ends as the splash takes the screen, where nothing opens', () => {
    const { scene, mesh } = opening();
    scene.showSplash();
    expect(mesh.material).toBe(BARK);
    scene.addSector(land(placement('column-1', 'column', toward(PLAYER_AT, 1.5))));
    scene.placeEntity(clientEntity({ id: 'walker', kind: 'peer', position: PLAYER_AT }));
    scene.showSelection('walker', MARK);
    run(scene, 0.3);
    expect(isOpened(scene, 'column-1')).toBe(false);
  });
});

describe('what a placement draws with in a spot', () => {
  function opened(material: THREE.Material): Record<'around' | 'overTurf' | 'depth' | 'veil', THREE.Mesh> {
    const scene = makeScene(assets({ object: () => new THREE.Mesh(COLUMN, material) }));
    scene.addSector(land(placement('column-1', 'column', toward(PLAYER_AT, 1.5))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    const around = meshOf(scene, 'column-1');
    const [overTurf, depth, veil] = around.children as [THREE.Mesh, THREE.Mesh, THREE.Mesh];
    return { around, overTurf, depth, veil };
  }

  /** An edit whose text three no longer has would leave the wall solid before the body, with no error. */
  it("leaves the spots out of three's lit shader round them, and all but the spots in them, as thin as they are", () => {
    const { around, overTurf, depth, veil } = opened(BARK);
    const mains = [around, overTurf, depth, veil].map(({ material }) => {
      const { fragmentShader } = patchedShader(material as THREE.Material, THREE.ShaderLib.standard);
      return fragmentShader.slice(fragmentShader.indexOf('void main()'));
    });
    const leavesOut = ['left < 1.0', 'left == 1.0', 'left == 1.0', 'left == 1.0'];
    // The two that keep no color end before they are lit, as the light is most of what building a pipeline takes.
    const ends = ['diffuseColor.a = left;', 'return;', 'return;', 'diffuseColor.a = left;'];
    for (const [index, main] of mains.entries()) {
      const order = [
        'float left = leftBySpots();',
        `if ( ${leavesOut[index]} ) discard;`,
        '#include <alphatest_fragment>',
        ends[index]!,
        '#include <lights_fragment_begin>',
        '#include <opaque_fragment>',
      ].map((text) => main.indexOf(text));
      expect(order[0]).toBeGreaterThan(-1);
      expect(order).toEqual(order.toSorted((a, b) => a - b));
    }
  });

  it('goes by what the material defines, as what is drawn as ground does', () => {
    const wet = new THREE.MeshStandardMaterial();
    wet.defines = { ...wet.defines, LOOK_GROUND: '' };
    const { around, overTurf, depth, veil } = opened(wet);
    expect(around.material).not.toBe(wet);
    for (const { material } of [around, overTurf, depth, veil]) expect((material as THREE.Material).defines).toEqual(wet.defines);
  });

  it('draws its nearest face alone in the spots, after what may lie behind it', () => {
    for (const side of [THREE.FrontSide, THREE.DoubleSide]) {
      const { around, depth, veil } = opened(new THREE.MeshStandardMaterial({ side }));
      const drawn = [around, depth, veil].map(({ material }) => {
        const { transparent, colorWrite, depthWrite, depthTest, forceSinglePass, side: drawnSide } = material as THREE.Material;
        return { transparent, colorWrite, depthWrite, depthTest, forceSinglePass, side: drawnSide };
      });
      const inSpots = { transparent: true, depthWrite: true, depthTest: true, forceSinglePass: true, side };
      expect(drawn).toEqual([
        { transparent: false, colorWrite: true, depthWrite: true, depthTest: true, forceSinglePass: false, side },
        { ...inSpots, colorWrite: false },
        { ...inSpots, colorWrite: true },
      ]);
      // The combat effects on and round a body draw at orders up to 8.
      expect(depth.renderOrder).toBeGreaterThan(8);
      expect(veil.renderOrder).toBeGreaterThan(depth.renderOrder);
    }
  });

  /**
   * What shows at a pixel in a spot, where `drawn` lie at their distances from the camera. It takes each
   * fragment through its material's stencil and depth tests, in the order three draws them, with what
   * either does to the stencil.
   */
  function shownAt(drawn: { is: string; mesh: { material: THREE.Material; renderOrder: number }; away: number }[]): string[] {
    let [depth, stencil] = [Infinity, 0];
    const shown: string[] = [];
    const inOrder = drawn.toSorted(
      (a, b) => Number(a.mesh.material.transparent) - Number(b.mesh.material.transparent) || a.mesh.renderOrder - b.mesh.renderOrder,
    );
    for (const { is, mesh, away } of inOrder) {
      const { stencilWrite, stencilFunc, stencilRef, stencilFail, stencilZFail, stencilZPass, depthTest, depthFunc, depthWrite, colorWrite } = mesh.material;
      const mark = (op: THREE.StencilOp): void => {
        const after = new Map<THREE.StencilOp, number>([
          [THREE.KeepStencilOp, stencil],
          [THREE.ReplaceStencilOp, stencilRef],
          [THREE.IncrementStencilOp, stencil + 1],
        ]).get(op);
        expect(after).toBeDefined();
        if (stencilWrite) stencil = after!;
      };
      const passes = { [THREE.AlwaysStencilFunc]: true, [THREE.EqualStencilFunc]: stencilRef === stencil, [THREE.NotEqualStencilFunc]: stencilRef !== stencil };
      if (stencilWrite && passes[stencilFunc as keyof typeof passes] !== true) {
        mark(stencilFail);
        continue;
      }
      const isAhead = new Map<THREE.DepthModes, boolean>([
        [THREE.AlwaysDepth, true],
        [THREE.LessEqualDepth, away <= depth],
      ]).get(depthFunc);
      expect([isAhead === undefined, depthTest]).toEqual([false, true]);
      if (isAhead !== true) {
        mark(stencilZFail);
        continue;
      }
      mark(stencilZPass);
      if (depthWrite) depth = away;
      if (colorWrite) shown.push(is);
    }
    return shown;
  }

  /** The ground's depth goes under the blades before a spot draws, and at a wall's foot that ground lies behind the wall. */
  it('stays behind the blades before its foot, and is laid over those behind it, whichever of its faces draws first', () => {
    const { overTurf, depth, veil } = opened(BARK);
    const contacts = { map: { value: new THREE.Texture() }, rect: { value: new THREE.Vector4() } };
    const blades = { material: turfMaterial(contacts as unknown as Parameters<typeof turfMaterial>[0], { value: 0 }), renderOrder: GROUND_DRAW_ORDER.turf };
    const ground = groundDepthMesh({ x: 0, z: 0, width: 1, depth: 1 }) as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const wall = (away: number) =>
      [overTurf, depth, veil].map((mesh) => ({ is: `wall at ${away}`, mesh: mesh as THREE.Mesh<THREE.BufferGeometry, THREE.Material>, away }));
    const at = (bladeAway: number, faces: number[]): string[] =>
      shownAt([{ is: 'blade', mesh: blades, away: bladeAway }, { is: 'ground', mesh: ground, away: 9 }, ...faces.flatMap(wall)]);
    for (const faces of [
      [4, 6],
      [6, 4],
    ]) {
      expect(at(3, faces)).toEqual(['blade']);
      expect(at(7, faces)).toEqual(['blade', 'wall at 4']);
      // Between its faces, as under a tree's crown and before its trunk.
      expect(at(5, faces)).toEqual(['blade', 'wall at 4']);
    }
    // Where no blade shows.
    expect(shownAt([...wall(4), ...wall(6)])).toEqual(['wall at 4']);
  });

  it("is never laid over a lamp's halo, a quest mark, or a drop's beam before it, which lie under every name with a spot open and without", () => {
    const scene = sceneAmong(placement('lamp-1', 'lamp', toward(PLAYER_AT, 1.5)));
    scene.placeEntity(clientEntity({ id: 'giver', kind: 'npc', position: toward(PLAYER_AT, 3) }));
    scene.showPointed('giver');
    scene.showQuestMarkers(new Map([['giver', 'offer']]));
    scene.showLoot({ lootId: 'drop', ...toward(PLAYER_AT, 3), contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'rare' } });
    const halo = scene.placementNode('Land', 'lamp-1')!.children.find((child) => (child as THREE.Sprite).isSprite);
    const [mark] = scene.scene.getObjectsByProperty('name', QUEST_MARKER_NAME);
    const [beam] = scene.scene.getObjectsByProperty('name', LOOT_BEAM_NAME);
    const hanging = (): number[] => [halo, mark, beam].map((drawn) => drawn!.renderOrder);
    const name = (): number => entityStateOf(scene, 'giver').namePlaque!.plate.renderOrder;
    run(scene, 0.3);
    expect(Math.min(...hanging())).toBeGreaterThan(SPOT_ORDER.veil);
    expect(Math.max(...hanging())).toBeLessThan(name());

    scene.updatePosition('self', { x: 2, z: 2 }, 0, undefined);
    run(scene, 0.4);
    expect(Math.max(...hanging())).toBeLessThan(name());
    // A telegraph, the first of the combat's own to draw, draws at 3.
    expect(Math.max(...hanging())).toBeLessThan(3);
  });

  /** A swing's arc draws at 5, and a drop's name and the combat's numbers at 9. */
  it('is laid over no name, each in its order over the spots and under the numbers, and leaves names under a swing once it has closed', () => {
    const scene = sceneAmong(placement('column-1', 'column', toward(PLAYER_AT, 1.5)));
    scene.placeEntity(clientEntity({ id: 'peer', kind: 'peer', position: toward(PLAYER_AT, 3) }));
    scene.showPointed('peer');
    scene.placeEntity(clientEntity({ id: 'hurt', kind: 'peer', condition: 'grazed', position: toward(PLAYER_AT, 3.5) }));
    scene.placeEntity(clientEntity({ id: 'target', kind: 'monster', position: toward(PLAYER_AT, 4) }));
    scene.showSelection('target', MARK);
    const orders = (): number[] =>
      ['peer', 'hurt', 'target'].map((id) => {
        const { namePlaque, healthBar } = entityStateOf(scene, id);
        return (namePlaque ?? healthBar)!.plate.renderOrder;
      });
    run(scene, 0.3);
    const over = orders();
    expect(over).toEqual(over.toSorted((one, other) => one - other));
    expect(new Set(over).size).toBe(3);
    expect(over[0]).toBeGreaterThan(SPOT_ORDER.veil);
    expect(over[2]).toBeLessThan(LOOT_LABEL_ORDER);

    scene.updatePosition('self', { x: 2, z: 2 }, 0, undefined);
    run(scene, 0.4);
    for (const order of orders().slice(0, 2)) expect(order).toBeLessThan(5);
  });

  /** Models as the pack has them: textured, painted by vertex and seen from both sides, and a lantern's glass. */
  const [textured, painted, glass] = [
    new THREE.MeshStandardMaterial({ map: new THREE.Texture() }),
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
  ];
  const PAINTED = COLUMN.clone().setAttribute(
    'color',
    new THREE.Float32BufferAttribute(new Float32Array(3 * COLUMN.getAttribute('position').count).fill(1), 3),
  );
  const DRAWS: Record<string, THREE.Material> = { column: textured, slab: painted, lamp: glass };

  it('were all compiled by the prewarm, and are still held once the spot has closed, and the glass keeps its own', async () => {
    const scene = makeScene(
      assets({ object: (id) => (DRAWS[id] === undefined ? undefined : new THREE.Mesh(DRAWS[id] === painted ? PAINTED : COLUMN, DRAWS[id])) }),
    );
    const { renderer, uncompiled, unheld } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(land(...Object.keys(DRAWS).map((modelId) => placement(modelId, modelId, toward(PLAYER_AT, 1.5)))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    const nodes = Object.keys(DRAWS).map((id) => scene.placementNode('Land', id)!);
    const drawsAsItWas = (): boolean[] => nodes.map((node, index) => (node.children[0] as THREE.Mesh).material === Object.values(DRAWS)[index]);
    expect(drawsAsItWas()).toEqual([false, false, true]);
    expect(uncompiled(...nodes)).toEqual([]);

    // Read while the spot is open, since what it gives back draws another program.
    const variants = new Set(nodes.flatMap((node) => [...programVariants(node)]));
    scene.updatePosition('self', { x: 2, z: 2 }, 0, undefined);
    run(scene, 0.3);
    expect(drawsAsItWas()).toEqual([true, true, true]);
    expect(unheld(variants)).toEqual([]);
  });

  it('hold that of the box standing for a model that is missing', async () => {
    const scene = makeScene(assets({ object: () => undefined }));
    const { renderer, uncompiled } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(land(placement('missing', 'column', toward(PLAYER_AT, 0.3))));
    scene.placeEntity(clientEntity({ position: PLAYER_AT }));
    run(scene, 0.3);
    expect(openAt(scene, PLAYER_AT)).toBe(1);
    expect(uncompiled(scene.placementNode('Land', 'missing')!)).toEqual([]);
  });
});
