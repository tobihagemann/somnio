import { describe, expect, it } from 'vitest';
import { COMBAT } from '@somnio/core';
import type { Character, TalentId } from '@somnio/core';
import type { Role } from '@somnio/protocol';
import {
  BESIDE_GHOST,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  WAND,
  arena,
  carrying,
  characterOf,
  coinsOf,
  energy,
  energyOf,
  engage,
  face,
  progression,
  payloads,
  runSwings,
  strike,
  wearing,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeNPC } from './support/sectorFactory.ts';

/** A dreamer of the role holding the talents given, with `spiritCurrent` Spirit and every other pool full. */
function holding(role: Role, held: Partial<Record<TalentId, number>>, pools: Parameters<typeof energy>[0] = { spiritCurrent: 50 }): Partial<Character> {
  return { progression: progression(role, held), energy: energy(pools) };
}

describe('spending a point', () => {
  it('takes the next rank of a talent outside a fight, and tells the dreamer what they hold', () => {
    const recorded = recordingOutbox();
    const world = arena({}, { ghost: false });
    const alice = attachPlayer(world.space, { x: 5, z: 5 }, 'alice', {
      outbox: recorded.outbox,
      character: { progression: progression('fighter', { strike: 1 }, { level: 2 }) },
    });
    recorded.sent.splice(0);
    world.space.handleSpendTalent('guard', alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toEqual([
      {
        level: 2,
        experience: 0,
        role: 'fighter',
        talents: [
          { talentId: 'strike', rank: 1 },
          { talentId: 'guard', rank: 1 },
        ],
        bar: [{}, {}, {}, {}, {}],
      },
    ]);
  });

  it('is refused while a nightmare holds the dreamer on its table, and taken once it is driven off, telling the dreamer as the fight begins and ends', () => {
    const recorded = recordingOutbox();
    const world = arena();
    // Strike's four ranks past the free one leave a level-6 Fighter one point.
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      outbox: recorded.outbox,
      character: { progression: progression('fighter', { strike: 5 }, { level: 6 }) },
      inventory: wearing(CUDGEL),
    });
    // The Ghost takes the Fighter on its table as the first step ends, and the next step tells them.
    world.steps(2);
    expect(payloads(recorded.sent, 'fight')).toEqual([{ on: true }]);
    recorded.sent.splice(0);
    world.space.handleSpendTalent('guard', alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toEqual([]);
    expect(characterOf(world.space, alice.entityId).progression.talents).toEqual([{ talentId: 'strike', rank: 5 }]);
    strike(world, GHOST, 3, alice.entityId);
    world.steps(1);
    expect(payloads(recorded.sent, 'fight')).toEqual([{ on: false }]);
    world.space.handleSpendTalent('guard', alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.talents).toContainEqual({ talentId: 'guard', rank: 1 });
  });

  it("is not reset by the role's master while a nightmare holds the dreamer on its table", () => {
    const world = arena({ npcs: [makeNPC('pugnax', { x: 10, z: 12 }, {}, 'fighterMaster')] });
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      character: { progression: progression('fighter', { strike: 3 }, { level: 3 }) },
      inventory: carrying({ coins: 150, worn: [CUDGEL] }),
    });
    world.steps(1);
    world.space.handleResetTalents('npc:TestSector/pugnax', alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.talents).toEqual([{ talentId: 'strike', rank: 3 }]);
  });

  it.each<[string, number, string]>([
    ['with no point left', 1, 'guard'],
    ['in a row its tree has not opened', 2, 'cleave'],
    ['of another role', 2, 'touch'],
    ['that is no talent', 2, 'fireball'],
  ])('refuses a talent %s, sending nothing', (_label, level, talentId) => {
    const recorded = recordingOutbox();
    const world = arena({}, { ghost: false });
    const alice = attachPlayer(world.space, { x: 5, z: 5 }, 'alice', {
      outbox: recorded.outbox,
      character: { progression: progression('fighter', { strike: 1 }, { level }) },
    });
    recorded.sent.splice(0);
    world.space.handleSpendTalent(talentId, alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toEqual([]);
    expect(characterOf(world.space, alice.entityId).progression.talents).toEqual([{ talentId: 'strike', rank: 1 }]);
  });

  it('raises the health maximum by a Toughening rank taken, healing nothing', () => {
    const recorded = recordingOutbox();
    const world = arena({}, { ghost: false });
    const alice = attachPlayer(world.space, { x: 5, z: 5 }, 'alice', {
      outbox: recorded.outbox,
      character: { progression: progression('fighter', { strike: 1 }, { level: 2 }) },
    });
    const before = energyOf(world.space, alice.entityId);
    recorded.sent.splice(0);
    world.space.handleSpendTalent('toughening', alice.entityId);
    const after = { healthCurrent: before.healthCurrent, healthMax: before.healthMax + COMBAT.healthPerTougheningRank };
    expect(energyOf(world.space, alice.entityId)).toMatchObject(after);
    expect(payloads(recorded.sent, 'energy')).toMatchObject([after]);
  });
});

describe('taking the points back at the master', () => {
  /** A level-3 Fighter with the coins and the talents at Pugnax, who asks him for a reset `times` over; answers what they hold then, and what they were told. */
  const reset = (coins: number, held: Partial<Record<TalentId, number>>, times = 1) => {
    const recorded = recordingOutbox();
    const { space } = arena({ npcs: [makeNPC('pugnax', { x: 5, z: 4 }, {}, 'fighterMaster')] }, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', {
      outbox: recorded.outbox,
      character: { progression: progression('fighter', held, { level: 3 }) },
      inventory: carrying({ coins }),
    });
    recorded.sent.splice(0);
    for (let asked = 0; asked < times; asked += 1) space.handleResetTalents('npc:TestSector/pugnax', alice.entityId);
    return { coins: coinsOf(space, alice.entityId), talents: characterOf(space, alice.entityId).progression.talents, sent: recorded.sent };
  };

  it('takes 50 coins for each level, once for two presses at once, and says so before the talents', () => {
    const { coins, talents, sent } = reset(400, { strike: 2, guard: 1 }, 2);
    expect({ coins, talents }).toEqual({ coins: 250, talents: [{ talentId: 'strike', rank: 1 }] });
    expect(sent.map(({ tag }) => tag)).toEqual(['inventory', 'progression']);
    expect(payloads(sent, 'inventory')).toEqual([{ coins: 250, equipped: [], bag: [], trade: { kind: 'reset', coins: 150 } }]);
  });

  it.each<[string, number, Partial<Record<TalentId, number>>]>([
    ['one coin short', 149, { strike: 2 }],
    ['with no point spent', 400, { strike: 1 }],
  ])('changes nothing and sends nothing %s', (_label, purse, held) => {
    const { coins, talents, sent } = reset(purse, held);
    expect({ coins, talents, sent }).toEqual({ coins: purse, talents: [{ talentId: 'strike', rank: held.strike }], sent: [] });
  });
});

describe('Momentum', () => {
  /** A Fighter beside the Ghost uses Lunge on it, then drives it off in three hits of 23; answers their Spirit and their last `cooldowns`. */
  const lungeAndDriveOff = (momentum: number) => {
    const world = arena();
    const recorded = recordingOutbox();
    const fighter = holding('fighter', { strike: 5, lunge: 1, ...(momentum > 0 ? { momentum } : {}) });
    const { entityId } = attachPlayer(world.space, BESIDE_GHOST, 'fighter', { character: fighter, inventory: wearing(CUDGEL), outbox: recorded.outbox });
    world.space.handleTarget(GHOST, entityId);
    world.space.handleUseAbility('lunge', entityId);
    strike(world, GHOST, 3, entityId);
    return { spirit: energyOf(world.space, entityId).spiritCurrent, cooldowns: payloads(recorded.sent, 'cooldowns').at(-1)!.cooldowns };
  };

  it('gives back 15 Spirit for a nightmare driven off', () => {
    expect(lungeAndDriveOff(1).spirit - lungeAndDriveOff(0).spirit).toBe(15);
  });

  it('readies Lunge at once from its second rank, telling the Fighter so', () => {
    expect(lungeAndDriveOff(1).cooldowns.map(({ abilityId }) => abilityId)).toEqual(['lunge']);
    expect(lungeAndDriveOff(2).cooldowns).toEqual([]);
  });
});

describe('True Aim', () => {
  /** A Fighter whose rolls all miss swings at the Ghost `swings` times; answers whether each landed, and the Balance they have left. */
  const swingsMissing = (trueAim: number, swings: number, balanceCurrent = 100) => {
    const world = arena();
    world.dice.hit = false;
    const recorded = recordingOutbox();
    const fighter = holding('fighter', trueAim > 0 ? { 'true-aim': trueAim } : {}, { balanceCurrent });
    const { entityId } = attachPlayer(world.space, BESIDE_GHOST, 'fighter', { character: fighter, inventory: wearing(CUDGEL), outbox: recorded.outbox });
    face(world.space, entityId, GHOST_AT);
    engage(world.space, GHOST, entityId);
    runSwings(world, swings);
    const blows = payloads(recorded.sent, 'blow').filter((blow) => blow.attackerId === entityId);
    return { hits: blows.map((blow) => blow.hit), balance: energyOf(world.space, entityId).balanceCurrent };
  };

  it('lands the swing after a miss, and rolls the one after that again', () => {
    expect(swingsMissing(0, 4).hits).toEqual([false, false, false, false]);
    expect(swingsMissing(1, 4).hits).toEqual([false, true, false, true]);
  });

  it('frees that swing of its Balance from the second rank, so it comes even with too little left for a swing', () => {
    // A landed cudgel swing costs 18 less the 9 it gives back.
    expect(swingsMissing(2, 2).balance - swingsMissing(1, 2).balance).toBe(9);
    expect(swingsMissing(1, 2, 18).hits).toEqual([false]);
    expect(swingsMissing(2, 2, 18).hits).toEqual([false, true]);
  });
});

describe('Drawn Breath', () => {
  it('gives back Spirit for each swing that lands, by its rank', () => {
    const spiritAfterSwings = (drawnBreath: number): number => {
      const world = arena();
      const healer = holding('healer', { touch: 1, ...(drawnBreath > 0 ? { 'drawn-breath': drawnBreath } : {}) });
      const { entityId } = attachPlayer(world.space, BESIDE_GHOST, 'healer', { character: healer, inventory: wearing(CUDGEL) });
      strike(world, GHOST, 2, entityId);
      return energyOf(world.space, entityId).spiritCurrent;
    };
    expect(spiritAfterSwings(2) - spiritAfterSwings(0)).toBe(4);
  });
});

describe('Giving Hands', () => {
  /** A hurt Healer mends `whom` once; answers their own health after. */
  const healerHealthAfterMending = (givingHands: number, whom: 'self' | 'patient'): number => {
    const world = arena({}, { ghost: false });
    const healer = holding('healer', { touch: 1, ...(givingHands > 0 ? { 'giving-hands': givingHands } : {}) }, { healthCurrent: 50 });
    const { entityId } = attachPlayer(world.space, { x: 5, z: 5 }, 'healer', { character: healer, inventory: wearing(MOONSTONE) });
    const patient = attachPlayer(world.space, { x: 5, z: 6 }, 'patient', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(world.space, whom === 'self' ? entityId : patient.entityId, entityId);
    world.steps(1);
    return energyOf(world.space, entityId).healthCurrent;
  };

  it('mends the Healer too by its rank with every touch that mends another dreamer', () => {
    expect([healerHealthAfterMending(0, 'patient'), healerHealthAfterMending(2, 'patient')]).toEqual([50, 54]);
  });

  it('adds nothing to a touch that mends the Healer themselves', () => {
    expect(healerHealthAfterMending(2, 'self')).toBe(healerHealthAfterMending(0, 'self'));
  });
});

describe('Gathered Dreams', () => {
  it('gives back Spirit as each Dream-Bolt lands, by its rank', () => {
    const spiritAfterBolt = (gatheredDreams: number): number => {
      const world = arena({}, { ground: 9 });
      const mystic = holding('mystic', { ward: 1, 'dream-bolt': 1, ...(gatheredDreams > 0 ? { 'gathered-dreams': gatheredDreams } : {}) });
      const { entityId } = attachPlayer(world.space, { x: 10, z: 15 }, 'mystic', { character: mystic, inventory: wearing(WAND) });
      world.space.handleTarget(GHOST, entityId);
      world.space.handleUseAbility('dream-bolt', entityId);
      world.steps(20);
      return energyOf(world.space, entityId).spiritCurrent;
    };
    expect(spiritAfterBolt(2) - spiritAfterBolt(0)).toBe(6);
  });
});

describe('Listening', () => {
  /** A Mystic the Ghost fights, whose every strike misses, stands still for 4 s, or steps aside after 1.5 s; answers the Spirit they gained. */
  const spiritGained = (listening: number, stepsAside: boolean): number => {
    const world = arena();
    world.dice.hit = false;
    const mystic = holding('mystic', { ward: 1, ...(listening > 0 ? { listening } : {}) });
    const { entityId } = attachPlayer(world.space, BESIDE_GHOST, 'mystic', { character: mystic, inventory: wearing(WAND) });
    world.steps(1);
    const before = energyOf(world.space, entityId).spiritCurrent;
    world.steps(30);
    if (stepsAside) {
      const at = characterOf(world.space, entityId).position;
      world.space.handleMove({ x: at.x + 0.1, z: at.z, facing: 0, gait: 'walk', placementRevision: 0 }, entityId);
    }
    world.steps(50);
    return energyOf(world.space, entityId).spiritCurrent - before;
  };

  it('brings Spirit back in a fight faster by its rank once the Mystic has stood still for 2 s, until they move', () => {
    // 4 s in a fight at 1 a second, then the last 2 s of them three times as fast.
    expect([spiritGained(0, false), spiritGained(2, false)]).toEqual([4, 8]);
    // A step aside after 1.5 s starts the count over, and 2.5 s after it hold it 0.5 s three times as fast.
    expect(spiritGained(2, true)).toBe(5);
  });
});
