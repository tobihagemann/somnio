import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { RegisterMessage } from '@somnio/protocol';
import { commonInstance, newItemId, setPieceItem, worldSecondsAtWallTime } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';
import type { ItemRepository } from '@somnio/data';
import { ConnectionActor } from '../../src/connection/connectionActor.ts';
import type { ConnectionDependencies } from '../../src/connection/dependencies.ts';
import { handleLogin } from '../../src/handlers/login.ts';
import { handleRegister } from '../../src/handlers/register.ts';
import { payloads } from '../support/combat.ts';
import { collectMessages, loginResults, registerResults } from '../support/frames.ts';
import { RepositoryFailure } from '../support/stubRepositories.ts';
import { TEST_PASSWORD, emailFor, makeDatabaseDependencies, startDatabase, uniqueName } from './support/harness.ts';
import type { DatabaseHarness } from './support/harness.ts';

/** A frozen wall clock, so each join's `enterSpace` carries a world clock the test can name. */
const WALL_MS = Date.UTC(2027, 4, 9, 13, 41, 7);

let harness: DatabaseHarness;
let dependencies: ConnectionDependencies;

beforeAll(async () => {
  harness = await startDatabase();
  dependencies = makeDatabaseDependencies(harness.db, () => WALL_MS);
});
afterAll(async () => {
  await harness.stop();
});

function registerMessage(email: string, overrides: Partial<RegisterMessage> = {}): RegisterMessage {
  return { email, password: TEST_PASSWORD, passwordRepeat: TEST_PASSWORD, ...overrides };
}

async function register(message: RegisterMessage) {
  const connection = new ConnectionActor(dependencies);
  await handleRegister(message, connection, dependencies);
  return registerResults(await collectMessages(connection.outbox));
}

async function login(email: string, password = TEST_PASSWORD, own = dependencies) {
  const connection = new ConnectionActor(own);
  await handleLogin({ email, password }, connection, own);
  return { connection, messages: await collectMessages(connection.outbox) };
}

/** Logs in as the account of the player named `name`, creates their character, and joins as it. */
async function play(name: string, own = dependencies) {
  const connection = new ConnectionActor(own);
  await handleLogin({ email: emailFor(name), password: TEST_PASSWORD }, connection, own);
  if (connection.state.kind !== 'authenticated') throw new Error(`${name} did not log in`);
  await connection.dispatch({ tag: 'createCharacter', payload: { name, people: 'lumina' } });
  const [character] = await own.characters.findByAccount(connection.state.accountId);
  await connection.dispatch({ tag: 'selectCharacter', payload: { characterId: character!.id } });
  return { connection, messages: await collectMessages(connection.outbox) };
}

/** An account of one level 6 Healer who wears a mace and a set's cap and carries a pair of boots. */
async function dressedHealer(): Promise<{ email: string; id: string; name: string }> {
  const name = uniqueName('dressed');
  const email = emailFor(name);
  await register(registerMessage(email));
  const account = await dependencies.accounts.findByEmail(email);
  const { id } = await dependencies.characters.create(account!.id, name, 'sopors', {
    coins: 0,
    equipped: { head: { id: newItemId(), ...setPieceItem('cap', 3, 'healer', 1) }, mainHand: commonInstance('mace') },
    bag: [{ place: 0, item: commonInstance('boots') }],
  });
  await harness.db.updateTable('characters').set({ role: 'healer', level: 6 }).where('id', '=', id).execute();
  return { email, id, name };
}

describe('register handler over Postgres', () => {
  it('success enqueues registerResult ok', async () => {
    expect(await register(registerMessage(emailFor(uniqueName('newcomer'))))).toEqual(['ok']);
  });

  it('fails when the password repeat does not match', async () => {
    expect(await register(registerMessage(emailFor(uniqueName('alice')), { passwordRepeat: 'passwordB' }))).toEqual(['failure']);
  });

  it('fails when the password is shorter than the minimum', async () => {
    expect(await register(registerMessage(emailFor(uniqueName('shorty')), { password: 'abc', passwordRepeat: 'abc' }))).toEqual(['failure']);
  });

  it('a duplicate email in another case maps to emailExists', async () => {
    const email = emailFor(uniqueName('duplicate'));
    expect(await register(registerMessage(email))).toEqual(['ok']);
    expect(await register(registerMessage(email.toUpperCase()))).toEqual(['emailExists']);
  });

  it('fails when the email exceeds the identifier length cap', async () => {
    const email = `${'e'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes)}@x.invalid`;
    expect(await register(registerMessage(email))).toEqual(['failure']);
  });

  it('fails when the email is not an address', async () => {
    expect(await register(registerMessage(uniqueName('nodomain')))).toEqual(['failure']);
  });
});

describe('login handler over Postgres', () => {
  it('success answers ok and the account with no character yet', async () => {
    const email = emailFor(uniqueName('loginuser'));
    await register(registerMessage(email));
    const { connection, messages } = await login(email);
    expect(messages).toEqual([
      { tag: 'loginResult', payload: { result: 'ok' } },
      { tag: 'otherSessions', payload: { count: 0 } },
      { tag: 'characters', payload: { characters: [] } },
    ]);
    if (connection.state.kind === 'authenticated') dependencies.worldRouter.unregister(connection.state.accountId);
  });

  it("lists a character's level and what they wear", async () => {
    const { email, id, name } = await dressedHealer();
    const { connection, messages } = await login(email);
    expect(payloads(messages, 'characters')).toEqual([
      {
        characters: [
          {
            id,
            name,
            people: 'sopors',
            role: 'healer',
            level: 6,
            outfit: [
              { slot: 'mainHand', baseId: 'mace', tier: 1 },
              { slot: 'head', baseId: 'cap', tier: 3, line: 'healer' },
            ],
            place: { spaceId: STARTER_SECTOR, x: expect.any(Number), z: expect.any(Number) },
          },
        ],
      },
    ]);
    if (connection.state.kind === 'authenticated') dependencies.worldRouter.unregister(connection.state.accountId);
  });

  it('still answers ok when what the characters wear cannot be read, listing them with nothing on', async () => {
    const { email, id } = await dressedHealer();
    const items: ItemRepository = {
      load: (characterId) => dependencies.items.load(characterId),
      loadChest: (accountId) => dependencies.items.loadChest(accountId),
      loadWorn: () => Promise.reject(new RepositoryFailure()),
    };
    const { connection, messages } = await login(email, TEST_PASSWORD, { ...dependencies, items });
    expect(messages.map((message) => message.tag)).toEqual(['loginResult', 'otherSessions', 'characters']);
    expect(loginResults(messages)).toEqual(['ok']);
    expect(payloads(messages, 'characters')).toMatchObject([{ characters: [{ id, level: 6, outfit: [] }] }]);
    if (connection.state.kind === 'authenticated') dependencies.worldRouter.unregister(connection.state.accountId);
  });

  it('a character joins with the world clock read off the wall clock', async () => {
    const name = uniqueName('joiner');
    await register(registerMessage(emailFor(name)));
    const { connection, messages } = await play(name);
    expect(messages).toContainEqual({
      tag: 'enterSpace',
      payload: { spaceId: STARTER_SECTOR, selfId: expect.any(String), people: 'lumina', worldSeconds: worldSecondsAtWallTime(WALL_MS), placementRevision: 0 },
    });
    if (connection.state.kind === 'attached') dependencies.worldRouter.unregister(connection.state.accountId);
  });

  it('a fresh character joining EdariaLibrary streams the exact frame order', async () => {
    // A private router, so no player another case left attached adds an entity frame.
    const own = makeDatabaseDependencies(harness.db);
    const name = uniqueName('order');
    await register(registerMessage(emailFor(name)));
    const { messages } = await play(name, own);
    expect(messages.map((message) => message.tag)).toEqual([
      'loginResult',
      'otherSessions',
      'characters',
      'characters',
      'characterResult',
      'enterSpace',
      'sector',
      'entity',
      'inventory',
      'energy',
      'progression',
      'quests',
      'seenGround',
      'cooldowns',
      // Whoever is in the room: Libus and the Library's two guests.
      'entity',
      'entity',
      'entity',
    ]);
  });

  it('an unknown email returns badCredentials', async () => {
    expect(loginResults((await login(emailFor(uniqueName('ghost')))).messages)).toEqual(['badCredentials']);
  });

  it('a wrong password for an existing account returns badCredentials', async () => {
    const email = emailFor(uniqueName('wrongpw'));
    await register(registerMessage(email));
    expect(loginResults((await login(email, 'not-the-password')).messages)).toEqual(['badCredentials']);
  });

  it('a second login for the same account returns alreadyLoggedIn', async () => {
    const email = emailFor(uniqueName('twice'));
    await register(registerMessage(email));
    const first = await login(email);
    expect(loginResults(first.messages)).toEqual(['ok']);
    expect(loginResults((await login(email)).messages)).toEqual(['alreadyLoggedIn']);
    if (first.connection.state.kind === 'authenticated') dependencies.worldRouter.unregister(first.connection.state.accountId);
  });

  it('fails when the password exceeds the maximum length', async () => {
    const password = 'p'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxPasswordUTF8Bytes + 1);
    expect(loginResults((await login(emailFor(uniqueName('longpw')), password)).messages)).toEqual(['badCredentials']);
  });

  it('fails when the email exceeds the maximum length', async () => {
    const email = `${'e'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes)}@x.invalid`;
    expect(loginResults((await login(email)).messages)).toEqual(['badCredentials']);
  });
});
