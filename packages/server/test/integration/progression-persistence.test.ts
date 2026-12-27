import { afterAll, beforeAll, expect, it } from 'vitest';
import type { SomnioMessage } from '@somnio/protocol';
import { boardDay, bountyIdOf, bountyLands, chosenBounties, dayBounties } from '@somnio/core';
import type { Bounty, Character, Inventory, ItemInstance, Progression, QuestLog } from '@somnio/core';
import { PostgresCharacterRepository, PostgresItemRepository, PostgresQuestRepository } from '@somnio/data';
import { common } from '../../../core/test/support/items.ts';
import {
  TEST_PASSWORD,
  bootTestServer,
  closeAndAwaitCleanup,
  drainFrames,
  emailFor,
  frame,
  joinFreshPlayer,
  loginOverWire,
  pollUntil,
  startDatabase,
} from './support/harness.ts';
import type { DatabaseHarness, TestServer } from './support/harness.ts';
import { askOnCard, loginToCard } from '../support/characterCard.ts';
import { TestClient } from '../support/liveServer.ts';
import { NOON_WALL_MS } from '../support/stubDependencies.ts';

let harness: DatabaseHarness;
let server: TestServer;
let characters: PostgresCharacterRepository;

beforeAll(async () => {
  harness = await startDatabase();
  // No simulation step runs inside the suite, so no pool recovers under the assertions.
  server = await bootTestServer(harness.url, { simulationIntervalMs: 3_600_000 });
  characters = new PostgresCharacterRepository(harness.db);
});
afterAll(async () => {
  await server.stop();
  await harness.stop();
});

const NOTHING: Inventory = { coins: 0, equipped: {}, bag: [] };

/** Registers a player, lets them leave, and writes `changes` over their row as a later checkpoint would. */
async function seeded(prefix: string, changes: Partial<Character>, inventory: Inventory = NOTHING): Promise<Character> {
  const fresh = await joinFreshPlayer(server.url, prefix);
  const registered = (await characters.findByName(fresh.name))!;
  await closeAndAwaitCleanup(fresh, server);
  const left = await pollUntil(async () => {
    const row = await characters.findByName(fresh.name);
    return row !== undefined && row.lastSeen.getTime() > registered.lastSeen.getTime() ? row : undefined;
  });
  const character = { ...left, ...changes, lastSeen: new Date(left.lastSeen.getTime() + 1) };
  expect(await characters.persistCheckpoint(character, inventory)).toBe(true);
  return character;
}

it('what a dreamer has grown into, carries, and has taken on joins as it was stored, and a checkpoint stores what changed and nothing else', async () => {
  const progression: Progression = {
    level: 3,
    experience: 40.5,
    role: 'healer',
    spec: undefined,
    talents: [
      { talentId: 'depth', rank: 1 },
      { talentId: 'touch', rank: 2 },
    ],
    bars: {},
  };
  // The maxima are what level 3, the Vigils' lean (3 Health, 3 Balance, 2 Spirit), and the sword's Steadiness (12 Balance) give, and nothing else here adds to a pool, so they stand.
  const energy = { healthCurrent: 40, healthMax: 107, balanceCurrent: 60, balanceMax: 117, spiritCurrent: 30, spiritMax: 104 };
  const moonstone: ItemInstance = { id: '00000000-0000-7000-8000-0000000000a1', ...common('moonstone') };
  const sword: ItemInstance = {
    id: '00000000-0000-7000-8000-0000000000a2',
    ...common('sword'),
    rarity: 'rare',
    affixes: [
      { affixId: 'damage', value: 2 },
      { affixId: 'swing-speed', value: 5 },
      { affixId: 'steadiness', value: 12 },
    ],
  };
  const amulet: ItemInstance = {
    id: '00000000-0000-7000-8000-0000000000a3',
    ...common('amulet'),
    rarity: 'uncommon',
    affixes: [{ affixId: 'health', value: 5 }],
  };
  const inventory: Inventory = { coins: 137, equipped: { mainHand: sword, offHand: moonstone }, bag: [{ place: 0, item: amulet }] };
  const quests: QuestLog = { active: [{ questId: 'drawing-back-task', progress: [22] }], done: ['healer-trial'], bounties: [] };
  const stored = await seeded('lucid', { progression, energy, quests }, inventory);

  const joined = await loginOverWire(server.url, stored.name);
  const sent = (tag: string) => joined.join.find((message) => message.tag === tag)?.payload;
  expect(sent('energy')).toEqual(energy);
  expect(sent('progression')).toEqual({ level: 3, experience: 40.5, role: 'healer', talents: progression.talents, bar: [{}, {}, {}, {}, {}] });
  expect(sent('inventory')).toEqual({
    coins: 137,
    equipped: [
      { slot: 'mainHand', item: sword },
      { slot: 'offHand', item: moonstone },
    ],
    bag: [{ place: 0, item: amulet }],
  });

  const facing = (stored.facing + 90) % 360;
  joined.client.send(frame({ tag: 'move', payload: { ...stored.position, facing, gait: 'walk', placementRevision: 0 } }));
  await closeAndAwaitCleanup(joined, server);
  const after = await pollUntil(async () => {
    const row = await characters.findByName(stored.name);
    return row !== undefined && row.lastSeen.getTime() > stored.lastSeen.getTime() ? row : undefined;
  });
  expect(after).toMatchObject({ progression, energy, facing });
  expect(await new PostgresItemRepository(harness.db).load(stored.id)).toEqual(inventory);
  // The bounties the join chose for the day are saved with the quests.
  const { bounties } = joined.join.find((message) => message.tag === 'quests')!.payload;
  expect(bounties).toHaveLength(3);
  expect(await new PostgresQuestRepository(harness.db).load(stored.id)).toEqual({ quests: { ...quests, bounties }, retired: 0 });
});

it('a dreamer who left fallen joins fallen, and cannot move', async () => {
  const energy = { healthCurrent: 0, healthMax: 100, balanceCurrent: 80, balanceMax: 100, spiritCurrent: 100, spiritMax: 100 };
  const stored = await seeded('fallen', { energy });
  const joined = await loginOverWire(server.url, stored.name);
  const self = joined.join.find((message) => message.tag === 'entity' && message.payload.id === joined.entityId);
  expect(self).toMatchObject({ payload: { condition: 'fallen', x: stored.position.x, z: stored.position.z } });
  joined.client.send(frame({ tag: 'move', payload: { x: stored.position.x + 0.1, z: stored.position.z, facing: 0, gait: 'walk', placementRevision: 0 } }));
  expect(await drainFrames(joined.client)).toEqual([{ tag: 'correction', payload: stored.position }]);
  await joined.client.close();
  await pollUntil(() => Promise.resolve(server.server.worldRouter.loggedInPlayerCount() === 0 ? true : undefined));
});

it('a Mystic joins as stored, with the spirit their Spirit Deepening gives and the fallen they sense, and leaves as they joined', async () => {
  const progression: Progression = {
    level: 5,
    experience: 0,
    role: 'mystic',
    spec: undefined,
    talents: [
      { talentId: 'mystic-spirit-deepening', rank: 2 },
      { talentId: 'sense-the-fallen', rank: 1 },
      { talentId: 'ward', rank: 2 },
    ],
    bars: { own: [undefined, 'ward', undefined, undefined, undefined] },
  };
  // Level 5 gives 8 Health, 4 Balance, and 4 Spirit, the Vigils' lean 3 Health, 3 Balance, and 2 Spirit, and Spirit Deepening 20 Spirit more.
  const energy = { healthCurrent: 100, healthMax: 111, balanceCurrent: 100, balanceMax: 107, spiritCurrent: 115, spiritMax: 126 };
  const stored = await seeded('mystic', { progression, energy });

  const joined = await loginOverWire(server.url, stored.name);
  const sent = (tag: string) => joined.join.find((message) => message.tag === tag)?.payload;
  expect(sent('progression')).toEqual({ level: 5, experience: 0, role: 'mystic', talents: progression.talents, bar: [{}, { abilityId: 'ward' }, {}, {}, {}] });
  expect(sent('energy')).toEqual(energy);
  expect(sent('sensed')).toEqual({ bearings: [] });
  await closeAndAwaitCleanup(joined, server);
  const after = await pollUntil(async () => {
    const row = await characters.findByName(stored.name);
    return row !== undefined && row.lastSeen.getTime() > stored.lastSeen.getTime() ? row : undefined;
  });
  expect(after).toMatchObject({ progression, energy });
});

it("a bounty of an earlier day loads, and joining drops it and says so right after the quests and the explored ground, while today's turned-in bounties stay", async () => {
  const lands = bountyLands([...server.server.worldRouter.world.spaces.values()].flatMap((space) => space.sectors));
  const day = boardDay(NOON_WALL_MS);
  const [first, second] = dayBounties(0, lands);
  const held: Bounty = { ...first!, reward: { coins: first!.reward.coins } };
  const turnedIn = dayBounties(day, lands)[0]!;
  const quests: QuestLog = {
    active: [{ questId: bountyIdOf(held), progress: [1], definition: held }],
    done: [bountyIdOf(second!), bountyIdOf(turnedIn)],
    bounties: [],
  };
  const stored = await seeded('bounty', { quests });
  const joined = await loginOverWire(server.url, stored.name);
  const at = joined.join.findIndex((message) => message.tag === 'quests');
  // The one turned in counts as one of the three.
  const bounties = chosenBounties(day, lands, { id: stored.id, level: stored.progression.level }, [turnedIn]);
  expect(bounties).toHaveLength(2);
  expect(joined.join.slice(at, at + 3)).toEqual([
    { tag: 'quests', payload: { active: [], done: [bountyIdOf(turnedIn)], bounties } },
    { tag: 'seenGround', payload: expect.anything() },
    { tag: 'bountiesRanOut', payload: { count: 1 } },
  ]);
  await closeAndAwaitCleanup(joined, server);
});

/** A bounty of today's board as a build that kept a kind no longer known would have stored it. */
function retiredKind(day: number): Bounty {
  return { day, land: 'Graveyard', monsterKind: 'dragon' as Bounty['monsterKind'], objective: 'collect', count: 4, reward: { coins: 40 } };
}

it('gives up, as the character joins, a bounty held of a kind no longer known and one whose land no longer keeps its kind, says so once, and writes the log so the next join says nothing', async () => {
  const day = boardDay(NOON_WALL_MS);
  const offered = dayBounties(day, bountyLands([...server.server.worldRouter.world.spaces.values()].flatMap((space) => space.sectors)));
  const kept = offered[0]!;
  // The square keeps no nightmare, so no bounty is set there.
  const stray: Bounty = { ...kept, land: 'EdariaSquare', monsterKind: 'ghost', objective: 'driveOff' };
  const held = [retiredKind(day), stray, kept].map((bounty) => ({ questId: bountyIdOf(bounty), progress: [1], definition: bounty }));
  const stored = await seeded('retire', { quests: { active: held, done: [], bounties: [] } });
  const said = (joined: { join: SomnioMessage[] }) =>
    joined.join
      .filter((message) => message.tag === 'quests' || message.tag === 'bountiesRanOut')
      .map(({ tag, payload }) => (tag === 'quests' ? payload.active : payload));

  const first = await loginOverWire(server.url, stored.name);
  expect(said(first)).toEqual([[held[2]], { count: 2 }]);
  // Left with a checkpoint skipped as stale, the next join reads only what the join wrote.
  await harness.db
    .updateTable('characters')
    .set({ last_seen: new Date(Date.now() + 86_400_000) })
    .where('id', '=', stored.id)
    .execute();
  await closeAndAwaitCleanup(first, server);
  const second = await loginOverWire(server.url, stored.name);
  expect(said(second)).toEqual([[held[2]]]);
  await closeAndAwaitCleanup(second, server);
});

it('refuses the join of a character holding a bounty of a kind no longer known whose row is unreadable besides, and leaves the row as it was', async () => {
  const bounty = retiredKind(boardDay(NOON_WALL_MS));
  const stored = await seeded('unreadable', {
    quests: { active: [{ questId: bountyIdOf(bounty), progress: [1, 0], definition: bounty }], done: [], bounties: [] },
  });
  const client = await TestClient.open(server.url);
  await client.next();
  const card = await loginToCard(client, { email: emailFor(stored.name), password: TEST_PASSWORD });
  expect((await askOnCard(client, { tag: 'selectCharacter', payload: { characterId: card.characters[0]!.id } })).result).toBe('failure');
  await client.close();
  const rows = await harness.db.selectFrom('character_quests').select(['quest_id', 'progress']).where('character_id', '=', stored.id).execute();
  expect(rows).toEqual([{ quest_id: bountyIdOf(bounty), progress: [1, 0] }]);
});
