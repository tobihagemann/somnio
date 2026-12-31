import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import { THING_GLINT_NAME } from '@/scene/thingGlints';
import {
  SECTOR_BUDGET_MS,
  SECTOR_DISPOSAL_WAIT_FRAMES,
  SECTOR_STEP_MS,
  WorldScene,
  configureWorldRenderer,
  sizeWorldRenderer,
  watchViewport,
} from '@/scene/worldScene';
import type { ViewSweep } from '@/scene/worldScene';
import { CombatEffects } from '@/scene/combatEffects';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { HttpModelAssets, prototypeMeshesOf } from '@/scene/modelAssets';
import type { ModelAssets, PrototypeMesh } from '@/scene/modelAssets';
import { ORTHO_RIG, PLAYER_ZOOM, cameraPosition, frustumBounds, offsetDirection, scaleForZoomFactor } from '@/scene/cameraRig';
import { BOSS_FIGHT_LIGHT, SUN_SHADOW, doorLightState, sunState } from '@/scene/dayNightSun';
import { OUTDOOR_FLAME, PROP_LIGHT_COLOR, PROP_LIGHT_DECAY, PROP_LIGHT_DISTANCE, PROP_LIGHT_PRESETS, SKYLIGHT } from '@/scene/propLights';
import { MOVING_SHADOW_LAYER, STATIC_SHADOW_LAYERS } from '@/scene/sunSnapshots';
import { CLIP_TRANSITION_DURATION, MAX_TICK_DELTA } from '@/scene/animation';
import { MAX_SHAKE_METERS, STRIKE_AT } from '@/scene/combatEffects';
import { ELITE_AURA_NAME, ELITE_TRAIT_COLORS } from '@/scene/eliteAuras';
import { QUEST_MARKER_NAME, QUEST_MARKER_POOL_SIZE, QuestMarkers } from '@/scene/questMarkers';
import { PORTRAIT_LAYERS } from '@/scene/portraits';
import {
  LOOT_BEAM_NAME,
  LOOT_FADE_SECONDS,
  LOOT_GLOW_NAME,
  LOOT_LABEL_NAME,
  LOOT_MARKERS_NAME,
  LOOT_MARKER_POOL_SIZE,
  LootMarkers,
  RARITY_COLORS,
} from '@/scene/lootMarkers';
import { REFUSAL_PLATE, REFUSAL_PLATE_NAMES } from '@/scene/refusalPlates';
import { CHARACTER_SCALE, PLACEHOLDER_HEIGHT } from '@/scene/placement';
import { FIREWORK_BURSTS_AT, FIREWORKS_NAME } from '@/scene/fireworks';
import { GrassSpring } from '@/scene/grassSpring';
import { rasterizeGround } from '@/scene/groundField';
import type { GroundFieldInputs } from '@/scene/groundField';
import { groundProgramKey } from '@/scene/groundMaterials';
import type { FloorMaterialId, GroundMaterialId } from '@/scene/groundMaterials';
import type { GroundRasterizer } from '@/scene/groundRasterizer';
import { PEBBLE_MODEL_ID, scatterSector } from '@/scene/scatter';
import type { ScatterInputs } from '@/scene/scatter';
import type { Scatterer } from '@/scene/scatterer';
import {
  OVERLAY_METERS_PER_PIXEL,
  OVERLAY_MIN_SCREEN_PIXELS,
  overlayMagnification,
  paintSpeechBubble,
  renderTextPlate,
  speechBubbleFrameSize,
} from '@/scene/overlayArt';
import { paintBubbles } from '@/scene/bubbleLayer';
import type { PlacedBubble } from '@/scene/bubbleLayer';
import { tailTip } from '@/scene/bubbleLayout';
import type { ScreenPoint } from '@/scene/bubbleLayout';
import {
  BOSS_MOVES,
  OUTDOOR_SPACE_ID,
  PEOPLES,
  SOMNIO_CONSTANTS,
  bundledModelRegistry,
  distance,
  groundHeightAt,
  hourOfDay,
  outdoorDoorIds,
  parseModelRegistry,
  sectorView,
  WORLD_TIME_RATE,
} from '@somnio/core';
import type { Point } from '@somnio/core';
import { RARITIES } from '@somnio/protocol';
import type { LootMessage, Rarity, SectorView, SpeechKind } from '@somnio/protocol';
import { ClientWorld } from '@/client';
import type { ClientDoor, ClientEntity, SpeechBubbleRequest, TargetMark } from '@/client';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { heldJobs } from './helpers/heldJobs';
import { patchedShader } from './helpers/patchedShader';
import { recordingRenderer } from './helpers/recordingRenderer';
import { NIGHT_GROUND_LIGHT, luminance } from './helpers/groundLight';
import { FIXED_LIGHTS, castDirection, drawnDirection } from './helpers/fixedLights';
import type { RecordingRenderer } from './helpers/recordingRenderer';
import { programVariants, recordingCompiler } from './helpers/programVariants';
import { clientEntity, outfit } from './helpers/worldFixture';
import { skinnedGLB } from './helpers/glb';
import { stubModelAssets } from './helpers/modelAssets';
import { setLocale } from '@/i18n';
import { HEALTH_COLORS, LEVEL_COLORS, renderName } from '@/scene/nameplates';
import { canvasOf, entityStateOf } from './helpers/entityState';
import { lyingBody } from './helpers/lyingBody';
import { recordCanvases } from './helpers/recordedCanvases';
import { silentSink } from './helpers/silentSink';

/**
 * Graph-level coverage. Pixels are not unit-testable without a GPU, but the placement, framing,
 * and self-heal decisions all live in the scene graph and are.
 */

/** Assets that resolve every body and object, where `stubModelAssets` resolves nothing and draws placeholders. */
function resolvingAssets(): ModelAssets {
  return stubModelAssets({ character: () => new THREE.Object3D(), object: () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)) });
}

function makeScene(
  assets: ModelAssets = stubModelAssets(),
  now?: () => number,
  rasterizer?: GroundRasterizer,
  scatterer?: Scatterer,
  wallNow?: () => number,
): WorldScene {
  return new WorldScene(assets, TEST_REGISTRY, 1, false, now, rasterizer, scatterer, wallNow);
}

function sector(overrides: Partial<SectorView> = {}): SectorView {
  return outdoorSector('EdariaSquare', { x: 0, z: 0 }, overrides);
}

function placement(id: string, modelId: string, overrides: Partial<SectorView['placements'][number]> = {}): SectorView['placements'][number] {
  return { id, modelId, x: 4, z: 6, yaw: 0, elevation: 0, ...overrides };
}

function player(overrides: Partial<ClientEntity> = {}): ClientEntity {
  return clientEntity({ name: 'Saibot', ...overrides });
}

function world(spaceId = 'outdoors'): ClientWorld {
  return new ClientWorld(spaceId, TEST_REGISTRY);
}

/** A clear said line from a speaker the scene draws no body of, coming from `source`. */
function voiced(entityId: string, lines: string[], source: Point, overrides: Partial<SpeechBubbleRequest> = {}): SpeechBubbleRequest {
  return { entityId, source, lines, lifetimeMs: 3000, kind: 'say', clarity: 1, ...overrides };
}

/** A clear said line from the entity `entityId`. */
function said(entityId: string, lines: string[], lifetimeMs: number, overrides: Partial<SpeechBubbleRequest> = {}): SpeechBubbleRequest {
  return voiced(entityId, lines, { x: 10, z: 10 }, { lifetimeMs, ...overrides });
}

/** Where a world point is drawn, in meters on the screen from its middle, as `placedBubbles` reports bubbles. */
function screenOf(scene: WorldScene, point: THREE.Vector3): ScreenPoint {
  scene.camera.updateMatrixWorld();
  const drawn = point.clone().project(scene.camera);
  const { halfSize } = scene.placedBubbles();
  return { x: drawn.x * halfSize.x, y: drawn.y * halfSize.y };
}

/** The bubble whose first line is `line`. */
function bubbleSaying(scene: WorldScene, line: string): PlacedBubble | undefined {
  return scene.placedBubbles().bubbles.find((bubble) => bubble.lines[0] === line);
}

/** How much of a figure's standing height its head is taken to fill. */
const HEAD_SHARE = 0.4;

/** The top of the rim of a standing head, `headHeight` over `feet`, as drawn. A bubble straight over the head ends its tail there. */
function standingHeadTop(scene: WorldScene, feet: THREE.Vector3, headHeight: number): ScreenPoint {
  const radius = (HEAD_SHARE * headHeight) / 2;
  const center = screenOf(scene, feet.clone().setY(feet.y + headHeight - radius));
  return { x: center.x, y: center.y + radius };
}

/** A sector whose dais, a step (0.2 m) up, covers x and z 4..6. */
const daisSector = sector({ placements: [placement('dais-1', 'dais', { x: 5, z: 5 })] });

/** A scene that entered a world holding `daisSector` and draws it, hidden until a player is placed. */
function sceneWithGround(): WorldScene {
  const scene = makeScene();
  const entered = world();
  scene.enterSpace(entered);
  entered.addSector(daisSector);
  scene.addSector(daisSector);
  return scene;
}

/** Every sector's ground mesh in the scene. */
function groundMeshes(scene: WorldScene): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  scene.scene.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && object.name === 'somnio-ground') found.push(object as THREE.Mesh);
  });
  return found;
}

/** The ground mesh drawn over the sector whose rect is centered on (x, z) in its space. */
function groundAt(scene: WorldScene, x: number, z: number): THREE.Mesh | undefined {
  return groundMeshes(scene).find((mesh) => Math.abs(mesh.position.x - x) < 1e-9 && Math.abs(mesh.position.z - z) < 1e-9);
}

/** The textures a ground mesh's material owns: its two weight textures, then its borders. */
function weightTextures(mesh: THREE.Mesh): THREE.DataTexture[] {
  return (mesh.material as THREE.Material).userData['somnioOwnedTextures'] as THREE.DataTexture[];
}

/** The materials a ground mesh's channels carry, by the program it draws with. */
function channelMaterials(mesh: THREE.Mesh): FloorMaterialId[] {
  const key = (mesh.material as THREE.Material).customProgramCacheKey();
  const materials = key.slice(key.indexOf(':') + 1).split(',') as FloorMaterialId[];
  expect(groundProgramKey(materials, false)).toBe(key);
  return materials;
}

function planeSize(mesh: THREE.Mesh): { width: number; height: number } {
  const { width, height } = (mesh.geometry as THREE.PlaneGeometry).parameters;
  return { width, height };
}

/** The target's mark with slot 1 off and the gaze free. */
const PLAIN_MARK: TargetMark = { locked: false, acting: false };

/** Every ground ring in the scene: round the target and each queued body or drop, round a fallen body being raised, a mend's pulse, and a press's ring. */
function rings(scene: WorldScene): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  scene.scene.traverse((object) => {
    if ((object as THREE.Mesh).geometry?.type === 'RingGeometry') found.push(object as THREE.Mesh);
  });
  return found;
}

/**
 * A skinned model with its own skeleton, matching what `SkeletonUtils.clone` hands back: a box
 * one unit tall standing on its node, or the `geometry` given, every vertex bound to the one bone.
 * A `head` bone under it stands 0.9 units up, as the pack's models carry one.
 */
function skinnedModel(geometry: THREE.BufferGeometry = new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0)): {
  root: THREE.Object3D;
  skeleton: THREE.Skeleton;
  bone: THREE.Bone;
  head: THREE.Bone;
} {
  const bone = new THREE.Bone();
  const head = new THREE.Bone();
  head.name = 'head';
  head.position.y = 0.9;
  bone.add(head);
  const skeleton = new THREE.Skeleton([bone]);
  const vertices = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array<number>(vertices * 4).fill(0), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      Array.from({ length: vertices * 4 }, (_, index) => (index % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(skeleton);
  const root = new THREE.Object3D();
  root.add(mesh);
  return { root, skeleton, bone, head };
}

function boxes(scene: WorldScene): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  scene.scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry instanceof THREE.BoxGeometry) found.push(mesh);
  });
  return found;
}

/**
 * Space roots, identified by holding a sector's ground. The scene also holds the
 * lights, so a bare `children.length` cannot tell a parked root from the furniture.
 */
function spaceRootCount(scene: WorldScene): number {
  return scene.scene.children.filter((root) => root.children.some((child) => child.name === 'somnio-ground')).length;
}

function sun(scene: WorldScene): THREE.DirectionalLight {
  return scene.scene.getObjectByProperty('isDirectionalLight', true) as THREE.DirectionalLight;
}

/** The sun's two lights, the earlier snapshot's first. */
function sunLights(scene: WorldScene): THREE.DirectionalLight[] {
  return scene.scene.children.filter((child): child is THREE.DirectionalLight => (child as THREE.DirectionalLight).isDirectionalLight);
}

/** How bright the sun is in all: its two lights share it as one fades into the other. */
function sunIntensity(scene: WorldScene): number {
  return sunLights(scene).reduce((sum, light) => sum + light.intensity, 0);
}

/** Draws the sun's snapshots until nothing more can be due, and says how many renders that took. */
function settleSun(scene: WorldScene, renderer: RecordingRenderer): number {
  const before = renderer.renders.length;
  for (let frame = 0; frame < 4 * STATIC_SHADOW_LAYERS.length; frame += 1) scene.drawSunSnapshots(renderer);
  return renderer.renders.length - before;
}

/** Draws every contact map that is due, a frame each. */
function settleContacts(scene: WorldScene): void {
  const renderer = recordingRenderer();
  for (let frame = 0; frame < 8; frame += 1) scene.drawContacts(renderer);
}

/** The shadow layers a mesh is on, layer 0 included: `STATIC_SHADOW_LAYERS` hold the static casters, `MOVING_SHADOW_LAYER` the moving ones. */
function shadowLayers(mesh: THREE.Object3D): number[] {
  return [0, ...STATIC_SHADOW_LAYERS, MOVING_SHADOW_LAYER].filter((layer) => mesh.layers.isEnabled(layer)).sort((a, b) => a - b);
}

function hemisphere(scene: WorldScene): THREE.HemisphereLight {
  return scene.scene.getObjectByProperty('isHemisphereLight', true) as THREE.HemisphereLight;
}

function linearColor(color: { r: number; g: number; b: number }): THREE.Color {
  return new THREE.Color(color.r, color.g, color.b);
}

/** Direction the light actually shines from, which is what shading reads. */
function sunDirection(scene: WorldScene): THREE.Vector3 {
  return sun(scene).position.clone().sub(sun(scene).target.position).normalize();
}

/** The focus the camera is framed on: the camera sits at its rig offset from it. */
function cameraFocus(scene: WorldScene): THREE.Vector3 {
  const offset = cameraPosition({ x: 0, y: 0, z: 0 });
  return scene.camera.position.clone().sub(new THREE.Vector3(offset.x, offset.y, offset.z));
}

describe('camera framing', () => {
  it('starts at the default scale as a half-height', () => {
    const scene = makeScene();
    expect(scene.camera.top).toBe(ORTHO_RIG.defaultScale);
    expect(scene.camera.bottom).toBe(-ORTHO_RIG.defaultScale);
  });

  /**
   * The MMO-fairness contract: resizing must not reveal more world vertically, only wider. A
   * handler that tied the frustum to pixel height would hand large-window players extra view.
   */
  it('holds the vertical extent constant across resizes and only widens', () => {
    const scene = makeScene();
    const verticalBefore = scene.camera.top - scene.camera.bottom;
    const widthBefore = scene.camera.right - scene.camera.left;

    scene.setViewportSize(2500, 1000);

    expect(scene.camera.top - scene.camera.bottom).toBe(verticalBefore);
    expect(scene.camera.right - scene.camera.left).toBeGreaterThan(widthBefore);
  });

  it('magnifies on zoom rather than revealing more world', () => {
    const scene = makeScene();
    scene.applyZoomFactor(1.4);
    expect(scene.camera.top).toBe(5);
  });

  /**
   * A consumer with no player positions the camera itself, and the client's camera follows the
   * player across sector borders: a sector coming into the draw set must not pull the view to it.
   */
  it('leaves the camera alone when a sector is added', () => {
    const scene = makeScene();
    const before = scene.camera.position.clone();

    scene.addSector(outdoorSector('NorthMeadow', { x: 5.12, z: -30.72 }));

    expect(scene.camera.position).toEqual(before);
  });

  it('centers on the local player when it is placed, and follows it', () => {
    const scene = makeScene();
    scene.addSector(sector());

    scene.placeEntity(player({ position: { x: 12, z: 7 } }));
    expect(cameraFocus(scene).x).toBeCloseTo(12, 9);
    expect(cameraFocus(scene).z).toBeCloseTo(7, 9);

    scene.updatePosition('self', { x: 13, z: 5 }, 0, undefined);
    expect(cameraFocus(scene).x).toBeCloseTo(13, 9);
    expect(cameraFocus(scene).z).toBeCloseTo(5, 9);
  });

  /** The first frame of the game is at the player's zoom, while the splash held on screen until then keeps its shot. */
  it('frames a splash shot at its own scale whatever the zoom, until the player lands', () => {
    const scene = makeScene();
    scene.frameShot({ x: 12, z: 7 }, 6);
    expect(scene.camera.top).toBe(6);
    expect(cameraFocus(scene).x).toBeCloseTo(12, 9);
    expect(cameraFocus(scene).z).toBeCloseTo(7, 9);
    scene.applyZoomFactor(1.4);
    expect(scene.camera.top).toBe(6);

    scene.enterSpace(world());
    scene.addSector(sector());
    expect(scene._cameraScale()).toBe(6);
    scene.placeEntity(player());

    expect(scene._cameraScale()).toBe(scaleForZoomFactor(1.4));
  });

  it('does not follow anyone else', () => {
    const scene = makeScene();
    scene.addSector(sector());
    scene.placeEntity(player({ position: { x: 12, z: 7 } }));

    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 2, z: 2 } }));
    scene.updatePosition('peer', { x: 3, z: 3 }, 0, undefined);

    expect(cameraFocus(scene).x).toBeCloseTo(12, 9);
  });
});

describe('sectors', () => {
  it('builds one ground over the sector and one node per placement', () => {
    const scene = makeScene();

    scene.addSector(sector({ placements: [placement('box-1', 'box'), placement('rug-1', 'rug', { x: 8, yaw: 90 })] }));

    expect(groundMeshes(scene)).toHaveLength(1);
    expect(planeSize(groundMeshes(scene)[0]!)).toEqual({ width: 20, height: 20 });
    expect(groundMeshes(scene)[0]!.getWorldPosition(new THREE.Vector3())).toEqual(new THREE.Vector3(10, 0, 10));
    expect(scene._placeholderObjectCount()).toBe(2);
  });

  it('draws a sector with no placements without handing three nothing to add', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    const scene = makeScene();

    scene.addSector(sector({ placements: [] }));

    expect(groundMeshes(scene)).toHaveLength(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('stands a sector at its origin and a placement at its own position, yaw, and elevation within it', () => {
    const scene = makeScene();

    scene.addSector(
      outdoorSector('NorthMeadow', { x: 5.12, z: -30.72 }, { placements: [placement('rug-1', 'rug', { x: 4, z: 6, yaw: 270, elevation: 0.4 })] }),
    );

    const node = scene.placementNode('NorthMeadow', 'rug-1')!;
    expect(node.position).toEqual(new THREE.Vector3(4, 0.4, 6));
    // Degrees counter-clockwise seen from above is the sense of a rotation about +Y.
    expect(node.rotation.y).toBeCloseTo((270 * Math.PI) / 180, 12);
    const inSpace = node.getWorldPosition(new THREE.Vector3());
    expect(inSpace.x).toBeCloseTo(9.12, 9);
    expect(inSpace.y).toBeCloseTo(0.4, 9);
    expect(inSpace.z).toBeCloseTo(-24.72, 9);
  });

  /** Bodies walk on those surfaces at their registry heights, so a lifted mesh would float above its own collision. */
  it('draws a model with walk surfaces on the ground whatever elevation its record carries', () => {
    const scene = makeScene();

    scene.addSector(sector({ placements: [placement('dais-1', 'dais', { elevation: 0.4 })] }));

    expect(scene.placementNode('EdariaSquare', 'dais-1')!.position.y).toBe(0);
  });

  it('takes the smoke off a pot burning as its sector leaves', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('pot', 'smudge-pot-lit')] }));
    const pot = scene.placementNode('EdariaSquare', 'pot')!;
    const puffs = (): number => {
      let count = 0;
      pot.traverse((object) => (count += (object as THREE.Sprite).isSprite === true ? 1 : 0));
      return count;
    };
    expect(puffs()).toBeGreaterThan(0);
    scene.removeSector('EdariaSquare');
    expect(puffs()).toBe(0);
  });

  it('draws a thing done for the player as its done model, glints on one open to them, and takes a press on that alone', () => {
    const scene = makeScene();
    const pot = { id: 'pot', placement: 'pot', group: 'smudge-pots', verb: 'light', doneModelId: 'rug' } as const;
    const id = 'thing:EdariaSquare/pot';
    scene.addSector(sector({ placements: [placement('pot', 'box')], things: [pot] }));
    const glints = (): number => scene.scene.getObjectsByProperty('name', THING_GLINT_NAME).length;
    const whole = scene.placementNode('EdariaSquare', 'pot')!;
    expect(glints()).toBe(0);

    scene.showThings(new Map([[id, 'open']]));
    expect([glints(), scene.placementNode('EdariaSquare', 'pot')]).toEqual([1, whole]);

    scene.showThings(new Map([[id, 'done']]));
    const done = scene.placementNode('EdariaSquare', 'pot')!;
    expect(done).not.toBe(whole);
    expect([glints(), whole.parent]).toEqual([0, null]);

    scene.showThings(new Map([[id, 'scenery']]));
    expect(scene.placementNode('EdariaSquare', 'pot')).not.toBe(done);

    scene.showThings(new Map([[id, 'done']]));
    scene.addSector(sector({ placements: [placement('pot', 'box')], things: [pot] }));
    expect(glints(), 'sent again, as at a crossing').toBe(0);
  });

  it('sounds a firework where it is lit, bursting as it is drawn to, under reduced motion too, and lights none in a stalled tab', () => {
    for (const reducedMotion of [false, true]) {
      let now = 0;
      const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 16 / 9, reducedMotion, () => now);
      const lit: unknown[][] = [];
      scene.setSoundSink(silentSink({ fireworkLit: (...firework) => lit.push(firework) }));
      const fireworks = scene.scene.getObjectByName(FIREWORKS_NAME)!;
      scene.tick(0.01);
      scene.showFirework({ x: 6, z: 7, seed: 3 });
      expect(lit).toEqual([[{ x: 6, z: 7 }, FIREWORK_BURSTS_AT]]);
      expect(fireworks.children).toHaveLength(1);
      scene.enterSpace(world());
      expect(fireworks.children).toEqual([]);
      now += 2000;
      scene.showFirework({ x: 6, z: 7, seed: 3 });
      expect([lit.length, fireworks.children.length]).toEqual([1, 0]);
    }
  });

  it('shows any placement a fight changes at once where no movement leads from one to the other', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box'), placement('box-2', 'box')] }));
    const drawn = (): THREE.Object3D[] => scene.placementNode('EdariaSquare', 'box-2')!.parent!.children;
    const stood = scene.placementNode('EdariaSquare', 'box-1')!;
    scene.changePlacements('EdariaSquare', [placement('box-1', 'rug')]);
    const stands = scene.placementNode('EdariaSquare', 'box-1')!;
    expect([drawn().length, stood.parent, stands.visible]).toEqual([2, null, true]);
  });

  it('sounds the rocks a fight brings down once, from between them as they begin to topple, and a crack or a rock stood up again not at all', () => {
    const { whole, cracked, down } = BOSS_MOVES.sunmane.charge.rocks;
    for (const reducedMotion of [false, true]) {
      const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 16 / 9, reducedMotion);
      const changed: unknown[][] = [];
      scene.setSoundSink(silentSink({ chamberChanged: (...change) => changed.push(change) }));
      const rocks = (modelId: string) => [placement('one', modelId, { x: 4, z: 6 }), placement('two', modelId, { x: 10, z: 8 })];
      scene.addSector(sector({ placements: rocks(whole) }));
      scene.changePlacements('EdariaSquare', rocks(cracked));
      expect(changed).toEqual([]);
      scene.changePlacements('EdariaSquare', rocks(down));
      expect(changed).toEqual([['sunmane', 'rockfall', { x: 7, z: 7 }]]);
      scene.changePlacements('EdariaSquare', rocks(whole));
      expect(changed).toHaveLength(1);
    }
  });

  it("sounds the tide as it begins to take more of a beach than a wave does, and not as a beach comes into view, for a wave's meter, or going out", () => {
    const scene = makeScene();
    const changed: unknown[][] = [];
    scene.setSoundSink(silentSink({ chamberChanged: (...change) => changed.push(change) }));
    const turn = (meters: number, to: number): void => scene.showTide({ sector: 'Heart', x: 50, z: 30, meters, to });
    turn(16, 13);
    turn(13, 12);
    turn(12, 16);
    expect(changed).toEqual([]);
    turn(16, 13);
    // The middle of the line it leaves from: 2 m north of the spot, then 16 m of sand.
    expect(changed).toEqual([['aestas', 'tide', { x: 50, z: 44 }]]);
    turn(13, 13);
    expect(changed).toHaveLength(1);
  });

  it('finds a placement node by sector and id, and nothing for either unknown', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    scene.addSector(outdoorSector('NorthMeadow', { x: 0, z: -20 }, { placements: [placement('box-1', 'box', { x: 1 })] }));

    // The same id in two sectors is two placements.
    expect(scene.placementNode('EdariaSquare', 'box-1')!.position.x).toBe(4);
    expect(scene.placementNode('NorthMeadow', 'box-1')!.position.x).toBe(1);
    expect(scene.placementNode('EdariaSquare', 'box-2')).toBeUndefined();
    expect(scene.placementNode('NorthWood', 'box-1')).toBeUndefined();
  });

  it('removes one sector and leaves the others drawn', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    scene.addSector(outdoorSector('NorthMeadow', { x: 0, z: -20 }, { placements: [placement('box-1', 'box')] }));
    const removed = groundAt(scene, 10, 10)!;
    const geometryDispose = vi.spyOn(removed.geometry, 'dispose');
    const textureDisposes = weightTextures(removed).map((texture) => vi.spyOn(texture, 'dispose'));

    scene.removeSector('EdariaSquare');

    expect(groundMeshes(scene)).toHaveLength(1);
    for (const spy of textureDisposes) expect(spy).toHaveBeenCalled();
    expect(scene.placementNode('EdariaSquare', 'box-1')).toBeUndefined();
    expect(scene.placementNode('NorthMeadow', 'box-1')).toBeDefined();
    expect(geometryDispose).toHaveBeenCalled();
  });

  it('replaces a sector added again under the same name', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));

    scene.addSector(sector({ placements: [placement('box-1', 'box', { x: 9 })] }));

    expect(groundMeshes(scene)).toHaveLength(1);
    expect(scene._placeholderObjectCount()).toBe(1);
    expect(scene.placementNode('EdariaSquare', 'box-1')!.position.x).toBe(9);
  });
});

describe('sectors entering and leaving in play', () => {
  /** How many steps of the sectors' work a tick takes, each placement built charging its worst case to the clock. */
  const STEPS_PER_TICK = Math.max(1, Math.floor(SECTOR_BUDGET_MS / SECTOR_STEP_MS.build));
  const PITCH = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
  /** How far across the ground the view reaches from a focus on the floor, at the default zoom in a square window, the shake included. */
  const FLAT_REACH = (() => {
    const bounds = frustumBounds(ORTHO_RIG.defaultScale, 1);
    return Math.hypot(bounds.right, bounds.top / Math.sin(PITCH)) + (MAX_SHAKE_METERS * Math.SQRT2) / Math.sin(PITCH);
  })();

  /**
   * The game's scene with the local player standing at (10, 10). With `standing`, its sector is
   * entered first and the player stands where it says. The clock moves on only by each placement built
   * (`buildMs`, by default `SECTOR_STEP_MS.build`) and each charged disposal. A box is `boxHeight` meters tall and a meter
   * across, measured as soon as asked; a rug never loads. No field is ever answered, so a ground mesh
   * is only disposed as its sector is.
   */
  function spreadingScene(boxHeight = 3, standing?: { view: SectorView; at: Point }): { scene: WorldScene; clock: { ms: number; buildMs: number } } {
    const clock = { ms: 0, buildMs: SECTOR_STEP_MS.build };
    const box = (): THREE.BufferGeometry => new THREE.BoxGeometry(1, boxHeight, 1).translate(0, boxHeight / 2, 0);
    const assets: ModelAssets = {
      ...stubModelAssets(),
      object: (id) => {
        clock.ms += clock.buildMs;
        return id === 'box' ? new THREE.Mesh(box()) : undefined;
      },
      prototypeMeshes: (id) => (id === 'box' ? [{ geometry: box(), material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4() }] : undefined),
    };
    const scene = makeScene(
      assets,
      () => clock.ms,
      { rasterize: () => {} },
      undefined,
      () => 0,
    );
    scene.spreadSectors = true;
    if (standing !== undefined) {
      const entered = world();
      scene.enterSpace(entered);
      entered.addSector(standing.view);
      scene.addSector(standing.view);
    }
    scene.placeEntity(player(standing === undefined ? {} : { position: standing.at }));
    return { scene, clock };
  }

  /** An outdoor sector at `origin` of `count` boxes, each standing at `at` within it. */
  function meadow(name: string, origin: Point, count: number, at: Point = { x: 10, z: 10 }): SectorView {
    return outdoorSector(name, origin, { placements: Array.from({ length: count }, (_, index) => placement(`tree-${index}`, 'box', at)) });
  }

  function built(scene: WorldScene, view: SectorView): number {
    return view.placements.filter((each) => scene.placementNode(view.name, each.id) !== undefined).length;
  }

  /** Charges `ms`, by default a disposal's worst case, to the clock as the ground of the sector centered on (x, z) is disposed, and answers the spy. */
  function chargeDisposal(scene: WorldScene, clock: { ms: number }, x: number, z: number, ms: number = SECTOR_STEP_MS.dispose) {
    const texture = weightTextures(groundAt(scene, x, z)!)[0]!;
    const dispose = texture.dispose.bind(texture);
    return vi.spyOn(texture, 'dispose').mockImplementation(() => {
      clock.ms += ms;
      dispose();
    });
  }

  /** 50 m east of the player: further than the view reaches, whatever its props or their shadows. */
  const far = (count: number): SectorView => meadow('FarMeadow', { x: 60, z: 0 }, count);

  it('queues an entering sector out of reach and builds as many placements a tick as the budget admits, leaving its view as it was', () => {
    const { scene } = spreadingScene();
    const view = far(5);
    const recorded = structuredClone(view.placements);

    scene.addSector(view);
    expect(built(scene, view)).toBe(0);
    expect(groundAt(scene, 70, 10)).toBeDefined();

    const counts: number[] = [];
    for (let tick = 0; tick < 3; tick++) {
      scene.tick(MAX_TICK_DELTA);
      counts.push(built(scene, view));
    }
    expect(counts).toEqual([STEPS_PER_TICK, 2 * STEPS_PER_TICK, 5].map((count) => Math.min(count, 5)));
    expect(view.placements).toEqual(recorded);
  });

  it('takes one step a tick however long a step takes', () => {
    const { scene, clock } = spreadingScene();
    const view = far(2);
    scene.addSector(view);
    clock.buildMs = 10 * SECTOR_BUDGET_MS;

    scene.tick(MAX_TICK_DELTA);
    expect(built(scene, view)).toBe(1);
    scene.tick(MAX_TICK_DELTA);
    expect(built(scene, view)).toBe(2);
  });

  it('captures the sun again as each placement of an entering sector is built', () => {
    const { scene } = spreadingScene();
    const renderer = recordingRenderer();
    scene.addSector(far(5));
    settleSun(scene, renderer);

    scene.tick(MAX_TICK_DELTA);
    expect(settleSun(scene, renderer)).toBeGreaterThan(0);
  });

  it('builds the queued sector nearer the player first', () => {
    const { scene } = spreadingScene();
    const further = meadow('FarMeadow', { x: 60, z: 0 }, 3);
    const nearer = meadow('NearMeadow', { x: 40, z: 0 }, 3);
    scene.addSector(further);
    scene.addSector(nearer);

    scene.tick(MAX_TICK_DELTA);

    expect([built(scene, nearer), built(scene, further)]).toEqual([STEPS_PER_TICK, 0]);
  });

  it('builds a queued sector whole in the tick after the player comes within reach of it, whatever the clock reads', () => {
    const { scene } = spreadingScene();
    const view = far(5);
    scene.addSector(view);

    // As a hidden tab's walk moves the player with no tick of the scene.
    scene.updatePosition('self', { x: 52, z: 10 }, 0, undefined);
    scene.tick(MAX_TICK_DELTA);

    expect(built(scene, view)).toBe(5);
  });

  it('builds a sector out of reach whose props throw a shadow into view under a low sun, and leaves it at noon', () => {
    const towardLight = (hour: number): SectorView => {
      const { x, z } = sunState(hour, undefined).direction;
      const across = Math.hypot(x, z);
      // Its middle 40 m from the player toward the light, so the shadows of its 12 m props fall back toward them.
      return meadow('FarMeadow', { x: 10 + (x / across) * 40 - 10, z: 10 + (z / across) * 40 - 10 }, 5);
    };
    const early = spreadingScene(12);
    early.scene.setClock(7 * 3600);
    const lowSun = towardLight(7);
    early.scene.addSector(lowSun);
    early.scene.tick(MAX_TICK_DELTA);
    expect(built(early.scene, lowSun)).toBe(5);

    const noon = spreadingScene(12);
    noon.scene.setClock(12 * 3600);
    const highSun = towardLight(12);
    noon.scene.addSector(highSun);
    noon.scene.tick(MAX_TICK_DELTA);
    expect(built(noon.scene, highSun)).toBe(STEPS_PER_TICK);

    // The same sector as the morning's, part-built at noon, is built whole once the sun is that low.
    const sinking = spreadingScene(12);
    sinking.scene.setClock(12 * 3600);
    const turned = towardLight(7);
    sinking.scene.addSector(turned);
    sinking.scene.tick(MAX_TICK_DELTA);
    expect(built(sinking.scene, turned)).toBe(STEPS_PER_TICK);
    sinking.scene.setClock(7 * 3600);
    sinking.scene.tick(MAX_TICK_DELTA);
    expect(built(sinking.scene, turned)).toBe(5);
  });

  it('reaches as much further past a focus raised on a walk surface as the camera looks down beyond it', () => {
    // The hall's porch stands 1.03 m up at (11.9, 9.8), and the floor lies beyond it at (11.9, 20).
    const hall = sector({ placements: [placement('hall-1', 'hall', { x: 10, z: 10 })] });
    const builtFrom = (at: Point): number => {
      const { scene } = spreadingScene(0.01, { view: hall, at });
      // Its near edge half a meter past where the view reaches from a focus on the floor.
      const view = meadow('FarMeadow', { x: at.x + FLAT_REACH + 0.5, z: 0 }, 5, { x: 20, z: 20 });
      scene.addSector(view);
      scene.tick(MAX_TICK_DELTA);
      return built(scene, view);
    };

    expect(builtFrom({ x: 11.9, z: 9.8 })).toBe(5);
    expect(builtFrom({ x: 11.9, z: 20 })).toBe(STEPS_PER_TICK);
  });

  it('builds a sector whose ground lies out of reach but which places a prop beyond its edge within reach', () => {
    const { scene } = spreadingScene();
    const view = outdoorSector('FarMeadow', { x: 60, z: 0 }, { placements: [...far(4).placements, placement('stray', 'box', { x: -48, z: 10 })] });
    scene.addSector(view);

    scene.tick(MAX_TICK_DELTA);

    expect(built(scene, view)).toBe(5);
  });

  it('builds a sector at once that places a model not loaded yet', () => {
    const { scene } = spreadingScene();
    const view = outdoorSector('FarMeadow', { x: 60, z: 0 }, { placements: [...far(4).placements, placement('rug-1', 'rug')] });

    scene.addSector(view);

    expect(built(scene, view)).toBe(5);
  });

  it('leaves a sector 20 m off with 3 m props for its turn at midday, and builds one whose 9 m props reach into view', () => {
    // Its nearest edge 20 m east of the player, its props standing on it.
    const edge = (scene: WorldScene): SectorView => {
      const view = meadow('EastMeadow', { x: 30, z: 0 }, 5, { x: 0.5, z: 10 });
      scene.addSector(view);
      scene.tick(MAX_TICK_DELTA);
      return view;
    };
    const short = spreadingScene(3);
    expect(built(short.scene, edge(short.scene))).toBe(STEPS_PER_TICK);
    const tall = spreadingScene(9);
    expect(built(tall.scene, edge(tall.scene))).toBe(5);
  });

  it('takes no step of its own past the budget in a tick that built a sector in reach', () => {
    const { scene } = spreadingScene();
    const nearby = meadow('NearMeadow', { x: 40, z: 0 }, 3);
    const further = far(3);
    scene.addSector(nearby);
    scene.addSector(further);

    scene.updatePosition('self', { x: 35, z: 10 }, 0, undefined);
    scene.tick(MAX_TICK_DELTA);
    expect([built(scene, nearby), built(scene, further)]).toEqual([3, 0]);

    scene.tick(MAX_TICK_DELTA);
    expect(built(scene, further)).toBe(STEPS_PER_TICK);
  });

  it("builds a sector whose fixture's quest mark could show over its top, as large as the window draws it, though its ground and props lie out of reach", () => {
    // The mark's own size, which the window magnifies.
    const { up, tall, across } = new QuestMarkers(new THREE.Quaternion(), () => {}).reach();
    /** How much further than a fixture's top the view shows its mark drawn at `scale` times its size, across the ground. */
    const markReach = (scale: number): number => up / Math.tan(PITCH) + (tall / Math.sin(PITCH) + across) * scale;
    // Boards 1 cm tall, which throw no shadow to speak of, in line with the player at their sector's west edge.
    // Each one's crown reaches past the ground's edge and ends `short` meters beyond the view.
    const crown = 0.01 / Math.tan(PITCH) + Math.SQRT1_2;
    const placements = ['tree-0', 'tree-1', 'tree-2', 'board'].map((id) => placement(id, 'box', { x: 0.5, z: 10 }));
    const board = (short: number, fixtures: SectorView['fixtures']): SectorView =>
      outdoorSector('FarMeadow', { x: 10 + FLAT_REACH + short + crown - 0.5, z: 0 }, { placements, fixtures });
    const marked: SectorView['fixtures'] = [{ id: 'board-1', placement: 'board', service: 'bountyBoard' }];
    const builtOf = (view: SectorView, windowPixels?: number): number => {
      const { scene } = spreadingScene(0.01);
      if (windowPixels !== undefined) scene.setViewportSize(windowPixels, windowPixels);
      scene.addSector(view);
      scene.tick(MAX_TICK_DELTA);
      return built(scene, view);
    };

    expect(builtOf(board(0.3, []))).toBe(STEPS_PER_TICK);
    expect(builtOf(board(0.3, marked))).toBe(4);
    // A small window draws the mark larger, so it shows past where its own size would reach.
    const magnified = overlayMagnification(ORTHO_RIG.defaultScale, 200);
    expect(magnified).toBeGreaterThan(1.5);
    const between = (markReach(1) + markReach(magnified)) / 2;
    expect(builtOf(board(between, marked))).toBe(STEPS_PER_TICK);
    expect(builtOf(board(between, marked), 200)).toBe(4);
    // Its width magnified too: past where the mark would reach magnified in height alone, short of its full magnified reach.
    expect(builtOf(board(markReach(magnified) - (across * (magnified - 1)) / 2, marked), 200)).toBe(4);
  });

  it('registers and marks the fixtures of a queued placement as it is built, pickable in the tick that builds it', () => {
    const { scene } = spreadingScene();
    const view = outdoorSector(
      'FarMeadow',
      { x: 60, z: 0 },
      {
        placements: [...far(3).placements, placement('board', 'box', { x: 10, z: 10 })],
        fixtures: [
          { id: 'board-1', placement: 'board', service: 'bountyBoard' },
          { id: 'board-2', placement: 'board', service: 'bountyBoard' },
        ],
      },
    );
    const carriers = ['fixture:FarMeadow/board-1', 'fixture:FarMeadow/board-2'];
    scene.addSector(view);
    scene.showQuestMarkers(new Map(carriers.map((carrier) => [carrier, 'offer'])));
    expect(carriers.map((carrier) => scene.questMarkerShown(carrier))).toEqual([undefined, undefined]);

    scene.updatePosition('self', { x: 70, z: 12 }, 0, undefined);
    scene.tick(MAX_TICK_DELTA);

    expect(carriers.map((carrier) => scene.questMarkerShown(carrier))).toEqual(['offer', 'offer']);
    const face = scene._viewportPointOfFixture(carriers[0]!)!;
    expect(carriers).toContain(scene.fixtureAt(face.x, face.y));
  });

  it('builds at once the sectors of a held entry and of the splash, and shows the held ones whole at the reveal', () => {
    const { scene } = spreadingScene();
    scene.enterSpace(world());
    const held = far(5);
    scene.addSector(held);
    expect(built(scene, held)).toBe(5);
    scene.placeEntity(player());
    expect(built(scene, held)).toBe(5);

    scene.showSplash();
    const staged = far(5);
    scene.addSector(staged);
    expect(built(scene, staged)).toBe(5);
  });

  it('builds what a sector still waits for at once as a held entry parks its space on screen', () => {
    const { scene } = spreadingScene();
    scene.addSector(far(5));
    const before = boxes(scene).length;

    scene.enterSpace(world());

    expect(boxes(scene).length - before).toBe(5);
  });

  it('queues the disposal of the first sector left after a held entry is revealed', () => {
    const { scene, clock } = spreadingScene();
    scene.enterSpace(world());
    scene.addSector(sector());
    scene.addSector(far(1));
    scene.placeEntity(player());
    const disposed = chargeDisposal(scene, clock, 70, 10);

    scene.removeSector('FarMeadow');
    expect(disposed).not.toHaveBeenCalled();
    expect(groundAt(scene, 70, 10)).toBeUndefined();

    // Not in the frame it left in, which has nothing else to do, but in the next.
    scene.tick(MAX_TICK_DELTA);
    expect(disposed).not.toHaveBeenCalled();
    scene.tick(MAX_TICK_DELTA);
    expect(disposed).toHaveBeenCalledOnce();
  });

  it('stops building a sector left part-built, draws nothing of it from then on, and builds only the new one added under its name', () => {
    const { scene } = spreadingScene();
    const placeholders = boxes(scene).length;
    scene.addSector(far(5));
    scene.tick(MAX_TICK_DELTA);

    scene.removeSector('FarMeadow');
    expect(boxes(scene)).toHaveLength(placeholders);

    const again = outdoorSector('FarMeadow', { x: 60, z: 0 }, { placements: [placement('rock-1', 'box'), placement('rock-2', 'box')] });
    scene.addSector(again);
    for (let tick = 0; tick < 3; tick++) scene.tick(MAX_TICK_DELTA);
    expect(built(scene, again)).toBe(2);
    expect(boxes(scene)).toHaveLength(placeholders + 2);
    expect(scene.placementNode('FarMeadow', 'tree-0')).toBeUndefined();
  });

  it('takes a left sector off the screen at once and disposes it in a later step, even after a new space has begun', () => {
    const { scene, clock } = spreadingScene();
    scene.addSector(far(1));
    scene.tick(MAX_TICK_DELTA);
    const disposed = chargeDisposal(scene, clock, 70, 10);

    scene.removeSector('FarMeadow');
    expect(groundMeshes(scene)).toHaveLength(0);
    expect(disposed).not.toHaveBeenCalled();

    scene.enterSpace(world());
    scene.tick(MAX_TICK_DELTA);
    scene.tick(MAX_TICK_DELTA);
    expect(disposed).toHaveBeenCalledOnce();
  });

  it("forgets the marks over a left sector's fixtures at once, and keeps those of the sector added again under its name", () => {
    const { scene } = spreadingScene();
    const board = outdoorSector(
      'FarMeadow',
      { x: 60, z: 0 },
      {
        placements: [placement('board', 'box', { x: 10, z: 10 })],
        fixtures: [{ id: 'board-1', placement: 'board', service: 'bountyBoard' }],
      },
    );
    const carrier = 'fixture:FarMeadow/board-1';
    scene.showQuestMarkers(new Map([[carrier, 'offer']]));
    scene.addSector(board);
    scene.tick(MAX_TICK_DELTA);
    expect(scene.questMarkerShown(carrier)).toBe('offer');

    scene.removeSector('FarMeadow');
    expect(scene.questMarkerShown(carrier)).toBeUndefined();
    scene.addSector(board);
    for (let tick = 0; tick < 3; tick++) scene.tick(MAX_TICK_DELTA);
    expect(scene.questMarkerShown(carrier)).toBe('offer');
  });

  it('disposes one left sector a tick however cheap, once nothing waits to build', () => {
    const { scene, clock } = spreadingScene();
    // Each built, then left, taking no time to dispose.
    const spies = [0, 1, 2].map(() => {
      scene.addSector(far(1));
      scene.tick(MAX_TICK_DELTA);
      const spy = chargeDisposal(scene, clock, 70, 10, 0);
      scene.removeSector('FarMeadow');
      return spy;
    });

    const calls = (): number[] => spies.map((spy) => spy.mock.calls.length);
    expect(calls()).toEqual([0, 0, 0]);
    scene.tick(MAX_TICK_DELTA);
    expect(calls()).toEqual([1, 0, 0]);
    scene.tick(MAX_TICK_DELTA);
    expect(calls()).toEqual([1, 1, 0]);
    scene.tick(MAX_TICK_DELTA);
    expect(calls()).toEqual([1, 1, 1]);
  });

  it('runs a disposal kept waiting by builds once it has waited its frames, one such disposal a tick however cheap', () => {
    const { scene, clock } = spreadingScene();
    // Enough to keep a build waiting every tick.
    const near = meadow('NearMeadow', { x: 40, z: 0 }, 100);
    scene.addSector(near);
    // Each taking no time, so the slice would hold a second, and only the rule of one a tick holds it back.
    const spies = [0, 1, 2].map(() => {
      scene.addSector(far(1));
      const spy = chargeDisposal(scene, clock, 70, 10, 0);
      scene.removeSector('FarMeadow');
      return spy;
    });

    const calls = (): number[] => spies.map((spy) => spy.mock.calls.length);
    // The frame they left in, then the frames they wait.
    for (let tick = 0; tick < SECTOR_DISPOSAL_WAIT_FRAMES; tick++) scene.tick(MAX_TICK_DELTA);
    expect(calls()).toEqual([0, 0, 0]);
    // Each tick's disposal leaves the rest of its slice to the builds.
    const waiting = built(scene, near);
    expect(waiting).toBe(SECTOR_DISPOSAL_WAIT_FRAMES * STEPS_PER_TICK);
    scene.tick(MAX_TICK_DELTA);
    expect([calls(), built(scene, near)]).toEqual([[1, 0, 0], waiting + STEPS_PER_TICK]);
    scene.tick(MAX_TICK_DELTA);
    expect([calls(), built(scene, near)]).toEqual([[1, 1, 0], waiting + 2 * STEPS_PER_TICK]);
    scene.tick(MAX_TICK_DELTA);
    expect([calls(), built(scene, near)]).toEqual([[1, 1, 1], waiting + 3 * STEPS_PER_TICK]);
  });

  describe('a sweep of the camera', () => {
    /** A camera held on the player's point, (10, 10), at the default zoom in a square window, at `hour`, its focus straying up to `stray` meters. */
    const standing = (hour: number, stray = 0): ViewSweep => ({
      legs: [{ from: { x: 10, z: 10 }, to: { x: 10, z: 10 }, stray }],
      scale: ORTHO_RIG.defaultScale,
      aspect: 1,
      worldSeconds: { from: hour * 3600, to: hour * 3600 },
    });
    /** A scene to frame sectors in, whose box is `boxHeight` meters tall and a meter across. */
    function framingScene(boxHeight = 3): WorldScene {
      const box: PrototypeMesh = {
        geometry: new THREE.BoxGeometry(1, boxHeight, 1).translate(0, boxHeight / 2, 0),
        material: new THREE.MeshBasicMaterial(),
        matrix: new THREE.Matrix4(),
      };
      return makeScene({ ...stubModelAssets(), prototypeMeshes: (id) => (id === 'box' ? [box] : undefined) });
    }
    /** How far past its ground what grows on a sector shows, wheat the most: 0.4788 m tall, seen from 45° up, 0.176 m out from its root, and as far again as it is tall, leaning over. */
    const TURF_SHOWS = 0.4788 + 0.176 + 0.4788;
    /** An outdoor sector 40 m from the player toward where the sun stands at `hour`, so its props' shadows fall back toward them under a low sun. */
    const towardLight = (hour: number): SectorView => {
      const { x, z } = sunState(hour, undefined).direction;
      const across = Math.hypot(x, z);
      return meadow('FarMeadow', { x: 10 + (x / across) * 40 - 10, z: 10 + (z / across) * 40 - 10 }, 5);
    };

    it('frames from a camera held still exactly the sectors a camera standing there builds in reach', () => {
      const cases = [
        { boxHeight: 3, hour: 12, view: far(5), frames: false },
        { boxHeight: 3, hour: 12, view: meadow('EastMeadow', { x: 30, z: 0 }, 5, { x: 0.5, z: 10 }), frames: false },
        { boxHeight: 9, hour: 12, view: meadow('EastMeadow', { x: 30, z: 0 }, 5, { x: 0.5, z: 10 }), frames: true },
        { boxHeight: 12, hour: 7, view: towardLight(7), frames: true },
        { boxHeight: 12, hour: 12, view: towardLight(12), frames: false },
      ];
      for (const { boxHeight, hour, view, frames } of cases) {
        const playing = spreadingScene(boxHeight).scene;
        playing.setClock(hour * 3600);
        playing.addSector(view);
        playing.tick(MAX_TICK_DELTA);
        const builds = built(playing, view) === view.placements.length;

        expect([framingScene(boxHeight).framesSector(view, standing(hour)), builds], `${view.name} at ${hour}:00, ${boxHeight} m props`).toEqual([
          frames,
          frames,
        ]);
      }
    });

    it('frames a sector the focus passes between two framings, and one a stray off its way brings within reach', () => {
      const scene = framingScene();
      const view = far(5);
      const passing = (z: number): ViewSweep => ({ ...standing(12), legs: [{ from: { x: 10, z }, to: { x: 150, z }, stray: 0 }] });
      // The view's near edge stands 50 m east of the player, where the ground starts.
      expect([scene.framesSector(view, passing(10)), scene.framesSector(view, passing(80))]).toEqual([true, false]);
      expect([
        scene.framesSector(view, standing(12, 50 - TURF_SHOWS - FLAT_REACH - 0.01)),
        scene.framesSector(view, standing(12, 50 - TURF_SHOWS - FLAT_REACH + 0.01)),
      ]).toEqual([false, true]);
    });

    it('frames a sector whose props throw a shadow into view at any hour a running clock passes, and none it leaves out still', () => {
      const scene = framingScene(12);
      const view = towardLight(7);
      const running = (from: number, to: number): ViewSweep => ({ ...standing(from), worldSeconds: { from: from * 3600, to: to * 3600 } });
      expect([scene.framesSector(view, standing(12)), scene.framesSector(view, running(16, 31))]).toEqual([false, true]);
    });

    it('frames a sector whose ground lies out of reach but whose turf, standing and leaning over, reaches into view', () => {
      const beyond = (past: number): SectorView => outdoorSector('FarMeadow', { x: 10 + FLAT_REACH + past, z: 0 });
      const scene = framingScene();
      expect([scene.framesSector(beyond(TURF_SHOWS - 0.01), standing(12)), scene.framesSector(beyond(TURF_SHOWS + 0.01), standing(12))]).toEqual([true, false]);
    });

    it('frames any sector of a model not measured yet', () => {
      const view = outdoorSector('FarMeadow', { x: 600, z: 0 }, { placements: [placement('rug-1', 'rug')] });
      expect(framingScene().framesSector(view, standing(12))).toBe(true);
    });
  });
});

describe("a body's culling sphere", () => {
  /** Every vertex of the mesh as it is skinned now, in its own frame, once the scene's matrices are brought up to date as a render does. */
  function skinnedVertices(scene: WorldScene, mesh: THREE.SkinnedMesh): THREE.Vector3[] {
    scene.scene.updateMatrixWorld(true);
    return Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, index) => mesh.getVertexPosition(index, new THREE.Vector3()));
  }

  it('is set round the feet as the body is put in, holding every vertex, so culling never skins it', () => {
    const { root } = skinnedModel();
    const scene = makeScene({ ...stubModelAssets(), character: () => root });
    scene.placeEntity(player());
    const mesh = root.children[0] as THREE.SkinnedMesh;

    const vertices = skinnedVertices(scene, mesh);
    const sphere = mesh.boundingSphere;
    const feet = new THREE.Vector3(10, 0, 10).applyMatrix4(mesh.matrixWorld.clone().invert());
    expect(sphere.center.distanceTo(feet)).toBeLessThan(1e-9);
    for (const vertex of vertices) expect(vertex.distanceTo(sphere.center)).toBeLessThanOrEqual(sphere.radius + 1e-9);

    const computed = vi.spyOn(THREE.SkinnedMesh.prototype, 'computeBoundingSphere');
    scene.camera.updateMatrixWorld();
    new THREE.Frustum()
      .setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(scene.camera.projectionMatrix, scene.camera.matrixWorldInverse))
      .intersectsObject(mesh);
    expect(computed.mock.contexts).not.toContain(mesh);
  });

  it("gives a mesh near the feet the whole body's reach, so it holds the rest of the body wherever a clip swings it", () => {
    const { root, skeleton } = skinnedModel();
    const foot = new THREE.BoxGeometry(0.1, 0.1, 0.1).translate(0, 0.05, 0);
    const count = foot.getAttribute('position').count;
    foot.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array<number>(count * 4).fill(0), 4));
    foot.setAttribute(
      'skinWeight',
      new THREE.Float32BufferAttribute(
        Array.from({ length: count * 4 }, (_, index) => (index % 4 === 0 ? 1 : 0)),
        4,
      ),
    );
    const footMesh = new THREE.SkinnedMesh(foot, new THREE.MeshBasicMaterial());
    root.add(footMesh);
    footMesh.bind(skeleton);
    const scene = makeScene({ ...stubModelAssets(), character: () => root });
    scene.placeEntity(player());
    const body = root.children[0] as THREE.SkinnedMesh;

    const vertices = skinnedVertices(scene, body).map((vertex) => vertex.applyMatrix4(body.matrixWorld));
    const sphere = footMesh.boundingSphere.clone().applyMatrix4(footMesh.matrixWorld);
    for (const vertex of vertices) expect(vertex.distanceTo(sphere.center)).toBeLessThanOrEqual(sphere.radius);
  });

  it('holds a pose that carries the body past its idle reach, as a punch or a leap does', () => {
    const { root, bone } = skinnedModel();
    const scene = makeScene({ ...stubModelAssets(), character: () => root });
    scene.placeEntity(player());
    const mesh = root.children[0] as THREE.SkinnedMesh;
    const { center, radius } = mesh.boundingSphere;
    const idle = Math.max(...skinnedVertices(scene, mesh).map((vertex) => vertex.distanceTo(center)));

    // The whole body lifted off its feet, its top about 1.37 times as far from them as it stood.
    bone.position.y += 0.38;
    const posed = skinnedVertices(scene, mesh).map((vertex) => vertex.distanceTo(center));

    expect(Math.max(...posed) / idle).toBeGreaterThan(1.3);
    for (const distance of posed) expect(distance).toBeLessThanOrEqual(radius);
  });

  it('holds a body put in already fallen as it lies, which a sphere round its standing pose would not', () => {
    const { root, bone } = skinnedModel();
    bone.name = 'Root';
    const lying = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const fall = new THREE.AnimationClip('Death_A', 1, [new THREE.QuaternionKeyframeTrack('Root.quaternion', [0, 1], [0, 0, 0, 1, ...lying.toArray()])]);
    const scene = makeScene({ ...stubModelAssets(), character: () => root, clipsFor: () => [new THREE.AnimationClip('Idle', 1, []), fall] });
    scene.placeEntity(player({ id: 'peer', kind: 'peer', condition: 'fallen' }));
    const mesh = root.children[0] as THREE.SkinnedMesh;
    const standing = new THREE.Sphere().setFromPoints(skinnedVertices(scene, mesh));

    scene.tick(MAX_TICK_DELTA);

    const laid = skinnedVertices(scene, mesh);
    expect(laid.some((vertex) => !standing.containsPoint(vertex))).toBe(true);
    for (const vertex of laid) expect(vertex.distanceTo(mesh.boundingSphere.center)).toBeLessThanOrEqual(mesh.boundingSphere.radius + 1e-9);
  });
});

describe('the painted ground', () => {
  const road = {
    id: 'road',
    materialId: 'dirt-path',
    opacity: 1,
    shape: {
      kind: 'stroke' as const,
      radius: 1.6,
      points: [
        { x: 4, z: 10 },
        { x: 19.6, z: 10 },
      ],
    },
  };
  const west = (marks: SectorView['ground']['marks'] = []): SectorView =>
    outdoorSector('West', { x: 0, z: 0 }, { ground: { backgroundMaterialId: 'grass', marks } });
  const east = (): SectorView => outdoorSector('East', { x: 20, z: 0 }, { ground: { backgroundMaterialId: 'forest-floor', marks: [] } });

  it('paints a sector beside one held undrawn from what it would beside that one drawn, and paints nothing for the one held', () => {
    const asked = (hold: boolean): GroundFieldInputs[] => {
      const held = heldJobs(rasterizeGround);
      const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
      if (hold) scene.holdBeside(east());
      else scene.addSector(east());
      scene.addSector(west([road]));
      scene.tick(0.016);
      return held.jobs.map((job) => job.inputs);
    };

    const drawn = asked(false).find((inputs) => inputs.sector.name === 'West');
    expect(asked(true)).toEqual([drawn]);
    expect(drawn?.neighbors.map((neighbor) => neighbor.name)).toEqual(['East']);
  });

  /** An edit whose text three no longer has would leave the ground flat, matte, or without its shade, with no error. */
  it("draws in three's lit shader with a slope, a roughness, and a contact shade of its own", () => {
    const scene = makeScene();
    scene.addSector(east());
    const material = groundMeshes(scene)[0]!.material as THREE.MeshStandardMaterial;
    const shader = patchedShader(material, THREE.ShaderLib.standard);
    for (const replaced of ['vec4( diffuse, opacity )', '#include <roughnessmap_fragment>', '#include <normal_fragment_maps>']) {
      expect(shader.fragmentShader).not.toContain(replaced);
    }
    const main = shader.fragmentShader.slice(shader.fragmentShader.indexOf('void main()'));
    const order = ['float groundContact = ', 'float roughnessFactor = ', '\tnormal = normalize(', '#include <lights_fragment_begin>'].map((text) =>
      main.indexOf(text),
    );
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(material.defines).toHaveProperty('LOOK_GROUND');
  });

  it('is settled for the sectors named once their grounds are painted, however far the others have come', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), () => 0, { rasterize: held.run });
    scene.addSector(west());
    scene.addSector(outdoorSector('Far', { x: 200, z: 0 }));
    scene.tick(0.016);
    const [painted] = held.jobs.splice(
      held.jobs.findIndex((job) => job.inputs.sector.name === 'West'),
      1,
    );
    painted!.done(rasterizeGround(painted!.inputs));
    scene.tick(0.016);
    settleContacts(scene);
    expect([scene.isSettled(['West']), scene.isSettled(['Far']), scene.isSettled()]).toEqual([true, false, false]);

    held.release();
    scene.tick(0.016);
    expect(scene.isSettled()).toBe(true);
  });

  it('rasterizes a new sector and each sector it joins, once each, nearest the camera first', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.tick(0.016);
    held.release();

    scene.addSector(east());
    scene.tick(0.016);
    scene.tick(0.016);

    expect(held.jobs.map((job) => job.inputs.sector.name)).toEqual(['West', 'East']);
    expect(held.jobs.map((job) => job.inputs.neighbors.map((neighbor) => neighbor.name))).toEqual([['East'], ['West']]);
  });

  it('draws the field it has until the next one arrives, and drops a field for inputs that changed since it was asked', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.tick(0.016);
    const flat = groundAt(scene, 10, 10)!;
    expect(weightTextures(flat).map((texture) => texture.image.width)).toEqual([1, 1, 1]);
    const stale = held.jobs.splice(0);

    scene.addSector(west([road]));
    scene.tick(0.016);
    expect(groundAt(scene, 10, 10)).toBe(flat);
    stale[0]!.done(rasterizeGround(stale[0]!.inputs));
    expect(groundAt(scene, 10, 10)).toBe(flat);

    const flatDisposes = weightTextures(flat).map((texture) => vi.spyOn(texture, 'dispose'));
    held.release();
    const painted = groundAt(scene, 10, 10)!;
    expect(painted).not.toBe(flat);
    expect(weightTextures(painted)[0]!.image.width).toBeGreaterThan(1);
    // Drawn in the channels the field carries its materials in.
    expect(channelMaterials(painted)).toEqual(['grass-meadow', 'dirt-path']);
    for (const spy of flatDisposes) expect(spy).toHaveBeenCalled();
  });

  it('re-rasterizes a sector and its neighbor when a mark reaches across their border, and again when it is undone', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.addSector(east());
    scene.tick(0.016);
    held.release();

    scene.addSector(west([road]));
    scene.tick(0.016);
    expect(held.jobs.map((job) => job.inputs.sector.name).sort()).toEqual(['East', 'West']);
    held.release();

    scene.addSector(west());
    scene.tick(0.016);
    expect(held.jobs.map((job) => job.inputs.sector.name).sort()).toEqual(['East', 'West']);
  });

  it('asks nothing again for a sector re-added with its ground and its neighbors unchanged', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.tick(0.016);
    held.release();

    scene.addSector({ ...west(), placements: [placement('box-1', 'box')] });
    scene.tick(0.016);

    expect(held.jobs).toEqual([]);
  });

  it('rasterizes inline during the tick where there is no worker and none was injected', () => {
    const scene = makeScene();
    scene.addSector(west([road]));
    expect(weightTextures(groundAt(scene, 10, 10)!)[0]!.image.width).toBe(1);

    scene.tick(0.016);

    expect(weightTextures(groundAt(scene, 10, 10)!)[0]!.image.width).toBeGreaterThan(1);
  });

  it('draws a new sector flat in its own background until its field arrives, in the first recipe for one with none', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(outdoorSector('Forest', { x: 0, z: 0 }, { ground: { backgroundMaterialId: 'forest-floor', marks: [] } }));
    scene.addSector(outdoorSector('Lava', { x: 40, z: 0 }, { ground: { backgroundMaterialId: 'lava', marks: [] } }));
    scene.addSector(outdoorSector('Wood', { x: 80, z: 0 }, { ground: { backgroundMaterialId: 'wood-warm', marks: [] } }));
    const texels = (x: number, z: number): number[][] => weightTextures(groundAt(scene, x, z)!).map((texture) => [...(texture.image.data as Uint8Array)]);
    // The one texel's weight lies in the channel of the material it draws.
    const drawnIn = (x: number, z: number): GroundMaterialId | undefined => {
      const channel = texels(x, z).flat().indexOf(255);
      return texels(x, z)
        .flat()
        .filter((weight) => weight !== 0).length === 1
        ? channelMaterials(groundAt(scene, x, z)!)[channel]
        : undefined;
    };

    expect([drawnIn(10, 10), drawnIn(50, 10), drawnIn(90, 10)]).toEqual(['forest-floor', 'grass-meadow', 'wood-warm']);
  });

  /** A ground's program depends on the materials its field carries, so it compiles as the sector arrives, and a first draw would compile it in the frame. */
  it('draws a field once its program has compiled, the ground before it meanwhile, and compiles each program once', async () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    const compiling: Array<() => void> = [];
    const compileAsync = vi.fn((root: THREE.Object3D) =>
      root.name === 'somnio-ground' ? new Promise<THREE.Object3D>((resolve) => compiling.push(() => resolve(root))) : Promise.resolve(root),
    );
    await scene.prewarm({
      domElement: document.createElement('canvas'),
      compileAsync,
      getRenderTarget: () => null,
      setRenderTarget: () => {},
      info: { programs: [] },
    });
    scene.addSector(west([road]));
    scene.tick(0.016);
    const flat = groundAt(scene, 10, 10)!;
    held.release();
    scene.tick(0.016);
    expect(groundAt(scene, 10, 10)).toBe(flat);
    expect(scene.isSettled()).toBe(false);

    for (const resolve of compiling.splice(0)) resolve();
    await Promise.resolve();
    scene.tick(0.016);
    expect(weightTextures(groundAt(scene, 10, 10)!)[0]!.image.width).toBeGreaterThan(1);

    // Another sector whose field carries the same materials draws with the program already compiled.
    scene.addSector(outdoorSector('Far', { x: 200, z: 0 }, { ground: { backgroundMaterialId: 'grass-meadow', marks: [{ ...road, id: 'far-road' }] } }));
    scene.tick(0.016);
    held.release();
    scene.tick(0.016);
    expect(weightTextures(groundAt(scene, 210, 10)!)[0]!.image.width).toBeGreaterThan(1);
    expect(compileAsync.mock.calls.filter(([root]) => root.name === 'somnio-ground')).toHaveLength(1);
  });

  it("draws a ground's program once unseen as it has compiled, and keeps it", async () => {
    const scene = makeScene(stubModelAssets());
    const { renderer, compileAsync } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(west([road]));
    scene.tick(0.016);
    await Promise.resolve();
    const [keeper] = compileAsync.mock.calls.flatMap(([root]) => (root.name === 'somnio-ground' ? [root as THREE.Mesh] : []));
    const freed = vi.fn();
    (keeper!.material as THREE.Material).addEventListener('dispose', freed);

    vi.spyOn(scene, 'drawSunSnapshots').mockReturnValue(undefined);
    vi.spyOn(scene, 'drawContacts').mockReturnValue(undefined);
    const gpu = { fenceSync: () => null } as unknown as WebGL2RenderingContext;
    const drawing = { getContext: () => gpu, properties: { get: () => ({}) } } as unknown as THREE.WebGLRenderer;
    const drawsIt = (): boolean => {
      let found = false;
      scene.scene.traverse((object) => (found ||= (object as THREE.Mesh).material === keeper!.material));
      return found;
    };
    scene.unseen = true;
    const drawn = [1, 2, 3].map(() => {
      scene.drawCaptures(drawing);
      return drawsIt();
    });
    expect(drawn).toEqual([true, false, false]);
    expect(freed).not.toHaveBeenCalled();
  });

  it('drops a field that arrives for a sector no longer drawn', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.tick(0.016);
    expect(held.jobs).toHaveLength(1);

    scene.removeSector('West');
    expect(() => held.release()).not.toThrow();
    expect(groundMeshes(scene)).toEqual([]);
  });

  it('asks nothing again for a sector re-added unchanged while its field is still on the way', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(west());
    scene.tick(0.016);
    scene.addSector(west());
    scene.tick(0.016);

    expect(held.jobs).toHaveLength(1);
  });

  /** A door transfer or a login shows painted ground at once: the field under the player is rasterized on the spot. */
  it('reveals a held space with the ground under the player painted, and drops the field the worker answers later', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(stubModelAssets(), undefined, { rasterize: held.run });
    scene.addSector(sector());
    scene.placeEntity(player());
    scene.tick(0.016);
    held.release();

    scene.enterSpace(world('EdariaInn'));
    scene.addSector(interiorSector('EdariaInn'));
    scene.tick(0.016);
    expect(held.jobs).toHaveLength(1);
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));

    const revealed = groundMeshes(scene).find((mesh) => mesh.parent!.visible)!;
    expect(weightTextures(revealed)[0]!.image.width).toBeGreaterThan(1);
    held.release();
    expect(groundMeshes(scene).find((mesh) => mesh.parent!.visible)).toBe(revealed);
    expect(cameraFocus(scene).x).toBeCloseTo(5, 9);
  });

  it('frees the outgoing ground of a held door transfer at the reveal, not at the transfer', () => {
    const scene = makeScene();
    scene.addSector(sector());
    scene.placeEntity(player());
    scene.tick(0.016);
    const outgoing = groundMeshes(scene)[0]!;
    const disposes = weightTextures(outgoing).map((texture) => vi.spyOn(texture, 'dispose'));

    scene.enterSpace(world('EdariaInn'));
    scene.addSector(interiorSector('EdariaInn'));
    for (const spy of disposes) expect(spy).not.toHaveBeenCalled();

    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    for (const spy of disposes) expect(spy).toHaveBeenCalled();
  });
});

describe('a body out of view', () => {
  it("is left out of the suns' shadow passes while its shadow falls away from the view, and kept while it falls into it", () => {
    // A tower of a body, 20 m tall, whose shadow from the 30° the dawn sun casts from runs 34.6 m.
    const tower = new THREE.BoxGeometry(0.6, 20, 0.6).translate(0, 10, 0);
    const scene = makeScene({ ...stubModelAssets(), character: () => new THREE.Group().add(new THREE.Mesh(tower, new THREE.MeshStandardMaterial())) });
    scene.setClock(7 * 3600);
    scene.frameShot({ x: 0, z: 0 }, scaleForZoomFactor(PLAYER_ZOOM.minFactor));
    const { x, z } = sunState(7, undefined).direction;
    const toward = { x: x / Math.hypot(x, z), z: z / Math.hypot(x, z) };
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', position: { x: toward.x * 40, z: toward.z * 40 } }));
    scene.placeEntity(player({ id: 'monster:2', kind: 'monster', position: { x: -toward.x * 40, z: -toward.z * 40 } }));
    const bodyOf = (id: string): THREE.Mesh => {
      const found: THREE.Mesh[] = [];
      scene.scene.traverse((object) => {
        if ((object as THREE.Mesh).isMesh && (object as THREE.Mesh).geometry === tower) found.push(object as THREE.Mesh);
      });
      return found.find(
        (mesh) => Math.sign(mesh.getWorldPosition(new THREE.Vector3()).x) === (id === 'monster:1' ? Math.sign(toward.x) : -Math.sign(toward.x)),
      )!;
    };
    const renderer = recordingRenderer();
    scene.tick(0.016);
    scene.drawSunSnapshots(renderer);
    renderer.render(scene.scene, scene.camera);

    const { drawn, shadows } = renderer.renders.at(-1)!;
    const [casting, away] = [bodyOf('monster:1'), bodyOf('monster:2')];
    expect(drawn).not.toContain(casting);
    expect(drawn).not.toContain(away);
    const sunPasses = shadows.filter((pass) => (pass.layers & (1 << MOVING_SHADOW_LAYER)) !== 0);
    expect(sunPasses).toHaveLength(2);
    for (const pass of sunPasses) {
      expect(pass.casters).toContain(casting);
      expect(pass.casters).not.toContain(away);
    }
    expect(away.visible && away.parent!.visible).toBe(true);
  });
});

describe('placeholders', () => {
  it('sizes a placement placeholder from the registry footprint', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));

    // Width and depth are distinct in the fixture, so a swapped axis cannot pass.
    expect((boxes(scene)[0]!.geometry as THREE.BoxGeometry).parameters).toMatchObject({ width: 2, height: PLACEHOLDER_HEIGHT, depth: 1 });
  });

  it('draws a model the registry does not know as a small box, and keeps counting it', async () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('mystery-1', 'mystery')] }));
    await scene.prewarm();

    expect((boxes(scene)[0]!.geometry as THREE.BoxGeometry).parameters).toMatchObject({
      width: PLACEHOLDER_HEIGHT,
      height: PLACEHOLDER_HEIGHT,
      depth: PLACEHOLDER_HEIGHT,
    });
    expect(scene._placeholderObjectCount()).toBe(1);
  });

  it('sizes an entity placeholder from its body radius and the character height', () => {
    const scene = makeScene();
    scene.placeEntity(player({ radius: 0.4 }));

    const box = boxes(scene)[0]!;
    expect((box.geometry as THREE.BoxGeometry).parameters).toMatchObject({ width: 0.8, height: CHARACTER_SCALE, depth: 0.4 });
    expect(box.position.y).toBe(CHARACTER_SCALE / 2);
  });

  it('scales a resolved character model by the one character scale', () => {
    const model = new THREE.Object3D();
    const scene = makeScene({ ...stubModelAssets(), character: () => model });

    scene.placeEntity(player());

    expect(model.parent!.scale).toEqual(new THREE.Vector3(CHARACTER_SCALE, CHARACTER_SCALE, CHARACTER_SCALE));
  });

  it('asks the assets for the character model the entity names', () => {
    const asked: string[] = [];
    const scene = makeScene({
      ...stubModelAssets(),
      character: (id) => {
        asked.push(id);
        return undefined;
      },
    });

    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', characterModelId: 'ghost' }));

    expect(asked).toEqual(['ghost']);
  });

  it('hangs what each hand holds on its handslot bone, as the entity comes and as it changes, and nothing for an item without a model', () => {
    const model = new THREE.Object3D();
    const bones = { mainHand: Object.assign(new THREE.Bone(), { name: 'handslotr' }), offHand: Object.assign(new THREE.Bone(), { name: 'handslotl' }) };
    model.add(bones.mainHand, bones.offHand);
    const scene = makeScene({
      ...stubModelAssets(),
      character: () => model,
      hand: (baseId) => (baseId === 'unknown' ? undefined : Object.assign(new THREE.Object3D(), { name: baseId })),
    });
    const held = () => ({ mainHand: bones.mainHand.children.map(({ name }) => name), offHand: bones.offHand.children.map(({ name }) => name) });

    scene.placeEntity(player({ outfit: outfit({ mainHand: 'sword', offHand: 'shield' }) }));
    expect(held()).toEqual({ mainHand: ['sword'], offHand: ['shield'] });

    scene.updateOutfit('self', outfit({ mainHand: 'mace' }));
    expect(held()).toEqual({ mainHand: ['mace'], offHand: [] });

    scene.placeEntity(player({ outfit: outfit({ offHand: 'unknown' }) }));
    expect(held()).toEqual({ mainHand: [], offHand: [] });
  });

  it('dresses the body again only when what it wears changes, slot, base, or tier, and leaves it dressed when only the hands change', () => {
    const model = new THREE.Object3D();
    const bone = Object.assign(new THREE.Bone(), { name: 'handslotr' });
    model.add(bone);
    const scene = makeScene({ ...stubModelAssets(), character: () => model, hand: (baseId) => Object.assign(new THREE.Object3D(), { name: baseId }) });
    scene.placeEntity(player({ outfit: outfit({ mainHand: 'sword', chest: 'tunic' }) }));
    const dressBody = vi.spyOn(scene as unknown as { dressBody: (state: unknown) => void }, 'dressBody');

    scene.updateOutfit('self', outfit({ mainHand: 'mace', chest: 'tunic' }));
    expect(bone.children.map(({ name }) => name)).toEqual(['mace']);
    expect(dressBody).not.toHaveBeenCalled();

    scene.updateOutfit('self', [...outfit({ mainHand: 'mace' }), { slot: 'chest', baseId: 'tunic', tier: 3 }]);
    scene.placeEntity(player({ outfit: outfit({ mainHand: 'mace', chest: 'tunic', feet: 'boots' }) }));
    scene.updateOutfit('self', outfit({ mainHand: 'mace', feet: 'boots' }));
    expect(dressBody).toHaveBeenCalledTimes(3);
    expect(bone.children.map(({ name }) => name)).toEqual(['mace']);
  });
});

describe('held space swap', () => {
  /**
   * Without the hold, a door shows one frame of the new space with no character in it.
   */
  it('keeps the incoming space hidden until the player is placed', () => {
    const scene = makeScene();
    scene.addSector(sector());
    scene.placeEntity(player());

    scene.enterSpace(world('EdariaInn'));
    scene.addSector(interiorSector('EdariaInn'));
    const hidden = scene.scene.children.filter((child) => child.visible === false);
    expect(hidden).toHaveLength(1);
    expect(spaceRootCount(scene)).toBe(2);

    scene.placeEntity(player());
    expect(scene.scene.children.filter((child) => child.visible === false)).toHaveLength(0);
    // And the outgoing root is *gone*, not merely revealed alongside: a parked root is visible, so
    // a `visible === false` filter alone passes while both spaces render on top of each other.
    expect(spaceRootCount(scene)).toBe(1);
  });

  it('drops a parked space when a splash interrupts the swap', () => {
    const scene = makeScene();
    // Both spaces carry a placement, so the placeholder count can actually fall to zero — with
    // empty sectors it reads 0 before the splash as well, and the assertion measures nothing.
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    scene.enterSpace(world('EdariaInn'));
    scene.addSector(interiorSector('EdariaInn', { placements: [placement('box-1', 'box')] }));
    expect(scene._placeholderObjectCount()).toBeGreaterThan(0);

    scene.showSplash();

    expect(scene._placeholderObjectCount()).toBe(0);
    expect(spaceRootCount(scene)).toBe(0);
    expect(boxes(scene)).toEqual([]);
  });

  /**
   * The incoming interior's light must not reach the outgoing space still on screen: the town
   * square dimming to the inn's key for the frames before the swap is the flash the hold prevents.
   */
  it('lights the held space by its own light until the reveal', () => {
    const scene = makeScene();
    scene.addSector(sector());
    scene.placeEntity(player());
    const outdoors = sunIntensity(scene);

    scene.enterSpace(world('EdariaInn'));
    scene.addSector(interiorSector('EdariaInn', { brightness: 50 }));
    scene.tick(0.016);
    expect(sunIntensity(scene)).toBe(outdoors);

    scene.placeEntity(player());
    expect(sunIntensity(scene)).toBeCloseTo(sunState(12, 50).sunIntensity, 12);
    expect(sunIntensity(scene)).not.toBe(outdoors);
  });

  it('returns to the outdoor light when the next space is outdoors', () => {
    const scene = makeScene();
    scene.addSector(interiorSector('EdariaInn', { brightness: 50 }));
    scene.placeEntity(player());

    scene.enterSpace(world());
    scene.addSector(sector());
    scene.placeEntity(player());

    expect(sunIntensity(scene)).toBeCloseTo(sunState(12, undefined).sunIntensity, 12);
  });
});

describe('the world clock', () => {
  /** Seconds since the start of a day for a fractional hour; the day and year do not matter to the light. */
  const at = (hour: number): number => hour * 3600;

  /** The capture layers of each render the scene asked for. */
  const captured = (renderer: RecordingRenderer): number[] => renderer.renders.map((render) => render.shadows[0]!.layers);
  const WHOLE = STATIC_SHADOW_LAYERS.reduce((bits, layer) => bits | (1 << layer), 0);
  /** Two snapshots' worth of captures, a part a frame, and the seconds of the world they take at 60 frames a second. */
  const SETTLING_FRAMES = 2 * STATIC_SHADOW_LAYERS.length;
  const SETTLING_SECONDS = (SETTLING_FRAMES / 60) * WORLD_TIME_RATE;

  /** A scene whose world clock runs on `wallNow`, with the page's monotonic clock standing still. */
  const clockedScene = (wallNow: () => number, assets: ModelAssets = stubModelAssets()): WorldScene =>
    makeScene(assets, () => 0, undefined, undefined, wallNow);

  /**
   * A scene whose snapshots have settled at `seconds` of the world, with a wall clock `ms` that runs
   * the world on at its pace as it moves. `frame` advances the wall clock and draws one frame.
   */
  function settledAt(seconds: number): { scene: WorldScene; renderer: RecordingRenderer; frame: (ms: number) => void } {
    const wall = { ms: 0 };
    const scene = clockedScene(() => wall.ms, resolvingAssets());
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    scene.setClock(seconds);
    const renderer = recordingRenderer();
    const frame = (ms: number): void => {
      wall.ms += ms;
      scene.tick(ms / 1000);
      scene.drawSunSnapshots(renderer);
    };
    for (let settling = 0; settling < SETTLING_FRAMES; settling += 1) frame(1000 / 60);
    renderer.renders.length = 0;
    return { scene, renderer, frame };
  }

  /**
   * A little slower than the splash's time-lapse: 15 world hours in 8 real seconds. At 144 Hz a frame moves
   * the clock less than a snapshot's span, so only its pace outruns the snapshots.
   */
  it('follows a time-lapse clock, and fades between two snapshots again at the pace of the world', () => {
    const { scene, renderer, frame } = settledAt(at(9) + 48);
    const suns = (): number[] => sunLights(scene).map((light) => light.intensity);
    const start = at(9) + 48;

    let shot = start;
    for (let step = 1; step <= 6; step += 1) {
      shot = start + step * (6750 / 144);
      scene.setClock(shot);
      frame(1000 / 144);
    }
    expect(captured(renderer)).toEqual(Array<number>(6).fill(WHOLE));
    // The frame is drawn 1/144 s after the shot set the clock, which runs on at the world's pace meanwhile.
    expect(suns()[0]).toBeCloseTo(sunState(hourOfDay(shot + 24 / 144), undefined).sunIntensity, 9);
    expect(suns()[1]).toBe(0);

    for (let settling = 0; settling < SETTLING_FRAMES; settling += 1) frame(1000 / 60);
    expect(suns()[0]).toBeGreaterThan(0);
    expect(suns()[1]).toBeGreaterThan(0);
  });

  it('takes a pause shorter than a snapshot span in its stride, as a tab hidden for 3 s', () => {
    const { renderer, frame } = settledAt(at(9) + 48);

    frame(3000);
    for (let settling = 0; settling < SETTLING_FRAMES; settling += 1) frame(1000 / 60);
    expect(captured(renderer)).not.toContain(WHOLE);
  });

  it('follows the clock across one gap of a whole snapshot span, as a tab hidden for 4 s', () => {
    const { renderer, frame } = settledAt(at(9) + 48);

    frame(4000);
    expect(captured(renderer)).toEqual([WHOLE]);
  });

  it('captures nothing after a long hide at night, where the moon stands still', () => {
    const { renderer, frame } = settledAt(at(23));

    frame(40_000);
    for (let settling = 0; settling < SETTLING_FRAMES; settling += 1) frame(1000 / 60);
    expect(renderer.renders).toHaveLength(0);
  });

  it('holds the light at noon until it is told the time', () => {
    let wallMs = 0;
    const scene = clockedScene(() => wallMs);
    scene.addSector(sector());

    wallMs += 3_600_000;
    scene.tick(0.016);

    expect(sunIntensity(scene)).toBeCloseTo(sunState(12, undefined).sunIntensity, 12);
  });

  it('lights the scene for the time it is told', () => {
    const scene = clockedScene(() => 0);
    scene.addSector(sector());

    scene.setClock(at(7));

    expect(sunIntensity(scene)).toBeCloseTo(sunState(7, undefined).sunIntensity, 12);
  });

  /**
   * From wall time, not from the frames it was ticked: a hidden tab gets no frames, and a clock
   * that only advanced with them would come back as far behind as the tab was away.
   */
  it('runs forward at twenty-four world seconds a second of wall time, however few frames it gets', () => {
    let wallMs = 1000;
    const scene = clockedScene(() => wallMs);
    scene.addSector(sector());
    scene.setClock(at(7));

    // Two and a half minutes of wall time is one world hour.
    wallMs += 150 * 1000;
    scene.tick(0.016);

    expect(sunIntensity(scene)).toBeCloseTo(sunState(8, undefined).sunIntensity, 9);
    expect(sunIntensity(scene)).not.toBeCloseTo(sunState(7, undefined).sunIntensity, 3);
  });

  /** A laptop's sleep pauses the page's monotonic clock while the wall clock runs on. */
  it('runs on the wall clock while the page clock stands still', () => {
    const wall = { ms: 1_700_000_000_000 };
    const scene = clockedScene(() => wall.ms);
    scene.addSector(sector());
    scene.setClock(at(7));

    wall.ms += 300 * 1000;
    scene.tick(0.016);

    expect(sunIntensity(scene)).toBeCloseTo(sunState(9, undefined).sunIntensity, 9);
    expect(sunIntensity(scene)).not.toBeCloseTo(sunState(7, undefined).sunIntensity, 3);
  });

  it('does not let the clock change an interior', () => {
    let wallMs = 0;
    const scene = clockedScene(() => wallMs);
    scene.addSector(interiorSector('EdariaInn', { brightness: 80 }));
    scene.setClock(at(23));

    wallMs += 3_600_000;
    scene.tick(0.016);

    expect(sunIntensity(scene)).toBeCloseTo(sunState(12, 80).sunIntensity, 12);
  });

  /** The whole state reaches the lights: where the sun stands and its tint, the hemisphere fill, and the backdrop. */
  it('points and tints the sun and sets the fill and the backdrop for a night hour, and again for an interior', () => {
    const scene = clockedScene(() => 0);
    scene.addSector(sector());

    scene.setClock(at(23));
    const night = sunState(23, undefined);
    expect(sunDirection(scene).distanceTo(new THREE.Vector3(night.direction.x, night.direction.y, night.direction.z))).toBeLessThan(1e-9);
    expect(sun(scene).color).toEqual(linearColor(night.sunColor));
    expect(hemisphere(scene).intensity).toBeCloseTo(night.hemisphereIntensity, 9);
    expect(hemisphere(scene).color).toEqual(linearColor(night.skyColor));
    expect(hemisphere(scene).groundColor).toEqual(linearColor(night.groundColor));
    expect(scene.scene.background).toEqual(linearColor(night.backdropColor));

    scene.addSector(interiorSector('EdariaInn', { brightness: 50 }));
    const interior = sunState(23, 50);
    expect(sunDirection(scene).distanceTo(new THREE.Vector3(interior.direction.x, interior.direction.y, interior.direction.z))).toBeLessThan(1e-9);
    expect(interior.direction).not.toEqual(night.direction);
    expect(sun(scene).color).toEqual(linearColor(interior.sunColor));
    expect(hemisphere(scene).intensity).toBeCloseTo(interior.hemisphereIntensity, 9);
    expect(scene.scene.background).toEqual(linearColor(interior.backdropColor));
  });

  /** The light open ground takes from the suns and the fill as drawn, as luminance. */
  const groundLight = (scene: WorldScene): number =>
    sunLights(scene).reduce(
      (light, sun) => light + sun.intensity * Math.max(0, drawnDirection(sun).y) * luminance(sun.color),
      hemisphere(scene).intensity * luminance(hemisphere(scene).color),
    );

  const expectNoDarkerThanNight = (scene: WorldScene): void => expect(groundLight(scene)).toBeGreaterThanOrEqual(NIGHT_GROUND_LIGHT - 1e-9);

  /**
   * The suns as drawn, not the hour, decide the floor: across a switch half the light can go to a sun
   * on the horizon, a capture under way can give the whole light to the sun whose snapshot is held, and
   * a time-lapse draws the first sun alone.
   */
  it('never lights open ground outdoors darker than full night, however the suns are split and aimed', () => {
    const minutes = (from: number, to: number): number[] => Array.from({ length: (to - from) * 60 + 1 }, (_, minute) => at(from) + minute * 60);
    const instants = [at(6) - 48, at(6) + 48, at(20) - 48, at(20) + 48];
    const swept = settledAt(at(17));
    for (const seconds of [...minutes(17, 21), ...minutes(4, 9), ...instants]) {
      // Settled as `settledAt` settles, its frames running the clock on to `seconds`.
      swept.scene.setClock(seconds - SETTLING_SECONDS);
      for (let settling = 0; settling < SETTLING_FRAMES; settling += 1) {
        swept.frame(1000 / 60);
        expectNoDarkerThanNight(swept.scene);
      }
    }

    // Settled at 06:01:35.8, the next frame passes the 06:01:36 tick and captures a part of its next snapshot.
    // A frame just short of a span later finds both suns lighting the ground from where the sun stands at
    // 06:03:12.1, whatever snapshots they hold.
    const delayed = settledAt(at(6) + 95.8 - SETTLING_SECONDS);
    delayed.frame(400 / 24);
    expectNoDarkerThanNight(delayed.scene);
    delayed.frame(3995.8);
    const { direction } = sunState(hourOfDay(at(6) + 192.1), undefined);
    for (const sun of sunLights(delayed.scene))
      expect(drawnDirection(sun).distanceTo(new THREE.Vector3(direction.x, direction.y, direction.z))).toBeLessThan(1e-6);
    expectNoDarkerThanNight(delayed.scene);

    // A time-lapse frame outrunning the snapshots draws the sinking sun alone, at 19:59:12 as it is drawn.
    const lapse = settledAt(at(19.5));
    for (const shot of [at(20) - 48 - 1 / 6 - 6750 / 144, at(20) - 48 - 1 / 6]) {
      lapse.scene.setClock(shot);
      lapse.frame(1000 / 144);
    }
    expect(captured(lapse.renderer).at(-1)).toBe(WHOLE);
    expect(sunLights(lapse.scene)[1]!.intensity).toBe(0);
    expectNoDarkerThanNight(lapse.scene);
  });

  /** At 07:00 and 19:00 the low sun and the twilight sky already light open ground above full night (about 1.45 against 0.804). */
  it('leaves the fill at its own where the suns as drawn already light open ground above full night', () => {
    for (const hour of [7, 19]) {
      const { scene } = settledAt(at(hour));
      expect(groundLight(scene)).toBeGreaterThan(NIGHT_GROUND_LIGHT);
      expect(hemisphere(scene).intensity).toBeCloseTo(sunState(hourOfDay(at(hour) + SETTLING_SECONDS), undefined).hemisphereIntensity, 9);
    }
  });

  it("keeps a room's fill at its own, however dim", () => {
    const scene = clockedScene(() => 0);
    scene.addSector(interiorSector('EdariaInn', { brightness: 20 }));
    scene.setClock(at(20));
    scene.tick(0.016);
    scene.drawSunSnapshots(recordingRenderer());

    expect(groundLight(scene)).toBeLessThan(NIGHT_GROUND_LIGHT);
    expect(hemisphere(scene).intensity).toBe(sunState(20, 20).hemisphereIntensity);
  });

  /** One sky-and-ground fill keyed to the clock, beside the sun and the rooms' fixed pool and door light. The backdrop is the scene's background rather than a mesh. */
  it('fills with the hemisphere and paints the backdrop by the clock', () => {
    let wallMs = 0;
    const scene = clockedScene(() => wallMs);
    scene.addSector(sector());

    expect(lightTypes(scene)).toEqual(FIXED_LIGHTS);
    expect(scene.scene.children.some((child) => (child as THREE.Mesh).isMesh)).toBe(false);

    scene.setClock(at(12));
    const noon = (scene.scene.background as THREE.Color).clone();
    wallMs += 10 * 15 * 60 * 1000;
    scene.tick(0.016);
    expect(scene.scene.background).toEqual(linearColor(sunState(22, undefined).backdropColor));
    expect(scene.scene.background).not.toEqual(noon);
  });
});

describe('a clock on a placed model', () => {
  /** A tower with a clock on its front, toward +z, and one on its side, toward +x. Each hand is a mesh in a node, as a hand of two materials loads. */
  function clockTower(): THREE.Object3D {
    const tower = new THREE.Object3D();
    tower.add(new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1)));
    const faces = [
      { at: new THREE.Vector3(0, 3, 0.5), turned: 0 },
      { at: new THREE.Vector3(0.5, 3, 0), turned: Math.PI / 2 },
    ];
    for (const [index, { at, turned }] of faces.entries()) {
      for (const kind of ['HourHand', 'MinuteHand']) {
        const hand = new THREE.Group();
        hand.name = `${kind}${index + 1}`;
        hand.position.copy(at);
        hand.rotation.y = turned;
        const iron = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1, 0.02).translate(0, 0.5, 0));
        iron.name = `${hand.name}_1`;
        hand.add(iron);
        tower.add(hand);
      }
    }
    return tower;
  }

  const HANDS = ['HourHand1', 'MinuteHand1', 'HourHand2', 'MinuteHand2'];
  const land = sector({ placements: [placement('tower-1', 'box', { yaw: 90 })] });

  /** Which way a hand points in the world. */
  function pointing(scene: WorldScene, name: string): THREE.Vector3 {
    scene.scene.updateMatrixWorld();
    const iron = scene.placementNode('EdariaSquare', 'tower-1')!.getObjectByName(`${name}_1`)!;
    return new THREE.Vector3(0, 1, 0).applyMatrix4(iron.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(iron.matrixWorld));
  }

  function showHour(scene: WorldScene, hour: number): void {
    scene.setClock(hour * 3600);
    scene.tick(0.016);
  }

  /** The tower is turned a quarter, so its first face looks along +x and its second along -z. Seen from before them, right is -z and -x. */
  const RIGHT = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(-1, 0, 0)];

  function expectHands(scene: WorldScene, hour: { right: number; up: number }, minute: { right: number; up: number }): void {
    for (const [face, right] of RIGHT.entries()) {
      for (const [kind, shown] of Object.entries({ HourHand: hour, MinuteHand: minute })) {
        const points = pointing(scene, `${kind}${face + 1}`);
        const expected = right.clone().multiplyScalar(shown.right).setY(shown.up);
        expect(points.distanceTo(expected), `${kind}${face + 1}`).toBeLessThan(1e-3);
      }
    }
  }

  const clockScene = (assets: ModelAssets): WorldScene =>
    makeScene(
      assets,
      () => 0,
      undefined,
      undefined,
      () => 0,
    );

  it("shows the world's hour on every face, seen from before it, and its hands cast no shadow", () => {
    const scene = clockScene(stubModelAssets({ object: clockTower }));
    scene.addSector(land);
    showHour(scene, 3);
    expectHands(scene, { right: 1, up: 0 }, { right: 0, up: 1 });
    showHour(scene, 9.5);
    // Halfway from nine to ten, 285 degrees round from twelve.
    expectHands(scene, { right: -0.9659, up: 0.2588 }, { right: 0, up: -1 });

    const casting: string[] = [];
    scene.placementNode('EdariaSquare', 'tower-1')!.traverse((object) => {
      if (object.castShadow) casting.push(object.name);
    });
    expect(casting).toEqual(['']);
  });

  it('turns once its model comes, and no longer once its sector is gone', async () => {
    const assets = stubModelAssets();
    const scene = clockScene(assets);
    scene.addSector(land);
    assets.object = clockTower;
    await scene.prewarm();
    showHour(scene, 3);
    expectHands(scene, { right: 1, up: 0 }, { right: 0, up: 1 });

    const hands = HANDS.map((name) => scene.placementNode('EdariaSquare', 'tower-1')!.getObjectByName(name)!);
    const stood = hands.map(({ quaternion }) => quaternion.clone());
    scene.removeSector('EdariaSquare');
    showHour(scene, 9.5);
    expect(hands.map(({ quaternion }) => quaternion.clone())).toEqual(stood);
  });
});

describe("a boss's fight lights the room", () => {
  const boss = (overrides: Partial<ClientEntity> = {}): ClientEntity =>
    player({ id: 'monster:1', kind: 'monster', characterModelId: 'hive-queen', position: { x: 12, z: 10 }, ...overrides });
  /** The key light of a room of `brightness` at noon, the hour a scene with no clock shows. */
  const keyOf = (brightness: number | undefined): number => sunState(12, brightness).sunIntensity;
  /** Runs the scene on by `seconds`, a tenth of a second a frame. */
  const run = (scene: WorldScene, seconds: number): void => {
    for (let frame = 0; frame < Math.round(seconds * 10); frame += 1) scene.tick(0.1);
  };
  /** The Queen's cell at its own brightness, with the player and the boss standing in it. */
  const cell = (options: { reducedMotion?: boolean; kind?: string } = {}): WorldScene => {
    const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 1, options.reducedMotion ?? false);
    scene.addSector(interiorSector('QueensCell', { brightness: 55 }));
    scene.placeEntity(player());
    scene.placeEntity(boss({ characterModelId: options.kind ?? 'hive-queen' }));
    return scene;
  };

  it('rises over the rise as a boss fights the player, and holds while it does', () => {
    const scene = cell();
    scene.showFight(true);

    run(scene, BOSS_FIGHT_LIGHT.riseSeconds / 2);
    expect(sunIntensity(scene)).toBeGreaterThan(keyOf(55));
    expect(sunIntensity(scene)).toBeLessThan(keyOf(BOSS_FIGHT_LIGHT.brightness));

    run(scene, BOSS_FIGHT_LIGHT.riseSeconds / 2);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(BOSS_FIGHT_LIGHT.brightness), 12);
    expect(hemisphere(scene).intensity).toBeCloseTo(sunState(12, BOSS_FIGHT_LIGHT.brightness).hemisphereIntensity, 12);

    run(scene, 30);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(BOSS_FIGHT_LIGHT.brightness), 12);
  });

  it.each([
    ['the fight ends', (scene: WorldScene) => scene.showFight(false)],
    ['the boss is driven off', (scene: WorldScene) => scene.updateCondition('monster:1', 'fallen')],
  ])('eases back over the fall once %s', (_, end) => {
    const scene = cell();
    scene.showFight(true);
    run(scene, BOSS_FIGHT_LIGHT.riseSeconds);

    end(scene);
    run(scene, BOSS_FIGHT_LIGHT.fallSeconds / 2);
    expect(sunIntensity(scene)).toBeGreaterThan(keyOf(55));
    expect(sunIntensity(scene)).toBeLessThan(keyOf(BOSS_FIGHT_LIGHT.brightness));

    run(scene, BOSS_FIGHT_LIGHT.fallSeconds / 2);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(55), 12);
  });

  it('switches at once under reduced motion', () => {
    const scene = cell({ reducedMotion: true });

    scene.showFight(true);
    scene.tick(0.016);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(BOSS_FIGHT_LIGHT.brightness), 12);

    scene.showFight(false);
    scene.tick(0.016);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(55), 12);
  });

  it('shows a fight told before the reveal at once, and keeps the held space as it was until then', () => {
    const scene = makeScene();
    scene.addSector(interiorSector('HiveCombs', { brightness: 40 }));
    scene.placeEntity(player());

    scene.enterSpace(world('QueensCell'));
    scene.addSector(interiorSector('QueensCell', { brightness: 55 }));
    scene.placeEntity(boss());
    scene.showFight(true);
    run(scene, 0.5);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(40), 12);

    scene.placeEntity(player());
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(BOSS_FIGHT_LIGHT.brightness), 12);
  });

  it('starts the next room at its own light, its fight untold', () => {
    const scene = cell();
    scene.showFight(true);
    run(scene, BOSS_FIGHT_LIGHT.riseSeconds);

    scene.enterSpace(world('QueensCell'));
    scene.addSector(interiorSector('QueensCell', { brightness: 55 }));
    scene.placeEntity(boss());
    scene.placeEntity(player());
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(55), 12);

    run(scene, BOSS_FIGHT_LIGHT.riseSeconds);
    expect(sunIntensity(scene)).toBeCloseTo(keyOf(55), 12);
  });

  it('changes nothing in a room with no boss standing, nor outdoors', () => {
    const lair = cell({ kind: 'skeleton-minion' });
    lair.showFight(true);
    run(lair, BOSS_FIGHT_LIGHT.riseSeconds);
    expect(sunIntensity(lair)).toBeCloseTo(keyOf(55), 12);

    const outdoors = makeScene();
    outdoors.addSector(sector());
    outdoors.placeEntity(player());
    outdoors.placeEntity(boss());
    outdoors.showFight(true);
    run(outdoors, BOSS_FIGHT_LIGHT.riseSeconds);
    expect(sunIntensity(outdoors)).toBeCloseTo(keyOf(undefined), 12);
    expect(hemisphere(outdoors).intensity).toBeCloseTo(sunState(12, undefined).hemisphereIntensity, 12);
  });
});

function lightTypes(scene: WorldScene): string[] {
  return scene.scene.children
    .filter((child) => (child as THREE.Light).isLight)
    .map((light) => light.type)
    .sort();
}

describe('prop lights', () => {
  const prop = (stem: string) => ({ stem, expectedClips: [] });
  /** A candle, a lamp, a torch, a dais lit from the ceiling, and a threshold whose door opens into the room it stands in. */
  const registry = parseModelRegistry({
    characterModels: [{ id: 'hero', model: { stem: 'Hero', expectedClips: ['Idle'] } }],
    peoples: PEOPLES.map((people) => ({ people, model: 'hero', scale: [1, 1, 1] })),
    objectModels: [
      { id: 'candle', model: prop('Candle'), footprint: { width: 0.2, depth: 0.2 }, solidity: 'aloft', light: { x: 0.05, y: 0.4, z: 0, kind: 'candle' } },
      { id: 'lamp', model: prop('Lamp'), footprint: { width: 0.4, depth: 0.4 }, solidity: 'aloft', light: { x: 0, y: 0.9, z: 0, kind: 'lamp' } },
      { id: 'torch', model: prop('Torch'), footprint: { width: 0.2, depth: 0.3 }, solidity: 'aloft', light: { x: 0, y: 0.4, z: 0.1, kind: 'torch' } },
      { id: 'dais', model: prop('Dais'), footprint: { width: 3, depth: 3 }, solidity: 'aloft', light: { x: 0, y: 3, z: 0, kind: 'skylight' } },
      {
        id: 'hatch',
        model: prop('Hatch'),
        footprint: { width: 1, depth: 1 },
        solidity: 'aloft',
        light: { x: 0, y: 2, z: 0, kind: 'daylight', color: '#9ccdeb', intensity: 8, distance: 4, night: 0.25 },
      },
      {
        id: 'beam',
        model: prop('Beam'),
        footprint: { width: 1, depth: 1 },
        solidity: 'aloft',
        light: { x: 0, y: 2.8, z: 0, kind: 'daylight', color: '#fff0d2', intensity: 9, distance: 4.6, night: 0 },
        byDay: true,
      },
      {
        id: 'threshold',
        model: prop('Threshold'),
        footprint: { width: 2.28, depth: 0.24 },
        solidity: 'flat',
        doors: [{ id: 'main', x: 0, z: -0.12, facing: 180, width: 2 }],
      },
    ],
  });

  function litScene(options: { assets?: ModelAssets; now?: () => number; wallNow?: () => number; reducedMotion?: boolean } = {}): WorldScene {
    const { assets = stubModelAssets(), now, wallNow, reducedMotion = false } = options;
    return new WorldScene(assets, registry, 1, reducedMotion, now, undefined, undefined, wallNow);
  }

  /** A scene at an hour of the day that does not pass. */
  function sceneAt(hour: number, options: Omit<Parameters<typeof litScene>[0] & object, 'wallNow'> = {}): WorldScene {
    const scene = litScene({ ...options, wallNow: () => 0 });
    scene.setClock(hour * 3600);
    return scene;
  }

  /** A 10 m room lit by a candle, a lamp, and a torch, whose door gap is on the south wall at x 5. */
  function room(name: string, overrides: Partial<SectorView> = {}): SectorView {
    return interiorSector(name, {
      placements: [
        placement('candle-1', 'candle', { x: 2, z: 2 }),
        placement('lamp-1', 'lamp', { x: 5, z: 3 }),
        placement('torch-1', 'torch', { x: 8, z: 0.15 }),
        placement('door-1', 'threshold', { x: 5, z: 10.12 }),
      ],
      doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'EdariaSquare', door: 'to-room' } }],
      ...overrides,
    });
  }

  function pool(scene: WorldScene): THREE.PointLight[] {
    return scene.scene.children.filter((child): child is THREE.PointLight => (child as THREE.PointLight).isPointLight === true);
  }

  function lit(scene: WorldScene): THREE.PointLight[] {
    return pool(scene).filter((light) => light.intensity > 0);
  }

  function spill(scene: WorldScene): THREE.SpotLight {
    return scene.scene.getObjectByProperty('isSpotLight', true) as THREE.SpotLight;
  }

  function halos(scene: WorldScene): THREE.Sprite[] {
    const found: THREE.Sprite[] = [];
    scene.scene.traverse((object) => {
      if ((object as THREE.Sprite).isSprite) found.push(object as THREE.Sprite);
    });
    return found;
  }

  it('keeps the same lights outdoors and in every room', () => {
    const scene = litScene();
    scene.addSector(sector({ placements: [placement('candle-1', 'candle')] }));
    expect(lightTypes(scene)).toEqual(FIXED_LIGHTS);
    for (const name of ['EdariaInn', 'EdariaShop']) {
      scene.enterSpace(world(name));
      scene.addSector(room(name));
      scene.placeEntity(player({ position: { x: 5, z: 5 } }));
      expect(lightTypes(scene)).toEqual(FIXED_LIGHTS);
    }
  });

  it('lights every flame of a room and draws its halo', () => {
    const inside = litScene({ reducedMotion: true });
    inside.addSector(room('EdariaInn'));
    expect(halos(inside)).toHaveLength(3);
    expect(lit(inside).map((light) => light.intensity)).toEqual([
      PROP_LIGHT_PRESETS.candle.intensity,
      PROP_LIGHT_PRESETS.lamp.intensity,
      PROP_LIGHT_PRESETS.torch.intensity,
    ]);
    const lamp = inside.placementNode('EdariaInn', 'lamp-1')!;
    expect(lit(inside).some((light) => light.position.distanceTo(lamp.localToWorld(new THREE.Vector3(0, 0.9, 0))) < 1e-9)).toBe(true);
  });

  it('lights a room under the open sky as the outdoors at every hour, its flames by night alone, and no door of it', () => {
    const shownAt = (hour: number, view: SectorView, doors: readonly string[]) => {
      const scene = sceneAt(hour, { reducedMotion: true });
      scene.addSector(view, doors);
      scene.tick(0.016);
      return {
        sun: sunIntensity(scene),
        from: sunDirection(scene).toArray(),
        fill: hemisphere(scene).intensity,
        backdrop: (scene.scene.background as THREE.Color).getHex(),
        look: (scene.scene.fog as THREE.Fog).far,
        flames: lit(scene).map((light) => [light.intensity, light.distance]),
        halos: halos(scene).map((halo) => halo.visible),
        spill: spill(scene).intensity,
      };
    };
    const arena = room('EdariaArena', { sky: true });
    delete arena.brightness;
    const { placements } = arena;
    for (const hour of [12, 19, 23]) {
      const open = shownAt(hour, arena, ['exit']);
      expect(open).toEqual(shownAt(hour, sector({ placements }), []));
      expect([open.flames.length, open.spill]).toEqual([hour === 12 ? 0 : 3, 0]);
    }
  });

  it('lights a flame outdoors at night, its halo hung toward the camera, and neither by day', () => {
    const scene = sceneAt(23, { reducedMotion: true });
    scene.addSector(sector({ placements: [placement('lamp-1', 'lamp', { x: 4, z: 6, yaw: 90 })] }));
    const [halo] = halos(scene);
    /** The light and the width of the halo of an hour. */
    const shownAt = (hour: number): { intensities: number[]; halo: number } => {
      scene.setClock(hour * 3600);
      scene.tick(0.016);
      return { intensities: lit(scene).map((light) => light.intensity), halo: halo!.visible ? halo!.scale.x : 0 };
    };

    const night = shownAt(23);
    expect(night.intensities).toEqual([expect.closeTo(1.6 * 4.6, 9)]);
    expect(night.halo).toBeCloseTo(0.4 * 3.4, 9);
    const [light] = lit(scene);
    expect(light!.color.getHex()).toBe(0xffc88c);
    expect(light!.distance).toBeCloseTo(4.2 * 1.8, 9);
    // 0.22 m from the flame, 0.9 m over the lamp's foot, up the camera's 45 degrees and round its 35.
    const [across, turn] = [0.22 * Math.SQRT1_2, (35 * Math.PI) / 180];
    const hung = new THREE.Vector3(4 + across * Math.sin(turn), 0.9 + across, 6 + across * Math.cos(turn));
    expect(halo!.getWorldPosition(new THREE.Vector3()).distanceTo(hung)).toBeLessThan(1e-9);
    expect(light!.position.distanceTo(hung)).toBeLessThan(1e-9);

    expect(shownAt(12)).toEqual({ intensities: [], halo: 0 });
    // Halfway through lighting them, at 18:36.
    const dusk = shownAt(18.6);
    expect(dusk.intensities).toEqual([expect.closeTo((1.6 * 4.6) / 2, 9)]);
    expect(dusk.halo).toBeCloseTo((0.4 * 3.4) / 2, 9);
  });

  it('has every flame outdoors glow, and lights the eight nearest the focus alone', () => {
    const scene = sceneAt(23, { reducedMotion: true });
    // A row a meter apart, whose first is the focus: the ninth stands 8 m off, and the lights come up over the 3 m short of it.
    scene.addSector(sector({ placements: Array.from({ length: 12 }, (_, index) => placement(`candle-${index}`, 'candle', { x: index, z: 0 })) }));
    scene.frameShot({ x: 0, z: 0 }, 7);
    scene.tick(0.016);
    expect(halos(scene).filter((halo) => halo.visible)).toHaveLength(12);
    const lights = lit(scene);
    expect(lights).toHaveLength(8);
    const whole = 1.3 * OUTDOOR_FLAME.intensity;
    expect(lights.slice(0, 5).map((light) => light.intensity)).toEqual(Array(5).fill(expect.closeTo(whole, 9)));
    for (const light of lights.slice(5)) expect(light.intensity).toBeLessThan(whole);
  });

  it('flickers two flames outdoors out of step, each on the beat it had before more sectors came', () => {
    const lamps = sector({ placements: [placement('lamp-1', 'lamp', { x: 4 }), placement('lamp-2', 'lamp', { x: 8 })] });
    const burning = (more: SectorView[]): number[][] => {
      const scene = sceneAt(23);
      scene.addSector(lamps);
      for (const each of more) scene.addSector(each);
      return [0.1, 0.1, 0.1].map((dt) => {
        scene.tick(dt);
        return halos(scene)
          .slice(0, 2)
          .map((halo) => halo.scale.x);
      });
    };
    const alone = burning([]);
    for (const [first, second] of alone) expect(first).not.toBeCloseTo(second!, 3);
    expect(burning([outdoorSector('NorthMeadow', { x: 0, z: -20 }, { placements: [placement('lamp-1', 'lamp')] })])).toEqual(alone);
  });

  it('lights a flame outdoors in the tick that builds it, once however often its sector is added, and no more once it leaves', () => {
    const box = [{ geometry: new THREE.BoxGeometry(0.4, 1, 0.4), material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4() }];
    const clock = { ms: 0 };
    // Each build takes the frame's whole share, so a tick builds one.
    const assets: ModelAssets = {
      ...stubModelAssets(),
      object: () => {
        clock.ms += SECTOR_BUDGET_MS;
        return undefined;
      },
      prototypeMeshes: () => box,
    };
    const scene = sceneAt(23, { assets, now: () => clock.ms, reducedMotion: true });
    scene.spreadSectors = true;
    scene.placeEntity(player({ position: { x: 10, z: 10 } }));
    const lamps = Array.from({ length: 3 }, (_, index) => placement(`lamp-${index}`, 'lamp', { x: 1, z: 6 + index * 3 }));
    const far = outdoorSector('FarMeadow', { x: 30, z: 0 }, { placements: lamps });
    scene.addSector(far);
    const counts = [0, 1, 2, 3].map(() => {
      scene.tick(0.016);
      return [lit(scene).length, halos(scene).filter((halo) => halo.visible).length];
    });
    expect(counts).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [3, 3],
    ]);

    scene.addSector(far);
    scene.tick(0.016);
    expect(lit(scene)).toHaveLength(3);
    scene.removeSector('FarMeadow');
    expect(lit(scene)).toEqual([]);
  });

  /** A halo draws with the program of the other sprites, a laugh's marks and Challenge's, which the prewarm compiles and keeps. */
  it('draws a halo with a program the prewarm compiled, so dusk compiles nothing', async () => {
    const scene = sceneAt(23);
    const { renderer, uncompiled, unheld } = recordingCompiler();
    await scene.prewarm(renderer);
    scene.addSector(sector({ placements: [placement('lamp-1', 'lamp')] }));
    scene.tick(0.016);
    const halo = halos(scene).find((sprite) => sprite.parent === scene.placementNode('EdariaSquare', 'lamp-1'));
    expect(uncompiled(halo!)).toEqual([]);
    expect(unheld(programVariants(halo!))).toEqual([]);
  });

  it('flickers its flames, and holds them steady for reduced motion', () => {
    const intensities = (reducedMotion: boolean): number[] => {
      const scene = litScene({ reducedMotion });
      scene.addSector(room('EdariaInn'));
      return [0.2, 0.2, 0.2].map((dt) => {
        scene.tick(dt);
        return lit(scene)[0]!.intensity;
      });
    };
    expect(new Set(intensities(false)).size).toBe(3);
    expect(intensities(true)).toEqual(Array<number>(3).fill(PROP_LIGHT_PRESETS.candle.intensity));
  });

  it('flickers each flame on a beat of its own', () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn', { placements: [placement('candle-1', 'candle', { x: 2, z: 5 }), placement('candle-2', 'candle', { x: 2, z: 5 })] }));
    scene.tick(0.2);
    const [first, second] = lit(scene).map((light) => light.intensity);
    expect(first).not.toBe(second);
  });

  it('has flames past the pool share its lights, every one of them drawing its halo and lighting the room', () => {
    const scene = litScene({ reducedMotion: true });
    const candles = Array.from({ length: 12 }, (_, index) => placement(`candle-${index}`, 'candle', { x: 1 + (index % 6) * 1.5, z: index < 6 ? 2 : 2.5 }));
    scene.addSector(room('EdariaInn', { placements: candles }));
    expect(halos(scene)).toHaveLength(12);
    expect(lit(scene)).toHaveLength(8);
    expect(lit(scene).reduce((sum, light) => sum + light.intensity, 0)).toBeCloseTo(12 * PROP_LIGHT_PRESETS.candle.intensity);
  });

  it('lights a skylight from the ceiling, steady and with no halo, and has the flames share the rest of the pool', () => {
    const scene = litScene();
    const candles = Array.from({ length: 8 }, (_, index) => placement(`candle-${index}`, 'candle', { x: 1 + index, z: 1 }));
    scene.addSector(room('EdariaInn', { placements: [...candles, placement('dais-1', 'dais', { x: 5, z: 6 })] }));
    expect(halos(scene)).toHaveLength(8);
    const skylit = (): THREE.PointLight[] => lit(scene).filter((light) => light.position.equals(new THREE.Vector3(5, 3, 6)));
    for (const dt of [0.2, 0.2, 0.2]) {
      scene.tick(dt);
      expect(lit(scene)).toHaveLength(8);
      expect(skylit()).toHaveLength(1);
      expect(skylit()[0]!.intensity).toBe(SKYLIGHT.intensity);
      expect(skylit()[0]!.color.getHex()).toBe(SKYLIGHT.color);
      expect(skylit()[0]!.distance).toBe(SKYLIGHT.distance);
    }
    const flames = lit(scene).filter((light) => !skylit().includes(light));
    expect(flames.every((light) => light.color.getHex() === PROP_LIGHT_COLOR && light.decay === PROP_LIGHT_DECAY)).toBe(true);

    const outdoors = sceneAt(23);
    outdoors.addSector(sector({ placements: [placement('dais-1', 'dais', { x: 5, z: 6 })] }));
    outdoors.tick(0.016);
    expect(lit(outdoors)).toEqual([]);
  });

  it('lights a window by the hour: whole by day, its share of it at night, cooler and steady', () => {
    const shining = (hour: number): THREE.PointLight => {
      const scene = sceneAt(hour);
      scene.addSector(room('EdariaInn', { placements: [placement('hatch-1', 'hatch', { x: 5, z: 6 }), placement('candle-1', 'candle')] }));
      scene.tick(0.2);
      return lit(scene).find((light) => light.position.equals(new THREE.Vector3(5, 2, 6)))!;
    };
    const [noon, dusk, night] = [shining(12), shining(18.6), shining(23)];
    expect([noon.intensity, noon.distance, noon.color.getHex()]).toEqual([8, 4, 0x9ccdeb]);
    expect(night.intensity).toBe(2);
    expect(night.color.getHex()).not.toBe(0x9ccdeb);
    expect(dusk.intensity).toBeGreaterThan(night.intensity);
    expect(dusk.intensity).toBeLessThan(noon.intensity);

    const outdoors = sceneAt(12);
    outdoors.addSector(sector({ placements: [placement('hatch-1', 'hatch', { x: 5, z: 6 })] }));
    outdoors.tick(0.016);
    expect(lit(outdoors)).toEqual([]);
  });

  it('draws a model of the daylight itself while the day lasts and not at night, and dims a daylit surface with it', () => {
    const material = new THREE.MeshStandardMaterial({ name: 'HatchDaylight', emissive: 0xffffff, emissiveIntensity: 1, opacity: 1, transparent: true });
    const assets = stubModelAssets({ object: (id) => (id === 'hatch' ? new THREE.Mesh(new THREE.PlaneGeometry(), material) : new THREE.Object3D()) });
    const at = (hour: number): { beam: boolean; glow: number; opacity: number } => {
      const scene = sceneAt(hour, { assets });
      scene.addSector(room('EdariaInn', { placements: [placement('hatch-1', 'hatch', { x: 5, z: 6 }), placement('beam-1', 'beam', { x: 3, z: 3 })] }));
      scene.tick(0.016);
      return { beam: scene.placementNode('EdariaInn', 'beam-1')!.visible, glow: material.emissiveIntensity, opacity: material.opacity };
    };
    expect(at(12)).toEqual({ beam: true, glow: 1, opacity: 1 });
    expect(at(23)).toEqual({ beam: false, glow: 0.6, opacity: 0.7 });
  });

  it("gives the flames of a room the flames' own light where a skylight lit the last one", () => {
    const scene = litScene({ reducedMotion: true });
    scene.enterSpace(world('QueensCell'));
    scene.addSector(room('QueensCell', { placements: [placement('dais-1', 'dais', { x: 5, z: 6 }), placement('candle-1', 'candle')] }));
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    scene.enterSpace(world('EdariaInn'));
    scene.addSector(room('EdariaInn'));
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    scene.tick(0.016);
    expect(lit(scene)).toHaveLength(3);
    for (const light of lit(scene)) {
      expect(light.color.getHex()).toBe(PROP_LIGHT_COLOR);
      expect(light.decay).toBe(PROP_LIGHT_DECAY);
      expect(light.distance).toBe(PROP_LIGHT_DISTANCE);
    }
  });

  it('keeps the halo of a placement drawn as a placeholder once its model resolves', async () => {
    const assets = stubModelAssets();
    const scene = litScene({ assets });
    scene.addSector(room('EdariaInn'));
    const halo = halos(scene).find((sprite) => sprite.parent === scene.placementNode('EdariaInn', 'lamp-1'))!;

    const warm = resolvingAssets();
    assets.object = (id) => warm.object(id);
    await scene.prewarm();

    expect(scene._placeholderObjectCount()).toBe(0);
    expect(halo.parent).toBe(scene.placementNode('EdariaInn', 'lamp-1'));
  });

  it.each(['thing', 'sight'])('takes a press on a lamp that is a %s by its body, not by its halo alone, however late its model came', async (kind) => {
    const pressed = async (late: boolean): Promise<unknown[]> => {
      const assets = stubModelAssets();
      const warm = resolvingAssets();
      const load = (): void => void (assets.object = (id) => warm.object(id));
      if (!late) load();
      const scene = litScene({ assets });
      const id = 'thing:EdariaSquare/lamp';
      const lamp =
        kind === 'thing'
          ? { things: [{ id: 'lamp', placement: 'lamp-1', group: 'lamps', verb: 'light', doneModelId: 'candle' } as const] }
          : { sights: [{ id: 'lamp', placement: 'lamp-1', title: 'Lamp', line: 'It burns.' }] };
      const lampSector = sector({ placements: [placement('lamp-1', 'lamp', { x: 10, z: 10 })], ...lamp });
      const entered = new ClientWorld('outdoors', registry);
      scene.enterSpace(entered);
      entered.addSector(lampSector);
      scene.addSector(lampSector);
      scene.showThings(new Map([[id, 'open']]));
      scene.placeEntity(player({ position: { x: 14, z: 14 } }));
      load();
      await scene.prewarm();
      scene.tick(0.01);
      scene.camera.updateMatrixWorld();
      // The model is a box 1 m wide about its placement's foot, its near corner well below the halo at 0.9 m.
      return [new THREE.Vector3(10.45, 0, 10.45), new THREE.Vector3(12, 0, 12)].map((at) => {
        const { x, y } = at.project(scene.camera);
        return scene.pressTargetAt(x, y)?.kind;
      });
    };
    expect([await pressed(false), await pressed(true)]).toEqual([
      [kind, 'ground'],
      [kind, 'ground'],
    ]);
  });

  it("takes a moved lamp's halo along, and its pool on the next tick", () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn'));
    const lamp = scene.placementNode('EdariaInn', 'lamp-1')!;
    const halo = halos(scene).find((sprite) => sprite.parent === lamp)!;

    lamp.position.set(7, 0, 6);
    expect(halo.getWorldPosition(new THREE.Vector3())).toEqual(new THREE.Vector3(7, 0.9, 6));
    scene.tick(0.016);
    expect(lit(scene).some((light) => light.position.equals(new THREE.Vector3(7, 0.9, 6)))).toBe(true);
  });

  it('draws every halo with one material, which leaving a room for another does not free', () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn'));
    const material = halos(scene)[0]!.material;
    const dispose = vi.spyOn(material, 'dispose');
    expect(new Set(halos(scene).map((halo) => halo.material))).toEqual(new Set([material]));

    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    scene.enterSpace(world());
    scene.addSector(sector());
    scene.placeEntity(player());
    scene.enterSpace(world('EdariaShop'));
    scene.addSector(room('EdariaShop'));
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));

    expect(dispose).not.toHaveBeenCalled();
    expect(halos(scene).every((halo) => halo.material === material)).toBe(true);
  });

  it('lets the light of the hour in through the door, and draws its shadow only in a room', () => {
    const scene = litScene({ wallNow: () => 0 });
    // A door outdoors resolves as well as a room's, and still lets no light in, whatever it is said to open to.
    scene.addSector(
      sector({
        placements: [placement('door-1', 'threshold', { x: 5, z: 10 })],
        doors: [{ id: 'to-room', placement: 'door-1', anchor: 'main', target: { sector: 'EdariaInn', door: 'exit' } }],
      }),
      ['to-room'],
    );
    scene.setClock(12 * 3600);
    expect(spill(scene).intensity).toBe(0);
    expect(spill(scene).shadow.autoUpdate).toBe(false);
    // Drawn once all the same, so every lit material has its map to bind. Without it a scene opening outdoors draws nothing lit.
    expect(spill(scene).shadow.needsUpdate).toBe(true);

    scene.enterSpace(world('EdariaInn'));
    scene.addSector(room('EdariaInn'), ['exit']);
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    expect(spill(scene).intensity).toBe(doorLightState(12).intensity);
    expect(spill(scene).color).toEqual(linearColor(doorLightState(12).color));
    expect(spill(scene).shadow.autoUpdate).toBe(true);
    // Lifted off the surfaces it grazes, so they do not self-shadow into stripes.
    expect(spill(scene).shadow.normalBias).toBeGreaterThan(0);
    // From outside the gap and up, down onto the floor inside it.
    expect(spill(scene).position).toEqual(new THREE.Vector3(5, 2.6, 12.4));
    expect(spill(scene).target.position).toEqual(new THREE.Vector3(5, 0, 8.4));

    scene.setClock(0);
    expect(spill(scene).intensity).toBe(doorLightState(0).intensity);
  });

  it('aims the light through a door on the east wall west into the room', () => {
    const scene = litScene();
    scene.addSector(
      room('EdariaInn', {
        placements: [placement('door-1', 'threshold', { x: 10.12, z: 5, yaw: 90 })],
      }),
      ['exit'],
    );
    const { position, target } = spill(scene);
    expect([position.x, position.y, position.z]).toEqual([expect.closeTo(12.4, 9), 2.6, expect.closeTo(5, 9)]);
    expect([target.position.x, target.position.y, target.position.z]).toEqual([expect.closeTo(8.4, 9), 0, expect.closeTo(5, 9)]);
  });

  it('leaves the door dark in a room with no door that resolves, whatever room came before', () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn'), ['exit']);
    expect(spill(scene).intensity).toBeGreaterThan(0);

    scene.removeSector('EdariaInn');
    scene.addSector(room('EdariaInn', { doors: [] }));
    expect(spill(scene).intensity).toBe(0);
    expect(spill(scene).shadow.autoUpdate).toBe(false);

    scene.addSector(room('EdariaInn', { doors: [{ id: 'exit', placement: 'door-1', anchor: 'side', target: { sector: 'EdariaSquare', door: 'to-room' } }] }), [
      'exit',
    ]);
    expect(spill(scene).intensity).toBe(0);
  });

  it('lets no light of the hour into a room whose doors all lead to other rooms', () => {
    const scene = litScene({ wallNow: () => 0 });
    scene.setClock(12 * 3600);
    scene.addSector(room('Chamber', { doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'Crypt', door: 'to-chamber' } }] }));

    expect(spill(scene).intensity).toBe(0);
    expect(spill(scene).shadow.autoUpdate).toBe(false);
    // Its flames still light it.
    expect(lit(scene)).toHaveLength(3);
  });

  it('lets the light in through the first door that opens to the outdoors, past one to another room', () => {
    const scene = litScene();
    scene.addSector(
      room('Crypt', {
        placements: [...room('Crypt').placements, placement('door-2', 'threshold', { x: 10.12, z: 5, yaw: 90 })],
        doors: [
          { id: 'to-chamber', placement: 'door-1', anchor: 'main', target: { sector: 'Chamber', door: 'exit' } },
          { id: 'exit', placement: 'door-2', anchor: 'main', target: { sector: 'Graveyard', door: 'to-crypt' } },
        ],
      }),
      ['exit'],
    );

    expect(spill(scene).intensity).toBeGreaterThan(0);
    // Through the east wall's door, west into the room, not the south wall's.
    const { position } = spill(scene);
    expect([position.x, position.z]).toEqual([expect.closeTo(12.4, 9), expect.closeTo(5, 9)]);
  });

  it('lights a room drawn with no swap at once, and puts every light out when the splash comes back', () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn'));
    expect(lit(scene)).toHaveLength(3);

    scene.showSplash();
    expect(lit(scene)).toEqual([]);
    expect(spill(scene).intensity).toBe(0);
    scene.addSector(sector());
    scene.tick(0.016);
    expect(lit(scene)).toEqual([]);
  });

  it("keeps the held room's flames lit until the reveal, and lights the next room's with it", () => {
    const scene = litScene();
    scene.addSector(room('EdariaInn', { placements: room('EdariaInn').placements.filter((each) => each.id === 'candle-1' || each.id === 'door-1') }));
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    expect(lit(scene)).toHaveLength(1);

    scene.enterSpace(world('EdariaShop'));
    scene.addSector(room('EdariaShop'));
    scene.tick(0.016);
    expect(lit(scene)).toHaveLength(1);

    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    expect(lit(scene)).toHaveLength(3);
  });

  it("keeps the held room's light as it is until the reveal, whichever of the two rooms a body carrying its own stands in", () => {
    const candlelit = (name: string): SectorView =>
      room(name, { placements: room(name).placements.filter((each) => each.id === 'candle-1' || each.id === 'door-1') });
    const bossOf = (scene: WorldScene): void =>
      scene.placeEntity(player({ id: 'monster:1', kind: 'monster', people: undefined, characterModelId: 'sunmane', position: { x: 6, z: 6 } }));
    const shining = (scene: WorldScene): number[][] => lit(scene).map((light) => [...light.position.toArray(), light.color.getHex(), light.distance]);
    for (const carriesHere of [true, false]) {
      const scene = litScene({ reducedMotion: true });
      scene.addSector(candlelit('EdariaInn'));
      scene.placeEntity(player({ position: { x: 5, z: 5 } }));
      if (carriesHere) bossOf(scene);
      scene.tick(0.016);
      const held = shining(scene);
      expect(held).toHaveLength(carriesHere ? 2 : 1);

      scene.enterSpace(world('EdariaShop'));
      scene.tick(0.016);
      expect(shining(scene)).toEqual(held);
      scene.addSector(room('EdariaShop'));
      if (!carriesHere) bossOf(scene);
      scene.tick(0.016);
      expect(shining(scene)).toEqual(held);

      scene.placeEntity(player({ position: { x: 5, z: 5 } }));
      expect(shining(scene)).toHaveLength(carriesHere ? 3 : 4);
    }
  });
});

describe('ground height', () => {
  const ON_DAIS = { x: 5, z: 5 };
  const ON_FLOOR = { x: 12, z: 12 };

  it('stands a placed entity on the ground under it at once', () => {
    const scene = sceneWithGround();

    scene.placeEntity(player({ position: ON_DAIS }));

    expect(scene._positionFor('self')).toEqual({ x: 5, y: 0.2, z: 5 });
  });

  it('eases a step up over the following frames and lands exactly on it', () => {
    const scene = sceneWithGround();
    scene.placeEntity(player({ position: ON_FLOOR }));

    scene.updatePosition('self', ON_DAIS, 0, undefined);
    // The simulation is already on the step; the rendered height has not moved yet.
    expect(scene._positionFor('self')).toEqual({ x: 5, y: 0, z: 5 });

    scene.tick(0.016);
    const first = scene._positionFor('self')!.y;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);

    for (let frame = 0; frame < 60; frame += 1) scene.tick(0.016);
    expect(scene._positionFor('self')!.y).toBe(0.2);
  });

  it('eases a step down the same way', () => {
    const scene = sceneWithGround();
    scene.placeEntity(player({ position: ON_DAIS }));

    scene.updatePosition('self', ON_FLOOR, 0, undefined);
    scene.tick(0.016);

    expect(scene._positionFor('self')!.y).toBeGreaterThan(0);
    expect(scene._positionFor('self')!.y).toBeLessThan(0.2);
  });

  it('keeps the camera on the rendered height of the player', () => {
    const scene = sceneWithGround();
    scene.placeEntity(player({ position: ON_FLOOR }));
    scene.updatePosition('self', ON_DAIS, 0, undefined);

    scene.tick(0.016);
    expect(cameraFocus(scene).y).toBeCloseTo(scene._positionFor('self')!.y, 12);
    expect(cameraFocus(scene).y).toBeGreaterThan(0);

    for (let frame = 0; frame < 60; frame += 1) scene.tick(0.016);
    expect(cameraFocus(scene).y).toBeCloseTo(0.2, 12);
  });

  it('keeps everything on the floor when it has no ground to read', () => {
    const scene = makeScene();
    scene.addSector(daisSector);

    scene.placeEntity(player({ position: ON_DAIS }));
    scene.tick(0.016);

    expect(scene._positionFor('self')!.y).toBe(0);
  });

  /** The client's collision is rebuilt whenever a sector arrives, so the scene reads it afresh rather than keeping the one it was handed. */
  it('reads the entered world as its sectors arrive', () => {
    const scene = makeScene();
    const entered = world();
    scene.enterSpace(entered);

    entered.addSector(daisSector);
    scene.placeEntity(player({ position: ON_DAIS }));

    expect(scene._positionFor('self')!.y).toBe(0.2);
  });

  /**
   * One clamped frame and a ten-second frame must ease by exactly the same amount, which is only
   * true while the clamp is in place; and the entity is genuinely mid-step rather than both having
   * landed, which would make the equality hold trivially.
   */
  it('never advances more than the max delta in one frame', () => {
    const stalled = sceneWithGround();
    const clamped = sceneWithGround();
    for (const scene of [stalled, clamped]) {
      scene.placeEntity(player({ position: ON_FLOOR }));
      scene.updatePosition('self', ON_DAIS, 0, undefined);
    }

    stalled.tick(10);
    clamped.tick(MAX_TICK_DELTA);

    expect(stalled._positionFor('self')).toEqual(clamped._positionFor('self'));
    expect(clamped._positionFor('self')!.y).toBeGreaterThan(0);
    expect(clamped._positionFor('self')!.y).toBeLessThan(0.2);
  });
});

describe('the ground under a point of the viewport', () => {
  const FOCUS = { x: 10, z: 10 };

  /** A scene looking at `FOCUS` at the default scale over a world holding `view`. */
  function framed(view: SectorView): { scene: WorldScene; entered: ClientWorld } {
    const scene = makeScene();
    const entered = world();
    scene.enterSpace(entered);
    entered.addSector(view);
    scene.frameShot(FOCUS, ORTHO_RIG.defaultScale);
    return { scene, entered };
  }

  function viewportOf(scene: WorldScene, x: number, y: number, z: number): THREE.Vector3 {
    scene.camera.updateMatrixWorld();
    return new THREE.Vector3(x, y, z).project(scene.camera);
  }

  /** Where the camera's line through a point `height` up comes down on the floor. */
  function floorBehind(point: Point, height: number): Point {
    const toCamera = offsetDirection();
    return { x: point.x - (height * toCamera.x) / toCamera.y, z: point.z - (height * toCamera.z) / toCamera.y };
  }

  /** The hall's porch, 1.03 m up, runs x 11.42..12.42 and z 9.73..13.35. */
  const hallSector = sector({ placements: [placement('hall-1', 'hall', { x: 10, z: 10 })] });

  it('finds nothing before a space is entered', () => {
    expect(makeScene().groundPointAt(0, 0)).toBeUndefined();
  });

  it('meets flat ground where the frustum puts it', () => {
    const { scene } = framed(sector());
    const bounds = frustumBounds(ORTHO_RIG.defaultScale, 1);
    const pitch = (ORTHO_RIG.pitchDegrees * Math.PI) / 180;
    const yaw = (ORTHO_RIG.yawDegrees * Math.PI) / 180;

    const center = scene.groundPointAt(0, 0)!;
    expect(center.x).toBeCloseTo(FOCUS.x, 9);
    expect(center.z).toBeCloseTo(FOCUS.z, 9);
    expect(center.height).toBe(0);

    // Up the screen runs away from the camera, stretched over the floor by the pitch.
    const up = scene.groundPointAt(0, 0.5)!;
    const away = (0.5 * bounds.top) / Math.sin(pitch);
    expect(up.x).toBeCloseTo(FOCUS.x - away * Math.sin(yaw), 9);
    expect(up.z).toBeCloseTo(FOCUS.z - away * Math.cos(yaw), 9);

    const right = scene.groundPointAt(0.5, 0)!;
    const across = 0.5 * bounds.right;
    expect(right.x).toBeCloseTo(FOCUS.x + across * Math.cos(yaw), 9);
    expect(right.z).toBeCloseTo(FOCUS.z - across * Math.sin(yaw), 9);
  });

  it('meets the top of a raised tread by its far edge, where the floor on the same line lies a meter beyond it', () => {
    const { scene, entered } = framed(hallSector);
    const onPorch = { x: 11.9, z: 9.8 };
    const drawn = viewportOf(scene, onPorch.x, 1.03, onPorch.z);

    const picked = scene.groundPointAt(drawn.x, drawn.y)!;

    expect(picked.x).toBeCloseTo(onPorch.x, 9);
    expect(picked.z).toBeCloseTo(onPorch.z, 9);
    expect(picked.height).toBe(1.03);
    const floor = floorBehind(onPorch, 1.03);
    expect(Math.hypot(floor.x - onPorch.x, floor.z - onPorch.z)).toBeCloseTo(1.03, 9);
    expect(groundHeightAt(entered.collision, floor)).toBe(0);
  });

  it('falls to the floor on a line passing just beyond the edge of the tread', () => {
    const { scene } = framed(hallSector);
    const pastEdge = { x: 11.9, z: 9.6 };
    const drawn = viewportOf(scene, pastEdge.x, 1.03, pastEdge.z);

    const picked = scene.groundPointAt(drawn.x, drawn.y)!;

    const floor = floorBehind(pastEdge, 1.03);
    expect(picked.x).toBeCloseTo(floor.x, 9);
    expect(picked.z).toBeCloseTo(floor.z, 9);
    expect(picked.height).toBe(0);
  });

  it('meets the surface nearest the camera where two lie on one line, whatever order they were placed in', () => {
    const dais = placement('dais-1', 'dais', { x: 5, z: 5 });
    const stage = placement('stage-1', 'stage', { x: 5, z: 5 });
    for (const placements of [
      [dais, stage],
      [stage, dais],
    ]) {
      const { scene } = framed(sector({ placements }));
      const drawn = viewportOf(scene, 5, 0.25, 5);

      const picked = scene.groundPointAt(drawn.x, drawn.y)!;

      expect(picked.x).toBeCloseTo(5, 9);
      expect(picked.z).toBeCloseTo(5, 9);
      expect(picked.height).toBe(0.25);
    }
  });

  /** The cursor 0.8 m over a body's feet, once with both bodies on the floor and once with both up on the porch. */
  it('faces the feet of the body drawn under the cursor, on the floor and up on the porch', () => {
    const pairs: [Point, Point][] = [
      [FOCUS, { x: 12, z: 9 }],
      [
        { x: 11.9, z: 13 },
        { x: 11.9, z: 10 },
      ],
    ];
    for (const [own, other] of pairs) {
      const { scene, entered } = framed(hallSector);
      scene.placeEntity(player({ position: own }));
      scene.placeEntity(player({ id: 'peer', kind: 'peer', position: other }));
      const drawn = viewportOf(scene, other.x, groundHeightAt(entered.collision, other) + 0.8, other.z);

      const aimed = scene.cursorFacingAt(drawn.x, drawn.y)!;

      expect(aimed.x).toBeCloseTo(other.x, 9);
      expect(aimed.z).toBeCloseTo(other.z, 9);
    }
  });

  /** The cursor 0.8 m over the player's feet passes 0.4 m over the feet of a body standing 0.4 m behind them. */
  it("faces nothing over the player's own body though a body is drawn behind it, and over no body the ground the walk steers to", () => {
    const { scene } = framed(hallSector);
    scene.placeEntity(player({ position: FOCUS }));
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: floorBehind(FOCUS, 0.4) }));
    const own = viewportOf(scene, FOCUS.x, 0.8, FOCUS.z);

    expect(scene.entityAt(own.x, own.y)).toBe('peer');
    expect(scene.cursorFacingAt(own.x, own.y)).toBeUndefined();

    const onPorch = viewportOf(scene, 11.9, 1.03, 9.8);
    const ground = scene.groundPointAt(onPorch.x, onPorch.y)!;
    expect(ground.height).toBe(1.03);
    expect(scene.cursorFacingAt(onPorch.x, onPorch.y)).toEqual({ x: ground.x, z: ground.z });
  });

  /** Where a Ghost overlapping a body at `FOCUS` stands: 0.28 m to its right and 0.1 m nearer the camera. */
  function overlappingGhost(scene: WorldScene): Point {
    scene.camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(scene.camera.matrixWorld, 0);
    const toCamera = new THREE.Vector2(offsetDirection().x, offsetDirection().z).normalize();
    return { x: FOCUS.x + 0.28 * right.x + 0.1 * toCamera.x, z: FOCUS.z + 0.28 * right.z + 0.1 * toCamera.y };
  }

  /**
   * A Ghost overlaps the player. The cursor 0.4 m over the player's feet passes the Ghost's middle
   * nearer the camera than the player's. But across the ground it meets the Ghost's front only
   * 0.21 m before the player's middle, and the player's front 0.3 m before it.
   */
  it("faces nothing over the player's own body where an overlapping body's middle lies nearer the camera but its front lies behind theirs", () => {
    const { scene } = framed(sector());
    scene.placeEntity(player({ position: FOCUS }));
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: overlappingGhost(scene) }));
    const own = viewportOf(scene, FOCUS.x, 0.4, FOCUS.z);

    expect(scene.cursorFacingAt(own.x, own.y)).toBeUndefined();
  });

  /** As above with a peer where the player stood, and the player, whom a press passes through, well away. */
  it("presses the body whose front lies first where an overlapping body's middle lies nearer the camera", () => {
    const { scene } = framed(sector());
    scene.placeEntity(player({ position: { x: 6, z: 6 } }));
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: FOCUS }));
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: overlappingGhost(scene) }));
    const peer = viewportOf(scene, FOCUS.x, 0.4, FOCUS.z);

    expect(scene.entityAt(peer.x, peer.y)).toBe('peer');
  });

  it('draws a point of the space where the pick finds it again, on the floor and on a raised tread', () => {
    expect(makeScene()._viewportPointOfGround(FOCUS)).toBeUndefined();
    const { scene } = framed(hallSector);
    for (const point of [
      { x: 8, z: 12 },
      { x: 11.9, z: 9.8 },
    ]) {
      const drawn = scene._viewportPointOfGround(point)!;

      const picked = scene.groundPointAt(drawn.x, drawn.y)!;

      expect(picked.x).toBeCloseTo(point.x, 9);
      expect(picked.z).toBeCloseTo(point.z, 9);
    }
  });
});

describe('post-prewarm self-heal', () => {
  /**
   * An arrival that wins the race against prewarm must not keep gray boxes for the session.
   */
  it('swaps placeholders for real models once the cache warms', async () => {
    const assets = stubModelAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    expect(scene._placeholderObjectCount()).toBe(1);

    // The placeholder owns its `BoxGeometry`, so the swap has to free it rather than merely
    // unparenting it — once detached it is past the reach of any later cleanup, and a
    // membership assertion alone cannot tell the two apart.
    const placeholders = boxes(scene);
    expect(placeholders).toHaveLength(1);
    const placeholderDispose = vi.spyOn(placeholders[0]!.geometry, 'dispose');

    const warm = resolvingAssets();
    // Wrapped rather than assigned directly so the methods stay bound to `warm`.
    assets.object = (id) => warm.object(id);
    await scene.prewarm();

    expect(scene._placeholderObjectCount()).toBe(0);
    expect(placeholderDispose).toHaveBeenCalledTimes(1);
  });

  /**
   * The yaw lives on the placement's node, not on what hangs under it, so a model that resolves
   * later stands exactly as one that was there from the start: a door faces the same way for a
   * player whose sector loaded before its models did.
   */
  it('keeps the placement where it stood and as it was turned when its model resolves', async () => {
    const assets = stubModelAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ placements: [placement('door-1', 'door', { yaw: 270 })] }));
    const node = scene.placementNode('EdariaSquare', 'door-1')!;
    const before = { position: node.position.clone(), yaw: node.rotation.y };

    const warm = resolvingAssets();
    assets.object = (id) => warm.object(id);
    await scene.prewarm();

    expect(scene.placementNode('EdariaSquare', 'door-1')).toBe(node);
    expect(node.position).toEqual(before.position);
    expect(node.rotation.y).toBe(before.yaw);
    expect(node.children).toHaveLength(1);
    // The model itself is not turned a second time.
    expect(node.children[0]!.rotation.y).toBe(0);
  });
});

describe('the model pack', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** Every floor is a recipe, so a pack without floor textures is complete. */
  it('fetches models and no floor texture', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      requested.push(String(input instanceof Request ? input.url : input));
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await new HttpModelAssets(TEST_REGISTRY).prewarm();

    expect(requested.length).toBeGreaterThan(0);
    expect(requested.every((url) => url.includes('/assets/Models/'))).toBe(true);
  });

  /**
   * three keeps one program per material and checks it against each mesh it draws, and the shadow
   * pass draws every caster with one depth material, so a switch between a skinned and a rigid mesh
   * rebuilds a program's parameters, as many times a frame as they alternate.
   */
  it("gives a model's rigid meshes their own copy of a material its skinned meshes draw with, and its skinned meshes one depth material", async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(skinnedGLB())));
    const registry = { ...TEST_REGISTRY, characterModels: [{ id: 'hero', model: { stem: 'Hero', expectedClips: [] } }], objectModels: [] };
    const assets = new HttpModelAssets(registry);
    await assets.prewarm();

    const meshes = (root: THREE.Object3D): THREE.Mesh[] => {
      const found: THREE.Mesh[] = [];
      root.traverse((object) => {
        if ((object as THREE.Mesh).isMesh) found.push(object as THREE.Mesh);
      });
      return found;
    };
    const [first, second] = [assets.character('hero')!, assets.character('hero')!].map(meshes);
    const [body, helmet, cape] = first!;
    expect([(body as THREE.SkinnedMesh).isSkinnedMesh, (helmet as THREE.SkinnedMesh).isSkinnedMesh, (cape as THREE.SkinnedMesh).isSkinnedMesh]).toEqual([
      true,
      undefined,
      true,
    ]);
    expect(helmet!.material).not.toBe(body!.material);
    expect((helmet!.material as THREE.Material).type).toBe((body!.material as THREE.Material).type);
    expect(body!.customDepthMaterial).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(second![0]!.customDepthMaterial).toBe(body!.customDepthMaterial);
    expect(helmet!.customDepthMaterial).toBeUndefined();
    // A cut-out's depth must test its alpha, which three's own depth variant for it does.
    expect(cape!.customDepthMaterial).toBeUndefined();
  });

  /** A body placed while the models load is then a placeholder, which the scene swaps whole, never its model without what its hands hold. */
  it('gives no model until every model has loaded', async () => {
    let answerSword!: () => void;
    vi.stubGlobal('fetch', (input: RequestInfo | URL) =>
      String(input instanceof Request ? input.url : input).includes('/Sword.glb')
        ? new Promise<Response>((resolve) => (answerSword = () => resolve(new Response(skinnedGLB()))))
        : Promise.resolve(new Response(skinnedGLB())),
    );
    const assets = new HttpModelAssets({
      ...TEST_REGISTRY,
      characterModels: [{ id: 'hero', model: { stem: 'Hero', expectedClips: [] } }],
      handModels: [{ id: 'sword', stem: 'Sword', carry: 'blade' }],
      groundModels: [],
      trophyModels: [],
      objectModels: [],
    });

    const warming = assets.prewarm();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const whileTheSwordLoads = assets.character('hero');
    answerSword();
    await warming;

    expect([whileTheSwordLoads, assets.character('hero') !== undefined, assets.hand('sword') !== undefined]).toEqual([undefined, true, true]);
  });

  it('gives a trophy the model its kind lies as, and a kind with none no model', async () => {
    const requested: string[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      requested.push(String(input instanceof Request ? input.url : input));
      return Promise.resolve(new Response(skinnedGLB()));
    });
    const assets = new HttpModelAssets({
      ...TEST_REGISTRY,
      characterModels: [],
      handModels: [],
      groundModels: [],
      trophyModels: [{ id: 'ghost', stem: 'GroundGhostlyWisp' }],
      objectModels: [],
    });
    await assets.prewarm();

    expect(requested).toEqual([expect.stringContaining('/assets/Models/manifest.json'), expect.stringContaining('/assets/Models/GroundGhostlyWisp.glb')]);
    const meshes: THREE.Mesh[] = [];
    assets.trophy('ghost')!.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) meshes.push(object as THREE.Mesh);
    });
    expect(meshes).toHaveLength(3);
    expect(assets.trophy('wolf')).toBeUndefined();
  });

  it("lays armor as its design at the tier it rolled at, and a weapon as its base's ground model", async () => {
    vi.stubGlobal('fetch', (input: RequestInfo | URL) =>
      Promise.resolve(
        String(input instanceof Request ? input.url : input).includes('GroundTunic.glb') ? new Response(null, { status: 404 }) : new Response(skinnedGLB()),
      ),
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const assets = new HttpModelAssets({
      ...TEST_REGISTRY,
      characterModels: [],
      handModels: [],
      // The tier-1 alias does not load, so a tier that fell back to it would lie as nothing.
      groundModels: [
        { id: 'dagger', stem: 'GroundDagger' },
        { id: 'tunic', stem: 'GroundTunic' },
      ],
      wardrobe: [{ base: 'tunic', tier: 3, ground: 'GroundTunicT3', covers: [], wear: { default: 'WearTunicT3' } }],
      trophyModels: [],
      objectModels: [],
    });
    await assets.prewarm();

    expect([assets.ground('tunic', 3), assets.ground('tunic', 1), assets.ground('dagger', 3)].map((model) => model !== undefined)).toEqual([true, false, true]);
  });

  /** A model is asked for under its content hash, so a browser fetches it again after a deploy only where it changed. */
  it("asks for every model under the hash the pack's manifest names for it, read past the browser's cache", async () => {
    const requested: { url: string; cache: RequestCache | undefined }[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      requested.push({ url, cache: init?.cache });
      if (url.endsWith('/manifest.json')) return Promise.resolve(Response.json({ Hero: 'a1', Sword: 'b2', GroundDagger: 'c3', WearCapT1Vigils: 'd4' }));
      return Promise.resolve(new Response(skinnedGLB()));
    });
    const assets = new HttpModelAssets({
      ...TEST_REGISTRY,
      characterModels: [{ id: 'hero', model: { stem: 'Hero', expectedClips: [] } }],
      handModels: [{ id: 'sword', stem: 'Sword', carry: 'blade' }],
      groundModels: [
        { id: 'dagger', stem: 'GroundDagger' },
        { id: 'tunic', stem: 'GroundTunic' },
      ],
      trophyModels: [],
      objectModels: [],
    });

    await assets.prewarm();
    await assets.wear('WearCapT1Vigils');

    expect(requested[0]).toEqual({ url: '/assets/Models/manifest.json', cache: 'no-cache' });
    expect(requested.slice(1).map(({ url }) => url)).toEqual([
      '/assets/Models/Hero.glb?h=a1',
      '/assets/Models/Sword.glb?h=b2',
      '/assets/Models/GroundDagger.glb?h=c3',
      // A model the manifest does not name keeps its plain URL.
      '/assets/Models/GroundTunic.glb',
      '/assets/Models/WearCapT1Vigils.glb?h=d4',
    ]);
  });

  it('asks for every model under its plain URL where the manifest is missing or unreadable', async () => {
    for (const manifest of [new Response(null, { status: 404 }), new Response('<!doctype html>')]) {
      const requested: string[] = [];
      vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
        const url = String(input instanceof Request ? input.url : input);
        requested.push(url);
        return Promise.resolve(url.endsWith('/manifest.json') ? manifest : new Response(skinnedGLB()));
      });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const assets = new HttpModelAssets({
        ...TEST_REGISTRY,
        characterModels: [],
        handModels: [{ id: 'sword', stem: 'Sword', carry: 'blade' }],
        groundModels: [],
        trophyModels: [],
        objectModels: [],
      });

      await assets.prewarm();
      await assets.wear('WearCapT1Vigils');

      expect(requested).toEqual([
        '/assets/Models/manifest.json',
        expect.stringMatching(/\/assets\/Models\/Sword\.glb$/),
        expect.stringMatching(/\/assets\/Models\/WearCapT1Vigils\.glb$/),
      ]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('model manifest unreadable'));
    }
  });

  it("starts a worn piece's load over on a retry, ending the request that stalled, and answers every wait for it with the newer load's model, however late the first comes", async () => {
    const requested: string[] = [];
    const signals: (AbortSignal | null | undefined)[] = [];
    let answerFirst!: () => void;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith('/manifest.json')) return Promise.resolve(new Response(null, { status: 404 }));
      requested.push(url);
      signals.push(init?.signal);
      if (requested.length > 1) return Promise.resolve(new Response(skinnedGLB()));
      return new Promise<Response>((resolve) => (answerFirst = () => resolve(new Response(skinnedGLB()))));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let ms = 0;
    const assets = new HttpModelAssets(TEST_REGISTRY, { now: () => ms });

    const first = assets.wear('WearCapT1Vigils');
    await new Promise((resolve) => setTimeout(resolve, 0));
    ms = 3000;
    assets.retry(['WearCapT1Vigils']);
    // The first request still stalls: the wait asked for before the retry is answered by the retry.
    const retried = await first;
    answerFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(requested).toEqual([
      expect.stringMatching(/\/assets\/Models\/WearCapT1Vigils\.glb$/),
      expect.stringMatching(/\/assets\/Models\/WearCapT1Vigils\.glb$/),
    ]);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true, false]);
    expect(retried).toBeInstanceOf(THREE.Object3D);
    expect(await assets.wear('WearCapT1Vigils')).toBe(retried);
  });

  it("answers a wait with the retry's model when the first request fails while the retry is still on its way", async () => {
    const answers: (() => void)[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      if (String(input instanceof Request ? input.url : input).endsWith('/manifest.json')) return Promise.resolve(new Response(null, { status: 404 }));
      const failing = answers.length === 0;
      return new Promise<Response>((resolve) => answers.push(() => resolve(failing ? new Response('', { status: 404 }) : new Response(skinnedGLB()))));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let ms = 0;
    const assets = new HttpModelAssets(TEST_REGISTRY, { now: () => ms });

    const wait = assets.wear('WearCapT1Vigils');
    await new Promise((resolve) => setTimeout(resolve, 0));
    ms = 3000;
    assets.retry(['WearCapT1Vigils']);
    await new Promise((resolve) => setTimeout(resolve, 0));
    answers[0]!();
    await new Promise((resolve) => setTimeout(resolve, 0));
    answers[1]!();

    expect(await wait).toBeInstanceOf(THREE.Object3D);
  });

  it('answers a wait with no model when its only request fails', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const assets = new HttpModelAssets(TEST_REGISTRY);

    expect(await assets.wear('WearCapT1Vigils')).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"WearCapT1Vigils" unavailable'));
  });
});

describe('an entity placed again', () => {
  /** Where every entity placeholder reachable from the scene's root stands. */
  function drawnAt(scene: WorldScene): THREE.Vector3[] {
    return boxes(scene).map((box) => box.parent!.getWorldPosition(new THREE.Vector3()));
  }

  /** What the scene held about an entity of the space being left belongs to a root that is on its way out. */
  it('is drawn in the new space after a space change', () => {
    const scene = makeScene();
    scene.placeEntity(player());

    scene.enterSpace(world('EdariaInn'));
    scene.placeEntity(player({ position: { x: 3, z: 4 } }));

    expect(drawnAt(scene)).toEqual([new THREE.Vector3(3, 0, 4)]);
  });

  it('is drawn again after it was removed', () => {
    const scene = makeScene();
    scene.placeEntity(player({ id: 'peer', kind: 'peer' }));
    scene.removeEntity('peer');
    expect(drawnAt(scene)).toEqual([]);

    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 3, z: 4 } }));

    expect(drawnAt(scene)).toEqual([new THREE.Vector3(3, 0, 4)]);
  });
});

describe('overlay quads', () => {
  /** The overlay quads whose size is measurable without a GPU: planes textured from a canvas. */
  function overlayPlates(scene: WorldScene): THREE.Mesh[] {
    const plates: THREE.Mesh[] = [];
    scene.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const material = mesh.material as THREE.MeshBasicMaterial | undefined;
      if (mesh.isMesh && material?.map?.image instanceof HTMLCanvasElement && mesh.geometry instanceof THREE.PlaneGeometry) plates.push(mesh);
    });
    return plates;
  }

  it('scales overlay artwork to 1.6 cm a pixel', () => {
    const scene = makeScene();
    scene.placeEntity(player({ kind: 'peer' }));
    scene.showPointed('self');

    const art = renderName({ text: player().name, color: '#ffffff' });
    const size = planeSize(overlayPlates(scene)[0]!);
    expect(size.width).toBeCloseTo(art.widthPixels * 0.016, 12);
    expect(size.height).toBeCloseTo(art.heightPixels * 0.016, 12);
  });

  /** Tone mapping would shift the painted plaque and the rings off the colors they mean. */
  it('keeps the plaques and the rings out of tone mapping', () => {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(clientEntity({ id: 'peer-1', kind: 'peer', name: 'Mira' }));
    scene.showSelection('peer-1', PLAIN_MARK);

    const materials = [...overlayPlates(scene), ...rings(scene)].map((mesh) => mesh.material as THREE.MeshBasicMaterial);
    expect(materials.length).toBeGreaterThanOrEqual(2);
    for (const material of materials) expect(material.toneMapped).toBe(false);
  });

  it('hangs the Health bar a gap below the feet and advances it toward the camera to clear the floor', () => {
    const scene = makeScene();
    scene.placeEntity(player({ kind: 'peer', condition: 'hurt' }));

    const plate = overlayPlates(scene)[0]!;
    const height = planeSize(plate).height;
    expect(plate.position.y).toBeCloseTo(-(height / 2 + 0.15), 12);
    // At the rig's 45-degree pitch the advance equals the drop, plus the clearance.
    expect(plate.position.z).toBeCloseTo(height + 0.15 + 0.15, 9);
  });

  /**
   * A bubble over a head ends its tail on the head's rim. The head is measured off the model
   * holder's bounds, relative to the entity's own feet: on raised ground the bounds are higher in
   * the world, and the head is drawn from a node that is already up there.
   */
  it.each([
    ['on the floor', { x: 12, z: 12 }, 0],
    ['on raised ground', { x: 5, z: 5 }, 0.2],
  ])('ends the tail of a speech balloon on the head of a speaker %s', (_name, position, ground) => {
    const scene = sceneWithGround();
    scene.placeEntity(player({ position }));

    scene.showSpeechBubble(said('self', ['Hallo'], 3000));

    expectTailAt(scene, standingHeadTop(scene, new THREE.Vector3(position.x, ground, position.z), CHARACTER_SCALE));
  });

  /** Until a clip plays, a model's bones rest wherever its file left them: for one model of the pack, far below its feet. */
  it('measures a model standing in its idle pose, not where its bones rest', () => {
    const { root, bone } = skinnedModel();
    bone.name = 'Root';
    bone.position.y = -15;
    const idle = new THREE.AnimationClip('Idle', 1, [new THREE.VectorKeyframeTrack('Root.position', [0], [0, 0, 0])]);
    const scene = makeScene({ ...stubModelAssets(), character: () => root, clipsFor: () => [idle] });
    scene.placeEntity(player());

    scene.showSpeechBubble(said('self', ['Hallo'], 3000));

    expectTailAt(scene, standingHeadTop(scene, new THREE.Vector3(10, 0, 10), CHARACTER_SCALE));
  });

  /** The model that replaces a placeholder has a height of its own, and stands wherever the entity already does. */
  it('measures again when a model replaces the placeholder of an entity on raised ground', async () => {
    const assets = stubModelAssets();
    const scene = makeScene(assets);
    const entered = world();
    scene.enterSpace(entered);
    entered.addSector(daisSector);
    scene.addSector(daisSector);
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    scene.showSpeechBubble(said('self', ['Hallo'], 3000));
    const feet = new THREE.Vector3(5, 0.2, 5);
    expectTailAt(scene, standingHeadTop(scene, feet, CHARACTER_SCALE));

    // Twice as tall as the placeholder it replaces.
    const { root } = skinnedModel();
    root.scale.y = 2;
    assets.character = () => root;
    await scene.prewarm();
    scene.showSpeechBubble(said('self', ['Hallo'], 3000));

    expectTailAt(scene, standingHeadTop(scene, feet, 2 * CHARACTER_SCALE));
  });

  /**
   * A skinned mesh keeps the bounds of the pose it is first measured in, so the head is followed
   * down by its bone instead. The fall carries the head well past where the upright body would be
   * picked, so the bubble and the pick both have to follow it.
   */
  describe('a fallen body', () => {
    /** A peer at (12, 10) whose fall lowers its head bone to near the ground, 1.2 units east of its feet. */
    function fallenPeer(): { scene: WorldScene; head: THREE.Bone } {
      const { root, head } = skinnedModel();
      const idle = new THREE.AnimationClip('Idle', 1, []);
      const fall = new THREE.AnimationClip('Death_A', 1, [new THREE.VectorKeyframeTrack('head.position', [0, 1], [0, 0.9, 0, 1.2, 0.2, 0])]);
      const scene = makeScene({ ...stubModelAssets(), character: (id) => (id === 'fallen' ? root : undefined), clipsFor: () => [idle, fall] });
      scene.placeEntity(player());
      scene.placeEntity(player({ id: 'peer', kind: 'peer', characterModelId: 'fallen', position: { x: 12, z: 10 } }));
      scene.updateCondition('peer', 'fallen');
      for (let elapsed = 0; elapsed < 2; elapsed += MAX_TICK_DELTA) scene.tick(MAX_TICK_DELTA);
      return { scene, head };
    }

    function lyingHead(head: THREE.Bone): THREE.Vector3 {
      head.updateWorldMatrix(true, false);
      return head.getWorldPosition(new THREE.Vector3());
    }

    it('ends the tail of its bubble where the head lies, and at the standing head once it stands', () => {
      const { scene, head } = fallenPeer();
      const standing = standingHeadTop(scene, new THREE.Vector3(12, 0, 10), CHARACTER_SCALE);
      const lying = screenOf(scene, lyingHead(head));
      expect(Math.hypot(lying.x - standing.x, lying.y - standing.y)).toBeGreaterThan(0.6);

      scene.showSpeechBubble(said('peer', ['Hallo'], 3000));
      const tail = bubbleSaying(scene, 'Hallo')!.tail!;
      expect(Math.hypot(tail.x - lying.x, tail.y - lying.y)).toBeLessThan(0.15);

      scene.updateCondition('peer', 'hale');
      scene.tick(MAX_TICK_DELTA);
      expectTailAt(scene, standing);
    });

    /** A point 0.25 m on past the head along the body lies in the round end of its capsule alone. */
    it('is picked where the head lies and a little past it, and not where its head would stand', () => {
      const { scene, head } = fallenPeer();
      scene.camera.updateMatrixWorld();
      const lyingAt = lyingHead(head);
      const lying = lyingAt.clone().project(scene.camera);
      const alongBody = new THREE.Vector3().subVectors(lyingAt, new THREE.Vector3(12, 0, 10)).normalize();
      const past = lyingAt.clone().addScaledVector(alongBody, 0.25).project(scene.camera);
      const upright = new THREE.Vector3(12, CHARACTER_SCALE, 10).project(scene.camera);

      expect(scene.entityAt(lying.x, lying.y)).toBe('peer');
      expect(scene.entityAt(past.x, past.y)).toBe('peer');
      expect(scene.entityAt(upright.x, upright.y)).toBeUndefined();
    });

    it('reports its screen point where it lies, and a click there picks it', () => {
      const { scene } = fallenPeer();
      scene.camera.updateMatrixWorld();
      const point = scene._viewportPointFor('peer')!;
      const upright = new THREE.Vector3(12, CHARACTER_SCALE / 2, 10).project(scene.camera);

      expect(scene.entityAt(point.x, point.y)).toBe('peer');
      expect(Math.hypot(point.x - upright.x, point.y - upright.y)).toBeGreaterThan(0.04);
    });
  });
});

/** The one bubble on screen ends its tail at `expected`. */
function expectTailAt(scene: WorldScene, expected: ScreenPoint): void {
  const [bubble] = scene.placedBubbles().bubbles;
  // The bounds come from Float32 vertex data, hence the looser match.
  expect(bubble!.tail!.x).toBeCloseTo(expected.x, 5);
  expect(bubble!.tail!.y).toBeCloseTo(expected.y, 5);
}

describe('what a pointer is over, and the target', () => {
  /** Where a point of the world lands in the viewport, in normalized device coordinates. */
  function viewportOf(scene: WorldScene, x: number, y: number, z: number): THREE.Vector3 {
    scene.camera.updateMatrixWorld();
    return new THREE.Vector3(x, y, z).project(scene.camera);
  }

  /** How far up the screen a mesh is drawn, lowest and highest, in viewport units. */
  function screenSpan(scene: WorldScene, mesh: THREE.Mesh): [number, number] {
    mesh.updateWorldMatrix(true, false);
    const position = mesh.geometry.getAttribute('position');
    const heights = Array.from({ length: position.count }, (_, index) => {
      const vertex = new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld);
      return viewportOf(scene, vertex.x, vertex.y, vertex.z).y;
    });
    return [Math.min(...heights), Math.max(...heights)];
  }

  /** The plate a refusal of `kind` shows, once one has been shown. */
  function refusalPlate(scene: WorldScene, kind: keyof typeof REFUSAL_PLATE_NAMES): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined {
    return scene.scene.getObjectByName(REFUSAL_PLATE_NAMES[kind]) as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
  }

  it('picks the entity drawn under a point by its body from feet to head, and never the player', () => {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 } }));

    const body = viewportOf(scene, 12, CHARACTER_SCALE / 2, 10);
    expect(scene.entityAt(body.x, body.y)).toBe('peer');
    const feet = viewportOf(scene, 12, 0, 10);
    expect(scene.entityAt(feet.x, feet.y)).toBe('peer');
    const drawn = scene._viewportPointFor('peer')!;
    expect(drawn.x).toBeCloseTo(body.x, 6);
    expect(drawn.y).toBeCloseTo(body.y, 6);
    expect(scene._viewportPointFor('nobody')).toBeUndefined();
    const own = viewportOf(scene, 10, CHARACTER_SCALE / 2, 10);
    expect(scene.entityAt(own.x, own.y)).toBeUndefined();
    const ground = viewportOf(scene, 12, 0, 13);
    expect(scene.entityAt(ground.x, ground.y)).toBeUndefined();
  });

  /**
   * A point `meters` up the screen from a point of the world, which lies that far from it beside the
   * camera's ray: the camera's up crosses the ray.
   */
  function upScreenOf(scene: WorldScene, point: THREE.Vector3, meters: number): THREE.Vector3 {
    scene.camera.updateMatrixWorld();
    const up = new THREE.Vector3().setFromMatrixColumn(scene.camera.matrixWorld, 1);
    return point.clone().addScaledVector(up, meters).project(scene.camera);
  }

  /**
   * The capsule's side reaches 0.21 m up the screen past the top of the head, and down past the feet,
   * the rim of its end seen at the camera's 45° pitch. Its round ends reach the radius, 0.3 m.
   */
  it('picks a body by the round ends of its capsule, past the top of its head and below its feet', () => {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 } }));

    const overHead = upScreenOf(scene, new THREE.Vector3(12, CHARACTER_SCALE, 10), 0.25);
    expect(scene.entityAt(overHead.x, overHead.y)).toBe('peer');
    const underFeet = upScreenOf(scene, new THREE.Vector3(12, 0, 10), -0.25);
    expect(scene.entityAt(underFeet.x, underFeet.y)).toBe('peer');
  });

  /**
   * A body twice as tall stands 0.48 m behind a peer. The cursor 0.25 m up the screen past the top of
   * the peer's head passes over the peer's side, enters its head's round end 0.17 m before it passes
   * nearest that head, and enters the tall body's side as it passes there, before leaving the peer's head.
   */
  it("picks a body the ray enters by its head's round end ahead of the side of a taller body behind it", () => {
    const { root } = skinnedModel();
    root.scale.y = 2;
    const scene = makeScene({ ...stubModelAssets(), character: (id) => (id === 'tall' ? root : undefined) });
    scene.placeEntity(player());
    scene.camera.updateMatrixWorld();
    const away = new THREE.Vector3().setFromMatrixColumn(scene.camera.matrixWorld, 2).setY(0).normalize().multiplyScalar(-0.48);
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 } }));
    scene.placeEntity(player({ id: 'tall', kind: 'peer', characterModelId: 'tall', position: { x: 12 + away.x, z: 10 + away.z } }));

    const overHead = upScreenOf(scene, new THREE.Vector3(12, CHARACTER_SCALE, 10), 0.25);
    expect(scene.entityAt(overHead.x, overHead.y)).toBe('peer');
  });

  it('passes over a nightmare driven off to the ground it lies on', () => {
    const scene = makeScene();
    scene.enterSpace(world());
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 12, z: 10 } }));
    scene.updateCondition('monster:1', 'fallen');

    const feet = viewportOf(scene, 12, 0, 10);
    expect(scene.entityAt(feet.x, feet.y)).toBeUndefined();
    expect(scene.pressTargetAt(feet.x, feet.y)).toMatchObject({ kind: 'ground' });
  });

  /**
   * A point beside a body's middle by `meters` across the screen, which lies that far from the
   * capsule a body is picked by: the camera's right is level, so it crosses both the ray and the body.
   */
  function besideBody(scene: WorldScene, at: { x: number; z: number }, meters: number): THREE.Vector3 {
    scene.camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(scene.camera.matrixWorld, 0);
    return viewportOf(scene, at.x + right.x * meters, CHARACTER_SCALE / 2 + right.y * meters, at.z + right.z * meters);
  }

  /** A body is picked by the radius it is drawn with. A finger covers more than a body is wide, so under one it is picked from 0.6 m round it. */
  it.each([
    ['a mouse', false, 0.3],
    ['a finger', true, 0.6],
  ])('picks a body from as far beside it as its pick radius under %s, and no further', (_label, coarse, radius) => {
    const scene = makeScene();
    scene.coarsePointer = coarse;
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 13, z: 10 } }));
    for (const [side, inside] of [
      [1, 0.98],
      [-1, 0.98],
      [1, 1.02],
    ] as const) {
      const besidePeer = besideBody(scene, { x: 13, z: 10 }, side * inside * radius);
      expect(scene.entityAt(besidePeer.x, besidePeer.y)).toBe(inside < 1 ? 'peer' : undefined);
    }
  });

  /**
   * A body bound 0.1 m round that its idle pose spreads to 0.5 m, as a wolf's snout and tail reach
   * past its 0.3 m radius, is picked as far out as it is drawn standing, and no further. The blade
   * its hand holds out 1 m is no part of the body, and a press near its tip passes the body by.
   */
  it('picks a body whose idle pose reaches past its radius as far beside it as the model is drawn, its held blade aside', () => {
    const { root, bone } = skinnedModel(new THREE.CylinderGeometry(0.1 / CHARACTER_SCALE, 0.1 / CHARACTER_SCALE, 1).translate(0, 0.5, 0));
    bone.name = 'Root';
    const hand = Object.assign(new THREE.Bone(), { name: 'handslotr' });
    hand.position.y = 0.5;
    root.add(hand);
    const idle = new THREE.AnimationClip('Idle', 1, [new THREE.VectorKeyframeTrack('Root.scale', [0], [5, 1, 5])]);
    const blade = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(1 / CHARACTER_SCALE, 0.02, 0.02).translate(0.5 / CHARACTER_SCALE, 0, 0));
    const scene = makeScene({ ...stubModelAssets(), character: (id) => (id === 'wide' ? root : undefined), hand: blade, clipsFor: () => [idle] });
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', characterModelId: 'wide', position: { x: 13, z: 10 }, outfit: outfit({ mainHand: 'sword' }) }));
    for (const [meters, picked] of [
      [0.45, 'peer'],
      [-0.45, 'peer'],
      [0.55, undefined],
      [0.95, undefined],
    ] as const) {
      const besidePeer = besideBody(scene, { x: 13, z: 10 }, meters);
      expect(scene.entityAt(besidePeer.x, besidePeer.y)).toBe(picked);
    }
  });

  describe('a fixture', () => {
    const BOARD = 'fixture:EdariaSquare/fixture-1';
    /** A notice board's face: a board 1.4 m wide raised 1 m on its posts, which stand on no more ground than the face is thick. */
    const boardFace = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 0.1).translate(0, 1.5, 0));
    const boardSector = sector({
      placements: [placement('notice-board-1', 'box', { x: 4, z: 6 })],
      fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
    });

    /** The player at (10, 10), and the board standing at (4, 6). */
    function boardScene(): WorldScene {
      const scene = makeScene({ ...stubModelAssets(), object: boardFace });
      const entered = world();
      scene.enterSpace(entered);
      entered.addSector(boardSector);
      scene.addSector(boardSector);
      scene.placeEntity(player());
      return scene;
    }

    it('is pressed by its drawn face, whose ray meets the ground well beyond where it stands, and not beside it', () => {
      const scene = boardScene();
      const face = scene._viewportPointOfFixture(BOARD)!;
      expect(scene.pressTargetAt(face.x, face.y)).toEqual({ kind: 'fixture', carrierId: BOARD });
      const beyond = scene.groundPointAt(face.x, face.y)!;
      expect(Math.hypot(beyond.x - 4, beyond.z - 6)).toBeGreaterThan(1);
      const beside = viewportOf(scene, 6, 1.5, 6);
      expect(scene.pressTargetAt(beside.x, beside.y)).toMatchObject({ kind: 'ground' });
      expect(scene._viewportPointOfFixture('fixture:EdariaSquare/nothing')).toBeUndefined();
    });

    it('is pressed after a body drawn over it', () => {
      const scene = boardScene();
      const face = scene._viewportPointOfFixture(BOARD)!;
      const under = scene.groundPointAt(face.x, face.y)!;
      scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: under.x, z: under.z } }));
      expect(scene.pressTargetAt(face.x, face.y)).toEqual({ kind: 'entity', entityId: 'bren' });
    });

    it('is no longer pressed once its sector is no longer drawn', () => {
      const scene = boardScene();
      const face = scene._viewportPointOfFixture(BOARD)!;
      scene.removeSector('EdariaSquare');
      expect(scene.fixtureAt(face.x, face.y)).toBeUndefined();
    });
  });

  describe('a sight', () => {
    /** Two posts, `apart` between their middles, with nothing in the gap. */
    const posts = (apart: number) => (): THREE.Object3D =>
      new THREE.Group().add(...[-apart / 2, apart / 2].map((x) => new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.4).translate(x, 0.5, 0))));
    const wreck = sector({
      placements: [placement('wreck', 'box', { x: 6, z: 6 })],
      sights: [{ id: 'wreck', placement: 'wreck', title: 'Wreck', line: 'She took the bar at low water.' }],
    });

    it.each([
      [4, 'ground'],
      [1.6, 'sight'],
    ])('of two posts %d m apart takes a press on a post, and one in the gap as the %s', (apart, inGap) => {
      const scene = makeScene({ ...stubModelAssets(), object: posts(apart) });
      const entered = world();
      scene.enterSpace(entered);
      entered.addSector(wreck);
      scene.addSector(wreck);
      scene.placeEntity(player());
      scene.scene.updateMatrixWorld();
      const pressed = (x: number): string | undefined => {
        const at = viewportOf(scene, x, 0.5, 6);
        return scene.pressTargetAt(at.x, at.y)?.kind;
      };
      expect([pressed(6 - apart / 2), pressed(6), pressed(6 + apart / 2)]).toEqual(['sight', inGap, 'sight']);
    });
  });

  describe('a drop', () => {
    const drop = (lootId: string, x: number, z: number, rarity: Rarity = 'rare'): LootMessage => ({
      lootId,
      x,
      z,
      contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity },
    });

    /** A dagger as its ground model lies: low and long, its ground bounds centered on its origin. */
    function lyingDagger(): THREE.Mesh {
      return new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.1).translate(0, 0.025, 0));
    }

    /** The player at (10, 10), a Ghost standing on a drop at (13, 10), and a drop on open ground at (10, 13). */
    function dropsAround(scene = makeScene({ ...stubModelAssets(), ground: lyingDagger })): WorldScene {
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 13, z: 10 } }));
      scene.showLoot(drop('under', 13, 10));
      scene.showLoot(drop('open', 10, 13));
      return scene;
    }

    /** The visible meshes of the drops named `name`. */
    function shown(scene: WorldScene, name: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] {
      const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
      scene.scene.getObjectByName(LOOT_MARKERS_NAME)!.traverseVisible((object) => {
        if (object.name === name) meshes.push(object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
      });
      return meshes;
    }

    /** The canvas each drop's name is painted on, in the order of the markers. */
    function nameArt(scene: WorldScene): HTMLCanvasElement[] {
      const labels: THREE.Object3D[] = [];
      scene.scene.getObjectByName(LOOT_MARKERS_NAME)!.traverseVisible((object) => {
        if (object.name === LOOT_LABEL_NAME) labels.push(object);
      });
      return labels.map((label) => (label.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>).material.map!.image as HTMLCanvasElement);
    }

    it("is pressed by its name before a body, a body before its model, and its model before the ground, the player's own body no part of it", () => {
      const scene = dropsAround();
      // A body standing on the ground under the name is drawn over it, and the name still takes the press.
      const label = scene._viewportPointOfLoot('under', 'label')!;
      const underName = scene.groundPointAt(label.x, label.y)!;
      scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: underName.x, z: underName.z } }));
      expect(scene.entityAt(label.x, label.y)).toBe('bren');
      expect(scene.pressTargetAt(label.x, label.y)).toEqual({ kind: 'loot', lootId: 'under' });
      scene.removeEntity('bren');

      const under = scene._viewportPointOfLoot('under', 'model')!;
      expect(scene.pressTargetAt(under.x, under.y)).toEqual({ kind: 'entity', entityId: 'monster:1' });
      const open = scene._viewportPointOfLoot('open', 'model')!;
      expect(scene.pressTargetAt(open.x, open.y)).toEqual({ kind: 'loot', lootId: 'open' });
      const body = viewportOf(scene, 10, CHARACTER_SCALE / 2, 10);
      const underBody = scene.groundPointAt(body.x, body.y)!;
      expect(scene.pressTargetAt(body.x, body.y)).toEqual({ kind: 'ground', point: { x: underBody.x, z: underBody.z } });
      scene.showLoot(drop('own', 10, 10));
      const own = scene._viewportPointOfLoot('own', 'model')!;
      expect(scene.pressTargetAt(own.x, own.y)).toEqual({ kind: 'loot', lootId: 'own' });
      const ground = viewportOf(scene, 7, 0, 13);
      expect(scene.pressTargetAt(ground.x, ground.y)).toMatchObject({ kind: 'ground', point: { x: expect.closeTo(7, 5), z: expect.closeTo(13, 5) } });
    });

    it('stands its name centered under its model on screen, its top edge clear of the model, whatever way the model lies', () => {
      const laid: THREE.Mesh[] = [];
      const scene = dropsAround(makeScene({ ...stubModelAssets(), ground: () => laid[laid.push(lyingDagger()) - 1] }));
      const plates: THREE.Mesh[] = [];
      scene.scene.getObjectByName(LOOT_MARKERS_NAME)!.traverseVisible((object) => {
        if ((object as THREE.Mesh).isMesh && ((object as THREE.Mesh).material as THREE.Material).depthTest === false) plates.push(object as THREE.Mesh);
      });
      expect(plates).toHaveLength(2);
      for (const [index, lootId] of ['under', 'open'].entries()) {
        const label = scene._viewportPointOfLoot(lootId, 'label')!;
        const model = scene._viewportPointOfLoot(lootId, 'model')!;
        expect(label.x).toBeCloseTo(model.x, 6);
        const [modelBottom] = screenSpan(scene, laid[index]!);
        const [, plateTop] = screenSpan(scene, plates[index]!);
        expect(plateTop, lootId).toBeLessThan(modelBottom);
        expect(scene.pressTargetAt(label.x, plateTop - 0.001)).toEqual({ kind: 'loot', lootId });
      }
    });

    it('moves the names of drops lying close apart as they land, each and each model still taking the press for its own drop', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: () => new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.3).translate(0, 0.05, 0)) });
      scene.enterSpace(world());
      scene.placeEntity(player());
      const ids = ['a', 'b', 'c', 'd', 'e'];
      ids.forEach((lootId, index) => scene.showLoot({ ...drop(lootId, 10 + 0.4 * index, 13 + 0.2 * (index % 2)), from: { x: 10, z: 12 } }));
      for (let elapsed = 0; elapsed < 1.5; elapsed += 0.05) scene.tick(0.05);
      const pressed = (lootId: string, part: 'label' | 'model') => {
        const point = scene._viewportPointOfLoot(lootId, part)!;
        return scene.pressTargetAt(point.x, point.y);
      };
      for (const lootId of ids) {
        expect(pressed(lootId, 'label'), lootId).toEqual({ kind: 'loot', lootId });
        expect(pressed(lootId, 'model'), lootId).toEqual({ kind: 'loot', lootId });
      }
    });

    it("stands a full bag's plate a gap clear above its model on screen, centered over it, a long model lying any way included", () => {
      const laid: THREE.Mesh[] = [];
      const longFlat = (): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.12).translate(0, 0.025, 0));
      const scene = makeScene({ ...stubModelAssets(), ground: () => laid[laid.push(longFlat()) - 1] });
      scene.enterSpace(world());
      scene.placeEntity(player());
      const { x, z } = offsetDirection();
      const toward = { x: x / Math.hypot(x, z), z: z / Math.hypot(x, z) };
      const along: number[] = [];
      for (const lootId of ['staff', 'open', 'hood', 'tunic', 'wimple', 'raincoat', 'cap', 'loot-1']) {
        scene.showLoot(drop(lootId, 10, 12));
        scene.showRefusal({ kind: 'bagFull', lootId });
        const model = laid.at(-1)!;
        const plate = refusalPlate(scene, 'bagFull')!;
        const [, modelTop] = screenSpan(scene, model);
        const [plateBottom] = screenSpan(scene, plate);
        expect((plateBottom - modelTop) * scene.camera.top, lootId).toBeGreaterThanOrEqual(0.15 - 1e-6);
        expect(scene.camera.top * (plateBottom - modelTop), lootId).toBeLessThan(0.15 + 1.2 / 2);
        const foot = plate.parent!.getWorldPosition(new THREE.Vector3());
        expect(viewportOf(scene, foot.x, foot.y, foot.z).x).toBeCloseTo(viewportOf(scene, 10, 0, 12).x, 6);
        const yaw = model.parent!.rotation.y;
        along.push(Math.abs(Math.cos(yaw) * toward.x - Math.sin(yaw) * toward.z));
        scene.removeLoot(lootId, true);
      }
      // Among the yaws tried, one lays the model along the camera's ground direction and one across it.
      expect(Math.max(...along)).toBeGreaterThan(0.9);
      expect(Math.min(...along)).toBeLessThan(0.45);
    });

    it("stands a full bag's plate on the drop's point while its model is not loaded, and shows none for a drop not drawn", () => {
      const scene = makeScene();
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot(drop('bare', 10, 12));
      scene.showRefusal({ kind: 'bagFull', lootId: 'gone' });
      expect(refusalPlate(scene, 'bagFull')).toBeUndefined();
      scene.showRefusal({ kind: 'bagFull', lootId: 'bare' });
      const foot = refusalPlate(scene, 'bagFull')!.parent!.getWorldPosition(new THREE.Vector3());
      const point = viewportOf(scene, 10, 0, 12);
      const shown = viewportOf(scene, foot.x, foot.y, foot.z);
      expect(shown.x).toBeCloseTo(point.x, 6);
      expect((shown.y - point.y) * scene.camera.top).toBeCloseTo(0.15, 6);
    });

    it("takes a full bag's plate away once the scene's clock has run its hold", () => {
      const clock = { now: 1000 };
      const scene = makeScene(stubModelAssets(), () => clock.now);
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot(drop('bare', 10, 12));
      scene.showRefusal({ kind: 'bagFull', lootId: 'bare' });

      clock.now += REFUSAL_PLATE.holdSeconds * 1000 - 1;
      scene.tick(MAX_TICK_DELTA);
      expect(refusalPlate(scene, 'bagFull')!.parent!.visible).toBe(true);
      clock.now += 1;
      scene.tick(MAX_TICK_DELTA);
      expect(refusalPlate(scene, 'bagFull')!.parent!.visible).toBe(false);
    });

    it('lies at a yaw of its own, the same each time it is drawn', () => {
      const laid: THREE.Object3D[] = [];
      const scene = dropsAround(makeScene({ ...stubModelAssets(), ground: () => laid[laid.push(lyingDagger()) - 1] }));
      const [under, open] = laid.map((model) => model.parent!.rotation.y);
      expect(Math.abs(under! - open!)).toBeGreaterThan(0.1);
      scene.removeLoot('under', false);
      scene.showLoot(drop('under', 13, 10));
      expect(laid.at(-1)!.parent!.rotation.y).toBe(under);
    });

    it('draws its name alone while it has no model, and lays its model once the models are loaded', async () => {
      let loaded = false;
      const scene = dropsAround(makeScene({ ...stubModelAssets(), ground: () => (loaded ? lyingDagger() : undefined) }));
      expect(scene._viewportPointOfLoot('open', 'model')).toBeUndefined();
      const label = scene._viewportPointOfLoot('open', 'label')!;
      expect(scene.pressTargetAt(label.x, label.y)).toEqual({ kind: 'loot', lootId: 'open' });

      loaded = true;
      await scene.prewarm();
      const model = scene._viewportPointOfLoot('open', 'model')!;
      expect(scene.pressTargetAt(model.x, model.y)).toEqual({ kind: 'loot', lootId: 'open' });
    });

    it("lays armor as its design's ground model at the tier it rolled, a set piece as its line's", () => {
      const scene = makeScene({
        ...stubModelAssets(),
        ground: (baseId, tier, line) => Object.assign(lyingDagger(), { name: `${baseId}:${tier}:${line ?? ''}` }),
      });
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot({ lootId: 'tunic', x: 13, z: 10, contents: { kind: 'item', baseId: 'tunic', tier: 1, rarity: 'common' } });
      scene.showLoot({ lootId: 'raincoat', x: 10, z: 13, contents: { kind: 'item', baseId: 'tunic', tier: 3, rarity: 'common' } });
      scene.showLoot({ lootId: 'hood', x: 7, z: 10, contents: { kind: 'item', baseId: 'cap', tier: 3, rarity: 'uncommon' } });
      scene.showLoot({ lootId: 'wimple', x: 10, z: 7, contents: { kind: 'item', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } });
      expect(['tunic:1:', 'tunic:3:', 'cap:3:', 'cap:3:healer'].map((name) => shown(scene, name).length)).toEqual([1, 1, 1, 1]);
    });

    it("names a drop of armor after its design at the tier it rolled, a set piece after its line's", () => {
      const named = vi.spyOn(LootMarkers.prototype, 'show');
      const scene = makeScene(stubModelAssets());
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot({ lootId: 'raincoat', x: 10, z: 13, contents: { kind: 'item', baseId: 'tunic', tier: 3, rarity: 'common' } });
      scene.showLoot({ lootId: 'wimple', x: 13, z: 10, contents: { kind: 'item', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } });
      expect(named.mock.calls.map(([drop]) => drop.name)).toEqual(["Ferryman's Raincoat", 'Linen Wimple']);
    });

    it("lays a trophy as its kind's model, and one whose kind has none as its name alone", () => {
      const scene = makeScene({ ...stubModelAssets(), trophy: (monsterKind) => (monsterKind === 'ghost' ? lyingDagger() : undefined) });
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot({ lootId: 'wisp', x: 13, z: 10, contents: { kind: 'trophy', monsterKind: 'ghost' } });
      scene.showLoot({ lootId: 'fang', x: 10, z: 13, contents: { kind: 'trophy', monsterKind: 'wolf' } });
      const wisp = scene._viewportPointOfLoot('wisp', 'model')!;
      expect(scene.pressTargetAt(wisp.x, wisp.y)).toEqual({ kind: 'loot', lootId: 'wisp' });
      expect(scene._viewportPointOfLoot('fang', 'model')).toBeUndefined();
      const fang = scene._viewportPointOfLoot('fang', 'label')!;
      expect(scene.pressTargetAt(fang.x, fang.y)).toEqual({ kind: 'loot', lootId: 'fang' });
    });

    it('raises a beam from a rare and an epic drop, glows under an uncommon, a rare, and an epic one, and names each, all in its color', () => {
      expect(RARITY_COLORS).toEqual({ common: 0xf2efe8, uncommon: 0x7aea4b, rare: 0x4998fe, epic: 0xd06fed });
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger, trophy: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      const paintedOn = recordCanvases();
      onTestFinished(() => void vi.restoreAllMocks());
      for (const [index, rarity] of RARITIES.entries()) scene.showLoot(drop(rarity, 4 + index * 3, 4, rarity));
      scene.showLoot({ lootId: 'wisp', x: 16, z: 4, contents: { kind: 'trophy', monsterKind: 'ghost' } });
      expect(shown(scene, LOOT_BEAM_NAME).map((beam) => [beam.parent!.position.x, beam.material.color.getHex()])).toEqual([
        [10, RARITY_COLORS.rare],
        [13, RARITY_COLORS.epic],
      ]);
      expect(shown(scene, LOOT_GLOW_NAME).map((glow) => [glow.parent!.position.x, glow.material.color.getHex()])).toEqual([
        [7, RARITY_COLORS.uncommon],
        [10, RARITY_COLORS.rare],
        [13, RARITY_COLORS.epic],
      ]);
      const names = nameArt(scene).map((art) => paintedOn(art).texts[0]!.color);
      expect(names.slice(0, RARITIES.length)).toEqual(RARITIES.map((rarity) => `#${RARITY_COLORS[rarity].toString(16)}`));
    });

    it('names a stack with how many it holds, and one alone by its name', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      const paintedOn = recordCanvases();
      onTestFinished(() => void vi.restoreAllMocks());
      const fireworks = { kind: 'item', baseId: 'fireworks', tier: 1, rarity: 'common' } as const;
      scene.showLoot({ lootId: 'one', x: 6, z: 10, contents: fireworks });
      scene.showLoot({ lootId: 'five', x: 14, z: 10, contents: { ...fireworks, count: 5 } });
      expect(nameArt(scene).map((art) => paintedOn(art).texts[0]!.text)).toEqual(['Fireworks', 'Fireworks ×5']);
    });

    it("names a trophy on a leather tag with a skull, in no rarity's color, and a drop that takes its marker on a plate again", () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger, trophy: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      const paintedOn = recordCanvases();
      onTestFinished(() => void vi.restoreAllMocks());
      const named = () => nameArt(scene).map(paintedOn);
      const trophy = { texts: [{ text: 'Ghostly Wisp', color: '#ffe9c9' }], fills: [], shapes: ['#7c3d27', '#ffe9c9'] };
      const showTrophy = (): void => scene.showLoot({ lootId: 'wisp', x: 12, z: 10, contents: { kind: 'trophy', monsterKind: 'ghost' } });

      showTrophy();
      expect(named()).toEqual([trophy]);
      scene.removeLoot('wisp', true);
      scene.showLoot(drop('dagger', 12, 10));
      expect(named()).toMatchObject([{ texts: [{ text: 'Dagger', color: `#${RARITY_COLORS.rare.toString(16)}` }], fills: [{ left: 0, top: 0 }], shapes: [] }]);
      scene.removeLoot('dagger', true);
      showTrophy();
      expect(named()).toEqual([trophy]);
    });

    describe('of coins', () => {
      const coins = (lootId: string, amount: number, x: number, z: number): LootMessage => ({ lootId, x, z, contents: { kind: 'coins', amount } });
      const coinModel = (): THREE.Object3D => new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.024, 16), new THREE.MeshStandardMaterial());
      const pouchModel = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4).translate(0, 0.2, 0));
      const coinAssets = { ...stubModelAssets(), coin: (piece: 'coin' | 'pouch') => (piece === 'coin' ? coinModel() : pouchModel()) };

      function coinScene(options: { reducedMotion?: boolean; assets?: ModelAssets; now?: () => number } = {}): WorldScene {
        const scene = new WorldScene(options.assets ?? coinAssets, TEST_REGISTRY, 1, options.reducedMotion ?? false, options.now);
        scene.enterSpace(world());
        scene.placeEntity(player());
        return scene;
      }

      /** The coins of every pile drawn, a mesh each. */
      function piles(scene: WorldScene): THREE.InstancedMesh[] {
        const drawnPiles: THREE.InstancedMesh[] = [];
        scene.scene.getObjectByName(LOOT_MARKERS_NAME)!.traverseVisible((object) => {
          if ((object as THREE.InstancedMesh).isInstancedMesh) drawnPiles.push(object as THREE.InstancedMesh);
        });
        return drawnPiles;
      }

      it('lie in a pile of as many as fit their number, which a plate under it says in the color of no rarity', () => {
        const paintedOn = recordCanvases();
        onTestFinished(() => void vi.restoreAllMocks());
        const scene = coinScene();
        scene.showLoot(coins('few', 10, 6, 10));
        scene.showLoot(coins('pouch', 1200, 14, 10));
        const [few, pouch] = piles(scene).map(({ count }) => count) as [number, number];
        expect(few).toBeLessThan(pouch);
        expect(nameArt(scene).map((art) => paintedOn(art).texts)).toEqual([[{ text: '10', color: '#f7f0dc' }], [{ text: '1,200', color: '#f7f0dc' }]]);
        const at = scene._viewportPointOfLoot('few', 'model')!;
        expect(scene.pressTargetAt(at.x, at.y)).toEqual({ kind: 'loot', lootId: 'few' });
      });

      it('are thrown one by one, and say their number once the last lies still', () => {
        const scene = coinScene();
        scene.showLoot({ ...coins('thrown', 120, 12, 10), from: { x: 10, z: 10 } });
        const inAir = (mesh: THREE.InstancedMesh): boolean => !mesh.frustumCulled;
        const seen: { flies: boolean; named: boolean }[] = [];
        let versionAtRest: number | undefined;
        for (let frame = 0; frame < 180; frame += 1) {
          scene.tick(1 / 60);
          const [pile] = piles(scene);
          const named = nameArt(scene).length === 1;
          seen.push({ flies: inAir(pile!), named });
          if (named) versionAtRest ??= pile!.instanceMatrix.version;
        }
        expect(seen[0]).toEqual({ flies: true, named: false });
        expect(seen.at(-1)).toEqual({ flies: false, named: true });
        expect(seen.filter(({ flies, named }) => flies === named)).toEqual([]);
        expect(piles(scene)[0]!.instanceMatrix.version, 'no coin moves once the pile lies').toBe(versionAtRest);
      });

      it.each<[string, { reducedMotion?: boolean }, (hide: () => void, show: () => void) => void]>([
        ['under reduced motion', { reducedMotion: true }, (_hide, show) => show()],
        [
          'thrown while the tab stalls',
          {},
          (hide, show) => {
            hide();
            show();
          },
        ],
        [
          'in the air as the tab stalls',
          {},
          (hide, show) => {
            show();
            hide();
          },
        ],
      ])('lie at once %s', (_label, options, order) => {
        let now = 0;
        const scene = coinScene({ ...options, now: () => now });
        scene.tick(0.01);
        order(
          () => (now += 2000),
          () => scene.showLoot({ ...coins('thrown', 44, 12, 10), from: { x: 10, z: 10 } }),
        );
        scene.tick(0.01);
        expect([piles(scene)[0]!.frustumCulled, nameArt(scene).length]).toEqual([true, 1]);
      });

      it('go at once as a dreamer picks them up in the air', () => {
        const scene = coinScene();
        scene.showLoot({ ...coins('thrown', 44, 12, 10), from: { x: 10, z: 10 } });
        for (let frame = 0; frame < 20; frame += 1) scene.tick(1 / 60);
        scene.removeLoot('thrown', true);
        expect(piles(scene)).toEqual([]);
      });

      it.each([true, false])('free their instances as they go, taken up %s, and nothing they share', (taken) => {
        const [model, clone] = [coinModel() as THREE.Mesh<THREE.BufferGeometry, THREE.Material>, vi.spyOn(THREE.Material.prototype, 'dispose')];
        onTestFinished(() => clone.mockRestore());
        const shared = vi.spyOn(model.geometry, 'dispose');
        const scene = coinScene({ assets: { ...coinAssets, coin: () => model } });
        let freed = 0;
        for (let round = 0; round < 20; round += 1) {
          scene.showLoot(coins(`pile-${round}`, 44, 12, 10));
          piles(scene)[0]!.addEventListener('dispose', () => (freed += 1));
          scene.removeLoot(`pile-${round}`, taken);
          for (let frame = 0; frame < 40; frame += 1) scene.tick(1 / 60);
          expect(piles(scene)).toEqual([]);
        }
        expect(freed).toBe(20);
        expect(shared).not.toHaveBeenCalled();
        expect(clone.mock.contexts).not.toContain(model.material);
      });

      it('say their number alone until every model they are drawn from is here, a great many waiting for the pouch too', async () => {
        const here = new Set<string>();
        const scene = coinScene({ assets: { ...coinAssets, coin: (piece) => (here.has(piece) ? coinAssets.coin(piece) : undefined) } });
        scene.showLoot(coins('few', 10, 6, 10));
        scene.showLoot(coins('pouch', 600, 14, 10));
        expect([piles(scene).length, nameArt(scene).length]).toEqual([0, 2]);
        here.add('coin');
        await scene.prewarm();
        expect(piles(scene)).toHaveLength(1);
        here.add('pouch');
        await scene.prewarm();
        expect(piles(scene)).toHaveLength(2);
      });

      it('show the picture of a coin on the plates already up as it comes in, and stay without one that fails', async () => {
        for (const fails of [false, true]) {
          let arrive!: () => void;
          vi.spyOn(THREE.ImageLoader.prototype, 'loadAsync').mockImplementation(
            (url) =>
              new Promise((resolve, reject) => {
                if (url.endsWith('/coin.png')) arrive = () => (fails ? reject(new Error('404')) : resolve({ width: 32, height: 32 } as HTMLImageElement));
              }),
          );
          const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
          onTestFinished(() => void vi.restoreAllMocks());
          const scene = coinScene();
          await scene.prewarm(recordingCompiler().renderer);
          scene.showLoot(coins('few', 10, 6, 10));
          const bare = nameArt(scene)[0]!;
          arrive();
          await vi.waitFor(() => expect(fails ? logged.mock.calls.length > 0 : nameArt(scene)[0] !== bare).toBe(true));
          expect(nameArt(scene)[0] === bare).toBe(fails);
        }
      });

      it('lie at rest under their number where their model comes once that stands', async () => {
        let here = false;
        const scene = coinScene({ assets: { ...coinAssets, coin: (piece) => (here ? coinAssets.coin(piece) : undefined) } });
        scene.showLoot({ ...coins('thrown', 44, 12, 10), from: { x: 10, z: 10 } });
        for (let frame = 0; frame < 120 && nameArt(scene).length === 0; frame += 1) scene.tick(1 / 60);
        expect(nameArt(scene)).toHaveLength(1);
        here = true;
        await scene.prewarm();
        scene.tick(1 / 60);
        const drawn = (): number[] => [...piles(scene)[0]!.instanceMatrix.array];
        const first = drawn();
        for (let frame = 0; frame < 30; frame += 1) {
          scene.tick(1 / 60);
          expect(drawn()).toEqual(first);
        }
      });
    });

    it('brightens and dims a rare and an epic beam together, and holds them steady under reduced motion', () => {
      for (const reducedMotion of [false, true]) {
        const scene = new WorldScene({ ...stubModelAssets(), ground: lyingDagger }, TEST_REGISTRY, 1, reducedMotion);
        scene.enterSpace(world());
        scene.placeEntity(player());
        scene.showLoot(drop('rare', 12, 10));
        scene.showLoot(drop('epic', 14, 10, 'epic'));
        const opacities = [0.3, 0.6, 0.6].map((seconds) => {
          scene.tick(seconds);
          const [rare, epic] = shown(scene, LOOT_BEAM_NAME).map((beam) => beam.material.opacity);
          expect(epic).toBe(rare);
          return rare;
        });
        expect(new Set(opacities).size, `reduced motion ${reducedMotion}`).toBe(reducedMotion ? 1 : 3);
      }
    });

    /** `dropsAround`, its ground models in `laid` ('under' first, then 'open'), on a wall clock that `tick` moves in steps of 50 ms and `hide` moves alone. */
    function fading(reducedMotion = false): {
      scene: WorldScene;
      laid: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[];
      tick: (seconds: number) => void;
      hide: (ms: number) => void;
    } {
      let wallMs = 0;
      const laid: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
      const ground = (): THREE.Mesh => laid[laid.push(lyingDagger() as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>) - 1]!;
      const scene = dropsAround(new WorldScene({ ...stubModelAssets(), ground }, TEST_REGISTRY, 1, reducedMotion, () => wallMs));
      const tick = (seconds: number): void => {
        for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.05) {
          wallMs += 50;
          scene.tick(0.05);
        }
      };
      return { scene, laid, tick, hide: (ms) => (wallMs += ms) };
    }

    /** Whether `object` is drawn among the drops. */
    function drawn(scene: WorldScene, object: THREE.Object3D): boolean {
      let found = false;
      scene.scene.getObjectByName(LOOT_MARKERS_NAME)!.traverseVisible((each) => {
        if (each === object) found = true;
      });
      return found;
    }

    /** The marker a drop's model lies in: the model's holder's toss's parent. */
    const markerOf = (model: THREE.Object3D): THREE.Object3D => model.parent!.parent!.parent!;

    /** Every mesh drawn in a marker, by name, with its material's opacity. */
    function opacities(marker: THREE.Object3D): [string, number][] {
      const meshes: [string, number][] = [];
      marker.traverseVisible((object) => {
        const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        if (mesh.isMesh) meshes.push([mesh.name, mesh.material.opacity]);
      });
      return meshes;
    }

    it('fades out where it lay once gone, taking no press meanwhile, and is gone once clear', () => {
      const { scene, laid, tick } = fading();
      const model = laid[1]!;
      const { material } = model;
      const pressed = [scene._viewportPointOfLoot('open', 'model')!, scene._viewportPointOfLoot('open', 'label')!];
      scene.removeLoot('open', false);
      expect(scene._viewportPointOfLoot('open', 'model')).toBeUndefined();
      for (const point of pressed) expect(scene.pressTargetAt(point.x, point.y)).toMatchObject({ kind: 'ground' });
      const clone = model.material;
      expect(clone).not.toBe(material);

      tick(LOOT_FADE_SECONDS - 0.05);
      expect(drawn(scene, model)).toBe(true);
      expect(shown(scene, LOOT_BEAM_NAME)).toHaveLength(2);
      expect(clone.opacity).toBeGreaterThan(0);
      expect(clone.opacity).toBeLessThan(1);
      expect(material.opacity).toBe(1);
      for (const point of pressed) expect(scene.pressTargetAt(point.x, point.y)).toMatchObject({ kind: 'ground' });

      tick(0.1);
      expect(drawn(scene, model)).toBe(false);
      expect(shown(scene, LOOT_BEAM_NAME)).toHaveLength(1);
      expect(model.material).toBe(material);
    });

    it('is gone at once, with nothing fading, once a dreamer picks it up', () => {
      const { scene, laid } = fading();
      const model = laid[1]!;
      const { material } = model;
      scene.removeLoot('open', true);
      expect(scene._viewportPointOfLoot('open', 'model')).toBeUndefined();
      expect(drawn(scene, model)).toBe(false);
      expect(shown(scene, LOOT_BEAM_NAME)).toHaveLength(1);
      expect(model.material).toBe(material);
    });

    it('draws a drop shown again under the same id while it fades whole, beside the fading one', () => {
      const { scene, laid, tick } = fading();
      const faded = markerOf(laid[0]!);
      scene.removeLoot('under', false);
      tick(0.25);
      scene.showLoot(drop('under', 13, 10));
      const again = markerOf(laid.at(-1)!);
      expect(again).not.toBe(faded);
      expect(opacities(again)).toEqual(opacities(markerOf(laid[1]!)));

      tick(LOOT_FADE_SECONDS);
      expect(opacities(again)).toEqual(opacities(markerOf(laid[1]!)));
      expect(scene._viewportPointOfLoot('under', 'label')).toBeDefined();
    });

    it('is gone on the tick a stall ends', () => {
      const { scene, laid, tick, hide } = fading();
      const { material } = laid[1]!;
      scene.removeLoot('open', false);
      tick(0.2);
      const cloneDispose = vi.spyOn(laid[1]!.material, 'dispose');
      hide(2000);
      scene.tick(0.01);
      expect(drawn(scene, laid[1]!)).toBe(false);
      expect(cloneDispose).toHaveBeenCalled();
      expect(laid[1]!.material).toBe(material);
    });

    it('puts back what a fading drop drew with and disposes its clones as a new space starts, so the next drop in its marker draws whole', () => {
      const { scene, laid, tick } = fading();
      const marker = markerOf(laid[0]!);
      const parts = [laid[0]!, marker.getObjectByName(LOOT_BEAM_NAME)!, marker.getObjectByName(LOOT_GLOW_NAME)!] as THREE.Mesh<
        THREE.BufferGeometry,
        THREE.Material
      >[];
      marker.traverse((object) => {
        const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        if (mesh.isMesh && mesh.material.depthTest === false) parts.push(mesh);
      });
      expect(parts).toHaveLength(4);
      const materials = parts.map((part) => part.material);
      scene.removeLoot('under', false);
      tick(0.25);
      const disposes = parts.map((part) => vi.spyOn(part.material, 'dispose'));

      const restored = (): boolean => parts.every((part, index) => part.material === materials[index]);

      scene.enterSpace(world('EdariaInn'));
      expect(restored()).toBe(true);
      for (const dispose of disposes) expect(dispose).toHaveBeenCalled();

      scene.placeEntity(player());
      scene.showLoot(drop('next', 10, 12));
      expect(markerOf(laid.at(-1)!)).toBe(marker);
      expect(drawn(scene, parts[1]!)).toBe(true);
      expect(restored()).toBe(true);
    });

    it('waits for a free marker beyond the pool, the newer of two drops as far from the player, and takes the first one freed, once its drop has faded or at once under reduced motion', () => {
      for (const reducedMotion of [false, true]) {
        const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 1, reducedMotion, () => 0);
        scene.enterSpace(world());
        scene.placeEntity(player());
        for (let index = 0; index <= LOOT_MARKER_POOL_SIZE; index += 1) scene.showLoot(drop(`loot-${index}`, 2 + index, 4));
        const waiting = `loot-${LOOT_MARKER_POOL_SIZE}`;
        expect(scene._viewportPointOfLoot(waiting, 'label')).toBeUndefined();
        scene.removeLoot('loot-3', false);
        expect(scene._viewportPointOfLoot('loot-3', 'label')).toBeUndefined();
        if (!reducedMotion) {
          expect(scene._viewportPointOfLoot(waiting, 'label')).toBeUndefined();
          for (let elapsed = 0; elapsed < LOOT_FADE_SECONDS - 0.1; elapsed += 0.05) scene.tick(0.05);
          expect(scene._viewportPointOfLoot(waiting, 'label')).toBeUndefined();
          scene.tick(0.1);
        }
        expect(scene._viewportPointOfLoot(waiting, 'label'), `reduced motion ${reducedMotion}`).toBeDefined();
      }
    });

    it('draws the drops nearest the player while more lie than the pool holds, and chooses them again as the player walks', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      // The pool's worth of older drops lie along the north edge, the first furthest from the player at (10, 10).
      for (let index = 0; index < LOOT_MARKER_POOL_SIZE; index += 1) scene.showLoot(drop(`far-${index}`, 1 + index, 1));
      scene.showLoot(drop('near', 11, 10));
      const drawn = (): string[] =>
        ['near', ...Array.from({ length: LOOT_MARKER_POOL_SIZE }, (_, index) => `far-${index}`)].filter(
          (lootId) => scene._viewportPointOfLoot(lootId, 'label') !== undefined,
        );

      expect(drawn()).toHaveLength(LOOT_MARKER_POOL_SIZE);
      expect(drawn()).not.toContain('far-0');
      for (const part of ['label', 'model'] as const) {
        const near = scene._viewportPointOfLoot('near', part)!;
        expect(scene.pressTargetAt(near.x, near.y), part).toEqual({ kind: 'loot', lootId: 'near' });
      }

      // Walking toward the first of them hands it the marker of the one now furthest.
      scene.updatePosition('self', { x: 2, z: 3 }, 0, 270);
      scene.tick(1 / 60);
      expect(drawn()).toHaveLength(LOOT_MARKER_POOL_SIZE);
      expect(drawn()).toContain('far-0');
      expect(drawn()).not.toContain('far-15');
      const first = scene._viewportPointOfLoot('far-0', 'label')!;
      expect(scene.pressTargetAt(first.x, first.y)).toEqual({ kind: 'loot', lootId: 'far-0' });
    });

    it('chooses the drops it draws again once a waiting one lies a quarter meter nearer than a drawn one, and trades no marker over less', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      for (let index = 0; index < LOOT_MARKER_POOL_SIZE - 1; index += 1)
        scene.showLoot(drop(`near-${index}`, 9 + (index % 5) * 0.5, 11 + Math.floor(index / 5) * 0.5));
      // As far from the player at (10, 10) as each other: the older takes the last marker.
      scene.showLoot(drop('west', 5, 10));
      scene.showLoot(drop('east', 15, 10));
      const drawn = (): [boolean, boolean] => [
        scene._viewportPointOfLoot('west', 'label') !== undefined,
        scene._viewportPointOfLoot('east', 'label') !== undefined,
      ];
      expect(drawn()).toEqual([true, false]);

      // Shifting either way by a tenth of a meter, the east drop is at most 0.2 m nearer, inside the margin, and the marker stays.
      for (const x of [10.1, 9.9, 10.1, 10, 10.1]) {
        scene.updatePosition('self', { x, z: 10 }, 0, 90);
        scene.tick(1 / 60);
        expect(drawn(), `at ${x}`).toEqual([true, false]);
      }

      // At (10.2, 10) it is 0.4 m nearer, and takes the marker.
      scene.updatePosition('self', { x: 10.2, z: 10 }, 0, 90);
      scene.tick(1 / 60);
      expect(drawn()).toEqual([false, true]);
      // Back a tenth, the west drop is no nearer, and nothing trades back.
      for (const x of [10.1, 10.2, 10.1]) {
        scene.updatePosition('self', { x, z: 10 }, 0, 270);
        scene.tick(1 / 60);
        expect(drawn(), `at ${x}`).toEqual([false, true]);
      }
    });

    it('draws a drop that comes to the feet of a player among a cluster of drops once it lies a margin nearer than a drawn one', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      // Thrown drops lie about a meter round the player at (10, 10): one more than the pool holds, the newest waiting.
      const ring = Array.from({ length: LOOT_MARKER_POOL_SIZE + 1 }, (_, index) => {
        const angle = (index / (LOOT_MARKER_POOL_SIZE + 1)) * Math.PI * 2;
        return drop(`ring-${index}`, 10 + Math.cos(angle) * (1 + index * 0.01), 10 + Math.sin(angle) * (1 + index * 0.01));
      });
      for (const loot of ring) scene.showLoot(loot);
      const waiting = ring.at(-1)!;
      expect(scene._viewportPointOfLoot(waiting.lootId, 'label')).toBeUndefined();

      // Six tenths of a meter toward it, it lies 0.56 m away and every drawn drop beyond it lies further.
      const toward = Math.atan2(waiting.z - 10, waiting.x - 10);
      scene.updatePosition('self', { x: 10 + Math.cos(toward) * 0.6, z: 10 + Math.sin(toward) * 0.6 }, 0, 0);
      scene.tick(1 / 60);
      const label = scene._viewportPointOfLoot(waiting.lootId, 'label')!;
      expect(scene.pressTargetAt(label.x, label.y)).toEqual({ kind: 'loot', lootId: waiting.lootId });
    });

    it('hands the marker a far drop in the air held to a nearer drop waiting once it lands, the player standing still', () => {
      for (const stall of [false, true]) {
        let now = 0;
        const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger }, () => now);
        scene.enterSpace(world());
        scene.placeEntity(player());
        for (let index = 0; index < LOOT_MARKER_POOL_SIZE - 1; index += 1)
          scene.showLoot(drop(`near-${index}`, 9 + (index % 5) * 0.5, 11 + Math.floor(index / 5) * 0.5));
        scene.showLoot({ ...drop('thrown', 2, 2), from: { x: 2.5, z: 2 } });
        scene.showLoot(drop('waiting', 10, 14));
        expect(scene._viewportPointOfLoot('thrown', 'label')).toBeDefined();
        expect(scene._viewportPointOfLoot('waiting', 'label')).toBeUndefined();

        if (stall) {
          // A hidden tab draws no frame for two seconds; the drop lies where it fell on the first frame back.
          now = 2000;
          scene.tick(2);
        } else {
          for (let frame = 0; frame < 60; frame += 1) {
            now += 1000 / 60;
            scene.tick(1 / 60);
          }
        }
        expect(scene._viewportPointOfLoot('thrown', 'label'), `stalled ${stall}`).toBeUndefined();
        expect(scene._viewportPointOfLoot('waiting', 'label'), `stalled ${stall}`).toBeDefined();
      }
    });

    it('keeps the marker of a drop in the air until it lands, whatever comes nearer meanwhile', () => {
      const scene = makeScene({ ...stubModelAssets(), ground: lyingDagger });
      scene.enterSpace(world());
      scene.placeEntity(player());
      scene.showLoot({ ...drop('thrown', 4, 4), from: { x: 4.5, z: 4 } });
      for (let index = 0; index < LOOT_MARKER_POOL_SIZE; index += 1)
        scene.showLoot(drop(`near-${index}`, 10 + (index % 4) * 0.5, 11 + Math.floor(index / 4) * 0.5));
      expect(scene._viewportPointOfLoot('thrown', 'label')).toBeDefined();
      expect(scene._viewportPointOfLoot('near-15', 'label')).toBeUndefined();

      for (let frame = 0; frame < 60; frame += 1) scene.tick(1 / 60);
      scene.updatePosition('self', { x: 10, z: 11 }, 0, 0);
      scene.tick(1 / 60);
      expect(scene._viewportPointOfLoot('thrown', 'label')).toBeUndefined();
      expect(scene._viewportPointOfLoot('near-15', 'label')).toBeDefined();
    });
  });

  describe('a door', () => {
    const registry = bundledModelRegistry();
    const committed = loadSectorFixtures().map(sectorView);
    const rooms = committed.filter((each) => each.kind === 'interior');
    /** Each space of the committed world: the outdoor sectors together, then each room alone. */
    const spaces = [committed.filter((each) => each.kind === 'outdoor'), ...rooms.map((room) => [room])];
    /** A room's door in a wall the camera sees: the crypt's to the burial chamber, the Hive Combs' to the Queen's Cell, and the Gnawed Hall's to the Sunmane. */
    const roomDoorsSeen = ['GraveyardCrypt/to-graveyardburialchamber', 'HiveCombs/royal', 'GnawedHall/to-sunmanesrest'];
    /** The doors whose way out faces the camera: every outdoor door, and a room's door in a wall the camera sees. */
    const facingCamera = (door: ClientDoor): boolean =>
      !rooms.some((room) => room.name === door.sector) || roomDoorsSeen.includes(`${door.sector}/${door.doorId}`);

    /**
     * The client's world of each space, by its id, built the first time a test asks for it. A scene
     * only reads it, so every test shares it, while each test draws it in a scene of its own.
     */
    const worlds = new Map<string, ClientWorld>();
    /** A press reads no walk raster, and rastering every committed outdoor sector inline costs seconds, so these worlds raster none. */
    const noWalkRasters = { rasterize: () => {} };

    /** A scene holding one space of the committed world, and the doors the client holds there. */
    function committedSpace(sectors: readonly SectorView[], assets = stubModelAssets()): { scene: WorldScene; entered: ClientWorld } {
      const spaceId = sectors[0]!.kind === 'outdoor' ? OUTDOOR_SPACE_ID : sectors[0]!.name;
      let entered = worlds.get(spaceId);
      if (entered === undefined) {
        entered = new ClientWorld(spaceId, registry, noWalkRasters);
        for (const each of sectors) entered.addSector(each, outdoorDoorIds(each, committed));
        worlds.set(spaceId, entered);
      }
      const scene = new WorldScene(assets, registry, 1, false);
      scene.enterSpace(entered);
      for (const each of sectors) scene.addSector(each, outdoorDoorIds(each, committed));
      return { scene, entered };
    }

    /** Frames the camera on a door, the player standing where a body coming out of it does. */
    function frameOn(scene: WorldScene, door: ClientDoor): void {
      scene.placeEntity(player({ position: door.resolved.arrival }));
    }

    /** Where a point is drawn, given meters out from the doorway, across it to its right, and up from the ground it stands on. */
    function doorPoint(scene: WorldScene, entered: ClientWorld, door: ClientDoor, out: number, across: number, up: number): THREE.Vector3 {
      const { doorway, arrival } = door.resolved;
      const away = distance(doorway, arrival);
      const outward = { x: (arrival.x - doorway.x) / away, z: (arrival.z - doorway.z) / away };
      const floor = groundHeightAt(entered.collision, doorway);
      return viewportOf(scene, doorway.x + outward.x * out - outward.z * across, floor + up, doorway.z + outward.z * out + outward.x * across);
    }

    /** How wide a door's doorway is: its trigger's two sides, less the one that is its depth. */
    const doorwayWidth = (door: ClientDoor): number => door.resolved.trigger.width + door.resolved.trigger.depth - SOMNIO_CONSTANTS.doorTriggerDepth;
    const DEPTH = SOMNIO_CONSTANTS.doorTriggerDepth;

    it('is pressed at the point it reports and at its widened edges, upright where its way out faces the camera and on the floor where it faces away', () => {
      const facing: string[] = [];
      const doors: ClientDoor[] = [];
      for (const space of spaces) {
        const { scene, entered } = committedSpace(space);
        doors.push(...entered.doors);
        for (const door of entered.doors) {
          frameOn(scene, door);
          const picked = { kind: 'door', sector: door.sector, doorId: door.doorId };
          const reported = scene._viewportPointOfDoor(door.sector, door.doorId);
          expect(reported, `${door.sector}/${door.doorId}`).toBeDefined();
          expect(scene.pressTargetAt(reported!.x, reported!.y)).toEqual(picked);
          const edge = doorwayWidth(door) / 2 + 0.6 - 0.02;
          for (const across of [-edge, edge]) {
            const point = doorPoint(scene, entered, door, DEPTH / 2, across, 0);
            expect(scene.pressTargetAt(point.x, point.y), `${door.sector}/${door.doorId} at ${across}`).toEqual(picked);
          }
          const toward = offsetDirection();
          const { doorway, arrival } = door.resolved;
          if ((arrival.x - doorway.x) * toward.x + (arrival.z - doorway.z) * toward.z > 0) facing.push(`${door.sector}/${door.doorId}`);
        }
      }
      expect(doors).toHaveLength(72);
      expect(facing).toEqual(doors.filter(facingCamera).map((door) => `${door.sector}/${door.doorId}`));
    });

    it("is pressed inside the doorway's upright box where its way out faces the camera, a raised doorway's too, and not where it faces away", () => {
      for (const [space, doorId, picked] of [
        ['GraveyardCrypt', 'to-graveyardburialchamber', true],
        ['outdoors', 'to-edarialibrary', true],
        ['EdariaShop', 'exit', false],
      ] as const) {
        const { scene, entered } = committedSpace(space === 'outdoors' ? spaces[0]! : committed.filter((each) => each.name === space));
        const door = entered.doors.find((candidate) => candidate.doorId === doorId)!;
        frameOn(scene, door);
        const inside = doorPoint(scene, entered, door, DEPTH / 2, 0, 1.5);
        expect(scene.pressTargetAt(inside.x, inside.y)?.kind === 'door', doorId).toBe(picked);
      }
    });

    it("leaves a room's floor past the trigger of an exit facing away to the ground", () => {
      for (const room of rooms) {
        const { scene, entered } = committedSpace([room]);
        for (const door of entered.doors.filter((each) => !facingCamera(each))) {
          frameOn(scene, door);
          const floor = doorPoint(scene, entered, door, 1.5, 0, 0);
          expect(scene.pressTargetAt(floor.x, floor.y), `${door.sector}/${door.doorId}`).toMatchObject({ kind: 'ground' });
        }
      }
    });

    it("leaves the shop's roof away from its doorway to the ground", () => {
      const { scene, entered } = committedSpace(spaces[0]!);
      const door = entered.doors.find((candidate) => candidate.doorId === 'to-edariashop')!;
      frameOn(scene, door);
      const roof = doorPoint(scene, entered, door, -3, 0, 4);
      expect(scene.pressTargetAt(roof.x, roof.y)).toMatchObject({ kind: 'ground' });
    });

    it('is pressed after a body standing in its doorway, and then reports a point the body leaves exposed, if any', () => {
      /** A body as tall as a dreamer's. */
      const standing = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.4, 0.3).translate(0, 1.2, 0));
      const { scene, entered } = committedSpace(spaces[0]!, { ...stubModelAssets(), character: standing });
      const door = entered.doors.find((candidate) => candidate.doorId === 'to-edariashop')!;
      frameOn(scene, door);
      const middle = scene._viewportPointOfDoor(door.sector, door.doorId)!;
      const { doorway, arrival } = door.resolved;
      scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: (doorway.x * 3 + arrival.x) / 4, z: (doorway.z * 3 + arrival.z) / 4 } }));
      expect(scene.pressTargetAt(middle.x, middle.y)).toEqual({ kind: 'entity', entityId: 'bren' });
      const exposed = scene._viewportPointOfDoor(door.sector, door.doorId);
      if (exposed !== undefined) expect(scene.pressTargetAt(exposed.x, exposed.y)).toEqual({ kind: 'door', sector: door.sector, doorId: door.doorId });
      expect(exposed).not.toEqual(middle);
    });

    it("reports a point of the shop's door where only part of its doorway is in view, and is pressed there", () => {
      const { scene, entered } = committedSpace(spaces[0]!);
      const door = entered.doors.find((candidate) => candidate.doorId === 'to-edariashop')!;
      scene.placeEntity(player({ position: { x: 28.62, z: 20 } }));
      const middle = { foot: doorPoint(scene, entered, door, DEPTH / 2, 0, 0), halfway: doorPoint(scene, entered, door, DEPTH / 2, 0, 1.1) };
      expect([middle.foot.y < 1, middle.halfway.y > 1]).toEqual([true, true]);

      const reported = scene._viewportPointOfDoor(door.sector, door.doorId);
      expect(reported).toBeDefined();
      expect([Math.abs(reported!.x) <= 1, Math.abs(reported!.y) <= 1]).toEqual([true, true]);
      expect(scene.pressTargetAt(reported!.x, reported!.y)).toEqual({ kind: 'door', sector: door.sector, doorId: door.doorId });
    });

    it.each([
      { x: 25.12, z: 23.8 },
      { x: 25.12, z: 24.1 },
    ])(
      "reports a point of the shop's door in a wide window where only the floor before its doorway is in view, the player at %o, and is pressed there",
      (position) => {
        const { scene, entered } = committedSpace(spaces[0]!);
        const door = entered.doors.find((candidate) => candidate.doorId === 'to-edariashop')!;
        scene.setViewportSize(1600, 900);
        scene.placeEntity(player({ position }));
        const doorwayFoot = doorPoint(scene, entered, door, 0, -doorwayWidth(door) / 2 - 0.6, 0);
        const outerFoot = doorPoint(scene, entered, door, DEPTH - 0.03, -doorwayWidth(door) / 2 - 0.6, 0.02);
        expect([doorwayFoot.y > 1, Math.abs(outerFoot.x) < 1 && Math.abs(outerFoot.y) < 1]).toEqual([true, true]);

        const reported = scene._viewportPointOfDoor(door.sector, door.doorId);
        expect(reported).toBeDefined();
        expect([Math.abs(reported!.x) <= 1, Math.abs(reported!.y) <= 1]).toEqual([true, true]);
        expect(scene.pressTargetAt(reported!.x, reported!.y)).toEqual({ kind: 'door', sector: door.sector, doorId: door.doorId });
      },
    );

    it("stands a shut door's plate at its doorway's top, over the doorway's own raised ground", () => {
      const { scene, entered } = committedSpace(spaces[0]!);
      const door = entered.doors.find((candidate) => candidate.doorId === 'to-edarialibrary')!;
      frameOn(scene, door);
      const { doorway } = door.resolved;
      const floor = groundHeightAt(entered.collision, doorway);
      expect(floor).toBeGreaterThan(0.1);
      scene.showRefusal({ kind: 'doorClosed', sector: door.sector, doorId: door.doorId });
      const foot = refusalPlate(scene, 'doorClosed')!.parent!.getWorldPosition(new THREE.Vector3());
      expect(foot.x).toBeCloseTo(doorway.x, 6);
      expect(foot.y).toBeCloseTo(floor + 2.2, 6);
      expect(foot.z).toBeCloseTo(doorway.z, 6);
      scene.showRefusal({ kind: 'doorClosed', sector: door.sector, doorId: 'no-such-door' });
      expect(refusalPlate(scene, 'doorClosed')!.parent!.getWorldPosition(new THREE.Vector3())).toEqual(foot);
    });

    describe('under a fixture or a drop', () => {
      /** A door facing the camera at (5, 2), its trigger reaching 0.58 m south of it. */
      const doorSector = sector({
        placements: [{ id: 'door-1', modelId: 'door', x: 5, z: 2, yaw: 180, elevation: 0 }, placement('board-1', 'box', { x: 5.6, z: 2.3 })],
        doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'Hall', door: 'entry' } }],
        fixtures: [{ id: 'fixture-1', placement: 'board-1', service: 'bountyBoard' }],
      });
      const DOOR = { kind: 'door', sector: 'EdariaSquare', doorId: 'exit' };

      function doorScene(): WorldScene {
        const scene = makeScene({
          ...resolvingAssets(),
          object: (id) => (id === 'box' ? new THREE.Mesh(new THREE.BoxGeometry(0.6, 1, 0.3).translate(0, 0.5, 0)) : undefined),
          ground: () => new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.1).translate(0, 0.025, 0)),
        });
        const entered = world();
        scene.enterSpace(entered);
        entered.addSector(doorSector);
        scene.addSector(doorSector);
        scene.placeEntity(player({ position: { x: 5, z: 4 } }));
        scene.showLoot({ lootId: 'dagger', x: 4.3, z: 2.05, contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'rare' } });
        // As a frame's render would before the press.
        scene.scene.updateMatrixWorld();
        return scene;
      }

      it.each([
        ["a fixture's model", { x: 5.6, y: 0.5, z: 2.3 }, { kind: 'fixture', carrierId: 'fixture:EdariaSquare/fixture-1' }],
        ["a drop's model", { x: 4.3, y: 0.02, z: 2.05 }, { kind: 'loot', lootId: 'dagger' }],
      ])('is pressed after %s standing over it', (_label, at, winner) => {
        const scene = doorScene();
        const point = viewportOf(scene, at.x, at.y, at.z);
        expect(scene.doorAt(point.x, point.y)).toEqual({ sector: DOOR.sector, doorId: DOOR.doorId });
        expect(scene.pressTargetAt(point.x, point.y)).toEqual(winner);
      });

      it("is pressed after a drop's name standing over it", () => {
        const scene = doorScene();
        const label = scene._viewportPointOfLoot('dagger', 'label')!;
        expect(scene.doorAt(label.x, label.y)).toEqual({ sector: DOOR.sector, doorId: DOOR.doorId });
        expect(scene.pressTargetAt(label.x, label.y)).toEqual({ kind: 'loot', lootId: 'dagger' });
      });

      it("shows each refusal as one plate drawing through the world with the drop's name's settings, and neither after a door", () => {
        const scene = doorScene();
        scene.showRefusal({ kind: 'bagFull', lootId: 'dagger' });
        scene.showRefusal({ kind: 'doorClosed', sector: DOOR.sector, doorId: DOOR.doorId });
        const settings = ({ transparent, depthTest, depthWrite, toneMapped }: THREE.Material) => ({ transparent, depthTest, depthWrite, toneMapped });
        const label = scene.scene.getObjectByName(LOOT_LABEL_NAME)!.children[0] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
        for (const kind of ['bagFull', 'doorClosed'] as const) {
          const plate = refusalPlate(scene, kind)!;
          expect(plate.parent!.children, kind).toEqual([plate]);
          expect(plate.children, kind).toEqual([]);
          expect(plate.parent!.visible, kind).toBe(true);
          expect(settings(plate.material), kind).toEqual(settings(label.material));
          expect(plate.material.map, kind).not.toBeNull();
        }

        scene.enterSpace(world());
        expect([refusalPlate(scene, 'bagFull')!.parent!.visible, refusalPlate(scene, 'doorClosed')!.parent!.visible]).toEqual([false, false]);
      });
    });
  });

  it('rings the target, and frees the ring when another is chosen, none is, or the entity leaves', () => {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: 12, z: 10 } }));
    scene.placeEntity(player({ id: 'cara', kind: 'peer', position: { x: 8, z: 10 } }));

    scene.showSelection('bren', PLAIN_MARK);
    expect(rings(scene).map((ring) => ring.parent?.position.x)).toEqual([12]);

    scene.showSelection('cara', PLAIN_MARK);
    expect(rings(scene).map((ring) => ring.parent?.position.x)).toEqual([8]);
    scene.showSelection(undefined, PLAIN_MARK);
    expect(rings(scene)).toEqual([]);

    scene.showSelection('nobody', PLAIN_MARK);
    expect(rings(scene)).toEqual([]);
    scene.showSelection('bren', PLAIN_MARK);
    scene.removeEntity('bren');
    expect(rings(scene)).toEqual([]);
  });

  it('draws the target in green, in gold while slot 1 acts on it, and as a reticle with four ticks pointing in while the gaze is locked, swapping at once each way', () => {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: 12, z: 10 } }));
    const colorOf = (mesh: THREE.Mesh): number => (mesh.material as THREE.MeshBasicMaterial).color.getHex();

    scene.showSelection('bren', PLAIN_MARK);
    const [plain] = rings(scene);
    expect(plain!.children).toEqual([]);
    scene.showSelection('bren', { ...PLAIN_MARK });
    expect(rings(scene)).toEqual([plain]);

    const disposePlain = vi.spyOn(plain!.geometry, 'dispose');
    scene.showSelection('bren', { locked: true, acting: false });
    const [reticle] = rings(scene);
    expect(disposePlain).toHaveBeenCalled();
    expect(reticle).not.toBe(plain);
    expect(reticle!.parent?.position.x).toBe(12);
    expect(colorOf(reticle!)).toBe(colorOf(plain!));
    const [ticks] = reticle!.children as THREE.Mesh[];
    expect(reticle!.children).toHaveLength(1);
    expect(ticks!.material).toBe(reticle!.material);
    expect(ticks!.geometry.getAttribute('position').count).toBe(12);
    const ring = reticle!.geometry as THREE.RingGeometry;
    const outer = ring.parameters.outerRadius;
    const inner = ring.parameters.innerRadius;
    const position = ticks!.geometry.getAttribute('position');
    for (let tick = 0; tick < 4; tick += 1) {
      const radius = (vertex: number): number => Math.hypot(position.getX(tick * 3 + vertex), position.getY(tick * 3 + vertex));
      // The tip lies on the ring's band and the base outside it, so each tick points in.
      expect(radius(0)).toBeGreaterThan(inner);
      expect(radius(0)).toBeLessThan(outer);
      expect(Math.min(radius(1), radius(2))).toBeGreaterThan(outer);
    }

    scene.showSelection('bren', { locked: true, acting: true });
    const [acting] = rings(scene);
    expect(acting!.children).toHaveLength(1);
    expect(colorOf(acting!)).not.toBe(colorOf(plain!));

    const disposeTicks = vi.spyOn((acting!.children[0] as THREE.Mesh).geometry, 'dispose');
    const disposeMaterial = vi.spyOn(acting!.material as THREE.Material, 'dispose');
    scene.showSelection('bren', { locked: false, acting: true });
    expect(rings(scene)).toHaveLength(1);
    expect(rings(scene)[0]!.children).toEqual([]);
    expect(colorOf(rings(scene)[0]!)).toBe(colorOf(acting!));
    expect(disposeTicks).toHaveBeenCalled();
    expect(disposeMaterial).toHaveBeenCalledTimes(1);
  });
});

describe('the queue behind the target', () => {
  /** A dot of the trail is a flat octagon 0.05 m in radius, drawn as six triangles. */
  const DOT_VERTICES = 18;
  const DOT_RADIUS = 0.05;
  /** Clear of the 4.3 cm top of a rug or a door mat. */
  const LIFT = 0.06;

  const colorOf = (mesh: THREE.Mesh): number => (mesh.material as THREE.MeshBasicMaterial).color.getHex();

  /** A scene over `daisSector` with the player at (10, 10) and a Ghost at each of `ghosts`, by id. */
  function queueing(ghosts: Record<string, Point>): WorldScene {
    const scene = sceneWithGround();
    scene.placeEntity(player());
    for (const [id, position] of Object.entries(ghosts)) scene.placeEntity(player({ id, kind: 'monster', name: 'Ghost', position }));
    return scene;
  }

  /** Each queue's trail: a mesh hung straight on the scene whose dots are written in place. */
  function trails(scene: WorldScene): THREE.Mesh[] {
    return scene.scene.children.filter(
      (child): child is THREE.Mesh =>
        (child as THREE.Mesh).isMesh && ((child as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute).usage === THREE.DynamicDrawUsage,
    );
  }

  /** How far a ring reaches from its middle: its outer edge, or for a reticle the tips of its ticks. */
  function reachOf(ring: THREE.Mesh): number {
    const tick = ring.children[0] as THREE.Mesh | undefined;
    if (tick === undefined) return (ring.geometry as THREE.RingGeometry).parameters.outerRadius;
    const corners = tick.geometry.getAttribute('position');
    let reach = 0;
    for (let vertex = 0; vertex < corners.count; vertex += 1) reach = Math.max(reach, Math.hypot(corners.getX(vertex), corners.getY(vertex)));
    return reach;
  }

  /**
   * Whether the trail's bounding sphere, which three culls it by, holds every corner the trail draws,
   * and stands at the middle of its dots, which three sorts it by.
   */
  function expectBoundedByDots(trail: THREE.Mesh): void {
    const sphere = trail.geometry.boundingSphere!;
    const center = new THREE.Box3().setFromPoints(dots(trail)).getCenter(new THREE.Vector3());
    expect(sphere.center.distanceTo(center)).toBeCloseTo(0, 5);
    const position = trail.geometry.getAttribute('position');
    const { start, count } = trail.geometry.drawRange;
    for (let vertex = start; vertex < start + count; vertex += 1) {
      expect(new THREE.Vector3().fromBufferAttribute(position, vertex).distanceTo(sphere.center)).toBeLessThanOrEqual(sphere.radius + 1e-5);
    }
  }

  /** The middle of each dot the trail draws, its octagon's corners lying round it at its height. */
  function dots(trail: THREE.Mesh): THREE.Vector3[] {
    const position = trail.geometry.getAttribute('position');
    const { start, count } = trail.geometry.drawRange;
    const found: THREE.Vector3[] = [];
    for (let first = start; first < start + count; first += DOT_VERTICES) {
      const box = new THREE.Box3();
      for (let vertex = first; vertex < first + DOT_VERTICES; vertex += 1) box.expandByPoint(new THREE.Vector3().fromBufferAttribute(position, vertex));
      found.push(box.getCenter(new THREE.Vector3()));
    }
    return found;
  }

  it("rings each queued nightmare faintly in the target ring's color, keeping the ring of one still queued", () => {
    const scene = queueing({ 'monster:1': { x: 12, z: 10 }, 'monster:2': { x: 12, z: 13 }, 'monster:3': { x: 8, z: 13 } });
    const drawn = (): { at: number[]; opacity: number; color: number }[] =>
      rings(scene).map((ring) => ({
        at: [ring.parent!.position.x, ring.parent!.position.z],
        opacity: (ring.material as THREE.MeshBasicMaterial).opacity,
        color: colorOf(ring),
      }));
    scene.showSelection('monster:1', PLAIN_MARK);
    const green = colorOf(rings(scene)[0]!);

    scene.showQueue(['monster:2', 'monster:3']);
    expect(drawn()).toEqual([
      { at: [12, 10], opacity: 0.9, color: green },
      { at: [12, 13], opacity: expect.closeTo(0.36, 9), color: green },
      { at: [8, 13], opacity: expect.closeTo(0.36, 9), color: green },
    ]);

    const [, dropped, kept] = rings(scene);
    const disposeDropped = vi.spyOn(dropped!.geometry, 'dispose');
    scene.showQueue(['monster:3']);
    expect(rings(scene).slice(1)).toEqual([kept]);
    expect(disposeDropped).toHaveBeenCalled();

    scene.tick(0.016);
    const [trail] = trails(scene);
    expect(colorOf(trail!)).toBe(green);
    scene.showSelection('monster:1', { locked: false, acting: true });
    const gold = colorOf(rings(scene)[0]!);
    expect(gold).not.toBe(green);
    expect(colorOf(kept!)).toBe(gold);
    expect(colorOf(trail!)).toBe(gold);
    scene.showSelection('monster:1', PLAIN_MARK);
    expect(colorOf(kept!)).toBe(green);
    expect(colorOf(trail!)).toBe(green);
  });

  /**
   * The leg runs 5.8 m along z = 5 across the dais at x 4..6, from a locked target, whose reticle's
   * ticks reach 0.7 m out, to a queued nightmare, whose faint ring ends 0.5 m out.
   */
  it("lays the trail as one mesh drawing and bounded by only its dots, each on the ground under it and clear of the reticle's ticks", () => {
    const scene = queueing({ 'monster:1': { x: 2, z: 5 }, 'monster:2': { x: 7.8, z: 5 } });
    scene.showSelection('monster:1', { locked: true, acting: false });
    scene.showQueue(['monster:2']);
    expect(trails(scene)).toEqual([]);

    scene.tick(0.016);

    expect(trails(scene)).toHaveLength(1);
    const [trail] = trails(scene);
    expect(trail!.geometry.drawRange.start).toBe(0);
    expect(trail!.geometry.drawRange.count).toBe(15 * DOT_VERTICES);
    const laid = dots(trail!);
    for (const [index, dot] of laid.entries()) {
      expect(dot.z).toBeCloseTo(5, 5);
      expect(dot.y).toBeCloseTo((dot.x > 4 && dot.x < 6 ? 0.2 : 0) + LIFT, 5);
      if (index > 0) expect(dot.x - laid[index - 1]!.x).toBeCloseTo(0.3, 5);
    }
    expect(laid.filter((dot) => dot.y > 0.1)).toHaveLength(7);
    expect(laid[0]!.x - 2 - DOT_RADIUS).toBeGreaterThan(reachOf(rings(scene)[0]!));
    expectBoundedByDots(trail!);

    scene.updatePosition('monster:2', { x: 11, z: 8 }, 0, 0);
    scene.tick(0.016);

    expectBoundedByDots(trail!);
  });

  it("moves the trail's first dot clear of the reticle's ticks as the target's lock comes, and back as it goes, with no body moving", () => {
    const scene = queueing({ 'monster:1': { x: 2, z: 5 }, 'monster:2': { x: 7.8, z: 5 } });
    scene.showSelection('monster:1', PLAIN_MARK);
    scene.showQueue(['monster:2']);
    scene.tick(0.016);
    const firstEdge = (): number => dots(trails(scene)[0]!)[0]!.x - 2 - DOT_RADIUS;
    const plain = firstEdge();

    scene.showSelection('monster:1', { locked: true, acting: false });
    scene.tick(0.016);

    const reach = reachOf(rings(scene)[0]!);
    expect(plain).toBeLessThan(reach);
    expect(firstEdge()).toBeGreaterThan(reach);

    scene.showSelection('monster:1', PLAIN_MARK);
    scene.tick(0.016);

    expect(firstEdge()).toBeCloseTo(plain, 9);
  });

  /** The leg from the target at x 1 to the nightmare queued first, at x 9, runs through the one queued after it, at x 5. */
  it('keeps the trail clear of a queued ring standing on a leg between two other marks', () => {
    const scene = queueing({ 'monster:1': { x: 1, z: 15 }, 'monster:2': { x: 9, z: 15 }, 'monster:3': { x: 5, z: 15 } });
    scene.showSelection('monster:1', PLAIN_MARK);
    scene.showQueue(['monster:2', 'monster:3']);
    scene.tick(0.016);

    const middle = rings(scene).find((ring) => ring.parent!.position.x === 5)!;
    const laid = dots(trails(scene)[0]!);
    expect(laid.length).toBeGreaterThan(0);
    for (const dot of laid) expect(Math.hypot(dot.x - 5, dot.z - 15) - DOT_RADIUS).toBeGreaterThan(reachOf(middle));
  });

  /**
   * The 1.44 m from a locked target to the nightmare queued behind it are their two clearances, 0.82 m and 0.62 m, end to end.
   * From x 10 to x 11.44 the leg rounds to a hair under them, about 4.4e-16 m.
   */
  it.each([
    [1, 2.44],
    [10, 11.44],
  ])('lays the one dot that fits on the edge of both ends of a leg from x %d to x %d', (from, to) => {
    const scene = queueing({ 'monster:1': { x: from, z: 15 }, 'monster:2': { x: to, z: 15 } });
    scene.showSelection('monster:1', { locked: true, acting: false });
    scene.showQueue(['monster:2']);

    scene.tick(0.016);

    expect(trails(scene)).toHaveLength(1);
    expect(dots(trails(scene)[0]!)).toHaveLength(1);
  });

  /** 25 m between the target and the nightmare queued behind it take more dots than the 64 the trail's buffer first holds. */
  it("grows the trail's buffer to hold every dot of a long leg", () => {
    const scene = queueing({ 'monster:1': { x: 0, z: 15 }, 'monster:2': { x: 25, z: 15 } });
    scene.showSelection('monster:1', PLAIN_MARK);
    scene.showQueue(['monster:2']);
    scene.tick(0.016);

    const [trail] = trails(scene);
    const laid = dots(trail!);
    expect(laid.length).toBeGreaterThan(64);
    expect(trail!.geometry.drawRange.count).toBe(laid.length * DOT_VERTICES);
    const last = laid.at(-1)!;
    expect(last.z).toBeCloseTo(15, 5);
    expect(25 - last.x - DOT_RADIUS).toBeGreaterThan(reachOf(rings(scene)[1]!));
    expect(25 - last.x).toBeLessThan(reachOf(rings(scene)[1]!) + 0.5);
  });

  /** From an unlocked target at x 1.2, a dot of the leg lies at x 3.98 until the queued end moves 0.08 m on, shifting it to 4.02. */
  it('lifts a dot onto the dais on the frame a moved end of its leg carries it across the edge', () => {
    const scene = queueing({ 'monster:1': { x: 1.2, z: 5 }, 'monster:2': { x: 8.26, z: 5 } });
    scene.showSelection('monster:1', PLAIN_MARK);
    scene.showQueue(['monster:2']);
    scene.tick(0.016);
    const nearEdge = (from: number, to: number): THREE.Vector3[] => dots(trails(scene)[0]!).filter((dot) => dot.x > from && dot.x < to);
    expect(nearEdge(3.9, 4).map((dot) => [dot.x, dot.y])).toEqual([[expect.closeTo(3.98, 5), expect.closeTo(LIFT, 5)]]);
    expect(nearEdge(4, 4.1)).toEqual([]);

    scene.updatePosition('monster:2', { x: 8.34, z: 5 }, 0, 0);
    scene.tick(0.016);

    expect(nearEdge(4, 4.1).map((dot) => [dot.x, dot.y])).toEqual([[expect.closeTo(4.02, 5), expect.closeTo(0.2 + LIFT, 5)]]);
  });

  it('lets a queued ring go with its nightmare, and every ring and the trail with the space', () => {
    const scene = queueing({ 'monster:1': { x: 12, z: 10 }, 'monster:2': { x: 12, z: 13 }, 'monster:3': { x: 8, z: 13 } });
    scene.showSelection('monster:1', PLAIN_MARK);
    scene.showQueue(['monster:2', 'monster:3']);
    scene.tick(0.016);
    const [, gone, kept] = rings(scene);
    const disposeGone = vi.spyOn(gone!.geometry, 'dispose');

    scene.removeEntity('monster:2');
    scene.tick(0.016);

    expect(rings(scene).slice(1)).toEqual([kept]);
    expect(disposeGone).toHaveBeenCalled();
    // The trail now runs straight from the target to the one left queued.
    const straight = dots(trails(scene)[0]!);
    expect(straight.length).toBeGreaterThan(0);
    for (const dot of straight) expect(Math.abs(3 * (dot.x - 12) + 4 * (dot.z - 10))).toBeLessThan(1e-4);

    const disposeKept = vi.spyOn(kept!.geometry, 'dispose');
    scene.enterSpace(world());
    expect(trails(scene)).toEqual([]);
    scene.placeEntity(player());
    expect(disposeKept).toHaveBeenCalled();
    expect(rings(scene)).toEqual([]);

    scene.placeEntity(player({ id: 'monster:3', kind: 'monster', name: 'Ghost', position: { x: 8, z: 13 } }));
    scene.showQueue(['monster:3']);
    const [again] = rings(scene);
    expect(rings(scene)).toHaveLength(1);
    expect(again).not.toBe(kept);
    scene.tick(0.016);
    expect(trails(scene)).toEqual([]);
  });

  /** The drops lie along z = 5: the first at x 2, the next at x 7.8 past the dais that spans x 4..6, and the last at x 12. */
  it('rings each drop the pickup queue walks to after the first faintly, and runs one trail from the first through them, until the queue empties', () => {
    const scene = sceneWithGround();
    scene.placeEntity(player());
    for (const [lootId, x] of [
      ['first', 2],
      ['next', 7.8],
      ['last', 12],
    ] as const)
      scene.showLoot({ lootId, x, z: 5, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    const drawn = (): { at: number[]; opacity: number }[] =>
      rings(scene).map((ring) => ({ at: [ring.position.x, ring.position.z], opacity: (ring.material as THREE.MeshBasicMaterial).opacity }));

    scene.showPickupQueue(['first', 'next', 'last'], true);

    expect(drawn()).toEqual([
      { at: [7.8, 5], opacity: expect.closeTo(0.36, 9) },
      { at: [12, 5], opacity: expect.closeTo(0.36, 9) },
    ]);
    const [dropped, kept] = rings(scene);
    expect((kept!.geometry as THREE.RingGeometry).parameters.innerRadius).toBeCloseTo(0.22, 9);
    const [trail] = trails(scene);
    const laid = dots(trail!);
    for (const dot of laid) expect(dot.z).toBeCloseTo(5, 5);
    expect(laid[0]!.x - 2 - DOT_RADIUS).toBeGreaterThan(reachOf(kept!));
    expect(laid.at(-1)!.x).toBeGreaterThan(7.8);

    const disposeDropped = vi.spyOn(dropped!.geometry, 'dispose');
    scene.showPickupQueue(['next', 'last'], true);
    expect(rings(scene)).toEqual([kept]);
    expect(disposeDropped).toHaveBeenCalled();
    expect(dots(trails(scene)[0]!).every((dot) => dot.x > 7.8 && dot.x < 12)).toBe(true);

    scene.showPickupQueue(['last'], true);
    expect(rings(scene)).toEqual([]);
    expect(trails(scene)).toEqual([]);
  });

  it('rings the first drop faintly too while the press ring does not stand under it, and drops that ring once it does', () => {
    const scene = sceneWithGround();
    scene.placeEntity(player());
    for (const [lootId, x] of [
      ['first', 2],
      ['next', 12],
    ] as const)
      scene.showLoot({ lootId, x, z: 5, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    const ringedAt = (): number[] => rings(scene).map((ring) => ring.position.x);

    scene.showPickupQueue(['first', 'next'], false);
    expect(ringedAt()).toEqual([2, 12]);

    scene.showPickupQueue(['first', 'next'], true);
    expect(ringedAt()).toEqual([12]);
  });

  it("lets the pickup queue's rings and trail go with the space", () => {
    const scene = sceneWithGround();
    scene.placeEntity(player());
    for (const [lootId, x] of [
      ['first', 12],
      ['next', 14],
    ] as const)
      scene.showLoot({ lootId, x, z: 10, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    scene.showPickupQueue(['first', 'next'], true);
    const [ring] = rings(scene);
    const dispose = vi.spyOn(ring!.geometry, 'dispose');
    expect(trails(scene)).toHaveLength(1);

    scene.enterSpace(world());

    expect(dispose).toHaveBeenCalled();
    expect(rings(scene)).toEqual([]);
    expect(trails(scene)).toEqual([]);
  });
});

describe('the ring a press on the ground drops', () => {
  const ON_DAIS = { x: 5, z: 5 };
  const ON_FLOOR = { x: 12, z: 12 };
  /** Clear of the 4.3 cm top of a rug or a door mat. */
  const LIFT = 0.06;

  /** A scene over `daisSector` on a clock the test moves, and its press rings. */
  function pressing(reducedMotion = false): { scene: WorldScene; clock: { ms: number }; markers: () => THREE.Mesh[] } {
    const clock = { ms: 0 };
    const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 1, reducedMotion, () => clock.ms);
    const entered = world();
    scene.enterSpace(entered);
    entered.addSector(daisSector);
    scene.addSector(daisSector);
    return { scene, clock, markers: () => rings(scene) };
  }

  function at(scene: WorldScene, clock: { ms: number }, ms: number): void {
    clock.ms = ms;
    scene.tick(0.016);
  }

  const opacityOf = (mesh: THREE.Mesh): number => (mesh.material as THREE.MeshBasicMaterial).opacity;

  it('drops onto the ground a press holds, on the top of a walk surface, follows it, and lifts away', () => {
    const { scene, clock, markers } = pressing();

    scene.showPressMarker(ON_DAIS);
    const [ring] = markers();
    expect(markers()).toHaveLength(1);
    expect(ring!.parent).toBe(scene.scene);
    expect(ring!.material).toBeInstanceOf(THREE.MeshBasicMaterial);
    expect(ring!.position.y).toBeGreaterThan(0.2 + LIFT + 0.4);
    expect(opacityOf(ring!)).toBe(0);

    at(scene, clock, 50);
    const falling = ring!.position.y;
    expect(falling).toBeGreaterThan(0.2 + LIFT);
    expect(falling).toBeLessThan(0.2 + LIFT + 0.4);
    expect(opacityOf(ring!)).toBeGreaterThan(0);
    at(scene, clock, 150);
    expect(ring!.position.toArray()).toEqual([5, 0.2 + LIFT, 5]);
    expect(opacityOf(ring!)).toBe(0.9);

    scene.showPressMarker(ON_FLOOR);
    at(scene, clock, 200);
    expect(markers()).toEqual([ring]);
    expect(ring!.position.toArray()).toEqual([12, LIFT, 12]);

    scene.liftPressMarker();
    at(scene, clock, 275);
    expect(ring!.position.x).toBe(12);
    expect(ring!.position.y).toBeGreaterThan(LIFT);
    expect(opacityOf(ring!)).toBeGreaterThan(0);
    expect(opacityOf(ring!)).toBeLessThan(0.9);

    const dispose = vi.spyOn(ring!.geometry, 'dispose');
    at(scene, clock, 350);
    expect(markers()).toEqual([]);
    expect(dispose).toHaveBeenCalled();
  });

  it('stays behind with the space it was dropped in as the player goes through a door', () => {
    const { scene, markers } = pressing();
    scene.showPressMarker(ON_FLOOR);
    const dispose = vi.spyOn(markers()[0]!.geometry, 'dispose');
    scene.liftPressMarker();
    scene.enterSpace(world());
    expect(markers()).toEqual([]);
    expect(dispose).toHaveBeenCalled();
  });

  it('lands before it lifts when the press comes up at once, and lifts where it lies when let go of', () => {
    const { scene, clock, markers } = pressing();
    scene.showPressMarker(ON_FLOOR);

    scene.liftPressMarker();
    at(scene, clock, 100);
    const [ring] = markers();
    const landing = ring!.position.y;
    at(scene, clock, 150);
    expect(ring!.position.y).toBeLessThan(landing);
    expect(ring!.position.toArray()).toEqual([12, LIFT, 12]);
    at(scene, clock, 225);
    expect(ring!.position.y).toBeGreaterThan(LIFT);
    at(scene, clock, 300);
    expect(markers()).toEqual([]);
  });

  it('drops a new ring for the next press while the last still lifts', () => {
    const { scene, clock, markers } = pressing();
    scene.showPressMarker(ON_FLOOR);
    at(scene, clock, 150);
    scene.liftPressMarker();

    at(scene, clock, 200);
    scene.showPressMarker(ON_DAIS);
    expect(markers().map((ring) => ring.position.x)).toEqual([12, 5]);
    at(scene, clock, 300);
    expect(markers().map((ring) => ring.position.x)).toEqual([5]);
  });

  it('only fades under reduced motion', () => {
    const { scene, clock, markers } = pressing(true);
    scene.showPressMarker(ON_FLOOR);
    const [ring] = markers();
    const heights: number[] = [ring!.position.y];

    for (const ms of [50, 150]) {
      at(scene, clock, ms);
      heights.push(ring!.position.y);
    }
    expect(opacityOf(ring!)).toBe(0.9);
    scene.liftPressMarker();
    at(scene, clock, 200);
    heights.push(ring!.position.y);
    expect(opacityOf(ring!)).toBeLessThan(0.9);

    expect(heights).toEqual([LIFT, LIFT, LIFT, LIFT]);
  });

  it('goes with the splash', () => {
    const { scene, markers } = pressing();
    scene.showPressMarker(ON_FLOOR);

    scene.showSplash();

    expect(markers()).toEqual([]);
  });
});

describe('shadow casting survives every path a model can reach the scene by', () => {
  /**
   * `enableShadows` is called on four paths. The heal is the one that matters most:
   * `refreshResolvedModels` exists precisely for the race where an entity or placement is drawn
   * before its glTF finishes prewarming, and a clone that misses the enrollment renders shadowless —
   * which reads as the prop floating above the floor.
   */
  it('enrolls a character model resolved on the cold path', () => {
    // `resolvingAssets().character` answers a bare `Object3D` with no mesh under it, which nothing
    // can cast a shadow from — so this needs a rig that actually carries geometry.
    const scene = makeScene({ ...resolvingAssets(), character: () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)) });
    scene.placeEntity(player());

    expect(boxes(scene).some((mesh) => mesh.castShadow)).toBe(true);
    expect(boxes(scene).map(shadowLayers)).toEqual([[0, 5]]);
  });

  it('enrolls a placeholder standing in for an unresolved model', () => {
    const scene = makeScene();
    scene.placeEntity(player());

    expect(boxes(scene).map((mesh) => mesh.castShadow)).toEqual([true]);
    expect(boxes(scene).map(shadowLayers)).toEqual([[0, 5]]);
  });

  it('casts the placements of a sector on the static layers by turns, so a snapshot is captured in parts of about one size', () => {
    const ids = ['box-1', 'box-2', 'box-3', 'box-4', 'box-5'];
    const scene = makeScene(resolvingAssets());
    scene.addSector(sector({ placements: ids.map((id, index) => placement(id, 'box', { x: 4 + 2 * index })) }));

    const layers = ids.map((id) => {
      const meshes: THREE.Object3D[] = [];
      scene.placementNode('EdariaSquare', id)!.traverse((object) => {
        if ((object as THREE.Mesh).isMesh) meshes.push(object);
      });
      return meshes.map(shadowLayers);
    });
    expect(layers).toEqual([...STATIC_SHADOW_LAYERS, STATIC_SHADOW_LAYERS[0]].map((layer) => [[0, layer]]));
  });

  it('enrolls a placement model that resolves through the heal, not only on a cold load', async () => {
    const assets = stubModelAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ placements: [placement('door-1', 'door')] }));
    expect(scene._placeholderObjectCount()).toBe(1);

    const warm = resolvingAssets();
    assets.object = (id) => warm.object(id);
    await scene.prewarm();

    // The healed clone replaces the placeholder, so the one box left is the resolved model.
    expect(boxes(scene).map((mesh) => mesh.castShadow)).toEqual([true]);
    expect(boxes(scene).map(shadowLayers)).toEqual([[0, 4]]);
  });
});

describe("the sun's snapshots follow what the static casters do", () => {
  it('casts the props of a land the view reaches none of, but leaves them out of the world until the view comes near', () => {
    /** The player standing `x` meters east in the west land, 2 m beyond whose border the east land's one box stands. */
    const standingAt = (x: number): WorldScene => {
      const measured = [{ geometry: new THREE.BoxGeometry(1, 1, 1), material: new THREE.MeshBasicMaterial(), matrix: new THREE.Matrix4() }];
      const scene = makeScene({ ...resolvingAssets(), prototypeMeshes: () => measured });
      scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
      scene.addSector(outdoorSector('East', { x: 40.96, z: 0 }, { placements: [placement('box-1', 'box', { x: 2, z: 20 })] }));
      scene.placeEntity(player({ position: { x, z: 20 } }));
      scene.tick(0.016);
      return scene;
    };
    const renderer = recordingRenderer();
    /** Whether the world's render goes through the east land's props. */
    const drawsEast = (scene: WorldScene): boolean => {
      const props = scene.placementNode('East', 'box-1')!.parent!;
      const cull = scene.scene.onBeforeRender.bind(scene.scene);
      let shown = false;
      scene.scene.onBeforeRender = (...args) => {
        cull(...args);
        shown = props.visible;
      };
      renderer.render(scene.scene, scene.camera);
      expect(props.visible).toBe(true);
      return shown;
    };

    const far = standingAt(20);
    settleSun(far, renderer);
    const [box] = boxes(far);
    expect(renderer.renders.some(({ shadows }) => shadows.some(({ casters }) => casters.includes(box!)))).toBe(true);
    expect(drawsEast(far)).toBe(false);
    expect(drawsEast(standingAt(38))).toBe(true);
  });

  it('captures both snapshots whole on the first frame of a space started at once, as the splash and the editor start one', () => {
    const scene = makeScene(resolvingAssets());
    scene.showSplash();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();

    scene.drawSunSnapshots(renderer);
    expect(renderer.renders).toHaveLength(2);
    expect(settleSun(scene, renderer)).toBe(0);
  });

  it('captures again once a sector is taken off the screen', () => {
    const scene = makeScene(resolvingAssets());
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();
    settleSun(scene, renderer);

    scene.removeSector('EdariaSquare');
    expect(settleSun(scene, renderer)).toBeGreaterThan(0);
  });

  it('captures again once a sector is replaced by one with no placements, as the editor does on deleting its last', () => {
    const scene = makeScene(resolvingAssets());
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();
    settleSun(scene, renderer);

    scene.addSector(sector());
    expect(settleSun(scene, renderer)).toBeGreaterThan(0);
  });

  it('captures again once a placeholder is swapped for its model', async () => {
    const assets = stubModelAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();
    settleSun(scene, renderer);

    const warm = resolvingAssets();
    assets.object = (id) => warm.object(id);
    await scene.prewarm();
    expect(settleSun(scene, renderer)).toBeGreaterThan(0);
  });

  it('captures both snapshots whole in the frame a held space is revealed', () => {
    const scene = makeScene(resolvingAssets());
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();
    settleSun(scene, renderer);

    const entered = world();
    scene.enterSpace(entered);
    const meadow = outdoorSector('NorthMeadow', { x: 0, z: 0 }, { placements: [placement('box-2', 'box')] });
    entered.addSector(meadow);
    scene.addSector(meadow);
    scene.placeEntity(player());
    const before = renderer.renders.length;
    scene.drawSunSnapshots(renderer);
    expect(renderer.renders.length - before).toBe(2);
  });

  it('captures nothing while nothing changes', () => {
    const scene = makeScene(resolvingAssets());
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    const renderer = recordingRenderer();
    settleSun(scene, renderer);

    expect(settleSun(scene, renderer)).toBe(0);
  });
});

describe('entity yaw slews on the model holder only', () => {
  /**
   * The overlays hang off the stable node, so the facing yaw must live on the model holder. A
   * yaw on the node would tilt the name plaque and the miss mark with the character.
   */
  it('leaves the entity node unrotated while the holder turns', () => {
    const scene = makeScene();
    scene.placeEntity(player());

    scene.updatePosition('self', { x: 10, z: 10 }, 90, undefined);
    for (let step = 0; step < 30; step += 1) scene.tick(1 / 60);

    expect(scene._yawFor('self')).toBe(Math.PI / 2);
    // The half that carries the contract: reading only the holder passes even if the node turns
    // too, because both would hold the same value and the overlays would tilt unnoticed.
    expect(scene._nodeYawFor('self')).toBe(0);
  });

  it('stands an entity at the yaw of its facing when it is placed', () => {
    const scene = makeScene();

    scene.placeEntity(player({ facing: 270 }));

    expect(scene._yawFor('self')).toBe(1.5 * Math.PI);
    expect(scene._nodeYawFor('self')).toBe(0);
  });

  it('holds an idle pose when nothing moved', () => {
    const scene = makeScene();
    scene.placeEntity(player());

    scene.tick(0.5);

    // No model resolved, so no mixer and no pose is selected — but the tick must not throw.
    expect(scene._poseFor('self')).toBeUndefined();
  });
});

describe('movement poses', () => {
  /** A model with one clip per pose, so the selected pose is observable through the mixer. */
  function animatedScene(): WorldScene {
    const clips = ['Idle', 'Walking_A', 'Running_A', 'Sneaking', 'Walking_Backwards'].map((name) => new THREE.AnimationClip(name, 1, []));
    return makeScene({ ...stubModelAssets(), character: () => new THREE.Object3D(), clipsFor: () => clips });
  }

  it('walks while the position keeps changing and idles a grace window after it stops', () => {
    const scene = animatedScene();
    scene.placeEntity(player({ id: 'peer', kind: 'peer' }));
    scene.tick(0.016);
    expect(scene._poseFor('peer')).toBe('idle');

    scene.updatePosition('peer', { x: 10.1, z: 10 }, 90, 90);
    scene.tick(0.016);
    expect(scene._poseFor('peer')).toBe('walking');

    // The same position again is not movement.
    for (let frame = 0; frame < 12; frame += 1) {
      scene.updatePosition('peer', { x: 10.1, z: 10 }, 90, undefined);
      scene.tick(0.016);
    }
    expect(scene._poseFor('peer')).toBe('idle');
  });

  it('picks the clip from the gait and from the travel against the facing', () => {
    const scene = animatedScene();
    scene.placeEntity(player());

    scene.updateGait('self', 'run');
    scene.updatePosition('self', { x: 10.1, z: 10 }, 90, 90);
    scene.tick(0.016);
    expect(scene._poseFor('self')).toBe('running');

    // Facing east while traveling west is a backpedal, whatever the gait.
    scene.updatePosition('self', { x: 10, z: 10 }, 90, 270);
    scene.tick(0.016);
    expect(scene._poseFor('self')).toBe('backpedal');

    // Facing south while traveling east is a step to the character's own left.
    scene.updatePosition('self', { x: 10.1, z: 10 }, 0, 90);
    scene.tick(0.016);
    expect(scene._poseFor('self')).toBe('strafeLeft');
  });

  it('walks an NPC whatever its gait and its travel against its facing', () => {
    const scene = animatedScene();
    scene.placeEntity(player({ id: 'npc:EdariaSquare/libus', kind: 'npc', name: 'Libus' }));

    scene.updateGait('npc:EdariaSquare/libus', 'run');
    scene.updatePosition('npc:EdariaSquare/libus', { x: 9.9, z: 10 }, 90, 270);
    scene.tick(0.016);

    expect(scene._poseFor('npc:EdariaSquare/libus')).toBe('walking');
  });

  /** A stationary tick passes no travel; overwriting the last one would drop the backpedal clip mid-glide. */
  it('keeps the last travel direction when a step carries none', () => {
    const scene = animatedScene();
    scene.placeEntity(player());
    scene.updatePosition('self', { x: 9.9, z: 10 }, 90, 270);
    scene.tick(0.016);

    scene.updatePosition('self', { x: 9.8, z: 10 }, 90, undefined);
    scene.tick(0.016);

    expect(scene._poseFor('self')).toBe('backpedal');
  });
});

describe('blows, falls, and raises', () => {
  const CLIP_SECONDS = 1;
  const SLICE = 'Melee_1H_Attack_Slice_Horizontal';
  const BLADE_LANDS = CLIP_SECONDS * STRIKE_AT[SLICE]!;

  afterEach(() => vi.restoreAllMocks());

  /** A scene whose character model carries `names` as clips, and the action of every clip started on it, in order. */
  function fightingScene(
    names = ['Idle', SLICE, 'Hit_A', 'Death_A'],
    now?: () => number,
  ): { scene: WorldScene; actions: () => THREE.AnimationAction[]; started: () => string[]; last: () => THREE.AnimationAction } {
    const clips = names.map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, []));
    const scene = makeScene({ ...stubModelAssets(), character: () => new THREE.Object3D(), clipsFor: () => clips }, now);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const actions = (): THREE.AnimationAction[] => play.mock.contexts as THREE.AnimationAction[];
    return { scene, actions, started: () => actions().map((action) => action.getClip().name), last: () => actions().at(-1)! };
  }

  /** Runs the scene for `seconds`, in steps under the tick's own clamp. */
  function run(scene: WorldScene, seconds: number): void {
    for (let elapsed = 0; elapsed < seconds; elapsed += MAX_TICK_DELTA) scene.tick(MAX_TICK_DELTA);
  }

  it('plays a swing once over the pose, then fades the pose back in', () => {
    const { scene, started, last } = fightingScene();
    scene.placeEntity(player());
    scene.tick(0.016);
    expect(started()).toEqual(['Idle']);

    const idle = last();
    scene.showBlow('self', 'monster:1', false);
    expect(started()).toEqual(['Idle', SLICE]);
    expect(last().loop).toBe(THREE.LoopOnce);
    // Half-way through the fade the pose has given half its weight to the swing.
    scene.tick(CLIP_TRANSITION_DURATION / 2);
    expect(idle.getEffectiveWeight()).toBeCloseTo(0.5, 6);
    expect(last().getEffectiveWeight()).toBeCloseTo(0.5, 6);

    run(scene, CLIP_SECONDS / 2);
    expect(started()).toEqual(['Idle', SLICE]);
    run(scene, CLIP_SECONDS);
    expect(started()).toEqual(['Idle', SLICE, 'Idle']);
  });

  it('makes the one hit flinch, and the one missed not, as the blade lands', () => {
    const { scene, started } = fightingScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', position: { x: 11, z: 10 } }));
    scene.tick(0.016);

    scene.showBlow('self', 'monster:1', true);
    expect(started().at(-1)).toBe(SLICE);
    run(scene, BLADE_LANDS);
    expect(started().slice(-2)).toEqual([SLICE, 'Hit_A']);

    scene.showBlow('self', 'monster:1', false);
    expect(started().at(-1)).toBe(SLICE);
    run(scene, BLADE_LANDS);
    expect(started().at(-1)).toBe(SLICE);
  });

  it('drops a fallen entity once and keeps it down, whatever strikes it, until it stands again', () => {
    const { scene, started, last } = fightingScene();
    scene.placeEntity(player({ id: 'peer', kind: 'peer' }));
    scene.tick(0.016);

    const idle = last();
    scene.updateCondition('peer', 'fallen');
    expect(started()).toEqual(['Idle', 'Death_A']);
    expect(last().clampWhenFinished).toBe(true);
    // It falls from the clip's start, fading over from the pose it stood in.
    expect(last().time).toBe(0);
    scene.tick(CLIP_TRANSITION_DURATION / 2);
    expect(idle.getEffectiveWeight()).toBeCloseTo(0.5, 6);
    run(scene, CLIP_SECONDS * 3);
    scene.showBlow('monster:1', 'peer', true);
    expect(started()).toEqual(['Idle', 'Death_A']);

    scene.updateCondition('peer', 'failing');
    scene.tick(0.016);
    expect(started()).toEqual(['Idle', 'Death_A', 'Idle']);
  });

  it("lays down an entity that comes into view already fallen, at its fall's last frame and without falling again", () => {
    const { scene, actions, started } = fightingScene();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', condition: 'fallen' }));
    scene.tick(0.016);
    // Posed once to be measured standing, then down.
    expect(started()).toEqual(['Idle', 'Death_A']);
    const [idle, fall] = actions() as [THREE.AnimationAction, THREE.AnimationAction];
    expect(fall.time).toBe(CLIP_SECONDS);
    expect(fall.getEffectiveWeight()).toBe(1);
    expect(idle.isRunning()).toBe(false);
    run(scene, CLIP_SECONDS * 2);
    expect(started()).toEqual(['Idle', 'Death_A']);
  });

  it('drops a body whose model is swapped while its fall waits for the blow as the blow lands, and only once', () => {
    const { scene, started } = fightingScene();
    const monster = player({ id: 'monster:1', kind: 'monster', position: { x: 11, z: 10 } });
    scene.placeEntity(player());
    scene.placeEntity(monster);
    scene.tick(0.016);

    scene.showBlow('self', 'monster:1', true);
    scene.updateCondition('monster:1', 'fallen');
    scene.placeEntity({ ...monster, characterModelId: 'skeleton-minion', condition: 'fallen' });
    scene.tick(0.016);
    expect(started()).not.toContain('Death_A');

    run(scene, BLADE_LANDS);
    expect(started().filter((name) => name === 'Death_A')).toHaveLength(1);
  });

  it('keeps the pose of a model that carries none of the clips', () => {
    const { scene, started } = fightingScene(['Idle']);
    scene.placeEntity(player());
    scene.tick(0.016);

    scene.showBlow('self', 'monster:1', false);
    scene.updateCondition('self', 'fallen');
    run(scene, CLIP_SECONDS * 2);

    expect(started()).toEqual(['Idle']);
  });

  it("plays an ability's own clip once, and on a model without it keeps the pose rather than swinging", () => {
    const { scene, started, last } = fightingScene(['Idle', 'Melee_Block']);
    scene.placeEntity(player());
    scene.tick(0.016);

    scene.showAbility('self', 'brace', undefined);
    expect(started()).toEqual(['Idle', 'Melee_Block']);
    expect(last().loop).toBe(THREE.LoopOnce);
    run(scene, CLIP_SECONDS * 2);

    scene.showAbility('self', 'cleave', undefined);
    run(scene, CLIP_SECONDS);
    expect(started()).toEqual(['Idle', 'Melee_Block', 'Idle']);
  });

  it('holds the authored direction as the focus moves across the world', () => {
    const scene = makeScene();

    scene.placeEntity(player({ position: { x: 0, z: 0 } }));
    const nearOrigin = sunDirection(scene);

    scene.placeEntity(player({ position: { x: 80, z: -80 } }));
    const farAway = sunDirection(scene);

    expect(farAway.angleTo(nearOrigin)).toBeLessThan(1e-6);
  });

  /**
   * The anti-swim guard, and the axes it is measured on are the whole point.
   *
   * The shadow map's grid lives in the light's view plane, so quantizing world XYZ is not the same
   * thing: 0.5 world units is 21.33 texels at this scale, and projecting into the light plane scales
   * it again by the direction cosines, leaving a fractional-texel phase on every step. The map then
   * re-samples the same silhouette against a different phase each frame and the edge pixels flip —
   * only while the focus moves, since a still anchor holds one phase.
   *
   * Walked across many steps rather than sampled once: a single position lands on a texel boundary
   * for plenty of wrong bases by luck.
   */
  it('quantizes the shadow anchor to whole texels of the light plane as the focus moves', () => {
    const scene = makeScene();
    const texel = (2 * SUN_SHADOW.orthographicScale) / SUN_SHADOW.mapSize;

    const phases: number[] = [];
    for (let step = 0; step < 40; step += 1) {
      scene.placeEntity(player({ position: { x: 10 + step * 0.14, z: 10 + step * 0.06 } }));
      // Derived from where the light's shadow camera stands, not from the scene's internals, so a wrong
      // basis in `repositionSun` cannot cancel itself out here.
      const direction = castDirection(sun(scene));
      const intoLight = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(direction, new THREE.Vector3(), sun(scene).up)).invert();
      const local = sun(scene).target.position.clone().applyQuaternion(intoLight);
      phases.push(local.x / texel, local.y / texel);
    }

    for (const multiple of phases) {
      expect(Math.abs(multiple - Math.round(multiple))).toBeLessThan(1e-4);
    }
  });

  /**
   * The quantization test above cannot see a *wrong* anchor, and neither can the direction test:
   * `sun.position - sun.target.position` cancels the anchor exactly, and an anchor parked at the
   * origin has zero texel phase on every sample. Both stay green with the anchor pinned to (0,0,0),
   * which is the shape that matters — the shadow volume stops following the player, so every prop
   * more than half a shadow map from the origin loses its shadow entirely.
   *
   * So this observes the endpoint itself: it must follow the focus in whole re-centering steps,
   * landing within a texel of the step nearest the focus, and hold still while the focus stays
   * nearest the same step, since each move of the box captures the sun's snapshots again.
   */
  it('anchors the shadow volume on the step nearest the focus, within a texel, as the focus moves', () => {
    const scene = makeScene();
    const texel = (2 * SUN_SHADOW.orthographicScale) / SUN_SHADOW.mapSize;

    scene.placeEntity(player({ position: { x: 6.5, z: 6.5 } }));
    const near = sun(scene).target.position.clone();
    scene.placeEntity(player({ position: { x: 7.5, z: 6.5 } }));
    expect(sun(scene).target.position).toEqual(near);

    scene.placeEntity(player({ position: { x: 61, z: 59 } }));
    const far = sun(scene).target.position.clone();

    // 4 m steps: (6.5, 6.5) and (7.5, 6.5) are both nearest (8, 8), and (61, 59) nearest (60, 60).
    expect(near.distanceTo(new THREE.Vector3(8, 0, 8))).toBeLessThanOrEqual(2 * texel);
    expect(far.distanceTo(new THREE.Vector3(60, 0, 60))).toBeLessThanOrEqual(2 * texel);
  });

  /** The editor frames the camera itself and places no player, so it names the point to anchor on. */
  it('anchors the shadow volume on the step nearest a named ground point, within a texel, without moving the camera', () => {
    const scene = makeScene();
    const texel = (2 * SUN_SHADOW.orthographicScale) / SUN_SHADOW.mapSize;
    const camera = scene.camera.position.clone();

    scene.anchorSunShadow({ x: 6, z: 7 });
    const near = sun(scene).target.position.clone();
    scene.anchorSunShadow({ x: 61, z: -59 });
    const far = sun(scene).target.position.clone();

    expect(near.distanceTo(new THREE.Vector3(8, 0, 8))).toBeLessThanOrEqual(2 * texel);
    expect(far.distanceTo(new THREE.Vector3(60, 0, -60))).toBeLessThanOrEqual(2 * texel);
    expect(scene.camera.position).toEqual(camera);
    // A later frame relights from the same anchor rather than falling back to the origin.
    scene.tick(0.016);
    expect(sun(scene).target.position.distanceTo(far)).toBe(0);
  });

  it('casts shadows from the sun onto the floor', () => {
    const scene = makeScene();
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    expect(sun(scene).castShadow).toBe(true);

    // Per mesh, not `some(...)`: the prop both casts and receives, so a bare "something receives"
    // would hold even with the floor's flag removed — and the floor is the only surface a shadow
    // lands on.
    const floor = groundMeshes(scene)[0];
    expect(floor).toBeDefined();
    expect(floor!.receiveShadow).toBe(true);
    // A ground plane casting into its own depth comparison is the classic source of shadow acne,
    // and there is nothing below it to catch a shadow anyway.
    expect(floor!.castShadow).toBe(false);

    expect(boxes(scene).map((mesh) => mesh.castShadow)).toEqual([true]);
  });
});

describe('overlay artwork', () => {
  /** The body grows a line at a time and its two paddings are fixed, so the frame is `lines * 16 + 18` tall. */
  it.each([
    [1, 34],
    [2, 50],
    [4, 82],
  ])('frames %i bubble line(s) at %ipx tall', (count, height) => {
    expect(speechBubbleFrameSize(Array<string>(count).fill('Hallo'), 'say').height).toBe(height);
  });

  /** An empty balloon still has a body. */
  it('never frames a bubble shorter than one line', () => {
    expect(speechBubbleFrameSize([], 'say').height).toBe(speechBubbleFrameSize(['Ja.'], 'say').height);
  });

  /**
   * As wide as its widest line, between three corner radii and a full line's width.
   * Without a canvas to measure on, a character is taken as 9.6px wide.
   */
  it('fits the width of a bubble to its text', () => {
    expect(speechBubbleFrameSize([''], 'say').width).toBe(24);
    const short = speechBubbleFrameSize(['Hallo'], 'say').width;
    const longer = speechBubbleFrameSize(['Hallo', 'Hallo Welt'], 'say').width;
    expect(short).toBeGreaterThan(24);
    expect(longer).toBeGreaterThan(short);
    expect(longer).toBeLessThan(176);
    expect(speechBubbleFrameSize(['Hallo Welt, wie geht es dir heute?'], 'say').width).toBe(176);
  });

  /** A yell's teeth stand 6px out on every side. */
  it('frames a yell with room for its teeth', () => {
    expect(speechBubbleFrameSize(['Hallo Welt, wie geht es dir heute?'], 'yell')).toEqual({ width: 188, height: 46 });
  });

  it("centers a plate's text by its font's line box, not its em box", () => {
    const baselines: number[] = [];
    const context = {
      scale() {},
      fillRect() {},
      strokeRect() {},
      measureText: () => ({ width: 40 }),
      fillText: (_text: string, _x: number, y: number) => baselines.push(y),
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    try {
      // The browser's own font at 16px has a line box 19 tall with its baseline 16 down. The plate is 24 CSS pixels tall, which is 20 overlay pixels.
      expect(renderTextPlate('Dagger', '#ffffff').heightPixels).toBe(20);
      expect(baselines).toEqual([18.5]);
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe('elite auras', () => {
  function auras(scene: WorldScene): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] {
    const found: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
    scene.scene.traverse((object) => {
      if (object.name === ELITE_AURA_NAME) found.push(object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
    });
    return found;
  }
  const elite = (id: string, trait: ClientEntity['trait'], x = 4): ClientEntity =>
    player({ id, kind: 'monster', name: 'Ghost', position: { x, z: 6 }, rank: 'elite', trait });

  it("stands round an elite where it stands, in its trait's color, and round no ordinary nightmare", () => {
    const scene = makeScene();
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost' }));
    expect(auras(scene)).toEqual([]);
    scene.placeEntity(elite('monster:2', 'shielded'));
    const [aura] = auras(scene);
    expect(aura!.material.color.getHex()).toBe(ELITE_TRAIT_COLORS.shielded);
    const at = aura!.getWorldPosition(new THREE.Vector3());
    expect([at.x, at.z]).toEqual([4, 6]);
  });

  it('stands round each of the many elites the lands around hold, and goes when one leaves or loses its trait', () => {
    const scene = makeScene();
    for (let index = 0; index < 20; index += 1) scene.placeEntity(elite(`monster:${index}`, 'stony', index));
    expect(auras(scene)).toHaveLength(20);
    scene.placeEntity(elite('monster:19', 'stony', 25));
    expect(auras(scene)).toHaveLength(20);
    scene.removeEntity('monster:0');
    scene.placeEntity(elite('monster:1', undefined));
    expect(auras(scene).map((aura) => Math.round(aura.getWorldPosition(new THREE.Vector3()).x))).toEqual([
      ...Array.from({ length: 17 }, (_, index) => index + 2),
      25,
    ]);
  });

  it('goes as the elite is driven off', () => {
    const scene = makeScene();
    scene.placeEntity(elite('monster:1', 'stony'));
    scene.updateCondition('monster:1', 'fallen');
    expect(auras(scene)).toEqual([]);
  });

  it('stands round no elite first seen lying driven off', () => {
    const scene = makeScene();
    scene.placeEntity({ ...elite('monster:1', 'stony'), condition: 'fallen' });
    expect(auras(scene)).toEqual([]);
  });

  it('fades to nothing at its foot, over its head, and toward the sides the camera sees', () => {
    const scene = makeScene();
    scene.placeEntity(elite('monster:1', 'stony'));
    const [aura] = auras(scene);
    const { data, width, height } = (aura!.material.map as THREE.DataTexture).image as { data: Uint8Array; width: number; height: number };
    const rising = Array.from({ length: height }, (_, row) => data[row * width * 4 + 3]!);
    expect([rising[0]! < 6, rising.at(-1)! < 6, Math.max(...rising) > 150]).toEqual([true, true, true]);
    expect(rising.indexOf(Math.max(...rising))).toBeLessThan(height / 4);
    const { vertexShader, fragmentShader } = patchedShader(aura!.material, THREE.ShaderLib.basic);
    expect(vertexShader).toContain('vAcross = normalize( normalMatrix * normal ).x;');
    expect(fragmentShader).toContain('diffuseColor.a *= pow( max( 0.0, 1.0 - vAcross * vAcross ), 1.2 );');
  });

  it('shows round no elite that lies in wait until it comes out', () => {
    const clips = ['Idle', 'Buried', 'Emerge'].map((name) => new THREE.AnimationClip(name, 1, []));
    const scene = makeScene({ ...stubModelAssets(), character: () => skinnedModel().root, clipsFor: () => clips });
    scene.placeEntity({ ...elite('monster:1', 'stony'), characterModelId: 'horned-viper', gait: 'walk' });
    scene.tick(0.1);
    expect(auras(scene)[0]!.visible).toBe(false);
    scene.updateGait('monster:1', 'run');
    scene.tick(0.1);
    const [aura] = auras(scene);
    const rising = aura!.scale.y;
    expect([aura!.visible, rising > 0]).toEqual([true, true]);
    for (let ticks = 0; ticks < 10; ticks += 1) scene.tick(0.1);
    expect(aura!.scale.y).toBeGreaterThan(rising);
  });

  it.each([
    [false, true],
    [true, false],
  ])('breathes while reduced motion is %s: %s', (reducedMotion, breathes) => {
    const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, 1, reducedMotion);
    scene.placeEntity(elite('monster:1', 'stony'));
    const opacities = [0.4, 0.8, 0.8].map((seconds) => {
      scene.tick(seconds);
      return auras(scene)[0]!.material.opacity;
    });
    expect(new Set(opacities).size > 1).toBe(breathes);
  });
});

describe('quest marks', () => {
  function marks(scene: WorldScene): THREE.Mesh[] {
    const found: THREE.Mesh[] = [];
    scene.scene.traverse((object) => {
      if (object.name === QUEST_MARKER_NAME) found.push(object as THREE.Mesh);
    });
    return found;
  }
  const npc = (id: string, x = 4): ClientEntity => player({ id, kind: 'npc', name: 'Pugnax', position: { x, z: 6 } });

  it('hangs over the head of a carrier the session marks, outside its model holder, whether it comes into view before or after', () => {
    const scene = makeScene();
    scene.placeEntity(npc('npc:Hall/pugnax'));
    expect(marks(scene)).toEqual([]);
    scene.showQuestMarkers(new Map([['npc:Hall/pugnax', 'offer']]));
    const [mark] = marks(scene);
    expect(scene.questMarkerShown('npc:Hall/pugnax')).toBe('offer');
    scene.tick(0.1);
    const at = mark!.getWorldPosition(new THREE.Vector3());
    expect([at.x, at.z]).toEqual([4, 6]);
    expect(at.y).toBeGreaterThan(0);
    // No portrait shows it, even of the carrier it marks.
    scene.setPortraitSubject('target', 'npc:Hall/pugnax');
    for (const layer of Object.values(PORTRAIT_LAYERS)) expect(mark!.layers.isEnabled(layer)).toBe(false);

    scene.showQuestMarkers(new Map([['npc:Hall/sana', 'turnIn']]));
    expect(marks(scene)).toEqual([]);
    scene.placeEntity(npc('npc:Hall/sana', 8));
    expect([scene.questMarkerShown('npc:Hall/sana'), marks(scene)]).toEqual(['turnIn', [mark]]);
  });

  it('fills a mark shown early with its picture as that comes in, drains the ready one of color for a quest not finished yet, and leaves one that failed empty', async () => {
    const arrivals: (() => void)[] = [];
    vi.spyOn(THREE.ImageLoader.prototype, 'loadAsync').mockImplementation(
      (url) =>
        new Promise((resolve, reject) => {
          const file = url.split('/').at(-1)!;
          arrivals.push(() => (file === 'quest-offer.png' ? reject(new Error('404')) : resolve(file as unknown as HTMLImageElement)));
        }),
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => void vi.restoreAllMocks());

    const scene = makeScene();
    const kinds = ['offer', 'turnIn', 'bountyTurnIn', 'inProgress'] as const;
    kinds.forEach((kind, index) => scene.placeEntity(npc(`npc:Hall/${kind}`, 4 * index)));
    scene.showQuestMarkers(new Map(kinds.map((kind) => [`npc:Hall/${kind}`, kind])));
    const textures = marks(scene).map((mesh) => (mesh.material as THREE.MeshBasicMaterial).map!);
    await scene.prewarm(recordingCompiler().renderer);
    const uploads = textures.map((texture) => texture.version);

    /** What is painted on each canvas from here on: a picture by its file, or by what a canvas was painted with, with how it is blended, or a flat blend with its color. */
    const painted = new Map<HTMLCanvasElement, string[]>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const strokes: string[] = [];
      painted.set(this, strokes);
      const context = {
        canvas: this,
        fillStyle: '',
        globalCompositeOperation: 'source-over',
        drawImage: (picture: string | HTMLCanvasElement) =>
          strokes.push(`${context.globalCompositeOperation} ${typeof picture === 'string' ? picture : `[${painted.get(picture)!.join(', ')}]`}`),
        fillRect: () => strokes.push(`${context.globalCompositeOperation} ${context.fillStyle}`),
      };
      return context as unknown as CanvasRenderingContext2D;
    });
    for (const arrive of arrivals) arrive();
    // A quest's offer and a bounty's are painted from the one that failed.
    await vi.waitFor(() => expect(logged).toHaveBeenCalledTimes(2));

    expect(textures.map((texture) => painted.get(texture.image as HTMLCanvasElement))).toEqual([
      undefined,
      ['source-over quest-ready.png'],
      ['source-over [source-over quest-ready.png, hue #5ccfff, destination-in quest-ready.png]'],
      ['source-over [source-over quest-ready.png, saturation #808080, destination-in quest-ready.png]'],
    ]);
    // Each is uploaded again, from the texture its marks already drew with.
    expect(textures.map((texture, index) => texture.version - uploads[index]!)).toEqual([0, 1, 1, 1]);
  });

  it("stands over the top of a fixture's model the session marks, unturned with it, and goes with its sector", () => {
    const scene = makeScene({ ...stubModelAssets(), object: () => new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.2, 0.1).translate(0, 1.1, 0)) });
    const boardSector = sector({
      placements: [placement('notice-board-1', 'box', { x: 4, z: 6, yaw: 35 })],
      fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
    });
    scene.enterSpace(world());
    scene.showQuestMarkers(new Map([['fixture:EdariaSquare/fixture-1', 'offer']]));
    scene.addSector(boardSector);
    expect(scene.questMarkerShown('fixture:EdariaSquare/fixture-1')).toBe('offer');
    scene.tick(0.1);
    const [mark] = marks(scene);
    const at = mark!.getWorldPosition(new THREE.Vector3());
    expect([at.x, at.z]).toEqual([4, 6]);
    expect(at.y).toBeGreaterThan(2.2);
    expect(mark!.getWorldQuaternion(new THREE.Quaternion()).angleTo(npcMarkOrientation())).toBeCloseTo(0, 6);

    scene.removeSector('EdariaSquare');
    expect(marks(scene)).toEqual([]);
    expect(scene.questMarkerShown('fixture:EdariaSquare/fixture-1')).toBeUndefined();
  });

  /** How a mark over a carrier's head is turned: toward the camera, whatever the carrier faces. */
  function npcMarkOrientation(): THREE.Quaternion {
    const scene = makeScene();
    scene.placeEntity(npc('npc:Hall/pugnax'));
    scene.showQuestMarkers(new Map([['npc:Hall/pugnax', 'offer']]));
    return marks(scene)[0]!.getWorldQuaternion(new THREE.Quaternion());
  }

  it('comes from a pool of fixed size, and goes when its carrier leaves view', () => {
    const scene = makeScene();
    const ids = Array.from({ length: QUEST_MARKER_POOL_SIZE + 1 }, (_, index) => `npc:Hall/n${index}`);
    scene.showQuestMarkers(new Map(ids.map((id) => [id, 'offer'])));
    ids.forEach((id, index) => scene.placeEntity(npc(id, index)));
    expect(marks(scene)).toHaveLength(QUEST_MARKER_POOL_SIZE);
    expect(scene.questMarkerShown(ids.at(-1)!)).toBeUndefined();
    scene.removeEntity(ids[0]!);
    expect(marks(scene)).toHaveLength(QUEST_MARKER_POOL_SIZE - 1);
  });
});

describe('name plaques hang off the entity node', () => {
  afterEach(() => vi.restoreAllMocks());

  /** Plaque canvases: screen-aligned planes textured from a canvas. */
  function plaqueCanvases(scene: WorldScene): HTMLCanvasElement[] {
    const canvases: HTMLCanvasElement[] = [];
    scene.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const material = mesh.material as THREE.MeshBasicMaterial | undefined;
      if (mesh.isMesh && material?.map?.image instanceof HTMLCanvasElement) canvases.push(material.map.image);
    });
    return canvases;
  }

  /** A scene with the player in it, whose clock the test moves, and what each other body in it shows: its name, and how far across its bar is filled, in what color. */
  function plaqued() {
    const paintedOn = recordCanvases();
    const clock = { ms: 0 };
    const scene = makeScene(undefined, () => clock.ms);
    scene.placeEntity(player());
    const reads = (...ids: string[]) =>
      ids.map((id) => {
        const { namePlaque, healthBar } = entityStateOf(scene, id);
        const fill = healthBar && paintedOn(canvasOf(healthBar)).fills[1];
        return { name: namePlaque && paintedOn(canvasOf(namePlaque)).texts[0]?.text, bar: healthBar && { color: fill?.color, share: (fill?.width ?? 0) / 51 } };
      });
    return { scene, clock, reads, paintedOn };
  }

  const HURT_BAR = { color: HEALTH_COLORS.hurt, share: expect.closeTo(0.375, 1) as number };

  it('draws nothing for a healthy body nobody looks at', () => {
    const { scene } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira' }));
    scene.placeEntity(player({ id: 'npc:EdariaSquare/libus', kind: 'npc', name: 'Libus' }));
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost' }));
    expect(plaqueCanvases(scene)).toHaveLength(0);
  });

  it("never names or bars the player's own body, hurt, targeted, pointed at, and speaking", () => {
    const { scene } = plaqued();
    scene.updateCondition('self', 'hurt');
    scene.showSelection('self', PLAIN_MARK);
    scene.showPointed('self');
    scene.showSpeechBubble(said('self', ['Hallo'], 3000));
    expect(plaqueCanvases(scene)).toHaveLength(0);
  });

  it('keeps the bar of a hurt dreamer as it is while a name comes and goes over their head', () => {
    const { scene, reads } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira', condition: 'hurt' }));
    const { healthBar } = entityStateOf(scene, 'peer');
    expect(reads('peer')).toEqual([{ name: undefined, bar: HURT_BAR }]);
    scene.showPointed('peer');
    expect(reads('peer')).toEqual([{ name: 'Mira', bar: HURT_BAR }]);
    scene.showPointed(undefined);
    expect(reads('peer')).toEqual([{ name: undefined, bar: HURT_BAR }]);
    expect(entityStateOf(scene, 'peer').healthBar).toBe(healthBar);
    scene.updateCondition('peer', 'hale');
    expect(reads('peer')).toEqual([{ name: undefined, bar: undefined }]);
  });

  it('stands a name over the head, and over a quest mark on it, which holds still as the name comes and goes', () => {
    const { scene } = plaqued();
    const giver = 'npc:EdariaSquare/libus';
    scene.placeEntity(player({ id: giver, kind: 'npc', name: 'Libus' }));
    const mark = () => scene.scene.getObjectByName(QUEST_MARKER_NAME)!;
    /** How far up the screen a mesh's foot and top are drawn, in meters. */
    const spans = (mesh: THREE.Object3D): [foot: number, top: number] => {
      const box = new THREE.Box3();
      scene.scene.updateMatrixWorld(true);
      const points = (mesh as THREE.Mesh).geometry.getAttribute('position');
      for (let index = 0; index < points.count; index += 1) {
        box.expandByPoint(new THREE.Vector3().fromBufferAttribute(points, index).applyMatrix4(mesh.matrixWorld).applyMatrix4(scene.camera.matrixWorldInverse));
      }
      return [box.min.y, box.max.y];
    };
    const name = () => entityStateOf(scene, giver).namePlaque!.plate;
    scene.showPointed(giver);
    scene.tick(0.016);
    const state = entityStateOf(scene, giver);
    const head = state.node.position.clone();
    const headUp = head.setY(head.y + state.headHeight).applyMatrix4(scene.camera.matrixWorldInverse).y;
    expect(spans(name())[0]).toBeCloseTo(headUp + 0.08, 6);

    scene.showQuestMarkers(new Map([[giver, 'offer']]));
    scene.tick(0.016);
    const marked = spans(mark());
    expect(spans(name())[0]).toBeCloseTo(marked[1], 6);
    scene.showPointed(undefined);
    scene.tick(0.016);
    expect(spans(mark())).toEqual(marked);
    scene.showQuestMarkers(new Map());
    scene.showPointed(giver);
    expect(spans(name())[0]).toBeCloseTo(headUp + 0.08, 6);
  });

  it('keeps a name over the head of a body that lies, wherever its clip takes the head', () => {
    const head = [1.2, 0.3, 0.4] as const;
    const scene = makeScene({ ...stubModelAssets(), ...lyingBody(() => new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.4).translate(0, 0.5, 0)), head) });
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira', posture: { pose: 'lying' } }));
    scene.showSelection('peer', PLAIN_MARK);
    for (let frame = 0; frame < 3; frame += 1) scene.tick(0.5);
    const { node, modelHolder, namePlaque } = entityStateOf(scene, 'peer');
    const drawn = new THREE.Vector3(...head).multiplyScalar(modelHolder.scale.x).applyQuaternion(modelHolder.quaternion);
    expect(Math.hypot(drawn.x, drawn.z)).toBeGreaterThan(0.5);
    expect([namePlaque!.container.position.x, namePlaque!.container.position.z]).toEqual([expect.closeTo(drawn.x, 5), expect.closeTo(drawn.z, 5)]);
    expect(node.getObjectById(namePlaque!.container.id)).toBeDefined();
  });

  it('gives a name back in its order the frame its bubble runs out', () => {
    const { scene, clock } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira' }));
    scene.showSelection('peer', PLAIN_MARK);
    scene.tick(0.016);
    const order = entityStateOf(scene, 'peer').namePlaque!.plate.renderOrder;
    expect(order).toBeGreaterThan(0);
    scene.showSpeechBubble(said('peer', ['Hallo'], 1000));
    scene.tick(0.016);
    expect(entityStateOf(scene, 'peer').namePlaque).toBeUndefined();
    clock.ms = 1000;
    scene.tick(0.016);
    expect(entityStateOf(scene, 'peer').namePlaque!.plate.renderOrder).toBe(order);
  });

  it('takes both the name and the bar off a body that departs', () => {
    const { scene } = plaqued();
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', condition: 'hurt' }));
    scene.showSelection('monster:1', PLAIN_MARK);
    const { node, namePlaque, healthBar } = entityStateOf(scene, 'monster:1');
    const worn = [namePlaque!.container, healthBar!.container];
    expect(worn.map(({ parent }) => parent)).toEqual([node, node]);
    scene.fadeEntity('monster:1');
    scene.tick(0.016);
    expect(node.parent).not.toBeNull();
    expect(worn.map(({ parent }) => parent)).toEqual([null, null]);
  });

  it("gives a name's place to its body's bubble while that is up, the target's and one pointed at alike", () => {
    const { scene, clock, reads } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira', condition: 'hurt' }));
    scene.placeEntity(player({ id: 'npc:libus', kind: 'npc', name: 'Libus' }));
    const names = () => reads('peer', 'npc:libus').map(({ name }) => name);
    scene.showSelection('peer', PLAIN_MARK);
    scene.showPointed('npc:libus');
    expect(names()).toEqual(['Mira', 'Libus']);
    scene.showSpeechBubble(said('peer', ['Hallo'], 1000));
    scene.showSpeechBubble(said('npc:libus', ['Hallo'], 2000));
    expect(reads('peer', 'npc:libus')).toEqual([
      { name: undefined, bar: HURT_BAR },
      { name: undefined, bar: undefined },
    ]);
    clock.ms = 1000;
    scene.tick(0.016);
    expect(names()).toEqual(['Mira', undefined]);
    clock.ms = 2000;
    scene.tick(0.016);
    expect(names()).toEqual(['Mira', 'Libus']);
  });

  it("fills the target's bar to the share it is told, in the color of that share's band, and everyone else's to the middle of theirs", () => {
    const { scene, reads } = plaqued();
    for (const id of ['first', 'second']) scene.placeEntity(player({ id, kind: 'peer', name: id, condition: 'hurt' }));
    scene.showSelection('first', PLAIN_MARK);
    scene.showTargetHealth(0.2);
    expect(reads('first', 'second')).toEqual([
      { name: 'first', bar: { color: HEALTH_COLORS.failing, share: expect.closeTo(0.2, 1) as number } },
      { name: undefined, bar: HURT_BAR },
    ]);
    // Until it is told the new target's, it knows no more of them than of anyone.
    scene.showSelection('second', PLAIN_MARK);
    expect(reads('first', 'second')).toEqual([
      { name: undefined, bar: HURT_BAR },
      { name: 'second', bar: HURT_BAR },
    ]);
  });

  it("fills the bar of each dreamer near the player to the share it is told until that leaves them out, the target's own share first", () => {
    const { scene, reads } = plaqued();
    for (const id of ['first', 'second']) scene.placeEntity(player({ id, kind: 'peer', name: id, condition: 'hurt' }));
    const bars = () => reads('first', 'second').map(({ bar }) => bar);
    const failing = { color: HEALTH_COLORS.failing, share: expect.closeTo(0.2, 1) as number };
    const wounded = { color: HEALTH_COLORS.wounded, share: expect.closeTo(0.6, 1) as number };
    scene.showNearbyHealth(
      new Map([
        ['first', 0.2],
        ['second', 0.6],
      ]),
    );
    expect(bars()).toEqual([failing, wounded]);
    scene.showNearbyHealth(new Map([['first', 0.2]]));
    expect(bars()).toEqual([failing, HURT_BAR]);
    scene.showSelection('first', PLAIN_MARK);
    expect(bars()).toEqual([failing, HURT_BAR]);
    scene.showTargetHealth(0.6);
    expect(bars()).toEqual([wounded, HURT_BAR]);
  });

  it("draws the target's bar anew only as its fill moves by a pixel or its color changes", () => {
    const { scene } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira', condition: 'wounded' }));
    scene.showSelection('peer', PLAIN_MARK);
    const drawn = (share: number) => {
      scene.showTargetHealth(share);
      return entityStateOf(scene, 'peer').healthBar!;
    };
    const first = drawn(0.6);
    expect(drawn(0.601)).toBe(first);
    expect(drawn(0.63)).not.toBe(first);
    // Both fill the same pixels, on either side of a band's edge.
    const above = drawn(0.7501);
    expect(drawn(0.75)).not.toBe(above);
  });

  it("colors a nightmare's name by its level against the player's as that rises, and names a dreamer and an NPC in colors of their own", () => {
    const { scene, paintedOn } = plaqued();
    const color = (): string => paintedOn(plaqueCanvases(scene)[0]!).texts[0]!.color;
    const place = (entity: Partial<ClientEntity>): void => scene.placeEntity(player({ id: 'other', ...entity }));
    scene.setOwnLevel(9);
    place({ kind: 'monster', name: 'Ghost', level: 13 });
    scene.showPointed('other');
    expect(color()).toBe(LEVEL_COLORS.red);
    scene.setOwnLevel(12);
    expect(color()).toBe(LEVEL_COLORS.yellow);
    place({ kind: 'peer', name: 'Mira', level: 30 });
    expect(color()).toBe('#fff7e4');
    place({ kind: 'npc', name: 'Libus' });
    expect(color()).toBe('#bfe9ff');
  });

  it("names a nightmare in the reader's language, and a dreamer as they are called", () => {
    setLocale('de');
    try {
      const { scene, reads } = plaqued();
      scene.placeEntity(player({ id: 'other', kind: 'monster', name: 'Ghost' }));
      scene.showPointed('other');
      expect(reads('other')[0]!.name).toBe('Gespenst');
      scene.placeEntity(player({ id: 'other', kind: 'peer', name: 'Ghost' }));
      expect(reads('other')[0]!.name).toBe('Ghost');
    } finally {
      setLocale('en');
    }
  });

  it("names an elite by its trait and its kind, in the reader's language, and again once its trait changes", () => {
    try {
      const { scene, reads } = plaqued();
      const ghost = { id: 'monster:1', kind: 'monster', name: 'Ghost' } as const;
      const named = (overrides: Partial<ClientEntity>): string | undefined => {
        scene.placeEntity(player({ ...ghost, ...overrides }));
        scene.showPointed(ghost.id);
        return reads(ghost.id)[0]!.name;
      };
      expect(named({ rank: 'elite', trait: 'stony' })).toBe('Stony Ghost');
      setLocale('de');
      expect(named({ rank: 'elite', trait: 'shielded' })).toBe('Schildbewehrtes Gespenst');
      expect(named({ rank: undefined, trait: undefined })).toBe('Gespenst');
    } finally {
      setLocale('en');
    }
  });

  it('keeps the plaque it has across placements that change nothing on it', () => {
    const { scene } = plaqued();
    const mira = player({ id: 'peer', kind: 'peer', name: 'Mira', condition: 'hurt' });
    scene.placeEntity(mira);
    scene.showPointed('peer');
    const drawn = plaqueCanvases(scene);
    expect(drawn).toHaveLength(2);
    for (let index = 0; index < 5; index += 1) scene.placeEntity({ ...mira, position: { x: 10 + index, z: 10 } });
    expect(plaqueCanvases(scene)).toEqual(drawn);
  });

  /**
   * A replaced plaque owns a `PlaneGeometry` and a `CanvasTexture`-backed material that no later
   * cleanup can reach once it is detached, so a bare `removeFromParent()` leaks both each time.
   */
  it('disposes the plaque it replaces rather than only detaching it', () => {
    const { scene } = plaqued();
    scene.placeEntity(player({ id: 'peer', kind: 'peer', name: 'Mira', condition: 'hurt' }));

    const disposed: string[] = [];
    scene.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const material = mesh.material as THREE.MeshBasicMaterial | undefined;
      if (!mesh.isMesh || !(material?.map?.image instanceof HTMLCanvasElement)) return;
      vi.spyOn(mesh.geometry, 'dispose').mockImplementation(() => disposed.push('geometry'));
      vi.spyOn(material, 'dispose').mockImplementation(() => disposed.push('material'));
      vi.spyOn(material.map, 'dispose').mockImplementation(() => disposed.push('texture'));
    });

    scene.updateCondition('peer', 'failing');

    expect(disposed.sort()).toEqual(['geometry', 'material', 'texture']);
  });

  describe('which plaque shows over which', () => {
    const barOf = (scene: WorldScene, id: string): THREE.Mesh => entityStateOf(scene, id).healthBar!.plate;
    const nameOf = (scene: WorldScene, id: string): THREE.Mesh => entityStateOf(scene, id).namePlaque!.plate;

    function depthTested(plate: THREE.Mesh): boolean {
      return (plate.material as THREE.MeshBasicMaterial).depthTest;
    }

    /** The player, and three peers: one hale and pointed at, the target, and one hurt. */
    function crowd(): WorldScene {
      const scene = makeScene();
      scene.placeEntity(player());
      scene.placeEntity(player({ id: 'hale', kind: 'peer', position: { x: 8, z: 10 } }));
      scene.placeEntity(player({ id: 'target', kind: 'peer', position: { x: 11, z: 10 } }));
      scene.placeEntity(player({ id: 'hurt', kind: 'peer', condition: 'hurt', position: { x: 12, z: 10 } }));
      scene.showPointed('hale');
      scene.showSelection('target', PLAIN_MARK);
      scene.tick(0.016);
      return scene;
    }

    it("draws the target's plaque over a hurt one, and a hurt one over the rest, none hidden by another", () => {
      const scene = crowd();

      const plates = [nameOf(scene, 'target'), barOf(scene, 'hurt'), nameOf(scene, 'hale')];
      const [target, hurt, hale] = plates.map(({ renderOrder }) => renderOrder);
      expect(target).toBeGreaterThan(hurt!);
      expect(hurt).toBeGreaterThan(hale!);
      for (const { material } of plates) expect((material as THREE.MeshBasicMaterial).depthWrite).toBe(false);
    });

    it('draws a more hurt plaque over a less hurt one', () => {
      const scene = makeScene();
      scene.placeEntity(player());
      scene.placeEntity(player({ id: 'grazed', kind: 'peer', condition: 'grazed', position: { x: 8, z: 10 } }));
      scene.placeEntity(player({ id: 'failing', kind: 'peer', condition: 'failing', position: { x: 12, z: 10 } }));
      scene.tick(0.016);

      expect(barOf(scene, 'failing').renderOrder).toBeGreaterThan(barOf(scene, 'grazed').renderOrder);
    });

    it("draws the target's plaque over even a fallen one", () => {
      const scene = crowd();
      scene.placeEntity(player({ id: 'down', kind: 'peer', condition: 'fallen', position: { x: 6, z: 10 } }));
      scene.tick(0.016);

      expect(nameOf(scene, 'target').renderOrder).toBeGreaterThan(barOf(scene, 'down').renderOrder);
      expect(barOf(scene, 'down').renderOrder).toBeGreaterThan(barOf(scene, 'hurt').renderOrder);
    });

    it('moves the name and the drawing through the world with the target between two dreamers hurt alike, and the first keeps a bare bar', () => {
      const paintedOn = recordCanvases();
      const scene = makeScene();
      const xs = { first: 8, second: 12 };
      for (const [id, x] of Object.entries(xs)) scene.placeEntity(player({ id, kind: 'peer', name: id, condition: 'hurt', position: { x, z: 10 } }));
      const reads = () =>
        Object.keys(xs).map((id) => {
          const { namePlaque } = entityStateOf(scene, id);
          return { name: namePlaque && paintedOn(canvasOf(namePlaque)).texts[0]!.text, through: !depthTested(barOf(scene, id)) };
        });
      const choose = (id: string): void => {
        scene.showSelection(id, PLAIN_MARK);
        scene.tick(0.016);
      };
      choose('first');
      expect(reads()).toEqual([
        { name: 'first', through: true },
        { name: undefined, through: false },
      ]);
      choose('second');
      expect(reads()).toEqual([
        { name: undefined, through: false },
        { name: 'second', through: true },
      ]);
      expect(barOf(scene, 'second').renderOrder).toBeGreaterThan(barOf(scene, 'first').renderOrder);
    });

    it('keeps the name of the target it was no longer while they are pointed at, through the world too, and a bare bar behind it', () => {
      const scene = crowd();
      scene.placeEntity(player({ id: 'grazed', kind: 'peer', condition: 'grazed', position: { x: 14, z: 10 } }));
      scene.showPointed('target');
      scene.showSelection('hurt', PLAIN_MARK);
      scene.tick(0.016);
      expect([nameOf(scene, 'target'), nameOf(scene, 'hurt'), barOf(scene, 'hurt'), barOf(scene, 'grazed')].map(depthTested)).toEqual([
        false,
        false,
        false,
        true,
      ]);
    });

    it('shows the name of a hale nightmare only while it is the target', () => {
      const scene = makeScene();
      scene.placeEntity(player());
      scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', position: { x: 12, z: 10 } }));
      expect(entityStateOf(scene, 'monster:1').namePlaque).toBeUndefined();

      scene.showSelection('monster:1', PLAIN_MARK);
      expect(entityStateOf(scene, 'monster:1').namePlaque).toBeDefined();

      // Struck and healed again while targeted, it keeps its name.
      scene.updateCondition('monster:1', 'grazed');
      scene.updateCondition('monster:1', 'hale');
      expect(entityStateOf(scene, 'monster:1').namePlaque).toBeDefined();

      scene.showSelection(undefined, PLAIN_MARK);
      expect(entityStateOf(scene, 'monster:1').namePlaque).toBeUndefined();
    });
  });
});

/**
 * GPU-resource lifetime. `removeFromParent()` leaves geometry, materials, and textures in
 * `WebGLRenderer`'s internal maps, so a long session of doors, border crossings, and peer churn
 * would accumulate VRAM until the context is lost. Nothing about that is visible in a graph
 * assertion, which is why these spy on `dispose` directly — and why they assert both directions:
 * freeing what this file allocated, and *not* freeing what the asset cache lent it.
 */
describe('overlay art keeps a readable size', () => {
  /** A landscape phone. */
  const PHONE = { width: 844, height: 390 };

  /** How many times its size in meters the scene draws a plaque, a bubble, and a shut door's plate. */
  function magnifications(scene: WorldScene): { plaque: number; bubble: number; refusal: number } {
    let plate: THREE.Object3D | undefined;
    scene.scene.traverse((object) => {
      const material = (object as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if ((object as THREE.Mesh).isMesh && material?.map?.image instanceof HTMLCanvasElement && object.name !== REFUSAL_PLATE_NAMES.doorClosed) plate = object;
    });
    const refusal = scene.scene.getObjectByName(REFUSAL_PLATE_NAMES.doorClosed)!.parent!;
    return { plaque: plate!.parent!.scale.y, bubble: scene.camera.top / scene.placedBubbles().halfSize.y, refusal: refusal.scale.y };
  }

  it('draws an overlay pixel across its smallest readable size on a phone at the farthest zoom', () => {
    const scale = scaleForZoomFactor(PLAYER_ZOOM.minFactor);
    const natural = (OVERLAY_METERS_PER_PIXEL * PHONE.height) / (2 * scale);

    expect(natural).toBeLessThan(OVERLAY_MIN_SCREEN_PIXELS);
    expect(natural * overlayMagnification(scale, PHONE.height)).toBeCloseTo(OVERLAY_MIN_SCREEN_PIXELS, 9);
  });

  it('draws overlay art at its size in meters where that is already readable', () => {
    expect(overlayMagnification(scaleForZoomFactor(PLAYER_ZOOM.maxFactor), 1440)).toBe(1);
  });

  it("magnifies the plaques, the bubbles, and a refusal's plate alike, following the zoom and the window", () => {
    const scene = makeScene();
    const doored = sector({
      placements: [{ id: 'door-1', modelId: 'door', x: 5, z: 2, yaw: 180, elevation: 0 }],
      doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'Hall', door: 'entry' } }],
    });
    scene.enterSpace(world());
    scene.addSector(doored);
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', condition: 'hurt' }));
    scene.showRefusal({ kind: 'doorClosed', sector: doored.name, doorId: 'exit' });
    scene.setViewportSize(PHONE.width, PHONE.height);
    scene.applyZoomFactor(PLAYER_ZOOM.minFactor);
    const far = overlayMagnification(scene.camera.top, PHONE.height);
    expect(far).toBeGreaterThan(1);
    expect(magnifications(scene).plaque).toBeCloseTo(far, 9);
    expect(magnifications(scene).bubble).toBeCloseTo(far, 9);
    expect(magnifications(scene).refusal).toBeCloseTo(far, 9);

    scene.setViewportSize(2560, 1440);
    scene.applyZoomFactor(PLAYER_ZOOM.maxFactor);
    expect(magnifications(scene)).toEqual({ plaque: 1, bubble: 1, refusal: 1 });
  });

  it('magnifies a name too, its foot still on the top of a quest mark', () => {
    const scene = makeScene();
    scene.enterSpace(world());
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'npc:libus', kind: 'npc', name: 'Libus' }));
    scene.showQuestMarkers(new Map([['npc:libus', 'offer']]));
    scene.showPointed('npc:libus');
    /** How far over the mark's foot the mark ends, and the name starts, in meters up the screen. */
    const meets = (): { magnified: number; mark: number; name: number } => {
      scene.tick(0.016);
      const { container, plate } = entityStateOf(scene, 'npc:libus').namePlaque!;
      const mark = scene.scene.getObjectByName(QUEST_MARKER_NAME) as THREE.Mesh<THREE.PlaneGeometry>;
      const magnified = container.scale.y;
      return {
        magnified,
        mark: mark.geometry.parameters.height * magnified,
        name: (plate.position.y - plate.geometry.parameters.height / 2) * magnified,
      };
    };
    scene.setViewportSize(PHONE.width, PHONE.height);
    scene.applyZoomFactor(PLAYER_ZOOM.minFactor);
    const far = meets();
    expect(far.magnified).toBeCloseTo(overlayMagnification(scene.camera.top, PHONE.height), 9);
    expect(far.name).toBeCloseTo(far.mark, 6);
    scene.setViewportSize(2560, 1440);
    scene.applyZoomFactor(PLAYER_ZOOM.maxFactor);
    const near = meets();
    expect(near.magnified).toBe(1);
    expect(near.name).toBeCloseTo(near.mark, 6);
  });
});

describe('a body where water lies', () => {
  const lake: SectorView['ground']['marks'][number] = {
    id: 'lake',
    materialId: 'still-water',
    opacity: 1,
    shape: {
      kind: 'polygon',
      points: [
        { x: 2, z: 2 },
        { x: 12, z: 2 },
        { x: 12, z: 12 },
        { x: 2, z: 12 },
      ],
    },
  };
  /** A body a meter tall whose root is named, over which a flier's hangs. */
  const bodied = (lifted = 0): ModelAssets => ({
    ...stubModelAssets(),
    character: () => {
      const root = new THREE.Group();
      root.name = 'body-root';
      root.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 1, 0.3).translate(0, 0.5 + lifted, 0), new THREE.MeshStandardMaterial()));
      return root;
    },
  });
  function standing(at: Point, assets = bodied()): { scene: WorldScene; root: () => number } {
    const scene = makeScene(assets);
    scene.addSector(sector({ ground: { backgroundMaterialId: 'grass-meadow', marks: [lake] } }));
    scene.tick(0.016);
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: at }));
    for (let frame = 0; frame < 90; frame += 1) scene.tick(1 / 60);
    return {
      scene,
      root: () => {
        scene.scene.updateMatrixWorld(true);
        return scene.scene.getObjectByName('body-root')!.getWorldPosition(new THREE.Vector3()).y;
      },
    };
  }
  const marks = (scene: WorldScene): THREE.InstancedMesh => scene.scene.getObjectByName('somnio-wading') as THREE.InstancedMesh;

  it('stands down in it, its node on the surface and its head as much lower', () => {
    const [wet, dry] = [standing({ x: 7, z: 7 }), standing({ x: 16, z: 16 })];
    expect(wet.root()).toBeCloseTo(-0.2, 3);
    expect(dry.root()).toBe(0);
    expect(wet.scene._positionFor('peer-1')!.y).toBe(0);
    expect(marks(wet.scene).visible).toBe(true);
    expect(marks(dry.scene).visible).toBe(false);
    wet.scene.updatePosition('peer-1', { x: 16, z: 16 }, 0, undefined);
    for (let frame = 0; frame < 90; frame += 1) wet.scene.tick(1 / 60);
    expect(wet.root()).toBe(0);
  });

  it('is measured as tall as it stands on land, though its model comes in while it wades', () => {
    let assets: ModelAssets = stubModelAssets();
    const arriving: ModelAssets = { ...stubModelAssets(), character: (id) => assets.character(id) };
    const { scene } = standing({ x: 7, z: 7 }, arriving);
    assets = bodied();
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: 7, z: 7 }, characterModelId: 'other' }));
    for (let frame = 0; frame < 90; frame += 1) scene.tick(1 / 60);
    const shown = scene._viewportPointFor('peer-1')!;
    const expected = standing({ x: 7, z: 7 }).scene._viewportPointFor('peer-1')!;
    expect(shown.y).toBeCloseTo(expected.y, 5);
  });

  it('stays over it on the wing', () => {
    expect(standing({ x: 7, z: 7 }, bodied(0.4)).root()).toBe(0);
  });
});

describe('scatter', () => {
  /** A prop under a scaled, moved parent, as the pipeline's `SomnioNormalize` node stands over every prop `normalize_props.py` stages. */
  function pebbleModel(): THREE.Object3D {
    const root = new THREE.Group();
    const normalize = new THREE.Group();
    normalize.scale.setScalar(0.5);
    normalize.position.set(0.1, 0, -0.05);
    normalize.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.2).translate(0, 0.3, 0), new THREE.MeshStandardMaterial()));
    root.add(normalize);
    return root;
  }

  /** Assets whose every object is the pebble's model, drawn instanced from one cached prototype. */
  function scatterAssets(): ModelAssets & { prototype: THREE.Object3D } {
    const prototype = pebbleModel();
    return {
      ...stubModelAssets(),
      prototype,
      object: () => prototype.clone(),
      prototypeMeshes: () => prototypeMeshesOf(prototype),
    };
  }

  function scatterGroups(scene: WorldScene): THREE.Object3D[] {
    return scene.scene.children.flatMap((root) => root.children.filter((child) => child.name === 'somnio-scatter'));
  }

  /** A character whose one foot bone, named `bone`, stands `height` meters above its root. */
  function footed(height: number, bone = 'footl'): THREE.Object3D {
    const root = new THREE.Object3D();
    const foot = new THREE.Object3D();
    foot.name = bone;
    foot.position.y = height / CHARACTER_SCALE;
    root.add(foot);
    return root;
  }

  function tilts(group: THREE.Object3D): THREE.InstancedBufferAttribute[] {
    return group.children.flatMap((mesh) => {
      const attribute = (mesh as THREE.Mesh).geometry.getAttribute('aTilt') as THREE.InstancedBufferAttribute | undefined;
      return attribute === undefined ? [] : [attribute];
    });
  }

  const instancedIn = (group: THREE.Object3D): THREE.InstancedMesh[] =>
    group.children.filter((mesh): mesh is THREE.InstancedMesh => (mesh as THREE.InstancedMesh).isInstancedMesh);
  /** The tiles of a group's turf, and what else grows with it: the flowers' heads and stems, and the pebbles. */
  const turfIn = (group: THREE.Object3D): THREE.InstancedMesh[] => instancedIn(group).filter((mesh) => mesh.geometry.hasAttribute('aFloor'));
  const strewnIn = (group: THREE.Object3D): THREE.InstancedMesh[] => instancedIn(group).filter((mesh) => !mesh.geometry.hasAttribute('aFloor'));

  function instancesNear(meshes: readonly THREE.InstancedMesh[], point: { x: number; z: number }, radius: number): number {
    const matrix = new THREE.Matrix4();
    const at = new THREE.Vector3();
    let count = 0;
    for (const mesh of meshes) {
      for (let index = 0; index < mesh.count; index += 1) {
        mesh.getMatrixAt(index, matrix);
        at.setFromMatrixPosition(matrix);
        if (Math.hypot(at.x - point.x, at.z - point.z) < radius) count += 1;
      }
    }
    return count;
  }

  /** The sector with a box standing where one of its flowers grows without it, and where that is. */
  function boxedOverFlower(sector: SectorView): { boxed: SectorView; at: Point } {
    const { flowers } = scatterSector({ sector, neighbors: [], field: rasterizeGround({ sector, neighbors: [] }), registry: TEST_REGISTRY });
    const at = flowers.find(({ x, z }) => x > 2 && x < 18 && z > 2 && z < 18)!;
    return { boxed: { ...sector, placements: [placement('box-1', 'box', { x: at.x, z: at.z })] }, at };
  }

  it('is settled only once every sector it draws has its field and its scatter placed and its contact map drawn', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(scatterAssets(), () => 0, { rasterize: held.run });
    scene.addSector(sector());
    scene.addSector(outdoorSector('NorthMeadow', { x: 0, z: -20 }));
    expect(scene.isSettled()).toBe(false);
    scene.tick(0.016);
    expect(scene.isSettled()).toBe(false);

    held.release();
    expect(scene.isSettled()).toBe(false);
    scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(1);
    expect(scene.isSettled()).toBe(false);
    scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(2);
    expect(scene.isSettled()).toBe(false);
    settleContacts(scene);
    expect(scene.isSettled()).toBe(true);
  });

  /** A sector's scatter takes milliseconds, so it is placed off the frame, as the ground's field is. */
  it('keeps the last scatter drawn, and the scene unsettled, until the next is placed, asking once', () => {
    const held = heldJobs(scatterSector);
    const scene = makeScene(scatterAssets(), () => 0, undefined, { scatter: held.run });
    const west = outdoorSector('West', { x: 0, z: 0 });
    scene.addSector(west);
    scene.tick(0.016);
    expect(scatterGroups(scene)).toEqual([]);
    expect(scene.isSettled()).toBe(false);
    held.release();
    const [first] = scatterGroups(scene);
    expect(first).toBeDefined();
    settleContacts(scene);
    expect(scene.isSettled()).toBe(true);

    const { boxed, at } = boxedOverFlower(west);
    expect(instancesNear(strewnIn(first!), at, 0.4)).toBeGreaterThan(0);
    scene.addSector(boxed);
    scene.tick(0.016);
    // The same sector again while its scatter is still on the way asks for nothing more.
    scene.addSector(boxed);
    scene.tick(0.016);
    expect(held.jobs).toHaveLength(1);
    expect(scatterGroups(scene)).toEqual([first]);
    settleContacts(scene);
    expect(scene.isSettled()).toBe(false);
    held.release();
    expect(scatterGroups(scene)).toHaveLength(1);
    expect(scatterGroups(scene)[0]).not.toBe(first);
    expect(instancesNear(strewnIn(scatterGroups(scene)[0]!), at, 0.4)).toBe(0);
    // The turf runs on under the box, and its shader leaves out what the box lies on.
    expect(instancesNear(turfIn(scatterGroups(scene)[0]!), at, 0.4)).toBeGreaterThan(0);
  });

  /** A door transfer or a login shows what grows under the player at once, as it does the ground. */
  it("reveals a held space with the player's own sector's scatter placed, and drops the one the worker answers later", () => {
    const held = heldJobs(scatterSector);
    const scene = makeScene(scatterAssets(), undefined, undefined, { scatter: held.run });
    scene.enterSpace(world());
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.tick(0.016);
    expect(held.jobs).toHaveLength(1);
    expect(scatterGroups(scene)).toEqual([]);

    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    const [placed] = scatterGroups(scene);
    expect(placed?.parent?.visible).toBe(true);
    expect(instancesNear(turfIn(placed!), { x: 5, z: 5 }, 1)).toBeGreaterThan(50);
    held.release();
    expect(scatterGroups(scene)).toEqual([placed]);
  });

  it("places the player's own sector's scatter at a reveal whose field the worker still holds", () => {
    const fields = heldJobs(rasterizeGround);
    const scatters = heldJobs(scatterSector);
    const scene = makeScene(scatterAssets(), undefined, { rasterize: fields.run }, { scatter: scatters.run });
    scene.enterSpace(world());
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.tick(0.016);
    expect([fields.jobs.length, scatters.jobs.length, scatterGroups(scene).length]).toEqual([1, 0, 0]);

    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    const [placed] = scatterGroups(scene);
    expect(placed?.parent?.visible).toBe(true);
    fields.release();
    scene.tick(0.016);
    scatters.release();
    expect(scatterGroups(scene)).toEqual([placed]);
  });

  /** A program compiled on its first draw stalls the frame it draws in. */
  it("compiles the programs what grows on the ground, a prop, a drop, a trophy, and a pile of coins lying on it, a firework, and a tap's ring draw in the prewarm, a ground's as its sector arrives, and keeps them past a door", async () => {
    // Each kind drawn with a material of its own type, so each is a program of its own.
    const model = (material: THREE.Material): THREE.Object3D => new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.6, 0.2), material));
    const box = model(new THREE.MeshStandardMaterial());
    const pebble = model(new THREE.MeshPhongMaterial());
    const lying = model(new THREE.MeshToonMaterial());
    const trophy = model(new THREE.MeshMatcapMaterial());
    const coin = model(new THREE.MeshLambertMaterial());
    const assets = {
      ...scatterAssets(),
      ground: () => lying.clone(),
      trophy: () => trophy.clone(),
      coin: () => coin.clone(),
      prototypeMeshes: (id: string) => prototypeMeshesOf(id === PEBBLE_MODEL_ID ? pebble : box),
    };
    const scene = new WorldScene(
      assets,
      { ...TEST_REGISTRY, groundModels: [{ id: 'cap', stem: 'Cap' }], trophyModels: [{ id: 'ghost', stem: 'GroundGhostlyWisp' }] },
      1,
      false,
    );
    const { renderer, uncompiled, unheld } = recordingCompiler();
    await scene.prewarm(renderer);

    // A meadow grows turf and flowers, a wood turf and pebbles.
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }, { placements: [placement('box-1', 'box', { x: 10, z: 10 })] }));
    scene.addSector(outdoorSector('Wood', { x: 20, z: 0 }, { ground: { backgroundMaterialId: 'forest-floor', marks: [] } }));
    scene.showLoot({ lootId: 'cap', x: 12, z: 12, contents: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'common' } });
    scene.showLoot({ lootId: 'wisp', x: 14, z: 12, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    scene.showLoot({ lootId: 'coins', x: 16, z: 12, contents: { kind: 'coins', amount: 600 } });
    scene.showLoot({ lootId: 'coins-gone', x: 16, z: 14, contents: { kind: 'coins', amount: 600 } });
    scene.removeLoot('coins-gone', false);
    scene.showFirework({ x: 5, z: 5, seed: 0 });
    scene.showPressMarker({ x: 5, z: 5 });
    // Each ground's program compiles as its sector arrives, and its field draws once that is done.
    await Promise.resolve();
    for (let frame = 0; frame < 3; frame += 1) scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(2);
    expect(uncompiled(scene.scene)).toEqual([]);

    // A door disposes every ground of the space left, and a lifted ring its own material.
    scene.liftPressMarker();
    for (let frame = 0; frame < 30; frame += 1) scene.tick(0.016);
    scene.enterSpace(world());
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.placeEntity(player({ position: { x: 5, z: 5 } }));
    scene.showPressMarker({ x: 6, z: 6 });
    scene.showLoot({ lootId: 'wisp-2', x: 7, z: 7, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    scene.tick(0.016);
    expect(groundMeshes(scene).length).toBeGreaterThan(0);
    expect(unheld(programVariants(scene.scene))).toEqual([]);
  });

  /** A program's first use waits on the GPU process, for milliseconds in a frame the page paints much in. */
  it('takes the first use of every program it compiled before it ends', async () => {
    const scene = makeScene(scatterAssets());
    const { renderer, compileAsync, unused } = recordingCompiler();
    await scene.prewarm(renderer);
    expect(compileAsync).toHaveBeenCalled();
    expect(unused()).toEqual([]);
  });

  /** The first use of a program still linking stands until it has, up to 0.3 s on a first visit. */
  it('leaves a program still linking to a later first use', async () => {
    const scene = makeScene(scatterAssets());
    const { renderer, unused, linking } = recordingCompiler();
    for (const variant of programVariants(scene.scene)) linking.add(variant);
    await scene.prewarm(renderer);
    expect(unused().length).toBeGreaterThan(0);
    expect(unused().filter((variant) => !linking.has(variant))).toEqual([]);
    linking.clear();
    await scene.prewarm(renderer);
    expect(unused()).toEqual([]);
  });

  it('drops a scatter placed for what its ground no longer is, or for a sector gone', () => {
    const held = heldJobs(scatterSector);
    const scene = makeScene(scatterAssets(), undefined, undefined, { scatter: held.run });
    const west = outdoorSector('West', { x: 0, z: 0 });
    scene.addSector(west);
    scene.tick(0.016);
    const stale = held.jobs.splice(0);
    const { boxed: standing, at } = boxedOverFlower(west);
    scene.addSector(standing);
    scene.tick(0.016);
    for (const job of stale) job.done(scatterSector(job.inputs));
    expect(scatterGroups(scene)).toEqual([]);
    held.release();
    const boxed = scatterGroups(scene)[0]!;
    expect(instancesNear(strewnIn(boxed), at, 0.4)).toBe(0);

    // Changed and changed back before the scatter for the change is placed.
    scene.addSector(west);
    scene.tick(0.016);
    scene.addSector(standing);
    scene.tick(0.016);
    held.release();
    expect(scatterGroups(scene)).toEqual([boxed]);

    scene.addSector(west);
    scene.tick(0.016);
    expect(held.jobs).toHaveLength(1);
    scene.removeSector('West');
    held.release();
    expect(scatterGroups(scene)).toEqual([]);
  });

  it('drops a scatter placed for the floor before the one drawn now', () => {
    const fields = heldJobs(rasterizeGround);
    const held = heldJobs(scatterSector);
    const scene = makeScene(scatterAssets(), undefined, { rasterize: fields.run }, { scatter: held.run });
    const west = outdoorSector('West', { x: 0, z: 0 });
    scene.addSector(west);
    scene.tick(0.016);
    fields.release();
    scene.tick(0.016);
    const [onGrass] = held.jobs.splice(0);
    scene.addSector({ ...west, ground: { backgroundMaterialId: 'cobble-town', marks: [] } });
    scene.tick(0.016);
    fields.release();
    onGrass!.done(scatterSector(onGrass!.inputs));
    expect(scatterGroups(scene)).toEqual([]);
    scene.tick(0.016);
    held.release();
    expect(turfIn(scatterGroups(scene)[0]!)).toEqual([]);
  });

  it('grows the turf and the flowers without a pebble that failed to load, once the models have', async () => {
    const scene = makeScene({ ...scatterAssets(), prototypeMeshes: () => undefined });
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.tick(0.016);
    expect(scatterGroups(scene)).toEqual([]);
    await scene.prewarm();
    scene.tick(0.016);
    const [group] = scatterGroups(scene);
    expect(turfIn(group!).length).toBeGreaterThan(0);
    // The flowers' heads and stems.
    expect(strewnIn(group!)).toHaveLength(2);
  });

  it('waits for the pebble while the models still load', async () => {
    let load = (): void => {};
    const loaded = new Promise<void>((resolve) => (load = resolve));
    const { prototype, ...assets } = scatterAssets();
    let cached = false;
    const scene = makeScene({
      ...assets,
      prewarm: () => loaded.then(() => void (cached = true)),
      prototypeMeshes: () => (cached ? prototypeMeshesOf(prototype) : undefined),
    });
    const warm = scene.prewarm();
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }, { ground: { backgroundMaterialId: 'forest-floor', marks: [] } }));
    scene.tick(0.016);
    expect(scatterGroups(scene)).toEqual([]);
    load();
    await warm;
    scene.tick(0.016);
    expect(strewnIn(scatterGroups(scene)[0]!).some((mesh) => !mesh.geometry.hasAttribute('aTilt'))).toBe(true);
  });

  it('compiles again once a lost context is back all but what draws from a pool, whose items may be on screen, a ground arriving later among them', async () => {
    const scene = makeScene(scatterAssets());
    const { renderer, compileAsync } = recordingCompiler();
    const effects = vi.spyOn(CombatEffects.prototype, 'compile');
    await scene.prewarm(renderer);
    const land = (name: string, x: number): SectorView => outdoorSector(name, { x, z: 0 });
    scene.addSector(land('West', 0));
    scene.tick(0.016);
    const grounds = (): number => compileAsync.mock.calls.filter(([root]) => root.name === 'somnio-ground').length;
    const asked = grounds();
    expect(asked).toBeGreaterThan(0);
    const before = compileAsync.mock.calls.length;
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    // The shades, the contact maps, the three kept meshes, the models with the scatter, the fades, and the spots.
    await vi.waitFor(() => expect(compileAsync.mock.calls).toHaveLength(before + 9));
    expect(effects).toHaveBeenCalledTimes(1);
    scene.addSector(land('East', 200));
    scene.tick(0.016);
    expect(grounds()).toBeGreaterThan(asked);
  });

  it('compiles all of it again where the context is lost while the models still load, once they have, and ends with that', async () => {
    let load = (): void => {};
    const loaded = new Promise<void>((resolve) => (load = resolve));
    const prewarm = vi.fn(() => loaded);
    const scene = makeScene({ ...scatterAssets(), prewarm });
    const { renderer } = recordingCompiler();
    let compiled = (): void => {};
    const effects = vi
      .spyOn(CombatEffects.prototype, 'compile')
      .mockResolvedValueOnce()
      .mockReturnValueOnce(new Promise((resolve) => (compiled = resolve)));
    let ended = false;
    const warm = scene.prewarm(renderer).then(() => (ended = true));
    // Lost twice, and the models are asked for once all the same: asked for again meanwhile, each would load again.
    for (let lost = 0; lost < 2; lost += 1) renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    expect(prewarm).toHaveBeenCalledTimes(1);
    load();
    await vi.waitFor(() => expect(effects).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve));
    expect([ended, scene.warming]).toEqual([false, true]);
    compiled();
    await warm;
    expect(effects).toHaveBeenCalledTimes(2);
    expect(scene.warming).toBe(false);
  });

  it('bends both meshes of the flowers over one set of tilts and each tile of turf over its own, and lets every scatter mesh take shadows', () => {
    const scene = makeScene({ ...scatterAssets(), character: () => footed(0) });
    scene.addSector(sector());
    scene.tick(0.016);

    const meshes = instancedIn(scatterGroups(scene)[0]!);
    expect(meshes.every((mesh) => mesh.receiveShadow)).toBe(true);
    const meshesPerTilts = new Map<ArrayLike<number>, THREE.InstancedBufferAttribute[]>();
    for (const mesh of meshes) {
      const tilt = mesh.geometry.getAttribute('aTilt') as THREE.InstancedBufferAttribute | undefined;
      if (tilt !== undefined) meshesPerTilts.set(tilt.array, [...(meshesPerTilts.get(tilt.array) ?? []), tilt]);
    }
    // Nine tiles of turf over its 20 m, then the flowers' heads and stems.
    expect([...meshesPerTilts.values()].map((attributes) => attributes.length)).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);

    // A foot in one flower flags both meshes' tilts for upload on every frame it moves them.
    const tufted = meshes.find((mesh) => meshesPerTilts.get(mesh.geometry.getAttribute('aTilt').array)?.length === 2)!;
    const matrix = new THREE.Matrix4();
    tufted.getMatrixAt(0, matrix);
    const root = new THREE.Vector3().setFromMatrixPosition(matrix);
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: root.x + 0.02, z: root.z } }));
    for (let frame = 0; frame < 10; frame += 1) scene.tick(1 / 60);
    const attributes = meshesPerTilts.get(tufted.geometry.getAttribute('aTilt').array)!;
    expect([...(attributes[0]!.array as Float32Array)].some((value) => Math.abs(value) > 0.1)).toBe(true);
    expect(attributes.map((attribute) => attribute.version)).toEqual([10, 10]);
  });

  it('takes the scatter of a sector left in play off the screen at once, and bends its grass no more before its disposal', () => {
    const scene = makeScene({ ...scatterAssets(), character: () => footed(0) });
    scene.spreadSectors = true;
    scene.placeEntity(player());
    scene.addSector(sector());
    scene.tick(0.016);
    const [group] = scatterGroups(scene);
    // A second sector's turf, which keeps the spring and the uploads going once the first has left.
    scene.addSector(outdoorSector('FarMeadow', { x: 0, z: -200 }));
    scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(2);
    const tufted = (group!.children as THREE.InstancedMesh[]).find((mesh) => mesh.geometry.getAttribute('aTilt') !== undefined)!;
    const matrix = new THREE.Matrix4();
    tufted.getMatrixAt(0, matrix);
    const root = new THREE.Vector3().setFromMatrixPosition(matrix);
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: root.x + 0.02, z: root.z } }));
    const tilt = tufted.geometry.getAttribute('aTilt') as THREE.InstancedBufferAttribute;
    scene.tick(1 / 60);
    const bent = tilt.version;
    expect(bent).toBeGreaterThan(0);

    scene.removeSector('EdariaSquare');
    expect(group!.parent).toBeNull();
    const leaning = Array.from(tilt.array);
    for (let frame = 0; frame < 5; frame += 1) scene.tick(1 / 60);
    expect(Array.from(tilt.array)).toEqual(leaning);
    expect(tilt.version).toBe(bent);
  });

  it('gives each of two sectors growing the same grass its own tilts', () => {
    const scene = makeScene(scatterAssets());
    scene.addSector(sector());
    scene.addSector(outdoorSector('NorthMeadow', { x: 0, z: -20 }));
    scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(1);
    scene.tick(0.016);

    const [first, second] = scatterGroups(scene);
    expect(tilts(first!).length).toBeGreaterThan(0);
    for (const attribute of tilts(first!)) expect(tilts(second!).map((other) => other.array)).not.toContain(attribute.array);
  });

  it('stands a pebble at the size and origin of a placed model, the parent node included', () => {
    const assets = scatterAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ ground: { backgroundMaterialId: 'forest-floor', marks: [] } }));
    scene.tick(0.016);

    // A wood grows no flowers, so its pebbles are all that is not turf.
    const [instanced] = strewnIn(scatterGroups(scene)[0]!) as [THREE.InstancedMesh];
    const placed = new THREE.Box3().setFromObject(assets.prototype);
    instanced.geometry.computeBoundingBox();
    const box = instanced.geometry.boundingBox!;
    expect(box.min.toArray().map((value) => value.toFixed(6))).toEqual(placed.min.toArray().map((value) => value.toFixed(6)));
    expect(box.max.toArray().map((value) => value.toFixed(6))).toEqual(placed.max.toArray().map((value) => value.toFixed(6)));
  });

  it("frees its clones, its instance buffers, and its turf's material with its sector, and leaves the prototype alone", () => {
    const assets = scatterAssets();
    const scene = makeScene(assets);
    scene.addSector(sector({ ground: { backgroundMaterialId: 'forest-floor', marks: [] } }));
    scene.tick(0.016);
    const [group] = scatterGroups(scene);
    const disposes = [
      ...instancedIn(group!).flatMap((mesh) => [vi.spyOn(mesh.geometry, 'dispose'), vi.spyOn(mesh, 'dispose')]),
      vi.spyOn(turfIn(group!)[0]!.material as THREE.Material, 'dispose'),
    ];
    expect(strewnIn(group!)).toHaveLength(1);
    const prototypeGeometry = (assets.prototype.children[0]!.children[0] as THREE.Mesh).geometry;
    const prototypeDispose = vi.spyOn(prototypeGeometry, 'dispose');

    scene.removeSector('EdariaSquare');

    for (const spy of disposes) expect(spy).toHaveBeenCalled();
    expect(prototypeDispose).not.toHaveBeenCalled();
    expect(prototypeGeometry.getAttribute('position')).toBeDefined();
    expect(scatterGroups(scene)).toEqual([]);
  });

  it('grows again away from a moved placement without rasterizing either ground again', () => {
    const held = heldJobs(rasterizeGround);
    const scene = makeScene(scatterAssets(), undefined, { rasterize: held.run });
    const west = outdoorSector('West', { x: 0, z: 0 });
    const east = outdoorSector('East', { x: 20, z: 0 });
    scene.addSector(west);
    scene.addSector(east);
    scene.tick(0.016);
    held.release();
    scene.tick(0.016);
    scene.tick(0.016);
    const westGroup = (): THREE.Object3D => scatterGroups(scene).find((group) => instancesNear(turfIn(group), { x: 5, z: 5 }, 5) > 0)!;
    const { boxed, at } = boxedOverFlower(west);
    expect(instancesNear(strewnIn(westGroup()), at, 0.4)).toBeGreaterThan(0);

    scene.addSector(boxed);
    scene.tick(0.016);
    scene.tick(0.016);

    expect(held.jobs).toEqual([]);
    expect(instancesNear(strewnIn(westGroup()), at, 0.4)).toBe(0);
  });

  it("keeps its turf off a neighbor's door as its placement moves toward the border", () => {
    const scene = makeScene(scatterAssets());
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    const westGroup = (): THREE.Object3D => scatterGroups(scene).find((group) => instancesNear(turfIn(group), { x: 5, z: 5 }, 5) > 0)!;
    const doorAt = (x: number): SectorView =>
      outdoorSector(
        'East',
        { x: 20, z: 0 },
        {
          placements: [placement('door-1', 'door', { x, z: 10, yaw: 90 })],
          doors: [{ id: 'in', placement: 'door-1', anchor: 'main', target: { sector: 'Room', door: 'out' } }],
        },
      );
    scene.addSector(doorAt(5));
    scene.tick(0.016);
    expect(instancesNear(turfIn(westGroup()), { x: 19.7, z: 10 }, 0.3)).toBeGreaterThan(0);
    scene.addSector(doorAt(0.3));
    scene.tick(0.016);
    expect(instancesNear(turfIn(westGroup()), { x: 19.7, z: 10 }, 0.3)).toBe(0);
  });

  it("keeps off a placement of a neighbor held undrawn beside it as off a drawn one's, and grows nothing for the one held", () => {
    const east = outdoorSector('East', { x: 20, z: 0 }, { placements: [placement('box-1', 'box', { x: 0.2, z: 5 })] });
    const asked = (hold: boolean): ScatterInputs[] => {
      const held = heldJobs(scatterSector);
      const scene = makeScene(scatterAssets(), undefined, undefined, { scatter: held.run });
      if (hold) scene.holdBeside(east);
      else scene.addSector(east);
      scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
      for (let frame = 0; frame < 3; frame += 1) scene.tick(0.016);
      return held.jobs.map((job) => job.inputs);
    };

    const drawn = asked(false).find((inputs) => inputs.sector.name === 'West');
    expect(asked(true)).toEqual([drawn]);
    expect(drawn?.neighbors).toEqual([east]);
  });

  it("grows on a sector drawn before the pebble's model was cached once it is", async () => {
    const assets = scatterAssets();
    let cached = false;
    const scene = makeScene({ ...assets, prototypeMeshes: (id) => (cached ? assets.prototypeMeshes(id) : undefined) });
    scene.addSector(sector());
    scene.tick(0.016);
    expect(scatterGroups(scene)).toEqual([]);

    cached = true;
    await scene.prewarm();
    scene.tick(0.016);

    expect(scatterGroups(scene)).toHaveLength(1);
  });

  /** Whether a foot of a body bends the grass over ten frames, with its bone named `bone` and `height` meters above the ground. */
  function footBends(height: number, bone = 'footl'): boolean {
    const scene = makeScene({ ...scatterAssets(), character: () => footed(height, bone) });
    scene.addSector(sector());
    scene.tick(0.016);
    const group = scatterGroups(scene)[0]!;
    const { array } = turfIn(group)[0]!.instanceMatrix;
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: array[12]! + 0.02, z: array[14]! } }));
    for (let frame = 0; frame < 10; frame += 1) scene.tick(1 / 60);
    return tilts(group).some((attribute) => [...(attribute.array as Float32Array)].some((value) => Math.abs(value) > 0.1));
  }

  it('bends the grass a foot on the ground touches, and none for a foot lifted 0.2 m', () => {
    expect([footBends(0), footBends(0.2)]).toEqual([true, false]);
  });

  /** The names `GLTFLoader` gives the bones of the pack's `ForestWolf`, `ForestBoar`, and `ForestBogey` that rest on the ground. */
  it.each([
    ['wolf', ['FFL', 'FFR', 'FFBL', 'FFBR']],
    ['boar', ['Solebody_L', 'Solebody_R', 'Solebody001_L', 'Solebody001_R']],
    ['bogey', ['Foot1', 'Foot-1']],
  ])("bends the grass under each of a %s's feet", (_kind, bones) => {
    expect(bones.filter((bone) => !footBends(0, bone))).toEqual([]);
  });

  /** A scene grown with grass, and the root of its first tuft, whose lean `tilt` reads. */
  function grown(assets: Partial<ModelAssets>): { scene: WorldScene; root: THREE.Vector3; tilt: () => number; bent: () => boolean } {
    const scene = makeScene({ ...scatterAssets(), ...assets });
    scene.addSector(sector());
    scene.tick(0.016);
    const group = scatterGroups(scene)[0]!;
    const first = group.children[0] as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    first.getMatrixAt(0, matrix);
    const array = first.geometry.getAttribute('aTilt').array as Float32Array;
    return {
      scene,
      root: new THREE.Vector3().setFromMatrixPosition(matrix),
      tilt: () => Math.hypot(array[0]!, array[1]!),
      bent: () => tilts(group).some((attribute) => [...(attribute.array as Float32Array)].some((value) => Math.abs(value) > 0.1)),
    };
  }

  it('bends the grass a held sword hanging into it passes through, and none for one held above it', () => {
    for (const [handHeight, bends] of [
      [0.5, true],
      [1.5, false],
    ] as const) {
      // A foot lifted clear of the grass, so only the sword can bend it.
      const model = footed(0.2);
      const hand = Object.assign(new THREE.Bone(), { name: 'handslotr' });
      hand.position.y = handHeight / CHARACTER_SCALE;
      model.add(hand);
      const sword = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.6, 0.04).translate(0, -0.3, 0));
      const { scene, root, bent } = grown({ character: () => model, hand: sword });
      scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: root.x + 0.02, z: root.z }, outfit: outfit({ mainHand: 'sword' }) }));
      for (let frame = 0; frame < 10; frame += 1) scene.tick(1 / 60);
      expect(bent(), `hand at ${handHeight} m`).toBe(bends);
    }
  });

  /** A dagger as its ground model lies: low and long. */
  const lyingDagger = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 0.1).translate(0, 0.025, 0));
  const dagger = (lootId: string, at: { x: number; z: number }, overrides: Partial<LootMessage> = {}): LootMessage => ({
    lootId,
    x: at.x,
    z: at.z,
    contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'common' },
    ...overrides,
  });

  it('presses the grass under a lying drop flat, and lets it spring back as the drop starts to fade', () => {
    const { scene, root, tilt } = grown({ ground: lyingDagger });
    scene.showLoot(dagger('loot-1', root));
    for (let frame = 0; frame < 30; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeGreaterThan(1.45);

    scene.removeLoot('loot-1', false);
    // Half way through the fade, the drop still drawn.
    for (let frame = 0; frame < 15; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeLessThan(1);
    for (let frame = 0; frame < 165; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeLessThan(0.05);
  });

  /** A trophy as its ground model lies: low and round, as wide as it is long. */
  const lyingWisp = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.05, 0.3).translate(0, 0.025, 0));
  const wisp = (lootId: string, at: { x: number; z: number }): LootMessage => ({
    lootId,
    x: at.x,
    z: at.z,
    contents: { kind: 'trophy', monsterKind: 'ghost' },
  });

  it('presses the grass flat under all a pile of coins covers, from the first coin down on', () => {
    const { scene } = grown({ coin: () => new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.024)) });
    const step = vi.spyOn(GrassSpring.prototype, 'step');
    const pressed = () => step.mock.calls.at(-1)![0].map(({ x, z, radius }) => ({ x, z, radius }));
    scene.showLoot({ lootId: 'pile', x: 5, z: 4, contents: { kind: 'coins', amount: 120 }, from: { x: 6, z: 4 } });
    for (let frame = 0; frame < 20; frame += 1) scene.tick(1 / 60);
    expect(pressed()).toEqual([]);
    for (let frame = 0; frame < 60; frame += 1) scene.tick(1 / 60);
    expect(pressed()).toEqual([{ x: 5, z: 4, radius: 0.43 }]);
    step.mockRestore();
  });

  it('tells as a pile of coins is let go when each coin lands, and nothing of one that lies there already', () => {
    const { scene } = grown({ coin: () => new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.024)) });
    const thrown: [Point, readonly number[]][] = [];
    scene.setSoundSink(silentSink({ coinsThrown: (...pile) => thrown.push(pile) }));
    const contents = { kind: 'coins', amount: 10 } as const;
    scene.showLoot({ lootId: 'lying', x: 5, z: 6, contents });
    scene.showLoot({ lootId: 'pile', x: 5, z: 4, contents, from: { x: 6, z: 4 } });
    for (let frame = 0; frame < 90; frame += 1) scene.tick(1 / 60);
    const [[at, landsIn] = [undefined, []]] = thrown;
    expect([thrown.length, at]).toEqual([1, expect.objectContaining({ x: 5, z: 4 })]);
    const drawn = scene.scene.getObjectsByProperty('isInstancedMesh', true).find((mesh) => (mesh as THREE.InstancedMesh).count === landsIn.length);
    expect(drawn).toBeDefined();
    expect(landsIn.every((seconds) => seconds >= 0.6 && seconds < 1)).toBe(true);
  });

  it("presses the grass under a trophy lying as its kind's model flat", () => {
    const { scene, root, tilt } = grown({ trophy: (monsterKind) => (monsterKind === 'ghost' ? lyingWisp() : undefined) });
    scene.showLoot(wisp('wisp', root));
    for (let frame = 0; frame < 30; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeGreaterThan(1.45);
  });

  /** Another kind's trophy as its ground model lies: low, round, and wider than a wisp. */
  const lyingFang = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.5).translate(0, 0.025, 0));

  /** A tunic as its design lies at the tier: low and square, a further tier's wider. */
  const lyingTunic = (tier: number): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(0.2 * tier, 0.05, 0.2 * tier).translate(0, 0.025, 0));

  /**
   * Each lying model is measured under its own key, an item's apart from a trophy's, one kind's
   * trophy apart from another's, and one tier's design apart from another's, so none takes another's reach.
   */
  it("presses the grass by each lying model's own reach, a dagger, two kinds of trophy, and a tunic at two tiers at once", () => {
    const { scene } = grown({
      ground: (baseId, tier) => (baseId === 'tunic' ? lyingTunic(tier) : lyingDagger()),
      trophy: (monsterKind) => (monsterKind === 'wolf' ? lyingFang() : lyingWisp()),
    });
    scene.showLoot(dagger('dagger', { x: 2, z: 4 }));
    scene.showLoot(wisp('wisp', { x: 5, z: 4 }));
    scene.showLoot({ ...wisp('fang', { x: 8, z: 4 }), contents: { kind: 'trophy', monsterKind: 'wolf' } });
    scene.showLoot(dagger('tunic', { x: 11, z: 4 }, { contents: { kind: 'item', baseId: 'tunic', tier: 1, rarity: 'common' } }));
    scene.showLoot(dagger('raincoat', { x: 14, z: 4 }, { contents: { kind: 'item', baseId: 'tunic', tier: 3, rarity: 'common' } }));
    const step = vi.spyOn(GrassSpring.prototype, 'step');
    scene.tick(1 / 60);
    const [contacts] = step.mock.calls[0]!;
    step.mockRestore();
    expect(contacts.map(({ x, radius }) => ({ x: Math.round(x), radius }))).toEqual([
      { x: 2, radius: expect.closeTo(0.05, 6) },
      { x: 5, radius: expect.closeTo(0.15, 6) },
      { x: 8, radius: expect.closeTo(0.25, 6) },
      { x: 11, radius: expect.closeTo(0.1, 6) },
      { x: 14, radius: expect.closeTo(0.3, 6) },
    ]);
  });

  it('presses nothing with a drop in the air, until it lands', () => {
    const { scene, root, tilt } = grown({ ground: lyingDagger });
    scene.showLoot(dagger('loot-1', root, { from: { x: root.x + 1, z: root.z } }));
    for (let frame = 0; frame < 24; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBe(0);

    for (let frame = 0; frame < 30; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeGreaterThan(1);
  });

  it('presses the grass flat as a thrown drop touches down, while it still hops, as an impact does', () => {
    const { scene, root, tilt } = grown({ ground: lyingDagger });
    scene.showLoot(dagger('loot-1', root, { from: { x: root.x + 1, z: root.z } }));
    // Still in the air at 38 frames of a nightmare's 0.65 s burst.
    for (let frame = 0; frame < 38; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBe(0);

    // Four frames later it is down and hopping, and the grass under it already lies flat.
    for (let frame = 0; frame < 4; frame += 1) scene.tick(1 / 60);
    expect(tilt()).toBeGreaterThan(1.2);
  });

  it('touches the grass once for each held item and each drop drawn, however many lie', () => {
    const model = footed(0.2);
    model.add(Object.assign(new THREE.Bone(), { name: 'handslotr' }), Object.assign(new THREE.Bone(), { name: 'handslotl' }));
    const { scene, root } = grown({ ground: lyingDagger, character: () => model, hand: () => new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1)) });
    scene.placeEntity(player({ id: 'peer-1', kind: 'peer', position: { x: root.x, z: root.z }, outfit: outfit({ mainHand: 'sword', offHand: 'shield' }) }));
    for (let index = 0; index <= LOOT_MARKER_POOL_SIZE; index += 1) scene.showLoot(dagger(`loot-${index}`, { x: 2 + index, z: 4 }));
    const step = vi.spyOn(GrassSpring.prototype, 'step');
    scene.tick(1 / 60);
    const [contacts] = step.mock.calls[0]!;
    step.mockRestore();
    expect(contacts).toHaveLength(2 + LOOT_MARKER_POOL_SIZE);
  });

  it("leaves the grounds and the scatter the view shows nothing of out of the world's render, where three's own culling would draw them, and puts them back after", () => {
    const scene = makeScene(scatterAssets());
    for (const [name, x, z] of [
      ['Middle', 0, 0],
      ['North', 0, -40.96],
      ['South', 0, 40.96],
      ['West', -40.96, 0],
      ['East', 40.96, 0],
    ] as const) {
      scene.addSector(outdoorSector(name, { x, z }, { size: { width: 40.96, depth: 40.96 } }));
    }
    for (let frame = 0; frame < 10 && !scene.isSettled(); frame += 1) scene.tick(0.016);
    expect(scatterGroups(scene)).toHaveLength(5);
    scene.frameShot({ x: 20.48, z: 20.48 }, scaleForZoomFactor(PLAYER_ZOOM.minFactor));
    scene.tick(0.016);
    const grounds = groundMeshes(scene);
    const scatter = scatterGroups(scene).flatMap((group) => group.children);
    const renderer = recordingRenderer();
    renderer.render(scene.scene, scene.camera);

    const { drawn } = renderer.renders.at(-1)!;
    // What three's own culling draws: every mesh whose sphere meets the camera's frustum.
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(scene.camera.projectionMatrix, scene.camera.matrixWorldInverse),
    );
    const leftOut = (meshes: THREE.Object3D[]): THREE.Object3D[] => meshes.filter((mesh) => frustum.intersectsObject(mesh) && !drawn.includes(mesh));
    expect(drawn).toContain(groundAt(scene, 20.48, 20.48));
    expect(scatter.some((mesh) => drawn.includes(mesh))).toBe(true);
    expect(leftOut(grounds).length).toBeGreaterThan(0);
    expect(leftOut(scatter).length).toBeGreaterThan(0);
    expect([...grounds, ...scatter].every((mesh) => mesh.visible)).toBe(true);
  });
});

describe('GPU resource disposal', () => {
  /** The textures of its own a ground's shader reads, by their uniforms. The noise's lattice every ground shares for good, and a contact map goes with its render target. */
  function groundTextures(ground: THREE.Mesh): Map<string, THREE.Texture> {
    const textures = new Map<string, THREE.Texture>();
    for (const [name, { value }] of Object.entries(patchedShader(ground.material as THREE.Material, THREE.ShaderLib.standard).uniforms)) {
      if (value instanceof THREE.Texture && name !== 'uNoiseLattice' && name !== 'uGroundContacts') textures.set(name, value as THREE.Texture);
    }
    return textures;
  }

  /** A pool in the north of a sector and the sea along its south, whose shores two textures of the ground's hold. */
  const waters = sector({
    ground: {
      backgroundMaterialId: 'grass-meadow',
      marks: [['still-water', 4, 4, 8, 4] as const, ['sea', -1, 16, 22, 5] as const].map(([materialId, x, z, width, depth]) => ({
        id: materialId,
        materialId,
        opacity: 1,
        shape: {
          kind: 'polygon',
          points: [
            { x, z },
            { x: x + width, z },
            { x: x + width, z: z + depth },
            { x, z: z + depth },
          ],
        },
      })),
    },
  });

  it.each([
    ['its sector leaves the draw set', (scene: WorldScene) => scene.removeSector('EdariaSquare')],
    [
      'the next space is revealed',
      (scene: WorldScene) => {
        scene.enterSpace(world('EdariaInn'));
        scene.placeEntity(player());
      },
    ],
    ['the splash takes the space down', (scene: WorldScene) => scene.showSplash()],
  ])('disposes the ground and every texture of its own when %s', (_name, leave) => {
    const scene = makeScene();
    scene.addSector(waters);
    scene.tick(0.016);

    const [ground] = groundMeshes(scene);
    const textures = groundTextures(ground!);
    expect([...textures.keys()].toSorted()).toEqual(['uGroundBorders', 'uGroundShore', 'uGroundWeights0', 'uGroundWeights1', 'uSeaLine']);
    const disposes = [ground!.geometry, ground!.material as THREE.Material, ...textures.values()].map((resource) => vi.spyOn(resource, 'dispose'));

    leave(scene);

    for (const spy of disposes) expect(spy).toHaveBeenCalled();
  });

  it('leaves a cached model geometry and material alone when its holder is dropped', () => {
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const geometryDispose = vi.spyOn(geometry, 'dispose');
    const materialDispose = vi.spyOn(material, 'dispose');
    const scene = makeScene({ ...stubModelAssets(), object: () => new THREE.Mesh(geometry, material) });
    scene.addSector(sector({ placements: [placement('box-1', 'box')] }));
    expect(scene._placeholderObjectCount()).toBe(0);

    scene.removeSector('EdariaSquare');

    // `SkeletonUtils.clone` shares both with the prototype, so disposing either would blank every
    // other instance built from the same cache entry.
    expect(geometryDispose).not.toHaveBeenCalled();
    expect(materialDispose).not.toHaveBeenCalled();
  });

  /**
   * The one GPU resource a model clone *does* own. `SkeletonUtils.clone` gives each clone its own
   * `Skeleton`, and `WebGLRenderer` allocates a per-`Skeleton` bone texture that nothing in three.js
   * reclaims — there is no `FinalizationRegistry`, so GC of the wrapper leaks the GL texture.
   */
  it('disposes a cloned skeleton when its entity leaves', () => {
    const { root, skeleton } = skinnedModel();
    const skeletonDispose = vi.spyOn(skeleton, 'dispose');
    const scene = makeScene({ ...stubModelAssets(), character: () => root });
    scene.placeEntity(player());

    scene.removeEntity('self');

    expect(skeletonDispose).toHaveBeenCalled();
  });

  it('disposes a cloned skeleton when the splash takes the space down', () => {
    const { root, skeleton } = skinnedModel();
    const skeletonDispose = vi.spyOn(skeleton, 'dispose');
    const scene = makeScene({ ...stubModelAssets(), character: () => root });
    scene.placeEntity(player());

    scene.showSplash();

    expect(skeletonDispose).toHaveBeenCalled();
  });

  /** An entity of the space being left hangs off the parked root, so the reveal is what frees it. */
  it('disposes a cloned skeleton of the held space once the new one is revealed', () => {
    const { root, skeleton } = skinnedModel();
    const skeletonDispose = vi.spyOn(skeleton, 'dispose');
    let handedOut = false;
    const scene = makeScene({
      ...stubModelAssets(),
      character: () => {
        if (handedOut) return undefined;
        handedOut = true;
        return root;
      },
    });
    scene.placeEntity(player());

    scene.enterSpace(world('EdariaInn'));
    expect(skeletonDispose).not.toHaveBeenCalled();

    scene.placeEntity(player());
    expect(skeletonDispose).toHaveBeenCalled();
  });
});

describe('a nightmare fading out', () => {
  /**
   * Two Ghosts cloned from one prototype, as the pack hands them out: each clone shares the
   * prototype's material and its map. The wall clock runs on with each tick, and `hide` moves it on
   * with no tick, as a hidden tab's does.
   */
  function haunted(reducedMotion = false) {
    const prototype = skinnedModel().root;
    const material = new THREE.MeshStandardMaterial({ map: new THREE.DataTexture() });
    (prototype.children[0] as THREE.SkinnedMesh).material = material;
    const models: THREE.Object3D[] = [];
    let wallMs = 0;
    const scene = new WorldScene(
      {
        ...stubModelAssets(),
        character: () => {
          const model = cloneSkinned(prototype);
          models.push(model);
          return model;
        },
      },
      TEST_REGISTRY,
      1,
      reducedMotion,
      () => wallMs,
    );
    const tick = (seconds: number): void => {
      for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.05) {
        wallMs += 50;
        scene.tick(0.05);
      }
    };
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Ghost', characterModelId: 'ghost', condition: 'fallen' }));
    scene.placeEntity(player({ id: 'monster:2', kind: 'monster', name: 'Ghost', characterModelId: 'ghost', position: { x: 12, z: 10 } }));
    tick(0.05);
    const meshOf = (model: THREE.Object3D): THREE.SkinnedMesh => model.children[0] as THREE.SkinnedMesh;
    return { scene, material, models, meshOf, tick, hide: (ms: number) => (wallMs += ms) };
  }

  const inScene = (scene: WorldScene, model: THREE.Object3D): boolean => scene.scene.getObjectById(model.id) !== undefined;

  it('fades its body to clear where it lies over the seconds, leaving every other body of its kind as it is, and is then gone', () => {
    const { scene, material, models, meshOf, tick } = haunted();
    scene.fadeEntity('monster:1');
    const clone = meshOf(models[0]!).material as THREE.MeshStandardMaterial;
    const cloneDispose = vi.spyOn(clone, 'dispose');
    expect(clone).not.toBe(material);
    expect(clone.transparent).toBe(true);
    expect(clone.map).toBe(material.map);

    const opacities: number[] = [];
    while (opacities.length < 28) {
      tick(0.05);
      opacities.push(clone.opacity);
      expect([material.transparent, material.opacity]).toEqual([false, 1]);
    }
    expect(inScene(scene, models[0]!)).toBe(true);
    expect(opacities.every((opacity, index) => opacity < (opacities[index - 1] ?? 1))).toBe(true);
    expect(clone.opacity).toBeGreaterThan(0);
    expect(clone.opacity).toBeLessThan(1);
    expect(meshOf(models[1]!).material).toBe(material);

    tick(0.2);
    expect(inScene(scene, models[0]!)).toBe(false);
    expect(cloneDispose).toHaveBeenCalled();
    expect([material.transparent, material.opacity]).toEqual([false, 1]);
    expect(meshOf(models[1]!).material).toBe(material);
  });

  it('takes the body at once under reduced motion', () => {
    const { scene, material, models, meshOf } = haunted(true);
    scene.fadeEntity('monster:1');
    expect(inScene(scene, models[0]!)).toBe(false);
    expect(meshOf(models[0]!).material).toBe(material);
  });

  it('takes the body on the tick a stall ends', () => {
    const { scene, models, meshOf, tick, hide } = haunted();
    scene.fadeEntity('monster:1');
    tick(0.5);
    const cloneDispose = vi.spyOn(meshOf(models[0]!).material as THREE.Material, 'dispose');
    hide(2000);
    scene.tick(0.01);
    expect(inScene(scene, models[0]!)).toBe(false);
    expect(cloneDispose).toHaveBeenCalled();
  });

  it('breaks an egg open as its hatchling comes, with none of the straining a blow brings first', () => {
    const { root } = skinnedModel();
    const cap = Object.assign(new THREE.Object3D(), { name: 'Cap' });
    root.add(cap);
    const lift = new THREE.VectorKeyframeTrack('Cap.position', [0, 0.42, 0.6, 1.25], [0, 0, 0, 0, 0, 0, 0, 0.3, 0, 0, 0.3, 0]);
    const clips = [
      new THREE.AnimationClip('Idle', 5, [new THREE.VectorKeyframeTrack('Cap.position', [0, 5], [0, 0, 0, 0, 0, 0])]),
      new THREE.AnimationClip('Death', 1.25, [lift]),
    ];
    const scene = new WorldScene({ ...stubModelAssets(), character: () => root, clipsFor: () => clips }, TEST_REGISTRY, 1, false, () => 0);
    scene.placeEntity(player({ id: 'monster:1', kind: 'monster', name: 'Brood Egg', characterModelId: 'ghost' }));
    for (let ticks = 0; ticks < 10; ticks += 1) scene.tick(0.05);
    expect(cap.position.y).toBe(0);
    scene.hatchEntity('monster:1');
    scene.tick(0.05);
    expect(cap.position.y).toBeCloseTo(0.3 * (0.05 / 0.18), 3);
    for (let ticks = 0; ticks < 15; ticks += 1) scene.tick(0.05);
    expect(inScene(scene, root)).toBe(true);
    scene.tick(0.05);
    expect(inScene(scene, root)).toBe(false);
  });

  it("disposes its clones as a new space starts, and leaves the prototype's material and map", () => {
    const { scene, material, models, meshOf, tick } = haunted();
    scene.fadeEntity('monster:1');
    tick(0.5);
    const cloneDispose = vi.spyOn(meshOf(models[0]!).material as THREE.Material, 'dispose');
    const materialDispose = vi.spyOn(material, 'dispose');
    const mapDispose = vi.spyOn(material.map!, 'dispose');

    scene.enterSpace(world('EdariaInn'));

    expect(cloneDispose).toHaveBeenCalled();
    expect(inScene(scene, models[0]!)).toBe(false);
    expect(materialDispose).not.toHaveBeenCalled();
    expect(mapDispose).not.toHaveBeenCalled();
  });

  it('takes a crumbling body as well as a fading one as a new space starts', () => {
    const { scene, models, tick } = haunted();
    const height = (model: THREE.Object3D): number => model.getWorldPosition(new THREE.Vector3()).y;
    const standing = height(models[1]!);
    scene.fadeEntity('monster:1');
    scene.crumbleEntity('monster:2');
    tick(0.3);
    expect(models.map((model) => inScene(scene, model))).toEqual([true, true]);
    const sunk = height(models[1]!);
    expect(sunk).toBeLessThan(standing);

    scene.enterSpace(world('EdariaInn'));

    expect(models.map((model) => inScene(scene, model))).toEqual([false, false]);
    tick(0.3);
    expect(height(models[1]!)).toBe(sunk);
  });

  it.each([
    ['fades', (scene: WorldScene) => scene.fadeEntity('monster:1')],
    ['crumbles', (scene: WorldScene) => scene.crumbleEntity('monster:1')],
  ] as const)('takes the portrait off the body of a target that %s as it leaves', (_label, depart) => {
    const { scene, models, tick } = haunted();
    const layersOf = (model: THREE.Object3D): boolean[] => {
      const enabled: boolean[] = [];
      model.traverse((object) => enabled.push(...Object.values(PORTRAIT_LAYERS).map((layer) => object.layers.isEnabled(layer))));
      return enabled;
    };
    scene.setPortraitSubject('target', 'monster:1');
    expect(models[0]!.layers.isEnabled(PORTRAIT_LAYERS.target)).toBe(true);

    depart(scene);
    tick(0.1);

    expect(inScene(scene, models[0]!)).toBe(true);
    expect(layersOf(models[0]!).some(Boolean)).toBe(false);
  });
});

describe('speech bubbles leave as they are replaced and expire', () => {
  function sceneWithEntity(now?: () => number): WorldScene {
    const scene = makeScene(stubModelAssets(), now);
    scene.placeEntity(player());
    return scene;
  }

  function lines(scene: WorldScene): string[] {
    return scene.placedBubbles().bubbles.map((bubble) => bubble.lines[0]!);
  }

  it('keeps one bubble per speaker, and drops it when it runs out or its speaker leaves', () => {
    let nowMs = 0;
    const scene = sceneWithEntity(() => nowMs);
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 12, z: 10 } }));
    scene.showSpeechBubble(said('self', ['first'], 5000));
    scene.showSpeechBubble(said('self', ['second'], 1000));
    scene.showSpeechBubble(said('peer', ['mid-sentence'], 5000));
    expect(lines(scene)).toEqual(['second', 'mid-sentence']);

    nowMs = 1000;
    scene.tick(MAX_TICK_DELTA);
    expect(lines(scene)).toEqual(['mid-sentence']);

    scene.removeEntity('peer');
    scene.tick(MAX_TICK_DELTA);
    expect(lines(scene)).toEqual([]);
  });

  it('runs a bubble out on the clock however few frames were drawn, counting from when it was said', () => {
    let nowMs = 0;
    const scene = sceneWithEntity(() => nowMs);
    scene.placeEntity(player({ id: 'peer', kind: 'peer' }));
    scene.showSpeechBubble(said('self', ['before the tab was hidden'], 3000));
    scene.tick(MAX_TICK_DELTA);

    nowMs = 60_000;
    scene.showSpeechBubble(said('peer', ['while it was hidden'], 3000));
    nowMs = 61_000;
    scene.tick(0);

    expect(lines(scene)).toEqual(['while it was hidden']);
  });

  /** A carried bubble whose time ran out on the way through the door. */
  it('shows nothing for a line with no time left', () => {
    const scene = sceneWithEntity();

    expect(scene.showSpeechBubble(said('self', ['too late'], 0))).toBe(false);

    expect(lines(scene)).toEqual([]);
  });

  /** Placed around a bubble that has run out but was not yet swept, the new one would be pushed off its own head. */
  it('places a line around the bubbles still showing, not one that ran out without a frame drawn', () => {
    let nowMs = 0;
    const scene = sceneWithEntity(() => nowMs);
    scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: 12, z: 10 } }));
    scene.placeEntity(player({ id: 'cara', kind: 'peer', position: { x: 12, z: 10 } }));
    scene.showSpeechBubble(said('bren', ['Hallo'], 1000));
    const over = bubbleSaying(scene, 'Hallo')!.center;

    nowMs = 5000;
    scene.showSpeechBubble(said('cara', ['Tschüss'], 3000));

    expect(lines(scene)).toEqual(['Tschüss']);
    expect(bubbleSaying(scene, 'Tschüss')!.center.x).toBeCloseTo(over.x, 9);
    expect(bubbleSaying(scene, 'Tschüss')!.center.y).toBeCloseTo(over.y, 9);
  });
});

describe('the fallen a Mystic senses', () => {
  function sensing(): WorldScene {
    const scene = makeScene();
    scene.placeEntity(player());
    scene.setViewportSize(800, 800);
    return scene;
  }

  it('marks none lying on screen, and pins a marker toward each lying off it, inside the screen', () => {
    const scene = sensing();
    scene.showSensed([
      { name: 'Ida', x: 11, z: 10 },
      { name: 'Mira', x: 40, z: 10 },
    ]);
    const { halfSize, markers } = scene.placedMarkers();
    expect(markers.map(({ name }) => name)).toEqual(['Mira']);
    const [marker] = markers;
    const toward = screenOf(scene, new THREE.Vector3(40, 0, 10));
    expect(Math.atan2(marker!.center.y, marker!.center.x)).toBeCloseTo(Math.atan2(toward.y, toward.x), 6);
    expect(marker!.toward).toBeCloseTo(Math.atan2(toward.y - marker!.center.y, toward.x - marker!.center.x), 9);
    expect(Math.abs(marker!.center.x)).toBeLessThan(halfSize.x);
    expect(Math.max(Math.abs(marker!.center.x) / halfSize.x, Math.abs(marker!.center.y) / halfSize.y)).toBeGreaterThan(0.5);
  });

  it('keeps a marker clear of what covers the screen, and a voice pinned the same way clear of the marker', () => {
    const scene = sensing();
    scene.showSensed([{ name: 'Mira', x: 40, z: 10 }]);
    const open = scene.placedMarkers().markers[0]!.center;
    const { halfSize } = scene.placedMarkers();
    const panel = { left: open.x - 0.3, bottom: open.y - 0.3, right: open.x + 0.3, top: open.y + 0.3 };
    scene.setScreenOccluders([
      { left: panel.left / halfSize.x, bottom: panel.bottom / halfSize.y, right: panel.right / halfSize.x, top: panel.top / halfSize.y },
    ]);
    scene.showSpeechBubble(voiced('bren', ['Hallo'], { x: 40, z: 10 }));
    scene.tick(MAX_TICK_DELTA);

    const marker = scene.placedMarkers().markers[0]!.center;
    expect(Math.hypot(marker.x - open.x, marker.y - open.y)).toBeGreaterThan(0.3);
    const bubble = bubbleSaying(scene, 'Hallo')!;
    expect(Math.hypot(bubble.center.x - marker.x, bubble.center.y - marker.y)).toBeGreaterThan(0.3);
  });

  it('marks nothing in a new space until the server says again', () => {
    const scene = sensing();
    scene.showSensed([{ name: 'Mira', x: 40, z: 10 }]);
    scene.enterSpace(world('Hall'));
    expect(scene.placedMarkers().markers).toEqual([]);
  });
});

describe('speech bubbles hang round a head on screen and are pinned at the edge otherwise', () => {
  /** A line as wide as a bubble gets. */
  const LONG = 'Hallo Welt, wie geht es dir heute?';

  /** The player at (10, 10), and a peer `x` meters along. */
  function sceneWithPeer(x: number, aspect = 1, now?: () => number): WorldScene {
    const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, aspect, false, now);
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x, z: 10 } }));
    return scene;
  }

  function bodyOf(bubble: PlacedBubble): { left: number; bottom: number; right: number; top: number } {
    const { center, size } = bubble;
    return { left: center.x - size.width / 2, bottom: center.y - size.height / 2, right: center.x + size.width / 2, top: center.y + size.height / 2 };
  }

  function insideScreen(scene: WorldScene, bubble: PlacedBubble): boolean {
    const { halfSize } = scene.placedBubbles();
    const body = bodyOf(bubble);
    return body.left >= -halfSize.x && body.right <= halfSize.x && body.bottom >= -halfSize.y && body.top <= halfSize.y;
  }

  /** Runs the scene long enough for every bubble to settle where it is going. */
  function settle(scene: WorldScene): void {
    for (let frame = 0; frame < 20; frame += 1) scene.tick(MAX_TICK_DELTA);
  }

  it('hangs the bubble of a speaker on screen over their head', () => {
    const scene = sceneWithPeer(11);

    expect(scene.showSpeechBubble(said('peer', ['Hallo'], 3000))).toBe(false);

    const bubble = bubbleSaying(scene, 'Hallo')!;
    const head = screenOf(scene, new THREE.Vector3(11, CHARACTER_SCALE, 10));
    expect(bubble.mode).toBe('anchored');
    expect(bubble.center.x).toBeCloseTo(head.x, 9);
    expect(bodyOf(bubble).bottom).toBeGreaterThan(head.y);
  });

  /** It looks for the spot round the head afresh rather than keeping the offset it had while pinned. */
  it('pins the bubble of a speaker off screen at the edge, and hangs it on their head once they walk into view', () => {
    const scene = sceneWithPeer(40);

    expect(scene.showSpeechBubble(said('peer', ['Hallo'], 3000))).toBe(true);

    const pinned = bubbleSaying(scene, 'Hallo')!;
    const { halfSize } = scene.placedBubbles();
    expect(pinned.mode).toBe('pinned');
    expect(Math.max(Math.abs(pinned.center.x) / halfSize.x, Math.abs(pinned.center.y) / halfSize.y)).toBeGreaterThan(0.5);
    expect(insideScreen(scene, pinned)).toBe(true);

    scene.updatePosition('peer', { x: 11, z: 10 }, 0, undefined);
    scene.tick(MAX_TICK_DELTA);
    expect(bubbleSaying(scene, 'Hallo')!.mode).toBe('anchored');
    settle(scene);
    expect(bubbleSaying(scene, 'Hallo')!.center.x).toBeCloseTo(screenOf(scene, new THREE.Vector3(11, CHARACTER_SCALE, 10)).x, 6);
  });

  /** The camera is turned 35 degrees, so a voice due east is not drawn straight to the right. */
  it('pins a voice with no body toward where its source is drawn', () => {
    const scene = sceneWithPeer(11);
    const source = { x: 40, z: 10 };

    expect(scene.showSpeechBubble(voiced('bren', ['Hallo'], source))).toBe(true);

    const toward = screenOf(scene, new THREE.Vector3(source.x, 0, source.z));
    const pinned = bubbleSaying(scene, 'Hallo')!.center;
    expect(Math.abs(toward.y)).toBeGreaterThan(0.1);
    expect(Math.atan2(pinned.y, pinned.x)).toBeCloseTo(Math.atan2(toward.y, toward.x), 6);
  });

  /** Zoomed in all the way in a window 160 px tall, four lines held at their smallest readable size are taller than the screen above the player's head. */
  it("hangs the player's own bubble beside their head when the screen has no room above it", () => {
    const scene = sceneWithPeer(11);
    scene.applyZoomFactor(1.4);
    scene.setViewportSize(160, 160);

    expect(scene.showSpeechBubble(said('self', ['one', 'two', 'three', 'four'], 3000))).toBe(false);

    const bubble = bubbleSaying(scene, 'one')!;
    expect(bubble.mode).toBe('anchored');
    expect(insideScreen(scene, bubble)).toBe(true);
  });

  /** 6.3 m across the screen is drawn 0.9 of the way to its edge. */
  it.each([1, -1])('slides the bubble of a speaker drawn near the screen edge on side %i inward', (side) => {
    const yaw = (ORTHO_RIG.yawDegrees * Math.PI) / 180;
    const across = { x: 10 + side * 6.3 * Math.cos(yaw), z: 10 - side * 6.3 * Math.sin(yaw) };
    const scene = makeScene();
    scene.placeEntity(player());
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: across }));
    const feet = screenOf(scene, new THREE.Vector3(across.x, 0, across.z));
    expect((side * feet.x) / scene.placedBubbles().halfSize.x).toBeCloseTo(0.9, 6);

    expect(scene.showSpeechBubble(said('peer', [LONG], 3000))).toBe(false);

    const bubble = bubbleSaying(scene, LONG)!;
    expect(bubble.mode).toBe('anchored');
    expect(insideScreen(scene, bubble)).toBe(true);
  });

  /** A 160 x 1000 window shows 2.24 m across, narrower than the 2.4 m of a full bubble. */
  it('keeps the bubble of a speaker beside the player overhead in a window narrower than a bubble', () => {
    const scene = sceneWithPeer(10.5, 0.16);
    expect(speechBubbleFrameSize([LONG], 'say').width * 0.016).toBeGreaterThan(2 * scene.placedBubbles().halfSize.x);

    expect(scene.showSpeechBubble(said('peer', [LONG], 3000))).toBe(false);

    expect(bubbleSaying(scene, LONG)!.mode).toBe('anchored');
  });

  /** Outdoors a voice with no body hangs its bubble over its spot at doorway height, on the building over a door. */
  it('hangs the bubble of a voice through a door over the doorway when it is on screen', () => {
    const scene = sceneWithPeer(11);

    expect(scene.showSpeechBubble(voiced('bren', ['Hilfe!'], { x: 11, z: 9 }, { kind: 'yell' }))).toBe(false);

    const bubble = bubbleSaying(scene, 'Hilfe!')!;
    const doorway = screenOf(scene, new THREE.Vector3(11, 2.2, 9));
    expect(bubble.mode).toBe('anchored');
    expect(bubble.center.x).toBeCloseTo(doorway.x, 9);
    expect(bodyOf(bubble).bottom).toBeGreaterThan(doorway.y);
    expect(bubble.tail!.y).toBeCloseTo(doorway.y, 9);
  });

  it('keeps a bubble clear of what covers the screen over its speaker', () => {
    const scene = sceneWithPeer(11);
    const head = screenOf(scene, new THREE.Vector3(11, CHARACTER_SCALE, 10));
    const { halfSize } = scene.placedBubbles();
    const panel = { left: head.x - 0.6, bottom: head.y + 0.05, right: head.x + 0.6, top: head.y + 1 };
    scene.setScreenOccluders([
      { left: panel.left / halfSize.x, bottom: panel.bottom / halfSize.y, right: panel.right / halfSize.x, top: panel.top / halfSize.y },
    ]);

    expect(scene.showSpeechBubble(said('peer', ['Hallo'], 3000))).toBe(false);

    const body = bodyOf(bubbleSaying(scene, 'Hallo')!);
    expect(body.left >= panel.right || body.right <= panel.left || body.bottom >= panel.top || body.top <= panel.bottom).toBe(true);
  });

  it('keeps the bubbles of two speakers standing together apart', () => {
    const scene = sceneWithPeer(12);
    scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: 12, z: 10 } }));

    scene.showSpeechBubble(said('peer', ['Hallo'], 3000));
    scene.showSpeechBubble(said('bren', ['Wer kommt mit?'], 3000));
    settle(scene);

    const first = bodyOf(bubbleSaying(scene, 'Hallo')!);
    const second = bodyOf(bubbleSaying(scene, 'Wer kommt mit?')!);
    expect(first.left >= second.right || first.right <= second.left || first.bottom >= second.top || first.top <= second.bottom).toBe(true);
  });

  describe('in a room', () => {
    /** The player in the middle of a 10 x 10 m room, zoomed by `zoom`, in a window `aspect` times as wide as it is tall. */
    function roomScene(zoom: number, aspect = 1): WorldScene {
      const scene = new WorldScene(stubModelAssets(), TEST_REGISTRY, aspect, false);
      const entered = world('Hall');
      scene.enterSpace(entered);
      const room = interiorSector('Hall');
      entered.addSector(room);
      scene.addSector(room);
      scene.placeEntity(player({ position: { x: 5, z: 5 } }));
      scene.applyZoomFactor(zoom);
      return scene;
    }

    it('shows a voice from the door just past the wall, in the dark, with its tail toward the wall', () => {
      const scene = roomScene(0.78);

      expect(scene.showSpeechBubble(voiced('bren', ['Hilfe!'], { x: 5, z: 0 }, { kind: 'yell' }))).toBe(false);

      const bubble = bubbleSaying(scene, 'Hilfe!')!;
      expect(bubble.mode).toBe('fixed');
      expect(bodyOf(bubble).bottom).toBeGreaterThan(screenOf(scene, new THREE.Vector3(5, 1.728, 0)).y);
      expect(insideScreen(scene, bubble)).toBe(true);
      expect(bubble.tail!.y).toBeLessThan(bodyOf(bubble).bottom);
    });

    /** A side wall leaves room for a bubble beside it only in a wide window. */
    it.each([
      [{ x: 10, z: 5 }, 'east'],
      [{ x: 0, z: 5 }, 'west'],
      [{ x: 5, z: 10 }, 'south'],
    ] as const)('points the tail of a voice from the door at %j back toward its %s wall', (source, _wall) => {
      const scene = roomScene(0.78, 2);

      expect(scene.showSpeechBubble(voiced('bren', ['Hilfe!'], source))).toBe(false);

      const bubble = bubbleSaying(scene, 'Hilfe!')!;
      const body = bodyOf(bubble);
      const tail = bubble.tail!;
      const wall = screenOf(scene, new THREE.Vector3(source.x, 1.25, source.z));
      expect(bubble.mode).toBe('fixed');
      expect(tail.x < body.left || tail.x > body.right || tail.y < body.bottom || tail.y > body.top).toBe(true);
      expect(Math.hypot(tail.x - wall.x, tail.y - wall.y)).toBeLessThan(Math.hypot(bubble.center.x - wall.x, bubble.center.y - wall.y));
    });

    /** Its spot past the wall is the one place it can go, and a bubble round a head can go anywhere round it, so it takes its spot first. */
    it('places a voice from the door before a bubble round a head that spoke earlier', () => {
      const scene = roomScene(0.78);
      scene.placeEntity(player({ id: 'aya', kind: 'peer', position: { x: 5, z: 1 } }));
      scene.showSpeechBubble(voiced('aya', ['Hallo'], { x: 5, z: 1 }));

      scene.showSpeechBubble(voiced('bren', ['Hilfe!'], { x: 5, z: 0 }, { kind: 'yell' }));
      scene.tick(MAX_TICK_DELTA);

      expect(scene.placedBubbles().bubbles.map((bubble) => [bubble.lines[0], bubble.mode])).toEqual([
        ['Hilfe!', 'fixed'],
        ['Hallo', 'anchored'],
      ]);
    });

    it('hangs it over the yeller once they come in through the door', () => {
      const scene = roomScene(0.78);
      scene.showSpeechBubble(voiced('bren', ['Hilfe!'], { x: 5, z: 0 }, { kind: 'yell' }));
      expect(bubbleSaying(scene, 'Hilfe!')!.mode).toBe('fixed');

      scene.placeEntity(player({ id: 'bren', kind: 'peer', position: { x: 5, z: 1 } }));
      scene.tick(MAX_TICK_DELTA);

      expect(bubbleSaying(scene, 'Hilfe!')!.mode).toBe('anchored');
    });

    it('pins it at the edge of the screen when the wall is off screen', () => {
      const scene = roomScene(1.4, 0.2);
      expect(speechBubbleFrameSize([LONG], 'say').width * 0.016).toBeGreaterThan(2 * scene.placedBubbles().halfSize.x);

      expect(scene.showSpeechBubble(voiced('bren', [LONG], { x: 0, z: 5 }))).toBe(true);
    });
  });

  /** At the closest zoom a 200 x 1000 window shows 2 m across, less than the 2.4 m a full bubble is wide. */
  it('centers a pinned bubble across a window too narrow for it', () => {
    const scene = sceneWithPeer(40, 0.2);
    scene.applyZoomFactor(1.4);
    expect(speechBubbleFrameSize([LONG], 'say').width * 0.016).toBeGreaterThan(2 * scene.placedBubbles().halfSize.x);

    expect(scene.showSpeechBubble(said('peer', [LONG], 3000))).toBe(true);

    expect(bubbleSaying(scene, LONG)!.center.x).toBe(0);
  });

  it("keeps the bubbles with the outgoing space until the player lands, then carries the player's own through the door for the rest of its time", () => {
    let nowMs = 0;
    const scene = sceneWithPeer(11, 1, () => nowMs);
    scene.showSpeechBubble(said('self', ['Hallo'], 3000));
    scene.showSpeechBubble(said('peer', ['Tschüss'], 3000));
    nowMs = 1000;
    scene.tick(MAX_TICK_DELTA);

    scene.enterSpace(world('EdariaInn'));
    scene.tick(MAX_TICK_DELTA);
    expect(scene.placedBubbles().bubbles.map((bubble) => bubble.lines[0])).toEqual(['Hallo', 'Tschüss']);

    scene.placeEntity(player({ position: { x: 2, z: 2 } }));
    scene.placeEntity(player({ id: 'peer', kind: 'peer', position: { x: 3, z: 2 } }));
    expect(scene.placedBubbles().bubbles.map((bubble) => bubble.lines[0])).toEqual(['Hallo']);
    expect(bubbleSaying(scene, 'Hallo')!.center.x).toBeCloseTo(screenOf(scene, new THREE.Vector3(2, 0, 2)).x, 6);
    nowMs = 2999;
    scene.tick(MAX_TICK_DELTA);
    expect(bubbleSaying(scene, 'Hallo')).toBeDefined();
    nowMs = 3000;
    scene.tick(MAX_TICK_DELTA);
    expect(scene.placedBubbles().bubbles).toEqual([]);
  });

  it('carries no bubble to the splash', () => {
    const scene = sceneWithPeer(11);
    scene.showSpeechBubble(said('self', ['Hallo'], 3000));

    scene.showSplash();
    scene.placeEntity(player());

    expect(scene.placedBubbles().bubbles).toEqual([]);
  });

  it.each([
    [1, 1],
    [0.5, 0.575],
  ])('draws a line heard at clarity %f at opacity %f', (clarity, opacity) => {
    const scene = sceneWithPeer(11);

    scene.showSpeechBubble(said('peer', ['Hallo'], 3000, { clarity }));

    expect(bubbleSaying(scene, 'Hallo')!.opacity).toBeCloseTo(opacity, 12);
  });

  it('draws each kind of speech in its own style, its tail toward the head it hangs over or the edge it is pinned to', () => {
    const scene = sceneWithPeer(11);

    scene.showSpeechBubble(said('peer', ['psst'], 3000, { kind: 'whisper' }));
    // Straight away from the camera, which is drawn straight up the screen.
    const yaw = (ORTHO_RIG.yawDegrees * Math.PI) / 180;
    const away = { x: 10 - 40 * Math.sin(yaw), z: 10 - 40 * Math.cos(yaw) };
    scene.showSpeechBubble(voiced('bren', ['Hilfe!'], away, { kind: 'yell' }));

    const whisper = bubbleSaying(scene, 'psst')!;
    const yell = bubbleSaying(scene, 'Hilfe!')!;
    expect([whisper.kind, yell.kind]).toEqual(['whisper', 'yell']);
    expect(whisper.tail!.y).toBeLessThan(bodyOf(whisper).bottom);
    expect(yell.mode).toBe('pinned');
    expect(yell.tail!.y).toBeGreaterThan(bodyOf(yell).top);
  });
});

describe('speech balloon art', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A path recording the points it passes through, the rects added to it, and whether it was closed. */
  class RecordedPath {
    points: { x: number; y: number }[] = [];
    rects: number[][] = [];
    closed = false;
    moveTo(x: number, y: number): void {
      this.points.push({ x, y });
    }
    lineTo(x: number, y: number): void {
      this.points.push({ x, y });
    }
    arcTo(): void {}
    rect(...args: number[]): void {
      this.rects.push(args);
    }
    closePath(): void {
      this.closed = true;
    }
  }

  /** A 2D context that records what is drawn on it. `events` is the order of its calls. */
  function recordingContext(): {
    context: CanvasRenderingContext2D;
    strokes: { color: unknown; width: unknown; dash: number[] }[];
    stroked: RecordedPath[];
    fills: RecordedPath[];
    fillAlphas: number[];
    fillStyles: unknown[];
    textStyles: unknown[];
    clips: { path: RecordedPath; rule: string | undefined }[];
    clears: number[][];
    transforms: number[][];
    copies: { alpha: number; image: unknown; rects: number[] }[];
    events: string[];
  } {
    const strokes: { color: unknown; width: unknown; dash: number[] }[] = [];
    const stroked: RecordedPath[] = [];
    const fills: RecordedPath[] = [];
    const fillAlphas: number[] = [];
    const fillStyles: unknown[] = [];
    const textStyles: unknown[] = [];
    const clips: { path: RecordedPath; rule: string | undefined }[] = [];
    const clears: number[][] = [];
    const transforms: number[][] = [];
    const copies: { alpha: number; image: unknown; rects: number[] }[] = [];
    const events: string[] = [];
    let dash: number[] = [];
    const context = {
      canvas: { width: 0, height: 0 },
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      save() {
        events.push('save');
      },
      restore() {
        events.push('restore');
      },
      clip(path: RecordedPath, rule?: string) {
        clips.push({ path, rule });
        events.push('clip');
      },
      setTransform(...matrix: number[]) {
        transforms.push(matrix);
        events.push('transform');
      },
      clearRect(...rect: number[]) {
        clears.push(rect);
        events.push('clear');
      },
      fillText() {
        textStyles.push(context.fillStyle);
        events.push('text');
      },
      drawImage(image: unknown, ...rects: number[]) {
        copies.push({ alpha: context.globalAlpha, image, rects });
        events.push('copy');
      },
      fill(path: RecordedPath) {
        fills.push(path);
        fillAlphas.push(context.globalAlpha);
        fillStyles.push(context.fillStyle);
        events.push('fill');
      },
      setLineDash(next: number[]) {
        dash = next;
      },
      stroke(path: RecordedPath) {
        stroked.push(path);
        strokes.push({ color: context.strokeStyle, width: context.lineWidth, dash });
      },
    };
    vi.stubGlobal('Path2D', RecordedPath);
    return {
      context: context as unknown as CanvasRenderingContext2D,
      strokes,
      stroked,
      fills,
      fillAlphas,
      fillStyles,
      textStyles,
      clips,
      clears,
      transforms,
      copies,
      events,
    };
  }

  it.each([
    ['whisper', [{ color: '#2c2230', width: 1.7, dash: [4.5, 3] }]],
    ['say', [{ color: '#2c2230', width: 1.7, dash: [] }]],
    [
      'yell',
      [
        { color: '#2c2230', width: 4.8, dash: [] },
        { color: 'rgb(255, 222, 0)', width: 2, dash: [] },
      ],
    ],
  ] as const)('outlines a %s balloon with %j', (kind, strokes) => {
    const recorded = recordingContext();

    paintSpeechBubble(recorded.context, ['Hallo'], kind, undefined);

    expect(recorded.strokes).toEqual(strokes);
  });

  it.each(['whisper', 'say', 'yell'] as const)('fills a %s balloon with solid paper under text in ink', (kind) => {
    const recorded = recordingContext();

    paintSpeechBubble(recorded.context, ['Hallo'], kind, undefined);

    expect(recorded.fillStyles).toEqual(['#fbf1da']);
    expect(recorded.textStyles).toEqual(['#2c2230']);
  });

  it("bursts a yell's outline into teeth", () => {
    const edges = (kind: SpeechKind): number => {
      const recorded = recordingContext();
      paintSpeechBubble(recorded.context, ['Hallo'], kind, undefined);
      return recorded.fills[0]!.points.length;
    };

    expect(edges('yell')).toBeGreaterThan(4 * edges('say'));
  });

  /** Stroked as two lines, a tail and its body meet as two cut-off ends that never quite join. */
  it.each(['whisper', 'say', 'yell'] as const)('fills and strokes a %s body and its tail as one closed outline through the tip', (kind) => {
    const recorded = recordingContext();
    const tip = { x: 70, y: 60 };

    paintSpeechBubble(recorded.context, ['Hallo'], kind, tip);

    const [outline] = recorded.fills;
    expect(recorded.fills).toHaveLength(1);
    expect(outline!.closed).toBe(true);
    expect(outline!.points).toContainEqual(tip);
    expect(recorded.stroked.every((path) => path === outline)).toBe(true);
  });

  /**
   * Where the tail leaves the body: the two points either side of the tip lie on the edge facing it,
   * and the stretch between them lies on the tip's side of that edge's middle. A tail leaving the far
   * edge, or mirrored along its own, would cross the text.
   */
  it.each([
    ['above, left of the middle', { x: 10, y: -20 }, 'y', 'top'],
    ['below, right of the middle', { x: 70, y: 70 }, 'y', 'bottom'],
    ['below, left of the middle', { x: 10, y: 70 }, 'y', 'bottom'],
    ['to the right, low', { x: 120, y: 40 }, 'x', 'right'],
    ['to the left, high', { x: -40, y: 8 }, 'x', 'left'],
  ] as const)('leaves a say from the edge facing a tip %s', (_where, tip, axis, edge) => {
    const recorded = recordingContext();
    const lines = ['Hallo Welt', 'wie geht', 'es dir?'];
    const frame = speechBubbleFrameSize(lines, 'say');

    paintSpeechBubble(recorded.context, lines, 'say', tip);

    const points = recorded.fills[0]!.points;
    const at = points.findIndex((point) => point.x === tip.x && point.y === tip.y);
    const mouth = [points[at - 1]!, points[at + 1]!];
    const middle = { x: frame.width / 2, y: frame.height / 2 };
    for (const point of mouth) {
      if (edge === 'top' || edge === 'left') expect(point[axis]).toBeLessThan(middle[axis] - 5);
      else expect(point[axis]).toBeGreaterThan(middle[axis] + 5);
    }
    const along = axis === 'y' ? 'x' : 'y';
    const stretch = (mouth[0]![along] + mouth[1]![along]) / 2;
    expect(Math.sign(stretch - middle[along])).toBe(Math.sign(tip[along] - middle[along]));
  });

  /** As the layout points it, straight out of the edge it judges on the whole frame, so the tail does not bend round a corner. */
  it('leaves a yell from the side a short tail points straight out of, near its diagonal', () => {
    const recorded = recordingContext();
    const lines = ['Hallo Welt, wie geht es dir heute?'];
    const frame = speechBubbleFrameSize(lines, 'yell');
    const size = { width: frame.width * OVERLAY_METERS_PER_PIXEL, height: frame.height * OVERLAY_METERS_PER_PIXEL };
    // Toward a voice just under the frame's diagonal, judged on the frame: a side.
    const toward = { x: size.width, y: -size.height * 0.95 };
    const tip = tailTip({ x: 0, y: 0 }, size, { toward })!;
    const overlayTip = { x: (tip.x + size.width / 2) / OVERLAY_METERS_PER_PIXEL, y: (size.height / 2 - tip.y) / OVERLAY_METERS_PER_PIXEL };

    paintSpeechBubble(recorded.context, lines, 'yell', overlayTip);

    const points = recorded.fills[0]!.points;
    const at = points.findIndex((point) => Math.abs(point.x - overlayTip.x) < 1e-9 && Math.abs(point.y - overlayTip.y) < 1e-9);
    expect(at).toBeGreaterThan(0);
    for (const point of [points[at - 1]!, points[at + 1]!]) expect(point.x).toBeCloseTo(frame.width - 6 - 2.4);
  });

  it('draws no tail toward a tip inside the body', () => {
    const recorded = recordingContext();

    paintSpeechBubble(recorded.context, ['Hallo'], 'say', { x: 20, y: 10 });

    expect(recorded.fills[0]!.points).not.toContainEqual({ x: 20, y: 10 });
  });

  /** Marks stacked on a letter reach far past its line, and would otherwise be drawn over the world. */
  it('clips its text to the balloon, and lets the clip go after', () => {
    const recorded = recordingContext();

    paintSpeechBubble(recorded.context, ['Hallo'], 'say', { x: 70, y: 60 });

    expect(recorded.clips.map((clip) => clip.path)).toEqual([recorded.fills[0]]);
    expect(recorded.events).toEqual(['fill', 'save', 'clip', 'text', 'restore']);
  });

  const placedBubble = (x: number, opacity = 1): PlacedBubble => ({
    center: { x, y: 0.5 },
    size: { width: 1, height: 0.4 },
    tail: { x, y: -0.6 },
    lines: ['Hallo'],
    kind: 'say',
    opacity,
    mode: 'anchored',
  });

  /** So a tail may pass behind another bubble, but never through its text. */
  it('copies every bubble outside its frame before any inside it', () => {
    const layer = recordingContext();
    const scratch = recordingContext();

    paintBubbles(layer.context, scratch.context, { halfSize: { x: 3, y: 3 }, bubbles: [placedBubble(-1), placedBubble(1)] }, { width: 600, height: 600 });

    expect(layer.clips.map((clip) => clip.rule)).toEqual(['evenodd', 'evenodd', 'nonzero', 'nonzero']);
    expect(layer.copies).toHaveLength(4);
  });

  /** Painted straight onto the layer at its opacity, the outline and the text would each show what is painted under them through. */
  it('paints a faint bubble at full strength and lays the picture down at its opacity', () => {
    const layer = recordingContext();
    const scratch = recordingContext();

    paintBubbles(layer.context, scratch.context, { halfSize: { x: 3, y: 3 }, bubbles: [placedBubble(1, 0.3)] }, { width: 600, height: 600 });

    expect(scratch.fillAlphas).not.toHaveLength(0);
    expect(scratch.fillAlphas.every((alpha) => alpha === 1)).toBe(true);
    expect(layer.copies.map((copy) => copy.alpha)).toEqual([0.3, 0.3]);
  });

  describe('a bubble off the pixel grid, its tail reaching past the edge of a wide screen', () => {
    // 100 canvas pixels a meter. The frame runs from (2.003, 0.75) to (3.003, 0.25) on the screen,
    // and the tail's tip lies 1 cm inside the right edge, so the outline round it reaches past.
    const pixelSize = { width: 800, height: 600 };
    const bubble: PlacedBubble = { ...placedBubble(2.503), size: { width: 1, height: 0.5 }, tail: { x: 3.99, y: -0.6 } };
    const frame = [600, 225, 101, 50];
    const extent = [600, 225, 200, 142];

    function painted() {
      const layer = recordingContext();
      const scratch = recordingContext();
      paintBubbles(layer.context, scratch.context, { halfSize: { x: 4, y: 3 }, bubbles: [bubble] }, pixelSize);
      return { layer, scratch };
    }

    /** Whole pixels, so the two clips share no half-covered pixel along the frame. */
    it('clips to everything but its frame, then to its frame, each grown out to whole pixels', () => {
      const { layer } = painted();

      expect(layer.clips.map((clip) => [clip.rule, clip.path.rects])).toEqual([
        ['evenodd', [[0, 0, 800, 600], frame]],
        ['nonzero', [frame]],
      ]);
    });

    it('copies its frame and its tail from the scratch canvas, pixel for pixel, cut off at the screen', () => {
      const { layer, scratch } = painted();

      expect(layer.copies.map((copy) => copy.rects)).toEqual([
        [...extent, ...extent],
        [...extent, ...extent],
      ]);
      expect(layer.copies.every((copy) => copy.image === scratch.context.canvas)).toBe(true);
    });

    /** A clip left in force would cut every later bubble down to this one's frame. */
    it('clears the layer once, and sets and lets go of each clip round its copy', () => {
      const { layer } = painted();

      expect(layer.transforms).toEqual([[1, 0, 0, 1, 0, 0]]);
      expect(layer.clears).toEqual([[0, 0, 800, 600]]);
      expect(layer.events).toEqual(['transform', 'clear', 'save', 'clip', 'copy', 'restore', 'save', 'clip', 'copy', 'restore']);
    });

    /** What an earlier bubble or an earlier frame left there would be copied along. */
    it('clears what it is about to copy, in canvas pixels, before it paints', () => {
      const { scratch } = painted();

      expect(scratch.clears).toEqual([extent, extent]);
      expect(scratch.events.slice(0, 4)).toEqual(['transform', 'clear', 'transform', 'fill']);
      expect(scratch.transforms[0]).toEqual([1, 0, 0, 1, 0, 0]);
    });

    it('paints it with its frame at its place on the screen and its tail to the tip', () => {
      const { scratch } = painted();

      const scale = 100 * OVERLAY_METERS_PER_PIXEL;
      const [scaleX, skewY, skewX, scaleY, left, top] = scratch.transforms[1]!;
      expect([scaleX, skewY, skewX, scaleY]).toEqual([scale, 0, 0, scale]);
      expect(left).toBeCloseTo(600.3, 9);
      expect(top).toBeCloseTo(225, 9);
      const tip = { x: (3.99 - 2.003) / OVERLAY_METERS_PER_PIXEL, y: (0.75 + 0.6) / OVERLAY_METERS_PER_PIXEL };
      expect(scratch.fills[0]!.points.some((point) => Math.abs(point.x - tip.x) < 1e-9 && Math.abs(point.y - tip.y) < 1e-9)).toBe(true);
    });

    it('keeps the scratch canvas as large as the layer', () => {
      const { scratch } = painted();

      expect(scratch.context.canvas).toMatchObject(pixelSize);
    });
  });

  it('clears the layer and paints nothing with no scratch canvas to paint on', () => {
    const layer = recordingContext();

    paintBubbles(layer.context, null, { halfSize: { x: 3, y: 3 }, bubbles: [placedBubble(1)] }, { width: 600, height: 600 });

    expect(layer.events).toEqual(['transform', 'clear']);
  });
});

describe('per-entity resources are freed when they are swapped out', () => {
  /**
   * The entity arm of the self-heal pass. `refreshResolvedModels` reaches placeholders through
   * `resolveEntityModel`, which the post-prewarm placement test never exercises because it places no
   * entity — so a detach-without-dispose there leaks one placeholder `BoxGeometry` per entity, per
   * heal, out of reach of any later cleanup.
   */
  it('disposes the placeholder geometry when a model resolves after prewarm', async () => {
    let resolved = false;
    const scene = makeScene({
      ...stubModelAssets(),
      character: () => (resolved ? new THREE.Object3D() : undefined),
      prewarm: () => {
        resolved = true;
        return Promise.resolve();
      },
    });
    scene.placeEntity(player());

    const placeholders = boxes(scene);
    expect(placeholders).toHaveLength(1);
    const geometryDispose = vi.spyOn(placeholders[0]!.geometry, 'dispose');

    await scene.prewarm();

    expect(geometryDispose).toHaveBeenCalled();
  });
});

describe('the renderer', () => {
  it('tone-maps with the neutral curve at exposure 1, and shadows softly', () => {
    const renderer = { shadowMap: { enabled: false, type: THREE.BasicShadowMap }, toneMapping: THREE.NoToneMapping, toneMappingExposure: 2 };

    configureWorldRenderer(renderer as unknown as THREE.WebGLRenderer);

    expect(renderer).toEqual({ shadowMap: { enabled: true, type: THREE.PCFShadowMap }, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 });
  });
});

describe('the device pixel ratio', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A window moved from a 1x display to a 2x one and back, each move firing only the query for the ratio it left. */
  it('reports every change, asking again for the ratio it changed to', () => {
    const queries = new Map<string, EventTarget>();
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('matchMedia', (query: string) => {
      const list = new EventTarget();
      queries.set(query, list);
      return list;
    });
    const onChange = vi.fn();

    watchViewport(document.createElement('div'), onChange);
    vi.stubGlobal('devicePixelRatio', 2);
    queries.get('(resolution: 1dppx)')!.dispatchEvent(new Event('change'));
    vi.stubGlobal('devicePixelRatio', 1);
    queries.get('(resolution: 2dppx)')!.dispatchEvent(new Event('change'));

    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('stops watching the size and the ratio once its signal aborts', () => {
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {}
        disconnect = disconnect;
      },
    );
    /** A query that counts its `change` listeners still listening. */
    class CountingQuery extends EventTarget {
      listening = 0;
      override addEventListener(...args: Parameters<EventTarget['addEventListener']>): void {
        this.listening += 1;
        super.addEventListener(...args);
      }
      override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>): void {
        this.listening -= 1;
        super.removeEventListener(...args);
      }
    }
    const query = new CountingQuery();
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('matchMedia', () => query);
    const onChange = vi.fn();
    const lifetime = new AbortController();

    watchViewport(document.createElement('div'), onChange, lifetime.signal);
    lifetime.abort();

    expect([disconnect.mock.calls.length, query.listening]).toEqual([1, 0]);
    query.dispatchEvent(new Event('change'));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('watches nothing for a signal already aborted', () => {
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        disconnect(): void {}
      },
    );

    watchViewport(document.createElement('div'), vi.fn(), AbortSignal.abort());

    expect(observe).not.toHaveBeenCalled();
  });

  it("draws the world at the display's ratio, up to the cap", () => {
    let pixelRatio = 1;
    const renderer = { getPixelRatio: () => pixelRatio, setPixelRatio: (ratio: number) => (pixelRatio = ratio), setSize: () => {} };
    const drawnAt = (deviceRatio: number): number => {
      vi.stubGlobal('devicePixelRatio', deviceRatio);
      sizeWorldRenderer(renderer, 400, 300);
      return pixelRatio;
    };

    expect([drawnAt(1), drawnAt(1.5), drawnAt(2), drawnAt(3)]).toEqual([1, 1.5, 2, 2]);
  });
});
