import { describe, expect, it } from 'vitest';
import { NO_PROGRESSION, bountyIdOf, experienceToNext, itemStats, quest, questExperience } from '@somnio/core';
import type { Character, LevelProgress, Point, QuestLog } from '@somnio/core';
import { LEVEL_CAP } from '@somnio/protocol';
import type { Energy, UseDoorMessage } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import type { PlayerTransient } from '../src/world/spaceActor.ts';
import { DAY, noon, offered } from './support/bountyBoard.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  FULL_VIGIL,
  GHOST,
  MOONSTONE,
  STRIKER,
  arena,
  characterOf,
  energy,
  energyOf,
  engage,
  progression,
  payloads,
  strike,
  wearing,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeNPC } from './support/sectorFactory.ts';

type Arena = ReturnType<typeof arena>;

/** A Fighter whose one landed swing drives off any nightmare of the arena. */
const SLAYER: Partial<Character> = { progression: progression('fighter', { strike: 100 }) };
/** A Healer who mends 10 health a touch and raises the fallen. */
const HEALER: Partial<Character> = { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) };
const HEALER_AT: Point = { x: 5, z: 5 };
/** Within a Moonstone's touch of `HEALER_AT`. */
const TARGET_AT: Point = { x: 5, z: 5.7 };
/** Within a Moonstone's touch of `BESIDE_GHOST`, though farther from the Ghost. */
const BEHIND_TARGET: Point = { x: 10, z: 12 };
const DOOR: UseDoorMessage = { sector: 'TestSector', doorId: 'door' };
/** Beside Verna in the Blossom Meadow of `meadowAndSquare`, and beside the bounty board on its square. */
const AT_VERNA: Point = { x: 24, z: 17 };
const AT_BOARD: Point = { x: 64, z: 17.5 };
const VERNA = 'npc:BlossomMeadow/verna';
const BOARD = 'fixture:EdariaSquare/fixture-1';
/** What *East of the Gate* pays, and an experience of level 1 it lifts into the next from, with half of it left over. */
const ERRAND = questExperience(quest('east-of-the-gate'));
const NEARLY_TWO = experienceToNext(1)! - ERRAND / 2;
/** Common trousers, 6 Health. */
const TROUSERS = { id: '00000000-0000-7000-8000-000000000010', ...common('trousers') };

/** A level-2 Healer's experience for each point of a level-2 nightmare's harm mended on another. */
const PER_POINT = 55 / 80;

function progressOf(world: Arena, entityId: string): LevelProgress {
  const { level, experience } = characterOf(world.space, entityId).progression;
  return { level, experience };
}

/** The character at the level, what it has grown into otherwise kept. */
function atLevel(character: Partial<Character>, level: number): Partial<Character> {
  return { ...character, progression: { ...(character.progression ?? NO_PROGRESSION), level } };
}

/** Carries the dreamer back into the space as through a door, at `healthCurrent`, and with what of `transient` is given besides what they carried. */
function throughDoor(world: Arena, entityId: string, healthCurrent: number, transient: Partial<PlayerTransient>): void {
  const { checkpoint, transient: carried } = world.space.handOver(entityId, false, DOOR)!;
  const character = { ...checkpoint.character, energy: energy({ healthCurrent }) };
  world.space.attach(character, checkpoint.inventory, new ConnectionOutbox(4096), 0, 'en', { ...carried, ...transient });
}

/** A level-2 Healer at `HEALER_AT`, and a dreamer in their touch who arrives at `healthCurrent` with a level-2 nightmare's `wounds`. */
function besideWounded(world: Arena, healthCurrent: number, wounds: number) {
  const healer = attachPlayer(world.space, HEALER_AT, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
  const target = attachPlayer(world.space, TARGET_AT, 'target');
  throughDoor(world, target.entityId, healthCurrent, { wounds: { health: wounds, level: 2 } });
  return { healer, target };
}

/** Steps until the Ghost lands one strike on the dreamer, then has it miss every strike after. */
function struckOnce(world: Arena, entityId: string): void {
  const before = energyOf(world.space, entityId).healthCurrent;
  for (let guard = 0; guard < 100 && energyOf(world.space, entityId).healthCurrent === before; guard += 1) world.steps(1);
  world.dice.hit = false;
}

/** Steps until the dreamer stands. */
function untilRaised(world: Arena, entityId: string): void {
  for (let guard = 0; guard < 200 && world.space.isFallen(entityId); guard += 1) world.steps(1);
}

/** A dreamer at 1 health beside the Ghost, felled by its first strike, which then misses every strike after; and a level-2 Healer in touch of where they fall. */
function felled(world: Arena) {
  const healer = attachPlayer(world.space, { x: 10, z: 11 }, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
  const target = attachPlayer(world.space, BESIDE_GHOST, 'target', { character: { energy: energy({ healthCurrent: 1 }) } });
  struckOnce(world, target.entityId);
  expect(world.space.isFallen(target.entityId)).toBe(true);
  return { healer, target };
}

/** The arena with the Blossom Meadow east of it, where Verna stands, and the square east of that with the bounty board, on the board's day. */
function meadowAndSquare(): Arena {
  const world = arena(
    {},
    {
      ghost: false,
      sectors: [
        outdoorSector('BlossomMeadow', { x: 20, z: 0 }, { npcs: [makeNPC('verna', { x: 4, z: 16 }, {})] }),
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
  world.wall.ms = noon(DAY);
  return world;
}

/** A dreamer of the level and experience holding the errand Verna takes, beside her, their pools full but for `pools`. */
function holdingEastOfTheGate(world: Arena, progress: LevelProgress, pools: Partial<Energy> = {}, outbox = new ConnectionOutbox(4096)) {
  const quests: QuestLog = { active: [{ questId: 'east-of-the-gate', progress: [1] }], done: ['newcomer-errand'], bounties: [] };
  return attachPlayer(world.space, AT_VERNA, 'alice', {
    character: { progression: { ...NO_PROGRESSION, ...progress }, quests, energy: energy(pools) },
    outbox,
  });
}

describe('experience for a nightmare driven off', () => {
  it("pays the sharer by the Ghost's level against their own, and nothing to one it is gray to", () => {
    for (const [level, paid] of [
      [2, 55],
      [7, 0],
    ] as const) {
      const world = arena();
      const striker = attachPlayer(world.space, BESIDE_GHOST, 'striker', { character: atLevel(STRIKER, level), inventory: wearing(CUDGEL) });
      strike(world, GHOST, 3, striker.entityId);
      expect(progressOf(world, striker.entityId)).toEqual({ level, experience: paid });
    }
  });

  it('tells a sharer the Ghost is gray to alone that it gave them nothing', () => {
    const world = arena();
    const gray = recordingOutbox();
    const even = recordingOutbox();
    const striker = attachPlayer(world.space, BESIDE_GHOST, 'striker', {
      character: atLevel(STRIKER, 7),
      inventory: wearing(CUDGEL),
      outbox: gray.outbox,
    });
    attachPlayer(world.space, { x: 11, z: 10.7 }, 'other', { character: atLevel({}, 2), outbox: even.outbox });
    strike(world, GHOST, 3, striker.entityId);
    expect(payloads(gray.sent, 'noExperience')).toEqual([{ monsterKind: 'ghost' }]);
    expect(payloads(even.sent, 'noExperience')).toEqual([]);
  });

  it('pays twice as much for an elite', () => {
    const world = arena({}, { elite: 'stony' });
    const striker = attachPlayer(world.space, BESIDE_GHOST, 'striker', { character: atLevel(SLAYER, 2), inventory: wearing(CUDGEL) });
    strike(world, GHOST, 1, striker.entityId);
    expect(progressOf(world, striker.entityId)).toEqual({ level: 2, experience: 110 });
  });

  it.each([1, 7])('pays a level-1 sharer the same beside a level-%i one, a tenth more for the other', (otherLevel) => {
    const world = arena();
    const striker = attachPlayer(world.space, BESIDE_GHOST, 'striker', { character: atLevel(STRIKER, 1), inventory: wearing(CUDGEL) });
    const other = attachPlayer(world.space, { x: 11, z: 10.7 }, 'other', { character: atLevel({}, otherLevel) });
    strike(world, GHOST, 3, striker.entityId);
    expect(characterOf(world.space, striker.entityId).progression.experience).toBeCloseTo(55 * 1.05 * 1.1, 9);
    expect(characterOf(world.space, other.entityId).progression.experience).toBeCloseTo(otherLevel === 1 ? 55 * 1.05 * 1.1 : 0, 9);
  });

  it('pays each of three sharers a fifth more', () => {
    const world = arena();
    const striker = attachPlayer(world.space, BESIDE_GHOST, 'striker', { character: atLevel(STRIKER, 2), inventory: wearing(CUDGEL) });
    const others = [
      { x: 11, z: 10.7 },
      { x: 9, z: 10.7 },
    ].map((at, index) => attachPlayer(world.space, at, `other${index}`, { character: atLevel({}, 2) }));
    strike(world, GHOST, 3, striker.entityId);
    for (const { entityId } of [striker, ...others]) expect(characterOf(world.space, entityId).progression.experience).toBeCloseTo(66, 9);
  });
});

describe('experience for mending', () => {
  it('pays for the harm the Ghost did, once mended, and nothing to a Healer the Ghost is gray to', () => {
    for (const [level, paid] of [
      [2, 9 * PER_POINT],
      [7, 0],
    ] as const) {
      const world = arena();
      const healer = attachPlayer(world.space, BEHIND_TARGET, 'healer', { character: atLevel(HEALER, level), inventory: wearing(MOONSTONE) });
      const target = attachPlayer(world.space, BESIDE_GHOST, 'target', { character: { energy: FULL_VIGIL } });
      struckOnce(world, target.entityId);
      expect(energyOf(world.space, target.entityId).healthCurrent).toBe(94);
      engage(world.space, target.entityId, healer.entityId);
      world.steps(1);
      expect(energyOf(world.space, target.entityId).healthCurrent).toBe(103);
      expect(characterOf(world.space, healer.entityId).progression.experience).toBeCloseTo(paid, 9);
    }
  });

  it("pays two mends that each mend part of one wound the wound's worth together, less the unit the dreamer recovers between them", () => {
    const world = arena({}, { ghost: false });
    const { healer, target } = besideWounded(world, 85, 18);
    engage(world.space, target.entityId, healer.entityId);
    world.steps(1);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBeCloseTo(10 * PER_POINT, 9);
    world.steps(20);
    expect(energyOf(world.space, target.entityId).healthCurrent).toBe(103);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBeCloseTo(17 * PER_POINT, 9);
  });

  it('pays a mend that closes a wound and a gap gear made for the wound alone', () => {
    const world = arena({}, { ghost: false });
    const { healer, target } = besideWounded(world, 85, 5);
    engage(world.space, target.entityId, healer.entityId);
    world.steps(1);
    expect(energyOf(world.space, target.entityId).healthCurrent).toBe(95);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBeCloseTo(5 * PER_POINT, 9);
  });

  it('forgets a wound mended whole while gear leaves Health missing', () => {
    const world = arena({}, { ghost: false });
    const { healer, target } = besideWounded(world, 85, 5);
    engage(world.space, target.entityId, healer.entityId);
    world.steps(1);
    expect(energyOf(world.space, target.entityId).healthCurrent).toBeLessThan(energyOf(world.space, target.entityId).healthMax);
    expect(world.space.handOver(target.entityId, false, DOOR)!.transient.wounds).toBeUndefined();
  });

  it('pays a quarter for mending oneself', () => {
    const world = arena({}, { ghost: false });
    const healer = attachPlayer(world.space, HEALER_AT, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
    throughDoor(world, healer.entityId, 95, { wounds: { health: 5, level: 2 } });
    engage(world.space, healer.entityId, healer.entityId);
    world.steps(1);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBeCloseTo((5 * PER_POINT) / 4, 9);
  });

  it.each([
    ['out of a fight', false],
    ['in a fight', true],
  ])('pays nothing for the health a Health item taken off and put back on leaves missing, %s', (_label, fighting) => {
    const world = arena({}, { ghost: fighting });
    world.dice.hit = false;
    const healer = attachPlayer(world.space, BEHIND_TARGET, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
    const target = attachPlayer(world.space, BESIDE_GHOST, 'target', { inventory: wearing(TROUSERS) });
    world.steps(5);
    world.space.handleUnequip('legs', target.entityId);
    world.space.handleEquip(TROUSERS.id, undefined, target.entityId);
    expect(energyOf(world.space, target.entityId)).toMatchObject({ healthCurrent: 100, healthMax: 109 });
    engage(world.space, target.entityId, healer.entityId);
    world.steps(1);
    expect(energyOf(world.space, target.entityId).healthCurrent).toBe(109);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBe(0);
  });
});

describe('experience for a raise', () => {
  it('pays the Healer an even nightmare of the level of the one that felled the dreamer', () => {
    const world = arena();
    const { healer, target } = felled(world);
    engage(world.space, target.entityId, healer.entityId);
    untilRaised(world, target.entityId);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBe(55);
  });

  it('pays for a dreamer brought through a door after falling, and nothing once they woke', () => {
    const world = arena();
    const { healer, target } = felled(world);
    const { transient } = world.space.handOver(target.entityId, false, DOOR)!;
    expect(transient).toMatchObject({ wounds: { health: 1, level: 2 }, felledLevel: 2 });
    expect(world.space.handOver(healer.entityId, false)!.transient).toMatchObject({ wounds: undefined, felledLevel: undefined });

    const beyond = arena({}, { ghost: false });
    const arrived = attachPlayer(beyond.space, TARGET_AT, 'target', { character: { energy: energy({ healthCurrent: 0 }) } });
    throughDoor(beyond, arrived.entityId, 0, { felledLevel: transient.felledLevel });
    const raiser = attachPlayer(beyond.space, HEALER_AT, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
    engage(beyond.space, arrived.entityId, raiser.entityId);
    untilRaised(beyond, arrived.entityId);
    expect(characterOf(beyond.space, raiser.entityId).progression.experience).toBe(55);
  });

  it('pays nothing for a dreamer whose fall the server forgot', () => {
    const world = arena({}, { ghost: false });
    const healer = attachPlayer(world.space, HEALER_AT, 'healer', { character: atLevel(HEALER, 2), inventory: wearing(MOONSTONE) });
    const target = attachPlayer(world.space, TARGET_AT, 'target', { character: { energy: energy({ healthCurrent: 0 }) } });
    engage(world.space, target.entityId, healer.entityId);
    untilRaised(world, target.entityId);
    expect(world.space.isFallen(target.entityId)).toBe(false);
    expect(characterOf(world.space, healer.entityId).progression.experience).toBe(0);
  });
});

describe('experience for a quest', () => {
  it('pays a quest by what it asks: an errand of the Blossom Meadow', () => {
    const world = meadowAndSquare();
    const alice = holdingEastOfTheGate(world, { level: 1, experience: 0 });
    world.space.handleTurnInQuest(VERNA, 'east-of-the-gate', alice.entityId);
    expect(progressOf(world, alice.entityId)).toEqual({ level: 1, experience: ERRAND });
  });

  it('pays a bounty held through a save and a reload half its nightmares, by the dreamer level, and nothing once they outgrew its land', () => {
    for (const [level, paid] of [
      [14, 57.5],
      [20, 0],
    ] as const) {
      const world = meadowAndSquare();
      const bounty = offered(DAY)[0]!;
      const questId = bountyIdOf(bounty);
      const quests: QuestLog = { active: [{ questId, progress: [bounty.count], definition: bounty }], done: [], bounties: [] };
      const saved = attachPlayer(world.space, AT_BOARD, 'alice', { character: { ...atLevel({}, level), quests } });
      const { checkpoint } = world.space.handOver(saved.entityId, true)!;
      world.space.attach(checkpoint.character, checkpoint.inventory, new ConnectionOutbox(4096), 0, 'en');
      world.space.handleTurnInQuest(BOARD, questId, saved.entityId);
      expect(characterOf(world.space, saved.entityId).quests.done).toEqual([questId]);
      expect(progressOf(world, saved.entityId)).toEqual({ level, experience: paid });
    }
  });
});

describe('a level gained', () => {
  it('fills every pool to its new maximum, where a gain short of a level fills none', () => {
    const spent = { healthCurrent: 90, balanceCurrent: 40, spiritCurrent: 20 };
    for (const [experience, progression, pools] of [
      [0, { level: 1, experience: ERRAND }, { ...spent, healthMax: 103, balanceMax: 103, spiritMax: 102 }],
      [
        NEARLY_TWO,
        { level: 2, experience: ERRAND / 2 },
        { healthCurrent: 105, balanceCurrent: 104, spiritCurrent: 103, healthMax: 105, balanceMax: 104, spiritMax: 103 },
      ],
    ] as const) {
      const world = meadowAndSquare();
      const alice = holdingEastOfTheGate(world, { level: 1, experience }, spent);
      world.space.handleTurnInQuest(VERNA, 'east-of-the-gate', alice.entityId);
      expect(progressOf(world, alice.entityId)).toEqual(progression);
      expect(energyOf(world.space, alice.entityId)).toEqual(pools);
    }
  });

  it('counts nothing of a piece worn above the level until the level reaches it, and fills the pools to the maxima it raises then', () => {
    const world = meadowAndSquare();
    const quests: QuestLog = { active: [{ questId: 'east-of-the-gate', progress: [1] }], done: ['newcomer-errand'], bounties: [] };
    const alice = attachPlayer(world.space, AT_VERNA, 'alice', {
      character: { progression: { ...NO_PROGRESSION, experience: NEARLY_TWO }, quests, energy: energy({ healthCurrent: 90 }) },
      inventory: wearing({ ...TROUSERS, requiredLevel: 2 }, { id: '00000000-0000-7000-8000-000000000011', ...common('cap') }),
    });
    expect(energyOf(world.space, alice.entityId).healthMax).toBe(103);
    // Taking the cap off settles the maxima again, without the trousers.
    world.space.handleUnequip('head', alice.entityId);
    expect(energyOf(world.space, alice.entityId).healthMax).toBe(103);
    world.space.handleTurnInQuest(VERNA, 'east-of-the-gate', alice.entityId);
    const health = 105 + itemStats(TROUSERS).healthMax;
    expect(energyOf(world.space, alice.entityId)).toMatchObject({ healthCurrent: health, healthMax: health });
  });

  it('fills the pools after the swing that brought the level is paid for', () => {
    const world = arena();
    world.dice.hit = true;
    const slayer = attachPlayer(world.space, BESIDE_GHOST, 'slayer', {
      character: {
        ...SLAYER,
        progression: { ...SLAYER.progression!, experience: 1599 },
        energy: energy({ healthCurrent: 50, balanceCurrent: 60, spiritCurrent: 20 }),
      },
      inventory: wearing(CUDGEL),
    });
    strike(world, GHOST, 1, slayer.entityId);
    expect(progressOf(world, slayer.entityId).level).toBe(2);
    const pools = energyOf(world.space, slayer.entityId);
    expect(pools).toEqual({ ...pools, healthCurrent: pools.healthMax, balanceCurrent: pools.balanceMax, spiritCurrent: pools.spiritMax });
  });

  it('leaves a fallen sharer fallen, their pools as they lay, under the maxima the level raised', () => {
    const world = arena();
    const target = attachPlayer(world.space, BESIDE_GHOST, 'target', {
      character: { progression: { ...NO_PROGRESSION, level: 1, experience: NEARLY_TWO }, energy: energy({ healthCurrent: 1, spiritCurrent: 20 }) },
    });
    struckOnce(world, target.entityId);
    const lying = energyOf(world.space, target.entityId);
    world.dice.hit = true;
    const slayer = attachPlayer(world.space, BESIDE_GHOST, 'slayer', { character: atLevel(SLAYER, 2), inventory: wearing(CUDGEL) });
    strike(world, GHOST, 1, slayer.entityId);
    expect(progressOf(world, target.entityId).level).toBe(2);
    expect(world.space.isFallen(target.entityId)).toBe(true);
    expect(energyOf(world.space, target.entityId)).toEqual({
      ...lying,
      healthMax: lying.healthMax + 2,
      balanceMax: lying.balanceMax + 1,
      spiritMax: lying.spiritMax + 1,
    });
  });

  it('gathers nothing at the last, and tells the dreamer nothing', () => {
    const world = meadowAndSquare();
    const own = recordingOutbox();
    const alice = holdingEastOfTheGate(world, { level: LEVEL_CAP, experience: 0 }, {}, own.outbox);
    own.sent.splice(0);
    world.space.handleTurnInQuest(VERNA, 'east-of-the-gate', alice.entityId);
    expect(progressOf(world, alice.entityId)).toEqual({ level: LEVEL_CAP, experience: 0 });
    expect(payloads(own.sent, 'progression')).toEqual([]);
  });

  it('tells the dreamer alone their progression on each gain, and everyone who sees them each level they rise to', () => {
    for (const [experience, progression, risen] of [
      [0, { level: 1, experience: ERRAND }, false],
      [NEARLY_TWO, { level: 2, experience: ERRAND / 2 }, true],
    ] as const) {
      const world = meadowAndSquare();
      const own = recordingOutbox();
      const alice = holdingEastOfTheGate(world, { level: 1, experience }, {}, own.outbox);
      const watcher = recordingOutbox();
      attachPlayer(world.space, { x: 26, z: 17 }, 'watcher', { outbox: watcher.outbox });
      own.sent.splice(0);
      watcher.sent.splice(0);
      world.space.handleTurnInQuest(VERNA, 'east-of-the-gate', alice.entityId);
      const levelUps = risen ? [{ entityId: alice.entityId, level: 2 }] : [];
      expect(payloads(own.sent, 'progression')).toEqual([{ ...progression, talents: [], bar: [{}, {}, {}, {}, {}] }]);
      expect(payloads(own.sent, 'levelUp')).toEqual(levelUps);
      expect(payloads(watcher.sent, 'progression')).toEqual([]);
      expect(payloads(watcher.sent, 'levelUp')).toEqual(levelUps);
    }
  });
});
