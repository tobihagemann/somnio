import { describe, expect, it } from 'vitest';
import { OUTDOOR_SPACE_ID } from '@somnio/core';
import type { Character } from '@somnio/core';
import type { SomnioMessage } from '@somnio/protocol';
import { AttemptLimiter } from '../src/connection/attemptLimiter.ts';
import { CLOSE_GOING_AWAY, CLOSE_TRY_AGAIN_LATER, ConnectionActor, TOO_MANY_CHOOSING } from '../src/connection/connectionActor.ts';
import { FRAME_BUDGETS, FRAME_LIMITS } from '../src/connection/frameLimits.ts';
import { SocketAdmission } from '../src/connection/socketAdmission.ts';
import type { SocketReservation } from '../src/connection/socketAdmission.ts';
import { TRANSFER_LOST } from '../src/handlers/gameplay.ts';
import { completeAuthentication } from '../src/handlers/login.ts';
import { payloads } from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { testLogger } from './support/logger.ts';
import { attachPlayer, makeCharacter, makeSector } from './support/sectorFactory.ts';
import { makeStubConnectionDependencies } from './support/stubDependencies.ts';
import { RepositoryFailure, StubCharacterRepository } from './support/stubRepositories.ts';

const LEAVE: SomnioMessage = { tag: 'leaveGame', payload: {} };

/** Notes each checkpoint as its write lands, holding it back while `held`, and each read of the account's characters. */
class NotingCharacterRepository extends StubCharacterRepository {
  readonly log: string[] = [];
  held: Promise<void> = Promise.resolve();
  unreadable = false;

  override async persistCheckpoint(): Promise<boolean> {
    await this.held;
    this.log.push('written');
    return true;
  }

  override findByAccount(accountId: string): Promise<Character[]> {
    this.log.push('read');
    return this.unreadable ? Promise.reject(new RepositoryFailure()) : super.findByAccount(accountId);
  }
}

/** An account with two dreamers in a one-sector world, on a connection playing the first, and a bystander beside them, under the frame budgets. */
async function playing(authenticated = 8) {
  const accountId = crypto.randomUUID();
  const [ida, ada] = [makeCharacter({ x: 5, z: 5 }, 'ida'), makeCharacter({ x: 6, z: 6 }, 'ada')];
  const characters = new NotingCharacterRepository(new Map([[accountId, [ida, ada]]]));
  const clock = { ms: 0 };
  const frameLimiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
  const dependencies = makeStubConnectionDependencies({ sectors: [makeSector('A')], characters, frameLimiter });
  const space = dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!;
  const bystander = recordingOutbox();
  attachPlayer(space, { x: 7, z: 5 }, 'bystander', { outbox: bystander.outbox });
  const admission = new SocketAdmission({ perAddressEnabled: false, perAddress: 1, total: 8, authenticatedPerAddress: 8, authenticated, logger: testLogger() });
  const connection = new ConnectionActor(dependencies, undefined, admission.reserve(undefined) as SocketReservation);
  await completeAuthentication(accountId, connection, dependencies, false, 'en');
  const play = (character: Character) => connection.dispatch({ tag: 'selectCharacter', payload: { characterId: character.id } });
  await play(ida);
  characters.log.length = 0;
  bystander.sent.length = 0;
  /** Spends the budget doors and leaving share, down to nothing. */
  const spendTransfers = () => {
    for (let spent = 0; spent < FRAME_LIMITS.transfer.burst; spent += 1) expect(frameLimiter.admit('transfer', accountId)).toBe(true);
  };
  return { accountId, admission, frameLimiter, ada, bystander, characters, clock, connection, dependencies, ida, play, space, spendTransfers };
}

describe('leaving the game', () => {
  it('takes the dreamer out of the world and answers with the list, on a connection still logged in that plays another', async () => {
    const p = await playing();
    expect(await p.connection.dispatch(LEAVE)).toEqual({ kind: 'keepOpen' });
    expect(p.connection.state).toEqual({ kind: 'authenticated', accountId: p.accountId });
    expect(p.space.snapshotForPlayer(p.ida.id)).toBeUndefined();
    expect(payloads(p.bystander.sent, 'leave')).toEqual([{ entityId: p.ida.id, leftGame: true }]);
    expect(p.dependencies.worldRouter.connectionOf(p.ida.id)).toBeUndefined();
    expect(p.dependencies.worldRouter.register(new ConnectionActor(p.dependencies), p.accountId)).toBe(false);

    await p.play(p.ada);
    expect(p.connection.state).toMatchObject({ kind: 'attached', entityId: p.ada.id });
    const sent = await collectMessages(p.connection.outbox);
    expect(sent.flatMap((message) => (message.tag === 'characters' || message.tag === 'enterSpace' ? [message.tag] : []))).toEqual([
      'characters',
      'enterSpace',
      'characters',
      'enterSpace',
    ]);
  });

  it('reads the list only once the dreamer left behind is written, so it shows them as they left', async () => {
    const p = await playing();
    let land!: () => void;
    p.characters.held = new Promise((resolve) => (land = resolve));
    const left = p.connection.dispatch(LEAVE);
    await new Promise((resolve) => setImmediate(resolve));
    expect(p.characters.log).toEqual([]);
    land();
    await left;
    expect(p.characters.log).toEqual(['written', 'read']);
  });

  it('ends the connection with the dreamer still in the world for its exit path when the card has no room', async () => {
    const p = await playing(1);
    const other = p.admission.reserve(undefined) as SocketReservation;
    expect(other.authenticate()).toBe(true);
    expect(await p.connection.dispatch(LEAVE)).toEqual({ kind: 'close', code: CLOSE_TRY_AGAIN_LATER, reason: TOO_MANY_CHOOSING });
    expect(p.space.snapshotForPlayer(p.ida.id)).toBeDefined();
    await p.connection.drainForShutdown();
    expect(p.characters.log).toEqual(['written']);
    expect(p.space.snapshotForPlayer(p.ida.id)).toBeUndefined();
  });

  it('ends the connection when the list cannot be read', async () => {
    const p = await playing();
    p.characters.unreadable = true;
    expect(await p.connection.dispatch(LEAVE)).toMatchObject({ kind: 'close', code: CLOSE_GOING_AWAY });
    expect(p.characters.log).toEqual(['written', 'read']);
  });

  /** The player's screens are locked from the press until the list comes, so a request dropped would leave them there for good. */
  it('waits for its turn past the budget it shares with doors, and is then answered like any other', async () => {
    const p = await playing();
    p.spendTransfers();
    const left = p.connection.dispatch(LEAVE);
    await new Promise((resolve) => setImmediate(resolve));
    expect(p.space.snapshotForPlayer(p.ida.id)).toBeDefined();
    p.clock.ms += FRAME_LIMITS.transfer.refillMs;
    expect(await left).toEqual({ kind: 'keepOpen' });
    expect(p.connection.state.kind).toBe('authenticated');
    expect(p.characters.log).toEqual(['written', 'read']);
  });

  it('leaves an account released meanwhile, as a dragger loses the dreamer in a door, to whoever logs in next', async () => {
    const p = await playing();
    p.spendTransfers();
    const left = p.connection.dispatch(LEAVE);
    p.connection.carriedTo(TRANSFER_LOST);
    expect(p.dependencies.worldRouter.register(new ConnectionActor(p.dependencies), p.accountId)).toBe(true);
    p.clock.ms += FRAME_LIMITS.transfer.refillMs;
    expect(await left).toEqual({ kind: 'keepOpen' });
    expect(p.connection.state.kind).toBe('awaitingLogin');
    // The one door earned back meanwhile is still the new session's to take.
    expect(p.frameLimiter.admit('transfer', p.accountId)).toBe(true);
    await p.connection.drainForShutdown();
    expect(p.dependencies.worldRouter.register(new ConnectionActor(p.dependencies), p.accountId)).toBe(false);
  });

  /** A browser that resumed asks before it hears whether its last dreamer joined. */
  it('answers with the list again on the card', async () => {
    const p = await playing();
    await p.connection.dispatch(LEAVE);
    p.characters.log.length = 0;
    expect(await p.connection.dispatch(LEAVE)).toEqual({ kind: 'keepOpen' });
    expect(p.characters.log).toEqual(['read']);
    expect(p.connection.state.kind).toBe('authenticated');
  });
});
