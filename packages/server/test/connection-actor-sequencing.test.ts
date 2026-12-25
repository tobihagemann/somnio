import { describe, expect, it } from 'vitest';
import { decodeSomnioMessage, encodeSomnioMessage } from '@somnio/protocol';
import { OUTDOOR_SPACE_ID } from '@somnio/core';
import type { RevokedSessions, SessionRepository } from '@somnio/data';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import type { ConnectionSocket } from '../src/connection/connectionActor.ts';
import { SocketAdmission } from '../src/connection/socketAdmission.ts';
import type { SocketReservation } from '../src/connection/socketAdmission.ts';
import { testLogger } from './support/logger.ts';
import { makeOneSectorWorld } from './support/oneSectorWorld.ts';
import { makeCharacter, makeDoor, makeSector } from './support/sectorFactory.ts';
import { makeStubConnectionDependencies } from './support/stubDependencies.ts';
import { StubCharacterRepository } from './support/stubRepositories.ts';

/** A character repository whose checkpoint write blocks until released. */
class GatedCharacterRepository extends StubCharacterRepository {
  writes = 0;
  private gate: Deferred<void> | undefined;

  hold(): void {
    this.gate = deferred();
  }

  release(): void {
    this.gate?.resolve();
    this.gate = undefined;
  }

  override async persistCheckpoint(): Promise<boolean> {
    this.writes += 1;
    if (this.gate !== undefined) await this.gate.promise;
    return false;
  }
}

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A session repository whose `redeem` blocks until the test releases it, recording each call. */
class GatedSessionRepository implements SessionRepository {
  readonly calls: string[] = [];
  /** When set, every redemption resolves to this account instead of `undefined`. */
  resolveTo: string | undefined;
  private gate: Deferred<void> | undefined;

  hold(): void {
    this.gate = deferred();
  }

  release(): void {
    this.gate?.resolve();
    this.gate = undefined;
  }

  issue(): Promise<never> {
    return Promise.reject(new Error('unused'));
  }

  async redeem(token: string) {
    this.calls.push(token);
    if (this.gate !== undefined) await this.gate.promise;
    if (this.resolveTo === undefined) return undefined;
    return { accountId: this.resolveTo, expiresAt: new Date(Date.now() + 60_000) };
  }

  revoke(): Promise<boolean> {
    return Promise.resolve(false);
  }

  revokeAllAndReissue(): Promise<RevokedSessions> {
    return Promise.resolve({ ended: 0, reissued: undefined });
  }

  countAllExcept(): Promise<number> {
    return Promise.resolve(0);
  }

  deleteExpired(): Promise<number> {
    return Promise.resolve(0);
  }
}

/** A recording socket double: sends, closes, and pause/resume transitions land in one ordered log. */
class RecordingSocket implements ConnectionSocket {
  readonly events: string[] = [];
  /** When set, every send hangs forever: a peer whose receive window never reopens. */
  stallSends = false;
  private messageListener: ((data: string | Uint8Array, isBinary: boolean) => void) | undefined;
  private closeListener: (() => void) | undefined;

  send(frame: string): Promise<void> {
    this.events.push(`send:${decodeSomnioMessage(frame).tag}`);
    return this.stallSends ? new Promise(() => {}) : Promise.resolve();
  }

  close(code: number): void {
    this.events.push(`close:${code}`);
  }

  pause(): void {
    this.events.push('pause');
  }

  resume(): void {
    this.events.push('resume');
  }

  onMessage(listener: (data: string | Uint8Array, isBinary: boolean) => void): void {
    this.messageListener = listener;
  }

  onClose(listener: () => void): void {
    this.closeListener = listener;
  }

  deliver(text: string): void {
    this.messageListener?.(text, false);
  }

  peerClose(): void {
    this.closeListener?.();
  }
}

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('inbound sequencing', () => {
  it('a handler awaiting a deferred repository call is not interleaved with the next frame', async () => {
    const sessions = new GatedSessionRepository();
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(makeStubConnectionDependencies({ sessions }));
    const run = connection.runConnection(socket);
    await settle();

    sessions.hold();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'first' } }));
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'second' } }));
    await settle();
    // The socket was paused for the first handler and the second frame has not reached the repository.
    expect(socket.events).toContain('pause');
    expect(socket.events).not.toContain('resume');
    expect(sessions.calls).toEqual(['first']);

    sessions.release();
    await settle();
    await settle();
    expect(sessions.calls).toEqual(['first', 'second']);
    expect(socket.events.at(-1)).toBe('resume');

    socket.peerClose();
    await run;
  });

  it('frames parsed before the pause are drained in order and the queue is discarded on close', async () => {
    const sessions = new GatedSessionRepository();
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(makeStubConnectionDependencies({ sessions }));
    const run = connection.runConnection(socket);
    await settle();

    sessions.hold();
    for (const token of ['a', 'b', 'c']) {
      socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token } }));
    }
    await settle();
    expect(sessions.calls).toEqual(['a']);
    // The peer goes away while `b` and `c` are still queued: they are dropped, not handled.
    socket.peerClose();
    sessions.release();
    await run;
    expect(sessions.calls).toEqual(['a']);
  });

  /**
   * The peer leaves while a redemption is still awaiting the repository and the redemption then
   * succeeds: the connection's exit path has to outlast the handler, or the join it completes
   * attaches a player nothing can ever detach.
   */
  it('a successful redemption completing after the peer closed leaves no player behind', async () => {
    const sessions = new GatedSessionRepository();
    const socket = new RecordingSocket();
    const world = makeOneSectorWorld({ sessions });
    sessions.resolveTo = world.accountId;
    const connection = new ConnectionActor(world.dependencies);
    const run = connection.runConnection(socket);
    await settle();

    sessions.hold();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'late' } }));
    await settle();
    expect(sessions.calls).toEqual(['late']);
    socket.peerClose();
    let exited = false;
    void run.then(() => {
      exited = true;
    });
    await settle();
    // Not yet: the handler is still in flight.
    expect(exited).toBe(false);

    sessions.release();
    await run;
    expect(connection.state.kind).toBe('awaitingLogin');
    expect(world.dependencies.worldRouter.loggedInPlayerCount()).toBe(0);
    // Detached from the space and the account slot released, not merely a reset actor state.
    expect(world.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)?.snapshotForCheckpoint()).toEqual([]);
    expect(world.dependencies.worldRouter.register(new ConnectionActor(world.dependencies), world.accountId)).toBe(true);
  });

  /**
   * The player leaves the space in the turn the snapshot is taken, so nothing that happens to them
   * during the write is lost from it, and the account stays taken until the write has landed, so a
   * login racing it cannot read the row from before.
   */
  it('a disconnect whose checkpoint write is pending has already left the space and still holds its account', async () => {
    const sessions = new GatedSessionRepository();
    const accountId = crypto.randomUUID();
    sessions.resolveTo = accountId;
    const characters = new GatedCharacterRepository(new Map([[accountId, [makeCharacter({ x: 5, z: 5 }, 'leaver')]]]));
    const dependencies = makeStubConnectionDependencies({ sessions, characters, sectors: [makeSector('A')] });
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(dependencies);
    const run = connection.runConnection(socket);
    await settle();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'ok' } }));
    await settle();
    await settle();
    expect(connection.state.kind).toBe('attached');
    const isRegistered = () => !dependencies.worldRouter.register(new ConnectionActor(dependencies), accountId);

    characters.hold();
    socket.peerClose();
    await settle();
    expect(dependencies.worldRouter.space(OUTDOOR_SPACE_ID)?.snapshotForCheckpoint()).toEqual([]);
    expect(isRegistered()).toBe(true);

    characters.release();
    await run;
    expect(isRegistered()).toBe(false);
  });

  it('a socket closing while Leave Game still writes is cleaned up once that write has landed, and once only', async () => {
    const sessions = new GatedSessionRepository();
    const accountId = crypto.randomUUID();
    sessions.resolveTo = accountId;
    const characters = new GatedCharacterRepository(new Map([[accountId, [makeCharacter({ x: 5, z: 5 }, 'leaver')]]]));
    const dependencies = makeStubConnectionDependencies({ sessions, characters, sectors: [makeSector('A')] });
    const admission = new SocketAdmission({
      perAddressEnabled: false,
      perAddress: 1,
      total: 1,
      authenticatedPerAddress: 1,
      authenticated: 1,
      logger: testLogger(),
    });
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(dependencies, undefined, admission.reserve(undefined) as SocketReservation);
    const run = connection.runConnection(socket);
    await settle();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'ok' } }));
    await settle();
    await settle();
    expect(connection.state.kind).toBe('attached');
    const isRegistered = () => !dependencies.worldRouter.register(new ConnectionActor(dependencies), accountId);

    characters.hold();
    socket.deliver(encodeSomnioMessage({ tag: 'leaveGame', payload: {} }));
    await settle();
    socket.peerClose();
    await settle();
    expect(dependencies.worldRouter.space(OUTDOOR_SPACE_ID)?.snapshotForCheckpoint()).toEqual([]);
    expect(isRegistered()).toBe(true);

    characters.release();
    await run;
    expect(characters.writes).toBe(1);
    expect(isRegistered()).toBe(false);
    // Its places among the sockets and among those choosing are both free again.
    expect((admission.reserve(undefined) as SocketReservation).authenticate()).toBe(true);
  });

  /** The shutdown drain waits for the exit path: the socket receives the 1001 close before the drain resolves. */
  it('a shutdown drain waits for the exit path to close the socket', async () => {
    const sessions = new GatedSessionRepository();
    const socket = new RecordingSocket();
    const world = makeOneSectorWorld({ sessions });
    sessions.resolveTo = world.accountId;
    const connection = new ConnectionActor(world.dependencies);
    const run = connection.runConnection(socket);
    await settle();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'ok' } }));
    await settle();
    await settle();
    expect(connection.state.kind).toBe('attached');

    await connection.drainForShutdown();
    expect(socket.events.at(-1)).toBe('close:1001');
    expect(world.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)?.snapshotForCheckpoint()).toEqual([]);
    await run;
  });

  /**
   * A door transfer arriving while the drain's checkpoint write is pending must not outlive the
   * cleanup: the drain ends the loop first, so the transfer is discarded and one cleanup path
   * detaches whatever space the player is in.
   */
  it('a door transfer racing the shutdown snapshot leaves no player in either space', async () => {
    const sessions = new GatedSessionRepository();
    const accountId = crypto.randomUUID();
    sessions.resolveTo = accountId;
    const characters = new GatedCharacterRepository(new Map([[accountId, [makeCharacter({ x: 10, z: 9.7 }, 'hopper')]]]));
    const dependencies = makeStubConnectionDependencies({
      sessions,
      characters,
      sectors: [
        makeSector('A', makeDoor('inside', { x: 10, z: 10 }, { sector: 'B', door: 'exit' })),
        interiorSector('B', makeDoor('exit', { x: 5, z: 9 }, { sector: 'A', door: 'inside' })),
      ],
    });
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(dependencies);
    const run = connection.runConnection(socket);
    await settle();
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'ok' } }));
    await settle();
    await settle();
    expect(connection.state.kind).toBe('attached');

    characters.hold();
    const drain = connection.drainForShutdown();
    socket.deliver(encodeSomnioMessage({ tag: 'useDoor', payload: { sector: 'A', doorId: 'inside' } }));
    await settle();
    characters.release();
    await drain;
    await run;
    expect(connection.state.kind).toBe('awaitingLogin');
    expect(dependencies.worldRouter.space(OUTDOOR_SPACE_ID)?.snapshotForCheckpoint()).toEqual([]);
    expect(dependencies.worldRouter.space('B')?.snapshotForCheckpoint()).toEqual([]);
  });

  it('a shutdown drain is bounded when the socket never finishes writing', async () => {
    const sessions = new GatedSessionRepository();
    const socket = new RecordingSocket();
    socket.stallSends = true;
    const connection = new ConnectionActor(makeStubConnectionDependencies({ sessions }));
    void connection.runConnection(socket);
    await settle();
    const started = Date.now();
    await connection.drainForShutdown(50);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('a close decision mid-drain ends the loop without resuming the socket', async () => {
    const socket = new RecordingSocket();
    const connection = new ConnectionActor(makeStubConnectionDependencies());
    const run = connection.runConnection(socket);
    await settle();
    socket.deliver('not json');
    socket.deliver(encodeSomnioMessage({ tag: 'redeemSession', payload: { token: 'late' } }));
    await run;
    expect(socket.events).toContain('close:1002');
    expect(socket.events).not.toContain('resume');
  });
});
