import { EMOTE_POSES } from '@somnio/core';
import type { AbilityId, People, RelativeDirection, WorldEntityKind } from '@somnio/core';
import type { Emote, Gait, Pose, TelegraphKind, ThingVerb } from '@somnio/protocol';

/** Pose selection and clip preference lists. */
export type AnimationPose = 'idle' | 'combatIdle' | 'hidden' | 'sneaking' | 'walking' | 'running' | 'backpedal' | 'strafeLeft' | 'strafeRight';

/**
 * Movement clip per gait and travel direction.
 *
 * For players each gait has a clip of its own forward, whose planted feet hold still over the ground at
 * the gait's pace: a run, a jog, and for the walk the slow stroll of one who drags another. Backpedaling
 * and strafing have one clip each, made for the run and slowed to the gait (`STEP_METERS_PER_SECOND`).
 * NPCs amble on the plain walk clip whatever their gait, since the walk gait's own is made for a dragger.
 * Monsters run on the run gait and walk on any other. So `direction` is ignored for both.
 */
export function movementPose(kind: WorldEntityKind, gait: Gait, direction: RelativeDirection): AnimationPose {
  if (kind === 'npc') return 'walking';
  if (kind === 'monster' || kind === 'summon') return gait === 'run' ? 'running' : 'walking';
  switch (direction) {
    case 'forward':
      return gait === 'walk' ? 'sneaking' : gait === 'run' ? 'running' : 'walking';
    case 'backward':
      return 'backpedal';
    case 'strafeLeft':
      return 'strafeLeft';
    case 'strafeRight':
      return 'strafeRight';
  }
}

/**
 * Clip preference per pose, each falling back toward the forward walk clip and finally
 * `Flying_Idle`. The Ghost has no walk clip. It drifts on `Flying_Idle` and runs on
 * `Fast_Flying`, so every pose has to reach `Flying_Idle` or the drift freezes. The Nurse Bee
 * has one flight, `Fly`, which a nightmare's two movement poses, walking and running, both reach.
 * Sneak and run fall back to the walk clip because a model in the operator-supplied pack may lack
 * them.
 *
 * Each clip plays at the pace it was made for, but for a dreamer's step backward or aside, whose one
 * clip serves every gait (`STEP_METERS_PER_SECOND`).
 */
export const CLIP_PREFERENCES: Record<AnimationPose, readonly string[]> = {
  idle: ['Idle', 'Flying_Idle'],
  combatIdle: ['Combat_Idle', 'Idle', 'Flying_Idle'],
  hidden: ['Buried', 'Submerged', 'Roost', 'Idle', 'Flying_Idle'],
  walking: ['Walking_A', 'Fly', 'Flying_Idle'],
  sneaking: ['Sneaking', 'Walking_A', 'Flying_Idle'],
  running: ['Running_A', 'Walking_A', 'Fast_Flying', 'Fly', 'Flying_Idle'],
  backpedal: ['Walking_Backwards', 'Walking_A', 'Flying_Idle'],
  strafeLeft: ['Running_Strafe_Left', 'Walking_A', 'Flying_Idle'],
  strafeRight: ['Running_Strafe_Right', 'Walking_A', 'Flying_Idle'],
};

/** The poses a body stands still in, each a loop bodies side by side start apart (`loopShare`). */
export const STANDING_POSES: ReadonlySet<AnimationPose> = new Set<AnimationPose>(['idle', 'combatIdle', 'hidden']);

/**
 * The pace the clip of each step backward or aside plants its feet at, in meters a second: a dreamer's
 * at the run. The pack has no other for a slower gait, so the scene plays it slower by as much as the
 * body goes slower.
 */
export const STEP_METERS_PER_SECOND: Readonly<Record<string, number>> = { Walking_Backwards: 1.5, Running_Strafe_Left: 2.1, Running_Strafe_Right: 2.1 };

/** First available clip for a pose, walking the preference chain. */
export function resolveClipName(pose: AnimationPose, available: readonly string[]): string | undefined {
  return CLIP_PREFERENCES[pose].find((name) => available.includes(name));
}

/** An emote that plays once over the body rather than holding a pose. */
export type Gesture = Extract<Emote, 'wave' | 'cheer' | 'bow' | 'salute' | 'point'>;

export function isGesture(emote: Emote): emote is Gesture {
  return EMOTE_POSES[emote] === undefined;
}

/**
 * Clips that play over whatever pose is looping, after which the entity returns to that pose. Each plays
 * once but for `LOOPED_ONE_SHOTS`, and the fall holds its last frame for as long as the entity lies fallen.
 *
 * A table of its own rather than more poses: a pose is what an entity is doing and has to reach a
 * clip on every model, while a one-shot is an event and has no fallback. A model with none of its
 * clips keeps its looping pose.
 */
export type OneShot =
  | 'fallen'
  | 'swing'
  | 'mainHandChop'
  | 'offHandChop'
  | 'flinch'
  | 'throw'
  | Exclude<TelegraphKind, 'wave'>
  | 'breaker'
  | 'charging'
  | 'crash'
  | 'summon'
  | 'wake'
  | 'rouse'
  | SlumpPart
  | 'feed'
  | 'arrive'
  | 'recalled'
  | 'reach'
  | 'shove'
  | 'restGesture'
  | Gesture
  | AbilityId;

/** What a dreamer handling a thing plays by its verb, over and over while it takes them. A verb done kneeling (`HANDLING`) is drawn by the pose alone. */
export const HANDLING_GESTURES: Record<ThingVerb, OneShot | undefined> = {
  light: 'reach',
  douse: 'reach',
  open: 'reach',
  dig: undefined,
  ring: 'reach',
  pick: 'reach',
  brush: undefined,
  turn: 'reach',
  cut: 'mainHandChop',
  set: undefined,
  search: undefined,
};

/** The one-shot a boss casts a telegraphed move by: the move's own name, but for Aestas' wave, whose name is an emote's. */
export function castOneShot(kind: TelegraphKind): OneShot {
  return kind === 'wave' ? 'breaker' : kind;
}

/** A spent boss's slump: down into it, held, and back up. */
type SlumpPart = 'spentEnter' | 'spentHold' | 'spentRecover';

export const ONE_SHOT_CLIPS: Record<OneShot, readonly string[]> = {
  fallen: ['Death_A', 'Death', 'Soothed'],
  swing: ['Melee_1H_Attack_Slice_Horizontal', 'Punch'],
  mainHandChop: ['Dualwield_Chop_Main'],
  offHandChop: ['Dualwield_Chop_Off'],
  flinch: ['Hit_A', 'HitReact'],
  throw: ['Throw'],
  wail: ['Ranged_Magic_Spellcasting_Long'],
  sting: ['Sting'],
  'wing-gust': ['WingGust'],
  choke: ['Choke'],
  bloom: ['Bloom'],
  bud: ['Fling'],
  charge: ['ChargeReady'],
  charging: ['Charge'],
  crash: ['Crash'],
  roar: ['Roar'],
  breaker: ['Wave'],
  pull: ['Pull'],
  noon: ['Noon'],
  summon: ['Ranged_Magic_Summon', 'Call'],
  wake: ['Wake', 'Rouse'],
  rouse: ['Rouse'],
  spentEnter: ['SpentEnter', 'Crash'],
  spentHold: ['SpentHold'],
  spentRecover: ['SpentRecover'],
  feed: ['Feed'],
  arrive: ['Arrive'],
  recalled: ['Recall'],
  reach: ['Interact'],
  shove: ['Melee_Block'],
  restGesture: ['Idle_Gesture'],
  wave: ['Waving'],
  cheer: ['Cheering'],
  bow: ['Bow'],
  salute: ['Salute'],
  point: ['Point'],
  cleave: ['Melee_1H_Attack_Slice_Horizontal'],
  challenge: ['Ranged_Magic_Raise'],
  brace: ['Melee_Block'],
  lunge: ['Melee_1H_Attack_Jump_Chop'],
  rally: ['Cheering'],
  'deep-mend': ['Ranged_Magic_Spellcasting_Long'],
  renewal: ['Ranged_Magic_Shoot'],
  radiance: ['Ranged_Magic_Raise'],
  calm: ['Ranged_Magic_Spellcasting'],
  ward: ['Ranged_Magic_Shoot'],
  weaken: ['Ranged_Magic_Spellcasting'],
  bind: ['Ranged_Magic_Spellcasting'],
  'dream-bolt': ['Ranged_Magic_Shoot'],
  veil: ['Ranged_Magic_Raise'],
  'shield-wall': ['Melee_Block'],
  flurry: ['Flurry'],
  'shared-light': ['Shared_Light'],
  moonstrike: ['Melee_1H_Attack_Slice_Horizontal'],
  'creeping-dark': ['Ranged_Magic_Spellcasting'],
  'call-shade': ['Ranged_Magic_Raise'],
  'recall-shade': ['Recall_Shade'],
};

/**
 * The clips a body comes out of its hidden pose by: out of the sand, up through the water, and down from
 * the arch it slept in (`roosts.ts`).
 */
export const COMING_OUT_CLIPS: readonly string[] = ['Emerge', 'Surface', 'Wake'];

/**
 * Between which seconds of the way out of its arch and back into it a sleeper's soft shade comes and goes
 * on the ground under it: as it drops onto its wings, and as it has taken hold and folds them.
 */
export const ROOST_SHADE: Readonly<Record<string, { from: number; to: number; gone: 'before' | 'after' }>> = {
  Wake: { from: 6 / 24, to: 20 / 24, gone: 'before' },
  Settle: { from: 34 / 24, to: 72 / 24, gone: 'after' },
};

/** How long a body that lies in wait takes to blend into its hidden pose where its model carries no clip for it: the Horned Viper sinks into the sand by the blend alone. */
export const HIDE_SECONDS = 0.8;

/**
 * The clips a body plays once on its way from one movement pose into another, before that pose's
 * loop, the first its model carries: the Werewolf drops from any upright pose onto all fours into its
 * gallop, and rears up again as it stops, since it strikes standing. A nightmare that lies in wait comes
 * out of hiding, and the Reed Crocodile sinks into it. A moth lets go of its arch, and takes hold of it. Every other change is a plain blend.
 */
export function poseLeads(from: AnimationPose | undefined, to: AnimationPose): readonly string[] {
  if (from === 'hidden') return COMING_OUT_CLIPS;
  if (to === 'hidden') return ['Sink', 'Settle'];
  if (to === 'running') return from === 'running' ? [] : ['DropToRun'];
  return from === 'running' && (to === 'idle' || to === 'combatIdle') ? ['RearToStrike'] : [];
}

/**
 * The one-shots that loop until what they show is over (`CombatEffects.endLoops`) or another takes over: a
 * charge's run, and a slump held, whose clip may be shorter than its hold.
 */
export const LOOPED_ONE_SHOTS: ReadonlySet<OneShot> = new Set<OneShot>(['charging', 'spentHold']);

export function resolveOneShotClipName(oneShot: OneShot, available: readonly string[]): string | undefined {
  return ONE_SHOT_CLIPS[oneShot].find((name) => available.includes(name));
}

/**
 * The clips a dreamer puts away what the hands hold by, and draws it again by, each played forward.
 * Each starts and ends on `Idle`'s first frame, and plays over the upper body alone, layered on
 * whatever the legs are doing, so neither is a one-shot.
 */
export const SHEATHE_CLIP = 'Sheathe';
export const DRAW_CLIP = 'Draw';

/**
 * The bones `SHEATHE_CLIP` and `DRAW_CLIP` move, as `GLTFLoader` names them, the dots of `upperarm.l`
 * and the like stripped. The clips key every bone, but the hips, the legs, the feet, the root, and the
 * IK bones hold `Idle`'s first frame throughout.
 */
export const SHEATHE_BONES: readonly string[] = ['spine', 'chest', 'head', 'upperarml', 'upperarmr', 'lowerarml', 'lowerarmr', 'handl', 'handr'];

/**
 * The bones a one-shot plays on over moving legs. The wrists and hand slots join `SHEATHE_BONES`
 * because a swing, a throw, or a wave turns them, though `SHEATHE_CLIP` holds them still. They carry
 * what the hands hold, so left to the legs' clip they would draw the walk's wrists at the end of the
 * one-shot's arms.
 */
export const TORSO_BONES: readonly string[] = [...SHEATHE_BONES, 'wristl', 'wristr', 'handslotl', 'handslotr'];

/**
 * Seconds into `SHEATHE_CLIP` at which the main hand's grip reaches the left belt, the blade down
 * along the left thigh and the off hand's shield or focus lowered to the side: where the hand models
 * go. Frame 8 of the clip's 17 at 24 fps (`SHEATHE_CONTACT_FRAME` in
 * `somnio-assets/Pipeline/authored_clips.py`).
 */
export const SHEATHE_CONTACT_SECONDS = 8 / 24;

/**
 * Seconds into `DRAW_CLIP` at which the main hand grips at the left belt, every bone as at
 * `SHEATHE_CLIP`'s contact: where the hand models come back. Frame 5 of the clip's 15 at 24 fps,
 * `DRAW_CONTACT_FRAME` in `somnio-assets/Pipeline/authored_clips.py`.
 */
export const DRAW_CONTACT_SECONDS = 5 / 24;

/**
 * The clips a body holds a pose by: the way down into it, the loop it holds, and the way back up to
 * standing. Each way down ends on its loop's first frame, and each way up starts there and ends on
 * the standing `Idle`. Push-ups, sit-ups, laughing, and crying are a loop alone, since the rig has
 * neither way for them. Dancing has neither way either. It plays `DANCE_PHRASES` in the body's own
 * shuffle (`phraseBag`) in place of a loop, so its `idle` names only the first of them.
 */
export interface PoseClips {
  down?: string;
  idle: string;
  standUp?: string;
}

export const POSE_CLIPS: Record<Pose, PoseClips> = {
  sitting: { down: 'Sit_Floor_Down', idle: 'Sit_Floor_Idle', standUp: 'Sit_Floor_StandUp' },
  seated: { down: 'Sit_Chair_Down', idle: 'Sit_Chair_Idle', standUp: 'Sit_Chair_StandUp' },
  lying: { down: 'Lie_Down', idle: 'Lie_Idle', standUp: 'Lie_StandUp' },
  pushups: { idle: 'Push_Ups' },
  situps: { idle: 'Sit_Ups' },
  dancing: { idle: 'Dance_A' },
  kneeling: { down: 'Kneel_Down', idle: 'Kneel_Idle', standUp: 'Kneel_StandUp' },
  laughing: { idle: 'Laugh' },
  crying: { idle: 'Cry' },
};

/** The phrases a dancing body plays, each once, in its own shuffle (`phraseBag`), each starting and ending on the same frame so any one joins any other. */
export const DANCE_PHRASES = ['Dance_A', 'Dance_B', 'Dance_C', 'Dance_D'] as const;

/**
 * Which way up each pose holds the body: on its back, on its front, or upright. three blends a body's
 * clips by accumulating each bone's turn along the shorter way. A face-up and a face-down body are
 * turned about half round from each other at the hips, so as the clips move, that shorter way swaps
 * sides and the hips flip in a frame. A change between the two therefore stands the body up in
 * between rather than blending them (`WorldScene.overturn`).
 */
const POSE_LIES: Record<Pose, 'faceUp' | 'faceDown' | 'upright'> = {
  sitting: 'upright',
  seated: 'upright',
  lying: 'faceUp',
  pushups: 'faceDown',
  situps: 'faceUp',
  dancing: 'upright',
  kneeling: 'upright',
  laughing: 'upright',
  crying: 'upright',
};

/** Whether going between two poses turns the body over, face-up to face-down or back, so the two are never drawn at once. */
export function turnsOver(from: Pose, to: Pose): boolean {
  const [was, is] = [POSE_LIES[from], POSE_LIES[to]];
  return was !== 'upright' && is !== 'upright' && was !== is;
}

/**
 * Where a seated body's hips and seat are in `Sit_Chair_Idle`, in model units before
 * `CHARACTER_SCALE` and the people's scale, measured off the published bodies loaded with three's
 * `GLTFLoader` and posed by an `AnimationMixer` at the loop's first frame. `hipsBehind` is how far
 * behind the root the `hips` bone stands, the same on every body and across the loop.
 * `contactHeight` is the lowest height of any vertex whose heaviest weight is an upper leg bone, which
 * is where the buttocks meet a seat: the same on every people's body and across the loop.
 */
export const SEATED_CLIP = { hipsBehind: 0.1715, contactHeight: 0.1562 } as const;

/**
 * Where in `Death_A` the falling body's middle travels back from over the root, as the two shares of the
 * clip a fallen body's shift eases between, measured as core's `FALLEN_BODY_BEHIND` is.
 */
export const FALL_TRAVEL = [0, 0.65] as const;

/** The share of a dreamer's fall clip at which the head and the hands reach the floor and the body is down: frame 15 of its 22. */
export const FALL_LANDS = 15 / 22;

/**
 * Where a posed body lies across the floor, in meters from its root, turned with the body: within
 * `radius` of an axis along its facing, from `behind` behind the root to `ahead` in front of it (a
 * negative `ahead` ending behind it), `aside` to its left.
 */
export interface PoseFootprint {
  behind: number;
  ahead: number;
  aside: number;
  radius: number;
}

/**
 * The footprints of the poses whose bodies stretch past where a dreamer stands, which the client turns
 * a body to fit before it poses (`facingWithRoom`). Each is the capsule of least area that holds every
 * skinned vertex of the published body at `CHARACTER_SCALE` and the people's scale at every frame of
 * the pose's loop, as `somnio-assets/Pipeline/dreamer_acts_check.py` prints it. Lying, the head reaches
 * 0.48 to 0.62 m behind the root. At push-ups it reaches 0.49 to 0.6 m ahead, and at sit-ups 0.41 to
 * 0.53 m behind. The floor sit reaches 0.22 to 0.3 m from the root, at most 0.1 m past a dreamer pressed
 * against a wall, so it has none. Nor does kneeling: it reaches 0.23 to 0.28 m at rest, and 0.25 to 0.301 m
 * only half way through its way down or up. Laughing (0.32 to 0.42 m, leaning back), crying (0.33 to 0.39 m,
 * leaning forward), and dancing (0.25 to 0.4 m, arms out to the side) reach past a dreamer standing only by an
 * upright body's lean and its arms above the floor, as a wave's arms do. Turning the body would not
 * clear arms out to both sides, so none of them has one either.
 */
export const POSE_FOOTPRINTS: Partial<Record<Pose, Record<People, PoseFootprint>>> = {
  lying: {
    vigils: { behind: 0.2865, ahead: -0.0891, aside: 0.1175, radius: 0.2409 },
    sopors: { behind: 0.3353, ahead: -0.1117, aside: 0.1225, radius: 0.2798 },
    umbrae: { behind: 0.2701, ahead: -0.0772, aside: 0.08, radius: 0.205 },
    lumina: { behind: 0.3047, ahead: -0.0886, aside: 0.06, radius: 0.2229 },
  },
  pushups: {
    vigils: { behind: 0.0446, ahead: 0.3536, aside: 0, radius: 0.1856 },
    sopors: { behind: 0.0269, ahead: 0.3641, aside: 0, radius: 0.2357 },
    umbrae: { behind: 0.0409, ahead: 0.3197, aside: -0.005, radius: 0.1668 },
    lumina: { behind: 0.0141, ahead: 0.2795, aside: 0, radius: 0.2067 },
  },
  situps: {
    vigils: { behind: 0.2157, ahead: 0.0793, aside: 0, radius: 0.2461 },
    sopors: { behind: 0.2122, ahead: 0.0032, aside: 0, radius: 0.3204 },
    umbrae: { behind: 0.1929, ahead: 0.0875, aside: 0, radius: 0.2189 },
    lumina: { behind: 0.2542, ahead: 0.0385, aside: 0, radius: 0.237 },
  },
};

/**
 * Where in a way down or a way up a body moves to where its pose puts it or back, as
 * shares of the clip between which it eases: where the `hips` bone of the published clips travels.
 * In `Sit_Chair_Down` the hips go back over the seat from 0.2 to 0.75 of the clip, and in
 * `Sit_Chair_StandUp` forward off it from 0.05 to 0.6. `Lie_Down` takes them to the floor from
 * 0.05 to 0.25, and `Lie_StandUp` off it from 0.45 to 0.8.
 */
export const POSE_TRAVEL: Record<'seated' | 'lying', { down: readonly [number, number]; standUp: readonly [number, number] }> = {
  seated: { down: [0.2, 0.75], standUp: [0.05, 0.6] },
  lying: { down: [0.05, 0.25], standUp: [0.45, 0.8] },
};

/** How long a body takes to fade from one pose but a dance straight into another's way down, or into the loop of a pose without one. */
export const POSE_CHANGE_SECONDS = 0.3;

/** How long push-ups, sit-ups, laughing, and crying take to fade into standing, since the rig has no way up for them. A dance fades over `CLIP_TRANSITION_DURATION`. */
export const POSE_RELEASE_SECONDS = 0.25;

/** How long a pose's offset and lift take to ease away when a one-shot cuts the pose, its way up included, or a body without the pose's loop is asked to take it. */
export const POSE_CUT_SECONDS = 0.2;

/**
 * The clips a seated body shuffles along its seat to its own left or right by, in place of its
 * sitting loop. Each starts and ends on `Sit_Chair_Idle`'s first frame and moves the body nowhere:
 * the scene slides it, mostly within `SEAT_SHUFFLE_TRAVEL`.
 */
export const SEAT_SHUFFLE_CLIPS = { left: 'Sit_Shuffle_Left', right: 'Sit_Shuffle_Right' } as const;

/**
 * Where in a shuffle the hips are off the seat, as shares of the clip between which the slide eases:
 * from frame 4 of its 12, where they lift, to frame 9, where they set down (`SHUFFLE_LIFT_FRAME` and
 * `SHUFFLE_LAND_FRAME` in `somnio-assets/Pipeline/authored_clips.py`).
 */
export const SEAT_SHUFFLE_TRAVEL = [4 / 12, 9 / 12] as const;

/** How long a seated body takes to slide to another place of its seat: a shuffle's length, 12 frames at 24 fps, which a body without the clips slides over with its sitting loop playing on. */
export const SEAT_SLIDE_SECONDS = 0.5;

/**
 * How a sitter's head follows what they look at, layered over the sitting clips: turned from the way
 * the body faces by at most `limitDegrees` either way, a neck's natural reach, the head taking
 * `headShare` of the turn and the chest the rest, and eased toward it with a time constant of
 * `easeSeconds`. The rig has no neck bone.
 */
export const HEAD_LOOK = { limitDegrees: 70, headShare: 0.7, easeSeconds: 0.12 } as const;

/** How long a sitter's body takes to turn on the spot to another way, eased in and out about its hips, and the least a body takes to come round as it leaves a pose. */
export const BODY_TURN_SECONDS = 0.5;

/**
 * How a swap is drawn: the swapper reaches out, and `reachSeconds` later both side-step on
 * `strafeClip` at `strafeSpeed` of its pace, each along a half circle at `metersPerSecond`.
 */
export const SWAP_DRAW = { reachSeconds: 0.45, strafeClip: 'strafeLeft', strafeSpeed: 0.5, metersPerSecond: 1 } as const;

/**
 * Seconds into the shove at which its thrust meets the dreamer pushed, who flinches there and slides
 * over `PUSH_SLIDE_SECONDS`. Its own, rather than the block's strike share, which Brace keeps.
 */
export const PUSH_CONTACT_SECONDS = 0.25;
export const PUSH_SLIDE_SECONDS = 0.22;

/** The frame rate of the pack's clips, at which the registry counts the frames of an `Idle`'s gesture (`IdleGesture`). */
export const CLIP_FRAMES_PER_SECOND = 24;

/**
 * How long a body whose calm gesture is not due crossfades over the span of its `Idle` that holds it
 * (`IdleGesture`). Each span's ends were searched on the published loops for the two points, this long
 * before anything of the gesture shows and after it has settled, where the pose stands most alike.
 * Across the crossfade no joint moves more than about one and a half times as fast as the breathing
 * outside the gesture moves it.
 */
export const IDLE_SKIP_SECONDS = 0.5;

/**
 * The time from one of a body's calm gestures to the next becoming due, drawn evenly between these,
 * in seconds: two loops at the least, so a gesture never comes on loop after loop. A gesture due plays
 * as the loop next reaches it, up to a loop later.
 */
export const IDLE_GESTURE_EVERY_SECONDS = { min: 10, max: 30 } as const;

/**
 * How a nightmare at rest shows the big gesture its model carries as a clip of its own beside the calm
 * `Idle`: `beginsSeconds` after it came to stand, which leaves it time to end before the creature strolls on
 * (`NIGHTMARE_WANDER`), due again `everySeconds` after it ended, drawn evenly between the two, and one in view
 * at most every `apartSeconds`, whoever shows it.
 */
export const REST_GESTURE = { beginsSeconds: 1, everySeconds: { min: 30, max: 60 }, apartSeconds: 8 } as const;

/** The share of a loop the golden ratio turns on by, so loops started that far apart in turn never stand two in step. */
const GOLDEN_SHARE = (Math.sqrt(5) - 1) / 2;

/**
 * Where in its movement loops the body indexed `index` among those of its model starts them, as a
 * share of a loop: the golden ratio's steps round it, so however many bodies are indexed from 0, each
 * starts nearly evenly apart from the rest, and none in step with another.
 */
export function loopShare(index: number): number {
  return (index * GOLDEN_SHARE) % 1;
}

/** An entity counts as moving for this long after its last position change. */
export const MOTION_GRACE_WINDOW = 0.15;

/** Upper bound on one frame's dt so a stall cannot jump the walk clock or the height easing. */
export const MAX_TICK_DELTA = 0.1;

export const CLIP_TRANSITION_DURATION = 0.2;

export function easeOutCubic(k: number): number {
  return 1 - (1 - k) ** 3;
}
