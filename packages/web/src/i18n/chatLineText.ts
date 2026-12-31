import { chatVerb } from '@/client/chatLine';
import type { ChatLine, EmoteTarget } from '@/client/chatLine';
import type { CompassPoint } from '@/client/compass';
import {
  SPEC_GRANTS,
  abilityLabelKey,
  isQuestId,
  itemLabelKey,
  nightmarePointedAtKey,
  nightmareSubjectKey,
  nightmareTargetKey,
  quest,
  roleLabelKey,
  talent,
  trophyLabelKey,
} from '@somnio/core';
import type { AbilityId, QuestOrBountyId } from '@somnio/core';
import { bountyIdParts } from '@somnio/protocol';
import type { Emote, LootContentsMessage, Role } from '@somnio/protocol';
import { lookupIn } from '@somnio/core/catalog';
import type { CatalogLocale, CatalogTables } from '@somnio/core/catalog';
import { bountyTitleIn } from './placeNames';
import type { Lookup } from './placeNames';
import { wholeNumberIn } from './numbers';

/**
 * Renders a chat line to its localized text. Exhaustive over every `ChatLine`
 * variant, so a new case is a compile error rather than a silently blank row.
 *
 * Takes the tables and locale as parameters instead of reaching for the module-level active locale,
 * which is what lets the catalog test render every line in both languages without mutating global
 * state between assertions.
 */
export function renderChatLine(line: ChatLine, tables: CatalogTables, locale: CatalogLocale): string {
  const lookup = (key: string, ...args: string[]): string => lookupIn(tables, locale, key, args);
  const coins = (count: number): string => wholeNumberIn(locale, count);

  switch (line.kind) {
    case 'spokenByOwn':
    case 'spokenByPeer':
    case 'spokenByNPC':
      return renderSpoken(line, lookup);
    case 'emotedByOwn':
      return ownEmote(line.emoteId, emoteTargetName(line.emoteId, line.target, lookup), lookup);
    case 'emotedByPeer':
      return line.targetIsYou
        ? emoteAtYou(line.emoteId, line.name, lookup)
        : peerEmote(line.emoteId, line.name, emoteTargetName(line.emoteId, line.target, lookup), lookup);
    case 'adminBroadcast':
      return lookup('Broadcast message: %@', line.message);
    case 'connectionLost':
      return lookup('The connection was lost.');
    case 'serverUnreachable':
      return lookup('The server is currently not reachable. Try again later.');
    case 'badCredentials':
      return lookup('Bad credentials.');
    case 'alreadyLoggedIn':
      return lookup('Already logged in.');
    case 'throttled':
      return lookup('Too many attempts. Wait a little before trying again.');
    case 'errorCode':
      return lookup('Error %@ occurred.', line.code);
    case 'unknownCommand':
      return line.finger
        ? lookup('%@ is not a command. Write /w to whisper or /y to yell. For emotes, write /emotes.', line.command)
        : lookup('%@ is not a command. Write /w to whisper or /y to yell. For emotes, write /emotes or hold E.', line.command);
    case 'emoteList':
      return line.finger
        ? lookup(
            'Emotes: /wave, /cheer, /bow, /salute, /point, /laugh, /cry, /dance, /kneel, /sit, /lie, /pushups, /situps, /stand. On your target: /swap, /push, /drag, /follow. Open ≡ › Emotes.',
          )
        : lookup(
            'Emotes: /wave, /cheer, /bow, /salute, /point, /laugh, /cry, /dance, /kneel, /sit, /lie, /pushups, /situps, /stand. On your target: /swap, /push, /drag, /follow. Hold E to choose one.',
          );
    case 'speakingTooFast':
      return lookup("You're speaking too fast.");
    case 'joined':
      return lookup('%@ entered the game.', line.playerName);
    case 'left':
      return lookup('%@ left the game.', line.playerName);
    case 'startupGreeting':
      return lookup('Welcome to Somnio!');
    case 'purseBalance':
      return lookup('You own %@c.', coins(line.coins));
    case 'coinsGained':
      return lookup('You receive %@c.', coins(line.coins));
    case 'bought':
      return lookup('%1$@ bought for %2$@c.', stackedItemName(line, lookup), coins(line.coins));
    case 'sold':
      return lookup('%1$@ sold for %2$@c.', stackedItemName(line, lookup), coins(line.coins));
    case 'boughtBack':
      return lookup('%1$@ bought back for %2$@c.', stackedItemName(line, lookup), coins(line.coins));
    case 'repaired':
      return line.item === undefined
        ? lookup('Your gear is repaired for %@c.', coins(line.coins))
        : lookup('%1$@ repaired for %2$@c.', itemName(line.item.baseId, line.item.tier, line.item.line, lookup), coins(line.coins));
    case 'resetPaid':
      return lookup('Talents reset for %@c.', coins(line.coins));
    case 'shelfBought':
      return lookup('New shelf bought for %@c.', coins(line.coins));
    case 'dropped':
      return lookup('%@ dropped.', lootName(line.contents, lookup, locale));
    case 'pickedUp':
      return lookup('%@ picked up.', lootName(line.contents, lookup, locale));
    case 'rewarded':
      return lookup('%@ received.', lootName(line.contents, lookup, locale));
    case 'bagFull':
      return lookup('Your bag is full.');
    case 'gearRefused':
      return line.refusal === 'fallen' ? lookup('Not while you lie fallen.') : lookup('Not while a nightmare fights you.');
    case 'openSkyOnly':
      return lookup('Only under the open sky.');
    case 'becameRole':
      return lookup('You are now a %@.', lookup(roleLabelKey(line.role)));
    case 'becamePath':
      return lookup('You are now a %@.', lookup(SPEC_GRANTS[line.spec].labelKey));
    case 'rankGained': {
      const name = lookup(talent(line.talentId).labelKey);
      return talent(line.talentId).maxRank === 1 ? lookup('You learned %@.', name) : lookup('You learned %1$@, rank %2$@.', name, String(line.rank));
    }
    case 'talentsReset':
      return line.points === 1
        ? lookup('%@ gave you back 1 talent point.', line.master)
        : lookup('%1$@ gave you back %2$@ talent points.', line.master, String(line.points));
    case 'levelReached':
      return lookup('You reached level %@.', String(line.level));
    case 'noExperience':
      return lookup('%@ is too weak to teach you anything.', lookup(nightmareSubjectKey(line.monsterKind)));
    case 'placeFound':
      return lookup('You found a hidden place, %1$@ of %2$@.', String(line.found), String(line.total));
    case 'questDone': {
      const { labelKey, giver, turnIn } = quest(line.questId);
      return turnIn === giver
        ? lookup('Quest done: %1$@. Return to %2$@.', lookup(labelKey), line.turnIn)
        : lookup('Quest done: %1$@. Turn it in to %2$@.', lookup(labelKey), line.turnIn);
    }
    case 'bountyDone':
      return line.turnIn === undefined ? lookup('Bounty done. Return to the bounty board.') : lookup('Bounty done. Turn it in to %@.', line.turnIn);
    case 'questShared':
      if (line.reached === 0) return lookup('No dreamer is near enough to share with.');
      return line.reached === 1
        ? lookup('You shared a quest with one dreamer near you.')
        : lookup('You shared a quest with %@ dreamers near you.', String(line.reached));
    case 'questShareAnswer':
      return renderShareAnswer(line, lookup);
    case 'questTakenFrom':
      return lookup('You took on %1$@ from %2$@.', questName(line.questId, lookup), line.fromName);
    case 'bountiesRanOut':
      return line.count === 1
        ? lookup('Your bounty ran out as the board turned.')
        : lookup('Your %@ bounties ran out as the board turned.', String(line.count));
    case 'fell':
      return lookup('Your health gives out. You fall, and your gear wears.');
    case 'shadeFell':
      return lookup('Your Shade fell. You can call it again in %@ s.', String(line.seconds));
    case 'raised':
      return line.healerNames.length === 1
        ? lookup('%@ draws you back into the dream.', line.healerNames[0]!)
        : lookup('%@ draw you back into the dream.', formatNameList(line.healerNames, locale));
    case 'raiseBroken':
      return line.healerNames.length === 1
        ? lookup('%@ loses hold of you.', line.healerNames[0]!)
        : lookup('%@ lose hold of you.', formatNameList(line.healerNames, locale));
    case 'raisedOther':
      return lookup('You draw %@ back into the dream.', line.targetName);
    case 'raiseBrokenOther':
      return lookup('You lose hold of %@.', line.targetName);
    case 'movedYou':
      return line.move === 'swap' ? lookup('%@ swapped places with you.', line.name) : lookup('%@ pushed you.', line.name);
    case 'heldYou':
      return lookup('%@ takes hold of you.', line.name);
    case 'following':
      return lookup('You follow %@.', line.name);
    case 'stoppedFollowing':
      return lookup('You stop following %@.', line.name);
    case 'lostSightOf':
      return lookup('You lost sight of %@.', line.name);
    case 'followsYou':
      return lookup('%@ follows you.', line.name);
    case 'stoppedFollowingYou':
      return lookup('%@ stopped following you.', line.name);
    case 'wokeWeakened':
      return lookup('You let go and wake, weakened. Your gear wears further.');
    case 'walking':
      return lookup('You walk.');
    case 'running':
      return lookup('You run.');
    case 'doorOpensAtNight':
      return lookup('This door opens only at night.');
    case 'credentialSaveFailed':
      return lookup('Your password could not be saved.');
    case 'loggedOutOtherBrowsers':
      if (line.count === 0) return lookup('Every other browser is logged out.');
      return line.count === 1 ? lookup('Logged out one other browser.') : lookup('Logged out %@ other browsers.', String(line.count));
    case 'logOutOtherBrowsersFailed':
      return lookup('Could not log out other browsers. Try again.');
    case 'sessionExpired':
      return lookup('Your session expired. Please log in again.');
    case 'reconnecting':
      return lookup('Reconnecting...');
  }
}

/** Names joined as the language lists them: "Lumi, Bren, and Kai", "Lumi, Bren und Kai". */
export function formatNameList(names: readonly string[], locale: CatalogLocale): string {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

type SpokenLine = Extract<ChatLine, { kind: 'spokenByOwn' | 'spokenByPeer' | 'spokenByNPC' }>;
type ShareAnswerLine = Extract<ChatLine, { kind: 'questShareAnswer' }>;

/** How a dreamer a quest was shared with came out of it, the quest by its title. */
function renderShareAnswer({ name, questId, outcome }: ShareAnswerLine, lookup: Lookup): string {
  const title = questName(questId, lookup);
  switch (outcome) {
    case 'took':
      return lookup('%1$@ took on %2$@.', name, title);
    case 'didNotTake':
      return lookup("%1$@ didn't take %2$@.", name, title);
    case 'logFull':
      return lookup("%@'s quest log is full.", name);
    case 'holds':
      return lookup('%1$@ already holds %2$@.', name, title);
    case 'done':
      return lookup('%1$@ turned in %2$@ before.', name, title);
    case 'bountiesTaken':
      return lookup('%@ has already taken three bounties today.', name);
    case 'cannotYet':
      return lookup("%1$@ can't take %2$@ yet.", name, title);
  }
}

/** A quest's title in the lookup's locale: a bounty's names the land it is set in. */
function questName(questId: QuestOrBountyId, lookup: Lookup): string {
  return isQuestId(questId) ? lookup(quest(questId).labelKey) : bountyTitleIn(bountyIdParts(questId)!.land, lookup);
}

/**
 * Whom an emote was aimed at, as the line names them: a dreamer or an NPC by name, and a nightmare
 * in its definite form. Point names them with the preposition it points by ("at Mira", "auf das
 * Gespenst"), since German puts a nightmare in the accusative there and every other emote's line
 * in the dative. A nightmare this build does not know is named by nothing, so its line reads as one
 * aimed at no one.
 */
function emoteTargetName(emoteId: Emote, target: EmoteTarget | undefined, lookup: Lookup): string | undefined {
  if (target === undefined) return undefined;
  const pointed = emoteId === 'point';
  if ('name' in target) return pointed ? lookup('at %@', target.name) : target.name;
  const key = (pointed ? nightmarePointedAtKey : nightmareTargetKey)(target.nightmare, target.trait, target.named);
  return key === undefined ? undefined : lookup(key);
}

/** The player's own emote, aimed at `at` or at no one. */
function ownEmote(emoteId: Emote, at: string | undefined, lookup: Lookup): string {
  switch (emoteId) {
    case 'wave':
      return at === undefined ? lookup('You wave.') : lookup('You wave at %@.', at);
    case 'cheer':
      return at === undefined ? lookup('You cheer.') : lookup('You cheer for %@.', at);
    case 'bow':
      return at === undefined ? lookup('You bow.') : lookup('You bow to %@.', at);
    case 'salute':
      return at === undefined ? lookup('You salute.') : lookup('You salute %@.', at);
    case 'point':
      return at === undefined ? lookup('You point.') : lookup('You point %@.', at);
    case 'laugh':
      return at === undefined ? lookup('You laugh.') : lookup('You laugh with %@.', at);
    case 'cry':
      return at === undefined ? lookup('You cry.') : lookup('You cry in front of %@.', at);
    case 'dance':
      return at === undefined ? lookup('You dance.') : lookup('You dance with %@.', at);
    case 'kneel':
      return at === undefined ? lookup('You kneel.') : lookup('You kneel before %@.', at);
    case 'sit':
      return at === undefined ? lookup('You sit down.') : lookup('You sit down across from %@.', at);
    case 'lie':
      return at === undefined ? lookup('You lie down.') : lookup('You lie down across from %@.', at);
    case 'pushups':
      return at === undefined ? lookup('You do push-ups.') : lookup('You do push-ups in front of %@.', at);
    case 'situps':
      return at === undefined ? lookup('You do sit-ups.') : lookup('You do sit-ups in front of %@.', at);
  }
}

/** Another dreamer's emote, aimed at `at` or at no one. */
function peerEmote(emoteId: Emote, name: string, at: string | undefined, lookup: Lookup): string {
  switch (emoteId) {
    case 'wave':
      return at === undefined ? lookup('%@ waves.', name) : lookup('%1$@ waves at %2$@.', name, at);
    case 'cheer':
      return at === undefined ? lookup('%@ cheers.', name) : lookup('%1$@ cheers for %2$@.', name, at);
    case 'bow':
      return at === undefined ? lookup('%@ bows.', name) : lookup('%1$@ bows to %2$@.', name, at);
    case 'salute':
      return at === undefined ? lookup('%@ salutes.', name) : lookup('%1$@ salutes %2$@.', name, at);
    case 'point':
      return at === undefined ? lookup('%@ points.', name) : lookup('%1$@ points %2$@.', name, at);
    case 'laugh':
      return at === undefined ? lookup('%@ laughs.', name) : lookup('%1$@ laughs with %2$@.', name, at);
    case 'cry':
      return at === undefined ? lookup('%@ cries.', name) : lookup('%1$@ cries in front of %2$@.', name, at);
    case 'dance':
      return at === undefined ? lookup('%@ dances.', name) : lookup('%1$@ dances with %2$@.', name, at);
    case 'kneel':
      return at === undefined ? lookup('%@ kneels.', name) : lookup('%1$@ kneels before %2$@.', name, at);
    case 'sit':
      return at === undefined ? lookup('%@ sits down.', name) : lookup('%1$@ sits down across from %2$@.', name, at);
    case 'lie':
      return at === undefined ? lookup('%@ lies down.', name) : lookup('%1$@ lies down across from %2$@.', name, at);
    case 'pushups':
      return at === undefined ? lookup('%@ does push-ups.', name) : lookup('%1$@ does push-ups in front of %2$@.', name, at);
    case 'situps':
      return at === undefined ? lookup('%@ does sit-ups.', name) : lookup('%1$@ does sit-ups in front of %2$@.', name, at);
  }
}

/** Another dreamer's emote aimed at the player. */
function emoteAtYou(emoteId: Emote, name: string, lookup: Lookup): string {
  switch (emoteId) {
    case 'wave':
      return lookup('%@ waves at you.', name);
    case 'cheer':
      return lookup('%@ cheers for you.', name);
    case 'bow':
      return lookup('%@ bows to you.', name);
    case 'salute':
      return lookup('%@ salutes you.', name);
    case 'point':
      return lookup('%@ points at you.', name);
    case 'laugh':
      return lookup('%@ laughs with you.', name);
    case 'cry':
      return lookup('%@ cries in front of you.', name);
    case 'dance':
      return lookup('%@ dances with you.', name);
    case 'kneel':
      return lookup('%@ kneels before you.', name);
    case 'sit':
      return lookup('%@ sits down across from you.', name);
    case 'lie':
      return lookup('%@ lies down across from you.', name);
    case 'pushups':
      return lookup('%@ does push-ups in front of you.', name);
    case 'situps':
      return lookup('%@ does sit-ups in front of you.', name);
  }
}

/** A whisper and a yell keep their verb whatever the punctuation; a line said plainly takes its verb from it. */
function renderSpoken(line: SpokenLine, lookup: Lookup): string {
  const { senderName, message } = line;
  const from = line.direction === undefined ? undefined : compassName(line.direction, lookup);
  switch (line.speech === 'say' ? chatVerb(message) : line.speech) {
    case 'whisper':
      return from === undefined
        ? lookup('%1$@ whispers, "%2$@"', senderName, message)
        : lookup('%1$@ whispers from the %2$@, "%3$@"', senderName, from, message);
    case 'yell':
      return from === undefined ? lookup('%1$@ yells, "%2$@"', senderName, message) : lookup('%1$@ yells from the %2$@, "%3$@"', senderName, from, message);
    case 'question':
      return from === undefined ? lookup('%1$@ asks, "%2$@"', senderName, message) : lookup('%1$@ asks from the %2$@, "%3$@"', senderName, from, message);
    case 'exclamation':
      return from === undefined
        ? lookup('%1$@ exclaims, "%2$@"', senderName, message)
        : lookup('%1$@ exclaims from the %2$@, "%3$@"', senderName, from, message);
    case 'statement':
      return from === undefined ? lookup('%1$@ says, "%2$@"', senderName, message) : lookup('%1$@ says from the %2$@, "%3$@"', senderName, from, message);
  }
}

/**
 * An item's display name in the lookup's locale. An id the item table does not know renders raw, so
 * an operator seeing it in a screenshot can tell which item is missing from the table.
 */
export function itemName(baseId: string, tier: number, line: Role | undefined, lookup: Lookup): string {
  const key = itemLabelKey(baseId, tier, line);
  return key === undefined ? baseId : lookup(key);
}

/** A stack's name: an item's, with how many it holds when more than one. */
export function stackName(name: string, count: number | undefined, lookup: Lookup): string {
  return count === undefined ? name : lookup('%1$@ ×%2$@', name, String(count));
}

function stackedItemName({ baseId, tier, line, count }: { baseId: string; tier: number; line?: Role; count?: number }, lookup: Lookup): string {
  return stackName(itemName(baseId, tier, line, lookup), count, lookup);
}

/** What a drop is called in the lookup's locale: an item's name, a trophy's, or how many coins a pile holds. A kind this build does not know renders raw, as an item does. */
export function lootName(contents: LootContentsMessage, lookup: Lookup, locale: CatalogLocale): string {
  switch (contents.kind) {
    case 'item':
      return stackedItemName(contents, lookup);
    case 'trophy': {
      const key = trophyLabelKey(contents.monsterKind);
      return key === undefined ? contents.monsterKind : lookup(key);
    }
    case 'coins':
      return contents.amount === 1 ? lookup('1 coin') : lookup('%@ coins', wholeNumberIn(locale, contents.amount));
  }
}

/** An ability's display name in the lookup's locale: a path's own, or the name of the talent that teaches it. */
export function abilityName(abilityId: AbilityId, lookup: Lookup): string {
  return lookup(abilityLabelKey(abilityId));
}

/** One literal lookup per direction, so the catalog test sees each one rendered. */
export function compassName(direction: CompassPoint, lookup: Lookup): string {
  switch (direction) {
    case 'north':
      return lookup('north');
    case 'north-east':
      return lookup('north-east');
    case 'east':
      return lookup('east');
    case 'south-east':
      return lookup('south-east');
    case 'south':
      return lookup('south');
    case 'south-west':
      return lookup('south-west');
    case 'west':
      return lookup('west');
    case 'north-west':
      return lookup('north-west');
  }
}
