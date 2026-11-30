import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decodeAdminResponse, encodeAdminRequest } from '@somnio/protocol';
import type { AdminRequest, AdminResponse } from '@somnio/protocol';
import { CLOSE_GOING_AWAY } from '../../src/connection/connectionActor.ts';
import { TestClient, bearer } from '../support/liveServer.ts';
import { TEST_ADMIN_TOKEN, TEST_SERVER_VERSION, bootTestServer, joinFreshPlayer, pollUntil, startDatabase, uniqueName } from './support/harness.ts';
import type { DatabaseHarness, TestServer } from './support/harness.ts';

/** 2026-12-01T00:18Z, which the world clock reads as year 500, the first day of the first month, 07:12:00. */
const WALL_MS = Date.UTC(2026, 11, 1, 0, 18);

let harness: DatabaseHarness;
let server: TestServer;

beforeAll(async () => {
  harness = await startDatabase();
  // A single-digit hour, so the formatting case sees it zero-padded.
  server = await bootTestServer(harness.url, { wallNow: () => WALL_MS });
});
afterAll(async () => {
  await server.stop();
  await harness.stop();
});

async function admin(): Promise<TestClient> {
  return TestClient.open(server.adminUrl, bearer(TEST_ADMIN_TOKEN));
}

async function ask(client: TestClient, request: AdminRequest): Promise<AdminResponse> {
  client.send(encodeAdminRequest(request));
  return decodeAdminResponse(await client.nextText());
}

describe('admin verbs end to end', () => {
  it('players returns the logged-in count from the live router', async () => {
    const alice = await joinFreshPlayer(server.url, 'alice');
    const bob = await joinFreshPlayer(server.url, 'bob');
    const client = await admin();
    expect(await ask(client, { tag: 'players' })).toEqual({ tag: 'playerCount', payload: '2' });
    await client.close();
    await alice.client.close();
    await bob.client.close();
    await pollUntil(() => Promise.resolve(server.server.worldRouter.loggedInPlayerCount() === 0 ? true : undefined));
  });

  it('time returns the live world clock formatted Y;M;D;HH;MM;SS', async () => {
    const client = await admin();
    expect(await ask(client, { tag: 'time' })).toEqual({ tag: 'worldClock', payload: '500;1;1;07;12;00' });
    await client.close();
  });

  it('time reads the wall clock as it runs', async () => {
    const wall = { ms: WALL_MS };
    const running = await bootTestServer(harness.url, { wallNow: () => wall.ms });
    try {
      const client = await TestClient.open(running.adminUrl, bearer(TEST_ADMIN_TOKEN));
      wall.ms += 150_000;
      expect(await ask(client, { tag: 'time' })).toEqual({ tag: 'worldClock', payload: '500;1;1;08;12;00' });
      await client.close();
    } finally {
      await running.stop();
    }
  });

  it('time reads the hour SOMNIO_DEV_WORLD_HOUR stages at boot', async () => {
    // Half past the hour reads noon, so staging 23:00 shifts the clock eleven hours.
    const staged = await bootTestServer(harness.url, {
      env: { SOMNIO_DEV_DEFAULTS: '1', SOMNIO_DEV_WORLD_HOUR: '23' },
      wallNow: () => Date.UTC(2026, 11, 1, 0, 30),
    });
    try {
      const client = await TestClient.open(staged.adminUrl, bearer(TEST_ADMIN_TOKEN));
      expect(await ask(client, { tag: 'time' })).toEqual({ tag: 'worldClock', payload: '500;1;1;23;00;00' });
      await client.close();
    } finally {
      await staged.stop();
    }
  });

  it('say broadcasts adminSay to every logged-in gameplay client and not to a pre-login socket', async () => {
    const alice = await joinFreshPlayer(server.url, 'alice');
    const bob = await joinFreshPlayer(server.url, 'bob');
    const stranger = await TestClient.open(server.url);
    await stranger.next();
    const client = await admin();
    expect(await ask(client, { tag: 'say', payload: 'hello world' })).toEqual({
      tag: 'sayBroadcast',
      payload: 'hello world',
    });
    expect((await alice.client.until('adminSay')).target).toEqual({
      tag: 'adminSay',
      payload: { text: 'hello world' },
    });
    expect((await bob.client.until('adminSay')).target).toEqual({
      tag: 'adminSay',
      payload: { text: 'hello world' },
    });
    await expect(stranger.nextText(300)).rejects.toThrow();
    await client.close();
    await stranger.close();
    await alice.client.close();
    await bob.client.close();
    await pollUntil(() => Promise.resolve(server.server.worldRouter.loggedInPlayerCount() === 0 ? true : undefined));
  });

  it('kick disconnects a named player and broadcasts leave', async () => {
    const alice = await joinFreshPlayer(server.url, 'alice');
    const bob = await joinFreshPlayer(server.url, 'bob');
    const client = await admin();
    expect(await ask(client, { tag: 'kick', payload: alice.name })).toEqual({
      tag: 'kickedPlayer',
      payload: alice.name,
    });
    expect((await bob.client.until('leave')).target).toEqual({
      tag: 'leave',
      payload: { entityId: alice.entityId, leftGame: true },
    });
    expect((await alice.client.closed).code).toBe(CLOSE_GOING_AWAY);
    const count = await pollUntil(async () => {
      const response = await ask(client, { tag: 'players' });
      return response.tag === 'playerCount' && response.payload === '1' ? response.payload : undefined;
    });
    expect(count).toBe('1');
    await client.close();
    await bob.client.close();
    await pollUntil(() => Promise.resolve(server.server.worldRouter.loggedInPlayerCount() === 0 ? true : undefined));
  });

  it('kick reports not-found for a name with no logged-in player', async () => {
    const client = await admin();
    const absent = uniqueName('absent');
    expect(await ask(client, { tag: 'kick', payload: absent })).toEqual({
      tag: 'kickedPlayerNotFound',
      payload: absent,
    });
    await client.close();
  });

  it('version returns the configured server version', async () => {
    const client = await admin();
    expect(await ask(client, { tag: 'version' })).toEqual({
      tag: 'versionString',
      payload: TEST_SERVER_VERSION,
    });
    await client.close();
  });

  it('an unknown verb answers unknownCommand and leaves the session open', async () => {
    const client = await admin();
    client.send('{"tag":"bogusVerb","payload":"x"}');
    expect(decodeAdminResponse(await client.nextText())).toEqual({ tag: 'unknownCommand' });
    expect(await ask(client, { tag: 'players' })).toEqual({ tag: 'playerCount', payload: '0' });
    await client.close();
  });
});
