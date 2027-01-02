import { ROLES, SOMNIO_PROTOCOL_CONSTANTS, bountyIdParts } from '@somnio/protocol';
import type { QuestShareOutcome, QuestsMessage, Role, SectorView, Service } from '@somnio/protocol';
import questsJSON from '../data/quests.json' with { type: 'json' };
import { bountiesOfferedAt, bountyDay, bountyIdOf, bountyOf, bountyQuest, bountyTurnedInAt, chosenBounties, isBountyId } from './bounties.ts';
import type { Bounty, BountyId, BountyLand } from './bounties.ts';
import { distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import type { Heading } from './heading.ts';
import type { BaseItemId, NeutralRarity, Tier } from './items.ts';
import { TRIAL_QUESTS, TRIAL_REWARDS } from './progression.ts';
import { isBroodKindId, isMonsterKindId } from './monsterKinds.ts';
import type { MonsterKindId, UnpaidKindId } from './monsterKinds.ts';
import type { NamedEliteId } from './namedElites.ts';
import type { People } from './people.ts';
import { sectorPointInSpace } from './sector.ts';
import { FIRST_TALENT } from './talents.ts';
import type { TalentId } from './talents.ts';

/**
 * What a dreamer is asked to do, by a carrier (an NPC or a fixture, by its carrier id), and turned
 * in at one for what it pays. A master's trial is a quest, whose turn-in makes the role
 * (`TRIAL_QUESTS`). A bounty is a quest held by its stored definition (`bountyQuest`).
 */

/** A round spot of a sector, relative to its corner. */
export interface Place extends Point {
  radius: number;
}

/** What a quest asks for, each with the catalog key of the line that says it. */
export type QuestObjective = { labelKey: string } &
  /** `named` asks for the one nightmare of that name, in place of any of a kind. */
  (
    | { kind: 'driveOff'; count: number; monsterKind?: MonsterKindId; sector?: string; named?: NamedEliteId }
    /** Counted from the kind's trophy, picked up. */
    | { kind: 'collect'; count: number; monsterKind: MonsterKindId }
    /** Asking the carrier, by its id, to go on, or taking or turning in a quest at it. */
    | { kind: 'visit'; carrier: string }
    /**
     * Standing within `place`, sector-relative like every record's position, or anywhere in the
     * sector without one. Tacita's dialog is how a dreamer finds her trial's places, so a place
     * moves with its hint.
     */
    | { kind: 'reach'; sector: string; place?: Place }
    /** Health mended on other dreamers. */
    | { kind: 'mend'; amount: number }
    /** Doing what their verbs say to as many of the sector's things of the group `things`, each once. */
    | { kind: 'handle'; sector: string; things: string; count: number }
    /**
     * Standing within `place` for as many whole seconds on end, only between the two hours of the world's
     * day where `hours` says so. A step out, a fall, or the hour's end starts it over.
     */
    | { kind: 'stay'; sector: string; place: Place; seconds: number; hours?: { from: number; to: number } }
    /**
     * Bringing a nightmare of the kind, in its chase, into `place` and being clear of it oneself (`ledTo`). The
     * sector's things of the group `things`, if it names one, show the objective met, as a gate falls shut.
     * With a `bed` it lies down to sleep there, its head toward `facing`.
     */
    | { kind: 'lead'; monsterKind: MonsterKindId; sector: string; place: Place; things?: string; bed?: Point & { facing: Heading } }
  );

/** What a turn-in pays besides what a trial grants and the experience it gives (`turnInExperience`): coins and an item rolled at a tier. */
export interface QuestReward {
  coins?: number;
  gear?: Tier;
  /** The one rarity the item is rolled at, as a bounty's is uncommon; without it, `QUEST_GEAR_RARITIES` rolls one. */
  gearRarity?: NeutralRarity;
  /** The item is a piece of the dreamer's role's set, for a dreamer with a role, at a tier of `SET_TIERS`. */
  setPiece?: true;
}

/** What a quest asks and pays, which a committed quest and a bounty both hold. */
export interface QuestTerms {
  /** The catalog key of its title. */
  labelKey: string;
  objectives: QuestObjective[];
  /** A dreamer holding it cannot swing. */
  withoutStriking?: boolean;
  /** A fall sets its progress back to nothing. */
  withoutFalling?: boolean;
  /** Each objective counts only once those before it are met, as waiting at a bell does after it is rung. */
  inOrder?: boolean;
  reward?: QuestReward;
}

/**
 * What a dreamer needs before a quest is offered them, every part given: a role to hold, a quest or
 * several to have turned in, and a people to be of.
 */
export interface QuestNeeds {
  role?: Role;
  quest?: QuestId;
  quests?: QuestId[];
  people?: People;
}

/** A committed quest: its terms, where it is given and turned in, and what it needs. A bounty's carriers are `bountiesOfferedAt` and `bountyTurnedInAt`. */
export interface Quest extends QuestTerms {
  /** The carrier that gives it, by its id, or the service every carrier of which gives it. */
  giver: string;
  /** Where it is turned in, as `giver` says where it is given. */
  turnIn: string;
  needs?: QuestNeeds;
}

export type QuestId = keyof typeof questsJSON;

/** The quests, by id. An id is persisted and travels the wire, so it is kebab-case like a record id. */
export const QUESTS = questsJSON as Record<QuestId, Quest>;

export const QUEST_IDS = Object.keys(QUESTS) as QuestId[];

export function isQuestId(value: string): value is QuestId {
  return Object.hasOwn(QUESTS, value);
}

export function quest(id: QuestId): Quest {
  return QUESTS[id];
}

/** The id of a quest a dreamer can hold: a committed quest's, or a bounty's. */
export type QuestOrBountyId = QuestId | BountyId;

/**
 * A quest a dreamer holds, with what they have done toward each of its objectives, in order, the
 * things of the land they handled for it, by id, while there are any, and for a bounty what it is.
 */
export type ActiveQuest = { progress: number[]; handled?: string[] } & (
  { questId: QuestId; definition?: undefined } | { questId: BountyId; definition: Bounty }
);

/**
 * The quests a dreamer holds, those they turned in, which are never offered again, and their
 * bounties of the day, which are the only ones they take that day. Each stays among them held,
 * turned in, or given up, so a dreamer never gets one more.
 */
export interface QuestLog {
  active: ActiveQuest[];
  done: QuestOrBountyId[];
  bounties: Bounty[];
}

export const NO_QUESTS: QuestLog = { active: [], done: [], bounties: [] };

/** The progress at which an objective is met. */
export function objectiveGoal(objective: QuestObjective): number {
  switch (objective.kind) {
    case 'driveOff':
    case 'collect':
    case 'handle':
      return objective.count;
    case 'visit':
    case 'reach':
    case 'lead':
      return 1;
    case 'mend':
      return objective.amount;
    case 'stay':
      return objective.seconds;
  }
}

/** What a held quest asks and pays: the committed quest's, or what the bounty its stored definition says asks and pays. */
export function heldQuest(held: ActiveQuest): QuestTerms {
  return held.definition === undefined ? quest(held.questId) : bountyQuest(held.definition);
}

/** Whether every objective of a held quest is met, so it can be turned in. */
export function questComplete(held: ActiveQuest): boolean {
  return heldQuest(held).objectives.every((objective, index) => (held.progress[index] ?? 0) >= objectiveGoal(objective));
}

/** Whether a dreamer holding these quests cannot strike, with slot 1 (`attackRefusal`) or an ability that `strikes`. A bounty never forbids it. */
export function forbidsStriking(active: readonly Pick<ActiveQuest, 'questId'>[]): boolean {
  return active.some(({ questId }) => isQuestId(questId) && quest(questId).withoutStriking === true);
}

/** The role a quest's turn-in makes the dreamer's: set for a master's trial alone. */
export function trialRole(questId: QuestOrBountyId): Role | undefined {
  return ROLES.find((role) => TRIAL_QUESTS[role] === questId);
}

/** What a turn-in grants besides the experience it gives: the role and first talent a trial gives, and items and coins. */
export interface TurnInGrant {
  /** The role a trial makes the dreamer's. */
  role: Role | undefined;
  /** The talent whose first rank it teaches: a trial's role's first. */
  teaches: TalentId | undefined;
  /** The common item a trial gives. */
  trialItem: BaseItemId | undefined;
  /** Whether it pays coins or gives an item, which one `inventory` frame carries to the dreamer. */
  paysInventory: boolean;
}

/** What turning in the held quest grants, which the server pays and the client says. */
export function turnInGrant(held: ActiveQuest): TurnInGrant {
  const reward = heldQuest(held).reward;
  const role = trialRole(held.questId);
  const trialItem = role === undefined ? undefined : TRIAL_REWARDS[role];
  return {
    role,
    teaches: role === undefined ? undefined : FIRST_TALENT[role],
    trialItem,
    paysInventory: reward?.coins !== undefined || reward?.gear !== undefined || trialItem !== undefined,
  };
}

/**
 * What of a dreamer the quest rules read: their role, which a `progression` frame satisfies too, and
 * their people, which every caller states. A reader whose people is `undefined` meets no quest's
 * need of one.
 */
interface QuestReader {
  role?: Role | undefined;
  people: People | undefined;
}

/** Whether a dreamer holds as many quests as they may, so they take on no other. */
export function questLogFull(log: QuestLog): boolean {
  return log.active.length >= SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests;
}

/**
 * Whether a dreamer may take the quest on: one they neither hold nor turned in, with room in the
 * log, its needs met, and for a trial no role and no other trial held.
 */
export function mayAccept(questId: QuestId, log: QuestLog, reader: QuestReader): boolean {
  if (questLogFull(log) || heldOrDone(questId, log) || !needsMet(quest(questId).needs, log, reader)) return false;
  return trialRole(questId) === undefined || (reader.role === undefined && !log.active.some((held) => trialRole(held.questId) !== undefined));
}

/** Whether a dreamer meets every part of a quest's needs. */
function needsMet(needs: QuestNeeds | undefined, log: QuestLog, reader: QuestReader): boolean {
  if (needs === undefined) return true;
  const { role, people } = needs;
  if (role !== undefined && reader.role !== role) return false;
  if (people !== undefined && reader.people !== people) return false;
  return neededQuests(needs).every((questId) => log.done.includes(questId));
}

/** The quests a quest's needs ask to have turned in, `quest` and `quests` together. */
export function neededQuests(needs: QuestNeeds): QuestId[] {
  return [...(needs.quest === undefined ? [] : [needs.quest]), ...(needs.quests ?? [])];
}

/** Whether a dreamer may take on a bounty of theirs of the day: one they neither hold nor turned in, with room in the log. */
export function mayTakeBounty(bounty: Bounty, log: QuestLog): boolean {
  return !questLogFull(log) && !heldOrDone(bountyIdOf(bounty), log);
}

/** The dreamer's bounties of the day they neither hold nor turned in. While there are none, they take on no bounty until the board turns. */
export function bountiesLeft(log: QuestLog): Bounty[] {
  return log.bounties.filter((bounty) => !heldOrDone(bountyIdOf(bounty), log));
}

/** Whether taking the quest on would do nothing, as one held or turned in. */
export function heldOrDone(questId: QuestOrBountyId, log: QuestLog): boolean {
  return log.done.includes(questId) || log.active.some((held) => held.questId === questId);
}

/** The held quest a dreamer may turn in: every objective met, and for a trial no role yet. */
export function turnInFor(questId: QuestOrBountyId, log: QuestLog, reader: Pick<QuestReader, 'role'>): ActiveQuest | undefined {
  const held = log.active.find((candidate) => candidate.questId === questId);
  if (held === undefined || !questComplete(held)) return undefined;
  return trialRole(questId) !== undefined && reader.role !== undefined ? undefined : held;
}

/** The `quests` frame of a quest log. */
export function questsMessage({ active, done, bounties }: QuestLog): QuestsMessage {
  return {
    active: active.map(({ questId, progress, handled, definition }) => ({
      questId,
      progress: [...progress],
      ...(handled === undefined ? {} : { handled: [...handled] }),
      ...(definition === undefined ? {} : { definition }),
    })),
    done: [...done],
    bounties: [...bounties],
  };
}

/**
 * The quest log a `quests` frame says, without any quest or bounty this build does not know: a
 * bounty held only with a definition it knows that is the one its id names.
 */
export function questsOf(message: QuestsMessage): QuestLog {
  return {
    active: message.active.flatMap(({ questId, progress, handled, definition }): ActiveQuest[] => {
      if (isQuestId(questId)) return [{ questId, progress, ...(handled === undefined ? {} : { handled }) }];
      const bounty = definition === undefined ? undefined : bountyOf(definition);
      return bounty !== undefined && bountyIdOf(bounty) === questId ? [{ questId: bountyIdOf(bounty), progress, definition: bounty }] : [];
    }),
    done: message.done.filter((questId): questId is QuestOrBountyId => isQuestId(questId) || isBountyId(questId)),
    bounties: message.bounties.flatMap((bounty) => bountyOf(bounty) ?? []),
  };
}

/**
 * The log on the board's day `day`, without the bounties of any other day, held or turned in, and how many held
 * ones ran out. A bounty runs out as the board turns, finished or not. The dreamer's bounties of the day it has
 * are kept, and any still missing are chosen for them (`chosenBounties`): all of them as the day begins, or
 * those a deploy left them without. A log stored before bounties were chosen lists none. One it holds is then
 * listed, and one it turned in counts toward how many they get.
 */
export function withBoardDay(
  log: QuestLog,
  day: number,
  lands: readonly BountyLand[],
  dreamer: { id: string; level: number },
): { log: QuestLog; ranOut: number } {
  const ofDay = (questId: QuestOrBountyId): boolean => !isBountyId(questId) || bountyDay(questId) === day;
  const active = log.active.filter((held) => ofDay(held.questId));
  const done = log.done.filter(ofDay);
  const bounties = log.bounties.filter((bounty) => bounty.day === day);
  for (const { definition } of active) if (definition !== undefined && !includesBounty(bounties, definition)) bounties.push(definition);
  const turnedInBefore = done.filter(isBountyId).filter((questId) => !bounties.some((bounty) => bountyIdOf(bounty) === questId));
  bounties.push(...chosenBounties(day, lands, dreamer, [...bounties, ...turnedInBefore.map((questId) => bountyIdParts(questId)!)]));
  return { log: { active, done, bounties }, ranOut: log.active.length - active.length };
}

function includesBounty(bounties: readonly Bounty[], bounty: Bounty): boolean {
  return bounties.some((other) => bountyIdOf(other) === bountyIdOf(bounty));
}

/**
 * The log without the dreamer's bounties whose land no longer keeps their kind among `lands`, held
 * or not, as after a deploy took the kind from the land, and how many of those held it gave up.
 */
export function withBountyLands(log: QuestLog, lands: readonly BountyLand[]): { log: QuestLog; retired: number } {
  const kept = (bounty: Bounty | undefined): boolean =>
    bounty === undefined || lands.some((land) => land.name === bounty.land && land.kinds.some(({ kind }) => kind === bounty.monsterKind));
  const active = log.active.filter(({ definition }) => kept(definition));
  return { log: { ...log, active, bounties: log.bounties.filter(kept) }, retired: log.active.length - active.length };
}

/** How long a dreamer a quest is shared with has to answer. */
export const QUEST_OFFER_SECONDS = 30;

/** Whether a held quest may be shared with the dreamers nearby: any but a trial. */
export function mayShare(questId: QuestOrBountyId): boolean {
  return trialRole(questId) === undefined;
}

/** A quest as it is shared: its id, and for a bounty what it is. */
export type SharedQuest = { questId: QuestId; definition?: undefined } | { questId: BountyId; definition: Bounty };

/**
 * Why a dreamer cannot take on the quest shared with them, or `undefined` when they can: they hold
 * it, turned it in, have a full log, or may not take it on yet. A bounty takes the place of one of
 * theirs of the day, so they need one left (`bountiesLeft`).
 */
export function shareOutcomeFor({ questId, definition }: SharedQuest, log: QuestLog, reader: QuestReader): QuestShareOutcome | undefined {
  if (log.active.some((held) => held.questId === questId)) return 'holds';
  if (log.done.includes(questId)) return 'done';
  if (questLogFull(log)) return 'logFull';
  if (definition !== undefined) return bountiesLeft(log).length > 0 ? undefined : 'bountiesTaken';
  return mayAccept(questId, log, reader) ? undefined : 'cannotYet';
}

/** A line a quest is said in: one objective, or a run of objectives said by one line, with how many of the run are met. */
export interface ObjectiveLine {
  labelKey: string;
  objectives: QuestObjective[];
  done: number;
  goal: number;
  /** Whether what a dreamer does for it counts now, as `objectiveOpen` says of an objective: for a run, of any of it. */
  open: boolean;
}

/**
 * The lines a quest is said in, in order, with how far `progress` has come: a count toward the goal
 * of a single objective, or how many of a run are met, never which, as for a trial's hidden places.
 */
export function objectiveLines(said: QuestTerms, progress: readonly number[]): ObjectiveLine[] {
  const lines: { labelKey: string; objectives: QuestObjective[]; indices: number[] }[] = [];
  said.objectives.forEach((objective, index) => {
    const last = lines.at(-1);
    if (last?.labelKey === objective.labelKey) {
      last.objectives.push(objective);
      last.indices.push(index);
    } else {
      lines.push({ labelKey: objective.labelKey, objectives: [objective], indices: [index] });
    }
  });
  return lines.map(({ labelKey, objectives, indices }) => {
    const reached = indices.map((index) => progress[index] ?? 0);
    const open = indices.some((index) => countsNow(said, progress, index));
    if (objectives.length === 1) {
      const goal = objectiveGoal(objectives[0]!);
      // A quest taken on while its goal was higher may have come further than it asks now.
      return { labelKey, objectives, done: Math.min(goal, Math.floor(reached[0]!)), goal, open };
    }
    return { labelKey, objectives, done: objectives.filter((objective, at) => reached[at]! >= objectiveGoal(objective)).length, goal: objectives.length, open };
  });
}

/** What a carrier shows over its head to a dreamer: for a quest, for a bounty, or for either not finished yet. */
export type QuestMarker = 'offer' | 'turnIn' | 'bountyOffer' | 'bountyTurnIn' | 'inProgress';

/** A carrier as the quest rules see it: its id and the service it carries, either of which a quest's giver or turn-in may name. A land's keeper is known by its id, and a bounty board by its service. */
export interface QuestCarrier {
  id: string;
  service?: Service | undefined;
}

/** Whether a quest's giver or turn-in, a carrier id or a service, names the carrier. */
export function questCarriedBy(giverOrTurnIn: string, carrier: QuestCarrier): boolean {
  return giverOrTurnIn === carrier.id || giverOrTurnIn === carrier.service;
}

/** Whether a held quest is turned in at the carrier: a committed quest at its turn-in, and a bounty where `bountyTurnedInAt` says. */
export function turnedInAt(held: ActiveQuest, carrier: QuestCarrier): boolean {
  return held.definition === undefined ? questCarriedBy(quest(held.questId).turnIn, carrier) : bountyTurnedInAt(held.definition, carrier);
}

/** A marker with the quests a carrier shows it for: those held, as the log holds them, or those it offers. */
export type CarrierMark =
  | { marker: 'turnIn' | 'bountyTurnIn' | 'inProgress'; held: ActiveQuest[] }
  | { marker: 'offer'; offers: QuestId[] }
  | { marker: 'bountyOffer'; bounties: Bounty[] };

/**
 * What a carrier shows a dreamer, what is finished before what is offered: `turnIn` while a
 * quest they hold is ready to turn in there, else `bountyTurnIn` while a bounty of theirs is, else
 * `offer` while it gives a quest they may take on, else `bountyOffer` while it offers a bounty of
 * theirs of the day, else `inProgress` while a quest or bounty they hold that is not
 * finished yet is turned in there, else none. Readiness is judged as the turn-in judges it, once
 * asking there has counted as a visit, so a quest whose only step left is to speak to its turn-in is
 * ready there.
 */
export function carrierMark(carrier: QuestCarrier, log: QuestLog, reader: QuestReader): CarrierMark | undefined {
  const returnedTo = log.active.filter((held) => turnedInAt(held, carrier));
  const asked = returnedTo.length === 0 ? log : advancedQuests(log, visiting(carrier.id));
  const ready = returnedTo.filter((held) => turnInFor(held.questId, asked, reader) !== undefined);
  const readyQuests = ready.filter((held) => held.definition === undefined);
  if (readyQuests.length > 0) return { marker: 'turnIn', held: readyQuests };
  if (ready.length > 0) return { marker: 'bountyTurnIn', held: ready };
  const offers = QUEST_IDS.filter((questId) => questCarriedBy(quest(questId).giver, carrier) && mayAccept(questId, log, reader));
  if (offers.length > 0) return { marker: 'offer', offers };
  const bounties = bountiesOfferedAt(carrier, log.bounties).filter((bounty) => mayTakeBounty(bounty, log));
  if (bounties.length > 0) return { marker: 'bountyOffer', bounties };
  const unfinished = returnedTo.filter((held) => !questComplete(held));
  return unfinished.length > 0 ? { marker: 'inProgress', held: unfinished } : undefined;
}

/** The marker a carrier shows a dreamer (`carrierMark`). */
export function markerFor(carrier: QuestCarrier, log: QuestLog, reader: QuestReader): QuestMarker | undefined {
  return carrierMark(carrier, log, reader)?.marker;
}

/** The log with the quest taken on, nothing done toward it. */
export function withAccepted(log: QuestLog, questId: QuestId): QuestLog {
  return { ...log, active: [...log.active, { questId, progress: quest(questId).objectives.map(() => 0) }] };
}

/** The bounty of the dreamer's that one shared with them takes the place of: the last they have left, or none for one of theirs. */
export function bountyReplacedBy(bounty: Bounty, log: QuestLog): Bounty | undefined {
  return includesBounty(log.bounties, bounty) ? undefined : bountiesLeft(log).at(-1);
}

/**
 * The log with the bounty taken on, nothing done toward it, held by its definition. One that is not
 * among the dreamer's of the day, as one shared with them, takes the place of one (`bountyReplacedBy`).
 */
export function withAcceptedBounty(log: QuestLog, bounty: Bounty): QuestLog {
  const replaced = bountyReplacedBy(bounty, log);
  return {
    ...log,
    active: [...log.active, { questId: bountyIdOf(bounty), progress: bountyQuest(bounty).objectives.map(() => 0), definition: bounty }],
    bounties: log.bounties.map((own) => (own === replaced ? bounty : own)),
  };
}

/** The log without the quest held, as it is given up. */
export function withoutQuest(log: QuestLog, questId: QuestOrBountyId): QuestLog {
  return { ...log, active: log.active.filter((held) => held.questId !== questId) };
}

/** The log with the quest held turned in. */
export function withTurnedIn(log: QuestLog, questId: QuestOrBountyId): QuestLog {
  return { ...withoutQuest(log, questId), done: [...log.done, questId] };
}

/** Whether what a dreamer does for an objective of a held quest counts now: not once it is met, nor in a quest `inOrder` before those ahead of it are. */
export function objectiveOpen(held: ActiveQuest, index: number): boolean {
  return countsNow(heldQuest(held), held.progress, index);
}

function countsNow(said: QuestTerms, progress: readonly number[], index: number): boolean {
  return (progress[index] ?? 0) < objectiveGoal(said.objectives[index]!) && countsYet(said, progress, index);
}

/** Whether an objective counts yet, met or not: always, but in a quest `inOrder` only once those before it are met. */
function countsYet({ inOrder, objectives }: QuestTerms, progress: readonly number[], index: number): boolean {
  return inOrder !== true || objectives.slice(0, index).every((earlier, at) => (progress[at] ?? 0) >= objectiveGoal(earlier));
}

/**
 * The log with each objective of each held quest moved to what `next` makes of it, no further than
 * its goal and never below nothing. The log itself when nothing moved.
 */
export function advancedQuests(log: QuestLog, next: (objective: QuestObjective, progress: number, held: QuestTerms) => number): QuestLog {
  let moved = false;
  const active = log.active.map((held) => {
    const taken = heldQuest(held);
    const progress = taken.objectives.map((objective, index) => {
      const before = held.progress[index] ?? 0;
      if (!countsYet(taken, held.progress, index)) return before;
      return Math.max(0, Math.min(objectiveGoal(objective), next(objective, before, taken)));
    });
    if (progress.every((value, index) => value === (held.progress[index] ?? 0))) return held;
    moved = true;
    return { ...held, progress };
  });
  return moved ? { ...log, active } : log;
}

/** The log after the dreamer fell: a quest held without falling starts over, whatever was handled for it undone. */
export function withFall(log: QuestLog): QuestLog {
  const startsOver = (held: ActiveQuest): boolean => heldQuest(held).withoutFalling === true && held.progress.some((done) => done > 0);
  if (!log.active.some(startsOver)) return log;
  return { ...log, active: log.active.map((held) => (startsOver(held) ? startedOver(held) : held)) };
}

function startedOver({ handled: _handled, ...held }: ActiveQuest): ActiveQuest {
  return { ...held, progress: held.progress.map(() => 0) };
}

/** The progress a request to the carrier, by its id, makes: it meets each objective of visiting it. */
export function visiting(carrierId: string): (objective: QuestObjective, progress: number) => number {
  return (objective, progress) => (objective.kind === 'visit' && objective.carrier === carrierId ? 1 : progress);
}

/**
 * Whether driving off a nightmare of the kind, standing in the sector and `named` where it has a name
 * of its own, counts toward the objective. One that asks for any nightmare counts neither an egg nor a comb's brood.
 */
export function drivesOff(objective: QuestObjective, monsterKind: MonsterKindId, sector: string, named?: NamedEliteId): boolean {
  if (objective.kind !== 'driveOff' || (objective.sector ?? sector) !== sector) return false;
  if (objective.named !== undefined) return objective.named === named;
  return objective.monsterKind === undefined ? !isBroodKindId(monsterKind) : objective.monsterKind === monsterKind;
}

/** Whether standing at `point`, in the sector's space and within the sector, meets the objective. */
export function reachedAt(objective: QuestObjective, sector: SectorView, point: Point): boolean {
  if (objective.kind !== 'reach' || objective.sector !== sector.name) return false;
  return objective.place === undefined || withinPlace(objective.place, sector, point);
}

/** Whether `point`, in the sector's space, lies within a place of the sector. */
export function withinPlace(place: Place, sector: SectorView, point: Point): boolean {
  return distance(sectorPointInSpace(sector, place), point) <= place.radius;
}

/** Whether standing at `point`, in the sector's space, at the hour of the world's day holds the place the objective asks to stay in. */
export function staysAt(objective: QuestObjective, sector: SectorView, point: Point, hour: number): boolean {
  if (objective.kind !== 'stay' || objective.sector !== sector.name) return false;
  const { hours } = objective;
  return (hours === undefined || (hour >= hours.from && hour < hours.to)) && withinPlace(objective.place, sector, point);
}

/** How far past the place a dreamer who led a nightmare there has to be. A nightmare follows one who backs away at a good meter, so this leaves room for both to be where they have to. */
const LEAD_CLEAR_METERS = 0.4;

/** Whether a dreamer standing at `point` has led a nightmare of the kind, standing at `led`, where the objective asks. */
export function ledTo(objective: QuestObjective, monsterKind: MonsterKindId, sector: SectorView, led: Point, point: Point): boolean {
  if (objective.kind !== 'lead' || objective.monsterKind !== monsterKind || objective.sector !== sector.name) return false;
  const { place } = objective;
  return withinPlace(place, sector, led) && !withinPlace({ ...place, radius: place.radius + LEAD_CLEAR_METERS }, sector, point);
}

/** The kinds of nightmare a quest held asks the dreamer to lead somewhere now, by an objective that counts now (`objectiveOpen`). */
export function leadsAsked(log: QuestLog): MonsterKindId[] {
  return log.active.flatMap((held) =>
    heldQuest(held).objectives.flatMap((objective, index) => (objective.kind === 'lead' && objectiveOpen(held, index) ? [objective.monsterKind] : [])),
  );
}

/** Whether a dreamer still collects the kind's trophy: a held quest has a `collect` objective for it that counts now (`objectiveOpen`). */
export function collectsTrophy(log: QuestLog, monsterKind: MonsterKindId): boolean {
  return log.active.some((held) =>
    heldQuest(held).objectives.some((objective, index) => objective.kind === 'collect' && objective.monsterKind === monsterKind && objectiveOpen(held, index)),
  );
}

/**
 * The catalog key of the trophy each nightmare kind leaves for a dreamer who collects it, for every
 * kind but those that pay nothing. It never enters the bag.
 */
export const TROPHIES: Record<Exclude<MonsterKindId, UnpaidKindId>, string> = {
  ghost: 'Ghostly Wisp',
  'petal-wisp': 'Wisp Petal',
  'meadow-hare': "Hare's Foot",
  'field-bee': 'Bee Sting',
  'bloom-mantis': 'Mantis Hook',
  'nettle-sprite': 'Nettle Barb',
  'blossom-stag': 'Blossom Antler Tip',
  werewolf: 'Werewolf Tuft',
  'hive-guard': 'Guard Mandible',
  'wax-golem': 'Wax Core',
  'comb-drone': 'Wax Plate',
  'hive-queen': "Queen's Crown",
  'orchard-crow': 'Crow Feather',
  'melt-newt': 'Newt Crest',
  'mud-toad': 'Wart Stone',
  'bud-shaman': "Shaman's Bud",
  'lantern-moth': 'Eyespot Scale',
  'troll-raider': 'Troll Tusk',
  'thorn-warden': "Warden's Thorn",
  'moss-troll': 'Moss Cap',
  'plume-warden': 'Plume',
  'bloom-thrall': "Thrall's Briar",
  'strangler-vine': 'Vine Nectary',
  ver: 'Heartbloom',
  'swarm-scout': "Scout's Wing",
  'briar-fox': 'Briar Brush',
  'dusk-chafer': 'Chafer Case',
  'scythe-cricket': 'Cricket Shank',
  'poppy-sleeper': "Sleeper's Petal",
  'grass-hyena': 'Hyena Tooth',
  'dust-rhino': 'Dust Plate',
  'chaff-rat': 'Chaff Tail',
  'noon-witch': 'Broken Sickle',
  'den-lioness': 'Lioness Claw',
  'pride-guard': "Guard's Tuft",
  sunmane: 'Ember Lock',
  'horned-viper': 'Viper Horn',
  'dust-devil': 'Caravan Rag',
  'moon-scorpion': 'Moon Sting',
  'reed-crocodile': 'Crocodile Scute',
  'waste-vulture': 'Vulture Quill',
  mirage: 'Mirror Shard',
  'salt-husk': 'Salt Crystal',
  'sun-scarab': 'Sun Disk',
  'bronze-sentinel': 'Bronze Ray',
  'drowned-cantor': 'Wet Psalm',
  wrecker: "Wrecker's Hook",
  'reef-crab': 'Crab Pincer',
  'drowned-deckhand': 'Sodden Knot',
  'surf-stallion': 'Surf Crest',
  aestas: 'Sundrop',
  wolf: "Wolf's Fang",
  boar: "Boar's Tusk",
  bogey: "Bogey's Knot",
  'skeleton-minion': 'Old Bone',
  'skeleton-warrior': 'Cracked Skull',
  necromancer: "Necromancer's Sigil",
};

/** The catalog key of the kind's trophy; `undefined` for a kind this build does not know, or one that leaves no trophy (`UnpaidKindId`). */
export function trophyLabelKey(monsterKind: string): string | undefined {
  const trophies: Partial<Record<MonsterKindId, string>> = TROPHIES;
  return isMonsterKindId(monsterKind) ? trophies[monsterKind] : undefined;
}
