import { HANDS, SOMNIO_PROTOCOL_CONSTANTS, encodeBase64, encodeSomnioMessage, sameOutfit } from '@somnio/protocol';
import type {
  LandLevels,
  AbilityPhase,
  BarPlaceMessage,
  BlowMessage,
  ClientSayMessage,
  Condition,
  CooldownsMessage,
  EffectsMessage,
  Emote,
  EmoteTargetMessage,
  Energy,
  EntityMessage,
  EntityMove,
  EquipSlot,
  Gait,
  Hand,
  HandlingState,
  ItemPiece,
  ItemDesignMessage,
  LandedMessage,
  LeaveMessage,
  Locale,
  LootContentsMessage,
  MoveMessage,
  NightmareRank,
  Placement,
  PointMessage,
  Pose,
  Posture,
  QuestShareOutcome,
  RaisingState,
  SeatRef,
  Service,
  SomnioMessage,
  Spec,
  SpeechKind,
  TelegraphKind,
  ThreatMessage,
  ThrownFromMessage,
  TradeMessage,
  UseDoorMessage,
} from '@somnio/protocol';
import {
  COMBAT,
  COMING_OUT_SECONDS,
  EDGE_TOLERANCE,
  ELITE_TRAIT_IDS,
  EMOTE_POSES,
  FIRST_CAST,
  FOLLOW_COOLDOWN_SECONDS,
  GLOBAL_COOLDOWN_SECONDS,
  HANDLING,
  HATCHING,
  ITEM_DROP_RADIUS,
  MAX_SHARED_DROPS,
  MOONSTRIKE_AROUND_METERS,
  MOVE_ALLOWANCE_SECONDS,
  NIGHTMARE_AWARENESS,
  NIGHTMARE_WANDER,
  OUTDOOR_SPACE_ID,
  PUSH_COOLDOWN_SECONDS,
  QUEST_OFFER_SECONDS,
  SHARED_LOOT_SECONDS,
  SHELF_PRICES,
  SOMNIO_CONSTANTS,
  SWAP_COOLDOWN_SECONDS,
  THROW_DISTANCE,
  SPEECH,
  WEAR,
  TELEGRAPHS,
  ability,
  abilityAllowed,
  abilityAt,
  abilityCost,
  abilityCostFor,
  afterMoonstrike,
  freeAbilityUses,
  advancedQuests,
  bossHarm,
  bossHealth,
  bossParty,
  bossSummons,
  byDreamers,
  abilityChannelSeconds,
  abilityCooldownSeconds,
  abilityRank,
  activeBuild,
  addItem,
  barOf,
  chooseSpec,
  areaRecipients,
  bagHasRoom,
  isBossKindId,
  isBroodKindId,
  missesFor,
  ownedItems,
  withMisses,
  boardDay,
  boltFlightSeconds,
  bountyIdOf,
  bountyLands,
  bountiesOfferedAt,
  balancePerSecond,
  bodiesBlock,
  bossMoves,
  callPoints,
  buyBackable,
  buildSpaceCollision,
  buyable,
  canStand,
  chestMessage,
  clearLanding,
  coinPileSize,
  coinPiles,
  collectsTrophy,
  companionShare,
  conditionOf,
  crumble,
  darkHarm,
  dayGoods,
  designOf,
  dialogStepFits,
  distance,
  draggedFacing,
  drivesOff,
  droppableCoins,
  droppableItem,
  dryLanes,
  effect,
  effectAbsorb,
  effectHarmPerSecond,
  effectHealthPerSecond,
  effectSeconds,
  effectSecondsFor,
  eliteTrait,
  engageAction,
  entryAt,
  entryNearest,
  equipItem,
  fallenLanding,
  forSwimmers,
  floodedLanes,
  fullPools,
  gained,
  gaitAllowed,
  gaitMetersPerSecond,
  gearRefusal,
  goodPrice,
  grantItem,
  groupDone,
  avoidanceOf,
  facesStrike,
  criticalAmount,
  dreamerCritChance,
  handAllows,
  hasWayOut,
  heading,
  heldQuest,
  hourOfDay,
  headingFromCardinal,
  facingToward,
  headingFromVector,
  pointAhead,
  pointRect,
  beachSpot,
  chargeRun,
  clamp,
  fallenRock,
  fitsSeenGrid,
  laidArea,
  laneAt,
  rockStands,
  rotationMoves,
  runReaches,
  inventoryMessage,
  itemMessage,
  itemState,
  isAbilityId,
  isBountyId,
  isClear,
  isLegalMove,
  isMarketWare,
  isQuestId,
  isSummonedKindId,
  isTalentId,
  leapEnd,
  learnTalent,
  ledTo,
  listeningRank,
  localizedDialogLine,
  masterRole,
  mayAccept,
  mayPlace,
  mayTake,
  mayShare,
  mayTakeBounty,
  maxPools,
  countingEquipment,
  countingSetBonuses,
  countingStats,
  flungSeconds,
  footingAfterBlow,
  forbidsStriking,
  FRESH_FOOTING,
  mendAmount,
  mendExperience,
  moonlitEdgeMends,
  mendReaches,
  raiseReach,
  raises,
  moveBreaksChannel,
  offHandCostShare,
  offHandSwing,
  offHandTakesWeapons,
  PATHS,
  monsterKind,
  namedElite,
  nightmareExperience,
  nightmareHealth,
  spawnRespawnSeconds,
  moveItem,
  moveRefusal,
  neighborSectors,
  newItemId,
  nextLastSeen,
  npcBodies,
  npcsInWalk,
  npcEntityId,
  npcReadSeconds,
  noticeRadius,
  landLevels,
  outdoorDoorIds,
  placedFixtures,
  placedThings,
  placedSeats,
  commonInstance,
  pointsSpentInBuild,
  poolShare,
  pushLanding,
  putInChest,
  raiseSecondsFor,
  raiseWorkOver,
  quest,
  questCarriedBy,
  questsMessage,
  progressionMessage,
  reachDistance,
  reachedAt,
  reachedFrom,
  inReach,
  reaches,
  rectBetween,
  rectCenter,
  rectContains,
  resetBuild,
  repairAllPrice,
  resetPrice,
  reveal,
  resolveDoor,
  rollDrops,
  rollQuestGear,
  ropeAfter,
  scatterLandings,
  scaled,
  salePrice,
  reposed,
  sameSeat,
  seatAt,
  seatOf,
  slidesTo,
  seatExit,
  floorSitTurns,
  looksAround,
  sellableItem,
  shareOutcomeFor,
  sectorAt,
  sectorPointInSpace,
  sectorView,
  shieldedHarm,
  soldToShopAfterSale,
  spawnArea,
  spawnRoute,
  speechClarity,
  healthPerSecond,
  spiritPerSecond,
  staysAt,
  warms,
  specRefusal,
  stowedFor,
  straightLegClear,
  sunIsUp,
  nightmareCritChance,
  strikeChance,
  thingId,
  thingStanding,
  threatStanding,
  sureStepped,
  swingAllowed,
  swingFreed,
  trueAim,
  swingFor,
  swingGivenBack,
  swingMeets,
  takeFromChest,
  takenRank,
  shoreMeters,
  telegraph,
  telegraphCovers,
  tideAt,
  waveFront,
  waveReaches,
  waveSeconds,
  threatRaised,
  turnInFor,
  turnInGrant,
  turnInExperience,
  turnInLevel,
  turnedInAt,
  underSky,
  unequipItem,
  visiting,
  wardShare,
  wholeAmount,
  withBar,
  withItem,
  withAccepted,
  withAcceptedBounty,
  withBoardDay,
  withFall,
  withHandled,
  withRepaired,
  withShelf,
  withTurnedIn,
  withoutItem,
  withoutOne,
  withoutQuest,
  throwLanding,
  withinPickupReach,
  withinSpeakingDistance,
  worldSecondsAtWallTime,
  wornBy,
} from '@somnio/core';
import { coreCatalog, lookupIn } from '@somnio/core/catalog';
import type {
  Ability,
  AbilityBody,
  AbilityDeed,
  AbilityId,
  Body,
  BossBeat,
  BossBuds,
  BossCall,
  BossCharge,
  BossMove,
  BossMoves,
  BossRocks,
  BossTide,
  BountyLand,
  Build,
  Character,
  ChargeRun,
  Chest,
  DialogStep,
  DueBossMoves,
  EffectId,
  EliteTraitId,
  CritKind,
  EngageAction,
  EngageTarget,
  Equipment,
  FlungBlow,
  SwingFooting,
  FreeUseFacts,
  Hatches,
  Heading,
  Inventory,
  InventoryChange,
  Item,
  ItemInstance,
  LyingDrop,
  MonsterKind,
  MonsterKindId,
  ModelRegistry,
  MonsterSpawn,
  MoveState,
  PlacedFixture,
  PlacedModel,
  PlacedSeat,
  PlacedThing,
  Point,
  Progression,
  QuestCarrier,
  QuestLog,
  QuestObjective,
  QuestTerms,
  Rect,
  Rope,
  RotationBossMoves,
  SeatEntry,
  Sector,
  SectorNPC,
  SetBonuses,
  SharedQuest,
  Space,
  TalentId,
  SpaceCollision,
  Stats,
  Swing,
  TelegraphCast,
  WalkRegion,
} from '@somnio/core';
import { encodeOrWarn } from '../connection/encodeFrame.ts';
import { LogThrottle } from '../connection/logThrottle.ts';
import type { ConnectionOutbox } from '../connection/outbox.ts';
import type { Logger } from '../logging.ts';
import { counterpartOf } from '../sectors/sectorCache.ts';
import type { LoadedWorld } from '../sectors/sectorCache.ts';
import { outfitOf } from './outfit.ts';
import { PersonalDrops } from './personalDrops.ts';
import { randomInRange, randomUnit, systemRandom } from './random.ts';
import type { RandomSource } from './random.ts';
import { Ways, metersLeft } from './ways.ts';
import type { Course, Errand } from './ways.ts';

/**
 * What the rules read of a dreamer's progression, people, and gear, which every step asks for and only a
 * change of one of the three moves (`readingsOf`).
 */
interface Readings {
  progression: Character['progression'];
  people: Character['people'];
  equipped: Equipment;
  build: Build;
  counting: Equipment;
  stats: Stats;
  setBonuses: SetBonuses;
}

interface PlayerSlot {
  character: Character;
  inventory: Inventory;
  /** The last `readingsOf`, `undefined` until the first. */
  readings: Readings | undefined;
  /** What the dreamer sold the shopkeeper here, newest first, to buy back until they leave the space. It is never saved. */
  soldToShop: ItemInstance[];
  outbox: ConnectionOutbox;
  /** The language NPCs speak to this player in. */
  locale: Locale;
  gait: Gait;
  /** The sector the player stands in, which decides what they are sent. */
  sector: string;
  /** The meters the player may still move, as of `allowanceAt`. */
  allowance: number;
  allowanceAt: number;
  /**
   * A Lunge's leap: the meters it may still carry, the target it heads for, and where that target
   * stood as it was used. Progress toward the target, where the server holds it now or where it
   * stood then, spends them (`leapCarried`).
   */
  leap: { meters: number; targetId: string | undefined; aimedAt: Point };
  rejectionLog: LogThrottle;
  /**
   * What recovery has not yet moved into `character.energy`, which holds whole numbers only. Each
   * is under one unit, and none is saved.
   */
  carry: { health: number; balance: number; spirit: number };
  swingReadyAt: number;
  mendReadyAt: number;
  /**
   * What the dreamer's own last blows leave for their next swing: True Aim's miss, Alternating
   * Hands' landed swing, and Riposte's free swing (`swingFreed`).
   */
  footing: SwingFooting;
  /** When a Twinblade's off hand swings next, midway between the main hand's swings (Second Blade); none while no swing of the main hand has set it. */
  offHandAt: number | undefined;
  /** The nightmare the dreamer's hits in a row land on and how many have, which Single-Minded adds to. */
  streak: { monsterId: string; hits: number } | undefined;
  /** The swings in a row of the dreamer's that landed, which Heavy Moon counts. */
  landedInRow: number;
  /** The strikes at the dreamer still to miss after their Lunge (Sidestep). */
  sidesteps: number;
  /** The Moonstrikes the dreamer used, which a set's `freeMoonstrikeEvery` counts. */
  moonstrikes: number;
  /** The swings of slot 1 of the dreamer's that landed, which a set's `doubledEvery` counts. */
  landedSwings: number;
  /** Whether the dreamer has used Lunge and not swung slot 1 since, which a set's `lungeSwing` reads. */
  lunged: boolean;
  /** The hands that have swung in the dreamer's Flurry under way, whose first swing a set's `flurryFirstSwingsLand` lands. */
  flurryHands: Set<Hand>;
  /** The touches of slot 1's mend the dreamer made, which a set's `freeTouchEvery` counts. */
  touches: number;
  /**
   * The dreamers the Healer's mend touched while below half their Health since they last stood at
   * half or more, whose first such touch a set's `lowFirstTouch` deepens.
   */
  touchedLow: Set<string>;
  /** When each talent that acts once in a while may act again: Last Stand, Swift Light, Last Light. */
  talentReadyAt: Partial<Record<TalentId, number>>;
  /** When the dreamer last reported a move with length, from which Listening counts them still (`listeningRank`). */
  stillSince: number;
  /** Whether the dreamer was last told a nightmare fights them (`fight`). Every dreamer enters a space told they are out of one. */
  fightTold: boolean;
  /** Nightmares leave the dreamer alone until this moment. */
  graceUntil: number;
  condition: Condition;
  /** What everyone who sees the dreamer was last shown of what they wear and hold. */
  outfit: ItemPiece[];
  /** The pose the dreamer's body holds until they stand. */
  pose: Pose | undefined;
  /** The seat they sit on, exactly while the pose is `seated`. */
  seat: SeatRef | undefined;
  /** The entry of their seat the dreamer sat down from, exactly while they are `seated`, which their seat's exit is found from (`seatExit`). */
  seatEntry: Point | undefined;
  /**
   * The index, among their place's entries, of the entry a fall stood the seated dreamer onto. The
   * posture that then stands them up names it without moving them again.
   */
  stoodOnto: number | undefined;
  /**
   * The dreamer's placement revision. It starts where their join puts it and goes up by one each
   * time a seat's own move places them: sitting down, sliding along a bench, and standing up off a
   * seat. Their own `posture` frame says it, and each `move` names the last they applied, so the
   * server tells a report measured from before a placement from one measured after it.
   */
  placementRevision: number;
  /** The way a floor sit sat down facing, exactly while the pose is `sitting`, which its turns count from. */
  sitFacing: Heading | undefined;
  /** The quarter turns a sitter's body has taken on the spot, from their seat's way or `sitFacing`, 0 for any other pose. */
  turn: number;
  /** Whether the dreamer has put away what their hands hold, so they are drawn empty. */
  sheathed: boolean;
  /** The health nightmares took from the dreamer that no Healer has mended yet, while there is any. */
  wounds: Wounds | undefined;
  /** The level of the nightmare that felled the dreamer, while they lie fallen, which a raise pays by. */
  felledLevel: number | undefined;
  /** The raise this fallen dreamer is being given, by every Healer holding on. */
  raise: Raise | undefined;
  /** The hold another dreamer drags this fallen one by: who holds them, and the rope, from the holder to this body, through the bends it wraps round. */
  held: { holderId: string; rope: Rope } | undefined;
  /**
   * The thing of the land the dreamer handles for a quest, and when it is done, unless a step, a strike at
   * them, or the like breaks it off first (`breakHandling`).
   */
  handling: { placed: PlacedThing; endsAt: number } | undefined;
  /** Since when the dreamer has held each place a quest they hold asks them to stay in, by its objective, while they stand in it. */
  stays: Map<QuestObjective, number>;
  /** The quest another dreamer here shared with this one, awaiting their answer. */
  questOffer: QuestOffer | undefined;
  /** The entity the dreamer chose to act on. It is let go once it is out of their view. */
  target: string | undefined;
  /** Whether slot 1 is on: the dreamer attacks their target, a nightmare, or a Healer mends or raises their target, a dreamer. */
  engaged: boolean;
  /** Whether everyone who sees the dreamer was last told they stand squared up to strike, which the step brings in line with `attackingNow`. */
  attacking: boolean;
  /** When the step last told everyone who sees the dreamer of a change of their stance. */
  attackingSentAt: number;
  /** The health share of their target last sent to the dreamer, and when. */
  vitals: { entityId: string; health: number; at: number } | undefined;
  /** The sectors the dreamer explored more of since they were last told (`sendSeenGround`). */
  revealed: Set<string>;
  /** The health share of each dreamer near this one as last sent to them, by entity id, and when. */
  nearbyVitals: { shares: ReadonlyMap<string, number>; at: number };
  /** The nightmares after the dreamer, as last sent to them. */
  hunters: readonly string[];
  /** Where they stood in the mind of their target, a nightmare, as last sent to the dreamer, and when. */
  threat: (ThreatMessage & { at: number }) | undefined;
  effects: HeldEffect[];
  /** When the global cooldown ends, and when each ability's own does; an ability left out is ready. */
  globalReadyAt: number;
  readyAt: Partial<Record<AbilityId, number>>;
  /** When the dreamer may next swap places with another, push another, and start following another. */
  swapReadyAt: number;
  pushReadyAt: number;
  followReadyAt: number;
  /** The channel under way, during which slot 1 holds and no other ability is used. */
  channel: Channel | undefined;
}

/**
 * Health nightmares took from a dreamer, which a Healer gains experience for mending, and the level
 * of the lowest of the nightmares that took it. It is never more than the health they miss.
 */
interface Wounds {
  health: number;
  level: number;
}

/** A timed effect an entity holds: until when, who put it on them, and at what rank. */
interface HeldEffect {
  effectId: EffectId;
  endsAt: number;
  sourceId: string;
  rank: number;
  /** A heal over time gives its holder health once a second: when it next does, and the part of a whole health owed from those before. */
  heal: { perSecond: number; nextAt: number; owed: number } | undefined;
  /**
   * A harm over time does its holder harm once a second: when it next does, the part of a whole
   * owed, and the seconds it has done so, which Gift of the Dark counts.
   */
  harm: { perSecond: number; nextAt: number; owed: number; ticks: number } | undefined;
  /** What a shield still takes in its holder's place; `undefined` for an effect that is no shield. */
  shield: number | undefined;
}

/** An ability being channeled: whom it lands on, at what rank, and when. */
interface Channel {
  abilityId: AbilityId;
  recipientId: string;
  rank: number;
  endsAt: number;
}

/** Harm sent at a nightmare as a bolt, landing on it when the bolt arrives. */
interface Bolt {
  caster: PlayerSlot;
  monster: MonsterRuntime;
  damage: number;
  landsAt: number;
}

/** A boss's blow flung at a foe beyond its reach, striking them when it arrives. */
interface FlungStrike {
  monster: MonsterRuntime;
  target: Foe;
  landsAt: number;
}

/** The light a Moonmender's Shared Light leaves on the ground (Pool of Light). */
interface PoolOfLight {
  id: string;
  casterId: string;
  center: Point;
  sector: string;
  endsAt: number;
  nextAt: number;
}

interface Raise {
  /** The pace-seconds done by `accruedAt`, up to the raise time: each Healer holding on adds one a second. */
  work: number;
  /** When `work` was last brought up to, by `accrueRaise`. */
  accruedAt: number;
  /** The Healers holding on, in the order they took hold. */
  holders: string[];
  /** Each Healer who has held on, also after they dropped out: the seconds held and the spirit paid for them. */
  shares: Map<string, { seconds: number; charged: number }>;
}

/** A quest shared with a dreamer: by whom, and until when they may take it on. */
interface QuestOffer {
  offerId: number;
  shared: SharedQuest;
  fromId: string;
  endsAt: number;
}

interface NPCRuntime {
  id: string;
  sector: string;
  definition: SectorNPC;
  position: Point;
  /** The place a `seated` one sits on: the one whose point it stands on. */
  seat: PlacedSeat | undefined;
  /** The dreamer who asked it to go on, while it says the steps of its dialog that fit them. */
  targetingEntity: string | undefined;
  /** The reading deadline of the last line it said, greeting or step. Only saying a line sets it. */
  readyAt: number;
  /** When it last said a line, greeting or step. */
  lastSaidAt: number;
  /** The dreamer it last said a line to. */
  lastSaidTo: string | undefined;
  /** Whether the dreamer it talks to asked for the next step early. */
  skipAsked: boolean;
  /** Where the search for the next step that fits begins: just past the step last said, and 0 as a conversation starts. */
  stepIndex: number;
  /** The dreamers within speaking distance it has taken note of, so each is greeted once per approach. */
  near: Set<string>;
  /** When it last greeted each dreamer in the space. */
  greetedAt: Map<string, number>;
}

interface MonsterRuntime {
  id: string;
  kindId: MonsterKindId;
  kind: MonsterKind;
  /** Set on an elite, which spawns with more health and drops better. */
  trait: EliteTraitId | undefined;
  /** When a renewing trait whose effect has ended puts it on again. */
  traitRenewsAt: number | undefined;
  sector: string;
  position: Point;
  /** Toward where it means to go, even when its way is blocked, and toward whoever it strikes. Otherwise it keeps the facing it last had, south until it first turns. */
  facing: Heading;
  health: number;
  healthMax: number;
  condition: Condition;
  strikeReadyAt: number;
  /** The spawn keeping it alive, a slot of which its fall, or its leaving walled off, frees; none for a summon a boss brought into its fight. */
  timer: MonsterSpawnTimer | undefined;
  /** The boss that called it up, whose fight it lasts no longer than. */
  summoner: MonsterRuntime | undefined;
  /** Set on a summon that flies to feed its boss: the call it came at. */
  call: SummonCall | undefined;
  /** Set on a boss: its moves and how they stand. */
  boss: Boss | undefined;
  /**
   * Its spawn's area in the space, its summoner's for a summon: where it spawns, wanders, and goes
   * back to. A confined nightmare (`confined`) chases only dreamers standing inside, and never leaves it.
   */
  area: Rect;
  phase: MonsterPhase;
  /**
   * The gait of the last step it took, a walk before its first. It walks on a wander, into its pen, and back to
   * its rest after a charge, jogs when slowed in a chase, and runs otherwise. One that lies in wait is at a
   * walk as long as it lies hidden, and no longer from when it starts to come out. A stirred egg is at a run,
   * which shows that it stirred.
   */
  gait: Gait;
  /** Set on an egg once something stirred it: when it hatches, at the earliest. */
  hatchesAt: number | undefined;
  /** Until when it is coming out of hiding, doing nothing else. */
  outAt: number;
  /** When it may next pick a point of its area to wander to. */
  wanderAt: number;
  /** Set on a roamer: the route it walks in a loop in place of wandering, and the index of the point it walks to next. */
  route: { points: Point[]; next: number } | undefined;
  /**
   * Where it last stood at rest or wandering before it set off, to fight or to follow, or a roamer's
   * next route point: where a return walks it back to. Always inside its area, since it rests and
   * wanders only there and its route lies in it, and a return held up outside the area by a body on
   * it takes a free point of the area near it instead (`rehome`).
   */
  home: Point;
  /** The side it last turned to round something in its way. */
  steerSide: 1 | -1;
  /** How it gets to where it means to go (`Ways.lead`), none while it goes nowhere. */
  course: Course | undefined;
  /** The foes it found no way to, by their entity id. It hunts none of them until it finds one, but with nobody else to hunt it goes on after those it holds threat against, and a confined one after any it notices. */
  cutOff: Map<string, CutOff>;
  /** Since when it has hunted only foes it has no way to. */
  cutOffSince: number | undefined;
  /**
   * The fewest meters it has had left of its way to `home` on the current return, and when. A new home (`rehome`) sets
   * both afresh, and once `homeBestAt` is `HOME_PROGRESS_SECONDS` past, `walkHome` tries only the
   * straight step.
   */
  homeBest: number;
  homeBestAt: number;
  /**
   * When it last came `HOME_PROGRESS_METERS` nearer home on the current return, or set out on it:
   * what `STUCK_RETURN_SECONDS` counts from. A new home leaves it be, so no number of them puts off
   * the leaving of one walled off from home.
   */
  homeNearedAt: number;
  /** Set once it is driven off: it lies until this moment and does nothing. */
  lyingUntil: number | undefined;
  effects: HeldEffect[];
  /** The threat each dreamer on its table has raised against it, by their entity id. */
  threat: Map<string, number>;
  /** The foe it is after in a fight this step, the one it chases or else the one it strikes or would strike, by their entity id. */
  aimedAt: string | undefined;
  /**
   * Every dreamer who fought it in this fight, by their entity id: each its table has held, each who
   * helped one it fought, and for a boss each who fought one of its summons. It keeps them whatever
   * drops them from the table. A fight's beginning starts it afresh from the table, and giving up
   * forgets them all.
   */
  fought: Set<string>;
  /** The dreamers who struck it from within its reach since its last turn. At its next it may answer one, and forgets the rest. */
  answerDue: Set<string>;
  /**
   * What a set reads as a dreamer's first at it, each by its kind and the dreamer's id: `swing:` a
   * swing of slot 1, `bolt:` a Dream-Bolt, and `shade:` a strike of their Shade. It goes with the
   * nightmare.
   */
  firsts: Set<string>;
}

/**
 * A dreamer's summon, the Shadecaller's Shade. It is kept apart from the nightmares (`summons`), so
 * nothing that runs, wakes, targets, strikes, taxes, or pays a nightmare ever meets one, and no
 * dreamer harms or mends it. Nightmares fight it as they fight a dreamer (`Foe`), and nothing raises it.
 */
interface SummonRuntime {
  /** `summon:` and its owner's id (`summonEntityId`), so an owner has one at a time. */
  id: string;
  ownerId: string;
  sector: string;
  position: Point;
  facing: Heading;
  gait: Gait;
  health: number;
  healthMax: number;
  condition: Condition;
  strikeReadyAt: number;
  effects: HeldEffect[];
  steerSide: 1 | -1;
  /** Set as it is recalled: it fights nothing, and no nightmare notices it, until its owner next acts on a nightmare. */
  recalled: boolean;
  /** The nightmare it fights now, which Leaping Shade leaps to as it changes. */
  foeId: string | undefined;
  /** The share of its health its owner was last sent, to two decimals. */
  sentHealth: number | undefined;
}

/** Whom a nightmare turns on: a dreamer, or a dreamer's summon. */
type Foe = PlayerSlot | SummonRuntime;

/** What holds effects: a dreamer, a nightmare, or a summon. */
type Holder = PlayerSlot | MonsterRuntime | SummonRuntime;

/** What a harm did as it landed: the health it took, what a shield took of it, and whether it was a critical strike. */
interface Landing {
  landed: number;
  absorbed: number;
  crit: boolean;
}

/** A dreamer's blow that hit: the harm that landed, and whether it was a critical strike. */
interface Struck {
  landed: number;
  crit: boolean;
}

/** A foe a nightmare found no way to: where they stood, when it last looked, and whether it waits to look again. */
interface CutOff {
  at: Point;
  soughtAt: number;
  sought: boolean;
}

/**
 * What a nightmare is about. At `rest` it stands, noticing. On a `wander` it walks at its stroll
 * speed to a point of its area, noticing. On a `follow` it is aware of a leader that set off, still until
 * `from` and then following it, and `alerted` once it has stirred its own neighbors. In a `fight`
 * it chases, leashed to `from`, where the fight began, unless confined. On a `return` it walks back
 * to its `home`, `evading` everything after a give-up until stalled outside its area, and nothing
 * after a lead it lost. `penned`, led where a quest asked, it evades everything, walks to `in`, stands
 * there until `until`, and then returns. With a `bed`, the way it faces in it, it lies down there instead.
 * Its `rest` is `asleep` from when it begins to lie down and `rising` while it stands up, each with an
 * `until` of its own.
 */
type MonsterPhase =
  | { at: 'rest' }
  | { at: 'wander'; to: Point }
  | { at: 'follow'; leaderId: string; from: number; alerted: boolean }
  | { at: 'fight'; from: Point }
  | { at: 'return'; evading: boolean }
  | { at: 'penned'; until: number; in: Point; bed?: Heading; rest?: 'asleep' | 'rising' };

type PennedPhase = Extract<MonsterPhase, { at: 'penned' }>;

/**
 * A boss's moves, and how they stand: whom its fight is with, the telegraphs under way, when a boss
 * on the `due` schedule may next cast each move and call its summons up, how a rotation boss's fight
 * stands, and when it gives its fight up.
 */
interface Boss {
  moves: BossMoves;
  /**
   * The level of every dreamer who takes part in this fight, by their entity id: each who stood in its
   * chamber as it began, and each who fought it since or helped one who did (`joinBossFight`). It keeps
   * whoever leaves or falls, so nobody counts twice and the boss never shrinks.
   */
  dreamers: Map<string, number>;
  /**
   * When it gives its fight up, `giveUpSeconds` after it last had someone to chase in a fight. None
   * while it has someone to chase, and none outside a fight, so it gives up once per fight.
   */
  givesUpAt: number | undefined;
  /** Every telegraph under way, each laid where the boss stood, or where a bud landed, as it was cast. */
  casts: BossCast[];
  /** When a boss on the `due` schedule may next cast each of its moves, in their order; armed afresh with `callReadyAt` as each fight begins. */
  readyAt: number[];
  callReadyAt: number;
  /** How a rotation boss's fight stands, armed afresh as each fight begins. */
  rotation: RotationFight | undefined;
}

/**
 * A boss's telegraph under way: its id and kind, where it was cast, when it strikes, and its whole
 * warning. A move strikes for `harmShare` of its kind's harm. `caughtAtCast` says whether a dreamer
 * stood in its area as it was cast. `from` says what laid it: a `due` boss's move, by its place among
 * the moves, a rotation boss's beat, or a bud of a flight. A charge has its `run`, which begins as its
 * warning ends and lasts until the boss has run its line (`runCharge`), and a wave the `beach` it rolls
 * up from then on (`runWave`). Either has a `sweep`.
 */
interface BossCast extends TelegraphCast {
  id: string;
  kind: TelegraphKind;
  endsAt: number;
  totalSeconds: number;
  harmShare: number;
  caughtAtCast: boolean;
  from: { act: 'due'; index: number; move: BossMove } | { act: 'beat' } | { act: 'bud'; flight: BudFlight };
  sweep?: Sweep;
  run?: ChargeRun;
  beach?: Beach;
}

/**
 * How a move that sweeps over its area, rather than striking all of it at once, stands: how far it had
 * come `at` the last step, in meters, a charge's down its line and a wave's front down the beach, whom
 * it `struck`, and how many dreamers it `caught`.
 */
interface Sweep {
  at: number;
  struck: Set<string>;
  caught: number;
}

/** The buds one fling laid, by the boss's `buds`: how many it laid, and how many of them opened. */
interface BudFlight {
  moves: BossBuds;
  buds: number;
  opened: number;
}

/**
 * A rotation boss's fight: when the next cycle starts, the beats due and not yet done, the phases entered, and
 * the moves cast once already. `stillUntil` is until when a call, a fling, or lying spent holds it. `release`
 * is a call's release still to come, `firstCall` whether its first call is, and `walksBack` whether it walks
 * back to where it rests after a charge that met nothing. `dry` are the lanes its last wave left dry, and
 * `turns` how many moves it cast by turns. `wading` holds for how long each dreamer past the tide line has
 * stood there since the sea last harmed them.
 */
interface RotationFight {
  nextCycleAt: number;
  pending: { at: number; beat: BossBeat }[];
  phases: number;
  cast: Set<string>;
  stillUntil: number;
  dry: number[];
  turns: number;
  wading: Map<string, number>;
  release: { at: number; count: number; call: BossCall } | undefined;
  firstCall: boolean;
  walksBack: boolean;
}

/** One call's summons, by the boss's `call`: how many came, how many fed the boss or were driven off, and who drove them off. */
interface SummonCall {
  moves: BossCall;
  summons: number;
  fed: number;
  ended: number;
  breakers: Set<string>;
}

/**
 * What a drop is: a whole item, of which whoever is shown the drop sees only what
 * `lootContentsMessage` says until they pick it up, the trophy of a nightmare kind, which never enters
 * the bag, or a pile of coins, which goes into the purse.
 */
type LootContents = { kind: 'item'; item: Item } | { kind: 'trophy'; monsterKind: MonsterKindId } | { kind: 'coins'; amount: number };

/**
 * A drop lying on the ground until it is picked up: one from a nightmare for one dreamer alone,
 * which lies until they leave the world or it is their oldest of its sort past `MAX_PERSONAL_DROPS`,
 * or an item or coins a dreamer threw, for anyone, which lie until they have lain there too long or
 * are the space's oldest of their sort past `MAX_SHARED_DROPS`.
 */
interface Loot {
  lootId: string;
  /** The dreamer it lies for alone; none for what a dreamer threw. */
  ownerId: string | undefined;
  position: Point;
  /** The sector it lies in, by whose interest what a dreamer threw is shown. */
  sector: string;
  contents: LootContents;
  /** When what a dreamer threw is gone; none for a drop from a nightmare. */
  expiresAt: number | undefined;
}

/** A live door of the space whose counterpart lies in another space: a yell near it is heard on the far side. */
interface Doorway {
  /** The door's own opening, in this space. */
  near: Point;
  spaceId: string;
  /** The counterpart's opening, in its space, where the voice comes out. */
  far: Point;
}

interface Voice {
  entityId: string;
  /** The speaker's name as written, a dreamer's or an NPC's, or a nightmare's core catalog key, which each listener reads in their own language. */
  name: { written: string } | { key: string };
  kind: SpeechKind;
  /**
   * A dreamer's words as said, or a line of the dialog catalog: an NPC's to a dreamer, greeting or
   * step, or a boss's, which names no one. Each listener hears a catalog line in their own language.
   */
  line: { words: string } | { text: string; targetName?: string };
}

/**
 * A line as said once. Every listener's crumble of it draws on the same `rolls`, each drawn when the
 * first listener needs it. So one who hears it less clearly misses every word a clearer one missed,
 * and listeners who pool what they heard learn no more than the clearest of them, except words a
 * cut to the say cap took from that one's end. That holds among listeners who hear it in one
 * language: an NPC's line in two languages is two texts, whose words the same rolls pick apart.
 */
interface Utterance {
  voice: Voice;
  rolls: number[];
}

/** Per-`MonsterSpawn` cadence: while fewer than `maxAlive` of its monsters live, it spawns one at `spawnAt`. */
interface MonsterSpawnTimer {
  sector: Sector;
  definition: MonsterSpawn;
  alive: number;
  spawnAt: number;
  /** Set for the spawn of a boss that keeps a beach. */
  beach: Beach | undefined;
}

/**
 * A boss's beach, laid round the `spot` it rests on, and its tide: on its way since `turnedAt` from
 * where it left `from` meters of sand to where it leaves `to`. It outlasts the boss, so it is there
 * while none stands.
 */
interface Beach {
  sector: string;
  moves: BossTide;
  spot: Point;
  tide: { from: number; to: number; turnedAt: number };
}

/** A yell's way into another space, through one door: it comes out at `source` already `baseMeters` along. */
export interface DoorVoice {
  spaceId: string;
  source: Point;
  baseMeters: number;
}

/** A yell spoken near doors, for the router to carry into the spaces beyond them. */
export interface YellThroughDoors {
  utterance: Utterance;
  voices: DoorVoice[];
}

/**
 * What a dreamer carries through a door or a wake, and back after a disconnect, but is never
 * saved. Each effect they hold, each cooldown running, and the swing and touch timers come with the
 * seconds each has left. The movement allowance comes as it stood.
 */
export interface PlayerTransient {
  /**
   * `shield` is what a shield still takes, and `heal` the seconds until a heal over time next gives
   * health, the part of a whole it owes, and the health a second it gives, carried so a door neither
   * makes a worn shield whole nor costs a heal its time or changes its pace.
   */
  effects: {
    effectId: EffectId;
    seconds: number;
    sourceId: string;
    rank: number;
    shield?: number;
    heal?: { seconds: number; owed: number; perSecond: number };
  }[];
  globalSeconds: number;
  cooldowns: { abilityId: AbilityId; seconds: number }[];
  /** The seconds until each talent that acts once in a while may act again. */
  talentCooldowns: { talentId: TalentId; seconds: number }[];
  swapSeconds: number;
  pushSeconds: number;
  followSeconds: number;
  swingSeconds: number;
  mendSeconds: number;
  /** Meters. */
  allowance: number;
  /** How long the dreamer was out of the world, which refills the allowance on arrival: 0 for a door. */
  awaySeconds: number;
  /** Whether their hands are sheathed. It carries through a door and a wake, and a return after a disconnect starts drawn. */
  sheathed: boolean;
  /**
   * The placement revision the next join starts from: one past the last the dreamer was placed at,
   * so a report from the space left is older than any in the space entered. A return after a disconnect starts at 0.
   */
  placementRevision: number;
  /** The health nightmares took that no Healer has mended yet, which a wake clears. */
  wounds: Wounds | undefined;
  /** The level of the nightmare that felled them, which a wake clears. */
  felledLevel: number | undefined;
}

export interface PlayerCheckpoint {
  character: Character;
  inventory: Inventory;
}

/** A player taken out of the space: what is saved of them, and what they carry on but is never saved. */
export interface PlayerHandOver {
  checkpoint: PlayerCheckpoint;
  transient: PlayerTransient;
}

/** What a joining player and every NPC start at; a player's own gait arrives with their first move. */
const DEFAULT_GAIT: Gait = 'jog';
/**
 * A player's movement budget accrues on the server's clock at running speed with a quarter to
 * spare, and holds `MOVE_ALLOWANCE_SECONDS` of it: the reports a stalled connection held back arrive
 * together, and a client that never outran its gait is not to be corrected for them.
 */
const ALLOWANCE_METERS_PER_SECOND = gaitMetersPerSecond('run') * 1.25;
const ALLOWANCE_CAP_METERS = ALLOWANCE_METERS_PER_SECOND * MOVE_ALLOWANCE_SECONDS;

/** What a first join starts from: nothing running, and a full allowance. */
export const NO_TRANSIENT: PlayerTransient = {
  effects: [],
  globalSeconds: 0,
  cooldowns: [],
  talentCooldowns: [],
  swapSeconds: 0,
  pushSeconds: 0,
  followSeconds: 0,
  swingSeconds: 0,
  mendSeconds: 0,
  allowance: ALLOWANCE_CAP_METERS,
  awaySeconds: 0,
  sheathed: false,
  placementRevision: 0,
  wounds: undefined,
  felledLevel: undefined,
};

/**
 * How long away until a dreamer who left with `transient` comes back as a first join would: every
 * timer and effect run out, and the allowance refilled as `attach` refills it. Wounds and a fall
 * never run out, so a dreamer who left with either never does.
 */
export function settledAfterSeconds(transient: PlayerTransient): number {
  if (transient.wounds !== undefined || transient.felledLevel !== undefined) return Infinity;
  return Math.max(
    transient.globalSeconds,
    transient.swapSeconds,
    transient.pushSeconds,
    transient.followSeconds,
    transient.swingSeconds,
    transient.mendSeconds,
    ...transient.effects.map((held) => held.seconds),
    ...transient.cooldowns.map((cooldown) => cooldown.seconds),
    ...transient.talentCooldowns.map((cooldown) => cooldown.seconds),
    (ALLOWANCE_CAP_METERS - transient.allowance) / ALLOWANCE_METERS_PER_SECOND,
  );
}
/** Minimum gap between one player's rejected-move warnings. */
const REJECTED_MOVE_LOG_INTERVAL_MS = 5000;
const PLACEMENT_ATTEMPTS = 64;
/**
 * The longest a spawn waits to fill at first, when its space starts: a boss's long respawn holds it
 * back only after it is driven off, not after every restart.
 */
const FIRST_FILL_SECONDS = 60;
/** How long a nightmare led where a quest asked is penned before it walks home, its way to the middle included. One with a bed has that long to come to it. */
const PENNED_SECONDS = 60;
/** How long one led to a bed sleeps there from when it starts to lie down, and how long it takes to stand up again. */
const BEDTIME = { sleepSeconds: 55, riseSeconds: 4.5 };
/** The nearest a minion is called up to its boss, center to center. */
const MINION_NEAREST_METERS = 1;

/** The `gorged` stacks a rotation boss's call lays, one more for each summon that feeds it. */
const GORGED_STACKS: readonly EffectId[] = ['gorged-1', 'gorged-2', 'gorged-3', 'gorged-4'];
/** The `blood` stacks a boss with a `bloodShare` holds, one more for each dreamer a move of its catches (`tasteBlood`). */
const BLOOD_STACKS: readonly EffectId[] = ['blood-1', 'blood-2', 'blood-3', 'blood-4'];
/**
 * How far every body has to be from a fallen rock for it to stand again outside a fight, so none is caught in
 * it, even one whose client has yet to hear of it.
 */
const ROCK_CLEAR_METERS = 2;

/** The turns off its bearing a bud may land at, nearest first, where nothing on the bearing is. */
const BUD_TURNS = [0, 10, -10, 20, -20, 30, -30, 45, -45, 60, -60];
/** How much shorter each try of a bud's landing falls, from as far as it was thrown to its nearest reach. */
const BUD_STEP_METERS = 0.25;
/**
 * How far out from a home with a body on it a returning nightmare looks for another (`rehome`), in
 * rings `REHOME_RING_METERS` apart of `REHOME_RING_POINTS` points each.
 */
const REHOME_METERS = 3;
const REHOME_RING_METERS = 0.25;
const REHOME_RING_POINTS = 16;
/**
 * A nightmare walking home that has come no `HOME_PROGRESS_METERS` nearer for this long stops
 * steering and tries only the straight step home, as when a body lies on its home or bodies wall
 * it off. Its way home is then blocked: inside its area it rests where it stands once whole, and
 * outside it stops evading, and takes another home when a body is on its own.
 */
const HOME_PROGRESS_SECONDS = 1;
const HOME_PROGRESS_METERS = 0.01;
/**
 * A nightmare outside its area that has come no `HOME_PROGRESS_METERS` nearer for this long is walled
 * off from home, as by bodies lying in the only gap, and leaves the space, freeing its spawn's slot.
 */
const STUCK_RETURN_SECONDS = 10;
/** How long a nightmare hunts foes it has no way to before it gives its fight up. */
const CUT_OFF_SECONDS = 3;
/**
 * A nightmare looks again for a way to a foe it is cut off from once they have moved
 * `CUT_OFF_MOVED_METERS`, but no sooner than after `CUT_OFF_AGAIN_SECONDS`, and after
 * `CUT_OFF_STILL_SECONDS` though they stand still, since a body in the way may have gone.
 */
const CUT_OFF_MOVED_METERS = 0.25;
const CUT_OFF_AGAIN_SECONDS = 0.5;
const CUT_OFF_STILL_SECONDS = 10;
/** How far inside its leash a nightmare's way round keeps, so that a body it steps round never carries it past. */
export const LEASH_MARGIN_METERS = 0.5;
/** How long a nightmare rests that picked a point to wander to it has no way to. */
const WANDER_AGAIN_SECONDS = 1;
/**
 * How far inside its stop distance a nightmare's step ends. A step ending exactly at reach can
 * land a rounding error outside it, and the strides left would then be too small to close it.
 */
const STOP_SLACK = 0.01;
/** How far off a body can stand and still meet a nightmare's step: the longest step of the longest pass, and the two widest radii. */
const STEP_BODIES_METERS = 3;
/** The turns off the bearing to its goal, in degrees, that a nightmare tries on each side when the straight step is blocked. */
const STEER_DEGREES = [30, 60, 90];
/** The least time between two `vitals` frames about one entity to one dreamer, and between two `nearbyVitals` to one. */
const VITALS_INTERVAL_MS = 250;
/** How near another dreamer is told of in `nearbyVitals`: past the 23 m at which the client lets one it lists go. */
const NEARBY_VITALS_METERS = 25;
/** The least time between two `threat` frames about one nightmare to one dreamer that change only its share. */
const THREAT_INTERVAL_MS = 250;
/** The least time between two changes of a dreamer's stance the step sends, four a second. */
const STANCE_INTERVAL_MS = 250;
/**
 * How far a sum of step times may fall short of a figure and still reach it, since rounding lands it
 * just under: a Healer's seconds held against the next whole unit of spirit, and a raise's work
 * against the raise time.
 */
const SUM_SLACK_SECONDS = 1e-9;
/**
 * The most of a move, once the part a Lunge's leap carries (`leapWay`) is taken out, that counts as
 * rounding and is charged nothing, so an honest leap from a spent allowance is never refused for a
 * residue of a billionth of a meter.
 */
const LEAP_RESIDUE_METERS = 1e-9;
/**
 * How far from a Lunge's target a move may head and still count as the leap. The client leaps
 * toward the target as it draws it, up to about a meter behind where the server holds it. It also
 * slides round a body on the way, and a step of that slide can turn further off than the target's
 * lag alone.
 */
const LEAP_AIM_SLACK_METERS = 1.25;

/**
 * The way a Lunge's leap carries a move from `from` toward `aim`, and how far along that way the
 * mover leaves the disc of `LEAP_AIM_SLACK_METERS` round `aim` on its far side. The way is the
 * move's own where that heads into the disc, as every way does from inside it, and else the way into
 * the disc nearest the move's own.
 */
function leapWay(from: Point, aim: Point, move: Point, length: number): { way: Point; reach: number } {
  const toAim = { x: aim.x - from.x, z: aim.z - from.z };
  const away = Math.hypot(toAim.x, toAim.z);
  let way = { x: move.x / length, z: move.z / length };
  if (away > LEAP_AIM_SLACK_METERS) {
    const center = { x: toAim.x / away, z: toAim.z / away };
    const half = Math.asin(LEAP_AIM_SLACK_METERS / away);
    const turn = Math.atan2(center.x * way.z - center.z * way.x, center.x * way.x + center.z * way.z);
    if (Math.abs(turn) > half) {
      const edge = Math.sign(turn) * half;
      way = { x: center.x * Math.cos(edge) - center.z * Math.sin(edge), z: center.x * Math.sin(edge) + center.z * Math.cos(edge) };
    }
  }
  const along = toAim.x * way.x + toAim.z * way.z;
  const side = toAim.x * way.z - toAim.z * way.x;
  return { way, reach: Math.max(0, along + Math.sqrt(Math.max(0, LEAP_AIM_SLACK_METERS ** 2 - side ** 2))) };
}

export interface SpaceActorOptions {
  logger: Logger;
  random?: RandomSource;
  /** Picks the words a listener misses; separate from `random`, so speech never shifts the rolls of combat and placement. */
  speechRandom?: RandomSource;
  /** Rolls each dreamer's drops; separate from `random`, so a drop never shifts the rolls of combat and placement. */
  lootRandom?: RandomSource;
  /** Rolls whether a nightmare spawns an elite, and its trait; separate from `random`, so an elite never shifts the rolls of combat and placement. */
  eliteRandom?: RandomSource;
  /** Picks where each nightmare wanders and when; separate from `random`, so a wander never shifts the rolls of combat and placement. */
  wanderRandom?: RandomSource;
  /** Rolls whether a harm or a heal is a critical strike; separate from `random`, so a critical strike never shifts the rolls of combat and placement. */
  critRandom?: RandomSource;
  /** Counts each dreamer's drops from nightmares across the world; one ledger serves every space of it. */
  personalDrops?: PersonalDrops;
  /**
   * Asks for a thrower's checkpoint to be saved outside the space, without the space awaiting it:
   * an item or coins thrown to the ground cannot wait for the next periodic pass, since another
   * dreamer's own checkpoint could otherwise save them as theirs while the thrower's rows still hold
   * them.
   */
  requestDropSave: (checkpoint: PlayerCheckpoint) => void;
  /** Monotonic milliseconds, for the movement allowance and the dialog and spawn deadlines. */
  now?: () => number;
  /** Epoch milliseconds, for the bounty board's day. */
  wallNow?: () => number;
  /** The world clock's seconds, for the hours a monster spawn keeps to. */
  worldSeconds?: () => number;
  /** Hands out the id of each quest offer. The router passes one to every space, so no two offers in the world share an id. */
  newOfferId?: () => number;
}

/** Hands out ids from 1 up, each once. */
export function offerIds(): () => number {
  let last = 0;
  return () => (last += 1);
}

type NPCDialogAction = { kind: 'wait' } | { kind: 'resetTargeting' } | { kind: 'emit'; target: PlayerSlot };

/** An item a dreamer lets go of, without the id they kept it by, since whoever picks it up keeps it by a new one. */
function withoutId({ id: _id, ...item }: ItemInstance): Item {
  return item;
}

/** An item as a drop or a trade names it: its base, tier, line, and rarity, and how many its stack holds. */
function namedItem(item: Item): ItemDesignMessage & { count?: number } {
  return { ...designOf(item), rarity: item.rarity, ...(item.count === undefined ? {} : { count: item.count }) };
}

/** What the goods a trader made for a dreamer hang on besides the day: the two of them, and the dreamer's level, role, and path. */
function goodsKey(carrierId: string, { id, progression: { level, role, spec } }: Character): string {
  return [id, carrierId, level, role, spec].join(' ');
}

/** What a drop's viewers are shown of it: an item's base, tier, rarity, line, and count, never its stat lines or its wear, a trophy's kind, or how many coins. */
function lootContentsMessage(contents: LootContents): LootContentsMessage {
  switch (contents.kind) {
    case 'item':
      return { kind: 'item', ...namedItem(contents.item) };
    case 'trophy':
    case 'coins':
      return contents;
  }
}

/** How far round its point a drop keeps others off. */
function lootRadius(contents: LootContents): number {
  return contents.kind === 'coins' ? coinPileSize(contents.amount).radius : ITEM_DROP_RADIUS;
}

/** The most coins a purse holds: what the wire and the character's row carry as an integer of 32 bits. */
const MAX_PURSE = 2_147_483_647;

/**
 * The inventory once a drop is picked up: an item in the bag under a new id, or coins in the purse,
 * and as it was for a trophy. `undefined` where the drop does not fit whole.
 */
function withFound(inventory: Inventory, contents: LootContents): Inventory | undefined {
  switch (contents.kind) {
    case 'item':
      return addItem(inventory, { id: newItemId(), ...contents.item });
    case 'trophy':
      return inventory;
    case 'coins': {
      const coins = inventory.coins + contents.amount;
      return coins > MAX_PURSE ? undefined : { ...inventory, coins };
    }
  }
}

/** A drop as it is shown; `from` only as it is thrown, so the viewers who see it fall play its flight. */
function lootMessage({ lootId, ownerId, position, contents }: Loot, from?: ThrownFromMessage): SomnioMessage {
  return {
    tag: 'loot',
    payload: {
      lootId,
      x: position.x,
      z: position.z,
      contents: lootContentsMessage(contents),
      ...(ownerId === undefined ? { shared: true } : {}),
      ...(from === undefined ? {} : { from }),
    },
  };
}

/** The pools at new maxima, none above its maximum. */
function withinMaxima(energy: Energy, maxima: Pick<Energy, 'healthMax' | 'balanceMax' | 'spiritMax'>): Energy {
  return {
    healthCurrent: Math.min(energy.healthCurrent, maxima.healthMax),
    balanceCurrent: Math.min(energy.balanceCurrent, maxima.balanceMax),
    spiritCurrent: Math.min(energy.spiritCurrent, maxima.spiritMax),
    ...maxima,
  };
}

/** Each pool's maximum for the dreamer in the worn gear, of which only what counts at their level adds to it. */
export function maximaOf({ progression, people }: Character, { equipped }: Inventory): Pick<Energy, 'healthMax' | 'balanceMax' | 'spiritMax'> {
  return maxPools(countingStats(equipped, { ...activeBuild(progression), people }));
}

/** The wounds held to the health the pools miss, so rest and gear only ever shrink them, and none once nothing is missing. */
function woundsWithin(wounds: Wounds | undefined, { healthCurrent, healthMax }: Energy): Wounds | undefined {
  const missing = healthMax - healthCurrent;
  if (wounds === undefined || missing <= 0) return undefined;
  return wounds.health <= missing ? wounds : { ...wounds, health: missing };
}

/** The dreamer's `Readings`, worked out again only once their progression, people, or gear has changed: each is replaced whole, never written to. */
function readingsOf(slot: PlayerSlot): Readings {
  const { progression, people } = slot.character;
  const { equipped } = slot.inventory;
  const { readings } = slot;
  if (readings !== undefined && readings.progression === progression && readings.equipped === equipped && readings.people === people) return readings;
  const build = activeBuild(progression);
  slot.readings = {
    progression,
    people,
    equipped,
    build,
    counting: countingEquipment(equipped, progression.level),
    stats: countingStats(equipped, { ...build, people }),
    setBonuses: countingSetBonuses(equipped, progression),
  };
  return slot.readings;
}

/** The build the dreamer's progression puts in use (`activeBuild`), the one reader of their talents and their bar. */
function buildOf(slot: PlayerSlot): Build {
  return readingsOf(slot).build;
}

/** The rank the dreamer holds of the talent in the build in use. */
function rankOf(slot: PlayerSlot, talentId: TalentId): number {
  return takenRank(buildOf(slot).talents, talentId);
}

/** What the dreamer wears that counts at their level (`countingEquipment`): what their swings read. */
function countingEquipped(slot: PlayerSlot): Equipment {
  return readingsOf(slot).counting;
}

function isFallen(slot: PlayerSlot): boolean {
  return slot.condition === 'fallen';
}

/** How the dreamer's body stands as the wire carries it: no pose, an unturned body, drawn hands, and no stance are left out. */
function postureOf({ pose, seat, sitFacing, turn, sheathed, attacking }: PlayerSlot): Posture {
  return {
    ...(pose === undefined ? {} : { pose }),
    ...(seat === undefined ? {} : { seat }),
    ...(sitFacing === undefined ? {} : { facing: sitFacing }),
    ...(turn === 0 ? {} : { turn }),
    ...(sheathed ? { sheathed: true } : {}),
    ...(attacking ? { attacking: true } : {}),
  };
}

function pointOf({ x, z }: Point): PointMessage {
  return { x, z };
}

/** The hold on the fallen dreamer as it stands, `taken` on the frame that begins it, and its end once they are let go. */
function heldMessage({ character, held }: PlayerSlot, taken = false): SomnioMessage {
  const holder = held === undefined ? {} : { holderId: held.holderId, ...(taken ? { taken: true as const } : {}) };
  return { tag: 'held', payload: { targetId: character.id, ...holder } };
}

/** The Pool of Light as it lies, with `seconds` left, none once it leaves a viewer's view or ends early. */
function poolOfLightMessage({ id, center }: PoolOfLight, seconds: number): SomnioMessage {
  return { tag: 'poolOfLight', payload: { id, x: center.x, z: center.z, radius: PATHS.poolOfLight.meters, seconds } };
}

/** Whether nightmares leave the dreamer alone, whatever they hold against them: fallen, within the grace after a raise, or unseen. */
function leftAlone(slot: PlayerSlot, now: number): boolean {
  return isFallen(slot) || now < slot.graceUntil || unseen(slot);
}

/** Whether an effect the dreamer holds hides them from nightmares. */
function unseen(slot: PlayerSlot): boolean {
  return slot.effects.some((held) => effect(held.effectId).unseen === true);
}

/** Whether an effect the nightmare holds keeps it where it stands. */
function rooted(monster: MonsterRuntime): boolean {
  return monster.effects.some((held) => effect(held.effectId).movement === 'rooted');
}

/** A sector's placement by a key of its own in the space. */
function placementKey(sector: string, id: string): string {
  return `${sector}/${id}`;
}

/** How far beyond its leash from a place a nightmare looks for its way there. */
const BEYOND_LEASH_METERS = 10;

/** The errand of a nightmare walking to a place, over any ground it may have come by. */
function errandTo(to: string, monster: MonsterRuntime, goal: Point): Errand {
  return { to, goal, reach: 0, within: roundWay(monster, goal, monster.kind.leashMeters + BEYOND_LEASH_METERS) };
}

/**
 * The ground within `reach` of a place, and of all the way there from where the nightmare stands once that is
 * further off than its leash, as where it followed its pack: its own leash began only where it noticed someone.
 */
function roundWay(monster: MonsterRuntime, place: Point, reach: number): WalkRegion {
  const far = distance(place, monster.position) > monster.kind.leashMeters;
  return { rect: far ? rectBetween(place, monster.position) : pointRect(place), reach };
}

/** Forgets the ways of a nightmare that goes nowhere any more, so none of its searches is run. */
function forgetWays(monster: MonsterRuntime): void {
  monster.course = undefined;
  monster.cutOff.clear();
}

/** The ground the nightmare hunts on: its area where it is confined, else its leash from where its fight began. */
function huntingGround(monster: MonsterRuntime, from: Point): WalkRegion {
  if (confined(monster)) return { rect: monster.area, reach: 0 };
  return { rect: pointRect(from), reach: monster.kind.leashMeters - LEASH_MARGIN_METERS };
}

/** Whether the nightmare holds where it rests and never chases: a rotation boss, but for one that `chases`. */
function stationary(monster: MonsterRuntime): boolean {
  const moves = rotationMoves(monster.kindId);
  return moves !== undefined && moves.chases !== true;
}

/** The beach the spawn's boss keeps, its tide out as far as it goes, or `undefined` for a spawn of any other kind. */
function beachOf(sector: Sector, spawn: MonsterSpawn): Beach | undefined {
  const tide = rotationMoves(spawn.kind)?.tide;
  if (tide === undefined) return undefined;
  const { beach } = tide;
  return {
    sector: sector.name,
    moves: tide,
    spot: beachSpot(beach, spawnArea(sector, spawn)),
    tide: { from: beach.depth, to: beach.depth, turnedAt: 0 },
  };
}

/** Whether the nightmare keeps to its area: a boss and its summons chase only inside their chamber, and never leave it. */
function confined(monster: MonsterRuntime): boolean {
  return monster.boss !== undefined || monster.summoner !== undefined;
}

/** Whether the nightmare evades everything a dreamer sends at it: penned, and on a return after giving up, until it is stalled outside its area. */
function evadesAll({ phase }: MonsterRuntime): boolean {
  return phase.at === 'penned' || (phase.at === 'return' && phase.evading);
}

/** What the nightmare hatches while it is an egg of a hatching spawn, or `undefined` for any other, what hatched of one included. */
function hatchesOf({ kindId, timer }: MonsterRuntime): Hatches | undefined {
  return timer?.definition.kind === kindId ? timer.definition.hatches : undefined;
}

/** How an NPC's body lies or sits as the dreamer with the log sees it: a seated one on its seat, and one a thing of the land wakes sits up for whoever did it. */
function npcPosture({ sector, definition, seat }: NPCRuntime, log: QuestLog, things: ReadonlyMap<string, PlacedThing>): Posture | undefined {
  const { pose, wokenBy, facing } = definition;
  if (pose === undefined) return undefined;
  if (pose === 'seated') return seat === undefined ? undefined : { pose, seat: seat.ref };
  const waker = wokenBy === undefined ? undefined : things.get(thingId(sector, wokenBy))?.thing;
  const awake = waker !== undefined && thingStanding(log, sector, waker) === 'done';
  return pose === 'sitting' || awake ? { pose: 'sitting', facing } : { pose };
}

/** How a nightmare asleep in its bed lies, or `undefined` for any other. */
function nightmarePosture({ phase }: MonsterRuntime): Posture | undefined {
  return phase.at === 'penned' && phase.rest === 'asleep' ? { pose: 'lying' } : undefined;
}

/** Where a nightmare led where the objective asks walks, and how it lies there where there is a bed for it. */
function penOf({ place, bed }: Extract<QuestObjective, { kind: 'lead' }>, sector: Sector): Pick<PennedPhase, 'in' | 'bed'> {
  return { in: sectorPointInSpace(sector, bed ?? place), ...(bed === undefined ? {} : { bed: bed.facing }) };
}

/** Whether the dreamer senses the fallen in the space, a passive of the Mystic's. */
function sensesFallen(slot: PlayerSlot): boolean {
  return rankOf(slot, 'sense-the-fallen') >= 1;
}

function idOf(entity: Holder): string {
  return 'character' in entity ? entity.character.id : entity.id;
}

function effectIds(holder: Holder): EffectId[] {
  return holder.effects.map((effect) => effect.effectId);
}

/** What a harm's doer and its taker are told of it: the health that landed, what a shield took, whole and at least 1, and a critical strike. */
function harmTold({ landed, absorbed, crit }: Landing): Pick<LandedMessage, 'amount' | 'absorbed' | 'crit'> {
  return { amount: landed, ...(absorbed > 0 ? { absorbed: Math.max(1, wholeAmount(absorbed)) } : {}), ...(crit ? { crit: true } : {}) };
}

/** The seconds from `now` until the moment, none once it is past. */
function secondsLeft(until: number, now: number): number {
  return Math.max(0, (until - now) / 1000);
}

/** `amount` refilled for `seconds` at `perSecond` up to `cap`, never lowering an amount already past the cap. */
function refilled(amount: number, seconds: number, perSecond: number, cap: number): number {
  return Math.max(amount, Math.min(cap, amount + seconds * perSecond));
}

/**
 * An effect as its holder holds it from `now`. A heal over time it gives is next due in a second and
 * owes nothing, and a shield it is starts at its rank's size. `carried` overrides either: with how
 * they stood as the holder left their last space, or with a new shield's strength by its source's wards.
 */
function heldEffect(
  effectId: EffectId,
  endsAt: number,
  sourceId: string,
  rank: number,
  now: number,
  carried: Pick<PlayerTransient['effects'][number], 'shield' | 'heal'> = {},
): HeldEffect {
  const perSecond = carried.heal?.perSecond ?? effectHealthPerSecond(effectId, rank);
  const harmPerSecond = effectHarmPerSecond(effectId);
  const absorb = effectAbsorb(effectId, rank);
  return {
    effectId,
    endsAt,
    sourceId,
    rank,
    heal: perSecond > 0 ? { perSecond, nextAt: now + (carried.heal?.seconds ?? 1) * 1000, owed: carried.heal?.owed ?? 0 } : undefined,
    harm: harmPerSecond > 0 ? { perSecond: harmPerSecond, nextAt: now + 1000, owed: 0, ticks: 0 } : undefined,
    shield: absorb > 0 ? (carried.shield ?? absorb) : undefined,
  };
}

/** A boss's rank by its moves, an elite's by its trait, and none for any other nightmare. */
function nightmareRankOf({ boss, trait }: Pick<MonsterRuntime, 'boss' | 'trait'>): NightmareRank | undefined {
  return boss !== undefined ? 'boss' : trait !== undefined ? 'elite' : undefined;
}

/** What an elite's `entity`, and a line aimed at it, say of it: its trait, and its own name's id where it has one. */
function eliteOf({ trait, timer }: MonsterRuntime): Pick<EntityMessage, 'trait' | 'named'> {
  const named = timer?.definition.named;
  return { ...(trait === undefined ? {} : { trait }), ...(named === undefined ? {} : { named }) };
}

/** The effect an elite's trait puts on it, held as long as it stands. */
function traitEffect(trait: EliteTraitId, monsterId: string, now: number): HeldEffect {
  return heldEffect(eliteTrait(trait).effectId, Number.POSITIVE_INFINITY, monsterId, 1, now);
}

/**
 * Adds the threat a deed of `amount` raises against the nightmare to what it holds against the
 * dreamer, by `PATHS.standFast.threat` for a Shieldbearer holding a shield (Stand Fast), and counts
 * them among those who fought it.
 */
function addThreat(monster: MonsterRuntime, foe: Foe, amount: number): void {
  const id = idOf(foe);
  const share = 'character' in foe && standsFast(foe) ? PATHS.standFast.threat : 1;
  monster.threat.set(id, (monster.threat.get(id) ?? 0) + threatRaised(amount, effectIds(foe)) * share);
  joinFight(monster, 'character' in foe ? id : foe.ownerId);
}

/** The entity id of the dreamer's summon. */
function summonEntityId(ownerId: string): string {
  return `summon:${ownerId}`;
}

function isSummon(holder: Holder): holder is SummonRuntime {
  return 'ownerId' in holder;
}

function foePoint(foe: Foe): Point {
  return 'character' in foe ? foe.character.position : foe.position;
}

/** The share of the pause between a dreamer's swings that runs, by the effects they hold, as a Flurry shortens it. */
function swingPauseShare(effects: readonly EffectId[]): number {
  return effects.reduce((share, effectId) => share * (effect(effectId).swingPause ?? 1), 1);
}

/** Whether Stand Fast holds for the dreamer: a Shieldbearer holding a shield. */
function standsFast(slot: PlayerSlot): boolean {
  return buildOf(slot).spec === 'fighter-tank' && handAllows('shield', slot.inventory.equipped);
}

/** Whether the nightmare lies hidden, at rest and of a kind that lies in wait. */
function hidden(monster: MonsterRuntime): boolean {
  return monster.kind.hidesIn !== undefined && monster.gait === 'walk';
}

/** Whether the nightmare holds an effect that keeps it to its stroll speed, as Cold Grasp does. */
function slowed(monster: MonsterRuntime): boolean {
  return monster.effects.some((held) => effect(held.effectId).movement === 'slowed');
}

/** The share of the threat the dreamer's Creeping Dark raises by its harm, lowered by Unseen Hand. */
function darkThreatShare(caster: PlayerSlot): number {
  const rank = rankOf(caster, 'unseen-hand');
  return rank === 0 ? 1 : scaled(PATHS.unseenHandThreat, rank);
}

/** The harm over time the dreamer laid on the nightmare that holds now, if any: their Creeping Dark. */
function darkOf(monster: MonsterRuntime, casterId: string): HeldEffect | undefined {
  return monster.effects.find((held) => held.harm !== undefined && held.sourceId === casterId);
}

/** How many dreamers the boss's fight counts as (`bossParty`). */
function partyOf({ kind }: MonsterRuntime, { dreamers }: Boss): number {
  return bossParty(kind.level, dreamers.values());
}

/** How many times its kind's harm a nightmare's strikes, or its telegraphed `move`, deal: more for a boss, by its party. */
function harmGrowth(monster: MonsterRuntime, move?: TelegraphKind): number {
  if (monster.boss === undefined) return 1;
  const { moves, strikes } = monster.boss.moves.perDreamer;
  return bossHarm(move === undefined ? strikes : (moves[move] ?? 0), partyOf(monster, monster.boss));
}

/** Counts the dreamer among those who fought the nightmare, and a summon's fighters among those who fought its boss. */
function joinFight(monster: MonsterRuntime, dreamerId: string): void {
  monster.fought.add(dreamerId);
  monster.summoner?.fought.add(dreamerId);
}

/**
 * How high a dreamer stands in a nightmare's mind: the one whose Challenge it holds above all, then
 * each on its table by the threat it holds against them. `undefined` for anyone else.
 */
function threatRank(monster: MonsterRuntime, dreamerId: string): number | undefined {
  const challenged = monster.effects.some((held) => held.sourceId === dreamerId && effect(held.effectId).turnsOnSource === true);
  return challenged ? Number.POSITIVE_INFINITY : monster.threat.get(dreamerId);
}

/** Whether the dreamer fought the boss in the fight it holds now, the nightmare being that boss or a summon of its. */
function foughtItsBoss(monster: MonsterRuntime, dreamerId: string): boolean {
  const { boss, phase, fought } = monster.summoner ?? monster;
  return boss !== undefined && phase.at === 'fight' && fought.has(dreamerId);
}

/**
 * Whether a confined nightmare minds the foe where they stand: inside its area, and whoever fought its boss
 * within the boss's `keepsMeters` of it too, so no step over an edge nobody sees takes them out of its fight.
 */
function minds(monster: MonsterRuntime, foe: Foe): boolean {
  if (rectContains(monster.area, foePoint(foe), EDGE_TOLERANCE)) return true;
  const boss = monster.summoner ?? monster;
  const keepsMeters = rotationMoves(boss.kindId)?.keepsMeters;
  if (keepsMeters === undefined || distance(boss.position, foePoint(foe)) > keepsMeters) return false;
  return foughtItsBoss(monster, 'character' in foe ? idOf(foe) : foe.ownerId);
}

/**
 * Whether the nightmare notices the foe standing `away` from it: a foe on its table wherever they
 * stand, a dreamer within its aggro radius, which is shorter for an Umbra (`noticeRadius`), and, for a
 * boss in its fight and its summons, whoever fought the boss in it, so nobody is forgotten by stepping
 * out of its chamber and back. A confined nightmare notices only foes it `minds`. A Shade is
 * noticed only once it fights, so it never begins a fight.
 */
function notices(monster: MonsterRuntime, foe: Foe, away: number): boolean {
  const near =
    ('character' in foe && away <= noticeRadius(monster.kind.aggroRadius, foe.character.people)) ||
    threatRank(monster, idOf(foe)) !== undefined ||
    foughtItsBoss(monster, idOf(foe));
  return near && (!confined(monster) || minds(monster, foe));
}

/** A dreamer's or a nightmare's health and its maximum. */
function healthOf(entity: Holder): [current: number, max: number] {
  return 'character' in entity ? [entity.character.energy.healthCurrent, entity.character.energy.healthMax] : [entity.health, entity.healthMax];
}

/**
 * One space's runtime: its player set, NPCs and monsters, and the broadcast stream that funnels
 * every peer-visible mutation through outboxes. A player is sent their own sector and its
 * neighbors, and the entities standing in them. Speech alone ignores sectors: each listener hears
 * a line by their distance from it. Every method is synchronous, so Node's
 * run-to-completion supplies the isolation the name implies; persistence is dispatched by the
 * router outside the space.
 */
export class SpaceActor {
  /** Its sectors as they stand now: a boss's fight brings rocks of its chamber down (`changePlacements`). */
  private space: Space<Sector>;
  private collision: SpaceCollision;
  /** `collision` as a kind that swims meets it, built with it. */
  private swimmersCollision: SpaceCollision;
  private readonly registry: ModelRegistry;
  /** Each placement a fight changed as its sector's file has it, by sector and id, in the order they were first changed. */
  private readonly changedPlacements = new Map<string, Placement>();
  /** Per sector, the names of the sectors a player standing in it is sent: itself, then its neighbors. */
  private readonly interest = new Map<string, ReadonlySet<string>>();
  /** Per sector, the ids of its doors that open to the outdoors, which its `sector` frame names. */
  private readonly outdoorDoorIds = new Map<string, string[]>();
  /** The levels at home in the lands each sector's signposts name, where it has any. */
  private readonly landLevels = new Map<string, LandLevels[]>();
  /** The world's outdoor sectors by name, whichever space this is. */
  private readonly outdoorLands: ReadonlyMap<string, Sector>;
  private readonly players = new Map<string, PlayerSlot>();
  private readonly npcs = new Map<string, NPCRuntime>();
  /** The fixtures of the space's sectors, by carrier id. */
  private readonly fixtures = new Map<string, PlacedFixture>();
  /** The things of the space's sectors a quest may ask for, by id. */
  private readonly things = new Map<string, PlacedThing>();
  /** Every place to sit in the space's sectors. */
  private readonly seats: PlacedSeat[] = [];
  /** The lands of the whole world, which the day's bounties are set in and a join holds the bounties held to. */
  readonly bountyLands: BountyLand[];
  /** The board's day the space last reached. */
  private bountyDay: number | undefined;
  /** The NPCs as a dreamer's move meets them, and as a nightmare's and a Shade's do. */
  private readonly npcsInWalk: Body[];
  private readonly npcBodies: Body[];
  /** How the nightmares find their way round what blocks them. */
  private readonly ways: Ways<MonsterRuntime>;
  private readonly monsters = new Map<string, MonsterRuntime>();
  /** The dreamers' summons, by entity id, each standing beside its owner while they are in the space. */
  private readonly summons = new Map<string, SummonRuntime>();
  /** The bolts in flight, in the order they were sent. */
  private bolts: Bolt[] = [];
  /** The bosses' blows in flight, in the order they were flung. */
  private flung: FlungStrike[] = [];
  private pools: PoolOfLight[] = [];
  /** The drops lying on the ground, by id. */
  private readonly loot = new Map<string, Loot>();
  /** The goods the traders here made for dreamers on the day the space reached, by `goodsKey`. They outlast a dreamer's leaving, and a restart makes them anew. */
  private readonly goods = new Map<string, ItemInstance[]>();
  private readonly spawnTimers: MonsterSpawnTimer[] = [];
  /** The entities that moved since the last flush, each with the sector it now stands in. */
  private readonly moved = new Map<string, { sector: string; move: EntityMove }>();
  /** Whether a fallen dreamer was moved since the last flush, so those who sense the fallen are shown where they now lie. */
  private fallenMoved = false;
  private readonly doorways: Doorway[];
  private readonly random: RandomSource;
  private readonly speechRandom: RandomSource;
  private readonly lootRandom: RandomSource;
  private readonly eliteRandom: RandomSource;
  private readonly wanderRandom: RandomSource;
  private readonly critRandom: RandomSource;
  private readonly personalDrops: PersonalDrops;
  private readonly requestDropSave: (checkpoint: PlayerCheckpoint) => void;
  private readonly now: () => number;
  private readonly wallNow: () => number;
  private readonly worldSeconds: () => number;
  private readonly newOfferId: () => number;
  private nextMonsterNumber = 1;
  private nextLootNumber = 1;
  private nextTelegraphNumber = 1;
  private nextPoolNumber = 1;
  private readonly logger: Logger;

  constructor(world: LoadedWorld, spaceId: string, options: SpaceActorOptions) {
    this.space = world.spaces.get(spaceId)!;
    this.registry = world.registry;
    this.collision = buildSpaceCollision(this.space, this.registry);
    this.swimmersCollision = forSwimmers(this.collision);
    this.logger = options.logger;
    this.random = options.random ?? systemRandom;
    this.speechRandom = options.speechRandom ?? systemRandom;
    this.lootRandom = options.lootRandom ?? systemRandom;
    this.eliteRandom = options.eliteRandom ?? systemRandom;
    this.wanderRandom = options.wanderRandom ?? systemRandom;
    this.critRandom = options.critRandom ?? systemRandom;
    this.personalDrops = options.personalDrops ?? new PersonalDrops();
    this.requestDropSave = options.requestDropSave;
    this.now = options.now ?? (() => performance.now());
    this.ways = new Ways(
      { space: this.space, collision: this.collision, swimmersCollision: this.swimmersCollision },
      (monster, everyone) => [...this.npcBodies, ...(everyone ? this.bodiesAround(monster) : this.stillBodies())],
      () => this.monsters.values(),
      this.now,
    );
    this.wallNow = options.wallNow ?? (() => Date.now());
    this.worldSeconds = options.worldSeconds ?? (() => worldSecondsAtWallTime(this.wallNow()));
    this.newOfferId = options.newOfferId ?? offerIds();
    const outdoors = world.spaces.get(OUTDOOR_SPACE_ID)?.sectors ?? [];
    this.outdoorLands = new Map(outdoors.map((sector) => [sector.name, sector]));
    for (const sector of this.space.sectors) {
      this.interest.set(sector.name, new Set([sector.name, ...neighborSectors(this.space, sector.name).map((neighbor) => neighbor.name)]));
      this.outdoorDoorIds.set(sector.name, outdoorDoorIds(sector, outdoors));
      this.landLevels.set(sector.name, landLevels(sector, outdoors));
      for (const definition of sector.monsterSpawns) {
        const firstFill = Math.min(spawnRespawnSeconds(definition), FIRST_FILL_SECONDS);
        this.spawnTimers.push({ sector, definition, alive: 0, spawnAt: this.now() + firstFill * 1000, beach: beachOf(sector, definition) });
      }
      const seats = placedSeats(sector, world.registry);
      for (const seat of seats) this.seats.push(seat);
      for (const npc of sector.npcs) {
        const id = npcEntityId(sector.name, npc.id);
        const position = sectorPointInSpace(sector, npc);
        this.npcs.set(id, {
          id,
          sector: sector.name,
          definition: npc,
          position,
          seat: npc.pose === 'seated' ? seatAt(seats, position) : undefined,
          targetingEntity: undefined,
          near: new Set(),
          greetedAt: new Map(),
          readyAt: 0,
          lastSaidAt: 0,
          lastSaidTo: undefined,
          skipAsked: false,
          stepIndex: 0,
        });
      }
      for (const fixture of placedFixtures(sector)) this.fixtures.set(fixture.id, fixture);
      for (const placed of placedThings(sector, world.registry)) this.things.set(placed.id, placed);
    }
    this.npcsInWalk = npcsInWalk(this.space);
    this.npcBodies = npcBodies(this.space);
    this.doorways = doorwaysOut(world, this.space);
    this.bountyLands = bountyLands([...world.spaces.values()].flatMap((space) => space.sectors));
  }

  /**
   * Creates the player's slot, streams the join sequence to the newcomer's outbox with `enterSpace` first, and
   * broadcasts one `entity` for the newcomer to the players who can see them. The player's entity id is the
   * character's. Throws when no sector holds the position or the join sequence cannot be encoded; a throw
   * leaves no slot and no frame behind.
   *
   * The pools' maxima are what the character's level, people, talents, and the worn gear that counts at their
   * level give, whatever the row held. NPCs speak to the player in `locale`. The effects, cooldowns, and timers
   * a transfer or a reconnect carries run on from `transient`, and its allowance refills by the time away. Its
   * wounds come too, held to the health the player misses, and the level of the nightmare that felled them. The
   * player is sent their cooldowns, and their effects when they hold any. A bounty of another board day goes
   * from their log, and any of the day's they still lack are chosen for them (`withBoardDay`). Outdoors, the
   * ground round them is explored. Right after their quests they are told all the ground they explored, and then
   * how many bounties they held ran out, counted with the `retired` ones the join gave up already.
   */
  attach(
    character: Character,
    inventory: Inventory,
    outbox: ConnectionOutbox,
    worldSeconds: number,
    locale: Locale,
    transient: PlayerTransient = NO_TRANSIENT,
    retired = 0,
  ): void {
    const now = this.now();
    const sector = sectorAt(this.space, character.position);
    if (sector === undefined) throw new Error(`no sector of ${this.space.id} holds (${character.position.x}, ${character.position.z})`);
    this.reachBoardDay(boardDay(this.wallNow()));
    const energy = withinMaxima(character.energy, maximaOf(character, inventory));
    const { log: quests, ranOut } = this.onBoardDay(character);
    const slot: PlayerSlot = {
      character: { ...character, energy, quests, seen: reveal(character.seen, this.space.sectors, character.position).seen },
      inventory,
      readings: undefined,
      soldToShop: [],
      outbox,
      locale,
      gait: DEFAULT_GAIT,
      sector: sector.name,
      allowance: refilled(transient.allowance, transient.awaySeconds, ALLOWANCE_METERS_PER_SECOND, ALLOWANCE_CAP_METERS),
      allowanceAt: now,
      leap: { meters: 0, targetId: undefined, aimedAt: { x: 0, z: 0 } },
      rejectionLog: new LogThrottle(REJECTED_MOVE_LOG_INTERVAL_MS),
      carry: { health: 0, balance: 0, spirit: 0 },
      swingReadyAt: now + transient.swingSeconds * 1000,
      mendReadyAt: now + transient.mendSeconds * 1000,
      footing: FRESH_FOOTING,
      offHandAt: undefined,
      streak: undefined,
      landedInRow: 0,
      sidesteps: 0,
      moonstrikes: 0,
      landedSwings: 0,
      lunged: false,
      flurryHands: new Set(),
      touches: 0,
      touchedLow: new Set(),
      talentReadyAt: Object.fromEntries(transient.talentCooldowns.map(({ talentId, seconds }) => [talentId, now + seconds * 1000])),
      stillSince: now,
      fightTold: false,
      graceUntil: 0,
      condition: conditionOf(energy.healthCurrent, energy.healthMax),
      outfit: outfitOf(inventory),
      pose: undefined,
      seat: undefined,
      seatEntry: undefined,
      stoodOnto: undefined,
      placementRevision: transient.placementRevision,
      sitFacing: undefined,
      turn: 0,
      sheathed: transient.sheathed,
      wounds: woundsWithin(transient.wounds, energy),
      felledLevel: transient.felledLevel,
      raise: undefined,
      held: undefined,
      handling: undefined,
      stays: new Map(),
      questOffer: undefined,
      target: undefined,
      engaged: false,
      attacking: false,
      attackingSentAt: -Infinity,
      vitals: undefined,
      revealed: new Set(),
      nearbyVitals: { shares: new Map(), at: -Infinity },
      hunters: [],
      threat: undefined,
      effects: transient.effects.map(({ effectId, seconds, sourceId, rank, ...carried }) =>
        heldEffect(effectId, now + seconds * 1000, sourceId, rank, now, carried),
      ),
      globalReadyAt: now + transient.globalSeconds * 1000,
      readyAt: Object.fromEntries(transient.cooldowns.map(({ abilityId, seconds }) => [abilityId, now + seconds * 1000])),
      swapReadyAt: now + transient.swapSeconds * 1000,
      pushReadyAt: now + transient.pushSeconds * 1000,
      followReadyAt: now + transient.followSeconds * 1000,
      channel: undefined,
    };
    const interest = this.interest.get(sector.name)!;
    const messages: SomnioMessage[] = [
      {
        tag: 'enterSpace',
        payload: { spaceId: this.space.id, selfId: character.id, people: character.people, worldSeconds, placementRevision: slot.placementRevision },
      },
      ...[...interest].map((name) => this.sectorMessage(name)),
      { tag: 'entity', payload: this.playerEntity(slot) },
      { tag: 'inventory', payload: inventoryMessage(inventory) },
      { tag: 'energy', payload: energy },
      { tag: 'progression', payload: progressionMessage(character.progression) },
      { tag: 'quests', payload: questsMessage(quests) },
      this.seenGroundMessage([...slot.character.seen]),
      ...(ranOut + retired > 0 ? [{ tag: 'bountiesRanOut' as const, payload: { count: ranOut + retired } }] : []),
      { tag: 'cooldowns', payload: this.cooldownsLeft(slot) },
    ];
    if (slot.effects.length > 0) messages.push({ tag: 'effects', payload: this.effectsMessage(slot) });
    if (sensesFallen(slot)) messages.push(this.sensedMessage(slot));
    for (const other of this.entities(quests)) {
      if (!interest.has(other.sector)) continue;
      messages.push({ tag: 'entity', payload: other.entity });
      const effects = this.effectsReplay(other.entity.id);
      if (effects !== undefined) messages.push(effects);
    }
    for (const other of this.players.values()) {
      if (other.raise !== undefined && interest.has(other.sector)) messages.push(this.raisingMessage(other, 'holding', other.raise.holders));
    }
    for (const [held, holder] of this.holds()) {
      if (interest.has(held.sector) || interest.has(holder.sector)) messages.push(heldMessage(held));
    }
    for (const { beach } of this.spawnTimers) if (beach !== undefined && interest.has(beach.sector)) messages.push(this.tideMessage(beach));
    for (const monster of this.monsters.values()) {
      if (!interest.has(monster.sector)) continue;
      for (const cast of monster.boss?.casts ?? []) messages.push(this.telegraphMessage(monster, cast));
    }
    for (const pool of this.pools) {
      if (interest.has(pool.sector)) messages.push(poolOfLightMessage(pool, secondsLeft(pool.endsAt, now)));
    }
    for (const loot of this.loot.values()) {
      if (this.seesLoot(slot, loot)) messages.push(lootMessage(loot));
    }
    const frames = messages.map((message) => encodeSomnioMessage(message));
    for (const frame of frames) outbox.send(frame);

    this.players.set(character.id, slot);
    this.broadcast({ tag: 'entity', payload: this.playerEntity(slot) }, slot.sector, character.id);
    const held = this.effectsReplay(character.id);
    if (held !== undefined) this.broadcast(held, slot.sector, character.id);
    if (isFallen(slot)) this.fallenChanged(slot);
  }

  /**
   * Takes the player out of the space, `leftGame` `true` for a disconnect and `false` for a
   * transfer: a door, which `door` names on everyone's `leave`, or waking. Hands back their
   * checkpoint and what they carry on, as of now. Waking leaves their wounds and their fall behind.
   * Their effects are settled before the checkpoint is read, so a heal tick that fell due as they
   * leave is in it, whoever then saves it or attaches it elsewhere.
   */
  handOver(entityId: string, leftGame: boolean, door?: UseDoorMessage): PlayerHandOver | undefined {
    const slot = this.players.get(entityId);
    if (slot === undefined) return undefined;
    const transient = this.detach(slot, leftGame, door);
    return { checkpoint: this.checkpointOf(slot, new Date()), transient };
  }

  private detach(slot: PlayerSlot, leftGame: boolean, door: UseDoorMessage | undefined): PlayerTransient {
    const entityId = slot.character.id;
    const waking = !leftGame && door === undefined;
    this.settleEffects([slot]);
    this.breakChannelsOn(slot);
    this.breakChannel(slot);
    this.breakHandling(slot);
    this.endOffer(slot, 'didNotTake');
    // A leaver's raises are charged and, once full, completed now, since no step charges one who is gone.
    for (const [target, raise] of [...this.raisesHeldBy(entityId)]) this.advanceRaise(target, raise);
    const held = slot.held === undefined ? this.heldBy(entityId) : slot;
    if (held !== undefined) this.releaseHeld(held);
    this.dismissSummon(slot);
    this.players.delete(entityId);
    this.forgetWaysTo(entityId);
    // The dreamer's harms over time on nightmares and their Pools of Light end as they leave the space.
    this.endHarmsOf(entityId);
    for (const pool of this.pools) if (pool.casterId === entityId) this.broadcast(poolOfLightMessage(pool, 0), pool.sector);
    this.pools = this.pools.filter((pool) => pool.casterId !== entityId);
    this.moved.delete(entityId);
    for (const npc of this.npcs.values()) {
      if (npc.targetingEntity === entityId) this.resetTargeting(npc);
      npc.near.delete(entityId);
      npc.greetedAt.delete(entityId);
    }
    this.broadcast({ tag: 'leave', payload: { entityId, leftGame, ...(door === undefined ? {} : { door }) } }, slot.sector);
    // A Healer who leaves drops out at once, so one back under the same id before the next step holds on only once they take hold again.
    for (const [target, raise] of this.raisesHeldBy(entityId)) this.releaseRaise(target, raise);
    if (isFallen(slot)) this.fallenChanged();
    const now = this.now();
    this.refillAllowance(slot, now);
    const { globalSeconds, cooldowns } = this.cooldownsLeft(slot);
    return {
      effects: slot.effects.map(({ effectId, endsAt, sourceId, rank, shield, heal }) => ({
        effectId,
        seconds: secondsLeft(endsAt, now),
        sourceId,
        rank,
        ...(shield === undefined ? {} : { shield }),
        ...(heal === undefined ? {} : { heal: { seconds: secondsLeft(heal.nextAt, now), owed: heal.owed, perSecond: heal.perSecond } }),
      })),
      globalSeconds,
      cooldowns,
      talentCooldowns: (Object.keys(slot.talentReadyAt) as TalentId[]).flatMap((talentId) => {
        const seconds = secondsLeft(slot.talentReadyAt[talentId]!, now);
        return seconds > 0 ? [{ talentId, seconds }] : [];
      }),
      swapSeconds: secondsLeft(slot.swapReadyAt, now),
      pushSeconds: secondsLeft(slot.pushReadyAt, now),
      followSeconds: secondsLeft(slot.followReadyAt, now),
      swingSeconds: secondsLeft(slot.swingReadyAt, now),
      mendSeconds: secondsLeft(slot.mendReadyAt, now),
      allowance: slot.allowance,
      awaySeconds: 0,
      sheathed: slot.sheathed,
      placementRevision: slot.placementRevision + 1,
      ...(waking ? { wounds: undefined, felledLevel: undefined } : { wounds: slot.wounds, felledLevel: slot.felledLevel }),
    };
  }

  /** Whether a player can stand at the point: clear of the world and of every NPC. */
  canStand(point: Point): boolean {
    return canStand(this.collision, point, this.npcsInWalk);
  }

  /** Whether a player can stand at the point and walk away from it. */
  hasWayOut(point: Point): boolean {
    return hasWayOut(this.collision, point, this.npcsInWalk);
  }

  /**
   * Accepts a move the player's allowance covers and the shared movement rule allows, and answers
   * any other with a `correction` to the last accepted position.
   *
   * A move is charged for all of it but the part a Lunge's unspent leap carries, its progress toward
   * the leap's target (`leapCarried`). A move the allowance covers spends its charge whether or not
   * its path is legal, so a refused path costs what walking it would have. A move charged more than
   * the allowance is refused and spends nothing. A client corrected after a stall past the cap still
   * has reports under way. Those are measured from the last accepted position, where their path can
   * be illegal, so they are charged too.
   *
   * Other players and monsters are deliberately not checked. The mover saw them where they were a
   * moment ago, so that comparison would only ever correct an honest client.
   *
   * The gait broadcast is the one reported as `gaitAllowed` leaves it, and costs nothing: running
   * is free. A braced dreamer's allowance is not shortened, so a client a frame late to apply Brace
   * is not corrected. A dragger walks, whatever gait they report, and the body they hold follows on
   * its rope (`pull`).
   * A fallen dreamer does not move. A move away from where the dreamer stands breaks their channel,
   * whether it is accepted or not; a turn on the spot leaves it be.
   *
   * A move away that is accepted ends the dreamer's pose. A move away from a seated dreamer's point
   * stands them up onto their seat's exit first, accepted or not, and is judged from there. A turn on
   * the spot is never refused, so a seated dreamer, who stands on their seat's point inside what the
   * seat blocks, turns there freely. A sitter, on a seat or the floor, looks where it faces, which
   * everyone's next `moves` carries while their body keeps its own turn. Any other posed body keeps
   * its facing.
   *
   * A report names the placement revision its client last applied, and is judged by it before
   * anything else. One older than the dreamer's was measured from where they stood before a seat's
   * own move placed them, so it changes only their facing, as a turn on the spot there would, and
   * nothing at all of a fallen dreamer. One newer than any the server made is dropped.
   */
  handleMove(message: MoveMessage, entityId: string): void {
    const slot = this.players.get(entityId);
    if (slot === undefined || message.placementRevision > slot.placementRevision) return;
    if (message.placementRevision < slot.placementRevision) {
      if (!isFallen(slot)) this.placePlayer(slot, slot.character.position, this.reportedFacing(slot, message.facing));
      return;
    }
    if (isFallen(slot)) {
      this.snapBack(slot);
      return;
    }
    const now = this.now();
    this.refillAllowance(slot, now);
    const to = { x: message.x, z: message.z };
    if (slot.seat !== undefined && distance(slot.character.position, to) > 0) this.endPose(slot);
    const from = slot.character.position;
    const length = distance(from, to);
    if (length > 0) {
      slot.stillSince = now;
      this.breakHandling(slot);
      if (slot.channel !== undefined && moveBreaksChannel(slot.channel.abilityId, buildOf(slot).talents)) this.breakChannel(slot);
    }
    const { leapt, charged } = this.leapCarried(slot, from, to);
    if (charged > slot.allowance) {
      this.rejectMove(slot, to, now);
      return;
    }
    slot.allowance -= charged;
    // Spent whether or not the path is legal, as the allowance is, so a refused move costs the leap too.
    slot.leap.meters -= leapt;
    if (length > 0 && !isLegalMove(this.collision, from, to, SOMNIO_CONSTANTS.playerSlimRadius, this.npcsInWalk)) {
      this.rejectMove(slot, to, now);
      return;
    }
    if (length > 0) this.endPose(slot);
    const facing = this.reportedFacing(slot, message.facing);
    const held = this.heldBy(entityId);
    slot.gait = gaitAllowed(message.gait, effectIds(slot), held !== undefined, sureStepped(buildOf(slot).talents));
    const sector = this.placePlayer(slot, to, facing);
    this.advanceQuests(slot, (objective, progress) => (reachedAt(objective, sector, to) ? 1 : progress));
    if (length > 0 && held !== undefined) this.pull(held, to);
  }

  /**
   * Pulls the rope of a body held by a dragger who moved to `draggerTo`, and keeps the rope as it
   * comes out, slack or not, so a bend made while slack holds for the next pull. Where the body
   * moved along it, it is placed there, facing away from the dragger.
   */
  private pull(held: PlayerSlot, draggerTo: Point): void {
    const { holderId, rope } = held.held!;
    const pulled = ropeAfter(this.collision, this.npcsInWalk, rope, draggerTo);
    held.held = { holderId, rope: pulled.rope };
    const at = held.character.position;
    if (pulled.body.x !== at.x || pulled.body.z !== at.z) this.placeMoved(held, pulled.body, draggedFacing(pulled.rope, held.character.facing));
  }

  /**
   * The facing a report gives the dreamer. Standing or sitting, it is the one reported, wrapped into
   * `[0, 360)` once so storage and the broadcast carry the same value. In any other pose it is the one
   * they hold.
   */
  private reportedFacing(slot: PlayerSlot, facing: number): Heading {
    return slot.pose === undefined || looksAround(slot.pose) ? heading(facing) : slot.character.facing;
  }

  /**
   * What a Lunge's unspent leap carries of a move from `from` to `to`, and what the allowance is
   * charged for the rest. The leap carries the move's progress toward its target, as far as the
   * leap's meters reach and no further than the far side of the disc of `LEAP_AIM_SLACK_METERS`
   * round the aim (`leapWay`). The aim is where the server holds the target now or where it stood as
   * the Lunge was used, whichever leaves less to charge, and the latter alone once the target is
   * gone. Every other part of the move is charged in full, so a move beside or away from the target
   * gains nothing past the slack however it is reported.
   *
   * Each move is measured from its own start. So a leap set out from wherever the client stood as
   * its answer came counts as the leap, as does one toward a target the client draws behind where
   * the server holds it, or one bunched by a stall during which the target walked on.
   */
  private leapCarried(slot: PlayerSlot, from: Point, to: Point): { leapt: number; charged: number } {
    const { meters, targetId, aimedAt } = slot.leap;
    const move = { x: to.x - from.x, z: to.z - from.z };
    const length = Math.hypot(move.x, move.z);
    let carried = { leapt: 0, charged: length };
    if (meters <= 0 || length === 0) return carried;
    const targetNow = targetId === undefined ? undefined : this.monsters.get(targetId)?.position;
    for (const aim of targetNow === undefined ? [aimedAt] : [targetNow, aimedAt]) {
      const { way, reach } = leapWay(from, aim, move, length);
      const leapt = Math.min(meters, Math.max(0, move.x * way.x + move.z * way.z), reach);
      const rest = Math.hypot(move.x - leapt * way.x, move.z - leapt * way.z);
      const charged = rest <= LEAP_RESIDUE_METERS ? 0 : rest;
      if (charged < carried.charged) carried = { leapt, charged };
    }
    return carried;
  }

  private refillAllowance(slot: PlayerSlot, now: number): void {
    slot.allowance = refilled(slot.allowance, (now - slot.allowanceAt) / 1000, ALLOWANCE_METERS_PER_SECOND, ALLOWANCE_CAP_METERS);
    slot.allowanceAt = now;
  }

  /**
   * Stands the player at the point, facing the way given, for everyone's next `moves`, and tells them
   * and everyone else what they now see of each other where it lies in another sector. Where it is
   * another point than they stood on, the ground round it is explored. Answers the sector it lies in.
   */
  private placePlayer(slot: PlayerSlot, to: Point, facing: Heading): Sector {
    const { id, position: from } = slot.character;
    slot.character = { ...slot.character, position: to, facing };
    if (to.x !== from.x || to.z !== from.z) this.revealGround(slot);
    const previous = slot.sector;
    const sector = sectorAt(this.space, to)!;
    slot.sector = sector.name;
    this.leaveStays(slot, sector);
    this.moved.set(id, { sector: slot.sector, move: { id, x: to.x, z: to.z, facing, gait: slot.gait } });
    if (slot.sector !== previous) this.playerChangedSector(slot, previous);
    return sector;
  }

  /** Adds the ground round where the player stands to what they explored, which the step's end tells them. */
  private revealGround(slot: PlayerSlot): void {
    const { seen, gained } = reveal(slot.character.seen, this.space.sectors, slot.character.position);
    if (gained.length === 0) return;
    slot.character = { ...slot.character, seen };
    for (const name of gained) slot.revealed.add(name);
  }

  private rejectMove(slot: PlayerSlot, to: Point, now: number): void {
    this.snapBack(slot);
    const suppressed = slot.rejectionLog.take(now);
    if (suppressed === undefined) return;
    const from = slot.character.position;
    this.logger.warn({ entity_id: slot.character.id, from: `${from.x},${from.z}`, to: `${to.x},${to.z}`, suppressed_since_last: suppressed }, 'move rejected');
  }

  private snapBack(slot: PlayerSlot): void {
    slot.outbox.sendEncoded({ tag: 'correction', payload: { x: slot.character.position.x, z: slot.character.position.z } }, this.logger);
  }

  /** The player crossed into another sector: they are sent what entered their view, and everyone is told what they now see of each other. */
  private playerChangedSector(slot: PlayerSlot, from: string): void {
    const previous = this.interest.get(from)!;
    const current = this.interest.get(slot.sector)!;
    for (const name of current) {
      if (!previous.has(name)) slot.outbox.sendEncoded(this.sectorMessage(name), this.logger);
    }
    for (const other of this.entities(slot.character.quests, slot.character.id)) {
      if (current.has(other.sector) && !previous.has(other.sector)) {
        slot.outbox.sendEncoded({ tag: 'entity', payload: other.entity }, this.logger);
        const effects = this.effectsReplay(other.entity.id);
        if (effects !== undefined) slot.outbox.sendEncoded(effects, this.logger);
      } else if (previous.has(other.sector) && !current.has(other.sector)) {
        slot.outbox.sendEncoded({ tag: 'leave', payload: { entityId: other.entity.id, leftGame: false } }, this.logger);
      }
    }
    for (const [id, other] of this.players) {
      if (id === slot.character.id || other.raise === undefined || !current.has(other.sector) || previous.has(other.sector)) continue;
      slot.outbox.sendEncoded(this.raisingMessage(other, 'holding', other.raise.holders), this.logger);
    }
    for (const [held, holder] of this.holds()) {
      const ends = [held.sector, holder.sector];
      if (ends.some((name) => current.has(name)) && !ends.some((name) => previous.has(name))) slot.outbox.sendEncoded(heldMessage(held), this.logger);
    }
    for (const { beach } of this.spawnTimers) {
      if (beach !== undefined && current.has(beach.sector) && !previous.has(beach.sector)) slot.outbox.sendEncoded(this.tideMessage(beach), this.logger);
    }
    for (const monster of this.monsters.values()) {
      if (!current.has(monster.sector) || previous.has(monster.sector)) continue;
      for (const cast of monster.boss?.casts ?? []) slot.outbox.sendEncoded(this.telegraphMessage(monster, cast), this.logger);
    }
    const now = this.now();
    for (const pool of this.pools) {
      if (current.has(pool.sector) && !previous.has(pool.sector)) slot.outbox.sendEncoded(poolOfLightMessage(pool, secondsLeft(pool.endsAt, now)), this.logger);
      else if (previous.has(pool.sector) && !current.has(pool.sector)) slot.outbox.sendEncoded(poolOfLightMessage(pool, 0), this.logger);
    }
    for (const loot of this.loot.values()) {
      if (loot.ownerId !== undefined) continue;
      if (current.has(loot.sector) && !previous.has(loot.sector)) slot.outbox.sendEncoded(lootMessage(loot), this.logger);
      else if (previous.has(loot.sector) && !current.has(loot.sector))
        slot.outbox.sendEncoded({ tag: 'lootGone', payload: { lootId: loot.lootId } }, this.logger);
    }
    this.entityChangedSector(this.playerEntity(slot), from, slot.sector);
  }

  /**
   * Tells every player whose view of the entity changed with its sector, including players standing
   * still. One who comes to see it is told the effects it holds after the entity, and one who now
   * sees either end of a hold the entity is an end of, and saw neither before, of the hold.
   */
  private entityChangedSector(entity: EntityMessage, from: string, to: string): void {
    const hold = this.holdWith(entity.id);
    const effects = this.effectsReplay(entity.id);
    for (const [id, viewer] of this.players) {
      if (id === entity.id) continue;
      const before = this.sees(viewer, from);
      const after = this.sees(viewer, to);
      if (after && !before) {
        viewer.outbox.sendEncoded({ tag: 'entity', payload: entity }, this.logger);
        if (effects !== undefined) viewer.outbox.sendEncoded(effects, this.logger);
      } else if (before && !after) viewer.outbox.sendEncoded({ tag: 'leave', payload: { entityId: entity.id, leftGame: false } }, this.logger);
      if (hold !== undefined && after && !before && !this.sees(viewer, hold.otherEnd.sector)) viewer.outbox.sendEncoded(heldMessage(hold.held), this.logger);
    }
  }

  /**
   * Says a line to everyone in the space within its reach, each hearing it as their distance from
   * the speaker allows; the speaker's own client renders its own bubble. A fallen dreamer speaks
   * too, which is how they call for help. A yell also goes to each door near enough that it is still
   * heard beyond it, and what comes back is for the router to carry through them.
   */
  handleSay(message: ClientSayMessage, entityId: string): YellThroughDoors | undefined {
    const slot = this.players.get(entityId);
    if (slot === undefined) return undefined;
    const { name, position } = slot.character;
    const utterance: Utterance = { voice: { entityId, name: { written: name }, kind: message.kind, line: { words: message.text } }, rolls: [] };
    this.speak(utterance, position, entityId);
    if (message.kind !== 'yell') return undefined;
    const voices = this.doorways.flatMap((doorway) => {
      const baseMeters = distance(position, doorway.near) + SPEECH.doorMuffleMeters;
      return baseMeters < SPEECH.yell.reachMeters ? [{ spaceId: doorway.spaceId, source: doorway.far, baseMeters }] : [];
    });
    return voices.length === 0 ? undefined : { utterance, voices };
  }

  /**
   * A yell from another space, coming out of this one's doors. Each listener hears it by the
   * shortest way, from that way's doorway. It is not relayed again.
   */
  hearThroughDoors(utterance: Utterance, voices: readonly DoorVoice[]): void {
    for (const listener of this.players.values()) {
      const position = listener.character.position;
      const ways = voices.map((door) => ({ source: door.source, meters: door.baseMeters + distance(position, door.source) }));
      const shortest = ways.reduce((best, way) => (way.meters < best.meters ? way : best));
      this.sayTo(listener, utterance, shortest.source, shortest.meters);
    }
  }

  /** Says a line from `source` to every player but `excluding`, each at their distance. Sector interest plays no part. */
  private speak(utterance: Utterance, source: Point, excluding?: string): void {
    for (const [id, listener] of this.players) {
      if (id !== excluding) this.sayTo(listener, utterance, source, distance(listener.character.position, source));
    }
  }

  /** The line as one listener `meters` along its way hears it, in their language; nothing past its reach. */
  private sayTo(listener: PlayerSlot, { voice, rolls }: Utterance, source: Point, meters: number): void {
    const clarity = speechClarity(voice.kind, meters);
    if (clarity === undefined) return;
    const { line } = voice;
    const said = 'words' in line ? line.words : localizedDialogLine(line.text, listener.locale, line.targetName ?? '');
    const name = 'written' in voice.name ? voice.name.written : lookupIn(coreCatalog, listener.locale, voice.name.key, []);
    let next = 0;
    const heard = crumble(said, clarity, () => {
      if (next === rolls.length) rolls.push(randomUnit(this.speechRandom));
      return rolls[next++]!;
    });
    listener.outbox.sendEncoded(
      {
        tag: 'serverSay',
        payload: { entityId: voice.entityId, name, kind: voice.kind, text: heard, clarity, x: source.x, z: source.z },
      },
      this.logger,
    );
  }

  /**
   * Plays an emote. A gesture, one `EMOTE_POSES` gives no pose, ends the dreamer's pose and plays
   * once, and any other sets its pose, off any seat. Everyone in the space within a say's reach of the
   * emoter, whatever sectors they see, the emoter included, is sent it with its line. The line names
   * the emoter and the target they hold, when that is another body in their view. Everyone else who
   * sees the emoter is sent a gesture without the line, which draws the one-shot, and a pose only as
   * its `posture`. A fallen dreamer, and one dragging a body, emotes nothing.
   */
  handleEmote(emoteId: Emote, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || isFallen(player) || this.drags(player)) return;
    const pose = EMOTE_POSES[emoteId];
    this.breakHandling(player);
    this.setPosture(player, { pose, seat: undefined, sheathed: player.sheathed });
    const target = this.emoteTarget(player);
    const line = { name: player.character.name, ...(target === undefined ? {} : { target }) };
    const heard = encodeOrWarn({ tag: 'emoted', payload: { entityId, emoteId, line } }, this.logger);
    const seen = pose === undefined ? encodeOrWarn({ tag: 'emoted', payload: { entityId, emoteId } }, this.logger) : undefined;
    for (const listener of this.players.values()) {
      const hears = speechClarity('say', distance(listener.character.position, player.character.position)) !== undefined;
      const frame = hears ? heard : this.sees(listener, player.sector) ? seen : undefined;
      if (frame !== undefined) listener.outbox.send(frame);
    }
  }

  /** Whom an emote is aimed at: the body the emoter targets, but themselves, while it stands in their view, named as its `entity` names it. */
  private emoteTarget(emoter: PlayerSlot): EmoteTargetMessage | undefined {
    const targetId = emoter.target;
    if (targetId === undefined || targetId === emoter.character.id || !this.seesEntity(emoter, targetId)) return undefined;
    const player = this.players.get(targetId);
    if (player !== undefined) return { id: targetId, kind: 'player', name: player.character.name };
    const npc = this.npcs.get(targetId);
    if (npc !== undefined) return { id: targetId, kind: 'npc', name: npc.definition.name };
    const monster = this.monsters.get(targetId);
    if (monster === undefined) return undefined;
    return { id: targetId, kind: 'monster', name: monster.kind.name, ...eliteOf(monster) };
  }

  /**
   * Ends the dreamer's pose. A seated dreamer stands up onto `entry` of their place's entries while
   * it is reached, every place it passes free, and otherwise onto their seat's exit.
   */
  handleStand(entry: number | undefined, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    this.endPose(player, entry === undefined ? undefined : this.exitOnto(player, entry));
  }

  /**
   * Puts away what the dreamer's hands hold, or draws it again. A fallen dreamer does neither, and
   * one with slot 1 on as Attack puts nothing away, though they may draw. A refusal is dropped silently.
   */
  handleSheathe(entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || isFallen(player)) return;
    if (!player.sheathed && player.engaged && this.engagedAction(player) === 'attack') return;
    this.setPosture(player, { pose: player.pose, seat: player.seat, sheathed: !player.sheathed });
  }

  /**
   * Seats the dreamer on a place of the space's seats, moving them onto its point, facing its way, so
   * everyone's next `moves` carries both. A dreamer comes to it from within `SEAT_TOLERANCE` of an
   * entry of the place from which every other place it passes is free, or slides to it from the place
   * beside it on the same seat. A place anyone holds, their own and an NPC's included, a fallen dreamer, and one dragging
   * a body are dropped silently, as is anything else.
   */
  handleTakeSeat(ref: SeatRef, entityId: string): void {
    const player = this.players.get(entityId);
    const seat = seatOf(this.seats, ref);
    if (player === undefined || seat === undefined || isFallen(player) || this.drags(player) || this.seatHeld(seat.ref)) return;
    const slides = slidesTo(seatOf(this.seats, player.seat), seat);
    const entry = slides ? player.seatEntry : this.entryFrom(seat, player.character.position);
    if (entry === undefined) return;
    this.breakHandling(player);
    this.placeBySeat(player, seat.point, seat.facing);
    player.seatEntry = entry;
    this.setPosture(player, { pose: 'seated', seat: seat.ref, sheathed: player.sheathed });
  }

  /**
   * Turns a sitter's body on the spot to `quarters` quarter turns from their seat's way, or from the
   * way they sat down on the floor: none always, and any other only where the place's turns, or a
   * floor sit's, give their legs room (`PlacedSeat.turns`, `floorSitTurns`). Anything else, and a
   * fallen dreamer, is dropped silently. Everyone who sees them is sent their `posture` when the turn
   * changes.
   */
  handleTurn(quarters: number, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || isFallen(player) || !looksAround(player.pose)) return;
    if (quarters !== 0 && !this.turnsOf(player).includes(quarters)) return;
    this.setPosture(player, { pose: player.pose, seat: player.seat, sheathed: player.sheathed, turn: quarters });
  }

  /** The quarter turns besides none a sitter's body may take: their place's, or a floor sit's where it sat down. */
  private turnsOf(slot: PlayerSlot): readonly number[] {
    if (slot.pose === 'seated') return seatOf(this.seats, slot.seat)?.turns ?? [];
    return slot.sitFacing === undefined ? [] : floorSitTurns(this.collision, slot.character.position, slot.sitFacing);
  }

  /** Whether any dreamer or NPC sits on the place. */
  private seatHeld(ref: SeatRef): boolean {
    return [...this.players.values()].some((other) => sameSeat(other.seat, ref)) || [...this.npcs.values()].some((npc) => sameSeat(npc.seat?.ref, ref));
  }

  /** The entry of the place a dreamer standing at the point sits down from, while every other place it passes is free. */
  private entryFrom(seat: PlacedSeat, at: Point): Point | undefined {
    return this.reachedEntry(seat, entryAt(seat, at))?.point;
  }

  /** The entry of a seated dreamer's place at `index`, while every other place it passes is free. */
  private exitOnto(slot: PlayerSlot, index: number): SeatEntry | undefined {
    const seat = seatOf(this.seats, slot.seat);
    return seat === undefined ? undefined : this.reachedEntry(seat, seat.entries[index]);
  }

  private reachedEntry(seat: PlacedSeat, entry: SeatEntry | undefined): SeatEntry | undefined {
    return entry !== undefined && reachedFrom(entry, (place) => this.seatHeld({ ...seat.ref, place })) ? entry : undefined;
  }

  /**
   * Swaps the dreamer's place with their target's, as `moveRefusal` allows it while `targetId` is
   * still their target. Both stand up from a floor pose and break off their channels, while slot 1
   * stays as it is. Everyone who sees either is shown the swap before either is placed. Each is
   * placed where the other stood, facing the other, and the swapper then waits out
   * `SWAP_COOLDOWN_SECONDS`. A refusal is dropped silently.
   */
  handleSwap(targetId: string, entityId: string): void {
    const actor = this.players.get(entityId);
    if (actor === undefined || moveRefusal(this.moveStateOf(actor, targetId), 'swap') !== undefined) return;
    const target = this.players.get(targetId)!;
    for (const body of [actor, target]) {
      this.endPose(body);
      this.breakChannel(body);
    }
    const actorFrom = actor.character.position;
    const targetFrom = target.character.position;
    this.broadcastToViewersOf(
      { tag: 'moved', payload: { move: 'swap', actorId: entityId, targetId, actorTo: pointOf(targetFrom), targetTo: pointOf(actorFrom) } },
      [actor.sector, target.sector],
    );
    this.placeMoved(actor, targetFrom, facingToward(targetFrom, actorFrom, actor.character.facing));
    this.placeMoved(target, actorFrom, facingToward(actorFrom, targetFrom, target.character.facing));
    actor.swapReadyAt = this.now() + SWAP_COOLDOWN_SECONDS * 1000;
  }

  /**
   * Pushes the dreamer's target, as `moveRefusal` allows it while `targetId` is still their target.
   * The target goes straight away from the pusher, or the way the pusher faces where the two stand on
   * one point, to where `pushLanding` lands it clear of every other body. Where it lands nowhere,
   * nothing happens, and the client says so. Both stand up from a floor pose and the target breaks off their channel.
   * Everyone who sees either is shown the push before the target is placed, keeping their facing,
   * and the pusher, who stays where they stand, then waits out `PUSH_COOLDOWN_SECONDS`. A refusal is
   * dropped silently.
   */
  handlePush(targetId: string, entityId: string): void {
    const pusher = this.players.get(entityId);
    if (pusher === undefined || moveRefusal(this.moveStateOf(pusher, targetId), 'push') !== undefined) return;
    const target = this.players.get(targetId)!;
    const at = pusher.character.position;
    const from = target.character.position;
    const landing = pushLanding(this.collision, this.npcsInWalk, this.bodiesBesides(pusher, target), at, from, pusher.character.facing);
    if (landing === undefined) return;
    this.endPose(pusher);
    this.endPose(target);
    this.breakChannel(target);
    this.broadcastToViewersOf({ tag: 'moved', payload: { move: 'push', actorId: entityId, targetId, targetTo: pointOf(landing) } }, [
      pusher.sector,
      target.sector,
    ]);
    this.placeMoved(target, landing, target.character.facing);
    pusher.pushReadyAt = this.now() + PUSH_COOLDOWN_SECONDS * 1000;
  }

  /**
   * Takes hold of the dreamer's target, a fallen dreamer, as `moveRefusal` allows it while
   * `targetId` is still their target, or lets go of whatever body they hold, judging nothing else.
   * Taking hold stands the dragger up from a floor pose, and the rope runs straight from them to the
   * body. Everyone who sees either is told of the hold. A refusal is dropped silently.
   */
  handleDrag(on: boolean, targetId: string | undefined, entityId: string): void {
    const dragger = this.players.get(entityId);
    if (dragger === undefined) return;
    if (!on) {
      const held = this.heldBy(entityId);
      if (held !== undefined) this.releaseHeld(held);
      return;
    }
    if (targetId === undefined || moveRefusal(this.moveStateOf(dragger, targetId), 'drag') !== undefined) return;
    const fallen = this.players.get(targetId)!;
    this.endPose(dragger);
    // A dragger walks, so a Lunge's unspent leap goes with taking hold: the rest of the way to its target is charged as any move.
    dragger.leap = { ...dragger.leap, meters: 0 };
    fallen.held = { holderId: entityId, rope: [dragger.character.position, fallen.character.position] };
    this.broadcastToViewersOf(heldMessage(fallen, true), [fallen.sector, dragger.sector]);
  }

  /**
   * Starts the dreamer following their target, another dreamer in their view, while they are not
   * fallen and are past the follow cooldown, which it then starts. Answers the follower's name, or `undefined` for
   * a refusal. The server moves no one: the follower's client walks after the leader.
   */
  startFollow(followerId: string, leaderId: string): string | undefined {
    const follower = this.players.get(followerId);
    const now = this.now();
    if (
      follower === undefined ||
      leaderId === followerId ||
      leaderId !== follower.target ||
      !this.players.has(leaderId) ||
      !this.seesEntity(follower, leaderId) ||
      isFallen(follower) ||
      now < follower.followReadyAt
    ) {
      return undefined;
    }
    follower.followReadyAt = now + FOLLOW_COOLDOWN_SECONDS * 1000;
    return follower.character.name;
  }

  /**
   * The dragger takes hold again of the fallen dreamer they brought through a door, both having
   * arrived here. The rope runs straight between them, slack, and everyone who sees either is told
   * of the hold as one under way.
   */
  takeHoldAfterDoor(holderId: string, heldId: string): void {
    const holder = this.players.get(holderId)!;
    const held = this.players.get(heldId)!;
    held.held = { holderId, rope: [holder.character.position, held.character.position] };
    this.broadcastToViewersOf(heldMessage(held), [held.sector, holder.sector]);
  }

  /**
   * What `moveRefusal` reads of a move the dreamer makes on `targetId`: it acts on a body only while
   * that is their target, a dreamer in their view. A line between the two bodies is clear where a
   * body passes along it (`isLegalMove`).
   */
  private moveStateOf(slot: PlayerSlot, targetId: string): MoveState {
    const target = targetId === slot.target && this.seesEntity(slot, targetId) ? this.players.get(targetId) : undefined;
    return {
      mover: { id: slot.character.id, ...slot.character.position, pose: slot.pose, fallen: isFallen(slot), holding: this.drags(slot) },
      now: this.now(),
      readyAt: { swap: slot.swapReadyAt, push: slot.pushReadyAt },
      target:
        target === undefined
          ? undefined
          : {
              id: targetId,
              kind: 'player',
              ...target.character.position,
              radius: SOMNIO_CONSTANTS.playerRadius,
              fallen: isFallen(target),
              seated: target.pose === 'seated',
              held: target.held !== undefined,
              holding: this.drags(target),
            },
      clearLine: (from, to) => isLegalMove(this.collision, from, to, SOMNIO_CONSTANTS.playerSlimRadius, this.npcsInWalk),
    };
  }

  /** Every body a pushed dreamer meets: each dreamer, fallen or standing, and every nightmare not lying, but the dreamers given. */
  private bodiesBesides(...left: PlayerSlot[]): Body[] {
    const bodies: Body[] = [];
    for (const slot of this.players.values()) {
      if (!left.includes(slot)) bodies.push({ ...slot.character.position, radius: SOMNIO_CONSTANTS.playerRadius });
    }
    for (const monster of this.monsters.values()) {
      if (monster.lyingUntil === undefined) bodies.push({ ...monster.position, radius: monster.kind.radius });
    }
    return bodies;
  }

  /** The fallen dreamer the dreamer drags, by the hold on the fallen one's slot. */
  private heldBy(holderId: string): PlayerSlot | undefined {
    return [...this.players.values()].find((slot) => slot.held?.holderId === holderId);
  }

  /** The id of the fallen dreamer the dreamer drags; `undefined` for one who drags no one or is not in this space. */
  holdOf(holderId: string): string | undefined {
    return this.heldBy(holderId)?.character.id;
  }

  private drags(slot: PlayerSlot): boolean {
    return this.heldBy(slot.character.id) !== undefined;
  }

  /** Every hold under way, as the fallen dreamer held and their holder. */
  private *holds(): Generator<[PlayerSlot, PlayerSlot]> {
    for (const held of this.players.values()) {
      if (held.held !== undefined) yield [held, this.players.get(held.held.holderId)!];
    }
  }

  /** The hold the dreamer is an end of, held or holding, with its other end. */
  private holdWith(entityId: string): { held: PlayerSlot; otherEnd: PlayerSlot } | undefined {
    for (const [held, holder] of this.holds()) {
      if (held.character.id === entityId) return { held, otherEnd: holder };
      if (holder.character.id === entityId) return { held, otherEnd: held };
    }
    return undefined;
  }

  /**
   * The one place a hold ends: on letting go, as either end leaves the space, as the holder falls,
   * and as the held dreamer is raised. Everyone who sees either end is told.
   */
  private releaseHeld(held: PlayerSlot): void {
    const holder = this.players.get(held.held!.holderId)!;
    held.held = undefined;
    this.broadcastToViewersOf(heldMessage(held), [held.sector, holder.sector]);
  }

  /**
   * Wears an item the dreamer has in a slot they may wear it in (`mayWear`), as `equipItem` chooses
   * it: from the bag, whatever that slot wore takes the item's place there, and a worn bracelet or
   * weapon changes slots with what the other wears. Another role's set piece, a weapon in the off
   * hand of anyone but a Fighter of two weapons, an item above the dreamer's level, and a change
   * `gearRefusal` holds back are refused. The inventory goes back to the player alone; everyone who
   * sees them is shown only the base, tier, and line of what they now wear and hold.
   */
  handleEquip(itemId: string, slot: EquipSlot | undefined, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    const { role, spec, level } = player.character.progression;
    this.changeGear(player, equipItem(player.inventory, role, spec, level, itemId, slot));
  }

  /** Puts what the slot wears into the dreamer's bag, unless the bag is full or `gearRefusal` holds it back. */
  handleUnequip(slot: EquipSlot, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    const { role, spec, level } = player.character.progression;
    this.changeGear(player, unequipItem(player.inventory, role, spec, level, slot));
  }

  /** Moves an item the dreamer has to a place in their bag, as `moveItem` rules it, unless it changes what they wear and `gearRefusal` holds it back. */
  handleMoveItem(itemId: string, place: number, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    const { role, spec, level } = player.character.progression;
    this.changeGear(player, moveItem(player.inventory, role, spec, level, itemId, place));
  }

  /**
   * Throws an item the dreamer carries or wears to the ground along `heading`, whole, for anyone to
   * pick up, where `throwLanding` lands it. A worn item leaves its slot as it goes, so it needs no
   * room in the bag, but `gearRefusal` can hold it back. The thrown `loot` goes out before the
   * `outfit` that empties the hand, so viewers see the item leave the hand as the throw lets go. The
   * checkpoint goes to `requestDropSave` at once, so the item leaves the thrower's rows ahead of the
   * next periodic pass. A fallen dreamer, and one dragging a body, throws nothing.
   */
  handleDropItem(itemId: string, heading: number, entityId: string): void {
    const player = this.players.get(entityId);
    const item = player === undefined ? undefined : droppableItem(player.inventory, itemId);
    if (player === undefined || item === undefined || isFallen(player) || this.drags(player)) return;
    const inventory = withoutItem(player.inventory, item.id);
    if (this.gearHeld(player, inventory)) return;
    this.endPose(player);
    const hand = HANDS.find((worn) => player.inventory.equipped[worn]?.id === item.id);
    player.inventory = inventory;
    const contents: LootContents = { kind: 'item', item: withoutId(item) };
    const from = player.character.position;
    const landing = throwLanding(this.collision, from, heading, THROW_DISTANCE, this.npcsInWalk);
    this.layLoot(undefined, landing, contents, { x: from.x, z: from.z, entityId, ...(hand === undefined ? {} : { hand }) });
    this.sendInventory(player, { dropped: lootContentsMessage(contents) });
    this.requestDropSave(this.checkpointOf(player, new Date()));
  }

  /**
   * Throws `amount` coins from the dreamer's purse to the ground along `heading`, as one pile for
   * anyone to pick up, clear of the drops they see there (`clearLanding`). The checkpoint goes to
   * `requestDropSave` at once, as an item's throw asks. A fallen dreamer, and one dragging a body,
   * throws nothing.
   */
  handleDropCoins(amount: number, heading: number, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || !droppableCoins(player.inventory, amount) || isFallen(player) || this.drags(player)) return;
    this.endPose(player);
    this.addCoins(player, -amount);
    const contents: LootContents = { kind: 'coins', amount };
    const from = player.character.position;
    const landing = clearLanding(this.collision, from, heading, THROW_DISTANCE, this.npcsInWalk, lootRadius(contents), this.lyingFor(player));
    this.layLoot(undefined, landing, contents, { x: from.x, z: from.z, entityId });
    this.sendInventory(player, { dropped: lootContentsMessage(contents) });
    this.requestDropSave(this.checkpointOf(player, new Date()));
  }

  /**
   * Picks up a drop, from within pickup reach: one of their own, or what a dreamer threw, which the
   * first to ask takes. A fallen dreamer, or one dragging a body, picks up nothing, and what does not
   * fit (`withFound`) stays where it lies. An item comes under a new id, since a thrown item's old
   * one may still stand in the thrower's rows until their drop save lands. A trophy counts toward
   * each quest collecting it once the inventory has gone back to the dreamer saying what was picked
   * up.
   */
  handlePickUp(lootId: string, entityId: string): void {
    const player = this.players.get(entityId);
    const loot = this.loot.get(lootId);
    if (player === undefined || loot === undefined || isFallen(player) || this.drags(player)) return;
    if ((loot.ownerId ?? entityId) !== entityId || !withinPickupReach(player.character.position, loot.position)) return;
    const contents = loot.contents;
    const inventory = withFound(player.inventory, contents);
    if (inventory === undefined) return;
    this.endPose(player);
    this.removeLoot(loot, true);
    if (loot.ownerId !== undefined) this.personalDrops.pickedUp(loot.ownerId, this, lootId);
    player.inventory = inventory;
    this.sendInventory(player, { pickedUp: lootContentsMessage(contents) });
    if (contents.kind === 'trophy') {
      this.advanceQuests(player, (objective, progress) =>
        objective.kind === 'collect' && objective.monsterKind === contents.monsterKind ? progress + 1 : progress,
      );
    }
  }

  /**
   * Uses up one of a stack in the dreamer's bag: lights a firework where they stand, under the open
   * sky (`underSky`), a fight or not, and shows it to everyone who sees their sector. A fallen
   * dreamer, and one dragging a body, lights none.
   */
  handleUseItem(itemId: string, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || isFallen(player) || this.drags(player) || !underSky(this.sectorNamed(player.sector))) return;
    const inventory = withoutOne(player.inventory, itemId);
    if (inventory === undefined) return;
    this.endPose(player);
    this.changeInventory(player, inventory);
    const { x, z } = player.character.position;
    this.broadcast({ tag: 'firework', payload: { x, z, seed: systemRandom.nextUInt32() | 0 } }, player.sector);
  }

  /**
   * The drops one dreamer finds where a nightmare they share was driven off, sent to them alone,
   * scattered from where it stood and fanned round it, clear of each other and of the drops they see
   * there (`scatterLandings`).
   */
  private scatter(position: Point, owner: PlayerSlot, drops: readonly LootContents[]): void {
    const landings = scatterLandings(this.collision, position, drops.map(lootRadius), this.npcsInWalk, this.lyingFor(owner), () => randomUnit(this.lootRandom));
    drops.forEach((contents, index) => this.layLoot(owner.character.id, landings[index]!, contents, { x: position.x, z: position.z }));
  }

  /** The drops lying on the ground that the dreamer is shown, each with how far round it others keep off. */
  private lyingFor(viewer: PlayerSlot): LyingDrop[] {
    return [...this.loot.values()].filter((loot) => this.seesLoot(viewer, loot)).map(({ position, contents }) => ({ position, radius: lootRadius(contents) }));
  }

  /**
   * Lays a drop on the ground for `ownerId` alone, counted among their drops across the world, or
   * for anyone without one, for `SHARED_LOOT_SECONDS`, the space's oldest such drop of its kind going
   * past `MAX_SHARED_DROPS`. Shows it to whoever sees it, as thrown from `from`.
   */
  private layLoot(ownerId: string | undefined, position: Point, contents: LootContents, from: ThrownFromMessage): void {
    const loot: Loot = {
      lootId: `loot-${this.nextLootNumber++}`,
      ownerId,
      position: { x: position.x, z: position.z },
      sector: sectorAt(this.space, position)!.name,
      contents,
      expiresAt: ownerId === undefined ? this.now() + SHARED_LOOT_SECONDS * 1000 : undefined,
    };
    this.loot.set(loot.lootId, loot);
    this.sendToLootViewers(loot, lootMessage(loot, from));
    if (ownerId !== undefined) this.personalDrops.laid(ownerId, this, loot.lootId, contents.kind === 'coins');
    else this.capSharedLoot(contents.kind);
  }

  /**
   * Takes the oldest drops of the kind that dreamers threw away while more than `MAX_SHARED_DROPS` of
   * it lie in the space, so no throw of coins takes an item. The drops lie in the order they fell.
   */
  private capSharedLoot(kind: LootContents['kind']): void {
    const shared = [...this.loot.values()].filter((loot) => loot.ownerId === undefined && loot.contents.kind === kind);
    for (const loot of shared.slice(0, Math.max(0, shared.length - MAX_SHARED_DROPS))) this.removeLoot(loot);
  }

  /** Takes what dreamers threw that has lain on the ground too long away. */
  private expireLoot(): void {
    const now = this.now();
    for (const loot of this.loot.values()) {
      if (loot.expiresAt !== undefined && now >= loot.expiresAt) this.removeLoot(loot);
    }
  }

  /** Ends every quest offer left unanswered past its time. */
  private expireOffers(): void {
    const now = this.now();
    for (const slot of this.players.values()) {
      if (slot.questOffer !== undefined && now >= slot.questOffer.endsAt) this.endOffer(slot, 'didNotTake');
    }
  }

  /** Takes a drop from a nightmare away as the world's ledger lets it go, telling its owner if they are here. */
  letGoDrop(lootId: string): void {
    const loot = this.loot.get(lootId);
    if (loot !== undefined) this.removeLoot(loot);
  }

  /** The drop is gone from the ground, and everyone it was shown to is told so, `taken` when a dreamer picked it up. */
  private removeLoot(loot: Loot, taken = false): void {
    this.loot.delete(loot.lootId);
    this.sendToLootViewers(loot, { tag: 'lootGone', payload: { lootId: loot.lootId, ...(taken ? { taken } : {}) } });
  }

  /** Whether the dreamer is shown the drop: their own wherever it lies, and one for anyone while they see its sector. */
  private seesLoot(viewer: PlayerSlot, loot: Loot): boolean {
    return loot.ownerId === undefined ? this.sees(viewer, loot.sector) : loot.ownerId === viewer.character.id;
  }

  /** Encode once and send to everyone shown the drop. */
  private sendToLootViewers(loot: Loot, message: SomnioMessage): void {
    const frame = encodeOrWarn(message, this.logger);
    if (frame === undefined) return;
    for (const viewer of this.players.values()) {
      if (this.seesLoot(viewer, loot)) viewer.outbox.send(frame);
    }
  }

  /**
   * Acting on a carrier counts as a visit to it, whoever an NPC is talking to. An idle NPC is asked
   * to go on, and says the steps of its dialog that fit the dreamer who asked. One with no step that
   * fits them stays free for whoever asks next. A press by the dreamer it talks to asks for the next
   * step early (see `resolveDialogAction`), and a press by anyone else changes nothing in the
   * conversation.
   *
   * A fixture is only used, and its panel opens on the client. An ask from outside speaking distance
   * or from a fallen dreamer or one dragging a body is dropped.
   */
  handleInteract(carrierId: string, entityId: string): void {
    const player = this.carrierNear(carrierId, entityId);
    if (player === undefined) return;
    this.endPose(player);
    this.visit(player, carrierId);
    const npc = this.npcs.get(carrierId);
    if (npc === undefined) return;
    if (npc.targetingEntity === undefined && npc.definition.dialog.some((step) => dialogStepFits(step.when, player.character, npc.definition.service))) {
      npc.targetingEntity = entityId;
    }
    if (npc.targetingEntity === entityId) npc.skipAsked = true;
  }

  /**
   * Begins handling a thing a quest the dreamer holds still asks for (`thingStanding`), standing within reach
   * of it and dragging no body: they turn to it, kneel down to it where its verb says so, and everyone who sees
   * them is shown it. It is done once its verb's time is up (`runHandling`). As many dreamers as like handle
   * one thing at once, since each does it for themselves alone. Asked for another thing meanwhile, they let go
   * of the first. Anything else, a channel under way and the thing they handle already included, is dropped
   * silently.
   */
  handleHandle(id: string, entityId: string): void {
    const player = this.players.get(entityId);
    const placed = this.things.get(id);
    const verb = placed?.thing.verb;
    if (player === undefined || placed === undefined || verb === undefined || isFallen(player) || this.drags(player) || player.channel !== undefined) return;
    if (player.handling?.placed === placed || !this.asksToHandle(player, placed) || !inReach(placed, this.standingPoint(player))) return;
    this.endPose(player);
    const { position, facing } = player.character;
    this.placePlayer(player, position, facingToward(position, placed.position, facing));
    const { seconds, kneels } = HANDLING[verb];
    if (kneels === true) this.setPosture(player, { pose: 'kneeling', seat: undefined, sheathed: player.sheathed });
    player.handling = { placed, endsAt: this.now() + seconds * 1000 };
    this.showHandling(player, placed, 'begun');
  }

  /** Whether a quest the dreamer holds still asks them to handle the thing. */
  private asksToHandle({ character }: PlayerSlot, { sector, thing }: PlacedThing): boolean {
    return thingStanding(character.quests, sector, thing) === 'open';
  }

  private showHandling(slot: PlayerSlot, { id, thing }: PlacedThing, state: HandlingState): void {
    this.broadcast({ tag: 'handling', payload: { entityId: slot.character.id, thingId: id, verb: thing.verb!, state } }, slot.sector);
  }

  /** The dreamer lets go of the thing they handle, with it left as it was, and gets up from kneeling to it. */
  private breakHandling(slot: PlayerSlot): void {
    if (slot.handling !== undefined) this.endHandling(slot, slot.handling.placed, 'broken');
  }

  private endHandling(slot: PlayerSlot, placed: PlacedThing, state: HandlingState): void {
    slot.handling = undefined;
    this.showHandling(slot, placed, state);
    if (HANDLING[placed.thing.verb!].kneels === true) this.endPose(slot);
  }

  /** Each thing whose handling time is up is done for its dreamer, who counts it toward their quests. One whose quest was given up meanwhile is let go of. */
  private runHandling(): void {
    for (const slot of this.players.values()) {
      if (slot.handling === undefined) continue;
      const { placed, endsAt } = slot.handling;
      if (!this.asksToHandle(slot, placed)) this.breakHandling(slot);
      else if (this.now() >= endsAt) {
        this.updateQuests(slot, withHandled(slot.character.quests, placed.sector, placed.thing));
        this.endHandling(slot, placed, 'done');
      }
    }
  }

  /** A dreamer placed outside a place they have been staying in starts it over, though they come back in before the next step. */
  private leaveStays({ stays, character }: PlayerSlot, sector: Sector): void {
    const hour = hourOfDay(this.worldSeconds());
    for (const objective of stays.keys()) if (!staysAt(objective, sector, character.position, hour)) stays.delete(objective);
  }

  /** Counts the whole seconds each dreamer has held a place a quest asks them to stay in, and starts over whoever left it, fell, or stood on past its hours. */
  private runStays(): void {
    const now = this.now();
    const hour = hourOfDay(this.worldSeconds());
    for (const slot of this.players.values()) {
      const sector = this.sectorNamed(slot.sector);
      const stays = new Map<QuestObjective, number>();
      this.advanceQuests(slot, (objective, progress) => {
        if (objective.kind !== 'stay' || progress >= objective.seconds) return progress;
        if (isFallen(slot) || !staysAt(objective, sector, slot.character.position, hour)) return 0;
        const since = slot.stays.get(objective) ?? now;
        stays.set(objective, since);
        return Math.floor((now - since) / 1000);
      });
      slot.stays = stays;
    }
  }

  /**
   * A nightmare chasing a dreamer who has led it where a quest asks (`ledTo`) counts for every such
   * dreamer it holds in its mind, and stands penned there (`PENNED_SECONDS`), its fight forgotten. Where
   * another is penned already, it walks home at once.
   */
  private runLeads(): void {
    for (const monster of this.monsters.values()) {
      if (monster.phase.at !== 'fight' || confined(monster)) continue;
      let pen: Pick<PennedPhase, 'in' | 'bed'> | undefined;
      for (const id of [...monster.threat.keys()]) {
        const slot = this.players.get(id);
        if (slot === undefined || isFallen(slot)) continue;
        const sector = this.sectorNamed(monster.sector);
        this.advanceQuests(slot, (objective, progress) => {
          if (objective.kind !== 'lead' || progress >= 1) return progress;
          if (!ledTo(objective, monster.kindId, sector, monster.position, slot.character.position)) return progress;
          pen = penOf(objective, sector);
          return 1;
        });
      }
      if (pen === undefined) continue;
      const { in: middle } = pen;
      const taken = [...this.monsters.values()].some(({ phase }) => phase.at === 'penned' && distance(phase.in, middle) <= EDGE_TOLERANCE);
      this.forgetFight(monster);
      if (taken) this.enterReturn(monster, true);
      else monster.phase = { at: 'penned', until: this.now() + PENNED_SECONDS * 1000, ...pen };
    }
  }

  /**
   * A penned nightmare's step: to where it is penned, and there into its bed, where it has one. It lies down,
   * sleeps, stands up where it lay, and walks home. One that has not come to its bed by `until` goes home
   * without a sleep. All the while it heals as one that gave up does.
   */
  private runPenned(monster: MonsterRuntime, phase: PennedPhase, elapsedSeconds: number): void {
    const now = this.now();
    this.healGivenUp(monster, elapsedSeconds);
    if (now >= phase.until) {
      if (phase.rest !== 'asleep') this.enterReturn(monster, true);
      else this.changeRest(monster, phase, 'rising', BEDTIME.riseSeconds);
      return;
    }
    if (phase.rest !== undefined) return;
    if (distance(monster.position, phase.in) > EDGE_TOLERANCE) {
      this.walkWay(monster, errandTo('pen', monster, phase.in), elapsedSeconds, { waits: true, gait: 'walk' });
    } else if (phase.bed !== undefined) {
      monster.facing = phase.bed;
      this.changeRest(monster, phase, 'asleep', BEDTIME.sleepSeconds);
    }
  }

  /** The nightmare lies down to sleep or stands up, `seconds` long, and everyone who sees its sector is told. */
  private changeRest(monster: MonsterRuntime, phase: PennedPhase, rest: 'asleep' | 'rising', seconds: number): void {
    phase.rest = rest;
    phase.until = this.now() + seconds * 1000;
    this.broadcast({ tag: 'posture', payload: { entityId: monster.id, posture: nightmarePosture(monster) ?? {} } }, monster.sector);
  }

  private sectorNamed(name: string): Sector {
    return this.space.sectors.find((sector) => sector.name === name)!;
  }

  /**
   * Chooses the entity a dreamer acts on, themselves included, or none. Choosing does nothing to
   * the entity. One out of their view is refused, and the refusal leaves them with no target, which
   * switches slot 1 off.
   */
  handleTarget(targetId: string | undefined, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    const previous = player.target;
    player.target = targetId === undefined || this.seesEntity(player, targetId) ? targetId : undefined;
    // Slot 1 stays on at a new target it can act on and goes off at anything else, as it does on the client.
    player.engaged &&= this.engagedAction(player) !== undefined;
    this.sendVitals(player);
    if (player.target === previous) return;
    this.sendTargetEffects(player);
    this.sendTargetChannel(player);
  }

  /**
   * Switches slot 1 on or off. Off is always taken. On is taken only from a standing dreamer whose
   * target slot 1 can act on at that moment (`engageAction`), and switching it on ends their pose.
   * An on while it is on already ends no pose. A refusal is dropped silently.
   */
  handleEngage(on: boolean, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined) return;
    const switchedOn = !player.engaged;
    player.engaged = on && !isFallen(player) && this.engagedAction(player) !== undefined;
    if (player.engaged && switchedOn) this.endPose(player);
  }

  /**
   * Uses an ability on the belt where `abilityAllowed` lands it, by the dreamer's one target. Its
   * cost is spent, its own cooldown and the global one start, everyone who sees the dreamer is shown
   * it, and it does its deed, a channeled one only once its channel lands (`runChannels`). Slot 1 is
   * left as it was. A refusal is dropped silently. What a nightmare evades of it, harm or an effect,
   * is shown so (`evadesUse`). It is judged here, where the dreamer stands as they use it, so the
   * bolt or flick their client draws already knows it will miss.
   */
  handleUseAbility(abilityId: string, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || !isAbilityId(abilityId)) return;
    const now = this.now();
    const build = buildOf(player);
    const bonuses = this.setBonusesFor(player);
    const target = player.target === undefined ? undefined : this.monsters.get(player.target);
    const casterId = player.character.id;
    const freeUseFacts: FreeUseFacts = {
      talents: build.talents,
      landedInRow: player.landedInRow,
      moonstrikes: player.moonstrikes,
      bonuses,
      boltedTarget: target === undefined || target.firsts.has(`bolt:${casterId}`),
      darkHolds: [...this.monsters.values()].some((monster) => monster.lyingUntil === undefined && darkOf(monster, casterId) !== undefined),
    };
    const state = {
      caster: this.abilityBody(player, entityId)!,
      build,
      hands: player.inventory.equipped,
      quests: player.character.quests.active,
      energy: player.character.energy,
      now,
      globalReadyAt: player.globalReadyAt,
      readyAt: player.readyAt,
      bonuses,
      freeUses: freeAbilityUses(freeUseFacts),
      channeling: player.channel !== undefined,
      dragging: this.drags(player),
      summoned: this.summons.has(summonEntityId(entityId)),
      leapsFrom: this.standingPoint(player),
      clearLine: (from: Point, to: Point) => straightLegClear(this.collision, from, to, this.npcsInWalk),
    };
    const recipient = abilityAllowed(state, abilityId, this.abilityBody(player, player.target));
    if (recipient === undefined) return;
    this.drawHands(player);
    if (this.monsters.has(recipient.id)) this.actsOnNightmare(player);
    const used = abilityAt(abilityId, build.talents);
    const rank = abilityRank(build, abilityId);
    const energy = player.character.energy;
    const cost = abilityCostFor(state, abilityId);
    if (abilityId === 'moonstrike') Object.assign(player, afterMoonstrike(freeUseFacts));
    this.setEnergy(player, { ...energy, spiritCurrent: energy.spiritCurrent - cost });
    player.globalReadyAt = now + GLOBAL_COOLDOWN_SECONDS * 1000;
    player.readyAt = { ...player.readyAt, [abilityId]: now + abilityCooldownSeconds(abilityId, rank, bonuses) * 1000 };
    if (abilityId === 'dream-bolt') this.monsters.get(recipient.id)?.firsts.add(`bolt:${casterId}`);
    if (abilityId === 'lunge') player.lunged = true;
    if (abilityId === 'lunge' && bonuses.lungeReadiesFlurry > 0) this.readySooner(player, 'flurry', bonuses.lungeReadiesFlurry);
    // The client reports a leap's moves toward where it draws the target, and the leap's progress
    // toward the target is exempt from the allowance (`leapCarried`). The leap is set here, never
    // added to, so it is one leap at most however often Lunge is used. Its meters are the leap's
    // whole reach, center to center, since the client leaps from wherever it stands as the answer
    // comes, which a run while it waits may have put further off.
    if (used.does.kind === 'leap') {
      const meters = used.range + SOMNIO_CONSTANTS.playerRadius + recipient.radius;
      player.leap = { meters, targetId: recipient.id, aimedAt: { x: recipient.x, z: recipient.z } };
      this.leapDeepened(
        player,
        leapEnd({ ...player.character.position, radius: SOMNIO_CONSTANTS.playerRadius }, recipient, used.range),
        used.does.metersPerSecond,
      );
    }
    const channelSeconds = this.swiftLight(player, abilityId, recipient.id) ? undefined : abilityChannelSeconds(abilityId, rank, bonuses);
    const monster = this.monsters.get(recipient.id);
    const evaded = monster !== undefined && this.evadesUse(monster, used.does, player);
    if (channelSeconds !== undefined) {
      this.accrueRaisesHeldBy(player);
      player.channel = { abilityId, recipientId: recipient.id, rank, endsAt: now + channelSeconds * 1000 };
      this.broadcastChannel(player, 'start');
      this.broadcastRaisesHeldBy(player);
    } else {
      this.broadcast(
        { tag: 'ability', payload: { entityId, abilityId, ...(recipient.id === entityId ? {} : { targetId: recipient.id }), ...(evaded ? { evaded } : {}) } },
        player.sector,
      );
    }
    player.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(player) }, this.logger);
    if (channelSeconds === undefined) this.deed(player, abilityId, rank, used.aim === 'area' ? this.bodiesRound(player, used) : [recipient], evaded);
  }

  /**
   * What a Twinblade's talents add to a Lunge as it is used: Running Start a Flurry that holds from
   * the leap's arrival, at its speed to where it lands, for its seconds, and Sidestep the strikes at
   * them that miss after it.
   */
  private leapDeepened(player: PlayerSlot, landing: Point, metersPerSecond: number): void {
    const talents = buildOf(player).talents;
    const runningStart = takenRank(talents, 'running-start');
    if (runningStart > 0) {
      const arrives = distance(player.character.position, landing) / metersPerSecond;
      this.applyEffect(player, 'flurrying', 1, player, { seconds: arrives + scaled(PATHS.runningStartSeconds, runningStart) });
    }
    player.sidesteps = takenRank(talents, 'sidestep');
  }

  /**
   * Swift Light: whether a Moonmender's Deep Mend lands at once on its recipient, a dreamer below a
   * third of their Health, while Swift Light is ready. Landing so spends it, and it is ready again
   * only after its seconds.
   */
  private swiftLight(player: PlayerSlot, abilityId: AbilityId, recipientId: string): boolean {
    const now = this.now();
    if (abilityId !== 'deep-mend' || rankOf(player, 'swift-light') === 0) return false;
    if (now < (player.talentReadyAt['swift-light'] ?? now)) return false;
    const energy = this.players.get(recipientId)?.character.energy;
    if (energy === undefined || energy.healthCurrent >= PATHS.swiftLight.below * energy.healthMax) return false;
    player.talentReadyAt = { ...player.talentReadyAt, 'swift-light': now + PATHS.swiftLight.seconds * 1000 };
    return true;
  }

  /**
   * The channel of the dreamer as it stands, at `phase`: with the seconds it has left on `start` and
   * on `channel`.
   */
  private channelMessage(caster: PlayerSlot, channel: Channel, phase: AbilityPhase): SomnioMessage {
    const entityId = caster.character.id;
    const timed = phase === 'start' || phase === 'channel';
    return {
      tag: 'ability',
      payload: {
        entityId,
        abilityId: channel.abilityId,
        ...(channel.recipientId === entityId ? {} : { targetId: channel.recipientId }),
        phase,
        ...(timed ? { seconds: secondsLeft(channel.endsAt, this.now()) } : {}),
      },
    };
  }

  /** Shows everyone who sees the dreamer their channel at `phase`. */
  private broadcastChannel(caster: PlayerSlot, phase: AbilityPhase): void {
    this.broadcast(this.channelMessage(caster, caster.channel!, phase), caster.sector);
  }

  /** Sends the dreamer the channel of the target they just chose, with the seconds it has left. They know their own. */
  private sendTargetChannel(slot: PlayerSlot): void {
    const target = slot.target === undefined || slot.target === slot.character.id ? undefined : this.players.get(slot.target);
    if (target?.channel === undefined) return;
    slot.outbox.sendEncoded(this.channelMessage(target, target.channel, 'channel'), this.logger);
  }

  /** Breaks off the dreamer's channel, if one is under way: it lands nothing, and everyone who sees them is shown so. */
  private breakChannel(caster: PlayerSlot): void {
    if (caster.channel === undefined) return;
    this.accrueRaisesHeldBy(caster);
    this.broadcastChannel(caster, 'broken');
    caster.channel = undefined;
    this.broadcastRaisesHeldBy(caster);
  }

  /** Breaks off every channel that would land on the dreamer, who falls or leaves. */
  private breakChannelsOn(recipient: PlayerSlot): void {
    for (const caster of this.players.values()) {
      if (caster.channel?.recipientId === recipient.character.id) this.breakChannel(caster);
    }
  }

  /**
   * Lands every channel whose time is up on its recipient, who stands in the caster's view. Its
   * deed is done after everyone who sees the caster is shown it landed.
   */
  private runChannels(): void {
    const now = this.now();
    for (const caster of this.players.values()) {
      const channel = caster.channel;
      if (channel === undefined || now < channel.endsAt) continue;
      const recipient = this.abilityBody(caster, channel.recipientId);
      if (recipient === undefined || recipient.fallen) {
        this.breakChannel(caster);
        continue;
      }
      this.broadcastChannel(caster, 'done');
      caster.channel = undefined;
      this.broadcastRaisesHeldBy(caster);
      this.deed(caster, channel.abilityId, channel.rank, [recipient]);
    }
  }

  /**
   * Lands each bolt that has arrived on its nightmare through `harmNightmare`. One whose nightmare was
   * driven off, is gone, or walks home evading, or whose caster has left the space, lands nothing. A
   * caster who fell meanwhile still lands theirs, since it was already flying, and the nightmare
   * forgets them at its next step as it forgets every fallen dreamer.
   */
  private runBolts(): void {
    const now = this.now();
    const arrived = this.bolts.filter((bolt) => bolt.landsAt <= now);
    this.bolts = this.bolts.filter((bolt) => bolt.landsAt > now);
    for (const { caster, monster, damage } of arrived) {
      const lands =
        this.players.get(caster.character.id) === caster &&
        this.monsters.get(monster.id) === monster &&
        monster.lyingUntil === undefined &&
        !evadesAll(monster);
      if (!lands) continue;
      this.boltLands(caster, monster, damage);
      this.giveSpirit(caster, COMBAT.spiritPerGatheredDreamsRank * rankOf(caster, 'gathered-dreams'));
    }
  }

  /**
   * A Dream-Bolt landing on its nightmare. Under its caster's Creeping Dark, a Nightweaver's bolt harms more by
   * `PATHS.nightfallHarm` (Nightfall). The bolt also starts that Dark over (Long Night), holds it longer by the
   * caster's set (`boltDarkSeconds`), and slows the nightmare to its stroll speed (Cold Grasp). It harms for
   * half the nearest other nightmare under the caster's Dark that does not evade it (Split Bolt). A hit gives
   * Shared Secret's Spirit as a blow does.
   */
  private boltLands(caster: PlayerSlot, monster: MonsterRuntime, damage: number): void {
    const casterId = caster.character.id;
    const { spec, talents } = buildOf(caster);
    const dark = darkOf(monster, casterId);
    const bound = monster.effects.some((held) => held.effectId === 'bound');
    const crit = randomUnit(this.critRandom) < this.critChanceOf(caster, 'harm', bound ? COMBAT.critPerNoEscapeRank * takenRank(talents, 'no-escape') : 0);
    this.sharedSecret(caster, monster);
    this.harmNightmare(monster, damage * (dark !== undefined && spec === 'mystic-shadow' ? PATHS.nightfallHarm : 1), caster, { crit });
    const shade = this.summons.get(summonEntityId(casterId));
    if (shade?.foeId === monster.id && takenRank(talents, 'one-mind') >= 1) shade.strikeReadyAt = Math.min(shade.strikeReadyAt, this.now());
    if (dark === undefined) return;
    const now = this.now();
    const bonuses = this.setBonusesFor(caster);
    const longNight = takenRank(talents, 'long-night') >= 1;
    if ((longNight || bonuses.boltDarkSeconds > 0) && monster.lyingUntil === undefined) {
      if (longNight) dark.endsAt = now + effectSecondsFor(dark.effectId, dark.rank, bonuses) * 1000;
      dark.endsAt += bonuses.boltDarkSeconds * 1000;
      this.sendEffects(monster);
    }
    if (takenRank(talents, 'cold-grasp') >= 1 && monster.lyingUntil === undefined) this.applyEffect(monster, 'cold-grasp', 1, caster);
    if (takenRank(talents, 'split-bolt') === 0) return;
    const second = [...this.monsters.values()]
      .filter((other) => other !== monster && other.lyingUntil === undefined && darkOf(other, casterId) !== undefined && !this.evades(other, caster))
      .sort((a, b) => distance(a.position, monster.position) - distance(b.position, monster.position))[0];
    if (second !== undefined) this.harmNightmare(second, damage * PATHS.splitBoltShare, caster, { crit });
  }

  /**
   * An entity as an ability's rules see it, its kind being what it is to slot 1 too; `undefined`
   * for none, or for one the viewer does not see.
   */
  private abilityBody(viewer: PlayerSlot, entityId: string | undefined): (AbilityBody & { id: string }) | undefined {
    if (entityId === undefined || !this.seesEntity(viewer, entityId)) return undefined;
    const player = this.players.get(entityId);
    if (player !== undefined) {
      return { id: entityId, ...player.character.position, radius: SOMNIO_CONSTANTS.playerRadius, kind: 'dreamer', fallen: isFallen(player) };
    }
    const monster = this.monsters.get(entityId);
    if (monster !== undefined) {
      return {
        id: entityId,
        ...monster.position,
        radius: monster.kind.radius,
        kind: monster.lyingUntil === undefined ? 'nightmare' : undefined,
        fallen: false,
      };
    }
    // To slot 1 and the abilities a summon is what an NPC is: nothing they mend, raise, or harm.
    const summon = this.summons.get(entityId);
    if (summon !== undefined) return { id: entityId, ...summon.position, radius: SOMNIO_CONSTANTS.playerRadius, kind: undefined, fallen: false };
    return { id: entityId, ...this.npcs.get(entityId)!.position, radius: SOMNIO_CONSTANTS.npcRadius, kind: undefined, fallen: false };
  }

  /** The bodies an area ability of the dreamer's, at the reach their talents give it (`abilityAt`), lands on round them, of those they see. */
  private bodiesRound(caster: PlayerSlot, ability: Ability): (AbilityBody & { id: string })[] {
    const bodies = [...this.players.keys(), ...this.monsters.keys()].flatMap((id) => this.abilityBody(caster, id) ?? []);
    return areaRecipients(ability, caster.character.position, bodies);
  }

  /**
   * What the ability does to the bodies it lands on. A strike swings at each nightmare among them a
   * swing meets, for its share of the caster's swing's `strike`. A mending blow then mends the most hurt near the
   * caster by what it landed, shown as a `mend` once that gave Health. Harm flies at each nightmare among them as a
   * bolt and lands as it arrives, unless `evaded`. An effect goes on each of them, and on a nightmare
   * it also puts the caster on its table, so it turns on them unless it holds more against another.
   * A nightmare that evades the use, or everything (`evadesAll`), takes no effect and no threat.
   * A steadying gives each standing dreamer back some Balance and puts its effect on them, and a
   * heal gives each one health. An effect or a steadying on a dreamer, as a heal does, counts the
   * caster among those who fought each nightmare that dreamer fought (`joinFightsOf`). A calm cuts
   * the caster's threat on every table and puts its effect on them. A leap does nothing here: the
   * caster's client moves them, and each move is judged as every move is, its progress toward the
   * target exempt from the allowance. The caster's set is read as the deed is done, so a bolt
   * carries the harm it was loosed with.
   */
  private deed(caster: PlayerSlot, abilityId: AbilityId, rank: number, bodies: readonly (AbilityBody & { id: string })[], evaded = false): void {
    const does = ability(abilityId).does;
    const bonuses = this.setBonusesFor(caster);
    switch (does.kind) {
      case 'strike': {
        const { position, facing } = caster.character;
        const share = scaled(does.damageShare, rank) * (abilityId === 'cleave' ? bonuses.cleaveShare : 1);
        const damage = swingFor(countingEquipped(caster).mainHand, this.statsFor(caster))!.strike * share;
        const offHand = rankOf(caster, 'whirling-cleave') >= 1 ? this.secondBlade(caster) : undefined;
        for (const body of bodies) {
          const monster = this.monsters.get(body.id);
          if (monster === undefined || !swingMeets(position, facing, body)) continue;
          this.blow(caster, monster, damage);
          // Whirling Cleave: the off hand's weapon strikes each nightmare the Cleave met, after the main hand.
          if (offHand !== undefined && monster.lyingUntil === undefined) this.blow(caster, monster, offHand.strike * share, 'offHand');
        }
        return;
      }
      case 'mendingBlow': {
        const { position, facing } = caster.character;
        const damage = swingFor(countingEquipped(caster).mainHand, this.statsFor(caster))!.strike * does.damageShare;
        const struck =
          rankOf(caster, 'shining-arc') >= 1 ? this.bodiesRound(caster, ability('cleave')).filter((body) => swingMeets(position, facing, body)) : bodies;
        let landed = 0;
        let crit = false;
        for (const body of struck) {
          const monster = this.monsters.get(body.id);
          const hit = monster === undefined ? undefined : this.blow(caster, monster, damage, undefined, bonuses.moonstrikeLands);
          landed += hit?.landed ?? 0;
          crit ||= hit?.crit === true;
        }
        if (landed === 0) return;
        const talents = buildOf(caster).talents;
        const silverSkin = takenRank(talents, 'silver-skin') >= 1 ? PATHS.silverSkinShield : undefined;
        const mended = this.mostHurt(position, does.meters, 1)[0] ?? caster;
        // Moonflare: a critical Moonstrike makes its mend a critical heal too.
        this.heal(caster.character.id, mended, landed, { pastFull: silverSkin, crit: crit && takenRank(talents, 'moonflare') >= 1, shown: 'mend' });
        if (bonuses.moonstrikeRenewSeconds > 0) this.renew(caster, mended, bonuses.moonstrikeRenewSeconds);
        if (bonuses.moonstrikeAround > 0) {
          for (const slot of this.dreamersWithin(position, MOONSTRIKE_AROUND_METERS)) {
            if (slot !== mended) this.heal(caster.character.id, slot, landed * bonuses.moonstrikeAround);
          }
        }
        return;
      }
      case 'sharedHeal': {
        const target = this.players.get(bodies[0]!.id)!;
        const talents = buildOf(caster).talents;
        const fullMoon = takenRank(talents, 'full-moon') >= 1;
        const others = fullMoon ? this.players.size : does.others + bonuses.sharedLightMore;
        const mended = [target, ...this.mostHurt(target.character.position, fullMoon ? PATHS.fullMoonMeters : does.meters, others, target)];
        const low = mended.filter(({ character: { energy } }) => energy.healthCurrent < energy.healthMax / 2).length;
        // The recipient is shown it by the `ability` frame.
        for (const slot of mended)
          this.heal(caster.character.id, slot, does.amount, { crit: this.healCrits(caster), shown: slot === target ? 'landed' : 'mend' });
        this.giveSpirit(caster, low * bonuses.sharedLightSpirit);
        this.afterglow(caster, mended);
        if (bonuses.sharedLightRenews) this.renew(caster, target);
        if (takenRank(talents, 'pool-of-light') >= 1) {
          const now = this.now();
          const pool: PoolOfLight = {
            id: `pool-${this.nextPoolNumber}`,
            casterId: caster.character.id,
            center: { ...target.character.position },
            sector: target.sector,
            endsAt: now + PATHS.poolOfLight.seconds * 1000,
            nextAt: now + 1000,
          };
          this.nextPoolNumber += 1;
          this.pools.push(pool);
          this.broadcast(poolOfLightMessage(pool, PATHS.poolOfLight.seconds), pool.sector);
        }
        return;
      }
      case 'harm': {
        const damage = scaled(does.damage, rank) * (abilityId === 'dream-bolt' ? bonuses.boltHarm : 1) * darkHarm(caster.character.progression.level);
        const now = this.now();
        for (const body of bodies) {
          const monster = this.monsters.get(body.id);
          const landsAt = now + boltFlightSeconds(distance(caster.character.position, body)) * 1000;
          if (monster !== undefined && !evaded) this.bolts.push({ caster, monster, damage, landsAt });
        }
        return;
      }
      case 'effect':
        for (const body of bodies) {
          const monster = this.monsters.get(body.id);
          const dreamer = this.players.get(body.id);
          if (monster !== undefined) {
            if (evaded || evadesAll(monster)) continue;
            addThreat(monster, caster, 0);
            this.joinBossFight(monster, caster);
          }
          if (dreamer !== undefined) this.joinFightsOf(caster, dreamer);
          this.applyEffect(dreamer ?? monster!, does.effectId, rank, caster);
          if (dreamer === caster && abilityId === 'ward') this.sharedWard(caster, rank);
          if (monster !== undefined && abilityId === 'bind' && bonuses.bindWeakens && !this.holdsUntilPast(monster, 'weakened', rank, caster)) {
            this.applyEffect(monster, 'weakened', rank, caster);
          }
          if (monster !== undefined && abilityId === 'weaken') this.suddenNight(caster, monster);
          if (monster !== undefined && abilityId === 'challenge') this.giveBalance(caster, bonuses.challengeBalance);
          if (dreamer !== undefined && abilityId === 'shield-wall' && rankOf(caster, 'rousing-wall') >= 1) this.giveBalance(dreamer, PATHS.rousingWallBalance);
        }
        if (abilityId === 'challenge' && bonuses.challengeWallSeconds > 0) {
          for (const body of this.bodiesRound(caster, abilityAt('shield-wall', buildOf(caster).talents))) {
            const dreamer = this.players.get(body.id);
            if (dreamer !== undefined) this.applyEffect(dreamer, 'shield-walled', 1, caster, { seconds: bonuses.challengeWallSeconds });
          }
        }
        return;
      case 'leap':
        return;
      case 'callShade':
        this.callShade(caster);
        return;
      case 'recallShade':
        this.recallShade(caster);
        return;
      case 'steady': {
        const amount = wholeAmount(scaled(does.balance, rank));
        for (const body of bodies) {
          const dreamer = this.players.get(body.id);
          if (dreamer === undefined) continue;
          this.joinFightsOf(caster, dreamer);
          this.giveBalance(dreamer, amount);
          this.applyEffect(dreamer, does.effectId, rank, caster);
        }
        return;
      }
      case 'heal': {
        const amount = scaled(does.amount, rank) * (abilityId === 'radiance' ? bonuses.radianceHeal : 1);
        const mended = bodies.flatMap((body) => this.players.get(body.id) ?? []);
        for (const dreamer of mended) {
          this.heal(caster.character.id, dreamer, amount * (abilityId === 'deep-mend' ? this.mercyShare(caster, dreamer) : 1), {
            crit: this.healCrits(caster),
          });
          if (abilityId === 'radiance' && bonuses.radianceRenewSeconds > 0) this.renew(caster, dreamer, bonuses.radianceRenewSeconds);
        }
        if (abilityId === 'deep-mend') this.afterglow(caster, mended);
        return;
      }
      case 'calm': {
        const id = caster.character.id;
        for (const monster of this.monsters.values()) {
          const held = monster.threat.get(id);
          if (held !== undefined) monster.threat.set(id, held * does.threatKept);
        }
        this.applyEffect(caster, does.effectId, rank, caster);
        return;
      }
    }
  }

  /**
   * A Renewal of the Healer's on the dreamer, at the Healer's Renewal rank or the first, for its own
   * seconds or `seconds`, as a set's step or Afterglow starts one. A dreamer who has fallen meanwhile,
   * or holds one that lasts longer, is given none.
   */
  private renew(caster: PlayerSlot, dreamer: PlayerSlot, seconds?: number): void {
    const rank = Math.max(1, rankOf(caster, 'renewal'));
    if (isFallen(dreamer) || this.holdsUntilPast(dreamer, 'renewing', rank, caster, seconds)) return;
    this.applyEffect(dreamer, 'renewing', rank, caster, seconds === undefined ? {} : { seconds });
  }

  /** Afterglow: a Moonmender's Shared Light and Deep Mend leave a short Renewal on each dreamer they mended, at their Renewal's rank. */
  private afterglow(caster: PlayerSlot, mended: readonly PlayerSlot[]): void {
    const rank = rankOf(caster, 'afterglow');
    if (rank === 0) return;
    const seconds = scaled(PATHS.afterglowSeconds, rank);
    for (const dreamer of mended) this.renew(caster, dreamer, seconds);
  }

  /** Sudden Night: a Weaken brings down at once all the harm the caster's Creeping Dark on the nightmare has left, and ends it. */
  private suddenNight(caster: PlayerSlot, monster: MonsterRuntime): void {
    const dark = darkOf(monster, caster.character.id);
    if (dark === undefined || rankOf(caster, 'sudden-night') === 0) return;
    const harm = dark.harm!;
    const ticksLeft = harm.nextAt <= dark.endsAt ? Math.floor((dark.endsAt - harm.nextAt) / 1000) + 1 : 0;
    const left = Math.floor(harm.owed + harm.perSecond * ticksLeft);
    this.endEffects(monster, (held) => held === dark);
    if (left >= 1) this.harmNightmare(monster, left, caster, { threat: darkThreatShare(caster) });
  }

  /**
   * Puts the effect on its holder for its seconds at the rank given, or starts those seconds over on a
   * holder who has it. A shield is as strong as its source's stats and set make their wards, more by
   * their set while their Shade stands (`shadeStandsWard`), and their set may hold the effect longer
   * (`longerSeconds`). Both are read now, so a piece taken off later changes neither. `override` sets
   * the seconds, the shield, or a heal's health a second in their place, as Afterglow's short Renewal,
   * Overflow's shield, and a set's lingering mend do. A harm over time runs on its own for each source,
   * so two casters' never take each other's place, and it grows with its source's level (`darkHarm`). A
   * Flurry put on starts its first swings over and gives its dreamer Balance by their set
   * (`flurryBalance`).
   */
  private applyEffect(
    holder: Holder,
    effectId: EffectId,
    rank: number,
    source: PlayerSlot,
    override: { seconds?: number; shield?: number; healthPerSecond?: number } = {},
  ): void {
    const now = this.now();
    const bonuses = this.setBonusesFor(source);
    const sourceId = source.character.id;
    const shadeStands = this.summons.has(summonEntityId(sourceId));
    const shield = override.shield ?? effectAbsorb(effectId, rank) * wardShare(this.statsFor(source), bonuses) * (shadeStands ? bonuses.shadeStandsWard : 1);
    const seconds = override.seconds ?? effectSecondsFor(effectId, rank, bonuses);
    const heal = override.healthPerSecond === undefined ? undefined : { seconds: 1, owed: 0, perSecond: override.healthPerSecond };
    const held = heldEffect(effectId, now + seconds * 1000, sourceId, rank, now, { shield, ...(heal === undefined ? {} : { heal }) });
    if (effectId === 'flurrying' && 'flurryHands' in holder) {
      holder.flurryHands.clear();
      this.giveBalance(holder, bonuses.flurryBalance);
    }
    if (held.harm !== undefined) held.harm.perSecond *= darkHarm(source.character.progression.level);
    const replaced = (other: HeldEffect): boolean => other.effectId === effectId && (held.harm === undefined || other.sourceId === sourceId);
    holder.effects = [...holder.effects.filter((other) => !replaced(other)), held];
    this.sendEffects(holder);
  }

  /**
   * Whether the holder already holds the effect past when one the source put on now at the rank
   * given would end, its set's extra seconds included, or after `seconds` where given. An extra
   * effect of a set or a talent asks first, so it never cuts a longer one short.
   */
  private holdsUntilPast(holder: Holder, effectId: EffectId, rank: number, source: PlayerSlot, seconds?: number): boolean {
    const endsAt = this.now() + (seconds ?? effectSecondsFor(effectId, rank, this.setBonusesFor(source))) * 1000;
    return holder.effects.some((held) => held.effectId === effectId && held.endsAt > endsAt);
  }

  /** Drops the holder's effects that `ends` picks, telling whoever is shown them when any went. */
  private endEffects(holder: Holder, ends: (held: HeldEffect) => boolean): void {
    const kept = holder.effects.filter((held) => !ends(held));
    if (kept.length === holder.effects.length) return;
    holder.effects = kept;
    this.sendEffects(holder);
  }

  /** Ends the harms over time the dreamer has on nightmares. */
  private endHarmsOf(casterId: string): void {
    for (const monster of this.monsters.values()) this.endEffects(monster, (held) => held.harm !== undefined && held.sourceId === casterId);
  }

  /**
   * Gives each heal over time's holder among `holders` the seconds of health due by now, its last at
   * its end, then ends every effect of theirs whose time is up.
   */
  private settleEffects(holders: readonly Holder[]): void {
    const now = this.now();
    for (const holder of holders) {
      if (isSummon(holder)) continue;
      if (!('character' in holder)) {
        this.settleHarm(holder, now);
        continue;
      }
      for (const held of holder.effects) {
        const heal = held.heal;
        if (heal === undefined) continue;
        while (heal.nextAt <= Math.min(now, held.endsAt)) {
          heal.nextAt += 1000;
          heal.owed += heal.perSecond;
          const whole = Math.floor(heal.owed);
          heal.owed -= whole;
          const healer = this.players.get(held.sourceId);
          this.heal(held.sourceId, holder, whole * (healer === undefined ? 1 : this.mercyShare(healer, holder)), { crit: this.healCrits(healer) });
        }
      }
    }
    for (const holder of holders) {
      if ('character' in holder) this.wallEnds(holder, now);
      else if (!isSummon(holder)) this.bindEnds(holder, now);
      const flurryEnds = 'character' in holder && holder.effects.some((held) => held.effectId === 'flurrying' && held.endsAt <= now);
      this.endEffects(holder, (held) => held.endsAt <= now);
      // Borrowed Time: the Flurry's free swings are paid for as it ends, with no Balance coming back for a while.
      if ('character' in holder && flurryEnds && rankOf(holder, 'borrowed-time') >= 1) this.applyEffect(holder, 'borrowed-time', 1, holder);
    }
  }

  /** As a Shield Wall on the dreamer runs out, they get Spirit back by its Shieldbearer's set (`wallEndSpirit`). */
  private wallEnds(holder: PlayerSlot, now: number): void {
    for (const held of holder.effects) {
      const shieldbearer = held.effectId === 'shield-walled' && held.endsAt <= now ? this.players.get(held.sourceId) : undefined;
      if (shieldbearer !== undefined) this.giveSpirit(holder, this.setBonusesFor(shieldbearer).wallEndSpirit);
    }
  }

  /** As a Bind on a standing nightmare runs out, its Mystic gets its Spirit back by their set (`bindRefund`). */
  private bindEnds(monster: MonsterRuntime, now: number): void {
    if (monster.lyingUntil !== undefined) return;
    for (const held of monster.effects) {
      const mystic = held.effectId === 'bound' && held.endsAt <= now ? this.players.get(held.sourceId) : undefined;
      if (mystic === undefined) continue;
      const bonuses = this.setBonusesFor(mystic);
      if (bonuses.bindRefund) this.giveSpirit(mystic, abilityCost('bind', bonuses));
    }
  }

  /**
   * Does a nightmare the harm due by now of each harm over time it holds, a whole amount each second
   * through `harmNightmare` with its caster as the source, the fraction carried to the next. Its
   * caster's Unseen Hand lowers the threat it raises, and their Gift of the Dark gives them Spirit
   * for its seconds. A nightmare driven off meanwhile takes no more.
   */
  private settleHarm(monster: MonsterRuntime, now: number): void {
    for (const held of [...monster.effects]) {
      const harm = held.harm;
      const caster = this.players.get(held.sourceId);
      if (harm === undefined || caster === undefined) continue;
      const threat = darkThreatShare(caster);
      const gift = rankOf(caster, 'gift-of-the-dark');
      while (harm.nextAt <= Math.min(now, held.endsAt) && monster.lyingUntil === undefined) {
        harm.nextAt += 1000;
        harm.owed += harm.perSecond;
        harm.ticks += 1;
        const whole = Math.floor(harm.owed);
        harm.owed -= whole;
        if (whole > 0) this.harmNightmare(monster, whole, caster, { threat, crit: randomUnit(this.critRandom) < this.critChanceOf(caster, 'harm') });
        if (gift > 0 && harm.ticks % scaled(PATHS.giftOfTheDarkSeconds, gift) === 0) this.giveSpirit(caster, 1);
      }
    }
  }

  /**
   * Puts each elite's renewing trait back on it whole, `renewSeconds` after the step that finds its
   * effect gone, as a spent shield grows back.
   */
  private renewTraits(): void {
    const now = this.now();
    for (const monster of this.monsters.values()) {
      const { trait } = monster;
      if (monster.lyingUntil !== undefined || trait === undefined) continue;
      const { effectId, renewSeconds } = eliteTrait(trait);
      if (renewSeconds === undefined || monster.effects.some((held) => held.effectId === effectId)) continue;
      if (monster.traitRenewsAt === undefined) {
        monster.traitRenewsAt = now + renewSeconds * 1000;
      } else if (now >= monster.traitRenewsAt) {
        monster.traitRenewsAt = undefined;
        monster.effects = [...monster.effects, traitEffect(trait, monster.id, now)];
        this.sendEffects(monster);
      }
    }
  }

  /** The effects the holder holds now, as everyone who sees it is shown them: one held from several sources once, with the longest time left. */
  private effectsMessage(holder: Holder): EffectsMessage {
    const now = this.now();
    const longest = new Map<EffectId, number>();
    for (const { effectId, endsAt } of holder.effects) longest.set(effectId, Math.max(endsAt, longest.get(effectId) ?? -Infinity));
    return {
      entityId: idOf(holder),
      effects: [...longest].map(([effectId, endsAt]) => ({ effectId, ...(Number.isFinite(endsAt) ? { seconds: secondsLeft(endsAt, now) } : {}) })),
    };
  }

  /** Tells the holder and everyone who sees its sector every effect it holds now. */
  private sendEffects(holder: Holder): void {
    const holderId = idOf(holder);
    const frame = encodeOrWarn({ tag: 'effects', payload: this.effectsMessage(holder) }, this.logger);
    if (frame === undefined) return;
    for (const [id, viewer] of this.players) {
      if (id === holderId || this.sees(viewer, holder.sector)) viewer.outbox.send(frame);
    }
  }

  /** The `effects` frame a dreamer coming into view of the entity is sent after its `entity`, or none for one that holds none or is an NPC. */
  private effectsReplay(entityId: string): SomnioMessage | undefined {
    const holder = this.holder(entityId);
    return holder === undefined || holder.effects.length === 0 ? undefined : { tag: 'effects', payload: this.effectsMessage(holder) };
  }

  /**
   * Sends the dreamer the effects of the target they just chose. An NPC holds none. A dreamer who
   * targets themselves is sent nothing here, since their own effects reach them as the holder.
   */
  private sendTargetEffects(slot: PlayerSlot): void {
    const target = slot.target;
    if (target === undefined || target === slot.character.id) return;
    const holder = this.holder(target);
    const payload = holder === undefined ? { entityId: target, effects: [] } : this.effectsMessage(holder);
    slot.outbox.sendEncoded({ tag: 'effects', payload }, this.logger);
  }

  /** Takes `seconds` off the dreamer's running cooldown of the ability, never past now, as a set readies it sooner. The caller tells them (`cooldowns`). */
  private readySooner(slot: PlayerSlot, abilityId: AbilityId, seconds: number): void {
    const now = this.now();
    const at = slot.readyAt[abilityId];
    if (at === undefined || at <= now) return;
    slot.readyAt = { ...slot.readyAt, [abilityId]: Math.max(now, at - seconds * 1000) };
  }

  /** The seconds left on the dreamer's global cooldown, on each of their abilities' own still running, on each forced move's, and on following's. */
  private cooldownsLeft(slot: PlayerSlot): Pick<PlayerTransient, 'globalSeconds' | 'cooldowns'> & Pick<CooldownsMessage, 'moves'> {
    const now = this.now();
    const running = (Object.keys(slot.readyAt) as AbilityId[]).filter((abilityId) => slot.readyAt[abilityId]! > now);
    const swapSeconds = secondsLeft(slot.swapReadyAt, now);
    const pushSeconds = secondsLeft(slot.pushReadyAt, now);
    const followSeconds = secondsLeft(slot.followReadyAt, now);
    const moves = {
      ...(swapSeconds > 0 ? { swapSeconds } : {}),
      ...(pushSeconds > 0 ? { pushSeconds } : {}),
      ...(followSeconds > 0 ? { followSeconds } : {}),
    };
    return {
      globalSeconds: secondsLeft(slot.globalReadyAt, now),
      cooldowns: running.map((abilityId) => ({ abilityId, seconds: secondsLeft(slot.readyAt[abilityId]!, now) })),
      ...(Object.keys(moves).length > 0 ? { moves } : {}),
    };
  }

  private inSpeakingDistance(npc: NPCRuntime, player: PlayerSlot): boolean {
    return withinSpeakingDistance(player.character.position, npc.position);
  }

  /**
   * Prepares the ground every spawn's nightmares, and a boss's summons, may find their way over, so that no
   * step takes the time for it. Without it each stretch is prepared as it is first needed. The widest go
   * first, since a narrower body can take every way a wider one can.
   *
   * The ground reaches as far as one chase takes a nightmare: after a neighbor to the end of that one's leash,
   * and to the end of its own in a fight begun there. It looks for its way back round all the ground between.
   * Dreamers who stand round one as it turns home can draw it further, from fight to fight, and the stretches
   * out there are prepared as they are first needed.
   */
  prepareWays(): void {
    const hatched = ({ kind, hatches }: MonsterSpawn): MonsterKind => monsterKind(hatches?.kind ?? kind);
    const furthestLed = NIGHTMARE_AWARENESS.radiusMeters + Math.max(0, ...this.spawnTimers.map(({ definition }) => hatched(definition).leashMeters));
    const grounds = this.spawnTimers.flatMap(({ sector, definition }) => {
      const rect = spawnArea(sector, definition);
      const moves = bossMoves(definition.kind);
      if (moves !== undefined) return [definition.kind, ...bossSummons(moves)].map((id) => ({ kind: monsterKind(id), within: { rect, reach: 0 } }));
      const kind = hatched(definition);
      return [{ kind, within: { rect, reach: furthestLed + 2 * kind.leashMeters + BEYOND_LEASH_METERS } }];
    });
    grounds.sort((one, other) => other.kind.radius - one.kind.radius);
    for (const { kind, within } of grounds) this.ways.prepare(kind, within);
  }

  step(elapsedSeconds: number): void {
    this.reachBoardDay(boardDay(this.wallNow()));
    this.runNPCs();
    this.runMonsterSpawns();
    this.settleEffects([...this.players.values(), ...this.monsters.values(), ...this.summons.values()]);
    this.renewTraits();
    this.runPlayers(elapsedSeconds);
    this.runSummons(elapsedSeconds);
    this.runMonsters(elapsedSeconds);
    this.runLeads();
    this.expireLoot();
    this.expireOffers();
    this.dropUnseenTargets();
    for (const slot of this.players.values()) {
      this.sendSeenGround(slot);
      this.sendVitals(slot);
      this.sendNearbyVitals(slot);
      this.sendThreat(slot);
    }
    this.sendHunters();
  }

  /**
   * Batched `moves` frames per player for everything that moved in their view since the last flush,
   * as many as the per-frame cap needs, and one `sensed` to each who senses the fallen where a fallen
   * dreamer was moved since, however often a drag pulled them.
   */
  flushMoves(): void {
    if (this.fallenMoved) {
      this.fallenMoved = false;
      this.fallenChanged();
    }
    if (this.moved.size === 0) return;
    const perFrame = SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame;
    for (const [id, viewer] of this.players) {
      const moves = [...this.moved.values()].filter((entry) => entry.move.id !== id && this.sees(viewer, entry.sector)).map((entry) => entry.move);
      for (let start = 0; start < moves.length; start += perFrame) {
        viewer.outbox.sendEncoded({ tag: 'moves', payload: { moves: moves.slice(start, start + perFrame) } }, this.logger);
      }
    }
    this.moved.clear();
  }

  /**
   * Each spawn below its `maxAlive` whose respawn is due brings one monster, a night spawn only while
   * the sun is down. While it is up, a night spawn's monsters crumble (`crumbleByDay`).
   */
  private runMonsterSpawns(): void {
    const now = this.now();
    const night = !sunIsUp(hourOfDay(this.worldSeconds()));
    if (!night) this.crumbleByDay();
    for (const timer of this.spawnTimers) {
      if (timer.definition.hours === 'night' && !night) continue;
      if (timer.alive >= timer.definition.maxAlive || now < timer.spawnAt) continue;
      // The deadline moves only once a monster materializes; a fully blocked area keeps the
      // timer due and retries next step rather than dropping a monster onto geometry.
      if (!this.spawnMonster(timer)) continue;
      timer.alive += 1;
      timer.spawnAt = now + spawnRespawnSeconds(timer.definition) * 1000;
    }
  }

  /**
   * Every monster of a night spawn that stands and fights no one crumbles, as the sun is up: it is
   * gone at once, paying no one and dropping nothing, and frees its spawn's slot. One in a fight, or
   * following its pack into one, crumbles once that ends. One driven off lies as it was, since its
   * fall freed its slot.
   */
  private crumbleByDay(): void {
    for (const monster of this.monsters.values()) {
      if (monster.timer?.definition.hours !== 'night' || monster.lyingUntil !== undefined) continue;
      if (monster.phase.at === 'fight' || (monster.phase.at === 'follow' && this.leadsToFight(monster))) continue;
      this.freeSpawnSlot(monster);
      this.removeMonster(monster, { crumbled: true });
    }
  }

  /**
   * A nightmare of the spawn's kind: a boss of a boss's kind, else the named elite the spawn keeps, else an
   * elite by the spawn's chance. A roamer stands on the first free point of its route. A rotation boss rests at
   * its chamber's center, or on its beach's spot, while that is free. Any other, and a rotation boss whose
   * place is taken, stands at a free point of its area, clear of where a rock is still to stand again.
   */
  private spawnMonster(timer: MonsterSpawnTimer): boolean {
    const kind = monsterKind(timer.definition.kind);
    const { sector, definition } = timer;
    const area = spawnArea(sector, definition);
    const points = spawnRoute(sector, definition);
    const moves = bossMoves(definition.kind);
    let position: Point | undefined;
    let route: MonsterRuntime['route'];
    if (points === undefined) {
      const place = timer.beach?.spot ?? rectCenter(area);
      const inPlace =
        rotationMoves(definition.kind) !== undefined && isClear(this.collisionFor(kind), place, kind.radius) && !this.overlapsEntity(place, kind.radius);
      // A fallen rock stands again only once every body is clear of it, and a boss at rest never moves off,
      // so it is kept from spawning on one.
      const downed = this.changedRocks(sector.name).map(({ at }) => at);
      position = inPlace ? place : this.randomFreePoint(area, kind, this.random, { clearOf: downed });
    } else {
      const start = points.findIndex((point) => isClear(this.collisionFor(kind), point, kind.radius) && !this.overlapsEntity(point, kind.radius));
      if (start === -1) return false;
      position = points[start]!;
      route = { points, next: (start + 1) % points.length };
    }
    if (position === undefined) return false;
    const monster = this.addMonster(definition.kind, position, area, {
      timer,
      summoner: undefined,
      trait: moves === undefined ? this.traitFor(definition) : undefined,
      moves,
      route,
    });
    this.broadcast({ tag: 'entity', payload: this.monsterEntity(monster) }, monster.sector);
    return true;
  }

  /** The trait of the next nightmare the spawn brings: its named elite's own, else one rolled by its chance, or none. */
  private traitFor({ named, eliteChance }: MonsterSpawn): EliteTraitId | undefined {
    if (named !== undefined) return namedElite(named).trait;
    return randomUnit(this.eliteRandom) < eliteChance ? ELITE_TRAIT_IDS[Math.floor(randomUnit(this.eliteRandom) * ELITE_TRAIT_IDS.length)] : undefined;
  }

  /** A nightmare of the kind standing at rest at `position` from now, at home in `area`, as a spawn or a boss brings it. Its arrival is for the caller to show. */
  private addMonster(
    kindId: MonsterKindId,
    position: Point,
    area: Rect,
    origin: Pick<MonsterRuntime, 'timer' | 'summoner' | 'trait' | 'route'> & { moves: BossMoves | undefined },
  ): MonsterRuntime {
    const id = `monster:${this.nextMonsterNumber}`;
    this.nextMonsterNumber += 1;
    const now = this.now();
    const kind = monsterKind(kindId);
    const boss: Boss | undefined =
      origin.moves === undefined
        ? undefined
        : { moves: origin.moves, dreamers: new Map(), givesUpAt: undefined, casts: [], readyAt: [], callReadyAt: 0, rotation: undefined };
    const health = nightmareHealth(kind, nightmareRankOf({ boss, trait: origin.trait }));
    const monster: MonsterRuntime = {
      id,
      kindId,
      kind,
      trait: origin.trait,
      traitRenewsAt: undefined,
      sector: sectorAt(this.space, position)!.name,
      position,
      facing: headingFromCardinal('south'),
      health,
      healthMax: health,
      condition: 'hale',
      strikeReadyAt: 0,
      timer: origin.timer,
      summoner: origin.summoner,
      call: undefined,
      boss,
      lyingUntil: undefined,
      area,
      phase: { at: 'rest' },
      gait: 'walk',
      hatchesAt: undefined,
      outAt: 0,
      wanderAt: this.nextWanderAt(),
      route: origin.route,
      home: origin.route === undefined ? position : origin.route.points[origin.route.next]!,
      steerSide: 1,
      course: undefined,
      cutOff: new Map(),
      cutOffSince: undefined,
      homeBest: 0,
      homeBestAt: now,
      homeNearedAt: now,
      effects: origin.trait === undefined ? [] : [traitEffect(origin.trait, id, now)],
      threat: new Map(),
      aimedAt: undefined,
      fought: new Set(),
      answerDue: new Set(),
      firsts: new Set(),
    };
    this.monsters.set(id, monster);
    return monster;
  }

  /** The static world as a kind meets it: one that swims crosses water too deep to wade. */
  private collisionFor(kind: MonsterKind): SpaceCollision {
    return kind.swims === true ? this.swimmersCollision : this.collision;
  }

  /**
   * Centimeter-grid sampling inside an area of the space, validated against the world and live entities but
   * `except`, and as far from each point of `clearOf` as a rock needs to stand again, up to the retry cap.
   * Rounding can carry a size with a fraction of a centimeter past itself, so the offset is held to the size,
   * which keeps the point inside the area.
   */
  private randomFreePoint(
    area: Rect,
    kind: MonsterKind,
    random: RandomSource,
    { except, clearOf = [] }: { except?: MonsterRuntime; clearOf?: readonly Point[] } = {},
  ): Point | undefined {
    const { radius } = kind;
    const collision = this.collisionFor(kind);
    for (let attempt = 0; attempt < PLACEMENT_ATTEMPTS; attempt += 1) {
      const candidate = {
        x: area.x + Math.min(area.width, randomInRange(random, 0, Math.round(area.width * 100)) / 100),
        z: area.z + Math.min(area.depth, randomInRange(random, 0, Math.round(area.depth * 100)) / 100),
      };
      if (clearOf.some((point) => distance(candidate, point) <= ROCK_CLEAR_METERS)) continue;
      if (isClear(collision, candidate, radius) && !this.overlapsEntity(candidate, radius, except)) return candidate;
    }
    return undefined;
  }

  /** When a nightmare settling now may next pick a point to wander to. */
  private nextWanderAt(): number {
    const { min, max } = NIGHTMARE_WANDER.everySeconds;
    return this.now() + randomInRange(this.wanderRandom, min, max) * 1000;
  }

  private runNPCs(): void {
    for (const npc of this.npcs.values()) {
      const action = this.resolveDialogAction(npc);
      switch (action.kind) {
        case 'wait':
          break;
        case 'resetTargeting':
          this.resetTargeting(npc);
          break;
        case 'emit':
          this.emitDialogStep(npc, action.target);
          break;
      }
      this.greetArrival(npc);
    }
  }

  /**
   * An NPC greets a dreamer who has come within speaking distance with its greeting: once per
   * approach, and not again within the greeting pause, so one who hovers at the edge is not greeted
   * over and over. While it talks to someone, or its last line is still being read, the arrivals
   * wait, and it greets one of them per line.
   */
  private greetArrival(npc: NPCRuntime): void {
    for (const id of npc.near) {
      const slot = this.players.get(id);
      if (slot === undefined || !this.inSpeakingDistance(npc, slot)) npc.near.delete(id);
    }
    const now = this.now();
    if (npc.targetingEntity !== undefined || now < npc.readyAt) return;
    for (const slot of this.players.values()) {
      const id = slot.character.id;
      const greeting = this.owedGreeting(npc, slot);
      if (greeting === undefined || !this.inSpeakingDistance(npc, slot)) continue;
      const last = npc.greetedAt.get(id);
      if (last !== undefined && now - last < SOMNIO_CONSTANTS.npcGreetingPauseSeconds * 1000) {
        npc.near.add(id);
        continue;
      }
      this.greet(npc, greeting, slot);
      return;
    }
  }

  /**
   * The NPC says its next line once the last has been read (`readyAt`, which a press never moves). A
   * step comes sooner to the dreamer it last spoke to who asked for it while still its target, though
   * no sooner than `npcDialogSkipFloorSeconds` after the last line. A greeting always waits, even to
   * the dreamer who asked, and so does a first reply to someone it has not just spoken to.
   */
  private resolveDialogAction(npc: NPCRuntime): NPCDialogAction {
    if (npc.targetingEntity === undefined) return { kind: 'wait' };
    const target = this.players.get(npc.targetingEntity);
    if (target === undefined) return { kind: 'resetTargeting' };
    if (!this.inSpeakingDistance(npc, target)) return { kind: 'resetTargeting' };
    const now = this.now();
    const owesGreeting = this.owedGreeting(npc, target) !== undefined;
    const skipped =
      npc.skipAsked && !owesGreeting && npc.lastSaidTo === npc.targetingEntity && now >= npc.lastSaidAt + SOMNIO_CONSTANTS.npcDialogSkipFloorSeconds * 1000;
    if (now < npc.readyAt && !skipped) return { kind: 'wait' };
    return { kind: 'emit', target };
  }

  /**
   * Greets a target it has not noticed on this approach first, which counts as their ask for the
   * first step. Otherwise it says the next step from the cursor that fits the target. It ends the
   * conversation once no later step fits them, or at once, saying nothing, when none does.
   */
  private emitDialogStep(npc: NPCRuntime, target: PlayerSlot): void {
    const { dialog, service } = npc.definition;
    const greeting = this.owedGreeting(npc, target);
    if (greeting !== undefined) {
      this.greet(npc, greeting, target);
      npc.skipAsked = true;
      return;
    }
    const fits = (step: DialogStep) => dialogStepFits(step.when, target.character, service);
    const index = dialog.findIndex((step, at) => at >= npc.stepIndex && fits(step));
    if (index === -1) {
      this.resetTargeting(npc);
      return;
    }
    this.speakAs(npc, dialog[index]!.text, target);
    npc.stepIndex = index + 1;
    if (!dialog.slice(index + 1).some(fits)) this.resetTargeting(npc);
  }

  /**
   * The greeting the dreamer is owed before any step: the NPC's greeting for their people, else its
   * own, unless it has neither or has noticed them on this approach.
   */
  private owedGreeting(npc: NPCRuntime, to: PlayerSlot): string | undefined {
    if (npc.near.has(to.character.id)) return undefined;
    const { greeting, greetings } = npc.definition;
    return greetings?.find(({ people }) => people === to.character.people)?.text ?? greeting;
  }

  private greet(npc: NPCRuntime, greeting: string, to: PlayerSlot): void {
    this.speakAs(npc, greeting, to);
    npc.near.add(to.character.id);
    npc.greetedAt.set(to.character.id, this.now());
  }

  /**
   * Says `text`, greeting or step, as a dreamer says a line. `to`, whom every caller holds within
   * speaking distance, hears it whole, and each bystander hears the line meant for `to` by their
   * distance. Saying it holds the NPC's next line for the reading time of its longest translation.
   */
  private speakAs(npc: NPCRuntime, text: string, to: PlayerSlot): void {
    const targetName = to.character.name;
    this.speak({ voice: { entityId: npc.id, name: { written: npc.definition.name }, kind: 'say', line: { text, targetName } }, rolls: [] }, npc.position);
    const now = this.now();
    npc.lastSaidAt = now;
    npc.lastSaidTo = to.character.id;
    npc.readyAt = now + npcReadSeconds(text, targetName) * 1000;
    npc.skipAsked = false;
  }

  /** Ends the conversation. The last line's reading deadline stands. */
  private resetTargeting(npc: NPCRuntime): void {
    npc.targetingEntity = undefined;
    npc.stepIndex = 0;
    npc.skipAsked = false;
  }

  /**
   * Each nightmare acts by its phase (`MonsterPhase`), then is shown moved only when its position or
   * facing changed, so one standing still sends nothing.
   */
  private runMonsters(elapsedSeconds: number): void {
    this.landFlungStrikes();
    this.ways.serve();
    for (const monster of this.monsters.values()) {
      const { position, facing, gait } = monster;
      this.runMonster(monster, elapsedSeconds);
      if (this.monsters.get(monster.id) !== monster || (monster.position === position && monster.facing === facing && monster.gait === gait)) continue;
      this.moved.set(monster.id, {
        sector: monster.sector,
        move: { id: monster.id, x: monster.position.x, z: monster.position.z, facing: monster.facing, gait: monster.gait },
      });
    }
  }

  /**
   * One nightmare's step. One driven off lies, doing nothing, and is gone once its lie is over. One that evades
   * everything (`evadesAll`), penned or walking home, notices and strikes no one.
   *
   * Any other forgets from its table every dreamer who left the space, fell, or is unseen, and a confined one
   * also those it does not mind (`minds`). It chases the foremost dreamer it notices (`notices`): the challenger, else
   * the one it holds the most threat against, else the nearest. Whom it has no way to (`isCutOff`) it chases
   * only while it notices no one else, and unless it is confined only while they stand on its table. Chasing puts the dreamer on its table, so
   * stepping out of its aggro radius ends nothing. The step a fight begins, where it stands becomes the leash's
   * anchor, and its neighbors at rest or wandering become aware of it (`alertNeighbors`). Everyone who sees its
   * sector is told it noticed (`notice`), unless a boss called it up or it was already told of as it set off
   * after its pack. One that is not confined gives up once its table is empty, once it has been cut off from
   * all it hunts for `CUT_OFF_SECONDS`, or once it stands farther from that anchor than its kind's leash. A boss gives up as `runBoss` says, and a summon never does on its own: with
   * no one to chase it holds where it stands. A bound one stays where it stands, turning toward whom it chases.
   *
   * A follower stays still until its awareness comes. Then, while its chain of leaders leads to a fight
   * (`leadsToFight`), everyone who sees its sector is told of it as it sets off (`notice`) and it follows its
   * leader. Otherwise it walks back to its home. At rest, one that is not confined now and then wanders to a
   * point of its area at its stroll speed while some dreamer sees its sector. A roamer walks to its route's
   * next point instead, and on to the one after as it arrives at each. With no one seeing it, it stands still.
   * One that lies in wait never wanders. It lies hidden, and whoever it notices, or a neighbor that stirs,
   * first brings it out (`comeOut`): it does nothing else until it is out, and only then begins a fight, with
   * whom it notices by then.
   *
   * In a fight, on its own rhythm it strikes the dreamer it chases once it has reached them. Otherwise it
   * strikes the foremost dreamer in its reach, wherever they stand. Failing them, it strikes the foremost who
   * struck it from within its reach since its last turn, so a step in, a blow, and a step out between two turns
   * is still answered. A blow it cannot answer this turn it forgets. A confined one at rest strikes the same
   * way across its chamber's edge, without entering a fight. No other strikes. It heals only on a return and while
   * penned (`healGivenUp`), but for a rotation boss, which its own fight heals too (`healBoss`). A boss also casts its moves and calls up
   * its summons (`runBoss`), and says its line as a fight begins. It holds still while a move that harms is
   * under way, but for a charge it runs. A rotation boss turns toward whom it chases rather than chasing them,
   * unless it `chases`, and one that `flings` strikes them from afar (`flingBlow`), or their Shade where it stands in its reach (`shadeBefore`). A summon that flies to feed its boss does nothing else (`flyToFeed`).
   */
  private runMonster(monster: MonsterRuntime, elapsedSeconds: number): void {
    const now = this.now();
    const answerDue = monster.answerDue;
    monster.answerDue = new Set();
    monster.aimedAt = undefined;
    if (monster.lyingUntil !== undefined) {
      if (now >= monster.lyingUntil) this.removeMonster(monster);
      return;
    }
    if (monster.call !== undefined) {
      this.flyToFeed(monster, monster.call, elapsedSeconds);
      return;
    }
    if (monster.boss !== undefined && monster.phase.at !== 'fight') this.restoreChamber(monster);
    if (monster.phase.at === 'return' && monster.phase.evading) {
      this.returnStep(monster, monster.phase, elapsedSeconds);
      return;
    }
    if (monster.phase.at === 'penned') {
      this.runPenned(monster, monster.phase, elapsedSeconds);
      return;
    }
    const hatches = hatchesOf(monster);
    if (hatches !== undefined) {
      this.runEgg(monster, hatches);
      return;
    }
    if (now < monster.outAt) return;
    this.wade(monster, elapsedSeconds);
    this.forgetThreat(monster);
    const reachable = this.foremostFoe(monster, (foe, away) => notices(monster, foe, away) && !this.isCutOff(monster, foe));
    const chased =
      reachable ?? this.foremostFoe(monster, (foe, away) => notices(monster, foe, away) && (confined(monster) || threatRank(monster, idOf(foe)) !== undefined));
    if (chased !== undefined && hidden(monster)) {
      this.comeOut(monster);
      return;
    }
    if (chased !== undefined) {
      monster.aimedAt = idOf(chased);
      addThreat(monster, chased, 0);
      if (monster.phase.at !== 'fight') {
        if (monster.phase.at === 'rest' || monster.phase.at === 'wander') this.leaveHome(monster);
        const toldOnSettingOff = monster.phase.at === 'follow' && monster.phase.alerted;
        monster.phase = { at: 'fight', from: monster.position };
        monster.fought = new Set([...monster.threat.keys()].map((id) => this.summons.get(id)?.ownerId ?? id));
        if (monster.boss !== undefined) this.beginBossFight(monster, monster.boss);
        this.alertNeighbors(monster);
        if (monster.summoner === undefined && !toldOnSettingOff) this.tellNotice(monster);
      }
    }
    // A boss holding still neither moves, turns, nor strikes.
    if (monster.boss !== undefined && this.runBoss(monster, monster.boss, chased, elapsedSeconds)) return;
    if (
      monster.phase.at === 'fight' &&
      !confined(monster) &&
      (chased === undefined ||
        distance(monster.position, monster.phase.from) > monster.kind.leashMeters ||
        (reachable === undefined && now - (monster.cutOffSince ?? now) >= CUT_OFF_SECONDS * 1000))
    ) {
      this.giveUp(monster);
      monster.aimedAt = undefined;
    }
    const phase = monster.phase;
    switch (phase.at) {
      case 'fight':
        if (chased === undefined) break;
        if (rooted(monster) || stationary(monster)) monster.facing = facingToward(monster.position, foePoint(chased), monster.facing);
        else this.chase(monster, chased, phase.from, elapsedSeconds);
        break;
      case 'follow': {
        if (now < phase.from) break;
        if (!this.leadsToFight(monster)) {
          this.enterReturn(monster, false);
          break;
        }
        if (!phase.alerted) {
          phase.alerted = true;
          this.alertNeighbors(monster);
          this.tellNotice(monster);
        }
        const leader = this.monsters.get(phase.leaderId)!;
        if (rooted(monster)) break;
        const within = roundWay(monster, monster.home, monster.kind.leashMeters + NIGHTMARE_AWARENESS.radiusMeters);
        this.walkWay(monster, { to: leader.id, goal: leader.position, reach: monster.kind.radius + leader.kind.radius, within }, elapsedSeconds);
        break;
      }
      case 'return':
        if (!phase.evading) this.returnStep(monster, phase, elapsedSeconds);
        break;
      case 'wander': {
        if (rooted(monster)) break;
        if (monster.route !== undefined && distance(monster.position, phase.to) <= EDGE_TOLERANCE) phase.to = this.nextRoutePoint(monster, monster.route);
        if (!this.inView(monster.sector)) {
          this.settle(monster);
          break;
        }
        const errand = { to: 'wander', goal: phase.to, reach: 0, within: { rect: monster.area, reach: 0 } };
        const walked = this.walkWay(monster, errand, elapsedSeconds, { waits: true, allTheWay: true, gait: 'walk' });
        const { course } = monster;
        if (course !== undefined && course.arrives === undefined) break;
        if (!walked || (course !== undefined && this.ways.heldUp(course))) this.settle(monster);
        if (course?.arrives === false) monster.wanderAt = now + WANDER_AGAIN_SECONDS * 1000;
        break;
      }
      case 'rest': {
        if (monster.kind.hidesIn !== undefined) {
          monster.gait = 'walk';
          break;
        }
        if (confined(monster) || now < monster.wanderAt || !this.inView(monster.sector)) break;
        const to =
          monster.route === undefined
            ? this.randomFreePoint(monster.area, monster.kind, this.wanderRandom, { except: monster })
            : monster.route.points[monster.route.next];
        if (to === undefined) this.settle(monster);
        else monster.phase = { at: 'wander', to };
        break;
      }
    }
    if (monster.phase.at !== 'fight' && !(monster.phase.at === 'rest' && confined(monster))) return;
    const body: Body = { ...monster.position, radius: monster.kind.radius };
    const flings = monster.phase.at === 'fight' ? rotationMoves(monster.kindId)?.flings : undefined;
    const struck =
      chased !== undefined && (flings !== undefined || reaches(foePoint(chased), body))
        ? this.shadeBefore(chased, body)
        : (this.foremostFoe(monster, (foe) => reaches(foePoint(foe), body)) ?? this.foremostFoe(monster, (foe) => answerDue.has(idOf(foe))));
    if (struck !== undefined && monster.phase.at === 'fight') monster.aimedAt ??= idOf(struck);
    if (struck !== undefined && now >= monster.strikeReadyAt) {
      monster.facing = facingToward(monster.position, foePoint(struck), monster.facing);
      monster.strikeReadyAt = now + monster.kind.strikeSeconds * 1000;
      if (flings !== undefined && !reaches(foePoint(struck), body) && struck === chased) this.flingBlow(monster, struck, flings);
      else this.strike(monster, struck);
    }
  }

  /**
   * A step of the nightmare's return to its `home`, which lies inside its area, by its way there, along
   * which it counts how near it has come. A bound one holds,
   * which is no lack of progress.
   *
   * Outside the area, once it has come no nearer for `HOME_PROGRESS_SECONDS`, it stops evading and
   * keeps to the straight step, as `walkHome` does. With a body on its home it then takes the free
   * point of its area nearest that home as its home instead (`rehome`). Outside the area too, once it
   * has come no nearer home, the first or any it took, for `STUCK_RETURN_SECONDS`, it is walled off:
   * it leaves, and its spawn has a slot to refill.
   *
   * It heals a `giveUpHealSeconds`th of its maximum health a second all the while. The return ends,
   * back at rest, the step it stands whole at home, or whole inside its area with the way home
   * blocked for `HOME_PROGRESS_SECONDS`, so a body on its home never keeps it from resting.
   */
  private returnStep(monster: MonsterRuntime, phase: { evading: boolean }, elapsedSeconds: number): void {
    const now = this.now();
    const atHome = (): boolean => distance(monster.position, monster.home) <= EDGE_TOLERANCE;
    const inside = (): boolean => rectContains(monster.area, monster.position, EDGE_TOLERANCE);
    if (rooted(monster)) {
      monster.homeBestAt = now;
      monster.homeNearedAt = now;
    } else if (!atHome()) {
      if (!inside() && now - monster.homeNearedAt >= STUCK_RETURN_SECONDS * 1000) {
        this.freeSpawnSlot(monster);
        this.removeMonster(monster);
        return;
      }
      if (!inside() && now - monster.homeBestAt >= HOME_PROGRESS_SECONDS * 1000) {
        phase.evading = false;
        if (this.overlapsEntity(monster.home, monster.kind.radius, monster)) this.rehome(monster);
      }
      this.walkHome(monster, elapsedSeconds);
    }
    this.healGivenUp(monster, elapsedSeconds);
    const blocked = !rooted(monster) && now - monster.homeBestAt >= HOME_PROGRESS_SECONDS * 1000;
    if (monster.health >= monster.healthMax && (atHome() || (inside() && blocked))) this.settle(monster);
  }

  /** Heals a nightmare whose fight is over, whole within `COMBAT.giveUpHealSeconds`. */
  private healGivenUp(monster: MonsterRuntime, elapsedSeconds: number): void {
    if (monster.health >= monster.healthMax) return;
    monster.health = Math.min(monster.healthMax, monster.health + (monster.healthMax / COMBAT.giveUpHealSeconds) * elapsedSeconds);
    this.setCondition(monster);
  }

  /**
   * Gives a returning nightmare the free point of its area nearest its home as its home: of the
   * nearest ring out from home that holds one, the point nearest where it stands, so it need not walk
   * round what lies on its home. It steers for it afresh from now, from as far as it stands, while
   * `homeNearedAt` runs on. With none within `REHOME_METERS` its home stays as it was.
   */
  private rehome(monster: MonsterRuntime): void {
    const { home, position } = monster;
    const radius = monster.kind.radius;
    for (let ring = 1; ring * REHOME_RING_METERS <= REHOME_METERS; ring += 1) {
      let best: Point | undefined;
      for (let index = 0; index < REHOME_RING_POINTS; index += 1) {
        const point = pointAhead(home, (index / REHOME_RING_POINTS) * 360, ring * REHOME_RING_METERS);
        if (
          !rectContains(monster.area, point, EDGE_TOLERANCE) ||
          !isClear(this.collisionFor(monster.kind), point, radius) ||
          this.overlapsEntity(point, radius, monster)
        )
          continue;
        if (best === undefined || distance(point, position) < distance(best, position)) best = point;
      }
      if (best !== undefined) {
        monster.home = best;
        monster.course = undefined;
        monster.homeBest = distance(position, best);
        monster.homeBestAt = this.now();
        return;
      }
    }
  }

  /**
   * The nightmare sets off from rest or a wander, to fight or to follow: where it stands becomes its
   * home, but a roamer's stays its next route point.
   */
  private leaveHome(monster: MonsterRuntime): void {
    if (monster.route === undefined) monster.home = monster.position;
  }

  /** A roamer has reached the point it walked to: it walks to the next, its home from now. */
  private nextRoutePoint(monster: MonsterRuntime, route: { points: Point[]; next: number }): Point {
    route.next = (route.next + 1) % route.points.length;
    monster.home = route.points[route.next]!;
    monster.course = undefined;
    return monster.home;
  }

  /** Sets the nightmare walking back to its home, with its progress home counted afresh from now. */
  private enterReturn(monster: MonsterRuntime, evading: boolean): void {
    monster.phase = { at: 'return', evading };
    monster.course = undefined;
    monster.homeBest = Number.POSITIVE_INFINITY;
    monster.homeBestAt = this.now();
    monster.homeNearedAt = monster.homeBestAt;
  }

  /**
   * An egg lies still until a dreamer it is not calmed for (`calmedFor`) comes near, or a neighbor sets off to
   * fight one (`alertNeighbors`). Stirred, it hatches once its time is up and fewer than `HATCHING.maxStanding`
   * of what its sector's eggs hatched stand there. It fights no one, so whoever strikes it is in no fight for
   * it.
   */
  private runEgg(egg: MonsterRuntime, hatches: Hatches): void {
    const now = this.now();
    egg.threat.clear();
    if (egg.hatchesAt === undefined) {
      const near = [...this.players.values()].some(
        (slot) =>
          !leftAlone(slot, now) &&
          distance(slot.character.position, egg.position) <= noticeRadius(HATCHING.withinMeters, slot.character.people) &&
          !this.calmedFor(slot, egg, hatches),
      );
      if (near) this.stirEgg(egg);
      return;
    }
    const standing = [...this.monsters.values()].filter(
      (other) =>
        other.kindId === hatches.kind && other.sector === egg.sector && other.lyingUntil === undefined && other.timer?.definition.hatches !== undefined,
    );
    if (now >= egg.hatchesAt && standing.length < HATCHING.maxStanding) this.hatch(egg, hatches);
  }

  /** Whether the dreamer did all the things whose doing calms the egg's comb. */
  private calmedFor({ character }: PlayerSlot, egg: MonsterRuntime, { calmedBy }: Hatches): boolean {
    return calmedBy !== undefined && groupDone(character.quests, egg.timer!.sector, calmedBy);
  }

  /** The egg stirs, which everyone who sees it is told and its gait shows from then on, and hatches in `HATCHING.seconds` unless broken first. */
  private stirEgg(egg: MonsterRuntime): void {
    if (egg.hatchesAt !== undefined) return;
    egg.hatchesAt = this.now() + HATCHING.seconds * 1000;
    egg.gait = 'run';
    this.tellNotice(egg);
  }

  /** The egg breaks open: what it hatches stands in its place, in its spawn's slot, and everyone who sees it is shown the hatchling and then the egg gone. */
  private hatch(egg: MonsterRuntime, { kind }: Hatches): void {
    const hatchling = this.addMonster(kind, egg.position, egg.area, {
      timer: egg.timer,
      summoner: undefined,
      trait: undefined,
      moves: undefined,
      route: undefined,
    });
    this.broadcast({ tag: 'entity', payload: this.monsterEntity(hatchling) }, hatchling.sector);
    this.removeMonster(egg, { hatched: true });
  }

  /** The nightmare gives its fight up: it forgets everyone and walks home evading. */
  private giveUp(monster: MonsterRuntime): void {
    this.forgetFight(monster);
    this.enterReturn(monster, true);
  }

  private forgetFight(monster: MonsterRuntime): void {
    this.endEffects(monster, (held) => held.harm !== undefined);
    monster.threat.clear();
    monster.fought.clear();
    monster.answerDue.clear();
    monster.cutOffSince = undefined;
  }

  /** The nightmare rests, and may wander again once a fresh while has passed. */
  private settle(monster: MonsterRuntime): void {
    monster.phase = { at: 'rest' };
    monster.course = undefined;
    monster.wanderAt = this.nextWanderAt();
  }

  /** A hidden nightmare starts to come out where it lies. Out, it does what it would have, or hides again with no one left to notice. */
  private comeOut(monster: MonsterRuntime): void {
    monster.gait = 'run';
    monster.outAt = this.now() + COMING_OUT_SECONDS * 1000;
  }

  /** Tells everyone who sees the nightmare's sector that it stirred. */
  private tellNotice(monster: MonsterRuntime): void {
    this.broadcast({ tag: 'notice', payload: { monsterId: monster.id } }, monster.sector);
  }

  /**
   * Every other nightmare at rest or wandering within `NIGHTMARE_AWARENESS.radiusMeters` of the one setting
   * off, and not confined, becomes aware of it, and follows it once `delaySeconds` have passed. One lying
   * hidden starts to come out at once. An egg stirs in place of following, unless every dreamer the leader
   * fights calmed it.
   */
  private alertNeighbors(leader: MonsterRuntime): void {
    const from = this.now() + NIGHTMARE_AWARENESS.delaySeconds * 1000;
    for (const other of this.monsters.values()) {
      if (other === leader || confined(other) || other.lyingUntil !== undefined || (other.phase.at !== 'rest' && other.phase.at !== 'wander')) continue;
      if (distance(other.position, leader.position) > NIGHTMARE_AWARENESS.radiusMeters) continue;
      const hatches = hatchesOf(other);
      if (hatches !== undefined) {
        const fought = [...leader.fought].flatMap((id) => this.players.get(id) ?? []);
        if (!fought.every((slot) => this.calmedFor(slot, other, hatches))) this.stirEgg(other);
        continue;
      }
      this.leaveHome(other);
      if (hidden(other)) this.comeOut(other);
      other.phase = { at: 'follow', leaderId: leader.id, from, alerted: false };
    }
  }

  /**
   * Whether the follower's chain of leaders, followed from leader to leader, reaches one in a fight.
   * It does not once a leader is gone, lying, or doing anything but following or fighting, or once
   * the chain comes back to a nightmare already in it.
   */
  private leadsToFight(follower: MonsterRuntime): boolean {
    const chain = new Set([follower]);
    let phase = follower.phase;
    while (phase.at === 'follow') {
      const leader = this.monsters.get(phase.leaderId);
      if (leader === undefined || chain.has(leader)) return false;
      chain.add(leader);
      phase = leader.phase;
    }
    return phase.at === 'fight';
  }

  private inView(sector: string): boolean {
    return [...this.players.values()].some((viewer) => this.sees(viewer, sector));
  }

  /** The standing dreamers inside the area, such as a boss's chamber. */
  private standingIn(area: Rect): PlayerSlot[] {
    return [...this.players.values()].filter((slot) => !isFallen(slot) && rectContains(area, slot.character.position, EDGE_TOLERANCE));
  }

  /** The standing dreamers a boss minds: those inside its chamber, and those who fight it as far past it as it keeps them. */
  private standingBefore(monster: MonsterRuntime): PlayerSlot[] {
    return [...this.players.values()].filter((slot) => !isFallen(slot) && minds(monster, slot));
  }

  /**
   * A boss's fight begins, with the dreamers standing in its chamber now. It takes its health for
   * them, less the harm it took before its fight began, such as a Dream-Bolt from beyond its notice.
   * One on the `due` schedule arms its moves and its call from now, and a rotation boss its first
   * cycle. Either says its `lines.begin`.
   */
  private beginBossFight(monster: MonsterRuntime, boss: Boss): void {
    const now = this.now();
    const { moves } = boss;
    boss.dreamers = new Map(this.standingIn(monster.area).map(({ character }) => [character.id, character.progression.level]));
    const taken = monster.healthMax - monster.health;
    monster.healthMax = bossHealth(monster.kind, moves.perDreamer, partyOf(monster, boss));
    monster.health = Math.max(1, monster.healthMax - taken);
    this.setCondition(monster);
    if (moves.schedule === 'due') {
      boss.readyAt = moves.moves.map((move) => now + move.firstSeconds * 1000);
      boss.callReadyAt = now;
    } else {
      boss.rotation = {
        nextCycleAt: now + moves.firstCycleSeconds * 1000,
        pending: [],
        phases: 0,
        cast: new Set(),
        stillUntil: 0,
        dry: [],
        turns: 0,
        wading: new Map(),
        release: undefined,
        firstCall: true,
        walksBack: false,
      };
    }
    this.bossSays(monster, moves.lines.begin);
  }

  /**
   * Counts a dreamer who fights a boss, or a summon of its, or helps one who does, among those its
   * fight is with, once a fight, and grows the boss by them. It keeps its share of health, rounded up,
   * so that none who joins brings on a phase.
   */
  private joinBossFight(fought: MonsterRuntime, { character }: PlayerSlot): void {
    const monster = fought.summoner ?? fought;
    const { boss } = monster;
    if (boss === undefined || monster.phase.at !== 'fight' || boss.dreamers.has(character.id)) return;
    boss.dreamers.set(character.id, character.progression.level);
    const grown = bossHealth(monster.kind, boss.moves.perDreamer, partyOf(monster, boss));
    if (grown === monster.healthMax) return;
    monster.health = Math.ceil((monster.health * grown) / monster.healthMax);
    monster.healthMax = grown;
    this.setCondition(monster);
  }

  /**
   * A boss's own moves this step, which reports whether it holds still. Outside a fight it has none.
   * From the step it has no one to chase, casting or not, it counts `giveUpSeconds`. Each telegraph
   * whose time is up strikes or fills (`endCasts`), and a step one that harms strikes is the boss's
   * deed for the step. It holds still and strikes no one while a move that harms is under way, and
   * while a rotation boss's call or fling winds up. With no one to chase, the boss holds where it
   * stands, and once the count has run out and no telegraph of its is under way it gives its fight
   * up (`endBossFight`) and walks home evading (`giveUp`). A dreamer it chases again before then finds
   * its summons and its timers as they were. Otherwise it acts by its schedule (`runDueBoss`,
   * `runRotation`).
   */
  private runBoss(monster: MonsterRuntime, boss: Boss, chased: Foe | undefined, elapsedSeconds: number): boolean {
    if (monster.phase.at !== 'fight') return false;
    const now = this.now();
    if (chased === undefined) boss.givesUpAt ??= now + boss.moves.giveUpSeconds * 1000;
    else boss.givesUpAt = undefined;
    // The strike is the step's deed: the dreamer it chose to chase may have fallen to it.
    if (this.runCharge(monster, boss) || this.runWave(monster, boss) || this.endCasts(monster, boss)) return true;
    if (monster.lyingUntil !== undefined) return true;
    if (boss.moves.schedule === 'rotation') this.settleRotation(monster, boss, boss.moves, boss.rotation!);
    if (this.holdsStill(boss)) return true;
    if (chased === undefined) {
      if (boss.casts.length === 0 && boss.givesUpAt !== undefined && now >= boss.givesUpAt) {
        this.endBossFight(monster, boss);
        boss.givesUpAt = undefined;
        this.giveUp(monster);
      }
      return false;
    }
    return boss.moves.schedule === 'due'
      ? this.runDueBoss(monster, boss, boss.moves, chased)
      : this.runRotation(monster, boss, boss.moves, chased, elapsedSeconds);
  }

  /** Whether the boss holds still and strikes no one: a move of its that harms is under way, or a call or a fling of its winds up. */
  private holdsStill(boss: Boss): boolean {
    const harming = boss.casts.some((cast) => TELEGRAPHS[cast.kind].damage > 0);
    return harming || (boss.rotation !== undefined && this.now() < boss.rotation.stillUntil);
  }

  /**
   * A boss on the `due` schedule calls up minions when they are due, and casts the first of its
   * moves in their order that is due while a dreamer stands where it would strike, facing the dreamer
   * it chases, and says the move's line. It reports whether it began a move.
   */
  private runDueBoss(monster: MonsterRuntime, boss: Boss, moves: DueBossMoves, chased: Foe): boolean {
    const now = this.now();
    if (now >= boss.callReadyAt) {
      boss.callReadyAt = now + moves.minions.callEverySeconds * 1000;
      this.callMinions(monster, moves.minions, partyOf(monster, boss));
    }
    const laid = { x: monster.position.x, z: monster.position.z, heading: facingToward(monster.position, foePoint(chased), monster.facing) };
    const due = moves.moves.findIndex((move, index) => now >= boss.readyAt[index]! && this.caughtBy({ ...laid, kind: move.telegraph }).length > 0);
    if (due === -1) return false;
    const move = moves.moves[due]!;
    monster.facing = laid.heading;
    this.layCast(monster, boss, {
      ...laid,
      kind: move.telegraph,
      totalSeconds: TELEGRAPHS[move.telegraph].seconds,
      harmShare: 1,
      from: { act: 'due', index: due, move },
    });
    this.bossSays(monster, move.line);
    return true;
  }

  /**
   * What a rotation boss's fight brings whatever it is doing: each phase its health has fallen into,
   * which it says and shows (`rouse`), some of its chamber's rocks coming down with it, and the
   * summons of a call whose release has come. One that brings the tide in shows by that alone. A phase
   * waits for a charge or a wave under way to end, which was laid to the rock, or to the tide line,
   * that stood then.
   */
  private settleRotation(monster: MonsterRuntime, boss: Boss, moves: RotationBossMoves, fight: RotationFight): void {
    const running = boss.casts.some((cast) => cast.sweep !== undefined);
    for (
      let phase = running ? undefined : moves.phases[fight.phases];
      phase !== undefined && monster.health <= phase.belowShare * monster.healthMax;
      phase = moves.phases[fight.phases]
    ) {
      fight.phases += 1;
      if (phase.tideMeters === undefined) this.broadcast({ tag: 'bossMoment', payload: { bossId: monster.id, moment: 'rouse' } }, monster.sector);
      else this.takeBeach(monster.timer!.beach!, phase.tideMeters);
      if (phase.line !== undefined) this.bossSays(monster, phase.line);
      if (phase.rocksDown !== undefined) this.bringRocksDown(monster, moves.charge!.rocks, phase.rocksDown);
    }
    if (fight.release !== undefined && this.now() >= fight.release.at) {
      this.releaseCall(monster, fight.release.call, fight, fight.release.count);
      fight.release = undefined;
    }
  }

  /**
   * A rotation boss with a dreamer to chase: each cycle that has started puts its beats among those due, and
   * the earliest beat due is done, one a step, since a move cast holds back the rest. With none due, one whose
   * charge met nothing walks on back to where it rests, until it is there, it is bound, or something stands in
   * its way. It reports whether it holds still for what it did or walks back, so it strikes no one meanwhile.
   */
  private runRotation(monster: MonsterRuntime, boss: Boss, moves: RotationBossMoves, chased: Foe, elapsedSeconds: number): boolean {
    const now = this.now();
    const fight = boss.rotation!;
    while (now >= fight.nextCycleAt) {
      for (const beat of moves.beats) {
        if (typeof beat.at === 'number') fight.pending.push({ at: fight.nextCycleAt + beat.at * 1000, beat });
      }
      fight.nextCycleAt += moves.cycleSeconds * 1000;
    }
    fight.pending.sort((one, other) => one.at - other.at);
    if (fight.pending.length === 0 || now < fight.pending[0]!.at) {
      fight.walksBack &&= !rooted(monster) && this.stepToward(monster, monster.home, elapsedSeconds, 0, false, 'walk');
      return fight.walksBack;
    }
    const { beat } = fight.pending.shift()!;
    fight.walksBack = false;
    switch (beat.act) {
      case 'call':
        this.startCall(monster, moves.call!, fight);
        break;
      case 'fling':
        this.fling(monster, boss, moves, moves.buds!, fight);
        break;
      case 'cast':
        this.castBeat(monster, boss, moves, fight, beat, chased);
        break;
    }
    this.bossSays(monster, beat.line);
    return this.holdsStill(boss);
  }

  /**
   * A rotation boss casts a move on its beat, laid where it stands along the heading toward the
   * dreamer it chases, or the farthest from it of those it minds (`farthestIn`) where the beat says so, whoever
   * stands in it. Its first cast of the move in a fight warns `FIRST_CAST.extraSeconds` longer and
   * strikes for `FIRST_CAST.harmShare` of its harm. A charge's line is laid as far as it will run. A
   * move that lands by turns is laid round the dreamer farthest from the boss and round the boss in
   * turn, round the farthest again where no one stands round the boss, each of the two with a first
   * cast of its own. A beach's lanes are laid as far as the tide leaves sand, the wave's those it floods
   * and its Pull's those it left dry.
   */
  private castBeat(
    monster: MonsterRuntime,
    boss: Boss,
    moves: RotationBossMoves,
    fight: RotationFight,
    beat: Extract<BossBeat, { act: 'cast' }>,
    chased: Foe,
  ): void {
    const kind = beat.telegraph;
    const round = { x: monster.position.x, z: monster.position.z, heading: monster.facing, kind };
    const thrown = beat.lands === 'byTurns' && (fight.turns % 2 === 0 || this.caughtBy(round).length === 0);
    if (beat.lands === 'byTurns') fight.turns += 1;
    const cast = thrown ? `${kind}/thrown` : kind;
    const first = !fight.cast.has(cast);
    fight.cast.add(cast);
    const toward = (beat.toward === 'farthest' || thrown ? this.farthestIn(monster) : undefined) ?? chased;
    const { area, seconds, runs, rolls } = telegraph(kind);
    const beach = area.shape === 'lanes' ? monster.timer!.beach! : undefined;
    const { x, z } = beach?.spot ?? (thrown ? foePoint(toward) : monster.position);
    const laid = { x, z, heading: facingToward(monster.position, foePoint(toward), monster.facing) };
    monster.facing = laid.heading;
    if (rolls !== undefined) fight.dry = this.lanesLeftDry(monster, moves, fight, beach!);
    const run =
      runs === undefined || area.shape !== 'line'
        ? undefined
        : chargeRun(this.collision, monster.area, laid, monster.kind.radius, area.length, runs.frontMeters, moves.charge!.rocks);
    const warning = fight.phases > 0 && beat.rousedSeconds !== undefined ? beat.rousedSeconds : seconds;
    this.layCast(monster, boss, {
      ...laid,
      ...(run === undefined ? {} : { reach: run.reach, run, sweep: { at: Number.NEGATIVE_INFINITY, struck: new Set(), caught: 0 } }),
      ...(beach === undefined ? {} : { reach: beach.tide.to, lanes: rolls === undefined ? fight.dry : floodedLanes(beach.moves.beach, fight.dry) }),
      ...(rolls === undefined ? {} : { beach: beach!, sweep: { at: Number.POSITIVE_INFINITY, struck: new Set(), caught: 0 } }),
      kind,
      totalSeconds: warning + (first ? FIRST_CAST.extraSeconds : 0),
      harmShare: first ? FIRST_CAST.harmShare : 1,
      from: { act: 'beat' },
    });
  }

  /** The dreamer farthest from the boss of those it minds (`standingBefore`) and nightmares do not leave alone. */
  private farthestIn(monster: MonsterRuntime): PlayerSlot | undefined {
    const now = this.now();
    const away = (slot: PlayerSlot): number => distance(slot.character.position, monster.position);
    return this.standingBefore(monster)
      .filter((slot) => !leftAlone(slot, now))
      .reduce<PlayerSlot | undefined>((farthest, slot) => (farthest === undefined || away(slot) > away(farthest) ? slot : farthest), undefined);
  }

  /**
   * A boss runs its charge once its warning has run, and reports whether it does: down its line at the
   * telegraph's pace, through every body, striking each dreamer in the line as it reaches them, once
   * (`runReaches`). At the line's end one that struck a dreamer fights on, one that struck no one and
   * stands at a rock crashes into it, and any other walks back to where it rests (`BossCharge`).
   */
  private runCharge(monster: MonsterRuntime, boss: Boss): boolean {
    const now = this.now();
    const cast = boss.casts.find((under) => under.run !== undefined && now >= under.endsAt);
    if (cast?.run === undefined) return false;
    const { run } = cast;
    const { metersPerSecond, frontMeters } = telegraph(cast.kind).runs!;
    const ran = Math.min(run.meters, (metersPerSecond * (now - cast.endsAt)) / 1000);
    this.moveMonster(monster, pointAhead(cast, cast.heading, ran), 'run');
    const caught = this.sweepTo(monster, cast, ran, (point, before) => runReaches(cast, ran, monster.kind.radius, frontMeters, point, before));
    if (ran < run.meters) return true;
    boss.casts = boss.casts.filter((other) => other !== cast);
    if (caught > 0) return true;
    if (run.rock !== undefined) this.crash(monster, boss.rotation!, rotationMoves(monster.kindId)!.charge!, run.rock);
    else boss.rotation!.walksBack = true;
    return true;
  }

  /**
   * A move that sweeps has come to `at` meters, and strikes each dreamer in its area it has `reached`
   * since it stood at `before`, once. Answers how many it has caught in all.
   */
  private sweepTo(monster: MonsterRuntime, cast: BossCast, at: number, reached: (point: Point, before: number) => boolean): number {
    const sweep = cast.sweep!;
    const before = sweep.at;
    sweep.at = at;
    const { caught, dreamers } = this.strikeArea(monster, cast, (id, point) => !sweep.struck.has(id) && reached(point, before));
    for (const id of caught) sweep.struck.add(id);
    sweep.caught += dreamers;
    return sweep.caught;
  }

  /** The lanes of the beach the boss's next wave leaves dry, by where the dreamers stand on it, as many as the phases entered leave. */
  private lanesLeftDry(monster: MonsterRuntime, moves: RotationBossMoves, fight: RotationFight, { moves: tide, spot }: Beach): number[] {
    const standing = Array.from({ length: tide.beach.lanes }, () => 0);
    for (const slot of this.standingIn(monster.area)) {
      const lane = laneAt(tide.beach, spot, slot.character.position);
      if (lane !== undefined) standing[lane]! += 1;
    }
    const count = moves.phases.slice(0, fight.phases).findLast((phase) => phase.dryLanes !== undefined)?.dryLanes ?? tide.dryLanes;
    return dryLanes(standing, count, () => randomUnit(this.random));
  }

  /**
   * A boss's wave rolls once its warning has run, and reports whether it does: up its lanes from the
   * tide line at the telegraph's pace, striking each dreamer in them as its water reaches them, once
   * (`waveReaches`). Run out past the beach's north end, it breaks (`breakWave`).
   */
  private runWave(monster: MonsterRuntime, boss: Boss): boolean {
    const now = this.now();
    const cast = boss.casts.find((under) => under.beach !== undefined && now >= under.endsAt);
    if (cast?.beach === undefined) return false;
    const { beach } = cast;
    const { metersPerSecond } = telegraph(cast.kind).rolls!;
    const rolled = (now - cast.endsAt) / 1000;
    const front = waveFront(cast.reach!, metersPerSecond, rolled);
    const caught = this.sweepTo(monster, cast, front, (point, before) => waveReaches(front, before, shoreMeters(beach.moves.beach, cast, point)));
    if (rolled < waveSeconds(cast.reach!, metersPerSecond)) return true;
    boss.casts = boss.casts.filter((other) => other !== cast);
    this.breakWave(monster, boss.rotation!, beach, caught);
    return true;
  }

  /**
   * A wave has run up the whole beach. One that caught a dreamer feeds the boss (`feedByTide`), and the sea
   * keeps `fedMeters` more of the sand. One that caught none breaks on the boss, which it leaves down and
   * `spent`, costing it the `breakShare` of its health, credited to the dreamers standing on the beach, each of
   * whom its cool water gives `health`. With no dreamer on the beach nothing comes of it.
   */
  private breakWave(monster: MonsterRuntime, fight: RotationFight, beach: Beach, caught: number): void {
    const { fedMeters, breakShare, health } = beach.moves;
    if (caught > 0) {
      this.feedByTide(monster, 'wave', caught);
      this.takeBeach(beach, fedMeters);
      return;
    }
    const dreamers = this.standingIn(monster.area);
    if (dreamers.length === 0) return;
    for (const slot of dreamers) this.heal(undefined, slot, health, { shown: 'mend' });
    this.layDown(monster, fight);
    this.harmWithoutBlow(monster, breakShare * monster.healthMax, dreamers);
  }

  /** A rotation boss lies `spent` for `seconds`, holding still and striking no one, and a beat due by then waits. */
  private layDown(monster: MonsterRuntime, fight: RotationFight, seconds = effectSeconds('spent', 1)): void {
    this.layWorldEffect(monster, 'spent', monster.id, seconds);
    fight.stillUntil = this.now() + seconds * 1000;
  }

  /** A move of a boss with a tide caught someone: for each it gets the move's `fedShares` of its health for one back, and of its maximum at the most. */
  private feedByTide(monster: MonsterRuntime, kind: TelegraphKind, caught: number): void {
    const share = monster.timer?.beach?.moves.fedShares[kind];
    if (share !== undefined) this.healBoss(monster, share * Math.min(caught * monster.kind.health, monster.healthMax));
  }

  /** The tide takes `meters` more of the beach's sand than it was to, down to the least it leaves. */
  private takeBeach(beach: Beach, meters: number): void {
    this.turnTide(beach, Math.max(beach.moves.leastMeters, beach.tide.to - meters));
  }

  /** The tide goes back out as far as it goes. */
  private letTideOut(beach: Beach): void {
    this.turnTide(beach, beach.moves.beach.depth);
  }

  /** Turns the beach's tide from where it stands toward leaving `to` meters of sand, and tells everyone who sees it. The space's collision knows no tide, so this touches none of it. */
  private turnTide(beach: Beach, to: number): void {
    if (to === beach.tide.to) return;
    beach.tide = { from: this.tideOn(beach), to, turnedAt: this.now() };
    this.broadcast(this.tideMessage(beach), beach.sector);
  }

  /** How many meters of the beach's sand lie dry now. */
  private tideOn({ moves, tide }: Beach): number {
    return tideAt(tide.from, tide.to, moves.metersPerSecond, (this.now() - tide.turnedAt) / 1000);
  }

  private tideMessage(beach: Beach): SomnioMessage {
    const { sector, spot, tide } = beach;
    return { tag: 'tide', payload: { sector, ...spot, meters: this.tideOn(beach), to: tide.to } };
  }

  /**
   * While the boss of a beach fights, the sea harms each dreamer nightmares do not leave alone who
   * stands past the tide line, `seaHarm` for every second they stand there without a break.
   */
  private wade(monster: MonsterRuntime, elapsedSeconds: number): void {
    const beach = monster.timer?.beach;
    const wading = monster.boss?.rotation?.wading;
    if (beach === undefined || wading === undefined) return;
    const now = this.now();
    const line = this.tideOn(beach) + beach.moves.wadeMeters;
    for (const slot of this.players.values()) {
      const { id, position } = slot.character;
      const lane = laneAt(beach.moves.beach, beach.spot, position);
      if (leftAlone(slot, now) || lane === undefined || shoreMeters(beach.moves.beach, beach.spot, position) <= line) {
        wading.delete(id);
        continue;
      }
      const seconds = (wading.get(id) ?? 0) + elapsedSeconds;
      wading.set(id, seconds >= 1 ? seconds - 1 : seconds);
      if (seconds >= 1) this.harmDreamer(slot, beach.moves.seaHarm, 0, monster);
    }
  }

  /** A boss that tastes blood (`RotationBossMoves.bloodShare`) has caught `dreamers` with one: for each it takes that share of its health for one back, and the next of the `blood` stacks. */
  private tasteBlood(monster: MonsterRuntime, dreamers: number): void {
    const bloodShare = rotationMoves(monster.kindId)?.bloodShare;
    if (dreamers === 0 || bloodShare === undefined) return;
    this.healBoss(monster, dreamers * bloodShare * monster.kind.health);
    this.setStacks(monster, BLOOD_STACKS, this.stacksOf(monster, BLOOD_STACKS) + dreamers);
  }

  /**
   * A charging boss runs into a rock, which cracks: everyone who sees it is shown the crash, it lies
   * `spent` for the charge's `crashSeconds`, and it loses its `crashShare` of its health, credited to
   * the dreamers standing in its chamber.
   */
  private crash(monster: MonsterRuntime, fight: RotationFight, charge: BossCharge, { sector, placement: id }: PlacedModel): void {
    this.broadcast({ tag: 'bossMoment', payload: { bossId: monster.id, moment: 'crash' } }, monster.sector);
    this.layDown(monster, fight, charge.crashSeconds);
    const rock = this.placementsOf(sector).find((placement) => placement.id === id)!;
    if (rock.modelId === charge.rocks.whole) this.changePlacements(sector, [{ ...rock, modelId: charge.rocks.cracked }]);
    this.harmWithoutBlow(monster, charge.crashShare * monster.healthMax, this.standingIn(monster.area));
  }

  /** Brings `count` of the standing rocks of the boss's chamber down, each falling away from it: those it cracked first, in the order it did, then the rest as the sector lists them. */
  private bringRocksDown(monster: MonsterRuntime, rocks: BossRocks, count: number): void {
    const cracked = [...this.changedPlacements.keys()];
    const order = ({ id }: Placement): number => {
      const index = cracked.indexOf(placementKey(monster.sector, id));
      return index === -1 ? cracked.length : index;
    };
    const falling = this.placementsOf(monster.sector)
      .filter((rock) => rockStands(rocks, rock.modelId) && rectContains(monster.area, this.pointOf(monster.sector, rock)))
      .sort((one, other) => order(one) - order(other))
      .slice(0, count);
    this.changePlacements(
      monster.sector,
      falling.map((rock) => fallenRock(rocks, rock, facingToward(monster.position, this.pointOf(monster.sector, rock), monster.facing))),
    );
  }

  /** A boss outside a fight has what its last one changed back as it was: each rock of its chamber, and its beach's tide out, once no dreamer stands on the sand. */
  private restoreChamber(monster: MonsterRuntime): void {
    this.standRocksAgain(monster);
    const beach = monster.timer?.beach;
    if (beach !== undefined && this.standingIn(monster.area).length === 0) this.letTideOut(beach);
  }

  /** Each rock of the boss's chamber that its last fight changed stands whole again, once no body is near it, its own and a summon's included. */
  private standRocksAgain(monster: MonsterRuntime): void {
    if (this.changedPlacements.size === 0) return;
    const standing: Point[] = [...this.bodiesAround(), ...[...this.summons.values()].map(({ position }) => position)];
    const whole = this.changedRocks(monster.sector)
      .filter(({ at }) => rectContains(monster.area, at) && standing.every((point) => distance(point, at) > ROCK_CLEAR_METERS))
      .map(({ rock }) => rock);
    this.changePlacements(monster.sector, whole);
    for (const { id } of whole) this.changedPlacements.delete(placementKey(monster.sector, id));
  }

  /** Each rock of the sector that a fight changed, as it stood first and where. */
  private changedRocks(sector: string): { rock: Placement; at: Point }[] {
    return this.placementsOf(sector).flatMap(({ id }) => {
      const rock = this.changedPlacements.get(placementKey(sector, id));
      return rock === undefined ? [] : [{ rock, at: this.pointOf(sector, rock) }];
    });
  }

  private placementsOf(sector: string): readonly Placement[] {
    return this.sectorNamed(sector).placements;
  }

  private pointOf(sector: string, placement: Placement): Point {
    return sectorPointInSpace(this.sectorNamed(sector), placement);
  }

  /**
   * Puts each of `placements` in the place of the sector's of its id, for the space's collision and
   * for whoever is sent the sector from now on, and tells everyone who sees it. How each stood first
   * is kept in `changedPlacements`. It builds the space's collision anew, so it is meant for a room.
   */
  private changePlacements(name: string, placements: readonly Placement[]): void {
    if (placements.length === 0) return;
    const changed = new Map(placements.map((placement) => [placement.id, placement]));
    const sectors = this.space.sectors.map((sector) => {
      if (sector.name !== name) return sector;
      for (const placement of sector.placements) {
        const key = placementKey(name, placement.id);
        if (changed.has(placement.id) && !this.changedPlacements.has(key)) this.changedPlacements.set(key, placement);
      }
      return { ...sector, placements: sector.placements.map((placement) => changed.get(placement.id) ?? placement) };
    });
    this.space = { ...this.space, sectors };
    this.collision = buildSpaceCollision(this.space, this.registry);
    this.swimmersCollision = forSwimmers(this.collision);
    this.ways.changeGround(this.space, this.collision, this.swimmersCollision);
    this.broadcast({ tag: 'placements', payload: { sector: name, placements: [...placements] } }, name);
  }

  /**
   * Lays one of the boss's telegraphs, ending `totalSeconds` from now, notes whether a dreamer stands
   * in it when it harms, and tells everyone who sees its sector.
   */
  private layCast(monster: MonsterRuntime, boss: Boss, laid: Omit<BossCast, 'id' | 'endsAt' | 'caughtAtCast'>): void {
    const cast: BossCast = {
      ...laid,
      id: `telegraph-${this.nextTelegraphNumber}`,
      endsAt: this.now() + laid.totalSeconds * 1000,
      caughtAtCast: TELEGRAPHS[laid.kind].damage > 0 && this.caughtBy(laid).length > 0,
    };
    this.nextTelegraphNumber += 1;
    boss.casts.push(cast);
    this.broadcast(this.telegraphMessage(monster, cast), monster.sector);
  }

  /**
   * Ends each of the boss's telegraphs whose time is up, in the order they end, and reports whether
   * one that harms struck. A bud fills (`fillBud`). A move strikes every dreamer in its area for its
   * share of its harm, ending each one's pose. A `due` boss's move then falls due again
   * `everySeconds` later. A rotation boss's move that had a dreamer in its area as it was cast and
   * catches no one leaves the boss `spent`, one that chases lying still for as long, but for a boss
   * with a tide, which its wave alone leaves so. A charge ends by its run instead (`runCharge`), and a
   * wave as it breaks (`runWave`). Once the boss is driven off nothing more ends.
   */
  private endCasts(monster: MonsterRuntime, boss: Boss): boolean {
    const now = this.now();
    const ending = boss.casts.filter((cast) => cast.sweep === undefined && now >= cast.endsAt).sort((one, other) => one.endsAt - other.endsAt);
    if (ending.length === 0) return false;
    boss.casts = boss.casts.filter((cast) => !ending.includes(cast));
    let struck = false;
    for (const cast of ending) {
      if (monster.lyingUntil !== undefined) break;
      if (cast.from.act === 'bud') {
        this.fillBud(monster, cast, cast.from.flight);
        continue;
      }
      struck = true;
      const { dreamers } = this.strikeArea(monster, cast);
      if (dreamers > 0) this.feedByTide(monster, cast.kind, dreamers);
      if (cast.from.act === 'due') boss.readyAt[cast.from.index] = now + cast.from.move.everySeconds * 1000;
      else if (cast.caughtAtCast && dreamers === 0 && monster.timer?.beach === undefined) {
        if (stationary(monster)) this.layWorldEffect(monster, 'spent', monster.id);
        else this.layDown(monster, boss.rotation!);
      }
    }
    return struck;
  }

  /**
   * Strikes everyone in the cast's area whom `is` accepts: each dreamer nightmares do not leave alone, ending
   * their pose, and each summon. They take the cast's share of its harm, grown for the boss's party. Answers
   * who was caught, by their entity id, and how many of them are dreamers.
   */
  private strikeArea(monster: MonsterRuntime, cast: BossCast, is: (id: string, point: Point) => boolean = () => true): { caught: string[]; dreamers: number } {
    const { damage, balanceDamage } = TELEGRAPHS[cast.kind];
    const harm = damage * cast.harmShare * harmGrowth(monster, cast.kind);
    const dreamers = this.caughtBy(cast).filter((slot) => is(slot.character.id, slot.character.position));
    for (const slot of dreamers) {
      this.harmDreamer(slot, harm, wholeAmount(balanceDamage * cast.harmShare), monster);
      this.endPose(slot);
    }
    const caught = dreamers.map((slot) => slot.character.id);
    // A summon does not step out of a marked area, so it takes only a share of its harm, or none by its
    // owner's set (`shadeIgnoresMarks`).
    for (const summon of [...this.summons.values()]) {
      if (this.setBonusesFor(this.players.get(summon.ownerId)!).shadeIgnoresMarks) continue;
      if (is(summon.id, summon.position) && telegraphCovers(laidArea(cast.kind, cast.reach), cast, summon.position)) {
        caught.push(summon.id);
        this.harmSummon(summon, harm * PATHS.shade.markedAreaShare, monster);
      }
    }
    this.tasteBlood(monster, dreamers.length);
    return { caught, dreamers: dreamers.length };
  }

  /** The dreamers a move cast at `cast` strikes: each standing in its area whom nightmares do not leave alone. */
  private caughtBy(cast: TelegraphCast & { kind: TelegraphKind }): PlayerSlot[] {
    const now = this.now();
    const area = laidArea(cast.kind, cast.reach);
    return [...this.players.values()].filter((slot) => !leftAlone(slot, now) && telegraphCovers(area, cast, slot.character.position));
  }

  /** The boss's telegraph as it stands, with the seconds left before it strikes and its whole warning. */
  private telegraphMessage(monster: MonsterRuntime, cast: BossCast): SomnioMessage {
    const now = this.now();
    return {
      tag: 'telegraph',
      payload: {
        id: cast.id,
        casterId: monster.id,
        kind: cast.kind,
        x: cast.x,
        z: cast.z,
        heading: cast.heading,
        ...(cast.reach === undefined ? {} : { reach: cast.reach }),
        ...(cast.lanes === undefined ? {} : { lanes: [...cast.lanes] }),
        seconds: Math.min(cast.totalSeconds, secondsLeft(cast.endsAt, now)),
        totalSeconds: cast.totalSeconds,
        ...(cast.beach === undefined || now < cast.endsAt ? {} : { ran: (now - cast.endsAt) / 1000 }),
      },
    };
  }

  /**
   * Says one of a boss's lines from where it stands, as an NPC says one, to every dreamer in reach,
   * each in their own language, and with the boss's name in that language too. A dreamer in its
   * chamber hears it whole, however far across the chamber they stand from it.
   */
  private bossSays(monster: MonsterRuntime, text: string): void {
    const utterance: Utterance = { voice: { entityId: monster.id, name: { key: monster.kind.name }, kind: 'say', line: { text } }, rolls: [] };
    for (const listener of this.players.values()) {
      const inChamber = rectContains(monster.area, listener.character.position, EDGE_TOLERANCE);
      this.sayTo(listener, utterance, monster.position, inChamber ? 0 : distance(listener.character.position, monster.position));
    }
  }

  /**
   * Calls up minions round the boss, as many as `perCall` gives for its party while fewer than `maxAlive` gives
   * of its own stand, each at a free point of its area near it, clear of the others called. A call that brings
   * any begins with its moment (`call`), and its minions come in the same step.
   */
  private callMinions(boss: MonsterRuntime, minions: DueBossMoves['minions'], party: number): void {
    const kind = monsterKind(minions.kind);
    const room = Math.min(byDreamers(minions.perCall, party), byDreamers(minions.maxAlive, party) - this.summonsOf(boss, minions.kind));
    const points: Point[] = [];
    for (let called = 0; called < room; called += 1) {
      const position = this.freePointNear(boss.position, boss.area, minions.withinMeters, kind.radius, MINION_NEAREST_METERS, points);
      if (position === undefined) break;
      points.push(position);
    }
    if (points.length === 0) return;
    this.broadcast({ tag: 'bossMoment', payload: { bossId: boss.id, moment: 'call' } }, boss.sector);
    for (const position of points) this.summon(boss, minions.kind, position);
  }

  /** How many of the boss's own of the kind stand. */
  private summonsOf(boss: MonsterRuntime, kindId: MonsterKindId): number {
    return [...this.monsters.values()].filter((other) => other.summoner === boss && other.kindId === kindId && other.lyingUntil === undefined).length;
  }

  /**
   * A nightmare of the kind the boss brings into its fight at `position`, sharing its area and
   * counted against no spawn. Everyone who sees it arrive is shown that the boss called it, and it
   * waits a strike's time before its first.
   */
  private summon(boss: MonsterRuntime, kindId: MonsterKindId, position: Point): MonsterRuntime {
    const minion = this.addMonster(kindId, position, boss.area, { timer: undefined, summoner: boss, trait: undefined, moves: undefined, route: undefined });
    minion.strikeReadyAt = this.now() + minion.kind.strikeSeconds * 1000;
    this.broadcast({ tag: 'entity', payload: { ...this.monsterEntity(minion), summonedBy: boss.id } }, minion.sector);
    return minion;
  }

  /**
   * A point of `area` between `nearest` and `within` from `center` where a body of `radius` stands
   * clear, of every body and of one of the same radius at each of `taken`, up to the retry cap.
   */
  private freePointNear(center: Point, area: Rect, within: number, radius: number, nearest: number, taken: readonly Point[] = []): Point | undefined {
    for (let attempt = 0; attempt < PLACEMENT_ATTEMPTS; attempt += 1) {
      const bearing = randomUnit(this.random) * 360;
      const away = nearest + randomUnit(this.random) * (within - nearest);
      const candidate = pointAhead(center, bearing, away);
      if (
        rectContains(area, candidate) &&
        isClear(this.collision, candidate, radius) &&
        !this.overlapsEntity(candidate, radius) &&
        taken.every((point) => distance(candidate, point) >= 2 * radius)
      )
        return candidate;
    }
    return undefined;
  }

  /**
   * A rotation boss begins a call: it holds still for the call's `releaseSeconds`, everyone who sees
   * it is shown the call begin, and its summons come at the release, as many as `perCall` gives for
   * its party then, and one more for each phase entered by the call's start.
   */
  private startCall(monster: MonsterRuntime, call: BossCall, fight: RotationFight): void {
    const at = this.now() + call.releaseSeconds * 1000;
    fight.stillUntil = Math.max(fight.stillUntil, at);
    fight.release = { at, count: byDreamers(call.perCall, partyOf(monster, monster.boss!)) + fight.phases, call };
    this.broadcast({ tag: 'bossMoment', payload: { bossId: monster.id, moment: 'call' } }, monster.sector);
  }

  /**
   * A call's summons leave their points, each set to fly to the boss and feed it. The points are laid round the
   * chamber's center, wherever the boss stands (`callPoints`). None needs checking for ground, since the sector
   * reader refuses a spawn with a point off its sector. A point may lie in a wall, since a summon flies through
   * every body. The first of a fight's first call leaves the point farthest from the boss, any other first a
   * point at random. Against a party of one each further summon leaves the free point nearest the one before,
   * so one dreamer can take them all, and otherwise a free point at random.
   */
  private releaseCall(monster: MonsterRuntime, call: BossCall, fight: RotationFight, count: number): void {
    const free = callPoints(call, monster.area);
    const chosen: Point[] = [];
    while (chosen.length < count && free.length > 0) {
      const previous = chosen.at(-1);
      let index: number;
      if (previous === undefined && fight.firstCall)
        index = free.reduce((best, point, at) => (distance(point, monster.position) > distance(free[best]!, monster.position) ? at : best), 0);
      else if (previous !== undefined && partyOf(monster, monster.boss!) < 2)
        index = free.reduce((best, point, at) => (distance(point, previous) < distance(free[best]!, previous) ? at : best), 0);
      else index = Math.floor(randomUnit(this.random) * free.length);
      chosen.push(free.splice(index, 1)[0]!);
    }
    fight.firstCall = false;
    const record: SummonCall = { moves: call, summons: chosen.length, fed: 0, ended: 0, breakers: new Set() };
    for (const point of chosen) this.summon(monster, call.kind, point).call = record;
  }

  /**
   * A summon's step toward the boss that called it, straight at it through every body at its kind's
   * chase speed, never turned by threat and striking no one. A bound one holds. Within the call's
   * `feedWithinMeters` of the boss it feeds it (`feed`). Every step has a sector under it, since the
   * sector reader holds its point and the boss's chamber to one sector.
   */
  private flyToFeed(monster: MonsterRuntime, call: SummonCall, elapsedSeconds: number): void {
    const boss = monster.summoner!;
    const feedWithin = call.moves.feedWithinMeters;
    if (!rooted(monster)) {
      const away = distance(monster.position, boss.position);
      const stride = Math.min(monster.kind.chaseMetersPerSecond * elapsedSeconds, Math.max(0, away - feedWithin));
      monster.facing = headingFromVector(boss.position.x - monster.position.x, boss.position.z - monster.position.z);
      monster.gait = 'run';
      if (stride > 0) {
        const to = {
          x: monster.position.x + ((boss.position.x - monster.position.x) * stride) / away,
          z: monster.position.z + ((boss.position.z - monster.position.z) * stride) / away,
        };
        this.moveMonster(monster, to, 'run');
      }
    }
    if (distance(monster.position, boss.position) <= feedWithin + EDGE_TOLERANCE) this.feed(monster, boss, call);
  }

  /**
   * A summon reaches its boss and feeds it: the boss gains the call's `healShare` of its health for one and
   * the next `gorged` stack, and the summon leaves the space, its viewers shown whom it fed.
   */
  private feed(monster: MonsterRuntime, boss: MonsterRuntime, call: SummonCall): void {
    call.fed += 1;
    call.ended += 1;
    this.healBoss(boss, call.moves.healShare * boss.kind.health);
    this.setStacks(boss, GORGED_STACKS, this.stacksOf(boss, GORGED_STACKS) + 1);
    this.removeMonster(monster, { fedId: boss.id });
  }

  /**
   * A summon that flew to feed its boss is driven off by `breaker`. `royal-jelly` goes on each
   * standing dreamer within the call's `jellyMeters` of the breaker, the breaker too while standing,
   * and the boss loses its top `gorged` stack. A call whose every summon was driven off costs the
   * boss its `hungerShare` at once, credited to those who drove them off (`harmWithoutBlow`), and puts
   * `hungry` on it.
   */
  private breakSummon(monster: MonsterRuntime, call: SummonCall, breaker: PlayerSlot): void {
    const boss = monster.summoner!;
    call.ended += 1;
    call.breakers.add(breaker.character.id);
    for (const slot of this.players.values()) {
      if (!isFallen(slot) && distance(slot.character.position, breaker.character.position) <= call.moves.jellyMeters)
        this.layWorldEffect(slot, 'royal-jelly', boss.id);
    }
    this.setStacks(boss, GORGED_STACKS, this.stacksOf(boss, GORGED_STACKS) - 1);
    if (call.ended < call.summons || call.fed > 0 || boss.lyingUntil !== undefined) return;
    this.layWorldEffect(boss, 'hungry', boss.id);
    const breakers = [...call.breakers].flatMap((id) => this.players.get(id) ?? []);
    this.harmWithoutBlow(boss, call.moves.hungerShare * boss.healthMax, breakers);
  }

  /** How many of `stacks` the boss holds, by the one effect that stands for that number (`setStacks`). */
  private stacksOf(boss: MonsterRuntime, stacks: readonly EffectId[]): number {
    return stacks.findIndex((effectId) => boss.effects.some((held) => held.effectId === effectId)) + 1;
  }

  /** Gives the boss `count` of `stacks`, at most all of them, drawn and held as the one effect of that number until taken off, and none at none. */
  private setStacks(boss: MonsterRuntime, stacks: readonly EffectId[], count: number): void {
    const next = clamp(count, 0, stacks.length);
    if (next === this.stacksOf(boss, stacks)) return;
    boss.effects = boss.effects.filter((held) => !stacks.includes(held.effectId));
    if (next === 0) this.sendEffects(boss);
    else this.layWorldEffect(boss, stacks[next - 1]!, boss.id);
  }

  /**
   * A rotation boss flings its buds and holds still for the fling's `releaseSeconds`. Each lands
   * toward a standing dreamer it minds (`standingBefore`), a tender first and a Fighter last, a further bud toward
   * one already aimed at `besideDegrees` beside it, either side in turn, and fills the bud's seconds
   * from now, each further bud `staggerSeconds` later. Each beat after the flight is set after its
   * last bud fills.
   */
  private fling(monster: MonsterRuntime, boss: Boss, moves: RotationBossMoves, buds: BossBuds, fight: RotationFight): void {
    const now = this.now();
    fight.stillUntil = Math.max(fight.stillUntil, now + buds.releaseSeconds * 1000);
    const dreamers = this.standingBefore(monster).sort(
      (one, other) => Number(one.character.progression.role === 'fighter') - Number(other.character.progression.role === 'fighter'),
    );
    const flight: BudFlight = { moves: buds, buds: 0, opened: 0 };
    const count = byDreamers(buds.perFling, partyOf(monster, boss)) + fight.phases;
    for (let index = 0; index < count && dreamers.length > 0; index += 1) {
      const toward = dreamers[index % dreamers.length]!.character.position;
      const round = Math.floor(index / dreamers.length);
      const beside = round === 0 ? 0 : (round % 2 === 1 ? 1 : -1) * Math.ceil(round / 2) * buds.besideDegrees;
      const bearing = facingToward(monster.position, toward, monster.facing) + beside;
      const point = this.budPoint(monster, buds, bearing);
      if (point === undefined) continue;
      const totalSeconds = TELEGRAPHS.bud.seconds + flight.buds * buds.staggerSeconds;
      flight.buds += 1;
      this.layCast(monster, boss, { ...point, heading: bearing, kind: 'bud', totalSeconds, harmShare: 0, from: { act: 'bud', flight } });
    }
    const lastFillAt = now + (TELEGRAPHS.bud.seconds + Math.max(0, flight.buds - 1) * buds.staggerSeconds) * 1000;
    for (const beat of moves.beats) {
      if (typeof beat.at !== 'number') fight.pending.push({ at: lastFillAt + beat.at.afterFlight * 1000, beat });
    }
  }

  /**
   * Where a bud flung along `bearing` lands: inside the boss's chamber where a dreamer can stand,
   * between the buds' nearest and farthest reach, as far as it was thrown at random or the nearest
   * point short of that, turned off the bearing by up to 60° where nothing on it is.
   */
  private budPoint(monster: MonsterRuntime, buds: BossBuds, bearing: number): Point | undefined {
    const thrown = buds.nearestMeters + randomUnit(this.random) * (buds.farthestMeters - buds.nearestMeters);
    for (const turn of BUD_TURNS) {
      for (let away = thrown; away >= buds.nearestMeters - EDGE_TOLERANCE; away -= BUD_STEP_METERS) {
        const point = pointAhead(monster.position, bearing + turn, away);
        if (rectContains(monster.area, point) && isClear(this.collision, point, SOMNIO_CONSTANTS.playerRadius)) return point;
      }
    }
    return undefined;
  }

  /**
   * A bud fills. With a dreamer standing inside it opens: it soothes the boss by `sootheShare` of its health
   * for one, credited to those inside (`harmWithoutBlow`), and gives each of them `health` and `balance` from
   * the world, raising no threat. Every bud of its flight opened puts `spent` on the boss for
   * `fullBloomSeconds`. With no one inside it bursts: the boss gains `burstShare` of its health for one back,
   * and a `burstKind` rises at its point, or the nearest free point within the bud, while fewer than
   * `maxStanding` stand. Everyone who sees the boss is shown how it ended.
   */
  private fillBud(monster: MonsterRuntime, cast: BossCast, flight: BudFlight): void {
    const buds = flight.moves;
    const tenders = [...this.players.values()].filter((slot) => !isFallen(slot) && telegraphCovers(TELEGRAPHS.bud.area, cast, slot.character.position));
    this.broadcast({ tag: 'budOutcome', payload: { id: cast.id, outcome: tenders.length > 0 ? 'opened' : 'burst' } }, monster.sector);
    if (tenders.length === 0) {
      this.healBoss(monster, buds.burstShare * monster.kind.health);
      if (this.summonsOf(monster, buds.burstKind) >= buds.maxStanding) return;
      const radius = monsterKind(buds.burstKind).radius;
      const clear = isClear(this.collision, cast, radius) && !this.overlapsEntity(cast, radius);
      const point = clear ? { x: cast.x, z: cast.z } : this.freePointNear(cast, monster.area, TELEGRAPHS.bud.area.radius, radius, 0);
      if (point !== undefined) this.summon(monster, buds.burstKind, point);
      this.updateOvergrown(monster, buds);
      return;
    }
    flight.opened += 1;
    for (const slot of tenders) {
      this.joinBossFight(monster, slot);
      this.heal(undefined, slot, buds.health);
      this.giveBalance(slot, buds.balance);
    }
    this.harmWithoutBlow(monster, buds.sootheShare * monster.kind.health, tenders);
    if (monster.lyingUntil !== undefined || flight.opened < flight.buds) return;
    this.layWorldEffect(monster, 'spent', monster.id, buds.fullBloomSeconds);
    this.broadcast({ tag: 'bossMoment', payload: { bossId: monster.id, moment: 'fullBloom' } }, monster.sector);
  }

  /** Puts `overgrown` on the boss while its buds' `overgrownAt` or more of their `burstKind` stand, and takes it off otherwise. */
  private updateOvergrown(monster: MonsterRuntime, buds: BossBuds): void {
    const overgrown = this.summonsOf(monster, buds.burstKind) >= buds.overgrownAt;
    const holds = monster.effects.some((held) => held.effectId === 'overgrown');
    if (overgrown && !holds) this.layWorldEffect(monster, 'overgrown', monster.id);
    else if (!overgrown && holds) this.endEffects(monster, (held) => held.effectId === 'overgrown');
  }

  /**
   * Harm that reaches a boss with no blow, a share of its health that no effect changes: what a call
   * all driven off costs it, or a bud's soothing. It raises the threat of each of `credited` by an
   * even part of what landed, which counts them among those who fought it, so they share it if it is
   * driven off, and at none it is driven off.
   */
  private harmWithoutBlow(monster: MonsterRuntime, amount: number, credited: readonly PlayerSlot[]): void {
    const landed = Math.min(monster.health, wholeAmount(amount));
    for (const slot of credited) {
      addThreat(monster, slot, landed / credited.length);
      slot.outbox.sendEncoded({ tag: 'landed', payload: { targetId: monster.id, kind: 'harm', amount: landed } }, this.logger);
    }
    monster.health -= landed;
    this.setCondition(monster);
    if (monster.health === 0) this.driveOff(monster);
  }

  /** Health that reaches a boss from its own fight, up to its maximum: a summon feeding it, or a bud bursting. */
  private healBoss(monster: MonsterRuntime, amount: number): void {
    monster.health = Math.min(monster.healthMax, monster.health + wholeAmount(amount));
    this.setCondition(monster);
  }

  /**
   * Puts an effect from the world on its holder, from no dreamer's ability, at rank 1 and for its own
   * seconds unless `seconds` says otherwise, or until taken off for one with none: a state a boss's
   * fight lays. `sourceId` is the boss whose fight laid it, so a heal over time it gives raises no
   * one's threat.
   */
  private layWorldEffect(holder: Holder, effectId: EffectId, sourceId: string, seconds = effectSeconds(effectId, 1)): void {
    const now = this.now();
    const held = heldEffect(effectId, now + seconds * 1000, sourceId, 1, now);
    holder.effects = [...holder.effects.filter((other) => other.effectId !== effectId), held];
    this.sendEffects(holder);
  }

  /**
   * A boss's fight ends, as it gives up or is driven off: its telegraphs end unstruck, the blows it
   * flung strike nobody, every summon
   * of its own still standing crumbles (`dismissMinions`), and it loses every state its fight laid
   * that holds until taken off.
   */
  private endBossFight(monster: MonsterRuntime, boss: Boss): void {
    boss.casts = [];
    boss.rotation = undefined;
    this.flung = this.flung.filter((flung) => flung.monster !== monster);
    this.dismissMinions(monster);
    this.endEffects(monster, (held) => !Number.isFinite(held.endsAt));
  }

  /**
   * The summons the boss brought into its fight crumble with it. Each standing one is gone at once,
   * paying no one and never fallen, and its viewers are sent its `leave` marked `crumbled`. One a
   * dreamer drove off lies as it was.
   */
  private dismissMinions(boss: MonsterRuntime): void {
    for (const minion of this.monsters.values()) {
      if (minion.summoner !== boss || minion.lyingUntil !== undefined) continue;
      this.removeMonster(minion, { crumbled: true });
    }
  }

  /** Takes the nightmare out of the space, and out of the step's moves, and tells everyone who sees it that it left, how it left with it. */
  private removeMonster(monster: MonsterRuntime, ending: Pick<LeaveMessage, 'crumbled' | 'hatched' | 'fedId'> = {}): void {
    this.monsters.delete(monster.id);
    this.moved.delete(monster.id);
    forgetWays(monster);
    this.broadcast({ tag: 'leave', payload: { entityId: monster.id, leftGame: false, ...ending } }, monster.sector);
  }

  /**
   * Of the foes the nightmare may turn on whom `qualifies` accepts at their distance from it, the one
   * highest in its mind (`threatRank`), and the nearest among those standing equally high. A recalled
   * summon is no foe.
   */
  private foremostFoe(monster: MonsterRuntime, qualifies: (foe: Foe, away: number) => boolean): Foe | undefined {
    const now = this.now();
    let foremost: Foe | undefined;
    let bestRank = Number.NEGATIVE_INFINITY;
    let bestAway = Number.POSITIVE_INFINITY;
    for (const foe of [...this.players.values(), ...this.summons.values()]) {
      if ('character' in foe ? leftAlone(foe, now) : foe.recalled) continue;
      const rank = threatRank(monster, idOf(foe)) ?? Number.NEGATIVE_INFINITY;
      const away = distance(monster.position, foePoint(foe));
      if (rank < bestRank || (rank === bestRank && away >= bestAway) || !qualifies(foe, away)) continue;
      foremost = foe;
      bestRank = rank;
      bestAway = away;
    }
    return foremost;
  }

  /**
   * Whether the nightmare evades harm from afar by the dreamer: it does while it walks home evading
   * everything (`evadesAll`), and a confined one whenever they stand where it does not mind them
   * (`minds`), and would not chase them. A blow asks `evadesAll` alone, since the nightmare strikes back at whoever stands
   * in its reach.
   */
  private evades(monster: MonsterRuntime, source: PlayerSlot): boolean {
    return evadesAll(monster) || (confined(monster) && !minds(monster, source));
  }

  /**
   * Whether the nightmare evades what a use by the dreamer does to it: harm from afar as `evades`
   * judges it, a harm over time too, and any other effect while it evades everything. A Cleave's and
   * a Moonstrike's blows ask `blow` instead.
   */
  private evadesUse(monster: MonsterRuntime, does: AbilityDeed, source: PlayerSlot): boolean {
    switch (does.kind) {
      case 'harm':
        return this.evades(monster, source);
      case 'effect':
        return effect(does.effectId).harmPerSecond === undefined ? evadesAll(monster) : this.evades(monster, source);
      case 'strike':
      case 'leap':
      case 'steady':
      case 'heal':
      case 'calm':
      case 'sharedHeal':
      case 'mendingBlow':
      case 'callShade':
      case 'recallShade':
        return false;
    }
  }

  /**
   * Drops from the nightmare's table every dreamer no longer in the space, fallen, or unseen, every
   * summon gone or recalled, and for a confined one also each it does not mind (`minds`); a Challenge it holds
   * runs on until it ends.
   */
  private forgetThreat(monster: MonsterRuntime): void {
    for (const id of monster.threat.keys()) {
      const foe = this.players.get(id) ?? this.summons.get(id);
      const gone = foe === undefined || ('character' in foe ? isFallen(foe) || unseen(foe) : foe.recalled);
      if (gone || (confined(monster) && !minds(monster, foe))) monster.threat.delete(id);
    }
  }

  /**
   * A step of the nightmare after the foe it chases, by the way it finds to them inside its leash, counted
   * from `from`, or inside its area where it is confined. Without one it goes as near as it can, and they
   * are cut off from it (`isCutOff`).
   */
  private chase(monster: MonsterRuntime, foe: Foe, from: Point, elapsedSeconds: number): void {
    const errand = { to: idOf(foe), goal: foePoint(foe), reach: reachDistance(monster.kind.radius), within: huntingGround(monster, from) };
    this.walkWay(monster, errand, elapsedSeconds, { gait: slowed(monster) ? 'jog' : 'run' });
    const arrives = monster.course === undefined || monster.course.arrives;
    if (arrives === true) {
      monster.cutOff.delete(errand.to);
      monster.cutOffSince = undefined;
    } else if (arrives === false) {
      monster.cutOff.set(errand.to, { at: errand.goal, soughtAt: this.now(), sought: false });
      monster.cutOffSince ??= this.now();
    }
  }

  /** Forgets whether any nightmare has a way to a foe who left the space, so none of its searches for one is run. */
  private forgetWaysTo(id: string): void {
    for (const monster of this.monsters.values()) {
      monster.cutOff.delete(id);
      if (monster.course?.to === id) monster.course = undefined;
    }
  }

  /**
   * Whether the nightmare found no way to the foe, and has found none since. It looks again once they have
   * moved, or after a while, but for whom it is after now, whose way `chase` looks for.
   */
  private isCutOff(monster: MonsterRuntime, foe: Foe): boolean {
    const id = idOf(foe);
    const cutOff = monster.cutOff.get(id);
    if (cutOff === undefined) return false;
    const goal = foePoint(foe);
    const seconds = (this.now() - cutOff.soughtAt) / 1000;
    const moved = distance(cutOff.at, goal) > CUT_OFF_MOVED_METERS && seconds >= CUT_OFF_AGAIN_SECONDS;
    if (monster.course?.to === id || cutOff.sought || !(moved || seconds >= CUT_OFF_STILL_SECONDS)) return true;
    const within = huntingGround(monster, monster.phase.at === 'fight' ? monster.phase.from : monster.position);
    cutOff.sought = true;
    this.ways.ask(
      monster,
      () => (monster.cutOff.get(id) === cutOff ? { to: id, goal, reach: reachDistance(monster.kind.radius), within } : undefined),
      ({ reached }) => {
        if (reached) monster.cutOff.delete(id);
        else monster.cutOff.set(id, { at: goal, soughtAt: this.now(), sought: false });
      },
    );
    return true;
  }

  /**
   * A step of the nightmare on its errand, by its course (`Ways.lead`): straight at the goal by
   * `stepToward` where the world leaves that clear, else to the course's next point. One whose course does
   * not come to the goal stands where it ends, facing the goal. While its course is still sought it heads
   * straight on, unless it `waits`, and one that goes `allTheWay` or not at all takes no step on a course that
   * does not come to the goal. Reports whether it moved.
   */
  private walkWay(
    monster: MonsterRuntime,
    errand: Errand,
    elapsedSeconds: number,
    {
      straightOnly = false,
      waits = false,
      allTheWay = false,
      gait = 'run',
    }: { straightOnly?: boolean; waits?: boolean; allTheWay?: boolean; gait?: Gait } = {},
  ): boolean {
    const { goal, reach } = errand;
    if (distance(monster.position, goal) <= reach) {
      monster.course = undefined;
      return false;
    }
    const course = this.ways.lead(monster, errand);
    if ((waits && course.arrives === undefined) || (allTheWay && course.arrives === false)) return false;
    const next = course.points[0];
    // Held up by a crowd, it waits for its next point to come free rather than milling behind them.
    if (next !== undefined) return this.stepToward(monster, next, elapsedSeconds, 0, straightOnly || this.ways.heldUp(course), gait);
    if (course.arrives !== false) return this.stepToward(monster, goal, elapsedSeconds, reach, straightOnly, gait);
    monster.facing = facingToward(monster.position, goal, monster.facing);
    return false;
  }

  /**
   * A step of the nightmare's way home. Once it has come no nearer along it for a while it holds, trying
   * only the straight step, and sets out again once that is free. While its way is still sought it waits.
   */
  private walkHome(monster: MonsterRuntime, elapsedSeconds: number): void {
    const now = this.now();
    const resting = now - monster.homeBestAt >= HOME_PROGRESS_SECONDS * 1000;
    const moved = this.walkWay(monster, errandTo('home', monster, monster.home), elapsedSeconds, { straightOnly: resting, waits: true });
    const { course } = monster;
    if (course !== undefined && course.arrives === undefined) {
      monster.homeBestAt = now;
      return;
    }
    const away = course === undefined ? distance(monster.position, monster.home) : metersLeft(monster.position, course);
    const neared = away <= monster.homeBest - HOME_PROGRESS_METERS;
    if (neared) monster.homeNearedAt = now;
    if (neared || (moved && resting)) {
      monster.homeBest = away;
      monster.homeBestAt = now;
    }
  }

  /**
   * One step toward `goal`, ending no nearer than `stopWithin` less the stop slack. Reports whether
   * it moved. When the straight step is blocked and `straightOnly` is unset, it tries headings turned
   * off the bearing, every angle on the side it last turned to before any on the other. A confined
   * one, and one wandering, keeps to its area. It steps round every body, the fallen too, but for those
   * `bodiesAround` leaves out. A step that leaves its overlap with the bodies no deeper is never refused for them. At its area's edge or
   * corner, though, every candidate can still deepen it, and then it stays. It faces its bearing to
   * `goal` even when blocked, except within `stopWithin` of it, where it does not turn. It runs at
   * its kind's chase speed and walks or jogs at its stroll speed, and a step it takes records its `gait`.
   */
  private stepToward(monster: MonsterRuntime, goal: Point, elapsedSeconds: number, stopWithin: number, straightOnly: boolean, gait: Gait = 'run'): boolean {
    const from = monster.position;
    const away = distance(from, goal);
    if (away <= stopWithin) return false;
    const bearing = headingFromVector(goal.x - from.x, goal.z - from.z);
    monster.facing = bearing;
    const metersPerSecond = gait === 'run' ? monster.kind.chaseMetersPerSecond : monster.kind.strollMetersPerSecond;
    const stride = Math.min(metersPerSecond * elapsedSeconds, away - Math.max(0, stopWithin - STOP_SLACK));
    if (stride <= 0) return false;
    const keepsToArea = confined(monster) || monster.phase.at === 'wander';
    const end = this.stepEnd(
      this.collisionFor(monster.kind),
      monster,
      goal,
      stride,
      monster.kind.radius,
      this.bodiesAround(monster, STEP_BODIES_METERS),
      keepsToArea ? monster.area : undefined,
      straightOnly,
    );
    if (end === undefined) return false;
    this.moveMonster(monster, end, gait);
    return true;
  }

  /** Stands the nightmare at `to` at the gait it came by, in the sector that holds it. */
  private moveMonster(monster: MonsterRuntime, to: Point, gait: Gait): void {
    const previous = monster.sector;
    monster.position = to;
    monster.gait = gait;
    monster.sector = sectorAt(this.space, to)!.name;
    if (monster.sector !== previous) this.entityChangedSector(this.monsterEntity(monster), previous, monster.sector);
  }

  /**
   * Where a walker's step of `stride` toward `goal` ends: straight on where that is legal, else, unless
   * `straightOnly`, along a heading turned off the bearing, every angle on the side it last turned to
   * before any on the other, which it then keeps turning to. Each step is legal for its body against
   * the world, the NPCs, and `bodies`, and, with an `area`, keeps inside it. `undefined` where none is.
   */
  private stepEnd(
    collision: SpaceCollision,
    walker: { position: Point; steerSide: 1 | -1 },
    goal: Point,
    stride: number,
    radius: number,
    bodies: readonly Body[],
    area: Rect | undefined,
    straightOnly: boolean,
  ): Point | undefined {
    const from = walker.position;
    const away = distance(from, goal);
    const bearing = headingFromVector(goal.x - from.x, goal.z - from.z);
    const legal = (end: Point): boolean =>
      (area === undefined || rectContains(area, end, EDGE_TOLERANCE)) &&
      isLegalMove(collision, from, end, radius, this.npcBodies) &&
      !bodiesBlock(from, end, radius, bodies);
    const straight = stride === away ? goal : { x: from.x + ((goal.x - from.x) * stride) / away, z: from.z + ((goal.z - from.z) * stride) / away };
    if (legal(straight)) return straight;
    if (straightOnly) return undefined;
    for (const side of [walker.steerSide, walker.steerSide === 1 ? -1 : 1] as const) {
      for (const degrees of STEER_DEGREES) {
        const turned = pointAhead(from, bearing + side * degrees, stride);
        if (!legal(turned)) continue;
        walker.steerSide = side;
        return turned;
      }
    }
    return undefined;
  }

  /**
   * Every body a nightmare or a summon steps round: each dreamer, fallen or standing, and every
   * nightmare not driven off other than `monster`, those further than `meters` from it left out. A penned
   * one may stand in the only way out of its pen, so it is in nobody's way but its own kind's. Those do step
   * round it, since a dreamer may lead another to the same pen. A summon blocks no one.
   */
  private bodiesAround(monster?: MonsterRuntime, meters = Number.POSITIVE_INFINITY): Body[] {
    const bodies: Body[] = [];
    const inTheWay = ({ lyingUntil, phase, kindId }: MonsterRuntime): boolean =>
      lyingUntil === undefined && (phase.at !== 'penned' || kindId === monster?.kindId);
    const near = ({ x, z }: Point): boolean =>
      monster === undefined || (Math.abs(x - monster.position.x) <= meters && Math.abs(z - monster.position.z) <= meters);
    for (const { character } of this.players.values()) {
      if (near(character.position)) bodies.push({ x: character.position.x, z: character.position.z, radius: SOMNIO_CONSTANTS.playerRadius });
    }
    for (const other of this.monsters.values()) {
      if (other !== monster && inTheWay(other) && near(other.position)) {
        bodies.push({ x: other.position.x, z: other.position.z, radius: other.kind.radius });
      }
    }
    return bodies;
  }

  /** The bodies that never step aside: the fallen, and every nightmare not lying that stays where it is, as an egg and a rotation boss do. */
  private stillBodies(): Body[] {
    const bodies: Body[] = [];
    for (const slot of this.players.values()) if (isFallen(slot)) bodies.push({ ...slot.character.position, radius: SOMNIO_CONSTANTS.playerRadius });
    for (const monster of this.monsters.values()) {
      const stays = monster.kind.chaseMetersPerSecond === 0 || stationary(monster);
      if (monster.lyingUntil === undefined && stays) bodies.push({ ...monster.position, radius: monster.kind.radius });
    }
    return bodies;
  }

  /** Each summon's step, in the order they were called, its move sent with the next batch. */
  private runSummons(elapsedSeconds: number): void {
    for (const summon of this.summons.values()) {
      const { position, facing } = summon;
      this.runSummon(summon, elapsedSeconds);
      if (this.summons.get(summon.id) !== summon || (summon.position === position && summon.facing === facing)) continue;
      this.moved.set(summon.id, {
        sector: summon.sector,
        move: { id: summon.id, x: summon.position.x, z: summon.position.z, facing: summon.facing, gait: summon.gait },
      });
    }
  }

  /**
   * One summon's step. It fights what `summonFoe` finds: it runs at it by a nightmare's steps, leaps
   * to it as Leaping Shade allows, and strikes it once in reach. With nothing to fight it runs back
   * beside its owner, and left more than `catchUpMeters` behind it stands beside them at once. Outside
   * a fight, its owner's or its own, it heals whole over `healSeconds`.
   */
  private runSummon(summon: SummonRuntime, elapsedSeconds: number): void {
    const now = this.now();
    const owner = this.players.get(summon.ownerId)!;
    const foe = this.summonFoe(summon, owner);
    if (foe?.id !== summon.foeId) {
      const ward = this.setBonusesFor(owner).shadeWard;
      if (summon.foeId === undefined && foe !== undefined && ward > 0) this.applyEffect(summon, 'warded', 1, owner, { shield: ward });
      summon.foeId = foe?.id;
      if (foe !== undefined && foe.id === owner.target) this.leapingShade(summon, owner, foe);
    }
    if (foe !== undefined) {
      const body = { ...foe.position, radius: foe.kind.radius };
      this.stepSummon(summon, foe.position, elapsedSeconds, reachDistance(foe.kind.radius));
      if (reaches(summon.position, body)) {
        summon.facing = facingToward(summon.position, foe.position, summon.facing);
        if (now >= summon.strikeReadyAt) this.summonStrikes(summon, owner, foe);
      }
    } else if (distance(summon.position, owner.character.position) > PATHS.shade.catchUpMeters) {
      this.placeSummon(summon, this.besidePoint(owner));
    } else {
      this.stepSummon(summon, owner.character.position, elapsedSeconds, PATHS.shade.besideMeters);
    }
    if (summon.health < summon.healthMax && !this.inFight(owner)) {
      summon.health = Math.min(summon.healthMax, summon.health + (summon.healthMax * elapsedSeconds) / PATHS.shade.healSeconds);
      this.setCondition(summon);
      this.sendSummonVitals(summon);
    }
  }

  /**
   * What the summon fights: nothing while recalled, else its owner's target once the owner has acted
   * on it, else the nearest nightmare holding the owner or the summon on its table. It never begins
   * a fight its owner has not. A nightmare lying or walking home evading is nothing it fights.
   */
  private summonFoe(summon: SummonRuntime, owner: PlayerSlot): MonsterRuntime | undefined {
    if (summon.recalled) return undefined;
    const fights = (monster: MonsterRuntime): boolean => monster.lyingUntil === undefined && !evadesAll(monster);
    const ownerId = owner.character.id;
    const target = owner.target === undefined ? undefined : this.monsters.get(owner.target);
    if (target !== undefined && fights(target) && target.fought.has(ownerId)) return target;
    let nearest: MonsterRuntime | undefined;
    for (const monster of this.monsters.values()) {
      if (!fights(monster) || !(monster.threat.has(ownerId) || monster.threat.has(summon.id))) continue;
      if (nearest === undefined || distance(monster.position, summon.position) < distance(nearest.position, summon.position)) nearest = monster;
    }
    return nearest;
  }

  /**
   * The summon's strike at the nightmare it has reached, a swing's chance to land. One that lands
   * harms it by the summon's harm at its owner's level (`darkHarm`), raising the summon's threat, twice
   * over with Defiant Shade, and crediting the owner. Giving Shade gives the owner Spirit for it.
   */
  private summonStrikes(summon: SummonRuntime, owner: PlayerSlot, monster: MonsterRuntime): void {
    summon.strikeReadyAt = this.now() + PATHS.shade.strikeSeconds * 1000;
    monster.answerDue.add(summon.id);
    const hit = randomUnit(this.random) < COMBAT.hitChance;
    this.broadcast({ tag: 'blow', payload: { attackerId: summon.id, targetId: monster.id, hit } }, summon.sector);
    if (!hit) return;
    const talents = buildOf(owner).talents;
    const threat = takenRank(talents, 'defiant-shade') >= 1 ? PATHS.defiantShadeThreat : 1;
    const bonuses = this.setBonusesFor(owner);
    const first = `shade:${owner.character.id}`;
    const share = bonuses.shadeHarm * (monster.firsts.has(first) ? 1 : bonuses.shadeFirstStrike);
    monster.firsts.add(first);
    this.harmNightmare(monster, PATHS.shade.damage * darkHarm(owner.character.progression.level) * share, owner, { threat, striker: summon });
    if (takenRank(talents, 'giving-shade') >= 1) this.giveSpirit(owner, PATHS.givingShadeSpirit);
  }

  /**
   * Leaping Shade: the summon leaps into contact with its owner's target, newly its foe, from as
   * far as its rank allows, center to center, over a clear line.
   */
  private leapingShade(summon: SummonRuntime, owner: PlayerSlot, foe: MonsterRuntime): void {
    const rank = rankOf(owner, 'leaping-shade');
    if (rank === 0 || distance(summon.position, foe.position) > scaled(PATHS.leapingShadeMeters, rank)) return;
    const landing = leapEnd(
      { ...summon.position, radius: SOMNIO_CONSTANTS.playerRadius },
      { ...foe.position, radius: foe.kind.radius },
      Number.POSITIVE_INFINITY,
    );
    if (straightLegClear(this.collision, summon.position, landing, this.npcBodies, SOMNIO_CONSTANTS.playerRadius)) this.placeSummon(summon, landing);
  }

  /** A step of the summon toward `goal` at a dreamer's run, by a nightmare's steps round every dreamer and every nightmare neither driven off nor penned, stopping `stopWithin` of it. */
  private stepSummon(summon: SummonRuntime, goal: Point, elapsedSeconds: number, stopWithin: number): void {
    const away = distance(summon.position, goal);
    if (away <= stopWithin) return;
    summon.facing = facingToward(summon.position, goal, summon.facing);
    const stride = Math.min(gaitMetersPerSecond('run') * elapsedSeconds, away - Math.max(0, stopWithin - STOP_SLACK));
    if (stride <= 0) return;
    const end = this.stepEnd(this.collision, summon, goal, stride, SOMNIO_CONSTANTS.playerRadius, this.bodiesAround(), undefined, false);
    if (end === undefined) return;
    summon.gait = 'run';
    this.placeSummon(summon, end);
  }

  /** Moves the summon to the point, telling whoever its sector change shows or hides it to. */
  private placeSummon(summon: SummonRuntime, to: Point): void {
    const previous = summon.sector;
    summon.position = to;
    summon.sector = sectorAt(this.space, to)!.name;
    if (summon.sector !== previous) this.entityChangedSector(this.summonEntity(summon), previous, summon.sector);
  }

  /**
   * Where a summon stands beside the dreamer: the first point behind them and round, `besideMeters` off, where it
   * can stand, else further off, since a dreamer goes between things too close for it, else their own point.
   */
  private besidePoint(owner: PlayerSlot): Point {
    const { position, facing } = owner.character;
    for (const ring of [1, 2, 3]) {
      for (let turn = 0; turn < 8; turn += 1) {
        const heading = facing + 180 + (turn % 2 === 0 ? 1 : -1) * Math.ceil(turn / 2) * 45;
        const point = pointAhead(position, heading, ring * PATHS.shade.besideMeters);
        if (sectorAt(this.space, point) !== undefined && canStand(this.collision, point, this.npcBodies, SOMNIO_CONSTANTS.playerRadius)) return point;
      }
    }
    return { ...position };
  }

  /** Call Shade: the dreamer's Shade comes beside them, with its share of their maximum Health, and everyone who sees it is shown it. */
  private callShade(owner: PlayerSlot): void {
    const position = this.besidePoint(owner);
    const healthMax = Math.round(PATHS.shade.healthShare * owner.character.energy.healthMax);
    const summon: SummonRuntime = {
      id: summonEntityId(owner.character.id),
      ownerId: owner.character.id,
      sector: sectorAt(this.space, position)!.name,
      position,
      facing: owner.character.facing,
      gait: 'walk',
      health: healthMax,
      healthMax,
      condition: 'hale',
      strikeReadyAt: this.now(),
      effects: [],
      steerSide: 1,
      recalled: false,
      foeId: undefined,
      sentHealth: undefined,
    };
    this.summons.set(summon.id, summon);
    this.broadcast({ tag: 'entity', payload: this.summonEntity(summon) }, summon.sector);
    this.sendSummonVitals(summon);
  }

  /**
   * Recall Shade: the dreamer's Shade leaves every nightmare's table and fights nothing until they
   * next act on a nightmare (`actsOnNightmare`), running back to their side. Parting Grip holds each
   * nightmare that held it where it stands for its seconds.
   */
  private recallShade(owner: PlayerSlot): void {
    const summon = this.summons.get(summonEntityId(owner.character.id))!;
    const grip = rankOf(owner, 'parting-grip');
    for (const monster of this.monsters.values()) {
      if (!monster.threat.delete(summon.id)) continue;
      monster.answerDue.delete(summon.id);
      if (grip > 0 && monster.lyingUntil === undefined && !evadesAll(monster)) {
        this.layWorldEffect(monster, 'bound', owner.character.id, scaled(PATHS.partingGripSeconds, grip));
      }
    }
    summon.recalled = true;
    summon.foeId = undefined;
  }

  /** A dreamer acts on a nightmare, by a blow or an ability: a recalled summon of theirs fights again. */
  private actsOnNightmare(owner: PlayerSlot): void {
    const summon = this.summons.get(summonEntityId(owner.character.id));
    if (summon !== undefined) summon.recalled = false;
  }

  /** Shared Ward: a Ward the Shadecaller puts on themselves shields their Shade too, for its rank's share of what the Ward holds. */
  private sharedWard(owner: PlayerSlot, rank: number): void {
    const shared = rankOf(owner, 'shared-ward');
    const summon = this.summons.get(summonEntityId(owner.character.id));
    const ward = owner.effects.find((held) => held.effectId === 'warded');
    if (shared === 0 || summon === undefined || ward?.shield === undefined) return;
    this.applyEffect(summon, 'warded', rank, owner, { shield: ward.shield * scaled(PATHS.sharedWardShare, shared) });
  }

  /**
   * The one way harm reaches a summon. It lands by the effects the nightmare and the summon hold, and
   * a shield the summon holds takes what it can first. Its owner is told its health, and at none it falls.
   */
  private harmSummon(summon: SummonRuntime, amount: number, source: MonsterRuntime): void {
    const { landed } = this.shieldedHit(summon, amount, source);
    if (landed === 0) return;
    summon.health = Math.max(0, summon.health - landed);
    this.setCondition(summon);
    this.sendSummonVitals(summon);
    if (summon.health === 0) this.summonFalls(summon);
  }

  /**
   * The summon falls: the threat each nightmare held against it passes to its owner, Last Farewell
   * Weakens every standing nightmare within its meters of it, center to center, and it is gone. Its
   * owner may call it again after `callAgainSeconds`, sooner by their set (`shadeCallSooner`), which a
   * `cooldowns` frame tells them.
   */
  private summonFalls(summon: SummonRuntime): void {
    const owner = this.players.get(summon.ownerId)!;
    const ownerId = owner.character.id;
    for (const monster of this.monsters.values()) {
      const held = monster.threat.get(summon.id);
      if (held !== undefined) monster.threat.set(ownerId, (monster.threat.get(ownerId) ?? 0) + held);
    }
    const farewell = rankOf(owner, 'last-farewell');
    if (farewell > 0) {
      for (const monster of this.monsters.values()) {
        if (monster.lyingUntil !== undefined || evadesAll(monster) || distance(monster.position, summon.position) > PATHS.lastFarewell.meters) continue;
        this.applyEffect(monster, 'weakened', 1, owner, { seconds: scaled(PATHS.lastFarewell.seconds, farewell) });
      }
    }
    this.removeSummon(summon);
    const seconds = PATHS.shade.callAgainSeconds - this.setBonusesFor(owner).shadeCallSooner;
    owner.readyAt = { ...owner.readyAt, 'call-shade': this.now() + seconds * 1000 };
    owner.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(owner) }, this.logger);
  }

  /** Takes the dreamer's summon, if they have one, out of the space (`removeSummon`). */
  private dismissSummon(owner: PlayerSlot): void {
    const summon = this.summons.get(summonEntityId(owner.character.id));
    if (summon !== undefined) this.removeSummon(summon);
  }

  /** Takes the summon out of the space and off every nightmare's table, and tells everyone who sees it. */
  private removeSummon(summon: SummonRuntime): void {
    this.summons.delete(summon.id);
    this.moved.delete(summon.id);
    this.forgetWaysTo(summon.id);
    for (const monster of this.monsters.values()) {
      monster.threat.delete(summon.id);
      monster.answerDue.delete(summon.id);
    }
    this.broadcast({ tag: 'leave', payload: { entityId: summon.id, leftGame: false } }, summon.sector);
  }

  /** Sends the summon's owner its health share, to two decimals, whenever it changes, whomever they target. */
  private sendSummonVitals(summon: SummonRuntime): void {
    const health = this.healthShare(summon.id);
    if (health === summon.sentHealth) return;
    summon.sentHealth = health;
    this.players.get(summon.ownerId)!.outbox.sendEncoded({ tag: 'vitals', payload: { entityId: summon.id, health } }, this.logger);
  }

  /** Whom a nightmare after the foe strikes at: the foe, or their Shade where it alone stands in the body's reach, since a Shade stands before its dreamer. */
  private shadeBefore(foe: Foe, body: Body): Foe {
    if (reaches(foePoint(foe), body)) return foe;
    const shade = this.summons.get(summonEntityId(idOf(foe)));
    return shade !== undefined && !shade.recalled && reaches(shade.position, body) ? shade : foe;
  }

  /** The boss flings its blow at a foe beyond its reach, which everyone who sees its sector is told, landing by the distance between them now. */
  private flingBlow(monster: MonsterRuntime, target: Foe, flings: FlungBlow): void {
    const seconds = flungSeconds(flings, distance(monster.position, foePoint(target)));
    this.flung.push({ monster, target, landsAt: this.now() + seconds * 1000 });
    this.broadcast({ tag: 'blowFlung', payload: { attackerId: monster.id, targetId: idOf(target), seconds } }, monster.sector);
  }

  /**
   * Each flung blow that has arrived strikes its foe wherever they stand by then, as a strike in reach does.
   * One whose foe left the space, or whom nightmares leave alone by then, strikes nobody.
   */
  private landFlungStrikes(): void {
    const now = this.now();
    const arrived = this.flung.filter(({ landsAt }) => landsAt <= now);
    this.flung = this.flung.filter(({ landsAt }) => landsAt > now);
    for (const { monster, target } of arrived) {
      const there =
        'character' in target
          ? this.players.get(idOf(target)) === target && !leftAlone(target, now)
          : this.summons.get(target.id) === target && !target.recalled;
      if (there) this.strike(monster, target);
    }
  }

  /**
   * A nightmare's strike at a dreamer it has reached, or whom its flung blow has. Guard lowers its chance, and a miss reads as
   * blocked, parried, or dodged, only when the dreamer faces it (`facesStrike`). A hit takes health
   * and a little balance. Hit or miss, it ends their pose once the harm has been sent, so their `posture` comes last. A strike at a
   * summon lands by the nightmare's own chance, since a summon has no footing, and harms it (`harmSummon`).
   */
  private strike(monster: MonsterRuntime, target: Foe): void {
    if (!('character' in target)) {
      const hit = randomUnit(this.random) < monster.kind.hitChance;
      this.broadcast({ tag: 'blow', payload: { attackerId: monster.id, targetId: target.id, hit } }, target.sector);
      if (hit) this.harmSummon(target, monster.kind.damage * harmGrowth(monster), monster);
      return;
    }
    const sidestepped = target.sidesteps > 0;
    if (sidestepped) target.sidesteps -= 1;
    const faced = facesStrike(target.character.position, target.character.facing, monster.position);
    const hit = !sidestepped && randomUnit(this.random) < strikeChance(monster.kind, this.statsFor(target), effectIds(target), faced);
    const blow: BlowMessage = { attackerId: monster.id, targetId: target.character.id, hit };
    this.broadcast({ tag: 'blow', payload: blow }, target.sector, target.character.id);
    const talents = buildOf(target).talents;
    if (hit) {
      const crit = randomUnit(this.critRandom) < nightmareCritChance(monster.kind.level, target.character.progression.level, effectIds(target));
      this.harmDreamer(target, monster.kind.damage * harmGrowth(monster), monster.kind.balanceDamage, monster, { crit, blow });
      if (takenRank(talents, 'dig-in') >= 1 && target.effects.some((held) => held.effectId === 'braced')) this.giveSpirit(target, PATHS.digInSpirit);
    } else {
      const avoided = avoidanceOf(target.inventory.equipped, faced);
      target.outbox.sendEncoded({ tag: 'blow', payload: avoided === undefined ? blow : { ...blow, avoided } }, this.logger);
      if (takenRank(talents, 'riposte') >= 1) target.swingReadyAt = Math.min(target.swingReadyAt, this.now());
      target.footing = footingAfterBlow(target.footing, blow, target.character.id, false, talents);
    }
    this.endPose(target);
  }

  /**
   * The one way harm reaches a dreamer. It lands as `shieldedHit` judges it, twice over as a critical
   * strike, and takes a little balance besides, unless a shield took all of it. The dreamer alone is
   * told what landed: on their own copy of the `blow` that struck them, or by a `landed` frame where
   * no blow did, as a boss's move or the share Stand Between takes. The health it took joins their wounds, at the
   * lowest level of the nightmares that took them. Harm that takes the last of their health is the
   * only way a dreamer falls, remembering the level of the nightmare that felled them, and a fall
   * ends every heal over time they hold and wears their gear (`WEAR.fall`). Harm to one who already
   * lies fallen, as the rest of a strike that felled them, is no second fall. The fall moves them back
   * to the middle of where their body lies (`fallenLanding`), off their seat's exit for a seated one.
   */
  private harmDreamer(
    target: PlayerSlot,
    amount: number,
    balanceAmount: number,
    source: MonsterRuntime,
    { between = true, crit = false, blow }: { between?: boolean; crit?: boolean; blow?: BlowMessage } = {},
  ): void {
    this.wallSoftens(target);
    const guardian = between ? this.standingBetween(target) : undefined;
    const taken = guardian === undefined ? 0 : PATHS.standBetween.sharePerRank * rankOf(guardian, 'stand-between');
    if (guardian !== undefined) this.harmDreamer(guardian, amount * taken, 0, source, { between: false, crit });
    const share = (1 - taken) * (standsFast(target) ? PATHS.standFast.harmTaken : 1);
    const shielded = this.shieldedHit(target, (crit ? criticalAmount(amount, 'harm') : amount) * share, source);
    const landed = this.lastStand(target, shielded.landed);
    const inYourPlace = landed > 0 && this.inYourPlace(target, landed);
    const landing: Landing = inYourPlace ? { landed: 0, absorbed: shielded.absorbed + landed, crit } : { landed, absorbed: shielded.absorbed, crit };
    target.outbox.sendEncoded(
      blow === undefined
        ? { tag: 'landed', payload: { targetId: target.character.id, kind: 'harm', ...harmTold(landing) } }
        : { tag: 'blow', payload: { ...blow, ...harmTold(landing) } },
      this.logger,
    );
    this.breakHandling(target);
    if (landed === 0 || inYourPlace) return;
    const energy = target.character.energy;
    const { wounds } = target;
    const lost = Math.min(landed, energy.healthCurrent);
    const level = wounds === undefined ? source.kind.level : Math.min(wounds.level, source.kind.level);
    target.wounds = { health: (wounds?.health ?? 0) + lost, level };
    this.setEnergy(target, {
      ...energy,
      healthCurrent: Math.max(0, energy.healthCurrent - landed),
      balanceCurrent: Math.max(0, energy.balanceCurrent - balanceAmount),
    });
    const quarter = PATHS.lastLight.below * energy.healthMax;
    if (energy.healthCurrent >= quarter && target.character.energy.healthCurrent < quarter) this.lastLight(target);
    if (energy.healthCurrent === 0 || !isFallen(target)) return;
    target.felledLevel = source.kind.level;
    this.dismissSummon(target);
    // Off the seat first: a dreamer raised inside the seat's collider could not move.
    target.stoodOnto = this.standOffSeat(target);
    const { position, facing } = target.character;
    this.placePlayer(target, fallenLanding(this.collision, this.npcsInWalk, position, facing, target.character.people), facing);
    this.fallenChanged();
    this.endOffer(target, 'didNotTake');
    const held = this.heldBy(target.character.id);
    if (held !== undefined) this.releaseHeld(held);
    // Falling switches slot 1 off here and on their client alike, with no frame between them.
    target.engaged = false;
    this.breakChannel(target);
    this.breakChannelsOn(target);
    this.endEffects(target, (held) => effect(held.effectId).healthPerSecond !== undefined);
    this.changeInventory(target, wornBy(target.inventory, WEAR.fall));
    const quests = withFall(target.character.quests);
    if (quests !== target.character.quests) this.updateQuests(target, quests);
    // Their client stops reporting at once and may have predicted a little past the last accepted position, and is told where their body lies.
    this.snapBack(target);
  }

  /** A blow at a dreamer under a Shieldbearer's Shield Wall readies that Shieldbearer's Shield Wall sooner by their set (`wallSoftenSeconds`). */
  private wallSoftens(target: PlayerSlot): void {
    const wall = target.effects.find((held) => held.effectId === 'shield-walled');
    const shieldbearer = wall === undefined ? undefined : this.players.get(wall.sourceId);
    const seconds = shieldbearer === undefined ? 0 : this.setBonusesFor(shieldbearer).wallSoftenSeconds;
    if (shieldbearer === undefined || seconds === 0 || (shieldbearer.readyAt['shield-wall'] ?? 0) <= this.now()) return;
    this.readySooner(shieldbearer, 'shield-wall', seconds);
    shieldbearer.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(shieldbearer) }, this.logger);
  }

  /**
   * The Shieldbearer who takes part of a harm done to the dreamer in their place (Stand Between):
   * the standing one of Stand Between within its meters of them, center to center, of the highest
   * rank, the nearer of two alike, never the dreamer themselves.
   */
  private standingBetween(target: PlayerSlot): PlayerSlot | undefined {
    let best: { slot: PlayerSlot; rank: number; away: number } | undefined;
    for (const slot of this.players.values()) {
      if (slot === target || isFallen(slot) || buildOf(slot).spec !== 'fighter-tank') continue;
      const rank = rankOf(slot, 'stand-between');
      const away = distance(slot.character.position, target.character.position);
      if (rank === 0 || away > PATHS.standBetween.meters) continue;
      if (best === undefined || rank > best.rank || (rank === best.rank && away < best.away)) best = { slot, rank, away };
    }
    return best?.slot;
  }

  /**
   * The harm that lands of `landed` once Last Stand has its say: a blow that would fell a dreamer of
   * Last Stand, ready, leaves them 1 Health instead and raises Shield Wall round them, and Last Stand
   * is ready again only after its seconds.
   */
  private lastStand(target: PlayerSlot, landed: number): number {
    const health = target.character.energy.healthCurrent;
    const now = this.now();
    if (landed < health || health <= 1 || rankOf(target, 'last-stand') === 0) return landed;
    if (now < (target.talentReadyAt['last-stand'] ?? now)) return landed;
    target.talentReadyAt = { ...target.talentReadyAt, 'last-stand': now + PATHS.lastStandSeconds * 1000 };
    this.broadcast({ tag: 'ability', payload: { entityId: target.character.id, abilityId: 'shield-wall' } }, target.sector);
    this.deed(target, 'shield-wall', 1, this.bodiesRound(target, abilityAt('shield-wall', buildOf(target).talents)));
    return health - 1;
  }

  /**
   * In Your Place: a blow that would fell a Shadecaller of it fells their Shade instead, while it
   * stands within its meters of them, center to center. Answers whether the Shade took it.
   */
  private inYourPlace(target: PlayerSlot, landed: number): boolean {
    const shade = this.summons.get(summonEntityId(target.character.id));
    if (shade === undefined || landed < target.character.energy.healthCurrent || rankOf(target, 'in-your-place') === 0) return false;
    if (distance(shade.position, target.character.position) > PATHS.inYourPlaceMeters) return false;
    shade.health = 0;
    this.setCondition(shade);
    this.summonFalls(shade);
    return true;
  }

  /**
   * Last Light: as a dreamer falls below a quarter of their Health, each standing Moonblade of Last
   * Light within its meters of them, center to center, ready, has Moonstrike ready at once, and Last
   * Light again only after its seconds.
   */
  private lastLight(hurt: PlayerSlot): void {
    const now = this.now();
    for (const slot of this.players.values()) {
      if (isFallen(slot) || rankOf(slot, 'last-light') === 0) continue;
      if (distance(slot.character.position, hurt.character.position) > PATHS.lastLight.meters) continue;
      if (now < (slot.talentReadyAt['last-light'] ?? now)) continue;
      slot.talentReadyAt = { ...slot.talentReadyAt, 'last-light': now + PATHS.lastLight.seconds * 1000 };
      slot.readyAt = { ...slot.readyAt, moonstrike: now };
      slot.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(slot) }, this.logger);
    }
  }

  /**
   * The harm a hit of `amount` from `source` lands on `taker`, by the effects both hold. A shield the
   * taker holds takes what it can first, and ends once it has taken all it holds. A hit it takes all
   * of lands nothing.
   */
  private shieldedHit(taker: Holder, amount: number, source: Holder): { landed: number; absorbed: number } {
    const shield = taker.effects.find((held) => held.shield !== undefined);
    const hit = shieldedHarm(amount, effectIds(source), effectIds(taker), shield?.shield ?? 0);
    if (shield !== undefined && hit.absorbed > 0) {
      shield.shield! -= hit.absorbed;
      if (shield.shield! <= 0) this.shieldBreaks(taker, shield);
    }
    return hit;
  }

  /** A shield spent ends, and a Ward's gives its caster Spirit back by their set (`wardBreakSpirit`). */
  private shieldBreaks(taker: Holder, shield: HeldEffect): void {
    this.endEffects(taker, (held) => held === shield);
    const caster = shield.effectId === 'warded' ? this.players.get(shield.sourceId) : undefined;
    if (caster !== undefined) this.giveSpirit(caster, this.setBonusesFor(caster).wardBreakSpirit);
  }

  /**
   * Every dreamer with slot 1 on acts on their target: swings at a nightmare, and a Healer touches
   * a dreamer. While a channel of theirs is under way it holds, and stays on. Slot 1 goes off once
   * the target is nothing it can act on: a nightmare driven off, an entity gone or out of view, a
   * nightmare once the main hand holds what does not swing, or a dreamer once the Moonstone leaves
   * the off hand.
   */
  private runEngaged(): void {
    for (const slot of this.players.values()) {
      if (!slot.engaged) continue;
      if (this.engagedAction(slot) === undefined) {
        slot.engaged = false;
        continue;
      }
      if (slot.channel !== undefined) continue;
      const monster = this.monsters.get(slot.target!);
      if (monster !== undefined) this.swing(slot, monster);
      else this.touch(slot, this.players.get(slot.target!)!);
    }
  }

  /** What slot 1 does at the dreamer's target as it stands: a nightmare not yet driven off, or a dreamer, in their view. */
  private engagedAction(slot: PlayerSlot): EngageAction | undefined {
    return engageAction(this.engageKind(slot), slot.character.progression.role, slot.inventory.equipped, slot.character.quests.active);
  }

  /** Whether the dreamer stands squared up to strike: slot 1 on as Attack, neither posed nor fallen. */
  private attackingNow(slot: PlayerSlot): boolean {
    return slot.engaged && slot.pose === undefined && !isFallen(slot) && this.engagedAction(slot) === 'attack';
  }

  /**
   * Tells everyone who sees the dreamer's sector that their stance changed since they were last told.
   * It tells them at the step, no sooner than `STANCE_INTERVAL_MS` after the last change it told,
   * whatever the client sends. A change held back goes at the first step past the interval, as the
   * stance then stands, so one that came and went meanwhile sends nothing. A pose taken clears the
   * stance at once, in the pose's own `posture` (`setPosture`).
   */
  private syncAttacking(slot: PlayerSlot): void {
    const attacking = this.attackingNow(slot);
    if (attacking === slot.attacking) return;
    const now = this.now();
    if (now - slot.attackingSentAt < STANCE_INTERVAL_MS) return;
    slot.attacking = attacking;
    slot.attackingSentAt = now;
    this.broadcast({ tag: 'posture', payload: { entityId: slot.character.id, posture: postureOf(slot) } }, slot.sector);
  }

  private engageKind(slot: PlayerSlot): EngageTarget | undefined {
    return this.abilityBody(slot, slot.target)?.kind;
  }

  /**
   * A dreamer's swing at the nightmare, at the swing rhythm, for the balance what they hold in the
   * main hand costs. It is made only while the nightmare stands in reach inside the arc of the facing
   * they last reported. With less balance than the cost, the swing is short: it spends all they hold
   * and makes them stumble (`stumble`), and with none it waits. With something in the main hand that
   * does not swing, or while they hold a quest that forbids striking, no swing happens. A swing not
   * made costs nothing. A swing that lands gives back part of what it spent, and a miss gives
   * nothing, so the dreamer is sent what it cost them in all.
   * A swing freed of Balance (`swingFreed`) costs none, as after a miss by True Aim's second rank. A Twinblade's weapon
   * in the off hand swings midway between the main hand's swings (`swingOffHand`).
   */
  private swing(player: PlayerSlot, monster: MonsterRuntime): void {
    const now = this.now();
    if (!swingMeets(player.character.position, player.character.facing, { ...monster.position, radius: monster.kind.radius })) return;
    if (now >= player.swingReadyAt) this.swingMainHand(player, monster, now);
    else if (player.offHandAt !== undefined && now >= player.offHandAt) this.swingOffHand(player, monster, false);
  }

  /**
   * The main hand's swing. Its pause is shortened by a Flurry and by Strength in Need. Riposte's
   * second rank and Borrowed Time in a Flurry free it of Balance. It sets the off hand's swing midway
   * to the next, or, by Finishing Blows, against a nightmare below a fifth of its health swings both
   * at once, both landing. Each that lands mends by Moonlit Edge and counts toward Rising Moon,
   * Renewing Blows, and Heavy Moon.
   */
  private swingMainHand(player: PlayerSlot, monster: MonsterRuntime, now: number): void {
    const talents = buildOf(player).talents;
    const bonuses = this.setBonusesFor(player);
    const effects = effectIds(player);
    const free = swingFreed('mainHand', player.footing, talents, effects);
    const energy = player.character.energy;
    const swing = swingAllowed(player.character.quests.active, countingEquipped(player).mainHand, this.statsFor(player), energy.balanceCurrent, free);
    if (swing === undefined) return;
    this.drawHands(player);
    this.stumble(player, swing);
    const pause = (swing.seconds * swingPauseShare(effects)) / (1 + this.strengthInNeed(player));
    player.swingReadyAt = now + pause * 1000;
    const finishing = takenRank(talents, 'finishing-blows') >= 1 && monster.health < PATHS.finishingBlowsBelow * monster.healthMax;
    const secondBlade = this.secondBlade(player) !== undefined;
    player.offHandAt = secondBlade ? now + (pause / 2) * 1000 : undefined;
    const first = `swing:${player.character.id}`;
    const sure = finishing || (bonuses.firstSwingLands && !monster.firsts.has(first)) || this.flurryFirst(player, 'mainHand', bonuses);
    monster.firsts.add(first);
    const before = this.chargeSwing(player, swing.balanceCost);
    const landed = this.blow(player, monster, this.swingHarm(player, swing.damage, bonuses), undefined, sure)?.landed;
    this.settleSwing(player, before, swing.balanceCost, landed !== undefined);
    player.footing = { ...player.footing, mainLanded: landed !== undefined, riposteFree: false };
    this.swingLanded(player, landed);
    if (finishing && secondBlade && monster.lyingUntil === undefined) this.swingOffHand(player, monster, true);
  }

  /**
   * A Twinblade's swing of the weapon in the off hand (Second Blade), for its own swing's share and at
   * its own Balance cost, half or none after a main-hand swing that landed by Alternating Hands, and
   * none in a Flurry of Borrowed Time or after a miss by True Aim's second rank. Short of Balance it is short as the main hand's is, and with
   * none it waits. `sure` lands it, as Finishing Blows does.
   */
  private swingOffHand(player: PlayerSlot, monster: MonsterRuntime, sure: boolean): void {
    const off = this.secondBlade(player);
    if (off === undefined) {
      player.offHandAt = undefined;
      return;
    }
    const { talents } = buildOf(player);
    const share = offHandCostShare(talents, player.footing.mainLanded);
    const energy = player.character.energy;
    const swing = swingAllowed(
      player.character.quests.active,
      player.inventory.equipped.offHand,
      this.statsFor(player),
      energy.balanceCurrent,
      swingFreed('offHand', player.footing, talents, effectIds(player)),
      { ...off, balanceCost: wholeAmount(off.balanceCost * share) },
    );
    if (swing === undefined) return;
    this.stumble(player, swing);
    player.offHandAt = undefined;
    const bonuses = this.setBonusesFor(player);
    const before = this.chargeSwing(player, swing.balanceCost);
    const landed = this.blow(
      player,
      monster,
      this.swingHarm(player, swing.damage, bonuses),
      'offHand',
      this.flurryFirst(player, 'offHand', bonuses) || sure,
    )?.landed;
    this.settleSwing(player, before, swing.balanceCost, landed !== undefined);
    this.swingLanded(player, landed);
  }

  /** A short swing puts `stumbling` on its dreamer. A swing freed of Balance is never short, so it never stumbles. */
  private stumble(player: PlayerSlot, swing: Swing): void {
    if (swing.short === true) this.applyEffect(player, 'stumbling', 1, player);
  }

  /** The swing of a Twinblade's weapon in the off hand, or `undefined` for anyone else. */
  private secondBlade(player: PlayerSlot): Swing | undefined {
    return offHandTakesWeapons(buildOf(player).spec) ? offHandSwing(countingEquipped(player), this.statsFor(player)) : undefined;
  }

  /** The share faster Strength in Need makes the dreamer's swings come now: while a dreamer near them is below half their Health. */
  private strengthInNeed(player: PlayerSlot): number {
    const rank = rankOf(player, 'strength-in-need');
    if (rank === 0) return 0;
    const { below, meters, faster } = PATHS.strengthInNeed;
    const inNeed = this.dreamersWithin(player.character.position, meters).some(({ character: { energy } }) => energy.healthCurrent < below * energy.healthMax);
    return inNeed ? scaled(faster, rank) : 0;
  }

  /**
   * The harm a swing of slot 1 strikes for by the dreamer's set: `renewedSwingDamage` more while a Renewal is
   * on them, and twice over where the swing would be the one that lands that `doubledEvery` doubles, so a miss
   * passes the double on to the next. The first swing after a Lunge strikes for `lungeSwing` times that, and a
   * miss uses it up too.
   */
  private swingHarm(player: PlayerSlot, damage: number, bonuses: SetBonuses): number {
    const renewed = player.effects.some((held) => held.effectId === 'renewing') ? bonuses.renewedSwingDamage : 0;
    const doubled = bonuses.doubledEvery > 0 && (player.landedSwings + 1) % bonuses.doubledEvery === 0 ? 2 : 1;
    return (damage + renewed) * doubled * (player.lunged ? bonuses.lungeSwing : 1);
  }

  /** Whether the hand's swing is its first in the dreamer's Flurry under way, which their set lands (`flurryFirstSwingsLand`), and counts it. */
  private flurryFirst(player: PlayerSlot, hand: Hand, bonuses: SetBonuses): boolean {
    if (!bonuses.flurryFirstSwingsLand || player.flurryHands.has(hand) || !player.effects.some((held) => held.effectId === 'flurrying')) return false;
    player.flurryHands.add(hand);
    return true;
  }

  /**
   * Takes a swing's whole Balance as it is swung, before its blow lands, so a level the blow brings
   * fills the pool after the swing is paid rather than before. The pools go out once
   * `settleSwing` has given back what landing gives.
   */
  private chargeSwing(player: PlayerSlot, balanceCost: number): number {
    const before = player.character.energy.balanceCurrent;
    player.character = { ...player.character, energy: { ...player.character.energy, balanceCurrent: Math.max(0, before - balanceCost) } };
    return before;
  }

  /**
   * Gives back part of a swing's Balance when it landed unless an effect holds Balance back
   * (Borrowed Time), all of it by the dreamer's set (`swingRefund`). What comes back is measured
   * from the Balance before the swing, so a short swing that landed still ends no higher than
   * paying its cost less the share given back would leave it.
   */
  private settleSwing(player: PlayerSlot, before: number, balanceCost: number, landed: boolean): void {
    if (balanceCost <= 0) return;
    const givesBack = landed && !player.effects.some((held) => effect(held.effectId).noBalanceBack === true);
    const back = givesBack ? (this.setBonusesFor(player).swingRefund ? balanceCost : swingGivenBack(balanceCost)) : 0;
    const returned = Math.max(0, before - balanceCost + back) - Math.max(0, before - balanceCost);
    const energy = player.character.energy;
    this.setEnergy(player, { ...energy, balanceCurrent: Math.min(energy.balanceMax, energy.balanceCurrent + returned) });
  }

  /**
   * What a swing of slot 1 brings as it lands, or a miss: a Moonblade's Moonlit Edge mends the most hurt near
   * them by a share of its harm, and Wide Moonlight more of them, each by half, each mend that gave Health
   * shown as a `mend` to everyone who sees the dreamer mended. Rising Moon readies Moonstrike sooner, Renewing
   * Blows holds the Moonblade's Renewals near them longer, and Heavy Moon counts the swings in a row that land.
   * Landed or missed, it uses up what a Lunge gave the next swing (`lunged`).
   */
  private swingLanded(player: PlayerSlot, landed: number | undefined): void {
    player.lunged = false;
    if (landed === undefined) {
      player.landedInRow = 0;
      return;
    }
    player.landedInRow += 1;
    player.landedSwings += 1;
    const talents = buildOf(player).talents;
    const { position } = player.character;
    const edgeMends = moonlitEdgeMends(buildOf(player));
    if (edgeMends > 0) {
      const share = PATHS.moonlitEdge.share * this.setBonusesFor(player).moonlitEdgeMend;
      const mended = this.mostHurt(position, PATHS.moonlitEdge.meters, edgeMends);
      mended.forEach((slot, index) => this.heal(player.character.id, slot, landed * share * (index === 0 ? 1 : PATHS.wideMoonlightShare), { shown: 'mend' }));
    }
    const now = this.now();
    const risingMoon = takenRank(talents, 'rising-moon');
    const moonstrikeAt = player.readyAt.moonstrike;
    if (risingMoon > 0 && moonstrikeAt !== undefined && moonstrikeAt > now) {
      player.readyAt = { ...player.readyAt, moonstrike: Math.max(now, moonstrikeAt - scaled(PATHS.risingMoonSeconds, risingMoon) * 1000) };
      player.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(player) }, this.logger);
    }
    const renewingBlows = takenRank(talents, 'renewing-blows');
    if (renewingBlows === 0) return;
    const longer = scaled(PATHS.renewingBlows.seconds, renewingBlows) * 1000;
    for (const slot of this.dreamersWithin(position, PATHS.renewingBlows.meters)) {
      const renewals = slot.effects.filter((held) => held.effectId === 'renewing' && held.sourceId === player.character.id);
      for (const held of renewals) held.endsAt += longer;
      if (renewals.length > 0) this.sendEffects(slot);
    }
  }

  /** The standing dreamers within `meters` of the point, center to center. */
  private dreamersWithin(center: Point, meters: number): PlayerSlot[] {
    return [...this.players.values()].filter((slot) => !isFallen(slot) && distance(slot.character.position, center) <= meters);
  }

  /** At most `count` of the standing dreamers within `meters` of the point who miss Health, the most hurt by their share of it first. */
  private mostHurt(center: Point, meters: number, count: number, except?: PlayerSlot): PlayerSlot[] {
    const share = ({ character: { energy } }: PlayerSlot): number => energy.healthCurrent / energy.healthMax;
    return this.dreamersWithin(center, meters)
      .filter((slot) => slot !== except && share(slot) < 1)
      .sort((a, b) => share(a) - share(b))
      .slice(0, count);
  }

  /**
   * A dreamer's blow at a nightmare, shown to everyone who sees the dreamer, which harms it by
   * `damage` through `harmNightmare` when it hits. A blow struck from within the nightmare's reach
   * may be answered at its next turn, wherever the dreamer has stepped meanwhile (`runMonster`). One
   * at a nightmare that evades everything (`evadesAll`) is shown evaded, and harms and answers nothing.
   * After a blow of theirs that missed, True Aim makes it land (`trueAim`), as `sure` does, and each
   * that lands gives back Drawn Breath's Spirit and Shared Secret's. Single-Minded adds to each hit in
   * a row on one nightmare. A hit may be a critical strike (`critChanceOf`), which only the dreamer's
   * own copy of the blow says, with what landed. `hand` names a swing of the off hand. Answers the
   * harm that landed and whether it was a critical strike, or `undefined` for a blow that missed.
   */
  private blow(player: PlayerSlot, monster: MonsterRuntime, damage: number, hand?: 'offHand', sure = false): Struck | undefined {
    const attackerId = player.character.id;
    const struck = { attackerId, targetId: monster.id, ...(hand === undefined ? {} : { hand }) };
    if (evadesAll(monster)) {
      this.broadcast({ tag: 'blow', payload: { ...struck, hit: false, evaded: true } }, player.sector);
      return undefined;
    }
    if (reaches(player.character.position, { ...monster.position, radius: monster.kind.radius })) monster.answerDue.add(attackerId);
    this.actsOnNightmare(player);
    const talents = buildOf(player).talents;
    const hit = sure || trueAim(talents, player.footing.lastMissed).sure || randomUnit(this.random) < COMBAT.hitChance;
    player.footing = { ...player.footing, lastMissed: !hit };
    const blow: BlowMessage = { ...struck, hit };
    this.broadcast({ tag: 'blow', payload: blow }, player.sector, hit ? attackerId : undefined);
    if (!hit) {
      // Single-Minded counts hits in a row, so a miss ends the row.
      player.streak = undefined;
      return undefined;
    }
    const crit = randomUnit(this.critRandom) < this.critChanceOf(player, 'harm');
    const streak = player.streak?.monsterId === monster.id ? player.streak.hits : 0;
    player.streak = { monsterId: monster.id, hits: streak + 1 };
    const singleMinded = takenRank(talents, 'single-minded') >= 1 ? Math.min(PATHS.singleMinded.most, streak * PATHS.singleMinded.perHit) : 0;
    this.sharedSecret(player, monster);
    this.wallTurns(player, monster);
    const told = (landing: Landing): void => player.outbox.sendEncoded({ tag: 'blow', payload: { ...blow, ...harmTold(landing) } }, this.logger);
    const landed = this.harmNightmare(monster, damage + singleMinded, player, { crit, told });
    this.giveSpirit(player, COMBAT.spiritPerDrawnBreathRank * takenRank(talents, 'drawn-breath'));
    return { landed, crit };
  }

  /**
   * The chance that the dreamer's harm or heal is a critical strike now (`dreamerCritChance`), with
   * `bonus` past the cap, and for a Twinblade's harm in a Flurry Heat of Battle's besides.
   */
  private critChanceOf(slot: PlayerSlot, kind: CritKind, bonus = 0): number {
    const flurrying = slot.effects.some((held) => held.effectId === 'flurrying');
    const heat = kind === 'harm' && flurrying && rankOf(slot, 'heat-of-battle') >= 1 ? PATHS.heatOfBattleCrit : 0;
    return dreamerCritChance(this.statsFor(slot), kind, bonus + heat);
  }

  /** Whether a heal from the Healer is a critical strike; never one from the world, with no Healer. */
  private healCrits(healer: PlayerSlot | undefined): boolean {
    return healer !== undefined && randomUnit(this.critRandom) < this.critChanceOf(healer, 'heal');
  }

  /** A nightmare a Shieldbearer hits while their own Shield Wall holds on them turns on them for as long as it holds, by their set (`wallTurnsStruck`). */
  private wallTurns(player: PlayerSlot, monster: MonsterRuntime): void {
    const wall = player.effects.find((held) => held.effectId === 'shield-walled' && held.sourceId === player.character.id);
    if (wall === undefined || !this.setBonusesFor(player).wallTurnsStruck || monster.lyingUntil !== undefined) return;
    addThreat(monster, player, 0);
    this.applyEffect(monster, 'challenged', 1, player, { seconds: secondsLeft(wall.endsAt, this.now()) });
  }

  /**
   * Shared Secret: a hit on a nightmare under a Nightweaver's Creeping Dark gives its dreamer
   * Spirit back, by the highest rank among those whose Dark it holds.
   */
  private sharedSecret(hitter: PlayerSlot, monster: MonsterRuntime): void {
    let rank = 0;
    for (const held of monster.effects) {
      const caster = held.harm === undefined ? undefined : this.players.get(held.sourceId);
      if (caster !== undefined) rank = Math.max(rank, rankOf(caster, 'shared-secret'));
    }
    this.giveSpirit(hitter, PATHS.sharedSecretSpiritPerRank * rank);
  }

  /**
   * The one way harm reaches a nightmare. It lands by the effects the one who struck it, `striker`,
   * and the nightmare hold, an elite's trait among them, twice over as a critical strike, and a
   * shield the nightmare holds takes what it can first. Before anything else of it is sent, the
   * dreamer who struck is told what landed by `told`, or else by a `landed` frame, and the owner of a
   * striking summon by nothing. It raises the striker's threat by `threat` of what landed, and at
   * none the nightmare is driven off, `source` credited. A summon strikes for its owner, who is
   * credited. Answers what landed.
   */
  private harmNightmare(
    monster: MonsterRuntime,
    amount: number,
    source: PlayerSlot,
    { threat = 1, striker = source, crit = false, told }: { threat?: number; striker?: Foe; crit?: boolean; told?: (landing: Landing) => void } = {},
  ): number {
    this.joinBossFight(monster, source);
    const { landed, absorbed } = this.shieldedHit(monster, crit ? criticalAmount(amount, 'harm') : amount, striker);
    const landing: Landing = { landed, absorbed, crit };
    if (told !== undefined) told(landing);
    else if (striker === source)
      source.outbox.sendEncoded({ tag: 'landed', payload: { targetId: monster.id, kind: 'harm', ...harmTold(landing) } }, this.logger);
    addThreat(monster, striker, landed * threat);
    monster.health = Math.max(0, monster.health - landed);
    this.setCondition(monster);
    if (monster.health === 0) this.driveOff(monster, source);
    return landed;
  }

  /**
   * The one place a nightmare is driven off, by `by` where a dreamer's harm did it. It lies where it
   * fell for its rank's `lieSeconds`. It is set at rest, so whoever follows it goes back
   * (`leadsToFight`). Its spawn, if it has one, has a slot to refill after its respawn time,
   * counted from the fall. A boss's fight ends (`endBossFight`), and it says its `lines.drivenOff`. A
   * nightmare of `SUMMONED_KINDS` pays, drops, and counts for nothing: one that flew to feed its boss
   * is broken (`breakSummon`), and one of a boss's buds' `burstKind` may end its boss's `overgrown`.
   * Any other, a Skeleton a boss called up included, is shared by every dreamer in the space who
   * fought it in this fight, standing or fallen, and every standing dreamer within the share radius.
   * They split its bounty, each share lying in coin piles its sharer alone sees (`coinPiles`), and
   * each earns its count toward their quests in full, and the experience its level and rank give
   * theirs, a tenth more for each other sharer up to three, but a fallen one counts nothing toward a
   * quest held without falling. A sharer it stands too far below to give any is told so
   * (`noExperience`). Each of them rolls for drops of their own, by the
   * nightmare's tier and rank, a boss's kind, their luck, which keeps the misses it gives back, and
   * what they own, and finds its kind's trophy while a quest of theirs collects it. Since no one sees
   * another's, each sharer's drops scatter round where it stood by themselves, the coins first.
   */
  private driveOff(monster: MonsterRuntime, by?: PlayerSlot): void {
    const now = this.now();
    monster.lyingUntil = now + COMBAT.lieSeconds[nightmareRankOf(monster) ?? 'nightmare'] * 1000;
    monster.phase = { at: 'rest' };
    forgetWays(monster);
    this.freeSpawnSlot(monster);
    this.refundDarks(monster);
    this.wanderDark(monster);
    if (monster.boss !== undefined) {
      this.endBossFight(monster, monster.boss);
      if (monster.timer?.beach !== undefined) this.letTideOut(monster.timer.beach);
      this.bossSays(monster, monster.boss.moves.lines.drivenOff);
    }
    if (isSummonedKindId(monster.kindId)) {
      const buds = monster.summoner === undefined ? undefined : rotationMoves(monster.summoner.kindId)?.buds;
      if (monster.call !== undefined && by !== undefined) this.breakSummon(monster, monster.call, by);
      if (buds !== undefined && monster.summoner!.lyingUntil === undefined) this.updateOvergrown(monster.summoner!, buds);
      return;
    }
    const counts = (slot: PlayerSlot): void => {
      const fallen = isFallen(slot);
      const named = monster.timer?.definition.named;
      this.advanceQuests(slot, (objective, progress, held) =>
        drivesOff(objective, monster.kindId, monster.sector, named) && !(fallen && held.withoutFalling === true) ? progress + 1 : progress,
      );
    };
    const sharers = [...this.players.values()].filter(
      (slot) => monster.fought.has(slot.character.id) || (!isFallen(slot) && distance(slot.character.position, monster.position) <= COMBAT.shareRadius),
    );
    if (isBroodKindId(monster.kindId)) {
      sharers.forEach(counts);
      return;
    }
    const share = Math.floor(monster.kind.bounty / sharers.length);
    const rank = nightmareRankOf(monster) ?? 'nightmare';
    const companions = companionShare(sharers.length - 1);
    const drops: { owner: PlayerSlot; contents: LootContents[] }[] = [];
    for (const slot of sharers) {
      const contents: LootContents[] = coinPiles(share, rank, () => randomUnit(this.lootRandom)).map((amount) => ({ kind: 'coins', amount }));
      const { role, spec } = slot.character.progression;
      const { luck } = slot.character;
      const bossKind = isBossKindId(monster.kindId) ? monster.kindId : undefined;
      const misses = missesFor(luck, rank, bossKind);
      const rolled = rollDrops(
        { tier: monster.kind.tier, level: monster.kind.level, rank, bossKind, role, spec, misses, owned: ownedItems(slot.inventory) },
        () => randomUnit(this.lootRandom),
      );
      slot.character = { ...slot.character, luck: withMisses(luck, rank, bossKind, rolled.misses) };
      for (const item of rolled.items) contents.push({ kind: 'item', item });
      if (collectsTrophy(slot.character.quests, monster.kindId)) contents.push({ kind: 'trophy', monsterKind: monster.kindId });
      drops.push({ owner: slot, contents });
      this.gainMomentum(slot);
      this.giveSpirit(slot, this.setBonusesFor(slot).driveOffSpirit);
      this.holdUnbroken(slot);
      const experience = nightmareExperience(monster.kind.level, rank, slot.character.progression.level);
      if (experience > 0) this.addExperience(slot, experience * companions);
      else slot.outbox.sendEncoded({ tag: 'noExperience', payload: { monsterKind: monster.kindId } }, this.logger);
      counts(slot);
    }
    for (const { owner, contents } of drops) this.scatter(monster.position, owner, contents);
  }

  /** Each caster whose Creeping Dark the nightmare driven off holds gets back the Spirit it cost by their set (`darkKillRefund`). */
  private refundDarks(monster: MonsterRuntime): void {
    for (const held of monster.effects) {
      const caster = held.harm === undefined ? undefined : this.players.get(held.sourceId);
      if (caster === undefined) continue;
      const bonuses = this.setBonusesFor(caster);
      if (bonuses.darkKillRefund) this.giveSpirit(caster, abilityCost('creeping-dark', bonuses));
    }
  }

  /**
   * Ends every harm over time the nightmare driven off holds, so nothing pays twice. A caster's of
   * Wandering Dark first moves on, for the time it had left, to the nearest standing nightmares within
   * its meters of it, center to center, that do not hold that caster's already: one, or two at its
   * second rank.
   */
  private wanderDark(monster: MonsterRuntime): void {
    for (const held of monster.effects) {
      const caster = held.harm === undefined ? undefined : this.players.get(held.sourceId);
      const rank = caster === undefined ? 0 : rankOf(caster, 'wandering-dark');
      if (rank === 0) continue;
      const seconds = secondsLeft(held.endsAt, this.now());
      const nearest = [...this.monsters.values()]
        .filter(
          (other) =>
            other !== monster &&
            other.lyingUntil === undefined &&
            !evadesAll(other) &&
            darkOf(other, held.sourceId) === undefined &&
            distance(other.position, monster.position) <= PATHS.wanderingDarkMeters,
        )
        .sort((a, b) => distance(a.position, monster.position) - distance(b.position, monster.position))
        .slice(0, rank);
      for (const other of nearest) {
        addThreat(other, caster!, 0);
        this.applyEffect(other, held.effectId, held.rank, caster!, { seconds });
      }
    }
    this.endEffects(monster, (held) => held.harm !== undefined);
  }

  /** Unbroken: a nightmare driven off holds a sharer's Flurry longer. */
  private holdUnbroken(slot: PlayerSlot): void {
    const rank = rankOf(slot, 'unbroken');
    const flurry = slot.effects.find((held) => held.effectId === 'flurrying');
    if (rank === 0 || flurry === undefined) return;
    flurry.endsAt += scaled(PATHS.unbrokenSeconds, rank) * 1000;
    this.sendEffects(slot);
  }

  /** Momentum: a nightmare driven off gives a standing sharer Spirit back, and from the second rank readies their Lunge at once. */
  private gainMomentum(slot: PlayerSlot): void {
    const rank = rankOf(slot, 'momentum');
    if (rank === 0 || isFallen(slot)) return;
    this.giveSpirit(slot, COMBAT.momentumSpirit);
    const now = this.now();
    if (rank < 2 || (slot.readyAt.lunge ?? now) <= now) return;
    slot.readyAt = { ...slot.readyAt, lunge: now };
    slot.outbox.sendEncoded({ tag: 'cooldowns', payload: this.cooldownsLeft(slot) }, this.logger);
  }

  /** Frees a slot of the nightmare's spawn, if it has one, to refill after the spawn's respawn time from now. */
  private freeSpawnSlot({ timer }: MonsterRuntime): void {
    if (timer === undefined) return;
    timer.alive -= 1;
    timer.spawnAt = this.now() + spawnRespawnSeconds(timer.definition) * 1000;
  }

  /**
   * A Healer's Moonstone reaching their target: a standing dreamer within mend reach, themselves
   * included, is mended, and on a fallen one within touch the Healer takes hold, beginning a raise
   * or joining the one under way. A Healer never raises themselves, since a fallen one does not
   * wield the Moonstone. Beginning needs the raise's whole spirit cost on hand, so a lone Healer can
   * finish it. Joining needs a mend's worth, and room among the most Healers one raise holds. Taking
   * hold spends the touch, as a mend does, and that is the only limit on how often a Healer takes hold.
   * It counts the Healer among those who fought each nightmare the fallen dreamer fought.
   */
  private touch(healer: PlayerSlot, target: PlayerSlot): void {
    if (!this.canMend(healer)) return;
    if (!isFallen(target)) {
      if (mendReaches(healer.character.position, target.character.position, buildOf(healer).talents)) this.mend(healer, target);
      return;
    }
    if (!this.touches(healer, target)) return;
    const id = healer.character.id;
    const holders = target.raise?.holders ?? [];
    if (holders.includes(id) || holders.length >= SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers) return;
    if (!raises(buildOf(healer).talents)) return;
    const needed = target.raise === undefined ? COMBAT.raise.spiritCost : COMBAT.mend.spiritCost;
    if (healer.character.energy.spiritCurrent < needed) return;
    this.endPose(healer);
    this.spendTouch(healer);
    this.joinFightsOf(healer, target);
    target.raise ??= { work: 0, accruedAt: this.now(), holders: [], shares: new Map() };
    target.raise.holders.push(id);
    if (!target.raise.shares.has(id)) target.raise.shares.set(id, { seconds: 0, charged: 0 });
    this.broadcastRaising(target, 'holding', target.raise.holders);
  }

  /** Whether the dreamer is a standing Healer holding the Moonstone in the off hand. */
  private wieldsMoonstone(healer: PlayerSlot): boolean {
    return !isFallen(healer) && healer.character.progression.role === 'healer' && handAllows('moonstone', healer.inventory.equipped);
  }

  /** Whether the dreamer can use the Moonstone right now: they wield it, and the last touch is past. */
  private canMend(healer: PlayerSlot): boolean {
    return this.wieldsMoonstone(healer) && this.now() >= healer.mendReadyAt;
  }

  /** The Moonstone reaches no one again until the touch interval has passed. */
  private spendTouch(healer: PlayerSlot): void {
    healer.mendReadyAt = this.now() + COMBAT.mend.seconds * 1000;
  }

  /** Whether a Moonstone reaches from one dreamer to the other to raise them (`raiseReach`). */
  private touches(healer: PlayerSlot, target: PlayerSlot): boolean {
    return distance(healer.character.position, target.character.position) <= raiseReach(buildOf(healer).talents);
  }

  /**
   * Restores part of a standing dreamer's health for the healer's spirit, and shows everyone who
   * sees them that it landed. A mend that would give nothing spends nothing. A mend of another
   * dreamer mends the Healer too by Giving Hands' health.
   */
  private mend(healer: PlayerSlot, target: PlayerSlot): void {
    const { healthMax, healthCurrent } = target.character.energy;
    const bonuses = this.setBonusesFor(healer);
    const cost = bonuses.freeTouchEvery > 0 && (healer.touches + 1) % bonuses.freeTouchEvery === 0 ? 0 : COMBAT.mend.spiritCost;
    if (isFallen(target) || healthMax - healthCurrent <= 0 || healer.character.energy.spiritCurrent < cost) return;
    this.endPose(healer);
    this.spendTouch(healer);
    healer.touches += 1;
    this.setEnergy(healer, { ...healer.character.energy, spiritCurrent: healer.character.energy.spiritCurrent - cost });
    const amount = mendAmount(this.statsFor(healer)) * this.mercyShare(healer, target) * this.lowTouchShare(healer, target, bonuses);
    this.heal(healer.character.id, target, amount, { crit: this.healCrits(healer), shown: 'mend' });
    if (bonuses.lingerHealth > 0 && !this.holdsUntilPast(target, 'renewing', 1, healer, bonuses.lingerSeconds)) {
      this.applyEffect(target, 'renewing', 1, healer, { seconds: bonuses.lingerSeconds, healthPerSecond: bonuses.lingerHealth });
    }
    const givingHands = rankOf(healer, 'giving-hands');
    if (healer !== target && givingHands > 0) this.heal(healer.character.id, healer, COMBAT.healthPerGivingHandsRank * givingHands);
  }

  /**
   * The share a touch of the Healer's mend gives the dreamer by their set: `lowFirstTouch` on the
   * first touch since the dreamer fell below half their Health, else all of it. A touch on a dreamer
   * at half or more ends the count, so their next fall below half deepens a touch again.
   */
  private lowTouchShare(healer: PlayerSlot, target: PlayerSlot, bonuses: SetBonuses): number {
    const { healthCurrent, healthMax } = target.character.energy;
    const id = target.character.id;
    if (healthCurrent >= healthMax / 2) {
      healer.touchedLow.delete(id);
      return 1;
    }
    if (healer.touchedLow.has(id)) return 1;
    healer.touchedLow.add(id);
    return bonuses.lowFirstTouch;
  }

  /**
   * The one way health reaches a standing dreamer, from a Healer or, with no `healerId`, from the
   * world: as much of `amount`, made whole, as they miss. Only the raise stands a fallen dreamer up,
   * so a fallen one is given none. The threat it raises against the Healer is shared among the
   * nightmares not driven off that hold threat against the dreamer, and the Healer earns quest
   * progress only for mending another. The Healer gains experience for the part of it that mends
   * the dreamer's wounds, read before the pools change, by the wounds' level. Mending themselves
   * pays a quarter of that. Those wounds are mended, and Health missing for any other reason pays
   * nothing. It counts the Healer among those who fought each nightmare the
   * dreamer fought. Health from the world, or from a source that is no dreamer in the space, raises
   * nothing and earns nothing. What a Healer gives past full Health becomes a shield by `overflow`,
   * of at most `pastFull` where it is given, as Silver Skin gives it. A critical heal gives half again
   * as much. Health given is shown as `shown` says: as a `mend` to everyone who sees the dreamer, or
   * by a `landed` frame, the Healer's and the dreamer's own frames saying how much and whether it was
   * critical. Answers the Health it gave.
   */
  private heal(
    healerId: string | undefined,
    target: PlayerSlot,
    amount: number,
    { pastFull, crit = false, shown = 'landed' }: { pastFull?: number | undefined; crit?: boolean; shown?: 'mend' | 'landed' } = {},
  ): number {
    const energy = target.character.energy;
    if (isFallen(target)) return 0;
    const whole = wholeAmount(crit ? criticalAmount(amount, 'heal') : amount);
    const given = Math.min(whole, energy.healthMax - energy.healthCurrent);
    const healer = healerId === undefined ? undefined : this.players.get(healerId);
    if (healer !== undefined) this.overflow(healer, target, whole - given, pastFull);
    if (given <= 0) return 0;
    const wounds = healer === undefined ? undefined : target.wounds;
    const mended = wounds === undefined ? 0 : Math.min(given, wounds.health);
    if (wounds !== undefined) target.wounds = wounds.health > mended ? { ...wounds, health: wounds.health - mended } : undefined;
    this.setEnergy(target, { ...energy, healthCurrent: energy.healthCurrent + given });
    const targetId = target.character.id;
    const told = { amount: given, ...(crit ? { crit: true as const } : {}), ...(whole > given ? { overheal: whole - given } : {}) };
    const toldIds = new Set([targetId, ...(healer === undefined ? [] : [healer.character.id])]);
    if (shown === 'mend') this.broadcastTold({ tag: 'mend', payload: { targetId } }, { tag: 'mend', payload: { targetId, ...told } }, target.sector, toldIds);
    else for (const id of toldIds) this.players.get(id)!.outbox.sendEncoded({ tag: 'landed', payload: { targetId, kind: 'heal', ...told } }, this.logger);
    if (healer === undefined) return given;
    if (wounds !== undefined) this.addExperience(healer, mendExperience(mended, wounds.level, healer.character.progression.level, healer === target));
    this.joinFightsOf(healer, target);
    const fighting = [...this.monsters.values()].filter((monster) => monster.lyingUntil === undefined && monster.threat.has(target.character.id));
    for (const monster of fighting) addThreat(monster, healer, (given * COMBAT.threatPerHealthMended) / fighting.length);
    if (healer !== target) this.advanceQuests(healer, (objective, progress) => (objective.kind === 'mend' ? progress + given : progress));
    return given;
  }

  /**
   * What a Healer mends past a dreamer's full Health becomes a shield on them, of at most `cap`, or of
   * what the Healer's Overflow holds, added to what such a shield of theirs still holds.
   */
  private overflow(healer: PlayerSlot, target: PlayerSlot, past: number, cap?: number): void {
    const rank = rankOf(healer, 'overflow');
    const most = cap ?? (rank === 0 ? 0 : effectAbsorb('overflow', rank));
    if (past <= 0 || most <= 0) return;
    const held = target.effects.find((other) => other.effectId === 'overflow')?.shield ?? 0;
    this.applyEffect(target, 'overflow', 1, healer, { shield: Math.min(most, held + past) });
  }

  /** The share Mercy gives a Moonmender's Mend, Deep Mend, and Renewal on a dreamer below half their Health. */
  private mercyShare(healer: PlayerSlot, target: PlayerSlot): number {
    const { healthCurrent, healthMax } = target.character.energy;
    return buildOf(healer).spec === 'healer-mender' && healthCurrent < PATHS.mercy.below * healthMax ? PATHS.mercy.heal : 1;
  }

  /** Counts a dreamer who helps another among those who fought each nightmare not driven off that the other fought in this fight. */
  private joinFightsOf(helper: PlayerSlot, helped: PlayerSlot): void {
    for (const monster of this.monsters.values()) {
      if (monster.lyingUntil === undefined && monster.fought.has(helped.character.id)) joinFight(monster, helper.character.id);
      if (monster.boss?.dreamers.has(helped.character.id) === true) this.joinBossFight(monster, helper);
    }
  }

  /**
   * Tells each dreamer whether a nightmare fights them once that changes, recovers each standing
   * dreamer's pools, brings the raises under way up to now, drops out the Healers who no longer hold
   * on, lands the channels whose time is up and the bolts that arrive, lets each dreamer with slot 1
   * on act, then advances the raises.
   *
   * Raises are brought up to now before anything changes who adds their pace, so each change counts
   * from now. A raise whose time is up completes only at the step's end, and drops no one meanwhile,
   * since one completed before slot 1 acts would have its dreamer mended in the step they rose. A
   * channel lands before slot 1 acts, so slot 1 acts again in the step its channel ends. Dropping
   * out comes before the touches, so a raise its last Healer dropped out of is broken before anyone
   * else can take hold. A Healer engaged on the dreamer can then only begin a new one, at its whole
   * spirit cost.
   */
  private runPlayers(elapsedSeconds: number): void {
    for (const slot of this.players.values()) {
      const inFight = this.inFight(slot);
      this.tellFight(slot, inFight);
      if (!isFallen(slot)) this.recover(slot, elapsedSeconds, inFight);
    }
    for (const target of this.players.values()) {
      if (target.raise === undefined) continue;
      this.accrueRaise(target.raise);
      this.releaseRaise(target, target.raise);
    }
    this.runHandling();
    this.runStays();
    this.runChannels();
    this.runBolts();
    this.runPools();
    this.runEngaged();
    for (const slot of this.players.values()) this.syncAttacking(slot);
    for (const target of this.players.values()) {
      if (target.raise !== undefined) this.advanceRaise(target, target.raise);
    }
  }

  /**
   * Each light a Shared Light left on the ground (Pool of Light) mends every standing dreamer within
   * its meters of its middle, center to center, once a second from its caster, through `heal`, each
   * shown a `mend`, until its seconds run out.
   */
  private runPools(): void {
    const now = this.now();
    for (const pool of this.pools) {
      while (pool.nextAt <= Math.min(now, pool.endsAt)) {
        pool.nextAt += 1000;
        for (const slot of this.dreamersWithin(pool.center, PATHS.poolOfLight.meters)) {
          if (slot.character.energy.healthCurrent >= slot.character.energy.healthMax) continue;
          this.heal(pool.casterId, slot, PATHS.poolOfLight.healthPerSecond, { crit: this.healCrits(this.players.get(pool.casterId)), shown: 'mend' });
        }
      }
    }
    this.pools = this.pools.filter((pool) => pool.endsAt > now);
  }

  /** Tells the dreamer whether a nightmare fights them, once that changes. */
  private tellFight(slot: PlayerSlot, inFight: boolean): void {
    if (inFight === slot.fightTold) return;
    slot.fightTold = inFight;
    slot.outbox.sendEncoded({ tag: 'fight', payload: { on: inFight } }, this.logger);
  }

  private recover(slot: PlayerSlot, elapsedSeconds: number, inFight: boolean): void {
    const energy = slot.character.energy;
    const stats = this.statsFor(slot);
    const { talents } = buildOf(slot);
    const balance = balancePerSecond(slot.character.progression.role, talents);
    const listening = listeningRank(talents, (this.now() - slot.stillSince) / 1000);
    const spirit = spiritPerSecond(stats, inFight, listening);
    const recovered: Energy = {
      ...energy,
      healthCurrent: accrue(
        slot.carry,
        'health',
        healthPerSecond(slot.character.people, inFight, this.warmed(slot)) * elapsedSeconds,
        energy.healthCurrent,
        energy.healthMax,
      ),
      balanceCurrent: slot.effects.some((held) => effect(held.effectId).noBalanceBack === true)
        ? energy.balanceCurrent
        : accrue(slot.carry, 'balance', balance * elapsedSeconds, energy.balanceCurrent, energy.balanceMax),
      spiritCurrent: accrue(slot.carry, 'spirit', spirit * elapsedSeconds, energy.spiritCurrent, energy.spiritMax),
    };
    if (
      recovered.healthCurrent !== energy.healthCurrent ||
      recovered.balanceCurrent !== energy.balanceCurrent ||
      recovered.spiritCurrent !== energy.spiritCurrent
    ) {
      this.setEnergy(slot, recovered);
    }
  }

  /** Whether another standing dreamer of the Lumina stands near enough to warm the dreamer (Shared Warmth). */
  private warmed(slot: PlayerSlot): boolean {
    for (const other of this.players.values()) {
      if (other !== slot && other.character.people === 'lumina' && !isFallen(other) && warms(other.character.position, slot.character.position)) return true;
    }
    return false;
  }

  /**
   * The one place a raise breaks, and the one place a Healer drops out of one. A Healer holds on
   * only while they stay attached, engaged on the dreamer, standing, holding the Moonstone, in touch,
   * and with spirit left. One who does not drops out, taking only their pace with them. Once the
   * last has dropped out, the raise breaks off and has to start over. A raise whose time is up
   * drops no one, since the step's end completes it. A raise whose fallen dreamer leaves the space
   * goes with their slot, unannounced.
   */
  private releaseRaise(target: PlayerSlot, raise: Raise): void {
    if (raise.work >= COMBAT.raise.seconds) return;
    const before = raise.holders;
    raise.holders = before.filter((id) => {
      const healer = this.players.get(id);
      return (
        healer !== undefined &&
        healer.engaged &&
        healer.target === target.character.id &&
        this.wieldsMoonstone(healer) &&
        healer.character.energy.spiritCurrent > 0 &&
        this.touches(healer, target)
      );
    });
    if (raise.holders.length === 0) {
      target.raise = undefined;
      this.broadcastRaising(target, 'broken', before);
    } else if (raise.holders.length < before.length) {
      this.broadcastRaising(target, 'holding', raise.holders);
    }
  }

  /**
   * The one place a raise completes, and the one place a Healer pays for it. It brings the raise up
   * to now, charges each Healer the spirit for the seconds they have held, and once its time is up,
   * stands the dreamer up. Each pays in whole units, so a lone Healer pays exactly the spirit
   * cost and a group never more. One whose channel runs holds on but adds no pace and pays nothing
   * until it ends, as slot 1 holds through a channel.
   *
   * Once it is done, every Healer who held on and is still in the space earns their share of the
   * experience of an even nightmare of the level of the one that felled the
   * dreamer, none where a restart forgot it. The raised dreamer is left alone by nightmares for the grace time. That is slot
   * state, so it ends when they leave the space, and nightmares do not follow through a door.
   */
  private advanceRaise(target: PlayerSlot, raise: Raise): void {
    this.accrueRaise(raise);
    for (const [id, share] of raise.shares) {
      const healer = this.players.get(id);
      const due = Math.floor((COMBAT.raise.spiritCost * (share.seconds + SUM_SLACK_SECONDS)) / COMBAT.raise.seconds);
      if (healer === undefined || due <= share.charged) continue;
      this.setEnergy(healer, { ...healer.character.energy, spiritCurrent: Math.max(0, healer.character.energy.spiritCurrent - (due - share.charged)) });
      share.charged = due;
    }
    if (raise.work < COMBAT.raise.seconds) return;
    target.raise = undefined;
    target.graceUntil = this.now() + COMBAT.raise.graceSeconds * 1000;
    const energy = target.character.energy;
    // Swift Return's second rank, held by any Healer holding on at the end, stands them up with more.
    const swift = raise.holders.some((id) => {
      const healer = this.players.get(id);
      return healer !== undefined && rankOf(healer, 'swift-return') >= 2;
    });
    const fraction = swift ? PATHS.swiftReturn.healthFraction : COMBAT.raise.healthFraction;
    this.setEnergy(target, { ...energy, healthCurrent: Math.ceil(energy.healthMax * fraction) });
    this.broadcastRaising(target, 'done', raise.holders);
    if (target.held !== undefined) this.releaseHeld(target);
    this.fallenChanged();
    const held = [...raise.shares.values()].reduce((sum, share) => sum + share.seconds, 0);
    const felledLevel = target.felledLevel;
    target.felledLevel = undefined;
    for (const [id, share] of raise.shares) {
      const healer = this.players.get(id);
      if (healer === undefined) continue;
      if (felledLevel !== undefined)
        this.addExperience(healer, (nightmareExperience(felledLevel, 'nightmare', healer.character.progression.level) * share.seconds) / held);
    }
  }

  /**
   * Brings the raise's work, and each Healer's seconds held, up to now (`raiseWorkNow`). It runs
   * before anything changes who adds their pace, so each change counts from the moment it happens.
   * Spirit and completion wait for `advanceRaise`.
   */
  private accrueRaise(raise: Raise): void {
    const { work, paced } = this.raiseWorkNow(raise);
    for (const [id, seconds] of paced) raise.shares.get(id)!.seconds += seconds;
    raise.work = work;
    raise.accruedAt = this.now();
  }

  /**
   * The raise's work as of now, and the seconds each Healer holding on has held it since `accruedAt`,
   * without changing either: each adds their pace from when their channel ends, and at once without
   * one (`raiseWorkOver`), until the work reaches the raise time. Every snapshot reads it, so a
   * snapshot shows the raise as of the moment it is sent.
   */
  private raiseWorkNow(raise: Raise): { work: number; paced: Map<string, number> } {
    const paused = raise.holders.map((id) => this.secondsToPace(id, raise.accruedAt));
    const until = Math.min((this.now() - raise.accruedAt) / 1000, raiseSecondsFor(COMBAT.raise.seconds - raise.work, paused));
    const work = raise.work + raiseWorkOver(paused, until);
    return {
      work: work + SUM_SLACK_SECONDS >= COMBAT.raise.seconds ? COMBAT.raise.seconds : work,
      paced: new Map(raise.holders.map((id, index) => [id, Math.max(0, until - paused[index]!)])),
    };
  }

  /** Every raise the Healer holds on to, with the dreamer it raises. */
  private *raisesHeldBy(healerId: string): Generator<[PlayerSlot, Raise]> {
    for (const target of this.players.values()) {
      if (target.raise?.holders.includes(healerId) === true) yield [target, target.raise];
    }
  }

  /** Brings every raise the Healer holds on to up to now, before their pace changes. */
  private accrueRaisesHeldBy(healer: PlayerSlot): void {
    for (const [, raise] of this.raisesHeldBy(healer.character.id)) this.accrueRaise(raise);
  }

  /** The seconds from `from` before a Healer holding on to a raise adds their pace to it: none unless a channel of theirs runs. */
  private secondsToPace(healerId: string, from = this.now()): number {
    const channel = this.players.get(healerId)!.channel;
    return channel === undefined ? 0 : secondsLeft(channel.endsAt, from);
  }

  private broadcastRaising(target: PlayerSlot, state: RaisingState, healerIds: readonly string[]): void {
    this.broadcast(this.raisingMessage(target, state, healerIds), target.sector);
  }

  /** Shows every raise the Healer holds on to anew, as their channel starting or ending changes its pace. */
  private broadcastRaisesHeldBy(healer: PlayerSlot): void {
    for (const [target, raise] of this.raisesHeldBy(healer.character.id)) this.broadcastRaising(target, 'holding', raise.holders);
  }

  /** The raise on the dreamer as it stands, or as it ended when `state` is an end. */
  private raisingMessage(target: PlayerSlot, state: RaisingState, healerIds: readonly string[]): SomnioMessage {
    const snapshot = { targetId: target.character.id, healerIds: [...healerIds], state };
    if (state !== 'holding') return { tag: 'raising', payload: { ...snapshot, progress: state === 'done' ? 1 : 0, seconds: 0 } };
    const raise = target.raise!;
    const { work } = this.raiseWorkNow(raise);
    const paused = raise.holders.map((id) => this.secondsToPace(id));
    return {
      tag: 'raising',
      payload: {
        ...snapshot,
        progress: work / COMBAT.raise.seconds,
        seconds: raiseSecondsFor(COMBAT.raise.seconds - work, paused),
        ...(paused.some((seconds) => seconds > 0) ? { pausedSeconds: paused } : {}),
      },
    };
  }

  /** Gives a standing dreamer Balance back, up to their maximum. */
  private giveBalance(slot: PlayerSlot, amount: number): void {
    const energy = slot.character.energy;
    const balanceCurrent = Math.min(energy.balanceMax, energy.balanceCurrent + amount);
    if (!isFallen(slot) && balanceCurrent !== energy.balanceCurrent) this.setEnergy(slot, { ...energy, balanceCurrent });
  }

  /** Gives a standing dreamer Spirit back, up to their maximum. */
  private giveSpirit(slot: PlayerSlot, amount: number): void {
    const energy = slot.character.energy;
    const spiritCurrent = Math.min(energy.spiritMax, energy.spiritCurrent + amount);
    if (!isFallen(slot) && spiritCurrent !== energy.spiritCurrent) this.setEnergy(slot, { ...energy, spiritCurrent });
  }

  /**
   * Every change to a dreamer's pools. `character.energy` is their only representation, so a
   * snapshot taken right after returns them. Their wounds are held to the health they miss. The
   * dreamer is told, and anyone who sees them is told when their condition changed band.
   */
  private setEnergy(slot: PlayerSlot, energy: Energy): void {
    slot.character = { ...slot.character, energy };
    slot.wounds = woundsWithin(slot.wounds, energy);
    slot.outbox.sendEncoded({ tag: 'energy', payload: energy }, this.logger);
    this.setCondition(slot);
  }

  /** Announces an entity's condition when its health crossed into another band. This is all another player learns of anyone's health but their target's and that of the dreamers near them (`sendNearbyVitals`). */
  private setCondition(entity: Holder): void {
    const condition = conditionOf(...healthOf(entity));
    if (condition === entity.condition) return;
    entity.condition = condition;
    this.broadcast({ tag: 'condition', payload: { entityId: idOf(entity), condition } }, entity.sector);
  }

  private dropUnseenTargets(): void {
    for (const slot of this.players.values()) {
      if (slot.target !== undefined && !this.seesEntity(slot, slot.target)) slot.target = undefined;
    }
  }

  /** Sends the dreamer each sector they explored more of since the last step, its cells whole. */
  private sendSeenGround(slot: PlayerSlot): void {
    if (slot.revealed.size === 0) return;
    const lands = [...slot.revealed].map((name): [string, Uint8Array] => [name, slot.character.seen.get(name)!]);
    slot.revealed.clear();
    slot.outbox.sendEncoded(this.seenGroundMessage(lands), this.logger);
  }

  /** The explored ground as a frame carries it. Stored ground of a land this build does not have, or that no longer fits the land's grid, is left out, since a client could draw none of it. */
  private seenGroundMessage(lands: readonly [name: string, cells: Uint8Array][]): SomnioMessage {
    const told = lands.filter(([name, cells]) => {
      const land = this.outdoorLands.get(name);
      return land !== undefined && fitsSeenGrid(cells, land);
    });
    told.splice(SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands);
    return { tag: 'seenGround', payload: { lands: told.map(([sector, cells]) => ({ sector, cells: encodeBase64(cells) })) } };
  }

  /**
   * Sends the dreamer the health share of their target: at once for one newly targeted, then on a
   * change, no sooner than the vitals interval after the last. The dreamer's own `energy` already
   * tells them their health, so they are sent none of their own.
   */
  private sendVitals(slot: PlayerSlot): void {
    const watched = slot.target === slot.character.id ? undefined : slot.target;
    if (slot.vitals?.entityId !== watched) slot.vitals = undefined;
    if (watched === undefined) return;
    const now = this.now();
    const health = this.healthShare(watched);
    const last = slot.vitals;
    if (last !== undefined && (last.health === health || now - last.at < VITALS_INTERVAL_MS)) return;
    slot.vitals = { entityId: watched, health, at: now };
    slot.outbox.sendEncoded({ tag: 'vitals', payload: { entityId: watched, health } }, this.logger);
  }

  /**
   * Sends the dreamer the health share of every other dreamer near them, the whole list by entity id,
   * on a change of a share or of who is near, no sooner than the vitals interval after the last.
   */
  private sendNearbyVitals(slot: PlayerSlot): void {
    const now = this.now();
    const { shares, at } = slot.nearbyVitals;
    if (now - at < VITALS_INTERVAL_MS) return;
    const near = this.nearestDreamers(slot);
    if (near.length === shares.size && near.every(({ character: { id } }) => shares.get(id) === this.healthShare(id))) return;
    const dreamers = near.map(({ character: { id } }) => ({ entityId: id, health: this.healthShare(id) })).sort((a, b) => (a.entityId < b.entityId ? -1 : 1));
    slot.nearbyVitals = { shares: new Map(dreamers.map(({ entityId, health }) => [entityId, health])), at: now };
    slot.outbox.sendEncoded({ tag: 'nearbyVitals', payload: { dreamers } }, this.logger);
  }

  /** The other dreamers the viewer sees within `NEARBY_VITALS_METERS`, the nearest where they are more than one frame carries. */
  private nearestDreamers(viewer: PlayerSlot): PlayerSlot[] {
    const away = ({ character }: PlayerSlot): number => distance(viewer.character.position, character.position);
    const near: PlayerSlot[] = [];
    for (const other of this.players.values()) {
      if (other !== viewer && this.sees(viewer, other.sector) && away(other) <= NEARBY_VITALS_METERS) near.push(other);
    }
    const { maxNearbyVitals } = SOMNIO_PROTOCOL_CONSTANTS;
    return near.length <= maxNearbyVitals ? near : near.sort((a, b) => away(a) - away(b)).slice(0, maxNearbyVitals);
  }

  /**
   * Sends the dreamer where they stand in the mind of their target, a nightmare not driven off, and
   * whom it is after (`threatStanding`): at once for one newly targeted and for a change of their
   * status or of whom it is after, and a change of their share alone no sooner than the threat
   * interval after the last.
   */
  private sendThreat(slot: PlayerSlot): void {
    const monster = slot.target === undefined ? undefined : this.monsters.get(slot.target);
    if (monster?.id !== slot.threat?.monsterId) slot.threat = undefined;
    if (monster === undefined || monster.lyingUntil !== undefined) return;
    const { status, share } = threatStanding(monster.threat, slot.character.id, monster.aimedAt);
    const told: ThreatMessage = {
      monsterId: monster.id,
      status,
      ...(share === undefined ? {} : { share }),
      ...(monster.aimedAt === undefined ? {} : { targetId: monster.aimedAt }),
    };
    const now = this.now();
    const last = slot.threat;
    if (last !== undefined && last.status === status && last.targetId === told.targetId && (last.share === share || now - last.at < THREAT_INTERVAL_MS)) return;
    slot.threat = { ...told, at: now };
    slot.outbox.sendEncoded({ tag: 'threat', payload: told }, this.logger);
  }

  /**
   * Sends each dreamer the nightmares after them, the whole list, once it is another than last sent. Past
   * the frame's cap it keeps those that came into the space first, so no one's step changes it.
   */
  private sendHunters(): void {
    const hunters = new Map<string, string[]>();
    for (const { id, aimedAt, lyingUntil } of this.monsters.values()) {
      if (aimedAt === undefined || lyingUntil !== undefined) continue;
      const after = hunters.get(aimedAt);
      if (after === undefined) hunters.set(aimedAt, [id]);
      else if (after.length < SOMNIO_PROTOCOL_CONSTANTS.maxHunters) after.push(id);
    }
    for (const [id, slot] of this.players) {
      const monsterIds = hunters.get(id) ?? [];
      if (monsterIds.length === slot.hunters.length && monsterIds.every((monsterId, index) => monsterId === slot.hunters[index])) continue;
      slot.hunters = monsterIds;
      slot.outbox.sendEncoded({ tag: 'hunters', payload: { monsterIds } }, this.logger);
    }
  }

  /** The dreamer, nightmare, or summon in the space by its id, one that can hold effects and has health. */
  private holder(entityId: string): Holder | undefined {
    return this.players.get(entityId) ?? this.monsters.get(entityId) ?? this.summons.get(entityId);
  }

  /** An entity's health as a share of its maximum, to two decimals. An NPC is always whole. */
  private healthShare(entityId: string): number {
    const entity = this.holder(entityId);
    if (entity === undefined) return 1;
    return Math.round(poolShare(...healthOf(entity)) * 100) / 100;
  }

  /** Whether the entity is in the space and stands where the viewer sees it. */
  private seesEntity(viewer: PlayerSlot, entityId: string): boolean {
    const sector = (this.players.get(entityId) ?? this.npcs.get(entityId) ?? this.monsters.get(entityId) ?? this.summons.get(entityId))?.sector;
    return sector !== undefined && this.sees(viewer, sector);
  }

  /**
   * Where each fallen dreamer in the space lies but the one sensing, nearest first, as many as one
   * frame carries.
   */
  private sensedMessage(slot: PlayerSlot): SomnioMessage {
    const from = slot.character.position;
    const fallen = [...this.players.values()]
      .filter((other) => other !== slot && isFallen(other))
      .sort((a, b) => distance(from, a.character.position) - distance(from, b.character.position))
      .slice(0, SOMNIO_PROTOCOL_CONSTANTS.maxSensedBearings);
    return {
      tag: 'sensed',
      payload: { bearings: fallen.map(({ character }) => ({ name: character.name, x: character.position.x, z: character.position.z })) },
    };
  }

  /**
   * Shows every dreamer who senses the fallen, but `excluding`, where each fallen dreamer lies now. A
   * fallen dreamer moves only as another moves them, so only that, a fall, a raise, or a coming or
   * going changes it.
   */
  private fallenChanged(excluding?: PlayerSlot): void {
    for (const slot of this.players.values()) {
      if (slot !== excluding && sensesFallen(slot)) slot.outbox.sendEncoded(this.sensedMessage(slot), this.logger);
    }
  }

  /** Where the player stands now, a seated one on their place's point; `undefined` for anyone not in this space. */
  positionOf(entityId: string): Point | undefined {
    return this.players.get(entityId)?.character.position;
  }

  /** Whether the player lies fallen; `false` for anyone not in this space. */
  isFallen(entityId: string): boolean {
    const slot = this.players.get(entityId);
    return slot !== undefined && isFallen(slot);
  }

  /**
   * Replaces what the dreamer has grown into, and tells them, and everyone who sees them of a level
   * risen. A level risen, however many at once, fills a standing dreamer's pools to their new maxima,
   * from the world, so it raises no threat and earns nothing. A fallen dreamer's pools stay as they
   * are, since only the raise stands them up. A talent can change a pool's maximum, which then takes
   * effect where it changed, healing nothing. A talent that lets them sense the fallen shows them at
   * once where each lies, and one lost clears what they sensed.
   */
  private updateProgression(slot: PlayerSlot, progression: Progression): void {
    const sensed = sensesFallen(slot);
    const risen = progression.level !== slot.character.progression.level;
    slot.character = { ...slot.character, progression };
    slot.outbox.sendEncoded({ tag: 'progression', payload: progressionMessage(progression) }, this.logger);
    if (risen) this.broadcast({ tag: 'levelUp', payload: { entityId: slot.character.id, level: progression.level } }, slot.sector);
    if (sensed !== sensesFallen(slot)) {
      slot.outbox.sendEncoded(sensed ? { tag: 'sensed', payload: { bearings: [] } } : this.sensedMessage(slot), this.logger);
    }
    if (risen && !isFallen(slot)) this.setEnergy(slot, fullPools(this.statsFor(slot)));
    else this.settleMaxima(slot);
  }

  /** What the dreamer's level, people, talents, and the worn gear that counts at their level add to the rules (`countingStats`). */
  private statsFor(slot: PlayerSlot): Stats {
    return readingsOf(slot).stats;
  }

  /**
   * Whether a nightmare fights the dreamer: some nightmare not driven off holds them or their summon on its
   * table, at any threat. A chase puts them there before either side strikes, and so does a Challenge. A
   * nightmare that gives up clears its table, and one drops them as they fall, leave, or go unseen. An egg
   * fights no one.
   */
  private inFight(slot: PlayerSlot): boolean {
    const id = slot.character.id;
    const summonId = summonEntityId(id);
    for (const monster of this.monsters.values()) {
      if (monster.lyingUntil !== undefined || hatchesOf(monster) !== undefined) continue;
      if (monster.threat.has(id) || monster.threat.has(summonId)) return true;
    }
    return false;
  }

  /** What the steps of their role's set that the dreamer wears enough of change in the rules. */
  private setBonusesFor(slot: PlayerSlot): SetBonuses {
    return readingsOf(slot).setBonuses;
  }

  /** Brings the dreamer's pool maxima to what their level, talents, and gear give, once any of them has changed. */
  private settleMaxima(slot: PlayerSlot): void {
    const energy = slot.character.energy;
    const maxima = maxPools(this.statsFor(slot));
    if (maxima.healthMax !== energy.healthMax || maxima.balanceMax !== energy.balanceMax || maxima.spiritMax !== energy.spiritMax) {
      this.setEnergy(slot, withinMaxima(energy, maxima));
    }
  }

  /**
   * The one sink of experience: the dreamer gains it by `gained`, rising through each level it fills.
   * Gaining nothing, as for a gray nightmare or at the cap, changes nothing.
   */
  private addExperience(slot: PlayerSlot, amount: number): void {
    const progression = slot.character.progression;
    const progress = gained(progression.level, progression.experience, amount);
    if (progress.level === progression.level && progress.experience === progression.experience) return;
    this.updateProgression(slot, { ...progression, ...progress });
  }

  /** The one sink of quest progress: moves each objective of each quest the dreamer holds to what `next` makes of it, within its goal. */
  private advanceQuests(slot: PlayerSlot, next: (objective: QuestObjective, progress: number, held: QuestTerms) => number): void {
    const quests = advancedQuests(slot.character.quests, next);
    if (quests !== slot.character.quests) this.updateQuests(slot, quests);
  }

  /**
   * Replaces the dreamer's quest log, and tells them. As it comes to hold a quest that forbids striking, what
   * still harms nightmares for the dreamer stops: their harms over time end, and their Shade is recalled, which
   * it stays while they cannot act on a nightmare. A bolt already flying lands. A sleeper in their view sits up
   * for them alone once they woke it, and lies down again once they give up the quest they woke it for.
   */
  private updateQuests(slot: PlayerSlot, quests: QuestLog): void {
    const before = slot.character.quests;
    slot.character = { ...slot.character, quests };
    slot.outbox.sendEncoded({ tag: 'quests', payload: questsMessage(quests) }, this.logger);
    if (forbidsStriking(quests.active) && !forbidsStriking(before.active)) {
      this.endHarmsOf(slot.character.id);
      if (this.summons.has(summonEntityId(slot.character.id))) this.recallShade(slot);
    }
    for (const npc of this.npcs.values()) {
      if (npc.definition.wokenBy === undefined || !this.sees(slot, npc.sector)) continue;
      const posture = npcPosture(npc, quests, this.things)!;
      if (posture.pose !== npcPosture(npc, before, this.things)!.pose)
        slot.outbox.sendEncoded({ tag: 'posture', payload: { entityId: npc.id, posture } }, this.logger);
    }
  }

  /**
   * On a later board day than the space has reached, that day's bounties are chosen for every
   * dreamer in the space, and each is told theirs. Every bounty of another day goes from their log,
   * held or turned in, and they are told how many they held ran out. An offer of one ends untaken.
   * The traders' goods of the day before go. A day already reached changes nothing.
   */
  private reachBoardDay(day: number): void {
    if (this.bountyDay !== undefined && day <= this.bountyDay) return;
    this.bountyDay = day;
    this.goods.clear();
    for (const slot of this.players.values()) {
      if (slot.questOffer?.shared.definition !== undefined) this.endOffer(slot, 'didNotTake');
      const { log, ranOut } = this.onBoardDay(slot.character);
      this.updateQuests(slot, log);
      if (ranOut > 0) slot.outbox.sendEncoded({ tag: 'bountiesRanOut', payload: { count: ranOut } }, this.logger);
    }
  }

  /** The dreamer's log on the board's day the space reached (`withBoardDay`). */
  private onBoardDay({ id, quests, progression: { level } }: Character): ReturnType<typeof withBoardDay> {
    return withBoardDay(quests, this.bountyDay!, this.bountyLands, { id, level });
  }

  /** The dreamer stands at the carrier, by its id: a quest visiting it counts the visit. */
  private visit(slot: PlayerSlot, carrierId: string): void {
    this.advanceQuests(slot, visiting(carrierId));
  }

  /** Pays the coins into the dreamer's purse, or takes them out of it, up to what a purse holds (`MAX_PURSE`). */
  private addCoins(slot: PlayerSlot, coins: number): void {
    slot.inventory = { ...slot.inventory, coins: Math.min(slot.inventory.coins + coins, MAX_PURSE) };
  }

  /** Takes a purchase's coins and sends the dreamer `bought`, what they carry with it. A purse too short changes nothing and answers `false`. */
  private pay(slot: PlayerSlot, trade: TradeMessage, bought: Inventory = slot.inventory): boolean {
    if (slot.inventory.coins < trade.coins) return false;
    slot.inventory = bought;
    this.addCoins(slot, -trade.coins);
    this.sendInventory(slot, { trade });
    return true;
  }

  /** Takes on what the dreamer's request or their fall made of their inventory and sends it, or drops a request it refused. */
  private changeInventory(slot: PlayerSlot | undefined, changed: Inventory | undefined): void {
    if (slot === undefined || changed === undefined || changed === slot.inventory) return;
    slot.inventory = changed;
    this.sendInventory(slot);
  }

  /** Takes on what the dreamer's request made of what they wear or of their bag, as `changeInventory` does, but nothing `gearRefusal` holds back. */
  private changeGear(slot: PlayerSlot, changed: Inventory | undefined): void {
    if (changed !== undefined && !this.gearHeld(slot, changed)) this.changeInventory(slot, changed);
  }

  /** Whether the change to what the dreamer wears must wait, in a fight or fallen (`gearRefusal`). */
  private gearHeld(slot: PlayerSlot, changed: Inventory): boolean {
    return gearRefusal(slot.inventory, changed, this.inFight(slot), isFallen(slot)) !== undefined;
  }

  /** Every change to what a dreamer carries goes out here. Their pool maxima follow what they wear, and what others see on them follows it too. */
  private sendInventory(slot: PlayerSlot, change?: InventoryChange): void {
    slot.outbox.sendEncoded({ tag: 'inventory', payload: inventoryMessage(slot.inventory, change, slot.soldToShop) }, this.logger);
    this.settleMaxima(slot);
    this.setOutfit(slot);
  }

  /** Shows everyone who sees the dreamer what they wear and hold, when a slot's base, tier, or line changed. */
  private setOutfit(slot: PlayerSlot): void {
    const outfit = outfitOf(slot.inventory);
    if (sameOutfit(outfit, slot.outfit)) return;
    slot.outfit = outfit;
    this.broadcast({ tag: 'outfit', payload: { entityId: slot.character.id, outfit } }, slot.sector);
  }

  /**
   * Shows everyone who sees the dreamer, the dreamer included, how their body stands, when it
   * changed. A dreamer leaving their seat stands up onto `exit`, else onto their seat's exit, unless
   * a fall already stood them there. The frame names that entry, so their own client stands them
   * where the server did. Their own frame that changes their seat also names the placement revision of
   * that move, and a seated one the entry they count as having come from. A new pose or seat starts
   * the body unturned, and a floor sit counts its turns from the way the dreamer faces as it begins.
   */
  private setPosture(slot: PlayerSlot, next: Pick<PlayerSlot, 'pose' | 'seat' | 'sheathed'> & Partial<Pick<PlayerSlot, 'turn'>>, exit?: SeatEntry): void {
    const afresh = reposed(slot, next);
    const turn = afresh ? 0 : (next.turn ?? slot.turn);
    if (!afresh && next.sheathed === slot.sheathed && turn === slot.turn) return;
    const reseated = !sameSeat(next.seat, slot.seat);
    let stoodOnto: number | undefined;
    if (next.seat === undefined) {
      stoodOnto = slot.stoodOnto ?? this.standOffSeat(slot, exit);
      slot.stoodOnto = undefined;
      slot.seatEntry = undefined;
    }
    if (afresh) slot.sitFacing = next.pose === 'sitting' ? slot.character.facing : undefined;
    slot.pose = next.pose;
    slot.seat = next.seat;
    slot.turn = turn;
    slot.sheathed = next.sheathed;
    if (next.pose !== undefined) slot.attacking = false;
    const payload = { entityId: slot.character.id, posture: postureOf(slot), ...(stoodOnto === undefined ? {} : { exit: stoodOnto }) };
    if (!reseated) {
      this.broadcast({ tag: 'posture', payload }, slot.sector);
      return;
    }
    this.broadcast({ tag: 'posture', payload }, slot.sector, slot.character.id);
    const seat = seatOf(this.seats, slot.seat);
    const entry = seat === undefined || slot.seatEntry === undefined ? {} : { entry: seat.entries.indexOf(entryNearest(seat, slot.seatEntry)) };
    slot.outbox.sendEncoded({ tag: 'posture', payload: { ...payload, ...entry, placementRevision: slot.placementRevision } }, this.logger);
  }

  /**
   * Puts a seated dreamer on `exit` of their place, else on their seat's exit (`seatExit`), and
   * answers that entry's index among the place's entries, or `undefined` where there is none.
   */
  private standOffSeat(slot: PlayerSlot, exit?: SeatEntry): number | undefined {
    const seat = seatOf(this.seats, slot.seat);
    if (seat === undefined) return undefined;
    const onto = exit ?? this.seatExitOf(slot, seat);
    if (onto === undefined) return undefined;
    this.placeBySeat(slot, onto.point, slot.character.facing);
    return seat.entries.indexOf(onto);
  }

  /** Moves the dreamer as a seat's own move does, onto a place or off it, under a new placement revision. */
  private placeBySeat(slot: PlayerSlot, to: Point, facing: Heading): void {
    slot.placementRevision += 1;
    this.placePlayer(slot, to, facing);
  }

  /**
   * Moves the dreamer as another dreamer's move does, under a new placement revision, and tells them
   * alone where they now stand, since their client did not take them there. No objective counts a
   * body moved this way. A fallen dreamer moved is found there by those who sense the fallen at the
   * next flush (`flushMoves`).
   */
  private placeMoved(slot: PlayerSlot, to: Point, facing: Heading): void {
    this.breakHandling(slot);
    slot.placementRevision += 1;
    this.placePlayer(slot, to, facing);
    slot.outbox.sendEncoded({ tag: 'placed', payload: { x: to.x, z: to.z, facing, placementRevision: slot.placementRevision } }, this.logger);
    if (isFallen(slot)) this.fallenMoved = true;
  }

  /** The entry a dreamer seated on `seat` stands up onto. */
  private seatExitOf(slot: PlayerSlot, seat: PlacedSeat): SeatEntry | undefined {
    return slot.seatEntry === undefined ? undefined : seatExit(seat, slot.seatEntry, slot.turn);
  }

  /** Where the dreamer stands once up: a seated one's seat exit, else where they stand. */
  private standingPoint(slot: PlayerSlot): Point {
    const seat = seatOf(this.seats, slot.seat);
    const exit = seat === undefined ? undefined : this.seatExitOf(slot, seat);
    return exit?.point ?? slot.character.position;
  }

  /** Stands the dreamer up from whatever pose or seat their body holds, breaking off what they handle, their hands as they were, a seated one onto `exit` where given. */
  private endPose(slot: PlayerSlot, exit?: SeatEntry): void {
    this.breakHandling(slot);
    this.setPosture(slot, { pose: undefined, seat: undefined, sheathed: slot.sheathed }, exit);
  }

  /** Stands the dreamer up and draws their hands: a swing and an ability are made with what they hold. */
  private drawHands(slot: PlayerSlot): void {
    this.breakHandling(slot);
    this.setPosture(slot, { pose: undefined, seat: undefined, sheathed: false });
  }

  /** The NPC or the fixture of the space by its carrier id: where it stands, and the service its record names. */
  private carrier(carrierId: string): { position: Point; service: Service | undefined } | undefined {
    const npc = this.npcs.get(carrierId);
    if (npc !== undefined) return { position: npc.position, service: npc.definition.service };
    const fixture = this.fixtures.get(carrierId);
    return fixture === undefined ? undefined : { position: fixture.position, service: fixture.fixture.service };
  }

  /**
   * The standing dreamer within speaking distance of the named carrier, of a fixture's placement
   * center, dragging no body; `undefined` for anything else, which is dropped silently.
   */
  private carrierNear(carrierId: string, entityId: string): PlayerSlot | undefined {
    const player = this.players.get(entityId);
    const position = this.carrier(carrierId)?.position;
    if (
      player === undefined ||
      position === undefined ||
      isFallen(player) ||
      this.drags(player) ||
      !withinSpeakingDistance(player.character.position, position)
    )
      return undefined;
    return player;
  }

  /** The service the named carrier offers a dreamer who stands within speaking distance of it. Anything else is dropped silently. */
  private serviceFor(carrierId: string, entityId: string): { player: PlayerSlot; service: Service } | undefined {
    const player = this.carrierNear(carrierId, entityId);
    const service = this.carrier(carrierId)?.service;
    return player === undefined || service === undefined ? undefined : { player, service };
  }

  private questCarrier(carrierId: string): QuestCarrier {
    return { id: carrierId, service: this.carrier(carrierId)?.service };
  }

  /**
   * The carrier that gives a quest hands it to a dreamer standing at it who may take it on (`mayAccept`): one
   * they neither hold nor turned in, with room in the log and its needs met, and a trial only to one with no
   * role who holds no other trial. A carrier that offers one of the dreamer's bounties of the day
   * (`bountiesOfferedAt`) hands it on, stored by what it is (`mayTakeBounty`). Nothing is granted on taking a
   * quest on. Asking counts as a visit to the carrier, whatever the answer, and for the quest taken on as well.
   */
  handleAcceptQuest(carrierId: string, questId: string, entityId: string): void {
    const player = this.carrierNear(carrierId, entityId);
    if (player === undefined) return;
    this.visit(player, carrierId);
    const carrier = this.questCarrier(carrierId);
    const { quests, progression, people } = player.character;
    if (isQuestId(questId)) {
      if (questCarriedBy(quest(questId).giver, carrier) && mayAccept(questId, quests, { ...progression, people })) {
        this.updateQuests(player, advancedQuests(withAccepted(quests, questId), visiting(carrierId)));
      }
      return;
    }
    const bounty = bountiesOfferedAt(carrier, quests.bounties).find((offered) => bountyIdOf(offered) === questId);
    if (bounty !== undefined && mayTakeBounty(bounty, quests)) {
      this.updateQuests(player, withAcceptedBounty(quests, bounty));
    }
  }

  /**
   * The carrier that takes a quest pays for it once every objective is met. A trial makes the
   * dreamer, still without a role, the role for good, gives the role's first talent at its free rank,
   * and gives a Healer their Moonstone and a Mystic a focus, into an empty off hand or else the bag.
   * The reward's coins and gear are paid besides, the gear requiring the quest's level (`turnInLevel`).
   * The quest also gives its experience, a bounty's by the dreamer's level (`turnInExperience`).
   * While an item it gives has nowhere to go, nothing is granted and the quest waits, done, until
   * there is room. A bounty pays as its stored definition says, whatever the spawns did since.
   * Asking counts as a visit to the carrier first.
   */
  handleTurnInQuest(carrierId: string, questId: string, entityId: string): void {
    const player = this.carrierNear(carrierId, entityId);
    if (player === undefined) return;
    this.visit(player, carrierId);
    if (!isQuestId(questId) && !isBountyId(questId)) return;
    const { quests, progression } = player.character;
    const held = turnInFor(questId, quests, progression);
    if (held === undefined || !turnedInAt(held, this.questCarrier(carrierId))) return;
    const reward = heldQuest(held).reward;
    const turnedIn = held.definition === undefined ? held.questId : held.definition;
    const { role, teaches, trialItem, paysInventory } = turnInGrant(held);
    const trialGift = trialItem === undefined ? undefined : commonInstance(trialItem);
    const given: Item[] = trialGift === undefined ? [] : [trialGift];
    let inventory: Inventory | undefined = trialGift === undefined ? player.inventory : grantItem(player.inventory, trialGift, progression.level);
    if (inventory !== undefined && reward?.gear !== undefined) {
      const gear = {
        id: newItemId(),
        ...rollQuestGear(
          reward.gear,
          turnInLevel(turnedIn),
          role ?? progression.role,
          progression.spec,
          ownedItems(player.inventory),
          () => randomUnit(this.lootRandom),
          reward,
        ),
      };
      inventory = bagHasRoom(inventory) ? withItem(inventory, gear) : undefined;
      given.push(gear);
    }
    if (inventory === undefined) return;
    this.updateQuests(player, withTurnedIn(quests, questId));
    if (role !== undefined && teaches !== undefined) this.updateProgression(player, learnTalent({ ...progression, role }, teaches));
    this.addExperience(player, turnInExperience(turnedIn, progression.level));
    if (!paysInventory) return;
    player.inventory = inventory;
    if (reward?.coins !== undefined) this.addCoins(player, reward.coins);
    this.sendInventory(player, given.length === 0 ? undefined : { rewarded: given.map((item) => lootContentsMessage({ kind: 'item', item })) });
  }

  /** Gives up a quest held, wherever the dreamer is, fallen or not; what was done toward it is gone. */
  handleAbandonQuest(questId: string, entityId: string): void {
    const player = this.players.get(entityId);
    const held = player?.character.quests.active.find((candidate) => candidate.questId === questId);
    if (player === undefined || held === undefined) return;
    this.updateQuests(player, withoutQuest(player.character.quests, held.questId));
  }

  /**
   * Shares a quest the dreamer holds, any but a trial (`mayShare`), with every other standing dreamer of the
   * space within a said line's reach. Each who cannot take it on is answered for at once. Each who can is
   * offered it for `QUEST_OFFER_SECONDS`, in place of any offer they held, but one still waiting on this
   * sharer's offer of it is left as they are and not counted. The sharer is told how many were offered it,
   * ahead of the answers, or that none were when no other dreamer stands near. Otherwise nothing more is said
   * than the answers, if any. Anything else is dropped silently.
   */
  handleShareQuest(questId: string, entityId: string): void {
    const sharer = this.players.get(entityId);
    const held = sharer?.character.quests.active.find((candidate) => candidate.questId === questId);
    if (sharer === undefined || held === undefined || isFallen(sharer)) return;
    if (!mayShare(held.questId)) return;
    const shared: SharedQuest = held.definition === undefined ? { questId: held.questId } : { questId: held.questId, definition: held.definition };
    const bounty = shared.definition === undefined ? {} : { definition: shared.definition };
    const { name, position } = sharer.character;
    const near = [...this.players.values()].filter(
      (other) => other !== sharer && !isFallen(other) && distance(other.character.position, position) < SPEECH.say.reachMeters,
    );
    const answered = near
      .filter(({ questOffer }) => !(questOffer?.shared.questId === held.questId && questOffer.fromId === entityId))
      .map((recipient) => {
        const { quests, progression, people } = recipient.character;
        return { recipient, refused: shareOutcomeFor(shared, quests, { ...progression, people }) };
      });
    const offered = answered.filter(({ refused }) => refused === undefined).length;
    if (near.length === 0 || offered > 0) sharer.outbox.sendEncoded({ tag: 'questShared', payload: { reached: offered } }, this.logger);
    const endsAt = this.now() + QUEST_OFFER_SECONDS * 1000;
    for (const { recipient, refused } of answered) {
      if (refused !== undefined) {
        sharer.outbox.sendEncoded(
          { tag: 'questShareAnswer', payload: { questId: held.questId, name: recipient.character.name, outcome: refused } },
          this.logger,
        );
        continue;
      }
      this.endOffer(recipient, 'didNotTake');
      const offerId = this.newOfferId();
      recipient.questOffer = { offerId, shared, fromId: entityId, endsAt };
      recipient.outbox.sendEncoded({ tag: 'questOffer', payload: { offerId, fromName: name, questId: held.questId, ...bounty } }, this.logger);
    }
  }

  /**
   * Settles the quest offer the dreamer holds under `offerId`, and no other. Taken, the quest goes into their
   * log as the share's rules still allow, a bounty in the place of one of theirs (`withAcceptedBounty`);
   * otherwise the offer ends as those rules say. Let pass, or answered past its time, it ends untaken. An
   * answer to an offer already ended or replaced changes nothing.
   */
  handleAnswerQuestOffer(offerId: number, take: boolean, entityId: string): void {
    const receiver = this.players.get(entityId);
    const offer = receiver?.questOffer;
    if (receiver === undefined || offer?.offerId !== offerId) return;
    if (!take || this.now() >= offer.endsAt) {
      this.endOffer(receiver, 'didNotTake');
      return;
    }
    const { shared } = offer;
    const { quests, progression, people } = receiver.character;
    const refused = shareOutcomeFor(shared, quests, { ...progression, people });
    if (refused === undefined) {
      this.updateQuests(receiver, shared.definition === undefined ? withAccepted(quests, shared.questId) : withAcceptedBounty(quests, shared.definition));
    }
    this.endOffer(receiver, refused ?? 'took');
  }

  /** The one end of a quest offer: the dreamer holds it no longer, and its sharer, while still here, is told how it came out. */
  private endOffer(receiver: PlayerSlot, outcome: QuestShareOutcome): void {
    const offer = receiver.questOffer;
    if (offer === undefined) return;
    receiver.questOffer = undefined;
    this.players
      .get(offer.fromId)
      ?.outbox.sendEncoded({ tag: 'questShareAnswer', payload: { questId: offer.shared.questId, name: receiver.character.name, outcome } }, this.logger);
  }

  /**
   * Spends a point on the next rank of a talent the dreamer's build may take (`mayTake`): of their
   * role's tree or their path's in use, open in it, with a point left for it. An ability it teaches
   * takes the first empty place of the bar in use (`learnTalent`). Anywhere, but not while a
   * nightmare fights them (`inFight`). Anything else is dropped silently.
   */
  handleSpendTalent(talentId: string, entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || !isTalentId(talentId) || this.inFight(player) || !mayTake(buildOf(player), talentId)) return;
    this.updateProgression(player, learnTalent(player.character.progression, talentId));
  }

  /**
   * The master of the dreamer's role takes back every point spent in the role's tree and in the tree
   * of the path in use, keeping the first talent's free rank and another path's talents
   * (`resetBuild`), for `resetPrice`, outside a fight (`inFight`). With no point spent there or a
   * purse too short nothing changes. Anything else is dropped silently.
   */
  handleResetTalents(carrierId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked === undefined || this.inFight(asked.player)) return;
    const { player, service } = asked;
    const progression = player.character.progression;
    const { role, spec, level, talents } = progression;
    if (role === undefined || role !== masterRole(service) || pointsSpentInBuild(talents, role, spec) === 0) return;
    if (!this.pay(player, { kind: 'reset', coins: resetPrice(level) })) return;
    this.dismissSummon(player);
    this.updateProgression(player, resetBuild(progression, role));
  }

  /**
   * The master of the dreamer's role makes one of the role's paths the one in use (`chooseSpec`),
   * from level 10 (`specRefusal`), outside a fight (`inFight`), for free. Every worn item the path
   * may not wear goes to the bag first (`stowedFor`), and with no room for them the change is
   * refused. Anything else is dropped silently.
   */
  handleChooseSpec(carrierId: string, spec: Spec, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked === undefined || this.inFight(asked.player)) return;
    const { player, service } = asked;
    const progression = player.character.progression;
    if (progression.role !== masterRole(service) || specRefusal(progression, spec) !== undefined) return;
    const stowed = stowedFor(player.inventory, progression.role, spec);
    if (stowed === undefined) return;
    this.changeInventory(player, stowed);
    this.dismissSummon(player);
    this.updateProgression(player, chooseSpec(progression, spec));
  }

  /**
   * Puts the places on the bar in use, each empty or an ability the dreamer's build knows, none
   * twice (`mayPlace`), outside a fight (`inFight`). Anything else is dropped silently.
   */
  handleSetBar(places: readonly BarPlaceMessage[], entityId: string): void {
    const player = this.players.get(entityId);
    if (player === undefined || this.inFight(player) || places.some(({ abilityId }) => abilityId !== undefined && !isAbilityId(abilityId))) return;
    const bar = barOf(places);
    if (!mayPlace(buildOf(player), bar)) return;
    this.updateProgression(player, withBar(player.character.progression, bar));
  }

  /**
   * The shopkeeper shows a dreamer his goods of the day for them (`dayGoods`). They are made as the
   * dreamer first asks, from what they wear then, each under an id of its own, and stay the same all
   * day at that level and on that path. Anything else is dropped silently.
   */
  handleAskGoods(carrierId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'shopkeeper') return;
    this.reachBoardDay(boardDay(this.wallNow()));
    const { character, inventory, outbox } = asked.player;
    const day = this.bountyDay!;
    const key = goodsKey(carrierId, character);
    let goods = this.goods.get(key);
    if (goods === undefined) {
      goods = dayGoods(day, carrierId, { id: character.id, ...character.progression }, inventory.equipped).map((good) => ({ id: newItemId(), ...good }));
      this.goods.set(key, goods);
    }
    outbox.sendEncoded({ tag: 'goods', payload: { carrierId, day, goods: goods.map(itemMessage) } }, this.logger);
  }

  /**
   * The shopkeeper sells a dreamer one of his goods of the day for them, for its price, into a bag
   * with room. He keeps the good on his shelf, so the item sold is a new one. The coins and the item
   * go out together in one `inventory` frame that says what was bought. Anything else is dropped
   * silently.
   */
  handleBuy(carrierId: string, itemId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'shopkeeper') return;
    this.reachBoardDay(boardDay(this.wallNow()));
    const { player } = asked;
    const good = buyable(player.inventory, this.goods.get(goodsKey(carrierId, player.character)) ?? [], itemId);
    const inventory = good === undefined ? undefined : addItem(player.inventory, { ...good, id: newItemId() });
    if (good === undefined || inventory === undefined) return;
    this.pay(player, { kind: 'bought', ...namedItem(good), coins: goodPrice(good) }, inventory);
  }

  /**
   * The shopkeeper buys an item from the dreamer's bag, for its sale price, but never the Moonstone,
   * and holds it for them to buy back. Anything else is dropped silently.
   */
  handleSell(carrierId: string, itemId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    const sold = asked === undefined ? undefined : sellableItem(asked.player.inventory, itemId);
    if (asked?.service !== 'shopkeeper' || sold === undefined) return;
    const coins = salePrice(sold);
    asked.player.inventory = withoutItem(asked.player.inventory, sold.id);
    asked.player.soldToShop = soldToShopAfterSale(asked.player.soldToShop, sold);
    this.addCoins(asked.player, coins);
    this.sendInventory(asked.player, {
      trade: { kind: 'sold', ...namedItem(sold), coins },
    });
  }

  /**
   * The shopkeeper sells a dreamer back an item they sold him, as it was and under its own id, for
   * what he paid, into a bag with room. Anything else is dropped silently.
   */
  handleBuyBack(carrierId: string, itemId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    const item = asked === undefined ? undefined : buyBackable(asked.player.inventory, asked.player.soldToShop, itemId);
    const inventory = asked === undefined || item === undefined ? undefined : addItem(asked.player.inventory, item);
    if (asked?.service !== 'shopkeeper' || item === undefined || inventory === undefined) return;
    asked.player.soldToShop = asked.player.soldToShop.filter((sold) => sold !== item);
    this.pay(asked.player, { kind: 'boughtBack', ...namedItem(item), coins: salePrice(item) }, inventory);
  }

  /**
   * The market keeper sells a dreamer `count` of one of the market's wares, for its price each, which
   * go into the bag whole (`addItem`). Anything else is dropped silently.
   */
  handleBuyWare(carrierId: string, baseId: string, count: number, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'market' || !isMarketWare(baseId)) return;
    const { player } = asked;
    const ware = { ...commonInstance(baseId), ...itemState({ count }) };
    const inventory = addItem(player.inventory, ware);
    if (inventory !== undefined) this.pay(player, { kind: 'bought', ...namedItem(ware), coins: goodPrice(ware) }, inventory);
  }

  /**
   * A shopkeeper or the smith makes a worn item whole, or everything worn when none is named, for
   * its price (`repairPrice`). The coins and the condition change together in one `inventory` frame
   * that says what was paid. An item in the bag, a purse too short, and nothing to repair change
   * nothing. Anything else is dropped silently.
   */
  handleRepair(carrierId: string, itemId: string | undefined, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'shopkeeper' && asked?.service !== 'smith') return;
    const { player } = asked;
    const { inventory } = player;
    const repaired = withRepaired(inventory, itemId);
    const coins = repairAllPrice(inventory.equipped) - repairAllPrice(repaired.equipped);
    if (repaired === inventory) return;
    const item = itemId === undefined ? undefined : Object.values(inventory.equipped).find((worn) => worn.id === itemId);
    this.pay(player, { kind: 'repaired', coins, ...(item === undefined ? {} : { item: namedItem(item) }) }, repaired);
  }

  /** Shows a dreamer at a chest what their account keeps there, or that it could not be read. Anything else is dropped silently. */
  handleOpenChest(carrierId: string, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service === 'chest') this.sendChest(carrierId, asked.player);
  }

  /** Puts an item of the dreamer's bag on a shelf of the chest, or moves one within it (`putInChest`). Anything else is dropped silently. */
  handlePutInChest(carrierId: string, itemId: string, shelf: number, place: number | undefined, entityId: string): void {
    this.changeChest(carrierId, entityId, (inventory, chest) => putInChest(inventory, chest, itemId, shelf, place));
  }

  /** Takes an item out of the chest into the dreamer's bag (`takeFromChest`). Anything else is dropped silently. */
  handleTakeFromChest(carrierId: string, itemId: string, place: number | undefined, entityId: string): void {
    this.changeChest(carrierId, entityId, (inventory, chest) => takeFromChest(inventory, chest, itemId, place));
  }

  /**
   * Sells a dreamer the next shelf of their account's chest (`withShelf`), for its price. The coins
   * and the shelf change together, and the `chest` frame follows the `inventory` that says what was
   * paid. Anything else is dropped silently.
   */
  handleBuyShelf(carrierId: string, shelf: number, entityId: string): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'chest' || asked.player.inventory.chest === undefined) return;
    const { player } = asked;
    const chest = withShelf(asked.player.inventory.chest, shelf);
    const coins = SHELF_PRICES[shelf];
    if (chest === undefined || coins === undefined) return;
    if (this.pay(player, { kind: 'shelf', coins }, { ...player.inventory, chest })) this.sendChest(carrierId, player);
  }

  /**
   * Takes on what `move` makes of the dreamer's bag and the chest they stand at, and sends the
   * `inventory` where the bag changed, then the `chest`. Both wait for the next checkpoint, which
   * saves them together, so a crash undoes the whole move. One `move` refuses, or at a chest that
   * could not be read, changes nothing.
   */
  private changeChest(
    carrierId: string,
    entityId: string,
    move: (inventory: Inventory, chest: Chest) => { inventory: Inventory; chest: Chest } | undefined,
  ): void {
    const asked = this.serviceFor(carrierId, entityId);
    if (asked?.service !== 'chest' || asked.player.inventory.chest === undefined) return;
    const { player } = asked;
    const { inventory } = player;
    const moved = move(inventory, asked.player.inventory.chest);
    if (moved === undefined) return;
    player.inventory = { ...moved.inventory, chest: moved.chest };
    if (moved.inventory !== inventory) this.sendInventory(player);
    this.sendChest(carrierId, player);
  }

  private sendChest(carrierId: string, slot: PlayerSlot): void {
    slot.outbox.sendEncoded({ tag: 'chest', payload: chestMessage(carrierId, slot.inventory.chest) }, this.logger);
  }

  /** The players in the space, by character id. */
  playerIds(): string[] {
    return [...this.players.keys()];
  }

  /** The player's snapshot, bumping `lastSeen` so the `last_seen` guard can order it against a racing snapshot of theirs. */
  snapshotForPlayer(entityId: string): PlayerCheckpoint | undefined {
    const slot = this.players.get(entityId);
    return slot === undefined ? undefined : this.checkpointOf(slot, new Date());
  }

  /**
   * The player's checkpoint as of `now`, its `lastSeen` strictly after their last one's, so two taken
   * in one millisecond still order. A seated dreamer is saved standing on their seat's exit, since
   * a dreamer back inside the seat's collider could not move.
   */
  private checkpointOf(slot: PlayerSlot, now: Date): PlayerCheckpoint {
    slot.character = { ...slot.character, lastSeen: nextLastSeen(slot.character.lastSeen, now) };
    return { character: { ...slot.character, position: this.standingPoint(slot) }, inventory: slot.inventory };
  }

  /** Whether a body of `radius` at the point would overlap a player, an NPC, or a monster but `except`. A fallen body still counts; a lying monster does not. */
  private overlapsEntity(point: Point, radius: number, except?: MonsterRuntime): boolean {
    for (const slot of this.players.values()) {
      if (distance(point, slot.character.position) < radius + SOMNIO_CONSTANTS.playerRadius) return true;
    }
    if (this.npcBodies.some((npc) => distance(point, npc) < radius + npc.radius)) return true;
    for (const monster of this.monsters.values()) {
      if (monster === except || monster.lyingUntil !== undefined) continue;
      if (distance(point, monster.position) < radius + monster.kind.radius) return true;
    }
    return false;
  }

  private sees(viewer: PlayerSlot, sector: string): boolean {
    return this.interest.get(viewer.sector)!.has(sector);
  }

  /** Encode once and fan out to every player who can see `sector`, but for `excluding`. */
  private broadcast(message: SomnioMessage, sector: string, excluding?: string): void {
    const frame = encodeOrWarn(message, this.logger);
    if (frame === undefined) return;
    for (const [id, viewer] of this.players) {
      if (id !== excluding && this.sees(viewer, sector)) viewer.outbox.send(frame);
    }
  }

  /** Encode once and fan out to every player who can see `sector`, `told` in place of `message` to each of `toldIds`. */
  private broadcastTold(message: SomnioMessage, told: SomnioMessage, sector: string, toldIds: ReadonlySet<string>): void {
    const frame = encodeOrWarn(message, this.logger);
    const toldFrame = encodeOrWarn(told, this.logger);
    if (frame === undefined || toldFrame === undefined) return;
    for (const [id, viewer] of this.players) {
      if (this.sees(viewer, sector)) viewer.outbox.send(toldIds.has(id) ? toldFrame : frame);
    }
  }

  /** Encode once and send to every player who sees any of `sectors`, each once. */
  private broadcastToViewersOf(message: SomnioMessage, sectors: readonly string[]): void {
    const frame = encodeOrWarn(message, this.logger);
    if (frame === undefined) return;
    for (const viewer of this.players.values()) {
      if (sectors.some((sector) => this.sees(viewer, sector))) viewer.outbox.send(frame);
    }
  }

  private sectorMessage(name: string): SomnioMessage {
    const sector = sectorView(this.sectorNamed(name));
    const outdoorDoorIds = this.outdoorDoorIds.get(name)!;
    const landLevels = this.landLevels.get(name)!;
    return {
      tag: 'sector',
      payload: { sector, ...(outdoorDoorIds.length === 0 ? {} : { outdoorDoorIds }), ...(landLevels.length === 0 ? {} : { landLevels }) },
    };
  }

  /** Every entity but the player `excluding`, with the sector it stands in, as the dreamer with the log `quests` sees it. */
  private entities(quests: QuestLog, excluding?: string): { sector: string; entity: EntityMessage }[] {
    const result: { sector: string; entity: EntityMessage }[] = [];
    for (const [id, slot] of this.players) {
      if (id !== excluding) result.push({ sector: slot.sector, entity: this.playerEntity(slot) });
    }
    for (const npc of this.npcs.values()) result.push({ sector: npc.sector, entity: this.npcEntity(npc, quests) });
    for (const monster of this.monsters.values()) result.push({ sector: monster.sector, entity: this.monsterEntity(monster) });
    for (const summon of this.summons.values()) result.push({ sector: summon.sector, entity: this.summonEntity(summon) });
    return result;
  }

  private playerEntity(slot: PlayerSlot): EntityMessage {
    const posture = postureOf(slot);
    return {
      id: slot.character.id,
      kind: 'player',
      people: slot.character.people,
      name: slot.character.name,
      radius: SOMNIO_CONSTANTS.playerRadius,
      x: slot.character.position.x,
      z: slot.character.position.z,
      facing: slot.character.facing,
      gait: slot.gait,
      condition: slot.condition,
      level: slot.character.progression.level,
      outfit: slot.outfit,
      ...(Object.keys(posture).length > 0 ? { posture } : {}),
    };
  }

  private npcEntity(npc: NPCRuntime, quests: QuestLog): EntityMessage {
    const posture = npcPosture(npc, quests, this.things);
    return {
      id: npc.id,
      kind: 'npc',
      characterModelId: npc.definition.characterModelId,
      name: npc.definition.name,
      radius: SOMNIO_CONSTANTS.npcRadius,
      x: npc.position.x,
      z: npc.position.z,
      facing: npc.seat?.facing ?? npc.definition.facing,
      gait: DEFAULT_GAIT,
      condition: 'hale',
      ...(npc.definition.service === undefined ? {} : { service: npc.definition.service }),
      ...(npc.definition.outfit === undefined ? {} : { outfit: npc.definition.outfit }),
      ...(posture === undefined ? {} : { posture }),
    };
  }

  private monsterEntity(monster: MonsterRuntime): EntityMessage {
    const rank = nightmareRankOf(monster);
    const posture = nightmarePosture(monster);
    return {
      id: monster.id,
      kind: 'monster',
      characterModelId: monster.kind.characterModelId,
      name: monster.kind.name,
      radius: monster.kind.radius,
      x: monster.position.x,
      z: monster.position.z,
      facing: monster.facing,
      gait: monster.gait,
      condition: monster.condition,
      level: monster.kind.level,
      ...(rank === undefined ? {} : { rank }),
      ...eliteOf(monster),
      ...(posture === undefined ? {} : { posture }),
    };
  }

  /** A summon as everyone who sees it is shown it, at its owner's level and naming them. */
  private summonEntity(summon: SummonRuntime): EntityMessage {
    return {
      id: summon.id,
      kind: 'summon',
      characterModelId: 'shade',
      name: 'Shade',
      radius: SOMNIO_CONSTANTS.playerRadius,
      x: summon.position.x,
      z: summon.position.z,
      facing: summon.facing,
      gait: summon.gait,
      condition: summon.condition,
      level: this.players.get(summon.ownerId)!.character.progression.level,
      ownerId: summon.ownerId,
    };
  }
}

/** The space's live doors whose counterparts lie in other spaces, with both openings. A pair within one space carries no voice: it is already heard there. */
function doorwaysOut(world: LoadedWorld, space: Space<Sector>): Doorway[] {
  const doorways: Doorway[] = [];
  for (const sector of space.sectors) {
    for (const door of sector.doors) {
      const counterpart = counterpartOf(world, door);
      if (counterpart.spaceId === space.id) continue;
      doorways.push({ near: resolveDoor(sector, door, world.registry)!.doorway, spaceId: counterpart.spaceId, far: counterpart.resolved.doorway });
    }
  }
  return doorways;
}

/**
 * Adds `amount` to a pool's carry and returns the pool with the whole units moved into it, up to
 * `max`. At the maximum the units are dropped, so nothing banks up there.
 */
function accrue(carry: PlayerSlot['carry'], pool: keyof PlayerSlot['carry'], amount: number, current: number, max: number): number {
  carry[pool] += amount;
  const whole = Math.floor(carry[pool]);
  if (whole < 1) return current;
  carry[pool] -= whole;
  return Math.min(max, current + whole);
}
