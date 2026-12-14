/**
 * Combat's feedback in the world: the arcs of swings and Cleave, what a landed blow does to the
 * bodies it names, the word over a body a blow missed, the light of a mend and of a raise, the
 * Mystic's shells, bolts, bindings, and mist, the marks of the abilities, a boss's telegraphed
 * areas, and its minions arriving and crumbling. All of it is the client's own: it reads the
 * `blow`, `ability`, `effects`, `mend`, `raising`, `telegraph`, and `notice` frames, the `summonedBy` of an
 * `entity` frame, and the `crumbled` of a `leave`, and changes nothing that is sent.
 *
 * The arcs, rings, sparks, trails, motes, bolts, cracks, domes, and miss words come from pools that
 * stop growing at their size and are reused oldest first. What lasts as long as the server says (a
 * Challenge mark, a channel's beam and stream, a raise's ring, a ward's shell, a binding's runes
 * and tethers, a telegraph's area) waits for a free one instead. A body's flash and outline hulls
 * are built for its model and take the materials of hulls dropped. Each kind of mesh draws with
 * clones of one material, so a kind's program compiles once, in the scene's prewarm, and none adds
 * a light. Everything hangs on the effects' own root, never in a model holder, so no portrait shows
 * it.
 */
import * as THREE from 'three';
import {
  ABILITIES,
  COMBAT,
  SOMNIO_CONSTANTS,
  angularDistance,
  areaRecipients,
  boltFlightSeconds,
  distance,
  effectSeconds,
  headingFromVector,
  headingRadians,
  TELEGRAPHS,
  clamp,
  leapEnd,
  pointAhead,
} from '@somnio/core';
import type { AbilityBody, AbilityId, EffectId, FootstepSurface, Heading, Point, TelegraphArea } from '@somnio/core';
import type { Condition, Posture, TelegraphKind, TelegraphMessage } from '@somnio/protocol';
import type { VoiceHandle } from '@/audio/soundEngine';
import { abilityBody } from '@/client/clientWorld';
import type { ClientEntity } from '@/client/clientWorld';
import { raiseShownAt } from '@/client/renderSurface';
import type { AbilityShown, OwnLeap, RaiseOutcome, RaiseProgress } from '@/client/renderSurface';
import { FALL_LANDS, easeOutCubic as easeOut } from './animation';
import type { OneShot } from './animation';
import { directionAt, offsetDirection } from './cameraRig';
import { CHALLENGE_MARK, MISS_WORD, footPlate, overlayMaterial, overlayTexture, renderOutlinedText } from './overlayArt';
import type { FootPlate, OverlayTexture } from './overlayArt';
import { BAKED_OUTFIT } from './wardrobe';

/**
 * When the weapon lands, or the gesture peaks, as a share of each clip: measured off the clips' hand
 * bones, where the blade crosses the front, the chop comes down, the fist and the casting hand reach
 * furthest, the arms come up, the circling hands sink lowest, the long cast's hand pushes out at its
 * end, and the throwing hand lets go, coming forward fastest. A clip left out lands at once.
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
  Throw: 0.53,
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
}

/** The word over a body a blow missed: one mesh whose material the effects fade. */
export type MissWord = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

/** Which word rises over a body missed: "miss", or "evaded" over a nightmare that evaded what reached it. */
export type MissWordKind = 'miss' | 'evaded';

/** How a blow that reached its target came out: missed, taken by a ward or a brace, or landed on the body. */
type LandingAnswer = 'miss' | 'absorb' | 'brace' | 'hit';

/**
 * A moment that sounds at the body `entityId`, a combat moment or a foot coming down: its impact
 * lands `landsIn` seconds from now, or, `fromStart`, it starts then.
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
  | { kind: 'telegraph'; telegraph: TelegraphKind }
  | { kind: 'strike'; telegraph: TelegraphKind }
  | { kind: 'notice' }
  | { kind: 'call' }
  | { kind: 'crumble' }
  | { kind: 'fall' }
  | { kind: 'footstep'; surface: FootstepSurface }
);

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
  /** What the `word` over a body missed or a nightmare that evaded says, in the player's language. */
  missWordText(word: MissWordKind): string;
  /** How many times its size in meters the overlay art is drawn, which the miss word follows. */
  overlayScale(): number;
  /** The wall clock, in milliseconds. */
  now(): number;
  /** Plays a combat moment's sound, and answers the voice when it has one. */
  sound?(event: CombatSound): VoiceHandle | undefined;
  /** Whether a sound asked for now could start. */
  audible?(): boolean;
}

/**
 * The pools' sizes. Past its size a pool hands out its oldest mesh again, but the marks', streams',
 * beams', raise rings', shells', runes', tethers', and telegraphs' pools only a free one, since what
 * they draw lasts as long as the server says.
 */
export const EFFECT_POOL_SIZES = {
  swingArcs: 4,
  cleaveArcs: 4,
  rings: 40,
  sparks: 12,
  trails: 4,
  marks: 8,
  motes: 16,
  streams: 4,
  beams: 4,
  raiseRings: 6,
  misses: 6,
  evasions: 4,
  shells: 6,
  bolts: 4,
  cracks: 4,
  runes: 4,
  tethers: 4,
  domes: 2,
  telegraphs: 2,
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

/** How a landed blow shows: the hit-pause, the shake when it names the player, the sparks' size, and how long the body flashes and how far it staggers. */
interface Landing {
  pauseMs: number;
  shakeMeters: number;
  sparkScale: number;
  flashSeconds: number;
  knockMeters: number;
}
const FLASH_SECONDS = 0.14;
const KNOCK_METERS = 0.08;
const SWING_LANDING: Landing = { pauseMs: 60, shakeMeters: 0.04, sparkScale: 1, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** Each nightmare a Cleave meets pauses for less, since the sweep meets them one after another. */
const CLEAVE_LANDING: Landing = { pauseMs: 45, shakeMeters: 0.06, sparkScale: 1.25, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
const STRIKE_LANDING: Landing = { pauseMs: 45, shakeMeters: 0.035, sparkScale: 0.7, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** A blow on a braced or warded dreamer: the brace or the ward takes it, and only the striker pauses. */
const SHIELDED_LANDING: Landing = { pauseMs: 50, shakeMeters: 0.02, sparkScale: 0.8, flashSeconds: FLASH_SECONDS, knockMeters: KNOCK_METERS };
/** A Dream-Bolt bursting on a nightmare: a longer pause, a harder shake, a longer flash, and a further stagger than a swing's. */
const BOLT_LANDING: Landing = { pauseMs: 80, shakeMeters: 0.06, sparkScale: 1.3, flashSeconds: 0.22, knockMeters: 0.13 };
/** The furthest the shake ever puts the camera off the rig along each of the screen's axes: the hardest landing's, since a shake keeps the hardest it was given. */
export const MAX_SHAKE_METERS = Math.max(
  ...[SWING_LANDING, CLEAVE_LANDING, STRIKE_LANDING, SHIELDED_LANDING, BOLT_LANDING].map((landing) => landing.shakeMeters),
);

/**
 * How long the effects may go without a tick, on the wall clock, before they count as stalled. A
 * drawing tab ticks far more often, however slowly, so only a hidden one goes this long.
 */
const STALE_EFFECT_MS = 1500;
/** How long after a Cleave its blows arrive, at most: they follow its `ability` frame in the same batch. */
const CLEAVE_BLOW_WINDOW_MS = 100;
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
const WHITE = 0xffffff;
/** The Moonstone's light, in which every mend and heal shows, apart from the health colors and the raise's gold. */
export const MOONLIGHT = 0xd8e6ff;
export const RAISE_COLOR = 0xffd27a;
/** Calm's cool blue, apart from the moonlight of a heal. */
const CALM_COLOR = 0x9fd8ff;
/** How far the word over a body a blow missed rises from its head, how long it stays up, and how long of that it fades out over. */
const MISS_RISE = 0.4;
const MISS_SECONDS = 0.8;
const MISS_FADE_SECONDS = 0.35;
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
const CALMED_SECONDS = effectSeconds('calmed', 1);
const CALM_THICKNESS = 0.02;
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
/** The rim's width, in meters, whatever the area's size. */
const TELEGRAPH_RIM_METERS = 0.07;
const TELEGRAPH_FLARE_SECONDS = 0.35;
/** The grave light a minion arrives in. */
export const SUMMON_COLOR = 0x9fe8b8;
const SUMMON_SECONDS = 0.55;
/** How long a minion takes to crumble as its boss's fight ends, which the scene sinks its body over. */
export const CRUMBLE_SECONDS = 0.9;
/** The share of the boss's summon clip at which its call peaks, as its minions rise. */
const SUMMON_AT = 0.72;
/** Minions arriving from one boss within this are one call. */
const CALL_WINDOW_MS = 200;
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
  flash: { start: number; seconds: number } | undefined;
  knock: { elapsed: number; heading: Heading; meters: number } | undefined;
  lift: { start: number; meters: number } | undefined;
}

/** The flash and the outline drawn over a body's meshes, built for the model it carries and the outfit it is dressed in. */
interface Hulls {
  model: THREE.Object3D;
  /** The mesh the body is dressed as, which they are built over alone; `undefined` for a body not dressed. */
  bake: THREE.Object3D | undefined;
  flash: THREE.Mesh[];
  flashMaterial: THREE.MeshBasicMaterial;
  outline: THREE.Mesh[];
  outlineMaterial: THREE.MeshBasicMaterial;
  thickness: { value: number };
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

/**
 * A telegraph's area where it was telegraphed, laid along `heading`, filling from `startsAtMs` to
 * `untilMs`, when it strikes. Those are wall time, not the effects' clock, which runs slower than the
 * server's below ten frames a second, so the area fills by the server's deadline whatever the frame
 * rate.
 */
interface TelegraphLook {
  casterId: string;
  kind: TelegraphKind;
  x: number;
  z: number;
  heading: Heading;
  startsAtMs: number;
  untilMs: number;
  mesh: THREE.Mesh | undefined;
  /** The caster's cast, cut to end as the area strikes. */
  cast: VoiceHandle | undefined;
  /** Whether its strike may sound: whether a sound could start as it was last told of, until the tab hides. */
  audible: boolean;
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
  /** The screen-aligned facing every overlay quad takes, which the miss words face the camera by. */
  private readonly orientation: THREE.Quaternion;
  private readonly reducedMotion: boolean;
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
  private readonly rings: EffectPool<THREE.Mesh>;
  private readonly sparks: EffectPool<THREE.Mesh>;
  private readonly trails: EffectPool<THREE.Mesh>;
  private readonly marks: EffectPool<THREE.Sprite>;
  private readonly motes: EffectPool<THREE.Mesh>;
  private readonly streams: EffectPool<THREE.Mesh>;
  private readonly beams: EffectPool<THREE.Mesh>;
  private readonly raiseRingMeshes: EffectPool<THREE.Mesh>;
  private readonly misses: EffectPool<MissWord>;
  private readonly evasions: EffectPool<MissWord>;
  private readonly shells: EffectPool<THREE.Mesh>;
  private readonly bolts: EffectPool<THREE.Mesh>;
  private readonly cracks: EffectPool<THREE.Mesh>;
  private readonly runes: EffectPool<THREE.Mesh>;
  private readonly tethers: EffectPool<THREE.Mesh>;
  private readonly domes: EffectPool<THREE.Mesh>;
  private readonly telegraphMeshes: EffectPool<THREE.Mesh>;
  private readonly jolts = new Map<string, Jolt>();
  private readonly hulls = new Map<string, Hulls>();
  /**
   * The materials of hulls dropped, kept for the next: a disposed material releases its program,
   * which the next flash or brace would compile again.
   */
  private readonly spareHullMaterials: Pick<Hulls, 'flashMaterial' | 'outlineMaterial' | 'thickness'>[] = [];
  private readonly braces = new Map<string, Brace>();
  private readonly challenged = new Map<string, ChallengeMark>();
  private readonly lunges = new Map<string, Lunge>();
  private readonly chopWaits = new Set<ChopWait>();
  private readonly cleaves = new Map<string, PendingCleave>();
  private readonly renewals = new Map<string, Renewal>();
  private readonly calms = new Map<string, Timed>();
  private readonly channels = new Map<string, ChannelLook>();
  private readonly raises = new Map<string, RaiseRing>();
  private readonly wards = new Map<string, Ward>();
  private readonly weakens = new Map<string, Pulsing>();
  private readonly binds = new Map<string, Binding>();
  private readonly veils = new Map<string, Pulsing>();
  /** The areas telegraphed and not yet struck, by the telegraph's id. */
  private readonly telegraphs = new Map<string, TelegraphLook>();
  /** When each boss last called its minions up, on the wall clock, so minions arriving together sound one call. */
  private readonly calls = new Map<string, number>();
  /** How each effect's look is held to what the server says of it, so an effect with no look is a choice made here. */
  private readonly effectLooks: Record<EffectId, (entityId: string, held: { seconds?: number } | undefined, stalledFor: number) => void> = {
    braced: (entityId, held, stalledFor) => this.timeLook(this.braces, entityId, held, stalledFor, startBrace),
    challenged: (entityId, held, stalledFor) => this.timeLook(this.challenged, entityId, held, stalledFor, startMark),
    renewing: (entityId, held, stalledFor) => this.timeLook(this.renewals, entityId, held, stalledFor, startRenewal),
    calmed: (entityId, held, stalledFor) => this.timeLook(this.calms, entityId, held, stalledFor, startCalm),
    warded: (entityId, held, stalledFor) => this.holdWard(entityId, held, stalledFor),
    weakened: (entityId, held, stalledFor) => this.timeLook(this.weakens, entityId, held, stalledFor, startPulsing),
    bound: (entityId, held, stalledFor) => this.timeLook(this.binds, entityId, held, stalledFor, startBinding),
    veiled: (entityId, held, stalledFor) => this.timeLook(this.veils, entityId, held, stalledFor, startPulsing),
    // An elite's trait shows as its aura, which every viewer sees, not only those told of its effects.
    stony: () => {},
    shielded: () => {},
  };
  private shakeAmplitude = 0;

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
    this.rings = this.pool(ringMesh, EFFECT_POOL_SIZES.rings);
    this.sparks = this.pool(sparkMesh, EFFECT_POOL_SIZES.sparks);
    this.trails = this.pool(trailMesh, EFFECT_POOL_SIZES.trails);
    this.marks = this.pool(markSprite, EFFECT_POOL_SIZES.marks);
    this.motes = this.pool(moteMesh, EFFECT_POOL_SIZES.motes);
    this.streams = this.pool(moteMesh, EFFECT_POOL_SIZES.streams);
    this.beams = this.pool(beamMesh, EFFECT_POOL_SIZES.beams);
    this.raiseRingMeshes = this.pool(raiseRingMesh, EFFECT_POOL_SIZES.raiseRings);
    this.misses = this.pool(this.missWords('miss'), EFFECT_POOL_SIZES.misses);
    this.evasions = this.pool(this.missWords('evaded'), EFFECT_POOL_SIZES.evasions);
    this.shells = this.pool(shellMesh, EFFECT_POOL_SIZES.shells);
    this.bolts = this.pool(boltMesh, EFFECT_POOL_SIZES.bolts);
    this.cracks = this.pool(crackMesh, EFFECT_POOL_SIZES.cracks);
    this.runes = this.pool(ringMesh, EFFECT_POOL_SIZES.runes);
    this.tethers = this.pool(tetherMesh, EFFECT_POOL_SIZES.tethers);
    this.domes = this.pool(domeMesh, EFFECT_POOL_SIZES.domes);
    this.telegraphMeshes = this.pool(telegraphMesh, EFFECT_POOL_SIZES.telegraphs);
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
   * Makes the words of one pool, facing the camera with their foot at their origin. Every word shares
   * one texture and plane, drawn for the first, and fades by its own clone of one material.
   */
  private missWords(kind: MissWordKind): () => MissWord {
    let art: FootPlate | undefined;
    let material: THREE.MeshBasicMaterial | undefined;
    return () => {
      art ??= footPlate(renderOutlinedText(this.host.missWordText(kind), MISS_WORD));
      material ??= overlayMaterial(art.texture);
      const word = new THREE.Mesh(art.geometry, material.clone());
      word.quaternion.copy(this.orientation);
      return word;
    };
  }

  /**
   * Compiles the program of every kind the effects draw, in `scene`'s light, so none compiles on its
   * first use mid-fight: a first item of each pool, and a flash and an outline over a rigid and a
   * skinned mesh, whose materials the first body's hulls then take. Those meshes carry positions and
   * normals, as a body's do, since the program reads both.
   */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    for (const pool of this.pools) pool.take();
    const materials = { flashMaterial: flashMaterialFor(), ...outlineFor() };
    const geometry = new THREE.PlaneGeometry();
    const hulls = [new THREE.Mesh(geometry), skinnedMesh(geometry)].flatMap((source) => [
      this.hull(source, materials.flashMaterial, 6),
      this.hull(source, materials.outlineMaterial, 3),
    ]);
    await renderer.compileAsync(this.root, camera, scene);
    for (const hull of hulls) hull.removeFromParent();
    this.spareHullMaterials.push(materials);
  }

  /**
   * One swing or strike. A Cleave's blows land as its sweep passes each body. Any other blow plays
   * the attacker's swing and lands when the clip's blade or fist does, and a dreamer's also draws its
   * arc. With no clip to time it by, it lands at once. One that misses shows `word` over the target.
   * A hit flinches only a body standing both as the blow comes and as it lands. One held in a pose as
   * it comes plays none, since the way up out of it, which has begun by the time the blow lands,
   * answers it. One that took a pose since plays none either, since the flinch would cut the pose the
   * server holds.
   */
  blow(attackerId: string, targetId: string, hit: boolean, word: MissWordKind): void {
    if (this.stalled(this.host.now())) return;
    const cleaveDelay = this.cleaveDelay(attackerId, targetId);
    const hits = hit ? targetId : undefined;
    const flinches = this.host.body(targetId)?.posture?.pose === undefined;
    if (cleaveDelay !== undefined) {
      this.after(cleaveDelay, () => this.land(attackerId, targetId, hit, word, CLEAVE_LANDING, flinches), hits);
      return;
    }
    const strikeIn = strikeDelay(this.host.playOneShot(attackerId, 'swing'));
    this.emit({ kind: 'swing', entityId: attackerId, landsIn: strikeIn });
    const attacker = this.host.body(attackerId);
    const target = this.host.body(targetId);
    if (attacker !== undefined && target !== undefined && attacker.kind !== 'monster') {
      const heading = headingBetween(attacker, target);
      this.after(strikeIn - Math.min(strikeIn, ARC_SHAPES.swing.sweep * 0.7), () => this.showArc('swing', attackerId, heading));
    }
    this.after(strikeIn, () => this.land(attackerId, targetId, hit, word, attacker?.kind === 'monster' ? STRIKE_LANDING : SWING_LANDING, flinches), hits);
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
    const strikeIn = strikeDelay(this.host.playOneShot(casterId, abilityId));
    this.emit({ kind: 'ability', entityId: casterId, abilityId, landsIn: strikeIn });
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
    }
  }

  /** A mend lands on the body: the Moonstone's light swells from its feet and rises through it. */
  mend(targetId: string): void {
    if (this.stalled(this.host.now())) return;
    const target = this.host.body(targetId);
    if (target === undefined) return;
    this.emit({ kind: 'mend', entityId: targetId, landsIn: 0, fromStart: true });
    this.healLight(targetId, target.node.position, 1);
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
      if (ring?.mesh !== undefined) this.stop(ring.mesh);
      ring?.cast?.stop();
      this.raises.delete(targetId);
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
   * the frame puts it: faint to its rim at first, it fills as they run, its rim beating, and flares as
   * it strikes. A circle fills from its center out, a ring from its safe middle out, and a line from
   * its caster's end along its heading. One first told of part-way, to a dreamer who comes into view
   * of it, shows as full as it is. It is the server's state, so it is taken while stalled too, and
   * runs on wall time through the stall. Its caster plays the move, its push falling as the area
   * strikes, unless the tab has stalled, and its cast sounds until the strike. The area sent again
   * keeps that cast. It ends with its caster, driven off or gone.
   */
  telegraph({ id, casterId, kind, x, z, heading, seconds }: TelegraphMessage): void {
    const now = this.host.now();
    const stalled = this.stalled(now);
    const untilMs = now + seconds * 1000;
    const startsAtMs = untilMs - Math.max(seconds, TELEGRAPHS[kind].seconds) * 1000;
    const held = this.telegraphs.get(id);
    const cast = held?.cast ?? (stalled ? undefined : this.emit({ kind: 'telegraph', entityId: casterId, telegraph: kind, landsIn: 0, fromStart: true }));
    cast?.cutIn(seconds);
    this.telegraphs.set(id, {
      casterId,
      kind,
      x,
      z,
      heading,
      startsAtMs,
      untilMs,
      mesh: held?.mesh,
      cast,
      audible: this.audibleNow(),
    });
    if (!stalled) this.host.playOneShot(casterId, kind, seconds);
  }

  /** A nightmare stirred, as it began a fight or set off after the leader of the pack that stirred it: it cries out. */
  notice(monsterId: string): void {
    if (this.stalled(this.host.now())) return;
    this.emit({ kind: 'notice', entityId: monsterId, landsIn: 0, fromStart: true });
  }

  /**
   * A minion arrives at its boss's call: the boss plays its call, and a ring of grave light swells
   * from the minion's feet as motes rise round it. Under reduced motion the ring fades where it
   * stands, and no mote rises.
   */
  summon(minionId: string, summonerId: string): void {
    const now = this.host.now();
    if (this.stalled(now)) return;
    const call = this.host.playOneShot(summonerId, 'summon');
    if (now - (this.calls.get(summonerId) ?? Number.NEGATIVE_INFINITY) > CALL_WINDOW_MS) {
      this.calls.set(summonerId, now);
      this.emit({ kind: 'call', entityId: summonerId, landsIn: SUMMON_AT * (call?.duration ?? 0) });
    }
    const minion = this.host.body(minionId);
    if (minion === undefined) return;
    this.showRing(minion.node.position, {
      max: 1,
      seconds: SUMMON_SECONDS,
      width: 0.07,
      color: SUMMON_COLOR,
      follow: minionId,
      shape: (k) => ({ radius: this.reducedMotion ? 0.6 : 0.2 + 0.55 * easeOut(k), alpha: 1 - k }),
    });
    if (!this.reducedMotion) {
      this.showMotes(this.motes.take(), minionId, { spread: 0.45, rise: 1.2, life: 0.6, size: 0.07, stream: false, color: SUMMON_COLOR });
    }
  }

  /**
   * A minion whose boss's fight ended crumbles, its arrival run backwards: a ring of grave light
   * closes in on its feet as motes rise off it where it stood, while the scene sinks the body. Under
   * reduced motion the ring fades where it stands, and no mote rises.
   */
  crumble(minionId: string): void {
    if (this.stalled(this.host.now())) return;
    const minion = this.host.body(minionId);
    if (minion === undefined) return;
    this.emit({ kind: 'crumble', entityId: minionId, landsIn: 0, fromStart: true });
    this.showRing(minion.node.position, {
      max: 1,
      seconds: CRUMBLE_SECONDS,
      width: 0.07,
      color: SUMMON_COLOR,
      shape: (k) => ({ radius: this.reducedMotion ? 0.6 : 0.75 - 0.55 * easeOut(k), alpha: 1 - k }),
    });
    if (!this.reducedMotion) {
      this.showMotes(this.motes.take(), minionId, { spread: 0.45, rise: 1.2, life: 0.8, size: 0.07, stream: false, color: SUMMON_COLOR, from: 0.4 });
    }
  }

  /**
   * Every effect an entity holds, as the server last said. It is told only of the player's own and
   * of their target's. Each effect's look lasts as long as these say and ends when a frame leaves it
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
        effects.find((effect) => effect.effectId === effectId),
        stalledFor,
      );
    }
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
      body.kind === 'monster' ? { kind: 'fall', entityId, landsIn, fromStart: true } : { kind: 'fall', entityId, landsIn: landsIn + FALL_LANDS * fallSeconds },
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
    this.sounding = !stalled;
    for (const [id, cleave] of this.cleaves) if (now - cleave.atMs > CLEAVE_BLOW_WINDOW_MS) this.cleaves.delete(id);
    this.tickLunges();
    this.tickJolts(dt);
    this.tickOutlines();
    this.tickChallenged();
    this.tickRenewals();
    this.tickChannels();
    this.tickRaises();
    this.tickWards();
    this.tickWeakens();
    this.tickBinds();
    this.tickVeils();
    this.tickTelegraphs(stalled);
    this.sounding = true;
    this.shakeAmplitude = this.shakeAmplitude > 0.0005 ? this.shakeAmplitude * Math.exp(-dt / SHAKE_DECAY_SECONDS) : 0;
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

  /** Drops what the effects hold of an entity that leaves. */
  forget(entityId: string): void {
    this.jolts.delete(entityId);
    this.dropHulls(entityId);
    this.braces.delete(entityId);
    const mark = this.challenged.get(entityId);
    if (mark?.sprite !== undefined) this.stop(mark.sprite);
    this.challenged.delete(entityId);
    const lunge = this.lunges.get(entityId);
    if (lunge !== undefined) this.stop(lunge.trail);
    this.lunges.delete(entityId);
    this.cleaves.delete(entityId);
    this.renewals.get(entityId)?.booked?.voice?.stop();
    this.renewals.delete(entityId);
    this.calms.delete(entityId);
    this.channels.get(entityId)?.cast?.stop();
    this.channels.delete(entityId);
    this.raising(entityId, undefined);
    const ward = this.wards.get(entityId);
    if (ward !== undefined) this.stopShells(ward);
    this.wards.delete(entityId);
    this.weakens.delete(entityId);
    const binding = this.binds.get(entityId);
    for (const mesh of [binding?.runes, binding?.tethers]) if (mesh !== undefined) this.stop(mesh);
    this.binds.delete(entityId);
    this.veils.delete(entityId);
    for (const [id, look] of this.telegraphs) {
      if (look.casterId !== entityId) continue;
      if (look.mesh !== undefined) this.stop(look.mesh);
      look.cast?.stop();
      this.telegraphs.delete(id);
    }
    this.calls.delete(entityId);
  }

  /** Ends every effect, for a new space, and every sound a look holds. */
  clear(): void {
    this.dropInFlight();
    for (const renewal of this.renewals.values()) renewal.booked?.voice?.stop();
    for (const look of [...this.channels.values(), ...this.raises.values(), ...this.telegraphs.values()]) look.cast?.stop();
    for (const id of [...this.hulls.keys()]) this.dropHulls(id);
    for (const object of [...this.running.keys()]) this.stop(object);
    this.braces.clear();
    this.challenged.clear();
    this.cleaves.clear();
    this.renewals.clear();
    this.calms.clear();
    this.channels.clear();
    this.raises.clear();
    this.wards.clear();
    this.weakens.clear();
    this.binds.clear();
    this.veils.clear();
    this.telegraphs.clear();
    this.calls.clear();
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
   * bolt, crack, dome, miss word, trail, lunge, stagger, flash, hit-pause, lift, and shake under
   * way. The marks, a channel's beam and stream, a raise's ring, a ward's shell, a binding's runes
   * and tethers, and a telegraph's area stay, because they last as long as the server says, as an
   * outline does. The clock's catch-up ends those whose time ran out while the tab was hidden. A
   * telegraph's area ends by the wall clock instead, and a raise's ring stays until a snapshot ends it. A ward
   * spent by a blow dropped here shatters now, so the catch-up ends it too. Until a tick runs again,
   * `blow`, `ability`, and `mend` start nothing, not even a clip, so the queue stays bounded while
   * the tab stays hidden.
   */
  private dropInFlight(): void {
    this.scheduled = [];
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
   * a Challenge mark's, a Renewal's, a Weaken's, or a Veil's, is not sent late: the next goes out on
   * the first beat after the clock.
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
   * A blow lands on the target, or misses it and shows `word` over it. A warded dreamer's shell, or a
   * braced one's brace, takes a landed blow instead of the body, unless the blow spent the ward: it
   * cracks the shell a last time, shatters it, and lands on the body. Each way it comes out sounds
   * as it lands, the last hit on its way to a fallen body as the one that fells it.
   */
  private land(attackerId: string, targetId: string, hit: boolean, word: MissWordKind, landing: Landing, flinches: boolean): void {
    const target = this.host.body(targetId);
    if (target === undefined) return;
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
      this.showMiss(targetId, word);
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
    sound('hit');
    this.showSparks(target.node.position, heading, landing.sparkScale);
    this.hitBody(targetId, heading, landing, [attackerId, targetId], namesPlayer, flinches && target.posture?.pose === undefined);
  }

  /** A blow a brace or a ward takes in the body's place: it sparks off them, and only the striker pauses. */
  private landShielded(attackerId: string, target: EffectBody, heading: Heading, namesPlayer: boolean): void {
    this.showSparks(target.node.position, heading, SHIELDED_LANDING.sparkScale);
    this.freeze([attackerId], SHIELDED_LANDING.pauseMs);
    if (namesPlayer) this.addShake(SHIELDED_LANDING.shakeMeters);
  }

  /** What lands on the body: it flinches unless told not to, flashes, and staggers by `landing`, the bodies `frozen` hold, and the camera shakes when it names the player. */
  private hitBody(targetId: string, heading: Heading, landing: Landing, frozen: readonly string[], namesPlayer: boolean, flinches = true): void {
    if (flinches) this.host.playOneShot(targetId, 'flinch');
    this.jolt(targetId).flash = { start: this.clock, seconds: landing.flashSeconds };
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
    if (cleave === undefined || this.host.now() - cleave.atMs > CLEAVE_BLOW_WINDOW_MS || cleave.struck.has(targetId)) return undefined;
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
   * The word over a body a blow missed, or "evaded" over a nightmare that evaded it, as large as the
   * plaques are drawn. It rises from the standing head and fades out, and holds still and whole under
   * reduced motion.
   */
  private showMiss(entityId: string, kind: MissWordKind): void {
    const word = (kind === 'evaded' ? this.evasions : this.misses).take();
    this.animate(word, (elapsed) => {
      const body = this.host.body(entityId);
      if (body === undefined) return false;
      const feet = body.node.position;
      const rise = this.reducedMotion ? 0 : MISS_RISE * easeOut(Math.min(1, elapsed / MISS_SECONDS));
      word.position.set(feet.x, feet.y + body.headHeight + rise, feet.z);
      word.material.opacity = this.reducedMotion ? 1 : Math.min(1, (MISS_SECONDS - elapsed) / MISS_FADE_SECONDS);
      word.scale.setScalar(this.host.overlayScale());
      return elapsed < MISS_SECONDS;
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
   * ends each that struck or whose caster is driven off or gone. One that struck flares, but not on
   * the tick that ends a stall, since it struck while the tab was hidden, and not under reduced
   * motion, where its rim does not beat either. Its cast stops as it ends, struck or not, and one
   * that struck sounds.
   */
  private tickTelegraphs(stalled: boolean): void {
    const now = this.host.now();
    for (const [id, look] of this.telegraphs) {
      const caster = this.host.body(look.casterId);
      const standing = caster !== undefined && caster.condition !== 'fallen';
      if (!standing || now >= look.untilMs) {
        if (look.mesh !== undefined) this.stop(look.mesh);
        this.telegraphs.delete(id);
        look.cast?.stop();
        if (standing && look.audible) this.emit({ kind: 'strike', entityId: look.casterId, telegraph: look.kind, landsIn: 0 });
        if (standing && !stalled && !this.reducedMotion) this.flare(look, TELEGRAPHS[look.kind].area, caster.node.position.y);
        continue;
      }
      if (look.mesh !== undefined && this.running.has(look.mesh)) continue;
      const mesh = this.takeIdle(this.telegraphMeshes);
      look.mesh = mesh;
      if (mesh === undefined) continue;
      const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
      const center = layTelegraph(mesh, look, TELEGRAPHS[look.kind].area);
      this.animate(mesh, () => {
        const held = this.telegraphs.get(id);
        const feet = held === undefined ? undefined : this.host.body(held.casterId)?.node.position;
        if (held?.mesh !== mesh || feet === undefined) return false;
        const shownMs = this.host.now() - held.startsAtMs;
        const filled = clamp(shownMs / (held.untilMs - held.startsAtMs), 0, 1);
        uniforms['uFill']!.value = filled;
        // The rim beats faster as the strike nears.
        uniforms['uBeat']!.value = this.reducedMotion ? 0 : 0.5 + 0.5 * Math.sin((shownMs / 1000) * (6 + 10 * filled));
        mesh.position.set(center.x, feet.y + GROUND_RING_LIFT, center.z);
        return true;
      });
    }
  }

  /**
   * A struck area's flare: a ring swelling from inside its rim to past it, and fading, round a circle
   * or a ring, and round a line's far end, as wide as the line.
   */
  private flare(look: TelegraphLook, area: TelegraphArea, height: number): void {
    const at = area.shape === 'line' ? pointAhead(look, look.heading, area.length) : look;
    const radius = area.shape === 'line' ? area.halfWidth : area.radius;
    this.showRing(new THREE.Vector3(at.x, height, at.z), {
      max: radius * 1.2,
      seconds: TELEGRAPH_FLARE_SECONDS,
      width: 0.12,
      color: TELEGRAPH_COLOR,
      shape: (k) => ({ radius: radius * (0.85 + 0.3 * easeOut(k)), alpha: 1 - k }),
    });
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

  /** The body is knocked a little the way the blow travels and tips with it. Not under reduced motion. */
  private knock(entityId: string, heading: Heading, meters: number): void {
    if (this.reducedMotion) return;
    this.jolt(entityId).knock = { elapsed: 0, heading, meters };
  }

  private addShake(meters: number): void {
    if (this.reducedMotion) return;
    this.shakeAmplitude = Math.max(this.shakeAmplitude, meters);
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
        this.setFlash(id, body, k >= 1 ? 0 : (1 - k) ** 1.4);
        if (k >= 1) jolt.flash = undefined;
      }
      // The node carries no yaw, so the jolt moves along the ground as the blow travels, and tips
      // about the axis across it, leaning the top of the body the same way.
      const along = { x: 0, z: 0 };
      let shove = 0;
      let tilt = 0;
      const knock = jolt.knock;
      if (knock !== undefined) {
        if (!frozen) knock.elapsed += dt;
        const t = knock.elapsed;
        const k = t < KNOCK_OUT_SECONDS ? easeOut(t / KNOCK_OUT_SECONDS) : Math.max(0, 1 - (t - KNOCK_OUT_SECONDS) / KNOCK_BACK_SECONDS) ** 2;
        const radians = headingRadians(knock.heading);
        along.x = Math.sin(radians);
        along.z = Math.cos(radians);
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
   * A body's one outline, a brace's, a calm's, or a curse's, in that order. A brace's pops on in
   * white, flickers a little, swells when the brace takes a blow, and fades as the brace ends. A
   * calm's is a thin cool line that breathes slowly, and a weakened nightmare's a thinner, dimmer
   * violet one, each steady under reduced motion and fading as its effect ends.
   */
  private tickOutlines(): void {
    for (const id of new Set([...this.braces.keys(), ...this.calms.keys(), ...this.weakens.keys()])) {
      const body = this.host.body(id);
      const hulls = body === undefined ? undefined : this.hullsFor(id, body);
      const brace = this.braces.get(id);
      const calm = this.calms.get(id);
      const weaken = this.weakens.get(id);
      if (brace !== undefined && this.clock >= brace.until) this.braces.delete(id);
      if (calm !== undefined && this.clock >= calm.until) this.calms.delete(id);
      const shows = (look: Timed | undefined): look is Timed => look !== undefined && this.clock >= look.startsAt && this.clock < look.until;
      const shown = shows(brace) ? brace : shows(calm) ? calm : shows(weaken) ? weaken : undefined;
      for (const mesh of hulls?.outline ?? []) mesh.visible = shown !== undefined;
      if (shown === undefined || hulls === undefined) continue;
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
   * Weaken or Bind its nightmare evaded: the violet flick leaps to it all the same, and the evaded
   * word rises over it where the curse would have taken hold.
   */
  private evadedCurse(casterId: string, targetId: string | undefined, strikeIn: number): void {
    if (targetId === undefined) return;
    this.castFlick(casterId, targetId, strikeIn);
    this.after(strikeIn, () => this.showMiss(targetId, 'evaded'));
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
   * same and shows the evaded word where it would have burst.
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
    const radians = headingRadians(heading);
    const feet = caster.node.position;
    const from = new THREE.Vector3(
      feet.x + Math.sin(radians) * BOLT_REACH_OUT,
      feet.y + caster.headHeight * BOLT_HAND,
      feet.z + Math.cos(radians) * BOLT_REACH_OUT,
    );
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
        if (evaded) this.showMiss(targetId, 'evaded');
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

  /** A short violet flick from the Mystic's hand to whom their spell lands on, as the hand reaches out; none on the Mystic themselves. */
  private castFlick(casterId: string, recipientId: string, strikeIn: number): void {
    if (casterId === recipientId) return;
    this.after(Math.max(0, strikeIn - 0.05), () => {
      const beam = this.takeIdle(this.beams);
      if (beam === undefined) return;
      const start = this.clock;
      this.showBeam(beam, casterId, recipientId, DREAM_COLOR, () => 1 - ((this.clock - start) / 0.3) ** 2);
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
    const radians = headingRadians(lunge.heading);
    const side = new THREE.Vector3(Math.sin(radians), 0, Math.cos(radians)).cross(CAMERA_DIRECTION).normalize();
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
    const arc = this.arcs[kind].take();
    const uniforms = (arc.material as THREE.ShaderMaterial).uniforms;
    arc.position.set(feet.x, feet.y + shape.height, feet.z);
    arc.rotation.set(0, headingRadians(heading), 0);
    arc.scale.setScalar(1);
    this.animate(arc, (elapsed) => {
      uniforms['uHead']!.value = Math.min(1, elapsed / shape.sweep);
      const fading = Math.max(0, (elapsed - shape.sweep - shape.hold) / shape.fade);
      uniforms['uFade']!.value = 1 - fading * fading;
      return elapsed < total;
    });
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
  ): void {
    const mesh = this.rings.take();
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
      uniforms['uRadius']!.value = shape.radius;
      uniforms['uAlpha']!.value = shape.alpha;
      return k < 1 && (ring.holds?.() ?? true);
    });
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

  /** The white over a body, `strength` from nothing to whole. */
  private setFlash(entityId: string, body: EffectBody, strength: number): void {
    const hulls = this.hullsFor(entityId, body);
    if (hulls === undefined) return;
    hulls.flashMaterial.color.set(WHITE);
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
      flash: sources.map((source) => this.hull(source, flashMaterial, 6)),
      flashMaterial,
      outline: sources.map((source) => this.hull(source, outlineMaterial, 3)),
      outlineMaterial,
      thickness,
      unitsPerMeter: unitsPerMeter(sources, body.headHeight),
      sortPoint,
    };
    for (const mesh of [...hulls.flash, ...hulls.outline]) if (mesh instanceof THREE.SkinnedMesh) mesh.boundingSphere = sortPoint;
    this.hulls.set(entityId, hulls);
    return hulls;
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
    for (const mesh of [...hulls.flash, ...hulls.outline]) mesh.removeFromParent();
    // The geometry and the skeleton are the model's; only the materials are the hulls' own, kept for the next hulls.
    const { flashMaterial, outlineMaterial, thickness } = hulls;
    this.spareHullMaterials.push({ flashMaterial, outlineMaterial, thickness });
    this.hulls.delete(entityId);
  }
}

/** When the clip's blow lands, in seconds from its start; at once for no clip, or one whose moment is not known. */
export function strikeDelay(clip: THREE.AnimationClip | undefined): number {
  return clip === undefined ? 0 : clip.duration * (STRIKE_AT[clip.name] ?? 0);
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

/** Where the camera looks from, which the trail's band faces. */
const CAMERA_DIRECTION = (() => {
  const direction = offsetDirection();
  return new THREE.Vector3(direction.x, direction.y, direction.z);
})();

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
  const shape = ARC_SHAPES[kind];
  const material = ARC_MATERIAL.clone();
  material.uniforms['uInner']!.value = shape.inner;
  material.uniforms['uOuter']!.value = shape.outer;
  material.uniforms['uTrail']!.value = shape.trail;
  const mesh = new THREE.Mesh(ARC_GEOMETRIES[kind], material);
  mesh.renderOrder = 5;
  return mesh;
}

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
  },
  vertexShader: /* glsl */ `varying vec2 vPlane; void main() { vPlane = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uRadius, uWidth, uMax, uAlpha, uArc, uTrack, uDash, uSpin; uniform vec3 uColor; varying vec2 vPlane;
    void main() {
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

/** A raise's ring, its north turned away from the camera, so its arc starts where no body lying in it or standing by covers it. */
function raiseRingMesh(): THREE.Mesh {
  const mesh = ringMesh();
  mesh.rotation.z = Math.atan2(CAMERA_DIRECTION.x, CAMERA_DIRECTION.z);
  return mesh;
}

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
  let seed = 11;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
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
  let seed = 3;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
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
  let seed = 5;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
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
  let seed = 7;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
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
 * A telegraph's area on one quad scaled to its half-extent in meters (`uHalf`): a circle of radius
 * `uHalf.x`, a ring of it from `uInner` out, its middle left clear, or with `uLine` a rectangle
 * along the quad's x. It draws a faint fill to its edges, a firmer rim `uRim` meters wide that
 * `uBeat` brightens, and its fill, brighter, out to `uFill` of the way across it from its middle,
 * its inner edge, or its first end, with a line at its front, so the area says at a glance how near
 * its strike is.
 */
const TELEGRAPH_MATERIAL = new THREE.ShaderMaterial({
  uniforms: {
    uFill: { value: 0 },
    uRim: { value: TELEGRAPH_RIM_METERS },
    uBeat: { value: 0 },
    uHalf: { value: new THREE.Vector2(1, 1) },
    uInner: { value: 0 },
    uLine: { value: 0 },
    uColor: { value: new THREE.Color(TELEGRAPH_COLOR) },
  },
  vertexShader: /* glsl */ `varying vec2 vPlane; void main() { vPlane = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform float uFill, uRim, uBeat, uInner, uLine; uniform vec2 uHalf; uniform vec3 uColor; varying vec2 vPlane;
    void main() {
      vec2 p = vPlane * uHalf;
      float inside;
      float span;
      float across;
      if (uLine > 0.5) {
        inside = min(uHalf.x - abs(p.x), uHalf.y - abs(p.y));
        span = 2.0 * uHalf.x;
        across = (p.x + uHalf.x) / span;
      } else {
        float away = length(p);
        inside = uInner > 0.0 ? min(uHalf.x - away, away - uInner) : uHalf.x - away;
        span = uHalf.x - uInner;
        across = (away - uInner) / span;
      }
      float soft = uRim * 0.5;
      float edge = smoothstep(0.0, soft, inside);
      if (edge <= 0.0) discard;
      float rim = 1.0 - smoothstep(uRim, uRim + soft, inside);
      float fill = 1.0 - smoothstep(uFill - soft / span, uFill, across);
      float front = uFill > 0.0 ? 1.0 - smoothstep(0.0, uRim / span, abs(across - uFill)) : 0.0;
      float alpha = max(max(0.1, 0.24 * fill), max(rim * (0.7 + 0.3 * uBeat), 0.65 * front)) * edge;
      gl_FragColor = vec4(uColor, alpha);
      #include <colorspace_fragment>
    }`,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
});

/**
 * Shapes and turns a telegraph's mesh to its kind's area, laid at the look's point and along its
 * heading, and answers the middle of the area on the ground, where the mesh stands.
 */
function layTelegraph(mesh: THREE.Mesh, look: TelegraphLook, area: TelegraphArea): Point {
  const uniforms = (mesh.material as THREE.ShaderMaterial).uniforms;
  const line = area.shape === 'line';
  const half = line ? { x: area.length / 2, y: area.halfWidth } : { x: area.radius, y: area.radius };
  (uniforms['uHalf']!.value as THREE.Vector2).set(half.x, half.y);
  uniforms['uInner']!.value = area.shape === 'ring' ? area.innerRadius : 0;
  uniforms['uLine']!.value = line ? 1 : 0;
  mesh.scale.set(half.x, half.y, 1);
  // The quad lies flat with its x along the space's x; turned by the heading less a quarter, its x runs along the heading.
  mesh.rotation.z = line ? headingRadians(look.heading) - Math.PI / 2 : 0;
  return line ? pointAhead(look, look.heading, half.x) : { x: look.x, z: look.z };
}

function telegraphMesh(): THREE.Mesh {
  const mesh = new THREE.Mesh(RING_QUAD, TELEGRAPH_MATERIAL.clone());
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 3;
  return mesh;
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

/** A skinned mesh on one bone, which a hull's skinned program compiles over as over a body's. */
function skinnedMesh(geometry: THREE.BufferGeometry): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry);
  const bone = new THREE.Bone();
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  return mesh;
}
