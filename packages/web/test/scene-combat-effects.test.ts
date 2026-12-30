import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ABILITIES,
  PATHS,
  FIRST_CAST,
  boltFlightSeconds,
  bundledSoundRegistry,
  effect,
  effectSeconds,
  hashString,
  headingFromVector,
  headingRadians,
  TELEGRAPHS,
  telegraphCovers,
} from '@somnio/core';
import type { CueId } from '@somnio/core';
import type { Heading, ModelRegistry, People, Point, Rect } from '@somnio/core';
import { RARITIES } from '@somnio/protocol';
import type { Condition, GroundMark, TelegraphMessage } from '@somnio/protocol';
import { t } from '@/i18n';
import { WorldScene } from '@/scene/worldScene';
import { KEEP_TO_FLOOR_GLSL } from '@/scene/floorBounds';
import { rasterizeGround } from '@/scene/groundField';
import type { GroundRasterizer } from '@/scene/groundRasterizer';
import {
  COMBAT_EFFECTS_NAME,
  CRUMBLE_SECONDS,
  CombatEffects,
  DREAM_COLOR,
  EFFECT_POOL_SIZES,
  GROUND_RING_LIFT,
  GROUND_RING_WIDTH,
  LUNGE_CONTACT_GRACE_SECONDS,
  LEVEL_UP,
  LUNGE_DEADLINE_SECONDS,
  LUNGE_MIN_LANDS_IN_SECONDS,
  LUNGE_SETTLE_SECONDS,
  LUNGE_VIEWER_DELAY_SECONDS,
  MAX_SHAKE_METERS,
  MOONLIGHT,
  STRIKE_AT,
  SUMMON_COLOR,
  TELEGRAPH_COLOR,
} from '@/scene/combatEffects';
import type { CombatEffectsHost, CombatSound, EffectBody } from '@/scene/combatEffects';
import { COMBAT_TEXT, COMBAT_TEXT_COLORS, COMBAT_TEXT_POOL_SIZE, CombatTextMesh } from '@/scene/combatText';
import { PLAYER_ZOOM } from '@/scene/cameraRig';
import type { Sighting } from '@/audio/flightVoices';
import { GameSounds } from '@/audio/gameSounds';
import type { SoundRequest, VoiceHandle } from '@/audio/soundEngine';
import { ELITE_AURA_NAME } from '@/scene/eliteAuras';
import { ROPE_NAME } from '@/scene/ropes';
import { FlungMesh } from '@/scene/flungBlows';
import { BLOOM, BloomLook, DeadlyLook, NOON, NoonLook, WAIL, WailLook } from '@/scene/deadlyMoves';
import { Sea } from '@/scene/sea';
import { LOOT_BEAM_NAME, LOOT_LABEL_NAME, LOOT_LABEL_ORDER, LOOT_MARKERS_NAME } from '@/scene/lootMarkers';
import { ORTHO_RIG, offsetDirection } from '@/scene/cameraRig';
import { CHALLENGE_MARK, OVERLAY_METERS_PER_PIXEL, renderOutlinedText } from '@/scene/overlayArt';
import { CHARACTER_SCALE } from '@/scene/placement';
import { DANCE_PHRASES, HIDE_SECONDS, POSE_CLIPS } from '@/scene/animation';
import { phraseBag } from '@/scene/dancePhrases';
import { PORTRAIT_LAYERS } from '@/scene/portraits';
import { ClientWorld } from '@/client';
import type { ClientEntity } from '@/client';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { entityStateOf } from './helpers/entityState';
import { patchedShader } from './helpers/patchedShader';
import { programVariants, recordingCompiler, sceneLightCount } from './helpers/programVariants';
import { clientEntity, outfit } from './helpers/worldFixture';
import { stubModelAssets } from './helpers/modelAssets';
import { silentSink } from './helpers/silentSink';

const CLIP_SECONDS = 1;
const SLICE = 'Melee_1H_Attack_Slice_Horizontal';
/** Deep Mend's long cast, as long as the pack's, so its push comes later than the channel is long. */
const LONG_CAST = new THREE.AnimationClip('Ranged_Magic_Spellcasting_Long', 2.5, []);
/** Lunge's jump chop, as long as the pack's, 32 frames at 24 fps, so its strike falls just after a full leap's arrival. */
const CHOP = new THREE.AnimationClip('Melee_1H_Attack_Jump_Chop', 32 / 24, []);
/** The two halves of a Twinblade's chop, each as long as the pack's at 24 fps: the main hand's 14 frames and the off hand's 16. */
const MAIN_HAND_CHOP = new THREE.AnimationClip('Dualwield_Chop_Main', 14 / 24, []);
const OFF_HAND_CHOP = new THREE.AnimationClip('Dualwield_Chop_Off', 16 / 24, []);
/** Shared Light's cast, as long as the pack's, 27 frames at 24 fps. */
const SHARED_LIGHT_CAST = new THREE.AnimationClip('Shared_Light', 27 / 24, []);
const CLIPS = [
  ...[
    'Idle',
    'Flying_Idle',
    SLICE,
    'Punch',
    'Hit_A',
    'Death_A',
    'Melee_Block',
    'Ranged_Magic_Raise',
    'Cheering',
    'Ranged_Magic_Shoot',
    'Ranged_Magic_Spellcasting',
    'Throw',
    'Ranged_Magic_Summon',
  ].map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, [])),
  LONG_CAST,
  CHOP,
  MAIN_HAND_CHOP,
  OFF_HAND_CHOP,
  SHARED_LIGHT_CAST,
];
/** When a slot-1 swing lands, from the blow. */
const BLADE_LANDS = CLIP_SECONDS * STRIKE_AT[SLICE]!;
/** How far into the jump chop its blade strikes. */
const CHOP_STRIKES = CHOP.duration * STRIKE_AT[CHOP.name]!;

afterEach(() => {
  vi.restoreAllMocks();
});

/** A skinned body one unit tall, bound to one bone, `carriedBy`, as the pack's models are skinned. */
function skinnedBody(carriedBy = ''): THREE.Object3D {
  const bone = Object.assign(new THREE.Bone(), { name: carriedBy });
  const geometry = new THREE.BoxGeometry(0.2, 1, 0.2).translate(0, 0.5, 0);
  const vertices = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array<number>(vertices * 4).fill(0), 4));
  geometry.setAttribute(
    'skinWeight',
    new THREE.Float32BufferAttribute(
      Array.from({ length: vertices * 4 }, (_, index) => (index % 4 === 0 ? 1 : 0)),
      4,
    ),
  );
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  const root = new THREE.Object3D();
  root.add(mesh);
  return root;
}

/**
 * A scene whose bodies carry every combat clip, a second long, or the `clips` given, except the
 * `clipless`, which carry only their idle. `models` holds the model each entity was given, in the order placed. Its wall
 * clock runs on with each tick by the seconds asked, as a drawing tab's does, though the scene
 * clamps what reaches the effects to a tenth of a second. `hide` moves it on with no tick, as a
 * hidden tab's does.
 */
function combatScene(
  options: {
    reducedMotion?: boolean;
    clipless?: readonly number[];
    ground?: () => THREE.Object3D;
    trophy?: () => THREE.Object3D;
    hand?: (baseId: string) => THREE.Object3D;
    registry?: ModelRegistry;
    clips?: THREE.AnimationClip[];
    rasterizer?: GroundRasterizer;
    /** Bones named so a look anchored to them finds them, on every body. */
    bones?: readonly string[];
    /** The name of the one bone every body hangs on. */
    carriedBy?: string;
  } = {},
): {
  scene: WorldScene;
  models: THREE.Object3D[];
  hide: (ms: number) => void;
} {
  const models: THREE.Object3D[] = [];
  const assets = stubModelAssets({
    character: () => {
      const model = skinnedBody(options.carriedBy);
      // Bodies hold what a hand holds only where the scene is given hand models.
      if (options.hand !== undefined) model.add(handSlot('handslotr', -0.25), handSlot('handslotl', 0.25));
      for (const name of options.bones ?? []) model.add(Object.assign(new THREE.Bone(), { name }));
      models.push(model);
      return model;
    },
    hand: (baseId) => options.hand?.(baseId),
    ground: () => options.ground?.(),
    trophy: () => options.trophy?.(),
    clipsFor: (root) => {
      const clips = options.clips ?? CLIPS;
      return options.clipless?.includes(models.indexOf(root)) === true ? clips.slice(0, 1) : clips;
    },
  });
  let wallMs = 0;
  const scene = new WorldScene(assets, options.registry ?? TEST_REGISTRY, 1, options.reducedMotion ?? false, () => wallMs, options.rasterizer);
  const tick = scene.tick.bind(scene);
  vi.spyOn(scene, 'tick').mockImplementation((seconds) => {
    wallMs += seconds * 1000;
    tick(seconds);
  });
  return { scene, models, hide: (ms) => (wallMs += ms) };
}

/** A hand's bone, at about the height a hand hangs, turned off the body's axes so a held model's pose is not the body's. */
function handSlot(name: string, x: number): THREE.Bone {
  const bone = Object.assign(new THREE.Bone(), { name });
  bone.position.set(x, 0.6, 0.1);
  bone.quaternion.setFromEuler(new THREE.Euler(0.4, -0.7, 0.2));
  return bone;
}

function place(scene: WorldScene, id: string, position: Point, overrides: Partial<ClientEntity> = {}): void {
  const kind = id === 'self' ? 'player' : id.startsWith('monster:') ? 'monster' : 'peer';
  scene.placeEntity(clientEntity({ id, kind, name: id, position, ...overrides }));
}

/** Runs the scene for `seconds` in steps of `step`. */
function run(scene: WorldScene, seconds: number, step = 0.01): void {
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += step) scene.tick(step);
}

function effects(scene: WorldScene): THREE.Object3D {
  return scene.scene.getObjectByName(COMBAT_EFFECTS_NAME)!;
}

function arcs(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.getAttribute('aShare') !== undefined);
}

function sparks(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.getAttribute('aDirection') !== undefined);
}

function marks(scene: WorldScene): THREE.Sprite[] {
  return effects(scene).children.filter((child): child is THREE.Sprite => (child as THREE.Sprite).isSprite === true);
}

/** How wide a Challenge mark is drawn once whole, done popping: its art's width in meters. */
const WHOLE_MARK_WIDTH = renderOutlinedText('!', CHALLENGE_MARK).widthPixels * OVERLAY_METERS_PER_PIXEL;

/** The meshes drawn over bodies: the flash on their front faces, the outline on their back faces. */
function hulls(scene: WorldScene, side: THREE.Side): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => {
    const material = (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    return material?.isMeshBasicMaterial === true && material.side === side;
  });
}

function visible<T extends THREE.Object3D>(objects: readonly T[]): T[] {
  return objects.filter((object) => object.visible);
}

/** The model of each entity whose clips moved on during the next tick of `seconds`. */
function advanced(scene: WorldScene, models: readonly THREE.Object3D[], seconds: number): number[] {
  const update = vi.spyOn(THREE.AnimationMixer.prototype, 'update');
  scene.tick(seconds);
  const roots = (update.mock.contexts as THREE.AnimationMixer[]).map((mixer) => mixer.getRoot());
  update.mockRestore();
  return models.flatMap((model, index) => (roots.includes(model) ? [index] : []));
}

/** What the stagger moves: the node between the entity's node and the holder of its model. */
function jolt(model: THREE.Object3D): THREE.Object3D {
  return model.parent!.parent!;
}

/** The rings drawn on the ground, waves and pulses alike, and the color each is drawn in. */
function rings(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => ringUniforms(child as THREE.Mesh)?.['uMax'] !== undefined);
}

function ringUniforms(mesh: THREE.Mesh): Record<string, THREE.IUniform> | undefined {
  return (mesh.material as THREE.ShaderMaterial | undefined)?.uniforms;
}

/** The rings and the motes of the Moonstone's light that show, by their color. */
function moonlit(scene: WorldScene): THREE.Mesh[] {
  return visible([...rings(scene), ...motes(scene)]).filter((mesh) => (ringUniforms(mesh)!['uColor']!.value as THREE.Color).getHex() === 0xd8e6ff);
}

/** How many of the Moonstone's lights show at the point: a mend's light rises in one burst of motes from the feet. */
function lightsAt(scene: WorldScene, x: number, z: number): number {
  return moonlit(scene).filter((mesh) => motes(scene).includes(mesh) && mesh.position.x === x && mesh.position.z === z).length;
}

/** Whom the mends heard sounded at, in order. */
function mendsHeard(ear: Ear): string[] {
  return heardOf(ear, 'mend').map(({ event }) => event.entityId);
}

function motes(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.getAttribute('aSeed') !== undefined);
}

function beams(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => {
    const geometry = (child as THREE.Mesh).geometry;
    return geometry?.getAttribute('aAlong') !== undefined && geometry.getAttribute('aHead') === undefined;
  });
}

/** Shared Light's orbs: a trail along its flight with a glow at its head. */
function orbs(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => {
    const geometry = (child as THREE.Mesh).geometry;
    return geometry?.getAttribute('aAlong') !== undefined && geometry.getAttribute('aHead') !== undefined;
  });
}

/** The lines of the floating combat text, shown or not. */
function combatTexts(scene: WorldScene): CombatTextMesh[] {
  return effects(scene).children.filter((child): child is CombatTextMesh => child instanceof CombatTextMesh);
}

function saying(lines: CombatTextMesh[], text: string): CombatTextMesh[] {
  return lines.filter((line) => line.text === text);
}

/** Where a line stands on the screen, in overlay pixels from the screen's middle, `y` up. */
function onScreen(scene: WorldScene, at: THREE.Object3D | THREE.Vector3): { x: number; y: number } {
  scene.camera.updateMatrixWorld();
  const point = (at instanceof THREE.Vector3 ? at : at.position).clone().project(scene.camera);
  return { x: (point.x * scene.camera.right) / OVERLAY_METERS_PER_PIXEL, y: (point.y * scene.camera.top) / OVERLAY_METERS_PER_PIXEL };
}

/** The Challenge pulses showing at the nightmares' feet, by their color. */
function pulses(scene: WorldScene): THREE.Mesh[] {
  return visible(rings(scene)).filter((ring) => (ringUniforms(ring)!['uColor']!.value as THREE.Color).getHex() === 0xff7a5a);
}

/**
 * The effect meshes whose geometry carries `attribute`, which tells the Mystic's kinds apart: a
 * ward's shells, the bolts and the cracks they leave, a binding's tethers, and Veil's domes.
 */
function ofKind(scene: WorldScene, attribute: string): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.getAttribute(attribute) !== undefined);
}

const shells = (scene: WorldScene) => ofKind(scene, 'aFacet');
const bolts = (scene: WorldScene) => ofKind(scene, 'aHead');
const cracks = (scene: WorldScene) => ofKind(scene, 'aReach');
const tethers = (scene: WorldScene) => ofKind(scene, 'aTether');

/** What bosses fling, shown or not. */
function flungBlows(scene: WorldScene): FlungMesh[] {
  return effects(scene).children.filter((child): child is FlungMesh => child instanceof FlungMesh);
}

function domes(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.type === 'SphereGeometry');
}

/** A binding's runes: the rings broken into strokes. */
function runes(scene: WorldScene): THREE.Mesh[] {
  return rings(scene).filter((ring) => (ringUniforms(ring)!['uDash']!.value as number) > 0);
}

const uniformOf = (mesh: THREE.Mesh, name: string): number => ringUniforms(mesh)![name]!.value as number;

/** The circles telegraphed on the ground. */
function circles(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => ringUniforms(child as THREE.Mesh)?.['uFill'] !== undefined);
}

/** The areas still filling, their strike's flash not begun. */
function filling(scene: WorldScene): THREE.Mesh[] {
  return visible(circles(scene)).filter((circle) => uniformOf(circle, 'uFlash') === 0);
}

/** The areas flashing as they strike. */
function flashing(scene: WorldScene): THREE.Mesh[] {
  return visible(circles(scene)).filter((circle) => uniformOf(circle, 'uFlash') > 0);
}

/** The rings that show in `color`. */
function ringsIn(scene: WorldScene, color: number): THREE.Mesh[] {
  return visible(rings(scene)).filter((ring) => (ringUniforms(ring)!['uColor']!.value as THREE.Color).getHex() === color);
}

function trails(scene: WorldScene): THREE.Mesh[] {
  return effects(scene).children.filter((child): child is THREE.Mesh => (child as THREE.Mesh).geometry?.getAttribute('aAge') !== undefined);
}

/** Shield Wall's panes. */
const wallPanes = (scene: WorldScene) => ofKind(scene, 'aPane');

/** The colors of the outlines that show. */
function outlineColors(scene: WorldScene): number[] {
  return visible(hulls(scene, THREE.BackSide)).map((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex());
}

/** Creeping Dark's ink over the bodies under it, which shows in its own front-face hull. */
function inked(scene: WorldScene): THREE.Mesh[] {
  return visible(hulls(scene, THREE.FrontSide)).filter((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex() === 0x14081f);
}

/** Reads what Creeping Dark's ink program is given, as three would hand it over on compiling. */
function inkUniforms(mesh: THREE.Mesh): Record<string, { value: number }> {
  return patchedShader(mesh.material as THREE.Material).uniforms as Record<string, { value: number }>;
}

/** Reads the thickness the outline's program is given, as three would hand it over on compiling. */
function outlineThickness(material: THREE.Material): () => number {
  const { uniforms } = patchedShader(material);
  return () => uniforms['uThickness']!.value as number;
}

type PlaySpy = { mock: { contexts: unknown[] } };

/** Whether the model has flinched, by the actions `play` started. */
function flinched(play: PlaySpy, model: THREE.Object3D): boolean {
  return (play.mock.contexts as THREE.AnimationAction[]).some((action) => action.getRoot() === model && action.getClip().name === 'Hit_A');
}

/** How many times the model started its swing. */
function swings(play: PlaySpy, model: THREE.Object3D): number {
  return (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === model && action.getClip().name === SLICE).length;
}

/** Ticks until the model flinches, and no further. */
function untilFlinched(scene: WorldScene, play: PlaySpy, model: THREE.Object3D): void {
  for (let elapsed = 0; !flinched(play, model); elapsed += 0.01) {
    expect(elapsed).toBeLessThan(2);
    scene.tick(0.01);
  }
}

describe('a blow', () => {
  it("draws the swing's arc round the target as the blade comes round, hit or miss, and none for a nightmare's strike", () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10.5, z: 10.6 });
    scene.tick(0.01);

    scene.showBlow('self', 'monster:1', false);
    expect(visible(arcs(scene))).toEqual([]);
    run(scene, BLADE_LANDS);
    const [arc] = visible(arcs(scene));
    expect(arc).toBeDefined();
    expect(arc!.rotation.y).toBeCloseTo(headingRadians(headingFromVector(0.5, 0.6)), 6);
    expect(arc!.position.x).toBe(10);
    expect(arc!.position.z).toBe(10);
    // Drawn over the bodies, as a slash is.
    expect((arc!.material as THREE.Material).depthTest).toBe(false);

    run(scene, 1);
    expect(visible(arcs(scene))).toEqual([]);
    scene.showBlow('monster:1', 'self', true);
    run(scene, 0.5);
    expect(visible(arcs(scene))).toEqual([]);
  });

  it('flashes, staggers, and sparks the target it lands on, and holds only the two bodies it names for the hit-pause', () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    place(scene, 'monster:2', { x: 13, z: 10 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('self', 'monster:1', true);
    untilFlinched(scene, play, models[1]!);

    expect(visible(hulls(scene, THREE.FrontSide))).not.toEqual([]);
    expect(visible(sparks(scene))).toHaveLength(1);
    expect(advanced(scene, models, 0.02)).toEqual([2]);
    expect(advanced(scene, models, 0.02)).toEqual([2]);
    expect(advanced(scene, models, 0.03)).toEqual([2]);
    expect(advanced(scene, models, 0.02)).toEqual([0, 1, 2]);
    // Knocked the way the blow travels, south.
    expect(jolt(models[1]!).position.z).toBeGreaterThan(0);

    run(scene, 0.5);
    expect(visible(hulls(scene, THREE.FrontSide))).toEqual([]);
    expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
  });

  it("plays a Twinblade's off-hand chop on the attacker and lands it when its blade does", () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('self', 'monster:1', true, false, 'offHand');
    let landsIn = 0;
    for (; !flinched(play, models[1]!); landsIn += 0.01) {
      expect(landsIn).toBeLessThan(2);
      scene.tick(0.01);
    }
    const chopped = (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[0] && action.getClip() === OFF_HAND_CHOP);
    expect(chopped).toHaveLength(1);
    expect(landsIn).toBeGreaterThanOrEqual(OFF_HAND_CHOP.duration * STRIKE_AT[OFF_HAND_CHOP.name]! - 0.01);
    expect(landsIn).toBeLessThan(OFF_HAND_CHOP.duration * STRIKE_AT[OFF_HAND_CHOP.name]! + 0.03);
  });

  it("plays the main hand's half of the chop for a dreamer holding a weapon in each hand, started part-way so it lands 7 frames after its blow as the off hand's does, and the slice for one holding a shield", () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 }, { outfit: outfit({ mainHand: 'mace', offHand: 'dagger' }) });
    place(scene, 'peer', { x: 12, z: 10 }, { outfit: outfit({ mainHand: 'sword', offHand: 'buckler' }) });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('self', 'monster:1', true);
    scene.showBlow('peer', 'monster:1', false);
    let landsIn = 0;
    for (; !flinched(play, models[2]!); landsIn += 0.01) {
      expect(landsIn).toBeLessThan(2);
      scene.tick(0.01);
    }
    const swung = (model: THREE.Object3D): string[] =>
      (play.mock.contexts as THREE.AnimationAction[])
        .filter((action) => action.getRoot() === model && [SLICE, MAIN_HAND_CHOP.name, OFF_HAND_CHOP.name].includes(action.getClip().name))
        .map((action) => action.getClip().name);
    expect(swung(models[0]!)).toEqual([MAIN_HAND_CHOP.name]);
    expect(swung(models[1]!)).toEqual([SLICE]);
    expect(landsIn).toBeGreaterThanOrEqual(7 / 24 - 0.01);
    expect(landsIn).toBeLessThan(7 / 24 + 0.03);
  });

  /** Where a trail's band runs about the feet: the tip's path, its even vertices, and the reach toward the grip, from each to the odd one beside it. */
  function trailBand(trail: THREE.Mesh): { tips: THREE.Vector3[]; across: THREE.Vector3[] } {
    const positions = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
    const at = (index: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(positions, index);
    const tips = Array.from({ length: positions.count / 2 }, (_, sample) => at(sample * 2));
    return { tips, across: tips.map((tip, sample) => at(sample * 2 + 1).sub(tip)) };
  }

  it.each([0, 90, 180, 270])(
    "draws a Twinblade's trails along each blade's tip, the main hand's level across the front and the off hand's upright on the left, facing the camera, for a body facing %i°",
    (facing) => {
      const { scene } = combatScene();
      const yaw = headingRadians(facing);
      const left = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      place(scene, 'self', { x: 10, z: 10 }, { facing, outfit: outfit({ mainHand: 'mace', offHand: 'dagger' }) });
      place(scene, 'monster:1', { x: 10 + Math.sin(yaw) * 0.8, z: 10 + Math.cos(yaw) * 0.8 });
      scene.tick(0.01);
      const toCamera = new THREE.Vector3(offsetDirection().x, offsetDirection().y, offsetDirection().z).normalize();
      const lateral = (points: readonly THREE.Vector3[]): number[] => points.map((point) => point.dot(left));
      const span = (values: readonly number[]): number => Math.max(...values) - Math.min(...values);
      const facesCamera = (band: { across: THREE.Vector3[] }): void => {
        for (const across of band.across) {
          expect(Math.abs(across.dot(toCamera))).toBeLessThan(1e-6);
          // Half the blade from the tip, scaled as the body is.
          expect(across.length()).toBeGreaterThan(0.1 * CHARACTER_SCALE);
        }
      };

      // The main hand's chop starts at frame 5, so its blade strikes through frames 10 to 14 from 5 frames after the blow.
      scene.showBlow('self', 'monster:1', false);
      run(scene, 5 / 24 - 0.02);
      expect(visible(arcs(scene))).toEqual([]);
      run(scene, 0.03);
      expect(visible(arcs(scene))).toHaveLength(1);
      const [main] = visible(arcs(scene));
      expect(main!.position.x).toBe(10);
      expect(main!.position.z).toBe(10);
      expect((main!.material as THREE.Material).depthTest).toBe(false);
      const slice = trailBand(main!);
      const across = lateral(slice.tips);
      expect(Math.min(...across)).toBeLessThan(0);
      expect(Math.max(...across)).toBeGreaterThan(0);
      expect(span(across)).toBeGreaterThan(3 * span(slice.tips.map((tip) => tip.y)));
      facesCamera(slice);
      run(scene, 1);
      expect(visible(arcs(scene))).toEqual([]);

      // The off hand's strikes through frames 5 to 9 of its 16.
      scene.showBlow('self', 'monster:1', false, false, 'offHand');
      run(scene, 5 / 24 + 0.01);
      expect(visible(arcs(scene))).toHaveLength(1);
      const chop = trailBand(visible(arcs(scene))[0]!);
      expect(Math.min(...lateral(chop.tips))).toBeGreaterThan(0);
      expect(span(chop.tips.map((tip) => tip.y))).toBeGreaterThan(3 * span(lateral(chop.tips)));
      facesCamera(chop);
    },
  );

  /** three sorts each mesh it draws by its bounding sphere, and measures a skinned mesh's missing one by skinning every vertex on its first render. */
  it('sorts a body’s skinned flash and outline by a point at its feet, following the body', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const sortPoints = (): THREE.Sphere[] =>
      [...hulls(scene, THREE.FrontSide), ...hulls(scene, THREE.BackSide)]
        .filter((mesh): mesh is THREE.SkinnedMesh => mesh instanceof THREE.SkinnedMesh)
        .map((mesh) => mesh.boundingSphere);

    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.5);
    expect(sortPoints()).not.toEqual([]);
    for (const point of sortPoints()) expect(point.center.toArray()).toEqual([10, 0, 10.8]);

    place(scene, 'monster:1', { x: 12, z: 11 });
    run(scene, 1);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.5);
    for (const point of sortPoints()) expect([point.center.x, point.center.z]).toEqual([12, 11]);
  });

  it('shakes the camera only for a blow that names the player, and lets it settle back where the rig put it', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 12, z: 10 });
    place(scene, 'monster:1', { x: 12, z: 10.8 });
    scene.tick(0.01);
    const rig = scene.camera.position.clone();

    scene.showBlow('monster:1', 'peer', true);
    for (let tick = 0; tick < 60; tick += 1) {
      scene.tick(0.01);
      expect(scene.camera.position.toArray()).toEqual(rig.toArray());
    }

    scene.showBlow('monster:1', 'self', true);
    let shaken = false;
    for (let tick = 0; tick < 60; tick += 1) {
      scene.tick(0.01);
      shaken ||= scene.camera.position.distanceTo(rig) > 1e-4;
    }
    expect(shaken).toBe(true);
    run(scene, 1);
    expect(scene.camera.position.distanceTo(rig)).toBeLessThan(1e-9);
  });

  it('under reduced motion neither shakes the camera nor holds a clip, and leaves the body where it stands', () => {
    const { scene, models } = combatScene({ reducedMotion: true });
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const rig = scene.camera.position.clone();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('self', 'monster:1', true);
    untilFlinched(scene, play, models[1]!);

    expect(advanced(scene, models, 0.02)).toEqual([0, 1]);
    expect(scene.camera.position.toArray()).toEqual(rig.toArray());
    expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
    // The flash and the sparks still show.
    expect(visible(hulls(scene, THREE.FrontSide))).not.toEqual([]);
    expect(visible(sparks(scene))).toHaveLength(1);
  });

  it('drops the landings a hidden tab queued without frames, rather than playing them all at once on its return', () => {
    const { scene, models, hide } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const flinches = (): number =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[1] && action.getClip().name === 'Hit_A').length;

    // Ten seconds of blows with no frame drawn, then the tab comes back: none of them land.
    for (let blow = 0; blow < 100; blow += 1) {
      hide(100);
      scene.showBlow('self', 'monster:1', true);
    }
    run(scene, 1);
    expect(flinches()).toBe(0);

    // Nor do blows queued just after the last frame, once no frame has been drawn for long enough.
    run(scene, 1);
    const before = flinches();
    for (let blow = 0; blow < 10; blow += 1) {
      hide(100);
      scene.showBlow('self', 'monster:1', true);
    }
    hide(2000);
    scene.tick(0.01);
    expect(advanced(scene, models, 0.02)).toEqual([0, 1]);
    run(scene, 1);
    expect(flinches()).toBe(before);
    expect(visible(sparks(scene))).toEqual([]);
    expect(visible(hulls(scene, THREE.FrontSide))).toEqual([]);

    // Once frames are drawn again, a blow lands as ever.
    scene.showBlow('self', 'monster:1', true);
    run(scene, 1);
    expect(flinches()).toBe(before + 1);
  });
});

describe('a blow on a body that takes a pose before it lands', () => {
  const POSED = [
    ...['Sit_Floor_Down', 'Sit_Floor_Idle', 'Sit_Floor_StandUp'].map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, [])),
    ...DANCE_PHRASES.map((name) => new THREE.AnimationClip(name, 4, [])),
  ];

  it.each([
    { label: 'sits down', posture: { pose: 'sitting', facing: 0 }, clip: 'Sit_Floor_Down' },
    { label: 'starts dancing', posture: { pose: 'dancing' }, clip: phraseBag(hashString('peer'))() },
  ] as const)('plays no flinch on a body standing as the blow came that $label before it lands, so its pose holds', ({ posture, clip }) => {
    const { scene, models } = combatScene({ clips: [...CLIPS, ...POSED] });
    place(scene, 'monster:1', { x: 10, z: 10 });
    place(scene, 'peer', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('monster:1', 'peer', true);
    run(scene, BLADE_LANDS / 2);
    scene.updatePosture('peer', posture);
    run(scene, BLADE_LANDS / 2 + 0.1);

    expect(visible(sparks(scene))).toHaveLength(1);
    expect(flinched(play, models[1]!)).toBe(false);
    const started = (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[1]).map((action) => action.getClip().name);
    expect(started).toEqual([clip]);
    expect(scene.drawnPosed('peer')).toBe(true);
  });
});

describe('a tab that drew no frame for a while', () => {
  /** Where a Lunge of the player's at `monster:1` lands, in touch with it. */
  const LUNGE_IN_TOUCH = { x: 10, z: 10.2 };

  /** A scene on a wall clock the test moves; `stall` moves it past the stale time with no frame drawn. */
  function stalling(options: { clipless?: readonly number[] } = {}): { scene: WorldScene; models: THREE.Object3D[]; stall: () => void } {
    const { scene, models, hide } = combatScene(options);
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    return { scene, models, stall: () => hide(2000) };
  }

  it('lands blows again once a frame is drawn, even when the first frame comes late', () => {
    const { scene, models, stall } = stalling();
    stall();
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('self', 'monster:1', true);
    untilFlinched(scene, play, models[1]!);
  });

  it("starts no swing for a blow arriving while it is stalled, and plays the attacker's clip again once it draws", () => {
    const { scene, models, stall } = stalling();
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    stall();
    scene.showBlow('self', 'monster:1', true);
    expect(swings(play, models[0]!)).toBe(0);
    run(scene, 1);
    expect(swings(play, models[0]!)).toBe(0);
    expect(flinched(play, models[1]!)).toBe(false);

    scene.showBlow('self', 'monster:1', true);
    expect(swings(play, models[0]!)).toBe(1);
  });

  it('lands no blow with no clip to time it by while it is stalled: no flinch, flash, or shake on its return', () => {
    const { scene, models, stall } = stalling({ clipless: [0] });
    scene.tick(0.01);
    const rig = scene.camera.position.clone();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const shaken = (): boolean => {
      let moved = false;
      for (let tick = 0; tick < 10; tick += 1) {
        scene.tick(0.01);
        moved ||= scene.camera.position.distanceTo(rig) > 1e-4;
      }
      return moved;
    };

    stall();
    scene.showBlow('self', 'monster:1', true);
    scene.tick(0.01);
    expect(visible(hulls(scene, THREE.FrontSide))).toEqual([]);
    expect(shaken()).toBe(false);
    expect(flinched(play, models[1]!)).toBe(false);
    run(scene, 1);

    // The same blow lands at once while it draws.
    scene.showBlow('self', 'monster:1', true);
    expect(flinched(play, models[1]!)).toBe(true);
    scene.tick(0.01);
    expect(visible(hulls(scene, THREE.FrontSide))).not.toEqual([]);
    expect(shaken()).toBe(true);
  });

  it('marks no nightmare for a Challenge arriving while it is stalled', () => {
    const { scene, stall } = stalling();
    scene.tick(0.01);

    stall();
    scene.showAbility('self', 'challenge', undefined);
    for (let tick = 0; tick < 150; tick += 1) {
      scene.tick(0.01);
      expect(visible(marks(scene))).toEqual([]);
    }

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    expect(visible(marks(scene))).toHaveLength(1);
  });

  it('outlines no dreamer for a Brace arriving while it is stalled', () => {
    const { scene, stall } = stalling();
    scene.tick(0.01);
    const outlines = (): number => visible(hulls(scene, THREE.BackSide)).length;

    stall();
    scene.showAbility('self', 'brace', undefined);
    for (let tick = 0; tick < 100; tick += 1) {
      scene.tick(0.01);
      expect(outlines()).toBe(0);
    }

    scene.showAbility('self', 'brace', undefined);
    run(scene, 0.5);
    expect(outlines()).toBe(1);
  });

  it('bursts no Lunge arriving while it is stalled', () => {
    const { scene, models, stall } = stalling();
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    stall();
    scene.showAbility('self', 'lunge', 'monster:1');
    for (let tick = 0; tick < 150; tick += 1) {
      scene.tick(0.01);
      expect(visible(sparks(scene))).toEqual([]);
    }
    expect(flinched(play, models[1]!)).toBe(false);

    scene.showAbility('self', 'lunge', 'monster:1');
    scene.updatePosition('self', LUNGE_IN_TOUCH, 0, 0);
    scene.showOwnLeap({ kind: 'ended', at: LUNGE_IN_TOUCH });
    untilFlinched(scene, play, models[1]!);
    expect(visible(sparks(scene))).not.toEqual([]);
  });

  it("drops a Challenge's marks whose time ran out while it was hidden, and keeps them while it draws", () => {
    for (const hidden of [false, true]) {
      const { scene, hide } = combatScene();
      place(scene, 'self', { x: 10, z: 10 });
      place(scene, 'monster:1', { x: 13, z: 10 });
      scene.tick(0.01);

      scene.showAbility('self', 'challenge', undefined);
      run(scene, 1.5);
      expect(visible(marks(scene))).toHaveLength(1);
      if (hidden) {
        // The effect's six seconds end with no frame drawn.
        hide(7600);
        scene.tick(0.01);
        expect(visible(marks(scene))).toEqual([]);
      } else {
        run(scene, 3);
        expect(visible(marks(scene))).toHaveLength(1);
      }
    }
  });

  it("drops another dreamer's Brace outline whose time ran out while it was hidden, and keeps it while it draws", () => {
    for (const hidden of [false, true]) {
      const { scene, hide } = combatScene();
      place(scene, 'self', { x: 10, z: 10 });
      place(scene, 'peer', { x: 13, z: 10 });
      scene.tick(0.01);
      const outlines = (): number => visible(hulls(scene, THREE.BackSide)).length;

      scene.showAbility('peer', 'brace', undefined);
      run(scene, 0.5);
      expect(outlines()).toBe(1);
      if (hidden) {
        hide(4500);
        scene.tick(0.01);
        expect(outlines()).toBe(0);
      } else {
        run(scene, 2);
        expect(outlines()).toBe(1);
      }
    }
  });

  it('keeps a mark and an outline the server told of while it was hidden for the seconds they have left on its return', () => {
    const { scene, hide } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlines = (): number => visible(hulls(scene, THREE.BackSide)).length;

    hide(9000);
    scene.showEffects('self', [{ effectId: 'braced', seconds: 4 }]);
    scene.showEffects('monster:1', [{ effectId: 'challenged', seconds: 4 }]);
    hide(1000);
    scene.tick(0.01);
    expect(visible(marks(scene))).toHaveLength(1);
    expect(outlines()).toBe(1);
    run(scene, 2.8);
    expect(visible(marks(scene))).toHaveLength(1);
    expect(outlines()).toBe(1);
    run(scene, 0.5);
    expect(visible(marks(scene))).toEqual([]);
    expect(outlines()).toBe(0);
  });

  it('bursts no Lunge used just before it was hidden on its return, and bursts one while it draws', () => {
    for (const hidden of [false, true]) {
      const { scene, models, stall } = stalling();
      scene.tick(0.01);
      const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

      scene.showAbility('self', 'lunge', 'monster:1');
      if (!hidden) {
        scene.updatePosition('self', LUNGE_IN_TOUCH, 0, 0);
        scene.showOwnLeap({ kind: 'ended', at: LUNGE_IN_TOUCH });
        untilFlinched(scene, play, models[1]!);
        expect(visible(sparks(scene))).not.toEqual([]);
        continue;
      }
      stall();
      for (let tick = 0; tick < 150; tick += 1) {
        scene.tick(0.01);
        expect(visible(sparks(scene))).toEqual([]);
        expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
      }
      expect(flinched(play, models[1]!)).toBe(false);
    }
  });

  it('ends the flash, stagger, sparks, and shake of a blow that landed just before it was hidden', () => {
    const { scene, models, stall } = stalling();
    scene.tick(0.01);
    const rig = scene.camera.position.clone();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('self', 'monster:1', true);
    untilFlinched(scene, play, models[1]!);
    expect(visible(hulls(scene, THREE.FrontSide))).not.toEqual([]);
    expect(visible(sparks(scene))).toHaveLength(1);

    stall();
    for (let tick = 0; tick < 30; tick += 1) {
      scene.tick(0.01);
      expect(visible(hulls(scene, THREE.FrontSide))).toEqual([]);
      expect(visible(sparks(scene))).toEqual([]);
      expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
      expect(scene.camera.position.distanceTo(rig)).toBeLessThan(1e-9);
    }
    expect(advanced(scene, models, 0.02)).toEqual([0, 1]);
  });

  it('ends a stagger under way when it was hidden, setting the body back where it stands', () => {
    const { scene, models, stall } = stalling();
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showBlow('self', 'monster:1', true);
    untilFlinched(scene, play, models[1]!);
    // Past the hit-pause, the knock is under way.
    run(scene, 0.09);
    expect(jolt(models[1]!).position.length()).toBeGreaterThan(0);

    stall();
    run(scene, 1);
    expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
    expect(jolt(models[1]!).rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
  });

  it("ends a Lunge's trail drawn mid-leap when it was hidden", () => {
    const { scene, stall } = stalling();
    scene.tick(0.01);

    scene.showAbility('self', 'lunge', 'monster:1');
    for (let step = 1; step <= 5; step += 1) {
      scene.updatePosition('self', { x: 10, z: 10 + 0.04 * step }, 0, 0);
      scene.tick(0.01);
    }
    expect(visible(trails(scene))).toHaveLength(1);

    stall();
    scene.tick(0.01);
    expect(visible(trails(scene))).toEqual([]);
  });

  it('keeps a mark whose effect still runs through being hidden, whole, without popping it again', () => {
    const { scene, stall } = stalling();
    scene.tick(0.01);

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    expect(visible(marks(scene))).toHaveLength(1);

    // Two seconds of the effect's six pass with no frame drawn.
    stall();
    for (let tick = 0; tick < 5; tick += 1) {
      scene.tick(0.01);
      const shown = visible(marks(scene));
      expect(shown).toHaveLength(1);
      expect(shown[0]!.scale.x).toBeCloseTo(WHOLE_MARK_WIDTH, 6);
    }
  });

  it('sends no Challenge pulse a stall skipped on its return, and pulses on the beat after it', () => {
    const { scene, hide } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);

    scene.showEffects('monster:1', [{ effectId: 'challenged', seconds: 30 }]);
    run(scene, 0.1);
    expect(pulses(scene)).toHaveLength(1);

    // Five seconds hidden span five beats, none of which goes out late.
    hide(5000);
    for (let tick = 0; tick < 5; tick += 1) {
      scene.tick(0.01);
      expect(pulses(scene)).toEqual([]);
    }
    let pulsed = false;
    for (let tick = 0; tick < 100; tick += 1) {
      scene.tick(0.01);
      expect(pulses(scene).length).toBeLessThanOrEqual(1);
      pulsed ||= pulses(scene).length === 1;
    }
    expect(pulsed).toBe(true);
  });

  it("ends a Brace's swell begun just before it was hidden, and swells it while it draws", () => {
    for (const hidden of [false, true]) {
      // Under reduced motion the outline holds still, so it is at rest exactly.
      const { scene, hide } = combatScene({ reducedMotion: true });
      place(scene, 'self', { x: 10, z: 10 });
      place(scene, 'monster:1', { x: 10, z: 10.8 });
      scene.tick(0.01);

      scene.showAbility('self', 'brace', undefined);
      run(scene, 0.7);
      const [outline] = visible(hulls(scene, THREE.BackSide));
      const material = outline!.material as THREE.MeshBasicMaterial;
      const thickness = outlineThickness(material);
      const rest = { thickness: thickness(), opacity: material.opacity };
      expect(rest.opacity).toBeCloseTo(0.85, 9);

      // A Ghost's strike lands on the brace, which swells.
      scene.showBlow('monster:1', 'self', true);
      for (let elapsed = 0; thickness() <= rest.thickness * 1.01; elapsed += 0.01) {
        expect(elapsed).toBeLessThan(1);
        scene.tick(0.01);
      }
      if (hidden) hide(2000);
      scene.tick(0.01);
      expect(visible(hulls(scene, THREE.BackSide))).toEqual([outline]);
      if (hidden) {
        expect(thickness()).toBeCloseTo(rest.thickness, 9);
        expect(material.opacity).toBeCloseTo(rest.opacity, 9);
      } else {
        expect(thickness()).toBeGreaterThan(rest.thickness * 1.5);
        expect(material.opacity).toBeGreaterThan(rest.opacity + 0.15);
      }
    }
  });
});

describe('a tab drawing slowly', () => {
  // About three frames a second: each is 300 ms of wall time, which the scene clamps to a tenth of a
  // second for the clips and the effects alike.
  const SLOW_FRAME = 0.3;

  it("outlines a Brace as its clip blocks, frame for frame with the clip's time", () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const outlined = (): boolean => visible(hulls(scene, THREE.BackSide)).length === 1;

    scene.showAbility('self', 'brace', undefined);
    const block = (play.mock.contexts as THREE.AnimationAction[]).find((action) => action.getRoot() === models[0] && action.getClip().name === 'Melee_Block')!;
    const cue = CLIP_SECONDS * STRIKE_AT['Melee_Block']!;
    const seen: boolean[] = [];
    for (let frame = 0; frame < 6; frame += 1) {
      scene.tick(SLOW_FRAME);
      expect(outlined()).toBe(block.time >= cue);
      seen.push(outlined());
    }
    expect(seen).toEqual([false, false, false, true, true, true]);
  });

  /** The seconds of effects from a Challenge until the nightmare 5 m off shows its mark, and how far the wave had gone by then. */
  function challengeMarked(frameSeconds: number): { seconds: number; wave: number } {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 15, z: 10 });
    scene.tick(0.01);

    scene.showAbility('self', 'challenge', undefined);
    let seconds = 0;
    while (visible(marks(scene)).length === 0) {
      expect(seconds).toBeLessThan(2);
      scene.tick(frameSeconds);
      seconds += Math.min(frameSeconds, 0.1);
    }
    const waves = visible(rings(scene)).map((ring) => ringUniforms(ring)!);
    const wave = Math.max(...waves.map((uniforms) => uniforms['uRadius']!.value as number));
    return { seconds, wave };
  }

  it('marks a nightmare as the wave reaches it, at any frame rate', () => {
    const drawing = challengeMarked(0.01);
    // As the wave, drawn a frame at a time, reaches the nightmare 5 m off.
    expect(drawing.wave).toBeGreaterThan(4.9);
    expect(drawing.wave).toBeLessThan(5.1);
    const slow = challengeMarked(SLOW_FRAME);
    expect(slow.seconds).toBeGreaterThanOrEqual(drawing.seconds - 1e-9);
    expect(slow.seconds).toBeLessThan(drawing.seconds + 0.1);
  });
});

describe('a mark and an outline', () => {
  it('show from an ability until just before its rank-1 seconds have passed since it arrived, and not after', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 10, z: 13 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlines = (): number => visible(hulls(scene, THREE.BackSide)).length;
    const braced = effectSeconds('braced', 1);
    const challenged = effectSeconds('challenged', 1);

    scene.showAbility('peer', 'brace', undefined);
    scene.showAbility('self', 'challenge', undefined);
    run(scene, braced - 0.03);
    expect(outlines()).toBe(1);
    run(scene, 0.06);
    expect(outlines()).toBe(0);
    run(scene, challenged - braced - 0.06);
    expect(visible(marks(scene))).toHaveLength(1);
    run(scene, 0.06);
    expect(visible(marks(scene))).toEqual([]);
  });

  it('fade out: a mark over its last 0.4 s, an outline over its last 0.3 s', () => {
    // Under reduced motion the outline holds still at 0.85.
    const { scene } = combatScene({ reducedMotion: true });
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    const opacities = (): { mark: number | undefined; outline: number | undefined } => ({
      mark: visible(marks(scene))[0]?.material.opacity,
      outline: (visible(hulls(scene, THREE.BackSide))[0]?.material as THREE.Material | undefined)?.opacity,
    });

    scene.showEffects('monster:1', [{ effectId: 'challenged', seconds: 2 }]);
    scene.showEffects('self', [{ effectId: 'braced', seconds: 2 }]);
    run(scene, 1);
    expect(opacities().mark).toBeCloseTo(1, 6);
    expect(opacities().outline).toBeCloseTo(0.85, 6);
    // 0.2 s left.
    run(scene, 0.8);
    expect(opacities().mark).toBeCloseTo(0.5, 2);
    expect(opacities().outline).toBeCloseTo((0.85 * 0.2) / 0.3, 2);
    // 0.05 s left.
    run(scene, 0.15);
    expect(opacities().mark).toBeCloseTo(0.125, 2);
    expect(opacities().outline).toBeCloseTo((0.85 * 0.05) / 0.3, 2);
    run(scene, 0.1);
    expect(opacities()).toEqual({ mark: undefined, outline: undefined });
  });
});

describe('Cleave', () => {
  /** The player facing south, a Ghost to their left (east of south) and one to their right. */
  function cleaving(): { scene: WorldScene; models: THREE.Object3D[]; play: PlaySpy; hide: (ms: number) => void } {
    const { scene, models, hide } = combatScene();
    place(scene, 'self', { x: 10, z: 10 }, { facing: 0 });
    place(scene, 'monster:left', { x: 10 + Math.sin(Math.PI / 4) * 0.8, z: 10 + Math.cos(Math.PI / 4) * 0.8 });
    place(scene, 'monster:right', { x: 10 - Math.sin(Math.PI / 4) * 0.8, z: 10 + Math.cos(Math.PI / 4) * 0.8 });
    scene.tick(0.01);
    return { scene, models, hide, play: vi.spyOn(THREE.AnimationAction.prototype, 'play') };
  }

  it('lands its blows as the sweep passes each body, from the left of the one who cleaves to their right, and swings only once', () => {
    const { scene, models, play } = cleaving();
    scene.showAbility('self', 'cleave', undefined);
    // The server sends the blows straight after the ability, the right-hand one first here.
    scene.showBlow('self', 'monster:right', true);
    scene.showBlow('self', 'monster:left', true);

    const struck: string[] = [];
    let elapsed = 0;
    const times: Record<string, number> = {};
    while (struck.length < 2 && elapsed < 1) {
      scene.tick(0.005);
      elapsed += 0.005;
      for (const [index, id] of [
        [1, 'left'],
        [2, 'right'],
      ] as const) {
        if (!struck.includes(id) && flinched(play, models[index]!)) {
          struck.push(id);
          times[id] = elapsed;
        }
      }
    }
    expect(struck).toEqual(['left', 'right']);
    // The sweep crosses 90° of its 120° between them, in that share of its 0.17 s.
    expect(times['right']! - times['left']!).toBeCloseTo(0.17 * 0.75, 1);
    expect(swings(play, models[0]!)).toBe(1);
  });

  it("takes a second blow at a body it already struck for slot 1's, which swings again", () => {
    const { scene, models, play } = cleaving();
    scene.showAbility('self', 'cleave', undefined);
    scene.showBlow('self', 'monster:left', true);
    scene.showBlow('self', 'monster:left', true);

    expect(swings(play, models[0]!)).toBe(2);
  });

  it("takes a blow arriving after the Cleave's batch for slot 1's, which swings again", () => {
    const { scene, models, play, hide } = cleaving();
    scene.showAbility('self', 'cleave', undefined);
    scene.showBlow('self', 'monster:left', true);
    expect(swings(play, models[0]!)).toBe(1);
    // A fifth of a second later on the wall clock, with no frame drawn between.
    hide(200);
    scene.showBlow('self', 'monster:right', true);
    expect(swings(play, models[0]!)).toBe(2);
  });
});

describe('Challenge', () => {
  it('marks each nightmare within its range where it is drawn, over its head, for the effect, and the target as long as the server says', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:near', { x: 13, z: 10 });
    place(scene, 'monster:far', { x: 17, z: 10 });
    place(scene, 'peer', { x: 10, z: 12 });
    scene.tick(0.01);

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    const shown = visible(marks(scene));
    expect(shown.map((mark) => mark.position.x)).toEqual([13]);
    expect(shown[0]!.position.y).toBeGreaterThan(CHARACTER_SCALE);
    run(scene, 5);
    expect(visible(marks(scene))).toEqual([]);

    // The server tells of the target's: it starts at once, and ends when a frame leaves it out.
    scene.showEffects('monster:far', [{ effectId: 'challenged', seconds: 20 }]);
    run(scene, 0.1);
    expect(visible(marks(scene)).map((mark) => mark.position.x)).toEqual([17]);
    run(scene, 10);
    expect(visible(marks(scene))).toHaveLength(1);
    scene.showEffects('monster:far', []);
    run(scene, 0.1);
    expect(visible(marks(scene))).toEqual([]);
  });

  it("keeps a mark on as many nightmares as it has marks for when it reaches more, none taking another one's", () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    const count = EFFECT_POOL_SIZES.marks + 2;
    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2;
      place(scene, `monster:${index}`, { x: 10 + Math.sin(angle) * 3, z: 10 + Math.cos(angle) * 3 });
    }
    scene.tick(0.01);

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    const settled = visible(marks(scene));
    expect(settled).toHaveLength(EFFECT_POOL_SIZES.marks);
    for (let tick = 0; tick < 10; tick += 1) {
      scene.tick(0.05);
      const shown = visible(marks(scene));
      expect(shown).toEqual(settled);
      for (const mark of shown) expect(mark.scale.x).toBeCloseTo(WHOLE_MARK_WIDTH, 6);
    }
  });

  /** A ring of nightmares 3 m round the player, two more than there are marks; `at` is where each stands. */
  function crowd(): { scene: WorldScene; at: (index: number) => Point } {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    const count = EFFECT_POOL_SIZES.marks + 2;
    const at = (index: number): Point => {
      const angle = (index / count) * Math.PI * 2;
      return { x: 10 + Math.sin(angle) * 3, z: 10 + Math.cos(angle) * 3 };
    };
    for (let index = 0; index < count; index += 1) place(scene, `monster:${index}`, at(index));
    scene.tick(0.01);
    return { scene, at };
  }

  it('gives a mark that ends to a nightmare waiting for one', () => {
    const { scene, at } = crowd();
    const waiting = EFFECT_POOL_SIZES.marks;
    const overWaiting = (mark: THREE.Sprite): boolean => Math.hypot(mark.position.x - at(waiting).x, mark.position.z - at(waiting).z) < 1e-6;

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    expect(visible(marks(scene)).some(overWaiting)).toBe(false);
    // The first nightmare's mark ends, and the first one waiting takes its sprite.
    scene.showEffects('monster:0', []);
    run(scene, 0.1);
    expect(visible(marks(scene)).find(overWaiting)?.scale.x).toBeGreaterThan(0);
    expect(visible(marks(scene))).toHaveLength(EFFECT_POOL_SIZES.marks);
  });

  it('marks again once every mark has ended', () => {
    const { scene } = crowd();
    scene.showAbility('self', 'challenge', undefined);
    run(scene, 10);
    expect(visible(marks(scene))).toEqual([]);

    scene.showAbility('self', 'challenge', undefined);
    run(scene, 1.5);
    expect(visible(marks(scene))).toHaveLength(EFFECT_POOL_SIZES.marks);
    for (const mark of visible(marks(scene))) expect(mark.scale.x).toBeGreaterThan(0);
  });
});

describe('Brace', () => {
  it('outlines the dreamer from the block until the effect ends, and for the rank-1 seconds where the server tells nothing', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlines = (): number => visible(hulls(scene, THREE.BackSide)).length;

    scene.showAbility('self', 'brace', undefined);
    scene.showEffects('self', [{ effectId: 'braced', seconds: 9 }]);
    scene.showAbility('peer', 'brace', undefined);
    expect(outlines()).toBe(0);
    run(scene, 0.5);
    expect(outlines()).toBe(2);

    // The peer's lasts the rank-1 four seconds; the player's own as long as the server said.
    run(scene, 4);
    expect(outlines()).toBe(1);
    scene.showEffects('self', []);
    scene.tick(0.01);
    expect(outlines()).toBe(0);
  });

  it('keeps every effect off the portraits: no effect hangs in a model holder or carries a portrait layer', () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.setPortraitSubject('own', 'self');
    scene.setPortraitSubject('target', 'monster:1');
    scene.showAbility('self', 'brace', undefined);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.5);

    expect(hulls(scene, THREE.BackSide)).not.toEqual([]);
    // Each model holds its mesh and its bone alone, as it was cloned.
    for (const model of models) {
      let count = 0;
      model.traverse(() => (count += 1));
      expect(count).toBe(3);
    }
    effects(scene).traverse((object) => {
      for (const layer of Object.values(PORTRAIT_LAYERS)) expect(object.layers.isEnabled(layer)).toBe(false);
    });
  });
});

describe('Lunge', () => {
  const play = Object.getOwnPropertyDescriptor(THREE.AnimationAction.prototype, 'play')!.value as (this: THREE.AnimationAction) => THREE.AnimationAction;
  /** The leap's pace, and how long a whole one takes. */
  const MPS = ABILITIES.lunge.does.metersPerSecond;
  const LEAP_SECONDS = ABILITIES.lunge.range / MPS;
  /** How far a tick moves the scene on, and so how late a tick may see what it waits for. */
  const TICK = 0.01;

  /**
   * The caster at (10, 10) and `monster:1` straight north of them `meters` beyond contact, the other
   * dreamer to the west, placed as the player, the nightmare, and the other dreamer, so `models`
   * holds them in that order, a frame drawn, and every clip started from here on with the time it
   * started at.
   */
  function leaping(meters: number, options: { caster?: 'self' | 'peer'; clipless?: readonly number[]; clips?: THREE.AnimationClip[] } = {}) {
    const combat = combatScene(options);
    const caster = options.caster ?? 'self';
    place(combat.scene, 'self', caster === 'self' ? { x: 10, z: 10 } : { x: 5, z: 10 });
    place(combat.scene, 'monster:1', { x: 10, z: 10.6 + meters });
    place(combat.scene, 'peer', caster === 'peer' ? { x: 10, z: 10 } : { x: 5, z: 10 });
    combat.scene.tick(0.01);
    const started: { action: THREE.AnimationAction; time: number; timeScale: number }[] = [];
    vi.spyOn(THREE.AnimationAction.prototype, 'play').mockImplementation(function (this: THREE.AnimationAction) {
      started.push({ action: this, time: this.time, timeScale: this.timeScale });
      return play.call(this);
    });
    const chops = (model: THREE.Object3D) => started.filter(({ action }) => action.getRoot() === model && action.getClip().name === CHOP.name);
    return { ...combat, chops, started };
  }

  /** The bursts a Lunge's arrival draws: its wide white ring on the ground. */
  function bursts(scene: WorldScene): THREE.Mesh[] {
    return visible(rings(scene)).filter((ring) => uniformOf(ring, 'uMax') === 1.8);
  }

  /** A leap drawn from `from` to `to` at Lunge's pace, setting out `start` seconds in. */
  function along(from: Point, to: Point, start = 0): (elapsed: number) => Point {
    const length = Math.hypot(to.x - from.x, to.z - from.z);
    return (elapsed) => {
      const k = length === 0 ? 0 : Math.min(1, (Math.max(0, elapsed - start) * MPS) / length);
      return { x: from.x + (to.x - from.x) * k, z: from.z + (to.z - from.z) * k };
    };
  }

  /**
   * The player drawn along `path`, as the predictor walks their leap toward `end` and tells the scene
   * of it: under way on each tick it moves them, and ended once they stand at `end`, on the tick
   * after they reach it, or `endsAt` seconds in, where `path` puts them then, whatever it does after.
   */
  function ownLeap(scene: WorldScene, path: (elapsed: number) => Point, end: Point, endsAt = Infinity): (elapsed: number) => Point {
    let last = path(0);
    let ended = false;
    return (elapsed) => {
      const at = path(elapsed);
      if (!ended && (elapsed >= endsAt - 1e-9 || (last.x === end.x && last.z === end.z))) {
        ended = true;
        scene.showOwnLeap({ kind: 'ended', at: elapsed >= endsAt - 1e-9 ? path(endsAt) : last });
      } else if (!ended && (at.x !== last.x || at.z !== last.z)) {
        scene.showOwnLeap({ kind: 'underWay', left: Math.hypot(end.x - at.x, end.z - at.z) });
      }
      last = at;
      return at;
    };
  }

  /**
   * Ticks a hundredth of a second at a time for up to `seconds`, drawing `id` where `at` puts it
   * before each tick and calling `each` after it, until a Lunge bursts: when, from the first tick,
   * and where it burst.
   */
  function untilBurst(
    scene: WorldScene,
    id: string,
    seconds: number,
    at: (elapsed: number) => Point,
    each?: (elapsed: number) => void,
  ): { at: number; where: Point } | undefined {
    for (let tick = 1; tick <= Math.round(seconds / TICK); tick += 1) {
      scene.updatePosition(id, at(tick * TICK), 0, undefined);
      scene.tick(TICK);
      each?.(tick * TICK);
      const [burst] = bursts(scene);
      if (burst !== undefined) return { at: tick * TICK, where: { x: burst.position.x, z: burst.position.z } };
    }
    return undefined;
  }

  /**
   * Ticks `id` along `at` for `seconds`, as `untilBurst` does, calling `each` after each tick, and
   * answers each burst that showed: when, where, and the caster's chop's time and pace then.
   */
  function burstsAlong(
    scene: WorldScene,
    id: string,
    seconds: number,
    at: (elapsed: number) => Point,
    chop: () => THREE.AnimationAction | undefined,
    each?: (elapsed: number) => void,
  ): { at: number; where: Point; chopTime: number | undefined; rate: number | undefined }[] {
    const shown: { at: number; where: Point; chopTime: number | undefined; rate: number | undefined }[] = [];
    let showing = false;
    for (let tick = 1; tick <= Math.round(seconds / TICK); tick += 1) {
      scene.updatePosition(id, at(tick * TICK), 0, undefined);
      scene.tick(TICK);
      each?.(tick * TICK);
      const [burst] = bursts(scene);
      if (burst !== undefined && !showing) {
        shown.push({ at: tick * TICK, where: { x: burst.position.x, z: burst.position.z }, chopTime: chop()?.time, rate: chop()?.timeScale });
      }
      showing = burst !== undefined;
    }
    return shown;
  }

  it("starts the player's chop as far in as puts its strike on the leap's end, with a wind-up from touch, and bursts where it ends", () => {
    for (const meters of [ABILITIES.lunge.range, 2, 0]) {
      const { scene, models, chops } = leaping(meters);
      const landing = { x: 10, z: 10 + meters };
      const landsIn = Math.max(meters / MPS, LUNGE_MIN_LANDS_IN_SECONDS);

      scene.showAbility('self', 'lunge', 'monster:1');
      const [chop] = chops(models[0]!);
      expect(chop?.time).toBeCloseTo(CHOP_STRIKES - landsIn, 6);
      const burst = untilBurst(scene, 'self', 1.5, ownLeap(scene, along({ x: 10, z: 10 }, landing), landing));
      expect(burst!.at).toBeGreaterThanOrEqual(landsIn - 1e-9);
      expect(burst!.at).toBeLessThanOrEqual(landsIn + 2 * TICK);
      expect(burst?.where.x).toBeCloseTo(landing.x, 6);
      expect(burst?.where.z).toBeCloseTo(landing.z, 6);
      // The blade comes down as the leap lands.
      expect(Math.abs(chop!.action.time - CHOP_STRIKES)).toBeLessThanOrEqual(2 * TICK);
    }
  });

  it("paces the player's chop to the meters their leap has left, so a leap held back, as round a body in its way, strikes on its arrival", () => {
    const { scene, models, chops } = leaping(6);
    const landing = { x: 10, z: 16 };
    const rates: number[] = [];
    let atFirstSchedule = 0;

    // At the leap's pace for 2 m, a quarter of it for 0.2 s, then at its pace again: it arrives 0.15 s past the first schedule.
    const path = (elapsed: number): Point => ({
      x: 10,
      z: 10 + (elapsed < 0.25 ? MPS * elapsed : elapsed < 0.45 ? 2 + (MPS / 4) * (elapsed - 0.25) : Math.min(6, 2.4 + MPS * (elapsed - 0.45))),
    });
    const arrives = 0.45 + 3.6 / MPS;
    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    const burst = untilBurst(scene, 'self', 1.5, ownLeap(scene, path, landing), (elapsed) => {
      rates.push(chop!.action.timeScale);
      if (Math.abs(elapsed - LEAP_SECONDS) < 1e-9) atFirstSchedule = chop!.action.time;
    });
    expect(burst!.at).toBeGreaterThanOrEqual(arrives - 1e-9);
    expect(burst!.at).toBeLessThanOrEqual(arrives + 2 * TICK);
    expect(atFirstSchedule).toBeLessThan(CHOP_STRIKES - 0.05);
    expect(Math.abs(chop!.action.time - CHOP_STRIKES)).toBeLessThanOrEqual(2 * TICK);
    expect(Math.min(...rates)).toBeLessThan(1);
    expect(Math.max(...rates)).toBeLessThanOrEqual(1 + 1e-6);
    // Its own pace again once the burst goes off.
    expect(chop!.action.timeScale).toBe(1);
  });

  it("strikes no sooner than a full leap arrives, the leap's time within the pack's chop to its strike", () => {
    expect(LEAP_SECONDS).toBeLessThanOrEqual(CHOP_STRIKES);
  });

  it('bursts as the leap ends for a body with no chop clip to time it by', () => {
    const { scene, models, chops } = leaping(2, { clipless: [0] });
    const landing = { x: 10, z: 12 };

    scene.showAbility('self', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'self', 1.5, ownLeap(scene, along({ x: 10, z: 10 }, landing), landing));
    expect(chops(models[0]!)).toEqual([]);
    expect(burst!.at).toBeGreaterThanOrEqual(2 / MPS - 1e-9);
    expect(burst!.at).toBeLessThanOrEqual(2 / MPS + 2 * TICK);
  });

  it("bursts the player's leap a body stopped short where it stopped, as its chop strikes at its own pace, not where they walk on to", () => {
    const { scene, models, chops } = leaping(6);
    const stopsAt = 2 / MPS;
    // At the leap's pace for 2 m, then held there by a body, so the predictor ends the leap on the next tick, and walking on east 0.5 s later.
    const path = (elapsed: number): Point => ({
      x: 10 + (elapsed > stopsAt + 0.5 ? 3 * (elapsed - stopsAt - 0.5) : 0),
      z: 10 + MPS * Math.min(elapsed, stopsAt),
    });
    const endsAt = stopsAt + TICK;
    const rates: number[] = [];

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    const shown = burstsAlong(
      scene,
      'self',
      2,
      ownLeap(scene, path, { x: 10, z: 16 }, endsAt),
      () => chop!.action,
      () => rates.push(chop!.action.timeScale),
    );
    expect(shown).toHaveLength(1);
    // Never sped up, so the wind-up the stop left plays out at the chop's own pace, striking as a whole leap would have landed.
    expect(Math.max(...rates)).toBeLessThanOrEqual(1);
    expect(shown[0]!.at).toBeGreaterThanOrEqual(endsAt - 1e-9);
    expect(Math.abs(shown[0]!.at - LEAP_SECONDS)).toBeLessThanOrEqual(2 * TICK);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(12, 6);
    expect(shown[0]!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
  });

  it("bursts the player's leap a walk replaced mid-way where the leap ended, its chop at its own pace after, and its trail gone", () => {
    const { scene, models, chops } = leaping(6);
    const endsAt = 0.3;
    // At the leap's pace until the walk replaces it, then walking on east at a run's 3 m a second for good.
    const path = (elapsed: number): Point => (elapsed <= endsAt ? { x: 10, z: 10 + MPS * elapsed } : { x: 10 + 3 * (elapsed - endsAt), z: 10 + MPS * endsAt });
    const rates: number[] = [];

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    const shown = burstsAlong(
      scene,
      'self',
      3,
      ownLeap(scene, path, { x: 10, z: 16 }, endsAt),
      () => chop!.action,
      (elapsed) => {
        if (elapsed >= endsAt) rates.push(chop!.action.timeScale);
      },
    );
    expect(shown).toHaveLength(1);
    const [burst] = shown;
    // Neither slowed nor sped up once the leap ended, so it strikes as a whole leap would have landed.
    expect(Math.abs(burst!.at - LEAP_SECONDS)).toBeLessThanOrEqual(2 * TICK);
    expect(burst!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
    expect(burst!.where.x).toBeCloseTo(10, 6);
    expect(burst!.where.z).toBeCloseTo(10 + MPS * endsAt, 6);
    expect(Math.min(...rates)).toBe(1);
    expect(Math.max(...rates)).toBe(1);
    expect(chop!.action.timeScale).toBe(1);
    expect(visible(trails(scene))).toEqual([]);
  });

  it("holds the player's chop while a swap's draw holds their leap still, and strikes as the leap lands once it moves them", () => {
    const { scene, models, chops } = leaping(6);
    const landing = { x: 10, z: 16 };
    const setsOut = 0.5;
    const times: number[] = [];

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    const burst = untilBurst(scene, 'self', 2, ownLeap(scene, along({ x: 10, z: 10 }, landing, setsOut), landing), (elapsed) => {
      if (elapsed <= setsOut) times.push(chop!.action.time);
    });
    expect(Math.max(...times) - Math.min(...times)).toBeLessThan(1e-3);
    expect(burst!.at).toBeGreaterThanOrEqual(setsOut + LEAP_SECONDS - 1e-9);
    expect(burst!.at).toBeLessThanOrEqual(setsOut + LEAP_SECONDS + 2 * TICK);
    expect(burst?.where.z).toBeCloseTo(16, 6);
    expect(Math.abs(chop!.action.time - CHOP_STRIKES)).toBeLessThanOrEqual(2 * TICK);
  });

  it('bursts a Lunge from touch where it was used, once its wind-up strikes, though the caster walked off within it', () => {
    const { scene, models, chops } = leaping(0);
    // In touch for 0.05 s, then walking off west at a run's 3 m a second.
    const path = (elapsed: number): Point => ({ x: 10 - 3 * Math.max(0, elapsed - 0.05), z: 10 });

    scene.showAbility('self', 'lunge', 'monster:1');
    const shown = burstsAlong(scene, 'self', 1.5, ownLeap(scene, path, { x: 10, z: 10 }), () => chops(models[0]!)[0]?.action);
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0]!.at - LUNGE_MIN_LANDS_IN_SECONDS)).toBeLessThanOrEqual(1.5 * TICK);
    expect(shown[0]!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(10, 6);
  });

  /** A body with no flinch clip, so the blow's flinch cuts nothing and its hit-pause holds the chop alone. */
  it("holds the burst for the chop's strike when a hit-pause on the caster holds the chop back", () => {
    const { scene, models, chops } = leaping(6, { clips: CLIPS.filter(({ name }) => name !== 'Hit_A') });
    const landing = { x: 10, z: 16 };

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    // The Ghost's swing, the fixture's slice, lands on the caster `BLADE_LANDS` (0.2 s) after its blow, 0.6 s in, as the leap is about to arrive.
    const burst = untilBurst(scene, 'self', 1.5, ownLeap(scene, along({ x: 10, z: 10 }, landing), landing), (elapsed) => {
      if (Math.abs(elapsed - 0.4) < 1e-9) scene.showBlow('monster:1', 'self', true);
    });
    expect(chops(models[0]!)).toHaveLength(1);
    expect(burst!.at).toBeGreaterThan(LEAP_SECONDS + 2 * TICK);
    expect(chop!.action.time).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
  });

  it('drops the burst of a landed leap at the deadline while hit-pauses on the caster keep holding the chop short of its strike', () => {
    const { scene, models, chops } = leaping(6, { clips: CLIPS.filter(({ name }) => name !== 'Hit_A') });
    const landing = { x: 10, z: 16 };
    let landedShort: number | undefined;

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    // A blow every 0.04 s from 0.3 s on, each landing `BLADE_LANDS` (0.2 s) later and holding the caster's clips for about 60 ms.
    const burst = untilBurst(scene, 'self', LUNGE_DEADLINE_SECONDS + 0.5, ownLeap(scene, along({ x: 10, z: 10 }, landing), landing), (elapsed) => {
      if (elapsed >= 0.3 && Math.round(elapsed / TICK) % 4 === 0) scene.showBlow('monster:1', 'self', true);
      if (Math.abs(elapsed - (LEAP_SECONDS + 0.5)) < 1e-9) landedShort = chop!.action.time;
    });
    // Landed well before, with only the chop's strike still to come holding the burst back.
    expect(landedShort).toBeLessThan(CHOP_STRIKES);
    expect(burst).toBeUndefined();
    expect(chop!.action.timeScale).toBe(1);
  });

  it('drops a Lunge of the player whose leap the predictor never tells of at the deadline, its chop held until then', () => {
    const { scene, models, chops } = leaping(6);

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    expect(untilBurst(scene, 'self', LUNGE_DEADLINE_SECONDS - 2 * TICK, () => ({ x: 10, z: 10 }))).toBeUndefined();
    expect(chop!.action.timeScale).toBeLessThan(1e-3);
    expect(untilBurst(scene, 'self', 0.5, () => ({ x: 10, z: 10 }))).toBeUndefined();
    expect(chop!.action.timeScale).toBe(1);
  });

  /**
   * At 20 frames a second, where a frame is longer than the wind-up the chop has left as the drawn
   * caster stops: paced for the frame before to strike as it would arrive, the chop would pass its
   * strike in the frame it stops in.
   */
  it('holds the strike of a chop paced to a leap not yet ended, however the leap stalls between two frames, until it ends', () => {
    const FRAME = 0.05;
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // At the leap's pace to 0.16 m short of the landing, where the drawn caster stands until the grace ends the leap there.
    const stopsAt = { x: 10, z: 15.84 };
    const leap = along({ x: 10, z: 10 }, stopsAt, LUNGE_VIEWER_DELAY_SECONDS);
    const ends = LUNGE_VIEWER_DELAY_SECONDS + 5.84 / MPS + LUNGE_CONTACT_GRACE_SECONDS;
    const times: number[] = [];
    let burst: { at: number; z: number } | undefined;

    scene.showAbility('peer', 'lunge', 'monster:1');
    for (let frame = 1; frame <= Math.round((ends + 0.5) / FRAME) && burst === undefined; frame += 1) {
      const elapsed = frame * FRAME;
      scene.updatePosition('peer', leap(elapsed), 0, undefined);
      scene.tick(FRAME);
      const chop = chops(models[2]!)[0];
      if (chop !== undefined && elapsed < ends - FRAME) times.push(chop.action.time);
      const [shown] = bursts(scene);
      if (shown !== undefined) burst = { at: elapsed, z: shown.position.z };
    }
    expect(times.length).toBeGreaterThan(0);
    expect(Math.max(...times)).toBeLessThan(CHOP_STRIKES);
    expect(burst!.at).toBeGreaterThanOrEqual(ends - FRAME);
    expect(burst!.z).toBeCloseTo(stopsAt.z, 6);
  });

  it('bursts at the landing when the target moves aside as the leap comes', () => {
    const { scene } = leaping(2);
    const landing = { x: 10, z: 12 };

    scene.showAbility('self', 'lunge', 'monster:1');
    scene.updatePosition('monster:1', { x: 13, z: 12.6 }, 0, undefined);
    const burst = untilBurst(scene, 'self', 1.5, ownLeap(scene, along({ x: 10, z: 10 }, landing), landing));
    expect(Math.abs(burst!.at - 2 / MPS)).toBeLessThanOrEqual(1.5 * TICK);
    expect(burst?.where.x).toBeCloseTo(10, 6);
    expect(burst?.where.z).toBeCloseTo(12, 6);
  });

  it("starts another dreamer's chop once their leap is drawn setting out, timed to the distance drawn left", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });

    scene.showAbility('peer', 'lunge', 'monster:1');
    // Drawn 2 m along already as the chop starts, so 4 m are left.
    scene.updatePosition('peer', { x: 10, z: 12 }, 0, undefined);
    run(scene, LUNGE_VIEWER_DELAY_SECONDS - TICK);
    expect(chops(models[2]!)).toEqual([]);
    run(scene, 2 * TICK);
    const [chop] = chops(models[2]!);
    expect(chop?.time).toBeCloseTo(CHOP_STRIKES - 4 / MPS, 6);
  });

  it("holds another dreamer's chop back for a leap drawn setting out late, through a gap in its reports mid-leap, so it strikes on the drawn arrival", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // Setting out half the settle past the chop's first schedule, and holding still mid-way for less than the grace.
    const setsOut = LUNGE_VIEWER_DELAY_SECONDS + LEAP_SECONDS + LUNGE_SETTLE_SECONDS / 2;
    const gap = LUNGE_CONTACT_GRACE_SECONDS * 0.8;
    const halfway = along({ x: 10, z: 10 }, { x: 10, z: 13 }, setsOut);
    const resumes = setsOut + LEAP_SECONDS / 2 + gap;
    const rest = along({ x: 10, z: 13 }, { x: 10, z: 16 }, resumes);
    const arrives = resumes + LEAP_SECONDS / 2;

    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'peer', arrives + 0.5, (elapsed) => (elapsed < resumes ? halfway(elapsed) : rest(elapsed)));
    expect(burst!.at).toBeGreaterThanOrEqual(arrives - 0.1 / MPS - TICK);
    expect(burst!.at).toBeLessThanOrEqual(arrives + TICK);
    expect(Math.abs(burst!.where.z - 16)).toBeLessThanOrEqual(0.1);
    const [chop] = chops(models[2]!);
    expect(Math.abs(chop!.action.time - CHOP_STRIKES)).toBeLessThanOrEqual(2 * TICK);
  });

  it('drops the burst of another dreamer standing still while their target walks up into contact', () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // The nightmare comes south at 5 m a second into contact, 1.2 s in, and stays there.
    const chaser = (elapsed: number): Point => ({ x: 10, z: 16.6 - 5 * Math.min(elapsed, 1.2) });
    const drops = LUNGE_VIEWER_DELAY_SECONDS + LEAP_SECONDS + LUNGE_SETTLE_SECONDS;

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(
      scene,
      'peer',
      drops + 1,
      () => ({ x: 10, z: 10 }),
      () => chops(models[2]!)[0]?.action,
      (elapsed) => scene.updatePosition('monster:1', chaser(elapsed), 0, undefined),
    );
    expect(shown).toEqual([]);
    expect(chops(models[2]!)[0]!.action.timeScale).toBe(1);
  });

  it("holds another dreamer's chop while their drawn leap slides round a body, and strikes as it arrives", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // 2 m north, half a meter east round a body, then straight on to the landing.
    const first = along({ x: 10, z: 10 }, { x: 10, z: 12 }, LUNGE_VIEWER_DELAY_SECONDS);
    const aside = LUNGE_VIEWER_DELAY_SECONDS + 2 / MPS;
    const round = along({ x: 10, z: 12 }, { x: 10.5, z: 12 }, aside);
    const onward = aside + 0.5 / MPS;
    const last = along({ x: 10.5, z: 12 }, { x: 10, z: 16 }, onward);
    const arrives = onward + Math.hypot(0.5, 4) / MPS;
    const rates: number[] = [];

    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(
      scene,
      'peer',
      arrives + 0.5,
      (elapsed) => (elapsed < aside ? first(elapsed) : elapsed < onward ? round(elapsed) : last(elapsed)),
      (elapsed) => {
        const chop = chops(models[2]!)[0];
        if (chop !== undefined && elapsed > aside + TICK && elapsed < onward) rates.push(chop.action.timeScale);
      },
    );
    expect(rates.length).toBeGreaterThan(0);
    expect(Math.max(...rates)).toBeLessThan(1e-3);
    expect(burst!.at).toBeGreaterThanOrEqual(arrives - 0.1 / MPS - TICK);
    expect(burst!.at).toBeLessThanOrEqual(arrives + TICK);
    expect(Math.abs(chops(models[2]!)[0]!.action.time - CHOP_STRIKES)).toBeLessThanOrEqual(2 * TICK);
  });

  it("never plays another dreamer's chop faster than its own pace, from touch to a short leap through a hit-pause", () => {
    const { scene, models, chops } = leaping(1.5, { caster: 'peer', clips: CLIPS.filter(({ name }) => name !== 'Hit_A') });
    const rates: number[] = [];

    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'peer', 2, along({ x: 10, z: 10 }, { x: 10, z: 11.5 }, LUNGE_VIEWER_DELAY_SECONDS), (elapsed) => {
      if (Math.abs(elapsed - LUNGE_VIEWER_DELAY_SECONDS) < 1e-9) scene.showBlow('monster:1', 'peer', true);
      const chop = chops(models[2]!)[0];
      if (chop !== undefined) rates.push(chop.action.timeScale);
    });
    // The least wind-up starts the chop a little before the leap would arrive, so pacing it to the leap alone would speed it up.
    expect(LUNGE_MIN_LANDS_IN_SECONDS).toBeGreaterThan((1.5 - 0.1) / MPS);
    expect(rates.length).toBeGreaterThan(0);
    expect(Math.max(...rates)).toBeLessThanOrEqual(1);
    expect(burst).toBeDefined();
    expect(chops(models[2]!)[0]!.action.time).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
  });

  it("ends another dreamer's leap a walk replaced, as they walk off, rather than drawing them frozen in the chop", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // A meter of the leap, then a walk east at a run's 3 m a second for good.
    const turns = LUNGE_VIEWER_DELAY_SECONDS + 1 / MPS;
    const leap = along({ x: 10, z: 10 }, { x: 10, z: 11 }, LUNGE_VIEWER_DELAY_SECONDS);
    const path = (elapsed: number): Point => (elapsed < turns ? leap(elapsed) : { x: 10 + 3 * (elapsed - turns), z: 11 });
    const rates: number[] = [];

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(
      scene,
      'peer',
      2,
      path,
      () => chops(models[2]!)[0]?.action,
      (elapsed) => {
        const chop = chops(models[2]!)[0];
        if (chop !== undefined && elapsed > turns + LUNGE_CONTACT_GRACE_SECONDS + 2 * TICK) rates.push(chop.action.timeScale);
      },
    );
    // Held no longer than the grace once the walk turns away, then at its own pace, and one burst as it strikes, where the caster walked to by then.
    expect(rates.length).toBeGreaterThan(0);
    expect(Math.min(...rates)).toBe(1);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
    expect(shown[0]!.where.z).toBeCloseTo(11, 6);
    expect(shown[0]!.where.x).toBeGreaterThan(10);
  });

  it('drops the burst of another dreamer whose walk keeps closing on the landing short of it, at the deadline', () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // A meter of the leap, then a walk on north at 1 m a second, still 4 m short of the landing as the deadline comes.
    const turns = LUNGE_VIEWER_DELAY_SECONDS + 1 / MPS;
    const leap = along({ x: 10, z: 10 }, { x: 10, z: 11 }, LUNGE_VIEWER_DELAY_SECONDS);
    const path = (elapsed: number): Point => (elapsed < turns ? leap(elapsed) : { x: 10, z: 11 + (elapsed - turns) });
    const deadline = LUNGE_VIEWER_DELAY_SECONDS + LUNGE_DEADLINE_SECONDS;

    scene.showAbility('peer', 'lunge', 'monster:1');
    expect(untilBurst(scene, 'peer', deadline - 2 * TICK, path)).toBeUndefined();
    const [chop] = chops(models[2]!);
    // Still slowed to the drawn arrival, short of its strike.
    expect(chop!.action.timeScale).toBeLessThan(1);
    expect(chop!.action.time).toBeLessThan(CHOP_STRIKES);
    expect(untilBurst(scene, 'peer', 0.5, (elapsed) => path(deadline - 2 * TICK + elapsed))).toBeUndefined();
    expect(chop!.action.timeScale).toBe(1);
  });

  it("bursts another dreamer's leap that met its target walking up within the delay before the chop, though drawn still from its start", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // The leap meets the nightmare walking up 2 m along, drawn before the chop starts, and both stand there after.
    const meets = { x: 10, z: 12 };
    const leap = along({ x: 10, z: 10 }, meets, 0.05);

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(
      scene,
      'peer',
      2,
      leap,
      () => chops(models[2]!)[0]?.action,
      () => scene.updatePosition('monster:1', { x: 10, z: 12.6 }, 0, undefined),
    );
    expect(shown).toHaveLength(1);
    expect(shown[0]!.where.z).toBeCloseTo(meets.z, 6);
    expect(shown[0]!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
  });

  it('holds a chop a flinch cuts short of its strike as it fades out, while its leap has not ended', () => {
    const { scene, models, chops } = leaping(6);
    const landing = { x: 10, z: 16 };
    // The leap stops moving the player 0.65 s in, 0.8 m short of the landing, and the predictor tells nothing more.
    const path = along({ x: 10, z: 10 }, { x: 10, z: 15.2 });
    const fading: { time: number; weight: number }[] = [];

    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    untilBurst(scene, 'self', 1.2, ownLeap(scene, path, landing), (elapsed) => {
      // The Ghost's swing, the fixture's slice, lands `BLADE_LANDS` (0.2 s) after its frame, flinching the caster as the leap stops.
      if (Math.abs(elapsed - 0.45) < 1e-9) scene.showBlow('monster:1', 'self', true);
      if (elapsed > 0.6) fading.push({ time: chop!.action.time, weight: chop!.action.getEffectiveWeight() });
    });
    const drawn = fading.filter(({ weight }) => weight > 0.01);
    expect(drawn.length).toBeGreaterThan(0);
    expect(Math.max(...drawn.map(({ time }) => time))).toBeLessThan(CHOP_STRIKES);
  });

  it("bursts another dreamer's leap set out after walking off from the landing during the delay, into its target's contact", () => {
    const { scene, models, chops } = leaping(0.3, { caster: 'peer' });
    // Walking 1 m south within the delay, then leaping 0.6 m north into contact with the nightmare, which has walked up to 10.2.
    const leap = along({ x: 10, z: 9 }, { x: 10, z: 9.6 }, LUNGE_VIEWER_DELAY_SECONDS);
    const path = (elapsed: number): Point =>
      elapsed < LUNGE_VIEWER_DELAY_SECONDS ? { x: 10, z: 10 - Math.min(1, elapsed / LUNGE_VIEWER_DELAY_SECONDS) } : leap(elapsed);

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(
      scene,
      'peer',
      2,
      path,
      () => chops(models[2]!)[0]?.action,
      () => scene.updatePosition('monster:1', { x: 10, z: 10.2 }, 0, undefined),
    );
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0]!.where.z - 9.6)).toBeLessThanOrEqual(0.1);
  });

  it("goes on following another dreamer's leap that slides back, pauses a moment, and closes on the landing again", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // To 15.68, 0.6 m back over 0.04 s, still for 0.18 s, then on to the landing, passing 15.68 again only after the grace.
    const first = along({ x: 10, z: 10 }, { x: 10, z: 15.68 }, LUNGE_VIEWER_DELAY_SECONDS);
    const reaches = LUNGE_VIEWER_DELAY_SECONDS + 5.68 / MPS;
    const back = (elapsed: number): Point => ({ x: 10, z: 15.68 - 0.6 * Math.min(1, (elapsed - reaches) / 0.04) });
    const resumes = reaches + 0.04 + 0.18;
    const on = along({ x: 10, z: 15.08 }, { x: 10, z: 16 }, resumes);
    const path = (elapsed: number): Point => (elapsed < reaches ? first(elapsed) : elapsed < resumes ? back(elapsed) : on(elapsed));
    const arrives = resumes + 0.92 / MPS;

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(scene, 'peer', arrives + 1, path, () => chops(models[2]!)[0]?.action);
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0]!.where.z - 16)).toBeLessThanOrEqual(0.1);
    expect(shown[0]!.at).toBeGreaterThanOrEqual(arrives - 0.1 / MPS - TICK);
  });

  it('drops the burst of a leap never drawn setting out, rather than bursting it once it does', () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    const strikes = LUNGE_VIEWER_DELAY_SECONDS + LEAP_SECONDS;

    // Held as it waits for the leap, from the chop's start until the drop, then at its own pace again.
    scene.showAbility('peer', 'lunge', 'monster:1');
    expect(untilBurst(scene, 'peer', strikes + LUNGE_SETTLE_SECONDS - 2 * TICK, () => ({ x: 10, z: 10 }))).toBeUndefined();
    const [chop] = chops(models[2]!);
    expect(chop!.action.timeScale).toBeLessThan(1e-3);
    expect(untilBurst(scene, 'peer', 7 * TICK, () => ({ x: 10, z: 10 }))).toBeUndefined();
    expect(chop!.action.timeScale).toBe(1);
    expect(untilBurst(scene, 'peer', 1.5, along({ x: 10, z: 10 }, { x: 10, z: 16 }))).toBeUndefined();
  });

  it("bursts another dreamer's leap stopped short where it holds still, though it came nearer the landing before sliding back", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    // 2 m north, then drawn 0.3 m back, as a correction or a slide round a body draws it, and held still there.
    const nearest = LUNGE_VIEWER_DELAY_SECONDS + 2 / MPS;
    const leap = along({ x: 10, z: 10 }, { x: 10, z: 12 }, LUNGE_VIEWER_DELAY_SECONDS);
    const back = along({ x: 10, z: 12 }, { x: 10, z: 11.7 }, nearest);
    const path = (elapsed: number): Point => (elapsed < nearest ? leap(elapsed) : back(elapsed));

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(scene, 'peer', 2.5, path, () => chops(models[2]!)[0]?.action);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(11.7, 6);
  });

  it("bursts another dreamer's leap stopped short where it stopped, once held still a moment, not where they walk on to", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    const stops = LUNGE_VIEWER_DELAY_SECONDS + 2 / MPS;
    const walksOn = stops + 2 * LUNGE_CONTACT_GRACE_SECONDS;
    const leap = along({ x: 10, z: 10 }, { x: 10, z: 12 }, LUNGE_VIEWER_DELAY_SECONDS);
    const path = (elapsed: number): Point => (elapsed < walksOn ? leap(elapsed) : { x: 10 + 3 * (elapsed - walksOn), z: 12 });

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(scene, 'peer', 2.5, path, () => chops(models[2]!)[0]?.action);
    expect(shown).toHaveLength(1);
    expect(shown[0]!.at).toBeGreaterThanOrEqual(stops + LUNGE_CONTACT_GRACE_SECONDS);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(12, 6);
    expect(shown[0]!.chopTime).toBeGreaterThanOrEqual(CHOP_STRIKES - 1e-6);
  });

  it("bursts another dreamer's Lunge from touch where they stood as its chop started, though they walk off before it strikes", () => {
    const { scene, models, chops } = leaping(0, { caster: 'peer' });
    const walksOff = LUNGE_VIEWER_DELAY_SECONDS + 0.05;
    const path = (elapsed: number): Point => ({ x: 10 - 3 * Math.max(0, elapsed - walksOff), z: 10 });

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(scene, 'peer', 1.5, path, () => chops(models[2]!)[0]?.action);
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0]!.at - (LUNGE_VIEWER_DELAY_SECONDS + LUNGE_MIN_LANDS_IN_SECONDS))).toBeLessThanOrEqual(1.5 * TICK);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(10, 6);
  });

  /**
   * The Ghost's swing lands on the first frame of the player's own Lunge, before the effects first
   * pace the chop, and its flinch cuts the chop. The chop, held from its start, still stops short of
   * its strike as it fades out under the flinch, while the leap has not ended.
   */
  it('holds a chop a flinch cuts on its first frame short of its strike, before it was first paced', () => {
    const { scene, models, chops } = leaping(1);
    const fading: { time: number; weight: number }[] = [];

    scene.showBlow('monster:1', 'self', true);
    for (let tick = 1; tick < Math.round(BLADE_LANDS / TICK); tick += 1) scene.tick(TICK);
    scene.showAbility('self', 'lunge', 'monster:1');
    const [chop] = chops(models[0]!);
    expect(chop).toBeDefined();
    scene.tick(0.1);
    for (let tick = 1; tick <= 24; tick += 1) {
      scene.tick(0.025);
      fading.push({ time: chop!.action.time, weight: chop!.action.getEffectiveWeight() });
    }
    const drawn = fading.filter(({ weight }) => weight > 0.01);
    expect(drawn.length).toBeGreaterThan(0);
    expect(Math.max(...drawn.map(({ time }) => time))).toBeLessThan(CHOP_STRIKES);
  });

  /**
   * This client does not draw the nightmare another dreamer's Lunge is aimed at, so the landing it
   * finds is the caster's own point, which says nothing of touch. The chop plays, and no burst goes
   * off at the takeoff while the caster is drawn leaping away from it.
   */
  it("bursts nothing at the takeoff of another dreamer's Lunge at a nightmare this client does not draw", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    scene.removeEntity('monster:1');

    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'peer', LUNGE_DEADLINE_SECONDS, along({ x: 10, z: 10 }, { x: 10, z: 16 }, 0.1));
    expect(chops(models[2]!)).toHaveLength(1);
    expect(burst).toBeUndefined();
  });

  /**
   * This client does not draw the nightmare another dreamer's Lunge is aimed at, and draws the caster
   * setting out only after the chop's delay. It knows no landing, so the chop strikes at its own pace
   * and nothing bursts, neither at the takeoff nor where the leap is drawn ending.
   */
  it("plays another dreamer's chop at its own pace and bursts nothing when this client draws neither the target nor the leap yet", () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });
    scene.removeEntity('monster:1');
    let struckAt: number | undefined;

    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'peer', LUNGE_DEADLINE_SECONDS, along({ x: 10, z: 10 }, { x: 10, z: 16 }, 0.75), (elapsed) => {
      const chop = chops(models[2]!)[0];
      if (struckAt === undefined && chop !== undefined && chop.action.time >= CHOP_STRIKES - 1e-6) struckAt = elapsed;
    });
    expect(chops(models[2]!)).toHaveLength(1);
    expect(burst).toBeUndefined();
    expect(struckAt).toBeDefined();
    expect(Math.abs(struckAt! - (LUNGE_VIEWER_DELAY_SECONDS + LUNGE_MIN_LANDS_IN_SECONDS))).toBeLessThanOrEqual(1.5 * TICK);
  });

  /**
   * At a frame rate low enough that the effects' clock runs well behind the server's, another
   * dreamer's second Lunge, from touch, comes while their first, held back and cut by a flinch, is
   * still under way. The second chop strikes and bursts at its own pace, and the first's hold does
   * not carry over to it.
   */
  it("bursts another dreamer's Lunge from touch that comes while their earlier Lunge is still held back", () => {
    const { scene, models, chops } = leaping(3, { caster: 'peer' });

    scene.showAbility('peer', 'lunge', 'monster:1');
    for (let tick = 1; tick <= 50; tick += 1) {
      scene.tick(TICK);
      if (tick === 45) scene.showBlow('monster:1', 'peer', true);
    }
    expect(chops(models[2]!)).toHaveLength(1);
    for (let tick = 1; tick <= 40; tick += 1) scene.tick(TICK);
    scene.updatePosition('monster:1', { x: 10, z: 10.6 }, 0, undefined);
    scene.tick(TICK);
    scene.showAbility('peer', 'lunge', 'monster:1');
    const burst = untilBurst(scene, 'peer', 1.5, () => ({ x: 10, z: 10 }));
    expect(chops(models[2]!)).toHaveLength(2);
    expect(burst).toBeDefined();
    expect(Math.abs(burst!.at - (LUNGE_VIEWER_DELAY_SECONDS + LUNGE_MIN_LANDS_IN_SECONDS))).toBeLessThanOrEqual(1.5 * TICK);
  });

  it("bursts another dreamer's Lunge from touch where it was used, at its own pace, though they walk off within the delay", () => {
    const { scene, models, chops } = leaping(0, { caster: 'peer' });
    const path = (elapsed: number): Point => ({ x: 10 - 3 * Math.max(0, elapsed - 0.1), z: 10 });
    const rates: number[] = [];

    scene.showAbility('peer', 'lunge', 'monster:1');
    const shown = burstsAlong(
      scene,
      'peer',
      1.5,
      path,
      () => chops(models[2]!)[0]?.action,
      () => {
        const chop = chops(models[2]!)[0];
        if (chop !== undefined) rates.push(chop.action.timeScale);
      },
    );
    expect(rates.length).toBeGreaterThan(0);
    expect(Math.min(...rates)).toBe(1);
    expect(shown).toHaveLength(1);
    expect(Math.abs(shown[0]!.at - (LUNGE_VIEWER_DELAY_SECONDS + LUNGE_MIN_LANDS_IN_SECONDS))).toBeLessThanOrEqual(1.5 * TICK);
    expect(shown[0]!.where.x).toBeCloseTo(10, 6);
    expect(shown[0]!.where.z).toBeCloseTo(10, 6);
  });

  it("bursts another dreamer's leap at the landing taken as it was used, when its target is gone before the chop starts", () => {
    const { scene, models, chops } = leaping(2, { caster: 'peer' });

    scene.showAbility('peer', 'lunge', 'monster:1');
    scene.removeEntity('monster:1');
    const burst = untilBurst(scene, 'peer', 1.5, along({ x: 10, z: 10 }, { x: 10, z: 12 }, LUNGE_VIEWER_DELAY_SECONDS));
    expect(chops(models[2]!)).toHaveLength(1);
    expect(burst?.where.x).toBeCloseTo(10, 6);
    expect(Math.abs(burst!.where.z - 12)).toBeLessThanOrEqual(0.1);
  });

  it('plays no chop for a dreamer who left view and came back before it would start', () => {
    const { scene, models, chops } = leaping(6, { caster: 'peer' });

    scene.showAbility('peer', 'lunge', 'monster:1');
    run(scene, 0.1);
    scene.removeEntity('peer');
    place(scene, 'peer', { x: 10, z: 10 });
    run(scene, 1);
    expect(models.flatMap((model) => chops(model))).toEqual([]);
  });

  it('plays no chop for a dreamer who sat down before it would start, so it never cuts their pose', () => {
    const { down, idle, standUp } = POSE_CLIPS.sitting;
    const sitting = [down!, idle, standUp!].map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, []));
    const { scene, models, chops, started } = leaping(0, { caster: 'peer', clips: [...CLIPS, ...sitting] });

    scene.showAbility('peer', 'lunge', 'monster:1');
    run(scene, 0.1);
    scene.updatePosture('peer', { pose: 'sitting', facing: 0 });
    run(scene, 1.5);
    expect(chops(models[2]!)).toEqual([]);
    const peerClips = started.filter(({ action }) => action.getRoot() === models[2]).map(({ action }) => action.getClip().name);
    expect(peerClips.at(-1)).toBe(POSE_CLIPS.sitting.idle);
    expect(scene.drawnPosed('peer')).toBe(true);
  });

  it.each([
    { when: 'a moment apart', between: 0.15 },
    { when: 'within one tick', between: 0 },
  ])(
    'plays no chop and no burst for a dreamer who sat down and stood up again $when before it would start, as their own client cut it at the pose',
    ({ between }) => {
      const { down, idle, standUp } = POSE_CLIPS.sitting;
      const sitting = [down!, idle, standUp!].map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, []));
      const { scene, models, chops } = leaping(0, { caster: 'peer', clips: [...CLIPS, ...sitting] });
      let burst = false;

      scene.showAbility('peer', 'lunge', 'monster:1');
      run(scene, 0.1);
      scene.updatePosture('peer', { pose: 'sitting', facing: 0 });
      run(scene, between);
      scene.updatePosture('peer', undefined);
      for (let tick = 0; tick < 150; tick += 1) {
        scene.tick(TICK);
        burst ||= bursts(scene).length > 0;
      }
      expect(chops(models[2]!)).toEqual([]);
      expect(burst).toBe(false);
    },
  );

  it("plays another dreamer's chop when a dreamer other than its caster sits down within the wait", () => {
    const { down, idle, standUp } = POSE_CLIPS.sitting;
    const sitting = [down!, idle, standUp!].map((name) => new THREE.AnimationClip(name, CLIP_SECONDS, []));
    const { scene, models, chops } = leaping(0, { caster: 'peer', clips: [...CLIPS, ...sitting] });
    let burst = false;

    scene.showAbility('peer', 'lunge', 'monster:1');
    run(scene, 0.1);
    scene.updatePosture('self', { pose: 'sitting', facing: 0 });
    for (let tick = 0; tick < 150; tick += 1) {
      scene.tick(TICK);
      burst ||= bursts(scene).length > 0;
    }
    expect(chops(models[2]!)).toHaveLength(1);
    expect(burst).toBe(true);
  });

  it("plays another dreamer's chop when only their hands change, drawn for the Lunge before its frame or put away within the wait", () => {
    const { scene, models, chops } = leaping(0, { caster: 'peer' });
    let burst = false;

    scene.updatePosture('peer', { sheathed: true });
    run(scene, 0.5);
    scene.updatePosture('peer', undefined);
    scene.showAbility('peer', 'lunge', 'monster:1');
    run(scene, 0.1);
    scene.updatePosture('peer', { sheathed: true });
    for (let tick = 0; tick < 150; tick += 1) {
      scene.tick(TICK);
      burst ||= bursts(scene).length > 0;
    }
    expect(chops(models[2]!)).toHaveLength(1);
    expect(burst).toBe(true);
  });

  it('starts the next chop at its own pace after one held back was cut, whether the cut one is still drawn or let go', () => {
    const { scene, models, chops } = leaping(6);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    // Never told of a leap under way, so the chop is held, until a blow's flinch cuts it.
    scene.showAbility('self', 'lunge', 'monster:1');
    scene.showBlow('monster:1', 'self', true);
    untilFlinched(scene, play, models[0]!);
    const [cut] = chops(models[0]!);
    expect(cut!.action.timeScale).toBeLessThan(1);

    // Again as the cut chop still falls, then once it is let go.
    scene.showAbility('self', 'lunge', 'monster:1');
    run(scene, 2);
    scene.showAbility('self', 'lunge', 'monster:1');
    const [, copy, again] = chops(models[0]!);
    expect(copy?.action).not.toBe(cut!.action);
    expect(copy?.timeScale).toBe(1);
    expect(again?.action).toBe(cut!.action);
    expect(again?.timeScale).toBe(1);
  });

  it('sets a held-back chop back to its own pace as a stall drops its lunge', () => {
    const { scene, models, chops, hide } = leaping(6);

    scene.showAbility('self', 'lunge', 'monster:1');
    run(scene, 0.3);
    const [chop] = chops(models[0]!);
    expect(chop!.action.timeScale).toBeLessThan(1);
    hide(2000);
    scene.tick(TICK);
    expect(chop!.action.timeScale).toBe(1);
  });
});

describe('Rally', () => {
  it('lifts a dreamer at the edge of its wave in a tab drawing slowly, however long the wave takes on the wall clock', () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 21.8, z: 10 });
    scene.tick(0.01);

    // About three frames a second, each a clamped tenth of a second of effects: the wave takes about 2 s.
    scene.showAbility('self', 'rally', undefined);
    let lifted = false;
    for (let tick = 0; tick < 20 && !lifted; tick += 1) {
      scene.tick(0.3);
      lifted = jolt(models[1]!).position.y > 0;
    }
    expect(lifted).toBe(true);
  });

  it('lifts no dreamer it reaches under reduced motion', () => {
    const { scene, models } = combatScene({ reducedMotion: true });
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 13, z: 10 });
    scene.tick(0.01);

    scene.showAbility('self', 'rally', undefined);
    for (let tick = 0; tick < 150; tick += 1) {
      scene.tick(0.01);
      expect(jolt(models[1]!).position.y).toBe(0);
    }
  });
});

describe('Shield Wall', () => {
  const BLOCKS = STRIKE_AT['Melee_Block']!;
  const BRONZE = 0xf0b45c;

  /** The player, a dreamer 3 m off, inside the wall's 4 m, one 5 m off, outside it, and a skeleton north of the player, a frame drawn. */
  function walling(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    place(combat.scene, 'peer-far', { x: 15, z: 10 });
    place(combat.scene, 'monster:1', { x: 10, z: 10.8 });
    combat.scene.tick(0.01);
    return combat;
  }
  const standing = (scene: WorldScene) => visible(wallPanes(scene)).map((mesh) => [mesh.position.x, mesh.position.z]);

  it('sends a bronze wave out as the shield comes up and stands panes round each dreamer it covers as the wave reaches them, turned by the camera, for its rank-1 seconds', () => {
    const { scene } = walling();
    scene.showAbility('self', 'shield-wall', undefined);
    run(scene, BLOCKS - 0.02);
    expect([standing(scene), ringsIn(scene, BRONZE)]).toEqual([[], []]);
    run(scene, 0.1);
    expect(ringsIn(scene, BRONZE)).not.toEqual([]);
    expect(standing(scene)).toEqual([[10, 10]]);
    run(scene, 0.2);
    expect(standing(scene)).toEqual([
      [10, 10],
      [13, 10],
    ]);
    for (const mesh of visible(wallPanes(scene))) expect(mesh.rotation.y).toBeCloseTo(THREE.MathUtils.degToRad(ORTHO_RIG.yawDegrees));
    run(scene, effectSeconds('shield-walled', 1) - 1);
    expect(standing(scene)).toHaveLength(2);
    run(scene, 0.5);
    expect(standing(scene)).toEqual([]);
  });

  it('lands a blow on a dreamer it covers as a hit, flinching them and flashing them as brightly as the share of the harm that reaches them, and flashes the pane facing the blow', () => {
    const { scene, models } = walling();
    const ear = listening(scene);
    scene.showAbility('self', 'shield-wall', undefined);
    scene.showEffects('self', [{ effectId: 'shield-walled', seconds: 6 }]);
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('monster:1', 'self', true);
    untilFlinched(scene, play, models[0]!);

    const flashes = visible(hulls(scene, THREE.FrontSide)).map((mesh) => (mesh.material as THREE.MeshBasicMaterial).opacity);
    expect(flashes).not.toEqual([]);
    for (const opacity of flashes) expect(opacity).toBeCloseTo(effect('shield-walled').damageTaken!, 2);
    const [own] = visible(wallPanes(scene)).filter((mesh) => mesh.position.x === 10);
    expect(uniformOf(own!, 'uHit')).toBe(1);
    // The skeleton stands due north, 35° back round from the pane that faces the camera: the sixth pane is the one nearest it.
    expect(uniformOf(own!, 'uHitPane')).toBe(5);
    expect(heardOf(ear, 'landing').map(({ event }) => event.answer)).toEqual(['hit']);
  });

  it("keeps a Brace's white outline on a Fighter inside the wall beside the panes, and the brace takes a blow on them", () => {
    const { scene, models } = walling();
    scene.showAbility('self', 'brace', undefined);
    scene.showAbility('peer', 'shield-wall', undefined);
    scene.showEffects('self', [
      { effectId: 'braced', seconds: 4 },
      { effectId: 'shield-walled', seconds: 6 },
    ]);
    run(scene, 0.6);
    expect(outlineColors(scene)).toEqual([0xffffff]);
    expect(standing(scene)).toContainEqual([10, 10]);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('monster:1', 'self', true);
    run(scene, BLADE_LANDS + 0.1);
    expect(flinched(play, models[0]!)).toBe(false);
  });

  it('stands its panes whole at once under reduced motion, steady, giving no way to a blow, though they still flash', () => {
    const { scene } = walling({ reducedMotion: true });
    scene.showAbility('self', 'shield-wall', undefined);
    run(scene, BLOCKS + 0.08);
    const [own] = visible(wallPanes(scene));
    expect(uniformOf(own!, 'uRise')).toBe(1);
    const beat = uniformOf(own!, 'uBeat');
    run(scene, 0.5);
    expect(uniformOf(own!, 'uBeat')).toBe(beat);
    scene.showBlow('monster:1', 'self', true);
    run(scene, BLADE_LANDS + 0.02);
    expect([uniformOf(own!, 'uHit') > 0, uniformOf(own!, 'uGive')]).toEqual([true, 0]);
  });
});

describe('the floating combat text', () => {
  /** The player, `self`, a nightmare before them, and another dreamer beside them. */
  function fighting(options: { reducedMotion?: boolean } = {}): WorldScene {
    const { scene } = combatScene(options);
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10.5, z: 10.6 });
    place(scene, 'peer', { x: 11.5, z: 10 });
    scene.tick(0.01);
    return scene;
  }

  /** Each line showing, in the order they rose: whom it hangs over, what it says, and its color. */
  function lines(scene: WorldScene): [string, string, string][] {
    return visible(combatTexts(scene))
      .sort((a, b) => a.born - b.born)
      .map((line) => [line.overId, line.text, line.color]);
  }

  it('shows the miss word over the head of the one missed as the blade lands, fountaining out to one side and down again, fading over its last 0.6 s', () => {
    const scene = fighting();
    scene.showBlow('self', 'monster:1', true);
    run(scene, BLADE_LANDS + 0.05);
    expect(visible(combatTexts(scene))).toEqual([]);

    scene.showBlow('self', 'monster:1', false);
    run(scene, BLADE_LANDS - 0.02);
    expect(visible(combatTexts(scene))).toEqual([]);
    run(scene, 0.03);
    const [line] = visible(combatTexts(scene));
    expect([line!.text, line!.color]).toEqual([t('Miss'), COMBAT_TEXT_COLORS.word]);
    expect(line!.position.y).toBeGreaterThanOrEqual(CHARACTER_SCALE);
    expect(line!.position.y).toBeLessThan(CHARACTER_SCALE + 0.1);
    const start = onScreen(scene, line!);
    run(scene, 1);
    const peak = onScreen(scene, line!);
    expect(peak.y - start.y).toBeGreaterThan(30);
    expect(line!.material.opacity).toBe(1);
    run(scene, 0.8);
    const end = onScreen(scene, line!);
    expect(Math.abs(end.x - start.x)).toBeGreaterThan(35);
    expect(Math.abs(end.x - start.x)).toBeLessThan(70);
    expect(end.y - start.y).toBeGreaterThan(-5);
    expect(end.y - start.y).toBeLessThan(peak.y - start.y);
    expect(line!.material.opacity).toBeGreaterThan(0);
    expect(line!.material.opacity).toBeLessThan(0.3);
    run(scene, 0.15);
    expect(visible(combatTexts(scene))).toEqual([]);
  });

  it("starts clear over the name of a body that shows one, so the target's stays readable, and else at the head", () => {
    const scene = fighting();
    /** How far up the screen the word for a miss starts, in pixels. */
    const startsAt = (): number => {
      scene.showBlow('self', 'monster:1', false);
      run(scene, BLADE_LANDS + 0.01);
      const { y } = onScreen(scene, visible(combatTexts(scene))[0]!);
      run(scene, 2);
      return y;
    };
    const overHead = startsAt();
    scene.showSelection('monster:1', { locked: false, acting: false });
    scene.tick(0.01);
    const { plate } = entityStateOf(scene, 'monster:1').namePlaque!;
    const nameTop = onScreen(scene, plate.localToWorld(new THREE.Vector3(0, plate.geometry.parameters.height / 2, 0))).y;
    expect(nameTop).toBeGreaterThan(overHead);
    expect(startsAt()).toBeGreaterThan(nameTop + COMBAT_TEXT.line / 2 - 1);
  });

  it('holds every line of a stack clear over the name under reduced motion, the first close to it, magnified on a phone as well', () => {
    const scene = fighting({ reducedMotion: true });
    scene.setViewportSize(844, 390);
    scene.applyZoomFactor(PLAYER_ZOOM.minFactor);
    scene.showSelection('monster:1', { locked: false, acting: false });
    scene.tick(0.01);
    const { container, plate } = entityStateOf(scene, 'monster:1').namePlaque!;
    expect(container.scale.y).toBeGreaterThan(1.1);
    for (let blow = 0; blow < 3; blow += 1) scene.showBlow('self', 'monster:1', false);
    run(scene, BLADE_LANDS + 0.05);
    const held = visible(combatTexts(scene)).map((line) => onScreen(scene, line).y);
    expect(new Set(held.map(Math.round)).size).toBe(3);
    const nameTop = onScreen(scene, plate.localToWorld(new THREE.Vector3(0, plate.geometry.parameters.height / 2, 0))).y;
    expect(Math.min(...held)).toBeGreaterThan(nameTop);
    expect(held[0]! - nameTop).toBeLessThan(COMBAT_TEXT.line * container.scale.y);
  });

  it('holds a line under reduced motion in the lowest place none still showing takes, a critical one included, and none under where it starts', () => {
    const scene = fighting({ reducedMotion: true });
    /** How far over the head each line showing stands, in overlay pixels, in the order they rose. */
    const heights = (): number[] =>
      visible(combatTexts(scene))
        .sort((a, b) => a.born - b.born)
        .map((line) => Math.round(line.start.y));
    const miss = (): void => {
      scene.showBlow('self', 'monster:1', false);
      run(scene, BLADE_LANDS + 0.01);
    };
    miss();
    run(scene, 0.8);
    miss();
    expect(heights()).toEqual([0, COMBAT_TEXT.line]);
    run(scene, 0.8);
    miss();
    // The first has gone, and the second still holds the place over it.
    expect(heights()).toEqual([COMBAT_TEXT.line, 0]);
    run(scene, 2);
    // A critical one low over the head, which the two after it stand clear of.
    vi.spyOn(Math, 'random').mockReturnValue(0.15);
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 40, crit: true });
    run(scene, BLADE_LANDS + 0.01);
    miss();
    miss();
    expect(heights()).toEqual([16, 0, 2 * COMBAT_TEXT.line]);
  });

  /** What a line's letters fill on the screen, in overlay pixels, at the size it settles at. */
  function inkOf(scene: WorldScene, line: CombatTextMesh) {
    const { x, y } = onScreen(scene, line);
    const size = line.crit ? COMBAT_TEXT.crit.settle : 1;
    const half = (line.widthPixels * size) / 2;
    const height = line.heightPixels * size;
    return { left: x - half, right: x + half, bottom: y + height * COMBAT_TEXT.letters.foot, top: y + height * COMBAT_TEXT.letters.top };
  }

  /** The pairs of lines that cover each other by more than an eighth of the smaller for over 0.6 s in all, while both are at least half there, until the last is gone. */
  function covering(scene: WorldScene): string[] {
    const STEP = 0.03;
    const seconds = new Map<string, number>();
    while (visible(combatTexts(scene)).length > 0) {
      const shown = visible(combatTexts(scene)).filter((line) => line.material.opacity >= 0.5);
      for (const [index, a] of shown.entries()) {
        for (const b of shown.slice(index + 1)) {
          const [p, q] = [inkOf(scene, a), inkOf(scene, b)];
          const width = Math.max(0, Math.min(p.right, q.right) - Math.max(p.left, q.left));
          const height = Math.max(0, Math.min(p.top, q.top) - Math.max(p.bottom, q.bottom));
          const smaller = Math.min((p.right - p.left) * (p.top - p.bottom), (q.right - q.left) * (q.top - q.bottom));
          const pair = `${a.text} over ${a.overId} and ${b.text} over ${b.overId}`;
          if (width * height > smaller / 8) seconds.set(pair, (seconds.get(pair) ?? 0) + STEP);
        }
      }
      run(scene, STEP, STEP);
    }
    return [...seconds].filter(([, covered]) => covered > 0.6).map(([pair, covered]) => `${pair} for ${covered.toFixed(2)} s`);
  }

  it.each([false, true])('keeps lines clear of each other over two bodies that stand close, whichever way (reduced motion: %s)', (reducedMotion) => {
    const covered: string[] = [];
    for (const random of [0, 0.5, 0.999]) {
      vi.spyOn(Math, 'random').mockReturnValue(random);
      for (let degrees = 0; degrees < 360; degrees += 45) {
        for (const gap of [0, 0.3, 0.6]) {
          const scene = fighting({ reducedMotion });
          const radians = (degrees * Math.PI) / 180;
          place(scene, 'monster:1', { x: 10 + 1.1 * Math.sin(radians), z: 10 + 1.1 * Math.cos(radians) });
          scene.showSelection('monster:1', { locked: false, acting: false });
          scene.showBlow('self', 'monster:1', false);
          run(scene, gap, 0.03);
          scene.showBlow('monster:1', 'self', false, false, undefined, 0, { avoided: 'block' });
          run(scene, BLADE_LANDS + 0.01);
          for (const pair of covering(scene)) covered.push(`${pair}, ${degrees} degrees, ${gap} s, ${random}`);
        }
      }
    }
    expect(covered).toEqual([]);
  });

  it.each([false, true])('keeps lines clear of each other over one body, critical ones among them (reduced motion: %s)', (reducedMotion) => {
    const covered: string[] = [];
    for (const random of [0, 0.5, 0.999]) {
      vi.spyOn(Math, 'random').mockReturnValue(random);
      for (const crits of [[], [0], [1], [2], [0, 1], [0, 1, 2]]) {
        for (const gap of [0.2, 0.3, 0.6]) {
          const scene = fighting({ reducedMotion });
          for (let blow = 0; blow < 3; blow += 1) {
            scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 12 + blow, ...(crits.includes(blow) && { crit: true }) });
            run(scene, gap, 0.03);
          }
          run(scene, Math.max(0, BLADE_LANDS - 3 * gap) + 0.01);
          for (const pair of covering(scene)) covered.push(`${pair}, critical ${crits.join()}, ${gap} s, ${random}`);
        }
      }
    }
    expect(covered).toEqual([]);
  });

  it('throws every line from its own head on one smooth arc, however many show at once', () => {
    const scene = fighting();
    const off: string[] = [];
    const paths = new Map<number, { x: number; y: number }[]>();
    for (let blow = 0; blow < 40; blow += 1) {
      if (blow % 2 === 0 && blow < 20) scene.showBlow('monster:1', 'self', false, false, undefined, 0, { avoided: 'block' });
      run(scene, 0.05, 0.05);
      for (const line of visible(combatTexts(scene))) paths.set(line.renderOrder, [...(paths.get(line.renderOrder) ?? []), onScreen(scene, line)]);
    }
    const head = onScreen(scene, new THREE.Vector3(10, CHARACTER_SCALE, 10));
    expect(paths.size).toBe(10);
    for (const path of paths.values()) {
      if (Math.abs(path[0]!.x - head.x) > 10 || Math.abs(path[0]!.y - head.y) > 10) off.push(`starts at ${path[0]!.x - head.x}, ${path[0]!.y - head.y}`);
      // Steadily to its side, and bent down by the one pull all share.
      const steps = path.slice(1).map((at, index) => ({ x: at.x - path[index]!.x, y: at.y - path[index]!.y }));
      steps.slice(1).forEach((step, index) => {
        if (Math.abs(step.x - steps[index]!.x) > 0.01 || Math.abs(steps[index]!.y - step.y - 2 * COMBAT_TEXT.gravity * 0.05 ** 2) > 0.01)
          off.push(`bends at step ${index}`);
      });
    }
    expect(off).toEqual([]);
  });

  it('spreads critical lines round the head, each at a spot of its own', () => {
    const scene = fighting();
    const { aside, up } = COMBAT_TEXT.crit;
    const spots: [number, number][] = [];
    for (let blow = 0; blow < 40; blow += 1) {
      scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 20 + blow, crit: true });
      run(scene, BLADE_LANDS + 0.01);
      const { start } = visible(combatTexts(scene)).reduce((last, line) => (line.born > last.born ? line : last));
      spots.push([start.x, start.y]);
      run(scene, 2, 0.1);
    }
    expect(spots.filter(([x, y]) => Math.abs(x) > aside || y < up[0] || y > up[1])).toEqual([]);
    const xs = spots.map(([x]) => x);
    expect([Math.min(...xs) < -aside / 2, Math.max(...xs) > aside / 2]).toEqual([true, true]);
  });

  it("shows the player's own harm over whom it landed on, and what they take and are given over themselves, in WoW's colors", () => {
    const scene = fighting();
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 12 });
    scene.showBlow('self', 'monster:1', true, false, 'offHand', 0, { amount: 26, crit: true });
    scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: 11 });
    scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: 6, absorbed: 5 });
    scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: 0, absorbed: 9 });
    scene.showBlow('monster:1', 'self', false, false, undefined, 0, { avoided: 'parry' });
    // Another's blows tell this client nothing of what landed.
    scene.showBlow('peer', 'monster:1', true);
    scene.showBlow('peer', 'monster:1', false);
    scene.showBlow('monster:1', 'peer', true);
    run(scene, 1);
    // The off hand's blow lands last.
    expect(lines(scene)).toEqual([
      ['monster:1', '12', COMBAT_TEXT_COLORS.swing],
      ['self', '−11', COMBAT_TEXT_COLORS.taken],
      ['self', t('%1$@ (%2$@ absorbed)', '−6', '5'), COMBAT_TEXT_COLORS.taken],
      ['self', t('Absorbed'), COMBAT_TEXT_COLORS.word],
      ['self', t('Parry'), COMBAT_TEXT_COLORS.word],
      ['monster:1', '26', COMBAT_TEXT_COLORS.crit],
    ]);
    run(scene, 1);

    scene.showAbility('self', 'cleave', undefined);
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 18 });
    scene.showMend('self', { amount: 22, overheal: 8 });
    scene.showMend('peer', { amount: 5, crit: true });
    scene.showMend('peer');
    scene.showLanded({ targetId: 'self', kind: 'harm', amount: 28 });
    scene.showLanded({ targetId: 'monster:1', kind: 'harm', amount: 14 });
    scene.showLanded({ targetId: 'monster:1', kind: 'harm', amount: 30, crit: true });
    scene.showHealthLow();
    run(scene, 1);
    expect(lines(scene)).toEqual([
      ['self', t('%1$@ (%2$@ overheal)', '+22', '8'), COMBAT_TEXT_COLORS.heal],
      ['peer', '+5', COMBAT_TEXT_COLORS.heal],
      ['self', '−28', COMBAT_TEXT_COLORS.spell],
      ['monster:1', '14', COMBAT_TEXT_COLORS.ability],
      ['monster:1', '30', COMBAT_TEXT_COLORS.crit],
      ['self', t('Health Low'), COMBAT_TEXT_COLORS.taken],
      ['monster:1', '18', COMBAT_TEXT_COLORS.ability],
    ]);
  });

  it('pops a critical line to twice its size, settles it at 1.25 times by 0.2 s, and holds it where it rose', () => {
    const scene = fighting();
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 12 });
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 26, crit: true });
    run(scene, BLADE_LANDS + 0.005, 0.005);
    const [plain] = saying(visible(combatTexts(scene)), '12');
    const [crit] = saying(visible(combatTexts(scene)), '26');
    const height = (line: CombatTextMesh) => line.scale.y / (line.heightPixels * OVERLAY_METERS_PER_PIXEL);
    const where = crit!.position.clone();
    expect(height(crit!)).toBeLessThan(1.2);
    run(scene, 0.045, 0.005);
    expect(height(crit!)).toBeCloseTo(COMBAT_TEXT.crit.peak, 1);
    run(scene, 0.15, 0.005);
    expect(height(crit!)).toBeCloseTo(COMBAT_TEXT.crit.settle, 5);
    run(scene, 1);
    expect(height(crit!)).toBeCloseTo(COMBAT_TEXT.crit.settle, 5);
    expect(height(plain!)).toBeCloseTo(1, 5);
    expect(crit!.position.distanceTo(where)).toBeLessThan(1e-9);
    expect(crit!.renderOrder).toBeGreaterThan(plain!.renderOrder);
  });

  it('sends each line to the side away from the last over the same head', () => {
    const scene = fighting();
    const sides: number[] = [];
    for (let index = 0; index < 3; index += 1) {
      scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: 3 + index });
      run(scene, BLADE_LANDS + 0.3);
    }
    const head = onScreen(scene, new THREE.Vector3(10, CHARACTER_SCALE, 10));
    for (const line of visible(combatTexts(scene)).sort((a, b) => a.born - b.born)) sides.push(Math.sign(onScreen(scene, line).x - head.x));
    expect(sides.map((side, index) => (index === 0 ? 0 : side * sides[index - 1]!))).toEqual([0, -1, -1]);
  });

  it('says Evade rather than Miss over a nightmare that evaded the blow', () => {
    const scene = fighting();
    scene.showBlow('self', 'monster:1', false, true);
    run(scene, BLADE_LANDS + 0.03);
    const shown = visible(combatTexts(scene));
    expect(shown.map((line) => [line.overId, line.text])).toEqual([['monster:1', t('Evade')]]);
  });

  it('draws every line from one plane, each with a canvas and a material of its own cloned from one, and hands out the oldest again past the pool', () => {
    const scene = fighting();
    for (let index = 0; index < COMBAT_TEXT_POOL_SIZE + 4; index += 1) {
      scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: index + 1 });
      run(scene, 0.05);
    }
    run(scene, BLADE_LANDS);
    const all = combatTexts(scene);
    expect(all).toHaveLength(COMBAT_TEXT_POOL_SIZE);
    expect(visible(all)).toHaveLength(COMBAT_TEXT_POOL_SIZE);
    expect(new Set(all.map((line) => line.geometry)).size).toBe(1);
    expect(new Set(all.map((line) => line.material)).size).toBe(COMBAT_TEXT_POOL_SIZE);
    expect(new Set(all.map((line) => line.material.map)).size).toBe(COMBAT_TEXT_POOL_SIZE);
    expect(programVariants(effects(scene), (object) => object instanceof CombatTextMesh).size).toBe(1);
    // The four past the pool took the four oldest.
    expect(new Set(all.map((line) => line.text))).toEqual(new Set(Array.from({ length: COMBAT_TEXT_POOL_SIZE }, (_, index) => `−${index + 5}`)));
  });

  it('draws the line after the walls, inks, frosts, and flashes on the bodies round it, and over anything in front of it', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 9.2 });
    scene.tick(0.01);
    scene.showAbility('self', 'shield-wall', undefined);
    scene.showEffects('self', [{ effectId: 'shield-walled', seconds: 6 }]);
    scene.showEffects('monster:1', [
      { effectId: 'creeping-dark', seconds: 12 },
      { effectId: 'cold-grasp', seconds: 2 },
    ]);
    run(scene, 0.5);
    scene.showBlow('monster:1', 'self', false);
    run(scene, BLADE_LANDS + 0.03);

    const [line] = visible(combatTexts(scene));
    expect(line!.material.depthTest).toBe(false);
    // Every name draws under a drop's.
    expect(line!.renderOrder).toBeGreaterThanOrEqual(LOOT_LABEL_ORDER);
    const lines: THREE.Object3D[] = combatTexts(scene);
    const under = visible([...wallPanes(scene), ...hulls(scene, THREE.FrontSide), ...hulls(scene, THREE.BackSide)]).filter((mesh) => !lines.includes(mesh));
    expect(under.length).toBeGreaterThanOrEqual(3);
    for (const mesh of under) {
      const material = mesh.material as THREE.Material;
      expect([material.transparent, material.depthWrite]).toEqual([true, false]);
      expect(line!.renderOrder).toBeGreaterThan(mesh.renderOrder);
    }
  });

  it('holds each line still over the head under reduced motion, a critical one at its settled size, and only fades it', () => {
    const scene = fighting({ reducedMotion: true });
    scene.showBlow('self', 'monster:1', false);
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 40, crit: true });
    run(scene, BLADE_LANDS + 0.03);
    const [word, crit] = visible(combatTexts(scene));
    const where = word!.position.clone();
    expect(crit!.scale.y / (crit!.heightPixels * OVERLAY_METERS_PER_PIXEL)).toBeCloseTo(COMBAT_TEXT.crit.settle, 5);
    run(scene, 1);
    expect(word!.position.distanceTo(where)).toBeLessThan(1e-9);
    expect(word!.material.opacity).toBe(1);
    run(scene, 0.6);
    expect(word!.position.distanceTo(where)).toBeLessThan(1e-9);
    expect(word!.material.opacity).toBeGreaterThan(0);
    expect(word!.material.opacity).toBeLessThan(1);
  });
});

describe("the Moonstone's light", () => {
  /** A Healer, `self`, beside a dreamer, `peer`, and a nightmare beyond them. */
  function healing(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 12, z: 10 });
    place(combat.scene, 'monster:1', { x: 10, z: 13 });
    combat.scene.tick(0.01);
    return combat;
  }

  it('swells from the feet of a body mended and rises through it, drawn over the bodies, each mend its own, and is gone in about a second', () => {
    const { scene } = healing();
    scene.showMend('peer');
    scene.tick(0.01);
    const first = moonlit(scene);
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(visible(motes(scene))).toHaveLength(1);
    expect((visible(motes(scene))[0]!.material as THREE.Material).depthTest).toBe(false);
    expect(visible(motes(scene))[0]!.position.x).toBe(12);

    scene.showMend('peer');
    scene.tick(0.01);
    expect(moonlit(scene).length).toBe(first.length * 2);
    run(scene, 1.2);
    expect(moonlit(scene)).toEqual([]);
  });

  it('shows no mend arriving while it is stalled', () => {
    const { scene, hide } = healing();
    hide(2000);
    scene.showMend('peer');
    scene.tick(0.01);
    expect(moonlit(scene)).toEqual([]);
  });

  it('draws a gold ring round a body being raised as far round as the raise has gone, at its pace from each snapshot, frame by frame or hidden, and frees it when the raise ends', () => {
    const { scene, hide } = healing();
    const gold = (): THREE.Mesh[] => visible(rings(scene)).filter((ring) => (ringUniforms(ring)!['uColor']!.value as THREE.Color).getHex() === 0xffd27a);
    const arc = (): number => ringUniforms(gold()[0]!)!['uArc']!.value as number;

    scene.showRaising('peer', { progress: 0, seconds: 6 });
    scene.tick(0.01);
    expect(gold()).toHaveLength(1);
    expect(gold()[0]!.position.x).toBe(12);
    // The arc starts on the far side of the body from the camera, which no body lying in the ring or standing by covers, over the faint rest of the ring.
    const ring = gold()[0]!;
    ring.updateWorldMatrix(true, false);
    const start = ring
      .localToWorld(new THREE.Vector3(0, 1, 0))
      .sub(ring.position)
      .setY(0)
      .normalize();
    const toCamera = offsetDirection();
    expect(start.dot(new THREE.Vector3(toCamera.x, 0, toCamera.z).normalize())).toBeCloseTo(-1, 6);
    expect(uniformOf(ring, 'uTrack')).toBeGreaterThan(0);
    run(scene, 2.99);
    expect(arc()).toBeCloseTo(0.5, 2);

    // A second Healer joins: the rest goes at twice the pace, and the ring keeps its mesh.
    scene.showRaising('peer', { progress: 0.5, seconds: 1.5 });
    run(scene, 0.75);
    expect(gold()).toEqual([ring]);
    expect(arc()).toBeCloseTo(0.75, 2);
    // Hidden, it is not dropped as a moment in flight would be, and it is as far round on the return as the raise has gone.
    hide(2000);
    scene.tick(0.01);
    expect(arc()).toBe(1);

    scene.showRaising('peer', undefined);
    scene.tick(0.01);
    expect(gold()).toEqual([]);
  });

  it("holds a raise's ring while a channel holds a Healer's pace back, and never draws it back at the snapshot as the channel ends", () => {
    const { scene, hide } = healing();
    const gold = (): THREE.Mesh[] => visible(rings(scene)).filter((ring) => (ringUniforms(ring)!['uColor']!.value as THREE.Color).getHex() === 0xffd27a);
    const arc = (): number => ringUniforms(gold()[0]!)!['uArc']!.value as number;

    // A lone Healer channeling for 1.5 s of the 6 left.
    scene.showRaising('peer', { progress: 0.25, seconds: 6, pausedSeconds: [1.5] });
    run(scene, 1.4);
    expect(arc()).toBe(0.25);
    run(scene, 1.1);
    expect(arc()).toBeCloseTo(0.25 + 1 / 6, 2);

    // Two, one channeling for a second: one pace until then, two after.
    scene.showRaising('peer', { progress: 0.25, seconds: 2.75, pausedSeconds: [0, 1] });
    run(scene, 1);
    const before = arc();
    expect(before).toBeCloseTo(0.25 + 1 / 6, 2);
    scene.showRaising('peer', { progress: 0.25 + 1 / 6, seconds: 1.75 });
    scene.tick(0.01);
    expect(arc()).toBeGreaterThanOrEqual(before);
    expect(arc()).toBeCloseTo(before, 2);

    // A snapshot that arrives between two ticks counts from its arrival, so the tick after it does not run the ring ahead.
    hide(20);
    scene.showRaising('peer', { progress: 0.5, seconds: 3 });
    scene.tick(0.02);
    expect(arc()).toBeCloseTo(0.5 + (0.5 * 0.02) / 3, 6);

    // A snapshot naming no pause lets go of the pauses the one before named, so the ring runs on at once.
    scene.showRaising('peer', { progress: 0.25, seconds: 6, pausedSeconds: [1.5] });
    scene.showRaising('peer', { progress: 0.25, seconds: 4.5 });
    run(scene, 1);
    expect(arc()).toBeCloseTo(0.25 + 0.75 / 4.5, 2);
  });

  it("fills a raise's ring by the wall clock at five frames a second, though each frame reaches the effects as a tenth of a second", () => {
    const { scene } = healing();
    const gold = (): THREE.Mesh[] => visible(rings(scene)).filter((ring) => (ringUniforms(ring)!['uColor']!.value as THREE.Color).getHex() === 0xffd27a);
    const arc = (): number => ringUniforms(gold()[0]!)!['uArc']!.value as number;

    scene.showRaising('peer', { progress: 0, seconds: 6 });
    for (let frame = 1; frame <= 10; frame += 1) {
      scene.tick(0.2);
      expect(arc()).toBeCloseTo((frame * 0.2) / 6, 5);
    }
  });
});

describe('Deep Mend', () => {
  function channeling(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }

  it("plays the long cast started as far in as puts its push at the channel's end, with a beam to the dreamer and light gathering round them", () => {
    const { scene } = channeling();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    const cast = (play.mock.contexts as THREE.AnimationAction[]).find((action) => action.getClip() === LONG_CAST);
    expect(cast?.time).toBeCloseTo(2.5 * STRIKE_AT['Ranged_Magic_Spellcasting_Long']! - 1.5, 6);
    scene.tick(0.01);
    expect(visible(beams(scene))).toHaveLength(1);
    expect((visible(beams(scene))[0]!.material as THREE.Material).depthTest).toBe(false);
    const stream = visible(motes(scene));
    expect(stream).toHaveLength(1);
    expect(stream[0]!.position.x).toBe(13);

    // It holds for as long as the channel runs, and a little past it with no landing.
    run(scene, 1.4);
    expect(visible(beams(scene))).toHaveLength(1);
    run(scene, 0.7);
    expect(visible(beams(scene))).toEqual([]);
    expect(visible(motes(scene))).toEqual([]);
  });

  it('bursts on the dreamer as it lands, lifting them, while its beam fades out', () => {
    const { scene, models } = channeling();
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    run(scene, 1.5);
    const before = moonlit(scene).length;

    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'done' });
    scene.tick(0.01);
    expect(moonlit(scene).length).toBeGreaterThan(before);
    let lifted = false;
    for (let tick = 0; tick < 30; tick += 1) {
      scene.tick(0.01);
      lifted ||= jolt(models[1]!).position.y > 0;
    }
    expect(lifted).toBe(true);
    expect(visible(beams(scene))).toEqual([]);
  });

  it('gathers round the Healer with no beam on themselves, and lifts no one under reduced motion', () => {
    const { scene, models } = channeling({ reducedMotion: true });
    scene.showAbility('self', 'deep-mend', undefined, { phase: 'start', seconds: 1.5 });
    scene.tick(0.01);
    expect(visible(beams(scene))).toEqual([]);
    expect(visible(motes(scene))[0]!.position.x).toBe(10);
    run(scene, 1.5);
    scene.showAbility('self', 'deep-mend', undefined, { phase: 'done' });
    for (let tick = 0; tick < 30; tick += 1) {
      scene.tick(0.01);
      expect(jolt(models[0]!).position.y).toBe(0);
    }
  });

  it("breaks off: the beam fades, the cast gives way to the Healer's pose, and nothing bursts", () => {
    const { scene, models } = channeling();
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');

    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'broken' });
    run(scene, 0.3);
    expect(visible(beams(scene))).toEqual([]);
    expect(moonlit(scene)).toEqual([]);
    const started = (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[0]).map((action) => action.getClip().name);
    expect(started).toEqual(['Idle']);
  });

  it('shows one learned of under way for the seconds it has left', () => {
    const { scene } = channeling();
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'channel', seconds: 0.4 });
    scene.tick(0.01);
    expect(visible(beams(scene))).toHaveLength(1);
    run(scene, 1);
    expect(visible(beams(scene))).toEqual([]);
  });

  it('starts nothing while stalled, and ends one that landed while hidden with no burst on the return', () => {
    const { scene, hide } = channeling();
    hide(2000);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    scene.tick(0.01);
    expect(visible(beams(scene))).toEqual([]);

    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    scene.tick(0.01);
    expect(visible(beams(scene))).toHaveLength(1);
    hide(1600);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'done' });
    scene.tick(0.01);
    expect(visible(beams(scene))).toEqual([]);
    expect(moonlit(scene)).toEqual([]);
  });
});

describe('Renewal', () => {
  function renewing() {
    const combat = combatScene();
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }
  const at = (scene: WorldScene, x: number): number => visible(motes(scene)).filter((mesh) => mesh.position.x === x).length;

  it('blooms on the dreamer as the hand reaches out, and pulses there once a second for its rank-1 seconds where the server tells nothing', () => {
    const { scene } = renewing();
    scene.showAbility('self', 'renewal', 'peer');
    run(scene, STRIKE_AT['Ranged_Magic_Shoot']! - 0.02);
    expect(at(scene, 13)).toBe(0);
    run(scene, 0.05);
    expect(at(scene, 13)).toBeGreaterThan(0);
    run(scene, 9);
    expect(at(scene, 13)).toBeGreaterThan(0);
    run(scene, 3);
    expect(at(scene, 13)).toBe(0);
  });

  it('pulses for as long as the server says, and stops when it says the effect ended', () => {
    const { scene } = renewing();
    scene.showAbility('self', 'renewal', 'peer');
    scene.showEffects('peer', [{ effectId: 'renewing', seconds: 2 }]);
    run(scene, 4);
    expect(at(scene, 13)).toBe(0);

    scene.showAbility('self', 'renewal', 'peer');
    run(scene, 2);
    scene.showEffects('peer', []);
    run(scene, 2);
    expect(at(scene, 13)).toBe(0);
  });

  it('sends no pulse a stall skipped on its return', () => {
    const { scene, hide } = renewing();
    scene.showAbility('self', 'renewal', 'peer');
    run(scene, 1.5);
    hide(3000);
    scene.tick(0.01);
    expect(at(scene, 13)).toBeLessThanOrEqual(1);
  });
});

describe('Radiance', () => {
  it('lifts each dreamer its wave reaches, and none beyond it or under reduced motion', () => {
    for (const reducedMotion of [false, true]) {
      const { scene, models } = combatScene({ reducedMotion });
      place(scene, 'self', { x: 10, z: 10 });
      place(scene, 'peer', { x: 14.5, z: 10 });
      place(scene, 'far', { x: 10, z: 15.5 });
      scene.tick(0.01);

      scene.showAbility('self', 'radiance', undefined);
      let near = false;
      for (let tick = 0; tick < 150; tick += 1) {
        scene.tick(0.01);
        near ||= jolt(models[1]!).position.y > 0;
        expect(jolt(models[2]!).position.y).toBe(0);
      }
      expect(near).toBe(!reducedMotion);
    }
  });
});

describe('Pool of Light', () => {
  /** The Moonstone's rings as wide as the pool reaches. */
  const pools = (scene: WorldScene): THREE.Mesh[] =>
    ringsIn(scene, MOONLIGHT).filter((ring) => Math.abs((ringUniforms(ring)!['uRadius']!.value as number) - PATHS.poolOfLight.meters) < 1e-6);
  const pool = { id: 'pool-1', x: 12, z: 10, radius: PATHS.poolOfLight.meters, seconds: PATHS.poolOfLight.seconds };

  it('lies where the server says for its seconds left, as a ring as wide as it reaches, and a Shared Light alone draws none', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 12, z: 10 });
    scene.tick(0.01);
    scene.showAbility('self', 'shared-light', 'peer');
    run(scene, 2);
    expect(pools(scene)).toEqual([]);

    scene.showPoolOfLight(pool);
    run(scene, 2);
    place(scene, 'peer', { x: 14, z: 10 });
    run(scene, 2.5);
    expect(pools(scene).map((ring) => [ring.position.x, ring.position.z])).toEqual([[12, 10]]);
    run(scene, 1.6);
    expect(pools(scene)).toEqual([]);
  });

  it('is drawn once when told again, and gone at once when told with no seconds left', () => {
    const { scene } = combatScene({ reducedMotion: true });
    scene.tick(0.01);
    scene.showPoolOfLight(pool);
    run(scene, 1);
    scene.showPoolOfLight({ ...pool, seconds: 5 });
    run(scene, 1);
    expect(pools(scene)).toHaveLength(1);
    scene.showPoolOfLight({ ...pool, seconds: 0 });
    run(scene, 0.1);
    expect(pools(scene)).toEqual([]);
  });
});

describe('Shared Light', () => {
  const RELEASE = SHARED_LIGHT_CAST.duration * STRIKE_AT[SHARED_LIGHT_CAST.name]!;

  /** A Healer, `self`, holding a hand's bones, and `peer` 2 m east to cast on, with `carol` 3 m past them and `far` 7 m from them. */
  function casting(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene({ ...options, hand: () => new THREE.Group() });
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 12, z: 10 });
    place(combat.scene, 'carol', { x: 15, z: 10 });
    place(combat.scene, 'far', { x: 12, z: 17 });
    combat.scene.tick(0.01);
    return { ...combat, ear: listening(combat.scene) };
  }

  it("sends an orb from the Healer's off hand at the release, drawn over the bodies, which flies to whom it lands on and lands there as a mend's light", () => {
    const { scene, models } = casting();
    scene.showAbility('self', 'shared-light', 'peer');
    run(scene, RELEASE - 0.02);
    expect(visible(orbs(scene))).toEqual([]);
    run(scene, 0.03);
    const [orb] = visible(orbs(scene));
    expect((orb!.material as THREE.Material).depthTest).toBe(false);
    const hand = models[0]!.getObjectByName('handslotl')!.getWorldPosition(new THREE.Vector3());
    expect((ringUniforms(orb!)!['uFrom']!.value as THREE.Vector3).distanceTo(hand)).toBeLessThan(1e-6);
    let flown = 0;
    while (lightsAt(scene, 12, 10) === 0) {
      expect(flown).toBeLessThan(1);
      scene.tick(0.01);
      flown += 0.01;
    }
    expect(flown).toBeGreaterThan(0.1);
  });

  it('runs an orb on from whom it lands on to each other dreamer whose mend comes with the cast, their light and sound waiting for it, and shows any other mend at once', () => {
    const { scene, ear, hide } = casting();
    scene.showAbility('self', 'shared-light', 'peer');
    // Mended with the cast, carol joins it. Beyond its reach, or the one it lands on, a mend is none of its own.
    for (const id of ['carol', 'far', 'peer']) scene.showMend(id);
    scene.tick(0.01);
    expect(mendsHeard(ear)).toEqual(['far', 'peer']);
    expect([lightsAt(scene, 15, 10), lightsAt(scene, 12, 17), lightsAt(scene, 12, 10)]).toEqual([0, 1, 1]);
    // A mend a moment later, as another Healer's touch, is none of its own either, however long the frame.
    hide(200);
    scene.showMend('self');
    scene.tick(0.01);
    expect(mendsHeard(ear)).toEqual(['far', 'peer', 'self']);

    let elapsed = 0;
    let landedAt: number | undefined;
    let ranOnFrom: THREE.Vector3 | undefined;
    while (!mendsHeard(ear).includes('carol')) {
      expect(elapsed).toBeLessThan(2);
      scene.tick(0.01);
      elapsed += 0.01;
      if (landedAt === undefined && lightsAt(scene, 12, 10) === 2) landedAt = elapsed;
      if (landedAt !== undefined) ranOnFrom ??= (ringUniforms(visible(orbs(scene)).at(-1)!)!['uFrom']!.value as THREE.Vector3).clone();
      if (lightsAt(scene, 15, 10) > 0) expect(mendsHeard(ear)).toContain('carol');
    }
    expect(lightsAt(scene, 15, 10)).toBe(1);
    expect([ranOnFrom!.x, ranOnFrom!.z]).toEqual([12, 10]);
    expect(elapsed - landedAt!).toBeGreaterThan(0.25);
    expect(mendsHeard(ear)).toEqual(['far', 'peer', 'self', 'carol']);
  });

  it('flies no orb under reduced motion: the light of whom it lands on and of each other it mends shows at the release', () => {
    const { scene, ear } = casting({ reducedMotion: true });
    scene.showAbility('self', 'shared-light', 'peer');
    scene.showMend('carol');
    run(scene, RELEASE - 0.02);
    expect([lightsAt(scene, 12, 10), lightsAt(scene, 15, 10)]).toEqual([0, 0]);
    run(scene, 0.03);
    expect([lightsAt(scene, 12, 10), lightsAt(scene, 15, 10)]).toEqual([1, 1]);
    expect(mendsHeard(ear)).toEqual(['carol']);
    run(scene, 1);
    expect(visible(orbs(scene))).toEqual([]);
  });

  it('starts nothing while stalled, and drops an orb in flight and the mends it carries when the tab is hidden', () => {
    const { scene, hide } = casting();
    hide(2000);
    scene.showAbility('self', 'shared-light', 'peer');
    scene.showMend('carol');
    run(scene, 1.5);
    expect(visible(orbs(scene))).toEqual([]);
    expect(moonlit(scene)).toEqual([]);

    scene.showAbility('self', 'shared-light', 'peer');
    scene.showMend('carol');
    run(scene, RELEASE + 0.05);
    expect(visible(orbs(scene))).toHaveLength(1);
    hide(2000);
    run(scene, 1.5);
    expect(visible(orbs(scene))).toEqual([]);
    expect([lightsAt(scene, 12, 10), lightsAt(scene, 15, 10)]).toEqual([0, 0]);
  });
});

describe("a Moonblade's moonlight", () => {
  /** A Moonblade, `self`, holding a hand's bones and facing a Ghost in reach to the south, with `peer` 4 m east, `carol` 6 m west, and `far` 11.5 m south. */
  function moonblade(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene({ ...options, hand: () => new THREE.Group() });
    place(combat.scene, 'self', { x: 10, z: 10 }, { facing: 0 });
    place(combat.scene, 'monster:1', { x: 10, z: 10.8 });
    place(combat.scene, 'peer', { x: 14, z: 10 });
    place(combat.scene, 'carol', { x: 4, z: 10 });
    place(combat.scene, 'far', { x: 10, z: 21.5 });
    combat.scene.tick(0.01);
    const stone = combat.models[0]!.getObjectByName('handslotl')!.getWorldPosition(new THREE.Vector3());
    return { ...combat, stone, ear: listening(combat.scene), play: vi.spyOn(THREE.AnimationAction.prototype, 'play') };
  }

  const fromOf = (orb: THREE.Mesh): THREE.Vector3 => ringUniforms(orb)!['uFrom']!.value as THREE.Vector3;
  const aimOf = (orb: THREE.Mesh): THREE.Vector3 => ringUniforms(orb)!['uTo']!.value as THREE.Vector3;
  /** The Ghost's chest, where the motes lift off. */
  const GHOST_CHEST = new THREE.Vector3(10, 0.64, 10.8);
  /** The motes in flight from the Ghost into the Moonstone. */
  const drawnIn = (scene: WorldScene): THREE.Mesh[] => visible(orbs(scene)).filter((orb) => fromOf(orb).distanceTo(GHOST_CHEST) < 0.5);
  /** The orbs flying from the Moonstone to the chest of the dreamer at the point. */
  const sentTo = (scene: WorldScene, stone: THREE.Vector3, x: number, z: number): THREE.Mesh[] =>
    visible(orbs(scene)).filter((orb) => fromOf(orb).distanceTo(stone) < 1e-6 && aimOf(orb).distanceTo(new THREE.Vector3(x, 0.64, z)) < 1e-6);
  const crescents = (scene: WorldScene): THREE.Mesh[] => visible(arcs(scene)).filter((arc) => ringUniforms(arc)!['uThick'] !== undefined);

  /**
   * Runs the scene until the light shows at the point, answering how long that took, the most motes
   * seen drawn in and orbs seen sent there meanwhile, and how large the first orb sent there set out.
   */
  function untilLit(scene: WorldScene, stone: THREE.Vector3, x: number, z: number): { seconds: number; motes: number; sent: number; size?: number } {
    const seen: { seconds: number; motes: number; sent: number; size?: number } = { seconds: 0, motes: 0, sent: 0 };
    while (lightsAt(scene, x, z) === 0) {
      expect(seen.seconds).toBeLessThan(2);
      scene.tick(0.01);
      seen.seconds += 0.01;
      seen.motes = Math.max(seen.motes, drawnIn(scene).length);
      const sent = sentTo(scene, stone, x, z);
      seen.sent = Math.max(seen.sent, sent.length);
      if (sent[0] !== undefined) seen.size ??= ringUniforms(sent[0])!['uSize']!.value as number;
    }
    return seen;
  }

  it("draws Moonstrike as a crescent of moonlight in place of the swing's arc, the Moonstone glinting through the wind-up, and lands its blow in moonlight as the blade does", () => {
    const { scene, models, play, stone } = moonblade();
    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', true);
    run(scene, BLADE_LANDS / 2);
    const [glint] = visible(orbs(scene));
    expect([fromOf(glint!).distanceTo(stone), aimOf(glint!).distanceTo(stone)]).toEqual([0, 0]);
    expect(crescents(scene)).toEqual([]);
    untilFlinched(scene, play, models[1]!);
    expect(visible(arcs(scene))).toEqual(crescents(scene));
    expect(crescents(scene)).toHaveLength(1);
    expect(swings(play, models[0]!)).toBe(1);
    expect(visible(sparks(scene)).map((spark) => (ringUniforms(spark)!['uColor']!.value as THREE.Color).getHex())).toEqual([MOONLIGHT]);
    expect(visible(hulls(scene, THREE.FrontSide)).map((hull) => (hull.material as THREE.MeshBasicMaterial).color.getHex())).toEqual([MOONLIGHT]);
  });

  it('draws motes out of the nightmare into the Moonstone as the blow lands, then sends an orb from it to whom the blow mended, its light and sound waiting for it', () => {
    const { scene, ear, stone } = moonblade();
    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', true);
    scene.showMend('peer');
    expect(mendsHeard(ear)).toEqual([]);
    run(scene, BLADE_LANDS + 0.01);
    expect(drawnIn(scene).length).toBeGreaterThan(0);
    expect(sentTo(scene, stone, 14, 10)).toEqual([]);

    const seen = untilLit(scene, stone, 14, 10);
    expect([seen.motes, seen.sent, seen.size]).toEqual([8, 1, 0.18]);
    expect(seen.seconds).toBeGreaterThan(0.4);
    expect(mendsHeard(ear)).toEqual(['peer']);
  });

  it("shows the light at once on the Moonblade it mends, and a miss draws Moonstrike's crescent and the miss word, nothing drawn in and no mend joined", () => {
    const { scene, ear, stone } = moonblade();
    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', true);
    scene.showMend('self');
    const seen = untilLit(scene, stone, 10, 10);
    expect([seen.motes, sentTo(scene, stone, 10, 10)]).toEqual([8, []]);
    expect(mendsHeard(ear)).toEqual(['self']);
    run(scene, 2);

    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', false);
    scene.showMend('peer');
    expect(mendsHeard(ear)).toEqual(['self', 'peer']);
    run(scene, BLADE_LANDS + 0.01);
    expect(crescents(scene)).toHaveLength(1);
    expect(visible(saying(combatTexts(scene), t('Miss')))).toHaveLength(1);
    run(scene, 1);
    expect(visible(orbs(scene))).toEqual([]);
  });

  it("draws Moonlit Edge smaller on the player's own swing that lands, an orb to each it mends up to as many as it may, and shows any mend past them, or of someone beyond its reach as drawn, at once", () => {
    const { scene, ear, stone } = moonblade();
    scene.showBlow('self', 'monster:1', true, false, undefined, 2);
    for (const id of ['far', 'peer', 'carol', 'self']) scene.showMend(id);
    expect(mendsHeard(ear)).toEqual(['far', 'self']);
    run(scene, BLADE_LANDS + 0.01);
    expect([visible(arcs(scene)).length, crescents(scene)]).toEqual([1, []]);

    const peer = untilLit(scene, stone, 14, 10);
    expect([peer.motes, peer.sent, peer.size]).toEqual([3, 1, 0.1]);
    untilLit(scene, stone, 4, 10);
    expect(mendsHeard(ear)).toEqual(['far', 'self', 'peer', 'carol']);
  });

  it("joins no mend to a swing that missed, to another dreamer's swing, whose Moonlit Edge this client cannot know, or after the next frame, which another's mend came in", () => {
    const { scene, ear } = moonblade();
    scene.showBlow('self', 'monster:1', false, false, undefined, 2);
    scene.showMend('peer');
    scene.showBlow('peer', 'monster:1', true);
    scene.showMend('carol');
    expect(mendsHeard(ear)).toEqual(['peer', 'carol']);
    scene.showBlow('self', 'monster:1', true, false, undefined, 2);
    scene.tick(0.01);
    scene.showMend('peer');
    expect(mendsHeard(ear)).toEqual(['peer', 'carol', 'peer']);
    run(scene, 1.5);
    expect(drawnIn(scene)).toEqual([]);
  });

  it('draws nothing in and flies no orb under reduced motion: the light shows as the blow lands', () => {
    const { scene, ear } = moonblade({ reducedMotion: true });
    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', true);
    scene.showMend('peer');
    run(scene, BLADE_LANDS - 0.02);
    expect([visible(orbs(scene)), lightsAt(scene, 14, 10)]).toEqual([[], 0]);
    run(scene, 0.03);
    expect([visible(orbs(scene)), lightsAt(scene, 14, 10), mendsHeard(ear)]).toEqual([[], 1, ['peer']]);
    expect(crescents(scene)).toHaveLength(1);
  });

  it('drops the light drawn in and the mend it carries when the tab is hidden', () => {
    const { scene, ear, hide } = moonblade();
    scene.showAbility('self', 'moonstrike', 'monster:1');
    scene.showBlow('self', 'monster:1', true);
    scene.showMend('peer');
    run(scene, BLADE_LANDS + 0.05);
    expect(drawnIn(scene).length).toBeGreaterThan(0);
    hide(2000);
    run(scene, 1.5);
    expect([visible(orbs(scene)), lightsAt(scene, 14, 10), mendsHeard(ear)]).toEqual([[], 0, []]);
  });
});

describe('Calm', () => {
  it("outlines the Healer in a cool line from the cast's moment for its rank-1 seconds, apart from a Brace's white", () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlined = () => visible(hulls(scene, THREE.BackSide)).map((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex());

    scene.showAbility('self', 'calm', undefined);
    scene.showAbility('peer', 'brace', undefined);
    run(scene, STRIKE_AT['Ranged_Magic_Spellcasting']! - 0.05);
    expect(outlined()).toEqual([0xffffff]);
    run(scene, 0.5);
    expect(outlined().sort()).toEqual([0x9fd8ff, 0xffffff]);
    // It holds from its use, as the server's effect does, not from the cast's moment.
    run(scene, effectSeconds('calmed', 1) - 1.2);
    expect(outlined()).toContain(0x9fd8ff);
    run(scene, 0.4);
    expect(outlined()).not.toContain(0x9fd8ff);
  });
});

describe('Ward', () => {
  function warding() {
    const combat = combatScene();
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    place(combat.scene, 'monster:1', { x: 13, z: 10.8 });
    combat.scene.tick(0.01);
    return combat;
  }

  it('forms a shell round whom it lands on as the hand reaches out, drawn over the bodies, for its rank-1 seconds where the server tells nothing', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, STRIKE_AT['Ranged_Magic_Shoot']! - 0.02);
    expect(visible(shells(scene))).toEqual([]);
    run(scene, 0.05);
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(shown[0]!.position.x).toBe(13);
    expect((shown[0]!.material as THREE.Material).depthTest).toBe(false);
    run(scene, effectSeconds('warded', 1) - 0.6);
    expect(visible(shells(scene))).toHaveLength(1);
    run(scene, 0.6);
    expect(visible(shells(scene))).toEqual([]);
  });

  it('takes the shell away with the body it was round as that body leaves', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    expect(visible(shells(scene))).toHaveLength(1);

    scene.removeEntity('peer');
    expect(visible(shells(scene))).toEqual([]);
  });

  it('takes a landed blow in the body’s place: the shell flashes and loses facets, and the body neither flinches nor staggers', () => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('monster:1', 'peer', true);
    let flashed = false;
    for (let tick = 0; tick < 100; tick += 1) {
      scene.tick(0.01);
      flashed ||= uniformOf(visible(shells(scene))[0]!, 'uFlash') > 0;
      expect(jolt(models[1]!).position.x).toBe(0);
    }
    expect(flashed).toBe(true);
    expect(flinched(play, models[1]!)).toBe(false);
    expect(uniformOf(visible(shells(scene))[0]!, 'uCrack')).toBeGreaterThan(0);
  });

  it('shatters when the server ends it well before its time, and is gone half a second later', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 0.5);
    scene.showEffects('self', []);
    scene.tick(0.1);
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(uniformOf(shown[0]!, 'uBurst')).toBeGreaterThan(0);
    run(scene, 0.5);
    expect(visible(shells(scene))).toEqual([]);
  });

  it('shatters as the blow that spent it lands, cracking it a last time, rather than when the server ends it with that blow', () => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const shell = visible(shells(scene))[0]!;
    const cracked = uniformOf(shell, 'uCrack');
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    for (let elapsed = 0; !flinched(play, models[1]!); elapsed += 0.01) {
      expect(elapsed).toBeLessThan(2);
      expect(uniformOf(shell, 'uBurst')).toBe(0);
      scene.tick(0.01);
    }
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([shell]);
    expect(uniformOf(shell, 'uBurst')).toBeGreaterThan(0);
    expect(uniformOf(shell, 'uFlash')).toBeGreaterThan(0);
    expect(uniformOf(shell, 'uCrack')).toBeGreaterThan(cracked);
    run(scene, 0.5);
    expect(visible(shells(scene))).toEqual([]);
  });

  it('lets a ward two blows on their way spent take the first and shatter as the last lands on the body', () => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const shell = visible(shells(scene))[0]!;
    // The server took the first whole and the second spent it, in one step.
    scene.showBlow('monster:1', 'peer', true);
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    for (let elapsed = 0; !flinched(play, models[1]!); elapsed += 0.01) {
      expect(elapsed).toBeLessThan(2);
      scene.tick(0.01);
    }
    const flinches = (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[1] && action.getClip().name === 'Hit_A');
    expect(flinches).toHaveLength(1);
    scene.tick(0.01);
    expect(uniformOf(shell, 'uBurst')).toBeGreaterThan(0);
  });

  it('holds a ward the blow on its way spent, and its shatter, through every later frame of effects until the shatter ends it', () => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const shell = visible(shells(scene))[0]!;
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    scene.showEffects('peer', [{ effectId: 'renewing', seconds: 10 }]);
    for (let elapsed = 0; !flinched(play, models[1]!); elapsed += 0.01) {
      expect(elapsed).toBeLessThan(2);
      expect(visible(shells(scene))).toEqual([shell]);
      scene.tick(0.01);
    }
    scene.tick(0.01);
    expect(uniformOf(shell, 'uBurst')).toBeGreaterThan(0);
    run(scene, 0.3);
    const bursting = uniformOf(shell, 'uBurst');
    scene.showEffects('peer', []);
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([shell]);
    expect(uniformOf(shell, 'uBurst')).toBeGreaterThan(bursting);
    run(scene, 0.2);
    expect(visible(shells(scene))).toEqual([]);
  });

  it.each<[string, boolean]>([
    ['named again by an effects frame', false],
    ['cast again, its ability frame first', true],
  ])('lets the blow that spent a ward %s before it lands shatter the old shell and land on the body, then forms the new shell', (_label, cast) => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const shell = visible(shells(scene))[0]!;
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    if (cast) scene.showAbility('self', 'ward', 'peer');
    scene.showEffects('peer', [{ effectId: 'warded', seconds: 12 }]);
    // The body flinches: the blow lands on it, as the server landed its harm, not on the new ward.
    for (let elapsed = 0; !flinched(play, models[1]!); elapsed += 0.01) {
      expect(elapsed).toBeLessThan(2);
      expect(visible(shells(scene))).toEqual([shell]);
      scene.tick(0.01);
    }
    scene.tick(0.01);
    expect(uniformOf(shell, 'uBurst')).toBeGreaterThan(0);
    for (let elapsed = 0; elapsed < 1; elapsed += 0.01) {
      scene.tick(0.01);
      expect(visible(shells(scene)).length).toBeLessThanOrEqual(1);
    }
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(uniformOf(shown[0]!, 'uBurst')).toBe(0);
    expect(uniformOf(shown[0]!, 'uCrack')).toBe(0);
  });

  it.each<[string, boolean]>([
    ['spent by a blow', true],
    ['ended with no blow on its way', false],
  ])('lets a ward named again over one %s take the next blow while the old shell flies apart, and forms its shell cracked by it', (_label, spending) => {
    const { scene, models } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    if (spending) scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    scene.showEffects('peer', [{ effectId: 'warded', seconds: 12 }]);
    if (spending) {
      for (let elapsed = 0; !flinched(play, models[1]!); elapsed += 0.01) {
        expect(elapsed).toBeLessThan(2);
        scene.tick(0.01);
      }
      play.mockClear();
    }
    // The old shell is still flying apart as the next blow lands, which the ward put on anew takes.
    scene.showBlow('monster:1', 'peer', true);
    for (let elapsed = 0; elapsed < 1; elapsed += 0.01) {
      scene.tick(0.01);
      expect(flinched(play, models[1]!)).toBe(false);
    }
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(uniformOf(shown[0]!, 'uBurst')).toBe(0);
    expect(uniformOf(shown[0]!, 'uCrack')).toBeGreaterThan(0);
  });

  it('forms a new shell for a ward the server names again while the last one shatters', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 0.5);
    scene.showEffects('self', []);
    scene.tick(0.1);
    expect(uniformOf(visible(shells(scene))[0]!, 'uBurst')).toBeGreaterThan(0);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 1);
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(uniformOf(shown[0]!, 'uBurst')).toBe(0);
  });

  it('lets the shell of a ward put on again while it shatters fly apart until the new shell forms', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 0.5);
    scene.showEffects('self', []);
    scene.tick(0.1);
    const shattering = visible(shells(scene))[0]!;
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    const bursting = uniformOf(shattering, 'uBurst');
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([shattering]);
    expect(uniformOf(shattering, 'uBurst')).toBeGreaterThan(bursting);
    for (let elapsed = 0; elapsed < 1; elapsed += 0.01) {
      scene.tick(0.01);
      expect(visible(shells(scene))).toHaveLength(1);
    }
    expect(uniformOf(visible(shells(scene))[0]!, 'uBurst')).toBe(0);
  });

  it('lets the shell of a ward an effects frame alone names again while it shatters fly apart, then forms the new shell', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 0.5);
    scene.showEffects('self', []);
    scene.tick(0.1);
    const shattering = visible(shells(scene))[0]!;
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    const bursting = uniformOf(shattering, 'uBurst');
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([shattering]);
    expect(uniformOf(shattering, 'uBurst')).toBeGreaterThan(bursting);
    for (let elapsed = 0; elapsed < 1; elapsed += 0.01) {
      scene.tick(0.01);
      expect(visible(shells(scene))).toHaveLength(1);
    }
    expect(uniformOf(visible(shells(scene))[0]!, 'uBurst')).toBe(0);
  });

  it('fades a ward the server ends as its time runs out, with no shatter', () => {
    const { scene } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 2 }]);
    run(scene, 1.9);
    const shell = visible(shells(scene))[0]!;
    scene.showEffects('self', []);
    for (let elapsed = 0; shell.visible; elapsed += 0.01) {
      expect(elapsed).toBeLessThan(2);
      expect(uniformOf(shell, 'uBurst')).toBe(0);
      scene.tick(0.01);
    }
  });

  it('drops the shatter of a ward spent by a blow a hidden tab dropped: the shell is gone on its return, and the body never flinches', () => {
    const { scene, models, hide } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    scene.tick(0.01);
    hide(2000);
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([]);
    run(scene, 1);
    expect(flinched(play, models[1]!)).toBe(false);
  });

  it('forms the shell of a ward named again over one a blow a hidden tab dropped had spent, once the old one has flown apart', () => {
    const { scene, hide } = warding();
    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    const old = visible(shells(scene))[0]!;
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    scene.showEffects('peer', [{ effectId: 'warded', seconds: 12 }]);
    scene.tick(0.01);
    hide(2000);
    scene.tick(0.01);
    scene.tick(0.05);
    expect(uniformOf(old, 'uBurst')).toBeGreaterThan(0);
    run(scene, 1);
    const shown = visible(shells(scene));
    expect(shown).toHaveLength(1);
    expect(uniformOf(shown[0]!, 'uBurst')).toBe(0);
  });

  it('keeps a shell the server told of through a hidden tab for the seconds it has left', () => {
    const { scene, hide } = warding();
    scene.showAbility('self', 'ward', undefined);
    scene.showEffects('self', [{ effectId: 'warded', seconds: 12 }]);
    run(scene, 0.5);
    hide(5000);
    scene.tick(0.01);
    expect(visible(shells(scene))).toHaveLength(1);
    hide(8000);
    scene.tick(0.01);
    expect(visible(shells(scene))).toEqual([]);
  });
});

describe('Dream-Bolt', () => {
  /** The seconds from the bolt's use until the nightmare `meters` east of the Mystic flinches, ticked by `step`. */
  function flight(meters: number, step = 0.01, options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'monster:1', { x: 10 + meters, z: 10 });
    combat.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    combat.scene.showAbility('self', 'dream-bolt', 'monster:1');
    let elapsed = 0;
    let flew = false;
    while (!flinched(play, combat.models[1]!)) {
      expect(elapsed).toBeLessThan(3);
      combat.scene.tick(step);
      elapsed += step;
      flew ||= visible(bolts(combat.scene)).length > 0;
    }
    play.mockRestore();
    return { ...combat, elapsed, flew };
  }

  it('flies from the hand as the cast pushes out, drawn over the bodies, and bursts on the nightmare as the server lands its harm, later the further it flies', () => {
    const near = flight(2);
    const far = flight(8);
    expect(near.flew && far.flew).toBe(true);
    expect((bolts(near.scene)[0]!.material as THREE.Material).depthTest).toBe(false);
    expect(near.elapsed).toBeGreaterThan(STRIKE_AT['Ranged_Magic_Shoot']!);
    expect(near.elapsed).toBeCloseTo(boltFlightSeconds(2), 1);
    expect(far.elapsed).toBeCloseTo(boltFlightSeconds(8), 1);
  });

  it('bursts as harm rather than as a heal: no light rises, a ring snaps in, a crack splits its chest for a quarter second, and violet shards fly off and fall', () => {
    const { scene } = flight(6);
    expect(visible(motes(scene))).toEqual([]);
    expect(visible(cracks(scene))).toHaveLength(1);
    const shards = visible(sparks(scene));
    expect(shards).toHaveLength(3);
    for (const shard of shards) {
      expect((ringUniforms(shard)!['uColor']!.value as THREE.Color).getHex()).toBe(0xa13cff);
      expect(uniformOf(shard, 'uFall')).toBeGreaterThan(0);
    }
    const [ring] = visible(rings(scene)).filter((mesh) => (ringUniforms(mesh)!['uColor']!.value as THREE.Color).getHex() === 0xa13cff);
    const snapsFrom = uniformOf(ring!, 'uRadius');
    run(scene, 0.08);
    expect(uniformOf(ring!, 'uRadius')).toBeLessThan(snapsFrom);
    run(scene, 0.18);
    expect(visible(cracks(scene))).toEqual([]);
    expect(visible(motes(scene))).toEqual([]);
  });

  it('staggers the nightmare further and holds its clip longer than a blade does', () => {
    /** How long the nightmare's clip holds from the tick it flinched, and how far it staggers at most. */
    function aftermath(scene: WorldScene, models: THREE.Object3D[]): { held: number; shove: number } {
      let held = 0;
      let shove = 0;
      for (let tick = 0; tick < 40; tick += 1) {
        if (!advanced(scene, models, 0.01).includes(1)) held = tick + 1;
        shove = Math.max(shove, jolt(models[1]!).position.length());
      }
      return { held, shove };
    }
    const bolt = flight(6);
    const bladed = combatScene();
    place(bladed.scene, 'self', { x: 10, z: 10 });
    place(bladed.scene, 'monster:1', { x: 10, z: 10.8 });
    bladed.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    bladed.scene.showBlow('self', 'monster:1', true);
    untilFlinched(bladed.scene, play, bladed.models[1]!);
    const blade = aftermath(bladed.scene, bladed.models);
    const bolted = aftermath(bolt.scene, bolt.models);
    expect(bolted.held).toBeGreaterThan(blade.held);
    expect(bolted.shove).toBeGreaterThan(blade.shove * 1.3);
  });

  it('under reduced motion neither staggers nor holds the nightmare, but still splits its chest', () => {
    const { scene, models } = flight(6, 0.01, { reducedMotion: true });
    expect(visible(cracks(scene))).toHaveLength(1);
    expect(advanced(scene, models, 0.02)).toEqual([0, 1]);
    expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
  });

  it('arrives at the same moment of the effects’ clock in a tab drawing slowly', () => {
    expect(flight(6, 0.1).elapsed).toBeCloseTo(flight(6).elapsed, 0);
  });

  it('shows Evade where it would have burst on a nightmare that evaded it, with no burst, flash, stagger, or hold', () => {
    const { scene, models } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 16, z: 10 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showAbility('self', 'dream-bolt', 'monster:1', { evaded: true });
    let elapsed = 0;
    let flew = false;
    while (visible(combatTexts(scene)).length === 0) {
      expect(elapsed).toBeLessThan(3);
      scene.tick(0.01);
      elapsed += 0.01;
      flew ||= visible(bolts(scene)).length > 0;
    }
    expect(flew).toBe(true);
    expect(elapsed).toBeCloseTo(boltFlightSeconds(6), 1);
    expect(saying(visible(combatTexts(scene)), t('Evade'))).toHaveLength(1);
    expect(visible(cracks(scene))).toEqual([]);
    expect(visible(sparks(scene))).toEqual([]);
    expect(flinched(play, models[1]!)).toBe(false);
    expect(advanced(scene, models, 0.02)).toEqual([0, 1]);
    expect(jolt(models[1]!).position.toArray()).toEqual([0, 0, 0]);
  });

  it('starts no bolt while stalled, and drops one in flight when the tab is hidden', () => {
    const { scene, models, hide } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 18, z: 10 });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    hide(2000);
    scene.showAbility('self', 'dream-bolt', 'monster:1');
    run(scene, 1.5);
    expect(visible(bolts(scene))).toEqual([]);

    scene.showAbility('self', 'dream-bolt', 'monster:1');
    run(scene, STRIKE_AT['Ranged_Magic_Shoot']! + 0.1);
    expect(visible(bolts(scene))).toHaveLength(1);
    hide(2000);
    run(scene, 1);
    expect(visible(bolts(scene))).toEqual([]);
    expect(visible(cracks(scene))).toEqual([]);
    expect(flinched(play, models[1]!)).toBe(false);
  });
});

describe('Weaken', () => {
  it('outlines the nightmare in a thin violet line from the cast’s moment for its rank-1 seconds', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlined = () => visible(hulls(scene, THREE.BackSide)).map((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex());
    scene.showAbility('self', 'weaken', 'monster:1');
    run(scene, STRIKE_AT['Ranged_Magic_Spellcasting']! - 0.05);
    expect(outlined()).toEqual([]);
    run(scene, 0.1);
    expect(outlined()).toEqual([0xc4a8ff]);
    run(scene, effectSeconds('weakened', 1) - 0.8);
    expect(outlined()).toEqual([0xc4a8ff]);
    run(scene, 0.4);
    expect(outlined()).toEqual([]);
  });

  it('keeps the outline of one cast again from its first moment, and holds it until the later end', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    const outlined = () => visible(hulls(scene, THREE.BackSide)).length;
    scene.showAbility('self', 'weaken', 'monster:1');
    run(scene, 2);
    expect(outlined()).toBe(1);
    scene.showAbility('self', 'weaken', 'monster:1');
    scene.tick(0.01);
    expect(outlined()).toBe(1);
    run(scene, effectSeconds('weakened', 1) - 1.5);
    expect(outlined()).toBe(1);
  });

  it('says Evade over a nightmare that evaded it as the cast lands, and outlines nothing', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    scene.showAbility('self', 'weaken', 'monster:1', { evaded: true });
    run(scene, STRIKE_AT['Ranged_Magic_Spellcasting']! - 0.05);
    expect(visible(combatTexts(scene))).toEqual([]);
    run(scene, 0.1);
    const shown = visible(combatTexts(scene));
    expect(shown.map((line) => [line.overId, line.text])).toEqual([['monster:1', t('Evade')]]);
    expect(visible(hulls(scene, THREE.BackSide))).toEqual([]);
  });
});

describe('Bind', () => {
  it('lays runes round the nightmare’s feet and snaps tethers up to it for its rank-1 seconds, then frees both', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    scene.showAbility('self', 'bind', 'monster:1');
    run(scene, STRIKE_AT['Ranged_Magic_Spellcasting']! + 0.05);
    expect(visible(runes(scene)).map((ring) => ring.position.x)).toEqual([13]);
    expect(visible(tethers(scene))).toHaveLength(1);
    expect(uniformOf(visible(tethers(scene))[0]!, 'uReach')).toBeLessThan(1);
    run(scene, 0.2);
    expect(uniformOf(visible(tethers(scene))[0]!, 'uReach')).toBe(1);
    run(scene, effectSeconds('bound', 1) - 1);
    expect(visible(tethers(scene))).toHaveLength(1);
    run(scene, 0.3);
    expect(visible(runes(scene))).toEqual([]);
    expect(visible(tethers(scene))).toEqual([]);
  });

  it('frees the runes and tethers of a nightmare driven off', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    scene.showAbility('self', 'bind', 'monster:1');
    run(scene, 0.5);
    scene.updateCondition('monster:1', 'fallen');
    scene.tick(0.01);
    expect(visible(tethers(scene))).toEqual([]);
  });

  it('says Evade over a nightmare that evaded it as the cast lands, and binds nothing', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 13, z: 10 });
    scene.tick(0.01);
    scene.showAbility('self', 'bind', 'monster:1', { evaded: true });
    run(scene, STRIKE_AT['Ranged_Magic_Spellcasting']! + 0.05);
    expect(saying(visible(combatTexts(scene)), t('Evade'))).toHaveLength(1);
    expect(visible(runes(scene))).toEqual([]);
    expect(visible(tethers(scene))).toEqual([]);
  });
});

describe('Creeping Dark', () => {
  const CASTS = STRIKE_AT['Ranged_Magic_Spellcasting']!;
  const CREST = 0x8a5cf0;

  /** The player, and a skeleton 3 m off, a frame drawn. */
  function darkening(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'monster:1', { x: 13, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }
  const band = (scene: WorldScene): number => inkUniforms(inked(scene)[0]!)['uBand']!.value;

  it("flicks the dark's violet to the nightmare as the hand reaches out, closes a ring of it on its feet, and lays ink and a deep violet outline over it from then for its rank-1 seconds", () => {
    const { scene } = darkening();
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    run(scene, CASTS - 0.08);
    expect([inked(scene), outlineColors(scene)]).toEqual([[], []]);
    run(scene, 0.06);
    expect(visible(beams(scene)).map((beam) => (ringUniforms(beam)!['uColor']!.value as THREE.Color).getHex())).toEqual([CREST]);
    run(scene, 0.06);
    expect(inked(scene)).not.toEqual([]);
    expect(outlineColors(scene)).toEqual([0x5a2fa8]);
    expect(ringsIn(scene, CREST)).toHaveLength(1);
    run(scene, effectSeconds('creeping-dark', 1) - 1);
    expect(inked(scene)).not.toEqual([]);
    run(scene, 0.6);
    expect([inked(scene), outlineColors(scene)]).toEqual([[], []]);
  });

  it('sweeps a band up the nightmare from its feet on each tick, once a second from the landing', () => {
    const { scene } = darkening();
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    const sweepsAt: number[] = [];
    let sweeping = false;
    for (let elapsed = 0.01; elapsed < CASTS + 3.3; elapsed += 0.01) {
      scene.tick(0.01);
      const now = inked(scene).length > 0 && band(scene) > -1;
      if (now && !sweeping) {
        sweepsAt.push(elapsed);
        expect(band(scene)).toBeLessThan(0);
      }
      if (now && sweeping && elapsed - sweepsAt.at(-1)! > 0.4) expect(band(scene)).toBeGreaterThan(0.9);
      sweeping = now;
    }
    expect(sweepsAt).toHaveLength(4);
    expect(sweepsAt[0]).toBeCloseTo(CASTS, 1);
    sweepsAt.forEach((at, tick) => expect(at - sweepsAt[0]!).toBeCloseTo(tick, 1));
  });

  it('holds its ink steady under reduced motion, sweeping no band', () => {
    const { scene } = darkening({ reducedMotion: true });
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    run(scene, CASTS + 0.3);
    for (let tick = 0; tick < 300; tick += 1) {
      scene.tick(0.01);
      expect(band(scene)).toBe(-1);
      expect(inkUniforms(inked(scene)[0]!)['uBase']!.value).toBeCloseTo(0.3, 5);
    }
  });

  it('sends no tick a stall skipped on its return, and ticks on the beat after it', () => {
    const { scene, hide } = darkening();
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    run(scene, CASTS + 0.6);
    hide(2300);
    scene.tick(0.01);
    expect(band(scene)).toBe(-1);
    run(scene, 0.15);
    expect(band(scene)).toBeGreaterThan(-1);
  });

  it('takes its ink and its outline off a nightmare driven off', () => {
    const { scene } = darkening();
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    run(scene, 1);
    scene.updateCondition('monster:1', 'fallen');
    run(scene, 0.02);
    expect([inked(scene), outlineColors(scene)]).toEqual([[], []]);
  });
});

describe('Cold Grasp', () => {
  const FROST = 0xc8ecff;
  const ICE = 0xeefaff;

  /** The player, and a skeleton 3 m off under their Creeping Dark, its ink laid. */
  function grasping(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'monster:1', { x: 13, z: 10 });
    combat.scene.tick(0.01);
    combat.scene.showEffects('monster:1', [{ effectId: 'creeping-dark', seconds: 12 }]);
    run(combat.scene, 0.5);
    return combat;
  }
  const sheen = (scene: WorldScene) =>
    visible(hulls(scene, THREE.FrontSide))
      .filter((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex() === FROST)
      .map((mesh) => (mesh.material as THREE.MeshBasicMaterial).opacity);
  const icy = (scene: WorldScene, stream: number) =>
    visible(motes(scene)).filter((mote) => (ringUniforms(mote)!['uColor']!.value as THREE.Color).getHex() === ICE && uniformOf(mote, 'uStream') === stream);

  it('frosts the nightmare a Dream-Bolt slows, brighter as it is laid, takes the outline from its Creeping Dark while it holds, and drops flakes off it until it ends', () => {
    const { scene } = grasping();
    expect(outlineColors(scene)).toEqual([0x5a2fa8]);
    scene.showEffects('monster:1', [
      { effectId: 'creeping-dark', seconds: 11.5 },
      { effectId: 'cold-grasp', seconds: 2 },
    ]);
    run(scene, 0.16);
    expect(outlineColors(scene)).toEqual([ICE]);
    const [laid] = sheen(scene);
    run(scene, 0.4);
    const [held] = sheen(scene);
    expect(laid).toBeGreaterThan(held!);
    expect(held).toBeCloseTo(0.42, 2);
    expect(icy(scene, 1)).toHaveLength(1);
    expect(inked(scene)).not.toEqual([]);
    run(scene, 1.5);
    expect([sheen(scene), icy(scene, 1), outlineColors(scene)]).toEqual([[], [], [0x5a2fa8]]);
  });

  it('bursts shards off the nightmare and swells a ring of frost round it as the bolt lays it, and none for one coming into view under it', () => {
    const { scene } = grasping();
    const burst = () => [ringsIn(scene, ICE).length, icy(scene, 0).length];
    scene.showEffects('monster:1', [{ effectId: 'cold-grasp', seconds: 1 }]);
    scene.tick(0.01);
    expect(burst()).toEqual([0, 0]);
    run(scene, 1.2);
    scene.showEffects('monster:1', [{ effectId: 'cold-grasp', seconds: 2 }]);
    scene.tick(0.01);
    expect(burst()).toEqual([1, 1]);
  });

  it('drops no flake and bursts no shard under reduced motion, its ring of frost fading where it stands', () => {
    const { scene } = grasping({ reducedMotion: true });
    scene.showEffects('monster:1', [{ effectId: 'cold-grasp', seconds: 2 }]);
    scene.tick(0.01);
    const [ring] = ringsIn(scene, ICE);
    const radius = uniformOf(ring!, 'uRadius');
    run(scene, 0.2);
    expect(uniformOf(ring!, 'uRadius')).toBe(radius);
    expect([icy(scene, 0), icy(scene, 1)]).toEqual([[], []]);
    expect(sheen(scene)).not.toEqual([]);
  });
});

describe('Veil', () => {
  function veiling(reducedMotion: boolean) {
    const combat = combatScene({ reducedMotion });
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    place(combat.scene, 'far', { x: 10, z: 16 });
    combat.scene.tick(0.01);
    return combat;
  }
  const misted = (scene: WorldScene) =>
    visible(hulls(scene, THREE.FrontSide)).filter((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex() === 0xbdb6d8);

  it('raises a dome of mist over the Mystic and fades each dreamer under it into the mist for its rank-1 seconds, and none beyond it', () => {
    const { scene } = veiling(false);
    scene.showAbility('self', 'veil', undefined);
    run(scene, STRIKE_AT['Ranged_Magic_Raise']! + 0.05);
    expect(visible(domes(scene))).toHaveLength(1);
    run(scene, 1);
    // A body's flash hull is one mesh per mesh of its model; each test body has one.
    expect(misted(scene)).toHaveLength(2);
    run(scene, 2);
    expect(visible(domes(scene))).toEqual([]);
    run(scene, effectSeconds('veiled', 1) - 3.6);
    expect(misted(scene)).toHaveLength(2);
    run(scene, 0.5);
    expect(misted(scene)).toEqual([]);
  });

  it('holds the mist steady under reduced motion', () => {
    const { scene } = veiling(true);
    scene.showAbility('self', 'veil', undefined);
    run(scene, 1.5);
    const shade = () => (misted(scene)[0]!.material as THREE.MeshBasicMaterial).opacity;
    const first = shade();
    run(scene, 0.4);
    expect(shade()).toBe(first);
  });
});

describe('a thrown drop', () => {
  const CAP = { kind: 'item', baseId: 'cap', tier: 1, rarity: 'rare' } as const;
  /** Where the dreamer at (10, 10) throws the cap, east of them. */
  const LANDS = { x: 11.3, z: 10 };

  /** A scene where `self` stands at (10, 10) and a drop lies on the ground as a flat box, which `item` holds. */
  function throwing(options: { reducedMotion?: boolean } = {}) {
    const item = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.1).translate(0, 0.03, 0));
    const combat = combatScene({ ...options, ground: () => item });
    place(combat.scene, 'self', { x: 10, z: 10 });
    combat.scene.tick(0.01);
    const loot = combat.scene.scene.getObjectByName(LOOT_MARKERS_NAME)!;
    /** Whether the drop's model, its name, and its beam are drawn. */
    const drawn = () => ({
      item: isDrawn(item),
      name: loot.getObjectsByProperty('name', LOOT_LABEL_NAME).some(isDrawn),
      beam: loot.getObjectsByProperty('name', LOOT_BEAM_NAME).some(isDrawn),
    });
    const at = () => item.getWorldPosition(new THREE.Vector3());
    return { ...combat, item, drawn, at };
  }

  function isDrawn(object: THREE.Object3D): boolean {
    for (let node: THREE.Object3D | null = object; node !== null; node = node.parent) if (!node.visible) return false;
    return true;
  }

  it('plays the throw on the dreamer who threw it and flies the item from their hand, in an arc, to where it lies, its name and its light shown as it lands', () => {
    const { scene, drawn, at } = throwing();
    const played = vi.spyOn(THREE.AnimationMixer.prototype, 'clipAction');
    scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, shared: true, from: { x: 10, z: 10, entityId: 'self' } });
    expect(played.mock.calls.map(([clip]) => (clip as THREE.AnimationClip).name)).toContain('Throw');
    expect(drawn()).toEqual({ item: false, name: false, beam: false });

    // The throw lets go a quarter of a second in, a little over the ground by the thrower.
    run(scene, 0.26);
    expect(drawn()).toEqual({ item: true, name: false, beam: false });
    expect(at().x).toBeLessThan(10.2);
    expect(at().y).toBeGreaterThan(0.3);
    run(scene, 0.2);
    expect(at().x).toBeGreaterThan(10.4);
    expect(at().x).toBeLessThan(LANDS.x);
    expect(at().y).toBeGreaterThan(0.1);

    run(scene, 0.3);
    expect(drawn()).toEqual({ item: true, name: true, beam: true });
    run(scene, 0.2);
    expect(at()).toEqual(new THREE.Vector3(LANDS.x, 0, LANDS.z));
  });

  it("bursts a nightmare's drop out of its body at once, with no throw played, higher and longer than a dreamer's throw, and hops higher as it lands", () => {
    const { scene, drawn, at } = throwing();
    const played = vi.spyOn(THREE.AnimationMixer.prototype, 'clipAction');
    scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, from: { x: 10.8, z: 10 } });
    scene.tick(0.01);
    expect(played).not.toHaveBeenCalled();
    expect(drawn().item).toBe(true);
    expect(at().x).toBeCloseTo(10.8, 1);
    expect(at().y).toBeCloseTo(0.55, 2);

    // High over the bodies halfway, and still in the air past where a throw has come down.
    run(scene, 0.32);
    expect(at().y).toBeGreaterThan(1.2);
    run(scene, 0.2);
    expect(drawn().name).toBe(false);
    expect(at().y).toBeGreaterThan(0.5);

    run(scene, 0.15);
    expect(drawn().name).toBe(true);
    run(scene, 0.08);
    expect(at().y).toBeGreaterThan(0.08);
    run(scene, 0.2);
    expect(at()).toEqual(new THREE.Vector3(LANDS.x, 0, LANDS.z));
  });

  describe('from a nightmare driven off', () => {
    /** Where `monster:1` stood as it was driven off. */
    const FROM_NIGHTMARE = { x: 10.8, z: 10 };
    const SOUTH = { x: 10.8, z: 11.4 };

    /**
     * A scene where `self` stands at (10, 10) by `monster:1` and `monster:2` further east; each drop
     * lies as a flat box of its own, kept in `items` in the order shown, and `fell` says whether
     * `monster:1` has started its fall.
     */
    function drivenOff(options: { reducedMotion?: boolean } = {}) {
      const items: THREE.Mesh[] = [];
      const ground = () => {
        const item = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.1).translate(0, 0.03, 0));
        items.push(item);
        return item;
      };
      const combat = combatScene({ ...options, ground });
      place(combat.scene, 'self', { x: 10, z: 10 });
      place(combat.scene, 'monster:1', FROM_NIGHTMARE);
      place(combat.scene, 'monster:2', { x: 13, z: 10 });
      combat.scene.tick(0.01);
      const at = (index: number) => items[index]!.getWorldPosition(new THREE.Vector3());
      const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
      const fell = () =>
        (play.mock.contexts as THREE.AnimationAction[]).some((action) => action.getRoot() === combat.models[1] && action.getClip().name === 'Death_A');
      return { ...combat, items, at, play, fell };
    }

    /** The killing blow on `monster:1`, its fall, and its drops, in the order the server sends them. */
    function driveOff(scene: WorldScene): void {
      scene.showBlow('self', 'monster:1', true);
      scene.updateCondition('monster:1', 'fallen');
      scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, from: FROM_NIGHTMARE });
      scene.showLoot({ lootId: 'loot-2', ...SOUTH, contents: CAP, from: FROM_NIGHTMARE });
    }

    it('holds every drop until the blow that drove it off lands, then bursts them all together from its body', () => {
      const { scene, items, at } = drivenOff();
      driveOff(scene);
      run(scene, BLADE_LANDS - 0.02);
      expect(items.map(isDrawn)).toEqual([false, false]);

      run(scene, 0.04);
      expect(items.map(isDrawn)).toEqual([true, true]);
      expect(at(0).x).toBeCloseTo(FROM_NIGHTMARE.x, 1);
      expect(at(1).z).toBeCloseTo(FROM_NIGHTMARE.z, 1);
      expect([at(0).y, at(1).y].every((height) => height > 0.55)).toBe(true);
    });

    it('drops the nightmare in the frame its drops burst, without the flinch of the blow that drove it off', () => {
      const { scene, models, items, play, fell } = drivenOff();
      driveOff(scene);
      const frames: [boolean, boolean][] = [];
      for (let frame = 0; frame < 40; frame += 1) {
        scene.tick(0.01);
        frames.push([isDrawn(items[0]!), fell()]);
      }
      const burst = frames.findIndex(([drawn]) => drawn);
      expect(burst).toBeGreaterThan(0);
      expect(frames.map(([, fallen]) => fallen)).toEqual(frames.map((_, frame) => frame >= burst));
      expect(flinched(play, models[1]!)).toBe(false);
    });

    it.each<[string, Condition, Point]>([
      ['a standing one drawn nearer where it stood', 'hale', { x: 12, z: 10 }],
      ['another fallen one further off', 'fallen', FROM_NIGHTMARE],
    ])('bursts at once with no blow on its way to the nightmare, whatever is on its way to %s', (_label, other, from) => {
      const { scene, items } = drivenOff();
      scene.updateCondition('monster:2', other);
      scene.showBlow('self', 'monster:2', true);
      scene.updateCondition('monster:1', 'fallen');
      scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, from });
      scene.tick(0.01);
      expect(isDrawn(items[0]!)).toBe(true);
    });

    it.each<[string, { reducedMotion?: boolean }, (combat: ReturnType<typeof drivenOff>) => void]>([
      ['under reduced motion', { reducedMotion: true }, () => {}],
      [
        'once the tab stalls while they wait for the blow',
        {},
        ({ scene, hide }) => {
          hide(2000);
          scene.tick(0.01);
        },
      ],
    ])('lays the drops where they lie, and the nightmare down, %s', (_label, options, after) => {
      const combat = drivenOff(options);
      driveOff(combat.scene);
      after(combat);
      expect([combat.items.map(isDrawn), combat.at(0), combat.at(1), combat.fell()]).toEqual([
        [true, true],
        new THREE.Vector3(LANDS.x, 0, LANDS.z),
        new THREE.Vector3(SOUTH.x, 0, SOUTH.z),
        true,
      ]);
    });
  });

  it.each<[string, { reducedMotion?: boolean }, (combat: ReturnType<typeof throwing>) => void]>([
    ['under reduced motion', { reducedMotion: true }, () => {}],
    ['shown while the tab stalls', {}, ({ hide }) => hide(2000)],
  ])('lays a thrown drop where it lies at once %s', (_label, options, before) => {
    const combat = throwing(options);
    before(combat);
    combat.scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, shared: true, from: { x: 10, z: 10, entityId: 'self' } });
    expect([combat.drawn(), combat.at()]).toEqual([{ item: true, name: true, beam: true }, new THREE.Vector3(LANDS.x, 0, LANDS.z)]);
  });

  it('lays a drop in the air where it lies once the tab stalls', () => {
    const { scene, hide, drawn, at } = throwing();
    scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: CAP, shared: true, from: { x: 10, z: 10, entityId: 'self' } });
    run(scene, 0.3);
    hide(2000);
    scene.tick(0.01);
    expect([drawn(), at()]).toEqual([{ item: true, name: true, beam: true }, new THREE.Vector3(LANDS.x, 0, LANDS.z)]);
  });

  describe('from a hand', () => {
    const SWORD = { kind: 'item', baseId: 'sword', tier: 1, rarity: 'rare' } as const;
    const FROM_HAND = { x: 10, z: 10, entityId: 'self', hand: 'mainHand' } as const;
    /** A blade, as a hand model holds it: its grip half turned in its node, as the pack's are. */
    const BLADE = new THREE.BoxGeometry(0.08, 1, 0.03).translate(0, 0.4, 0);
    const GRIP = new THREE.Matrix4().compose(
      new THREE.Vector3(0, 0.03, 0),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI),
      new THREE.Vector3(1, 1, 1),
    );
    /** How the ground model lays the hand model's piece down: turned onto its side, scaled to the size it is held at, and moved. */
    const LAID_DOWN = new THREE.Matrix4().compose(
      new THREE.Vector3(0.05, 0.02, -0.1),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, 1.1, Math.PI / 2)),
      new THREE.Vector3().setScalar(CHARACTER_SCALE),
    );

    /** Every people drawn at the plain scale but the Sopors, drawn wider than tall, as the pack's are. */
    const SOPORS_REGISTRY: ModelRegistry = {
      ...TEST_REGISTRY,
      peoples: TEST_REGISTRY.peoples.map((rule) => (rule.people === 'sopors' ? { ...rule, scale: [1.27, 1.18, 1.13] } : rule)),
    };

    /**
     * A scene where `self` stands at (10, 10) holding a sword and a shield, whose hand models are
     * kept in `props`, and the sword lies on the ground as `lying`, the same blade laid down, or,
     * `mirrored`, the blade laid down as its mirror image, which is not one piece with it. A `people`
     * draws them in that people's body, the Sopors' scaled unevenly.
     */
    function throwingFromHand(options: { reducedMotion?: boolean; mirrored?: boolean; people?: People | undefined } = {}) {
      const props: Record<string, THREE.Mesh> = {};
      const hand = (baseId: string): THREE.Object3D => {
        const mesh = new THREE.Mesh(BLADE);
        mesh.applyMatrix4(GRIP);
        props[baseId] = mesh;
        return new THREE.Group().add(mesh);
      };
      const mirror = new THREE.Matrix4().makeScale(options.mirrored === true ? -1 : 1, 1, 1);
      const lying = new THREE.Mesh(BLADE.clone().applyMatrix4(LAID_DOWN.clone().multiply(mirror).multiply(GRIP)));
      const combat = combatScene({ ...options, hand, ground: () => new THREE.Group().add(lying), registry: SOPORS_REGISTRY });
      place(combat.scene, 'self', { x: 10, z: 10 }, { outfit: outfit({ mainHand: 'sword', offHand: 'shield' }), people: options.people });
      combat.scene.tick(0.01);
      const bones = { mainHand: combat.models[0]!.getObjectByName('handslotr')!, offHand: combat.models[0]!.getObjectByName('handslotl')! };
      /** What each hand draws. */
      const inHands = () => ({ mainHand: bones.mainHand.children.length, offHand: bones.offHand.children.length });
      /** Where each corner of the blade is drawn, from the given mesh. */
      const drawnAt = (mesh: THREE.Mesh): THREE.Vector3[] => {
        combat.scene.scene.updateMatrixWorld(true);
        const position = mesh.geometry.getAttribute('position');
        return Array.from({ length: position.count }, (_, index) => new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(mesh.matrixWorld));
      };
      return { ...combat, props, lying, bones, inHands, drawnAt };
    }

    /** The farthest any corner of the blade is drawn from where it was. */
    function farthest(from: readonly THREE.Vector3[], to: readonly THREE.Vector3[]): number {
      return Math.max(...from.map((corner, index) => corner.distanceTo(to[index]!)));
    }

    it.each<[string, People | undefined]>([
      ['', undefined],
      [' under a body scaled unevenly, which shears the hand', 'sopors'],
    ])(
      'keeps the item on the hand through the wind-up, though the hands are shown emptied, and flies it from where and as it was drawn as it leaves the hand, the other hand emptied at once%s',
      (_label, people) => {
        const { scene, props, lying, inHands, drawnAt } = throwingFromHand({ people });
        const sword = props.sword!;
        scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: SWORD, shared: true, from: FROM_HAND });
        scene.updateOutfit('self', []);
        expect(inHands()).toEqual({ mainHand: 1, offHand: 0 });

        run(scene, 0.2);
        expect([inHands(), isDrawn(lying)]).toEqual([{ mainHand: 1, offHand: 0 }, false]);

        let held = drawnAt(sword);
        let ticks = 0;
        for (; sword.parent!.parent !== null && ticks < 10; ticks += 1) {
          held = drawnAt(sword);
          scene.tick(0.01);
        }
        expect(ticks).toBeLessThan(10);
        // On the frame the sword leaves the hand, the drop is drawn where it was, turned as it was.
        expect([inHands(), isDrawn(lying)]).toEqual([{ mainHand: 0, offHand: 0 }, true]);
        expect(farthest(held, drawnAt(lying))).toBeLessThan(1e-5);
        scene.tick(0.01);
        expect(farthest(held, drawnAt(lying))).toBeGreaterThan(1e-3);

        run(scene, 1);
        expect(lying.getWorldPosition(new THREE.Vector3())).toEqual(new THREE.Vector3(LANDS.x, 0, LANDS.z));
      },
    );

    it("flies an item whose hand model and ground model are not one piece from the hand's bone, the hand's model gone as it leaves", () => {
      const { scene, props, lying, bones, inHands } = throwingFromHand({ mirrored: true });
      const sword = props.sword!;
      scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: SWORD, shared: true, from: FROM_HAND });
      scene.updateOutfit('self', []);
      run(scene, 0.2);
      let ticks = 0;
      for (; sword.parent!.parent !== null && ticks < 10; ticks += 1) scene.tick(0.01);
      expect(ticks).toBeLessThan(10);

      // On the frame the sword leaves the hand, the drop leaves from the hand's bone, lying level as it lies on the ground, not turned as the hand held it.
      scene.scene.updateMatrixWorld(true);
      expect([inHands(), isDrawn(lying)]).toEqual([{ mainHand: 0, offHand: 0 }, true]);
      const hand = bones.mainHand.getWorldPosition(new THREE.Vector3());
      expect(lying.getWorldPosition(new THREE.Vector3()).distanceTo(hand)).toBeLessThan(1e-6);
      expect(hand.y).toBeGreaterThan(0.2);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(lying.getWorldQuaternion(new THREE.Quaternion()));
      expect(up.y).toBeCloseTo(1, 9);
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(bones.mainHand.getWorldQuaternion(new THREE.Quaternion())).y).toBeLessThan(0.99);

      run(scene, 1);
      expect(lying.getWorldPosition(new THREE.Vector3())).toEqual(new THREE.Vector3(LANDS.x, 0, LANDS.z));
    });

    it.each<[string, { reducedMotion?: boolean }, (combat: ReturnType<typeof throwingFromHand>) => void]>([
      ['under reduced motion', { reducedMotion: true }, () => {}],
      ['shown while the tab stalls', {}, ({ hide }) => hide(2000)],
    ])('empties the hand at once and lays the drop where it lies %s', (_label, options, before) => {
      const combat = throwingFromHand(options);
      before(combat);
      combat.scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: SWORD, shared: true, from: FROM_HAND });
      combat.scene.updateOutfit('self', []);
      expect([combat.inHands(), isDrawn(combat.lying), combat.lying.getWorldPosition(new THREE.Vector3())]).toEqual([
        { mainHand: 0, offHand: 0 },
        true,
        new THREE.Vector3(LANDS.x, 0, LANDS.z),
      ]);
    });

    it('lets go of the hand and lays the drop where it lies once the tab stalls in the wind-up', () => {
      const { scene, hide, inHands, lying } = throwingFromHand();
      scene.showLoot({ lootId: 'loot-1', ...LANDS, contents: SWORD, shared: true, from: FROM_HAND });
      scene.updateOutfit('self', []);
      run(scene, 0.1);
      hide(2000);
      scene.tick(0.01);
      expect([inHands(), isDrawn(lying), lying.getWorldPosition(new THREE.Vector3())]).toEqual([
        { mainHand: 0, offHand: 0 },
        true,
        new THREE.Vector3(LANDS.x, 0, LANDS.z),
      ]);
    });
  });
});

describe('a look the server times', () => {
  const outlinedIn = (scene: WorldScene, color: number) =>
    visible(hulls(scene, THREE.BackSide)).some((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex() === color);
  const looks = [
    { effectId: 'weakened', holder: 'monster:1', shows: (scene: WorldScene) => outlinedIn(scene, 0xc4a8ff) },
    { effectId: 'bound', holder: 'monster:1', shows: (scene: WorldScene) => visible(tethers(scene)).length > 0 },
    {
      effectId: 'veiled',
      holder: 'peer',
      shows: (scene: WorldScene) =>
        visible(hulls(scene, THREE.FrontSide)).some((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex() === 0xbdb6d8),
    },
    { effectId: 'calmed', holder: 'peer', shows: (scene: WorldScene) => outlinedIn(scene, 0x9fd8ff) },
    { effectId: 'shield-walled', holder: 'peer', shows: (scene: WorldScene) => visible(wallPanes(scene)).length > 0 },
    { effectId: 'creeping-dark', holder: 'monster:1', shows: (scene: WorldScene) => inked(scene).length > 0 },
    { effectId: 'cold-grasp', holder: 'monster:1', shows: (scene: WorldScene) => outlinedIn(scene, 0xeefaff) },
  ] as const;

  it.each(looks)(
    'shows $effectId as long as an effects frame says, past its rank-1 seconds, and ends it when one leaves it out',
    ({ effectId, holder, shows }) => {
      const { scene } = combatScene();
      place(scene, 'self', { x: 10, z: 10 });
      place(scene, 'peer', { x: 13, z: 10 });
      place(scene, 'monster:1', { x: 10, z: 13 });
      scene.tick(0.01);
      const seconds = effectSeconds(effectId, 1) + 3;
      scene.showEffects(holder, [{ effectId, seconds }]);
      run(scene, seconds - 0.5);
      expect(shows(scene)).toBe(true);
      run(scene, 1);
      expect(shows(scene)).toBe(false);

      scene.showEffects(holder, [{ effectId, seconds }]);
      run(scene, 1);
      expect(shows(scene)).toBe(true);
      scene.showEffects(holder, []);
      run(scene, 1);
      expect(shows(scene)).toBe(false);
    },
  );
});

describe('a telegraph', () => {
  const WAIL = { id: 'telegraph-1', casterId: 'monster:1', kind: 'wail', x: 10, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 } as const;

  /** The Queen's Wing Gust, a circle that flares as it strikes, as every area but a deadly move's does. */
  const GUST = { ...WAIL, kind: 'wing-gust' } as const;

  /** A Necromancer drawn a little off the circle's center, as one still gliding to where it stands, and the player beside it, a frame drawn. */
  function wailing(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 12, z: 10 });
    place(combat.scene, 'monster:1', { x: 10.2, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }

  const fill = (scene: WorldScene): number[] => filling(scene).map((circle) => uniformOf(circle, 'uFill'));

  it('fills its circle where it was telegraphed over its seconds, and flares as it strikes', () => {
    const { scene } = wailing();
    scene.showTelegraph(GUST);
    scene.tick(0.01);
    const [circle] = visible(circles(scene));
    expect([circle!.position.x, circle!.position.z, circle!.scale.x]).toEqual([10, 10, 3]);
    expect(fill(scene)[0]).toBeLessThan(0.02);
    for (const layer of Object.values(PORTRAIT_LAYERS)) expect(circle!.layers.isEnabled(layer)).toBe(false);
    run(scene, 1.24);
    expect(fill(scene)[0]).toBeCloseTo(0.5, 1);
    run(scene, 1.2);
    expect(fill(scene)[0]).toBeGreaterThan(0.95);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
    run(scene, 0.1);
    expect(filling(scene)).toEqual([]);
    expect(flashing(scene)).toEqual([circle]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toHaveLength(1);
    run(scene, 0.4);
    expect(visible(circles(scene))).toEqual([]);
  });

  it("starts the caster's cast so its push falls as the area strikes: held back while the warning outlasts its wind-up, part-way for one told of part-way", () => {
    const push = LONG_CAST.duration * STRIKE_AT[LONG_CAST.name]!;
    const cast = (play: PlaySpy, model: THREE.Object3D) =>
      (play.mock.contexts as THREE.AnimationAction[]).find((action) => action.getRoot() === model && action.getClip() === LONG_CAST);
    const begun = wailing();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    begun.scene.showTelegraph(WAIL);
    expect(cast(play, begun.models[1]!)).toBeUndefined();
    run(begun.scene, WAIL.seconds - 0.05);
    expect(cast(play, begun.models[1]!)!.time).toBeCloseTo(push - 0.05, 1);

    const late = wailing();
    late.scene.showTelegraph({ ...WAIL, seconds: 1 });
    expect(cast(play, late.models[1]!)!.time).toBeCloseTo(push - 1, 5);
  });

  it('fills by the wall clock at five frames a second, though each frame reaches the effects as a tenth of a second, and strikes on time', () => {
    const { scene } = wailing();
    scene.showTelegraph(GUST);
    for (let frame = 1; frame <= 12; frame += 1) {
      scene.tick(0.2);
      expect(fill(scene)[0]).toBeCloseTo((frame * 0.2) / GUST.seconds, 5);
    }
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
    // The first frame past its 2.5 s.
    scene.tick(0.2);
    expect(filling(scene)).toEqual([]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toHaveLength(1);
  });

  it('flares as it strikes when frames come 0.4 s apart, short of a stall, and the first past the strike finds it struck', () => {
    const { scene } = wailing();
    scene.showTelegraph(GUST);
    run(scene, 2.4, 0.4);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
    // 0.3 s past its 2.5 s.
    scene.tick(0.4);
    expect(filling(scene)).toEqual([]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toHaveLength(1);
  });

  /** Ways a viewer is told of an area: as it begins, first part-way as they come into view, and again part-way. */
  const TOLD = [
    ['as it begins', (scene: WorldScene, telegraph: TelegraphMessage) => scene.showTelegraph(telegraph)],
    ['first part-way', (scene: WorldScene, telegraph: TelegraphMessage) => scene.showTelegraph({ ...telegraph, seconds: 1 })],
    [
      'again part-way',
      (scene: WorldScene, telegraph: TelegraphMessage) => {
        scene.showTelegraph(telegraph);
        scene.tick(0.01);
        scene.showTelegraph({ ...telegraph, seconds: 1 });
      },
    ],
  ] as const;

  /** Where a point of the area's quad, in its own units from its middle, lies on the ground. */
  const onGround = (mesh: THREE.Mesh, x: number, y: number): Point => {
    mesh.updateMatrixWorld(true);
    const point = mesh.localToWorld(new THREE.Vector3(x, y, 0));
    return { x: point.x, z: point.z };
  };

  it.each(TOLD)("draws Ver's Bloom told of %s as a ring round where it was cast, its middle within the inner radius left clear", (_label, tell) => {
    const { scene } = wailing();
    tell(scene, { ...WAIL, kind: 'bloom', seconds: 3.5, totalSeconds: 3.5 });
    scene.tick(0.01);
    const [ring] = visible(circles(scene));
    expect([ring!.position.x, ring!.position.z, ring!.scale.x, ring!.scale.y]).toEqual([10, 10, 12, 12]);
    expect([uniformOf(ring!, 'uInner'), uniformOf(ring!, 'uLine')]).toEqual([2.5, 0]);
  });

  it.each(TOLD)(
    "draws the Queen's Sting told of %s as a line from where it was cast along the heading sent, as long and as wide as its kind",
    (_label, tell) => {
      const { scene } = wailing();
      tell(scene, { ...WAIL, kind: 'sting', heading: 30, seconds: 2, totalSeconds: 2 });
      scene.tick(0.01);
      const [line] = visible(circles(scene));
      const [start, end, left, right] = [onGround(line!, -1, 0), onGround(line!, 1, 0), onGround(line!, 0, -1), onGround(line!, 0, 1)];
      expect(start.x).toBeCloseTo(10, 5);
      expect(start.z).toBeCloseTo(10, 5);
      expect(end.x).toBeCloseTo(10 + 7 * Math.sin(Math.PI / 6), 5);
      expect(end.z).toBeCloseTo(10 + 7 * Math.cos(Math.PI / 6), 5);
      expect(Math.hypot(left.x - right.x, left.z - right.z)).toBeCloseTo(1.8, 5);
      expect(uniformOf(line!, 'uLine')).toBe(1);
    },
  );

  it('shows one first told of part-way, to a dreamer coming into view, as full as it is', () => {
    const { scene } = wailing();
    scene.showTelegraph({ ...WAIL, seconds: 1 });
    scene.tick(0.01);
    expect(fill(scene)[0]).toBeCloseTo(0.6, 2);
  });

  it.each([
    ['driven off', (scene: WorldScene) => scene.updateCondition('monster:1', 'fallen')],
    ['gone from view', (scene: WorldScene) => scene.removeEntity('monster:1')],
  ])('ends at once, with no flare, once its caster is %s', (_label, end) => {
    const { scene } = wailing();
    scene.showTelegraph(GUST);
    run(scene, 1);
    end(scene);
    scene.tick(0.01);
    expect(visible(circles(scene))).toEqual([]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
  });

  it('holds its rim steady under reduced motion, still filling as the strike nears, and strikes with no flare', () => {
    const { scene } = wailing({ reducedMotion: true });
    scene.showTelegraph(GUST);
    const beats: number[] = [];
    for (let tick = 0; tick < 100; tick += 1) {
      scene.tick(0.02);
      beats.push(uniformOf(visible(circles(scene))[0]!, 'uBeat'));
    }
    expect(new Set(beats)).toEqual(new Set([0]));
    expect(fill(scene)[0]).toBeCloseTo(0.8, 1);
    run(scene, 0.6);
    expect(visible(circles(scene))).toEqual([]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
  });

  it('beats its rim while motion is allowed', () => {
    const { scene } = wailing();
    scene.showTelegraph(WAIL);
    const beats = new Set<number>();
    for (let tick = 0; tick < 20; tick += 1) {
      scene.tick(0.02);
      beats.add(uniformOf(visible(circles(scene))[0]!, 'uBeat'));
    }
    expect(beats.size).toBeGreaterThan(1);
  });

  it('lasts through a stall as the server says, as full on return as its time says, and is gone with no flare once it struck meanwhile', () => {
    const { scene, models, hide } = wailing();
    hide(2000);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showTelegraph(GUST);
    expect((play.mock.contexts as THREE.AnimationAction[]).some((action) => action.getRoot() === models[1])).toBe(false);
    scene.tick(0.01);
    expect(fill(scene)[0]).toBeLessThan(0.02);
    hide(2000);
    scene.tick(0.01);
    expect(fill(scene)[0]).toBeCloseTo(0.8, 1);
    hide(2000);
    scene.tick(0.01);
    expect(visible(circles(scene))).toEqual([]);
    expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
  });
});

describe('a level risen', () => {
  function rising(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'peer-1', { x: 4, z: 6 });
    combat.scene.tick(0.01);
    return combat;
  }

  it('runs two rings out from the dreamer, the second a moment later, as a column of light rises through them, all gone with the column', () => {
    const { scene } = rising();
    scene.showLevelUp('peer-1');
    scene.tick(0.01);
    const shown = ringsIn(scene, LEVEL_UP.color);
    expect(shown.map((ring) => [ring.position.x, ring.position.z])).toEqual([
      [4, 6],
      [4, 6],
      [4, 6],
    ]);
    const [first, second, column] = shown;
    expect([uniformOf(second!, 'uAlpha'), visible(motes(scene)).length]).toEqual([0, 1]);
    run(scene, LEVEL_UP.secondRingDelay + 0.1);
    expect(uniformOf(second!, 'uAlpha')).toBeGreaterThan(0);
    expect(uniformOf(first!, 'uRadius')).toBeGreaterThan(uniformOf(second!, 'uRadius'));
    expect(column!.position.y).toBeGreaterThan(0.5);
    run(scene, LEVEL_UP.columnSeconds);
    expect([ringsIn(scene, LEVEL_UP.color), visible(motes(scene))]).toEqual([[], []]);
  });

  it('shows nothing under reduced motion', () => {
    const { scene } = rising({ reducedMotion: true });
    scene.showLevelUp('peer-1');
    scene.tick(0.01);
    expect([ringsIn(scene, LEVEL_UP.color), visible(motes(scene))]).toEqual([[], []]);
  });
});

describe('a minion called up', () => {
  function calling(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'monster:1', { x: 10, z: 10 }, { characterModelId: 'necromancer' });
    place(combat.scene, 'monster:2', { x: 12, z: 10 }, { characterModelId: 'skeleton-minion' });
    combat.scene.tick(0.01);
    return combat;
  }

  it("plays its boss's call from the call's moment, before the minions come", () => {
    const { scene, models } = calling();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.showBossMoment('monster:1', 'call');
    expect((play.mock.contexts as THREE.AnimationAction[]).map((action) => [models.indexOf(action.getRoot()), action.getClip().name])).toEqual([
      [0, 'Ranged_Magic_Summon'],
    ]);
    play.mockClear();
    scene.showSummoned('monster:2');
    expect(play).not.toHaveBeenCalled();
  });

  it('arrives in a ring of grave light swelling from its feet, motes rising round it', () => {
    const { scene } = calling();
    scene.showSummoned('monster:2');
    scene.tick(0.01);
    const [ring] = ringsIn(scene, SUMMON_COLOR);
    expect([ring!.position.x, ring!.position.z]).toEqual([12, 10]);
    const first = uniformOf(ring!, 'uRadius');
    expect(visible(motes(scene)).filter((mote) => (ringUniforms(mote)!['uColor']!.value as THREE.Color).getHex() === SUMMON_COLOR)).toHaveLength(1);
    run(scene, 0.3);
    expect(uniformOf(ring!, 'uRadius')).toBeGreaterThan(first);
    run(scene, 0.3);
    expect(ringsIn(scene, SUMMON_COLOR)).toEqual([]);
  });

  it('fades its ring where it stands under reduced motion, with no mote rising', () => {
    const { scene } = calling({ reducedMotion: true });
    scene.showSummoned('monster:2');
    scene.tick(0.01);
    const [ring] = ringsIn(scene, SUMMON_COLOR);
    const first = uniformOf(ring!, 'uRadius');
    run(scene, 0.3);
    expect(uniformOf(ring!, 'uRadius')).toBe(first);
    expect(visible(motes(scene))).toEqual([]);
  });
});

describe('a minion crumbling', () => {
  function crumbling(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'monster:1', { x: 10, z: 10 });
    place(combat.scene, 'monster:2', { x: 12, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }

  const inScene = (scene: WorldScene, model: THREE.Object3D): boolean => scene.scene.getObjectById(model.id) !== undefined;
  const height = (model: THREE.Object3D): number => model.getWorldPosition(new THREE.Vector3()).y;

  it('closes a ring of grave light in on its feet, motes rising, as its body sinks out of sight with no fall, and is then gone', () => {
    const { scene, models } = crumbling();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    scene.crumbleEntity('monster:2');
    scene.tick(0.01);
    const [ring] = ringsIn(scene, SUMMON_COLOR);
    expect([ring!.position.x, ring!.position.z]).toEqual([12, 10]);
    const first = uniformOf(ring!, 'uRadius');
    expect(visible(motes(scene)).filter((mote) => (ringUniforms(mote)!['uColor']!.value as THREE.Color).getHex() === SUMMON_COLOR)).toHaveLength(1);
    const standing = height(models[1]!);
    run(scene, CRUMBLE_SECONDS / 2);
    expect(uniformOf(ring!, 'uRadius')).toBeLessThan(first);
    expect(height(models[1]!)).toBeLessThan(standing);
    expect(inScene(scene, models[1]!)).toBe(true);
    run(scene, CRUMBLE_SECONDS / 2);
    expect(inScene(scene, models[1]!)).toBe(false);
    expect(ringsIn(scene, SUMMON_COLOR)).toEqual([]);
    expect((play.mock.contexts as THREE.AnimationAction[]).map((action) => action.getClip().name)).not.toContain('Death_A');
  });

  it('fades its ring where it stands under reduced motion, with no mote rising, and takes the body at once', () => {
    const { scene, models } = crumbling({ reducedMotion: true });
    scene.crumbleEntity('monster:2');
    expect(inScene(scene, models[1]!)).toBe(false);
    scene.tick(0.01);
    const [ring] = ringsIn(scene, SUMMON_COLOR);
    const first = uniformOf(ring!, 'uRadius');
    run(scene, 0.3);
    expect(uniformOf(ring!, 'uRadius')).toBe(first);
    expect(visible(motes(scene))).toEqual([]);
  });

  it.each([
    [
      'in a stalled tab',
      (scene: WorldScene, hide: (ms: number) => void) => {
        hide(2000);
        scene.crumbleEntity('monster:2');
      },
    ],
    [
      'as a stall begins',
      (scene: WorldScene, hide: (ms: number) => void) => {
        scene.crumbleEntity('monster:2');
        scene.tick(0.01);
        hide(2000);
      },
    ],
  ] as const)('takes the body and its light at once %s', (_label, crumble) => {
    const { scene, models, hide } = crumbling();
    crumble(scene, hide);
    scene.tick(0.01);
    expect(inScene(scene, models[1]!)).toBe(false);
    expect(ringsIn(scene, SUMMON_COLOR)).toEqual([]);
    expect(visible(motes(scene))).toEqual([]);
  });
});

describe('a Shade', () => {
  const SHADE = 'summon:self';
  const ARRIVE = new THREE.AnimationClip('Arrive', 21 / 24, []);
  const RECALL = new THREE.AnimationClip('Recall', 18 / 24, []);

  /** The player, and a wolf by them, a frame drawn, with every play recorded. */
  function shadecaller() {
    const combat = combatScene({ clips: [...CLIPS, ARRIVE, RECALL] });
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'monster:1', { x: 13, z: 10 });
    combat.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const played = (): string[] =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === combat.models[2]).map((action) => action.getClip().name);
    const placeShade = (ownerId = 'self') => place(combat.scene, SHADE, { x: 11, z: 10 }, { kind: 'summon', characterModelId: 'shade', ownerId });
    return { ...combat, played, placeShade };
  }

  it('arrives beside the owner who just called it, a ring of dream violet swelling from its feet as they land, motes rising round it', () => {
    const { scene, played, placeShade } = shadecaller();
    scene.showAbility('self', 'call-shade', undefined);
    placeShade();
    expect(played().at(-1)).toBe('Arrive');
    run(scene, ARRIVE.duration * STRIKE_AT['Arrive']! - 0.02);
    expect(ringsIn(scene, DREAM_COLOR)).toEqual([]);
    run(scene, 0.04);
    const [ring] = ringsIn(scene, DREAM_COLOR);
    expect([ring!.position.x, ring!.position.z]).toEqual([11, 10]);
    expect(visible(motes(scene)).filter((mote) => (ringUniforms(mote)!['uColor']!.value as THREE.Color).getHex() === DREAM_COLOR)).toHaveLength(1);
  });

  it.each<[string, (scene: WorldScene) => void, string]>([
    ['with no call', () => {}, 'self'],
    ['called by another dreamer', (scene) => scene.showAbility('peer', 'call-shade', undefined), 'self'],
    ['called longer ago than the frame that brings it', (scene) => (scene.showAbility('self', 'call-shade', undefined), run(scene, 0.2)), 'self'],
  ])('stands where it comes into view %s', (_label, before, ownerId) => {
    const { scene, played, placeShade } = shadecaller();
    before(scene);
    placeShade(ownerId);
    run(scene, ARRIVE.duration);
    expect(played()).not.toContain('Arrive');
    expect(ringsIn(scene, DREAM_COLOR)).toEqual([]);
  });

  it("sounds the call at the Shade it brings as its feet land, not at its owner's cast, and nothing for a Shade that comes into view any other way", () => {
    const { scene, placeShade } = shadecaller();
    const ear = listening(scene);
    scene.showAbility('self', 'call-shade', undefined);
    expect(heardOf(ear, 'ability')).toEqual([]);
    placeShade();
    const call = { kind: 'ability', entityId: SHADE, abilityId: 'call-shade', landsIn: ARRIVE.duration * STRIKE_AT['Arrive']! };
    expect(heardOf(ear, 'ability').map(({ event }) => event)).toEqual([call]);
    run(scene, 0.2);
    scene.removeEntity(SHADE);
    placeShade();
    run(scene, ARRIVE.duration);
    expect(heardOf(ear, 'ability').map(({ event }) => event)).toEqual([call]);
  });

  it('plays its recall as its owner recalls it, a ring of dream violet closing in on its feet as it lifts off', () => {
    const { scene, played, placeShade } = shadecaller();
    placeShade();
    scene.tick(0.01);
    scene.showAbility('self', 'recall-shade', undefined);
    expect(played().at(-1)).toBe('Recall');
    run(scene, RECALL.duration * STRIKE_AT['Recall']! - 0.02);
    expect(ringsIn(scene, DREAM_COLOR)).toEqual([]);
    run(scene, 0.04);
    const [ring] = ringsIn(scene, DREAM_COLOR);
    const first = uniformOf(ring!, 'uRadius');
    run(scene, 0.3);
    expect(uniformOf(ring!, 'uRadius')).toBeLessThan(first);
  });

  it('falls as the blow that felled it lands, though it leaves at once, and fades out over its fall from then', () => {
    const { scene, models, played, placeShade } = shadecaller();
    placeShade();
    scene.tick(0.01);
    scene.showBlow('monster:1', SHADE, true);
    scene.updateCondition(SHADE, 'fallen');
    scene.fadeEntity(SHADE);
    run(scene, BLADE_LANDS - 0.02);
    expect(played()).not.toContain('Death_A');
    run(scene, 0.04);
    expect(played()).toContain('Death_A');
    const material = (models[2]!.children[0] as THREE.SkinnedMesh).material as THREE.MeshStandardMaterial;
    expect(material.opacity).toBeGreaterThan(0.95);
    run(scene, 1.4);
    expect(scene.scene.getObjectById(models[2]!.id)).toBeDefined();
    run(scene, 0.15);
    expect(scene.scene.getObjectById(models[2]!.id)).toBeUndefined();
  });

  it('is heard in its own voice: its hurt on an ethereal body, and its punch landing a spectral blow', () => {
    const { scene, placeShade } = shadecaller();
    placeShade();
    scene.tick(0.01);
    const played = boundSounds(scene);
    scene.showBlow('monster:1', SHADE, true);
    run(scene, 0.5);
    expect(played.map(([cueId]) => cueId)).toContain('creature-shade-hurt');
    expect(played.map(([cueId]) => cueId)).not.toContain('creature-ghost-hurt');
    expect(scene.soundSubject(SHADE)).toMatchObject({ kind: 'monster', monsterKind: 'shade' });
  });
});

/** The clips of spring's bosses, the Nurse Bee, and Ver's bud, as long as the pack's, with a fall but no swing, so a blow of theirs lands at once. */
const BOSS_CLIPS = (
  [
    ['Idle', 8],
    ['Call', 3],
    ['Rouse', 2],
    ['Wake', 2.5],
    ['Feed', 1],
    ['HitReact', 0.75],
    ['Death', 3],
    ['Sting', 2.5],
    ['WingGust', 5],
    ['Choke', 5],
    ['Bloom', 4.5],
    ['Fling', 2.75],
    ['SpentEnter', 0.5],
    ['SpentHold', 5],
    ['SpentRecover', 0.5],
    ['Burst', 32 / 24],
  ] as const
).map(([name, seconds]) => new THREE.AnimationClip(name, seconds, []));

/** The bones the boss looks anchor to: Gorged's glow on the Queen's abdomen and Overgrown's sprigs on Ver. */
const BOSS_BONES = ['Abdomen2', 'CollarL', 'CollarR', 'ForearmL', 'ForearmR', 'HandL', 'HandR', 'Chest', 'Head'];

describe("spring's bosses", () => {
  /** The player, a boss of `kind` before them, and the nurse a Queen calls, a frame drawn, with every play recorded. */
  function bossFight(kind: 'hive-queen' | 'ver', options: { reducedMotion?: boolean; clips?: THREE.AnimationClip[] } = {}) {
    const combat = combatScene({ clips: BOSS_CLIPS, bones: BOSS_BONES, ...options });
    place(combat.scene, 'self', { x: 14, z: 10 });
    place(combat.scene, 'monster:1', { x: 10, z: 10 }, { characterModelId: kind });
    combat.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const played = (model: THREE.Object3D): string[] =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === model).map((action) => action.getClip().name);
    const actionOf = (model: THREE.Object3D, clip: string): THREE.AnimationAction | undefined =>
      (play.mock.contexts as THREE.AnimationAction[]).findLast((action) => action.getRoot() === model && action.getClip().name === clip);
    return { ...combat, boss: combat.models[1]!, play, played, actionOf, ear: listening(combat.scene) };
  }

  const BUD = { id: 'telegraph-1', casterId: 'monster:1', kind: 'bud', x: 16, z: 10, heading: 90, seconds: 9, totalSeconds: 9 } as const;
  /** Fling's release, where the bud leaves Ver's hand. */
  const RELEASE = 2.75 * STRIKE_AT['Fling']!;

  describe("Ver's flung blow", () => {
    const FLIGHT_SECONDS = 0.9;
    const LASH = new THREE.AnimationClip('Punch', 1.375, []);
    /** When her briar strikes, which flings the thorn. */
    const FLUNG = LASH.duration * STRIKE_AT[LASH.name]!;

    /** Ver with a thorn flung at the player 4 m east of her. */
    function flinging() {
      const fight = bossFight('ver', { clips: [...BOSS_CLIPS, LASH] });
      const lashes = () => fight.played(fight.boss).filter((clip) => clip === LASH.name).length;
      fight.scene.showBlowFlung('monster:1', 'self', FLIGHT_SECONDS);
      return { ...fight, lashes, head: () => ringUniforms(visible(flungBlows(fight.scene))[0]!)!['uHead']!.value as THREE.Vector3 };
    }

    it('lashes out, sends a thorn as the briar strikes, and lands the blow that comes as the thorn arrives, with no second swing', () => {
      const { scene, lashes, head, ear } = flinging();
      expect(lashes()).toBe(1);
      expect(heardOf(ear, 'blowFlung').map(({ event }) => event.landsIn)).toEqual([expect.closeTo(FLUNG, 5)]);
      run(scene, FLUNG - 0.02);
      expect(visible(flungBlows(scene))).toEqual([]);
      run(scene, 0.04);
      expect(head().x).toBeLessThan(11);
      run(scene, (FLIGHT_SECONDS - FLUNG) / 2);
      expect(head().x).toBeCloseTo(12, 0);
      // The blow comes a little before the thorn is drawn arriving, and waits for it.
      run(scene, (FLIGHT_SECONDS - FLUNG) / 2 - 0.08);
      scene.showBlow('monster:1', 'self', true);
      expect(visible(sparks(scene))).toEqual([]);
      run(scene, 0.1);
      expect(visible(sparks(scene))).not.toEqual([]);
      expect(head().x).toBeCloseTo(14, 1);
      run(scene, 0.4);
      expect(visible(flungBlows(scene))).toEqual([]);
      expect(lashes()).toBe(1);
    });

    it('glances off whom it missed, to the side and down, before it is gone', () => {
      const { scene, head } = flinging();
      run(scene, FLIGHT_SECONDS);
      const height = head().y;
      scene.showBlow('monster:1', 'self', false);
      run(scene, 0.12);
      expect(head().x).toBeGreaterThan(14.5);
      expect(Math.abs(head().z - 10)).toBeGreaterThan(0.3);
      run(scene, 0.15);
      expect(head().y).toBeLessThan(height);
      expect(visible(sparks(scene))).toEqual([]);
      run(scene, 0.8);
      expect(visible(flungBlows(scene))).toEqual([]);
    });

    it('is forgotten as the tab stalls, so her next strike in reach swings rather than landing it', () => {
      const { scene, lashes, hide } = flinging();
      // A blow in flight is waited for longer than this stall lasts.
      hide(1600);
      scene.tick(0.01);
      scene.showBlow('monster:1', 'self', true);
      expect(lashes()).toBe(2);
    });

    it('is gone as it arrives when no blow comes, and her next strike in reach swings again', () => {
      const { scene, lashes } = flinging();
      run(scene, FLIGHT_SECONDS + 1.2);
      expect(visible(flungBlows(scene))).toEqual([]);
      scene.showBlow('monster:1', 'self', true);
      expect(lashes()).toBe(2);
    });
  });

  describe("Ver's buds", () => {
    it('flings the first bud of a flight, throws it from her hand at the release to its point, and grows it through Idle so the clip ends as the bud fills', () => {
      const { scene, models, boss, played, actionOf } = bossFight('ver');
      scene.showTelegraph(BUD);
      expect(played(boss)).toEqual(['Fling']);
      run(scene, RELEASE + 0.05);
      const bud = models.at(-1)!;
      expect(bud).not.toBe(boss);
      const holder = bud.parent!;
      expect(holder.visible).toBe(true);
      expect(holder.position.y).toBeGreaterThan(1);
      run(scene, 0.8);
      expect([holder.position.x, holder.position.y, holder.position.z]).toEqual([16, 0, 10]);
      run(scene, 1);
      const idle = actionOf(bud, 'Idle')!;
      // 9 s from the fling it fills, so its 8 s Idle is about 2.6 s in.
      expect(idle.time).toBeCloseTo(8 - (9 - (RELEASE + 1.86)), 1);
      // A later bud of the flight is flung by the first's fling alone.
      scene.showTelegraph({ ...BUD, id: 'telegraph-2', x: 15, z: 12, seconds: 12 - (RELEASE + 1.86), totalSeconds: 12 });
      expect(played(boss).filter((clip) => clip === 'Fling')).toHaveLength(1);
    });

    it('fills its circle round like a clock from its landing, pink, and green while a dreamer stands in it', () => {
      const { scene } = bossFight('ver');
      scene.showTelegraph(BUD);
      run(scene, RELEASE + 0.5);
      expect(filling(scene)).toEqual([]);
      run(scene, 0.5);
      const [circle] = filling(scene);
      expect(uniformOf(circle!, 'uSweep')).toBe(1);
      expect((ringUniforms(circle!)!['uColor']!.value as THREE.Color).getHex()).toBe(0xf788b2);
      place(scene, 'peer', { x: 16.5, z: 10 });
      scene.tick(0.01);
      expect((ringUniforms(circle!)!['uColor']!.value as THREE.Color).getHex()).toBe(0x66ff9a);
    });

    it('stays pink round a dreamer whom a Choke is about to strike there, who has to leave it', () => {
      const { scene } = bossFight('ver');
      scene.showTelegraph(BUD);
      run(scene, RELEASE + 1);
      place(scene, 'peer', { x: 16.5, z: 10 });
      scene.showTelegraph({ ...BUD, id: 'choke', kind: 'choke', x: 16.5, seconds: 4, totalSeconds: 4 });
      scene.tick(0.01);
      const circle = filling(scene).find((area) => uniformOf(area, 'uSweep') === 1);
      expect((ringUniforms(circle!)!['uColor']!.value as THREE.Color).getHex()).toBe(0xf788b2);
    });

    it.each([
      ['opened', 'Bloom', 0, 4],
      ['burst', 'Burst', 11 / 24, 32 / 24 - 11 / 24],
    ] as const)('plays its model on as it %s, from %s at %s s, its area ending with no flare, and takes it away %s s on', (outcome, clip, from, lasts) => {
      const { scene, models, actionOf } = bossFight('ver');
      scene.showTelegraph({ ...BUD, seconds: 4 });
      run(scene, 1);
      const bud = models.at(-1)!;
      scene.showBudOutcome(BUD.id, outcome);
      expect(actionOf(bud, clip)!.time).toBeCloseTo(from, 5);
      scene.tick(0.01);
      expect(visible(circles(scene))).toEqual([]);
      expect(ringsIn(scene, TELEGRAPH_COLOR)).toEqual([]);
      run(scene, lasts - 0.1);
      expect(bud.parent!.visible).toBe(true);
      run(scene, 0.2);
      expect(bud.parent!.visible).toBe(false);
    });

    it('takes a bud away with no outcome once Ver is driven off', () => {
      const { scene, models } = bossFight('ver');
      scene.showTelegraph({ ...BUD, seconds: 4 });
      run(scene, 0.5);
      scene.updateCondition('monster:1', 'fallen');
      scene.tick(0.01);
      expect(models.at(-1)!.parent!.visible).toBe(false);
    });

    it("sounds the fling at its release, the first bud's swell once over the last eight seconds before it fills, entered part-way as it lands, and each bud's outcome at its point", () => {
      const { scene } = bossFight('ver');
      const played = boundSounds(scene);
      scene.showTelegraph(BUD);
      scene.showTelegraph({ ...BUD, id: 'telegraph-2', x: 15, z: 12, seconds: 12, totalSeconds: 12 });
      const fling = played.filter(([cue]) => cue.startsWith('boss-ver-bud'));
      expect(fling.map(([cue, request]) => [cue, request.landsIn])).toEqual([
        ['boss-ver-bud-cast', 0],
        ['boss-ver-bud', RELEASE],
      ]);
      run(scene, RELEASE + 0.7);
      expect(played.filter(([cue]) => cue === 'boss-ver-bud-swell')).toEqual([]);
      run(scene, 0.2);
      const swells = played.filter(([cue]) => cue === 'boss-ver-bud-swell');
      expect(swells).toHaveLength(1);
      expect(swells[0]![1]).toMatchObject({ fromStart: true, subject: 'telegraph-1' });
      // It lands 2.5 s after the fling, 6.5 s before it fills.
      expect(swells[0]![1].landsIn).toBeCloseTo(6.5 - 8, 1);
      run(scene, 7);
      expect(played.filter(([cue]) => cue === 'boss-ver-bud-swell')).toHaveLength(1);
      scene.showBudOutcome('telegraph-1', 'opened');
      scene.showBudOutcome('telegraph-2', 'burst');
      expect(played.slice(-2).map(([cue, request]) => [cue, request.subject])).toEqual([
        ['boss-ver-bud-opened', 'telegraph-1'],
        ['boss-ver-bud-burst', 'telegraph-2'],
      ]);
      expect(scene.groundPositionOf('telegraph-2')).toEqual({ x: 15, z: 12 });
    });
  });

  describe('a slump', () => {
    it('slumps a frame after the effect is laid, holds, and recovers to end with it, sounding as it slumps', () => {
      const { scene, boss, played } = bossFight('hive-queen');
      const sounds = boundSounds(scene);
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
      expect(played(boss)).toEqual([]);
      run(scene, 0.06);
      expect(played(boss)).toEqual(['SpentEnter']);
      expect(sounds.map(([cue]) => cue)).toEqual(['boss-hive-queen-spent']);
      run(scene, 0.5);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold']);
      run(scene, 3.9);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold']);
      run(scene, 0.1);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold', 'SpentRecover']);
    });

    it('slumps and sounds once for an effect list sent again with another effect added', () => {
      const { scene, boss, played } = bossFight('hive-queen');
      const sounds = boundSounds(scene);
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
      run(scene, 0.1);
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 4.9 }, { effectId: 'gorged-1' }]);
      run(scene, 0.6);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold']);
      expect(sounds.map(([cue]) => cue)).toEqual(['boss-hive-queen-spent']);
    });

    it('holds a slump told of under way at once, with no sound', () => {
      const { scene, boss, played } = bossFight('hive-queen');
      const sounds = boundSounds(scene);
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 3 }]);
      scene.tick(0.01);
      expect(played(boss)).toEqual(['SpentHold']);
      expect(sounds).toEqual([]);
    });

    it("plays no flinch for a blow on the slump, and recovers into the next move's cast, which starts part-way so its release still falls on the strike", () => {
      const { scene, boss, played, actionOf } = bossFight('hive-queen');
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
      run(scene, 1);
      scene.showBlow('self', 'monster:1', true);
      run(scene, 0.5);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold']);
      scene.showTelegraph({ id: 'telegraph-2', casterId: 'monster:1', kind: 'wing-gust', x: 10, z: 10, heading: 0, seconds: 4, totalSeconds: 4 });
      scene.tick(0.01);
      expect(played(boss)).toEqual(['SpentEnter', 'SpentHold', 'SpentRecover']);
      run(scene, 0.5);
      expect(played(boss).at(-1)).toBe('WingGust');
      expect(actionOf(boss, 'WingGust')!.time).toBeCloseTo(0.5, 1);
    });

    it('sounds Full Bloom in place of the slump it brings', () => {
      const { scene } = bossFight('ver');
      const sounds = boundSounds(scene);
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 6 }]);
      scene.showBossMoment('monster:1', 'fullBloom');
      run(scene, 0.2);
      expect(sounds.map(([cue]) => cue)).toEqual(['boss-ver-full-bloom']);
    });

    it("stills the Queen's wings from a little into the slump until it recovers", () => {
      const { scene, ear } = bossFight('hive-queen');
      scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
      run(scene, 0.2);
      expect(ear.standing.map(({ entityId }) => entityId)).toEqual(['monster:1']);
      run(scene, 0.3);
      expect(ear.standing).toEqual([]);
      run(scene, 4.1);
      expect(ear.standing.map(({ entityId }) => entityId)).toEqual(['monster:1']);
    });
  });

  describe("the Queen's moments", () => {
    it('plays her call from the call, the cast sounding until it lands at the release, where her nurses come with no grave light', () => {
      const { scene, boss, played } = bossFight('hive-queen');
      const sounds = boundSounds(scene);
      place(scene, 'monster:2', { x: 14, z: 5 }, { characterModelId: 'nurse-bee' });
      scene.showBossMoment('monster:1', 'call');
      expect(played(boss)).toEqual(['Call']);
      expect(sounds.map(([cue, request]) => [cue, request.landsIn])).toEqual([
        ['boss-hive-queen-call-cast', 0],
        ['boss-hive-queen-call', 2],
      ]);
      scene.showSummoned('monster:2');
      scene.tick(0.01);
      expect(ringsIn(scene, SUMMON_COLOR)).toEqual([]);
    });

    it('rouses her at a phase and as her fight begins, crying out each time', () => {
      const { scene, boss, played } = bossFight('hive-queen', { clips: BOSS_CLIPS.filter((clip) => clip.name !== 'Wake') });
      const sounds = boundSounds(scene);
      scene.showNotice('monster:1');
      run(scene, 2.5);
      scene.showBossMoment('monster:1', 'rouse');
      expect(played(boss).filter((clip) => clip !== 'Idle')).toEqual(['Rouse', 'Rouse']);
      expect(sounds.map(([cue]) => cue)).toEqual(['creature-hive-queen-aggro', 'creature-hive-queen-aggro']);
    });

    it("wakes no other nightmare that carries a `Wake` of its own, as the Lantern Moth's from its sleep", () => {
      const { scene, models, played } = bossFight('hive-queen');
      place(scene, 'monster:2', { x: 14, z: 5 }, { characterModelId: 'lantern-moth' });
      scene.tick(0.01);
      const sounds = boundSounds(scene);
      scene.showNotice('monster:2');
      expect(sounds.map(([cue]) => cue)).toEqual(['creature-lantern-moth-aggro']);
      expect(played(models.at(-1)!)).not.toContain('Wake');
    });

    it('feeds her: both play their feed together, which sounds as their mandibles meet, and the nurse stays whole through it, then fades and is gone', () => {
      const { scene, models, played } = bossFight('hive-queen');
      place(scene, 'monster:2', { x: 10.8, z: 10 }, { characterModelId: 'nurse-bee' });
      const nurse = models.at(-1)!;
      scene.tick(0.01);
      const sounds = boundSounds(scene);
      scene.feedEntity('monster:2', 'monster:1');
      expect(played(models[1]!)).toEqual(['Feed']);
      expect(played(nurse).at(-1)).toBe('Feed');
      expect(sounds.map(([cue, request]) => [cue, request.subject, request.landsIn])).toEqual([['boss-hive-queen-feed', 'monster:1', 11 / 24]]);
      const opacity = (): number => ((nurse.children[0] as THREE.Mesh).material as THREE.Material).opacity;
      run(scene, 0.6);
      expect(opacity()).toBe(1);
      run(scene, 0.2);
      expect(opacity()).toBeLessThan(1);
      run(scene, 0.3);
      expect(scene.scene.getObjectById(nurse.id)).toBeUndefined();
    });

    it('plays no feed on her while a cast holds her, so the Sting goes on', () => {
      const { scene, boss, played } = bossFight('hive-queen');
      place(scene, 'monster:2', { x: 10.8, z: 10 }, { characterModelId: 'nurse-bee' });
      scene.showTelegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'sting', x: 10, z: 10, heading: 90, seconds: 2, totalSeconds: 2 });
      run(scene, 0.5);
      expect(played(boss)).toEqual(['Sting']);
      scene.feedEntity('monster:2', 'monster:1');
      expect(played(boss)).toEqual(['Sting']);
    });
  });

  it('soothes Ver in place of a fall', () => {
    const { scene, boss, played } = bossFight('ver', {
      clips: [...BOSS_CLIPS.filter((clip) => clip.name !== 'Death'), new THREE.AnimationClip('Soothed', 4, [])],
    });
    scene.updateCondition('monster:1', 'fallen');
    run(scene, 0.1);
    expect(played(boss)).toEqual(['Soothed']);
  });

  describe('a fight state on the body', () => {
    /** The sheen drawn over the bodies, the flash hulls' color, leaving out the glows drawn with a texture. */
    const tintOf = (scene: WorldScene): number[] =>
      visible(hulls(scene, THREE.FrontSide))
        .filter((mesh) => (mesh.material as THREE.MeshBasicMaterial).map === null)
        .map((mesh) => (mesh.material as THREE.MeshBasicMaterial).color.getHex());
    const glows = (scene: WorldScene, color: number) =>
      visible(effects(scene).children).filter(
        (child): child is THREE.Mesh => (child as THREE.Mesh).isMesh && ((child as THREE.Mesh).material as THREE.MeshBasicMaterial).color?.getHex() === color,
      );

    it('draws Royal Jelly on a dreamer as a golden sheen with six motes rising, sounding its boon as it is laid, and none for one told of under way', () => {
      const { scene } = bossFight('hive-queen');
      place(scene, 'peer', { x: 12, z: 12 });
      scene.tick(0.01);
      const sounds = boundSounds(scene);
      scene.showEffects('peer', [{ effectId: 'royal-jelly', seconds: 8 }]);
      run(scene, 0.3);
      expect(tintOf(scene)).toEqual([0xffac20]);
      const motes = visible(effects(scene).children).find((child) => child.children.length === 6)!;
      expect(visible(motes.children)).toHaveLength(6);
      expect(sounds.map(([cue, request]) => [cue, request.subject])).toEqual([['boss-hive-queen-jelly', 'peer']]);
      scene.showEffects('self', [{ effectId: 'royal-jelly', seconds: 4 }]);
      expect(sounds).toHaveLength(1);
      run(scene, 8);
      expect(tintOf(scene)).toEqual([]);
    });

    it('sounds Royal Jelly’s boon once for an effect list sent again with another effect added', () => {
      const { scene } = bossFight('hive-queen');
      place(scene, 'peer', { x: 12, z: 12 });
      scene.tick(0.01);
      const sounds = boundSounds(scene);
      scene.showEffects('peer', [{ effectId: 'royal-jelly', seconds: 8 }]);
      run(scene, 0.2);
      scene.showEffects('peer', [
        { effectId: 'royal-jelly', seconds: 7.8 },
        { effectId: 'renewing', seconds: 10 },
      ]);
      run(scene, 0.2);
      expect(sounds.map(([cue, request]) => [cue, request.subject])).toEqual([['boss-hive-queen-jelly', 'peer']]);
    });

    it('gives Royal Jelly’s motes back for another dreamer once a dreamer holding them leaves, and all of them for a new space', () => {
      const { scene } = bossFight('hive-queen');
      const dreamers = Array.from({ length: EFFECT_POOL_SIZES.jellyMotes + 1 }, (_, index) => `peer-${index}`);
      /** Where each set of motes showing rises, by the z of the dreamer it rises round. */
      const motesAt = () =>
        visible(effects(scene).children)
          .filter((child) => child.children.length === 6)
          .map((motes) => motes.position.z)
          .toSorted((a, b) => a - b);
      const jelly = (ids: readonly string[], from: number) => {
        ids.forEach((id, index) => place(scene, id, { x: 12, z: from + index }));
        scene.tick(0.01);
        for (const id of ids) scene.showEffects(id, [{ effectId: 'royal-jelly', seconds: 8 }]);
        run(scene, 0.3);
      };
      jelly(dreamers, 0);
      expect(motesAt()).toEqual([0, 1, 2, 3]);
      scene.removeEntity('peer-0');
      run(scene, 0.1);
      expect(motesAt()).toEqual([1, 2, 3, 4]);

      scene.enterSpace(new ClientWorld('outdoors', TEST_REGISTRY));
      expect(motesAt()).toEqual([]);
      jelly(dreamers, 10);
      expect(motesAt()).toEqual([10, 11, 12, 13]);
    });

    it('shows no motes under reduced motion', () => {
      const { scene } = bossFight('hive-queen', { reducedMotion: true });
      scene.showEffects('self', [{ effectId: 'royal-jelly', seconds: 8 }]);
      run(scene, 0.3);
      expect(tintOf(scene)).toEqual([0xffac20]);
      expect(visible(effects(scene).children).filter((child) => child.children.length === 6)).toEqual([]);
    });

    it("glows on the Queen's abdomen, wider and brighter with each Gorged stack, until the last is taken off", () => {
      const { scene, boss } = bossFight('hive-queen');
      scene.showEffects('monster:1', [{ effectId: 'gorged-1' }]);
      run(scene, 0.5);
      const [glow] = glows(scene, 0xff790e);
      const abdomen = boss.getObjectByName('Abdomen2')!.getWorldPosition(new THREE.Vector3());
      expect(glow!.position.distanceTo(abdomen)).toBeCloseTo(0, 5);
      const one = [glow!.scale.x, (glow!.material as THREE.MeshBasicMaterial).opacity];
      scene.showEffects('monster:1', [{ effectId: 'gorged-3' }]);
      scene.tick(0.01);
      expect(glow!.scale.x).toBeGreaterThan(one[0]!);
      expect((glow!.material as THREE.MeshBasicMaterial).opacity).toBeGreaterThan(one[1]!);
      expect(tintOf(scene)).toEqual([0xff6d08]);
      scene.showEffects('monster:1', []);
      scene.tick(0.01);
      expect(glows(scene, 0xff790e)).toEqual([]);
      expect(tintOf(scene)).toEqual([]);
    });

    it('grows ten sprigs from Ver while she is Overgrown, standing out from her bones', () => {
      const { scene } = bossFight('ver');
      scene.showEffects('monster:1', [{ effectId: 'overgrown' }]);
      run(scene, 0.5);
      const set = visible(effects(scene).children).find((child) => child.children.length === 10)!;
      expect(visible(set.children)).toHaveLength(10);
      expect(tintOf(scene)).toEqual([0x063e27]);
    });

    it('flickers pale once as Hunger is laid, and no more while it holds', () => {
      const { scene } = bossFight('hive-queen');
      scene.showEffects('monster:1', [{ effectId: 'hungry', seconds: 2.2 }]);
      scene.tick(0.01);
      expect(tintOf(scene)).toEqual([0xe7e1c4]);
      run(scene, 0.4);
      expect(tintOf(scene)).toEqual([]);
    });

    it('lets a hit flash white over the sheen, and the sheen back once it ends', () => {
      const { scene } = bossFight('ver');
      scene.showEffects('monster:1', [{ effectId: 'overgrown' }]);
      run(scene, 0.5);
      // The player carries no swing here, so the blow lands at once.
      scene.showBlow('self', 'monster:1', true);
      scene.tick(0.02);
      expect(tintOf(scene)).toEqual([0xffffff]);
      run(scene, 0.3);
      expect(tintOf(scene)).toEqual([0x063e27]);
    });
  });
});

describe('the Sunmane', () => {
  const CLIPS = (
    [
      ['Idle', 6],
      ['Death', 94 / 24],
      ['Melee_1H_Attack_Slice_Horizontal', 1],
      ['HitReact', 20 / 24],
      ['ChargeReady', 2.5],
      ['Charge', 1],
      ['Crash', 22 / 24],
      ['SpentHold', 2],
      ['SpentRecover', 28 / 24],
      ['Roar', 6.5],
    ] as const
  ).map(([name, seconds]) => new THREE.AnimationClip(name, seconds, []));
  /** A charge east down 6 m, over 5 m of which he runs, in 5/7 s. */
  const CHARGE = { id: 'telegraph-1', casterId: 'monster:1', kind: 'charge', x: 10, z: 10, heading: 90, reach: 6, seconds: 2.5, totalSeconds: 2.5 } as const;

  function sunmane() {
    const combat = combatScene({ clips: CLIPS, bones: ['ManeBib', 'Head'] });
    place(combat.scene, 'self', { x: 14, z: 14 });
    place(combat.scene, 'monster:1', { x: 10, z: 10 }, { characterModelId: 'sunmane' });
    combat.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const boss = combat.models[1]!;
    const played = (model = boss): string[] =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === model).map((action) => action.getClip().name);
    const sounds = boundSounds(combat.scene);
    const cues = (): string[] => sounds.map(([cue]) => cue);
    /** Runs `seconds` with him drawn at `at(elapsed)`, as the session draws a run. */
    const drawn = (seconds: number, at: (elapsed: number) => number): void => {
      for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.01) {
        combat.scene.updatePosition('monster:1', { x: at(elapsed), z: 10 }, 90, 90);
        combat.scene.tick(0.01);
      }
    };
    return { ...combat, boss, played, cues, drawn };
  }

  const passed = (scene: WorldScene): number[] =>
    visible(effects(scene).children).flatMap((child) => {
      const uniforms = ((child as THREE.Mesh).material as THREE.ShaderMaterial | undefined)?.uniforms;
      return uniforms?.['uPassed'] === undefined ? [] : [uniforms['uPassed'].value as number];
    });

  it('readies through his warning, gallops down the line, which goes out behind him, and stands again at its end', () => {
    const { scene, played, cues, drawn } = sunmane();
    scene.showTelegraph(CHARGE);
    expect(played()).toEqual(['ChargeReady']);
    expect(cues()).toEqual(['boss-sunmane-charge-cast']);
    run(scene, 2.45);
    expect(passed(scene)).toEqual([0]);
    drawn(0.1, () => 10);
    expect(played()).toEqual(['ChargeReady', 'Charge']);
    expect(cues()).toEqual(['boss-sunmane-charge-cast', 'boss-sunmane-charge']);
    drawn(0.4, (elapsed) => 10 + 7 * elapsed);
    expect(passed(scene)[0]).toBeCloseTo((7 * 0.39) / 6, 1);
    drawn(0.4, (elapsed) => Math.min(15, 12.8 + 7 * elapsed));
    expect(passed(scene)).toEqual([]);
    drawn(0.4, () => 15);
    expect(played().slice(0, 3)).toEqual(['ChargeReady', 'Charge', 'Idle']);
    expect(cues()).toHaveLength(2);
  });

  it('shows on a dreamer in his line as he is drawn reaching them, not on one beside it', () => {
    const { scene, models, played, drawn } = sunmane();
    place(scene, 'in-line', { x: 14, z: 10.5 }, { kind: 'peer' });
    place(scene, 'beside', { x: 14, z: 11.5 }, { kind: 'peer' });
    scene.showTelegraph(CHARGE);
    run(scene, 2.5);
    drawn(0.35, (elapsed) => 10 + 7 * elapsed);
    expect(played(models[2])).not.toContain('HitReact');
    drawn(0.1, (elapsed) => 12.5 + 7 * elapsed);
    expect(played(models[2])).toContain('HitReact');
    expect(played(models[3])).not.toContain('HitReact');
  });

  it('shows on everyone he ran over while one long frame drew him from before them to past them, at his start and his end as well', () => {
    const { scene, models, played } = sunmane();
    for (const [id, x] of [
      ['near', 10.5],
      ['midway', 13],
      ['last', 15.9],
    ] as const)
      place(scene, id, { x, z: 10.4 }, { kind: 'peer' });
    const caught = (): boolean[] => [2, 3, 4].map((index) => played(models[index]).includes('HitReact'));
    scene.showTelegraph(CHARGE);
    run(scene, 2.45);
    // Frames that end 2.1 m down the line, 4.2 m, and at its end, 5 m, which he comes to in 0.71 s.
    const frames = [
      [0.35, 12.1],
      [0.3, 14.2],
      [0.3, 15],
    ] as const;
    const shown = frames.map(([seconds, x]) => {
      scene.updatePosition('monster:1', { x, z: 10 }, 90, 90);
      scene.tick(seconds);
      return caught();
    });
    expect(shown).toEqual([
      [true, true, false],
      [true, true, false],
      [true, true, true],
    ]);
    expect(passed(scene)).toEqual([]);
  });

  it('shows on one at the very end of his line though his last frame drew him short of it', () => {
    const { scene, models, played } = sunmane();
    place(scene, 'last', { x: 15.9, z: 10.4 }, { kind: 'peer' });
    scene.showTelegraph(CHARGE);
    run(scene, 2.5);
    scene.updatePosition('monster:1', { x: 14.48, z: 10 }, 90, 90);
    scene.tick(0.64);
    expect(played(models[2])).not.toContain('HitReact');
    scene.tick(0.1);
    expect(played(models[2])).toContain('HitReact');
  });

  it("shows on none he had passed though he stands at the line's end by the first frame after he was told of on his way", () => {
    const { scene, models, played } = sunmane();
    place(scene, 'passed', { x: 13.5, z: 10.4 }, { kind: 'peer' });
    scene.updatePosition('monster:1', { x: 14.7, z: 10 }, 90, 90);
    scene.showTelegraph({ ...CHARGE, seconds: 0 });
    scene.updatePosition('monster:1', { x: 15, z: 10 }, 90, 90);
    scene.tick(0.5);
    expect(played()).toEqual(['Charge']);
    expect(played(models[2])).not.toContain('HitReact');
  });

  it('crashes into rock: his run ends there, the crash sounds as his brow meets it, and he lies down out of it until he gets up over its last second', () => {
    const { scene, played, cues, drawn } = sunmane();
    scene.showTelegraph(CHARGE);
    run(scene, 2.5);
    drawn(0.5, (elapsed) => 10 + 7 * elapsed);
    scene.showBossMoment('monster:1', 'crash');
    scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 6 }]);
    expect(passed(scene)).toEqual([]);
    expect(played()).toEqual(['ChargeReady', 'Charge', 'Crash']);
    expect(cues().slice(2)).toEqual(['boss-sunmane-crash']);
    run(scene, 0.8);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.2);
    expect(played().slice(2)).toEqual(['Crash', 'SpentHold']);
    run(scene, 3.7);
    expect(played().slice(2)).toEqual(['Crash', 'SpentHold']);
    run(scene, 0.3);
    expect(played().slice(2)).toEqual(['Crash', 'SpentHold', 'SpentRecover']);
  });

  it('enters a roar of his second half part-way into its clip and its breath, and lies down with no crash once it catches no one', () => {
    const { scene, played, cues } = sunmane();
    const start = vi.spyOn(THREE.AnimationAction.prototype, 'reset');
    scene.showTelegraph({ id: 'telegraph-2', casterId: 'monster:1', kind: 'roar', x: 10, z: 10, heading: 90, seconds: 3.4, totalSeconds: 3.4 });
    const roar = (start.mock.contexts as THREE.AnimationAction[]).find((action) => action.getClip().name === 'Roar')!;
    expect(roar.time).toBeCloseTo(1.1, 2);
    run(scene, 3.41);
    scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
    // It rings out first.
    run(scene, 0.7);
    expect(played()).toEqual(['Roar']);
    run(scene, 0.2);
    expect(played()).toEqual(['Roar', 'Crash']);
    expect(cues()).toEqual(['boss-sunmane-roar-cast', 'boss-sunmane-roar']);
  });

  it('takes a charge told of with nothing left of its warning as one he is running, without the sound of its start and with nothing shown on whom he has passed', () => {
    const { scene, models, played, cues, drawn } = sunmane();
    place(scene, 'passed', { x: 10.5, z: 10.4 }, { kind: 'peer' });
    place(scene, 'ahead', { x: 13.5, z: 10.4 }, { kind: 'peer' });
    scene.updatePosition('monster:1', { x: 12, z: 10 }, 90, 90);
    scene.showTelegraph({ ...CHARGE, seconds: 0 });
    drawn(0.1, (elapsed) => 12 + 7 * elapsed);
    expect([2, 3].map((index) => played(models[index]).includes('HitReact'))).toEqual([false, true]);
    expect(played()).toEqual(['Charge']);
    expect(passed(scene)[0]).toBeGreaterThan(2 / 6);
    expect(cues()).toEqual([]);
  });

  it('stands again out of a run or a slump that ended while the tab was hidden, or as he fell and stood up in one', () => {
    /** What he plays before and after `ends` ends the loop `begins` brings, a while after. */
    const around = (begins: 'charging' | 'spentHold', ends: (combat: ReturnType<typeof sunmane>) => void): unknown[] => {
      const combat = sunmane();
      const { scene } = combat;
      const plays = (): string | undefined => entityStateOf(scene, 'monster:1').oneShot?.kind;
      if (begins === 'charging') {
        scene.showTelegraph(CHARGE);
        run(scene, 2.5);
        combat.drawn(0.3, (elapsed) => 10 + 7 * elapsed);
      } else {
        scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
        run(scene, 2);
      }
      const before = plays();
      ends(combat);
      run(scene, 2);
      return [before, plays()];
    };

    expect(around('charging', ({ hide }) => hide(9000))).toEqual(['charging', undefined]);
    expect(
      around('charging', ({ scene, hide }) => {
        hide(2000);
        scene.showBossMoment('monster:1', 'crash');
        scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
        hide(9000);
        scene.showEffects('monster:1', []);
      }),
    ).toEqual(['charging', undefined]);
    expect(
      around('charging', ({ scene, hide }) => {
        hide(2000);
        scene.showBossMoment('monster:1', 'crash');
        scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
      }),
    ).toEqual(['charging', 'spentHold']);
    expect(around('spentHold', ({ hide }) => hide(9000))).toEqual(['spentHold', undefined]);
    expect(
      around('spentHold', ({ scene, hide }) => {
        hide(9000);
        scene.showEffects('monster:1', []);
      }),
    ).toEqual(['spentHold', undefined]);
    for (const begins of ['charging', 'spentHold'] as const) {
      expect(
        around(begins, ({ scene }) => {
          scene.showBlow('self', 'monster:1', true);
          scene.updateCondition('monster:1', 'fallen');
          scene.tick(0.01);
          expect(entityStateOf(scene, 'monster:1').oneShot?.kind, 'until the blow that felled him lands').toBe(begins);
          scene.updateCondition('monster:1', 'hale');
        }),
      ).toEqual([begins, undefined]);
    }
  });

  it('glows red in his mane with each Taste of Blood, apart from the Queen’s amber', () => {
    const { scene } = sunmane();
    const glow = (): THREE.MeshBasicMaterial | undefined =>
      visible(effects(scene).children)
        .map((child) => (child as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined)
        .find((material) => material?.color?.getHex() === 0xff3b1c);
    scene.showEffects('monster:1', [{ effectId: 'blood-1' }]);
    run(scene, 0.5);
    const one = glow()!.opacity;
    scene.showEffects('monster:1', [{ effectId: 'blood-3' }]);
    scene.tick(0.01);
    expect(glow()!.opacity).toBeGreaterThan(one);
    scene.showEffects('monster:1', []);
    scene.tick(0.01);
    expect(glow()).toBeUndefined();
  });
});

describe('the Werewolf', () => {
  it('drops onto all fours into its gallop and rears up as it stops, and walks upright with a plain blend', () => {
    const clips = (
      [
        ['Idle', 5],
        ['Walking_A', 0.58],
        ['Running_A', 0.5],
        ['DropToRun', 0.42],
        ['RearToStrike', 0.38],
      ] as const
    ).map(([name, seconds]) => new THREE.AnimationClip(name, seconds, []));
    const { scene, models } = combatScene({ clips });
    place(scene, 'monster:3', { x: 10, z: 10 }, { characterModelId: 'werewolf' });
    scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const played = (): string[] =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[0]).map((action) => action.getClip().name);
    let x = 10;
    const travel = (seconds: number): void => {
      for (let elapsed = 0; elapsed < seconds; elapsed += 0.02) {
        x += 0.05;
        scene.updatePosition('monster:3', { x, z: 10 }, 90, 90);
        scene.tick(0.02);
      }
    };
    scene.updateGait('monster:3', 'run');
    travel(0.1);
    expect(played()).toEqual(['DropToRun']);
    travel(0.5);
    expect(played()).toEqual(['DropToRun', 'Running_A']);
    run(scene, 0.8);
    expect(played()).toEqual(['DropToRun', 'Running_A', 'RearToStrike', 'Idle']);
    scene.updateGait('monster:3', 'walk');
    travel(0.3);
    expect(played().at(-1)).toBe('Walking_A');
    expect(played().filter((clip) => clip === 'DropToRun')).toHaveLength(1);
  });

  it('lands its swing at its own paw, frame 4 of its 32-frame slice, not the slice’s shared share', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:3', { x: 10.6, z: 10 }, { characterModelId: 'werewolf' });
    scene.tick(0.01);
    const ear = listening(scene);
    scene.showBlow('monster:3', 'self', true);
    expect(heardOf(ear, 'swing').map(({ event }) => event.landsIn)).toEqual([(CLIP_SECONDS * 4) / 32]);
  });
});

describe('a nightmare that lies in wait', () => {
  /** The clips of the Reed Crocodile, and of the Horned Viper, which has none to hide by. */
  const CROCODILE = { hidden: 'Submerged', out: 'Surface', clips: ['Submerged', 'Surface', 'Sink'] };
  const VIPER = { hidden: 'Buried', out: 'Emerge', clips: ['Buried', 'Emerge'] };

  function lying(characterModelId: string, own: readonly string[]) {
    const clips = ['Idle', 'Walking_A', 'Running_A', 'Punch', 'HitReact', ...own].map(
      (name) => new THREE.AnimationClip(name, name === 'HitReact' ? 0.5 : 1, []),
    );
    const { scene } = combatScene({ clips });
    place(scene, 'self', { x: 11, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10 }, { characterModelId, gait: 'walk' });
    const drawn = (): string => entityStateOf(scene, 'monster:1').action!.getClip().name;
    return { scene, drawn };
  }

  it.each([
    ['horned-viper', VIPER],
    ['reed-crocodile', CROCODILE],
  ])('lies hidden from the frame it is placed at a walk, and comes out as its gait changes: %s', (characterModelId, { hidden, out, clips }) => {
    const { scene, drawn } = lying(characterModelId, clips);
    const played = boundSounds(scene);
    expect(drawn()).toBe(hidden);
    run(scene, 1.5);
    expect(drawn()).toBe(hidden);
    expect(played).toEqual([]);
    scene.updateGait('monster:1', 'run');
    run(scene, 0.1);
    expect(drawn()).toBe(out);
    run(scene, 1);
    expect(drawn()).toBe('Idle');
    expect(played.map(([cueId]) => cueId)).toEqual([`creature-${characterModelId}-${out.toLowerCase()}`]);
  });

  it('is placed standing while it is in a fight', () => {
    const { scene } = lying('horned-viper', VIPER.clips);
    place(scene, 'monster:2', { x: 14, z: 10 }, { characterModelId: 'horned-viper', gait: 'run' });
    expect(entityStateOf(scene, 'monster:2').action!.getClip().name).toBe('Idle');
  });

  it('hides again at rest: the crocodile sinks, and the viper blends into the sand', () => {
    const crocodile = lying('reed-crocodile', CROCODILE.clips);
    crocodile.scene.updateGait('monster:1', 'run');
    run(crocodile.scene, 1.5);
    crocodile.scene.updateGait('monster:1', 'walk');
    run(crocodile.scene, 0.1);
    expect(crocodile.drawn()).toBe('Sink');
    run(crocodile.scene, 1);
    expect(crocodile.drawn()).toBe('Submerged');

    const viper = lying('horned-viper', VIPER.clips);
    viper.scene.updateGait('monster:1', 'run');
    run(viper.scene, 1.5);
    viper.scene.updateGait('monster:1', 'walk');
    run(viper.scene, HIDE_SECONDS / 2);
    expect(viper.drawn()).toBe('Buried');
    const weight = entityStateOf(viper.scene, 'monster:1').action!.getEffectiveWeight();
    expect(weight).toBeGreaterThan(0.3);
    expect(weight).toBeLessThan(0.9);
  });

  it('plays no flinch while it lies or comes out, and one once it stands', () => {
    const { scene, drawn } = lying('horned-viper', VIPER.clips);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.4);
    expect(drawn()).toBe('Buried');
    scene.updateGait('monster:1', 'run');
    run(scene, 0.05);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.4);
    expect(drawn()).toBe('Emerge');
    run(scene, 1);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.3);
    expect(drawn()).toBe('HitReact');
  });
});

describe('the reduced-motion setter', () => {
  it('stills the rim of an area and ends a shake under way as motion is reduced, and beats the rim again as it is allowed', () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10.6, z: 10 });
    scene.tick(0.01);
    const effectsOf = (
      scene as unknown as { effects: { setReducedMotion(reduced: boolean): void; shakeOffset(camera: THREE.Camera, out: THREE.Vector3): void } }
    ).effects;
    scene.showBlow('monster:1', 'self', true);
    scene.showTelegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'wail', x: 10, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 });
    run(scene, 0.3);
    effectsOf.setReducedMotion(true);
    const offset = new THREE.Vector3(1, 1, 1);
    effectsOf.shakeOffset(scene.camera, offset);
    expect(offset.length()).toBe(0);
    run(scene, 0.1);
    expect(uniformOf(visible(circles(scene))[0]!, 'uBeat')).toBe(0);
    effectsOf.setReducedMotion(false);
    const beats = new Set<number>();
    for (let tick = 0; tick < 10; tick += 1) {
      scene.tick(0.02);
      beats.add(uniformOf(visible(circles(scene))[0]!, 'uBeat'));
    }
    expect(beats.size).toBeGreaterThan(1);
  });
});

describe('the pools and the programs', () => {
  let buds = 0;

  /** Every ability and a hit, on the same bodies, once through, and every boss look. */
  function everything(scene: WorldScene): void {
    buds += 1;
    scene.showEffects('peer', [{ effectId: 'royal-jelly', seconds: 8 }]);
    scene.showEffects('monster:1', [
      { effectId: 'gorged-2' },
      { effectId: 'overgrown' },
      { effectId: 'hungry', seconds: 2.2 },
      { effectId: 'creeping-dark', seconds: 12 },
      { effectId: 'cold-grasp', seconds: 2 },
    ]);
    scene.showTelegraph({ id: `bud-${buds}`, casterId: 'monster:1', kind: 'bud', x: 12, z: 12, heading: 90, seconds: 1, totalSeconds: 11 });
    scene.showBlow('self', 'monster:1', true, false, undefined, 0, { amount: 12 });
    scene.showBlow('monster:1', 'self', true, false, undefined, 0, { amount: 9, crit: true });
    scene.showLanded({ targetId: 'monster:1', kind: 'harm', amount: 20 });
    scene.showHealthLow();
    scene.showAbility('self', 'cleave', undefined);
    scene.showBlow('self', 'monster:1', true);
    scene.showBlow('self', 'monster:1', true, false, 'offHand');
    scene.showAbility('self', 'challenge', undefined);
    scene.showAbility('self', 'brace', undefined);
    scene.showAbility('self', 'lunge', 'monster:1');
    scene.showAbility('self', 'rally', undefined);
    scene.showAbility('self', 'shield-wall', undefined);
    scene.showBlow('self', 'monster:1', false);
    scene.showMend('peer', { amount: 7 });
    scene.showAbility('self', 'renewal', 'peer');
    scene.showAbility('self', 'radiance', undefined);
    scene.showAbility('self', 'calm', undefined);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    scene.showRaising('peer', { progress: 0.2, seconds: 3 });
    run(scene, 0.5, 0.05);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'done' });
    scene.showRaising('peer', undefined);
    scene.showAbility('self', 'ward', 'peer');
    scene.showAbility('self', 'weaken', 'monster:1');
    scene.showAbility('self', 'bind', 'monster:1');
    scene.showAbility('self', 'dream-bolt', 'monster:1');
    scene.showAbility('self', 'creeping-dark', 'monster:1');
    scene.showAbility('self', 'veil', undefined);
    run(scene, 0.4, 0.05);
    scene.showBlow('monster:1', 'peer', true);
    scene.showTelegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'wail', x: 10, z: 10.8, heading: 0, seconds: 0.5, totalSeconds: 2.5 });
    scene.showSummoned('monster:1');
    run(scene, 0.6, 0.05);
    scene.showBudOutcome(`bud-${buds}`, 'opened');
    run(scene, 0.1, 0.05);
  }

  function fight(): WorldScene {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    place(scene, 'peer', { x: 11, z: 10 });
    return scene;
  }

  /** GLSL leaves a step whose edges are the other way round undefined, so it may draw differently from one GPU to the next. */
  it('gives every smooth step its edges in order', () => {
    const scene = fight();
    everything(scene);
    for (const kind of ['noon', 'bloom', 'roar'] as const) {
      scene.showTelegraph({ id: `telegraph-${kind}`, casterId: 'monster:1', kind, x: 10, z: 10.8, heading: 0, seconds: 1, totalSeconds: 1 });
    }
    run(scene, 0.1);
    const edges = new Set<string>();
    effects(scene).traverse((object) => {
      const { material } = object as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      const shaders = material?.isShaderMaterial === true ? `${material.vertexShader}${material.fragmentShader}` : '';
      for (const [, from, to] of shaders.matchAll(/smoothstep\(\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*,/g)) edges.add(`${from} to ${to}`);
    });
    expect(edges.size).toBeGreaterThan(10);
    expect([...edges].filter((edge) => Number(edge.split(' to ')[0]) >= Number(edge.split(' to ')[1]))).toEqual([]);
  });

  it('hands out the oldest mesh again past each pool size, so a long fight draws no more meshes', () => {
    const scene = fight();
    // More nightmares north of the fight than there are marks, for Challenge to reach.
    for (let index = 0; index <= EFFECT_POOL_SIZES.marks; index += 1) place(scene, `monster:north-${index}`, { x: 7 + index * 0.7, z: 7.5 });
    for (let round = 0; round < 20; round += 1) everything(scene);
    const drawn = [...effects(scene).children];
    expect(arcs(scene).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.swingArcs + EFFECT_POOL_SIZES.cleaveArcs + EFFECT_POOL_SIZES.bladeTrails);
    expect(sparks(scene)).toHaveLength(EFFECT_POOL_SIZES.sparks);
    expect(marks(scene)).toHaveLength(EFFECT_POOL_SIZES.marks);
    expect(visible(marks(scene))).toHaveLength(EFFECT_POOL_SIZES.marks);
    // Cold Grasp's flakes are motes too, one set on the one nightmare it holds.
    expect(motes(scene)).toHaveLength(EFFECT_POOL_SIZES.motes + EFFECT_POOL_SIZES.streams + 1);
    expect(wallPanes(scene).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.wallPanes);
    expect(combatTexts(scene)).toHaveLength(COMBAT_TEXT_POOL_SIZE);
    expect(shells(scene).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.shells);
    expect(bolts(scene)).toHaveLength(EFFECT_POOL_SIZES.bolts);
    expect(cracks(scene)).toHaveLength(EFFECT_POOL_SIZES.cracks);
    expect(tethers(scene).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.tethers);
    expect(domes(scene)).toHaveLength(EFFECT_POOL_SIZES.domes);
    expect(circles(scene).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.telegraphs);
    const groupsOf = (size: number) => effects(scene).children.filter((child) => child.type === 'Group' && child.children.length === size);
    expect(groupsOf(1).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.buds);
    expect(groupsOf(6).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.jellyMotes);
    expect(groupsOf(10).length).toBeLessThanOrEqual(EFFECT_POOL_SIZES.sprigs);

    for (let round = 0; round < 20; round += 1) everything(scene);
    expect(effects(scene).children).toHaveLength(drawn.length);
    expect(effects(scene).children.every((child, index) => child === drawn[index])).toBe(true);
  });

  it("keeps a Pool of Light's rings for its seconds whatever passing rings come, draws it afresh when told again, and lets it go at none left", () => {
    // Its points lie clear of every body, so no passing ring at someone's feet lies there too.
    const scene = fight();
    const before = new Set(rings(scene));
    scene.showPoolOfLight({ id: 'pool-1', x: 13, z: 13, radius: 2, seconds: 30 });
    run(scene, 0.05, 0.05);
    const pool = visible(rings(scene)).filter((ring) => !before.has(ring));
    expect(pool).toHaveLength(2);
    const lyingAt = (x: number, z: number) =>
      pool.every((ring) => ring.visible && Math.abs(ring.position.x - x) < 1e-6 && Math.abs(ring.position.z - z) < 1e-6);
    expect(lyingAt(13, 13)).toBe(true);

    // Far more passing rings than the ring pool holds, a Cleave's, a Rally's, a Radiance's, and the rest each round.
    for (let round = 0; round < 6; round += 1) everything(scene);
    expect(rings(scene).length).toBeGreaterThan(EFFECT_POOL_SIZES.rings);
    expect(lyingAt(13, 13)).toBe(true);

    scene.showPoolOfLight({ id: 'pool-1', x: 8, z: 12, radius: 2, seconds: 30 });
    run(scene, 0.05, 0.05);
    expect(visible(rings(scene)).filter((ring) => Math.abs(ring.position.x - 13) < 1e-6 && Math.abs(ring.position.z - 13) < 1e-6)).toEqual([]);
    expect(visible(rings(scene)).filter((ring) => Math.abs(ring.position.x - 8) < 1e-6 && Math.abs(ring.position.z - 12) < 1e-6)).toHaveLength(2);

    scene.showPoolOfLight({ id: 'pool-1', x: 8, z: 12, radius: 2, seconds: 0 });
    run(scene, 0.05, 0.05);
    expect(visible(rings(scene)).filter((ring) => Math.abs(ring.position.x - 8) < 1e-6 && Math.abs(ring.position.z - 12) < 1e-6)).toEqual([]);
  });

  it('shows every Pool of Light lying its edge, past half the rings a pool can take, as a later edge takes an earlier swell', () => {
    // Their points lie clear of every body, so no other ring lies there.
    const scene = fight();
    const points = Array.from({ length: EFFECT_POOL_SIZES.poolRings / 2 + 2 }, (_, index) => ({ x: 13 + (index % 3) * 2, z: 13 + Math.floor(index / 3) * 2 }));
    points.forEach((point, index) => scene.showPoolOfLight({ id: `pool-${index}`, ...point, radius: 2, seconds: 30 }));
    run(scene, 0.05, 0.05);
    const lyingAt = ({ x, z }: { x: number; z: number }) =>
      visible(rings(scene)).filter((ring) => Math.abs(ring.position.x - x) < 1e-6 && Math.abs(ring.position.z - z) < 1e-6);
    const isEdge = (ring: THREE.Mesh): boolean => ringUniforms(ring)!['uWidth']!.value === GROUND_RING_WIDTH;

    expect(points.map((point) => lyingAt(point).filter(isEdge).length)).toEqual(points.map(() => 1));
    expect(points.flatMap(lyingAt)).toHaveLength(EFFECT_POOL_SIZES.poolRings);
  });

  it('gives a Pool of Light the rings of pools that ran out or were told again in the frame they are let go, never a ring another pool still lies in', () => {
    // Their points lie clear of every body, so no other ring lies there.
    const scene = fight();
    const half = EFFECT_POOL_SIZES.poolRings / 2;
    const pointOf = (index: number) => ({ x: 13 + (index % 4) * 2, z: 13 + Math.floor(index / 4) * 2 });
    const lyingAt = ({ x, z }: { x: number; z: number }) =>
      visible(rings(scene)).filter((ring) => Math.abs(ring.position.x - x) < 1e-6 && Math.abs(ring.position.z - z) < 1e-6);
    const isEdge = (ring: THREE.Mesh): boolean => ringUniforms(ring)!['uWidth']!.value === GROUND_RING_WIDTH;
    const edgesAt = (points: { x: number; z: number }[]) => points.map((point) => lyingAt(point).filter(isEdge).length);

    // Pools that take every ring run out within one tick, and pools laid before the next take their rings.
    for (let index = 0; index < half; index += 1) scene.showPoolOfLight({ id: `short-${index}`, ...pointOf(index), radius: 2, seconds: 1 });
    run(scene, 0.05, 0.05);
    expect(edgesAt(Array.from({ length: half }, (_, index) => pointOf(index)))).toEqual(Array.from({ length: half }, () => 1));
    run(scene, 0.9, 0.05);
    scene.tick(0.1);
    const later = Array.from({ length: half + 2 }, (_, index) => pointOf(index));
    later.slice(0, half + 1).forEach((point, index) => scene.showPoolOfLight({ id: `later-${index}`, ...point, radius: 2, seconds: 30 }));
    run(scene, 0.05, 0.05);
    scene.showPoolOfLight({ id: `later-${half + 1}`, ...later[half + 1]!, radius: 2, seconds: 30 });
    run(scene, 0.05, 0.05);
    expect(edgesAt(later)).toEqual(later.map(() => 1));
    expect(later.flatMap(lyingAt)).toHaveLength(EFFECT_POOL_SIZES.poolRings);

    // With every ring an edge, a pool told again at another point lies there, as the rings it gave up take it.
    for (let index = half + 2; index < EFFECT_POOL_SIZES.poolRings; index += 1) {
      later.push(pointOf(index));
      scene.showPoolOfLight({ id: `later-${index}`, ...pointOf(index), radius: 2, seconds: 30 });
    }
    run(scene, 0.05, 0.05);
    expect(edgesAt(later)).toEqual(later.map(() => 1));
    const moved = { x: 13, z: 19 };
    scene.showPoolOfLight({ id: 'later-0', ...moved, radius: 2, seconds: 30 });
    run(scene, 0.05, 0.05);
    expect(edgesAt([later[0]!, moved])).toEqual([0, 1]);
    expect(edgesAt(later.slice(1))).toEqual(later.slice(1).map(() => 1));
  });

  /**
   * three.js compiles a program per distinct variant: what a material is and how its shaders read.
   * The effects draw with clones of a few materials, so once each kind has drawn a fight compiles nothing more.
   */
  it('draws every effect with clones of a handful of materials, and once the pools are full a fight brings no new material at all', () => {
    const scene = fight();
    const variants = (): Set<string> => programVariants(effects(scene));
    everything(scene);
    const firstVariants = variants();
    for (let round = 0; round < 20; round += 1) everything(scene);
    expect(variants()).toEqual(firstVariants);
    const full = materialsOf(effects(scene));

    for (let round = 0; round < 10; round += 1) everything(scene);
    const later = materialsOf(effects(scene));
    expect(later).toHaveLength(full.length);
    expect(later.every((material, index) => material === full[index])).toBe(true);

    // A body joining the fight brings its own flash and outline, of the variants already drawn.
    place(scene, 'monster:2', { x: 9.4, z: 10.6 });
    scene.showBlow('self', 'monster:2', true);
    scene.showAbility('monster:2', 'brace', undefined);
    run(scene, 0.5, 0.05);
    expect(variants()).toEqual(firstVariants);
    expect(firstVariants.size).toBeLessThanOrEqual(22);
  });

  /** A program compiled on its first draw stalls the frame it draws in, which in a browser can take half a second. */
  it("compiles every program a fight draws in the prewarm, in the world's light, before any of it draws", async () => {
    const scene = fight();
    const { renderer, compileAsync, uncompiled } = recordingCompiler();
    await scene.prewarm(renderer);
    expect(compileAsync).toHaveBeenCalledWith(effects(scene), scene.camera, scene.scene);

    everything(scene);
    expect(uncompiled(effects(scene))).toEqual([]);
  });

  it('compiles the programs a drop on the ground draws in the prewarm, and adds no light', async () => {
    const scene = fight();
    const loot = scene.scene.getObjectByName(LOOT_MARKERS_NAME)!;
    const { renderer, compileAsync, uncompiled } = recordingCompiler();
    const before = sceneLightCount(scene.scene);
    await scene.prewarm(renderer);
    expect(compileAsync).toHaveBeenCalledWith(loot, scene.camera, scene.scene);

    for (const rarity of RARITIES) scene.showLoot({ lootId: `loot-${rarity}`, x: 12, z: 10, contents: { kind: 'item', baseId: 'cap', tier: 1, rarity } });
    expect(uncompiled(loot)).toEqual([]);
    expect(sceneLightCount(scene.scene)).toBe(before);
  });

  it("compiles the programs a nightmare's body and a drop or a trophy, its name and light with it, fade with in the prewarm, once the models are cached", async () => {
    const lying = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial());
    const trophy = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshToonMaterial());
    const { scene, models } = combatScene({
      ground: lying,
      trophy,
      registry: { ...TEST_REGISTRY, groundModels: [{ id: 'cap', stem: 'Cap' }], trophyModels: [{ id: 'ghost', stem: 'GroundGhostlyWisp' }] },
    });
    const { renderer, uncompiled } = recordingCompiler();
    await scene.prewarm(renderer);

    place(scene, 'monster:1', { x: 10, z: 10 });
    scene.fadeEntity('monster:1');
    for (const rarity of RARITIES) scene.showLoot({ lootId: `loot-${rarity}`, x: 12, z: 10, contents: { kind: 'item', baseId: 'cap', tier: 1, rarity } });
    scene.showLoot({ lootId: 'wisp', x: 14, z: 10, contents: { kind: 'trophy', monsterKind: 'ghost' } });
    for (const rarity of RARITIES) scene.removeLoot(`loot-${rarity}`, false);
    scene.removeLoot('wisp', false);
    scene.tick(0.01);
    const loot = scene.scene.getObjectByName(LOOT_MARKERS_NAME)!;
    expect(uncompiled(models.at(-1)!, loot)).toEqual([]);
  });

  it('compiles the programs a body and what its hands hold draw in the prewarm, once the models are cached', async () => {
    const hand = (): THREE.Object3D => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshPhongMaterial());
    const { scene, models } = combatScene({ hand, registry: { ...TEST_REGISTRY, handModels: [{ id: 'sword', stem: 'Sword', carry: 'blade' }] } });
    const { renderer, uncompiled } = recordingCompiler();
    await scene.prewarm(renderer);

    place(scene, 'monster:1', { x: 10, z: 10 });
    place(scene, 'peer', { x: 12, z: 10 }, { outfit: outfit({ mainHand: 'sword' }) });
    scene.tick(0.01);
    expect(uncompiled(...models.slice(-2))).toEqual([]);
  });

  it("compiles the program an elite's aura draws in the prewarm, and adds no light", async () => {
    const { scene } = combatScene();
    const { renderer, uncompiled } = recordingCompiler();
    const before = sceneLightCount(scene.scene);
    await scene.prewarm(renderer);

    place(scene, 'monster:1', { x: 10, z: 10 }, { rank: 'elite', trait: 'stony' });
    place(scene, 'monster:2', { x: 12, z: 10 }, { rank: 'elite', trait: 'shielded' });
    const auras: THREE.Object3D[] = [];
    scene.scene.traverse((object) => {
      if (object.name === ELITE_AURA_NAME) auras.push(object);
    });
    expect(auras).toHaveLength(2);
    expect(uncompiled(...auras)).toEqual([]);
    expect(sceneLightCount(scene.scene)).toBe(before);
  });

  it('compiles the program a rope draws in the prewarm, and adds no light', async () => {
    const { scene } = combatScene();
    const { renderer, uncompiled } = recordingCompiler();
    const before = sceneLightCount(scene.scene);
    await scene.prewarm(renderer);

    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'peer', { x: 11, z: 10 }, { condition: 'fallen' });
    scene.showHold('peer', 'self');
    scene.tick(0.01);
    const ropes: THREE.Object3D[] = [];
    scene.scene.traverse((object) => {
      if (object.name === ROPE_NAME) ropes.push(object);
    });
    expect(ropes).toHaveLength(1);
    expect(uncompiled(...ropes)).toEqual([]);
    expect(sceneLightCount(scene.scene)).toBe(before);
  });

  /** A disposed material releases its program, which three deletes once no material uses it, so the next flash or brace would compile it again. */
  it("keeps the flash's and the outline's materials of a body that leaves, or of a space left, for the next body, never disposing them", () => {
    const { scene } = combatScene();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:1', { x: 10, z: 10.8 });
    scene.tick(0.01);
    const hullMaterials = (): Set<THREE.Material> =>
      new Set([...hulls(scene, THREE.FrontSide), ...hulls(scene, THREE.BackSide)].map((mesh) => mesh.material as THREE.Material));
    const disposed: THREE.Material[] = [];

    scene.showBlow('self', 'monster:1', true);
    scene.showAbility('monster:1', 'brace', undefined);
    run(scene, 0.5);
    const first = hullMaterials();
    expect(first.size).toBe(2);
    for (const material of first) material.addEventListener('dispose', () => disposed.push(material));

    scene.removeEntity('monster:1');
    expect(hullMaterials().size).toBe(0);
    place(scene, 'monster:2', { x: 10, z: 10.8 });
    scene.showBlow('self', 'monster:2', true);
    scene.showAbility('monster:2', 'brace', undefined);
    run(scene, 0.5);
    expect(hullMaterials()).toEqual(first);

    scene.showSplash();
    place(scene, 'self', { x: 10, z: 10 });
    place(scene, 'monster:3', { x: 10, z: 10.8 });
    scene.tick(0.01);
    scene.showBlow('self', 'monster:3', true);
    scene.showAbility('monster:3', 'brace', undefined);
    run(scene, 0.5);
    expect(hullMaterials()).toEqual(first);
    expect(disposed).toEqual([]);
  });
});

describe('a move that fells a healthy dreamer in one blow', () => {
  const KINDS = ['noon', 'bloom', 'wail'] as const;
  type Kind = (typeof KINDS)[number];
  const AT = { x: 14, z: 14 };
  const cast = (kind: Kind, id = 'telegraph-1'): TelegraphMessage => {
    const { seconds } = TELEGRAPHS[kind];
    return { id, casterId: 'monster:1', kind, ...AT, heading: 0, seconds, totalSeconds: seconds };
  };
  const LOOKS = { noon: NoonLook, bloom: BloomLook, wail: WailLook } as const;
  const looks = (scene: WorldScene): DeadlyLook[] => effects(scene).children.filter((child) => child instanceof DeadlyLook);
  /** A uniform of the part of a look that lies on the ground, its first. */
  const onGround = (look: DeadlyLook, name: string) => ((look.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms[name]!.value as number;
  /** The seconds the longest trace lies. */
  const TRACE_SECONDS = Math.max(NOON.burnGone, BLOOM.gone, WAIL.frostGone) + 1;

  function facing(options: { reducedMotion?: boolean } = {}, self: Point = { x: 15, z: 18 }) {
    const combat = combatScene(options);
    place(combat.scene, 'self', self);
    place(combat.scene, 'monster:1', { x: 10, z: 10 });
    combat.scene.tick(0.01);
    return combat;
  }

  /** How far the camera is shaken along each of the screen's axes at most as the scene stands. */
  function shaken(scene: WorldScene): number {
    vi.spyOn(Math, 'random').mockReturnValue(1);
    const offset = new THREE.Vector3();
    (scene as unknown as { effects: CombatEffects }).effects.shakeOffset(scene.camera, offset);
    vi.mocked(Math.random).mockRestore();
    return offset.length() / Math.SQRT2;
  }

  it.each(KINDS)('gathers its own look round %s, under the red area, strikes in place of the area’s flare, and is gone once its trace has faded', (kind) => {
    const { scene } = facing();
    scene.showTelegraph(cast(kind));
    run(scene, 0.5);
    const [look] = visible(looks(scene));
    expect(look).toBeInstanceOf(LOOKS[kind]);
    expect([look!.position.x, look!.position.z]).toEqual([AT.x, AT.z]);
    const early = onGround(look!, 'uGather');
    run(scene, TELEGRAPHS[kind].seconds - 0.7);
    expect(onGround(look!, 'uGather')).toBeGreaterThan(early);
    expect(onGround(look!, 'uStruck')).toBe(-1);
    const [area] = filling(scene);
    expect(uniformOf(area!, 'uFill')).toBeGreaterThan(0.9);
    expect((look!.children[0] as THREE.Mesh).renderOrder).toBeLessThan(area!.renderOrder);
    expect((ringUniforms(area!)!['uColor']!.value as THREE.Color).getHex()).toBe(TELEGRAPH_COLOR);
    run(scene, 0.25);
    expect(onGround(look!, 'uStruck')).toBeGreaterThanOrEqual(0);
    expect([visible(circles(scene)), ringsIn(scene, TELEGRAPH_COLOR)]).toEqual([[], []]);
    run(scene, 1);
    expect(look!.visible).toBe(true);
    run(scene, TRACE_SECONDS);
    expect(visible(looks(scene))).toEqual([]);
  });

  it.each(KINDS)('ends %s at once where it ends unstruck, its caster driven off or gone', (kind) => {
    for (const end of [(scene: WorldScene) => scene.updateCondition('monster:1', 'fallen'), (scene: WorldScene) => scene.removeEntity('monster:1')]) {
      const { scene } = facing();
      scene.showTelegraph(cast(kind));
      // A frame short of its strike, which the frame after the end would have shown.
      run(scene, TELEGRAPHS[kind].seconds - 0.01);
      expect(visible(looks(scene))).toHaveLength(1);
      end(scene);
      run(scene, 0.03);
      expect(visible(looks(scene))).toEqual([]);
      expect(shaken(scene)).toBe(0);
    }
  });

  it.each(KINDS)('shows a %s told of part-way as far as it has come, and nothing of one that struck while the tab was hidden', (kind) => {
    const { scene, hide } = facing();
    const { seconds } = TELEGRAPHS[kind];
    scene.showTelegraph({ ...cast(kind), seconds: seconds / 4 });
    run(scene, 0.02);
    expect(onGround(visible(looks(scene))[0]!, 'uGather')).toBeCloseTo(0.75, 1);
    hide(2000);
    scene.tick(0.01);
    expect(visible(looks(scene))).toEqual([]);
    expect(shaken(scene)).toBe(0);
  });

  it.each(KINDS)('strikes %s harder than any swing, the less the farther off the player stands', (kind) => {
    const struck = (self: Point): number => {
      const { scene } = facing({}, self);
      scene.showTelegraph(cast(kind));
      run(scene, TELEGRAPHS[kind].seconds + 0.01);
      return shaken(scene);
    };
    const [inside, off, away] = [struck(AT), struck({ x: AT.x + 20, z: AT.z }), struck({ x: AT.x + 40, z: AT.z })];
    expect(inside).toBeGreaterThan(0.1);
    expect(inside).toBeLessThanOrEqual(MAX_SHAKE_METERS);
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(inside);
    expect(away).toBe(0);
  });

  it.each(KINDS)('holds %s still under reduced motion: it grows and leaves its trace, with no flash, no shake, and nothing flung', (kind) => {
    const { scene } = facing({ reducedMotion: true });
    scene.showTelegraph(cast(kind));
    run(scene, 1);
    const [look] = visible(looks(scene));
    const early = onGround(look!, 'uGather');
    run(scene, 1);
    expect(onGround(look!, 'uGather')).toBeGreaterThan(early);
    expect(onGround(look!, 'uT')).toBe(0);
    run(scene, TELEGRAPHS[kind].seconds - 2 + 0.05);
    const moving = { noon: ['uFlash', 'uShock'], bloom: ['uFlash', 'uShock'], wail: ['uBlack', 'uCry'] }[kind];
    expect(moving.map((name) => onGround(look!, name))).toEqual([0, 0]);
    expect(shaken(scene)).toBe(0);
    // The ground, and the flowers of Bloom's ring with the light round its heart, alone.
    expect(visible(look!.children)).toHaveLength(kind === 'bloom' ? 3 : 1);
    run(scene, TRACE_SECONDS);
    expect(visible(looks(scene))).toEqual([]);
  });

  it('draws cast after cast with the looks it has, and waits for one where each still shows', () => {
    const { scene } = facing();
    for (let round = 0; round < 3; round += 1) {
      for (const kind of KINDS) for (const twin of [1, 2, 3]) scene.showTelegraph(cast(kind, `${kind}-${round}-${twin}`));
      run(scene, 4.5, 0.05);
    }
    const count = (kind: Kind): number => looks(scene).filter((look) => look instanceof LOOKS[kind]).length;
    expect(KINDS.map(count)).toEqual([EFFECT_POOL_SIZES.noons, EFFECT_POOL_SIZES.blooms, EFFECT_POOL_SIZES.wails]);
  });

  it('compiles every program the three draw in the prewarm, and adds no light', async () => {
    const { scene } = facing();
    const { renderer, uncompiled } = recordingCompiler();
    const lights = sceneLightCount(scene.scene);
    await scene.prewarm(renderer);
    for (const kind of KINDS) scene.showTelegraph(cast(kind, kind));
    run(scene, 3.8);
    expect(visible(looks(scene))).toHaveLength(KINDS.length);
    expect(uncompiled(effects(scene))).toEqual([]);
    expect(sceneLightCount(scene.scene)).toBe(lights);
  });

  const flowersOf = (look: DeadlyLook) =>
    look.children.find((child): child is THREE.Mesh => (child as THREE.Mesh).geometry.getAttribute('aSpot') !== undefined)!;

  it('grows Bloom’s flowers over its ring alone, none in its safe heart', () => {
    const { scene } = facing();
    scene.showTelegraph(cast('bloom'));
    run(scene, 0.02);
    const spots = flowersOf(visible(looks(scene))[0]!).geometry.getAttribute('aSpot');
    const { innerRadius, radius } = TELEGRAPHS.bloom.area;
    for (let index = 0; index < spots.count; index += 1) {
      const away = Math.hypot(spots.getX(index), spots.getZ(index));
      expect(away).toBeGreaterThan(innerRadius);
      expect(away).toBeLessThan(radius);
    }
  });

  it('keeps Bloom’s flowers low round each dreamer in its ring as they walk, and round no one else', () => {
    const { scene } = facing({}, { x: AT.x + 4, z: AT.z });
    place(scene, 'peer', { x: AT.x, z: AT.z + 5 }, { kind: 'peer' });
    place(scene, 'peer-far', { x: AT.x + 20, z: AT.z }, { kind: 'peer' });
    scene.showTelegraph(cast('bloom'));
    run(scene, 0.02);
    const look = visible(looks(scene))[0]!;
    const clearings = (): number[][] =>
      ((flowersOf(look).material as THREE.ShaderMaterial).uniforms['uClear']!.value as THREE.Vector2[]).filter(({ x }) => x < 100).map(({ x, y }) => [x, y]);
    expect(clearings()).toEqual([
      [4, 0],
      [0, 5],
    ]);
    scene.removeEntity('peer');
    run(scene, 0.02);
    expect(clearings()).toEqual([[4, 0]]);
  });
});

describe('Aestas', () => {
  const CLIPS = (
    [
      ['Idle', 5.5],
      ['Punch', 33 / 24],
      ['HitReact', 22 / 24],
      ['Wave', 148 / 24],
      ['Pull', 112 / 24],
      ['Noon', 128 / 24],
      ['SpentEnter', 0.5],
      ['SpentHold', 5],
      ['SpentRecover', 0.5],
      ['Soothed', 5],
      ['Waving', 2],
    ] as const
  ).map(([name, seconds]) => new THREE.AnimationClip(name, seconds, []));
  const SPOT = { x: 10, z: 10 };
  /** Her first wave over the lanes but the second and the last, 7 m of sand before the tide line. */
  const WAVE: TelegraphMessage = {
    id: 'telegraph-1',
    casterId: 'monster:1',
    kind: 'wave',
    ...SPOT,
    heading: 0,
    reach: 7,
    lanes: [0, 2, 3],
    seconds: 4.2,
    totalSeconds: 4.2,
  };

  function aestas(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene({ ...options, clips: CLIPS, carriedBy: 'Sun0' });
    combat.scene.showTide({ sector: 'Heart', ...SPOT, meters: 7, to: 7 });
    place(combat.scene, 'self', { x: 6, z: 12 });
    place(combat.scene, 'monster:1', SPOT, { characterModelId: 'aestas' });
    combat.scene.tick(0.01);
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const played = (model = combat.models[1]!): string[] =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === model).map((action) => action.getClip().name);
    const sounds = boundSounds(combat.scene);
    const area = (): THREE.Mesh | undefined => visible(circles(combat.scene))[0];
    return { ...combat, played, sounds, cues: () => sounds.map(([cue]) => cue), area };
  }

  it('marks the lanes her wave will flood alone, from the tide line up, and only ahead of it once it rolls', () => {
    const { scene, area, played, cues } = aestas();
    scene.showTelegraph(WAVE);
    run(scene, 2.1);
    expect([uniformOf(area()!, 'uLanes'), uniformOf(area()!, 'uPassed')]).toEqual([5, 0]);
    // The lay's first lane is the last of the beach, coming up it.
    expect(uniformOf(area()!, 'uMask')).toBe(2 ** 4 + 2 ** 2 + 2 ** 1);
    expect(uniformOf(area()!, 'uFill')).toBeCloseTo(0.5, 1);
    // Its middle lies halfway between the beach's north end, 2 m north of her, and the tide line.
    expect(area()!.position.z).toBeCloseTo(10 - 2 + 3.5);
    run(scene, 2.1);
    expect(cues()).toEqual(['boss-aestas-wave-cast', 'boss-aestas-wave']);
    run(scene, 0.7);
    expect(uniformOf(area()!, 'uPassed')).toBeCloseTo((5 * 0.7) / 7, 1);
    run(scene, 1);
    expect(area()).toBeUndefined();
    expect(played()).toEqual(['Wave']);
    expect(cues()).toHaveLength(2);
  });

  it('shows her wave on each dreamer as its water is drawn reaching them, and on none in a lane that stays dry', () => {
    const { scene, models, played } = aestas();
    place(scene, 'low', { x: 10, z: 14 }, { kind: 'peer' });
    place(scene, 'high', { x: 10.5, z: 11.4 }, { kind: 'peer' });
    const caught = (): boolean[] => [0, 2, 3].map((index) => played(models[index]).includes('HitReact'));
    scene.showTelegraph(WAVE);
    // 6 and 3.4 m down the beach, whose water comes from 7.
    run(scene, 4.15);
    expect(caught()).toEqual([false, false, false]);
    run(scene, 0.35);
    expect(caught()).toEqual([false, true, false]);
    run(scene, 1);
    expect(caught()).toEqual([false, true, true]);
  });

  it('shows her wave on one its water reaches in the long frame that ends it', () => {
    const { scene, models, played } = aestas();
    place(scene, 'highest', { x: 10.5, z: 8.2 }, { kind: 'peer' });
    scene.showTelegraph(WAVE);
    // 0.2 m down the beach, 0.3 m short of which the water stands.
    run(scene, 5.5);
    expect(played(models[2])).not.toContain('HitReact');
    scene.tick(0.3);
    expect(played(models[2])).toContain('HitReact');
  });

  it('takes a wave told of as it rolls from where it is by then, with no sound of its breaking', () => {
    const { scene, area, cues } = aestas();
    scene.showTelegraph({ ...WAVE, seconds: 0, ran: 0.7 });
    run(scene, 0.02);
    expect(uniformOf(area()!, 'uPassed')).toBeCloseTo(0.5, 1);
    run(scene, 0.9);
    expect(area()).toBeUndefined();
    expect(cues()).toEqual([]);
  });

  it('shows a wave told of as it rolls on whoever it is still to reach, and on none its water is already past', () => {
    const { scene, models, played } = aestas();
    place(scene, 'passed', { x: 10, z: 14.5 }, { kind: 'peer' });
    place(scene, 'ahead', { x: 10.5, z: 9.5 }, { kind: 'peer' });
    scene.tick(0.01);
    // 6.5 and 1.5 m down the beach, whose water has come from 7 to 3.5.
    scene.showTelegraph({ ...WAVE, seconds: 0, ran: 0.7 });
    run(scene, 0.8);
    expect([2, 3].map((index) => played(models[index]).includes('HitReact'))).toEqual([false, true]);
  });

  it('waits a first cast’s extra second before she raises the wave and sings', () => {
    const { scene, played, sounds } = aestas();
    scene.showTelegraph({ ...WAVE, seconds: 5.2, totalSeconds: 5.2 });
    expect(sounds.map(([cue, request]) => [cue, request.landsIn])).toEqual([['boss-aestas-wave-cast', 1]]);
    run(scene, 0.9);
    expect(played()).toEqual([]);
    run(scene, 0.2);
    expect(played()).toEqual(['Wave']);
  });

  it('goes down on her knees as a wave breaks on her, foam bursting round her, and stands again as she pulls', () => {
    const { scene, played, cues } = aestas();
    const splash = vi.spyOn(Sea.prototype, 'splash');
    scene.showTelegraph(WAVE);
    run(scene, 4.2 + 1.55);
    scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
    expect(splash).toHaveBeenCalledOnce();
    run(scene, 1.4);
    expect(played()).toEqual(['Wave', 'SpentEnter', 'SpentHold']);
    expect(cues().at(-1)).toBe('boss-aestas-spent');
    scene.showTelegraph({ ...WAVE, id: 'telegraph-2', kind: 'pull', lanes: [1, 4], seconds: 3, totalSeconds: 3 });
    run(scene, 0.8);
    expect(
      played()
        .slice(3)
        .filter((clip) => clip !== 'Idle'),
    ).toEqual(['SpentRecover', 'Pull']);
    run(scene, 2.3);
    // Its water shows it bursting out, so its area ends with no flare.
    expect([filling(scene), flashing(scene)]).toEqual([[], []]);
    expect(cues().slice(-2)).toEqual(['boss-aestas-pull-cast', 'boss-aestas-pull']);
  });

  it('burns High Noon’s sand up to where the sea’s edge runs, and sand alone where no beach is in view', () => {
    const noon: TelegraphMessage = { id: 'telegraph-3', casterId: 'monster:1', kind: 'noon', x: 11, z: 14, heading: 0, seconds: 3.6, totalSeconds: 3.6 };
    const shore = (scene: WorldScene): THREE.Vector2 => {
      scene.showTelegraph(noon);
      run(scene, 3.65);
      const look = effects(scene).children.find((child) => child instanceof NoonLook)!;
      return ((look.children[0] as THREE.Mesh).material as THREE.ShaderMaterial).uniforms['uShore']!.value as THREE.Vector2;
    };
    const { scene } = aestas();
    const line = vi.spyOn(Sea.prototype, 'lineAt').mockImplementation((x) => 15 + (x - 11) * 0.1);
    const { x, y } = shore(scene);
    expect(x).toBeCloseTo(1);
    expect(y).toBeCloseTo(0.1);
    line.mockReturnValue(undefined);
    expect(shore(aestas().scene).x).toBeGreaterThan(1000);
  });

  it('keeps a dreamer who waves apart from her wave, so a blow still flinches them', () => {
    const { scene, models, played } = aestas();
    scene.showEmote('self', 'wave');
    expect(played(models[0])).toEqual(['Waving']);
    scene.showBlow('monster:1', 'self', true);
    run(scene, 0.6);
    expect(played(models[0])).toContain('HitReact');
  });

  it('dims the sun behind her while she is spent, and lets it go out as she is soothed, on her own body alone', () => {
    const { scene } = aestas();
    const lights = (): number[] => {
      const found: number[] = [];
      scene.scene.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if ((object as THREE.SkinnedMesh).isSkinnedMesh && material?.isMeshStandardMaterial === true) found.push(material.color.r);
      });
      return found;
    };
    scene.showEffects('monster:1', [{ effectId: 'spent', seconds: 5 }]);
    run(scene, 1.6);
    expect(Math.min(...lights())).toBeLessThan(0.5);
    expect(Math.max(...lights())).toBe(1);
    run(scene, 4.5);
    expect(Math.min(...lights())).toBeGreaterThan(0.95);
    scene.updateCondition('monster:1', 'fallen');
    run(scene, 5);
    expect(Math.min(...lights())).toBeLessThan(0.45);
  });
});

function materialsOf(root: THREE.Object3D): THREE.Material[] {
  const materials: THREE.Material[] = [];
  root.traverse((object) => {
    const material = (object as THREE.Mesh).material;
    if (material !== undefined) materials.push(...(Array.isArray(material) ? material : [material]));
  });
  return materials;
}

/** A voice as the recording sink answers it: its status the test sets, and how often it was stopped and to when it was cut. */
type FakeVoice = VoiceHandle & { status: VoiceHandle['status']; stops: number; cuts: number[] };

function fakeVoice(status: VoiceHandle['status']): FakeVoice {
  const voice: FakeVoice = {
    status,
    stops: 0,
    cuts: [],
    stop: () => {
      voice.stops += 1;
      if (voice.status === 'scheduled' || voice.status === 'playing') voice.status = 'stopped';
    },
    cutIn: (seconds) => voice.cuts.push(seconds),
  };
  return voice;
}

/**
 * Hears the scene's sounds as the engine answers them: a voice scheduled while `audible`,
 * as after the first press with the tab shown, and skipped otherwise. `spacesLeft` counts the
 * spaces the scene left, and `standing` holds the nightmares the last tick drew standing.
 */
function listening(scene: WorldScene) {
  const ear = {
    audible: true,
    spacesLeft: 0,
    heard: [] as { event: CombatSound; voice: FakeVoice }[],
    standing: [] as readonly Sighting[],
    changed: [] as [string, string, Point][],
  };
  scene.setSoundSink(
    silentSink({
      footsteps: bundledSoundRegistry().footsteps,
      sound: (event) => {
        const voice = fakeVoice(ear.audible ? 'scheduled' : 'skipped');
        ear.heard.push({ event, voice });
        return voice;
      },
      chamberChanged: (...change) => ear.changed.push(change),
      standing: (sightings) => (ear.standing = sightings),
      audible: () => ear.audible,
      silenceSpace: () => (ear.spacesLeft += 1),
    }),
  );
  return ear;
}

type Ear = ReturnType<typeof listening>;

function heardOf<Kind extends CombatSound['kind']>(ear: Ear, kind: Kind): { event: Extract<CombatSound, { kind: Kind }>; voice: FakeVoice }[] {
  return ear.heard.filter((entry): entry is { event: Extract<CombatSound, { kind: Kind }>; voice: FakeVoice } => entry.event.kind === kind);
}

/** The scene's sounds through the bindings, to an engine that records each cue it is asked to play. */
function boundSounds(scene: WorldScene): [CueId, SoundRequest][] {
  const played: [CueId, SoundRequest][] = [];
  const engine = {
    play: (cueId: CueId, request: SoundRequest = {}): VoiceHandle => {
      played.push([cueId, request]);
      return fakeVoice('scheduled');
    },
    prewarm: () => {},
    audible: () => true,
    silenceSpace: () => {},
    flights: undefined,
    drags: undefined,
  };
  scene.setSoundSink(new GameSounds(engine, bundledSoundRegistry(), (entityId) => scene.soundSubject(entityId)));
  return played;
}

describe('the sounds of combat', () => {
  /** The player, a dreamer beside them, and a wolf, a frame drawn. */
  function fighting(options: { reducedMotion?: boolean } = {}) {
    const combat = combatScene(options);
    place(combat.scene, 'self', { x: 10, z: 10 });
    place(combat.scene, 'peer', { x: 13, z: 10 });
    place(combat.scene, 'monster:1', { x: 13, z: 10.8 }, { characterModelId: 'wolf' });
    combat.scene.tick(0.01);
    return { ...combat, ear: listening(combat.scene) };
  }

  it('tells the sink each tick of the nightmares it draws standing, by kind, and of none once fallen', () => {
    const { scene, ear } = fighting();
    scene.tick(0.01);
    expect(ear.standing).toEqual([{ entityId: 'monster:1', monsterKind: 'wolf' }]);
    scene.updateCondition('monster:1', 'fallen');
    scene.tick(0.01);
    expect(ear.standing).toEqual([]);
  });

  it('swings with the blade and answers each blow as it lands: a Ward takes the first of two in flight and breaks under the second, which spent it', () => {
    const { scene, ear } = fighting();
    scene.showBlow('self', 'monster:1', false);
    expect(heardOf(ear, 'swing').map(({ event }) => event)).toEqual([{ kind: 'swing', entityId: 'self', landsIn: BLADE_LANDS }]);
    run(scene, 0.5);

    scene.showAbility('self', 'ward', 'peer');
    run(scene, 0.5);
    scene.showBlow('monster:1', 'peer', true);
    scene.showBlow('monster:1', 'peer', true);
    scene.showEffects('peer', []);
    run(scene, 0.5);
    expect(heardOf(ear, 'landing').map(({ event }) => [event.entityId, event.answer, event.broke, event.landsIn])).toEqual([
      ['monster:1', 'miss', false, 0],
      ['peer', 'absorb', false, 0],
      ['peer', 'hit', true, 0],
    ]);
  });

  it('plays no swing for the blows of a Cleave, whose sweep its own sound covers', () => {
    const { scene, ear } = fighting();
    place(scene, 'monster:2', { x: 10.5, z: 10.6 });
    place(scene, 'monster:3', { x: 9.5, z: 10.6 });
    scene.showAbility('self', 'cleave', undefined);
    scene.showBlow('self', 'monster:2', true);
    scene.showBlow('self', 'monster:3', true);
    run(scene, 1);
    expect(heardOf(ear, 'swing')).toEqual([]);
    expect(heardOf(ear, 'ability').map(({ event }) => event.abilityId)).toEqual(['cleave']);
    expect(heardOf(ear, 'landing').map(({ event }) => event.answer)).toEqual(['hit', 'hit']);
  });

  it('sounds an ability as it lands, and a Lunge from its start with the leap', () => {
    const { scene, ear } = fighting();
    scene.showAbility('self', 'ward', 'peer');
    scene.showAbility('peer', 'lunge', 'monster:1');
    const ward = { kind: 'ability', entityId: 'self', abilityId: 'ward', landsIn: CLIP_SECONDS * STRIKE_AT['Ranged_Magic_Shoot']! };
    expect(heardOf(ear, 'ability').map(({ event }) => event)).toEqual([ward]);
    // Another dreamer's Lunge sounds as its chop starts, once this client draws the leap setting out.
    run(scene, LUNGE_VIEWER_DELAY_SECONDS + 0.01);
    expect(heardOf(ear, 'ability').map(({ event }) => event)).toEqual([
      ward,
      { kind: 'ability', entityId: 'peer', abilityId: 'lunge', landsIn: 0, fromStart: true },
    ]);
  });

  it("sounds no Lunge of another dreamer's whose chop a short hide came between, and sounds the next", () => {
    const { scene, hide, ear } = fighting();

    scene.showAbility('peer', 'lunge', 'monster:1');
    scene.silenceSoundInFlight();
    hide(100);
    run(scene, 0.5);
    expect(heardOf(ear, 'ability')).toEqual([]);

    scene.showAbility('peer', 'lunge', 'monster:1');
    run(scene, 0.5);
    expect(heardOf(ear, 'ability').map(({ event }) => event.abilityId)).toEqual(['lunge']);
  });

  it('keeps one Deep Mend cast through the channel told again, stops it as the channel breaks or lands, and sounds the landing on the dreamer', () => {
    const { scene, ear } = fighting();
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    run(scene, 0.5);
    // A viewer targets the Healer, and the server tells the channel under way again.
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'channel', seconds: 1 });
    const [cast] = heardOf(ear, 'channel');
    expect(heardOf(ear, 'channel').map(({ event }) => event)).toEqual([
      { kind: 'channel', entityId: 'self', abilityId: 'deep-mend', landsIn: 0, fromStart: true },
    ]);
    expect(cast!.voice.stops).toBe(0);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'broken' });
    expect(cast!.voice.stops).toBe(1);
    expect(heardOf(ear, 'ability')).toEqual([]);

    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    run(scene, 1.5);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'done' });
    expect(heardOf(ear, 'channel').map(({ voice }) => voice.status)).toEqual(['stopped', 'stopped']);
    expect(heardOf(ear, 'ability').map(({ event }) => event)).toEqual([{ kind: 'ability', entityId: 'peer', abilityId: 'deep-mend', landsIn: 0 }]);
  });

  it('stops a channel’s cast once its time is past with no landing or break, and as its Healer leaves view', () => {
    const { scene, ear } = fighting();
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    run(scene, 1.9);
    expect(heardOf(ear, 'channel')[0]!.voice.stops).toBe(0);
    run(scene, 0.2);
    expect(heardOf(ear, 'channel')[0]!.voice.stops).toBe(1);

    scene.showAbility('peer', 'deep-mend', 'self', { phase: 'start', seconds: 1.5 });
    scene.removeEntity('peer');
    expect(heardOf(ear, 'channel')[1]!.voice.stops).toBe(1);
  });

  it('books each Renewal pulse after the first just before it, through the 14 s the holder is told of, and the 10 s a bystander follows', () => {
    const strikeIn = CLIP_SECONDS * STRIKE_AT['Ranged_Magic_Shoot']!;
    /** The pulses after the first while the renewal lasts `seconds` from its cast. */
    const pulses = (seconds: number): number => Math.ceil(seconds - strikeIn) - 1;
    for (const told of [14, undefined]) {
      const { scene, ear } = fighting();
      scene.showAbility('self', 'renewal', 'peer');
      if (told !== undefined) scene.showEffects('peer', [{ effectId: 'renewing', seconds: told }]);
      run(scene, 16);
      const booked = heardOf(ear, 'renewalPulse');
      expect(booked).toHaveLength(pulses(told ?? effectSeconds('renewing', 1)));
      for (const { event, voice } of booked) {
        expect(event.entityId).toBe('peer');
        expect(event.landsIn).toBeGreaterThan(0);
        expect(event.landsIn).toBeLessThanOrEqual(0.3);
        expect(voice.stops).toBe(0);
      }
    }
  });

  it('stops the pulse a Renewal booked when it ends before the pulse', () => {
    const { scene, ear } = fighting();
    scene.showAbility('self', 'renewal', 'peer');
    run(scene, CLIP_SECONDS * STRIKE_AT['Ranged_Magic_Shoot']! + 0.9);
    const [pulse] = heardOf(ear, 'renewalPulse');
    expect(pulse!.voice.stops).toBe(0);
    scene.showEffects('peer', []);
    scene.tick(0.01);
    expect(pulse!.voice.stops).toBe(1);
    run(scene, 2);
    expect(heardOf(ear, 'renewalPulse')).toHaveLength(1);
  });

  it('stops the pulse a Renewal booked as its holder leaves view', () => {
    const { scene, ear } = fighting();
    scene.showAbility('self', 'renewal', 'peer');
    run(scene, CLIP_SECONDS * STRIKE_AT['Ranged_Magic_Shoot']! + 0.9);
    const [pulse] = heardOf(ear, 'renewalPulse');
    expect(pulse!.voice.stops).toBe(0);
    scene.removeEntity('peer');
    expect(pulse!.voice.stops).toBe(1);
  });

  it("brings a dreamer's body down 15 of 22 frames into its fall, and a wolf's death cry at the start of its fall, as the blow it waits for lands", () => {
    const { scene, ear } = fighting();
    scene.updateCondition('peer', 'fallen');
    scene.showBlow('self', 'monster:1', true);
    scene.updateCondition('monster:1', 'fallen');
    expect(heardOf(ear, 'fall').map(({ event }) => event)).toEqual([
      { kind: 'fall', entityId: 'peer', landsIn: (15 / 22) * CLIP_SECONDS, fallSeconds: CLIP_SECONDS },
      { kind: 'fall', entityId: 'monster:1', landsIn: BLADE_LANDS, fromStart: true, fallSeconds: CLIP_SECONDS },
    ]);
    run(scene, 0.5);
    expect(heardOf(ear, 'landing').map(({ event }) => [event.answer, event.fells])).toEqual([['hit', true]]);
  });

  it('plays the felling blow with the death cry and no hurt', () => {
    const { scene } = fighting();
    const played = boundSounds(scene);
    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.5);
    scene.showBlow('self', 'monster:1', true);
    scene.updateCondition('monster:1', 'fallen');
    run(scene, 0.5);
    expect(played.map(([cueId]) => cueId)).toEqual(['swing', 'hit-blunt-flesh', 'creature-wolf-hurt', 'swing', 'creature-wolf-death', 'hit-blunt-flesh']);
  });

  it('plays the hurt for the first of two hits landing in one frame and the death cry for the second, which fells', () => {
    const { scene } = fighting();
    const sounded = vi.spyOn(GameSounds.prototype, 'sound');
    const played = boundSounds(scene);
    scene.showBlow('self', 'monster:1', true);
    scene.showBlow('peer', 'monster:1', true);
    scene.updateCondition('monster:1', 'fallen');
    run(scene, 0.5);
    expect(sounded.mock.calls.flatMap(([event]) => (event.kind === 'landing' ? [[event.entityId, event.attackerId, event.answer, event.fells]] : []))).toEqual([
      ['monster:1', 'self', 'hit', false],
      ['monster:1', 'peer', 'hit', true],
    ]);
    const cues = played.map(([cueId]) => cueId);
    expect(cues.filter((cueId) => cueId.startsWith('hit-'))).toHaveLength(2);
    expect(cues.filter((cueId) => cueId === 'creature-wolf-hurt')).toHaveLength(1);
    expect(cues.filter((cueId) => cueId === 'creature-wolf-death')).toHaveLength(1);
  });

  it('draws a blow queued before a short hide or before the first press but sounds none of it, and sounds the next', () => {
    const { scene, models, hide, ear } = fighting();
    const play = vi.spyOn(THREE.AnimationAction.prototype, 'play');
    const flinches = (): number =>
      (play.mock.contexts as THREE.AnimationAction[]).filter((action) => action.getRoot() === models[2] && action.getClip().name === 'Hit_A').length;

    scene.showBlow('self', 'monster:1', true);
    // The tab hides for a tenth of a second, far short of a stall.
    scene.silenceSoundInFlight();
    hide(100);
    run(scene, 0.5);
    expect(flinches()).toBe(1);

    ear.audible = false;
    scene.showBlow('self', 'monster:1', true);
    ear.audible = true;
    run(scene, 0.5);
    expect(flinches()).toBe(2);
    expect(heardOf(ear, 'landing')).toEqual([]);

    scene.showBlow('self', 'monster:1', true);
    run(scene, 0.5);
    expect(heardOf(ear, 'landing')).toHaveLength(1);
  });

  it('sounds nothing while the tab is stalled, nor on the frame that ends the stall', () => {
    const { scene, hide, ear } = fighting();
    place(scene, 'monster:2', { x: 16, z: 10 }, { characterModelId: 'necromancer' });
    place(scene, 'monster:3', { x: 16, z: 12 });
    place(scene, 'monster:4', { x: 16, z: 14 });
    scene.showBlow('self', 'monster:1', true);
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'start', seconds: 1.5 });
    hide(2000);
    scene.showBlow('self', 'monster:1', true);
    scene.showAbility('peer', 'ward', 'self');
    scene.showAbility('self', 'deep-mend', 'peer', { phase: 'done' });
    scene.showMend('peer');
    scene.showTelegraph({ id: 'telegraph-1', casterId: 'monster:2', kind: 'wail', x: 16, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 });
    scene.showNotice('monster:1');
    scene.showSummoned('monster:3');
    scene.crumbleEntity('monster:4');
    scene.updateCondition('self', 'fallen');
    scene.showRaising('self', { progress: 0, seconds: 6 });
    const before = ear.heard.length;
    scene.tick(0.01);
    expect(ear.heard.slice(before)).toEqual([]);
    expect(before).toBe(2);
  });

  describe("the Necromancer's wail", () => {
    const WAIL = { id: 'telegraph-1', casterId: 'monster:2', kind: 'wail', x: 16, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 } as const;

    function wailing(options: { reducedMotion?: boolean } = {}) {
      const combat = fighting(options);
      place(combat.scene, 'monster:2', { x: 16, z: 10 }, { characterModelId: 'necromancer' });
      combat.scene.tick(0.01);
      return combat;
    }

    it.each([false, true])(
      'cuts its cast to end at the strike, stops it as the circle strikes, and sounds the wail then, kept through the circle’s end, reduced motion %s',
      (reducedMotion) => {
        const { scene, ear } = wailing({ reducedMotion });
        scene.showTelegraph(WAIL);
        run(scene, 1);
        // Sent again, as to a dreamer coming into view of it.
        scene.showTelegraph({ ...WAIL, seconds: 1.5 });
        const [cast] = heardOf(ear, 'telegraph');
        expect(heardOf(ear, 'telegraph').map(({ event }) => event)).toEqual([
          { kind: 'telegraph', entityId: 'monster:2', telegraph: 'wail', landsIn: 0, fromStart: true },
        ]);
        expect(cast!.voice.cuts).toEqual([2.5, 1.5]);
        run(scene, 1.45);
        expect(heardOf(ear, 'strike')).toEqual([]);
        expect(cast!.voice.stops).toBe(0);
        run(scene, 0.1);
        expect(heardOf(ear, 'strike').map(({ event }) => event)).toEqual([{ kind: 'strike', entityId: 'monster:2', telegraph: 'wail', landsIn: 0 }]);
        expect(cast!.voice.stops).toBe(1);
        run(scene, 1);
        expect(cast!.voice.stops).toBe(1);
        expect(heardOf(ear, 'strike')[0]!.voice.stops).toBe(0);
      },
    );

    it('holds back the cast of a first cast, warned its extra second longer, so it still lands at the strike', () => {
      const { scene, ear } = wailing();
      const seconds = WAIL.seconds + FIRST_CAST.extraSeconds;
      scene.showTelegraph({ ...WAIL, seconds, totalSeconds: seconds });
      const [cast] = heardOf(ear, 'telegraph');
      expect(cast!.event).toEqual({ kind: 'telegraph', entityId: 'monster:2', telegraph: 'wail', landsIn: FIRST_CAST.extraSeconds, fromStart: true });
      expect(cast!.voice.cuts).toEqual([seconds]);
    });

    it('sounds no wail for a strike that fell due across a short hide, nor for a circle told of before the first press, and sounds it otherwise', () => {
      const strikesHeard = (way: 'shown' | 'hidden' | 'unpressed'): number => {
        const { scene, ear, hide } = wailing();
        ear.audible = way !== 'unpressed';
        scene.showTelegraph(WAIL);
        ear.audible = true;
        run(scene, 2.45);
        expect(visible(circles(scene))).toHaveLength(1);
        // A tenth of a second passes with no frame drawn, the tab hidden or not.
        if (way === 'hidden') scene.silenceSoundInFlight();
        hide(100);
        scene.tick(0.01);
        expect(filling(scene)).toEqual([]);
        return heardOf(ear, 'strike').length;
      };
      expect(strikesHeard('shown')).toBe(1);
      expect(strikesHeard('hidden')).toBe(0);
      expect(strikesHeard('unpressed')).toBe(0);
    });

    it('sounds the wail for a circle silenced by a short hide and told of again after it', () => {
      const { scene, ear, hide } = wailing();
      scene.showTelegraph(WAIL);
      run(scene, 1);
      scene.silenceSoundInFlight();
      hide(100);
      scene.tick(0.01);
      expect(visible(circles(scene))).toHaveLength(1);
      scene.showTelegraph({ ...WAIL, seconds: 1.4 });
      run(scene, 1.45);
      expect(filling(scene)).toEqual([]);
      expect(heardOf(ear, 'strike').map(({ event }) => event)).toEqual([{ kind: 'strike', entityId: 'monster:2', telegraph: 'wail', landsIn: 0 }]);
    });

    it.each([
      ['driven off just before the strike', (scene: WorldScene) => scene.updateCondition('monster:2', 'fallen')],
      ['gone from view', (scene: WorldScene) => scene.removeEntity('monster:2')],
      ['left behind through a door', (scene: WorldScene) => scene.enterSpace(new ClientWorld('outdoors', TEST_REGISTRY))],
    ])('stops its cast and sounds no wail once its caster is %s', (_label, end) => {
      const { scene, ear } = wailing();
      scene.showTelegraph(WAIL);
      run(scene, 2.42);
      end(scene);
      run(scene, 0.5);
      expect(heardOf(ear, 'telegraph')[0]!.voice.stops).toBe(1);
      expect(heardOf(ear, 'strike')).toEqual([]);
    });
  });

  it('silences the space it leaves through a door, a swing scheduled there included', () => {
    const { scene, ear } = fighting();
    scene.showBlow('self', 'monster:1', true);
    expect(heardOf(ear, 'swing')[0]!.event.landsIn).toBeGreaterThan(0);
    scene.enterSpace(new ClientWorld('outdoors', TEST_REGISTRY));
    expect(ear.spacesLeft).toBe(1);
  });

  it("sounds a mend, a nightmare's notice, a boss's call as its summon clip releases and no other for its minions, a minion crumbling from its start, and a Dream-Bolt from release through flight to impact", () => {
    const { scene, ear } = fighting();
    place(scene, 'monster:2', { x: 16, z: 10 }, { characterModelId: 'necromancer' });
    place(scene, 'monster:3', { x: 16, z: 12 }, { characterModelId: 'skeleton-minion' });
    place(scene, 'monster:4', { x: 16, z: 13 }, { characterModelId: 'skeleton-minion' });
    scene.showMend('peer');
    scene.showNotice('monster:1');
    scene.showBossMoment('monster:2', 'call');
    scene.showSummoned('monster:3');
    scene.showSummoned('monster:4');
    scene.crumbleEntity('monster:3');
    expect(ear.heard.map(({ event }) => event)).toEqual([
      { kind: 'mend', entityId: 'peer', landsIn: 0, fromStart: true },
      { kind: 'notice', entityId: 'monster:1', landsIn: 0, fromStart: true },
      { kind: 'call', entityId: 'monster:2', landsIn: 0.72 * CLIP_SECONDS },
      { kind: 'crumble', entityId: 'monster:3', landsIn: 0, fromStart: true },
    ]);

    scene.showAbility('self', 'dream-bolt', 'monster:1');
    run(scene, 2);
    const flightSeconds = boltFlightSeconds(Math.hypot(3, 0.8)) - CLIP_SECONDS * STRIKE_AT['Ranged_Magic_Shoot']!;
    expect(heardOf(ear, 'ability').map(({ event }) => event.abilityId)).toEqual(['dream-bolt']);
    const [flight] = heardOf(ear, 'boltFlight');
    expect(flight!.event).toEqual({ kind: 'boltFlight', entityId: 'self', landsIn: 0, fromStart: true });
    expect(flight!.voice.cuts[0]).toBeCloseTo(flightSeconds, 6);
    expect(heardOf(ear, 'boltImpact').map(({ event }) => event)).toEqual([{ kind: 'boltImpact', entityId: 'monster:1', landsIn: 0 }]);
  });

  describe('a raise', () => {
    function raising() {
      const combat = fighting();
      combat.scene.updateCondition('peer', 'fallen');
      combat.ear.heard.length = 0;
      return combat;
    }
    const casts = (ear: Ear) => heardOf(ear, 'raiseCast');

    it('casts once over repeated snapshots, again when the cast ends while the Healers add their pace, and stops it as the raise breaks', () => {
      const { scene, ear } = raising();
      scene.showRaising('peer', { progress: 0, seconds: 6 });
      scene.tick(0.01);
      scene.showRaising('peer', { progress: 0.1, seconds: 5 });
      run(scene, 0.5);
      scene.showRaising('peer', { progress: 0.2, seconds: 4 });
      run(scene, 0.5);
      expect(casts(ear).map(({ event }) => event)).toEqual([{ kind: 'raiseCast', entityId: 'peer', landsIn: 0, fromStart: true }]);

      casts(ear)[0]!.voice.status = 'ended';
      scene.tick(0.01);
      expect(casts(ear)).toHaveLength(2);

      scene.showRaising('peer', undefined, 'broken');
      expect(casts(ear)[1]!.voice.stops).toBe(1);
      casts(ear)[1]!.voice.status = 'ended';
      run(scene, 2);
      expect(casts(ear)).toHaveLength(2);
      expect(heardOf(ear, 'raised')).toEqual([]);
    });

    it.each([
      ['its fallen body is gone from view', (scene: WorldScene) => scene.removeEntity('peer')],
      ['it is left behind through a door', (scene: WorldScene) => scene.enterSpace(new ClientWorld('outdoors', TEST_REGISTRY))],
    ])('stops its cast and plays no rise once %s', (_label, end) => {
      const { scene, ear } = raising();
      scene.showRaising('peer', { progress: 0, seconds: 6 });
      run(scene, 0.5);
      expect(casts(ear).map(({ voice }) => voice.stops)).toEqual([0]);
      end(scene);
      expect(casts(ear).map(({ voice }) => voice.stops)).toEqual([1]);
      run(scene, 2);
      expect(casts(ear)).toHaveLength(1);
      expect(heardOf(ear, 'raised')).toEqual([]);
    });

    it('casts only once a Healer adds their pace: not while every one is paused, at once when one of two is not', () => {
      const { scene, ear } = raising();
      scene.showRaising('peer', { progress: 0, seconds: 6, pausedSeconds: [1.5] });
      run(scene, 1.45);
      expect(casts(ear)).toEqual([]);
      run(scene, 0.1);
      expect(casts(ear)).toHaveLength(1);

      // Ended while the snapshot says it pauses again: no cast until its pause runs out.
      casts(ear)[0]!.voice.status = 'ended';
      scene.showRaising('peer', { progress: 0.1, seconds: 5, pausedSeconds: [1] });
      run(scene, 0.9);
      expect(casts(ear)).toHaveLength(1);
      run(scene, 0.2);
      expect(casts(ear)).toHaveLength(2);

      scene.showRaising('self', { progress: 0, seconds: 6, pausedSeconds: [0, 1.5] });
      scene.tick(0.01);
      expect(casts(ear).map(({ event }) => event.entityId)).toEqual(['peer', 'peer', 'self']);
    });

    it('starts its cast once it can after the first press and after a hide, and plays the rise once as it is done', () => {
      const { scene, ear, hide } = raising();
      ear.audible = false;
      scene.showRaising('peer', { progress: 0, seconds: 6 });
      run(scene, 0.5);
      expect(casts(ear).map(({ voice }) => voice.status)).toEqual(['skipped']);
      // The first press.
      ear.audible = true;
      run(scene, 0.4);
      expect(casts(ear)).toHaveLength(1);
      run(scene, 0.2);
      expect(casts(ear).map(({ voice }) => voice.status)).toEqual(['skipped', 'scheduled']);

      // A hide stops every voice.
      ear.audible = false;
      casts(ear)[1]!.voice.status = 'stopped';
      scene.silenceSoundInFlight();
      hide(100);
      scene.tick(0.01);
      ear.audible = true;
      run(scene, 1.1);
      expect(casts(ear).map(({ voice }) => voice.status)).toEqual(['skipped', 'stopped', 'skipped', 'scheduled']);

      scene.showRaising('peer', undefined, 'done');
      expect(casts(ear)[3]!.voice.stops).toBe(1);
      expect(heardOf(ear, 'raised').map(({ event }) => event)).toEqual([{ kind: 'raised', entityId: 'peer', landsIn: 0, fromStart: true }]);
      run(scene, 2);
      expect(casts(ear)).toHaveLength(4);
      expect(heardOf(ear, 'raised')).toHaveLength(1);
    });
  });
});

describe('footsteps', () => {
  const GAIT_CLIPS = ['Idle', 'Walking_A', 'Running_A', 'Sneaking', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right'].map(
    (name) => new THREE.AnimationClip(name, CLIP_SECONDS, []),
  );
  const CONTACTS = bundledSoundRegistry().footsteps.contacts;
  const DREAMER = 'dreamer-vigils';
  /** A field that never arrives, so each sector stands on its background. */
  const UNPAINTED: GroundRasterizer = { rasterize: () => {} };

  interface Walker {
    id: string;
    from: Point;
    travel: Heading;
    facing: Heading;
  }

  /** The player standing on `sector`, a frame drawn, with each walker placed where it starts. */
  function stepping(sector: ReturnType<typeof outdoorSector>, walkers: readonly (Walker & { overrides?: Partial<ClientEntity> })[], rasterizer = UNPAINTED) {
    const combat = combatScene({ clips: GAIT_CLIPS, rasterizer });
    combat.scene.addSector(sector);
    place(combat.scene, 'self', { x: 2, z: 2 }, { characterModelId: DREAMER });
    for (const walker of walkers)
      place(combat.scene, walker.id, walker.from, { characterModelId: DREAMER, gait: 'run', facing: walker.facing, ...walker.overrides });
    combat.scene.tick(0.01);
    return { ...combat, ear: listening(combat.scene) };
  }

  /**
   * Moves each walker along its travel at `speed` for `seconds`, a step each hundredth, then lets it
   * stand half a second, and answers each footstep heard with when it was, from the first step.
   */
  function stride(scene: WorldScene, ear: Ear, walkers: readonly Walker[], seconds: number, speed = 1) {
    const heard: { event: Extract<CombatSound, { kind: 'footstep' }>; at: number }[] = [];
    const step = 0.01;
    for (let index = 1; index <= Math.round((seconds + 0.5) / step); index += 1) {
      if (index * step <= seconds + 1e-9) {
        for (const walker of walkers) {
          const along = index * step * speed;
          const toward = headingRadians(walker.travel);
          scene.updatePosition(
            walker.id,
            { x: walker.from.x + Math.sin(toward) * along, z: walker.from.z + Math.cos(toward) * along },
            walker.facing,
            walker.travel,
          );
        }
      }
      const before = ear.heard.length;
      scene.tick(step);
      for (const { event } of ear.heard.slice(before)) if (event.kind === 'footstep') heard.push({ event, at: index * step });
    }
    return heard;
  }

  it.each([
    { pose: 'walking', gait: 'jog', travel: 90, facing: 90, clip: 'Walking_A' },
    { pose: 'running', gait: 'run', travel: 90, facing: 90, clip: 'Running_A' },
    { pose: 'backpedaling', gait: 'run', travel: 270, facing: 90, clip: 'Walking_Backwards' },
    { pose: 'strafing left', gait: 'run', travel: 90, facing: 0, clip: 'Running_Strafe_Left' },
    { pose: 'strafing right', gait: 'run', travel: 270, facing: 0, clip: 'Running_Strafe_Right' },
  ] as const)('puts each foot down once a cycle, as its clip sets it down, $pose', ({ gait, travel, facing, clip }) => {
    const walker = { id: 'peer', from: { x: 10, z: 10 }, travel, facing };
    const { scene, ear } = stepping(outdoorSector('Meadow', { x: 0, z: 0 }), [{ ...walker, overrides: { gait } }]);

    const heard = stride(scene, ear, [walker], 1.75);

    const [first, second] = CONTACTS[clip]!;
    const expected = [first!, second!, CLIP_SECONDS + first!, CLIP_SECONDS + second!];
    expect(heard).toHaveLength(expected.length);
    heard.forEach(({ at }, index) => expect(at).toBeCloseTo(expected[index]!, 1));
    expect(heard[0]!.event).toEqual({ kind: 'footstep', entityId: 'peer', surface: 'grass', landsIn: 0, fromStart: true });
  });

  it("comes down on the floor's heaviest material underfoot, and on the background before the field arrives", () => {
    const band = (id: string, fromX: number, toX: number, opacity: number): GroundMark => ({
      id,
      materialId: 'cobble-town',
      opacity,
      shape: {
        kind: 'polygon',
        points: [
          { x: fromX, z: 0 },
          { x: toX, z: 0 },
          { x: toX, z: 20 },
          { x: fromX, z: 20 },
        ],
      },
    });
    // Cobbles faint enough west of x 5.5 that the meadow still outweighs them, and heavier east of it.
    const square = outdoorSector(
      'Square',
      { x: 0, z: 0 },
      {
        ground: { backgroundMaterialId: 'grass-meadow', marks: [band('faint', 0, 5.5, 0.4), band('laid', 5.5, 20, 0.6)] },
      },
    );
    const walker = { id: 'peer', from: { x: 2, z: 10 }, travel: 90, facing: 90 };
    const painted = stepping(square, [walker], { rasterize: (inputs, done) => done(rasterizeGround(inputs)) });

    // At 4 m/s the running feet come down near x 2.5, 4.6, 6.5, and 8.6.
    expect(stride(painted.scene, painted.ear, [walker], 1.75, 4).map(({ event }) => event.surface)).toEqual(['grass', 'grass', 'stone', 'stone']);

    const unpainted = stepping(outdoorSector('Hall', { x: 0, z: 0 }, { ground: { backgroundMaterialId: 'wood-warm', marks: [band('laid', 0, 20, 1)] } }), [
      walker,
    ]);
    expect(stride(unpainted.scene, unpainted.ear, [walker], 1.75, 4).map(({ event }) => event.surface)).toEqual(['wood', 'wood', 'wood', 'wood']);

    const flooded = stepping(outdoorSector('Pool', { x: 0, z: 0 }, { ground: { backgroundMaterialId: 'still-water', marks: [] } }), [walker]);
    expect(stride(flooded.scene, flooded.ear, [walker], 1.75, 4).map(({ event }) => event.surface)).toEqual(['water', 'water', 'water', 'water']);
  });

  it("puts a heavy body's feet down as its own clip sets them down, each at its level", () => {
    const rhino = { id: 'monster:1', from: { x: 4, z: 2 }, travel: 0, facing: 0 };
    const { scene, ear } = stepping(outdoorSector('Meadow', { x: 0, z: 0 }), [{ ...rhino, overrides: { characterModelId: 'dust-rhino' } }]);

    const heard = stride(scene, ear, [rhino], 2.9);

    const { gain, contacts, gains } = bundledSoundRegistry().footsteps.bodies['dust-rhino']!;
    const run = contacts['Running_A']!.map((at, index) => ({ at, gainDb: gain + gains['Running_A']![index]! }));
    const first = run.findIndex(({ gainDb }) => gainDb === heard[0]!.event.heavy!.gainDb);
    const due = heard.map((_, index) => {
      const turn = first + index;
      return { at: Math.floor(turn / run.length) * CLIP_SECONDS + run[turn % run.length]!.at, gainDb: run[turn % run.length]!.gainDb };
    });
    expect(heard.length).toBeGreaterThanOrEqual(8);
    expect(heard.map(({ event }) => event.heavy!.gainDb)).toEqual(due.map(({ gainDb }) => gainDb));
    heard.forEach(({ at }, index) => expect(at - heard[0]!.at).toBeCloseTo(due[index]!.at - due[0]!.at, 1));
  });

  it("hears a heavy body's foot only once its gait draws most of it, not as the loop starts on a contact", () => {
    const sentinel = { id: 'monster:1', from: { x: 4, z: 2 }, travel: 0, facing: 0 };
    const { scene, ear } = stepping(outdoorSector('Meadow', { x: 0, z: 0 }), [{ ...sentinel, overrides: { characterModelId: 'bronze-sentinel' } }]);

    const heard = stride(scene, ear, [sentinel], 1.75);

    expect(bundledSoundRegistry().footsteps.bodies['bronze-sentinel']!.contacts['Running_A']).toEqual([0, 0.5]);
    expect(heard).toHaveLength(3);
    heard.forEach(({ at }, index) => expect(at).toBeCloseTo([0.5, 1, 1.5][index]!, 1));
  });

  it('hears the six nearest of a herd walking, every step of theirs, and none of the rest', () => {
    const herd = [9, 3, 8, 4, 7, 5, 6, 10].map((x) => ({
      id: `monster:${x}`,
      from: { x, z: 2 },
      travel: 0,
      facing: 0,
      overrides: { characterModelId: 'boar' },
    }));
    const { scene, ear } = stepping(outdoorSector('Meadow', { x: 0, z: 0 }), herd);

    const heard = stride(scene, ear, herd, 2);

    const steps = (id: string): number => heard.filter(({ event }) => event.entityId === id).length;
    for (const x of [3, 4, 5, 6, 7, 8]) expect(steps(`monster:${x}`)).toBeGreaterThanOrEqual(4);
    expect([steps('monster:9'), steps('monster:10')]).toEqual([0, 0]);
  });

  it('sounds no body past hearing, nor a wolf beside the player', () => {
    const walkers = [
      { id: 'near', from: { x: 17, z: 2 }, travel: 0, facing: 0 },
      { id: 'far', from: { x: 27, z: 2 }, travel: 0, facing: 0 },
      { id: 'monster:1', from: { x: 3, z: 2 }, travel: 0, facing: 0, overrides: { characterModelId: 'wolf' } },
    ];
    const { scene, ear } = stepping(outdoorSector('Meadow', { x: 0, z: 0 }, { size: { width: 40, depth: 40 } }), walkers);

    const heard = stride(scene, ear, walkers, 1.75);

    expect(new Set(heard.map(({ event }) => event.entityId))).toEqual(new Set(['near']));
    expect(heard).toHaveLength(4);
  });
});

describe('marks on ground the caster does not stand level with', () => {
  /** Ground rising 5 cm a meter eastward, as off a dais, with a caster standing on it at x 10. */
  const groundHeight = (point: Point) => 0.05 * point.x;

  function raised(ground: (point: Point) => number = groundHeight, floor?: Rect): { effects: CombatEffects; tick: (seconds: number) => void } {
    let nowMs = 0;
    const node = new THREE.Object3D();
    node.position.set(10, ground({ x: 10, z: 10 }), 10);
    const caster: EffectBody = {
      kind: 'monster',
      condition: 'hale',
      node,
      jolt: new THREE.Object3D(),
      modelHolder: new THREE.Object3D(),
      radius: 0.5,
      facing: 90,
      headHeight: 1,
    };
    const host: CombatEffectsHost = {
      body: (entityId) => (entityId === 'monster:1' ? caster : undefined),
      bodies: () => [['monster:1', caster]],
      playerId: () => undefined,
      playOneShot: () => undefined,
      lungeStrikeIn: () => undefined,
      paceLunge: () => {},
      endOneShot: () => {},
      budModel: () => ({ model: new THREE.Object3D(), clips: [] }),
      sayCombatText: () => '',
      nameReach: () => 0,
      overlayScale: () => 1,
      now: () => nowMs,
      groundHeight: ground,
      floor: () => floor,
    };
    const effects = new CombatEffects(host, new THREE.Quaternion(), false);
    const tick = (seconds: number) => {
      for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += 0.01) {
        nowMs += 10;
        effects.tick(0.01);
      }
    };
    return { effects, tick };
  }

  const areas = (effects: CombatEffects) =>
    effects.root.children.filter((child): child is THREE.Mesh => child.visible && ringUniforms(child as THREE.Mesh)?.['uFill'] !== undefined);

  it('lays a telegraph’s area and its strike’s ring on the ground at its point', () => {
    const { effects, tick } = raised();
    effects.telegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'wing-gust', x: 13, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 });
    tick(0.1);
    expect(areas(effects).map((area) => area.position.y)).toEqual([groundHeight({ x: 13, z: 10 }) + GROUND_RING_LIFT]);
    tick(2.45);
    const flare = effects.root.children.filter(
      (child) =>
        child.visible &&
        (ringUniforms(child as THREE.Mesh)?.['uColor']?.value as THREE.Color | undefined)?.getHex() === TELEGRAPH_COLOR &&
        ringUniforms(child as THREE.Mesh)?.['uMax'] !== undefined,
    );
    expect(flare.map((ring) => ring.position.y)).toEqual([groundHeight({ x: 13, z: 10 }) + GROUND_RING_LIFT]);
  });

  it("keeps a telegraph's area and its strike's ring to the floor of a room, and lets them run on outdoors", () => {
    for (const [floor, corners] of [
      [{ x: 0, z: 0, width: 15, depth: 12 }, [0, 0, 15, 12]],
      [undefined, [-1e6, -1e6, 1e6, 1e6]],
    ] as const) {
      const { effects, tick } = raised(groundHeight, floor);
      effects.telegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'roar', x: 13, z: 10, heading: 0, seconds: 1, totalSeconds: 1 });
      const drawn: THREE.Mesh[] = [];
      for (let step = 0; step < 12; step += 1) {
        tick(0.1);
        for (const child of effects.root.children) if (child.visible) drawn.push(child as THREE.Mesh);
      }
      const marks = [...new Set(drawn)].filter((mesh) => ringUniforms(mesh)?.['uFill'] !== undefined || ringUniforms(mesh)?.['uMax'] !== undefined);
      expect(marks).toHaveLength(2);
      for (const mark of marks) {
        expect((ringUniforms(mark)!['uFloor']!.value as THREE.Vector4).toArray()).toEqual(corners);
        const { fragmentShader } = mark.material as THREE.ShaderMaterial;
        expect(fragmentShader).toContain(KEEP_TO_FLOOR_GLSL);
        expect(fragmentShader).toContain('keepToFloor(vGround);');
      }
    }
    // Past any edge: the north-west corner's bound it from below, the south-east one's from above.
    expect(KEEP_TO_FLOOR_GLSL).toContain('if (any(lessThan(at, uFloor.xy)) || any(greaterThan(at, uFloor.zw))) discard;');
  });

  it('lays a line over the step its caster stands on and over the floor past it, each part on the ground under it', () => {
    // A dais 23 cm high reaching to x 11.5, the caster on it at x 10, the floor beyond.
    const stepped = (point: Point) => (point.x < 11.5 ? 0.228 : 0);
    const { effects, tick } = raised(stepped);
    effects.telegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'sting', x: 10, z: 10, heading: 90, seconds: 2, totalSeconds: 2 });
    tick(0.1);
    const [area] = areas(effects);
    area!.updateMatrixWorld(true);
    /** Where the drawn lane lies over the ground point at `x` along its middle. */
    const liesAt = (x: number): number | undefined =>
      new THREE.Raycaster(new THREE.Vector3(x, 5, 10.3), new THREE.Vector3(0, -1, 0)).intersectObject(area!)[0]?.point.y;
    const length = TELEGRAPHS.sting.area.length;
    for (let x = 10.05; x < 10 + length; x += 0.1) {
      // A part of the lane a little short of the dais's edge or past it lies on the ground under it.
      if (Math.abs(x - 11.5) < 0.25) continue;
      expect(liesAt(x), `at x ${x}`).toBeCloseTo(stepped({ x, z: 10 }) + GROUND_RING_LIFT, 9);
    }
  });

  /** How far from a step's edge the grid cell crossing it may reach: a cell 25 cm across each way at most, corner to corner. */
  const CELL_REACH = 0.36;

  /**
   * Checks every point of a lattice `step` meters apart inside the drawn telegraph's area, past
   * `nearEdge`, by a ray straight down onto the drawn mesh: the area lies `GROUND_RING_LIFT` over the
   * ground there.
   */
  function expectOnGround(area: THREE.Mesh, frame: TelegraphMessage, ground: (point: Point) => number, nearEdge: (point: Point) => boolean, step = 0.1): void {
    area.updateMatrixWorld(true);
    let checked = 0;
    for (let x = frame.x - 8.95; x < frame.x + 9; x += step) {
      for (let z = frame.z - 8.95; z < frame.z + 9; z += step) {
        const point = { x, z };
        if (!telegraphCovers(TELEGRAPHS[frame.kind].area, frame, point) || nearEdge(point)) continue;
        const drawn = new THREE.Raycaster(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0)).intersectObject(area)[0]?.point.y;
        expect(drawn, `at ${x.toFixed(2)}, ${z.toFixed(2)}`).toBeCloseTo(ground(point) + GROUND_RING_LIFT, 9);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(100);
  }

  it('lays a line cast south-southwest over a step on the ground under each part of it', () => {
    // A dais 23 cm high reaching south to z 11.5, the caster on it, the floor beyond.
    const stepped = (point: Point) => (point.z < 11.5 ? 0.228 : 0);
    const { effects, tick } = raised(stepped);
    const frame: TelegraphMessage = { id: 'telegraph-1', casterId: 'monster:1', kind: 'sting', x: 10, z: 10, heading: 330, seconds: 2, totalSeconds: 2 };
    effects.telegraph(frame);
    tick(0.1);
    expectOnGround(areas(effects)[0]!, frame, stepped, (point) => Math.abs(point.z - 11.5) < CELL_REACH);
  });

  it('lays a line passing alongside a dais on the dais on one side and on the floor on the other', () => {
    // A dais 23 cm high reaching south to z 10.2, under the lane's north side only.
    const stepped = (point: Point) => (point.z < 10.2 ? 0.228 : 0);
    const { effects, tick } = raised(stepped);
    const frame: TelegraphMessage = { id: 'telegraph-1', casterId: 'monster:1', kind: 'sting', x: 10, z: 10, heading: 90, seconds: 2, totalSeconds: 2 };
    effects.telegraph(frame);
    tick(0.1);
    expectOnGround(areas(effects)[0]!, frame, stepped, (point) => Math.abs(point.z - 10.2) < CELL_REACH);
  });

  it.each(['wing-gust', 'bloom'] as const)('lays a %s cast from a dais on the dais and on the floor round it', (kind) => {
    // A round dais 23 cm high and 1.5 m across each way from the caster, as the Queen's.
    const dais = (point: Point) => (Math.hypot(point.x - 10, point.z - 10) < 1.5 ? 0.228 : 0);
    const { effects, tick } = raised(dais);
    const frame: TelegraphMessage = { id: 'telegraph-1', casterId: 'monster:1', kind, x: 10, z: 10, heading: 0, seconds: 4, totalSeconds: 4 };
    effects.telegraph(frame);
    tick(0.1);
    // Bloom's ring starts 2.5 m out, past the dais, so a coarser lattice still checks every part of it it covers.
    expectOnGround(
      areas(effects)[0]!,
      frame,
      dais,
      (point) => Math.abs(Math.hypot(point.x - 10, point.z - 10) - 1.5) < CELL_REACH,
      kind === 'bloom' ? 0.5 : 0.3,
    );
  });

  it('samples the ground under a small area as often as its size asks, far less often than under Bloom', () => {
    /** The ground heights the tick laying `kind`'s area asks for. */
    const asked = (kind: 'wail' | 'bloom'): number => {
      let calls = 0;
      const { effects, tick } = raised((point) => {
        calls += 1;
        return groundHeight(point);
      });
      effects.telegraph({ id: 'telegraph-1', casterId: 'monster:1', kind, x: 10, z: 10, heading: 0, seconds: 4, totalSeconds: 4 });
      calls = 0;
      tick(0.01);
      return calls;
    };
    // Cells 25 cm across at most: Wail's 8 m in 32, Bloom's 16 m in 64, a vertex at each corner.
    expect(asked('wail')).toBeLessThanOrEqual(33 ** 2 + 2);
    expect(asked('bloom')).toBeGreaterThanOrEqual(65 ** 2);
  });

  it.each([
    ['a line', 'sting', 10],
    ['a larger ring', 'bloom', 14],
  ] as const)('lays a circle flat on flat ground with a mesh %s over a step was laid on before', (_label, kind, z) => {
    const stepped = (point: Point) => (point.z < 11.5 ? 0.228 : 0);
    const { effects, tick } = raised(stepped);
    const seconds = TELEGRAPHS[kind].seconds;
    const before = Array.from({ length: EFFECT_POOL_SIZES.telegraphs }, (_, index) => `telegraph-${index}`);
    // Cast from the dais or from the floor south of it, each reaching over the step.
    for (const id of before) effects.telegraph({ id, casterId: 'monster:1', kind, x: 10, z, heading: 0, seconds, totalSeconds: seconds });
    tick(0.1);
    const laid = areas(effects);
    expect(laid).toHaveLength(before.length);
    tick(seconds + 0.5);
    expect(areas(effects)).toEqual([]);
    // Well south of the dais, the gust's whole circle lies on the floor.
    const frame: TelegraphMessage = { id: 'telegraph-gust', casterId: 'monster:1', kind: 'wing-gust', x: 10, z: 20, heading: 0, seconds: 4, totalSeconds: 4 };
    effects.telegraph(frame);
    tick(0.1);
    const [gust] = areas(effects);
    expect(laid).toContain(gust);
    expectOnGround(gust!, frame, stepped, () => false, 0.3);
  });

  it('throws a bud from the caster down to the ground at its point, and lays its area there', () => {
    const { effects, tick } = raised();
    effects.telegraph({ id: 'telegraph-1', casterId: 'monster:1', kind: 'bud', x: 16, z: 10, heading: 90, seconds: 11, totalSeconds: 11 });
    tick(3);
    const holder = effects.root.children.find((child) => child.visible && child instanceof THREE.Group)!;
    expect(holder.position.toArray()).toEqual([16, groundHeight({ x: 16, z: 10 }), 10]);
    expect(areas(effects).map((area) => area.position.y)).toEqual([groundHeight({ x: 16, z: 10 }) + GROUND_RING_LIFT]);
  });
});
