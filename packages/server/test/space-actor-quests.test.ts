import { describe, expect, it, vi } from 'vitest';
import {
  NO_QUESTS,
  OUTDOOR_SPACE_ID,
  boardTurnsAt,
  bountyIdOf,
  dayBounties,
  gained,
  setPieceItem,
  monsterKind,
  parseModelRegistry,
  resolveDoor,
  sectorPointInSpace,
  turnInExperience,
} from '@somnio/core';
import type {
  BaseItemId,
  Bounty,
  Character,
  Inventory,
  ItemInstance,
  Progression,
  MonsterKindId,
  MonsterSpawn,
  Point,
  QuestId,
  QuestLog,
  Sector,
} from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Role, SomnioMessage } from '@somnio/protocol';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import { common } from '../../core/test/support/items.ts';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { loadSectorCache, loadWorld } from '../src/sectors/sectorCache.ts';
import { DAY, dayAsking, noon, offered } from './support/bountyBoard.ts';
import {
  BESIDE_GHOST,
  COINS,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  RESPAWN_MS,
  arena,
  attackGhost,
  carrying,
  characterOf,
  coinsOf,
  energy,
  energyOf,
  engage,
  payloads,
  progression,
  strike,
  wearing,
} from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeMonsterSpawn, makeNPC } from './support/sectorFactory.ts';
import type * as Lands from '../../core/src/lands.ts';

const LIBUS = 'npc:EdariaLibrary/libus';

// Libus keeps the Library as its land, which the committed land table does not hold, and which is a
// land only where the Library keeps nightmares (`graveyardAmong`).
vi.mock('../../core/src/lands.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof Lands>()),
  keeperOf: (sector: string) => (sector === 'EdariaLibrary' ? LIBUS : undefined),
}));

const PUGNAX = 'npc:EdariaFighterHall/pugnax';
const SANA = 'npc:EdariaHealerHall/sana';
const TACITA = 'npc:EdariaMysticTower/tacita';
const MERCUS = 'npc:EdariaShop/mercus';
const MEMOR = 'npc:Graveyard/memor';
const VERNA = 'npc:BlossomMeadow/verna';
const AT_PUGNAX: Point = { x: -4, z: -15 };
const AT_SANA: Point = { x: 24, z: -15 };
const AT_TACITA: Point = { x: 10, z: -23 };
const AT_MEMOR: Point = { x: 16, z: 18 };
const AT_LIBUS: Point = { x: 24, z: 17 };
const AT_MERCUS: Point = { x: 44, z: 17 };
const BOARD = 'fixture:EdariaSquare/fixture-1';
const AT_BOARD: Point = { x: 64, z: 17.5 };
/** Where Pugnax and Sana stand to be met in the Graveyard world, and the Mystics' tower door on its square. */
const AT_PUGNAX_NORTH: Point = { x: 24, z: -15 };
const AT_SANA_NORTH: Point = { x: 44, z: -15 };
const AT_TOWER_DOOR: Point = { x: 72.6, z: 32.23 };

/**
 * The town round a Ghost, with the North Meadow north of it, the Bee Fields east, the Blossom Wood
 * south of the Bee Fields, and the Blossom Meadow west. The Bee Fields are where the Healers' trial
 * sends a dreamer, and each of the three spring lands, the size of a committed land, holds a place
 * of the Mystic's trial where the trial puts it. The masters stand in their halls, named as the
 * committed ones so their quests are theirs: the Fighter Hall west of the North Meadow, the Healer
 * Hall east of it, and the Mystic Tower north of it.
 */
const TOWN: Partial<Sector> = { spawn: { x: 10, z: 18, facing: 0 } };
const LAND = { size: { width: 40.96, depth: 40.96 } };

function town() {
  return arena(TOWN, {
    sectors: [
      outdoorSector('BeeFields', { x: 20, z: 0 }, LAND),
      outdoorSector('BlossomMeadow', { x: -40.96, z: 0 }, LAND),
      outdoorSector('BlossomWood', { x: 20, z: 40.96 }, LAND),
      outdoorSector('NorthMeadow', { x: 0, z: -20 }),
      outdoorSector('EdariaFighterHall', { x: -20, z: -20 }, { npcs: [makeNPC('pugnax', { x: 16, z: 4 }, {}, 'fighterMaster')] }),
      outdoorSector('EdariaHealerHall', { x: 20, z: -20 }, { npcs: [makeNPC('sana', { x: 4, z: 4 }, {}, 'healerMaster')] }),
      outdoorSector('EdariaMysticTower', { x: 0, z: -40 }, { npcs: [makeNPC('tacita', { x: 10, z: 16 }, {}, 'mysticMaster')] }),
    ],
  });
}

type Town = ReturnType<typeof town>;

/**
 * The Graveyard round a nightmare of `kind`, standing where the town's Ghost does, with Memor by
 * its church, the Library east of it, where Libus stands and a new dreamer starts, Mercus's shop
 * east of that, and the square with the bounty board east of that, as large as the committed one.
 * The Fighter Hall lies north of the Library and the Healer Hall north of the shop. Named as the
 * committed ones, so the first quests are theirs, though none of Memor, Libus, and Mercus carries a
 * service.
 */
function graveyard(kind: MonsterKindId = 'skeleton-minion', ...more: MonsterSpawn[]): Town {
  return graveyardAmong([], kind, ...more);
}

/** `graveyard`, with the Library, the shop, and both halls each keeping `hallSpawns` too. */
function graveyardAmong(hallSpawns: MonsterSpawn[], kind: MonsterKindId = 'skeleton-minion', ...more: MonsterSpawn[]): Town {
  return arena(
    { name: 'Graveyard', npcs: [makeNPC('memor', { x: 16, z: 17 }, {})], monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind }, ...more] },
    {
      sectors: [
        outdoorSector(
          'EdariaLibrary',
          { x: 20, z: 0 },
          { spawn: { x: 10, z: 4, facing: 0 }, npcs: [makeNPC('libus', { x: 4, z: 16 }, {})], monsterSpawns: hallSpawns },
        ),
        outdoorSector('EdariaShop', { x: 40, z: 0 }, { npcs: [makeNPC('mercus', { x: 4, z: 16 }, {})], monsterSpawns: hallSpawns }),
        outdoorSector('EdariaFighterHall', { x: 20, z: -20 }, { npcs: [makeNPC('pugnax', { x: 4, z: 4 }, {}, 'fighterMaster')], monsterSpawns: hallSpawns }),
        outdoorSector('EdariaHealerHall', { x: 40, z: -20 }, { npcs: [makeNPC('sana', { x: 4, z: 4 }, {}, 'healerMaster')], monsterSpawns: hallSpawns }),
        outdoorSector(
          'EdariaSquare',
          { x: 60, z: 0 },
          {
            size: { width: 40.96, depth: 40.96 },
            placements: [{ id: 'notice-board-1', modelId: 'notice-board', x: 4, z: 16, yaw: 0, elevation: 0 }],
            fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
          },
        ),
      ],
    },
  );
}

function progressionOf(space: Town['space'], entityId: string): Progression {
  return characterOf(space, entityId).progression;
}

/** The quests the dreamer holds and turned in, without their bounties of the day (`bountiesOf`). */
function questsOf(space: Town['space'], entityId: string): QuestLog {
  return { ...characterOf(space, entityId).quests, bounties: [] };
}

function bountiesOf(space: Town['space'], entityId: string): Bounty[] {
  return characterOf(space, entityId).quests.bounties;
}

/** What the dreamer has done toward each objective of the quest they hold. */
function progressOf(space: Town['space'], entityId: string, questId: string): number[] | undefined {
  return questsOf(space, entityId).active.find((held) => held.questId === questId)?.progress;
}

/** A log holding the quest, with that much done toward each of its objectives. */
function holding(questId: QuestId, progress: number[], done: QuestId[] = []): QuestLog {
  return { active: [{ questId, progress }], done, bounties: [] };
}

/** A `quests` frame of the log, with whatever bounties the day offers. */
function framed(log: QuestLog) {
  return { ...log, bounties: expect.any(Array) };
}

/**
 * Puts the player at `to`, however far, by way of `via`: a fresh allowance covers a few meters at a
 * time. Then it waits out the 2.5 s a 5 m stride at a jog holds recovery.
 */
function walk(world: Town, entityId: string, to: Point, ...via: Point[]): void {
  for (const point of [...via, to]) walkStraight(world, entityId, point);
  world.clock.ms += 2500;
}

function walkStraight(world: Town, entityId: string, to: Point): void {
  for (let guard = 0; guard < 100; guard += 1) {
    const from = characterOf(world.space, entityId).position;
    const away = Math.hypot(to.x - from.x, to.z - from.z);
    if (away === 0) return;
    const stride = Math.min(1, 5 / away);
    world.clock.ms += 2000;
    world.space.handleMove(
      { x: from.x + (to.x - from.x) * stride, z: from.z + (to.z - from.z) * stride, facing: 0, gait: 'jog', placementRevision: 0 },
      entityId,
    );
  }
  throw new Error(`could not walk to (${to.x}, ${to.z})`);
}

/** Drives the named Ghost, standing where the first one did, off with three cudgel swings. */
function driveOff(world: Town, entityId: string, ghost: string): void {
  strike(world, ghost, 3, entityId);
}

/** A bag with no room left, of caps. */
const fullBag = (): ItemInstance[] =>
  Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({
    id: `00000000-0000-7000-8000-1${String(index).padStart(11, '0')}`,
    ...common('cap'),
  }));

const inventoryOf = (world: Town, entityId: string): Inventory => world.space.snapshotForPlayer(entityId)!.inventory;

describe("a trial's reward", () => {
  const BUCKLER: ItemInstance = { id: '00000000-0000-7000-8000-000000000031', ...common('buckler') };
  const passed = (role: Role): Partial<Character> => {
    const questId = `${role}-trial` as QuestId;
    return { quests: holding(questId, role === 'mystic' ? [1, 1, 1] : [1]) };
  };

  it.each<[Role, string, Point, BaseItemId]>([
    ['healer', SANA, AT_SANA, 'moonstone'],
    ['mystic', TACITA, AT_TACITA, 'wand'],
  ])('waits, granting nothing, while the off hand is filled and the bag full, and goes into the bag once it has room: %s', async (role, master, at, baseId) => {
    const world = town();
    const caps = fullBag();
    const full = carrying({ worn: [BUCKLER], bag: caps });
    const alice = attachPlayer(world.space, at, 'alice', { character: passed(role), inventory: full });
    const before = characterOf(world.space, alice.entityId);
    world.space.handleTurnInQuest(master, `${role}-trial`, alice.entityId);
    expect(characterOf(world.space, alice.entityId)).toMatchObject({ progression: before.progression, quests: before.quests });
    expect(inventoryOf(world, alice.entityId)).toEqual(full);

    world.space.handleEquip(caps[0]!.id, undefined, alice.entityId);
    world.space.handleTurnInQuest(master, `${role}-trial`, alice.entityId);
    expect(progressionOf(world.space, alice.entityId).role).toBe(role);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: [`${role}-trial`], bounties: [] });
    const { equipped, bag } = inventoryOf(world, alice.entityId);
    expect([equipped.offHand, bag.length, bag[0]?.item.baseId]).toEqual([BUCKLER, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, baseId]);
    // The refusal sent nothing: past the join's, the equip sent an `inventory` frame, and the reward a `progression` frame for the
    // role, one for the experience, and an `inventory` frame.
    const messages = await collectMessages(alice.outbox);
    expect([payloads(messages, 'progression').length, payloads(messages, 'inventory').length]).toEqual([3, 3]);
  });

  it('goes into an empty off hand, whatever the bag holds', () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_SANA, 'alice', { character: passed('healer'), inventory: carrying({ bag: fullBag() }) });
    world.space.handleTurnInQuest(SANA, 'healer-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId).role).toBe('healer');
    expect(inventoryOf(world, alice.entityId).equipped.offHand?.baseId).toBe('moonstone');
  });
});

describe('a trial', () => {
  it('makes a dreamer who passes and turns it in a Fighter for good, with Strike at its free rank', async () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_PUGNAX, 'alice', { inventory: wearing(CUDGEL) });
    world.space.handleAcceptQuest(PUGNAX, 'fighter-trial', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('fighter-trial', [0]));
    // Turning it in early changes nothing.
    world.space.handleTurnInQuest(PUGNAX, 'fighter-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId).role).toBeUndefined();

    walk(world, alice.entityId, BESIDE_GHOST);
    // Eight cudgel swings a second apart, with the nightmare's own strikes landing too.
    attackGhost(world.space, alice.entityId);
    world.steps(8 * 20);
    expect(progressOf(world.space, alice.entityId, 'fighter-trial')).toEqual([1]);
    // Passing the trial alone commits nothing, and the other master does not take it.
    expect(progressionOf(world.space, alice.entityId).role).toBeUndefined();
    walk(world, alice.entityId, AT_SANA);
    world.space.handleTurnInQuest(SANA, 'fighter-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId).role).toBeUndefined();

    walk(world, alice.entityId, AT_PUGNAX);
    world.space.handleTurnInQuest(PUGNAX, 'fighter-trial', alice.entityId);
    const grown = { role: 'fighter', talents: [{ talentId: 'strike', rank: 1 }] };
    expect(progressionOf(world.space, alice.entityId)).toMatchObject(grown);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: ['fighter-trial'], bounties: [] });
    expect(payloads(await collectMessages(alice.outbox), 'progression').at(-1)).toMatchObject(grown);
  });

  it('makes a Healer of a dreamer who reaches the Bee Fields and returns, and gives them a Moonstone', async () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_SANA, 'alice', { inventory: carrying({ coins: COINS }) });
    world.space.handleAcceptQuest(SANA, 'healer-trial', alice.entityId);
    walk(world, alice.entityId, { x: 24, z: -0.5 });
    expect(progressOf(world.space, alice.entityId, 'healer-trial')).toEqual([0]);
    walk(world, alice.entityId, { x: 24, z: 0.5 });
    expect(progressOf(world.space, alice.entityId, 'healer-trial')).toEqual([1]);
    walk(world, alice.entityId, AT_SANA);
    world.space.handleTurnInQuest(SANA, 'healer-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId)).toMatchObject({ role: 'healer', talents: [{ talentId: 'touch', rank: 1 }] });
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'inventory').at(-1)).toEqual({
      coins: 100,
      equipped: [{ slot: 'offHand', item: { id: expect.any(String), ...common('moonstone') } }],
      bag: [],
      rewarded: [{ kind: 'item', baseId: 'moonstone', tier: 1, rarity: 'common' }],
    });
    // The Moonstone follows the role in what the dreamer is sent.
    const order = messages.flatMap((message) => (message.tag === 'inventory' || message.tag === 'progression' ? [message.tag] : []));
    expect(order.slice(-2)).toEqual(['progression', 'inventory']);
  });

  it('makes a Mystic of a dreamer who stands in each of the three hidden places, in any order, and returns, and gives them a wand', async () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_TACITA, 'alice', { inventory: carrying({ coins: COINS }) });
    world.space.handleAcceptQuest(TACITA, 'mystic-trial', alice.entityId);
    const progress = () => progressOf(world.space, alice.entityId, 'mystic-trial');
    // The Blossom Wood's place, by way of the Bee Fields, then the Blossom Meadow's, each found once.
    walk(world, alice.entityId, { x: 55.5, z: 56.5 }, { x: 30, z: 5 });
    expect(progress()).toEqual([0, 0, 1]);
    walk(world, alice.entityId, { x: -23.96, z: 36.4 }, { x: 30, z: 30 }, { x: 25, z: 10 }, { x: 5, z: 10 });
    expect(progress()).toEqual([0, 0, 1]);
    walk(world, alice.entityId, { x: -23.96, z: 36.6 });
    expect(progress()).toEqual([1, 0, 1]);
    walk(world, alice.entityId, AT_TACITA, { x: 5, z: 5 });
    world.space.handleTurnInQuest(TACITA, 'mystic-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId).role).toBeUndefined();
    walk(world, alice.entityId, { x: 57.5, z: 34.6 });
    expect(progress()).toEqual([1, 1, 1]);
    walk(world, alice.entityId, AT_TACITA);
    world.space.handleTurnInQuest(TACITA, 'mystic-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId)).toMatchObject({ role: 'mystic', talents: [{ talentId: 'ward', rank: 1 }] });
    expect(payloads(await collectMessages(alice.outbox), 'inventory').at(-1)).toEqual({
      coins: 100,
      equipped: [{ slot: 'offHand', item: { id: expect.any(String), ...common('wand') } }],
      bag: [],
      rewarded: [{ kind: 'item', baseId: 'wand', tier: 1, rarity: 'common' }],
    });
  });

  it("keeps a dreamer holding the Healer's trial from swinging, until it is given up", () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_SANA, 'alice');
    world.space.handleAcceptQuest(SANA, 'healer-trial', alice.entityId);
    walk(world, alice.entityId, BESIDE_GHOST);
    world.dice.hit = false;
    attackGhost(world.space, alice.entityId);
    world.space.step(0);
    expect(energyOf(world.space, alice.entityId).balanceCurrent).toBe(100);
    world.space.handleAbandonQuest('healer-trial', alice.entityId);
    attackGhost(world.space, alice.entityId);
    world.space.step(0);
    expect(energyOf(world.space, alice.entityId).balanceCurrent).toBe(92);
  });

  it("is one at a time: another master's is refused until the one held is given up", () => {
    const world = town();
    const alice = attachPlayer(world.space, AT_SANA, 'alice', { character: { quests: holding('fighter-trial', [1]) } });
    world.space.handleAcceptQuest(SANA, 'healer-trial', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('fighter-trial', [1]));
    world.space.handleAbandonQuest('fighter-trial', alice.entityId);
    world.space.handleAcceptQuest(SANA, 'healer-trial', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('healer-trial', [0]));
  });

  it('is not turned in by a dreamer who has a role already', () => {
    const world = town();
    const character = { progression: progression('healer', { touch: 1 }), quests: holding('fighter-trial', [1]) };
    const alice = attachPlayer(world.space, AT_PUGNAX, 'alice', { character });
    world.space.handleTurnInQuest(PUGNAX, 'fighter-trial', alice.entityId);
    expect(progressionOf(world.space, alice.entityId)).toEqual(character.progression);
    expect(questsOf(world.space, alice.entityId)).toEqual(character.quests);
  });

  it.each<[string, Partial<Character>, string, QuestId]>([
    ['a dreamer of the other role', { progression: progression('fighter', { strike: 1 }) }, SANA, 'healer-trial'],
    ['a dreamer who already has the role', { progression: progression('fighter', { strike: 1 }) }, PUGNAX, 'fighter-trial'],
    ['a dreamer who turned it in before', { quests: { active: [], done: ['fighter-trial'], bounties: [] } }, PUGNAX, 'fighter-trial'],
    ['a fallen dreamer', { energy: energy({ healthCurrent: 0 }) }, PUGNAX, 'fighter-trial'],
    ['a master who gives another', {}, PUGNAX, 'healer-trial'],
    ['a quest nobody gives', {}, PUGNAX, 'fireball' as QuestId],
  ])('is not given to %s', (_label, character, master, questId) => {
    const world = town();
    const alice = attachPlayer(world.space, master === SANA ? AT_SANA : AT_PUGNAX, 'alice', { character });
    const before = characterOf(world.space, alice.entityId);
    world.space.handleAcceptQuest(master, questId, alice.entityId);
    expect(characterOf(world.space, alice.entityId)).toMatchObject({ progression: before.progression, quests: before.quests });
  });

  it('is not given from beyond speaking distance, or by an NPC that does not give it', () => {
    const world = town();
    const far = attachPlayer(world.space, { x: -4, z: -13.9 }, 'far');
    world.space.handleAcceptQuest(PUGNAX, 'fighter-trial', far.entityId);
    const reader = attachPlayer(world.space, AT_SANA, 'reader');
    world.space.handleAcceptQuest(SANA, 'fighter-trial', reader.entityId);
    world.space.handleAcceptQuest('npc:TestSector/nobody', 'fighter-trial', reader.entityId);
    expect([far, reader].map((player) => questsOf(world.space, player.entityId))).toEqual([NO_QUESTS, NO_QUESTS]);
  });
});

describe('the quests frame', () => {
  /** The `quests` frames the player was sent since the last call. */
  const questsSent = (recorded: ReturnType<typeof recordingOutbox>) => payloads(recorded.sent.splice(0), 'quests');

  it('goes to the dreamer on joining, after their progression, with what they hold and turned in', async () => {
    const world = town();
    const quests: QuestLog = { active: [{ questId: 'follow-through-task', progress: [2] }], done: ['fighter-trial'], bounties: [] };
    const alice = attachPlayer(world.space, AT_PUGNAX, 'alice', { character: { progression: progression('fighter', { strike: 2 }), quests } });
    const messages = await collectMessages(alice.outbox);
    const tags = messages.map((message) => message.tag);
    expect(tags.indexOf('quests')).toBe(tags.indexOf('progression') + 1);
    expect(payloads(messages, 'quests')).toEqual([framed(quests)]);
  });

  it('goes to the dreamer alone on taking a quest on, on progress toward it, on turning it in, and on giving one up', () => {
    const world = town();
    const alice = recordingOutbox();
    const bob = recordingOutbox();
    const aliceId = attachPlayer(world.space, AT_SANA, 'alice', { inventory: carrying({ coins: COINS }), outbox: alice.outbox }).entityId;
    const bobId = attachPlayer(world.space, AT_SANA, 'bob', { outbox: bob.outbox }).entityId;
    questsSent(alice);
    questsSent(bob);
    world.space.handleAcceptQuest(SANA, 'healer-trial', aliceId);
    expect(questsSent(alice)).toEqual([framed(holding('healer-trial', [0]))]);
    walk(world, aliceId, { x: 24, z: 0.5 });
    expect(questsSent(alice)).toEqual([framed(holding('healer-trial', [1]))]);
    // A move that changes nothing sends nothing.
    walk(world, aliceId, { x: 24, z: 1.5 });
    expect(questsSent(alice)).toEqual([]);
    walk(world, aliceId, AT_SANA);
    world.space.handleTurnInQuest(SANA, 'healer-trial', aliceId);
    expect(questsSent(alice)).toEqual([framed({ active: [], done: ['healer-trial'], bounties: [] })]);
    // A refused quest, and giving up one not held, send nothing.
    world.space.handleAcceptQuest(SANA, 'follow-through-task', aliceId);
    world.space.handleAbandonQuest('follow-through-task', aliceId);
    expect(questsSent(alice)).toEqual([]);
    world.space.handleAcceptQuest(SANA, 'healer-trial', bobId);
    world.space.handleAbandonQuest('healer-trial', bobId);
    expect(questsSent(bob)).toEqual([framed(holding('healer-trial', [0])), framed(NO_QUESTS)]);
    expect(questsSent(alice)).toEqual([]);
  });
});

describe("a master's task", () => {
  it('starts a Follow-Through count over when the dreamer falls, and keeps the count of a quest held that does not', () => {
    const world = town();
    const quests: QuestLog = {
      active: [
        { questId: 'follow-through-task', progress: [2] },
        { questId: 'restless-graves', progress: [3] },
      ],
      done: [],
      bounties: [],
    };
    const character = { progression: progression('fighter', { strike: 5 }), quests, energy: energy({ healthCurrent: 9 }) };
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', { character });
    world.steps(1);
    expect(world.space.isFallen(alice.entityId)).toBe(true);
    expect(progressOf(world.space, alice.entityId, 'follow-through-task')).toEqual([0]);
    expect(progressOf(world.space, alice.entityId, 'restless-graves')).toEqual([3]);
  });

  it('counts nothing toward a Follow-Through task for a nightmare driven off while the dreamer lies fallen from its fight, which they still share', () => {
    const world = town();
    world.dice.hit = true;
    const character = { progression: progression('fighter', { strike: 5 }), quests: holding('follow-through-task', [0]), energy: energy({ healthCurrent: 9 }) };
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', { character });
    world.steps(1);
    expect(world.space.isFallen(alice.entityId)).toBe(true);
    const bob = attachPlayer(world.space, { x: 10, z: 9.3 }, 'bob', {
      character: { progression: progression('fighter', { strike: 5 }) },
      inventory: wearing(CUDGEL),
    });
    driveOff(world, bob.entityId, GHOST);
    expect(coinsOf(world.space, alice.entityId)).toBeGreaterThan(0);
    expect(progressOf(world.space, alice.entityId, 'follow-through-task')).toEqual([0]);
  });

  it('counts each nightmare driven off, and no further than its goal, and teaches nothing on its turn-in', () => {
    const world = town();
    const character = { progression: progression('fighter', { strike: 5 }), quests: holding('follow-through-task', [2]) };
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', { character, inventory: wearing(CUDGEL) });
    world.dice.hit = true;
    driveOff(world, alice.entityId, GHOST);
    expect(progressOf(world.space, alice.entityId, 'follow-through-task')).toEqual([3]);
    world.clock.ms += RESPAWN_MS;
    world.space.step(0);
    driveOff(world, alice.entityId, 'monster:2');
    expect(progressOf(world.space, alice.entityId, 'follow-through-task')).toEqual([3]);
    walk(world, alice.entityId, AT_PUGNAX);
    world.space.handleTurnInQuest(PUGNAX, 'follow-through-task', alice.entityId);
    expect(progressionOf(world.space, alice.entityId).talents).toEqual([{ talentId: 'strike', rank: 5 }]);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: ['follow-through-task'], bounties: [] });
  });

  it("is Sana's task to any Healer, counted by mending others, and teaches nothing, so no touch raises without Drawing Back", async () => {
    const world = town();
    const hurt = { energy: energy({ healthCurrent: 20 }), progression: progression('healer', { touch: 1, depth: 4 }) };
    const healer = attachPlayer(world.space, AT_SANA, 'healer', { character: hurt, inventory: wearing(MOONSTONE) });
    const patient = attachPlayer(world.space, { x: 24.6, z: -15 }, 'patient', { character: { energy: energy({ healthCurrent: 10 }) } });
    const fallen = attachPlayer(world.space, { x: 23.4, z: -15 }, 'fallen', { character: { energy: energy({ healthCurrent: 0 }) } });
    world.space.handleAcceptQuest(SANA, 'drawing-back-task', healer.entityId);
    expect(questsOf(world.space, healer.entityId)).toEqual(holding('drawing-back-task', [0]));
    // A quest held is not taken on again.
    world.space.handleAcceptQuest(SANA, 'drawing-back-task', healer.entityId);
    expect(questsOf(world.space, healer.entityId).active).toHaveLength(1);

    // Mending oneself does not count; 30 a touch on another does.
    engage(world.space, healer.entityId, healer.entityId);
    world.steps(1);
    expect(energyOf(world.space, healer.entityId).healthCurrent).toBeGreaterThan(20);
    expect(progressOf(world.space, healer.entityId, 'drawing-back-task')).toEqual([0]);
    world.clock.ms += 1000;
    engage(world.space, patient.entityId, healer.entityId);
    world.steps(1);
    expect(progressOf(world.space, healer.entityId, 'drawing-back-task')).toEqual([30]);
    world.space.handleTurnInQuest(SANA, 'drawing-back-task', healer.entityId);
    expect(progressOf(world.space, healer.entityId, 'drawing-back-task')).toEqual([30]);
    // Mend on the fallen dreamer for longer than a touch takes begins nothing without Drawing Back.
    engage(world.space, fallen.entityId, healer.entityId);
    world.steps(21);
    engage(world.space, patient.entityId, healer.entityId);
    world.steps(1);
    expect(progressOf(world.space, healer.entityId, 'drawing-back-task')).toEqual([60]);

    world.space.handleTurnInQuest(SANA, 'drawing-back-task', healer.entityId);
    expect(progressionOf(world.space, healer.entityId).talents).toEqual(hurt.progression.talents);
    expect(questsOf(world.space, healer.entityId)).toEqual({ active: [], done: ['drawing-back-task'], bounties: [] });
    world.clock.ms += 1000;
    engage(world.space, fallen.entityId, healer.entityId);
    world.steps(1);
    expect(payloads(await collectMessages(fallen.outbox), 'raising')).toEqual([]);
  });
});

describe('a quest', () => {
  it.each([
    ['standing', 100],
    ['fallen', 0],
  ])('is given up far from its giver, %s, and what was done toward it goes with it', (_label, healthCurrent) => {
    const world = town();
    const alice = attachPlayer(world.space, { x: 10, z: 15 }, 'alice', {
      character: { quests: holding('restless-graves', [2]), energy: energy({ healthCurrent }) },
    });
    world.space.handleAbandonQuest('restless-graves', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(NO_QUESTS);
  });

  it('counts a visit to a carrier asked to go on, or asked for a quest, from within speaking distance', () => {
    const world = graveyard();
    const alice = attachPlayer(world.space, { x: 44, z: 18.5 }, 'alice', { character: { quests: holding('newcomer-errand', [0, 0, 0, 0, 0]) } });
    world.space.handleInteract(MERCUS, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([0, 0, 0, 0, 0]);
    walk(world, alice.entityId, AT_MERCUS);
    world.space.handleInteract(MERCUS, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([1, 0, 0, 0, 0]);

    const bob = attachPlayer(world.space, AT_MERCUS, 'bob', { character: { quests: holding('newcomer-errand', [0, 0, 0, 0, 0]) } });
    world.space.handleAcceptQuest(MERCUS, 'restless-graves', bob.entityId);
    expect(progressOf(world.space, bob.entityId, 'newcomer-errand')).toEqual([1, 0, 0, 0, 0]);
  });

  it("counts a read of the bounty board, a fixture, from within speaking distance of its placement's center, and serves nothing it does not carry", () => {
    const world = graveyard();
    const alice = attachPlayer(world.space, AT_MERCUS, 'alice', {
      character: { quests: holding('newcomer-errand', [1, 0, 0, 0, 0]) },
      inventory: carrying({ coins: COINS }),
    });
    world.space.handleInteract(BOARD, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([1, 0, 0, 0, 0]);
    walk(world, alice.entityId, AT_BOARD);
    world.space.handleBuy(BOARD, 'dagger', alice.entityId);
    world.space.handleResetTalents(BOARD, alice.entityId);
    expect(inventoryOf(world, alice.entityId)).toEqual(carrying({ coins: COINS }));
    world.space.handleInteract(BOARD, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([1, 1, 0, 0, 0]);
  });

  it("counts meeting Pugnax and Sana in their halls toward Libus's errand, each asked to go on", () => {
    const world = graveyard();
    const alice = attachPlayer(world.space, AT_PUGNAX_NORTH, 'alice', { character: { quests: holding('newcomer-errand', [1, 1, 0, 0, 0]) } });
    world.space.handleInteract(PUGNAX, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([1, 1, 1, 0, 0]);
    walk(world, alice.entityId, AT_SANA_NORTH);
    world.space.handleInteract(SANA, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'newcomer-errand')).toEqual([1, 1, 1, 1, 0]);
  });

  it("counts standing at the Mystics' tower door on the committed square", () => {
    const world = loadWorld(loadSectorCache(DEV_SECTORS_DIRECTORY), registryJSON);
    const square = world.spaces.get(OUTDOOR_SPACE_ID)!.sectors.find((sector) => sector.name === 'EdariaSquare')!;
    const door = square.doors.find((candidate) => candidate.placement === 'building-tower-1')!;
    const { arrival } = resolveDoor(square, door, parseModelRegistry(registryJSON))!;
    const noon = 12 * 60 * 60;
    const { clock, space } = makeClockedSpace(world, OUTDOOR_SPACE_ID);
    const alice = attachPlayer(space, { x: arrival.x, z: arrival.z + 4 }, 'alice', {
      worldSeconds: noon,
      character: { quests: holding('newcomer-errand', [1, 1, 1, 1, 0]) },
    });
    expect(progressOf(space, alice.entityId, 'newcomer-errand')).toEqual([1, 1, 1, 1, 0]);
    clock.ms += 2000;
    space.handleMove({ ...arrival, facing: 180, gait: 'jog', placementRevision: 0 }, alice.entityId);
    expect(characterOf(space, alice.entityId).position).toEqual(arrival);
    expect(progressOf(space, alice.entityId, 'newcomer-errand')).toEqual([1, 1, 1, 1, 1]);
  });

  it("is Libus's errand to a newcomer: taken at Libus, done by a visit to Mercus, a read of the bounty board, a meeting with Pugnax and Sana, and a stand at the Mystics' tower door, and paid for at Libus, though none of Libus, Mercus, and the board carries a service", async () => {
    const world = graveyard();
    const alice = attachPlayer(world.space, AT_LIBUS, 'alice', { inventory: carrying({ coins: COINS }) });
    world.space.handleAcceptQuest(LIBUS, 'newcomer-errand', alice.entityId);
    world.space.handleTurnInQuest(LIBUS, 'newcomer-errand', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('newcomer-errand', [0, 0, 0, 0, 0]));
    walk(world, alice.entityId, AT_MERCUS);
    world.space.handleInteract(MERCUS, alice.entityId);
    walk(world, alice.entityId, AT_LIBUS);
    world.space.handleTurnInQuest(LIBUS, 'newcomer-errand', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('newcomer-errand', [1, 0, 0, 0, 0]));
    walk(world, alice.entityId, AT_BOARD);
    world.space.handleInteract(BOARD, alice.entityId);
    walk(world, alice.entityId, AT_TOWER_DOOR);
    walk(world, alice.entityId, AT_SANA_NORTH, { x: 55, z: 10 });
    world.space.handleInteract(SANA, alice.entityId);
    walk(world, alice.entityId, AT_PUGNAX_NORTH);
    world.space.handleInteract(PUGNAX, alice.entityId);
    walk(world, alice.entityId, AT_LIBUS, { x: 28, z: 17 });
    world.space.handleTurnInQuest(LIBUS, 'newcomer-errand', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: ['newcomer-errand'], bounties: [] });
    expect(inventoryOf(world, alice.entityId).coins).toBe(COINS + 15);
    // It pays no item, so its frame names none.
    expect(payloads(await collectMessages(alice.outbox), 'inventory').at(-1)).toEqual({ coins: COINS + 15, equipped: [], bag: [] });
  });

  it("sends a dreamer who finished Libus's errand east of the gate, taken at Libus and turned in at Verna in the committed Blossom Meadow", () => {
    const town = graveyard();
    const newcomer = attachPlayer(town.space, AT_LIBUS, 'newcomer');
    town.space.handleAcceptQuest(LIBUS, 'east-of-the-gate', newcomer.entityId);
    expect(questsOf(town.space, newcomer.entityId)).toEqual(NO_QUESTS);
    const alice = attachPlayer(town.space, AT_LIBUS, 'alice', { character: { quests: holding('newcomer-errand', [1, 1, 1, 1, 1]) } });
    town.space.handleTurnInQuest(LIBUS, 'newcomer-errand', alice.entityId);
    town.space.handleAcceptQuest(LIBUS, 'east-of-the-gate', alice.entityId);
    expect(questsOf(town.space, alice.entityId)).toEqual(holding('east-of-the-gate', [0], ['newcomer-errand']));

    const world = loadWorld(loadSectorCache(DEV_SECTORS_DIRECTORY), registryJSON);
    const meadow = world.spaces.get(OUTDOOR_SPACE_ID)!.sectors.find((sector) => sector.name === 'BlossomMeadow')!;
    const verna = meadow.npcs.find((npc) => npc.id === 'verna')!;
    const { space } = makeClockedSpace(world, OUTDOOR_SPACE_ID);
    const bob = attachPlayer(space, sectorPointInSpace(meadow, { x: verna.x + 1, z: verna.z + 1 }), 'bob', {
      character: { quests: holding('east-of-the-gate', [0], ['newcomer-errand']) },
      inventory: carrying({ coins: COINS }),
    });
    space.handleInteract(VERNA, bob.entityId);
    expect(progressOf(space, bob.entityId, 'east-of-the-gate')).toEqual([1]);
    space.handleTurnInQuest(VERNA, 'east-of-the-gate', bob.entityId);
    expect(questsOf(space, bob.entityId)).toEqual({ active: [], done: ['newcomer-errand', 'east-of-the-gate'], bounties: [] });
    expect(coinsOf(space, bob.entityId)).toBe(COINS + 10);
    // Asking her to take it in is itself the visit, as at any carrier.
    const carol = attachPlayer(space, sectorPointInSpace(meadow, { x: verna.x + 1, z: verna.z - 1 }), 'carol', {
      character: { quests: holding('east-of-the-gate', [0], ['newcomer-errand']) },
    });
    space.handleTurnInQuest(VERNA, 'east-of-the-gate', carol.entityId);
    expect(questsOf(space, carol.entityId)).toEqual({ active: [], done: ['newcomer-errand', 'east-of-the-gate'], bounties: [] });
  });

  it("chains Memor's quests, each offered only once the one before it is turned in", () => {
    const world = graveyard();
    const newcomer = attachPlayer(world.space, AT_MEMOR, 'newcomer');
    world.space.handleAcceptQuest(MEMOR, 'cracked-skulls', newcomer.entityId);
    world.space.handleAcceptQuest(MEMOR, 'into-the-crypt', newcomer.entityId);
    world.space.handleAcceptQuest(MEMOR, 'restless-graves', newcomer.entityId);
    expect(questsOf(world.space, newcomer.entityId)).toEqual(holding('restless-graves', [0]));

    const alice = attachPlayer(world.space, AT_MEMOR, 'alice', { character: { quests: holding('restless-graves', [4]) } });
    world.space.handleAcceptQuest(MEMOR, 'cracked-skulls', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('restless-graves', [4]));
    world.space.handleTurnInQuest(MEMOR, 'restless-graves', alice.entityId);
    world.space.handleAcceptQuest(MEMOR, 'into-the-crypt', alice.entityId);
    world.space.handleAcceptQuest(MEMOR, 'cracked-skulls', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(holding('cracked-skulls', [0], ['restless-graves']));

    const carol = attachPlayer(world.space, AT_MEMOR, 'carol', { character: { quests: holding('cracked-skulls', [3], ['restless-graves']) } });
    world.space.handleAcceptQuest(MEMOR, 'into-the-crypt', carol.entityId);
    world.space.handleTurnInQuest(MEMOR, 'cracked-skulls', carol.entityId);
    world.space.handleAcceptQuest(MEMOR, 'into-the-crypt', carol.entityId);
    expect(questsOf(world.space, carol.entityId)).toEqual(holding('into-the-crypt', [0, 0], ['restless-graves', 'cracked-skulls']));
  });

  it("pays its coins, its experience, and a piece of the dreamer's role's set on its turn-in, and with a full bag waits, granting nothing, until there is room", async () => {
    const world = graveyard();
    const caps = fullBag();
    const character = {
      progression: progression('fighter', { strike: 3 }),
      quests: holding('into-the-crypt', [1, 1], ['restless-graves', 'cracked-skulls']),
    };
    const alice = attachPlayer(world.space, AT_MEMOR, 'alice', { character, inventory: carrying({ coins: COINS, bag: caps }) });
    world.space.handleTurnInQuest(MEMOR, 'into-the-crypt', alice.entityId);
    expect(progressionOf(world.space, alice.entityId)).toEqual(character.progression);
    expect(questsOf(world.space, alice.entityId)).toEqual(character.quests);
    expect(inventoryOf(world, alice.entityId)).toEqual(carrying({ coins: COINS, bag: caps }));

    world.space.handleEquip(caps[0]!.id, undefined, alice.entityId);
    world.space.handleTurnInQuest(MEMOR, 'into-the-crypt', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: ['restless-graves', 'cracked-skulls', 'into-the-crypt'], bounties: [] });
    expect(progressionOf(world.space, alice.entityId)).toMatchObject(gained(1, 0, turnInExperience('into-the-crypt', 1)));
    const { coins, bag } = inventoryOf(world, alice.entityId);
    expect(coins).toBe(COINS + 250);
    // The neck piece, which the dreamer lacks, requiring the quest's level, the Necromancer's.
    const gear = bag.find(({ item }) => item.baseId !== 'cap')!.item;
    expect(gear).toMatchObject({ baseId: 'amulet', tier: 3, rarity: 'epic', line: 'fighter', requiredLevel: monsterKind('necromancer').level });
    expect(bag).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems);
    // The frame says what the turn-in gave, so the dreamer is told of the gear.
    expect(payloads(await collectMessages(alice.outbox), 'inventory').at(-1)).toMatchObject({
      coins: COINS + 250,
      rewarded: [{ kind: 'item', baseId: gear.baseId, tier: 3, rarity: 'epic', line: 'fighter' }],
    });
  });

  it('pays a bracelet of the set to a dreamer who owns its neck piece, and ordinary gear to one with no role', () => {
    const world = graveyard();
    const quests = holding('into-the-crypt', [1, 1], ['restless-graves', 'cracked-skulls']);
    const neck: ItemInstance = { id: '00000000-0000-7000-8000-000000000070', ...setPieceItem('amulet', 3, 'fighter', 1) };
    const alice = attachPlayer(world.space, AT_MEMOR, 'alice', {
      character: { progression: progression('fighter'), quests },
      inventory: carrying({ bag: [neck] }),
    });
    const bob = attachPlayer(world.space, AT_MEMOR, 'bob', { character: { quests } });
    for (const { entityId } of [alice, bob]) world.space.handleTurnInQuest(MEMOR, 'into-the-crypt', entityId);
    const given = (entityId: string) => inventoryOf(world, entityId).bag.find(({ item }) => item.id !== neck.id)!.item;
    expect(given(alice.entityId)).toMatchObject({ baseId: 'bracelet', tier: 3, rarity: 'epic', line: 'fighter' });
    expect(given(bob.entityId).line).toBeUndefined();
    expect(given(bob.entityId).rarity).not.toBe('epic');
  });

  it('shares a drive-off with every standing dreamer within the share radius, but not one who never fought it and lies fallen or stands far off', () => {
    const world = graveyard();
    const hunting = { quests: holding('restless-graves', [0]) };
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      character: { ...hunting, progression: progression('fighter', { strike: 25 }) },
      inventory: wearing(CUDGEL),
    });
    const near = attachPlayer(world.space, { x: 12, z: 12 }, 'near', { character: hunting });
    const fallen = attachPlayer(world.space, { x: 8, z: 12 }, 'fallen', { character: { ...hunting, energy: energy({ healthCurrent: 0 }) } });
    const far = attachPlayer(world.space, { x: 30, z: 10 }, 'far', { character: hunting });
    // A Skeleton's 300 health takes a fourth cudgel swing of 83.
    strike(world, GHOST, 4, alice.entityId);
    expect([alice, near, fallen, far].map((player) => progressOf(world.space, player.entityId, 'restless-graves')?.[0])).toEqual([1, 1, 0, 0]);
  });

  it("leaves a Skeleton Warrior's trophy for each sharer still collecting it, which a pick-up counts without the bag, however full", async () => {
    const world = graveyard('skeleton-warrior');
    const striker = { progression: progression('fighter', { strike: 25 }) };
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      outbox,
      character: { ...striker, quests: holding('cracked-skulls', [0], ['restless-graves']) },
      inventory: carrying({ worn: [CUDGEL], bag: fullBag() }),
    });
    const bob = attachPlayer(world.space, { x: 10.7, z: 10 }, 'bob', { character: striker, inventory: wearing(CUDGEL) });
    const done = attachPlayer(world.space, { x: 9.3, z: 10 }, 'done', {
      character: { ...striker, quests: holding('cracked-skulls', [3], ['restless-graves']) },
      inventory: wearing(CUDGEL),
    });
    // Three cudgels drive its 720 health off in three swings of 83 each.
    strike(world, GHOST, 3, alice.entityId, bob.entityId, done.entityId);
    const trophies = (messages: readonly SomnioMessage[]) => payloads(messages, 'loot').filter((loot) => loot.contents.kind === 'trophy');
    expect([trophies(await collectMessages(bob.outbox)), trophies(await collectMessages(done.outbox))]).toEqual([[], []]);
    const [trophy] = trophies(sent);
    expect(trophy?.contents).toEqual({ kind: 'trophy', monsterKind: 'skeleton-warrior' });

    walk(world, alice.entityId, { x: trophy!.x, z: trophy!.z });
    const before = sent.length;
    world.space.handlePickUp(trophy!.lootId, alice.entityId);
    expect(progressOf(world.space, alice.entityId, 'cracked-skulls')).toEqual([1]);
    expect(inventoryOf(world, alice.entityId).bag).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems);
    expect(sent.slice(before)).toEqual([
      { tag: 'lootGone', payload: { lootId: trophy!.lootId, taken: true } },
      { tag: 'inventory', payload: expect.objectContaining({ pickedUp: { kind: 'trophy', monsterKind: 'skeleton-warrior' } }) },
      { tag: 'quests', payload: framed(holding('cracked-skulls', [1], ['restless-graves'])) },
    ]);
  });
});

describe('the bounty board', () => {
  /** The Graveyard at noon of the board's day. */
  const graveyardOn = (day: number): Town => {
    const world = graveyard();
    world.wall.ms = noon(day);
    return world;
  };
  const striker = { progression: progression('fighter', { strike: 25 }) };
  const bountiesSent = (messages: readonly SomnioMessage[]) => payloads(messages, 'quests').map(({ bounties }) => bounties);
  /** The `quests` frame among `messages` and the frame right after it. */
  const questsAndNext = (messages: readonly SomnioMessage[]): SomnioMessage[] => {
    const at = messages.findIndex(({ tag }) => tag === 'quests');
    return messages.slice(at, at + 2);
  };
  /** Runs the simulation until the Skeleton driven off is back, which gives the striker their balance back too. */
  const awaitNextSkeleton = (world: Town): void => world.steps(Math.ceil(monsterKind('skeleton-minion').respawnSeconds / 0.05) + 1);

  it("tells a dreamer their bounties of the day as they join, and the next day's once, in the step that finds 00:00 UTC passed", () => {
    const world = graveyardOn(DAY);
    const alice = recordingOutbox();
    const bob = recordingOutbox();
    attachPlayer(world.space, AT_BOARD, 'alice', { outbox: alice.outbox });
    world.wall.ms += 3_600_000;
    attachPlayer(world.space, AT_MEMOR, 'bob', { outbox: bob.outbox });
    expect([bountiesSent(alice.sent.splice(0)), bountiesSent(bob.sent.splice(0))]).toEqual([[offered(DAY)], [offered(DAY)]]);
    expect(offered(DAY)).toHaveLength(1);

    world.wall.ms = boardTurnsAt(DAY) - 1;
    world.space.step(0);
    expect([bountiesSent(alice.sent), bountiesSent(bob.sent)]).toEqual([[], []]);
    world.wall.ms = boardTurnsAt(DAY);
    world.space.step(0);
    world.wall.ms += 3_600_000;
    world.space.step(0);
    expect([bountiesSent(alice.sent), bountiesSent(bob.sent)]).toEqual([[offered(DAY + 1)], [offered(DAY + 1)]]);
    expect(payloads([...alice.sent, ...bob.sent], 'bountiesRanOut')).toEqual([]);
  });

  it('lets a bounty held run out as the board turns, and tells its holder once', () => {
    const world = graveyardOn(DAY);
    const questId = bountyIdOf(offered(DAY)[0]!);
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { outbox });
    world.space.handleAcceptQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId).active.map((held) => held.questId)).toEqual([questId]);
    sent.length = 0;

    world.wall.ms = boardTurnsAt(DAY);
    world.space.step(0);
    world.wall.ms += 3_600_000;
    world.space.step(0);
    expect(questsOf(world.space, alice.entityId)).toEqual(NO_QUESTS);
    expect(sent.filter(({ tag }) => tag === 'quests' || tag === 'bountiesRanOut')).toEqual([
      { tag: 'quests', payload: { ...NO_QUESTS, bounties: offered(DAY + 1) } },
      { tag: 'bountiesRanOut', payload: { count: 1 } },
    ]);
  });

  it('changes nothing in a step whose clock went back to a day before the one the board turned to', () => {
    const world = graveyardOn(DAY + 1);
    const todays = offered(DAY + 1)[0]!;
    const held: QuestLog = { active: [{ questId: bountyIdOf(todays), progress: [1], definition: todays }], done: [], bounties: [] };
    const turnedIn: QuestLog = { active: [], done: [bountyIdOf(todays)], bounties: [] };
    const alice = recordingOutbox();
    const bob = recordingOutbox();
    const aliceId = attachPlayer(world.space, AT_BOARD, 'alice', { outbox: alice.outbox, character: { quests: held } }).entityId;
    const bobId = attachPlayer(world.space, AT_MEMOR, 'bob', { outbox: bob.outbox, character: { quests: turnedIn } }).entityId;
    alice.sent.length = 0;
    bob.sent.length = 0;

    world.wall.ms = noon(DAY);
    world.space.step(0);
    const carol = recordingOutbox();
    attachPlayer(world.space, AT_MEMOR, 'carol', { outbox: carol.outbox });
    const boardFrames = ({ sent }: { sent: readonly SomnioMessage[] }) => sent.filter(({ tag }) => tag === 'quests' || tag === 'bountiesRanOut');
    expect([boardFrames(alice), boardFrames(bob)]).toEqual([[], []]);
    expect([questsOf(world.space, aliceId), questsOf(world.space, bobId)]).toEqual([held, turnedIn]);
    expect(bountiesSent(carol.sent)).toEqual([[todays]]);
  });

  it('drops a bounty of an earlier day as its holder joins, and tells them right after their quests', () => {
    const world = graveyardOn(DAY + 1);
    const yesterdays = offered(DAY)[0]!;
    const todays = offered(DAY + 1)[0]!;
    const alice = recordingOutbox();
    const bob = recordingOutbox();
    attachPlayer(world.space, AT_BOARD, 'alice', {
      outbox: alice.outbox,
      character: { quests: { active: [{ questId: bountyIdOf(yesterdays), progress: [1], definition: yesterdays }], done: [], bounties: [] } },
    });
    const kept: QuestLog = { active: [{ questId: bountyIdOf(todays), progress: [1], definition: todays }], done: [], bounties: [] };
    attachPlayer(world.space, AT_MEMOR, 'bob', { outbox: bob.outbox, character: { quests: kept } });
    expect(questsAndNext(alice.sent)).toEqual([
      { tag: 'quests', payload: { ...NO_QUESTS, bounties: [todays] } },
      { tag: 'bountiesRanOut', payload: { count: 1 } },
    ]);
    expect(payloads(bob.sent, 'quests')).toEqual([{ ...kept, bounties: [todays] }]);
    expect(payloads(bob.sent, 'bountiesRanOut')).toEqual([]);
  });

  it('gives a bounty of the day at the board alone, by its definition, once a day', () => {
    const world = graveyardOn(DAY);
    const bounty = offered(DAY)[0]!;
    const questId = bountyIdOf(bounty);
    const alice = attachPlayer(world.space, AT_MEMOR, 'alice');
    world.space.handleAcceptQuest(BOARD, questId, alice.entityId);
    walk(world, alice.entityId, AT_BOARD);
    world.space.handleAcceptQuest(BOARD, bountyIdOf(offered(DAY + 1)[0]!), alice.entityId);
    world.space.handleAcceptQuest(BOARD, 'restless-graves', alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(NO_QUESTS);
    world.space.handleAcceptQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [{ questId, progress: [0], definition: bounty }], done: [], bounties: [] });

    const bob = attachPlayer(world.space, AT_MEMOR, 'bob');
    world.space.handleAcceptQuest(MEMOR, questId, bob.entityId);
    expect(questsOf(world.space, bob.entityId)).toEqual(NO_QUESTS);
    const carol = attachPlayer(world.space, AT_BOARD, 'carol', { character: { quests: { active: [], done: [questId], bounties: [] } } });
    world.space.handleAcceptQuest(BOARD, questId, carol.entityId);
    expect(questsOf(world.space, carol.entityId)).toEqual({ active: [], done: [questId], bounties: [] });
    world.wall.ms = noon(DAY + 1);
    world.space.step(0);
    expect(questsOf(world.space, carol.entityId)).toEqual(NO_QUESTS);
  });

  /** Five lands, the Graveyard, and the Library, the shop, and both halls, each keeping a Ghost in a far corner, on the day with its bounties. */
  const fiveLands = () => {
    const world = graveyardAmong([{ ...makeMonsterSpawn({ x: 18, z: 2 }), id: 'hall-ghost' }]);
    world.wall.ms = noon(DAY);
    const today = dayBounties(DAY, world.space.bountyLands);
    expect(today).toHaveLength(5);
    return { world, today, ofLand: (name: string): Bounty => today.find(({ land }) => land === name)! };
  };

  it("gives at the board the dreamer's three of the day alone, and at a land's keeper its own land's while it is one of them", () => {
    const { world, today, ofLand } = fiveLands();
    const library = ofLand('EdariaLibrary');
    const bounties = [library, ofLand('EdariaShop'), ofLand('EdariaFighterHall')];
    const taken = (entityId: string) => questsOf(world.space, entityId).active.map(({ questId }) => questId);

    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { character: { quests: { ...NO_QUESTS, bounties } } });
    for (const bounty of today) world.space.handleAcceptQuest(BOARD, bountyIdOf(bounty), alice.entityId);
    expect(taken(alice.entityId)).toEqual(today.filter(({ land }) => bounties.some((own) => own.land === land)).map(bountyIdOf));

    const bob = attachPlayer(world.space, AT_LIBUS, 'bob', { character: { quests: { ...NO_QUESTS, bounties } } });
    for (const bounty of today) world.space.handleAcceptQuest(LIBUS, bountyIdOf(bounty), bob.entityId);
    expect(taken(bob.entityId)).toEqual([bountyIdOf(library)]);
    const others = [ofLand('EdariaHealerHall'), ...bounties.slice(1)];
    const eve = attachPlayer(world.space, AT_LIBUS, 'eve', { character: { quests: { ...NO_QUESTS, bounties: others } } });
    world.space.handleAcceptQuest(LIBUS, bountyIdOf(library), eve.entityId);
    expect(taken(eve.entityId)).toEqual([]);
  });

  it("pays a finished bounty at its land's keeper alone, once", () => {
    const { world, ofLand } = fiveLands();
    const library = ofLand('EdariaLibrary');
    const finished: QuestLog = { ...NO_QUESTS, active: [{ questId: bountyIdOf(library), progress: [library.count], definition: library }] };
    const carol = attachPlayer(world.space, AT_BOARD, 'carol', { character: { quests: finished } });
    const purse = inventoryOf(world, carol.entityId).coins;
    world.space.handleTurnInQuest(BOARD, bountyIdOf(library), carol.entityId);
    expect([questsOf(world.space, carol.entityId), inventoryOf(world, carol.entityId).coins]).toEqual([finished, purse]);
    walk(world, carol.entityId, AT_LIBUS);
    for (let turn = 0; turn < 2; turn += 1) world.space.handleTurnInQuest(LIBUS, bountyIdOf(library), carol.entityId);
    expect([questsOf(world.space, carol.entityId), inventoryOf(world, carol.entityId).coins]).toEqual([
      { ...NO_QUESTS, done: [bountyIdOf(library)] },
      purse + library.reward.coins,
    ]);
  });

  it('keeps the three of the day through a level risen, one given up, a rejoin, and a restart, and chooses anew the next day', () => {
    const { world } = fiveLands();
    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { character: { progression: { ...progression('fighter'), experience: 1500 } } });
    const three = bountiesOf(world.space, alice.entityId);
    expect(three).toHaveLength(3);
    const [first, second] = three.map(bountyIdOf) as [`bounty:${string}`, `bounty:${string}`, `bounty:${string}`];
    world.space.handleAcceptQuest(BOARD, first, alice.entityId);
    world.space.handleAcceptQuest(BOARD, second, alice.entityId);
    world.space.handleAbandonQuest(first, alice.entityId);
    const { checkpoint } = world.space.handOver(alice.entityId, true)!;
    expect(checkpoint.character.quests.bounties).toEqual(three);

    const restarted = fiveLands().world;
    const risen = { quests: checkpoint.character.quests, progression: { ...checkpoint.character.progression, level: 12 } };
    const back = attachPlayer(restarted.space, AT_BOARD, 'alice', { character: risen });
    expect(bountiesOf(restarted.space, back.entityId)).toEqual(three);
    restarted.space.handleAcceptQuest(BOARD, first, back.entityId);
    expect(questsOf(restarted.space, back.entityId).active.map(({ questId }) => questId)).toEqual([second, first]);
    restarted.wall.ms = noon(DAY + 1);
    restarted.space.step(0);
    expect(bountiesOf(restarted.space, back.entityId).map(({ day }) => day)).toEqual([DAY + 1, DAY + 1, DAY + 1]);
  });

  it('pays a bounty whose terms the world no longer sets, finished, at the board by its saved terms', () => {
    const world = graveyardOn(DAY);
    const stray: Bounty = { ...offered(DAY)[0]!, monsterKind: 'wolf', land: 'NorthWood', reward: { coins: 40 } };
    const questId = bountyIdOf(stray);
    const quests: QuestLog = { active: [{ questId, progress: [stray.count], definition: stray }], done: [], bounties: [] };
    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { character: { quests }, inventory: carrying({ coins: COINS }) });
    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: [questId], bounties: [] });
    expect(inventoryOf(world, alice.entityId).coins).toBe(COINS + 40);
  });

  it('counts a drive-off of its kind in its land, and pays its coins and an uncommon item at the board once', () => {
    const day = dayAsking('driveOff');
    const world = graveyardOn(day);
    const bounty = offered(day)[0]!;
    const questId = bountyIdOf(bounty);
    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { character: striker, inventory: carrying({ coins: COINS, worn: [CUDGEL] }) });
    world.space.handleAcceptQuest(BOARD, questId, alice.entityId);
    walk(world, alice.entityId, BESIDE_GHOST);
    // A Skeleton's 300 health takes a fourth cudgel swing of 83.
    strike(world, GHOST, 4, alice.entityId);
    expect(progressOf(world.space, alice.entityId, questId)).toEqual([1]);
    awaitNextSkeleton(world);
    strike(world, 'monster:2', 4, alice.entityId);
    expect(progressOf(world.space, alice.entityId, questId)).toEqual([bounty.count]);

    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    expect(progressOf(world.space, alice.entityId, questId)).toEqual([bounty.count]);
    walk(world, alice.entityId, AT_BOARD);
    const before = inventoryOf(world, alice.entityId);
    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: [questId], bounties: [] });
    const { coins, bag } = inventoryOf(world, alice.entityId);
    expect(coins).toBe(before.coins + bounty.reward.coins);
    // The space's loot rolls land at the top of every range, which a quest's own odds make rare.
    expect(bag.slice(before.bag.length).map(({ item }) => [item.tier, item.rarity])).toEqual([[bounty.reward.gear, 'uncommon']]);
  });

  it('with a full bag waits, granting nothing, until there is room', () => {
    const day = dayAsking('collect');
    const world = graveyardOn(day);
    const bounty = offered(day)[0]!;
    const questId = bountyIdOf(bounty);
    const caps = fullBag();
    const quests: QuestLog = { active: [{ questId, progress: [bounty.count], definition: bounty }], done: [], bounties: [] };
    const alice = attachPlayer(world.space, AT_BOARD, 'alice', { character: { quests }, inventory: carrying({ coins: COINS, bag: caps }) });
    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual(quests);
    expect(inventoryOf(world, alice.entityId)).toEqual(carrying({ coins: COINS, bag: caps }));

    world.space.handleEquip(caps[0]!.id, undefined, alice.entityId);
    world.space.handleTurnInQuest(BOARD, questId, alice.entityId);
    expect(questsOf(world.space, alice.entityId)).toEqual({ active: [], done: [questId], bounties: [] });
    expect(inventoryOf(world, alice.entityId).coins).toBe(COINS + bounty.reward.coins);
    expect(inventoryOf(world, alice.entityId).bag).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems);
  });

  it("leaves a Skeleton's trophy for a dreamer gathering them for a bounty, which a pick-up counts", () => {
    const day = dayAsking('collect');
    const world = graveyardOn(day);
    const bounty = offered(day)[0]!;
    const questId = bountyIdOf(bounty);
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      outbox,
      character: { ...striker, quests: { active: [{ questId, progress: [0], definition: bounty }], done: [], bounties: [] } },
      inventory: wearing(CUDGEL),
    });
    strike(world, GHOST, 4, alice.entityId);
    const trophy = payloads(sent, 'loot').find((loot) => loot.contents.kind === 'trophy');
    expect(trophy?.contents).toEqual({ kind: 'trophy', monsterKind: 'skeleton-minion' });
    walk(world, alice.entityId, { x: trophy!.x, z: trophy!.z });
    world.space.handlePickUp(trophy!.lootId, alice.entityId);
    expect(progressOf(world.space, alice.entityId, questId)).toEqual([1]);
  });
});
