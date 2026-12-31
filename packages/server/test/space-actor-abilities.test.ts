import { describe, expect, it } from 'vitest';
import { ABILITIES, OUTDOOR_SPACE_ID, SOMNIO_CONSTANTS, distance, headingFromCardinal, monsterKind } from '@somnio/core';
import type { Character, Point } from '@somnio/core';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  FULL_VIGIL,
  GHOST,
  GHOST_AT,
  arena,
  attackGhost,
  characterOf,
  coinsLying,
  energy,
  energyOf,
  face,
  progression,
  payloads,
  runSwings,
  setWorn,
  strikeAndLeave,
  wearing,
} from './support/combat.ts';
import { collectMessages, entityMoves, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeMonsterSpawn, makeSectorLine, makeWorld } from './support/sectorFactory.ts';

/** A Fighter who has learned Brace, which braces them for 4 s at rank 1, and Lunge. */
const BRACER: Partial<Character> = { progression: progression('fighter', { strike: 2, guard: 1, brace: 1, lunge: 1 }) };

describe('using an ability', () => {
  it('spends its cost, starts its cooldown and the global one, shows it to everyone who sees the user, and does its deed', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    const bob = attachPlayer(space, { x: 8, z: 5 }, 'bob');
    space.handleUseAbility('brace', alice.entityId);

    expect(energyOf(space, alice.entityId).spiritCurrent).toBe(85);
    const mine = await collectMessages(alice.outbox);
    expect(payloads(mine, 'ability')).toEqual([{ entityId: alice.entityId, abilityId: 'brace' }]);
    expect(payloads(mine, 'cooldowns')).toEqual([
      { globalSeconds: 0, cooldowns: [] },
      { globalSeconds: 0.75, cooldowns: [{ abilityId: 'brace', seconds: 15 }] },
    ]);
    expect(payloads(mine, 'effects')).toEqual([{ entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] }]);
    const seen = await collectMessages(bob.outbox);
    expect(payloads(seen, 'ability')).toEqual([{ entityId: alice.entityId, abilityId: 'brace' }]);
    expect(payloads(seen, 'cooldowns')).toEqual([{ globalSeconds: 0, cooldowns: [] }]);
    expect(payloads(seen, 'effects')).toEqual([{ entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] }]);
  });

  it('is refused within its own cooldown, spending nothing, and taken once it is over', async () => {
    const { clock, space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    space.handleUseAbility('brace', alice.entityId);
    clock.ms += 14_999;
    space.handleUseAbility('brace', alice.entityId);
    expect(energyOf(space, alice.entityId).spiritCurrent).toBe(85);
    clock.ms += 1;
    space.handleUseAbility('brace', alice.entityId);
    expect(energyOf(space, alice.entityId).spiritCurrent).toBe(70);
    expect(payloads(await collectMessages(alice.outbox), 'ability')).toHaveLength(2);
  });

  it.each([
    ['an ability no one knows', 'fireball', BRACER],
    ['an ability the dreamer has not learned', 'brace', { progression: progression('fighter', { strike: 1 }) }],
  ])('is refused for %s, spending nothing and showing nothing', async (_label, abilityId, character) => {
    const { space } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character });
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility(abilityId, alice.entityId);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(100);
    const mine = await collectMessages(alice.outbox);
    expect(payloads(mine, 'ability')).toEqual([]);
    expect(payloads(mine, 'cooldowns')).toHaveLength(1);
  });

  it('ends its effect when the time is up, telling the holder', async () => {
    const { clock, space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    space.handleUseAbility('brace', alice.entityId);
    clock.ms += 3999;
    space.step(0);
    clock.ms += 1;
    space.step(0);
    expect(payloads(await collectMessages(alice.outbox), 'effects')).toEqual([
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] },
      { entityId: alice.entityId, effects: [] },
    ]);
  });
});

describe('slot 1 beside the abilities', () => {
  const blows = async (outbox: Parameters<typeof collectMessages>[0], attackerId: string) =>
    payloads(await collectMessages(outbox), 'blow').filter((blow) => blow.attackerId === attackerId);

  it('swings within the global cooldown an ability started', async () => {
    const { space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: BRACER });
    space.handleUseAbility('brace', alice.entityId);
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(await blows(alice.outbox, alice.entityId)).toHaveLength(1);
  });

  it('starts no global cooldown with its swing', () => {
    const { space, dice } = arena();
    dice.hit = false;
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: BRACER });
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(energyOf(space, alice.entityId).balanceCurrent).toBe(92);
    space.handleUseAbility('brace', alice.entityId);
    expect(energyOf(space, alice.entityId)).toMatchObject({ balanceCurrent: 92, spiritCurrent: 85 });
  });
});

describe('effects shown to others', () => {
  it('reach every dreamer who sees the holder on every change, and a dreamer at once on targeting the holder', async () => {
    const { clock, space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    const bob = attachPlayer(space, { x: 8, z: 5 }, 'bob');
    const carol = attachPlayer(space, { x: 5, z: 8 }, 'carol');
    space.handleUseAbility('brace', alice.entityId);
    clock.ms += 1000;
    space.handleTarget(alice.entityId, bob.entityId);
    space.handleTarget(alice.entityId, bob.entityId);
    clock.ms += 3000;
    space.step(0);
    expect(payloads(await collectMessages(bob.outbox), 'effects')).toEqual([
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] },
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 3 }] },
      { entityId: alice.entityId, effects: [] },
    ]);
    expect(payloads(await collectMessages(carol.outbox), 'effects')).toEqual([
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] },
      { entityId: alice.entityId, effects: [] },
    ]);
  });

  it('reach a dreamer coming into view of the holder after its entity, as they join and as they step into a sector that sees it', async () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()), OUTDOOR_SPACE_ID);
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    space.handleUseAbility('brace', alice.entityId);
    const braced = { tag: 'effects', payload: { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] } };
    const joiner = await collectMessages(attachPlayer(space, { x: 30, z: 5 }, 'joiner').outbox);
    const entity = joiner.findIndex((message) => message.tag === 'entity' && message.payload.id === alice.entityId);
    expect(joiner.slice(entity + 1, entity + 2)).toEqual([braced]);
    const walker = recordingOutbox();
    const walkerId = attachPlayer(space, { x: 41, z: 5 }, 'walker', { outbox: walker.outbox }).entityId;
    expect(payloads(walker.sent, 'effects')).toEqual([]);
    space.handleMove({ x: 39.5, z: 5, facing: 270, gait: 'walk', placementRevision: 0 }, walkerId);
    expect(payloads(walker.sent, 'effects')).toEqual([braced.payload]);
  });

  it("reach a dreamer at once for each target they choose, the holder's going on while they see it", async () => {
    const { clock, space } = arena();
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    const bob = attachPlayer(space, { x: 8, z: 5 }, 'bob');
    space.handleUseAbility('brace', alice.entityId);
    space.handleTarget(alice.entityId, bob.entityId);
    space.handleTarget(GHOST, bob.entityId);
    clock.ms += 4000;
    space.step(0);
    expect(payloads(await collectMessages(bob.outbox), 'effects')).toEqual([
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] },
      { entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 4 }] },
      { entityId: GHOST, effects: [] },
      { entityId: alice.entityId, effects: [] },
    ]);
  });
});

/** A Ghost strikes for 9 health and 5 balance; braced, the 4.5 that reaches the dreamer is taken whole, as 5. */
describe('a strike on a braced dreamer', () => {
  it('takes half its harm, as a whole number through the real codec', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: BRACER });
    space.handleUseAbility('brace', alice.entityId);
    steps(1);
    expect(energyOf(space, alice.entityId)).toMatchObject({ healthCurrent: 95, balanceCurrent: 95 });
    expect(payloads(await collectMessages(alice.outbox), 'energy').at(-1)).toMatchObject({ healthCurrent: 95, balanceCurrent: 95 });
  });

  it('falls the dreamer it takes to none, switching slot 1 off', async () => {
    const { space, steps } = arena();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { ...BRACER, energy: energy({ healthCurrent: 5 }) } });
    space.handleUseAbility('brace', alice.entityId);
    attackGhost(space, alice.entityId);
    steps(1);
    expect(space.isFallen(alice.entityId)).toBe(true);
    steps(40);
    const swings = payloads(await collectMessages(alice.outbox), 'blow').filter((blow) => blow.attackerId === alice.entityId);
    // The swing in the step she fell in, and none after.
    expect(swings).toHaveLength(1);
  });
});

describe('Brace', () => {
  it('shows a braced dreamer reported running at a jog to everyone else', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER });
    const bob = attachPlayer(space, { x: 15, z: 15 }, 'bob');
    space.handleUseAbility('brace', alice.entityId);
    space.handleMove({ x: 5, z: 7, facing: 0, gait: 'run', placementRevision: 0 }, alice.entityId);
    space.flushMoves();
    expect(entityMoves(await collectMessages(bob.outbox))).toEqual([{ id: alice.entityId, x: 5, z: 7, facing: 0, gait: 'jog' }]);
  });
});

describe('Cleave', () => {
  /** In front of a Fighter at `BESIDE_GHOST` facing north, beside the Ghost there; and behind them. */
  const BESIDE: Point = { x: 10.6, z: 10.3 };
  const BEHIND: Point = { x: 10, z: 11.4 };

  it('swings at every nightmare in the swing arc, for its share of the swing, and at none behind', async () => {
    const spawns = [GHOST_AT, BESIDE, BEHIND].map((at, index) => ({ ...makeMonsterSpawn(at), id: `spawn-${index + 1}` }));
    const { space, steps } = arena({ monsterSpawns: spawns });
    // Each landed cudgel swing takes 11, and Cleave's first rank 2.4 times it: 26.4, taken whole as 26.
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 1, cleave: 1 }) },
      inventory: wearing(CUDGEL),
    });
    face(space, fighter.entityId, GHOST_AT);
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('cleave', fighter.entityId);
    expect(energyOf(space, fighter.entityId).spiritCurrent).toBe(84);
    steps(5);
    const messages = await collectMessages(fighter.outbox);
    expect(payloads(messages, 'ability')).toEqual([{ entityId: fighter.entityId, abilityId: 'cleave' }]);
    expect(payloads(messages, 'blow').filter((blow) => blow.attackerId === fighter.entityId)).toEqual([
      { attackerId: fighter.entityId, targetId: GHOST, hit: true, amount: 26 },
      { attackerId: fighter.entityId, targetId: 'monster:2', hit: true, amount: 26 },
    ]);
    expect(payloads(messages, 'vitals').at(-1)).toEqual({ entityId: GHOST, health: 0.57 });
  });
});

describe('Rally', () => {
  it("gives balance back to every standing dreamer within a said line's reach, the Fighter included, up to each maximum, for Spirit", () => {
    const { space } = arena({}, { ghost: false });
    const tired = { energy: energy({ balanceCurrent: 50 }) };
    const fighter = attachPlayer(space, { x: 5, z: 5 }, 'fighter', {
      character: { ...tired, progression: progression('fighter', { 'balance-recovery': 1, rally: 1 }) },
    });
    const near = attachPlayer(space, { x: 5, z: 16.9 }, 'near', { character: tired });
    const far = attachPlayer(space, { x: 5, z: 17.1 }, 'far', { character: tired });
    const fallen = attachPlayer(space, { x: 6, z: 5 }, 'fallen', { character: { energy: energy({ healthCurrent: 0, balanceCurrent: 50 }) } });
    const rested = attachPlayer(space, { x: 4, z: 5 }, 'rested', { character: { energy: energy({ balanceCurrent: 95 }) } });
    space.handleUseAbility('rally', fighter.entityId);
    expect([fighter, near, far, fallen, rested].map((slot) => energyOf(space, slot.entityId).balanceCurrent)).toEqual([70, 70, 50, 50, FULL_VIGIL.balanceMax]);
    expect(energyOf(space, fighter.entityId).spiritCurrent).toBe(100 - ABILITIES.rally.cost);
  });

  it('frees the swings of every dreamer it reaches for 4 s', () => {
    const { clock, space, dice } = arena();
    dice.hit = false;
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { rally: 1 }) },
      inventory: wearing(CUDGEL),
    });
    space.handleUseAbility('rally', fighter.entityId);
    attackGhost(space, fighter.entityId);
    const balance = (): number => energyOf(space, fighter.entityId).balanceCurrent;
    space.step(0);
    expect(balance()).toBe(FULL_VIGIL.balanceMax);
    clock.ms += 3000;
    space.step(0);
    expect(balance()).toBe(FULL_VIGIL.balanceMax);
    clock.ms += 1100;
    space.step(0);
    expect(balance()).toBe(FULL_VIGIL.balanceMax - 18);
  });

  it('spares the swings it frees the stumble, which a short swing makes once it ends', () => {
    const { clock, space, dice } = arena();
    dice.hit = false;
    const { outbox, sent } = recordingOutbox();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { rally: 1 }), energy: energy({ balanceCurrent: 0 }) },
      inventory: wearing({ ...CUDGEL, baseId: 'war-axe' }),
      outbox,
    });
    const stumbles = (): number =>
      payloads(sent, 'effects').filter(({ entityId, effects }) => entityId === fighter.entityId && effects.some(({ effectId }) => effectId === 'stumbling'))
        .length;
    space.handleUseAbility('rally', fighter.entityId);
    attackGhost(space, fighter.entityId);
    // Rally gives back 20, short of the War Axe's 36.
    space.step(0);
    expect([energyOf(space, fighter.entityId).balanceCurrent, stumbles()]).toEqual([20, 0]);
    clock.ms += 4100;
    space.step(0);
    expect(stumbles()).toBe(1);
  });

  it('counts the Fighter among those who fought each nightmare a dreamer it reaches fights, so they share it from beyond the share radius', async () => {
    const { clock, space } = arena();
    const bob = attachPlayer(space, BESIDE_GHOST, 'bob', { character: { progression: progression('fighter', { strike: 5 }) }, inventory: wearing(CUDGEL) });
    // 6.5 m from the Ghost, beyond its notice and the share radius.
    const alice = attachPlayer(space, { x: 10, z: 16.5 }, 'alice', { character: { progression: progression('fighter', { rally: 1 }) } });
    attackGhost(space, bob.entityId);
    space.step(0);
    space.handleUseAbility('rally', alice.entityId);
    clock.ms += 1000;
    runSwings({ space, clock }, 2);
    expect(coinsLying(await collectMessages(alice.outbox))).toBe(monsterKind('ghost').bounty / 2);
  });
});

describe('Lunge', () => {
  const LUNGER: Partial<Character> = { progression: progression('fighter', { strike: 2, lunge: 1 }) };
  const STEP_MS = 100;
  /** Where the leap ends, in contact with the Ghost, and where it starts, as far off as Lunge reaches. */
  const CONTACT: Point = { x: GHOST_AT.x, z: GHOST_AT.z - 0.6 };
  const LUNGE_FROM: Point = { x: GHOST_AT.x, z: CONTACT.z - ABILITIES.lunge.range };

  /**
   * Reports a straight line from where the dreamer stands to `to` at `metersPerSecond`, every 100 ms,
   * as their client does, at the placement revision their client last applied.
   */
  function travel(
    space: SpaceActor,
    clock: { ms: number },
    entityId: string,
    to: Point,
    metersPerSecond: number,
    gait: 'run' | 'jog',
    placementRevision = 0,
  ): void {
    const from = characterOf(space, entityId).position;
    const length = distance(from, to);
    const reports = Math.ceil(length / ((metersPerSecond * STEP_MS) / 1000));
    for (let index = 1; index <= reports; index += 1) {
      clock.ms += STEP_MS;
      const along = index / reports;
      space.handleMove(
        { x: from.x + (to.x - from.x) * along, z: from.z + (to.z - from.z) * along, facing: headingFromCardinal('south'), gait, placementRevision },
        entityId,
      );
      space.step(STEP_MS / 1000);
    }
  }

  /** Lunges at the Ghost and leaps to contact with it at the leap's own speed, the whole of Lunge's reach. */
  function lungeAtGhost(space: SpaceActor, clock: { ms: number }, entityId: string, placementRevision = 0): void {
    space.handleTarget(GHOST, entityId);
    space.handleUseAbility('lunge', entityId);
    travel(space, clock, entityId, CONTACT, ABILITIES.lunge.does.metersPerSecond, 'jog', placementRevision);
  }

  it('leaps right after a sustained run with no correction', async () => {
    const { clock, space } = arena();
    const fighter = attachPlayer(space, { x: 1, z: 2 }, 'fighter', { character: LUNGER });
    travel(space, clock, fighter.entityId, { x: 18, z: 2 }, 3, 'run');
    travel(space, clock, fighter.entityId, LUNGE_FROM, 3, 'run');
    lungeAtGhost(space, clock, fighter.entityId);
    const messages = await collectMessages(fighter.outbox);
    expect(payloads(messages, 'ability')).toEqual([{ entityId: fighter.entityId, abilityId: 'lunge', targetId: GHOST }]);
    expect(payloads(messages, 'correction')).toEqual([]);
    expect(characterOf(space, fighter.entityId).position).toEqual(CONTACT);
  });

  it('leaps right after a door with no correction', async () => {
    const { clock, space } = arena();
    const fighter = attachPlayer(space, { x: 1, z: 2 }, 'fighter', { character: LUNGER });
    travel(space, clock, fighter.entityId, { x: 18, z: 2 }, 3, 'run');
    // The door's arrival: out of the space and back into it, as a transfer detaches and attaches.
    const { checkpoint, transient } = space.handOver(fighter.entityId, false)!;
    space.attach({ ...checkpoint.character, position: LUNGE_FROM }, checkpoint.inventory, fighter.outbox, 0, 'en', transient);
    lungeAtGhost(space, clock, fighter.entityId, transient.placementRevision);
    const messages = await collectMessages(fighter.outbox);
    expect(payloads(messages, 'ability')).toHaveLength(1);
    expect(payloads(messages, 'correction')).toEqual([]);
    expect(characterOf(space, fighter.entityId).position).toEqual(CONTACT);
  });

  it('refuses a Lunge whose leap a wall cuts off, spending nothing', async () => {
    const { space } = arena({ blockers: [{ id: 'wall', x: GHOST_AT.x - 2, z: CONTACT.z - 3, width: 4, depth: 0.2, yaw: 0 }] });
    const fighter = attachPlayer(space, LUNGE_FROM, 'fighter', { character: { ...LUNGER, energy: energy({ balanceCurrent: 100 }) } });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(payloads(await collectMessages(fighter.outbox), 'ability')).toEqual([]);
    expect(energyOf(space, fighter.entityId).balanceCurrent).toBe(100);
  });

  /** A blocker's side runs beside the leap short of contact by half the path tolerance: a move along the line passes, the leap at the full radius would stop on it. */
  it('refuses a Lunge whose leap grazes a blocker that a move along the same line passes', async () => {
    const graze = SOMNIO_CONSTANTS.playerSlimRadius - SOMNIO_CONSTANTS.pathTolerance / 2;
    const { space } = arena({ blockers: [{ id: 'block', x: GHOST_AT.x + graze, z: LUNGE_FROM.z + 2, width: 1, depth: 1, yaw: 0 }] });
    const fighter = attachPlayer(space, LUNGE_FROM, 'fighter', { character: { ...LUNGER, energy: energy({ balanceCurrent: 100 }) } });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(energyOf(space, fighter.entityId).balanceCurrent).toBe(100);
    space.handleMove({ ...CONTACT, facing: 0, gait: 'run', placementRevision: 0 }, fighter.entityId);
    const sent = await collectMessages(fighter.outbox);
    expect(payloads(sent, 'ability')).toEqual([]);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(characterOf(space, fighter.entityId).position).toEqual(CONTACT);
  });

  it('carries no evaded at a nightmare giving up, which evades only harm and effects', async () => {
    const { space, steps } = arena();
    strikeAndLeave(space, steps);
    const fighter = attachPlayer(space, LUNGE_FROM, 'fighter', { character: LUNGER });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(payloads(await collectMessages(fighter.outbox), 'ability')).toEqual([{ entityId: fighter.entityId, abilityId: 'lunge', targetId: GHOST }]);
  });
});

describe('an ability at its third rank', () => {
  it('Brace holds 6 s', async () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: { progression: progression('fighter', { strike: 1, guard: 1, brace: 3 }) } });
    space.handleUseAbility('brace', alice.entityId);
    expect(payloads(await collectMessages(alice.outbox), 'effects')).toEqual([{ entityId: alice.entityId, effects: [{ effectId: 'braced', seconds: 6 }] }]);
  });

  it('Lunge cools down in 6 s', async () => {
    const { space } = arena();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', { character: { progression: progression('fighter', { strike: 2, lunge: 3 }) } });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(payloads(await collectMessages(fighter.outbox), 'cooldowns').at(-1)).toEqual({
      globalSeconds: 0.75,
      cooldowns: [{ abilityId: 'lunge', seconds: 6 }],
    });
  });

  it('Rally gives back 40', () => {
    const { space } = arena({}, { ghost: false });
    const tired = { energy: energy({ balanceCurrent: 50 }) };
    const fighter = attachPlayer(space, { x: 5, z: 5 }, 'fighter', {
      character: { ...tired, progression: progression('fighter', { 'balance-recovery': 1, rally: 3 }) },
    });
    const near = attachPlayer(space, { x: 5, z: 8 }, 'near', { character: tired });
    space.handleUseAbility('rally', fighter.entityId);
    expect([fighter, near].map((slot) => energyOf(space, slot.entityId).balanceCurrent)).toEqual([90, 90]);
  });

  it("Cleave takes three times the swing's damage", async () => {
    const { space, steps } = arena();
    // A landed cudgel swing takes 11, and Cleave's third rank three times it, 33.
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 1, cleave: 3 }) },
      inventory: wearing(CUDGEL),
    });
    face(space, fighter.entityId, GHOST_AT);
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('cleave', fighter.entityId);
    steps(5);
    expect(payloads(await collectMessages(fighter.outbox), 'vitals').at(-1)).toEqual({ entityId: GHOST, health: 0.45 });
  });
});

describe("the Crypt Warden, the Fighters' set at tier 3", () => {
  it.each([
    // A landed cudgel swing's 11 at Cleave's first rank, 26.4, taken whole as 26 of a Boar's 380.
    ['no set', undefined, 0.93],
    // The two pieces' 14 Damage make the swing 25 and Cleave's share 60, and a fifth harder, 72.
    ['two pieces', 'fighter', 0.81],
  ] as const)('strikes each nightmare with Cleave by its share of the swing: %s', async (_label, line, health) => {
    // A Boar, which outlasts the Cleave at either.
    const { space, steps } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'boar' }] });
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 1, cleave: 1 }) },
      inventory: wearing(CUDGEL, ...setWorn(2, line)),
    });
    face(space, fighter.entityId, GHOST_AT);
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('cleave', fighter.entityId);
    steps(5);
    expect(payloads(await collectMessages(fighter.outbox), 'vitals').at(-1)).toEqual({ entityId: GHOST, health });
  });

  it.each([
    ['no set', undefined, 4],
    ['four pieces', 'fighter', 6],
  ] as const)('holds Brace for its seconds: %s', async (_label, line, seconds) => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { character: BRACER, inventory: wearing(...setWorn(4, line)) });
    space.handleUseAbility('brace', alice.entityId);
    expect(payloads(await collectMessages(alice.outbox), 'effects')).toEqual([{ entityId: alice.entityId, effects: [{ effectId: 'braced', seconds }] }]);
  });

  it.each([
    // Lunge's 12 spent from 100.
    ['no set', undefined, 10, 88],
    // A third shorter, and half the 12 spent.
    ['six pieces', 'fighter', 20 / 3, 94],
  ] as const)('cools Lunge down and halves its Spirit: %s', async (_label, line, seconds, spirit) => {
    const { space } = arena();
    const fighter = attachPlayer(space, BESIDE_GHOST, 'fighter', {
      character: { progression: progression('fighter', { strike: 2, lunge: 1 }) },
      inventory: wearing(...setWorn(6, line)),
    });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    const messages = await collectMessages(fighter.outbox);
    const [cooldown] = payloads(messages, 'cooldowns').at(-1)!.cooldowns;
    expect(cooldown!.abilityId).toBe('lunge');
    expect(cooldown!.seconds).toBeCloseTo(seconds, 9);
    expect(energyOf(space, fighter.entityId).spiritCurrent).toBe(spirit);
  });
});
