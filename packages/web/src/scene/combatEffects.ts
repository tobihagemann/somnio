/**
 * Combat's feedback in the world: the arcs of swings and Cleave, Moonstrike's crescent, what a
 * landed blow does to the bodies it names, the floating combat text, the light of a mend, of a raise,
 * and of a level risen, Shared Light's orbs, the moonlight a Moonblade's blows draw into the
 * Moonstone and send on, the Mystic's shells, bolts, bindings, and mist, the paths' Shield Wall,
 * Creeping Dark, and Cold Grasp, the marks of the abilities, a Pool of Light, a boss's telegraphed
 * areas, the looks round the three of them that fell a dreamer in one blow (`deadlyMoves.ts`), its
 * buds, its moments, its slump while spent, and its fight states on the bodies that hold them, its
 * summons arriving and crumbling, and a Shade arriving and recalled. All of it is the
 * client's own: it reads the `blow`, `ability`, `effects`, `mend`, `landed`, `levelUp`, `raising`,
 * `poolOfLight`, `telegraph`, `budOutcome`, `bossMoment`, and `notice` frames, the `summonedBy` of an
 * `entity` frame, a Shade's `entity` frame, and the `crumbled`, `hatched`, and `fedId` of a `leave`, and
 * changes nothing that is sent.
 *
 * The arcs, rings, sparks, trails, motes, bolts, cracks, domes, and lines of the floating text come
 * from pools that stop growing at their size and are reused oldest first. What lasts as long as the
 * server says (a Challenge mark, a channel's beam and stream, a raise's ring, a ward's shell, a
 * binding's runes and tethers, Shield Wall's panes, Cold Grasp's flakes, a telegraph's area) waits
 * for a free one instead, and so does an orb that carries a mend, Shared Light's or a Moonblade's,
 * whose mend shows at once where none is free. A body's flash and outline hulls, and Creeping Dark's
 * ink beneath its flash, are built for its model and take the materials of hulls dropped. Each kind
 * of mesh draws with clones of one material, so a kind's program compiles once, in the scene's
 * prewarm, and none adds a light. Everything hangs on the effects' own root, never in a model
 * holder, so no portrait shows it.
 */
import * as THREE from 'three';
import {
  ABILITIES,
  COMBAT,
  PATHS,
  SOMNIO_CONSTANTS,
  angularDistance,
  areaRecipients,
  baseItem,
  boltFlightSeconds,
  distance,
  effect,
  effectSeconds,
  headingFromVector,
  headingRadians,
  headingVector,
  isBaseItemId,
  TELEGRAPHS,
  heading as headingOf,
  laidArea,
  runReaches,
  telegraph as telegraphOf,
  shoreMeters,
  telegraphCovers,
  waveFront,
  waveReaches,
  waveSeconds,
  worldToModel,
  clamp,
  leapEnd,
  pointAhead,
  rectContains,
  seededSequence,
} from '@somnio/core';
import type { AbilityBody, AbilityId, ActionVoice, EffectId, GroundSurface, HandTurn, HeavySteps, Heading, Point, Rect, TelegraphArea } from '@somnio/core';
import { HANDS, TELEGRAPH_KINDS } from '@somnio/protocol';
import type { BudOutcome, Condition, LandedMessage, Outfit, PoolOfLightMessage, Posture, TelegraphKind, TelegraphMessage } from '@somnio/protocol';
import type { VoiceHandle } from '@/audio/soundEngine';
import { abilityBody } from '@/client/clientWorld';
import type { ClientEntity } from '@/client/clientWorld';
import { raiseShownAt } from '@/client/renderSurface';
import type { AbilityShown, OwnLeap, RaiseOutcome, RaiseProgress } from '@/client/renderSurface';
import { FALL_LANDS, LOOPED_ONE_SHOTS, castOneShot, easeOutCubic as easeOut } from './animation';
import type { OneShot } from './animation';
import { EVERYWHERE, KEEP_TO_FLOOR_GLSL, keptToFloor } from './floorBounds';
import { BloomLook, NoonLook, WailLook } from './deadlyMoves';
import type { DeadlyLook } from './deadlyMoves';
import { FlungMesh, flungShape, isFlungKind } from './flungBlows';
import type { FlungKind } from './flungBlows';
import { Sea } from './sea';
import type { BeachMoves } from './sea';
import { AURA_PULSE_SECONDS } from './eliteAuras';
import { lightMaterial, whiteTexture } from './lightMaterials';
import { layRing } from './placement';
import { ORTHO_RIG, directionAt } from './cameraRig';
import { TOWARD_CAMERA } from './cameraVectors';
import { CHALLENGE_MARK, OVERLAY_METERS_PER_PIXEL, overlayTexture, renderOutlinedText } from './overlayArt';
import {
  COMBAT_TEXT,
  COMBAT_TEXT_COLORS,
  COMBAT_TEXT_POOL_SIZE,
  EVADE_TEXT,
  blowText,
  combatTextMeshes,
  combatTextOffset,
  combatTextOpacity,
  combatTextScale,
  landedText,
  mendText,
  placeCombatText,
} from './combatText';
import type { BlowTold, CombatSaid, CombatText, CombatTextMesh, MendTold } from './combatText';
import type { OverlayTexture } from './overlayArt';
import { BAKED_OUTFIT } from './wardrobe';

/**
 * When the weapon lands, or the gesture peaks, as a share of each clip: measured off the clips' hand
 * bones, where the blade crosses the front, the chop comes down, the fist and the casting hand reach
 * furthest, the arms come up, the circling hands sink lowest, the long cast's hand pushes out at its
 * end, and the throwing hand lets go, coming forward fastest. A boss's move and its call land at their
 * release frames, and a summon's feed as its mandibles meet the boss's, at frame 11 of its 24. The two
 * halves of a Twinblade's chop land as each blade meets the front, the main hand's at frame 12 of its
 * 14 and the off hand's at frame 7 of its 16. A Shade's arrival lands as its feet do, at frame 7 of
 * its 21, and its recall as it lifts off, at frame 4 of its 18. A clip left out lands at once.
 */
export const STRIKE_AT: Readonly<Record<string, number>> = {
  Melee_1H_Attack_Slice_Horizontal: 0.2,
  Melee_1H_Attack_Jump_Chop: 0.57,
  Ranged_Magic_Raise: 0.26,
  Melee_Block: 0.32,
  Cheering: 0.1,
  Punch: 0.27,
  Ranged_Magic_Shoot: 0.35,
  Ranged_Magic_Spellcasting: 0.5,
  Ranged_Magic_Spellcasting_Long: 0.63,
  Ranged_Magic_Summon: 0.72,
  Throw: 0.53,
  Call: 48 / 72,
  Sting: 40 / 60,
  WingGust: 96 / 120,
  Choke: 96 / 120,
  Bloom: 84 / 108,
  ChargeReady: 1,
  Roar: 108 / 156,
  Wave: 100 / 148,
  Pull: 72 / 112,
  Noon: 86 / 128,
  Fling: 42 / 66,
  Feed: 11 / 24,
  Dualwield_Chop_Main: 12 / 14,
  Dualwield_Chop_Off: 7 / 16,
  Flurry: 8 / 12,
  Shared_Light: 11 / 27,
  Recall_Shade: 11 / 20,
  Arrive: 7 / 21,
  Recall: 4 / 18,
};

/**
 * How soon after its blow a swing lands whose clip winds up for longer: the clip starts as far in as
 * puts its contact that many seconds off. The main hand's half of a Twinblade's chop lands as soon as
 * the off hand's, 7 frames after the blow, so it starts at frame 5 of its 14.
 */
const SWING_LANDS_IN: Readonly<Partial<Record<OneShot, number>>> = { mainHandChop: 7 / 24 };

/** Where a model's own clip lands apart from `STRIKE_AT`'s share, by its character model: the Werewolf's paw lands at frame 4 of its 32-frame slice. */
const MODEL_STRIKE_AT: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  werewolf: { Melee_1H_Attack_Slice_Horizontal: 4 / 32 },
};

/** A body as the effects read it: the entity's render state. */
export interface EffectBody {
  kind: ClientEntity['kind'];
  condition: Condition;
  /** Translation only: its position is the feet as drawn. */
  node: THREE.Object3D;
  /** Between the node and the model holder: what the stagger and the lift move, so a move never fights them. */
  jolt: THREE.Object3D;
  /** Carries the model, whose meshes a flash or an outline is drawn over. */
  modelHolder: THREE.Object3D;
  radius: number;
  facing: Heading;
  headHeight: number;
  /** How a dreamer's body stands; a blow on one held in a pose plays no flinch. */
  posture?: Posture | undefined;
  /** What a dreamer wears and holds, which picks the swing of one holding a weapon in each hand. */
  outfit?: Outfit | undefined;
  /** The model it is drawn as, which picks where its own clips land (`strikeDelay`). */
  characterModelId?: string;
  /** The dreamer whose summon it is, on a summon's alone. */
  ownerId?: string | undefined;
}

/** How a blow that reached its target came out: missed, taken by a ward or a brace, or landed on the body. */
type LandingAnswer = 'miss' | 'absorb' | 'brace' | 'hit';

/**
 * A moment that sounds at the body `entityId`: a combat moment, a foot coming down, a dreamer's
 * voice, their hands drawing or sheathing, or a rope they throw. Its impact lands `landsIn` seconds
 * from now, or, with `fromStart`, it starts then.
 */
export type CombatSound = { entityId: string; landsIn: number; fromStart?: true } & (
  | { kind: 'swing' }
  /** `broke` for the blow that spent the ward it shatters, `fells` for the one the target's fall waits for. */
  | { kind: 'landing'; attackerId: string; answer: LandingAnswer; broke: boolean; fells: boolean }
  | { kind: 'ability'; abilityId: AbilityId }
  | { kind: 'channel'; abilityId: AbilityId }
  | { kind: 'mend' }
  | { kind: 'renewalPulse' }
  | { kind: 'raiseCast' }
  | { kind: 'raised' }
  | { kind: 'boltFlight' }
  | { kind: 'boltImpact' }
  /** A boss's flung blow leaving it. */
  | { kind: 'blowFlung' }
  | { kind: 'telegraph'; telegraph: TelegraphKind }
  | { kind: 'strike'; telegraph: TelegraphKind }
  | { kind: 'notice' }
  /** A nightmare that lay in wait coming out of hiding. */
  | { kind: 'comingOut' }
  | { kind: 'call' }
  | { kind: 'rouse' }
  | { kind: 'spent' }
  /** A boss's charge ran into rock. */
  | { kind: 'crash' }
  | { kind: 'fullBloom' }
  | { kind: 'feed' }
  /** A boon a boss's fight gives the dreamer at `entityId`, as a broken summon's Royal Jelly. */
  | { kind: 'boon'; effectId: EffectId }
  /** A bud of the boss `bossId` swelling toward its fill, opening, or bursting, heard from the bud's point, `entityId` its telegraph's id. */
  | { kind: 'bud'; bossId: string; moment: BudMoment }
  | { kind: 'crumble' }
  /** An egg breaking open by itself. */
  | { kind: 'hatch' }
  /** `fallSeconds` long, the fall clip's length, 0 for a body without one. */
  | { kind: 'fall'; fallSeconds: number }
  /** A heavy body's foot also says how its feet sound, and `gainDb` off their level at this contact. */
  | { kind: 'footstep'; surface: GroundSurface; heavy?: { steps: HeavySteps; gainDb: number } }
  | { kind: 'voice'; voice: ActionVoice }
  | { kind: 'hands'; turn: HandTurn }
  /** A rope leaving the hand of the dreamer taking hold of a fallen one. */
  | { kind: 'ropeThrow' }
);

/** What sounds of a bud: its swell toward its fill, and how it ended. */
type BudMoment = 'swell' | BudOutcome;

/** A bud's model with its clips, which the effects animate on their own mixer. */
export interface BudModel {
  model: THREE.Object3D;
  clips: readonly THREE.AnimationClip[];
}

/** What the effects ask of the scene. */
export interface CombatEffectsHost {
  body(entityId: string): EffectBody | undefined;
  bodies(): Iterable<[string, EffectBody]>;
  /** The body the camera follows: the player's own. */
  playerId(): string | undefined;
  /**
   * Plays a one-shot on the body and answers its clip, or `undefined` when none plays. With
   * `landsIn`, the clip starts as far in as puts its landing that many seconds off.
   */
  playOneShot(entityId: string, oneShot: OneShot, landsIn?: number): THREE.AnimationClip | undefined;
  /** The seconds the Lunge the body plays has left to its chop's strike at its own pace, or `undefined` where it plays none. */
  lungeStrikeIn(entityId: string): number | undefined;
  /**
   * Paces the Lunge the body plays so its chop strikes `strikesIn` seconds from now, held where that
   * is `Infinity`, never faster than its own pace, and never past its strike until `undefined`
   * releases it to its own pace.
   */
  paceLunge(entityId: string, strikesIn: number | undefined): void;
  /** Ends the one-shot the body plays, so its looping pose fades back in. */
  endOneShot(entityId: string): void;
  /** How far into the clip a one-shot would play on the body it lands (`strikeDelay`), or `undefined` for a body without its clip. */
  oneShotStrike?(entityId: string, oneShot: OneShot): number | undefined;
  /** How long the clip a one-shot would play on the body runs, or `undefined` for a body without its clip. */
  oneShotSeconds?(entityId: string, oneShot: OneShot): number | undefined;
  /** The one-shot the body plays, or `undefined` while it plays its looping pose. */
  oneShotOf?(entityId: string): OneShot | undefined;
  /** Whether the body is in a bed made for it. Its blanket goes by its clips alone, so nothing knocks it there, and `playOneShot` plays no flinch on it. */
  liesInBed?(entityId: string): boolean;
  /** A new model of a bud, scaled as a body is, or `undefined` while it is not loaded. */
  budModel?(): BudModel | undefined;
  /** What a line of the floating combat text says, in the player's language. */
  sayCombatText(said: CombatSaid): string;
  /** How far up the screen the name over a body reaches past the top of its head as it stands, in meters, 0 where none reaches past it. */
  nameReach(entityId: string): number;
  /** How many times its size in meters the overlay art is drawn, which the floating combat text follows. */
  overlayScale(): number;
  /** The wall clock, in milliseconds. */
  now(): number;
  /** Plays a combat moment's sound, and answers the voice when it has one. */
  sound?(event: CombatSound): VoiceHandle | undefined;
  /** Whether a sound asked for now could start. */
  audible?(): boolean;
  /** The height of the ground drawn at a point, which a mark laid there lies over. */
  groundHeight(point: Point): number;
  /** The way the ground at a point slopes, which a ring laid there lies along; level where not given. */
  groundSlope?(point: Point): Point;
  /** The floor of the room on screen, past which lies nothing for a mark to lie on; `undefined` outdoors. */
  floor?(): Rect | undefined;
  /** The z of the edge of the sea on a boss's beach at `x`, or `undefined` where no such beach is in view. */
  shoreAt?(x: number): number | undefined;
  /** Has the sea's foam burst up at a point, `scale` times as large as round a dreamer. */
  splash?(at: Point, scale: number): void;
}

/**
 * The pools' sizes. Past its size a pool hands out its oldest mesh again. These hand out only a free one, since
 * what they draw lasts as long as the server says: the marks, streams, beams, raise rings, shells, runes,
 * tethers, telegraphs, buds, Shield Wall's panes, Cold Grasp's flakes, the boss looks (`jellyMotes`, `glows`,
 * `sprigs`), the deadly moves' looks (`noons`, `blooms`, `wails`), and a Pool of Light's rings. A Pool of
 * Light's edge, with none free, takes another pool's swell. The orbs, Shared Light's and a Moonblade's, hand
 * out only a free one too, since each carries a mend to where it lands. The Moonstone's glints, flares, and the
 * motes drawn into it are brief.
 */
export const EFFECT_POOL_SIZES = {
  swingArcs: 4,
  cleaveArcs: 4,
  bladeTrails: 4,
  crescents: 4,
  rings: 40,
  poolRings: 8,
  sparks: 12,
  trails: 4,
  marks: 8,
  motes: 16,
  streams: 4,
  beams: 4,
  raiseRings: 6,
  combatText: COMBAT_TEXT_POOL_SIZE,
  shells: 6,
  bolts: 4,
  /** Of each kind of blow a boss flings. */
  flung: 4,
  orbs: 8,
  moonGlows: 16,
  cracks: 4,
  runes: 4,
  tethers: 4,
  domes: 2,
  telegraphs: 6,
  buds: 6,
  jellyMotes: 4,
  glows: 2,
  noons: 2,
  blooms: 1,
  wails: 1,
  sprigs: 2,
  wallPanes: 8,
  flakes: 4,
} as const;

/** The name of the group every effect hangs on. */
export const COMBAT_EFFECTS_NAME = 'somnio-combat-effects';

/**
 * The `userData` key marking a mesh hung on a body that is no part of it, a model in a hand. The
 * flash and the outline cover the body alone, so swapping what a hand holds leaves them as built.
 */
export const HELD_PROP = 'somnioHeldProp';

/**
 * The arc a swing draws: a band across the swing arc at the reach that sweeps across once and
 * fades, lifted to `height`. It reaches a little past the rule's reach, so it clears the body it
 * meets.
 */
const ARC_SHAPES = {
  swing: { inner: 0.3, outer: 1.2, height: 0.34, sweep: 0.11, hold: 0.04, fade: 0.22, trail: 0.4 },
  cleave: { inner: 0.25, outer: 1.65, height: 0.3, sweep: 0.17, hold: 0.06, fade: 0.32, trail: 0.55 },
} as const;
type ArcKind = keyof typeof ARC_SHAPES;

const WHITE = 0xffffff;
/** The Moonstone's light, in which every mend and heal shows, apart from the health colors and the raise's gold. */
export const MOONLIGHT = 0xd8e6ff;
export const RAISE_COLOR = 0xffd27a;

/**
 * How a landed blow shows: the hit-pause, the shake when it names the player, the sparks' size, how
 * long the body flashes and how bright, whole unless `flashStrength` says less, how far it staggers,
 * and the color the sparks cool to and the body flashes in, white unless `color` says another.
 */
interface Landing {
  pauseMs: number;
  shakeMeters: number;
  sparkScale: number;
  flashSeconds: number;
  flashStrength?: number;
  knockMeters: number;
  color?: number;
}
const FLASH_SECONDS = 0.14;
const KNOCK_METERS = 0.08;
const SWING_LANDING: Landing = { pauseMs: 60, shakeMeters: 0.04, sparkScale: 1, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** Each nightmare a Cleave meets pauses for less, since the sweep meets them one after another. */
const CLEAVE_LANDING: Landing = { pauseMs: 45, shakeMeters: 0.06, sparkScale: 1.25, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** Moonstrike's blow, a little heavier than a swing, in the Moonstone's light. */
const MOON_LANDING: Landing = { pauseMs: 75, shakeMeters: 0.05, sparkScale: 1.2, flashSeconds: 0.18, knockMeters: 0.1, color: MOONLIGHT };
/** A flung blow's strike, in the color of what was flung. */
const FLUNG_LANDING: Landing = { pauseMs: 45, shakeMeters: 0.035, sparkScale: 0.85, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
const STRIKE_LANDING: Landing = { pauseMs: 45, shakeMeters: 0.035, sparkScale: 0.7, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** A blow on a braced or warded dreamer: the brace or the ward takes it, and only the striker pauses. */
const SHIELDED_LANDING: Landing = { pauseMs: 50, shakeMeters: 0.02, sparkScale: 0.8, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** A Dream-Bolt bursting on a nightmare: a longer pause, a harder shake, a longer flash, and a further stagger than a swing's. */
const BOLT_LANDING: Landing = { pauseMs: 80, shakeMeters: 0.06, sparkScale: 1.3, flashSeconds: 0.22, knockMeters: 0.13 };
/**
 * How hard each move that fells a healthy dreamer in one blow shakes the ground: `shakeMeters` for a player
 * within its area, less with their distance past it, and none from `SHAKE_REACH_METERS` on. The shake dies away
 * over about three times `shakeSeconds`.
 */
const DEADLY = {
  noon: { shakeMeters: 0.26, shakeSeconds: 0.2 },
  bloom: { shakeMeters: 0.17, shakeSeconds: 0.13 },
  wail: { shakeMeters: 0.2, shakeSeconds: 0.17 },
} as const satisfies Partial<Record<TelegraphKind, { shakeMeters: number; shakeSeconds: number }>>;
type DeadlyKind = keyof typeof DEADLY;
const isDeadly = (kind: TelegraphKind): kind is DeadlyKind => kind in DEADLY;
const SHAKE_REACH_METERS = 22;
/**
 * The furthest the shake ever puts the camera off the rig along each of the screen's axes: the hardest
 * landing's or deadly move's, since a shake keeps the hardest it was given.
 */
export const MAX_SHAKE_METERS = Math.max(
  ...[SWING_LANDING, CLEAVE_LANDING, MOON_LANDING, STRIKE_LANDING, SHIELDED_LANDING, BOLT_LANDING, ...Object.values(DEADLY)].map(
    ({ shakeMeters }) => shakeMeters,
  ),
);

/**
 * How long the effects may go without a tick, on the wall clock, before they count as stalled. A
 * drawing tab ticks far more often, however slowly, so only a hidden one goes this long.
 */
const STALE_EFFECT_MS = 1500;
/** How long after a Cleave or a Moonstrike its blows arrive, at most: they follow its `ability` frame in the same batch. */
const STRIKE_BLOW_WINDOW_MS = 100;
/** How long after a Call Shade its Shade's `entity` arrives, at most: it follows the `ability` frame in the same batch. */
const SHADE_ARRIVAL_WINDOW_MS = 100;
const KNOCK_OUT_SECONDS = 0.05;
const KNOCK_BACK_SECONDS = 0.3;
const KNOCK_TILT = 0.22;
const SPARK_HEIGHT = 0.4;
const SPARK_SECONDS = 0.24;
/** How far a Dream-Bolt's shards drop by the end of their flight. */
const SHARD_FALL_METERS = 0.35;
const SHAKE_DECAY_SECONDS = 0.045;
const LINE_WIDTH = 0.045;
/** The wave Challenge sends out reaches the center of a body as wide as a dreamer at the edge of its range. */
const CHALLENGE_WAVE_RADIUS = 2 * SOMNIO_CONSTANTS.playerRadius + ABILITIES.challenge.range;
const CHALLENGE_WAVE_SECONDS = 0.42;
const CHALLENGE_PULSE_SECONDS = 0.9;
const CHALLENGE_PULSE_COLOR = 0xff7a5a;
const MARK_HEAD_GAP = 0.2;
/** A rally carries as far as a said line, center to center. */
const RALLY_WAVE_RADIUS = 2 * SOMNIO_CONSTANTS.playerRadius + ABILITIES.rally.range;
const RALLY_WAVE_SECONDS = 0.7;
const RALLY_LIFT_METERS = 0.13;
const RALLY_LIFT_SECONDS = 0.5;
const BRACE_THICKNESS = 0.028;
/** The rank-1 seconds of an effect, for a viewer the server tells nothing of it. */
const BRACED_SECONDS = effectSeconds('braced', 1);
/** Shield Wall's bronze, a Fighter's color no other look uses. */
const WALL_COLOR = 0xf0b45c;
/** Shield Wall's wave reaches the center of a body as wide as a dreamer at the edge of its range, as Rally's does. */
const WALL_WAVE_RADIUS = 2 * SOMNIO_CONSTANTS.playerRadius + ABILITIES['shield-wall'].range;
const WALL_WAVE_SECONDS = 0.5;
const SHIELD_WALLED_SECONDS = effectSeconds('shield-walled', 1);
/**
 * The kite-shield panes Shield Wall stands round each dreamer it covers, in meters and seconds: so
 * many panes, so wide and tall, so far out from the feet and so high off the ground, rising over
 * `riseSeconds` as the wave reaches the dreamer, and brightening together on a beat counted from the
 * cast. A blow flashes them white for `hitSeconds`, the pane facing it giving `give` of its reach.
 */
const WALL_PANES = { count: 6, width: 0.3, height: 0.42, reach: 0.46, lift: 0.03, riseSeconds: 0.22, beatSeconds: 1, hitSeconds: 0.3, give: 0.12 } as const;
/** How bright a blow flashes the body of a dreamer the wall covers: as much of a blow as reaches them. */
const WALLED_FLASH = effect('shield-walled').damageTaken ?? 1;
/**
 * Creeping Dark: a faint ink over the body, a band with a violet crest that sweeps up it from the feet
 * on each tick, and a thin deep-violet outline, fading in and out over `inSeconds` and `outSeconds`.
 */
const DARK = {
  ink: 0x14081f,
  crest: 0x8a5cf0,
  edge: 0x5a2fa8,
  base: 0.3,
  peak: 0.95,
  tickSeconds: 1,
  sweepSeconds: 0.5,
  outlineMeters: 0.014,
  outlineOpacity: 0.55,
  inSeconds: 0.25,
  outSeconds: 0.4,
} as const;
const CREEPING_DARK_SECONDS = effectSeconds('creeping-dark', 1);
/**
 * Cold Grasp: a frost sheen over the body, brighter for its first `firstSeconds`, an icy outline,
 * and flakes falling off it, fading in and out over `inSeconds` and `outSeconds`.
 */
const FROST = {
  tint: 0xc8ecff,
  edge: 0xeefaff,
  sheen: 0.42,
  firstSheen: 0.67,
  firstSeconds: 0.3,
  outlineMeters: 0.02,
  outlineOpacity: 0.85,
  inSeconds: 0.15,
  outSeconds: 0.3,
} as const;
const CHALLENGED_SECONDS = effectSeconds('challenged', 1);
const LUNGE_TRAIL_SAMPLES = 40;
const LUNGE_TRAIL_SECONDS = 0.4;
const LUNGE_DUST_METERS = 0.45;
const LUNGE_DUST_COLOR = 0xd9ccb4;
/** The least a lunge's chop strikes after it starts, so a Lunge from touch still shows its wind-up rather than crossfading straight to its strike. */
export const LUNGE_MIN_LANDS_IN_SECONDS = 0.25;
/**
 * How long after another dreamer's `ability` frame its chop starts: about how long before this
 * client draws the leap set out, the caster's report interval, the server's batch, the remote glide,
 * and a round trip. On a slower connection the drawn caster sets out later, and the chop's wind-up
 * holds back for it (`followDrawnLeap`).
 */
export const LUNGE_VIEWER_DELAY_SECONDS = 0.35;
/** How near its landing, or its target's contact, the drawn caster counts as arrived, and how far it closes on the landing before it counts as set out. */
const LUNGE_ARRIVAL_METERS = 0.1;
/** How long another dreamer's drawn caster, once it has set out, stops closing on the landing, holding still or walking off, before its leap counts as ended short. */
export const LUNGE_CONTACT_GRACE_SECONDS = 0.25;
/** How long past the chop's first scheduled strike a lunge whose drawn caster never set out waits before it drops its burst. */
export const LUNGE_SETTLE_SECONDS = 1;
/**
 * How long after its chop starts every lunge ends, whatever holds it back: two whole leaps,
 * `LUNGE_SETTLE_SECONDS`, and `LUNGE_MIN_LANDS_IN_SECONDS`. The chop's first schedule is at most a
 * whole leap off, the drawn caster may set out up to the settle past it, covering the leap then
 * takes another, and the least wind-up follows (`tickLunges`).
 */
export const LUNGE_DEADLINE_SECONDS = (2 * ABILITIES.lunge.range) / ABILITIES.lunge.does.metersPerSecond + LUNGE_SETTLE_SECONDS + LUNGE_MIN_LANDS_IN_SECONDS;

/** How long a Pool of Light takes to fade in, and to fade out at its end, in seconds. */
const POOL_FADE_SECONDS = 0.4;
/** Calm's cool blue, apart from the moonlight of a heal. */
const CALM_COLOR = 0x9fd8ff;
/**
 * The floating combat text's draw order, after every effect drawn on or round a body (its hulls,
 * Shield Wall's panes, the sparks) and the plaques, a critical line after every other, and among
 * each the newer after the older (`COMBAT_TEXT_ORDER_STEP` apart, a cycle of the pool's size).
 */
const COMBAT_TEXT_ORDER = { line: 9, crit: 10 } as const;
const COMBAT_TEXT_ORDER_STEP = 1 / (2 * COMBAT_TEXT_POOL_SIZE);
/** A raise's ring lies round a fallen body at this many body radii, clear of it lying down. */
export const RAISE_RING_RADII = 2;
/** The width of the rings drawn flat on the ground: the selection ring, the lock's reticle, the press marker, and a raise's ring. */
export const GROUND_RING_WIDTH = 0.08;
/**
 * How far above the ground every mark drawn on it lies: the rings under a body and a queued drop, the
 * press ring, the queues' trails, a telegraph's area, and a drop's glow. It clears the top of every flat floor covering, a rug's and
 * a door mat's 4.3 cm, so a mark over one is drawn on it while a body, a prop, or a wall still hides it.
 */
export const GROUND_RING_LIFT = 0.06;
/** The slope of level ground. */
const LEVEL: Point = { x: 0, z: 0 };
/** The share of its brightness the rest of a raise's ring shows at, so how far it has gone reads from the start. */
const RAISE_TRACK = 0.25;
/** How high on a body the light of a mend gathers, and how far it rises. */
const CHEST_HEIGHT = 0.8;
/** How long a channel's look holds past its end when neither its landing nor its break arrives. */
const CHANNEL_GRACE_SECONDS = 0.5;
/** How long a channel's beam and stream take to fade once it lands or breaks. */
const CHANNEL_FADE_SECONDS = 0.18;
/** A heal over time gives its health once a second, and its holder's light pulses with it. */
const RENEW_PULSE_SECONDS = 1;
const RENEWING_SECONDS = effectSeconds('renewing', 1);
/** Radiance reaches the center of a body as wide as a dreamer at the edge of its range. */
const RADIANCE_WAVE_RADIUS = 2 * SOMNIO_CONSTANTS.playerRadius + ABILITIES.radiance.range;
const RADIANCE_WAVE_SECONDS = 0.5;
const RADIANCE_LIFT_METERS = 0.1;
/**
 * Shared Light's orbs of the Moonstone's light, in meters and seconds: the first flies from the
 * Healer's hand at `metersPerSecond`, `size` across its glow's half, arching `arch` of each meter
 * flown over its line, between `archMin` and `archMax`, in no less than `minFlightSeconds`, its
 * trail as long as it flew over `trailSeconds` and `trailWidth` wide at the orb. Landing, it swells
 * as it fades over `landSeconds` and shows `strength` times a mend's light. Each that runs on from
 * the recipient leaves them `runOnLift` over their chest, flies at `runOnMetersPerSecond`,
 * `runOnSize` as large, and shows `runOnStrength` times a mend's light.
 */
const SHARED_LIGHT = {
  metersPerSecond: 9,
  size: 0.2,
  arch: 0.1,
  archMin: 0.18,
  archMax: 0.5,
  minFlightSeconds: 0.18,
  trailSeconds: 0.2,
  trailWidth: 0.16,
  landSeconds: 0.12,
  strength: 1.2,
  runOnLift: 0.1,
  runOnMetersPerSecond: 8,
  runOnSize: 0.8,
  runOnStrength: 0.8,
} as const;
/** How far from a Shared Light's recipient the others it mends stand at most, center to center, with Full Moon or without. */
const SHARED_LIGHT_METERS = Math.max(ABILITIES['shared-light'].does.meters, PATHS.fullMoonMeters);
/** How long after a Shared Light's `ability` frame the `mend` frames of the others it mends arrive, at most: they follow it in the same batch. */
const SHARED_LIGHT_MEND_WINDOW_MS = 100;
/**
 * Moonstrike's crescent of moonlight: a filled band across the swing arc from `inner` to `outer`,
 * lifted `height`, `thick` deep in its middle and tapering to points at its ends, its body `fill`
 * opaque under a white outer rim, sweeping across in `sweep`, holding `hold`, and fading over `fade`.
 */
const CRESCENT = { inner: 0.8, outer: 1.4, height: 0.36, sweep: 0.13, hold: 0.1, fade: 0.36, fill: 0.5, thick: 0.42 } as const;
/**
 * The moonlight a Moonblade's blow draws out of the nightmare it lands on and sends on to whom it
 * mends, in meters and seconds. Through Moonstrike's wind-up the Moonstone glints, growing to
 * `glint`. As the blow lands, motes `moteSize` across lift off the nightmare's chest one after
 * another over `moteStagger` and bow up by `moteRise` and aside on their way into the Moonstone,
 * which flares `flare` across for `flareSeconds` as the last arrives. Then an orb `orb` across, its
 * trail `trailWidth` wide, leaves it for each dreamer the blow mended, flying as Shared Light's
 * does, and lands as `strength` times a mend's light. `strike` is Moonstrike's, and `edge` Moonlit
 * Edge's on a swing, the same look smaller.
 */
const MOONLIT = {
  glint: 0.12,
  moteStagger: 0.12,
  moteSeconds: 0.42,
  moteRise: 0.45,
  flareSeconds: 0.45,
  strike: { motes: 8, moteSize: 0.065, flare: 0.24, orb: 0.18, trailWidth: 0.16, strength: 1.1 },
  edge: { motes: 3, moteSize: 0.052, flare: 0.13, orb: 0.1, trailWidth: 0.08, strength: 0.55 },
} as const;
type MoonlitKind = 'strike' | 'edge';
/**
 * The motes a Moonblade's blow draws into the Moonstone, the first of them as many as a look draws:
 * each lifts off `offset` from the nightmare's chest, bows `side` meters aside of its way at its
 * middle, and takes `seconds` to arrive, spread by a seeded sequence so every client draws them alike.
 */
const MOONLIT_MOTES = (() => {
  const random = seededSequence(14);
  return Array.from({ length: MOONLIT.strike.motes }, (_, index) => {
    const offset = new THREE.Vector3((random() - 0.5) * 0.5, (random() - 0.3) * 0.5, (random() - 0.5) * 0.5);
    const side = (index % 2 === 0 ? 1 : -1) * (0.25 + random() * 0.35);
    return { offset, side, seconds: MOONLIT.moteSeconds * (0.8 + random() * 0.4) };
  });
})();
/** How long after a Moonblade's blow the `mend` frames of whom it mends arrive, at most: they follow it in the same batch. */
const MOONLIT_MEND_WINDOW_MS = 100;
/**
 * How far from the Moonblade, as drawn, a dreamer whose `mend` comes with their blow may stand to be
 * taken for whom it mended: the rules' 12 m less a meter, so a mend of someone just past that reach,
 * drawn a little nearer than they stand, is never taken for the blow's.
 */
const MOONLIT_JOIN_METERS = Math.min(ABILITIES.moonstrike.does.meters, PATHS.moonlitEdge.meters) - 1;
const CALMED_SECONDS = effectSeconds('calmed', 1);
const CALM_THICKNESS = 0.02;
/**
 * A level risen: two rings of pale gold that run out along the ground, the second a moment after the
 * first, and a column of light rising through the body, gone after the column's seconds.
 */
export const LEVEL_UP = { color: 0xffe9a8, ringRadius: 1.4, ringSeconds: 1.2, secondRingDelay: 0.18, columnRise: 2, columnSeconds: 1.8 } as const;
/** The Mystic's dream violet, in which every ward, curse, and binding shows. */
export const DREAM_COLOR = 0xc4a8ff;
/** The harsher violet a Dream-Bolt's edges, crack, and shards burn in, round a white-hot core. */
const BOLT_COLOR = 0xa13cff;
/** The mist a Veil hides dreamers in. */
const MIST_COLOR = 0xbdb6d8;
const WARDED_SECONDS = effectSeconds('warded', 1);
const WEAKENED_SECONDS = effectSeconds('weakened', 1);
const BOUND_SECONDS = effectSeconds('bound', 1);
const VEILED_SECONDS = effectSeconds('veiled', 1);
/** A ward's shell round a body: its middle and its half height as shares of the body's standing height, and its half width. */
const SHELL_MIDDLE = 0.5;
const SHELL_HALF_HEIGHT = 0.6;
const SHELL_HALF_WIDTH = 0.55;
/** How long a shell takes to form, facet by facet, and to fly apart once spent. */
const SHELL_FORM_SECONDS = 0.3;
const SHELL_SHATTER_SECONDS = 0.5;
/** The share of a shell's facets each blow it takes knocks out. */
const SHELL_CRACK_SHARE = 0.14;
/** A ward the server ends this long or more before its time was spent by a blow, and shatters rather than fading. */
const SHELL_SPENT_SECONDS = 0.3;
/** How high on its caster a bolt leaves, as a share of their standing height, and how far in front. */
const BOLT_HAND = 0.62;
const BOLT_REACH_OUT = 0.35;
/** The bone the Healer's off hand holds the Moonstone at, as `GLTFLoader` names `handslot.l`. */
const MOONSTONE_BONE = 'handslotl';
/** How far a flung blow glances off whom it missed, in meters: `aside` of the way it came, and up and down again to `sinks` below where it met them. */
const FLUNG_PAST = { meters: 2.2, aside: 1.6, rises: 1, sinks: 0.7 } as const;
/** How long a flung blow's end is waited for once it should have struck. */
const FLUNG_WAIT_SECONDS = 1;
const BOLT_TRAIL_METERS = 1.6;
/** How high over the straight line a bolt arcs at its middle. */
const BOLT_ARC_METERS = 0.06;
/** How long the crack a bolt leaves on the body takes to shoot out, and how long it lasts. */
const CRACK_GROW_SECONDS = 0.05;
const CRACK_SECONDS = 0.25;
/** A weakened nightmare's sap sinks out of it this often while the curse holds. */
const WEAKEN_PULSE_SECONDS = 1.4;
const WEAKEN_THICKNESS = 0.016;
/** A binding's runes lie round the bound body's feet this far out, and its tethers take hold of it this high, as a share of its height. */
const BIND_RUNE_RADIUS = 0.85;
const BIND_GRIP = 0.45;
/** How long the tethers take to snap up from the runes to the body. */
const BIND_SNAP_SECONDS = 0.14;
/** Veil's mist reaches the center of a body as wide as a dreamer at the edge of its range. */
const VEIL_DOME_RADIUS = 2 * SOMNIO_CONSTANTS.playerRadius + ABILITIES.veil.range;
const VEIL_RISE_SECONDS = 0.45;
const VEIL_DOME_SECONDS = 1.6;
/** How strongly the mist dims a veiled body, and how often mist rises off it. */
const VEIL_SHADE = 0.42;
const VEIL_PULSE_SECONDS = 1.2;

/** The red a telegraph's area and its flare are drawn in. */
export const TELEGRAPH_COLOR = 0xff4d5e;
/** A bud's circle, harmless, pink until a dreamer stands in it and green while one does. */
const BUD_COLOR = 0xf788b2;
const TENDED_BUD_COLOR = 0x66ff9a;
/** The rim's width, in meters, whatever the area's size. */
const TELEGRAPH_RIM_METERS = 0.07;
const TELEGRAPH_FLARE_SECONDS = 0.35;
/** How long a flung bud flies from its boss's hand to its point, and how high it is thrown from. */
const BUD_FLIGHT_SECONDS = 0.75;
const BUD_THROW_HEIGHT = 1.45;
/** How long a bud's `Idle` grows toward its fill, and its swell sounds before it, where its model has no `Idle` to say. */
const BUD_SWELL_SECONDS = 8;
/** How long a bud that opened holds its flower, and how far into `Burst` its bark cracks, which lands on the fill. */
const BUD_BLOOM_HOLD_SECONDS = 4;
const BUD_BURST_CRACK_SECONDS = 11 / 24;
/** How long a bud whose outcome never came waits past its fill before it goes. */
const BUD_OUTCOME_WAIT_SECONDS = 1.5;
/** A slump starts a frame after the strike that left its boss spent, so the strike's own pose lands first. */
const SLUMP_DELAY_SECONDS = 1 / 24;
/** How long a slump's way down and its way up take on a body without the clip to say: 12 frames. */
const SLUMP_EASE_SECONDS = 0.5;
/** How far into `Crash` a body without `SpentEnter` goes down by it, past the knock of the rock. */
const CRASH_FALLS_SECONDS = 6 / 24;
/** How long past its release a roar rings out on its body before it may slump. */
const ROAR_RINGS_SECONDS = 20 / 24;
/** When in `Crash` the body meets the rock, and how the rock's dust and the shake answer. */
const CRASH_MEETS_SECONDS = 1 / 24;
const CRASH_LANDING = { sparkScale: 2.4, color: 0xd9b48c, shakeMeters: 0.09, ringMeters: 1.6, ringSeconds: 0.4 } as const;
/** How a rock that comes down lands. */
const ROCK_LANDING = { sparkScale: 1.8, color: 0xd9b48c, shakeMeters: 0.07, ringMeters: 1.1, ringSeconds: 0.5 } as const;
/** A `spent` that comes this soon after its boss's crash is the crash's. */
const CRASH_SPENT_WINDOW_SECONDS = 0.25;
/** How a charging boss shows on a dreamer it runs into. */
const TRAMPLED_LANDING: Landing = { pauseMs: 0, shakeMeters: 0.06, sparkScale: 1.4, flashSeconds: 0.18, knockMeters: 0.35 };
/** The headings up a beach, the way a wave comes, and down it. */
const UP_THE_BEACH = headingOf(180);
const DOWN_THE_BEACH = headingOf(0);
/** How a wave shows on a dreamer it catches: thrown up the beach in spray. */
const WAVE_LANDING: Landing = { pauseMs: 0, shakeMeters: 0.06, sparkScale: 2.6, flashSeconds: 0.24, knockMeters: 0.3, color: 0xdff8f4 };
/** The spray water bursts up in: which ways off the way it runs, and how far each drop falls. */
const SPLASH = { turns: [0, -70, 70, 180], color: 0xf2fffd, fall: 0.35, seconds: 0.45 } as const;
/** A `spent` that comes this soon after its boss's wave ran out is the wave's breaking on it. */
const WAVE_BREAK_WINDOW_SECONDS = 0.6;
/** How brightly the light a boss carries burns, of its own 1, spent and as High Noon comes down. */
const CORE_GLOW = { spent: 0.12, noon: 2.4 } as const;
/** How far into its way down a slumping boss's wings have stilled, fading out with it. */
const SLUMP_WINGS_FOLD_SECONDS = 0.3;
/** A slump's own sound is passed over where a whole flight of buds opened this recently, whose sound it is. */
const FULL_BLOOM_WINDOW_SECONDS = 0.25;
/**
 * How far short of its kind's whole seconds an effect may arrive and still be one just laid, rather
 * than one under way told of to a viewer coming into view, which neither sounds nor slumps from the
 * start.
 */
const FRESH_EFFECT_SLACK_SECONDS = 0.3;
/** A boss's own one-shots, its moves, a charge's run and its crash, its call, and its slump, which a flinch, a feed, a waking, or a rousing never cuts. */
const MOVE_ONE_SHOTS: ReadonlySet<OneShot> = new Set<OneShot>([
  ...TELEGRAPH_KINDS.map(castOneShot),
  'charging',
  'crash',
  'summon',
  'spentEnter',
  'spentHold',
  'spentRecover',
]);
/** Royal Jelly: a golden sheen breathing once a second, as Renewal's light pulses, its outline, and six motes of honey light rising round the body. */
const JELLY = { tint: 0xffac20, edge: 0xffdf73, mote: 0xffdf77, motes: 6, moteSize: 0.125, pulseSeconds: 1 } as const;
/**
 * The states a boss holds in stacks: a glow at a bone, breathing at the elites' auras' pace, and a sheen
 * and an outline, each growing with the stacks. Gorged glows amber on the Queen's abdomen, and Taste
 * of Blood red in the Sunmane's bib.
 */
const STACKED = {
  gorged: {
    tint: 0xff6d08,
    sheen: { base: 0.12, perStack: 0.065 },
    edge: { color: 0xffaf26, base: 0.017, perStack: 0.009, opacity: 0.88 },
    glow: { color: 0xff790e, base: 0.3, perStack: 0.135 },
    bone: 'Abdomen2',
  },
  // Fainter than Gorged, so his mane keeps its gold.
  blood: {
    tint: 0xb0101c,
    sheen: { base: 0, perStack: 0.03 },
    edge: { color: 0xc9281f, base: 0.006, perStack: 0.004, opacity: 0.6 },
    glow: { color: 0xff3b1c, base: 0.06, perStack: 0.045 },
    bone: 'ManeBib',
  },
} as const;
type StackKind = keyof typeof STACKED;
/** Overgrown: a dark green sheen with light leaf edges, and thorn-and-leaf sprigs on Ver's collar, forearms, hands, chest, and head. */
const OVERGROWN = { tint: 0x063e27, edge: 0x92c948 } as const;
/**
 * Royal Jelly's motes: how far out past the body's radius they swirl, and from what share of the
 * body's height they rise over what share more, from its shins to past the top of its head, as the
 * listening page's rose round a dreamer of its height.
 */
const JELLY_MOTE_REACH = 0.02;
const JELLY_MOTE_FROM = 0.17;
const JELLY_MOTE_RISE = 1.25;
/** Hungry: one pale flicker, the body-flash's, as the health goes. */
const HUNGRY = { tint: 0xe7e1c4, seconds: 0.38 } as const;
/** A body look fades in over its first 0.2 s and out over its last 0.3 s. */
const BODY_LOOK_IN_SECONDS = 0.2;
const BODY_LOOK_OUT_SECONDS = 0.3;
/**
 * Where a sprig of Overgrown grows from each side of Ver: the bone, by its name less the side's
 * letter, how far out to the side and up it stands in meters, how far it leans out, and its size.
 */
const SPRIG_ANCHORS = [
  { bone: 'Collar', sided: true, reach: 0.36, height: 0.12, lean: 0.98, scale: 1.28 },
  { bone: 'Forearm', sided: true, reach: 0.18, height: 0, lean: 1.53, scale: 1.02 },
  { bone: 'Hand', sided: true, reach: 0.08, height: 0.07, lean: 0.47, scale: 0.83 },
  { bone: 'Chest', sided: false, reach: 0.34, height: -0.08, lean: 1.91, scale: 1.04 },
  { bone: 'Head', sided: false, reach: 0.41, height: 0.32, lean: 0.68, scale: 1.04 },
] as const;
/** The grave light a minion arrives in. */
export const SUMMON_COLOR = 0x9fe8b8;
const SUMMON_SECONDS = 0.55;
/** How long a nightmare takes to crumble, which the scene sinks its body over. */
export const CRUMBLE_SECONDS = 0.9;
/** How soon before a renewal's pulse its sound is booked. */
const PULSE_BOOKING_SECONDS = 0.3;
/** How long a raise's cast that could not start waits before it is tried again. */
const RECAST_MS = 1000;

/** How long a wave going out to `radius` over `seconds`, easing out, takes to reach a body `meters` off: `easeOut` run backwards. */
const waveArrival = (meters: number, radius: number, seconds: number): number => seconds * (1 - Math.cbrt(1 - Math.min(1, meters / radius)));

/** A wave's ring: out to `radius` over `seconds`, at `alpha`, fading from `fadeFrom` seconds in until `tail` seconds after it arrives. */
interface Wave {
  radius: number;
  seconds: number;
  fadeFrom: number;
  tail: number;
  alpha: number;
  width: number;
  color?: number;
}

/** A pool that grows to its size, then hands out its oldest item again. */
class EffectPool<T extends THREE.Object3D> {
  readonly items: T[] = [];
  private next = 0;
  private readonly make: () => T;
  private readonly size: number;

  constructor(make: () => T, size: number) {
    this.make = make;
    this.size = size;
  }

  take(): T {
    if (this.items.length < this.size) {
      const item = this.make();
      this.items.push(item);
      return item;
    }
    const item = this.items[this.next]!;
    this.next = (this.next + 1) % this.size;
    return item;
  }

  /** A new item while the pool can grow, else one that `busy` says is free, or none. */
  takeFree(busy: (item: T) => boolean): T | undefined {
    if (this.items.length < this.size) return this.take();
    return this.items.find((item) => !busy(item));
  }
}

/** A mesh animating: `step` runs each frame with the seconds since it began, and it is hidden once `step` answers false. */
interface Running {
  start: number;
  step: (elapsed: number) => boolean;
  /** Whether what it emits may sound: whether a sound could start as it began (`animate`). */
  audible: boolean;
}

/** What a landed blow left on a body: the hit-pause, the flash, the knock, and a rally's lift. */
interface Jolt {
  frozenUntil: number;
  flash: { start: number; seconds: number; strength: number; color: number } | undefined;
  knock: { elapsed: number; heading: Heading; meters: number } | undefined;
  lift: { start: number; meters: number } | undefined;
}

/**
 * The flash and the outline drawn over a body's meshes, built for the model it carries and the outfit
 * it is dressed in, and Creeping Dark's ink beneath the flash, built the first time the body is under it.
 */
interface Hulls {
  model: THREE.Object3D;
  /** The mesh the body is dressed as, which they are built over alone; `undefined` for a body not dressed. */
  bake: THREE.Object3D | undefined;
  /** The body's own meshes they are drawn over. */
  sources: THREE.Mesh[];
  flash: THREE.Mesh[];
  flashMaterial: THREE.MeshBasicMaterial;
  outline: THREE.Mesh[];
  outlineMaterial: THREE.MeshBasicMaterial;
  thickness: { value: number };
  ink: (Ink & { meshes: THREE.Mesh[] }) | undefined;
  /** Model units per meter, so the outline is as thick on every model. */
  unitsPerMeter: number;
  /**
   * The skinned hulls' bounding sphere: a point at the body's feet, kept there by `hullsFor`. A hull is
   * never culled, so three reads it only to sort by depth. Left null, three would skin every vertex to
   * measure one on the hull's first render.
   */
  sortPoint: THREE.Sphere;
}

/**
 * Creeping Dark's ink over a body: its material, and what its program reads: the height of the feet
 * and of the body in meters, where the band's crest stands as a share of the body's height, and how
 * dark the ink is everywhere and at the band.
 */
interface Ink {
  material: THREE.MeshBasicMaterial;
  uniforms: Record<'uFeet' | 'uHead' | 'uBand' | 'uBase' | 'uPeak', { value: number }>;
}

/**
 * A timed look on a body, shown from `startsAt` until `until`, on the effects' clock, so it keeps
 * time with the clips and the waves. That clock catches up across a stall, so a look whose effect
 * ran out while the tab was hidden is gone on its return.
 */
interface Timed {
  startsAt: number;
  until: number;
}

interface Brace extends Timed {
  /** When the brace last took a blow, which swells the outline. */
  pulseAt: number;
}

interface ChallengeMark extends Timed {
  sprite: THREE.Sprite | undefined;
  /** When its next pulse goes out, or `undefined` before its first, which goes out as it shows. */
  nextPulse: number | undefined;
}

/**
 * Another dreamer's chop waiting out `LUNGE_VIEWER_DELAY_SECONDS`, `skipped` once the scene tells
 * of a pose or seat its caster took or left meanwhile (`reposed`). A posture told before the
 * `ability` frame, as the stand-up a seated Lunge starts with, is in place as it comes, and a change
 * of the hands alone does not count, since it cuts no chop.
 */
interface ChopWait {
  casterId: string;
  skipped: boolean;
}

/** The player's own leap, as the predictor tells of it (`ownLeap`): the meters it has left once it has moved them, `undefined` before. */
interface PredictedLeap {
  own: true;
  left: number | undefined;
}

/**
 * Another dreamer's leap as this client draws it, measured by the distance to the landing alone,
 * since contact with a target walking up closes while the caster walks off.
 */
interface ViewedLeap {
  own: false;
  /** How far the caster stood from the landing as the `ability` frame came or as the chop started, whichever was farther. */
  startFromLanding: number;
  /** The least distance to the landing since the chop started. */
  closest: number;
  /** When the drawn caster last closed on the landing. */
  nearedAt: number;
  /** Where the caster was drawn last tick. */
  drawnAt: Point;
  /** When the chop was first scheduled to strike, from which a caster who never sets out drops it (`LUNGE_SETTLE_SECONDS`). */
  scheduledAt: number;
}

interface Lunge {
  targetId: string | undefined;
  heading: Heading;
  /** Where the leap lands, from the bodies drawn as its `ability` frame came. */
  landing: Point;
  /** When the chop started, from which `LUNGE_DEADLINE_SECONDS` counts. */
  startedAt: number;
  impacted: boolean;
  leap: PredictedLeap | ViewedLeap;
  /** Where the leap ended, arrived or short, kept wherever the caster is drawn after, `undefined` until it does. */
  endedAt: Point | undefined;
  trail: THREE.Mesh;
  samples: { x: number; z: number; at: number }[];
  traveled: number;
  nextDust: number;
}

/**
 * A Shared Light cast, from its `ability` frame at `atMs` on the wall clock: the others it mends,
 * in the order their `mend` frames arrived, whom an orb runs on to from `recipientId` once the
 * first lands, which sets `landed`.
 */
interface SharedLight {
  atMs: number;
  recipientId: string;
  others: string[];
  landed: boolean;
}

/** A Moonstrike from its `ability` frame at `atMs`: its blows land as its crescent passes, at `landsAt` on the effects' clock, the first that hits drawing its moonlight (`lit`). */
interface PendingMoonstrike {
  atMs: number;
  landsAt: number;
  struck: Set<string>;
  lit: boolean;
}

/**
 * The moonlight of a Moonblade's blow that landed, from its blow at `atMs`: the dreamers it mends, in
 * the order their `mend` frames arrived, at most `capacity`, to whom an orb flies once its motes are
 * drawn into the Moonstone, which sets `sent`.
 */
interface MoonlitBlow {
  kind: MoonlitKind;
  atMs: number;
  capacity: number;
  mended: string[];
  sent: boolean;
}

/** A boss's blow in flight. */
interface FlungBlowLook {
  attackerId: string;
  targetId: string;
  /** When it arrives, on the effects' clock. */
  arrivesAt: number;
  /** Set once its `blow` landed it: whether it hit. */
  ended: { hit: boolean } | undefined;
}

interface PendingCleave {
  atMs: number;
  heading: Heading;
  /** When its arc begins to sweep, on the effects' clock. */
  sweepStart: number;
  struck: Set<string>;
}

/** A look that pulses on its body while it holds: a renewal's light, a weakened nightmare's sinking sap, a veil's mist. */
interface Pulsing extends Timed {
  /** When its next pulse goes out, or `undefined` before its first, which goes out as it shows. */
  nextPulse: number | undefined;
}

/** A renewal's light, and the sound of its next pulse once booked, until that pulse goes out. */
interface Renewal extends Pulsing {
  booked: { at: number; voice: VoiceHandle | undefined } | undefined;
}

/**
 * A ward's shell: cracked by each blow it takes, and shattering once a blow spends it. It takes
 * blows from `heldFrom`, when it is put on, and its shell forms from `startsAt`, which is later
 * for a ward put on over one still flying apart.
 */
interface Ward extends Timed {
  heldFrom: number;
  shell: THREE.Mesh | undefined;
  cracks: number;
  crackAt: number;
  /** Spent by a blow still on its way, which shatters it as it lands. */
  spent: boolean;
  /**
   * The blows on their way that land before the one that spent it, which it still takes: the
   * server lands a step's blows in order, so the last on its way when it ends the ward spent it.
   */
  takesFirst: number;
  shatterAt: number | undefined;
  /** The ward used up, spent or shattering, that this one was put on over, whose shell flies apart before this one's forms. */
  replaces: Ward | undefined;
}

/** A binding's runes round the bound body's feet and the tethers from them to it. */
interface Binding extends Timed {
  runes: THREE.Mesh | undefined;
  tethers: THREE.Mesh | undefined;
}

/** Shield Wall on a dreamer it covers: its panes, the beat they brighten on, and the last blow they took. */
interface Wall extends Timed {
  panes: THREE.Mesh | undefined;
  /** When the beat every dreamer the same cast covers brightens on was first counted, on the effects' clock. */
  beatFrom: number;
  /** When a blow last landed on the dreamer, and the way from them to whoever struck it, in radians as a heading turns. */
  hitAt: number;
  hitFrom: number;
}

/** Creeping Dark on a nightmare: it ticks each second from its landing, and the band sweeps up it from each tick. */
interface Dark extends Pulsing {
  tickAt: number;
}

/* How each kind of timed look starts from its time alone, one for a cast and an `effects` frame alike. */
const startBrace = (timed: Timed): Brace => ({ ...timed, pulseAt: Number.NEGATIVE_INFINITY });
const startMark = (timed: Timed): ChallengeMark => ({ ...timed, sprite: undefined, nextPulse: undefined });
const startPulsing = (timed: Timed): Pulsing => ({ ...timed, nextPulse: undefined });
const startRenewal = (timed: Timed): Renewal => ({ ...startPulsing(timed), booked: undefined });
const startCalm = (timed: Timed): Timed => ({ ...timed });
const startWard = (timed: Timed): Ward => ({
  ...timed,
  heldFrom: timed.startsAt,
  shell: undefined,
  cracks: 0,
  crackAt: Number.NEGATIVE_INFINITY,
  spent: false,
  takesFirst: 0,
  shatterAt: undefined,
  replaces: undefined,
});
const startBinding = (timed: Timed): Binding => ({ ...timed, runes: undefined, tethers: undefined });
const startBodyLook = (timed: Timed): BodyLook => ({ ...timed, extra: undefined });
const startWall = (timed: Timed): Wall => ({ ...timed, panes: undefined, beatFrom: timed.startsAt, hitAt: Number.NEGATIVE_INFINITY, hitFrom: 0 });
const startDark = (timed: Timed): Dark => ({ ...timed, nextPulse: undefined, tickAt: Number.NEGATIVE_INFINITY });

/** Whether an effect the server holds was just laid, its seconds about its kind's whole, rather than told of under way to a viewer coming into view. */
function freshlyLaid(effectId: EffectId, held: { seconds?: number } | undefined): boolean {
  return held?.seconds !== undefined && held.seconds >= effectSeconds(effectId, 1) - FRESH_EFFECT_SLACK_SECONDS;
}

/**
 * A channel's look: a beam from its user to whom it lands on, unless that is the user, light
 * gathering round the recipient, and a ring drawing in under the user. It holds until the channel
 * lands or breaks, which sets `endedAt`, or past `until` when neither arrives.
 */
interface ChannelLook {
  abilityId: AbilityId;
  until: number;
  endedAt: number | undefined;
  cast: VoiceHandle | undefined;
}

/** A Pool of Light lying: its edge's ring, which it lies as long as, and its swell's while it has one. */
interface PoolLook {
  edge: THREE.Mesh;
  swell: THREE.Mesh | undefined;
}

/**
 * A telegraph's area where it was telegraphed, laid along `heading`, filling from `startsAtMs` to
 * `untilMs`, when it strikes, its whole warning however late it was told of. Those are wall time, not
 * the effects' clock, which runs slower than the server's below ten frames a second, so the area
 * fills by the server's deadline whatever the frame rate. A bud's fills from `fillsFromMs`, as it
 * lands, and ends as its outcome comes, with no strike. A line its caster runs down stays until the run
 * ends, and so do the lanes a wave rolls up.
 */
interface TelegraphLook {
  casterId: string;
  kind: TelegraphKind;
  /** Its kind's area as it lies here, a line as long as it runs (`laidArea`). */
  area: TelegraphArea;
  /** The lanes of a beach it strikes. */
  lanes: readonly number[];
  /** Set on a line once its caster runs it, and on a wave once it rolls: when that ends, whom it has shown caught, and how far it had come as last drawn, its caster's middle down the line or the wave's front down the beach. */
  run: { endsAtMs: number; met: Set<string>; front: number } | undefined;
  x: number;
  z: number;
  heading: Heading;
  startsAtMs: number;
  untilMs: number;
  /** Whether it was first told of with nothing left of its warning, its strike under way. */
  underWay: boolean;
  fillsFromMs: number;
  mesh: THREE.Mesh | undefined;
  /** A deadly move's look round its area. */
  deadly: DeadlyLook | undefined;
  /** Whether it struck, which its deadly look plays out. */
  struck: boolean;
  /** The caster's cast, cut to end as the area strikes. */
  cast: VoiceHandle | undefined;
  /** Whether its strike may sound: whether, as it was last told of, a sound could start and some of its warning was left, until the tab hides. */
  audible: boolean;
}

/**
 * A bud flung at its point: thrown from its boss's hand at `releaseAtMs`, landing at `landsAtMs`, and
 * filling at `fillsAtMs`, all wall time as its area's are. Its model grows through its `Idle` toward
 * the fill, then opens or bursts as its outcome says, and goes. The first of a flight, the one whose
 * warning is its kind's own, swells to its fill.
 */
interface BudLook {
  casterId: string;
  x: number;
  z: number;
  heading: Heading;
  releaseAtMs: number;
  landsAtMs: number;
  fillsAtMs: number;
  first: boolean;
  holder: THREE.Object3D | undefined;
  outcome: { kind: BudOutcome; atMs: number } | undefined;
  swelled: boolean;
  swell: VoiceHandle | undefined;
}

/** The model a bud's holder carries, with its own mixer and the clips it plays. */
interface BudBody {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  clip: (name: string) => THREE.AnimationClip | undefined;
}

/**
 * A spent boss's slump, on the effects' clock: down from `entersAt`, held from `holdsAt`, and back up
 * from `recoversAt`, the length of its way up before the effect ends or as the next move takes over. The
 * effect's 1.5 times the harm runs on to `until`, which a move ending the pose leaves as it was.
 */
interface Slump {
  /** What it goes down by: its own way down, `from` seconds into the clip, or the crash into rock it follows. */
  way: { oneShot: 'spentEnter' | 'crash'; from: number };
  entersAt: number;
  holdsAt: number;
  recoversAt: number;
  until: number;
  stage: 'waiting' | 'entering' | 'holding' | 'recovering' | 'over';
  /** Whether its boss's slump sounds as it starts: one just laid, not one told of under way. */
  sounds: boolean;
}

/** A fight state drawn on its holder's body, with what it draws besides the sheen and the outline: Royal Jelly's motes, a stacked look's glow, or Overgrown's sprigs. */
interface BodyLook extends Timed {
  extra: THREE.Object3D | undefined;
}

interface Stacked extends BodyLook {
  kind: StackKind;
  /** The stacks of its kind the body holds, by their number from 1. */
  stacks: Set<number>;
}

interface Hunger extends Timed {
  /** Whether it was just laid, so its flicker shows; one told of under way shows none. */
  flickers: boolean;
}

/** The looks of one kind held on bodies, by the body's id. */
interface HeldLooks {
  readonly looks: ReadonlyMap<string, unknown>;
  /** Drops the look held on `entityId`, stopping what it draws and sounds with. */
  drop(entityId: string): void;
}

function heldLooks<T>(looks: Map<string, T>, release?: (look: T) => void): HeldLooks {
  return {
    looks,
    drop: (entityId) => {
      const look = looks.get(entityId);
      if (look !== undefined) release?.(look);
      looks.delete(entityId);
    },
  };
}

/**
 * A raise's ring as its last snapshot states it, from `anchoredAtMs`, when it arrived. That is wall
 * time, as a telegraph's is, so the ring keeps the raise's pace whatever the frame rate.
 */
interface RaiseRing extends RaiseProgress {
  mesh: THREE.Mesh | undefined;
  anchoredAtMs: number;
  /** The Healers' cast, and when it was last asked for. */
  cast: VoiceHandle | undefined;
  castAtMs: number;
}

export class CombatEffects {
  readonly root = new THREE.Group();

  private readonly host: CombatEffectsHost;
  /** The screen-aligned facing every overlay quad takes, which the floating text faces the camera by. */
  private readonly orientation: THREE.Quaternion;
  private reducedMotion: boolean;
  /**
   * The clock every effect but a raise's ring and a telegraph's area runs on, in seconds: each
   * tick moves it on by the frame's time, as the clips are moved on, and the tick after a stall also
   * by the time the stall lasted. Those two run on wall time, since a slow frame holds this back.
   */
  private clock = 0;
  /** Work waiting on the effects' clock, and the body a blow among it lands on as a hit. */
  private scheduled: { at: number; run: () => void; hits: string | undefined; audible: boolean }[] = [];
  /** Whether the work running now may sound. Work a frame asks for may, queued and animated work only as `after` and `animate` recorded it, and the ticks' own work only while the tab is not stalled. */
  private sounding = true;
  /** The wall time of the last tick, or of construction before the first. */
  private lastTickMs: number;
  private readonly running = new Map<THREE.Object3D, Running>();
  private readonly pools: EffectPool<THREE.Object3D>[] = [];
  private readonly arcs: Record<ArcKind, EffectPool<THREE.Mesh>>;
  /** A Twinblade's swing trails, each laid along the blade it follows as it is taken. */
  private readonly bladeTrails: EffectPool<THREE.Mesh>;
  private readonly crescents: EffectPool<THREE.Mesh>;
  private readonly rings: EffectPool<THREE.Mesh>;
  /** A Pool of Light's rings, apart from `rings`, whose oldest a passing ring takes again: these last as long as their pool, and an edge outranks a swell. */
  private readonly poolRings: EffectPool<THREE.Mesh>;
  private readonly sparks: EffectPool<THREE.Mesh>;
  private readonly trails: EffectPool<THREE.Mesh>;
  private readonly marks: EffectPool<THREE.Sprite>;
  private readonly motes: EffectPool<THREE.Mesh>;
  private readonly streams: EffectPool<THREE.Mesh>;
  private readonly beams: EffectPool<THREE.Mesh>;
  private readonly raiseRingMeshes: EffectPool<THREE.Mesh>;
  private readonly combatTexts: EffectPool<CombatTextMesh>;
  /** How many lines of the floating text have risen, which orders the newer over the older. */
  private combatTextsShown = 0;
  /** What the latest `mend` of each dreamer said, shown as its light lands on them, an orb's included. */
  private readonly mendTexts = new Map<string, CombatText>();
  /** The screen's right and up in the world, along which a line of the floating text moves. */
  private readonly screenRight: THREE.Vector3;
  private readonly screenUp: THREE.Vector3;
  private readonly textOffset = new THREE.Vector2();
  private readonly textOrigin = new THREE.Vector3();
  private readonly shells: EffectPool<THREE.Mesh>;
  private readonly bolts: EffectPool<THREE.Mesh>;
  private readonly flungMeshes: Record<FlungKind, EffectPool<FlungMesh>>;
  private readonly orbs: EffectPool<THREE.Mesh>;
  /** The Moonstone's glints and flares and the motes drawn into it: orbs too, which carry no mend. */
  private readonly moonGlows: EffectPool<THREE.Mesh>;
  private readonly cracks: EffectPool<THREE.Mesh>;
  private readonly runes: EffectPool<THREE.Mesh>;
  private readonly tethers: EffectPool<THREE.Mesh>;
  private readonly domes: EffectPool<THREE.Mesh>;
  private readonly telegraphMeshes: EffectPool<THREE.Mesh>;
  /** The corners of the floor the areas and the rings keep to, its least x and z and then its greatest. */
  private readonly floor: THREE.IUniform<THREE.Vector4> = { value: EVERYWHERE.clone() };
  private readonly budHolders: EffectPool<THREE.Group>;
  private readonly jellyMotes: EffectPool<THREE.Group>;
  private readonly deadlyLooks: Record<DeadlyKind, EffectPool<DeadlyLook>>;
  private readonly glows: EffectPool<THREE.Mesh>;
  private readonly sprigSets: EffectPool<THREE.Group>;
  private readonly wallPanes: EffectPool<THREE.Mesh>;
  private readonly flakes: EffectPool<THREE.Mesh>;
  /** The items of the pools above that a look wears, which no other look takes until it lets them go. */
  private readonly worn = new Set<THREE.Object3D>();
  /** The model each bud holder carries, put in the first time it is worn. */
  private readonly budBodies = new WeakMap<THREE.Object3D, BudBody>();
  private readonly jolts = new Map<string, Jolt>();
  private readonly hulls = new Map<string, Hulls>();
  /**
   * The materials of hulls dropped, kept for the next: a disposed material releases its program,
   * which the next flash or brace would compile again.
   */
  private readonly spareHullMaterials: Pick<Hulls, 'flashMaterial' | 'outlineMaterial' | 'thickness'>[] = [];
  private readonly spareInks: Ink[] = [];
  private readonly braces = new Map<string, Brace>();
  private readonly walls = new Map<string, Wall>();
  private readonly challenged = new Map<string, ChallengeMark>();
  private readonly lunges = new Map<string, Lunge>();
  private readonly chopWaits = new Set<ChopWait>();
  private readonly cleaves = new Map<string, PendingCleave>();
  /** The blows bosses flung that have not landed, in the order they were flung. */
  private flung: FlungBlowLook[] = [];
  private readonly moonstrikes = new Map<string, PendingMoonstrike>();
  /** Each Moonblade's last blow that landed, by their id, until the `mend` frames of whom it mends have arrived, at the next tick at most. */
  private readonly moonlitBlows = new Map<string, MoonlitBlow>();
  /** When each dreamer last called their Shade, on the wall clock, by their id, until its `entity` arrives. */
  private readonly shadeCalls = new Map<string, number>();
  /** Each Healer's last Shared Light, by their id, until the `mend` frames of the others it mends have arrived. */
  private readonly sharedLights = new Map<string, SharedLight>();
  private readonly renewals = new Map<string, Renewal>();
  private readonly calms = new Map<string, Timed>();
  private readonly channels = new Map<string, ChannelLook>();
  private readonly raises = new Map<string, RaiseRing>();
  private readonly wards = new Map<string, Ward>();
  private readonly weakens = new Map<string, Pulsing>();
  private readonly darks = new Map<string, Dark>();
  private readonly binds = new Map<string, Binding>();
  private readonly colds = new Map<string, BodyLook>();
  private readonly veils = new Map<string, Pulsing>();
  /** The areas telegraphed and not yet struck, by the telegraph's id. */
  private readonly telegraphs = new Map<string, TelegraphLook>();
  /** The buds flung and not yet gone, by their telegraph's id. */
  private readonly buds = new Map<string, BudLook>();
  /** The Pools of Light lying, by id, each while its edge's ring runs, with the rings it is drawn in. */
  private readonly poolsOfLight = new Map<string, PoolLook>();
  private readonly slumps = new Map<string, Slump>();
  /** When each boss's whole flight of buds last opened, on the effects' clock, whose sound stands for its slump's. */
  private readonly fullBlooms = new Map<string, number>();
  /** The pull that last burst out, whose water still runs down the beach. */
  private pulled: { look: TelegraphLook; burstAtMs: number } | undefined;
  /** When each boss's wave last ran out, on the effects' clock. */
  private readonly waved = new Map<string, number>();
  /** When each boss last crashed into rock, on the effects' clock, and when each last roared, which its slump waits out. */
  private readonly crashes = new Map<string, number>();
  private readonly roars = new Map<string, number>();
  private readonly jellies = new Map<string, BodyLook>();
  private readonly hungers = new Map<string, Hunger>();
  private readonly stacked = new Map<string, Stacked>();
  private readonly overgrowns = new Map<string, BodyLook>();
  /** The bodies a fight state's sheen is drawn over now, whose flash goes clear once none is. */
  private readonly tinted = new Set<string>();
  /** How each effect's look is held to what the server says of it, so an effect with no look is a choice made here. */
  private readonly effectLooks: Record<EffectId, (entityId: string, held: { seconds?: number } | undefined, stalledFor: number) => void> = {
    braced: (entityId, held, stalledFor) => this.timeLook(this.braces, entityId, held, stalledFor, startBrace),
    challenged: (entityId, held, stalledFor) => this.timeLook(this.challenged, entityId, held, stalledFor, startMark),
    // Rally's cheer is its look, played from its `ability` frame.
    rallied: () => {},
    renewing: (entityId, held, stalledFor) => this.timeLook(this.renewals, entityId, held, stalledFor, startRenewal),
    calmed: (entityId, held, stalledFor) => this.timeLook(this.calms, entityId, held, stalledFor, startCalm),
    warded: (entityId, held, stalledFor) => this.holdWard(entityId, held, stalledFor),
    weakened: (entityId, held, stalledFor) => this.timeLook(this.weakens, entityId, held, stalledFor, startPulsing),
    bound: (entityId, held, stalledFor) => this.timeLook(this.binds, entityId, held, stalledFor, startBinding),
    veiled: (entityId, held, stalledFor) => this.timeLook(this.veils, entityId, held, stalledFor, startPulsing),
    // An elite's trait shows as its aura, which every viewer sees, not only those told of its effects.
    stony: () => {},
    shielded: () => {},
    spent: (entityId, held, stalledFor) => this.holdSpent(entityId, held, stalledFor),
    hungry: (entityId, held, stalledFor) =>
      this.timeLook(this.hungers, entityId, held, stalledFor, (timed) => ({ ...timed, flickers: freshlyLaid('hungry', held) })),
    'gorged-1': (entityId, held) => this.holdStack(entityId, 'gorged', 1, held),
    'gorged-2': (entityId, held) => this.holdStack(entityId, 'gorged', 2, held),
    'gorged-3': (entityId, held) => this.holdStack(entityId, 'gorged', 3, held),
    'gorged-4': (entityId, held) => this.holdStack(entityId, 'gorged', 4, held),
    'blood-1': (entityId, held) => this.holdStack(entityId, 'blood', 1, held),
    'blood-2': (entityId, held) => this.holdStack(entityId, 'blood', 2, held),
    'blood-3': (entityId, held) => this.holdStack(entityId, 'blood', 3, held),
    'blood-4': (entityId, held) => this.holdStack(entityId, 'blood', 4, held),
    overgrown: (entityId, held, stalledFor) => this.timeLook(this.overgrowns, entityId, held, stalledFor, startBodyLook),
    'royal-jelly': (entityId, held, stalledFor) => this.holdJelly(entityId, held, stalledFor),
    'shield-walled': (entityId, held, stalledFor) => this.timeLook(this.walls, entityId, held, stalledFor, startWall),
    'creeping-dark': (entityId, held, stalledFor) => this.timeLook(this.darks, entityId, held, stalledFor, startDark),
    'cold-grasp': (entityId, held, stalledFor) => this.holdColdGrasp(entityId, held, stalledFor),
    // Flurry shows in the swings it quickens, and the effect row shows the rest.
    flurrying: () => {},
    'borrowed-time': () => {},
    stumbling: () => {},
    overflow: () => {},
  };
  private shakeAmplitude = 0;
  private shakeDecay = SHAKE_DECAY_SECONDS;
  /** A raise's ring and the Healers' cast, dropped as the raise ends (`raising`) and with every other look. */
  private readonly raiseLooks = heldLooks(this.raises, (ring) => {
    if (ring.mesh !== undefined) this.stop(ring.mesh);
    ring.cast?.stop();
  });
  /** Every look held on a body by its id, each with what it draws with: `busyWith` reads them, and `forget` and `clear` drop them. */
  private readonly bodyLooks: readonly HeldLooks[] = [
    heldLooks(this.braces),
    heldLooks(this.walls, ({ panes }) => {
      if (panes !== undefined) this.release(panes);
    }),
    heldLooks(this.challenged, (mark) => {
      if (mark.sprite !== undefined) this.stop(mark.sprite);
    }),
    heldLooks(this.lunges, (lunge) => this.stop(lunge.trail)),
    heldLooks(this.cleaves),
    heldLooks(this.moonstrikes),
    heldLooks(this.moonlitBlows),
    heldLooks(this.shadeCalls),
    heldLooks(this.sharedLights),
    heldLooks(this.renewals, (renewal) => renewal.booked?.voice?.stop()),
    heldLooks(this.calms),
    heldLooks(this.channels, (channel) => channel.cast?.stop()),
    this.raiseLooks,
    heldLooks(this.wards, (ward) => this.stopShells(ward)),
    heldLooks(this.weakens),
    heldLooks(this.darks),
    heldLooks(this.binds, (binding) => {
      for (const mesh of [binding.runes, binding.tethers]) if (mesh !== undefined) this.stop(mesh);
    }),
    heldLooks(this.veils),
    heldLooks(this.slumps),
    heldLooks(this.hungers),
    ...[this.jellies, this.stacked, this.overgrowns, this.colds].map((looks) =>
      heldLooks<BodyLook>(looks, ({ extra }) => {
        if (extra !== undefined) this.release(extra);
      }),
    ),
  ];

  constructor(host: CombatEffectsHost, orientation: THREE.Quaternion, reducedMotion: boolean) {
    this.host = host;
    this.orientation = orientation;
    this.reducedMotion = reducedMotion;
    this.lastTickMs = host.now();
    this.root.name = COMBAT_EFFECTS_NAME;
    this.arcs = {
      swing: this.pool(() => arcMesh('swing'), EFFECT_POOL_SIZES.swingArcs),
      cleave: this.pool(() => arcMesh('cleave'), EFFECT_POOL_SIZES.cleaveArcs),
    };
    this.bladeTrails = this.pool(() => bandMesh(bladeTrailGeometry()), EFFECT_POOL_SIZES.bladeTrails);
    this.crescents = this.pool(crescentMesh, EFFECT_POOL_SIZES.crescents);
    this.rings = this.pool(() => keptToFloor(ringMesh(), this.floor), EFFECT_POOL_SIZES.rings);
    this.poolRings = this.pool(ringMesh, EFFECT_POOL_SIZES.poolRings);
    this.sparks = this.pool(sparkMesh, EFFECT_POOL_SIZES.sparks);
    this.trails = this.pool(trailMesh, EFFECT_POOL_SIZES.trails);
    this.marks = this.pool(markSprite, EFFECT_POOL_SIZES.marks);
    this.motes = this.pool(moteMesh, EFFECT_POOL_SIZES.motes);
    this.streams = this.pool(moteMesh, EFFECT_POOL_SIZES.streams);
    this.beams = this.pool(beamMesh, EFFECT_POOL_SIZES.beams);
    this.raiseRingMeshes = this.pool(ringMesh, EFFECT_POOL_SIZES.raiseRings);
    this.combatTexts = this.pool(combatTextMeshes(orientation), EFFECT_POOL_SIZES.combatText);
    this.screenRight = new THREE.Vector3(1, 0, 0).applyQuaternion(orientation);
    this.screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation);
    this.shells = this.pool(shellMesh, EFFECT_POOL_SIZES.shells);
    this.bolts = this.pool(boltMesh, EFFECT_POOL_SIZES.bolts);
    this.flungMeshes = {
      ver: this.pool(() => new FlungMesh('ver'), EFFECT_POOL_SIZES.flung),
      aestas: this.pool(() => new FlungMesh('aestas'), EFFECT_POOL_SIZES.flung),
    };
    this.orbs = this.pool(orbMesh, EFFECT_POOL_SIZES.orbs);
    this.moonGlows = this.pool(orbMesh, EFFECT_POOL_SIZES.moonGlows);
    this.cracks = this.pool(crackMesh, EFFECT_POOL_SIZES.cracks);
    this.runes = this.pool(ringMesh, EFFECT_POOL_SIZES.runes);
    this.tethers = this.pool(tetherMesh, EFFECT_POOL_SIZES.tethers);
    this.domes = this.pool(domeMesh, EFFECT_POOL_SIZES.domes);
    this.telegraphMeshes = this.pool(() => keptToFloor(telegraphMesh(), this.floor), EFFECT_POOL_SIZES.telegraphs);
    this.budHolders = this.pool(() => new THREE.Group(), EFFECT_POOL_SIZES.buds);
    this.jellyMotes = this.pool(() => moteGroup(this.orientation), EFFECT_POOL_SIZES.jellyMotes);
    this.glows = this.pool(() => glowMesh(this.orientation, STACKED.gorged.glow.color), EFFECT_POOL_SIZES.glows);
    this.deadlyLooks = {
      noon: this.pool<DeadlyLook>(() => new NoonLook(), EFFECT_POOL_SIZES.noons),
      bloom: this.pool<DeadlyLook>(() => new BloomLook(), EFFECT_POOL_SIZES.blooms),
      wail: this.pool<DeadlyLook>(() => new WailLook(this.floor), EFFECT_POOL_SIZES.wails),
    };
    this.sprigSets = this.pool(sprigSet, EFFECT_POOL_SIZES.sprigs);
    this.wallPanes = this.pool(wallPanesMesh, EFFECT_POOL_SIZES.wallPanes);
    this.flakes = this.pool(moteMesh, EFFECT_POOL_SIZES.flakes);
  }

  /**
   * Holds the effects still or lets them move from now on. The scene fixes reduced motion as it is
   * made, so nothing in the game calls this, and only a test changes it mid-play. Each look reads it
   * as it draws, so a rim stops beating and a mote rises no more from the next frame, and turning
   * motion off also ends the shake, the hit-pauses, and the staggers and lifts under way, which would
   * otherwise play on.
   */
  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (!reduced) return;
    this.shakeAmplitude = 0;
    for (const [id, jolt] of this.jolts) {
      Object.assign(jolt, { frozenUntil: Number.NEGATIVE_INFINITY, knock: undefined, lift: undefined });
      const body = this.host.body(id);
      if (body !== undefined) resetJolt(body.jolt);
    }
  }

  private pool<T extends THREE.Object3D>(make: () => T, size: number): EffectPool<T> {
    const pool = new EffectPool(() => {
      const item = make();
      item.visible = false;
      item.frustumCulled = false;
      this.root.add(item);
      return item;
    }, size);
    this.pools.push(pool);
    return pool;
  }

  /**
   * Compiles the program of every kind the effects draw, in `scene`'s light, so none compiles on its
   * first use mid-fight: a first item of each pool, and a flash, an outline, and an ink over a rigid
   * and a skinned mesh, whose materials the first bodies' hulls then take. Those meshes carry
   * positions and normals, as a body's do, since the program reads both.
   */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    for (const pool of this.pools) pool.take();
    const materials = { flashMaterial: flashMaterialFor(), ...outlineFor() };
    const ink = inkFor();
    const geometry = new THREE.PlaneGeometry();
    const hulls = [new THREE.Mesh(geometry), skinnedMesh(geometry)].flatMap((source) => [
      this.hull(source, materials.flashMaterial, 6),
      this.hull(source, materials.outlineMaterial, 3),
      this.hull(source, ink.material, 5),
    ]);
    await renderer.compileAsync(this.root, camera, scene);
    for (const hull of hulls) hull.removeFromParent();
    this.spareHullMaterials.push(materials);
    this.spareInks.push(ink);
  }

  /**
   * One swing or strike. A Cleave's blows land as its sweep passes each body, and a Moonstrike's as
   * its crescent does, the first that hits drawing its moonlight (`moonlight`). Any other blow plays
   * the attacker's swing and lands when the clip's blade or fist does, and a dreamer's also draws its
   * arc. With no clip to time it by, it lands at once. As it lands, what the player's own copy says
   * landed (`told`), or how it missed, floats over the target (`blowText`), "Evade" where `evaded`.
   * A hit flinches only a body standing both as the blow comes and as it lands. One held in a pose as
   * it comes plays none, since the way up out of it, which has begun by the time the blow lands,
   * answers it. One that took a pose since plays none either, since the flinch would cut the pose the
   * server holds. A body holding a weapon in each hand, as a Twinblade does, swings by KayKit's
   * dual-wield chop. Its main hand's half and its off hand's (`hand` `offHand`) each land as its blade
   * does, the main hand's started part-way so it lands as soon after its blow as the off hand's
   * (`SWING_LANDS_IN`). Each draws its trail along where its blade passes in place of the arc. A hit
   * whose Moonlit Edge mends up to `edgeMends` dreamers draws the moonlight smaller as it lands.
   */
  blow(attackerId: string, targetId: string, hit: boolean, evaded: boolean, hand?: 'offHand', edgeMends = 0, told?: BlowTold): void {
    if (this.stalled(this.host.now())) return;
    const flung = this.takeFlung(attackerId, targetId);
    if (flung !== undefined) {
      this.landFlung(attackerId, targetId, hit, flung, blowText(attackerId, targetId, hit, evaded, told, this.host.playerId(), false));
      return;
    }
    const cleaveDelay = this.cleaveDelay(attackerId, targetId);
    const hits = hit ? targetId : undefined;
    const flinches = this.host.body(targetId)?.posture?.pose === undefined;
    if (cleaveDelay !== undefined) {
      const text = blowText(attackerId, targetId, hit, evaded, told, this.host.playerId(), true);
      this.after(cleaveDelay, () => this.land(attackerId, targetId, hit, text, CLEAVE_LANDING, flinches), hits);
      return;
    }
    const moonstrike = this.moonstrikeOf(attackerId, targetId);
    if (moonstrike !== undefined) {
      const landsIn = Math.max(0, moonstrike.landsAt - this.clock);
      const text = blowText(attackerId, targetId, hit, evaded, told, this.host.playerId(), true);
      this.after(landsIn, () => this.land(attackerId, targetId, hit, text, MOON_LANDING, flinches), hits);
      if (hit && !moonstrike.lit) {
        moonstrike.lit = true;
        this.moonlight(attackerId, targetId, 'strike', 1, landsIn);
      }
      return;
    }
    const attacker = this.host.body(attackerId);
    const swing = hand === 'offHand' ? 'offHandChop' : holdsTwoWeapons(attacker) ? 'mainHandChop' : 'swing';
    const clip = this.host.playOneShot(attackerId, swing, SWING_LANDS_IN[swing]);
    const strike = strikeDelay(clip, attacker?.characterModelId);
    const strikeIn = Math.min(strike, SWING_LANDS_IN[swing] ?? strike);
    this.emit({ kind: 'swing', entityId: attackerId, landsIn: strikeIn });
    const target = this.host.body(targetId);
    // A summon strikes as the nightmare whose body stands in for its own.
    const strikes = attacker !== undefined && (attacker.kind === 'monster' || attacker.kind === 'summon');
    const trail = clip === undefined ? undefined : BLADE_TRAILS[clip.name];
    if (attacker !== undefined && trail !== undefined && !strikes) {
      // A clip started part-way brings its blade, and so its trail, that much sooner.
      this.after(Math.max(0, trail.startsAt - (strike - strikeIn)), () => this.showBladeTrail(trail, attackerId));
    } else if (attacker !== undefined && target !== undefined && !strikes) {
      const heading = headingBetween(attacker, target);
      this.after(strikeIn - Math.min(strikeIn, ARC_SHAPES.swing.sweep * 0.7), () => this.showArc('swing', attackerId, heading));
    }
    const text = blowText(attackerId, targetId, hit, evaded, told, this.host.playerId(), false);
    this.after(strikeIn, () => this.land(attackerId, targetId, hit, text, strikes ? STRIKE_LANDING : SWING_LANDING, flinches), hits);
    if (hit && edgeMends > 0) this.moonlight(attackerId, targetId, 'edge', edgeMends, strikeIn);
  }

  /**
   * A boss flung its blow at the target: it swings as for a strike in reach, and what it flings leaves it as
   * the clip strikes (`launchFlung`), arriving `seconds` after the throw, as the server lands it. The `blow`
   * that then comes lands it (`landFlung`), and with none it goes as it arrives.
   */
  blowFlung(attackerId: string, targetId: string, seconds: number): void {
    if (this.stalled(this.host.now())) return;
    const strikeIn = Math.min(seconds, strikeDelay(this.host.playOneShot(attackerId, 'swing'), this.host.body(attackerId)?.characterModelId));
    const flung: FlungBlowLook = { attackerId, targetId, arrivesAt: this.clock + seconds, ended: undefined };
    this.flung.push(flung);
    this.emit({ kind: 'blowFlung', entityId: attackerId, landsIn: strikeIn });
    this.after(strikeIn, () => this.launchFlung(flung, Math.max(1e-3, seconds - strikeIn)));
  }

  /** The oldest blow the attacker flung at the target that has not landed, which counts as landed from now on. Those whose end never came are dropped. */
  private takeFlung(attackerId: string, targetId: string): FlungBlowLook | undefined {
    this.flung = this.flung.filter(({ arrivesAt }) => this.clock < arrivesAt + FLUNG_WAIT_SECONDS);
    const flung = this.flung.find((blow) => blow.attackerId === attackerId && blow.targetId === targetId);
    this.flung = this.flung.filter((blow) => blow !== flung);
    return flung;
  }

  /** A flung blow lands as it is drawn arriving, at once where it has: it strikes, or flies on past whom it missed. */
  private landFlung(attackerId: string, targetId: string, hit: boolean, flung: FlungBlowLook, text: CombatText | undefined): void {
    const flinches = this.host.body(targetId)?.posture?.pose === undefined;
    const kind = this.host.body(attackerId)?.characterModelId;
    const landing = isFlungKind(kind) ? { ...FLUNG_LANDING, color: flungShape(kind).color } : FLUNG_LANDING;
    const land = (): void => {
      flung.ended = { hit };
      this.land(attackerId, targetId, hit, text, landing, flinches);
    };
    this.after(flung.arrivesAt - this.clock, land, hit ? targetId : undefined);
  }

  /**
   * What a boss flung flies from its bone to the target's chest in `flightSeconds`, near straight, following
   * them as they move. Struck home, only its streak runs on into the body. One that missed glances off to the
   * side, up and then to the ground, as it fades.
   */
  private launchFlung(flung: FlungBlowLook, flightSeconds: number): void {
    const attacker = this.host.body(flung.attackerId);
    const kind = attacker?.characterModelId;
    if (attacker === undefined || !isFlungKind(kind) || this.host.body(flung.targetId) === undefined) return;
    const from = boneAt(attacker, flungShape(kind).bone, new THREE.Vector3());
    const aim = new THREE.Vector3();
    const head = new THREE.Vector3();
    const tail = new THREE.Vector3();
    /** Where on its way it is at a share of it, past 1 beyond whom it missed. */
    const along = (share: number, meters: number, out: THREE.Vector3): THREE.Vector3 => {
      out.lerpVectors(from, aim, share);
      if (share <= 1) return out.setY(out.y + Math.sin(Math.PI * share) * BOLT_ARC_METERS);
      const past = ((share - 1) * meters) / FLUNG_PAST.meters;
      // To the side that lies away from the camera, so it is seen coming off the body rather than through it.
      const [x, z] = [aim.z - from.z, from.x - aim.x];
      const aside = ((x * TOWARD_CAMERA.x + z * TOWARD_CAMERA.z > 0 ? -1 : 1) * FLUNG_PAST.aside * past) / meters;
      out.x += x * aside;
      out.z += z * aside;
      return out.setY(aim.y + FLUNG_PAST.rises * Math.sin(Math.PI * past) - FLUNG_PAST.sinks * past * past);
    };
    const mesh = this.flungMeshes[kind].take();
    this.animate(mesh, (elapsed) => {
      const missed = flung.ended?.hit === false;
      const at = this.host.body(flung.targetId)?.node.position;
      if (at !== undefined && !missed) aim.set(at.x, at.y + CHEST_HEIGHT * 0.8, at.z);
      const meters = Math.max(from.distanceTo(aim), 1e-3);
      const end = missed ? 1 + FLUNG_PAST.meters / meters : 1;
      const flown = elapsed / flightSeconds;
      const share = Math.min(end, flown);
      const trailed = flown - FlungMesh.streakShare(meters);
      along(share, meters, head);
      along(clamp(trailed, 0, share), meters, tail);
      mesh.draw(head, tail, elapsed, {
        alpha: missed ? 1 - clamp((share - 1) / (end - 1), 0, 1) ** 2 : 1,
        struck: !missed && flown >= 1,
        still: this.reducedMotion,
      });
      return trailed < end;
    });
  }

  /**
   * How the player's own leap goes. Under way, the chop is paced to the meters it has left
   * (`followOwnLeap`). Ended, the chop plays on at its own pace, and the burst goes off where the
   * leap ended as it strikes.
   */
  ownLeap(leap: OwnLeap): void {
    const id = this.host.playerId();
    const lunge = id === undefined ? undefined : this.lunges.get(id);
    if (id === undefined || lunge === undefined || lunge.impacted || !lunge.leap.own || lunge.endedAt !== undefined) return;
    if (leap.kind === 'underWay') {
      lunge.leap.left = leap.left;
      return;
    }
    lunge.endedAt = leap.at;
    this.host.paceLunge(id, undefined);
  }

  /** The body took or left a pose or a seat, so a chop of its still waiting is too old to play. */
  reposed(entityId: string): void {
    for (const wait of this.chopWaits) if (wait.casterId === entityId) wait.skipped = true;
  }

  /**
   * An ability used: its user plays it, and it shows as it lands. A channel shows from its start, or
   * from when the player learns of it under way, until it lands or breaks. Its landing or its break
   * ends its look while stalled too, since that is the server's state, but only shows while drawing.
   * A Lunge's chop strikes as the leap this client draws ends. The player's own starts now, paced to
   * the predictor's leap (`ownLeap`). Anyone else's starts `LUNGE_VIEWER_DELAY_SECONDS` later, as
   * their drawn leap is about to set out, and is paced to it (`followDrawnLeap`). Another dreamer's
   * chop plays at its own pace for a Lunge from touch, which has ended where they stood as the frame
   * came, and for one whose target this client did not draw then, which knows no landing (`lunge`).
   * It waits in the effects' own queue, so a stall drops it and a hide silences it, and a pose the
   * caster takes meanwhile skips it, even one left again by then.
   */
  ability(casterId: string, abilityId: AbilityId, targetId: string | undefined, shown?: AbilityShown): void {
    const channel = shown !== undefined && 'phase' in shown ? shown : undefined;
    const evaded = shown !== undefined && 'evaded' in shown;
    const stalled = this.stalled(this.host.now());
    if (channel?.phase === 'done' || channel?.phase === 'broken') {
      this.endChannel(casterId, abilityId, targetId ?? casterId, channel.phase === 'done', !stalled);
      return;
    }
    if (stalled) return;
    if (channel !== undefined) {
      this.channel(casterId, abilityId, targetId ?? casterId, channel.seconds ?? 0);
      return;
    }
    if (abilityId === 'lunge') {
      const caster = this.host.body(casterId);
      if (caster === undefined) return;
      const landing = this.drawnLanding(caster, targetId);
      const from = { x: caster.node.position.x, z: caster.node.position.z };
      // The landing is known only with the target drawn, since with none in view it is the caster's own point.
      const seen = targetId !== undefined && this.host.body(targetId) !== undefined;
      if (casterId === this.host.playerId()) {
        this.chop(casterId, caster, targetId, landing, from, seen);
        return;
      }
      const wait: ChopWait = { casterId, skipped: false };
      this.chopWaits.add(wait);
      this.after(LUNGE_VIEWER_DELAY_SECONDS, () => {
        this.chopWaits.delete(wait);
        // A caster who left view and came back is another body. A pose taken meanwhile skips the chop
        // (`reposed`), even one left again, as the caster's own client cut the chop at the pose.
        if (this.host.body(casterId) === caster && !wait.skipped) this.chop(casterId, caster, targetId, landing, from, seen);
      });
      return;
    }
    const strikeIn = strikeDelay(this.host.playOneShot(casterId, abilityId), this.host.body(casterId)?.characterModelId);
    // A Call Shade sounds at the Shade as it arrives (`arrive`).
    if (abilityId !== 'call-shade') this.emit({ kind: 'ability', entityId: casterId, abilityId, landsIn: strikeIn });
    switch (abilityId) {
      case 'cleave':
        this.cleave(casterId, strikeIn);
        return;
      case 'challenge':
        this.challenge(casterId, strikeIn);
        return;
      case 'brace':
        this.brace(casterId, strikeIn);
        return;
      case 'rally':
        this.rally(casterId, strikeIn);
        return;
      case 'renewal':
        this.renewal(casterId, targetId ?? casterId, strikeIn);
        return;
      case 'radiance':
        this.radiance(casterId, strikeIn);
        return;
      case 'calm':
        this.calm(casterId, strikeIn);
        return;
      case 'ward':
        this.ward(casterId, targetId ?? casterId, strikeIn);
        return;
      case 'weaken':
        if (evaded) this.evadedCurse(casterId, targetId, strikeIn);
        else this.weaken(casterId, targetId, strikeIn);
        return;
      case 'bind':
        if (evaded) this.evadedCurse(casterId, targetId, strikeIn);
        else this.bind(casterId, targetId, strikeIn);
        return;
      case 'dream-bolt':
        this.dreamBolt(casterId, targetId, strikeIn, evaded);
        return;
      case 'veil':
        this.veil(casterId, strikeIn);
        return;
      case 'deep-mend':
        // A channel always comes with its phase.
        return;
      case 'shield-wall':
        this.shieldWall(casterId, strikeIn);
        return;
      case 'shared-light':
        this.sharedLight(casterId, targetId ?? casterId, strikeIn);
        return;
      case 'creeping-dark':
        if (evaded) this.evadedCurse(casterId, targetId, strikeIn, DARK.crest);
        else this.creepingDark(casterId, targetId, strikeIn);
        return;
      case 'call-shade':
        this.shadeCalls.set(casterId, this.host.now());
        return;
      case 'recall-shade':
        this.recallShade(casterId);
        return;
      case 'moonstrike':
        this.moonstrike(casterId, strikeIn);
        return;
      // Flurry shows in its clip and the swings it quickens.
      case 'flurry':
        return;
    }
  }

  /**
   * A mend lands on the body: the Moonstone's light swells from its feet and rises through it. One of
   * the others a Shared Light mends lands as that cast's orb runs on to it (`joinSharedLight`), and
   * one a Moonblade's blow mends as the orb it sends lands (`joinMoonlight`). What the Healer's and the
   * mended dreamer's own copy says it gave (`told`) floats over the body as its light lands.
   */
  mend(targetId: string, told?: MendTold): void {
    if (this.stalled(this.host.now())) return;
    const text = mendText(told);
    if (text === undefined) this.mendTexts.delete(targetId);
    else this.mendTexts.set(targetId, text);
    if (this.joinSharedLight(targetId) || this.joinMoonlight(targetId)) return;
    this.mended(targetId, 1);
  }

  /** The mend shows on the body as `strength` times a mend's light, with what it gave, and sounds. */
  private mended(targetId: string, strength: number): void {
    const target = this.host.body(targetId);
    if (target === undefined) return;
    this.showText(targetId, this.mendTexts.get(targetId));
    this.mendTexts.delete(targetId);
    this.emit({ kind: 'mend', entityId: targetId, landsIn: 0, fromStart: true });
    this.healLight(targetId, target.node.position, strength);
  }

  /**
   * Joins the mend of a dreamer to the Shared Light that mended them: the cast whose `ability` frame
   * came within `SHARED_LIGHT_MEND_WINDOW_MS`, since the server sends the others' `mend` frames
   * straight after it, whose first orb has yet to land, and whose recipient, another dreamer, stands
   * drawn within `SHARED_LIGHT_METERS` of them, the nearest such where two casts would take them.
   * Answers whether one took them.
   */
  private joinSharedLight(targetId: string): boolean {
    const mended = this.host.body(targetId);
    if (mended === undefined) return false;
    const now = this.host.now();
    let joined: SharedLight | undefined;
    let nearest = SHARED_LIGHT_METERS;
    for (const cast of this.sharedLights.values()) {
      const recipient = this.host.body(cast.recipientId);
      if (cast.landed || now - cast.atMs > SHARED_LIGHT_MEND_WINDOW_MS || recipient === undefined || cast.recipientId === targetId) continue;
      if (cast.others.includes(targetId)) continue;
      const meters = distance(recipient.node.position, mended.node.position);
      if (meters > nearest) continue;
      joined = cast;
      nearest = meters;
    }
    joined?.others.push(targetId);
    return joined !== undefined;
  }

  /**
   * Joins the mend of a dreamer to the blow of a Moonblade that mended them: one that landed in the
   * frames since the last tick, within `MOONLIT_MEND_WINDOW_MS`, since the server sends the `mend` of
   * whom a blow mends straight after it, whose moonlight has yet to be sent, that has mended fewer
   * than it may, none of them this dreamer, and whose Moonblade stands drawn within
   * `MOONLIT_JOIN_METERS` of them. Answers whether one took them.
   */
  private joinMoonlight(targetId: string): boolean {
    const mended = this.host.body(targetId);
    if (mended === undefined) return false;
    const now = this.host.now();
    for (const [casterId, blow] of this.moonlitBlows) {
      const caster = this.host.body(casterId);
      if (blow.sent || now - blow.atMs > MOONLIT_MEND_WINDOW_MS || caster === undefined) continue;
      if (blow.mended.length >= blow.capacity || blow.mended.includes(targetId)) continue;
      if (distance(caster.node.position, mended.node.position) > MOONLIT_JOIN_METERS) continue;
      blow.mended.push(targetId);
      return true;
    }
    return false;
  }

  /**
   * A dreamer risen a level: two rings of light run out along the ground from their feet as a column
   * of light rises through them. Under reduced motion nothing shows.
   */
  levelUp(entityId: string): void {
    if (this.reducedMotion || this.stalled(this.host.now())) return;
    const body = this.host.body(entityId);
    if (body === undefined) return;
    const { color, ringRadius, ringSeconds, secondRingDelay, columnRise, columnSeconds } = LEVEL_UP;
    for (const [delay, width] of [
      [0, 0.08],
      [secondRingDelay, 0.055],
    ] as const) {
      this.showRing(body.node.position, {
        max: ringRadius,
        seconds: delay + ringSeconds,
        width,
        color,
        follow: entityId,
        shape: (_, elapsed) => {
          const k = clamp((elapsed - delay) / ringSeconds, 0, 1);
          return { radius: ringRadius * (0.1 + 0.9 * easeOut(k)), alpha: elapsed < delay ? 0 : 1 - k };
        },
      });
    }
    this.showRing(body.node.position, {
      max: 0.4,
      seconds: columnSeconds,
      width: 0.05,
      color,
      follow: entityId,
      shape: (k) => ({ radius: 0.38 - 0.18 * k, rise: columnRise * easeOut(k), alpha: 0.9 * (1 - k) }),
    });
    this.showMotes(this.motes.take(), entityId, { spread: 0.35, rise: columnRise, life: columnSeconds / MOTE_LONGEST_LIFE, size: 0.07, stream: false, color });
  }

  /**
   * A raise under way on a fallen body, as its last snapshot states it, or `undefined` once it
   * ends: a gold ring round the body, drawn as far round as the raise has gone and running on by its
   * schedule (`raiseShownAt`) from when it arrived, as the bar counts it. It is the server's state,
   * so it is kept while stalled, and runs on wall time through the stall. Each snapshot keeps the
   * Healers' cast (`tickRaises`), which stops as the raise ends, and one `done` sounds the body rising.
   */
  raising(targetId: string, raise: RaiseProgress | undefined, outcome?: RaiseOutcome): void {
    const ring = this.raises.get(targetId);
    if (raise === undefined) {
      this.raiseLooks.drop(targetId);
      if (outcome === 'done' && !this.stalled(this.host.now())) this.emit({ kind: 'raised', entityId: targetId, landsIn: 0, fromStart: true });
      return;
    }
    this.raises.set(targetId, {
      ...raise,
      mesh: ring?.mesh,
      anchoredAtMs: this.host.now(),
      cast: ring?.cast,
      castAtMs: ring?.castAtMs ?? Number.NEGATIVE_INFINITY,
    });
  }

  /**
   * An area on the ground its caster strikes once its seconds have run, its kind's shape laid where
   * the frame puts it: faint to its rim at first, it fills over its whole warning, its rim beating,
   * and flashes as it strikes, unless the move shows its strike another way (`tickTelegraphs`). A circle fills
   * from its center out, a ring from its safe middle out, and a line from its caster's end along its heading.
   * One first told of part-way, to a dreamer who comes into view of it, shows as full as it is. It is the
   * server's state, so it is taken while stalled too, and runs on wall time through the stall. Unless the tab
   * has stalled or nothing is left of the warning, its caster plays the move so its release falls as the area
   * strikes (`castMove`), and its cast sounds over the move's own warning, from after a first cast's extra
   * second until the strike. The area sent again keeps that cast. It ends with its caster, driven off or gone.
   * A line its caster runs down is run from its strike on (`runDown`). A wave rolls up its lanes (`rollIn`),
   * and one that already `ran` for some seconds starts from where it is by now. A bud is flung instead (`bud`).
   */
  telegraph({ id, casterId, kind, x, z, heading, reach, lanes = [], seconds, totalSeconds, ran = 0 }: TelegraphMessage): void {
    const now = this.host.now();
    const stalled = this.stalled(now);
    const untilMs = now + (seconds - ran) * 1000;
    const startsAtMs = untilMs - totalSeconds * 1000;
    const held = this.telegraphs.get(id);
    const area = laidArea(kind, reach);
    const { rolls } = telegraphOf(kind);
    const look: TelegraphLook = {
      casterId,
      kind,
      area,
      lanes,
      run: held?.run ?? (rolls === undefined || ran === 0 ? undefined : waveRun(area, rolls, untilMs, waveFront(lanesDepth(area), rolls.metersPerSecond, ran))),
      x,
      z,
      heading,
      startsAtMs,
      untilMs,
      underWay: held?.underWay ?? seconds === 0,
      fillsFromMs: startsAtMs,
      mesh: held?.mesh,
      deadly: held?.deadly,
      struck: false,
      cast: held?.cast,
      audible: seconds > 0 && this.audibleNow(),
    };
    this.telegraphs.set(id, look);
    if (kind === 'bud') {
      look.fillsFromMs = this.bud(id, look, totalSeconds, held === undefined && !stalled);
      return;
    }
    look.cast ??=
      stalled || seconds === 0
        ? undefined
        : this.emit({ kind: 'telegraph', entityId: casterId, telegraph: kind, landsIn: seconds - TELEGRAPHS[kind].seconds, fromStart: true });
    look.cast?.cutIn(seconds);
    if (!stalled && seconds > 0) this.castMove(casterId, castOneShot(kind), seconds);
  }

  /**
   * A bud flung at its point. The first of a flight, whose warning is its kind's own, plays its boss's
   * fling, its cast sounding from the fling until the bud leaves the hand at the clip's release, where
   * the fling sounds. Every bud flies from the hand at that release to its point over
   * `BUD_FLIGHT_SECONDS`, and its area fills from its landing. Answers when it lands.
   */
  private bud(id: string, look: TelegraphLook, totalSeconds: number, fresh: boolean): number {
    const release = this.host.oneShotStrike?.(look.casterId, 'bud') ?? 0;
    const releaseAtMs = look.startsAtMs + release * 1000;
    const landsAtMs = releaseAtMs + BUD_FLIGHT_SECONDS * 1000;
    const first = Math.abs(totalSeconds - TELEGRAPHS.bud.seconds) < 1e-6;
    const bud = this.buds.get(id);
    if (bud !== undefined) bud.fillsAtMs = look.untilMs;
    else {
      const { casterId, x, z, heading, untilMs } = look;
      this.buds.set(id, {
        casterId,
        x,
        z,
        heading,
        releaseAtMs,
        landsAtMs,
        fillsAtMs: untilMs,
        first,
        holder: undefined,
        outcome: undefined,
        swelled: false,
        swell: undefined,
      });
    }
    const releaseIn = (releaseAtMs - this.host.now()) / 1000;
    if (fresh && first && releaseIn >= 0) {
      this.host.playOneShot(look.casterId, 'bud', releaseIn);
      this.emit({ kind: 'telegraph', entityId: look.casterId, telegraph: 'bud', landsIn: releaseIn - release, fromStart: true })?.cutIn(releaseIn);
      this.emit({ kind: 'strike', entityId: look.casterId, telegraph: 'bud', landsIn: releaseIn });
    }
    return landsAtMs;
  }

  /**
   * How a bud ended as it filled: opened by a dreamer standing in it, or burst untended. Its area ends
   * with no strike, and its model plays `Bloom`, holding the flower `BUD_BLOOM_HOLD_SECONDS`, or
   * `Burst` from its crack, which lands now, and goes as it ends. Each sounds now. In a stalled tab
   * the bud goes at once.
   */
  budOutcome(id: string, outcome: BudOutcome): void {
    const look = this.telegraphs.get(id);
    if (look?.mesh !== undefined) this.stop(look.mesh);
    this.telegraphs.delete(id);
    const bud = this.buds.get(id);
    if (bud === undefined) return;
    if (this.stalled(this.host.now())) {
      this.dropBud(id, bud);
      return;
    }
    bud.outcome = { kind: outcome, atMs: this.host.now() };
    const body = this.budBody(bud);
    if (body !== undefined) playBudClip(body, outcome === 'opened' ? 'Bloom' : 'Burst', outcome === 'opened' ? 0 : BUD_BURST_CRACK_SECONDS);
    this.emit({ kind: 'bud', entityId: id, bossId: bud.casterId, moment: outcome, landsIn: 0, fromStart: true });
  }

  /** Where a bud lies, which a sound at it is heard from, or `undefined` for none flung. */
  budPoint(id: string): Point | undefined {
    const bud = this.buds.get(id);
    return bud === undefined ? undefined : { x: bud.x, z: bud.z };
  }

  /**
   * Plays a boss's move, `oneShot`, so its clip's release falls `strikeIn` seconds from now: held back
   * while the warning runs longer than the clip's wind-up, as a first cast's extra second does, or
   * started part-way for a warning told of part-way. A slump the boss holds recovers first, the move
   * starting as the recovery ends, part-way where that is later than its own start. A boss not yet
   * slumping skips its slump.
   */
  private castMove(casterId: string, oneShot: OneShot, strikeIn: number): void {
    const strike = this.host.oneShotStrike?.(casterId, oneShot);
    if (strike === undefined) {
      this.host.playOneShot(casterId, oneShot, strikeIn);
      return;
    }
    let startIn = strikeIn - strike;
    const slump = this.slumps.get(casterId);
    if (slump?.stage === 'waiting') slump.stage = 'over';
    else if (slump?.stage === 'entering' || slump?.stage === 'holding') {
      const wayUp = this.slumpSeconds(casterId, 'spentRecover');
      const recoverIn = Math.max(0, startIn - wayUp);
      slump.recoversAt = Math.min(slump.recoversAt, this.clock + recoverIn);
      startIn = Math.max(startIn, recoverIn + wayUp);
    }
    const startsIn = Math.max(0, startIn);
    this.after(startsIn, () => this.host.playOneShot(casterId, oneShot, strikeIn - startsIn));
  }

  /** Whether the body plays one of a boss's own one-shots, a move, a call, or its slump, which a flinch, a feed, a waking, or a rousing leaves be. */
  private holdsMove(entityId: string): boolean {
    const oneShot = this.host.oneShotOf?.(entityId);
    return oneShot !== undefined && MOVE_ONE_SHOTS.has(oneShot);
  }

  /** Whether a spent boss slumps with its wings stilled, from a little into its way down until its way up, so a flier's wings fall silent. */
  wingsFolded(entityId: string): boolean {
    const slump = this.slumps.get(entityId);
    return slump !== undefined && ((slump.stage === 'entering' && this.clock >= slump.entersAt + SLUMP_WINGS_FOLD_SECONDS) || slump.stage === 'holding');
  }

  /**
   * A boss begins a call: it plays its call so the clip's release falls as its summons come, its cast
   * sounding from the call's start until then, where it calls. The Necromancer's minions arrive with
   * the call, at once.
   */
  call(bossId: string): void {
    if (this.stalled(this.host.now())) return;
    const strike = this.host.oneShotStrike?.(bossId, 'summon') ?? 0;
    this.castMove(bossId, 'summon', strike);
    this.emit({ kind: 'call', entityId: bossId, landsIn: strike });
  }

  /** A boss enters a phase: it cries out, and rouses unless a move or its slump holds it. */
  rouse(bossId: string): void {
    if (this.stalled(this.host.now())) return;
    this.emit({ kind: 'rouse', entityId: bossId, landsIn: 0, fromStart: true });
    if (!this.holdsMove(bossId)) this.host.playOneShot(bossId, 'rouse');
  }

  /** Every bud of a boss's flight opened: its Full Bloom sounds, in place of the slump's own sound, which the `spent` laid with it brings. */
  fullBloom(bossId: string): void {
    if (this.stalled(this.host.now())) return;
    this.fullBlooms.set(bossId, this.clock);
    this.emit({ kind: 'fullBloom', entityId: bossId, landsIn: 0, fromStart: true });
  }

  /**
   * A boss's charge ran into rock: its run ends, and it plays the crash, the rock answering with dust,
   * a ring, and a shake as the clip meets it, where the crash sounds. The `spent` laid with it holds it
   * down from there (`holdSpent`).
   */
  crash(bossId: string): void {
    this.endRun(bossId);
    if (this.stalled(this.host.now())) return;
    this.crashes.set(bossId, this.clock);
    this.host.playOneShot(bossId, 'crash');
    this.emit({ kind: 'crash', entityId: bossId, landsIn: CRASH_MEETS_SECONDS });
    this.after(CRASH_MEETS_SECONDS, () => {
      const boss = this.host.body(bossId);
      if (boss === undefined) return;
      const { frontMeters } = telegraphOf('charge').runs!;
      const meets = pointAhead(boss.node.position, boss.facing, frontMeters);
      const at = new THREE.Vector3(meets.x, boss.node.position.y, meets.z);
      const { ringMeters, ringSeconds, sparkScale, color, shakeMeters } = CRASH_LANDING;
      this.showSparks(at, headingOf(boss.facing + 180), sparkScale, { color });
      this.addShake(shakeMeters);
      if (this.reducedMotion) return;
      this.showRing(at, {
        max: ringMeters,
        seconds: ringSeconds,
        width: 0.16,
        color,
        shape: (k) => ({ radius: ringMeters * easeOut(k), alpha: 0.8 * (1 - k) }),
      });
    });
  }

  /** A rock lands along `toward` from its stump at `at`: dust bursts out along it and the ground shakes. */
  rockLands(at: THREE.Vector3, toward: Point): void {
    const { color, sparkScale, shakeMeters, ringMeters, ringSeconds } = ROCK_LANDING;
    this.addShake(shakeMeters);
    for (const meters of [0.4, 1.1, 1.8]) {
      const point = new THREE.Vector3(at.x + toward.x * meters, at.y, at.z + toward.z * meters);
      for (const side of [90, -90]) this.showSparks(point, headingOf(headingFromVector(toward.x, toward.z) + side), sparkScale, { color });
      this.showRing(point, {
        max: ringMeters,
        seconds: ringSeconds,
        width: 0.2,
        color,
        shape: (k) => ({ radius: ringMeters * easeOut(k), alpha: 0.55 * (1 - k) }),
      });
    }
  }

  /** Ends the run of the charge under way that the body runs, if any, its line with it. */
  private endRun(casterId: string): void {
    for (const [id, look] of this.telegraphs) {
      if (look.casterId !== casterId || telegraphOf(look.kind).runs === undefined) continue;
      if (look.mesh !== undefined) this.stop(look.mesh);
      look.cast?.stop();
      this.telegraphs.delete(id);
    }
  }

  /**
   * A summon feeds the boss: the boss plays its feed with the summon's, unless a move or its slump
   * holds it, and the feed sounds at the boss as the mandibles meet, `landsIn` from now.
   */
  feed(bossId: string, landsIn: number): void {
    if (this.stalled(this.host.now())) return;
    if (!this.holdsMove(bossId)) this.host.playOneShot(bossId, 'feed');
    this.emit({ kind: 'feed', entityId: bossId, landsIn });
  }

  /** A nightmare stirred, as it began a fight or set off after the leader of the pack that stirred it: it cries out, and a boss wakes. The Lantern Moth's `Wake` is its letting go of the arch it slept under, so its notice plays none. */
  notice(monsterId: string, boss: boolean): void {
    if (this.stalled(this.host.now())) return;
    this.emit({ kind: 'notice', entityId: monsterId, landsIn: 0, fromStart: true });
    if (boss && !this.holdsMove(monsterId)) this.host.playOneShot(monsterId, 'wake');
  }

  /** An egg breaks open by itself, heard where it lay. */
  hatch(eggId: string): void {
    if (this.stalled(this.host.now())) return;
    this.emit({ kind: 'hatch', entityId: eggId, landsIn: 0, fromStart: true });
  }

  /**
   * A minion rises from the ground at its boss's call: a ring of grave light swells from its feet as
   * motes rise round it. Under reduced motion the ring fades where it stands, and no mote rises.
   */
  summon(minionId: string): void {
    if (this.stalled(this.host.now())) return;
    this.riseIn(minionId, SUMMON_COLOR);
  }

  /**
   * A Shade comes into view: one its owner has just called (`shadeCalls`) plays its arrival, the call's
   * sound heard at it as its feet land, and as they land a ring of the dream's violet swells from them
   * as motes rise round it, as a minion rises in grave light. One that comes into view any other way
   * stands there as it is, and sounds nothing.
   */
  arrive(summonId: string): void {
    const now = this.host.now();
    const ownerId = this.host.body(summonId)?.ownerId;
    const calledAt = ownerId === undefined ? undefined : this.shadeCalls.get(ownerId);
    if (calledAt === undefined || now - calledAt > SHADE_ARRIVAL_WINDOW_MS || this.stalled(now)) return;
    this.shadeCalls.delete(ownerId!);
    const landsIn = strikeDelay(this.host.playOneShot(summonId, 'arrive'), this.host.body(summonId)?.characterModelId);
    this.emit({ kind: 'ability', entityId: summonId, abilityId: 'call-shade', landsIn });
    this.after(landsIn, () => this.riseIn(summonId, DREAM_COLOR));
  }

  /** A ring of `color` swells from the body's feet as motes rise round it. Under reduced motion the ring fades where it stands, and no mote rises. */
  private riseIn(entityId: string, color: number): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    this.showRing(body.node.position, {
      max: 1,
      seconds: SUMMON_SECONDS,
      width: 0.07,
      color,
      follow: entityId,
      shape: (k) => ({ radius: this.reducedMotion ? 0.6 : 0.2 + 0.55 * easeOut(k), alpha: 1 - k }),
    });
    if (!this.reducedMotion) {
      this.showMotes(this.motes.take(), entityId, { spread: 0.45, rise: 1.2, life: 0.6, size: 0.07, stream: false, color });
    }
  }

  /**
   * A Shade recalled to its owner: it plays its recall, and as it lifts off a ring of the dream's
   * violet closes in on its feet where it stood as motes rise off it, as a minion crumbles in grave
   * light.
   */
  private recallShade(ownerId: string): void {
    for (const [id, body] of this.host.bodies()) {
      if (body.kind !== 'summon' || body.ownerId !== ownerId) continue;
      const liftsIn = strikeDelay(this.host.playOneShot(id, 'recalled'), body.characterModelId);
      this.after(liftsIn, () => this.closeIn(id, DREAM_COLOR));
      return;
    }
  }

  /**
   * A nightmare crumbles, a summon as its boss's fight ends or a night pack's as the sun comes up:
   * a Skeleton's arrival run backwards, while the scene sinks the body.
   */
  crumble(minionId: string): void {
    if (this.stalled(this.host.now()) || this.host.body(minionId) === undefined) return;
    this.emit({ kind: 'crumble', entityId: minionId, landsIn: 0, fromStart: true });
    this.closeIn(minionId, SUMMON_COLOR);
  }

  /**
   * A ring of `color` closes in on the body's feet where it stands as motes rise off it. Under
   * reduced motion the ring fades where it stands, and no mote rises.
   */
  private closeIn(entityId: string, color: number): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    this.showRing(body.node.position, {
      max: 1,
      seconds: CRUMBLE_SECONDS,
      width: 0.07,
      color,
      shape: (k) => ({ radius: this.reducedMotion ? 0.6 : 0.75 - 0.55 * easeOut(k), alpha: 1 - k }),
    });
    if (!this.reducedMotion) {
      this.showMotes(this.motes.take(), entityId, { spread: 0.45, rise: 1.2, life: 0.8, size: 0.07, stream: false, color, from: 0.4 });
    }
  }

  /**
   * Every effect an entity holds, as the server last said, of every body in view. Each effect's look lasts as long as these say and ends when a frame leaves it
   * out, except that a ward a blow spent shatters as that blow lands (`holdWard`). It is taken while
   * stalled too, since it is the server's state rather than a moment, and the next frame that
   * changes it corrects it. Its seconds count from now, past the catch-up the next tick makes for
   * the stall so far.
   */
  hold(entityId: string, effects: readonly { effectId: EffectId; seconds?: number }[]): void {
    const now = this.host.now();
    const stalledFor = this.stalled(now) ? (now - this.lastTickMs) / 1000 : 0;
    for (const effectId of Object.keys(this.effectLooks) as EffectId[]) {
      this.effectLooks[effectId](
        entityId,
        effects.find((held) => held.effectId === effectId),
        stalledFor,
      );
    }
  }

  /**
   * A boss left spent slumps a frame after the strike, or once a roar has rung out on its body: down into
   * `SpentEnter`, held in `SpentHold`, and up through `SpentRecover`, ending as the effect does (`tickSlumps`).
   * Just laid, it sounds as it slumps. One a crash into rock left spent is already going down by its `Crash`,
   * whose sound stands for the slump's. One told of under way, to a viewer coming into view, is held at once,
   * silent. One the server ends sooner recovers now.
   */
  private holdSpent(entityId: string, held: { seconds?: number } | undefined, stalledFor: number): void {
    const slump = this.slumps.get(entityId);
    if (held === undefined) {
      if (slump === undefined) return;
      slump.until = Math.min(slump.until, this.clock + this.slumpSeconds(entityId, 'spentRecover'));
      slump.recoversAt = Math.min(slump.recoversAt, this.clock);
      return;
    }
    const until = this.heldUntil(held, stalledFor);
    const recoversAt = until - this.slumpSeconds(entityId, 'spentRecover');
    const fresh = freshlyLaid('spent', held);
    if (slump !== undefined && !(fresh && until > slump.until + FRESH_EFFECT_SLACK_SECONDS)) {
      slump.until = until;
      slump.recoversAt = Math.min(slump.recoversAt, recoversAt);
      return;
    }
    if (fresh && this.wavedJustNow(entityId)) this.waveBreaks(entityId);
    const crashedAt = this.crashes.get(entityId);
    const crashed = fresh && crashedAt !== undefined && this.clock - crashedAt <= CRASH_SPENT_WINDOW_SECONDS;
    const way: Slump['way'] = crashed ? { oneShot: 'crash', from: 0 } : { oneShot: 'spentEnter', from: this.wayDownFrom(entityId) };
    const wayDown = this.slumpSeconds(entityId, way.oneShot) - way.from;
    const ringsOut = Math.max(0, (this.roars.get(entityId) ?? Number.NEGATIVE_INFINITY) + ROAR_RINGS_SECONDS - this.clock);
    const entersAt = crashed ? crashedAt : fresh ? this.clock + stalledFor + Math.max(SLUMP_DELAY_SECONDS, ringsOut) : this.clock - wayDown;
    this.slumps.set(entityId, {
      way,
      entersAt,
      holdsAt: entersAt + wayDown,
      recoversAt,
      until,
      stage: crashed ? 'entering' : 'waiting',
      sounds: fresh,
    });
  }

  /** Whether the body's wave ran out just now, or is still drawn doing so, so a slump laid with it is the wave's breaking on it. */
  private wavedJustNow(entityId: string): boolean {
    if (this.clock - (this.waved.get(entityId) ?? Number.NEGATIVE_INFINITY) <= WAVE_BREAK_WINDOW_SECONDS) return true;
    return [...this.telegraphs.values()].some((look) => look.casterId === entityId && telegraphOf(look.kind).rolls !== undefined && look.run !== undefined);
  }

  /** How long a part of the body's slump takes: its clip's length, a slump's ease on a body without one. */
  private slumpSeconds(entityId: string, oneShot: 'spentEnter' | 'spentRecover' | 'crash'): number {
    return this.host.oneShotSeconds?.(entityId, oneShot) ?? SLUMP_EASE_SECONDS;
  }

  /**
   * How far into its clip the body's way down into a slump begins: past the knock of the rock on a body whose
   * `spentEnter` falls back to its `Crash`, told by the two running equally long.
   */
  private wayDownFrom(entityId: string): number {
    const [enter, crash] = [this.host.oneShotSeconds?.(entityId, 'spentEnter'), this.host.oneShotSeconds?.(entityId, 'crash')];
    return crash !== undefined && enter === crash ? CRASH_FALLS_SECONDS : 0;
  }

  /** The `gorged` or the `blood` stacks a boss holds, each until taken off, drawn as one look growing with the highest, which ends once none is held (`tickBodyLooks`). */
  private holdStack(entityId: string, kind: StackKind, stack: number, held: { seconds?: number } | undefined): void {
    const look = this.stacked.get(entityId);
    if (held === undefined) {
      if (look?.kind === kind) look.stacks.delete(stack);
      return;
    }
    if (look?.kind === kind && this.clock < look.until) look.stacks.add(stack);
    else this.stacked.set(entityId, { kind, startsAt: this.clock, until: Number.POSITIVE_INFINITY, extra: look?.extra, stacks: new Set([stack]) });
  }

  /** Royal Jelly on a dreamer, whose boon sounds at them as it is laid or laid again, not as a viewer comes into view of it. */
  private holdJelly(entityId: string, held: { seconds?: number } | undefined, stalledFor: number): void {
    const look = this.jellies.get(entityId);
    const renewed =
      held !== undefined &&
      freshlyLaid('royal-jelly', held) &&
      (look === undefined || this.heldUntil(held, stalledFor) > look.until + FRESH_EFFECT_SLACK_SECONDS);
    if (renewed && stalledFor === 0) this.emit({ kind: 'boon', effectId: 'royal-jelly', entityId, landsIn: 0, fromStart: true });
    this.timeLook(this.jellies, entityId, held, stalledFor, startBodyLook);
  }

  /**
   * Cold Grasp on a nightmare, whose shards burst off it as the bolt that lays it lands, or lays it
   * again, not as a viewer comes into view of it (`frostBurst`).
   */
  private holdColdGrasp(entityId: string, held: { seconds?: number } | undefined, stalledFor: number): void {
    const look = this.colds.get(entityId);
    const laid =
      held !== undefined &&
      freshlyLaid('cold-grasp', held) &&
      (look === undefined || this.heldUntil(held, stalledFor) > look.until + FRESH_EFFECT_SLACK_SECONDS);
    if (laid && stalledFor === 0) this.frostBurst(entityId);
    this.timeLook(this.colds, entityId, held, stalledFor, startBodyLook);
  }

  /**
   * A ward the server ends well before its time was spent by a blow, and its shell shatters as that
   * blow lands, or at once with none on its way to its holder. One that ran out fades. A ward used
   * up, spent or shattering, holds through every later frame until that ends it, and a ward the
   * frame names anew renews it at once (`renewWard`).
   */
  private holdWard(entityId: string, held: { seconds?: number } | undefined, stalledFor: number): void {
    const ward = this.wards.get(entityId);
    const usedUp = ward !== undefined && (ward.spent || ward.shatterAt !== undefined);
    if (held === undefined && ward !== undefined) {
      if (usedUp) return;
      if (ward.until - this.clock >= SHELL_SPENT_SECONDS) {
        const onTheirWay = this.scheduled.filter((entry) => entry.hits === entityId).length;
        if (onTheirWay > 0) Object.assign(ward, { spent: true, takesFirst: onTheirWay - 1 });
        else this.shatter(ward);
        return;
      }
    }
    if (held !== undefined && ward !== undefined && usedUp) {
      this.renewWard(entityId, ward, { startsAt: this.clock, until: this.heldUntil(held, stalledFor) });
      return;
    }
    this.timeLook(this.wards, entityId, held, stalledFor, startWard);
  }

  /**
   * Puts a ward on anew over one used up, if any. It takes blows from `timed.startsAt` on, but its
   * shell forms only once the old one has flown apart: a shattering one at its end, and a spent one
   * once the blow on its way, which is still that ward's, has landed and shattered it
   * (`shatterSpent`).
   */
  private renewWard(entityId: string, old: Ward | undefined, timed: Timed): void {
    const formsAt = old?.spent === true ? Number.POSITIVE_INFINITY : Math.max(timed.startsAt, old?.until ?? timed.startsAt);
    this.wards.set(entityId, { ...startWard(timed), startsAt: formsAt, replaces: old });
  }

  /** The spent ward on a body: its own, or the one a ward put on anew was put on over, until the blow that spent it lands. */
  private spentOf(ward: Ward | undefined): Ward | undefined {
    if (ward?.spent === true) return ward;
    return ward?.replaces?.spent === true ? ward.replaces : undefined;
  }

  /** Shatters the body's spent ward, and has a ward put on over it form once it has flown apart. */
  private shatterSpent(ward: Ward, spent: Ward): void {
    this.shatter(spent);
    if (spent !== ward) ward.startsAt = spent.until;
  }

  private shatter(ward: Ward): void {
    ward.spent = false;
    ward.shatterAt = this.clock;
    ward.until = this.clock + SHELL_SHATTER_SECONDS;
  }

  /**
   * Starts a timed look on the body cast from `timed.startsAt` until `timed.until`, or, on one it
   * already shows, keeps the earlier start and the later end, so a cast again only ever lengthens it.
   */
  private extendLook<T extends Timed>(looks: Map<string, T>, entityId: string, timed: Timed, start: (timed: Timed) => T): void {
    const look = looks.get(entityId);
    if (look === undefined) {
      looks.set(entityId, start(timed));
      return;
    }
    look.startsAt = Math.min(look.startsAt, timed.startsAt);
    look.until = Math.max(look.until, timed.until);
  }

  private timeLook<T extends Timed>(
    looks: Map<string, T>,
    entityId: string,
    held: { seconds?: number } | undefined,
    stalledFor: number,
    start: (timed: Timed) => T,
  ): void {
    const look = looks.get(entityId);
    if (held === undefined) {
      if (look !== undefined) look.until = Math.min(look.until, this.clock);
      return;
    }
    const until = this.heldUntil(held, stalledFor);
    if (look !== undefined) look.until = until;
    else looks.set(entityId, start({ startsAt: this.clock, until }));
  }

  /** When a look the server holds ends: its seconds from now, past the stall so far, or never for one lasting as long as its holder. */
  private heldUntil(held: { seconds?: number }, stalledFor: number): number {
    return held.seconds === undefined ? Number.POSITIVE_INFINITY : this.clock + stalledFor + held.seconds;
  }

  /** Seconds until the last blow on its way to the body as a hit lands, or 0 with none on its way. */
  hitsLandIn(entityId: string): number {
    return this.scheduled.reduce((latest, entry) => (entry.hits === entityId ? Math.max(latest, entry.at - this.clock) : latest), 0);
  }

  /**
   * A body begins to fall `landsIn` from now, as the scene starts its fall clip, `fallSeconds` long:
   * a dreamer's body sounds as it comes down, a nightmare cries out as it begins.
   */
  fall(entityId: string, landsIn: number, fallSeconds: number): void {
    const body = this.host.body(entityId);
    if (body === undefined || this.stalled(this.host.now())) return;
    this.emit(
      body.kind === 'monster' || body.kind === 'summon'
        ? { kind: 'fall', entityId, landsIn, fromStart: true, fallSeconds }
        : { kind: 'fall', entityId, landsIn: landsIn + FALL_LANDS * fallSeconds, fallSeconds },
    );
  }

  /** Whether a hit-pause holds the body's clip where it is. */
  frozen(entityId: string): boolean {
    return this.clock < (this.jolts.get(entityId)?.frozenUntil ?? Number.NEGATIVE_INFINITY);
  }

  /** Runs every effect on by `dt` seconds. */
  tick(dt: number): void {
    const now = this.host.now();
    const stalled = this.stalled(now);
    if (stalled) {
      this.dropInFlight();
      this.catchUp((now - this.lastTickMs) / 1000);
    }
    this.lastTickMs = now;
    this.clock += dt;
    const due = this.scheduled.filter((entry) => entry.at <= this.clock).sort((a, b) => a.at - b.at);
    for (const entry of due) {
      this.scheduled = this.scheduled.filter((queued) => queued !== entry);
      this.sounding = entry.audible;
      entry.run();
    }
    for (const [object, run] of this.running) {
      this.sounding = run.audible;
      if (run.step(this.clock - run.start)) continue;
      this.running.delete(object);
      object.visible = false;
    }
    // A pool goes once its edge's ring stops, so no look still names a ring another pool may take.
    for (const [held, look] of this.poolsOfLight) if (!this.running.has(look.edge)) this.endPool(held);
    this.sounding = !stalled;
    for (const [id, cleave] of this.cleaves) if (now - cleave.atMs > STRIKE_BLOW_WINDOW_MS) this.cleaves.delete(id);
    for (const [id, moonstrike] of this.moonstrikes) if (now - moonstrike.atMs > STRIKE_BLOW_WINDOW_MS) this.moonstrikes.delete(id);
    // Whom a blow mends comes in the frames straight after it, so a `mend` after a tick is another's.
    this.moonlitBlows.clear();
    for (const [id, atMs] of this.shadeCalls) if (now - atMs > SHADE_ARRIVAL_WINDOW_MS) this.shadeCalls.delete(id);
    for (const [id, cast] of this.sharedLights) if (now - cast.atMs > SHARED_LIGHT_MEND_WINDOW_MS) this.sharedLights.delete(id);
    const floor = this.host.floor?.();
    if (floor === undefined) this.floor.value.copy(EVERYWHERE);
    else this.floor.value.set(floor.x, floor.z, floor.x + floor.width, floor.z + floor.depth);
    this.tickLunges();
    this.tickJolts(dt);
    this.tickOutlines();
    this.tickWalls();
    this.tickChallenged();
    this.tickRenewals();
    this.tickChannels();
    this.tickRaises();
    this.tickWards();
    this.tickWeakens();
    this.tickDarks();
    this.tickBinds();
    this.tickVeils();
    this.tickBodyLooks();
    this.tickTelegraphs(stalled);
    this.tickBuds(dt, stalled);
    this.tickSlumps();
    this.endLoops();
    this.sounding = true;
    this.shakeAmplitude = this.shakeAmplitude > 0.0005 ? this.shakeAmplitude * Math.exp(-dt / this.shakeDecay) : 0;
  }

  /** Where the shake puts the camera off where the rig placed it, across the screen: written to `out`. */
  shakeOffset(camera: THREE.Camera, out: THREE.Vector3): void {
    out.set(0, 0, 0);
    if (this.shakeAmplitude === 0) return;
    camera.updateMatrixWorld();
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    out.addScaledVector(right, (Math.random() * 2 - 1) * this.shakeAmplitude).addScaledVector(up, (Math.random() * 2 - 1) * this.shakeAmplitude);
  }

  /**
   * Whether any effect is under way on the entity: a blow on its way to it, a stagger, a flash or a
   * hit-pause, any look its effects or a fight state hold on it, or a telegraph or a bud it cast. It
   * reads the blows on their way and what `forget` drops, but the hulls, which a body keeps once
   * built, and the full blooms.
   */
  busyWith(entityId: string): boolean {
    if (this.jolts.has(entityId) || this.tinted.has(entityId) || this.scheduled.some((entry) => entry.hits === entityId)) return true;
    if (this.bodyLooks.some(({ looks }) => looks.has(entityId))) return true;
    for (const look of this.telegraphs.values()) if (look.casterId === entityId) return true;
    for (const bud of this.buds.values()) if (bud.casterId === entityId) return true;
    return false;
  }

  /** Drops what the effects hold of an entity that leaves. */
  forget(entityId: string): void {
    this.jolts.delete(entityId);
    this.dropHulls(entityId);
    for (const held of this.bodyLooks) held.drop(entityId);
    for (const [id, look] of this.telegraphs) {
      if (look.casterId !== entityId) continue;
      if (look.mesh !== undefined) this.stop(look.mesh);
      look.cast?.stop();
      this.telegraphs.delete(id);
    }
    for (const [id, bud] of this.buds) if (bud.casterId === entityId) this.dropBud(id, bud);
    this.fullBlooms.delete(entityId);
    this.waved.delete(entityId);
    this.crashes.delete(entityId);
    this.roars.delete(entityId);
    this.tinted.delete(entityId);
  }

  /** Ends every effect, for a new space, and every sound a look holds. */
  clear(): void {
    this.dropInFlight();
    for (const look of this.telegraphs.values()) look.cast?.stop();
    for (const bud of this.buds.values()) bud.swell?.stop();
    for (const id of [...this.hulls.keys()]) this.dropHulls(id);
    for (const object of [...this.running.keys()]) this.stop(object);
    for (const held of this.bodyLooks) for (const id of [...held.looks.keys()]) held.drop(id);
    this.telegraphs.clear();
    this.poolsOfLight.clear();
    for (const [id, bud] of this.buds) this.dropBud(id, bud);
    this.fullBlooms.clear();
    this.flung = [];
    this.pulled = undefined;
    this.waved.clear();
    this.crashes.clear();
    this.roars.clear();
    this.tinted.clear();
  }

  /**
   * Marks every piece of work queued or under way silent, and every telegraph's strike, as the tab
   * hides: it still draws when it runs, but sounds nothing, however short the hide.
   */
  silenceInFlight(): void {
    for (const entry of this.scheduled) entry.audible = false;
    for (const run of this.running.values()) run.audible = false;
    for (const look of this.telegraphs.values()) look.audible = false;
  }

  /** Runs `run` in `seconds`, sounding then only if a sound asked for now could start. */
  private after(seconds: number, run: () => void, hits?: string): void {
    if (seconds <= 0) {
      run();
      return;
    }
    this.scheduled.push({ at: this.clock + seconds, run, hits, audible: this.audibleNow() });
  }

  private audibleNow(): boolean {
    return this.sounding && this.host.audible?.() === true;
  }

  private emit(event: CombatSound): VoiceHandle | undefined {
    return this.sounding ? this.host.sound?.(event) : undefined;
  }

  /**
   * Ends what a stall left queued or in flight, so none of it plays on the tab's return: the work
   * still queued unrun (a blow, sweep, or wave still to land), and every arc, ring, spark, mote,
   * bolt, flung blow, orb, crack, dome, line of the floating text, trail, lunge, stagger, flash, hit-pause, lift,
   * and shake under way. The marks, a channel's beam and stream, a raise's ring, a ward's shell, a
   * binding's runes and tethers, a Pool of Light's rings, a telegraph's area, a bud, and a fight
   * state's motes, glow, and sprigs stay, because they last as long as the server says, as an outline
   * does. The clock's catch-up ends those whose time ran out while the tab was hidden. A telegraph's
   * area ends by the wall clock instead, and a raise's ring stays until a snapshot ends it. A ward
   * spent by a blow dropped here shatters now, so the catch-up ends it too. Until a tick runs again,
   * `blow`, `ability`, and `mend` start nothing, not even a clip, so the queue stays bounded while
   * the tab stays hidden.
   */
  private dropInFlight(): void {
    this.scheduled = [];
    this.flung = [];
    this.chopWaits.clear();
    const kept = new Set<THREE.Object3D>([
      ...this.marks.items,
      ...this.streams.items,
      ...this.beams.items,
      ...this.raiseRingMeshes.items,
      ...this.shells.items,
      ...this.runes.items,
      ...this.tethers.items,
      ...this.telegraphMeshes.items,
      ...[...this.poolsOfLight.values()].flatMap(({ edge, swell }) => (swell === undefined ? [edge] : [edge, swell])),
      ...this.worn,
    ]);
    for (const object of [...this.running.keys()]) if (!kept.has(object)) this.stop(object);
    for (const ward of this.wards.values()) {
      const spent = this.spentOf(ward);
      if (spent !== undefined) this.shatterSpent(ward, spent);
    }
    for (const [id, lunge] of this.lunges) {
      this.stop(lunge.trail);
      this.host.paceLunge(id, undefined);
    }
    this.lunges.clear();
    for (const [id, jolt] of this.jolts) {
      const body = this.host.body(id);
      if (body === undefined) continue;
      resetJolt(body.jolt);
      if (jolt.flash !== undefined) this.setFlash(id, body, 0);
    }
    this.jolts.clear();
    this.shakeAmplitude = 0;
  }

  /**
   * Moves the clock on by the seconds a stall lasted, so what would have run out while the tab was
   * hidden has: a look whose effect ended, a brace's swell, a mark's pop. A pulse the stall skipped,
   * a Challenge mark's, a Renewal's, a Weaken's, a Creeping Dark's tick, or a Veil's, is not sent
   * late: the next goes out on the first beat after the clock.
   */
  private catchUp(seconds: number): void {
    this.clock += seconds;
    const skip = (look: { nextPulse: number | undefined }, beat: number) => {
      if (look.nextPulse === undefined || look.nextPulse > this.clock) return;
      look.nextPulse += beat * (Math.floor((this.clock - look.nextPulse) / beat) + 1);
    };
    for (const mark of this.challenged.values()) skip(mark, CHALLENGE_PULSE_SECONDS);
    for (const renewal of this.renewals.values()) skip(renewal, RENEW_PULSE_SECONDS);
    for (const weaken of this.weakens.values()) skip(weaken, WEAKEN_PULSE_SECONDS);
    for (const dark of this.darks.values()) skip(dark, DARK.tickSeconds);
    for (const veil of this.veils.values()) skip(veil, VEIL_PULSE_SECONDS);
  }

  /** Whether no tick has run for longer than `STALE_EFFECT_MS`: the tab is hidden, or was until this tick. */
  stalled(now: number): boolean {
    return now - this.lastTickMs > STALE_EFFECT_MS;
  }

  private animate(object: THREE.Object3D, step: (elapsed: number) => boolean): void {
    object.visible = true;
    this.running.set(object, { start: this.clock, step, audible: this.audibleNow() });
    step(0);
  }

  private stop(object: THREE.Object3D): void {
    this.running.delete(object);
    object.visible = false;
  }

  /** A mesh of the pool that is not animating, for a look that waits for one rather than taking another's. */
  private takeIdle<T extends THREE.Object3D>(pool: EffectPool<T>): T | undefined {
    return pool.takeFree((item) => this.running.has(item));
  }

  /**
   * A blow lands on the target, or misses it, and `text` floats over it. A warded dreamer's shell, or a
   * braced one's brace, takes a landed blow instead of the body, unless the blow spent the ward: it
   * cracks the shell a last time, shatters it, and lands on the body. Each way it comes out sounds
   * as it lands, the last hit on its way to a fallen body as the one that fells it.
   */
  private land(attackerId: string, targetId: string, hit: boolean, text: CombatText | undefined, landing: Landing, flinches: boolean): void {
    const target = this.host.body(targetId);
    if (target === undefined) return;
    this.showText(targetId, text);
    let broke = false;
    const sound = (answer: LandingAnswer) =>
      this.emit({
        kind: 'landing',
        entityId: targetId,
        attackerId,
        answer,
        broke,
        fells: target.condition === 'fallen' && !this.scheduled.some((entry) => entry.hits === targetId),
        landsIn: 0,
      });
    if (!hit) {
      sound('miss');
      return;
    }
    const attacker = this.host.body(attackerId);
    const heading = attacker === undefined ? target.facing : headingBetween(attacker, target);
    const namesPlayer = attackerId === this.host.playerId() || targetId === this.host.playerId();
    const ward = this.wards.get(targetId);
    const spent = this.spentOf(ward);
    if (ward !== undefined && spent !== undefined) {
      spent.cracks += 1;
      spent.crackAt = this.clock;
      if (spent.takesFirst > 0) {
        spent.takesFirst -= 1;
        sound('absorb');
        this.landShielded(attackerId, target, heading, namesPlayer);
        return;
      }
      this.shatterSpent(ward, spent);
      broke = true;
    } else if (ward !== undefined && ward.shatterAt === undefined && ward.heldFrom <= this.clock && this.clock < ward.until) {
      ward.cracks += 1;
      ward.crackAt = this.clock;
      sound('absorb');
      this.landShielded(attackerId, target, heading, namesPlayer);
      return;
    }
    const brace = this.braces.get(targetId);
    if (brace !== undefined && brace.startsAt <= this.clock && this.clock < brace.until) {
      brace.pulseAt = this.clock;
      sound('brace');
      this.landShielded(attackerId, target, heading, namesPlayer);
      return;
    }
    // A Shield Wall takes only part of a blow, so the blow lands on the body, and the panes answer it.
    const wall = this.walls.get(targetId);
    const walled = wall !== undefined && wall.startsAt <= this.clock && this.clock < wall.until;
    if (walled) {
      wall.hitAt = this.clock;
      wall.hitFrom = headingRadians(attacker === undefined ? target.facing : headingBetween(target, attacker));
    }
    sound('hit');
    this.showSparks(target.node.position, heading, landing.sparkScale, { color: landing.color ?? WHITE });
    const landed = walled ? { ...landing, flashStrength: WALLED_FLASH } : landing;
    this.hitBody(targetId, heading, landed, [attackerId, targetId], namesPlayer, flinches && target.posture?.pose === undefined);
  }

  /** A blow a brace or a ward takes in the body's place: it sparks off them, and only the striker pauses. */
  private landShielded(attackerId: string, target: EffectBody, heading: Heading, namesPlayer: boolean): void {
    this.showSparks(target.node.position, heading, SHIELDED_LANDING.sparkScale);
    this.freeze([attackerId], SHIELDED_LANDING.pauseMs);
    if (namesPlayer) this.addShake(SHIELDED_LANDING.shakeMeters);
  }

  /** What lands on the body: it flinches unless told not to or a boss's move or slump holds it, flashes, and staggers by `landing`, the bodies `frozen` hold, and the camera shakes when it names the player. */
  private hitBody(targetId: string, heading: Heading, landing: Landing, frozen: readonly string[], namesPlayer: boolean, flinches = true): void {
    if (flinches && !this.holdsMove(targetId)) this.host.playOneShot(targetId, 'flinch');
    this.jolt(targetId).flash = { start: this.clock, seconds: landing.flashSeconds, strength: landing.flashStrength ?? 1, color: landing.color ?? WHITE };
    this.knock(targetId, heading, landing.knockMeters);
    this.freeze(frozen, landing.pauseMs);
    if (namesPlayer) this.addShake(landing.shakeMeters);
  }

  /**
   * The delay before a blow of a Cleave lands, which the sweep reaches in turn, or `undefined` for
   * a blow that is no Cleave's. The server sends a Cleave's blows straight after its `ability` frame,
   * one to each body it meets, so the first blow at each target from the caster just after it is the
   * Cleave's. A blow at a target it already struck is slot 1's. Without the bodies to measure the
   * angle by, it lands at once.
   */
  private cleaveDelay(attackerId: string, targetId: string): number | undefined {
    const cleave = this.cleaves.get(attackerId);
    if (cleave === undefined || this.host.now() - cleave.atMs > STRIKE_BLOW_WINDOW_MS || cleave.struck.has(targetId)) return undefined;
    cleave.struck.add(targetId);
    const attacker = this.host.body(attackerId);
    const target = this.host.body(targetId);
    if (attacker === undefined || target === undefined) return 0;
    const half = COMBAT.swingArcDegrees / 2;
    const passed = THREE.MathUtils.clamp((half - angularDistance(cleave.heading, headingBetween(attacker, target))) / COMBAT.swingArcDegrees, 0, 1);
    return Math.max(0, cleave.sweepStart + passed * ARC_SHAPES.cleave.sweep - this.clock);
  }

  private cleave(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const heading = caster.facing;
    const sweepIn = Math.max(0, strikeIn - ARC_SHAPES.cleave.sweep * 0.5);
    this.cleaves.set(casterId, { atMs: this.host.now(), heading, sweepStart: this.clock + sweepIn, struck: new Set() });
    this.after(sweepIn, () => this.showArc('cleave', casterId, heading));
  }

  /**
   * The Moonstrike a blow is of, or `undefined` for a blow that is none of one. The server sends its
   * blows straight after its `ability` frame, one to each nightmare it meets, so the first blow at
   * each target from the caster just after it is the Moonstrike's. A blow at a target it already
   * struck is slot 1's.
   */
  private moonstrikeOf(attackerId: string, targetId: string): PendingMoonstrike | undefined {
    const moonstrike = this.moonstrikes.get(attackerId);
    if (moonstrike === undefined || this.host.now() - moonstrike.atMs > STRIKE_BLOW_WINDOW_MS || moonstrike.struck.has(targetId)) return undefined;
    moonstrike.struck.add(targetId);
    return moonstrike;
  }

  /**
   * Moonstrike: the Moonstone glints, growing through the wind-up, and a crescent of moonlight sweeps
   * round where the caster faces in place of a swing's arc, its blows landing as the blade does.
   * Under reduced motion nothing glints.
   */
  private moonstrike(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const heading = caster.facing;
    this.moonstrikes.set(casterId, { atMs: this.host.now(), landsAt: this.clock + strikeIn, struck: new Set(), lit: false });
    if (!this.reducedMotion && strikeIn > 0)
      this.glowAtMoonstone(
        casterId,
        strikeIn,
        (k) => MOONLIT.glint * easeOut(k),
        () => 1,
      );
    this.after(strikeIn - Math.min(strikeIn, CRESCENT.sweep * 0.7), () => this.showCrescent(casterId, heading));
  }

  /**
   * The wave goes out as far as the ability reaches, and marks each nightmare it reaches, judged
   * where the bodies are drawn as the ability arrives. A mark lasts the effect's seconds, or as long
   * as the server says for the player's target.
   */
  private challenge(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const reached = areaRecipients(ABILITIES.challenge, caster.node.position, this.abilityBodies());
    const until = this.clock + CHALLENGED_SECONDS;
    for (const body of reached) {
      const startsAt = this.clock + strikeIn + waveArrival(distance(caster.node.position, body), CHALLENGE_WAVE_RADIUS, CHALLENGE_WAVE_SECONDS);
      this.extendLook(this.challenged, body.id, { startsAt, until }, startMark);
    }
    this.after(strikeIn, () => {
      const at = this.host.body(casterId)?.node.position ?? caster.node.position;
      this.showWave(at, {
        radius: CHALLENGE_WAVE_RADIUS,
        seconds: CHALLENGE_WAVE_SECONDS,
        fadeFrom: CHALLENGE_WAVE_SECONDS * 0.6,
        tail: 0.25,
        alpha: 1,
        width: 0.05,
      });
      this.showRing(at, { max: 1, seconds: 0.3, width: LINE_WIDTH, follow: casterId, shape: (k) => ({ radius: 0.35 + 0.4 * easeOut(k), alpha: 1 - k }) });
    });
  }

  /** The outline holds from the block until the effect ends: for the rank-1 seconds, or as long as the server says for the player's own or their target's. */
  private brace(casterId: string, strikeIn: number): void {
    const timed = { startsAt: this.clock + strikeIn, until: this.clock + BRACED_SECONDS };
    this.extendLook(this.braces, casterId, timed, startBrace);
  }

  /** Where a Lunge from the bodies drawn now lands, as the predictor leaps: the caster's own point with no target in view. */
  private drawnLanding(caster: EffectBody, targetId: string | undefined): Point {
    const target = targetId === undefined ? undefined : this.host.body(targetId);
    const from = caster.node.position;
    if (target === undefined) return { x: from.x, z: from.z };
    return leapEnd(abilityBody(caster, from), abilityBody(target, target.node.position), ABILITIES.lunge.range);
  }

  /**
   * Starts a Lunge's chop so it strikes as the drawn caster, at the leap's pace, reaches the
   * landing from where it is drawn now, and no sooner than `LUNGE_MIN_LANDS_IN_SECONDS`. That is
   * only its first schedule, which the leap paces from there (`tickLunges`). Lunge's sound plays from
   * the chop's start. `from` is where the caster was drawn as the `ability` frame came, and `seen`
   * whether the target was drawn then, so the landing is known.
   */
  private chop(casterId: string, caster: EffectBody, targetId: string | undefined, landing: Point, from: Point, seen: boolean): void {
    const landsIn = Math.max(distance(caster.node.position, landing) / ABILITIES.lunge.does.metersPerSecond, LUNGE_MIN_LANDS_IN_SECONDS);
    const played = this.host.playOneShot(casterId, 'lunge', landsIn) !== undefined;
    this.emit({ kind: 'ability', entityId: casterId, abilityId: 'lunge', landsIn: 0, fromStart: true });
    this.lunge(casterId, caster, targetId, landsIn, landing, from, seen, played);
  }

  /**
   * A trail behind the leap, and a burst where it ended once the chop strikes (`tickLunges`).
   * `played` says whether its chop started. Only then is the chop the scene holds this Lunge's own,
   * for it to release.
   */
  private lunge(
    casterId: string,
    caster: EffectBody,
    targetId: string | undefined,
    landsIn: number,
    landing: Point,
    from: Point,
    seen: boolean,
    played: boolean,
  ): void {
    const previous = this.lunges.get(casterId);
    const target = targetId === undefined ? undefined : this.host.body(targetId);
    const at = { x: caster.node.position.x, z: caster.node.position.z };
    const own = casterId === this.host.playerId();
    // Another dreamer's Lunge from touch has nothing to leap, so it ended where they stood as it was used, however they walk on before the chop starts.
    const endedAt = !own && seen && distance(from, landing) <= LUNGE_ARRIVAL_METERS ? from : undefined;
    // Another dreamer's Lunge at a target this client did not draw knows no landing, so its chop plays at its own pace and nothing bursts.
    const blind = !own && !seen;
    this.lunges.set(casterId, {
      targetId,
      heading: target === undefined ? caster.facing : headingBetween(caster, target),
      landing,
      startedAt: this.clock,
      impacted: blind,
      leap: own
        ? { own: true, left: undefined }
        : {
            own: false,
            startFromLanding: Math.max(distance(from, landing), distance(at, landing)),
            closest: distance(at, landing),
            nearedAt: this.clock,
            drawnAt: at,
            scheduledAt: this.clock + landsIn,
          },
      endedAt,
      trail: previous?.trail ?? this.trails.take(),
      samples: [],
      traveled: 0,
      nextDust: 0,
    });
    // The scene holds a chop from its start until its leap ends, which this one has already, or has no landing to end at.
    if (played && (endedAt !== undefined || blind)) this.host.paceLunge(casterId, undefined);
  }

  /**
   * Shield Wall: as the shield comes up, a bronze wave goes out as far as it reaches and a ring swells
   * round the Fighter, and panes stand up round each dreamer it covers as the wave reaches them,
   * judged where the bodies are drawn as the ability arrives (`tickWalls`). They hold for the effect's
   * rank-1 seconds, or as long as the server says for the player and their target.
   */
  private shieldWall(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const covered = areaRecipients(ABILITIES['shield-wall'], caster.node.position, this.abilityBodies());
    const beatFrom = this.clock + strikeIn;
    const until = this.clock + SHIELD_WALLED_SECONDS;
    for (const body of covered) {
      const reached = body.id === casterId ? 0.05 : waveArrival(distance(caster.node.position, body), WALL_WAVE_RADIUS, WALL_WAVE_SECONDS);
      this.extendLook(this.walls, body.id, { startsAt: beatFrom + reached, until }, (timed) => ({ ...startWall(timed), beatFrom }));
    }
    this.after(strikeIn, () => {
      const at = this.host.body(casterId)?.node.position ?? caster.node.position;
      this.showWave(at, {
        radius: WALL_WAVE_RADIUS,
        seconds: WALL_WAVE_SECONDS,
        fadeFrom: WALL_WAVE_SECONDS * 0.5,
        tail: 0.25,
        alpha: 0.9,
        width: 0.07,
        color: WALL_COLOR,
      });
      this.showRing(at, {
        max: 1.2,
        seconds: 0.35,
        width: 0.09,
        color: WALL_COLOR,
        follow: casterId,
        shape: (k) => ({ radius: 0.35 + 0.55 * easeOut(k), alpha: 1 - k }),
      });
    });
  }

  /** Rings rise round the one who rallies, a wave goes out as far as a said line, and each standing dreamer it reaches is lifted. */
  private rally(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const rallied = areaRecipients(ABILITIES.rally, caster.node.position, this.abilityBodies());
    this.after(strikeIn, () => {
      const at = this.host.body(casterId)?.node.position ?? caster.node.position;
      for (const delay of [0, 0.14]) {
        this.after(delay, () =>
          this.showRing(at, {
            max: 0.9,
            seconds: 0.75,
            width: 0.04,
            follow: casterId,
            shape: (k) => ({ radius: 0.42 + 0.22 * easeOut(k), rise: 1.05 * easeOut(k), alpha: 1 - k }),
          }),
        );
      }
      this.showWave(at, { radius: RALLY_WAVE_RADIUS, seconds: RALLY_WAVE_SECONDS, fadeFrom: RALLY_WAVE_SECONDS * 0.5, tail: 0.3, alpha: 0.85, width: 0.05 });
      for (const body of rallied) {
        this.after(body.id === casterId ? 0.05 : waveArrival(distance(at, body), RALLY_WAVE_RADIUS, RALLY_WAVE_SECONDS), () => {
          const lifted = this.host.body(body.id);
          if (lifted === undefined) return;
          if (!this.reducedMotion) this.jolt(body.id).lift = { start: this.clock, meters: RALLY_LIFT_METERS };
          this.showRing(lifted.node.position, {
            max: 0.8,
            seconds: 0.5,
            width: LINE_WIDTH,
            follow: body.id,
            shape: (k) => ({ radius: 0.32 + 0.2 * k, rise: 0.5 * easeOut(k), alpha: 1 - k }),
          });
        });
      }
    });
  }

  /**
   * Deep Mend's channel: the Healer's long cast, started as far in as puts its push at the
   * channel's end, a beam from their hand to whom it lands on, light gathering round that dreamer,
   * and a ring drawing in under the Healer. One the player learns of under way shows for the seconds
   * it has left. Its cast sounds from its start until it lands or breaks, and the channel told of
   * again, as a viewer targets the Healer, keeps it.
   */
  private channel(casterId: string, abilityId: AbilityId, recipientId: string, seconds: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    this.host.playOneShot(casterId, abilityId, seconds);
    const held = this.channels.get(casterId);
    const kept = held?.abilityId === abilityId && held.endedAt === undefined ? held.cast : undefined;
    if (kept === undefined) held?.cast?.stop();
    const cast = kept ?? this.emit({ kind: 'channel', entityId: casterId, abilityId, landsIn: 0, fromStart: true });
    const look: ChannelLook = { abilityId, until: this.clock + seconds + CHANNEL_GRACE_SECONDS, endedAt: undefined, cast };
    this.channels.set(casterId, look);
    const fade = (): number => (look.endedAt === undefined ? 1 : 1 - (this.clock - look.endedAt) / CHANNEL_FADE_SECONDS);
    const holds = (): boolean => this.channels.get(casterId) === look && this.clock < look.until && fade() > 0;
    const stream = this.takeIdle(this.streams);
    if (stream !== undefined) {
      this.showMotes(stream, recipientId, { spread: 0.5, rise: 1.3, life: 0.9, size: 0.07, stream: true, color: MOONLIGHT }, () => (holds() ? fade() : 0));
    }
    const beam = recipientId === casterId ? undefined : this.takeIdle(this.beams);
    if (beam !== undefined) this.showBeam(beam, casterId, recipientId, MOONLIGHT, () => (holds() ? fade() : 0));
    this.showRing(caster.node.position, {
      max: 1.1,
      seconds,
      width: 0.045,
      color: MOONLIGHT,
      follow: casterId,
      holds,
      shape: (k) => ({ radius: 1 - 0.6 * easeOut(k), alpha: 0.75 * fade() * Math.min(1, k * 6) }),
    });
  }

  /**
   * A channel lands or breaks: its beam and stream fade out, and its cast stops. One that lands
   * bursts on whom it lands on, lifting them; one that breaks puffs out at its user, whose cast gives
   * way to their pose.
   */
  private endChannel(casterId: string, abilityId: AbilityId, recipientId: string, landed: boolean, shows: boolean): void {
    const look = this.channels.get(casterId);
    if (look !== undefined && look.endedAt === undefined) look.endedAt = this.clock;
    look?.cast?.stop();
    if (!landed) this.host.endOneShot(casterId);
    if (!shows) return;
    if (!landed) {
      const caster = this.host.body(casterId);
      if (caster !== undefined) {
        this.showRing(caster.node.position, {
          max: 0.8,
          seconds: 0.3,
          width: LINE_WIDTH,
          follow: casterId,
          shape: (k) => ({ radius: 0.3 + 0.35 * easeOut(k), alpha: 0.6 * (1 - k) }),
        });
      }
      return;
    }
    const recipient = this.host.body(recipientId);
    if (recipient === undefined) return;
    this.emit({ kind: 'ability', entityId: recipientId, abilityId, landsIn: 0 });
    this.healLight(recipientId, recipient.node.position, 1.6);
    this.showRing(recipient.node.position, {
      max: 2,
      seconds: 0.55,
      width: 0.07,
      color: MOONLIGHT,
      follow: recipientId,
      shape: (k) => ({ radius: 0.4 + 1.3 * easeOut(k), alpha: 1 - k }),
    });
    if (!this.reducedMotion) this.jolt(recipientId).lift = { start: this.clock, meters: RADIANCE_LIFT_METERS };
  }

  /**
   * Shared Light: as the Moonstone is raised and let go, an orb of its light leaves the Healer's off
   * hand, flies to whom it lands on, and lands there as a mend's light, a little stronger. From them
   * an orb runs on to each other dreamer the cast mends, whose `mend` the server sends straight after
   * its `ability` frame (`joinSharedLight`), and lands there as a mend's light, a little weaker. With
   * no Healer drawn, or under reduced motion, no orb flies and each light shows at the release.
   */
  private sharedLight(casterId: string, recipientId: string, strikeIn: number): void {
    const cast: SharedLight = { atMs: this.host.now(), recipientId, others: [], landed: false };
    this.sharedLights.set(casterId, cast);
    this.after(strikeIn, () => {
      const caster = this.host.body(casterId);
      if (caster === undefined || this.reducedMotion) {
        this.sharedLightLands(cast);
        return;
      }
      this.showRing(caster.node.position, {
        max: 0.7,
        seconds: 0.3,
        width: LINE_WIDTH,
        color: MOONLIGHT,
        follow: casterId,
        shape: (k) => ({ radius: 0.3 + 0.3 * k, rise: 1, alpha: 0.6 * (1 - k) }),
      });
      this.flyOrb(moonstoneAt(caster, new THREE.Vector3()), recipientId, SHARED_LIGHT.metersPerSecond, SHARED_LIGHT.size, SHARED_LIGHT.trailWidth, () =>
        this.sharedLightLands(cast),
      );
    });
  }

  /** A Shared Light's first orb lands, or would have: its light on whom it lands on, and an orb on to each other it mends, or their light at once. */
  private sharedLightLands(cast: SharedLight): void {
    cast.landed = true;
    const recipient = this.host.body(cast.recipientId);
    if (recipient !== undefined) this.healLight(cast.recipientId, recipient.node.position, SHARED_LIGHT.strength);
    for (const otherId of cast.others) {
      const lands = () => this.mended(otherId, SHARED_LIGHT.runOnStrength);
      if (recipient === undefined || this.reducedMotion) {
        lands();
        continue;
      }
      const from = new THREE.Vector3(
        recipient.node.position.x,
        recipient.node.position.y + CHEST_HEIGHT * 0.8 + SHARED_LIGHT.runOnLift,
        recipient.node.position.z,
      );
      this.flyOrb(from, otherId, SHARED_LIGHT.runOnMetersPerSecond, SHARED_LIGHT.size * SHARED_LIGHT.runOnSize, SHARED_LIGHT.trailWidth, lands);
    }
  }

  /**
   * A Moonblade's blow that landed on `fromId` draws its moonlight as it lands, `landsIn` from now:
   * Moonstrike's (`strike`), or Moonlit Edge's on a swing (`edge`), mending up to `capacity` dreamers,
   * whose `mend` frames come straight after the blow (`joinMoonlight`).
   */
  private moonlight(casterId: string, fromId: string, kind: MoonlitKind, capacity: number, landsIn: number): void {
    const blow: MoonlitBlow = { kind, atMs: this.host.now(), capacity, mended: [], sent: false };
    this.moonlitBlows.set(casterId, blow);
    this.after(landsIn, () => this.drawMoonlight(casterId, fromId, blow));
  }

  /**
   * The blow's moonlight as it lands: motes lift off the nightmare's chest one after another and bow
   * into the Moonblade's Moonstone, which flares as the last arrives and sends the light on
   * (`sendMoonlight`). With either body gone, or under reduced motion, nothing is drawn in, and the
   * light goes on at once.
   */
  private drawMoonlight(casterId: string, fromId: string, blow: MoonlitBlow): void {
    const from = this.host.body(fromId);
    if (from === undefined || this.host.body(casterId) === undefined || this.reducedMotion) {
      this.sendMoonlight(casterId, blow);
      return;
    }
    const look = MOONLIT[blow.kind];
    const chest = new THREE.Vector3(from.node.position.x, from.node.position.y + CHEST_HEIGHT * 0.8, from.node.position.z);
    let drawnIn = 0;
    for (const [index, mote] of MOONLIT_MOTES.slice(0, look.motes).entries()) {
      const delay = (index / Math.max(1, look.motes - 1)) * MOONLIT.moteStagger;
      drawnIn = Math.max(drawnIn, delay + mote.seconds);
      this.after(delay, () => this.drawMote(casterId, chest.clone().add(mote.offset), mote, look.moteSize));
    }
    this.after(drawnIn, () => {
      this.glowAtMoonstone(
        casterId,
        MOONLIT.flareSeconds,
        (k) => look.flare * (1 + 0.4 * easeOut(k)),
        (k) => 1 - k * k,
      );
      this.sendMoonlight(casterId, blow);
    });
  }

  /**
   * The blow's light goes on from the Moonstone: an orb to each dreamer it mended, which flies as
   * Shared Light's does and lands as a mend's light. On the Moonblade themselves, with no Moonblade
   * drawn, and under reduced motion, the light shows at once.
   */
  private sendMoonlight(casterId: string, blow: MoonlitBlow): void {
    blow.sent = true;
    const caster = this.host.body(casterId);
    const look = MOONLIT[blow.kind];
    for (const mendedId of blow.mended) {
      const lands = () => this.mended(mendedId, look.strength);
      if (caster === undefined || mendedId === casterId || this.reducedMotion) lands();
      else this.flyOrb(moonstoneAt(caster, new THREE.Vector3()), mendedId, SHARED_LIGHT.metersPerSecond, look.orb, look.trailWidth, lands);
    }
  }

  /** A mote of the blow's light flies from `start` into the caster's Moonstone, following it, gathering speed, bowed up and aside of its way. */
  private drawMote(casterId: string, start: THREE.Vector3, mote: (typeof MOONLIT_MOTES)[number], size: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const stone = moonstoneAt(caster, new THREE.Vector3());
    const bow = new THREE.Vector3(stone.z - start.z, 0, start.x - stone.x)
      .normalize()
      .multiplyScalar(mote.side / 2)
      .setY(MOONLIT.moteRise / 2);
    const aimAt = (aim: THREE.Vector3): void => {
      const body = this.host.body(casterId);
      if (body !== undefined) moonstoneAt(body, aim);
    };
    this.flyLight(this.moonGlows.take(), start, aimAt, {
      seconds: mote.seconds,
      size: (flown) => size * (1 - 0.3 * flown),
      width: size * 0.9,
      bow,
      gathers: true,
    });
  }

  /** A glow of the Moonstone's light at the caster's Moonstone, following it for `seconds`, `size(k)` across its half and `alpha(k)` strong at the share `k` of them. */
  private glowAtMoonstone(casterId: string, seconds: number, size: (k: number) => number, alpha: (k: number) => number): void {
    if (this.host.body(casterId) === undefined) return;
    const glow = this.moonGlows.take();
    const uniforms = (glow.material as THREE.ShaderMaterial).uniforms;
    const at = uniforms['uFrom']!.value as THREE.Vector3;
    (uniforms['uBow']!.value as THREE.Vector3).set(0, 0, 0);
    uniforms['uHead']!.value = 1;
    uniforms['uTail']!.value = 1;
    uniforms['uWidth']!.value = 0;
    uniforms['uTrailAlpha']!.value = 0;
    this.animate(glow, (elapsed) => {
      const caster = this.host.body(casterId);
      if (caster === undefined) return false;
      const k = Math.min(1, elapsed / seconds);
      (uniforms['uTo']!.value as THREE.Vector3).copy(moonstoneAt(caster, at));
      uniforms['uSize']!.value = size(k);
      uniforms['uAlpha']!.value = alpha(k);
      return k < 1;
    });
  }

  /**
   * An orb of the Moonstone's light flies from `from` to the chest of `toId` at `metersPerSecond`,
   * arching over its line and following the body as it moves, `size` across its glow's half and its
   * trail `width` wide (`flyLight`). `lands` runs as it arrives, or at once where no orb is free or
   * the body is not drawn.
   */
  private flyOrb(from: THREE.Vector3, toId: string, metersPerSecond: number, size: number, width: number, lands: () => void): void {
    const to = this.host.body(toId);
    const orb = to === undefined ? undefined : this.takeIdle(this.orbs);
    if (to === undefined || orb === undefined) {
      lands();
      return;
    }
    const chest = (feet: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => out.set(feet.x, feet.y + CHEST_HEIGHT * 0.8, feet.z);
    const meters = from.distanceTo(chest(to.node.position, new THREE.Vector3()));
    const bow = new THREE.Vector3(0, clamp(SHARED_LIGHT.arch * meters, SHARED_LIGHT.archMin, SHARED_LIGHT.archMax), 0);
    const aimAt = (aim: THREE.Vector3): void => {
      const feet = this.host.body(toId)?.node.position;
      if (feet !== undefined) chest(feet, aim);
    };
    this.flyLight(orb, from, aimAt, { seconds: Math.max(SHARED_LIGHT.minFlightSeconds, meters / metersPerSecond), size: () => size, width, bow }, lands);
  }

  /**
   * An orb of the Moonstone's light flies from `from` to where `aimAt` puts its end each frame, over
   * the flight's `seconds`, bowed off its line by `bow` at its middle, `size` across its glow's half
   * by the share flown, and its trail `width` wide at the orb. It eases a little in and out, or
   * gathers speed into its end where `gathers` says so. Arriving, its trail runs on into it as it
   * swells and fades, and `lands` runs.
   */
  private flyLight(
    orb: THREE.Mesh,
    from: THREE.Vector3,
    aimAt: (aim: THREE.Vector3) => void,
    flight: { seconds: number; size: (flown: number) => number; width: number; bow: THREE.Vector3; gathers?: boolean },
    lands?: () => void,
  ): void {
    const uniforms = (orb.material as THREE.ShaderMaterial).uniforms;
    const aim = uniforms['uTo']!.value as THREE.Vector3;
    (uniforms['uFrom']!.value as THREE.Vector3).copy(from);
    (uniforms['uBow']!.value as THREE.Vector3).copy(flight.bow);
    uniforms['uWidth']!.value = flight.width;
    const along = (share: number): number => (flight.gathers === true ? share * share : share);
    let landed = false;
    this.animate(orb, (elapsed) => {
      aimAt(aim);
      const over = elapsed - flight.seconds;
      if (over >= 0 && !landed) {
        landed = true;
        lands?.();
      }
      const fade = over < 0 ? 1 : Math.max(0, 1 - over / SHARED_LIGHT.landSeconds);
      const flown = Math.min(1, elapsed / flight.seconds);
      uniforms['uHead']!.value = along(flown);
      uniforms['uTail']!.value = along(clamp((elapsed - SHARED_LIGHT.trailSeconds) / flight.seconds, 0, 1));
      uniforms['uSize']!.value = flight.size(flown) * (1 + 0.6 * (1 - fade));
      uniforms['uAlpha']!.value = fade;
      uniforms['uTrailAlpha']!.value = over < 0 ? 1 : Math.max(0, 1 - over / SHARED_LIGHT.trailSeconds);
      return over < Math.max(SHARED_LIGHT.landSeconds, SHARED_LIGHT.trailSeconds);
    });
  }

  /**
   * A Pool of Light lying on the ground for the seconds it has left: a ring of the Moonstone's light
   * as far as it reaches, fading in and out over those seconds, with a second ring swelling out to it
   * each second, as it mends. Under reduced motion the ring holds still and nothing swells. A pool's
   * edge takes a free ring, or with none free the swell of another pool, which keeps its own edge. A
   * swell takes only a free ring. So at most `EFFECT_POOL_SIZES.poolRings` edges show at once, and a
   * pool laid while every ring holds an edge is drawn nothing for as long as it lies, even once rings
   * come free. A pool told again is drawn afresh in place of the one held, and one told with no
   * seconds left is gone at once.
   */
  poolOfLight({ id, x, z, radius, seconds }: PoolOfLightMessage): void {
    this.endPool(id);
    if (seconds === 0) return;
    const edge = this.takeIdle(this.poolRings) ?? this.takeSwell();
    if (edge === undefined) return;
    const look: PoolLook = { edge, swell: undefined };
    this.poolsOfLight.set(id, look);
    const holds = () => this.poolsOfLight.get(id) === look;
    const at = new THREE.Vector3(x, this.groundAt({ x, z }), z);
    const fade = (elapsed: number): number => Math.min(1, elapsed / POOL_FADE_SECONDS, (seconds - elapsed) / POOL_FADE_SECONDS);
    this.showRing(
      at,
      {
        max: radius + GROUND_RING_WIDTH,
        seconds,
        width: GROUND_RING_WIDTH,
        color: MOONLIGHT,
        holds,
        shape: (_, elapsed) => ({ radius, alpha: 0.9 * fade(elapsed) }),
      },
      edge,
    );
    look.swell = this.reducedMotion ? undefined : this.takeIdle(this.poolRings);
    if (look.swell === undefined) return;
    this.showRing(
      at,
      {
        max: radius,
        seconds,
        width: GROUND_RING_WIDTH / 2,
        color: MOONLIGHT,
        holds,
        shape: (_, elapsed) => {
          const beat = elapsed % 1;
          return { radius: radius * (0.15 + 0.85 * easeOut(beat)), alpha: 0.6 * (1 - beat) * fade(elapsed) };
        },
      },
      look.swell,
    );
  }

  /** Lets a pool go with its rings at once, so another pool can take them in the same frame. */
  private endPool(id: string): void {
    const look = this.poolsOfLight.get(id);
    if (look === undefined) return;
    this.poolsOfLight.delete(id);
    this.stop(look.edge);
    if (look.swell !== undefined) this.stop(look.swell);
  }

  /** The ring of a lying pool's swell, given up for another pool's edge, or none while no pool has one. */
  private takeSwell(): THREE.Mesh | undefined {
    for (const look of this.poolsOfLight.values()) {
      const { swell } = look;
      if (swell === undefined) continue;
      look.swell = undefined;
      return swell;
    }
    return undefined;
  }

  /** Renewal: as the casting hand reaches out, light blooms on whom it lands on, which pulses there for as long as it holds. */
  private renewal(casterId: string, recipientId: string, strikeIn: number): void {
    const timed = { startsAt: this.clock + strikeIn, until: this.clock + RENEWING_SECONDS };
    this.extendLook(this.renewals, recipientId, timed, startRenewal);
    this.after(strikeIn, () => {
      const recipient = this.host.body(recipientId);
      if (recipient === undefined) return;
      for (const delay of [0, 0.12]) {
        this.after(delay, () =>
          this.showRing(recipient.node.position, {
            max: 0.9,
            seconds: 0.6,
            width: 0.04,
            color: MOONLIGHT,
            follow: recipientId,
            shape: (k) => ({ radius: 0.5 - 0.15 * easeOut(k), rise: 1.1 * easeOut(k), alpha: 1 - k }),
          }),
        );
      }
      this.showMotes(this.motes.take(), recipientId, { spread: 0.45, rise: 1.2, life: 0.8, size: 0.07, stream: false, color: MOONLIGHT });
      if (casterId !== recipientId)
        this.showRing(this.host.body(casterId)?.node.position ?? recipient.node.position, {
          max: 0.7,
          seconds: 0.3,
          width: LINE_WIDTH,
          color: MOONLIGHT,
          follow: casterId,
          shape: (k) => ({ radius: 0.3 + 0.3 * k, rise: 1, alpha: 0.8 * (1 - k) }),
        });
    });
  }

  /** Radiance: light rises from the Healer and a wave goes out as far as it reaches, lifting each standing dreamer it reaches as it passes. */
  private radiance(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    const reached = areaRecipients(ABILITIES.radiance, caster.node.position, this.abilityBodies());
    this.after(strikeIn, () => {
      const at = this.host.body(casterId)?.node.position ?? caster.node.position;
      for (const [delay, alpha] of [
        [0, 1],
        [0.1, 0.5],
      ] as const) {
        this.after(delay, () =>
          this.showWave(at, {
            radius: RADIANCE_WAVE_RADIUS,
            seconds: RADIANCE_WAVE_SECONDS,
            fadeFrom: RADIANCE_WAVE_SECONDS * 0.6,
            tail: 0.25,
            alpha,
            width: 0.07,
            color: MOONLIGHT,
          }),
        );
      }
      this.showRing(at, {
        max: 1,
        seconds: 0.6,
        width: 0.05,
        color: MOONLIGHT,
        follow: casterId,
        shape: (k) => ({ radius: 0.4 + 0.45 * easeOut(k), rise: 1.4 * easeOut(k), alpha: 1 - k }),
      });
      this.showMotes(this.motes.take(), casterId, { spread: 0.75, rise: 1.8, life: 0.9, size: 0.08, stream: false, color: MOONLIGHT });
      for (const body of reached) {
        if (body.id === casterId) continue;
        this.after(waveArrival(distance(at, body), RADIANCE_WAVE_RADIUS, RADIANCE_WAVE_SECONDS), () => {
          const lit = this.host.body(body.id);
          if (lit !== undefined) this.healLight(body.id, lit.node.position, 1);
          if (lit !== undefined && !this.reducedMotion) this.jolt(body.id).lift = { start: this.clock, meters: RADIANCE_LIFT_METERS };
        });
      }
    });
  }

  /** Calm: two cool ripples draw in to the Healer as the circling hands sink, and a thin cool outline breathes on them while it holds. */
  private calm(casterId: string, strikeIn: number): void {
    this.extendLook(this.calms, casterId, { startsAt: this.clock + strikeIn, until: this.clock + CALMED_SECONDS }, startCalm);
    this.after(strikeIn, () => {
      const at = this.host.body(casterId)?.node.position;
      if (at === undefined) return;
      for (const delay of [0, 0.16]) {
        this.after(delay, () =>
          this.showRing(at, {
            max: 2,
            seconds: 0.6,
            width: 0.05,
            color: CALM_COLOR,
            follow: casterId,
            shape: (k) => ({ radius: 1.8 - 1.45 * easeOut(k), alpha: Math.min(1, k * 4) * (1 - k * k) }),
          }),
        );
      }
    });
  }

  /**
   * The Moonstone's light on a healed body, `strength` times a mend's: a ring swelling from its feet,
   * another rising up through it, and motes of light rising round it.
   */
  private healLight(entityId: string, at: THREE.Vector3, strength: number): void {
    this.showRing(at, {
      max: 1.3 * strength,
      seconds: 0.5,
      width: 0.06,
      color: MOONLIGHT,
      follow: entityId,
      shape: (k) => ({ radius: 0.42 + 0.6 * strength * easeOut(k), alpha: 1 - k }),
    });
    this.showRing(at, {
      max: 0.6,
      seconds: 0.45,
      width: 0.045,
      color: MOONLIGHT,
      follow: entityId,
      shape: (k) => ({ radius: 0.38 - 0.1 * k, rise: CHEST_HEIGHT * 1.4 * easeOut(k), alpha: 0.8 * (1 - k) }),
    });
    this.showMotes(this.motes.take(), entityId, {
      spread: 0.4 + 0.15 * strength,
      rise: 1.1 * strength,
      life: 0.7,
      size: 0.06 + 0.015 * strength,
      stream: false,
      color: MOONLIGHT,
    });
  }

  /**
   * Harm or health that landed with no blow or mend to carry it, which the server tells the dreamer
   * who did it and the dreamer it landed on: it floats over the body at once (`landedText`).
   */
  landed(landed: LandedMessage): void {
    if (this.stalled(this.host.now())) return;
    this.showText(landed.targetId, landedText(landed, this.host.playerId()));
  }

  /** A line of the floating text over the player, as "Health Low" as their Health falls through a fifth. */
  sayOverPlayer(text: CombatText): void {
    const id = this.host.playerId();
    if (id !== undefined && !this.stalled(this.host.now())) this.showText(id, text);
  }

  /** "Evade" over a nightmare that evaded what the player sent it: only the caster reads what landed. */
  private showEvaded(casterId: string, targetId: string): void {
    if (casterId === this.host.playerId()) this.showText(targetId, EVADE_TEXT);
  }

  /**
   * A line of the floating combat text over the body's head, clear of the name the body shows as the
   * line starts, and as large as the plaques are drawn. It fountains out to one side and fades, or,
   * critical, pops and stands still, keeping clear of the lines still showing over any body as far as it
   * can from there (`placeCombatText`). Under reduced motion it stands still and fades, a critical one at
   * its settled size.
   */
  private showText(entityId: string, text: CombatText | undefined): void {
    const over = this.host.body(entityId);
    if (text === undefined || over === undefined) return;
    const line = this.combatTexts.take();
    const showing = this.combatTexts.items.filter((other) => other !== line && this.running.has(other));
    line.overId = entityId;
    line.crit = text.crit;
    line.born = this.clock;
    line.paint(this.host.sayCombatText(text.said), COMBAT_TEXT_COLORS[text.tone]);
    line.renderOrder = (text.crit ? COMBAT_TEXT_ORDER.crit : COMBAT_TEXT_ORDER.line) + (this.combatTextsShown % COMBAT_TEXT_POOL_SIZE) * COMBAT_TEXT_ORDER_STEP;
    this.combatTextsShown += 1;
    const nameReach = this.host.nameReach(entityId);
    const clear = nameReach === 0 ? 0 : COMBAT_TEXT.line / 2;
    /** Where the lines' origin over the body stands now, in the world, which the line keeps for the others to be placed by. */
    const follow = ({ node, headHeight }: EffectBody, meters: number): THREE.Vector3 => {
      const origin = this.textOrigin.copy(node.position);
      origin.y += headHeight;
      origin.addScaledVector(this.screenUp, clear * meters + nameReach);
      line.origin.set(origin.dot(this.screenRight), origin.dot(this.screenUp)).divideScalar(meters);
      return origin;
    };
    const overlayPixel = (): number => OVERLAY_METERS_PER_PIXEL * this.host.overlayScale();
    follow(over, overlayPixel());
    placeCombatText(line, showing, this.reducedMotion);
    this.animate(line, (elapsed) => {
      const body = this.host.body(entityId);
      if (body === undefined) return false;
      const meters = overlayPixel();
      const offset = combatTextOffset(line, elapsed, this.reducedMotion, this.textOffset);
      const size = combatTextScale(line.crit, elapsed, this.reducedMotion) * meters;
      line.position
        .copy(follow(body, meters))
        .addScaledVector(this.screenRight, offset.x * meters)
        .addScaledVector(this.screenUp, offset.y * meters);
      line.scale.set(line.widthPixels * size, line.heightPixels * size, 1);
      line.material.opacity = combatTextOpacity(elapsed);
      return elapsed < COMBAT_TEXT.seconds;
    });
  }

  /**
   * A soft ring and a few motes of light at a renewed body each second while it holds, until it ends
   * or the body falls or goes. Each pulse after the first, which the cast's own sound covers, has
   * its sound booked just before it, and the renewal ending first stops it.
   */
  private tickRenewals(): void {
    for (const [id, renewal] of this.renewals) {
      const body = this.host.body(id);
      if (body === undefined || body.condition === 'fallen' || this.clock >= renewal.until) {
        renewal.booked?.voice?.stop();
        this.renewals.delete(id);
        continue;
      }
      if (this.clock >= renewal.startsAt && (renewal.nextPulse === undefined || this.clock >= renewal.nextPulse)) {
        renewal.nextPulse = (renewal.nextPulse ?? this.clock) + RENEW_PULSE_SECONDS;
        renewal.booked = undefined;
        this.showRing(body.node.position, {
          max: 0.9,
          seconds: 0.8,
          width: 0.04,
          color: MOONLIGHT,
          follow: id,
          shape: (k) => ({ radius: 0.32 + 0.4 * easeOut(k), alpha: 0.65 * (1 - k) }),
        });
        this.showMotes(this.motes.take(), id, { spread: 0.38, rise: 0.95, life: 0.9, size: 0.055, stream: false, color: MOONLIGHT, alpha: 0.7 });
      }
      this.bookPulse(id, renewal);
    }
  }

  /** Books the sound of the renewal's next pulse once it is near, unless the renewal ends first. */
  private bookPulse(id: string, renewal: Renewal): void {
    const at = renewal.nextPulse;
    if (at === undefined || at >= renewal.until || at - this.clock > PULSE_BOOKING_SECONDS || renewal.booked?.at === at) return;
    renewal.booked?.voice?.stop();
    renewal.booked = { at, voice: this.emit({ kind: 'renewalPulse', entityId: id, landsIn: at - this.clock }) };
  }

  /** Forgets each channel's look once it has faded, or once its time is past with neither its landing nor its break arriving, which stops its cast. */
  private tickChannels(): void {
    for (const [id, look] of this.channels) {
      const faded = look.endedAt !== undefined && this.clock - look.endedAt >= CHANNEL_FADE_SECONDS;
      if (!faded && this.clock < look.until) continue;
      look.cast?.stop();
      this.channels.delete(id);
    }
  }

  /**
   * Draws each raise's ring as far round as the raise has gone by now, giving it a mesh when one is
   * free, and casts again for the Healers holding on while any of them adds their pace and no cast
   * sounds: once one ends, or a second after one could not start.
   */
  private tickRaises(): void {
    const now = this.host.now();
    for (const [id, raise] of this.raises) {
      if (this.recasts(raise, now)) {
        raise.cast = this.emit({ kind: 'raiseCast', entityId: id, landsIn: 0, fromStart: true });
        raise.castAtMs = now;
      }
      if (raise.mesh !== undefined && this.running.has(raise.mesh)) continue;
      const mesh = this.takeIdle(this.raiseRingMeshes);
      raise.mesh = mesh;
      if (mesh === undefined) continue;
      const body = this.host.body(id);
      const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
      const radius = (body?.radius ?? SOMNIO_CONSTANTS.playerRadius) * RAISE_RING_RADII + GROUND_RING_WIDTH / 2;
      uniforms['uMax']!.value = radius + GROUND_RING_WIDTH;
      uniforms['uWidth']!.value = GROUND_RING_WIDTH;
      uniforms['uRadius']!.value = radius;
      uniforms['uAlpha']!.value = 0.9;
      uniforms['uTrack']!.value = RAISE_TRACK;
      (uniforms['uColor']!.value as THREE.Color).set(RAISE_COLOR);
      mesh.scale.set(radius + GROUND_RING_WIDTH, radius + GROUND_RING_WIDTH, 1);
      this.animate(mesh, () => {
        const held = this.raises.get(id);
        const at = this.host.body(id)?.node.position;
        if (held?.mesh !== mesh || at === undefined) return false;
        uniforms['uArc']!.value = raiseShownAt(held, (this.host.now() - held.anchoredAtMs) / 1000);
        mesh.position.set(at.x, at.y + GROUND_RING_LIFT, at.z);
        layRing(mesh, this.host.groundSlope?.(at) ?? LEVEL, RAISE_RING_TURN);
        return true;
      });
    }
  }

  /** Whether the raise's cast starts again now: while any Healer holding on adds their pace and no cast sounds, or a second after one could not start. */
  private recasts(raise: RaiseRing, now: number): boolean {
    const elapsed = (now - raise.anchoredAtMs) / 1000;
    if (raise.pausedSeconds?.some((paused) => paused <= elapsed) === false) return false;
    switch (raise.cast?.status) {
      case undefined:
      case 'ended':
      case 'stopped':
        return true;
      case 'skipped':
        return now - raise.castAtMs >= RECAST_MS;
      case 'scheduled':
      case 'playing':
        return false;
    }
  }

  /**
   * Draws each telegraph's area as full as its time says, giving it a mesh when one is free, and
   * ends each that struck or whose caster is driven off or gone. One that struck sounds and flares. It does not
   * flare on the tick that ends a stall, since it struck while the tab was hidden, nor under reduced motion,
   * where its rim does not beat either, nor where the move has a look of its own. A line run down (`runDown`)
   * or a wave (`rollIn`) sounds as it sets off instead, and ends with no flare. A cast stops as its area
   * strikes or ends. A bud's area, drawn from its landing, pink, or green while a dreamer stands in it, ends
   * with no strike: its outcome tells how it filled (`budOutcome`).
   */
  private tickTelegraphs(stalled: boolean): void {
    const now = this.host.now();
    for (const [id, look] of this.telegraphs) {
      const caster = this.host.body(look.casterId);
      const standing = caster !== undefined && caster.condition !== 'fallen';
      const bud = look.kind === 'bud';
      const { runs: ran, rolls } = telegraphOf(look.kind);
      const released = standing && now >= look.untilMs;
      const runs = released && ((ran !== undefined && this.runDown(look, caster, stalled)) || (rolls !== undefined && this.rollIn(look, rolls, stalled)));
      if (!standing || (now >= look.untilMs && !runs)) {
        this.telegraphs.delete(id);
        look.cast?.stop();
        if (standing && look.kind === 'pull') this.pulled = { look, burstAtMs: look.untilMs };
        const strikes = standing && !bud && look.run === undefined;
        if (strikes && look.audible) this.emit({ kind: 'strike', entityId: look.casterId, telegraph: look.kind, landsIn: 0 });
        if (look.kind === 'roar' && strikes) this.roars.set(look.casterId, this.clock);
        look.struck = strikes && !stalled;
        if (look.struck && isDeadly(look.kind)) this.strikeDeadly(look, look.kind);
        // A deadly move's own look strikes in its area's place, and the water itself shows a pull bursting out.
        if (look.struck && !this.reducedMotion && look.kind !== 'pull' && !isDeadly(look.kind)) this.flare(look, look.area);
        else if (look.mesh !== undefined) this.stop(look.mesh);
        continue;
      }
      if (isDeadly(look.kind)) this.showDeadly(id, look, look.kind);
      if (look.mesh !== undefined && this.running.has(look.mesh)) continue;
      const mesh = this.takeIdle(this.telegraphMeshes);
      look.mesh = mesh;
      if (mesh === undefined) continue;
      const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
      const lies = layTelegraph(mesh, look, look.area, (point) => this.groundAt(point));
      uniforms['uSweep']!.value = bud ? 1 : 0;
      uniforms['uFlash']!.value = 0;
      (uniforms['uColor']!.value as THREE.Color).set(TELEGRAPH_COLOR);
      this.animate(mesh, () => {
        const held = this.telegraphs.get(id);
        if (held?.mesh !== mesh || this.host.body(held.casterId) === undefined) return false;
        const nowMs = this.host.now();
        const shownMs = nowMs - held.fillsFromMs;
        mesh.visible = shownMs >= 0;
        const filled = clamp(shownMs / (held.untilMs - held.fillsFromMs), 0, 1);
        uniforms['uFill']!.value = filled;
        // The rim beats faster as the strike nears.
        uniforms['uBeat']!.value = this.reducedMotion ? 0 : 0.5 + 0.5 * Math.sin((shownMs / 1000) * (6 + 10 * filled));
        uniforms['uPassed']!.value = this.passed(held);
        if (bud) (uniforms['uColor']!.value as THREE.Color).set(this.tended(held) ? TENDED_BUD_COLOR : BUD_COLOR);
        mesh.position.copy(lies);
        return true;
      });
    }
  }

  /**
   * The caster runs down its line from its strike on, and answers whether the run is still under way:
   * it plays its run, the line going out behind it (`passed`), sounds as it sets off, and shows on
   * each dreamer drawn standing in the line as its front is drawn reaching them, or went past them
   * since the last frame. The run is over at the line's end, where its caster stands again unless it
   * crashes (`crash`).
   */
  private runDown(look: TelegraphLook, caster: EffectBody, stalled: boolean): boolean {
    const { metersPerSecond, frontMeters } = telegraphOf(look.kind).runs!;
    const now = this.host.now();
    const end = lineLength(look.area) - frontMeters;
    const drawn = alongLine(look, caster.node.position);
    if (look.run === undefined) {
      const left = Math.max(0, end - drawn);
      // Where its caster stood when told of on its way, which is lost once it stands at the line's end.
      const stood = left === 0 ? drawn : drawn - (metersPerSecond * (now - look.untilMs)) / 1000;
      const front = look.underWay ? stood : Number.NEGATIVE_INFINITY;
      look.run = { endsAtMs: now + (left / metersPerSecond) * 1000, met: new Set(), front };
      look.cast?.stop();
      if (look.audible) this.emit({ kind: 'strike', entityId: look.casterId, telegraph: look.kind, landsIn: 0, fromStart: true });
      if (!stalled) this.host.playOneShot(look.casterId, 'charging');
    }
    const { run } = look;
    const before = run.front;
    const under = now < run.endsAtMs;
    // Its body is drawn by the frame's timestamp, which lies before `now`, so its last frame may draw it short of the end.
    const ran = under ? drawn : Math.max(drawn, end);
    run.front = ran;
    if (stalled) return under;
    for (const { id, at, flinches } of this.newlyMet(look, run.met, (point) => runReaches(look, ran, caster.radius, frontMeters, point, before))) {
      this.showSparks(at, look.heading, TRAMPLED_LANDING.sparkScale, { color: TELEGRAPH_COLOR });
      this.hitBody(id, look.heading, TRAMPLED_LANDING, [], id === this.host.playerId(), flinches);
    }
    return under;
  }

  /**
   * A wave rolls up its lanes from its strike on, and answers whether it is still under way: it sounds
   * as it breaks at the tide line, and shows on each dreamer drawn standing in them as its front is
   * drawn reaching them. It is over once it has run out past the beach's far end.
   */
  private rollIn(look: TelegraphLook, rolls: { metersPerSecond: number }, stalled: boolean): boolean {
    const now = this.host.now();
    const { area } = look;
    if (area.shape !== 'lanes') return false;
    if (look.run === undefined) {
      look.run = waveRun(area, rolls, look.untilMs, Number.POSITIVE_INFINITY);
      look.cast?.stop();
      if (look.audible) this.emit({ kind: 'strike', entityId: look.casterId, telegraph: look.kind, landsIn: 0 });
    }
    const { run } = look;
    const before = run.front;
    run.front = waveFront(area.depth, rolls.metersPerSecond, (now - look.untilMs) / 1000);
    const under = now < run.endsAtMs;
    if (!under) this.waved.set(look.casterId, this.clock);
    if (stalled) return under;
    for (const { id, at, flinches } of this.newlyMet(look, run.met, (point) => waveReaches(run.front, before, shoreMeters(area, look, point)))) {
      this.splash(at, WAVE_LANDING.sparkScale);
      this.hitBody(id, UP_THE_BEACH, WAVE_LANDING, [], id === this.host.playerId(), flinches);
    }
    return under;
  }

  /** Each dreamer drawn standing in the area whom what runs through it `reaches` and has not `met` yet, who counts as met from then on. One in a pose does not flinch. */
  private *newlyMet(
    look: TelegraphLook,
    met: Set<string>,
    reaches: (point: Point) => boolean,
  ): Generator<{ id: string; at: THREE.Vector3; flinches: boolean }> {
    for (const [id, body] of this.host.bodies()) {
      const at = body.node.position;
      if (!isDreamer(body) || body.condition === 'fallen' || met.has(id) || !telegraphCovers(look.area, look, at) || !reaches(at)) continue;
      met.add(id);
      yield { id, at, flinches: body.posture?.pose === undefined };
    }
  }

  /** Water bursts up at a point: spray along the way it runs, back, and to either side, and a ring of foam. Under reduced motion only the spray. */
  private splash(at: THREE.Vector3, scale: number): void {
    for (const turn of SPLASH.turns) this.showSparks(at, headingOf(UP_THE_BEACH + turn), scale, { color: SPLASH.color, fall: SPLASH.fall });
    if (this.reducedMotion) return;
    this.host.splash?.(at, 1);
    this.showRing(at, {
      max: scale,
      seconds: SPLASH.seconds,
      width: 0.14,
      color: SPLASH.color,
      shape: (k) => ({ radius: 0.2 + 0.8 * scale * easeOut(k), alpha: 0.8 * (1 - k) }),
    });
  }

  /** What the boss of a beach does to it now: its wave gathering or rolling in, or its pull gathering or just burst out. */
  beachMoves(): BeachMoves | undefined {
    const now = this.host.now();
    for (const look of this.telegraphs.values()) {
      const { kind, lanes, area, run, startsAtMs, untilMs } = look;
      if (area.shape !== 'lanes') continue;
      const gathered = clamp((now - startsAtMs) / (untilMs - startsAtMs), 0, 1);
      if (kind === 'pull') return { spot: look, pull: { lanes, gathered } };
      return { spot: look, wave: { lanes, reach: area.depth, gathered, ...(run === undefined ? {} : { front: run.front }) } };
    }
    if (this.pulled === undefined) return undefined;
    const { look, burstAtMs } = this.pulled;
    const burst = (now - burstAtMs) / 1000;
    if (Sea.surges(burst)) return { spot: look, pull: { lanes: look.lanes, gathered: 1, burst } };
    this.pulled = undefined;
    return undefined;
  }

  /** The share of a line its caster has run past, or of a beach a wave has, which is drawn no more. */
  private passed(look: TelegraphLook): number {
    if (look.area.shape === 'lanes') return look.run === undefined ? 0 : clamp(1 - look.run.front / look.area.depth, 0, 1);
    const caster = look.run === undefined ? undefined : this.host.body(look.casterId);
    return caster === undefined ? 0 : clamp(alongLine(look, caster.node.position) / lineLength(look.area), 0, 1);
  }

  /** Whether a dreamer drawn standing stands in the bud's circle, which would open it if it filled now, and in no area about to strike, which says to leave. */
  private tended(look: TelegraphLook): boolean {
    const radius = TELEGRAPHS.bud.area.radius;
    for (const [, body] of this.host.bodies()) {
      if (!isDreamer(body) || body.condition === 'fallen') continue;
      const at = body.node.position;
      if (distance(at, look) <= radius && !this.struckSoonAt(at)) return true;
    }
    return false;
  }

  /** Whether a move that harms is under way over the point. */
  private struckSoonAt(point: Point): boolean {
    return [...this.telegraphs.values()].some((look) => TELEGRAPHS[look.kind].damage > 0 && telegraphCovers(look.area, look, point));
  }

  /**
   * The look of a move that fells a healthy dreamer in one blow, round its area: it grows more
   * threatening as the warning runs, on wall time as its area fills, plays out its strike, and leaves its
   * trace for a few seconds. It ends with a warning that ends unstruck. Under reduced motion it holds
   * still, growing and fading alone.
   */
  private showDeadly(id: string, look: TelegraphLook, kind: DeadlyKind): void {
    if (look.deadly !== undefined && this.running.has(look.deadly)) return;
    const deadly = this.takeIdle(this.deadlyLooks[kind]);
    look.deadly = deadly;
    if (deadly === undefined) return;
    const floor = this.host.floor?.();
    deadly.lay(
      {
        x: look.x,
        z: look.z,
        groundAt: (point) => this.groundAt(point),
        onFloor: (point) => floor === undefined || rectContains(floor, point),
      },
      GROUND_RING_LIFT,
    );
    let held = look;
    this.animate(deadly, () => {
      held = this.telegraphs.get(id) ?? held;
      const now = this.host.now();
      const waits = this.telegraphs.has(id);
      if (!waits && !held.struck) return false;
      if (deadly instanceof BloomLook) deadly.clearRound(this.dreamersIn(held));
      return deadly.draw({
        gathered: waits ? clamp((now - held.startsAtMs) / (held.untilMs - held.startsAtMs), 0, 1) : 1,
        seconds: Math.max(0, (now - held.startsAtMs) / 1000),
        struck: waits ? undefined : (now - held.untilMs) / 1000,
        still: this.reducedMotion,
      });
    });
  }

  /** Where the dreamers drawn within an area's reach stand, the player's first. */
  private dreamersIn(look: TelegraphLook): Point[] {
    const reach = halfExtent(look.area).x + 1;
    const player = this.host.playerId();
    const points: Point[] = [];
    for (const [id, body] of this.host.bodies()) {
      const at = body.node.position;
      if (!isDreamer(body) || distance(at, look) > reach) continue;
      if (id === player) points.unshift(at);
      else points.push(at);
    }
    return points;
  }

  /** A deadly move strikes: the ground shakes, less the farther off the player stands, and High Noon is told where it met the sea. */
  private strikeDeadly(look: TelegraphLook, kind: DeadlyKind): void {
    const { shakeMeters, shakeSeconds } = DEADLY[kind];
    const player = this.host.playerId();
    const at = player === undefined ? undefined : this.host.body(player)?.node.position;
    const past = at === undefined ? 0 : Math.max(0, distance(at, look) - halfExtent(look.area).x);
    this.addShake(shakeMeters * clamp(1 - past / SHAKE_REACH_METERS, 0, 1), shakeSeconds);
    if (!(look.deadly instanceof NoonLook)) return;
    const reach = halfExtent(look.area).x;
    const [west, middle, east] = [-reach, 0, reach].map((x) => this.host.shoreAt?.(look.x + x));
    if (west === undefined || middle === undefined || east === undefined) return;
    look.deadly.shoreAt({ z: middle - look.z, slope: (east - west) / (2 * reach) });
  }

  /** How brightly the light a boss carries burns, 1 at rest: low while it lies spent, and rising as it calls High Noon down. */
  coreGlow(entityId: string): number {
    const slump = this.slumps.get(entityId);
    if (slump?.stage === 'entering' || slump?.stage === 'holding') return CORE_GLOW.spent;
    const now = this.host.now();
    for (const { casterId, kind, startsAtMs, untilMs } of this.telegraphs.values()) {
      if (casterId === entityId && kind === 'noon') return 1 + (CORE_GLOW.noon - 1) * clamp((now - startsAtMs) / (untilMs - startsAtMs), 0, 1);
    }
    return 1;
  }

  /** A boss's wave that caught no one breaks on it, in spray and foam on every side. */
  private waveBreaks(entityId: string): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    const at = body.node.position;
    this.addShake(WAVE_LANDING.shakeMeters);
    for (let turn = 0; turn < 360; turn += 60) this.showSparks(at, headingOf(turn), 3, { color: SPLASH.color, fall: 0.6, height: 0.7 });
    if (this.reducedMotion) return;
    this.host.splash?.(at, 2.4);
    this.showRing(at, { max: 3, seconds: 0.8, width: 0.5, color: SPLASH.color, shape: (k) => ({ radius: 0.6 + 2.4 * easeOut(k), alpha: 0.6 * (1 - k) }) });
  }

  /**
   * A struck area's flare: the whole area flashes and fades over `TELEGRAPH_FLARE_SECONDS`, and round
   * a circle or a ring a ring swells from inside its rim to past it, fading. A line has no rim to
   * swell round, so its flash alone runs its length.
   */
  private flare(look: TelegraphLook, area: TelegraphArea): void {
    const mesh = look.mesh;
    if (mesh !== undefined) {
      const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
      uniforms['uFill']!.value = 1;
      this.animate(mesh, (elapsed) => {
        const k = elapsed / TELEGRAPH_FLARE_SECONDS;
        uniforms['uFlash']!.value = Math.max(0, 1 - k);
        return k < 1;
      });
    }
    if (area.shape === 'line' || area.shape === 'lanes') return;
    const radius = area.radius;
    this.showRing(new THREE.Vector3(look.x, this.groundAt(look), look.z), {
      max: radius * 1.2,
      seconds: TELEGRAPH_FLARE_SECONDS,
      width: 0.12,
      color: TELEGRAPH_COLOR,
      shape: (k) => ({ radius: radius * (0.85 + 0.3 * easeOut(k)), alpha: 1 - k }),
    });
  }

  /**
   * Moves each spent boss's slump on by the clock: down at `entersAt`, sounding where it was just laid
   * and no whole flight of buds opened with it, held at `holdsAt`, and up at `recoversAt`. A stage
   * reached late, as after a stall, starts as far into its clip as it is late. A boss driven off or
   * gone ends it, and so does its time.
   */
  private tickSlumps(): void {
    for (const [id, slump] of this.slumps) {
      const body = this.host.body(id);
      if (body === undefined || body.condition === 'fallen' || this.clock >= slump.until) {
        this.slumps.delete(id);
        continue;
      }
      const into = (at: number) => -(this.clock - at);
      if (slump.stage === 'waiting' && this.clock >= slump.entersAt) {
        if (slump.sounds && this.clock - (this.fullBlooms.get(id) ?? Number.NEGATIVE_INFINITY) > FULL_BLOOM_WINDOW_SECONDS) {
          this.emit({ kind: 'spent', entityId: id, landsIn: 0, fromStart: true });
        }
        slump.stage = 'entering';
        if (this.clock < slump.holdsAt) this.host.playOneShot(id, slump.way.oneShot, into(slump.entersAt) - slump.way.from);
      }
      if (slump.stage === 'entering' && this.clock >= slump.holdsAt && this.clock < slump.recoversAt) {
        slump.stage = 'holding';
        this.host.playOneShot(id, 'spentHold', into(slump.holdsAt));
      }
      if ((slump.stage === 'entering' || slump.stage === 'holding') && this.clock >= slump.recoversAt) {
        slump.stage = 'recovering';
        this.host.playOneShot(id, 'spentRecover', into(slump.recoversAt));
      }
      if (slump.stage === 'recovering' && this.clock >= slump.recoversAt + this.slumpSeconds(id, 'spentRecover')) slump.stage = 'over';
    }
  }

  /**
   * Ends each looped one-shot that nothing holds any longer: a run once no charge of the body's is run,
   * a held slump once its slump is gone, however either ended. A body driven off keeps its own until its
   * fall takes over.
   */
  private endLoops(): void {
    for (const [id, body] of this.host.bodies()) {
      const oneShot = this.host.oneShotOf?.(id);
      if (oneShot === undefined || !LOOPED_ONE_SHOTS.has(oneShot) || body.condition === 'fallen') continue;
      if (oneShot === 'charging' ? !this.isCharging(id) : !this.slumps.has(id)) this.host.endOneShot(id);
    }
  }

  private isCharging(casterId: string): boolean {
    return [...this.telegraphs.values()].some((look) => look.casterId === casterId && telegraphOf(look.kind).runs !== undefined && look.run !== undefined);
  }

  /**
   * Draws each bud flung: hidden until it leaves its boss's hand, flying to its point, then growing
   * through its model's `Idle` so the clip ends as it fills, its swell sounding once over the last of
   * that for the first of a flight, from its landing at the earliest. An outcome plays its clip on (`budOutcome`), and the bud goes once
   * a flower has been held or a burst has run out. One whose boss is driven off or gone before its
   * outcome, or whose outcome never comes, goes. Under reduced motion it lands at once, with no
   * flight.
   */
  private tickBuds(dt: number, stalled: boolean): void {
    const now = this.host.now();
    for (const [id, bud] of this.buds) {
      const caster = this.host.body(bud.casterId);
      const outcome = bud.outcome;
      const gone =
        outcome === undefined
          ? caster === undefined || caster.condition === 'fallen' || now > bud.fillsAtMs + BUD_OUTCOME_WAIT_SECONDS * 1000
          : stalled || now - outcome.atMs > (outcome.kind === 'opened' ? BUD_BLOOM_HOLD_SECONDS : this.burstLeft(bud)) * 1000;
      if (gone) {
        this.dropBud(id, bud);
        continue;
      }
      if (bud.first && !bud.swelled && outcome === undefined && now >= bud.landsAtMs) {
        const swellSeconds = this.budIdleSeconds(bud);
        const fillsIn = (bud.fillsAtMs - now) / 1000;
        if (fillsIn <= swellSeconds) {
          bud.swelled = true;
          if (!stalled)
            bud.swell = this.emit({ kind: 'bud', entityId: id, bossId: bud.casterId, moment: 'swell', landsIn: fillsIn - swellSeconds, fromStart: true });
        }
      }
      if (now < bud.releaseAtMs) continue;
      bud.holder ??= this.wearBud();
      const holder = bud.holder;
      const body = this.budBody(bud);
      if (holder === undefined || body === undefined) continue;
      holder.visible = true;
      const k = this.reducedMotion ? 1 : clamp((now - bud.releaseAtMs) / (bud.landsAtMs - bud.releaseAtMs), 0, 1);
      const ground = this.groundAt(bud);
      const from = caster?.node.position ?? new THREE.Vector3(bud.x, ground, bud.z);
      holder.position.set(from.x + (bud.x - from.x) * k, from.y + (ground - from.y) * k + (1 - k) * (BUD_THROW_HEIGHT + 6 * k), from.z + (bud.z - from.z) * k);
      holder.rotation.y = headingRadians(bud.heading);
      if (outcome === undefined) {
        const idle = body.clip('Idle');
        if (idle !== undefined) {
          const action = body.mixer.clipAction(idle);
          action.play();
          action.paused = true;
          action.time = clamp(idle.duration - (bud.fillsAtMs - now) / 1000, 0, idle.duration);
        }
        body.mixer.update(0);
      } else body.mixer.update(dt);
    }
  }

  /** How long a bud's model grows through its `Idle`, which its swell sounds over. */
  private budIdleSeconds(bud: BudLook): number {
    return this.budBody(bud)?.clip('Idle')?.duration ?? BUD_SWELL_SECONDS;
  }

  /** How long a burst bud's clip runs on past its crack. */
  private burstLeft(bud: BudLook): number {
    return Math.max(0, (this.budBody(bud)?.clip('Burst')?.duration ?? BUD_BURST_CRACK_SECONDS) - BUD_BURST_CRACK_SECONDS);
  }

  private groundAt(point: Point): number {
    return this.host.groundHeight(point);
  }

  /** The model a bud wears, or `undefined` while it wears none. */
  private budBody(bud: BudLook): BudBody | undefined {
    return bud.holder === undefined ? undefined : this.budBodies.get(bud.holder);
  }

  /** A free bud holder with its model put in, or `undefined` while none is free or the model is not loaded. */
  private wearBud(): THREE.Group | undefined {
    const holder = this.budHolders.takeFree((item) => this.worn.has(item));
    if (holder === undefined) return undefined;
    if (!this.budBodies.has(holder)) {
      const loaded = this.host.budModel?.();
      if (loaded === undefined) return undefined;
      holder.add(loaded.model);
      this.budBodies.set(holder, {
        model: loaded.model,
        mixer: new THREE.AnimationMixer(loaded.model),
        clip: (name) => loaded.clips.find((clip) => clip.name === name),
      });
    }
    this.worn.add(holder);
    return holder;
  }

  private dropBud(id: string, bud: BudLook): void {
    bud.swell?.stop();
    if (bud.holder !== undefined) {
      bud.holder.visible = false;
      this.budBody(bud)?.mixer.stopAllAction();
      this.worn.delete(bud.holder);
    }
    this.buds.delete(id);
  }

  /**
   * Draws each boss's fight state, each boon, and Cold Grasp on the body that holds it. Over the body's own
   * surface, through its flash hull, a sheen in the look's color, which a blow's white flash and a veil's mist
   * each take over while they show: Hungry's one pale flicker as it is laid, else Cold Grasp's frost, brighter
   * for a moment as it is laid, else Royal Jelly's gold breathing once a second, else Gorged's amber or Taste
   * of Blood's red growing with its stacks, else Overgrown's dark green. Its outline is drawn in
   * `tickOutlines`. Beside them, Cold Grasp's flakes fall from the nightmare's head, Royal Jelly's motes rise
   * round the dreamer, a stacked look's glow breathes at its bone at the elites' auras' pace, and Overgrown's
   * sprigs grow from Ver's bones. Each fades in and out by its seconds, and under reduced motion the flakes and
   * the motes show none and the glow and the sheen hold still.
   */
  private tickBodyLooks(): void {
    const ids = new Set([
      ...this.colds.keys(),
      ...this.jellies.keys(),
      ...this.hungers.keys(),
      ...this.stacked.keys(),
      ...this.overgrowns.keys(),
      ...this.tinted,
    ]);
    for (const id of ids) {
      const body = this.host.body(id);
      const stacked = this.stacked.get(id);
      if (stacked?.stacks.size === 0) stacked.until = Math.min(stacked.until, this.clock);
      const cold = this.endedLook(this.colds, id, this.flakes);
      const jelly = this.endedLook(this.jellies, id, this.jellyMotes);
      const stackedLook = this.endedLook(this.stacked, id, this.glows);
      const overgrown = this.endedLook(this.overgrowns, id, this.sprigSets);
      let hunger = this.hungers.get(id);
      if (hunger !== undefined && this.clock >= hunger.until) {
        this.hungers.delete(id);
        hunger = undefined;
      }
      if (body === undefined) {
        this.tinted.delete(id);
        continue;
      }
      const shown = body.condition !== 'fallen';
      const tint = shown ? this.bodyTint(hunger, cold, jelly, stackedLook, overgrown) : undefined;
      const flashing = this.jolts.get(id)?.flash !== undefined;
      const veiled = this.veils.has(id);
      if (!flashing && !veiled) {
        const hulls = tint === undefined && !this.tinted.has(id) ? undefined : this.hullsFor(id, body);
        if (hulls !== undefined) {
          hulls.flashMaterial.color.set(tint?.color ?? WHITE);
          hulls.flashMaterial.opacity = tint?.opacity ?? 0;
          for (const mesh of hulls.flash) mesh.visible = tint !== undefined;
        }
      }
      if (tint === undefined) this.tinted.delete(id);
      else this.tinted.add(id);
      this.showFlakes(body, cold, shown);
      this.showJellyMotes(body, shown ? jelly : undefined);
      this.showStackedGlow(body, shown ? stackedLook : undefined);
      this.showSprigs(body, shown ? overgrown : undefined);
    }
  }

  /** A look of `looks` on the body while it shows, its extra taken from `pool` when free; one ended gives its extra back and is gone. */
  private endedLook<T extends BodyLook>(looks: Map<string, T>, id: string, pool: EffectPool<THREE.Object3D>): T | undefined {
    const look = looks.get(id);
    if (look === undefined) return undefined;
    if (this.clock >= look.until || this.host.body(id) === undefined) {
      if (look.extra !== undefined) this.release(look.extra);
      looks.delete(id);
      return undefined;
    }
    look.extra ??= this.wear(pool);
    return this.clock >= look.startsAt ? look : undefined;
  }

  private wear(pool: EffectPool<THREE.Object3D>): THREE.Object3D | undefined {
    const item = pool.takeFree((candidate) => this.worn.has(candidate));
    if (item !== undefined) this.worn.add(item);
    return item;
  }

  private release(item: THREE.Object3D): void {
    item.visible = false;
    this.worn.delete(item);
  }

  /** The outline a boon or a boss's fight state shown draws round its body: its color, its width in meters, and its opacity. */
  private lookOutline(shown: Timed, jelly: BodyLook | undefined, stackedLook: Stacked | undefined): [number, number, number] {
    if (shown === jelly) return [JELLY.edge, 0.016 + 0.005 * this.jellyPulse(shown), 0.82];
    if (shown === stackedLook) {
      const { color, base, perStack, opacity } = STACKED[stackedLook.kind].edge;
      return [color, base + perStack * stacksOf(stackedLook), opacity];
    }
    return [OVERGROWN.edge, 0.03, 0.82];
  }

  /** How far a body look shows: in over its first `BODY_LOOK_IN_SECONDS`, out over its last `BODY_LOOK_OUT_SECONDS`. */
  private lookFade(look: Timed): number {
    return clamp(Math.min((this.clock - look.startsAt) / BODY_LOOK_IN_SECONDS, (look.until - this.clock) / BODY_LOOK_OUT_SECONDS), 0, 1);
  }

  /** The sheen a body's looks draw over it now, the first that shows of Hungry's flicker, Cold Grasp, Royal Jelly, a stacked look, and Overgrown. */
  private bodyTint(
    hunger: Hunger | undefined,
    cold: BodyLook | undefined,
    jelly: BodyLook | undefined,
    stackedLook: Stacked | undefined,
    overgrown: BodyLook | undefined,
  ): { color: number; opacity: number } | undefined {
    const age = (look: Timed) => this.clock - look.startsAt;
    if (hunger?.flickers === true && age(hunger) < HUNGRY.seconds) {
      return { color: HUNGRY.tint, opacity: (this.reducedMotion ? 0.3 : 0.63) * (1 - age(hunger) / HUNGRY.seconds) ** 1.4 };
    }
    if (cold !== undefined) {
      const laid = Math.max(0, 1 - age(cold) / FROST.firstSeconds);
      return { color: FROST.tint, opacity: (FROST.sheen + (FROST.firstSheen - FROST.sheen) * laid) * this.coldFade(cold) };
    }
    if (jelly !== undefined) return { color: JELLY.tint, opacity: (0.21 + 0.14 * this.jellyPulse(jelly)) * this.lookFade(jelly) };
    if (stackedLook !== undefined) {
      const { tint, sheen } = STACKED[stackedLook.kind];
      return { color: tint, opacity: (sheen.base + sheen.perStack * stacksOf(stackedLook)) * this.lookFade(stackedLook) };
    }
    if (overgrown !== undefined) return { color: OVERGROWN.tint, opacity: 0.38 * this.lookFade(overgrown) };
    return undefined;
  }

  /** Royal Jelly's pulse, once a second from when it was laid, as Renewal's light pulses: whole at each beat, easing off before the next. Steady under reduced motion. */
  private jellyPulse(jelly: Timed): number {
    return this.reducedMotion ? 0.35 : (1 - ((this.clock - jelly.startsAt) % JELLY.pulseSeconds) / JELLY.pulseSeconds) ** 3;
  }

  /** A stacked look's breath, the elites' auras' slow cycle; whole under reduced motion. */
  private stackedBreath(stackedLook: Timed): number {
    return this.reducedMotion ? 1 : 0.85 + 0.15 * Math.cos(((this.clock - stackedLook.startsAt) * 2 * Math.PI) / AURA_PULSE_SECONDS);
  }

  /**
   * Royal Jelly's motes, rising round the dreamer from their shins to past their head, each on
   * its own beat of a second, swirling as they rise. None show under reduced motion.
   */
  private showJellyMotes(body: EffectBody, jelly: BodyLook | undefined): void {
    const group = jelly?.extra;
    if (group === undefined) return;
    group.visible = !this.reducedMotion;
    if (!group.visible) return;
    body.jolt.getWorldPosition(group.position);
    const fade = this.lookFade(jelly!);
    const age = this.clock - jelly!.startsAt;
    const radius = body.radius + JELLY_MOTE_REACH;
    group.children.forEach((mote, index) => {
      const k = (age + index * 0.157) % 1;
      const angle = index * 2.4 + k * 0.42;
      mote.position.set(Math.sin(angle) * radius, body.headHeight * (JELLY_MOTE_FROM + JELLY_MOTE_RISE * k), Math.cos(angle) * radius);
      ((mote as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.85 * fade * Math.sin(Math.PI * k);
    });
  }

  /** A stacked look's glow at its bone, or at the body's middle on a model without it, wider and brighter with each stack. */
  private showStackedGlow(body: EffectBody, stackedLook: Stacked | undefined): void {
    const glow = stackedLook?.extra as THREE.Mesh | undefined;
    if (glow === undefined) return;
    glow.visible = true;
    const { bone: boneName, glow: shines } = STACKED[stackedLook!.kind];
    const bone = body.modelHolder.getObjectByName(boneName);
    if (bone !== undefined) bone.getWorldPosition(glow.position);
    else body.jolt.getWorldPosition(glow.position).setY(body.node.position.y + body.headHeight / 2);
    const stacks = stacksOf(stackedLook!);
    const fade = this.lookFade(stackedLook!);
    const breath = this.stackedBreath(stackedLook!);
    glow.scale.setScalar((1.02 + 0.32 * stacks) * (0.92 + 0.08 * breath) * fade);
    const material = glow.material as THREE.MeshBasicMaterial;
    material.color.set(shines.color);
    material.opacity = (shines.base + shines.perStack * stacks) * breath * fade;
  }

  /**
   * Overgrown's sprigs, a pair from each of Ver's collars, forearms, and hands, her chest, and her
   * head, standing out to either side as she faces and leaning out. A sprig whose bone the model
   * lacks shows none. They grow in and wither with the look, whole under reduced motion.
   */
  private showSprigs(body: EffectBody, overgrown: BodyLook | undefined): void {
    const set = overgrown?.extra;
    if (set === undefined) return;
    set.visible = true;
    const fade = this.lookFade(overgrown!);
    const facing = body.modelHolder.getWorldQuaternion(new THREE.Quaternion());
    const offset = new THREE.Vector3();
    let index = 0;
    for (const side of [-1, 1]) {
      for (const anchor of SPRIG_ANCHORS) {
        const sprig = set.children[index++] as THREE.Mesh;
        const bone = body.modelHolder.getObjectByName(anchor.sided ? anchor.bone + (side < 0 ? 'R' : 'L') : anchor.bone);
        sprig.visible = bone !== undefined;
        if (bone === undefined) continue;
        bone.getWorldPosition(sprig.position).add(offset.set(side * anchor.reach, anchor.height, 0.025).applyQuaternion(facing));
        sprig.quaternion.copy(facing);
        sprig.rotateZ(-side * anchor.lean);
        sprig.scale.setScalar(anchor.scale * (this.reducedMotion ? 1 : fade));
        (sprig.material as THREE.MeshBasicMaterial).opacity = fade;
      }
    }
  }

  /**
   * The shards a Cold Grasp bursts off its nightmare as the bolt that lays it lands, and a ring of
   * frost swelling round its middle. Under reduced motion the ring fades where it stands, and no shard
   * flies.
   */
  private frostBurst(entityId: string): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    this.showRing(body.node.position, {
      max: 0.9,
      seconds: 0.3,
      width: 0.06,
      color: FROST.edge,
      follow: entityId,
      shape: (k) => ({ radius: this.reducedMotion ? 0.6 : 0.3 + 0.45 * easeOut(k), rise: body.headHeight * 0.45, alpha: 1 - k }),
    });
    if (this.reducedMotion) return;
    this.showMotes(this.motes.take(), entityId, {
      spread: 0.55,
      rise: 0.35,
      life: 0.45,
      size: 0.07,
      stream: false,
      color: FROST.edge,
      from: body.headHeight * 0.5,
    });
  }

  /**
   * Cold Grasp's flakes, falling from the nightmare's head while it holds and fading out with it.
   * None fall under reduced motion, nor off a nightmare driven off.
   */
  private showFlakes(body: EffectBody, cold: BodyLook | undefined, shown: boolean): void {
    const flakes = cold?.extra as THREE.Mesh | undefined;
    if (flakes === undefined) return;
    flakes.visible = shown && !this.reducedMotion;
    if (!flakes.visible) return;
    const uniforms = (flakes.material as THREE.ShaderMaterial).uniforms;
    uniforms['uSpread']!.value = 0.32;
    uniforms['uRise']!.value = -0.9 * body.headHeight;
    uniforms['uLife']!.value = 1.1;
    uniforms['uSize']!.value = 0.045;
    uniforms['uStream']!.value = 1;
    (uniforms['uColor']!.value as THREE.Color).set(FROST.edge);
    uniforms['uT']!.value = this.clock - cold!.startsAt;
    uniforms['uAlpha']!.value = clamp((cold!.until - this.clock) / FROST.outSeconds, 0, 1);
    flakes.position.set(body.node.position.x, body.node.position.y + 0.95 * body.headHeight, body.node.position.z);
  }

  /** How far Cold Grasp shows on its nightmare: in over its first `FROST.inSeconds`, out over its last `FROST.outSeconds`. */
  private coldFade(cold: Timed): number {
    return clamp((this.clock - cold.startsAt) / FROST.inSeconds, 0, 1) * clamp((cold.until - this.clock) / FROST.outSeconds, 0, 1);
  }

  /**
   * Motes of light round a body, rising and fading from `from` over its feet: a burst rises once, a
   * stream keeps rising for as long as `strength` answers above 0, at that share of its brightness. A
   * negative rise sinks them.
   */
  private showMotes(
    mesh: THREE.Mesh,
    entityId: string,
    motes: { spread: number; rise: number; life: number; size: number; stream: boolean; color: number; alpha?: number; from?: number },
    strength: () => number = () => 1,
  ): void {
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    uniforms['uSpread']!.value = motes.spread;
    uniforms['uRise']!.value = motes.rise;
    uniforms['uLife']!.value = motes.life;
    uniforms['uSize']!.value = motes.size;
    uniforms['uStream']!.value = motes.stream ? 1 : 0;
    (uniforms['uColor']!.value as THREE.Color).set(motes.color);
    const origin = this.host.body(entityId)?.node.position.clone();
    this.animate(mesh, (elapsed) => {
      const feet = this.host.body(entityId)?.node.position ?? origin;
      const shown = strength();
      if (feet === undefined || shown <= 0) return false;
      mesh.position.set(feet.x, feet.y + (motes.from ?? 0.1), feet.z);
      uniforms['uT']!.value = elapsed;
      uniforms['uAlpha']!.value = (motes.alpha ?? 1) * shown;
      return motes.stream || elapsed < motes.life * MOTE_LONGEST_LIFE;
    });
  }

  /** A beam from one body's hand to another's chest, its light flowing toward the second, for as long as `strength` answers above 0. */
  private showBeam(mesh: THREE.Mesh, fromId: string, toId: string, color: number, strength: () => number): void {
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    (uniforms['uColor']!.value as THREE.Color).set(color);
    this.animate(mesh, (elapsed) => {
      const from = this.host.body(fromId);
      const to = this.host.body(toId);
      const shown = strength();
      if (from === undefined || to === undefined || shown <= 0) return false;
      (uniforms['uFrom']!.value as THREE.Vector3).set(from.node.position.x, from.node.position.y + from.headHeight * 0.6, from.node.position.z);
      (uniforms['uTo']!.value as THREE.Vector3).set(to.node.position.x, to.node.position.y + CHEST_HEIGHT * 0.8, to.node.position.z);
      uniforms['uT']!.value = elapsed;
      uniforms['uAlpha']!.value = shown * Math.min(1, elapsed / 0.15);
      return true;
    });
  }

  /** The bodies round the caster as an area ability's rules see them, where they are drawn. */
  private abilityBodies(): (AbilityBody & { id: string })[] {
    return [...this.host.bodies()].map(([id, body]) => ({ id, ...abilityBody(body, body.node.position) }));
  }

  private jolt(entityId: string): Jolt {
    let jolt = this.jolts.get(entityId);
    if (jolt === undefined) {
      jolt = { frozenUntil: Number.NEGATIVE_INFINITY, flash: undefined, knock: undefined, lift: undefined };
      this.jolts.set(entityId, jolt);
    }
    return jolt;
  }

  /** The hit-pause: the bodies' clips hold for a moment. Not under reduced motion. */
  private freeze(entityIds: readonly string[], ms: number): void {
    if (this.reducedMotion) return;
    for (const id of entityIds) {
      if (this.host.body(id) === undefined) continue;
      const jolt = this.jolt(id);
      jolt.frozenUntil = Math.max(jolt.frozenUntil, this.clock + ms / 1000);
    }
  }

  /** The body is knocked a little the way the blow travels and tips with it. Not one in its bed, nor under reduced motion. */
  private knock(entityId: string, heading: Heading, meters: number): void {
    if (this.reducedMotion || this.host.liesInBed?.(entityId) === true) return;
    this.jolt(entityId).knock = { elapsed: 0, heading, meters };
  }

  /**
   * Shakes the camera `meters` along each of the screen's axes, falling to 1/e of that every `decay` seconds. A
   * shake under way that is as hard or harder goes on in its place.
   */
  private addShake(meters: number, decay = SHAKE_DECAY_SECONDS): void {
    if (this.reducedMotion || meters <= this.shakeAmplitude) return;
    this.shakeAmplitude = meters;
    this.shakeDecay = decay;
  }

  /** The flash, the knock out fast and back slow, held through the hit-pause, and the lift with its stretch. */
  private tickJolts(dt: number): void {
    for (const [id, jolt] of this.jolts) {
      const body = this.host.body(id);
      if (body === undefined) {
        this.jolts.delete(id);
        continue;
      }
      const frozen = this.clock < jolt.frozenUntil;
      if (jolt.flash !== undefined) {
        const k = (this.clock - jolt.flash.start) / jolt.flash.seconds;
        this.setFlash(id, body, k >= 1 ? 0 : jolt.flash.strength * (1 - k) ** 1.4, jolt.flash.color);
        if (k >= 1) jolt.flash = undefined;
      }
      // The node carries no yaw, so the jolt moves along the ground as the blow travels, and tips
      // about the axis across it, leaning the top of the body the same way.
      let along: Point = { x: 0, z: 0 };
      let shove = 0;
      let tilt = 0;
      const knock = jolt.knock;
      if (knock !== undefined) {
        if (!frozen) knock.elapsed += dt;
        const t = knock.elapsed;
        const k = t < KNOCK_OUT_SECONDS ? easeOut(t / KNOCK_OUT_SECONDS) : Math.max(0, 1 - (t - KNOCK_OUT_SECONDS) / KNOCK_BACK_SECONDS) ** 2;
        along = headingVector(knock.heading);
        shove = knock.meters * k;
        tilt = KNOCK_TILT * k * (knock.meters / KNOCK_METERS);
        if (t > KNOCK_OUT_SECONDS + KNOCK_BACK_SECONDS) jolt.knock = undefined;
      }
      let lift = 0;
      let stretch = 1;
      if (jolt.lift !== undefined) {
        const k = (this.clock - jolt.lift.start) / RALLY_LIFT_SECONDS;
        if (k >= 1) jolt.lift = undefined;
        else {
          lift = jolt.lift.meters * Math.sin(k * Math.PI);
          stretch = 1 + 0.08 * Math.sin(k * Math.PI);
        }
      }
      body.jolt.position.set(along.x * shove, lift, along.z * shove);
      body.jolt.rotation.set(along.z * tilt, 0, -along.x * tilt);
      body.jolt.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
      if (!frozen && jolt.flash === undefined && jolt.knock === undefined && jolt.lift === undefined) {
        resetJolt(body.jolt);
        this.jolts.delete(id);
      }
    }
  }

  /**
   * A body's one outline, a brace's, a calm's, Cold Grasp's, a curse's, Creeping Dark's, or a fight
   * state's, in that order. A brace's pops on in white, flickers a little, swells when the brace takes
   * a blow, and fades as the brace ends. A calm's is a thin cool line that breathes slowly, and a
   * weakened nightmare's a thinner, dimmer violet one, each steady under reduced motion and fading as
   * its effect ends. Cold Grasp's is icy, growing in as it is laid, and Creeping Dark's a thin deep
   * violet, fading in as it takes hold, each fading out as its effect ends. Royal Jelly's is soft gold,
   * swelling with its pulse. Gorged's is amber and Taste of Blood's red, each thicker with each stack, and
   * Overgrown's is leaf green. Each of these fades in and out with its look.
   */
  private tickOutlines(): void {
    const ids = [
      ...this.braces.keys(),
      ...this.calms.keys(),
      ...this.colds.keys(),
      ...this.weakens.keys(),
      ...this.darks.keys(),
      ...this.jellies.keys(),
      ...this.stacked.keys(),
      ...this.overgrowns.keys(),
    ];
    for (const id of new Set(ids)) {
      const body = this.host.body(id);
      const hulls = body === undefined ? undefined : this.hullsFor(id, body);
      const brace = this.braces.get(id);
      const calm = this.calms.get(id);
      const cold = this.colds.get(id);
      const weaken = this.weakens.get(id);
      const dark = this.darks.get(id);
      if (brace !== undefined && this.clock >= brace.until) this.braces.delete(id);
      if (calm !== undefined && this.clock >= calm.until) this.calms.delete(id);
      const shows = (look: Timed | undefined): look is Timed => look !== undefined && this.clock >= look.startsAt && this.clock < look.until;
      const jelly = this.jellies.get(id);
      const stackedLook = this.stacked.get(id);
      const overgrown = this.overgrowns.get(id);
      const shown = [brace, calm, cold, weaken, dark, jelly, stackedLook, overgrown].find(shows);
      for (const mesh of hulls?.outline ?? []) mesh.visible = shown !== undefined && body?.condition !== 'fallen';
      if (shown === undefined || hulls === undefined) continue;
      if (shown === jelly || shown === stackedLook || shown === overgrown) {
        const fade = this.lookFade(shown);
        const [edge, meters, opacity] = this.lookOutline(shown, jelly, stackedLook);
        hulls.outlineMaterial.color.set(edge);
        hulls.thickness.value = meters * hulls.unitsPerMeter * fade;
        hulls.outlineMaterial.opacity = opacity * fade;
        continue;
      }
      const intro = Math.min(1, (this.clock - shown.startsAt) / 0.2);
      const outro = Math.min(1, (shown.until - this.clock) / 0.3);
      if (shown === calm) {
        hulls.outlineMaterial.color.set(CALM_COLOR);
        hulls.thickness.value = CALM_THICKNESS * hulls.unitsPerMeter * intro;
        hulls.outlineMaterial.opacity = (this.reducedMotion ? 0.55 : 0.45 + 0.2 * Math.sin(this.clock * 2.2)) * outro;
        continue;
      }
      if (shown === weaken) {
        hulls.outlineMaterial.color.set(DREAM_COLOR);
        hulls.thickness.value = WEAKEN_THICKNESS * hulls.unitsPerMeter * intro;
        hulls.outlineMaterial.opacity = (this.reducedMotion ? 0.4 : 0.32 + 0.12 * Math.sin(this.clock * 1.6)) * outro;
        continue;
      }
      if (shown === cold) {
        hulls.outlineMaterial.color.set(FROST.edge);
        hulls.thickness.value = FROST.outlineMeters * hulls.unitsPerMeter * Math.min(1, (this.clock - shown.startsAt) / FROST.inSeconds);
        hulls.outlineMaterial.opacity = FROST.outlineOpacity * Math.min(1, (shown.until - this.clock) / FROST.outSeconds);
        continue;
      }
      if (shown === dark) {
        hulls.outlineMaterial.color.set(DARK.edge);
        hulls.thickness.value = DARK.outlineMeters * hulls.unitsPerMeter;
        hulls.outlineMaterial.opacity = DARK.outlineOpacity * this.darkFade(shown);
        continue;
      }
      const pop = intro < 1 && !this.reducedMotion ? 1 + 0.5 * Math.sin(intro * Math.PI) : 1;
      const pulse = Math.max(0, 1 - (this.clock - brace!.pulseAt) / 0.25);
      const flicker = this.reducedMotion ? 0.85 : 0.75 + 0.2 * Math.sin(this.clock * 6);
      hulls.outlineMaterial.color.set(WHITE);
      hulls.thickness.value = BRACE_THICKNESS * hulls.unitsPerMeter * intro * pop * (1 + 0.8 * pulse);
      hulls.outlineMaterial.opacity = flicker * outro + 0.25 * pulse;
    }
  }

  /**
   * Ward: the casting hand reaches out, a violet flick leaps to whom it lands on unless that is the
   * Mystic, and a faceted shell forms round them facet by facet, which holds while the ward does.
   * A ward put on again is whole again. One put on a used-up ward forms once the other has flown apart.
   */
  private ward(casterId: string, recipientId: string, strikeIn: number): void {
    const until = this.clock + WARDED_SECONDS;
    const ward = this.wards.get(recipientId);
    if (ward === undefined || ward.spent || ward.shatterAt !== undefined) {
      this.renewWard(recipientId, ward, { startsAt: this.clock + strikeIn, until });
    } else {
      Object.assign(ward, { until: Math.max(ward.until, until), cracks: 0 });
    }
    this.castFlick(casterId, recipientId, strikeIn);
    this.after(strikeIn, () => {
      const recipient = this.host.body(recipientId);
      if (recipient === undefined) return;
      this.showRing(recipient.node.position, {
        max: 1.4,
        seconds: 0.4,
        width: 0.05,
        color: DREAM_COLOR,
        follow: recipientId,
        shape: (k) => ({ radius: 1.2 - 0.7 * easeOut(k), alpha: Math.min(1, k * 5) * (1 - k) }),
      });
    });
  }

  /**
   * Weaken: a violet flick to the nightmare, then a hex sinks over it from above its head to its
   * feet, closing in, and its sap drips out of it. A thin violet outline and a slow drip hold on it
   * while the curse does.
   */
  private weaken(casterId: string, targetId: string | undefined, strikeIn: number): void {
    if (targetId === undefined) return;
    const timed = { startsAt: this.clock + strikeIn, until: this.clock + WEAKENED_SECONDS };
    this.extendLook(this.weakens, targetId, timed, startPulsing);
    this.castFlick(casterId, targetId, strikeIn);
    this.after(strikeIn, () => {
      const target = this.host.body(targetId);
      if (target === undefined) return;
      const over = target.headHeight + 0.3;
      for (const delay of [0, 0.12]) {
        this.after(delay, () =>
          this.showRing(target.node.position, {
            max: 1.1,
            seconds: 0.55,
            width: 0.055,
            color: DREAM_COLOR,
            follow: targetId,
            shape: (k) => ({ radius: 0.9 - 0.5 * easeOut(k), rise: over * (1 - easeOut(k)), alpha: Math.min(1, k * 5) * (1 - k * k) }),
          }),
        );
      }
      this.showMotes(this.motes.take(), targetId, {
        spread: 0.45,
        rise: -target.headHeight,
        life: 0.7,
        size: 0.065,
        stream: false,
        color: DREAM_COLOR,
        from: target.headHeight,
      });
    });
  }

  /**
   * Creeping Dark: a flick of the dark's violet to the nightmare as the casting hand reaches out, and a
   * ring of it closing in on its feet as the dark takes hold. Its ink then lies over the nightmare for
   * the effect's seconds, or as long as the server says, a band sweeping up it on each tick
   * (`tickDarks`).
   */
  private creepingDark(casterId: string, targetId: string | undefined, strikeIn: number): void {
    if (targetId === undefined) return;
    this.extendLook(this.darks, targetId, { startsAt: this.clock + strikeIn, until: this.clock + CREEPING_DARK_SECONDS }, startDark);
    this.castFlick(casterId, targetId, strikeIn, DARK.crest);
    this.after(strikeIn, () => {
      const target = this.host.body(targetId);
      if (target === undefined) return;
      this.showRing(target.node.position, {
        max: 1.3,
        seconds: 0.4,
        width: 0.08,
        color: DARK.crest,
        follow: targetId,
        shape: (k) => ({ radius: 1.1 - 0.6 * easeOut(k), alpha: Math.min(1, k * 6) * (1 - k) }),
      });
    });
  }

  /**
   * Weaken, Bind, or Creeping Dark its nightmare evaded: the flick, in `color`, leaps to it all the
   * same, and to the player who cast it "Evade" rises over it where the curse would have taken hold.
   */
  private evadedCurse(casterId: string, targetId: string | undefined, strikeIn: number, color = DREAM_COLOR): void {
    if (targetId === undefined) return;
    this.castFlick(casterId, targetId, strikeIn, color);
    this.after(strikeIn, () => this.showEvaded(casterId, targetId));
  }

  /**
   * Bind: a violet flick to the nightmare as the circling hands sink, a ring slams down round its
   * feet, and runes lie there while tethers snap up from them to hold it, for as long as it is bound.
   */
  private bind(casterId: string, targetId: string | undefined, strikeIn: number): void {
    if (targetId === undefined) return;
    const timed = { startsAt: this.clock + strikeIn, until: this.clock + BOUND_SECONDS };
    this.extendLook(this.binds, targetId, timed, startBinding);
    this.castFlick(casterId, targetId, strikeIn);
    this.after(strikeIn, () => {
      const target = this.host.body(targetId);
      if (target === undefined) return;
      this.showRing(target.node.position, {
        max: 1.9,
        seconds: 0.3,
        width: 0.08,
        color: DREAM_COLOR,
        follow: targetId,
        shape: (k) => ({ radius: 1.7 - (1.7 - BIND_RUNE_RADIUS) * easeOut(k), alpha: 1 - 0.7 * k }),
      });
    });
  }

  /**
   * Dream-Bolt: as the casting hand pushes out, a shard of dream flies from it to the nightmare,
   * crackling, and bursts on it as the server lands its harm: `boltFlightSeconds` after the use, by
   * the distance between the bodies as the ability arrives. One the nightmare `evaded` flies all the
   * same and shows "Evade" to its caster where it would have burst.
   */
  private dreamBolt(casterId: string, targetId: string | undefined, strikeIn: number, evaded: boolean): void {
    if (targetId === undefined) return;
    const caster = this.host.body(casterId);
    const target = this.host.body(targetId);
    if (caster === undefined || target === undefined) return;
    const flightSeconds = Math.max(1e-3, boltFlightSeconds(distance(caster.node.position, target.node.position)) - strikeIn);
    const bolt = this.bolts.take();
    this.after(strikeIn, () => this.launchBolt(bolt, casterId, targetId, flightSeconds, evaded));
  }

  /**
   * The bolt flies from its caster's hand to the nightmare's chest in `flightSeconds`, near
   * straight, following the nightmare as it moves. Its trail runs on into the body as it bursts.
   */
  private launchBolt(bolt: THREE.Mesh, casterId: string, targetId: string, flightSeconds: number, evaded: boolean): void {
    const caster = this.host.body(casterId);
    const target = this.host.body(targetId);
    if (caster === undefined || target === undefined) return;
    const heading = headingBetween(caster, target);
    const feet = caster.node.position;
    const hand = pointAhead(feet, heading, BOLT_REACH_OUT);
    const from = new THREE.Vector3(hand.x, feet.y + caster.headHeight * BOLT_HAND, hand.z);
    const aim = new THREE.Vector3();
    const point = (k: number, out: THREE.Vector3) => out.lerpVectors(from, aim, k).setY(out.y + Math.sin(Math.PI * k) * BOLT_ARC_METERS);
    const uniforms = (bolt.material as THREE.ShaderMaterial).uniforms;
    (uniforms['uColor']!.value as THREE.Color).set(BOLT_COLOR);
    this.emit({ kind: 'boltFlight', entityId: casterId, landsIn: 0, fromStart: true })?.cutIn(flightSeconds);
    let landed = false;
    this.animate(bolt, (elapsed) => {
      const at = this.host.body(targetId)?.node.position;
      if (at !== undefined) aim.set(at.x, at.y + CHEST_HEIGHT * 0.8, at.z);
      const length = Math.max(from.distanceTo(aim), 1e-3);
      const flown = elapsed / flightSeconds;
      const head = Math.min(1, flown);
      const tail = Math.min(1, Math.max(0, flown - BOLT_TRAIL_METERS / length));
      point(head, uniforms['uHead']!.value as THREE.Vector3);
      point(tail, uniforms['uTail']!.value as THREE.Vector3);
      (uniforms['uAxis']!.value as THREE.Vector3).subVectors(aim, from);
      uniforms['uT']!.value = this.reducedMotion ? 0 : elapsed;
      uniforms['uAlpha']!.value = 1 - tail ** 4;
      if (head >= 1 && !landed) {
        landed = true;
        if (evaded) this.showEvaded(casterId, targetId);
        else this.boltBurst(casterId, targetId, heading);
      }
      return tail < 1;
    });
  }

  /**
   * The bolt bursts on the nightmare harder than a blade lands: it flashes white for longer,
   * staggers further, and holds longer, a crack splits across its chest, a ring snaps in on it, and
   * shards fly off it and fall.
   */
  private boltBurst(casterId: string, targetId: string, heading: Heading): void {
    const target = this.host.body(targetId);
    if (target === undefined) return;
    this.emit({ kind: 'boltImpact', entityId: targetId, landsIn: 0 });
    const at = target.node.position;
    for (const turn of [-90, 0, 90]) {
      this.showSparks(at, heading + turn, BOLT_LANDING.sparkScale, { color: BOLT_COLOR, fall: SHARD_FALL_METERS, height: CHEST_HEIGHT * 0.8 });
    }
    this.showCrack(targetId);
    this.showRing(at, {
      max: 1,
      seconds: 0.16,
      width: 0.035,
      color: BOLT_COLOR,
      follow: targetId,
      shape: (k) => ({ radius: 0.9 - 0.7 * easeOut(k), rise: CHEST_HEIGHT * 0.8, alpha: 1 - k * k }),
    });
    this.hitBody(targetId, heading, BOLT_LANDING, [targetId], casterId === this.host.playerId() || targetId === this.host.playerId());
  }

  /** A jagged crack across the body's chest, facing the camera, that shoots out and is gone in a moment, turned anew each time. */
  private showCrack(entityId: string): void {
    const mesh = this.cracks.take();
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    uniforms['uSpin']!.value = Math.random() * Math.PI * 2;
    const origin = this.host.body(entityId)?.node.position.clone();
    this.animate(mesh, (elapsed) => {
      const feet = this.host.body(entityId)?.node.position ?? origin;
      if (feet === undefined) return false;
      mesh.position.set(feet.x, feet.y + CHEST_HEIGHT * 0.8, feet.z);
      uniforms['uGrow']!.value = Math.min(1, elapsed / CRACK_GROW_SECONDS);
      uniforms['uAlpha']!.value = 1 - Math.max(0, (elapsed - CRACK_GROW_SECONDS) / (CRACK_SECONDS - CRACK_GROW_SECONDS)) ** 2;
      return elapsed < CRACK_SECONDS;
    });
  }

  /**
   * Veil: as the arms come up a dome of mist rises over the Mystic as far as it reaches, and each
   * standing dreamer under it fades into the mist as the dome passes them, for its rank-1 seconds,
   * or as long as the server says. Under reduced motion the dome fades in rather than rising.
   */
  private veil(casterId: string, strikeIn: number): void {
    const caster = this.host.body(casterId);
    if (caster === undefined) return;
    for (const body of areaRecipients(ABILITIES.veil, caster.node.position, this.abilityBodies())) {
      const startsAt = this.clock + strikeIn + waveArrival(distance(caster.node.position, body), VEIL_DOME_RADIUS, VEIL_RISE_SECONDS);
      this.extendLook(this.veils, body.id, { startsAt, until: this.clock + VEILED_SECONDS }, startPulsing);
    }
    this.after(strikeIn, () => {
      const at = (this.host.body(casterId)?.node.position ?? caster.node.position).clone();
      const dome = this.domes.take();
      const uniforms = (dome.material as THREE.ShaderMaterial).uniforms;
      dome.position.copy(at);
      this.animate(dome, (elapsed) => {
        const rise = Math.min(1, elapsed / VEIL_RISE_SECONDS);
        const height = this.reducedMotion ? 1 : easeOut(rise);
        dome.scale.set(VEIL_DOME_RADIUS, VEIL_DOME_RADIUS * 0.55 * Math.max(height, 0.02), VEIL_DOME_RADIUS);
        uniforms['uT']!.value = this.reducedMotion ? 0 : elapsed;
        uniforms['uAlpha']!.value = (this.reducedMotion ? rise : 1) * Math.min(1, (VEIL_DOME_SECONDS - elapsed) / 0.6);
        return elapsed < VEIL_DOME_SECONDS;
      });
      this.showWave(at, {
        radius: VEIL_DOME_RADIUS,
        seconds: VEIL_RISE_SECONDS,
        fadeFrom: VEIL_RISE_SECONDS,
        tail: 0.4,
        alpha: 0.9,
        width: 0.06,
        color: MIST_COLOR,
      });
    });
  }

  /** A short flick, violet unless `color` says otherwise, from the Mystic's hand to whom their spell lands on, as the hand reaches out; none on the Mystic themselves. */
  private castFlick(casterId: string, recipientId: string, strikeIn: number, color = DREAM_COLOR): void {
    if (casterId === recipientId) return;
    this.after(Math.max(0, strikeIn - 0.05), () => {
      const beam = this.takeIdle(this.beams);
      if (beam === undefined) return;
      const start = this.clock;
      this.showBeam(beam, casterId, recipientId, color, () => 1 - ((this.clock - start) / 0.3) ** 2);
    });
  }

  /**
   * Gives each ward its shell from its moment on, and forgets each once its time is past or its body
   * is gone or fallen. The ward one replaces stands, spent, until its blow lands, then flies apart
   * until the new shell forms.
   */
  private tickWards(): void {
    for (const [id, ward] of this.wards) {
      const body = this.host.body(id);
      if (body === undefined || body.condition === 'fallen' || this.clock >= ward.until) {
        this.stopShells(ward);
        this.wards.delete(id);
        continue;
      }
      const replaced = ward.replaces;
      if (replaced !== undefined && this.clock >= Math.min(ward.startsAt, replaced.until)) {
        if (replaced.shell !== undefined) this.stop(replaced.shell);
        ward.replaces = undefined;
      }
      if (this.clock >= ward.startsAt) this.showShell(id, ward);
    }
  }

  /** Stops the ward's shell, and the shell of the ward it replaces. */
  private stopShells(ward: Ward): void {
    for (const shell of [ward.shell, ward.replaces?.shell]) if (shell !== undefined) this.stop(shell);
  }

  /**
   * Gives the ward a shell if it lost or never had one and one is free. The shell forms facet by
   * facet, flashes and loses facets with each blow it takes, shimmers while it holds, and flies apart
   * once spent, or fades as it runs out. Under reduced motion it neither shimmers nor flies apart,
   * only fades.
   */
  private showShell(id: string, ward: Ward): void {
    if (ward.shell !== undefined && this.running.has(ward.shell)) return;
    const shell = this.takeIdle(this.shells);
    for (const other of this.wards.values()) if (other.shell === shell) other.shell = undefined;
    ward.shell = shell;
    if (shell === undefined) return;
    const uniforms = (shell.material as THREE.ShaderMaterial).uniforms;
    (uniforms['uColor']!.value as THREE.Color).set(DREAM_COLOR);
    uniforms['uFly']!.value = this.reducedMotion ? 0 : 1;
    this.animate(shell, () => {
      const body = this.host.body(id);
      const current = this.wards.get(id);
      if (body === undefined || ward.shell !== shell || (current !== ward && current?.replaces !== ward)) return false;
      const feet = body.node.position;
      const form = Math.min(1, (this.clock - ward.startsAt) / SHELL_FORM_SECONDS);
      const breathe = this.reducedMotion ? 1 : 1 + 0.025 * Math.sin(this.clock * 3);
      const swell = (0.85 + 0.15 * easeOut(form)) * breathe;
      shell.position.set(feet.x, feet.y + body.headHeight * SHELL_MIDDLE, feet.z);
      shell.scale.set(SHELL_HALF_WIDTH * swell, body.headHeight * SHELL_HALF_HEIGHT * swell, SHELL_HALF_WIDTH * swell);
      uniforms['uForm']!.value = form;
      uniforms['uCrack']!.value = ward.cracks * SHELL_CRACK_SHARE;
      uniforms['uFlash']!.value = Math.max(0, 1 - (this.clock - ward.crackAt) / 0.25);
      uniforms['uBurst']!.value = ward.shatterAt === undefined ? 0 : Math.min(1, (this.clock - ward.shatterAt) / SHELL_SHATTER_SECONDS);
      uniforms['uAlpha']!.value = ward.shatterAt === undefined ? Math.min(1, (ward.until - this.clock) / 0.3) : 1;
      return true;
    });
  }

  /** A weakened nightmare's sap drips out of it on each beat while the curse holds, until it ends or the nightmare is driven off. */
  private tickWeakens(): void {
    for (const [id, weaken] of this.weakens) {
      const body = this.host.body(id);
      if (body === undefined || this.clock >= weaken.until) {
        this.weakens.delete(id);
        continue;
      }
      // Its outline goes the next tick, as the time it now holds until is past.
      if (body.condition === 'fallen') weaken.until = this.clock;
      if (this.clock < weaken.startsAt || this.clock >= weaken.until || (weaken.nextPulse !== undefined && this.clock < weaken.nextPulse)) continue;
      weaken.nextPulse = (weaken.nextPulse ?? this.clock) + WEAKEN_PULSE_SECONDS;
      this.showRing(body.node.position, {
        max: 0.8,
        seconds: 0.8,
        width: 0.035,
        color: DREAM_COLOR,
        follow: id,
        shape: (k) => ({ radius: 0.5 - 0.15 * k, rise: CHEST_HEIGHT * (1 - easeOut(k)), alpha: 0.6 * Math.min(1, k * 4) * (1 - k) }),
      });
      this.showMotes(this.motes.take(), id, {
        spread: 0.35,
        rise: -CHEST_HEIGHT,
        life: 0.9,
        size: 0.05,
        stream: false,
        color: DREAM_COLOR,
        alpha: 0.6,
        from: CHEST_HEIGHT,
      });
    }
  }

  /**
   * Lays Creeping Dark's ink over each nightmare under it from the moment it takes hold, and on each
   * tick, once a second from then as the client times it, sweeps a band with a violet crest up it from
   * its feet to past its head. The ink fades in and out with the dark and goes as the nightmare is
   * driven off. Under reduced motion it holds steady, and no band sweeps.
   */
  private tickDarks(): void {
    for (const [id, dark] of this.darks) {
      const body = this.host.body(id);
      if (body === undefined || this.clock >= dark.until) {
        for (const mesh of this.hulls.get(id)?.ink?.meshes ?? []) mesh.visible = false;
        this.darks.delete(id);
        continue;
      }
      // Its outline goes the next tick, as the time it now holds until is past.
      if (body.condition === 'fallen') dark.until = this.clock;
      const shows = this.clock >= dark.startsAt && this.clock < dark.until;
      const ink = shows ? this.inkOver(id, body) : this.hulls.get(id)?.ink;
      for (const mesh of ink?.meshes ?? []) mesh.visible = shows;
      if (!shows || ink === undefined) continue;
      if (dark.nextPulse === undefined || this.clock >= dark.nextPulse) {
        dark.nextPulse = (dark.nextPulse ?? this.clock) + DARK.tickSeconds;
        dark.tickAt = this.clock;
      }
      const sweep = this.reducedMotion ? 1 : (this.clock - dark.tickAt) / DARK.sweepSeconds;
      const { uniforms } = ink;
      uniforms.uFeet.value = body.node.position.y;
      uniforms.uHead.value = body.headHeight;
      uniforms.uBand.value = sweep < 1 ? -0.1 + 1.25 * easeOut(sweep) : -1;
      uniforms.uPeak.value = sweep < 1 ? DARK.peak * (1 - 0.3 * sweep) : 0;
      uniforms.uBase.value = DARK.base * this.darkFade(dark);
    }
  }

  /** How far Creeping Dark shows on its nightmare: in over its first `DARK.inSeconds`, out over its last `DARK.outSeconds`. */
  private darkFade(dark: Timed): number {
    return clamp((this.clock - dark.startsAt) / DARK.inSeconds, 0, 1) * clamp((dark.until - this.clock) / DARK.outSeconds, 0, 1);
  }

  /**
   * Stands Shield Wall's panes round each dreamer it covers from the moment its wave reaches them,
   * from a set of panes once one is free, until the wall ends or the dreamer goes. They rise as the
   * wave reaches the dreamer and sink as the wall ends, brighten together on each beat counted from
   * the cast, and flash white at half as a blow lands, the pane facing it whole and giving way a
   * little. The ring is turned by the camera's yaw, so no pane stands edge-on to it. A fallen dreamer
   * shows none. Under reduced motion they stand whole, steady, and give no way, though they still
   * flash and fade.
   */
  private tickWalls(): void {
    const turn = THREE.MathUtils.degToRad(ORTHO_RIG.yawDegrees);
    for (const [id, wall] of this.walls) {
      const body = this.host.body(id);
      if (body === undefined || this.clock >= wall.until) {
        if (wall.panes !== undefined) this.release(wall.panes);
        this.walls.delete(id);
        continue;
      }
      if (this.clock < wall.startsAt) continue;
      wall.panes ??= this.wear(this.wallPanes) as THREE.Mesh | undefined;
      const panes = wall.panes;
      if (panes === undefined) continue;
      panes.visible = body.condition !== 'fallen';
      const rise = Math.min(1, (this.clock - wall.startsAt) / WALL_PANES.riseSeconds);
      const sink = Math.min(1, (wall.until - this.clock) / 0.3);
      const pane = Math.round(((wall.hitFrom - turn) / (Math.PI * 2)) * WALL_PANES.count);
      const uniforms = (panes.material as THREE.ShaderMaterial).uniforms;
      uniforms['uRise']!.value = this.reducedMotion ? 1 : easeOut(rise) * (1 + 0.15 * Math.sin(rise * Math.PI)) * sink;
      uniforms['uAlpha']!.value = Math.min(1, sink * 1.5) * (this.reducedMotion ? rise : 1);
      uniforms['uBeat']!.value = this.reducedMotion ? 0.35 : Math.exp(-(((this.clock - wall.beatFrom) % WALL_PANES.beatSeconds) * 5));
      uniforms['uHitPane']!.value = ((pane % WALL_PANES.count) + WALL_PANES.count) % WALL_PANES.count;
      uniforms['uHit']!.value = Math.max(0, 1 - (this.clock - wall.hitAt) / WALL_PANES.hitSeconds);
      uniforms['uGive']!.value = this.reducedMotion ? 0 : WALL_PANES.give;
      panes.position.copy(body.node.position);
      panes.rotation.y = turn;
    }
  }

  /** Lays each binding's runes and tethers from its moment on, and forgets each once its time is past or its body is gone or driven off. */
  private tickBinds(): void {
    for (const [id, binding] of this.binds) {
      const body = this.host.body(id);
      if (body === undefined || body.condition === 'fallen' || this.clock >= binding.until) {
        for (const mesh of [binding.runes, binding.tethers]) if (mesh !== undefined) this.stop(mesh);
        this.binds.delete(id);
        continue;
      }
      if (this.clock >= binding.startsAt) this.showBinding(id, binding);
    }
  }

  /**
   * Gives the binding its runes and its tethers when each is free. The runes turn slowly round the
   * body's feet, still under reduced motion, and the tethers snap up from them to grip it, flicker
   * while they hold, and fade as the binding ends.
   */
  private showBinding(id: string, binding: Binding): void {
    const outro = (): number => Math.min(1, (binding.until - this.clock) / 0.25);
    if (binding.runes === undefined || !this.running.has(binding.runes)) {
      const runes = this.takeIdle(this.runes);
      binding.runes = runes;
      if (runes !== undefined) {
        const uniforms = (runes.material as THREE.ShaderMaterial).uniforms;
        uniforms['uMax']!.value = BIND_RUNE_RADIUS + 0.1;
        uniforms['uWidth']!.value = 0.07;
        uniforms['uRadius']!.value = BIND_RUNE_RADIUS;
        uniforms['uDash']!.value = 16;
        (uniforms['uColor']!.value as THREE.Color).set(DREAM_COLOR);
        runes.scale.set(BIND_RUNE_RADIUS + 0.1, BIND_RUNE_RADIUS + 0.1, 1);
        this.animate(runes, () => {
          const feet = this.host.body(id)?.node.position;
          if (feet === undefined || binding.runes !== runes || this.binds.get(id) !== binding) return false;
          runes.position.set(feet.x, feet.y + GROUND_RING_LIFT, feet.z);
          uniforms['uSpin']!.value = this.reducedMotion ? 0 : this.clock * 0.25;
          uniforms['uAlpha']!.value = 0.9 * Math.min(1, (this.clock - binding.startsAt) / 0.15) * outro();
          return true;
        });
      }
    }
    if (binding.tethers === undefined || !this.running.has(binding.tethers)) {
      const tethers = this.takeIdle(this.tethers);
      binding.tethers = tethers;
      if (tethers === undefined) return;
      const uniforms = (tethers.material as THREE.ShaderMaterial).uniforms;
      (uniforms['uColor']!.value as THREE.Color).set(DREAM_COLOR);
      this.animate(tethers, () => {
        const body = this.host.body(id);
        if (body === undefined || binding.tethers !== tethers || this.binds.get(id) !== binding) return false;
        (uniforms['uCenter']!.value as THREE.Vector3).copy(body.node.position);
        uniforms['uRadius']!.value = BIND_RUNE_RADIUS;
        uniforms['uGrip']!.value = body.radius * 0.8;
        uniforms['uHeight']!.value = body.headHeight * BIND_GRIP;
        uniforms['uReach']!.value = easeOut(Math.min(1, (this.clock - binding.startsAt) / BIND_SNAP_SECONDS));
        uniforms['uT']!.value = this.reducedMotion ? 0 : this.clock;
        uniforms['uAlpha']!.value = outro();
        return true;
      });
    }
  }

  /**
   * Each veiled dreamer fades into the mist from when the dome passes them: the mist tints their body
   * over its whole surface and breathes slowly, and mist rises off them on each beat, until the veil
   * ends. A blow's flash takes the body's surface while it lasts. Under reduced motion the mist holds
   * steady.
   */
  private tickVeils(): void {
    for (const [id, veil] of this.veils) {
      const body = this.host.body(id);
      const ended = body === undefined || body.condition === 'fallen' || this.clock >= veil.until;
      const flashing = this.jolts.get(id)?.flash !== undefined;
      if (ended) {
        if (body !== undefined && !flashing) this.setFlash(id, body, 0);
        this.veils.delete(id);
        continue;
      }
      if (this.clock < veil.startsAt) continue;
      const hulls = flashing ? undefined : this.hullsFor(id, body);
      if (hulls !== undefined) {
        const intro = Math.min(1, (this.clock - veil.startsAt) / 0.3);
        const outro = Math.min(1, (veil.until - this.clock) / 0.4);
        const breathe = this.reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(this.clock * 2.4);
        hulls.flashMaterial.color.set(MIST_COLOR);
        hulls.flashMaterial.opacity = VEIL_SHADE * intro * outro * breathe;
        for (const mesh of hulls.flash) mesh.visible = true;
      }
      if (veil.nextPulse !== undefined && this.clock < veil.nextPulse) continue;
      veil.nextPulse = (veil.nextPulse ?? this.clock) + VEIL_PULSE_SECONDS;
      this.showMotes(this.motes.take(), id, { spread: 0.5, rise: 1.4, life: 1.2, size: 0.07, stream: false, color: MIST_COLOR, alpha: 0.55 });
    }
  }

  /** A "!" over each challenged nightmare's head and a pulse at its feet, until the mark ends or the nightmare is driven off. */
  private tickChallenged(): void {
    for (const [id, mark] of this.challenged) {
      const body = this.host.body(id);
      const ended = body === undefined || body.condition === 'fallen' || this.clock >= mark.until;
      if (ended) {
        if (mark.sprite !== undefined) this.stop(mark.sprite);
        this.challenged.delete(id);
        continue;
      }
      if (this.clock < mark.startsAt) continue;
      this.showMark(id, mark);
      const left = mark.until - this.clock;
      if (mark.sprite !== undefined) mark.sprite.material.opacity = left < 0.4 ? Math.max(0, left / 0.4) : 1;
      if (mark.nextPulse === undefined || this.clock >= mark.nextPulse) {
        const first = mark.nextPulse === undefined;
        mark.nextPulse = (mark.nextPulse ?? this.clock) + CHALLENGE_PULSE_SECONDS;
        this.showRing(body.node.position, {
          max: 0.9,
          seconds: 0.7,
          width: 0.04,
          color: CHALLENGE_PULSE_COLOR,
          follow: id,
          shape: (k) => ({ radius: 0.3 + 0.45 * easeOut(k), alpha: (first ? 1 : 0.75) * (1 - k) }),
        });
      }
    }
  }

  /**
   * Gives the mark a sprite if it lost or never had one and one is free. With every sprite on
   * another mark it waits, without one, for a mark to end: taking a sprite from another mark would
   * leave that one to take one back the next frame, and no mark would ever show.
   */
  private showMark(id: string, mark: ChallengeMark): void {
    if (mark.sprite !== undefined && this.running.has(mark.sprite)) return;
    const sprite = this.takeIdle(this.marks);
    for (const other of this.challenged.values()) if (other.sprite === sprite) other.sprite = undefined;
    mark.sprite = sprite;
    if (sprite === undefined) return;
    const { width, height } = challengeMark();
    this.animate(sprite, (elapsed) => {
      const body = this.host.body(id);
      if (body === undefined || mark.sprite !== sprite) return false;
      const pop = elapsed < 0.22 && !this.reducedMotion ? 1 + 0.6 * Math.sin((elapsed / 0.22) * Math.PI) * (1 - elapsed / 0.22) : 1;
      const grow = pop * Math.min(1, elapsed / 0.08);
      sprite.scale.set(width * grow, height * grow, 1);
      const bob = this.reducedMotion ? 0 : 0.03 * Math.sin(elapsed * 5);
      const feet = body.node.position;
      sprite.position.set(feet.x, feet.y + body.headHeight + MARK_HEAD_GAP + height / 2 + bob, feet.z);
      return true;
    });
  }

  /**
   * A lunge's trail follows the leaper while it moves, with dust kicked up along the way. The chop
   * is paced to the leap, the player's own as the predictor tells of it (`followOwnLeap`) and
   * anyone else's as this client draws it (`followDrawnLeap`). Once the leap has ended, the burst
   * goes off where it ended as the chop strikes, or, where the chop was cut or the body has none,
   * once `LUNGE_MIN_LANDS_IN_SECONDS` have passed since it started. Every lunge ends
   * `LUNGE_DEADLINE_SECONDS` after its chop started, whatever a hit-pause or the leap holds back:
   * the chop plays on at its own pace, and the burst goes off where the leap ended once the chop
   * has struck, or is dropped where the leap has not ended or the chop has yet to strike, so the
   * burst never comes before the strike.
   */
  private tickLunges(): void {
    for (const [id, lunge] of this.lunges) {
      const caster = this.host.body(id);
      if (caster === undefined) {
        this.stop(lunge.trail);
        this.lunges.delete(id);
        continue;
      }
      const at = caster.node.position;
      const target = lunge.targetId === undefined ? undefined : this.host.body(lunge.targetId);
      const last = lunge.samples.at(-1);
      if (!lunge.impacted && (last === undefined || last.x !== at.x || last.z !== at.z)) {
        if (last !== undefined) lunge.traveled += Math.hypot(at.x - last.x, at.z - last.z);
        lunge.samples.push({ x: at.x, z: at.z, at: this.clock });
        if (lunge.traveled >= lunge.nextDust) {
          lunge.nextDust += LUNGE_DUST_METERS;
          this.showRing(at, {
            max: 0.5,
            seconds: 0.35,
            width: LINE_WIDTH * 0.8,
            color: LUNGE_DUST_COLOR,
            shape: (k) => ({ radius: 0.12 + 0.3 * easeOut(k), alpha: 0.7 * (1 - k) }),
          });
        }
      }
      if (!lunge.impacted) this.settleLunge(id, lunge, caster, target);
      lunge.samples = lunge.samples.filter((sample) => this.clock - sample.at <= LUNGE_TRAIL_SECONDS);
      if (!this.drawTrail(lunge) && lunge.impacted) this.lunges.delete(id);
    }
  }

  /** Paces a lunge's chop to its leap, and bursts it or drops it once it is due (`tickLunges`). */
  private settleLunge(id: string, lunge: Lunge, caster: EffectBody, target: EffectBody | undefined): void {
    const leap = lunge.leap;
    let over = this.clock >= lunge.startedAt + LUNGE_DEADLINE_SECONDS;
    if (leap.own) this.followOwnLeap(id, lunge, leap);
    else over ||= this.followDrawnLeap(id, lunge, leap, caster, target);
    const endedAt = lunge.endedAt;
    const left = this.host.lungeStrikeIn(id);
    const struck = left === undefined ? this.clock >= lunge.startedAt + LUNGE_MIN_LANDS_IN_SECONDS : left === 0;
    if (!over && (endedAt === undefined || !struck)) return;
    lunge.impacted = true;
    this.host.paceLunge(id, undefined);
    if (endedAt !== undefined && struck) this.lungeBurst(id, new THREE.Vector3(endedAt.x, caster.node.position.y, endedAt.z), lunge, target);
  }

  /**
   * Paces the player's own chop to their leap until it ends: held until the leap moves them, as
   * while a swap's draw holds them still, then slowed to strike as it covers the meters it has left
   * at its pace, and no sooner than `LUNGE_MIN_LANDS_IN_SECONDS` after the chop started. Like every
   * chop it never plays faster than its own pace, so one a hit-pause held back strikes that much
   * after the leap ends (`ownLeap`).
   */
  private followOwnLeap(id: string, lunge: Lunge, leap: PredictedLeap): void {
    if (lunge.endedAt !== undefined) return;
    if (leap.left === undefined) {
      this.host.paceLunge(id, Infinity);
      return;
    }
    const leapsIn = leap.left / ABILITIES.lunge.does.metersPerSecond;
    this.host.paceLunge(id, Math.max(leapsIn, lunge.startedAt + LUNGE_MIN_LANDS_IN_SECONDS - this.clock));
  }

  /**
   * Follows another dreamer's leap as this client draws it, by the distance to the landing. Answers
   * whether the lunge gives up, its drawn caster not set out `LUNGE_SETTLE_SECONDS` past the chop's
   * first schedule. A Lunge from touch has ended before it is followed (`lunge`).
   *
   * The leap sets out once it has closed by `LUNGE_ARRIVAL_METERS` on the landing from where the
   * caster was drawn as the `ability` frame came or as the chop started, whichever lay farther. So a
   * leap drawn during the delay before the chop counts, and so does one set out after walking off,
   * while a target walking up to a caster standing still sets nothing out.
   *
   * While the drawn caster closes on the landing, the chop is slowed to strike as it would arrive at
   * the leap's pace, and otherwise held. The leap ends where the drawn caster first comes within
   * `LUNGE_ARRIVAL_METERS` of the landing, or of contact with the target once set out. Set out and
   * then stopped closing on the landing for `LUNGE_CONTACT_GRACE_SECONDS`, held still or walking off,
   * it ended short, where it stands, so a caster whose walk replaced the leap is not drawn frozen in
   * the chop's wind-up as they walk. Ended, the chop plays on at its own pace.
   */
  private followDrawnLeap(id: string, lunge: Lunge, leap: ViewedLeap, caster: EffectBody, target: EffectBody | undefined): boolean {
    if (lunge.endedAt !== undefined) return false;
    const at = { x: caster.node.position.x, z: caster.node.position.z };
    const fromLanding = distance(at, lunge.landing);
    const closing = fromLanding < distance(leap.drawnAt, lunge.landing);
    leap.drawnAt = at;
    leap.closest = Math.min(leap.closest, fromLanding);
    if (closing) leap.nearedAt = this.clock;
    const setOut = leap.closest < leap.startFromLanding - LUNGE_ARRIVAL_METERS;
    const contact = setOut && target !== undefined ? distance(at, target.node.position) - caster.radius - target.radius : Infinity;
    const toArrive = Math.min(fromLanding, contact) - LUNGE_ARRIVAL_METERS;
    if (toArrive <= 0 || (setOut && this.clock >= leap.nearedAt + LUNGE_CONTACT_GRACE_SECONDS)) {
      lunge.endedAt = at;
      this.host.paceLunge(id, undefined);
      return false;
    }
    if (!setOut && this.clock >= leap.scheduledAt + LUNGE_SETTLE_SECONDS) return true;
    this.host.paceLunge(id, closing ? toArrive / ABILITIES.lunge.does.metersPerSecond : Infinity);
    return false;
  }

  /** Lunge does no harm by the rules: the burst sells the arrival, not a hit. */
  private lungeBurst(casterId: string, at: THREE.Vector3, lunge: Lunge, target: EffectBody | undefined): void {
    this.showRing(at, { max: 1.8, seconds: 0.32, width: 0.05, shape: (k) => ({ radius: 0.25 + 1.3 * easeOut(k), alpha: 1 - k }) });
    if (target === undefined || lunge.targetId === undefined) return;
    const targetAt = target.node.position;
    this.showRing(targetAt, {
      max: 1,
      seconds: 0.26,
      width: LINE_WIDTH,
      follow: lunge.targetId,
      shape: (k) => ({ radius: 0.3 + 0.5 * easeOut(k), alpha: 1 - k }),
    });
    for (const turn of [-55, 0, 55]) this.showSparks(targetAt, lunge.heading + turn, 1.1);
    this.knock(lunge.targetId, lunge.heading, 0.12);
    this.host.playOneShot(lunge.targetId, 'flinch');
    this.freeze([casterId, lunge.targetId], 90);
  }

  /** Lays the trail's band along its samples, across the leap and facing the camera, tapering to the tail; false once nothing is left of it. */
  private drawTrail(lunge: Lunge): boolean {
    const samples = lunge.samples;
    const trail = lunge.trail;
    if (samples.length < 2) {
      this.stop(trail);
      return false;
    }
    trail.visible = true;
    const geometry = trail.geometry;
    const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
    const ages = geometry.getAttribute('aAge') as THREE.BufferAttribute;
    const ahead = headingVector(lunge.heading);
    const side = new THREE.Vector3(ahead.x, 0, ahead.z).cross(TOWARD_CAMERA).normalize();
    for (let index = 0; index < LUNGE_TRAIL_SAMPLES; index += 1) {
      const sample = samples[Math.min(index, samples.length - 1)]!;
      const age = this.clock - sample.at;
      const half = 0.2 * (1 - Math.min(1, age / LUNGE_TRAIL_SECONDS));
      positions.setXYZ(index * 2, sample.x - side.x * half, 0.36 - side.y * half, sample.z - side.z * half);
      positions.setXYZ(index * 2 + 1, sample.x + side.x * half, 0.36 + side.y * half, sample.z + side.z * half);
      ages.setX(index * 2, age);
      ages.setX(index * 2 + 1, age);
    }
    positions.needsUpdate = true;
    ages.needsUpdate = true;
    return true;
  }

  /** Draws the arc at the body, round `heading`, sweeping once; Cleave's has a wider echo behind it. */
  private showArc(kind: ArcKind, entityId: string, heading: Heading): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    const shape = ARC_SHAPES[kind];
    const feet = body.node.position;
    const total = shape.sweep + shape.hold + shape.fade;
    this.sweepArc(this.arcs[kind].take(), feet, headingRadians(heading), shape);
    if (kind !== 'cleave') return;
    const echo = this.arcs.cleave.take();
    const echoUniforms = (echo.material as THREE.ShaderMaterial).uniforms;
    echo.position.set(feet.x, feet.y + shape.height - 0.02, feet.z);
    echo.rotation.set(0, headingRadians(heading), 0);
    const lag = 0.06;
    this.animate(echo, (elapsed) => {
      const late = Math.max(0, elapsed - lag);
      echoUniforms['uHead']!.value = Math.min(1, late / shape.sweep);
      echo.scale.setScalar(1 + (this.reducedMotion ? 0 : 0.18 * easeOut(Math.min(1, late / (total - lag)))));
      echoUniforms['uFade']!.value = 0.45 * (1 - Math.max(0, (late - shape.sweep) / (shape.hold + shape.fade)));
      return elapsed < total + lag;
    });
  }

  /** Draws Moonstrike's crescent at the body, round `heading`, sweeping as a swing's arc does and holding a little longer. */
  private showCrescent(entityId: string, heading: Heading): void {
    const body = this.host.body(entityId);
    if (body !== undefined) this.sweepArc(this.crescents.take(), body.node.position, headingRadians(heading), CRESCENT);
  }

  /**
   * Draws a Twinblade's swing trail on the body along where its blade's tip passes, turned and scaled
   * as its model is drawn as the trail starts, sweeping as the blade does. The band reaches from the
   * tip's path toward the grip across the way the camera looks, as the Lunge's trail does, so it shows
   * whichever way the body faces.
   */
  private showBladeTrail(trail: BladeTrail, entityId: string): void {
    const body = this.host.body(entityId);
    if (body === undefined) return;
    const yaw = body.modelHolder.rotation.y;
    const scale = body.modelHolder.scale;
    const mesh = this.bladeTrails.take();
    const positions = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const radii = mesh.geometry.getAttribute('aRadius') as THREE.BufferAttribute;
    trail.tips.forEach((tip, index) => BLADE_TRAIL_TIPS[index]!.copy(tip).multiply(scale).applyAxisAngle(UP, yaw));
    BLADE_TRAIL_TIPS.forEach((tip, index) => {
      BLADE_TRAIL_ALONG.subVectors(BLADE_TRAIL_TIPS[Math.min(index + 1, BLADE_TRAIL_SAMPLES - 1)]!, BLADE_TRAIL_TIPS[Math.max(index - 1, 0)]!);
      // A tip at rest keeps the way the band reached a step before.
      if (BLADE_TRAIL_ALONG.lengthSq() > 1e-10) BLADE_TRAIL_ACROSS.crossVectors(BLADE_TRAIL_ALONG, TOWARD_CAMERA).normalize();
      BLADE_TRAIL_GRIP.copy(trail.grips[index]!).multiply(scale).applyAxisAngle(UP, yaw).sub(tip);
      if (BLADE_TRAIL_ACROSS.dot(BLADE_TRAIL_GRIP) < 0) BLADE_TRAIL_ACROSS.negate();
      const width = trail.width * scale.x;
      positions.setXYZ(index * 2, tip.x, tip.y, tip.z);
      positions.setXYZ(index * 2 + 1, tip.x + BLADE_TRAIL_ACROSS.x * width, tip.y + BLADE_TRAIL_ACROSS.y * width, tip.z + BLADE_TRAIL_ACROSS.z * width);
      radii.setX(index * 2, trail.outer);
      radii.setX(index * 2 + 1, trail.inner);
    });
    positions.needsUpdate = true;
    radii.needsUpdate = true;
    setBand(mesh.material as THREE.ShaderMaterial, trail);
    this.sweepArc(mesh, body.node.position, 0, trail);
  }

  /** Lays an arc's band at the feet, lifted by its height and turned by `yaw`, sweeps it across once, holds it, and fades it. */
  private sweepArc(arc: THREE.Mesh, feet: THREE.Vector3, yaw: number, shape: { height: number; sweep: number; hold: number; fade: number }): void {
    const uniforms = (arc.material as THREE.ShaderMaterial).uniforms;
    arc.position.set(feet.x, feet.y + shape.height, feet.z);
    arc.rotation.set(0, yaw, 0);
    arc.scale.setScalar(1);
    this.animate(arc, (elapsed) => {
      uniforms['uHead']!.value = Math.min(1, elapsed / shape.sweep);
      const fading = Math.max(0, (elapsed - shape.sweep - shape.hold) / shape.fade);
      uniforms['uFade']!.value = 1 - fading * fading;
      return elapsed < shape.sweep + shape.hold + shape.fade;
    });
  }

  /** A wave's ring going out from `at`, as `waveArrival` times what it reaches. */
  private showWave(at: THREE.Vector3, wave: Wave): void {
    const end = wave.seconds + wave.tail;
    this.showRing(at, {
      max: wave.radius + 0.5,
      seconds: end,
      width: wave.width,
      ...(wave.color === undefined ? {} : { color: wave.color }),
      shape: (_k, elapsed) => ({
        radius: wave.radius * easeOut(Math.min(1, elapsed / wave.seconds)),
        alpha: wave.alpha * (1 - Math.max(0, (elapsed - wave.fadeFrom) / (end - wave.fadeFrom))),
      }),
    });
  }

  /** A flat ring at `at` whose radius, rise, and strength follow `shape`, following an entity's feet when given one. */
  private showRing(
    at: THREE.Vector3,
    ring: {
      max: number;
      seconds: number;
      width: number;
      color?: number;
      follow?: string;
      /** Whether it still shows, for a ring that ends with what it belongs to. */
      holds?: () => boolean;
      shape: (k: number, elapsed: number) => { radius: number; alpha: number; rise?: number };
    },
    mesh: THREE.Mesh = this.rings.take(),
  ): THREE.Mesh {
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    uniforms['uMax']!.value = ring.max;
    uniforms['uWidth']!.value = ring.width;
    (uniforms['uColor']!.value as THREE.Color).set(ring.color ?? WHITE);
    mesh.scale.set(ring.max, ring.max, 1);
    const origin = at.clone();
    this.animate(mesh, (elapsed) => {
      const k = Math.min(1, elapsed / ring.seconds);
      const shape = ring.shape(k, elapsed);
      const feet = (ring.follow === undefined ? undefined : this.host.body(ring.follow)?.node.position) ?? origin;
      mesh.position.set(feet.x, feet.y + GROUND_RING_LIFT + (shape.rise ?? 0), feet.z);
      layRing(mesh, this.host.groundSlope?.(feet) ?? LEVEL);
      uniforms['uRadius']!.value = shape.radius;
      uniforms['uAlpha']!.value = shape.alpha;
      return k < 1 && (ring.holds?.() ?? true);
    });
    return mesh;
  }

  /**
   * Streaks flung from where a blow meets a body, the way it travels, `height` over its feet: white,
   * cooling to `color` as they die, and dropping by `fall`. Shorter under reduced motion.
   */
  private showSparks(
    at: THREE.Vector3,
    heading: Heading,
    scale: number,
    { color = WHITE, fall = 0, height = SPARK_HEIGHT }: { color?: number; fall?: number; height?: number } = {},
  ): void {
    const mesh = this.sparks.take();
    const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
    const reach = this.reducedMotion ? 0.5 : 1;
    uniforms['uLen']!.value = 0.2 * scale * reach;
    uniforms['uTravel']!.value = 0.38 * scale * reach;
    uniforms['uFall']!.value = fall * reach;
    (uniforms['uColor']!.value as THREE.Color).set(color);
    mesh.position.set(at.x, at.y + height, at.z);
    mesh.rotation.set(0, headingRadians(heading), 0);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    this.animate(mesh, (elapsed) => {
      const k = Math.min(1, elapsed / SPARK_SECONDS);
      uniforms['uT']!.value = k;
      return k < 1;
    });
  }

  /** The flash over a body in `color`, white unless it says another, `strength` from nothing to whole. */
  private setFlash(entityId: string, body: EffectBody, strength: number, color = WHITE): void {
    const hulls = this.hullsFor(entityId, body);
    if (hulls === undefined) return;
    hulls.flashMaterial.color.set(color);
    hulls.flashMaterial.opacity = strength;
    for (const mesh of hulls.flash) mesh.visible = strength > 0;
  }

  /**
   * The flash and the outline over the body's meshes, built the first time either is needed and
   * again when the body carries another model or is dressed again. They draw the model's own
   * geometry, or a dressed body's baked outfit alone, on its skeleton, from the effects' root: a mesh
   * there is on no portrait's layer. Each call moves their sort point to where the body stands.
   */
  private hullsFor(entityId: string, body: EffectBody): Hulls | undefined {
    const model = body.modelHolder.children[0];
    if (model === undefined) return undefined;
    const bake = model.getObjectByName(BAKED_OUTFIT);
    const built = this.hulls.get(entityId);
    if (built?.model === model && built.bake === bake) {
      built.sortPoint.center.copy(body.node.position);
      return built;
    }
    this.dropHulls(entityId);
    const sources: THREE.Mesh[] = [];
    if (bake !== undefined) sources.push(bake as THREE.Mesh);
    else {
      model.traverse((object) => {
        if ((object as THREE.Mesh).isMesh && object.userData[HELD_PROP] !== true) sources.push(object as THREE.Mesh);
      });
    }
    const { flashMaterial, outlineMaterial, thickness } = this.spareHullMaterials.pop() ?? { flashMaterial: flashMaterialFor(), ...outlineFor() };
    const sortPoint = new THREE.Sphere(body.node.position.clone(), 0);
    const hulls: Hulls = {
      model,
      bake,
      sources,
      flash: sources.map((source) => this.hull(source, flashMaterial, 6)),
      flashMaterial,
      outline: sources.map((source) => this.hull(source, outlineMaterial, 3)),
      outlineMaterial,
      thickness,
      ink: undefined,
      unitsPerMeter: unitsPerMeter(sources, body.headHeight),
      sortPoint,
    };
    for (const mesh of [...hulls.flash, ...hulls.outline]) if (mesh instanceof THREE.SkinnedMesh) mesh.boundingSphere = sortPoint;
    this.hulls.set(entityId, hulls);
    return hulls;
  }

  /** Creeping Dark's ink over the body, beneath its flash, built over the meshes its hulls are the first time the body is under the dark. */
  private inkOver(entityId: string, body: EffectBody): Hulls['ink'] {
    const hulls = this.hullsFor(entityId, body);
    if (hulls === undefined) return undefined;
    if (hulls.ink === undefined) {
      const ink = this.spareInks.pop() ?? inkFor();
      const meshes = hulls.sources.map((source) => this.hull(source, ink.material, 5));
      for (const mesh of meshes) if (mesh instanceof THREE.SkinnedMesh) mesh.boundingSphere = hulls.sortPoint;
      hulls.ink = { ...ink, meshes };
    }
    return hulls.ink;
  }

  private hull(source: THREE.Mesh, material: THREE.Material, renderOrder: number): THREE.Mesh {
    let hull: THREE.Mesh;
    const skinned = source as THREE.SkinnedMesh;
    if (skinned.isSkinnedMesh) {
      // Bound where the effects' root holds it, at the origin, so the bones alone place it, as they do the model.
      const bound = new THREE.SkinnedMesh(source.geometry, material);
      bound.bind(skinned.skeleton, skinned.bindMatrix);
      hull = bound;
    } else {
      hull = new THREE.Mesh(source.geometry, material);
      hull.matrixAutoUpdate = false;
      hull.matrixWorldAutoUpdate = false;
      hull.onBeforeRender = () => hull.matrixWorld.copy(source.matrixWorld);
    }
    hull.visible = false;
    hull.frustumCulled = false;
    hull.renderOrder = renderOrder;
    this.root.add(hull);
    return hull;
  }

  private dropHulls(entityId: string): void {
    const hulls = this.hulls.get(entityId);
    if (hulls === undefined) return;
    for (const mesh of [...hulls.flash, ...hulls.outline, ...(hulls.ink?.meshes ?? [])]) mesh.removeFromParent();
    // The geometry and the skeleton are the model's; only the materials are the hulls' own, kept for the next hulls.
    const { flashMaterial, outlineMaterial, thickness, ink } = hulls;
    this.spareHullMaterials.push({ flashMaterial, outlineMaterial, thickness });
    if (ink !== undefined) this.spareInks.push({ material: ink.material, uniforms: ink.uniforms });
    this.hulls.delete(entityId);
  }
}

/**
 * When the clip's blow lands, in seconds from its start, on the model `characterModelId` names where
 * its own clip lands apart (`MODEL_STRIKE_AT`); at once for no clip, or one whose moment is not known.
 */
export function strikeDelay(clip: THREE.AnimationClip | undefined, characterModelId?: string): number {
  if (clip === undefined) return 0;
  const own = characterModelId === undefined ? undefined : MODEL_STRIKE_AT[characterModelId]?.[clip.name];
  return clip.duration * (own ?? STRIKE_AT[clip.name] ?? 0);
}

/** The highest of the stacks a boss holds, which its look grows with. */
function stacksOf(stackedLook: Stacked): number {
  return Math.max(0, ...stackedLook.stacks);
}

/** Plays one of a bud's clips once from `from` seconds in, holding its last frame, in place of whatever it played. */
function playBudClip(body: BudBody, name: string, from: number): void {
  const clip = body.clip(name);
  if (clip === undefined) return;
  body.mixer.stopAllAction();
  const action = body.mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.reset().play();
  action.time = Math.min(from, clip.duration);
}

function headingBetween(from: EffectBody, to: EffectBody): Heading {
  return headingFromVector(to.node.position.x - from.node.position.x, to.node.position.z - from.node.position.z);
}

function resetJolt(jolt: THREE.Object3D): void {
  jolt.position.set(0, 0, 0);
  jolt.rotation.set(0, 0, 0);
  jolt.scale.set(1, 1, 1);
}

/** Model units per meter of the body's standing height, from its meshes' rest bounds, which share one bind space. */
function unitsPerMeter(meshes: readonly THREE.Mesh[], headHeight: number): number {
  const bounds = new THREE.Box3();
  for (const mesh of meshes) {
    mesh.geometry.computeBoundingBox();
    bounds.union(mesh.geometry.boundingBox!);
  }
  const height = bounds.isEmpty() ? 0 : Math.max(bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z);
  return height > 0 && headHeight > 0 ? height / headHeight : 1;
}

/**
 * The arc's band, `segments` steps across `COMBAT.swingArcDegrees` from its left edge to its right,
 * with the share of the sweep and the radius at each vertex for the fragment stage.
 */
function arcGeometry(inner: number, outer: number): THREE.BufferGeometry {
  const segments = 48;
  const rings = 10;
  const span = THREE.MathUtils.degToRad(COMBAT.swingArcDegrees);
  const positions: number[] = [];
  const shares: number[] = [];
  const radii: number[] = [];
  const indices: number[] = [];
  for (let step = 0; step <= segments; step += 1) {
    const share = step / segments;
    const angle = span / 2 - share * span;
    for (let band = 0; band <= rings; band += 1) {
      const radius = inner + ((outer - inner) * band) / rings;
      positions.push(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
      shares.push(share);
      radii.push(radius);
    }
  }
  for (let step = 0; step < segments; step += 1) {
    for (let band = 0; band < rings; band += 1) {
      const a = step * (rings + 1) + band;
      const b = a + rings + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aShare', new THREE.Float32BufferAttribute(shares, 1));
  geometry.setAttribute('aRadius', new THREE.Float32BufferAttribute(radii, 1));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * The arc in line art: a rim at the reach, a lighter one inside, the sweep's leading edge as a
 * line, and a faint wash behind it. Drawn over the bodies, as a slash is: at the game's scale the
 * near Ghost would hide most of a depth-tested arc.
 */
const ARC_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uHead: { value: 0 },
    uFade: { value: 1 },
    uInner: { value: 0.2 },
    uOuter: { value: 1 },
    uTrail: { value: 0.35 },
    uRim: { value: 0.045 },
    uSpan: { value: THREE.MathUtils.degToRad(COMBAT.swingArcDegrees) },
  },
  vertexShader: /* glsl */ `
    attribute float aShare; attribute float aRadius; varying float vShare; varying float vRadius;
    void main() { vShare = aShare; vRadius = aRadius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uHead, uFade, uInner, uOuter, uTrail, uRim, uSpan;
    varying float vShare; varying float vRadius;
    void main() {
      float behind = uHead - vShare;
      if (behind < 0.0) discard;
      float near = 1.0 - smoothstep(0.0, uTrail, behind);
      float across = clamp((vRadius - uInner) / (uOuter - uInner), 0.0, 1.0);
      float rimOuter = 1.0 - smoothstep(uRim * 0.55, uRim, uOuter - vRadius);
      float rimInner = (1.0 - smoothstep(uRim * 0.3, uRim * 0.6, vRadius - uInner)) * 0.55;
      float headLine = (1.0 - smoothstep(uRim * 0.55, uRim, behind * uSpan * vRadius)) * smoothstep(0.0, 0.25, across);
      float wash = 0.16 * near * across;
      float alpha = max(max(rimOuter * mix(0.55, 1.0, near), rimInner * near), max(headLine * step(uHead, 0.999), wash));
      gl_FragColor = vec4(1.0, 1.0, 1.0, alpha * uFade);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

const ARC_GEOMETRIES = {
  swing: arcGeometry(ARC_SHAPES.swing.inner, ARC_SHAPES.swing.outer),
  cleave: arcGeometry(ARC_SHAPES.cleave.inner, ARC_SHAPES.cleave.outer),
} as const;

function arcMesh(kind: ArcKind): THREE.Mesh {
  const mesh = bandMesh(ARC_GEOMETRIES[kind]);
  setBand(mesh.material, ARC_SHAPES[kind]);
  return mesh;
}

/** A band drawn in the arc's material, so every arc and blade trail shares its program. */
function bandMesh(geometry: THREE.BufferGeometry): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const mesh = new THREE.Mesh(geometry, ARC_MATERIAL.clone());
  mesh.renderOrder = 5;
  return mesh;
}

/**
 * Sets the arc's material for a band whose rims stand at `inner` and `outer`, washed `trail` of the
 * sweep behind its leading edge, and, where given, swept through `span` radians, else the arc's.
 */
function setBand(material: THREE.ShaderMaterial, band: { inner: number; outer: number; trail: number; span?: number }): void {
  material.uniforms['uInner']!.value = band.inner;
  material.uniforms['uOuter']!.value = band.outer;
  material.uniforms['uTrail']!.value = band.trail;
  if (band.span !== undefined) material.uniforms['uSpan']!.value = band.span;
}

/** A blade's tip and grip at one moment, in its body model's own frame: `[tipX, tipY, tipZ, gripX, gripY, gripZ]`. */
type BladeSample = readonly [number, number, number, number, number, number];

/** A blade's trail as `bladeTrail` reads it from its samples, which `showBladeTrail` lays along the blade's tip. */
interface BladeTrail {
  /** Seconds into its clip as the trail starts. */
  startsAt: number;
  height: number;
  sweep: number;
  hold: number;
  fade: number;
  trail: number;
  /** The tip's path and the grip's, in the model's own frame. */
  tips: readonly THREE.Vector3[];
  grips: readonly THREE.Vector3[];
  /** How wide the band is, from the tip toward the grip, in the model's own units. */
  width: number;
  inner: number;
  outer: number;
  span: number;
}

/** How many samples every blade trail holds: a quarter frame apart over the 4 frames its blade strikes through. */
const BLADE_TRAIL_SAMPLES = 17;

/** How wide a blade's trail is, as a share of the blade from its tip to its grip. */
const BLADE_TRAIL_WIDTH = 0.5;

/**
 * The trail of a blade whose tip and grip pass `samples`, a quarter frame apart from `fromFrame` at
 * the pack's 24 frames a second, sweeping as the blade passes and holding and fading as a swing's
 * arc does. Its band runs along the tip's path and reaches from it toward the grip, so its outer rim
 * is where the tip passes. The arc's material reads a band round a center, so the tip is read as far
 * from one as its path is long, through a radian, which keeps the leading edge as wide as the arc's.
 */
function bladeTrail(fromFrame: number, samples: readonly BladeSample[]): BladeTrail {
  const tips = samples.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const grips = samples.map(([, , , x, y, z]) => new THREE.Vector3(x, y, z));
  const outer = tips.slice(1).reduce((sum, tip, index) => sum + tip.distanceTo(tips[index]!), 0);
  const width = BLADE_TRAIL_WIDTH * tips[0]!.distanceTo(grips[0]!);
  const { hold, fade, trail } = ARC_SHAPES.swing;
  return {
    startsAt: fromFrame / 24,
    height: 0,
    sweep: (samples.length - 1) / 4 / 24,
    hold,
    fade,
    trail,
    tips,
    grips,
    width,
    inner: outer - width,
    outer,
    span: 1,
  };
}

/**
 * A blade trail's band, `BLADE_TRAIL_SAMPLES` steps along the tip's path, each with a vertex on the
 * path and one toward the grip, laid for each swing by `showBladeTrail`, with the share of the sweep
 * at each step and the radius at each vertex for the arc's fragment stage.
 */
function bladeTrailGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(BLADE_TRAIL_SAMPLES * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute(
    'aShare',
    new THREE.BufferAttribute(
      new Float32Array(BLADE_TRAIL_SAMPLES * 2).map((_, index) => Math.floor(index / 2) / (BLADE_TRAIL_SAMPLES - 1)),
      1,
    ),
  );
  geometry.setAttribute('aRadius', new THREE.BufferAttribute(new Float32Array(BLADE_TRAIL_SAMPLES * 2), 1).setUsage(THREE.DynamicDrawUsage));
  const indices: number[] = [];
  for (let sample = 0; sample < BLADE_TRAIL_SAMPLES - 1; sample += 1) {
    const a = sample * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geometry.setIndex(indices);
  return geometry;
}

/** Where a blade trail's tip passes about the feet, the way it heads there, and the way the band reaches, as `showBladeTrail` lays it. */
const BLADE_TRAIL_TIPS = Array.from({ length: BLADE_TRAIL_SAMPLES }, () => new THREE.Vector3());
const BLADE_TRAIL_ALONG = new THREE.Vector3();
const BLADE_TRAIL_ACROSS = new THREE.Vector3();
const BLADE_TRAIL_GRIP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/**
 * A Twinblade's swing trails, by the clip whose blade each follows: the tip and the grip of the
 * pack's sword in the right hand and its dagger in the left, measured off the clips' hand bones over
 * the frames each blade strikes through, in the model's own frame before its scale (+X its left, +Y
 * up, +Z its front). The main hand's slice comes from the left across the front and finishes level
 * on the right, from frame 10 to 14. The off hand's chop comes down on the left, from above the
 * shoulder to the front, from frame 5 to 9.
 */
const BLADE_TRAILS: Readonly<Record<string, BladeTrail>> = {
  Dualwield_Chop_Main: bladeTrail(10, [
    [0.431, 0.573, 0.272, -0.145, 0.335, 0.28],
    [0.428, 0.543, 0.365, -0.154, 0.334, 0.292],
    [0.413, 0.513, 0.458, -0.164, 0.334, 0.303],
    [0.384, 0.484, 0.548, -0.174, 0.333, 0.313],
    [0.343, 0.458, 0.633, -0.183, 0.334, 0.323],
    [0.242, 0.413, 0.76, -0.198, 0.333, 0.326],
    [0.11, 0.374, 0.858, -0.212, 0.334, 0.326],
    [-0.042, 0.347, 0.92, -0.224, 0.336, 0.324],
    [-0.206, 0.333, 0.944, -0.234, 0.338, 0.321],
    [-0.339, 0.319, 0.907, -0.243, 0.338, 0.291],
    [-0.464, 0.312, 0.844, -0.248, 0.338, 0.26],
    [-0.578, 0.311, 0.758, -0.249, 0.34, 0.23],
    [-0.675, 0.318, 0.652, -0.246, 0.342, 0.199],
    [-0.721, 0.317, 0.57, -0.253, 0.338, 0.159],
    [-0.76, 0.32, 0.485, -0.255, 0.336, 0.119],
    [-0.789, 0.326, 0.398, -0.253, 0.337, 0.08],
    [-0.811, 0.334, 0.309, -0.247, 0.339, 0.044],
  ]),
  Dualwield_Chop_Off: bladeTrail(5, [
    [0.257, 0.855, 0.33, 0.216, 0.463, 0.17],
    [0.253, 0.828, 0.377, 0.208, 0.45, 0.187],
    [0.246, 0.8, 0.421, 0.199, 0.438, 0.203],
    [0.236, 0.771, 0.462, 0.189, 0.426, 0.218],
    [0.223, 0.741, 0.5, 0.179, 0.414, 0.232],
    [0.229, 0.67, 0.557, 0.175, 0.388, 0.244],
    [0.223, 0.591, 0.607, 0.168, 0.363, 0.253],
    [0.204, 0.506, 0.647, 0.156, 0.338, 0.26],
    [0.171, 0.418, 0.676, 0.142, 0.315, 0.265],
    [0.171, 0.384, 0.682, 0.14, 0.307, 0.265],
    [0.169, 0.349, 0.686, 0.138, 0.299, 0.266],
    [0.166, 0.314, 0.689, 0.134, 0.291, 0.266],
    [0.16, 0.28, 0.689, 0.131, 0.284, 0.265],
    [0.166, 0.276, 0.685, 0.132, 0.284, 0.261],
    [0.172, 0.272, 0.68, 0.133, 0.283, 0.257],
    [0.178, 0.268, 0.676, 0.134, 0.283, 0.253],
    [0.183, 0.264, 0.671, 0.135, 0.283, 0.249],
  ]),
};

/** Whether the body holds a weapon in each hand, as a Twinblade does, by the outfit it is drawn in. */
function holdsTwoWeapons(body: EffectBody | undefined): boolean {
  return HANDS.every((hand) => {
    const baseId = body?.outfit?.find((piece) => piece.slot === hand)?.baseId;
    return baseId !== undefined && isBaseItemId(baseId) && baseItem(baseId).weapon !== undefined;
  });
}

const CRESCENT_GEOMETRY = arcGeometry(CRESCENT.inner, CRESCENT.outer);

/**
 * Moonstrike's crescent: the arc's band filled in moonlight `uThick` deep at its middle and tapering
 * to points at its ends, under a white rim at the reach, its inner edge a moonlit line, and the
 * sweep's leading edge white. Drawn over the bodies, as the arc is.
 */
const CRESCENT_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uHead: { value: 0 },
    uFade: { value: 1 },
    uOuter: { value: CRESCENT.outer },
    uRim: { value: 0.05 },
    uFill: { value: CRESCENT.fill },
    uThick: { value: CRESCENT.thick },
    uSpan: { value: THREE.MathUtils.degToRad(COMBAT.swingArcDegrees) },
    uColor: { value: new THREE.Color(MOONLIGHT) },
  },
  vertexShader: /* glsl */ `
    attribute float aShare; attribute float aRadius; varying float vShare; varying float vRadius;
    void main() { vShare = aShare; vRadius = aRadius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uHead, uFade, uOuter, uRim, uFill, uSpan, uThick; uniform vec3 uColor;
    varying float vShare; varying float vRadius;
    void main() {
      float behind = uHead - vShare;
      if (behind < 0.0) discard;
      // The sine dips under zero at the arc's ends by rounding, where a power of it is undefined.
      float thick = pow(max(sin(3.14159265 * vShare), 0.0), 0.6);
      float inside = vRadius - (uOuter - uThick * thick);
      if (inside < -uRim) discard;
      float rimOuter = 1.0 - smoothstep(uRim * 0.5, uRim, uOuter - vRadius);
      float rimInner = 1.0 - smoothstep(0.0, uRim, abs(inside));
      float body = smoothstep(-uRim * 0.5, uRim * 0.5, inside);
      float headLine = (1.0 - smoothstep(uRim * 0.6, uRim * 1.2, behind * uSpan * vRadius)) * body * step(uHead, 0.999);
      float alpha = max(max(rimOuter * body, rimInner * 0.8), max(headLine, uFill * body));
      gl_FragColor = vec4(mix(uColor, vec3(1.0), max(rimOuter, headLine)), alpha * uFade);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function crescentMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(CRESCENT_GEOMETRY, CRESCENT_MATERIAL.clone());
  mesh.renderOrder = 5;
  return mesh;
}

/** Hands a flat mark's fragments their place on it and in the space. */
const FLOOR_VERTEX =
  'varying vec2 vPlane, vGround; void main() { vPlane = position.xy; vec4 at = modelMatrix * vec4(position, 1.0); vGround = at.xz; gl_Position = projectionMatrix * viewMatrix * at; }';

/**
 * A flat band on one quad, for every wave, pulse, and puff of dust. For a raise's ring it is drawn as
 * far round as `uArc` says from its north, clockwise seen from above, over the rest at `uTrack` of
 * its brightness. For a binding's runes it is broken into `uDash` strokes, turned round by `uSpin`
 * of a turn.
 */
const RING_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uRadius: { value: 0.5 },
    uWidth: { value: 0.05 },
    uMax: { value: 1 },
    uAlpha: { value: 1 },
    uArc: { value: 1 },
    uTrack: { value: 0 },
    uDash: { value: 0 },
    uSpin: { value: 0 },
    uColor: { value: new THREE.Color(WHITE) },
    uFloor: { value: EVERYWHERE },
  },
  vertexShader: FLOOR_VERTEX,
  fragmentShader: /* glsl */ `
    uniform float uRadius, uWidth, uMax, uAlpha, uArc, uTrack, uDash, uSpin; uniform vec3 uColor; varying vec2 vPlane, vGround;
    ${KEEP_TO_FLOOR_GLSL}
    void main() {
      keepToFloor(vGround);
      float turn = fract(atan(vPlane.x, vPlane.y) / 6.2831853 + 1.0);
      float drawn = uArc < 1.0 && turn > uArc ? uTrack : 1.0;
      if (drawn <= 0.0) discard;
      if (uDash > 0.0 && fract((turn + uSpin) * uDash) > 0.6) discard;
      float along = length(vPlane) * uMax;
      float soft = max(0.012, uWidth * 0.35);
      float alpha = 1.0 - smoothstep(uWidth * 0.5 - soft, uWidth * 0.5, abs(along - uRadius));
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(uColor, alpha * uAlpha * drawn);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
});

const RING_QUAD = new THREE.PlaneGeometry(2, 2);

function ringMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(RING_QUAD, RING_MATERIAL.clone());
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 4;
  return mesh;
}

/** How far a raise's ring is turned: its north away from the camera, so its arc starts where no body lying in it or standing by covers it. */
const RAISE_RING_TURN = Math.atan2(TOWARD_CAMERA.x, TOWARD_CAMERA.z);

const MOTES = 14;
/** The slowest mote takes this many times its cloud's life to rise, so a burst runs that long. */
const MOTE_LONGEST_LIFE = 1.6;

/**
 * Motes of light round +Y: a quad each, at its own bearing, distance, pace, and start, rising and
 * drawing in a little as it goes, each a small cross of light with a bright core.
 */
const MOTE_GEOMETRY = (() => {
  const corners: number[] = [];
  const seeds: number[] = [];
  const indices: number[] = [];
  const random = seededSequence(189);
  for (let mote = 0; mote < MOTES; mote += 1) {
    const angle = ((mote + random() * 0.6) / MOTES) * Math.PI * 2;
    const reach = 0.45 + random() * 0.55;
    const pace = 0.7 + random() * 0.6;
    const start = random();
    for (const corner of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      corners.push(...corner);
      seeds.push(angle, reach, pace, start);
    }
    const base = mote * 4;
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>(MOTES * 12).fill(0), 3));
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 4));
  geometry.setIndex(indices);
  return geometry;
})();

/** Drawn over the bodies, as the light rising through a body has to read through it. */
const MOTE_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uT: { value: 0 },
    uLife: { value: 1 },
    uSpread: { value: 0.5 },
    uRise: { value: 1 },
    uSize: { value: 0.06 },
    uStream: { value: 0 },
    uAlpha: { value: 1 },
    uColor: { value: new THREE.Color(MOONLIGHT) },
  },
  vertexShader: /* glsl */ `
    attribute vec2 aCorner; attribute vec4 aSeed;
    uniform float uT, uLife, uSpread, uRise, uSize, uStream;
    varying vec2 vCorner; varying float vFade;
    void main() {
      float burst = clamp(uT / uLife * aSeed.z - aSeed.w * 0.35, 0.0, 1.0);
      float k = uStream > 0.5 ? fract(uT / uLife * aSeed.z + aSeed.w) : burst;
      float r = uSpread * aSeed.y * (1.0 - 0.35 * k);
      vec4 viewed = modelViewMatrix * vec4(cos(aSeed.x) * r, uRise * k, sin(aSeed.x) * r, 1.0);
      viewed.xy += aCorner * uSize * (1.0 - 0.45 * k);
      gl_Position = projectionMatrix * viewed;
      vCorner = aCorner;
      vFade = sin(k * 3.14159265);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha; uniform vec3 uColor; varying vec2 vCorner; varying float vFade;
    void main() {
      vec2 c = abs(vCorner);
      float cross = max((1.0 - smoothstep(0.12, 0.24, c.x)) * (1.0 - smoothstep(0.7, 1.0, c.y)), (1.0 - smoothstep(0.12, 0.24, c.y)) * (1.0 - smoothstep(0.7, 1.0, c.x)));
      float core = 1.0 - smoothstep(0.18, 0.38, length(vCorner));
      float alpha = max(cross, core) * vFade * uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.6), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
});

function moteMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(MOTE_GEOMETRY, MOTE_MATERIAL.clone());
  mesh.renderOrder = 7;
  return mesh;
}

const BEAM_SAMPLES = 24;

/** A band between two points, `aAlong` from one to the other and `aSide` across it, which the vertex stage lays out. */
const BEAM_GEOMETRY = (() => {
  const along: number[] = [];
  const side: number[] = [];
  const indices: number[] = [];
  for (let sample = 0; sample < BEAM_SAMPLES; sample += 1) {
    along.push(sample / (BEAM_SAMPLES - 1), sample / (BEAM_SAMPLES - 1));
    side.push(-1, 1);
    if (sample < BEAM_SAMPLES - 1) indices.push(sample * 2, sample * 2 + 2, sample * 2 + 1, sample * 2 + 1, sample * 2 + 2, sample * 2 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>(BEAM_SAMPLES * 6).fill(0), 3));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * A beam in line art: two edges arching a little over the line between its ends, facing the
 * camera, with dashes of light flowing along it toward its far end. Drawn over the bodies, which
 * stand between a Healer and whom they mend as often as not.
 */
const BEAM_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uFrom: { value: new THREE.Vector3() },
    uTo: { value: new THREE.Vector3() },
    uT: { value: 0 },
    uAlpha: { value: 1 },
    uWidth: { value: 0.09 },
    uArch: { value: 0.25 },
    uColor: { value: new THREE.Color(MOONLIGHT) },
  },
  vertexShader: /* glsl */ `
    attribute float aAlong; attribute float aSide;
    uniform vec3 uFrom, uTo; uniform float uWidth, uArch;
    varying float vAlong; varying float vSide;
    void main() {
      vec3 at = mix(uFrom, uTo, aAlong) + vec3(0.0, sin(aAlong * 3.14159265) * uArch, 0.0);
      vec4 viewed = viewMatrix * vec4(at, 1.0);
      vec2 along = (viewMatrix * vec4(uTo - uFrom, 0.0)).xy;
      vec2 across = normalize(vec2(-along.y, along.x) + 1e-5);
      viewed.xy += across * aSide * uWidth * 0.5 * (0.6 + 0.4 * sin(aAlong * 3.14159265));
      gl_Position = projectionMatrix * viewed;
      vAlong = aAlong;
      vSide = aSide;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uT, uAlpha; uniform vec3 uColor; varying float vAlong; varying float vSide;
    void main() {
      float edge = smoothstep(0.55, 0.85, abs(vSide));
      float flow = fract(vAlong * 5.0 - uT * 2.2);
      float dash = smoothstep(0.0, 0.12, flow) * (1.0 - smoothstep(0.3, 0.45, flow)) * (1.0 - smoothstep(0.2, 0.6, abs(vSide)));
      float ends = smoothstep(0.0, 0.08, vAlong) * smoothstep(0.0, 0.08, 1.0 - vAlong);
      float alpha = max(edge * 0.75, max(dash, 0.12)) * ends * uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), dash * 0.5), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function beamMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(BEAM_GEOMETRY, BEAM_MATERIAL.clone());
  mesh.renderOrder = 6;
  return mesh;
}

const SPARK_STREAKS = 9;

/** Streaks in a cone round +Z, the way the blow travels, lifted a little: a quad each, stretched along its direction in the vertex stage. */
const SPARK_GEOMETRY = (() => {
  const directions: number[] = [];
  const corners: number[] = [];
  const speeds: number[] = [];
  const indices: number[] = [];
  const random = seededSequence(13);
  for (let streak = 0; streak < SPARK_STREAKS; streak += 1) {
    const yaw = (random() - 0.5) * 2.2;
    const pitch = (random() - 0.25) * 1.1;
    const { x, y, z } = directionAt(yaw, pitch);
    const speed = 0.55 + random() * 0.6;
    for (const corner of [
      [0, -1],
      [0, 1],
      [1, -1],
      [1, 1],
    ]) {
      directions.push(x, y, z);
      corners.push(...corner);
      speeds.push(speed);
    }
    const base = streak * 4;
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>(SPARK_STREAKS * 12).fill(0), 3));
  geometry.setAttribute('aDirection', new THREE.Float32BufferAttribute(directions, 3));
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setAttribute('aSpeed', new THREE.Float32BufferAttribute(speeds, 1));
  geometry.setIndex(indices);
  return geometry;
})();

/** Sparks fly out along their streaks and drop by `uFall` over the ground's up, whichever way the mesh is turned. */
const SPARK_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uT: { value: 0 },
    uLen: { value: 0.2 },
    uWidth: { value: 0.035 },
    uTravel: { value: 0.38 },
    uFall: { value: 0 },
    uColor: { value: new THREE.Color(WHITE) },
  },
  vertexShader: /* glsl */ `
    attribute vec3 aDirection; attribute vec2 aCorner; attribute float aSpeed;
    uniform float uT, uLen, uWidth, uTravel, uFall;
    void main() {
      float eased = 1.0 - pow(1.0 - uT, 3.0);
      float tail = 0.04 + uTravel * aSpeed * eased;
      float tip = tail + uLen * aSpeed * (1.0 - uT);
      vec4 placed = modelMatrix * vec4(aDirection * mix(tail, tip, aCorner.x), 1.0);
      placed.y -= uFall * uT * uT;
      vec4 viewed = viewMatrix * placed;
      vec3 along = (modelViewMatrix * vec4(aDirection, 0.0)).xyz;
      vec2 across = normalize(vec2(-along.y, along.x) + 1e-5);
      viewed.xy += across * aCorner.y * uWidth * 0.5;
      gl_Position = projectionMatrix * viewed;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uT; uniform vec3 uColor;
    void main() {
      gl_FragColor = vec4(mix(vec3(1.0), uColor, min(1.0, uT * 1.6)), 1.0 - uT * uT);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
});

function sparkMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(SPARK_GEOMETRY, SPARK_MATERIAL.clone());
  mesh.renderOrder = 8;
  return mesh;
}

/** A lunge's trail: a band of two rows of vertices, its edges drawn as lines over a faint fill, fading with each sample's age. */
const TRAIL_MATERIAL = new THREE.ShaderMaterial({
  uniforms: { uLife: { value: LUNGE_TRAIL_SECONDS } },
  vertexShader: /* glsl */ `attribute float aSide; attribute float aAge; varying float vSide; varying float vAge; void main() { vSide = aSide; vAge = aAge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uLife; varying float vSide; varying float vAge;
    void main() {
      float life = clamp(1.0 - vAge / uLife, 0.0, 1.0);
      float edge = max(1.0 - smoothstep(0.1, 0.18, vSide), smoothstep(0.82, 0.9, vSide));
      float alpha = max(edge, 0.2) * life;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(1.0, 1.0, 1.0, alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function trailMesh(): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LUNGE_TRAIL_SAMPLES * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute(
    'aSide',
    new THREE.BufferAttribute(
      new Float32Array(LUNGE_TRAIL_SAMPLES * 2).map((_, index) => index % 2),
      1,
    ),
  );
  geometry.setAttribute('aAge', new THREE.BufferAttribute(new Float32Array(LUNGE_TRAIL_SAMPLES * 2), 1).setUsage(THREE.DynamicDrawUsage));
  const indices: number[] = [];
  for (let sample = 0; sample < LUNGE_TRAIL_SAMPLES - 1; sample += 1) {
    const a = sample * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, TRAIL_MATERIAL.clone());
  mesh.renderOrder = 4;
  return mesh;
}

/**
 * A ward's shell: a sphere of facets, each face carrying its corners' share of it (`aBary`), its
 * middle (`aCenter`), and a draw of its own (`aFacet`) that orders when it forms and when a blow
 * knocks it out.
 */
const SHELL_GEOMETRY = (() => {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.getAttribute('position');
  const bary: number[] = [];
  const centers: number[] = [];
  const facets: number[] = [];
  const random = seededSequence(5);
  const corner = new THREE.Vector3();
  for (let face = 0; face < position.count / 3; face += 1) {
    const center = new THREE.Vector3();
    for (let index = 0; index < 3; index += 1) center.add(corner.fromBufferAttribute(position, face * 3 + index));
    center.divideScalar(3);
    const facet = random();
    for (let index = 0; index < 3; index += 1) {
      bary.push(index === 0 ? 1 : 0, index === 1 ? 1 : 0, index === 2 ? 1 : 0);
      centers.push(center.x, center.y, center.z);
      facets.push(facet);
    }
  }
  geometry.setAttribute('aBary', new THREE.Float32BufferAttribute(bary, 3));
  geometry.setAttribute('aCenter', new THREE.Float32BufferAttribute(centers, 3));
  geometry.setAttribute('aFacet', new THREE.Float32BufferAttribute(facets, 1));
  return geometry;
})();

/**
 * The shell in line art: each facet's edges, brighter where the shell turns away from the camera,
 * over a faint fill, its far side dimmer. The facets drawn are those formed (`uForm`) and not yet
 * knocked out (`uCrack`); a blow flashes it (`uFlash`), and spent, its facets fly out (`uBurst`,
 * moved by `uFly`) as it fades. Drawn over the bodies, round the one it shields.
 */
const SHELL_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uAlpha: { value: 1 },
    uForm: { value: 1 },
    uCrack: { value: 0 },
    uFlash: { value: 0 },
    uBurst: { value: 0 },
    uFly: { value: 1 },
    uColor: { value: new THREE.Color(DREAM_COLOR) },
  },
  vertexShader: /* glsl */ `
    attribute vec3 aBary; attribute vec3 aCenter; attribute float aFacet;
    uniform float uBurst, uFly;
    varying vec3 vBary; varying float vFacet; varying float vRim;
    void main() {
      vec3 outward = normalize(aCenter);
      vec3 shrunk = mix(position, aCenter, uBurst * 0.6) + outward * uBurst * uFly * (0.5 + aFacet);
      vec3 normal = normalize(mat3(modelMatrix) * outward);
      vec3 toCamera = normalize(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]));
      vRim = 1.0 - abs(dot(normal, toCamera));
      vBary = aBary;
      vFacet = aFacet;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(shrunk, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha, uForm, uCrack, uFlash, uBurst; uniform vec3 uColor;
    varying vec3 vBary; varying float vFacet; varying float vRim;
    void main() {
      if (vFacet > uForm || vFacet < uCrack) discard;
      float edge = 1.0 - smoothstep(0.03, 0.075, min(min(vBary.x, vBary.y), vBary.z));
      float fill = 0.05 + 0.2 * vRim * vRim;
      float side = gl_FrontFacing ? 1.0 : 0.45;
      float alpha = (max(edge * (0.5 + 0.5 * vRim), fill) + uFlash * (0.3 + 0.4 * edge)) * side * uAlpha * (1.0 - uBurst);
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), min(1.0, edge * 0.55 + uFlash * 0.6)), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function shellMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(SHELL_GEOMETRY, SHELL_MATERIAL.clone());
  mesh.renderOrder = 6;
  return mesh;
}

const BOLT_SAMPLES = 16;

/**
 * A bolt: a band from its tail (`aStretch` 0) to its head (1), `aSide` across it, and a quad at its
 * head (`aHead`), each corner at `aCorner`, which the vertex stage lays along its flight, facing the camera.
 */
const BOLT_GEOMETRY = (() => {
  const stretch: number[] = [];
  const side: number[] = [];
  const head: number[] = [];
  const corners: number[] = [];
  const indices: number[] = [];
  for (let sample = 0; sample < BOLT_SAMPLES; sample += 1) {
    const along = sample / (BOLT_SAMPLES - 1);
    stretch.push(along, along);
    side.push(-1, 1);
    head.push(0, 0);
    corners.push(0, 0, 0, 0);
    if (sample < BOLT_SAMPLES - 1) indices.push(sample * 2, sample * 2 + 2, sample * 2 + 1, sample * 2 + 1, sample * 2 + 2, sample * 2 + 3);
  }
  const base = BOLT_SAMPLES * 2;
  for (const corner of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    stretch.push(1);
    side.push(0);
    head.push(1);
    corners.push(...corner);
  }
  indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>((base + 4) * 3).fill(0), 3));
  geometry.setAttribute('aStretch', new THREE.Float32BufferAttribute(stretch, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geometry.setAttribute('aHead', new THREE.Float32BufferAttribute(head, 1));
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * A bolt in line art: a trail that crackles, its samples thrown across it at random and thrown
 * again many times a second, its segments flickering, thinning to nothing at its tail, under a shard
 * at its head pointing the way it flies, white-hot at its core and harsh violet at its edges. Drawn
 * over the bodies, which stand between a Mystic and the nightmare as often as not.
 */
const BOLT_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uHead: { value: new THREE.Vector3() },
    uTail: { value: new THREE.Vector3() },
    uAxis: { value: new THREE.Vector3(1, 0, 0) },
    uWidth: { value: 0.16 },
    uJag: { value: 0.09 },
    uLength: { value: 0.7 },
    uSize: { value: 0.13 },
    uT: { value: 0 },
    uAlpha: { value: 1 },
    uColor: { value: new THREE.Color(BOLT_COLOR) },
  },
  vertexShader: /* glsl */ `
    attribute float aStretch; attribute float aSide; attribute float aHead; attribute vec2 aCorner;
    uniform vec3 uHead, uTail, uAxis; uniform float uWidth, uJag, uLength, uSize, uT;
    varying float vStretch; varying float vSide; varying float vHead; varying vec2 vCorner;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      vec4 viewed = viewMatrix * vec4(mix(uTail, uHead, aStretch), 1.0);
      vec2 axis = normalize((viewMatrix * vec4(uAxis, 0.0)).xy + 1e-5);
      vec2 across = vec2(-axis.y, axis.x);
      if (aHead > 0.5) {
        viewed.xy += axis * (aCorner.x * 0.5 - 0.5) * uLength + across * aCorner.y * uSize;
      } else {
        float joint = floor(aStretch * ${(BOLT_SAMPLES - 1).toFixed(1)} + 0.5);
        float jag = (hash(joint * 12.9898 + floor(uT * 30.0) * 78.233) * 2.0 - 1.0) * uJag * min(1.0, (1.0 - aStretch) * 4.0);
        viewed.xy += across * (jag + aSide * uWidth * 0.5 * pow(aStretch, 0.7));
      }
      gl_Position = projectionMatrix * viewed;
      vStretch = aStretch;
      vSide = aSide;
      vHead = aHead;
      vCorner = aCorner;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uT, uAlpha; uniform vec3 uColor;
    varying float vStretch; varying float vSide; varying float vHead; varying vec2 vCorner;
    float hash(float n) { return fract(sin(n) * 43758.5453); }
    void main() {
      float alpha;
      float white;
      if (vHead > 0.5) {
        float along = vCorner.x * 0.5 + 0.5;
        float half_ = along < 0.3 ? along / 0.3 : pow((1.0 - along) / 0.7, 1.3);
        float d = abs(vCorner.y) / max(half_, 1e-3);
        alpha = 1.0 - smoothstep(0.85, 1.0, d);
        white = (1.0 - smoothstep(0.15, 0.6, d)) * smoothstep(0.05, 0.35, along);
      } else {
        float segment = floor(vStretch * ${(BOLT_SAMPLES - 1).toFixed(1)});
        float flicker = 0.3 + 0.7 * step(0.3, hash(segment * 7.13 + floor(uT * 30.0) * 3.71));
        float core = 1.0 - smoothstep(0.0, 0.7, abs(vSide));
        alpha = (0.45 + 0.55 * core) * flicker * pow(vStretch, 0.6);
        white = 0.9 * core;
      }
      alpha *= uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), white), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function boltMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(BOLT_GEOMETRY, BOLT_MATERIAL.clone());
  mesh.renderOrder = 8;
  return mesh;
}

/** Where the body holds the Moonstone: its off hand's bone. */
function moonstoneAt(body: EffectBody, out: THREE.Vector3): THREE.Vector3 {
  return boneAt(body, MOONSTONE_BONE, out);
}

/** Where the body's bone is, read as a rope reads a hand, or as high as a bolt leaves a body without it. */
function boneAt(body: EffectBody, name: string, out: THREE.Vector3): THREE.Vector3 {
  const bone = body.modelHolder.getObjectByName(name);
  if (bone === undefined) return out.set(body.node.position.x, body.node.position.y + body.headHeight * BOLT_HAND, body.node.position.z);
  bone.updateWorldMatrix(true, false);
  return bone.getWorldPosition(out);
}

const ORB_SAMPLES = 20;

/**
 * An orb's trail, `ORB_SAMPLES` pairs along it, `aAlong` from its tail to its head and `aSide`
 * across it, and its glow's quad at the head, marked by `aHead` with its corners at `aCorner`.
 */
const ORB_GEOMETRY = (() => {
  const along: number[] = [];
  const sides: number[] = [];
  const heads: number[] = [];
  const corners: number[] = [];
  const indices: number[] = [];
  for (let sample = 0; sample < ORB_SAMPLES; sample += 1) {
    along.push(sample / (ORB_SAMPLES - 1), sample / (ORB_SAMPLES - 1));
    sides.push(-1, 1);
    heads.push(0, 0);
    corners.push(0, 0, 0, 0);
    const base = sample * 2;
    if (sample < ORB_SAMPLES - 1) indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const head = ORB_SAMPLES * 2;
  for (const corner of [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ]) {
    along.push(1);
    sides.push(0);
    heads.push(1);
    corners.push(...corner);
  }
  indices.push(head, head + 1, head + 2, head + 2, head + 1, head + 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>((head + 4) * 3).fill(0), 3));
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setAttribute('aHead', new THREE.Float32BufferAttribute(heads, 1));
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corners, 2));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * An orb of the Moonstone's light, soft and round, white at its core and moonlight at its rim, so it
 * never reads as Dream-Bolt's crackling shard. It flies from `uFrom` to `uTo`, bowed `uBow` off the
 * line at its middle, easing a little in and out. `uHead` and `uTail` are how far through its
 * flight its head and its trail's tail are, the trail widening from its tail to the head, `uWidth`
 * across, and the glow `uSize` to each side of the head. Drawn over the bodies.
 */
const ORB_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uFrom: { value: new THREE.Vector3() },
    uTo: { value: new THREE.Vector3() },
    uBow: { value: new THREE.Vector3() },
    uHead: { value: 0 },
    uTail: { value: 0 },
    uSize: { value: SHARED_LIGHT.size },
    uWidth: { value: SHARED_LIGHT.trailWidth },
    uAlpha: { value: 1 },
    uTrailAlpha: { value: 1 },
    uColor: { value: new THREE.Color(MOONLIGHT) },
  },
  vertexShader: /* glsl */ `
    attribute float aAlong; attribute float aSide; attribute float aHead; attribute vec2 aCorner;
    uniform vec3 uFrom, uTo, uBow; uniform float uHead, uTail, uSize, uWidth;
    varying float vAlong; varying float vSide; varying float vHead; varying vec2 vCorner;
    vec3 flown(float share) {
      float u = clamp(share, 0.0, 1.0);
      float inOut = u < 0.5 ? 4.0 * u * u * u : 1.0 - pow(2.0 - 2.0 * u, 3.0) / 2.0;
      float k = 0.3 * inOut + 0.7 * u;
      return mix(uFrom, uTo, k) + sin(3.14159265 * k) * uBow;
    }
    void main() {
      float share = aHead > 0.5 ? uHead : mix(uTail, uHead, aAlong);
      vec4 viewed = viewMatrix * vec4(flown(share), 1.0);
      if (aHead > 0.5) {
        viewed.xy += aCorner * uSize;
      } else {
        vec2 along = (viewMatrix * vec4(flown(share + 0.01) - flown(share - 0.01), 0.0)).xy;
        vec2 across = normalize(vec2(-along.y, along.x) + 1e-5);
        viewed.xy += across * aSide * uWidth * 0.5 * aAlong;
      }
      gl_Position = projectionMatrix * viewed;
      vAlong = aAlong;
      vSide = aSide;
      vHead = aHead;
      vCorner = aCorner;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha, uTrailAlpha; uniform vec3 uColor;
    varying float vAlong; varying float vSide; varying float vHead; varying vec2 vCorner;
    void main() {
      float alpha;
      float white;
      if (vHead > 0.5) {
        float d = length(vCorner);
        float core = 1.0 - smoothstep(0.16, 0.4, d);
        float halo = pow(1.0 - smoothstep(0.0, 1.0, d), 1.6);
        alpha = max(core, halo * 0.9) * uAlpha;
        white = core;
      } else {
        float core = 1.0 - smoothstep(0.0, 0.8, abs(vSide));
        alpha = pow(vAlong, 1.1) * (0.45 + 0.55 * core) * uTrailAlpha;
        white = 0.7 * core * vAlong;
      }
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), white), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function orbMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(ORB_GEOMETRY, ORB_MATERIAL.clone());
  mesh.renderOrder = 8;
  return mesh;
}

const CRACK_RAYS = 7;
const CRACK_JOINTS = 3;

/**
 * A crack's rays out from its middle, in the plane facing the camera: each a run of straight
 * segments kinked at its joints and thinning to its tip, a quad per segment with its corners at
 * `aPoint`, `aReach` the share of its ray's length from the middle, and `aSide` across it.
 */
const CRACK_GEOMETRY = (() => {
  const points: number[] = [];
  const reaches: number[] = [];
  const sides: number[] = [];
  const indices: number[] = [];
  const random = seededSequence(344);
  for (let ray = 0; ray < CRACK_RAYS; ray += 1) {
    let angle = ((ray + random() * 0.5) / CRACK_RAYS) * Math.PI * 2;
    const step = (0.3 + random() * 0.3) / CRACK_JOINTS;
    let x = 0;
    let y = 0;
    for (let joint = 0; joint < CRACK_JOINTS; joint += 1) {
      const from = joint / CRACK_JOINTS;
      const to = (joint + 1) / CRACK_JOINTS;
      const nextX = x + Math.cos(angle) * step;
      const nextY = y + Math.sin(angle) * step;
      const sideX = -Math.sin(angle);
      const sideY = Math.cos(angle);
      const halfFrom = 0.03 * (1 - 0.8 * from);
      const halfTo = 0.03 * (1 - 0.8 * to);
      const base = points.length / 2;
      points.push(x - sideX * halfFrom, y - sideY * halfFrom, x + sideX * halfFrom, y + sideY * halfFrom);
      points.push(nextX - sideX * halfTo, nextY - sideY * halfTo, nextX + sideX * halfTo, nextY + sideY * halfTo);
      reaches.push(from, from, to, to);
      sides.push(-1, 1, -1, 1);
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      x = nextX;
      y = nextY;
      angle += (random() - 0.5) * 1.1;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>((points.length / 2) * 3).fill(0), 3));
  geometry.setAttribute('aPoint', new THREE.Float32BufferAttribute(points, 2));
  geometry.setAttribute('aReach', new THREE.Float32BufferAttribute(reaches, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * A crack in line art: its rays drawn out to `uGrow` of their length, turned by `uSpin`, white down
 * their middles and violet at their edges, the white cooling toward their tips. Drawn over the body
 * it splits.
 */
const CRACK_MATERIAL = new THREE.ShaderMaterial({
  uniforms: { uGrow: { value: 1 }, uSpin: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(BOLT_COLOR) } },
  vertexShader: /* glsl */ `
    attribute vec2 aPoint; attribute float aReach; attribute float aSide;
    uniform float uSpin;
    varying float vReach; varying float vSide;
    void main() {
      vec4 viewed = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      viewed.xy += mat2(cos(uSpin), sin(uSpin), -sin(uSpin), cos(uSpin)) * aPoint;
      gl_Position = projectionMatrix * viewed;
      vReach = aReach;
      vSide = aSide;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uGrow, uAlpha; uniform vec3 uColor; varying float vReach; varying float vSide;
    void main() {
      if (vReach > uGrow) discard;
      float core = 1.0 - smoothstep(0.15, 0.7, abs(vSide));
      float alpha = (1.0 - 0.5 * smoothstep(0.7, 1.0, abs(vSide))) * uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), core * (1.0 - 0.6 * vReach)), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function crackMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(CRACK_GEOMETRY, CRACK_MATERIAL.clone());
  mesh.renderOrder = 8;
  return mesh;
}

const TETHERS = 6;
const TETHER_SAMPLES = 10;

/** A binding's tethers: `aTether` says which, `aLength` how far from its runes up to its grip, and `aSide` across it. */
const TETHER_GEOMETRY = (() => {
  const tethers: number[] = [];
  const lengths: number[] = [];
  const sides: number[] = [];
  const indices: number[] = [];
  for (let tether = 0; tether < TETHERS; tether += 1) {
    const base = tether * TETHER_SAMPLES * 2;
    for (let sample = 0; sample < TETHER_SAMPLES; sample += 1) {
      const length = sample / (TETHER_SAMPLES - 1);
      tethers.push(tether, tether);
      lengths.push(length, length);
      sides.push(-1, 1);
      const at = base + sample * 2;
      if (sample < TETHER_SAMPLES - 1) indices.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Array<number>(TETHERS * TETHER_SAMPLES * 6).fill(0), 3));
  geometry.setAttribute('aTether', new THREE.Float32BufferAttribute(tethers, 1));
  geometry.setAttribute('aLength', new THREE.Float32BufferAttribute(lengths, 1));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * Tethers in line art, each from a point on the runes round the feet (`uCenter`, `uRadius`) up to a
 * grip on the body (`uGrip` out, `uHeight` up), reaching as far as `uReach` of the way: two edges and
 * the links of a chain, each tether flickering on its own beat while `uT` runs. Drawn over the
 * bodies, so the tethers behind one still show.
 */
const TETHER_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uCenter: { value: new THREE.Vector3() },
    uRadius: { value: 0.85 },
    uGrip: { value: 0.25 },
    uHeight: { value: 0.8 },
    uReach: { value: 1 },
    uWidth: { value: 0.07 },
    uT: { value: 0 },
    uAlpha: { value: 1 },
    uColor: { value: new THREE.Color(DREAM_COLOR) },
  },
  vertexShader: /* glsl */ `
    attribute float aTether; attribute float aLength; attribute float aSide;
    uniform vec3 uCenter; uniform float uRadius, uGrip, uHeight, uReach, uWidth;
    varying float vLength; varying float vSide; varying float vTether;
    void main() {
      float angle = (aTether + 0.25) * 6.2831853 / ${TETHERS.toFixed(1)};
      vec3 out_ = vec3(cos(angle), 0.0, sin(angle));
      vec3 anchor = uCenter + out_ * uRadius;
      vec3 grip = uCenter + out_ * uGrip + vec3(0.0, uHeight, 0.0);
      vec4 viewed = viewMatrix * vec4(mix(anchor, grip, aLength * uReach), 1.0);
      vec2 axis = (viewMatrix * vec4(grip - anchor, 0.0)).xy;
      vec2 across = normalize(vec2(-axis.y, axis.x) + 1e-5);
      viewed.xy += across * aSide * uWidth * 0.5;
      gl_Position = projectionMatrix * viewed;
      vLength = aLength;
      vSide = aSide;
      vTether = aTether;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uT, uAlpha; uniform vec3 uColor;
    varying float vLength; varying float vSide; varying float vTether;
    void main() {
      float edge = smoothstep(0.5, 0.85, abs(vSide));
      float link = 1.0 - smoothstep(0.06, 0.14, abs(fract(vLength * 6.0) - 0.5));
      float flicker = 0.85 + 0.15 * sin(uT * 13.0 + vTether * 2.3);
      float alpha = max(edge * 0.9, 0.2 + 0.55 * link) * flicker * uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.45 * edge + 0.35 * link), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

function tetherMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(TETHER_GEOMETRY, TETHER_MATERIAL.clone());
  mesh.renderOrder = 6;
  return mesh;
}

/**
 * Shield Wall's panes round +Y: a kite shield each, `WALL_PANES.reach` out from the middle at its
 * own bearing, its edges leaning back toward the middle as a held shield's do, standing up from
 * `WALL_PANES.lift`, with `aPane` its number round the ring and its uv across it from -1 to 1 and up
 * it from 0 to 1.
 */
const WALL_PANES_GEOMETRY = (() => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const panes: number[] = [];
  const indices: number[] = [];
  for (let pane = 0; pane < WALL_PANES.count; pane += 1) {
    const angle = (pane / WALL_PANES.count) * Math.PI * 2;
    const base = positions.length / 3;
    for (const [u, v] of [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ] as const) {
      const out = WALL_PANES.reach - 0.04 * Math.abs(u);
      const across = (u * WALL_PANES.width) / 2;
      positions.push(
        Math.sin(angle) * out + Math.cos(angle) * across,
        WALL_PANES.lift + v * WALL_PANES.height,
        Math.cos(angle) * out - Math.sin(angle) * across,
      );
      uvs.push(u, v);
      panes.push(pane);
    }
    indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aPane', new THREE.Float32BufferAttribute(panes, 1));
  geometry.setIndex(indices);
  return geometry;
})();

/**
 * A kite shield in line art: a rim, a boss, and a faint fill, all brightening on `uBeat`, raised to
 * `uRise` of its height. A blow flashes every pane white at half by `uHit` and the pane `uHitPane`
 * whole, which gives `uGive` of its reach toward the body.
 */
const WALL_PANES_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uRise: { value: 0 },
    uAlpha: { value: 0 },
    uBeat: { value: 0 },
    uHitPane: { value: -1 },
    uHit: { value: 0 },
    uGive: { value: WALL_PANES.give },
    uColor: { value: new THREE.Color(WALL_COLOR) },
  },
  vertexShader: /* glsl */ `
    attribute float aPane; uniform float uRise, uHitPane, uHit, uGive; varying vec2 vUv; varying float vHit;
    void main() {
      vUv = uv;
      float facing = abs(aPane - uHitPane) < 0.5 ? 1.0 : 0.0;
      vHit = uHit * mix(0.5, 1.0, facing);
      vec3 p = position;
      p.y *= uRise;
      p.xz *= 1.0 - uGive * uHit * facing;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform float uAlpha, uBeat; uniform vec3 uColor; varying vec2 vUv; varying float vHit;
    void main() {
      float u = abs(vUv.x); float v = vUv.y;
      float w = v > 0.42 ? 1.0 : pow(v / 0.42, 0.75);
      float inside = w - u;
      if (inside < 0.0 || v > 1.0) discard;
      float edge = min(inside * 1.6, (1.0 - v) * 3.0);
      float rim = 1.0 - smoothstep(0.08, 0.2, edge);
      float boss = 1.0 - smoothstep(0.08, 0.13, length(vec2(vUv.x, (v - 0.62) * 1.3)));
      float fill = 0.3 + 0.25 * uBeat;
      float alpha = max(rim * (0.85 + 0.15 * uBeat), max(fill, boss * 0.7));
      vec3 color = mix(uColor, vec3(1.0), max(rim * 0.45, vHit));
      gl_FragColor = vec4(color, clamp(alpha + vHit * 0.6, 0.0, 1.0) * uAlpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
});

function wallPanesMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(WALL_PANES_GEOMETRY, WALL_PANES_MATERIAL.clone());
  mesh.renderOrder = 5;
  return mesh;
}

/** A dome over the ground, a half sphere one unit round and high, which the mesh's scale sizes. */
const DOME_GEOMETRY = new THREE.SphereGeometry(1, 40, 10, 0, Math.PI * 2, 0, Math.PI / 2);

/**
 * Veil's mist in line art: bands of mist drifting up the dome, thinning toward its top, and faint
 * lines down it from its crown. Drawn over the bodies, as the dreamers it hides stand inside it.
 */
const DOME_MATERIAL = new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uAlpha: { value: 1 }, uColor: { value: new THREE.Color(MIST_COLOR) } },
  vertexShader: /* glsl */ `varying vec3 vLocal; void main() { vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uT, uAlpha; uniform vec3 uColor; varying vec3 vLocal;
    void main() {
      float band = 1.0 - smoothstep(0.03, 0.07, abs(fract(vLocal.y * 4.0 - uT * 0.6) - 0.5));
      float line = 1.0 - smoothstep(0.02, 0.05, abs(fract(atan(vLocal.z, vLocal.x) / 6.2831853 * 16.0) - 0.5));
      float alpha = (0.85 * band + 0.25 * line + 0.06) * (1.0 - 0.6 * vLocal.y) * uAlpha;
      if (alpha <= 0.003) discard;
      gl_FragColor = vec4(mix(uColor, vec3(1.0), 0.5 * band), alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  depthTest: false,
  side: THREE.DoubleSide,
});

/**
 * A telegraph's area on a grid two units square, from -1 to 1, scaled to its half-extent in meters
 * (`uHalf`), cut by the grid's own x and y whatever height each vertex is laid at: a circle of
 * radius `uHalf.x`, a ring of it from `uInner` out, its middle left clear, or with `uLine` a
 * rectangle along the grid's x. It draws a faint fill to its edges, a firmer rim `uRim` meters wide
 * that `uBeat` brightens, and its fill, brighter, out to `uFill` of the way across it from its middle,
 * a ring's outer edge, or its first end, with a line at its front, so the area says at a glance how near
 * its strike is. With `uSweep` a circle fills round like a clock's hand from its north instead, as a
 * bud's does. `uFlash` brightens the whole area as it strikes. A line is cut away up to `uPassed` of the way
 * along it. With `uLanes` a line is a beach, cut lengthwise into so many lanes. Only those whose bit of `uMask`
 * is set are drawn, each with a rim of its own.
 */
const TELEGRAPH_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uFill: { value: 0 },
    uRim: { value: TELEGRAPH_RIM_METERS },
    uBeat: { value: 0 },
    uHalf: { value: new THREE.Vector2(1, 1) },
    uInner: { value: 0 },
    uLine: { value: 0 },
    uSweep: { value: 0 },
    uFlash: { value: 0 },
    uPassed: { value: 0 },
    uLanes: { value: 0 },
    uMask: { value: 0 },
    uColor: { value: new THREE.Color(TELEGRAPH_COLOR) },
    uFloor: { value: EVERYWHERE },
  },
  vertexShader: FLOOR_VERTEX,
  fragmentShader: /* glsl */ `
    uniform float uFill, uRim, uBeat, uInner, uLine, uSweep, uFlash, uPassed, uLanes, uMask; uniform vec2 uHalf; uniform vec3 uColor; varying vec2 vPlane, vGround;
    ${KEEP_TO_FLOOR_GLSL}
    void main() {
      keepToFloor(vGround);
      vec2 p = vPlane * uHalf;
      float inside;
      float span;
      float across;
      if (uLine > 0.5) {
        inside = min(uHalf.x - abs(p.x), uHalf.y - abs(p.y));
        span = 2.0 * uHalf.x;
        across = (p.x + uHalf.x) / span;
        if (across < uPassed) discard;
        if (uLanes > 0.5) {
          float at = (p.y + uHalf.y) * uLanes / (2.0 * uHalf.y);
          if (mod(floor(uMask / exp2(floor(at))), 2.0) < 0.5) discard;
          inside = min(uHalf.x - abs(p.x), min(fract(at), 1.0 - fract(at)) * 2.0 * uHalf.y / uLanes);
        }
      } else {
        float away = length(p);
        inside = uInner > 0.0 ? min(uHalf.x - away, away - uInner) : uHalf.x - away;
        span = uHalf.x - uInner;
        // A ring fills from its edge in, toward its safe middle.
        across = uInner > 0.0 ? (uHalf.x - away) / span : away / span;
        if (uSweep > 0.5) {
          span = max(6.2831853 * away, 0.001);
          across = fract(atan(p.x, p.y) / 6.2831853 + 1.0);
        }
      }
      float soft = uRim * 0.5;
      float edge = smoothstep(0.0, soft, inside);
      if (edge <= 0.0) discard;
      float rim = 1.0 - smoothstep(uRim, uRim + soft, inside);
      float fill = 1.0 - smoothstep(uFill - soft / span, uFill, across);
      float front = uFill > 0.0 ? 1.0 - smoothstep(0.0, uRim / span, abs(across - uFill)) : 0.0;
      float alpha = max(max(max(0.1, 0.24 * fill), max(rim * (0.7 + 0.3 * uBeat), 0.65 * front)), 0.85 * uFlash) * edge;
      gl_FragColor = vec4(uColor, alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
});

/**
 * Shapes and turns a telegraph's mesh to its kind's area, laid at the look's point and along its
 * heading, and answers the middle of the area, `GROUND_RING_LIFT` over the ground there, where the
 * mesh stands. Its grid is cut into cells `TELEGRAPH_CELL_METERS` across at most, and every vertex
 * lies `GROUND_RING_LIFT` over the ground under it, so an area cast from a dais onto the floor shows
 * over both, where laid flat at its middle it would pass under the dais on one side and float over
 * the floor on the other. A beach is laid as a line as wide as its lanes, from its north end down it, or
 * for a wave from the tide line up it, the way it comes.
 */
function layTelegraph(mesh: THREE.Mesh, look: TelegraphLook, area: TelegraphArea, groundAt: (point: Point) => number): THREE.Vector3 {
  const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
  const beach = area.shape === 'lanes';
  const line = area.shape === 'line' || beach;
  const half = halfExtent(area);
  const heading = !beach ? look.heading : telegraphOf(look.kind).rolls === undefined ? DOWN_THE_BEACH : UP_THE_BEACH;
  (uniforms['uHalf']!.value as THREE.Vector2).set(half.x, half.y);
  uniforms['uInner']!.value = area.shape === 'ring' ? area.innerRadius : 0;
  uniforms['uLine']!.value = line ? 1 : 0;
  uniforms['uLanes']!.value = beach ? area.lanes : 0;
  // The shader counts lanes from the grid's low y, the west laid down the beach and the east laid up it. The frame counts them from the west.
  uniforms['uMask']!.value = !beach ? 0 : look.lanes.reduce((mask, lane) => mask + 2 ** (heading === DOWN_THE_BEACH ? lane : area.lanes - 1 - lane), 0);
  mesh.scale.set(half.x, half.y, 1);
  // The grid lies flat with its x along the space's x; turned by the heading less a quarter, its x runs along the heading.
  mesh.rotation.z = line ? headingRadians(heading) - Math.PI / 2 : 0;
  const center = beach ? { x: look.x, z: look.z - area.northMeters + half.x } : line ? pointAhead(look, heading, half.x) : { x: look.x, z: look.z };
  const ground = groundAt(center);
  const lies = new THREE.Vector3(center.x, ground + GROUND_RING_LIFT, center.z);
  mesh.position.copy(lies);
  mesh.updateMatrix();
  const geometry = mesh.geometry;
  const vertices = geometry.getAttribute('position');
  const corners = geometry.getIndex()!;
  const columns = gridCells(2 * half.x);
  const rows = gridCells(2 * half.y);
  let low = 0;
  let high = 0;
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= columns; column += 1) {
      const index = row * (columns + 1) + column;
      const x = (2 * column) / columns - 1;
      const y = (2 * row) / rows - 1;
      // The mesh's own z stands up from the ground once it is laid flat, so each vertex rises by the ground under it less the ground at the middle.
      const rise = groundAt(LAID_VERTEX.set(x, y, 0).applyMatrix4(mesh.matrix)) - ground;
      vertices.setXYZ(index, x, y, rise);
      low = Math.min(low, rise);
      high = Math.max(high, rise);
      if (row === rows || column === columns) continue;
      const cell = 6 * (row * columns + column);
      const above = index + columns + 1;
      corners
        .setX(cell, index)
        .setX(cell + 1, index + 1)
        .setX(cell + 2, above + 1);
      corners
        .setX(cell + 3, index)
        .setX(cell + 4, above + 1)
        .setX(cell + 5, above);
    }
  }
  geometry.setDrawRange(0, 6 * rows * columns);
  vertices.needsUpdate = true;
  corners.needsUpdate = true;
  // Reckoned from the vertices this lay draws, not the buffer's whole length, whose rest an earlier, larger lay left behind.
  const sphere = (geometry.boundingSphere ??= new THREE.Sphere());
  sphere.center.set(0, 0, (low + high) / 2);
  sphere.radius = Math.hypot(Math.SQRT2, (high - low) / 2);
  return lies;
}

/**
 * How far apart a telegraph's vertices lie at most, so the edge of a raised surface under an area
 * shows within a step of where it stands, and a lay samples the ground about as often as its area is
 * large: a bud's 3 m across 13 by 13 times, Bloom's 16 m 65 by 65.
 */
const TELEGRAPH_CELL_METERS = 0.25;

function isDreamer({ kind }: EffectBody): boolean {
  return kind === 'player' || kind === 'peer';
}

/** How far along a telegraph's heading from where it was cast the point lies. */
function alongLine(look: TelegraphLook, point: Point): number {
  return worldToModel({ x: look.x, z: look.z, yaw: look.heading }, point).z;
}

function lineLength(area: TelegraphArea): number {
  return area.shape === 'line' ? area.length : 0;
}

function lanesDepth(area: TelegraphArea): number {
  return area.shape === 'lanes' ? area.depth : 0;
}

/** The run of a wave that breaks at `untilMs`, its front last drawn at `front`: `Infinity` for one that has not broken yet. */
function waveRun(area: TelegraphArea, { metersPerSecond }: { metersPerSecond: number }, untilMs: number, front: number): NonNullable<TelegraphLook['run']> {
  return { endsAtMs: untilMs + waveSeconds(lanesDepth(area), metersPerSecond) * 1000, met: new Set(), front };
}

/** Half of how far an area reaches along its heading (`x`) and across it (`y`). */
function halfExtent(area: TelegraphArea): { x: number; y: number } {
  switch (area.shape) {
    case 'line':
      return { x: area.length / 2, y: area.halfWidth };
    case 'lanes':
      return { x: area.depth / 2, y: (area.lanes * area.laneMeters) / 2 };
    case 'circle':
    case 'ring':
      return { x: area.radius, y: area.radius };
  }
}

/** The cells a side of a telegraph's grid `meters` long is cut into. */
function gridCells(meters: number): number {
  return Math.max(1, Math.ceil(meters / TELEGRAPH_CELL_METERS));
}

/** The most cells a side of any telegraph's grid is cut into, which each mesh's buffers are sized for. */
const TELEGRAPH_MAX_CELLS = Math.max(
  ...Object.values(TELEGRAPHS).map(({ area }) => {
    const { x, y } = halfExtent(area);
    return gridCells(2 * Math.max(x, y));
  }),
);
const LAID_VERTEX = new THREE.Vector3();

function telegraphMesh(): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * (TELEGRAPH_MAX_CELLS + 1) ** 2), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(6 * TELEGRAPH_MAX_CELLS ** 2), 1));
  const mesh = new THREE.Mesh(geometry, TELEGRAPH_MATERIAL.clone());
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  return mesh;
}

/** A soft round light, brightest at its middle, which Royal Jelly's motes and a stacked look's glow are drawn with. */
const SOFT_LIGHT = whiteTexture(64, 64, (u, v) => Math.max(0, 1 - (Math.hypot(u - 0.5, v - 0.5) * 2) ** 2) ** 2.4);
const LIGHT_QUAD = new THREE.PlaneGeometry(1, 1);

/** A quad of soft additive light facing the camera, a meter across at scale 1. */
function glowMesh(orientation: THREE.Quaternion, color: number): THREE.Mesh {
  const mesh = new THREE.Mesh(LIGHT_QUAD, lightMaterial(SOFT_LIGHT, color, 0));
  mesh.quaternion.copy(orientation);
  mesh.renderOrder = 4;
  mesh.frustumCulled = false;
  return mesh;
}

/** Royal Jelly's motes round one dreamer, each a small glow of its own material, placed from the group's origin at the dreamer's feet. */
function moteGroup(orientation: THREE.Quaternion): THREE.Group {
  const group = new THREE.Group();
  for (let index = 0; index < JELLY.motes; index += 1) {
    const mote = glowMesh(orientation, JELLY.mote);
    mote.scale.setScalar(JELLY.moteSize);
    group.add(mote);
  }
  return group;
}

/**
 * One faceted, hooked thorn with a pair of folded leaves, its local +y pointing out from the body,
 * each face flat in its own color, as the listening page drew Overgrown's sprigs.
 */
const SPRIG_GEOMETRY = (() => {
  const points: number[] = [];
  const colors: number[] = [];
  const face = (a: readonly number[], b: readonly number[], c: readonly number[], tint: number) => {
    points.push(...a, ...b, ...c);
    const rgb = new THREE.Color(tint).toArray();
    colors.push(...rgb, ...rgb, ...rgb);
  };
  const base = [
    [-0.07, 0, 0],
    [0.05, 0, 0.07],
    [0.07, 0, -0.06],
  ] as const;
  const bend = [
    [-0.075, 0.23, 0.01],
    [0.01, 0.22, 0.04],
    [0.01, 0.22, -0.04],
  ] as const;
  const tip = [0.058, 0.44, 0.016];
  for (let index = 0; index < 3; index += 1) {
    const next = (index + 1) % 3;
    const stem = [0x426031, 0x152d20, 0x273b19][index]!;
    face(base[index]!, bend[index]!, base[next]!, stem);
    face(base[next]!, bend[index]!, bend[next]!, stem);
    face(bend[index]!, bend[next]!, tip, [0xf3cb71, 0xbf6544, 0x763a29][index]!);
  }
  for (const side of [-1, 1]) {
    const foot = [0, 0.055, 0];
    const ridge = [side * 0.11, 0.16, 0.08];
    const leafTip = [side * 0.24, side < 0 ? 0.27 : 0.19, 0.035];
    for (const half of [-1, 1]) {
      const lip = [side * 0.13, 0.14 + half * 0.077, -0.03];
      face(foot, ridge, lip, half < 0 ? 0x103825 : 0x387f38);
      face(ridge, leafTip, lip, half < 0 ? 0x235f2d : 0x9aca4d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
})();

const SPRIG_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false });

/** Overgrown's sprigs on one body, two for each of `SPRIG_ANCHORS`, sharing one geometry and one clone of its material. */
function sprigSet(): THREE.Group {
  const group = new THREE.Group();
  const material = SPRIG_MATERIAL.clone();
  for (let index = 0; index < 2 * SPRIG_ANCHORS.length; index += 1) {
    const sprig = new THREE.Mesh(SPRIG_GEOMETRY, material);
    sprig.renderOrder = 4;
    sprig.frustumCulled = false;
    group.add(sprig);
  }
  return group;
}

function domeMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(DOME_GEOMETRY, DOME_MATERIAL.clone());
  mesh.renderOrder = 3;
  return mesh;
}

/** The "!" a challenged nightmare wears, drawn over everything, with its size in meters. Made with the first mark and never freed. */
type ChallengeMarkArt = OverlayTexture & { material: THREE.SpriteMaterial };
let challengeMarkArt: ChallengeMarkArt | undefined;

function challengeMark(): ChallengeMarkArt {
  if (challengeMarkArt === undefined) {
    const art = overlayTexture(renderOutlinedText('!', CHALLENGE_MARK));
    const material = new THREE.SpriteMaterial({ map: art.texture, depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
    challengeMarkArt = { ...art, material };
  }
  return challengeMarkArt;
}

function markSprite(): THREE.Sprite {
  const sprite = new THREE.Sprite(challengeMark().material.clone());
  sprite.renderOrder = 10;
  return sprite;
}

/** Whitens a body as a blow lands: lerped toward white by its opacity, laid just in front of the body's own surface. */
const FLASH_MATERIAL = new THREE.MeshBasicMaterial({
  color: WHITE,
  transparent: true,
  opacity: 0,
  depthWrite: false,
  toneMapped: false,
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -1,
});

function flashMaterialFor(): THREE.MeshBasicMaterial {
  return FLASH_MATERIAL.clone();
}

/**
 * The brace's outline: the body's back faces pushed out along their normals by `thickness`, in
 * model units. Every body's outline shares one program by its cache key, each with its own thickness.
 */
function outlineFor(): Pick<Hulls, 'outlineMaterial' | 'thickness'> {
  const thickness = { value: 0 };
  const material = new THREE.MeshBasicMaterial({
    color: WHITE,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    toneMapped: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uThickness'] = thickness;
    shader.vertexShader = `uniform float uThickness;\n${shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uThickness;')}`;
  };
  material.customProgramCacheKey = () => BRACE_OUTLINE_NAME;
  return { outlineMaterial: material, thickness };
}

const BRACE_OUTLINE_NAME = 'somnio-brace-outline';

/**
 * Creeping Dark's ink: the body's front faces in ink, as dark as `uBase` everywhere, and a band
 * sweeping up them by their height over the ground from the feet, its crest at `uBand` of the body's
 * height in the dark's violet, its wake darkening the body below it, as dark as `uPeak` at the crest.
 * It lies a little nearer than the flash, which draws over it. Every body's ink shares one program by
 * its cache key, each with uniforms of its own.
 */
function inkFor(): Ink {
  const uniforms = { uFeet: { value: 0 }, uHead: { value: 1 }, uBand: { value: -1 }, uBase: { value: 0 }, uPeak: { value: 0 } };
  const material = new THREE.MeshBasicMaterial({
    color: DARK.ink,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const crest = new THREE.Color(DARK.crest);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uCrest: { value: crest } });
    shader.vertexShader = `varying float vHeight;\n${shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvHeight = (modelMatrix * vec4(transformed, 1.0)).y;')}`;
    shader.fragmentShader = `varying float vHeight; uniform float uFeet, uHead, uBand, uBase, uPeak; uniform vec3 uCrest;\n${shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `float along = (vHeight - uFeet) / uHead - uBand;
      float crest = exp(-pow(along / 0.07, 2.0));
      float wake = (1.0 - smoothstep(-0.05, 0.0, along)) * smoothstep(-0.55, -0.05, along);
      gl_FragColor = vec4(mix(diffuseColor.rgb, uCrest, crest * 0.85), clamp(uBase + uPeak * max(0.55 * wake, crest), 0.0, 0.9));`,
    )}`;
  };
  material.customProgramCacheKey = () => INK_NAME;
  return { material, uniforms };
}

const INK_NAME = 'somnio-creeping-dark-ink';

/** A skinned mesh on one bone, which a hull's skinned program compiles over as over a body's. */
function skinnedMesh(geometry: THREE.BufferGeometry): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry);
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  return mesh;
}
