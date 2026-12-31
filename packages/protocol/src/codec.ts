import { SOMNIO_PROTOCOL_CONSTANTS, utf8ByteLength } from './constants.ts';
import { OversizedFrameError, UnrecognizedTagError, WireDecodingError } from './errors.ts';
import type { SomnioMessage } from './message.ts';
import {
  decodeAbilityMessage,
  decodeAdminSayMessage,
  decodeAbandonQuestMessage,
  decodeAnswerQuestOfferMessage,
  decodeAskGoodsMessage,
  decodeBountiesRanOutMessage,
  decodeBlowFlungMessage,
  decodeBlowMessage,
  decodeBuyBackMessage,
  decodeBuyMessage,
  decodeBuyShelfMessage,
  decodeBuyWareMessage,
  decodeCharacterResultMessage,
  decodeCharactersMessage,
  decodeChestMessage,
  decodeChooseSpecMessage,
  decodeClientSayMessage,
  decodeCarrierQuestMessage,
  decodeConditionMessage,
  decodeCooldownsMessage,
  decodeCorrectionMessage,
  decodeCreateCharacterMessage,
  decodeDeleteCharacterMessage,
  decodeDoorRefusedMessage,
  decodeDragMessage,
  decodeDropCoinsMessage,
  decodeDropItemMessage,
  decodeEffectsMessage,
  decodeEmotedMessage,
  decodeEmoteMessage,
  decodeEmptyMessage,
  decodeEngageMessage,
  decodeEnergy,
  decodeEnterSpaceMessage,
  decodeEntityMessage,
  decodeEquipMessage,
  decodeFollowedMessage,
  decodeFollowMessage,
  decodeForcedMoveMessage,
  decodeHeldMessage,
  decodeHelloMessage,
  decodeHandleMessage,
  decodeHandlingMessage,
  decodeInteractMessage,
  decodeInventoryMessage,
  decodeLeaveMessage,
  decodeLevelUpMessage,
  decodeLoginMessage,
  decodeLoginResultMessage,
  decodeLootGoneMessage,
  decodeLootMessage,
  decodeMoveItemMessage,
  decodeQuestOfferMessage,
  decodeQuestShareAnswerMessage,
  decodeQuestSharedMessage,
  decodeQuestsMessage,
  decodeLandedMessage,
  decodeMendMessage,
  decodePoolOfLightMessage,
  decodeMoveMessage,
  decodeMovedMessage,
  decodeMovesMessage,
  decodeNoExperienceMessage,
  decodeFightMessage,
  decodeFireworkMessage,
  decodeGoodsMessage,
  decodeHuntersMessage,
  decodeNearbyVitalsMessage,
  decodeNoticeMessage,
  decodeOpenChestMessage,
  decodeOtherSessionsMessage,
  decodeOtherSessionsRevokedMessage,
  decodeOutfitMessage,
  decodePickUpMessage,
  decodePlacedMessage,
  decodePostureMessage,
  decodeProgressionMessage,
  decodePutInChestMessage,
  decodeRaisingMessage,
  decodeRedeemSessionMessage,
  decodeRegisterMessage,
  decodeRegisterResultMessage,
  decodeRepairMessage,
  decodeResetTalentsMessage,
  decodeRevokeSessionMessage,
  decodeSayMessage,
  decodeSectorMessage,
  decodeSeenGroundMessage,
  decodePlacementsMessage,
  decodeSelectCharacterMessage,
  decodeSellMessage,
  decodeSensedMessage,
  decodeSessionRevokedMessage,
  decodeSessionTokenMessage,
  decodeSetBarMessage,
  decodeShareQuestMessage,
  decodeSpendTalentMessage,
  decodeStandMessage,
  decodeTakeFromChestMessage,
  decodeTakeSeatMessage,
  decodeTelegraphMessage,
  decodeTideMessage,
  decodeBudOutcomeMessage,
  decodeBossMomentMessage,
  decodeTargetMessage,
  decodeThreatMessage,
  decodeTurnMessage,
  decodeUnequipMessage,
  decodeUseAbilityMessage,
  decodeUseDoorMessage,
  decodeUseItemMessage,
  decodeVitalsMessage,
} from './payloads.ts';
import { isSomnioMessageTag, type SomnioMessageTag } from './tags.ts';
import { requireObject } from './validate.ts';

/**
 * The gameplay frame codec. Frames are JSON over WebSocket **text** frames; the boundary
 * converts to and from `string` at the frame edge, never `ArrayBuffer` — the server closes on
 * any binary frame.
 */

type PayloadDecoder = (container: Record<string, unknown>, path: string) => unknown;

/**
 * Tag-to-decoder table. Exhaustive over `SomnioMessageTag` by the `Record` type, so adding a
 * tag to the union without a decoder is a compile error rather than a runtime surprise.
 */
const PAYLOAD_DECODERS: Record<SomnioMessageTag, PayloadDecoder> = {
  login: decodeLoginMessage,
  register: decodeRegisterMessage,
  createCharacter: decodeCreateCharacterMessage,
  selectCharacter: decodeSelectCharacterMessage,
  deleteCharacter: decodeDeleteCharacterMessage,
  move: decodeMoveMessage,
  clientSay: decodeClientSayMessage,
  emote: decodeEmoteMessage,
  stand: decodeStandMessage,
  sheathe: decodeEmptyMessage,
  takeSeat: decodeTakeSeatMessage,
  turn: decodeTurnMessage,
  swap: decodeForcedMoveMessage,
  push: decodeForcedMoveMessage,
  drag: decodeDragMessage,
  follow: decodeFollowMessage,
  equip: decodeEquipMessage,
  unequip: decodeUnequipMessage,
  moveItem: decodeMoveItemMessage,
  dropItem: decodeDropItemMessage,
  dropCoins: decodeDropCoinsMessage,
  pickUp: decodePickUpMessage,
  useItem: decodeUseItemMessage,
  interact: decodeInteractMessage,
  handle: decodeHandleMessage,
  target: decodeTargetMessage,
  engage: decodeEngageMessage,
  useAbility: decodeUseAbilityMessage,
  useDoor: decodeUseDoorMessage,
  acceptQuest: decodeCarrierQuestMessage,
  turnInQuest: decodeCarrierQuestMessage,
  abandonQuest: decodeAbandonQuestMessage,
  shareQuest: decodeShareQuestMessage,
  answerQuestOffer: decodeAnswerQuestOfferMessage,
  spendTalent: decodeSpendTalentMessage,
  resetTalents: decodeResetTalentsMessage,
  chooseSpec: decodeChooseSpecMessage,
  setBar: decodeSetBarMessage,
  askGoods: decodeAskGoodsMessage,
  buy: decodeBuyMessage,
  sell: decodeSellMessage,
  buyBack: decodeBuyBackMessage,
  buyWare: decodeBuyWareMessage,
  repair: decodeRepairMessage,
  openChest: decodeOpenChestMessage,
  putInChest: decodePutInChestMessage,
  takeFromChest: decodeTakeFromChestMessage,
  buyShelf: decodeBuyShelfMessage,
  wake: decodeEmptyMessage,
  leaveGame: decodeEmptyMessage,
  redeemSession: decodeRedeemSessionMessage,
  revokeSession: decodeRevokeSessionMessage,
  revokeOtherSessions: decodeEmptyMessage,
  hello: decodeHelloMessage,
  loginResult: decodeLoginResultMessage,
  registerResult: decodeRegisterResultMessage,
  characters: decodeCharactersMessage,
  characterResult: decodeCharacterResultMessage,
  enterSpace: decodeEnterSpaceMessage,
  sector: decodeSectorMessage,
  placements: decodePlacementsMessage,
  entity: decodeEntityMessage,
  moves: decodeMovesMessage,
  correction: decodeCorrectionMessage,
  doorRefused: decodeDoorRefusedMessage,
  serverSay: decodeSayMessage,
  energy: decodeEnergy,
  inventory: decodeInventoryMessage,
  goods: decodeGoodsMessage,
  chest: decodeChestMessage,
  loot: decodeLootMessage,
  lootGone: decodeLootGoneMessage,
  leave: decodeLeaveMessage,
  progression: decodeProgressionMessage,
  levelUp: decodeLevelUpMessage,
  noExperience: decodeNoExperienceMessage,
  fight: decodeFightMessage,
  quests: decodeQuestsMessage,
  questOffer: decodeQuestOfferMessage,
  questShared: decodeQuestSharedMessage,
  questShareAnswer: decodeQuestShareAnswerMessage,
  bountiesRanOut: decodeBountiesRanOutMessage,
  seenGround: decodeSeenGroundMessage,
  condition: decodeConditionMessage,
  outfit: decodeOutfitMessage,
  posture: decodePostureMessage,
  emoted: decodeEmotedMessage,
  moved: decodeMovedMessage,
  held: decodeHeldMessage,
  placed: decodePlacedMessage,
  followed: decodeFollowedMessage,
  vitals: decodeVitalsMessage,
  nearbyVitals: decodeNearbyVitalsMessage,
  threat: decodeThreatMessage,
  hunters: decodeHuntersMessage,
  effects: decodeEffectsMessage,
  blow: decodeBlowMessage,
  blowFlung: decodeBlowFlungMessage,
  ability: decodeAbilityMessage,
  cooldowns: decodeCooldownsMessage,
  raising: decodeRaisingMessage,
  handling: decodeHandlingMessage,
  mend: decodeMendMessage,
  landed: decodeLandedMessage,
  poolOfLight: decodePoolOfLightMessage,
  firework: decodeFireworkMessage,
  sensed: decodeSensedMessage,
  tide: decodeTideMessage,
  telegraph: decodeTelegraphMessage,
  budOutcome: decodeBudOutcomeMessage,
  bossMoment: decodeBossMomentMessage,
  notice: decodeNoticeMessage,
  adminSay: decodeAdminSayMessage,
  sessionToken: decodeSessionTokenMessage,
  sessionRevoked: decodeSessionRevokedMessage,
  otherSessions: decodeOtherSessionsMessage,
  otherSessionsRevoked: decodeOtherSessionsRevokedMessage,
};

/**
 * Encodes a message to the JSON text a WebSocket `send` takes. Guards `maxFrameLength` so an
 * abusive frame throws here rather than tripping the receiver's hard close.
 */
export function encodeSomnioMessage(message: SomnioMessage): string {
  const text = JSON.stringify({ tag: message.tag, payload: message.payload });
  const byteCount = utf8ByteLength(text);
  if (byteCount > SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength) {
    throw new OversizedFrameError(byteCount);
  }
  return text;
}

/**
 * Decodes one inbound text frame. Rejected: malformed JSON, a non-object frame, a non-string
 * discriminator, an unknown tag, a known tag whose payload fails validation, and a frame over
 * `maxFrameLength`. The size cap lives here
 * rather than only at the WebSocket layer because the browser `WebSocket` exposes no
 * `maxFrameSize` knob, so the decoder is the one place both peers can enforce it.
 */
export function decodeSomnioMessage(frame: string): SomnioMessage {
  const byteCount = utf8ByteLength(frame);
  if (byteCount > SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength) {
    throw new OversizedFrameError(byteCount);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(frame);
  } catch (cause) {
    throw new WireDecodingError('<frame>', `malformed JSON (${(cause as Error).message})`);
  }

  const container = requireObject(parsed, '<frame>');
  const rawTag = container['tag'];
  if (typeof rawTag !== 'string') {
    throw new WireDecodingError('<frame>.tag', 'expected a string discriminator');
  }
  if (!isSomnioMessageTag(rawTag)) {
    throw new UnrecognizedTagError(rawTag);
  }

  const payloadContainer = requireObject(container['payload'], `<frame>.payload(${rawTag})`);
  const payload = PAYLOAD_DECODERS[rawTag](payloadContainer, rawTag);
  return { tag: rawTag, payload } as SomnioMessage;
}
