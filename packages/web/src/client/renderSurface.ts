import { clamp, raiseWorkOver } from '@somnio/core';
import type { AbilityId, EffectId, Heading, Point, QuestMarker, ThingStanding } from '@somnio/core';
import type {
  HandlingMessage,
  JoiningDreamer,
  AbilityPhase,
  BossMoment,
  BudOutcome,
  Condition,
  Emote,
  FireworkMessage,
  ForcedMove,
  Gait,
  LandedMessage,
  LootMessage,
  Outfit,
  PoolOfLightMessage,
  Posture,
  RaisingState,
  SeatRef,
  Placement,
  SectorView,
  SensedBearingMessage,
  SpeechKind,
  TelegraphMessage,
  TideMessage,
} from '@somnio/protocol';
import type { BlowTold, MendTold } from '@/scene/combatText';
import type { ClientEntity, ClientWorld } from './clientWorld';

/** A line to show as a bubble: round its speaker's head while that is drawn on screen, and placed toward the voice otherwise. */
export interface SpeechBubbleRequest {
  /** The speaker, whose body the bubble follows once it is drawn. A second line from them replaces the first. */
  entityId: string;
  /** Where the voice comes from while the speaker has no body drawn. */
  source: Point;
  lines: string[];
  lifetimeMs: number;
  kind: SpeechKind;
  /** How clearly the line was heard: a fainter bubble the lower it is. */
  clarity: number;
}

/** Where a channeled ability stands, with the channel's length on `start` and its seconds left on `channel`. */
interface AbilityChannel {
  phase: AbilityPhase;
  seconds?: number;
}

/** What an `ability` frame says beyond who used what on whom: a channel's phase, or that its nightmare evaded it. */
export type AbilityShown = AbilityChannel | { evaded: true };

/** The player's own leap as the predictor walks it: `left` meters to its end on a tick it moved them, or `at` where it ended, by arriving, stopping, or being replaced or ended. */
export type OwnLeap = { kind: 'underWay'; left: number } | { kind: 'ended'; at: Point };

/** How the target is marked: in gold while slot 1 acts on it, and as a reticle while the player's facing is locked on it. */
export interface TargetMark {
  locked: boolean;
  acting: boolean;
}

/**
 * A raise under way as its last snapshot states it: the share done, the seconds left at the pace of
 * those holding on, and the seconds before each of them adds their pace, absent while every one
 * adds it now.
 */
export interface RaiseProgress {
  progress: number;
  seconds: number;
  pausedSeconds?: readonly number[];
}

/**
 * What the client refused or saw refused, shown where the player looks: a drop its full bag cannot
 * take, a door shut for the day, a place to sit that another dreamer holds or blocks every way to,
 * a pose with no room for the player's body on the floor, or an ability the player's Spirit is
 * short of.
 */
export type Refusal =
  | { kind: 'bagFull'; lootId: string }
  | { kind: 'doorClosed'; sector: string; doorId: string }
  | { kind: 'seatTaken'; seat: SeatRef }
  | { kind: 'noRoom'; entityId: string }
  | { kind: 'noSpirit'; entityId: string };

/** How a raise ended: the body rose, or the raise broke off. */
export type RaiseOutcome = Exclude<RaisingState, 'holding'>;

/**
 * The share of a raise done `elapsedSeconds` after its snapshot, on the schedule the server paces it
 * by (`raiseWorkOver`): it holds while every Healer holding on is paused, and it is whole once its
 * seconds are up.
 */
export function raiseShownAt({ progress, seconds, pausedSeconds = [0] }: RaiseProgress, elapsedSeconds: number): number {
  const whole = raiseWorkOver(pausedSeconds, seconds);
  return whole === 0 ? progress : progress + ((1 - progress) * raiseWorkOver(pausedSeconds, clamp(elapsedSeconds, 0, seconds))) / whole;
}

/**
 * The world render surface — the contract the Three.js scene implements. Declared here rather
 * than in the scene module so the controller can drive a renderer or a test spy without importing
 * any WebGL.
 */
export interface WorldRenderSurface {
  /**
   * Starts a new space, empty until its sectors are added. The outgoing space stays on screen
   * until the local player is placed, avoiding a frame of the new space with no character in it.
   */
  enterSpace(world: ClientWorld): void;
  /** `outdoorDoorIds` names the sector's doors that open to the outdoors; a room lets the hour's light in through the first that resolves. */
  addSector(sector: SectorView, outdoorDoorIds?: readonly string[]): void;
  /**
   * Draws each of `placements` in place of the sector's placement of the same id: a rock a fight cracked,
   * brought down, or stood up again.
   */
  changePlacements(sector: string, placements: readonly Placement[]): void;
  /**
   * How each thing of the held sectors stands for the player, by its id: one open to them catches the light and takes a press, and one done is drawn as its done model.
   * `live` as their quests just changed it, rather than as they or a sector first came.
   */
  showThings(standings: ReadonlyMap<string, ThingStanding>, live?: boolean): void;
  /** A dreamer begins on a thing with their hands, is done with it, or lets it go. The player's own thing moves with it. */
  showHandling(handling: HandlingMessage): void;
  removeSector(name: string): void;
  placeEntity(entity: ClientEntity): void;
  /**
   * `travel` is the heading of this step's movement (`undefined` when the entity did not move),
   * letting the renderer pick backpedal/strafe clips; `undefined` must not overwrite the last
   * one, or the clip drops mid-glide.
   */
  updatePosition(entityId: string, position: Point, facing: Heading, travel: Heading | undefined): void;
  updateGait(entityId: string, gait: Gait): void;
  updateCondition(entityId: string, condition: Condition): void;
  /** What a dreamer wears, drawn on their body, and holds, drawn in their hands. */
  updateOutfit(entityId: string, outfit: Outfit | undefined): void;
  /**
   * How a dreamer's body stands, `undefined` standing with drawn hands. It goes down into a pose or
   * onto its seat, and stands up out of one. Sheathed or posed, its hands are drawn empty.
   */
  updatePosture(entityId: string, posture: Posture | undefined): void;
  /** Whether the body is drawn posed, or on its way up out of a pose. A posed body that draws no pose counts as posed. */
  drawnPosed(entityId: string): boolean;
  /** Whether the body plays a gesture, from the sheathe before it through the gesture. */
  gesturing(entityId: string): boolean;
  /**
   * One dreamer moved another at once: each body is drawn from where it is drawn now to where the
   * server put it, `actorTo` the mover's on a swap and `targetTo` the target's, whatever its position
   * says meanwhile, until the draw ends.
   */
  showMove(move: ForcedMove, actorId: string, targetId: string, actorTo: Point | undefined, targetTo: Point): void;
  /** Whether a swap's or a push's draw still holds the body off its position. */
  drawnMoving(entityId: string): boolean;
  /** The fallen `targetId` held on a rope by `holderId`, drawn while both are in view, thrown where the hold was just `taken`; `undefined` lets go. */
  showHold(targetId: string, holderId: string | undefined, taken?: boolean): void;
  /** The body's next position, where the server put it, is eased in from where it is drawn now, unless a move's draw holds it. */
  easeFromDrawn(entityId: string): void;
  /**
   * Whether the local player is drawn in all they wear in the space on screen: placed there, with
   * every worn piece loaded or failed and their last join run. A placeholder body has nothing to wear,
   * and a body that wears nothing counts as dressed before its first bake, which only dresses it bare.
   */
  ownBodyDressed(): boolean;
  /**
   * Whether everything the local player could see from where they stand, and a little further, is
   * drawn: each placement's model, and each body there with what it wears and holds. A model that failed
   * to load is waited for no longer. Behind a cover it also waits, for up to 0.7 s, until the GPU keeps up.
   */
  surroundingsDrawn(): boolean;
  /** Whether something that stops a body stands right by the local player with its model still to come. */
  unseenObstacleNear(): boolean;
  /**
   * Loads what the player will see where the dreamer they may join as stands, and what that dreamer wears,
   * ahead of everything else, or, once they are `waited` for, alone. `undefined` takes it back, as the
   * next space entered does.
   */
  prepareJoin(dreamer: JoiningDreamer | undefined, waited: boolean): void;
  /** Whether every file the last `prepareJoin` asked for is here. Reading them goes on beside the join. */
  joinPrepared(): boolean;
  /**
   * One swing or strike: the attacker swings, and as the swing lands the target flinches or is
   * missed, or, with `evaded`, is evaded by the nightmare struck. `hand` `offHand` is a Twinblade's
   * off-hand swing. `edgeMends` is how many dreamers the player's own swing mends by Moonlit Edge at
   * most, whose `mend` frames follow it, 0 for any other blow. `told` is what the attacker's or the
   * target's own copy says landed, which floats over the target as the swing lands.
   */
  showBlow(attackerId: string, targetId: string, hit: boolean, evaded?: boolean, hand?: 'offHand', edgeMends?: number, told?: BlowTold): void;
  /** A boss flung its blow at a target beyond its reach: it flies there in `seconds`, and the `showBlow` that then comes lands it. */
  showBlowFlung(attackerId: string, targetId: string, seconds: number): void;
  /**
   * An ability used: its user plays it, and it shows where it lands. `targetId` is whom it landed
   * on, `undefined` for its user or an ability that lands round them. A channeled one comes once
   * per phase it reaches, with `shown.phase`, and one its nightmare evaded comes with `evaded`.
   */
  showAbility(entityId: string, abilityId: AbilityId, targetId: string | undefined, shown?: AbilityShown): void;
  /** How the player's own leap goes, which their Lunge's chop and burst follow. */
  showOwnLeap(leap: OwnLeap): void;
  /** Every effect an entity holds, with the seconds each has left, of every body in view. */
  showEffects(entityId: string, effects: readonly { effectId: EffectId; seconds?: number }[]): void;
  /** An emote the body plays once, a gesture; one that holds a pose is drawn by its posture instead. */
  showEmote(entityId: string, emoteId: Emote): void;
  /** A raise under way on a fallen entity; `undefined` ends it, with `outcome` when the server ended it. */
  showRaising(targetId: string, raise: RaiseProgress | undefined, outcome?: RaiseOutcome): void;
  /** A mend landing on an entity: a ring swells from its feet and fades, and what the Healer's or the mended dreamer's own copy says it gave (`told`) floats over it. */
  showMend(targetId: string, told?: MendTold): void;
  /** Harm or health that landed with no blow or mend, told to the dreamer who did it and the dreamer it landed on: it floats over whom it landed on. */
  showLanded(landed: LandedMessage): void;
  /** The player's Health fell through a fifth: "Health Low" floats over them. */
  showHealthLow(): void;
  /** A dreamer risen a level: two rings of light run out from their feet and light rises through them. */
  showLevelUp(entityId: string): void;
  /** The sea on the beach a boss of the sector keeps, its tide where it stands and on its way to where it is going. */
  showTide(tide: TideMessage): void;
  /**
   * An area its caster strikes once its seconds have run: it fills over its whole warning, and ends
   * with its caster, driven off or gone from view. A wave rolls up its lanes once its warning ends. A bud
   * is flung to its point and fills until its outcome comes.
   */
  showTelegraph(telegraph: TelegraphMessage): void;
  /** A Pool of Light lying for its seconds left, drawn again in place of one told before by its id, and gone at once when none are left. */
  showPoolOfLight(pool: PoolOfLightMessage): void;
  /** How a bud ended as it filled, by its telegraph's id: opened by a dreamer standing in it, or burst. */
  showBudOutcome(budId: string, outcome: BudOutcome): void;
  /** A moment of a boss's fight: its call beginning, its rousing at a phase, or a whole flight of its buds opened. */
  showBossMoment(bossId: string, moment: BossMoment): void;
  /** A nightmare that stirred, which cries out: as it began a fight, or set off after the leader of the pack that stirred it. */
  showNotice(monsterId: string): void;
  /** Whether a nightmare fights the player, from the `fight` frames: in a room where a boss stands, its light rises to a fight's while one does. */
  showFight(on: boolean): void;
  /** A summon arriving at its boss's call: one that rises from the ground does so in grave light. */
  showSummoned(minionId: string): void;
  /** The mark each carrier of a quest shows the player, by its carrier id, over an NPC's head or a fixture's model while it is drawn; one not named shows none. */
  showQuestMarkers(markers: ReadonlyMap<string, QuestMarker>): void;
  /** Where each fallen dreamer in the space lies, for a player who senses the fallen; a new space starts with none. */
  showSensed(bearings: readonly SensedBearingMessage[]): void;
  /** A drop lying on the ground, the player's own or one for anyone: its model, with its name under it, or for coins their number, until it is removed or a new space begins. */
  showLoot(loot: LootMessage): void;
  /** Takes a drop away: one picked up (`taken`) goes at once, and any other fades out where it lay unless motion is reduced. */
  removeLoot(lootId: string, taken: boolean): void;
  /** A firework lit where a dreamer stands: its climb and its bursts over the world, and their sound. */
  showFirework(firework: FireworkMessage): void;
  /** A plate saying the refusal over its drop or at its doorway's top, held a moment and faded. A newer refusal of its kind moves it, and a new space starts with none. */
  showRefusal(refusal: Refusal): void;
  /** Marks the target as `mark` says; `undefined` marks none. */
  showSelection(entityId: string | undefined, mark: TargetMark): void;
  /** Marks the nightmares lined up behind the target, in order: a faint ring under each, and a dotted trail from the target through them. An empty list marks none. */
  showQueue(queued: readonly string[]): void;
  /**
   * Marks the drops the pickup queue walks to, in order: a faint ring under each, the first's left
   * out while `headMarked` says the press ring stands under it, and a dotted trail from the first
   * through them. An empty list marks none.
   */
  showPickupQueue(lootIds: readonly string[], headMarked: boolean): void;
  /** A ring where a press holds the ground, or on what the walk a press made heads for, a body it follows included: it drops onto `point` the first time, and follows it after. */
  showPressMarker(point: Point): void;
  /** The ring rises away from where it lies, once it has landed. */
  liftPressMarker(): void;
  /** The world clock at this moment; the renderer runs it forward by itself. */
  setClock(worldSeconds: number): void;
  /** Whether the bubble was pinned at the screen's edge rather than hung round a head or by the door its voice comes through. */
  showSpeechBubble(request: SpeechBubbleRequest): boolean;
  removeEntity(entityId: string): void;
  /** A nightmare whose `leave` carries `crumbled`: it crumbles into grave light where it stands, sinking out of sight, and is then removed. */
  crumbleEntity(entityId: string): void;
  /** An egg whose `leave` carries `hatched`: it breaks open where it lies and fades out, its hatchling already standing there. */
  hatchEntity(entityId: string): void;
  /**
   * A nightmare or a summon whose `leave` carries none of `crumbled`, `hatched`, and `fedId`, its lie over,
   * out of view, or gone from the space standing: it fades out where it is, and is then removed.
   */
  fadeEntity(entityId: string): void;
  /** A summon whose `leave` names the boss it fed, `fedId`: both play their feed, and the summon then fades out and is removed. */
  feedEntity(entityId: string, fedId: string): void;
  showSplash(): void;
}

/** No-op surface for headless tests and for the window between boot and first render. */
export const noopRenderSurface: WorldRenderSurface = {
  enterSpace: () => {},
  addSector: () => {},
  changePlacements: () => {},
  removeSector: () => {},
  placeEntity: () => {},
  updatePosition: () => {},
  updateGait: () => {},
  updateCondition: () => {},
  updateOutfit: () => {},
  updatePosture: () => {},
  drawnPosed: () => false,
  gesturing: () => false,
  showMove: () => {},
  drawnMoving: () => false,
  showHold: () => {},
  easeFromDrawn: () => {},
  // Nothing is drawn, so nothing waits to be dressed.
  ownBodyDressed: () => true,
  surroundingsDrawn: () => true,
  unseenObstacleNear: () => false,
  prepareJoin: () => {},
  joinPrepared: () => true,
  showBlow: () => {},
  showBlowFlung: () => {},
  showAbility: () => {},
  showOwnLeap: () => {},
  showEffects: () => {},
  showEmote: () => {},
  showRaising: () => {},
  showMend: () => {},
  showLanded: () => {},
  showHealthLow: () => {},
  showLevelUp: () => {},
  showTide: () => {},
  showTelegraph: () => {},
  showPoolOfLight: () => {},
  showBudOutcome: () => {},
  showBossMoment: () => {},
  showNotice: () => {},
  showFight: () => {},
  showSummoned: () => {},
  showQuestMarkers: () => {},
  showThings: () => {},
  showHandling: () => {},
  showSensed: () => {},
  showLoot: () => {},
  removeLoot: () => {},
  showFirework: () => {},
  showRefusal: () => {},
  showSelection: () => {},
  showQueue: () => {},
  showPickupQueue: () => {},
  showPressMarker: () => {},
  liftPressMarker: () => {},
  setClock: () => {},
  showSpeechBubble: () => false,
  removeEntity: () => {},
  crumbleEntity: () => {},
  hatchEntity: () => {},
  fadeEntity: () => {},
  feedEntity: () => {},
  showSplash: () => {},
};
