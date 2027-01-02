/**
 * The Three.js world scene.
 */
import * as THREE from 'three';
import { OBB } from 'three/examples/jsm/math/OBB.js';
import { drivenOff } from '@/client/clientWorld';
import { REMOTE_INTERPOLATION_SECONDS } from '@/client/remoteInterpolation';
import type { ClientEntity, ClientWorld } from '@/client/clientWorld';
import type { AbilityShown, OwnLeap, RaiseOutcome, RaiseProgress, Refusal, SpeechBubbleRequest, TargetMark, WorldRenderSurface } from '@/client/renderSurface';
import { footContacts, footDown, footstepOn, groundSurface } from '@/audio/footsteps';
import { HEARING_SILENT_METERS } from '@/audio/hearing';
import type { Drag } from '@/audio/dragVoices';
import type { Sighting } from '@/audio/flightVoices';
import type { VoiceHandle } from '@/audio/soundEngine';
import {
  ABILITIES,
  BOSS_KIND_IDS,
  BOSS_MOVES,
  BUD_MODEL_ID,
  EDGE_TOLERANCE,
  FALLEN_BODY_BEHIND,
  HANDLING,
  MONSTER_KINDS,
  MONSTER_KIND_IDS,
  angularDistance,
  bossSummons,
  centeredRect,
  clamp,
  closestOnRect,
  closestOnSegment,
  conditionMidpoint,
  conditionOf,
  curtainMovement,
  distance,
  distanceToRect,
  facingToward,
  fixtureCarrierId,
  isCompanionKind,
  gaitMetersPerSecond,
  groundHeightAt,
  groundHeightUnder,
  groundSlopeAt,
  carryOf,
  handModelStem,
  hashString,
  heading,
  headingFromVector,
  headingVector,
  heldInHand,
  headingRadians,
  pointAhead,
  hourOfDay,
  COVER_CLIPS,
  isBossKindId,
  isEggKindId,
  isSummonedKindId,
  movementBetween,
  itemLabelKey,
  looksAround,
  lyingStem,
  modelForCharacter,
  modelToWorld,
  monsterKind,
  neighborSectors,
  nightmareLabelKey,
  isObstacle,
  moundHeightAt,
  isFlame,
  isPeople,
  NIGHTMARE_WANDER,
  objectModel,
  outfitStems,
  paddedRasterRect,
  peopleScale,
  placementElevation,
  rectCenter,
  rectContains,
  relativeDirection,
  resolveDoor,
  samePlacement,
  reposed,
  sameSeat,
  sectorAt,
  sectorOrigin,
  sectorPointInSpace,
  sectorRect,
  seatOf,
  seededSequence,
  spaceIdOf,
  speedMultiplier,
  trophyLabelKey,
  trophyModelStem,
  turnedFacing,
  underSky,
  widenedRect,
  wornLook,
  worldSecondsAt,
  worldToModel,
  thingChanges,
  sightId,
  thingId,
} from '@somnio/core';
import type {
  ActionVoice,
  AbilityId,
  BossKindId,
  Carry,
  CompanionKind,
  Daylight,
  EffectId,
  EliteTraitId,
  FlameKind,
  Flameholder,
  FootstepSounds,
  GroundSurface,
  HeavySteps,
  Heading,
  ModelDrawn,
  ModelMovement,
  ModelRegistry,
  MonsterKindId,
  Mound,
  NPCWearRow,
  ObjectModelRule,
  People,
  PlacedSeat,
  SoundBodyKind,
  Point,
  QuestMarker,
  Rect,
  RelativeDirection,
  ResolvedDoor,
  Size,
  SpaceCollision,
  WardrobeRow,
  WorldClockReading,
  ThingStanding,
} from '@somnio/core';
import { CONDITIONS, HANDS, POSES, sameOutfit } from '@somnio/protocol';
import type {
  BossMoment,
  BudOutcome,
  Condition,
  Emote,
  EquipSlot,
  FireworkMessage,
  ForcedMove,
  Gait,
  Hand,
  HandlingMessage,
  JoiningDreamer,
  LandedMessage,
  LootMessage,
  Outfit,
  OutfitPiece,
  Placement,
  PoolOfLightMessage,
  Pose,
  Posture,
  SeatRef,
  SectorView,
  SensedBearingMessage,
  TelegraphMessage,
  TideMessage,
  ThrownFromMessage,
  Thing,
  ThingAlso,
} from '@somnio/protocol';
import { t, wholeNumber, stackName } from '@/i18n';
import {
  BODY_TURN_SECONDS,
  COMING_OUT_CLIPS,
  ROOST_SHADE,
  HIDE_SECONDS,
  CLIP_FRAMES_PER_SECOND,
  CLIP_TRANSITION_DURATION,
  DANCE_PHRASES,
  DRAW_CLIP,
  DRAW_CONTACT_SECONDS,
  FALL_LANDS,
  FALL_TRAVEL,
  HEAD_LOOK,
  IDLE_GESTURE_EVERY_SECONDS,
  IDLE_SKIP_SECONDS,
  MAX_TICK_DELTA,
  MOTION_GRACE_WINDOW,
  POSE_CHANGE_SECONDS,
  POSE_CLIPS,
  POSE_CUT_SECONDS,
  POSE_RELEASE_SECONDS,
  POSE_TRAVEL,
  PUSH_CONTACT_SECONDS,
  PUSH_SLIDE_SECONDS,
  REST_GESTURE,
  SEATED_CLIP,
  SEAT_SHUFFLE_CLIPS,
  SEAT_SHUFFLE_TRAVEL,
  SEAT_SLIDE_SECONDS,
  SHEATHE_BONES,
  SHEATHE_CLIP,
  SHEATHE_CONTACT_SECONDS,
  STANDING_POSES,
  STEP_METERS_PER_SECOND,
  SWAP_DRAW,
  TORSO_BONES,
  movementPose,
  poseLeads,
  resolveClipName,
  resolveOneShotClipName,
  turnsOver,
  LOOPED_ONE_SHOTS,
  easeOutCubic,
  isGesture,
  loopShare,
  HANDLING_GESTURES,
} from './animation';
import type { AnimationPose, Gesture, OneShot } from './animation';
import { ONE_SHOT_VOICES, POSE_VOICES, Utterance } from './actionSounds';
import { ORTHO_RIG, applyFrustum, cameraPosition, clampedScale, frustumBounds, scaleForZoomFactor } from './cameraRig';
import { ACROSS_VIEW, TOWARD_CAMERA, UP_VIEW } from './cameraVectors';
import {
  CRUMBLE_SECONDS,
  CombatEffects,
  GROUND_RING_LIFT,
  GROUND_RING_WIDTH,
  HELD_PROP,
  MAX_SHAKE_METERS,
  RAISE_COLOR,
  RAISE_RING_RADII,
  strikeDelay,
} from './combatEffects';
import type { BudModel, CombatSound } from './combatEffects';
import { CoinPile, coinMesh, hasPouch } from './coinPiles';
import { HEALTH_LOW_TEXT, sayCombatText } from './combatText';
import type { BlowTold, MendTold } from './combatText';
import { phraseBag } from './dancePhrases';
import { DaylitSurfaces, dayShare, shineAsDaylight, showsByDay } from './daylight';
import { BOSS_FIGHT_LIGHT, SUN_SHADOW, castStrength, doorLightState, lampLevel, longestShadow, nightFloorHemisphere, sunState } from './dayNightSun';
import { MOVING_SHADOW_LAYER, STATIC_SHADOW_LAYERS, SunSnapshots, enableShadows, outrunsSnapshots, snapshotCenter, snapshotTimes } from './sunSnapshots';
import { groundFieldChannels, groundFieldKey, groundFieldSea, rasterizeGround, shoreDistance } from './groundField';
import type { GroundField, GroundFieldInputs } from './groundField';
import { SEA_PALETTE, groundFragmentChunks, groundPalette, groundProgramKey, isWater, waterFlow } from './groundMaterials';
import type { FloorMaterialId } from './groundMaterials';
import { defaultGroundRasterizer } from './groundRasterizer';
import type { GroundRasterizer } from './groundRasterizer';
import { FLAT_TILT, GrassSpring, IMPACT_PRESS_RATE, PRESS_SETTLE_SECONDS, indexTufts } from './grassSpring';
import type { GrassBatch, GrassContact } from './grassSpring';
import { PEBBLE_MODEL_ID, TURF_REACH, WHEAT_REACH, scatterSector } from './scatter';
import type { Scatter, ScatterFlower, ScatterPebble, TuftKind } from './scatter';
import { defaultScatterer } from './scatterer';
import type { Scatterer } from './scatterer';
import { GROUND_DRAW_ORDER, bendInstances, groundDepthMesh, thinTurf, turfMaterial, turfMesh } from './turf';
import { MAX_PIXEL_RATIO } from './detail';
import type { Detail } from './detail';
import { layoutBubbles, tailTip } from './bubbleLayout';
import { EMPTY_HANDS, JoinedGaits, carryPair } from './carryGaits';
import { EliteAuras } from './eliteAuras';
import { Sea, seaShore } from './sea';
import { ExpressionMarks } from './expressionMarks';
import { FadeOccluders } from './fadeOccluders';
import { FIREWORK_BURSTS_AT, Fireworks } from './fireworks';
import type { KeptBody } from './fadeOccluders';
import { RestingObject } from './restingObject';
import { RestoredContext } from './restoredContext';
import { FirstDraws } from './firstDraws';
import { compileFadeOut, fadeOut } from './fadeOut';
import { QuestMarkers } from './questMarkers';
import { BedCovers } from './bedCovers';
import type { Sleeper } from './bedCovers';
import { CHANGE_AT_ONCE, PlacementMoves } from './placementMoves';
import type { PlacementMove } from './placementMoves';
import { Smoke } from './smoke';
import { ClockHands } from './clockHands';
import { HandlingSounds } from './handlingSounds';
import type { HandlingSoundSink } from './handlingSounds';
import { ThingGlints } from './thingGlints';
import { Ropes } from './ropes';
import { REFUSAL_PLATE, RefusalPlates } from './refusalPlates';
import { BodyShades } from './bodyShades';
import type { BodyShade } from './bodyShades';
import { Wading, easedDepth, wadeDepth } from './wading';
import type { WadingBody } from './wading';
import { ContactMaps, SectorContacts, contactRect } from './contactMaps';
import type { ContactCompiler, Standing } from './contactMaps';
import { BURST_ARC, LootMarkers, THROW_ARC } from './lootMarkers';
import type { LootThrow, ShownLoot, SingleContents } from './lootMarkers';
import { DottedTrail } from './dottedTrail';
import type { TrailMark } from './dottedTrail';
import type { BubbleMode, BubbleRequest, ScreenDisc, ScreenPoint, ScreenRect, ScreenSize } from './bubbleLayout';
import type { PlacedBubble, PlacedBubbles } from './bubbleLayer';
import {
  NAME_HEAD_GAP,
  OVERLAY_METERS_PER_PIXEL,
  PLAQUE_FEET_GAP,
  overlayMagnification,
  overlayMaterial,
  overlayTexture,
  speechBubbleFrameSize,
} from './overlayArt';
import type { RasterArt } from './overlayArt';
import { HEALTH_COLORS, barFill, nameColor, plaquesOf, renderHealthBar, renderName } from './nameplates';
import type { BarLook, NameLook } from './nameplates';
import { CHARACTER_SCALE, PLACEHOLDER_HEIGHT, followedHeight, layRing, placeholderFootprint } from './placement';
import {
  OUTDOOR_FLAME,
  PROP_LIGHT_COLOR,
  PROP_LIGHT_DECAY,
  PROP_LIGHT_DISTANCE,
  PROP_LIGHT_POOL_SIZE,
  PROP_LIGHT_PRESETS,
  SKYLIGHT,
  flameFlicker,
  flameLights,
  flamePhaseAt,
  flamePhases,
  nearestFlames,
  shareLights,
  sharedLight,
} from './propLights';
import type { Flame } from './propLights';
import { CARRIED_LIGHTS, coreLeft, easeCore, litCore } from './litCores';
import type { CarriedLight, LitCore } from './litCores';
import { OWNED_TEXTURES, disposeSubtree, markOwned } from './ownedResources';
import { lightStage } from './stageFraming';
import type { StageFraming } from './stageFraming';
import { SKINNED_DEPTH_MATERIAL, prototypeMeshesOf } from './modelAssets';
import type { ModelAssets, PrototypeMesh } from './modelAssets';
import { ModelOrder } from './modelOrder';
import type { ModelPlan } from './modelPlan';
import { noiseLattice } from './noiseLattice';
import { PORTRAIT, PORTRAIT_LAYERS, PORTRAIT_SLOTS, PortraitPass, bodyFraming, portraitFraming, setPortraitLayer } from './portraits';
import type { PortraitRenderer, PortraitShot, PortraitSlot, PortraitSubject } from './portraits';
import { MODEL_WATER_FLOW } from './modelWater';
import { lightWindows } from './modelWindows';
import { Roosts } from './roosts';
import { yawStep } from './yawSlew';
import { writeYield } from './yielding';
import { guardDirectLights } from './lightGuard';
import { smoothShadowEdges } from './shadowEdges';
import { LOOK_REACH, LookClock, installWorldLook } from './worldLook';
import { BAKED_OUTFIT, WARDROBE_STEP_MS, WardrobeMaterial, WardrobeTextures, bakeOutfit, isPrepared, preparePiece } from './wardrobe';
import type { PreparedPiece } from './wardrobe';
import { entry } from './weakEntry';

/** What `WorldScene.prewarm` compiles with, whose context may be lost, and the programs it has compiled. */
export type PrewarmRenderer = ContactCompiler & Pick<THREE.WebGLRenderer, 'domElement'> & { info: Pick<THREE.WebGLInfo, 'programs'> };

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
  modelHolder: RestingObject;
  mixer: THREE.AnimationMixer | undefined;
  /** How the body's clips and its upper-body layers weigh, which the scene keeps rather than three's fades (`blendTo`). */
  clips: BodyClips;
  action: THREE.AnimationAction | undefined;
  kind: ClientEntity['kind'];
  characterModelId: string;
  /** A dreamer's people, which the pieces they wear are fitted to. */
  people: People | undefined;
  name: string;
  /** The trait an elite carries, which names it and colors its aura. */
  trait: EliteTraitId | undefined;
  /** Absent for an NPC. */
  level: number | undefined;
  /** The named elite it is, by its id. */
  named: string | undefined;
  /** The reach a dreamer at a thing of the land makes for it, again and again until the scene clock says `until`. */
  handling: { oneShot: OneShot; until: number } | undefined;
  /** The dreamer whose summon it is, on a summon's alone. */
  ownerId: string | undefined;
  radius: number;
  facing: Heading;
  gait: Gait;
  /** Where the entity stands on the ground plane; the node is drawn there, moved by its pose. */
  position: Point;
  /** The ground height under the entity as drawn, easing after the ground it stands on; the node stands its pose's lift above it. */
  drawnGround: number;
  /** The ground it stood on when `drawnGround` was last brought after it, and where. */
  stoodOn: { height: number; at: Point };
  /** How far down the water it stands in has it drawn, under the node, which stays on the surface (`wadeDepth`). */
  waded: number;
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
  /** How far over its node the model's lowest point hangs in the same pose: above `0` for a body that hovers or flies. */
  clearance: number;
  /** The model's head bone, which a fallen body's head is followed down by; `undefined` for a model without one. */
  headBone: THREE.Object3D | undefined;
  /** The model's chest bone, which takes a share of a sitter's head turn; `undefined` for a model without one. */
  chestBone: THREE.Object3D | undefined;
  /** How far a sitter's head is turned from their body, in radians, easing toward the way they look (`turnHead`). */
  headLook: number;
  /** The turn the last frame laid over each bone of the head's turn, taken back before the clips move on. */
  headTurns: { bone: THREE.Object3D; turn: THREE.Quaternion }[];
  /** The bones that brush grass: the feet and toes on the ground, and the lower legs wading through it. */
  grassBones: { bone: THREE.Object3D; foot: boolean }[];
  /** Points on the soles of a dreamer's body, each in the axes of the bone that carries it (`SOLE_POINTS`); none for any other body. */
  soles: { bone: THREE.Object3D; point: THREE.Vector3 }[];
  /** How far the model is raised off its node while its clips blend, so no sole sinks (`soleRise`). */
  raised: number;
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
  /** The name over the head and the Health bar under the feet, each while the body shows it (`plaquesOf`). */
  namePlaque: Plaque | undefined;
  healthBar: Plaque | undefined;
  /**
   * The movement pose the body's own clips rise into, or the one last asked for where the model has
   * no clip for it, and `undefined` while they rise into any other clip. Only `fadeTo` and `cutTo` change what rises, and each sets it, so `applyPose` never takes a
   * pose for drawn while another clip rises in its place.
   */
  pose: AnimationPose | undefined;
  /** What the hands hold in the clip that plays `pose` (`handsCarry`). */
  carries: string;
  /** The clip the body plays once on its way into `pose`, before the pose's loop takes over (`poseLeads`), while it plays. */
  poseLead: THREE.AnimationAction | undefined;
  /** The light a boss carries that dims and flares with its fight (`litCore`). */
  core: LitCore | undefined;
  condition: Condition;
  /**
   * A clip playing once over the looping pose. `held` keeps its last frame until the entity stands
   * again. `action` is the action that plays it now: on the body's own layer,
   * or on the torso layer while `torso`, over legs that keep the movement pose (`tick`).
   */
  oneShot: { action: THREE.AnimationAction; held: boolean; kind: OneShot; torso: boolean } | undefined;
  /**
   * The action of a Lunge's chop, from its start until the effects release it (`paceLunge`). It is
   * kept while a cut fades it out under another one-shot, so even a chop cut before it was first
   * paced never passes its strike before the leap ends (`holdLungeStrike`).
   */
  pacedChop?: THREE.AnimationAction | undefined;
  /** When the fall of a body that lies fallen starts, on the scene's clock, while it waits for the blow that felled it to land. */
  fallsAt: number | undefined;
  /** What a dreamer wears and holds, and the models hung on the hands' bones for what they hold. */
  outfit: Outfit | undefined;
  heldProps: Partial<Record<Hand, THREE.Object3D>>;
  /**
   * `SHEATHE_CLIP` or `DRAW_CLIP` layered over the upper body while it plays, forward, or backward
   * toward its start where the hands asked for changed back before its contact (`turnHands`).
   */
  sheathing: THREE.AnimationAction | undefined;
  /** A gesture under way, with what the hands hold put away first where it was drawn, and drawn again after (`gesture`). */
  emoteSequence: EmoteSequence | undefined;
  /** The voice of the action the body plays, until that action ends (`speak`). */
  utterance: Utterance | undefined;
  /** Whether the sheathe or the draw under way stays silent, since it began while no sound could start, or the tab hid or stalled during it. */
  hushed: boolean;
  /** How a dreamer's body stands, as the last frame said; `undefined` standing with drawn hands. */
  posture: Posture | undefined;
  /** The pose the body is drawn in, and how far along it; `undefined` while it is drawn standing. */
  posing: Posing | undefined;
  /** The phrases the body dances, in its own shuffle from its placement on, so dancing again goes on with the next (`stepDance`). */
  dance: ReturnType<typeof phraseBag>;
  /**
   * The body's index among those of the scene it could move in step with, the lowest none of them
   * holds as it is placed, which spreads where their loops start (`loopShare`): a nightmare's among
   * the bodies of its model, and any other body's among all but the nightmares, since dreamers and
   * persons stand by loops of a length whatever their models.
   */
  loopIndex: number;
  /** When the calm gesture the body's `Idle` carries is next due, on the scene's clock (`passIdleGesture`), and the body's own draws of the time to it. */
  gestureDueAt: number;
  gestureDraws: () => number;
  /**
   * When the big gesture a nightmare's model carries is next due, and from when on the body may begin it, on the
   * scene's clock (`stepRestGesture`); `undefined` for a model without one.
   */
  restGesture: { dueAt: number; opensAt: number } | undefined;
  /** Where the pose draws the body across the ground and how far up off it, easing toward where the pose puts it (`postureShiftTarget`). Named apart from `pose`, the looping clip. */
  postureShift: PostureShift;
  /** The way the body was drawn facing as its pose or its turn last changed, and how it eases from there to the way it is drawn facing now (`turnBody`). */
  bodyTurn: BodyTurn | undefined;
  /**
   * The one mesh a dreamer's body is drawn as, under its model, the parts it was joined from, the
   * ranges of its vertices the head wears, and how far that stands above the head, in meters, once
   * measured (`WorldScene.headRise`); `undefined` while the model's own meshes draw it.
   */
  dressed:
    { mesh: THREE.SkinnedMesh; parts: readonly PreparedPiece[]; onHead: readonly [start: number, end: number][]; headRise: number | undefined } | undefined;
}

/**
 * Where a pose draws a body: the point across the ground its hips come over, in the space's
 * coordinates, how far ahead of that point the root stands along the way the body is drawn facing,
 * and how far up off the ground, in meters. The point is held in the space rather than off the
 * body's position, so the server moving the position onto a seat or off it never makes the body
 * drawn jump. The root is set off the point along the body's drawn way, so the body turns about its
 * hips. `bodyAhead` sets the model alone off the node along that way, so a fallen body lies centered
 * on the node and the rings hung off it, where the fall laid the dreamer back to.
 */
interface ShiftValue {
  x: number;
  z: number;
  ahead: number;
  lift: number;
  bodyAhead: number;
}

/**
 * A posture shift easing from where the body was drawn as its target last changed toward where the
 * pose puts it, between the shares of its time `window` names. One that rides a clip,
 * a way down, a way up, a shuffle, or a fall, runs on that clip's own time, so it resumes with the clip
 * and ends no later than it does, and holds while a hit-pause holds the clip. Any other runs over
 * `seconds` of the scene's clock from `startsAt`, and one a `move` draws holds the body at `from`
 * until then (`movedShift`).
 */
type PostureShift = { from: ShiftValue; window: readonly [number, number] } & (
  { clip: THREE.AnimationAction } | { clip?: undefined; startsAt: number; seconds: number; move?: MoveDraw }
);

/**
 * How one dreamer moving another draws a body from where it was drawn as the move came: eased by
 * `ease` to `to`, the position the server gave it, straight or, `round`, half way round the circle
 * whose diameter runs from there to `to`, turning the way a body facing the circle's middle steps to
 * its left. A glide (`glideFromDrawn`) follows the position instead, with no `to`.
 */
interface MoveDraw {
  to: Point | undefined;
  round: boolean;
  ease: (k: number) => number;
  /** The body the drawn one faces throughout, a swap's other. */
  faces: string | undefined;
  /** What the body plays as the draw sets out: a swap's side-step, or a pushed dreamer's flinch. */
  plays: 'strafe' | 'flinch' | undefined;
}

/**
 * A body easing round from the way it was drawn facing, `from`, over `seconds` of the scene's clock
 * from `startsAt`, by `delta` degrees to the way it was to face as it began, and by however far that
 * way has moved since, setting out at the `spin` it was turning at then, in degrees a second.
 */
interface BodyTurn {
  from: Heading;
  delta: number;
  spin: number;
  startsAt: number;
  seconds: number;
}

/**
 * A pose being drawn: the seat a seated one sits on, the way the body sits facing before its turn
 * (a seat's, or the way a floor sitter sat down facing), and the quarter turns from it. Its way down,
 * a shuffle, and its way up each play a clip once. Held, it plays a loop, and released, it fades into
 * standing until `endsAt`. A body that stands up, by its way up or its release, only to turn over into the
 * posture's pose, face-up to face-down or back (`turnsOver` in `animation.ts`), takes that pose once
 * it stands (`overturning`).
 */
type Posing = { pose: Pose; seat: PlacedSeat | undefined; way: Heading | undefined; turn: number } & (
  | { phase: 'down' | 'idle' | 'shuffle'; action: THREE.AnimationAction }
  | { phase: 'standUp'; action: THREE.AnimationAction; overturning: boolean }
  | { phase: 'release'; endsAt: number; overturning: boolean }
);

/** A gesture under way: the hands put away before it plays where they held something drawn, then the gesture before they are drawn again. */
interface EmoteSequence {
  emote: Gesture;
  phase: 'sheathe' | 'gesture';
  /** Whether its sounds are heard: not where it began while no sound could start, nor once the tab hid or stalled during it. */
  audible: boolean;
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
  state: EntityRenderState;
  startedAt: number;
  seconds: number;
  /** Takes it `k` of the way out, 0 as it was and 1 gone, and answers how much of it is left to see. */
  step(k: number): number;
  /** What its last step answered. */
  shown: number;
  /** Lets go of what its going made, once its node is disposed. */
  end?(): void;
}

/** A speech bubble, with what it was asked to show, so every frame can place it again. */
interface SpeechBubble {
  request: SpeechBubbleRequest;
  expiresAtMs: number;
  /** Its frame, a yell's teeth included, in meters of overlay art on the screen. */
  size: ScreenSize;
  mode: BubbleMode | undefined;
  /** The offset from its speaker's head it held last tick; `undefined` while it hung from no head. */
  spot: ScreenPoint | undefined;
  /** What it hung from last tick, and whether that was its speaker's head; `undefined` while it hung from nothing. */
  anchor: { at: ScreenPoint; head: boolean } | undefined;
  /** Where its middle is drawn, gliding after where the layout puts it; `undefined` before its first frame. */
  drawn: ScreenPoint | undefined;
}

/** How far up a head has to point to count as held up, as the height of its unit vector: within 30° of upright. */
const HEAD_UP = Math.cos(Math.PI / 6);

/** How large a fallen dreamer's marker is drawn on the page, in CSS pixels: its badge, the arrow round it, and its name under it. */
export const SENSED_MARKER_PIXELS = { width: 96, height: 66 } as const;

/** A fallen dreamer's marker as the scene placed it: at the screen's edge toward where they lie, in meters of overlay art from the screen's middle. */
export interface PlacedMarker {
  name: string;
  /** Where they lie in the space. */
  at: Point;
  center: ScreenPoint;
  /** The way they lie from the marker on the screen, in radians counter-clockwise from the right. */
  toward: number;
}

export interface PlacedMarkers {
  /** Half the screen's width and height. */
  halfSize: ScreenPoint;
  markers: readonly PlacedMarker[];
}

/** The ground a camera's view sweeps over a stretch of time, as `framesSector` reads it. */
export interface ViewSweep {
  /** The ground points the focus moves along, each leg with how far off it the focus may stray. */
  legs: readonly { from: Point; to: Point; stray: number }[];
  /** The widest the view is framed meanwhile, as the frustum's half-height. */
  scale: number;
  /** The view's width over its height. */
  aspect: number;
  /** The world clock meanwhile, from and to: the same for a clock held still. */
  worldSeconds: { from: number; to: number };
}

/** What a press on the play field lands on. */
export type PressTarget =
  | { kind: 'loot'; lootId: string }
  | { kind: 'entity'; entityId: string }
  | { kind: 'fixture'; carrierId: string }
  | { kind: 'thing'; thingId: string }
  /** `sightId` is what the seat's own model says, as a well with a rim to sit on does. */
  | { kind: 'seat'; seat: SeatRef; sightId?: string }
  | { kind: 'door'; sector: string; doorId: string }
  | { kind: 'sight'; sightId: string }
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

interface PlacedModel {
  node: THREE.Object3D;
  placement: Placement;
  /** What stands under the node: the model, or the box for one that failed to load. `undefined` for a model still to come. */
  body: THREE.Object3D | undefined;
  /** Whether `body` is not the model. */
  isPlaceholder: boolean;
  /** The flame it carries; `undefined` for a model with none. */
  emitter: Emitter | undefined;
  /** The light it lets into a room; `undefined` for a model with none, and for every placement outdoors. */
  skylight: Skylight | undefined;
  /** Whether it shows what is seen of its daylight itself, so it is drawn by day alone. */
  byDay: boolean;
}

/** A light falling into a room with no flame of its own: where it hangs on its placement's node, drawing nothing, and the hour's light it is, or `undefined` for one alike at every hour. */
interface Skylight {
  at: THREE.Object3D;
  daylight: Daylight | undefined;
}

/**
 * A flame a placement carries, or could: a lamp a dreamer may light or put out has one all along, `burns` 0
 * while it is out. Its halo hangs on the placement's node, where the flame burns, so it moves and turns with it.
 */
interface Emitter {
  kind: FlameKind;
  halo: THREE.Sprite;
  /** How bright it burns, 1 its usual. */
  burns: number;
  /** Where in its flicker it is: in a room spread over its flames as the pool is given to them (`flamePhases`), outdoors by where it stands (`flamePhaseAt`). */
  phase: number;
}

/** A flame outdoors, with where its halo hangs as of the last frame that lit it and how bright its kind burns. */
interface OutdoorFlame extends Flame {
  emitter: Emitter;
}

/** The flames one pool light lights, with where each burned as of the last frame and how bright its kind burns. */
interface SharedLight {
  emitters: Emitter[];
  flames: Flame[];
}

/** How far into lying down somebody still draws the curtain. For one further in, as in a land built anew round them, it hangs drawn at once. */
const CURTAIN_BEGINS_SECONDS = 0.5;
/** How far before a bed its curtain hangs at most. */
const CURTAIN_REACH_METERS = 2.5;

/** What a body in its bed is about in each phase of its pose. */
const BED_PHASES: Record<Posing['phase'], Sleeper['phase']> = { down: 'down', idle: 'asleep', shuffle: 'asleep', standUp: 'rising', release: 'rising' };

/** A curtain by its sector and its own id. */
function curtainKey({ view }: Pick<DrawnSector, 'view'>, { id }: Placement): string {
  return `${view.name}/${id}`;
}

interface DrawnSector {
  view: SectorView;
  /** Its doors that resolve, by id. */
  doors: { id: string; resolved: ResolvedDoor }[];
  /** The ids of its doors that open to the outdoors. */
  outdoorDoorIds: readonly string[];
  /** Stands at the sector's origin, so its records keep their sector-relative positions. It rests while the view reaches none of it (`restOutOfReach`). */
  group: RestingObject;
  /** The view's placements built so far, in record order. Those past them wait to be built. */
  placements: PlacedModel[];
  fixtures: DrawnFixture[];
  /** Its placements of a model with places to sit, as built. */
  seats: DrawnSeat[];
  /** How far a sector queued to be built can show, in the space; `undefined` for one built at once. */
  extent: SectorExtent | undefined;
  /** How far an outdoor sector can show, however it was built; `undefined` until all of its models are measured. */
  span: SectorExtent | undefined;
  /** How far it could show at most, which stands for `span` while models of it are still to come. */
  bound: SectorExtent | undefined;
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

/** What a sector no longer drawn leaves to dispose: its group, its ground with its contact map, and its scatter, disposed at once or, left in play, by a later step (`workSectors`). */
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

/** A placement of a model with places to sit, as drawn, which a press picks a place of. */
interface DrawnSeat {
  placementId: string;
  node: THREE.Object3D;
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
  /** A field that has arrived and waits for its program to compile, still drawing the one before; one for anything but `pending` is stale. */
  compiling: { key: string; field: GroundField } | undefined;
  /** What stands on the ground, as it was last drawn from above. */
  contacts: SectorContacts;
  /** What grows on the ground, its tiles of turf among it, and what it was placed from: the field and the placements and doors here and next door. */
  scatter: { group: THREE.Object3D; key: string; batches: GrassBatch[]; turf: THREE.InstancedMesh[] } | undefined;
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

/** How far past the view's reach a sleeper is hung or taken away unseen, in meters: a body's reach and its shadow's. */
const ROOST_VIEW_MARGIN = 3;

/** How long the body of a nightmare leaving without crumbling takes to fade out. */
const BODY_FADE_SECONDS = 1.5;

/**
 * How much further than the view reaches an entry waits for: what the player can walk into sight of
 * while the models beyond it follow.
 */
const ENTRY_MARGIN_METERS = 8;

/**
 * How an entry ends once what the player could see is here. It spends up to `drawsMs` on what still waits
 * for its first draw (`FirstDraws`), then shows the world once the GPU has kept up for `frames` in a row,
 * so what the first frames had it build is behind the cover, and after `atMostMs` whatever the GPU does.
 */
const ENTRY_SETTLES = { frames: 4, drawsMs: 250, atMostMs: 700 } as const;

/** How near an obstacle still to come lets a player walk before the loading cover rises over them, so they never stop at something they cannot see. */
const UNSEEN_OBSTACLE_METERS = 3;

/** The share of how far off a body is that it counts as in the order the models load in, since it comes closer by itself. */
const BODY_ORDER_SHARE = 0.5;

/**
 * How high over the ground a model still to come is taken to stand, a little more than any of the pack
 * does, until it can be measured. Its registry footprint says how far it reaches.
 */
const UNMEASURED_HEIGHT_METERS = 10;

/**
 * The most script a frame spends on loading work, in milliseconds, the frame budget's line for it: dressing
 * bodies, putting in models that came, parsing others, and a contact map.
 */
export const LOADING_BUDGET_MS = 6;

/**
 * The most script a frame spends building what no render could show yet and disposing sectors that
 * have left, in milliseconds. It sits inside the frame budget's 6 ms line for loading work, which alone would
 * still build a whole crossing in its first frame, so a crossing's build lands over a few frames.
 */
export const SECTOR_BUDGET_MS = 1;

/**
 * The longest each step of the sectors' work has taken, in milliseconds of script, so a step starts
 * only where its worst case fits the frame's `SECTOR_BUDGET_MS`, or where it is the frame's first.
 * `build` is one placement built and attached, its fixtures registered and marked. Timed in headless
 * Chrome on the reference at load 3 to 7, at the page clock's 0.1 ms resolution, over crossings of
 * Edaria's west and north gates by day and at dusk, it took at most 0.3 ms over 2,730 builds.
 * `dispose` is one left sector's group, ground, contact map, and scatter disposed, most of it the turf's
 * tiles. At load 20 to 100, over twelve disposals of each of the 17 outdoor lands, it took 1.5 ms as a
 * rule and at most 3.4 ms. That is past the whole budget, so a disposal runs only as its frame's first step.
 */
export const SECTOR_STEP_MS = { build: 0.3, dispose: 3.5 } as const;

/** How often the sun captures the models that come in play. */
const ARRIVED_SHADOW_SECONDS = 0.5;

/** The longest putting a model in where it was waited for has taken, in milliseconds of script: a placement's, and a body's, which is measured as it stands. */
const ARRIVAL_STEP_MS = { placement: 0.5, body: 3 } as const;

/**
 * The longest a sector's contact map takes to draw, in milliseconds of script, so one is drawn only
 * where its worst case fits what the frame's loading work left of `LOADING_BUDGET_MS`. Timed in
 * headless Chrome on the reference at load 19 to 70, over all 38 sectors and in play round Edaria
 * Square, a map took at most 2.7 ms, but for a scene's first, which a reveal draws whatever it takes.
 */
export const CONTACT_MAP_MS = 3;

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

/**
 * How fast the view and a nightmare can close on each other: the camera follows the player, at a run
 * or a leap, and the nightmare chases at its kind's pace.
 */
const FASTEST_CLOSING_METERS_PER_SECOND =
  Math.max(gaitMetersPerSecond('run'), ...Object.values(ABILITIES).map(({ does }) => (does.kind === 'leap' ? does.metersPerSecond : 0))) +
  Math.max(...MONSTER_KIND_IDS.map((id) => MONSTER_KINDS[id].chaseMetersPerSecond));

/**
 * How far past the view's reach a nightmare keeps being posed, besides its own size and shadow
 * (`WorldScene.pausesPose`), so the grass it starts pressing as it is posed again has settled before
 * the view can show it: the ground the two close by while it settles, and a frame's more.
 */
const POSE_LEAD_METERS = FASTEST_CLOSING_METERS_PER_SECOND * (PRESS_SETTLE_SECONDS + MAX_TICK_DELTA);

/**
 * Where on a standing body to look for what hides it, up from its feet and across the view, in shares of
 * its height: six points, each at a height of its own and two to each of three columns. Take the body as a
 * box half as wide as it is tall, hidden up to a straight edge at any slant. Three of the points are then
 * hidden only once at least 41% of the box is, and always once half of it is. No other order of the columns
 * does better. Each is a ray cast through every tree on its way, so there are no more than that takes.
 */
const SIGHT_POINTS = [-0.25, 0.25, 0, 0, -0.25, 0.25].map((across, index) => ({ up: (index + 0.5) / 6, across }));

/** The renderer a world scene draws through. */
export function createWorldRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  guardDirectLights();
  smoothShadowEdges();
  installWorldLook();
  // Chrome copies a canvas blank (`drawImage`) after it restored the context a crashed GPU process lost, until its size is set again.
  canvas.addEventListener('webglcontextrestored', () => {
    const { width } = canvas;
    canvas.width = width;
  });
  // The stencil holds where turf shows (see `turf.ts`).
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
  configureWorldRenderer(renderer);
  return renderer;
}

/**
 * three.js does not shadow at all unless asked, and without shadows every prop and character
 * reads as floating. PCF, three's own default, softens each edge, here over a 3x3 grid of taps
 * a texel apart (`smoothShadowEdges`). The basic filter's hard edge reads as a cut-out. Tone mapping
 * keeps a lit wall from clipping to white, and the neutral curve keeps the painted colors' hue where a
 * filmic one would wash them toward gray.
 */
export function configureWorldRenderer(renderer: Pick<THREE.WebGLRenderer, 'shadowMap' | 'toneMapping' | 'toneMappingExposure'>): void {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
}

/**
 * Sizes the drawing buffer at the display's own pixel ratio, up to `maxPixelRatio`. It clears what the
 * canvas shows, so a frame that sizes it does so before it renders.
 */
export function sizeWorldRenderer(
  renderer: Pick<THREE.WebGLRenderer, 'getPixelRatio' | 'setPixelRatio' | 'setSize'>,
  width: number,
  height: number,
  maxPixelRatio = MAX_PIXEL_RATIO,
): void {
  const ratio = Math.min(window.devicePixelRatio, maxPixelRatio);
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
 * ratio, so each change re-arms the watch with a query for the new one. Both watches end when
 * `signal` aborts.
 */
export function watchViewport(root: HTMLElement, onChange: () => void, signal?: AbortSignal): void {
  if (signal?.aborted === true) return;
  const observer = new ResizeObserver(() => onChange());
  observer.observe(root);
  signal?.addEventListener('abort', () => observer.disconnect());
  watchPixelRatio(onChange, signal);
}

function watchPixelRatio(onChange: () => void, signal?: AbortSignal): void {
  if (signal?.aborted === true) return;
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  const listener = (): void => {
    signal?.removeEventListener('abort', stop);
    onChange();
    watchPixelRatio(onChange, signal);
  };
  // Removed by hand rather than through a `signal` option: happy-dom's `MediaQueryList` drops the
  // options argument, and there each `change` listener holds a window `resize` listener of its own.
  const stop = (): void => query.removeEventListener('change', listener);
  query.addEventListener('change', listener, { once: true });
  signal?.addEventListener('abort', stop);
}

/** How far past its prop a flame's halo shows outdoors, in meters, the widest at its fullest. */
const OUTDOOR_HALO_REACH = (Math.max(...Object.values(PROP_LIGHT_PRESETS).map(({ halo }) => halo)) * OUTDOOR_FLAME.halo) / 2 + OUTDOOR_FLAME.lift;

/** Disposes a departing body, then what its going made. */
function letGo(body: DepartingBody): void {
  disposeSubtree(body.state.node);
  body.end?.();
}

/** The sun's static layer a sector's placement casts on, taking turns by index, so each part of a capture draws about a quarter of them. */
function staticShadowLayer(placementIndex: number): number {
  return STATIC_SHADOW_LAYERS[placementIndex % STATIC_SHADOW_LAYERS.length]!;
}

/**
 * Where the scene's sounds go: each combat moment, footstep, and dreamer's action, the nightmares
 * standing, the fallen dragged, what is handled, and the space left behind.
 */
export interface SceneSoundSink extends HandlingSoundSink {
  /** The bodies that step audibly, and where in each gait clip their feet come down. */
  readonly footsteps: FootstepSounds;
  sound(event: CombatSound): VoiceHandle | undefined;
  /** A fight changing its boss's chamber, heard from the point it changes round: its rocks beginning to topple, or the sea to take the beach. */
  chamberChanged(boss: BossKindId, moment: 'rockfall' | 'tide', at: Point): void;
  /** A firework lit at a point, bursting at each of `burstsAt`, in seconds from now. */
  fireworkLit(at: Point, burstsAt: readonly number[]): void;
  /** A pile of coins let go to land at a point, each coin after one of `landsIn`, in seconds from now. */
  coinsThrown(at: Point, landsIn: readonly number[]): void;
  /** The nightmares drawn standing this frame, which a flier's wings sound at. */
  standing(sightings: readonly Sighting[]): void;
  /** The fallen dreamers held on a rope and drawn lying this frame, which a drag's scrape sounds at. */
  dragged(drags: readonly Drag[]): void;
  /** Stops every sound at a body, scheduled or playing, as the player leaves the space. */
  silenceSpace(): void;
}

/**
 * The kinds that rise from the ground at their boss's call, in grave light: every kind a boss brings
 * into its fight but the summoned kinds, which fly out of a niche or rise from a bud's burst.
 */
const GRAVE_SUMMONS: ReadonlySet<MonsterKindId> = new Set(BOSS_KIND_IDS.flatMap((id) => bossSummons(BOSS_MOVES[id])).filter((kind) => !isSummonedKindId(kind)));

/** How much of its feed a summon stays whole for, through frame 15 of its 24 where the mandibles part, before it fades. */
const FEED_HELD_SHARE = 15 / 24;

/** How many heavy bodies are heard walking at once, the nearest ones. Past them the farthest go unheard, whole, so no rhythm loses single steps. */
const HEAVY_WALKERS_HEARD = 6;

/**
 * How much of a heavy body its gait clip draws before its feet are heard. A nightmare's loop starts
 * anywhere in its cycle, so in the first frames a contact would sound of a foot not lifted yet.
 */
const GAIT_HEARD_SHARE = 0.7;

/** A heavy body walking within hearing this frame. */
interface HeavyWalker {
  id: string;
  at: Point;
  steps: HeavySteps;
  /** How far it is from the player. */
  meters: number;
  /** dB off its feet's level where one came down this frame. */
  gainDb: number | undefined;
}

/** How far the shade under a body reaches, in the body's own radii. */
const BODY_SHADE_RADII = 1.4;
/** What is left of that shade's reach and darkness under the noon sun. The sun casts a shadow of the body there, and a whole shade would read as a second one. */
const SUNLIT_SHADE = { reach: 0.65, darkness: 0.45 } as const;

/** The companion kind a summon's character model is, which it is heard by. */
const companionKindOf = (modelId: string): CompanionKind | undefined => (isCompanionKind(modelId) ? modelId : undefined);
/** The model a boss's rock lies as once it came down. */
const FALLEN_ROCK = BOSS_MOVES.sunmane.charge.rocks.down;
/** The nightmare kind each character model is drawn for. */
const MONSTER_KIND_BY_MODEL = new Map<string, MonsterKindId>(MONSTER_KIND_IDS.map((id) => [MONSTER_KINDS[id].characterModelId, id]));

function isEgg({ kind, characterModelId }: EntityRenderState): boolean {
  const monster = kind === 'monster' ? MONSTER_KIND_BY_MODEL.get(characterModelId) : undefined;
  return monster !== undefined && isEggKindId(monster);
}

/** Whether the body is an egg that something stirred, which its gait tells. */
function isStirred(state: EntityRenderState): boolean {
  return isEgg(state) && state.gait === 'run';
}

/** Whether the body is a nightmare of a kind that lies in wait. */
function liesInWait({ kind, characterModelId }: EntityRenderState): boolean {
  const monster = kind === 'monster' ? MONSTER_KIND_BY_MODEL.get(characterModelId) : undefined;
  return monster !== undefined && monsterKind(monster).hidesIn !== undefined;
}

/**
 * Whether the body lies hidden: one that lies in wait, at rest. Its gait tells, a walk as long as it
 * lies and no longer from when it starts to come out (see "Threat" in `packages/core/AGENTS.md`).
 */
function liesHidden(state: EntityRenderState): boolean {
  return state.gait === 'walk' && liesInWait(state);
}

/** What three's typings leave out of a program: whether it has linked, asked without waiting for it. */
type LinkingProgram = THREE.WebGLProgram & { isReady(): boolean };

/**
 * Takes the first use of every program linked, which reads its link log and its uniforms from the GPU
 * process. In play that read waits milliseconds behind whatever the page paints. The read of a program
 * still linking, as another model's may be, would stand until it has, which takes up to 0.3 s.
 */
function takeFirstUses({ info }: Pick<PrewarmRenderer, 'info'>): void {
  for (const program of (info.programs ?? []) as LinkingProgram[]) if (program.isReady()) program.getUniforms();
}

/** What a sound at a body goes by: what kind of body it is, a nightmare's or a companion's kind, a dreamer's people, and what its hands hold. */
export interface SoundSubject {
  kind: ClientEntity['kind'];
  monsterKind: SoundBodyKind | undefined;
  /** A dreamer's people, whose voice they speak in. */
  people: People | undefined;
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
  /** Whether something opaque hides the world, so its loading work need not keep to a frame's budget. */
  unseen = false;

  private readonly assets: ModelAssets;
  private readonly registry: ModelRegistry;
  private readonly now: () => number;
  /** The wall clock the world clock and the sun run on, since a laptop's sleep can pause the page's monotonic clock. */
  private readonly wallNow: () => number;
  private readonly sun = new SunSnapshots();
  /** The sky above and the ground's bounce below, so no side of anything drops to black. */
  private readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  /**
   * The pools of the flames: a fixed set, so the scene's light count, and with it every shader program,
   * never changes from space to space. Flames standing close together share one where a room holds more
   * flames than the set has lights, and outdoors the nearest the focus take one each. The ones without a
   * flame to light stand at 0.
   */
  private readonly propLights = Array.from(
    { length: PROP_LIGHT_POOL_SIZE },
    () => new THREE.PointLight(PROP_LIGHT_COLOR, 0, PROP_LIGHT_DISTANCE, PROP_LIGHT_DECAY),
  );
  /** Where a flame burns this frame, read off its halo. */
  private readonly flamePosition = new THREE.Vector3();
  /** The light falling in through a room's door, by the clock. */
  private readonly doorSpill = new THREE.SpotLight(0xffffff, 0, DOOR_SPILL.distance, DOOR_SPILL.angle, DOOR_SPILL.penumbra, DOOR_SPILL.decay);
  /**
   * Every halo is drawn with this one material, made with the first, and never freed: leaving a room
   * releases no program that the next one compiles again.
   */
  private haloMaterial: THREE.SpriteMaterial | undefined;
  /** The flames each pool light lights, which during a held swap are still the outgoing space's. */
  private sharedLights: SharedLight[] = [];
  /** Where the skylights the pool lights first hang, which during a held swap are still the outgoing space's. */
  private skylights: Skylight[] = [];
  private readonly daylitSurfaces = new DaylitSurfaces();
  /** Whether a body on screen carried a light as the pool was last shared out. */
  private lightCarried = false;
  /** The flames outdoors in the space being built, each from the moment its placement is built until its sector leaves. */
  private flames: OutdoorFlame[] = [];
  /** The flames outdoors the pool lights, which during a held swap are still the outgoing space's. */
  private litFlames: readonly OutdoorFlame[] = [];
  /** Whether the space on screen has a door its light falls in through. */
  private litDoor = false;
  /** Holds the flames steady. */
  private readonly reducedMotion: boolean;
  /** Where the sun casts its shadows from now. */
  private readonly shadowDirection = new THREE.Vector3(0, 1, 0);
  /** Retained so `repositionSun` can re-center the shadows without recomputing the day/night state. */
  private sunIntensity = 0;
  /** How strongly the sun casts shadows here (`castStrength`), 0 in a room. */
  private sunlit = 0;
  private readonly sunColor = new THREE.Color();
  /** The hemisphere fill's intensity by the light table, before the night floor lifts it (`floorFill`). */
  private hemisphereBase = 0;
  /** Holds every sector group and entity of the space on screen. */
  private spaceRoot = new THREE.Object3D();
  /** The outgoing space, parked on screen during a held swap. */
  private previousRoot: THREE.Object3D | undefined;
  /** The contact maps of the outgoing space's grounds, still on screen with it. */
  private previousContacts: SectorContacts[] = [];
  /** The player's body in the outgoing space, still on screen with it, which their portraits show until the reveal. */
  private previousPlayer: EntityRenderState | undefined;
  private pendingPlayerReveal = false;
  /** Which tick the last reveal came after. */
  private revealedAfterTick: number | undefined;
  private readonly sectors = new Map<string, DrawnSector>();
  /** Sectors held undrawn beside the drawn ones (`holdBeside`), by name. */
  private readonly besideViews = new Map<string, SectorView>();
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
  private readonly contactMaps = new ContactMaps();
  /** Sectors whose contact map may no longer show what stands on them. */
  private readonly contactsDue = new Set<string>();
  /** The sector a reveal shows the player in, whose map the next frame draws whatever else it does. */
  private contactsRevealed: string | undefined;
  /** The script the last tick spent on loading work, in milliseconds, and whether the frame has since captured any of the sun's snapshots. */
  private loadingMs = 0;
  private sunCaptured = false;
  /** Whether `prewarm` has loaded every model it can, so one still missing has failed. */
  private modelsLoaded = false;
  /** The models settled since the scene last put in what waited for them (`placeArrivals`), by stem: whether each came, or was given up on. */
  private readonly arrivals = new Map<string, boolean>();
  /** Whether one of the arrivals is being put in now, so what waited for it is drawn as it is, the box of one given up on included. */
  private placing = false;
  /** The registry's object models by id, which every frame asks for while models are still to come. */
  private readonly objectRules: ReadonlyMap<string, ObjectModelRule>;
  /** The order the models load in, once they are streamed (`streamModels`). Without it, as in the editor, `prewarm` loads the whole pack. */
  private modelOrder: ModelOrder | undefined;
  /** What the player will see where they are about to join, by how far off it is, and whether they wait for it. */
  private joining: { stems: Map<string, number>; waited: boolean } | undefined;
  /** Whether a model was put in since the sun last captured any for it, and when that was (`shadeArrivals`). */
  private shadowsDue = false;
  private shadedAt = Number.NEGATIVE_INFINITY;
  /** The stems of the models that fade out as they leave, the nightmares' and the drops', and of those a see-through spot can open, every placement's. */
  private readonly fadingStems: ReadonlySet<string>;
  private readonly standingStems: ReadonlySet<string>;
  /** What each curtain of a bed is drawn as, by its object model. */
  private readonly curtains: ReadonlyMap<string, ModelDrawn>;
  /** The character models a bed is made for. */
  private readonly bedded: ReadonlySet<string>;
  /**
   * A restored context has lost every contact map and every program compiled so far. In play the programs
   * compile again here, except those of what is drawn from a pool, such as the combat effects. Compiling one
   * of those takes an item from its pool, which may be one on screen, so each compiles as it is next drawn.
   */
  private readonly restored = new RestoredContext(() => {
    for (const name of this.grounds.keys()) this.contactsDue.add(name);
    this.groundPrograms.clear();
    this.firstDraws.restart();
    const compiler = this.compiler;
    if (compiler === undefined) return;
    if (this.prewarming) this.restoredInPrewarm = true;
    else void Promise.all([this.compileKept(compiler), this.compileModels(compiler), this.compileFades(compiler)]);
  });
  private readonly bodyShades = new BodyShades();
  /** What the water does round whoever stands in it. */
  private readonly wading = new Wading();
  /** What brought a new program as it came, until its first draw. */
  private readonly firstDraws = new FirstDraws(disposeSubtree);
  /** When all an entry waits for was first here, and for how many frames in a row it has been with the GPU keeping up, while the world is unseen. */
  private entrySettling: { sinceMs: number; frames: number } | undefined;
  /** The spots open round the player and their target, which during a held swap are still in the outgoing space. */
  private readonly occluders = new FadeOccluders(SIGHT_POINTS.length);
  private readonly grass = new GrassSpring();
  /** The batches whose lean the plants placed as models read (`yielding.ts`), among the grass's, and whether one that leaned has gone since they were written. */
  private readonly plants = new Set<GrassBatch>();
  private plantsGone = false;
  private readonly bending = new Map<GrassBatch, THREE.InstancedBufferAttribute[]>();
  /** How much of each tile of turf is drawn. */
  private turfShare = 1;
  /** The look's clock, as the wind that sways the grass reads it. */
  private readonly wind = { value: 0 };
  /** One bending copy of each material the flowers are drawn with, shared by every batch and never freed. */
  private readonly bendingMaterials = new Map<THREE.Material, THREE.Material>();
  /**
   * One mesh of each kind play builds with a material of its own and disposes, a ring and a sector's
   * turf, drawn nowhere and kept for its program. three frees a program with the last material that drew
   * with it. Without them, a ring dropped after the last one went, or turf met after a room, would
   * compile its shader again. The ground's depth under the turf draws with one material never freed, and
   * is here only for `prewarm` to compile.
   */
  private readonly programKeepers = [
    groundRingMesh(PRESS_MARKER_RADIUS, SELECTION_RING_COLOR),
    new THREE.InstancedMesh(new THREE.PlaneGeometry(), turfMaterial(new SectorContacts(), this.wind), 1),
    groundDepthMesh(UNIT_RECT),
  ];
  /** What compiles the programs `prewarm` cannot know of before play, the grounds'; `undefined` until `prewarm` is given a renderer. */
  private compiler: PrewarmRenderer | undefined;
  /**
   * By program key, each ground program asked for, whether it has compiled, and the ground drawn
   * nowhere that keeps it, never freed, as `programKeepers` keep theirs. A ground's program depends on
   * the materials its field carries, which no sector says until it arrives, so `prewarm` cannot
   * compile them.
   */
  private readonly groundPrograms = new Map<string, { ready: boolean; keeper: THREE.Mesh }>();
  /** By base, how a hand's model reaches into grass, measured once each; `undefined` for a model with no mesh. */
  private readonly heldReaches = new Map<string, GrassReach | undefined>();
  /** By `LootMarkers.lying`'s key, how a drop's model reaches into grass, measured once each; `undefined` for a model with no mesh. */
  private readonly lyingReaches = new Map<string, GrassReach | undefined>();
  /** How far the water has run by the look's clock, as every ground reads it. */
  private readonly groundFlow = { value: waterFlow(0) };
  /** What the look's shaders read. During a held swap it stays the outgoing space's, as the light does. */
  private readonly look: LookClock;
  private readonly entityStates = new Map<string, EntityRenderState>();
  /** By each model's `SHEATHE_CLIP` and `DRAW_CLIP`, the clip cut to the upper body that plays it (`upperBodyLayer`), made once per model, since every body of a model shares its clips. */
  private readonly upperBodyLayers = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();
  /** By each model's one-shot clip, the clip cut to the torso that plays it over moving legs (`torsoLayer`), or `undefined` for a clip without one, made once per model. */
  private readonly torsoLayers = new WeakMap<THREE.AnimationClip, THREE.AnimationClip | undefined>();
  /** The gaits of the bodies in the scene with what the hands hold (`gaitClip`). */
  private readonly joinedGaits = new JoinedGaits();
  /** Every image a dressed body draws, a layer each, kept for the scene's life. */
  private readonly wardrobeTextures = new WardrobeTextures();
  /** The one material every dressed body draws with, never disposed. */
  private readonly wardrobeMaterial = new WardrobeMaterial(this.wardrobeTextures);
  /** Each worn piece loaded so far, by stem; `null` for one that failed to load or has no skinned mesh to wear. */
  private readonly wornModels = new Map<string, THREE.Object3D | null>();
  /** Each NPC's tool loaded so far, by stem, of which a hand holding it hangs a copy (`hangHeldProps`); `null` for one that failed to load. */
  private readonly heldTools = new Map<string, THREE.Object3D | null>();
  /** The NPCs' tools still loading, by stem. */
  private readonly toolsLoading = new Set<string>();
  /** Where in its `Idle` each character model carries its calm gesture, in seconds, by model id (`IdleGesture`). */
  private readonly gestureSpans: ReadonlyMap<string, GestureSpan>;
  /** The worn pieces still loading, by stem. */
  private readonly wearing = new Set<string>();
  /** Those of them whose load waits until the player joins no more (`requestWear`). */
  private readonly wearHeld = new Set<string>();
  private prewarming = false;
  /** Whether a lost context came back since `prewarm` last began to compile, which then compiles all of it once more before it ends. */
  private restoredInPrewarm = false;
  /** The bodies waiting to be dressed, by entity id, in the order they were queued. */
  private readonly dressing = new Map<string, DressingJob>();
  /** The bodies crumbling or fading out of the scene, no entities of it any more (`depart`). */
  private departing: DepartingBody[] = [];
  private readonly handlingSounds = new HandlingSounds(
    () => this.sceneClock,
    () => this.soundSink,
  );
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
  /** The share of the target's Health its bar shows; `undefined` shows what the bar would show of anyone. */
  private targetHealth: number | undefined;
  /** The shares the bars of the dreamers near the player show. Anyone else's shows the middle of their condition's band. */
  private nearbyHealth: ReadonlyMap<string, number> = new Map();
  /** The entity a mouse points at. */
  private pointed: string | undefined;
  /** The player's level, which the color of a nightmare's name is read against. */
  private ownLevel = 1;
  /** The faint ring under each nightmare lined up behind the target, by id in the queue's order. */
  private queueRings = new Map<string, THREE.Mesh>();
  /** The dotted trail from the target through the queue, in the space's coordinates, drawing with a ring's settings. */
  private readonly queueTrail: DottedTrail;
  /** The faint ring under each drop the pickup queue walks to, but the first while the press ring stands under it, by id in the queue's order. */
  private pickupRings = new Map<string, THREE.Mesh>();
  /** The dotted trail from the drop the pickup queue walks to through those queued after it. */
  private readonly pickupTrail: DottedTrail;
  /**
   * The rings presses dropped, the one held last and those still lifting away. They hang on the
   * scene rather than the space root, so a press held through a door keeps its ring.
   */
  private pressMarkers: PressMarker[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private ground: (() => SpaceCollision) | undefined;
  /** The places to sit on in the space entered, which a seated body is drawn on and a press picks; none before a space is entered. */
  private seats: () => readonly PlacedSeat[] = () => [];
  /** The world clock as last told, and when; `undefined` holds the light at noon. */
  private clock: WorldClockReading | undefined;
  /** The floor of the room being built, which a voice from its door is shown just beyond and an effect's marks keep to; `undefined` outdoors. */
  private room: Rect | undefined;
  /** The interior light level of the space being built; `undefined` under the sky. */
  private spaceBrightness: number | undefined;
  /** The level lighting what is on screen, which during a held swap is still the outgoing space's. */
  private litBrightness: number | undefined;
  /** Whether a nightmare fights the player, as the `fight` frames last said in this space. */
  private fightOn = false;
  /** How far the room's light has risen toward a boss's fight's (`BOSS_FIGHT_LIGHT`), from 0 to 1. */
  private fightLight = 0;
  private sceneClock = 0;
  private cameraFollowId: string | undefined;
  private focus = new THREE.Vector3();
  /** The clock reading the sun was last asked for at. */
  private sunReading: WorldClockReading = { worldSeconds: NOON_WORLD_SECONDS, atMs: 0 };
  /** The reading the last frame drawn showed the sun at, `undefined` before the first. */
  private drawnSunReading: WorldClockReading | undefined;
  /** Scratch for `repositionSun`, which runs once a frame behind the camera follow. */
  private readonly shadowCenter = new THREE.Vector3();
  private readonly earlierSun = new THREE.Vector3();
  private readonly laterSun = new THREE.Vector3();
  /** What the render under way left out (`cullFor`), shown again after it. */
  private readonly culled: THREE.Object3D[] = [];
  /** When a nightmare in view last began its big gesture, on the scene's clock (`stepRestGesture`). */
  private restGestureAt = Number.NEGATIVE_INFINITY;
  /** The bodies whose clips last moved on without drawing them (`pausesPose`), held at rest until posed again. */
  private readonly unposed = new Set<string>();
  private readonly cullView = new OBB();
  private readonly cullSweep = new OBB();
  private readonly cullBox = new THREE.Box3();
  private readonly cullSphere = new THREE.Sphere();
  private readonly cullMatrix = new THREE.Matrix4();
  // Scratch vectors.
  private readonly sunPosition = new THREE.Vector3();
  private readonly sunTargetPosition = new THREE.Vector3();
  /** The world's lights as the portrait pass found them, which it puts back after (`drawPortraits`). */
  private readonly worldLights = {
    key: 0,
    keyColor: new THREE.Color(),
    keyPosition: new THREE.Vector3(),
    keyShadow: 0,
    second: 0,
    fill: 0,
    sky: new THREE.Color(),
    ground: new THREE.Color(),
    props: new Array<number>(PROP_LIGHT_POOL_SIZE).fill(0),
    doorSpill: 0,
    lookReach: 0,
  };
  private zoomFactor = 1;
  /** The scale a splash shot is framed at, which outranks the zoom until the player lands. */
  private shotScale: number | undefined;
  /** The stage framed in place of a shot or the player (`frameStage`). */
  private stage: StageFraming | undefined;
  private aspect = 1;
  /** The viewport's height in CSS pixels, once the host has told it. */
  private viewportHeight: number | undefined;
  /** How many times its size in meters the overlay art is drawn: the plaques, the floating combat text, and the bubbles. */
  private overlayScale = 1;
  /** The entity whose body each portrait of the HUD shows. */
  private readonly portraitSubjects: Record<PortraitSlot, string | undefined> = {
    own: undefined,
    target: undefined,
    targetOfTarget: undefined,
    carrier: undefined,
    body: undefined,
    nearby: undefined,
  };
  private portraitPass: PortraitPass | undefined;
  /** Whether the portraits' renders are under way (`cullFor`). */
  private portraying = false;
  private readonly effects: CombatEffects;
  /** The sea on the beach a boss in view keeps. */
  private readonly sea = new Sea();
  /** The drops lying on the ground for the player. They hang on the scene and go with each new space. */
  private readonly loot: LootMarkers;
  private readonly fireworks: Fireworks;
  private readonly auras: EliteAuras;
  /** The ropes the fallen are dragged by. They hang on the scene and go with each new space. */
  private readonly ropes = new Ropes();
  /** The "ha"s a laughing dreamer gives off and the tears a crying one sheds. They hang on the scene and are given out again each frame. */
  private readonly expressions: ExpressionMarks;
  private readonly questMarkers: QuestMarkers;
  /** The glints on the things a quest asks the player to handle. */
  private readonly glints: ThingGlints;
  private readonly smoke: Smoke;
  private readonly clockHands = new ClockHands();
  private readonly roosts = new Roosts({
    hang: (id, characterModelId, at, facing) => this.hangSleeper(id, characterModelId, at, facing),
    remove: (id) => this.removeEntity(id),
    hand: (from, to, home) => this.handBody(from, to, home),
    drawnAt: (id) => {
      const { x, z } = this.entityStates.get(id)!.node.position;
      return { x, z };
    },
    fights: (id) => {
      const state = this.entityStates.get(id);
      return state !== undefined && (state.gait === 'run' || state.oneShot !== undefined || state.condition === 'fallen');
    },
    inView: (at) => distance(this.focus, at) <= this.viewReach() + ROOST_VIEW_MARGIN,
    standing: (characterModelId) =>
      [...this.entityStates.values()]
        .filter((state) => state.kind === 'monster' && state.characterModelId === characterModelId && !drivenOff(state) && !this.roosts.owns(state.id))
        .map(({ position }) => position),
  });
  /** The placements on their way to another model. */
  private readonly moves: PlacementMoves;
  private readonly covers: BedCovers;
  /** The curtains drawn before a sleeper, by `curtainKey`. */
  private readonly drawnCurtains = new Set<string>();
  /** The gates still to fall shut for the player, by their thing's id, which wait until nobody stands in their way (`standsOn`). */
  private readonly heldOpen = new Map<string, { drawn: DrawnSector; thing: Thing }>();
  /** How each thing stands for the player, by its id, as the session last said. */
  private thingStandings: ReadonlyMap<string, ThingStanding> = new Map();
  /** The plates that say a refusal where the player looks (`RefusalPlates`). They hang on the scene and go with each new space. */
  private readonly refusals: RefusalPlates;
  /** The mark each carrier of a quest shows the player, an NPC or a fixture by its carrier id, as the session last said. */
  private questMarkerOf: ReadonlyMap<string, QuestMarker> = new Map();
  /** Scratch for measuring a fixture's or a seat's model as drawn. */
  private readonly fixtureBounds = new THREE.Box3();
  /** Where the screen shake puts the camera off where the rig placed it. */
  private readonly shake = new THREE.Vector3();
  /** Where the scene's sounds go; none in the editor. */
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
    this.gestureSpans = new Map(
      registry.characterModels.flatMap(({ id, idleGesture }) =>
        idleGesture === undefined ? [] : [[id, { from: idleGesture.from / CLIP_FRAMES_PER_SECOND, to: idleGesture.to / CLIP_FRAMES_PER_SECOND }]],
      ),
    );
    this.objectRules = new Map(registry.objectModels.map((rule) => [rule.id, rule]));
    this.fadingStems = new Set([
      ...Object.values(MONSTER_KINDS).flatMap(({ characterModelId }) => modelForCharacter(registry, characterModelId)?.stem ?? []),
      ...[...registry.groundModels, ...registry.trophyModels].map(({ stem }) => stem),
      ...registry.wardrobe.map(({ ground }) => ground),
      ...(registry.coinModels === undefined ? [] : [registry.coinModels.coin, registry.coinModels.pouch]),
    ]);
    this.standingStems = new Set([
      ...registry.objectModels.flatMap(({ model, cover }) => [model.stem, ...(cover === undefined ? [] : [cover.stem])]),
      ...registry.movements.map(({ stem }) => stem),
    ]);
    this.curtains = new Map(registry.objectModels.flatMap(({ id, drawn }) => (drawn === undefined ? [] : [[id, drawn]])));
    this.bedded = new Set(registry.objectModels.flatMap(({ cover, drawn }) => [cover, drawn].flatMap((thing) => thing?.sleeper ?? [])));
    this.reducedMotion = reducedMotion;
    this.look = new LookClock(reducedMotion);
    this.now = now;
    this.wallNow = wallNow;
    this.groundRasterizer = groundRasterizer;
    this.scatterer = scatterer;
    this.aspect = aspect;
    const bounds = frustumBounds(ORTHO_RIG.defaultScale, aspect);
    this.camera = new THREE.OrthographicCamera(bounds.left, bounds.right, bounds.top, bounds.bottom, ORTHO_RIG.nearClip, ORTHO_RIG.farClip);
    this.configureDoorSpill();
    const makeTrail = (): DottedTrail =>
      new DottedTrail(this.scene, groundRingMaterial(SELECTION_RING_COLOR, RING_OPACITY * QUEUE_RING_OPACITY_SHARE), (point) => this.groundHeight(point));
    this.queueTrail = makeTrail();
    this.pickupTrail = makeTrail();
    this.loot = new LootMarkers(
      OVERLAY_ORIENTATION,
      (contents) => {
        const model = this.groundModelOf(contents);
        if (model !== undefined) enableShadows(model, MOVING_SHADOW_LAYER);
        return model;
      },
      (loot, amount) => {
        const pile = this.coinPile(loot, amount);
        if (pile !== undefined) enableShadows(pile.root, MOVING_SHADOW_LAYER);
        return pile;
      },
      () => (this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId)?.position),
      reducedMotion,
      this.occluders.hang,
      (at, landsIn) => this.soundSink?.coinsThrown(at, landsIn),
    );
    this.fireworks = new Fireworks(OVERLAY_ORIENTATION, reducedMotion);
    this.auras = new EliteAuras(reducedMotion);
    this.expressions = new ExpressionMarks(OVERLAY_ORIENTATION, reducedMotion, this.occluders.hang);
    this.questMarkers = new QuestMarkers(OVERLAY_ORIENTATION, this.occluders.hang);
    this.glints = new ThingGlints(reducedMotion, this.occluders.hang);
    this.smoke = new Smoke(reducedMotion, this.occluders.hang);
    this.moves = new PlacementMoves(assets, registry, this.occluders, this.sun, {
      clock: () => this.sceneClock,
      atOnce: () => this.reducedMotion || this.effects.stalled(this.now()),
      isHere: (modelId) => this.modelReach(modelId) !== undefined,
      markContactsDue: (sector) => this.markContactsDue(sector),
      setsOut: (sector, index) => this.dropGlints(this.sectors.get(sector)!, index),
      landed: ({ node, placement }) => {
        if (placement.modelId === FALLEN_ROCK) this.effects.rockLands(node.getWorldPosition(new THREE.Vector3()), headingVector(heading(placement.yaw + 90)));
      },
      over: (sector, index) => this.takeUp(this.sectors.get(sector)!, index),
    });
    this.covers = new BedCovers(assets, registry, this.moves);
    this.refusals = new RefusalPlates(OVERLAY_ORIENTATION, reducedMotion);
    this.effects = new CombatEffects(
      {
        body: (entityId) => this.entityStates.get(entityId),
        bodies: () => this.entityStates,
        playerId: () => this.cameraFollowId,
        playOneShot: (entityId, oneShot, landsIn) => {
          const state = this.entityStates.get(entityId);
          if (state === undefined || (oneShot === 'flinch' && (this.comesOut(state) || this.liesInBed(state)))) return undefined;
          return this.playOneShot(state, oneShot, landsIn);
        },
        lungeStrikeIn: (entityId) => {
          const state = this.entityStates.get(entityId);
          return state === undefined ? undefined : this.lungeStrikeIn(state);
        },
        paceLunge: (entityId, strikesIn) => {
          const state = this.entityStates.get(entityId);
          if (state !== undefined) this.paceLunge(state, strikesIn);
        },
        endOneShot: (entityId) => {
          const state = this.entityStates.get(entityId);
          if (state?.oneShot !== undefined && !state.oneShot.held) this.endOneShot(state);
        },
        oneShotStrike: (entityId, oneShot) => {
          const state = this.entityStates.get(entityId);
          const clip = state === undefined ? undefined : this.bodyClip(state, (names) => resolveOneShotClipName(oneShot, names));
          return clip === undefined ? undefined : strikeDelay(clip, state!.characterModelId);
        },
        oneShotSeconds: (entityId, oneShot) => {
          const state = this.entityStates.get(entityId);
          return state === undefined ? undefined : this.bodyClip(state, (names) => resolveOneShotClipName(oneShot, names))?.duration;
        },
        oneShotOf: (entityId) => this.entityStates.get(entityId)?.oneShot?.kind,
        liesInBed: (entityId) => {
          const state = this.entityStates.get(entityId);
          return state !== undefined && this.liesInBed(state);
        },
        budModel: () => this.budModel(),
        sayCombatText,
        nameReach: (entityId) => this.nameReach(entityId),
        overlayScale: () => this.overlayScale,
        now: () => this.now(),
        sound: (event) => this.soundSink?.sound(event),
        audible: () => this.audible(),
        groundHeight: (point) => this.groundHeight(point),
        groundSlope: (point) => this.groundSlope(point),
        floor: () => this.room,
        shoreAt: (x) => this.sea.lineAt(x),
        splash: (at, scale) => this.sea.splash(at, scale, this.now()),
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
      this.fireworks.root,
      this.refusals.root,
      this.ropes.root,
      this.expressions.root,
      this.bodyShades.root,
      this.wading.root,
      this.firstDraws.root,
      this.spaceRoot,
    );
    // The portraits draw under the world's own lights, retuned for the pass, so their light count and programs are the world's.
    for (const light of [...this.sun.suns, this.fill, ...this.propLights, this.doorSpill]) {
      for (const slot of PORTRAIT_SLOTS) light.layers.enable(PORTRAIT_LAYERS[slot]);
    }
    this.scene.onBeforeRender = (_renderer, _scene, camera) => this.cullFor(camera);
    this.scene.onAfterRender = () => this.uncull();
    // What shows past the world's edge, tinted with the light by `relight`.
    this.scene.background = new THREE.Color();
    this.scene.fog = this.look.fog;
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

  /** Draws this much of the turf, and the clouds' shadows or none, wherever the scene goes from here. */
  setDetail({ turfShare, clouds }: Pick<Detail, 'turfShare' | 'clouds'>): void {
    this.turfShare = turfShare;
    this.look.clouds = clouds;
    for (const ground of this.grounds.values()) {
      for (const tile of ground.scatter?.turf ?? []) thinTurf(tile, turfShare);
    }
  }

  /** Whether a space entered waits hidden for the player's body to land in it, or was revealed since the last tick. */
  get changingSpace(): boolean {
    return this.pendingPlayerReveal || this.revealedAfterTick === this.ticks;
  }

  /** Frames a stage and lights it, until another space or shot is framed. */
  frameStage(stage: StageFraming | undefined): void {
    this.stage = stage;
    this.camera.near = stage?.near ?? ORTHO_RIG.nearClip;
    this.applyFraming();
    this.focusCamera(stage === undefined ? this.focus : new THREE.Vector3(stage.focus.x, stage.focus.y, stage.focus.z));
  }

  /** Frames a shot with no player to follow: the camera looks at `focus` on the ground at `scale`, whatever the zoom. */
  frameShot(focus: Point, scale: number): void {
    if (this.stage !== undefined) this.frameStage(undefined);
    this.shotScale = clampedScale(scale);
    this.applyFraming();
    this.focusCamera(new THREE.Vector3(focus.x, 0, focus.z));
  }

  private applyFraming(): void {
    const scale = this.stage?.halfHeight ?? this.shotScale ?? scaleForZoomFactor(this.zoomFactor);
    applyFrustum(this.camera, scale, this.aspect);
    this.overlayScale = this.viewportHeight === undefined ? 1 : overlayMagnification(scale, this.viewportHeight);
    for (const state of this.entityStates.values()) {
      state.namePlaque?.container.scale.setScalar(this.overlayScale);
      state.healthBar?.container.scale.setScalar(this.overlayScale);
    }
    this.loot.setOverlayScale(this.overlayScale);
    this.questMarkers.setOverlayScale(this.overlayScale);
    this.glints.setOverlayScale(this.overlayScale);
    this.refusals.setOverlayScale(this.overlayScale);
  }

  /**
   * Warms the cache, then re-resolves everything still rendering a placeholder. While the models are
   * streamed (`streamModels`) it waits for none of them. Given the renderer,
   * it meanwhile compiles every combat effect's program, the sea's, a drop's, an elite's aura's, a quest
   * mark's, a thing's glint's, a firework's, a rope's, a laugh's and a cry's marks', the wading marks', the contact maps',
   * the bodies' shade's, a ground ring's, and the turf's, which a first use would compile mid-play. Once the
   * models are cached, it compiles every model that is, the flowers, and the pebbles as play draws them, and
   * the programs a fade draws each nightmare's body and each drop's model with, and a see-through spot each
   * placement's. Last, it takes the first use of every program compiled.
   */
  async prewarm(renderer?: PrewarmRenderer): Promise<void> {
    this.prewarming = true;
    if (renderer !== undefined) this.restored.watch(renderer.domElement);
    try {
      do {
        this.restoredInPrewarm = false;
        await this.warmUp(renderer);
      } while (this.restoredInPrewarm);
    } finally {
      this.prewarming = false;
    }
  }

  /** Whether `prewarm` is under way: the models still load and compile, and a body placed meanwhile is a placeholder. */
  get warming(): boolean {
    return this.prewarming;
  }

  private async warmUp(renderer: PrewarmRenderer | undefined): Promise<void> {
    this.compiler = renderer;
    const streams = this.modelOrder !== undefined;
    if (renderer !== undefined) {
      this.questMarkers.loadPictures();
      this.loot.loadPictures();
    }
    await Promise.all([
      streams ? undefined : this.assets.prewarm(),
      renderer === undefined ? undefined : this.effects.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.sea.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.loot.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.fireworks.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.auras.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.questMarkers.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.glints.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.ropes.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.expressions.compile(renderer, this.camera, this.scene),
      renderer === undefined ? undefined : this.compileKept(renderer),
    ]);
    this.modelsLoaded = !streams;
    if (renderer !== undefined) {
      await Promise.all([this.compileModels(renderer), this.compileFades(renderer)]);
      takeFirstUses(renderer);
    }
    this.refreshResolvedModels();
  }

  /**
   * What the scene draws with one mesh or material it keeps: the bodies' shades, the marks round who wades, the
   * contact maps, a ring, and the turf with the ground's depth under it.
   */
  private async compileKept(renderer: ContactCompiler): Promise<void> {
    await Promise.all([
      this.bodyShades.compile(renderer, this.camera, this.scene),
      this.wading.compile(renderer, this.camera, this.scene),
      this.contactMaps.compile(renderer),
      ...this.programKeepers.map((keeper) => renderer.compileAsync(keeper, this.camera, this.scene)),
    ]);
  }

  /**
   * Every model, the flowers, and the pebbles as play draws them, in the world's light, so the first sight
   * of a body, a dressed body, a held item, a drop, a prop, or a meadow compiles nothing mid-play.
   * The models' and the pebbles' materials are the cache's, the flowers' the scene's bending copies, and
   * a dressed body's the scene's one, so each program outlives what drew it here.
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
      ...this.coinPieces(),
      ...this.registry.objectModels.map((rule) => this.assets.object(rule.id)),
      ...this.registry.movements.map((rule) => this.assets.movement(rule.stem)),
      ...this.registry.objectModels.map(({ cover }) => cover && this.assets.movement(cover.stem)),
    ].filter((model) => model !== undefined);
    models.add(this.dressedBody(bakeOutfit([]), new THREE.Skeleton([new THREE.Bone()]), new THREE.Matrix4()), ...loaded);
    enableShadows(models, MOVING_SHADOW_LAYER);
    await renderer.compileAsync(models, this.camera, this.scene);
    disposeSubtree(models);

    const scatter = new THREE.Group();
    this.pebbles(scatter, this.assets.prototypeMeshes(PEBBLE_MODEL_ID) ?? [], [{ x: 0, z: 0, yaw: 0 }]);
    this.flowers(scatter, [{ x: 0, z: 0, color: 0xffffff, height: 0.1 }]);
    await renderer.compileAsync(scatter, this.camera, this.scene);
    disposeSubtree(scatter);
  }

  /**
   * Each model on its own meshes: a nightmare's skinned, as its body draws, and a drop's and a placement's
   * rigid. The box that stands for a placement whose model is missing can hide the player too.
   */
  private async compileFades(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>): Promise<void> {
    const leaving = [
      ...[...new Set(Object.values(MONSTER_KINDS).map((kind) => kind.characterModelId))].map((id) => this.assets.character(id)),
      ...this.groundDrops(),
      ...this.registry.trophyModels.map((rule) => this.assets.trophy(rule.id)),
      ...this.coinPieces(),
    ].filter((model) => model !== undefined);
    const objects = [
      ...this.registry.objectModels.map((rule) => this.assets.object(rule.id)),
      ...this.registry.movements.map((rule) => this.assets.movement(rule.stem)),
      ...this.registry.objectModels.map(({ cover }) => cover && this.assets.movement(cover.stem)),
    ].filter((model) => model !== undefined);
    const placed = [...objects, placementPlaceholder({ width: 1, depth: 1 })];
    await Promise.all([compileFadeOut(renderer, leaving, this.camera, this.scene), this.occluders.compile(renderer, placed, this.camera, this.scene)]);
    for (const model of [...leaving, ...placed]) disposeSubtree(model);
  }

  /**
   * Has the models load by how far off `plan` says each is, each compiled as it comes and put in what
   * waits for it by a later `tick`. What every space needs starts at once.
   */
  streamModels(plan: ModelPlan): void {
    this.modelOrder = new ModelOrder(plan, this.registry);
    this.assets.stream({
      compile: (stem, copy) => this.compileArrival(stem, copy),
      settled: (stem, came) => {
        this.arrivals.set(stem, came);
        if (came) this.wearAgain(stem);
      },
    });
    this.assets.order(new Map(this.sharedStems().map((stem) => [stem, 0])), true);
  }

  /** The stems of every people's body, any of which may come into view anywhere, of how they go with full hands, and of the pebble, which the scatter waits for. */
  private sharedStems(): string[] {
    const bodies = this.registry.peoples.map(({ model }) => modelForCharacter(this.registry, model)?.stem);
    return [...bodies, this.registry.carryGaits?.stem, this.objectStem(PEBBLE_MODEL_ID)].filter((stem) => stem !== undefined);
  }

  private objectStem(modelId: string): string | undefined {
    return this.objectRules.get(modelId)?.model.stem;
  }

  /**
   * Compiles for one model what `compileModels` and `compileFades` do for the whole pack, one use after
   * another, so its programs do not all start in one frame. A model that brought a new program is kept for its
   * first draw (`FirstDraws`). A see-through spot's goes ahead of the rest, since one opens within steps of any
   * tree and draws several programs at once.
   */
  private async compileArrival(stem: string, copy: () => THREE.Object3D): Promise<void> {
    if (this.compiler === undefined) return;
    const { info } = this.compiler;
    const renderer = this.compilerPastSpace(this.compiler);
    const compileOne = async (compile: (model: THREE.Object3D) => Promise<unknown>, soon = false): Promise<void> => {
      const model = stem === this.registry.coinModels?.coin ? coinMesh(copy()) : copy();
      const known = info.programs?.length ?? 0;
      const compiled = compile(model);
      const isNew = (info.programs?.length ?? 0) > known;
      await compiled;
      if (isNew) this.firstDraws.add(model, soon);
      else disposeSubtree(model);
    };
    await compileOne((model) => {
      enableShadows(model, MOVING_SHADOW_LAYER);
      return renderer.compileAsync(model, this.camera, this.scene);
    });
    if (this.fadingStems.has(stem)) await compileOne((model) => compileFadeOut(renderer, [model], this.camera, this.scene));
    if (this.standingStems.has(stem)) await compileOne((model) => this.occluders.compile(renderer, [model], this.camera, this.scene), true);
    if (stem === this.objectStem(PEBBLE_MODEL_ID)) {
      const pebbles = new THREE.Group();
      this.pebbles(pebbles, prototypeMeshesOf(copy()), [{ x: 0, z: 0, yaw: 0 }]);
      await renderer.compileAsync(pebbles, this.camera, this.scene);
      disposeSubtree(pebbles);
    }
    takeFirstUses(this.compiler);
  }

  /**
   * A compiler that leaves the space out as it gathers the scene's lights, which hang beside it, not in
   * it. three walks all it can see of the scene for each compile, which with several lands standing took
   * ten times what a prop's own compile does.
   */
  private compilerPastSpace(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>): Pick<THREE.WebGLRenderer, 'compileAsync'> {
    return {
      compileAsync: (...args) => {
        const { spaceRoot } = this;
        const shown = spaceRoot.visible;
        spaceRoot.visible = false;
        try {
          return renderer.compileAsync(...args);
        } finally {
          spaceRoot.visible = shown;
        }
      },
    };
  }

  /**
   * What every item drop lies as, once each: each base's ground model, and armor and jewelry's for
   * each neutral tier past the first, whose own is its base's, and for each role's line.
   */
  private groundDrops(): (THREE.Object3D | undefined)[] {
    return [
      ...this.registry.groundModels.map((rule) => this.assets.ground(rule.id, 1)),
      ...this.registry.wardrobe.filter((row) => row.tier > 1 || row.line !== undefined).map((row) => this.assets.ground(row.base, row.tier, row.line)),
    ];
  }

  /** What a pile of coins draws, the coin as a pile draws it. */
  private coinPieces(): (THREE.Object3D | undefined)[] {
    const coin = this.assets.coin('coin');
    return [coin === undefined ? undefined : coinMesh(coin), this.assets.coin('pouch')];
  }

  /**
   * The outgoing space is **held on screen** and the incoming one is built hidden, until
   * `placeEntity` places the local player and swaps atomically. Without the hold, a door shows a
   * frame of the new space with no character in it — brief, but exactly the kind of flash that
   * reads as a glitch.
   */
  enterSpace(world: ClientWorld): void {
    this.joining = undefined;
    this.startSpace(true);
    this.askForHeldWear();
    this.ground = () => world.collision;
    this.seats = () => world.seats;
  }

  private startSpace(hold: boolean): void {
    if (this.stage !== undefined) this.frameStage(undefined);
    const own = this.cameraFollowId === undefined ? undefined : this.bubbles.get(this.cameraFollowId);
    this.carriedBubble = hold && own !== undefined ? { request: own.request, expiresAtMs: own.expiresAtMs } : undefined;
    this.heldBubbles = hold ? this.placedBubbles() : undefined;
    this.disposePrevious();
    if (hold) {
      // The held root stays on screen with nothing left to build it, and a zoom or a resize can still widen the view over it before the reveal.
      for (const drawn of this.sectors.values()) this.buildRest(drawn);
      this.previousRoot = this.spaceRoot;
      this.previousContacts = [...this.grounds.values()].map((ground) => ground.contacts);
      this.previousPlayer = this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId);
    } else {
      this.occluders.clear();
      disposeSubtree(this.spaceRoot);
      for (const ground of this.grounds.values()) ground.contacts.dispose();
      this.litBrightness = undefined;
      this.fightLight = 0;
      // Nothing of the space before shows from here, so no frame may show its shadows either.
      this.sun.markDirty(true);
    }
    this.sectors.clear();
    this.flames = [];
    this.besideViews.clear();
    // The ground meshes go with the space root they hang in, as everything else of the space does.
    this.grounds.clear();
    this.dirtyGrounds.clear();
    this.groundGeneration += 1;
    this.scatterDue.clear();
    this.contactsDue.clear();
    this.contactsRevealed = undefined;
    this.grass.clear();
    this.bending.clear();
    this.plantsGone = this.plants.size > 0;
    this.plants.clear();
    this.entityStates.clear();
    this.unposed.clear();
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
    this.sea.clear();
    this.wading.clear();
    this.soundSink?.silenceSpace();
    this.loot.clear();
    this.fireworks.clear();
    this.auras.clear();
    this.ropes.clear();
    this.questMarkers.clear();
    this.glints.clear();
    this.smoke.clear();
    this.clockHands.clear();
    this.roosts.clear();
    this.moves.clear();
    this.covers.clear();
    this.drawnCurtains.clear();
    this.heldOpen.clear();
    this.handlingSounds.clear();
    this.refusals.clear();
    this.selection = undefined;
    this.pointed = undefined;
    this.queueRings.clear();
    this.queueTrail.clear();
    for (const ring of this.pickupRings.values()) disposeSubtree(ring);
    this.pickupRings.clear();
    this.pickupTrail.clear();
    for (const marker of this.pressMarkers) disposeSubtree(marker.mesh);
    this.pressMarkers = [];
    this.cameraFollowId = undefined;
    this.spaceBrightness = undefined;
    this.fightOn = false;
    this.room = undefined;
    this.spaceRoot = new THREE.Object3D();
    this.spaceRoot.visible = !hold;
    this.scene.add(this.spaceRoot);
    this.pendingPlayerReveal = hold;
    // The lights hang on the scene rather than the space root, so they outlive the space and are
    // given to the new one here. A held space keeps the old one's light until the reveal.
    if (!hold) this.lightDrawnSpace();
  }

  /** Disposes the space held on screen, if any, with its spots and its grounds' contact maps, and lets go of the player's body in it. */
  private disposePrevious(): void {
    if (this.previousRoot !== undefined) this.occluders.clear();
    disposeSubtree(this.previousRoot);
    this.previousRoot = undefined;
    for (const contacts of this.previousContacts) contacts.dispose();
    this.previousContacts = [];
    this.previousPlayer = undefined;
  }

  /**
   * Atomic swap once the local player lands: drop the held space and show the new one. The ground
   * under the player and what grows on it are placed first, here and now, and its contact map is drawn
   * before the next render, so the space never appears on a flat or bare floor.
   */
  private revealHeldSpaceIfPending(at: Point): void {
    if (!this.pendingPlayerReveal) return;
    this.paintGroundNow(at);
    this.contactsRevealed = this.sectorUnder(at)?.name;
    this.disposePrevious();
    this.heldBubbles = undefined;
    this.spaceRoot.visible = true;
    // No frame may show the held space's shadows over the new one.
    this.sun.markDirty(true);
    this.pendingPlayerReveal = false;
    this.revealedAfterTick = this.ticks;
    // Here rather than at `enterSpace`, which would rescale the splash still on screen until now.
    this.shotScale = undefined;
    this.applyFraming();
    // Applied in the same frame the new space becomes visible, so the light change and the geometry
    // change land together rather than one flashing ahead of the other.
    this.litBrightness = this.spaceBrightness;
    this.fightLight = this.bossFights() ? 1 : 0;
    this.lightDrawnSpace();
    this.relight();
  }

  /**
   * Draws a sector at its origin, replacing one already drawn under the same name. Its ground is
   * rasterized off the frame, and the ground drawn so far stays until the new one arrives. A sector
   * entering in play (`spreadsNow`) has its view, ground, and light registered now and its placements
   * queued. They are built before the first render that could show them (`buildInReach`), or else a
   * step at a time within the frame's budget (`workSectors`). One with a model that failed to load, whose reach
   * is unknown, or that replaces one drawn under its name, is built now.
   */
  addSector(sector: SectorView, outdoorDoorIds: readonly string[] = []): void {
    const queued = this.spreadsNow() && !this.sectors.has(sector.name);
    this.disposeSector(sector.name);
    this.besideViews.delete(sector.name);
    const origin = sectorOrigin(sector);
    const group = new RestingObject();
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
      seats: [],
      extent: queued ? this.sectorExtent(sector, true) : undefined,
      span: undefined,
      bound: undefined,
    };
    this.sectors.set(sector.name, drawn);
    if (drawn.extent === undefined) this.buildRest(drawn);
    if (sector.placements.length === 0) this.markContactsDue(sector.name);
    if (!this.grounds.has(sector.name)) {
      const paint = flatGroundPaint(this.groundInputs(sector));
      // Drawn at once, though its program may still compile, so the first sight of it waits on that compile. It is asked for now, and a sector comes within reach well before it comes into view.
      this.groundProgramReady(paint);
      const contacts = new SectorContacts();
      const mesh = sectorGroundMesh(sector, { columns: 1, rows: 1 }, paint, this.groundFlow, contacts);
      this.spaceRoot.add(mesh);
      this.grounds.set(sector.name, {
        mesh,
        key: undefined,
        field: undefined,
        pending: undefined,
        compiling: undefined,
        contacts,
        scatter: undefined,
        scatterPending: undefined,
      });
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
   * Stands each of `placements` in the place of the drawn sector's of its id, as a fight changed it, by the
   * movement between the two (`changeRock`). However many rocks come down at once, they sound once, from
   * between them.
   */
  changePlacements(name: string, placements: readonly Placement[]): void {
    const drawn = this.sectors.get(name);
    if (drawn === undefined) return;
    const falling: Point[] = [];
    for (const placement of placements) {
      const index = drawn.view.placements.findIndex(({ id }) => id === placement.id);
      if (index === -1) continue;
      drawn.view = { ...drawn.view, placements: drawn.view.placements.with(index, placement) };
      const was = drawn.placements[index];
      if (was === undefined) continue;
      if (was.placement.modelId !== FALLEN_ROCK && placement.modelId === FALLEN_ROCK) falling.push(was.node.getWorldPosition(new THREE.Vector3()));
      this.changeRock(drawn, index, placement);
    }
    if (falling.length > 0 && !this.effects.stalled(this.now())) this.soundSink?.chamberChanged('sunmane', 'rockfall', centroid(falling));
  }

  /** Stands the placement drawn at `index` as `placement`: by `move`, which sets out now, or at once without one. */
  private changeTo(drawn: DrawnSector, index: number, placement: Placement, move: PlacementMove | undefined): void {
    const stood = drawn.placements[index]!.node;
    this.replacePlacement(drawn, index, placement, move);
    if (move === undefined) this.letStoodGo(drawn, stood);
    else this.moves.setOut(move);
  }

  /**
   * Has a rock become `placement`: cracked the way the boss ran into it, fallen the way its shaft will lie, or
   * stood up again. One still coming down comes down first, and goes on from there (`takeUp`), while one
   * still cracking is cut short by its fall. A change without a movement shows at once.
   */
  private changeRock(drawn: DrawnSector, index: number, placement: Placement): void {
    const was = drawn.placements[index]!;
    const going = this.moves.of(drawn, index);
    if (going !== undefined && was.placement.modelId === FALLEN_ROCK) return;
    if (going !== undefined) this.moves.end(going);
    const found = movementBetween(this.registry, was.placement.modelId, placement.modelId);
    // A movement that ends or starts as the fallen rock lies where that does.
    const [lying, standing] = placement.modelId === FALLEN_ROCK ? [placement, was.placement] : [was.placement, placement];
    const run = [...this.entityStates.values()].find((state) => MONSTER_KIND_BY_MODEL.get(state.characterModelId) === 'sunmane')?.facing;
    const aim = { stands: standing.yaw, ...(run === undefined ? {} : { run }) };
    const move = found === undefined ? undefined : this.moves.prepare(drawn, index, found, placement.modelId, lying, aim, this.sceneClock);
    this.changeTo(drawn, index, placement, move);
  }

  /** Lets go of what stood where a placement changed at once: the sun and the ground's shade take the new one from here. */
  private letStoodGo(drawn: DrawnSector, stood: THREE.Object3D): void {
    disposeSubtree(stood);
    this.sun.markDirty();
    this.markContactsDue(drawn.view.name);
  }

  /**
   * Builds the placement in the place of the one drawn at `index`. The flame a thing carries, lit or not, goes
   * over to it, among the flames outdoors where it stands there. What stood there is no longer kept, for the
   * caller to take away. One that changes by a `move` starts to smoke only now.
   */
  private replacePlacement(drawn: DrawnSector, index: number, placement: Placement, move: PlacementMove | undefined): PlacedModel {
    const was = drawn.placements[index]!;
    this.forgetFlame(was);
    this.smoke.forget(was.node);
    this.clockHands.forget(was.node);
    this.occluders.forget(was.node);
    const placed = this.buildPlacement(placement, drawn, index, { emitter: was.emitter, ...(move === undefined ? {} : { litAt: this.sceneClock }) });
    drawn.placements[index] = placed;
    drawn.group.add(placed.node);
    drawn.group.stir();
    this.keepFlame(drawn, placed);
    return placed;
  }

  /** `live` as the player's quests just changed, so a gate that shuts for them is seen to shut, rather than found shut as they come. */
  showThings(standings: ReadonlyMap<string, ThingStanding>, live = false): void {
    this.thingStandings = standings;
    for (const drawn of this.sectors.values()) for (const thing of drawn.view.things) this.showThing(drawn, thing, live);
  }

  /**
   * Draws a thing of a drawn sector as it stands for the player: as its done model once done, and with
   * a glint while a quest asks for it, and what else changes with it. One the player is just done with goes
   * on in its movement, a gate only once nobody stands in its way. One whose placement is not built yet is
   * drawn right as it is built (`buildStep`).
   */
  private showThing(drawn: DrawnSector, thing: Thing, live = false): void {
    const id = thingId(drawn.view.name, thing.id);
    const changes = this.heldOpen.delete(id) || live;
    for (const change of thingChanges(thing)) this.showChange(drawn, thing, change, changes);
    const index = drawn.view.placements.findIndex(({ id }) => id === thing.placement);
    if (drawn.placements[index] === undefined) return;
    const { placement } = drawn.placements[index];
    if (this.thingStandings.get(id) !== 'open' || this.moves.of(drawn, index)?.at !== undefined) this.glints.forget(id);
    else if (!this.glints.has(id)) {
      const { node } = drawn.placements[index];
      const top = new THREE.Vector3(0, this.modelReach(placement.modelId)?.height ?? 1, 0);
      this.glints.show(id, node, top.addScaledVector(TOWARD_CAMERA.clone().applyAxisAngle(UP, -node.rotation.y), GLINT_LIFT_METERS));
    }
  }

  /** Whether a body touches the placement's footprint, which for an open gate holds all the ground its leaf swings over. */
  private standsOn(drawn: DrawnSector, placement: Placement): boolean {
    const footprint = this.objectRules.get(placement.modelId)?.footprint;
    if (footprint === undefined) return false;
    const ground = centeredRect(footprint);
    const at = { ...sectorPointInSpace(drawn.view, placement), yaw: placement.yaw };
    return [...this.entityStates.values()].some(({ position, radius }) => distanceToRect(worldToModel(at, position), ground) < radius);
  }

  /**
   * Stands a placement the thing changes as it stands for the player. A further one whose moment has not come yet
   * stands as before until then (`PlacementMoves.setOut`). A gate somebody stands in the way of stays open until
   * they are out of it (`heldOpen`).
   */
  private showChange(drawn: DrawnSector, thing: Thing, { placement: placementId }: ThingAlso, live: boolean): void {
    const index = drawn.view.placements.findIndex(({ id }) => id === placementId);
    const was = drawn.placements[index];
    if (was === undefined) return;
    const placement = this.asShown(drawn, drawn.view.placements[index]!);
    if (placement.modelId === was.placement.modelId) return;
    if (live && thing.verb === undefined && placement.modelId === thing.doneModelId && this.standsOn(drawn, was.placement)) {
      this.heldOpen.set(thingId(drawn.view.name, thing.id), { drawn, thing });
      return;
    }
    if (placementId === thing.placement) this.glints.forget(thingId(drawn.view.name, thing.id));
    const move = this.moveTo(drawn, index, thing, placement, live);
    const placed = this.replacePlacement(drawn, index, placement, move);
    if (move === undefined) this.letStoodGo(drawn, was.node);
    else if (placementId !== thing.placement && this.sceneClock < move.startsAt) placed.node.visible = false;
    else this.moves.setOut(move);
  }

  /**
   * The movement by which a thing becomes `placement` for the player: the one under way since they began on it,
   * or one that sets out only now, as a lamp's does with its flame and a gate's as it falls shut. `undefined`
   * where it changes at once: as they come, or as a quest given up or lost takes back what was done. What else
   * changes with the thing has its movement from the beginning on or none.
   */
  private moveTo(drawn: DrawnSector, index: number, thing: Thing, placement: Placement, live: boolean): PlacementMove | undefined {
    const going = this.moves.of(drawn, index);
    if (going !== undefined && going.back === undefined && going.to === placement.modelId) return going;
    if (going !== undefined) this.moves.end(going);
    if (placement.id !== thing.placement) return undefined;
    const was = drawn.placements[index]!.placement;
    const found = movementBetween(this.registry, was.modelId, placement.modelId);
    const self = this.cameraFollowId;
    if (found === undefined || self === undefined) return undefined;
    const id = thingId(drawn.view.name, thing.id);
    if (thing.verb === undefined) {
      if (!live) return undefined;
      this.handlingSounds.hear({ entityId: self, thingId: id, at: sectorPointInSpace(drawn.view, was) }, found.movement, { own: true, runs: true, done: true });
    } else if (!this.handlingSounds.waitsForDone(self, id)) return undefined;
    return this.moves.prepare(drawn, index, found, placement.modelId, was, {}, this.sceneClock);
  }

  /**
   * The placement as the player is shown it: a thing done for them as its done model, and so what else it changed,
   * and a bed's curtain drawn while somebody sleeps behind it. What it blocks stays the same for everyone.
   */
  private asShown(drawn: DrawnSector, placement: Placement): Placement {
    const { view } = drawn;
    if (this.drawnCurtains.has(curtainKey(drawn, placement))) return { ...placement, modelId: this.curtains.get(placement.modelId)!.as };
    for (const thing of view.things) {
      const change = thingChanges(thing).find((each) => each.placement === placement.id);
      if (change !== undefined && this.thingStandings.get(thingId(view.name, thing.id)) === 'done') return { ...placement, modelId: change.doneModelId };
    }
    return placement;
  }

  /**
   * A dreamer begins on a thing with their hands, is done with it, or lets it go. Their gesture and its sounds
   * are everyone's. The thing itself moves for the player alone, and only under their own hands.
   */
  showHandling({ entityId, thingId: id, verb, state: phase }: HandlingMessage): void {
    const { seconds } = HANDLING[verb];
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    const oneShot = phase === 'begun' ? HANDLING_GESTURES[verb] : undefined;
    state.handling = oneShot === undefined ? undefined : { oneShot, until: this.sceneClock + seconds };
    this.showHands(state);
    if (oneShot !== undefined && !this.effects.stalled(this.now())) this.playOneShot(state, oneShot);
    if (phase === 'begun') this.beginHandling(state, id, seconds);
    else this.endHandling(entityId, phase === 'done');
  }

  private beginHandling({ id: entityId, position }: EntityRenderState, id: string, seconds: number): void {
    this.endHandling(entityId, false);
    for (const drawn of this.sectors.values()) {
      const thing = drawn.view.things.find((candidate) => thingId(drawn.view.name, candidate.id) === id);
      const index = drawn.view.placements.findIndex((placement) => placement.id === thing?.placement);
      const stands = drawn.view.placements[index];
      if (thing?.doneModelId === undefined || stands === undefined) continue;
      const found = movementBetween(this.registry, stands.modelId, thing.doneModelId);
      if (found === undefined) return;
      const { movement } = found;
      const own = entityId === this.cameraFollowId;
      // One that sets out no sooner than the thing is done is timed from there.
      const runs = movement.start < seconds;
      this.handlingSounds.hear({ entityId, thingId: id, at: sectorPointInSpace(drawn.view, stands) }, movement, { own, runs });
      if (own) for (const change of thing.also ?? []) this.prepareAlso(drawn, change, seconds);
      if (!runs || !own || drawn.placements[index]?.placement.modelId !== stands.modelId) return;
      const going = this.moves.of(drawn, index);
      if (going !== undefined) this.moves.end(going);
      const { x, z } = drawn.group.position;
      this.moves.prepare(
        drawn,
        index,
        found,
        thing.doneModelId,
        stands,
        { dreamer: { x: position.x - x, z: position.z - z } },
        this.sceneClock + movement.start,
      );
      return;
    }
  }

  /**
   * Readies the change of a further placement of a thing begun on, for its own moment: by its movement, or,
   * with none here, all at once and no sooner than the thing is done in `seconds`.
   */
  private prepareAlso(drawn: DrawnSector, { placement: placementId, doneModelId, after }: ThingAlso, seconds: number): void {
    const index = drawn.view.placements.findIndex(({ id }) => id === placementId);
    const stands = drawn.view.placements[index]!;
    if (drawn.placements[index]?.placement.modelId !== stands.modelId) return;
    const going = this.moves.of(drawn, index);
    if (going !== undefined) this.moves.end(going);
    const prepare = (found: { movement: ModelMovement; lent: boolean }, startsIn: number): PlacementMove | undefined =>
      this.moves.prepare(drawn, index, found, doneModelId, stands, {}, this.sceneClock + startsIn);
    const found = movementBetween(this.registry, stands.modelId, doneModelId);
    if (found !== undefined && prepare(found, after + found.movement.start) !== undefined) return;
    prepare({ movement: CHANGE_AT_ONCE, lent: true }, Math.max(after, seconds));
  }

  /** The dreamer's hands leave what they handle. Done, its movement and its sounds run on; broken off, it runs back to how it stood, and falls silent. */
  private endHandling(entityId: string, done: boolean): void {
    if (done) {
      this.handlingSounds.finish(entityId);
      return;
    }
    const leftThing = this.handlingSounds.breakOff(entityId);
    if (leftThing === undefined || entityId !== this.cameraFollowId) return;
    for (const move of this.moves.underWay()) {
      const { view } = move.drawn;
      const thing = view.things.find((each) => thingId(view.name, each.id) === leftThing);
      if (thing === undefined || !thingChanges(thing).some(({ placement }) => placement === view.placements[move.index]!.id)) continue;
      this.moves.breakOff(move);
    }
  }

  /** Takes the glints off what the movement setting out there changes. */
  private dropGlints(drawn: DrawnSector, index: number): void {
    for (const thing of drawn.view.things) if (thing.placement === drawn.view.placements[index]!.id) this.glints.forget(thingId(drawn.view.name, thing.id));
  }

  /** Takes up what became of a placement while its movement played: a rock to stand up again, a thing to be found again. */
  private takeUp(drawn: DrawnSector, index: number): void {
    const shown = this.asShown(drawn, drawn.view.placements[index]!);
    if (!standsAlike(shown, drawn.placements[index]!.placement)) this.changeRock(drawn, index, shown);
    for (const thing of drawn.view.things) if (thing.placement === shown.id) this.showThing(drawn, thing);
  }

  /** Rocks each egg that something stirred about its foot. Under reduced motion it lies still, and its crack alone tells it stirred. */
  private shudderEggs(): void {
    for (const state of this.entityStates.values()) {
      if (!isEgg(state)) continue;
      const along = (this.sceneClock / SHUDDER.every) % 1;
      const shudders = isStirred(state) && state.condition !== 'fallen' && !this.reducedMotion && along < SHUDDER.share;
      const swell = shudders ? Math.sin((Math.PI * along) / SHUDDER.share) : 0;
      const tilt = THREE.MathUtils.degToRad(SHUDDER.degrees) * swell * Math.sin(2 * Math.PI * SHUDDER.perSecond * this.sceneClock);
      state.modelHolder.rotation.x = tilt;
      state.modelHolder.rotation.z = tilt / 2;
    }
  }

  /** Has each body at a thing go at it again while its time leaves room for the blow to land, and draws its hands full again once that is up. */
  private stepHandling(): void {
    for (const state of this.entityStates.values()) {
      const { handling } = state;
      if (handling === undefined) continue;
      if (this.sceneClock < handling.until) {
        const landsIn = strikeDelay(this.oneShotAction(state, handling.oneShot)?.getClip());
        if (state.oneShot === undefined && this.sceneClock + landsIn < handling.until) this.playOneShot(state, handling.oneShot);
      } else if (state.oneShot?.kind !== handling.oneShot) {
        state.handling = undefined;
        this.showHands(state);
      }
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
    this.forgetDrawn(drawn);
    this.sectors.delete(name);
    this.grounds.delete(name);
    this.sun.markDirty();
    this.sea.clear(name);
    this.dirtyGrounds.delete(name);
    this.contactsDue.delete(name);
    for (const neighbor of touching) this.dirtyGrounds.add(neighbor);
    // Called between ticks, as the draw set follows the player, so the frame it leaves in is the next tick.
    const disposal: SectorDisposal = { group: drawn?.group, ground, leftIn: this.ticks + 1 };
    if (this.spreadsNow()) {
      drawn?.group.removeFromParent();
      ground?.mesh.removeFromParent();
      ground?.scatter?.group.removeFromParent();
      for (const batch of ground?.scatter?.batches ?? []) this.unbend(batch);
      this.disposals.push(disposal);
    } else {
      this.disposeLeft(disposal);
    }
    if (!this.pendingPlayerReveal) this.lightDrawnSpace();
  }

  /** Disposes a sector no longer drawn: its group, its ground with its contact map, and its scatter. */
  private disposeLeft({ group, ground }: SectorDisposal): void {
    disposeSubtree(group);
    disposeSubtree(ground?.mesh);
    ground?.contacts.dispose();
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
   * Holds a sector of the space without drawing it, for the drawn sectors touching it to read as they
   * would were it drawn: their grounds blend its background and its marks, and their scatter keeps
   * clear of its placements and doors. So a drawn sector looks the same whether or not the one beside
   * it is drawn too. Adding the sector later draws it.
   */
  holdBeside(sector: SectorView): void {
    if (this.sectors.has(sector.name)) return;
    this.besideViews.set(sector.name, sector);
    this.markGroundDirty(sector.name);
  }

  /**
   * Whether the grounds of the drawn sectors named, or of every drawn sector, are painted for their
   * current inputs, their scatter placed, and their contact maps drawn, and every body is dressed in
   * what it wears, so nothing drawn there is still to change.
   */
  isSettled(sectors: readonly string[] = [...this.sectors.keys()]): boolean {
    return (
      sectors.every((name) => {
        const ground = this.grounds.get(name);
        return (
          ground !== undefined &&
          !this.dirtyGrounds.has(name) &&
          !this.scatterDue.has(name) &&
          !this.contactsDue.has(name) &&
          ground.field !== undefined &&
          ground.pending === undefined &&
          ground.scatterPending === undefined
        );
      }) &&
      [...this.entityStates.values()].every((state) => this.isDressed(state)) &&
      !this.awaitsModels(sectors)
    );
  }

  /** The sector's ground and the grounds of the drawn sectors touching it, whose border blend reads it. */
  private markGroundDirty(name: string): void {
    this.dirtyGrounds.add(name);
    for (const neighbor of this.touchingSectors(name)) this.dirtyGrounds.add(neighbor);
  }

  /** The sectors touching the one named, drawn or held beside the drawn ones. */
  private touchingSectors(name: string): string[] {
    const views = [...[...this.sectors.values()].map((drawn) => drawn.view), ...this.besideViews.values()];
    if (views.find((view) => view.name === name)?.kind !== 'outdoor') return [];
    return neighborSectors({ id: '', sectors: views.filter((view) => view.kind === 'outdoor') }, name).map((view) => view.name);
  }

  /** The view of a sector drawn or held beside the drawn ones. */
  private heldView(name: string): SectorView {
    return this.sectors.get(name)?.view ?? this.besideViews.get(name)!;
  }

  private groundInputs(sector: SectorView): GroundFieldInputs {
    return { sector, neighbors: this.touchingSectors(sector.name).map((name) => this.heldView(name)) };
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
    if (key !== ground.key) this.installGround(sector.name, ground, key, rasterizeGround(inputs), true);
    this.updateScatter(sector.name, ground, true);
  }

  /** Draws each field whose program has compiled since it arrived, while it is still the one asked for. */
  private installCompiledGrounds(): void {
    for (const [name, ground] of this.grounds) {
      const waiting = ground.compiling;
      if (waiting === undefined || !this.groundProgramReady(waiting.field)) continue;
      if (waiting.key === ground.pending) this.installGround(name, ground, waiting.key, waiting.field);
      else ground.compiling = undefined;
    }
  }

  /**
   * Whether the program of a ground painted by these materials and this sea has compiled, asking for it
   * once where it has not. Without a compiler, as before `prewarm` or in the editor, a ground's
   * program compiles as it first draws.
   */
  private groundProgramReady({ materials, sea }: Pick<GroundPaint, 'materials' | 'sea'>): boolean {
    const compiler = this.compiler;
    if (compiler === undefined) return true;
    const key = groundProgramKey(materials, sea !== undefined);
    const known = this.groundPrograms.get(key);
    if (known !== undefined) return known.ready;
    const program = {
      ready: false,
      keeper: groundMesh(
        UNIT_RECT,
        UNIT_RECT,
        { columns: 1, rows: 1 },
        {
          materials: [...materials],
          weights: [new Uint8Array(4), new Uint8Array(4)],
          borders: new Uint8Array(1),
          sea: sea && new Float32Array(1),
          shore: undefined,
        },
        this.groundFlow,
        new SectorContacts(),
      ),
    };
    this.groundPrograms.set(key, program);
    void compiler.compileAsync(program.keeper, this.camera, this.scene).then(() => {
      program.ready = true;
      // A mesh of its own, since letting go of the keeper would free the program it keeps.
      this.firstDraws.add(new THREE.Mesh(program.keeper.geometry, program.keeper.material));
    });
    return false;
  }

  private sectorUnder(at: Point): SectorView | undefined {
    return sectorAt({ id: '', sectors: [...this.sectors.values()].map((drawn) => drawn.view) }, at);
  }

  /**
   * Draws the field from now, or once its program has compiled, drawing the field before it until
   * then. `now` draws it at once, compiling its program in the frame, which only a reveal may.
   */
  private installGround(name: string, ground: DrawnGround, key: string, field: GroundField, now = false): void {
    ground.compiling = undefined;
    if (!now && !this.groundProgramReady(field)) {
      ground.compiling = { key, field };
      return;
    }
    const mesh = sectorGroundMesh(this.sectors.get(name)!.view, field.raster, field, this.groundFlow, ground.contacts);
    this.spaceRoot.add(mesh);
    disposeSubtree(ground.mesh);
    ground.mesh = mesh;
    ground.key = key;
    ground.field = field;
    ground.pending = undefined;
    this.shoreTide(name);
    // What still grows for the field before would stand on this one.
    ground.scatterPending = undefined;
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

  /**
   * What stands on the sector changed: its contact map is due again, and so are those of the drawn
   * sectors touching it, whose maps reach over their border. The editor says so as it moves a placement.
   */
  markContactsDue(name: string): void {
    for (const each of [name, ...this.touchingSectors(name)]) if (this.sectors.has(each)) this.contactsDue.add(each);
  }

  /**
   * Draws what the world's render reads from maps of its own: the sun's snapshots, then a contact map where
   * the frame has room for one (`drawContacts`). It also puts into the scene what this render draws for the
   * first time (`FirstDraws`). Run before each render of the world.
   */
  drawCaptures(renderer: THREE.WebGLRenderer): void {
    this.firstDraws.step(renderer, this.unseen || this.joining?.waited === true, this.drawsFirst());
    this.drawSunSnapshots(renderer);
    this.drawContacts(renderer);
  }

  /**
   * Draws the contact map of one sector that is due, the nearest the camera first, once all its own
   * placements are built and none waits for its model. It is loading work, so only a frame whose tick left room
   * for it draws one, and none does that captured any of the sun's snapshots. A reveal's frame draws the
   * player's own whatever the frame holds, as its suns are captured whole. A frame in which nothing of the
   * world is seen draws one too.
   */
  drawContacts(renderer: THREE.WebGLRenderer): void {
    this.restored.watch(renderer.domElement);
    const revealed = this.contactsRevealed;
    this.contactsRevealed = undefined;
    const due = this.contactsReady();
    if (due.length === 0) return;
    let next: string | undefined;
    if (revealed !== undefined && due.includes(revealed)) next = revealed;
    else if (this.unseen || (!this.sunCaptured && this.loadingMs + CONTACT_MAP_MS <= LOADING_BUDGET_MS))
      next = due.reduce((best, name) => (this.distanceToSector(name) < this.distanceToSector(best) ? name : best));
    if (next === undefined) return;
    this.contactsDue.delete(next);
    const covered = contactRect(sectorRect(this.sectors.get(next)!.view));
    const standing = [next, ...this.touchingSectors(next)].flatMap((name) => this.placementsReaching(name, covered));
    this.contactMaps.draw(renderer, this.grounds.get(next)!.contacts, covered, standing);
  }

  /** The sectors whose contact map is due and can be drawn, all that stands on them being built and here. */
  private contactsReady(): string[] {
    return [...this.contactsDue].filter((name) => !this.unbuilt(this.sectors.get(name)!) && !this.awaitsPlacement(name));
  }

  /** Whether a placement of the drawn sector still waits for its model. */
  private awaitsPlacement(name: string): boolean {
    return this.sectors.get(name)!.placements.some(({ isPlaceholder, placement }) => isPlaceholder && this.awaitsObject(placement.modelId));
  }

  /**
   * A sector's placements that may reach into `rect`. A placeholder's box is not what stands there, and what is
   * drawn by day alone stands nowhere at night, so neither is among them.
   */
  private placementsReaching(name: string, rect: Rect): Standing[] {
    const drawn = this.sectors.get(name);
    if (drawn === undefined) return [];
    const { x, z } = drawn.group.position;
    return drawn.placements.flatMap(({ node, placement, isPlaceholder, byDay }, index): Standing[] => {
      if (isPlaceholder || (byDay && !node.visible)) return [];
      const solid = isObstacle(objectModel(this.registry, placement.modelId)!);
      const move = this.moves.of(drawn, index);
      if (drawn.view.kind === 'interior' && move?.at !== undefined && move.movement !== undefined) return [{ node: move.movement.node, solid }];
      const across = this.modelReach(placement.modelId)?.across ?? Infinity;
      return distanceToRect({ x: x + node.position.x, z: z + node.position.z }, rect) > across ? [] : [{ node, solid }];
    });
  }

  private distanceToSector(name: string): number {
    return distanceToRect({ x: this.focus.x, z: this.focus.z }, sectorRect(this.sectors.get(name)!.view));
  }

  /**
   * Places the sector's scatter again when anything it was placed from changed: its field, or the placements
   * and doors of the sector and its touching neighbors, whose footprints and triggers it keeps off. It waits
   * for the field and for the pebble's model. Once that model has failed to load, it grows the rest without
   * pebbles. The last scatter stays drawn until the next is placed. `now` places it on the spot, even when
   * the scatterer already holds the same one, whose answer is then dropped.
   */
  private updateScatter(name: string, ground: DrawnGround, now = false): void {
    const field = ground.field;
    if (field === undefined) return;
    const sector = this.sectors.get(name)!.view;
    const neighbors = this.touchingSectors(name).map((neighbor) => this.heldView(neighbor));
    const key = JSON.stringify([ground.key, [sector, ...neighbors].map((each) => [each.name, sectorOrigin(each), each.placements, each.doors])]);
    if (key === ground.scatter?.key) {
      ground.scatterPending = undefined;
      return;
    }
    if (key === ground.scatterPending && !now) return;
    const pebble =
      this.assets.prototypeMeshes(PEBBLE_MODEL_ID) ??
      (this.modelsLoaded || (this.modelOrder !== undefined && !this.awaitsObject(PEBBLE_MODEL_ID)) ? [] : undefined);
    if (pebble === undefined) return;
    ground.scatterPending = key;
    const generation = this.groundGeneration;
    const inputs = { sector, neighbors, field, registry: this.registry };
    const done = (scatter: Scatter): void => {
      if (generation !== this.groundGeneration || this.grounds.get(name) !== ground || ground.scatterPending !== key) return;
      ground.scatterPending = undefined;
      this.drawScatter(sector, ground, key, scatter, pebble);
    };
    if (now) done(scatterSector(inputs));
    else this.scatterer.scatter(inputs, done);
  }

  private drawScatter(sector: SectorView, ground: DrawnGround, key: string, scatter: Scatter, pebble: readonly PrototypeMesh[]): void {
    const group = new THREE.Group();
    group.name = SCATTER_NAME;
    const batches: GrassBatch[] = [];
    // One for the sector, freed with its scatter, whose program `programKeepers` holds.
    const material = turfMaterial(ground.contacts, this.wind);
    const turf = scatter.turf.map((tile) => {
      const mesh = addScatterMesh(group, turfMesh(tile, material), true);
      thinTurf(mesh, this.turfShare);
      batches.push(this.bend([mesh], { roots: tile.roots, index: tile.index, ...TUFT_YIELDS[tile.kind] }));
      return mesh;
    });
    if (turf.length > 0) {
      // As far past the ground as a blade can show, whose tip stands over the ground beyond its root.
      const depth = groundDepthMesh(widenedRect(sectorRect(sector), SCATTER_REACH));
      markOwned(depth, { geometry: true, material: false });
      group.add(depth);
    }
    if (scatter.pebbles.length > 0) this.pebbles(group, pebble, scatter.pebbles);
    if (scatter.flowers.length > 0) {
      const roots = new Float32Array(scatter.flowers.flatMap((flower) => [flower.x, flower.z]));
      batches.push(this.bend(this.flowers(group, scatter.flowers), { roots, index: indexTufts(roots), halfWidth: FLOWER_HEAD_RADIUS }));
    }
    if (scatter.plants !== undefined) {
      const batch = this.bend([], { ...scatter.plants, halfWidth: PLANT_YIELDS });
      batches.push(batch);
      this.plants.add(batch);
    }
    this.dropScatter(ground);
    this.spaceRoot.add(group);
    ground.scatter = { group, key, batches, turf };
  }

  private dropScatter(ground: DrawnGround): void {
    if (ground.scatter === undefined) return;
    for (const batch of ground.scatter.batches) this.unbend(batch);
    disposeSubtree(ground.scatter.group);
    ground.scatter = undefined;
  }

  /**
   * Leaves out of the world's render what it would draw nothing of, where three's own culling would
   * draw it: three tests a mesh by the sphere round all it holds, against the camera's frustum or a
   * shadow's. A ground and what grows on it are flat, so their spheres reach as far up and down as
   * across. The world camera's long view, tilted 45°, meets them well past what it shows, so the view
   * tests each ground and its scatter by its box. A sector's props are left out whole while the view
   * reaches none of them (`restOutOfReach`). Each body is left out while neither it nor its shadow
   * reaches the view (`hideBodyOutside`), which takes it out of the suns' shadow passes this render
   * runs too. A portrait's render draws a body alone, so every sector's props are left out of it. Every
   * other render, a capture's, takes them all as three culls them.
   */
  private cullFor(camera: THREE.Camera): void {
    if (this.portraying) {
      for (const { group } of this.sectors.values()) this.hide(group);
      return;
    }
    if (camera !== this.camera) return;
    const volume = viewVolume(this.camera, this.cullView);
    for (const { group } of this.sectors.values()) if (group.resting) this.hide(group);
    for (const ground of this.grounds.values()) {
      this.hideBoxOutside(ground.mesh, volume);
      for (const scatter of ground.scatter?.group.children ?? []) this.hideBoxOutside(scatter, volume);
    }
    // The door's light casts from the doorway rather than along the suns' fall, so while it shadows, every body stays in.
    if (!this.litDoor) {
      const falls = this.sun.shadowFalls();
      for (const state of this.entityStates.values()) {
        if (!state.modelHolder.resting) this.hideBodyOutside(state, volume, falls);
        else if (state.modelHolder.visible) this.hide(state.modelHolder);
      }
    }
  }

  /** Hides the mesh while its box lies outside the volume, a scatter's widened by its height, which a tuft leaning over never reaches past. */
  private hideBoxOutside(object: THREE.Object3D, volume: OBB): void {
    const mesh = object as THREE.Mesh;
    if (!mesh.visible || mesh.isMesh !== true) return;
    const box = this.cullBox;
    const instanced = mesh as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) {
      if (instanced.boundingBox === null) instanced.computeBoundingBox();
      box.copy(instanced.boundingBox!).expandByScalar(instanced.boundingBox!.max.y - instanced.boundingBox!.min.y);
    } else {
      if (mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!);
    }
    if (volume.intersectsBox3(box.applyMatrix4(mesh.matrixWorld))) return;
    this.hide(mesh);
  }

  /**
   * Hides the body's model while no mesh of it meets the volume, and no casting one's shadow does: its
   * sphere swept along either sun's fall (`shadowFalls`) to the ground, where the lowest shadow lies.
   * A body's shadow reaches a few meters, while the suns' maps hold a box twice
   * `SUN_SHADOW.orthographicScale` across, so this leaves out of both every body that only stands in
   * that box. A skinned mesh with no sphere of its own keeps the body in, as three would skin it to
   * measure one.
   */
  private hideBodyOutside(state: EntityRenderState, volume: OBB, falls: readonly THREE.Vector3[]): void {
    const holder = state.modelHolder;
    if (!holder.visible) return;
    let reaches = false;
    holder.traverseVisible((object) => {
      if (reaches || (object as THREE.Mesh).isMesh !== true) return;
      reaches = this.meshReaches(object as THREE.Mesh, volume, falls);
    });
    if (!reaches) this.hide(holder);
  }

  /** Whether the mesh, or the shadow it casts along any of the falls, may meet the volume. */
  private meshReaches(mesh: THREE.Mesh, volume: OBB, falls: readonly THREE.Vector3[]): boolean {
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh;
    let bounds = skinned ? (mesh as THREE.SkinnedMesh).boundingSphere : mesh.geometry.boundingSphere;
    if (bounds === null) {
      if (skinned) return true;
      mesh.geometry.computeBoundingSphere();
      bounds = mesh.geometry.boundingSphere!;
    }
    const sphere = this.cullSphere.copy(bounds).applyMatrix4(mesh.matrixWorld);
    if (volume.intersectsSphere(sphere)) return true;
    if (!mesh.castShadow) return false;
    return falls.some((fall) => {
      // Along a fall that barely drops, a shadow runs on without end.
      if (fall.y > -MIN_SHADOW_DROP) return true;
      const length = (sphere.center.y + sphere.radius) / -fall.y;
      const sweep = this.cullSweep;
      sweep.rotation.setFromMatrix4(this.cullMatrix.lookAt(ORIGIN, fall, UP));
      sweep.center.copy(sphere.center).addScaledVector(fall, length / 2);
      sweep.halfSize.set(sphere.radius, sphere.radius, length / 2 + sphere.radius);
      return volume.intersectsOBB(sweep);
    });
  }

  private hide(object: THREE.Object3D): void {
    object.visible = false;
    this.culled.push(object);
  }

  /** Shows again what the render just done left out (`cullFor`). */
  private uncull(): void {
    for (const object of this.culled) object.visible = true;
    this.culled.length = 0;
  }

  /**
   * One instanced mesh per mesh of the pebble's model, each over its own clone of the prototype's geometry
   * with the mesh's place in the model baked in, so instances stand as a placed model does.
   */
  private pebbles(group: THREE.Group, meshes: readonly PrototypeMesh[], pebbles: readonly ScatterPebble[]): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    for (const prototype of meshes) {
      const geometry = prototype.geometry.clone().applyMatrix4(prototype.matrix);
      const mesh = new THREE.InstancedMesh(geometry, prototype.material, pebbles.length);
      pebbles.forEach((pebble, index) => {
        rotation.setFromAxisAngle(UP, THREE.MathUtils.degToRad(pebble.yaw));
        mesh.setMatrixAt(index, matrix.compose(new THREE.Vector3(pebble.x, 0, pebble.z), rotation, UNIT_SCALE));
      });
      addScatterMesh(group, mesh);
    }
  }

  /** Flower clusters: a colored head on a stem each. */
  private flowers(group: THREE.Group, flowers: readonly ScatterFlower[]): THREE.InstancedMesh[] {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const head = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(FLOWER_HEAD_RADIUS, 0), this.bendingMaterial(FLOWER_HEAD_MATERIAL), flowers.length);
    const stem = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.1, 4).translate(0, 0.05, 0),
      this.bendingMaterial(FLOWER_STEM_MATERIAL),
      flowers.length,
    );
    flowers.forEach((flower, index) => {
      head.setMatrixAt(index, matrix.makeTranslation(flower.x, flower.height, flower.z));
      head.setColorAt(index, color.setHex(flower.color));
      stem.setMatrixAt(index, matrix.makeScale(1, flower.height / 0.1, 1).setPosition(flower.x, 0, flower.z));
    });
    return [addScatterMesh(group, head), addScatterMesh(group, stem)];
  }

  /**
   * Bends the meshes' instances as one batch, rooted where `tufts` says: each mesh carries its own tilt
   * attribute over the batch's tilts, which the grass spring moves.
   */
  private bend(meshes: readonly THREE.InstancedMesh[], tufts: Omit<GrassBatch, 'tilts'>): GrassBatch {
    const tilts = new Float32Array(tufts.roots.length);
    const attributes = meshes.map((mesh) => {
      const attribute = new THREE.InstancedBufferAttribute(tilts, 2);
      attribute.setUsage(THREE.DynamicDrawUsage);
      mesh.geometry.setAttribute('aTilt', attribute);
      return attribute;
    });
    const batch = { ...tufts, tilts };
    this.grass.add(batch);
    this.bending.set(batch, attributes);
    return batch;
  }

  private unbend(batch: GrassBatch): void {
    if (this.plants.delete(batch)) this.plantsGone ||= this.grass.leaningOf(batch).size > 0;
    this.bending.delete(batch);
    this.grass.remove(batch);
  }

  /** A copy of the material whose vertex stage tilts each instance as the turf's does (`bendInstances`). */
  private bendingMaterial(source: THREE.Material): THREE.Material {
    let bending = this.bendingMaterials.get(source);
    if (bending !== undefined) return bending;
    bending = source.clone();
    bending.onBeforeCompile = (shader) => bendInstances(shader, this.wind);
    bending.customProgramCacheKey = () => `${SCATTER_NAME}-${source.type}`;
    this.bendingMaterials.set(source, bending);
    return bending;
  }

  /**
   * The grass each body brushes this frame, with its legs and the items its hands hold, and the grass
   * each drop lying in it presses flat, leaning and springing back.
   */
  private bendGrass(dt: number): void {
    if (this.bending.size === 0 && !this.plantsGone) return;
    const contacts: GrassContact[] = [];
    const at = new THREE.Vector3();
    for (const [id, state] of this.entityStates) {
      if (this.unposed.has(id)) continue;
      // A body without feet of its own to brush by, such as a snake's, brushes by where it lies.
      if (state.grassBones.length === 0) {
        if (state.clearance <= WADES_BELOW_CLEARANCE) contacts.push({ x: state.node.position.x, z: state.node.position.z, radius: state.radius * 0.6 });
        continue;
      }
      const touching: THREE.Object3D[] = state.grassBones.map(({ bone }) => bone);
      for (const hand of HANDS) if (state.heldProps[hand]?.visible === true) touching.push(state.heldProps[hand]);
      updateWorldMatricesUnder(state.node, touching);
      for (const { bone, foot } of state.grassBones) {
        at.setFromMatrixPosition(bone.matrixWorld);
        if (foot && at.y - state.node.position.y > GRASS_FOOT_CONTACT_HEIGHT - state.waded) continue;
        contacts.push({ x: at.x, z: at.z, radius: foot ? GRASS_FOOT_RADIUS : GRASS_LEG_RADIUS });
      }
      for (const hand of HANDS) {
        const prop = state.heldProps[hand];
        const baseId = heldBase(state.outfit, hand);
        if (prop?.visible !== true || baseId === undefined) continue;
        const contact = grassContact(prop, measuredReach(this.heldReaches, baseId, prop));
        if (contact !== undefined) contacts.push(contact);
      }
    }
    for (const { key, model } of this.loot.lying()) {
      model.updateWorldMatrix(true, false);
      const contact = grassContact(model, measuredReach(this.lyingReaches, key, model), FLAT_TILT, IMPACT_PRESS_RATE);
      if (contact !== undefined) contacts.push(contact);
    }
    for (const pile of this.loot.piles()) contacts.push({ ...pile, lean: FLAT_TILT, pressRate: IMPACT_PRESS_RATE });
    let plantsLean = this.plantsGone;
    for (const batch of this.grass.step(contacts, dt)) {
      for (const attribute of this.bending.get(batch) ?? []) attribute.needsUpdate = true;
      plantsLean ||= this.plants.has(batch);
    }
    if (plantsLean) writeYield(this.grass, this.plants);
    this.plantsGone = false;
  }

  /** The lowest index held by no other body the entity could move in step with (`loopIndex`). */
  private loopIndexFor(entity: ClientEntity, own?: EntityRenderState): number {
    const nightmare = entity.kind === 'monster';
    const taken = new Set<number>();
    for (const state of this.entityStates.values()) {
      if (state === own || (state.kind === 'monster') !== nightmare) continue;
      if (!nightmare || state.characterModelId === entity.characterModelId) taken.add(state.loopIndex);
    }
    let index = 0;
    while (taken.has(index)) index += 1;
    return index;
  }

  placeEntity(entity: ClientEntity): void {
    if (entity.kind === 'monster' && !this.entityStates.has(entity.id) && !drivenOff(entity) && !this.roosts.owns(entity.id))
      this.roosts.wake(entity.id, entity.characterModelId, entity.position, this.hour(), this.sceneClock, this.drawsAtOnce());
    let state = this.entityStates.get(entity.id);
    const arriving = state === undefined && entity.kind === 'summon';
    if (state === undefined) {
      const gestureDraws = seededSequence(hashString(entity.id));
      const node = new THREE.Object3D();
      const jolt = new THREE.Object3D();
      const modelHolder = new RestingObject();
      node.add(jolt);
      jolt.add(modelHolder);
      this.spaceRoot.add(node);
      state = {
        id: entity.id,
        node,
        jolt,
        modelHolder,
        mixer: undefined,
        clips: bodyClipLayers(),
        action: undefined,
        kind: entity.kind,
        characterModelId: entity.characterModelId,
        people: entity.people,
        name: entity.name,
        trait: entity.trait,
        level: entity.level,
        named: entity.named,
        handling: undefined,
        ownerId: entity.ownerId,
        radius: entity.radius,
        facing: entity.facing,
        gait: entity.gait,
        position: entity.position,
        drawnGround: this.groundHeight(entity.position),
        stoodOn: { height: this.groundHeight(entity.position), at: entity.position },
        waded: 0,
        travelHeading: undefined,
        currentYaw: headingRadians(entity.facing),
        lastMotionTime: Number.NEGATIVE_INFINITY,
        pendingMotion: false,
        isPlaceholder: true,
        headHeight: 0,
        bodyReach: 0,
        clearance: 0,
        headBone: undefined,
        chestBone: undefined,
        headLook: 0,
        headTurns: [],
        grassBones: [],
        soles: [],
        raised: 0,
        headBoneRest: 0,
        headBoneUp: new THREE.Vector3(0, 1, 0),
        standingSkin: undefined,
        namePlaque: undefined,
        healthBar: undefined,
        pose: undefined,
        carries: EMPTY_HANDS,
        poseLead: undefined,
        core: undefined,
        condition: entity.condition,
        oneShot: undefined,
        fallsAt: undefined,
        outfit: entity.outfit,
        heldProps: {},
        sheathing: undefined,
        emoteSequence: undefined,
        utterance: undefined,
        hushed: false,
        posture: entity.posture,
        posing: undefined,
        dance: phraseBag(hashString(entity.id)),
        loopIndex: this.loopIndexFor(entity),
        gestureDueAt: this.sceneClock + gestureInterval(gestureDraws),
        gestureDraws,
        restGesture: undefined,
        postureShift: STILL,
        bodyTurn: undefined,
        dressed: undefined,
      };
      this.entityStates.set(entity.id, state);
      this.resolveEntityModel(state);
      this.refreshPortraitLayers(entity.id, state);
    }
    if (state.kind !== entity.kind || state.characterModelId !== entity.characterModelId) {
      state.loopIndex = this.loopIndexFor(entity, state);
      state.kind = entity.kind;
      state.characterModelId = entity.characterModelId;
      state.people = entity.people;
      state.radius = entity.radius;
      this.resolveEntityModel(state);
      this.refreshPortraitLayers(entity.id, state);
    }
    state.name = entity.name;
    state.trait = entity.trait;
    state.named = entity.named;
    state.level = entity.level;
    // A state placed new takes the entity's condition without `updateCondition`, so one placed lying is kept from its aura here.
    if (!drivenOff(entity)) this.auras.show(entity.id, state.jolt, entity.radius, entity.trait);
    this.questMarkers.show(entity.id, state.node, this.questMarkerOf.get(entity.id));
    this.redrawPlaques(state);
    if (state.condition !== entity.condition) this.updateCondition(entity.id, entity.condition);
    this.updateOutfit(entity.id, entity.outfit);
    this.updatePosture(entity.id, entity.posture);

    state.facing = entity.facing;
    state.gait = entity.gait;
    if (entity.position.x !== state.position.x || entity.position.z !== state.position.z) {
      state.pendingMotion = true;
      state.position = entity.position;
    }
    // A placement stands at its ground height at once; only later steps are eased.
    this.standOn(state, this.groundHeight(entity.position));
    state.waded = this.wadeDepthOf(state);
    this.placeNode(state);
    state.modelHolder.rotation.y = state.currentYaw;
    if (arriving) this.effects.arrive(entity.id);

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
    this.placeNode(state);
    if (entityId === this.cameraFollowId) this.focusCamera(state.node.position);
  }

  /** Puts a body elsewhere at once, which is no step of its own, so it stands on as it stood. */
  relocate(entityId: string, position: Point, facing: Heading): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    state.position = position;
    this.standOn(state, this.groundHeight(position));
    state.waded = this.wadeDepthOf(state);
    this.placeNode(state);
    this.faceAtOnce(state, facing);
  }

  updateGait(entityId: string, gait: Gait): void {
    const state = this.entityStates.get(entityId);
    if (state !== undefined) state.gait = gait;
  }

  /**
   * The Health bar takes the condition, and a fallen entity drops and stays down until it stands
   * again, its hands drawn empty from when it is down (`liesFallen`). A nightmare driven off loses
   * its name, its Health bar, and its aura as it falls. The server sends the blow that fells a body before its
   * fall, so the body drops as the last hit on its way to it lands (`CombatEffects.hitsLandIn`), as a
   * nightmare's drops burst out (`burstIn`), and at once with none on its way or under reduced motion.
   */
  updateCondition(entityId: string, condition: Condition): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    state.condition = condition;
    this.redrawPlaques(state);
    if (drivenOff(state)) this.auras.forget(entityId);
    if (condition === 'fallen') {
      const landsIn = this.reducedMotion ? 0 : this.effects.hitsLandIn(entityId);
      this.effects.fall(entityId, landsIn, this.oneShotAction(state, 'fallen')?.getClip().duration ?? 0);
      if (landsIn > 0) {
        state.fallsAt = this.sceneClock + landsIn;
        // The server lays a fallen dreamer back to where their body will lie, so the body holds where it is drawn until it falls.
        this.glideFromDrawn(state, landsIn);
      } else this.playOneShot(state, 'fallen');
    } else {
      state.fallsAt = undefined;
      if (state.oneShot?.held === true) {
        const from = this.postureShiftNow(state);
        this.endOneShot(state);
        this.easeShift(state, from, CLIP_TRANSITION_DURATION, WHOLE_CLIP);
      }
    }
    this.showHands(state);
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
   * A change of pose or seat takes the body into it or out of it (`takePose`), a change of the hands
   * alone puts them away or draws them again (`sheatheHands`), and a change of a sitter's turn alone
   * eases the body round from where it is drawn facing (`turnBody`). A change of pose or seat also
   * tells the effects, whose chop still waiting for the body is then too old to play (`reposed`).
   */
  updatePosture(entityId: string, posture: Posture | undefined): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return;
    const previous = state.posture;
    state.posture = posture;
    if ((previous?.sheathed === true) !== (posture?.sheathed === true)) this.sheatheHands(state, posture?.sheathed === true);
    this.showHands(state);
    if (!reposed(previous, posture)) {
      const posing = state.posing;
      const turn = posture?.turn ?? 0;
      if (posing === undefined || posing.phase === 'standUp' || posing.phase === 'release' || posing.turn === turn) return;
      posing.turn = turn;
      this.turnBody(state, BODY_TURN_SECONDS);
      return;
    }
    this.effects.reposed(entityId);
    this.takePose(state, posture);
  }

  drawnPosed(entityId: string): boolean {
    const state = this.entityStates.get(entityId);
    return state !== undefined && (state.posture?.pose !== undefined || state.posing !== undefined);
  }

  gesturing(entityId: string): boolean {
    return this.entityStates.get(entityId)?.emoteSequence !== undefined;
  }

  /**
   * Each moved body is held where it is drawn now and drawn from there to where the server put it,
   * whatever its position says meanwhile (`MoveDraw`). A swap's mover reaches out, and
   * `SWAP_DRAW.reachSeconds` later both side-step half way round, facing each other, over half the
   * longer of their circles at `SWAP_DRAW.metersPerSecond`. A push's mover shoves, and at its contact
   * the body pushed flinches and slides over `PUSH_SLIDE_SECONDS`. Under reduced motion the mover's
   * clip plays and the bodies stand where the server put them at once, a swap's two already facing
   * each other. A stalled tab plays nothing.
   */
  showMove(move: ForcedMove, actorId: string, targetId: string, actorTo: Point | undefined, targetTo: Point): void {
    if (this.effects.stalled(this.now())) return;
    const actor = this.entityStates.get(actorId);
    const target = this.entityStates.get(targetId);
    if (actor !== undefined) this.playOneShot(actor, move === 'swap' ? 'reach' : 'shove');
    if (this.reducedMotion) {
      if (move === 'swap' && actorTo !== undefined) {
        if (target !== undefined) this.faceAtOnce(target, facingToward(targetTo, actorTo, target.facing));
        if (actor !== undefined) this.faceAtOnce(actor, facingToward(actorTo, targetTo, actor.facing));
      }
      return;
    }
    if (target === undefined) return;
    if (move === 'push') {
      this.drawMove(target, PUSH_CONTACT_SECONDS, PUSH_SLIDE_SECONDS, { to: targetTo, round: false, ease: easeOutCubic, faces: undefined, plays: 'flinch' });
      return;
    }
    const draws = [
      { state: target, to: targetTo, faces: actorId },
      ...(actor === undefined || actorTo === undefined ? [] : [{ state: actor, to: actorTo, faces: targetId }]),
    ];
    const longest = Math.max(...draws.map(({ state, to }) => distance(this.postureShiftNow(state), to)));
    const seconds = (Math.PI * longest) / 2 / SWAP_DRAW.metersPerSecond;
    for (const { state, to, faces } of draws)
      this.drawMove(state, SWAP_DRAW.reachSeconds, seconds, { to, round: true, ease: easeInOutQuad, faces, plays: 'strafe' });
  }

  /** Faces the body `facing` and draws it so at once, leaving the yaw slew nothing to turn. */
  private faceAtOnce(state: EntityRenderState, facing: Heading): void {
    state.facing = facing;
    this.snapYaw(state);
  }

  /** Draws the body turned the way it is drawn facing, with no eased turn. */
  private snapYaw(state: EntityRenderState): void {
    state.currentYaw = headingRadians(this.drawnFacing(state));
    state.modelHolder.rotation.y = state.currentYaw;
  }

  drawnMoving(entityId: string): boolean {
    const state = this.entityStates.get(entityId);
    return state !== undefined && this.moveHolds(state.postureShift);
  }

  /**
   * A hold just `taken` has its holder throw the rope, cut short as a drop's throw is so it leaves the
   * hand within `THROW_WINDUP_SECONDS`, and the rope flies out to the wrist from there. Under reduced
   * motion, in a stalled tab, for a hold told again, or for a holder with no throw to play, the rope
   * hangs at once. A rope thrown sounds as it leaves the hand.
   */
  showHold(targetId: string, holderId: string | undefined, taken = false): void {
    const holder = holderId === undefined ? undefined : this.entityStates.get(holderId);
    const clip =
      taken && holder !== undefined && !this.reducedMotion && !this.effects.stalled(this.now())
        ? this.playOneShot(holder, 'throw', THROW_WINDUP_SECONDS)
        : undefined;
    const releaseIn = clip === undefined ? undefined : Math.min(strikeDelay(clip), THROW_WINDUP_SECONDS);
    if (holderId !== undefined && releaseIn !== undefined)
      this.soundSink?.sound({ kind: 'ropeThrow', entityId: holderId, landsIn: releaseIn, fromStart: true });
    this.ropes.show(targetId, holderId, releaseIn === undefined ? undefined : this.sceneClock + releaseIn);
  }

  /** Eases the body over `REMOTE_INTERPOLATION_SECONDS` from where it is drawn to its next position, as a remote body's moves are eased, unless a move's draw holds it. */
  easeFromDrawn(entityId: string): void {
    const state = this.entityStates.get(entityId);
    if (state !== undefined) this.glideFromDrawn(state, 0);
  }

  /** Holds the body where it is drawn for `delay` seconds, then eases it to its position as `easeFromDrawn` does, unless a move's draw holds it. */
  private glideFromDrawn(state: EntityRenderState, delay: number): void {
    if (this.moveHolds(state.postureShift)) return;
    this.drawMove(state, delay, REMOTE_INTERPOLATION_SECONDS, { to: undefined, round: false, ease: (k) => k, faces: undefined, plays: undefined });
  }

  /** Holds the body where it is drawn now for `delay` seconds, then draws it as `move` says over `seconds`. */
  private drawMove(state: EntityRenderState, delay: number, seconds: number, move: MoveDraw): void {
    state.postureShift = { from: this.postureShiftNow(state), startsAt: this.sceneClock + delay, seconds, window: WHOLE_CLIP, move };
  }

  /** Whether a swap's or a push's draw holds the body off its position, from the move until its draw ends. */
  private moveHolds(shift: PostureShift): boolean {
    return shift.clip === undefined && shift.move?.to !== undefined && this.sceneClock < shift.startsAt + shift.seconds;
  }

  /**
   * A gesture plays once over the body, cutting a way up out of a pose, with the hands put away first
   * and drawn again after where they hold something drawn (`gesture`). A stalled tab plays none.
   */
  showEmote(entityId: string, emoteId: Emote): void {
    const state = this.entityStates.get(entityId);
    if (state === undefined || this.effects.stalled(this.now())) return;
    if (isGesture(emoteId)) this.gesture(state, emoteId);
  }

  /**
   * Whether the local player is drawn in all they wear, or wears nothing and shows as they are while
   * the bake that joins their bare body is still to come.
   */
  ownBodyDressed(): boolean {
    const state = this.cameraFollowId === undefined ? undefined : this.entityStates.get(this.cameraFollowId);
    return state !== undefined && (this.isDressed(state) || (state.dressed === undefined && this.wornRows(state).length === 0));
  }

  /** Whether a dreamer's own body is drawn in all they wear, so a picture of it is one of them. The box of a body that failed to load is not. */
  isBodyDrawn(entityId: string): boolean {
    const state = this.entityStates.get(entityId);
    return state !== undefined && !state.isPlaceholder && this.isDressed(state);
  }

  /** Whether a body is drawn with its head up, so not lying, falling, or on its way up from the ground. One with no head bone always is. */
  holdsHeadUp(entityId: string): boolean {
    const state = this.entityStates.get(entityId);
    return state !== undefined && (state.headBone === undefined || headUpOf(state, state.headBone).y >= HEAD_UP);
  }

  /**
   * Starts over the load of every model a join or an entry waits for, for one that stalls. An entry's are what
   * every space needs, each placement and body in reach, and what the bodies in view wear and hold.
   */
  retryEntry(): void {
    if (this.joining?.waited === true) {
      this.assets.retry([...this.joining.stems.keys()].filter((stem) => this.assets.awaitsFile(stem)));
      return;
    }
    const reach = this.viewReach() + ENTRY_MARGIN_METERS;
    const stems = [
      ...this.sharedStems(),
      ...[...this.bodyStems(reach, (state) => this.inView(state))].map(({ stem }) => stem),
      ...[...this.awaitedPlacements(reach)].map(({ rule }) => rule.model.stem),
    ];
    this.assets.retry([...new Set(stems)].filter((stem) => this.wearing.has(stem) || this.assets.awaits(stem)));
  }

  showBlow(attackerId: string, targetId: string, hit: boolean, evaded = false, hand?: 'offHand', edgeMends = 0, told?: BlowTold): void {
    this.effects.blow(attackerId, targetId, hit, evaded, hand, edgeMends, told);
  }

  showBlowFlung(attackerId: string, targetId: string, seconds: number): void {
    this.effects.blowFlung(attackerId, targetId, seconds);
  }

  showAbility(entityId: string, abilityId: AbilityId, targetId: string | undefined, shown?: AbilityShown): void {
    this.effects.ability(entityId, abilityId, targetId, shown);
  }

  showOwnLeap(leap: OwnLeap): void {
    this.effects.ownLeap(leap);
  }

  showEffects(entityId: string, effects: readonly { effectId: EffectId; seconds?: number }[]): void {
    this.effects.hold(entityId, effects);
  }

  showRaising(targetId: string, raise: RaiseProgress | undefined, outcome?: RaiseOutcome): void {
    this.effects.raising(targetId, raise, outcome);
  }

  showMend(targetId: string, told?: MendTold): void {
    this.effects.mend(targetId, told);
  }

  showLanded(landed: LandedMessage): void {
    this.effects.landed(landed);
  }

  showHealthLow(): void {
    this.effects.sayOverPlayer(HEALTH_LOW_TEXT);
  }

  showLevelUp(entityId: string): void {
    this.effects.levelUp(entityId);
  }

  /** The tide taking more of the beach than a wave does sounds from the middle of its line, unless its beach only now came into view. */
  showTide(tide: TideMessage): void {
    const taken = this.sea.turn(tide, this.now());
    this.spaceRoot.add(this.sea.root);
    this.shoreTide(tide.sector);
    const { beach, fedMeters } = BOSS_MOVES.aestas.tide;
    if (taken > fedMeters && !this.effects.stalled(this.now()))
      this.soundSink?.chamberChanged('aestas', 'tide', { x: tide.x, z: tide.z - beach.northMeters + tide.meters });
  }

  /** Has the sheet of a sector's tide lie along the sea the sector paints. */
  private shoreTide(name: string): void {
    const sector = this.sectors.get(name)?.view;
    if (sector !== undefined) this.sea.shore(name, this.grounds.get(name)?.field?.sea, paddedRasterRect(sector));
  }

  showTelegraph(telegraph: TelegraphMessage): void {
    this.effects.telegraph(telegraph);
  }

  showPoolOfLight(pool: PoolOfLightMessage): void {
    this.effects.poolOfLight(pool);
  }

  showNotice(monsterId: string): void {
    const state = this.entityStates.get(monsterId);
    const kind = state === undefined ? undefined : MONSTER_KIND_BY_MODEL.get(state.characterModelId);
    if (state !== undefined) this.disturbRest(state);
    this.effects.notice(monsterId, kind !== undefined && isBossKindId(kind));
  }

  showFight(on: boolean): void {
    this.fightOn = on;
  }

  /**
   * A summon arriving at its boss's call. Only the Necromancer's Skeletons rise from the ground in
   * grave light (`CombatEffects.summon`): a nurse flies out of its niche, and a Thornling rises from
   * its bud's burst, which `showBudOutcome` draws.
   */
  showSummoned(minionId: string): void {
    const state = this.entityStates.get(minionId);
    const kind = state === undefined ? undefined : MONSTER_KIND_BY_MODEL.get(state.characterModelId);
    if (kind !== undefined && GRAVE_SUMMONS.has(kind)) this.effects.summon(minionId);
  }

  showBossMoment(bossId: string, moment: BossMoment): void {
    switch (moment) {
      case 'call':
        this.effects.call(bossId);
        return;
      case 'rouse':
        this.effects.rouse(bossId);
        return;
      case 'fullBloom':
        this.effects.fullBloom(bossId);
        return;
      case 'crash':
        this.effects.crash(bossId);
        return;
    }
  }

  showBudOutcome(budId: string, outcome: BudOutcome): void {
    this.effects.budOutcome(budId, outcome);
  }

  /**
   * A summon that reached its boss feeds it and leaves: both play their feed together, the boss's
   * unless a move or its slump holds it (`CombatEffects.feed`), the feed sounding as their mandibles
   * meet. The summon stays whole through that transfer and fades over the rest of its clip, playing
   * on as it goes, while the boss swallows on. Under reduced motion, and in a stalled tab, the summon
   * is gone at once.
   */
  feedEntity(entityId: string, fedId: string): void {
    const state = this.entityStates.get(entityId);
    const clip = state === undefined ? undefined : this.playOneShot(state, 'feed');
    this.effects.feed(fedId, strikeDelay(clip));
    if (this.effects.stalled(this.now())) {
      this.removeEntity(entityId);
      return;
    }
    this.fadeOver(entityId, clip?.duration ?? BODY_FADE_SECONDS, FEED_HELD_SHARE);
  }

  /** A model of a bud, drawn as a body is, casting as bodies do. */
  private budModel(): BudModel | undefined {
    const model = this.assets.character(BUD_MODEL_ID);
    if (model === undefined) return undefined;
    model.scale.setScalar(CHARACTER_SCALE);
    enableShadows(model, MOVING_SHADOW_LAYER);
    return { model, clips: this.assets.clipsFor(model) };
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
   * pressed for it. A trophy lies as its kind's model, or as its name alone for a kind with none.
   * Coins lie as a pile of the size their number gives (`CoinPile`). One shown as it falls is thrown
   * there. Under reduced motion or in a stalled tab it lies there at once, and a hand it left empties
   * with the `outfit` that follows.
   */
  showLoot({ lootId, x, z, contents, from }: LootMessage): void {
    const name = lootPlateText(contents);
    if (name === undefined) return;
    const item = contents.kind === 'item' ? contents : undefined;
    const thrown = from === undefined || this.effects.stalled(this.now()) ? undefined : this.throwFrom(from, item?.baseId);
    this.loot.show({ lootId, at: { x, z, height: this.groundHeight({ x, z }) }, contents, name }, this.reducedMotion ? undefined : thrown);
  }

  private groundModelOf(contents: SingleContents): THREE.Object3D | undefined {
    switch (contents.kind) {
      case 'item':
        return this.assets.ground(contents.baseId, contents.tier, contents.line);
      case 'trophy':
        return this.assets.trophy(contents.monsterKind);
    }
  }

  /** The pile the coins lie in, looking the same each time the drop is drawn, or `undefined` while a model it draws is not here. */
  private coinPile({ lootId, at }: ShownLoot, amount: number): CoinPile | undefined {
    const coin = this.assets.coin('coin');
    const pouch = hasPouch(amount) ? this.assets.coin('pouch') : undefined;
    if (coin === undefined || (pouch === undefined && hasPouch(amount))) return undefined;
    return new CoinPile(amount, hashString(lootId), at, { coin, pouch }, (point, radius) =>
      this.ground === undefined ? 0 : groundHeightUnder(this.ground(), point, radius),
    );
  }

  /**
   * How a drop leaves for where it falls: tossed from the hand of the dreamer who throws it, who
   * plays the throw cut short so it lets go within `THROW_WINDUP_SECONDS`, or bursting from the body
   * of the nightmare that stood there as the blow that drove it off lands (`burstIn`). An item that
   * leaves a hand drawn holding it is handed to the throw: it stays on the hand through the wind-up,
   * whatever the hands are shown holding meanwhile, and goes from it as the drop flies. A hand drawn
   * empty, sheathed or posed as the drop comes, stays empty, though the throw ends the pose: the
   * item shows only once it leaves the hand.
   */
  private throwFrom(from: ThrownFromMessage, baseId: string | undefined): LootThrow {
    const thrower = from.entityId === undefined ? undefined : this.entityStates.get(from.entityId);
    const drawnEmpty = thrower !== undefined && this.handsHidden(thrower);
    const clip = thrower === undefined ? undefined : this.playOneShot(thrower, 'throw', THROW_WINDUP_SECONDS);
    const hand = thrower?.modelHolder.getObjectByName(HAND_BONES[from.hand ?? 'mainHand']);
    const nightmare = from.entityId === undefined;
    const ground = new THREE.Vector3(from.x, this.groundHeight(from) + (nightmare ? BURST_FROM_HEIGHT : THROWN_FROM_HEIGHT), from.z);
    const taken =
      thrower === undefined || from.hand === undefined || baseId === undefined || (this.reducedMotion && !drawnEmpty)
        ? undefined
        : this.handOver(thrower, from.hand, baseId);
    if (drawnEmpty) taken?.removeFromParent();
    const prop = drawnEmpty ? undefined : taken;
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
   * no blow on its way, as when a Dream-Bolt drove it off, they burst at once.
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

  /** Lights a firework where it stands, seen over the world and heard from there. A stalled tab shows and hears none. */
  showFirework({ x, z, seed }: FireworkMessage): void {
    if (this.effects.stalled(this.now())) return;
    this.fireworks.light(new THREE.Vector3(x, this.groundHeight({ x, z }), z), seed);
    this.soundSink?.fireworkLit({ x, z }, FIREWORK_BURSTS_AT);
  }

  /**
   * A full bag's plate stands `REFUSAL_PLATE.gap` up the screen from the top of the drop's model as
   * drawn, a shut door's at its doorway's top (`doorwayTop`), a taken place's `REFUSAL_PLATE.gap`
   * over the top of its seat's model, at the place's point, and a pose with no room or an ability
   * short of Spirit that gap over the top of the body's head as drawn (`headPoint`). A drop not
   * drawn, a door or a seat of no drawn sector, or a body not drawn shows none.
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
      case 'seatTaken': {
        const seat = this.seatOf(refusal.seat);
        const node = this.sectors.get(refusal.seat.sector)?.seats.find(({ placementId }) => placementId === refusal.seat.placementId)?.node;
        if (seat === undefined || node === undefined) return;
        const top = this.fixtureBounds.setFromObject(node).max.y;
        this.refusals.show(refusal.kind, new THREE.Vector3(seat.point.x, top + REFUSAL_PLATE.gap, seat.point.z), this.now());
        return;
      }
      case 'noRoom':
      case 'noSpirit': {
        const state = this.entityStates.get(refusal.entityId);
        if (state === undefined) return;
        const top = this.headPoint(state);
        this.refusals.show(refusal.kind, top.setY(top.y + REFUSAL_PLATE.gap), this.now());
        return;
      }
    }
  }

  /** A target's name comes and goes with it, so the plaques of the old target and the new are rebuilt. */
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
    this.targetHealth = undefined;
    this.refreshPlaques(previous?.id, state?.id);
  }

  /** Sets the share of the target's Health its bar shows. */
  showTargetHealth(share: number | undefined): void {
    if (share === this.targetHealth) return;
    this.targetHealth = share;
    this.refreshPlaques(this.selection?.id);
  }

  /** Sets the share of their Health the bar of each dreamer near the player shows. */
  showNearbyHealth(shares: ReadonlyMap<string, number>): void {
    const previous = this.nearbyHealth;
    this.nearbyHealth = shares;
    this.refreshPlaques(...[...new Set([...previous.keys(), ...shares.keys()])].filter((id) => previous.get(id) !== shares.get(id)));
  }

  /** Names the entity a mouse points at for as long as it does. */
  showPointed(entityId: string | undefined): void {
    const previous = this.pointed;
    if (entityId === previous) return;
    this.pointed = entityId;
    this.refreshPlaques(previous, entityId);
  }

  setOwnLevel(level: number): void {
    if (level === this.ownLevel) return;
    this.ownLevel = level;
    this.refreshPlaques(...this.entityStates.keys());
  }

  /** A ring already under a nightmare still queued stays as it is; the trail follows on the next tick. */
  showQueue(queued: readonly string[]): void {
    this.queueRings = keepQueueRings(this.queueRings, queued, (entityId) => {
      const state = this.entityStates.get(entityId);
      if (state === undefined) return undefined;
      const ring = groundRingMesh(state.radius * SELECTION_RING_RADII, this.queueColor(), RING_OPACITY * QUEUE_RING_OPACITY_SHARE);
      state.node.add(ring);
      return ring;
    });
    this.colorQueue();
  }

  /** The queue's rings and trail are in the target ring's color. */
  private queueColor(): number {
    return this.selection?.mark.acting === true ? ACTING_RING_COLOR : SELECTION_RING_COLOR;
  }

  private colorQueue(): void {
    const color = this.queueColor();
    for (const ring of this.queueRings.values()) (ring.material as THREE.MeshBasicMaterial).color.setHex(color);
    this.queueTrail.setColor(color);
  }

  /** Lays the trail from the target's feet through each queued nightmare's in order, clear of each ring. */
  private placeQueueTrail(): void {
    const marks: TrailMark[] = [];
    const target = this.selection === undefined ? undefined : this.entityStates.get(this.selection.id);
    if (target !== undefined) {
      const tick = this.selection?.mark.locked === true ? LOCK_TICK_LENGTH : 0;
      marks.push({ at: target.node.position, reach: target.radius * SELECTION_RING_RADII + GROUND_RING_WIDTH + tick });
    }
    for (const entityId of this.queueRings.keys()) {
      const state = this.entityStates.get(entityId);
      if (state !== undefined) marks.push({ at: state.node.position, reach: state.radius * SELECTION_RING_RADII + GROUND_RING_WIDTH });
    }
    this.queueTrail.place(marks);
  }

  /**
   * A faint ring under each queued drop, and a dotted trail from the first through the rest in
   * order, as the queue behind a target is marked, always in the press ring's green. The first gets
   * no ring of its own while `headMarked`, since the walk to it drops the press ring there. A ring
   * under a drop still queued stays as it is, and a drop the scene does not show gets none.
   */
  showPickupQueue(lootIds: readonly string[], headMarked: boolean): void {
    this.pickupRings = keepQueueRings(this.pickupRings, headMarked ? lootIds.slice(1) : lootIds, (lootId) => {
      const at = this.loot.groundPointOf(lootId);
      if (at === undefined) return undefined;
      const ring = groundRingMesh(PRESS_MARKER_RADIUS, SELECTION_RING_COLOR, RING_OPACITY * QUEUE_RING_OPACITY_SHARE);
      ring.position.set(at.x, at.height + GROUND_RING_LIFT, at.z);
      layRing(ring, this.groundSlope(at));
      this.scene.add(ring);
      return ring;
    });
    const marks = lootIds.flatMap((lootId) => {
      const at = this.loot.groundPointOf(lootId);
      return at === undefined ? [] : [{ at, reach: PRESS_MARKER_RADIUS + GROUND_RING_WIDTH }];
    });
    this.pickupTrail.place(marks);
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
    const easeOut = (progress: number): number => easeOutCubic(clamp(progress, 0, 1));
    let down = easeOut((nowMs - marker.droppedAtMs) / duration);
    if (marker.liftsAtMs !== undefined) {
      if (nowMs - marker.liftsAtMs >= duration) return false;
      down = Math.min(down, easeOut(1 - (nowMs - marker.liftsAtMs) / duration));
    }
    const rise = this.reducedMotion ? 0 : (1 - down) * PRESS_MARKER_DROP_METERS;
    marker.mesh.position.set(marker.at.x, marker.at.height + GROUND_RING_LIFT + rise, marker.at.z);
    layRing(marker.mesh, this.groundSlope(marker.at));
    (marker.mesh.material as THREE.MeshBasicMaterial).opacity = RING_OPACITY * down;
    return true;
  }

  private isTarget(entityId: string): boolean {
    return this.selection?.id === entityId;
  }

  /**
   * What a press at a point of the viewport, in normalized device coordinates, lands on: a drop's
   * name first, then another body, a drop's model, a fixture's model, a thing a quest asks for, a
   * seat's model, a door, a sight, and the ground. A body is picked up to its feet, so it covers a drop's model
   * under it, and the name under the model is what a press reaches the drop by. The player's own body is no
   * part of it: a press there lands on what lies under it. `undefined` before a space is entered and over
   * nothing.
   */
  pressTargetAt(x: number, y: number): PressTarget | undefined {
    const label = this.loot.labelAt(this.raycasterAt(x, y));
    if (label !== undefined) return { kind: 'loot', lootId: label };
    const entityId = this.entityAt(x, y);
    if (entityId !== undefined) return { kind: 'entity', entityId };
    const model = this.loot.modelAt(this.rayAt(x, y), this.coarsePointer ? COARSE_PICK_METERS : undefined);
    if (model !== undefined) return { kind: 'loot', lootId: model };
    const carrierId = this.fixtureAt(x, y);
    if (carrierId !== undefined) return { kind: 'fixture', carrierId };
    const thing = this.thingAt(x, y);
    if (thing !== undefined) return { kind: 'thing', thingId: thing };
    const seat = this.seatAt(x, y);
    if (seat !== undefined) {
      const says = this.drawnSights(seat)[0]?.id;
      return { kind: 'seat', seat, ...(says === undefined ? {} : { sightId: says }) };
    }
    const door = this.doorAt(x, y);
    if (door !== undefined) return { kind: 'door', ...door };
    const sight = this.sightAt(x, y);
    if (sight !== undefined) return { kind: 'sight', sightId: sight };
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
   * The body a ray enters first, other than `skipped`, a nightmare driven off, and one asleep by day: a capsule from its
   * feet to its head as drawn, as far out as its model reaches and never narrower than its radius,
   * wider under a finger. A body drawn posed reaches `POSED_BODY_REACH` alone, under a finger too, so
   * a press on the free place of a bench beside a sitter picks the place. Bodies overlap, so they are
   * ranked by where the ray enters each rather than where it passes nearest its middle. `undefined`
   * where the ray passes every body by.
   */
  private nearestBodyAt(ray: THREE.Ray, skipped?: string): { id: string; state: EntityRenderState } | undefined {
    let picked: { id: string; state: EntityRenderState } | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const [id, state] of this.entityStates) {
      if (id === skipped || drivenOff(state) || this.roosts.owns(id)) continue;
      const drawn = Math.max(state.radius, state.bodyReach);
      const reach = state.posing !== undefined ? POSED_BODY_REACH : this.coarsePointer ? Math.max(drawn, COARSE_PICK_METERS) : drawn;
      const along = capsuleEntry(ray, this.feetPoint(state), this.headPoint(state), reach);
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
   * The thing a quest asks the player to handle that is drawn under a point of the viewport, in
   * normalized device coordinates: the one whose bounds, as drawn, the camera's ray enters first, wider
   * under a finger. Bounds rather than meshes, since a bell or a lamp is thin. No other thing takes a press.
   */
  thingAt(x: number, y: number): string | undefined {
    return this.boundsAt(this.rayAt(x, y), this.openThings());
  }

  /**
   * The sight drawn under a point of the viewport, in normalized device coordinates: by its bounds as a
   * thing is picked, but for one so wide (`WIDE_SIGHT_METERS`), as a wreck, that they take in the ground
   * round it, which its meshes alone pick.
   */
  sightAt(x: number, y: number): string | undefined {
    const raycaster = this.raycasterAt(x, y);
    const picked = this.drawnSights().filter(({ node }) => {
      const { x: width, z: depth } = this.fixtureBounds.setFromObject(node).getSize(new THREE.Vector3());
      return Math.max(width, depth) <= WIDE_SIGHT_METERS || raycaster.intersectObject(node, true).length > 0;
    });
    return this.boundsAt(raycaster.ray, picked);
  }

  /** Of what is drawn, the id of the one whose node's bounds, widened a little, the ray enters first. */
  private boundsAt(ray: THREE.Ray, drawn: readonly { id: string; node: THREE.Object3D }[]): string | undefined {
    let picked: string | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const { id, node } of drawn) {
      const bounds = this.fixtureBounds.setFromObject(node).expandByScalar(this.coarsePointer ? COARSE_THING_PICK_METERS : THING_PICK_METERS);
      const met = ray.intersectBox(bounds, new THREE.Vector3());
      if (met === null) continue;
      const away = met.distanceTo(ray.origin);
      if (away >= nearest) continue;
      picked = id;
      nearest = away;
    }
    return picked;
  }

  /** The sights of the drawn sectors that say anything to the player, or of the one placement `of` alone, each with every node it is drawn by: a signpost's boards beside its post. */
  private drawnSights(of?: { sector: string; placementId: string }): { id: string; node: THREE.Object3D }[] {
    return [...this.sectors.values()].flatMap((drawn) =>
      drawn.view.sights.flatMap(({ id, placement: placementId, arms = [] }) => {
        if (of !== undefined && (of.sector !== drawn.view.name || of.placementId !== placementId)) return [];
        const thing = drawn.view.things.find(({ placement }) => placement === placementId);
        if (thing !== undefined && this.thingStandings.get(thingId(drawn.view.name, thing.id)) !== 'done') return [];
        const parts = new Set([placementId, ...arms.map(({ placement }) => placement)]);
        return drawn.placements.flatMap((placed) => (parts.has(placed.placement.id) ? [{ id: sightId(drawn.view.name, id), node: drawnBy(placed) }] : []));
      }),
    );
  }

  /** The things a quest asks the player to handle, each with the node it is drawn by. */
  private openThings(): { id: string; node: THREE.Object3D }[] {
    return [...this.sectors.values()].flatMap((drawn) =>
      drawn.view.things.flatMap((thing) => {
        const id = thingId(drawn.view.name, thing.id);
        const placed = drawn.placements.find(({ placement }) => placement.id === thing.placement);
        return placed === undefined || this.thingStandings.get(id) !== 'open' ? [] : [{ id, node: drawnBy(placed) }];
      }),
    );
  }

  /**
   * The place of a seat whose model is drawn under a point of the viewport, in normalized device
   * coordinates: of the seat placement whose meshes the camera's ray meets first, as drawn, the
   * place whose point is nearest where it meets them.
   */
  seatAt(x: number, y: number): SeatRef | undefined {
    const raycaster = this.raycasterAt(x, y);
    let met: { sector: string; placementId: string; point: THREE.Vector3 } | undefined;
    let nearest = Number.POSITIVE_INFINITY;
    for (const drawn of this.sectors.values()) {
      for (const seat of drawn.seats) {
        const hit = raycaster.intersectObject(seat.node, true)[0];
        if (hit === undefined || hit.distance >= nearest) continue;
        met = { sector: drawn.view.name, placementId: seat.placementId, point: hit.point };
        nearest = hit.distance;
      }
    }
    if (met === undefined) return undefined;
    const { point } = met;
    const places = this.seats().filter(({ ref }) => samePlacement(ref, met));
    let picked: PlacedSeat | undefined;
    for (const place of places) if (picked === undefined || distance(place.point, point) < distance(picked.point, point)) picked = place;
    return picked?.ref;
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

  /** Marks the combat work and the dreamers' actions queued or under way silent, as the tab hides, so none of it sounds on the return. */
  silenceSoundInFlight(): void {
    this.effects.silenceInFlight();
    for (const state of this.entityStates.values()) this.hushActions(state);
    this.handlingSounds.silence();
  }

  /** What a sound at the entity's body goes by, while it is drawn. */
  soundSubject(entityId: string): SoundSubject | undefined {
    const state = this.entityStates.get(entityId);
    if (state === undefined) return undefined;
    // A summon is heard as a nightmare is, by its own body: its model names its companion kind.
    const kind = state.kind === 'summon' ? 'monster' : state.kind;
    return {
      kind,
      monsterKind:
        state.kind === 'summon' ? companionKindOf(state.characterModelId) : kind === 'monster' ? MONSTER_KIND_BY_MODEL.get(state.characterModelId) : undefined,
      people: state.people,
      mainHand: heldBase(state.outfit, 'mainHand'),
      offHand: heldBase(state.outfit, 'offHand'),
    };
  }

  /** Where an entity's body stands on the ground as drawn, or a bud by its telegraph's id lies, which a sound at it is heard from. */
  groundPositionOf(entityId: string): Point | undefined {
    const node = this.entityStates.get(entityId)?.node;
    return node === undefined ? this.effects.budPoint(entityId) : { x: node.position.x, z: node.position.z };
  }

  setClock(worldSeconds: number): void {
    this.clock = { worldSeconds, atMs: this.wallNow() };
    this.relight();
  }

  showSpeechBubble(request: SpeechBubbleRequest): boolean {
    if (request.lines.length === 0 || request.lifetimeMs <= 0) {
      this.dropBubble(request.entityId);
      return false;
    }
    const frame = speechBubbleFrameSize(request.lines, request.kind);
    const bubble: SpeechBubble = {
      request,
      expiresAtMs: this.now() + request.lifetimeMs,
      size: { width: frame.width * OVERLAY_METERS_PER_PIXEL, height: frame.height * OVERLAY_METERS_PER_PIXEL },
      mode: undefined,
      spot: undefined,
      anchor: undefined,
      drawn: undefined,
    };
    this.bubbles.delete(request.entityId);
    this.bubbles.set(request.entityId, bubble);
    this.refreshPlaques(request.entityId);
    this.layoutSpeechBubbles(0);
    return bubble.mode === 'pinned';
  }

  /** A speaker's name gives way to their bubble for as long as it is up, so it is drawn again as the bubble goes. */
  private dropBubble(entityId: string): void {
    if (this.bubbles.delete(entityId)) this.refreshPlaques(entityId);
  }

  /** What covers the screen over the world, such as the panels, as rects in normalized device coordinates. */
  setScreenOccluders(rects: readonly ScreenRect[]): void {
    this.screenOccluders = rects;
  }

  /** The markers toward the fallen dreamers the player senses who lie off screen, as laid out this frame. */
  placedMarkers(): PlacedMarkers {
    const ndc = this.ndcPerOverlayMeter();
    return { halfSize: { x: 1 / ndc.x, y: 1 / ndc.y }, markers: this.pendingPlayerReveal ? [] : this.markers };
  }

  /** The bubbles to paint over the world this frame, in the order they were placed. */
  placedBubbles(): PlacedBubbles {
    if (this.pendingPlayerReveal && this.heldBubbles !== undefined) return this.heldBubbles;
    const ndc = this.ndcPerOverlayMeter();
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
      if (nowMs >= bubble.expiresAtMs) this.dropBubble(id);
    }
    this.camera.updateMatrixWorld();
    const ndc = this.ndcPerOverlayMeter();
    const toScreen = (point: THREE.Vector3): ScreenPoint => {
      const projected = point.clone().project(this.camera);
      return { x: projected.x / ndc.x, y: projected.y / ndc.y };
    };
    const onScreen = (point: ScreenPoint) => Math.abs(point.x * ndc.x) <= 1 && Math.abs(point.y * ndc.y) <= 1;
    const heads = new Map<string, ScreenDisc>();
    for (const [id, state] of this.entityStates) {
      const head = this.headDisc(state);
      heads.set(id, { center: toScreen(head.center), radius: head.radius / this.overlayScale });
    }
    const entries = [...this.bubbles].map(([id, bubble]): BubbleEntry => {
      const head = heads.get(id);
      const base = { size: bubble.size, fixed: undefined, held: undefined };
      if (head !== undefined) {
        const held = bubble.anchor?.head === true ? bubble.spot : undefined;
        return { bubble, request: { ...base, anchor: head, voice: head.center, held }, fromHead: true, wall: undefined };
      }
      const source = bubble.request.source;
      const voice = toScreen(new THREE.Vector3(source.x, this.groundHeight(source), source.z));
      if (this.room !== undefined) {
        const beyond = this.beyondWall(this.room, source, bubble.size, toScreen);
        return { bubble, request: { ...base, anchor: undefined, fixed: beyond?.center, voice }, fromHead: false, wall: beyond?.wall };
      }
      const doorway = toScreen(this.doorwayTop(source));
      return { bubble, request: { ...base, anchor: { center: doorway, radius: 0 }, voice }, fromHead: false, wall: undefined };
    });
    // Voices with no head on screen first: where they go is fixed by where the voice is.
    const headShown = (entry: BubbleEntry) => entry.fromHead && onScreen(entry.request.anchor!.center);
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
      const { center } = placements[index]!;
      return { name: bearing.name, at: { x: bearing.x, z: bearing.z }, center, toward: Math.atan2(request.voice.y - center.y, request.voice.x - center.x) };
    });
    placements.splice(0, fallen.length);
    const glide = 1 - Math.exp(-dt / BUBBLE_GLIDE_SECONDS);
    this.placed = entries.map(({ bubble, request, fromHead, wall }, index) => {
      const { center, mode } = placements[index]!;
      const anchor = mode === 'anchored' ? request.anchor : undefined;
      if (bubble.drawn === undefined) {
        bubble.drawn = center;
      } else {
        // Carried along with what it hangs from, so only a change of spot glides.
        const carried = anchor !== undefined && bubble.anchor?.head === fromHead ? bubble.anchor.at : undefined;
        const from =
          anchor === undefined || carried === undefined
            ? bubble.drawn
            : { x: bubble.drawn.x + anchor.center.x - carried.x, y: bubble.drawn.y + anchor.center.y - carried.y };
        bubble.drawn = { x: from.x + (center.x - from.x) * glide, y: from.y + (center.y - from.y) * glide };
      }
      bubble.mode = mode;
      bubble.anchor = anchor === undefined ? undefined : { at: anchor.center, head: fromHead };
      bubble.spot = anchor !== undefined && fromHead ? { x: center.x - anchor.center.x, y: center.y - anchor.center.y } : undefined;
      const target = anchor !== undefined ? { anchor } : { toward: mode === 'fixed' && wall !== undefined ? wall : request.voice };
      return {
        center: bubble.drawn,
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
  ): { center: ScreenPoint; wall: ScreenPoint } | undefined {
    const inside = closestOnRect(source, room);
    const walls = [
      { x: room.x, z: inside.z },
      { x: room.x + room.width, z: inside.z },
      { x: inside.x, z: room.z },
      { x: inside.x, z: room.z + room.depth },
    ];
    const gaps = walls.map((wall) => distance(wall, inside));
    const wall = walls[gaps.indexOf(Math.min(...gaps))]!;
    const center = rectCenter(room);
    const middle = toScreen(new THREE.Vector3(center.x, 0, center.z));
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
      center: { x: middle.x + edge.x + out.x * clearance, y: middle.y + edge.y + out.y * clearance },
      wall: { x: middle.x + edge.x, y: middle.y + edge.y },
    };
  }

  /** A marker's size in meters of overlay art, from its size on the page and the canvas's height. */
  private markerSize(ndc: { x: number; y: number }): ScreenSize {
    const metersPerPixel = this.viewportHeight === undefined ? OVERLAY_METERS_PER_PIXEL : 2 / ndc.y / this.viewportHeight;
    return { width: SENSED_MARKER_PIXELS.width * metersPerPixel, height: SENSED_MARKER_PIXELS.height * metersPerPixel };
  }

  /** How far a meter of overlay art reaches across the screen, in normalized device coordinates. The bubbles are laid out and painted in these meters. */
  private ndcPerOverlayMeter(): { x: number; y: number } {
    return { x: (2 * this.overlayScale) / (this.camera.right - this.camera.left), y: (2 * this.overlayScale) / (this.camera.top - this.camera.bottom) };
  }

  /** Where the feet are drawn: at the node, but for a fallen dreamer, whose node stands at the middle of their body. */
  private feetPoint(state: EntityRenderState): THREE.Vector3 {
    return state.node.position.clone().add(state.modelHolder.position);
  }

  /**
   * The top of the head as drawn. Standing, it is `headHeight` over the feet. While a fall holds the
   * body down, or a pose holds it, it follows the head bone, raised by the part of `headHeight` above
   * that bone. That part shrinks in the proportion the bone has come down by, so the point starts
   * where the standing head is and never jumps. `rise` is how much further up what the head wears reaches.
   */
  private headPoint(state: EntityRenderState, rise = 0): THREE.Vector3 {
    const feet = state.node.position;
    const bone = state.headBone;
    const height = state.headHeight + rise;
    if (!heldInPose(state) || bone === undefined) return new THREE.Vector3(feet.x, feet.y - state.waded + height, feet.z);
    // The mixer sets only local transforms, so the bone's world matrix is stale until asked for.
    bone.updateWorldMatrix(true, false);
    const point = bone.getWorldPosition(new THREE.Vector3());
    const share = clamp((point.y - feet.y + state.waded) / state.headBoneRest, 0, 1);
    return point.setY(point.y + (height - state.headBoneRest) * share);
  }

  /** The head as a ball for the bubbles to keep clear of, hanging from the top of the head as drawn. */
  private headDisc(state: EntityRenderState): { center: THREE.Vector3; radius: number } {
    const radius = (HEAD_SHARE * state.headHeight) / 2;
    const center = this.headPoint(state);
    return { center: center.setY(center.y - radius), radius };
  }

  /**
   * How far above its node an entity's model reaches, how far across the ground from it, and how far
   * over it the model's lowest point hangs, in the pose it stands in. They come from its highest,
   * furthest, and lowest vertex as skinned, so the reach holds whichever way the body faces. It measures
   * the model only, since the name plaque hanging off the node would stretch the height and push an
   * overlay up. The vertices are in world space, so the node's own position comes back off: overlays hang
   * from the node, which may stand on raised ground.
   *
   * In the same pass each skinned mesh is given the sphere three culls it by: round the feet, out to
   * the body's furthest vertex as skinned, widened by `BODY_BOUNDS_MARGIN` for the clips that carry it
   * further, so no render skins every vertex to measure one. It is centered at the feet rather than
   * round the pose, because a body lies along the ground by turning about its feet, so the sphere
   * holds a body that falls, or that is laid fallen once measured standing, as `DRESSED_BOUNDS` does
   * for a dressed body.
   */
  private measureBody(state: EntityRenderState): { headHeight: number; bodyReach: number; clearance: number } {
    state.node.updateWorldMatrix(true, false);
    // `updateMatrixWorld`, because only there does a skinned mesh re-read where it is bound, which its vertices are skinned against.
    state.jolt.updateMatrixWorld(true);
    const feet = state.node.position;
    const vertex = new THREE.Vector3();
    let top = Number.NEGATIVE_INFINITY;
    let bottom = Number.POSITIVE_INFINITY;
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
        bottom = Math.min(bottom, vertex.y);
        bodyReach = Math.max(bodyReach, Math.hypot(vertex.x - feet.x, vertex.z - feet.z));
        radius = Math.max(radius, vertex.distanceTo(feet));
      }
    });
    // Each mesh gets the body's radius, not its own: a limb swings out to where the rest of the body stood.
    for (const mesh of skinned) {
      const ownFeet = feet.clone().applyMatrix4(mesh.matrixWorld.clone().invert());
      mesh.boundingSphere = new THREE.Sphere(ownFeet, (radius * BODY_BOUNDS_MARGIN) / mesh.matrixWorld.getMaxScaleOnAxis());
    }
    return { headHeight: Math.max(top - feet.y, 0), bodyReach, clearance: Number.isFinite(bottom) ? Math.max(bottom - feet.y, 0) : 0 };
  }

  removeEntity(entityId: string): void {
    disposeSubtree(this.forgetEntity(entityId)?.node);
  }

  /**
   * A nightmare whose `leave` carries `crumbled` crumbles into grave light where it stands
   * (`CombatEffects.crumble`) and its body sinks out of sight over `CRUMBLE_SECONDS` (`depart`), but one
   * with a place to sleep the day away flies there instead (`Roosts.comeHome`).
   */
  crumbleEntity(entityId: string): void {
    const state = this.entityStates.get(entityId);
    if (state !== undefined && this.roosts.comeHome(entityId, state.characterModelId, this.sceneClock, this.drawsAtOnce())) return;
    this.effects.crumble(entityId);
    this.depart(entityId, CRUMBLE_SECONDS, ({ node, headHeight }) => {
      const from = node.position.y;
      return {
        step: (k) => {
          node.position.y = from - headHeight * k * k;
          return 1 - k;
        },
      };
    });
  }

  /** Draws a sleeper of the scene's own, hung in its place (`Roosts`). */
  private hangSleeper(id: string, characterModelId: string, at: Point, facing: Heading): void {
    const kindId = MONSTER_KIND_BY_MODEL.get(characterModelId)!;
    const { name, radius } = monsterKind(kindId);
    this.placeEntity({
      id,
      kind: 'monster',
      name,
      characterModelId,
      radius,
      position: at,
      facing,
      gait: 'walk',
      condition: 'hale',
      level: undefined,
      service: undefined,
      people: undefined,
      outfit: undefined,
      posture: undefined,
      rank: undefined,
      trait: undefined,
    });
  }

  /** Has the body of `from` go on as that of `to`, with none of the marks that were on it. A sleeper's belongs at `home`. */
  private handBody(from: string, to: string, home: { at: Point; facing: Heading } | undefined): void {
    const state = this.forgetEntity(from);
    if (state === undefined) return;
    disposeSubtree(state.namePlaque?.container);
    disposeSubtree(state.healthBar?.container);
    state.id = to;
    state.namePlaque = undefined;
    state.healthBar = undefined;
    state.trait = undefined;
    state.condition = 'hale';
    if (home !== undefined) {
      if (state.oneShot !== undefined) this.endOneShot(state);
      state.position = home.at;
      state.facing = home.facing;
      state.gait = 'walk';
    }
    this.entityStates.set(to, state);
  }

  /** Whether a body goes where it belongs with no way there drawn: under reduced motion, and in a stalled tab. */
  private drawsAtOnce(): boolean {
    return this.reducedMotion || this.effects.stalled(this.now());
  }

  /** Has the entity depart over `seconds`, whole for the first `heldShare` of them and fading out over the rest. */
  private fadeOver(entityId: string, seconds: number, heldShare: number): void {
    this.depart(entityId, seconds, ({ node }) => {
      const fade = fadeOut(node);
      return {
        step: (k) => {
          const out = clamp((k - heldShare) / (1 - heldShare), 0, 1);
          fade.to(out);
          return 1 - out;
        },
        end: () => fade.end(false),
      };
    });
  }

  /**
   * An egg whose `leave` carries `hatched` breaks open as a blow would break it, and fades over the clip
   * (`depart`), its hatchling standing where it lay. It has strained since it stirred and its hatchling comes
   * at once, so its shell comes open at once too, the clip's straining (`HATCH_OPENS_AT_SECONDS`) left out.
   */
  hatchEntity(entityId: string): void {
    this.effects.hatch(entityId);
    const state = this.entityStates.get(entityId);
    const clip = state === undefined ? undefined : this.playOneShot(state, 'fallen');
    if (state === undefined || clip === undefined) {
      this.fadeOver(entityId, BODY_FADE_SECONDS, HATCH_HELD_SHARE);
      return;
    }
    const opensAt = Math.min(HATCH_OPENS_AT_SECONDS, clip.duration);
    this.cutTo(state, state.oneShot!.action);
    state.action!.time = opensAt;
    this.fadeOver(entityId, clip.duration - opensAt, HATCH_HELD_SHARE);
  }

  /**
   * A nightmare that leaves without crumbling fades from opaque to clear where it is over
   * `BODY_FADE_SECONDS` (`depart`). Its fade draws it with clones of its materials, so no other body
   * of its kind changes. A body whose fall still waits for its blow, as a Shade felled leaves at once,
   * falls as the blow lands and fades over its fall from then.
   */
  fadeEntity(entityId: string): void {
    const fallsAt = this.entityStates.get(entityId)?.fallsAt;
    const waits = fallsAt === undefined ? 0 : Math.max(0, fallsAt - this.sceneClock);
    const seconds = waits + BODY_FADE_SECONDS;
    this.depart(entityId, seconds, (state) => {
      const fade = fadeOut(state.node);
      return {
        step: (k) => {
          const elapsed = k * seconds;
          if (state.fallsAt !== undefined && elapsed >= waits) {
            state.fallsAt = undefined;
            this.playOneShot(state, 'fallen');
          }
          const out = Math.max(0, elapsed - waits) / BODY_FADE_SECONDS;
          fade.to(out);
          return 1 - out;
        },
        end: () => fade.end(false),
      };
    });
  }

  /**
   * Takes the entity out of the scene and lets its body, its plaques taken off, go over `seconds` as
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
    disposeSubtree(state.namePlaque?.container);
    disposeSubtree(state.healthBar?.container);
    this.departing.push({ state, shown: 1, startedAt: this.sceneClock, seconds, ...departure(state) });
  }

  /** Drops what the scene holds of an entity but its body, and returns its state for the caller to dispose of, sink, or fade. */
  private forgetEntity(entityId: string): EntityRenderState | undefined {
    const state = this.entityStates.get(entityId);
    this.auras.forget(entityId);
    this.questMarkers.forget(entityId);
    this.entityStates.delete(entityId);
    this.unposed.delete(entityId);
    this.roosts.forget(entityId);
    this.bubbles.delete(entityId);
    this.effects.forget(entityId);
    if (this.selection?.id === entityId) this.selection = undefined;
    if (this.pointed === entityId) this.pointed = undefined;
    this.queueRings.delete(entityId);
    state?.utterance?.cut();
    this.endHandling(entityId, false);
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
      body.shown = body.step(k);
      if (body.state.mixer !== undefined) stepClips(body.state.mixer, body.state.clips, dt);
      return true;
    });
  }

  /** Empties the scene for the splash, whose sitters take `seats`. */
  showSplash(seats: readonly PlacedSeat[] = []): void {
    // Also drops any space parked for a swap the splash interrupts (a Leave Game mid-door).
    this.startSpace(false);
    this.ground = undefined;
    this.seats = () => seats;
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

  /**
   * How deep the body stands in the water painted where it is: a sector's water, the sea past its line, or
   * past where a boss's tide has it. A body on the wing, on a walk surface, or lying hidden under the water
   * stands in none.
   */
  private wadeDepthOf(state: EntityRenderState): number {
    const { position } = state;
    if (state.clearance > WADES_BELOW_CLEARANCE || this.groundHeight(position) > 0) return 0;
    let meters = 0;
    for (const [name, { field }] of this.grounds) {
      if (field === undefined || (field.shore === undefined && field.sea === undefined)) continue;
      const sector = this.sectors.get(name);
      if (sector === undefined || !rectContains(sectorRect(sector.view), position)) continue;
      meters = Math.max(meters, shoreDistance(field, position.x, position.z), this.sea.past(name, position));
    }
    return meters === 0 ? 0 : wadeDepth(meters, state.headHeight, heldInPose(state)) * (1 - this.hiddenShare(state));
  }

  /** Marks the water round every body drawn standing in it. A held swap leaves the marks of the space still on screen. */
  private stirWater(): void {
    if (this.pendingPlayerReveal) return;
    const bodies = [...this.entityStates.entries()].flatMap(([id, state]): WadingBody[] => {
      if (state.waded === 0) return [];
      const { node, jolt } = state;
      // A body a leap or a blow has in the air is out of the water.
      const depth = state.waded - Math.max(0, jolt.position.y);
      if (depth <= 0) return [];
      const moving = this.sceneClock - state.lastMotionTime < MOTION_GRACE_WINDOW;
      // The node stands at the middle of a body a fall laid down.
      return [
        {
          id,
          x: node.position.x + jolt.position.x,
          z: node.position.z + jolt.position.z,
          reach: state.radius * (heldInPose(state) ? WADED_REACH.posed : WADED_REACH.standing),
          depth,
          moving,
          running: moving && state.gait === 'run',
        },
      ];
    });
    this.wading.tick(bodies, this.look.seconds, this.reducedMotion);
  }

  /** Lays the ring round the target along the ground under it. */
  private laySelection(): void {
    const state = this.selection === undefined ? undefined : this.entityStates.get(this.selection.id);
    if (state !== undefined) layRing(this.selection!.mesh, state.drawnGround > 0 ? this.groundSlope(state.node.position) : { x: 0, z: 0 });
  }

  /** Has the body stand on ground so high, drawn there or, on its way to it, at `drawn`. */
  private standOn(state: EntityRenderState, height: number, drawn = height): void {
    state.drawnGround = drawn;
    state.stoodOn = { height, at: state.position };
  }

  /** The way the ground at a point slopes (`groundSlopeAt`). */
  private groundSlope(position: Point): Point {
    return this.ground === undefined ? { x: 0, z: 0 } : groundSlopeAt(this.ground(), position);
  }

  private groundHeight(position: Point): number {
    return this.ground === undefined ? 0 : groundHeightAt(this.ground(), position);
  }

  /** Pure accumulation over per-entity state, so yaw and pose behavior is testable directly. */
  tick(deltaTimeSeconds: number): void {
    const dt = Math.min(deltaTimeSeconds, MAX_TICK_DELTA);
    const since = this.sceneClock;
    this.sceneClock += dt;
    this.look.tick(dt);
    this.wind.value = this.look.seconds;
    this.groundFlow.value = waterFlow(this.look.seconds);
    MODEL_WATER_FLOW.value = this.groundFlow.value;
    this.ticks += 1;
    this.followEntry();
    this.stepFightLight(dt);
    this.relight();
    const stalled = this.effects.stalled(this.now());
    const ear = stalled ? undefined : this.bodyEar();
    const sightings: Sighting[] = [];
    const heavy: HeavyWalker[] = [];

    // Before the bodies' step, so one that lands or sets out this frame takes its next pose in it.
    this.roosts.step(this.drawnViews(), this.hour(), this.sceneClock, stalled);

    for (const [id, state] of this.entityStates) {
      const roosting = this.roosts.poseOf(id);
      const standing = state.kind === 'monster' && state.condition !== 'fallen' && roosting === undefined && !this.effects.wingsFolded(id);
      const monsterKind = standing ? MONSTER_KIND_BY_MODEL.get(state.characterModelId) : undefined;
      if (monsterKind !== undefined) sightings.push({ entityId: id, monsterKind });
      // The simulation's height is discrete, a tread at a time; the rendered one eases after it.
      const ground = this.groundHeight(state.position);
      if (state.drawnGround !== ground) {
        const { height, at } = state.stoodOn;
        const sloped = [at, state.position].some((point) => {
          const { x, z } = this.groundSlope(point);
          return x !== 0 || z !== 0;
        });
        this.standOn(state, ground, followedHeight(state.drawnGround, height, ground, sloped, dt));
      }
      const waded = this.wadeDepthOf(state);
      if (state.waded !== waded) state.waded = easedDepth(state.waded, waded, dt);
      if (state.pendingMotion) {
        state.lastMotionTime = this.sceneClock;
        state.pendingMotion = false;
      }
      const isMoving = this.sceneClock - state.lastMotionTime < MOTION_GRACE_WINDOW;

      // A stall drops the blow the fall waits for, so the fall goes on without it.
      if (state.fallsAt !== undefined && (stalled || this.sceneClock >= state.fallsAt)) {
        state.fallsAt = undefined;
        this.playOneShot(state, 'fallen');
      }
      const move = this.stepMove(state, since, stalled);
      if (isMoving && state.posing?.phase === 'standUp' && this.liesInBed(state)) {
        // At once, or the body would slide out of its bed to where it walks.
        this.setPosing(state, undefined, 0, WHOLE_CLIP);
        this.layStance(state);
      }
      const posed = this.stepPosing(state);
      // After stepPosing, whose phase picks the way the body faces, and before placeNode, which sets a posed body off its hips along it.
      const targetYaw = headingRadians(this.drawnFacing(state));
      if (state.currentYaw !== targetYaw) {
        state.currentYaw = yawStep(state.currentYaw, targetYaw, dt);
        state.modelHolder.rotation.y = state.currentYaw;
      }

      this.stepRestGesture(id, state, isMoving);
      const direction = state.travelHeading === undefined ? 'forward' : relativeDirection(state.travelHeading, state.facing);
      if (!posed && move !== 'drawing') {
        // First, so a one-shot that has run out ends before the legs are chosen.
        const playing = this.oneShotIsPlaying(state);
        const legs = isMoving && move === undefined;
        if (playing) this.carryOneShot(state, legs);
        // Read after the hand-over, which leaves the legs to the movement pose while the torso plays the one-shot.
        if (!playing || state.oneShot?.torso === true) {
          const lay = state.pose === 'hidden';
          this.applyPose(roosting ?? (legs ? movementPose(state.kind, state.gait, direction) : this.standingPose(state)), state);
          if (legs) paceSteps(state, direction);
          if (lay && state.pose !== 'hidden' && roosting === undefined) ear?.sink.sound({ kind: 'comingOut', entityId: id, landsIn: 0, fromStart: true });
        }
      }
      // A hit-pause holds the clip where it is, for the bodies a blow names alone.
      if (!this.effects.frozen(id)) {
        const action = state.action;
        const from = action?.time ?? 0;
        const sheathing = state.sheathing;
        const handsWereAway = sheathing !== undefined && layerHidesHands(sheathing);
        this.unturnHead(state);
        this.holdLungeStrike(state, dt);
        this.stepDance(state, dt);
        if (state.mixer !== undefined) stepClips(state.mixer, state.clips, dt, this.posesThisFrame(id, state));
        this.passIdleGesture(state, action, from);
        state.raised = soleRise(state);
        this.turnHead(state, dt);
        if (ear !== undefined && action !== undefined) this.soundFootfalls(id, state, action, from, ear, heavy);
        if (ear !== undefined && sheathing !== undefined) {
          const handsAway = layerHidesHands(sheathing);
          if (handsAway !== handsWereAway) this.soundHands(id, state, handsAway, ear);
        }
      }
      if (stalled) this.hushActions(state);
      this.followUtterance(id, state, ear);
      // After the clips move on, since a shift that rides a clip follows the time they move it to.
      if (this.placeNode(state) && id === this.cameraFollowId) this.focusCamera(state.node.position);
      if (state.sheathing !== undefined) this.stepSheathing(state, state.sheathing);
      if (state.emoteSequence !== undefined) this.stepEmoteSequence(state, state.emoteSequence);
      if (state.condition === 'fallen') this.showHands(state);
    }
    // The focus has moved with the player since each body's step: one it brings within reach is posed where its clips stand.
    for (const id of this.unposed) {
      const state = this.entityStates.get(id);
      if (state?.mixer === undefined || this.effects.frozen(id) || this.pausesPose(id, state)) continue;
      stepClips(state.mixer, state.clips, 0);
      this.unposed.delete(id);
    }
    if (ear !== undefined) this.soundHeavyFootfalls(heavy, ear);
    this.soundSink?.standing(sightings);
    this.soundSink?.dragged(this.drags(ear));
    // After the bodies and the focus have moved, so what the view could show is built as it will render.
    const started = this.now();
    const builtInReach = this.buildInReach();
    const disposed = this.workSectors(started, builtInReach);
    this.restOutOfReach();
    // Before the effects, so a flash or an outline over a body dressed again this frame is built over its new mesh.
    const spent = this.placeArrivals(started, builtInReach || disposed);
    this.shadeArrivals();
    this.dressQueued(started, builtInReach || disposed || spent);
    this.loadingMs = this.now() - started;
    // After the focus has moved and placements are built, so a flame is lit in the frame that first draws it.
    this.moves.tick(dt, stalled);
    for (const { drawn, thing } of [...this.heldOpen.values()]) this.showThing(drawn, thing);
    const sleepers = this.sleepers();
    this.covers.step(sleepers, this.sectors);
    this.stepCurtains(sleepers);
    this.updatePropLights();
    this.openSpots(dt);
    // After the clips move on, so a drop leaving a hand leaves it where this frame draws the hand.
    this.loot.tick(this.sceneClock, stalled);
    this.fireworks.tick(this.sceneClock, stalled, this.metersPerPixel());
    this.stepDeparting(dt, stalled);
    this.auras.tick(this.sceneClock, (id) => 1 - this.hiddenShare(this.entityStates.get(id)!));
    this.questMarkers.place((carrierId) => {
      const state = this.entityStates.get(carrierId);
      return state === undefined ? this.fixtureTop(carrierId) : state.headHeight - state.waded;
    });
    for (const state of this.entityStates.values()) this.placeName(state);
    this.glints.tick(this.sceneClock);
    this.smoke.tick(this.sceneClock);
    this.clockHands.turn(this.worldSeconds());
    this.stepHandling();
    this.handlingSounds.tick(stalled);
    this.shudderEggs();
    this.refusals.tick(this.now());
    this.effects.tick(dt);
    // After the effects, which say how far a wave has rolled.
    this.sea.tick(dt, this.look.seconds, this.now(), this.effects.beachMoves());
    this.easeCores(dt);
    // After the effects, so a rope ends on a hand or a wrist where a stagger moves it.
    this.ropes.tick(this.sceneClock, stalled, (entityId) => this.entityStates.get(entityId));
    // After the effects too, so a mark leaves the head where a stagger moves it.
    this.expressions.tick(this.entityStates, stalled, this.metersPerPixel());
    this.shadeBodies();
    this.stirWater();
    this.laySelection();
    this.camera.position.sub(this.shake);
    this.effects.shakeOffset(this.camera, this.shake);
    this.camera.position.add(this.shake);

    const growing = this.now();
    this.installCompiledGrounds();
    this.updateGrounds();
    this.growScatter();
    this.orderModels();
    // Counted as loading work, since where there is no worker a ground is rasterized and its scatter placed in the calls just timed.
    this.loadingMs += this.now() - growing;
    this.parseArrived();
    this.bendGrass(dt);
    // Overlays run out on wall time, not on the clamped frame delta: a hidden tab gets no frames, and a
    // line said before it was hidden must not hang on after it returns.
    this.layoutSpeechBubbles(dt);
    // After the bubbles, since one that runs out gives its body's name back.
    this.orderPlaques();
    const nowMs = this.now();
    this.pressMarkers = this.pressMarkers.filter((marker) => {
      if (this.posePressMarker(marker, nowMs)) return true;
      disposeSubtree(marker.mesh);
      return false;
    });
    this.placeQueueTrail();
  }

  /** How many meters of the world a CSS pixel of the canvas covers, or 0 before the canvas has a size. */
  private metersPerPixel(): number {
    return this.viewportHeight === undefined ? 0 : (this.camera.top - this.camera.bottom) / this.viewportHeight;
  }

  /**
   * Opens a spot in what hides enough of the player's own body or their target from the camera, and closes
   * it once less is hidden. A scene without a player, as the splash's and the editor's, opens none. A held
   * swap leaves the space still on screen as it was.
   */
  private openSpots(dt: number): void {
    if (this.pendingPlayerReveal) return;
    this.occluders.step(
      dt,
      [...this.keptInSight()].map((kept) => this.keptBody(kept)),
      () => [...this.sectors.values()].flatMap((drawn) => drawn.placements.map(({ node }, index) => this.moves.of(drawn, index)?.stood ?? node)),
    );
  }

  /** The player's own body, and that of their target where it is another. */
  private keptInSight(): Map<string, EntityRenderState> {
    const kept = new Map<string, EntityRenderState>();
    for (const id of [this.cameraFollowId, this.selection?.id]) {
      const state = id === undefined ? undefined : this.entityStates.get(id);
      // Without the player's own body in the scene, no target is kept in sight either.
      if (state === undefined) break;
      kept.set(id!, state);
    }
    return kept;
  }

  private keptBody([id, state]: [string, EntityRenderState]): KeptBody {
    const [feet, head] = [this.feetPoint(state), this.headPoint(state)];
    return { id, points: this.sightPoints(state, feet, head), feet, head };
  }

  /** Where to look for what hides a body (`SIGHT_POINTS`). One that a fall or a pose holds is looked for at as many points, on the way to its head and at it. */
  private sightPoints(state: EntityRenderState, feet: THREE.Vector3, head: THREE.Vector3): THREE.Vector3[] {
    if (heldInPose(state)) return SIGHT_POINTS.map((_, index) => feet.clone().lerp(head, (index + 1) / SIGHT_POINTS.length));
    return SIGHT_POINTS.map(({ up, across }) =>
      feet
        .clone()
        .lerp(head, up)
        .addScaledVector(ACROSS_VIEW, across * state.headHeight),
    );
  }

  /**
   * Lays the shade under each body as it is drawn now, one on its way out included. A held swap leaves
   * the shades of the space still on screen where they lie.
   */
  private shadeBodies(): void {
    if (this.pendingPlayerReveal) return;
    this.bodyShades.lay([
      ...[...this.entityStates.values()].map((state) => this.shadeUnder(state, 1)),
      ...this.departing.map(({ state, shown }) => this.shadeUnder(state, shown)),
    ]);
  }

  /**
   * The shade of a body on the ground it is over, fainter the higher it is drawn off that ground, as in
   * the air, on a seat, or on the wing. Under a body that a fall or a pose holds, it stretches from where
   * the body's feet stood to its head, so it lies under all of one lying down. It is smaller and fainter the
   * more strongly the sun casts a shadow of the body beside it. Under one that lies hidden it goes out, since
   * what little shows of it stands beside the body's middle.
   */
  private shadeUnder(state: EntityRenderState, present: number): BodyShade {
    const { node, jolt, modelHolder } = state;
    const x = node.position.x + jolt.position.x + modelHolder.position.x;
    const z = node.position.z + jolt.position.z + modelHolder.position.z;
    const { lerp } = THREE.MathUtils;
    const across = state.radius * BODY_SHADE_RADII * lerp(1, SUNLIT_SHADE.reach, this.sunlit);
    const height = node.position.y + jolt.position.y + state.clearance - state.drawnGround;
    const shown = present * (1 - this.hiddenShare(state)) * lerp(1, SUNLIT_SHADE.darkness, this.sunlit);
    const upright = {
      x,
      y: state.drawnGround,
      z,
      heading: 0,
      along: across,
      across,
      height,
      shown,
      ...(state.drawnGround > 0 ? { slope: this.groundSlope({ x, z }) } : {}),
    };
    if (!heldInPose(state)) return upright;
    const head = this.headPoint(state);
    const [toX, toZ] = [head.x - x, head.z - z];
    return { ...upright, x: x + toX / 2, z: z + toZ / 2, heading: Math.atan2(toX, toZ), along: across + Math.hypot(toX, toZ) / 2 };
  }

  /** How far the body is drawn in its hidden pose, from 0 to 1, or how far off the ground on its way out of an arch or into it. */
  private hiddenShare(state: EntityRenderState): number {
    const roosting = this.roosts.poseOf(state.id) !== undefined;
    if (state.mixer === undefined || !(liesInWait(state) || roosting)) return 0;
    const lead = state.poseLead;
    const shade = roosting && lead !== undefined ? ROOST_SHADE[lead.getClip().name] : undefined;
    if (lead !== undefined && shade !== undefined) {
      const passed = THREE.MathUtils.smoothstep(lead.time, shade.from, shade.to);
      return shade.gone === 'before' ? 1 - passed : passed;
    }
    const hidden = this.bodyClip(state, (names) => resolveClipName('hidden', names));
    return [...layerWeights(state.clips.body, state.mixer.time)].reduce((sum, [action, weight]) => (action.getClip() === hidden ? sum + weight : sum), 0);
  }

  /** Whether the body's clips draw it this frame, keeping `unposed` to the bodies whose clips move on unposed (`pausesPose`). */
  private posesThisFrame(id: string, state: EntityRenderState): boolean {
    const paused = this.pausesPose(id, state);
    if (paused) this.unposed.add(id);
    else this.unposed.delete(id);
    return !paused;
  }

  /**
   * Whether a body's clips move on without drawing it this frame (`stepClips`), which a nightmare
   * far out of view costs instead of a pose. That is a nightmare further from the focus than the
   * view's reach (`viewReach`, the measure `buildInReach` builds sectors by) and its own margin: the
   * sphere its clips keep within (`BODY_BOUNDS_MARGIN` round its idle height and reach), that
   * sphere's top as the camera's pitch shows it, the longest shadow it throws, and the ground the
   * view and the nightmare close by while the grass it presses again settles (`POSE_LEAD_METERS`).
   * The target, a boss, a body a one-shot, a fall, a pose, or an effect is under way on, and every
   * body while a room's door light casts from its doorway, are always posed. A body not posed
   * presses no grass.
   */
  private pausesPose(id: string, state: EntityRenderState): boolean {
    if (state.kind !== 'monster' || state.isPlaceholder || this.litDoor) return false;
    const kind = MONSTER_KIND_BY_MODEL.get(state.characterModelId);
    if (id === this.selection?.id || id === this.portraitSubjects.target || (kind !== undefined && isBossKindId(kind))) return false;
    if (
      state.oneShot !== undefined ||
      state.fallsAt !== undefined ||
      state.posing !== undefined ||
      state.sheathing !== undefined ||
      state.emoteSequence !== undefined
    )
      return false;
    if (this.effects.busyWith(id)) return false;
    const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
    const sphere = Math.hypot(state.headHeight, state.bodyReach) * BODY_BOUNDS_MARGIN;
    const margin = sphere + sphere / Math.tan(pitch) + longestShadow(sphere) + POSE_LEAD_METERS;
    return distance(state.node.position, this.focus) > viewReach(this.camera.right, this.camera.top, this.focus.y) + margin;
  }

  /** Where the player's own body stands, which the bodies' steps and actions are heard from this frame, and the sink they go to; `undefined` unless a sound asked for now could start. */
  private bodyEar(): { at: Point; sink: SceneSoundSink } | undefined {
    const sink = this.soundSink;
    const at = this.cameraFollowId === undefined ? undefined : this.groundPositionOf(this.cameraFollowId);
    return sink?.audible() === true && at !== undefined ? { at, sink } : undefined;
  }

  /**
   * Sounds the foot a stepping body within hearing put down as its gait clip ran on from `from`
   * seconds this frame, on the floor under it, or adds a heavy one to those `soundHeavyFootfalls`
   * chooses from. A body out of hearing is passed over first, so no clip or ground is read for it.
   */
  private soundFootfalls(
    id: string,
    state: EntityRenderState,
    action: THREE.AnimationAction,
    from: number,
    ear: { at: Point; sink: SceneSoundSink },
    heavy: HeavyWalker[],
  ): void {
    const meters = distance(state.node.position, ear.at);
    if (meters > HEARING_SILENT_METERS) return;
    const clip = action.getClip();
    const { footsteps } = ear.sink;
    const contacts = footContacts(footsteps, state.characterModelId, clip.name);
    if (contacts === undefined) return;
    const steps = footsteps.bodies[state.characterModelId];
    const gains = steps?.gains[clip.name];
    const foot = footDown(contacts, gains, from / clip.duration, action.time / clip.duration);
    if (steps !== undefined) {
      const lifted = foot !== undefined && (layerWeights(state.clips.body, action.getMixer().time).get(action) ?? 0) >= GAIT_HEARD_SHARE;
      heavy.push({ id, at: state.position, steps, meters, gainDb: lifted ? steps.gain + gains![foot]! : undefined });
      return;
    }
    const surface = foot === undefined ? undefined : this.groundSurfaceAt(state.position);
    if (surface !== undefined) ear.sink.sound({ kind: 'footstep', entityId: id, surface, landsIn: 0, fromStart: true });
  }

  /** Sounds the feet the heavy bodies walking within hearing put down this frame, those of the nearest `HEAVY_WALKERS_HEARD` alone. */
  private soundHeavyFootfalls(walkers: readonly HeavyWalker[], ear: { sink: SceneSoundSink }): void {
    if (walkers.every(({ gainDb }) => gainDb === undefined)) return;
    for (const { id, at, steps, gainDb } of walkers.toSorted((a, b) => a.meters - b.meters).slice(0, HEAVY_WALKERS_HEARD)) {
      const surface = gainDb === undefined ? undefined : this.groundSurfaceAt(at);
      if (surface !== undefined) ear.sink.sound({ kind: 'footstep', entityId: id, surface, heavy: { steps, gainDb: gainDb! }, landsIn: 0, fromStart: true });
    }
  }

  /** Sounds what the hands hold, once for both, as a sheathe or a draw changes them at its contact. */
  private soundHands(id: string, state: EntityRenderState, away: boolean, ear: { at: Point; sink: SceneSoundSink }): void {
    if (state.hushed || distance(state.node.position, ear.at) > HEARING_SILENT_METERS) return;
    ear.sink.sound({ kind: 'hands', entityId: id, turn: away ? 'sheathe' : 'draw', landsIn: 0, fromStart: true });
  }

  /** Cuts the last action's voice, and readies the voice of the one just taken, where it has one and a sound may start now. */
  private speak(state: EntityRenderState, voice: ActionVoice | undefined, action: THREE.AnimationAction): void {
    state.utterance?.cut();
    state.utterance = voice !== undefined && this.audible() ? new Utterance(voice, action) : undefined;
  }

  /** Whether a sound asked for now could start; never in the editor, which has no sink. */
  private audible(): boolean {
    return this.soundSink?.audible() === true;
  }

  /** Moves the body's voice on with its action's clip, and cuts it once the body plays that action no more. */
  private followUtterance(id: string, state: EntityRenderState, ear: { sink: SceneSoundSink } | undefined): void {
    const utterance = state.utterance;
    if (utterance === undefined) return;
    const action = voicedAction(state, utterance.voice);
    if (action === undefined) {
      utterance.cut();
      state.utterance = undefined;
      return;
    }
    const speak = ear === undefined ? undefined : () => ear.sink.sound({ kind: 'voice', entityId: id, voice: utterance.voice, landsIn: 0, fromStart: true });
    utterance.follow(action, speak);
  }

  /** Keeps the actions under way silent from here on. It does not stop a voice already sounding. */
  private hushActions(state: EntityRenderState): void {
    state.utterance?.hush();
    state.hushed = true;
    if (state.emoteSequence !== undefined) state.emoteSequence.audible = false;
  }

  /** The holds within hearing whose body lies as its fall leaves it, so that a fall's own travel is no drag. */
  private drags(ear: { at: Point } | undefined): Drag[] {
    if (ear === undefined) return [];
    const drags: Drag[] = [];
    for (const heldId of this.ropes.held()) {
      const state = this.entityStates.get(heldId);
      if (state?.condition !== 'fallen') continue;
      const falling = state.fallsAt !== undefined || state.oneShot?.action.isRunning() === true;
      if (falling || distance(state.node.position, ear.at) > HEARING_SILENT_METERS) continue;
      const surface = this.groundSurfaceAt(state.position);
      drags.push({ heldId, surface: surface === undefined ? undefined : footstepOn(surface) });
    }
    return drags;
  }

  /** What a foot at `at` comes down on, or `undefined` off every sector drawn. */
  private groundSurfaceAt(at: Point): GroundSurface | undefined {
    const sector = this.sectorUnder(at);
    return sector === undefined ? undefined : groundSurface(this.grounds.get(sector.name)?.field, sector.ground.backgroundMaterialId, at);
  }

  /**
   * Plays a one-shot over the looping pose, and answers the clip played. A model that carries none
   * of its clips keeps its pose, and nothing interrupts a held fall. It plays over the whole body and
   * fades out a one-shot on the torso layer. The next tick hands it to the torso layer where the body
   * moves on its legs (`tick`), and nothing draws it whole before then, since the weights reach the
   * bones only in `stepClips`, after that hand-over. A one-shot cuts a gesture's sequence
   * and a sheathe or a draw under way (`cutSheathing`). It also ends a pose drawn,
   * its way up included. The pose's shift eases away over `POSE_CUT_SECONDS`. A fall takes the body
   * from where it is along its own clip, as it comes down (`FALL_TRAVEL`), to where a fallen body
   * lies (`postureShiftTarget`): the node back to the position the fall laid the dreamer at, and the
   * model ahead of it by as much, so the root stays where it stood.
   */
  private playOneShot(state: EntityRenderState, oneShot: OneShot, landsIn?: number): THREE.AnimationClip | undefined {
    if (state.oneShot?.held === true) return undefined;
    const next = this.oneShotAction(state, oneShot);
    if (next === undefined) return undefined;
    this.cutSheathing(state);
    const clip = next.getClip();
    const playing = this.fadeTo(
      state,
      next,
      CLIP_TRANSITION_DURATION,
      landsIn === undefined ? 0 : Math.max(0, strikeDelay(clip, state.characterModelId) - landsIn),
    );
    // Held from its start, so a flinch that cuts it before the effects first pace it still leaves it short of its strike.
    if (oneShot === 'lunge') state.pacedChop = playing;
    blendTo(state.clips, 'torso', undefined, CLIP_TRANSITION_DURATION);
    const fall = oneShot === 'fallen';
    if (state.posing !== undefined)
      this.setPosing(state, undefined, fall ? clip.duration : POSE_CUT_SECONDS, fall ? FALL_TRAVEL : WHOLE_CLIP, fall ? playing : undefined);
    else if (fall) this.easeShift(state, this.postureShiftNow(state), clip.duration, FALL_TRAVEL, playing);
    state.oneShot = { action: playing, held: fall, kind: oneShot, torso: false };
    this.speak(state, ONE_SHOT_VOICES[oneShot], playing);
    return clip;
  }

  /** The seconds the Lunge the body plays has left to its strike at its own pace, or `undefined` where it plays none. */
  private lungeStrikeIn(state: EntityRenderState): number | undefined {
    const oneShot = state.oneShot;
    return oneShot?.kind === 'lunge' ? strikeLeft(oneShot.action) : undefined;
  }

  /**
   * Paces the Lunge the body plays so its chop strikes `strikesIn` seconds from now, held where that
   * is `Infinity`, and never faster than its own pace. `undefined` releases it to its own pace, a
   * chop cut meanwhile included. Until then no step takes it past its strike (`holdLungeStrike`). A
   * held chop keeps `HELD_LUNGE_PACE`, since three counts an
   * action at no pace as no longer running, which would end the one-shot (`oneShotIsPlaying`). Lunge
   * always plays whole (`carryOneShot`), so its action is the body's own layer's. A later Lunge's
   * chop takes the hold over as it starts (`playOneShot`), and the start of its clip sets the pace
   * back (`blendTo`), so it inherits neither.
   */
  private paceLunge(state: EntityRenderState, strikesIn: number | undefined): void {
    if (strikesIn === undefined && state.pacedChop !== undefined) {
      state.pacedChop.timeScale = 1;
      state.pacedChop = undefined;
    }
    const left = this.lungeStrikeIn(state);
    if (left === undefined) return;
    const action = state.oneShot!.action;
    action.timeScale = strikesIn === undefined || left === 0 || strikesIn <= 0 ? 1 : Math.min(1, Math.max(left / strikesIn, HELD_LUNGE_PACE));
  }

  /**
   * Keeps a chop still paced to its leap, one a flinch cut and fading out included, from crossing its
   * strike in the step about to run, whatever pace the effects set on the last frame. The drawn
   * caster may stand still between reports and the predicted one may slide along a wall, so that
   * pace can overshoot. So the strike never comes before the leap ends. Released (`paceLunge`), the chop
   * plays on at its own pace to its strike.
   */
  private holdLungeStrike(state: EntityRenderState, dt: number): void {
    const action = state.pacedChop;
    if (action === undefined || dt <= 0) return;
    const left = strikeLeft(action);
    action.timeScale = Math.max(HELD_LUNGE_PACE, Math.min(action.timeScale, (left - LUNGE_STRIKE_MARGIN_SECONDS) / dt));
  }

  /**
   * Moves a move's draw on: in a stalled tab it drops, so the body stands at its position at once,
   * and as it sets out after `since`, the body plays the draw's `plays`, a swap's side-step or a
   * pushed dreamer's flinch, unless its posture took a pose since the move, which the clip would cut
   * while the server holds it. Answers whether the draw holds the body still, `waiting` to set out, or
   * is `drawing` it, which the body's clips follow.
   */
  private stepMove(state: EntityRenderState, since: number, stalled: boolean): 'waiting' | 'drawing' | undefined {
    const shift = state.postureShift;
    if (shift.clip !== undefined || shift.move === undefined) return undefined;
    if (stalled) {
      state.postureShift = STILL;
      return undefined;
    }
    const plays = shift.move.plays;
    if (plays !== undefined && state.posture?.pose === undefined && since < shift.startsAt && shift.startsAt <= this.sceneClock) {
      if (plays === 'flinch') this.playOneShot(state, 'flinch');
      else this.strafe(state);
    }
    if (!this.moveHolds(shift)) return undefined;
    return this.sceneClock < shift.startsAt ? 'waiting' : 'drawing';
  }

  /**
   * Side-steps the body round a swap at `SWAP_DRAW.strafeSpeed` of its strafe's pace, cutting what it
   * played as a one-shot cuts it. Its movement pose fades in again once the draw ends.
   */
  private strafe(state: EntityRenderState): void {
    const clip = this.gaitClip(state, SWAP_DRAW.strafeClip);
    if (state.mixer === undefined || clip === undefined || state.oneShot?.held === true) return;
    this.cutSheathing(state);
    if (state.posing !== undefined) this.setPosing(state, undefined, POSE_CUT_SECONDS, WHOLE_CLIP);
    const strafe = state.mixer.clipAction(clip);
    strafe.setLoop(THREE.LoopRepeat, Infinity);
    // After the fade, which starts a clip not drawn at its own pace.
    this.fadeTo(state, strafe).timeScale = SWAP_DRAW.strafeSpeed;
    blendTo(state.clips, 'torso', undefined, CLIP_TRANSITION_DURATION);
    state.oneShot = undefined;
  }

  /**
   * Lays a body that lay fallen before its model was put in at the fall's last frame, held, and at
   * its full shift, so it is never seen falling. It cuts from the pose it was measured in, since that
   * pose was never seen.
   */
  private layFallen(state: EntityRenderState): void {
    const fall = this.oneShotAction(state, 'fallen');
    if (fall === undefined) return;
    this.cutTo(state, fall);
    fall.time = fall.getClip().duration;
    state.oneShot = { action: fall, held: true, kind: 'fallen', torso: false };
    state.postureShift = { from: this.postureShiftTarget(state), startsAt: this.sceneClock, seconds: 0, window: WHOLE_CLIP };
  }

  /**
   * The action that plays a one-shot once and holds its last frame, from its clip as `cut` takes it,
   * or `undefined` for a model that carries none of its clips or a clip `cut` takes nothing of.
   */
  private oneShotAction(
    state: EntityRenderState,
    oneShot: OneShot,
    cut: (clip: THREE.AnimationClip) => THREE.AnimationClip | undefined = (clip) => clip,
  ): THREE.AnimationAction | undefined {
    if (state.mixer === undefined) return undefined;
    const clip = this.bodyClip(state, (names) => resolveOneShotClipName(oneShot, names));
    const played = clip === undefined ? undefined : cut(clip);
    if (played === undefined) return undefined;
    const action = state.mixer.clipAction(played);
    if (LOOPED_ONE_SHOTS.has(oneShot)) action.setLoop(THREE.LoopRepeat, Infinity);
    else action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    return action;
  }

  /**
   * The action that plays a one-shot once over the torso alone (`torsoLayer`) and holds its last frame,
   * or `undefined` for a model that carries none of its clips or whose clip lacks the hips' or the spine's turn.
   */
  private torsoAction(state: EntityRenderState, oneShot: OneShot): THREE.AnimationAction | undefined {
    return this.oneShotAction(state, oneShot, (clip) => entry(this.torsoLayers, clip, () => torsoLayer(clip)));
  }

  /**
   * Hands the body's clips over to `next` over `seconds` (`blendTo`), so they weigh whole throughout.
   * Where `time` is given, `next` starts there, as a one-shot starts over. Answers the action that
   * plays it: `next`, or another action of its clip where `next` is still drawn and a `time` is given (`undrawnAction`). `pose` names
   * the movement pose `next` plays, and is left out for any other clip (`EntityRenderState.pose`).
   *
   * Leaving a dance, it pauses the phrase it hands away and every clip still falling under it, such
   * as the pose the dance was taken from when the exit cuts the dance's entrance short. So the frame
   * drawn as the dance was left holds through the fade. Each of those clips then falls to nothing
   * over the same `seconds` as the phrase, from the weight it is drawn at, in place of its own
   * deadline, so the held frame fades out whole. Where `next`'s clip is among them, as Laugh taken
   * again within the dance's entrance, `next` starts at the time the held one is held at, on another
   * action of its clip where `next` is itself held. The held one then fades out frozen while the new
   * one plays on. A join to the next phrase pauses them too, which changes nothing drawn: the phrase
   * it hands away weighs nothing from then on, and nothing under it weighs anything by then.
   */
  private fadeTo(
    state: EntityRenderState,
    next: THREE.AnimationAction,
    seconds = CLIP_TRANSITION_DURATION,
    time?: number,
    pose?: AnimationPose,
  ): THREE.AnimationAction {
    const layer = state.clips.body;
    const rising = layer.rising;
    let nextTime = time;
    if (state.posing?.pose === 'dancing' && rising !== undefined && isDancePhrase(rising.action)) {
      for (const { action } of [rising, ...layer.falling]) action.paused = true;
      if (!isDancePhrase(next)) {
        const at = rising.action.getMixer().time;
        const weights = layerWeights(layer, at);
        layer.falling = layer.falling.map(({ action }) => ({ action, from: weights.get(action) ?? 0, startsAt: at, endsAt: at + seconds }));
        // A clip taken again before may be held as a copy of it, so the held one is found by its clip's name, the most drawn where several are.
        const held = layer.falling
          .filter(({ action }) => action.getClip().name === next.getClip().name)
          .reduce<THREE.AnimationAction | undefined>(
            (most, { action }) => (most === undefined || weights.get(action)! > weights.get(most)! ? action : most),
            undefined,
          );
        if (nextTime === undefined && held !== undefined) nextTime = held.time;
      }
    }
    state.action = blendTo(state.clips, 'body', next, seconds, nextTime);
    state.pose = pose;
    return state.action;
  }

  /**
   * Starts an action from its beginning, whole, in place of every clip of the body's own layer, with
   * no fade. Only for a pose never seen (`layFallen`, `layPosed`, `layStance`), so nothing drawn jumps, for
   * a shell that bursts (`hatchEntity`), and for a sleeper found walking, who would slide out of its bed in a
   * fade (`tick`). `pose` names the movement pose `next` plays, as `fadeTo`'s does.
   */
  private cutTo(state: EntityRenderState, next: THREE.AnimationAction, pose?: AnimationPose): void {
    const layer = state.clips.body;
    for (const { action } of [...layer.falling, ...(layer.rising === undefined ? [] : [layer.rising])]) if (action !== next) letGoOf(action);
    restart(next).play();
    const at = next.getMixer().time;
    layer.falling = [];
    layer.rising = { action: next, from: 1, startsAt: at, endsAt: at };
    state.action = next;
    state.pose = pose;
  }

  /**
   * Whether a one-shot still owns the entity's animation, on whichever layer `state.oneShot.action`
   * plays it, the body's own or the torso's. One that has run out is ended here, handing back to the
   * looping pose (`endOneShot`).
   */
  private oneShotIsPlaying(state: EntityRenderState): boolean {
    if (state.oneShot === undefined) return false;
    if (state.oneShot.held || state.oneShot.action.isRunning()) return true;
    this.endOneShot(state);
    return false;
  }

  /**
   * Lets the looping pose back in. On the body's own layer the next tick fades it in from the
   * one-shot's last frame, since the one-shot's clip rising left no pose named (`fadeTo`). On the
   * torso layer the legs play it already, and the torso layer fades out over the upper body.
   */
  private endOneShot(state: EntityRenderState): void {
    if (state.oneShot?.torso === true) blendTo(state.clips, 'torso', undefined, CLIP_TRANSITION_DURATION);
    state.oneShot = undefined;
  }

  /**
   * Hands the one-shot playing to the torso layer as the body moves on its `legs`, which then play
   * the movement pose under it, and back to the whole body as it stops, each over
   * `CLIP_TRANSITION_DURATION` at the clip's time, so the upper body plays on without a jump. The
   * fall and Lunge's jump chop stay whole, as does a clip without the hips' or the spine's turn
   * (`torsoAction`). It follows the action each hand-over answers, which may be a copy.
   */
  private carryOneShot(state: EntityRenderState, legs: boolean): void {
    const oneShot = state.oneShot;
    if (oneShot === undefined || oneShot.held || oneShot.kind === 'lunge' || oneShot.torso === legs) return;
    const time = oneShot.action.time;
    if (legs) {
      const torso = this.torsoAction(state, oneShot.kind);
      if (torso === undefined) return;
      state.oneShot = { ...oneShot, action: blendTo(state.clips, 'torso', torso, CLIP_TRANSITION_DURATION, time), torso: true };
      return;
    }
    const whole = this.oneShotAction(state, oneShot.kind);
    if (whole === undefined) return;
    state.oneShot = { ...oneShot, action: this.fadeTo(state, whole, CLIP_TRANSITION_DURATION, time), torso: false };
    blendTo(state.clips, 'torso', undefined, CLIP_TRANSITION_DURATION);
  }

  /**
   * Takes the body into a movement pose, through the clip that leads into it where its model carries
   * one (`poseLeads`), which the pose's own loop takes over from as it nears its end
   * (`followPoseLead`).
   */
  private applyPose(pose: AnimationPose, state: EntityRenderState, fadeSeconds = CLIP_TRANSITION_DURATION): void {
    if (state.mixer === undefined) return;
    if (state.pose === pose) {
      this.followPoseLead(state, pose);
      this.followHands(state, pose);
      return;
    }
    const from = state.pose;
    // Recorded before the lookup. A model whose clip library has
    // no name for this pose returns below without ever reaching the assignment otherwise, so the
    // guard above never latches and `bodyClip` re-runs every frame for as long as that entity holds
    // the pose.
    state.pose = pose;
    state.poseLead = undefined;
    const lead = poseLeads(from, pose)
      .map((name) => this.poseAction(state, name, false))
      .find((action) => action !== undefined);
    if (lead !== undefined) {
      state.poseLead = this.fadeTo(state, lead, fadeSeconds, 0);
      state.pose = pose;
      return;
    }
    const next = this.movementAction(state, pose);
    if (next !== undefined) this.fadeTo(state, next, pose === 'hidden' ? HIDE_SECONDS : fadeSeconds, this.poseStart(state, next, pose), pose);
  }

  /** Hands a clip leading into the body's pose over to the pose's loop as it nears its end, or forgets it once something else took the body's clips. */
  private followPoseLead(state: EntityRenderState, pose: AnimationPose): void {
    const lead = state.poseLead;
    if (lead === undefined) return;
    if (state.action !== lead) {
      state.poseLead = undefined;
      return;
    }
    if (lead.time < lead.getClip().duration - CLIP_TRANSITION_DURATION) return;
    state.poseLead = undefined;
    const next = this.movementAction(state, pose);
    if (next !== undefined) this.fadeTo(state, next, CLIP_TRANSITION_DURATION, this.poseStart(state, next, pose), pose);
  }

  /**
   * Has a gait go on with what the hands hold as that changes on the way: a weapon changed, drawn, or put away. The
   * two clips have the same legs at the same moment, so the feet stand as they stood while the arms fade over.
   */
  private followHands(state: EntityRenderState, pose: AnimationPose): void {
    const going = state.action;
    if (STANDING_POSES.has(pose) || state.poseLead !== undefined || going === undefined || state.carries === this.handsCarry(state)) return;
    const { time, timeScale } = going;
    const next = this.movementAction(state, pose);
    if (next === undefined) return;
    // `next` may be drawn still, as the clip that goes on or one on its way out.
    next.timeScale = timeScale;
    if (next !== going) this.fadeTo(state, next, CLIP_TRANSITION_DURATION, time, pose).timeScale = timeScale;
  }

  /** The pair a dreamer's hands go by, empty while they are drawn empty (`handsHidden`), an NPC's tool counting for none. */
  private handsCarry(state: EntityRenderState): string {
    if (state.people === undefined || this.assets.carryGaits() === undefined || this.handsHidden(state)) return EMPTY_HANDS;
    const held = (hand: Hand): Carry | undefined => carryOf(this.registry, heldBase(state.outfit, hand) ?? '');
    return carryPair(held('mainHand'), held('offHand'));
  }

  /** The clip of a movement pose as the body goes in it with what its hands hold, `undefined` for a model with no clip for it. */
  private gaitClip(state: EntityRenderState, pose: AnimationPose): THREE.AnimationClip | undefined {
    const clip = this.bodyClip(state, (names) => resolveClipName(pose, names));
    const gaits = this.assets.carryGaits();
    return clip === undefined || gaits === undefined ? clip : this.joinedGaits.with(clip, this.handsCarry(state), gaits);
  }

  /** Where a movement pose's loop starts as the body takes it up: at `loopStart`, but for a gait of a body that is no nightmare, which sets out from its beginning. */
  private poseStart(state: EntityRenderState, loop: THREE.AnimationAction, pose: AnimationPose): number | undefined {
    return state.kind === 'monster' || STANDING_POSES.has(pose) ? this.loopStart(state, loop) : undefined;
  }

  /**
   * Where a loop starts that the body takes up apart from the others it could move in step with: at
   * its share of it (`loopShare`), counted over the loop without the span its calm gesture fills, so
   * none starts in the gesture. `undefined` for one the body still draws, which goes on where it stands.
   */
  private loopStart(state: EntityRenderState, loop: THREE.AnimationAction): number | undefined {
    if (loop.isScheduled() && loop.getEffectiveWeight() > 0) return undefined;
    const duration = loop.getClip().duration;
    const gesture = this.gestureSpan(state, loop);
    const skipped = gesture === undefined ? 0 : gesture.to - gesture.from;
    const time = loopShare(state.loopIndex) * (duration - skipped);
    return gesture !== undefined && time > gesture.from ? time + skipped : time;
  }

  /** Where in `loop`, in seconds, the calm gesture the body's `Idle` carries lies, or `undefined` for a loop that is no `Idle` or carries none. */
  private gestureSpan(state: EntityRenderState, loop: THREE.AnimationAction): GestureSpan | undefined {
    return loop.getClip().name === 'Idle' ? this.gestureSpans.get(state.characterModelId) : undefined;
  }

  /**
   * As the body's `Idle` reaches the calm gesture it carries, plays it when it is due and draws the
   * time to the next, and else crossfades over `IDLE_SKIP_SECONDS` past it, to where the loop stands
   * as it stood before it (`IdleGesture`), so the breathing goes on and the gesture comes now and then.
   * `before` is where the loop stood before the clips moved on this frame.
   */
  private passIdleGesture(state: EntityRenderState, loop: THREE.AnimationAction | undefined, before: number): void {
    if (loop === undefined || loop !== state.action) return;
    const gesture = this.gestureSpan(state, loop);
    if (gesture === undefined) return;
    const now = loop.time;
    const reached = before <= now ? before < gesture.from && gesture.from <= now : before < gesture.from || gesture.from <= now;
    if (!reached) return;
    if (this.sceneClock >= state.gestureDueAt) {
      state.gestureDueAt = this.sceneClock + gestureInterval(state.gestureDraws);
      return;
    }
    const past = now >= gesture.from ? now - gesture.from : now + loop.getClip().duration - gesture.from;
    this.fadeTo(state, loop, IDLE_SKIP_SECONDS, gesture.to + past, state.pose);
  }

  /**
   * Plays the big gesture of a nightmare at rest (`REST_GESTURE`). One that strolled begins it a second after it
   * came to stand, and lets that stand pass where the gesture is not due, another in view just showed theirs,
   * or it stands out of view. How long one came upon standing has stood, or one that fought, is not known, so it
   * waits as long as a stroller stands at most, and from then on begins at any time: only a confined one stands
   * that long. Lying hidden, asleep, or stirred it shows none. Whatever disturbs it, a stroll, a chase, a blow, any
   * one-shot or effect, cuts the gesture wherever it is, over the usual crossfade.
   */
  private stepRestGesture(id: string, state: EntityRenderState, isMoving: boolean): void {
    const rest = state.restGesture;
    if (rest === undefined) return;
    const showing = state.oneShot?.kind === 'restGesture';
    if ((state.oneShot !== undefined && !showing) || state.posing !== undefined || this.effects.busyWith(id) || (isMoving && state.gait !== 'walk')) {
      this.disturbRest(state);
      return;
    }
    if (isMoving) {
      if (showing) this.endOneShot(state);
      rest.opensAt = state.lastMotionTime + REST_GESTURE.beginsSeconds;
      return;
    }
    if (showing || this.sceneClock < rest.opensAt) return;
    const due = this.sceneClock >= Math.max(rest.dueAt, this.restGestureAt + REST_GESTURE.apartSeconds);
    const clip = due && state.pose === 'idle' && state.poseLead === undefined && this.inView(state) ? this.playOneShot(state, 'restGesture') : undefined;
    if (clip === undefined) {
      rest.opensAt = Math.max(rest.opensAt, state.lastMotionTime + NIGHTMARE_WANDER.everySeconds.max);
      return;
    }
    this.restGestureAt = this.sceneClock;
    const { min, max } = REST_GESTURE.everySeconds;
    rest.dueAt = this.sceneClock + clip.duration + min + state.gestureDraws() * (max - min);
  }

  /** Cuts a nightmare's big gesture and has it wait as one does that may be in a fight (`stepRestGesture`). */
  private disturbRest(state: EntityRenderState): void {
    if (state.oneShot?.kind === 'restGesture') this.endOneShot(state);
    if (state.restGesture !== undefined) state.restGesture.opensAt = this.sceneClock + NIGHTMARE_WANDER.everySeconds.max;
  }

  /** The looping action that plays a movement pose, or `undefined` for a model with no clip for it. */
  private movementAction(state: EntityRenderState, pose: AnimationPose): THREE.AnimationAction | undefined {
    const mixer = state.mixer;
    state.carries = this.handsCarry(state);
    const clip = mixer === undefined ? undefined : this.gaitClip(state, pose);
    if (mixer === undefined || clip === undefined) return undefined;
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    // At its own pace, until `paceSteps` sets a step backward or aside to the body's.
    action.timeScale = 1;
    return action;
  }

  /**
   * Whether the body stands squared up for a fight, in `Combat_Idle` where it would stand idle. The
   * player's own does while slot 1 acts on a nightmare they target, since slot 1 acts on a nightmare
   * only as Attack. Any other body does while its posture says so, which the server sends at its step,
   * at most once per 250 ms a dreamer, so the flag can lag by up to 250 ms. A fallen or posed body never
   * does, whatever its posture says, since the flag can outlast a fall by as much.
   */
  private attacking(state: EntityRenderState): boolean {
    if (state.condition === 'fallen' || state.posture?.pose !== undefined) return false;
    if (state.kind !== 'player') return state.posture?.attacking === true;
    const target = this.selection?.mark.acting === true ? this.entityStates.get(this.selection.id) : undefined;
    return target?.kind === 'monster';
  }

  /** The movement pose a body standing still takes: squared up while `attacking` or an egg that stirred, hidden while it lies in wait (`liesHidden`), and idle otherwise. */
  private standingPose(state: EntityRenderState): 'combatIdle' | 'hidden' | 'idle' {
    if (this.roosts.owns(state.id)) return 'hidden';
    if (this.attacking(state) || isStirred(state)) return 'combatIdle';
    return liesHidden(state) ? 'hidden' : 'idle';
  }

  /**
   * Puts a body straight into its stance: one just placed, squared up for a fight or hidden, cut from the idle
   * pose it was measured in, which was never seen, and one found walking before it was up from its bed.
   */
  private layStance(state: EntityRenderState): void {
    const pose = this.standingPose(state);
    const stance = this.movementAction(state, pose);
    if (stance === undefined) return;
    const start = this.poseStart(state, stance, pose);
    this.cutTo(state, stance, pose);
    if (start !== undefined) stance.time = start;
  }

  /** Whether the body lies hidden or still plays its way out of hiding, when a flinch would have it above the ground too soon. */
  private comesOut(state: EntityRenderState): boolean {
    return state.pose === 'hidden' || (state.poseLead !== undefined && COMING_OUT_CLIPS.includes(state.poseLead.getClip().name));
  }

  /** Whether the body lies down, sleeps, or stands up by the clips of a character model that a bed is made for. */
  private liesInBed({ characterModelId, posing }: EntityRenderState): boolean {
    return posing?.pose === 'lying' && this.bedded.has(characterModelId);
  }

  /**
   * Takes the body into the posture's pose, or out of the pose it holds. Into a pose, it fades into
   * the pose's way down, or into its loop where it has none (`poseLoop`): from standing and from a
   * dance over the usual crossfade, and from another pose over `POSE_CHANGE_SECONDS`. A seated body put on another place of its seat
   * shuffles there (`shuffleTo`). Out of a pose, it plays the way up or the release (`leavePose`).
   * The shift rides the way down or up along the hips' travel (`POSE_TRAVEL`, `setPosing`).
   *
   * A fallen body takes no pose, and one that fell while posed holds the pose until its fall takes it
   * from there. A pose taken cuts a one-shot (one on the torso layer fades out over the pose's own
   * fade), a gesture's sequence, and a sheathe or a draw under way. A pose that lies the
   * other way up from a clip the body draws is never blended with it: the body stands up first and
   * takes the new pose from standing (`overturn`).
   */
  private takePose(state: EntityRenderState, posture: Posture | undefined): void {
    const posing = state.posing;
    if (posture?.pose === undefined) {
      if (posing === undefined || state.condition === 'fallen') return;
      if (posing.phase === 'standUp' || posing.phase === 'release') posing.overturning = false;
      else this.leavePose(state, posing, false);
      return;
    }
    if (state.condition === 'fallen') return;
    const pose = posture.pose;
    this.cutSheathing(state);
    if (pose === 'seated' && posing?.seat !== undefined && posing.phase !== 'standUp' && posing.phase !== 'release') {
      const slidTo = this.seatOf(posture.seat);
      if (slidTo !== undefined && samePlacement(slidTo.ref, posing.seat.ref)) {
        this.shuffleTo(state, posing, posing.seat, slidTo);
        return;
      }
    }
    const clips = POSE_CLIPS[pose];
    const idle = this.poseLoop(state, pose);
    if (idle === undefined) {
      if (posing !== undefined) this.setPosing(state, undefined, POSE_CUT_SECONDS, WHOLE_CLIP);
      return;
    }
    const over = this.drawnOverturned(state, pose);
    if (over !== undefined) {
      this.overturn(state, over);
      return;
    }
    const down = this.poseAction(state, clips.down, false);
    const next = down ?? idle;
    const fade = posing === undefined || posing.pose === 'dancing' ? CLIP_TRANSITION_DURATION : POSE_CHANGE_SECONDS;
    // A phrase is played once from its start, so one still drawn from the last dance starts afresh on
    // another action of its clip.
    const rising = this.fadeTo(state, next, fade, isDancePhrase(next) ? 0 : undefined);
    blendTo(state.clips, 'torso', undefined, fade);
    state.oneShot = undefined;
    const sitting = this.sittingOf(pose, posture);
    if (down === undefined) this.setPosing(state, { ...sitting, phase: 'idle', action: rising }, fade, WHOLE_CLIP);
    else this.setPosing(state, { ...sitting, phase: 'down', action: rising }, fade, travelOf(pose).down, rising);
    this.speak(state, POSE_VOICES[pose], rising);
  }

  /**
   * Plays the way up of the pose the body holds, or, for a pose with none, fades it into standing over
   * `POSE_RELEASE_SECONDS`, and a dance over the usual crossfade, `overturning` where the body only
   * stands up to turn over into the posture's pose.
   */
  private leavePose(state: EntityRenderState, posing: Extract<Posing, { phase: 'down' | 'idle' | 'shuffle' }>, overturning: boolean): void {
    const { pose: was, seat, way, turn } = posing;
    const standUp = this.poseAction(state, POSE_CLIPS[was].standUp, false);
    if (standUp !== undefined) {
      const rising = this.fadeTo(state, standUp);
      this.setPosing(
        state,
        { pose: was, seat, way, turn, phase: 'standUp', action: rising, overturning },
        CLIP_TRANSITION_DURATION,
        travelOf(was).standUp,
        rising,
      );
      return;
    }
    const fade = was === 'dancing' ? CLIP_TRANSITION_DURATION : POSE_RELEASE_SECONDS;
    const endsAt = this.sceneClock + fade;
    this.setPosing(state, { pose: was, seat, way, turn, phase: 'release', endsAt, overturning }, fade, WHOLE_CLIP);
    this.applyPose(this.standingPose(state), state, fade);
  }

  /**
   * Stands the body up to turn it over into the posture's pose, since a clip of `over`, which lies the
   * other way up, is still drawn: by the way up or the release of the pose it holds, or by the one
   * under way. A body drawn in no pose, as a cut leaves it with `over`'s clips still falling, waits in
   * a release of `over` for them to fall, its clips playing on as they are. `stepPosing` takes the
   * posture's pose once the body stands and nothing of the other way up is drawn.
   */
  private overturn(state: EntityRenderState, over: Pose): void {
    const posing = state.posing;
    if (posing === undefined) {
      state.posing = { pose: over, seat: undefined, way: undefined, turn: 0, phase: 'release', endsAt: this.sceneClock, overturning: true };
      return;
    }
    if (posing.phase === 'standUp' || posing.phase === 'release') posing.overturning = true;
    else this.leavePose(state, posing, true);
  }

  /**
   * A pose that lies the other way up from `pose` (`turnsOver`) whose clip the body draws, or
   * `undefined` for none: its way down, its loop, or its way up short of its end, which stands. A clip
   * counts only while it weighs anything (`drawnIn`), so one taken up and taken over between two
   * ticks, or during a hit-pause, does not.
   */
  private drawnOverturned(state: EntityRenderState, pose: Pose): Pose | undefined {
    const mixer = state.mixer;
    if (mixer === undefined) return undefined;
    const weights = layerWeights(state.clips.body, mixer.time);
    for (const action of weights.keys()) {
      if (!drawnIn(weights, action)) continue;
      const drawn = poseDrawnBy(action);
      if (drawn !== undefined && turnsOver(drawn, pose)) return drawn;
    }
    return undefined;
  }

  /** The pose drawn for a posture, the seat a seated one sits on, and the way the body sits facing before the posture's turn. */
  private sittingOf(pose: Pose, posture: Posture): Pick<Posing, 'pose' | 'seat' | 'way' | 'turn'> {
    const seat = pose === 'seated' ? this.seatOf(posture.seat) : undefined;
    const way = seat?.facing ?? (pose === 'sitting' ? posture.facing : undefined);
    return { pose, seat, way, turn: posture.turn ?? 0 };
  }

  /**
   * Slides a seated body to another place of its seat, playing the shuffle to its own left or right
   * in place of its sitting loop, the slide eased while the clip has the hips off the seat
   * (`SEAT_SHUFFLE_TRAVEL`). A body without the clip slides over `SEAT_SLIDE_SECONDS`, its loop
   * playing on.
   */
  private shuffleTo(state: EntityRenderState, posing: Posing, from: PlacedSeat, to: PlacedSeat): void {
    const shuffle = this.poseAction(state, SEAT_SHUFFLE_CLIPS[shuffleSide(from, to)], false);
    if (shuffle === undefined) {
      this.setPosing(state, { ...posing, seat: to, way: to.facing, turn: 0 }, SEAT_SLIDE_SECONDS, WHOLE_CLIP);
      return;
    }
    const rising = this.fadeTo(state, shuffle);
    this.setPosing(
      state,
      { pose: posing.pose, seat: to, way: to.facing, turn: 0, phase: 'shuffle', action: rising },
      CLIP_TRANSITION_DURATION,
      SEAT_SHUFFLE_TRAVEL,
      rising,
    );
  }

  /**
   * Puts a body that held a pose before its model was put in straight into the pose's loop, at the
   * pose's full shift and facing the way the pose faces it (`posedFacing`), so it is never seen going
   * down or turning. It cuts
   * from the pose it was measured in, since that pose was never seen.
   */
  private layPosed(state: EntityRenderState, posture: Posture): void {
    const pose = posture.pose;
    const idle = pose === undefined ? undefined : this.poseLoop(state, pose);
    if (pose === undefined || idle === undefined) return;
    const start = pose === 'dancing' ? 0 : this.loopStart(state, idle);
    this.cutTo(state, idle);
    if (start !== undefined) idle.time = start;
    state.posing = { ...this.sittingOf(pose, posture), phase: 'idle', action: idle };
    state.postureShift = { from: this.postureShiftTarget(state), startsAt: this.sceneClock, seconds: 0, window: WHOLE_CLIP };
    state.bodyTurn = undefined;
    this.snapYaw(state);
    this.showHands(state);
  }

  /**
   * Moves a pose on: from its way down or a shuffle into its loop, and out of its way up or its fade into
   * standing, into the posture's pose where the body stood up to turn over, once nothing of the other
   * way up is drawn. Answers whether the pose holds the body's clips, so its movement pose waits.
   */
  private stepPosing(state: EntityRenderState): boolean {
    const posing = state.posing;
    if (posing === undefined) return false;
    switch (posing.phase) {
      case 'down':
      case 'shuffle': {
        if (posing.action.isRunning()) return true;
        const idle = this.poseLoop(state, posing.pose)!;
        state.posing = { ...posing, phase: 'idle', action: this.fadeTo(state, idle, CLIP_TRANSITION_DURATION, this.loopStart(state, idle)) };
        return true;
      }
      case 'idle':
        return true;
      case 'standUp':
        // Held at its end, which stands, while the other way up still falls.
        if (posing.action.isRunning() || this.overturnWaits(state, posing)) return true;
        this.setPosing(state, undefined, 0, WHOLE_CLIP);
        return this.turnOver(state, posing);
      case 'release':
        if (this.sceneClock < posing.endsAt || this.overturnWaits(state, posing)) return false;
        // A release draws the body standing, as no pose does, so the shift eases on as it is: the
        // release's own, or the cut's that a release waiting to turn over was put under.
        state.posing = undefined;
        this.showHands(state);
        return this.turnOver(state, posing);
    }
  }

  /** Whether a body standing up to turn over still draws a clip of the other way up from the posture's pose. */
  private overturnWaits(state: EntityRenderState, posing: Extract<Posing, { phase: 'standUp' | 'release' }>): boolean {
    const pose = state.posture?.pose;
    return posing.overturning && pose !== undefined && this.drawnOverturned(state, pose) !== undefined;
  }

  /**
   * Takes the posture's pose from standing where the body stood up to turn over into it, and answers,
   * as `stepPosing` does, whether the pose now holds the body's clips.
   */
  private turnOver(state: EntityRenderState, posing: Extract<Posing, { phase: 'standUp' | 'release' }>): boolean {
    if (!posing.overturning) return false;
    this.takePose(state, state.posture);
    return state.posing !== undefined && this.stepPosing(state);
  }

  /**
   * Sets the pose drawn, and starts the shift easing from where the body is drawn now toward where
   * the new pose puts it, within `window`. The shift is read here, after the caller's fade. That is
   * safe because a fade sets no drawn clip back, and a clip set back takes its shift off first
   * (`dismount`).
   *
   * With a `clip`, the shift rides the clip's own time, and `window` names shares of it. It starts
   * from where the clip stands, which is past the window's start where the clip was taken up mid-way,
   * and ends by the clip's end. Without a clip, or with one at its end, it runs over `seconds` of the
   * scene's clock.
   *
   * The body turns to the way the new pose faces it (`turnBody`): into a pose over
   * `BODY_TURN_SECONDS`, and out of one over the time left, but never less than `BODY_TURN_SECONDS`.
   * A pose that ends with no time left has turned the body already. The hands follow.
   */
  private setPosing(
    state: EntityRenderState,
    posing: Posing | undefined,
    seconds: number,
    window: readonly [number, number],
    clip?: THREE.AnimationAction,
  ): void {
    const from = this.postureShiftNow(state);
    state.posing = posing;
    const left = this.easeShift(state, from, seconds, window, clip);
    const over = left > 0 ? left : seconds;
    const leaving = posing === undefined || posing.phase === 'standUp' || posing.phase === 'release';
    if (over > 0) this.turnBody(state, leaving ? Math.max(over, BODY_TURN_SECONDS) : BODY_TURN_SECONDS);
    this.showHands(state);
  }

  /**
   * Starts the shift easing from `from`, where the body was drawn before what it is drawn doing
   * changed, toward where that puts it, within `window`, as `setPosing` describes. Answers the
   * seconds left of `clip`.
   */
  private easeShift(state: EntityRenderState, from: ShiftValue, seconds: number, window: readonly [number, number], clip?: THREE.AnimationAction): number {
    const left = clip === undefined ? 0 : clip.getClip().duration - clip.time;
    // A move's draw keeps the body where it draws it, and ends where the new pose puts it.
    if (this.moveHolds(state.postureShift)) return left;
    if (clip !== undefined && left > 0) {
      const start = Math.max(window[0], clipShare(clip));
      state.postureShift = { from, clip, window: [start, start < window[1] ? window[1] : 1] };
      ride(clip, () => this.dismount(state, clip));
    } else {
      state.postureShift = { from, startsAt: this.sceneClock, seconds, window: clip === undefined ? window : WHOLE_CLIP };
    }
    return left;
  }

  /**
   * Takes the shift off `clip` as three sets the clip back, letting it go or starting it over, while
   * the clip still stands where it was drawn: from where the body is drawn then, the shift eases the
   * rest of its way on the scene's clock over what was left of its window, or stands where the pose
   * puts the body once the clip is past it. So no shift reads a clip set back, and none outlasts the
   * clip it rode.
   */
  private dismount(state: EntityRenderState, clip: THREE.AnimationAction): void {
    const shift = state.postureShift;
    if (shift.clip !== clip) return;
    const left = (shift.window[1] - clipShare(clip)) * clip.getClip().duration;
    state.postureShift = left > 0 ? { from: this.postureShiftNow(state), startsAt: this.sceneClock, seconds: left, window: WHOLE_CLIP } : STILL;
  }

  /** Where the pose draws the body now, on its way toward where the pose puts it. */
  private postureShiftNow(state: EntityRenderState): ShiftValue {
    const flown = this.roosts.drawnAt(state.id, state.position, this.sceneClock);
    if (flown !== undefined) return { ...flown, ahead: 0, lift: 0, bodyAhead: 0 };
    const shift = state.postureShift;
    const { from, window } = shift;
    const target = this.postureShiftTarget(state);
    if (shift.clip === undefined && shift.move !== undefined) return movedShift(from, shift.move, target, shiftProgress(shift, this.sceneClock));
    const eased = THREE.MathUtils.smoothstep(shiftProgress(shift, this.sceneClock), window[0], window[1]);
    if (eased >= 1) return target;
    const between = (key: keyof ShiftValue): number => from[key] + (target[key] - from[key]) * eased;
    return { x: between('x'), z: between('z'), ahead: between('ahead'), lift: between('lift'), bodyAhead: between('bodyAhead') };
  }

  /**
   * Where the pose drawn puts the body. A seated body's hips come over the seat's point, where a
   * sitter stands, and its root stands as far ahead of them as the clip sets the hips behind it, so a
   * body turning on its seat turns about the point. It is lifted off its eased ground to the seat's
   * height, a height in the space rather than over the ground, less where its buttocks meet the seat
   * (`SEATED_CLIP`, scaled as the body is). Every other pose, and a pose's way up or release, draws it at
   * its position on the ground. A fallen dreamer held at the fall lies drawn ahead of its position by its people's
   * `FALLEN_BODY_BEHIND`, centered over it, so a body the fall laid back that far lies with its root
   * where it stood.
   */
  private postureShiftTarget(state: EntityRenderState): ShiftValue {
    const posing = state.posing;
    const standing = { x: state.position.x, z: state.position.z, ahead: 0, lift: 0, bodyAhead: 0 };
    if (state.oneShot?.held === true) return state.people === undefined ? standing : { ...standing, bodyAhead: FALLEN_BODY_BEHIND[state.people] };
    if (posing === undefined || posing.phase === 'standUp' || posing.phase === 'release') return standing;
    switch (posing.pose) {
      case 'seated': {
        const seat = posing.seat;
        if (seat === undefined) return standing;
        const scale = state.modelHolder.scale;
        return {
          x: seat.point.x,
          z: seat.point.z,
          ahead: SEATED_CLIP.hipsBehind * scale.z,
          lift: seat.height - SEATED_CLIP.contactHeight * scale.y - state.drawnGround,
          bodyAhead: 0,
        };
      }
      case 'sitting':
      case 'lying':
      case 'pushups':
      case 'situps':
      case 'dancing':
      case 'kneeling':
      case 'laughing':
      case 'crying':
        return standing;
    }
  }

  /**
   * Stands the node where the body is drawn: where its pose puts it, ahead along the way the body is
   * drawn turned, on its eased ground, with the model set off it along that way by `bodyAhead` and
   * raised by as much as its blending clips would sink it (`soleRise`).
   * Answers whether the node moved.
   */
  private placeNode(state: EntityRenderState): boolean {
    const drawn = this.postureShiftNow(state);
    const [across, along] = [Math.sin(state.currentYaw), Math.cos(state.currentYaw)];
    state.modelHolder.position.set(across * drawn.bodyAhead, state.raised - state.waded, along * drawn.bodyAhead);
    const x = drawn.x + across * drawn.ahead;
    const y = state.drawnGround + drawn.lift;
    const z = drawn.z + along * drawn.ahead;
    const node = state.node.position;
    if (node.x === x && node.y === y && node.z === z) return false;
    node.set(x, y, z);
    return true;
  }

  /**
   * The way the body is drawn facing: eased from where it faced as its pose or its turn last changed
   * (`turnBody`) toward the way its pose faces it (`posedFacing`), and once there, that way. A body a
   * swap draws faces the other as drawn until its draw ends.
   */
  private drawnFacing(state: EntityRenderState): Heading {
    const flown = this.roosts.facingOf(state.id, state.position, this.sceneClock);
    if (flown !== undefined) return flown;
    const shift = state.postureShift;
    const other = shift.clip === undefined && shift.move?.faces !== undefined && this.moveHolds(shift) ? this.entityStates.get(shift.move.faces) : undefined;
    if (other !== undefined) {
      const [here, there] = [this.postureShiftNow(state), this.postureShiftNow(other)];
      if (here.x !== there.x || here.z !== there.z) return headingFromVector(there.x - here.x, there.z - here.z);
    }
    const target = this.posedFacing(state);
    const turn = state.bodyTurn;
    const k = turn === undefined ? 1 : (this.sceneClock - turn.startsAt) / turn.seconds;
    if (turn === undefined || k >= 1) return target;
    const delta = turn.delta + angularDistance(heading(turn.from + turn.delta), target);
    // A cubic Hermite from the spin it set out at to rest: a turn taken over mid-way carries on smoothly.
    return heading(turn.from + delta * THREE.MathUtils.smoothstep(k, 0, 1) + turn.spin * turn.seconds * k * (1 - k) ** 2);
  }

  /**
   * The way the pose faces the body. From its way down until its way up, a seated body faces the way
   * its seat looks and a floor sitter the way they sat down, each turned by the posture's quarter
   * turns. Any other body faces the entity's facing, which for a sitter is only the way they look.
   */
  private posedFacing(state: EntityRenderState): Heading {
    const posing = state.posing;
    if (posing === undefined || posing.phase === 'standUp' || posing.phase === 'release' || posing.way === undefined) return state.facing;
    return turnedFacing(posing.way, posing.turn);
  }

  /**
   * Starts the body easing round over `seconds` from the way it is drawn facing now to the way its
   * pose faces it, following that way as it moves meanwhile, and coming to rest there. It sets out at
   * rest, or at the spin of a turn still under way, which it takes over. A half turn goes round the
   * side the entity looks to.
   */
  private turnBody(state: EntityRenderState, seconds: number): void {
    const from = heading(THREE.MathUtils.radToDeg(state.currentYaw));
    const delta = angularDistance(from, this.posedFacing(state));
    const halfTurnLeft = delta === -180 && angularDistance(from, state.facing) > 0;
    state.bodyTurn = { from, delta: halfTurnLeft ? 180 : delta, spin: this.bodySpin(state), startsAt: this.sceneClock, seconds };
  }

  /** How fast the body's turn under way turns it now, toward the way it set out to face, in degrees a second; `0` with none. */
  private bodySpin(state: EntityRenderState): number {
    const turn = state.bodyTurn;
    const k = turn === undefined ? 1 : (this.sceneClock - turn.startsAt) / turn.seconds;
    if (turn === undefined || k >= 1) return 0;
    return (turn.delta * 6 * k * (1 - k)) / turn.seconds + turn.spin * (1 - k) * (1 - 3 * k);
  }

  /**
   * Takes back the head's and the chest's turn the last frame laid over the clips, before the mixer
   * moves them on, so a bone no clip keys never carries it twice.
   */
  private unturnHead(state: EntityRenderState): void {
    for (const { bone, turn } of state.headTurns) bone.quaternion.premultiply(turn.invert());
    state.headTurns = [];
  }

  /**
   * Turns a sitter's head toward the way they look, eased (`HEAD_LOOK`), as far as a neck turns from
   * the way the body is drawn facing, with the chest taking a share. It turns from their way down
   * through their way up, so the head comes round with the body as it turns to stand. Each turn is about the space's
   * up, taken into the bone's parent's own axes, laid over whatever the clips put the bone in. Any
   * other body eases the head back to the body.
   */
  private turnHead(state: EntityRenderState, dt: number): void {
    const posing = state.posing;
    const looking = posing !== undefined && looksAround(posing.pose);
    const limit = THREE.MathUtils.degToRad(HEAD_LOOK.limitDegrees);
    const target = looking ? clamp(THREE.MathUtils.degToRad(angularDistance(this.drawnFacing(state), state.facing)), -limit, limit) : 0;
    state.headLook = target + (state.headLook - target) * Math.exp(-dt / HEAD_LOOK.easeSeconds);
    if (target === 0 && Math.abs(state.headLook) < 1e-4) state.headLook = 0;
    const head = state.headBone;
    if (head === undefined || state.headLook === 0) return;
    const chest = state.chestBone;
    const shares =
      chest === undefined
        ? [{ bone: head, share: 1 }]
        : [
            { bone: chest, share: 1 - HEAD_LOOK.headShare },
            { bone: head, share: HEAD_LOOK.headShare },
          ];
    for (const { bone, share } of shares) {
      const parent = bone.parent;
      if (parent === null) continue;
      parent.updateWorldMatrix(true, false);
      const up = new THREE.Vector3(0, 1, 0).transformDirection(parent.matrixWorld.clone().invert());
      const turn = new THREE.Quaternion().setFromAxisAngle(up, state.headLook * share);
      bone.quaternion.premultiply(turn);
      state.headTurns.push({ bone, turn });
    }
  }

  /**
   * The action a pose holds the body in: its loop, or for a dance the next phrase of the body's own
   * shuffle; `undefined` for a body without it, which takes the pose without a loop.
   */
  private poseLoop(state: EntityRenderState, pose: Pose): THREE.AnimationAction | undefined {
    return pose === 'dancing' ? this.nextPhrase(state) : this.poseAction(state, POSE_CLIPS[pose].idle, true);
  }

  /**
   * The action of the next phrase the body dances (`EntityRenderState.dance`), played once and held,
   * or `undefined` for a body without a mixer or whose model lacks any of `DANCE_PHRASES`, which draws
   * none from its shuffle.
   */
  private nextPhrase(state: EntityRenderState): THREE.AnimationAction | undefined {
    if (state.mixer === undefined || DANCE_PHRASES.some((name) => this.bodyClip(state, () => name) === undefined)) return undefined;
    return this.poseAction(state, state.dance(), false);
  }

  /**
   * Joins the phrase a dancing body plays to its next where this step of `seconds` reaches the
   * phrase's end, the next starting as far into it as the step goes past that end, so no beat is lost
   * or danced twice. The phrases meet at their ends, so the join is a cut that draws no blend. It runs
   * just before the mixer moves on by the same step, a hit-pause holding both, and only while the
   * phrase it started still rises, so one a change took over from never takes the body back. A
   * phrase outlasts `MAX_TICK_DELTA`, so a step crosses one end at most.
   */
  private stepDance(state: EntityRenderState, seconds: number): void {
    const posing = state.posing;
    if (posing?.pose !== 'dancing' || posing.phase !== 'idle' || posing.action !== state.action) return;
    const over = posing.action.time + seconds - posing.action.getClip().duration;
    const next = over < 0 ? undefined : this.nextPhrase(state);
    if (next === undefined) return;
    // Started `seconds` before `over`, so the mixer moving on by the step stands it there.
    state.posing = { ...posing, action: this.fadeTo(state, next, 0, over - seconds) };
  }

  /** The action of one of a pose's clips on the body, looping or played once and held; `undefined` for a body without a mixer or without the clip. */
  private poseAction(state: EntityRenderState, clipName: string | undefined, loop: boolean): THREE.AnimationAction | undefined {
    if (state.mixer === undefined || clipName === undefined) return undefined;
    const clip = this.bodyClip(state, () => clipName);
    if (clip === undefined) return undefined;
    const action = state.mixer.clipAction(clip);
    if (loop) {
      action.setLoop(THREE.LoopRepeat, Infinity);
    } else {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    return action;
  }

  /** The clip of the body's model that `name` picks from the names of those it carries; `undefined` for one it does not carry. */
  private bodyClip(state: EntityRenderState, name: (available: readonly string[]) => string | undefined): THREE.AnimationClip | undefined {
    const clips = this.bodyClips(state);
    const picked = name(clips.map((clip) => clip.name));
    return picked === undefined ? undefined : clips.find((clip) => clip.name === picked);
  }

  private bodyClips(state: EntityRenderState): THREE.AnimationClip[] {
    return this.assets.clipsFor(state.modelHolder.children[0] ?? state.modelHolder);
  }

  /** The place to sit on a reference names, in the space entered; `undefined` for none, or for a place no held sector has. */
  private seatOf(ref: SeatRef | undefined): PlacedSeat | undefined {
    return seatOf(this.seats(), ref);
  }

  /**
   * Whether the hands are drawn empty: sheathed, held in a pose, drawn posed until the body stands,
   * put away for a gesture or to reach for a thing, or lying fallen. While a sheathe plays they are put away
   * from its contact on, and while a draw plays they come back at its contact.
   */
  private handsHidden(state: EntityRenderState): boolean {
    const layer = state.sheathing;
    // A tool as long as a pole would pass through the floor on its way to the belt, so it is put away for the whole of either clip.
    const away =
      layer === undefined
        ? state.posture?.sheathed === true || state.emoteSequence !== undefined || state.handling?.oneShot === 'reach'
        : layerHidesHands(layer) || handPieces(state.outfit).some((piece) => piece.wearId !== undefined);
    return away || state.posture?.pose !== undefined || state.posing !== undefined || this.liesFallen(state);
  }

  /**
   * Whether a fallen body is down on the ground: from its fall's landing (`FALL_LANDS`), at once
   * under reduced motion, in a stalled tab, or without a fall to play, and from the start for one
   * laid fallen. Not while its fall still waits for its blow.
   */
  private liesFallen(state: EntityRenderState): boolean {
    if (state.condition !== 'fallen' || state.fallsAt !== undefined) return false;
    const fall = state.oneShot;
    if (fall?.held !== true || this.reducedMotion || this.effects.stalled(this.now())) return true;
    return fall.action.time >= FALL_LANDS * fall.action.getClip().duration;
  }

  /**
   * Plays `SHEATHE_CLIP` over the upper body as the hands are put away, or `DRAW_CLIP` as they are
   * drawn again, whatever the legs are doing, or turns one under way toward the hands asked for
   * (`turnHands`). A body posed or standing up out of a pose, fallen, or playing a one-shot plays
   * none, nor does any under reduced motion or in a stalled tab, so its hands change at once. A wave
   * or a cheer under way plays none over it and keeps the hands away, since it ends on the hands the
   * posture holds.
   */
  private sheatheHands(state: EntityRenderState, sheathed: boolean): void {
    if (state.emoteSequence !== undefined) return;
    if (state.sheathing !== undefined) {
      this.turnHands(state, state.sheathing, sheathed);
      return;
    }
    const still =
      state.posture?.pose !== undefined || state.posing !== undefined || state.condition === 'fallen' || this.oneShotIsPlaying(state) || this.reducedMotion;
    if (!still && !this.effects.stalled(this.now())) this.playHandsLayer(state, sheathed ? SHEATHE_CLIP : DRAW_CLIP);
  }

  /**
   * Turns the clip under way toward the hands asked for, unless it already ends there. Before its
   * contact it turns round where it stands and plays back to its start, so the hands never change.
   * Past it, the other clip takes over, crossfading over `CLIP_TRANSITION_DURATION`. It starts short
   * of its own contact by the share this clip is past its contact, so the hand heads back to the belt
   * and the hands change only at that clip's contact. A body without the other clip has its hands change at once.
   */
  private turnHands(state: EntityRenderState, layer: THREE.AnimationAction, sheathed: boolean): void {
    const sheathes = layer.getClip().name === SHEATHE_CLIP;
    const endsSheathed = sheathes === layer.timeScale > 0;
    if (endsSheathed === sheathed) return;
    const contact = sheathes ? SHEATHE_CONTACT_SECONDS : DRAW_CONTACT_SECONDS;
    if (layer.time < contact) {
      layer.timeScale = -layer.timeScale;
      return;
    }
    const next = this.handsLayerAction(state, sheathes ? DRAW_CLIP : SHEATHE_CLIP);
    if (next === undefined) {
      this.cutSheathing(state);
      return;
    }
    const past = (layer.time - contact) / (layer.getClip().duration - contact);
    this.startHandsLayer(state, next, (sheathes ? DRAW_CONTACT_SECONDS : SHEATHE_CONTACT_SECONDS) * (1 - past));
  }

  /** Raises a hands clip from `time` seconds into it, silent where no sound could start now. */
  private startHandsLayer(state: EntityRenderState, action: THREE.AnimationAction, time: number): void {
    state.hushed = !this.audible();
    state.sheathing = blendTo(state.clips, 'hands', action, CLIP_TRANSITION_DURATION, time);
  }

  /**
   * Starts `SHEATHE_CLIP` or `DRAW_CLIP` over the upper body from its start, where the body has it,
   * rising over `CLIP_TRANSITION_DURATION` from nothing (`blendTo`).
   */
  private playHandsLayer(state: EntityRenderState, clipName: string): void {
    const action = this.handsLayerAction(state, clipName);
    if (action === undefined) return;
    this.startHandsLayer(state, action, 0);
  }

  /**
   * The action that layers `SHEATHE_CLIP` or `DRAW_CLIP` over the upper body once (`upperBodyLayer`),
   * or `undefined` for a model without the clip. `blendTo` sets it playing forward and weighs it.
   */
  private handsLayerAction(state: EntityRenderState, clipName: string): THREE.AnimationAction | undefined {
    if (state.mixer === undefined) return undefined;
    const clip = this.bodyClip(state, () => clipName);
    if (clip === undefined) return undefined;
    const action = state.mixer.clipAction(entry(this.upperBodyLayers, clip, () => upperBodyLayer(clip)));
    action.setLoop(THREE.LoopOnce, 1);
    return action;
  }

  /**
   * Shows or empties the hands as a sheathe or a draw passes its contact. Once it has played out,
   * which three plays no more, it settles the clips at once, so the hands' layer no longer has it
   * rising, and it is let go as any other action is (`settleClips`).
   */
  private stepSheathing(state: EntityRenderState, sheathing: THREE.AnimationAction): void {
    if (!sheathing.isRunning()) {
      settleClips(state.clips, sheathing.getMixer().time);
      state.sheathing = undefined;
    }
    this.showHands(state);
  }

  /**
   * Cuts a gesture's sequence and a sheathe or a draw under way, fading the clips out from
   * where they weigh with the one that cuts them (`blendTo`), and the hands follow the posture at once.
   */
  private cutSheathing(state: EntityRenderState): void {
    state.emoteSequence = undefined;
    blendTo(state.clips, 'hands', undefined, CLIP_TRANSITION_DURATION);
    state.sheathing = undefined;
    this.showHands(state);
  }

  /**
   * Plays a gesture. A dreamer whose hands hold something drawn puts it away first, gestures with
   * them empty, and draws it again after (`stepEmoteSequence`), so nothing they hold
   * passes through their head. Hands empty, sheathed, or already drawn empty, by a pose or a draw
   * short of its contact, go straight to the gesture. Under reduced motion, or while a one-shot plays,
   * the hands empty at once. A model without the gesture's clip plays nothing.
   */
  private gesture(state: EntityRenderState, emote: Gesture): void {
    if (this.oneShotAction(state, emote) === undefined) return;
    const audible = this.audible();
    if (handPieces(state.outfit).length === 0 || state.posture?.sheathed === true) {
      this.startGesture(state, emote, audible);
      return;
    }
    if (state.emoteSequence?.phase === 'sheathe') {
      state.emoteSequence = { emote, phase: 'sheathe', audible };
      return;
    }
    if (this.reducedMotion || this.oneShotIsPlaying(state) || this.handsHidden(state)) {
      this.startGesture(state, emote, audible);
      return;
    }
    state.emoteSequence = { emote, phase: 'sheathe', audible };
    if (state.sheathing === undefined) this.playHandsLayer(state, SHEATHE_CLIP);
    else this.turnHands(state, state.sheathing, true);
    if (state.sheathing === undefined) this.startGesture(state, emote, audible);
  }

  /** Plays a gesture's clip with the hands drawn empty, until the sequence draws them again. Unless `audible`, it has no voice. */
  private startGesture(state: EntityRenderState, emote: Gesture, audible: boolean): void {
    state.emoteSequence = this.playOneShot(state, emote) === undefined ? undefined : { emote, phase: 'gesture', audible };
    if (!audible) state.utterance?.hush();
    this.showHands(state);
  }

  /**
   * Moves a gesture's sequence on: from putting the hands away into the gesture once the
   * sheathe has played, and from the gesture to drawing them again once it has. The hands end as the
   * posture holds them, however it changed meanwhile, drawn by `DRAW_CLIP` where they are drawn,
   * hold something, and the body may play it.
   */
  private stepEmoteSequence(state: EntityRenderState, sequence: EmoteSequence): void {
    if (sequence.phase === 'sheathe') {
      if (state.sheathing === undefined) this.startGesture(state, sequence.emote, sequence.audible);
      return;
    }
    if (this.oneShotIsPlaying(state)) return;
    state.emoteSequence = undefined;
    if (state.posture?.sheathed !== true && handPieces(state.outfit).length > 0) this.sheatheHands(state, false);
    if (!sequence.audible) state.hushed = true;
    this.showHands(state);
  }

  /** Shows what the hands hold, or draws them empty. */
  private showHands(state: EntityRenderState): void {
    const shown = !this.handsHidden(state);
    for (const prop of Object.values(state.heldProps)) prop.visible = shown;
  }

  /**
   * Plaques are never hidden by each other's depth, so which draws over which is their draw order: the
   * target's, the more hurt over the less hurt, then the rest, nearer the camera over further. The name
   * and the bar of a body the player looks at show through the world, while any other is hidden by it.
   */
  private orderPlaques(): void {
    for (const [id, state] of this.entityStates) {
      const order = this.occluders.overSpots(this.plaqueOrder(id, state.condition));
      const throughWorld = this.looksAt(id);
      for (const plaque of [state.namePlaque, state.healthBar]) {
        if (plaque === undefined) continue;
        plaque.plate.renderOrder = order;
        plaque.plate.material.depthTest = !throughWorld;
      }
    }
  }

  private looksAt(id: string): boolean {
    return this.isTarget(id) || this.pointed === id;
  }

  private plaqueOrder(id: string, condition: Condition): number {
    if (this.isTarget(id)) return PLAQUE_ORDER.target;
    // `CONDITIONS` runs from hale to fallen.
    const band = CONDITIONS.indexOf(condition);
    return band > 0 ? PLAQUE_ORDER.hurt + band - 1 : PLAQUE_ORDER.rest;
  }

  private refreshPlaques(...entityIds: (string | undefined)[]): void {
    for (const id of new Set(entityIds)) {
      const state = id === undefined ? undefined : this.entityStates.get(id);
      if (state !== undefined) this.redrawPlaques(state);
    }
  }

  /** Draws a body's name and bar anew, each where what it shows has changed, and takes away what it no longer shows. */
  private redrawPlaques(state: EntityRenderState): void {
    const { name, bar } = this.plaqueLooks(state);
    state.namePlaque = this.redrawn(state, state.namePlaque, name, nameQuad);
    state.healthBar = this.redrawn(state, state.healthBar, bar, healthBarQuad);
    this.placeName(state);
  }

  /** The plaque a body shows of `look`: the last while `look` is the same by value, else a new one from `draw` in its place, and none without a `look`. The one it replaces is disposed. */
  private redrawn<Look>(
    state: EntityRenderState,
    last: Plaque | undefined,
    look: Look | undefined,
    draw: (look: Look) => Omit<Plaque, 'shown'>,
  ): Plaque | undefined {
    if (look === undefined) {
      disposeSubtree(last?.container);
      return undefined;
    }
    const shown = JSON.stringify(look);
    if (shown === last?.shown) return last;
    disposeSubtree(last?.container);
    const plaque = { ...draw(look), shown };
    plaque.container.scale.setScalar(this.overlayScale);
    state.node.add(plaque.container);
    return plaque;
  }

  private plaqueLooks(state: EntityRenderState): { name: NameLook | undefined; bar: BarLook | undefined } {
    const { id, kind, condition } = state;
    const targeted = this.isTarget(id);
    const shows = plaquesOf({
      kind,
      condition,
      own: kind === 'player',
      targeted,
      pointed: this.pointed === id,
      speaking: this.bubbles.has(id),
      bodiless: state.isPlaceholder && this.coming(this.bodyStem(state)) && !liesInWait(state),
    });
    // A nightmare's name is its kind's catalog key, or an elite's, and a summon is a Shade; a dreamer's or an NPC's is their own.
    const text = kind === 'monster' ? t(nightmareLabelKey(state.name, state.trait, state.named)) : kind === 'summon' ? t('Shade') : state.name;
    const share = (targeted ? this.targetHealth : undefined) ?? this.nearbyHealth.get(id) ?? conditionMidpoint(condition);
    return {
      name: shows.name ? { text, color: nameColor(state, this.ownLevel) } : undefined,
      bar: shows.bar ? { fill: barFill(share), color: HEALTH_COLORS[conditionOf(share, 1)] } : undefined,
    };
  }

  /** Stands a body's name over its head as drawn, clear of what the head wears, or over its quest mark, so the mark holds still as the name comes and goes. */
  private placeName(state: EntityRenderState): void {
    if (state.namePlaque === undefined) return;
    const { container, plate } = state.namePlaque;
    let lift: number = NAME_HEAD_GAP;
    if (this.questMarkers.markerOf(state.id) === undefined) {
      container.position.copy(this.headPoint(state, this.headRise(state))).sub(state.node.position);
    } else {
      const { up, tall } = this.questMarkers.reach();
      container.position.set(0, state.headHeight - state.waded + up, 0);
      lift = tall / this.overlayScale;
    }
    plate.position.y = lift + plate.geometry.parameters.height / 2;
  }

  /** How far up the screen the name over a body reaches past the top of its head as it stands, in meters: 0 for a body that shows none, or whose name ends lower, as over one lying down. */
  private nameReach(entityId: string): number {
    const state = this.entityStates.get(entityId);
    if (state?.namePlaque === undefined) return 0;
    const { container, plate } = state.namePlaque;
    const top = (plate.position.y + plate.geometry.parameters.height / 2) * this.overlayScale;
    return Math.max(
      0,
      container.position
        .clone()
        .setY(container.position.y - state.headHeight + state.waded)
        .dot(UP_VIEW) + top,
    );
  }

  /** Finds the model's head bone and how high it stands over the feet, and its chest bone. The model must stand in its idle pose, the one `headHeight` is measured in. A head bone at or below the feet is not kept. */
  private findHeadBone(state: EntityRenderState, model: THREE.Object3D): void {
    let bone: THREE.Object3D | undefined;
    let chest: THREE.Object3D | undefined;
    model.traverse((object) => {
      if (!(object as THREE.Bone).isBone) return;
      if (bone === undefined && object.name.toLowerCase() === 'head') bone = object;
      if (chest === undefined && object.name.toLowerCase() === 'chest') chest = object;
    });
    state.chestBone = chest;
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
    state.clips = bodyClipLayers();
    state.action = undefined;
    state.oneShot = undefined;
    state.sheathing = undefined;
    state.emoteSequence = undefined;
    state.posing = undefined;
    state.postureShift = STILL;
    // The new model is measured standing at the node, whatever shift the old one lay at.
    state.modelHolder.position.set(0, 0, 0);
    state.headTurns = [];
    state.raised = 0;
    state.core = undefined;
    const model = this.assets.character(state.characterModelId);
    if (model === undefined) {
      state.modelHolder.scale.setScalar(1);
      const placeholder = entityPlaceholder(state.radius);
      enableShadows(placeholder, MOVING_SHADOW_LAYER);
      state.modelHolder.add(placeholder);
      state.isPlaceholder = true;
      state.mixer = undefined;
      state.headHeight = this.measureBody(state).headHeight;
      // A body still to come shows as its name over its shade until it does. The box stands for one that failed.
      if (this.coming(this.bodyStem(state))) disposeSubtree(placeholder);
      state.bodyReach = 0;
      state.clearance = 0;
      state.headBone = undefined;
      state.chestBone = undefined;
      state.standingSkin = undefined;
      state.grassBones = [];
      state.soles = [];
      state.restGesture = undefined;
      return;
    }
    // The pack's bodies carry each hair fit as a morph target exported at full weight; the body is drawn, measured,
    // and baked bare, and a headpiece's fit is applied in its bake alone.
    for (const mesh of bodyMeshes(model)) mesh.morphTargetInfluences?.fill(0);
    enableShadows(model, MOVING_SHADOW_LAYER);
    state.modelHolder.add(model);
    state.core = litCore(model, state.characterModelId);
    const people = state.people === undefined ? undefined : peopleScale(this.registry, state.people);
    if (people === undefined) state.modelHolder.scale.setScalar(CHARACTER_SCALE);
    else state.modelHolder.scale.set(...people).multiplyScalar(CHARACTER_SCALE);
    state.mixer = new THREE.AnimationMixer(model);
    state.isPlaceholder = false;
    // Posed first: until a clip plays, a model's bones rest wherever its file left them, which need not be a pose at all.
    this.applyPose('idle', state);
    stepClips(state.mixer, state.clips, 0);
    ({ headHeight: state.headHeight, bodyReach: state.bodyReach, clearance: state.clearance } = this.measureBody(state));
    state.standingSkin = standingSkin(state.node, bodyMeshes(model)[0]?.skeleton);
    this.findHeadBone(state, model);
    state.grassBones = GRASS_BONES.flatMap(({ name, foot }) => {
      const bone = model.getObjectByName(name);
      return bone === undefined ? [] : [{ bone, foot }];
    });
    state.soles = state.people === undefined ? [] : solesOf(bodyMeshes(model)[0]?.skeleton);
    state.restGesture =
      this.oneShotAction(state, 'restGesture') === undefined
        ? undefined
        : { dueAt: this.sceneClock + state.gestureDraws() * REST_GESTURE.everySeconds.max, opensAt: this.sceneClock + NIGHTMARE_WANDER.everySeconds.max };
    // After the body is measured, so a raised blade counts toward neither its height nor its reach.
    this.hangHeldProps(state);
    // A fall still waiting for its blow plays from the start once the blow lands (`fallsAt`).
    if (state.condition === 'fallen' && state.fallsAt === undefined) this.layFallen(state);
    else if (this.standingPose(state) !== 'idle') this.layStance(state);
    else if (state.condition !== 'fallen' && state.posture !== undefined) this.layPosed(state, state.posture);
    this.dressBody(state);
  }

  /**
   * Replaces the models hung on the hands' bones with those for what they hold now, drawn empty while
   * the hands are hidden (`handsHidden`): an item's hand model, or a copy of an NPC's tool once it has
   * loaded. A hand whose item or tool has no model, and a body without the bone (a placeholder, a
   * nightmare), draws nothing there.
   */
  private hangHeldProps(state: EntityRenderState): void {
    for (const prop of Object.values(state.heldProps)) prop.removeFromParent();
    state.heldProps = {};
    const model = state.modelHolder.children[0];
    if (state.isPlaceholder || model === undefined) return;
    for (const piece of handPieces(state.outfit)) {
      const bone = model.getObjectByName(HAND_BONES[piece.slot]);
      const prop = bone === undefined ? undefined : this.heldModel(state, piece);
      if (bone === undefined || prop === undefined) continue;
      enableShadows(prop, MOVING_SHADOW_LAYER);
      prop.traverse((object) => (object.userData[HELD_PROP] = true));
      bone.add(prop);
      state.heldProps[piece.slot] = prop;
    }
    this.showHands(state);
  }

  /**
   * What a hand holding `piece` draws: an item's hand model, or a copy of the NPC's tool its people's
   * body holds (`wornLook`), which starts loading the first time a hand holds it and hangs once it
   * comes.
   */
  private heldModel(state: EntityRenderState, piece: OutfitPiece & { slot: Hand }): THREE.Object3D | undefined {
    if (piece.baseId !== undefined) return this.assets.hand(piece.baseId);
    const stem = this.toolStem(state, piece);
    if (stem === undefined) return undefined;
    const tool = this.heldTools.get(stem);
    if (tool === undefined) this.requestTool(stem);
    return tool?.clone();
  }

  /** Starts loading an NPC's tool not loaded or loading yet. Once it comes, every body holding it hangs it. */
  private requestTool(stem: string): void {
    if (this.toolsLoading.has(stem)) return;
    this.toolsLoading.add(stem);
    void this.assets.wear(stem).then((model) => {
      this.toolsLoading.delete(stem);
      this.heldTools.set(stem, model ?? null);
      for (const state of this.entityStates.values()) if (this.holdsTool(state, stem)) this.hangHeldProps(state);
    });
  }

  private holdsTool(state: EntityRenderState, stem: string): boolean {
    return handPieces(state.outfit).some((piece) => piece.wearId !== undefined && this.toolStem(state, piece) === stem);
  }

  /** What an NPC's tool is drawn with in a hand of its people. */
  private toolStem({ people }: EntityRenderState, piece: OutfitPiece): string | undefined {
    return people === undefined ? undefined : wornLook(this.registry, piece, people)?.stem;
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

  /** What a body wears: each worn piece's row, of the wardrobe or of `npcWear`, and the stem it is worn as on its people, in `EQUIP_SLOTS` order. */
  private wornRows(state: EntityRenderState): { row: WardrobeRow | NPCWearRow; stem: string; slot: EquipSlot }[] {
    const people = state.people;
    if (people === undefined) return [];
    return wornPieces(state.outfit).flatMap((piece) => {
      const look = wornLook(this.registry, piece, people);
      return look === undefined ? [] : [{ ...look, slot: piece.slot }];
    });
  }

  /**
   * Starts loading a worn piece not loaded or loading yet. Once it comes, every body wearing it is queued to be
   * dressed again. While the player waits to join, what the reel's bodies wear beside what they wait for is held
   * back (`askForHeldWear`), so no shot opens on a body undressed.
   */
  private requestWear(stem: string | undefined): void {
    if (stem === undefined || this.wornModels.has(stem) || this.wearing.has(stem)) return;
    this.wearing.add(stem);
    if (this.joining?.waited === true && !this.joining.stems.has(stem)) {
      this.wearHeld.add(stem);
      return;
    }
    void this.assets.wear(stem).then((loaded) => {
      this.wearing.delete(stem);
      const model = loaded !== undefined && skinnedMeshes(loaded).length === 0 ? undefined : loaded;
      if (loaded !== model) console.error(`worn piece "${stem}" has no skinned mesh to wear; its wearer keeps the base clothes`);
      if (model !== undefined) this.wardrobeTextures.adopt(model);
      this.wornModels.set(stem, model ?? null);
      for (const state of this.entityStates.values()) if (this.wornRows(state).some((worn) => worn.stem === stem)) this.dressBody(state);
    });
  }

  /** Asks again for the worn pieces held back while the player waited to join, for the bodies still here. */
  private askForHeldWear(): void {
    if (this.wearHeld.size === 0) return;
    for (const stem of this.wearHeld) this.wearing.delete(stem);
    this.wearHeld.clear();
    for (const state of this.entityStates.values()) this.dressBody(state);
  }

  /**
   * Whether a body is drawn in all it wears: nothing of it loading and nothing of it queued. The box of a body
   * that failed to load counts as dressed, and a body still to come does not.
   */
  private isDressed(state: EntityRenderState): boolean {
    if (state.isPlaceholder) return !this.coming(this.bodyStem(state));
    return !this.dressing.has(state.id) && this.wornRows(state).every(({ stem }) => !this.wearing.has(stem));
  }

  /**
   * Dresses the queued bodies a step at a time, the local player's first, then the rest in the order
   * they were queued. A step starts only while the frame's loading work since `started` plus that
   * step's worst case stays within `LOADING_BUDGET_MS`. The frame's first step always runs unless the
   * frame's loading work already took much of it, building in reach or disposing a sector (`spent`), so
   * the queue moves on however long a step may take, and neither adds a second overrun. While nothing of
   * the world is seen it dresses every body at once.
   */
  private dressQueued(started: number, spent: boolean): void {
    for (let first = !spent; ; first = false) {
      const step = this.nextDressingStep();
      if (step === undefined || (!first && !this.unseen && this.now() - started + WARDROBE_STEP_MS[step.kind] > LOADING_BUDGET_MS)) return;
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
    const worn: (WardrobeRow | NPCWearRow)[] = [];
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
   * How far what the head wears stands above the head, in meters as drawn: the highest of its baked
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

  /** Takes a drawn sector's group away, after what the scene keeps of its placements (`forgetDrawn`). */
  private disposeSector(name: string): void {
    const drawn = this.sectors.get(name);
    if (drawn === undefined) return;
    this.forgetDrawn(drawn);
    disposeSubtree(drawn.group);
    this.sun.markDirty();
  }

  /** Draws the curtain of a bed as somebody lies down behind it, and back as they stand up again. One come upon asleep lies behind it drawn. */
  private stepCurtains(sleepers: readonly Sleeper[]): void {
    if (sleepers.length === 0 && this.drawnCurtains.size === 0) return;
    for (const drawn of this.sectors.values()) {
      for (const [index, placement] of drawn.view.placements.entries()) {
        const curtain = this.curtains.get(placement.modelId);
        if (curtain === undefined) continue;
        const key = curtainKey(drawn, placement);
        const at = sectorPointInSpace(drawn.view, placement);
        const beside = sleepers.filter((each) => each.characterModelId === curtain.sleeper && distance(each.at, at) <= CURTAIN_REACH_METERS);
        const shut = beside.some(({ phase }) => phase !== 'rising');
        if (shut === this.drawnCurtains.has(key)) continue;
        if (shut) this.drawnCurtains.add(key);
        else this.drawnCurtains.delete(key);
        const goesToBed = ({ clips }: Sleeper): boolean => clips.some(({ name, time }) => name === COVER_CLIPS[0] && time <= CURTAIN_BEGINS_SECONDS);
        this.moveCurtain(drawn, index, beside.find(shut ? goesToBed : ({ phase }) => phase === 'rising'));
      }
    }
  }

  /**
   * Stands the curtain as it is to hang now. With a `mover`, who goes to bed or gets up behind it, it gets there
   * by its movement, played on or back. Without one it hangs so at once.
   */
  private moveCurtain(drawn: DrawnSector, index: number, mover: Sleeper | undefined): void {
    const was = drawn.placements[index];
    if (was === undefined) return;
    const placement = this.asShown(drawn, drawn.view.placements[index]!);
    if (placement.modelId === was.placement.modelId) return;
    const going = this.moves.of(drawn, index);
    if (going !== undefined) this.moves.end(going);
    const found = mover && curtainMovement(this.registry, was.placement.modelId, placement.modelId);
    const move = found && this.moves.prepare(drawn, index, found, placement.modelId, was.placement, {}, this.sceneClock);
    if (found !== undefined) {
      const handling = { entityId: mover!.id, thingId: placement.id, at: sectorPointInSpace(drawn.view, placement) };
      this.handlingSounds.hear(handling, found.movement, { own: false, runs: true, done: true, backward: move?.backward === true });
    }
    this.changeTo(drawn, index, placement, move);
  }

  /** Every body in a bed made for it (`liesInBed`), as this frame draws it. */
  private sleepers(): Sleeper[] {
    const sleepers: Sleeper[] = [];
    for (const [id, state] of this.entityStates) {
      if (!this.liesInBed(state)) continue;
      const weights = state.mixer === undefined ? [] : [...layerWeights(state.clips.body, state.mixer.time)];
      const clips = weights.map(([action, weight]) => ({ name: action.getClip().name, time: action.time, weight }));
      sleepers.push({ id, characterModelId: state.characterModelId, at: state.position, phase: BED_PHASES[state.posing!.phase], clips });
    }
    return sleepers;
  }

  /** Lets go of all the scene keeps of a drawn sector's placements outside its group: their quest marks, glints, flames, smoke, clock hands, spots, movements, drawn curtains, and gates held open. */
  private forgetDrawn(drawn: DrawnSector | undefined): void {
    this.forgetMarks(drawn);
    for (const thing of drawn?.view.things ?? []) {
      const id = thingId(drawn!.view.name, thing.id);
      this.glints.forget(id);
      this.heldOpen.delete(id);
    }
    this.forgetFlames(drawn);
    for (const { node } of drawn?.placements ?? []) {
      this.smoke.forget(node);
      this.clockHands.forget(node);
    }
    this.forgetOccluders(drawn);
    if (drawn === undefined) return;
    this.moves.forget(drawn);
    for (const placement of drawn.view.placements) this.drawnCurtains.delete(curtainKey(drawn, placement));
  }

  /** Gives back the quest marks over a drawn sector's fixtures, which belong to the pool rather than to the sector. */
  private forgetMarks(drawn: DrawnSector | undefined): void {
    for (const fixture of drawn?.fixtures ?? []) this.questMarkers.forget(fixture.carrierId);
  }

  /** Takes a drawn sector's flames off those the pool lights. */
  private forgetFlames(drawn: DrawnSector | undefined): void {
    for (const placed of drawn?.placements ?? []) this.forgetFlame(placed);
  }

  /** Draws a drawn sector's placements whole again, with no spot in them. */
  private forgetOccluders(drawn: DrawnSector | undefined): void {
    for (const { node } of drawn?.placements ?? []) this.occluders.forget(node);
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
   * each fixture it carries, marked as the session last asked, among the flames outdoors where it carries
   * one, and pickable as a seat for a model with places to sit.
   */
  private buildStep(drawn: DrawnSector): void {
    const placement = this.asShown(drawn, drawn.view.placements[drawn.placements.length]!);
    const placed = this.buildPlacement(placement, drawn, drawn.placements.length);
    drawn.placements.push(placed);
    drawn.group.add(placed.node);
    drawn.group.stir();
    this.sun.markDirty();
    if (!this.unbuilt(drawn)) this.markContactsDue(drawn.view.name);
    for (const fixture of drawn.view.fixtures) {
      if (fixture.placement !== placed.placement.id) continue;
      const anchor = new THREE.Object3D();
      anchor.position.set(placed.node.position.x, 0, placed.node.position.z);
      drawn.group.add(anchor);
      const carrierId = fixtureCarrierId(drawn.view.name, fixture.id);
      drawn.fixtures.push({ carrierId, node: placed.node, anchor });
      this.questMarkers.show(carrierId, anchor, this.questMarkerOf.get(carrierId));
    }
    this.keepFlame(drawn, placed);
    for (const thing of drawn.view.things) if (thing.placement === placed.placement.id) this.showThing(drawn, thing);
    if (objectModel(this.registry, placed.placement.modelId)?.seats !== undefined) {
      // A placement never moves once built, and a press may come before the render that would place it.
      placed.node.updateWorldMatrix(true, true);
      drawn.seats.push({ placementId: placed.placement.id, node: placed.node });
    }
  }

  /** The flame a lamp a dreamer may light burns with once lit; `undefined` for any other placement. */
  private flameToLight({ view }: DrawnSector, placementId: string): Flameholder | undefined {
    const change = view.things.flatMap(thingChanges).find(({ placement }) => placement === placementId);
    const light = change === undefined ? undefined : objectModel(this.registry, change.doneModelId)?.light;
    return isFlame(light) ? light : undefined;
  }

  /** Puts the flame a placement under the sky carries among those the pool lights. */
  private keepFlame(drawn: DrawnSector, { node, emitter }: PlacedModel): void {
    if (emitter === undefined || !underSky(drawn.view)) return;
    const { x, y, z } = node.getWorldPosition(new THREE.Vector3());
    emitter.phase = flamePhaseAt({ x, z });
    this.flames.push({ x, y, z, intensity: PROP_LIGHT_PRESETS[emitter.kind].intensity, emitter });
  }

  private forgetFlame({ emitter }: PlacedModel): void {
    const index = this.flames.findIndex((flame) => flame.emitter === emitter);
    if (index !== -1) this.flames.splice(index, 1);
  }

  /**
   * How far the sector's drawing can reach, in the space: its ground, and every placement as far as
   * its model reaches across the ground and as far beyond as the camera's pitch shows its top. A
   * placement of a model not measured yet leaves it unknown (`undefined`). With `bounded`, one still to come is
   * taken to reach as far as it could, and only one that failed leaves it unknown.
   */
  private sectorExtent(sector: SectorView, bounded = false): SectorExtent | undefined {
    const origin = sectorOrigin(sector);
    const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
    let rect = sectorRect(sector);
    let height = 0;
    for (const placement of sector.placements) {
      const reach = this.modelReach(placement.modelId) ?? (bounded ? this.reachToCome(placement.modelId) : undefined);
      if (reach === undefined) return undefined;
      const top = reach.height + placementElevation(placement, this.objectRules.get(placement.modelId));
      const grown = top / Math.tan(pitch) + reach.across;
      rect = rectUnion(rect, { x: origin.x + placement.x - grown, z: origin.z + placement.z - grown, width: 2 * grown, depth: 2 * grown });
      height = Math.max(height, top);
    }
    return { rect, height };
  }

  /** How far a model still to come could reach from its origin. */
  private reachToCome(modelId: string): ModelReach | undefined {
    return this.awaitsObject(modelId) ? { height: UNMEASURED_HEIGHT_METERS, across: halfDiagonal(this.objectRules.get(modelId)!.footprint) } : undefined;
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
   * prop's crown, a prop's shadow as the sun casts it now, or the quest mark over a fixture's
   * top. It reads only what the scene holds as it ticks (the focus, the frustum's size, and the
   * direction the sun casts from), never a matrix three refreshes at render. Answers whether it built anything.
   */
  private buildInReach(): boolean {
    let built = false;
    const reach = this.viewReach();
    for (const drawn of this.sectors.values()) {
      if (drawn.extent === undefined || !this.unbuilt(drawn)) continue;
      if (!this.reaches(drawn.view, drawn.extent, reach)) continue;
      this.buildRest(drawn);
      built = true;
    }
    return built;
  }

  /** Whether a view reaching `reach` from the focus could show anything of a sector that shows as far as `extent`. */
  private reaches(sector: SectorView, extent: SectorExtent, reach: number): boolean {
    const sectorReach = sector.fixtures.length === 0 ? reach : reach + this.markReach();
    return distanceToRect(this.focus, shadowedAlong(extent, this.shadowDirection)) <= sectorReach;
  }

  /**
   * Has every outdoor sector's props rest while the view could show none of them, measured as
   * `buildInReach` measures it and a flame's halo further, and the model of every nightmare whose clips
   * move on unposed (`pausesPose`) but one a portrait shows. The world's render leaves both out (`cullFor`).
   */
  private restOutOfReach(): void {
    const reach = this.viewReach() + OUTDOOR_HALO_REACH;
    for (const drawn of this.sectors.values()) {
      if (drawn.view.kind === 'interior') continue;
      drawn.span ??= this.sectorExtent(drawn.view);
      if (drawn.span === undefined) drawn.bound ??= this.sectorExtent(drawn.view, true);
      const extent = drawn.span ?? drawn.bound;
      drawn.group.resting = extent !== undefined && !this.reaches(drawn.view, extent, reach);
    }
    const shown = Object.values(this.portraitSubjects);
    for (const [id, state] of this.entityStates) state.modelHolder.resting = this.unposed.has(id) && !shown.includes(id);
  }

  /**
   * Whether a camera sweeping the ground as `sweep` says could show anything of `sector` at any point
   * of the sweep: its ground, what grows on it, a prop's crown, a prop's shadow, or a fixture's quest
   * mark. It is the reach `buildInReach` builds a sector by, measured from every point the focus crosses,
   * at the sweep's widest scale, and with every shadow the sun casts over the sweep's hours. A model still to
   * come counts as far as it could reach. A sector with one that failed to load could show anything.
   */
  framesSector(sector: SectorView, sweep: ViewSweep): boolean {
    const extent = this.sectorExtent(sector, true);
    if (extent === undefined) return true;
    const grown = widenedRect(sectorRect(sector), SCATTER_REACH);
    const reach = viewReach(sweep.scale * sweep.aspect, sweep.scale, 0) + (sector.fixtures.length === 0 ? 0 : this.markReach());
    const shadowed = shadowedOver({ rect: rectUnion(extent.rect, grown), height: extent.height }, sector.brightness, sweep.worldSeconds);
    return sweep.legs.some((leg) => segmentDistanceToRect(leg.from, leg.to, shadowed) <= reach + leg.stray);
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

  /**
   * Builds and disposes sectors a step at a time, and at most one disposal a frame. The oldest
   * disposal, once it has waited `SECTOR_DISPOSAL_WAIT_FRAMES` past the frame its sector left in, goes
   * first, then the next placement of the queued sector nearest the focus, then the oldest disposal of
   * a sector that left before this frame. A step starts only while the frame's loading work since
   * `started` plus that step's worst case stays within `SECTOR_BUDGET_MS`. The frame's first step
   * always runs unless `buildInReach` built this frame, so the queue moves on without a second overrun.
   * Answers whether it disposed one.
   */
  private workSectors(started: number, builtInReach: boolean): boolean {
    let disposed = false;
    for (let first = !builtInReach; ; first = false) {
      const oldest: SectorDisposal | undefined = disposed ? undefined : this.disposals[0];
      const due: boolean = oldest !== undefined && this.ticks - oldest.leftIn >= SECTOR_DISPOSAL_WAIT_FRAMES;
      const step: SectorStep | undefined = due ? this.disposalStep() : this.nextSectorStep(!disposed);
      if (step === undefined || (!first && this.now() - started + SECTOR_STEP_MS[step.kind] > SECTOR_BUDGET_MS)) return disposed;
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
   * ground-footprint center. A model that carries a flame hangs its halo where the flame burns, which
   * outdoors shows only once `lightFlamesOutdoors` lights it. A lamp the player may light hangs one too, dark,
   * so a room shares its lights out among all the flames it may ever hold. A placement that takes another's
   * place takes over its `emitter`, and one lit just now smokes from `litAt` on. In a room, one that carries a
   * skylight or a daylight hangs an empty anchor where its light does.
   */
  private buildPlacement(
    placement: Placement,
    drawn: DrawnSector,
    index: number,
    { emitter, litAt }: { emitter?: Emitter | undefined; litAt?: number } = {},
  ): PlacedModel {
    const openAir = underSky(drawn.view);
    const rule = objectModel(this.registry, placement.modelId);
    const model = this.assets.object(placement.modelId);
    const node = new THREE.Object3D();
    const body = model ?? (this.awaitsObject(placement.modelId) ? undefined : placementPlaceholder(placeholderFootprint(rule)));
    if (body !== undefined) node.add(body);
    enableShadows(node, staticShadowLayer(index));
    this.clockHands.add(node);
    node.position.set(placement.x, placementElevation(placement, rule), placement.z);
    node.rotation.y = THREE.MathUtils.degToRad(placement.yaw);
    const light = rule?.light ?? this.flameToLight(drawn, placement.id);
    const burns = rule?.light === undefined ? 0 : 1;
    const isPlaceholder = model === undefined;
    const unlit = { node, placement, body, isPlaceholder, emitter: undefined, skylight: undefined, byDay: !openAir && rule?.byDay === true };
    if (!openAir && model !== undefined) this.daylitSurfaces.add(model);
    if (placement.modelId === SMOKING_MODEL) this.smoke.add(node, litAt);
    if (emitter !== undefined) {
      emitter.burns = burns;
      node.add(emitter.halo);
      return { ...unlit, emitter };
    }
    if (light === undefined) return unlit;
    if (!isFlame(light)) {
      if (openAir) return unlit;
      const at = new THREE.Object3D();
      at.position.set(light.x, light.y, light.z);
      node.add(at);
      return { ...unlit, skylight: { at, daylight: light.kind === 'daylight' ? light : undefined } };
    }
    this.haloMaterial ??= new THREE.SpriteMaterial({ map: flameHaloTexture(), blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const halo = new THREE.Sprite(this.haloMaterial);
    this.occluders.hang(halo);
    halo.position.set(light.x, light.y, light.z);
    halo.scale.setScalar(PROP_LIGHT_PRESETS[light.kind].halo);
    if (openAir) {
      halo.position.add(TOWARD_CAMERA.clone().applyAxisAngle(UP, -node.rotation.y).multiplyScalar(OUTDOOR_FLAME.lift));
      halo.visible = false;
    }
    node.add(halo);
    return { ...unlit, emitter: { kind: light.kind, halo, burns, phase: 0 } };
  }

  /**
   * Post-prewarm pass: swaps every placeholder for the now-cached model in place, so an arrival
   * that wins the race against prewarm self-heals instead of leaving permanent gray boxes.
   */
  private refreshResolvedModels(): void {
    for (const { run } of this.arrivalSteps(() => true)) run();
    this.shadeArrivals();
  }

  /**
   * Each step that puts a model into what waited for it, or a box where it was given up on and none
   * stands yet: the bodies' first, then the placements', the nearest sector's first, and last one for the drops
   * and the scatter. `came` says whether a model came or was given up on, `undefined` while neither.
   */
  private *arrivalSteps(came: (stem: string | undefined) => boolean | undefined): Generator<{ kind: keyof typeof ARRIVAL_STEP_MS; run: () => void }> {
    const isDue = (stem: string | undefined, boxStands: boolean): boolean => (boxStands ? came(stem) === true : came(stem) !== undefined);
    for (const [id, state] of this.entityStates) {
      if (state.isPlaceholder) {
        if (!isDue(this.bodyStem(state), state.modelHolder.children.length > 0)) continue;
        yield {
          kind: 'body',
          run: () => {
            this.resolveEntityModel(state);
            this.redrawPlaques(state);
            this.refreshPortraitLayers(id, state);
          },
        };
      } else if (handPieces(state.outfit).some(({ slot, baseId }) => state.heldProps[slot] === undefined && came(this.handStem(baseId)) === true)) {
        yield {
          kind: 'placement',
          run: () => {
            this.hangHeldProps(state);
            this.refreshPortraitLayers(id, state);
          },
        };
      }
    }
    for (const drawn of [...this.sectors.values()].sort((one, other) => this.distanceToSector(one.view.name) - this.distanceToSector(other.view.name))) {
      for (const [index, placed] of drawn.placements.entries()) {
        if (!placed.isPlaceholder || !isDue(this.objectStem(placed.placement.modelId), placed.body !== undefined)) continue;
        yield { kind: 'placement', run: () => this.replaceBody(drawn, index, placed) };
      }
    }
    yield {
      kind: 'placement',
      run: () => {
        this.loot.refreshModels();
        // A sector whose scatter waited for its models is placed over the next frames, from the same fields.
        if (came(this.objectStem(PEBBLE_MODEL_ID)) !== undefined) for (const name of this.grounds.keys()) this.scatterDue.add(name);
      },
    };
  }

  /** Puts the placement's model under its node now that it is here, or the box that stands for it now that it is given up on. */
  private replaceBody(drawn: DrawnSector, index: number, placed: PlacedModel): void {
    const { node, placement } = placed;
    const model = this.assets.object(placement.modelId);
    if (model === undefined && placed.body !== undefined) return;
    this.occluders.forget(node);
    // The placeholder owns its `BoxGeometry`, so it is disposed rather than just unparented. The halo and the skylight stay.
    disposeSubtree(placed.body);
    placed.body = model ?? placementPlaceholder(placeholderFootprint(this.objectRules.get(placement.modelId)));
    placed.isPlaceholder = model === undefined;
    node.add(placed.body);
    enableShadows(placed.body, staticShadowLayer(index));
    this.clockHands.add(node);
    // Measured as the first of each comes, or a contact map would measure all of a land's at once.
    this.modelReach(placement.modelId);
    if (model !== undefined && !underSky(drawn.view)) this.daylitSurfaces.add(model);
    drawn.group.stir();
    this.shadowsDue = true;
    this.markContactsDue(drawn.view.name);
    // A glint stands over the model's top, which could not be measured until now.
    for (const thing of drawn.view.things) {
      if (thing.placement !== placement.id) continue;
      this.glints.forget(thingId(drawn.view.name, thing.id));
      this.showThing(drawn, thing);
    }
  }

  /**
   * Puts the models that came into what waited for them, a step at a time within the frame's loading
   * budget as `dressQueued` dresses bodies, or all at once while nothing of the world is seen. Answers
   * whether any waited, even where the frame had no room left for one.
   */
  private placeArrivals(started: number, spent: boolean): boolean {
    if (this.arrivals.size === 0) return false;
    let first = !spent;
    for (const step of this.arrivalSteps((stem) => (stem === undefined ? undefined : this.arrivals.get(stem)))) {
      if (!this.unseen && !first && this.now() - started + ARRIVAL_STEP_MS[step.kind] > LOADING_BUDGET_MS) return true;
      this.placing = true;
      step.run();
      this.placing = false;
      first = false;
    }
    this.arrivals.clear();
    return !first;
  }

  /**
   * Has the sun capture the models put in, at most every `ARRIVED_SHADOW_SECONDS` in play: as they come
   * one after another for seconds, a capture for each would leave no frame for a contact map.
   */
  private shadeArrivals(): void {
    if (!this.shadowsDue || (!this.unseen && this.sceneClock - this.shadedAt < ARRIVED_SHADOW_SECONDS)) return;
    this.shadowsDue = false;
    this.shadedAt = this.sceneClock;
    this.sun.markDirty();
  }

  /** Puts on a piece or a tool that a later try brought after it was given up on. */
  private wearAgain(stem: string): void {
    if (this.wornModels.get(stem) === null) {
      this.wornModels.delete(stem);
      for (const state of this.entityStates.values()) if (this.wornRows(state).some((worn) => worn.stem === stem)) this.dressBody(state);
    }
    if (this.heldTools.get(stem) === null) {
      this.heldTools.delete(stem);
      for (const state of this.entityStates.values()) if (this.holdsTool(state, stem)) this.hangHeldProps(state);
    }
  }

  private bodyStem({ characterModelId }: EntityRenderState): string | undefined {
    return modelForCharacter(this.registry, characterModelId)?.stem;
  }

  private handStem(baseId: string | undefined): string | undefined {
    return baseId === undefined ? undefined : handModelStem(this.registry, baseId);
  }

  private awaitsObject(modelId: string): boolean {
    return this.coming(this.objectStem(modelId));
  }

  /** Whether the model is on its way, or here and not yet put into what waits for it. */
  private coming(stem: string | undefined): boolean {
    return stem !== undefined && ((this.arrivals.has(stem) && !this.placing) || this.assets.awaits(stem));
  }

  /** Whether the body is still to come, or, for one `inView`, a piece it wears or what a hand of it holds. */
  private awaitsBody(state: EntityRenderState, inView = true): boolean {
    if (state.isPlaceholder) return this.coming(this.bodyStem(state));
    if (!inView) return false;
    if (this.wornRows(state).some(({ stem }) => this.wearing.has(stem))) return true;
    return handPieces(state.outfit).some(
      (piece) =>
        state.heldProps[piece.slot] === undefined &&
        (piece.baseId === undefined ? this.toolsLoading.has(this.toolStem(state, piece) ?? '') : this.coming(this.handStem(piece.baseId))),
    );
  }

  /** The placements still to come whose footprint lies within `meters` of where the view looks. */
  private *awaitedPlacements(meters: number): Generator<{ rule: ObjectModelRule; away: number }> {
    for (const { view, placements } of this.sectors.values()) {
      const origin = sectorOrigin(view);
      for (const { isPlaceholder, placement } of placements) {
        if (!isPlaceholder || !this.awaitsObject(placement.modelId)) continue;
        const rule = this.objectRules.get(placement.modelId)!;
        const away = distance(this.focus, { x: origin.x + placement.x, z: origin.z + placement.z }) - halfDiagonal(rule.footprint);
        if (away <= meters) yield { rule, away };
      }
    }
  }

  prepareJoin(dreamer: JoiningDreamer | undefined, waited: boolean): void {
    this.joining = undefined;
    this.modelOrder?.restart();
    this.askForHeldWear();
    if (dreamer === undefined || this.modelOrder === undefined || !this.assets.streaming) return;
    const { people, outfit, place } = dreamer;
    const stems = this.modelOrder.plan.near(place.spaceId, place, this.viewReach() + ENTRY_MARGIN_METERS);
    for (const stem of this.sharedStems()) stems.set(stem, 0);
    if (isPeople(people)) {
      for (const stem of outfitStems(this.registry, outfit, people)) stems.set(stem, 0);
    }
    this.joining = { stems, waited };
    if (isPeople(people)) for (const piece of wornPieces(outfit)) this.requestWear(wornLook(this.registry, piece, people)?.stem);
    if (waited) this.assets.order(stems, true);
  }

  joinPrepared(): boolean {
    return this.joining === undefined || ![...this.joining.stems.keys()].some((stem) => this.assets.awaitsFile(stem));
  }

  surroundingsDrawn(): boolean {
    if (!this.assets.streaming && this.arrivals.size === 0) return true;
    if (!this.unseen) return this.surroundingsHere();
    const { entrySettling } = this;
    if (entrySettling === undefined) return false;
    return entrySettling.frames >= ENTRY_SETTLES.frames || (this.now() - entrySettling.sinceMs >= ENTRY_SETTLES.atMostMs && this.surroundingsHere());
  }

  /**
   * While an entry is unseen, counts the frames in a row with all it waits for here, the GPU keeping up, and
   * nothing left that `drawsFirst` still lets it draw.
   */
  private followEntry(): void {
    if (!this.unseen || this.cameraFollowId === undefined) {
      this.entrySettling = undefined;
      return;
    }
    const here = this.surroundingsHere();
    if (here) this.entrySettling ??= { sinceMs: this.now(), frames: 0 };
    if (this.entrySettling === undefined) return;
    const settled = here && this.firstDraws.caughtUp && !(this.firstDraws.due && this.drawsFirst());
    this.entrySettling.frames = settled ? this.entrySettling.frames + 1 : 0;
  }

  /**
   * Whether this frame may draw what waits for its first draw. It may while the player waits for a join's
   * files, when nothing moves for them that could be seen to halt, and while the world is unseen. During
   * an entry it may once all the entry waits for is here, since what still loads comes first, and for as
   * long as an entry may take over it.
   */
  private drawsFirst(): boolean {
    if (this.joining?.waited === true) return true;
    if (!this.unseen) return false;
    const { entrySettling } = this;
    return entrySettling === undefined ? this.cameraFollowId === undefined : this.now() - entrySettling.sinceMs < ENTRY_SETTLES.drawsMs;
  }

  /**
   * Whether all an entry waits for is drawn or failed: the scatter's pebble, every placement and body round the
   * player, and what the bodies in view wear and hold.
   */
  private surroundingsHere(): boolean {
    if (this.awaitsObject(PEBBLE_MODEL_ID)) return false;
    const reach = this.viewReach() + ENTRY_MARGIN_METERS;
    for (const state of this.bodiesWithin(reach)) if (this.awaitsBody(state, this.inView(state))) return false;
    return this.awaitedPlacements(reach).next().done === true;
  }

  /** How far from where it looks the view reaches across the ground now. */
  private viewReach(): number {
    return viewReach(this.camera.right, this.camera.top, this.focus.y);
  }

  private bodiesWithin(meters: number): EntityRenderState[] {
    return [...this.entityStates.values()].filter(({ position }) => distance(this.focus, position) <= meters);
  }

  private inView({ position }: EntityRenderState): boolean {
    return distance(this.focus, position) <= this.viewReach();
  }

  /** The stems of what the bodies within `meters` are drawn with, each with how far off its body is: the body, and what those `dressed` wear and hold. */
  private *bodyStems(meters: number, dressed: (state: EntityRenderState) => boolean): Generator<{ stem: string; away: number }> {
    for (const state of this.bodiesWithin(meters)) {
      const away = state.id === this.cameraFollowId ? 0 : distance(this.focus, state.position);
      const outfit = state.people !== undefined && dressed(state) ? outfitStems(this.registry, state.outfit ?? [], state.people) : [];
      for (const stem of [this.bodyStem(state), ...outfit]) if (stem !== undefined) yield { stem, away };
    }
  }

  unseenObstacleNear(): boolean {
    if (!this.assets.streaming) return false;
    for (const { rule } of this.awaitedPlacements(UNSEEN_OBSTACLE_METERS)) if (isObstacle(rule)) return true;
    return false;
  }

  /** Whether anything in the drawn sectors named, or in any of them, still waits for its model, a body of the space included. */
  awaitsModels(sectors: readonly string[] = [...this.sectors.keys()]): boolean {
    if (!this.assets.streaming && this.arrivals.size === 0) return false;
    return (
      this.awaitsObject(PEBBLE_MODEL_ID) ||
      [...this.entityStates.values()].some((state) => this.awaitsBody(state)) ||
      sectors.some((name) => this.sectors.has(name) && this.awaitsPlacement(name))
    );
  }

  /**
   * Parses the models that have arrived, as many as the frame's loading budget leaves room for, beside a
   * contact map that is due. It comes last and is counted by what each is reckoned to take, since a parse
   * runs on past the tick.
   */
  private parseArrived(): void {
    if (!this.assets.streaming) return;
    const room = LOADING_BUDGET_MS - this.loadingMs - (this.contactsReady().length > 0 ? CONTACT_MAP_MS : 0);
    this.loadingMs += this.assets.parse(this.unseen ? Infinity : room, room > LOADING_BUDGET_MS - 1);
  }

  /**
   * Puts the models still to come in order now and then. While nothing of the world is seen, since what
   * is shown next waits for its models, those alone may load, the nearest first. From then on all may, by
   * where what is in the space waits for one, a placement, a body, its gear, or a drop, however it came
   * there, and by how far off each is on foot. What no committed land shows comes last.
   */
  private orderModels(): void {
    // What a join waits for was ordered as the wait began.
    if (this.joining?.waited === true) return;
    const drawn = [...this.sectors.values()][0];
    if (this.modelOrder === undefined || drawn === undefined || this.pendingPlayerReveal || !this.assets.streaming) return;
    const entering = this.unseen && (this.cameraFollowId === undefined ? this.awaitsModels() : !this.surroundingsHere());
    const at = { x: this.focus.x, z: this.focus.z };
    const meters = this.modelOrder.next(spaceIdOf(drawn.view), at, entering, this.now(), this.awaitedStems(entering));
    if (meters !== undefined) this.assets.order(meters, entering);
  }

  /**
   * The stems of what waits for its model in the space, each with how far off it counts, and of what the
   * player joins. Of a world they are about to see, that is what they could see of it.
   */
  private *awaitedStems(entering: boolean): Generator<{ stem: string; away: number }> {
    for (const stem of this.sharedStems()) yield { stem, away: 0 };
    const inWorld = entering && this.cameraFollowId !== undefined;
    const within = inWorld ? this.viewReach() + ENTRY_MARGIN_METERS : Infinity;
    for (const { stem, away } of this.bodyStems(within, (state) => !inWorld || this.inView(state))) yield { stem, away: away * BODY_ORDER_SHARE };
    for (const { rule, away } of this.awaitedPlacements(within)) yield { stem: rule.model.stem, away };
    for (const [stem, away] of this.joining?.stems ?? []) yield { stem, away };
    for (const { contents, at } of this.loot.bare()) {
      for (const stem of lootStems(this.registry, contents)) yield { stem, away: distance(this.focus, at) };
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
   * Gives the pool to the flames of the space on screen, a room's shared out here and those outdoors each
   * frame (`lightFlamesOutdoors`), and aims the door's light through the first of its doors that opens to
   * the outdoors and resolves. Under the sky, or in a room with no such door, the door's light stays dark, and
   * its shadow map is not drawn: three.js draws one for every light that casts, whatever its intensity,
   * unless told not to.
   */
  private lightDrawnSpace(): void {
    const drawn = [...this.sectors.values()];
    this.litFlames = this.flames;
    const placements = drawn.flatMap((sector) => (underSky(sector.view) ? [] : sector.placements));
    const skylights = placements.flatMap((placed) => placed.skylight ?? []);
    const pool = PROP_LIGHT_POOL_SIZE - (this.lightCarried ? 1 : 0);
    this.skylights = skylights.slice(0, pool - flameLights(skylights.length, pool));
    this.shareFlames(
      placements.flatMap((placed) => placed.emitter ?? []),
      flameLights(skylights.length, pool),
    );
    const door = this.spillDoor(drawn);
    this.litDoor = door !== undefined;
    this.doorSpill.shadow.autoUpdate = this.litDoor;
    if (door !== undefined) {
      // The door's facing is the heading an arriving body faces: into the room.
      const outside = pointAhead(door.doorway, door.facing, -DOOR_SPILL.outside);
      const inside = pointAhead(door.doorway, door.facing, DOOR_SPILL.reach);
      this.doorSpill.position.set(outside.x, DOOR_SPILL.height, outside.z);
      this.doorSpill.target.position.set(inside.x, 0, inside.z);
    }
    this.updatePropLights();
  }

  private spillDoor(drawn: readonly DrawnSector[]): ResolvedDoor | undefined {
    for (const { view, doors, outdoorDoorIds } of drawn) {
      if (underSky(view)) continue;
      const door = doors.find((candidate) => outdoorDoorIds.includes(candidate.id));
      if (door !== undefined) return door.resolved;
    }
    return undefined;
  }

  /** Spreads the flames' flicker over their beats and gives each of the `lights` the pool leaves them the flames it lights (`shareLights`). */
  private shareFlames(emitters: readonly Emitter[], lights: number): void {
    const flames = emitters.map((emitter): Flame => {
      const { x, y, z } = emitter.halo.getWorldPosition(new THREE.Vector3());
      return { x, y, z, intensity: PROP_LIGHT_PRESETS[emitter.kind].intensity };
    });
    const phases = flamePhases(flames);
    for (const [index, emitter] of emitters.entries()) emitter.phase = phases[index]!;
    this.sharedLights = shareLights(flames, lights).map((group) => ({
      emitters: group.map((index) => emitters[index]!),
      flames: group.map((index) => flames[index]!),
    }));
  }

  /**
   * Lights the pool for this frame. Flames outdoors take it by `lightFlamesOutdoors`. In a room, the pool's
   * first lights hang where the skylights do, steady: alike at every hour (`SKYLIGHT`) or by the hour
   * (`shineAsDaylight`). Each light after those stands over the halos it lights (`sharedLight`), so a moved
   * lamp takes its light along, and is as bright as all of them. Each halo flickers on its own beat. A stage
   * takes the last lights. A space held on screen keeps its shares until the reveal, and the light a body
   * carried in it as it was.
   */
  private updatePropLights(): void {
    const carried = this.pendingPlayerReveal ? undefined : this.carriedLight();
    if (!this.pendingPlayerReveal && (carried !== undefined) !== this.lightCarried) {
      // The light a body carries is the pool's last, which a room's flames give up while it stands there.
      this.lightCarried = carried !== undefined;
      this.lightDrawnSpace();
      return;
    }
    if (this.litFlames.length > 0) {
      this.lightFlamesOutdoors();
      return;
    }
    const day = dayShare(hourOfDay(this.worldSeconds()));
    this.showByDay(day);
    const ofTheRoom = this.lightCarried ? this.propLights.slice(0, -1) : this.propLights;
    ofTheRoom.forEach((light, index) => {
      const skylight = this.skylights[index];
      if (skylight !== undefined) {
        skylight.at.getWorldPosition(light.position);
        if (skylight.daylight !== undefined) {
          shineAsDaylight(light, skylight.daylight, day);
          return;
        }
        light.color.setHex(SKYLIGHT.color);
        light.distance = SKYLIGHT.distance;
        light.decay = SKYLIGHT.decay;
        light.intensity = SKYLIGHT.intensity;
        return;
      }
      const share = this.sharedLights[index - this.skylights.length];
      if (share === undefined) {
        light.intensity = 0;
        return;
      }
      let intensity = 0;
      for (const [member, emitter] of share.emitters.entries()) {
        const preset = PROP_LIGHT_PRESETS[emitter.kind];
        const flicker = this.reducedMotion ? 1 : flameFlicker(this.sceneClock, emitter.phase);
        const shining = emitter.burns * flicker;
        emitter.halo.visible = shining > 0;
        emitter.halo.scale.setScalar(preset.halo * shining);
        intensity += preset.intensity * shining;
        const flame = share.flames[member]!;
        flame.burns = emitter.burns;
        ({ x: flame.x, y: flame.y, z: flame.z } = emitter.halo.getWorldPosition(this.flamePosition));
      }
      const at = sharedLight(share.flames);
      light.position.set(at.x, at.y, at.z);
      light.color.setHex(PROP_LIGHT_COLOR);
      light.distance = at.reach;
      light.decay = PROP_LIGHT_DECAY;
      light.intensity = intensity;
    });
    if (this.stage !== undefined) lightStage(this.propLights, this.stage);
    if (carried === undefined) return;
    const { bone, color, intensity, distance, towardCamera } = carried.light;
    const light = this.propLights.at(-1)!;
    (carried.state.modelHolder.getObjectByName(bone) ?? carried.state.modelHolder)
      .getWorldPosition(light.position)
      .addScaledVector(TOWARD_CAMERA, towardCamera);
    light.color.setHex(color);
    light.distance = distance;
    light.decay = PROP_LIGHT_DECAY;
    light.intensity = intensity * (this.reducedMotion ? 1 : flameFlicker(this.sceneClock, 0));
  }

  /** Has a room show as much of the day as falls into it: the surfaces the daylight lies on, and the models drawn by day alone. */
  private showByDay(day: number): void {
    this.daylitSurfaces.light(day);
    const shown = showsByDay(day);
    for (const { view, placements } of this.sectors.values()) {
      if (underSky(view)) continue;
      for (const placed of placements) {
        if (!placed.byDay || placed.node.visible === shown) continue;
        placed.node.visible = shown;
        this.sun.markDirty();
        this.markContactsDue(view.name);
      }
    }
  }

  /** Has the light each boss in view carries burn as its fight asks (`CombatEffects.coreGlow`), and go out as one soothed lets it go. */
  private easeCores(dt: number): void {
    for (const [id, { core, condition, oneShot }] of this.entityStates) {
      if (core === undefined) continue;
      const fallenSeconds = oneShot?.kind === 'fallen' ? oneShot.action.time : 0;
      easeCore(core, condition === 'fallen' ? coreLeft(fallenSeconds) : this.effects.coreGlow(id), dt);
    }
  }

  /** The body that stands in the room on screen carrying a light of its own (`CARRIED_LIGHTS`), or where none stands one that lies driven off. */
  private carriedLight(): { state: EntityRenderState; light: CarriedLight } | undefined {
    if (this.room === undefined || this.litFlames.length > 0) return undefined;
    let lying: { state: EntityRenderState; light: CarriedLight } | undefined;
    for (const state of this.entityStates.values()) {
      const kind = state.kind === 'monster' ? MONSTER_KIND_BY_MODEL.get(state.characterModelId) : undefined;
      const light = kind === undefined ? undefined : CARRIED_LIGHTS[kind];
      if (light === undefined) continue;
      if (state.condition !== 'fallen') return { state, light };
      lying = { state, light };
    }
    return lying;
  }

  /**
   * Lights the flames outdoors as far as the hour has them lit (`lampLevel`). Every halo shows, while the
   * pool's lights go to the flames nearest the focus (`nearestFlames`).
   */
  private lightFlamesOutdoors(): void {
    const flames = this.litFlames;
    const level = lampLevel(hourOfDay(this.worldSeconds()));
    const lit = flames.filter(({ emitter }) => {
      emitter.halo.visible = level * emitter.burns > 0;
      return emitter.halo.visible;
    });
    for (const flame of lit) ({ x: flame.x, y: flame.y, z: flame.z } = flame.emitter.halo.getWorldPosition(this.flamePosition));
    const shares = nearestFlames(lit, this.focus);
    let used = 0;
    for (const [index, { emitter, intensity, x, y, z }] of lit.entries()) {
      const shining = level * emitter.burns * (this.reducedMotion ? 1 : flameFlicker(this.sceneClock, emitter.phase));
      emitter.halo.scale.setScalar(PROP_LIGHT_PRESETS[emitter.kind].halo * OUTDOOR_FLAME.halo * shining);
      const share = shares[index]!;
      if (share === 0) continue;
      const light = this.propLights[used++]!;
      light.position.set(x, y, z);
      light.color.setHex(OUTDOOR_FLAME.color);
      light.distance = PROP_LIGHT_DISTANCE * OUTDOOR_FLAME.reach;
      light.decay = PROP_LIGHT_DECAY;
      light.intensity = intensity * OUTDOOR_FLAME.intensity * shining * share;
    }
    for (; used < this.propLights.length; used += 1) this.propLights[used]!.intensity = 0;
  }

  /**
   * Carries the sun's shadow volume with the camera focus, in whole re-centering steps, and asks for
   * the snapshots either side of the world time, lit as far as it stands between them. A clock that
   * outruns the captures has the sun follow it instead (`outrunsSnapshots`).
   */
  private repositionSun(): void {
    const atMs = this.wallNow();
    const worldSeconds = this.worldSeconds(atMs);
    this.sunReading = { worldSeconds, atMs };
    const drawn = this.drawnSunReading;
    if (drawn !== undefined && outrunsSnapshots(Math.abs(worldSeconds - drawn.worldSeconds), (atMs - drawn.atMs) / 1000)) {
      this.sun.follow(this.shadowDirection, snapshotCenter(this.focus, this.shadowCenter), this.sunIntensity, this.sunColor);
      return;
    }
    const { earlier, later, fade } = snapshotTimes(worldSeconds);
    this.sun.want(
      this.shadowDirectionAt(earlier, this.earlierSun),
      this.shadowDirectionAt(later, this.laterSun),
      snapshotCenter(this.focus, this.shadowCenter),
      fade,
      this.sunIntensity,
      this.sunColor,
    );
  }

  /** Where the sun casts its shadows from at a world time. */
  private shadowDirectionAt(worldSeconds: number, out: THREE.Vector3): THREE.Vector3 {
    const { shadowDirection } = sunState(hourOfDay(worldSeconds), this.litBrightness);
    return out.set(shadowDirection.x, shadowDirection.y, shadowDirection.z);
  }

  /** The fractional hour of the world's day, `undefined` on a scene with no clock. */
  private hour(): number | undefined {
    return this.clock === undefined ? undefined : hourOfDay(this.worldSeconds());
  }

  private *drawnViews(): Generator<SectorView> {
    for (const { view } of this.sectors.values()) yield view;
  }

  /** The world time at `atMs`, by default now; noon on a scene with no clock. */
  private worldSeconds(atMs = this.wallNow()): number {
    return this.clock === undefined ? NOON_WORLD_SECONDS : worldSecondsAt(this.clock, atMs);
  }

  /**
   * Captures what the sun's snapshots have due, if anything: a part of one, or every one whole after a
   * change no frame may show, then lifts the fill for the suns as they now stand (`floorFill`).
   */
  drawSunSnapshots(renderer: THREE.WebGLRenderer): void {
    this.sunCaptured = this.sun.capture(renderer, this.scene);
    this.drawnSunReading = this.sunReading;
    this.floorFill();
  }

  /**
   * Lifts the hemisphere fill outdoors wherever the two suns as drawn would leave open ground darker than
   * full night, as across a day/night switch and under a low sun. A room keeps the table's fill.
   */
  private floorFill(): void {
    if (this.litBrightness !== undefined) {
      this.fill.intensity = this.hemisphereBase;
      return;
    }
    const suns = this.sun.suns.map((sun) => {
      this.sunPosition.setFromMatrixPosition(sun.matrixWorld);
      const direction = this.sunPosition.sub(this.sunTargetPosition.setFromMatrixPosition(sun.target.matrixWorld)).normalize();
      return { intensity: sun.intensity, color: sun.color, height: direction.y };
    });
    this.fill.intensity = nightFloorHemisphere(this.hemisphereBase, this.fill.color, suns);
  }

  /**
   * The static casters changed where no build or disposal saw it, as in an editor drag, so the sun
   * captures them again. `atOnce` captures both snapshots whole before the next frame, for a change no
   * frame may show half done, as the editor opening a document.
   */
  markStaticShadowsDirty(atOnce = false): void {
    for (const drawn of this.sectors.values()) drawn.group.stir();
    this.sun.markDirty(atOnce);
  }

  /**
   * Whether a boss fights the player in the space on screen: a `fight` frame says a nightmare fights
   * them, and a boss stands there. Only a room's light reads it (`roomBrightness`).
   */
  private bossFights(): boolean {
    if (!this.fightOn) return false;
    for (const state of this.entityStates.values()) {
      const kind = state.kind === 'monster' && state.condition !== 'fallen' ? MONSTER_KIND_BY_MODEL.get(state.characterModelId) : undefined;
      if (kind !== undefined && isBossKindId(kind)) return true;
    }
    return false;
  }

  /**
   * Moves the room's light toward a boss's fight's while one fights the player (`BOSS_FIGHT_LIGHT`),
   * and back once it ends. Reduced motion switches it at once. A held swap keeps the outgoing space's
   * light until the reveal, which takes the new space's at once.
   */
  private stepFightLight(dt: number): void {
    if (this.pendingPlayerReveal) return;
    const target = this.bossFights() ? 1 : 0;
    if (this.reducedMotion) this.fightLight = target;
    else if (target > this.fightLight) this.fightLight = Math.min(target, this.fightLight + dt / BOSS_FIGHT_LIGHT.riseSeconds);
    else this.fightLight = Math.max(target, this.fightLight - dt / BOSS_FIGHT_LIGHT.fallSeconds);
  }

  /** The brightness lighting the room on screen, risen by a boss's fight as far as it has gone, eased in and out; `undefined` under the sky. */
  private roomBrightness(): number | undefined {
    if (this.litBrightness === undefined) return undefined;
    const risen = this.fightLight * this.fightLight * (3 - 2 * this.fightLight);
    return this.litBrightness + (BOSS_FIGHT_LIGHT.brightness - this.litBrightness) * risen;
  }

  /** Lights the scene for the world clock as it stands now. */
  private relight(): void {
    const hour = hourOfDay(this.worldSeconds());
    lightWindows(hour);
    const brightness = this.roomBrightness();
    const state = sunState(hour, brightness);
    this.look.light(hour, brightness !== undefined);
    this.shadowDirection.set(state.shadowDirection.x, state.shadowDirection.y, state.shadowDirection.z);
    this.sun.shine(state.direction, state.shadowStrength);
    this.sunIntensity = state.sunIntensity;
    this.sunlit = brightness === undefined ? castStrength(state) : 0;
    this.sunColor.setRGB(state.sunColor.r, state.sunColor.g, state.sunColor.b);
    this.repositionSun();
    this.hemisphereBase = state.hemisphereIntensity;
    this.fill.intensity = this.hemisphereBase;
    this.fill.color.setRGB(state.skyColor.r, state.skyColor.g, state.skyColor.b);
    this.fill.groundColor.setRGB(state.groundColor.r, state.groundColor.g, state.groundColor.b);
    const door = doorLightState(hour);
    this.doorSpill.intensity = this.litDoor ? door.intensity : 0;
    this.doorSpill.color.setRGB(door.color.r, door.color.g, door.color.b);
    (this.scene.background as THREE.Color).setRGB(state.backdropColor.r, state.backdropColor.g, state.backdropColor.b);
  }

  private focusCamera(focus: THREE.Vector3): void {
    this.focus.copy(focus);
    const position = cameraPosition({ x: focus.x, y: focus.y, z: focus.z }, this.stage?.pitchDegrees);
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
   * turned `bodyTurn` radians round from its usual view. The portraits are lit by a light of their
   * own, the same at every hour and in every place. `lightPortraits` retunes the world's lights for
   * the pass and `restoreWorldLights` puts them back as found, the fill's night floor included. No
   * light is added or removed and every change is a uniform, so the light count and the programs stay
   * the world's.
   */
  drawPortraits(renderer: PortraitRenderer, views: readonly Omit<PortraitShot, 'framing'>[], bodyTurn = 0): void {
    if (views.length === 0) return;
    this.portraitPass ??= new PortraitPass();
    const shots = views.map((view) => {
      const subject = this.portraitSubjectOf(this.portraitSubjects[view.slot]);
      const framing = subject === undefined ? undefined : view.slot === 'body' ? bodyFraming(subject, bodyTurn) : portraitFraming(subject);
      return { ...view, framing };
    });
    this.lightPortraits();
    this.portraying = true;
    this.portraitPass.draw(renderer, this.scene, shots, ({ key }) => this.aimPortraitKey(key));
    this.portraying = false;
    this.restoreWorldLights();
  }

  /** Records the world's lights in `worldLights`, retunes them to the portrait light, and turns the world's look off. */
  private lightPortraits(): void {
    const [key, second] = this.sun.suns;
    const saved = this.worldLights;
    saved.key = key.intensity;
    saved.keyColor.copy(key.color);
    saved.keyPosition.copy(key.position);
    saved.keyShadow = key.shadow.intensity;
    saved.second = second.intensity;
    saved.fill = this.fill.intensity;
    saved.sky.copy(this.fill.color);
    saved.ground.copy(this.fill.groundColor);
    this.propLights.forEach((light, index) => {
      saved.props[index] = light.intensity;
      light.intensity = 0;
    });
    saved.doorSpill = this.doorSpill.intensity;
    key.intensity = PORTRAIT.keyIntensity;
    key.color.setHex(PORTRAIT.keyColor);
    // Off, so the world's shadow falls on no subject. Its strength is a uniform (`shadowIntensity`), so this compiles nothing.
    key.shadow.intensity = 0;
    second.intensity = 0;
    this.fill.intensity = PORTRAIT.fillIntensity;
    this.fill.color.setHex(PORTRAIT.fillSky);
    this.fill.groundColor.setHex(PORTRAIT.fillGround);
    this.doorSpill.intensity = 0;
    saved.lookReach = this.look.fog.far;
    this.look.fog.far = LOOK_REACH.portrait;
  }

  /** Points the key to shine from `direction`, a portrait framing's `key`, by moving it round its target, which stays where the sun's snapshot put it. */
  private aimPortraitKey(direction: { x: number; y: number; z: number }): void {
    const [key] = this.sun.suns;
    this.sunTargetPosition.setFromMatrixPosition(key.target.matrixWorld);
    key.position.set(direction.x, direction.y, direction.z).multiplyScalar(SUN_SHADOW.distance).add(this.sunTargetPosition);
    // The pass turns the scene's own update off.
    key.updateMatrixWorld();
  }

  /** Puts the world's lights and its look back as `lightPortraits` found them. */
  private restoreWorldLights(): void {
    const [key, second] = this.sun.suns;
    const saved = this.worldLights;
    key.intensity = saved.key;
    key.color.copy(saved.keyColor);
    key.position.copy(saved.keyPosition);
    key.updateMatrixWorld();
    key.shadow.intensity = saved.keyShadow;
    second.intensity = saved.second;
    this.fill.intensity = saved.fill;
    this.fill.color.copy(saved.sky);
    this.fill.groundColor.copy(saved.ground);
    this.propLights.forEach((light, index) => {
      light.intensity = saved.props[index]!;
    });
    this.doorSpill.intensity = saved.doorSpill;
    this.look.fog.far = saved.lookReach;
  }

  private portraitSubjectOf(entityId: string | undefined): PortraitSubject | undefined {
    if (entityId === undefined) return undefined;
    const held = this.previousPlayer?.id === entityId ? this.previousPlayer : undefined;
    const state = this.entityStates.get(entityId) ?? held;
    if (state === undefined) return undefined;
    const feet = state.node.position.clone().setY(state.node.position.y - state.waded);
    const height = state.headHeight + this.headRise(state);
    const bone = state.headBone;
    // A dreamer's frame circle shows their head alone, from its bone to the top of what it wears, along the way the
    // head points as it is posed now, so a head lying on the ground is framed as one held up.
    if (state.people !== undefined && bone !== undefined && height > state.headBoneRest) {
      const headSpan = height - state.headBoneRest;
      const headUp = headUpOf(state, bone);
      const head = bone.getWorldPosition(new THREE.Vector3()).addScaledVector(headUp, headSpan);
      return { head, feet, height, yaw: state.currentYaw, headSpan, headUp };
    }
    const head = this.headPoint(state);
    // Centered on the head as the model carries it, which need not stand over the feet.
    if (bone !== undefined) {
      const point = bone.getWorldPosition(new THREE.Vector3());
      head.set(point.x, head.y, point.z);
    }
    return { head, feet, height, yaw: state.currentYaw, ...(bone === undefined ? {} : { headBone: state.headBoneRest }) };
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

  /** Test seam: whether models are still streamed. */
  _modelsLoading(): boolean {
    return this.assets.streaming;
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
   * The counterpart to `_yawFor`, and separate from it on purpose — the plaque hangs off this
   * node, so a facing yaw reaching it tilts it with the character. Reading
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
    const center = bounds.getCenter(new THREE.Vector3());
    for (const share of FIXTURE_POINT_SHARES) {
      const point = new THREE.Vector3(center.x, THREE.MathUtils.lerp(bounds.min.y, bounds.max.y, share), center.z).project(this.camera);
      if (this.fixtureAt(point.x, point.y) === carrierId) return { x: point.x, y: point.y };
    }
    return undefined;
  }

  /**
   * Where a thing a quest asks the player to handle is drawn, in normalized device coordinates: the
   * middle of its bounds, which `pressTargetAt` picks it at. `undefined` for any other thing, and for one covered there.
   */
  _viewportPointOfThing(id: string): { x: number; y: number } | undefined {
    const open = this.openThings().find((thing) => thing.id === id);
    if (open === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const point = this.fixtureBounds.setFromObject(open.node).getCenter(new THREE.Vector3()).project(this.camera);
    const picked = this.pressTargetAt(point.x, point.y);
    return picked?.kind === 'thing' && picked.thingId === id ? { x: point.x, y: point.y } : undefined;
  }

  /** The part of the viewport a sight is drawn in, in normalized device coordinates, by the corners of its bounds: `undefined` for one not drawn. */
  viewportBoxOfSight(id: string): { left: number; right: number; top: number; bottom: number } | undefined {
    const nodes = this.drawnSights().flatMap((drawn) => (drawn.id === id ? [drawn.node] : []));
    return nodes.length === 0 ? undefined : this.viewportBoxOf(nodes);
  }

  /** The part of the viewport a fixture is drawn in, as `viewportBoxOfSight` gives a sight's. */
  viewportBoxOfFixture(carrierId: string): { left: number; right: number; top: number; bottom: number } | undefined {
    const fixture = this.drawnFixtures().find((drawn) => drawn.carrierId === carrierId);
    return fixture === undefined ? undefined : this.viewportBoxOf([fixture.node]);
  }

  private viewportBoxOf(nodes: readonly THREE.Object3D[]): { left: number; right: number; top: number; bottom: number } {
    this.camera.updateMatrixWorld();
    const bounds = this.fixtureBounds.makeEmpty();
    for (const node of nodes) bounds.expandByObject(node);
    const { min, max } = bounds;
    const corners = [min.x, max.x].flatMap((cx) =>
      [min.y, max.y].flatMap((cy) => [min.z, max.z].map((cz) => new THREE.Vector3(cx, cy, cz).project(this.camera))),
    );
    const xs = corners.map((corner) => corner.x);
    const ys = corners.map((corner) => corner.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.max(...ys), bottom: Math.min(...ys) };
  }

  /**
   * Where a place to sit is drawn, in normalized device coordinates: its point at the sitting height,
   * which `pressTargetAt` picks it at. `undefined` for a place not drawn, or one something else covers
   * there, such as a body.
   */
  _viewportPointOfSeat(ref: SeatRef): { x: number; y: number } | undefined {
    const seat = this.seatOf(ref);
    if (seat === undefined) return undefined;
    this.camera.updateMatrixWorld();
    const point = new THREE.Vector3(seat.point.x, seat.height, seat.point.z).project(this.camera);
    const picked = this.pressTargetAt(point.x, point.y);
    return picked?.kind === 'seat' && sameSeat(picked.seat, ref) ? { x: point.x, y: point.y } : undefined;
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
    if (model.mound !== undefined) hit = moundHit(model, model.mound, ray, hit);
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

/** How far a ray falls between two looks at whether it has met a mound, in meters. */
const MOUND_LOOK = 0.02;

/** Where the ray first meets the model's mound over `hit`, else `hit`. */
function moundHit(
  model: SpaceCollision['models'][number],
  mound: Mound,
  ray: THREE.Ray,
  hit: { x: number; z: number; height: number },
): { x: number; z: number; height: number } {
  const top = Math.max(...mound.rows.flat()) / 100;
  if (distance(model.transform, closestOnSegment(model.transform, { a: pointOnRayAt(ray, top), b: pointOnRayAt(ray, 0) })) > model.reach) return hit;
  for (let height = top; height > hit.height; height -= MOUND_LOOK) {
    const point = pointOnRayAt(ray, height);
    if (moundHeightAt(mound, worldToModel(model.transform, point)) >= height) return { ...point, height };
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

/** Where a ray enters a ball of `radius`: `ahead` is the ray's direction dotted with its origin's offset from the center, and `offsetSq` that offset squared. */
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

/** Whether a fall or a pose holds the body off its feet, so its head is where its clip has it. */
function heldInPose({ oneShot, posing }: Pick<EntityRenderState, 'oneShot' | 'posing'>): boolean {
  return oneShot?.held === true || posing !== undefined;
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
const PLAQUE_ORDER = { rest: 1, hurt: 3, target: 8 } as const;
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
 * through the gap rather than a wash over the low walls. It shines from `outside` meters beyond the
 * doorway and `height` up, at the floor `reach` meters inside. It shares the sun's `normalBias`, so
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
/** The gap on screen, in meters, between a room's wall and a bubble past it. */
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
 * they reach past its outer edge, and how wide their base is, in meters.
 */
const LOCK_TICK_LENGTH = 0.2;
const LOCK_TICK_WIDTH = 0.14;
/** The share of a ring's opacity a queued nightmare's or drop's faint ring and its queue's trail show at. */
const QUEUE_RING_OPACITY_SHARE = 0.4;
/** The inner radius of the ring a press on the ground drops, in meters. */
const PRESS_MARKER_RADIUS = 0.22;
/** How long it takes to drop onto the ground, and to rise off it again. */
const PRESS_MARKER_SECONDS = 0.15;
/** How far above the ground it drops from, and rises to. */
const PRESS_MARKER_DROP_METERS = 0.5;
/** Whether two states of a placement draw alike. */
function standsAlike(one: Placement, other: Placement): boolean {
  return one.modelId === other.modelId && one.x === other.x && one.z === other.z && one.yaw === other.yaw;
}

/** What a placement is drawn by, without the halo and the glint its node carries beside it, or all its node carries while its model is still to come. */
function drawnBy({ node, body }: PlacedModel): THREE.Object3D {
  return body ?? node;
}

/** A sight wider than this either way across the ground is picked by its meshes rather than its bounds. */
const WIDE_SIGHT_METERS = 2.5;

/** The model that smokes: a smudge pot burning. */
const SMOKING_MODEL = 'smudge-pot-lit';
/** How far toward the camera from a thing's top its glint hangs, so its model does not hide it. */
const GLINT_LIFT_METERS = 0.45;
/** How far into the breaking of an egg its shell comes open, in the pack's `BroodEgg` and `NewtEgg` clips. */
const HATCH_OPENS_AT_SECONDS = 0.42;
/** The share of its breaking an egg that hatched stays whole for, before what is left of it fades. */
const HATCH_HELD_SHARE = 0.4;
/**
 * How an egg about to hatch shudders: in bursts that come `every` seconds and fill `share` of them, each a rock
 * of up to `degrees` that swings `perSecond` times.
 */
const SHUDDER = { every: 1.4, share: 0.45, perSecond: 9, degrees: 9 } as const;
/** How far past its bounds a press still picks a thing or a sight, and how far under a finger. */
const THING_PICK_METERS = 0.08;
const COARSE_THING_PICK_METERS = 0.35;
/** The least radius of the capsule an entity is picked by under a finger, which need not land on the body itself. */
const COARSE_PICK_METERS = 0.6;
/** The longest a thrower winds up before the item leaves the hand: their throw starts part-way in, so a drop asked for flies soon. */
const THROW_WINDUP_SECONDS = 0.25;
/** How high over the ground a dreamer's throw leaves from where no hand of theirs is drawn: about a hand's height. */
const THROWN_FROM_HEIGHT = 0.4;
/** How high over the ground a nightmare's drops burst out of it: about a Ghost's chest, its head standing 0.8 m. */
const BURST_FROM_HEIGHT = 0.55;
/** Advance past the point where the below-the-feet quad clears the floor plane. */
const PLAQUE_FLOOR_CLEARANCE = 0.15;

/** A flat quad drawing overlay art: its canvas texture on a plane as large as the art. */
type OverlayPlate = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

/** A name or a Health bar a body shows: the frame that faces the camera, the mesh in it, which carries its draw order, and what it was drawn from, compared by value. */
interface Plaque {
  container: THREE.Object3D;
  plate: OverlayPlate;
  shown: string;
}

/**
 * Overlay quad with a **fixed** screen-aligned orientation rather than a billboard.
 *
 * A billboard aims each quad at the camera *point*, which under an orthographic projection
 * leaves off-center entities visibly tilted — the camera rig is locked, so a constant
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

/** A name, drawn through the world. Its place over the head is `placeName`'s to give. */
function nameQuad(name: NameLook): Omit<Plaque, 'shown'> {
  const { container, plate } = overlayQuad(renderName(name));
  plate.material.depthTest = false;
  return { container, plate };
}

/**
 * A Health bar hanging just below the feet anchor.
 *
 * Hanging at negative Y alone would dip the quad below the floor plane, which always occludes
 * below-ground content under the downward 3/4 camera. The toward-camera Z advance compensates —
 * invisible under the orthographic projection, but it lifts the quad's world height above the
 * floor and draws it in front of the entity.
 */
function healthBarQuad(bar: BarLook): Omit<Plaque, 'shown'> {
  const { container, plate, size } = overlayQuad(renderHealthBar(bar));
  const drop = size.y + PLAQUE_FEET_GAP;
  const pitch = (ORTHO_RIG.pitchDegrees * Math.PI) / 180;
  plate.position.set(0, -(size.y / 2 + PLAQUE_FEET_GAP), drop / Math.tan(pitch) + PLAQUE_FLOOR_CLEARANCE);
  return { container, plate };
}

/** The color with its lightness lowered by `by`, its hue and saturation kept. */
function darker(color: number, by: number): number {
  const hsl = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return new THREE.Color().setHSL(hsl.h, hsl.s, hsl.l - by, THREE.SRGBColorSpace).getHex();
}

/** What a ground ring draws with, which the queues' trails draw with too, so all share one program. */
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

/**
 * The faint rings of a queue, by id in its order: the ring under an id still queued kept, one made
 * by `make` for an id newly queued, or none where it makes none, and each ring no longer queued disposed.
 */
function keepQueueRings(
  rings: ReadonlyMap<string, THREE.Mesh>,
  queued: readonly string[],
  make: (id: string) => THREE.Mesh | undefined,
): Map<string, THREE.Mesh> {
  const kept = new Map<string, THREE.Mesh>();
  for (const id of queued) {
    const ring = rings.get(id) ?? make(id);
    if (ring !== undefined) kept.set(id, ring);
  }
  for (const [id, ring] of rings) if (!kept.has(id)) disposeSubtree(ring);
  return kept;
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

/** What a ground is painted by: the floor materials its channels carry, its weights, where they change, its sea, and how far its water lies from the shore. */
type GroundPaint = Pick<GroundField, 'materials' | 'weights' | 'borders' | 'sea' | 'shore'>;

/** The flat background a sector draws on until its field arrives: one texel of its own background, in the channel its field will carry it in. */
function flatGroundPaint(inputs: GroundFieldInputs): GroundPaint {
  const materials = groundFieldChannels(inputs);
  // A background with no recipe draws the first channel, as the field draws its first material.
  const channel = Math.max(0, materials.indexOf(inputs.sector.ground.backgroundMaterialId as FloorMaterialId));
  const weights: [Uint8Array, Uint8Array] = [new Uint8Array(4), new Uint8Array(4)];
  weights[channel < 4 ? 0 : 1][channel % 4] = 255;
  return { materials, weights, borders: new Uint8Array(1), sea: groundFieldSea(inputs), shore: undefined };
}

/**
 * What an orthographic camera views, a box in the world, as `target`. three's `Frustum` tests a box
 * against each of its planes alone, so a box off one of its corners passes, which for a ground tens of
 * meters across off the corner of the turned view it often is.
 */
function viewVolume(camera: THREE.OrthographicCamera, target: OBB): OBB {
  target.center.set((camera.left + camera.right) / 2, (camera.top + camera.bottom) / 2, -(camera.near + camera.far) / 2).applyMatrix4(camera.matrixWorld);
  target.halfSize.set((camera.right - camera.left) / (2 * camera.zoom), (camera.top - camera.bottom) / (2 * camera.zoom), (camera.far - camera.near) / 2);
  target.rotation.setFromMatrix4(camera.matrixWorld);
  return target;
}

/** A scatter mesh joins its group owning its geometry, and its material only where `ownsMaterial` says no other sector's shares it, and takes shadows. */
function addScatterMesh(group: THREE.Group, mesh: THREE.InstancedMesh, ownsMaterial = false): THREE.InstancedMesh {
  markOwned(mesh, { geometry: true, material: ownsMaterial });
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

/** The middle of `points`, one or more. */
function centroid(points: readonly Point[]): Point {
  const sum = points.reduce((total, { x, z }) => ({ x: total.x + x, z: total.z + z }), { x: 0, z: 0 });
  return { x: sum.x / points.length, z: sum.z / points.length };
}

/** A sector's ground, painted by its weights, and its sea, over its padded raster. `flow` is the uniform its water runs by, and `contacts` what stands on it. */
function sectorGroundMesh(
  sector: SectorView,
  size: { columns: number; rows: number },
  paint: GroundPaint,
  flow: THREE.IUniform<number[]>,
  contacts: SectorContacts,
): THREE.Mesh {
  return groundMesh(sectorRect(sector), paddedRasterRect(sector), size, paint, flow, contacts);
}

/**
 * One plane over `rect`, painted by the floor recipes of its channels' materials from the weight
 * textures, which cover `padded`, and the sea over them. Grounds whose channels carry the same materials share
 * one shader program, those with a sea apart from those without.
 */
function groundMesh(
  rect: Rect,
  padded: Rect,
  size: { columns: number; rows: number },
  paint: GroundPaint,
  flow: THREE.IUniform<number[]>,
  contacts: SectorContacts,
): THREE.Mesh {
  const shore = paint.sea === undefined ? undefined : seaShore(paint.sea, padded);
  const programKey = groundProgramKey(paint.materials, shore !== undefined);
  const textures = paint.weights.map((bytes) => {
    const texture = new THREE.DataTexture(bytes, size.columns, size.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  });
  // Read at the lookup's nearest texel, whose own byte says how the weights are read there (`GroundField.borders`).
  const borders = new THREE.DataTexture(paint.borders, size.columns, size.rows, THREE.RedFormat, THREE.UnsignedByteType);
  borders.unpackAlignment = 1;
  borders.needsUpdate = true;
  const shoreRect = paint.shore?.rect ?? padded;
  const shoreBytes = !paint.materials.some(isWater)
    ? undefined
    : new THREE.DataTexture(
        paint.shore?.bytes ?? new Uint8Array(1),
        paint.shore?.columns ?? 1,
        paint.shore?.rows ?? 1,
        THREE.RedFormat,
        THREE.UnsignedByteType,
      );
  if (shoreBytes !== undefined) {
    shoreBytes.unpackAlignment = 1;
    shoreBytes.magFilter = shoreBytes.minFilter = THREE.LinearFilter;
    shoreBytes.needsUpdate = true;
  }
  const material = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  // The look takes the ground's own contact shade and noise (see `worldLook.ts`).
  material.defines = { ...material.defines, LOOK_GROUND: '' };
  material.userData[OWNED_TEXTURES] = [
    ...textures,
    borders,
    ...(shoreBytes === undefined ? [] : [shoreBytes]),
    ...(shore === undefined ? [] : [shore.uSeaLine.value]),
  ];
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uGroundWeights0'] = { value: textures[0] };
    shader.uniforms['uGroundWeights1'] = { value: textures[1] };
    shader.uniforms['uGroundBorders'] = { value: borders };
    shader.uniforms['uGroundOrigin'] = { value: new THREE.Vector2(padded.x, padded.z) };
    shader.uniforms['uGroundSize'] = { value: new THREE.Vector2(padded.width, padded.depth) };
    shader.uniforms['uGroundPalette'] = { value: groundPalette(paint.materials).map((hex) => new THREE.Color(hex)) };
    shader.uniforms['uGroundContacts'] = contacts.map;
    shader.uniforms['uGroundContactRect'] = contacts.rect;
    shader.uniforms['uGroundFlow'] = flow;
    shader.uniforms['uNoiseLattice'] = { value: noiseLattice() };
    if (shoreBytes !== undefined) {
      shader.uniforms['uGroundShore'] = { value: shoreBytes };
      shader.uniforms['uGroundShoreRect'] = { value: new THREE.Vector4(shoreRect.x, shoreRect.z, shoreRect.width, shoreRect.depth) };
    }
    if (shore !== undefined) Object.assign(shader.uniforms, shore, { uSeaPalette: { value: SEA_PALETTE.map((hex) => new THREE.Color(hex)) } });
    shader.vertexShader = `varying vec3 vGroundPosition;\n${shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nvGroundPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    )}`;
    const fragment = groundFragmentChunks(paint.materials, shore !== undefined);
    shader.fragmentShader = `${fragment.declarations}\n${shader.fragmentShader
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', fragment.color)
      .replace('#include <roughnessmap_fragment>', fragment.roughness)
      .replace('#include <normal_fragment_maps>', fragment.normal)}`;
  };
  material.customProgramCacheKey = () => programKey;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rect.width, rect.depth), material);
  markOwned(mesh, { geometry: true, material: true });
  mesh.name = GROUND_NAME;
  // Receives but does not cast: a ground plane casting into its own depth comparison is the
  // classic source of shadow acne, and there is nothing below it to catch a shadow anyway.
  mesh.receiveShadow = true;
  mesh.renderOrder = GROUND_DRAW_ORDER.ground;
  mesh.rotation.x = -Math.PI / 2;
  const center = rectCenter(rect);
  mesh.position.set(center.x, 0, center.z);
  return mesh;
}

/** The name every sector's ground mesh carries. */
const GROUND_NAME = 'somnio-ground';
/** The name of each sector's scatter group, and the stem of its bending programs' cache keys. */
const SCATTER_NAME = 'somnio-scatter';

const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
/** The least a shadow may drop over each meter it runs for a body's to be taken as ending near it (`meshReaches`); the suns cast from 30° up or higher, a drop of a half. */
const MIN_SHADOW_DROP = 0.1;
const UNIT_RECT: Rect = { x: 0, z: 0, width: 1, depth: 1 };
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);
/**
 * How far past the ground it grows on the scatter can show across the ground: the tallest wheat's top as
 * the camera's pitch shows it, its reach across, and its height again, which a clump leaning over never
 * reaches past. The turf, the flowers, and the pebbles stand lower.
 */
const SCATTER_REACH = WHEAT_REACH.height / Math.tan(THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees)) + WHEAT_REACH.across + WHEAT_REACH.height;
/**
 * How far from its root a body bends a tuft, and how far over at the least. Wheat stands up to a rat's back,
 * so it parts wide round whoever wades it and lies nearly flat at their feet.
 */
const TUFT_YIELDS: Readonly<Record<TuftKind, { halfWidth: number; lean?: number }>> = { turf: { halfWidth: 0.06 }, wheat: { halfWidth: 0.34, lean: 1.35 } };
/** How far a body reaches a point of a plant placed as a model, over its own feet: about its hips' width, since a plant stands as high. */
const PLANT_YIELDS = 0.2;
/** A flower head's radius, which is also how far a body reaches it to bend the flower. */
const FLOWER_HEAD_RADIUS = 0.03;
const FLOWER_HEAD_MATERIAL = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true });
const FLOWER_STEM_MATERIAL = new THREE.MeshStandardMaterial({ color: 0x5f8f3a, roughness: 1 });

/** The bone each hand's model hangs from at identity, the rig's `handslot.r` and `handslot.l` as `GLTFLoader` names them (see `GRASS_BONES`). */
const HAND_BONES: Record<Hand, string> = { mainHand: 'handslotr', offHand: 'handslotl' };

/**
 * What of a dreamer's feet meets the ground, along each foot's middle: the heel and the ball of the foot, the ball
 * and the tip of the toes, and the toe cap a kneeling foot stands on. Each lies `ahead` of the skeleton's
 * origin and `up` off the ground as the body is bound, in the model's units, its feet side by side.
 */
const SOLE_POINTS = [
  { bone: 'foot', ahead: -0.045, up: 0 },
  { bone: 'foot', ahead: 0.0215, up: 0 },
  { bone: 'toes', ahead: 0.091, up: 0 },
  { bone: 'toes', ahead: 0.113, up: 0 },
  { bone: 'toes', ahead: 0.112, up: 0.051 },
] as const;

/** How far a sole may go under the ground before the body is raised, in meters, about what a clip alone lets a rolling boot do, so nothing jumps as a blend ends. */
const SOLE_DIP = 0.003;

/** The soles' points on a skeleton (`SOLE_POINTS`), each in the axes of its bone; none on one without a dreamer's feet. */
function solesOf(skeleton: THREE.Skeleton | undefined): { bone: THREE.Object3D; point: THREE.Vector3 }[] {
  if (skeleton === undefined) return [];
  return ['l', 'r'].flatMap((side) =>
    SOLE_POINTS.flatMap(({ bone: name, ahead, up }) => {
      const index = skeleton.bones.findIndex((bone) => bone.name === name + side);
      const inverse = skeleton.boneInverses[index];
      if (inverse === undefined) return [];
      const across = new THREE.Vector3().setFromMatrixPosition(inverse.clone().invert()).x;
      return [{ bone: skeleton.bones[index]!, point: new THREE.Vector3(across, up, ahead).applyMatrix4(inverse) }];
    }),
  );
}

/**
 * How far to raise a dreamer's body while its clips blend. Two clips that each plant a foot sink it between
 * them, since the blend turns the leg's joints rather than moving the foot, so the body is raised by as much as its
 * lowest sole would go under the ground it stands on. A clip alone plants its own, and the body stands as it is.
 */
function soleRise({ soles, clips, mixer, modelHolder }: EntityRenderState): number {
  if (mixer === undefined || soles.length === 0 || clips.body.falling.length === 0) return 0;
  if ([...layerWeights(clips.body, mixer.time).values()].filter((weight) => weight > 0).length < 2) return 0;
  const at = new THREE.Vector3();
  const lowest = Math.min(
    ...soles.map(({ bone, point }) => {
      bone.updateWorldMatrix(true, false);
      return at.copy(point).applyMatrix4(bone.matrixWorld).y;
    }),
  );
  return Math.max(0, modelHolder.matrixWorld.elements[13] - lowest - SOLE_DIP);
}

/** Eased over the whole of its time. */
const WHOLE_CLIP = [0, 1] as const;

/** A posture shift at rest where the pose puts the body, which a shift of no time never eases from. */
const STILL: PostureShift = { from: { x: 0, z: 0, ahead: 0, lift: 0, bodyAhead: 0 }, startsAt: 0, seconds: 0, window: WHOLE_CLIP };

/**
 * How far across the ground a body drawn posed is picked, in place of how far its model reaches
 * standing: the seated width across the hips and thighs, at most ±0.122 m on a Sopors.
 */
const POSED_BODY_REACH = 0.125;

/** Where in a pose's way down and way up its shift eases: along the hips' travel for a seated or a lying pose, and over the whole clip for any other. */
function travelOf(pose: Pose): { down: readonly [number, number]; standUp: readonly [number, number] } {
  return pose === 'seated' || pose === 'lying' ? POSE_TRAVEL[pose] : { down: WHOLE_CLIP, standUp: WHOLE_CLIP };
}

/** The pose whose way down or loop an action plays, or whose way up short of its end, where the body stands; `undefined` for any other clip. */
function poseDrawnBy(action: THREE.AnimationAction): Pose | undefined {
  const clip = action.getClip();
  return POSES.find((pose) => {
    const { down, idle, standUp } = POSE_CLIPS[pose];
    return clip.name === down || clip.name === idle || (clip.name === standUp && action.time < clip.duration);
  });
}

/** Whether an action plays one of the phrases a dancing body joins one after another (`WorldScene.stepDance`). */
function isDancePhrase(action: THREE.AnimationAction): boolean {
  return (DANCE_PHRASES as readonly string[]).includes(action.getClip().name);
}

/** Which way a body seated on `from` shuffles to sit on `to`, to its own left or its right as it looks the seat's way. */
function shuffleSide(from: PlacedSeat, to: PlacedSeat): keyof typeof SEAT_SHUFFLE_CLIPS {
  const { x: leftward } = worldToModel({ ...from.point, yaw: to.facing }, to.point);
  return leftward > 0 ? 'left' : 'right';
}

/** The base of the item a hand holds, `undefined` for a hand empty or holding an NPC's tool. */
function heldBase(outfit: Outfit | undefined, hand: Hand): string | undefined {
  return handPieces(outfit).find((piece) => piece.slot === hand)?.baseId;
}

/** What hangs on the hands of an outfit: the items in the hands and an NPC's tools from `npcWear`. */
function handPieces(outfit: Outfit | undefined): (OutfitPiece & { slot: Hand })[] {
  return (outfit ?? []).filter(heldInHand);
}

/** Where in an `Idle` its calm gesture lies, in seconds: the frames of its `IdleGesture` at the pack's rate. */
interface GestureSpan {
  from: number;
  to: number;
}

/** The time from one calm gesture to the next becoming due, drawn from `draws` (`IDLE_GESTURE_EVERY_SECONDS`). */
function gestureInterval(draws: () => number): number {
  const { min, max } = IDLE_GESTURE_EVERY_SECONDS;
  return min + draws() * (max - min);
}

/**
 * Plays the step backward or aside a dreamer goes by as fast as it carries them over the ground, since
 * one clip serves every gait and is made for the run (`STEP_METERS_PER_SECOND`). Any other gait has a
 * clip of its own. The same step on its way out, as the hands take up something else
 * (`WorldScene.followHands`), keeps pace, so their legs never part.
 */
function paceSteps({ action, clips, gait }: EntityRenderState, direction: RelativeDirection): void {
  const step = action?.getClip().name;
  const made = step === undefined ? undefined : STEP_METERS_PER_SECOND[step];
  if (action === undefined || made === undefined) return;
  const pace = (gaitMetersPerSecond(gait) * speedMultiplier(direction)) / made;
  action.timeScale = pace;
  for (const { action: falling } of clips.body.falling) if (falling.getClip().name === step) falling.timeScale = pace;
}

/** What the body wears of an outfit: every piece but what the hands hold. */
function wornPieces(outfit: Outfit | undefined): OutfitPiece[] {
  return (outfit ?? []).filter((piece) => !heldInHand(piece));
}

/**
 * An action of a layer on its way between a weight and nothing or whole, on its mixer's clock: a
 * falling one from `from`, the weight it was drawn at as it began to fall at `startsAt`, to nothing at
 * `endsAt`, its own deadline, and a rising one from `from`, the weight it was drawn at as it began to
 * rise, toward whole.
 */
interface Fade {
  readonly action: THREE.AnimationAction;
  readonly from: number;
  readonly startsAt: number;
  readonly endsAt: number;
}

/**
 * How one layer of a body's clips weighs, the body's own or its upper-body layers, kept by the scene
 * rather than by three's fades: the one action rising, and every action falling, each on its own
 * deadline. Every action the layer draws is in it, one a clip started over takes up (`undrawnAction`)
 * as one of its own. The weights it gives reach the actions only as the mixer moves on (`stepClips`).
 */
interface ClipLayer {
  /**
   * How the layer's clips reach the bones. `'whole'`, the body's own: its clips stand in for its rest
   * pose and weigh exactly whole together. `'additive'`: its clips add to those under it, as the hands'
   * do, so its actions may weigh less than whole together. `'over'`: its clips are normal ones cut to
   * the upper bones, and outweigh the body's own on every bone they carry by as much as the layer
   * weighs, its share `f` of that bone, leaving every other bone to the body (`stepClips`). That holds
   * only while the body's own clips key every property an `'over'` clip carries, as every clip of the
   * pack does. Its actions weigh at most whole together, as an additive layer's do.
   */
  readonly kind: 'whole' | 'additive' | 'over';
  rising: Fade | undefined;
  falling: Fade[];
}

/**
 * The layers of a body's clips: its own, the torso layer a one-shot plays on over moving legs, and the
 * upper-body layer `SHEATHE_CLIP` and `DRAW_CLIP` play on.
 */
interface BodyClips {
  readonly body: ClipLayer;
  readonly torso: ClipLayer;
  readonly hands: ClipLayer;
}

function bodyClipLayers(): BodyClips {
  return {
    body: { kind: 'whole', rising: undefined, falling: [] },
    torso: { kind: 'over', rising: undefined, falling: [] },
    hands: { kind: 'additive', rising: undefined, falling: [] },
  };
}

function layersOf(clips: BodyClips): ClipLayer[] {
  return [clips.body, clips.torso, clips.hands];
}

/**
 * Hands the layer `key` of a body's clips over to `next` over `seconds`, or fades the whole layer out
 * where `next` is `undefined`. Every change of what a body plays goes through here but a cut into a pose
 * never seen (`cutTo`). It writes no bone, changing only the layer's weights (`ClipLayer`) and which
 * actions play, and keeps what is drawn continuous:
 *
 * - Each action moves from the weight it is drawn at now, read off the layer, however soon after
 *   another change this one comes. The action rising until now begins to fall from there to nothing
 *   over `seconds`, and every action already falling keeps its own deadline, which no later change
 *   moves but one: leaving a dance re-times every action falling on the body's own layer to fall from
 *   the weight it is drawn at over the handover's `seconds` (`WorldScene.fadeTo`). So a burst of
 *   changes that leaves no dance never holds a falling action drawn.
 * - `next` rises from the weight it is drawn at, nothing where it was drawn nowhere. On the body's own
 *   layer it weighs exactly what the falling ones leave free, so the layer weighs whole at every
 *   frame, as three draws a body whose clips weigh less partly in its rest pose, and is whole once the
 *   last falls. On an upper-body layer, the hands' or the torso's, it rises evenly to whole over
 *   `seconds`, held under what the falling ones leave free. The hands' clips add to those under them,
 *   so their pose is their weight times how far their frame lies from their first, and the torso's
 *   take their weight's share of the bones they carry from the body's (`stepClips`), so either, drawn
 *   nowhere and started mid-clip, would jump by the weight it took up at once.
 * - No action drawn moves in time. `next` starts at `time` where given, as a one-shot starts over and a
 *   hands clip takes over from the other; a clip still drawn is never set back for it, but plays on as
 *   it falls, and an action of its clip drawn nowhere starts at `time` and rises (`undrawnAction`). Without a time,
 *   `next` plays on from where it is while it is drawn, so a pose taken again on its way out goes on
 *   from there, and starts from its beginning while it weighs nothing. It rises unpaused, though a
 *   dance left may have paused it as it fell before (`WorldScene.fadeTo`).
 * - No bone is written here, so a body a hit-pause holds keeps its pose through any number of changes
 *   until the pause ends, and since the layer runs on its mixer's clock, its fades hold with it.
 * - A one-shot handed between the body's own layer and the torso layer (`WorldScene.carryOneShot`)
 *   fades on both together over `CLIP_TRANSITION_DURATION`, so the movement pose's own upper body
 *   shows through by `r·(1−r)` of it, `r` the share the clip has risen to on the layer taking it: at
 *   most a quarter at mid-fade, and none at either end. Fading one after the other would avoid that dip
 *   but over-turn the spine by the clip's hip turn while the body's own layer still holds the clip's
 *   hips, which looks worse.
 *
 * Answers the action that rises, `next` or another action of its clip. An action that has fallen
 * to nothing is let go once the body's clips settle (`settleClips`).
 */
function blendTo(clips: BodyClips, key: keyof BodyClips, next: THREE.AnimationAction, seconds: number, time?: number): THREE.AnimationAction;
function blendTo(clips: BodyClips, key: keyof BodyClips, next: undefined, seconds: number): undefined;
function blendTo(
  clips: BodyClips,
  key: keyof BodyClips,
  next: THREE.AnimationAction | undefined,
  seconds: number,
  time?: number,
): THREE.AnimationAction | undefined {
  const layer = clips[key];
  const mixer = (next ?? layer.rising?.action ?? layer.falling[0]?.action)?.getMixer();
  if (mixer === undefined) return undefined;
  const at = mixer.time;
  const weights = settleClips(clips, at);
  const drawn = next !== undefined && drawnIn(weights, next);
  const incoming = next === undefined || time === undefined || !drawn ? next : undrawnAction(next, (action) => drawnIn(weights, action));
  const rising = layer.rising;
  if (rising !== undefined && rising.action !== incoming)
    layer.falling.push({ action: rising.action, from: weights.get(rising.action) ?? 0, startsAt: at, endsAt: at + seconds });
  layer.rising = undefined;
  if (incoming === undefined) return undefined;
  layer.falling = layer.falling.filter(({ action }) => action !== incoming);
  if (incoming !== next || !drawn) {
    // Drawn nowhere until its mixer moves on (`stepClips`), however three left its weight.
    restart(incoming).setEffectiveWeight(0);
    incoming.timeScale = 1;
    incoming.time = time ?? 0;
  }
  layer.rising = { action: incoming, from: incoming === next && drawn ? weights.get(next)! : 0, startsAt: at, endsAt: at + seconds };
  incoming.paused = false;
  incoming.play();
  return incoming;
}

/**
 * Weighs each layer of a body's clips as it stands once its mixer has moved on by `seconds`, then
 * moves the mixer on, which draws them. The one place the scene's weights reach the actions, so a
 * body a hit-pause holds, whose mixer does not move, has nothing of a change drawn until it does.
 *
 * Every layer is written as it weighs but an `'over'` one, whose action of weight `w` is written as
 * `w / max(1 − f, OVER_WEIGHT_FLOOR)`, `f` the layer's whole weight. three blends a bone's normal
 * clips as a mean by their weights, and the body's own weigh exactly whole on every property they key,
 * so on a bone the `'over'` clips carry they weigh `f / (1 − f)` against the body's 1, which is the
 * share `f` of it, and every other bone is the body's alone. That is exact with one body action and
 * one `'over'` action drawn. With more drawn, three's successive turns make the result depend on the
 * actions' order, as it does for two whole one-shots crossfading on the body's own layer. Measured on
 * random turns, the gap stays under 2° while the legs' pose crossfades and under 36° while two torso
 * clips do. It stays continuous, since the actions keep their order until the clips settle (`settleClips`).
 *
 * Not `posed`, every action is written at no weight, so the mixer moves the clips' time on, loops and
 * ends them, and settles their fades as ever, while it evaluates none of them and holds the bones at
 * rest (`WorldScene.pausesPose`). The pose depends on nothing but the clips' times and weights, and
 * three writes a bone only where its value changes, so the first step posed again draws the body
 * exactly where its clips would have it.
 */
function stepClips(mixer: THREE.AnimationMixer, clips: BodyClips, seconds: number, posed = true): void {
  const at = mixer.time + seconds * mixer.timeScale;
  const weights = settleClips(clips, at);
  for (const layer of layersOf(clips)) {
    const fades = layer.rising === undefined ? layer.falling : [...layer.falling, layer.rising];
    const weightOf = (fade: Fade): number => (posed ? (weights.get(fade.action) ?? 0) : 0);
    const share = fades.reduce((sum, fade) => sum + weightOf(fade), 0);
    const scale = layer.kind === 'over' ? 1 / Math.max(1 - share, OVER_WEIGHT_FLOOR) : 1;
    for (const fade of fades) fade.action.setEffectiveWeight(weightOf(fade) * scale);
  }
  mixer.update(seconds);
}

/** The least share the body's own clips are written to leave an `'over'` layer that weighs whole, so its weights stay finite. */
const OVER_WEIGHT_FLOOR = 1e-6;

/** The pace a held Lunge plays at: still to the eye, yet running to three's mixer. */
const HELD_LUNGE_PACE = 1e-6;

/** The seconds a one-shot's action has left to its strike at its own pace, none once past it. */
function strikeLeft(action: THREE.AnimationAction): number {
  return Math.max(0, strikeDelay(action.getClip()) - action.time);
}

/** How far short of its strike a chop paced to a leap not yet ended stops (`holdLungeStrike`). */
const LUNGE_STRIKE_MARGIN_SECONDS = 1e-3;

/**
 * Answers what every action of a body's clips weighs at `at`, and lets go of those that weigh nothing
 * once none falling is drawn. Until then, an action that has fallen to nothing, or that three no
 * longer plays (a sheathe played out), is held at no weight, still scheduled on its mixer. Letting it
 * go sooner would turn the bones the rest draw. three's mixer blends a bone's turns in the order of
 * its list of actions, which matters once three or more are drawn, and stopping one moves the last
 * action into its place. Once none falls drawn, each layer draws one
 * action at most, which blends alone. A held action is drawn nowhere, so `undrawnAction` takes it up
 * again before it makes another copy.
 */
function settleClips(clips: BodyClips, at: number): Map<THREE.AnimationAction, number> {
  const layers = layersOf(clips);
  const weights = new Map(layers.flatMap((layer) => [...layerWeights(layer, at)]));
  for (const layer of layers) {
    const rising = layer.rising;
    if (rising === undefined || plays(rising.action)) continue;
    layer.falling.push({ action: rising.action, from: 0, startsAt: at, endsAt: at });
    layer.rising = undefined;
  }
  if (layers.some((layer) => layer.falling.some(({ action }) => drawnIn(weights, action)))) return weights;
  for (const layer of layers) {
    for (const { action } of layer.falling) {
      letGoOf(action);
      weights.delete(action);
    }
    layer.falling = [];
  }
  return weights;
}

/** What each action of a layer weighs at `at` on its mixer's clock (`blendTo`). */
function layerWeights(layer: ClipLayer, at: number): Map<THREE.AnimationAction, number> {
  const weights = new Map<THREE.AnimationAction, number>();
  let falling = 0;
  for (const fade of layer.falling) {
    const weight = plays(fade.action) ? fade.from * (1 - fadeShare(fade, at)) : 0;
    weights.set(fade.action, weight);
    falling += weight;
  }
  const rising = layer.rising;
  if (rising !== undefined) weights.set(rising.action, risingWeight(layer, rising, at, Math.max(0, 1 - falling)));
  return weights;
}

/**
 * What the action rising in a layer weighs at `at`, given what the falling ones leave `free`: on the
 * body's own layer all of it, and on an upper-body layer, additive or over the body, as far as it has
 * risen evenly from where it began, held under that; nothing once three no longer plays it.
 */
function risingWeight(layer: ClipLayer, rising: Fade, at: number, free: number): number {
  if (!plays(rising.action)) return 0;
  if (layer.kind === 'whole') return free;
  return Math.min(rising.from + (1 - rising.from) * fadeShare(rising, at), free);
}

/**
 * Whether an action is drawn, as `weights` weigh it: while it weighs anything at all. One taken up in
 * a frame no tick has drawn yet weighs nothing, so it is not, and neither is one held after falling to
 * nothing (`settleClips`). Every question of what a body draws asks this.
 */
function drawnIn(weights: ReadonlyMap<THREE.AnimationAction, number>, action: THREE.AnimationAction): boolean {
  return (weights.get(action) ?? 0) > 0;
}

/** How far through its fade an action is at `at`: 0 as it began, 1 from its deadline on. */
function fadeShare(fade: Fade, at: number): number {
  return at >= fade.endsAt ? 1 : Math.max(0, (at - fade.startsAt) / (fade.endsAt - fade.startsAt));
}

/** Whether three still plays an action: neither stopped nor, for one that does not hold its last frame, played out. */
function plays(action: THREE.AnimationAction): boolean {
  return action.enabled && action.isScheduled();
}

/**
 * What rides each action: the posture shift riding its clip's time (`WorldScene.setPosing`), told as
 * the action is set back, by `restart` or `letGoOf`, the only two that set one back, while the action
 * still stands where it was drawn.
 */
const riders = new WeakMap<THREE.AnimationAction, () => void>();

/** Has `rider` told as `action` is set back, in place of whatever rode it before. */
function ride(action: THREE.AnimationAction, rider: () => void): void {
  riders.set(action, rider);
}

/** Tells what rides an action that it is about to be set back, and lets it off. */
function unride(action: THREE.AnimationAction): void {
  const rider = riders.get(action);
  riders.delete(action);
  rider?.();
}

/** Sets an action back to its start, to play from there, telling what rides it first. */
function restart(action: THREE.AnimationAction): THREE.AnimationAction {
  unride(action);
  return action.reset();
}

/** Stops an action, weighing nothing, telling what rides it first. The one place an action is stopped. */
function letGoOf(action: THREE.AnimationAction): void {
  unride(action);
  action.setEffectiveWeight(0);
  action.stop();
}

/**
 * The copies made of each clip, under the clip. three's mixer keeps one action per clip, so a clip
 * drawn twice at once, as one start falls under the next, plays as a copy: a clip of its own sharing
 * the original's tracks, bound by the mixer as any other.
 */
const clipCopies = new WeakMap<THREE.AnimationClip, THREE.AnimationClip[]>();

/** The clip each copy was made of (`clipCopies`). */
const copiedFrom = new WeakMap<THREE.AnimationClip, THREE.AnimationClip>();

/**
 * The action of `action`'s clip, or of a copy of it, that its mixer draws nowhere, set to loop and
 * hold as `action` does. `action` may itself play a copy, as a loop taken up again at a time does, and
 * its copies are its clip's. The clip and then its copies are searched in the order they were made,
 * each given an action on this mixer only as the search reaches it, and a copy is made only once every
 * one is drawn, so one held at no weight until the clips settle (`settleClips`) is taken up again
 * before the copies grow. Each action that begins to fall is drawn no more than its crossfade after
 * (`blendTo`), unless leaving a dance re-times it (`WorldScene.fadeTo`). So restarts at least `gap`
 * apart, with no dance left between them, draw at most `ceil(seconds / gap) + 1` of a clip at once,
 * the clip and as many copies less one.
 */
function undrawnAction(action: THREE.AnimationAction, drawn: (action: THREE.AnimationAction) => boolean): THREE.AnimationAction {
  const mixer = action.getMixer();
  const clip = copiedFrom.get(action.getClip()) ?? action.getClip();
  const copies = entry(clipCopies, clip, () => []);
  let undrawn: THREE.AnimationAction | undefined;
  for (const each of [clip, ...copies]) {
    const existing = mixer.existingAction(each);
    if (existing !== null && drawn(existing)) continue;
    undrawn = existing ?? mixer.clipAction(each);
    break;
  }
  if (undrawn === undefined) {
    const made = new THREE.AnimationClip(clip.name, clip.duration, clip.tracks, clip.blendMode);
    copies.push(made);
    copiedFrom.set(made, clip);
    undrawn = mixer.clipAction(made);
  }
  undrawn.setLoop(action.loop, action.repetitions);
  undrawn.clampWhenFinished = action.clampWhenFinished;
  return undrawn;
}

/** How far a posture shift has come through its time: its clip's share where it rides one, else its share of its seconds on the scene's `clock`, whole where it has none. */
function shiftProgress(shift: PostureShift, clock: number): number {
  if (shift.clip !== undefined) return clipShare(shift.clip);
  if (shift.seconds <= 0) return 1;
  return clamp((clock - shift.startsAt) / shift.seconds, 0, 1);
}

/**
 * Where a move draws a body `progress` through its draw: from `from` toward `move.to`, or its
 * position (`target`) for a glide, straight or half way round, and where its pose puts it once done.
 */
function movedShift(from: ShiftValue, move: MoveDraw, target: ShiftValue, progress: number): ShiftValue {
  if (progress >= 1) return target;
  const k = move.ease(progress);
  const to = move.to ?? target;
  const between = (key: 'ahead' | 'lift' | 'bodyAhead'): number => from[key] + (target[key] - from[key]) * k;
  if (!move.round)
    return {
      x: from.x + (to.x - from.x) * k,
      z: from.z + (to.z - from.z) * k,
      ahead: between('ahead'),
      lift: between('lift'),
      bodyAhead: between('bodyAhead'),
    };
  const center = { x: (from.x + to.x) / 2, z: (from.z + to.z) / 2 };
  const out = { x: from.x - center.x, z: from.z - center.z };
  const turn = Math.PI * k;
  return {
    x: center.x + out.x * Math.cos(turn) - out.z * Math.sin(turn),
    z: center.z + out.z * Math.cos(turn) + out.x * Math.sin(turn),
    ahead: between('ahead'),
    lift: between('lift'),
    bodyAhead: between('bodyAhead'),
  };
}

function easeInOutQuad(k: number): number {
  return k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
}

/** How far through its clip an action is, from 0 at its start to 1 at its end. */
function clipShare(action: THREE.AnimationAction): number {
  return clamp(action.time / action.getClip().duration, 0, 1);
}

/** The action that carries `voice` while the body still plays it: its one-shot's on whichever layer plays it, or its pose's loop. */
function voicedAction({ oneShot, posing }: EntityRenderState, voice: ActionVoice): THREE.AnimationAction | undefined {
  if (oneShot !== undefined && ONE_SHOT_VOICES[oneShot.kind] === voice) return oneShot.action;
  if (posing?.phase === 'idle' && POSE_VOICES[posing.pose] === voice) return posing.action;
  return undefined;
}

/** Whether a sheathe or a draw under way has the hands drawn empty: a sheathe from its contact on, and a draw until its contact. */
function layerHidesHands(layer: THREE.AnimationAction): boolean {
  return layer.getClip().name === DRAW_CLIP ? layer.time < DRAW_CONTACT_SECONDS : layer.time >= SHEATHE_CONTACT_SECONDS;
}

/**
 * A model's `SHEATHE_CLIP` or `DRAW_CLIP` cut to the bones they move (`SHEATHE_BONES`) and made
 * additive against its first frame, `Idle`'s, so it adds to whatever the body plays only how far the
 * upper body moves from there: the legs keep their walk or their run, and a body standing still
 * takes the clip's own pose.
 */
function upperBodyLayer(clip: THREE.AnimationClip): THREE.AnimationClip {
  // Made additive in place, so on copies of the body's own tracks.
  return THREE.AnimationUtils.makeClipAdditive(new THREE.AnimationClip(clip.name, clip.duration, tracksOn(clip, SHEATHE_BONES)));
}

/**
 * A one-shot's clip cut to the bones it plays on over moving legs (`TORSO_BONES`), with the turn its
 * hips take from their first frame carried onto the spine, so the torso turns as far as it does standing
 * while the hips keep the legs' own: each spine key is `first⁻¹ · hips(t) · spine(t)`, keyed at every
 * time either track is. It keeps the clip's name and duration, so `STRIKE_AT` reads it alike, and plays
 * in normal mode, outweighing the body's own clips on those bones. `undefined` for a clip without the
 * hips' or the spine's turn, which plays whole.
 */
function torsoLayer(clip: THREE.AnimationClip): THREE.AnimationClip | undefined {
  const hips = boneTurn(clip, 'hips');
  const spine = boneTurn(clip, 'spine');
  if (hips === undefined || spine === undefined) return undefined;
  const times = [...new Set([...hips.times, ...spine.times])].sort((a, b) => a - b);
  const hipsAt = new THREE.QuaternionLinearInterpolant(hips.times, hips.values, 4, new Float32Array(4));
  const spineAt = new THREE.QuaternionLinearInterpolant(spine.times, spine.values, 4, new Float32Array(4));
  const firstInverse = new THREE.Quaternion().fromArray(hips.values).invert();
  const turn = new THREE.Quaternion();
  const own = new THREE.Quaternion();
  const values = new Float32Array(times.length * 4);
  times.forEach((time, index) => {
    turn.fromArray(hipsAt.evaluate(time)).premultiply(firstInverse);
    turn.multiply(own.fromArray(spineAt.evaluate(time))).normalize();
    turn.toArray(values, index * 4);
  });
  const tracks = tracksOn(clip, TORSO_BONES).filter((track) => track.name !== spine.name);
  tracks.push(new THREE.QuaternionKeyframeTrack(spine.name, times, values));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** Copies of the tracks of `clip` that move one of `bones`. */
function tracksOn(clip: THREE.AnimationClip, bones: readonly string[]): THREE.KeyframeTrack[] {
  return clip.tracks.filter((track) => bones.includes(THREE.PropertyBinding.parseTrackName(track.name).nodeName)).map((track) => track.clone());
}

/** The track that turns `bone` in `clip`, if it has one. */
function boneTurn(clip: THREE.AnimationClip, bone: string): THREE.KeyframeTrack | undefined {
  return clip.tracks.find((track) => {
    const { nodeName, propertyName } = THREE.PropertyBinding.parseTrackName(track.name);
    return nodeName === bone && propertyName === 'quaternion';
  });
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

/** The way a body's head points as it is posed now, from its bone up. */
function headUpOf(state: EntityRenderState, bone: THREE.Object3D): THREE.Vector3 {
  bone.updateWorldMatrix(true, false);
  return state.headBoneUp.clone().transformDirection(bone.matrixWorld);
}

function skinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(object as THREE.SkinnedMesh);
  });
  return meshes;
}

/**
 * The bones that brush grass, as `GLTFLoader` names them: it strips the dots from node names, so
 * the rig's `foot.l` is `footl`. The other creatures' own rigs name their feet, paws, and toes
 * otherwise. A model without any of them, as the ghost is, bends nothing.
 */
const GRASS_BONES = [
  { name: 'footl', foot: true },
  { name: 'footr', foot: true },
  { name: 'toesl', foot: true },
  { name: 'toesr', foot: true },
  { name: 'lowerlegl', foot: false },
  { name: 'lowerlegr', foot: false },
  { name: 'FootL', foot: true },
  { name: 'FootR', foot: true },
  { name: 'PawL', foot: true },
  { name: 'PawR', foot: true },
  { name: 'LegFootL', foot: true },
  { name: 'LegFootR', foot: true },
  { name: 'ForeFootL', foot: true },
  { name: 'ForeFootR', foot: true },
  { name: 'HindFootL', foot: true },
  { name: 'HindFootR', foot: true },
  { name: 'FrontFootL', foot: true },
  { name: 'FrontFootR', foot: true },
  { name: 'MidFootL', foot: true },
  { name: 'MidFootR', foot: true },
  { name: 'Leg1FootL', foot: true },
  { name: 'Leg1FootR', foot: true },
  { name: 'Leg2FootL', foot: true },
  { name: 'Leg2FootR', foot: true },
  { name: 'Leg3FootL', foot: true },
  { name: 'Leg3FootR', foot: true },
  { name: 'Leg4FootL', foot: true },
  { name: 'Leg4FootR', foot: true },
  { name: 'MidToeL', foot: true },
  { name: 'MidToeR', foot: true },
  { name: 'HindToeL', foot: true },
  { name: 'HindToeR', foot: true },
  { name: 'FFL', foot: true },
  { name: 'FFR', foot: true },
  { name: 'FFBL', foot: true },
  { name: 'FFBR', foot: true },
  { name: 'Solebody_L', foot: true },
  { name: 'Solebody_R', foot: true },
  { name: 'Solebody001_L', foot: true },
  { name: 'Solebody001_R', foot: true },
  { name: 'Foot1', foot: true },
  { name: 'Foot-1', foot: true },
] as const;
/** A foot or toe touches grass only this near the ground. */
const GRASS_FOOT_CONTACT_HEIGHT = 0.1;
/** A body whose lowest point hangs higher than this flies, and stands in no water. */
const WADES_BELOW_CLEARANCE = 0.08;
/** How far a body reaches where the water meets it, of its radius: its legs, not its shoulders, or all of one that lies or sits. */
const WADED_REACH = { standing: 0.8, posed: 1.5 };
const GRASS_FOOT_RADIUS = 0.06;
const GRASS_LEG_RADIUS = 0.05;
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

/**
 * How far across the ground from the focus a view of the frustum's half-width `right` and half-height
 * `top` reaches. It is the distance to a screen corner through the frustum and the camera's pitch,
 * measured from where the camera's center meets the ground below a focus raised `focusHeight` on a walk
 * surface. The furthest the shake can carry the view on the screen's two axes is added on top.
 */
function viewReach(right: number, top: number, focusHeight: number): number {
  const pitch = THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees);
  const sine = Math.sin(pitch);
  return Math.hypot(right, top / sine) + Math.abs(focusHeight) / Math.tan(pitch) + (MAX_SHAKE_METERS * Math.SQRT2) / sine;
}

/** How far a footprint's corner lies from its center, which no model of the pack reaches past. */
function halfDiagonal({ width, depth }: Size): number {
  return Math.hypot(width, depth) / 2;
}

/** The stems of what a drop lies on the ground as. */
function lootStems(registry: ModelRegistry, contents: LootMessage['contents']): string[] {
  const { coinModels } = registry;
  const stems = (): (string | undefined)[] => {
    switch (contents.kind) {
      case 'item':
        return [lyingStem(registry, contents.baseId, contents.tier, contents.line)];
      case 'trophy':
        return [trophyModelStem(registry, contents.monsterKind)];
      case 'coins':
        return [coinModels?.coin, ...(hasPouch(contents.amount) ? [coinModels?.pouch] : [])];
    }
  };
  return stems().filter((stem) => stem !== undefined);
}

/** What the plate under a drop says: its name, with how many a stack holds, or how many coins a pile holds. `undefined` for a drop that is not drawn. */
function lootPlateText(contents: LootMessage['contents']): string | undefined {
  const named = (key: string | undefined): string | undefined => (key === undefined ? undefined : t(key));
  switch (contents.kind) {
    case 'item': {
      const name = named(itemLabelKey(contents.baseId, contents.tier, contents.line));
      return name === undefined ? undefined : stackName(name, contents.count, t);
    }
    case 'trophy':
      return named(trophyLabelKey(contents.monsterKind));
    case 'coins':
      return wholeNumber(contents.amount);
  }
}

/** The rect round the extent's rect and a copy of it shifted away from the light by the shadow its highest top throws cast from `direction`. */
function shadowedAlong(extent: SectorExtent, direction: { x: number; y: number; z: number }): Rect {
  const along = extent.height / direction.y;
  const { x, z, width, depth } = extent.rect;
  return rectUnion(extent.rect, { x: x - direction.x * along, z: z - direction.z * along, width, depth });
}

/**
 * The rect round the extent's rect and every shadow its highest top throws over `worldSeconds`, lit as a
 * sector of `brightness` is. A still clock casts from where the sun stands and from the two snapshots
 * the drawn sun fades between, and a running one from any way round, never lower than the sun casts from.
 */
function shadowedOver(extent: SectorExtent, brightness: number | undefined, worldSeconds: { from: number; to: number }): Rect {
  if (worldSeconds.from !== worldSeconds.to) {
    return widenedRect(extent.rect, longestShadow(extent.height));
  }
  const { earlier, later } = snapshotTimes(worldSeconds.from);
  return [worldSeconds.from, earlier, later].reduce(
    (rect, seconds) => rectUnion(rect, shadowedAlong(extent, sunState(hourOfDay(seconds), brightness).shadowDirection)),
    extent.rect,
  );
}

/** How far the segment from `a` to `b` passes from the rect: 0 where it crosses or touches it. */
function segmentDistanceToRect(a: Point, b: Point, rect: Rect): number {
  // Clips the segment to the rect's slabs along each axis; whatever is left of it lies in the rect.
  let enters = 0;
  let leaves = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [toward, room] of [
    [-dx, a.x - rect.x],
    [dx, rect.x + rect.width - a.x],
    [-dz, a.z - rect.z],
    [dz, rect.z + rect.depth - a.z],
  ] as const) {
    if (toward === 0) {
      if (room < 0) enters = Infinity;
    } else if (toward < 0) {
      enters = Math.max(enters, room / toward);
    } else {
      leaves = Math.min(leaves, room / toward);
    }
  }
  if (enters <= leaves) return 0;
  // Apart, the two come nearest at an end of the segment or a corner of the rect.
  const corners = [
    { x: rect.x, z: rect.z },
    { x: rect.x + rect.width, z: rect.z },
    { x: rect.x, z: rect.z + rect.depth },
    { x: rect.x + rect.width, z: rect.z + rect.depth },
  ];
  return Math.min(distanceToRect(a, rect), distanceToRect(b, rect), ...corners.map((corner) => distance(corner, closestOnSegment(corner, { a, b }))));
}

function grassReach(model: THREE.Object3D): GrassReach | undefined {
  const box = meshesBox(prototypeMeshesOf(model));
  if (box.isEmpty()) return undefined;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const [long, across] = [0, 1, 2].sort((a, b) => size.getComponent(b) - size.getComponent(a)) as [number, number, number];
  const radius = size.getComponent(across) / 2;
  const half = size.getComponent(long) / 2 - radius;
  return {
    from: center.clone().setComponent(long, center.getComponent(long) - half),
    to: center.clone().setComponent(long, center.getComponent(long) + half),
    radius,
  };
}

/**
 * Brings the world matrices of `objects`, and of their ancestors up to `root`, up to date as
 * `root.updateMatrixWorld(true)` does, each once, from `root`'s parent's world matrix as it stands.
 * The rest of `root`'s subtree is left to the render, which brings every matrix up to date anyway,
 * so a body's grass contacts cost its few bones' chains, not its whole skeleton and meshes.
 */
function updateWorldMatricesUnder(root: THREE.Object3D, objects: readonly THREE.Object3D[]): void {
  const updated = UPDATED_THIS_CALL;
  updated.clear();
  const update = (object: THREE.Object3D): void => {
    if (updated.has(object)) return;
    updated.add(object);
    const parent = object.parent;
    if (object !== root && parent !== null) update(parent);
    if (object.matrixAutoUpdate) object.updateMatrix();
    if (object.matrixWorldAutoUpdate) {
      if (parent === null) object.matrixWorld.copy(object.matrix);
      else object.matrixWorld.multiplyMatrices(parent.matrixWorld, object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
  };
  for (const object of objects) update(object);
  updated.clear();
}

/** The objects `updateWorldMatricesUnder` has brought up to date in a call, kept from call to call so no frame allocates one a body. */
const UPDATED_THIS_CALL = new Set<THREE.Object3D>();

/**
 * Where a model touches grass this frame: its reach taken into the world by its world matrix, cut
 * where it rises out of the grass, and laid on the ground; `undefined` where it is all above it.
 */
function grassContact(model: THREE.Object3D, reach: GrassReach | undefined, lean?: number, pressRate?: number): GrassContact | undefined {
  if (reach === undefined) return undefined;
  const radius = reach.radius * model.matrixWorld.getMaxScaleOnAxis();
  // A held item reaches grass only below the tallest tuft's top.
  const top = TURF_REACH.height + radius;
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
