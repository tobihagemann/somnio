import { LEVEL_CAP, SOMNIO_PROTOCOL_CONSTANTS, truncateToUTF8Bytes, utf8ByteLength } from './constants.ts';
import { WireDecodingError } from './errors.ts';
import type { Placement, SectorView, Service, ThingVerb } from './sectorView.ts';
import { SERVICES, THING_VERBS, decodePlacements, decodeSectorView } from './sectorView.ts';
import {
  PROTOCOL_BYTE_CAPS,
  isAbsent,
  mapArray,
  requireArray,
  requireBase64,
  requireBool,
  requireBoundedString,
  requireBoundedStringValue,
  requireDistinctIds,
  requireEntityId,
  requireEntityIds,
  requireFloat,
  requireFloatValue,
  requireId,
  requireIdValue,
  requireIds,
  requireInt32,
  requireMeters,
  requireNested,
  requirePositiveMeters,
  requireString,
  requireStringEnum,
  requireUnitInterval,
  requireWithinByteCap,
} from './validate.ts';

/**
 * The message payloads of the protocol package. One interface per payload, property
 * names verbatim, plus a runtime decoder per payload so an inbound frame is rejected at the
 * boundary rather than deep in a handler.
 */

/**
 * The string literal sets of the wire. Each array is the single declaration; the union is derived
 * from it and the decoders validate against it.
 */
export const ENTITY_KINDS = ['player', 'npc', 'monster', 'summon'] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

export const GAITS = ['walk', 'jog', 'run'] as const;
export type Gait = (typeof GAITS)[number];

/** Where a dreamer wears an item, a bracelet on either wrist. */
export const EQUIP_SLOTS = ['mainHand', 'offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet', 'neck', 'bracelet1', 'bracelet2'] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

/** The slots a dreamer holds an item in, one to a hand. */
export const HANDS = ['mainHand', 'offHand'] as const satisfies readonly EquipSlot[];
export type Hand = (typeof HANDS)[number];

/** How many stat lines an item rolls beyond its base: common none, uncommon one or two, rare three or four, and epic none, its lines being its design's. */
export const RARITIES = ['common', 'uncommon', 'rare', 'epic'] as const;
export type Rarity = (typeof RARITIES)[number];

export const LOGIN_RESULTS = ['ok', 'badCredentials', 'alreadyLoggedIn', 'throttled'] as const;
export type LoginResult = (typeof LOGIN_RESULTS)[number];

export const REGISTER_RESULTS = ['ok', 'emailExists', 'failure', 'throttled'] as const;
export type RegisterResult = (typeof REGISTER_RESULTS)[number];

export const CHARACTER_RESULTS = ['ok', 'nameExists', 'nameNotAllowed', 'full', 'failure'] as const;
export type CharacterResult = (typeof CHARACTER_RESULTS)[number];

export const ROLES = ['fighter', 'healer', 'mystic'] as const;
export type Role = (typeof ROLES)[number];

/**
 * The paths a role divides into from level 10, two to a role. An id names its role and how it
 * fights rather than the path's name, so a rename changes no stored value.
 */
export const SPECS = ['fighter-tank', 'fighter-blades', 'healer-mender', 'healer-warden', 'mystic-shadow', 'mystic-summoner'] as const;
export type Spec = (typeof SPECS)[number];

/** How an entity's health stands: hale at its maximum, by quarters of it below, and fallen at none. It is all another player learns of it, unless it is their target or a dreamer near them. */
export const CONDITIONS = ['hale', 'grazed', 'wounded', 'hurt', 'failing', 'fallen'] as const;
export type Condition = (typeof CONDITIONS)[number];

/** What a dreamer does for others to see. Each says a line to those near enough to hear a say. The emote wheel and window draw them in this order. */
export const EMOTES = ['wave', 'cheer', 'bow', 'salute', 'point', 'laugh', 'cry', 'dance', 'kneel', 'sit', 'lie', 'pushups', 'situps'] as const;
export type Emote = (typeof EMOTES)[number];

/** The moves by which one dreamer moves another at once, each a body the server places: trading places, and shoving away. */
export const FORCED_MOVES = ['swap', 'push'] as const;
export type ForcedMove = (typeof FORCED_MOVES)[number];

/** What a dreamer's body holds until they stand: a pose an emote began, or a seat they took. */
export const POSES = ['sitting', 'lying', 'pushups', 'situps', 'seated', 'dancing', 'kneeling', 'laughing', 'crying'] as const;
export type Pose = (typeof POSES)[number];

/** Where a dreamer handling a thing stands: just begun, or ended, with it done or broken off. */
export const HANDLING_STATES = ['begun', 'done', 'broken'] as const;
export type HandlingState = (typeof HANDLING_STATES)[number];

export const RAISING_STATES = ['holding', 'broken', 'done'] as const;
export type RaisingState = (typeof RAISING_STATES)[number];

/** Where a channeled ability stands: begun, under way as told to a dreamer who targets its user, landed, or broken off. */
export const ABILITY_PHASES = ['start', 'channel', 'done', 'broken'] as const;
export type AbilityPhase = (typeof ABILITY_PHASES)[number];

/** How a nightmare's strike at a dreamer missed, as the dreamer's own `blow` says it: blocked by a shield in the off hand, parried by a weapon held, or dodged. */
export const AVOIDANCES = ['dodge', 'parry', 'block'] as const;
export type Avoidance = (typeof AVOIDANCES)[number];

/** What a `landed` frame says landed: harm, or health given. */
export const LANDED_KINDS = ['harm', 'heal'] as const;
export type LandedKind = (typeof LANDED_KINDS)[number];

/** What the coins of a trade went for or came from, from the dreamer's side. */
export const TRADE_KINDS = ['bought', 'sold', 'boughtBack', 'repaired', 'reset', 'shelf'] as const;
export type TradeKind = (typeof TRADE_KINDS)[number];

/**
 * What sets a nightmare above its kind's ordinary run: an elite carries a trait of its own, more
 * health, and better drops, and a boss is a kind of its own with moves of its own and the best drops.
 */
export const NIGHTMARE_RANKS = ['elite', 'boss'] as const;
export type NightmareRank = (typeof NIGHTMARE_RANKS)[number];

/** What a nightmare telegraphs on the ground before it strikes there, or, for a `bud`, the harmless circle a bud fills. */
export const TELEGRAPH_KINDS = ['wail', 'sting', 'wing-gust', 'choke', 'bloom', 'bud', 'charge', 'roar', 'wave', 'pull', 'noon'] as const;
export type TelegraphKind = (typeof TELEGRAPH_KINDS)[number];

/**
 * What befalls a boss that no other frame says: it calls up summons (`call`), which come with the
 * call, or at its release for a boss that holds still to call; it enters a new phase of its fight
 * (`rouse`); every bud of one flight was tended (`fullBloom`); or its charge ran into rock (`crash`).
 */
export const BOSS_MOMENTS = ['call', 'rouse', 'fullBloom', 'crash'] as const;
export type BossMoment = (typeof BOSS_MOMENTS)[number];

/** How a bud ends as it fills: `opened` by a dreamer standing in it, or `burst` with no one there. */
export const BUD_OUTCOMES = ['opened', 'burst'] as const;
export type BudOutcome = (typeof BUD_OUTCOMES)[number];

/** What a drop lying on the ground is: an item, the trophy a nightmare leaves for a dreamer who collects it, or a pile of coins. */
export const LOOT_KINDS = ['item', 'trophy', 'coins'] as const;
export type LootKind = (typeof LOOT_KINDS)[number];

/** What a bounty asks: driving off nightmares of its kind in its land, or gathering the trophies they leave. */
export const BOUNTY_OBJECTIVES = ['driveOff', 'collect'] as const;
export type BountyObjective = (typeof BOUNTY_OBJECTIVES)[number];

/** How a dreamer a quest was shared with came out of it: took it on, let it pass, or could not take it, and why. */
export const QUEST_SHARE_OUTCOMES = ['took', 'didNotTake', 'logFull', 'holds', 'done', 'bountiesTaken', 'cannotYet'] as const;
export type QuestShareOutcome = (typeof QUEST_SHARE_OUTCOMES)[number];

/** How loudly a line is spoken, which sets how far it carries. */
export const SPEECH_KINDS = ['whisper', 'say', 'yell'] as const;
export type SpeechKind = (typeof SPEECH_KINDS)[number];

/** The languages a reader can read the world in. */
export const LOCALES = ['en', 'de'] as const;
export type Locale = (typeof LOCALES)[number];

export interface LoginMessage {
  email: string;
  password: string;
  /** Request a resumable session token alongside a successful login. Omitting it must yield no `sessionToken` frame at all. */
  requestSessionToken?: boolean;
  /** The language NPCs speak to this connection in; English when absent. */
  locale?: Locale;
}

export interface RegisterMessage {
  email: string;
  password: string;
  passwordRepeat: string;
}

export interface CreateCharacterMessage {
  name: string;
  people: string;
}

/** Joins the world as one of the account's characters. */
export interface SelectCharacterMessage {
  characterId: string;
}

export interface DeleteCharacterMessage {
  characterId: string;
}

export interface MoveMessage {
  x: number;
  z: number;
  /** Continuous heading in degrees `[0, 360)` (0 = south, 90 = east). */
  facing: number;
  gait: Gait;
  /** The last placement revision the client applied, from `enterSpace` or its own `posture`, which tells the server where the report was measured from. */
  placementRevision: number;
}

export interface ClientSayMessage {
  text: string;
  kind: SpeechKind;
}

/** Plays an emote. It names no target: the server takes the dreamer's own. */
export interface EmoteMessage {
  emoteId: Emote;
}

/** Ends a pose. A seated dreamer stands up onto `entry`, an index into their place's entries, while it is reached, and else onto their seat's exit. */
export interface StandMessage {
  entry?: number;
}

/** Sits on a place of a seat, from an entry of it, or slides to it from a place beside it on the same seat. */
export interface TakeSeatMessage {
  seat: SeatRef;
}

/** Turns a sitter's body on the spot to `quarters` quarter turns from the way they sat, from 0 below `seatTurns`, while their legs have room there. */
export interface TurnMessage {
  quarters: number;
}

/** Swaps places with, or pushes, `targetId`, the dreamer the client chose. The server judges it only while that dreamer is the sender's target. */
export interface ForcedMoveMessage {
  targetId: string;
}

/** Takes hold of the fallen `targetId`, judged as a forced move is, or with `on` false lets go of whatever body the sender holds, naming none. */
export interface DragMessage {
  on: boolean;
  targetId?: string;
}

/** Starts following `leaderId`, the dreamer the sender targets, or with `on` false stops following whoever the sender follows, naming none. */
export interface FollowMessage {
  on: boolean;
  leaderId?: string;
}

/**
 * Wears an item in a slot its base fits: `slot` when given, else the free one of a bracelet's two,
 * else its first. From the bag, whatever the slot wore takes the item's place there. A bracelet worn
 * in the other bracelet slot changes slots with what that one wears.
 */
export interface EquipMessage {
  itemId: string;
  slot?: EquipSlot;
}

/** Puts what the slot wears into the bag, at its first free place. */
export interface UnequipMessage {
  slot: EquipSlot;
}

/**
 * Moves an item to a place in the bag. From another place, onto an occupied one, the two change
 * places. A worn item is put away there, or changes places with the item there when that one fits
 * its slot, or else goes to the first free place.
 */
export interface MoveItemMessage {
  itemId: string;
  place: number;
}

/** Throws an item the dreamer carries or wears to the ground a short way along `heading`, for anyone in reach to pick up. A worn one leaves its slot. */
export interface DropItemMessage {
  itemId: string;
  /** Continuous heading in degrees (0 = south, 90 = east): toward where a drag let the item go, else toward the cursor, else on a finger the way the dreamer faces. */
  heading: number;
}

/** Throws coins from the purse to the ground a short way along `heading`, as one pile anyone in reach may pick up. */
export interface DropCoinsMessage {
  /** A whole number of 1 or more. */
  amount: number;
  /** Continuous heading in degrees (0 = south, 90 = east), chosen as `DropItemMessage`'s is. */
  heading: number;
}

/** Picks up a drop lying on the ground for the dreamer, into their bag, or coins into their purse. */
export interface PickUpMessage {
  lootId: string;
}

/** Uses up one of a stack in the bag: lights a firework. */
export interface UseItemMessage {
  itemId: string;
}

/**
 * Acts on a carrier, by its id: asks an NPC to go on with its dialog, or uses a fixture.
 * The client opens what the carrier offers with it.
 */
export interface InteractMessage {
  carrierId: string;
}

/** Begins handling a thing of the land a quest held asks for, by its id: lighting it, opening it, or what else its verb says. */
export interface HandleMessage {
  thingId: string;
}

/** The entity the dreamer acts on from now on; absent clears it. */
export interface TargetMessage {
  targetId?: string;
}

/**
 * The dreamer's action on their target on or off: Attack at a nightmare, Mend at a dreamer for a
 * Healer with the Moonstone in hand, which raises a fallen one.
 */
export interface EngageMessage {
  on: boolean;
}

/** Uses an ability on the belt. It names no target: the server lands it by the dreamer's one target. */
export interface UseAbilityMessage {
  abilityId: string;
}

/** A door id is unique only within its sector, and a space can hold several sectors. */
export interface UseDoorMessage {
  sector: string;
  doorId: string;
}

/** Takes a quest on from the carrier that gives it, or turns one in at the carrier that takes it. */
export interface CarrierQuestMessage {
  carrierId: string;
  questId: string;
}

/** Gives up a quest held, wherever the dreamer is. */
export interface AbandonQuestMessage {
  questId: string;
}

/** Offers a quest held to every dreamer near enough to hear a say. */
export interface ShareQuestMessage {
  questId: string;
}

/** Takes the quest of a shared offer on, or lets it pass. It settles only the offer `offerId` names. */
export interface AnswerQuestOfferMessage {
  offerId: number;
  take: boolean;
}

/** Spends a point on the next rank of a talent, anywhere outside a fight. The talent decodes as an id: the talents are core's. */
export interface SpendTalentMessage {
  talentId: string;
}

/** Asks the master of the dreamer's role to take back every point spent in the role's tree and the tree of the path in use. */
export interface ResetTalentsMessage {
  carrierId: string;
}

/** Asks the master of the dreamer's role to make `spec` the path in use, from level 10, outside a fight, for free. */
export interface ChooseSpecMessage {
  carrierId: string;
  spec: Spec;
}

/** A place of a bar: the ability it holds, or nothing. The ability decodes as an id: the abilities are core's. */
export interface BarPlaceMessage {
  abilityId?: string;
}

/** Sets the bar in use whole, outside a fight: every place in the order of slots 2 to 6, so a gap stays a gap. */
export interface SetBarMessage {
  places: BarPlaceMessage[];
}

/** Asks the shopkeeper for the goods he shows the dreamer today, answered with `goods`. */
export interface AskGoodsMessage {
  carrierId: string;
}

/** Asks the shopkeeper to sell one of the dreamer's goods of the day, by the id `goods` gave it, into a bag with room. */
export interface BuyMessage {
  carrierId: string;
  itemId: string;
}

/** Asks the shopkeeper to buy an item from the dreamer's bag. */
export interface SellMessage {
  carrierId: string;
  itemId: string;
}

/** Asks the shopkeeper to sell back an item the dreamer sold him, for what he paid, into a bag with room. */
export interface BuyBackMessage {
  carrierId: string;
  itemId: string;
}

/** Asks the market keeper to sell `count` of a ware, from 1 to a whole stack, into a bag with room. */
export interface BuyWareMessage {
  carrierId: string;
  baseId: string;
  count: number;
}

/** Asks the smith or a shopkeeper to repair the worn item named, or everything worn. */
export interface RepairMessage {
  carrierId: string;
  itemId?: string;
}

/** Asks for the account's chest, answered with `chest`. */
export interface OpenChestMessage {
  carrierId: string;
}

/**
 * Puts an item of the bag on a shelf of the chest, at `place` or at a free one, or moves an item
 * already in the chest there. Shelves and places count from 0.
 */
export interface PutInChestMessage {
  carrierId: string;
  itemId: string;
  shelf: number;
  place?: number;
}

/** Takes an item out of the chest into the bag, at `place` there or wherever it fits. */
export interface TakeFromChestMessage {
  carrierId: string;
  itemId: string;
  place?: number;
}

/** Buys the shelf of the chest named, counted from 0, which must be the first the account does not own. Named, so a second press buys no second shelf. */
export interface BuyShelfMessage {
  carrierId: string;
  shelf: number;
}

/** The payload of a verb that says everything by its tag. */
export type EmptyMessage = Record<string, never>;

/** Redeem a stored session token in place of a password login. Accepted pre-login only. */
export interface RedeemSessionMessage {
  token: string;
  /** As on `login`. */
  locale?: Locale;
}

/** Revoke the token presented on this connection. Accepted post-attach only. */
export interface RevokeSessionMessage {
  token: string;
}

export interface HelloMessage {
  protocolVersion: number;
}

export interface LoginResultMessage {
  result: LoginResult;
}

export interface RegisterResultMessage {
  result: RegisterResult;
}

/** A point of a space, in its coordinates. */
export interface SpacePlace {
  spaceId: string;
  x: number;
  z: number;
}

/** What a client knows of a dreamer about to join: whose body, wearing what, will stand where, so it has the models there first. */
export interface JoiningDreamer {
  people: string;
  outfit: ItemPiece[];
  place: SpacePlace;
}

export interface CharacterSummaryMessage extends JoiningDreamer {
  id: string;
  name: string;
  role?: Role;
  level: number;
}

/** The account's characters, the one played last first. */
export interface CharactersMessage {
  characters: CharacterSummaryMessage[];
}

export interface CharacterResultMessage {
  result: CharacterResult;
}

/**
 * The first frame of every join. `worldSeconds` is the world clock at that moment; the client
 * extrapolates from it, so no later frame carries the time. `people` is the joining character's.
 * `placementRevision` is the placement revision the joining dreamer's moves start from.
 */
export interface EnterSpaceMessage {
  spaceId: string;
  selfId: string;
  people: string;
  worldSeconds: number;
  placementRevision: number;
}

/**
 * A sector and, for a room, the ids of its doors that open to the outdoors, the first of which that
 * resolves lets the hour's light in. Left out where there are none. The server derives them from
 * the world, so they are no part of the sector view or its file.
 */
export interface SectorMessage {
  sector: SectorView;
  outdoorDoorIds?: string[];
  /** The levels at home in the lands the sector's signposts name, left out where there are none. No client holds a land's nightmares, so the server derives these too. */
  landLevels?: LandLevels[];
}

/** The levels of the nightmares a land keeps, from the lowest to the highest. A land that keeps none has no entry. */
export interface LandLevels {
  land: string;
  lowest: number;
  highest: number;
}

/**
 * Placements of `sector` that a fight changed as they stand now, each in place of the one of its id: a
 * rock a boss cracked or brought down, or one standing whole again. It goes to everyone who sees the
 * sector, and a `sector` sent later holds them as they stand then.
 */
export interface PlacementsMessage {
  sector: string;
  placements: Placement[];
}

/** One place of a seat: a placement in a sector, and which of its places, from 0 below `maxSeatPlaces`. */
export interface SeatRef {
  sector: string;
  placementId: string;
  place: number;
}

/**
 * How a dreamer's body stands: the pose it holds, the seat it holds exactly when the pose is `seated`,
 * the way a floor sit sat down facing exactly when the pose is `sitting`, the quarter turns a sitter's
 * body has taken from the seat's way or that facing, whether its hands are sheathed, and whether it
 * stands with slot 1 on as Attack.
 */
export interface Posture {
  pose?: Pose;
  seat?: SeatRef;
  facing?: number;
  turn?: number;
  sheathed?: true;
  attacking?: true;
}

/** A player carries its `people`, which its body follows, and every other kind its `characterModelId`. */
export interface EntityMessage {
  id: string;
  kind: EntityKind;
  characterModelId?: string;
  people?: string;
  name: string;
  /** The body radius the server uses for this entity, in meters. */
  radius: number;
  x: number;
  z: number;
  facing: number;
  gait: Gait;
  condition: Condition;
  /** Present on a dreamer, a nightmare, and a summon, which carries its owner's level. */
  level?: number;
  /** Present on an NPC that offers one. */
  service?: Service;
  /** Present on a dreamer, and on an NPC dressed in a people's body. */
  outfit?: Outfit;
  /** Present on a dreamer posed, sheathed, or attacking, and on an NPC posed. */
  posture?: Posture;
  /** Present on a nightmare above its kind's ordinary run. */
  rank?: NightmareRank;
  /** The trait an elite carries, by id. */
  trait?: string;
  /** The nightmare with a name of its own this elite is, by its id. */
  named?: string;
  /** The boss that has just called the nightmare up, on the frame that shows it arriving and no other. */
  summonedBy?: string;
  /** The dreamer whose summon it is, on a summon's and no other's. */
  ownerId?: string;
}

/** An item a dreamer wears or holds: its slot, its base, the tier it rolled, and its line, which is what anyone else is shown of it. */
export interface ItemPiece {
  slot: EquipSlot;
  baseId: string;
  tier: number;
  /** Present on a role's set piece alone. */
  line?: Role;
  wearId?: never;
}

/** A piece only an NPC wears, by its id in the model registry's `npcWear`: no item, so it has no base, tier, or line. */
export interface NPCWearPiece {
  slot: EquipSlot;
  wearId: string;
  baseId?: never;
  tier?: never;
  line?: never;
}

export type OutfitPiece = ItemPiece | NPCWearPiece;

/** Everything a body wears and holds, in `EQUIP_SLOTS` order, one slot at most once. A slot left out is empty. A dreamer's pieces are items alone. */
export type Outfit = OutfitPiece[];

/** Whether two outfits match slot by slot, base by base, tier by tier, line by line, and NPC-only piece by piece. Both must be in `EQUIP_SLOTS` order. */
export function sameOutfit(a: readonly OutfitPiece[], b: readonly OutfitPiece[]): boolean {
  return (
    a.length === b.length &&
    a.every(({ slot, baseId, tier, line, wearId }, index) => {
      const other = b[index]!;
      return slot === other.slot && baseId === other.baseId && tier === other.tier && line === other.line && wearId === other.wearId;
    })
  );
}

export interface EntityMove {
  id: string;
  x: number;
  z: number;
  facing: number;
  gait: Gait;
}

export interface MovesMessage {
  moves: EntityMove[];
}

/** The last position the server accepted, sent in answer to a rejected `move`. */
export interface CorrectionMessage {
  x: number;
  z: number;
}

export interface DoorRefusedMessage {
  sector: string;
  doorId: string;
}

/** A line as one listener hears it: the server crumbles the text for each listener by distance. */
export interface SayMessage {
  /** The speaker. Through a door it names a body the listener does not have yet, which a bubble follows once it arrives. */
  entityId: string;
  name: string;
  kind: SpeechKind;
  text: string;
  /** 1 for clear speech, falling toward 0 across the band where it crumbles. */
  clarity: number;
  /** Where the voice comes from, in the listener's space. */
  x: number;
  z: number;
}

export interface Energy {
  healthCurrent: number;
  healthMax: number;
  balanceCurrent: number;
  balanceMax: number;
  spiritCurrent: number;
  spiritMax: number;
}

export interface AffixMessage {
  affixId: string;
  value: number;
}

/** One item a dreamer has, named by its own id while they keep it. */
export interface ItemMessage {
  id: string;
  baseId: string;
  tier: number;
  rarity: Rarity;
  /** The role whose set the item belongs to, present exactly when it is Epic. */
  line?: Role;
  affixes: AffixMessage[];
  /** The level a dreamer must reach to put the item on, from 1 to `LEVEL_CAP`. */
  requiredLevel: number;
  /** How worn the item is, in percent from 1 to 100. Left out on a whole one. */
  wear?: number;
  /** How many the stack holds, from 2 to `maxStack`. Left out for one. */
  count?: number;
}

/** What an item is without its stat lines: its base at a tier and a rarity, with its line when it is Epic. */
export interface ItemDesignMessage {
  baseId: string;
  tier: number;
  rarity: Rarity;
  /** The role whose set the item belongs to, present exactly when it is Epic. */
  line?: Role;
}

/**
 * What a drop is, as its owner sees it before picking it up: an item, whose stat lines the server
 * keeps until it is picked up, with how many its stack holds when more than one, the trophy of a
 * nightmare kind, or a pile of coins, 1 or more.
 */
export type LootContentsMessage =
  ({ kind: 'item'; count?: number } & ItemDesignMessage) | { kind: 'trophy'; monsterKind: string } | { kind: 'coins'; amount: number };

export interface EquippedItemMessage {
  slot: EquipSlot;
  item: ItemMessage;
}

/** An item in the bag at the place the dreamer keeps it in. */
export interface BaggedItemMessage {
  place: number;
  item: ItemMessage;
}

/**
 * A trade that produced the frame carrying it, and the coins paid or received: an item that changed
 * hands, with how many of it when more than one did, a repair, which names the item when it mended
 * one alone, a reset of talents, or a shelf of the chest.
 */
export type TradeMessage =
  | ({ kind: 'bought' | 'sold' | 'boughtBack'; count?: number; coins: number } & ItemDesignMessage)
  | { kind: 'repaired'; coins: number; item?: ItemDesignMessage }
  | { kind: 'reset' | 'shelf'; coins: number };

/** Everything a dreamer carries, whole in every frame: their coins, what they wear, one slot at most once, and their bag, one item to a place. */
export interface InventoryMessage {
  coins: number;
  equipped: EquippedItemMessage[];
  bag: BaggedItemMessage[];
  /** Present only on the frame a trade produced. */
  trade?: TradeMessage;
  /** Present only on the frame a drop to the ground produced: what was dropped. */
  dropped?: LootContentsMessage;
  /** Present only on the frame a pick-up produced: what was picked up. */
  pickedUp?: LootContentsMessage;
  /** Present only on the frame a quest's turn-in produced that gave items: each item it gave. */
  rewarded?: LootContentsMessage[];
  /** What the shopkeeper holds that the dreamer sold him, newest first, whole on every frame while he holds anything. */
  buyBack?: ItemMessage[];
}

/** The goods a shopkeeper shows the dreamer on a UTC day, whole, each under the id a `buy` names it by. */
export interface GoodsMessage {
  carrierId: string;
  /** The day's number, counted as a bounty's is. */
  day: number;
  goods: ItemMessage[];
}

/** An item in the chest, at a place of a shelf, both counted from 0. */
export interface ChestItemMessage {
  shelf: number;
  place: number;
  item: ItemMessage;
}

/**
 * The account's chest, whole in every frame: how many shelves it has and what lies on them.
 * `unavailable` is set exactly when it could not be read, and the frame then carries no shelf.
 */
export interface ChestMessage {
  carrierId: string;
  shelves: number;
  items: ChestItemMessage[];
  unavailable?: true;
}

/**
 * Where a drop was thrown from as it fell: by a dreamer, named, or from where a nightmare stood.
 * `hand` names the hand the thrown item left, when a dreamer threw it from one.
 */
export interface ThrownFromMessage {
  x: number;
  z: number;
  entityId?: string;
  hand?: Hand;
}

/**
 * A drop lying on the ground at a point of the space: for the dreamer it is sent to alone, or, with
 * `shared` set, an item or coins a dreamer dropped, which everyone who sees its sector is sent. `from` is on
 * the frame of its fall alone, never on one that shows it lying.
 */
export interface LootMessage {
  lootId: string;
  x: number;
  z: number;
  contents: LootContentsMessage;
  shared?: boolean;
  from?: ThrownFromMessage;
}

/**
 * A drop is gone from the dreamer's view: picked up, expired, taken away by a newer drop past the cap,
 * or its sector out of view. `taken` is set on a drop a dreamer picked up, which goes at once rather than fading.
 */
export interface LootGoneMessage {
  lootId: string;
  taken?: boolean;
}

/**
 * `crumbled` is set on a nightmare that crumbles where it stands rather than falling: a summon as its boss's fight ends, or a night pack's by day.
 * `hatched` is set on an egg that broke open by itself, whose hatchling the frame before it showed.
 * `fedId` names the boss a summon reached and fed, which is how it leaves the space. No two of the three are ever set together.
 * `door` names the door a dreamer took out of the space, or was dragged through after their dragger, and is absent on any other leave.
 */
export interface LeaveMessage {
  entityId: string;
  leftGame: boolean;
  crumbled?: boolean;
  hatched?: boolean;
  fedId?: string;
  door?: UseDoorMessage;
}

/** A talent a dreamer holds, at the rank they hold it. The talent decodes as an id: the talents are core's. */
export interface TalentRankMessage {
  talentId: string;
  rank: number;
}

/**
 * What a dreamer has grown into, sent to that dreamer alone: their level, the experience gathered
 * since they reached it, their role, the path in use, the talents they hold in every tree, and the
 * bar in use, every place in the order of slots 2 to 6.
 */
export interface ProgressionMessage {
  level: number;
  experience: number;
  role?: Role;
  spec?: Spec;
  talents: TalentRankMessage[];
  bar: BarPlaceMessage[];
}

/** A dreamer rising to a level, sent to everyone who sees them. */
export interface LevelUpMessage {
  entityId: string;
  level: number;
}

/** A nightmare driven off too far below a sharer to give them experience, sent to that sharer alone. The kind decodes as an id: the kinds are core's. */
export interface NoExperienceMessage {
  monsterKind: string;
}

/**
 * Whether a nightmare fights the dreamer it is sent to. While one does, no talent is spent, no tree
 * reset, no path taken, and no bar set. Sent to that dreamer alone as it changes, never at a join: a
 * dreamer enters every space out of a fight.
 */
export interface FightMessage {
  on: boolean;
}

/** What a bounty's quest id names: the UTC day it is offered on, its land (a sector's name), the kind of nightmare, and what it asks. */
export interface BountyIdParts {
  day: number;
  land: string;
  monsterKind: string;
  objective: BountyObjective;
}

/** A bounty as the server generated it from its land's monster spawns, which the client cannot, since a `sector` frame carries no spawns. */
export interface BountyMessage extends BountyIdParts {
  count: number;
  /** `gear` is the tier of the item it pays, absent when it pays coins alone. */
  reward: { coins: number; gear?: number };
}

/** A quest a dreamer holds, with what they have done toward each of its objectives, in order, and for a bounty what it is. */
export interface HeldQuestMessage {
  questId: string;
  progress: number[];
  /** The things of the land handled for it, by id, left out while there are none. */
  handled?: string[];
  definition?: BountyMessage;
}

/** The quests a dreamer holds and those they turned in, and their bounties of the day, taken or not, sent to that dreamer alone. */
export interface QuestsMessage {
  active: HeldQuestMessage[];
  done: string[];
  bounties: BountyMessage[];
}

/** `fromName`, a dreamer near this one, shared a quest with them, for a bounty with what it is. They answer it by `offerId`. */
export interface QuestOfferMessage {
  offerId: number;
  fromName: string;
  questId: string;
  definition?: BountyMessage;
}

/**
 * Answers a `shareQuest` that offered the quest to anyone, with how many, or with 0 when no other
 * dreamer stands near. A share every near dreamer refused gets only their `questShareAnswer`s.
 */
export interface QuestSharedMessage {
  reached: number;
}

/** How one dreamer a quest was shared with came out of it, told to the sharer. */
export interface QuestShareAnswerMessage {
  questId: string;
  name: string;
  outcome: QuestShareOutcome;
}

/** How many bounties the dreamer held ran out as the board turned. */
export interface BountiesRanOutMessage {
  count: number;
}

/**
 * The cells of outdoor sector `sector` a dreamer has explored, as the base64 text (`encodeBase64`) of
 * one bit a cell. What each bit means is `SeenGround`'s in core.
 */
export interface SeenLandMessage {
  sector: string;
  cells: string;
}

/**
 * The ground a dreamer has explored, sent to them alone: all of it as they join, and later each land
 * that gained some, its cells whole. A land no frame named holds none.
 */
export interface SeenGroundMessage {
  lands: SeenLandMessage[];
}

export interface ConditionMessage {
  entityId: string;
  condition: Condition;
}

/** What a dreamer wears and holds, sent when it changes. */
export interface OutfitMessage {
  entityId: string;
  outfit: ItemPiece[];
}

/**
 * How a dreamer's body stands, sent when it changes. A frame that takes them off a seat carries
 * `exit`, the index among their place's entries of the entry the server stood them up onto. The
 * dreamer's own frame that seats them, slides them, or takes them off a seat also carries the
 * `placementRevision` that move made. A seated one of those also carries `entry`, the index of the
 * entry they count as having come from, from which their exit is found.
 */
export interface PostureMessage {
  entityId: string;
  posture: Posture;
  exit?: number;
  entry?: number;
  placementRevision?: number;
}

/** Whom an emote was aimed at. A nightmare's `name` is its kind's name, and `trait` an elite's trait id, as its `entity` carries them. */
export interface EmoteTargetMessage {
  id: string;
  kind: EntityKind;
  name: string;
  trait?: string;
  named?: string;
}

/** What an emote says in chat: the emoter's name, and whom they aimed it at. */
export interface EmoteLineMessage {
  name: string;
  target?: EmoteTargetMessage;
}

/** A dreamer emoted. `line` is present only for a listener near enough to hear a say. */
export interface EmotedMessage {
  entityId: string;
  emoteId: Emote;
  line?: EmoteLineMessage;
}

/** A point of the space a moved body was given. */
export interface PointMessage {
  x: number;
  z: number;
}

/**
 * A dreamer moved another at once: `targetTo` is where the server put the target, and on a swap
 * `actorTo` where it put the mover, which a push leaves standing.
 */
export interface MovedMessage {
  move: ForcedMove;
  actorId: string;
  targetId: string;
  actorTo?: PointMessage;
  targetTo: PointMessage;
}

/** Who holds the fallen `targetId`, left out once they let go. `taken` marks the moment a hold begins, which no replay carries. */
export interface HeldMessage {
  targetId: string;
  holderId?: string;
  taken?: true;
}

/** Where the server put the dreamer it is sent to, under the placement revision that move made. */
export interface PlacedMessage {
  x: number;
  z: number;
  facing: number;
  placementRevision: number;
}

/** The dreamer named `name` started following the dreamer it is sent to, or with `on` false stopped. */
export interface FollowedMessage {
  name: string;
  on: boolean;
}

/** The health of the dreamer's target, as a share of its maximum. Sent to that dreamer alone. */
export interface VitalsMessage {
  entityId: string;
  health: number;
}

/**
 * The health of each other dreamer near the one it is sent to, as `vitals` carries a target's. Whole
 * in every frame, and empty when no one is near.
 */
export interface NearbyVitalsMessage {
  dreamers: VitalsMessage[];
}

/** An effect its holder holds, with the seconds it has left; without them it lasts as long as its holder. */
export interface HeldEffectMessage {
  effectId: string;
  seconds?: number;
}

/** Every effect an entity holds, whole in every frame. Sent to the entity and to everyone who sees its sector. */
export interface EffectsMessage {
  entityId: string;
  effects: HeldEffectMessage[];
}

/**
 * One swing or strike, landed or not. `evaded` is set on a swing its nightmare evaded, landing
 * nothing. `hand` is set on a swing of a weapon in the off hand, and left out for every other.
 *
 * The attacker's and the target's own frames say more, and everyone else's none of it: on a hit,
 * the health that landed (`amount`, 0 where a shield took it all), what a shield took of it
 * (`absorbed`, at least 1), and `crit` on a critical strike; on a nightmare's miss at a dreamer, how
 * it missed (`avoided`).
 */
export interface BlowMessage {
  attackerId: string;
  targetId: string;
  hit: boolean;
  evaded?: boolean;
  hand?: 'offHand';
  amount?: number;
  absorbed?: number;
  crit?: true;
  avoided?: Avoidance;
}

/**
 * A boss flung its blow at `targetId`, out of its reach: it lands `seconds` later, by the `blow` it then
 * sends. With no such `blow` it struck nobody. It goes to everyone who sees the boss's sector then.
 */
export interface BlowFlungMessage {
  attackerId: string;
  targetId: string;
  seconds: number;
}

/**
 * An entity used an ability. `targetId` is whom it landed on, absent when that is the user or the
 * ability lands round them. A channeled ability carries its `phase`, and an instant one none.
 * `seconds` is the channel's length on `start` and the seconds left on `channel`, and is carried
 * with no other phase. `evaded` is set on harm or an effect its nightmare evaded, landing nothing.
 */
export interface AbilityMessage {
  entityId: string;
  abilityId: string;
  targetId?: string;
  phase?: AbilityPhase;
  seconds?: number;
  evaded?: boolean;
}

export interface AbilityCooldownMessage {
  abilityId: string;
  seconds: number;
}

/** The seconds left on each forced move's cooldown, and on following's. A move left out is ready. */
export interface MoveCooldownsMessage {
  swapSeconds?: number;
  pushSeconds?: number;
  followSeconds?: number;
}

/**
 * The seconds left on each of the dreamer's running cooldowns, the global one beside each
 * ability's own, and the forced moves', whole in every frame. An ability left out is ready, and
 * so are the moves while `moves` is left out. Sent to that dreamer alone.
 */
export interface CooldownsMessage {
  globalSeconds: number;
  cooldowns: AbilityCooldownMessage[];
  moves?: MoveCooldownsMessage;
}

/**
 * A raise on a fallen dreamer as it stands, whole in every frame. While `holding`, `healerIds` are
 * the Healers holding on in the order they took hold, `progress` is the share done, and `seconds`
 * the time left at their pace. Each adds their pace once a channel of theirs ends, and
 * `pausedSeconds` gives the seconds before each does, in the order of `healerIds`, left out while
 * every one adds it now. `done` and `broken` name the Healers holding on just before the end,
 * with `seconds` 0 and `progress` 1 when done, 0 when broken.
 */
export interface RaisingMessage {
  targetId: string;
  healerIds: string[];
  state: RaisingState;
  progress: number;
  seconds: number;
  pausedSeconds?: number[];
}

/**
 * A dreamer handles a thing, shown to everyone who sees them. `verb` is what they do to it, which
 * says how long it takes. What it changes is the dreamer's alone, so nobody else is told of it.
 */
export interface HandlingMessage {
  entityId: string;
  thingId: string;
  verb: ThingVerb;
  state: HandlingState;
}

/**
 * A Healer mended a dreamer: by a touch, Shared Light, a Pool of Light, Moonstrike, or Moonlit Edge.
 * Only the Healer's and the mended dreamer's own frames carry the health it gave (`amount`), `crit`
 * on a critical heal, and what it would have given past full Health (`overheal`, at least 1),
 * because another player learns a dreamer's health only as its condition, or as a share, in
 * `vitals` while targeting them and in `nearbyVitals` while near them.
 */
export interface MendMessage {
  targetId: string;
  amount?: number;
  crit?: true;
  overheal?: number;
}

/**
 * Harm or health that landed with no `blow` or `mend` to carry it, sent only to the dreamer who did
 * it and the dreamer it landed on: a Dream-Bolt, a tick of Creeping Dark, a boss's move, a boss's
 * harm with no blow, the share Stand Between takes, a tick of a heal over time, and every heal no
 * `mend` shows. `amount` is what landed, `crit` marks a critical strike, `absorbed` (at least 1) what
 * a shield took of a harm, and `overheal` (at least 1) what a heal would have given past full Health.
 */
export interface LandedMessage {
  targetId: string;
  kind: LandedKind;
  amount: number;
  crit?: true;
  absorbed?: number;
  overheal?: number;
}

/**
 * Where the dreamer stands in the mind of the nightmare they target, sent to them alone as it
 * changes, and with `targetId` the target of their target. `status` is 3 while it is after them
 * and no one else's threat comes within nine tenths of theirs (`THREAT_CLOSE_SHARE` in core), 2
 * while it is after them and someone's does, 1 while it is after someone else and their threat
 * comes within that share of theirs, and 0 otherwise. `share` is their threat in whole percent of
 * the threat of whom it is after, or while it is after them of the highest of the rest, or while it
 * is after no one of the highest on its table. It is left out while they stand on no table, while
 * it is after them alone, or while that threat is none. `targetId` names whom it is after, left out
 * while it is after no one.
 */
export interface ThreatMessage {
  monsterId: string;
  status: number;
  share?: number;
  targetId?: string;
}

/** The nightmares after the dreamer it is sent to, whole in every frame and empty when none is. */
export interface HuntersMessage {
  monsterIds: string[];
}

/**
 * A Pool of Light, the light a Moonmender's Shared Light leaves on the ground, lying round `x`/`z`
 * out to `radius` meters, `id` naming it among the space's pools, with the seconds it has left. It
 * goes to everyone who sees its sector as it is laid, and with the seconds left to a dreamer who
 * comes into view of it. It goes with none left as it leaves a dreamer's view, or as its caster
 * leaves the space and it ends. Running out sends nothing.
 */
export interface PoolOfLightMessage {
  id: string;
  x: number;
  z: number;
  radius: number;
  seconds: number;
}

/** A firework lit at a point of the space, sent to everyone who sees its sector as it is lit. Everyone's bursts are drawn from `seed`, a 32-bit signed integer, so all see the same. */
export interface FireworkMessage {
  x: number;
  z: number;
  seed: number;
}

/**
 * The tide on the beach a boss of `sector` keeps, laid round the spot at `x`/`z` it rests on: `meters`
 * of sand lie dry as it is sent, and the tide line is on its way to leave `to` of them, at the pace
 * core's table gives. It goes to everyone who sees the sector as the tide turns, and as the sector
 * comes into a dreamer's view, whether or not a boss stands there or the tide has moved.
 */
export interface TideMessage {
  sector: string;
  x: number;
  z: number;
  meters: number;
  to: number;
}

/**
 * An area on the ground that `casterId` strikes once `seconds` have run, hitting every dreamer inside it whom
 * nightmares do not leave alone, or a bud that fills over them. Its shape and size are its kind's, which both
 * sides read from core's table. It is laid at `x`/`z` and, for a line, along `heading`, fixed as it was cast.
 *
 * `reach` is how far a line runs where something stops it short of its kind's length, or how many meters of a
 * beach's sand lie before the tide line. `lanes` are the lanes of a beach it strikes, from 0 in the west.
 * `totalSeconds` is its whole warning, which may be longer than its kind's, and `seconds` never exceeds it.
 *
 * It goes to everyone who sees the caster's sector as it begins, and to a dreamer who comes into view of it
 * under way with the seconds left. Those are 0 for a line its caster is running down by then and for a wave
 * rolling in, and the wave's `ran` says for how many seconds it has rolled. Its end sends nothing but a bud's
 * `budOutcome`: it strikes, or it ends with its caster, driven off or out of view.
 */
export interface TelegraphMessage {
  id: string;
  casterId: string;
  kind: TelegraphKind;
  x: number;
  z: number;
  /** Continuous heading in degrees (0 = south, 90 = east) the move was cast along. */
  heading: number;
  reach?: number;
  lanes?: number[];
  seconds: number;
  totalSeconds: number;
  ran?: number;
}

/** The bud of telegraph `id` filled: `opened`, or `burst`. It goes to everyone who sees its caster's sector then. */
export interface BudOutcomeMessage {
  id: string;
  outcome: BudOutcome;
}

/** A moment of boss `bossId`'s fight (`BOSS_MOMENTS`). It goes to everyone who sees the boss's sector then. */
export interface BossMomentMessage {
  bossId: string;
  moment: BossMoment;
}

/**
 * `monsterId` stirred. It goes to everyone who sees the nightmare's sector, once a stir: as it begins
 * a fight, or as it sets off after its leader when its pack stirred it. A nightmare told of as it set
 * off is not told of again as it begins its own fight. It names no dreamer. A summon a boss brought
 * into its fight sends none.
 */
export interface NoticeMessage {
  monsterId: string;
}

/** Where a fallen dreamer lies, in the coordinates of the space. */
export interface SensedBearingMessage {
  name: string;
  x: number;
  z: number;
}

/**
 * The fallen dreamers in the space other than the Mystic, nearest first and at most
 * `maxSensedBearings`, whole in every frame and empty when none lies fallen. Sent only to a Mystic
 * who senses the fallen.
 */
export interface SensedMessage {
  bearings: SensedBearingMessage[];
}

export interface AdminSayMessage {
  text: string;
}

/**
 * Issued once, in response to a `Login` that asked for it. A successful `redeemSession` resolves the
 * presented token and deliberately mints no replacement, so no frame of this kind follows a resume —
 * rotating there would invalidate the credential the bounded `alreadyLoggedIn` retry still needs.
 * The raw token is returned exactly once — the server stores only a digest.
 */
export interface SessionTokenMessage {
  token: string;
  /** Seconds until expiry, so the client never has to trust its own clock offset. */
  expiresInSeconds: number;
}

/** Acknowledgment that the presented token's row is gone. */
export interface SessionRevokedMessage {
  revoked: boolean;
}

/** Sent once per login or resume: how many other browsers could still resume this account. */
export interface OtherSessionsMessage {
  count: number;
}

/** Answers `revokeOtherSessions`: whether the delete ran, and how many of the account's other sessions it ended. */
export interface OtherSessionsRevokedMessage {
  revoked: boolean;
  count: number;
}

export function decodeLoginMessage(container: Record<string, unknown>, path: string): LoginMessage {
  return {
    email: requireString(container, 'email', path),
    password: requireString(container, 'password', path),
    ...(isAbsent(container, 'requestSessionToken') ? {} : { requestSessionToken: requireBool(container, 'requestSessionToken', path) }),
    ...decodeOptionalLocale(container, path),
  };
}

function decodeOptionalLocale(container: Record<string, unknown>, path: string): { locale?: Locale } {
  return isAbsent(container, 'locale') ? {} : { locale: requireStringEnum(container, 'locale', path, LOCALES) };
}

export function decodeRegisterMessage(container: Record<string, unknown>, path: string): RegisterMessage {
  return {
    email: requireString(container, 'email', path),
    password: requireString(container, 'password', path),
    passwordRepeat: requireString(container, 'passwordRepeat', path),
  };
}

/** Both decode as plain strings: the name's cap and policy and the list of peoples are the server's to check. */
export function decodeCreateCharacterMessage(container: Record<string, unknown>, path: string): CreateCharacterMessage {
  return {
    name: requireString(container, 'name', path),
    people: requireString(container, 'people', path),
  };
}

export function decodeSelectCharacterMessage(container: Record<string, unknown>, path: string): SelectCharacterMessage {
  return { characterId: requireEntityId(container, 'characterId', path) };
}

export function decodeDeleteCharacterMessage(container: Record<string, unknown>, path: string): DeleteCharacterMessage {
  return { characterId: requireEntityId(container, 'characterId', path) };
}

export function decodeMoveMessage(container: Record<string, unknown>, path: string): MoveMessage {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: requireFloat(container, 'facing', path),
    gait: requireStringEnum(container, 'gait', path, GAITS),
    placementRevision: requireNonNegative(requireInt32(container, 'placementRevision', path), `${path}.placementRevision`),
  };
}

/**
 * The client's chat line decodes uncapped: the server answers an over-cap `clientSay` by dropping
 * it and keeping the socket open, which it can only do if the frame reaches its handler.
 */
export function decodeClientSayMessage(container: Record<string, unknown>, path: string): ClientSayMessage {
  return { text: requireString(container, 'text', path), kind: requireStringEnum(container, 'kind', path, SPEECH_KINDS) };
}

export function decodeEmoteMessage(container: Record<string, unknown>, path: string): EmoteMessage {
  return { emoteId: requireStringEnum(container, 'emoteId', path, EMOTES) };
}

export function decodeStandMessage(container: Record<string, unknown>, path: string): StandMessage {
  return isAbsent(container, 'entry') ? {} : { entry: requirePlace(container, 'entry', path, SOMNIO_PROTOCOL_CONSTANTS.maxSeatEntries, 'seat entry') };
}

export function decodeTakeSeatMessage(container: Record<string, unknown>, path: string): TakeSeatMessage {
  return { seat: decodeSeatRef(requireNested(container, 'seat', path), `${path}.seat`) };
}

export function decodeTurnMessage(container: Record<string, unknown>, path: string): TurnMessage {
  return { quarters: requirePlace(container, 'quarters', path, SOMNIO_PROTOCOL_CONSTANTS.seatTurns, 'quarter turn') };
}

function decodeSeatRef(container: Record<string, unknown>, path: string): SeatRef {
  return {
    sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName),
    placementId: requireId(container, 'placementId', path),
    place: requirePlace(container, 'place', path, SOMNIO_PROTOCOL_CONSTANTS.maxSeatPlaces, 'seat place'),
  };
}

export function decodeForcedMoveMessage(container: Record<string, unknown>, path: string): ForcedMoveMessage {
  return { targetId: requireEntityId(container, 'targetId', path) };
}

export function decodeDragMessage(container: Record<string, unknown>, path: string): DragMessage {
  const on = requireBool(container, 'on', path);
  if (!on && !isAbsent(container, 'targetId')) throw new WireDecodingError(`${path}.targetId`, 'expected no target on letting go');
  return on ? { on, targetId: requireEntityId(container, 'targetId', path) } : { on };
}

export function decodeFollowMessage(container: Record<string, unknown>, path: string): FollowMessage {
  const on = requireBool(container, 'on', path);
  if (!on && !isAbsent(container, 'leaderId')) throw new WireDecodingError(`${path}.leaderId`, 'expected no leader on stopping');
  return on ? { on, leaderId: requireEntityId(container, 'leaderId', path) } : { on };
}

export function decodeEquipMessage(container: Record<string, unknown>, path: string): EquipMessage {
  return {
    itemId: requireId(container, 'itemId', path),
    ...(isAbsent(container, 'slot') ? {} : { slot: requireStringEnum(container, 'slot', path, EQUIP_SLOTS) }),
  };
}

export function decodeUnequipMessage(container: Record<string, unknown>, path: string): UnequipMessage {
  return { slot: requireStringEnum(container, 'slot', path, EQUIP_SLOTS) };
}

export function decodeMoveItemMessage(container: Record<string, unknown>, path: string): MoveItemMessage {
  return { itemId: requireId(container, 'itemId', path), place: requirePlace(container, 'place', path, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, 'bag place') };
}

export function decodeDropItemMessage(container: Record<string, unknown>, path: string): DropItemMessage {
  return { itemId: requireId(container, 'itemId', path), heading: requireFloat(container, 'heading', path) };
}

export function decodeDropCoinsMessage(container: Record<string, unknown>, path: string): DropCoinsMessage {
  return { amount: requireCoinAmount(container, path), heading: requireFloat(container, 'heading', path) };
}

/** Loot ids decode as ids: the server names its drops. */
export function decodePickUpMessage(container: Record<string, unknown>, path: string): PickUpMessage {
  return { lootId: requireId(container, 'lootId', path) };
}

export function decodeUseItemMessage(container: Record<string, unknown>, path: string): UseItemMessage {
  return { itemId: requireId(container, 'itemId', path) };
}

export function decodeInteractMessage(container: Record<string, unknown>, path: string): InteractMessage {
  return { carrierId: requireEntityId(container, 'carrierId', path) };
}

export function decodeHandleMessage(container: Record<string, unknown>, path: string): HandleMessage {
  return { thingId: requireEntityId(container, 'thingId', path) };
}

export function decodeTargetMessage(container: Record<string, unknown>, path: string): TargetMessage {
  return isAbsent(container, 'targetId') ? {} : { targetId: requireEntityId(container, 'targetId', path) };
}

export function decodeEngageMessage(container: Record<string, unknown>, path: string): EngageMessage {
  return { on: requireBool(container, 'on', path) };
}

/** The ability id decodes as an id: the abilities are core's, so the server checks it. */
export function decodeUseAbilityMessage(container: Record<string, unknown>, path: string): UseAbilityMessage {
  return { abilityId: requireId(container, 'abilityId', path) };
}

export function decodeUseDoorMessage(container: Record<string, unknown>, path: string): UseDoorMessage {
  return {
    sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName),
    doorId: requireId(container, 'doorId', path),
  };
}

/** A bounty's quest id, `bounty:<day>:<land>:<kind>:<objective>`. */
export function bountyId({ day, land, monsterKind, objective }: BountyIdParts): string {
  return `bounty:${day}:${land}:${monsterKind}:${objective}`;
}

/**
 * What a bounty's quest id names, or `undefined` for a string that is no bounty's id: a day, a land, and a kind each within its cap, and a known objective.
 * The land is a sector's name, which may hold a colon, so the kind and the objective are read from the end.
 */
export function bountyIdParts(id: string): BountyIdParts | undefined {
  const parts = /^bounty:(?<day>0|[1-9][0-9]{0,9}):(?<land>.+):(?<monsterKind>[a-z0-9-]+):(?<objective>[A-Za-z]+)$/s.exec(id)?.groups;
  if (parts === undefined) return undefined;
  const { day = '', land = '', monsterKind = '', objective = '' } = parts;
  const known = BOUNTY_OBJECTIVES.find((candidate) => candidate === objective);
  const sound =
    Number(day) <= 2_147_483_647 && utf8ByteLength(land) <= PROTOCOL_BYTE_CAPS.sectorName && utf8ByteLength(monsterKind) <= PROTOCOL_BYTE_CAPS.identifier;
  return sound && known !== undefined ? { day: Number(day), land, monsterKind, objective: known } : undefined;
}

/** A quest's id: a committed quest's, as `requireId` checks one, or a bounty's, as `bountyIdParts` reads one. */
function requireQuestIdValue(value: unknown, path: string): string {
  const id = requireBoundedStringValue(value, PROTOCOL_BYTE_CAPS.questId, path);
  return bountyIdParts(id) === undefined ? requireIdValue(id, path) : id;
}

function requireQuestId(container: Record<string, unknown>, key: string, path: string): string {
  return requireQuestIdValue(container[key], `${path}.${key}`);
}

export function decodeCarrierQuestMessage(container: Record<string, unknown>, path: string): CarrierQuestMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    questId: requireQuestId(container, 'questId', path),
  };
}

export function decodeAbandonQuestMessage(container: Record<string, unknown>, path: string): AbandonQuestMessage {
  return { questId: requireQuestId(container, 'questId', path) };
}

export function decodeShareQuestMessage(container: Record<string, unknown>, path: string): ShareQuestMessage {
  return { questId: requireQuestId(container, 'questId', path) };
}

function requireOfferId(container: Record<string, unknown>, path: string): number {
  return requireAtLeastOne(requireInt32(container, 'offerId', path), `${path}.offerId`, 'an offer id');
}

export function decodeAnswerQuestOfferMessage(container: Record<string, unknown>, path: string): AnswerQuestOfferMessage {
  return { offerId: requireOfferId(container, path), take: requireBool(container, 'take', path) };
}

export function decodeSpendTalentMessage(container: Record<string, unknown>, path: string): SpendTalentMessage {
  return { talentId: requireId(container, 'talentId', path) };
}

export function decodeResetTalentsMessage(container: Record<string, unknown>, path: string): ResetTalentsMessage {
  return { carrierId: requireEntityId(container, 'carrierId', path) };
}

export function decodeChooseSpecMessage(container: Record<string, unknown>, path: string): ChooseSpecMessage {
  return { carrierId: requireEntityId(container, 'carrierId', path), spec: requireStringEnum(container, 'spec', path, SPECS) };
}

export function decodeSetBarMessage(container: Record<string, unknown>, path: string): SetBarMessage {
  return { places: requireBar(container, 'places', path) };
}

export function decodeAskGoodsMessage(container: Record<string, unknown>, path: string): AskGoodsMessage {
  return { carrierId: requireEntityId(container, 'carrierId', path) };
}

export function decodeBuyMessage(container: Record<string, unknown>, path: string): BuyMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    itemId: requireId(container, 'itemId', path),
  };
}

export function decodeSellMessage(container: Record<string, unknown>, path: string): SellMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    itemId: requireId(container, 'itemId', path),
  };
}

export function decodeBuyBackMessage(container: Record<string, unknown>, path: string): BuyBackMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    itemId: requireId(container, 'itemId', path),
  };
}

export function decodeBuyWareMessage(container: Record<string, unknown>, path: string): BuyWareMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    baseId: requireId(container, 'baseId', path),
    count: requireIntWithin(container, 'count', path, 1, SOMNIO_PROTOCOL_CONSTANTS.maxStack, 'a count'),
  };
}

export function decodeRepairMessage(container: Record<string, unknown>, path: string): RepairMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    ...(isAbsent(container, 'itemId') ? {} : { itemId: requireId(container, 'itemId', path) }),
  };
}

export function decodeOpenChestMessage(container: Record<string, unknown>, path: string): OpenChestMessage {
  return { carrierId: requireEntityId(container, 'carrierId', path) };
}

export function decodePutInChestMessage(container: Record<string, unknown>, path: string): PutInChestMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    itemId: requireId(container, 'itemId', path),
    shelf: requirePlace(container, 'shelf', path, SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves, 'shelf'),
    ...(isAbsent(container, 'place') ? {} : { place: requirePlace(container, 'place', path, SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces, 'chest place') }),
  };
}

export function decodeTakeFromChestMessage(container: Record<string, unknown>, path: string): TakeFromChestMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    itemId: requireId(container, 'itemId', path),
    ...(isAbsent(container, 'place') ? {} : { place: requirePlace(container, 'place', path, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, 'bag place') }),
  };
}

export function decodeBuyShelfMessage(container: Record<string, unknown>, path: string): BuyShelfMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    shelf: requirePlace(container, 'shelf', path, SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves, 'shelf'),
  };
}

export function decodeEmptyMessage(): EmptyMessage {
  return {};
}

/**
 * Uncapped on decode, like `decodeClientSayMessage`: the server's session handler answers an over-cap
 * token with `loginResult(badCredentials)` and keeps the socket open, so the cap is its concern.
 */
export function decodeRedeemSessionMessage(container: Record<string, unknown>, path: string): RedeemSessionMessage {
  return { token: requireString(container, 'token', path), ...decodeOptionalLocale(container, path) };
}

/** Uncapped like its redeem twin; the server answers an over-cap token with `sessionRevoked(false)`. */
export function decodeRevokeSessionMessage(container: Record<string, unknown>, path: string): RevokeSessionMessage {
  return { token: requireString(container, 'token', path) };
}

export function decodeHelloMessage(container: Record<string, unknown>, path: string): HelloMessage {
  return { protocolVersion: requireInt32(container, 'protocolVersion', path) };
}

export function decodeLoginResultMessage(container: Record<string, unknown>, path: string): LoginResultMessage {
  return { result: requireStringEnum(container, 'result', path, LOGIN_RESULTS) };
}

export function decodeRegisterResultMessage(container: Record<string, unknown>, path: string): RegisterResultMessage {
  return { result: requireStringEnum(container, 'result', path, REGISTER_RESULTS) };
}

function decodeCharacterSummaryMessage(container: Record<string, unknown>, path: string): CharacterSummaryMessage {
  return {
    id: requireEntityId(container, 'id', path),
    name: requireBoundedString(container, 'name', path, PROTOCOL_BYTE_CAPS.identifier),
    ...(isAbsent(container, 'role') ? {} : { role: requireStringEnum(container, 'role', path, ROLES) }),
    level: requireLevel(container, 'level', path),
    ...decodeJoiningDreamer(container, path),
  };
}

export function decodeJoiningDreamer(container: Record<string, unknown>, path: string): JoiningDreamer {
  return {
    people: requireId(container, 'people', path),
    outfit: decodeOutfit(container, 'outfit', path),
    place: decodeSpacePlace(requireNested(container, 'place', path), `${path}.place`),
  };
}

function decodeSpacePlace(container: Record<string, unknown>, path: string): SpacePlace {
  return {
    spaceId: requireBoundedString(container, 'spaceId', path, PROTOCOL_BYTE_CAPS.sectorName),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

export function decodeCharactersMessage(container: Record<string, unknown>, path: string): CharactersMessage {
  return { characters: mapArray(container, 'characters', path, SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount, decodeCharacterSummaryMessage) };
}

export function decodeCharacterResultMessage(container: Record<string, unknown>, path: string): CharacterResultMessage {
  return { result: requireStringEnum(container, 'result', path, CHARACTER_RESULTS) };
}

export function decodeEnterSpaceMessage(container: Record<string, unknown>, path: string): EnterSpaceMessage {
  const worldSeconds = requireFloat(container, 'worldSeconds', path);
  if (worldSeconds < 0) {
    throw new WireDecodingError(`${path}.worldSeconds`, `expected a non-negative number, got ${worldSeconds}`);
  }
  return {
    spaceId: requireBoundedString(container, 'spaceId', path, PROTOCOL_BYTE_CAPS.sectorName),
    selfId: requireEntityId(container, 'selfId', path),
    people: requireId(container, 'people', path),
    worldSeconds,
    placementRevision: requireNonNegative(requireInt32(container, 'placementRevision', path), `${path}.placementRevision`),
  };
}

export function decodeSectorMessage(container: Record<string, unknown>, path: string): SectorMessage {
  return {
    sector: decodeSectorView(requireNested(container, 'sector', path), `${path}.sector`),
    ...(isAbsent(container, 'outdoorDoorIds')
      ? {}
      : { outdoorDoorIds: requireIds(container, 'outdoorDoorIds', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorDoors) }),
    ...(isAbsent(container, 'landLevels')
      ? {}
      : { landLevels: mapArray(container, 'landLevels', path, SOMNIO_PROTOCOL_CONSTANTS.maxSectorSights, decodeLandLevels) }),
  };
}

function decodeLandLevels(container: Record<string, unknown>, path: string): LandLevels {
  const land = requireBoundedString(container, 'land', path, PROTOCOL_BYTE_CAPS.sectorName);
  const lowest = requireInt32(container, 'lowest', path);
  const highest = requireInt32(container, 'highest', path);
  if (lowest < 1 || highest < lowest) throw new WireDecodingError(path, `expected levels from 1 up, the lowest first, got ${lowest} and ${highest}`);
  return { land, lowest, highest };
}

export function decodePlacementsMessage(container: Record<string, unknown>, path: string): PlacementsMessage {
  return { sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName), placements: decodePlacements(container, path) };
}

/**
 * The entity name is bounded on decode for the same reason chat text is: nothing caps what the
 * server *sends*, and a name is retained three times over — in the entity map, in the roster (which
 * re-runs a collating sort on every arrival), and in the `left` chat line when the peer departs.
 *
 * **Truncated, not rejected.** This field carries operator-authored NPC and monster names as well as
 * character names, and only the character names are bounded: `maxIdentifierUTF8Bytes` is enforced
 * when a character is created, while the sector format bounds NPC and monster names nowhere.
 * Rejecting would therefore refuse a whole sector on nothing worse than a long authored label.
 * Truncating keeps the retention bound, and the plaque renderer clamps to the same constant at
 * raster time, so nothing visible is lost.
 */
export function decodeEntityMessage(container: Record<string, unknown>, path: string): EntityMessage {
  const kind = requireStringEnum(container, 'kind', path, ENTITY_KINDS);
  if (kind !== 'summon' && !isAbsent(container, 'ownerId')) throw new WireDecodingError(`${path}.ownerId`, `expected no owner on an entity of kind "${kind}"`);
  return {
    id: requireEntityId(container, 'id', path),
    kind,
    ...(kind === 'player' ? { people: requireId(container, 'people', path) } : { characterModelId: requireString(container, 'characterModelId', path) }),
    name: truncateToUTF8Bytes(requireString(container, 'name', path), PROTOCOL_BYTE_CAPS.identifier),
    radius: requirePositiveMeters(container, 'radius', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: requireFloat(container, 'facing', path),
    gait: requireStringEnum(container, 'gait', path, GAITS),
    condition: requireStringEnum(container, 'condition', path, CONDITIONS),
    ...(kind === 'npc' ? {} : { level: requireLevel(container, 'level', path) }),
    ...(isAbsent(container, 'service') ? {} : { service: requireStringEnum(container, 'service', path, SERVICES) }),
    ...(isAbsent(container, 'outfit') ? {} : { outfit: kind === 'npc' ? decodeNPCOutfit(container, 'outfit', path) : decodeOutfit(container, 'outfit', path) }),
    ...(isAbsent(container, 'posture') ? {} : { posture: decodePosture(requireNested(container, 'posture', path), `${path}.posture`) }),
    ...(isAbsent(container, 'rank') ? {} : { rank: requireStringEnum(container, 'rank', path, NIGHTMARE_RANKS) }),
    ...(isAbsent(container, 'trait') ? {} : { trait: requireId(container, 'trait', path) }),
    ...(isAbsent(container, 'named') ? {} : { named: requireId(container, 'named', path) }),
    ...(isAbsent(container, 'summonedBy') ? {} : { summonedBy: requireEntityId(container, 'summonedBy', path) }),
    ...(kind === 'summon' ? { ownerId: requireEntityId(container, 'ownerId', path) } : {}),
  };
}

/**
 * A seat is held exactly in the `seated` pose, and a facing exactly in the `sitting` one, so either
 * without the other is refused. A turn is told only of a sitter, on a seat or the floor, and a turn of
 * none by leaving it out. Drawn hands are told by leaving `sheathed` out, and a body not attacking by
 * leaving `attacking` out. A posed body is never attacking, so `attacking` beside a pose is refused.
 */
function decodePosture(container: Record<string, unknown>, path: string): Posture {
  const pose = isAbsent(container, 'pose') ? undefined : requireStringEnum(container, 'pose', path, POSES);
  const seated = pose === 'seated';
  const sitting = pose === 'sitting';
  if (seated === isAbsent(container, 'seat')) {
    throw new WireDecodingError(`${path}.seat`, seated ? 'expected the seat of a seated pose' : 'expected no seat outside the seated pose');
  }
  if (sitting === isAbsent(container, 'facing')) {
    throw new WireDecodingError(`${path}.facing`, sitting ? 'expected the facing of a floor sit' : 'expected no facing outside the sitting pose');
  }
  const turn = isAbsent(container, 'turn') ? undefined : requirePlace(container, 'turn', path, SOMNIO_PROTOCOL_CONSTANTS.seatTurns, 'quarter turn');
  if (turn === 0) throw new WireDecodingError(`${path}.turn`, 'expected a turn of 1 or more, or nothing');
  if (turn !== undefined && !seated && !sitting) throw new WireDecodingError(`${path}.turn`, 'expected no turn outside a sitting or seated pose');
  if (!isAbsent(container, 'sheathed') && !requireBool(container, 'sheathed', path)) {
    throw new WireDecodingError(`${path}.sheathed`, 'expected true or nothing');
  }
  if (!isAbsent(container, 'attacking')) {
    if (!requireBool(container, 'attacking', path)) throw new WireDecodingError(`${path}.attacking`, 'expected true or nothing');
    if (pose !== undefined) throw new WireDecodingError(`${path}.attacking`, 'expected no attacking stance in a pose');
  }
  return {
    ...(pose === undefined ? {} : { pose }),
    ...(seated ? { seat: decodeSeatRef(requireNested(container, 'seat', path), `${path}.seat`) } : {}),
    ...(sitting ? { facing: requireFloat(container, 'facing', path) } : {}),
    ...(turn === undefined ? {} : { turn }),
    ...(isAbsent(container, 'sheathed') ? {} : { sheathed: true }),
    ...(isAbsent(container, 'attacking') ? {} : { attacking: true }),
  };
}

/** A dreamer's outfit, items alone. Base ids decode as ids: the bases are core's, so the client checks them. */
function decodeOutfit(container: Record<string, unknown>, key: string, path: string): ItemPiece[] {
  return decodePieces(container, key, path, decodeItemPiece);
}

/**
 * An NPC's outfit, whose pieces may be NPC-only wear besides items. A wear id decodes as an id: the
 * registry's `npcWear` is core's, so the client checks it.
 */
export function decodeNPCOutfit(container: Record<string, unknown>, key: string, path: string): Outfit {
  return decodePieces(container, key, path, (piece, piecePath) =>
    isAbsent(piece, 'wearId') ? decodeItemPiece(piece, piecePath) : decodeNPCWearPiece(piece, piecePath),
  );
}

function decodePieces<Piece extends OutfitPiece>(
  container: Record<string, unknown>,
  key: string,
  path: string,
  decodePiece: (container: Record<string, unknown>, path: string) => Piece,
): Piece[] {
  const outfit = mapArray(container, key, path, EQUIP_SLOTS.length, decodePiece);
  refuseRepeats(
    outfit,
    ({ slot }) => slot,
    (slot, index) => new WireDecodingError(`${path}.${key}[${index}].slot`, `slot "${slot}" worn twice`),
  );
  return outfit;
}

function decodeItemPiece(container: Record<string, unknown>, path: string): ItemPiece {
  return {
    slot: requireStringEnum(container, 'slot', path, EQUIP_SLOTS),
    baseId: requireId(container, 'baseId', path),
    tier: requireTier(container, 'tier', path),
    ...(isAbsent(container, 'line') ? {} : { line: requireStringEnum(container, 'line', path, ROLES) }),
  };
}

function decodeNPCWearPiece(container: Record<string, unknown>, path: string): NPCWearPiece {
  for (const key of ['baseId', 'tier', 'line']) {
    if (!isAbsent(container, key)) throw new WireDecodingError(`${path}.${key}`, 'expected nothing beside a wear id');
  }
  return { slot: requireStringEnum(container, 'slot', path, EQUIP_SLOTS), wearId: requireId(container, 'wearId', path) };
}

function decodeEntityMove(container: Record<string, unknown>, path: string): EntityMove {
  return {
    id: requireEntityId(container, 'id', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: requireFloat(container, 'facing', path),
    gait: requireStringEnum(container, 'gait', path, GAITS),
  };
}

export function decodeMovesMessage(container: Record<string, unknown>, path: string): MovesMessage {
  return { moves: mapArray(container, 'moves', path, SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame, decodeEntityMove) };
}

export function decodeCorrectionMessage(container: Record<string, unknown>, path: string): CorrectionMessage {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

export function decodeDoorRefusedMessage(container: Record<string, unknown>, path: string): DoorRefusedMessage {
  return {
    sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName),
    doorId: requireId(container, 'doorId', path),
  };
}

/**
 * The server's chat line is capped on decode, not only on send; `requireWithinByteCap` records why
 * an uncapped inbound line freezes the tab. The name is truncated as `decodeEntityMessage` truncates
 * it, for the same reasons.
 */
export function decodeSayMessage(container: Record<string, unknown>, path: string): SayMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    name: truncateToUTF8Bytes(requireString(container, 'name', path), PROTOCOL_BYTE_CAPS.identifier),
    kind: requireStringEnum(container, 'kind', path, SPEECH_KINDS),
    text: requireWithinByteCap(requireString(container, 'text', path), PROTOCOL_BYTE_CAPS.say, `${path}.text`),
    clarity: requireUnitInterval(container, 'clarity', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

export function decodeEnergy(container: Record<string, unknown>, path: string): Energy {
  return {
    healthCurrent: requireInt32(container, 'healthCurrent', path),
    healthMax: requireInt32(container, 'healthMax', path),
    balanceCurrent: requireInt32(container, 'balanceCurrent', path),
    balanceMax: requireInt32(container, 'balanceMax', path),
    spiritCurrent: requireInt32(container, 'spiritCurrent', path),
    spiritMax: requireInt32(container, 'spiritMax', path),
  };
}

function decodeAffixMessage(container: Record<string, unknown>, path: string): AffixMessage {
  return {
    affixId: requireId(container, 'affixId', path),
    value: requireNonNegative(requireInt32(container, 'value', path), `${path}.value`),
  };
}

/** Item, base, and affix ids decode as ids: the items are core's, so core's reader checks them. */
function decodeItemMessage(container: Record<string, unknown>, path: string): ItemMessage {
  return {
    id: requireId(container, 'id', path),
    ...decodeItemDesignMessage(container, path),
    affixes: mapArray(container, 'affixes', path, SOMNIO_PROTOCOL_CONSTANTS.maxItemAffixes, decodeAffixMessage),
    requiredLevel: requireLevel(container, 'requiredLevel', path),
    ...(isAbsent(container, 'wear') ? {} : { wear: requireIntWithin(container, 'wear', path, 1, 100, 'a wear') }),
    ...decodeStackCount(container, path),
  };
}

function decodeItemDesignMessage(container: Record<string, unknown>, path: string): ItemDesignMessage {
  return {
    baseId: requireId(container, 'baseId', path),
    tier: requireTier(container, 'tier', path),
    ...decodeRarityAndLine(container, path),
  };
}

/** A stack of one is sent without its count, so a count of 1 is refused. */
function decodeStackCount(container: Record<string, unknown>, path: string): { count?: number } {
  return isAbsent(container, 'count') ? {} : { count: requireIntWithin(container, 'count', path, 2, SOMNIO_PROTOCOL_CONSTANTS.maxStack, 'a stack') };
}

/** An item has a line exactly when it is Epic, so either without the other is refused. */
function decodeRarityAndLine(container: Record<string, unknown>, path: string): { rarity: Rarity; line?: Role } {
  const rarity = requireStringEnum(container, 'rarity', path, RARITIES);
  if (isAbsent(container, 'line')) {
    if (rarity === 'epic') throw new WireDecodingError(`${path}.line`, 'expected the line of an epic item, got nothing');
    return { rarity };
  }
  const line = requireStringEnum(container, 'line', path, ROLES);
  if (rarity !== 'epic') throw new WireDecodingError(`${path}.line`, `expected no line on an item of rarity "${rarity}", got "${line}"`);
  return { rarity, line };
}

function decodeEquippedItemMessage(container: Record<string, unknown>, path: string): EquippedItemMessage {
  return {
    slot: requireStringEnum(container, 'slot', path, EQUIP_SLOTS),
    item: decodeItemMessage(requireNested(container, 'item', path), `${path}.item`),
  };
}

function decodeBaggedItemMessage(container: Record<string, unknown>, path: string): BaggedItemMessage {
  return {
    place: requirePlace(container, 'place', path, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, 'bag place'),
    item: decodeItemMessage(requireNested(container, 'item', path), `${path}.item`),
  };
}

/** A whole number from 0 to one less than `count`, which `noun` names in the refusal. */
function requirePlace(container: Record<string, unknown>, key: string, path: string, count: number, noun: string): number {
  return requireIntWithin(container, key, path, 0, count - 1, `a ${noun}`);
}

function requireIntWithin(container: Record<string, unknown>, key: string, path: string, min: number, max: number, noun: string): number {
  const value = requireInt32(container, key, path);
  if (value < min || value > max) {
    throw new WireDecodingError(`${path}.${key}`, `expected ${noun} from ${min} to ${max}, got ${value}`);
  }
  return value;
}

function decodeTradeMessage(container: Record<string, unknown>, path: string): TradeMessage {
  const kind = requireStringEnum(container, 'kind', path, TRADE_KINDS);
  const coins = requireNonNegative(requireInt32(container, 'coins', path), `${path}.coins`);
  switch (kind) {
    case 'bought':
    case 'sold':
    case 'boughtBack':
      return { kind, ...decodeItemDesignMessage(container, path), ...decodeStackCount(container, path), coins };
    case 'repaired':
      return { kind, coins, ...(isAbsent(container, 'item') ? {} : { item: decodeItemDesignMessage(requireNested(container, 'item', path), `${path}.item`) }) };
    case 'reset':
    case 'shelf':
      return { kind, coins };
  }
}

/** Refuses the first element whose key an earlier element of `list` already holds. */
function refuseRepeats<T, K>(list: readonly T[], keyOf: (element: T) => K, refusal: (key: K, index: number) => WireDecodingError): void {
  const seen = new Set<K>();
  list.forEach((element, index) => {
    const key = keyOf(element);
    if (seen.has(key)) throw refusal(key, index);
    seen.add(key);
  });
}

export function decodeInventoryMessage(container: Record<string, unknown>, path: string): InventoryMessage {
  const equipped = mapArray(container, 'equipped', path, EQUIP_SLOTS.length, decodeEquippedItemMessage);
  refuseRepeats(
    equipped,
    ({ slot }) => slot,
    (slot, index) => new WireDecodingError(`${path}.equipped[${index}].slot`, `slot "${slot}" worn twice`),
  );
  const bag = mapArray(container, 'bag', path, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, decodeBaggedItemMessage);
  refuseRepeats(
    bag,
    ({ place }) => place,
    (place, index) => new WireDecodingError(`${path}.bag[${index}].place`, `place ${place} held twice`),
  );
  const buyBack = isAbsent(container, 'buyBack') ? undefined : requireDistinctItems(container, 'buyBack', path, SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems);
  return {
    coins: requireNonNegative(requireInt32(container, 'coins', path), `${path}.coins`),
    equipped,
    bag,
    ...(isAbsent(container, 'trade') ? {} : { trade: decodeTradeMessage(requireNested(container, 'trade', path), `${path}.trade`) }),
    ...(isAbsent(container, 'dropped') ? {} : { dropped: decodeLootContentsMessage(requireNested(container, 'dropped', path), `${path}.dropped`) }),
    ...(isAbsent(container, 'pickedUp') ? {} : { pickedUp: decodeLootContentsMessage(requireNested(container, 'pickedUp', path), `${path}.pickedUp`) }),
    ...(isAbsent(container, 'rewarded')
      ? {}
      : { rewarded: mapArray(container, 'rewarded', path, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, decodeLootContentsMessage) }),
    ...(buyBack === undefined ? {} : { buyBack }),
  };
}

function requireDistinctItems(container: Record<string, unknown>, key: string, path: string, maxCount: number): ItemMessage[] {
  const items = mapArray(container, key, path, maxCount, decodeItemMessage);
  refuseRepeats(
    items,
    ({ id }) => id,
    (id, index) => new WireDecodingError(`${path}.${key}[${index}].id`, `item "${id}" held twice`),
  );
  return items;
}

export function decodeGoodsMessage(container: Record<string, unknown>, path: string): GoodsMessage {
  return {
    carrierId: requireEntityId(container, 'carrierId', path),
    day: requireNonNegative(requireInt32(container, 'day', path), `${path}.day`),
    goods: requireDistinctItems(container, 'goods', path, SOMNIO_PROTOCOL_CONSTANTS.maxDayGoods),
  };
}

export function decodeChestMessage(container: Record<string, unknown>, path: string): ChestMessage {
  const { maxChestShelves, chestShelfPlaces } = SOMNIO_PROTOCOL_CONSTANTS;
  const unavailable = !isAbsent(container, 'unavailable') && requireBool(container, 'unavailable', path);
  const shelves = requireIntWithin(container, 'shelves', path, unavailable ? 0 : 1, unavailable ? 0 : maxChestShelves, 'a count of shelves');
  const items = mapArray(container, 'items', path, shelves * chestShelfPlaces, (element, elementPath): ChestItemMessage => ({
    shelf: requirePlace(element, 'shelf', elementPath, shelves, 'shelf'),
    place: requirePlace(element, 'place', elementPath, chestShelfPlaces, 'chest place'),
    item: decodeItemMessage(requireNested(element, 'item', elementPath), `${elementPath}.item`),
  }));
  refuseRepeats(
    items,
    ({ shelf, place }) => shelf * chestShelfPlaces + place,
    (_, index) => new WireDecodingError(`${path}.items[${index}].place`, `place ${items[index]!.place} of shelf ${items[index]!.shelf} held twice`),
  );
  return { carrierId: requireEntityId(container, 'carrierId', path), shelves, items, ...(unavailable ? { unavailable: true } : {}) };
}

/** A tagged union on `kind`, so a kind this build does not know fails on its tag rather than on a field it lacks. */
function decodeLootContentsMessage(container: Record<string, unknown>, path: string): LootContentsMessage {
  const kind = requireStringEnum(container, 'kind', path, LOOT_KINDS);
  switch (kind) {
    case 'item':
      return { kind, ...decodeItemDesignMessage(container, path), ...decodeStackCount(container, path) };
    case 'trophy':
      return { kind, monsterKind: requireId(container, 'monsterKind', path) };
    case 'coins':
      return { kind, amount: requireCoinAmount(container, path) };
  }
}

function requireCoinAmount(container: Record<string, unknown>, path: string): number {
  return requireAtLeastOne(requireInt32(container, 'amount', path), `${path}.amount`, 'an amount');
}

export function decodeLootMessage(container: Record<string, unknown>, path: string): LootMessage {
  return {
    lootId: requireId(container, 'lootId', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    contents: decodeLootContentsMessage(requireNested(container, 'contents', path), `${path}.contents`),
    ...(isAbsent(container, 'shared') ? {} : { shared: requireBool(container, 'shared', path) }),
    ...(isAbsent(container, 'from') ? {} : { from: decodeThrownFromMessage(requireNested(container, 'from', path), `${path}.from`) }),
  };
}

function decodeThrownFromMessage(container: Record<string, unknown>, path: string): ThrownFromMessage {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    ...(isAbsent(container, 'entityId') ? {} : { entityId: requireEntityId(container, 'entityId', path) }),
    ...(isAbsent(container, 'hand') ? {} : { hand: requireStringEnum(container, 'hand', path, HANDS) }),
  };
}

export function decodeLootGoneMessage(container: Record<string, unknown>, path: string): LootGoneMessage {
  return {
    lootId: requireId(container, 'lootId', path),
    ...(isAbsent(container, 'taken') ? {} : { taken: requireBool(container, 'taken', path) }),
  };
}

export function decodeLeaveMessage(container: Record<string, unknown>, path: string): LeaveMessage {
  const [first, second] = ['crumbled', 'hatched', 'fedId'].filter((ending) => !isAbsent(container, ending));
  if (second !== undefined) throw new WireDecodingError(`${path}.${second}`, `expected no ${second} beside ${first}`);
  return {
    entityId: requireEntityId(container, 'entityId', path),
    leftGame: requireBool(container, 'leftGame', path),
    ...(isAbsent(container, 'crumbled') ? {} : { crumbled: requireBool(container, 'crumbled', path) }),
    ...(isAbsent(container, 'hatched') ? {} : { hatched: requireBool(container, 'hatched', path) }),
    ...(isAbsent(container, 'fedId') ? {} : { fedId: requireEntityId(container, 'fedId', path) }),
    ...(isAbsent(container, 'door') ? {} : { door: decodeUseDoorMessage(requireNested(container, 'door', path), `${path}.door`) }),
  };
}

function requireNonNegative(value: number, path: string): number {
  if (value < 0) {
    throw new WireDecodingError(path, `expected a non-negative number, got ${value}`);
  }
  return value;
}

function requireAtLeastOne(value: number, path: string, noun: string): number {
  if (value < 1) {
    throw new WireDecodingError(path, `expected ${noun} of 1 or more, got ${value}`);
  }
  return value;
}

function requireTier(container: Record<string, unknown>, key: string, path: string): number {
  return requireAtLeastOne(requireInt32(container, key, path), `${path}.${key}`, 'a tier');
}

/** A level a dreamer or a nightmare stands at: a whole number from 1 to `LEVEL_CAP`. */
function requireLevel(container: Record<string, unknown>, key: string, path: string): number {
  return requireIntWithin(container, key, path, 1, LEVEL_CAP, 'a level');
}

function decodeTalentRankMessage(container: Record<string, unknown>, path: string): TalentRankMessage {
  return {
    talentId: requireId(container, 'talentId', path),
    rank: requireAtLeastOne(requireInt32(container, 'rank', path), `${path}.rank`, 'a rank'),
  };
}

function decodeBarPlaceMessage(container: Record<string, unknown>, path: string): BarPlaceMessage {
  return isAbsent(container, 'abilityId') ? {} : { abilityId: requireId(container, 'abilityId', path) };
}

/** A whole bar: exactly `barPlaces` places, no ability on two of them. */
function requireBar(container: Record<string, unknown>, key: string, path: string): BarPlaceMessage[] {
  const places = mapArray(container, key, path, SOMNIO_PROTOCOL_CONSTANTS.barPlaces, decodeBarPlaceMessage);
  if (places.length !== SOMNIO_PROTOCOL_CONSTANTS.barPlaces) {
    throw new WireDecodingError(`${path}.${key}`, `expected ${SOMNIO_PROTOCOL_CONSTANTS.barPlaces} places, got ${places.length}`);
  }
  const held = places.flatMap(({ abilityId }, index) => (abilityId === undefined ? [] : [{ abilityId, index }]));
  refuseRepeats(
    held,
    ({ abilityId }) => abilityId,
    (abilityId, index) => new WireDecodingError(`${path}.${key}[${held[index]!.index}].abilityId`, `ability "${abilityId}" on two places`),
  );
  return places;
}

export function decodeProgressionMessage(container: Record<string, unknown>, path: string): ProgressionMessage {
  const talents = mapArray(container, 'talents', path, SOMNIO_PROTOCOL_CONSTANTS.maxTalents, decodeTalentRankMessage);
  refuseRepeats(
    talents,
    ({ talentId }) => talentId,
    (talentId, index) => new WireDecodingError(`${path}.talents[${index}].talentId`, `talent "${talentId}" held twice`),
  );
  return {
    level: requireLevel(container, 'level', path),
    experience: requireNonNegative(requireFloat(container, 'experience', path), `${path}.experience`),
    ...(isAbsent(container, 'role') ? {} : { role: requireStringEnum(container, 'role', path, ROLES) }),
    ...(isAbsent(container, 'spec') ? {} : { spec: requireStringEnum(container, 'spec', path, SPECS) }),
    talents,
    bar: requireBar(container, 'bar', path),
  };
}

export function decodeLevelUpMessage(container: Record<string, unknown>, path: string): LevelUpMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    level: requireLevel(container, 'level', path),
  };
}

export function decodeNoExperienceMessage(container: Record<string, unknown>, path: string): NoExperienceMessage {
  return { monsterKind: requireId(container, 'monsterKind', path) };
}

export function decodeFightMessage(container: Record<string, unknown>, path: string): FightMessage {
  return { on: requireBool(container, 'on', path) };
}

function decodeHeldQuestMessage(container: Record<string, unknown>, path: string): HeldQuestMessage {
  const progress = requireArray(container, 'progress', path);
  if (progress.length > SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives) {
    throw new WireDecodingError(`${path}.progress`, `exceeds ${SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives} objectives (got ${progress.length})`);
  }
  return {
    questId: requireQuestId(container, 'questId', path),
    progress: progress.map((value, index) => {
      const elementPath = `${path}.progress[${index}]`;
      return requireNonNegative(requireFloatValue(value, elementPath), elementPath);
    }),
    ...(isAbsent(container, 'handled') ? {} : { handled: requireEntityIds(container, 'handled', path, SOMNIO_PROTOCOL_CONSTANTS.maxHandledThings) }),
    ...decodeDefinition(container, path),
  };
}

/** What a bounty is, beside its quest id; nothing for any other quest. */
function decodeDefinition(container: Record<string, unknown>, path: string): { definition?: BountyMessage } {
  if (isAbsent(container, 'definition')) return {};
  return { definition: decodeBountyMessage(requireNested(container, 'definition', path), `${path}.definition`) };
}

/** The kind decodes as an id: the kinds are core's, so core's reader checks it. */
export function decodeBountyMessage(container: Record<string, unknown>, path: string): BountyMessage {
  const count = requireAtLeastOne(requireInt32(container, 'count', path), `${path}.count`, 'a count');
  return {
    day: requireNonNegative(requireInt32(container, 'day', path), `${path}.day`),
    land: requireBoundedString(container, 'land', path, PROTOCOL_BYTE_CAPS.sectorName),
    monsterKind: requireId(container, 'monsterKind', path),
    objective: requireStringEnum(container, 'objective', path, BOUNTY_OBJECTIVES),
    count,
    reward: decodeBountyReward(requireNested(container, 'reward', path), `${path}.reward`),
  };
}

function decodeBountyReward(container: Record<string, unknown>, path: string): BountyMessage['reward'] {
  const coins = requireNonNegative(requireInt32(container, 'coins', path), `${path}.coins`);
  if (isAbsent(container, 'gear')) return { coins };
  return { coins, gear: requireTier(container, 'gear', path) };
}

export function decodeQuestsMessage(container: Record<string, unknown>, path: string): QuestsMessage {
  return {
    active: mapArray(container, 'active', path, SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests, decodeHeldQuestMessage),
    done: requireDistinctIds(container, 'done', path, SOMNIO_PROTOCOL_CONSTANTS.maxDoneQuests, requireQuestIdValue),
    bounties: mapArray(container, 'bounties', path, SOMNIO_PROTOCOL_CONSTANTS.maxBounties, decodeBountyMessage),
  };
}

export function decodeQuestOfferMessage(container: Record<string, unknown>, path: string): QuestOfferMessage {
  return {
    offerId: requireOfferId(container, path),
    fromName: requireBoundedString(container, 'fromName', path, PROTOCOL_BYTE_CAPS.identifier),
    questId: requireQuestId(container, 'questId', path),
    ...decodeDefinition(container, path),
  };
}

export function decodeQuestSharedMessage(container: Record<string, unknown>, path: string): QuestSharedMessage {
  return { reached: requireNonNegative(requireInt32(container, 'reached', path), `${path}.reached`) };
}

export function decodeQuestShareAnswerMessage(container: Record<string, unknown>, path: string): QuestShareAnswerMessage {
  return {
    questId: requireQuestId(container, 'questId', path),
    name: requireBoundedString(container, 'name', path, PROTOCOL_BYTE_CAPS.identifier),
    outcome: requireStringEnum(container, 'outcome', path, QUEST_SHARE_OUTCOMES),
  };
}

export function decodeBountiesRanOutMessage(container: Record<string, unknown>, path: string): BountiesRanOutMessage {
  return { count: requireAtLeastOne(requireInt32(container, 'count', path), `${path}.count`, 'a count') };
}

function decodeSeenLandMessage(container: Record<string, unknown>, path: string): SeenLandMessage {
  return {
    sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName),
    cells: requireBase64(container, 'cells', path, SOMNIO_PROTOCOL_CONSTANTS.maxSeenCellsBytes),
  };
}

export function decodeSeenGroundMessage(container: Record<string, unknown>, path: string): SeenGroundMessage {
  const lands = mapArray(container, 'lands', path, SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands, decodeSeenLandMessage);
  refuseRepeats(
    lands,
    ({ sector }) => sector,
    (sector, index) => new WireDecodingError(`${path}.lands[${index}].sector`, `land "${sector}" named twice`),
  );
  return { lands };
}

export function decodeConditionMessage(container: Record<string, unknown>, path: string): ConditionMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    condition: requireStringEnum(container, 'condition', path, CONDITIONS),
  };
}

export function decodeOutfitMessage(container: Record<string, unknown>, path: string): OutfitMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    outfit: decodeOutfit(container, 'outfit', path),
  };
}

/**
 * An exit is where a frame leaving a seat stood the dreamer, so one beside a seat still held is
 * refused. An entry is where a seated dreamer counts as having come from, so one without a seat is
 * refused. A frame carrying the revision of a seat move says where that move put the dreamer: a
 * seated frame carries the entry and the revision both or neither, and one off a seat carries its
 * revision only with the exit, so the client never adopts the revision of a move it cannot place.
 */
export function decodePostureMessage(container: Record<string, unknown>, path: string): PostureMessage {
  const entityId = requireEntityId(container, 'entityId', path);
  const posture = decodePosture(requireNested(container, 'posture', path), `${path}.posture`);
  const seated = posture.seat !== undefined;
  const numbered = !isAbsent(container, 'placementRevision');
  if (!isAbsent(container, 'exit') && seated) throw new WireDecodingError(`${path}.exit`, 'expected no exit while seated');
  if (!isAbsent(container, 'entry') && !seated) throw new WireDecodingError(`${path}.entry`, 'expected no entry off a seat');
  if (seated && isAbsent(container, 'entry') === numbered) {
    throw new WireDecodingError(`${path}.entry`, 'expected the entry and the placement revision of a seated frame together');
  }
  if (!seated && numbered && isAbsent(container, 'exit')) {
    throw new WireDecodingError(`${path}.exit`, 'expected the exit of a frame off a seat that carries a placement revision');
  }
  const seatEntry = (key: string): number => requirePlace(container, key, path, SOMNIO_PROTOCOL_CONSTANTS.maxSeatEntries, 'seat entry');
  return {
    entityId,
    posture,
    ...(isAbsent(container, 'exit') ? {} : { exit: seatEntry('exit') }),
    ...(isAbsent(container, 'entry') ? {} : { entry: seatEntry('entry') }),
    ...(numbered ? { placementRevision: requireNonNegative(requireInt32(container, 'placementRevision', path), `${path}.placementRevision`) } : {}),
  };
}

/** Names are truncated as `decodeEntityMessage` truncates them, for the same reasons. */
export function decodeEmotedMessage(container: Record<string, unknown>, path: string): EmotedMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    emoteId: requireStringEnum(container, 'emoteId', path, EMOTES),
    ...(isAbsent(container, 'line') ? {} : { line: decodeEmoteLineMessage(requireNested(container, 'line', path), `${path}.line`) }),
  };
}

function decodeEmoteLineMessage(container: Record<string, unknown>, path: string): EmoteLineMessage {
  return {
    name: truncateToUTF8Bytes(requireString(container, 'name', path), PROTOCOL_BYTE_CAPS.identifier),
    ...(isAbsent(container, 'target') ? {} : { target: decodeEmoteTargetMessage(requireNested(container, 'target', path), `${path}.target`) }),
  };
}

/** The trait decodes as an id, as on `entity`: the traits are core's, so the client checks it. */
function decodeEmoteTargetMessage(container: Record<string, unknown>, path: string): EmoteTargetMessage {
  return {
    id: requireEntityId(container, 'id', path),
    kind: requireStringEnum(container, 'kind', path, ENTITY_KINDS),
    name: truncateToUTF8Bytes(requireString(container, 'name', path), PROTOCOL_BYTE_CAPS.identifier),
    ...(isAbsent(container, 'trait') ? {} : { trait: requireId(container, 'trait', path) }),
    ...(isAbsent(container, 'named') ? {} : { named: requireId(container, 'named', path) }),
  };
}

export function decodeMovedMessage(container: Record<string, unknown>, path: string): MovedMessage {
  const move = requireStringEnum(container, 'move', path, FORCED_MOVES);
  const swap = move === 'swap';
  if (swap === isAbsent(container, 'actorTo')) {
    throw new WireDecodingError(`${path}.actorTo`, swap ? "expected the swapper's point" : 'expected no point for the pusher');
  }
  return {
    move,
    actorId: requireEntityId(container, 'actorId', path),
    targetId: requireEntityId(container, 'targetId', path),
    ...(swap ? { actorTo: decodePointMessage(requireNested(container, 'actorTo', path), `${path}.actorTo`) } : {}),
    targetTo: decodePointMessage(requireNested(container, 'targetTo', path), `${path}.targetTo`),
  };
}

function decodePointMessage(container: Record<string, unknown>, path: string): PointMessage {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

/** Only a hold that begins is taken, so `taken` is `true` or absent, and never without its holder. */
export function decodeHeldMessage(container: Record<string, unknown>, path: string): HeldMessage {
  const held = !isAbsent(container, 'holderId');
  if (!isAbsent(container, 'taken')) {
    if (!requireBool(container, 'taken', path)) throw new WireDecodingError(`${path}.taken`, 'expected true or nothing');
    if (!held) throw new WireDecodingError(`${path}.taken`, 'expected no hold taken without its holder');
  }
  return {
    targetId: requireEntityId(container, 'targetId', path),
    ...(held ? { holderId: requireEntityId(container, 'holderId', path) } : {}),
    ...(isAbsent(container, 'taken') ? {} : { taken: true }),
  };
}

export function decodePlacedMessage(container: Record<string, unknown>, path: string): PlacedMessage {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: requireFloat(container, 'facing', path),
    placementRevision: requireNonNegative(requireInt32(container, 'placementRevision', path), `${path}.placementRevision`),
  };
}

export function decodeFollowedMessage(container: Record<string, unknown>, path: string): FollowedMessage {
  return {
    name: requireBoundedString(container, 'name', path, PROTOCOL_BYTE_CAPS.identifier),
    on: requireBool(container, 'on', path),
  };
}

export function decodeVitalsMessage(container: Record<string, unknown>, path: string): VitalsMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    health: requireUnitInterval(container, 'health', path),
  };
}

export function decodeNearbyVitalsMessage(container: Record<string, unknown>, path: string): NearbyVitalsMessage {
  const dreamers = mapArray(container, 'dreamers', path, SOMNIO_PROTOCOL_CONSTANTS.maxNearbyVitals, decodeVitalsMessage);
  refuseRepeats(
    dreamers,
    ({ entityId }) => entityId,
    (entityId, index) => new WireDecodingError(`${path}.dreamers[${index}].entityId`, `dreamer "${entityId}" named twice`),
  );
  return { dreamers };
}

function decodeHeldEffectMessage(container: Record<string, unknown>, path: string): HeldEffectMessage {
  return {
    effectId: requireId(container, 'effectId', path),
    ...(isAbsent(container, 'seconds') ? {} : { seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`) }),
  };
}

/** Effect ids decode as ids: the effects are core's, and the client draws only those it knows. */
export function decodeEffectsMessage(container: Record<string, unknown>, path: string): EffectsMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    effects: mapArray(container, 'effects', path, SOMNIO_PROTOCOL_CONSTANTS.maxEntityEffects, decodeHeldEffectMessage),
  };
}

/** The one hand a `blow` names, since a swing of the main hand names none. */
const OFF_HAND = ['offHand'] as const satisfies readonly Hand[];

/**
 * A hit alone carries what landed, and a miss alone how it missed, never an evaded one. A shield's
 * share and a critical strike come only with the amount they are part of.
 */
export function decodeBlowMessage(container: Record<string, unknown>, path: string): BlowMessage {
  const hit = requireBool(container, 'hit', path);
  const evaded = isAbsent(container, 'evaded') ? undefined : requireBool(container, 'evaded', path);
  const told = decodeTold(container, path, ['absorbed']);
  if (!hit && told.amount !== undefined) throw new WireDecodingError(`${path}.amount`, 'expected no amount on a miss');
  const avoided = isAbsent(container, 'avoided') ? undefined : requireStringEnum(container, 'avoided', path, AVOIDANCES);
  if (avoided !== undefined && (hit || evaded === true)) throw new WireDecodingError(`${path}.avoided`, 'expected it only on a miss not evaded');
  return {
    attackerId: requireEntityId(container, 'attackerId', path),
    targetId: requireEntityId(container, 'targetId', path),
    hit,
    ...(evaded === undefined ? {} : { evaded }),
    ...(isAbsent(container, 'hand') ? {} : { hand: requireStringEnum(container, 'hand', path, OFF_HAND) }),
    ...told,
    ...(avoided === undefined ? {} : { avoided }),
  };
}

export function decodeBlowFlungMessage(container: Record<string, unknown>, path: string): BlowFlungMessage {
  return {
    attackerId: requireEntityId(container, 'attackerId', path),
    targetId: requireEntityId(container, 'targetId', path),
    seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`),
  };
}

/** What a frame says landed, for its doer and its taker: an amount, a critical strike, and the share a shield took or a heal gave past full Health. */
interface Told {
  amount?: number;
  crit?: true;
  absorbed?: number;
  overheal?: number;
}

/**
 * The amount a frame says landed, a whole number of at least 0, `crit` true or absent, and of
 * `shares`, `absorbed` or `overheal`, each a whole number of at least 1, none of them without the
 * amount. A share not among `shares` is refused.
 */
function decodeTold(container: Record<string, unknown>, path: string, shares: readonly ('absorbed' | 'overheal')[]): Told {
  const amount = isAbsent(container, 'amount') ? undefined : requireNonNegative(requireInt32(container, 'amount', path), `${path}.amount`);
  const told: Told = amount === undefined ? {} : { amount };
  if (!isAbsent(container, 'crit')) {
    if (!requireBool(container, 'crit', path)) throw new WireDecodingError(`${path}.crit`, 'expected true or nothing');
    told.crit = true;
  }
  for (const share of ['absorbed', 'overheal'] as const) {
    if (isAbsent(container, share)) continue;
    if (!shares.includes(share)) throw new WireDecodingError(`${path}.${share}`, 'expected nothing here');
    told[share] = requireAtLeastOne(requireInt32(container, share, path), `${path}.${share}`, `an ${share} share`);
  }
  if (amount === undefined && Object.keys(told).length > 0) throw new WireDecodingError(`${path}.amount`, 'expected the amount beside what it says of it');
  return told;
}

export function decodeAbilityMessage(container: Record<string, unknown>, path: string): AbilityMessage {
  const phase = isAbsent(container, 'phase') ? undefined : requireStringEnum(container, 'phase', path, ABILITY_PHASES);
  const timed = phase === 'start' || phase === 'channel';
  if (timed === isAbsent(container, 'seconds')) {
    throw new WireDecodingError(`${path}.seconds`, timed ? 'expected the seconds of a channel' : 'expected no seconds outside a channel');
  }
  return {
    entityId: requireEntityId(container, 'entityId', path),
    abilityId: requireId(container, 'abilityId', path),
    ...(isAbsent(container, 'targetId') ? {} : { targetId: requireEntityId(container, 'targetId', path) }),
    ...(phase === undefined ? {} : { phase }),
    ...(timed ? { seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`) } : {}),
    ...(isAbsent(container, 'evaded') ? {} : { evaded: requireBool(container, 'evaded', path) }),
  };
}

function decodeAbilityCooldownMessage(container: Record<string, unknown>, path: string): AbilityCooldownMessage {
  return {
    abilityId: requireId(container, 'abilityId', path),
    seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`),
  };
}

export function decodeCooldownsMessage(container: Record<string, unknown>, path: string): CooldownsMessage {
  return {
    globalSeconds: requireNonNegative(requireFloat(container, 'globalSeconds', path), `${path}.globalSeconds`),
    cooldowns: mapArray(container, 'cooldowns', path, SOMNIO_PROTOCOL_CONSTANTS.maxAbilityCooldowns, decodeAbilityCooldownMessage),
    ...(isAbsent(container, 'moves') ? {} : { moves: decodeMoveCooldownsMessage(requireNested(container, 'moves', path), `${path}.moves`) }),
  };
}

function decodeMoveCooldownsMessage(container: Record<string, unknown>, path: string): MoveCooldownsMessage {
  const seconds = (key: string): number => requireNonNegative(requireFloat(container, key, path), `${path}.${key}`);
  return {
    ...(isAbsent(container, 'swapSeconds') ? {} : { swapSeconds: seconds('swapSeconds') }),
    ...(isAbsent(container, 'pushSeconds') ? {} : { pushSeconds: seconds('pushSeconds') }),
    ...(isAbsent(container, 'followSeconds') ? {} : { followSeconds: seconds('followSeconds') }),
  };
}

export function decodeRaisingMessage(container: Record<string, unknown>, path: string): RaisingMessage {
  const healerIds = requireEntityIds(container, 'healerIds', path, SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers);
  if (healerIds.length === 0) {
    throw new WireDecodingError(`${path}.healerIds`, 'expected at least one healer');
  }
  return {
    targetId: requireEntityId(container, 'targetId', path),
    healerIds,
    state: requireStringEnum(container, 'state', path, RAISING_STATES),
    progress: requireUnitInterval(container, 'progress', path),
    seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`),
    ...decodePausedSeconds(container, path, healerIds.length),
  };
}

export function decodeHandlingMessage(container: Record<string, unknown>, path: string): HandlingMessage {
  return {
    entityId: requireEntityId(container, 'entityId', path),
    thingId: requireEntityId(container, 'thingId', path),
    verb: requireStringEnum(container, 'verb', path, THING_VERBS),
    state: requireStringEnum(container, 'state', path, HANDLING_STATES),
  };
}

/** One pause per Healer named, so the count is checked against theirs before any pause is decoded. */
function decodePausedSeconds(container: Record<string, unknown>, path: string, healerCount: number): { pausedSeconds?: number[] } {
  if (isAbsent(container, 'pausedSeconds')) return {};
  const pauses = requireArray(container, 'pausedSeconds', path);
  if (pauses.length !== healerCount) {
    throw new WireDecodingError(`${path}.pausedSeconds`, `expected one pause per Healer (${healerCount}), got ${pauses.length}`);
  }
  return {
    pausedSeconds: pauses.map((pause, index) => {
      const elementPath = `${path}.pausedSeconds[${index}]`;
      return requireNonNegative(requireFloatValue(pause, elementPath), elementPath);
    }),
  };
}

export function decodeMendMessage(container: Record<string, unknown>, path: string): MendMessage {
  return { targetId: requireEntityId(container, 'targetId', path), ...decodeTold(container, path, ['overheal']) };
}

/** A harm carries what a shield took of it, and a heal what it gave past full Health, never the other's. */
export function decodeLandedMessage(container: Record<string, unknown>, path: string): LandedMessage {
  const kind = requireStringEnum(container, 'kind', path, LANDED_KINDS);
  const told = decodeTold(container, path, [kind === 'harm' ? 'absorbed' : 'overheal']);
  if (told.amount === undefined) throw new WireDecodingError(`${path}.amount`, 'expected the amount that landed');
  return { targetId: requireEntityId(container, 'targetId', path), kind, ...told, amount: told.amount };
}

export function decodeThreatMessage(container: Record<string, unknown>, path: string): ThreatMessage {
  const status = requireNonNegative(requireInt32(container, 'status', path), `${path}.status`);
  if (status > 3) throw new WireDecodingError(`${path}.status`, `expected a status from 0 to 3, got ${status}`);
  return {
    monsterId: requireEntityId(container, 'monsterId', path),
    status,
    ...(isAbsent(container, 'share') ? {} : { share: requireNonNegative(requireInt32(container, 'share', path), `${path}.share`) }),
    ...(isAbsent(container, 'targetId') ? {} : { targetId: requireEntityId(container, 'targetId', path) }),
  };
}

export function decodeHuntersMessage(container: Record<string, unknown>, path: string): HuntersMessage {
  return { monsterIds: requireEntityIds(container, 'monsterIds', path, SOMNIO_PROTOCOL_CONSTANTS.maxHunters) };
}

export function decodePoolOfLightMessage(container: Record<string, unknown>, path: string): PoolOfLightMessage {
  return {
    id: requireId(container, 'id', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    radius: requirePositiveMeters(container, 'radius', path),
    seconds: requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`),
  };
}

export function decodeFireworkMessage(container: Record<string, unknown>, path: string): FireworkMessage {
  return { x: requireMeters(container, 'x', path), z: requireMeters(container, 'z', path), seed: requireInt32(container, 'seed', path) };
}

export function decodeTelegraphMessage(container: Record<string, unknown>, path: string): TelegraphMessage {
  const seconds = requireNonNegative(requireFloat(container, 'seconds', path), `${path}.seconds`);
  const totalSeconds = requireFloat(container, 'totalSeconds', path);
  if (totalSeconds < seconds) {
    throw new WireDecodingError(`${path}.totalSeconds`, `expected at least the seconds left (${seconds}), got ${totalSeconds}`);
  }
  const ran = isAbsent(container, 'ran') ? undefined : requireNonNegative(requireFloat(container, 'ran', path), `${path}.ran`);
  if (ran !== undefined && seconds > 0) throw new WireDecodingError(`${path}.ran`, `expected none with ${seconds} seconds of the warning left`);
  return {
    id: requireId(container, 'id', path),
    casterId: requireEntityId(container, 'casterId', path),
    kind: requireStringEnum(container, 'kind', path, TELEGRAPH_KINDS),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    heading: requireFloat(container, 'heading', path),
    ...(isAbsent(container, 'reach') ? {} : { reach: requirePositiveMeters(container, 'reach', path) }),
    ...(isAbsent(container, 'lanes') ? {} : { lanes: requireLanes(container, 'lanes', path) }),
    seconds,
    totalSeconds,
    ...(ran === undefined ? {} : { ran }),
  };
}

/** Lanes of a beach, each named once by its place from the west. */
function requireLanes(container: Record<string, unknown>, key: string, path: string): number[] {
  const { maxTelegraphLanes } = SOMNIO_PROTOCOL_CONSTANTS;
  const lanes = requireArray(container, key, path);
  if (lanes.length > maxTelegraphLanes) throw new WireDecodingError(`${path}.${key}`, `exceeds ${maxTelegraphLanes} lanes (got ${lanes.length})`);
  return lanes.map((lane, index) => {
    if (typeof lane !== 'number' || !Number.isInteger(lane) || lane < 0 || lane >= maxTelegraphLanes || lanes.indexOf(lane) !== index)
      throw new WireDecodingError(`${path}.${key}[${index}]`, `expected a lane from 0 to ${maxTelegraphLanes - 1}, named once`);
    return lane;
  });
}

export function decodeTideMessage(container: Record<string, unknown>, path: string): TideMessage {
  return {
    sector: requireBoundedString(container, 'sector', path, PROTOCOL_BYTE_CAPS.sectorName),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    meters: requirePositiveMeters(container, 'meters', path),
    to: requirePositiveMeters(container, 'to', path),
  };
}

export function decodeBudOutcomeMessage(container: Record<string, unknown>, path: string): BudOutcomeMessage {
  return { id: requireId(container, 'id', path), outcome: requireStringEnum(container, 'outcome', path, BUD_OUTCOMES) };
}

export function decodeBossMomentMessage(container: Record<string, unknown>, path: string): BossMomentMessage {
  return { bossId: requireEntityId(container, 'bossId', path), moment: requireStringEnum(container, 'moment', path, BOSS_MOMENTS) };
}

export function decodeNoticeMessage(container: Record<string, unknown>, path: string): NoticeMessage {
  return { monsterId: requireEntityId(container, 'monsterId', path) };
}

function decodeSensedBearingMessage(container: Record<string, unknown>, path: string): SensedBearingMessage {
  return {
    name: requireBoundedString(container, 'name', path, PROTOCOL_BYTE_CAPS.identifier),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
  };
}

export function decodeSensedMessage(container: Record<string, unknown>, path: string): SensedMessage {
  return { bearings: mapArray(container, 'bearings', path, SOMNIO_PROTOCOL_CONSTANTS.maxSensedBearings, decodeSensedBearingMessage) };
}

export function decodeAdminSayMessage(container: Record<string, unknown>, path: string): AdminSayMessage {
  return {
    text: requireWithinByteCap(requireString(container, 'text', path), PROTOCOL_BYTE_CAPS.say, `${path}.text`),
  };
}

export function decodeSessionTokenMessage(container: Record<string, unknown>, path: string): SessionTokenMessage {
  return {
    // Capped on the way in like `say` and `adminSay`, for the same reason those are: the server
    // bounds what it *accepts*, nothing bounds what it sends. An oversized token would otherwise be
    // written to `localStorage` and cost a full connect-and-redeem round trip on every later load
    // before the server's own cap rejected it.
    token: requireWithinByteCap(requireString(container, 'token', path), PROTOCOL_BYTE_CAPS.sessionToken, `${path}.token`),
    expiresInSeconds: requireInt32(container, 'expiresInSeconds', path),
  };
}

export function decodeSessionRevokedMessage(container: Record<string, unknown>, path: string): SessionRevokedMessage {
  return { revoked: requireBool(container, 'revoked', path) };
}

export function decodeOtherSessionsMessage(container: Record<string, unknown>, path: string): OtherSessionsMessage {
  return { count: requireNonNegative(requireInt32(container, 'count', path), `${path}.count`) };
}

export function decodeOtherSessionsRevokedMessage(container: Record<string, unknown>, path: string): OtherSessionsRevokedMessage {
  return {
    revoked: requireBool(container, 'revoked', path),
    count: requireNonNegative(requireInt32(container, 'count', path), `${path}.count`),
  };
}
