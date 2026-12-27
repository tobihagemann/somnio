import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Placement } from '@somnio/protocol';
import { OUTDOOR_SPACE_ID } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import type { ConnectionDependencies } from '../src/connection/dependencies.ts';
import { completeAuthentication, handleLogin } from '../src/handlers/login.ts';
import { handleRedeem, handleRevoke, handleRevokeOthers } from '../src/handlers/session.ts';
import { emailFor } from './support/characterCard.ts';
import { payloads } from './support/combat.ts';
import { characterResults, collectMessages, loginResults } from './support/frames.ts';
import { recordingLogger } from './support/logger.ts';
import { makeAuthenticatedWorld, makeOneSectorWorld } from './support/oneSectorWorld.ts';
import { makeNPC } from './support/sectorFactory.ts';
import { StubSessionRepository, failingSessionRepository } from './support/stubRepositories.ts';

describe('session token issuance', () => {
  it('a login requesting a session token receives one', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, true, 'en');
    const messages = await collectMessages(connection.outbox);
    expect(messages.map((message) => message.tag)).toContain('loginResult');
    const token = messages.find((message) => message.tag === 'sessionToken');
    expect(token).toBeDefined();
    if (token?.tag === 'sessionToken') {
      expect(sessions.isStored(token.payload.token)).toBe(true);
      expect(token.payload.expiresInSeconds).toBeGreaterThan(0);
    }
  });

  it('a login that did not ask receives no session token', async () => {
    const world = makeOneSectorWorld({ sessions: new StubSessionRepository() });
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, false, 'en');
    const tags = (await collectMessages(connection.outbox)).map((message) => message.tag);
    expect(tags).toContain('loginResult');
    expect(tags).not.toContain('sessionToken');
  });

  it('a failed token issuance still completes the authentication', async () => {
    const world = makeOneSectorWorld({ sessions: failingSessionRepository });
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, true, 'en');
    const tags = (await collectMessages(connection.outbox)).map((message) => message.tag);
    expect(tags).toContain('loginResult');
    expect(tags).not.toContain('sessionToken');
    expect(tags).toContain('characters');
    expect(connection.state.kind).toBe('authenticated');
  });

  it('a resume whose join fails to attach reports the failure and leaves the player choosing', async () => {
    const sessions = new StubSessionRepository();
    // One placement carrying more than `maxFrameLength` of `modelId` makes the `sector` frame's encode throw.
    const oversized: Placement = { id: 'oversized', modelId: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1), x: 1, z: 1, yaw: 0, elevation: 0 };
    const world = makeOneSectorWorld({ sessions, placements: [oversized] });
    const issued = await sessions.issue(world.accountId, 3600);
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: issued.token }, connection, world.dependencies);
    const messages = await collectMessages(connection.outbox);
    expect(messages.map((message) => message.tag)).toEqual(['loginResult', 'otherSessions', 'characterResult', 'characters']);
    expect(characterResults(messages)).toEqual(['failure']);
    expect(connection.state.kind).toBe('authenticated');
  });

  /** The sector directory is operator-supplied, so a persisted space can be absent from the world. */
  it('a character whose saved space the world no longer has joins at the starter spawn', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions, characterSpace: 'Gone' });
    const issued = await sessions.issue(world.accountId, 3600);
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: issued.token }, connection, world.dependencies);
    expect(await collectMessages(connection.outbox)).toContainEqual(
      expect.objectContaining({ tag: 'enterSpace', payload: expect.objectContaining({ spaceId: STARTER_SECTOR }) }),
    );
    expect(connection.state).toMatchObject({ kind: 'attached', spaceId: STARTER_SECTOR });
  });

  it('redeeming a live token joins the character played last', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    const issued = await sessions.issue(world.accountId, 3600);
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: issued.token }, connection, world.dependencies);
    const messages = await collectMessages(connection.outbox);
    expect(loginResults(messages)).toEqual(['ok']);
    // The join is `enterSpace` first and once, and a redeemed session mints no token.
    expect(messages.map((message) => message.tag)).toEqual([
      'loginResult',
      'otherSessions',
      'enterSpace',
      'sector',
      'entity',
      'inventory',
      'energy',
      'progression',
      'quests',
      'seenGround',
      'cooldowns',
    ]);
    expect(sessions.isStored(issued.token)).toBe(true);
  });

  /**
   * NPCs speak to the connection in the language its login or resume names, and in English to one that
   * names none. The connection keeps it for every later join, through a door or on waking.
   */
  const NAMED_LOCALES = [
    [{ locale: 'de' as const }, 'de', 'Willkommen, tester!'],
    [{}, 'en', 'Welcome, tester!'],
  ] as const;
  const GREETER = makeNPC('greeter', { x: 5, z: 6.5 }, { greeting: 'Welcome, $name!' });

  async function greetingHeard(dependencies: ConnectionDependencies, connection: ConnectionActor): Promise<string[]> {
    dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!.step(0.05);
    return payloads(await collectMessages(connection.outbox), 'serverSay').map((line) => line.text);
  }

  it.each(NAMED_LOCALES)('a resume naming %j keeps %s and hears %j', async (named, locale, line) => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions, npcs: [GREETER] });
    const issued = await sessions.issue(world.accountId, 3600);
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: issued.token, ...named }, connection, world.dependencies);
    expect(await greetingHeard(world.dependencies, connection)).toEqual([line]);
    expect(connection.locale).toBe(locale);
  });

  it.each(NAMED_LOCALES)('a login naming %j keeps %s and hears %j once a character joins', async (named, locale, line) => {
    const world = await makeAuthenticatedWorld({ sessions: new StubSessionRepository(), name: 'tester', password: 'hunter2-long', npcs: [GREETER] });
    const connection = new ConnectionActor(world.dependencies);
    await handleLogin({ email: emailFor('tester'), password: 'hunter2-long', ...named }, connection, world.dependencies);
    const [character] = await world.dependencies.characters.findByAccount(world.accountId);
    await connection.dispatch({ tag: 'selectCharacter', payload: { characterId: character!.id } });
    expect(await greetingHeard(world.dependencies, connection)).toEqual([line]);
    expect(connection.locale).toBe(locale);
  });

  it('a redeem that throws answers badCredentials rather than nothing', async () => {
    const world = makeOneSectorWorld({ sessions: failingSessionRepository });
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: 'any' }, connection, world.dependencies);
    expect(loginResults(await collectMessages(connection.outbox))).toEqual(['badCredentials']);
  });

  it('a revoke that throws answers rather than going silent', async () => {
    const world = makeOneSectorWorld({ sessions: failingSessionRepository });
    const connection = new ConnectionActor(world.dependencies);
    connection.markAttached('player', OUTDOOR_SPACE_ID, world.accountId);
    await handleRevoke({ token: 'any' }, world.accountId, connection, world.dependencies);
    expect(await collectMessages(connection.outbox)).toEqual([{ tag: 'sessionRevoked', payload: { revoked: false } }]);
  });

  /** Counted after issuance, so the row this browser is about to hold is not one of the others. */
  it("a remembered login counts the account's other live sessions, not its own or an expired one", async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    sessions.plant('elsewhere', world.accountId, new Date(Date.now() + 60_000));
    sessions.plant('aged', world.accountId, new Date(Date.now() - 60_000));
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, true, 'en');
    expect(await collectMessages(connection.outbox)).toContainEqual({ tag: 'otherSessions', payload: { count: 1 } });
  });

  it('a resume does not count the session it redeemed', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    for (const token of ['redeemed', 'elsewhere']) sessions.plant(token, world.accountId, new Date(Date.now() + 60_000));
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: 'redeemed' }, connection, world.dependencies);
    expect(await collectMessages(connection.outbox)).toContainEqual({ tag: 'otherSessions', payload: { count: 1 } });
  });

  it('a count that throws still completes the authentication, without the frame', async () => {
    const { logger, records } = recordingLogger();
    const world = makeOneSectorWorld({ sessions: failingSessionRepository, logger });
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, false, 'en');
    const tags = (await collectMessages(connection.outbox)).map((message) => message.tag);
    expect(tags).toContain('characters');
    expect(tags).not.toContain('otherSessions');
    expect(records.filter((record) => record['msg'] === 'other sessions count failed')).toMatchObject([{ level: 40 }]);
  });

  /** The token is issued after the account is reserved, and must still reach the connection for its row to be replaced. */
  it('revoking the other sessions after a remembered login replaces the token it was issued, before the answer', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    sessions.plant('elsewhere', world.accountId, new Date(Date.now() + 60_000));
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, true, 'en');
    const issued = connection.sessionToken ?? '';
    expect(sessions.isStored(issued)).toBe(true);
    await handleRevokeOthers(world.accountId, connection, world.dependencies);
    const reissued = connection.sessionToken ?? '';
    expect((await collectMessages(connection.outbox)).slice(-2)).toMatchObject([
      { tag: 'sessionToken', payload: { token: reissued } },
      { tag: 'otherSessionsRevoked', payload: { revoked: true, count: 1 } },
    ]);
    expect(sessions.isStored(reissued)).toBe(true);
    expect(sessions.isStored(issued)).toBe(false);
    expect(sessions.isStored('elsewhere')).toBe(false);
  });

  it('revoking the other sessions after a resume replaces the token redeemed, keeping its expiry', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    for (const token of ['redeemed', 'elsewhere', 'abandoned']) sessions.plant(token, world.accountId, new Date(Date.now() + 60_000));
    const connection = new ConnectionActor(world.dependencies);
    await handleRedeem({ token: 'redeemed' }, connection, world.dependencies);
    await handleRevokeOthers(world.accountId, connection, world.dependencies);
    expect((await collectMessages(connection.outbox)).slice(-2)).toEqual([
      { tag: 'sessionToken', payload: { token: connection.sessionToken, expiresInSeconds: 60 } },
      { tag: 'otherSessionsRevoked', payload: { revoked: true, count: 2 } },
    ]);
    for (const token of ['redeemed', 'elsewhere', 'abandoned']) expect(sessions.isStored(token)).toBe(false);
  });

  it('revoking the other sessions after a login that asked for no token ends them all and hands out none', async () => {
    const sessions = new StubSessionRepository();
    const world = makeOneSectorWorld({ sessions });
    sessions.plant('elsewhere', world.accountId, new Date(Date.now() + 60_000));
    const connection = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, connection, world.dependencies, false, 'en');
    await handleRevokeOthers(world.accountId, connection, world.dependencies);
    expect(sessions.isStored('elsewhere')).toBe(false);
    expect((await collectMessages(connection.outbox)).map((message) => message.tag)).not.toContain('sessionToken');
    expect(connection.sessionToken).toBeUndefined();
  });

  it('a login omitting requestSessionToken is answered without a token', async () => {
    const world = await makeAuthenticatedWorld({ sessions: new StubSessionRepository(), name: 'gated', password: 'hunter2-long' });
    const connection = new ConnectionActor(world.dependencies);
    await handleLogin({ email: emailFor('gated'), password: 'hunter2-long' }, connection, world.dependencies);
    const tags = (await collectMessages(connection.outbox)).map((message) => message.tag);
    expect(tags).toContain('characters');
    expect(tags).not.toContain('sessionToken');
  });

  it('a login setting requestSessionToken is answered with one', async () => {
    const world = await makeAuthenticatedWorld({ sessions: new StubSessionRepository(), name: 'asker', password: 'hunter2-long' });
    const connection = new ConnectionActor(world.dependencies);
    await handleLogin({ email: emailFor('asker'), password: 'hunter2-long', requestSessionToken: true }, connection, world.dependencies);
    const tags = (await collectMessages(connection.outbox)).map((message) => message.tag);
    expect(tags).toEqual(['loginResult', 'sessionToken', 'otherSessions', 'characters']);
  });

  /** Uniform on the wire, specific in the log: the record is the operator's only guessing signal. */
  it('a login with the wrong password answers badCredentials and records a warn naming the account by its id alone', async () => {
    const { logger, records } = recordingLogger();
    const world = await makeAuthenticatedWorld({ sessions: new StubSessionRepository(), name: 'asker', password: 'hunter2-long', logger });
    const connection = new ConnectionActor(world.dependencies);
    await handleLogin({ email: emailFor('asker'), password: 'wrong-password' }, connection, world.dependencies);
    expect(loginResults(await collectMessages(connection.outbox))).toEqual(['badCredentials']);
    const rejected = records.filter((record) => record['msg'] === 'login rejected: bad credentials');
    expect(rejected).toMatchObject([{ level: 40, known_account: true, account_id: world.accountId }]);
    expect(JSON.stringify(records)).not.toContain(emailFor('asker'));
  });

  it('a login for an unknown account records the warn without the submitted string', async () => {
    const { logger, records } = recordingLogger();
    const world = await makeAuthenticatedWorld({ sessions: new StubSessionRepository(), name: 'asker', password: 'hunter2-long', logger });
    const connection = new ConnectionActor(world.dependencies);
    await handleLogin({ email: 'my-secret-pw', password: 'whatever-long' }, connection, world.dependencies);
    expect(loginResults(await collectMessages(connection.outbox))).toEqual(['badCredentials']);
    const rejected = records.filter((record) => record['msg'] === 'login rejected: bad credentials');
    expect(rejected).toMatchObject([{ level: 40, known_account: false }]);
    // Over every record, not only the warn: no path in the handler may write the submitted string.
    expect(JSON.stringify(records)).not.toContain('my-secret-pw');
  });

  it('a second authentication for the same account answers alreadyLoggedIn', async () => {
    const world = makeOneSectorWorld({ sessions: new StubSessionRepository() });
    const first = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, first, world.dependencies, false, 'en');
    const second = new ConnectionActor(world.dependencies);
    await completeAuthentication(world.accountId, second, world.dependencies, false, 'en');
    expect(loginResults(await collectMessages(second.outbox))).toEqual(['alreadyLoggedIn']);
  });
});
