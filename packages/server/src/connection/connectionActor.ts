import { setTimeout as delay } from 'node:timers/promises';
import { decodeSomnioMessage, isClientOnlyTag, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Locale, SomnioMessage } from '@somnio/protocol';
import type { RawData, WebSocket } from 'ws';
import { handleCreateCharacter, handleDeleteCharacter, handleListCharacters, handleSelectCharacter } from '../handlers/characters.ts';
import {
  TRANSFER_LOST,
  handleAbandonQuest,
  handleAcceptQuest,
  handleAnswerQuestOffer,
  handleAskGoods,
  handleBuy,
  handleBuyBack,
  handleBuyShelf,
  handleBuyWare,
  handleChooseSpec,
  handleDrag,
  handleDropCoins,
  handleDropItem,
  handleEmote,
  handleEngage,
  handleHandle,
  handleInteract,
  handleEquip,
  handleFollow,
  handleMove,
  handleMoveItem,
  handleOpenChest,
  handlePickUp,
  handlePush,
  handlePutInChest,
  handleRepair,
  handleResetTalents,
  handleSay,
  handleSell,
  handleSetBar,
  handleShareQuest,
  handleSheathe,
  handleSpendTalent,
  handleStand,
  handleSwap,
  handleTakeFromChest,
  handleTakeSeat,
  handleTarget,
  handleTurn,
  handleTurnInQuest,
  handleUnequip,
  handleUseAbility,
  handleUseDoor,
  handleUseItem,
  handleWake,
  stopFollowing,
} from '../handlers/gameplay.ts';
import type { TransferOutcome } from '../handlers/gameplay.ts';
import { handleLogin } from '../handlers/login.ts';
import { handleRegister } from '../handlers/register.ts';
import { handleRedeem, handleRevoke, handleRevokeOthers } from '../handlers/session.ts';
import type { Logger } from '../logging.ts';
import { persistPlayerCheckpoint } from '../world/checkpointWriter.ts';
import type { ConnectionDependencies } from './dependencies.ts';
import { FRAME_KINDS, FRAME_LIMITS } from './frameLimits.ts';
import { ConnectionOutbox } from './outbox.ts';
import type { SocketReservation } from './socketAdmission.ts';

export type ConnectionState =
  { kind: 'awaitingLogin' } | { kind: 'authenticated'; accountId: string } | { kind: 'attached'; entityId: string; spaceId: string; accountId: string };

export type CloseDecision = { kind: 'keepOpen' } | { kind: 'close'; code: number; reason: string };

export const CLOSE_PROTOCOL_ERROR = 1002;
export const CLOSE_GOING_AWAY = 1001;
/** How long the exit path waits for the peer's close reply before terminating the socket. */
const SOCKET_CLOSE_GRACE_MS = 1000;
/** How long a shutdown drain waits for one connection's exit path; the whole shutdown is capped at 15 s. */
const SHUTDOWN_DRAIN_CAP_MS = 5000;
export const CLOSE_POLICY_VIOLATION = 1008;
export const CLOSE_TRY_AGAIN_LATER = 1013;
export const FRAME_VALIDATION_FAILED = 'frame validation failed';
export const LOGIN_TIMED_OUT = 'login timed out';
export const CARD_TIMED_OUT = 'character card timed out';
export const TOO_MANY_CHOOSING = 'too many players choosing a character';
const TOO_MANY_CHOOSING_CLOSE: CloseDecision = { kind: 'close', code: CLOSE_TRY_AGAIN_LATER, reason: TOO_MANY_CHOOSING };

/** The narrow socket surface the actor drives, so tests can hand in a recording double. */
export interface ConnectionSocket {
  send(frame: string): Promise<void>;
  /** Starts the close handshake; a returned promise settles once the socket has closed (bounded). */
  close(code: number, reason: string): void | Promise<void>;
  pause(): void;
  resume(): void;
  onMessage(listener: (data: string | Uint8Array, isBinary: boolean) => void): void;
  onClose(listener: () => void): void;
}

/** `ws` hands a message as a Buffer, a Buffer list, or an ArrayBuffer depending on fragmentation. */
export function rawDataToBuffer(data: RawData): Buffer {
  return Array.isArray(data) ? Buffer.concat(data) : Buffer.isBuffer(data) ? data : Buffer.from(data);
}

export function socketFromWebSocket(ws: WebSocket): ConnectionSocket {
  return {
    send: (frame) =>
      new Promise<void>((resolve, reject) => {
        ws.send(frame, (error) => (error === undefined || error === null ? resolve() : reject(error)));
      }),
    close: (code, reason) => {
      // The close handshake needs the peer's reply frame read, so a paused socket resumes first.
      ws.resume();
      if (ws.readyState === ws.OPEN) ws.close(code, reason);
      // Resolve once the close frame has gone out and the socket closed; a peer that never answers
      // (or a backpressured write) is terminated after the grace so the exit path stays bounded.
      return new Promise<void>((resolve) => {
        if (ws.readyState === ws.CLOSED) {
          resolve();
          return;
        }
        // The terminate ends in the same `close` event, so the promise settles once the
        // socket really is closed rather than when the cut was requested.
        const timer = setTimeout(() => ws.terminate(), SOCKET_CLOSE_GRACE_MS);
        timer.unref();
        ws.once('close', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    },
    pause: () => ws.pause(),
    resume: () => ws.resume(),
    onMessage: (listener) =>
      ws.on('message', (data, isBinary) => {
        const bytes = rawDataToBuffer(data);
        listener(isBinary ? bytes : bytes.toString('utf8'), isBinary);
      }),
    onClose: (listener) => ws.on('close', listener),
  };
}

/**
 * One connection's lifecycle: `awaitingLogin` (hello already on the wire) → `authenticated` once a
 * login or a resume succeeds, while the player chooses a character → `attached` once one joins, and back
 * to `authenticated` as the player leaves the game for the card.
 * Inbound frames are handled strictly one at a time — the socket is paused while a handler runs and
 * resumed after — so a handler that awaits Postgres never interleaves with the next frame, and a
 * client cannot accumulate frames server-side beyond what one TCP chunk holds.
 */
export class ConnectionActor {
  readonly outbox: ConnectionOutbox;
  /** What the per-address budgets count this connection's attempts against; absent, those budgets count nothing. */
  readonly clientAddress: string | undefined;
  state: ConnectionState = { kind: 'awaitingLogin' };
  /**
   * The raw token this connection redeemed or was issued, `revokeOtherSessions`'s replacement included.
   * Held here rather than in `state`, because it outlives the move from `authenticated` to `attached`.
   */
  sessionToken: string | undefined;
  /** The language NPCs speak to this player in, as their login or resume named it. */
  locale: Locale = 'en';
  /**
   * The dreamer this player follows, the leader's session the follow was started with, and the
   * player's own name the leader is told it by. Held here rather than in a space, so a door keeps it.
   */
  following: { leader: ConnectionActor; leaderId: string; name: string } | undefined;
  private readonly dependencies: ConnectionDependencies;
  private readonly logger: Logger;
  /**
   * The slot among sockets not in the world, given up once the player is in the world or the connection
   * has ended, and taken again as the player leaves the world for the card.
   */
  private readonly reservation: SocketReservation | undefined;
  /** The socket being driven, which `cut` closes directly. */
  private socket: ConnectionSocket | undefined;
  /** The login deadline until authentication, then the card's whenever the player is on the card. */
  private deadline: NodeJS.Timeout | undefined;
  private loopEnd: ((decision: CloseDecision | 'peerClosed') => void) | undefined;
  /** Whether the inbound loop has ended, so the connection is on its way out and a frame still waiting for its budget is done with. */
  private loopEnded = false;
  /** The drain running a handler right now; awaited before teardown so a close mid-login cannot outrun it. */
  private inflight: Promise<void> = Promise.resolve();
  /** Resolves once the exit path has finished, so a shutdown drain can wait for it. */
  private readonly exited: Promise<void>;
  private markExited: () => void = () => {};
  private started = false;

  constructor(dependencies: ConnectionDependencies, clientAddress?: string, reservation?: SocketReservation) {
    this.dependencies = dependencies;
    this.clientAddress = clientAddress;
    this.reservation = reservation;
    this.logger = dependencies.logger;
    this.outbox = new ConnectionOutbox(dependencies.outboxHighWatermark, () => this.cut('outbox overflow'));
    this.exited = new Promise((resolve) => {
      this.markExited = resolve;
    });
  }

  /** Drives one gameplay socket from accept to teardown; resolves once the socket is closed. */
  async runConnection(socket: ConnectionSocket): Promise<void> {
    this.started = true;
    try {
      await this.driveConnection(socket);
    } finally {
      // Held until here, so a handler stuck past its socket's close still counts against the caps.
      this.reservation?.release();
      this.markExited();
    }
  }

  private async driveConnection(socket: ConnectionSocket): Promise<void> {
    this.logger.info('connection opened');
    const writer = this.runWriter(socket);
    this.sendHello();
    this.socket = socket;
    const loop = this.runInboundLoop(socket);
    this.armDeadline(this.dependencies.loginDeadlineMs, LOGIN_TIMED_OUT);
    const ended = await loop;
    clearTimeout(this.deadline);
    // A peer close resolves the loop while a handler may still be awaiting Postgres; a join that
    // completed after cleanup would attach a phantom player nothing can detach.
    await this.inflight;
    const attachedAs = this.state.kind === 'attached' ? this.state.spaceId : undefined;
    await this.snapshotAndCleanup(true);
    this.outbox.finish();
    await writer;
    this.logger.info(
      {
        reason: ended === 'peerClosed' ? 'peer closed' : ended.kind === 'keepOpen' ? 'server closed' : ended.reason,
        space: attachedAs,
      },
      'connection closed',
    );
    if (ended === 'peerClosed') return;
    if (ended.kind === 'keepOpen') await socket.close(CLOSE_GOING_AWAY, 'connection closed');
    else await socket.close(ended.code, ended.reason);
  }

  /**
   * Inbound sequencing. Frames `ws` already parsed from one chunk before the pause are held in
   * `pending` and drained in order under the same rule; the queue is discarded on close.
   */
  private runInboundLoop(socket: ConnectionSocket): Promise<CloseDecision | 'peerClosed'> {
    return new Promise((resolve) => {
      const pending: { data: string | Uint8Array; isBinary: boolean }[] = [];
      let draining = false;
      const end = (outcome: CloseDecision | 'peerClosed') => {
        if (this.loopEnded) return;
        this.loopEnded = true;
        pending.length = 0;
        this.loopEnd = undefined;
        resolve(outcome);
      };
      this.loopEnd = end;
      const drain = async () => {
        if (draining || this.loopEnded) return;
        draining = true;
        socket.pause();
        while (!this.loopEnded) {
          const next = pending.shift();
          if (next === undefined) break;
          const decision = await this.handleInbound(next.data, next.isBinary);
          if (decision.kind === 'close') {
            end(decision);
            break;
          }
        }
        draining = false;
        if (!this.loopEnded) socket.resume();
      };
      socket.onMessage((data, isBinary) => {
        if (this.loopEnded) return;
        pending.push({ data, isBinary });
        if (!draining) this.inflight = drain();
      });
      socket.onClose(() => end('peerClosed'));
    });
  }

  private async runWriter(socket: ConnectionSocket): Promise<void> {
    for await (const frame of this.outbox) {
      try {
        await socket.send(frame);
        this.outbox.recordWrite();
      } catch {
        // A rejected send (the peer gone mid-write, or the socket cut) ends the writer; the
        // inbound loop tears the connection down.
        break;
      }
    }
  }

  /**
   * Closes the transport directly, so the close waits neither behind a handler that is still running
   * nor behind a send the peer never reads, and takes no further frame. Ending the loop then runs the
   * exit path, which logs the reason.
   */
  private cut(reason: string): void {
    void this.socket?.close(CLOSE_POLICY_VIOLATION, reason);
    this.loopEnd?.({ kind: 'close', code: CLOSE_POLICY_VIOLATION, reason });
  }

  /**
   * Cuts the connection once `ms` pass, frames or not, replacing any deadline already set.
   * Nothing is set once the loop has ended, so a handler finishing after it leaves no timer behind.
   */
  private armDeadline(ms: number, reason: string): void {
    clearTimeout(this.deadline);
    if (this.loopEnd === undefined) return;
    this.deadline = setTimeout(() => this.cut(reason), ms);
    this.deadline.unref();
  }

  /** An admin kick releases the loop; teardown belongs to `runConnection`'s exit path. */
  disconnectForAdminKick(): void {
    this.loopEnd?.({ kind: 'keepOpen' });
  }

  /**
   * Shutdown drain: end the inbound loop and wait for the exit path — which snapshots after the
   * in-flight handler, broadcasts `leave`, flushes the outbox, and completes the 1001 close
   * handshake — so the server's terminate sweep right after finds nothing left to cut short. A
   * running connection is not snapshotted here: a snapshot taken before the loop ended could be
   * overtaken by a handler (a door transfer) that attaches the player elsewhere after it. The wait
   * is capped so a socket whose writes have stalled cannot hold shutdown short of the terminate
   * that frees it.
   */
  async drainForShutdown(capMs = SHUTDOWN_DRAIN_CAP_MS): Promise<void> {
    if (!this.started) {
      await this.snapshotAndCleanup(true);
      this.outbox.finish();
      return;
    }
    this.loopEnd?.({ kind: 'keepOpen' });
    await Promise.race([this.exited, delay(capMs, undefined, { ref: false })]);
  }

  private async handleInbound(data: string | Uint8Array, isBinary: boolean): Promise<CloseDecision> {
    if (isBinary) return this.protocolErrorClose('binary frames are not part of the wire protocol', 0);
    const text = data as string;
    let decoded: SomnioMessage;
    try {
      decoded = decodeSomnioMessage(text);
    } catch (error) {
      return this.protocolErrorClose(String(error), Buffer.byteLength(text, 'utf8'));
    }
    try {
      return await this.dispatch(decoded);
    } catch (error) {
      this.logger.warn({ error: String(error), frame_size: Buffer.byteLength(text, 'utf8') }, 'decoded frame handler threw');
      return { kind: 'close', code: CLOSE_PROTOCOL_ERROR, reason: FRAME_VALIDATION_FAILED };
    }
  }

  /** The reason can embed attacker-controlled data: the log gets a truncated copy, the wire a fixed one. */
  private protocolErrorClose(reason: string, frameSize: number): CloseDecision {
    this.logger.error({ error: reason.slice(0, 256), frame_size: frameSize }, FRAME_VALIDATION_FAILED);
    return { kind: 'close', code: CLOSE_PROTOCOL_ERROR, reason: FRAME_VALIDATION_FAILED };
  }

  /** The state table: which tags each state accepts; anything else closes 1002. */
  async dispatch(message: SomnioMessage): Promise<CloseDecision> {
    const state = this.state;
    if (state.kind === 'awaitingLogin') {
      switch (message.tag) {
        case 'login':
          return handleLogin(message.payload, this, this.dependencies);
        case 'register':
          await handleRegister(message.payload, this, this.dependencies);
          return { kind: 'keepOpen' };
        // Redemption is an alternative to a password login, so it is accepted only before login.
        case 'redeemSession':
          return handleRedeem(message.payload, this, this.dependencies);
        case 'createCharacter':
        case 'selectCharacter':
        case 'deleteCharacter':
        case 'move':
        case 'clientSay':
        case 'emote':
        case 'stand':
        case 'sheathe':
        case 'takeSeat':
        case 'turn':
        case 'swap':
        case 'push':
        case 'drag':
        case 'follow':
        case 'equip':
        case 'unequip':
        case 'moveItem':
        case 'dropItem':
        case 'dropCoins':
        case 'pickUp':
        case 'useItem':
        case 'interact':
        case 'handle':
        case 'target':
        case 'engage':
        case 'useAbility':
        case 'useDoor':
        case 'acceptQuest':
        case 'turnInQuest':
        case 'abandonQuest':
        case 'shareQuest':
        case 'answerQuestOffer':
        case 'spendTalent':
        case 'resetTalents':
        case 'chooseSpec':
        case 'setBar':
        case 'askGoods':
        case 'buy':
        case 'sell':
        case 'buyBack':
        case 'buyWare':
        case 'repair':
        case 'openChest':
        case 'putInChest':
        case 'takeFromChest':
        case 'buyShelf':
        case 'wake':
        case 'leaveGame':
        case 'revokeSession':
        case 'revokeOtherSessions':
        case 'hello':
        case 'loginResult':
        case 'registerResult':
        case 'characters':
        case 'characterResult':
        case 'enterSpace':
        case 'sector':
        case 'placements':
        case 'entity':
        case 'moves':
        case 'correction':
        case 'doorRefused':
        case 'serverSay':
        case 'energy':
        case 'inventory':
        case 'goods':
        case 'chest':
        case 'loot':
        case 'lootGone':
        case 'leave':
        case 'progression':
        case 'levelUp':
        case 'noExperience':
        case 'fight':
        case 'quests':
        case 'questOffer':
        case 'questShared':
        case 'questShareAnswer':
        case 'bountiesRanOut':
        case 'seenGround':
        case 'condition':
        case 'outfit':
        case 'posture':
        case 'emoted':
        case 'moved':
        case 'held':
        case 'placed':
        case 'followed':
        case 'vitals':
        case 'nearbyVitals':
        case 'threat':
        case 'hunters':
        case 'effects':
        case 'blow':
        case 'blowFlung':
        case 'ability':
        case 'cooldowns':
        case 'raising':
        case 'handling':
        case 'mend':
        case 'landed':
        case 'poolOfLight':
        case 'firework':
        case 'sensed':
        case 'tide':
        case 'telegraph':
        case 'budOutcome':
        case 'bossMoment':
        case 'notice':
        case 'adminSay':
        case 'sessionToken':
        case 'sessionRevoked':
        case 'otherSessions':
        case 'otherSessionsRevoked':
          return this.protocolErrorClose('unexpected tag before login', 0);
      }
    }
    if (state.kind === 'authenticated') {
      this.armDeadline(this.dependencies.cardDeadlineMs, CARD_TIMED_OUT);
      switch (message.tag) {
        case 'createCharacter':
          if (await this.admitInTurn(state.accountId)) await handleCreateCharacter(message.payload, state.accountId, this, this.dependencies);
          return { kind: 'keepOpen' };
        case 'selectCharacter':
          await handleSelectCharacter(message.payload, state.accountId, this, this.dependencies);
          return { kind: 'keepOpen' };
        case 'deleteCharacter':
          if (await this.admitInTurn(state.accountId)) await handleDeleteCharacter(message.payload, state.accountId, this, this.dependencies);
          return { kind: 'keepOpen' };
        // Asked before the client heard that its resume joined no one: the list goes again.
        case 'leaveGame':
          return this.leaveInTurn(state.accountId);
        case 'revokeSession':
          await handleRevoke(message.payload, state.accountId, this, this.dependencies);
          return { kind: 'keepOpen' };
        case 'revokeOtherSessions':
          await handleRevokeOthers(state.accountId, this, this.dependencies);
          return { kind: 'keepOpen' };
        case 'login':
        case 'register':
        case 'redeemSession':
        case 'move':
        case 'clientSay':
        case 'emote':
        case 'stand':
        case 'sheathe':
        case 'takeSeat':
        case 'turn':
        case 'swap':
        case 'push':
        case 'drag':
        case 'follow':
        case 'equip':
        case 'unequip':
        case 'moveItem':
        case 'dropItem':
        case 'dropCoins':
        case 'pickUp':
        case 'useItem':
        case 'interact':
        case 'handle':
        case 'target':
        case 'engage':
        case 'useAbility':
        case 'useDoor':
        case 'acceptQuest':
        case 'turnInQuest':
        case 'abandonQuest':
        case 'shareQuest':
        case 'answerQuestOffer':
        case 'spendTalent':
        case 'resetTalents':
        case 'chooseSpec':
        case 'setBar':
        case 'askGoods':
        case 'buy':
        case 'sell':
        case 'buyBack':
        case 'buyWare':
        case 'repair':
        case 'openChest':
        case 'putInChest':
        case 'takeFromChest':
        case 'buyShelf':
        case 'wake':
        case 'hello':
        case 'loginResult':
        case 'registerResult':
        case 'characters':
        case 'characterResult':
        case 'enterSpace':
        case 'sector':
        case 'placements':
        case 'entity':
        case 'moves':
        case 'correction':
        case 'doorRefused':
        case 'serverSay':
        case 'energy':
        case 'inventory':
        case 'goods':
        case 'chest':
        case 'loot':
        case 'lootGone':
        case 'leave':
        case 'progression':
        case 'levelUp':
        case 'noExperience':
        case 'fight':
        case 'quests':
        case 'questOffer':
        case 'questShared':
        case 'questShareAnswer':
        case 'bountiesRanOut':
        case 'seenGround':
        case 'condition':
        case 'outfit':
        case 'posture':
        case 'emoted':
        case 'moved':
        case 'held':
        case 'placed':
        case 'followed':
        case 'vitals':
        case 'nearbyVitals':
        case 'threat':
        case 'hunters':
        case 'effects':
        case 'blow':
        case 'blowFlung':
        case 'ability':
        case 'cooldowns':
        case 'raising':
        case 'handling':
        case 'mend':
        case 'landed':
        case 'poolOfLight':
        case 'firework':
        case 'sensed':
        case 'tide':
        case 'telegraph':
        case 'budOutcome':
        case 'bossMoment':
        case 'notice':
        case 'adminSay':
        case 'sessionToken':
        case 'sessionRevoked':
        case 'otherSessions':
        case 'otherSessionsRevoked':
          return this.protocolErrorClose('unexpected tag while choosing a character', 0);
      }
    }
    if (message.tag === 'leaveGame') return this.leaveInTurn(state.accountId);
    if (!this.admitFrame(message, state.accountId)) return { kind: 'keepOpen' };
    switch (message.tag) {
      case 'move':
        handleMove(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'clientSay':
        handleSay(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'emote':
        handleEmote(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'stand':
        handleStand(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'sheathe':
        handleSheathe(state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'takeSeat':
        handleTakeSeat(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'turn':
        handleTurn(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'swap':
        handleSwap(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'push':
        handlePush(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'drag':
        handleDrag(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'follow':
        handleFollow(message.payload, state.entityId, state.spaceId, this, this.dependencies);
        return { kind: 'keepOpen' };
      case 'equip':
        handleEquip(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'unequip':
        handleUnequip(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'moveItem':
        handleMoveItem(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'dropItem':
        handleDropItem(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'dropCoins':
        handleDropCoins(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'pickUp':
        handlePickUp(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'useItem':
        handleUseItem(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'interact':
        handleInteract(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'handle':
        handleHandle(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'target':
        handleTarget(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'engage':
        handleEngage(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'useAbility':
        handleUseAbility(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'useDoor':
        return this.applyTransfer(handleUseDoor(message.payload, state.entityId, state.spaceId, this, this.dependencies));
      case 'wake':
        return this.applyTransfer(handleWake(state.entityId, state.spaceId, this, this.dependencies));
      case 'acceptQuest':
        handleAcceptQuest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'turnInQuest':
        handleTurnInQuest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'abandonQuest':
        handleAbandonQuest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'shareQuest':
        handleShareQuest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'answerQuestOffer':
        handleAnswerQuestOffer(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'spendTalent':
        handleSpendTalent(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'resetTalents':
        handleResetTalents(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'chooseSpec':
        handleChooseSpec(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'setBar':
        handleSetBar(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'askGoods':
        handleAskGoods(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'buy':
        handleBuy(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'sell':
        handleSell(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'buyBack':
        handleBuyBack(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'buyWare':
        handleBuyWare(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'repair':
        handleRepair(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'openChest':
        handleOpenChest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'putInChest':
        handlePutInChest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'takeFromChest':
        handleTakeFromChest(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      case 'buyShelf':
        handleBuyShelf(message.payload, state.entityId, state.spaceId, this.dependencies);
        return { kind: 'keepOpen' };
      // Revocation is accepted only once authenticated; the connection's own account scopes the delete.
      case 'revokeSession':
        await handleRevoke(message.payload, state.accountId, this, this.dependencies);
        return { kind: 'keepOpen' };
      case 'revokeOtherSessions':
        await handleRevokeOthers(state.accountId, this, this.dependencies);
        return { kind: 'keepOpen' };
      case 'login':
      case 'register':
      case 'redeemSession':
      case 'createCharacter':
      case 'selectCharacter':
      case 'deleteCharacter':
        return this.protocolErrorClose('login/register/character choice after attach', 0);
      case 'hello':
      case 'loginResult':
      case 'registerResult':
      case 'characters':
      case 'characterResult':
      case 'enterSpace':
      case 'sector':
      case 'placements':
      case 'entity':
      case 'moves':
      case 'correction':
      case 'doorRefused':
      case 'serverSay':
      case 'energy':
      case 'inventory':
      case 'goods':
      case 'chest':
      case 'loot':
      case 'lootGone':
      case 'leave':
      case 'progression':
      case 'levelUp':
      case 'noExperience':
      case 'fight':
      case 'quests':
      case 'questOffer':
      case 'questShared':
      case 'questShareAnswer':
      case 'bountiesRanOut':
      case 'seenGround':
      case 'condition':
      case 'outfit':
      case 'posture':
      case 'emoted':
      case 'moved':
      case 'held':
      case 'placed':
      case 'followed':
      case 'vitals':
      case 'nearbyVitals':
      case 'threat':
      case 'hunters':
      case 'effects':
      case 'blow':
      case 'blowFlung':
      case 'ability':
      case 'cooldowns':
      case 'raising':
      case 'handling':
      case 'mend':
      case 'landed':
      case 'poolOfLight':
      case 'firework':
      case 'sensed':
      case 'tide':
      case 'telegraph':
      case 'budOutcome':
      case 'bossMoment':
      case 'notice':
      case 'adminSay':
      case 'sessionToken':
      case 'sessionRevoked':
      case 'otherSessions':
      case 'otherSessionsRevoked':
        return this.protocolErrorClose('server-only tag from client', 0);
    }
  }

  /**
   * Spends the account's budget for a frame that has one (`FRAME_KINDS`). Past it the frame is
   * dropped, and nobody else hears of it. A dropped move gets no `correction`: the next move
   * accepted is measured from the last one, under the allowance as ever. A dropped `useDoor` is
   * answered `doorRefused`, as a closed door is, which releases the client waiting on it. A
   * `leaveGame` never comes here, since it waits for its budget (`admitInTurn`).
   */
  private admitFrame(message: SomnioMessage, accountId: string): boolean {
    const kind = isClientOnlyTag(message.tag) ? FRAME_KINDS[message.tag] : undefined;
    if (kind === undefined || this.dependencies.frameLimiter.admit(kind, accountId)) return true;
    if (message.tag === 'useDoor') this.outbox.sendEncoded({ tag: 'doorRefused', payload: message.payload }, this.logger);
    return false;
  }

  /**
   * The login deadline gives way to the card's, which each request on the card starts again. The
   * socket trades its place among those not yet logged in for one among those choosing. When those
   * are full nothing changes, and the answer is the close the connection ends with.
   */
  markAuthenticated(accountId: string): CloseDecision {
    if (this.reservation?.authenticate() === false) return TOO_MANY_CHOOSING_CLOSE;
    this.state = { kind: 'authenticated', accountId };
    this.armDeadline(this.dependencies.cardDeadlineMs, CARD_TIMED_OUT);
    return { kind: 'keepOpen' };
  }

  /** A later fall back to `awaitingLogin` restarts no deadline: it happens only on the way out. */
  markAttached(entityId: string, spaceId: string, accountId: string): void {
    this.state = { kind: 'attached', entityId, spaceId, accountId };
    clearTimeout(this.deadline);
    this.reservation?.release();
  }

  /** After a transfer the space the player arrived in must replace the one they left. */
  setAttached(spaceId: string): void {
    if (this.state.kind === 'attached') {
      this.state = { ...this.state, spaceId };
    }
  }

  /**
   * A transfer another dreamer's request made of this one, as a dragger brings them through a door.
   * It is applied as one of their own would be, and one that left them attached nowhere releases the
   * loop as an admin kick does, so the exit path closes the socket.
   */
  carriedTo(outcome: TransferOutcome | typeof TRANSFER_LOST): void {
    if (this.state.kind !== 'attached') return;
    const decision = this.applyTransfer(outcome);
    if (decision.kind === 'close') this.loopEnd?.(decision);
  }

  /** A player a lost transfer left in no space keeps their account until the exit path has let it go. */
  private applyTransfer(outcome: TransferOutcome | typeof TRANSFER_LOST | undefined): CloseDecision {
    if (outcome === TRANSFER_LOST) return { kind: 'close', code: CLOSE_GOING_AWAY, reason: 'connection closed' };
    if (outcome !== undefined) this.setAttached(outcome.spaceId);
    return { kind: 'keepOpen' };
  }

  private sendHello(): void {
    this.outbox.sendEncoded({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } }, this.logger);
  }

  /**
   * Spends the `transfer` budget for a frame answered with the account's characters. One past it is held back
   * rather than dropped, for about one refill, since the client waits before locked screens for the answer.
   * `false` once the connection has ended meanwhile, with nothing spent: the account, and what it earned back,
   * may be the next session's already.
   */
  private async admitInTurn(accountId: string): Promise<boolean> {
    while (!this.loopEnded) {
      if (this.dependencies.frameLimiter.admit('transfer', accountId)) return true;
      await delay(FRAME_LIMITS.transfer.refillMs);
    }
    return false;
  }

  /**
   * Leaves the game once the account's budget admits it. The client has left the world already, but until
   * then the dreamer still stands there: a dragger may take them through a door, and a transfer lost there
   * ends this connection. One sent on the card is answered with the list again.
   */
  private async leaveInTurn(accountId: string): Promise<CloseDecision> {
    if (!(await this.admitInTurn(accountId))) return { kind: 'keepOpen' };
    return this.state.kind === 'attached' ? this.returnToCard(accountId) : this.showCard(accountId);
  }

  /**
   * Out of the world and back on the character card, still logged in. The socket takes a place among
   * those choosing first, and when they are full the answer is the close the exit path hands the
   * player over on, as an authentication's is. The list is read once the player's rows are written,
   * so it shows them as they left.
   */
  private async returnToCard(accountId: string): Promise<CloseDecision> {
    if (this.reservation?.authenticate() === false) return TOO_MANY_CHOOSING_CLOSE;
    stopFollowing(this, this.dependencies);
    await this.leaveWorld(true);
    this.dependencies.worldRouter.characterLeft(accountId);
    const admitted = this.markAuthenticated(accountId);
    return admitted.kind === 'close' ? admitted : this.showCard(accountId);
  }

  /** A player whose list cannot be read has neither the world nor the card, so the connection ends. */
  private async showCard(accountId: string): Promise<CloseDecision> {
    if (await handleListCharacters(accountId, this, this.dependencies)) return { kind: 'keepOpen' };
    return { kind: 'close', code: CLOSE_GOING_AWAY, reason: 'connection closed' };
  }

  /**
   * The space hands the player over in one turn, so nothing that happens there during the write (a
   * strike, a raise) is lost from their snapshot, and the snapshot includes any heal tick that fell
   * due as they left. A save still pending for them is dropped, since this snapshot is newer, and one
   * in flight is waited for before this one is written. A write that fails, one the pool timed out
   * included, is logged. A player a lost transfer left in no space has nothing to hand over, and only
   * the save in flight is waited for.
   */
  private async leaveWorld(leftGame: boolean): Promise<void> {
    const state = this.state;
    if (state.kind !== 'attached') return;
    const handedOver = this.dependencies.worldRouter.space(state.spaceId)?.handOver(state.entityId, leftGame);
    if (handedOver !== undefined) this.dependencies.worldRouter.departed(state.entityId, handedOver.transient);
    await this.dependencies.worldRouter.settleCheckpointSaves(state.entityId);
    if (handedOver === undefined) return;
    await persistPlayerCheckpoint(handedOver.checkpoint, this.dependencies.characters, this.logger, {
      origin: 'disconnect',
      space: state.spaceId,
    });
  }

  /**
   * The account stays registered until the player's snapshot has been written, so a login racing it is
   * answered `alreadyLoggedIn` rather than reading the row from before, or rows a save in flight is
   * about to replace, the chest the account's characters share among them. A write that fails releases
   * the account all the same, so a stalled database holds a dreamer out of the world only as long as
   * the pool's timeouts. A connection still choosing a character has nothing to write. A follow ends
   * first, whatever the state, so the leader is told of a lost transfer's close too.
   */
  private async snapshotAndCleanup(leftGame: boolean): Promise<void> {
    stopFollowing(this, this.dependencies);
    if (this.state.kind === 'awaitingLogin') return;
    const { accountId } = this.state;
    await this.leaveWorld(leftGame);
    this.dependencies.worldRouter.unregister(accountId);
    this.state = { kind: 'awaitingLogin' };
  }
}
