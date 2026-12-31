import { SOMNIO_PROTOCOL_CONSTANTS, utf8ByteLength } from '@somnio/protocol';
import type {
  AbandonQuestMessage,
  AnswerQuestOfferMessage,
  AskGoodsMessage,
  BuyBackMessage,
  BuyMessage,
  BuyShelfMessage,
  BuyWareMessage,
  CarrierQuestMessage,
  ChooseSpecMessage,
  ClientSayMessage,
  DragMessage,
  DropCoinsMessage,
  DropItemMessage,
  EmoteMessage,
  EngageMessage,
  EquipMessage,
  FollowMessage,
  ForcedMoveMessage,
  HandleMessage,
  InteractMessage,
  MoveItemMessage,
  MoveMessage,
  OpenChestMessage,
  PickUpMessage,
  PutInChestMessage,
  RepairMessage,
  ResetTalentsMessage,
  SellMessage,
  SetBarMessage,
  ShareQuestMessage,
  SpendTalentMessage,
  StandMessage,
  TakeFromChestMessage,
  TakeSeatMessage,
  TargetMessage,
  TurnMessage,
  UnequipMessage,
  UseAbilityMessage,
  UseDoorMessage,
  UseItemMessage,
} from '@somnio/protocol';
import { SOMNIO_CONSTANTS, WEAR, doorContains, doorOpenAt, wokenEnergy, wornBy } from '@somnio/core';
import type { ConnectionActor } from '../connection/connectionActor.ts';
import type { ConnectionDependencies } from '../connection/dependencies.ts';
import { counterpartOf, doorIn } from '../sectors/sectorCache.ts';
import { maximaOf } from '../world/spaceActor.ts';
import type { PlayerCheckpoint } from '../world/spaceActor.ts';

/**
 * Where the player stands after a transfer; it must replace the source space on the connection.
 * `arrived` is `false` when they were put back where they came from. `spaceId` alone cannot tell,
 * since a door within one space arrives in the same space.
 */
export interface TransferOutcome {
  spaceId: string;
  arrived: boolean;
}

/**
 * The player left the source space and could be attached nowhere: the connection must not keep
 * pointing at a space that no longer holds them.
 */
export const TRANSFER_LOST = 'lost';

export function handleMove(message: MoveMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleMove(message, entityId);
}

/** An over-cap chat line is dropped silently; the socket stays open. */
export function handleSay(message: ClientSayMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  if (utf8ByteLength(message.text) > SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes) return;
  dependencies.worldRouter.say(spaceId, entityId, message);
}

export function handleEmote(message: EmoteMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleEmote(message.emoteId, entityId);
}

export function handleStand(message: StandMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleStand(message.entry, entityId);
}

export function handleSheathe(entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleSheathe(entityId);
}

export function handleTakeSeat(message: TakeSeatMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleTakeSeat(message.seat, entityId);
}

export function handleTurn(message: TurnMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleTurn(message.quarters, entityId);
}

export function handleSwap(message: ForcedMoveMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleSwap(message.targetId, entityId);
}

export function handlePush(message: ForcedMoveMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handlePush(message.targetId, entityId);
}

export function handleDrag(message: DragMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleDrag(message.on, message.targetId, entityId);
}

/**
 * Starts or stops following. A start the space accepts ends any follow of another leader and tells
 * the new leader. A start for the leader already followed in the same session of theirs, for a
 * leader who follows this session of the sender's, or for one with no session in the world, changes
 * nothing. The follow lives on the connection, so a door keeps it.
 */
export function handleFollow(
  message: FollowMessage,
  entityId: string,
  spaceId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): void {
  const leaderId = message.leaderId;
  if (!message.on || leaderId === undefined) {
    stopFollowing(connection, dependencies);
    return;
  }
  const leader = dependencies.worldRouter.connectionOf(leaderId);
  if (leader === undefined || connection.following?.leader === leader || leader.following?.leader === connection) return;
  const name = dependencies.worldRouter.space(spaceId)?.startFollow(entityId, leaderId);
  if (name === undefined) return;
  stopFollowing(connection, dependencies);
  connection.following = { leader, leaderId, name };
  leader.outbox.sendEncoded({ tag: 'followed', payload: { name, on: true } }, dependencies.logger);
}

/**
 * Ends the connection's follow, telling the leader while the session it was started with is still
 * theirs in the world, so a session the leader came back in never hears of a follow it was not told
 * of. A connection following no one does nothing.
 */
export function stopFollowing(connection: ConnectionActor, dependencies: ConnectionDependencies): void {
  const following = connection.following;
  if (following === undefined) return;
  connection.following = undefined;
  if (dependencies.worldRouter.connectionOf(following.leaderId) !== following.leader) return;
  following.leader.outbox.sendEncoded({ tag: 'followed', payload: { name: following.name, on: false } }, dependencies.logger);
}

export function handleEquip(message: EquipMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleEquip(message.itemId, message.slot, entityId);
}

export function handleUnequip(message: UnequipMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleUnequip(message.slot, entityId);
}

export function handleMoveItem(message: MoveItemMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleMoveItem(message.itemId, message.place, entityId);
}

export function handleDropItem(message: DropItemMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleDropItem(message.itemId, message.heading, entityId);
}

export function handleDropCoins(message: DropCoinsMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleDropCoins(message.amount, message.heading, entityId);
}

export function handlePickUp(message: PickUpMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handlePickUp(message.lootId, entityId);
}

export function handleUseItem(message: UseItemMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleUseItem(message.itemId, entityId);
}

export function handleInteract(message: InteractMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleInteract(message.carrierId, entityId);
}

export function handleHandle(message: HandleMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleHandle(message.thingId, entityId);
}

export function handleTarget(message: TargetMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleTarget(message.targetId, entityId);
}

export function handleEngage(message: EngageMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleEngage(message.on, entityId);
}

export function handleUseAbility(message: UseAbilityMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleUseAbility(message.abilityId, entityId);
}

export function handleAcceptQuest(message: CarrierQuestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleAcceptQuest(message.carrierId, message.questId, entityId);
}

export function handleTurnInQuest(message: CarrierQuestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleTurnInQuest(message.carrierId, message.questId, entityId);
}

export function handleAbandonQuest(message: AbandonQuestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleAbandonQuest(message.questId, entityId);
}

export function handleShareQuest(message: ShareQuestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleShareQuest(message.questId, entityId);
}

export function handleAnswerQuestOffer(message: AnswerQuestOfferMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleAnswerQuestOffer(message.offerId, message.take, entityId);
}

export function handleSpendTalent(message: SpendTalentMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleSpendTalent(message.talentId, entityId);
}

export function handleResetTalents(message: ResetTalentsMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleResetTalents(message.carrierId, entityId);
}

export function handleChooseSpec(message: ChooseSpecMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleChooseSpec(message.carrierId, message.spec, entityId);
}

export function handleSetBar(message: SetBarMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleSetBar(message.places, entityId);
}

export function handleAskGoods(message: AskGoodsMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleAskGoods(message.carrierId, entityId);
}

export function handleBuy(message: BuyMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleBuy(message.carrierId, message.itemId, entityId);
}

export function handleSell(message: SellMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleSell(message.carrierId, message.itemId, entityId);
}

export function handleBuyBack(message: BuyBackMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleBuyBack(message.carrierId, message.itemId, entityId);
}

export function handleBuyWare(message: BuyWareMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleBuyWare(message.carrierId, message.baseId, message.count, entityId);
}

export function handleRepair(message: RepairMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleRepair(message.carrierId, message.itemId, entityId);
}

export function handleOpenChest(message: OpenChestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleOpenChest(message.carrierId, entityId);
}

export function handlePutInChest(message: PutInChestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handlePutInChest(message.carrierId, message.itemId, message.shelf, message.place, entityId);
}

export function handleTakeFromChest(message: TakeFromChestMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleTakeFromChest(message.carrierId, message.itemId, message.place, entityId);
}

export function handleBuyShelf(message: BuyShelfMessage, entityId: string, spaceId: string, dependencies: ConnectionDependencies): void {
  dependencies.worldRouter.space(spaceId)?.handleBuyShelf(message.carrierId, message.shelf, entityId);
}

/**
 * Moves a player from one space to where `arrive` places them, with `enterSpace` first in what they
 * are sent. The source hands the player over before the attach, so any heal tick due as they leave
 * arrives with them, and a failed attach puts them back where they came from, as they left. The
 * effects and cooldowns the source hands back go with the player either way. The restoring
 * `enterSpace` is what releases a client waiting on the transfer. If even the restore fails, the
 * loss is reported so the actor closes. `door` names the door taken on the `leave` everyone in the source is sent.
 */
function transferPlayer(
  entityId: string,
  spaceId: string,
  arrive: (player: PlayerCheckpoint) => PlayerCheckpoint,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
  door?: UseDoorMessage,
): TransferOutcome | typeof TRANSFER_LOST {
  const logger = dependencies.logger;
  const oldSpace = dependencies.worldRouter.space(spaceId)!;
  const worldSeconds = dependencies.worldClock.currentWorldSeconds();
  const { checkpoint, transient } = oldSpace.handOver(entityId, false, door)!;
  const { character: moved, inventory } = arrive(checkpoint);
  try {
    dependencies.worldRouter.space(moved.space)!.attach(moved, inventory, connection.outbox, worldSeconds, connection.locale, transient);
    return { spaceId: moved.space, arrived: true };
  } catch (error) {
    logger.error({ error: String(error), space: moved.space }, 'failed to attach after transfer');
    try {
      oldSpace.attach(checkpoint.character, checkpoint.inventory, connection.outbox, worldSeconds, connection.locale, transient);
      return { spaceId, arrived: false };
    } catch (restoreError) {
      logger.error({ error: String(restoreError), space: spaceId }, 'failed to restore after transfer');
      return TRANSFER_LOST;
    }
  }
}

/**
 * The door transfer. `undefined` leaves the player where they are. It comes with a `doorRefused`
 * when the player's space has no such door, the player stands outside its trigger or lies fallen,
 * or the door opens only at night and the sun is up. It comes silently when the source space or the
 * player's slot is gone. `TRANSFER_LOST` means the player is attached nowhere.
 * The player arrives in front of the counterpart door, facing away from it, whoever already
 * stands there: an overlapping pair can always separate. A fallen dreamer they drag comes along
 * (`bringHeldThrough`).
 */
export function handleUseDoor(
  message: UseDoorMessage,
  entityId: string,
  spaceId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): TransferOutcome | typeof TRANSFER_LOST | undefined {
  const world = dependencies.worldRouter.world;
  const oldSpace = dependencies.worldRouter.space(spaceId);
  const position = oldSpace?.positionOf(entityId);
  if (oldSpace === undefined || position === undefined) return undefined;
  const source = doorIn(world, spaceId, message.sector, message.doorId);
  if (
    source === undefined ||
    oldSpace.isFallen(entityId) ||
    !doorContains(source.resolved, position, SOMNIO_CONSTANTS.doorUseSlack) ||
    !doorOpenAt(source.door, dependencies.worldClock.currentWorldSeconds())
  ) {
    connection.outbox.sendEncoded({ tag: 'doorRefused', payload: { sector: message.sector, doorId: message.doorId } }, dependencies.logger);
    return undefined;
  }
  const { spaceId: newSpaceId, resolved: arrival } = counterpartOf(world, source.door);
  const arrive = ({ character, inventory }: PlayerCheckpoint): PlayerCheckpoint => ({
    character: { ...character, space: newSpaceId, position: arrival.arrival, facing: arrival.facing },
    inventory,
  });
  const door = { sector: message.sector, doorId: message.doorId };
  // Read before the transfer, since the dragger's leaving lets go of the body.
  const heldId = oldSpace.holdOf(entityId);
  const outcome = transferPlayer(entityId, spaceId, arrive, connection, dependencies, door);
  if (heldId !== undefined && outcome !== TRANSFER_LOST && outcome.arrived) bringHeldThrough(heldId, entityId, spaceId, arrive, door, dependencies);
  return outcome;
}

/**
 * Brings the fallen dreamer a dragger held through the door after them, to the same point, where
 * the dragger takes hold again, their `leave` naming the same door. It spends none of the fallen
 * dreamer's door budget. A dreamer the dragger's leaving raised, or who is gone from the space,
 * stays where they are. When the fallen dreamer is put back where they lay, or is lost, the dragger
 * goes on alone.
 */
function bringHeldThrough(
  heldId: string,
  holderId: string,
  spaceId: string,
  arrive: (player: PlayerCheckpoint) => PlayerCheckpoint,
  door: UseDoorMessage,
  dependencies: ConnectionDependencies,
): void {
  const connection = dependencies.worldRouter.connectionOf(heldId);
  if (connection === undefined || !dependencies.worldRouter.space(spaceId)!.isFallen(heldId)) return;
  const outcome = transferPlayer(heldId, spaceId, arrive, connection, dependencies, door);
  connection.carriedTo(outcome);
  if (outcome !== TRANSFER_LOST && outcome.arrived) dependencies.worldRouter.space(outcome.spaceId)!.takeHoldAfterDoor(holderId, heldId);
}

/**
 * Giving up: a fallen dreamer wakes at the world's wake-point with every pool at their people's
 * share of its maximum (`wokenEnergy`), in gear giving up has worn further (`WEAR.giveUp`), which
 * gives the maxima. A wake that fails wears nothing.
 * `undefined` leaves the player where they are, which is all a standing dreamer's `wake` does.
 */
export function handleWake(
  entityId: string,
  spaceId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): TransferOutcome | typeof TRANSFER_LOST | undefined {
  const world = dependencies.worldRouter.world;
  const oldSpace = dependencies.worldRouter.space(spaceId);
  if (oldSpace === undefined || !oldSpace.isFallen(entityId)) return undefined;
  const wake = ({ character, inventory }: PlayerCheckpoint): PlayerCheckpoint => {
    const worn = wornBy(inventory, WEAR.giveUp);
    const energy = wokenEnergy({ ...character.energy, ...maximaOf(character, worn) }, character.people);
    return { character: { ...character, ...world.wakeSpawn, energy }, inventory: worn };
  };
  return transferPlayer(entityId, spaceId, wake, connection, dependencies);
}
