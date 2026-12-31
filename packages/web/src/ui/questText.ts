import { boardTurnsAt, bountiesLeft, bountyKeeper, heldQuest, objectiveLines, quest, questLogFull, talent, turnInGrant } from '@somnio/core';
import type { ActiveQuest, Bounty, ObjectiveLine, QuestId, QuestLog, QuestOrBountyId, QuestReward, QuestTerms } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Role } from '@somnio/protocol';
import type { QuestTurnedIn } from '@/client';
import { bountyTitleIn, currentLocale, itemName, questStory, t, wholeNumber } from '@/i18n';
import { GAZE_LOCK_KEY } from './belt';
import { element, picture } from './dom';
import { placeName } from './placeNames';
import type { QuestAccepted, QuestTurnIn } from './questFeedback';
import { questPlate } from './questPictures';
import { roleName } from './talentText';

/** A quest's title, as the tracker, the banner over the world, and the chat say it: a bounty's names the land it is set in. */
export function questTitle(said: QuestTerms, bounty?: Bounty): string {
  return bounty === undefined ? t(said.labelKey) : bountyTitleIn(bounty.land, t);
}

/** What a quest goes by on its card (`questCard`) and where giving it up is asked: a bounty's own sentence without its stop, since its title names only its land, else the quest's title. */
export function questHeading(said: QuestTerms, bounty?: Bounty): string {
  return bounty === undefined ? questTitle(said) : withoutStop(questAsks(said));
}

/**
 * A quest's card, as the Quest log and a carrier's bounties list it: its picture beside its heading and
 * `body`, and at its end the buttons in `side`, if any. A quest with nothing to picture has no picture.
 * One that is done has a gold edge.
 */
export function questCard(
  questId: QuestOrBountyId,
  said: QuestTerms,
  bounty: Bounty | undefined,
  body: readonly HTMLElement[],
  done: boolean,
  side: readonly HTMLElement[] = [],
): HTMLElement {
  return element('div', {
    className: `quest-card${done ? ' quest-card--done' : ''}`,
    attributes: { 'data-quest': questId },
    children: [
      ...questPlate(questId, said),
      element('div', {
        className: 'quest-card__text',
        children: [element('h3', { className: 'quest-card__heading', text: questHeading(said, bounty) }), ...body],
      }),
      ...(side.length === 0 ? [] : [element('div', { className: 'quest-card__side', children: side })]),
    ],
  });
}

/**
 * What a quest's giver tells the player, `dreamerName`, a paragraph each: the `story` before it is taken,
 * or the `closing` words as it is turned in.
 */
export function questStoryText(questId: QuestId, which: 'story' | 'closing', dreamerName: string): HTMLElement {
  const paragraphs = questStory(questId, which, currentLocale(), dreamerName).split('\n\n');
  return element('div', { className: 'quest-story', children: paragraphs.map((text) => element('p', { text })) });
}

/**
 * What stands under a card's heading: a quest's lines (`questLines`), or for a bounty, whose heading
 * says what it asks, the land it is set in, and once held how far it has come.
 */
export function cardLines(said: QuestTerms, held: ActiveQuest | undefined, bounty?: Bounty): HTMLElement[] {
  if (bounty === undefined) return questLines(said, held);
  const land = placeName(bounty.land);
  return held === undefined ? [note(land)] : [countedLine(land, objectiveLines(said, held.progress)[0]!)];
}

/**
 * What a quest asks for, a line for each objective or run of objectives said by one line, then the
 * conditions it is held under. A line's key may take its goal, as a bounty's takes its count. A
 * held quest's lines say how far it has come: a count toward the goal, or for a run, how many of it
 * are met, never which. A line met is struck through, so what is left reads at a glance.
 */
export function questLines(said: QuestTerms, held: ActiveQuest | undefined): HTMLElement[] {
  const { withoutFalling, withoutStriking } = said;
  return [
    ...objectiveLines(said, held?.progress ?? []).map((line) =>
      held === undefined
        ? note(t(line.labelKey, String(line.goal)))
        : countedLine(t(line.labelKey, String(line.goal)), line, lineMet(line) ? ' quest-objective--met' : ''),
    ),
    ...(withoutFalling === true ? [note(t('Falling starts the count over.'))] : []),
    ...(withoutStriking === true ? [note(t('You cannot strike while you hold this quest.'))] : []),
  ];
}

/** How far a line of a quest held has come: "2 of 6". */
export function countText({ done, goal }: ObjectiveLine): string {
  return t('%1$@ of %2$@', String(done), String(goal));
}

/** A line of a quest held with how far it has come at its end. */
function countedLine(text: string, line: ObjectiveLine, className = ''): HTMLElement {
  const node = element('p', { className: `service-text quest-objective${className}`, children: [element('span', { text })] });
  node.append(' ', element('span', { className: 'quest-objective__count', text: countText(line) }));
  return node;
}

/** A line of a quest held and how far it has come, which the tracker and the line over the world say as "Visit Mercus in his shop: 0/1". */
export function objectiveCount({ labelKey, done, goal }: ObjectiveLine): { text: string; count: string } {
  // The line's own sentence, its stop giving way to the count.
  return { text: withoutStop(t(labelKey, String(goal))), count: `${done}/${goal}` };
}

function withoutStop(sentence: string): string {
  return sentence.replace(/\.$/, '');
}

/** How to turn around and run from a nightmare the facing is held on: by the lock's key, or its button for a finger. */
export function freeFacingLine(coarse: boolean): string {
  if (coarse) return t('You are too slow walking backward. Tap the lock to turn around, then run.');
  return t('You are too slow walking backward. Press %@ to turn around, then run.', GAZE_LOCK_KEY.toUpperCase());
}

/** Whether a line of a quest held is met, which a run is only once every objective of it is. */
export function lineMet({ done, goal }: ObjectiveLine): boolean {
  return done >= goal;
}

/** Where a done quest is turned in: its carrier, back where it was given or on to another, or for a bounty its land's keeper or any bounty board. */
export function returnLine(held: ActiveQuest, carrierName: (carrierId: string) => string): string {
  if (held.definition !== undefined) {
    return bountyKeeper(held.definition) === undefined ? t('Return to the bounty board.') : bountyTurnInLine(held.definition, carrierName);
  }
  const { giver, turnIn } = quest(held.questId);
  return turnIn === giver ? t('Return to %@.', carrierName(turnIn)) : t('Turn it in to %@.', carrierName(turnIn));
}

/** Where a bounty is turned in, said to a dreamer who may not have been there: its land's keeper, or any bounty board. */
export function bountyTurnInLine(bounty: Bounty, carrierName: (carrierId: string) => string): string {
  const keeper = bountyKeeper(bounty);
  return keeper === undefined ? t('Turn it in at the bounty board.') : t('Turn the bounty in to %@.', carrierName(keeper));
}

/** What a quest asks for, its lines run together, without how far it has come. */
export function questAsks(said: QuestTerms): string {
  return askedLines(said).join(' ');
}

/** A quest taken on, as the banner over the world says it: its title, and what it asks for a line each. */
export function acceptedSaid(held: ActiveQuest): QuestAccepted {
  const said = heldQuest(held);
  return { title: questTitle(said, held.definition), lines: askedLines(said) };
}

/**
 * What a quest pays, as a carrier's panel, the Quest log, and the share prompt show it under what it
 * asks: a coin with its number, the experience, and the item's words ("a piece of gear", a bounty's
 * "a magic item", or to a reader with a role, a set piece's "a piece of your role's set"), which take
 * a rarity's color only where the reward names the one it is rolled at. It is read out as one line,
 * "Reward: 60c, 225 experience, a piece of gear". `experience` is what turning it in gives the reader
 * (`turnInExperience`).
 */
export function rewardRow(reward: QuestReward | undefined, experience: number, role: Role | undefined): HTMLElement[] {
  const item = rewardItem(reward, role);
  const said = [...paidParts(reward?.coins, experience), ...(item === undefined ? [] : [item])];
  if (said.length === 0) return [];
  const parts: HTMLElement[] = [];
  if (reward?.coins !== undefined) {
    parts.push(element('span', { className: 'quest-reward__coins', children: [picture('/assets/UI/Kit/coin.png'), figure(wholeNumber(reward.coins))] }));
  }
  if (paysExperience(experience)) {
    const [before = '', after = ''] = t('%@ experience').split('%@');
    const paid = element('span');
    paid.append(before, figure(wholeNumber(experience)), after);
    parts.push(paid);
  }
  if (item !== undefined) {
    const rarity = reward?.gearRarity;
    parts.push(element('span', { className: rarity === undefined ? '' : `quest-reward__item hud-rarity--${rarity}`, text: item }));
  }
  return [element('p', { className: 'quest-reward', attributes: { role: 'img', 'aria-label': t('Reward: %@', said.join(', ')) }, children: parts })];
}

function figure(text: string): HTMLElement {
  return element('strong', { text });
}

/** How a quest's reward says the item it pays, by the reader's role; `undefined` for a reward of no item. */
function rewardItem(reward: QuestReward | undefined, role: Role | undefined): string | undefined {
  if (reward?.gear === undefined) return undefined;
  if (reward.setPiece === true && role !== undefined) return t("a piece of your role's set");
  if (reward.gearRarity === 'uncommon') return t('a magic item');
  return t('a piece of gear');
}

/** That a full quest log keeps the dreamer from taking on a quest offered them, said beside a grayed-out Take, or `undefined` while it has room. */
export function logFullRefusal(quests: QuestLog): string | undefined {
  return questLogFull(quests) ? t('Your quest log is full. Give up a quest to take this one.') : undefined;
}

/**
 * Why the dreamer cannot take on a quest shared with them, or `undefined` when nothing holds it back:
 * for a bounty (`bounty`) that none of theirs of the day is left for it to take the place of, else a
 * full log. When both hold, only the first is said, since making room in the log would not lift it.
 */
export function shareRefusal(bounty: Bounty | undefined, quests: QuestLog): string | undefined {
  if (bounty !== undefined && bountiesLeft(quests).length === 0) return t('You have already taken your three bounties for today.');
  return logFullRefusal(quests);
}

/** How full the quest log is, the quests held against its room, as the tracker and the Quest log say it: "4/10". */
export function questLogCount(held: number): string {
  return `${held}/${SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests}`;
}

/** How many of their bounties of the day the player has taken, wherever they took them: "1 of 3 taken today". */
export function takenToday(quests: QuestLog): string {
  const ofDay = quests.bounties.length;
  return t('%1$@ of %2$@ taken today', String(ofDay - bountiesLeft(quests).length), String(ofDay));
}

/** When the board turns on a bounty held, in epoch milliseconds; `undefined` for any other quest. */
export function runsOutAt(held: ActiveQuest): number | undefined {
  return held.definition === undefined ? undefined : boardTurnsAt(held.definition.day);
}

/** How long until `untilMs`, both in epoch milliseconds, as the board's turn is counted down: whole hours, and under an hour whole minutes, both rounded down. */
export function timeLeft(untilMs: number, nowMs: number): string {
  const minutes = Math.floor(Math.max(0, untilMs - nowMs) / 60_000);
  return minutes < 60 ? t('%@ min', String(minutes)) : t('%@ h', String(Math.floor(minutes / 60)));
}

/** A line saying how long a bounty held has left before the board turns, whose text `tickCountdowns` moves with time. */
export interface Countdown {
  node: HTMLElement;
  turnsAtMs: number;
  say: (left: string) => string;
}

export function countdown(className: string, turnsAtMs: number, say: (left: string) => string): Countdown {
  return { node: element('p', { className }), turnsAtMs, say };
}

/** Says each countdown's time left at `wallMs`, epoch milliseconds, touching a line only when its text changes. */
export function tickCountdowns(countdowns: readonly Countdown[], wallMs: number): void {
  for (const { node, turnsAtMs, say } of countdowns) {
    const text = say(timeLeft(turnsAtMs, wallMs));
    if (node.textContent !== text) node.textContent = text;
  }
}

/**
 * What a quest turned in gave, as the banner over the world says it: the role a trial makes the
 * dreamer's, the first talent it gives, the coins, and the experience in one line, and each item it
 * gave by name in its rarity.
 */
export function turnInSaid({ held, experience, coins, items }: QuestTurnedIn): QuestTurnIn {
  const said = heldQuest(held);
  const { role, teaches } = turnInGrant(held);
  const paid = [
    ...(role === undefined ? [] : [t('You are a %@', roleName(role))]),
    ...(teaches === undefined ? [] : [t('%@, rank 1', t(talent(teaches).labelKey))]),
    ...paidParts(coins, experience),
  ];
  return {
    title: questTitle(said, held.definition),
    paid: paid.join(' · '),
    items: items.map(({ baseId, tier, rarity, line }) => ({ name: itemName(baseId, tier, line, t), rarity })),
  };
}

/** Coins and experience paid, a part each, experience only once it rounds to a whole point (`paysExperience`). */
function paidParts(coins: number | undefined, experience: number): string[] {
  return [...(coins === undefined ? [] : [t('%@c', wholeNumber(coins))]), ...(paysExperience(experience) ? [t('%@ experience', wholeNumber(experience))] : [])];
}

function paysExperience(experience: number): boolean {
  return Math.round(experience) >= 1;
}

/** What a quest asks for, a sentence for each objective line, without how far it has come. */
function askedLines(said: QuestTerms): string[] {
  return objectiveLines(said, []).map(({ labelKey, goal }) => t(labelKey, String(goal)));
}

function note(text: string): HTMLElement {
  return element('p', { className: 'form-note', text });
}
