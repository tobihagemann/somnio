import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BOSS_MOVES,
  COMBAT,
  FALLEN_BODY_BEHIND,
  OUTDOOR_SPACE_ID,
  TELEGRAPHS,
  isBaseItemId,
  isWardrobeBase,
  monsterKind,
  reachDistance,
  setPieceItem,
  distance,
} from '@somnio/core';
import type {
  BossMoves,
  Character,
  DueBossMoves,
  EliteTraitId,
  Inventory,
  ItemInstance,
  MonsterKindId,
  People,
  Point,
  Sector,
  TelegraphArea,
} from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { SomnioMessage } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import { seededRandom } from '../src/world/random.ts';
import type { RandomSource } from '../src/world/random.ts';
import {
  BESIDE_GHOST,
  COINS,
  CUDGEL,
  FALLEN_BESIDE_GHOST,
  FULL_VIGIL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  RESPAWN_MS,
  STRIKER,
  WAND,
  arena,
  attackGhost,
  carrying,
  characterOf,
  coinsLying,
  coinsOf,
  energy,
  energyOf,
  engage,
  face,
  progression,
  payloads,
  runSwings,
  strikeAndLeave,
  wearing,
} from './support/combat.ts';
import { collectMessages, entities, entityMoves, recordingOutbox, serverSays, vitalsOutbox } from './support/frames.ts';
import {
  attachPlayer,
  landsAtCenter,
  makeClockedSpace,
  makeMonsterGround,
  makeMonsterSpawn,
  makeNPC,
  makeSector,
  makeSectorLine,
  makeWorld,
  unconditionalSteps,
} from './support/sectorFactory.ts';
import type { AttachPlayerOptions } from './support/sectorFactory.ts';
import type * as MonsterKinds from '../../core/src/monsterKinds.ts';

/** The area a test lays the Necromancer's wail out as, a ring or a line in place of its circle, or its own while none is set. */
const wailArea = vi.hoisted(() => ({ current: undefined as TelegraphArea | undefined }));
/** The moves a test gives a boss in place of its own, or its own while none are set. */
const bossMoveList = vi.hoisted(() => ({ current: undefined as DueBossMoves['moves'] | undefined }));
vi.mock('../../core/src/monsterKinds.ts', async (importOriginal) => {
  const original = await importOriginal<typeof MonsterKinds>();
  return {
    ...original,
    TELEGRAPHS: {
      get wail() {
        return wailArea.current === undefined ? original.TELEGRAPHS.wail : { ...original.TELEGRAPHS.wail, area: wailArea.current };
      },
    },
    bossMoves: (id: MonsterKindId): BossMoves | undefined => {
      const own = original.bossMoves(id);
      return own?.schedule !== 'due' || bossMoveList.current === undefined ? own : { ...own, moves: bossMoveList.current };
    },
  };
});
afterEach(() => {
  wailArea.current = undefined;
  bossMoveList.current = undefined;
});

/** A Fighter whose one landed cudgel swing drives off any nightmare short of a boss. */
const SLAYER: Partial<Character> = { progression: progression('fighter', { strike: 500 }) };

/**
 * From the moment it is called, a probe that sets the clock `ms` past that moment, steps the space
 * once, and reports what `sent` holds by then of the Ghost leaving and of `monster:2`, the nightmare
 * that takes its place, arriving.
 */
function ends(clock: { ms: number }, space: SpaceActor, sent: readonly SomnioMessage[]) {
  const from = clock.ms;
  return (ms: number) => {
    clock.ms = from + ms;
    space.step(0.05);
    return {
      left: payloads(sent, 'leave').filter((leave) => leave.entityId === GHOST),
      next: entities(sent).flatMap(({ id, condition }) => (id === 'monster:2' ? [{ id, condition }] : [])),
    };
  };
}

describe('attacking a nightmare', () => {
  const blowsBy = (messages: readonly SomnioMessage[], attackerId: string) => payloads(messages, 'blow').filter((blow) => blow.attackerId === attackerId);

  it.each([
    ['bare hands', wearing(), 8],
    ['the cudgel', wearing(CUDGEL), 18],
    ["bare hands, for a cudgel above the dreamer's level,", wearing({ ...CUDGEL, requiredLevel: 2 }), 8],
  ])(
    'swings at the target once per swing interval while Attack is on, each for the balance %s cost, and a miss costs it too',
    async (_label, inventory, cost) => {
      const { clock, space, dice } = arena();
      dice.hit = false;
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory });
      attackGhost(space, alice.entityId);
      space.step(0);
      expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100 - cost);
      clock.ms += 999;
      space.step(0);
      expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100 - cost);
      clock.ms += 1;
      space.step(0);
      expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100 - 2 * cost);
      const messages = await collectMessages(alice.outbox);
      const miss = { attackerId: alice.entityId, targetId: GHOST, hit: false };
      expect(blowsBy(messages, alice.entityId)).toEqual([miss, miss]);
      expect(payloads(messages, 'condition')).toEqual([]);
    },
  );

  it('does not swing with no balance', async () => {
    const { space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ balanceCurrent: 0 }) } });
    const before = energyOf(space, alice.entityId);
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(energyOf(space, alice.entityId)).toEqual(before);
    expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toEqual([]);
  });

  it('spends nothing while the target stands out of reach, and swings once the dreamer steps into reach', async () => {
    const { clock, space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, { x: 10, z: 10.9 }, 'alice');
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
    space.handleMove({ ...BESIDE_GHOST, facing: 180, gait: 'walk', placementRevision: 0 }, alice.entityId);
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(92);
    expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toHaveLength(1);
  });

  it('swings at nothing while the target stands behind the dreamer, and swings once they turn to it', async () => {
    const { space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    // She faces south, away from the Ghost north of her.
    engage(space, GHOST, alice.entityId);
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
    face(space, alice.entityId, GHOST_AT);
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(92);
    expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toHaveLength(1);
  });

  it.each<[string, (space: SpaceActor, aliceId: string, bobId: string) => void]>([
    ['without a target', () => {}],
    ['with an NPC as the target', (space, aliceId) => space.handleTarget('npc:TestSector/guard', aliceId)],
    ['with another dreamer as the target', (space, aliceId, bobId) => space.handleTarget(bobId, aliceId)],
  ])('refuses slot 1 %s, swinging at nothing, not even the nightmare in reach in front', async (_label, choose) => {
    const { clock, space, dice } = arena({ npcs: [makeNPC('guard', { x: 11, z: 10.7 }, { greeting: 'Hello.' })] });
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    const bob = attachPlayer(space, { x: 9.4, z: 10.7 }, 'bob');
    face(space, alice.entityId, GHOST_AT);
    choose(space, alice.entityId, bob.entityId);
    space.handleEngage(true, alice.entityId);
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
    expect(energyOf(space, bob.entityId).healthCurrent).toBe(100);
    expect(blowsBy(await collectMessages(bob.outbox), alice.entityId)).toEqual([]);
  });

  describe('beside a second nightmare', () => {
    const TARGET_AT = { x: 9.7, z: 10 };
    /** In reach and in front of a dreamer at `BESIDE_GHOST` facing the target, and nearer to them than the target. */
    const NEARER_AT = { x: 10.35, z: 10.15 };
    const NEARER = 'monster:2';
    const twoGhosts = () => arena({ monsterSpawns: [makeMonsterSpawn(TARGET_AT), { ...makeMonsterSpawn(NEARER_AT), id: 'spawn-2' }] });

    it('swings at the target alone, never at the nearer one standing in front', async () => {
      const { clock, space } = twoGhosts();
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: STRIKER, inventory: wearing(CUDGEL) });
      const watcher = attachPlayer(space, { x: 15, z: 15 }, 'watcher');
      face(space, alice.entityId, TARGET_AT);
      engage(space, GHOST, alice.entityId);
      runSwings({ space, clock }, 3);
      const messages = await collectMessages(watcher.outbox);
      expect(blowsBy(messages, alice.entityId).map((blow) => blow.targetId)).toEqual([GHOST, GHOST, GHOST]);
      expect(payloads(messages, 'condition').filter((sent) => sent.entityId === NEARER)).toEqual([]);
    });

    it('swings at nothing while the target stands out of reach, though another stands in reach in front', async () => {
      const { clock, space, dice } = twoGhosts();
      dice.hit = false;
      // In reach of the nearer one, due south of it, and out of the target's reach.
      const alice = attachPlayer(space, { x: NEARER_AT.x, z: NEARER_AT.z + 0.65 }, 'alice');
      face(space, alice.entityId, NEARER_AT);
      engage(space, GHOST, alice.entityId);
      runSwings({ space, clock }, 3);
      expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
      expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toEqual([]);
    });

    it('keeps Attack on when the target changes to the other nightmare, and swings at that one', async () => {
      const { clock, space, dice } = twoGhosts();
      dice.hit = false;
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
      face(space, alice.entityId, NEARER_AT);
      engage(space, GHOST, alice.entityId);
      space.handleTarget(NEARER, alice.entityId);
      space.step(0);
      clock.ms += 1000;
      space.step(0);
      expect(blowsBy(await collectMessages(alice.outbox), alice.entityId).map((blow) => blow.targetId)).toEqual([NEARER, NEARER]);
    });
  });

  it('switches Attack off for a dreamer who cannot mend when the target changes to anything but a nightmare, and keeps it off on changing back', async () => {
    const { clock, space, dice } = arena({ npcs: [makeNPC('guard', { x: 11, z: 10.7 }, { greeting: 'Hello.' })] });
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    attackGhost(space, alice.entityId);
    space.handleTarget('npc:TestSector/guard', alice.entityId);
    space.handleTarget(GHOST, alice.entityId);
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
    expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toEqual([]);
  });

  it('switches Attack off once its target is driven off, swinging at none that takes its place', async () => {
    const { clock, space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    runSwings({ space, clock }, 3);
    clock.ms += RESPAWN_MS;
    space.step(0);
    steps(60);
    const messages = await collectMessages(alice.outbox);
    expect(entities(messages).at(-1)).toMatchObject({ id: 'monster:2', condition: 'hale' });
    expect(blowsBy(messages, alice.entityId).map((blow) => blow.targetId)).toEqual([GHOST, GHOST, GHOST]);
  });

  it('switches Attack off when the dreamer falls, so once raised they swing no more until they switch it on', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ healthCurrent: 9 }) } });
    // In the Ghost's reach as well as in Alice's touch, so it fights the Healer where it stands, in Alice's swing.
    const healer = attachPlayer(space, { x: 10.5, z: 10.5 }, 'healer', {
      character: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) },
      inventory: wearing(MOONSTONE),
    });
    attackGhost(space, alice.entityId);
    steps(1);
    expect(space.isFallen(alice.entityId)).toBe(true);
    engage(space, alice.entityId, healer.entityId);
    steps(140);
    expect(space.isFallen(alice.entityId)).toBe(false);
    steps(40);
    // The fall laid her back from the Ghost, so she steps up to it again.
    space.handleMove({ ...BESIDE_GHOST, facing: 180, gait: 'walk', placementRevision: 0 }, alice.entityId);
    space.handleEngage(true, alice.entityId);
    steps(1);
    // The swing before she fell, then the one she switched on again for.
    expect(blowsBy(await collectMessages(alice.outbox), alice.entityId)).toHaveLength(2);
  });

  /** A Ghost has 60 health, is grazed by any hit, and is wounded at 45 or less: bare hands take 4 a hit, the cudgel 8. */
  it.each([
    ['bare hands', wearing(), 4],
    ['the cudgel', wearing(CUDGEL), 2],
  ])('harms by what is in hand: %s', async (_label, inventory, hitsToWound) => {
    const { clock, space } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory });
    const before = attachPlayer(space, { x: 15, z: 15 }, 'before');
    const after = attachPlayer(space, { x: 16, z: 16 }, 'after');
    const ghostConditions = async (watcher: { outbox: ConnectionOutbox }) =>
      payloads(await collectMessages(watcher.outbox), 'condition').filter((sent) => sent.entityId === GHOST);
    attackGhost(space, alice.entityId);
    runSwings({ space, clock }, hitsToWound - 1);
    expect(await ghostConditions(before)).toEqual([{ entityId: GHOST, condition: 'grazed' }]);
    space.step(0);
    expect(await ghostConditions(after)).toEqual([
      { entityId: GHOST, condition: 'grazed' },
      { entityId: GHOST, condition: 'wounded' },
    ]);
  });

  it('lets a nightmare driven off lie for its lie time, and refills its spawn after the respawn time from its fall', () => {
    const { clock, space } = arena();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    expect(
      payloads(sent, 'condition')
        .filter((condition) => condition.entityId === GHOST)
        .at(-1),
    ).toEqual({ entityId: GHOST, condition: 'fallen' });
    const lie = COMBAT.lieSeconds.nightmare * 1000;
    const after = ends(clock, space, sent);
    expect([after(lie - 50), after(lie), after(RESPAWN_MS - 50), after(RESPAWN_MS)]).toEqual([
      { left: [], next: [] },
      { left: [{ entityId: GHOST, leftGame: false }], next: [] },
      { left: [{ entityId: GHOST, leftGame: false }], next: [] },
      { left: [{ entityId: GHOST, leftGame: false }], next: [{ id: 'monster:2', condition: 'hale' }] },
    ]);
  });

  it("refills a spawn with a respawn time of its own after that time from the fall, in place of its kind's", () => {
    const { clock, space } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), respawnSeconds: 600 }] });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: SLAYER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(payloads(sent, 'condition')).toContainEqual({ entityId: GHOST, condition: 'fallen' });
    const after = ends(clock, space, sent);
    const next = [{ id: 'monster:2', condition: 'hale' }];
    expect([after(RESPAWN_MS), after(600_000 - 50), after(600_000)].map((end) => end.next)).toEqual([[], [], next]);
  });

  it('splits the bounty among the standing dreamers within the share radius, and gives each of them the experience in full', async () => {
    const { clock, space } = arena();
    const striker = attachPlayer(space, BESIDE_GHOST, 'striker', { character: STRIKER, inventory: carrying({ coins: COINS, worn: [CUDGEL] }) });
    const near = attachPlayer(space, { x: 10, z: 15.9 }, 'near', { character: STRIKER, inventory: carrying({ coins: COINS }) });
    const far = attachPlayer(space, { x: 10, z: 16.1 }, 'far', { character: STRIKER, inventory: carrying({ coins: COINS }) });
    const fallen = attachPlayer(space, { x: 12, z: 10 }, 'fallen', {
      character: { ...STRIKER, energy: energy({ healthCurrent: 0 }) },
      inventory: carrying({ coins: COINS }),
    });
    attackGhost(space, striker.entityId);
    runSwings({ space, clock }, 3);
    const experience = (entityId: string) => characterOf(space, entityId).progression.experience;
    expect([striker, near, far, fallen].map((player) => coinsOf(space, player.entityId))).toEqual([COINS, COINS, COINS, COINS]);
    const paid = experience(striker.entityId);
    expect(paid).toBeGreaterThan(0);
    expect([striker, near, far, fallen].map((player) => experience(player.entityId))).toEqual([paid, paid, 0, 0]);
    expect((await Promise.all([striker, near, far, fallen].map((player) => collectMessages(player.outbox)))).map(coinsLying)).toEqual([6, 6, 0, 0]);
  });

  it('splits the bounty only among those still in the space, not one who fought it and left', async () => {
    const { clock, space } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: STRIKER, inventory: wearing(CUDGEL) });
    const bob = attachPlayer(space, { x: 10, z: 9.3 }, 'bob', { character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    attackGhost(space, bob.entityId);
    space.step(0);
    space.handOver(alice.entityId, false);
    clock.ms += 1000;
    space.step(0);
    expect(coinsLying(await collectMessages(bob.outbox))).toBe(monsterKind('ghost').bounty);
  });
});

describe('a join', () => {
  it('gives the pools the maxima the ranks give, whatever the row held, and no more in them than that', () => {
    const { space } = arena({}, { ghost: false });
    const tough = attachPlayer(space, { x: 5, z: 5 }, 'tough', { character: { progression: progression('fighter', { strike: 1, toughening: 2 }) } });
    // A Vigil's lean adds 3 Health, 3 Balance, and 2 Spirit to what the ranks give.
    expect(energyOf(space, tough.entityId)).toMatchObject({ healthCurrent: 100, healthMax: 123 });
    const stale = energy({ healthCurrent: 150, healthMax: 150, spiritCurrent: 130, spiritMax: 130 });
    const plain = attachPlayer(space, { x: 6, z: 5 }, 'plain', { character: { energy: stale } });
    expect(energyOf(space, plain.entityId)).toEqual({ ...FULL_VIGIL, balanceCurrent: 100 });
  });
});

describe("the peoples' traits", () => {
  /** A dreamer of the people at 50 Health. */
  const hurt = (people: People): AttachPlayerOptions => ({ character: { people, energy: energy({ healthCurrent: 50 }) } });

  /** 199 steps are 9.95 s: 9.95 Health at the rate everyone gets back, 14.93 half again as fast, and 12.44 a quarter faster. */
  it("gives Health back outside a fight by the peoples' traits: a Sopor's half again as fast, and a quarter faster within 5 m of another dreamer, a standing Lumina", () => {
    const { space, steps } = arena({}, { ghost: false });
    const dreamers = [
      attachPlayer(space, { x: 2, z: 2 }, 'vigil', hurt('vigils')),
      attachPlayer(space, { x: 2, z: 18 }, 'sopor', hurt('sopors')),
      attachPlayer(space, { x: 15, z: 10 }, 'lumina', hurt('lumina')),
      attachPlayer(space, { x: 15, z: 14.9 }, 'warmed', hurt('vigils')),
      attachPlayer(space, { x: 15, z: 4.9 }, 'beyond', hurt('vigils')),
    ];
    attachPlayer(space, { x: 2, z: 4 }, 'fallen', { character: { people: 'lumina', energy: energy({ healthCurrent: 0 }) } });
    steps(199);
    expect(dreamers.map(({ entityId }) => energyOf(space, entityId).healthCurrent)).toEqual([59, 64, 59, 62, 59]);
  });

  it("gives Health back in a fight at the rate everyone gets back, whatever the peoples' traits", () => {
    /** The Health of a dreamer of the people the Ghost fights, which misses, after 199 steps, with a Lumina 4.2 m off, beyond its notice, or none. */
    const foughtAfter = (people: People, lumina: boolean): number => {
      const { space, dice, steps } = arena();
      dice.hit = false;
      const fought = attachPlayer(space, BESIDE_GHOST, 'fought', hurt(people));
      if (lumina) attachPlayer(space, { x: BESIDE_GHOST.x, z: BESIDE_GHOST.z + 4.2 }, 'lumina', hurt('lumina'));
      steps(199);
      return energyOf(space, fought.entityId).healthCurrent;
    };
    expect([foughtAfter('sopors', false), foughtAfter('vigils', true)]).toEqual([59, 59]);
  });
});

describe('what the gear worn adds', () => {
  const SHIELD: ItemInstance = { id: '00000000-0000-7000-8000-000000000011', ...common('shield') };
  const STOUT_SHIELD: ItemInstance = { ...SHIELD, rarity: 'uncommon', affixes: [{ affixId: 'health', value: 8 }] };
  const GUARDING_SHIELD: ItemInstance = { ...SHIELD, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 3 }] };
  const AMULET: ItemInstance = {
    id: '00000000-0000-7000-8000-000000000012',
    ...common('amulet'),
    rarity: 'uncommon',
    affixes: [
      { affixId: 'steadiness', value: 15 },
      { affixId: 'spirit-recovery', value: 15 },
    ],
  };

  it('settles the pool maxima as an item that adds to one is put away and worn again, with no more in a pool than its maximum', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', {
      character: { energy: energy({ healthCurrent: 108, healthMax: 108 }) },
      inventory: wearing(STOUT_SHIELD),
    });
    space.handleUnequip('offHand', alice.entityId);
    space.handleEquip(STOUT_SHIELD.id, undefined, alice.entityId);
    const health = payloads(await collectMessages(alice.outbox), 'energy').map(({ healthCurrent, healthMax }) => [healthCurrent, healthMax]);
    // A Vigil's 103 Health, and 8 more with the shield.
    expect(health).toEqual([
      [108, 111],
      [103, 103],
      [103, 111],
    ]);
  });

  /**
   * Beside a Ghost that misses, 99 steps are 4.95 s: 64.35 balance at the rate of a dreamer with no
   * role, whatever they wear. Spirit comes back at the rate outside a fight for the step before the
   * Ghost notices them, 0.5, then 4.9 in the fight, or 5.64 at 15% more.
   */
  it.each([
    ['nothing', wearing(), 94, 55],
    ['an amulet of a larger Balance and a quicker Spirit', wearing(AMULET), 94, 56],
  ])('recovers Balance by the rate of the role alone, and Spirit by the rates of what is worn: %s', (_label, inventory, balance, spirit) => {
    const { space, dice, steps } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ balanceCurrent: 30, spiritCurrent: 50 }) }, inventory });
    steps(99);
    expect(energyOf(space, alice.entityId)).toMatchObject({ balanceCurrent: balance, spiritCurrent: spirit });
  });

  /** A roll of 0.7 lands over a Ghost's 0.6, but under it with a stumble's 0.15 more, which a swing short of Balance makes, bare hands costing 8. */
  it.each([
    ['standing firm', 100, false],
    ['stumbling', 1, true],
  ])("lands a Ghost's strike more often on a dreamer who stumbles: %s", async (_label, balanceCurrent, hit) => {
    const sector = makeSector('TestSector', { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] });
    const { clock, space } = makeClockedSpace(makeWorld([sector]), OUTDOOR_SPACE_ID, { random: { nextUInt32: () => Math.floor(0.7 * 0x1_0000_0000) } });
    clock.ms = RESPAWN_MS;
    space.step(0);
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ balanceCurrent }) } });
    attackGhost(space, alice.entityId);
    clock.ms += 50;
    space.step(0.05);
    expect(payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === GHOST)).toEqual([
      { attackerId: GHOST, targetId: alice.entityId, hit, ...(hit ? { amount: 9 } : { avoided: 'dodge' }) },
    ]);
  });

  /** A roll of 0.55 lands under a Ghost's 0.6, and under it less the common shield's 4 Guard, but not less 7, a miss the shield blocks. */
  it.each([
    ['nothing', wearing(), { hit: true, amount: 9 }],
    ['a common shield', wearing(SHIELD), { hit: true, amount: 9 }],
    ['a shield that rolled Guard', wearing(GUARDING_SHIELD), { hit: false, avoided: 'block' }],
  ])("lands a Ghost's strike by the Guard worn: %s", async (_label, inventory, struck) => {
    const sector = makeSector('TestSector', { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] });
    const { clock, space } = makeClockedSpace(makeWorld([sector]), OUTDOOR_SPACE_ID, { random: { nextUInt32: () => Math.floor(0.55 * 0x1_0000_0000) } });
    clock.ms = RESPAWN_MS;
    space.step(0);
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory });
    face(space, alice.entityId, GHOST_AT);
    clock.ms += 50;
    space.step(0.05);
    expect(payloads(await collectMessages(alice.outbox), 'blow')).toEqual([{ attackerId: GHOST, targetId: alice.entityId, ...struck }]);
  });

  /** The same roll of 0.55, from behind a dreamer who joins facing south, away from the Ghost to her north: her Guard holds nothing off. */
  it("lands a Ghost's strike from behind whatever the Guard worn", async () => {
    const sector = makeSector('TestSector', { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] });
    const { clock, space } = makeClockedSpace(makeWorld([sector]), OUTDOOR_SPACE_ID, { random: { nextUInt32: () => Math.floor(0.55 * 0x1_0000_0000) } });
    clock.ms = RESPAWN_MS;
    space.step(0);
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(GUARDING_SHIELD) });
    clock.ms += 50;
    space.step(0.05);
    expect(payloads(await collectMessages(alice.outbox), 'blow')).toEqual([{ attackerId: GHOST, targetId: alice.entityId, hit: true, amount: 9 }]);
  });
});

/** Every dreamer the Ghost strikes here stands in its reach, so it strikes them where it stands. */
describe('a nightmare striking', () => {
  it('takes health and a little balance, both there in a snapshot taken at once', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    steps(1);
    expect(energyOf(space, alice.entityId)).toMatchObject({ healthCurrent: 91, balanceCurrent: 95 });
    expect(payloads(await collectMessages(alice.outbox), 'blow')).toEqual([{ attackerId: GHOST, targetId: alice.entityId, hit: true, amount: 9 }]);
  });

  it('strikes on its own rhythm, and announces a miss without harm', async () => {
    const { space, dice, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    face(space, alice.entityId, GHOST_AT);
    dice.hit = false;
    steps(31);
    const blows = payloads(await collectMessages(alice.outbox), 'blow');
    // One at once, the next a second and a half later.
    expect(blows).toEqual([
      { attackerId: GHOST, targetId: alice.entityId, hit: false, avoided: 'dodge' },
      { attackerId: GHOST, targetId: alice.entityId, hit: false, avoided: 'dodge' },
    ]);
    // Only the unit she recovers meanwhile.
    expect(energyOf(space, alice.entityId).healthCurrent).toBe(101);
  });

  it('fells a dreamer at zero health: they cannot move, the nightmare lets them be, and others are told only that', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ healthCurrent: 9 }) } });
    const watcher = attachPlayer(space, { x: 15, z: 15 }, 'watcher', { character: { energy: FULL_VIGIL } });
    steps(1);
    space.flushMoves();
    expect(space.isFallen(alice.entityId)).toBe(true);
    space.handleMove({ x: 10, z: 11, facing: 0, gait: 'jog', placementRevision: 0 }, alice.entityId);
    steps(40);
    space.flushMoves();
    expect(characterOf(space, alice.entityId)).toMatchObject({ position: FALLEN_BESIDE_GHOST, energy: { healthCurrent: 0 } });

    const mine = await collectMessages(alice.outbox);
    // One when they fell, one for the move they then tried.
    expect(payloads(mine, 'correction')).toEqual([FALLEN_BESIDE_GHOST, FALLEN_BESIDE_GHOST]);
    expect(payloads(mine, 'blow')).toHaveLength(1);
    const seen = (await collectMessages(watcher.outbox)).slice(7);
    expect(payloads(seen, 'condition')).toEqual([{ entityId: alice.entityId, condition: 'fallen' }]);
    // She lies due south, the way it already faced, so it neither moved nor turned.
    expect(entityMoves(seen).filter((move) => move.id === GHOST)).toEqual([]);
    expect(seen.map((message) => message.tag)).not.toContain('energy');
  });

  it("lays a felled dreamer back along the way they face by their people's body, which they and everyone who sees them are told", async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { people: 'sopors', energy: energy({ healthCurrent: 9 }) } });
    const watcher = attachPlayer(space, { x: 15, z: 15 }, 'watcher');
    face(space, alice.entityId, { x: BESIDE_GHOST.x + 1, z: BESIDE_GHOST.z });
    steps(1);
    space.flushMoves();
    expect(space.isFallen(alice.entityId)).toBe(true);
    // Facing east, she lies back west.
    const lies = { x: BESIDE_GHOST.x - FALLEN_BODY_BEHIND.sopors, z: BESIDE_GHOST.z };
    expect(characterOf(space, alice.entityId)).toMatchObject({ position: lies, facing: 90 });
    expect(payloads(await collectMessages(alice.outbox), 'correction')).toEqual([lies]);
    expect(entityMoves(await collectMessages(watcher.outbox)).findLast((move) => move.id === alice.entityId)).toMatchObject({ ...lies, facing: 90 });
  });

  it('lays a felled dreamer back only as far as their body can go, short of a wall behind them', () => {
    // A wall south of Alice, whose body, facing the Ghost to the north, would lie back over it.
    const { space, steps } = arena({ blockers: [{ id: 'wall', x: 9, z: 11.12, width: 2, depth: 0.4, yaw: 0 }] });
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ healthCurrent: 9 }) } });
    face(space, alice.entityId, GHOST_AT);
    steps(1);
    expect(space.isFallen(alice.entityId)).toBe(true);
    // Two of the eight steps back keep her clear of the wall, and the third would not.
    const { x, z } = characterOf(space, alice.entityId).position;
    expect(x).toBeCloseTo(BESIDE_GHOST.x, 9);
    expect(z).toBeCloseTo(BESIDE_GHOST.z + (FALLEN_BODY_BEHIND.vigils * 2) / 8, 9);
  });

  it('keeps a living dreamer at one health or more, and fells them exactly at zero', () => {
    const { clock, space } = makeClockedSpace(
      makeWorld([makeSector('TestSector', { monsterSpawns: [makeMonsterSpawn({ x: 10, z: 10 })] })]),
      OUTDOOR_SPACE_ID,
      {
        random: seededRandom(7),
      },
    );
    clock.ms = RESPAWN_MS;
    space.step(0);
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    let fell = false;
    for (let step = 0; step < 4000 && !fell; step += 1) {
      clock.ms += 50;
      space.step(0.05);
      const health = energyOf(space, alice.entityId).healthCurrent;
      fell = space.isFallen(alice.entityId);
      expect(health === 0).toBe(fell);
      expect(Number.isInteger(health)).toBe(true);
    }
    expect(fell).toBe(true);
  });
});

/**
 * A blow struck from within a nightmare's reach is answered at its next step, wherever its striker
 * has stepped since. The steps here take no time, so the Ghost comes no nearer, and only that rule
 * can bring a strike on a dreamer who stepped back out of its reach.
 */
describe('a blow struck between two steps', () => {
  const OUT_OF_REACH: Point = { x: 10, z: 12 };
  const CLEAVER = { progression: progression('fighter', { strike: 1, cleave: 1 }) };

  /** A Fighter who steps up to the Ghost from out of its reach, cleaves, and steps back out, all before the next step. */
  function cleaveAndStepBack(space: SpaceActor, entityId: string, sent: readonly SomnioMessage[]): void {
    space.handleMove({ ...BESIDE_GHOST, facing: 180, gait: 'jog', placementRevision: 0 }, entityId);
    space.handleUseAbility('cleave', entityId);
    expect(payloads(sent, 'blow').filter((blow) => blow.attackerId === entityId)).toEqual([{ attackerId: entityId, targetId: GHOST, hit: true, amount: 17 }]);
    space.handleMove({ ...OUT_OF_REACH, facing: 180, gait: 'jog', placementRevision: 0 }, entityId);
  }

  const ghostBlows = (sent: readonly SomnioMessage[]) => payloads(sent, 'blow').filter((blow) => blow.attackerId === GHOST);

  it('is answered by a nightmare whose strike is ready, though its striker stands out of reach by then', () => {
    const { space } = arena();
    const { outbox, sent } = recordingOutbox();
    const fighter = attachPlayer(space, OUT_OF_REACH, 'fighter', { outbox, character: CLEAVER });
    cleaveAndStepBack(space, fighter.entityId, sent);
    space.step(0);
    expect(ghostBlows(sent)).toEqual([{ attackerId: GHOST, targetId: fighter.entityId, hit: true, amount: 9 }]);
  });

  it('is forgotten by a nightmare whose strike is not ready at that step', () => {
    const { clock, space } = arena();
    const { outbox, sent } = recordingOutbox();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', { outbox, character: CLEAVER });
    space.step(0);
    expect(ghostBlows(sent)).toHaveLength(1);
    space.handleMove({ ...OUT_OF_REACH, facing: 180, gait: 'jog', placementRevision: 0 }, fighter.entityId);
    clock.ms += 1000;
    cleaveAndStepBack(space, fighter.entityId, sent);
    space.step(0);
    clock.ms += monsterKind('ghost').strikeSeconds * 1000;
    space.step(0);
    expect(ghostBlows(sent)).toHaveLength(1);
  });

  it('is not a bolt, which strikes no blow to answer', () => {
    const { clock, space } = arena();
    const { outbox, sent } = recordingOutbox();
    const mystic = attachPlayer(space, { x: 10, z: 12.5 }, 'mystic', {
      outbox,
      character: { progression: progression('mystic', { ward: 1, 'dream-bolt': 1 }) },
      inventory: wearing(WAND),
    });
    space.handleMove({ ...BESIDE_GHOST, facing: 180, gait: 'jog', placementRevision: 0 }, mystic.entityId);
    space.handleTarget(GHOST, mystic.entityId);
    space.handleUseAbility('dream-bolt', mystic.entityId);
    expect(payloads(sent, 'ability')).toMatchObject([{ entityId: mystic.entityId, abilityId: 'dream-bolt', targetId: GHOST }]);
    space.handleMove({ x: 10, z: 12.5, facing: 180, gait: 'jog', placementRevision: 0 }, mystic.entityId);
    clock.ms += 50;
    space.step(0.05);
    expect(ghostBlows(sent)).toEqual([]);
  });
});

describe('threat', () => {
  /** A Ghost at `GHOST_AT`, at the corner of a spawn area reaching 6 m south and east of it. */
  const withGround = () => arena({ monsterSpawns: [makeMonsterSpawn(GHOST_AT, 6)] });
  /** In the Ghost's reach, and nearer to it than `BESIDE_GHOST`. */
  const NEARER: Point = { x: 10.6, z: 10.2 };
  const HEALER: Partial<Character> = { progression: progression('healer', { touch: 2, 'drawing-back': 1, depth: 1 }) };
  const targetsOf = (messages: readonly SomnioMessage[], attackerId: string) =>
    payloads(messages, 'blow').flatMap((blow) => (blow.attackerId === attackerId ? [blow.targetId] : []));

  it('rises less for a Healer mending a Fighter than for the Fighter harming the nightmare, so it strikes the Fighter though the Healer stands nearer', async () => {
    const { space, steps } = withGround();
    // Each landed swing takes 11, and each mend restores 15.
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 1 }), energy: energy({ healthCurrent: 70 }) },
      inventory: wearing(CUDGEL),
    });
    const healer = attachPlayer(space, NEARER, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    attackGhost(space, fighter.entityId);
    engage(space, fighter.entityId, healer.entityId);
    steps(61);
    const messages = await collectMessages(healer.outbox);
    expect(payloads(messages, 'mend')).not.toEqual([]);
    expect(targetsOf(messages, GHOST)).toEqual([fighter.entityId, fighter.entityId, fighter.entityId]);
  });

  it('turns every nightmare the Fighter challenged on them, and one passing a Healer in reach on its way strikes the Fighter once it reaches them', async () => {
    const second = { ...makeMonsterSpawn({ x: 10, z: 14 }, 6), id: 'spawn-2' };
    const { space, steps } = arena({ monsterSpawns: [makeMonsterSpawn({ x: 11, z: 11 }, 6), second] });
    // Out of both nightmares' aggro radius, within Challenge's reach of both.
    const fighter = attachPlayer(space, { x: 14, z: 15 }, 'fighter', {
      character: { progression: progression('fighter', { strike: 1, guard: 1, challenge: 1 }) },
    });
    // Within the second's aggro radius, and in its reach as it passes on its way to the Fighter.
    const healer = attachPlayer(space, { x: 11.77, z: 15.16 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    space.handleUseAbility('challenge', fighter.entityId);
    steps(80);
    const messages = await collectMessages(healer.outbox);
    expect(targetsOf(messages, GHOST)).toEqual([fighter.entityId, fighter.entityId]);
    expect(targetsOf(messages, 'monster:2')).toEqual([healer.entityId, fighter.entityId, fighter.entityId]);
  });

  it('passes over a nightmare giving up with a Challenge, which neither turns it nor puts the Fighter on its table', async () => {
    const { space, steps } = arena();
    strikeAndLeave(space, steps);
    // Beyond its aggro radius, within Challenge's reach.
    const fighter = attachPlayer(space, { x: 10, z: 14.5 }, 'fighter', {
      character: { progression: progression('fighter', { strike: 1, guard: 1, challenge: 1 }) },
    });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('challenge', fighter.entityId);
    steps(8 * 20);
    space.flushMoves();
    const messages = await collectMessages(fighter.outbox);
    expect(payloads(messages, 'effects')).toEqual([{ entityId: GHOST, effects: [] }]);
    expect(entityMoves(messages).filter((move) => move.id === GHOST)).toEqual([]);
  });

  it('forgets a dreamer who fell, so once raised they are struck no sooner than a nearer one', async () => {
    const { space, dice, steps } = withGround();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { ...STRIKER, energy: energy({ healthCurrent: 9 }) },
      inventory: wearing(CUDGEL),
    });
    const nearer = attachPlayer(space, NEARER, 'nearer');
    const healer = attachPlayer(space, { x: 10, z: 11.4 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    attackGhost(space, fighter.entityId);
    steps(1);
    // The threat of the Fighter's swing turned it on them rather than on the nearer dreamer.
    expect(space.isFallen(fighter.entityId)).toBe(true);
    dice.hit = false;
    engage(space, fighter.entityId, healer.entityId);
    // The raise, then the grace after it.
    steps(240);
    expect(space.isFallen(fighter.entityId)).toBe(false);
    const watcher = attachPlayer(space, { x: 2, z: 2 }, 'watcher');
    steps(60);
    expect(targetsOf(await collectMessages(watcher.outbox), GHOST)).toEqual([nearer.entityId, nearer.entityId]);
  });

  it('forgets, as a boss, a dreamer who steps outside its chamber, so it strikes a nearer one in its reach there instead', async () => {
    // A Necromancer at the north-west corner of its chamber, which reaches 6 m south and east of it.
    const { space, steps } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT, 6), kind: 'necromancer' }] });
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 1 }) },
      inventory: wearing(CUDGEL),
    });
    // Outside the chamber, north-west of the Necromancer at its corner, and in its reach.
    const nearer = attachPlayer(space, { x: 9.5, z: 9.6 }, 'nearer');
    attackGhost(space, fighter.entityId);
    steps(1);
    space.handleEngage(false, fighter.entityId);
    // Outside the chamber too, still in its reach, and further from it than the nearer dreamer.
    space.handleMove({ x: 9.3, z: 10.3, facing: 0, gait: 'walk', placementRevision: 0 }, fighter.entityId);
    steps(40);
    expect(targetsOf(await collectMessages(nearer.outbox), GHOST)).toEqual([fighter.entityId, nearer.entityId]);
  });

  it('forgets who fought it once it gives up, so one who comes back beyond its notice shares nothing of its next fight', async () => {
    const { space, steps } = arena();
    const striker = strikeAndLeave(space, steps);
    // Healed whole and at rest again.
    steps(9 * 20);
    // Back 7 m off, beyond its notice and the share radius.
    const back = new ConnectionOutbox(4096);
    space.attach({ ...striker.character, position: { x: 10, z: 17 } }, striker.inventory, back, 0, 'en');
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: SLAYER, inventory: wearing(CUDGEL) });
    attackGhost(space, bob.entityId);
    steps(1);
    expect([coinsLying(await collectMessages(back)), coinsLying(await collectMessages(bob.outbox))]).toEqual([0, monsterKind('ghost').bounty]);
  });
});

describe('a nightmare noticing a dreamer', () => {
  /**
   * A Ghost standing at `at`, in the coordinates of the `side` sector of three in a line, with a
   * watcher in the east, which sees the middle but not the west, on a clock the test advances in 50 ms steps.
   */
  function inLine(side: 'west' | 'middle', at: Point) {
    const placing = landsAtCenter(0);
    const world = makeWorld(makeSectorLine({ [side]: { monsterSpawns: [makeMonsterSpawn(at)] } }));
    const { clock, space } = makeClockedSpace(world, OUTDOOR_SPACE_ID, { random: placing, wanderRandom: placing });
    clock.ms = RESPAWN_MS;
    space.step(0);
    const watcher = recordingOutbox();
    attachPlayer(space, { x: 50, z: 10 }, 'watcher', { outbox: watcher.outbox });
    const steps = (count: number): void => {
      for (let index = 0; index < count; index += 1) {
        clock.ms += 50;
        space.step(0.05);
      }
    };
    return { space, steps, watcher: watcher.sent };
  }

  it.each([
    ['tells a watcher who sees its sector but not the dreamer', 'middle', { x: 1, z: 10 }, { x: 19.5, z: 10 }, false, [{ monsterId: GHOST }]],
    ['tells no watcher who sees the dreamer but not its sector', 'west', { x: 19, z: 10 }, { x: 20.5, z: 10 }, true, []],
  ] as const)('%s, and the dreamer once as it turns to fight', (_label, side, ghostAt, aliceAt, seesDreamer, heard) => {
    const { space, steps, watcher } = inLine(side, ghostAt);
    const alice = recordingOutbox();
    const { entityId } = attachPlayer(space, aliceAt, 'alice', { outbox: alice.outbox });
    steps(40);
    expect(payloads(alice.sent, 'notice')).toEqual([{ monsterId: GHOST }]);
    expect(payloads(watcher, 'notice')).toEqual(heard);
    expect(entities(watcher).some((entity) => entity.id === entityId)).toBe(seesDreamer);
  });

  it('tells no one again while it fights, though another dreamer comes into its notice', () => {
    const { space, steps } = arena();
    const alice = recordingOutbox();
    attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox });
    steps(1);
    attachPlayer(space, { x: 10.7, z: 10 }, 'bob');
    steps(40);
    expect(payloads(alice.sent, 'notice')).toEqual([{ monsterId: GHOST }]);
  });
});

describe('balance', () => {
  const blowsBy = (messages: readonly SomnioMessage[], attackerId: string) => payloads(messages, 'blow').filter((blow) => blow.attackerId === attackerId);

  /** 19 steps are 0.95 s, well clear of a whole number at every rate. */
  it.each([
    ['a Fighter', 'fighter', 63],
    ['a Healer', 'healer', 62],
    ['a Mystic', 'mystic', 56],
    ['a dreamer with no role', undefined, 62],
  ] as const)("recovers at %s's own rate, running or standing", (_label, role, expected) => {
    for (const gait of [undefined, 'run'] as const) {
      const { space, steps } = arena({}, { ghost: false });
      const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: { progression: progression(role), energy: energy({ balanceCurrent: 50 }) } });
      let z = 5;
      steps(19, () => {
        if (gait === undefined) return;
        z += 0.15;
        space.handleMove({ x: 5, z, facing: 0, gait, placementRevision: 0 }, alice.entityId);
      });
      expect(energyOf(space, alice.entityId).balanceCurrent, gait ?? 'standing').toBe(expected);
    }
  });

  it('swings short with less than a swing costs, spending all that is left, and the dreamer stumbles for 1 s', () => {
    const { space, dice, steps } = arena();
    dice.hit = false;
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ balanceCurrent: 7 }) }, outbox });
    attackGhost(space, alice.entityId);
    // Bare hands cost 8.
    space.step(0);
    expect(blowsBy(sent, alice.entityId)).toEqual([{ attackerId: alice.entityId, targetId: GHOST, hit: false }]);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(0);
    expect(payloads(sent, 'effects').filter(({ entityId }) => entityId === alice.entityId)).toEqual([
      { entityId: alice.entityId, effects: [{ effectId: 'stumbling', seconds: 1 }] },
    ]);
    sent.length = 0;
    steps(20);
    expect(payloads(sent, 'effects').filter(({ entityId }) => entityId === alice.entityId)).toEqual([{ entityId: alice.entityId, effects: [] }]);
  });

  it('gives back half of what a short swing spent as it lands, whole', () => {
    const { space, dice } = arena();
    dice.hit = true;
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(CUDGEL), character: { energy: energy({ balanceCurrent: 10 }) }, outbox });
    sent.length = 0;
    attackGhost(space, alice.entityId);
    // The Cudgel costs 18.
    space.step(0);
    expect(payloads(sent, 'energy')[0]!.balanceCurrent).toBe(10 - 10 + 5);
  });

  it("gives back half a landed swing's cost with it, and nothing for a miss", () => {
    const swingOnce = (hit: boolean): number => {
      const { space, dice } = arena();
      dice.hit = hit;
      const { outbox, sent } = recordingOutbox();
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(CUDGEL), outbox });
      sent.length = 0;
      attackGhost(space, alice.entityId);
      space.step(0);
      return payloads(sent, 'energy')[0]!.balanceCurrent;
    };
    expect(swingOnce(true)).toBe(100 - 18 + 9);
    expect(swingOnce(false)).toBe(100 - 18);
  });
});

describe('spirit', () => {
  /** A step to stir the Ghost, then 19 more of 0.95 s. */
  it.each([
    ['slowly while a nightmare fights the dreamer', true, 51],
    ['quickly outside a fight', false, 60],
  ] as const)('comes back %s', (_label, fought, expected) => {
    const { space, dice, steps } = arena({}, { ghost: fought });
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { progression: progression('healer'), energy: energy({ spiritCurrent: 50 }) } });
    steps(20);
    expect(energyOf(space, alice.entityId).spiritCurrent).toBe(expected);
  });
});

describe('a target', () => {
  it('sends the dreamer who targets an entity its health at once, and no one else', async () => {
    const { clock, space } = arena({ npcs: [makeNPC('guard', { x: 15, z: 15 }, { greeting: 'Hello.' })] });
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox }).entityId;
    const bob = attachPlayer(space, { x: 5, z: 5 }, 'bob');
    space.handleTarget(GHOST, aliceId);
    space.handleTarget('npc:TestSector/guard', aliceId);
    expect(alice.sent).toEqual([
      { ms: clock.ms, entityId: GHOST, health: 1 },
      { ms: clock.ms, entityId: 'npc:TestSector/guard', health: 1 },
    ]);
    expect(payloads(await collectMessages(bob.outbox), 'vitals')).toEqual([]);
  });

  it('is chosen by a fallen dreamer too, who is sent its health', () => {
    const { clock, space } = arena();
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: { energy: energy({ healthCurrent: 0 }) } }).entityId;
    expect(space.isFallen(aliceId)).toBe(true);
    space.handleTarget(GHOST, aliceId);
    expect(alice.sent).toEqual([{ ms: clock.ms, entityId: GHOST, health: 1 }]);
  });

  it('sends a change in its health, to two decimals, no sooner than a quarter second after the last, and nothing while it holds', () => {
    const { clock, space, steps } = arena();
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: STRIKER, inventory: wearing(CUDGEL) }).entityId;
    const start = clock.ms;
    attackGhost(space, aliceId);
    steps(10);
    expect(alice.sent).toEqual([
      { ms: start, entityId: GHOST, health: 1 },
      { ms: start + 250, entityId: GHOST, health: 0.62 },
    ]);
  });

  it('drops a target that is not in the space and the one they had, so the engage their client sends next swings at neither', async () => {
    const { clock, space, steps } = arena();
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: STRIKER, inventory: wearing(CUDGEL) }).entityId;
    attackGhost(space, aliceId);
    space.handleTarget('monster:99', aliceId);
    space.handleEngage(true, aliceId);
    steps(5);
    expect(alice.sent.map(({ entityId, health }) => ({ entityId, health }))).toEqual([{ entityId: GHOST, health: 1 }]);
    expect(payloads(await collectMessages(alice.outbox), 'blow').filter((blow) => blow.attackerId === aliceId)).toEqual([]);
  });

  /** Their own `energy` already tells them their health. */
  it('takes the dreamer themselves as their target, sends them no vitals of their own, and refuses slot 1 to a Fighter at them', async () => {
    const { clock, space, steps, dice } = arena();
    dice.hit = false;
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: STRIKER, inventory: wearing(CUDGEL) }).entityId;
    face(space, aliceId, GHOST_AT);
    engage(space, aliceId, aliceId);
    steps(5);
    space.handleTarget(GHOST, aliceId);
    steps(1);
    expect(alice.sent.map(({ entityId }) => entityId)).toEqual([GHOST]);
    expect(energyOf(space, aliceId).balanceCurrent).toBe(FULL_VIGIL.balanceMax);
    expect(payloads(await collectMessages(alice.outbox), 'blow').filter((blow) => blow.attackerId === aliceId)).toEqual([]);
  });

  it('switches Attack off when a dreamer who cannot mend targets themselves', () => {
    const { clock, space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice');
    attackGhost(space, alice.entityId);
    space.handleTarget(alice.entityId, alice.entityId);
    space.handleTarget(GHOST, alice.entityId);
    space.step(0);
    clock.ms += 1000;
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
  });

  it('sends nothing more once the dreamer clears their target', () => {
    const { clock, space, steps } = arena();
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: STRIKER, inventory: wearing(CUDGEL) }).entityId;
    space.handleTarget(GHOST, aliceId);
    space.handleTarget(undefined, aliceId);
    face(space, aliceId, GHOST_AT);
    space.handleEngage(true, aliceId);
    steps(10);
    expect(alice.sent.map(({ entityId }) => entityId)).toEqual([GHOST]);
  });

  it('sends a Healer the health of the dreamer they mend, their target, and of nothing they targeted before', () => {
    const { clock, space, steps } = arena();
    const healer = vitalsOutbox(clock);
    const healerId = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      outbox: healer.outbox,
      character: { progression: progression('healer', { touch: 2 }) },
      inventory: wearing(MOONSTONE),
    }).entityId;
    const hurt = attachPlayer(space, { x: 5, z: 5.7 }, 'hurt', { character: { energy: energy({ healthCurrent: 50 }) } });
    space.handleTarget(GHOST, healerId);
    engage(space, hurt.entityId, healerId);
    steps(5);
    expect(healer.sent.map(({ entityId, health }) => ({ entityId, health }))).toEqual([
      { entityId: GHOST, health: 1 },
      { entityId: hurt.entityId, health: 0.49 },
      { entityId: hurt.entityId, health: 0.58 },
    ]);
  });
});

describe('an elite', () => {
  /** The shares of the Ghost's health a dreamer who targets it is sent while a Fighter swings at it, for `count` steps. */
  function healthUnderSwings(trait: EliteTraitId | undefined, fighter: Partial<Character>, count: number, act: (space: SpaceActor, id: string) => void) {
    const { clock, space, steps } = arena({}, trait === undefined ? {} : { elite: trait });
    const alice = vitalsOutbox(clock);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox: alice.outbox, character: fighter, inventory: wearing(CUDGEL) }).entityId;
    face(space, aliceId, GHOST_AT);
    space.handleTarget(GHOST, aliceId);
    act(space, aliceId);
    steps(count);
    return alice.sent.map((vitals) => vitals.health);
  }

  it("carries its kind's level, its rank, and its trait on its entity frame, and an ordinary nightmare its level alone", async () => {
    const elite = arena({}, { elite: 'stony' }).space;
    const ordinary = arena().space;
    const ghostOf = async (space: SpaceActor) =>
      entities(await collectMessages(attachPlayer(space, { x: 5, z: 5 }).outbox)).find((entity) => entity.id === GHOST);
    const { level } = monsterKind('ghost');
    expect(await ghostOf(elite)).toMatchObject({ name: 'Ghost', level, rank: 'elite', trait: 'stony' });
    const plainGhost = (await ghostOf(ordinary))!;
    expect(plainGhost.level).toBe(level);
    expect('rank' in plainGhost || 'trait' in plainGhost).toBe(false);
  });

  it('shows its trait as an effect without end to a dreamer who comes into view of it, and again to one who targets it', async () => {
    const { space } = arena({}, { elite: 'shielded' });
    const alice = attachPlayer(space, { x: 5, z: 5 });
    space.handleTarget(GHOST, alice.entityId);
    const shielded = { entityId: GHOST, effects: [{ effectId: 'shielded' }] };
    expect(payloads(await collectMessages(alice.outbox), 'effects')).toEqual([shielded, shielded]);
  });

  it.each([
    // An ordinary Ghost's 60 health takes the whole 23 of each landed swing.
    ['an ordinary Ghost', undefined, [1, 0.62, 0.23]],
    // Stony takes 0.6 of each, 14, from the elite's 168.
    ['a Stony elite', 'stony', [1, 0.92, 0.83]],
    // The shield takes the first 15 of the first swing, and the second lands whole.
    ['a Shielded elite', 'shielded', [1, 0.95, 0.82]],
  ] as const)("takes slot 1's swings by its trait and its health: %s", (_label, trait, shares) => {
    expect(healthUnderSwings(trait, STRIKER, 30, (space, id) => space.handleEngage(true, id))).toEqual(shares);
  });

  it.each([
    // Cleave's first rank takes 2.4 times a landed cudgel swing, 26.4, taken whole as 26 of 60.
    ['an ordinary Ghost', undefined, [1, 0.57]],
    // Stony takes 0.6 of that again, 16 of 168.
    ['a Stony elite', 'stony', [1, 0.9]],
    // The shield takes the first 15 of it, and the rest, 11 of 168, lands.
    ['a Shielded elite', 'shielded', [1, 0.93]],
  ] as const)("takes Cleave's swing by its trait and its health: %s", (_label, trait, shares) => {
    const cleaver = { progression: progression('fighter', { strike: 1, cleave: 1 }) };
    expect(healthUnderSwings(trait, cleaver, 10, (space, id) => space.handleUseAbility('cleave', id))).toEqual(shares);
  });

  it('grows its shield back 8 s after each blow that breaks it', async () => {
    const { space, steps } = arena({}, { elite: 'shielded' });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    space.step(0);
    space.handleEngage(false, alice.entityId);
    steps(159);
    expect(payloads(sent, 'effects')).toEqual([
      { entityId: GHOST, effects: [{ effectId: 'shielded' }] },
      { entityId: GHOST, effects: [{ effectId: 'shielded' }] },
      { entityId: GHOST, effects: [] },
    ]);
    const watcher = attachPlayer(space, { x: 5, z: 5 }, 'watcher');
    space.handleTarget(GHOST, watcher.entityId);
    steps(3);
    expect(payloads(await collectMessages(watcher.outbox), 'effects')).toEqual([
      { entityId: GHOST, effects: [] },
      { entityId: GHOST, effects: [{ effectId: 'shielded' }] },
    ]);

    // Broken again, it waits its 8 s again.
    space.handleEngage(true, alice.entityId);
    space.step(0);
    space.handleEngage(false, alice.entityId);
    steps(159);
    expect(payloads(sent, 'effects').slice(3)).toEqual([
      { entityId: GHOST, effects: [{ effectId: 'shielded' }] },
      { entityId: GHOST, effects: [] },
    ]);
    steps(3);
    expect(payloads(sent, 'effects').slice(5)).toEqual([{ entityId: GHOST, effects: [{ effectId: 'shielded' }] }]);
  });

  it("heals back up to its own maximum after giving up, more than its kind's", () => {
    const { clock, space, steps } = arena({}, { elite: 'stony' });
    const watcher = vitalsOutbox(clock);
    // Beyond its notice.
    space.handleTarget(GHOST, attachPlayer(space, { x: 5, z: 5 }, 'watcher', { outbox: watcher.outbox }).entityId);
    const aliceId = attachPlayer(space, BESIDE_GHOST, 'alice', { character: STRIKER, inventory: wearing(CUDGEL) }).entityId;
    attackGhost(space, aliceId);
    steps(30);
    space.handOver(aliceId, false);
    expect(watcher.sent.at(-1)!.health).toBeLessThan(0.9);
    steps(40);
    expect(watcher.sent.at(-1)!.health).toBe(1);
  });

  it("lies for an elite's lie time once driven off, its spawn refilling meanwhile after its kind's respawn time from the fall", () => {
    const { clock, space } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-minion', eliteChance: 1 }] }, { elite: 'stony' });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: SLAYER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(payloads(sent, 'condition')).toContainEqual({ entityId: GHOST, condition: 'fallen' });
    const respawn = monsterKind('skeleton-minion').respawnSeconds * 1000;
    const lie = COMBAT.lieSeconds.elite * 1000;
    expect(respawn).toBeLessThan(lie);
    const after = ends(clock, space, sent);
    const left = [{ entityId: GHOST, leftGame: false }];
    const next = [{ id: 'monster:2', condition: 'hale' }];
    expect([after(respawn - 50), after(respawn), after(lie - 50), after(lie)]).toEqual([
      { left: [], next: [] },
      { left: [], next },
      { left: [], next },
      { left, next },
    ]);
  });

  it('leaves each dreamer who shares it a drop for each of its two rolls, after one pile of coins', () => {
    const { space, steps } = arena({}, { elite: 'stony', drops: true });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, alice.entityId);
    steps(240);
    expect(payloads(sent, 'loot').map((loot) => loot.contents)).toEqual([
      { kind: 'coins', amount: 12 },
      { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'common' },
      { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'common' },
    ]);
  });
});

describe('the Necromancer', () => {
  const BOSS = 'monster:1';
  const LAIR_AT: Point = { x: 10, z: 10 };
  /** In the Necromancer's reach, south of it. */
  const BESIDE_BOSS: Point = { x: 10, z: 10.7 };
  /** Outside the chamber, where the Necromancer chases no one, and within the share radius of the minions it calls up west of it. */
  const OUTSIDE: Point = { x: 3.8, z: 10 };
  /** Outside the chamber too, beside the watcher, where a dreamer it chased steps out to. */
  const STEPPED_OUT: Point = { x: 3.5, z: 11 };
  /** What every landed cudgel swing of `TOUGH` takes. */
  const TOUGH_SWING = 23;
  /** A Fighter whose every landed cudgel swing takes `TOUGH_SWING`, with 150 health, enough to take three wails. */
  const TOUGH: Partial<Character> = {
    progression: progression('fighter', { strike: 5, toughening: 5 }),
    energy: energy({ healthCurrent: 150, healthMax: 150 }),
  };
  const STEP_MS = 50;
  /** The steps it takes the Necromancer to give its fight up once it has no one to chase. */
  const GIVE_UP_STEPS = (BOSS_MOVES.necromancer.giveUpSeconds * 1000) / STEP_MS;

  /**
   * A Necromancer standing at `LAIR_AT`, whose chamber reaches 6 m each way, on a clock the test
   * advances in 50 ms steps. Once it stands, every roll falls between `odds.low` and `odds.high`,
   * which a test may move: from 0.7 no strike of a nightmare lands, below 0.75 every swing of a
   * dreamer does, and minions are called up west of it. The wail rolls nothing. With `line`, the
   * chamber lies in the west of three sectors in a line. Every wander would land on the chamber's
   * middle, unless `wanderRandom` says otherwise. With `drops`, every drop is a common dagger, unless
   * `lootRandom` rolls the drops instead.
   */
  function lair(options: { high?: number; line?: boolean; drops?: boolean; lootRandom?: RandomSource; wanderRandom?: RandomSource } = {}) {
    const spawn = { ...makeMonsterGround(LAIR_AT, 6), kind: 'necromancer' as const };
    const sectors: Sector[] = options.line === true ? makeSectorLine({ west: { monsterSpawns: [spawn] } }) : [makeSector('Lair', { monsterSpawns: [spawn] })];
    const placing = landsAtCenter(6);
    const rolls = seededRandom(7);
    const odds = { low: 0.7, high: options.high ?? 1 };
    let standing = false;
    const roll = (): number => Math.floor((odds.low + ((odds.high - odds.low) * rolls.nextUInt32()) / 0x1_0000_0000) * 0x1_0000_0000);
    const { clock, space } = makeClockedSpace(makeWorld(sectors), OUTDOOR_SPACE_ID, {
      random: { nextUInt32: () => (standing ? roll() : placing.nextUInt32()) },
      wanderRandom: options.wanderRandom ?? placing,
      ...(options.drops === true ? { lootRandom: options.lootRandom ?? { nextUInt32: () => 0 } } : {}),
    });
    // A spawn first fills a minute after its space starts, however long its kind's respawn.
    clock.ms = 60_000;
    space.step(0);
    standing = true;
    const steps = (count: number): void => {
      for (let index = 0; index < count; index += 1) {
        clock.ms += STEP_MS;
        space.step(STEP_MS / 1000);
      }
    };
    return { clock, space, steps, odds };
  }

  /** Steps until the Necromancer has begun its first wail, 4 s into the fight that begins at the first step. */
  const untilWail = (steps: (count: number) => void) => steps(81);

  const minionsIn = (messages: readonly SomnioMessage[]) => entities(messages).filter((entity) => entity.summonedBy === BOSS);

  /** Ways for Carol, in the east of three sectors in a line, to come into view of the chamber in the west. Each gives the outbox that then hears of it, or none for Carol's own. */
  const COMING_INTO_VIEW = [
    ['joining the space', (space: SpaceActor) => attachPlayer(space, { x: 30, z: 10 }, 'dana').outbox],
    [
      'stepping into a sector that sees it',
      (space: SpaceActor, carol: { entityId: string }) => {
        space.handleMove({ x: 39.5, z: 10, facing: 270, gait: 'run', placementRevision: 0 }, carol.entityId);
        return undefined;
      },
    ],
  ] as const;

  /**
   * Enough Fighters round the Necromancer in its reach, each swinging at it, to drive it off within
   * its first wail when every swing lands: each swings at once and every second after, so seven
   * swings each land before the wail strikes 6.5 s into the fight, and five before it is cast at 4 s.
   */
  const STRIKERS = Math.ceil(monsterKind('necromancer').health / (TOUGH_SWING * 7));
  const ringOfStrikers = (space: SpaceActor) =>
    Array.from({ length: STRIKERS }, (_, index) => {
      const radians = (index * 2 * Math.PI) / STRIKERS;
      const at = { x: LAIR_AT.x + 0.7 * Math.sin(radians), z: LAIR_AT.z + 0.7 * Math.cos(radians) };
      const striker = recordingOutbox();
      const { entityId } = attachPlayer(space, at, `striker-${index}`, { outbox: striker.outbox, character: TOUGH, inventory: wearing(CUDGEL) });
      face(space, entityId, LAIR_AT);
      engage(space, BOSS, entityId);
      return { entityId, sent: striker.sent };
    });

  it('neither moves, calls up minions, nor wails while no dreamer stands in its chamber, though one sees it', () => {
    // Every draw would put a wander on the chamber's north-west corner.
    const { space, steps } = lair({ wanderRandom: { nextUInt32: () => 0 } });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(60 * 20);
    space.flushMoves();
    expect(entityMoves(watcher.sent)).toEqual([]);
    expect(minionsIn(watcher.sent)).toEqual([]);
    expect(payloads(watcher.sent, 'telegraph')).toEqual([]);
  });

  it('strikes at rest a dreamer in its reach just outside its chamber, who strikes it back unevaded, and heals nothing between their blows', () => {
    // Its chamber is the one point it stands on, so every dreamer stands outside it.
    const { space, steps } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(LAIR_AT), kind: 'necromancer' }] });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox, character: TOUGH, inventory: wearing(CUDGEL) }).entityId;
    attackGhost(space, alice);
    // Past the 5 s a boss counts with no one to chase before it gives a fight up, which it never began.
    steps(120);
    const blows = payloads(sent, 'blow');
    expect(blows.filter((blow) => blow.attackerId === BOSS)).toEqual(
      Array.from({ length: 3 }, () => ({ attackerId: BOSS, targetId: alice, hit: true, amount: 20 })),
    );
    expect(blows.filter((blow) => blow.attackerId === alice)).toEqual(
      Array.from({ length: 6 }, () => ({ attackerId: alice, targetId: BOSS, hit: true, amount: 23 })),
    );
    const health = payloads(sent, 'vitals').map((vitals) => vitals.health);
    expect(health).toEqual(health.toSorted((one, other) => other - one));
    expect(minionsIn(sent)).toEqual([]);
    expect(payloads(sent, 'telegraph')).toEqual([]);
  });

  it('stands as a boss, carrying its rank and no trait', async () => {
    const { space } = lair();
    const boss = entities(await collectMessages(attachPlayer(space, OUTSIDE).outbox)).find((entity) => entity.id === BOSS)!;
    expect(boss).toMatchObject({ name: 'Necromancer', rank: 'boss' });
    expect('trait' in boss).toBe(false);
  });

  it('telegraphs its wail round where it stands to everyone who sees it, and strikes only the dreamers still inside as it ends', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const bob = attachPlayer(space, { x: 10, z: 7 }, 'bob', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    untilWail(steps);
    expect(payloads(watcher.sent, 'telegraph')).toEqual([
      { id: 'telegraph-1', casterId: BOSS, kind: 'wail', x: 10, z: 10, heading: 0, seconds: 2.5, totalSeconds: 2.5 },
    ]);
    space.handleMove({ x: 10, z: 5.5, facing: 180, gait: 'run', placementRevision: 0 }, bob.entityId);
    steps(49);
    const before = [energyOf(space, alice.entityId).healthCurrent, energyOf(space, bob.entityId).healthCurrent];
    steps(1);
    expect([energyOf(space, alice.entityId).healthCurrent, energyOf(space, bob.entityId).healthCurrent]).toEqual([before[0]! - 45, before[1]]);
  });

  it('spares the dreamers in its circle whom nightmares leave alone: the fallen, one in the grace after a raise, and one Veiled', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const fallen = attachPlayer(space, { x: 10, z: 7.5 }, 'fallen', { character: { energy: energy({ healthCurrent: 0 }) } });
    const raised = attachPlayer(space, { x: 13.5, z: 10 }, 'raised', { character: { energy: energy({ healthCurrent: 0 }) } });
    // Outside the circle, within touch of the dreamer it raises.
    const healer = attachPlayer(space, { x: 14.3, z: 10 }, 'healer', {
      character: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) },
      inventory: wearing(MOONSTONE),
    });
    // More than a Veil's 5 m from every other dreamer, so it veils the Mystic alone.
    const veiled = attachPlayer(space, { x: 10, z: 15.9 }, 'veiled', {
      character: { progression: progression('mystic', { veil: 1 }) },
      inventory: wearing(WAND),
    });
    engage(space, raised.entityId, healer.entityId);
    untilWail(steps);
    space.handleUseAbility('veil', veiled.entityId);
    space.handleMove({ x: 10, z: 13.5, facing: 0, gait: 'walk', placementRevision: 0 }, veiled.entityId);
    steps(49);
    expect(space.isFallen(raised.entityId)).toBe(false);
    space.handleEngage(false, healer.entityId);
    const caught = [alice, fallen, raised, veiled].map((dreamer) => dreamer.entityId);
    const before = caught.map((id) => energyOf(space, id));
    steps(1);
    expect(caught.map((id, index) => before[index]!.healthCurrent - energyOf(space, id).healthCurrent)).toEqual([45, 0, 0, 0]);
    expect(caught.map((id, index) => before[index]!.balanceCurrent - energyOf(space, id).balanceCurrent)).toEqual([15, 0, 0, 0]);
  });

  it('wails only once a dreamer stands in the circle it would strike', () => {
    const { space, steps } = lair();
    const alice = recordingOutbox();
    const aliceId = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox: alice.outbox, character: TOUGH }).entityId;
    steps(80);
    // Inside the chamber and its aggro radius, so it chases her, but more than 4 m from it as its wail falls due.
    space.handleMove({ x: 10, z: 15.5, facing: 0, gait: 'run', placementRevision: 0 }, aliceId);
    steps(1);
    expect(payloads(alice.sent, 'telegraph')).toEqual([]);
    steps(20);
    expect(payloads(alice.sent, 'telegraph')).toHaveLength(1);
  });

  it('fells a dreamer at their last health as a strike does: slot 1 off and a correction, and a Healer raises them after', () => {
    const { space, steps, odds } = lair();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox, character: { energy: energy({ healthCurrent: 35 }) } });
    // In the Necromancer's reach as well as in Alice's touch where her body lies once felled, so it stays where Alice's swing meets it.
    const healer = attachPlayer(space, { x: 10.5, z: 10.6 }, 'healer', {
      character: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) },
      inventory: wearing(MOONSTONE),
    });
    face(space, alice.entityId, LAIR_AT);
    engage(space, BOSS, alice.entityId);
    untilWail(steps);
    steps(49);
    // Every strike lands as the wail strikes, so a strike at Alice once she fell would show as a second correction.
    odds.low = 0;
    odds.high = 0.01;
    steps(1);
    odds.low = 0.7;
    odds.high = 1;
    expect(space.isFallen(alice.entityId)).toBe(true);
    const fell = sent.findIndex(
      (message) => message.tag === 'condition' && message.payload.entityId === alice.entityId && message.payload.condition === 'fallen',
    );
    expect(payloads(sent.slice(0, fell), 'blow').some((blow) => blow.attackerId === alice.entityId)).toBe(true);
    // Facing the Necromancer to the north, she fell back south to where her body lies.
    expect(payloads(sent.slice(fell), 'correction')).toEqual([{ x: BESIDE_BOSS.x, z: BESIDE_BOSS.z + FALLEN_BODY_BEHIND.vigils }]);
    engage(space, alice.entityId, healer.entityId);
    steps(140);
    expect(space.isFallen(alice.entityId)).toBe(false);
    steps(40);
    expect(payloads(sent.slice(fell), 'raising').at(-1)).toMatchObject({ targetId: alice.entityId, state: 'done' });
    expect(payloads(sent.slice(fell), 'blow').filter((blow) => blow.attackerId === alice.entityId)).toEqual([]);
  });

  it('casts the first of two moves due, holds the other while one is under way, and starts again only the cooldown of the move that struck', () => {
    bossMoveList.current = [
      { telegraph: 'wail', firstSeconds: 4, everySeconds: 10, line: 'First' },
      { telegraph: 'wail', firstSeconds: 4, everySeconds: 3, line: 'Second' },
    ];
    const { space, steps } = lair();
    const alice = recordingOutbox();
    // 300 health, enough to stand through the wails and the minions' blows until the fourth move is cast.
    const sturdy = { progression: progression('fighter', { toughening: 20 }), energy: energy({ healthCurrent: 300, healthMax: 300 }) };
    attachPlayer(space, BESIDE_BOSS, 'alice', { outbox: alice.outbox, character: sturdy });
    const cast: [number, string][] = [];
    for (let step = 1; step <= 340; step += 1) {
      const before = alice.sent.length;
      steps(1);
      for (const line of serverSays(alice.sent.slice(before))) if (line === 'First' || line === 'Second') cast.push([step, line]);
    }
    // Both fall due 4 s into the fight, which begins at the first step, and each strikes 2.5 s after it is cast.
    // The first strikes at step 131, the second, due since, is cast the step after and strikes at step 182, due again 3 s on.
    // The first is due again 10 s after it struck, whatever the second did meanwhile.
    expect(cast).toEqual([
      [81, 'First'],
      [132, 'Second'],
      [242, 'Second'],
      [331, 'First'],
    ]);
    expect(payloads(alice.sent, 'telegraph')).toHaveLength(4);
  });

  it.each(COMING_INTO_VIEW)('sends a dreamer who comes into view of the wail by %s the seconds it has left', async (_label, comeIntoView) => {
    const { space, steps } = lair({ line: true });
    attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const carol = attachPlayer(space, { x: 41, z: 10 }, 'carol');
    untilWail(steps);
    steps(20);
    const joined = comeIntoView(space, carol);
    const messages = await collectMessages(joined ?? carol.outbox);
    expect(payloads(messages, 'telegraph')).toEqual([
      { id: 'telegraph-1', casterId: BOSS, kind: 'wail', x: 10, z: 10, heading: 0, seconds: 1.5, totalSeconds: 2.5 },
    ]);
  });

  it('calls up a minion round it on its chamber as a fight begins and every 20 s, never more than two standing', () => {
    const { space, steps } = lair();
    attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    expect(minionsIn(watcher.sent)).toHaveLength(1);
    steps(399);
    expect(minionsIn(watcher.sent)).toHaveLength(1);
    steps(1);
    expect(minionsIn(watcher.sent)).toHaveLength(2);
    // Past the third call.
    steps(500);
    const minions = minionsIn(watcher.sent);
    expect(minions).toHaveLength(2);
    for (const minion of minions) {
      expect(minion).toMatchObject({ kind: 'monster', characterModelId: 'skeleton-minion', name: 'Skeleton', condition: 'hale' });
      const away = Math.hypot(minion.x - LAIR_AT.x, minion.z - LAIR_AT.z);
      expect(away >= 1 && away <= 3, `${away}`).toBe(true);
    }
  });

  it("has a minion it calls up wait a strike's time before its first, with a dreamer in its reach and every strike landing", () => {
    const { space, steps, odds } = lair();
    attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, { x: 18, z: 18 }, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const minion = minionsIn(watcher.sent)[0]!;
    attachPlayer(space, { x: minion.x + 0.7, z: minion.z }, 'bob', { character: TOUGH });
    odds.low = 0;
    odds.high = 0.01;
    const blows = () => payloads(watcher.sent, 'blow').filter((blow) => blow.attackerId === minion.id);
    steps((monsterKind('skeleton-minion').strikeSeconds * 1000) / STEP_MS - 1);
    expect(blows()).toEqual([]);
    steps(1);
    expect(blows()).toHaveLength(1);
  });

  /** Whether each entity among `ids` was sent fallen, has left, and left crumbled. */
  const endsOf = (messages: readonly SomnioMessage[], ids: readonly string[]) =>
    ids.map((id) => ({
      fallen: payloads(messages, 'condition').some((sent) => sent.entityId === id && sent.condition === 'fallen'),
      left: payloads(messages, 'leave').some((sent) => sent.entityId === id),
      crumbled: payloads(messages, 'leave').some((sent) => sent.entityId === id && sent.crumbled === true),
    }));
  const STANDING = { fallen: false, left: false, crumbled: false };
  const CRUMBLED = { fallen: false, left: true, crumbled: true };

  it('keeps its minions and the time of its wail when the dreamer it chases steps out of its chamber and back before it gives up', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const minions = minionsIn(watcher.sent).map((minion) => minion.id);
    expect(minions).toHaveLength(1);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, alice.entityId);
    steps(GIVE_UP_STEPS - 1);
    space.handleMove({ ...BESIDE_BOSS, facing: 90, gait: 'run', placementRevision: 0 }, alice.entityId);
    // The wail, due 4 s into the fight, begins as Alice is back, however long she stood outside.
    steps(1);
    expect(payloads(watcher.sent, 'telegraph')).toHaveLength(1);
    steps(GIVE_UP_STEPS);
    expect(endsOf(watcher.sent, minions)).toEqual(minions.map(() => STANDING));
  });

  it('holds its first wail back again once it has given its fight up, until 4 s into the next', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, alice.entityId);
    steps(GIVE_UP_STEPS + 1);
    space.handleMove({ ...BESIDE_BOSS, facing: 90, gait: 'run', placementRevision: 0 }, alice.entityId);
    // Whole, it rests the step after giving up, and its next fight begins the step after that.
    steps(81);
    expect(payloads(watcher.sent, 'telegraph')).toEqual([]);
    steps(1);
    expect(payloads(watcher.sent, 'telegraph')).toHaveLength(1);
  });

  it('calls up minions again on the first step of a fight after one it gave up', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    expect(minionsIn(watcher.sent)).toHaveLength(1);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, alice.entityId);
    steps(GIVE_UP_STEPS + 1);
    space.handleMove({ ...BESIDE_BOSS, facing: 90, gait: 'run', placementRevision: 0 }, alice.entityId);
    // Whole, it rests the step after giving up, and its next fight begins the step after that.
    steps(1);
    expect(minionsIn(watcher.sent)).toHaveLength(1);
    steps(1);
    expect(minionsIn(watcher.sent)).toHaveLength(2);
  });

  it('tells everyone who sees it of its own notice, and of none by a minion it calls up', () => {
    const { space, steps } = lair();
    attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(401);
    expect(minionsIn(watcher.sent)).toHaveLength(2);
    expect(payloads(watcher.sent, 'notice')).toEqual([{ monsterId: BOSS }]);
  });

  it('has the minions it calls up go for whom it fights, beyond their own notice', () => {
    const { space, steps } = lair();
    // In its chamber and its notice, east of it, and beyond the notice of every minion it calls up west of it.
    const alice: Point = { x: 15.5, z: 10 };
    attachPlayer(space, alice, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const [minion] = minionsIn(watcher.sent);
    expect(distance(minion!, alice)).toBeGreaterThan(monsterKind('skeleton-minion').aggroRadius);
    steps(20);
    space.flushMoves();
    const move = entityMoves(watcher.sent).findLast(({ id }) => id === minion!.id)!;
    expect(distance(move, alice)).toBeLessThan(distance(minion!, alice) - 0.5);
  });

  it('crumbles its minions, paying no one and dropping nothing, once it has had no one to chase for 5 s', () => {
    const { space, steps } = lair({ drops: true });
    const alice = recordingOutbox();
    const aliceId = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox: alice.outbox, character: TOUGH }).entityId;
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const minions = minionsIn(watcher.sent).map((minion) => minion.id);
    expect(minions).toHaveLength(1);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, aliceId);
    steps(GIVE_UP_STEPS);
    expect(endsOf(watcher.sent, minions)).toEqual(minions.map(() => STANDING));
    steps(1);
    expect(endsOf(watcher.sent, minions)).toEqual(minions.map(() => CRUMBLED));
    steps(40);
    expect(endsOf(watcher.sent, [BOSS, ...minions])).toEqual([STANDING, ...minions.map(() => CRUMBLED)]);
    for (const sent of [alice.sent, watcher.sent]) {
      expect(payloads(sent, 'inventory').map((inventory) => inventory.coins)).toEqual([0]);
      expect(payloads(sent, 'loot')).toEqual([]);
    }
  });

  it('counts the 5 s before it gives up from when the last dreamer left its chamber, though its wail was under way', () => {
    const { space, steps } = lair();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    untilWail(steps);
    expect(payloads(watcher.sent, 'telegraph')).toHaveLength(1);
    const minions = minionsIn(watcher.sent).map((minion) => minion.id);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, alice.entityId);
    steps(GIVE_UP_STEPS);
    expect(endsOf(watcher.sent, minions)).toEqual(minions.map(() => STANDING));
    steps(1);
    expect(endsOf(watcher.sent, minions)).toEqual(minions.map(() => CRUMBLED));
  });

  it('evades a swing once it has given its fight up, and heals whole where it stands', () => {
    const { space, steps } = lair({ high: 0.75 });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox, character: TOUGH, inventory: wearing(CUDGEL) }).entityId;
    face(space, alice, LAIR_AT);
    engage(space, BOSS, alice);
    steps(41);
    space.handleEngage(false, alice);
    expect(payloads(sent, 'vitals').at(-1)!.health).toBeLessThan(1);
    space.handleMove({ ...STEPPED_OUT, facing: 270, gait: 'run', placementRevision: 0 }, alice);
    steps(GIVE_UP_STEPS + 1);
    space.handleMove({ ...BESIDE_BOSS, facing: 0, gait: 'run', placementRevision: 0 }, alice);
    face(space, alice, LAIR_AT);
    space.handleEngage(true, alice);
    steps(1);
    expect(
      payloads(sent, 'blow')
        .filter((blow) => blow.attackerId === alice)
        .at(-1),
    ).toEqual({ attackerId: alice, targetId: BOSS, hit: false, evaded: true });
    space.handleEngage(false, alice);
    steps(20);
    expect(payloads(sent, 'vitals').at(-1)!.health).toBe(1);
  });

  it('has its minions strike a dreamer in their reach who stepped out of its chamber, and take their blows, until it gives its fight up', async () => {
    const { space, steps } = lair({ high: 0.75 });
    const { outbox, sent } = recordingOutbox();
    // With 150 health, enough to take a wail, and a common cudgel's swing, which drives no minion off in 5 s.
    const character = { progression: progression('fighter', { toughening: 5 }), energy: energy({ healthCurrent: 150, healthMax: 150 }) };
    const alice = attachPlayer(space, BESIDE_BOSS, 'alice', { outbox, character, inventory: wearing(CUDGEL) }).entityId;
    steps(1);
    // On the chamber's west edge, where the Necromancer and its minions come to her.
    space.handleMove({ x: LAIR_AT.x - 6, z: LAIR_AT.z, facing: 270, gait: 'run', placementRevision: 0 }, alice);
    steps(79);
    const seer = attachPlayer(space, { x: 18, z: 18 }, 'seer');
    space.handOver(seer.entityId, false);
    const minion = entities(await collectMessages(seer.outbox)).find((entity) => entity.characterModelId === 'skeleton-minion')!;
    // Two swings while she stands in the chamber, so a minion that gave up would have health to heal back first.
    face(space, alice, minion);
    engage(space, minion.id, alice);
    steps(21);
    // Just out of the chamber, 1 cm past its west edge, level with the minion that reached her, so still in its reach.
    const out = { x: LAIR_AT.x - 6 - 0.01, z: minion.z };
    space.handleMove({ ...out, facing: 90, gait: 'walk', placementRevision: 0 }, alice);
    expect(Math.hypot(minion.x - out.x, minion.z - out.z)).toBeLessThanOrEqual(reachDistance(minion.radius));
    const struckBy = (attackerId: string) => payloads(sent, 'blow').filter((blow) => blow.attackerId === attackerId);
    const before = struckBy(minion.id).length;
    steps(GIVE_UP_STEPS);
    expect(struckBy(minion.id).slice(before).length).toBeGreaterThanOrEqual(3);
    expect(struckBy(minion.id).every((blow) => blow.targetId === alice)).toBe(true);
    expect(struckBy(alice).length).toBeGreaterThanOrEqual(6);
    expect(struckBy(alice).every((blow) => blow.targetId === minion.id && blow.hit && blow.evaded === undefined)).toBe(true);
    expect(endsOf(sent, [minion.id])).toEqual([STANDING]);
    steps(1);
    expect(endsOf(sent, [minion.id])).toEqual([CRUMBLED]);
  });

  it('crumbles its minions as it is driven off, and pays only its own bounty', () => {
    const { space, steps } = lair({ high: 0.75 });
    const strikers = ringOfStrikers(space);
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    for (let step = 0; step < 400 && !endsOf(watcher.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    const minions = minionsIn(watcher.sent).map((minion) => minion.id);
    expect(minions.length).toBeGreaterThan(0);
    expect(endsOf(watcher.sent, [BOSS, ...minions])).toEqual([{ fallen: true, left: false, crumbled: false }, ...minions.map(() => CRUMBLED)]);
    steps(20);
    // The bounty split among the strikers, and nothing for a minion.
    for (const striker of strikers) expect(coinsLying(striker.sent)).toBe(Math.floor(monsterKind('necromancer').bounty / STRIKERS));
    expect(payloads(watcher.sent, 'loot')).toEqual([]);
  });

  it('shares its fall with a dreamer in its chamber who fought only a minion, past its notice and the share radius', async () => {
    const { space, steps } = lair({ high: 0.75 });
    ringOfStrikers(space);
    const watcher = recordingOutbox();
    attachPlayer(space, OUTSIDE, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const minion = minionsIn(watcher.sent)[0]!;
    // 6.1 m south-west of it, and within a bolt's reach of every minion it calls up west of it.
    const alice = attachPlayer(space, { x: LAIR_AT.x - 1.7, z: LAIR_AT.z + 5.9 }, 'alice', {
      character: { progression: progression('mystic', { 'dream-bolt': 1 }) },
      inventory: wearing(WAND),
    });
    space.handleTarget(minion.id, alice.entityId);
    space.handleUseAbility('dream-bolt', alice.entityId);
    for (let step = 0; step < 400 && !endsOf(watcher.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    expect(endsOf(watcher.sent, [BOSS])[0]!.fallen).toBe(true);
    expect(coinsLying(await collectMessages(alice.outbox))).toBe(Math.floor(monsterKind('necromancer').bounty / (STRIKERS + 1)));
  });

  it("lies for a boss's lie time once driven off", () => {
    const { clock, space, steps } = lair({ high: 0.75 });
    const { sent } = ringOfStrikers(space)[0]!;
    for (let step = 0; step < 400 && !endsOf(sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    const fellAt = clock.ms;
    const lie = COMBAT.lieSeconds.boss * 1000;
    clock.ms = fellAt + lie - STEP_MS;
    space.step(STEP_MS / 1000);
    expect(endsOf(sent, [BOSS])).toEqual([{ fallen: true, left: false, crumbled: false }]);
    clock.ms = fellAt + lie;
    space.step(STEP_MS / 1000);
    expect(endsOf(sent, [BOSS])).toEqual([{ fallen: true, left: true, crumbled: false }]);
  });

  it.each(COMING_INTO_VIEW)('sends a dreamer who comes into view of it by %s while it lies no wail it was driven off in', async (_label, comeIntoView) => {
    const { space, steps } = lair({ high: 0.75, line: true });
    const strikers = ringOfStrikers(space);
    const carol = attachPlayer(space, { x: 41, z: 10 }, 'carol');
    const { sent } = strikers[0]!;
    let toldSteps = 0;
    for (let step = 0; step < 400 && !endsOf(sent, [BOSS])[0]!.fallen; step += 1) {
      steps(1);
      if (payloads(sent, 'telegraph').length > 0) toldSteps += 1;
    }
    // Driven off with its first wail told and yet to strike.
    expect(toldSteps).toBeGreaterThan(0);
    expect(toldSteps).toBeLessThan((TELEGRAPHS.wail.seconds * 1000) / STEP_MS);
    steps(5);
    const joined = comeIntoView(space, carol);
    expect(payloads(await collectMessages(joined ?? carol.outbox), 'telegraph')).toEqual([]);
  });

  it('leaves each dreamer with a role who shares it a piece of their set and a drop for each of its four rolls', () => {
    const { space, steps } = lair({ high: 0.75, drops: true });
    const strikers = ringOfStrikers(space);
    for (let step = 0; step < 400 && !endsOf(strikers[0]!.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    for (const striker of strikers) {
      const rarities = payloads(striker.sent, 'loot').flatMap(({ contents }) => (contents.kind === 'item' ? [contents.rarity] : []));
      expect(rarities.filter((rarity) => rarity === 'epic')).toHaveLength(1);
      expect(rarities).toHaveLength(5);
    }
  });

  it("counts a kill that gives no set piece toward each sharer's next from it, apart, and starts it over with one", () => {
    for (const [drops, misses] of [
      [false, 1],
      [true, 0],
    ] as const) {
      const { space, steps } = lair({ high: 0.75, drops });
      const strikers = ringOfStrikers(space);
      for (let step = 0; step < 400 && !endsOf(strikers[0]!.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
      for (const { entityId } of strikers) expect(space.handOver(entityId, false)!.checkpoint.character.luck.sets).toEqual({ necromancer: misses });
    }
  });

  it("drops a sharer with a role pieces of their role's set among its armor and jewelry", () => {
    const { space, steps } = lair({ high: 0.75, drops: true, lootRandom: seededRandom(3) });
    const strikers = ringOfStrikers(space);
    for (let step = 0; step < 400 && !endsOf(strikers[0]!.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    const items = strikers.flatMap((striker) => payloads(striker.sent, 'loot').flatMap((loot) => (loot.contents.kind === 'item' ? [loot.contents] : [])));
    const epics = items.filter((contents) => contents.rarity === 'epic');
    expect(epics.length).toBeGreaterThan(0);
    expect(epics.every((epic) => epic.tier === 3 && epic.line === 'fighter' && isBaseItemId(epic.baseId) && isWardrobeBase(epic.baseId))).toBe(true);
  });

  it('pays for a minion driven off as for any nightmare, dropping what its third tier drops, and touches no spawn', () => {
    const { clock, space, steps } = lair({ high: 0.75, drops: true });
    const bob = attachPlayer(space, BESIDE_BOSS, 'bob', { character: TOUGH });
    const watcher = recordingOutbox();
    attachPlayer(space, { x: 18, z: 18 }, 'watcher', { outbox: watcher.outbox });
    steps(1);
    const minion = minionsIn(watcher.sent)[0]!;
    const beside = { x: minion.x + 0.7, z: minion.z };
    const alice = recordingOutbox();
    const aliceId = attachPlayer(space, beside, 'alice', { outbox: alice.outbox, character: TOUGH, inventory: wearing(CUDGEL) }).entityId;
    face(space, aliceId, minion);
    engage(space, minion.id, aliceId);
    for (let step = 0; step < 400 && !endsOf(watcher.sent, [minion.id])[0]!.fallen; step += 1) steps(1);
    expect(endsOf(watcher.sent, [minion.id])[0]!.fallen).toBe(true);
    // Its bounty of 14 split with Bob, who stands within the share radius.
    expect(coinsLying(alice.sent)).toBe(7);
    const drop = payloads(alice.sent, 'loot').find(({ contents }) => contents.kind === 'item')!;
    space.handleMove({ x: drop.x, z: drop.z, facing: 0, gait: 'walk', placementRevision: 0 }, aliceId);
    space.handlePickUp(drop.lootId, aliceId);
    expect(
      payloads(alice.sent, 'inventory')
        .at(-1)
        ?.bag.map((bagged) => bagged.item.tier),
    ).toEqual([3]);
    // The chamber's spawn still holds the Necromancer it showed the watcher on joining, so no other comes however long it waits.
    space.handOver(aliceId, true);
    space.handOver(bob.entityId, true);
    steps(1);
    clock.ms += 3_600_000;
    steps(1);
    expect(entities(watcher.sent).filter((entity) => entity.characterModelId === 'necromancer')).toHaveLength(1);
    expect(endsOf(watcher.sent, [minion.id])).toEqual([{ fallen: true, left: true, crumbled: false }]);
  });

  it('says its line to each listener in their own language, once as its fight begins, once as it wails, and once as it is driven off mid-wail', () => {
    const { space, steps } = lair({ high: 0.75 });
    const english = ringOfStrikers(space)[0]!;
    const german = recordingOutbox();
    attachPlayer(space, { x: 10, z: 13 }, 'hilde', { outbox: german.outbox, character: TOUGH, locale: 'de' });
    for (let step = 0; step < 400 && !endsOf(english.sent, [BOSS])[0]!.fallen; step += 1) steps(1);
    expect(endsOf(english.sent, [BOSS])[0]!.fallen).toBe(true);
    // Driven off with its wail told and yet to strike.
    expect(payloads(english.sent, 'telegraph')).toHaveLength(1);
    const said = (sent: readonly SomnioMessage[]) =>
      payloads(sent, 'serverSay').map(({ entityId, name, text, clarity }) => ({ entityId, name, text, clarity }));
    expect(said(english.sent)).toEqual(
      [
        'Who walks among my dead? Stay, then. The graves have room for all of you.',
        'Hear my dead wail! Let the dream forget your names!',
        'No grave holds me. The dream frays, and I rise again.',
      ].map((text) => ({ entityId: BOSS, name: 'Necromancer', text, clarity: 1 })),
    );
    expect(said(german.sent)).toEqual(
      [
        'Wer wandelt unter meinen Toten? Dann bleibt. In den Gräbern ist Platz für euch alle.',
        'Hört meine Toten klagen! Möge der Traum eure Namen vergessen!',
        'Kein Grab hält mich. Der Traum franst aus, und ich erhebe mich wieder.',
      ].map((text) => ({ entityId: BOSS, name: 'Nekromant', text, clarity: 1 })),
    );
  });

  /** The health each dreamer lost as the wail struck, from the step before it to the step it strikes. */
  const struckByWail = (space: SpaceActor, steps: (count: number) => void, ids: readonly string[]): number[] => {
    untilWail(steps);
    steps(49);
    const before = ids.map((id) => energyOf(space, id).healthCurrent);
    steps(1);
    return ids.map((id, index) => before[index]! - energyOf(space, id).healthCurrent);
  };

  it('strikes along a line from where it stands toward the dreamer it chases, a dreamer just inside its width and not one just outside', () => {
    wailArea.current = { shape: 'line', length: 5, halfWidth: 1 };
    const { space, steps } = lair();
    // South of it, so the line runs south.
    attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH });
    const inside = attachPlayer(space, { x: 10.95, z: 13 }, 'bob', { character: TOUGH }).entityId;
    const outside = attachPlayer(space, { x: 11.05, z: 13 }, 'carol', { character: TOUGH }).entityId;
    expect(struckByWail(space, steps, [inside, outside])).toEqual([45, 0]);
  });

  it('strikes the band of a ring, sparing a dreamer in its safe middle and one beyond it', () => {
    wailArea.current = { shape: 'ring', innerRadius: 2, radius: 4 };
    const { space, steps } = lair();
    const middle = attachPlayer(space, BESIDE_BOSS, 'alice', { character: TOUGH }).entityId;
    const band = attachPlayer(space, { x: 10, z: 13 }, 'bob', { character: TOUGH }).entityId;
    const beyond = attachPlayer(space, { x: 10, z: 14.5 }, 'carol', { character: TOUGH }).entityId;
    expect(struckByWail(space, steps, [middle, band, beyond])).toEqual([0, 45, 0]);
  });

  it.each(COMING_INTO_VIEW)(
    'sends a dreamer who comes into view of a line by %s the heading it was cast along, though the dreamer it chased has moved',
    async (_label, comeIntoView) => {
      wailArea.current = { shape: 'line', length: 5, halfWidth: 1 };
      const { space, steps } = lair({ line: true });
      // East of it, so the line runs east.
      const alice = attachPlayer(space, { x: 10.7, z: 10 }, 'alice', { character: TOUGH }).entityId;
      const carol = attachPlayer(space, { x: 41, z: 10 }, 'carol');
      untilWail(steps);
      space.handleMove({ ...BESIDE_BOSS, facing: 0, gait: 'walk', placementRevision: 0 }, alice);
      steps(20);
      const joined = comeIntoView(space, carol);
      const messages = await collectMessages(joined ?? carol.outbox);
      expect(payloads(messages, 'telegraph')).toEqual([
        { id: 'telegraph-1', casterId: BOSS, kind: 'wail', x: 10, z: 10, heading: 90, seconds: 1.5, totalSeconds: 2.5 },
      ]);
    },
  );
});

describe('slot 1 at a dreamer', () => {
  const HEALER: Partial<Character> = { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) };
  const HURT: Partial<Character> = { energy: energy({ healthCurrent: 50 }) };

  it.each<[string, Partial<Character>, Inventory]>([
    ['a Fighter, Moonstone in hand or not', STRIKER, wearing(MOONSTONE)],
    ['a Healer with the Moonstone put away', HEALER, carrying({ bag: [MOONSTONE] })],
    ['a Healer with a weapon in hand', HEALER, wearing(CUDGEL)],
  ])('is refused to %s', (_label, character, inventory) => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character, inventory });
    const hurt = attachPlayer(space, { x: 5, z: 6 }, 'hurt', { character: HURT });
    engage(space, hurt.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
    expect(energyOf(space, healer.entityId).spiritCurrent).toBe(100);
  });

  const GUARD = makeNPC('guard', { x: 6, z: 5 }, { greeting: 'Hello.' });
  const GUARD_ID = 'npc:TestSector/guard';

  it('is refused at an NPC to a Healer with the Moonstone in hand, so it is not on at a dreamer targeted next', async () => {
    const { space, steps } = arena({ npcs: [GUARD] });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const hurt = attachPlayer(space, { x: 5, z: 6 }, 'hurt', { character: HURT });
    engage(space, GUARD_ID, healer.entityId);
    space.handleTarget(hurt.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
    expect(energyOf(space, healer.entityId).spiritCurrent).toBe(100);
    expect(payloads(await collectMessages(healer.outbox), 'mend')).toEqual([]);
  });

  it('is refused at an NPC to a Healer with the Moonstone in hand, and the space steps on', () => {
    const { space, steps } = arena({ npcs: [GUARD] }, { ghost: false });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    engage(space, GUARD_ID, healer.entityId);
    expect(() => steps(60)).not.toThrow();
  });

  it.each<[string, (space: SpaceActor, healerId: string) => void, number]>([
    ['stays on from one dreamer to the next', () => {}, 60],
    ['stays on through a nightmare targeted between them, which the empty main hand attacks', (space, healerId) => space.handleTarget(GHOST, healerId), 60],
  ])('%s', (_label, between, health) => {
    const { clock, space, steps } = arena();
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const bren = attachPlayer(space, { x: 5, z: 6 }, 'bren', { character: { energy: energy({ healthCurrent: 100 }) } });
    const alia = attachPlayer(space, { x: 6, z: 5 }, 'alia', { character: HURT });
    engage(space, bren.entityId, healer.entityId);
    steps(1);
    between(space, healer.entityId);
    steps(1);
    space.handleTarget(alia.entityId, healer.entityId);
    clock.ms += 1000;
    steps(1);
    expect(energyOf(space, alia.entityId).healthCurrent).toBe(health);
  });

  it.each<[string, Partial<Character>]>([
    ['a Healer with a weapon in hand', HEALER],
    ['a Fighter', STRIKER],
  ])('from a nightmare to a dreamer goes off for %s, and stays off on changing back', async (_label, character) => {
    const { clock, space, steps, dice } = arena();
    dice.hit = false;
    const engager = attachPlayer(space, BESIDE_GHOST, 'engager', { character, inventory: wearing(CUDGEL) });
    const hurt = attachPlayer(space, { x: 10.6, z: 11.2 }, 'hurt', { character: HURT });
    attackGhost(space, engager.entityId);
    steps(1);
    space.handleTarget(hurt.entityId, engager.entityId);
    clock.ms += 1000;
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
    space.handleTarget(GHOST, engager.entityId);
    clock.ms += 1000;
    steps(1);
    const swings = payloads(await collectMessages(hurt.outbox), 'blow').filter((blow) => blow.attackerId === engager.entityId);
    // The one swing made at the nightmare before the dreamer was targeted.
    expect(swings).toEqual([{ attackerId: engager.entityId, targetId: GHOST, hit: false }]);
  });

  it('goes off when the target leaves the space, so they are not mended once back and targeted again', () => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const hurt = attachPlayer(space, { x: 5, z: 6 }, 'hurt', { character: HURT });
    engage(space, hurt.entityId, healer.entityId);
    space.handOver(hurt.entityId, true);
    steps(1);
    space.attach(hurt.character, wearing(), new ConnectionOutbox(4096), 0, 'en');
    space.handleTarget(hurt.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
  });

  it('starts off in a new space, as after a door, though the Healer targets the same dreamer there', () => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const hurt = attachPlayer(space, { x: 5, z: 6 }, 'hurt', { character: HURT });
    engage(space, hurt.entityId, healer.entityId);
    space.handOver(healer.entityId, false);
    space.attach(healer.character, wearing(MOONSTONE), new ConnectionOutbox(4096), 0, 'en');
    space.handleTarget(hurt.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
  });

  it('stays on when the dreamer mended falls, and raises them once the Healer steps into touch', async () => {
    const { space, steps, dice } = arena();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', { character: { energy: energy({ healthCurrent: 9 }) } });
    // Beyond the reach of Touch at rank 2, 4 m.
    const healer = attachPlayer(space, { x: 10, z: 14.8 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    engage(space, fighter.entityId, healer.entityId);
    steps(1);
    expect(space.isFallen(fighter.entityId)).toBe(true);
    dice.hit = false;
    // In touch of where the fighter lies, fallen back from where they stood.
    space.handleMove({ x: 10, z: FALLEN_BESIDE_GHOST.z + 0.7, facing: 180, gait: 'jog', placementRevision: 0 }, healer.entityId);
    steps(1);
    const raisings = payloads(await collectMessages(fighter.outbox), 'raising');
    expect(raisings.map(({ state, healerIds }) => ({ state, healerIds }))).toEqual([{ state: 'holding', healerIds: [healer.entityId] }]);
  });
});

describe('slot 1 with two hands', () => {
  const HEALER: Partial<Character> = { progression: progression('healer', { touch: 2 }) };
  const HURT: Partial<Character> = { energy: energy({ healthCurrent: 50 }) };
  const MOONSTONE_PUT_AWAY = carrying({ worn: [CUDGEL], bag: [MOONSTONE] });
  const blowsBy = (messages: readonly SomnioMessage[], attackerId: string) => payloads(messages, 'blow').filter((blow) => blow.attackerId === attackerId);

  it('attacks a nightmare and mends a dreamer, by the target, for a Healer holding a weapon and the Moonstone', async () => {
    const { clock, space, steps, dice } = arena();
    dice.hit = false;
    const healer = attachPlayer(space, BESIDE_GHOST, 'healer', { character: HEALER, inventory: wearing(CUDGEL, MOONSTONE) });
    const hurt = attachPlayer(space, { x: 10.6, z: 11.2 }, 'hurt', { character: HURT });
    attackGhost(space, healer.entityId);
    steps(1);
    space.handleTarget(hurt.entityId, healer.entityId);
    clock.ms += 1000;
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(60);
    space.handleTarget(GHOST, healer.entityId);
    clock.ms += 1000;
    steps(1);
    const miss = { attackerId: healer.entityId, targetId: GHOST, hit: false };
    expect(blowsBy(await collectMessages(hurt.outbox), healer.entityId)).toEqual([miss, miss]);
  });

  it('stays on at a nightmare as the Moonstone comes into the off hand and the weapon leaves the main hand', async () => {
    const { clock, space, steps, dice } = arena();
    dice.hit = false;
    const healer = attachPlayer(space, BESIDE_GHOST, 'healer', { character: HEALER, inventory: MOONSTONE_PUT_AWAY });
    attackGhost(space, healer.entityId);
    steps(1);
    space.handleEquip(MOONSTONE.id, undefined, healer.entityId);
    clock.ms += 1000;
    steps(1);
    space.handleUnequip('mainHand', healer.entityId);
    clock.ms += 1000;
    steps(1);
    expect(blowsBy(await collectMessages(healer.outbox), healer.entityId)).toHaveLength(3);
  });

  it('goes off at a dreamer once the Moonstone leaves the off hand, and stays off once it is back', () => {
    const { clock, space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const hurt = attachPlayer(space, { x: 5, z: 6 }, 'hurt', { character: HURT });
    engage(space, hurt.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(60);
    space.handleUnequip('offHand', healer.entityId);
    clock.ms += 1000;
    steps(1);
    space.handleEquip(MOONSTONE.id, undefined, healer.entityId);
    clock.ms += 1000;
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(60);
  });
});

describe('wearing and putting away', () => {
  const CAP: ItemInstance = { id: '00000000-0000-7000-8000-000000000021', ...common('cap') };
  const BUCKLER: ItemInstance = { id: '00000000-0000-7000-8000-000000000022', ...common('buckler') };
  const TUNIC: ItemInstance = { id: '00000000-0000-7000-8000-000000000023', ...common('tunic') };
  const FINE_TUNIC: ItemInstance = { id: '00000000-0000-7000-8000-000000000024', ...common('tunic'), tier: 3 };
  const fullBag = (): ItemInstance[] =>
    Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({
      ...CAP,
      id: `00000000-0000-7000-8000-1${String(index).padStart(11, '0')}`,
    }));
  const inventoryOf = (space: SpaceActor, entityId: string): Inventory => space.snapshotForPlayer(entityId)!.inventory;

  it('wears an item on the head and puts it away again, as it does an item in the hand', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ bag: [CAP] }) });
    space.handleEquip(CAP.id, undefined, alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual(wearing(CAP));
    space.handleUnequip('head', alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual(carrying({ bag: [CAP] }));
    const sent = payloads(await collectMessages(alice.outbox), 'inventory').slice(1);
    expect(sent.map(({ equipped, bag }) => [equipped.map(({ slot, item }) => [slot, item.id]), bag.map(({ item }) => item.id)])).toEqual([
      [[['head', CAP.id]], []],
      [[], [CAP.id]],
    ]);
  });

  it('wears a bracelet in the free bracelet slot, else in the first, and never round the neck', () => {
    const bracelets = [0, 1, 2].map((index): ItemInstance => ({ id: `00000000-0000-7000-8000-00000000003${index}`, ...common('bracelet') }));
    const [first, second, third] = bracelets as [ItemInstance, ItemInstance, ItemInstance];
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ bag: bracelets }) });
    space.handleEquip(first.id, undefined, alice.entityId);
    space.handleEquip(second.id, undefined, alice.entityId);
    expect(inventoryOf(space, alice.entityId).equipped).toEqual({ bracelet1: first, bracelet2: second });
    space.handleEquip(third.id, undefined, alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual({ coins: 0, equipped: { bracelet1: third, bracelet2: second }, bag: [{ place: 2, item: first }] });
  });

  it('puts what the slot wore into the bag as another item takes it', () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ worn: [MOONSTONE], bag: [BUCKLER] }) });
    space.handleEquip(BUCKLER.id, undefined, alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual(carrying({ worn: [BUCKLER], bag: [MOONSTONE] }));
  });

  it('shows a dreamer joining the people of one already there and the base and tier of everything they wear and hold', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', {
      character: { people: 'sopors' },
      inventory: carrying({ worn: [MOONSTONE, CAP, FINE_TUNIC] }),
    });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob');
    const shown = entities(await collectMessages(bob.outbox)).find(({ id }) => id === alice.entityId)!;
    expect(shown).toMatchObject({
      people: 'sopors',
      outfit: [
        { slot: 'offHand', baseId: 'moonstone', tier: 1 },
        { slot: 'head', baseId: 'cap', tier: 1 },
        { slot: 'chest', baseId: 'tunic', tier: 3 },
      ],
    });
    expect(shown).not.toHaveProperty('characterModelId');
  });

  it('shows everyone who sees the dreamer what they wear and hold on each change of a slot, a piece taken off left out', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ worn: [MOONSTONE], bag: [CUDGEL, CAP] }) });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob');
    space.handleEquip(CUDGEL.id, undefined, alice.entityId);
    space.handleEquip(CAP.id, undefined, alice.entityId);
    space.handleUnequip('head', alice.entityId);
    const cudgel = { slot: 'mainHand', baseId: 'cudgel', tier: 1 } as const;
    const moonstone = { slot: 'offHand', baseId: 'moonstone', tier: 1 } as const;
    expect(payloads(await collectMessages(bob.outbox), 'outfit')).toEqual([
      { entityId: alice.entityId, outfit: [cudgel, moonstone] },
      { entityId: alice.entityId, outfit: [cudgel, moonstone, { slot: 'head', baseId: 'cap', tier: 1 }] },
      { entityId: alice.entityId, outfit: [cudgel, moonstone] },
    ]);
  });

  it('shows a piece of the same base and another tier taking a slot as a change', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ worn: [TUNIC], bag: [FINE_TUNIC] }) });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob');
    space.handleEquip(FINE_TUNIC.id, undefined, alice.entityId);
    expect(payloads(await collectMessages(bob.outbox), 'outfit')).toEqual([
      { entityId: alice.entityId, outfit: [{ slot: 'chest', baseId: 'tunic', tier: 3 }] },
    ]);
  });

  it('shows a bracelet moved to the other wrist as a change', async () => {
    const bracelet: ItemInstance = { id: '00000000-0000-7000-8000-000000000041', ...common('bracelet') };
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ bag: [bracelet] }) });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob');
    space.handleEquip(bracelet.id, 'bracelet2', alice.entityId);
    space.handleEquip(bracelet.id, 'bracelet1', alice.entityId);
    expect(payloads(await collectMessages(bob.outbox), 'outfit')).toEqual([
      { entityId: alice.entityId, outfit: [{ slot: 'bracelet2', baseId: 'bracelet', tier: 1 }] },
      { entityId: alice.entityId, outfit: [{ slot: 'bracelet1', baseId: 'bracelet', tier: 1 }] },
    ]);
  });

  it('shows no one else a move inside the bag', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ worn: [TUNIC], bag: [CAP] }) });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob');
    space.handleMoveItem(CAP.id, 3, alice.entityId);
    expect(inventoryOf(space, alice.entityId).bag).toEqual([{ place: 3, item: CAP }]);
    expect(payloads(await collectMessages(bob.outbox), 'outfit')).toEqual([]);
  });

  it('refuses to put a worn item into a full bag', () => {
    const { space } = arena({}, { ghost: false });
    const full = carrying({ worn: [CAP, BUCKLER], bag: fullBag() });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: full });
    space.handleUnequip('head', alice.entityId);
    space.handleMoveItem(BUCKLER.id, 3, alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual(full);
  });

  it("refuses another role's set piece, changing nothing and answering nothing, and wears it for its role", async () => {
    const wimple: ItemInstance = { id: '00000000-0000-7000-8000-000000000060', ...setPieceItem('cap', 3, 'healer', 1) };
    const { space } = arena({}, { ghost: false });
    const fighter = attachPlayer(space, { x: 5, z: 5 }, 'fighter', { character: STRIKER, inventory: carrying({ bag: [wimple] }) });
    const healer = attachPlayer(space, { x: 6, z: 5 }, 'healer', { character: { progression: progression('healer') }, inventory: carrying({ bag: [wimple] }) });
    space.handleEquip(wimple.id, undefined, fighter.entityId);
    space.handleEquip(wimple.id, undefined, healer.entityId);
    expect(inventoryOf(space, fighter.entityId)).toEqual(carrying({ bag: [wimple] }));
    expect(payloads(await collectMessages(fighter.outbox), 'inventory')).toHaveLength(1);
    expect(inventoryOf(space, healer.entityId).equipped).toEqual({ head: wimple });
  });

  it('refuses an item above the level, changing nothing, and wears it once the dreamer reaches its level', () => {
    const helm: ItemInstance = { ...CAP, id: '00000000-0000-7000-8000-000000000062', requiredLevel: 13 };
    const { space } = arena({}, { ghost: false });
    const below = attachPlayer(space, { x: 5, z: 5 }, 'below', {
      character: { progression: progression('fighter', {}, { level: 12 }) },
      inventory: carrying({ bag: [helm] }),
    });
    const reached = attachPlayer(space, { x: 6, z: 5 }, 'reached', {
      character: { progression: progression('fighter', {}, { level: 13 }) },
      inventory: carrying({ bag: [helm] }),
    });
    space.handleEquip(helm.id, undefined, below.entityId);
    space.handleEquip(helm.id, undefined, reached.entityId);
    expect(inventoryOf(space, below.entityId)).toEqual(carrying({ bag: [helm] }));
    expect(inventoryOf(space, reached.entityId).equipped).toEqual({ head: helm });
  });

  it("changes places between a worn piece and a set piece in the bag for the set's role alone", () => {
    const wimple: ItemInstance = { id: '00000000-0000-7000-8000-000000000061', ...setPieceItem('cap', 3, 'healer', 1) };
    const { space } = arena({}, { ghost: false });
    const worn = carrying({ worn: [CAP], bag: [wimple] });
    const fighter = attachPlayer(space, { x: 5, z: 5 }, 'fighter', { character: STRIKER, inventory: worn });
    const healer = attachPlayer(space, { x: 6, z: 5 }, 'healer', { character: { progression: progression('healer') }, inventory: worn });
    space.handleMoveItem(CAP.id, 0, fighter.entityId);
    space.handleMoveItem(CAP.id, 0, healer.entityId);
    expect(inventoryOf(space, fighter.entityId)).toEqual(worn);
    expect(inventoryOf(space, healer.entityId)).toEqual(carrying({ worn: [wimple], bag: [CAP] }));
  });

  it('wears a bracelet in the bracelet slot asked for, and moves a worn one to the other', () => {
    const bracelet: ItemInstance = { id: '00000000-0000-7000-8000-000000000040', ...common('bracelet') };
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ bag: [bracelet] }) });
    space.handleEquip(bracelet.id, 'bracelet2', alice.entityId);
    expect(inventoryOf(space, alice.entityId).equipped).toEqual({ bracelet2: bracelet });
    space.handleEquip(bracelet.id, 'bracelet1', alice.entityId);
    space.handleEquip(bracelet.id, 'neck', alice.entityId);
    expect(inventoryOf(space, alice.entityId).equipped).toEqual({ bracelet1: bracelet });
  });

  it('moves a bagged item to the place asked for, swapping with the item there, and answers with the bag at its places', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ bag: [CAP, BUCKLER] }) });
    space.handleMoveItem(CAP.id, 9, alice.entityId);
    space.handleMoveItem(BUCKLER.id, 9, alice.entityId);
    space.handleMoveItem(BUCKLER.id, 9, alice.entityId);
    space.handleMoveItem(CAP.id, SOMNIO_PROTOCOL_CONSTANTS.maxBagItems, alice.entityId);
    const sent = payloads(await collectMessages(alice.outbox), 'inventory').slice(1);
    expect(sent.map(({ bag }) => bag.map(({ place, item }) => [place, item.id]))).toEqual([
      [
        [1, BUCKLER.id],
        [9, CAP.id],
      ],
      [
        [1, CAP.id],
        [9, BUCKLER.id],
      ],
    ]);
  });

  it('puts a worn item away at the place it is dropped on, or changes it for the item there that fits its slot, even in a full bag', () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { inventory: carrying({ worn: [CAP], bag: [BUCKLER] }) });
    space.handleMoveItem(CAP.id, 6, alice.entityId);
    expect(inventoryOf(space, alice.entityId)).toEqual({
      coins: 0,
      equipped: {},
      bag: [
        { place: 0, item: BUCKLER },
        { place: 6, item: CAP },
      ],
    });
    const full = fullBag();
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob', {
      inventory: carrying({ worn: [{ ...CAP, id: '00000000-0000-7000-8000-000000000050' }], bag: full }),
    });
    space.handleMoveItem('00000000-0000-7000-8000-000000000050', 4, bob.entityId);
    expect(inventoryOf(space, bob.entityId).equipped.head).toEqual(full[4]);
    expect(inventoryOf(space, bob.entityId).bag[4]).toEqual({ place: 4, item: { ...CAP, id: '00000000-0000-7000-8000-000000000050' } });
  });
});

describe('what a dreamer never does', () => {
  it('harms no dreamer, whoever engages them and whatever they hold', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const victim = attachPlayer(space, { x: 5, z: 5 }, 'victim', { character: { energy: energy({ healthCurrent: 50 }) } });
    const brawler = attachPlayer(space, { x: 5, z: 5.6 }, 'brawler', { character: STRIKER, inventory: wearing(CUDGEL) });
    const pretender = attachPlayer(space, { x: 5.6, z: 5 }, 'pretender', { inventory: wearing(MOONSTONE) });
    const before = [victim, pretender].map((player) => energyOf(space, player.entityId));
    engage(space, victim.entityId, brawler.entityId);
    engage(space, victim.entityId, pretender.entityId);
    steps(1);
    expect([victim, pretender].map((player) => energyOf(space, player.entityId))).toEqual(before);
    expect(payloads(await collectMessages(victim.outbox), 'blow')).toEqual([]);
  });

  it('does nothing a fallen dreamer asks for: no Attack, no answer, no Mend', async () => {
    const { space, steps, dice } = arena({ npcs: [makeNPC('guard', { x: 10, z: 12 }, { greeting: 'Hello, $name.', dialog: unconditionalSteps('More.') })] });
    dice.hit = false;
    const fallen = { energy: energy({ healthCurrent: 0 }), progression: progression('healer', { touch: 3 }) };
    const alice = attachPlayer(space, { x: 10, z: 10.85 }, 'alice', { character: fallen, inventory: wearing(MOONSTONE) });
    const hurt = attachPlayer(space, { x: 10.6, z: 10.85 }, 'hurt', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(space, GHOST, alice.entityId);
    space.handleInteract('npc:TestSector/guard', alice.entityId);
    engage(space, hurt.entityId, alice.entityId);
    steps(1);
    expect(energyOf(space, alice.entityId)).toEqual({ ...FULL_VIGIL, healthCurrent: 0, balanceCurrent: 100, spiritCurrent: 100 });
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(50);
    const messages = await collectMessages(hurt.outbox);
    // The guard greets whoever is near, and says no more to one who asked while fallen.
    expect(serverSays(messages)).toEqual(['Hello, alice.']);
    expect(payloads(messages, 'blow').filter((blow) => blow.attackerId === alice.entityId)).toEqual([]);
  });
});
