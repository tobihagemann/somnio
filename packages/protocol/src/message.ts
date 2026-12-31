import type {
  AbilityMessage,
  AdminSayMessage,
  AbandonQuestMessage,
  AnswerQuestOfferMessage,
  AskGoodsMessage,
  BountiesRanOutMessage,
  BlowFlungMessage,
  BlowMessage,
  BuyBackMessage,
  BuyMessage,
  BuyShelfMessage,
  BuyWareMessage,
  CharacterResultMessage,
  CharactersMessage,
  ChestMessage,
  ClientSayMessage,
  CarrierQuestMessage,
  ChooseSpecMessage,
  ConditionMessage,
  CooldownsMessage,
  CorrectionMessage,
  CreateCharacterMessage,
  DeleteCharacterMessage,
  DoorRefusedMessage,
  DragMessage,
  DropCoinsMessage,
  DropItemMessage,
  EffectsMessage,
  EmotedMessage,
  EmoteMessage,
  EmptyMessage,
  Energy,
  EngageMessage,
  EnterSpaceMessage,
  EntityMessage,
  EquipMessage,
  FollowedMessage,
  FollowMessage,
  ForcedMoveMessage,
  HandleMessage,
  HandlingMessage,
  HeldMessage,
  HelloMessage,
  InteractMessage,
  InventoryMessage,
  LeaveMessage,
  LevelUpMessage,
  LoginMessage,
  LoginResultMessage,
  LootGoneMessage,
  LootMessage,
  QuestOfferMessage,
  QuestShareAnswerMessage,
  QuestSharedMessage,
  QuestsMessage,
  LandedMessage,
  MendMessage,
  PoolOfLightMessage,
  MoveItemMessage,
  MoveMessage,
  MovedMessage,
  MovesMessage,
  NoExperienceMessage,
  FightMessage,
  FireworkMessage,
  GoodsMessage,
  HuntersMessage,
  NearbyVitalsMessage,
  NoticeMessage,
  OpenChestMessage,
  OtherSessionsMessage,
  OtherSessionsRevokedMessage,
  OutfitMessage,
  PickUpMessage,
  PlacedMessage,
  PostureMessage,
  ProgressionMessage,
  PutInChestMessage,
  RaisingMessage,
  RedeemSessionMessage,
  RegisterMessage,
  RegisterResultMessage,
  RepairMessage,
  ResetTalentsMessage,
  RevokeSessionMessage,
  SayMessage,
  SectorMessage,
  SeenGroundMessage,
  PlacementsMessage,
  SelectCharacterMessage,
  SellMessage,
  SetBarMessage,
  SensedMessage,
  SessionRevokedMessage,
  SessionTokenMessage,
  ShareQuestMessage,
  SpendTalentMessage,
  StandMessage,
  TakeFromChestMessage,
  TakeSeatMessage,
  TargetMessage,
  TelegraphMessage,
  TideMessage,
  ThreatMessage,
  BudOutcomeMessage,
  BossMomentMessage,
  TurnMessage,
  UnequipMessage,
  UseAbilityMessage,
  UseDoorMessage,
  UseItemMessage,
  VitalsMessage,
} from './payloads.ts';
import { isClientOnlyTag } from './tags.ts';
import type { ClientToServerTag } from './tags.ts';

/**
 * `tag` is the discriminator and `payload` carries the struct, matching the
 * `{"tag":"<verb>","payload":{...}}` frame shape exactly.
 */
export type SomnioMessage =
  | { tag: 'login'; payload: LoginMessage }
  | { tag: 'register'; payload: RegisterMessage }
  | { tag: 'createCharacter'; payload: CreateCharacterMessage }
  | { tag: 'selectCharacter'; payload: SelectCharacterMessage }
  | { tag: 'deleteCharacter'; payload: DeleteCharacterMessage }
  | { tag: 'move'; payload: MoveMessage }
  | { tag: 'clientSay'; payload: ClientSayMessage }
  | { tag: 'emote'; payload: EmoteMessage }
  | { tag: 'stand'; payload: StandMessage }
  | { tag: 'sheathe'; payload: EmptyMessage }
  | { tag: 'takeSeat'; payload: TakeSeatMessage }
  | { tag: 'turn'; payload: TurnMessage }
  | { tag: 'swap'; payload: ForcedMoveMessage }
  | { tag: 'push'; payload: ForcedMoveMessage }
  | { tag: 'drag'; payload: DragMessage }
  | { tag: 'follow'; payload: FollowMessage }
  | { tag: 'equip'; payload: EquipMessage }
  | { tag: 'unequip'; payload: UnequipMessage }
  | { tag: 'moveItem'; payload: MoveItemMessage }
  | { tag: 'dropItem'; payload: DropItemMessage }
  | { tag: 'dropCoins'; payload: DropCoinsMessage }
  | { tag: 'pickUp'; payload: PickUpMessage }
  | { tag: 'useItem'; payload: UseItemMessage }
  | { tag: 'interact'; payload: InteractMessage }
  | { tag: 'handle'; payload: HandleMessage }
  | { tag: 'target'; payload: TargetMessage }
  | { tag: 'engage'; payload: EngageMessage }
  | { tag: 'useAbility'; payload: UseAbilityMessage }
  | { tag: 'useDoor'; payload: UseDoorMessage }
  | { tag: 'acceptQuest'; payload: CarrierQuestMessage }
  | { tag: 'turnInQuest'; payload: CarrierQuestMessage }
  | { tag: 'abandonQuest'; payload: AbandonQuestMessage }
  | { tag: 'shareQuest'; payload: ShareQuestMessage }
  | { tag: 'answerQuestOffer'; payload: AnswerQuestOfferMessage }
  | { tag: 'spendTalent'; payload: SpendTalentMessage }
  | { tag: 'resetTalents'; payload: ResetTalentsMessage }
  | { tag: 'chooseSpec'; payload: ChooseSpecMessage }
  | { tag: 'setBar'; payload: SetBarMessage }
  | { tag: 'askGoods'; payload: AskGoodsMessage }
  | { tag: 'buy'; payload: BuyMessage }
  | { tag: 'sell'; payload: SellMessage }
  | { tag: 'buyBack'; payload: BuyBackMessage }
  | { tag: 'buyWare'; payload: BuyWareMessage }
  | { tag: 'repair'; payload: RepairMessage }
  | { tag: 'openChest'; payload: OpenChestMessage }
  | { tag: 'putInChest'; payload: PutInChestMessage }
  | { tag: 'takeFromChest'; payload: TakeFromChestMessage }
  | { tag: 'buyShelf'; payload: BuyShelfMessage }
  | { tag: 'wake'; payload: EmptyMessage }
  | { tag: 'leaveGame'; payload: EmptyMessage }
  | { tag: 'redeemSession'; payload: RedeemSessionMessage }
  | { tag: 'revokeSession'; payload: RevokeSessionMessage }
  | { tag: 'revokeOtherSessions'; payload: EmptyMessage }
  | { tag: 'hello'; payload: HelloMessage }
  | { tag: 'loginResult'; payload: LoginResultMessage }
  | { tag: 'registerResult'; payload: RegisterResultMessage }
  | { tag: 'characters'; payload: CharactersMessage }
  | { tag: 'characterResult'; payload: CharacterResultMessage }
  | { tag: 'enterSpace'; payload: EnterSpaceMessage }
  | { tag: 'sector'; payload: SectorMessage }
  | { tag: 'placements'; payload: PlacementsMessage }
  | { tag: 'entity'; payload: EntityMessage }
  | { tag: 'moves'; payload: MovesMessage }
  | { tag: 'correction'; payload: CorrectionMessage }
  | { tag: 'doorRefused'; payload: DoorRefusedMessage }
  | { tag: 'serverSay'; payload: SayMessage }
  | { tag: 'energy'; payload: Energy }
  | { tag: 'inventory'; payload: InventoryMessage }
  | { tag: 'goods'; payload: GoodsMessage }
  | { tag: 'chest'; payload: ChestMessage }
  | { tag: 'loot'; payload: LootMessage }
  | { tag: 'lootGone'; payload: LootGoneMessage }
  | { tag: 'leave'; payload: LeaveMessage }
  | { tag: 'progression'; payload: ProgressionMessage }
  | { tag: 'levelUp'; payload: LevelUpMessage }
  | { tag: 'noExperience'; payload: NoExperienceMessage }
  | { tag: 'fight'; payload: FightMessage }
  | { tag: 'quests'; payload: QuestsMessage }
  | { tag: 'questOffer'; payload: QuestOfferMessage }
  | { tag: 'questShared'; payload: QuestSharedMessage }
  | { tag: 'questShareAnswer'; payload: QuestShareAnswerMessage }
  | { tag: 'bountiesRanOut'; payload: BountiesRanOutMessage }
  | { tag: 'seenGround'; payload: SeenGroundMessage }
  | { tag: 'condition'; payload: ConditionMessage }
  | { tag: 'outfit'; payload: OutfitMessage }
  | { tag: 'posture'; payload: PostureMessage }
  | { tag: 'emoted'; payload: EmotedMessage }
  | { tag: 'moved'; payload: MovedMessage }
  | { tag: 'held'; payload: HeldMessage }
  | { tag: 'placed'; payload: PlacedMessage }
  | { tag: 'followed'; payload: FollowedMessage }
  | { tag: 'vitals'; payload: VitalsMessage }
  | { tag: 'nearbyVitals'; payload: NearbyVitalsMessage }
  | { tag: 'threat'; payload: ThreatMessage }
  | { tag: 'hunters'; payload: HuntersMessage }
  | { tag: 'effects'; payload: EffectsMessage }
  | { tag: 'blow'; payload: BlowMessage }
  | { tag: 'blowFlung'; payload: BlowFlungMessage }
  | { tag: 'ability'; payload: AbilityMessage }
  | { tag: 'cooldowns'; payload: CooldownsMessage }
  | { tag: 'raising'; payload: RaisingMessage }
  | { tag: 'handling'; payload: HandlingMessage }
  | { tag: 'mend'; payload: MendMessage }
  | { tag: 'landed'; payload: LandedMessage }
  | { tag: 'poolOfLight'; payload: PoolOfLightMessage }
  | { tag: 'firework'; payload: FireworkMessage }
  | { tag: 'sensed'; payload: SensedMessage }
  | { tag: 'tide'; payload: TideMessage }
  | { tag: 'telegraph'; payload: TelegraphMessage }
  | { tag: 'budOutcome'; payload: BudOutcomeMessage }
  | { tag: 'bossMoment'; payload: BossMomentMessage }
  | { tag: 'notice'; payload: NoticeMessage }
  | { tag: 'adminSay'; payload: AdminSayMessage }
  | { tag: 'sessionToken'; payload: SessionTokenMessage }
  | { tag: 'sessionRevoked'; payload: SessionRevokedMessage }
  | { tag: 'otherSessions'; payload: OtherSessionsMessage }
  | { tag: 'otherSessionsRevoked'; payload: OtherSessionsRevokedMessage };

/**
 * Direction check that narrows the **message**, not just its tag. A predicate over
 * `message.tag` alone leaves `message` un-narrowed, so the dispatcher's `never` exhaustiveness
 * guard would still see the client-only variants and fail to compile.
 */
export function isClientOnlyMessage(message: SomnioMessage): message is Extract<SomnioMessage, { tag: ClientToServerTag }> {
  return isClientOnlyTag(message.tag);
}

/**
 * Compile-time exhaustiveness guard. A TypeScript `switch` silently ignores an unhandled case
 * unless the default branch is typed `never`, so every dispatcher over this union routes its
 * default here.
 */
export function assertNever(value: never, context: string): never {
  throw new Error(`${context}: unhandled case ${JSON.stringify(value)}`);
}
