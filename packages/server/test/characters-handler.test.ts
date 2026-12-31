import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { CreateCharacterMessage } from '@somnio/protocol';
import { OUTDOOR_SPACE_ID, boardDay, bountyIdOf, commonInstance, headingFromCardinal } from '@somnio/core';
import type { Bounty, Character, Chest, Inventory, People, QuestLog, Sector } from '@somnio/core';
import { STARTER_SECTOR, newCharacter } from '@somnio/data';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import { handleCreateCharacter, joinCharacter, resolvedSpawn } from '../src/handlers/characters.ts';
import { MOONSTONE, energyOf, progression, payloads, wearing, wounded } from './support/combat.ts';
import { characterResults, collectMessages } from './support/frames.ts';
import { attachPlayer, makeCharacter, makeNPC, makeSector } from './support/sectorFactory.ts';
import { recordingLogger } from './support/logger.ts';
import { NOON_WALL_MS, makeStubConnectionDependencies } from './support/stubDependencies.ts';
import { RepositoryFailure, StubCharacterRepository, StubItemRepository, StubQuestRepository } from './support/stubRepositories.ts';

class RecordingCharacterRepository extends StubCharacterRepository {
  creates = 0;

  override create(): Promise<Character> {
    this.creates += 1;
    return Promise.reject(new Error('unused'));
  }
}

class FailingQuestRepository extends StubQuestRepository {
  override replace(): Promise<void> {
    return Promise.reject(new Error('FailingQuestRepository: replace failed'));
  }
}

const valid: CreateCharacterMessage = { name: 'Ida', people: 'umbrae' };

async function createResult(message: CreateCharacterMessage) {
  const characters = new RecordingCharacterRepository();
  const dependencies = makeStubConnectionDependencies({ characters });
  const connection = new ConnectionActor(dependencies);
  await handleCreateCharacter(message, crypto.randomUUID(), connection, dependencies);
  return { results: characterResults(await collectMessages(connection.outbox)), creates: characters.creates };
}

/**
 * Refused before the repository: an empty or over-cap name, a people the world does not have, and a
 * name the policy turns away. A name at the cap reaches it.
 */
describe('creating a character', () => {
  it.each(['elves', ''])('fails for the people %j', async (people) => {
    expect(await createResult({ ...valid, people })).toEqual({ results: ['failure'], creates: 0 });
  });

  it('fails for an empty name and a name one two-byte letter past the cap, and reaches the repository at it', async () => {
    expect(await createResult({ ...valid, name: '' })).toEqual({ results: ['failure'], creates: 0 });
    const letters = SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes / 2;
    expect(await createResult({ ...valid, name: 'ü'.repeat(letters + 1) })).toEqual({ results: ['failure'], creates: 0 });
    expect((await createResult({ ...valid, name: 'ü'.repeat(letters) })).creates).toBe(1);
  });

  it('answers nameNotAllowed for a mixed-script name', async () => {
    expect(await createResult({ ...valid, name: 'Sаibot' })).toEqual({ results: ['nameNotAllowed'], creates: 0 });
  });
});

/** Lists the account's characters once, creates, and fails every later read, as a database lost right after the commit would. */
class OneReadCharacterRepository extends StubCharacterRepository {
  private reads = 0;

  override findByAccount(accountId: string): Promise<Character[]> {
    this.reads += 1;
    return this.reads === 1 ? super.findByAccount(accountId) : Promise.reject(new Error('database gone'));
  }

  override create(_accountId: string, name: string, people: People): Promise<Character> {
    return Promise.resolve(newCharacter(crypto.randomUUID(), name, people));
  }
}

class WornItemRepository extends StubItemRepository {
  private readonly worn: Map<string, Inventory['equipped']>;

  constructor(worn: Map<string, Inventory['equipped']>) {
    super();
    this.worn = worn;
  }

  override loadWorn(): Promise<Map<string, Inventory['equipped']>> {
    return Promise.resolve(this.worn);
  }
}

class FailingWornRepository extends StubItemRepository {
  override loadWorn(): Promise<Map<string, Inventory['equipped']>> {
    return Promise.reject(new RepositoryFailure());
  }
}

describe('a character created', () => {
  /** Creates Zed on the account of one level 6 Healer and answers the frames, and what the operator sees. */
  async function createBesideHealer(itemsFor: (healer: Character) => StubItemRepository) {
    const accountId = crypto.randomUUID();
    const healer: Character = { ...makeCharacter({ x: 5, z: 5 }, 'Mira'), progression: { ...progression('healer'), level: 6 } };
    const characters = new OneReadCharacterRepository(new Map([[accountId, [healer]]]));
    const { logger, records } = recordingLogger();
    const dependencies = makeStubConnectionDependencies({ characters, items: itemsFor(healer), sectors: fieldAndStarter(), logger });
    const connection = new ConnectionActor(dependencies);
    await handleCreateCharacter({ ...valid, name: 'Zed' }, accountId, connection, dependencies);
    return { healer, messages: await collectMessages(connection.outbox), warnings: records.filter(({ level }) => level === 40) };
  }

  it('is listed beside the others, each with their level, what they wear, and where they would join', async () => {
    const equipped = { chest: commonInstance('tunic'), mainHand: commonInstance('mace') };
    const { healer, messages, warnings } = await createBesideHealer(({ id }) => new WornItemRepository(new Map([[id, equipped]])));
    expect(messages).toEqual([
      {
        tag: 'characters',
        payload: {
          characters: [
            {
              id: healer.id,
              name: 'Mira',
              people: healer.people,
              role: 'healer',
              level: 6,
              outfit: [
                { slot: 'mainHand', baseId: 'mace', tier: 1 },
                { slot: 'chest', baseId: 'tunic', tier: 1 },
              ],
              place: { spaceId: healer.space, x: 5, z: 5 },
            },
            {
              id: expect.any(String),
              name: 'Zed',
              people: 'umbrae',
              level: 1,
              outfit: [],
              place: { spaceId: STARTER_SPAWN.space, ...STARTER_SPAWN.position },
            },
          ],
        },
      },
      { tag: 'characterResult', payload: { result: 'ok' } },
    ]);
    expect(warnings).toEqual([]);
  });

  it('is still answered ok when what they wear cannot be read, each listed with nothing on and the failure logged', async () => {
    const { messages, warnings } = await createBesideHealer(() => new FailingWornRepository());
    expect(messages.map((message) => message.tag)).toEqual(['characters', 'characterResult']);
    expect(characterResults(messages)).toEqual(['ok']);
    expect(payloads(messages, 'characters')[0]!.characters.map(({ level, outfit }) => ({ level, outfit }))).toEqual([
      { level: 6, outfit: [] },
      { level: 1, outfit: [] },
    ]);
    expect(warnings).toMatchObject([{ msg: 'outfits read failed', error: 'RepositoryFailure: rigged repository failure' }]);
  });

  it("is answered with the account's characters as they were listed, the new one where a list would put it, and ok", async () => {
    const accountId = crypto.randomUUID();
    const played = makeCharacter({ x: 5, z: 5 }, 'Saibot');
    const unplayed = newCharacter(crypto.randomUUID(), 'ida', 'sopors');
    const characters = new OneReadCharacterRepository(new Map([[accountId, [played, unplayed]]]));
    const dependencies = makeStubConnectionDependencies({ characters, sectors: fieldAndStarter() });
    const connection = new ConnectionActor(dependencies);

    await handleCreateCharacter({ ...valid, name: 'Zed' }, accountId, connection, dependencies);

    const messages = await collectMessages(connection.outbox);
    expect(characterResults(messages)).toEqual(['ok']);
    const listed = messages.find((message) => message.tag === 'characters');
    expect(listed?.tag === 'characters' ? listed.payload.characters.map((character) => character.name) : undefined).toEqual(['Saibot', 'Zed', 'ida']);
    // Each with where it would join: where it stands, or the starter spawn for one never played.
    expect(listed?.tag === 'characters' ? listed.payload.characters.map((character) => character.place) : undefined).toEqual([
      { spaceId: played.space, x: 5, z: 5 },
      { spaceId: STARTER_SPAWN.space, ...STARTER_SPAWN.position },
      { spaceId: STARTER_SPAWN.space, ...STARTER_SPAWN.position },
    ]);
  });
});

const STARTER_SPAWN = { space: STARTER_SECTOR, position: { x: 3, z: 4 }, facing: headingFromCardinal('east') };

/** A world of one outdoor sector and a starter sector whose spawn is at (3, 4), facing east. */
function router(field: Partial<Sector> = {}) {
  return makeStubConnectionDependencies({ sectors: fieldAndStarter(field) }).worldRouter;
}

function fieldAndStarter(field: Partial<Sector> = {}): Sector[] {
  return [makeSector('Field', field), interiorSector(STARTER_SECTOR, { spawn: { x: 3, z: 4, facing: headingFromCardinal('east') } })];
}

describe('resolvedSpawn', () => {
  it('keeps a saved position a player can stand on', () => {
    const character = makeCharacter({ x: 5, z: 5 });
    expect(resolvedSpawn(character, router())).toBe(character);
  });

  it('puts a fresh character, stored at the origin sentinel, on the starter spawn', () => {
    expect(resolvedSpawn(newCharacter(crypto.randomUUID(), 'fresh', 'vigils'), router())).toEqual(STARTER_SPAWN);
  });

  it.each<[string, Partial<Sector>]>([
    ['inside a collider', { placements: [{ id: 'box-1', modelId: 'box', x: 5, z: 5, yaw: 0, elevation: 0 }] }],
    ['inside a blocker', { blockers: [{ id: 'slab', x: 4, z: 4, width: 2, depth: 2, yaw: 0 }] }],
    ['on an NPC', { npcs: [makeNPC('guard', { x: 5.2, z: 5 }, {})] }],
  ])('falls back to the starter spawn from a saved position %s', (_label, field) => {
    expect(resolvedSpawn(makeCharacter({ x: 5, z: 5 }), router(field))).toEqual(STARTER_SPAWN);
  });

  /** Four slabs round (5, 5), with `gap` meters of the northern one left out in its middle. */
  const walled = (gap: number): Partial<Sector> => ({
    blockers: [
      { id: 'south', x: 4, z: 5.6, width: 2, depth: 0.2, yaw: 0 },
      { id: 'west', x: 4, z: 4, width: 0.4, depth: 2, yaw: 0 },
      { id: 'east', x: 5.6, z: 4, width: 0.4, depth: 2, yaw: 0 },
      { id: 'north-west', x: 4, z: 4.2, width: 1 - gap / 2, depth: 0.2, yaw: 0 },
      { id: 'north-east', x: 5 + gap / 2, z: 4.2, width: 1 - gap / 2, depth: 0.2, yaw: 0 },
    ],
  });

  it('falls back to the starter spawn from a saved position shut in on every side', () => {
    expect(resolvedSpawn(makeCharacter({ x: 5, z: 5 }), router(walled(0)))).toEqual(STARTER_SPAWN);
  });

  it('keeps a saved position with one gap a player fits through', () => {
    const character = makeCharacter({ x: 5, z: 5 });
    expect(resolvedSpawn(character, router(walled(0.8)))).toBe(character);
  });

  it('falls back to the starter spawn from a space the world no longer has', () => {
    expect(resolvedSpawn(makeCharacter({ x: 5, z: 5 }, 'tester', 'Gone'), router())).toEqual(STARTER_SPAWN);
  });
});

/** The host clock, which the join reads, stands at `NOW`. */
describe('a join', () => {
  const NOW = Date.UTC(2026, 10, 11, 12);
  const CHEST: Chest = { shelves: 2, items: [{ shelf: 1, place: 4, item: MOONSTONE }] };

  afterEach(() => vi.useRealTimers());

  it.each([
    ['now, after a last_seen behind the clock', NOW - 60_000, NOW],
    ['a millisecond after a last_seen the clock has stepped back behind', NOW + 60_000, NOW + 60_001],
  ])('stamps its last_seen %s', async (_label, stored, joined) => {
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const characters = new StubCharacterRepository();
    const snapshot = vi.spyOn(characters, 'snapshot');
    const dependencies = makeStubConnectionDependencies({ characters });
    const character = { ...makeCharacter({ x: 5, z: 5 }), lastSeen: new Date(stored) };

    expect(await joinCharacter(character, crypto.randomUUID(), new ConnectionActor(dependencies), dependencies)).toBe(true);
    expect(snapshot.mock.calls.map(([written]) => written.lastSeen.getTime())).toEqual([joined]);
  });

  it.each([
    ['with the chest its account shares', () => Promise.resolve(CHEST), CHEST],
    ['without a chest when it cannot be read', () => Promise.reject(new RepositoryFailure()), undefined],
  ])('brings the character in %s', async (_label, read, chest) => {
    const items = new StubItemRepository();
    const loadChest = vi.spyOn(items, 'loadChest').mockImplementation(read);
    const dependencies = makeStubConnectionDependencies({ items });
    const character = makeCharacter({ x: 5, z: 5 });
    const accountId = crypto.randomUUID();
    expect(await joinCharacter(character, accountId, new ConnectionActor(dependencies), dependencies)).toBe(true);
    expect(loadChest.mock.calls).toEqual([[accountId]]);
    expect(dependencies.worldRouter.space(STARTER_SECTOR)!.snapshotForPlayer(character.id)!.inventory.chest).toEqual(chest);
  });

  /** A bounty held of today's board in a land the starter-only world has none of, beside a committed quest. */
  const stray: Bounty = { day: boardDay(NOON_WALL_MS), land: 'Nowhere', monsterKind: 'ghost', objective: 'driveOff', count: 2, reward: { coins: 24 } };
  const held: QuestLog = {
    active: [
      { questId: bountyIdOf(stray), progress: [0], definition: stray },
      { questId: 'into-the-crypt', progress: [0] },
    ],
    done: [],
    bounties: [],
  };
  const cleaned: QuestLog = { active: [{ questId: 'into-the-crypt', progress: [0] }], done: [], bounties: [] };

  async function joinGivingUp(replaceFails: boolean) {
    const loaded = { quests: held, retired: 1 };
    const quests = replaceFails ? new FailingQuestRepository(loaded) : new StubQuestRepository(loaded);
    const replace = vi.spyOn(quests, 'replace');
    const dependencies = makeStubConnectionDependencies({ quests });
    const space = dependencies.worldRouter.space(STARTER_SECTOR)!;
    const attach = vi.spyOn(space, 'attach');
    const character = makeCharacter({ x: 3, z: 4 }, 'returner', STARTER_SECTOR);
    const connection = new ConnectionActor(dependencies);
    const joined = await joinCharacter(character, crypto.randomUUID(), connection, dependencies);
    return { joined, replace, attach, space, character, dependencies, messages: await collectMessages(connection.outbox) };
  }

  it('writes the log without the bounties it gives up before the attach, which says how many ran out', async () => {
    const { joined, replace, attach, character, messages } = await joinGivingUp(false);
    expect(joined).toBe(true);
    expect(replace.mock.calls).toEqual([[character.id, cleaned]]);
    expect(replace.mock.invocationCallOrder[0]).toBeLessThan(attach.mock.invocationCallOrder[0]!);
    expect(payloads(messages, 'bountiesRanOut')).toEqual([{ count: 2 }]);
  });

  it('fails when that write fails, leaving the player out of the world and choosing', async () => {
    const { joined, attach, space, character, dependencies, messages } = await joinGivingUp(true);
    expect(joined).toBe(false);
    expect(characterResults(messages)).toEqual(['failure']);
    expect(attach).not.toHaveBeenCalled();
    expect(space.positionOf(character.id)).toBeUndefined();
    expect(dependencies.worldRouter.connectionOf(character.id)).toBeUndefined();
    expect(payloads(messages, 'bountiesRanOut')).toEqual([]);
  });
});

/** What a dreamer carried as they left the world runs on while they are away, and is theirs again when they come back. */
describe('a dreamer who comes back', () => {
  /** A dreamer joined at (5, 5) of a field on a clock the test advances; `leaveFor` disconnects them and joins them again that much later. */
  async function returner(character: Partial<Character> = {}) {
    const clock = { ms: 0 };
    const characters = new StubCharacterRepository();
    const saved = vi.spyOn(characters, 'persistCheckpoint');
    const dependencies = makeStubConnectionDependencies({ sectors: [makeSector('Field')], characters, now: () => clock.ms });
    const worldRouter = dependencies.worldRouter;
    const accountId = crypto.randomUUID();
    const join = async (joining: Character): Promise<ConnectionActor> => {
      const connection = new ConnectionActor(dependencies);
      expect(worldRouter.register(connection, accountId)).toBe(true);
      expect(await joinCharacter(joining, accountId, connection, dependencies)).toBe(true);
      return connection;
    };
    const joined = { ...makeCharacter({ x: 5, z: 5 }, 'returner'), ...character };
    let connection = await join(joined);
    const leaveFor = async (ms: number): Promise<ConnectionActor> => {
      await connection.drainForShutdown();
      clock.ms += ms;
      connection = await join(saved.mock.calls.at(-1)![0]);
      return connection;
    };
    return { clock, space: worldRouter.space(OUTDOOR_SPACE_ID)!, id: joined.id, leaveFor };
  }

  /** Brace's own cooldown is 15 s and its effect 4 s: 2 s on, then 4 s away, leave 9 s and nothing. */
  it('finds its cooldowns run down by the time away, and an effect that ran out meanwhile gone', async () => {
    const r = await returner({ progression: progression('fighter', { brace: 1 }) });
    r.space.handleUseAbility('brace', r.id);
    r.clock.ms += 2000;
    const back = await r.leaveFor(4000);
    const messages = await collectMessages(back.outbox);
    expect(payloads(messages, 'cooldowns')).toEqual([{ globalSeconds: 0, cooldowns: [{ abilityId: 'brace', seconds: 9 }] }]);
    expect(payloads(messages, 'effects')).toEqual([]);
  });

  /** Renewal's first tick falls a second after it was put on. Left 2.5 s in, its next is half a second off. */
  it('keeps a heal over time with what it had left, paying no tick that fell due while away', async () => {
    const r = await returner(wounded(40));
    const healer = attachPlayer(r.space, { x: 6, z: 5 }, 'healer', {
      character: { progression: progression('healer', { touch: 2, renewal: 1 }) },
      inventory: wearing(MOONSTONE),
    });
    r.space.handleTarget(r.id, healer.entityId);
    r.space.handleUseAbility('renewal', healer.entityId);
    for (const ms of [1000, 1000]) {
      r.clock.ms += ms;
      r.space.step(0);
    }
    r.clock.ms += 500;
    const back = await r.leaveFor(4000);
    expect(payloads(await collectMessages(back.outbox), 'effects')).toEqual([{ entityId: r.id, effects: [{ effectId: 'renewing', seconds: 3.5 }] }]);
    const health: number[] = [];
    for (const ms of [0, 499, 1]) {
      r.clock.ms += ms;
      r.space.step(0);
      health.push(energyOf(r.space, r.id).healthCurrent);
    }
    expect(health[1]).toBe(health[0]);
    expect(health[2]).toBeGreaterThan(health[1]!);
  });

  /** A second away refills 3.75 m of the allowance, so a 3.7 m walk is taken and the step after it is not. */
  it('finds the allowance refilled by the time away, not whole', async () => {
    const r = await returner();
    r.space.handleMove({ x: 12.5, z: 5, facing: 90, gait: 'walk', placementRevision: 0 }, r.id);
    const back = await r.leaveFor(1000);
    r.space.handleMove({ x: 16.2, z: 5, facing: 90, gait: 'walk', placementRevision: 0 }, r.id);
    r.space.handleMove({ x: 16.3, z: 5, facing: 90, gait: 'walk', placementRevision: 0 }, r.id);
    expect(r.space.snapshotForPlayer(r.id)?.character.position).toEqual({ x: 16.2, z: 5 });
    expect(payloads(await collectMessages(back.outbox), 'correction')).toEqual([{ x: 16.2, z: 5 }]);
  });
});
