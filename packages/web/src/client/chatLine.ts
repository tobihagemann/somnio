import type { EliteTraitId, GearRefusal, MonsterKindId, QuestId, QuestOrBountyId, TalentId, NamedEliteId } from '@somnio/core';
import type { Emote, ForcedMove, LootContentsMessage, QuestShareOutcome, Role, Spec, SpeechKind } from '@somnio/protocol';
import type { CompassPoint } from './compass';

/**
 * The chat line model and its verbs.
 *
 * Structured rather than pre-rendered strings: the message text and the sentence around it are
 * localized separately, and the category drives the row's
 * color. Appending a formatted string at the call site would bake one language into state the UI
 * has to re-render when the locale changes.
 */

/** A line someone said: how, and the direction it came from when its bubble was pinned at the screen's edge. */
interface Spoken {
  senderName: string;
  message: string;
  speech: SpeechKind;
  direction?: CompassPoint;
}

/** Whom an emote was aimed at: a dreamer or an NPC by name, or a nightmare by its kind's name, an elite's trait, and its own name where it has one. */
export type EmoteTarget = { name: string } | { nightmare: string; trait?: EliteTraitId; named?: NamedEliteId };

export type ChatLine =
  | ({ kind: 'spokenByOwn' } & Spoken)
  | ({ kind: 'spokenByPeer' } & Spoken)
  | ({ kind: 'spokenByNPC' } & Spoken)
  | { kind: 'emotedByOwn'; emoteId: Emote; target?: EmoteTarget }
  | { kind: 'emotedByPeer'; name: string; emoteId: Emote; target?: EmoteTarget; targetIsYou: boolean }
  | { kind: 'adminBroadcast'; message: string }
  | { kind: 'connectionLost' }
  | { kind: 'serverUnreachable' }
  | { kind: 'badCredentials' }
  | { kind: 'alreadyLoggedIn' }
  | { kind: 'throttled' }
  | { kind: 'errorCode'; code: string }
  | { kind: 'unknownCommand'; command: string; finger: boolean }
  | { kind: 'emoteList'; finger: boolean }
  | { kind: 'speakingTooFast' }
  | { kind: 'joined'; playerName: string }
  | { kind: 'left'; playerName: string }
  | { kind: 'startupGreeting' }
  | { kind: 'purseBalance'; coins: number }
  | { kind: 'coinsGained'; coins: number }
  | { kind: 'bought'; baseId: string; tier: number; line?: Role; count?: number; coins: number }
  | { kind: 'sold'; baseId: string; tier: number; line?: Role; count?: number; coins: number }
  | { kind: 'boughtBack'; baseId: string; tier: number; line?: Role; count?: number; coins: number }
  /** `item` names the one piece repaired, and is left out when everything worn was. */
  | { kind: 'repaired'; item?: { baseId: string; tier: number; line?: Role }; coins: number }
  | { kind: 'resetPaid'; coins: number }
  | { kind: 'shelfBought'; coins: number }
  | { kind: 'dropped'; contents: LootContentsMessage }
  | { kind: 'pickedUp'; contents: LootContentsMessage }
  | { kind: 'rewarded'; contents: LootContentsMessage }
  | { kind: 'bagFull' }
  | { kind: 'gearRefused'; refusal: GearRefusal }
  | { kind: 'openSkyOnly' }
  | { kind: 'becameRole'; role: Role }
  | { kind: 'becamePath'; spec: Spec }
  | { kind: 'rankGained'; talentId: TalentId; rank: number }
  /** A master took back the `points` talent points spent in the role's tree and the tree of the path in use. */
  | { kind: 'talentsReset'; master: string; points: number }
  | { kind: 'levelReached'; level: number }
  | { kind: 'noExperience'; monsterKind: MonsterKindId }
  | { kind: 'placeFound'; found: number; total: number }
  | { kind: 'questDone'; questId: QuestId; turnIn: string }
  /** `turnIn` names the keeper a bounty is turned in to, and is left out for one turned in at the bounty board. */
  | { kind: 'bountyDone'; turnIn?: string }
  | { kind: 'questShared'; reached: number }
  | { kind: 'questShareAnswer'; name: string; questId: QuestOrBountyId; outcome: QuestShareOutcome }
  | { kind: 'questTakenFrom'; questId: QuestOrBountyId; fromName: string }
  | { kind: 'bountiesRanOut'; count: number }
  | { kind: 'fell' }
  /** The player's Shade fell, and Call Shade is ready again `seconds` later. */
  | { kind: 'shadeFell'; seconds: number }
  | { kind: 'raised'; healerNames: string[] }
  | { kind: 'raiseBroken'; healerNames: string[] }
  | { kind: 'raisedOther'; targetName: string }
  | { kind: 'raiseBrokenOther'; targetName: string }
  | { kind: 'movedYou'; name: string; move: ForcedMove }
  | { kind: 'heldYou'; name: string }
  | { kind: 'following'; name: string }
  | { kind: 'stoppedFollowing'; name: string }
  | { kind: 'lostSightOf'; name: string }
  | { kind: 'followsYou'; name: string }
  | { kind: 'stoppedFollowingYou'; name: string }
  | { kind: 'wokeWeakened' }
  | { kind: 'walking' }
  | { kind: 'running' }
  | { kind: 'doorOpensAtNight' }
  | { kind: 'credentialSaveFailed' }
  | { kind: 'loggedOutOtherBrowsers'; count: number }
  | { kind: 'logOutOtherBrowsersFailed' }
  | { kind: 'sessionExpired' }
  | { kind: 'reconnecting' };

/**
 * The visual-treatment bucket that selects a line's color and weight.
 *
 * `credentialSaveFailed` covers the player having ticked "Remember password" while the credential
 * write failed, when nothing else would tell them. The write is `localStorage.setItem`, which
 * throws on `QuotaExceededError`, under a storage-blocking extension, and in an engine that permits
 * the read and rejects the write. `sessionExpired` and `reconnecting` exist because the browser
 * resumes from a token.
 */
export type ChatLineCategory = 'ownMessage' | 'peerMessage' | 'npcMessage' | 'adminBroadcast' | 'error' | 'joinLeave' | 'startupGreeting' | 'itemInfo';

export function chatLineCategory(line: ChatLine): ChatLineCategory {
  switch (line.kind) {
    case 'spokenByOwn':
    case 'emotedByOwn':
      return 'ownMessage';
    case 'spokenByPeer':
    case 'emotedByPeer':
      return 'peerMessage';
    case 'spokenByNPC':
      return 'npcMessage';
    case 'adminBroadcast':
      return 'adminBroadcast';
    case 'connectionLost':
    case 'serverUnreachable':
    case 'badCredentials':
    case 'alreadyLoggedIn':
    case 'throttled':
    case 'errorCode':
    case 'unknownCommand':
    case 'speakingTooFast':
    case 'credentialSaveFailed':
    case 'logOutOtherBrowsersFailed':
    case 'sessionExpired':
    case 'reconnecting':
      return 'error';
    case 'joined':
    case 'left':
      return 'joinLeave';
    case 'startupGreeting':
      return 'startupGreeting';
    case 'emoteList':
    case 'purseBalance':
    case 'coinsGained':
    case 'bought':
    case 'sold':
    case 'boughtBack':
    case 'repaired':
    case 'resetPaid':
    case 'shelfBought':
    case 'dropped':
    case 'pickedUp':
    case 'rewarded':
    case 'bagFull':
    case 'gearRefused':
    case 'openSkyOnly':
    case 'becameRole':
    case 'becamePath':
    case 'rankGained':
    case 'talentsReset':
    case 'levelReached':
    case 'noExperience':
    case 'placeFound':
    case 'questDone':
    case 'bountyDone':
    case 'questShared':
    case 'questShareAnswer':
    case 'questTakenFrom':
    case 'bountiesRanOut':
    case 'fell':
    case 'shadeFell':
    case 'raised':
    case 'raiseBroken':
    case 'raisedOther':
    case 'raiseBrokenOther':
    case 'movedYou':
    case 'heldYou':
    case 'following':
    case 'stoppedFollowing':
    case 'lostSightOf':
    case 'followsYou':
    case 'stoppedFollowingYou':
    case 'wokeWeakened':
    case 'walking':
    case 'running':
    case 'doorOpensAtNight':
    case 'loggedOutOtherBrowsers':
      return 'itemInfo';
  }
}

export type ChatVerb = 'question' | 'exclamation' | 'statement';

/** Trailing punctuation picks the framing verb; the empty string is a statement. */
export function chatVerb(text: string): ChatVerb {
  const last = [...text].at(-1);
  if (last === '?') return 'question';
  if (last === '!') return 'exclamation';
  return 'statement';
}
