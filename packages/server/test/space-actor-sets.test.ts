import { describe, expect, it } from 'vitest';
import { NO_SET_BONUSES, SPEC_GRANTS, abilityCost, setPieceItem } from '@somnio/core';
import type { AbilityId, Character, ItemInstance, SetTier, TalentId } from '@somnio/core';
import type { Role, Spec } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  STRIKER,
  WAND,
  arena,
  attackGhost,
  carrying,
  energy,
  energyOf,
  payloads,
  progression,
  runSwings,
  wounded,
} from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeMonsterSpawn } from './support/sectorFactory.ts';

const SHIELD = { id: '00000000-0000-7000-8000-000000000041', ...common('shield') };
const SWORD = { id: '00000000-0000-7000-8000-000000000042', ...common('sword') };
const DAGGER = { id: '00000000-0000-7000-8000-000000000043', ...common('dagger') };

/** Armor and jewelry bases whose own stats touch no swing, in the order `piecesOf` wears them. */
const BASES = ['cap', 'shoulders', 'tunic', 'trousers', 'boots', 'amulet'] as const;

/** `count` pieces of the line's set at the tier, under ids of their own, each worn from `requiredLevel`. */
function piecesOf(count: number, line: Role, tier: SetTier, requiredLevel = 1): ItemInstance[] {
  return BASES.slice(0, count).map((baseId, index) => ({
    id: `00000000-0000-7000-8000-0000000002${String(index).padStart(2, '0')}`,
    ...setPieceItem(baseId, tier, line, requiredLevel),
  }));
}

/**
 * A dreamer of the role at level 10, on the path when one is given, with the abilities given on their
 * bar after the path's own, holding `hands` and wearing `pieces`. A dreamer on another path wearing
 * the same pieces is the same dreamer but for the steps of the set they read.
 */
function wearer(
  role: Role,
  spec: Spec | undefined,
  pieces: ItemInstance[],
  hands: ItemInstance[],
  held: Partial<Record<TalentId, number>> = {},
  abilities: AbilityId[] = [],
) {
  const bar = [...(spec === undefined ? [] : SPEC_GRANTS[spec].abilities), ...abilities];
  const places = [0, 1, 2, 3, 4].map((place) => bar[place]);
  const grown = progression(role, held, { level: 10, ...(spec === undefined ? { bars: { own: places } } : { spec, bars: { [spec]: places } }) });
  return {
    character: { progression: grown } satisfies Partial<Character>,
    inventory: carrying({ worn: [...hands, ...pieces], ...(spec === undefined ? {} : { spec }) }),
  };
}

/** The seconds left of the effect the dreamer holds, or `undefined` for one they hold not. */
function secondsOf(space: SpaceActor, entityId: string, effectId: string): number | undefined {
  return space.handOver(entityId, false)!.transient.effects.find((held) => held.effectId === effectId)?.seconds;
}

/** The seconds left of the dreamer's cooldown of the ability. */
function cooldownOf(space: SpaceActor, entityId: string, abilityId: AbilityId): number | undefined {
  return space.handOver(entityId, false)!.transient.cooldowns.find((running) => running.abilityId === abilityId)?.seconds;
}

const healthOf = (space: SpaceActor, entityId: string) => energyOf(space, entityId).healthCurrent;

/** The Ghost's health now, out of its `most`, as a dreamer far off who targets it is shown it. */
async function ghostHealth(space: SpaceActor, most = 60): Promise<number> {
  const watcher = attachPlayer(space, { x: 1, z: 1 }, 'watcher');
  space.handleTarget(GHOST, watcher.entityId);
  space.handOver(watcher.entityId, false);
  return Math.round(payloads(await collectMessages(watcher.outbox), 'vitals').at(-1)!.health * most);
}
const spiritOf = (space: SpaceActor, entityId: string) => energyOf(space, entityId).spiritCurrent;

describe("The Dawn Watch, the Fighters' spring set, for a Fighter with no path", () => {
  it('lands their first swing at each nightmare without a roll, at two pieces', async () => {
    for (const [pieces, hits] of [
      [2, [true, false]],
      [1, [false, false]],
    ] as const) {
      const world = arena();
      world.dice.hit = false;
      const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', wearer('fighter', undefined, piecesOf(pieces, 'fighter', 1), [CUDGEL]));
      attackGhost(world.space, alice.entityId);
      runSwings(world, 2);
      const blows = payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId);
      expect(
        blows.map(({ hit }) => hit),
        `${pieces} pieces`,
      ).toEqual(hits);
    }
  });

  it('gives back 15 Spirit for each nightmare driven off, at four pieces, which a Shieldbearer in the same pieces is not given', () => {
    const spiritAfter = (spec: Spec | undefined) => {
      const world = arena();
      const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
        ...wearer('fighter', spec, piecesOf(4, 'fighter', 1), [CUDGEL], { strike: 5 }),
        character: { ...wearer('fighter', spec, [], [], { strike: 5 }).character, energy: energy({ spiritCurrent: 20 }) },
      });
      attackGhost(world.space, alice.entityId);
      runSwings(world, 3);
      return spiritOf(world.space, alice.entityId);
    };
    expect(spiritAfter(undefined) - spiritAfter('fighter-tank')).toBe(15);
  });

  it('hits twice as hard with every fifth swing that lands, at six pieces', async () => {
    // A Stony elite Ghost, with health enough for six swings, each landing 0.6 of its harm. A Shieldbearer in the same pieces reads other steps.
    const harmAfter = async (spec: Spec | undefined) => {
      const world = arena({}, { elite: 'stony' });
      const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', wearer('fighter', spec, piecesOf(6, 'fighter', 1), [CUDGEL]));
      attackGhost(world.space, alice.entityId);
      runSwings(world, 5);
      return 150 - (await ghostHealth(world.space, 150));
    };
    const five = await harmAfter('fighter-tank');
    // A frame tells the health to a hundredth of the most, 1.5 of the 150 the readings scale its share to.
    expect(Math.abs((await harmAfter(undefined)) - (five * 6) / 5)).toBeLessThanOrEqual(2);
  });
});

describe('The Dawn Watch for a Shieldbearer', () => {
  it('readies Shield Wall 10 s sooner at two pieces', () => {
    const { space } = arena({}, { ghost: false });
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', wearer('fighter', 'fighter-tank', piecesOf(2, 'fighter', 1), [CUDGEL, SHIELD]));
    space.handleUseAbility('shield-wall', tank.entityId);
    expect(cooldownOf(space, tank.entityId, 'shield-wall')).toBe(35);
  });

  it("gives no step for pieces worn above the dreamer's level", () => {
    const { space } = arena({}, { ghost: false });
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', wearer('fighter', 'fighter-tank', piecesOf(2, 'fighter', 1, 13), [CUDGEL, SHIELD]));
    space.handleUseAbility('shield-wall', tank.entityId);
    expect(cooldownOf(space, tank.entityId, 'shield-wall')).toBe(45);
  });

  it('gives everyone its Shield Wall covered 10 Spirit back as it ends, at four pieces', () => {
    const spiritAfter = (tier: SetTier) => {
      const world = arena({}, { ghost: false });
      const bob = attachPlayer(world.space, { x: 10, z: 12 }, 'bob', { character: { energy: energy({ spiritCurrent: 20 }) } });
      const tank = attachPlayer(world.space, { x: 10, z: 13 }, 'tank', wearer('fighter', 'fighter-tank', piecesOf(4, 'fighter', tier), [CUDGEL, SHIELD]));
      world.space.handleUseAbility('shield-wall', tank.entityId);
      world.steps(6 * 20 + 1);
      return spiritOf(world.space, bob.entityId);
    };
    expect(spiritAfter(1) - spiritAfter(3)).toBe(10);
  });

  it('turns every nightmare it hits while its own Shield Wall holds on them, at six pieces', () => {
    for (const [tier, challenged] of [
      [1, true],
      [3, false],
    ] as const) {
      const world = arena();
      const recorded = recordingOutbox();
      const tank = attachPlayer(world.space, BESIDE_GHOST, 'tank', {
        ...wearer('fighter', 'fighter-tank', piecesOf(6, 'fighter', tier), [CUDGEL, SHIELD]),
        outbox: recorded.outbox,
      });
      world.space.handleUseAbility('shield-wall', tank.entityId);
      attackGhost(world.space, tank.entityId);
      world.space.step(0);
      const ghostEffects = payloads(recorded.sent, 'effects').filter(({ entityId }) => entityId === GHOST);
      expect(
        ghostEffects.some(({ effects }) => effects.some(({ effectId }) => effectId === 'challenged')),
        `tier ${tier}`,
      ).toBe(challenged);
    }
  });
});

describe('The Dawn Watch for a Twinblade', () => {
  const blades = (count: number, tier: SetTier = 1) => wearer('fighter', 'fighter-blades', piecesOf(count, 'fighter', tier), [SWORD, DAGGER]);

  it('readies Flurry 6 s sooner at two pieces, and holds it 2 s longer at six', () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades(6));
    space.handleUseAbility('flurry', alice.entityId);
    const carried = space.handOver(alice.entityId, false)!.transient;
    expect(carried.cooldowns.find(({ abilityId }) => abilityId === 'flurry')!.seconds).toBe(24);
    expect(carried.effects.find(({ effectId }) => effectId === 'flurrying')!.seconds).toBe(8);
  });

  it('lands the first swing of each hand in a Flurry without a roll, at four pieces', async () => {
    const world = arena();
    world.dice.hit = false;
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', blades(4));
    world.space.handleUseAbility('flurry', alice.entityId);
    attackGhost(world.space, alice.entityId);
    for (let step = 0; step < 40; step += 1) {
      world.clock.ms += 50;
      world.space.step(0.05);
    }
    const blows = payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId);
    expect(blows.filter(({ hit }) => hit).map(({ hand }) => hand ?? 'mainHand')).toEqual(['mainHand', 'offHand']);
    expect(blows.length).toBeGreaterThan(2);
  });

  it('readies Flurry 3 s sooner with each Lunge in the Crypt Warden, at six pieces', () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, { x: 10, z: 13 }, 'alice', {
      ...wearer('fighter', 'fighter-blades', piecesOf(6, 'fighter', 3), [SWORD, DAGGER], { strike: 2, lunge: 1 }, ['lunge']),
    });
    space.handleUseAbility('flurry', alice.entityId);
    clock.ms += 1000;
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('lunge', alice.entityId);
    expect(cooldownOf(space, alice.entityId, 'flurry')).toBe(30 - 1 - 3);
  });
});

describe("The First Garden, the Healers' spring set, for a Healer with no path", () => {
  /** A Healer with no path in the pieces, or a Moonblade in them for the same Healer reading other steps, mending bob at `health` for `touches` touches. */
  function mending(spec: Spec | undefined, count: number, health: number, touches: number) {
    const world = arena({}, { ghost: false });
    const bob = attachPlayer(world.space, { x: 10, z: 12 }, 'bob', { character: wounded(health) });
    const healer = attachPlayer(world.space, { x: 10, z: 13 }, 'healer', {
      ...wearer('healer', spec, piecesOf(count, 'healer', 1), spec === 'healer-warden' ? [SWORD, MOONSTONE] : [MOONSTONE]),
    });
    world.space.handleTarget(bob.entityId, healer.entityId);
    world.space.handleEngage(true, healer.entityId);
    for (let touch = 0; touch < touches; touch += 1) {
      world.space.step(0);
      world.clock.ms += 1000;
    }
    return { ...world, bob, healer };
  }

  it('mends for no Spirit at every third touch, at two pieces', () => {
    const spent = (spec: Spec | undefined) => {
      const { space, healer } = mending(spec, 2, 10, 3);
      return 100 - spiritOf(space, healer.entityId);
    };
    expect(spent('healer-warden') - spent(undefined)).toBe(8);
  });

  it('mends twice as much with the first touch on a dreamer below half Health, at four pieces', () => {
    const mended = (spec: Spec | undefined) => {
      const { space, bob } = mending(spec, 4, 30, 1);
      return healthOf(space, bob.entityId) - 30;
    };
    expect(mended(undefined)).toBe(2 * mended('healer-warden'));
  });

  it('goes on mending 2 Health a second for 3 s after each touch, at six pieces', () => {
    // A second has passed since the touch.
    const { space, bob } = mending(undefined, 6, 80, 1);
    expect(secondsOf(space, bob.entityId, 'renewing')).toBe(3 - 1);
    const control = mending('healer-warden', 6, 80, 1);
    expect(secondsOf(control.space, control.bob.entityId, 'renewing')).toBeUndefined();
  });
});

describe('The First Garden and the Votive Flame for a Moonmender', () => {
  const mender = (count: number, tier: SetTier, abilities: AbilityId[] = []) =>
    wearer('healer', 'healer-mender', piecesOf(count, 'healer', tier), [MOONSTONE], { renewal: 1, 'deep-mend': 1 }, abilities);

  it('holds Renewal 4 s longer and shortens Deep Mend by a third, at two and four pieces', () => {
    const { space, clock } = arena({}, { ghost: false });
    const recorded = recordingOutbox();
    const healer = attachPlayer(space, { x: 10, z: 13 }, 'healer', { ...mender(4, 1, ['renewal', 'deep-mend']), outbox: recorded.outbox });
    space.handleUseAbility('renewal', healer.entityId);
    clock.ms += 1000;
    space.handleUseAbility('deep-mend', healer.entityId);
    expect(payloads(recorded.sent, 'ability').find(({ phase }) => phase === 'start')!.seconds).toBeCloseTo(1);
    expect(secondsOf(space, healer.entityId, 'renewing')).toBe(14 - 1);
  });

  it('gives back 3 Spirit for each dreamer Shared Light finds below half Health, at six pieces', () => {
    const spiritAfter = (tier: SetTier) => {
      const { space } = arena({}, { ghost: false });
      const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender(6, tier));
      const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(30) });
      attachPlayer(space, { x: 12, z: 10 }, 'carol', { character: wounded(40) });
      attachPlayer(space, { x: 8, z: 10 }, 'dave', { character: wounded(80) });
      space.handleTarget(bob.entityId, healer.entityId);
      space.handleUseAbility('shared-light', healer.entityId);
      return spiritOf(space, healer.entityId);
    };
    expect(spiritAfter(1) - spiritAfter(3)).toBe(2 * 3);
  });

  it('readies Shared Light 3 s sooner and starts a Renewal on its target, in the Votive Flame at four and six pieces', () => {
    const { space } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender(6, 3));
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(30) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    expect(secondsOf(space, bob.entityId, 'renewing')).toBe(10);
    expect(cooldownOf(space, healer.entityId, 'shared-light')).toBe(7);
  });
});

describe('The First Garden and the Votive Flame for a Moonblade', () => {
  const blade = (count: number, tier: SetTier) =>
    wearer('healer', 'healer-warden', piecesOf(count, 'healer', tier), [SWORD, MOONSTONE], { renewal: 1 }, ['renewal']);

  it('lands Moonstrike without a roll and starts a Renewal of 3 s on the dreamer it mends, at two and four pieces', async () => {
    const world = arena();
    world.dice.hit = false;
    const bob = attachPlayer(world.space, { x: 10, z: 12 }, 'bob', { character: wounded(50) });
    const healer = attachPlayer(world.space, BESIDE_GHOST, 'healer', blade(4, 1));
    world.space.handleTarget(GHOST, healer.entityId);
    world.space.handleUseAbility('moonstrike', healer.entityId);
    const blows = payloads(await collectMessages(healer.outbox), 'blow').filter(({ attackerId }) => attackerId === healer.entityId);
    expect(blows.map(({ hit }) => hit)).toEqual([true]);
    expect(secondsOf(world.space, bob.entityId, 'renewing')).toBe(3);
  });

  it('mends by half of each swing that lands with Moonlit Edge, at six pieces', () => {
    const mended = (tier: SetTier) => {
      const world = arena();
      const bob = attachPlayer(world.space, { x: 10, z: 12 }, 'bob', { character: wounded(20) });
      const healer = attachPlayer(world.space, BESIDE_GHOST, 'healer', blade(6, tier));
      attackGhost(world.space, healer.entityId);
      world.space.step(0);
      return healthOf(world.space, bob.entityId) - 20;
    };
    // The sword's 12: 6 by half, 4.8 by 40%.
    expect([mended(1), mended(3)]).toEqual([6, 5]);
  });

  it('gives back all the Balance a swing that lands cost, in the Votive Flame at two pieces', () => {
    const balanceAfter = (tier: SetTier) => {
      const world = arena();
      const healer = attachPlayer(world.space, BESIDE_GHOST, 'healer', blade(2, tier));
      attackGhost(world.space, healer.entityId);
      world.space.step(0);
      return energyOf(world.space, healer.entityId).balanceCurrent;
    };
    expect(balanceAfter(3) - balanceAfter(1)).toBe(13);
  });

  it('lands each swing 3 harder while a Renewal is on them, in the Votive Flame at four pieces', async () => {
    const world = arena();
    const healer = attachPlayer(world.space, BESIDE_GHOST, 'healer', blade(4, 3));
    world.space.handleTarget(healer.entityId, healer.entityId);
    world.space.handleUseAbility('renewal', healer.entityId);
    attackGhost(world.space, healer.entityId);
    world.space.step(0);
    expect(60 - (await ghostHealth(world.space))).toBe(12 + 3);
  });

  it('mends every other dreamer within 5 m for half as much with Moonstrike, in the Votive Flame at six pieces', () => {
    const world = arena();
    const bob = attachPlayer(world.space, { x: 10, z: 12 }, 'bob', { character: wounded(40) });
    const carol = attachPlayer(world.space, { x: 12, z: 11 }, 'carol', { character: wounded(60) });
    const dave = attachPlayer(world.space, { x: 17, z: 11 }, 'dave', { character: wounded(60) });
    const healer = attachPlayer(world.space, BESIDE_GHOST, 'healer', blade(6, 3));
    world.space.handleTarget(GHOST, healer.entityId);
    world.space.handleUseAbility('moonstrike', healer.entityId);
    // 2.3 times the sword's 11, rounded to 25, mends bob, the most hurt, and half of it carol; dave stands too far off.
    expect([bob, carol, dave].map(({ entityId }) => healthOf(world.space, entityId))).toEqual([40 + 25, 60 + 13, 60]);
  });
});

describe("The Green Oracle and the Marsh Witch, the Mystics' sets", () => {
  it('gives a Mystic with no path 8 Spirit back as their Ward breaks, at four pieces', () => {
    const spiritAfter = (spec: Spec | undefined) => {
      const world = arena();
      const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
        ...wearer('mystic', spec, piecesOf(4, 'mystic', 1), [WAND], { ward: 1 }, ['ward']),
        character: { ...wearer('mystic', spec, [], [], { ward: 1 }, ['ward']).character, energy: energy({ spiritCurrent: 60 }) },
      });
      world.space.handleUseAbility('ward', alice.entityId);
      world.steps(10 * 20);
      return spiritOf(world.space, alice.entityId);
    };
    expect(spiritAfter(undefined) - spiritAfter('mystic-summoner')).toBe(8);
  });

  it('frees their first Dream-Bolt at each nightmare of Spirit, at six pieces', () => {
    const { space, clock } = arena();
    const alice = attachPlayer(
      space,
      { x: 10, z: 15 },
      'alice',
      wearer('mystic', undefined, piecesOf(6, 'mystic', 1), [WAND], { 'dream-bolt': 1 }, ['dream-bolt']),
    );
    space.handleTarget(GHOST, alice.entityId);
    const before = spiritOf(space, alice.entityId);
    space.handleUseAbility('dream-bolt', alice.entityId);
    expect(spiritOf(space, alice.entityId)).toBe(before);
    clock.ms += 3000;
    space.handleUseAbility('dream-bolt', alice.entityId);
    expect(spiritOf(space, alice.entityId)).toBe(before - 12);
  });

  it("holds a Nightweaver's Creeping Dark 3 s longer and frees a second while the first holds, at two and six pieces", () => {
    const world = arena();
    const alice = attachPlayer(world.space, { x: 10, z: 15 }, 'alice', wearer('mystic', 'mystic-shadow', piecesOf(6, 'mystic', 1), [WAND]));
    world.space.handleTarget(GHOST, alice.entityId);
    const before = spiritOf(world.space, alice.entityId);
    world.space.handleUseAbility('creeping-dark', alice.entityId);
    expect(spiritOf(world.space, alice.entityId)).toBe(before - 14);
    world.clock.ms += 6000;
    world.space.handleUseAbility('creeping-dark', alice.entityId);
    expect(spiritOf(world.space, alice.entityId)).toBe(before - 14);
    const control = arena();
    const bob = attachPlayer(control.space, { x: 10, z: 15 }, 'bob', wearer('mystic', 'mystic-shadow', piecesOf(2, 'mystic', 1), [WAND]));
    control.space.handleTarget(GHOST, bob.entityId);
    control.space.handleUseAbility('creeping-dark', bob.entityId);
    control.steps(1);
    const recorded = recordingOutbox();
    const watcher = attachPlayer(control.space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    control.space.handleTarget(GHOST, watcher.entityId);
    expect(payloads(recorded.sent, 'effects').find(({ entityId }) => entityId === GHOST)!.effects[0]!.seconds).toBeCloseTo(15 - 0.05, 1);
  });

  it("gives a Nightweaver back a Creeping Dark's Spirit as a nightmare under it is driven off, in the Marsh Witch at six pieces", () => {
    for (const [tier, back] of [
      [3, abilityCost('creeping-dark', NO_SET_BONUSES)],
      [1, 0],
    ] as const) {
      const world = arena();
      const alice = attachPlayer(world.space, { x: 10, z: 15 }, 'alice', wearer('mystic', 'mystic-shadow', piecesOf(6, 'mystic', tier), [WAND]));
      const bob = attachPlayer(world.space, BESIDE_GHOST, 'bob', { character: STRIKER, inventory: carrying({ worn: [CUDGEL] }) });
      world.space.handleTarget(GHOST, alice.entityId);
      world.space.handleUseAbility('creeping-dark', alice.entityId);
      const before = spiritOf(world.space, alice.entityId);
      attackGhost(world.space, bob.entityId);
      runSwings(world, 3);
      expect(spiritOf(world.space, alice.entityId) - before, `tier ${tier}`).toBe(back);
    }
  });
});

describe('The Crypt Warden for a Shieldbearer', () => {
  it('readies Shield Wall 1 s sooner for each blow it softens, at four pieces', async () => {
    const cooldownAfter = async (count: number) => {
      const world = arena();
      const tank = attachPlayer(world.space, BESIDE_GHOST, 'tank', wearer('fighter', 'fighter-tank', piecesOf(count, 'fighter', 3), [CUDGEL, SHIELD]));
      world.space.handleUseAbility('shield-wall', tank.entityId);
      world.steps(5 * 20);
      const softened = payloads(await collectMessages(tank.outbox), 'blow').filter(({ targetId, hit }) => targetId === tank.entityId && hit).length;
      return { seconds: cooldownOf(world.space, tank.entityId, 'shield-wall')!, softened };
    };
    const plain = await cooldownAfter(2);
    const soft = await cooldownAfter(4);
    expect(soft.softened).toBeGreaterThan(0);
    expect(plain.seconds - soft.seconds).toBeCloseTo(soft.softened, 5);
  });

  it('raises Shield Wall for 2 s with a Challenge, at six pieces', () => {
    for (const [tier, walled] of [
      [3, 2],
      [1, undefined],
    ] as const) {
      const { space } = arena();
      const tank = attachPlayer(
        space,
        BESIDE_GHOST,
        'tank',
        wearer('fighter', 'fighter-tank', piecesOf(6, 'fighter', tier), [CUDGEL, SHIELD], { challenge: 1 }, ['challenge']),
      );
      space.handleUseAbility('challenge', tank.entityId);
      expect(secondsOf(space, tank.entityId, 'shield-walled'), `tier ${tier}`).toBe(walled);
    }
  });
});

describe('The Green Oracle and the Marsh Witch for a Shadecaller', () => {
  const caller = (count: number, tier: SetTier, held: Partial<Record<TalentId, number>> = {}) =>
    wearer('mystic', 'mystic-summoner', piecesOf(count, 'mystic', tier), [WAND], { weaken: 1, ...held }, ['weaken']);

  it('can call the Shade again 10 s sooner after it falls, at two pieces', () => {
    const world = arena();
    const recorded = recordingOutbox();
    const owner = attachPlayer(world.space, BESIDE_GHOST, 'owner', {
      ...caller(2, 1, { 'in-your-place': 1 }),
      character: { ...caller(2, 1, { 'in-your-place': 1 }).character, energy: energy({ healthCurrent: 1 }) },
      outbox: recorded.outbox,
    });
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.steps(1);
    const callAgain = payloads(recorded.sent, 'cooldowns').flatMap(({ cooldowns }) => cooldowns.filter(({ abilityId }) => abilityId === 'call-shade'));
    expect(callAgain[0]!.seconds).toBe(20);
  });

  it('meets each fight behind a Ward of 10 at four pieces, and strikes first at each nightmare twice as hard at six, or each strike a fifth harder in the Marsh Witch', async () => {
    // A level-10 Shade strikes for 90 grown by `darkHarm`, 171. A Skeleton Warrior outlasts its first two strikes, and its health is told to the hundredth of its 720, so each reads within 7.2.
    for (const [tier, firstTwo, warded] of [
      [1, [342, 171], true],
      [3, [205, 205], false],
    ] as const) {
      const world = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-warrior' }] });
      const recorded = recordingOutbox();
      const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', { ...caller(6, tier), outbox: recorded.outbox });
      world.space.handleUseAbility('call-shade', owner.entityId);
      world.clock.ms += 1000;
      world.space.handleTarget(GHOST, owner.entityId);
      world.space.handleUseAbility('weaken', owner.entityId);
      const shade = `summon:${owner.entityId}`;
      const healths = [720];
      for (let step = 0; step < 400 && healths.length < 3; step += 1) {
        const struck = payloads(recorded.sent, 'blow').filter(({ attackerId, hit }) => attackerId === shade && hit).length;
        world.steps(1);
        if (payloads(recorded.sent, 'blow').filter(({ attackerId, hit }) => attackerId === shade && hit).length > struck)
          healths.push(await ghostHealth(world.space, 720));
      }
      const read = [healths[0]! - healths[1]!, healths[1]! - healths[2]!];
      expect(
        read.map((harm, index) => Math.abs(harm - firstTwo[index]!) <= 7.2),
        `tier ${tier}: ${read.join(', ')}`,
      ).toEqual([true, true]);
      const shadeEffects = payloads(recorded.sent, 'effects').filter(({ entityId }) => entityId === shade);
      expect(
        shadeEffects.some(({ effects }) => effects.some(({ effectId }) => effectId === 'warded')),
        `tier ${tier}`,
      ).toBe(warded);
    }
  });
});
