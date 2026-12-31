/**
 * The message tags of the protocol package: the complete discriminator vocabulary,
 * client-to-server first, then server-to-client.
 */
const CLIENT_TO_SERVER_TAGS = [
  'login',
  'register',
  // The character card, between login and the world. Accepted only once the account is
  // authenticated and before a character is in the world.
  'createCharacter',
  'selectCharacter',
  'deleteCharacter',
  'move',
  'clientSay',
  'emote',
  'stand',
  'sheathe',
  'takeSeat',
  'turn',
  'swap',
  'push',
  'drag',
  'follow',
  'equip',
  'unequip',
  'moveItem',
  'dropItem',
  'dropCoins',
  'pickUp',
  'useItem',
  'interact',
  'handle',
  'target',
  'engage',
  'useAbility',
  'useDoor',
  'acceptQuest',
  'turnInQuest',
  'abandonQuest',
  'shareQuest',
  'answerQuestOffer',
  'spendTalent',
  'resetTalents',
  'chooseSpec',
  'setBar',
  'askGoods',
  'buy',
  'sell',
  'buyBack',
  'buyWare',
  'repair',
  'openChest',
  'putInChest',
  'takeFromChest',
  'buyShelf',
  'wake',
  'leaveGame',
  // Remembered sessions. `redeemSession` is accepted pre-login: it is an alternative to a password
  // login and reuses `loginResult` for its outcome. `revokeSession` and `revokeOtherSessions` are
  // accepted once the account is authenticated, on the card and in the world. The server sends
  // their answers only on request. `otherSessions`, sent unasked at a login or resume, answers none
  // of them.
  'redeemSession',
  'revokeSession',
  'revokeOtherSessions',
] as const;

const SERVER_TO_CLIENT_TAGS = [
  'hello',
  'loginResult',
  'registerResult',
  'characters',
  'characterResult',
  'enterSpace',
  'sector',
  'placements',
  'entity',
  'moves',
  'correction',
  'doorRefused',
  'serverSay',
  'energy',
  'inventory',
  'goods',
  'chest',
  'loot',
  'lootGone',
  'leave',
  'progression',
  'levelUp',
  'noExperience',
  'fight',
  'quests',
  'questOffer',
  'questShared',
  'questShareAnswer',
  'bountiesRanOut',
  'seenGround',
  'condition',
  'outfit',
  'posture',
  'emoted',
  'moved',
  'held',
  'placed',
  'followed',
  'vitals',
  'nearbyVitals',
  'threat',
  'hunters',
  'effects',
  'blow',
  'blowFlung',
  'ability',
  'cooldowns',
  'raising',
  'handling',
  'mend',
  'landed',
  'poolOfLight',
  'firework',
  'sensed',
  'tide',
  'telegraph',
  'budOutcome',
  'bossMoment',
  'notice',
  'adminSay',
  'sessionToken',
  'sessionRevoked',
  'otherSessions',
  'otherSessionsRevoked',
] as const;

export const SOMNIO_MESSAGE_TAGS = [...CLIENT_TO_SERVER_TAGS, ...SERVER_TO_CLIENT_TAGS] as const;

export type ClientToServerTag = (typeof CLIENT_TO_SERVER_TAGS)[number];
export type SomnioMessageTag = (typeof SOMNIO_MESSAGE_TAGS)[number];

const CLIENT_TAG_SET: ReadonlySet<string> = new Set(CLIENT_TO_SERVER_TAGS);
const ALL_TAG_SET: ReadonlySet<string> = new Set(SOMNIO_MESSAGE_TAGS);

export function isSomnioMessageTag(value: string): value is SomnioMessageTag {
  return ALL_TAG_SET.has(value);
}

/**
 * A client-only tag arriving inbound is a hard error, matching the player client's dispatch.
 * The direction check is a real gate, not a formality: it catches a server (or a
 * man-in-the-middle) echoing the client's own vocabulary back.
 */
export function isClientOnlyTag(tag: SomnioMessageTag): tag is ClientToServerTag {
  return CLIENT_TAG_SET.has(tag);
}
