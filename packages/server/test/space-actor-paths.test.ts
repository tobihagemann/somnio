import { describe, expect, it } from 'vitest';
import { NO_QUESTS, PATHS, SPEC_GRANTS, companionShare, distance, headingFromVector, monsterKind, nightmareExperience, pointAhead } from '@somnio/core';
import type { AbilityId, ActiveQuest, Character, MonsterKindId, Point, Sector, TalentId } from '@somnio/core';
import type { Role, SomnioMessage, Spec } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  FULL_VIGIL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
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
  payloads,
  progression,
  secondsOf,
  runSwings,
  strikeAndLeave,
  walkTo,
  wearing,
  wounded,
} from './support/combat.ts';
import { collectMessages, entityMoves, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeMonsterSpawn, makeNPC } from './support/sectorFactory.ts';

/** A Ghost's strike interval, in steps of 50 ms. */
const STRIKE_STEPS = monsterKind('ghost').strikeSeconds * 20;
const SHIELD = { id: '00000000-0000-7000-8000-000000000031', ...common('shield') };
const SWORD = { id: '00000000-0000-7000-8000-000000000032', ...common('sword') };
const DAGGER = { id: '00000000-0000-7000-8000-000000000033', ...common('dagger') };
/** The pause between the cudgel's swings. */
const CUDGEL_SECONDS = 1;
/** The pause between the sword's swings. */
const SWORD_SECONDS = 1.1;

/**
 * A dreamer of the role on the path, at the level, holding the talents given, with the ability the
 * path gives and `abilities` on their bar.
 */
function onPath(role: Role, spec: Spec, held: Partial<Record<TalentId, number>> = {}, abilities: AbilityId[] = [], level = 10): Partial<Character> {
  const bar = [...SPEC_GRANTS[spec].abilities, ...abilities];
  return {
    progression: progression(role, held, { level, spec, bars: { [spec]: [0, 1, 2, 3, 4].map((place) => bar[place]) } }),
  };
}

const healthOf = (space: SpaceActor, entityId: string) => energyOf(space, entityId).healthCurrent;

const SECOND_GHOST = 'monster:2';

/** The arena with a second Ghost, `SECOND_GHOST`, standing at `at` beside the one at `GHOST_AT`, or two nightmares of another kind. */
function twoGhosts(at: Point, kind: MonsterKindId = 'ghost') {
  const world = arena({
    monsterSpawns: [
      { ...makeMonsterSpawn(GHOST_AT), kind },
      { ...makeMonsterSpawn(at), id: 'spawn-2', kind },
    ],
  });
  world.clock.ms += 60_000;
  world.space.step(0);
  return world;
}

/** A Ghost's health now, out of its 60, as a dreamer far off who targets it is shown it: the one at `GHOST_AT` unless `ghostId` names another. */
async function ghostHealth(space: SpaceActor, ghostId = GHOST): Promise<number> {
  return Math.round((await toldShare(space, ghostId)) * monsterKind('ghost').health);
}

/** The share of its health a nightmare has now, to the hundredth, as a dreamer far off who targets it is shown it. */
async function toldShare(space: SpaceActor, nightmareId = GHOST): Promise<number> {
  const watcher = attachPlayer(space, { x: 1, z: 1 }, 'watcher');
  space.handleTarget(nightmareId, watcher.entityId);
  space.handOver(watcher.entityId, false);
  return payloads(await collectMessages(watcher.outbox), 'vitals').at(-1)!.health;
}

/** The arena with a nightmare of the kind, sturdier than a Ghost, where the Ghost would stand. */
function arenaOf(kind: MonsterKindId) {
  return arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind }] });
}

describe('the Shieldbearer', () => {
  it('takes 15% less harm while holding a shield (Stand Fast), and the whole of it without', () => {
    const { space, steps } = arena();
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', { character: onPath('fighter', 'fighter-tank'), inventory: wearing(CUDGEL, SHIELD) });
    steps(1);
    expect(healthOf(space, tank.entityId)).toBe(100 - 8);
    const bare = arena();
    const other = attachPlayer(bare.space, BESIDE_GHOST, 'tank', { character: onPath('fighter', 'fighter-tank'), inventory: wearing(CUDGEL) });
    bare.steps(1);
    expect(healthOf(bare.space, other.entityId)).toBe(100 - 9);
  });

  it('raises Shield Wall over every dreamer within 4 m, who then take 30% less harm, and Broad Wall reaches further', () => {
    for (const [broad, covered] of [
      [0, ['tank', 'bob']],
      [1, ['tank', 'bob', 'carol']],
    ] as const) {
      const { space, steps } = arena();
      const bob = attachPlayer(space, BESIDE_GHOST, 'bob');
      const tank = attachPlayer(space, { x: 10, z: 13.5 }, 'tank', {
        character: onPath('fighter', 'fighter-tank', { 'broad-wall': broad }),
        inventory: wearing(CUDGEL, SHIELD),
      });
      const carol = attachPlayer(space, { x: 15, z: 13.5 }, 'carol');
      const recorded = recordingOutbox();
      const watcher = attachPlayer(space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
      space.handleUseAbility('shield-wall', tank.entityId);
      steps(1);
      const walled = payloads(recorded.sent, 'effects')
        .filter(({ effects }) => effects.some(({ effectId }) => effectId === 'shield-walled'))
        .map(({ entityId }) => ({ [bob.entityId]: 'bob', [tank.entityId]: 'tank', [carol.entityId]: 'carol' })[entityId]);
      expect(walled.sort()).toEqual([...covered].sort());
      expect(healthOf(space, bob.entityId)).toBe(100 - 6);
      space.handOver(watcher.entityId, false);
    }
  });

  it('refuses Shield Wall without a shield', () => {
    const { space } = arena({}, { ghost: false });
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', { character: onPath('fighter', 'fighter-tank'), inventory: wearing(CUDGEL) });
    space.handleUseAbility('shield-wall', tank.entityId);
    expect(energyOf(space, tank.entityId).spiritCurrent).toBe(100);
  });

  it('takes a share of the harm done to a dreamer within 3 m in their place (Stand Between)', () => {
    const { space, steps } = arena();
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob');
    const tank = attachPlayer(space, { x: 10, z: 13.2 }, 'tank', {
      character: onPath('fighter', 'fighter-tank', { 'stand-between': 2 }),
      inventory: wearing(CUDGEL),
    });
    steps(1);
    // Two fifths of the Ghost's 9 is 3.6, which lands as 4, and the rest, 5.4, as 5.
    expect(healthOf(space, tank.entityId)).toBe(100 - 4);
    expect(healthOf(space, bob.entityId)).toBe(100 - 5);
  });

  it('is left 1 Health by a blow that would fell them, under a Shield Wall, once every 2 minutes (Last Stand)', async () => {
    const { space, steps } = arena();
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', {
      character: { ...onPath('fighter', 'fighter-tank', { 'last-stand': 1 }), energy: energy({ healthCurrent: 5 }) },
      inventory: wearing(CUDGEL),
    });
    steps(1);
    expect(healthOf(space, tank.entityId)).toBe(1);
    const messages = await collectMessages(tank.outbox);
    expect(payloads(messages, 'ability')).toContainEqual({ entityId: tank.entityId, abilityId: 'shield-wall' });
    steps(STRIKE_STEPS);
    expect(characterOf(space, tank.entityId).energy.healthCurrent).toBe(0);
  });

  it("frees the swing after a nightmare's miss of its Balance, and only that one (Riposte)", () => {
    const world = arena();
    const { space, dice } = world;
    const tank = attachPlayer(space, BESIDE_GHOST, 'tank', { character: onPath('fighter', 'fighter-tank', { riposte: 2 }), inventory: wearing(CUDGEL) });
    dice.hit = false;
    space.step(0);
    dice.hit = true;
    attackGhost(space, tank.entityId);
    space.step(0);
    expect(energyOf(space, tank.entityId).balanceCurrent).toBe(100);
    world.clock.ms += CUDGEL_SECONDS * 1000;
    space.step(0);
    expect(energyOf(space, tank.entityId).balanceCurrent).toBeLessThan(100);
  });

  it('reaches 3 m further with Challenge (Carrying Voice)', async () => {
    for (const [voice, challenged] of [
      [0, false],
      [1, true],
    ] as const) {
      const { space } = arena();
      const tank = attachPlayer(space, { x: 10, z: 17 }, 'tank', {
        character: onPath('fighter', 'fighter-tank', { guard: 1, brace: 1, challenge: 1, 'carrying-voice': voice }, ['challenge']),
        inventory: wearing(CUDGEL),
      });
      space.handleTarget(GHOST, tank.entityId);
      space.handleUseAbility('challenge', tank.entityId);
      const onGhost = payloads(await collectMessages(tank.outbox), 'effects').filter(({ entityId }) => entityId === GHOST);
      expect(
        onGhost.some(({ effects }) => effects.some(({ effectId }) => effectId === 'challenged')),
        `rank ${voice}`,
      ).toBe(challenged);
    }
  });

  it('gets 4 Spirit back from each blow taken while braced (Dig In)', () => {
    for (const [dig, spirit] of [
      [0, 100 - 15],
      [1, 100 - 15 + 4],
    ] as const) {
      const { space, steps } = arena();
      const tank = attachPlayer(space, BESIDE_GHOST, 'tank', {
        character: onPath('fighter', 'fighter-tank', { guard: 1, brace: 1, 'dig-in': dig }, ['brace']),
        inventory: wearing(CUDGEL),
      });
      space.handleUseAbility('brace', tank.entityId);
      steps(1);
      expect(energyOf(space, tank.entityId).spiritCurrent, `rank ${dig}`).toBe(spirit);
    }
  });

  it('gives everyone Shield Wall covers 20 Balance (Rousing Wall)', () => {
    const { space } = arena({}, { ghost: false });
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: { energy: energy({ balanceCurrent: 50 }) } });
    const tank = attachPlayer(space, { x: 10, z: 12 }, 'tank', {
      character: onPath('fighter', 'fighter-tank', { 'rousing-wall': 1 }),
      inventory: wearing(CUDGEL, SHIELD),
    });
    space.handleUseAbility('shield-wall', tank.entityId);
    expect(energyOf(space, bob.entityId).balanceCurrent).toBe(70);
  });
});

describe('the Twinblade', () => {
  const blades = (held: Partial<Record<TalentId, number>> = {}, abilities: AbilityId[] = []) => ({
    character: onPath('fighter', 'fighter-blades', held, abilities),
    inventory: carrying({ worn: [SWORD, DAGGER], spec: 'fighter-blades' }),
  });

  it("swings the off hand's weapon midway between the main hand's swings, for 35% of its damage, at its own Balance (Second Blade)", async () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades());
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(await ghostHealth(space)).toBe(60 - 12);
    clock.ms += 549;
    space.step(0);
    clock.ms += 1;
    space.step(0);
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'blow').filter(({ attackerId }) => attackerId === alice.entityId)).toEqual([
      { attackerId: alice.entityId, targetId: GHOST, hit: true, amount: 12 },
      { attackerId: alice.entityId, targetId: GHOST, hit: true, hand: 'offHand', amount: 3 },
    ]);
    // The dagger's 7.5 a second, 35% of it over the sword's 1.1 s.
    expect(await ghostHealth(space)).toBe(60 - 12 - 3);
    // The sword's 26 and the dagger's 8 over its 0.8 s taken over the sword's 1.1 s, 11, each half given back as it landed, and the 5 the Ghost's first strike took.
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100 - 13 - 5 - 5);
  });

  it("frees the off hand's swing after a main-hand miss by True Aim's second rank, so it comes with no Balance left", async () => {
    const offHandBlows = async (trueAim: number) => {
      const { space, clock, dice } = arena();
      dice.hit = false;
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', {
        ...blades({ 'true-aim': trueAim }),
        character: { ...onPath('fighter', 'fighter-blades', { 'true-aim': trueAim }), energy: energy({ balanceCurrent: 26 }) },
      });
      attackGhost(space, alice.entityId);
      space.step(0);
      clock.ms += 550;
      space.step(0);
      const blows = payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId);
      return blows.map(({ hit, hand }) => ({ hit, hand }));
    };
    // The sword's 26 spends every point of Balance on a miss, so the off hand has none left to swing with.
    expect(await offHandBlows(1)).toEqual([{ hit: false, hand: undefined }]);
    expect(await offHandBlows(2)).toEqual([
      { hit: false, hand: undefined },
      { hit: true, hand: 'offHand' },
    ]);
  });

  it("swings no off hand with a weapon there above the Twinblade's level", async () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', {
      character: onPath('fighter', 'fighter-blades'),
      inventory: carrying({ worn: [SWORD, { ...DAGGER, requiredLevel: 13 }], spec: 'fighter-blades' }),
    });
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 550;
    space.step(0);
    const blows = payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId);
    expect(blows.map(({ hand }) => hand)).toEqual([undefined]);
  });

  it('swings no off hand on any other path, whatever it holds', async () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', {
      character: onPath('fighter', 'fighter-tank'),
      inventory: carrying({ worn: [SWORD, DAGGER], spec: 'fighter-blades' }),
    });
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 600;
    space.step(0);
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'blow').filter(({ attackerId }) => attackerId === alice.entityId)).toHaveLength(1);
  });

  it('swings both hands a ninth faster in a Flurry', () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades());
    space.handleUseAbility('flurry', alice.entityId);
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 990;
    space.step(0);
    const swings = space.handOver(alice.entityId, false)!.transient.swingSeconds;
    // Nine tenths of the sword's 1.1 s.
    expect(swings).toBeCloseTo(0.99);
  });

  it('makes the first strike at them after a Lunge miss, and starts a Flurry as it arrives (Sidestep, Running Start)', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, { x: 10, z: 13 }, 'alice', blades({ strike: 2, lunge: 1, sidestep: 1, 'running-start': 1 }, ['lunge']));
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('lunge', alice.entityId);
    space.handleMove({ x: 10, z: 10.7, facing: 180, gait: 'run', placementRevision: 0 }, alice.entityId);
    steps(1);
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'blow').filter(({ attackerId }) => attackerId === GHOST)).toEqual([
      { attackerId: GHOST, targetId: alice.entityId, hit: false, avoided: 'parry' },
    ]);
    expect(payloads(messages, 'effects').at(-1)).toMatchObject({ entityId: alice.entityId, effects: [{ effectId: 'flurrying' }] });
  });

  it('strikes with the off hand too, after the main hand, with Cleave (Whirling Cleave)', async () => {
    const { space } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades({ cleave: 1, 'whirling-cleave': 1 }, ['cleave']));
    face(space, alice.entityId, GHOST_AT);
    space.handleUseAbility('cleave', alice.entityId);
    expect(payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId)).toEqual([
      { attackerId: alice.entityId, targetId: GHOST, hit: true, amount: 26 },
      { attackerId: alice.entityId, targetId: GHOST, hit: true, hand: 'offHand', amount: 6 },
    ]);
    // 2.4 times the sword's 10.9 a second and the dagger's off-hand 2.6.
    expect(await ghostHealth(space)).toBe(60 - 26 - 6);
  });

  it('lands each hit in a row on one nightmare 1 harder, and starts over on another (Single-Minded)', async () => {
    for (const [minded, struck] of [
      [0, [60 - 12 - 12, 60 - 12]],
      [1, [60 - 12 - 13, 60 - 12]],
    ] as const) {
      const world = twoGhosts({ x: 11, z: 10 });
      const alice = attachPlayer(world.space, { x: 10.5, z: 10.6 }, 'alice', {
        character: onPath('fighter', 'fighter-blades', { 'single-minded': minded }),
        inventory: carrying({ worn: [SWORD], spec: 'fighter-blades' }),
      });
      attackGhost(world.space, alice.entityId);
      runSwings(world, 2, SWORD_SECONDS);
      face(world.space, alice.entityId, { x: 11, z: 10 });
      engage(world.space, SECOND_GHOST, alice.entityId);
      runSwings(world, 1, SWORD_SECONDS);
      expect([await ghostHealth(world.space), await ghostHealth(world.space, SECOND_GHOST)], `rank ${minded}`).toEqual(struck);
    }
  });

  it('starts Single-Minded over on a miss', async () => {
    const world = arena();
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      character: onPath('fighter', 'fighter-blades', { 'single-minded': 1 }),
      inventory: carrying({ worn: [SWORD], spec: 'fighter-blades' }),
    });
    attackGhost(world.space, alice.entityId);
    runSwings(world, 1, SWORD_SECONDS);
    world.dice.hit = false;
    runSwings(world, 1, SWORD_SECONDS);
    world.dice.hit = true;
    runSwings(world, 1, SWORD_SECONDS);
    expect(await ghostHealth(world.space)).toBe(60 - 12 - 12);
  });

  it('holds a Flurry 2 s longer for a nightmare driven off in it (Unbroken)', () => {
    for (const [unbroken, seconds] of [
      [0, 6 - 1.5],
      [1, 6 - 1.5 + 2],
    ] as const) {
      const { space, steps } = arena();
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades({ unbroken }));
      const striker = attachPlayer(space, { x: 10, z: 9.3 }, 'striker', { character: STRIKER, inventory: wearing(CUDGEL) });
      space.handleUseAbility('flurry', alice.entityId);
      attackGhost(space, alice.entityId);
      attackGhost(space, striker.entityId);
      steps(30);
      expect(secondsOf(space, alice.entityId, 'flurrying'), `rank ${unbroken}`).toBeCloseTo(seconds);
    }
  });

  it('swings for no Balance in a Flurry (Borrowed Time)', () => {
    for (const [borrowed, balance] of [
      [0, 100 - 13 - 5],
      [1, 100 - 5],
    ] as const) {
      const { space } = arena();
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades({ 'borrowed-time': borrowed }));
      space.handleUseAbility('flurry', alice.entityId);
      attackGhost(space, alice.entityId);
      space.step(0);
      expect(energyOf(space, alice.entityId).balanceCurrent, `rank ${borrowed}`).toBe(balance);
    }
  });

  it('gets no Balance back for 4 s after a Flurry ends (Borrowed Time)', () => {
    for (const [borrowed, regained] of [
      [0, [14, 28]],
      [1, [0, 8]],
    ] as const) {
      const { space, steps } = arena({}, { ghost: false });
      const { character, inventory } = blades({ 'borrowed-time': borrowed });
      const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: { ...character, energy: energy({ balanceCurrent: 0 }) }, inventory });
      const balance = () => energyOf(space, alice.entityId).balanceCurrent;
      space.handleUseAbility('flurry', alice.entityId);
      steps(120);
      const ended = balance();
      steps(20);
      const afterOne = balance() - ended;
      // Recovered over 4.5 s, all but the first 4 for a Twinblade of Borrowed Time, the fraction carried from the Flurry included, and
      // without it up to their maximum, 28 short of it as the Flurry ends.
      steps(70);
      expect([afterOne, balance() - ended], `rank ${borrowed}`).toEqual(regained);
    }
  });

  it('swings both hands at once at a nightmare below a fifth of its health, both landing (Finishing Blows)', async () => {
    for (const [finishing, last] of [
      [0, [{ hit: false }]],
      [
        1,
        [
          { hit: true, amount: 6 },
          { hit: true, hand: 'offHand', amount: 3 },
        ],
      ],
    ] as const) {
      const { space, clock, dice } = arena();
      const striker = attachPlayer(space, { x: 10, z: 9.3 }, 'striker', {
        character: { progression: progression('fighter', { strike: 3 }) },
        inventory: wearing(CUDGEL),
      });
      attackGhost(space, striker.entityId);
      space.step(0);
      space.handleEngage(false, striker.entityId);
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', {
        character: onPath('fighter', 'fighter-blades', { 'finishing-blows': finishing }),
        inventory: carrying({ worn: [DAGGER, SWORD], spec: 'fighter-blades' }),
      });
      attackGhost(space, alice.entityId);
      // The striker's 17, then the dagger's 6 and the sword's off-hand 3 by turns, each 0.4 s apart, leave it 7 of its 60.
      for (let swing = 0; swing < 8; swing += 1) {
        space.step(0);
        clock.ms += 400;
      }
      dice.hit = false;
      space.step(0);
      const blows = payloads(await collectMessages(alice.outbox), 'blow').filter(({ attackerId }) => attackerId === alice.entityId);
      expect(blows.slice(8), `rank ${finishing}`).toEqual(last.map((blow) => ({ attackerId: alice.entityId, targetId: GHOST, ...blow })));
    }
  });

  it('pays half the Balance of the off-hand swing after a main-hand swing that landed (Alternating Hands)', () => {
    const { space, clock } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', blades({ 'alternating-hands': 1 }));
    attackGhost(space, alice.entityId);
    space.step(0);
    clock.ms += 550;
    space.step(0);
    // The sword's 26 less 13 given back, then the dagger's 11 at the sword's speed halved to 6 whole, and half of that, 3, given back as it
    // landed, and the 5 the Ghost's first strike took.
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100 - 13 - 3 - 5);
  });
});

describe('the Moonmender', () => {
  const mender = (held: Partial<Record<TalentId, number>> = {}) => ({ character: onPath('healer', 'healer-mender', held), inventory: wearing(MOONSTONE) });

  it('mends the target and the two most hurt within 6 m of them with Shared Light', () => {
    const { space } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender());
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(90) });
    const carol = attachPlayer(space, { x: 12, z: 10 }, 'carol', { character: wounded(40) });
    const dave = attachPlayer(space, { x: 8, z: 10 }, 'dave', { character: wounded(50) });
    const erin = attachPlayer(space, { x: 10, z: 12 }, 'erin', { character: wounded(60) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    expect([bob, carol, dave, erin].map(({ entityId }) => healthOf(space, entityId))).toEqual([FULL_VIGIL.healthMax, 90, 100, 60]);
  });

  it('shows a mend of each dreamer Shared Light mends besides the target, with Full Moon or without, after its ability frame', async () => {
    for (const [fullMoon, shown] of [
      [0, ['carol', 'dave']],
      // The Healer too, whose level gives them more Health than they hold.
      [1, ['carol', 'dave', 'erin', 'healer']],
    ] as const) {
      const { space } = arena({}, { ghost: false });
      const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender({ 'full-moon': fullMoon }));
      const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(90) });
      const names: Record<string, string> = Object.fromEntries(
        (
          [
            ['carol', { x: 12, z: 10 }, 40],
            ['dave', { x: 8, z: 10 }, 50],
            ['erin', { x: 10, z: 12 }, 60],
          ] as const
        ).map(([name, at, health]) => [attachPlayer(space, at, name, { character: wounded(health) }).entityId, name]),
      );
      names[healer.entityId] = 'healer';
      space.handleTarget(bob.entityId, healer.entityId);
      space.handleUseAbility('shared-light', healer.entityId);
      const sent = await collectMessages(healer.outbox);
      const tags = sent.map(({ tag }) => tag);
      expect(tags.indexOf('ability'), `Full Moon at rank ${fullMoon}`).toBeLessThan(tags.indexOf('mend'));
      expect(
        payloads(sent, 'mend').map(({ targetId }) => names[targetId]),
        `Full Moon at rank ${fullMoon}`,
      ).toEqual(shown);
    }
  });

  it('mends a dreamer below half Health a fifth more (Mercy)', () => {
    for (const [spec, mended] of [
      ['healer-mender', 52],
      ['healer-warden', 50],
    ] as const) {
      const { space } = arena({}, { ghost: false });
      const healer = attachPlayer(space, { x: 10, z: 8 }, 'healer', { character: onPath('healer', spec), inventory: wearing(MOONSTONE) });
      const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(40) });
      space.handleTarget(bob.entityId, healer.entityId);
      space.handleEngage(true, healer.entityId);
      space.step(0);
      expect(healthOf(space, bob.entityId), spec).toBe(mended);
    }
  });

  it('mends every dreamer within 6 m of the target with Shared Light (Full Moon)', () => {
    const { space } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender({ 'full-moon': 1 }));
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(90) });
    const carol = attachPlayer(space, { x: 12, z: 10 }, 'carol', { character: wounded(40) });
    const dave = attachPlayer(space, { x: 8, z: 10 }, 'dave', { character: wounded(50) });
    const erin = attachPlayer(space, { x: 10, z: 12 }, 'erin', { character: wounded(30) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    expect([bob, carol, dave, erin].map(({ entityId }) => healthOf(space, entityId))).toEqual([FULL_VIGIL.healthMax, 90, 100, 80]);
  });

  it('reaches 2 m further with every mending ability (Far Light)', () => {
    const farMender = (far: number) => ({
      character: onPath('healer', 'healer-mender', { renewal: 1, depth: 1, radiance: 1, 'deep-mend': 1, 'far-light': far }, [
        'renewal',
        'radiance',
        'deep-mend',
      ]),
      inventory: wearing(MOONSTONE),
    });
    for (const abilityId of ['shared-light', 'renewal', 'deep-mend'] as const) {
      for (const far of [0, 1]) {
        const { space } = arena({}, { ghost: false });
        const healer = attachPlayer(space, { x: 10, z: 3.5 }, 'healer', farMender(far));
        const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(50) });
        space.handleTarget(bob.entityId, healer.entityId);
        space.handleUseAbility(abilityId, healer.entityId);
        expect(energyOf(space, healer.entityId).spiritCurrent < 100, `${abilityId} at rank ${far}`).toBe(far === 1);
      }
    }
    const radiated = [0, 1].map((far) => {
      const { space } = arena({}, { ghost: false });
      const healer = attachPlayer(space, { x: 10, z: 3.5 }, 'healer', farMender(far));
      const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(40) });
      space.handleUseAbility('radiance', healer.entityId);
      return healthOf(space, bob.entityId);
    });
    expect(radiated).toEqual([40, 95]);
  });

  it('leaves a Renewal of 3 s on each dreamer Shared Light or Deep Mend mended (Afterglow)', () => {
    for (const [abilityId, channelSteps] of [
      ['shared-light', 0],
      ['deep-mend', 30],
    ] as const) {
      for (const afterglow of [0, 1]) {
        const { space, steps } = arena({}, { ghost: false });
        const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', {
          character: onPath('healer', 'healer-mender', { 'deep-mend': 1, afterglow }, ['deep-mend']),
          inventory: wearing(MOONSTONE),
        });
        const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(40) });
        space.handleTarget(bob.entityId, healer.entityId);
        space.handleUseAbility(abilityId, healer.entityId);
        steps(channelSteps);
        expect(secondsOf(space, bob.entityId, 'renewing'), `${abilityId} at rank ${afterglow}`).toBe(afterglow === 1 ? 3 : undefined);
      }
    }
  });

  it('leaves a longer Renewal on a dreamer as it is (Afterglow)', () => {
    const { space, clock } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', {
      character: onPath('healer', 'healer-mender', { renewal: 1, afterglow: 1 }, ['renewal']),
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(40) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('renewal', healer.entityId);
    clock.ms += 1000;
    space.handleUseAbility('shared-light', healer.entityId);
    expect(secondsOf(space, bob.entityId, 'renewing')).toBe(10 - 1);
  });

  it('raises the fallen from 5 m off, and at the second rank stands them up with half their Health (Swift Return)', () => {
    // A quarter and a half of a Vigil's 103 Health, whole.
    for (const [swift, health] of [
      [0, undefined],
      [1, 26],
      [2, 52],
    ] as const) {
      const { space, steps } = arena({}, { ghost: false });
      const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', mender({ touch: 2, 'drawing-back': 1, 'swift-return': swift }));
      const bob = attachPlayer(space, { x: 5, z: 9.5 }, 'bob', { character: wounded(0) });
      engage(space, bob.entityId, healer.entityId);
      for (let step = 0; step < 200 && space.isFallen(bob.entityId); step += 1) steps(1);
      expect(space.isFallen(bob.entityId) ? undefined : healthOf(space, bob.entityId), `rank ${swift}`).toBe(health);
    }
  });

  it('leaves a light on the ground that mends whoever stands in it each second (Pool of Light)', () => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender({ 'pool-of-light': 1 }));
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(10) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    expect(healthOf(space, bob.entityId)).toBe(60);
    steps(20);
    expect(healthOf(space, bob.entityId)).toBe(66);
    // Six seconds of its 5, and the unit a second Bob gets back by himself, then two seconds alone.
    steps(100);
    expect(healthOf(space, bob.entityId)).toBe(60 + 30 + 6);
    steps(40);
    expect(healthOf(space, bob.entityId)).toBe(60 + 30 + 8);
  });

  it('lands Deep Mend at once on a dreamer below a third of their Health (Swift Light)', async () => {
    const { space } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', {
      character: onPath('healer', 'healer-mender', { 'deep-mend': 1, 'swift-light': 1 }, ['deep-mend']),
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(30) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('deep-mend', healer.entityId);
    // Mercy's fifth more on a dreamer below half: 35 made 42.
    expect(healthOf(space, bob.entityId)).toBe(72);
    expect(payloads(await collectMessages(healer.outbox), 'ability')).toEqual([{ entityId: healer.entityId, abilityId: 'deep-mend', targetId: bob.entityId }]);
  });

  it('makes what it mends past full Health a shield (Overflow)', () => {
    const { space } = arena({}, { ghost: false });
    const healer = attachPlayer(space, { x: 10, z: 7 }, 'healer', mender({ overflow: 1 }));
    const bob = attachPlayer(space, { x: 10, z: 10 }, 'bob', { character: wounded(95) });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    expect(space.handOver(bob.entityId, false)!.transient.effects).toMatchObject([{ effectId: 'overflow', shield: 10 }]);
  });
});

describe('the Moonblade', () => {
  const warden = (held: Partial<Record<TalentId, number>> = {}) => ({
    character: onPath('healer', 'healer-warden', held, [], 2),
    inventory: wearing(SWORD, MOONSTONE),
  });

  it('mends the most hurt dreamer near them by 40% of each swing that lands, earning for the wounds it mends (Moonlit Edge)', () => {
    const { space, steps } = arena();
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob');
    steps(1);
    expect(healthOf(space, bob.entityId)).toBe(91);
    const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', warden());
    attackGhost(space, healer.entityId);
    space.step(0);
    // The sword's 12, of which 40% is 4.8, mended as 5.
    expect(healthOf(space, bob.entityId)).toBe(96);
    expect(characterOf(space, healer.entityId).progression.experience).toBeCloseTo((5 * 55) / 80);
  });

  it('mends a second dreamer by half as much with each swing that lands (Wide Moonlight)', () => {
    const { space } = arena();
    const bob = attachPlayer(space, { x: 10, z: 4 }, 'bob', { character: wounded(50) });
    const carol = attachPlayer(space, { x: 12, z: 4 }, 'carol', { character: wounded(60) });
    const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', warden({ 'wide-moonlight': 1 }));
    attackGhost(space, healer.entityId);
    space.step(0);
    // 40% of the sword's 12 is 4.8, mended as 5, and half of that 2.4, mended as 2.
    expect([healthOf(space, bob.entityId), healthOf(space, carol.entityId)]).toEqual([55, 62]);
  });

  it('swings 15% faster while a dreamer near them is below half their Health (Strength in Need)', () => {
    for (const [hurt, swingSeconds] of [
      [60, SWORD_SECONDS],
      [40, SWORD_SECONDS / 1.15],
    ] as const) {
      const { space } = arena();
      attachPlayer(space, { x: 10, z: 4 }, 'bob', { character: wounded(hurt) });
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', warden({ 'strength-in-need': 1 }));
      attackGhost(space, healer.entityId);
      space.step(0);
      expect(space.handOver(healer.entityId, false)!.transient.swingSeconds, `Bob at ${hurt}`).toBeCloseTo(swingSeconds, 4);
    }
  });

  it('readies Moonstrike 1.5 s sooner for each swing that lands, at the second rank (Rising Moon)', async () => {
    // The second Moonstrike drives the Ghost off.
    for (const [rising, health] of [
      [1, 60 - 25 - 12],
      [2, 0],
    ] as const) {
      const { space, clock } = arena();
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', warden({ 'rising-moon': rising }));
      attackGhost(space, healer.entityId);
      space.handleUseAbility('moonstrike', healer.entityId);
      space.step(0);
      clock.ms += 4500;
      space.handleUseAbility('moonstrike', healer.entityId);
      expect(await ghostHealth(space), `rank ${rising}`).toBe(health);
    }
  });

  it("holds the Moonblade's Renewals near them a second longer for each swing that lands, at the second rank (Renewing Blows)", () => {
    for (const [renewing, seconds] of [
      [0, 10],
      [2, 11],
    ] as const) {
      const { space } = arena();
      const bob = attachPlayer(space, { x: 10, z: 5.5 }, 'bob', { character: wounded(50) });
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', {
        character: onPath('healer', 'healer-warden', { renewal: 1, 'renewing-blows': renewing }, ['renewal'], 2),
        inventory: wearing(SWORD, MOONSTONE),
      });
      space.handleTarget(bob.entityId, healer.entityId);
      space.handleUseAbility('renewal', healer.entityId);
      attackGhost(space, healer.entityId);
      space.step(0);
      expect(secondsOf(space, bob.entityId, 'renewing'), `rank ${renewing}`).toBe(seconds);
    }
  });

  it('has Moonstrike ready at once as a dreamer near them falls below a quarter of their Health (Last Light)', async () => {
    for (const [light, health] of [
      [0, 60 - 25],
      [1, 60 - 25 - 25],
    ] as const) {
      const { space, steps } = arena();
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', {
        character: { ...onPath('healer', 'healer-warden', { 'last-light': light }, [], 2), ...wounded(10) },
        inventory: wearing(SWORD, MOONSTONE),
      });
      space.handleTarget(GHOST, healer.entityId);
      // Moonstrike mends the Moonblade, the only one hurt, to 35, and the Ghost's strike takes them to 26, below a quarter of their 105.
      space.handleUseAbility('moonstrike', healer.entityId);
      steps(1);
      expect(healthOf(space, healer.entityId)).toBe(26);
      steps(15);
      space.handleUseAbility('moonstrike', healer.entityId);
      expect(await ghostHealth(space), `rank ${light}`).toBe(health);
    }
  });

  it('makes what Moonstrike mends past full Health a shield of up to 15, on the Moonblade when no one is hurt (Silver Skin)', () => {
    const { space } = arena();
    const whole = warden({ 'silver-skin': 1 });
    // Whole: a level-2 Vigil's 105 Health.
    const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', {
      ...whole,
      character: { ...whole.character, energy: energy({ healthCurrent: 105, healthMax: 105 }) },
    });
    space.handleTarget(GHOST, healer.entityId);
    space.handleUseAbility('moonstrike', healer.entityId);
    expect(space.handOver(healer.entityId, false)!.transient.effects).toMatchObject([{ effectId: 'overflow', shield: 15 }]);
  });

  it('strikes every nightmare in front of them with Moonstrike (Shining Arc)', async () => {
    for (const [arc, second] of [
      [0, 60],
      [1, 60 - 25],
    ] as const) {
      const { space } = twoGhosts({ x: 11, z: 10 });
      const healer = attachPlayer(space, { x: 10.5, z: 10.6 }, 'healer', warden({ 'shining-arc': arc }));
      face(space, healer.entityId, { x: 10.5, z: 10 });
      space.handleTarget(GHOST, healer.entityId);
      space.handleUseAbility('moonstrike', healer.entityId);
      expect([await ghostHealth(space), await ghostHealth(space, SECOND_GHOST)], `rank ${arc}`).toEqual([60 - 25, second]);
    }
  });

  it('strikes with Moonstrike for 2.3 times a swing, mending the most hurt near them by all of it', async () => {
    const { space, steps } = arena();
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: wounded(70) });
    steps(1);
    const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', warden());
    space.handleTarget(GHOST, healer.entityId);
    space.handleUseAbility('moonstrike', healer.entityId);
    expect(await ghostHealth(space)).toBe(60 - 25);
    expect(healthOf(space, bob.entityId)).toBe(61 + 25);
  });

  it("shows Moonstrike's mend and each Moonlit Edge's that gave Health after its blow to everyone who sees the dreamer mended, and none where no one is hurt", async () => {
    for (const [label, hurt, shown] of [
      ['Bob hurt', true, ['ability', 'blow', 'mend', 'blow', 'mend']],
      ['no one hurt', false, ['ability', 'blow', 'blow']],
    ] as const) {
      const { space } = arena();
      const bob = attachPlayer(space, { x: 10, z: 4 }, 'bob', { character: hurt ? wounded(50) : { energy: FULL_VIGIL } });
      const whole = warden();
      // Whole: a level-2 Vigil's 105 Health.
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', {
        ...whole,
        character: { ...whole.character, energy: energy({ healthCurrent: 105, healthMax: 105 }) },
      });
      attackGhost(space, healer.entityId);
      space.handleUseAbility('moonstrike', healer.entityId);
      space.step(0);
      const sent = (await collectMessages(bob.outbox)).filter(
        (message) => message.tag === 'ability' || message.tag === 'mend' || (message.tag === 'blow' && message.payload.attackerId === healer.entityId),
      );
      expect(
        sent.map(({ tag }) => tag),
        label,
      ).toEqual(shown);
      expect(payloads(sent, 'mend'), label).toEqual(
        hurt
          ? [
              { targetId: bob.entityId, amount: 25 },
              { targetId: bob.entityId, amount: 5 },
            ]
          : [],
      );
    }
  });
});

describe('the Moonblade, after three swings in a row that land', () => {
  it('strikes with Moonstrike for no Spirit (Heavy Moon)', async () => {
    const { space, clock } = arena();
    const healer = attachPlayer(space, BESIDE_GHOST, 'healer', {
      character: { ...onPath('healer', 'healer-warden', { 'heavy-moon': 1 }, [], 2), energy: energy({ spiritCurrent: 0 }) },
      inventory: wearing(SWORD, MOONSTONE),
    });
    attackGhost(space, healer.entityId);
    runSwings({ space, clock }, 3, SWORD_SECONDS);
    space.handleUseAbility('moonstrike', healer.entityId);
    // The three swings' 36 and Moonstrike's 25 drive the Ghost off.
    expect(await ghostHealth(space)).toBe(0);
  });
});

describe('the Nightweaver', () => {
  const weaver = (held: Partial<Record<TalentId, number>> = {}, abilities: AbilityId[] = [], level = 1) => ({
    character: onPath('mystic', 'mystic-shadow', held, abilities, level),
    inventory: wearing(WAND),
  });
  /** A Fighter whose cudgel swing takes 23 and whose 150 Health outlasts a Bogey's strikes for 14 s. */
  const HOLDER: Partial<Character> = {
    progression: progression('fighter', { strike: 5, toughening: 5 }),
    energy: energy({ healthCurrent: 150, healthMax: 150 }),
  };

  it('lays Creeping Dark, which harms its nightmare each second through its caster, and each caster’s runs on its own', async () => {
    // A Hive Guard's 100 is told to the unit.
    const { space, steps } = arenaOf('hive-guard');
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { ...weaver(), outbox: recorded.outbox });
    const bob = attachPlayer(space, { x: 15, z: 10 }, 'bob', weaver());
    for (const caster of [alice, bob]) {
      space.handleTarget(GHOST, caster.entityId);
      space.handleUseAbility('creeping-dark', caster.entityId);
    }
    steps(20);
    expect(await toldShare(space)).toBe((100 - 26 - 26) / 100);
    const darkFrames = payloads(recorded.sent, 'effects').filter(({ entityId }) => entityId === GHOST);
    expect(darkFrames.at(-1)!.effects.map(({ effectId }) => effectId)).toEqual(['creeping-dark']);
  });

  it('harms by 10% more for each level above the first', async () => {
    const { space, steps } = arenaOf('hive-guard');
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', weaver({}, [], 26));
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    steps(20);
    // 26 three and a half times over is 91.
    expect(await toldShare(space)).toBe((100 - 91) / 100);
  });

  it('gives its caster a Spirit every 2 s at the second rank of Gift of the Dark', () => {
    for (const [gift, spirit] of [
      [0, 100 - 14 + 2],
      [2, 100 - 14 + 2 + 1],
    ] as const) {
      const { space, steps } = arena();
      const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', weaver({ 'gift-of-the-dark': gift }));
      space.handleTarget(GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      steps(40);
      expect(energyOf(space, alice.entityId).spiritCurrent, `rank ${gift}`).toBe(spirit);
    }
  });

  it('moves on to the nearest nightmare within 4 m as its own is driven off, for the time it had left (Wandering Dark)', () => {
    const { space, steps, clock } = twoGhosts({ x: 12, z: 10 });
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { ...weaver({ 'wandering-dark': 1 }), outbox: recorded.outbox });
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    const striker = attachPlayer(space, BESIDE_GHOST, 'striker', {
      character: { progression: progression('fighter', { strike: 5 }) },
      inventory: wearing(CUDGEL),
    });
    attackGhost(space, striker.entityId);
    for (let swing = 0; swing < 3; swing += 1) {
      space.step(0);
      clock.ms += 1000;
    }
    steps(1);
    const onSecond = payloads(recorded.sent, 'effects').filter(({ entityId }) => entityId === SECOND_GHOST);
    expect(onSecond.at(-1)!.effects.map(({ effectId }) => effectId)).toEqual(['creeping-dark']);
    expect(
      payloads(recorded.sent, 'effects')
        .filter(({ entityId }) => entityId === GHOST)
        .at(-1)!.effects,
    ).toEqual([]);
  });

  it('harms the nearest other nightmare under the Dark for half of a Dream-Bolt (Split Bolt)', async () => {
    const secondHealth = async (split: number): Promise<number> => {
      const { space, steps, clock } = twoGhosts({ x: 12, z: 10 }, 'bogey');
      const alice = attachPlayer(space, { x: 11, z: 15 }, 'alice', weaver({ 'dream-bolt': 1, 'split-bolt': split }, ['dream-bolt']));
      // Creeping Dark's cooldown runs 6 s.
      space.handleTarget(SECOND_GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      clock.ms += 6000;
      space.handleTarget(GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      clock.ms += 750;
      space.handleUseAbility('dream-bolt', alice.entityId);
      steps(20);
      return toldShare(space, SECOND_GHOST);
    };
    // Seven seconds of the Dark's 26, 182 of a Bogey's 500, and the bolt's 12 halved besides, told to the hundredth.
    expect([await secondHealth(0), await secondHealth(1)]).toEqual([0.64, 0.62]);
  });

  it('starts the Dark over on the nightmare a Dream-Bolt hits (Long Night)', () => {
    for (const [night, held] of [
      [0, []],
      [1, ['creeping-dark']],
    ] as const) {
      // A Bogey outlasts thirteen seconds of the Dark, held on a Fighter by their one swing while the Dark stirs no anger.
      const { space, steps } = arenaOf('bogey');
      const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: HOLDER, inventory: wearing(CUDGEL) });
      attackGhost(space, bob.entityId);
      steps(1);
      space.handleEngage(false, bob.entityId);
      const recorded = recordingOutbox();
      const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', {
        ...weaver({ 'dream-bolt': 1, 'long-night': night, 'unseen-hand': 2 }, ['dream-bolt']),
        outbox: recorded.outbox,
      });
      space.handleTarget(GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      steps(100);
      space.handleUseAbility('dream-bolt', alice.entityId);
      steps(160);
      const onGhost = payloads(recorded.sent, 'effects').filter(({ entityId }) => entityId === GHOST);
      expect(
        onGhost.at(-1)!.effects.map(({ effectId }) => effectId),
        `rank ${night}`,
      ).toEqual(held);
    }
  });

  it('stirs half the anger with the Dark, and none at the second rank (Unseen Hand)', () => {
    /** The seconds after the Dark is laid until a Bogey, held on a Fighter by their two swings' 46, first strikes the Nightweaver, within 14 s. */
    const turnsOnWeaverAfter = (unseen: number): number | undefined => {
      const { space, steps } = arenaOf('bogey');
      const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: HOLDER, inventory: wearing(CUDGEL) });
      attackGhost(space, bob.entityId);
      steps(21);
      space.handleEngage(false, bob.entityId);
      const recorded = recordingOutbox();
      const alice = attachPlayer(space, { x: 10, z: 9.3 }, 'alice', { ...weaver({ 'unseen-hand': unseen }), outbox: recorded.outbox });
      space.handleTarget(GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      for (let step = 1; step <= 280; step += 1) {
        steps(1);
        if (payloads(recorded.sent, 'blow').some(({ attackerId, targetId }) => attackerId === GHOST && targetId === alice.entityId)) return step / 20;
      }
      return undefined;
    };
    // 26 harm a second passes the Fighter's 46 after 2 s, 13 a second after 4 s, and none never, each then at the Bogey's next strike.
    expect(turnsOnWeaverAfter(0)).toBeLessThan(4);
    expect(turnsOnWeaverAfter(1)).toBeGreaterThan(4);
    expect(turnsOnWeaverAfter(1)).toBeLessThanOrEqual(6.5);
    expect(turnsOnWeaverAfter(2)).toBeUndefined();
  });

  it('pays once for the nightmare it drives off and harms its body no more, however many seconds a step covers', () => {
    const experienceAfter = (bigStep: boolean): number => {
      const { space, steps, clock } = arena();
      const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', weaver());
      space.handleTarget(GHOST, alice.entityId);
      space.handleUseAbility('creeping-dark', alice.entityId);
      if (bigStep) {
        clock.ms += 6000;
        space.step(6);
      } else steps(120);
      return characterOf(space, alice.entityId).progression.experience;
    };
    expect(experienceAfter(false)).toBeGreaterThan(0);
    expect(experienceAfter(true)).toBe(experienceAfter(false));
  });

  it('is evaded, as a bolt is, by a nightmare walking home', async () => {
    const { space, steps } = arena();
    strikeAndLeave(space, steps);
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', weaver());
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'ability')).toEqual([{ entityId: alice.entityId, abilityId: 'creeping-dark', targetId: GHOST, evaded: true }]);
    expect(payloads(messages, 'effects').filter(({ entityId }) => entityId === GHOST)).toEqual([{ entityId: GHOST, effects: [] }]);
  });

  it('is evaded by a boss from outside its chamber, and turns it on no one', async () => {
    // Its chamber is the one point it stands on, so the Mystic 4 m south of it stands outside it.
    const { space, steps } = arena({ monsterSpawns: [{ ...makeMonsterSpawn({ x: 10, z: 10 }), kind: 'necromancer' }] });
    const alice = attachPlayer(space, { x: 10, z: 14 }, 'alice', weaver());
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    steps(3);
    const messages = await collectMessages(alice.outbox);
    expect(payloads(messages, 'ability')).toEqual([{ entityId: alice.entityId, abilityId: 'creeping-dark', targetId: GHOST, evaded: true }]);
    expect(payloads(messages, 'effects').filter(({ entityId }) => entityId === GHOST)).toEqual([{ entityId: GHOST, effects: [] }]);
  });

  it('harms a nightmare under the Dark 2.6 times as much with Dream-Bolt, and slows it to a walk (Nightfall, Cold Grasp)', async () => {
    const { space, steps, clock } = arena();
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 13 }, 'alice', { ...weaver({ 'dream-bolt': 1, 'cold-grasp': 1 }, ['dream-bolt']), outbox: recorded.outbox });
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    clock.ms += 750;
    space.handleUseAbility('dream-bolt', alice.entityId);
    steps(10);
    // 12 times 2.6 is 31.2, landed as 31, and the Dark's first second's 26.
    expect(await ghostHealth(space)).toBe(60 - 31 - 26);
    const last = payloads(recorded.sent, 'effects')
      .filter(({ entityId }) => entityId === GHOST)
      .at(-1)!;
    expect(last.effects.map(({ effectId }) => effectId).sort()).toEqual(['cold-grasp', 'creeping-dark']);
    space.flushMoves();
    // A jog, so its gait never reads as the walk of a nightmare at rest.
    expect(entityMoves(recorded.sent).at(-1)).toMatchObject({ id: GHOST, gait: 'jog' });
  });

  it('brings down all the harm the Dark has left with Weaken (Sudden Night)', async () => {
    const { space, clock } = arenaOf('bogey');
    const alice = attachPlayer(space, { x: 10, z: 13 }, 'alice', weaver({ weaken: 1, 'sudden-night': 1 }, ['weaken']));
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    clock.ms += 750;
    space.handleUseAbility('weaken', alice.entityId);
    space.step(0);
    // Its twelve seconds' 312 of a Bogey's 500, told to the hundredth.
    expect(await toldShare(space)).toBe(0.38);
  });
});

describe('the Shadecaller', () => {
  const shadecaller = (held: Partial<Record<TalentId, number>> = {}, more: Partial<Character> = {}, abilities: AbilityId[] = []) => ({
    character: { ...onPath('mystic', 'mystic-summoner', { weaken: 1, ...held }, ['weaken', ...abilities]), ...more },
    inventory: wearing(WAND),
  });
  const shadeOf = (entityId: string) => `summon:${entityId}`;
  /** Whether the Shade struck in the frames sent from the `from`th on. */
  const shadeStruck = (sent: readonly SomnioMessage[], ownerId: string, from = 0) =>
    payloads(sent.slice(from), 'blow').some(({ attackerId }) => attackerId === shadeOf(ownerId));

  /** A Shadecaller 6 m south of the Ghost in `world`, with their Shade called and the Ghost Weakened, whose Shade runs at it; their frames are `sent`. */
  function shadeAtGhost(held: Partial<Record<TalentId, number>> = {}, abilities: AbilityId[] = [], world = arena()) {
    const owned = recordingOutbox();
    const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', { ...shadecaller(held, {}, abilities), outbox: owned.outbox });
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.clock.ms += 1000;
    world.space.handleTarget(GHOST, owner.entityId);
    world.space.handleUseAbility('weaken', owner.entityId);
    return { ...world, owner, sent: owned.sent };
  }

  it('calls a Shade beside them, shown to everyone with its owner and its health to the owner, and calls no second while it stands', () => {
    const { space } = arena({}, { ghost: false });
    const recorded = recordingOutbox();
    const watcher = attachPlayer(space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    const owned = recordingOutbox();
    const owner = attachPlayer(space, { x: 5, z: 5 }, 'owner', { ...shadecaller(), outbox: owned.outbox });
    space.handleUseAbility('call-shade', owner.entityId);
    expect(payloads(owned.sent, 'vitals')).toEqual([{ entityId: shadeOf(owner.entityId), health: 1 }]);
    const [shade] = payloads(recorded.sent, 'entity').filter(({ kind }) => kind === 'summon');
    expect(shade).toMatchObject({ id: shadeOf(owner.entityId), ownerId: owner.entityId, condition: 'hale' });
    const spirit = energyOf(space, owner.entityId).spiritCurrent;
    expect(spirit).toBe(100 - 25);
    space.handleUseAbility('call-shade', owner.entityId);
    expect(energyOf(space, owner.entityId).spiritCurrent).toBe(spirit);
    space.handOver(watcher.entityId, false);
  });

  it('calls a Shade clear of a gap only its owner fits into, where it could not take a step', () => {
    // The owner stands between two walls 0.5 m apart and 3.2 m long.
    const wall = (id: string, x: number) => ({ id, x, z: 3.4, width: 1.2, depth: 3.2, yaw: 0 });
    const { space } = arena({ blockers: [wall('west', 3.55), wall('east', 5.25)] }, { ghost: false });
    const owned = recordingOutbox();
    const owner = attachPlayer(space, { x: 5, z: 5 }, 'owner', { ...shadecaller(), outbox: owned.outbox });
    space.handleUseAbility('call-shade', owner.entityId);
    const [shade] = payloads(owned.sent, 'entity').filter(({ kind }) => kind === 'summon');
    expect(shade!.z < 3.2 || shade!.z > 6.8 || shade!.x < 3.35 || shade!.x > 6.65).toBe(true);
  });

  it('fights the nightmare its owner acted on, which turns on it and holds its owner in a fight', () => {
    const world = arena();
    const owned = recordingOutbox();
    const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', { ...shadecaller({ 'defiant-shade': 1 }), outbox: owned.outbox });
    const recorded = recordingOutbox();
    const watcher = attachPlayer(world.space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.clock.ms += 1000;
    world.space.handleTarget(GHOST, owner.entityId);
    world.space.handleUseAbility('weaken', owner.entityId);
    world.steps(800);
    const blows = payloads(recorded.sent, 'blow');
    expect(blows.some(({ attackerId, targetId }) => attackerId === shadeOf(owner.entityId) && targetId === GHOST)).toBe(true);
    expect(blows.some(({ attackerId, targetId }) => attackerId === GHOST && targetId === shadeOf(owner.entityId))).toBe(true);
    expect(payloads(owned.sent, 'fight')[0]).toEqual({ on: true });
    world.space.handOver(watcher.entityId, false);
  });

  it('shares no nightmare it helps drive off: its owner is paid as one who fought alone', async () => {
    const world = arena();
    const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', {
      character: onPath('mystic', 'mystic-summoner', { 'dream-bolt': 1 }, ['dream-bolt'], 1),
      inventory: wearing(WAND),
    });
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.clock.ms += 1000;
    world.space.handleTarget(GHOST, owner.entityId);
    const before = characterOf(world.space, owner.entityId);
    const recorded = recordingOutbox();
    const watcher = attachPlayer(world.space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    const lying = (): boolean => payloads(recorded.sent, 'condition').some(({ entityId, condition }) => entityId === GHOST && condition === 'fallen');
    for (let step = 0; step < 1200 && !lying(); step += 1) world.steps(1, () => world.space.handleUseAbility('dream-bolt', owner.entityId));
    expect(lying()).toBe(true);
    expect(payloads(recorded.sent, 'blow').some(({ attackerId, hit }) => attackerId === shadeOf(owner.entityId) && hit)).toBe(true);
    const after = characterOf(world.space, owner.entityId);
    const experience = nightmareExperience(monsterKind('ghost').level, 'nightmare', 1) * companionShare(0);
    expect(experience).toBeGreaterThan(0);
    expect(after.progression.experience - before.progression.experience).toBe(experience);
    expect(coinsLying(await collectMessages(owner.outbox))).toBe(monsterKind('ghost').bounty);
    world.space.handOver(watcher.entityId, false);
  });

  it('is nothing a dreamer strikes or mends: an ability for a friend aimed at it lands on the caster', () => {
    const { space, steps } = arena({}, { ghost: false });
    const owner = attachPlayer(space, { x: 5, z: 5 }, 'owner', shadecaller());
    space.handleUseAbility('call-shade', owner.entityId);
    const recorded = recordingOutbox();
    const striker = attachPlayer(space, { x: 5, z: 6.5 }, 'striker', { character: STRIKER, inventory: wearing(CUDGEL), outbox: recorded.outbox });
    face(space, striker.entityId, { x: 5, z: 5 });
    engage(space, shadeOf(owner.entityId), striker.entityId);
    const healer = attachPlayer(space, { x: 6, z: 5 }, 'healer', {
      character: { progression: progression('healer', { touch: 1, renewal: 1 }) },
      inventory: wearing(MOONSTONE),
    });
    space.handleTarget(shadeOf(owner.entityId), healer.entityId);
    space.handleUseAbility('renewal', healer.entityId);
    const mystic = attachPlayer(space, { x: 4, z: 5 }, 'mystic', {
      character: { progression: progression('mystic', { ward: 1, weaken: 1 }) },
      inventory: wearing(WAND),
    });
    space.handleTarget(shadeOf(owner.entityId), mystic.entityId);
    space.handleUseAbility('weaken', mystic.entityId);
    steps(40);
    expect(payloads(recorded.sent, 'blow').filter(({ attackerId }) => attackerId === striker.entityId)).toEqual([]);
    expect(payloads(recorded.sent, 'ability').filter(({ entityId }) => entityId === mystic.entityId)).toEqual([]);
    expect(payloads(recorded.sent, 'ability').filter(({ entityId }) => entityId === healer.entityId)).toEqual([
      { entityId: healer.entityId, abilityId: 'renewal' },
    ]);
  });

  it('falls to the nightmare, passing its threat to its owner, and can be called again only 30 s later', () => {
    // A stony Skeleton Warrior, which outlasts the Shade.
    const world = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-warrior', eliteChance: 1 }] }, { elite: 'stony' });
    const owned = recordingOutbox();
    const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', { ...shadecaller({ 'defiant-shade': 1 }), outbox: owned.outbox });
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.clock.ms += 1000;
    world.space.handleTarget(GHOST, owner.entityId);
    world.space.handleUseAbility('weaken', owner.entityId);
    const fell = (): boolean => payloads(owned.sent, 'leave').some(({ entityId }) => entityId === shadeOf(owner.entityId));
    for (let step = 0; step < 1200 && !fell(); step += 1) world.steps(1);
    expect(fell()).toBe(true);
    const callAgain = payloads(owned.sent, 'cooldowns')
      .flatMap(({ cooldowns }) => cooldowns)
      .find(({ abilityId }) => abilityId === 'call-shade');
    expect(callAgain?.seconds).toBe(30);
    const struck = owned.sent.length;
    world.steps(400);
    expect(payloads(owned.sent.slice(struck), 'blow').some(({ attackerId, targetId }) => attackerId === GHOST && targetId === owner.entityId)).toBe(true);
  });

  it('shields its Shade with half of a Ward on themselves, and all of it at the second rank (Shared Ward)', () => {
    // A Skeleton Warrior's 27 on the Shade a level-10 Vigil Mystic's 121 Health gives, 145: all of it lands, then 21 past a shield of 6, then 15 past one of 12.
    for (const [shared, health] of [
      [0, 0.81],
      [1, 0.86],
      [2, 0.9],
    ] as const) {
      const world = arenaOf('skeleton-warrior');
      const owned = recordingOutbox();
      const owner = attachPlayer(world.space, { x: 10, z: 15.5 }, 'owner', {
        ...shadecaller({ ward: 1, bind: 1, 'defiant-shade': 1, 'shared-ward': shared }, {}, ['ward', 'bind']),
        outbox: owned.outbox,
      });
      world.space.handleUseAbility('call-shade', owner.entityId);
      world.clock.ms += 1000;
      world.space.handleUseAbility('ward', owner.entityId);
      world.clock.ms += 1000;
      world.space.handleTarget(GHOST, owner.entityId);
      world.space.handleUseAbility('bind', owner.entityId);
      const struck = () =>
        payloads(owned.sent, 'blow').some(({ attackerId, targetId, hit }) => attackerId === GHOST && targetId === shadeOf(owner.entityId) && hit);
      for (let step = 0; step < 240 && !struck(); step += 1) world.steps(1);
      expect(struck(), `rank ${shared}`).toBe(true);
      const shade = payloads(owned.sent, 'vitals').filter(({ entityId }) => entityId === shadeOf(owner.entityId));
      expect(shade.at(-1)?.health, `rank ${shared}`).toBe(health);
    }
  });

  it('gets a Spirit for each strike of the Shade that lands (Giving Shade)', () => {
    /** The owner's Spirit as their Shade first strikes. */
    const spiritAtStrike = (giving: number, hit: boolean): number => {
      const world = shadeAtGhost({ 'giving-shade': giving });
      world.dice.hit = hit;
      for (let step = 0; step < 200 && !shadeStruck(world.sent, world.owner.entityId); step += 1) world.steps(1);
      return energyOf(world.space, world.owner.entityId).spiritCurrent;
    };
    expect(spiritAtStrike(1, true) - spiritAtStrike(0, true)).toBeCloseTo(1);
    expect(spiritAtStrike(1, false) - spiritAtStrike(0, false)).toBe(0);
  });

  it("leaps to its owner's target, newly its foe, from up to 6 m, 10 m at the second rank, over a clear line (Leaping Shade)", () => {
    /**
     * Whether the Shade, called 1.2 m behind its owner where it stands at `shadeAt` as they face the
     * Ghost, strikes it in the step after its owner, walked to 5.5 m south of it, Weakens it. Only a
     * leap brings it into reach so soon.
     */
    const strikesAtOnce = (leaping: number, shadeAt: Point, blockers: Sector['blockers'] = []): boolean => {
      const world = arena({ blockers });
      const owned = recordingOutbox();
      const calledFrom = pointAhead(shadeAt, headingFromVector(GHOST_AT.x - shadeAt.x, GHOST_AT.z - shadeAt.z), PATHS.shade.besideMeters);
      const owner = attachPlayer(world.space, calledFrom, 'owner', { ...shadecaller({ 'leaping-shade': leaping }), outbox: owned.outbox });
      face(world.space, owner.entityId, GHOST_AT);
      world.space.handleUseAbility('call-shade', owner.entityId);
      const [called] = payloads(owned.sent, 'entity').filter(({ kind }) => kind === 'summon');
      expect(distance(called!, shadeAt)).toBeCloseTo(0);
      walkTo(world, owner.entityId, { x: 10, z: 15.5 });
      face(world.space, owner.entityId, GHOST_AT);
      world.clock.ms += 1000;
      world.space.handleTarget(GHOST, owner.entityId);
      world.space.handleUseAbility('weaken', owner.entityId);
      const from = owned.sent.length;
      world.steps(1);
      return shadeStruck(owned.sent, owner.entityId, from);
    };
    expect(
      [0, 1].map((leaping) => strikesAtOnce(leaping, { x: 10, z: 15 })),
      '5 m off',
    ).toEqual([false, true]);
    expect(
      [1, 2].map((leaping) => strikesAtOnce(leaping, { x: 10, z: 17 })),
      '7 m off',
    ).toEqual([false, true]);
    expect(strikesAtOnce(2, { x: 10, z: 19.5 }), '9.5 m off').toBe(true);
    expect(strikesAtOnce(2, { x: 16.3, z: 18.4 }), '10.5 m off').toBe(false);
    expect(strikesAtOnce(1, { x: 10, z: 15 }, [{ id: 'wall', x: 9, z: 11.6, width: 2, depth: 0.2, yaw: 0 }]), 'behind a wall').toBe(false);
  });

  it('Weakens every nightmare within 3 m of the Shade as it falls, for 4 s a rank (Last Farewell)', () => {
    for (const [farewell, seconds] of [
      [0, undefined],
      [1, 4],
      [2, 8],
    ] as const) {
      // A stony Skeleton Warrior fells the Shade, which fights it from the south. A Ghost stands 5 m east, too far to join.
      const arenaWorld = arena(
        {
          monsterSpawns: [
            { ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-warrior', eliteChance: 1 },
            { ...makeMonsterSpawn({ x: 15, z: 10 }), id: 'spawn-2' },
          ],
        },
        { elite: 'stony' },
      );
      arenaWorld.clock.ms += 60_000;
      arenaWorld.space.step(0);
      const watched = recordingOutbox();
      const watcher = attachPlayer(arenaWorld.space, { x: 1, z: 1 }, 'watcher', { outbox: watched.outbox });
      arenaWorld.space.handleTarget(SECOND_GHOST, watcher.entityId);
      const world = shadeAtGhost({ 'defiant-shade': 1, 'last-farewell': farewell }, [], arenaWorld);
      const fell = (): boolean => payloads(world.sent, 'leave').some(({ entityId }) => entityId === shadeOf(world.owner.entityId));
      for (let step = 0; step < 1200 && !fell(); step += 1) world.steps(1);
      expect(fell(), `rank ${farewell}`).toBe(true);
      const weakened = (sent: readonly SomnioMessage[], ghostId: string) =>
        payloads(sent, 'effects')
          .filter(({ entityId }) => entityId === ghostId)
          .at(-1)
          ?.effects.find(({ effectId }) => effectId === 'weakened')?.seconds;
      expect([weakened(world.sent, GHOST), weakened(watched.sent, SECOND_GHOST)], `rank ${farewell}`).toEqual([seconds, undefined]);
      world.space.handOver(watcher.entityId, false);
    }
  });

  it("readies the Shade's next strike at once as its owner's Dream-Bolt lands on the nightmare it fights (One Mind)", () => {
    for (const [mind, struck] of [
      [0, false],
      [1, true],
    ] as const) {
      // A Skeleton Warrior outlasts the Shade's first strikes.
      const world = shadeAtGhost({ 'dream-bolt': 1, 'one-mind': mind }, ['dream-bolt'], arenaOf('skeleton-warrior'));
      for (let step = 0; step < 200 && !shadeStruck(world.sent, world.owner.entityId); step += 1) world.steps(1);
      const from = world.sent.length;
      world.space.handleUseAbility('dream-bolt', world.owner.entityId);
      // Within the Shade's 1.5 s between strikes.
      world.steps(20);
      expect(payloads(world.sent.slice(from), 'ability'), `rank ${mind}`).toMatchObject([{ abilityId: 'dream-bolt' }]);
      expect(shadeStruck(world.sent, world.owner.entityId, from), `rank ${mind}`).toBe(struck);
    }
  });

  it('takes a blow that would fell its owner in their place (In Your Place)', () => {
    for (const [held, standing] of [
      [0, false],
      [1, true],
    ] as const) {
      const { space, steps } = arena();
      const recorded = recordingOutbox();
      const owner = attachPlayer(space, BESIDE_GHOST, 'owner', { ...shadecaller({ 'in-your-place': held }, wounded(1)), outbox: recorded.outbox });
      space.handleUseAbility('call-shade', owner.entityId);
      steps(2);
      expect(energyOf(space, owner.entityId).healthCurrent > 0, `rank ${held}`).toBe(standing);
      expect(
        payloads(recorded.sent, 'leave').some(({ entityId }) => entityId === shadeOf(owner.entityId)),
        `rank ${held}`,
      ).toBe(true);
    }
  });

  it('lets go of every nightmare as it is recalled, which Parting Grip holds where it stands', () => {
    // A Skeleton Warrior outlasts the Shade's strikes until the recall.
    const world = arenaOf('skeleton-warrior');
    const owner = attachPlayer(world.space, { x: 10, z: 16 }, 'owner', shadecaller({ 'defiant-shade': 1, 'parting-grip': 1 }));
    world.space.handleUseAbility('call-shade', owner.entityId);
    world.clock.ms += 1000;
    world.space.handleTarget(GHOST, owner.entityId);
    world.space.handleUseAbility('weaken', owner.entityId);
    world.steps(100);
    const recorded = recordingOutbox();
    const watcher = attachPlayer(world.space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    world.space.handleUseAbility('recall-shade', owner.entityId);
    world.steps(60);
    expect(payloads(recorded.sent, 'blow').some(({ attackerId }) => attackerId === shadeOf(owner.entityId))).toBe(false);
    expect(payloads(recorded.sent, 'effects').some(({ entityId, effects }) => entityId === GHOST && effects.some(({ effectId }) => effectId === 'bound'))).toBe(
      true,
    );
    world.space.handOver(watcher.entityId, false);
  });

  it('leaves with its owner', () => {
    const { space } = arena({}, { ghost: false });
    const owner = attachPlayer(space, { x: 5, z: 5 }, 'owner', shadecaller());
    space.handleUseAbility('call-shade', owner.entityId);
    const recorded = recordingOutbox();
    const watcher = attachPlayer(space, { x: 1, z: 1 }, 'watcher', { outbox: recorded.outbox });
    space.handOver(owner.entityId, false);
    expect(payloads(recorded.sent, 'leave').map(({ entityId }) => entityId)).toEqual([shadeOf(owner.entityId), owner.entityId]);
    space.handOver(watcher.entityId, false);
  });

  it('leaves as its owner takes a path or resets their talents, and may be called again at once', () => {
    const TACITA = 'npc:TestSector/tacita';
    for (const [label, change] of [
      [
        'a path',
        (space: SpaceActor, entityId: string) => {
          space.handleChooseSpec(TACITA, 'mystic-shadow', entityId);
          space.handleChooseSpec(TACITA, 'mystic-summoner', entityId);
        },
      ],
      ['a reset', (space: SpaceActor, entityId: string) => space.handleResetTalents(TACITA, entityId)],
    ] as const) {
      const { space, clock } = arena({ npcs: [makeNPC('tacita', { x: 4, z: 4 }, {}, 'mysticMaster')] }, { ghost: false });
      const recorded = recordingOutbox();
      const owner = attachPlayer(space, { x: 4, z: 5 }, 'owner', {
        ...shadecaller(),
        inventory: carrying({ coins: 500, worn: [WAND] }),
        outbox: recorded.outbox,
      });
      space.handleUseAbility('call-shade', owner.entityId);
      change(space, owner.entityId);
      expect(
        payloads(recorded.sent, 'leave').map(({ entityId }) => entityId),
        label,
      ).toEqual([shadeOf(owner.entityId)]);
      clock.ms += 1000;
      space.handleUseAbility('call-shade', owner.entityId);
      expect(
        payloads(recorded.sent, 'entity').filter(({ kind }) => kind === 'summon'),
        label,
      ).toHaveLength(2);
    }
  });

  it('stays as its owner with no point spent asks for a reset, who pays nothing', () => {
    const { space } = arena({ npcs: [makeNPC('tacita', { x: 4, z: 4 }, {}, 'mysticMaster')] }, { ghost: false });
    const recorded = recordingOutbox();
    const owner = attachPlayer(space, { x: 4, z: 5 }, 'owner', {
      character: onPath('mystic', 'mystic-summoner', { ward: 1 }),
      inventory: carrying({ coins: 500, worn: [WAND] }),
      outbox: recorded.outbox,
    });
    space.handleUseAbility('call-shade', owner.entityId);
    space.handleResetTalents('npc:TestSector/tacita', owner.entityId);
    expect(payloads(recorded.sent, 'entity').filter(({ kind }) => kind === 'summon')).toHaveLength(1);
    expect(payloads(recorded.sent, 'leave')).toEqual([]);
    expect(coinsOf(space, owner.entityId)).toBe(500);
  });
});

describe('a quest that forbids striking', () => {
  const SALINUS = 'npc:Wastes/salinus';
  /** The Wastes in little: a sturdy nightmare where the Ghost would stand, and Salinus beside where the Mystic stands. */
  const wastes = () =>
    arena({ name: 'Wastes', npcs: [makeNPC('salinus', { x: 10, z: 17 }, {})], monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-warrior' }] });

  it('is kept by the server against an ability as against a swing', () => {
    const held: ActiveQuest = { questId: 'follow-no-water', progress: [0] };
    for (const [active, spent] of [
      [[], 16],
      [[held], 0],
    ] as const) {
      const { space } = arena();
      const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
        character: { progression: progression('fighter', { strike: 1, cleave: 1 }), quests: { ...NO_QUESTS, active: [...active] } },
        inventory: wearing(CUDGEL),
      });
      space.handleUseAbility('cleave', fighter.entityId);
      expect(100 - energyOf(space, fighter.entityId).spiritCurrent).toBe(spent);
    }
  });

  it.each([
    ['their Creeping Dark ends', 'mystic-shadow', 'creeping-dark'],
    ['their Shade comes back to them and strikes no more', 'mystic-summoner', 'call-shade'],
  ] as const)('stops what still harms for a dreamer who takes it on: %s', (_label, spec, abilityId) => {
    const world = wastes();
    const { sent, outbox } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, { x: 10, z: 16 }, 'mystic', {
      character: { ...onPath('mystic', spec, { weaken: 1 }, ['weaken']), quests: { ...NO_QUESTS, done: ['the-traveler-who-is-not-there'] } },
      inventory: wearing(WAND),
      outbox,
    });
    world.space.handleTarget(GHOST, entityId);
    for (const used of [abilityId, 'weaken'] as const) {
      world.space.handleUseAbility(used, entityId);
      world.clock.ms += 1000;
    }
    const harms = (from: number): number =>
      sent.slice(from).filter((message) => message.tag === 'landed' || (message.tag === 'blow' && message.payload.attackerId !== GHOST)).length;
    world.steps(80);
    expect(harms(0)).toBeGreaterThan(0);
    world.space.handleAcceptQuest(SALINUS, 'follow-no-water', entityId);
    expect(characterOf(world.space, entityId).quests.active).toHaveLength(1);
    const from = sent.length;
    world.steps(100);
    expect(harms(from)).toBe(0);
  });
});
