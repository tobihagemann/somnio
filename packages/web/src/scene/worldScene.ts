/**
 * The Three.js world scene.
 */
import * as THREE from 'three';
import { drivenOff } from '@/client/clientWorld';
import type { ClientEntity, ClientWorld } from '@/client/clientWorld';
import type { AbilityShown, RaiseOutcome, RaiseProgress, Refusal, SpeechBubbleRequest, TargetMark, WorldRenderSurface } from '@/client/renderSurface';
import { contactsPassed, footContacts, footstepSurface } from '@/audio/footsteps';
import { HEARING_SILENT_METRES } from '@/audio/hearing';
import type { VoiceHandle } from '@/audio/soundEngine';
import {
  EDGE_TOLERANCE,
  MONSTER_KINDS,
  MONSTER_KIND_IDS,
  clamp,
  closestOnRect,
  closestOnSegment,
  distance,
  distanceToRect,
  fixtureCarrierId,
  groundHeightAt,
  headingRadians,
  hourOfDay,
  itemLabelKey,
  modelToWorld,
  neighbourSectors,
  nightmareLabelKey,
  objectModel,
  paddedRasterRect,
  peopleScale,
  rectContains,
  relativeDirection,
  resolveDoor,
  sectorAt,
  sectorOrigin,
  sectorRect,
  trophyLabelKey,
  wardrobeRow,
  wornStem,
  worldSecondsAt,
  worldToModel,
} from '@somnio/core';
import type {
  AbilityId,
  EffectId,
  EliteTraitId,
  FootstepSounds,
  FootstepSurface,
  Heading,
  LightKind,
  ModelRegistry,
  MonsterKindId,
  People,
  Point,
  QuestMarker,
  Rect,
  ResolvedDoor,
  Size,
  SpaceCollision,
  WardrobeRow,
  WorldClockReading,
} from '@somnio/core';
import { CONDITIONS, HANDS, sameOutfit } from '@somnio/protocol';
import type {
  Condition,
  EquipSlot,
  Gait,
  Hand,
  LootMessage,
  Outfit,
  OutfitPiece,
  Placement,
  SectorView,
  SensedBearingMessage,
  TelegraphMessage,
  ThrownFromMessage,
} from '@somnio/protocol';
import { t } from '@/i18n';
import { CLIP_TRANSITION_DURATION, MAX_TICK_DELTA, MOTION_GRACE_WINDOW, movementPose, resolveClipName, resolveOneShotClipName } from './animation';
import type { AnimationPose, OneShot } from './animation';
import { ORTHO_RIG, applyFrustum, cameraPosition, clampedScale, frustumBounds, scaleForZoomFactor } from './cameraRig';
import {
  CRUMBLE_SECONDS,
  CombatEffects,
  GROUND_RING_LIFT,
  GROUND_RING_WIDTH,
  HELD_PROP,
  MAX_SHAKE_METRES,
  RAISE_COLOR,
  RAISE_RING_RADII,
  strikeDelay,
} from './combatEffects';
import type { CombatSound } from './combatEffects';
import { SUN_SHADOW, doorLightState, sunState } from './dayNightSun';
import { MOVING_SHADOW_LAYER, STATIC_SHADOW_LAYERS, SunSnapshots, outrunsSnapshots, snapshotCentre, snapshotTimes } from './sunSnapshots';
import { groundFieldKey, rasterizeGround } from './groundField';
import type { GroundField, GroundFieldInputs } from './groundField';
import { GROUND_MATERIAL_IDS, GROUND_RECIPES, groundFragmentChunks, groundMaterialChannel } from './groundMaterials';
import { defaultGroundRasterizer } from './groundRasterizer';
import type { GroundRasterizer } from './groundRasterizer';
import { FLAT_TILT, GrassSpring, IMPACT_PRESS_RATE } from './grassSpring';
import type { GrassBatch, GrassContact } from './grassSpring';
import { GRASS_MODEL_IDS, PEBBLE_MODEL_ID, scatterSector } from './scatter';
import type { Scatter, ScatterTuft } from './scatter';
import { defaultScatterer } from './scatterer';
import type { Scatterer } from './scatterer';
import { layoutBubbles, tailTip } from './bubbleLayout';
import { EliteAuras } from './eliteAuras';
import { compileFadeOut, fadeOut } from './fadeOut';
import { QuestMarkers } from './questMarkers';
import { REFUSAL_PLATE, RefusalPlates } from './refusalPlates';
import { BURST_ARC, LootMarkers, THROW_ARC } from './lootMarkers';
import type { LootThrow } from './lootMarkers';
import type { BubbleMode, BubbleRequest, ScreenDisc, ScreenPoint, ScreenRect, ScreenSize } from './bubbleLayout';
import type { PlacedBubble, PlacedBubbles } from './bubbleLayer';
import {
  NAME_PLAQUE,
  OVERLAY_METRES_PER_PIXEL,
  PLAQUE_FEET_GAP,
  namePlaqueBackground,
  overlayMagnification,
  overlayMaterial,
  overlayTexture,
  renderNamePlaque,
  speechBubbleFrameSize,
} from './overlayArt';
import type { RasterArt } from './overlayArt';
import { CHARACTER_SCALE, PLACEHOLDER_HEIGHT, easedHeight, placeholderFootprint, placementElevation } from './placement';
import { PROP_LIGHT_COLOR, PROP_LIGHT_DECAY, PROP_LIGHT_DISTANCE, PROP_LIGHT_POOL_SIZE, PROP_LIGHT_PRESETS, flameFlicker, flamePhase } from './propLights';
import { SKINNED_DEPTH_MATERIAL, prototypeMeshesOf } from './modelAssets';
import type { ModelAssets, PrototypeMesh } from './modelAssets';
import { PORTRAIT, PORTRAIT_LAYERS, PORTRAIT_SLOTS, PortraitPass, bodyFraming, portraitFraming, setPortraitLayer } from './portraits';
import type { PortraitRenderer, PortraitShot, PortraitSlot, PortraitSubject } from './portraits';
import { yawStep } from './yawSlew';
import { guardDirectLights } from './lightGuard';
import { smoothShadowEdges } from './shadowEdges';
import { BAKED_OUTFIT, WARDROBE_STEP_MS, WardrobeMaterial, WardrobeTextures, bakeOutfit, isPrepared, preparePiece } from './wardrobe';
import type { PreparedPiece } from './wardrobe';

/**
 * Per-entity render state the scene mutates each frame.
 *
 * The entity record is a value rebuilt from every inbound frame, so the walk clock and the slewed
 * yaw cannot live there — they live here, keyed by entity id.
 */
interface EntityRenderState {
  id: string;
  /** Translation only. Overlays hang off this, so it must never carry the facing yaw. */
  node: THREE.Object3D;
  /** Between the node and the model holder: the stagger and the lift of the combat effects move it, render-only, so a move never fights them. */
  jolt: THREE.Object3D;
  /** Carries the yaw and the swappable model, so a post-prewarm swap never moves the overlays. */
  modelHolder: THREE.Object3D;
  mixer: THREE.AnimationMixer | undefined;
  action: THREE.AnimationAction | undefined;
  kind: ClientEntity['kind'];
  characterModelId: string;
  /** A dreamer's people, which the pieces they wear are fitted to. */
  people: People | undefined;
  name: string;
  /** The trait an elite carries, which names it and colours its aura. */
  trait: EliteTraitId | undefined;
  radius: number;
  facing: Heading;
  gait: Gait;
  /** Where the entity stands on the ground plane; the node's height eases after it. */
  position: Point;
  travelHeading: Heading | undefined;
  currentYaw: number;
  lastMotionTime: number;
  pendingMotion: boolean;
  isPlaceholder: boolean;
  /**
   * How far above its node the model reaches standing, measured once when the model is put in, in
   * its idle pose, so a body put in lying fallen still measures its standing height. `headPoint` is
   * what follows the pose.
   */
  headHeight: number;
  /** How far across the ground the model reaches from its node, a snout or a tail included, measured with `headHeight` in the same pose. A press picks the body by at least this. A placeholder's is `0`, since it is drawn from the radius. */
  bodyReach: number;
  /** The model's head bone, which a fallen body's head is followed down by; `undefined` for a model without one. */
  headBone: THREE.Object3D | undefined;
  /** The bones that brush grass: the feet and toes on the ground, and the lower legs wading through it. */
  grassBones: { bone: THREE.Object3D; foot: boolean }[];
  /** How far above the node the head bone stands in the idle pose; always positive where `headBone` is set. */
  headBoneRest: number;
  /** The head bone's own direction that pointed straight up in that idle pose, which its world matrix as posed now carries to the way the head points. */
  headBoneUp: THREE.Vector3;
  /**
   * Each bone of the body's skeleton as it skins a vertex in the idle pose `headHeight` is measured
   * in, relative to the node (`standingSkin`). What a bake's head wears is measured through it, so it
   * measures standing however the body now lies or moves. `undefined` for a body without a skeleton.
   */
  standingSkin: THREE.Matrix4[] | undefined;
  /** Label under the feet. Created on first placement and rebuilt on a kind, name, or condition change, and when the pointer comes over a hale nightmare or leaves it. */
  namePlaque: THREE.Object3D | undefined;
  /** The plaque's own mesh, which carries its draw order. */
  namePlaquePlate: THREE.Mesh | undefined;
  pose: AnimationPose | undefined;
  condition: Condition;
  /** A clip playing once over the looping pose; `held` keeps its last frame until the entity stands again. */
  oneShot: { action: THREE.AnimationAction; held: boolean } | undefined;
  /** When the fall of a body that lies fallen starts, on the scene's clock, while it waits for the blow that felled it to land. */
  fallsAt: number | undefined;
  /** What a dreamer wears and holds, and the models hung on the hands' bones for what they hold. */
  outfit: Outfit | undefined;
  heldProps: Partial<Record<Hand, THREE.Object3D>>;
  /**
   * The one mesh a dreamer's body is drawn as, under its model, the parts it was joined from, the
   * ranges of its vertices the head wears, and how far that stands above the head, in metres, once
   * measured (`WorldScene.headRise`); `undefined` while the model's own meshes draw it.
   */
  dressed:
    { mesh: THREE.SkinnedMesh; parts: readonly PreparedPiece[]; onHead: readonly [start: number, end: number][]; headRise: number | undefined } | undefined;
}

/** A body waiting to be dressed in what it wore as it was queued (`WorldScene.dressBody`). */
interface DressingJob {
  state: EntityRenderState;
  /** The body's model as it was queued. */
  model: THREE.Object3D;
  /** The worn pieces it was queued for. */
  worn: OutfitPiece[];
}

/** The next piece of work toward dressing a body, budgeted at its kind's worst case (`WARDROBE_STEP_MS`). */
interface DressingStep {
  kind: keyof typeof WARDROBE_STEP_MS;
  run: () => void;
}

/** A body leaving the scene, no entity of it any more, taken out over `seconds` from `startedAt` (`WorldScene.depart`). */
interface DepartingBody {
  node: THREE.Object3D;
  mixer: THREE.AnimationMixer | undefined;
  startedAt: number;
  seconds: number;
  /** Takes it `k` of the way out: 0 as it was, 1 gone. */
  step(k: number): void;
  /** Lets go of what its going made, once its node is disposed. */
  end?(): void;
}

/** A speech bubble, with what it was asked to show, so every frame can place it again. */
interface SpeechBubble {
  request: SpeechBubbleRequest;
  expiresAtMs: number;
  /** Its frame, a yell's teeth included, in metres of overlay art on the screen. */
  size: ScreenSize;
  mode: BubbleMode | undefined;
  /** The offset from its speaker's head it held last tick; `undefined` while it hung from no head. */
  spot: ScreenPoint | undefined;
  /** What it hung from last tick, and whether that was its speaker's head; `undefined` while it hung from nothing. */
  anchor: { at: ScreenPoint; head: boolean } | undefined;
  /** Where its middle is drawn, gliding after where the layout puts it; `undefined` before its first frame. */
  drawn: ScreenPoint | undefined;
}

/** How large a fallen dreamer's marker is drawn on the page, in CSS pixels: its badge, the arrow round it, and its name under it. */
export const SENSED_MARKER_PIXELS = { width: 96, height: 66 } as const;

/** A fallen dreamer's marker as the scene placed it: at the screen's edge toward where they lie, in metres of overlay art from the screen's middle. */
export interface PlacedMarker {
  name: string;
  /** Where they lie in the space. */
  at: Point;
  centre: ScreenPoint;
  /** The way they lie from the marker on the screen, in radians counter-clockwise from the right. */
  toward: number;
}

export interface PlacedMarkers {
  /** Half the screen's width and height. */
  halfSize: ScreenPoint;
  markers: readonly PlacedMarker[];
}

/** What a press on the play field lands on. */
export type PressTarget =
  | { kind: 'loot'; lootId: string }
  | { kind: 'entity'; entityId: string }
  | { kind: 'fixture'; carrierId: string }
  | { kind: 'door'; sector: string; doorId: string }
  | { kind: 'ground'; point: Point };

/** What the layout is asked about one bubble, and what its tail points at once it is placed. */
interface BubbleEntry {
  bubble: SpeechBubble;
  request: BubbleRequest;
  /** Whether its anchor is its speaker's head. */
  fromHead: boolean;
  /** What a fixed bubble's tail points toward: the wall the voice comes through. */
  wall: ScreenPoint | undefined;
}

/** The ring a press drops where it holds the ground, or on the body, fixture, or drop it walks the player to. It stays on the walk's destination, following a body as it moves, and lifts away when that walk ends. */
interface PressMarker {
  mesh: THREE.Mesh;
  /** Where it lies once down: a point of the space, at the height a body there stands at. */
  at: { x: number; z: number; height: number };
  droppedAtMs: number;
  /** When it begins to rise again; `undefined` while it is down. */
  liftsAtMs: number | undefined;
}

/** A body the queue's trail passes through: its feet as drawn, and how far from them the dots keep. */
interface TrailMark {
  at: Point;
  clearance: number;
}

/** A leg of the queue's trail as last placed: its ends, their clearances, and its dots, each as x, y, z. */
interface TrailLeg {
  from: Point;
  to: Point;
  clearances: readonly [number, number];
  dots: number[];
}

interface PlacedModel {
  node: THREE.Object3D;
  placement: Placement;
  isPlaceholder: boolean;
  /** The flame it carries in a room; `undefined` for a model with none, and for every placement outdoors. */
  emitter: Emitter | undefined;
}

/** A flame a room's placement carries. Its halo hangs on the placement's node, where the flame burns, so it moves and turns with it. */
interface Emitter {
  kind: LightKind;
  halo: THREE.Sprite;
  /** Where in its flicker it is, spread over the room's flames when the room is added. */
  phase: number;
}

interface DrawnSector {
  view: SectorView;
  /** Its doors that resolve, by id. */
  doors: { id: string; resolved: ResolvedDoor }[];
  /** The ids of its doors that open to the outdoors. */
  outdoorDoorIds: readonly string[];
  /** Stands at the sector's origin, so its records keep their sector-relative positions. */
  group: THREE.Object3D;
  /** The view's placements built so far, in record order. Those past them wait to be built. */
  placements: PlacedModel[];
  fixtures: DrawnFixture[];
  /** How far a sector queued to be built can show, in the space; `undefined` for one built at once. */
  extent: SectorExtent | undefined;
}

/**
 * How far a sector's drawing can reach, as `buildInReach` reads it: a rect of the space round its
 * ground and every placement as far as its model's crown shows and its sides reach, and the height the
 * highest top of its placements reaches, which throws the longest shadow.
 */
interface SectorExtent {
  rect: Rect;
  height: number;
}

/** How far a model reaches from its origin, measured once from its prototype: up to its top, and across the ground in any direction. */
interface ModelReach {
  height: number;
  across: number;
}

/** What a sector no longer drawn leaves to dispose: its group, its ground, and its scatter, disposed at once or, left in play, by a later step (`workSectors`). */
interface SectorDisposal {
  group: THREE.Object3D | undefined;
  ground: DrawnGround | undefined;
  /** The scene's tick of the frame it left the draw set in, which disposes nothing of it. */
  leftIn: number;
}

/** The next piece of work toward drawing the sectors, budgeted at its kind's worst case (`SECTOR_STEP_MS`). */
interface SectorStep {
  kind: keyof typeof SECTOR_STEP_MS;
  run: () => void;
}

/** A fixture as drawn: the node of the placement that carries it, and an unturned point at its foot that a quest mark hangs over. */
interface DrawnFixture {
  carrierId: string;
  node: THREE.Object3D;
  anchor: THREE.Object3D;
}

/**
 * A sector's painted ground. It hangs off the space root, not the sector's group, because it has to
 * outlive a re-add of the sector: the field drawn stays until the one for the sector's new inputs
 * arrives.
 */
interface DrawnGround {
  mesh: THREE.Mesh;
  /** What the drawn field was rasterized from; `undefined` while the flat background stands in. */
  key: string | undefined;
  field: GroundField | undefined;
  /** What the field asked for last was rasterized from; a field for anything else is stale. */
  pending: string | undefined;
  /** What grows on the ground, and what it was placed from: the field and the placements and doors here and next door. */
  scatter: { group: THREE.Object3D; key: string; batches: GrassBatch[] } | undefined;
  /** What the scatter asked for last was placed from; a scatter placed from anything else is stale. */
  scatterPending: string | undefined;
}

const PLACEHOLDER_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x808080, roughness: 1 });

/** The heights up a fixture's bounds, as shares from its foot to its top, tried in turn for a point its model is drawn at. */
const FIXTURE_POINT_SHARES = [0.5, 0.65, 0.8, 0.35, 0.2];
/** How many points a side of the grid over a door's press region on screen at which `_viewportPointOfDoor` tries it. */
const DOOR_POINT_GRID = 9;
/** How far inside the viewport's edges, in normalized device coordinates, `_viewportPointOfDoor` keeps the points it tries. */
const DOOR_POINT_INSET = 1e-3;

/** Noon of the first day, for a scene with no clock. */
const NOON_WORLD_SECONDS = 12 * 60 * 60;

/** How long the body of a nightmare leaving without crumbling takes to fade out. */
const BODY_FADE_SECONDS = 1.5;

/** The most script a frame spends dressing bodies, in milliseconds: the frame budget's line for loading work. */
export const DRESSING_BUDGET_MS = 6;

/**
 * The most script a frame spends building what no render could show yet and disposing sectors that
 * have left, in milliseconds. It sits inside the frame budget's 6 ms line for loading work, which alone would
 * still build a whole crossing in its first frame, so a crossing's build lands over a few frames.
 */
export const SECTOR_BUDGET_MS = 1;

/**
 * The longest each step of the sectors' work has taken, in milliseconds of script, so a step starts
 * only where its worst case fits the frame's `SECTOR_BUDGET_MS`. `build` is one placement built and
 * attached, its fixtures registered and marked, and `dispose` one left sector's group, ground, and
 * scatter disposed. Both were timed in headless Chrome on the reference at load 3 to 7, at the page
 * clock's 0.1 ms resolution, over crossings of Edaria Square's west and north gates by day and at
 * dusk. A placement was built in at most 0.3 ms over 2,730 builds. A left sector was disposed in at
 * most 1.0 ms over 36, the Graveyard's 267 placements taking longest, so a disposal takes a frame's
 * slice to itself.
 */
export const SECTOR_STEP_MS = { build: 0.3, dispose: 1 } as const;

/** How many ticks past the frame its sector left in a disposal waits behind the builds, after which it goes ahead of them (`workSectors`). */
export const SECTOR_DISPOSAL_WAIT_FRAMES = 10;

/**
 * Where a dressed body's mesh is culled by, in its model's own units round the feet: about half as
 * wide again as the furthest any pack body reaches standing, running, or fallen. A fixed sphere spares
 * three skinning every vertex to measure one.
 */
const DRESSED_BOUNDS = new THREE.Sphere(new THREE.Vector3(), 1.5);

/**
 * How much wider than its furthest vertex from the feet in its idle pose a body's culling sphere is
 * drawn (`WorldScene.measureBody`). Posed at ninths of every clip of every character model of the
 * pack, a vertex reached at most 1.38 times that far: the boar's punch, which carries it off its feet.
 * A dreamer's jumping chop reached 1.26 times, and a fall 1.11.
 */
const BODY_BOUNDS_MARGIN = 1.5;

/** The renderer a world scene draws through. */
export function createWorldRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  guardDirectLights();
  smoothShadowEdges();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  configureWorldRenderer(renderer);
  return renderer;
}

/**
 * three.js does not shadow at all unless asked, and without shadows every prop and character
 * reads as floating. PCF, three's own default, softens each edge, here over a 3x3 grid of taps
 * `shadow.radius` texels apart (`smoothShadowEdges`). The basic filter's hard edge reads as a
 * cut-out. Tone mapping keeps a lit wall from clipping to white, and the neutral curve keeps the
 * painted colours' hue where a filmic one would wash them toward grey.
 */
export function configureWorldRenderer(renderer: Pick<THREE.WebGLRenderer, 'shadowMap' | 'toneMapping' | 'toneMappingExposure'>): void {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
}

/**
 * The finest the world is drawn, in pixels per CSS pixel. A phone at 3 would shade 2.25 times the
 * pixels of a cap at 2, for detail its screen barely shows. The speech bubbles' 2D canvas keeps the
 * display's own ratio, since its text costs little and blurs when scaled.
 */
const MAX_PIXEL_RATIO = 2;

export function sizeWorldRenderer(renderer: Pick<THREE.WebGLRenderer, 'getPixelRatio' | 'setPixelRatio' | 'setSize'>, width: number, height: number): void {
  const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
  // `setPixelRatio` resizes the drawing buffer at the old size, so it runs only when the ratio changed.
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
}

/**
 * Calls `onChange` whenever `root`, which fills the page, takes another size, or `devicePixelRatio`
 * changes. `root` is observed rather than the window's `resize`, because iOS's WKWebView, as in iOS
 * Chrome, fires `resize` on a turn while `root` still has its old height and fires nothing once it
 * settles (WebKit bug 170595). A window moved to a display with another scale changes no size, so a
 * media query for the current ratio is watched as well. That query only notices leaving its own
 * ratio, so each change re-arms the watch with a query for the new one.
 */
export function watchViewport(root: HTMLElement, onChange: () => void): void {
  new ResizeObserver(() => onChange()).observe(root);
  watchPixelRatio(onChange);
}

function watchPixelRatio(onChange: () => void): void {
  window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
    'change',
    () => {
      onChange();
      watchPixelRatio(onChange);
    },
    { once: true },
  );
}

/** Disposes a departing body, then what its going made. */
function letGo(body: DepartingBody): void {
  disposeSubtree(body.node);
  body.end?.();
}

/** The sun's static layer a sector's placement casts on, alternating by index, so each half of a capture draws about half of them. */
function staticShadowLayer(placementIndex: number): number {
  return STATIC_SHADOW_LAYERS[placementIndex % 2]!;
}

/**
 * Enrols a subtree in shadow casting, on the sun's static layer for what is captured in its
 * snapshots or its moving layer for what is drawn into its maps every frame.
 *
 * Called per added subtree rather than once over the scene, because models resolve asynchronously
 * — a single sweep after load would miss every clone the prewarm has not produced yet, and those
 * are exactly the props whose missing shadows read as floating.
 */
function enableShadows(root: THREE.Object3D, layer: number): void {
  root.traverse((object) => {
    if (!(object as THREE.Mesh).isMesh) return;
    object.castShadow = true;
    object.receiveShadow = true;
    object.layers.enable(layer);
  });
}

/** Where the scene's sounds go: each combat moment and footstep, whether one asked for now could start, and the space left behind. */
export interface SceneSoundSink {
  /** The bodies that step audibly, and where in each gait clip their feet come down. */
  readonly footsteps: FootstepSounds;
  sound(event: CombatSound): VoiceHandle | undefined;
  audible(): boolean;
  /** Stops every sound at a body, scheduled or playing, as the player leaves the space. */
  silenceSpace(): void;
}

/** What a sound at a body goes by: what kind of body it is, a nightmare's kind, and what its hands hold. */
export interface SoundSubject {
  kind: ClientEntity['kind'];
  monsterKind: MonsterKindId | undefined;
  mainHand: string | undefined;
  offHand: string | undefined;
}

/**
 * Three.js implementation of the render surface.
 *
 * Real 3D depth: placements and entities sit on the floor at their world XZ and the depth buffer
 * gives draw order for free — no painter's algorithm and no Y-flip.
 *
 * The scene draws whatever sectors it is given. The client hands them over through `enterSpace`
 * and its draw set; a consumer with no connection calls `addSector` and `removeSector` itself.
 */
export class WorldScene implements WorldRenderSurface {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  /** Whether the pointer is a finger, under which a body is picked by a wider capsule. */
  coarsePointer = false;
  /** Whether a sector entering or leaving in play is drawn and disposed over frames (`spreadsNow`). Left off, as in the editor, it is built and disposed at once. */
  spreadSectors = false;

  private readonly assets: ModelAssets;
  private readonly registry: ModelRegistry;
  private readonly now: () => number;
  /** The wall clock the world clock and the sun run on, since a laptop's sleep can pause the page's monotonic clock. */
  private readonly wallNow: () => number;
  private readonly sun = new SunSnapshots();
  /** The sky above and the ground's bounce below, so no side of anything drops to black. */
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  /**
   * The pools of a room's flames: a fixed set, so the scene's light count, and with it every shader
   * program, never changes from room to room. The ones without a flame to light stand at 0.
   */
  private readonly propLights = Array.from(
    { length: PROP_LIGHT_POOL_SIZE },
    () => new THREE.PointLight(PROP_LIGHT_COLOR, 0, PROP_LIGHT_DISTANCE, PROP_LIGHT_DECAY),
  );
  /** The light falling in through a room's door, by the clock. */
  private readonly doorSpill = new THREE.SpotLight(0xffffff, 0, DOOR_SPILL.distance, DOOR_SPILL.angle, DOOR_SPILL.penumbra, DOOR_SPILL.decay);
  /**
   * Every halo is drawn with this one material, made with the first, and never freed: leaving a room
   * releases no program that the next one compiles again.
   */
  private haloMaterial: THREE.SpriteMaterial | undefined;
  /** The flames the pool lights, which during a held swap are still the outgoing space's. */
  private litEmitters: Emitter[] = [];
  /** Whether the space on screen has a door its light falls in through. */
  private litDoor = false;
  /** Holds the flames steady. */
  private readonly reducedMotion: boolean;
  /** Where the sun stands now, which measures how far a sector's shadows reach and which a followed sun shines from. */
  private readonly sunDirection = new THREE.Vector3(0, 1, 0);
  /** Retained so `repositionSun` can re-centre the shadows without recomputing the day/night state. */
  private sunIntensity = 0;
  private readonly sunColor = new THREE.Color();
  /** Holds every sector group and entity of the space on screen. */
  private spaceRoot = new THREE.Object3D();
  /** The outgoing space, parked on screen during a held swap. */
  private previousRoot: THREE.Object3D | undefined;
  private pendingPlayerReveal = false;
  private readonly sectors = new Map<string, DrawnSector>();
  /** The sectors left in play whose disposal waits its turn, oldest first. */
  private disposals: SectorDisposal[] = [];
  /** Counts the scene's ticks, so a disposal knows how long it has waited. */
  private ticks = 0;
  /** By object model, how far it reaches, measured once its prototype has loaded. */
  private readonly modelReaches = new Map<string, ModelReach>();
  private readonly grounds = new Map<string, DrawnGround>();
  /** Sectors whose ground may no longer match its inputs: added, changed, or beside one that was. */
  private readonly dirtyGrounds = new Set<string>();
  private readonly groundRasterizer: GroundRasterizer;
  /** Counts spaces, so a field asked for in the space before is dropped. */
  private groundGeneration = 0;
  /** Sectors whose scatter may no longer match what it was placed from. */
  private readonly scatterDue = new Set<string>();
  private readonly scatterer: Scatterer;
  private readonly grass = new GrassSpring();
  private readonly bending = new Map<GrassBatch, THREE.InstancedBufferAttribute[]>();
  /** One bending copy of each prototype material grass is drawn with, shared by every batch and never freed. */
  private readonly bendingMaterials = new Map<THREE.Material, THREE.Material>();
  /**
   * One mesh of each kind play builds with a material of its own and disposes, a ground and a ring,
   * drawn nowhere and kept for its program. three frees a program with the last material that drew
   * with it. Without these, a door would compile the ground's shader again, since it disposes the old
   * space's grounds before the new ones draw, and so would a ring dropped after the last one went.
   */
  private readonly programKeepers = [
    groundMesh(UNIT_RECT, UNIT_RECT, { columns: 1, rows: 1 }, [new Uint8Array(4), new Uint8Array(4)]),
    groundRingMesh(PRESS_MARKER_RADIUS, SELECTION_RING_COLOR),
  ];
  /** By base, how a hand's model reaches into grass, measured once each; `undefined` for a model with no mesh. */
  private readonly heldReaches = new Map<string, GrassReach | undefined>();
  /** By `LootMarkers.lying`'s key, how a drop's model reaches into grass, measured once each; `undefined` for a model with no mesh. */
  private readonly lyingReaches = new Map<string, GrassReach | undefined>();
  /** The clock the wind sways the grass by. */
  private readonly wind = { value: 0 };
  private readonly entityStates = new Map<string, EntityRenderState>();
  /** Every image a dressed body draws, a layer each, kept for the scene's life. */
  private readonly wardrobeTextures = new WardrobeTextures();
  /** The one material every dressed body draws with, never disposed. */
  private readonly wardrobeMaterial = new WardrobeMaterial(this.wardrobeTextures);
  /** Each worn piece loaded so far, by stem; `null` for one that failed to load. */
  private readonly wornModels = new Map<string, THREE.Object3D | null>();
  /** The worn pieces still loading, by stem. */
  private readonly wearing = new Set<string>();
  private prewarming = false;
  /** The bodies waiting to be dressed, by entity id, in the order they were queued. */
  private readonly dressing = new Map<string, DressingJob>();
  /** The bodies crumbling or fading out of the scene, no entities of it any more (`depart`). */
  private departing: DepartingBody[] = [];
  private readonly bubbles = new Map<string, SpeechBubble>();
  /** The bubbles as last laid out. */
  private placed: PlacedBubble[] = [];
  /** Where each fallen dreamer the player senses lies. */
  private sensed: readonly SensedBearingMessage[] = [];
  /** The markers as last laid out, toward those of them off screen. */
  private markers: PlacedMarker[] = [];
  /** The outgoing space's bubbles, kept on screen with it during a held swap. */
  private heldBubbles: PlacedBubbles | undefined;
  private screenOccluders: readonly ScreenRect[] = [];
  /** The player's own bubble, carried through a door to be hung over them again in the space they enter. */
  private carriedBubble: Pick<SpeechBubble, 'request' | 'expiresAtMs'> | undefined;
  /** The ring round the player's target, as its mark says. Its id is the target whose plaque shows through the world. */
  private selection: { id: string; mesh: THREE.Mesh; mark: TargetMark } | undefined;
  /** The faint ring under each nightmare lined up behind the target, by id in the queue's order. */
  private queueRings = new Map<string, THREE.Mesh>();
  /**
   * The dotted trail from the target through the queue, in the space's coordinates. It hangs on the
   * scene only while it has dots, and draws with a ring's settings, so it shares its program.
   */
  private readonly queueTrail = new THREE.Mesh(
    queueTrailGeometry(TRAIL_DOT_CAPACITY),
    groundRingMaterial(SELECTION_RING_COLOR, RING_OPACITY * QUEUE_RING_OPACITY_SHARE),
  );
  /** The trail's legs as last placed, so a leg whose ends have not moved samples no ground again. */
  private trailLegs: TrailLeg[] = [];
  /** What `layTrailDots` bounds the dots it writes with, kept from frame to frame. */
  private readonly trailBounds = new THREE.Box3();
  private readonly trailDot = new THREE.Vector3();
  /**
   * The rings presses dropped, the one held last and those still lifting away. They hang on the
   * scene rather than the space root, so a press held through a door keeps its ring.
   */
  private pressMarkers: PressMarker[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private ground: (() => SpaceCollision) | undefined;
  /** The world clock as last told, and when; `undefined` holds the light at noon. */
  private clock: WorldClockReading | undefined;
  /** The floor of the room being built, which a voice from its door is shown just beyond; `undefined` outdoors. */
  private room: Rect | undefined;
  /** The interior light level of the space being built; `undefined` outdoors. */
  private spaceBrightness: number | undefined;
  /** The level lighting what is on screen, which during a held swap is still the outgoing space's. */
  private litBrightness: number | undefined;
  private sceneClock = 0;
  private cameraFollowId: string | undefined;
  private focus = new THREE.Vector3();
  /** The clock reading the sun was last asked for at. */
  private sunReading: WorldClockReading = { worldSeconds: NOON_WORLD_SECONDS, atMs: 0 };
  /** The reading the last frame drawn showed the sun at, `undefined` before the first. */
  private drawnSunReading: WorldClockReading | undefined;
  /** Scratch for `repositionSun`, which runs once a frame behind the camera follow. */
  private readonly shadowCentre = new THREE.Vector3();
  private readonly earlierSun = new THREE.Vector3();
  private readonly laterSun = new THREE.Vector3();
  private zoomFactor = 1;
  /** The scale a splash shot is framed at, which outranks the zoom until the player lands. */
  private shotScale: number | undefined;
  private aspect = 1;
  /** The viewport's height in CSS pixels, once the host has told it. */
  private viewportHeight: number | undefined;
  /** How many times its size in metres the overlay art is drawn: the plaques, the miss marks, and the bubbles. */
  private overlayScale = 1;
  /** The entity whose body each portrait of the HUD shows. */
  private readonly portraitSubjects: Record<PortraitSlot, string | undefined> = { own: undefined, target: undefined, body: undefined };
  private portraitPass: PortraitPass | undefined;
  private readonly effects: CombatEffects;
  /** The drops lying on the ground for the player. They hang on the scene and go with each new space. */
  private readonly loot: LootMarkers;
  private readonly auras: EliteAuras;
  private readonly questMarkers: QuestMarkers;
  /** The plates that say a refusal over its drop or at its doorway. They hang on the scene and go with each new space. */
  private readonly refusals: RefusalPlates;
  /** The mark each carrier of a quest shows the player, an NPC or a fixture by its carrier id, as the session last said. */
  private questMarkerOf: ReadonlyMap<string, QuestMarker> = new Map();
  /** Scratch for measuring a fixture's model as drawn. */
  private readonly fixtureBounds = new THREE.Box3();
  /** Where the screen shake puts the camera off where the rig placed it. */
  private readonly shake = new THREE.Vector3();
  /** Where the combat moments and footsteps sound; none in the editor. */
  private soundSink: SceneSoundSink | undefined;

  constructor(
    assets: ModelAssets,
    registry: ModelRegistry,
    aspect: number,
    reducedMotion: boolean,
    now: () => number = () => performance.now(),
    groundRasterizer: GroundRasterizer = defaultGroundRasterizer(),
    scatterer: Scatterer = defaultScatterer(),
    wallNow: () => number = () => Date.now(),
  ) {
    this.assets = assets;
    this.registry = registry;
    this.reducedMotion = reducedMotion;
    this.now = now;
    this.wallNow = wallNow;
    this.groundRasterizer = groundRasterizer;
    this.scatterer = scatterer;
    this.aspect = aspect;
    const bounds = frustumBounds(ORTHO_RIG.defaultScale, aspect);
    this.camera = new THREE.OrthographicCamera(bounds.left, bounds.right, bounds.top, bounds.bottom, ORTHO_RIG.nearClip, ORTHO_RIG.farClip);
    this.configureDoorSpill();
    this.loot = new LootMarkers(
      OVERLAY_ORIENTATION,
      (contents) => {
        const model = contents.kind === 'item' ? this.assets.ground(contents.baseId, contents.tier, contents.line) : this.assets.trophy(contents.monsterKind);
        if (model !== undefined) enableShadows(model, MOVING_SHADOW_LAYER);
        return model;
      },
      () => (this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId)?.position),
      reducedMotion,
    );
    this.auras = new EliteAuras(reducedMotion);
    this.questMarkers = new QuestMarkers(OVERLAY_ORIENTATION);
    this.refusals = new RefusalPlates(OVERLAY_ORIENTATION, reducedMotion);
    this.effects = new CombatEffects(
      {
        body: (entityId) => this.entityStates.get(entityId),
        bodies: () => this.entityStates,
        playerId: () => this.cameraFollowId,
        playOneShot: (entityId, oneShot, landsIn) => {
          const state = this.entityStates.get(entityId);
          return state === undefined ? undefined : this.playOneShot(state, oneShot, landsIn);
        },
        endOneShot: (entityId) => {
          const state = this.entityStates.get(entityId);
          if (state?.oneShot !== undefined && !state.oneShot.held) this.endOneShot(state);
        },
        missWordText: (word) => (word === 'evaded' ? t('evaded') : t('miss')),
        overlayScale: () => this.overlayScale,
        now: () => this.now(),
        sound: (event) => this.soundSink?.sound(event),
        audible: () => this.soundSink?.audible() === true,
      },
      OVERLAY_ORIENTATION,
      reducedMotion,
    );
    // The target's world matrix is what gives a directional or a spot light its direction, and an
    // object outside the graph never gets one updated.
    this.scene.add(
      ...this.sun.objects(),
      this.fill,
      ...this.propLights,
      this.doorSpill,
      this.doorSpill.target,
      this.effects.root,
      this.loot.root,
      this.refusals.root,
      this.spaceRoot,
    );
    // The portraits draw under the world's own lights, so their light count and programs are the world's.
    for (const light of [...this.sun.suns, this.fill, ...this.propLights, this.doorSpill]) {
      for (const slot of PORTRAIT_SLOTS) light.layers.enable(PORTRAIT_LAYERS[slot]);
    }
    // What shows past the world's edge, tinted with the light by `relight`.
    this.scene.background = new THREE.Color();
    this.relight();
    this.focusCamera(new THREE.Vector3());
  }

  /**
   * Recomputes the frustum on resize holding the **vertical world extent constant**, letting
   * aspect drive width.
   *
   * This is a gameplay contract, not a rendering detail: every window size must show the same
   * vertical slice of world, so a bigger window magnifies rather than reveals. Tying the frustum
   * to pixel height or `devicePixelRatio` silently hands large-window players more visible world.
   * The height is used only to keep the overlay art at its smallest readable size (`overlayMagnification`).
   */
  setViewportSize(width: number, height: number): void {
    this.aspect = width / height;
    this.viewportHeight = height;
    this.applyFraming();
  }

  applyZoomFactor(factor: number): void {
    this.zoomFactor = factor;
    this.applyFraming();
  }

  /** Frames a shot with no player to follow: the camera looks at `focus` on the ground at `scale`, whatever the zoom. */
  frameShot(focus: Point, scale: number): void {
    this.shotScale = clampedScale(scale);
    this.applyFraming();
    this.focusCamera(new THREE.Vector3(focus.x, 0, focus.z));
  }

  private applyFraming(): void {
    const scale = this.shotScale ?? scaleForZoomFactor(this.zoomFactor);
    applyFrustum(this.camera, scale, this.aspect);
    this.overlayScale = this.viewportHeight === undefined ? 1 : overlayMagnification(scale, this.viewportHeight);
    for (const state of this.entityStates.values()) state.namePlaque?.scale.setScalar(this.overlayScale);
    this.loot.setOverlayScale(this.overlayScale);
    this.questMarkers.setOverlayScale(this.overlayScale);
    this.refusals.setOverlayScale(this.overlayScale);
  }

  /**
   * Warms the cache, then re-resolves everything still rendering a placeholder. Given the renderer,
   * it meanwhile compiles every combat effect's program, a drop's, an elite's aura's, a quest mark's,
   * the ground's, and a ground ring's, which a first use would compile mid-play. Once the models are
   * cached, it compiles every model and the scatter as play draws them, and the programs a fade
   * draws each nightmare's body and each drop's model with, as `fadeOut` clones them.
   */
  async prewarm(renderer?: Pick<THREE.WebGLRenderer, 'compileAsync'>): Promise<void> {
    this.prewarming = true;
    try {
      await this.warmUp(renderer);
    } finally {
      this.prewarming = false;
    }
  }

  /** Whether `prewarm` is under way: the models still load and compile, and a body placed meanwhile is a placeholder. */
  get warming(): boolean {
    return this.prewarming;
  }

  private async warmUp(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'> | undefined): Promise<void> {
    await Promise.all([
      this.assets.prewarm(),
      renderer === undefined ? undefined : this.effects.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.loot.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.auras.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.questMarkers.compile(renderer, this.camera, this.scene),
      ...(renderer === undefined ? [] : this.programKeepers.map((keeper) => renderer.compileAsync(keeper, this.camera, this.scene))),
    ]);
    if (renderer !== undefined) await Promise.all([this.compileModels(renderer), this.compileFades(renderer)]);
    this.refreshResolvedModels();
  }

  /**
   * Every model and each kind of scatter as play draws them, in the world's light, so the first sight
   * of a body, a dressed body, a held item, a drop, a prop, or a meadow compiles nothing mid-play.
   * The models' and the pebbles' materials are the cache's, the grass's and the flowers' the scene's
   * bending copies, and a dressed body's the scene's one, so each program outlives what drew it here.
   * The scatter compiles after the models: a pebble draws one material both placed and instanced, and
   * `compileAsync` waits for the program it compiled last for each material. The shadow pass's
   * programs are left to three, which compiles each on the frame it first draws.
   */
  private async compileModels(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>): Promise<void> {
    const models = new THREE.Group();
    const loaded = [
      ...this.registry.characterModels.map((rule) => this.assets.character(rule.id)),
      ...this.registry.handModels.map((rule) => this.assets.hand(rule.id)),
      ...this.groundDrops(),
      ...this.registry.trophyModels.map((rule) => this.assets.trophy(rule.id)),
      ...this.registry.objectModels.map((rule) => this.assets.object(rule.id)),
    ].filter((model) => model !== undefined);
    models.add(this.dressedBody(bakeOutfit([]), new THREE.Skeleton([new THREE.Bone()]), new THREE.Matrix4()), ...loaded);
    enableShadows(models, MOVING_SHADOW_LAYER);
    await renderer.compileAsync(models, this.camera, this.scene);
    disposeSubtree(models);

    const scatter = new THREE.Group();
    const one = (modelId: string): ScatterTuft[] => [{ modelId, x: 0, z: 0, yaw: 0 }];
    for (const id of GRASS_MODEL_IDS) this.instanced(scatter, this.assets.prototypeMeshes(id) ?? [], one(id), true);
    this.instanced(scatter, this.assets.prototypeMeshes(PEBBLE_MODEL_ID) ?? [], one(PEBBLE_MODEL_ID), false);
    this.flowers(scatter, [{ x: 0, z: 0, colour: 0xffffff, height: 0.1 }]);
    await renderer.compileAsync(scatter, this.camera, this.scene);
    disposeSubtree(scatter);
  }

  /** Each model on its own meshes: a nightmare's skinned, as its body draws, and a drop's rigid. */
  private async compileFades(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>): Promise<void> {
    const models = [
      ...[...new Set(Object.values(MONSTER_KINDS).map((kind) => kind.characterModelId))].map((id) => this.assets.character(id)),
      ...this.groundDrops(),
      ...this.registry.trophyModels.map((rule) => this.assets.trophy(rule.id)),
    ].filter((model) => model !== undefined);
    await compileFadeOut(renderer, models, this.camera, this.scene);
    for (const model of models) disposeSubtree(model);
  }

  /**
   * What every item drop lies as, once each: each base's ground model, and armour and jewellery's for
   * each neutral tier past the first, whose own is its base's, and for each role's line.
   */
  private groundDrops(): (THREE.Object3D | undefined)[] {
    return [
      ...this.registry.groundModels.map((rule) => this.assets.ground(rule.id, 1)),
      ...this.registry.wardrobe.filter((row) => row.tier > 1 || row.line !== undefined).map((row) => this.assets.ground(row.base, row.tier, row.line)),
    ];
  }

  /**
   * The outgoing space is **held on screen** and the incoming one is built hidden, until
   * `placeEntity` places the local player and swaps atomically. Without the hold, a door shows a
   * frame of the new space with no character in it — brief, but exactly the kind of flash that
   * reads as a glitch.
   */
  enterSpace(world: ClientWorld): void {
    this.startSpace(true);
    this.ground = () => world.collision;
  }

  private startSpace(hold: boolean): void {
    const own = this.cameraFollowId === undefined ? undefined : this.bubbles.get(this.cameraFollowId);
    this.carriedBubble = hold && own !== undefined ? { request: own.request, expiresAtMs: own.expiresAtMs } : undefined;
    this.heldBubbles = hold ? this.placedBubbles() : undefined;
    disposeSubtree(this.previousRoot);
    if (hold) {
      // The held root stays on screen with nothing left to build it, and a zoom or a resize can still widen the view over it before the reveal.
      for (const drawn of this.sectors.values()) this.buildRest(drawn);
      this.previousRoot = this.spaceRoot;
    } else {
      disposeSubtree(this.spaceRoot);
      this.previousRoot = undefined;
      this.litBrightness = undefined;
      // Nothing of the space before shows from here, so no frame may show its shadows either.
      this.sun.markDirty(true);
    }
    this.sectors.clear();
    // The ground meshes go with the space root they hang in, as everything else of the space does.
    this.grounds.clear();
    this.dirtyGrounds.clear();
    this.groundGeneration += 1;
    this.scatterDue.clear();
    this.grass.clear();
    this.bending.clear();
    this.entityStates.clear();
    this.dressing.clear();
    // Detached before a fade's clones go, since a held swap keeps the outgoing root on screen, and a
    // disposed material still drawn is acquired again.
    for (const body of this.departing) letGo(body);
    this.departing = [];
    this.bubbles.clear();
    this.placed = [];
    this.sensed = [];
    this.markers = [];
    this.effects.clear();
    this.soundSink?.silenceSpace();
    this.loot.clear();
    this.auras.clear();
    this.questMarkers.clear();
    this.refusals.clear();
    this.selection = undefined;
    this.queueRings.clear();
    this.trailLegs = [];
    this.queueTrail.removeFromParent();
    this.cameraFollowId = undefined;
    this.spaceBrightness = undefined;
    this.room = undefined;
    this.spaceRoot = new THREE.Object3D();
    this.spaceRoot.visible = !hold;
    this.scene.add(this.spaceRoot);
    this.pendingPlayerReveal = hold;
    // The lights hang on the scene rather than the space root, so they outlive the space and are
    // given to the new one here. A held space keeps the old one's light until the reveal.
    if (!hold) this.lightDrawnSpace();
  }

  /**
   * Atomic swap once the local player lands: drop the held space and show the new one. The ground
   * under the player and what grows on it are placed first, here and now, so the space never appears
   * on a flat or bare floor.
   */
  private revealHeldSpaceIfPending(at: Point): void {
    if (!this.pendingPlayerReveal) return;
    this.paintGroundNow(at);
    disposeSubtree(this.previousRoot);
    this.previousRoot = undefined;
    this.heldBubbles = undefined;
    this.spaceRoot.visible = true;
    // No frame may show the held space's shadows over the new one.
    this.sun.markDirty(true);
    this.pendingPlayerReveal = false;
    // Here rather than at `enterSpace`, which would rescale the splash still on screen until now.
    this.shotScale = undefined;
    this.applyFraming();
    // Applied in the same frame the new space becomes visible, so the light change and the geometry
    // change land together rather than one flashing ahead of the other.
    this.litBrightness = this.spaceBrightness;
    this.lightDrawnSpace();
    this.relight();
  }

  /**
   * Draws a sector at its origin, replacing one already drawn under the same name. Its ground is
   * rasterized off the frame, and the ground drawn so far stays until the new one arrives. A sector
   * entering in play (`spreadsNow`) has its view, ground, and light registered now and its placements
   * queued. They are built before the first render that could show them (`buildInReach`), or else a
   * step at a time within the frame's budget (`workSectors`). One whose models are not all measured yet, or that
   * replaces one drawn under its name, is built now.
   */
  addSector(sector: SectorView, outdoorDoorIds: readonly string[] = []): void {
    const queued = this.spreadsNow() && !this.sectors.has(sector.name);
    this.disposeSector(sector.name);
    const origin = sectorOrigin(sector);
    const group = new THREE.Object3D();
    group.position.set(origin.x, 0, origin.z);
    this.spaceRoot.add(group);
    const doors = sector.doors.flatMap((door) => {
      const resolved = resolveDoor(sector, door, this.registry);
      return resolved === undefined ? [] : [{ id: door.id, resolved }];
    });
    const drawn: DrawnSector = {
      view: sector,
      doors,
      outdoorDoorIds,
      group,
      placements: [],
      fixtures: [],
      extent: queued ? this.sectorExtent(sector) : undefined,
    };
    this.sectors.set(sector.name, drawn);
    if (drawn.extent === undefined) this.buildRest(drawn);
    if (!this.grounds.has(sector.name)) {
      const mesh = sectorGroundMesh(sector, { columns: 1, rows: 1 }, flatGroundWeights(sector));
      this.spaceRoot.add(mesh);
      this.grounds.set(sector.name, { mesh, key: undefined, field: undefined, pending: undefined, scatter: undefined, scatterPending: undefined });
    }
    this.markGroundDirty(sector.name);
    if (sector.kind === 'interior') this.room = sectorRect(sector);
    this.spaceBrightness = sector.brightness;
    // Held back while a space is parked on screen: lighting by the incoming interior now would
    // relight the still-visible outgoing space, which is the flash the hold exists to prevent.
    if (!this.pendingPlayerReveal) {
      this.litBrightness = sector.brightness;
      this.lightDrawnSpace();
      this.relight();
    }
  }

  /**
   * Stops drawing a sector, with its ground and its scatter, and frees the marks over its fixtures,
   * since a sector added again under its name marks them anew. Left in play (`spreadsNow`), it is
   * taken off the screen now and disposed by a later step (`workSectors`); otherwise it is disposed now.
   */
  removeSector(name: string): void {
    const touching = this.touchingSectors(name);
    const drawn = this.sectors.get(name);
    const ground = this.grounds.get(name);
    this.forgetMarks(drawn);
    this.sectors.delete(name);
    this.grounds.delete(name);
    this.sun.markDirty();
    this.dirtyGrounds.delete(name);
    for (const neighbour of touching) this.dirtyGrounds.add(neighbour);
    // Called between ticks, as the draw set follows the player, so the frame it leaves in is the next tick.
    const disposal: SectorDisposal = { group: drawn?.group, ground, leftIn: this.ticks + 1 };
    if (this.spreadsNow()) {
      drawn?.group.removeFromParent();
      ground?.mesh.removeFromParent();
      ground?.scatter?.group.removeFromParent();
      for (const batch of ground?.scatter?.batches ?? []) {
        this.bending.delete(batch);
        this.grass.retire(batch);
      }
      this.disposals.push(disposal);
    } else {
      this.disposeLeft(disposal);
    }
    if (!this.pendingPlayerReveal) this.lightDrawnSpace();
  }

  /** Disposes a sector no longer drawn: its group, its ground, and its scatter, whose tufts the grass spring forgets. */
  private disposeLeft({ group, ground }: SectorDisposal): void {
    disposeSubtree(group);
    disposeSubtree(ground?.mesh);
    if (ground !== undefined) this.dropScatter(ground);
  }

  /**
   * Whether a sector entering or leaving now is drawn or disposed over frames: in the game's scene,
   * while the local player stands placed in the space and no held entry waits for them. A new space's
   * first ring, a held entry, the splash, and the editor build and dispose at once.
   */
  private spreadsNow(): boolean {
    return this.spreadSectors && this.cameraFollowId !== undefined && !this.pendingPlayerReveal;
  }

  /**
   * Whether every drawn sector's ground is painted for its current inputs and its scatter placed, and
   * every body is dressed in what it wears, so nothing drawn is still to change.
   */
  isSettled(): boolean {
    return (
      this.dirtyGrounds.size === 0 &&
      this.scatterDue.size === 0 &&
      [...this.grounds.values()].every((ground) => ground.field !== undefined && ground.pending === undefined && ground.scatterPending === undefined) &&
      [...this.entityStates.values()].every((state) => this.isDressed(state))
    );
  }

  /** The sector's ground and the grounds of the drawn sectors touching it, whose border blend reads it. */
  private markGroundDirty(name: string): void {
    this.dirtyGrounds.add(name);
    for (const neighbour of this.touchingSectors(name)) this.dirtyGrounds.add(neighbour);
  }

  private touchingSectors(name: string): string[] {
    const views = [...this.sectors.values()].map((drawn) => drawn.view);
    if (views.find((view) => view.name === name)?.kind !== 'outdoor') return [];
    return neighbourSectors({ id: '', sectors: views.filter((view) => view.kind === 'outdoor') }, name).map((view) => view.name);
  }

  private groundInputs(sector: SectorView): GroundFieldInputs {
    return { sector, neighbours: this.touchingSectors(sector.name).map((name) => this.sectors.get(name)!.view) };
  }

  /** Asks for a field for every dirty sector whose ground no longer matches its inputs, the nearest the camera first. */
  private updateGrounds(): void {
    if (this.dirtyGrounds.size === 0) return;
    const names = [...this.dirtyGrounds].filter((name) => this.sectors.has(name)).sort((a, b) => this.distanceToSector(a) - this.distanceToSector(b));
    this.dirtyGrounds.clear();
    for (const name of names) {
      const ground = this.grounds.get(name)!;
      const inputs = this.groundInputs(this.sectors.get(name)!.view);
      const key = groundFieldKey(inputs);
      if (key === ground.key) {
        ground.pending = undefined;
        this.scatterDue.add(name);
        continue;
      }
      if (key === ground.pending) continue;
      ground.pending = key;
      const generation = this.groundGeneration;
      this.groundRasterizer.rasterize(inputs, (field) => {
        if (generation !== this.groundGeneration || this.grounds.get(name) !== ground || ground.pending !== key) return;
        this.installGround(name, ground, key, field);
      });
    }
  }

  /** Rasterizes the ground under `at` and places its scatter on the spot, where what is drawn there is not for its current inputs. */
  private paintGroundNow(at: Point): void {
    const sector = this.sectorUnder(at);
    const ground = sector === undefined ? undefined : this.grounds.get(sector.name);
    if (sector === undefined || ground === undefined) return;
    const inputs = this.groundInputs(sector);
    const key = groundFieldKey(inputs);
    if (key !== ground.key) this.installGround(sector.name, ground, key, rasterizeGround(inputs));
    this.updateScatter(sector.name, ground, true);
  }

  private sectorUnder(at: Point): SectorView | undefined {
    return sectorAt({ id: '', sectors: [...this.sectors.values()].map((drawn) => drawn.view) }, at);
  }

  private installGround(name: string, ground: DrawnGround, key: string, field: GroundField): void {
    const mesh = sectorGroundMesh(this.sectors.get(name)!.view, field.raster, field.weights);
    this.spaceRoot.add(mesh);
    disposeSubtree(ground.mesh);
    ground.mesh = mesh;
    ground.key = key;
    ground.field = field;
    ground.pending = undefined;
    this.scatterDue.add(name);
  }

  /**
   * Asks for the scatter of one sector that is due, the nearest the camera first. One a frame,
   * because where there is no worker a sector's scatter is placed inline and takes milliseconds, and
   * a border crossing makes several due at once.
   */
  private growScatter(): void {
    const names = [...this.scatterDue].filter((name) => this.grounds.has(name));
    this.scatterDue.clear();
    if (names.length === 0) return;
    const nearest = names.reduce((best, name) => (this.distanceToSector(name) < this.distanceToSector(best) ? name : best));
    for (const name of names) if (name !== nearest) this.scatterDue.add(name);
    this.updateScatter(nearest, this.grounds.get(nearest)!);
  }

  private distanceToSector(name: string): number {
    return distanceToRect({ x: this.focus.x, z: this.focus.z }, sectorRect(this.sectors.get(name)!.view));
  }

  /**
   * Places the sector's scatter again when anything it was placed from changed: its field, or the
   * placements and doors of the sector and its touching neighbours, whose footprints and triggers it
   * keeps off. It waits for the field and for the scatter models to be cached, and the last scatter
   * stays drawn until the next is placed. `now` places it on the spot, even when the scatterer
   * already holds the same one, whose answer is then dropped.
   */
  private updateScatter(name: string, ground: DrawnGround, now = false): void {
    const field = ground.field;
    if (field === undefined) return;
    const sector = this.sectors.get(name)!.view;
    const neighbours = this.touchingSectors(name).map((neighbour) => this.sectors.get(neighbour)!.view);
    const key = JSON.stringify([ground.key, [sector, ...neighbours].map((each) => [each.name, sectorOrigin(each), each.placements, each.doors])]);
    if (key === ground.scatter?.key) {
      ground.scatterPending = undefined;
      return;
    }
    if (key === ground.scatterPending && !now) return;
    const prototypes = new Map<string, PrototypeMesh[]>();
    for (const id of [...GRASS_MODEL_IDS, PEBBLE_MODEL_ID]) {
      const meshes = this.assets.prototypeMeshes(id);
      if (meshes === undefined) return;
      prototypes.set(id, meshes);
    }
    ground.scatterPending = key;
    const generation = this.groundGeneration;
    const inputs = { sector, neighbours, field, registry: this.registry };
    const done = (scatter: Scatter): void => {
      if (generation !== this.groundGeneration || this.grounds.get(name) !== ground || ground.scatterPending !== key) return;
      ground.scatterPending = undefined;
      this.drawScatter(ground, key, scatter, prototypes);
    };
    if (now) done(scatterSector(inputs));
    else this.scatterer.scatter(inputs, done);
  }

  private drawScatter(ground: DrawnGround, key: string, scatter: Scatter, prototypes: ReadonlyMap<string, PrototypeMesh[]>): void {
    const group = new THREE.Group();
    group.name = SCATTER_NAME;
    const batches: GrassBatch[] = [];
    for (const id of GRASS_MODEL_IDS) {
      const tufts = scatter.tufts.filter((tuft) => tuft.modelId === id);
      if (tufts.length === 0) continue;
      const footprint = objectModel(this.registry, id)?.footprint;
      const halfWidth = footprint === undefined ? 0.1 : Math.max(footprint.width, footprint.depth) / 2;
      batches.push(this.bend(this.instanced(group, prototypes.get(id)!, tufts, true), tufts, halfWidth));
    }
    if (scatter.pebbles.length > 0) this.instanced(group, prototypes.get(PEBBLE_MODEL_ID)!, scatter.pebbles, false);
    if (scatter.flowers.length > 0) batches.push(this.bend(this.flowers(group, scatter.flowers), scatter.flowers, FLOWER_HEAD_RADIUS));
    this.dropScatter(ground);
    this.spaceRoot.add(group);
    ground.scatter = { group, key, batches };
  }

  private dropScatter(ground: DrawnGround): void {
    if (ground.scatter === undefined) return;
    for (const batch of ground.scatter.batches) {
      this.grass.remove(batch);
      this.bending.delete(batch);
    }
    disposeSubtree(ground.scatter.group);
    ground.scatter = undefined;
  }

  /**
   * One instanced mesh per mesh of the model, each over its own clone of the prototype's geometry
   * with the mesh's place in the model baked in, so instances stand as a placed model does.
   */
  private instanced(group: THREE.Group, meshes: readonly PrototypeMesh[], items: readonly ScatterTuft[], bending: boolean): THREE.InstancedMesh[] {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    return meshes.map((prototype) => {
      const geometry = prototype.geometry.clone().applyMatrix4(prototype.matrix);
      const mesh = new THREE.InstancedMesh(geometry, bending ? this.bendingMaterial(prototype.material) : prototype.material, items.length);
      items.forEach((item, index) => {
        rotation.setFromAxisAngle(UP, THREE.MathUtils.degToRad(item.yaw));
        mesh.setMatrixAt(index, matrix.compose(new THREE.Vector3(item.x, 0, item.z), rotation, UNIT_SCALE));
      });
      return addScatterMesh(group, mesh);
    });
  }

  /** Flower clusters: a coloured head on a stem each. */
  private flowers(group: THREE.Group, flowers: readonly { x: number; z: number; colour: number; height: number }[]): THREE.InstancedMesh[] {
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    const head = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(FLOWER_HEAD_RADIUS, 0), this.bendingMaterial(FLOWER_HEAD_MATERIAL), flowers.length);
    const stem = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.1, 4).translate(0, 0.05, 0),
      this.bendingMaterial(FLOWER_STEM_MATERIAL),
      flowers.length,
    );
    flowers.forEach((flower, index) => {
      head.setMatrixAt(index, matrix.makeTranslation(flower.x, flower.height, flower.z));
      head.setColorAt(index, colour.setHex(flower.colour));
      stem.setMatrixAt(index, matrix.makeScale(1, flower.height / 0.1, 1).setPosition(flower.x, 0, flower.z));
    });
    return [addScatterMesh(group, head), addScatterMesh(group, stem)];
  }

  /**
   * Bends the meshes' instances as one batch, rooted at the items: each mesh carries its own tilt
   * attribute over the batch's tilts, which the grass spring moves.
   */
  private bend(meshes: readonly THREE.InstancedMesh[], items: readonly Point[], halfWidth: number): GrassBatch {
    const tilts = new Float32Array(items.length * 2);
    const attributes = meshes.map((mesh) => {
      const attribute = new THREE.InstancedBufferAttribute(tilts, 2);
      attribute.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('aTilt', attribute);
      return attribute;
    });
    const batch = { roots: new Float32Array(items.flatMap((item) => [item.x, item.z])), halfWidths: new Float32Array(items.length).fill(halfWidth), tilts };
    this.grass.add(batch);
    this.bending.set(batch, attributes);
    return batch;
  }

  /**
   * A copy of the material whose vertex stage tilts each instance about its root by its `aTilt`
   * and a light wind, so a blade keeps its length as it leans.
   */
  private bendingMaterial(source: THREE.Material): THREE.Material {
    let bending = this.bendingMaterials.get(source);
    if (bending !== undefined) return bending;
    bending = source.clone();
    const wind = this.wind;
    bending.onBeforeCompile = (shader) => {
      shader.uniforms['uWindTime'] = wind;
      shader.vertexShader = `attribute vec2 aTilt;\nuniform float uWindTime;\n${shader.vertexShader.replace('#include <project_vertex>', BEND_VERTEX)}`;
    };
    bending.customProgramCacheKey = () => `${SCATTER_NAME}-${source.type}`;
    this.bendingMaterials.set(source, bending);
    return bending;
  }

  /**
   * The grass each body brushes this frame, with its legs and what its hands hold, and the grass
   * each drop lying in it presses flat, leaning and springing back.
   */
  private bendGrass(dt: number): void {
    this.wind.value = this.sceneClock;
    if (this.bending.size === 0) return;
    const contacts: GrassContact[] = [];
    const at = new THREE.Vector3();
    for (const state of this.entityStates.values()) {
      if (state.grassBones.length === 0) continue;
      state.node.updateMatrixWorld(true);
      for (const { bone, foot } of state.grassBones) {
        at.setFromMatrixPosition(bone.matrixWorld);
        if (foot && at.y - state.node.position.y > GRASS_FOOT_CONTACT_HEIGHT) continue;
        contacts.push({ x: at.x, z: at.z, radius: foot ? GRASS_FOOT_RADIUS : GRASS_LEG_RADIUS });
      }
      for (const hand of HANDS) {
        const prop = state.heldProps[hand];
        const baseId = heldBase(state.outfit, hand);
        if (prop === undefined || baseId === undefined) continue;
        const contact = grassContact(prop, measuredReach(this.heldReaches, baseId, prop));
        if (contact !== undefined) contacts.push(contact);
      }
    }
    for (const { key, model } of this.loot.lying()) {
      model.updateWorldMatrix(true, false);
      const contact = grassContact(model, measuredReach(this.lyingReaches, key, model), FLAT_TILT, IMPACT_PRESS_RATE);
      if (contact !== undefined) contacts.push(contact);
    }
    for (const batch of this.grass.step(contacts, dt)) {
      for (const attribute of this.bending.get(batch) ?? []) attribute.needsUpdate = true;
    }
  }

  placeEntity(entity: ClientEntity): void {
    let state = this.entityStates.get(entity.id);
    if (state === undefined) {
      const node = new THREE.Object3D();
      const jolt = new THREE.Object3D();
      const modelHolder = new THREE.Object3D();
      node.add(jolt);
      jolt.add(modelHolder);
      this.spaceRoot.add(node);
      state = {
        id: entity.id,
        node,
        jolt,
        modelHolder,
        mixer: undefined,
        action: undefined,
        kind: entity.kind,
        characterModelId: entity.characterModelId,
        people: entity.people,
        name: entity.name,
        trait: entity.trait,
        radius: entity.radius,
        facing: entity.facing,
        gait: entity.gait,
        position: entity.position,
        travelHeading: undefined,
        currentYaw: headingRadians(entity.facing),
        lastMotionTime: Number.NEGATIVE_INFINITY,
        pendingMotion: false,
        isPlaceholder: true,
        headHeight: 0,
        bodyReach: 0,
        headBone: undefined,
        grassBones: [],
        headBoneRest: 0,
        headBoneUp: new THREE.Vector3(0, 1, 0),
        standingSkin: undefined,
        namePlaque: undefined,
        namePlaquePlate: undefined,
        pose: undefined,
        condition: entity.condition,
        oneShot: undefined,
        fallsAt: undefined,
        outfit: entity.outfit,
        heldProps: {},
        dressed: undefined,
      };
      this.entityStates.set(entity.id, state);
      this.resolveEntityModel(state);
      this.refreshPortraitLayers(entity.id, state);
    }
    // Captured before the branch below overwrites `state.kind`, because the plaque needs the *old*
    // kind to know it changed; reading `state.kind` after the assignment can only ever compare a
    // value to itself.
    const kindChanged = state.kind !== entity.kind;
    if (kindChanged || state.characterModelId !== entity.characterModelId) {
      state.kind = entity.kind;
      state.characterModelId = entity.characterModelId;
      state.people = entity.people;
      state.radius = entity.radius;
      this.resolveEntityModel(state);
      this.refreshPortraitLayers(entity.id, state);
    }
    // Rebuilt on a kind, name, or trait change, because each picks the plaque's fill or its text.
    if (state.namePlaque === undefined || kindChanged || state.name !== entity.name || state.trait !== entity.trait) {
      state.name = entity.name;
      state.trait = entity.trait;
      this.rebuildNamePlaque(state, this.isTarget(entity.id));
    }
    // A state placed new takes the entity's condition without `updateCondition`, so one placed lying is kept from its aura here.
    if (!drivenOff(entity)) this.auras.show(entity.id, state.jolt, entity.radius, entity.trait);
    this.questMarkers.show(entity.id, state.node, this.questMarkerOf.get(entity.id));
    if (state.condition !== entity.condition) this.updateCondition(entity.id, entity.condition);
    this.updateOutfit(entity.id, entity.outfit);

    state.facing = entity.facing;
    state.gait = entity.gait;
    if (entity.position.x !== state.position.x || entity.position.z !== state.position.z) {
      state.pendingMotion = true;
      state.position = entity.position;
    }
    // A placement stands at its ground height at once; only later steps are eased.
    state.node.position.set(entity.position.x, this.groundHeight(entity.position), entity.position.z);
    state.modelHolder.rotation.y = state.currentYaw;

    if (entity.kind === 'player') {
      this.cameraFollowId = entity.id;
      this.focusCamera(state.node.position);
      if (this.pendingPlayerReveal) this.dressAtOnce(state);
      this.revealHeldSpaceIfPending(entity.position);
      this.hangCarriedBubble(entity);
    }
  }

  updatePosition(entityId: string, position: Point, facing: Heading, travel: Heading | undefined): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    if (position.x !== state.position.x || position.z !== state.position.z) {
      state.pendingMotion = true;
      state.position = position;
    }
    state.facing = facing;
    // Only overwrite on a real travel step: a stationary tick passes `undefined` so the last
    // direction persists across the grace window and the clip does not drop mid-glide.
    if (travel !== undefined) state.travelHeading = travel;
    state.node.position.x = position.x;
    state.node.position.z = position.z;
    if (entityId === this.cameraFollowId) this.focusCamera(state.node.position);
  }

  updateGait(entityId: string, gait: Gait): void {
    const state = this.entityStates.get(entityId);
    if (state !== undefined) state.gait = gait;
  }

  /**
   * The plaque takes the condition's tint, and a fallen entity drops and stays down until it stands
   * again. A nightmare driven off loses its plaque and its aura as it falls. The server sends the
   * blow that fells a body before its fall, so the body drops as the last hit on its way to it lands
   * (`CombatEffects.hitsLandIn`), as a nightmare's drops burst out (`burstIn`), and at once with
   * none on its way or under reduced motion.
   */
  updateCondition(entityId: string, condition: Condition): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    state.condition = condition;
    this.rebuildNamePlaque(state, this.isTarget(entityId));
    if (drivenOff(state)) this.auras.forget(entityId);
    if (condition === 'fallen') {
      const landsIn = this.reducedMotion ? 0 : this.effects.hitsLandIn(entityId);
      this.effects.fall(entityId, landsIn, this.oneShotAction(state, 'fallen')?.getClip().duration ?? 0);
      if (landsIn > 0) state.fallsAt = this.sceneClock + landsIn;
      else this.playOneShot(state, 'fallen');
    } else {
      state.fallsAt = undefined;
      if (state.oneShot?.held === true) this.endOneShot(state);
    }
  }

  /**
   * Hangs what the hands hold on their bones when that changed, dresses the body when what it wears
   * changed, and puts either on the portraits that show the dreamer, as a model put in afresh is. A
   * change in the hands alone leaves the body as it is dressed.
   */
  updateOutfit(entityId: string, outfit: Outfit | undefined): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    const handsChanged = !sameOutfit(handPieces(state.outfit), handPieces(outfit));
    const wornChanged = !sameOutfit(wornPieces(state.outfit), wornPieces(outfit));
    if (!handsChanged && !wornChanged) return;
    state.outfit = outfit;
    if (handsChanged) this.hangHeldProps(state);
    if (wornChanged) this.dressBody(state);
    this.refreshPortraitLayers(entityId, state);
  }

  /**
   * Whether the local player is drawn in all they wear, or wears nothing and shows as they are while
   * the bake that joins their bare body is still to come.
   */
  ownBodyDressed(): boolean {
    const state = this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId);
    return state !== undefined && (this.isDressed(state) || (state.dressed === undefined && this.wornRows(state).length === 0));
  }

  /** Loads again each piece the local player wears that is still loading, for a load that stalls. */
  retryOwnOutfit(): void {
    const state = this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId);
    if (state === undefined) return;
    this.assets.retryWear(this.wornRows(state).flatMap(({ stem }) => (this.wearing.has(stem) ? [stem] : [])));
  }

  showBlow(attackerId: string, targetId: string, hit: boolean, evaded = false): void {
    this.effects.blow(attackerId, targetId, hit, evaded ? 'evaded' : 'miss');
  }

  showAbility(entityId: string, abilityId: AbilityId, targetId: string | undefined, shown?: AbilityShown): void {
    this.effects.ability(entityId, abilityId, targetId, shown);
  }

  showEffects(entityId: string, effects: readonly { effectId: EffectId; seconds?: number }[]): void {
    this.effects.hold(entityId, effects);
  }

  showRaising(targetId: string, raise: RaiseProgress | undefined, outcome?: RaiseOutcome): void {
    this.effects.raising(targetId, raise, outcome);
  }

  showMend(targetId: string): void {
    this.effects.mend(targetId);
  }

  showTelegraph(telegraph: TelegraphMessage): void {
    this.effects.telegraph(telegraph);
  }

  showNotice(monsterId: string): void {
    this.effects.notice(monsterId);
  }

  showSummoned(minionId: string, summonerId: string): void {
    this.effects.summon(minionId, summonerId);
  }

  showQuestMarkers(markers: ReadonlyMap<string, QuestMarker>): void {
    this.questMarkerOf = markers;
    for (const [entityId, state] of this.entityStates) this.questMarkers.show(entityId, state.node, markers.get(entityId));
    for (const fixture of this.drawnFixtures()) this.questMarkers.show(fixture.carrierId, fixture.anchor, markers.get(fixture.carrierId));
  }

  /** The mark over a carrier, an entity's head or a fixture's top, by its id, for a test or the debug surface. */
  questMarkerShown(carrierId: string): QuestMarker | undefined {
    return this.questMarkers.markerOf(carrierId);
  }

  showSensed(bearings: readonly SensedBearingMessage[]): void {
    this.sensed = bearings;
    this.layoutSpeechBubbles(0);
  }

  /**
   * A drop of a base or a trophy of a kind this build does not know is not drawn, so nothing can be
   * pressed for it. A trophy lies as its kind's model, or as its name alone for a kind with none,
   * its name drawn as a common item's. One shown as it falls is thrown there. Under reduced motion or in a stalled
   * tab it lies there at once, and a hand it left empties with the `outfit` that follows.
   */
  showLoot({ lootId, x, z, contents, from }: LootMessage): void {
    const labelKey = contents.kind === 'item' ? itemLabelKey(contents.baseId, contents.tier, contents.line) : trophyLabelKey(contents.monsterKind);
    if (labelKey === undefined) return;
    const item = contents.kind === 'item' ? contents : undefined;
    const thrown = from === undefined || this.effects.stalled(this.now()) ? undefined : this.throwFrom(from, item?.baseId);
    this.loot.show({ lootId, at: { x, z, height: this.groundHeight({ x, z }) }, contents, name: t(labelKey) }, this.reducedMotion ? undefined : thrown);
  }

  /**
   * How a drop leaves for where it falls: tossed from the hand of the dreamer who throws it, who
   * plays the throw cut short so it lets go within `THROW_WINDUP_SECONDS`, or bursting from the body
   * of the nightmare that stood there as the blow that drove it off lands (`burstIn`). An item that
   * leaves a hand drawn holding it is handed to the throw: it stays on the hand through the wind-up,
   * whatever the hands are shown holding meanwhile, and goes from it as the drop flies.
   */
  private throwFrom(from: ThrownFromMessage, baseId: string | undefined): LootThrow {
    const thrower = from.entityId === undefined ? undefined : this.entityStates.get(from.entityId);
    const clip = thrower === undefined ? undefined : this.playOneShot(thrower, 'throw', THROW_WINDUP_SECONDS);
    const hand = thrower?.modelHolder.getObjectByName(HAND_BONES[from.hand ?? 'mainHand']);
    const nightmare = from.entityId === undefined;
    const ground = new THREE.Vector3(from.x, this.groundHeight(from) + (nightmare ? BURST_FROM_HEIGHT : THROWN_FROM_HEIGHT), from.z);
    const prop =
      thrower === undefined || from.hand === undefined || baseId === undefined || this.reducedMotion ? undefined : this.handOver(thrower, from.hand, baseId);
    return {
      releaseIn: nightmare ? this.burstIn(from) : Math.min(strikeDelay(clip), THROW_WINDUP_SECONDS),
      from: () => hand?.getWorldPosition(new THREE.Vector3()) ?? ground,
      ...(prop === undefined ? {} : { prop }),
      arc: nightmare ? BURST_ARC : THROW_ARC,
    };
  }

  /**
   * Seconds until a nightmare's drops burst out: as the last blow on its way to the fallen nightmare
   * drawn nearest where it stood lands, so every drop it leaves pops out together as the killing blow
   * strikes. The server sends the nightmare's fall before its drops, so it already lies fallen. With
   * no blow on its way, as when a Dream-bolt drove it off, they burst at once.
   */
  private burstIn(from: Point): number {
    let nearest: { id: string; away: number } | undefined;
    for (const [id, state] of this.entityStates) {
      if (state.kind !== 'monster' || state.condition !== 'fallen') continue;
      const away = distance(state.position, from);
      if (nearest === undefined || away < nearest.away) nearest = { id, away };
    }
    return nearest === undefined ? 0 : this.effects.hitsLandIn(nearest.id);
  }

  /** Takes the model a hand holds of the base from what the hands hold, for a throw to let go of: `undefined` when the hand draws none of it. */
  private handOver(state: EntityRenderState, hand: Hand, baseId: string): THREE.Object3D | undefined {
    const prop = heldBase(state.outfit, hand) === baseId ? state.heldProps[hand] : undefined;
    if (prop !== undefined) delete state.heldProps[hand];
    return prop;
  }

  removeLoot(lootId: string, taken: boolean): void {
    this.loot.remove(lootId, taken);
  }

  /**
   * A full bag's plate stands `REFUSAL_PLATE.gap` up the screen from the top of the drop's model as
   * drawn, and a shut door's at its doorway's top (`doorwayTop`). A drop not drawn, or a door of no
   * drawn sector, shows none.
   */
  showRefusal(refusal: Refusal): void {
    switch (refusal.kind) {
      case 'bagFull': {
        const top = this.loot.topOf(refusal.lootId, REFUSAL_PLATE.gap);
        if (top !== undefined) this.refusals.show(refusal.kind, top, this.now());
        return;
      }
      case 'doorClosed': {
        const door = this.drawnDoor(refusal.sector, refusal.doorId);
        if (door !== undefined) this.refusals.show(refusal.kind, this.doorwayTop(door.doorway), this.now());
        return;
      }
    }
  }

  /** A hale nightmare has a plaque only while it is the target, so the plaques of the old target and the new are rebuilt. */
  showSelection(entityId: string | undefined, mark: TargetMark): void {
    const shown = this.selection?.mark;
    if (entityId !== undefined && this.selection?.id === entityId && shown?.locked === mark.locked && shown.acting === mark.acting) return;
    const previous = this.selection === undefined ? undefined : this.entityStates.get(this.selection.id);
    disposeSubtree(this.selection?.mesh);
    this.selection = undefined;
    const state = entityId === undefined ? undefined : this.entityStates.get(entityId);
    if (entityId !== undefined && state !== undefined) {
      const innerRadius = state.radius * SELECTION_RING_RADII;
      const color = mark.acting ? ACTING_RING_COLOR : SELECTION_RING_COLOR;
      const mesh = mark.locked ? lockReticleMesh(innerRadius, color) : groundRingMesh(innerRadius, color);
      state.node.add(mesh);
      this.selection = { id: entityId, mesh, mark: { ...mark } };
    }
    this.colorQueue();
    if (previous === state) return;
    for (const changed of new Set([previous, state])) {
      if (changed?.kind === 'monster' && changed.condition === 'hale') this.rebuildNamePlaque(changed, changed === state);
    }
  }

  /** A ring already under a nightmare still queued stays as it is; the trail follows on the next tick. */
  showQueue(queued: readonly string[]): void {
    const rings = new Map<string, THREE.Mesh>();
    for (const entityId of queued) {
      const state = this.entityStates.get(entityId);
      let ring = this.queueRings.get(entityId);
      if (ring === undefined && state !== undefined) {
        ring = groundRingMesh(state.radius * SELECTION_RING_RADII, this.queueColor(), RING_OPACITY * QUEUE_RING_OPACITY_SHARE);
        state.node.add(ring);
      }
      if (ring !== undefined) rings.set(entityId, ring);
    }
    for (const [entityId, ring] of this.queueRings) if (!rings.has(entityId)) disposeSubtree(ring);
    this.queueRings = rings;
    this.colorQueue();
  }

  /** The queue's rings and trail are in the target ring's colour. */
  private queueColor(): number {
    return this.selection?.mark.acting === true ? ACTING_RING_COLOR : SELECTION_RING_COLOR;
  }

  private colorQueue(): void {
    const color = this.queueColor();
    for (const mesh of [...this.queueRings.values(), this.queueTrail]) (mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
  }

  /**
   * Lays the trail's dots along its legs, from the target's feet through each queued nightmare's in
   * order, clear of each mark. A leg whose ends and clearances are as the last frame left them keeps
   * its dots, so a standing fight scans no ground and uploads nothing.
   */
  private placeQueueTrail(): void {
    if (this.queueRings.size === 0 && this.trailLegs.length === 0) return;
    const marks: TrailMark[] = [];
    const target = this.selection === undefined ? undefined : this.entityStates.get(this.selection.id);
    if (target !== undefined) {
      const tick = this.selection?.mark.locked === true ? LOCK_TICK_LENGTH : 0;
      marks.push({ at: target.node.position, clearance: target.radius * SELECTION_RING_RADII + GROUND_RING_WIDTH + tick + TRAIL_CLEARANCE });
    }
    for (const entityId of this.queueRings.keys()) {
      const state = this.entityStates.get(entityId);
      if (state !== undefined) marks.push({ at: state.node.position, clearance: state.radius * SELECTION_RING_RADII + GROUND_RING_WIDTH + TRAIL_CLEARANCE });
    }
    const legs: TrailLeg[] = [];
    let changed = Math.max(marks.length - 1, 0) !== this.trailLegs.length;
    for (let index = 1; index < marks.length; index += 1) {
      const from = marks[index - 1]!;
      const to = marks[index]!;
      const last = this.trailLegs[index - 1];
      const still =
        last !== undefined &&
        last.from.x === from.at.x &&
        last.from.z === from.at.z &&
        last.to.x === to.at.x &&
        last.to.z === to.at.z &&
        last.clearances[0] === from.clearance &&
        last.clearances[1] === to.clearance;
      if (still) {
        legs.push(last);
        continue;
      }
      legs.push(this.trailLeg(from, to));
      changed = true;
    }
    this.trailLegs = legs;
    if (changed) this.layTrailDots(marks);
  }

  /** The dots of the leg between two marks, every `TRAIL_DOT_SPACING` and centred between their clearances, each on the ground under it. */
  private trailLeg(from: TrailMark, to: TrailMark): TrailLeg {
    const dx = to.at.x - from.at.x;
    const dz = to.at.z - from.at.z;
    const length = Math.hypot(dx, dz);
    // Ends whose clearances meet exactly leave room for one dot, however the sum rounds.
    const room = Math.max(length - to.clearance - from.clearance, 0);
    const dots: number[] = [];
    if (length - to.clearance - from.clearance >= -EDGE_TOLERANCE) {
      const count = Math.floor(room / TRAIL_DOT_SPACING) + 1;
      const first = from.clearance + (room - (count - 1) * TRAIL_DOT_SPACING) / 2;
      for (let index = 0; index < count; index += 1) {
        const along = (first + index * TRAIL_DOT_SPACING) / length;
        const point = { x: from.at.x + dx * along, z: from.at.z + dz * along };
        dots.push(point.x, this.groundHeight(point) + GROUND_RING_LIFT, point.z);
      }
    }
    return { from: { x: from.at.x, z: from.at.z }, to: { x: to.at.x, z: to.at.z }, clearances: [from.clearance, to.clearance], dots };
  }

  /**
   * Writes every leg's dots clear of every mark into the trail's buffer, growing it when they
   * outnumber its room. A leg keeps clear of its own ends, and a dot within another mark's
   * clearance is left out, as where a queued nightmare stands on the leg between two others. The
   * buffer's bounding sphere is set from the dots written, since three culls and sorts the trail by it.
   */
  private layTrailDots(marks: readonly TrailMark[]): void {
    const count = this.trailLegs.reduce((sum, leg) => sum + leg.dots.length / 3, 0);
    const room = (this.queueTrail.geometry.getAttribute('position') as THREE.BufferAttribute).count / TRAIL_DOT_CORNERS.length;
    if (count > room) {
      this.queueTrail.geometry.dispose();
      this.queueTrail.geometry = queueTrailGeometry(Math.max(count, room * 2));
    }
    const positions = this.queueTrail.geometry.getAttribute('position') as THREE.BufferAttribute;
    // Leg `index` runs from mark `index` to the next, which its own sampling keeps clear of already.
    const clear = (index: number, x: number, z: number): boolean =>
      marks.every((mark, at) => at === index || at === index + 1 || Math.hypot(x - mark.at.x, z - mark.at.z) >= mark.clearance);
    this.trailBounds.makeEmpty();
    let vertex = 0;
    for (const [index, { dots }] of this.trailLegs.entries()) {
      for (let dot = 0; dot < dots.length; dot += 3) {
        const [x, y, z] = [dots[dot]!, dots[dot + 1]!, dots[dot + 2]!];
        if (!clear(index, x, z)) continue;
        this.trailBounds.expandByPoint(this.trailDot.set(x, y, z));
        for (const corner of TRAIL_DOT_CORNERS) {
          positions.setXYZ(vertex, x + corner.x, y, z + corner.z);
          vertex += 1;
        }
      }
    }
    if (vertex === 0) {
      this.queueTrail.removeFromParent();
      return;
    }
    if (this.queueTrail.parent === null) this.scene.add(this.queueTrail);
    positions.needsUpdate = true;
    this.queueTrail.geometry.setDrawRange(0, vertex);
    this.queueTrail.geometry.boundingSphere ??= new THREE.Sphere();
    this.trailBounds.expandByScalar(TRAIL_DOT_RADIUS).getBoundingSphere(this.queueTrail.geometry.boundingSphere);
  }

  showPressMarker(point: Point): void {
    const at = { ...point, height: this.groundHeight(point) };
    const held = this.pressMarkers.at(-1);
    if (held !== undefined && held.liftsAtMs === undefined) {
      held.at = at;
      this.posePressMarker(held, this.now());
      return;
    }
    const marker: PressMarker = { mesh: groundRingMesh(PRESS_MARKER_RADIUS, SELECTION_RING_COLOR), at, droppedAtMs: this.now(), liftsAtMs: undefined };
    this.scene.add(marker.mesh);
    this.pressMarkers.push(marker);
    this.posePressMarker(marker, marker.droppedAtMs);
  }

  /** A ring let go before it has landed lands first, so a tap shows it come down and go up again. */
  liftPressMarker(): void {
    const held = this.pressMarkers.at(-1);
    if (held === undefined || held.liftsAtMs !== undefined) return;
    held.liftsAtMs = Math.max(this.now(), held.droppedAtMs + PRESS_MARKER_SECONDS * 1000);
    this.posePressMarker(held, this.now());
  }

  /** Where a ring is and how strongly it shows at `nowMs`; `false` once it has lifted away. Under reduced motion it only fades. */
  private posePressMarker(marker: PressMarker, nowMs: number): boolean {
    const duration = PRESS_MARKER_SECONDS * 1000;
    const easeOut = (progress: number): number => 1 - (1 - clamp(progress, 0, 1)) ** 3;
    let down = easeOut((nowMs - marker.droppedAtMs) / duration);
    if (marker.liftsAtMs !== undefined) {
      if (nowMs - marker.liftsAtMs >= duration) return false;
      down = Math.min(down, easeOut(1 - (nowMs - marker.liftsAtMs) / duration));
    }
    const rise = this.reducedMotion ? 0 : (1 - down) * PRESS_MARKER_DROP_METRES;
    marker.mesh.position.set(marker.at.x, marker.at.height + GROUND_RING_LIFT + rise, marker.at.z);
    (marker.mesh.material as THREE.MeshBasicMaterial).opacity = RING_OPACITY * down;
    return true;
  }

  private isTarget(entityId: string): boolean {
    return this.selection?.id === entityId;
  }

  /**
   * What a press at a point of the viewport, in normalized device coordinates, lands on: a drop's
   * name first, then another body, a drop's model, a fixture's model, a door, and the ground. A body is
   * picked up to its feet, so it covers a drop's model under it, and the name under the model is
   * what a press reaches the drop by. The player's own body is no part of it: a press there lands on
   * what lies under it. `undefined` before a space is entered and over nothing.
   */
  pressTargetAt(x: number, y: number): PressTarget | undefined {
    const label = this.loot.labelAt(this.raycasterAt(x, y));
    if (label !== undefined) return { kind: 'loot', lootId: label };
    const entityId = this.entityAt(x, y);
    if (entityId !== undefined) return { kind: 'entity', entityId };
    const model = this.loot.modelAt(this.rayAt(x, y), this.coarsePointer ? COARSE_PICK_METRES : undefined);
    if (model !== undefined) return { kind: 'loot', lootId: model };
    const carrierId = this.fixtureAt(x, y);
    if (carrierId !== undefined) return { kind: 'fixture', carrierId };
    const door = this.doorAt(x, y);
    if (door !== undefined) return { kind: 'door', ...door };
    const ground = this.groundPointAt(x, y);
    return ground === undefined ? undefined : { kind: 'ground', point: { x: ground.x, z: ground.z } };
  }

  /**
   * The entity drawn under a point of the viewport, in normalized device coordinates, other than
   * the one the camera follows and a nightmare driven off, which a press passes through: the body
   * the camera's ray enters first there.
   */
  entityAt(x: number, y: number): string | undefined {
    return this.nearestBodyAt(this.rayAt(x, y), this.cameraFollowId)?.id;
  }

  /**
   * The body a ray enters first, other than `skipped` and a nightmare driven off: a capsule from its
   * feet to its head as drawn, as far out as its model reaches and never narrower than its radius,
   * wider under a finger. Bodies overlap, so they are ranked by where the ray enters each rather
   * than where it passes nearest its middle. `undefined` where the ray passes every body by.
   */
  private nearestBodyAt(ray: THREE.Ray, skipped?: string): { id: string; state: EntityRenderState } | undefined {
    let picked: { id: string; state: EntityRenderState } | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const [id, state] of this.entityStates) {
      if (id === skipped || drivenOff(state)) continue;
      const drawn = Math.max(state.radius, state.bodyReach);
      const reach = this.coarsePointer ? Math.max(drawn, COARSE_PICK_METRES) : drawn;
      const along = capsuleEntry(ray, state.node.position, this.headPoint(state), reach);
      if (along === undefined || along >= nearest) continue;
      picked = { id, state };
      nearest = along;
    }
    return picked;
  }

  /**
   * The fixture whose model is drawn under a point of the viewport, in normalized device
   * coordinates, by its carrier id: the meshes of the placement that carries it, as they are drawn,
   * the one nearest the camera. A footprint would not do, since the camera looks down on a tall
   * model's face, which is drawn well beyond the ground it stands on.
   */
  fixtureAt(x: number, y: number): string | undefined {
    const raycaster = this.raycasterAt(x, y);
    let picked: string | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const fixture of this.drawnFixtures()) {
      const hit = raycaster.intersectObject(fixture.node, true)[0];
      if (hit === undefined || hit.distance >= nearest) continue;
      picked = fixture.carrierId;
      nearest = hit.distance;
    }
    return picked;
  }

  /**
   * The door whose press region is drawn under a point of the viewport, in normalized device
   * coordinates, the one the camera's ray enters first. A doorway is no mesh of its own, so the
   * region stands in for it (`doorRegion`).
   */
  doorAt(x: number, y: number): { sector: string; doorId: string } | undefined {
    const ray = this.rayAt(x, y);
    const towardViewer = this.camera.getWorldDirection(new THREE.Vector3()).negate();
    let picked: { sector: string; doorId: string } | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const drawn of this.sectors.values()) {
      for (const door of drawn.doors) {
        const region = this.doorRegion(door.resolved, towardViewer);
        const origin = worldToModel(door.resolved.transform, { x: ray.origin.x, z: ray.origin.z });
        const ahead = worldToModel(door.resolved.transform, { x: ray.origin.x + ray.direction.x, z: ray.origin.z + ray.direction.z });
        const local = new THREE.Ray(
          new THREE.Vector3(origin.x, ray.origin.y, origin.z),
          new THREE.Vector3(ahead.x - origin.x, ray.direction.y, ahead.z - origin.z),
        );
        const along = local.intersectBox(region, new THREE.Vector3())?.distanceTo(local.origin);
        if (along === undefined || along >= nearest) continue;
        picked = { sector: drawn.view.name, doorId: door.id };
        nearest = along;
      }
    }
    return picked;
  }

  /**
   * Where a press picks a door, in its placement's model space: the trigger, widened across by
   * `DOOR_PICK_WIDEN` each side, on the doorway's own ground. A door whose way out faces the camera
   * stands it up to `DOORWAY_TOP_HEIGHT`, so the doorway as drawn picks it. One facing away keeps
   * it to the floor, since upright it would stand between the camera and the room's floor beyond.
   */
  private doorRegion(door: ResolvedDoor, towardViewer: THREE.Vector3): THREE.Box3 {
    const out = { x: door.arrival.x - door.doorway.x, z: door.arrival.z - door.doorway.z };
    const facesCamera = out.x * towardViewer.x + out.z * towardViewer.z > 0;
    const doorway = worldToModel(door.transform, door.doorway);
    const arrival = worldToModel(door.transform, door.arrival);
    const acrossX = Math.abs(arrival.x - doorway.x) < Math.abs(arrival.z - doorway.z);
    const widen = { x: acrossX ? DOOR_PICK_WIDEN : 0, z: acrossX ? 0 : DOOR_PICK_WIDEN };
    const floor = this.groundHeight(door.doorway);
    const { trigger } = door;
    return new THREE.Box3(
      new THREE.Vector3(trigger.x - widen.x, floor, trigger.z - widen.z),
      new THREE.Vector3(trigger.x + trigger.width + widen.x, floor + (facesCamera ? DOORWAY_TOP_HEIGHT : 0), trigger.z + trigger.depth + widen.z),
    );
  }

  /**
   * The ground drawn under a point of the viewport, in normalized device coordinates, as a point of
   * the space and the height it lies at: the top of a walk surface where the ray meets one, else the
   * floor. `undefined` before a space is entered.
   */
  groundPointAt(x: number, y: number): { x: number; z: number; height: number } | undefined {
    if (this.ground === undefined) return undefined;
    return groundHit(this.ground(), this.rayAt(x, y));
  }

  /**
   * What the player faces on a fine pointer while their facing is free, under a point of the
   * viewport, in normalized device coordinates: the feet of the body the camera's ray enters first
   * there, by the capsules `entityAt` picks with, the player's own body included, else the ground the
   * walk would steer to. Where that body is the player's own, it is `undefined`, so they face the way
   * they walk. `undefined` before a space is entered too.
   */
  cursorFacingAt(x: number, y: number): Point | undefined {
    const body = this.nearestBodyAt(this.rayAt(x, y));
    if (body !== undefined) return body.id === this.cameraFollowId ? undefined : { x: body.state.node.position.x, z: body.state.node.position.z };
    const ground = this.groundPointAt(x, y);
    return ground === undefined ? undefined : { x: ground.x, z: ground.z };
  }

  /** The camera's ray through a point of the viewport, in normalized device coordinates. */
  private rayAt(x: number, y: number): THREE.Ray {
    return this.raycasterAt(x, y).ray;
  }

  private raycasterAt(x: number, y: number): THREE.Raycaster {
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    return this.raycaster;
  }

  setSoundSink(sink: SceneSoundSink): void {
    this.soundSink = sink;
  }

  /** Marks the combat work queued or under way silent, as the tab hides, so none of it sounds on the return. */
  silenceSoundInFlight(): void {
    this.effects.silenceInFlight();
  }

  /** What a sound at the entity's body goes by, while it is drawn. */
  soundSubject(entityId: string): SoundSubject | undefined {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return undefined;
    return {
      kind: state.kind,
      monsterKind: state.kind === 'monster' ? MONSTER_KIND_IDS.find((id) => MONSTER_KINDS[id].characterModelId === state.characterModelId) : undefined,
      mainHand: heldBase(state.outfit, 'mainHand'),
      offHand: heldBase(state.outfit, 'offHand'),
    };
  }

  /** Where an entity's body stands on the ground as drawn, which a sound at it is heard from. */
  groundPositionOf(entityId: string): Point | undefined {
    const node = this.entityStates.get(entityId)?.node;
    return node === undefined ? undefined : { x: node.position.x, z: node.position.z };
  }

  setClock(worldSeconds: number): void {
    this.clock = { worldSeconds, atMs: this.wallNow() };
    this.relight();
  }

  showSpeechBubble(request: SpeechBubbleRequest): boolean {
    this.bubbles.delete(request.entityId);
    if (request.lines.length === 0 || request.lifetimeMs <= 0) return false;
    const frame = speechBubbleFrameSize(request.lines, request.kind);
    const bubble: SpeechBubble = {
      request,
      expiresAtMs: this.now() + request.lifetimeMs,
      size: { width: frame.width * OVERLAY_METRES_PER_PIXEL, height: frame.height * OVERLAY_METRES_PER_PIXEL },
      mode: undefined,
      spot: undefined,
      anchor: undefined,
      drawn: undefined,
    };
    this.bubbles.set(request.entityId, bubble);
    this.layoutSpeechBubbles(0);
    return bubble.mode === 'pinned';
  }

  /** What covers the screen over the world, such as the panels, as rects in normalized device coordinates. */
  setScreenOccluders(rects: readonly ScreenRect[]): void {
    this.screenOccluders = rects;
  }

  /** The markers toward the fallen dreamers the player senses who lie off screen, as laid out this frame. */
  placedMarkers(): PlacedMarkers {
    const ndc = this.ndcPerOverlayMetre();
    return { halfSize: { x: 1 / ndc.x, y: 1 / ndc.y }, markers: this.pendingPlayerReveal ? [] : this.markers };
  }

  /** The bubbles to paint over the world this frame, in the order they were placed. */
  placedBubbles(): PlacedBubbles {
    if (this.pendingPlayerReveal && this.heldBubbles !== undefined) return this.heldBubbles;
    const ndc = this.ndcPerOverlayMetre();
    return { halfSize: { x: 1 / ndc.x, y: 1 / ndc.y }, bubbles: this.placed };
  }

  /**
   * Places every bubble at once, so they keep apart. A speaker drawn with their head on screen has
   * the bubble round that head. A speaker with no body here is heard through a door or from out of
   * view. Outdoors the bubble hangs by the spot the voice comes from at doorway height, on the
   * building over a door. In a room it goes just past the wall toward it, in the dark around the
   * floor. A bubble whose head or doorway is off screen, or whose spot past the wall is off screen or
   * taken, is pinned on the line from the player toward the voice, as near the screen's edge as is free.
   * A marker toward each fallen dreamer the player senses whose spot is off screen is pinned the same
   * way, before every bubble, so the bubbles keep clear of the markers.
   */
  private layoutSpeechBubbles(dt: number): void {
    const nowMs = this.now();
    for (const [id, bubble] of this.bubbles) {
      if (nowMs >= bubble.expiresAtMs) this.bubbles.delete(id);
    }
    this.camera.updateMatrixWorld();
    const ndc = this.ndcPerOverlayMetre();
    const toScreen = (point: THREE.Vector3): ScreenPoint => {
      const projected = point.clone().project(this.camera);
      return { x: projected.x / ndc.x, y: projected.y / ndc.y };
    };
    const onScreen = (point: ScreenPoint) => Math.abs(point.x * ndc.x) <= 1 && Math.abs(point.y * ndc.y) <= 1;
    const heads = new Map<string, ScreenDisc>();
    for (const [id, state] of this.entityStates) {
      const head = this.headDisc(state);
      heads.set(id, { centre: toScreen(head.centre), radius: head.radius / this.overlayScale });
    }
    const entries = [...this.bubbles].map(([id, bubble]): BubbleEntry => {
      const head = heads.get(id);
      const base = { size: bubble.size, fixed: undefined, held: undefined };
      if (head !== undefined) {
        const held = bubble.anchor?.head === true ? bubble.spot : undefined;
        return { bubble, request: { ...base, anchor: head, voice: head.centre, held }, fromHead: true, wall: undefined };
      }
      const source = bubble.request.source;
      const voice = toScreen(new THREE.Vector3(source.x, this.groundHeight(source), source.z));
      if (this.room !== undefined) {
        const beyond = this.beyondWall(this.room, source, bubble.size, toScreen);
        return { bubble, request: { ...base, anchor: undefined, fixed: beyond?.centre, voice }, fromHead: false, wall: beyond?.wall };
      }
      const doorway = toScreen(this.doorwayTop(source));
      return { bubble, request: { ...base, anchor: { centre: doorway, radius: 0 }, voice }, fromHead: false, wall: undefined };
    });
    // Voices with no head on screen first: where they go is fixed by where the voice is.
    const headShown = (entry: BubbleEntry) => entry.fromHead && onScreen(entry.request.anchor!.centre);
    entries.sort((first, second) => Number(headShown(first)) - Number(headShown(second)));
    const markerSize = this.markerSize(ndc);
    const fallen = this.sensed.flatMap((bearing) => {
      const voice = toScreen(new THREE.Vector3(bearing.x, this.groundHeight(bearing), bearing.z));
      return onScreen(voice) ? [] : [{ bearing, request: { size: markerSize, anchor: undefined, fixed: undefined, voice, held: undefined } }];
    });
    const placements = layoutBubbles({
      halfSize: { x: 1 / ndc.x, y: 1 / ndc.y },
      covered: this.screenOccluders.map((rect) => ({ left: rect.left / ndc.x, bottom: rect.bottom / ndc.y, right: rect.right / ndc.x, top: rect.top / ndc.y })),
      heads: [...heads.values()],
      player: toScreen(this.focus),
      bubbles: [...fallen.map((marker) => marker.request), ...entries.map((entry) => entry.request)],
    });
    this.markers = fallen.map(({ bearing, request }, index) => {
      const { centre } = placements[index]!;
      return { name: bearing.name, at: { x: bearing.x, z: bearing.z }, centre, toward: Math.atan2(request.voice.y - centre.y, request.voice.x - centre.x) };
    });
    placements.splice(0, fallen.length);
    const glide = 1 - Math.exp(-dt / BUBBLE_GLIDE_SECONDS);
    this.placed = entries.map(({ bubble, request, fromHead, wall }, index) => {
      const { centre, mode } = placements[index]!;
      const anchor = mode === 'anchored' ? request.anchor : undefined;
      if (bubble.drawn === undefined) {
        bubble.drawn = centre;
      } else {
        // Carried along with what it hangs from, so only a change of spot glides.
        const carried = anchor !== undefined && bubble.anchor?.head === fromHead ? bubble.anchor.at : undefined;
        const from =
          anchor === undefined || carried === undefined
            ? bubble.drawn
            : { x: bubble.drawn.x + anchor.centre.x - carried.x, y: bubble.drawn.y + anchor.centre.y - carried.y };
        bubble.drawn = { x: from.x + (centre.x - from.x) * glide, y: from.y + (centre.y - from.y) * glide };
      }
      bubble.mode = mode;
      bubble.anchor = anchor === undefined ? undefined : { at: anchor.centre, head: fromHead };
      bubble.spot = anchor !== undefined && fromHead ? { x: centre.x - anchor.centre.x, y: centre.y - anchor.centre.y } : undefined;
      const target = anchor !== undefined ? { anchor } : { toward: mode === 'fixed' && wall !== undefined ? wall : request.voice };
      return {
        centre: bubble.drawn,
        size: bubble.size,
        tail: tailTip(bubble.drawn, bubble.size, target),
        lines: bubble.request.lines,
        kind: bubble.request.kind,
        opacity: FAINTEST_BUBBLE_OPACITY + (1 - FAINTEST_BUBBLE_OPACITY) * bubble.request.clarity,
        mode,
      };
    });
  }

  /**
   * In a room, a voice from its door is shown in the dark just past the wall it comes through, on
   * the screen side that wall lies on: the spot for the bubble's middle, and the wall's edge its
   * tail points back to. `undefined` when the wall has no side on screen to lie on.
   */
  private beyondWall(
    room: Rect,
    source: Point,
    size: ScreenSize,
    toScreen: (point: THREE.Vector3) => ScreenPoint,
  ): { centre: ScreenPoint; wall: ScreenPoint } | undefined {
    const inside = closestOnRect(source, room);
    const walls = [
      { x: room.x, z: inside.z },
      { x: room.x + room.width, z: inside.z },
      { x: inside.x, z: room.z },
      { x: inside.x, z: room.z + room.depth },
    ];
    const gaps = walls.map((wall) => distance(wall, inside));
    const wall = walls[gaps.indexOf(Math.min(...gaps))]!;
    const middle = toScreen(new THREE.Vector3(room.x + room.width / 2, 0, room.z + room.depth / 2));
    const fromMiddle = (point: THREE.Vector3) => {
      const drawn = toScreen(point);
      return { x: drawn.x - middle.x, y: drawn.y - middle.y };
    };
    const foot = fromMiddle(new THREE.Vector3(wall.x, 0, wall.z));
    const length = Math.hypot(foot.x, foot.y);
    if (length === 0) return undefined;
    const out = { x: foot.x / length, y: foot.y / length };
    // The wall's foot or its top, whichever is drawn further out: the wall itself is not the dark.
    const top = fromMiddle(new THREE.Vector3(wall.x, ROOM_WALL_HEIGHT, wall.z));
    const edge = top.x * out.x + top.y * out.y > length ? top : foot;
    const clearance = BEYOND_WALL_GAP + (Math.abs(out.x) * size.width) / 2 + (Math.abs(out.y) * size.height) / 2;
    return {
      centre: { x: middle.x + edge.x + out.x * clearance, y: middle.y + edge.y + out.y * clearance },
      wall: { x: middle.x + edge.x, y: middle.y + edge.y },
    };
  }

  /** A marker's size in metres of overlay art, from its size on the page and the canvas's height. */
  private markerSize(ndc: { x: number; y: number }): ScreenSize {
    const metresPerPixel = this.viewportHeight === undefined ? OVERLAY_METRES_PER_PIXEL : 2 / ndc.y / this.viewportHeight;
    return { width: SENSED_MARKER_PIXELS.width * metresPerPixel, height: SENSED_MARKER_PIXELS.height * metresPerPixel };
  }

  /** How far a metre of overlay art reaches across the screen, in normalized device coordinates. The bubbles are laid out and painted in these metres. */
  private ndcPerOverlayMetre(): { x: number; y: number } {
    return { x: (2 * this.overlayScale) / (this.camera.right - this.camera.left), y: (2 * this.overlayScale) / (this.camera.top - this.camera.bottom) };
  }

  /**
   * The top of the head as drawn. Standing, it is `headHeight` over the feet. While a fall holds the
   * body down, it follows the head bone, raised by the part of `headHeight` above that bone. That
   * part shrinks in the proportion the bone has come down by, so the point starts where the standing
   * head is and never jumps.
   */
  private headPoint(state: EntityRenderState): THREE.Vector3 {
    const feet = state.node.position;
    const bone = state.headBone;
    if (state.oneShot?.held !== true || bone === undefined) return new THREE.Vector3(feet.x, feet.y + state.headHeight, feet.z);
    // The mixer sets only local transforms, so the bone's world matrix is stale until asked for.
    bone.updateWorldMatrix(true, false);
    const point = bone.getWorldPosition(new THREE.Vector3());
    const share = clamp((point.y - feet.y) / state.headBoneRest, 0, 1);
    return point.setY(point.y + (state.headHeight - state.headBoneRest) * share);
  }

  /** The head as a ball for the bubbles to keep clear of, hanging from the top of the head as drawn. */
  private headDisc(state: EntityRenderState): { centre: THREE.Vector3; radius: number } {
    const radius = (HEAD_SHARE * state.headHeight) / 2;
    const centre = this.headPoint(state);
    return { centre: centre.setY(centre.y - radius), radius };
  }

  /**
   * How far above its node an entity's model reaches, and how far across the ground from it, in the
   * pose it stands in. Both come from its highest and furthest vertex as skinned, so the reach holds
   * whichever way the body faces. It measures the model only, since the name plaque hanging off the
   * node would stretch the height and push an overlay up. The vertices are in world space, so the
   * node's own position comes back off: overlays hang from the node, which may stand on raised
   * ground.
   *
   * In the same pass each skinned mesh is given the sphere three culls it by: round the feet, out to
   * the body's furthest vertex as skinned, widened by `BODY_BOUNDS_MARGIN` for the clips that carry it
   * further, so no render skins every vertex to measure one. It is centred at the feet rather than
   * round the pose, because a body lies along the ground by turning about its feet, so the sphere
   * holds a body that falls, or that is laid fallen once measured standing, as `DRESSED_BOUNDS` does
   * for a dressed body.
   */
  private measureBody(state: EntityRenderState): { headHeight: number; bodyReach: number } {
    state.node.updateWorldMatrix(true, false);
    // `updateMatrixWorld`, because only there does a skinned mesh re-read where it is bound, which its vertices are skinned against.
    state.jolt.updateMatrixWorld(true);
    const feet = state.node.position;
    const vertex = new THREE.Vector3();
    let top = Number.NEGATIVE_INFINITY;
    let bodyReach = 0;
    let radius = 0;
    const skinned: THREE.SkinnedMesh[] = [];
    state.modelHolder.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh !== true) return;
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh === true) skinned.push(mesh as THREE.SkinnedMesh);
      const positions = mesh.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        mesh.getVertexPosition(index, vertex).applyMatrix4(mesh.matrixWorld);
        top = Math.max(top, vertex.y);
        bodyReach = Math.max(bodyReach, Math.hypot(vertex.x - feet.x, vertex.z - feet.z));
        radius = Math.max(radius, vertex.distanceTo(feet));
      }
    });
    // Each mesh gets the body's radius, not its own: a limb swings out to where the rest of the body stood.
    for (const mesh of skinned) {
      const ownFeet = feet.clone().applyMatrix4(mesh.matrixWorld.clone().invert());
      mesh.boundingSphere = new THREE.Sphere(ownFeet, (radius * BODY_BOUNDS_MARGIN) / mesh.matrixWorld.getMaxScaleOnAxis());
    }
    return { headHeight: Math.max(top - feet.y, 0), bodyReach };
  }

  removeEntity(entityId: string): void {
    disposeSubtree(this.forgetEntity(entityId)?.node);
  }

  /**
   * A minion whose boss's fight ended crumbles into grave light where it stands
   * (`CombatEffects.crumble`) and its body sinks out of sight over `CRUMBLE_SECONDS` (`depart`).
   */
  crumbleEntity(entityId: string): void {
    this.effects.crumble(entityId);
    this.depart(entityId, CRUMBLE_SECONDS, ({ node, headHeight }) => {
      const from = node.position.y;
      return { step: (k) => (node.position.y = from - headHeight * k * k) };
    });
  }

  /**
   * A nightmare that leaves without crumbling fades from opaque to clear where it is over
   * `BODY_FADE_SECONDS` (`depart`). Its fade draws it with clones of its materials, so no other body
   * of its kind changes.
   */
  fadeEntity(entityId: string): void {
    this.depart(entityId, BODY_FADE_SECONDS, ({ node }) => {
      const fade = fadeOut(node);
      return { step: (k) => fade.to(k), end: () => fade.end(false) };
    });
  }

  /**
   * Takes the entity out of the scene and lets its body, its plaque taken off, go over `seconds` as
   * `departure` has it, playing on as it goes, before it is gone. It is no entity of the scene
   * meanwhile, so nothing picks, marks, names, or portrays it. Under reduced motion it is gone at
   * once, and in a stalled tab on the next tick.
   */
  private depart(entityId: string, seconds: number, departure: (state: EntityRenderState) => Pick<DepartingBody, 'step' | 'end'>): void {
    const state = this.forgetEntity(entityId);
    if (state === undefined) return;
    if (this.reducedMotion) {
      disposeSubtree(state.node);
      return;
    }
    disposeSubtree(state.namePlaque);
    this.departing.push({ node: state.node, mixer: state.mixer, startedAt: this.sceneClock, seconds, ...departure(state) });
  }

  /** Drops what the scene holds of an entity but its body, and returns its state for the caller to dispose of, sink, or fade. */
  private forgetEntity(entityId: string): EntityRenderState | undefined {
    const state = this.entityStates.get(entityId);
    this.auras.forget(entityId);
    this.questMarkers.forget(entityId);
    this.entityStates.delete(entityId);
    this.bubbles.delete(entityId);
    this.effects.forget(entityId);
    if (this.selection?.id === entityId) this.selection = undefined;
    this.queueRings.delete(entityId);
    if (state !== undefined) for (const slot of PORTRAIT_SLOTS) setPortraitLayer(state.modelHolder, PORTRAIT_LAYERS[slot], false);
    return state;
  }

  /** Takes each departing body a step further out, and lets it go once out or once the tab stalled. */
  private stepDeparting(dt: number, stalled: boolean): void {
    this.departing = this.departing.filter((body) => {
      const k = (this.sceneClock - body.startedAt) / body.seconds;
      if (stalled || k >= 1) {
        letGo(body);
        return false;
      }
      body.step(k);
      body.mixer?.update(dt);
      return true;
    });
  }

  showSplash(): void {
    // Also drops any space parked for a swap the splash interrupts (a Leave Game mid-door).
    this.startSpace(false);
    for (const marker of this.pressMarkers) disposeSubtree(marker.mesh);
    this.pressMarkers = [];
    this.ground = undefined;
    this.relight();
    this.focusCamera(new THREE.Vector3());
  }

  /** What the player was saying as they went through a door goes on over their head for the rest of its time. */
  private hangCarriedBubble(player: ClientEntity): void {
    const carried = this.carriedBubble;
    if (carried?.request.entityId !== player.id) return;
    this.carriedBubble = undefined;
    this.showSpeechBubble({ ...carried.request, source: player.position, lifetimeMs: carried.expiresAtMs - this.now() });
  }

  private groundHeight(position: Point): number {
    return this.ground === undefined ? 0 : groundHeightAt(this.ground(), position);
  }

  /** Pure accumulation over per-entity state, so yaw and pose behaviour is testable directly. */
  tick(deltaTimeSeconds: number): void {
    const dt = Math.min(deltaTimeSeconds, MAX_TICK_DELTA);
    this.sceneClock += dt;
    this.ticks += 1;
    this.relight();
    this.updatePropLights();
    const stalled = this.effects.stalled(this.now());
    const footstepEar = stalled ? undefined : this.footstepEar();

    for (const [id, state] of this.entityStates) {
      // The simulation's height is discrete, a tread at a time; the rendered one eases after it.
      const ground = this.groundHeight(state.position);
      if (state.node.position.y !== ground) {
        state.node.position.y = easedHeight(state.node.position.y, ground, dt);
        if (id === this.cameraFollowId) this.focusCamera(state.node.position);
      }
      if (state.pendingMotion) {
        state.lastMotionTime = this.sceneClock;
        state.pendingMotion = false;
      }
      const isMoving = this.sceneClock - state.lastMotionTime < MOTION_GRACE_WINDOW;

      const targetYaw = headingRadians(state.facing);
      if (state.currentYaw !== targetYaw) {
        state.currentYaw = yawStep(state.currentYaw, targetYaw, dt);
        state.modelHolder.rotation.y = state.currentYaw;
      }

      // A stall drops the blow the fall waits for, so the fall goes on without it.
      if (state.fallsAt !== undefined && (stalled || this.sceneClock >= state.fallsAt)) {
        state.fallsAt = undefined;
        this.playOneShot(state, 'fallen');
      }
      const direction = state.travelHeading === undefined ? 'forward' : relativeDirection(state.travelHeading, state.facing);
      if (!this.oneShotIsPlaying(state)) this.applyPose(isMoving ? movementPose(state.kind, state.gait, direction) : 'idle', state);
      // A hit-pause holds the clip where it is, for the bodies a blow names alone.
      if (!this.effects.frozen(id)) {
        const action = state.action;
        const from = action?.time ?? 0;
        state.mixer?.update(dt);
        if (footstepEar !== undefined && action !== undefined) this.soundFootfalls(id, state, action, from, footstepEar);
      }
    }
    // After the bodies and the focus have moved, so what the view could show is built as it will render.
    const started = this.now();
    const builtInReach = this.buildInReach();
    this.workSectors(started, builtInReach);
    // Before the effects, so a flash or an outline over a body dressed again this frame is built over its new mesh.
    this.dressQueued(started, builtInReach);
    // After the clips move on, so a drop leaving a hand leaves it where this frame draws the hand.
    this.loot.tick(this.sceneClock, stalled);
    this.stepDeparting(dt, stalled);
    this.auras.tick(this.sceneClock);
    this.questMarkers.place((carrierId) => this.entityStates.get(carrierId)?.headHeight ?? this.fixtureTop(carrierId));
    this.refusals.tick(this.now());
    this.effects.tick(dt);
    this.camera.position.sub(this.shake);
    this.effects.shakeOffset(this.camera, this.shake);
    this.camera.position.add(this.shake);

    this.updateGrounds();
    this.growScatter();
    this.bendGrass(dt);
    this.orderPlaques();
    // Overlays run out on wall time, not on the clamped frame delta: a hidden tab gets no frames, and a
    // line said before it was hidden must not hang on after it returns.
    this.layoutSpeechBubbles(dt);
    const nowMs = this.now();
    this.pressMarkers = this.pressMarkers.filter((marker) => {
      if (this.posePressMarker(marker, nowMs)) return true;
      disposeSubtree(marker.mesh);
      return false;
    });
    this.placeQueueTrail();
  }

  /** Where the player hears footsteps from this frame, their own body, and the sink they go to; `undefined` unless a sound asked for now could start. */
  private footstepEar(): { at: Point; sink: SceneSoundSink } | undefined {
    const sink = this.soundSink;
    const at = this.cameraFollowId === undefined ? undefined : this.groundPositionOf(this.cameraFollowId);
    return sink?.audible() === true && at !== undefined ? { at, sink } : undefined;
  }

  /**
   * Sounds each foot a stepping body within hearing put down as its gait clip ran on from `from`
   * seconds this frame, on the floor under it. A body out of hearing is passed over first, so no
   * clip or ground is read for it.
   */
  private soundFootfalls(id: string, state: EntityRenderState, action: THREE.AnimationAction, from: number, ear: { at: Point; sink: SceneSoundSink }): void {
    if (distance(state.node.position, ear.at) > HEARING_SILENT_METRES) return;
    const clip = action.getClip();
    const contacts = footContacts(ear.sink.footsteps, state.characterModelId, clip.name);
    if (contacts === undefined) return;
    const steps = contactsPassed(contacts, from / clip.duration, action.time / clip.duration);
    if (steps === 0) return;
    const surface = this.footstepSurfaceAt(state.position);
    if (surface === undefined) return;
    for (let step = 0; step < steps; step += 1) ear.sink.sound({ kind: 'footstep', entityId: id, surface, landsIn: 0, fromStart: true });
  }

  /** What a foot at `at` comes down on, or `undefined` off every sector drawn. */
  private footstepSurfaceAt(at: Point): FootstepSurface | undefined {
    const sector = this.sectorUnder(at);
    return sector === undefined ? undefined : footstepSurface(this.grounds.get(sector.name)?.field, sector.ground.backgroundMaterialId, at);
  }

  /**
   * Plays a one-shot over the looping pose, and answers the clip played. A model that carries none
   * of its clips keeps its pose, and nothing interrupts a held fall.
   */
  private playOneShot(state: EntityRenderState, oneShot: OneShot, landsIn?: number): THREE.AnimationClip | undefined {
    if (state.oneShot?.held === true) return undefined;
    const next = this.oneShotAction(state, oneShot);
    if (next === undefined) return undefined;
    this.fadeTo(state, next);
    const clip = next.getClip();
    if (landsIn !== undefined) next.time = Math.max(0, strikeDelay(clip) - landsIn);
    state.oneShot = { action: next, held: oneShot === 'fallen' };
    return clip;
  }

  /**
   * Lays a body that lay fallen before its model was put in at the fall's last frame, held, so it is
   * never seen falling. It cuts from the pose it was measured in, since that pose was never seen.
   */
  private layFallen(state: EntityRenderState): void {
    const fall = this.oneShotAction(state, 'fallen');
    if (fall === undefined) return;
    this.cutTo(state, fall);
    fall.time = fall.getClip().duration;
    state.oneShot = { action: fall, held: true };
  }

  /** The action that plays a one-shot once and holds its last frame, or `undefined` for a model that carries none of its clips. */
  private oneShotAction(state: EntityRenderState, oneShot: OneShot): THREE.AnimationAction | undefined {
    if (state.mixer === undefined) return undefined;
    const clips = this.assets.clipsFor(state.modelHolder.children[0] ?? state.modelHolder);
    const name = resolveOneShotClipName(
      oneShot,
      clips.map((clip) => clip.name),
    );
    const clip = clips.find((candidate) => candidate.name === name);
    if (clip === undefined) return undefined;
    const action = state.mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  }

  /** Starts an action from its beginning, fading over from the one the entity was playing. */
  private fadeTo(state: EntityRenderState, next: THREE.AnimationAction): void {
    next.reset();
    if (state.action !== undefined && state.action !== next) next.crossFadeFrom(state.action, CLIP_TRANSITION_DURATION, false);
    next.play();
    state.action = next;
  }

  /** Starts an action from its beginning in place of the one the entity was playing, with no fade. */
  private cutTo(state: EntityRenderState, next: THREE.AnimationAction): void {
    if (state.action !== next) state.action?.stop();
    next.reset().play();
    state.action = next;
  }

  /** Whether a one-shot still owns the entity's animation. One that has run out hands back to the looping pose. */
  private oneShotIsPlaying(state: EntityRenderState): boolean {
    if (state.oneShot === undefined) return false;
    if (state.oneShot.held || state.oneShot.action.isRunning()) return true;
    this.endOneShot(state);
    return false;
  }

  /** Forgets the pose last applied, so the next tick fades the looping pose back in from the one-shot's last frame. */
  private endOneShot(state: EntityRenderState): void {
    state.oneShot = undefined;
    state.pose = undefined;
  }

  private applyPose(pose: AnimationPose, state: EntityRenderState): void {
    if (state.pose === pose || state.mixer === undefined) return;
    // Recorded before the lookup. A model whose clip library has
    // no name for this pose returns below without ever reaching the assignment otherwise, so the
    // guard above never latches and `clipsFor` plus `resolveClipName` re-run every frame for as
    // long as that entity holds the pose.
    state.pose = pose;
    const clips = this.assets.clipsFor(state.modelHolder.children[0] ?? state.modelHolder);
    const name = resolveClipName(
      pose,
      clips.map((clip) => clip.name),
    );
    if (name === undefined) return;
    const clip = clips.find((candidate) => candidate.name === name);
    if (clip === undefined) return;
    const next = state.mixer.clipAction(clip);
    // Clips are cadence-tuned as authored, so they loop verbatim with no rate scaling.
    next.setLoop(THREE.LoopRepeat, Infinity);
    this.fadeTo(state, next);
  }

  /**
   * Plaques are hidden by the world but never by each other's depth, so which draws over which is
   * their draw order: the target's, the more hurt over the less hurt, the player's own, then the
   * rest, nearer the camera over further. Only the target's shows through the world.
   */
  private orderPlaques(): void {
    for (const [id, state] of this.entityStates) {
      const plate = state.namePlaquePlate;
      if (plate === undefined) continue;
      plate.renderOrder = this.plaqueOrder(id, state.condition);
      (plate.material as THREE.MeshBasicMaterial).depthTest = !this.isTarget(id);
    }
  }

  private plaqueOrder(id: string, condition: Condition): number {
    if (this.isTarget(id)) return PLAQUE_ORDER.target;
    // `CONDITIONS` runs from hale to fallen.
    const band = CONDITIONS.indexOf(condition);
    if (band > 0) return PLAQUE_ORDER.hurt + band - 1;
    return id === this.cameraFollowId ? PLAQUE_ORDER.own : PLAQUE_ORDER.rest;
  }

  /**
   * Players and NPCs get a plaque, and a nightmare one only while it is not hale or is the target,
   * and never once driven off; the local player's text is bold.
   */
  private rebuildNamePlaque(state: EntityRenderState, targeted: boolean): void {
    disposeSubtree(state.namePlaque);
    state.namePlaque = undefined;
    state.namePlaquePlate = undefined;
    const background = namePlaqueBackground(state.kind, state.condition, targeted);
    if (background === undefined) return;
    const ink = state.kind !== 'npc' && state.condition === 'fallen' ? NAME_PLAQUE.fallenInk : NAME_PLAQUE.ink;
    // A nightmare's name is its kind's catalog key, or an elite's; a dreamer's or an NPC's is their own.
    const name = state.kind === 'monster' ? t(nightmareLabelKey(state.name, state.trait)) : state.name;
    const { container, plate } = namePlaqueQuad(name, background, state.kind === 'player', ink);
    container.scale.setScalar(this.overlayScale);
    state.node.add(container);
    state.namePlaque = container;
    state.namePlaquePlate = plate;
  }

  /** Finds the model's head bone and how high it stands over the feet. The model must stand in its idle pose, the one `headHeight` is measured in. A bone at or below the feet is not kept. */
  private findHeadBone(state: EntityRenderState, model: THREE.Object3D): void {
    let bone: THREE.Object3D | undefined;
    model.traverse((object) => {
      if (bone === undefined && (object as THREE.Bone).isBone && object.name.toLowerCase() === 'head') bone = object;
    });
    const rest = bone === undefined ? 0 : bone.getWorldPosition(new THREE.Vector3()).y - state.node.position.y;
    state.headBone = rest > 0 ? bone : undefined;
    state.headBoneRest = rest;
    // Through the whole matrix rather than its turn alone: a people's scale is uneven, and the turn
    // decomposed from a matrix of uneven scale under a rotated bone shifts as the body turns.
    if (bone !== undefined) state.headBoneUp.set(0, 1, 0).transformDirection(bone.matrixWorld.clone().invert());
  }

  private resolveEntityModel(state: EntityRenderState): void {
    // Disposed rather than merely detached: a placeholder owns its `BoxGeometry`, and a clone owns
    // its skeleton, so dropping either here would put it past the reach of any later cleanup.
    for (const child of [...state.modelHolder.children]) disposeSubtree(child);
    state.dressed = undefined;
    state.pose = undefined;
    state.action = undefined;
    state.oneShot = undefined;
    const model = this.assets.character(state.characterModelId);
    if (model === undefined) {
      state.modelHolder.scale.setScalar(1);
      const placeholder = entityPlaceholder(state.radius);
      enableShadows(placeholder, MOVING_SHADOW_LAYER);
      state.modelHolder.add(placeholder);
      state.isPlaceholder = true;
      state.mixer = undefined;
      state.headHeight = this.measureBody(state).headHeight;
      state.bodyReach = 0;
      state.headBone = undefined;
      state.standingSkin = undefined;
      state.grassBones = [];
      return;
    }
    // The pack's bodies carry each hair fit as a morph target exported at full weight; the body is drawn, measured,
    // and baked bare, and a headpiece's fit is applied in its bake alone.
    for (const mesh of bodyMeshes(model)) mesh.morphTargetInfluences?.fill(0);
    enableShadows(model, MOVING_SHADOW_LAYER);
    state.modelHolder.add(model);
    const people = state.people === undefined ? undefined : peopleScale(this.registry, state.people);
    if (people === undefined) state.modelHolder.scale.setScalar(CHARACTER_SCALE);
    else state.modelHolder.scale.set(...people).multiplyScalar(CHARACTER_SCALE);
    state.mixer = new THREE.AnimationMixer(model);
    state.isPlaceholder = false;
    // Posed first: until a clip plays, a model's bones rest wherever its file left them, which need not be a pose at all.
    this.applyPose('idle', state);
    state.mixer.update(0);
    ({ headHeight: state.headHeight, bodyReach: state.bodyReach } = this.measureBody(state));
    state.standingSkin = standingSkin(state.node, bodyMeshes(model)[0]?.skeleton);
    this.findHeadBone(state, model);
    state.grassBones = GRASS_BONES.flatMap(({ name, foot }) => {
      const bone = model.getObjectByName(name);
      return bone === undefined ? [] : [{ bone, foot }];
    });
    // After the body is measured, so a raised blade counts toward neither its height nor its reach.
    this.hangHeldProps(state);
    // A fall still waiting for its blow plays from the start once the blow lands (`fallsAt`).
    if (state.condition === 'fallen' && state.fallsAt === undefined) this.layFallen(state);
    this.dressBody(state);
  }

  /**
   * Replaces the models hung on the hands' bones with those for what they hold now. A hand whose
   * item has no model, and a body without the bone (a placeholder, a nightmare), draws nothing there.
   */
  private hangHeldProps(state: EntityRenderState): void {
    for (const prop of Object.values(state.heldProps)) prop.removeFromParent();
    state.heldProps = {};
    const model = state.modelHolder.children[0];
    if (state.isPlaceholder || model === undefined) return;
    for (const hand of HANDS) {
      const baseId = heldBase(state.outfit, hand);
      const bone = model.getObjectByName(HAND_BONES[hand]);
      if (baseId === undefined || bone === undefined) continue;
      const prop = this.assets.hand(baseId);
      if (prop === undefined) continue;
      enableShadows(prop, MOVING_SHADOW_LAYER);
      prop.traverse((object) => (object.userData[HELD_PROP] = true));
      bone.add(prop);
      state.heldProps[hand] = prop;
    }
  }

  /**
   * Records what a dreamer's body is to wear: asks for each worn piece not loaded yet, and queues the
   * body to be dressed over the next frames (`dressQueued`). A placeholder has no skeleton to dress.
   */
  private dressBody(state: EntityRenderState): void {
    const model = state.modelHolder.children[0];
    if (state.isPlaceholder || state.people === undefined || model === undefined) return;
    for (const { stem } of this.wornRows(state)) this.requestWear(stem);
    this.dressing.set(state.id, { state, model, worn: wornPieces(state.outfit) });
  }

  /** What a dreamer's body wears: each worn piece's wardrobe row and the stem it is worn as on their people, in `EQUIP_SLOTS` order. */
  private wornRows(state: EntityRenderState): { row: WardrobeRow; stem: string; slot: EquipSlot }[] {
    const people = state.people;
    if (people === undefined) return [];
    return wornPieces(state.outfit).flatMap((piece) => {
      const row = wardrobeRow(this.registry, piece.baseId, piece.tier, piece.line);
      const stem = row === undefined ? undefined : wornStem(row, people, piece.slot);
      return row === undefined || stem === undefined ? [] : [{ row, stem, slot: piece.slot }];
    });
  }

  /** Starts loading a worn piece not loaded or loading yet. Once it comes, every body wearing it is queued to be dressed again. */
  private requestWear(stem: string): void {
    if (this.wornModels.has(stem) || this.wearing.has(stem)) return;
    this.wearing.add(stem);
    void this.assets.wear(stem).then((model) => {
      this.wearing.delete(stem);
      if (model !== undefined) this.wardrobeTextures.adopt(model);
      this.wornModels.set(stem, model ?? null);
      for (const state of this.entityStates.values()) if (this.wornRows(state).some((worn) => worn.stem === stem)) this.dressBody(state);
    });
  }

  /** Whether a body is drawn in all it wears: nothing of it loading and nothing of it queued. A placeholder has nothing to dress. */
  private isDressed(state: EntityRenderState): boolean {
    return state.isPlaceholder || (!this.dressing.has(state.id) && this.wornRows(state).every(({ stem }) => !this.wearing.has(stem)));
  }

  /**
   * Dresses the queued bodies a step at a time, the local player's first, then the rest in the order
   * they were queued. A step starts only while the frame's loading work since `started` plus that
   * step's worst case stays within `DRESSING_BUDGET_MS`. The frame's first step always runs unless
   * `buildInReach` built this frame, so the queue moves on however long a step may take, and an
   * in-reach build never adds a second overrun.
   */
  private dressQueued(started: number, builtInReach: boolean): void {
    for (let first = !builtInReach; ; first = false) {
      const step = this.nextDressingStep();
      if (step === undefined || (!first && this.now() - started + WARDROBE_STEP_MS[step.kind] > DRESSING_BUDGET_MS)) return;
      step.run();
    }
  }

  /** The next step of the first body queued that still wears what it was queued for, dropping every job left behind before it. */
  private nextDressingStep(): DressingStep | undefined {
    const own = this.cameraFollowId === undefined ? undefined : this.dressing.get(this.cameraFollowId);
    for (const job of own === undefined ? [...this.dressing.values()] : [own, ...this.dressing.values()]) {
      if (this.isCurrent(job)) return this.dressingStep(job);
      this.dressing.delete(job.state.id);
    }
    return undefined;
  }

  /**
   * Dresses the body now, every step at once, when nothing it wears is still loading, so a space
   * revealed with it shows it dressed. A new space's reveal is the one hitch the frame budget allows.
   */
  private dressAtOnce(state: EntityRenderState): void {
    if (this.wornRows(state).some(({ stem }) => this.wearing.has(stem))) return;
    for (let job = this.dressing.get(state.id); job !== undefined && this.isCurrent(job); job = this.dressing.get(state.id)) this.dressingStep(job).run();
  }

  /** Whether the job's body is still in view with the model and the worn pieces it was queued for; a change in the hands alone leaves it current. */
  private isCurrent(job: DressingJob): boolean {
    const { state } = job;
    return this.entityStates.get(state.id) === state && state.modelHolder.children[0] === job.model && sameOutfit(wornPieces(state.outfit), job.worn);
  }

  /** The job's next step: an image a part draws copied into its layer, then the part prepared, part by part, and last the join. */
  private dressingStep(job: DressingJob): DressingStep {
    const [binding] = bodyMeshes(job.model);
    for (const { mesh, hairFit } of binding === undefined ? [] : this.bakeParts(job, binding)) {
      const texture = this.wardrobeTextures.unplaced(mesh)[0];
      if (texture !== undefined) return { kind: 'copy', run: () => this.wardrobeTextures.place(texture) };
      if (!isPrepared(mesh, binding!, hairFit, this.wardrobeTextures)) {
        return { kind: 'prepare', run: () => preparePiece(mesh, binding!, hairFit, this.wardrobeTextures) };
      }
    }
    return { kind: 'join', run: () => this.joinOutfit(job, binding) };
  }

  /**
   * The meshes a body's bake joins, each with the hair fit it is prepared with: every loaded worn
   * piece's, then each of the body's regions none of them covers. A worn piece's meshes come while
   * any of them is still to be prepared, so the caller prepares the worn pieces before it reaches
   * the regions. Once all are prepared, a piece whose every mesh prepared is worn: its meshes join,
   * its regions are covered, and the hair is tucked. A piece with a mesh that failed to prepare joins
   * nothing. A piece still loading or failed to load leaves the regions and the hair as they are.
   */
  private *bakeParts(job: DressingJob, binding: THREE.SkinnedMesh): Generator<{ mesh: THREE.SkinnedMesh; hairFit: string | undefined; onHead: boolean }> {
    const worn: WardrobeRow[] = [];
    for (const { row, stem, slot } of this.wornRows(job.state)) {
      const piece = this.wornModels.get(stem);
      if (piece === undefined || piece === null) continue;
      const meshes = skinnedMeshes(piece);
      const prepared = meshes.every((mesh) => isPrepared(mesh, binding, undefined, this.wardrobeTextures));
      // Read from the cache once every mesh is prepared, so this prepares nothing itself.
      const whole = prepared && meshes.every((mesh) => preparePiece(mesh, binding, undefined, this.wardrobeTextures) !== undefined);
      if (!prepared || whole) for (const mesh of meshes) yield { mesh, hairFit: undefined, onHead: slot === 'head' };
      if (whole) worn.push(row);
    }
    const covered = new Set<string>(worn.flatMap((row) => row.covers));
    const hairFit = worn.find((row) => row.hairFit !== undefined)?.hairFit;
    for (const mesh of bodyMeshes(job.model)) if (!covered.has(mesh.name)) yield { mesh, hairFit, onHead: false };
  }

  /**
   * Joins the prepared parts into the one mesh the body is drawn as, under its model so its clips
   * play on as they did, and hides the body's own meshes, which keep its skeleton. A region whose part
   * failed stays drawn as itself. The same parts as the body is dressed in leave its mesh as it is.
   * How far what the head wears stands above it is measured later, once a portrait frames the body.
   */
  private joinOutfit(job: DressingJob, binding: THREE.SkinnedMesh | undefined): void {
    const { state, model } = job;
    this.dressing.delete(state.id);
    if (binding === undefined) return;
    const parts: PreparedPiece[] = [];
    const failed = new Set<THREE.SkinnedMesh>();
    /** The baked vertices of what the head wears, which may stand above it. */
    const onHead: [start: number, end: number][] = [];
    let vertices = 0;
    for (const { mesh, hairFit, onHead: worn } of this.bakeParts(job, binding)) {
      const part = preparePiece(mesh, binding, hairFit, this.wardrobeTextures);
      if (part === undefined) {
        failed.add(mesh);
        continue;
      }
      parts.push(part);
      if (worn) onHead.push([vertices, vertices + part.layer.length]);
      vertices += part.layer.length;
    }
    for (const region of bodyMeshes(model)) region.visible = failed.has(region);
    const dressed = state.dressed;
    if (dressed !== undefined && dressed.parts.length === parts.length && dressed.parts.every((part, index) => part === parts[index])) return;
    const mesh = this.dressedBody(bakeOutfit(parts), binding.skeleton, binding.bindMatrix);
    model.add(mesh);
    // Its geometry alone: the skeleton is the body's, which goes with the body.
    dressed?.mesh.removeFromParent();
    dressed?.mesh.geometry.dispose();
    state.dressed = { mesh, parts, onHead, headRise: onHead.length === 0 ? 0 : undefined };
    this.refreshPortraitLayers(state.id, state);
  }

  /**
   * How far what the head wears stands above the head, in metres as drawn: the highest of its baked
   * vertices skinned in the idle pose, over the top of the bare head measured in the same pose, so it
   * is the same whether the body stands, lies, or moves. Measured the first time it is asked for, and
   * kept for that bake.
   */
  private headRise(state: EntityRenderState): number {
    const { dressed, standingSkin: skin } = state;
    if (dressed === undefined || skin === undefined) return 0;
    if (dressed.headRise !== undefined) return dressed.headRise;
    const { geometry, bindMatrix } = dressed.mesh;
    const position = geometry.getAttribute('position');
    const skinIndex = geometry.getAttribute('skinIndex');
    const skinWeight = geometry.getAttribute('skinWeight');
    const bound = new THREE.Vector3();
    const skinned = new THREE.Vector3();
    let top = Number.NEGATIVE_INFINITY;
    for (const [start, end] of dressed.onHead) {
      for (let index = start; index < end; index++) {
        bound.fromBufferAttribute(position, index).applyMatrix4(bindMatrix);
        let y = 0;
        for (let influence = 0; influence < 4; influence++) {
          const weight = skinWeight.getComponent(index, influence);
          if (weight !== 0) y += weight * skinned.copy(bound).applyMatrix4(skin[skinIndex.getComponent(index, influence)]!).y;
        }
        top = Math.max(top, y);
      }
    }
    dressed.headRise = Math.max(0, top - state.headHeight);
    return dressed.headRise;
  }

  /** A body's baked outfit drawn on `skeleton` as bound at `bindMatrix`, with the material every dressed body shares, casting and taking shadows as a body does. */
  private dressedBody(geometry: THREE.BufferGeometry, skeleton: THREE.Skeleton, bindMatrix: THREE.Matrix4): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, this.wardrobeMaterial);
    mesh.name = BAKED_OUTFIT;
    markOwned(mesh, { geometry: true, material: false });
    mesh.bind(skeleton, bindMatrix);
    mesh.boundingSphere = DRESSED_BOUNDS.clone();
    mesh.customDepthMaterial = SKINNED_DEPTH_MATERIAL;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(MOVING_SHADOW_LAYER);
    return mesh;
  }

  /** The fixtures of the drawn sectors. */
  private drawnFixtures(): DrawnFixture[] {
    return [...this.sectors.values()].flatMap((sector) => sector.fixtures);
  }

  /** How high over the ground the fixture's model reaches as drawn, which its quest mark stands over; `undefined` for one not drawn. */
  private fixtureTop(carrierId: string): number | undefined {
    const fixture = this.drawnFixtures().find((candidate) => candidate.carrierId === carrierId);
    return fixture === undefined ? undefined : this.fixtureBounds.setFromObject(fixture.node).max.y;
  }

  /** Takes a drawn sector's group away, after the quest marks over its fixtures, which belong to the pool rather than to the sector. */
  private disposeSector(name: string): void {
    const drawn = this.sectors.get(name);
    if (drawn === undefined) return;
    this.forgetMarks(drawn);
    disposeSubtree(drawn.group);
    this.sun.markDirty();
  }

  /** Gives back the quest marks over a drawn sector's fixtures, which belong to the pool rather than to the sector. */
  private forgetMarks(drawn: DrawnSector | undefined): void {
    for (const fixture of drawn?.fixtures ?? []) this.questMarkers.forget(fixture.carrierId);
  }

  /** Whether the sector still has placements to build. */
  private unbuilt(drawn: DrawnSector): boolean {
    return drawn.placements.length < drawn.view.placements.length;
  }

  /** Builds every placement of the sector still to be built, now. */
  private buildRest(drawn: DrawnSector): void {
    while (this.unbuilt(drawn)) this.buildStep(drawn);
  }

  /**
   * Builds the sector's next placement in record order and attaches it, with an anchor at its foot for
   * each fixture it carries, marked as the session last asked. Once its last placement is built, the
   * flicker of all the sector's flames is spread over their beats.
   */
  private buildStep(drawn: DrawnSector): void {
    const placed = this.buildPlacement(drawn.view.placements[drawn.placements.length]!, drawn.view.kind, staticShadowLayer(drawn.placements.length));
    drawn.placements.push(placed);
    drawn.group.add(placed.node);
    this.sun.markDirty();
    for (const fixture of drawn.view.fixtures) {
      if (fixture.placement !== placed.placement.id) continue;
      const anchor = new THREE.Object3D();
      anchor.position.set(placed.node.position.x, 0, placed.node.position.z);
      drawn.group.add(anchor);
      const carrierId = fixtureCarrierId(drawn.view.name, fixture.id);
      drawn.fixtures.push({ carrierId, node: placed.node, anchor });
      this.questMarkers.show(carrierId, anchor, this.questMarkerOf.get(carrierId));
    }
    if (this.unbuilt(drawn)) return;
    const emitters = drawn.placements.flatMap((each) => each.emitter ?? []);
    for (const [index, emitter] of emitters.entries()) emitter.phase = flamePhase(index, emitters.length);
  }

  /**
   * How far the sector's drawing can reach, in the space: its ground, and every placement as far as
   * its model reaches across the ground and as far beyond as the camera's pitch shows its top. A
   * placement of a model not measured yet leaves it unknown (`undefined`), so the sector is built at once.
   */
  private sectorExtent(sector: SectorView): SectorExtent | undefined {
    const origin = sectorOrigin(sector);
    const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
    let rect = sectorRect(sector);
    let height = 0;
    for (const placement of sector.placements) {
      const reach = this.modelReach(placement.modelId);
      if (reach === undefined) return undefined;
      const top = reach.height + placementElevation(placement, objectModel(this.registry, placement.modelId));
      const grown = top / Math.tan(pitch) + reach.across;
      rect = rectUnion(rect, { x: origin.x + placement.x - grown, z: origin.z + placement.z - grown, width: 2 * grown, depth: 2 * grown });
      height = Math.max(height, top);
    }
    return { rect, height };
  }

  /** How far an object model reaches from its origin, measured the first time it is asked for once its prototype has loaded; `undefined` while it has not. */
  private modelReach(modelId: string): ModelReach | undefined {
    const known = this.modelReaches.get(modelId);
    if (known !== undefined) return known;
    const meshes = this.assets.prototypeMeshes(modelId);
    if (meshes === undefined) return undefined;
    const box = meshesBox(meshes);
    const reach = box.isEmpty()
      ? { height: 0, across: 0 }
      : {
          height: Math.max(box.max.y, 0),
          across: Math.hypot(Math.max(-box.min.x, box.max.x, 0), Math.max(-box.min.z, box.max.z, 0)),
        };
    this.modelReaches.set(modelId, reach);
    return reach;
  }

  /**
   * Builds the rest of every queued sector the view could show at the next render: its ground, a
   * prop's crown, a prop's shadow under the light as it stands, or the quest mark over a fixture's
   * top. It reads only what the scene holds as it ticks (the focus, the frustum's size, and the
   * light's direction), never a matrix three refreshes at render. Answers whether it built anything.
   */
  private buildInReach(): boolean {
    let built = false;
    const reach = this.viewReach();
    for (const drawn of this.sectors.values()) {
      if (drawn.extent === undefined || !this.unbuilt(drawn)) continue;
      const sectorReach = drawn.view.fixtures.length === 0 ? reach : reach + this.markReach();
      if (this.sunDirection.y > 0 && distanceToRect(this.focus, this.shadowed(drawn.extent)) > sectorReach) continue;
      this.buildRest(drawn);
      built = true;
    }
    return built;
  }

  /**
   * How far across the ground from the focus the view reaches. It is the distance to a screen corner
   * through the frustum as last framed and the camera's pitch, measured from where the camera's centre
   * meets the ground below a focus raised on a walk surface. The furthest the shake can carry the view
   * on the screen's two axes is added on top.
   */
  private viewReach(): number {
    const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
    const sine = Math.sin(pitch);
    return Math.hypot(this.camera.right, this.camera.top / sine) + Math.abs(this.focus.y) / Math.tan(pitch) + (MAX_SHAKE_METRES * Math.SQRT2) / sine;
  }

  /**
   * How much further than a fixture's top the view can show its quest mark, across the ground. It adds
   * up the gap under the mark as the camera's pitch shows a height, the mark's full length on the
   * screen (it faces the camera), and its half-width.
   */
  private markReach(): number {
    const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
    const { up, tall, across } = this.questMarkers.reach();
    return up / Math.tan(pitch) + tall / Math.sin(pitch) + across;
  }

  /** The rect round the extent's rect and a copy of it shifted away from the light by the shadow its highest top throws under the light as it stands. */
  private shadowed(extent: SectorExtent): Rect {
    const along = extent.height / this.sunDirection.y;
    const { x, z, width, depth } = extent.rect;
    return rectUnion(extent.rect, { x: x - this.sunDirection.x * along, z: z - this.sunDirection.z * along, width, depth });
  }

  /**
   * Builds and disposes sectors a step at a time, and at most one disposal a frame. The oldest
   * disposal, once it has waited `SECTOR_DISPOSAL_WAIT_FRAMES` past the frame its sector left in, goes
   * first, then the next placement of the queued sector nearest the focus, then the oldest disposal of
   * a sector that left before this frame. A step starts only while the frame's loading work since
   * `started` plus that step's worst case stays within `SECTOR_BUDGET_MS`. The frame's first step
   * always runs unless `buildInReach` built this frame, so the queue moves on without a second overrun.
   */
  private workSectors(started: number, builtInReach: boolean): void {
    let disposed = false;
    for (let first = !builtInReach; ; first = false) {
      const oldest: SectorDisposal | undefined = disposed ? undefined : this.disposals[0];
      const due: boolean = oldest !== undefined && this.ticks - oldest.leftIn >= SECTOR_DISPOSAL_WAIT_FRAMES;
      const step: SectorStep | undefined = due ? this.disposalStep() : this.nextSectorStep(!disposed);
      if (step === undefined || (!first && this.now() - started + SECTOR_STEP_MS[step.kind] > SECTOR_BUDGET_MS)) return;
      step.run();
      disposed ||= step.kind === 'dispose';
    }
  }

  /** The next placement of the queued sector nearest the focus, else, where `disposing`, the oldest disposal of a sector that left before this frame. */
  private nextSectorStep(disposing: boolean): SectorStep | undefined {
    let nearest: DrawnSector | undefined;
    for (const drawn of this.sectors.values()) {
      if (!this.unbuilt(drawn)) continue;
      if (nearest === undefined || this.distanceToSector(drawn.view.name) < this.distanceToSector(nearest.view.name)) nearest = drawn;
    }
    if (nearest !== undefined) {
      const drawn = nearest;
      return { kind: 'build', run: () => this.buildStep(drawn) };
    }
    const oldest = this.disposals[0];
    return !disposing || oldest === undefined || oldest.leftIn >= this.ticks ? undefined : this.disposalStep();
  }

  /** The step that takes the oldest disposal off the queue and disposes its sector. */
  private disposalStep(): SectorStep {
    return { kind: 'dispose', run: () => this.disposeLeft(this.disposals.shift()!) };
  }

  /**
   * A placement stands at its record's position and yaw; the model's own origin is its
   * ground-footprint centre. In a room, a model that carries a flame hangs its halo where the flame
   * burns. Outdoors it stands unlit.
   */
  private buildPlacement(placement: Placement, kind: SectorView['kind'], shadowLayer: number): PlacedModel {
    const rule = objectModel(this.registry, placement.modelId);
    const model = this.assets.object(placement.modelId);
    const node = new THREE.Object3D();
    node.add(model ?? placementPlaceholder(placeholderFootprint(rule)));
    enableShadows(node, shadowLayer);
    node.position.set(placement.x, placementElevation(placement, rule), placement.z);
    node.rotation.y = THREE.MathUtils.degToRad(placement.yaw);
    const light = kind === 'interior' ? rule?.light : undefined;
    if (light === undefined) return { node, placement, isPlaceholder: model === undefined, emitter: undefined };
    this.haloMaterial ??= new THREE.SpriteMaterial({ map: flameHaloTexture(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const halo = new THREE.Sprite(this.haloMaterial);
    halo.position.set(light.x, light.y, light.z);
    halo.scale.setScalar(PROP_LIGHT_PRESETS[light.kind].halo);
    node.add(halo);
    return { node, placement, isPlaceholder: model === undefined, emitter: { kind: light.kind, halo, phase: 0 } };
  }

  /**
   * Post-prewarm pass: swaps every placeholder for the now-cached model in place, so an arrival
   * that wins the race against prewarm self-heals instead of leaving permanent grey boxes.
   */
  private refreshResolvedModels(): void {
    for (const sector of this.sectors.values()) {
      for (const [index, placed] of sector.placements.entries()) {
        if (!placed.isPlaceholder) continue;
        const model = this.assets.object(placed.placement.modelId);
        if (model === undefined) continue;
        // The placeholder owns its `BoxGeometry`, so it is disposed rather than just unparented. The halo stays.
        for (const child of [...placed.node.children]) if (child !== placed.emitter?.halo) disposeSubtree(child);
        placed.node.add(model);
        enableShadows(model, staticShadowLayer(index));
        placed.isPlaceholder = false;
        this.sun.markDirty();
      }
    }
    this.loot.refreshModels();
    // A sector whose scatter waited for its models is placed over the next frames, from the same fields.
    for (const name of this.grounds.keys()) this.scatterDue.add(name);
    for (const [id, state] of this.entityStates) {
      if (!state.isPlaceholder) continue;
      this.resolveEntityModel(state);
      this.refreshPortraitLayers(id, state);
    }
  }

  private configureDoorSpill(): void {
    this.doorSpill.castShadow = true;
    this.doorSpill.shadow.mapSize.set(DOOR_SPILL.shadowMapSize, DOOR_SPILL.shadowMapSize);
    this.doorSpill.shadow.normalBias = DOOR_SPILL.normalBias;
    // Drawn once even where it stays dark. three.js binds a casting light's shadow map to every lit
    // material. For a map never drawn it binds a stand-in that spot shadows cannot compare against,
    // so a scene that opens outdoors would draw nothing lit.
    this.doorSpill.shadow.needsUpdate = true;
  }

  /**
   * Gives the pool to the flames of the space on screen, and aims the door's light through the
   * first of its doors that opens to the outdoors and resolves. Outdoors, or in a room with no such
   * door, the door's light stays dark, and its shadow map is not drawn: three.js draws one for every
   * light that casts, whatever its intensity, unless told not to.
   */
  private lightDrawnSpace(): void {
    const drawn = [...this.sectors.values()];
    this.litEmitters = drawn.flatMap((sector) => sector.placements.flatMap((placed) => placed.emitter ?? [])).slice(0, PROP_LIGHT_POOL_SIZE);
    const door = this.spillDoor(drawn);
    this.litDoor = door !== undefined;
    this.doorSpill.shadow.autoUpdate = this.litDoor;
    if (door !== undefined) {
      // The door's facing is the heading an arriving body faces: into the room.
      const inward = headingRadians(door.facing);
      const along = { x: Math.sin(inward), z: Math.cos(inward) };
      this.doorSpill.position.set(door.doorway.x - along.x * DOOR_SPILL.outside, DOOR_SPILL.height, door.doorway.z - along.z * DOOR_SPILL.outside);
      this.doorSpill.target.position.set(door.doorway.x + along.x * DOOR_SPILL.reach, 0, door.doorway.z + along.z * DOOR_SPILL.reach);
    }
    this.updatePropLights();
  }

  private spillDoor(drawn: readonly DrawnSector[]): ResolvedDoor | undefined {
    for (const { view, doors, outdoorDoorIds } of drawn) {
      if (view.kind !== 'interior') continue;
      const door = doors.find((candidate) => outdoorDoorIds.includes(candidate.id));
      if (door !== undefined) return door.resolved;
    }
    return undefined;
  }

  /** Each lit flame's pool stands where its halo is drawn, so a moved lamp takes its light along, and both flicker together. */
  private updatePropLights(): void {
    this.propLights.forEach((light, index) => {
      const emitter = this.litEmitters[index];
      if (emitter === undefined) {
        light.intensity = 0;
        return;
      }
      const preset = PROP_LIGHT_PRESETS[emitter.kind];
      const flicker = this.reducedMotion ? 1 : flameFlicker(this.sceneClock, emitter.phase);
      emitter.halo.getWorldPosition(light.position);
      light.intensity = preset.intensity * flicker;
      emitter.halo.scale.setScalar(preset.halo * flicker);
    });
  }

  /**
   * Carries the sun's shadow volume with the camera focus, in whole re-centring steps, and asks for
   * the snapshots either side of the world time, lit as far as it stands between them. A clock that
   * outruns the captures has the sun follow it instead (`outrunsSnapshots`).
   */
  private repositionSun(): void {
    const atMs = this.wallNow();
    const worldSeconds = this.worldSeconds(atMs);
    this.sunReading = { worldSeconds, atMs };
    const drawn = this.drawnSunReading;
    if (drawn !== undefined && outrunsSnapshots(Math.abs(worldSeconds - drawn.worldSeconds), (atMs - drawn.atMs) / 1000)) {
      this.sun.follow(this.sunDirection, snapshotCentre(this.focus, this.shadowCentre), this.sunIntensity, this.sunColor);
      return;
    }
    const { earlier, later, fade } = snapshotTimes(worldSeconds);
    this.sun.want(
      this.sunAt(earlier, this.earlierSun),
      this.sunAt(later, this.laterSun),
      snapshotCentre(this.focus, this.shadowCentre),
      fade,
      this.sunIntensity,
      this.sunColor,
    );
  }

  /** Where the sun stands at a world time. */
  private sunAt(worldSeconds: number, out: THREE.Vector3): THREE.Vector3 {
    const { direction } = sunState(hourOfDay(worldSeconds), this.litBrightness);
    return out.set(direction.x, direction.y, direction.z);
  }

  /** The world time at `atMs`, by default now; noon on a scene with no clock. */
  private worldSeconds(atMs = this.wallNow()): number {
    return this.clock === undefined ? NOON_WORLD_SECONDS : worldSecondsAt(this.clock, atMs);
  }

  /**
   * Captures what the sun's snapshots have due, if anything: half of one, or every one whole after a
   * change no frame may show. Run before each render of the world.
   */
  drawSunSnapshots(renderer: THREE.WebGLRenderer): void {
    this.sun.capture(renderer, this.scene);
    this.drawnSunReading = this.sunReading;
  }

  /**
   * The static casters changed where no build or disposal saw it, as in an editor drag, so the sun
   * captures them again. `atOnce` captures both snapshots whole before the next frame, for a change no
   * frame may show half done, as the editor opening a document.
   */
  markStaticShadowsDirty(atOnce = false): void {
    this.sun.markDirty(atOnce);
  }

  /** Lights the scene for the world clock as it stands now. */
  private relight(): void {
    const hour = hourOfDay(this.worldSeconds());
    const state = sunState(hour, this.litBrightness);
    this.sunDirection.set(state.direction.x, state.direction.y, state.direction.z);
    this.sunIntensity = state.sunIntensity;
    this.sunColor.setRGB(state.sunColor.r, state.sunColor.g, state.sunColor.b);
    this.repositionSun();
    this.fill.intensity = state.hemisphereIntensity;
    this.fill.color.setRGB(state.skyColor.r, state.skyColor.g, state.skyColor.b);
    this.fill.groundColor.setRGB(state.groundColor.r, state.groundColor.g, state.groundColor.b);
    const door = doorLightState(hour);
    this.doorSpill.intensity = this.litDoor ? door.intensity : 0;
    this.doorSpill.color.setRGB(door.color.r, door.color.g, door.color.b);
    (this.scene.background as THREE.Color).setRGB(state.backdropColor.r, state.backdropColor.g, state.backdropColor.b);
  }

  private focusCamera(focus: THREE.Vector3): void {
    this.focus.copy(focus);
    const position = cameraPosition({ x: focus.x, y: focus.y, z: focus.z });
    this.camera.position.set(position.x, position.y, position.z);
    this.camera.lookAt(focus);
    this.camera.position.add(this.shake);
    this.repositionSun();
  }

  /**
   * Re-anchors the sun's shadow volume on a ground point and leaves the camera alone, for a
   * consumer that frames the camera itself and places no player for the scene to follow.
   */
  anchorSunShadow(point: Point): void {
    this.focus.set(point.x, 0, point.z);
    this.repositionSun();
  }

  /** The drawn node of a placement, so a live drag can move and turn the real mesh. */
  placementNode(sectorName: string, placementId: string): THREE.Object3D | undefined {
    return this.sectors.get(sectorName)?.placements.find((placed) => placed.placement.id === placementId)?.node;
  }

  /** Has a portrait of the HUD show the body of `entityId`, or nothing. */
  setPortraitSubject(slot: PortraitSlot, entityId: string | undefined): void {
    const previous = this.portraitSubjects[slot];
    if (previous === entityId) return;
    this.portraitSubjects[slot] = entityId;
    const layer = PORTRAIT_LAYERS[slot];
    const left = previous === undefined ? undefined : this.entityStates.get(previous);
    if (left !== undefined) setPortraitLayer(left.modelHolder, layer, false);
    const next = entityId === undefined ? undefined : this.entityStates.get(entityId);
    if (next !== undefined) setPortraitLayer(next.modelHolder, layer, true);
  }

  /**
   * Draws each portrait in its place on the canvas, after the world, the Character window's body
   * turned `bodyTurn` radians round from its usual view. The hemisphere fill is lifted to a floor for
   * them alone, a uniform and not a light, so a body in a dim room still reads.
   */
  drawPortraits(renderer: PortraitRenderer, views: readonly Omit<PortraitShot, 'framing'>[], bodyTurn = 0): void {
    if (views.length === 0) return;
    this.portraitPass ??= new PortraitPass();
    const shots = views.map((view) => {
      const subject = this.portraitSubjectOf(this.portraitSubjects[view.slot]);
      const framing = subject === undefined ? undefined : view.slot === 'body' ? bodyFraming(subject, bodyTurn) : portraitFraming(subject);
      return { ...view, framing };
    });
    const fill = this.fill.intensity;
    this.fill.intensity = Math.max(fill, PORTRAIT.fillFloor);
    this.portraitPass.draw(renderer, this.scene, shots);
    this.fill.intensity = fill;
  }

  private portraitSubjectOf(entityId: string | undefined): PortraitSubject | undefined {
    const state = entityId === undefined ? undefined : this.entityStates.get(entityId);
    if (state === undefined) return undefined;
    const feet = state.node.position;
    const height = state.headHeight + this.headRise(state);
    const bone = state.headBone;
    // A dreamer's frame circle shows their head alone, from its bone to the top of what it wears, along the way the
    // head points as it is posed now, so a head lying on the ground is framed as one held up.
    if (state.people !== undefined && bone !== undefined && height > state.headBoneRest) {
      const headSpan = height - state.headBoneRest;
      bone.updateWorldMatrix(true, false);
      const headUp = state.headBoneUp.clone().transformDirection(bone.matrixWorld);
      const head = bone.getWorldPosition(new THREE.Vector3()).addScaledVector(headUp, headSpan);
      return { head, feet, height, yaw: state.currentYaw, headSpan, headUp };
    }
    const head = this.headPoint(state);
    // Centred on the head as the model carries it, which need not stand over the feet.
    if (bone !== undefined) {
      const point = bone.getWorldPosition(new THREE.Vector3());
      head.set(point.x, head.y, point.z);
    }
    return { head, feet, height, yaw: state.currentYaw };
  }

  /** A model put in afresh carries the layers of the portraits that show its entity. */
  private refreshPortraitLayers(entityId: string, state: EntityRenderState): void {
    for (const slot of PORTRAIT_SLOTS) setPortraitLayer(state.modelHolder, PORTRAIT_LAYERS[slot], this.portraitSubjects[slot] === entityId);
  }

  /** Test seam: the scale the camera is currently framed at. */
  _cameraScale(): number {
    return clampedScale(this.camera.top);
  }

  /** Test seam: how many placements still render placeholders. */
  _placeholderObjectCount(): number {
    let count = 0;
    for (const sector of this.sectors.values()) count += sector.placements.filter((placed) => placed.isPlaceholder).length;
    return count;
  }

  /** Test seam: the pose last selected for an entity. */
  _poseFor(entityId: string): AnimationPose | undefined {
    return this.entityStates.get(entityId)?.pose;
  }

  /** Test seam: an entity node's world position, so the eased height is observable. */
  _positionFor(entityId: string): { x: number; y: number; z: number } | undefined {
    const node = this.entityStates.get(entityId)?.node;
    if (node === undefined) return undefined;
    return { x: node.position.x, y: node.position.y, z: node.position.z };
  }

  /** Test seam: the model holder's slewed yaw, which the overlays must never inherit. */
  _yawFor(entityId: string): number | undefined {
    return this.entityStates.get(entityId)?.modelHolder.rotation.y;
  }

  /**
   * Test seam: the entity node's own yaw, which must stay identity.
   *
   * The counterpart to `_yawFor`, and separate from it on purpose — the plaque and the miss mark
   * hang off this node, so a facing yaw reaching it tilts them with the character. Reading
   * the holder cannot see that: both would turn together and the holder's value would look right.
   */
  _nodeYawFor(entityId: string): number | undefined {
    return this.entityStates.get(entityId)?.node.rotation.y;
  }

  /** Where the middle of an entity's body is drawn, in normalized device coordinates: the point `entityAt` picks it at. */
  _viewportPointFor(entityId: string): { x: number; y: number } | undefined {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const point = this.headPoint(state).add(state.node.position).multiplyScalar(0.5).project(this.camera);
    return { x: point.x, y: point.y };
  }

  /**
   * Where the middle of a drop's name or of its model is drawn, in normalized device coordinates: a
   * point `pressTargetAt` picks it at, unless a body covers its model.
   */
  _viewportPointOfLoot(lootId: string, part: 'label' | 'model'): { x: number; y: number } | undefined {
    this.camera.updateMatrixWorld();
    const point = this.loot.pointOf(lootId, part)?.project(this.camera);
    return point === undefined ? undefined : { x: point.x, y: point.y };
  }

  /**
   * Where a fixture's model is drawn, in normalized device coordinates: a point up the middle of its
   * bounds, as drawn, that `fixtureAt` picks it at. `undefined` for a fixture not drawn, or one that
   * `fixtureAt` picks at none of the heights `FIXTURE_POINT_SHARES` tries.
   */
  _viewportPointOfFixture(carrierId: string): { x: number; y: number } | undefined {
    const fixture = this.drawnFixtures().find((candidate) => candidate.carrierId === carrierId);
    if (fixture === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const bounds = this.fixtureBounds.setFromObject(fixture.node);
    const centre = bounds.getCenter(new THREE.Vector3());
    for (const share of FIXTURE_POINT_SHARES) {
      const point = new THREE.Vector3(centre.x, THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, share), centre.z).project(this.camera);
      if (this.fixtureAt(point.x, point.y) === carrierId) return { x: point.x, y: point.y };
    }
    return undefined;
  }

  /**
   * Where a door's press region is drawn, in normalized device coordinates: the first point tried at
   * which `pressTargetAt` picks the door. The points tried are the middle of the part of the region on
   * screen, then a grid of `DOOR_POINT_GRID` points a side over that part, nearest the middle first.
   * That part is the outline of the region's corners as drawn, cut to the viewport less
   * `DOOR_POINT_INSET`.
   * `undefined` for a door not drawn, one wholly off screen, or one covered at every point tried.
   */
  _viewportPointOfDoor(sector: string, doorId: string): ScreenPoint | undefined {
    const door = this.drawnDoor(sector, doorId);
    if (door === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const region = this.doorRegion(door, this.camera.getWorldDirection(new THREE.Vector3()).negate());
    const corners = [region.min.x, region.max.x].flatMap((x) =>
      [region.min.y, region.max.y].flatMap((y) =>
        [region.min.z, region.max.z].map((z) => {
          const at = modelToWorld(door.transform, { x, z });
          const point = new THREE.Vector3(at.x, y, at.z).project(this.camera);
          return { x: point.x, y: point.y };
        }),
      ),
    );
    const shown = clippedToSquare(convexHull(corners), 1 - DOOR_POINT_INSET);
    if (shown.length === 0) return undefined;
    const xs = shown.map((point) => point.x);
    const ys = shown.map((point) => point.y);
    const middle = { x: xs.reduce((sum, x) => sum + x) / xs.length, y: ys.reduce((sum, y) => sum + y) / ys.length };
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const { lerp } = THREE.MathUtils;
    const shares = Array.from({ length: DOOR_POINT_GRID }, (_, index) => index / (DOOR_POINT_GRID - 1));
    const grid = shares
      .flatMap((across) => shares.map((up) => ({ x: lerp(left, right, across), y: lerp(bottom, top, up) })))
      .filter((point) => withinConvex(shown, point))
      .sort((a, b) => Math.hypot(a.x - middle.x, a.y - middle.y) - Math.hypot(b.x - middle.x, b.y - middle.y));
    return [middle, ...grid].find((point) => {
      const picked = this.pressTargetAt(point.x, point.y);
      return picked?.kind === 'door' && picked.sector === sector && picked.doorId === doorId;
    });
  }

  /** A door of a drawn sector, resolved, by its sector and id. */
  private drawnDoor(sector: string, doorId: string): ResolvedDoor | undefined {
    return this.sectors.get(sector)?.doors.find((candidate) => candidate.id === doorId)?.resolved;
  }

  /** The top of the doorway at `doorway`, `DOORWAY_TOP_HEIGHT` over its own ground. */
  private doorwayTop(doorway: Point): THREE.Vector3 {
    return new THREE.Vector3(doorway.x, this.groundHeight(doorway) + DOORWAY_TOP_HEIGHT, doorway.z);
  }

  /** Where a point of the space is drawn, on the ground a body there stands on, in normalized device coordinates. `groundPointAt` at that point picks it again. `undefined` before a space is entered. */
  _viewportPointOfGround(position: Point): { x: number; y: number } | undefined {
    if (this.ground === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const point = new THREE.Vector3(position.x, this.groundHeight(position), position.z).project(this.camera);
    return { x: point.x, y: point.y };
  }
}

/**
 * Where a ray falling from the camera first meets the floor or the top of a walk surface inside its
 * rect. It falls as it goes, so the highest hit is the one nearest the camera. A model is tested
 * only when the ray passes within its reach between its highest surface and the floor.
 */
function groundHit(collision: SpaceCollision, ray: THREE.Ray): { x: number; z: number; height: number } {
  let hit = { ...pointOnRayAt(ray, 0), height: 0 };
  for (const model of collision.models) {
    if (model.walkSurfaces.length === 0) continue;
    const top = Math.max(...model.walkSurfaces.map((surface) => surface.height));
    if (distance(model.transform, closestOnSegment(model.transform, { a: pointOnRayAt(ray, top), b: pointOnRayAt(ray, 0) })) > model.reach + EDGE_TOLERANCE)
      continue;
    for (const surface of model.walkSurfaces) {
      if (surface.height <= hit.height) continue;
      const point = pointOnRayAt(ray, surface.height);
      if (rectContains(surface, worldToModel(model.transform, point), EDGE_TOLERANCE)) hit = { ...point, height: surface.height };
    }
  }
  return hit;
}

/** Where a ray falling from the camera crosses the level plane at `height`. */
function pointOnRayAt(ray: THREE.Ray, height: number): Point {
  const along = (height - ray.origin.y) / ray.direction.y;
  return { x: ray.origin.x + ray.direction.x * along, z: ray.origin.z + ray.direction.z * along };
}

/** How far `b` turns left of the line from `origin` through `a`: positive to the left, negative to the right, 0 on it. */
function turn(origin: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number {
  return (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
}

/** The smallest convex outline round the points, its corners counter-clockwise. */
function convexHull(points: readonly ScreenPoint[]): ScreenPoint[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const chain = (ordered: readonly ScreenPoint[]): ScreenPoint[] => {
    const kept: ScreenPoint[] = [];
    for (const point of ordered) {
      while (kept.length >= 2 && turn(kept[kept.length - 2]!, kept[kept.length - 1]!, point) <= 0) kept.pop();
      kept.push(point);
    }
    return kept.slice(0, -1);
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

/** The part of a convex outline within `edge` of the origin on both axes, empty where none is. */
function clippedToSquare(outline: readonly ScreenPoint[], edge: number): ScreenPoint[] {
  const sides = [
    (point: ScreenPoint) => edge + point.x,
    (point: ScreenPoint) => edge - point.x,
    (point: ScreenPoint) => edge + point.y,
    (point: ScreenPoint) => edge - point.y,
  ];
  return sides.reduce<ScreenPoint[]>(
    (kept, inside) =>
      kept.flatMap((point, index) => {
        const next = kept[(index + 1) % kept.length]!;
        const [here, there] = [inside(point), inside(next)];
        const share = here / (here - there);
        const crossing = here * there < 0 ? [{ x: point.x + (next.x - point.x) * share, y: point.y + (next.y - point.y) * share }] : [];
        return here >= 0 ? [point, ...crossing] : crossing;
      }),
    [...outline],
  );
}

/** Whether a point lies inside a convex outline whose corners run counter-clockwise, or on its edge. */
function withinConvex(outline: readonly ScreenPoint[], point: ScreenPoint): boolean {
  return outline.every((corner, index) => turn(corner, outline[(index + 1) % outline.length]!, point) >= 0);
}

/**
 * How far along a ray, its direction of unit length, it enters the capsule of `radius` round the
 * segment from `a` to `b`: 0 from inside it, `undefined` where it passes it by. The capsule is the
 * balls round its two ends and the side between them, so the ray enters it where it enters the
 * first of the three.
 */
function capsuleEntry(ray: THREE.Ray, a: THREE.Vector3, b: THREE.Vector3, radius: number): number | undefined {
  const axis = new THREE.Vector3().subVectors(b, a);
  const length = axis.length();
  const fromA = new THREE.Vector3().subVectors(ray.origin, a);
  const ahead = ray.direction.dot(fromA);
  const offsetSq = fromA.lengthSq();
  let entry = enteringBall(ahead, offsetSq, radius);
  if (length > 0) {
    axis.divideScalar(length);
    const along = ray.direction.dot(axis);
    const at = fromA.dot(axis);
    entry = Math.min(
      entry,
      enteringBall(ahead - length * along, offsetSq - 2 * length * at + length * length, radius),
      enteringSide(ahead, offsetSq, along, at, length, radius),
    );
  }
  return entry === Number.POSITIVE_INFINITY ? undefined : entry;
}

/** Where a ray enters a ball of `radius`: `ahead` is the ray's direction dotted with its origin's offset from the centre, and `offsetSq` that offset squared. */
function enteringBall(ahead: number, offsetSq: number, radius: number): number {
  const root = ahead * ahead - offsetSq + radius * radius;
  return root < 0 ? Number.POSITIVE_INFINITY : entering(-ahead - Math.sqrt(root), -ahead + Math.sqrt(root));
}

/**
 * Where a ray enters the side of a capsule: the stretch of it inside the endless cylinder round
 * the axis, cut to where it runs between the planes across the axis at its ends. `along` is how far
 * the ray runs along the axis per unit, and `at` how far along the axis its origin lies from the
 * first end. `ahead` and `offsetSq` are what `enteringBall` takes for the ball at that end. Across
 * the axis, then, the ray runs `1 − along²` per unit squared, starting `offsetSq − at²` off it
 * squared. A ray along the axis meets no side, and enters the ball at the end it comes in by.
 */
function enteringSide(ahead: number, offsetSq: number, along: number, at: number, length: number, radius: number): number {
  const across = 1 - along * along;
  const acrossAhead = ahead - along * at;
  const acrossOffsetSq = offsetSq - at * at - radius * radius;
  const root = acrossAhead * acrossAhead - across * acrossOffsetSq;
  if (across <= 0 || root < 0) return Number.POSITIVE_INFINITY;
  const inside = (-acrossAhead - Math.sqrt(root)) / across;
  const outside = (-acrossAhead + Math.sqrt(root)) / across;
  if (along === 0) return at < 0 || at > length ? Number.POSITIVE_INFINITY : entering(inside, outside);
  const [start, end] = [-at / along, (length - at) / along];
  return entering(Math.max(inside, Math.min(start, end)), Math.min(outside, Math.max(start, end)));
}

/** Where a ray enters a shape it is inside of from `inside` to `outside` along it, 0 from inside it, and endless where that lies wholly behind it or nowhere. */
function entering(inside: number, outside: number): number {
  const from = Math.max(inside, 0);
  return from <= outside ? from : Number.POSITIVE_INFINITY;
}

function entityPlaceholder(radius: number): THREE.Object3D {
  const box = new THREE.Mesh(new THREE.BoxGeometry(2 * radius, CHARACTER_SCALE, radius), PLACEHOLDER_MATERIAL);
  // Own geometry, shared material — disposing `PLACEHOLDER_MATERIAL` would blank every other one.
  markOwned(box, { geometry: true, material: false });
  box.position.y = CHARACTER_SCALE / 2;
  return box;
}

function placementPlaceholder(footprint: Size): THREE.Object3D {
  const box = new THREE.Mesh(new THREE.BoxGeometry(footprint.width, PLACEHOLDER_HEIGHT, footprint.depth), PLACEHOLDER_MATERIAL);
  markOwned(box, { geometry: true, material: false });
  box.position.y = PLACEHOLDER_HEIGHT / 2;
  return box;
}

/**
 * Fixed screen-aligned orientation for overlay quads: the camera's **own** orientation.
 *
 * Constant because the rig is locked — only the camera's position follows the player. Rebuilding it
 * from `pitchDegrees`/`yawDegrees` as Euler angles instead looks right and is not: those describe
 * the rig's offset direction, not the look rotation, and a quad carrying them sits at a residual
 * yaw that foreshortens its width. The artwork then reads as squeezed, which looks like a
 * texture-mapping fault and is a rotation bug.
 */
const OVERLAY_ORIENTATION = (() => {
  const eye = cameraPosition({ x: 0, y: 0, z: 0 });
  // `Matrix4.lookAt` uses the camera convention (-Z forward). A `PlaneGeometry` faces +Z, so the
  // camera's rotation turns the plane's front back toward the eye.
  const matrix = new THREE.Matrix4().lookAt(new THREE.Vector3(eye.x, eye.y, eye.z), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
  return new THREE.Quaternion().setFromRotationMatrix(matrix);
})();
/** How much of a speech bubble's opacity is left at the far end of the band, where speech crumbles away. */
const FAINTEST_BUBBLE_OPACITY = 0.15;
/** How long a bubble takes to glide most of the way to a new spot. */
const BUBBLE_GLIDE_SECONDS = 0.07;
/** How much of a figure's standing height its head takes up. */
const HEAD_SHARE = 0.4;
/** Plaque draw orders, a later one drawn over an earlier; the bands below full health take one each from `hurt` up, the least hurt first. */
const PLAQUE_ORDER = { rest: 1, own: 2, hurt: 3, target: 8 } as const;
/** How high a doorway stands as drawn, over its own ground. */
const DOORWAY_TOP_HEIGHT = 2.2;
/** How far past each side of a doorway a press still picks the door. */
const DOOR_PICK_WIDEN = 0.6;
/**
 * How high a room's full walls stand (`WALL_HEIGHT` in somnio-assets' `Pipeline/build_room_walls.py`),
 * so a bubble past any of its walls, the low front ones too, clears the top.
 */
const ROOM_WALL_HEIGHT = 1.728;
/**
 * The cone the light through a room's door falls in: shadowed, and narrow enough to make a wedge
 * through the gap rather than a wash over the low walls. It shines from `outside` metres beyond the
 * doorway and `height` up, at the floor `reach` metres inside. It shares the sun's `normalBias`, so
 * the walls it grazes do not self-shadow into stripes either.
 */
const DOOR_SPILL = {
  distance: 7,
  angle: 0.42,
  penumbra: 0.75,
  decay: 1.2,
  shadowMapSize: 1024,
  normalBias: SUN_SHADOW.normalBias,
  outside: 2.4,
  height: 2.6,
  reach: 1.6,
} as const;
/** The gap on screen, in metres, between a room's wall and a bubble past it. */
const BEYOND_WALL_GAP = 0.3;
const RING_SEGMENTS = 48;
const RING_OPACITY = 0.9;
/** The selection ring's inner radius in body radii, inside a raise's ring. */
const SELECTION_RING_RADII = RAISE_RING_RADII * 0.7;
/** A friendly green, bluer than the plaque of a grazed body beside it. */
const SELECTION_RING_COLOR = 0x8ef0b0;
/** The target's ring while slot 1 acts on it: a deeper gold than the raise ring, which lies further out. */
const ACTING_RING_COLOR = darker(RAISE_COLOR, 0.18);
/**
 * The locked target's reticle's four ticks, which point in at the ring from outside it: how far out
 * they reach past its outer edge, and how wide their base is, in metres.
 */
const LOCK_TICK_LENGTH = 0.2;
const LOCK_TICK_WIDTH = 0.14;
/** The share of a ring's opacity a queued nightmare's faint ring and the queue's trail show at. */
const QUEUE_RING_OPACITY_SHARE = 0.4;
/** How far apart the dots of the queue's trail lie, each one's radius, and how far past a mark's outer edge their centres stop, in metres. */
const TRAIL_DOT_SPACING = 0.3;
const TRAIL_DOT_RADIUS = 0.05;
const TRAIL_CLEARANCE = 0.12;
/** How many dots the trail's buffer holds at first; it grows when a frame needs more. */
const TRAIL_DOT_CAPACITY = 64;
/** A dot's flat octagon as a fan of six triangles, by corner in the ground plane. */
const TRAIL_DOT_CORNERS = [1, 2, 3, 4, 5, 6]
  .flatMap((corner) => [0, corner, corner + 1])
  .map((corner) => {
    const angle = (corner * Math.PI) / 4;
    return { x: Math.cos(angle) * TRAIL_DOT_RADIUS, z: Math.sin(angle) * TRAIL_DOT_RADIUS };
  });
/** The inner radius of the ring a press on the ground drops, in metres. */
const PRESS_MARKER_RADIUS = 0.22;
/** How long it takes to drop onto the ground, and to rise off it again. */
const PRESS_MARKER_SECONDS = 0.15;
/** How far above the ground it drops from, and rises to. */
const PRESS_MARKER_DROP_METRES = 0.5;
/** The least radius of the capsule an entity is picked by under a finger, which need not land on the body itself. */
const COARSE_PICK_METRES = 0.6;
/** The longest a thrower winds up before the item leaves the hand: their throw starts part-way in, so a drop asked for flies soon. */
const THROW_WINDUP_SECONDS = 0.25;
/** How high over the ground a dreamer's throw leaves from where no hand of theirs is drawn: about a hand's height. */
const THROWN_FROM_HEIGHT = 0.4;
/** How high over the ground a nightmare's drops burst out of it: about a Ghost's chest, its head standing 0.8 m. */
const BURST_FROM_HEIGHT = 0.55;
/** Advance past the point where the below-the-feet quad clears the floor plane. */
const PLAQUE_FLOOR_CLEARANCE = 0.15;

/**
 * `userData` keys marking which GPU resources a mesh allocated itself, and may therefore dispose.
 *
 * Two flags rather than one because ownership genuinely differs: the placeholders allocate their own
 * `BoxGeometry` but share the module-level `PLACEHOLDER_MATERIAL`, so disposing their material would
 * blank every other placeholder in the scene.
 */
const OWNS_GEOMETRY = 'somnioOwnsGeometry';
const OWNS_MATERIAL = 'somnioOwnsMaterial';
/** On a material's `userData`: textures it binds as uniforms rather than as its `map`, which it owns. */
const OWNED_TEXTURES = 'somnioOwnedTextures';

/** Marks a mesh's allocations as this file's to release. */
function markOwned(mesh: THREE.Mesh, options: { geometry: boolean; material: boolean }): void {
  mesh.userData[OWNS_GEOMETRY] = options.geometry;
  mesh.userData[OWNS_MATERIAL] = options.material;
}

/**
 * Releases the GPU resources a detached subtree owned, then detaches it.
 *
 * `removeFromParent()` alone drops the reference but leaves the geometry, material, and texture in
 * `WebGLRenderer`'s internal maps, so every door and every plaque rebuilt would accumulate VRAM
 * until the context is lost — the world going black with nothing the player can act on. Three.js
 * documents disposal as the caller's job for exactly this reason.
 *
 * A model clone's `geometry` and `material` are skipped, because `SkeletonUtils.clone` shares both
 * with the cached prototype and disposing a clone's would break every other clone *and* the cache
 * entry. Its **skeleton** is the exception, and the reason this traversal cannot key on the ownership
 * flags alone: `SkeletonUtils.clone` assigns `sourceMesh.skeleton.clone()`, so every clone gets its
 * own `Skeleton`, and `WebGLRenderer` lazily allocates a per-`Skeleton` bone `DataTexture` on first
 * render. Nothing in three.js reclaims it — there is no `FinalizationRegistry`, so collecting the JS
 * wrapper leaves the GL texture allocated, and `Skeleton.dispose()` is the only release path. A clone
 * therefore owns exactly one GPU resource while carrying neither flag.
 *
 * This is the detach-and-dispose entry point on purpose. A bare `removeFromParent()` on a flagged
 * mesh puts it beyond the reach of any later cleanup, so the flags stop meaning anything. A sector
 * left in play (`WorldScene.removeSector`) is detached at once, but it stays within reach on the
 * disposal queue until its step disposes it here.
 */
function disposeSubtree(root: THREE.Object3D | undefined): void {
  if (root === undefined) return;
  root.traverse((object) => {
    const skinned = object as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) skinned.skeleton?.dispose();
    // Frees the instance matrix and colour buffers, which belong to the mesh and not to its geometry.
    if ((object as THREE.InstancedMesh).isInstancedMesh) (object as THREE.InstancedMesh).dispose();
    const mesh = object as THREE.Mesh;
    if (mesh.userData[OWNS_GEOMETRY] === true) mesh.geometry.dispose();
    if (mesh.userData[OWNS_MATERIAL] !== true) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      // Safe to take the map with the material because every owned material's map is a texture this
      // file minted: each overlay rasterizes a fresh `CanvasTexture`.
      (material as THREE.MeshBasicMaterial).map?.dispose();
      for (const texture of (material.userData[OWNED_TEXTURES] as THREE.Texture[] | undefined) ?? []) texture.dispose();
      material.dispose();
    }
  });
  root.removeFromParent();
}

/** A flat quad drawing overlay art: its canvas texture on a plane as large as the art. */
type OverlayPlate = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

/**
 * Overlay quad with a **fixed** screen-aligned orientation rather than a billboard.
 *
 * A billboard aims each quad at the camera *point*, which under an orthographic projection
 * leaves off-centre entities visibly tilted — the camera rig is locked, so a constant
 * orientation is both correct and cheaper.
 *
 * Returns the container and the plate separately so the caller can position the plate inside the
 * screen-aligned frame, where +Y is camera-up and +Z is toward the camera.
 */
function overlayQuad(art: RasterArt): { container: THREE.Object3D; plate: OverlayPlate; size: THREE.Vector2 } {
  const container = new THREE.Object3D();
  container.quaternion.copy(OVERLAY_ORIENTATION);
  const { texture, width, height } = overlayTexture(art);
  const size = new THREE.Vector2(width, height);
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(width, height), overlayMaterial(texture));
  // Every overlay quad allocates its own canvas texture, material, and geometry.
  markOwned(plate, { geometry: true, material: true });
  container.add(plate);
  return { container, plate, size };
}

/**
 * Name plaque hanging just below the feet anchor.
 *
 * Hanging at negative Y alone would dip the quad below the floor plane, which always occludes
 * below-ground content under the downward 3/4 camera. The toward-camera Z advance compensates —
 * invisible under the orthographic projection, but it lifts the quad's world height above the
 * floor and draws it in front of the entity.
 */
function namePlaqueQuad(name: string, background: string, bold: boolean, ink: string): { container: THREE.Object3D; plate: THREE.Mesh } {
  const { container, plate, size } = overlayQuad(renderNamePlaque(name, background, bold, ink));
  const drop = size.y + PLAQUE_FEET_GAP;
  const pitch = (ORTHO_RIG.pitchDegrees * Math.PI) / 180;
  plate.position.set(0, -(size.y / 2 + PLAQUE_FEET_GAP), drop / Math.tan(pitch) + PLAQUE_FLOOR_CLEARANCE);
  return { container, plate };
}

/** The colour with its lightness lowered by `by`, its hue and saturation kept. */
function darker(color: number, by: number): number {
  const hsl = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l - by, THREE.SRGBColorSpace).getHex();
}

/** What a ground ring draws with, which the queue's trail draws with too, so both share one program. */
function groundRingMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
}

/** A flat ring just above the ground round an entity's feet. */
function groundRingMesh(innerRadius: number, color: number, opacity = RING_OPACITY): THREE.Mesh {
  const geometry = new THREE.RingGeometry(innerRadius, innerRadius + GROUND_RING_WIDTH, RING_SEGMENTS, 1);
  const mesh = new THREE.Mesh(geometry, groundRingMaterial(color, opacity));
  markOwned(mesh, { geometry: true, material: true });
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = GROUND_RING_LIFT;
  return mesh;
}

/** The selection ring with a tick at each cardinal point pointing in at it, drawn with the ring's own material. */
function lockReticleMesh(innerRadius: number, color: number): THREE.Mesh {
  const ring = groundRingMesh(innerRadius, color);
  const tip = innerRadius + GROUND_RING_WIDTH / 2;
  const base = innerRadius + GROUND_RING_WIDTH + LOCK_TICK_LENGTH;
  const half = LOCK_TICK_WIDTH / 2;
  const positions: number[] = [];
  for (const [c, s] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const) {
    positions.push(c * tip, s * tip, 0, c * base - s * half, s * base + c * half, 0, c * base + s * half, s * base - c * half, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  // In the ring's own plane, so it lies flat with it; the ring owns the material.
  const ticks = new THREE.Mesh(geometry, ring.material);
  markOwned(ticks, { geometry: true, material: false });
  ring.add(ticks);
  return ring;
}

/**
 * Room for `dots` of the trail's flat octagons, written in place as the trail moves. Its normals
 * point up, unread by the material, since three keys a program on a geometry having them, and a
 * ring has them.
 */
function queueTrailGeometry(dots: number): THREE.BufferGeometry {
  const vertices = dots * TRAIL_DOT_CORNERS.length;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array(vertices * 3).map((_, index) => (index % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  return geometry;
}

function flameHaloTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context !== null) {
    const glow = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    glow.addColorStop(0, 'rgba(255, 220, 150, 1)');
    glow.addColorStop(0.35, 'rgba(255, 170, 80, 0.55)');
    glow.addColorStop(1, 'rgba(255, 140, 40, 0)');
    context.fillStyle = glow;
    context.fillRect(0, 0, 64, 64);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** The flat background a sector draws on until its first field arrives: one texel of its own background. */
function flatGroundWeights(sector: SectorView): [Uint8Array, Uint8Array] {
  // A background with no recipe draws the first, as the field does.
  const material = groundMaterialChannel(sector.ground.backgroundMaterialId) ?? 0;
  const weights: [Uint8Array, Uint8Array] = [new Uint8Array(4), new Uint8Array(4)];
  weights[material < 4 ? 0 : 1][material % 4] = 255;
  return weights;
}

/** A scatter mesh joins its group owning its cloned geometry, never its shared material, and takes shadows. */
function addScatterMesh(group: THREE.Group, mesh: THREE.InstancedMesh): THREE.InstancedMesh {
  markOwned(mesh, { geometry: true, material: false });
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

const GROUND_PALETTE = GROUND_MATERIAL_IDS.flatMap((id) => GROUND_RECIPES[id].palette.map((hex) => new THREE.Color(hex)));
const GROUND_FRAGMENT = groundFragmentChunks();

/** A sector's ground, painted by its weights over its padded raster. */
function sectorGroundMesh(sector: SectorView, size: { columns: number; rows: number }, weights: readonly [Uint8Array, Uint8Array]): THREE.Mesh {
  return groundMesh(sectorRect(sector), paddedRasterRect(sector), size, weights);
}

/**
 * One plane over `rect`, painted by the floor recipes from the weight textures, which cover
 * `padded`. Every ground shares one shader program.
 */
function groundMesh(rect: Rect, padded: Rect, size: { columns: number; rows: number }, weights: readonly [Uint8Array, Uint8Array]): THREE.Mesh {
  const textures = weights.map((bytes) => {
    const texture = new THREE.DataTexture(bytes, size.columns, size.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  material.userData[OWNED_TEXTURES] = textures;
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uGroundWeights0'] = { value: textures[0] };
    shader.uniforms['uGroundWeights1'] = { value: textures[1] };
    shader.uniforms['uGroundOrigin'] = { value: new THREE.Vector2(padded.x, padded.z) };
    shader.uniforms['uGroundSize'] = { value: new THREE.Vector2(padded.width, padded.depth) };
    shader.uniforms['uGroundPalette'] = { value: GROUND_PALETTE };
    shader.vertexShader = `varying vec3 vGroundPosition;\n${shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvGroundPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    )}`;
    shader.fragmentShader = `${GROUND_FRAGMENT.declarations}\n${shader.fragmentShader.replace('vec4 diffuseColor = vec4( diffuse, opacity );', GROUND_FRAGMENT.colour)}`;
  };
  material.customProgramCacheKey = () => GROUND_NAME;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rect.width, rect.depth), material);
  markOwned(mesh, { geometry: true, material: true });
  mesh.name = GROUND_NAME;
  // Receives but does not cast: a ground plane casting into its own depth comparison is the
  // classic source of shadow acne, and there is nothing below it to catch a shadow anyway.
  mesh.receiveShadow = true;
  // Drawn after every other opaque mesh, so the depth test drops the ground wherever a body or a prop
  // already stands before its costly shader runs. three sorts opaque meshes by material before depth.
  mesh.renderOrder = 1;
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(rect.x + rect.width / 2, 0, rect.z + rect.depth / 2);
  return mesh;
}

/** The name every sector's ground mesh carries, and its shader program's cache key. */
const GROUND_NAME = 'somnio-ground';
/** The name of each sector's scatter group, and the stem of its bending programs' cache keys. */
const SCATTER_NAME = 'somnio-scatter';

const UP = new THREE.Vector3(0, 1, 0);
const UNIT_RECT: Rect = { x: 0, z: 0, width: 1, depth: 1 };
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);
/** A flower head's radius, which is also how far a body reaches it to bend the flower. */
const FLOWER_HEAD_RADIUS = 0.03;
const FLOWER_HEAD_MATERIAL = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
const FLOWER_STEM_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x5f8f3a, roughness: 1 });

/** The bone each hand's model hangs from at identity, the rig's `handslot.r` and `handslot.l` as `GLTFLoader` names them (see `GRASS_BONES`). */
const HAND_BONES: Record<Hand, string> = { mainHand: 'handslotr', offHand: 'handslotl' };

function heldBase(outfit: Outfit | undefined, hand: Hand): string | undefined {
  return outfit?.find((piece) => piece.slot === hand)?.baseId;
}

function handPieces(outfit: Outfit | undefined): OutfitPiece[] {
  return (outfit ?? []).filter((piece) => isHand(piece.slot));
}

/** What the body wears of an outfit: every piece but those in the hands. */
function wornPieces(outfit: Outfit | undefined): OutfitPiece[] {
  return (outfit ?? []).filter((piece) => !isHand(piece.slot));
}

/** Each bone of `skeleton` as it skins a vertex now, relative to `node`: the bone's world matrix times its inverse bind, over the node's. */
function standingSkin(node: THREE.Object3D, skeleton: THREE.Skeleton | undefined): THREE.Matrix4[] | undefined {
  if (skeleton === undefined) return undefined;
  const fromWorld = node.matrixWorld.clone().invert();
  return skeleton.bones.map((bone, index) => fromWorld.clone().multiply(bone.matrixWorld).multiply(skeleton.boneInverses[index]!));
}

/** A body's own skinned meshes, its regions, the first of which each bake of it is bound to: never the bake, nor what a hand holds. */
function bodyMeshes(model: THREE.Object3D): THREE.SkinnedMesh[] {
  return skinnedMeshes(model).filter((mesh) => mesh.name !== BAKED_OUTFIT && mesh.userData[HELD_PROP] !== true);
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(object as THREE.SkinnedMesh);
  });
  return meshes;
}

function isHand(slot: EquipSlot): slot is Hand {
  return (HANDS as readonly EquipSlot[]).includes(slot);
}

/**
 * The bones that brush grass, as `GLTFLoader` names them: it strips the dots from node names, so
 * the rig's `foot.l` is `footl`. A model without them, as the ghost is, bends nothing.
 */
const GRASS_BONES = [
  { name: 'footl', foot: true },
  { name: 'footr', foot: true },
  { name: 'toesl', foot: true },
  { name: 'toesr', foot: true },
  { name: 'lowerlegl', foot: false },
  { name: 'lowerlegr', foot: false },
] as const;
/** A foot or toe touches grass only this near the ground. */
const GRASS_FOOT_CONTACT_HEIGHT = 0.1;
const GRASS_FOOT_RADIUS = 0.06;
const GRASS_LEG_RADIUS = 0.05;
/** How tall the tallest tufts stand, which a held item reaches only below. */
const GRASS_HEIGHT = 0.4;

/**
 * How a model reaches into grass, in its own frame: a capsule along its longest extent, through
 * its middle, its radius half its greater other extent and its ends that far in from the model's.
 */
interface GrassReach {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radius: number;
}

/** The model's reach, measured the first time its key asks and kept in `reaches` after. */
function measuredReach(reaches: Map<string, GrassReach | undefined>, key: string, model: THREE.Object3D): GrassReach | undefined {
  if (!reaches.has(key)) reaches.set(key, grassReach(model));
  return reaches.get(key);
}

/** The box round a model's meshes in the model's own frame. */
function meshesBox(meshes: readonly PrototypeMesh[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const { geometry, matrix } of meshes) {
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    box.union(geometry.boundingBox!.clone().applyMatrix4(matrix));
  }
  return box;
}

/** The smallest rect holding both. */
function rectUnion(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const z = Math.min(a.z, b.z);
  return { x, z, width: Math.max(a.x + a.width, b.x + b.width) - x, depth: Math.max(a.z + a.depth, b.z + b.depth) - z };
}

function grassReach(model: THREE.Object3D): GrassReach | undefined {
  const box = meshesBox(prototypeMeshesOf(model));
  if (box.isEmpty()) return undefined;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const [long, across] = [0, 1, 2].sort((a, b) => size.getComponent(b) - size.getComponent(a)) as [number, number, number];
  const radius = size.getComponent(across) / 2;
  const half = size.getComponent(long) / 2 - radius;
  return {
    from: centre.clone().setComponent(long, centre.getComponent(long) - half),
    to: centre.clone().setComponent(long, centre.getComponent(long) + half),
    radius,
  };
}

/**
 * Where a model touches grass this frame: its reach taken into the world by its world matrix, cut
 * where it rises out of the grass, and laid on the ground; `undefined` where it is all above it.
 */
function grassContact(model: THREE.Object3D, reach: GrassReach | undefined, lean?: number, pressRate?: number): GrassContact | undefined {
  if (reach === undefined) return undefined;
  const radius = reach.radius * model.matrixWorld.getMaxScaleOnAxis();
  const top = GRASS_HEIGHT + radius;
  const from = reach.from.clone().applyMatrix4(model.matrixWorld);
  const to = reach.to.clone().applyMatrix4(model.matrixWorld);
  if (from.y > top && to.y > top) return undefined;
  if (from.y > top) from.lerp(to, (from.y - top) / (from.y - to.y));
  else if (to.y > top) to.lerp(from, (to.y - top) / (to.y - from.y));
  return {
    x: from.x,
    z: from.z,
    end: { x: to.x, z: to.z },
    radius,
    ...(lean === undefined ? {} : { lean }),
    ...(pressRate === undefined ? {} : { pressRate }),
  };
}

/**
 * Tilts a vertex about its instance's root by the instance's tilt and a light wind, rather than
 * shearing it, so a blade keeps its length. The ground is at height 0 wherever scatter grows.
 */
const BEND_VERTEX = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
vec4 bendWorld = modelMatrix * mvPosition;
float bendHeight = max(bendWorld.y, 0.0);
vec2 wind = vec2(sin(uWindTime * 1.6 + bendWorld.x * 0.9 + bendWorld.z * 0.4), cos(uWindTime * 1.2 + bendWorld.z * 0.8)) * 0.06;
vec2 tilt = aTilt + wind;
float angle = min(length(tilt), ${FLAT_TILT.toFixed(2)});
vec2 tiltDirection = angle > 0.0001 ? tilt / length(tilt) : vec2(0.0);
bendWorld.xz += tiltDirection * bendHeight * sin(angle);
bendWorld.y = bendHeight * cos(angle);
mvPosition = viewMatrix * bendWorld;
gl_Position = projectionMatrix * mvPosition;
`;
