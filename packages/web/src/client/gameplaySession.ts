import { PROTOCOL_BYTE_CAPS, assertNever, decodeBase64, truncateToUTF8Bytes, SERVICES } from '@somnio/protocol';
import type {
  AbilityPhase,
  Condition,
  CooldownsMessage,
  DoorRefusedMessage,
  Emote,
  EmotedMessage,
  EmoteTargetMessage,
  Energy,
  EntityMove,
  EquipSlot,
  ForcedMove,
  Gait,
  Hand,
  HandlingMessage,
  HeldMessage,
  LeaveMessage,
  LootContentsMessage,
  LootMessage,
  MoveCooldownsMessage,
  MovedMessage,
  PlacedMessage,
  ProgressionMessage,
  QuestOfferMessage,
  Pose,
  Posture,
  RaisingMessage,
  SayMessage,
  SeatRef,
  SensedBearingMessage,
  Service,
  SomnioMessage,
  Spec,
  TelegraphMessage,
  ThreatMessage,
  TradeMessage,
  UseDoorMessage,
  BlowMessage,
} from '@somnio/protocol';
import {
  BODY_CLEARANCE,
  COMBAT,
  EMOTE_POSES,
  EMPTY_BAR,
  FOLLOW_COOLDOWN_SECONDS,
  GLOBAL_COOLDOWN_SECONDS,
  PICKUP_REACH,
  PUSH_COOLDOWN_SECONDS,
  QUEST_OFFER_SECONDS,
  SEAT_TOLERANCE,
  SOMNIO_CONSTANTS,
  SWAP_COOLDOWN_SECONDS,
  PATHS,
  SPEC_GRANTS,
  SpeechPace,
  ability,
  abilityAt,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  abilityCost,
  abilityRefusal,
  effectSecondsFor,
  afterMoonstrike,
  freeAbilityUses,
  abilityRank,
  abilitiesTaught,
  activeBuild,
  angularDistance,
  addItem,
  attackRefusal,
  bagHasRoom,
  baseItem,
  barMessage,
  mayPlace,
  moonlitEdgeMends,
  buyBackOf,
  chestOf,
  commonItem,
  bountyIdOf,
  bountyKeeper,
  bountyOf,
  canStand,
  countingSetBonuses,
  designOf,
  distance,
  doorContains,
  doorOpenAt,
  droppableCoins,
  droppableItem,
  effect,
  engageAction,
  entryAt,
  equipItem,
  experienceBetween,
  footingAfterBlow,
  FRESH_FOOTING,
  gearRefusal,
  floorSitTurns,
  handAllows,
  heading,
  headingFromVector,
  heldQuest,
  facingToward,
  inventoryOf,
  isAbilityId,
  isBaseItemId,
  isBountyId,
  isEffectId,
  isEliteTraitId,
  isNamedEliteId,
  isLegalMove,
  isMonsterKindId,
  isQuestId,
  isTalentId,
  itemCondition,
  knownItem,
  looksAround,
  MASTER_NAMES,
  mayTake,
  pointsLeft,
  pointsSpent,
  pointsSpentInBuild,
  progressionOf,
  moveItem,
  NO_INVENTORY,
  NO_QUESTS,
  NO_SEEN_GROUND,
  markerFor,
  moveBreaksChannel,
  moveRefusal,
  leadsAsked,
  metersFrom,
  monsterKindIdNamed,
  objectiveLines,
  outsideMargins,
  pointAhead,
  pointTarget,
  laidArea,
  telegraph as telegraphOf,
  poolShare,
  conditionMidpoint,
  pushLanding,
  putInChest,
  quest,
  questComplete,
  raiseReach,
  reachDistance,
  reachedFrom,
  questsOf,
  reposed,
  sameSeat,
  samePlacement,
  slidesTo,
  seatExit,
  seatOf,
  sellableItem,
  specRefusal,
  speechReadSeconds,
  stowedFor,
  straightLegClear,
  sureStepped,
  swingFreed,
  takeFromChest,
  trialRole,
  turnInExperience,
  turnInGrant,
  turnedFacing,
  unequipItem,
  WEAR,
  withinPickupReach,
  withinSpeakingDistance,
  withoutItem,
  thingStanding,
  worldToModel,
  itemState,
  masterRole,
} from '@somnio/core';
import type {
  Ability,
  AbilityId,
  AbilityRefusal,
  ActiveQuest,
  AttackRefusal,
  Body,
  Bar,
  Bounty,
  BountyId,
  Build,
  Chest,
  CueId,
  EffectId,
  EngageAction,
  FreeUseFacts,
  Heading,
  Inventory,
  ItemInstance,
  MoveKind,
  MoveRefusal,
  MoveState,
  ObjectiveLine,
  PlacedSeat,
  PlacedThing,
  Point,
  QuestCarrier,
  QuestId,
  QuestLog,
  QuestMarker,
  QuestOrBountyId,
  ResolvedDoor,
  SeatEntry,
  SeenGround,
  SetBonuses,
  SoundRegistry,
  SpaceCollision,
  SwingFooting,
  TalentId,
} from '@somnio/core';
import { canvasWidthMeasurer, wrapSpeech } from '@/scene/speechBubbleText';
import type { SpeechMeasurer } from '@/scene/speechBubbleText';
import { wheelDeltaToZoomDelta } from '@/scene/cameraRig';
import { HEAD_LOOK, POSE_FOOTPRINTS } from '@/scene/animation';
import type { PressTarget } from '@/scene/worldScene';
import { committedNPCNames } from '@/splash/sectors';
import { parseChatInput } from './chatCommand';
import { abilityBody, drivenOff, engageKind } from './clientWorld';
import type { ClientDoor, ClientEntity } from './clientWorld';
import type { EmoteTarget } from './chatLine';
import type { RaiseProgress } from './renderSurface';
import { compassPoint } from './compass';
import { facingWithRoom } from './poseRoom';
import type { ConnectionController, GameplayMessage, SeatMove } from './connectionController';
import { GameplayPredictor, HEADING_AIM_METERS, PATH_FOLLOWING, entityBlockers } from './predictor';
import type { Arrival, EntityBlockers, Walk } from './predictor';
import { RemoteInterpolation } from './remoteInterpolation';
import { PlayerZoom } from './input';

/**
 * The gameplay half of the client: it owns the predictor, the input samplers, and every inbound
 * frame the controller forwards as a `GameplayMessage`.
 *
 * The split is explicit rather than implied. `ConnectionController` handles `hello`, the login and
 * register results, the two session-token frames, and the frames that build the space (`enterSpace`,
 * `sector`, `entity`, `leave`); everything else lands here. Leaving that boundary implicit is how a
 * tag ends up owned by neither half — which the exhaustive switch below and the controller's own
 * `assertNever` guard together make impossible.
 */

const ZERO_ENERGY: Energy = {
  healthCurrent: 0,
  healthMax: 1,
  balanceCurrent: 0,
  balanceMax: 1,
  spiritCurrent: 0,
  spiritMax: 1,
};

/**
 * What the player can act on for a service or a quest: an NPC in view, or a fixture of a held
 * sector, which is never an entity.
 */
export interface ServiceCarrier {
  id: string;
  /** An NPC's name; a fixture goes by its service. */
  name: string | undefined;
  /** Where it stands, a fixture at its placement's center: speaking distance is measured from here. */
  position: Point;
  /** The service its record names. */
  service: Service | undefined;
}

/** The progression of a dreamer at the first level with nothing gathered, no role, no talent, and an empty bar, until the server sends theirs. */
export const NO_PROGRESSION_MESSAGE: ProgressionMessage = { level: 1, experience: 0, talents: [], bar: barMessage(EMPTY_BAR) };

/** A cooldown on the session's clock, as the server last told of it: when it began and when it ends. */
export interface CooldownSpan {
  startedAtMs: number;
  endsAtMs: number;
  /** Whether it is the short wait every ability use starts, rather than an ability's own. */
  global: boolean;
}

/** What an ability's slot on the belt shows. */
export interface AbilitySlotState {
  abilityId: AbilityId;
  /** The ability as the player's build makes it reach (`abilityAt`): Broad Wall's, Carrying Voice's, and Far Light's further reach included. */
  used: Ability;
  /** The rank of the talent that teaches it the player holds, or the first for one their path gives. */
  rank: number;
  /** The Spirit it costs, with the set the player wears. */
  cost: number;
  /** Its cooldown, at the rank the player holds and with the set they wear. */
  cooldownSeconds: number;
  /** How long it channels, the same way, or `undefined` for one that lands at once. */
  channelSeconds: number | undefined;
  /** Why the server would not act on it now, but for its cooldowns; `undefined` when it would. */
  refusal: AbilityRefusal | undefined;
  /** The cooldown it waits on while one runs: the later-ending of its own and the global one. */
  cooldown: CooldownSpan | undefined;
}

/** What a move on the target shows: why the server would not make it now, and for a swap, a push, or a follow when its cooldown ends. */
export interface MoveSpokeState<Refusal = MoveRefusal> {
  refusal: Refusal | undefined;
  /** When the move's own cooldown ends on the session's clock, while it runs. */
  readyAtMs: number | undefined;
}

/**
 * Why the player cannot follow the dreamer targeted now: they lie fallen, they target no other
 * dreamer in view, the one targeted follows them, or the follow cooldown runs.
 */
export type FollowRefusal = 'fallen' | 'target' | 'targetFollows' | 'cooldown';

/** How long each forced move waits before it is made again. */
const MOVE_COOLDOWN_SECONDS: Readonly<Record<ForcedMove, number>> = { swap: SWAP_COOLDOWN_SECONDS, push: PUSH_COOLDOWN_SECONDS };

/** When each forced move's cooldown ends on the session's clock, from the seconds a `cooldowns` frame gives; one left out is ready. */
function movesReadyAt(moves: MoveCooldownsMessage | undefined, nowMs: number): Partial<Record<ForcedMove, number>> {
  return {
    ...(moves?.swapSeconds === undefined ? {} : { swap: nowMs + moves.swapSeconds * 1000 }),
    ...(moves?.pushSeconds === undefined ? {} : { push: nowMs + moves.pushSeconds * 1000 }),
  };
}

/**
 * A channel an entity has under way, as the client keeps it on the session's clock: since when, as
 * far as it knows, and until when. A channel it learned of only under way counts from then.
 */
export interface ClientChannel {
  abilityId: AbilityId;
  startedAtMs: number;
  endsAtMs: number;
}

/**
 * A raise under way on a fallen dreamer, as its last snapshot states it, kept on the session's clock:
 * the Healers holding on whose names it knows, when the snapshot arrived, and when the raise will be
 * done at the pace it states.
 */
export interface ClientRaise extends RaiseProgress {
  healerNames: string[];
  atMs: number;
  endsAtMs: number;
}

/**
 * A quest a dreamer nearby shared with the player, kept on the session's clock: the offer it answers
 * by, who shared it, when it ends unanswered, and the quest, for a bounty with what it is.
 */
export type ClientQuestOffer = { offerId: number; fromName: string; endsAtMs: number } & (
  { questId: QuestId; bounty: undefined } | { questId: BountyId; bounty: Bounty }
);

/**
 * A quest turned in and what it paid, from the frames that answered the turn-in: the experience it
 * gave, the coins gained, and each item given.
 */
export interface QuestTurnedIn {
  held: ActiveQuest;
  experience: number;
  coins: number | undefined;
  items: Extract<LootContentsMessage, { kind: 'item' }>[];
}

/**
 * What the HUD shows over the world about the player's quests. A `quests` frame after the baseline
 * brings a quest taken on, a line of a quest held that came further, a quest held that is now done, or
 * one turned in. A blow brings `freeFacing`.
 */
export type QuestNews =
  /** The first blow on the player, their gaze locked, by a nightmare a quest asks them to lead: how to turn and run. */
  | { kind: 'freeFacing' }
  | { kind: 'accepted'; held: ActiveQuest }
  | { kind: 'progress'; held: ActiveQuest; line: ObjectiveLine }
  | { kind: 'done'; held: ActiveQuest }
  | ({ kind: 'turnedIn' } & QuestTurnedIn);

/**
 * A path taken at the master, for the HUD to show over the world: the path, whether it was taken
 * before (`again`), whose talents and slots come back as they were left, the worn pieces it put in
 * the bag, and an ability of it the bar had no empty place for.
 */
export interface PathTaken {
  spec: Spec;
  again: boolean;
  stowed: readonly ItemInstance[];
  waiting: AbilityId | undefined;
}

/** The player's Shade, while one stands: the share of its health, and whether it has fallen. */
export interface ShadeState {
  health: number;
  fallen: boolean;
}

/** An effect an entity holds, as the client keeps it: when it ends on the session's clock, or never while its holder lasts. */
export interface ClientEffect {
  effectId: EffectId;
  endsAtMs?: number;
}

interface Cooldowns {
  global: CooldownSpan | undefined;
  abilities: Partial<Record<AbilityId, CooldownSpan>>;
}

const NO_COOLDOWNS: Cooldowns = { global: undefined, abilities: {} };

/** The whole seconds left until `endsAtMs`, rounded up, as a countdown shows them; never below 0. */
export function wholeSecondsLeft(endsAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
}

/** The share done and the schedule a `raising` snapshot states, without its Healers. */
function raiseProgress({ progress, seconds, pausedSeconds }: RaisingMessage): RaiseProgress {
  return { progress, seconds, ...(pausedSeconds === undefined ? {} : { pausedSeconds }) };
}

/** How long a press on the ground is held before the player steers toward the pointer rather than walking to where it lands. */
export const HOLD_TO_STEER_MS = 180;
/** How far on the page a press may wander and still be a tap; a press that moves further steers at once. */
export const TAP_SLOP_PX = 12;
/** How long a finger or a pen rests on a part of the HUD before its tip shows, or on a body before it is selected without walking. */
export const FINGER_HOLD_MS = 400;
/** How far a body the player walks toward may move from where the walk heads before the walk is aimed at it again. */
const FOLLOW_REAIM_METERS = 0.5;
/** How far out from a doorway a press on the door walks the player, well inside its trigger, which then asks for the door. */
const DOOR_PRESS_DEPTH = 0.45;
/**
 * How far inside the ends of a clear stretch across a door's trigger a press on the door walks the
 * player, at most to the stretch's middle. A path's last leg comes at its goal from a nearby cell,
 * and one that comes at a slant at a point on a body's margin dips into the margin, so the walk ends
 * short of the point.
 */
const DOOR_PRESS_CLEARANCE = 0.05;
/** Within this distance of the player, a point aimed at gives no heading, so the aim falls back on the player's facing, or on a Tab cycle's own heading. */
const AIM_DEADZONE_METERS = 1.5;
/** How far the aim swings from the heading a Tab cycle was aimed along before the next Tab starts a cycle afresh. */
const CYCLE_REAIM_DEGREES = 20;
/** The turn off the aim that doubles how far Tab and Q count a nightmare from the player, the stretch growing in step with the turn. */
const AIM_TURN_DOUBLING_DEGREES = 60;
/** How long a `pickUp` sent waits for the `lootGone` that answers it. A refused one gets none, so its drop may be asked for again after it. */
const PICKUP_ANSWER_MS = 2000;
/** How far from where the player stands the pickup key gathers their own drops. */
const PICKUP_KEY_REACH_METERS = 10;
/** The pickup key handles a thing a quest asks for within this distance, where no drop in its reach comes first. */
const THING_KEY_REACH_METERS = 3;
/** How far behind the leader a follower walks, along the way the leader last travelled. */
const FOLLOW_GAP_METERS = 1.5;
/** How near the point behind the leader a follower comes before the walk there ends. */
const FOLLOW_ARRIVAL_METERS = 0.3;
/** How near the point behind a standing leader a follower stands still. */
const FOLLOW_STANDS_WITHIN_METERS = 0.5;
/** How long a follower has to come through the door the leader took before the leader counts as lost. */
const FOLLOW_DOOR_MS = 5000;
/** How long a follower who came through a door waits for the leader to be in view there before the leader counts as lost. */
const FOLLOW_REACQUIRE_MS = 3000;

/**
 * Who moves the player. At most one does at a time: a press (held, or the walk it made), the stick,
 * autorun, the pickup queue, or Follow. The player takes it for one at the input boundary, which ends the rest,
 * but a held stick gives way to none (`takeMovement`).
 */
type MovementOwner = 'press' | 'stick' | 'autorun' | 'pickup' | 'follow';

/** A finger's stick, pushed along a heading at the gait its push asks for: under the finger, or locked, walking on by itself after the finger lifted. */
interface Stick {
  heading: Heading;
  gait: Exclude<Gait, 'walk'>;
  state: 'held' | 'locked';
}

/** How a follow ends: by the follower's own input, the leader lost, the leader leaving the game in view, or the follower's fall. */
type FollowEnd = 'own' | 'lost' | 'leftGame' | 'fallen';

/**
 * The dreamer the player follows. Where they stood at the last tick, unknown in a space until they
 * are first seen there, and their last travel direction, taken from their facing until they are seen
 * moving. The door they took while the follower has
 * yet to come through it, and since when the follower waits: for the door, or after it for the leader to be in view.
 */
interface Following {
  leaderId: string;
  leaderName: string;
  lastHeading: Heading;
  lastPosition: Point | undefined;
  viaDoor?: UseDoorMessage;
  awaitSinceMs?: number;
}

/** The order Tab steps through the nightmares in, frozen with the heading it was aimed along, and the one it made the target last. */
interface TargetCycle {
  aim: Heading;
  order: readonly string[];
  picked: string;
}

/**
 * The ids of `bodies`, nearest first by how far each lies from `from`, stretched by how far the way to
 * it turns off `aim`: one `AIM_TURN_DOUBLING_DEGREES` off counts twice as far.
 */
function byAim(from: Point, aim: Heading, bodies: readonly ClientEntity[]): string[] {
  const stretched = (body: ClientEntity): number => {
    const turn = Math.abs(angularDistance(aim, facingToward(from, body.position, aim)));
    return distance(from, body.position) * (1 + turn / AIM_TURN_DOUBLING_DEGREES);
  };
  return bodies
    .map((body) => ({ id: body.id, counted: stretched(body) }))
    .sort((a, b) => a.counted - b.counted)
    .map(({ id }) => id);
}

/**
 * Where a press on a door walks the player from `from`: `DOOR_PRESS_DEPTH` out from the doorway, or
 * else a point that far out across the trigger where they can stand inside it, clear of every other
 * body by the margin a path keeps (`outsideMargins`). A body standing in the middle would otherwise
 * have the path's goal moved out of the trigger, and the walk end in front of the door.
 *
 * Each body near the line across closes the stretch of it within its margin. Each stretch left open
 * offers its point nearest the middle, `DOOR_PRESS_CLEARANCE` inside its ends. The points are tried
 * nearest the middle first, and of two as near, the one nearer the player first. The line ends a
 * walk's arrival tolerance inside the trigger, so a walk that ends at any of the points has stepped
 * in. With no such point it is the middle.
 */
function doorPressPoint(collision: SpaceCollision, door: ResolvedDoor, from: Point, { npcs, bodies }: EntityBlockers): Point {
  const away = distance(door.doorway, door.arrival);
  const out = { x: (door.arrival.x - door.doorway.x) / away, z: (door.arrival.z - door.doorway.z) / away };
  const middle = { x: door.doorway.x + out.x * DOOR_PRESS_DEPTH, z: door.doorway.z + out.z * DOOR_PRESS_DEPTH };
  const across = (meters: number): Point => ({ x: middle.x - out.z * meters, z: middle.z + out.x * meters });
  const doorway = worldToModel(door.transform, door.doorway);
  const arrival = worldToModel(door.transform, door.arrival);
  const acrossX = Math.abs(arrival.x - doorway.x) < Math.abs(arrival.z - doorway.z);
  const edge = (acrossX ? door.trigger.width : door.trigger.depth) / 2 - PATH_FOLLOWING.arrivalMeters;
  const blockers = [...npcs, ...bodies];
  const closed = blockers
    .flatMap((body) => {
      const offset = { x: body.x - middle.x, z: body.z - middle.z };
      const along = offset.x * out.x + offset.z * out.z;
      const reach = BODY_CLEARANCE + body.radius;
      if (Math.abs(along) >= reach) return [];
      const at = offset.z * out.x - offset.x * out.z;
      const half = Math.sqrt(reach ** 2 - along ** 2);
      return [{ low: at - half, high: at + half }];
    })
    .sort((a, b) => a.low - b.low);
  const offsets: number[] = [];
  let low = -edge;
  for (const stretch of [...closed, { low: edge, high: edge }]) {
    const high = Math.min(stretch.low, edge);
    if (high > low) {
      const clearance = Math.min(DOOR_PRESS_CLEARANCE, (high - low) / 2);
      offsets.push(Math.min(Math.max(0, low + clearance), high - clearance));
    }
    low = Math.max(low, stretch.high);
  }
  offsets.sort((a, b) => Math.abs(a) - Math.abs(b) || distance(across(a), from) - distance(across(b), from));
  return offsets.map(across).find((point) => canStand(collision, point, npcs) && outsideMargins(point, blockers)) ?? middle;
}

/** What a finger's or a pen's press still down rests on, other than the ground. */
type HeldOn = Exclude<PressTarget, { kind: 'ground' }>;

/** A drop, a fixture, a seat, or a door, which a press acts on as a mouse's lands on it or a finger's lifts from it. */
type PressedThing = Exclude<HeldOn, { kind: 'entity' }>;

/** A press still down, as `GameplaySession.hold` says. */
interface PressHeld {
  landed: Point | undefined;
  point: Point | undefined;
  startedAtMs: number;
  steering: boolean;
  /**
   * Whether it has resolved and taken over the walk a press made (`takeOverWalk`): a mouse's as it
   * lands, and a finger's as it resolves as a tap or a steer. Until then it has changed nothing.
   */
  tookOver: boolean;
  on?: HeldOn;
}

/** The body a press walks the player toward. */
interface Approach {
  entityId: string;
  /** Where the walk heads now: where the body stood when the walk last aimed at it. */
  destination: Point;
  /** How near the body the walk ends. */
  within: number;
  /** What the press does once the player stands within `actWithin`, at most once. */
  act: (() => void) | undefined;
  actWithin: number;
  /**
   * Whether the player may act on the body from where they stand, besides being in range, which holds
   * the walk's end as well as its act. A walk with it heads into the body rather than round it.
   */
  ready: (() => boolean) | undefined;
}

/** A place the player is on their way to sit on, and the other places of its seat their way to it passes. */
interface PendingSeat {
  ref: SeatRef;
  passes: readonly number[];
}

/**
 * How long a purchase, a sale, and a move to, from, or within the chest wait for an answer. A refused
 * one gets none, so the wait gives way on its own.
 */
const TRADE_ANSWER_TIMEOUT_MS = 1500;
/** How long purchases stay locked after the answer, so a double click buys once. */
const TRADE_SETTLE_MS = 500;
/** How long an ability use waits for the server's `cooldowns` answer. A refused use gets none, so the wait gives way on its own. */
const ABILITY_ANSWER_TIMEOUT_MS = 1000;
/** How long after the player's own Cleave or Moonstrike its blows still arrive, all in the frames right after its `ability`. */
const STRIKE_BLOWS_MS = 100;

/** The share of their Health at which the player reads "Health Low" over themselves, as it falls through it. */
const HEALTH_LOW_SHARE = 0.2;
/** How long a `stand` waits for the posture frame that answers it before a walk held on a pose sends another, so a lost one never strands the walk. */
const STAND_RESEND_MS = 1500;
/** How long the facing a pose was asked at holds while its posture frame has not come. A refused pose gets none, so the hold gives way on its own. */
const POSE_ANSWER_TIMEOUT_MS = 1500;
/** How far past the neck's reach (`HEAD_LOOK`) a sitter looks before their body turns, so a look held at the edge never turns it back and forth. */
const TURN_HYSTERESIS_DEGREES = 15;
/** How long a `turn` counts as the body's while its posture frame has not come. A refused turn gets none, so it gives way on its own. */
const TURN_ANSWER_TIMEOUT_MS = 1500;

export interface GameplaySessionOptions {
  controller: ConnectionController;
  send: (message: SomnioMessage) => void;
  /** Whether the pointer is a finger, which has no cursor to face. */
  coarsePointer?: boolean;
  /**
   * Text measurer for speech-bubble wrapping. Defaults to the canvas measurer, which the wrap
   * must agree with or lines overflow the balloon; injectable so a headless test needs no canvas.
   */
  measureText?: SpeechMeasurer;
  /** The clock remote reports are stamped with; the same timeline `runTick` is driven on. */
  now?: () => number;
  /** The kind of sound each base item makes as it is worn. None unless given. */
  equipSounds?: SoundRegistry['equip'];
}

/** The interface cue each piece of quest news plays, where it plays one. */
const QUEST_NEWS_CUES: Readonly<Record<QuestNews['kind'], CueId | undefined>> = {
  freeFacing: undefined,
  accepted: 'ui-quest-accept',
  progress: undefined,
  done: 'ui-quest-ready',
  turnedIn: 'ui-quest-complete',
};

/**
 * What the player carries with the drop picked up, or `undefined` for an item that does not go into the
 * bag whole. A trophy and coins never enter it. An item of a base this build does not know changes
 * nothing, so the server judges it.
 */
function withDrop(inventory: Inventory, { lootId, contents }: LootMessage): Inventory | undefined {
  if (contents.kind !== 'item' || !isBaseItemId(contents.baseId)) return inventory;
  return addItem(inventory, { id: lootId, ...commonItem(contents.baseId), ...itemState(contents) });
}

/** Where the item lies: its shelf and place in the chest, or the bag, or `undefined` for one in neither. */
function itemPlace({ inventory, chest }: Pick<GameplaySession, 'inventory' | 'chest'>, itemId: string): string | undefined {
  const chested = typeof chest === 'object' ? chest.items.find(({ item }) => item.id === itemId) : undefined;
  if (chested !== undefined) return `${chested.shelf}:${chested.place}`;
  return inventory.bag.some(({ item }) => item.id === itemId) ? 'bag' : undefined;
}

/** The goods a trader shows the player, and the UTC day they are of. */
export interface DayGoods {
  day: number;
  items: readonly ItemInstance[];
}

/** The chest as the session holds it: `'unavailable'` for one the server could not read, `undefined` until it arrives. */
export type ShownChest = Chest | 'unavailable' | undefined;

/** The worn pieces a fall, and giving up after it, wore out, and those they brought down to `WEAR.warnAt` or less. */
export interface GearWorn {
  gone: readonly ItemInstance[];
  low: readonly ItemInstance[];
}

export class GameplaySession {
  readonly predictor: GameplayPredictor;
  readonly zoom = new PlayerZoom();

  energy: Energy = ZERO_ENERGY;
  inventory: Inventory = NO_INVENTORY;
  /** What the shopkeeper holds for the player to buy back, newest first, as the last `inventory` frame said. */
  buyBackItems: readonly ItemInstance[] = [];
  /**
   * The condition of each worn piece, by the item, that the player has been told of. A fall and giving up take off
   * more, told once the player stands again (`tellGearWorn`), so it outlasts the change of space a wake makes. A
   * player who joins fallen starts with what each piece had before that fall (`keepConditions`).
   */
  private conditionsTold: ReadonlyMap<string, number> = new Map();
  /** Whether the space was entered by waking, until its first `inventory` frame says what giving up wore. */
  private wokeHere = false;
  /** What the last `goods` frame of this space showed, and the trader it is from. */
  private shownGoods: ({ carrierId: string } & DayGoods) | undefined;
  /** The account's chest, as the last `chest` frame of this space said. */
  chest: ShownChest;
  /** The player's level, the experience gathered since, their role, their path, their talents, and their bar, as the last `progression` frame said. */
  progression: ProgressionMessage = NO_PROGRESSION_MESSAGE;
  /** The build the last `progression` frame put in use, kept with the frame it was read from. */
  private shownBuild: { progression: ProgressionMessage; build: Build } | undefined;
  /** The set bonuses of what the player wears, kept with the frames they were read from. */
  private shownBonuses: { inventory: Inventory; progression: ProgressionMessage; bonuses: SetBonuses } | undefined;
  /** An ability newly learned that found no empty place on the bar, which waits in the book. */
  private unplaced: AbilityId | undefined;
  /** The paths the player has had in use this session, whose talents and bars come back as they were left. */
  private readonly pathsInUse = new Set<Spec>();
  /** The path asked of the master and the worn pieces that go to the bag with it, until a `progression` puts a path in use. */
  private askedPath: { spec: Spec; stowed: readonly ItemInstance[] } | undefined;
  /** The quests the player holds and turned in, and their bounties of the day, as the last `quests` frame said. */
  quests: QuestLog = NO_QUESTS;
  /** The marker each carrier shows the player, by its id, as the scene was last told: in view or not. */
  questMarkers: ReadonlyMap<string, QuestMarker> = new Map();
  /** The ground the dreamer has explored, as the `seenGround` frames said. Each one puts a new map in place, so what draws it sees a change by identity. */
  seenGround: SeenGround = NO_SEEN_GROUND;
  /** The carrier whose service panel is open. It does not close the input gate: the player walks away from it. */
  servicePanel: ServiceCarrier | undefined;
  /** The entity the player acts on, as the server was last told. */
  target: string | undefined;
  /**
   * Whether the player has freed their facing. Freed, it follows the cursor on a mouse and the walk on
   * a finger. Held, the default, it turns to the target, else the way the player walks, and keeps its
   * last heading while they stand. The lock's button and its key free it or hold it again. A left press
   * on a body slot 1 can act on, a strike that targets the player, and the queue taking up its next
   * nightmare hold it. It lasts through doors.
   */
  facingFree = false;
  /**
   * The nightmares lined up behind the target, in the order they are taken up as it is lost. It never
   * stands without a target: losing the target takes up the first, or clears it where the player cannot act.
   */
  queue: readonly string[] = [];
  /** The Tab cycle under way, while the target is still the one it made. */
  private targetCycle: TargetCycle | undefined;
  /** Whether Walk is on: the player walks rather than runs. An effect that slows them, or a body they drag, holds them slower whatever it says. */
  walking = false;
  /**
   * Whether slot 1 is on, as the server keeps it. The server sends nothing when it switches slot 1
   * off, so the client applies the same rule: on at a new target it can act on, off at any other, at
   * the target lost, at a fall, and at a new space.
   */
  engaged = false;
  /**
   * Whether a nightmare fights the player, as the last `fight` frame said: while one does, no talent is spent, no tree reset, no path
   * taken, and no bar set. Every space is entered out of a fight.
   */
  inFight = false;

  /**
   * What has arrived since `enterSpace`. The first frame of each kind in a space states what is, so
   * it announces nothing; every later one is compared with the one before.
   */
  private seen = { energy: false, inventory: false, progression: false, quests: false, cooldowns: false };
  /** When the player's own last ability that strikes with the swing arrived, whose blows give no Balance back. */
  private ownStrikeAtMs = Number.NEGATIVE_INFINITY;
  /** A quest turned in whose news waits for the `inventory` frame of what it paid. */
  private turningIn: Omit<QuestTurnedIn, 'coins' | 'items'> | undefined;
  /** The fallen dreamers whose raise this player was last told they hold on to. */
  private readonly heldRaises = new Set<string>();
  /**
   * The quest last shared with the player. Their answer, a fall, a new space, and the end of its bounty's
   * day clear it, and `questOffer` gives it only until its seconds run out.
   */
  private offer: ClientQuestOffer | undefined;
  /** The thing the player handles, from its beginning until it is done or broken off. */
  private handling: PlacedThing | undefined;
  /** Whether the player was told how to turn and run from a nightmare they lead (`tellFreeFacing`). */
  private freeFacingTold = false;
  /**
   * The quest shared with the player that they last took, and who shared it, until a `quests` frame
   * adds it, one arrives after its seconds to answer ran out, or a new space.
   */
  private takenOffer: Pick<ClientQuestOffer, 'questId' | 'fromName' | 'endsAtMs'> | undefined;
  /** Set from sending `wake` until the `enterSpace` that answers it, or until the player stands again because a raise came first. */
  private waking = false;
  /**
   * A press still down: where on the ground it landed, where on the ground it points now, when it
   * began, and whether it steers. It points nowhere from a new space's `enterSpace` until the
   * player stands there. A finger's or a pen's press on anything but the ground names it instead of
   * where it landed until it lifts, rests long enough to select a body, or slides into a steer.
   */
  private hold: PressHeld | undefined;
  /** The stick while it walks the player. A held one outlasts a leap, a door, and a fall, and a locked one only a leap. */
  private stick: Stick | undefined;
  private approach: Approach | undefined;
  /** The nightmare the queue took up during a leap, to be walked up to once the leap lands, until the player takes their movement. */
  private takenUpInLeap: string | undefined;
  /** Whether the press ring lies at the destination of the walk a press let go of, until that walk ends. */
  private destinationMarked = false;
  /**
   * The place a `takeSeat` was sent for, with the other places of its seat the entry it was sent from
   * passes, until the next posture frame that seats anyone on it, the player's own included, a new
   * press, or a new space.
   */
  private seatInFlight: PendingSeat | undefined;
  /** The entry of their place the seated player counts as having come from, as their own posture names it, which their exit is found from. */
  private seatEntry: Point | undefined;
  /** When `stand` was last sent, until the player's own posture next holds no pose. */
  private standSentAtMs: number | undefined;
  /** The heading the player's facing holds, whatever the cursor or the target, while the emote wheel is open. */
  private heldFacing: Heading | undefined;
  /** The facing a pose was last asked at, and when, until the player's own posture next changes. */
  private poseAsked: { facing: Heading; atMs: number } | undefined;
  /** The turn last asked of a sitter's body, and when, until the player's own posture shows it or starts a new pose or seat. */
  private turnAsked: { quarters: number; atMs: number } | undefined;
  private slowedUntilMs = 0;
  /** The player's swings in a row that landed, as the server counts them for Heavy Moon (`freeAbilityUses`). */
  private landedInRow = 0;
  /** The Moonstrikes the player used in this space, from their own `ability` frames, which a set's `freeMoonstrikeEvery` counts. */
  private moonstrikes = 0;
  /** What the player's own last blows leave for their next swing, as the server holds it (`footingAfterBlow`). */
  private footing: SwingFooting = FRESH_FOOTING;
  /** The nightmares the player loosed a Dream-Bolt at in this space, from their own `ability` frames, which a set's `firstBoltFree` reads. */
  private readonly boltedAt = new Set<string>();
  /** When each Creeping Dark the player cast in this space runs out, by the nightmare it holds, which a set's `secondDarkFree` reads. */
  private readonly darkEndsAtMs = new Map<string, number>();
  /** When the lock on purchases gives way, or 0 once the tick has redrawn them free. */
  private tradeLockedUntilMs = 0;
  /** Each item a sale or a move to, from, or within the chest was sent for, with where it lay then (`itemPlace`), until an answer moves it from there or `untilMs`. */
  private readonly itemsAsked = new Map<string, { from: string | undefined; untilMs: number }>();

  private readonly controller: ConnectionController;
  private readonly send: (message: SomnioMessage) => void;
  private readonly measureText: SpeechMeasurer;
  private readonly now: () => number;
  private readonly interpolation = new RemoteInterpolation();
  private readonly coarsePointer: boolean;
  private readonly equipSounds: SoundRegistry['equip'];
  /** What `faceCursorAt` was last given. */
  private cursorFacing: Point | undefined;
  /** The health share last sent of the target. */
  private targetHealth: number | undefined;
  /** The share of its health the server last sent of the player's own summon, which it sends whomever they target. */
  private summonVitals: { entityId: string; health: number } | undefined;
  /** The share of its health of each other dreamer near the player, by id, as the last `nearbyVitals` frame said. */
  nearbyHealth: ReadonlyMap<string, number> = new Map();
  /** The effects the server last sent of each entity in view, the player included. */
  private readonly heldEffects = new Map<string, ClientEffect[]>();
  /**
   * The cooldowns of the belt's abilities, from the server's last `cooldowns` frame. A new space
   * starts with none until the snapshot the join sends arrives.
   */
  private cooldowns: Cooldowns = NO_COOLDOWNS;
  /** When each forced move's cooldown ends, from the server's last `cooldowns` frame and the player's own moves since. */
  private moveReadyAt: Partial<Record<ForcedMove, number>> = {};
  /** Until when no ability is used again, from a use until the `cooldowns` frame that answers it, or 0 with none awaited. */
  private awaitingUseUntilMs = 0;
  /** Until when a use of a leap waits for the player's own `ability` frame that starts it, or 0 with none awaited. */
  private awaitingLeapUntilMs = 0;
  /** Until when a use of a channeled ability waits for its answer, or 0 with none awaited. */
  private awaitingChannelUntilMs = 0;
  /** The pace the client holds the player's lines to, within the server's speech budget. */
  private readonly speechPace: SpeechPace;
  /**
   * Whether the walk under way waits for the player's own channel, from its use until it lands or
   * breaks, or until its answer is overdue. A new press lets it go.
   */
  private walkWaitsForChannel = false;
  /** Each ability slot's refusal and whether a cooldown runs, as the tick last saw them, so the tick runs the state hook again only when one changes. */
  private shownAbilitySlots = JSON.stringify(EMPTY_BAR.map(() => null));
  /** The channels under way that the server has shown, by their user, until each lands or breaks. */
  private readonly channels = new Map<string, ClientChannel>();
  /** The raises under way in view, by the fallen dreamer, from each `raising` snapshot until it ends or they leave view. */
  private readonly raises = new Map<string, ClientRaise>();
  /**
   * Who holds each fallen dreamer held on a rope, by the held dreamer, from the `held` frames until it
   * lets go, a new space, or neither end is in view, since the server tells of a hold to whoever sees
   * either end.
   */
  private readonly heldBy = new Map<string, string>();
  /** Where each fallen dreamer in the space lies, as the server last said; none for a player who does not sense the fallen. */
  sensed: readonly SensedBearingMessage[] = [];
  /**
   * The telegraphs told of in this space, by id, each with when it strikes. One goes with its caster
   * leaving view, and one that struck as the next arrives; `telegraphsUnderWay` reads only those still running.
   */
  private readonly telegraphs = new Map<string, TelegraphMessage & { endsAtMs: number }>();
  /** Where the player last stood in the mind of a nightmare they target, as the server last said it. */
  private threat: ThreatMessage | undefined;
  /** The nightmares after the player, by id, in view or not, as the last `hunters` frame said. */
  hunters: ReadonlySet<string> = new Set();
  /** The drops lying on the ground for the player, or for anyone, by id, from each `loot` frame until its `lootGone` or a new space. */
  readonly loot = new Map<string, LootMessage>();
  /** The player's own drops the pickup key reserved, in the order they are walked to and picked up. */
  private pickupQueue: readonly string[] = [];
  /** The drop the pickup queue's walk was last sent to, and where that walk heads, which tells it from any other. */
  private pickupWalk: { lootId: string; destination: Point } | undefined;
  /** The pickup queue as its marks on the ground last showed it, and whether the press ring stood under its head. */
  private pickupMarks: { queue: readonly string[]; headMarked: boolean } | undefined;
  /** Each drop a `pickUp` was sent for, with when, until its `lootGone` or `PICKUP_ANSWER_MS` pass. */
  private readonly pickupsAsked = new Map<string, number>();
  /** The drop a `pickUp` was last sent for. */
  private lastPickupAsked: string | undefined;
  /** The dreamer the player follows. It lasts through doors, so a new space leaves it. */
  private following: Following | undefined;
  /** Where the walk Follow made heads, the point behind the leader or the leader's door, which tells that walk from any other. */
  private followAim: Point | undefined;
  /** When a follow may be started again on the session's clock, from the last start or the cooldown a join gives. */
  private followReadyAt = 0;
  /** The names of the dreamers who follow the player, from the `followed` frames. */
  private readonly followers = new Set<string>();

  constructor(options: GameplaySessionOptions) {
    this.controller = options.controller;
    this.send = options.send;
    this.coarsePointer = options.coarsePointer ?? false;
    this.equipSounds = options.equipSounds ?? {};
    this.measureText = options.measureText ?? canvasWidthMeasurer();
    this.now = options.now ?? (() => performance.now());
    this.speechPace = new SpeechPace(this.now());
    this.predictor = new GameplayPredictor({
      session: this.controller,
      renderSurface: this.controller.renderSurface,
      interpolation: this.interpolation,
      send: this.send,
      lookAt: (travelling) => this.lookAt(travelling),
      gait: () => this.gaitAsked,
      effects: () => this.ownEffects,
      fallen: () => this.fallen,
      slowed: (nowMs) => nowMs < this.slowedUntilMs,
      heldStill: () => this.walkWaitsForChannel || this.posedOrDrawnPosed || this.drawnMoving,
      dragging: () => this.holding,
      sureStepped: () => sureStepped(this.build.talents),
    });

    this.controller.onGameplayMessage = (message) => this.dispatch(message);
    // Chat focus lets go of a held press here, so a stale hold cannot resume when focus returns.
    this.controller.onGateClosed = () => this.letGo();
    this.controller.onSpaceEntered = (placementRevision) => {
      this.resetSpaceState();
      this.predictor.adoptPlacement(placementRevision);
      // A drop, a fixture, a seat, or a door held belongs to the space left, so that press is dropped. A
      // press held through a door that has taken over steers on in the space it leads to. A finger's
      // still to resolve stays so, as a press on the ground there, and resolves as any does, so a pinch it
      // begins leaves Follow and the rest as they are. What either pointed at belongs to the space left,
      // so it waits for the ground under the pointer there.
      const hold = this.hold;
      if (hold?.on !== undefined && hold.on.kind !== 'entity') this.hold = undefined;
      else if (hold !== undefined) {
        hold.point = undefined;
        if (hold.tookOver) this.steerHold(hold);
        else {
          delete hold.on;
          hold.landed = undefined;
        }
      }
      this.cursorFacing = undefined;
      // The leader is looked for afresh in the space entered, and the wait for them to come into view starts now.
      this.followAim = undefined;
      if (this.following !== undefined) {
        this.following.lastPosition = undefined;
        delete this.following.viaDoor;
        this.following.awaitSinceMs = this.now();
      }
      if (this.waking) this.controller.appendChat({ kind: 'wokeWeakened' });
      this.wokeHere = this.waking;
      this.waking = false;
    };
    this.controller.onEntityReset = (entityId) => {
      this.interpolation.delete(entityId);
      // The server lets go of a target leaving view as it leaves, so it is let go here on the same frame,
      // not on the next tick, by which time it may be back in view though no longer targeted there.
      // A nightmare driven off lies a while before it leaves, nothing to act on, so it is let go as it falls.
      // A queued one goes from the queue the same way, and the first left is taken up in the same call.
      const entity = this.controller.entities.get(entityId);
      const gone = entity === undefined || drivenOff(entity);
      if (gone) this.dequeue(entityId);
      if (entityId === this.target && gone) {
        this.select(undefined);
        this.advanceQueue();
      }
      // A fallen dreamer who leaves takes their raise along without a `raising` frame, so the player holds it no more.
      this.heldRaises.delete(entityId);
      if (!this.controller.entities.has(entityId)) {
        this.channels.delete(entityId);
        this.raises.delete(entityId);
        this.heldEffects.delete(entityId);
        for (const [id, telegraph] of this.telegraphs) if (telegraph.casterId === entityId) this.telegraphs.delete(id);
        this.forgetHoldsOutOfView();
      }
      // An NPC's marker is judged from its entity frame as it comes into view, before the scene places it,
      // and dropped as a marked carrier leaves.
      if (this.controller.entities.get(entityId)?.kind === 'npc' || this.questMarkers.has(entityId)) this.showQuestMarkers();
      // The player's own entity carries their condition, which is what the fallen notice follows.
      if (entityId === this.controller.selfId) this.onStateChanged?.();
    };
    this.controller.onSelfConditionChanged = (condition) => this.handleOwnCondition(condition);
    // The player's Shade falls before it leaves, which a dismissal never does.
    this.controller.onConditionChanged = (entityId, condition) => {
      if (condition !== 'fallen') return;
      if (entityId === this.ownSummon()?.id) this.controller.appendChat({ kind: 'shadeFell', seconds: PATHS.shade.callAgainSeconds });
      // Its bar empties now, not with its next `vitals` or `nearbyVitals`.
      if (entityId === this.target || this.nearbyHealth.has(entityId)) this.onStateChanged?.();
    };
    this.controller.onPeerLeft = (leave) => this.leaderLeft(leave);
    this.controller.onPostureChanged = (entityId, previous, next, seatMove) => this.handlePostureChanged(entityId, previous, next, seatMove);
    this.controller.onSectorArrived = () => {
      this.showQuestMarkers();
      this.showThings();
    };
    this.controller.onTeardown = () => {
      this.letGo();
      this.stick = undefined;
      this.resetSpaceState();
      // The server tells the leader as the connection ends or as it takes `leaveGame`, so nothing is sent.
      this.following = undefined;
      this.followReadyAt = 0;
      this.followers.clear();
      this.walking = false;
      this.facingFree = false;
      this.energy = ZERO_ENERGY;
      this.inventory = NO_INVENTORY;
      this.conditionsTold = new Map();
      this.wokeHere = false;
      this.buyBackItems = [];
      this.progression = NO_PROGRESSION_MESSAGE;
      this.pathsInUse.clear();
      this.unplaced = undefined;
      this.askedPath = undefined;
      this.quests = NO_QUESTS;
      this.questMarkers = new Map();
      this.controller.renderSurface.showQuestMarkers(this.questMarkers);
      this.seenGround = NO_SEEN_GROUND;
      this.waking = false;
    };
  }

  /** Whether the player lies fallen. Their own entity's condition says so, never a health of zero in an `energy` frame. */
  get fallen(): boolean {
    const selfId = this.controller.selfId;
    return selfId !== undefined && this.controller.entities.get(selfId)?.condition === 'fallen';
  }

  /** Everything that belongs to the space being left, a pending door included. */
  private resetSpaceState(): void {
    this.predictor.reset();
    this.predictor.stop();
    if (this.stick?.state === 'locked') this.stick = undefined;
    this.liftDestinationMarker();
    this.predictor.releaseDoor(true);
    this.interpolation.clear();
    this.seen = { energy: false, inventory: false, progression: false, quests: false, cooldowns: false };
    this.inFight = false;
    this.turningIn = undefined;
    this.servicePanel = undefined;
    this.heldRaises.clear();
    this.handling = undefined;
    this.offer = undefined;
    this.takenOffer = undefined;
    this.slowedUntilMs = 0;
    this.landedInRow = 0;
    this.moonstrikes = 0;
    this.footing = FRESH_FOOTING;
    this.boltedAt.clear();
    this.darkEndsAtMs.clear();
    this.tradeLockedUntilMs = 0;
    this.itemsAsked.clear();
    this.shownGoods = undefined;
    this.chest = undefined;
    // The server holds the target per space, so a new space starts with nothing targeted there either.
    this.target = undefined;
    this.takenUpInLeap = undefined;
    this.clearQueue();
    this.engaged = false;
    this.targetHealth = undefined;
    this.nearbyHealth = new Map();
    // The join sends again the effects and cooldowns carried through a door or a wake.
    this.heldEffects.clear();
    this.channels.clear();
    this.raises.clear();
    this.sensed = [];
    this.telegraphs.clear();
    this.threat = undefined;
    this.hunters = new Set();
    // A join sends again the dreamer's own drops lying in the space they enter and what lies for anyone in view.
    this.loot.clear();
    this.clearPickupQueue();
    this.pickupsAsked.clear();
    this.cooldowns = NO_COOLDOWNS;
    this.moveReadyAt = {};
    this.heldBy.clear();
    this.awaitingUseUntilMs = 0;
    this.awaitingChannelUntilMs = 0;
    this.awaitingLeapUntilMs = 0;
    this.walkWaitsForChannel = false;
    this.seatInFlight = undefined;
    this.seatEntry = undefined;
    this.standSentAtMs = undefined;
    this.heldFacing = undefined;
    this.poseAsked = undefined;
    this.turnAsked = undefined;
    this.markTarget();
  }

  /** The per-tick body, run on each frame and, in a hidden tab, by its timer. Injected timestamp, so a test drives it directly. */
  runTick(timestampMs: number): void {
    const hold = this.hold;
    // A finger's press resolves here once it has rested long enough, and so takes over the player's movement then.
    if (hold?.on?.kind === 'entity') {
      if (timestampMs - hold.startedAtMs >= FINGER_HOLD_MS) {
        this.takeMovementToAct();
        this.selectHeldEntity(hold.on.entityId);
      }
    } else if (hold !== undefined && hold.on === undefined && !hold.steering && timestampMs - hold.startedAtMs >= HOLD_TO_STEER_MS) {
      this.steerHold(hold);
    }
    if (this.hold?.steering === true && this.hold.point !== undefined) this.predictor.steerToward(this.hold.point);
    this.steerByStick();
    if (this.walkWaitsForChannel && !this.channelUnderWay) this.walkWaitsForChannel = false;
    const walkedOwn = this.walkingOwnApproach;
    const leapt = this.leaping;
    this.predictor.runTick(timestampMs);
    this.followLockedStick(leapt);
    if (this.takenUpInLeap !== undefined) this.walkToTakenUp(this.takenUpInLeap);
    this.followApproach(walkedOwn);
    this.followPickupWalk();
    this.followLeader();
    this.turnToLook();
    this.standToWalk();
    // However the walk a press let go of ends, its ring goes with it.
    if (this.predictor.walk === undefined) this.liftDestinationMarker();
    this.closeServicePanelBeyondSpeakingDistance();
    if (this.engaged && !this.engageable) this.stopEngaging();
    // A quest taken on or a change of hand can stop slot 1 attacking a queued nightmare with no entity frame to say so.
    if (this.queue.length > 0) this.pruneQueue();
    if (this.tradeLockedUntilMs !== 0 && !this.tradeLocked()) {
      this.tradeLockedUntilMs = 0;
      this.onStateChanged?.();
    }
    // An ability comes in range or out of it as bodies move, and leaves its cooldown with time.
    const abilitySlots = JSON.stringify(this.abilitySlots().map((slot) => (slot === undefined ? null : [slot.refusal ?? null, slot.cooldown !== undefined])));
    if (abilitySlots !== this.shownAbilitySlots) {
      this.shownAbilitySlots = abilitySlots;
      this.onStateChanged?.();
    }
    this.showPickupMarks();
  }

  private get self(): ClientEntity | undefined {
    const selfId = this.controller.selfId;
    return selfId === undefined ? undefined : this.controller.entities.get(selfId);
  }

  /**
   * Whether a click acts on the world: attached, no overlay up, and the player standing in the
   * space. Until they stand in a space just entered, the camera still frames the one left.
   */
  private get acting(): boolean {
    return this.controller.connectionState === 'attached' && this.controller.presentedOverlay === undefined && this.self !== undefined && !this.fallen;
  }

  /** Whether the player stands still of their own accord. */
  private get standingStill(): boolean {
    return this.predictor.walk === undefined && this.hold === undefined && this.stick === undefined && this.approach === undefined;
  }

  /**
   * A left press on an entity's body makes it the target. On an NPC it walks the player up beside it,
   * and asks it to go on as they come within speaking distance, which opens what it offers. On a body
   * slot 1 can act on, it holds the facing on it, switches slot 1 on, and walks the player up beside it,
   * into touch, or for a raise as near as the player's Moonstone reaches to raise them (`raiseReach`).
   * On another dreamer slot 1 cannot act on, it walks the player up beside them all the same. Any
   * other body it only selects. A press on another body than the target clears the queue. While the
   * stick walks the player, no press walks them up.
   */
  pressEntity(entityId: string): void {
    const entity = this.controller.entities.get(entityId);
    if (this.self === undefined || entity === undefined || !this.acting) return;
    this.seatInFlight = undefined;
    if (this.target !== undefined && entityId !== this.target) this.clearQueue();
    this.select(entityId);
    if (entity.kind === 'npc') {
      this.approachEntity(entityId, reachDistance(entity.radius), () => this.interact(entityId), SOMNIO_CONSTANTS.speakingDistance);
      return;
    }
    if (!this.engageable) {
      if (entity.kind === 'peer') this.approachEntity(entityId, reachDistance(entity.radius));
      return;
    }
    this.engageBody(entityId);
    this.approachEntity(
      entityId,
      entity.condition === 'fallen' && this.engageAction() === 'mend' ? raiseReach(this.build.talents) : reachDistance(entity.radius),
    );
  }

  /**
   * Makes a body the target with the facing held on it, and switches slot 1 on where it can act
   * there. The facing is held first, so the target is marked with it whichever path repaints.
   */
  private engageBody(entityId: string): void {
    this.facingFree = false;
    this.select(entityId);
    if (!this.engaged && this.engageable) {
      this.toggleEngage();
      return;
    }
    this.markTarget();
    this.onStateChanged?.();
  }

  /**
   * A Shift press on a nightmare, or a finger's tap on one (`tapQueues`): it lines it up behind the
   * target, or takes it out of the queue when it is lined up already. On the target it does nothing,
   * and with no target it presses it.
   */
  queueEntity(entityId: string): void {
    if (!this.acting) return;
    if (this.target === undefined) {
      this.pressEntity(entityId);
      return;
    }
    if (entityId === this.target) return;
    if (!this.dequeue(entityId)) {
      if (!this.queueable(entityId)) return;
      this.setQueue([...this.queue, entityId]);
    }
    this.onStateChanged?.();
  }

  /** Whether a finger's or a pen's tap on a body lines it up as a Shift press does: a nightmare other than the target, while slot 1 fights that one. */
  private tapQueues(entityId: string): boolean {
    return this.attacking && entityId !== this.target && this.controller.entities.get(entityId)?.kind === 'monster';
  }

  /** Whether a body can be lined up: a nightmare in view, not driven off, that slot 1 can attack. */
  private queueable(entityId: string): boolean {
    const entity = this.controller.entities.get(entityId);
    return (
      entity?.kind === 'monster' &&
      !drivenOff(entity) &&
      engageAction('nightmare', this.progression.role, this.inventory.equipped, this.quests.active) === 'attack'
    );
  }

  /**
   * The target was lost: the first nightmare still queued is taken up as a left press takes it, and
   * walked up to (`walkToTakenUp`). Where the player cannot act, or is taking a door, the queue is
   * cleared instead.
   */
  private advanceQueue(): void {
    if (this.queue.length === 0) return;
    if (!this.acting || this.predictor.doorPending) {
      this.clearQueue();
      return;
    }
    this.pruneQueue();
    const next = this.queue[0];
    if (next === undefined) return;
    this.engageBody(next);
    this.walkToTakenUp(next);
  }

  /**
   * Walks the player up to the nightmare the queue took up, while it is still the target, unless
   * something else moves them (`drivenElsewhere`). A leap under way runs on (`walkUnasked`), and the
   * walk starts on the first tick after it lands.
   */
  private walkToTakenUp(next: string): void {
    this.takenUpInLeap = undefined;
    const body = this.controller.entities.get(next);
    if (body === undefined || next !== this.target || !this.acting || this.drivenElsewhere) return;
    if (!this.walkUnasked(() => this.approachEntity(next, reachDistance(body.radius)))) {
      this.takenUpInLeap = next;
      return;
    }
    // No press asked for this walk, so the player's own channel under way keeps it waiting until it lands or breaks.
    this.walkWaitsForChannel = this.channelUnderWay;
  }

  private pruneQueue(): void {
    const queued = this.queue.filter((id) => this.queueable(id));
    if (queued.length === this.queue.length) return;
    this.setQueue(queued);
  }

  /** Takes a body out of the queue, and says whether it was there. */
  private dequeue(entityId: string): boolean {
    if (!this.queue.includes(entityId)) return false;
    this.setQueue(this.queue.filter((id) => id !== entityId));
    return true;
  }

  private clearQueue(): void {
    if (this.queue.length === 0) return;
    this.setQueue([]);
  }

  /** Every change to the queue goes through here, so its marks on the ground follow it. */
  private setQueue(queue: readonly string[]): void {
    this.queue = queue;
    this.controller.renderSurface.showQueue(queue);
  }

  /**
   * A nightmare's blow at a player who stands still, can act, has nothing targeted, and is not taking
   * a door: the nightmare becomes the target, the facing held on it, and slot 1 switches on where it
   * can act on it. The leader a follower targets counts as nothing targeted (`ownTarget`).
   */
  private answerStrike(attackerId: string, targetId: string): void {
    if (targetId !== this.controller.selfId || this.ownTarget !== undefined || !this.acting || !this.standingStill || this.predictor.doorPending) return;
    const attacker = this.controller.entities.get(attackerId);
    if (attacker?.kind !== 'monster' || drivenOff(attacker)) return;
    this.engageBody(attackerId);
  }

  /**
   * A finger's or a pen's press on an entity's body. Lifted within `FINGER_HOLD_MS`, it presses the
   * body as a left press does, or lines it up as a Shift press does (`tapQueues`). Resting that long,
   * it only selects the body. Sliding past `TAP_SLOP_PX` first, it steers as a press on the ground does.
   */
  holdEntity(entityId: string, timestampMs: number): void {
    if (!this.acting || !this.controller.entities.has(entityId)) return;
    this.hold = { landed: undefined, point: undefined, startedAtMs: timestampMs, steering: false, tookOver: false, on: { kind: 'entity', entityId } };
  }

  /**
   * A finger's or a pen's press on a drop, a fixture, a seat, or a door. It presses what it landed on
   * as it lifts, however long it rested, and walks nowhere until then. Sliding past `TAP_SLOP_PX`
   * first, it steers as a press on the ground does.
   */
  holdPress(on: PressedThing, timestampMs: number): void {
    if (!this.acting) return;
    this.hold = { landed: undefined, point: undefined, startedAtMs: timestampMs, steering: false, tookOver: false, on };
  }

  /**
   * Acts on what was pressed: a drop, a fixture, a thing, a seat, or a door, as a mouse's press lands on it
   * or a finger's lifts from it, or a sight, which only a finger presses, to read it.
   */
  pressOn(on: PressedThing): void {
    switch (on.kind) {
      case 'loot':
        this.pressLoot(on.lootId);
        return;
      case 'fixture':
        this.pressFixture(on.carrierId);
        return;
      case 'thing':
        this.pressThing(on.thingId);
        return;
      case 'sight':
        this.onSightTapped?.(on.sightId);
        return;
      case 'seat':
        if (on.sightId !== undefined) this.onSightTapped?.(on.sightId);
        this.pressSeat(on.seat);
        return;
      case 'door':
        this.pressDoor(on.sector, on.doorId);
        return;
    }
  }

  /** A finger rested on a body long enough: it becomes the target, and the press then presses nothing. */
  private selectHeldEntity(entityId: string): void {
    this.hold = undefined;
    this.selectEntity(entityId);
  }

  /** Makes an entity in view the target, without walking: a mouse's right press on its body, a finger or a pen resting on it, or a press on its frame among the dreamers near the player. */
  selectEntity(entityId: string): void {
    if (!this.acting || !this.controller.entities.has(entityId)) return;
    this.seatInFlight = undefined;
    this.select(entityId);
  }

  /**
   * Tab, or with `step` -1 Shift+Tab: takes the next nightmare on screen (`takeWithoutWalking`). Every
   * nightmare in view and not driven off counts, and one slot 1 cannot attack is only selected.
   *
   * A fresh cycle orders them as `byAim` does along the way to `aim`. It takes the first, or the last
   * for -1, and the one after it where that is already the target, so a press always moves the target
   * while there is another. That order holds, so each
   * further press steps on from the target, those gone dropped and those come appended. A cycle starts
   * afresh once the aim swings more than `CYCLE_REAIM_DEGREES` from its own, or once anything else
   * changes the target. With no aim, or one within `AIM_DEADZONE_METERS` of the player, a cycle under
   * way keeps its heading, so the facing turning to its pick never starts it afresh, and a new one aims
   * ahead of the player's facing.
   */
  cycleTarget(step: 1 | -1, aim: Point | undefined, onScreen: (entityId: string) => boolean): void {
    const self = this.self;
    if (self === undefined || !this.acting) return;
    const candidates = this.nightmaresOnScreen(onScreen);
    if (candidates.length === 0) return;
    const heading = this.aimHeading(self, aim);
    const cycle = this.targetCycle;
    if (cycle === undefined || cycle.picked !== this.target || (heading !== undefined && Math.abs(angularDistance(cycle.aim, heading)) > CYCLE_REAIM_DEGREES)) {
      const along = heading ?? self.facing;
      const order = byAim(self.position, along, candidates);
      const first = step === 1 ? 0 : order.length - 1;
      const picked = order[first] === this.target && order.length > 1 ? order[first + step]! : order[first]!;
      this.targetCycle = { aim: along, order, picked };
    } else {
      const ids = candidates.map(({ id }) => id);
      const kept = cycle.order.filter((id) => id === cycle.picked || ids.includes(id));
      const come = candidates.filter(({ id }) => !kept.includes(id));
      const stepped = [...kept, ...byAim(self.position, cycle.aim, come)];
      const next = stepped[(stepped.indexOf(cycle.picked) + step + stepped.length) % stepped.length]!;
      this.targetCycle = { aim: cycle.aim, order: stepped.filter((id) => ids.includes(id)), picked: next };
    }
    this.takeWithoutWalking(this.targetCycle.picked);
  }

  /**
   * Q: lines up behind the target, as a Shift press on it does, the first nightmare on screen that slot
   * 1 can attack and that is neither the target nor queued, in the order a fresh Tab cycle takes them.
   * With no target of the player's own (`ownTarget`), it makes that nightmare the target as Tab does,
   * without walking.
   */
  chainTarget(aim: Point | undefined, onScreen: (entityId: string) => boolean): void {
    const self = this.self;
    if (self === undefined || !this.acting) return;
    const next = byAim(self.position, this.aimHeading(self, aim) ?? self.facing, this.nightmaresOnScreen(onScreen)).find(
      (id) => id !== this.target && !this.queue.includes(id) && this.queueable(id),
    );
    if (next === undefined) return;
    if (this.ownTarget === undefined) this.takeWithoutWalking(next);
    else this.queueEntity(next);
  }

  /**
   * Makes a body the target without walking, keeping the queue: its facing held and slot 1 on where
   * slot 1 can act on it, else only selected. Slot 1 is judged once it is the target.
   */
  private takeWithoutWalking(entityId: string): void {
    this.selectEntity(entityId);
    if (this.engageable) this.engageBody(entityId);
  }

  /** The target, with the leader a follower targets counting as none, so a follower fights on and follows on. */
  private get ownTarget(): string | undefined {
    return this.target === this.following?.leaderId ? undefined : this.target;
  }

  /** The nightmares in view, not driven off, that `onScreen` finds drawn on the screen. */
  private nightmaresOnScreen(onScreen: (entityId: string) => boolean): ClientEntity[] {
    return [...this.controller.entities.values()].filter((entity) => entity.kind === 'monster' && !drivenOff(entity) && onScreen(entity.id));
  }

  /** The heading from the player toward `aim`, or none with no aim or one within `AIM_DEADZONE_METERS` of them. */
  private aimHeading(self: ClientEntity, aim: Point | undefined): Heading | undefined {
    return aim === undefined || distance(self.position, aim) <= AIM_DEADZONE_METERS ? undefined : facingToward(self.position, aim, self.facing);
  }

  /**
   * Walks the player within `within` of a body, following it as it moves. On the way, it runs `act`
   * the first time they stand within `actWithin`, which may be further off. Where it is, the walk goes
   * the shortest way there and then straight on, so it ends in front of a counter rather than going
   * round it. The walk ends the first time they stand within `within`. If they stand there already, the
   * walk under way stops. With `ready`, both wait until it holds too, and the walk heads into the body,
   * so it comes at it through open ground. Nothing while the stick walks the player.
   */
  private approachEntity(entityId: string, within: number, act?: () => void, actWithin = within, ready?: () => boolean): void {
    const self = this.self;
    const body = this.controller.entities.get(entityId);
    if (self === undefined || body === undefined || this.stick !== undefined) return;
    this.liftDestinationMarker();
    this.walkWaitsForChannel = false;
    const approach: Approach = { entityId, destination: { x: body.position.x, z: body.position.z }, within, act, actWithin, ready };
    this.approach = approach;
    if (this.reachIn(approach, self.position, body.position)) {
      this.predictor.stop();
      return;
    }
    this.walkToward(approach, body.position);
    this.markDestination(body.position);
  }

  /**
   * Runs the press's act once the player stands within its range of the body, and is `ready`, and
   * answers whether they stand where the walk ends, which ends the following.
   */
  private reachIn(approach: Approach, from: Point, body: Point): boolean {
    const away = distance(from, body);
    const ready = approach.ready?.() ?? true;
    const act = approach.act;
    if (act !== undefined && away <= approach.actWithin && ready) {
      approach.act = undefined;
      act();
    }
    if (away > approach.within || !ready) return false;
    if (this.approach === approach) this.approach = undefined;
    return true;
  }

  /** Whether the walk under way is the approach's own, toward where it last aimed at the body. */
  private get walkingOwnApproach(): boolean {
    const walk = this.predictor.walk;
    return this.approach !== undefined && walk?.kind === 'path' && walk.destination === this.approach.destination;
  }

  /** Ends the following, and stands the player where they are while its walk is still under way. */
  private endApproach(): void {
    if (this.walkingOwnApproach) this.predictor.stop();
    this.approach = undefined;
  }

  /** Walks toward where the body stands now, in place of the walk under way. */
  private walkToward(approach: Approach, { x, z }: Point): void {
    approach.destination = { x, z };
    const { within, actWithin } = approach;
    const ready = approach.ready === undefined ? {} : { ready: approach.ready, towardId: approach.entityId };
    const range = actWithin > within ? pointTarget(approach.destination, actWithin, within) : within;
    this.predictor.walkTo(approach.destination, { within: range, act: () => this.arriveAt(approach), ...ready });
  }

  /**
   * The walk toward a body came within range of where it headed. The body may have moved on since,
   * so the walk ends only in range of where the body stands now, and otherwise walks on toward it. If
   * the body has not moved, a walk whose act came from further off ends as near as it came, as in front
   * of a counter.
   */
  private arriveAt(approach: Approach): void {
    const self = this.self;
    const body = this.controller.entities.get(approach.entityId);
    if (self === undefined || body === undefined) {
      if (this.approach === approach) this.approach = undefined;
      return;
    }
    if (this.reachIn(approach, self.position, body.position)) return;
    if (distance(body.position, approach.destination) > 0) this.walkToward(approach, body.position);
    else if (this.approach === approach) this.approach = undefined;
  }

  /**
   * Follows the body the press walks the player toward, after the step just taken. As the player first
   * stands in range of where it stands now, it acts and ends the walk, which a body coming to meet
   * them can bring about before the walk's own destination. Short of that, the press ring moves with
   * the body, and the walk is aimed at it again once it has moved `FOLLOW_REAIM_METERS` from where
   * the walk heads. A walk that gave way to another, and a body gone from view, end the following,
   * and a nightmare driven off stops the walk where the player stands. The approach's own walk ending
   * of itself in that step (`walkedOwn`) ends the following too. It first acts where the walk ended
   * within the act's range, as a walk round a counter does, unless a door's answer is pending
   * (`doorPending`), and only where it is ready. Another walk ending never acts for it.
   */
  private followApproach(walkedOwn: boolean): void {
    const approach = this.approach;
    if (approach === undefined) return;
    const body = this.controller.entities.get(approach.entityId);
    const self = this.self;
    if (body !== undefined && drivenOff(body)) {
      this.endApproach();
      return;
    }
    if (walkedOwn && this.predictor.walk === undefined && !this.predictor.doorPending && body !== undefined && self !== undefined && this.acting)
      this.reachIn(approach, self.position, body.position);
    if (!this.walkingOwnApproach || body === undefined) {
      this.approach = undefined;
      return;
    }
    if (self !== undefined && this.reachIn(approach, self.position, body.position)) {
      this.predictor.stop();
      return;
    }
    if (this.destinationMarked) this.controller.renderSurface.showPressMarker(body.position);
    if (distance(body.position, approach.destination) > FOLLOW_REAIM_METERS) this.walkToward(approach, body.position);
  }

  /**
   * A press on a fixture's drawn model. A fixture is no target, so the press walks the player into
   * speaking distance of its placement's center, on whichever side that is the shortest walk, and uses
   * it there, after the final `move`. From within speaking distance it is used at once.
   */
  pressFixture(carrierId: string): void {
    const self = this.self;
    const fixture = this.carrierOf(carrierId);
    if (self === undefined || fixture === undefined || !this.acting) return;
    this.seatInFlight = undefined;
    if (withinSpeakingDistance(self.position, fixture.position)) {
      this.interact(carrierId);
      return;
    }
    this.walkToAct(fixture.position, { within: pointTarget(fixture.position, SOMNIO_CONSTANTS.speakingDistance), act: () => this.interact(carrierId) });
  }

  /**
   * Walks the player to a point, with the press ring on `marked`, the point itself unless said, until
   * the walk ends, and acts as `arrive` says once within its range.
   */
  private walkToAct(point: Point, arrive?: Arrival, marked = point): void {
    this.liftDestinationMarker();
    this.walkWaitsForChannel = false;
    this.predictor.walkTo(point, arrive);
    this.markDestination(marked);
  }

  /**
   * A press on a thing a quest asks the player to handle: they walk up to it on whichever side that is
   * the shortest walk and handle it from there. Nothing on any other thing, which no press picks,
   * and nothing while they drag a body.
   */
  pressThing(thingId: string): void {
    const self = this.self;
    const placed = this.openThings().find((candidate) => candidate.id === thingId);
    if (self === undefined || placed === undefined || !this.acting || this.holding) return;
    this.seatInFlight = undefined;
    this.walkToAct(placed.position, { within: placed, act: () => this.handle(placed) });
  }

  /** The things of the held sectors a quest of the player's still asks them to handle. */
  private openThings(): PlacedThing[] {
    return (this.controller.world?.things ?? []).filter(({ sector, thing }) => thingStanding(this.quests, sector, thing) === 'open');
  }

  /** Asks to handle the thing from where the player stands, still, turned to it. The server begins it there, or says nothing. */
  private handle(placed: PlacedThing): void {
    const self = this.self;
    if (self === undefined || this.predictor.doorPending || this.holding) return;
    this.settleMovement();
    this.face(facingToward(self.position, placed.position, self.facing));
    this.send({ tag: 'handle', payload: { thingId: placed.id } });
  }

  /** The scene shows how each thing stands for the player, as their quests and the held sectors change. */
  private showThings(live = false): void {
    const standings = (this.controller.world?.things ?? []).map(({ id, sector, thing }) => [id, thingStanding(this.quests, sector, thing)] as const);
    this.controller.renderSurface.showThings(new Map(standings), live);
  }

  /** A dreamer handles a thing: their gesture is drawn, and the player's own holds their facing on the thing until it ends. */
  private handleHandling(handling: HandlingMessage): void {
    this.controller.renderSurface.showHandling(handling);
    const { entityId, thingId, state } = handling;
    if (entityId !== this.controller.selfId) return;
    this.handling = state === 'begun' ? this.controller.world?.things.find((placed) => placed.id === thingId) : undefined;
  }

  /**
   * The first time a nightmare a quest asks the player to lead lands a blow on them while their gaze is
   * locked, a line over the world says how to turn and run.
   */
  private tellFreeFacing({ attackerId, targetId, hit }: BlowMessage): void {
    if (this.freeFacingTold || !hit || targetId !== this.controller.selfId || !this.gazeLocked) return;
    const kind = monsterKindIdNamed(this.controller.entities.get(attackerId)?.name ?? '');
    if (kind === undefined || !leadsAsked(this.quests).includes(kind)) return;
    this.freeFacingTold = true;
    this.tellQuestNews({ kind: 'freeFacing' });
  }

  /**
   * A press on a place to sit. The player's own place does nothing, and so does any place while they
   * cannot act, during a leap, while a door's answer is pending, or while they drag a body. A place
   * another body holds, or one whose every entry passes a place another body holds, is refused where
   * the player stands: the walk under way stops, and the place shows it is taken. Seated on the place beside it on the same seat, the
   * player slides to it. Drawn standing within `SEAT_TOLERANCE` of an entry that reaches the place,
   * they sit at once. Otherwise they walk onto the entry that reaches it with the shortest path, the
   * press ring under the place, and sit once they arrive standing there. Where no path reaches an
   * entry, they walk as near the nearest as they can and sit nowhere, as a walk to ground out of reach
   * ends.
   */
  pressSeat(ref: SeatRef): void {
    const self = this.self;
    const seat = this.seatOf(ref);
    if (self === undefined || seat === undefined || !this.acting || this.leaping || this.predictor.doorPending || this.holding) return;
    this.seatInFlight = undefined;
    const sitting = self.posture?.seat;
    if (sameSeat(sitting, ref)) return;
    const entries = seat.entries.filter((entry) => this.reaches(entry, ref));
    if (this.seatHeld(ref) || entries.length === 0) {
      this.halt();
      this.refuseSeat(ref);
      return;
    }
    const standingAt = entryAt(seat, self.position);
    const slides = this.seatEntry !== undefined && slidesTo(this.seatOf(sitting), seat);
    if (slides || (!this.posedOrDrawnPosed && standingAt !== undefined && entries.includes(standingAt))) {
      this.takeSeat(ref, slides ? undefined : standingAt);
      return;
    }
    const { npcs, bodies } = entityBlockers(this.controller.entities.values(), self);
    const ways = entries.map((entry) => {
      const from = this.exitToward(entry.point)?.point ?? self.position;
      return { entry, path: this.walkLength(from, entry.point, [...npcs, ...bodies]), straight: distance(from, entry.point) };
    });
    const { entry } = ways.reduce((best, way) => (way.path < best.path || (way.path === best.path && way.straight < best.straight) ? way : best));
    this.approach = undefined;
    this.walkToAct(entry.point, { within: SEAT_TOLERANCE, act: () => this.takeSeat(ref, entry), seat: ref }, seat.point);
  }

  /** The place to sit on a reference names, in the sectors held. */
  private seatOf(ref: SeatRef | undefined): PlacedSeat | undefined {
    return seatOf(this.controller.world?.seats ?? [], ref);
  }

  /**
   * The entry of the player's own place they stand up onto to walk toward a point: of those every
   * place they pass is free of other bodies, the nearest the point. `undefined` while they sit
   * nowhere the client put them.
   */
  private exitToward(toward: Point): { index: number; point: Point } | undefined {
    const seat = this.seatOf(this.ownPosture?.seat);
    if (seat === undefined || this.seatEntry === undefined) return undefined;
    let nearest: { index: number; point: Point } | undefined;
    seat.entries.forEach((entry, index) => {
      if (!this.reaches(entry, seat.ref)) return;
      if (nearest === undefined || distance(entry.point, toward) < distance(nearest.point, toward)) nearest = { index, point: entry.point };
    });
    return nearest;
  }

  /** How far a walk to an entry goes round the bodies, or infinitely far where its path ends beyond `SEAT_TOLERANCE` of it. */
  private walkLength(from: Point, to: Point, bodies: readonly Body[]): number {
    const waypoints = this.controller.world?.findPath(from, to, bodies, new Set()).waypoints;
    if (waypoints === undefined || distance(waypoints.at(-1) ?? from, to) > SEAT_TOLERANCE) return Number.POSITIVE_INFINITY;
    let length = 0;
    let at = from;
    for (const point of waypoints) {
      length += distance(at, point);
      at = point;
    }
    return length;
  }

  /** Whether a dreamer comes to the place from the entry: every other place of its seat the entry passes is free of other bodies. */
  private reaches(entry: SeatEntry, ref: SeatRef): boolean {
    return reachedFrom(entry, (place) => this.seatHeld({ ...ref, place }));
  }

  /** Whether another body sits on the place, as its posture last said. */
  private seatHeld(ref: SeatRef): boolean {
    return [...this.controller.entities.values()].some((entity) => entity.id !== this.controller.selfId && sameSeat(entity.posture?.seat, ref));
  }

  /**
   * Asks to sit on the place from where the player stands, still, on the entry they come to it from,
   * or none for a slide along their seat. The server seats them there, or says nothing.
   */
  private takeSeat(ref: SeatRef, from: SeatEntry | undefined): void {
    this.settleMovement();
    this.send({ tag: 'takeSeat', payload: { seat: ref } });
    this.seatInFlight = { ref, passes: from?.passes ?? [] };
  }

  /** A place the player cannot sit on reads as taken, over the seat, with the error cue. */
  private refuseSeat(ref: SeatRef): void {
    this.controller.renderSurface.showRefusal({ kind: 'seatTaken', seat: ref });
    this.onInterfaceSound?.('ui-error');
  }

  /** The walk under way to a place to sit, while it still sits the player on it as it arrives. */
  private get seatWalk(): Extract<Walk, { kind: 'path' }> | undefined {
    const walk = this.predictor.walk;
    return walk?.kind === 'path' && walk.arrive?.seat !== undefined ? walk : undefined;
  }

  /**
   * The place the player is on their way to sit on, with the other places of its seat their way to it
   * passes: the one their walk sits them on as it arrives, past those its entry passes, else the one
   * a `takeSeat` was sent for.
   */
  private get pendingSeat(): PendingSeat | undefined {
    const walk = this.seatWalk;
    const ref = walk?.arrive?.seat;
    if (walk === undefined || ref === undefined) return this.seatInFlight;
    const entry = this.seatOf(ref)?.entries.find(({ point }) => distance(point, walk.destination) === 0);
    return { ref, passes: entry?.passes ?? [] };
  }

  /** Acts on a carrier the player stands at, from where they stand, and opens its panel when it has one. Nothing while they drag a body. */
  private interact(carrierId: string): void {
    const carrier = this.carrierOf(carrierId);
    if (carrier === undefined || this.predictor.doorPending || this.holding) return;
    this.predictor.flush();
    this.send({ tag: 'interact', payload: { carrierId } });
    if (this.hasPanel(carrier)) this.openServicePanel(carrier);
  }

  /**
   * Whether a carrier has a panel for the player: a service of its own, or else a quest marker for
   * them. The marker stands for the panel's quest rows, since it shows wherever a quest of theirs is
   * given or turned in.
   */
  private hasPanel(carrier: QuestCarrier): boolean {
    return carrier.service !== undefined || this.questMarkers.has(carrier.id);
  }

  /** The NPC in view or the fixture of a held sector going by the carrier id. */
  private carrierOf(carrierId: string): ServiceCarrier | undefined {
    const npc = this.controller.entities.get(carrierId);
    if (npc?.kind === 'npc') return { id: carrierId, name: npc.name, position: npc.position, service: npc.service };
    const fixture = this.controller.world?.fixtures.find((candidate) => candidate.id === carrierId);
    return fixture === undefined ? undefined : { id: carrierId, name: undefined, position: fixture.position, service: fixture.fixture.service };
  }

  /**
   * Whether the player's facing is locked on their target: their facing held, and a target there to
   * face. A nightmare is faced walking and standing, another dreamer or an NPC only standing (`lookAt`).
   */
  get gazeLocked(): boolean {
    return this.gazeTarget !== undefined;
  }

  /**
   * The lock button and its key: frees the facing or holds it again, and leaves the target and slot 1
   * as they are. It needs no standing player, so a fallen one can free or hold it too.
   */
  toggleGazeLock(): void {
    this.facingFree = !this.facingFree;
    this.markTarget();
    this.onStateChanged?.();
  }

  /** Marks the target in the scene: in gold while slot 1 acts on it, and as a reticle while the gaze is locked on it. */
  private markTarget(): void {
    this.controller.renderSurface.showSelection(this.target, { locked: this.gazeLocked, acting: this.engaged });
  }

  /** The target the held facing turns to: not the player themselves, in view, and not a nightmare driven off. */
  private get gazeTarget(): ClientEntity | undefined {
    if (this.facingFree || this.target === this.controller.selfId) return undefined;
    const target = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    return target === undefined || drivenOff(target) ? undefined : target;
  }

  /** A press on the player's own frame: they target themselves. */
  pressOwnFrame(): void {
    const selfId = this.controller.selfId;
    if (selfId !== undefined && this.acting) this.select(selfId);
  }

  /** A press on a name in the Players list: that dreamer becomes the target, while in view. */
  pressPlayerName(name: string): void {
    const dreamer = [...this.controller.entities.values()].find((entity) => entity.kind === 'peer' && entity.name === name);
    if (dreamer !== undefined && this.acting) this.select(dreamer.id);
  }

  /**
   * A press on a door. From inside its trigger it asks for the door at once. From anywhere else it
   * walks the player to a point `DOOR_PRESS_DEPTH` out from the doorway, clear of the bodies there,
   * and the walk asks for the door as it enters the trigger. A door refused before is asked for again.
   */
  pressDoor(sector: string, doorId: string): void {
    const self = this.self;
    const world = this.controller.world;
    const door = this.doorOf(sector, doorId);
    if (self === undefined || world === undefined || door === undefined || !this.acting || this.predictor.doorPending) return;
    this.seatInFlight = undefined;
    this.predictor.rearmDoors();
    if (doorContains(door.resolved, self.position, 0)) {
      this.predictor.useDoor(door);
      return;
    }
    this.approach = undefined;
    this.walkToAct(doorPressPoint(world.collision, door.resolved, self.position, entityBlockers(this.controller.entities.values(), self)));
  }

  /** The door of the sectors held, by its sector and id. */
  private doorOf(sector: string, doorId: string): ClientDoor | undefined {
    return this.controller.world?.doors.find((candidate) => candidate.sector === sector && candidate.doorId === doorId);
  }

  /**
   * A mouse's press on open ground at `point`, which takes over the walk a press made as it lands. A
   * tap walks to where it landed; held past `HOLD_TO_STEER_MS`, or moved past `TAP_SLOP_PX`, the
   * player steers toward the ground under the pointer.
   */
  pressGround(point: Point, timestampMs: number): void {
    if (!this.acting) return;
    this.takeOverWalk(this.landOnGround(point, timestampMs));
  }

  /**
   * A finger's or a pen's press on open ground at `point`, as a mouse's, but it changes nothing as it
   * lands: the walk a press made goes on as it was, to pick up or toward a body, with its ring, and a
   * place to sit asked for stays asked for, until the press resolves as a tap or a steer.
   */
  holdGround(point: Point, timestampMs: number): void {
    if (!this.acting) return;
    this.landOnGround(point, timestampMs);
  }

  private landOnGround(point: Point, timestampMs: number): PressHeld {
    this.hold = { landed: point, point, startedAtMs: timestampMs, steering: false, tookOver: false };
    return this.hold;
  }

  /**
   * The press is to decide where the player walks next, once: as a mouse's lands, and as a finger's
   * resolves as a tap or a steer. The place to sit asked for is given up, and the press ring moves from
   * the walk under way to where the press lands, or to where it points once it steers.
   */
  private takeOverWalk(hold: PressHeld): void {
    if (hold.tookOver) return;
    hold.tookOver = true;
    this.seatInFlight = undefined;
    this.liftDestinationMarker();
    const ring = hold.steering ? hold.point : hold.landed;
    if (ring !== undefined) this.controller.renderSurface.showPressMarker(ring);
    // A walk waiting for the player's channel ends, so the walk this press makes breaks the channel.
    if (this.walkWaitsForChannel) {
      this.walkWaitsForChannel = false;
      this.predictor.stop();
    }
    // A press's walk under way goes on until the press lets go, but no longer to pick anything up or toward a body.
    if (this.walkOwner === 'press') this.predictor.dropArrival();
    this.approach = undefined;
  }

  /** Where on the ground the press still down points now. Before the player stands in a space just entered, it points nowhere yet. */
  moveHold(point: Point): void {
    const hold = this.hold;
    if (hold === undefined || this.self === undefined) return;
    hold.point = point;
    if (hold.steering) this.controller.renderSurface.showPressMarker(point);
  }

  /** The press still down moved too far to be a tap, so the player steers from now on, a finger's press on anything but the ground as one on the ground. */
  steer(): void {
    const hold = this.hold;
    if (hold === undefined || (hold.on !== undefined && !this.acting)) return;
    this.steerHold(hold);
  }

  /**
   * The press still down resolves as a steer, whatever it rests on: it takes the player's movement and
   * the walk a press made, if it has not yet. While the stick is held it is dropped instead, so it
   * neither steers nor acts as it lifts.
   */
  private steerHold(hold: PressHeld): void {
    if (!hold.steering && !this.takeMovement('press')) {
      this.hold = undefined;
      return;
    }
    delete hold.on;
    hold.steering = true;
    this.takeOverWalk(hold);
  }

  /**
   * A press on a drop, the player's own or one lying for anyone: they walk into pickup reach of it,
   * which may be short of where it lies, and pick it up as they arrive. Nothing while they drag a body.
   */
  pressLoot(lootId: string): void {
    const loot = this.loot.get(lootId);
    if (loot === undefined || !this.acting || this.holding) return;
    this.seatInFlight = undefined;
    this.walkToAct({ x: loot.x, z: loot.z }, { within: pointTarget(loot, PICKUP_REACH), act: () => this.pickUp(lootId) });
  }

  /**
   * Asks for a drop still lying there, and keeps that it was asked for until its answer. An item the
   * bag has no room for, which the server would refuse, is said in chat and over the drop instead, and the drop stays.
   */
  private pickUp(lootId: string): void {
    const loot = this.loot.get(lootId);
    if (loot === undefined || this.holding) return;
    if (withDrop(this.inventory, loot) === undefined) {
      this.refuseFullBag(lootId);
      return;
    }
    this.send({ tag: 'pickUp', payload: { lootId } });
    this.pickupsAsked.set(lootId, this.now());
    this.lastPickupAsked = lootId;
  }

  /** A full bag is said in chat and over the drop, with the error cue. */
  private refuseFullBag(lootId: string): void {
    this.controller.appendChat({ kind: 'bagFull' });
    this.controller.renderSurface.showRefusal({ kind: 'bagFull', lootId });
    this.onInterfaceSound?.('ui-error');
  }

  /**
   * The pickup key: the nearest of the player's own drops within `PICKUP_KEY_REACH_METERS` of where
   * they stand, neither queued nor asked for, joins the pickup queue, to be walked to and picked up as
   * a press on it is. Nearest is measured from the drop queued or asked for last in this run of
   * presses, else from the player. An item the bag has no room for past those queued and asked for is
   * passed over, so a trophy and coins are still taken, and with nothing else to take the nearest is said to be refused.
   * With no such drop and none queued, the key handles the nearest thing a quest asks for within
   * `THING_KEY_REACH_METERS`, as a press on it does. While the stick is held, it walks nowhere and
   * queues nothing (`pickUpInReach`). Nothing happens while the player cannot act or drags a body.
   */
  queuePickup(): void {
    const self = this.self;
    if (self === undefined || !this.acting || this.holding) return;
    const now = this.now();
    for (const [lootId, askedAtMs] of this.pickupsAsked) if (now - askedAtMs >= PICKUP_ANSWER_MS) this.pickupsAsked.delete(lootId);
    if (this.stick?.state === 'held') {
      this.pickUpInReach(self.position);
      return;
    }
    const reserved = this.reservedDrops;
    const ahead = this.inventoryAhead;
    const origin = this.pickupOrigin(self.position);
    const candidates = [...this.loot.values()]
      .filter((loot) => loot.shared !== true && !reserved.has(loot.lootId) && distance(self.position, loot) <= PICKUP_KEY_REACH_METERS)
      .sort((a, b) => distance(origin, a) - distance(origin, b));
    if (candidates.length === 0 && this.pickupQueue.length === 0) {
      const near = this.openThings()
        .filter((placed) => metersFrom(placed, self.position) <= THING_KEY_REACH_METERS)
        .sort((a, b) => metersFrom(a, self.position) - metersFrom(b, self.position))[0];
      if (near !== undefined) this.pressThing(near.id);
      return;
    }
    const next = candidates.find((loot) => withDrop(ahead, loot) !== undefined);
    if (next === undefined) {
      if (candidates[0] !== undefined) this.refuseFullBag(candidates[0].lootId);
      return;
    }
    this.pickupQueue = [...this.pickupQueue, next.lootId];
    if (this.walkOwner !== 'pickup') this.walkToPickup();
    this.showPickupMarks();
  }

  /** The drops queued and those asked for. */
  private get reservedDrops(): ReadonlySet<string> {
    return new Set([...this.pickupQueue, ...this.pickupsAsked.keys()]);
  }

  /** What the player carries once every reserved drop the bag has room for is picked up. */
  private get inventoryAhead(): Inventory {
    return [...this.reservedDrops].reduce((inventory, lootId) => {
      const loot = this.loot.get(lootId);
      return (loot === undefined ? undefined : withDrop(inventory, loot)) ?? inventory;
    }, this.inventory);
  }

  /**
   * Asks at once for the nearest of the player's own drops within `PICKUP_REACH` not yet asked for
   * that the bag has room for past those that are, so an item it has none for keeps nothing behind it.
   * With room for none of them, the nearest is said to be refused. Nothing while a door has yet to
   * answer. The report the heartbeat holds back goes first, since the server measures from the last one.
   */
  private pickUpInReach(from: Point): void {
    if (this.predictor.doorPending) return;
    const ahead = this.inventoryAhead;
    const inReach = [...this.loot.values()]
      .filter((loot) => loot.shared !== true && !this.pickupsAsked.has(loot.lootId) && withinPickupReach(from, loot))
      .sort((a, b) => distance(from, a) - distance(from, b));
    const next = inReach.find((loot) => withDrop(ahead, loot) !== undefined);
    if (next === undefined) {
      if (inReach[0] !== undefined) this.refuseFullBag(inReach[0].lootId);
      return;
    }
    this.predictor.flush();
    this.pickUp(next.lootId);
  }

  /** Where the run of pickup presses goes on from: the drop queued last, else the drop asked for last while its answer is awaited, else the player. */
  private pickupOrigin(from: Point): Point {
    const asked = this.lastPickupAsked !== undefined && this.pickupsAsked.has(this.lastPickupAsked) ? this.lastPickupAsked : undefined;
    const lootId = this.pickupQueue.at(-1) ?? asked;
    return (lootId === undefined ? undefined : this.loot.get(lootId)) ?? from;
  }

  /** Walks to the drop at the head of the pickup queue to pick it up there, and with none queued stands the player where the walk to one has brought them. */
  private walkToPickup(): void {
    const lootId = this.pickupQueue[0];
    const loot = lootId === undefined ? undefined : this.loot.get(lootId);
    if (lootId === undefined || loot === undefined) {
      this.clearPickupQueue();
      return;
    }
    const destination = { x: loot.x, z: loot.z };
    this.pickupWalk = { lootId, destination };
    this.walkToAct(destination, { within: pointTarget(destination, PICKUP_REACH), act: () => this.pickUpHead(lootId) });
  }

  /** The walk to the head of the pickup queue arrived: it is asked for, and the walk goes on to the next. */
  private pickUpHead(lootId: string): void {
    if (this.pickupQueue[0] !== lootId) return;
    this.pickupQueue = this.pickupQueue.slice(1);
    this.pickUp(lootId);
    this.walkUnasked(() => this.walkToPickup());
  }

  /**
   * Keeps the pickup queue walking after the step just taken. A walk to the head that ended of itself
   * short of reach, as near as the player comes, passes it over for the next, and one ended any other
   * way, by a correction, a door, or a leap, walks to it again, after the leap (`walkUnasked`).
   */
  private followPickupWalk(): void {
    if (this.pickupQueue.length === 0 || this.walkOwner === 'pickup') return;
    this.walkUnasked(() => {
      if (this.predictor.walkEnded === 'short') this.pickupQueue = this.pickupQueue.slice(1);
      this.walkToPickup();
    });
  }

  /** A drop gone, by anyone's hand: it is asked for and queued no more, and a head gone walks the queue on to the next. */
  private forgetPickup(lootId: string): void {
    this.pickupsAsked.delete(lootId);
    if (!this.pickupQueue.includes(lootId)) return;
    const head = this.pickupQueue[0] === lootId;
    this.pickupQueue = this.pickupQueue.filter((id) => id !== lootId);
    if (head) this.walkUnasked(() => this.walkToPickup());
  }

  /** Empties the pickup queue, the player standing where its walk has brought them. What was asked for stays asked for until its answer. */
  clearPickupQueue(): void {
    if (this.walkOwner === 'pickup') this.haltWalk();
    // Every change of who moves the player clears the queue, so an empty one is kept and its marks are left as they are.
    if (this.pickupQueue.length > 0) this.pickupQueue = [];
    this.pickupWalk = undefined;
  }

  /**
   * Marks the pickup queue on the ground once a tick, and as the pickup key lines a drop up, after the
   * walk each step starts. The head is ringed faintly unless the press ring stands under it, as it does
   * once the walk to that drop has started, so a head that changes while a leap holds its walk back has
   * a ring of its own meanwhile.
   */
  private showPickupMarks(): void {
    const head = this.pickupQueue[0];
    const headMarked = head !== undefined && this.destinationMarked && this.pickupWalk?.lootId === head;
    if (this.pickupMarks?.queue === this.pickupQueue && this.pickupMarks.headMarked === headMarked) return;
    this.pickupMarks = { queue: this.pickupQueue, headMarked };
    this.controller.renderSurface.showPickupQueue(this.pickupQueue, headMarked);
  }

  /**
   * The press came up, with the pointer over `point` on the ground. A tap walks along a path to
   * where it landed, and a steer walks on to where it let go. The ring stays at that destination
   * until the walk ends. A finger's press on a body lifted within `FINGER_HOLD_MS` presses it, or
   * lines it up behind the target (`tapQueues`), and one rested that long only selects it, though no
   * frame has run since. One on a drop, a fixture, a seat, or a door presses it however long it
   * rested. While the stick is held, only a press that walks nowhere acts.
   */
  release(point: Point | undefined): void {
    const hold = this.hold;
    if (hold === undefined) return;
    this.hold = undefined;
    const on = hold.on;
    const rested = on?.kind === 'entity' && this.now() - hold.startedAtMs >= FINGER_HOLD_MS;
    // A finger's press takes over the player's movement as it resolves, so a pinch's leaves it as it is.
    if (rested || on?.kind === 'sight') this.takeMovementToAct();
    else if (!this.takeMovementToPress(on)) return;
    if (on?.kind === 'entity') {
      if (rested) this.selectEntity(on.entityId);
      else if (this.tapQueues(on.entityId)) this.queueEntity(on.entityId);
      else this.pressEntity(on.entityId);
      return;
    }
    if (on !== undefined) {
      // It gives up the place to sit asked for as a mouse's press does, even where what it rested on is gone by the lift.
      this.seatInFlight = undefined;
      this.pressOn(on);
      return;
    }
    this.takeOverWalk(hold);
    const destination = !this.acting ? undefined : hold.steering ? (point ?? hold.point) : hold.landed;
    if (destination === undefined) {
      this.controller.renderSurface.liftPressMarker();
      return;
    }
    this.predictor.walkTo(destination);
    if (hold.steering) this.controller.renderSurface.showPressMarker(destination);
    this.destinationMarked = true;
  }

  /** Drops the press ring where a walk a press made heads, until that walk ends. */
  private markDestination(point: Point): void {
    this.controller.renderSurface.showPressMarker(point);
    this.destinationMarked = true;
  }

  private liftDestinationMarker(): void {
    if (!this.destinationMarked) return;
    this.destinationMarked = false;
    this.controller.renderSurface.liftPressMarker();
  }

  /** Whether a press held on the ground has taken over the walk, steering or about to. */
  get groundPressHeld(): boolean {
    return this.hold !== undefined && this.hold.on === undefined && this.hold.tookOver;
  }

  /** Whether a finger's or a pen's press is down and has not yet resolved as a tap, a hold, or a steer, so it has changed nothing. */
  private get pressUnresolved(): boolean {
    return this.hold !== undefined && !this.hold.tookOver;
  }

  /**
   * Escape's walk step. Stops the walk under way where the player stands, a held press's steer, a walk
   * toward a body, and autorun included, and ends Follow and the pickup queue. Answers whether any of
   * them was under way, a follower standing still included. A leap is an ability's, not a walk, and
   * runs on. A locked stick ends too, one that waits for a leap to land included, and a held one walks on.
   */
  stopWalk(): boolean {
    if (this.stick?.state === 'held') return false;
    const locked = this.stick !== undefined;
    this.endStick();
    const following = this.following !== undefined;
    if (following) this.endFollow('own');
    const queued = this.pickupQueue.length > 0;
    this.clearPickupQueue();
    return this.halt() || locked || following || queued;
  }

  /** Stops the walk under way where the player stands, as `stopWalk` does, but leaves Follow and the pickup queue, and answers whether there was one. */
  private halt(): boolean {
    const walk = this.predictor.walk;
    if (walk === undefined || walk.kind === 'leap') return false;
    this.letGoOfResolved();
    this.approach = undefined;
    this.haltWalk();
    return true;
  }

  /** Stands the player where they are, the walk under way ended and its ring lifted. */
  private haltWalk(): void {
    this.walkWaitsForChannel = false;
    this.predictor.stop();
    this.liftDestinationMarker();
  }

  /**
   * The player takes their movement for `owner`, at the input boundary before the action is done,
   * whether or not it then walks. Every other owner ends: a held press lets go and a walk toward a body
   * is dropped, another owner's walk stops (a leap excepted), the pickup queue empties, and Follow ends.
   * The owner's own state stays, so the pickup key adds to its run and autorun aims again. What was
   * asked for stays asked for until its answer.
   *
   * A held stick gives its walk up to nothing: `false`, with nothing changed, says so, and the caller
   * then does nothing of what it would have done.
   */
  takeMovement(owner: MovementOwner): boolean {
    if (this.stick?.state === 'held') return false;
    const walkOwner = this.walkOwner;
    if (owner !== 'press') {
      // A finger's press still to resolve beside the thumb that pushes the stick acts as it lifts or rests.
      if (owner === 'stick') this.letGoOfResolved();
      else this.letGo();
      this.approach = undefined;
    }
    this.takenUpInLeap = undefined;
    if (walkOwner !== undefined && walkOwner !== owner) this.haltWalk();
    this.stick = undefined;
    if (owner !== 'pickup') this.clearPickupQueue();
    if (owner !== 'follow') this.endFollow('own');
    return true;
  }

  /** Takes movement for what acts where the player is and walks them nowhere: slot 1, an ability, a finger's rest on a body, or its tap on a sight. The stick's walk goes on beside it. */
  takeMovementToAct(): void {
    if (this.stick === undefined) this.takeMovement('press');
  }

  /**
   * Takes movement for a press on `target`, or on open ground, and answers whether the press acts, as
   * `takeMovement` does. While the stick walks the player, a press on any body but an NPC's walks them
   * nowhere, so it acts beside the walk.
   */
  takeMovementToPress(target: PressTarget | undefined): boolean {
    if (target?.kind !== 'entity' || this.controller.entities.get(target.entityId)?.kind === 'npc') return this.takeMovement('press');
    this.takeMovementToAct();
    return true;
  }

  /** Whose walk is under way: the stick's while it walks the player, autorun's, the pickup queue's or Follow's by where it heads, and otherwise a press's; none for no walk or a leap. */
  private get walkOwner(): MovementOwner | undefined {
    const walk = this.predictor.walk;
    if (walk === undefined || walk.kind === 'leap') return undefined;
    if (this.stick !== undefined) return 'stick';
    if (walk.kind === 'autorun') return 'autorun';
    if (walk.kind === 'path' && walk.destination === this.pickupWalk?.destination) return 'pickup';
    if (walk.kind === 'path' && walk.destination === this.followAim) return 'follow';
    return 'press';
  }

  /**
   * Whether the stick, autorun, the pickup queue, Follow, or a press held on the ground moves the player, so
   * nothing else starts a walk. A finger's press still to resolve moves nothing yet, so a pinch leaves
   * a walk started under it as it is.
   */
  private get drivenElsewhere(): boolean {
    return (
      this.stick !== undefined ||
      this.predictor.walk?.kind === 'autorun' ||
      this.pickupQueue.length > 0 ||
      this.following !== undefined ||
      this.hold?.tookOver === true
    );
  }

  /** The gait the player asks for: the stick's while it walks them, else the leader's while they follow, whatever their own Walk says, else a run unless Walk is on. */
  private get gaitAsked(): Gait {
    if (this.stick !== undefined) return this.stick.gait;
    if (this.following !== undefined) return this.controller.entities.get(this.following.leaderId)?.gait ?? 'run';
    return this.walking ? 'jog' : 'run';
  }

  /**
   * The stick is pushed along `heading`: the player walks that way until it lifts, through doors and
   * after a leap. A push that begins takes the player's movement, gives up the place to sit asked for,
   * and breaks the player's channel, as a press on the ground does. One that moves on ends nothing, so
   * a channel begun meanwhile holds the walk until it is over.
   */
  pushStick(heading: Heading, gait: Stick['gait']): void {
    if (this.stick?.state !== 'held') {
      this.takeMovement('stick');
      this.seatInFlight = undefined;
      this.walkWaitsForChannel = false;
    }
    this.stick = { heading, gait, state: 'held' };
  }

  /** The finger lifts from the stick it pushed: the player stands, or with `walkOn` walks on that way as autorun does, once a leap under way has landed. */
  liftStick(walkOn: boolean): void {
    if (this.stick?.state !== 'held') return;
    if (!walkOn || !this.acting) {
      this.endStick();
      return;
    }
    this.stick = { ...this.stick, state: 'locked' };
    if (!this.leaping) this.predictor.autorun(this.stick.heading);
  }

  /** The stick while the walk under way is its own, which a leap is not. */
  get stickWalk(): Readonly<Stick> | undefined {
    return this.walkOwner === 'stick' ? this.stick : undefined;
  }

  /** Whether the player walks on by themselves after the finger lifted from the stick. */
  get stickLocked(): boolean {
    return this.stick?.state === 'locked';
  }

  /** Ends the stick's walk where the player stands, held or locked. A leap runs on. */
  endStick(): void {
    if (this.walkOwner === 'stick') this.predictor.stop();
    this.stick = undefined;
  }

  /** Aims the held stick's walk ahead of where the player stands now. */
  private steerByStick(): void {
    const self = this.self;
    if (self === undefined || this.stick?.state !== 'held' || !this.acting) return;
    this.predictor.steerToward(pointAhead(self.position, this.stick.heading, HEADING_AIM_METERS));
  }

  /** Follows a locked stick's run after the step just taken: it begins once the leap that step landed is over, and anything else that ended it ends the stick. */
  private followLockedStick(leapt: boolean): void {
    if (this.stick?.state !== 'locked' || this.leaping) return;
    if (leapt && this.acting) this.predictor.autorun(this.stick.heading);
    else if (this.predictor.walk?.kind !== 'autorun') this.stick = undefined;
  }

  /**
   * Autorun: the player walks on along the heading from them toward `aim`, or ahead of their facing
   * with no aim or one within `AIM_DEADZONE_METERS` of them, until something stops it. A press again aims it again.
   */
  startAutorun(aim: Point | undefined): void {
    const self = this.self;
    if (self === undefined || !this.acting) return;
    this.seatInFlight = undefined;
    this.liftDestinationMarker();
    this.walkWaitsForChannel = false;
    this.predictor.autorun(this.aimHeading(self, aim) ?? self.facing);
  }

  /** Ends autorun where the player stands, while it runs, a locked stick's included. */
  endAutorun(): void {
    if (this.stick?.state === 'locked') this.endStick();
    if (this.predictor.walk?.kind === 'autorun') this.predictor.stop();
  }

  /**
   * Follows the dreamer targeted, while they are in view and the server would take it: the player
   * acts, their last start is `FOLLOW_COOLDOWN_SECONDS` behind them, and the one targeted
   * does not follow the player (`followRefusal`). One followed already goes on as it is, and another
   * followed before ends first.
   */
  startFollow(): void {
    const leader = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    if (leader === undefined || !this.acting || this.followRefusal() !== undefined) return;
    if (this.following?.leaderId === leader.id) return;
    this.endFollow('own');
    this.send({ tag: 'follow', payload: { on: true, leaderId: leader.id } });
    this.followReadyAt = this.now() + FOLLOW_COOLDOWN_SECONDS * 1000;
    this.following = { leaderId: leader.id, leaderName: leader.name, lastHeading: leader.facing, lastPosition: undefined };
    this.controller.appendChat({ kind: 'following', name: leader.name });
    this.onStateChanged?.();
  }

  /** Stops following by the follower's own choice, which is itself their input, so nothing else ends with it. */
  stopFollowing(): void {
    this.endFollow('own');
  }

  get followsLeader(): boolean {
    return this.following !== undefined;
  }

  /**
   * Why the player cannot follow the dreamer targeted now, by the checks the server makes.
   */
  private followRefusal(): FollowRefusal | undefined {
    const leader = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    if (this.fallen) return 'fallen';
    if (leader?.kind !== 'peer' || leader.id === this.controller.selfId) return 'target';
    if (this.followers.has(leader.name)) return 'targetFollows';
    if (this.now() < this.followReadyAt) return 'cooldown';
    return undefined;
  }

  /**
   * Ends the follow under way, the walk it made stopping where the player stands, and tells the
   * server. The follower's own input says they stop following, and a lost leader that they lost sight
   * of. A leader leaving the game in view says so in a line of its own, and a fall says nothing more.
   */
  private endFollow(reason: FollowEnd): void {
    const following = this.following;
    if (following === undefined) return;
    if (this.walkOwner === 'follow') this.haltWalk();
    this.following = undefined;
    this.followAim = undefined;
    this.send({ tag: 'follow', payload: { on: false } });
    switch (reason) {
      case 'own':
        this.controller.appendChat({ kind: 'stoppedFollowing', name: following.leaderName });
        break;
      case 'lost':
        this.controller.appendChat({ kind: 'lostSightOf', name: following.leaderName });
        break;
      case 'leftGame':
      case 'fallen':
        break;
    }
    this.onStateChanged?.();
  }

  /**
   * Follows the leader after the step just taken. In view, the follower walks to a point
   * `FOLLOW_GAP_METERS` behind them along the way they last travelled, or the way they face before
   * they are seen moving in this space, aimed again once that point moves `FOLLOW_REAIM_METERS`, and
   * stands still once there behind a leader standing. Out of view, the follower takes the leader's door
   * while it waits, and the leader is lost once `FOLLOW_DOOR_MS` pass without the door taken, once
   * `FOLLOW_REACQUIRE_MS` pass through it without them in view, or at once otherwise.
   */
  private followLeader(): void {
    const following = this.following;
    const self = this.self;
    if (following === undefined || self === undefined) return;
    const leader = this.controller.entities.get(following.leaderId);
    if (leader === undefined) {
      const waitedMs = following.awaitSinceMs === undefined ? Number.POSITIVE_INFINITY : this.now() - following.awaitSinceMs;
      if (waitedMs >= (following.viaDoor === undefined ? FOLLOW_REACQUIRE_MS : FOLLOW_DOOR_MS)) this.endFollow('lost');
      else if (following.viaDoor !== undefined && this.walkOwner !== 'follow') this.walkThroughLeadersDoor(following.viaDoor);
      return;
    }
    delete following.viaDoor;
    delete following.awaitSinceMs;
    const at = leader.position;
    const last = following.lastPosition;
    const moved = last !== undefined && (last.x !== at.x || last.z !== at.z);
    if (moved) following.lastHeading = headingFromVector(at.x - last.x, at.z - last.z);
    else if (last === undefined) following.lastHeading = leader.facing;
    following.lastPosition = { x: at.x, z: at.z };
    // Under an overlay no walk goes, so the point is walked to afresh once it is gone.
    if (!this.acting) {
      this.followAim = undefined;
      return;
    }
    const behind = pointAhead(at, following.lastHeading, -FOLLOW_GAP_METERS);
    if (distance(self.position, behind) <= FOLLOW_STANDS_WITHIN_METERS) {
      if (!moved && this.walkOwner === 'follow') this.haltWalk();
      return;
    }
    // The walk to a point that has not moved goes on, and one that ended short of it, in a wall or
    // under a body, is not searched again. One ended any other way, by a correction, a door, or a leap, walks again.
    const aimHolds = this.followAim !== undefined && distance(behind, this.followAim) <= FOLLOW_REAIM_METERS;
    if (aimHolds && (this.walkOwner === 'follow' || this.predictor.walkEnded === 'short')) return;
    this.walkUnasked(() => {
      this.followAim = behind;
      this.walkWaitsForChannel = false;
      this.predictor.walkTo(behind, { within: FOLLOW_ARRIVAL_METERS, act: standStill, throughDoors: false });
    });
  }

  /** Takes the door the leader took, as a press on it does, and keeps the walk there as Follow's own. A leap under way runs on, and the door is taken after it (`walkUnasked`). */
  private walkThroughLeadersDoor(door: UseDoorMessage): void {
    this.walkUnasked(() => {
      this.pressDoor(door.sector, door.doorId);
      const walk = this.predictor.walk;
      this.followAim = walk?.kind === 'path' ? walk.destination : undefined;
    });
  }

  /**
   * Another dreamer left the player's view. The leader taking a door is followed through it, the
   * leader leaving the game ends the follow with only the line that says so, and the leader walking
   * out of view is lost.
   */
  private leaderLeft({ entityId, leftGame, door }: LeaveMessage): void {
    const following = this.following;
    if (following?.leaderId !== entityId) return;
    if (leftGame) this.endFollow('leftGame');
    else if (door === undefined) this.endFollow('lost');
    else {
      following.viaDoor = door;
      following.awaitSinceMs = this.now();
      this.followAim = undefined;
      this.walkThroughLeadersDoor(door);
    }
  }

  /** The pointer was lost, or the world gave up the input: a held press and a steer stop, a walk along a path goes on, and a held stick steers again from the next tick. */
  letGo(): void {
    // A finger's press still to resolve drops no ring of its own, so the ring of the walk under way stays.
    if (this.hold?.tookOver === true) this.controller.renderSurface.liftPressMarker();
    this.hold = undefined;
    if (this.predictor.walk?.kind === 'steer') this.predictor.stop();
  }

  /**
   * A held press that has taken over lets go, and a finger's still to resolve is left as it is, so it
   * acts as it lifts, rests, or slides, whatever moved the player meanwhile.
   */
  private letGoOfResolved(): void {
    if (this.hold?.tookOver === true) this.letGo();
  }

  /**
   * Stands the player still where they are, for a request the server judges there: every held press
   * that has taken over let go, the walk under way stopped, and the report the heartbeat holds back sent.
   */
  private settleMovement(): void {
    this.letGoOfResolved();
    this.halt();
    this.predictor.flush();
  }

  /** Whether the player leaps, an ability's walk that runs on whatever else asks. */
  private get leaping(): boolean {
    return this.predictor.walk?.kind === 'leap';
  }

  /**
   * Starts a walk no input of the player's asks for now (the pickup queue moving on, Follow, or the
   * queue taking up its next nightmare), and answers whether it did. Nothing automatic cuts a leap
   * short, so while one runs this starts nothing, and the walk's owner starts it again on a tick after
   * the leap lands.
   */
  private walkUnasked(start: () => void): boolean {
    if (this.leaping) return false;
    start();
    return true;
  }

  /** How the player's own body stands, as their own posture last said: `undefined` standing with drawn hands. */
  get ownPosture(): Posture | undefined {
    return this.self?.posture;
  }

  /** Whether the player's own body holds a pose. */
  private get posed(): boolean {
    return this.ownPosture?.pose !== undefined;
  }

  /** Whether the player's own body holds a pose, or the scene still draws it posed or standing up out of one, which holds every walk still. */
  private get posedOrDrawnPosed(): boolean {
    const selfId = this.controller.selfId;
    return this.posed || (selfId !== undefined && this.controller.renderSurface.drawnPosed(selfId));
  }

  /**
   * A posed body never walks. The first tick a walk would move it sends `stand` instead, whatever
   * started the walk, and the walk waits through the stand-up. A seated player's names the entry of
   * their place they step off onto, the one nearest where the walk heads (`exitToward`). Without a
   * posture frame that stands them in `STAND_RESEND_MS`, it sends `stand` again, so a lost one never
   * strands the walk.
   */
  private standToWalk(): void {
    const walk = this.predictor.walk;
    if (!this.posed || walk === undefined || walk.kind === 'leap' || !this.acting) return;
    if (this.standSentAtMs !== undefined && this.now() - this.standSentAtMs < STAND_RESEND_MS) return;
    const self = this.self;
    if (self === undefined) return;
    this.sendStand(this.exitToward(whereWalkHeads(walk, self.position)));
  }

  /**
   * Stands the player up, a seated one onto `exit` where given and the server finds it reached, and
   * else onto their seat's exit. The posture frame that answers says which (`settleSeat`).
   */
  private sendStand(exit?: { index: number }): void {
    this.send({ tag: 'stand', payload: exit === undefined ? {} : { entry: exit.index } });
    this.standSentAtMs = this.now();
  }

  /**
   * Emotes. The server plays it and says its line in chat. Every emote says a line, so it spends the
   * speaking pace, and past the pace the chat says the player speaks too fast and nothing is sent:
   * `false` tells a chat field to keep the line.
   *
   * An emote that holds a pose first turns the player where the pose's body would not fit the way they
   * face (`roomToPose`), standing them up before that turn while they hold a pose. It then settles
   * movement, so the report carries the facing the pose is asked at. Where the body fits no way,
   * nothing is sent and no pace is spent, and the player is told so over their head. A gesture only
   * sends the report the heartbeat holds back, so the walk goes on. Nothing is sent while a door's
   * answer is pending or the player drags a body, nor a pose during a leap.
   */
  emote(emoteId: Emote): boolean {
    const pose = EMOTE_POSES[emoteId];
    const self = this.self;
    if (!this.acting || self === undefined || this.predictor.doorPending || this.holding || (pose !== undefined && this.leaping)) return true;
    const facing = pose === undefined ? self.facing : this.roomToPose(pose, self);
    if (facing === undefined) {
      this.refusePose(self);
      return true;
    }
    if (!this.speechPace.spend(this.now())) {
      this.controller.appendChat({ kind: 'speakingTooFast' });
      return false;
    }
    if (pose === undefined) this.predictor.flush();
    else {
      if (facing !== self.facing) {
        if (this.posed) this.sendStand();
        this.face(facing);
      }
      // The player chose the pose, so a finger still resting lets go as a mouse's held press does, and cannot steer them up out of it.
      this.letGo();
      this.settleMovement();
      this.poseAsked = { facing, atMs: this.now() };
    }
    this.send({ tag: 'emote', payload: { emoteId } });
    return true;
  }

  /**
   * The way the player's body takes the pose: their facing, or for a body that stretches past where
   * they stand (`POSE_FOOTPRINTS`) the nearest turn of it at which the body lies clear of the space's
   * static world (`facingWithRoom`), other bodies left out, since a pose blocks nothing; `undefined`
   * where it fits no way. A pose already held keeps the facing.
   */
  private roomToPose(pose: Pose, self: ClientEntity): Heading | undefined {
    const footprint = self.people === undefined ? undefined : POSE_FOOTPRINTS[pose]?.[self.people];
    const world = this.controller.world;
    if (footprint === undefined || world === undefined || self.posture?.pose === pose) return self.facing;
    return facingWithRoom(world.collision, this.poseFrom(self), self.facing, footprint);
  }

  /**
   * Where the player's body takes a pose, and where a leap of theirs sets out: seated where the
   * client put them, on their seat's exit, which the server stands them onto first (`seatExit`),
   * else where they stand.
   */
  private poseFrom(self: ClientEntity): Point {
    const seat = this.seatOf(self.posture?.seat);
    return seat === undefined || this.seatEntry === undefined ? self.position : seatExit(seat, this.seatEntry, this.bodyTurn(self.posture)).point;
  }

  /** A pose with no room for the player's body reads so over their head, with the error cue. */
  private refusePose(self: ClientEntity): void {
    this.controller.renderSurface.showRefusal({ kind: 'noRoom', entityId: self.id });
    this.onInterfaceSound?.('ui-error');
  }

  /** Stands the player up out of their pose, with no line. Upright, it does nothing. */
  standUp(): void {
    if (this.acting && this.posed) this.sendStand();
  }

  /** Stands the player up while posed, and otherwise sits them on the floor as `/sit` does. */
  sitOrStand(): void {
    if (this.posed) this.standUp();
    else this.emote('sit');
  }

  /**
   * Puts away what the hands hold, or draws it again. The server flips the hands from however they are
   * as it arrives, so two asks flip them twice. Nothing is sent while the player's own body plays a
   * gesture, which ends on the hands as they were, nor while they attack with their hands drawn, which
   * the server puts nothing away for.
   */
  toggleSheathe(): void {
    const selfId = this.controller.selfId;
    if (!this.acting || (selfId !== undefined && this.controller.renderSurface.gesturing(selfId))) return;
    if (this.attacking && this.ownPosture?.sheathed !== true) return;
    this.send({ tag: 'sheathe', payload: {} });
  }

  /** Whether the player drags a body, as the server last said. */
  get holding(): boolean {
    const selfId = this.controller.selfId;
    return selfId !== undefined && [...this.heldBy.values()].includes(selfId);
  }

  /** Whether a swap's or a push's draw still holds the player's own body off where it stands. */
  private get drawnMoving(): boolean {
    const selfId = this.controller.selfId;
    return selfId !== undefined && this.controller.renderSurface.drawnMoving(selfId);
  }

  /**
   * What each move on the target shows now: why the server would not make it, by the `moveRefusal` rule
   * it judges with, and its cooldown, judged over one reading of the bodies, and what Follow shows by
   * `followRefusal`.
   */
  moveStates(): Record<MoveKind, MoveSpokeState> & { follow: MoveSpokeState<FollowRefusal> } {
    const state = this.moveStateNow();
    return {
      swap: this.spokeState(state, 'swap'),
      push: this.spokeState(state, 'push'),
      drag: this.spokeState(state, 'drag'),
      follow: { refusal: this.followRefusal(), readyAtMs: this.followReadyAt > this.now() ? this.followReadyAt : undefined },
    };
  }

  private spokeState(state: MoveState | undefined, kind: MoveKind): MoveSpokeState {
    const readyAtMs = kind === 'drag' ? undefined : this.moveReadyAt[kind];
    return {
      refusal: state === undefined ? 'target' : moveRefusal(state, kind),
      readyAtMs: readyAtMs !== undefined && readyAtMs > this.now() ? readyAtMs : undefined,
    };
  }

  /**
   * Swaps places with, pushes, or takes hold of the dreamer targeted, where the server would by the
   * `moveRefusal` rule it judges with. Nothing while the player cannot act or a door's answer is
   * pending, nor a drag during a leap or while a leap's answer is pending, and nothing on any refusal
   * but the target standing out of reach. Out of reach, the player walks up to them and makes the
   * move on arriving, while they are still the target, once in reach with no wall between. A push
   * with no room for the body to go says so over it and sends nothing. The report the heartbeat holds
   * back goes first, since the server judges the move where the player stands.
   */
  moveOn(kind: MoveKind): void {
    if (!this.acting || this.predictor.doorPending || (kind === 'drag' && (this.leaping || this.now() < this.awaitingLeapUntilMs))) return;
    const state = this.moveStateNow();
    const targetId = this.target;
    const target = targetId === undefined ? undefined : this.controller.entities.get(targetId);
    if (state === undefined || targetId === undefined || target === undefined) return;
    const refusal = moveRefusal(state, kind);
    if (refusal === 'reach') {
      const act = (): void => {
        if (this.target === targetId) this.moveOn(kind);
      };
      this.approachEntity(targetId, reachDistance(target.radius), act, undefined, () => this.moveReady(kind));
      return;
    }
    if (refusal !== undefined) return;
    if (kind === 'push' && this.pushLandingOf(target) === undefined) {
      this.controller.renderSurface.showRefusal({ kind: 'noRoom', entityId: targetId });
      this.onInterfaceSound?.('ui-error');
      return;
    }
    this.predictor.flush();
    this.send(moveRequest(kind, targetId));
  }

  /** Whether the target stands where the move reaches them: in touch, with no wall between. */
  private moveReady(kind: MoveKind): boolean {
    const state = this.moveStateNow();
    const refusal = state === undefined ? undefined : moveRefusal(state, kind);
    return refusal !== 'reach' && refusal !== 'wall';
  }

  /** What `moveRefusal` judges a move on the target by, as the client draws the bodies; `undefined` before the player's own body is known. */
  private moveStateNow(): MoveState | undefined {
    const self = this.self;
    if (self === undefined) return undefined;
    const target = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    const holders = new Set(this.heldBy.values());
    const { collision, npcs } = this.lineObstacles(self);
    return {
      mover: { id: self.id, ...self.position, pose: self.posture?.pose, fallen: this.fallen, holding: holders.has(self.id) },
      now: this.now(),
      readyAt: this.moveReadyAt,
      target:
        target === undefined
          ? undefined
          : {
              id: target.id,
              kind: target.kind === 'peer' ? 'player' : target.kind,
              ...target.position,
              radius: target.radius,
              fallen: target.condition === 'fallen',
              seated: target.posture?.pose === 'seated',
              held: this.heldBy.has(target.id),
              holding: holders.has(target.id),
            },
      clearLine: (from, to) => collision !== undefined && isLegalMove(collision, from, to, SOMNIO_CONSTANTS.playerSlimRadius, npcs),
    };
  }

  /** What a straight line the player's body would pass along is judged against: the space's collision, `undefined` until the world loads, when no line is clear, and the NPCs where the client draws them. */
  private lineObstacles(self: ClientEntity): { collision: SpaceCollision | undefined; npcs: Body[] } {
    return { collision: this.controller.world?.collision, npcs: entityBlockers(this.controller.entities.values(), self).npcs };
  }

  /**
   * Where a push from where the player stands would move the target, as the server lands it
   * (`pushLanding`): away from the player, or the way they face where the two stand on one point,
   * clear of every other dreamer and nightmare where the client draws them.
   */
  private pushLandingOf(target: ClientEntity): Point | undefined {
    const self = this.self;
    const world = this.controller.world;
    if (self === undefined || world === undefined) return undefined;
    const { npcs } = entityBlockers(this.controller.entities.values(), self);
    const bodies = [...this.controller.entities.values()].flatMap((entity) =>
      entity.id === self.id || entity.id === target.id || entity.kind === 'npc' || entity.kind === 'summon' || drivenOff(entity)
        ? []
        : [{ ...entity.position, radius: entity.radius }],
    );
    return pushLanding(world.collision, npcs, bodies, self.position, target.position, self.facing);
  }

  /**
   * Lets go of the body the player drags, whatever they target. It is no move, so nothing judges it.
   * Unlike `letGo`, which lets go of a press, it is asked for only by the player's own choice.
   */
  releaseHold(): void {
    if (this.holding) this.send({ tag: 'drag', payload: { on: false } });
  }

  /** Forgets each hold neither of whose ends is in view, of which the server tells no more. */
  private forgetHoldsOutOfView(): void {
    for (const [heldId, holderId] of this.heldBy) {
      if (this.controller.entities.has(heldId) || this.controller.entities.has(holderId)) continue;
      this.heldBy.delete(heldId);
      this.controller.renderSurface.showHold(heldId, undefined);
    }
  }

  /**
   * Holds the player's facing as it is, whatever the cursor or the target, so an emote chosen now
   * plays the way they face; `false` lets it follow them again.
   */
  holdFacing(held: boolean): void {
    this.heldFacing = held ? this.self?.facing : undefined;
  }

  /** Walk on or off, said in chat. It holds across spaces until the session ends. */
  toggleWalk(): void {
    this.walking = !this.walking;
    this.controller.appendChat({ kind: this.walking ? 'walking' : 'running' });
    this.onStateChanged?.();
  }

  private get ownEffects(): EffectId[] {
    return this.effectsOf(this.controller.selfId).map(({ effectId }) => effectId);
  }

  /** Whether a swing of the player's hand that lands gives Balance back, as the server settles it: not one freed of Balance (`swingFreed`), nor while an effect keeps it from coming back. */
  private givesBalanceBack(hand: Hand): boolean {
    const effects = this.ownEffects;
    return !swingFreed(hand, this.footing, this.build.talents, effects) && !effects.some((effectId) => effect(effectId).noBalanceBack === true);
  }

  /**
   * Whether the player's own channel that a move would break runs, or a use of one waits for the
   * server's answer. A refused use gets no answer, so the wait ends with the use's own, after
   * `ABILITY_ANSWER_TIMEOUT_MS`. A channel the build lets them walk through (`moveBreaksChannel`, a
   * Moonmender's Deep Mend with Unhurried) holds no walk still.
   */
  private get channelUnderWay(): boolean {
    const selfId = this.controller.selfId;
    const own = selfId === undefined ? undefined : this.channels.get(selfId);
    return (own !== undefined && moveBreaksChannel(own.abilityId, this.build.talents)) || this.now() < this.awaitingChannelUntilMs;
  }

  /** The channel the entity has under way, as far as the server has shown it. */
  channelOf(entityId: string | undefined): ClientChannel | undefined {
    return entityId === undefined ? undefined : this.channels.get(entityId);
  }

  /**
   * Keeps an entity's channel as its frames tell it: from its start, or from the seconds left a
   * dreamer who targets its user is sent, until it lands or breaks.
   */
  private trackChannel(entityId: string, abilityId: AbilityId, phase: AbilityPhase, seconds: number | undefined): void {
    const now = this.now();
    switch (phase) {
      case 'start':
      case 'channel': {
        const known = this.channels.get(entityId);
        const startedAtMs = phase === 'channel' && known?.abilityId === abilityId ? known.startedAtMs : now;
        this.channels.set(entityId, { abilityId, startedAtMs, endsAtMs: now + (seconds ?? 0) * 1000 });
        break;
      }
      case 'done':
      case 'broken':
        this.channels.delete(entityId);
        break;
    }
    this.onStateChanged?.();
  }

  /** The telegraphs under way in view: each whose seconds still run, while its caster stands in view and is not driven off. */
  telegraphsUnderWay(): (TelegraphMessage & { endsAtMs: number })[] {
    const now = this.now();
    return [...this.telegraphs.values()].filter((telegraph) => {
      const caster = this.controller.entities.get(telegraph.casterId);
      return telegraph.endsAtMs > now && caster !== undefined && !drivenOff(caster);
    });
  }

  /** The telegraph under way that the entity cast, the one that strikes first, which its cast bar shows. */
  castOf(entityId: string | undefined): (TelegraphMessage & { endsAtMs: number }) | undefined {
    return this.telegraphsUnderWay()
      .filter((telegraph) => telegraph.casterId === entityId)
      .reduce<(TelegraphMessage & { endsAtMs: number }) | undefined>(
        (first, telegraph) => (first === undefined || telegraph.endsAtMs < first.endsAtMs ? telegraph : first),
        undefined,
      );
  }

  /** Where the player stands in the mind of the nightmare they target, while it stands not driven off: its `threat` frame, `undefined` before one comes. */
  get targetThreat(): ThreatMessage | undefined {
    const target = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    if (target === undefined || target.kind !== 'monster' || drivenOff(target)) return undefined;
    return this.threat?.monsterId === target.id ? this.threat : undefined;
  }

  /** The raise under way on the fallen dreamer, as its last snapshot states it. */
  raiseOf(entityId: string | undefined): ClientRaise | undefined {
    return entityId === undefined ? undefined : this.raises.get(entityId);
  }

  /** The name of who holds the fallen dreamer on a rope, while the holder is in view. */
  holderOf(entityId: string | undefined): string | undefined {
    const holderId = entityId === undefined ? undefined : this.heldBy.get(entityId);
    return holderId === undefined ? undefined : this.controller.entities.get(holderId)?.name;
  }

  /** Keeps a raise as its snapshots state it, until it is done or breaks. */
  private trackRaise(raising: RaisingMessage): void {
    if (raising.state !== 'holding') {
      this.raises.delete(raising.targetId);
      return;
    }
    const atMs = this.now();
    this.raises.set(raising.targetId, {
      ...raiseProgress(raising),
      healerNames: this.knownNames(raising.healerIds),
      atMs,
      endsAtMs: atMs + raising.seconds * 1000,
    });
  }

  /** The names of the entities this client knows, in order; one it does not know is left out. */
  private knownNames(entityIds: readonly string[]): string[] {
    return entityIds.flatMap((id) => this.controller.entities.get(id)?.name ?? []);
  }

  /** The effects the server last sent of an entity in view, the player included. */
  effectsOf(entityId: string | undefined): readonly ClientEffect[] {
    return (entityId === undefined ? undefined : this.heldEffects.get(entityId)) ?? [];
  }

  /**
   * What slot 1 does at the target while the player stands, by the same `engageAction` rule the
   * server judges with; `undefined` for nothing.
   */
  engageAction(): EngageAction | undefined {
    const target = this.standingTarget();
    return target === undefined ? undefined : engageAction(engageKind(target), this.progression.role, this.inventory.equipped, this.quests.active);
  }

  /** What keeps slot 1 from attacking the target, a nightmare, by the `attackRefusal` rule `engageAction` reads; `undefined` at anything else. */
  attackRefusal(): AttackRefusal | undefined {
    const target = this.standingTarget();
    return target === undefined || engageKind(target) !== 'nightmare' ? undefined : attackRefusal(this.inventory.equipped, this.quests.active);
  }

  /** The target while the player stands. */
  private standingTarget(): ClientEntity | undefined {
    return this.fallen || this.target === undefined ? undefined : this.controller.entities.get(this.target);
  }

  /** Whether slot 1 can be switched on. */
  get engageable(): boolean {
    return this.engageAction() !== undefined;
  }

  /** Whether slot 1 is on as Attack, which keeps drawn hands drawn. */
  get attacking(): boolean {
    return this.engaged && this.engageAction() === 'attack';
  }

  /** Slot 1 on or off. On only while `engageable`, and it never walks the player toward the target. */
  toggleEngage(): void {
    if (this.engaged) {
      this.send({ tag: 'engage', payload: { on: false } });
      this.stopEngaging();
    } else if (this.engageable) {
      this.engaged = true;
      this.send({ tag: 'engage', payload: { on: true } });
      this.markTarget();
      this.onStateChanged?.();
    }
  }

  /** What the set the player wears changes in their abilities, as the server reads it (`countingSetBonuses`), kept until the next `inventory` or `progression` frame. */
  get setBonuses(): SetBonuses {
    const shown = this.shownBonuses;
    if (shown?.inventory === this.inventory && shown.progression === this.progression) return shown.bonuses;
    const { role, spec, level } = this.progression;
    const bonuses = countingSetBonuses(this.inventory.equipped, { role, spec, level });
    this.shownBonuses = { inventory: this.inventory, progression: this.progression, bonuses };
    return bonuses;
  }

  /** The abilities whose next use costs the player no Spirit, as the server judges them (`freeAbilityUses`). */
  private freeUses(): AbilityId[] {
    return freeAbilityUses(this.freeUseFacts());
  }

  /**
   * What the player's free uses are judged by, from their own frames: a Creeping Dark of theirs holds
   * while its seconds run and its nightmare is still in view.
   */
  private freeUseFacts(): FreeUseFacts {
    const now = this.now();
    return {
      talents: this.build.talents,
      landedInRow: this.landedInRow,
      moonstrikes: this.moonstrikes,
      bonuses: this.setBonuses,
      boltedTarget: this.target === undefined || this.boltedAt.has(this.target),
      darkHolds: [...this.darkEndsAtMs].some(([monsterId, endsAtMs]) => now < endsAtMs && this.controller.entities.has(monsterId)),
    };
  }

  /** The player's build in use (`activeBuild`), which every rule reads their talents and their bar through, kept until the next `progression` frame. */
  get build(): Build {
    if (this.shownBuild?.progression !== this.progression)
      this.shownBuild = { progression: this.progression, build: activeBuild(progressionOf(this.progression)) };
    return this.shownBuild.build;
  }

  /** The bar in use, the abilities on slots 2 to 6 in their order, an empty place left empty. */
  get bar(): Bar {
    return this.build.bar;
  }

  /** What each slot from 2 to 6 shows, in their order: the ability on its place of the bar, or nothing for an empty one. */
  abilitySlots(): (AbilitySlotState | undefined)[] {
    const now = this.now();
    const running = (span: CooldownSpan | undefined): CooldownSpan | undefined => (span !== undefined && now < span.endsAtMs ? span : undefined);
    const global = running(this.cooldowns.global);
    const bonuses = this.setBonuses;
    return this.bar.map((abilityId) => {
      if (abilityId === undefined) return undefined;
      const own = running(this.cooldowns.abilities[abilityId]);
      const cooldown = own === undefined || (global !== undefined && global.endsAtMs > own.endsAtMs) ? global : own;
      const refusal = this.abilityRefusal(abilityId, { globalReadyAt: now, readyAt: {} });
      const rank = abilityRank(this.build, abilityId);
      return {
        abilityId,
        used: abilityAt(abilityId, this.build.talents),
        rank,
        cost: abilityCost(abilityId, bonuses),
        cooldownSeconds: abilityCooldownSeconds(abilityId, rank, bonuses),
        channelSeconds: abilityChannelSeconds(abilityId, rank, bonuses),
        refusal,
        cooldown,
      };
    });
  }

  /**
   * Why the server would not act on the ability if the player used it now, by the `abilityRefusal`
   * rule it judges with, or `undefined` when it would. The cooldowns are those the server last sent
   * unless `cooldowns` stands in for them. Before the player's own body is known, nothing would
   * receive it.
   */
  private abilityRefusal(abilityId: AbilityId, cooldowns?: { globalReadyAt: number; readyAt: Partial<Record<AbilityId, number>> }): AbilityRefusal | undefined {
    const self = this.self;
    if (self === undefined) return 'recipient';
    const target = this.target === undefined ? undefined : this.controller.entities.get(this.target);
    const state = {
      channeling: this.channels.has(self.id),
      dragging: this.holding,
      summoned: this.ownSummon() !== undefined,
      leapsFrom: this.poseFrom(self),
      // Core asks only for a leap with a recipient, so the obstacles are gathered only then.
      clearLine: (from: Point, to: Point) => {
        const { collision, npcs } = this.lineObstacles(self);
        return collision !== undefined && straightLegClear(collision, from, to, npcs);
      },
      caster: abilityBody(self, self.position),
      build: this.build,
      hands: this.inventory.equipped,
      quests: this.quests.active,
      energy: this.energy,
      bonuses: this.setBonuses,
      freeUses: this.freeUses(),
      now: this.now(),
      ...(cooldowns ?? {
        globalReadyAt: Math.max(this.cooldowns.global?.endsAtMs ?? 0, this.awaitingUseUntilMs),
        readyAt: Object.fromEntries(Object.entries(this.cooldowns.abilities).map(([id, span]) => [id, span.endsAtMs])),
      }),
    };
    return abilityRefusal(state, abilityId, target === undefined ? undefined : abilityBody(target, target.position));
  }

  /**
   * Uses the ability, when the server would act on it. The server judges it where the player last
   * stood, so the report the heartbeat holds back goes first. The global cooldown starts here too.
   * No ability is used again until the server's `cooldowns` answer, or for `ABILITY_ANSWER_TIMEOUT_MS`
   * without one, so a second press inside the round trip sends nothing. A leap waits for the
   * server's yes, the player's own `ability` frame. A channel breaks once the player moves, unless
   * their build lets them walk through it (`moveBreaksChannel`), so the walk under way, a held press's
   * steer included, waits until it lands or breaks and then goes on. A new press ends that walk, and
   * the walk it makes breaks the channel. A use the player's Spirit
   * is short of says so over their head, with the error cue.
   */
  useAbility(abilityId: AbilityId): void {
    const refusal = this.abilityRefusal(abilityId);
    if (refusal === 'cost' && !this.predictor.doorPending) {
      const self = this.self;
      if (self !== undefined) this.controller.renderSurface.showRefusal({ kind: 'noSpirit', entityId: self.id });
      this.onInterfaceSound?.('ui-error');
    }
    if (refusal !== undefined || this.predictor.doorPending) return;
    this.predictor.flush();
    // A channel the build lets the player walk through holds no walk still, since the server breaks it on no move.
    const channels = ability(abilityId).channelSeconds !== undefined && moveBreaksChannel(abilityId, this.build.talents);
    if (channels) this.walkWaitsForChannel = true;
    this.send({ tag: 'useAbility', payload: { abilityId } });
    const now = this.now();
    this.cooldowns = { ...this.cooldowns, global: { startedAtMs: now, endsAtMs: now + GLOBAL_COOLDOWN_SECONDS * 1000, global: true } };
    this.awaitingUseUntilMs = now + ABILITY_ANSWER_TIMEOUT_MS;
    if (channels) this.awaitingChannelUntilMs = this.awaitingUseUntilMs;
    if (ability(abilityId).does.kind === 'leap') this.awaitingLeapUntilMs = this.awaitingUseUntilMs;
    this.onStateChanged?.();
  }

  /** The player's own leap, once the server has taken it: toward its recipient where the client draws it now. */
  private leapOnAnswer(abilityId: AbilityId, targetId: string | undefined): void {
    const { does, range } = ability(abilityId);
    if (does.kind !== 'leap') return;
    this.awaitingLeapUntilMs = 0;
    if (targetId === undefined) return;
    const recipient = this.controller.entities.get(targetId);
    if (recipient !== undefined) this.predictor.leapAt(abilityBody(recipient, recipient.position), range, does.metersPerSecond);
  }

  private stopEngaging(): void {
    this.engaged = false;
    this.markTarget();
    this.onStateChanged?.();
  }

  /**
   * Acts on `entityId` from now on, or on nothing, marks it, and tells the server when that is a
   * change. Slot 1 kept on across the change is switched on again after the `target`, since the
   * server may have switched it off at the old target, a nightmare driven off, before this client
   * learned of it.
   */
  select(entityId: string | undefined): void {
    if (entityId === this.target) return;
    // The walk toward a body is for acting on it as the target, so another target ends it, as it does the walk held back for a leap.
    if (this.approach !== undefined && this.approach.entityId !== entityId) this.endApproach();
    this.takenUpInLeap = undefined;
    this.targetHealth = undefined;
    this.target = entityId;
    // A target is never lined up behind itself.
    if (entityId !== undefined) this.dequeue(entityId);
    this.engaged &&= this.engageable;
    this.send({ tag: 'target', payload: entityId === undefined ? {} : { targetId: entityId } });
    if (this.engaged) this.send({ tag: 'engage', payload: { on: true } });
    this.markTarget();
    this.onStateChanged?.();
  }

  /** Clears the target and the queue behind it. */
  clearTarget(): void {
    this.clearQueue();
    this.select(undefined);
  }

  /** The player's own summon while it stands in their view, which it always does beside them. */
  private ownSummon(): ClientEntity | undefined {
    const selfId = this.controller.selfId;
    return [...this.controller.entities.values()].find((entity) => entity.kind === 'summon' && entity.ownerId === selfId);
  }

  /** The player's own Shade while it stands in their view: the share of its health, and whether it has fallen. */
  get shade(): ShadeState | undefined {
    const summon = this.ownSummon();
    if (summon === undefined) return undefined;
    return { health: this.healthShareOf(summon), fallen: summon.condition === 'fallen' };
  }

  /**
   * The share of its health the server last sent for the target, or `undefined` before it has. The
   * server sends none of the player's own, so when they target themselves it comes from their own pools.
   */
  vitalsOf(entityId: string): number | undefined {
    if (entityId !== this.controller.selfId) return entityId === this.target ? this.targetHealth : undefined;
    if (!this.seen.energy || entityId !== this.target) return undefined;
    return poolShare(this.energy.healthCurrent, this.energy.healthMax);
  }

  /**
   * The share every bar of an entity's health is filled to, whose band (`conditionOf`) is the bar's
   * color: none for a body that lies fallen, whatever share came last, and else at least a
   * hundredth, so nobody standing shows an empty bar.
   */
  healthShareOf(entity: ClientEntity): number {
    return entity.condition === 'fallen' ? 0 : Math.max(0.01, this.knownHealthShare(entity));
  }

  /** The best share of its health the client knows of an entity: the player's own from their pools, the target's and their Shade's from `vitals`, a dreamer's near them from `nearbyVitals`, and anyone else's the middle of its condition's band. */
  private knownHealthShare(entity: ClientEntity): number {
    if (entity.id === this.controller.selfId && this.seen.energy) return poolShare(this.energy.healthCurrent, this.energy.healthMax);
    if (entity.id === this.target && this.targetHealth !== undefined) return this.targetHealth;
    if (entity.id === this.summonVitals?.entityId) return this.summonVitals.health;
    return this.nearbyHealth.get(entity.id) ?? conditionMidpoint(entity.condition);
  }

  private openServicePanel(carrier: ServiceCarrier): void {
    if (this.servicePanel?.id === carrier.id) return;
    this.servicePanel = carrier;
    this.askGoods();
    if (carrier.service === 'chest') this.send({ tag: 'openChest', payload: { carrierId: carrier.id } });
    this.onInterfaceSound?.(carrier.service === 'chest' ? 'ui-chest-open' : 'ui-open');
    this.onStateChanged?.();
  }

  /** Closes the carrier's panel, `byPlayer` when the player asked for it, rather than the game. */
  closeServicePanel(byPlayer = false): void {
    const { servicePanel: closed } = this;
    if (closed === undefined) return;
    this.servicePanel = undefined;
    if (byPlayer) this.onInterfaceSound?.(closed.service === 'chest' ? 'ui-chest-close' : 'ui-close');
    this.onStateChanged?.();
  }

  /** The panel belongs to standing at the carrier: walking out of speaking distance closes it, as the server would drop a request from there. */
  private closeServicePanelBeyondSpeakingDistance(): void {
    const self = this.self;
    const carrier = this.servicePanel;
    if (carrier === undefined) return;
    if (self === undefined || !withinSpeakingDistance(self.position, carrier.position)) this.closeServicePanel();
  }

  private handleOwnCondition(condition: Condition): void {
    if (condition === 'fallen') {
      this.servicePanel = undefined;
      // The server ends a quest shared with a dreamer as they fall.
      this.offer = undefined;
      // Falling switches slot 1 off here as it does on the server, which sends no frame to say so.
      this.engaged = false;
      this.clearQueue();
      this.clearPickupQueue();
      this.pickupsAsked.clear();
      this.endFollow('fallen');
      this.markTarget();
      this.controller.appendChat({ kind: 'fell' });
    } else {
      // Standing again without an `enterSpace` means a raise came first, and the `wake` was dropped.
      this.waking = false;
      if (this.seen.inventory) this.tellGearWorn();
    }
    this.onStateChanged?.();
  }

  /**
   * Keeps what each worn piece had left before it wore, until the player is told (`tellGearWorn`). A
   * piece put on or repaired counts as told as it is. One of a player who joins fallen counts as it was
   * before that fall. Each `inventory` frame keeps the higher of the two, so neither which frame wore
   * the gear matters nor whether it came before the fall or after.
   */
  private keepConditions(): void {
    const fallen = this.fallen ? WEAR.fall : 0;
    this.conditionsTold = new Map(
      Object.values(this.inventory.equipped).map((item) => {
        const condition = itemCondition(item);
        return [item.id, Math.max(condition, this.conditionsTold.get(item.id) ?? condition + fallen)];
      }),
    );
  }

  /** Says once what the player's last fall, and giving up after it, wore out or nearly so, as they stand again. */
  private tellGearWorn(): void {
    const worn = Object.values(this.inventory.equipped);
    const crossed = (item: ItemInstance, threshold: number): boolean => itemCondition(item) <= threshold && (this.conditionsTold.get(item.id) ?? 0) > threshold;
    const gone = worn.filter((item) => crossed(item, 0));
    const low = worn.filter((item) => itemCondition(item) > 0 && crossed(item, WEAR.warnAt));
    this.conditionsTold = new Map(worn.map((item) => [item.id, itemCondition(item)]));
    if (gone.length > 0 || low.length > 0) this.onGearWorn?.({ gone, low });
  }

  /**
   * Lets go of a press whose `pointerup` a hidden page would never see, and resets the tick clock
   * so the next tick measures no elapsed time, as a session's first tick does. A pending door
   * stays pending, since the server is still answering it.
   */
  handleVisibilityLoss(): void {
    this.letGo();
    this.predictor.reset();
  }

  /** What lies under the cursor, which the player faces on a fine pointer while their facing is free: a body's feet, the ground, or nothing over their own body. */
  faceCursorAt(point: Point | undefined): void {
    this.cursorFacing = point;
  }

  get facesCursor(): boolean {
    return this.facingFree && !this.coarsePointer;
  }

  /**
   * What the player faces. A body holding a pose other than a sit faces nothing, so it never turns on
   * the spot. While the emote wheel holds the facing, they face that way, and while they wait for a
   * pose they asked for, the way it was asked at (`poseFacing`). Standing at a thing they handle, they
   * face it. Otherwise, while the gaze is locked, they face their target where it is drawn: a nightmare
   * always, and another dreamer or an NPC only on a tick they do not travel. While the facing is free,
   * they face the cursor on a fine pointer.
   *
   * Failing those they face nothing, so they face the way they walk and keep their facing while they
   * stand. A freed finger has no cursor, so it faces the walk. A sitter's facing is their look, which
   * their head follows and their body turns toward (`turnToLook`).
   */
  private lookAt(travelling: boolean): Point | undefined {
    if (this.posed && !looksAround(this.ownPosture?.pose)) return undefined;
    const self = this.self;
    const held = this.heldFacing ?? this.poseFacing;
    if (held !== undefined && self !== undefined) return pointAhead(self.position, held, 1);
    if (this.handling !== undefined && !travelling) return this.handling.position;
    const gaze = this.gazeTarget;
    if (gaze !== undefined && (gaze.kind === 'monster' || !travelling)) return gaze.position;
    // A finger's or a pen's press still to resolve turns no one, though the cursor it moves is kept.
    return this.facesCursor && !this.pressUnresolved ? this.cursorFacing : undefined;
  }

  /**
   * Turns a sitter's body by quarter turns toward what they look at, once the look lies past the
   * neck's reach by `TURN_HYSTERESIS_DEGREES`. It asks for the turn their place or a floor sit gives
   * their legs room for (`PlacedSeat.turns`, `floorSitTurns`) whose way lies nearest the look, and only
   * where that lies nearer than the way the body faces. The turn asked counts as the body's until its
   * posture frame comes or `TURN_ANSWER_TIMEOUT_MS` passes, so a sweep of the cursor asks once. A chair
   * and an armchair never turn, so the head alone follows.
   */
  private turnToLook(): void {
    const self = this.self;
    const posture = self?.posture;
    if (self === undefined || posture === undefined || !this.acting || !looksAround(posture.pose)) return;
    const seat = posture.pose === 'seated' ? this.seatOf(posture.seat) : undefined;
    const base = seat?.facing ?? posture.facing;
    const world = this.controller.world;
    if (base === undefined || world === undefined) return;
    const turned = this.bodyTurn(posture);
    const away = (quarters: number): number => Math.abs(angularDistance(turnedFacing(base, quarters), self.facing));
    if (away(turned) <= HEAD_LOOK.limitDegrees + TURN_HYSTERESIS_DEGREES) return;
    const turns = seat?.turns ?? floorSitTurns(world.collision, self.position, base);
    const nearest = [0, ...turns].reduce((best, quarters) => (away(quarters) < away(best) ? quarters : best), turned);
    if (nearest === turned) return;
    this.send({ tag: 'turn', payload: { quarters: nearest } });
    this.turnAsked = { quarters: nearest, atMs: this.now() };
  }

  /**
   * The quarters the player's body is turned on their seat or the floor: the turn last asked for
   * until its posture frame comes or `TURN_ANSWER_TIMEOUT_MS` passes, since the server may hold it
   * already, else the posture's.
   */
  private bodyTurn(posture: Posture | undefined): number {
    const asked = this.turnAsked;
    return asked !== undefined && this.now() - asked.atMs < TURN_ANSWER_TIMEOUT_MS ? asked.quarters : (posture?.turn ?? 0);
  }

  /**
   * The facing a pose was asked at, held until the posture frame that answers it, so the body poses
   * the way its report said, which the server holds while it is posed. A walk lets it go, and so does
   * `POSE_ANSWER_TIMEOUT_MS` with no answer.
   */
  private get poseFacing(): Heading | undefined {
    const asked = this.poseAsked;
    if (asked === undefined || this.predictor.walk !== undefined || this.now() - asked.atMs >= POSE_ANSWER_TIMEOUT_MS) return undefined;
    return asked.facing;
  }

  /**
   * Applies one wheel event.
   *
   * Both the sign and the *scale* have to be converted. Negated because the DOM's positive `deltaY`
   * scrolls down while the zoom's convention is positive for up; rescaled because a DOM pixel delta
   * is ~30x the notch-scale delta `PLAYER_ZOOM`'s gain is tuned against. `deltaMode`
   * matters too — Firefox reports lines where Chrome reports pixels.
   */
  applyScrollZoom(deltaY: number, deltaMode = 0): boolean {
    return this.zoom.applyScroll(-wheelDeltaToZoomDelta(deltaY, deltaMode));
  }

  /** Applies one step of a pinch whose fingers moved `ratio` times as far apart: spreading them magnifies. */
  applyPinchZoom(ratio: number): boolean {
    return this.zoom.applyPinch(ratio);
  }

  /**
   * Says a chat line plainly, or as the whisper or yell its command names. The text is capped in
   * **UTF-8 bytes**, not code units: the server rejects on byte length, so a string of 200 emoji
   * passes a `.length <= 256` check and is then refused. An unknown command sends nothing and is answered in chat.
   *
   * An emote command emotes, and a move command moves the dreamer targeted, though `/drag` lets go
   * instead while the player drags a body. `/follow` follows the dreamer targeted, or stops following
   * while the player follows someone. `/stand` stands the player up, and `/emotes` lists the emotes in chat.
   *
   * A line past `SPEECH_PACE` is not sent either, an emote's included: chat says
   * the player speaks too fast, and `false` tells the field to keep the line. Every other line is
   * taken, `true`.
   */
  submitChat(rawText: string): boolean {
    const self = this.self;
    if (this.controller.connectionState !== 'attached' || self === undefined) return true;
    const input = parseChatInput(rawText);
    if (input === undefined) return true;
    if ('unknownCommand' in input) {
      this.controller.appendChat({ kind: 'unknownCommand', command: input.unknownCommand, finger: this.coarsePointer });
      return true;
    }
    if ('listEmotes' in input) {
      this.controller.appendChat({ kind: 'emoteList', finger: this.coarsePointer });
      return true;
    }
    if ('stand' in input) {
      if (this.takeMovement('press')) this.standUp();
      return true;
    }
    if ('emote' in input) return !this.takeMovement('press') || this.emote(input.emote);
    if ('move' in input) {
      if (!this.takeMovement('press')) return true;
      if (input.move === 'drag' && this.holding) this.releaseHold();
      else this.moveOn(input.move);
      return true;
    }
    if ('follow' in input) {
      if (this.following !== undefined) this.stopFollowing();
      else if (this.takeMovement('follow')) this.startFollow();
      return true;
    }
    if (!this.speechPace.spend(this.now())) {
      this.controller.appendChat({ kind: 'speakingTooFast' });
      return false;
    }
    const text = truncateToUTF8Bytes(input.text, PROTOCOL_BYTE_CAPS.say);
    this.send({ tag: 'clientSay', payload: { text, kind: input.kind } });
    this.controller.appendChat({
      kind: 'spokenByOwn',
      senderName: this.controller.selfDisplayName,
      message: text,
      speech: input.kind,
    });
    const lines = wrapSpeech(text, (line) => this.measureText(line, input.kind));
    this.controller.renderSurface.showSpeechBubble({
      entityId: self.id,
      source: self.position,
      lines,
      lifetimeMs: speechReadSeconds(text) * 1000,
      kind: input.kind,
      clarity: 1,
    });
    return true;
  }

  /** Says the purse's coins in the chat. */
  tellPurse(): void {
    if (this.controller.connectionState !== 'attached') return;
    this.controller.appendChat({ kind: 'purseBalance', coins: this.inventory.coins });
  }

  /**
   * Wears an item in `slot`, or in the slot the server chooses for it; from the bag, whatever that
   * slot wore takes its place there, and a worn bracelet or weapon changes slots with the other's.
   * Nothing while a fight or a fall keeps the player from it (`refuseGearChange`).
   */
  equip(itemId: string, slot?: EquipSlot): void {
    const { role, spec, level } = this.progression;
    if (this.controller.connectionState !== 'attached' || this.refuseGearChange(equipItem(this.inventory, role, spec, level, itemId, slot))) return;
    this.send({ tag: 'equip', payload: { itemId, ...(slot === undefined ? {} : { slot }) } });
  }

  /** Puts what the slot wears into the bag, which a full bag refuses as the server does, and a fight or a fall too (`refuseGearChange`). */
  unequip(slot: EquipSlot): void {
    const { role, spec, level } = this.progression;
    if (this.controller.connectionState !== 'attached' || !bagHasRoom(this.inventory)) return;
    if (this.refuseGearChange(unequipItem(this.inventory, role, spec, level, slot))) return;
    this.send({ tag: 'unequip', payload: { slot } });
  }

  /** Moves an item to a place in the bag, a worn one put away there, as `moveItem` rules it on both sides, unless a fight or a fall keeps the player from it (`refuseGearChange`). */
  moveItem(itemId: string, place: number): void {
    const { role, spec, level } = this.progression;
    const moved = moveItem(this.inventory, role, spec, level, itemId, place);
    if (this.controller.connectionState !== 'attached' || moved === undefined || this.refuseGearChange(moved)) return;
    this.send({ tag: 'moveItem', payload: { itemId, place } });
  }

  /**
   * Whether a fight or a fall keeps the player from changing what they wear to what `after` wears,
   * which is then said in chat with the error cue. The bag is theirs to sort in both.
   */
  private refuseGearChange(after: Inventory | undefined): boolean {
    const refusal = after === undefined ? undefined : gearRefusal(this.inventory, after, this.inFight, this.fallen);
    if (refusal === undefined) return false;
    this.controller.appendChat({ kind: 'gearRefused', refusal });
    this.onInterfaceSound?.('ui-error');
    return true;
  }

  /**
   * Throws an item the player carries or wears to the ground (`throwToward`). A worn item leaves its
   * slot as it goes, so a full bag does not keep it, but a fight or a fall does (`refuseGearChange`).
   */
  dropItem(itemId: string, toward?: Point): void {
    if (this.controller.connectionState !== 'attached' || droppableItem(this.inventory, itemId) === undefined) return;
    if (this.refuseGearChange(withoutItem(this.inventory, itemId))) return;
    this.throwToward(toward, (heading) => ({ tag: 'dropItem', payload: { itemId, heading } }));
  }

  /** Throws `amount` of the player's coins to the ground in one pile (`throwToward`): a whole number, from 1 to all in their purse. */
  dropCoins(amount: number, toward?: Point): void {
    if (droppableCoins(this.inventory, amount)) this.throwToward(toward, (heading) => ({ tag: 'dropCoins', payload: { amount, heading } }));
  }

  /**
   * Sends a throw toward `toward`, else the way the player faces. They face the throw until the next
   * tick's facing rule turns them. The held-back report goes first, since the server throws from where
   * it judges they stand. A fallen player throws nothing, and neither does one who drags a body.
   */
  private throwToward(toward: Point | undefined, request: (heading: Heading) => SomnioMessage): void {
    const self = this.self;
    if (this.controller.connectionState !== 'attached' || this.fallen || this.holding || self === undefined || this.predictor.doorPending) return;
    if (toward !== undefined) self.facing = facingToward(self.position, toward, self.facing);
    this.predictor.flush();
    this.send(request(self.facing));
  }

  /**
   * Uses one of a stack in the bag up where the player stands: a firework, which they light only under
   * the open sky, and are told so anywhere else. The held-back report goes first, since the server lights
   * it where it judges they stand. A fallen player lights none, and neither does one who drags a body.
   */
  useItem(itemId: string): void {
    const item = this.inventory.bag.find((bagged) => bagged.item.id === itemId)?.item;
    if (this.controller.connectionState !== 'attached' || this.fallen || this.holding || this.predictor.doorPending) return;
    if (item === undefined || baseItem(item.baseId).use === undefined) return;
    if (this.controller.world?.underSky !== true) {
      this.controller.appendChat({ kind: 'openSkyOnly' });
      this.onInterfaceSound?.('ui-error');
      return;
    }
    this.predictor.flush();
    this.send({ tag: 'useItem', payload: { itemId } });
  }

  /** Takes the quest on from the carrier whose panel is open. */
  acceptQuest(questId: QuestOrBountyId): void {
    if (this.servicePanel !== undefined) this.send({ tag: 'acceptQuest', payload: { carrierId: this.servicePanel.id, questId } });
  }

  /** Turns the quest in at the carrier whose panel is open. */
  turnInQuest(questId: QuestOrBountyId): void {
    if (this.servicePanel !== undefined) this.send({ tag: 'turnInQuest', payload: { carrierId: this.servicePanel.id, questId } });
  }

  abandonQuest(questId: QuestOrBountyId): void {
    this.send({ tag: 'abandonQuest', payload: { questId } });
  }

  /** Shares a quest held with the dreamers near. The server judges who is near from where the player stands, so the report the heartbeat holds back goes first. */
  shareQuest(questId: QuestOrBountyId): void {
    if (this.predictor.doorPending) return;
    this.predictor.flush();
    this.send({ tag: 'shareQuest', payload: { questId } });
  }

  /** The quest shared with the player still waiting for their answer, until its seconds to answer run out. */
  questOffer(): ClientQuestOffer | undefined {
    return this.offer !== undefined && this.now() < this.offer.endsAtMs ? this.offer : undefined;
  }

  /**
   * Takes on the quest shared with the player, or lets it go, by the offer the answer was given to:
   * one already replaced or ended is answered no more. One taken is said in chat once a `quests` frame holds it.
   */
  answerQuestOffer(offerId: number, take: boolean): void {
    const offer = this.questOffer();
    if (offer?.offerId !== offerId) return;
    this.offer = undefined;
    if (take) this.takenOffer = { questId: offer.questId, fromName: offer.fromName, endsAtMs: offer.endsAtMs };
    this.send({ tag: 'answerQuestOffer', payload: { offerId, take } });
    this.onStateChanged?.();
  }

  /**
   * Keeps a quest shared with the player in place of any before it, which the server ended as it
   * shared this one. A quest or a bounty this build does not know is not shown.
   */
  private receiveQuestOffer({ offerId, fromName, questId, definition }: QuestOfferMessage): void {
    const offer = { offerId, fromName, endsAtMs: this.now() + QUEST_OFFER_SECONDS * 1000 };
    if (isQuestId(questId)) {
      this.offer = { ...offer, questId, bounty: undefined };
    } else {
      const bounty = definition === undefined ? undefined : bountyOf(definition);
      this.offer = bounty !== undefined && bountyIdOf(bounty) === questId ? { ...offer, questId: bountyIdOf(bounty), bounty } : undefined;
    }
    this.onStateChanged?.();
  }

  /** Spends a point on the talent's next rank, which the server answers with a new `progression`. Sends nothing for a rank the rules refuse, or in a fight. */
  spendTalent(talentId: TalentId): void {
    if (this.inFight || !mayTake(this.build, talentId)) return;
    this.send({ tag: 'spendTalent', payload: { talentId } });
  }

  /** Asks the master whose panel is open to take back every talent point the player spent in their role's tree and the tree of the path in use, for `resetPrice` coins, outside a fight. */
  resetTalents(): void {
    if (this.inFight) return;
    this.purchase(
      SERVICES.filter((service) => masterRole(service) !== undefined),
      (carrierId) => ({ tag: 'resetTalents', payload: { carrierId } }),
    );
  }

  /**
   * Asks the master whose panel is open to make one of the role's paths the one in use, which the
   * server answers with a new `progression`, an `inventory` before it where a worn piece went to the
   * bag. Sends nothing for a path the rules refuse, the one in use, in a fight, or while a worn piece
   * the path may not wear has no room in the bag.
   */
  chooseSpec(spec: Spec): void {
    const progression = progressionOf(this.progression);
    if (this.servicePanel === undefined || this.inFight || progression.spec === spec || specRefusal(progression, spec) !== undefined) return;
    const stowed = stowedFor(this.inventory, progression.role, spec);
    if (stowed === undefined) return;
    const kept = new Set(Object.values(stowed.equipped).map(({ id }) => id));
    this.askedPath = { spec, stowed: Object.values(this.inventory.equipped).filter(({ id }) => !kept.has(id)) };
    this.send({ tag: 'chooseSpec', payload: { carrierId: this.servicePanel.id, spec } });
  }

  /** Puts the bar's five places, which the server answers with a new `progression`. Sends nothing in a fight, or for places the build may not put there. */
  setBar(places: Bar): void {
    if (this.inFight || !mayPlace(this.build, places)) return;
    this.send({ tag: 'setBar', payload: { places: barMessage(places) } });
  }

  /** An ability newly learned that found no empty place on the bar, while the build knows it and it is on no place yet. */
  get unplacedAbility(): AbilityId | undefined {
    const unplaced = this.unplaced;
    if (unplaced === undefined || this.bar.includes(unplaced) || !abilitiesTaught(this.build).includes(unplaced)) return undefined;
    return unplaced;
  }

  /** The goods the trader whose panel is open shows the player, and the UTC day they are of; `undefined` until his `goods` frame arrives. */
  get goods(): DayGoods | undefined {
    return this.shownGoods?.carrierId === this.servicePanel?.id ? this.shownGoods : undefined;
  }

  /** Asks the trader whose panel is open for his goods of the day. */
  private askGoods(): void {
    const carrier = this.servicePanel;
    if (carrier?.service === 'shopkeeper') this.send({ tag: 'askGoods', payload: { carrierId: carrier.id } });
  }

  /** Asks the shopkeeper whose panel is open to sell one of his goods, by its id there. */
  buy(itemId: string): void {
    this.purchase(['shopkeeper'], (carrierId) => ({ tag: 'buy', payload: { carrierId, itemId } }));
  }

  /** Asks the market keeper whose panel is open to sell `count` of a ware. */
  buyWare(baseId: string, count: number): void {
    this.purchase(['market'], (carrierId) => ({ tag: 'buyWare', payload: { carrierId, baseId, count } }));
  }

  /** Asks the smith or the shopkeeper whose panel is open to repair the worn item named, or everything worn. */
  repair(itemId?: string): void {
    this.purchase(['smith', 'shopkeeper'], (carrierId) => ({ tag: 'repair', payload: { carrierId, ...(itemId === undefined ? {} : { itemId }) } }));
  }

  /** Buys the shelf of the chest whose panel is open, counted from 0, which must be the first the account does not own. */
  buyShelf(shelf: number): void {
    this.purchase(['chest'], (carrierId) => ({ tag: 'buyShelf', payload: { carrierId, shelf } }));
  }

  /** Whether purchases are locked, from one until a moment after its answer: a good, a ware, a repair, a shelf, or a reset of talents. */
  tradeLocked(): boolean {
    return this.now() < this.tradeLockedUntilMs;
  }

  /** Asks the carrier whose panel is open for a purchase, while it offers one of `services` and no purchase holds the lock, which this one then takes. */
  private purchase(services: readonly Service[], request: (carrierId: string) => SomnioMessage): void {
    const carrier = this.servicePanel;
    if (carrier?.service === undefined || !services.includes(carrier.service) || this.tradeLocked()) return;
    this.send(request(carrier.id));
    this.tradeLockedUntilMs = this.now() + TRADE_ANSWER_TIMEOUT_MS;
    this.onStateChanged?.();
  }

  /** Asks the shopkeeper whose panel is open to buy an item from the bag, whatever other trade is under way. */
  sell(itemId: string): void {
    const carrier = this.servicePanel;
    if (carrier?.service !== 'shopkeeper' || sellableItem(this.inventory, itemId) === undefined) return;
    this.askForItem(itemId, { tag: 'sell', payload: { carrierId: carrier.id, itemId } });
  }

  /** Asks the shopkeeper whose panel is open to sell back an item the player sold him. */
  buyBack(itemId: string): void {
    const carrier = this.servicePanel;
    if (carrier?.service === 'shopkeeper') this.send({ tag: 'buyBack', payload: { carrierId: carrier.id, itemId } });
  }

  /**
   * Puts an item of the bag on a shelf of the chest whose panel is open, or moves one already in the
   * chest there, as `putInChest` rules it on both sides. Sends nothing for one that would stay where it lies.
   */
  putInChest(itemId: string, shelf: number, place?: number): void {
    const carrier = this.servicePanel;
    if (carrier?.service !== 'chest' || typeof this.chest !== 'object') return;
    const moved = putInChest(this.inventory, this.chest, itemId, shelf, place);
    if (moved === undefined || itemPlace(moved, itemId) === itemPlace(this, itemId)) return;
    this.askForItem(itemId, { tag: 'putInChest', payload: { carrierId: carrier.id, itemId, shelf, ...(place === undefined ? {} : { place }) } });
  }

  /** Takes an item out of the chest whose panel is open into the bag, as `takeFromChest` rules it on both sides. */
  takeFromChest(itemId: string, place?: number): void {
    const carrier = this.servicePanel;
    if (carrier?.service !== 'chest' || typeof this.chest !== 'object') return;
    if (takeFromChest(this.inventory, this.chest, itemId, place) === undefined) return;
    this.askForItem(itemId, { tag: 'takeFromChest', payload: { carrierId: carrier.id, itemId, ...(place === undefined ? {} : { place }) } });
  }

  /** Whether an item waits for the answer to its sale or its move to, from, or within the chest. */
  itemAsked(itemId: string): boolean {
    return this.now() < (this.itemsAsked.get(itemId)?.untilMs ?? 0);
  }

  /** Sends a sale or a chest's move of the item, unless it still waits for the answer to one. */
  private askForItem(itemId: string, request: SomnioMessage): void {
    if (this.itemAsked(itemId)) return;
    this.itemsAsked.set(itemId, { from: itemPlace(this, itemId), untilMs: this.now() + TRADE_ANSWER_TIMEOUT_MS });
    this.send(request);
  }

  /** Lets go of each item asked for that the frame just taken in moved from where it lay. */
  private settleItemsAsked(): void {
    for (const [itemId, { from }] of this.itemsAsked) if (itemPlace(this, itemId) !== from) this.itemsAsked.delete(itemId);
  }

  /** Gives up: the server answers a fallen dreamer with the `enterSpace` of the wake-point. */
  wake(): void {
    if (!this.fallen) return;
    this.waking = true;
    this.send({ tag: 'wake', payload: {} });
  }

  private dispatch(message: GameplayMessage): void {
    switch (message.tag) {
      case 'moves':
        for (const move of message.payload.moves) this.handleMove(move);
        return;
      case 'correction':
        this.predictor.correct(message.payload);
        return;
      case 'doorRefused': {
        this.predictor.releaseDoor(false);
        this.explainRefusedDoor(message.payload);
        this.onInterfaceSound?.('ui-error');
        const door = this.following?.viaDoor;
        if (door?.sector === message.payload.sector && door.doorId === message.payload.doorId) this.endFollow('lost');
        return;
      }
      case 'serverSay':
        this.handleServerSay(message.payload);
        return;
      case 'energy': {
        const before = this.seen.energy ? poolShare(this.energy.healthCurrent, this.energy.healthMax) : undefined;
        const after = poolShare(message.payload.healthCurrent, message.payload.healthMax);
        this.seen.energy = true;
        this.energy = message.payload;
        if (before !== undefined && before > HEALTH_LOW_SHARE && after <= HEALTH_LOW_SHARE && message.payload.healthCurrent > 0) {
          this.controller.renderSurface.showHealthLow();
        }
        this.onStateChanged?.();
        return;
      }
      case 'inventory': {
        const { trade, dropped, pickedUp, rewarded } = message.payload;
        const inventory = inventoryOf(message.payload);
        if (trade !== undefined) {
          // A trade is its own news: the coins it moved are not announced again.
          this.announceTrade(trade);
          // A sale and a buy-back take no lock, so neither settles a purchase still on its way.
          if (trade.kind !== 'sold' && trade.kind !== 'boughtBack') this.tradeLockedUntilMs = this.now() + TRADE_SETTLE_MS;
        } else if (dropped !== undefined) {
          this.controller.appendChat({ kind: 'dropped', contents: dropped });
          this.onInterfaceSound?.(dropped.kind === 'coins' ? 'ui-coin' : 'ui-drop');
        } else if (pickedUp !== undefined) {
          this.controller.appendChat({ kind: 'pickedUp', contents: pickedUp });
          this.onInterfaceSound?.(pickedUp.kind === 'coins' ? 'ui-coin' : 'ui-pickup');
        } else {
          const gained = message.payload.coins - this.inventory.coins;
          if (this.seen.inventory && gained > 0) this.controller.appendChat({ kind: 'coinsGained', coins: gained });
          // A turn-in's items after its coins, a line each.
          for (const contents of rewarded ?? []) this.controller.appendChat({ kind: 'rewarded', contents });
          const turnedIn = this.turningIn;
          this.turningIn = undefined;
          if (turnedIn !== undefined) {
            const items = (rewarded ?? []).flatMap((contents) => (contents.kind === 'item' ? [contents] : []));
            this.tellQuestNews({ kind: 'turnedIn', ...turnedIn, coins: gained > 0 ? gained : undefined, items });
          } else if (this.seen.inventory) this.soundEquipped(this.inventory, inventory);
        }
        this.seen.inventory = true;
        this.inventory = inventory;
        this.keepConditions();
        if (this.wokeHere) this.tellGearWorn();
        this.wokeHere = false;
        this.buyBackItems = buyBackOf(message.payload);
        this.settleItemsAsked();
        this.onStateChanged?.();
        return;
      }
      case 'goods': {
        const { carrierId, day, goods } = message.payload;
        this.shownGoods = { carrierId, day, items: goods.flatMap((good) => knownItem(good) ?? []) };
        this.onStateChanged?.();
        return;
      }
      case 'chest':
        this.chest = chestOf(message.payload) ?? 'unavailable';
        this.settleItemsAsked();
        this.onStateChanged?.();
        return;
      case 'firework':
        this.controller.renderSurface.showFirework(message.payload);
        return;
      case 'loot':
        this.loot.set(message.payload.lootId, message.payload);
        this.controller.renderSurface.showLoot(message.payload);
        return;
      case 'lootGone':
        this.loot.delete(message.payload.lootId);
        this.controller.renderSurface.removeLoot(message.payload.lootId, message.payload.taken === true);
        this.forgetPickup(message.payload.lootId);
        return;
      case 'progression': {
        const before = this.progression;
        const seen = this.seen.progression;
        this.seen.progression = true;
        const beforeBuild = this.build;
        this.progression = message.payload;
        if (seen) this.announceTalents(before, this.progression, beforeBuild);
        if (this.progression.spec !== undefined) this.pathsInUse.add(this.progression.spec);
        // The reminder ends once the server puts the ability on the bar, never on a placing it may still refuse.
        if (this.unplaced !== undefined && this.bar.includes(this.unplaced)) this.unplaced = undefined;
        this.showQuestMarkers();
        if (before.level !== this.progression.level || before.role !== this.progression.role || before.spec !== this.progression.spec) this.askGoods();
        const rose = seen && this.progression.level > before.level;
        if (rose) this.controller.appendChat({ kind: 'levelReached', level: this.progression.level });
        this.onStateChanged?.();
        const gathered = seen ? experienceBetween(before, this.progression) : 0;
        if (gathered > 0) this.onExperienceGained?.(gathered, rose ? { from: before.level, to: this.progression.level } : undefined);
        return;
      }
      case 'fight':
        this.inFight = message.payload.on;
        this.controller.renderSurface.showFight(this.inFight);
        this.onStateChanged?.();
        return;
      case 'noExperience': {
        const { monsterKind } = message.payload;
        if (isMonsterKindId(monsterKind)) this.controller.appendChat({ kind: 'noExperience', monsterKind });
        return;
      }
      case 'quests': {
        const quests = questsOf(message.payload);
        const seen = this.seen.quests;
        if (seen) this.announceQuests(this.quests, quests);
        this.seen.quests = true;
        this.quests = quests;
        // The server ends an offer of a bounty when the bounty's day ends.
        const offered = this.offer?.bounty;
        if (offered !== undefined && !quests.bounties.some(({ day }) => day === offered.day)) this.offer = undefined;
        this.showQuestMarkers();
        this.showThings(seen);
        // The server sends the quests as it turns the day, which brings new goods too.
        this.askGoods();
        this.onStateChanged?.();
        return;
      }
      case 'questOffer':
        this.receiveQuestOffer(message.payload);
        return;
      case 'questShared':
        this.controller.appendChat({ kind: 'questShared', reached: message.payload.reached });
        return;
      case 'questShareAnswer': {
        const { questId, name, outcome } = message.payload;
        if (isQuestId(questId) || isBountyId(questId)) this.controller.appendChat({ kind: 'questShareAnswer', name, questId, outcome });
        return;
      }
      case 'bountiesRanOut':
        this.controller.appendChat({ kind: 'bountiesRanOut', count: message.payload.count });
        return;
      case 'blow': {
        let edgeMends = 0;
        const selfId = this.controller.selfId;
        // An ability's blows come in the frames right after its `ability`, give nothing back, and are no swing.
        const swing = this.now() - this.ownStrikeAtMs > STRIKE_BLOWS_MS;
        // The server chooses the moment of a swing, so its slow starts when the swing is shown.
        if (message.payload.attackerId === selfId) {
          this.slowedUntilMs = this.now() + COMBAT.swingSlow.seconds * 1000;
          if (swing) {
            this.landedInRow = message.payload.hit ? this.landedInRow + 1 : 0;
            if (message.payload.hit && this.givesBalanceBack(message.payload.hand ?? 'mainHand')) this.onBalanceGivenBack?.();
            // Only the player's own path is known here, so only their own swings show Moonlit Edge.
            if (message.payload.hit) edgeMends = moonlitEdgeMends(this.build);
          }
        }
        if (selfId !== undefined) this.footing = footingAfterBlow(this.footing, message.payload, selfId, swing, this.build.talents);
        this.controller.renderSurface.showBlow(
          message.payload.attackerId,
          message.payload.targetId,
          message.payload.hit,
          message.payload.evaded === true,
          message.payload.hand,
          edgeMends,
          message.payload,
        );
        this.answerStrike(message.payload.attackerId, message.payload.targetId);
        this.tellFreeFacing(message.payload);
        return;
      }
      case 'blowFlung':
        this.controller.renderSurface.showBlowFlung(message.payload.attackerId, message.payload.targetId, message.payload.seconds);
        return;
      case 'raising':
        this.handleRaising(message.payload);
        return;
      case 'handling':
        this.handleHandling(message.payload);
        return;
      case 'mend':
        this.controller.renderSurface.showMend(message.payload.targetId, message.payload);
        return;
      case 'landed':
        this.controller.renderSurface.showLanded(message.payload);
        return;
      case 'poolOfLight':
        this.controller.renderSurface.showPoolOfLight(message.payload);
        return;
      case 'sensed':
        this.sensed = message.payload.bearings;
        this.controller.renderSurface.showSensed(this.sensed);
        return;
      case 'tide':
        this.controller.renderSurface.showTide(message.payload);
        return;
      case 'telegraph': {
        const now = this.now();
        for (const [id, telegraph] of this.telegraphs) if (telegraph.endsAtMs <= now) this.telegraphs.delete(id);
        this.telegraphs.set(message.payload.id, { ...message.payload, endsAtMs: now + message.payload.seconds * 1000 });
        this.startRun(message.payload, now);
        this.controller.renderSurface.showTelegraph(message.payload);
        return;
      }
      case 'notice':
        this.controller.renderSurface.showNotice(message.payload.monsterId);
        return;
      case 'budOutcome':
        this.telegraphs.delete(message.payload.id);
        this.controller.renderSurface.showBudOutcome(message.payload.id, message.payload.outcome);
        return;
      case 'bossMoment':
        this.controller.renderSurface.showBossMoment(message.payload.bossId, message.payload.moment);
        return;
      case 'emoted':
        this.handleEmoted(message.payload);
        return;
      case 'moved':
        this.handleMoved(message.payload);
        return;
      case 'held':
        this.handleHeld(message.payload);
        return;
      case 'followed': {
        const { name, on } = message.payload;
        if (on) this.followers.add(name);
        else this.followers.delete(name);
        this.controller.appendChat({ kind: on ? 'followsYou' : 'stoppedFollowingYou', name });
        // Two dreamers who chose to follow each other within one round trip: the server took the other's
        // start and refused this one's silently, so this one ends rather than chasing its follower.
        if (on && this.following?.leaderName === name) this.endFollow('own');
        this.onStateChanged?.();
        return;
      }
      case 'placed':
        this.handlePlaced(message.payload);
        return;
      case 'vitals': {
        const { entityId, health } = message.payload;
        const summon = entityId === this.ownSummon()?.id;
        if (summon) this.summonVitals = { entityId, health };
        if (entityId === this.target) this.targetHealth = health;
        else if (!summon) return;
        this.onStateChanged?.();
        return;
      }
      case 'effects': {
        const { entityId, effects } = message.payload;
        const now = this.now();
        const known = effects.flatMap(({ effectId, seconds }) => (isEffectId(effectId) ? [{ effectId, ...(seconds === undefined ? {} : { seconds }) }] : []));
        this.heldEffects.set(
          entityId,
          known.map(({ effectId, seconds }) => ({ effectId, ...(seconds === undefined ? {} : { endsAtMs: now + seconds * 1000 }) })),
        );
        this.controller.renderSurface.showEffects(entityId, known);
        this.onStateChanged?.();
        return;
      }
      case 'ability': {
        const { entityId, abilityId, targetId, phase, seconds, evaded } = message.payload;
        if (!isAbilityId(abilityId)) return;
        if (entityId === this.controller.selfId) {
          this.leapOnAnswer(abilityId, targetId);
          const { kind } = ability(abilityId).does;
          if (kind === 'strike' || kind === 'mendingBlow') this.ownStrikeAtMs = this.now();
          if (abilityId === 'moonstrike') ({ landedInRow: this.landedInRow, moonstrikes: this.moonstrikes } = afterMoonstrike(this.freeUseFacts()));
          if (abilityId === 'dream-bolt' && targetId !== undefined) this.boltedAt.add(targetId);
          if (abilityId === 'creeping-dark' && targetId !== undefined) {
            this.darkEndsAtMs.set(targetId, this.now() + effectSecondsFor('creeping-dark', 1, this.setBonuses) * 1000);
          }
        }
        if (phase === undefined) {
          this.controller.renderSurface.showAbility(entityId, abilityId, targetId, evaded === true ? { evaded } : undefined);
          return;
        }
        this.trackChannel(entityId, abilityId, phase, seconds);
        this.controller.renderSurface.showAbility(entityId, abilityId, targetId, { phase, ...(seconds === undefined ? {} : { seconds }) });
        return;
      }
      case 'cooldowns':
        this.cooldowns = this.cooldownsFrom(message.payload);
        this.moveReadyAt = movesReadyAt(message.payload.moves, this.now());
        // The join's frame gives the follow's cooldown, and within a space the start the player sent keeps its own.
        if (!this.seen.cooldowns) this.followReadyAt = this.now() + (message.payload.moves?.followSeconds ?? 0) * 1000;
        this.seen.cooldowns = true;
        this.awaitingUseUntilMs = 0;
        this.awaitingChannelUntilMs = 0;
        this.onStateChanged?.();
        return;
      case 'adminSay':
        this.controller.appendChat({ kind: 'adminBroadcast', message: message.payload.text });
        return;
      case 'threat':
        this.threat = message.payload;
        this.onStateChanged?.();
        return;
      case 'seenGround':
        this.seenGround = new Map([...this.seenGround, ...message.payload.lands.map(({ sector, cells }) => [sector, decodeBase64(cells)] as const)]);
        return;
      case 'nearbyVitals':
        this.nearbyHealth = new Map(message.payload.dreamers.map(({ entityId, health }) => [entityId, health]));
        this.onStateChanged?.();
        return;
      case 'hunters':
        this.hunters = new Set(message.payload.monsterIds);
        return;
      default:
        // Exhaustive over `GameplayMessage`, so a tag added to that union without a case here is a
        // compile error rather than a silently dropped frame.
        assertNever(message, 'gameplay dispatch');
    }
  }

  onStateChanged: (() => void) | undefined;
  /** Hears each quest taken on, each line of a quest held that came further, each quest held that is now done, and each quest turned in with what it paid. */
  onQuestNews: ((news: QuestNews) => void) | undefined;
  /** Hears a finger tap a sight, by its id. */
  onSightTapped: ((sightId: string) => void) | undefined;
  /** Hears each interface cue what the player did or was told calls for. */
  onInterfaceSound: ((cue: CueId) => void) | undefined;
  /** Hears each swing of the player's that lands and gives back part of the Balance it cost (`givesBalanceBack`). */
  onBalanceGivenBack: (() => void) | undefined;
  /** Hears the experience each `progression` after the first of a space gathered, with the levels the player rose from and to where it raised them. */
  onExperienceGained: ((gathered: number, rose: { from: number; to: number } | undefined) => void) | undefined;
  /** Hears a master take back the talent points the player spent, with the points they then have to spend. */
  onTalentsReset: ((pointsToSpend: number) => void) | undefined;
  /** Hears what a fall wore out or nearly so, once for each fall, as the player stands again. */
  onGearWorn: ((worn: GearWorn) => void) | undefined;
  /** Hears a path taken at the master. */
  onPathTaken: ((taken: PathTaken) => void) | undefined;

  /**
   * The cooldowns a `cooldowns` frame tells of, on the session's clock. One already running keeps
   * when it began and takes only its end from the frame, since the set worn may have changed since
   * it was used. Any other began as long before its end as it runs in all, which the ability's rank
   * and the set worn say, so a snapshot after a door shows it part spent.
   */
  private cooldownsFrom({ globalSeconds, cooldowns }: CooldownsMessage): Cooldowns {
    const now = this.now();
    const span = (seconds: number, wholeSeconds: number, global: boolean): CooldownSpan => ({
      startedAtMs: now - Math.max(0, wholeSeconds - seconds) * 1000,
      endsAtMs: now + seconds * 1000,
      global,
    });
    const bonuses = this.setBonuses;
    const abilities: Cooldowns['abilities'] = {};
    for (const { abilityId, seconds } of cooldowns) {
      if (!isAbilityId(abilityId)) continue;
      const running = this.cooldowns.abilities[abilityId];
      if (running !== undefined && now < running.endsAtMs) {
        abilities[abilityId] = { ...running, endsAtMs: now + seconds * 1000 };
        continue;
      }
      // Ranks count from 1, so one the client does not hold yet reads as the first.
      const rank = Math.max(1, abilityRank(this.build, abilityId));
      abilities[abilityId] = span(seconds, abilityCooldownSeconds(abilityId, rank, bonuses), false);
    }
    return { global: globalSeconds > 0 ? span(globalSeconds, GLOBAL_COOLDOWN_SECONDS, true) : undefined, abilities };
  }

  private announceTrade(trade: TradeMessage): void {
    switch (trade.kind) {
      case 'bought':
      case 'sold':
      case 'boughtBack':
        this.controller.appendChat({ kind: trade.kind, ...designOf(trade), ...(trade.count === undefined ? {} : { count: trade.count }), coins: trade.coins });
        break;
      case 'repaired':
        this.controller.appendChat({ kind: 'repaired', ...(trade.item === undefined ? {} : { item: designOf(trade.item) }), coins: trade.coins });
        break;
      case 'reset':
        this.controller.appendChat({ kind: 'resetPaid', coins: trade.coins });
        break;
      case 'shelf':
        this.controller.appendChat({ kind: 'shelfBought', coins: trade.coins });
        break;
    }
    this.onInterfaceSound?.(trade.kind === 'repaired' ? 'ui-repair' : 'ui-coin');
  }

  /** An item newly worn sounds as its kind does: one put on from the bag, or swapped in for another. */
  private soundEquipped(before: Inventory, after: Inventory): void {
    const worn = new Set(Object.values(before.equipped).map(({ id }) => id));
    for (const item of Object.values(after.equipped)) {
      const kind = worn.has(item.id) ? undefined : this.equipSounds[item.baseId];
      if (kind !== undefined) this.onInterfaceSound?.(`ui-equip-${kind}`);
    }
  }

  /**
   * A door that opens only at night, refused while this client's clock has the sun up, is shut for
   * the day, and the player is told so in chat and on the door. Any other refusal says nothing: the
   * player stood too far off, or lies fallen.
   */
  private explainRefusedDoor(refused: DoorRefusedMessage): void {
    const door = this.doorOf(refused.sector, refused.doorId);
    const worldSeconds = this.controller.worldSecondsNow();
    if (door === undefined || worldSeconds === undefined || doorOpenAt(door, worldSeconds)) return;
    this.controller.appendChat({ kind: 'doorOpensAtNight' });
    this.controller.renderSurface.showRefusal({ kind: 'doorClosed', sector: door.sector, doorId: door.doorId });
  }

  /**
   * The chat lines and the cues for what changed from one `progression` frame to the next: a role
   * taken, a path taken, a talent learned, a rank gained in one held, or the points spent in the
   * role's tree and the tree of the path in use taken back by its master. An ability the new build
   * knows that found no empty place on the bar waits in the book.
   */
  private announceTalents(before: ProgressionMessage, after: ProgressionMessage, beforeBuild: Build): void {
    if (before.role === undefined && after.role !== undefined) this.controller.appendChat({ kind: 'becameRole', role: after.role });
    const role = after.role;
    const known = new Set(abilitiesTaught(beforeBuild));
    const newlyKnown = abilitiesTaught(this.build).filter((abilityId) => !known.has(abilityId));
    const waiting = newlyKnown.find((abilityId) => !this.bar.includes(abilityId));
    if (waiting !== undefined) this.unplaced = waiting;
    if (after.spec !== undefined && after.spec !== before.spec) this.announcePath(after, waiting);
    const spentIn = (progression: ProgressionMessage): number => (role === undefined ? 0 : pointsSpentInBuild(progression.talents, role, after.spec));
    const givenBack = role === undefined || before.role !== role || before.spec !== after.spec ? 0 : spentIn(before) - spentIn(after);
    if (role !== undefined && givenBack > 0) {
      this.controller.appendChat({ kind: 'talentsReset', master: MASTER_NAMES[role], points: givenBack });
      this.onTalentsReset?.(pointsLeft(after.talents, role, after.spec, after.level));
    }
    for (const held of after.talents) {
      const had = before.talents.find((other) => other.talentId === held.talentId)?.rank ?? 0;
      if (held.rank <= had || !isTalentId(held.talentId)) continue;
      this.controller.appendChat({ kind: 'rankGained', talentId: held.talentId, rank: held.rank });
      this.onInterfaceSound?.(had === 0 ? 'ui-learn' : 'ui-rank-up');
    }
  }

  /** A path taken at the master: said in chat and over the world, with what went to the bag and an ability of it the bar had no room for. */
  private announcePath(after: ProgressionMessage, waiting: AbilityId | undefined): void {
    const spec = after.spec!;
    const asked = this.askedPath?.spec === spec ? this.askedPath : undefined;
    this.askedPath = undefined;
    const again = this.pathsInUse.has(spec) || pointsSpent(after.talents, spec) > 0;
    const granted = SPEC_GRANTS[spec].abilities;
    this.controller.appendChat({ kind: 'becamePath', spec });
    this.onInterfaceSound?.('ui-learn');
    this.onPathTaken?.({ spec, again, stowed: asked?.stowed ?? [], waiting: waiting !== undefined && granted.includes(waiting) ? waiting : undefined });
  }

  /**
   * What changed from one `quests` frame to the next: a quest turned in, a quest taken on, a quest
   * held that is now done, with where to turn it in, and otherwise each line that came further. A
   * quest taken on says only that, however far it has come. When it is the shared quest the player
   * took, the chat also says who shared it. That take is forgotten once said, or, never said, once a
   * frame arrives after its seconds to answer ran out, since the server then refused it. The chat
   * says the hidden places of a trial found among those lines, never which.
   */
  private announceQuests(before: QuestLog, after: QuestLog): void {
    if (this.takenOffer !== undefined && this.now() >= this.takenOffer.endsAtMs) this.takenOffer = undefined;
    for (const held of before.active) if (after.done.includes(held.questId)) this.announceTurnIn(held);
    for (const held of after.active) {
      const had = before.active.find((candidate) => candidate.questId === held.questId);
      if (had === undefined) {
        const taken = this.takenOffer;
        if (held.questId === taken?.questId) {
          this.takenOffer = undefined;
          this.controller.appendChat({ kind: 'questTakenFrom', questId: held.questId, fromName: taken.fromName });
        }
        this.tellQuestNews({ kind: 'accepted', held });
        continue;
      }
      if (questComplete(held)) {
        if (!questComplete(had)) this.announceDone(held);
        continue;
      }
      const lines = objectiveLines(heldQuest(held), had.progress);
      for (const [index, line] of objectiveLines(heldQuest(held), held.progress).entries()) {
        const { objectives, done, goal } = line;
        if (done <= lines[index]!.done) continue;
        if (trialRole(held.questId) !== undefined && objectives.every(({ kind }) => kind === 'reach'))
          this.controller.appendChat({ kind: 'placeFound', found: done, total: goal });
        this.tellQuestNews({ kind: 'progress', held, line });
      }
    }
  }

  /** A quest held that is now done, with where to turn it in: its carrier, or for a bounty its land's keeper or a bounty board. */
  private announceDone(held: ActiveQuest): void {
    if (held.definition !== undefined) {
      const keeper = bountyKeeper(held.definition);
      this.controller.appendChat({ kind: 'bountyDone', ...(keeper === undefined ? {} : { turnIn: this.carrierName(keeper) }) });
    } else this.controller.appendChat({ kind: 'questDone', questId: held.questId, turnIn: this.carrierName(quest(held.questId).turnIn) });
    this.tellQuestNews({ kind: 'done', held });
  }

  /**
   * A quest turned in, told to the HUD once what it paid is known. The server answers a turn-in with
   * the `quests` frame that marks it done, then the `progression` frames of what it teaches and the
   * experience it gives, and last, when it pays coins or an item, the `inventory` frame carrying
   * them, so such a turn-in waits for that frame. What it teaches follows from the quest, and the
   * experience from the quest and the level the player turns it in at.
   */
  private announceTurnIn(held: ActiveQuest): void {
    const turnedIn = { held, experience: turnInExperience(held.definition === undefined ? held.questId : held.definition, this.progression.level) };
    if (turnInGrant(held).paysInventory) this.turningIn = turnedIn;
    else this.tellQuestNews({ kind: 'turnedIn', ...turnedIn, coins: undefined, items: [] });
  }

  /** Tells the HUD a piece of quest news, with its cue. */
  private tellQuestNews(news: QuestNews): void {
    this.onQuestNews?.(news);
    const cue = QUEST_NEWS_CUES[news.kind];
    if (cue !== undefined) this.onInterfaceSound?.(cue);
  }

  /**
   * Marks every carrier by what it has for the player, by the `markerFor` rule: each NPC in view with
   * the service its entity frame names, and each fixture of the held sectors, a bounty board among them.
   */
  private showQuestMarkers(): void {
    const npcs = [...this.controller.entities.values()].filter((entity) => entity.kind === 'npc');
    const carriers: QuestCarrier[] = [
      ...npcs.map(({ id, service }) => ({ id, service })),
      ...(this.controller.world?.fixtures ?? []).map(({ id, fixture }) => ({ id, service: fixture.service })),
    ];
    const markers = new Map<string, QuestMarker>();
    for (const carrier of carriers) {
      const marker = markerFor(carrier, this.quests, { ...this.progression, people: this.controller.selfPeople });
      if (marker !== undefined) markers.set(carrier.id, marker);
    }
    this.questMarkers = markers;
    this.controller.renderSurface.showQuestMarkers(markers);
    if (this.servicePanel !== undefined && !this.hasPanel(this.servicePanel)) this.closeServicePanel();
  }

  /** A carrier's name, by its entity id: as the entity in view is named, else as the committed world names it, else its id. */
  carrierName(carrierId: string): string {
    return this.controller.entities.get(carrierId)?.name ?? committedNPCNames().get(carrierId) ?? carrierId;
  }

  /**
   * An emote. The scene plays a gesture, since a pose is drawn from its posture. This frame is
   * the only source of an emote's chat line, the player's own included. One without a line, from
   * another dreamer too far off to hear, only plays.
   */
  private handleEmoted({ entityId, emoteId, line }: EmotedMessage): void {
    this.controller.renderSurface.showEmote(entityId, emoteId);
    const selfId = this.controller.selfId;
    const target = line?.target === undefined ? {} : { target: emoteTarget(line.target) };
    if (entityId === selfId) this.controller.appendChat({ kind: 'emotedByOwn', emoteId, ...target });
    else if (line !== undefined)
      this.controller.appendChat({ kind: 'emotedByPeer', name: line.name, emoteId, ...target, targetIsYou: line.target?.id === selfId });
  }

  /**
   * A body's posture changed. The player's own frame moves them as the server did (`settleSeat`):
   * onto the seat's point, facing its way, or off it onto the entry the frame names. It answers a
   * `stand` only once it holds no pose, and a turn only once it shows that turn or starts a new pose or
   * seat. So a late answer to an earlier turn neither sends the stand again nor asks the turn again. A
   * frame that changes the stance alone answers nothing the player asked.
   *
   * Another body taking the place the player is on their way to sit on, or one their walk to it passes,
   * presses the place again for them (`pressSeat`). Where another entry still reaches it, they walk
   * there instead, and otherwise the walk stops and the place reads as taken. Anyone taking the place a
   * `takeSeat` was sent for ends the wait on it.
   */
  private handlePostureChanged(entityId: string, previous: Posture | undefined, next: Posture | undefined, seatMove: SeatMove): void {
    const selfId = this.controller.selfId;
    if (entityId === selfId) {
      if (!stanceAlone(previous, next)) {
        if (next?.pose === undefined) this.standSentAtMs = undefined;
        this.poseAsked = undefined;
        if (reposed(previous, next) || (next?.turn ?? 0) === this.turnAsked?.quarters) this.turnAsked = undefined;
      }
      this.settleSeat(previous?.seat, next?.seat, seatMove);
      this.onStateChanged?.();
    } else if (next?.seat !== undefined && !sameSeat(previous?.seat, next.seat)) {
      const pending = this.pendingSeat;
      if (pending !== undefined && blocksPendingSeat(next.seat, pending)) this.pressSeat(pending.ref);
    }
    if (next?.seat !== undefined && sameSeat(next.seat, this.seatInFlight?.ref)) this.seatInFlight = undefined;
  }

  /**
   * Moves the player as the server moved them on their own posture's change of seat, whatever they
   * did meanwhile. It first takes the frame's placement revision, so the next report is judged from
   * where the server put them.
   *
   * Seated, or slid along their seat, they stand on the place's point facing its way, which the server
   * stored but never sends them, and count as having come from the frame's `entry`, which their exit is
   * found from. Leaving the seat, they stand on the entry the frame's `exit` names, whichever their
   * `stand` named. A walk under way goes on from where they now stand (`GameplayPredictor.place`). A
   * frame for the seat the client already shows them on, as after their own `entity` frame showed it,
   * moves them nowhere, but its revision and its entry still count. Nor does a fall's: its lethal
   * `correction` already laid them back from the exit to where their body lies.
   */
  private settleSeat(was: SeatRef | undefined, now: SeatRef | undefined, { exit, entry, placementRevision }: SeatMove): void {
    if (placementRevision === undefined) return;
    this.predictor.adoptPlacement(placementRevision);
    const seat = this.seatOf(now);
    this.seatEntry = entry === undefined ? undefined : seat?.entries[entry]?.point;
    if (sameSeat(was, now) || this.fallen) return;
    if (now !== undefined) {
      if (seat === undefined) return;
      this.predictor.place(seat.point);
      this.face(seat.facing);
      return;
    }
    const stoodOnto = exit === undefined ? undefined : this.seatOf(was)?.entries[exit];
    if (stoodOnto !== undefined) this.predictor.place(stoodOnto.point);
  }

  /**
   * One dreamer moved another at once, the scene drawing it from where the two are drawn to where the
   * server put them. The player's own move starts its cooldown, and the dreamer moved is told who did it.
   */
  private handleMoved({ move, actorId, targetId, actorTo, targetTo }: MovedMessage): void {
    this.controller.renderSurface.showMove(move, actorId, targetId, actorTo, targetTo);
    const selfId = this.controller.selfId;
    // Each other body moved stands at its landing at once, where it blocks, however late the
    // `moves` that says so comes. A swapped one faces the other as the server turned them.
    // Meanwhile the scene's draw holds where it is seen, and under reduced motion there is none.
    for (const [id, to, other] of [
      [targetId, targetTo, actorTo],
      [actorId, actorTo, targetTo],
    ] as const) {
      const entity = this.controller.entities.get(id);
      if (to === undefined || id === selfId || entity === undefined) continue;
      this.interpolation.place(id, to, this.now());
      if (move === 'swap' && other !== undefined) this.controller.entities.set(id, { ...entity, facing: facingToward(to, other, entity.facing) });
    }
    if (actorId === selfId) {
      this.moveReadyAt = { ...this.moveReadyAt, [move]: this.now() + MOVE_COOLDOWN_SECONDS[move] * 1000 };
      this.onStateChanged?.();
    }
    if (targetId === selfId) this.controller.appendChat({ kind: 'movedYou', name: this.controller.entities.get(actorId)?.name ?? '', move });
  }

  /**
   * Who holds a fallen dreamer on a rope, or that they let go. The player's own hold ends a leap under
   * way and closes a carrier's panel, since the server takes no trade from a dragger. A dreamer is
   * told who took hold of them as the hold begins, never as it is told again.
   */
  private handleHeld({ targetId, holderId, taken }: HeldMessage): void {
    if (holderId === undefined) this.heldBy.delete(targetId);
    else this.heldBy.set(targetId, holderId);
    this.controller.renderSurface.showHold(targetId, holderId, taken === true);
    const selfId = this.controller.selfId;
    if (holderId !== undefined && holderId === selfId) {
      if (this.leaping) this.predictor.stop();
      this.closeServicePanel();
      // The body taken in hand is let go as the target, so the gaze lock does not turn the dragger back to
      // it, unless slot 1 is on at it, a Healer raising it, whose raise goes on.
      if (this.target === targetId && !this.engaged) this.clearTarget();
    }
    if (taken === true && holderId !== undefined && targetId === selfId)
      this.controller.appendChat({ kind: 'heldYou', name: this.controller.entities.get(holderId)?.name ?? '' });
    this.onStateChanged?.();
  }

  /**
   * The server moved the player, by a swap, a push, or a drag. They take its placement revision, so
   * the next report is judged from there, and face the way it says. Standing, they stand where it put
   * them, and the walk under way ends, since it set out from where they no longer stand. Fallen, they
   * lie there, drawn easing over from where they lay.
   */
  private handlePlaced({ x, z, facing, placementRevision }: PlacedMessage): void {
    this.predictor.adoptPlacement(placementRevision);
    const selfId = this.controller.selfId;
    if (this.fallen && selfId !== undefined) {
      this.controller.renderSurface.easeFromDrawn(selfId);
      this.predictor.place({ x, z });
    } else this.predictor.correct({ x, z });
    this.face(heading(facing));
  }

  /** Turns the player's own body on the spot, for the next report to carry. */
  private face(facing: Heading): void {
    const self = this.self;
    if (self === undefined) return;
    this.controller.entities.set(self.id, { ...self, facing });
    this.controller.renderSurface.updatePosition(self.id, self.position, facing, undefined);
  }

  /** The scene shows every raise as it stands, and each unit frame shows the raise on whom it frames. */
  private handleRaising(raising: RaisingMessage): void {
    if (raising.state === 'holding') this.controller.renderSurface.showRaising(raising.targetId, raiseProgress(raising));
    else this.controller.renderSurface.showRaising(raising.targetId, undefined, raising.state);
    this.tellRaising(raising);
    this.trackRaise(raising);
    this.onStateChanged?.();
  }

  /**
   * A Healer is told when a raise they hold on to is done, and when they lose hold of it while
   * Mend is still on at the dreamer with the Moonstone in hand. The dreamer being raised is told when
   * it is done or breaks, before `trackRaise` lets it go.
   */
  private tellRaising(raising: RaisingMessage): void {
    const { targetId, healerIds, state } = raising;
    const selfId = this.controller.selfId;
    const named = selfId !== undefined && healerIds.includes(selfId);
    if (named || this.heldRaises.has(targetId)) {
      const targetName = this.controller.entities.get(targetId)?.name ?? '';
      const holding = state === 'holding' && named;
      if (state === 'done') {
        if (named) this.controller.appendChat({ kind: 'raisedOther', targetName });
      } else if (this.heldRaises.has(targetId) && !holding && this.engaged && this.target === targetId && handAllows('moonstone', this.inventory.equipped)) {
        // Mend still on at them with the Moonstone in hand means they did not let go. A switch-off, a
        // fall, and putting the Moonstone away each reach this client before the drop, so none of them
        // reads as a broken hold.
        this.controller.appendChat({ kind: 'raiseBrokenOther', targetName });
      }
      if (holding) this.heldRaises.add(targetId);
      else this.heldRaises.delete(targetId);
      return;
    }
    if (targetId !== selfId || state === 'holding') return;
    // The names kept from the last snapshot, which held the same Healers: one who left is out of view by now.
    const healerNames = this.raises.get(targetId)?.healerNames ?? this.knownNames(healerIds);
    this.controller.appendChat({ kind: state === 'done' ? 'raised' : 'raiseBroken', healerNames });
  }

  /**
   * Draws the caster of a line it runs down running it, from the end of the warning on the server's timing,
   * so it reaches each body as that body is struck. A line told of with nothing left of its warning is
   * already under way, so the caster runs on from where it is.
   */
  private startRun({ casterId, kind, x, z, heading: along, reach, seconds }: TelegraphMessage, now: number): void {
    const { runs } = telegraphOf(kind);
    const caster = this.controller.entities.get(casterId);
    if (runs === undefined || caster === undefined) return;
    const area = laidArea(kind, reach);
    const meters = area.shape === 'line' ? Math.max(0, area.length - runs.frontMeters) : 0;
    const from = seconds > 0 ? { x, z } : caster.position;
    const to = pointAhead({ x, z }, along, meters);
    const startMs = now + seconds * 1000;
    this.interpolation.run(casterId, from, to, startMs, startMs + (distance(from, to) / runs.metersPerSecond) * 1000);
  }

  /**
   * One remote entity's report. The entity keeps the position it is drawn at; the report becomes
   * the target it glides to, which the predictor samples every tick. The local player never
   * appears here: its position is predicted, and the server's only word on it is `correction`.
   */
  private handleMove(move: EntityMove): void {
    const entity = this.controller.entities.get(move.id);
    if (entity === undefined || entity.id === this.controller.selfId) return;
    this.controller.entities.set(move.id, { ...entity, facing: heading(move.facing), gait: move.gait });
    this.controller.renderSurface.updateGait(move.id, move.gait);
    this.interpolation.retarget(move.id, entity.position, { x: move.x, z: move.z }, this.now());
  }

  /**
   * NPC dialog arrives here, not on a dedicated tag: there is no NPC-dialog verb. A voice comes from
   * the speaker's body when the client has one, and otherwise from where the server says (a speaker
   * out of view, or behind a door). The bubble follows the body once it arrives. When the scene pins
   * the bubble at the screen's edge, the chat line names the direction of the voice. The voice and
   * the direction are both taken from where the bodies stand as the line arrives. A hidden tab ticks
   * only when its timer wakes, so the positions last drawn there may be a second old or more.
   */
  private handleServerSay(say: SayMessage): void {
    this.predictor.drawRemoteEntities(this.now());
    const body = this.controller.entities.get(say.entityId);
    const voice = body?.position ?? { x: say.x, z: say.z };
    const lines = wrapSpeech(say.text, (line) => this.measureText(line, say.kind));
    const pinned = this.controller.renderSurface.showSpeechBubble({
      entityId: say.entityId,
      source: voice,
      lines,
      lifetimeMs: speechReadSeconds(say.text) * 1000,
      kind: say.kind,
      clarity: say.clarity,
    });
    const self = this.self;
    const direction = pinned && self !== undefined ? compassPoint(self.position, voice) : undefined;
    this.controller.appendChat({
      kind: body?.kind === 'npc' || body?.kind === 'monster' ? 'spokenByNPC' : 'spokenByPeer',
      senderName: say.name,
      message: say.text,
      speech: say.kind,
      ...(direction === undefined ? {} : { direction }),
    });
  }
}

/** Whom an emote's line names: a nightmare by its kind's name and the elite's trait and own name this build knows, and anyone else by name. */
function emoteTarget({ kind, name, trait, named }: EmoteTargetMessage): EmoteTarget {
  if (kind !== 'monster') return { name };
  return {
    nightmare: name,
    ...(trait !== undefined && isEliteTraitId(trait) ? { trait } : {}),
    ...(named !== undefined && isNamedEliteId(named) ? { named } : {}),
  };
}

/** The request that makes a move on `targetId`. */
function moveRequest(kind: MoveKind, targetId: string): SomnioMessage {
  switch (kind) {
    case 'swap':
      return { tag: 'swap', payload: { targetId } };
    case 'push':
      return { tag: 'push', payload: { targetId } };
    case 'drag':
      return { tag: 'drag', payload: { on: true, targetId } };
  }
}

/** Where a walk from `from` heads: a path's destination, a steer's point, or a step along autorun's heading. A leap is no walk a posed body stands up for. */
function whereWalkHeads(walk: Exclude<Readonly<Walk>, { kind: 'leap' }>, from: Point): Point {
  switch (walk.kind) {
    case 'path':
      return walk.destination;
    case 'steer':
      return walk.toward;
    case 'autorun':
      return pointAhead(from, walk.heading, 1);
  }
}

/** What the walk Follow makes does on arriving behind the leader: it only ends there. */
function standStill(): void {}

/** Whether a posture changes the one before it in the stance alone, which answers no pose, stand, or turn asked. */
function stanceAlone(previous: Posture | undefined, next: Posture | undefined): boolean {
  return (
    previous?.attacking !== next?.attacking &&
    !reposed(previous, next) &&
    previous?.facing === next?.facing &&
    previous?.turn === next?.turn &&
    previous?.sheathed === next?.sheathed
  );
}

/** Whether a place another body just took is the place the player is on their way to sit on, or one their walk to it passes. */
function blocksPendingSeat(taken: SeatRef, pending: PendingSeat): boolean {
  return sameSeat(taken, pending.ref) || (samePlacement(taken, pending.ref) && pending.passes.includes(taken.place));
}
