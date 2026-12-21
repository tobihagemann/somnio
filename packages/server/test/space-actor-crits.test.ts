import { describe, expect, it } from 'vitest';
import { SPEC_GRANTS } from '@somnio/core';
import type { AbilityId, Character, Item, MonsterKindId, TalentId } from '@somnio/core';
import type { Role, Spec } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  WAND,
  arena,
  attackGhost,
  carrying,
  energy,
  engage,
  face,
  payloads,
  progression,
  wearing,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeMonsterSpawn } from './support/sectorFactory.ts';

/** Far enough from the Ghost that it notices no one there, inside the sector everyone sees. */
const WATCHING = { x: 2, z: 2 };
const SWORD = { id: '00000000-0000-7000-8000-000000000041', ...common('sword') };
const DAGGER = { id: '00000000-0000-7000-8000-000000000042', ...common('dagger') };
const SHIELD = { id: '00000000-0000-7000-8000-000000000043', ...common('shield') };

function onPath(role: Role, spec: Spec, held: Partial<Record<TalentId, number>> = {}, abilities: AbilityId[] = [], level = 10): Partial<Character> {
  const bar = [...SPEC_GRANTS[spec].abilities, ...abilities];
  return { progression: progression(role, held, { level, spec, bars: { [spec]: [0, 1, 2, 3, 4].map((place) => bar[place]) } }) };
}

function arenaOf(kind: MonsterKindId) {
  return arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind }] });
}

describe('a critical strike', () => {
  it("lands a dreamer's swing twice over, told with what landed to the striker alone, while a watcher sees the blow as ever", () => {
    const { space, dice } = arena();
    dice.crit = 0;
    const striker = recordingOutbox();
    const watcher = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(CUDGEL), outbox: striker.outbox });
    attachPlayer(space, WATCHING, 'watcher', { outbox: watcher.outbox });
    attackGhost(space, alice.entityId);
    space.step(0);
    const struck = { attackerId: alice.entityId, targetId: GHOST, hit: true };
    expect(payloads(striker.sent, 'blow').filter(({ attackerId }) => attackerId === alice.entityId)).toEqual([{ ...struck, amount: 16, crit: true }]);
    expect(payloads(watcher.sent, 'blow').filter(({ attackerId }) => attackerId === alice.entityId)).toEqual([struck]);
  });

  /** A Ghost stands at level 2 and every dreamer here at level 1, so its strike is critical at 5.2 in 100. */
  it.each([
    ['a swing under its 5 in 100', 0.04, {}, wearing(CUDGEL), 16],
    ['a swing over it', 0.06, {}, wearing(CUDGEL), 8],
    ['a swing under Keen Eye 3', 0.07, { 'keen-eye': 3 }, wearing(CUDGEL), 16],
    ['a swing under gloves of Precision 4', 0.08, {}, wearing(CUDGEL, { id: '00000000-0000-7000-8000-000000000044', ...preciseGloves(4) }), 16],
  ] as const)('comes by its roll: %s', (_label, roll, held, inventory, amount) => {
    const { space, dice } = arena();
    dice.crit = roll;
    const striker = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { progression: progression('fighter', held) }, inventory, outbox: striker.outbox });
    attackGhost(space, alice.entityId);
    space.step(0);
    expect(payloads(striker.sent, 'blow').find(({ attackerId }) => attackerId === alice.entityId)?.amount).toBe(amount);
  });

  it.each([
    ['under its 5.2 in 100', 0.05, 1, 18],
    ['over it', 0.06, 100, 9],
    ['under 25 in 100 more at a dreamer who stumbles', 0.28, 1, 18],
    ['over it at a dreamer who stands firm', 0.28, 100, 9],
  ] as const)("lands a nightmare's strike twice over, told to the dreamer it struck alone: %s", (_label, roll, balanceCurrent, amount) => {
    const { space, dice } = arena();
    dice.crit = roll;
    const struck = recordingOutbox();
    const watcher = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { character: { energy: energy({ balanceCurrent }) }, outbox: struck.outbox });
    attachPlayer(space, WATCHING, 'watcher', { outbox: watcher.outbox });
    // A bare-handed swing costs 8, so one made with 1 Balance is short and stumbles before the Ghost strikes.
    attackGhost(space, alice.entityId);
    space.step(0.05);
    const strike = { attackerId: GHOST, targetId: alice.entityId, hit: true };
    expect(payloads(struck.sent, 'blow').filter(({ attackerId }) => attackerId === GHOST)).toEqual([
      { ...strike, amount, ...(amount === 18 ? { crit: true } : {}) },
    ]);
    expect(payloads(watcher.sent, 'blow').filter(({ attackerId }) => attackerId === GHOST)).toEqual([strike]);
  });

  it('never makes a Ward hold more, and a shield taking part or all of a strike says what it took', () => {
    const { space, dice, steps } = arena();
    const struck = recordingOutbox();
    const mystic = attachPlayer(space, BESIDE_GHOST, 'mystic', {
      character: { progression: progression('mystic', { ward: 1 }) },
      inventory: wearing(WAND),
      outbox: struck.outbox,
    });
    dice.crit = 0;
    space.handleUseAbility('ward', mystic.entityId);
    dice.crit = 1;
    // The Ghost's 9 falls on the Ward's 12, then a critical 18 on the 3 left.
    steps(1);
    dice.crit = 0;
    steps(30);
    expect(payloads(struck.sent, 'blow').filter(({ attackerId }) => attackerId === GHOST)).toEqual([
      { attackerId: GHOST, targetId: mystic.entityId, hit: true, amount: 0, absorbed: 9 },
      { attackerId: GHOST, targetId: mystic.entityId, hit: true, amount: 15, absorbed: 3, crit: true },
    ]);
  });

  it('rolls each tick of a harm over time on its own, telling the caster each', () => {
    const { space, dice, clock, steps } = arenaOf('hive-guard');
    dice.hit = false;
    const caster = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', {
      character: onPath('mystic', 'mystic-shadow', {}, [], 1),
      inventory: wearing(WAND),
      outbox: caster.outbox,
    });
    space.handleTarget(GHOST, alice.entityId);
    space.handleUseAbility('creeping-dark', alice.entityId);
    // Critical in every second second of the clock.
    steps(100, () => {
      dice.crit = Math.floor(clock.ms / 1000) % 2;
    });
    const ticks = payloads(caster.sent, 'landed').filter(({ targetId }) => targetId === GHOST);
    expect(new Set(ticks.map(({ amount, crit }) => `${amount}${crit === true ? ' critical' : ''}`))).toEqual(new Set(['26', '52 critical']));
  });

  it('makes a heal half again, told to the Healer and the dreamer mended alone, a Healer of Welling Light under it more often', () => {
    for (const [held, crit] of [
      [{}, false],
      [{ 'welling-light': 2 }, true],
    ] as const) {
      const { space, dice, steps } = arena({}, { ghost: false });
      dice.crit = 0.06;
      const outboxes = [recordingOutbox(), recordingOutbox(), recordingOutbox()] as const;
      const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
        character: { progression: progression('healer', { touch: 1, ...held }) },
        inventory: wearing(MOONSTONE),
        outbox: outboxes[0].outbox,
      });
      const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob', { character: { energy: energy({ healthCurrent: 50 }) }, outbox: outboxes[1].outbox });
      attachPlayer(space, WATCHING, 'watcher', { outbox: outboxes[2].outbox });
      engage(space, bob.entityId, healer.entityId);
      steps(1);
      const told = crit ? { targetId: bob.entityId, amount: 15, crit: true } : { targetId: bob.entityId, amount: 10 };
      expect(
        outboxes.map(({ sent }) => payloads(sent, 'mend')),
        `crit ${crit}`,
      ).toEqual([[told], [told], [{ targetId: bob.entityId }]]);
    }
  });

  it.each([
    ['each tick of a Renewal', 'renewal', { renewal: 1 }],
    ['Deep Mend', 'deep-mend', { 'deep-mend': 1 }],
  ] as const)('makes %s critical as it heals, as a touch is', (_, abilityId, held) => {
    const { space, dice, steps } = arena({}, { ghost: false });
    dice.crit = 0;
    const recorded = recordingOutbox();
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      character: { progression: progression('healer', { touch: 1, ...held }) },
      inventory: wearing(MOONSTONE),
      outbox: recorded.outbox,
    });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob', { character: { energy: energy({ healthCurrent: 20 }) } });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility(abilityId, healer.entityId);
    steps(80);
    const heals = payloads(recorded.sent, 'landed').filter(({ kind }) => kind === 'heal');
    expect(heals.length).toBeGreaterThan(0);
    expect(heals.every(({ crit }) => crit === true)).toBe(true);
  });

  it('tells the Healer and the dreamer of each tick of a Renewal by a landed frame, and no one else', () => {
    const { space, steps } = arena({}, { ghost: false });
    const outboxes = [recordingOutbox(), recordingOutbox(), recordingOutbox()] as const;
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      character: { progression: progression('healer', { touch: 1, renewal: 1 }) },
      inventory: wearing(MOONSTONE),
      outbox: outboxes[0].outbox,
    });
    const bob = attachPlayer(space, { x: 6, z: 5 }, 'bob', { character: { energy: energy({ healthCurrent: 50 }) }, outbox: outboxes[1].outbox });
    attachPlayer(space, WATCHING, 'watcher', { outbox: outboxes[2].outbox });
    space.handleTarget(bob.entityId, healer.entityId);
    space.handleUseAbility('renewal', healer.entityId);
    steps(41);
    const ticks = outboxes.map(({ sent }) => payloads(sent, 'landed'));
    expect(ticks[0]).toEqual([
      { targetId: bob.entityId, kind: 'heal', amount: 2 },
      { targetId: bob.entityId, kind: 'heal', amount: 3 },
    ]);
    expect(ticks[1]).toEqual(ticks[0]);
    expect(ticks[2]).toEqual([]);
  });

  it('makes a Dream-Bolt at a bound nightmare critical more often by No Escape, past the cap, told to its caster alone as it lands', () => {
    for (const bind of [false, true]) {
      const { space, dice, clock, steps } = arenaOf('hive-guard');
      dice.hit = false;
      dice.crit = 0.15;
      const caster = recordingOutbox();
      const watcher = recordingOutbox();
      const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', {
        character: { progression: progression('mystic', { 'dream-bolt': 1, weaken: 1, bind: 1, 'no-escape': 1 }) },
        inventory: wearing(WAND),
        outbox: caster.outbox,
      });
      attachPlayer(space, WATCHING, 'watcher', { outbox: watcher.outbox });
      space.handleTarget(GHOST, alice.entityId);
      if (bind) {
        space.handleUseAbility('bind', alice.entityId);
        clock.ms += 1500;
      }
      space.handleUseAbility('dream-bolt', alice.entityId);
      steps(40);
      const bolt = bind ? { targetId: GHOST, kind: 'harm', amount: 24, crit: true } : { targetId: GHOST, kind: 'harm', amount: 12 };
      expect(payloads(caster.sent, 'landed'), `bound ${bind}`).toEqual([bolt]);
      expect(payloads(watcher.sent, 'landed')).toEqual([]);
    }
  });

  it('comes 10 in 100 more often to a Twinblade of Heat of Battle in a Flurry', () => {
    for (const flurry of [false, true]) {
      const { space, dice } = arena();
      dice.crit = 0.12;
      const striker = recordingOutbox();
      const alice = attachPlayer(space, BESIDE_GHOST, 'alice', {
        character: onPath('fighter', 'fighter-blades', { 'heat-of-battle': 1 }),
        inventory: carrying({ worn: [SWORD, DAGGER], spec: 'fighter-blades' }),
        outbox: striker.outbox,
      });
      face(space, alice.entityId, GHOST_AT);
      if (flurry) space.handleUseAbility('flurry', alice.entityId);
      attackGhost(space, alice.entityId);
      space.step(0);
      const blow = payloads(striker.sent, 'blow').find(({ attackerId }) => attackerId === alice.entityId)!;
      expect(blow.crit, `flurry ${flurry}`).toBe(flurry ? true : undefined);
    }
  });

  it("makes a Moonblade of Moonflare's mend critical too when its Moonstrike is", () => {
    for (const [held, told] of [
      [{}, { amount: 50 }],
      [{ moonflare: 1 }, { amount: 75, crit: true }],
    ] as const) {
      const { space, dice } = arena();
      dice.crit = 0;
      const mended = recordingOutbox();
      const bob = attachPlayer(space, { x: 10, z: 4 }, 'bob', { character: { energy: energy({ healthCurrent: 10 }) }, outbox: mended.outbox });
      const healer = attachPlayer(space, { x: 10, z: 9.3 }, 'healer', {
        character: onPath('healer', 'healer-warden', held, [], 2),
        inventory: wearing(SWORD, MOONSTONE),
      });
      space.handleTarget(GHOST, healer.entityId);
      space.handleUseAbility('moonstrike', healer.entityId);
      expect(payloads(mended.sent, 'mend')).toEqual([{ targetId: bob.entityId, ...told }]);
    }
  });

  it("reads a nightmare's miss at a dreamer behind a shield as blocked", () => {
    const { space, dice } = arena();
    dice.hit = false;
    const struck = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(SHIELD), outbox: struck.outbox });
    face(space, alice.entityId, GHOST_AT);
    space.step(0.05);
    expect(payloads(struck.sent, 'blow')).toEqual([{ attackerId: GHOST, targetId: alice.entityId, hit: false, avoided: 'block' }]);
  });

  /** Joining facing south, she turns her back on the Ghost to her north. */
  it("reads a nightmare's miss from behind a dreamer as a plain miss, shield or not", () => {
    const { space, dice } = arena();
    dice.hit = false;
    const struck = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(SHIELD), outbox: struck.outbox });
    space.step(0.05);
    expect(payloads(struck.sent, 'blow')).toEqual([{ attackerId: GHOST, targetId: alice.entityId, hit: false }]);
  });
});

describe('the threat display', () => {
  it('tells a dreamer where they stand in the mind of the nightmare they target and whom it is after, as that changes', () => {
    const { space, steps } = arena();
    const tank = recordingOutbox();
    const striker = recordingOutbox();
    const bystander = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { inventory: wearing(CUDGEL), outbox: tank.outbox });
    attackGhost(space, alice.entityId);
    steps(1);
    expect(payloads(tank.sent, 'threat')).toEqual([{ monsterId: GHOST, status: 3, targetId: alice.entityId }]);
    // A Fighter of Strike 5 swings for 23 to alice's 8, and takes it from her.
    const bob = attachPlayer(space, { x: 10, z: 9.3 }, 'bob', {
      character: { progression: progression('fighter', { strike: 5 }) },
      inventory: wearing(CUDGEL),
      outbox: striker.outbox,
    });
    const watching = attachPlayer(space, WATCHING, 'bystander', { outbox: bystander.outbox });
    space.handleTarget(alice.entityId, watching.entityId);
    attackGhost(space, bob.entityId);
    steps(1);
    expect(payloads(tank.sent, 'threat').at(-1)).toEqual({ monsterId: GHOST, status: 0, share: 35, targetId: bob.entityId });
    expect(payloads(striker.sent, 'threat').at(-1)).toEqual({ monsterId: GHOST, status: 3, share: 288, targetId: bob.entityId });
    expect(payloads(bystander.sent, 'threat')).toEqual([]);
  });
});

function preciseGloves(value: number): Item {
  return { baseId: 'gloves', tier: 3, rarity: 'uncommon', affixes: [{ affixId: 'crit', value }], requiredLevel: 1 };
}
