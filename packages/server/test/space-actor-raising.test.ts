import { describe, expect, it } from 'vitest';
import { COMBAT, killExperience, monsterKind } from '@somnio/core';
import type { Character, Inventory, ItemInstance, Point } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Energy, SomnioMessage } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import { NO_TRANSIENT } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  FALLEN_BESIDE_GHOST,
  FULL_VIGIL,
  GHOST,
  MOONSTONE,
  STRIKER,
  arena,
  attackGhost,
  carrying,
  characterOf,
  coinsOf,
  energy,
  energyOf,
  engage,
  progression,
  payloads,
  runSwings,
  wearing,
} from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeCharacter, makeMonsterSpawn, makeSectorLine } from './support/sectorFactory.ts';

const HEALER_AT: Point = { x: 5, z: 5 };
/** Within a Moonstone's touch of `HEALER_AT`. */
const TARGET_AT: Point = { x: 5, z: 5.7 };
const HEALER: Partial<Character> = { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) };
const FALLEN: Partial<Character> = { energy: energy({ healthCurrent: 0 }) };

type Arena = ReturnType<typeof arena>;

/**
 * A Ghost at `at` that misses every strike, so the Healer standing nearest it raises in a fight,
 * where Spirit comes back slowly. Only the dreamer it chases is in its fight.
 */
function inAFight(at: Point): Arena {
  const field = arena({ monsterSpawns: [makeMonsterSpawn(at)] });
  field.dice.hit = false;
  return field;
}

/** Steps until the dreamer stands and returns how many steps that took. Mend mends them from the step after. */
function stepsUntilRaised({ space, steps }: Arena, entityId: string): number {
  let count = 0;
  while (space.isFallen(entityId) && count < 200) {
    steps(1);
    count += 1;
  }
  return count;
}

function pair(space: Arena['space'], healer: Partial<Character> = HEALER, target: Partial<Character> = FALLEN, inventory: Inventory = wearing(MOONSTONE)) {
  return {
    healer: attachPlayer(space, HEALER_AT, 'healer', { character: healer, inventory }),
    target: attachPlayer(space, TARGET_AT, 'target', { character: target }),
  };
}

describe('mending', () => {
  it("restores part of the target's health for the Healer's spirit, once per touch interval, until Mend goes off", () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, HEALER, { energy: energy({ healthCurrent: 50 }) });
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(60);
    expect(energyOf(space, healer.entityId).spiritCurrent).toBe(92);
    // A unit recovered by the second's end, and the next mend after it.
    steps(19);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(61);
    steps(2);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(71);
    space.handleEngage(false, healer.entityId);
    steps(22);
    expect(energyOf(space, target.entityId).healthCurrent).toBeLessThan(80);
  });

  it('shows each mend to everyone who sees the mended dreamer, how much it gave to the Healer and the dreamer mended alone', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, HEALER, { energy: energy({ healthCurrent: 50 }) });
    const bystander = attachPlayer(space, { x: 8, z: 8 }, 'bystander');
    engage(space, target.entityId, healer.entityId);
    steps(1);
    for (const player of [healer, target]) expect(payloads(await collectMessages(player.outbox), 'mend')).toEqual([{ targetId: target.entityId, amount: 10 }]);
    expect(payloads(await collectMessages(bystander.outbox), 'mend')).toEqual([{ targetId: target.entityId }]);
  });

  /** The arena is the west of a line of three sectors, so a player in the east sees the mended dreamer's sector and not the Healer's. */
  it("shows a mend to whoever sees the mended dreamer's sector, not the Healer's", async () => {
    const { space, steps } = arena({}, { ghost: false, sectors: makeSectorLine().slice(1) });
    const healer = attachPlayer(space, { x: 19.7, z: 10 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const target = attachPlayer(space, { x: 20.3, z: 10 }, 'target', { character: { energy: energy({ healthCurrent: 50 }) } });
    const east = attachPlayer(space, { x: 45, z: 10 }, 'east');
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(payloads(await collectMessages(east.outbox), 'mend')).toEqual([{ targetId: target.entityId }]);
  });

  it('switches Mend off at a target that is not there, and mends no one', () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, { ...HEALER, energy: energy({ healthCurrent: 50 }) }, { energy: energy({ healthCurrent: 50 }) });
    engage(space, target.entityId, healer.entityId);
    space.handleTarget('nobody', healer.entityId);
    space.handleTarget(target.entityId, healer.entityId);
    steps(1);
    expect([healer, target].map((player) => energyOf(space, player.entityId).healthCurrent)).toEqual([50, 50]);
  });

  it('mends a Healer who targets themselves once per touch interval, and shows it, keeping Mend on from the dreamer before', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, { ...HEALER, energy: energy({ healthCurrent: 50 }) }, { energy: energy({ healthCurrent: 50 }) });
    engage(space, target.entityId, healer.entityId);
    engage(space, healer.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, healer.entityId)).toMatchObject({ healthCurrent: 60, spiritCurrent: 92 });
    expect(energyOf(space, target.entityId).healthCurrent).toBe(50);
    steps(19);
    expect(energyOf(space, healer.entityId).healthCurrent).toBe(61);
    steps(2);
    expect(energyOf(space, healer.entityId).healthCurrent).toBe(71);
    expect(payloads(await collectMessages(healer.outbox), 'mend')).toEqual([
      { targetId: healer.entityId, amount: 10 },
      { targetId: healer.entityId, amount: 10 },
    ]);
  });

  it('refuses Mend to a Healer who targets themselves with the Moonstone put away', () => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, HEALER_AT, 'healer', {
      character: { ...HEALER, energy: energy({ healthCurrent: 50 }) },
      inventory: carrying({ bag: [MOONSTONE] }),
    });
    engage(space, healer.entityId, healer.entityId);
    steps(22);
    // Only the unit recovered meanwhile.
    expect(energyOf(space, healer.entityId)).toMatchObject({ healthCurrent: 51, spiritCurrent: FULL_VIGIL.spiritMax });
  });

  it('mends more with Depth, and no further than full', () => {
    const { space, steps } = arena({}, { ghost: false });
    const deep = { progression: progression('healer', { touch: 1, depth: 2 }) };
    const { healer, target } = pair(space, deep, { energy: energy({ healthCurrent: 85 }) });
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(FULL_VIGIL.healthMax);
  });

  it('mends more by the mend depth of what the Healer wears', () => {
    const { space, steps } = arena({}, { ghost: false });
    const gloves: ItemInstance = {
      id: '00000000-0000-7000-8000-000000000031',
      ...common('gloves'),
      rarity: 'uncommon',
      affixes: [{ affixId: 'mend-depth', value: 3 }],
    };
    const { healer, target } = pair(space, HEALER, { energy: energy({ healthCurrent: 50 }) }, wearing(MOONSTONE, gloves));
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(63);
  });

  it.each<[string, Partial<Character>, Inventory, Partial<Energy>]>([
    ['from anyone but a Healer', { progression: progression('fighter', { strike: 1 }) }, wearing(MOONSTONE), {}],
    ['from a Healer with the Moonstone put away', HEALER, carrying({ bag: [MOONSTONE] }), {}],
    [
      'from a Healer with the Moonstone in the main hand, which holds it nowhere but the off hand',
      HEALER,
      { coins: 0, equipped: { mainHand: MOONSTONE }, bag: [] },
      {},
    ],
    ['from a Healer with too little spirit', { ...HEALER, energy: energy({ spiritCurrent: 7 }) }, wearing(MOONSTONE), {}],
    ['for a dreamer at full health', HEALER, wearing(MOONSTONE), FULL_VIGIL],
  ])('does nothing %s', async (_label, healerCharacter, inventory, targetEnergy) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, healerCharacter, { energy: energy({ healthCurrent: 50, ...targetEnergy }) }, inventory);
    const before = [energyOf(space, healer.entityId), energyOf(space, target.entityId)];
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect([energyOf(space, healer.entityId), energyOf(space, target.entityId)]).toEqual(before);
    expect(payloads(await collectMessages(target.outbox), 'mend')).toEqual([]);
  });

  it.each([
    [1, 3, 60],
    [1, 3.05, 50],
    [2, 4, 60],
    [2, 4.05, 50],
    [3, 5, 60],
    [3, 5.05, 50],
  ])('mends a standing dreamer, with Touch at rank %i, %f m away, center to center, to %i health', (touch, apart, health) => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, HEALER_AT, 'healer', { character: { progression: progression('healer', { touch }) }, inventory: wearing(MOONSTONE) });
    const target = attachPlayer(space, { x: HEALER_AT.x, z: HEALER_AT.z + apart }, 'target', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(health);
  });

  it("waits while spirit is short, staying on, and mends once it has recovered a mend's worth", () => {
    const { space, steps } = arena({}, { ghost: false });
    const short = { ...HEALER, energy: energy({ spiritCurrent: COMBAT.mend.spiritCost - 1 }) };
    const { healer, target } = pair(space, short, { energy: energy({ healthCurrent: 50 }) });
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(50);
    // Outside a fight spirit comes back 10 a second, so the mend's worth is back in the next step.
    steps(1);
    expect(energyOf(space, target.entityId).healthCurrent).toBe(60);
    expect(energyOf(space, healer.entityId).spiritCurrent).toBe(0);
  });
});

describe('raising', () => {
  /** Two more Healers' places within a Moonstone's reach of `TARGET_AT`. */
  const BESIDE_TARGET: Point[] = [
    { x: 5.7, z: 5.7 },
    { x: 4.3, z: 5.7 },
  ];

  function addHealer(space: Arena['space'], at: Point, name: string, character: Partial<Character> = HEALER) {
    return attachPlayer(space, at, name, { character, inventory: wearing(MOONSTONE) });
  }

  /** Who held each raise frame, and how it stood. */
  async function holds(outbox: ConnectionOutbox) {
    return payloads(await collectMessages(outbox), 'raising').map(({ state, healerIds }) => ({ state, healerIds }));
  }

  /** The spirit a Healer's frames show charged. Each frame has one cause, so the falls are the raise's charges and the rises are recovery. */
  function spiritCharged(messages: readonly SomnioMessage[]): number {
    const spirit = payloads(messages, 'energy').map((sent) => sent.spiritCurrent);
    return spirit.reduce((sum, value, index) => sum + Math.max(0, (spirit[index - 1] ?? COMBAT.basePool) - value), 0);
  }

  it.each<[string, Partial<Character>]>([
    ['a Healer who has not learned Drawing Back', { progression: progression('healer', { touch: 3 }) }],
    ['a Healer short of the full spirit cost', { ...HEALER, energy: energy({ spiritCurrent: COMBAT.raise.spiritCost - 1 }) }],
  ])('does not begin for %s', async (_label, healerCharacter) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space, healerCharacter);
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(space.isFallen(target.entityId)).toBe(true);
    expect(payloads(await collectMessages(target.outbox), 'raising')).toEqual([]);
  });

  it('raises the fallen after the raise time for exactly the spirit cost, in whole numbers', async () => {
    const field = arena({}, { ghost: false });
    const { space, steps } = field;
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    steps(119);
    expect(space.isFallen(target.entityId)).toBe(true);
    expect(stepsUntilRaised(field, target.entityId)).toBeLessThanOrEqual(2);
    // A quarter of a Vigil's 103 Health, whole.
    expect(energyOf(space, target.entityId).healthCurrent).toBe(26);

    const raising = { targetId: target.entityId, healerIds: [healer.entityId] };
    // The Moonstone reaches the dreamer again on every step, and takes hold no more.
    expect(payloads(await collectMessages(target.outbox), 'raising')).toEqual([
      { ...raising, state: 'holding', progress: 0, seconds: 6 },
      { ...raising, state: 'done', progress: 1, seconds: 0 },
    ]);
    const messages = await collectMessages(healer.outbox);
    expect(payloads(messages, 'energy').every((sent) => Number.isInteger(sent.spiritCurrent))).toBe(true);
    expect(spiritCharged(messages)).toBe(COMBAT.raise.spiritCost);
  });

  it.each<[number, number, number]>([
    [2, 61, 20],
    [3, 41, 13],
  ])('raises in a share of the time with %i Healers holding on, each paying their share of the spirit', async (count, most, each) => {
    const field = arena({}, { ghost: false });
    const { space } = field;
    const { healer, target } = pair(space);
    const healers = [healer, ...BESIDE_TARGET.slice(0, count - 1).map((at, index) => addHealer(space, at, `other-${index}`))];
    for (const one of healers) engage(space, target.entityId, one.entityId);
    // Within a step of the raise time shared among them.
    const took = stepsUntilRaised(field, target.entityId);
    expect(took).toBeGreaterThanOrEqual(most - 1);
    expect(took).toBeLessThanOrEqual(most);
    const charged = await Promise.all(healers.map(async (one) => spiritCharged(await collectMessages(one.outbox))));
    expect(charged).toEqual(healers.map(() => each));
    expect(charged.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(COMBAT.raise.spiritCost);
  });

  it('lets a second Healer join a raise under way on the next step', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    steps(20);
    engage(space, target.entityId, other.entityId);
    steps(1);
    for (const player of [healer, other]) {
      const [alone, together] = payloads(await collectMessages(player.outbox), 'raising');
      expect(alone).toMatchObject({ healerIds: [healer.entityId], state: 'holding', seconds: 6 });
      expect(together).toMatchObject({ healerIds: [healer.entityId, other.entityId], state: 'holding' });
      expect(together!.progress).toBeCloseTo(1 / 6, 9);
      expect(together!.seconds).toBeCloseTo(2.5, 9);
    }
  });

  it('keeps the progress when one of two Healers steps out of reach, and finishes it at the pace of the one left', async () => {
    const field = arena({}, { ghost: false });
    const { space, steps } = field;
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(20);
    space.handleMove({ x: 5.7, z: 4.7, facing: 0, gait: 'jog', placementRevision: 0 }, other.entityId);
    const rest = stepsUntilRaised(field, target.entityId);
    const raisings = payloads(await collectMessages(target.outbox), 'raising');
    expect(raisings.map(({ state, healerIds }) => ({ state, healerIds }))).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'holding', healerIds: [healer.entityId, other.entityId] },
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'done', healerIds: [healer.entityId] },
    ]);
    expect(raisings[2]!.progress).toBeCloseTo(1 / 3, 9);
    expect(raisings[2]!.seconds).toBeCloseTo(4, 9);
    // The four seconds left, at one Healer's pace.
    expect(rest).toBeGreaterThanOrEqual(80);
    expect(rest).toBeLessThanOrEqual(81);
  });

  it('lets no more Healers hold one raise than its frame may name, and the next take a slot as it frees', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const others = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers }, (_, index) => addHealer(space, HEALER_AT, `other-${index}`));
    const turnedAway = others.at(-1)!.entityId;
    for (const one of [healer, ...others]) engage(space, target.entityId, one.entityId);
    steps(1);
    // Two checkpoints need two outboxes: collecting one finishes it.
    const full = payloads(await collectMessages(healer.outbox), 'raising').at(-1)!;
    expect(full.healerIds).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers);
    expect(full.healerIds).not.toContain(turnedAway);
    space.handleEngage(false, healer.entityId);
    steps(1);
    // Turned away without spending their touch, they take the freed slot on the very next step.
    const freed = payloads(await collectMessages(target.outbox), 'raising').at(-1)!;
    expect(freed.healerIds).toHaveLength(SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers);
    expect(freed.healerIds).toContain(turnedAway);
    expect(freed.healerIds).not.toContain(healer.entityId);
  });

  it.each<[string, number, boolean]>([
    ["joins with a mend's worth of spirit", COMBAT.mend.spiritCost, true],
    ['does not join with less', COMBAT.mend.spiritCost - 1, false],
  ])('a second Healer %s', async (_label, spiritCurrent, joins) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other', { ...HEALER, energy: energy({ spiritCurrent }) });
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(1);
    expect(await holds(target.outbox)).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      ...(joins ? [{ state: 'holding', healerIds: [healer.entityId, other.entityId] }] : []),
    ]);
  });

  it('drops a Healer who joined with little spirit once it runs out, and goes on with the other', async () => {
    const field = inAFight({ x: 6.7, z: 5.7 });
    const { space } = field;
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other', { ...HEALER, energy: energy({ spiritCurrent: COMBAT.mend.spiritCost }) });
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    expect(stepsUntilRaised(field, target.entityId)).toBeLessThanOrEqual(121);
    expect(await holds(target.outbox)).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'holding', healerIds: [healer.entityId, other.entityId] },
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'done', healerIds: [healer.entityId] },
    ]);
  });

  it('does not begin beyond touch, though the fallen dreamer stands within mend reach', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const healer = attachPlayer(space, HEALER_AT, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const target = attachPlayer(space, { x: HEALER_AT.x, z: HEALER_AT.z + 2 }, 'target', { character: FALLEN });
    engage(space, target.entityId, healer.entityId);
    steps(20);
    expect(space.isFallen(target.entityId)).toBe(true);
    expect(payloads(await collectMessages(target.outbox), 'raising')).toEqual([]);
  });

  it('breaks off when the Healer steps out of touch, and begins again at once when they step back', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    steps(60);
    space.handleMove({ x: 5, z: 4.7, facing: 0, gait: 'jog', placementRevision: 0 }, healer.entityId);
    steps(1);
    // Back on the step after the break: the touch spent on taking hold is long past.
    space.handleMove({ x: 5, z: 5, facing: 0, gait: 'jog', placementRevision: 0 }, healer.entityId);
    steps(1);
    const raising = { targetId: target.entityId, healerIds: [healer.entityId] };
    expect(payloads(await collectMessages(target.outbox), 'raising')).toEqual([
      { ...raising, state: 'holding', progress: 0, seconds: 6 },
      { ...raising, state: 'broken', progress: 0, seconds: 0 },
      { ...raising, state: 'holding', progress: 0, seconds: 6 },
    ]);
  });

  it.each<[string, (space: Arena['space'], healerId: string) => void]>([
    ['puts the Moonstone away', (space, healerId) => space.handleUnequip('offHand', healerId)],
    ['leaves the space', (space, healerId) => space.handOver(healerId, true)],
    ['switches Mend off', (space, healerId) => space.handleEngage(false, healerId)],
    ['targets nothing', (space, healerId) => space.handleTarget(undefined, healerId)],
  ])('breaks off when the Healer %s', async (_label, act) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    steps(10);
    act(space, healer.entityId);
    steps(1);
    expect(payloads(await collectMessages(target.outbox), 'raising').map((sent) => sent.state)).toEqual(['holding', 'broken']);
  });

  it('breaks once, naming both, when both Healers switch Mend off on the same step', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(10);
    space.handleEngage(false, healer.entityId);
    space.handleEngage(false, other.entityId);
    steps(1);
    expect((await holds(target.outbox)).at(-1)).toEqual({ state: 'broken', healerIds: [healer.entityId, other.entityId] });
  });

  it.each<[number, boolean]>([
    [COMBAT.raise.spiritCost - 1, false],
    [COMBAT.raise.spiritCost, true],
  ])('hands no raise its last Healer let go on to a Healer engaging with %i spirit, who has to begin anew', async (spiritCurrent, begins) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    steps(10);
    // Joining just now, the step's half a unit of Spirit is not a whole one.
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other', { ...HEALER, energy: energy({ spiritCurrent }) });
    space.handleEngage(false, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(1);
    const raisings = payloads(await collectMessages(target.outbox), 'raising');
    expect(raisings.slice(1)).toEqual([
      { targetId: target.entityId, healerIds: [healer.entityId], state: 'broken', progress: 0, seconds: 0 },
      ...(begins ? [{ targetId: target.entityId, healerIds: [other.entityId], state: 'holding', progress: 0, seconds: 6 }] : []),
    ]);
  });

  it('spends the touch on taking hold, so the next take-hold is no sooner than a touch interval later', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target: first } = pair(space);
    const second = attachPlayer(space, { x: 5.7, z: 5 }, 'second', { character: FALLEN });
    engage(space, first.entityId, healer.entityId);
    steps(1);
    engage(space, second.entityId, healer.entityId);
    steps(5);
    // Two checkpoints need two outboxes: collecting one finishes it.
    const heldAndBroken = payloads(await collectMessages(healer.outbox), 'raising').map(({ targetId, state }) => ({ targetId, state }));
    expect(heldAndBroken).toEqual([
      { targetId: first.entityId, state: 'holding' },
      { targetId: first.entityId, state: 'broken' },
    ]);
    steps(20);
    const onSecond = payloads(await collectMessages(second.outbox), 'raising').filter((raising) => raising.targetId === second.entityId);
    expect(onSecond.map((raising) => raising.state)).toEqual(['holding']);
  });

  it('spends the touch of a Healer who joins, so they take hold again no sooner than a touch interval later', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(5);
    space.handleEngage(false, other.entityId);
    steps(1);
    engage(space, target.entityId, other.entityId);
    // Up to the step before the other's touch interval ends, 20 steps after they joined.
    steps(14);
    expect(await holds(healer.outbox)).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'holding', healerIds: [healer.entityId, other.entityId] },
      { state: 'holding', healerIds: [healer.entityId] },
    ]);
    steps(1);
    expect((await holds(other.outbox)).at(-1)).toEqual({ state: 'holding', healerIds: [healer.entityId, other.entityId] });
  });

  /** 48 steps of 50 ms add up to a hair under the 2.4 s that come to 16 spirit, and 47 steps come to 15.67 of them. */
  it.each([
    [48, 16],
    [47, 15],
  ])('charges a Healer who drops out after %i steps the %i whole units of spirit their seconds held come to', async (held, charged) => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(held);
    space.handleEngage(false, other.entityId);
    steps(1);
    expect(spiritCharged(await collectMessages(other.outbox))).toBe(charged);
  });

  it('counts a Healer who takes hold among those who fought each nightmare the fallen dreamer fought, so they share it from beyond the share radius', () => {
    const { clock, space, steps } = arena();
    const dreamer = attachPlayer(space, BESIDE_GHOST, 'dreamer');
    // The Ghost notices the dreamer beside it, and counts them among those who fight it.
    steps(1);
    const striker = attachPlayer(space, { x: 10, z: 9.3 }, 'striker', { character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, striker.entityId);
    runSwings({ space, clock }, 1);
    space.handOver(dreamer.entityId, false);
    // Back fallen 7 m from the Ghost, beyond its notice and the share radius, as is the Healer who kneels by them.
    space.attach({ ...dreamer.character, ...FALLEN, position: { x: 10, z: 17 } }, wearing(), new ConnectionOutbox(4096), 0, 'en');
    const healer = addHealer(space, { x: 10, z: 17.7 }, 'healer');
    engage(space, dreamer.entityId, healer.entityId);
    runSwings({ space, clock }, 2);
    // Split among the striker, the fallen dreamer, and the Healer.
    expect(coinsOf(space, healer.entityId)).toBe(Math.floor(monsterKind('ghost').bounty / 3));
  });

  it('lets go of a Healer who leaves, though they are back under the same id before the next step', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    steps(20);
    space.handOver(healer.entityId, false);
    space.attach(healer.character, wearing(MOONSTONE), new ConnectionOutbox(4096), 0, 'en');
    engage(space, target.entityId, healer.entityId);
    steps(1);
    const raising = { targetId: target.entityId, healerIds: [healer.entityId] };
    // The raise broke when they left, and the one they take hold of again starts from nothing.
    expect(payloads(await collectMessages(target.outbox), 'raising').slice(1)).toEqual([
      { ...raising, state: 'broken', progress: 0, seconds: 0 },
      { ...raising, state: 'holding', progress: 0, seconds: 6 },
    ]);
  });

  it('lets go of one of two Healers who leaves, though they are back under the same id before the next step', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(20);
    space.handOver(other.entityId, false);
    space.attach(other.character, wearing(MOONSTONE), new ConnectionOutbox(4096), 0, 'en');
    engage(space, target.entityId, other.entityId);
    steps(1);
    // Dropped as they left, and back only by taking hold again.
    expect((await holds(target.outbox)).slice(2)).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'holding', healerIds: [healer.entityId, other.entityId] },
    ]);
  });

  /**
   * The twenty steps after the one the raise began in are a second of each, a step of 30 ms makes
   * 1.03 s, and the other leaves 30 ms after it, at 1.06 s: seven whole units of spirit, where the
   * seconds up to the step before are six.
   */
  it('counts a Healer who leaves between two steps up to the moment they leave, and charges them for it before they go', async () => {
    const { clock, space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(21);
    clock.ms += 30;
    space.step(0.03);
    const watcher = attachPlayer(space, { x: 6, z: 6 }, 'watcher');
    clock.ms += 30;
    space.handOver(other.entityId, false);
    expect(spiritCharged(await collectMessages(other.outbox))).toBe(Math.floor((COMBAT.raise.spiritCost * 1.06) / COMBAT.raise.seconds));
    const [shown, released] = payloads(await collectMessages(watcher.outbox), 'raising');
    // Both paces for the 30 ms since the snapshot the watcher was shown, and the healer's alone from then on.
    expect([released!.state, released!.healerIds]).toEqual(['holding', [healer.entityId]]);
    expect(released!.progress).toBeCloseTo(shown!.progress + 0.06 / COMBAT.raise.seconds, 9);
  });

  it('completes a raise whose time is up when its last Healer drops out after it filled, before the step that finds them out', async () => {
    const field = arena({}, { ghost: false });
    const { space, steps } = field;
    const { healer, target } = pair(space);
    engage(space, target.entityId, healer.entityId);
    // Within a step of the raise time: the next step fills it.
    steps(120);
    expect(space.isFallen(target.entityId)).toBe(true);
    space.handleEngage(false, healer.entityId);
    steps(1);
    expect(space.isFallen(target.entityId)).toBe(false);
    expect((await holds(target.outbox)).at(-1)).toEqual({ state: 'done', healerIds: [healer.entityId] });
  });

  it('lets a Healer take hold again once their touch interval has passed, a door carrying what is left of it', async () => {
    const { space, steps } = arena({}, { ghost: false });
    const { healer, target } = pair(space);
    const other = addHealer(space, BESIDE_TARGET[0]!, 'other');
    engage(space, target.entityId, healer.entityId);
    steps(1);
    space.handleEngage(false, healer.entityId);
    engage(space, target.entityId, other.entityId);
    steps(1);
    engage(space, target.entityId, healer.entityId);
    // Up to the step before the healer's touch interval ends, 20 steps after they took hold.
    steps(18);
    expect(await holds(healer.outbox)).toEqual([
      { state: 'holding', healerIds: [healer.entityId] },
      { state: 'broken', healerIds: [healer.entityId] },
      { state: 'holding', healerIds: [other.entityId] },
    ]);
    steps(1);
    expect((await holds(other.outbox)).at(-1)).toEqual({ state: 'holding', healerIds: [other.entityId, healer.entityId] });

    const watching = attachPlayer(space, { x: 8, z: 8 }, 'watching');
    // Out through a door and back a step later, as the touch just spent has its whole interval left.
    const { transient } = space.handOver(healer.entityId, false)!;
    steps(1);
    space.attach(healer.character, wearing(MOONSTONE), new ConnectionOutbox(4096), 0, 'en', transient);
    engage(space, target.entityId, healer.entityId);
    steps(19);
    expect(await holds(watching.outbox)).toEqual([
      { state: 'holding', healerIds: [other.entityId, healer.entityId] },
      { state: 'holding', healerIds: [other.entityId] },
    ]);
    const later = attachPlayer(space, { x: 8, z: 8 }, 'later');
    steps(1);
    expect(await holds(later.outbox)).toEqual([
      { state: 'holding', healerIds: [other.entityId] },
      { state: 'holding', healerIds: [other.entityId, healer.entityId] },
    ]);
  });

  it('keeps no Healer who joined the space first, letting go and taking hold again, from a second one holding on', async () => {
    const field = arena({}, { ghost: false });
    const { space, steps } = field;
    const { healer: cheat, target } = pair(space);
    const honest = addHealer(space, BESIDE_TARGET[0]!, 'honest');
    engage(space, target.entityId, cheat.entityId);
    engage(space, target.entityId, honest.entityId);
    steps(20);
    // The cheat lets go just before the step on which their touch interval ends, and takes hold again just after it.
    space.handleEngage(false, cheat.entityId);
    steps(1);
    engage(space, target.entityId, cheat.entityId);
    stepsUntilRaised(field, target.entityId);
    const raisings = await holds(target.outbox);
    expect(raisings).toEqual([
      { state: 'holding', healerIds: [cheat.entityId] },
      { state: 'holding', healerIds: [cheat.entityId, honest.entityId] },
      { state: 'holding', healerIds: [honest.entityId] },
      { state: 'holding', healerIds: [honest.entityId, cheat.entityId] },
      { state: 'done', healerIds: [honest.entityId, cheat.entityId] },
    ]);
  });

  /** The arena is the west of a line of three sectors: a player in the east sees the middle and the east, not the arena. */
  it('shows a raise under way to whoever comes into view of it, after the fallen body, and to no one who already saw it', async () => {
    const { space, steps } = arena({}, { ghost: false, sectors: makeSectorLine().slice(1) });
    const { healer, target } = pair(space);
    const watching = attachPlayer(space, { x: 10, z: 10 }, 'watching');
    const crossing = attachPlayer(space, { x: 41, z: 10 }, 'crossing');
    engage(space, target.entityId, healer.entityId);
    // The step it begins in, then a second and a half.
    steps(31);
    const joining = attachPlayer(space, { x: 8, z: 8 }, 'joining');
    space.handleMove({ x: 39, z: 10, facing: 0, gait: 'jog', placementRevision: 0 }, crossing.entityId);
    for (const player of [joining, crossing]) {
      const messages = await collectMessages(player.outbox);
      const body = messages.findIndex((message) => message.tag === 'entity' && message.payload.id === target.entityId);
      const shown = messages.findIndex((message) => message.tag === 'raising');
      expect(body).toBeGreaterThanOrEqual(0);
      expect(shown).toBeGreaterThan(body);
      const raising = payloads(messages, 'raising');
      expect(raising).toHaveLength(1);
      expect(raising[0]).toMatchObject({ targetId: target.entityId, healerIds: [healer.entityId], state: 'holding' });
      expect(raising[0]!.progress).toBeCloseTo(1 / 4, 9);
      expect(raising[0]!.seconds).toBeCloseTo(4.5, 9);
    }
    expect(await holds(watching.outbox)).toEqual([{ state: 'holding', healerIds: [healer.entityId] }]);
  });

  /** The whole cost is there at the start, and a Healer can still spend it elsewhere while the raise runs. */
  it("breaks off when the Healer's spirit runs out", async () => {
    const { space, steps } = inAFight({ x: 4, z: 5 });
    const spent = { progression: progression('healer', { touch: 2, 'drawing-back': 1, calm: 1 }), energy: energy({ spiritCurrent: COMBAT.raise.spiritCost }) };
    const { healer, target } = pair(space, spent);
    engage(space, target.entityId, healer.entityId);
    steps(1);
    space.handleUseAbility('calm', healer.entityId);
    steps(160);
    expect(space.isFallen(target.entityId)).toBe(true);
    expect(payloads(await collectMessages(target.outbox), 'raising').map((sent) => sent.state)).toEqual(['holding', 'broken']);
  });

  it('ends with exactly one broken, on the following step, when the Healer falls, who is corrected to where their body lies', async () => {
    const { space, steps } = arena();
    const healer = addHealer(space, BESIDE_GHOST, 'healer', { ...HEALER, energy: energy({ healthCurrent: 9 }) });
    const target = attachPlayer(space, { x: 10.6, z: 10.7 }, 'target', { character: FALLEN });
    engage(space, target.entityId, healer.entityId);
    steps(1);
    expect(space.isFallen(healer.entityId)).toBe(true);
    steps(21);
    const messages = await collectMessages(target.outbox);
    expect(payloads(messages, 'raising').map((raising) => raising.state)).toEqual(['holding', 'broken']);
    // The break follows the fall: the healer's condition is announced a step before it.
    const order = messages.flatMap((message) =>
      message.tag === 'raising' || (message.tag === 'condition' && message.payload.condition === 'fallen') ? [message.tag] : [],
    );
    expect(order).toEqual(['raising', 'condition', 'raising']);
    expect(payloads(await collectMessages(healer.outbox), 'correction')).toEqual([FALLEN_BESIDE_GHOST]);
  });

  it('switches Mend off for a Healer who falls, and refuses it while they lie fallen', () => {
    const field = arena();
    const { space, steps, dice } = field;
    const healer = addHealer(space, BESIDE_GHOST, 'healer', { ...HEALER, energy: energy({ healthCurrent: 9 }) });
    const hurt = attachPlayer(space, { x: 10.6, z: 10.7 }, 'hurt', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(space, hurt.entityId, healer.entityId);
    steps(1);
    expect(space.isFallen(healer.entityId)).toBe(true);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(60);
    dice.hit = false;
    space.handleEngage(true, healer.entityId);

    const rescuer = addHealer(space, { x: 9.4, z: 10.7 }, 'rescuer');
    engage(space, healer.entityId, rescuer.entityId);
    expect(stepsUntilRaised(field, healer.entityId)).toBeLessThanOrEqual(121);
    space.handleEngage(false, rescuer.entityId);
    const spirit = energyOf(space, healer.entityId).spiritCurrent;
    steps(40);
    // Standing again with the Moonstone in hand beside them, and no touch: only recovery since.
    expect(energyOf(space, hurt.entityId).healthCurrent).toBeLessThan(70);
    expect(energyOf(space, healer.entityId).spiritCurrent).toBeGreaterThanOrEqual(spirit);
  });

  it('keeps nightmares off the raised dreamer for the grace time', () => {
    const { clock, space, steps } = arena();
    const target = attachPlayer(space, BESIDE_GHOST, 'target', { character: FALLEN });
    // Within the Ghost's notice, so it fights the healer until they leave as the raise is done.
    const healer = addHealer(space, { x: 10, z: 11.4 }, 'healer');
    engage(space, target.entityId, healer.entityId);
    steps(121);
    expect(space.isFallen(target.entityId)).toBe(false);
    const raisedAt = clock.ms;
    space.handOver(healer.entityId, false);
    const { outbox, sent } = recordingOutbox();
    attachPlayer(space, { x: 2, z: 2 }, 'watcher', { outbox });
    steps(99);
    expect(energyOf(space, target.entityId).healthCurrent).toBeGreaterThanOrEqual(25);
    steps(2);
    expect(payloads(sent, 'blow')).toEqual([{ attackerId: GHOST, targetId: target.entityId, hit: true }]);
    expect(clock.ms - raisedAt).toBeGreaterThanOrEqual(COMBAT.raise.graceSeconds * 1000);
  });

  describe('experience by share', () => {
    /** What a raise of a dreamer a level-1 nightmare felled pays its level-1 Healers in all. */
    const RAISE_EXPERIENCE = killExperience(1);

    /** The Healer at `HEALER_AT`, and a dreamer lying fallen in their touch whom a level-1 nightmare felled. */
    function pairFelled(space: Arena['space']) {
      const healer = attachPlayer(space, HEALER_AT, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
      const target = { ...makeCharacter(TARGET_AT, 'target'), ...FALLEN };
      space.attach(target, carrying(), new ConnectionOutbox(4096), 0, 'en', { ...NO_TRANSIENT, felledLevel: 1 });
      return { healer, target: { entityId: target.id } };
    }

    function experienceOf(space: Arena['space'], entityId: string): number {
      return characterOf(space, entityId).progression.experience;
    }

    it('splits the experience evenly between two Healers who held on throughout', () => {
      const field = arena({}, { ghost: false });
      const { healer, target } = pairFelled(field.space);
      const other = addHealer(field.space, BESIDE_TARGET[0]!, 'other', HEALER);
      engage(field.space, target.entityId, healer.entityId);
      engage(field.space, target.entityId, other.entityId);
      stepsUntilRaised(field, target.entityId);
      for (const one of [healer, other]) expect(experienceOf(field.space, one.entityId)).toBeCloseTo(RAISE_EXPERIENCE / 2, 9);
    });

    /** Both hold for a second, the healer alone for one step, then both again for what is left. */
    it('pays a Healer who dropped out and took hold again for both stints', () => {
      const field = arena({}, { ghost: false });
      const { space, steps } = field;
      const { healer, target } = pairFelled(space);
      const other = addHealer(space, BESIDE_TARGET[0]!, 'other', HEALER);
      engage(space, target.entityId, healer.entityId);
      engage(space, target.entityId, other.entityId);
      steps(20);
      space.handleEngage(false, other.entityId);
      steps(1);
      engage(space, target.entityId, other.entityId);
      stepsUntilRaised(field, target.entityId);
      const together = (COMBAT.raise.seconds - 2.05) / 2;
      expect(experienceOf(space, other.entityId)).toBeCloseTo((RAISE_EXPERIENCE * (1 + together)) / COMBAT.raise.seconds, 9);
      expect(experienceOf(space, healer.entityId)).toBeCloseTo((RAISE_EXPERIENCE * (1.05 + together)) / COMBAT.raise.seconds, 9);
    });

    /**
     * The nineteen steps after the one the raise began in are 0.95 s of each. One who drops out
     * holds on until the next step finds them out, a second in all, so the healer holds the other
     * five of six. One who leaves goes at once, after 0.95 s, so the healer holds the other 5.05.
     */
    it.each<[string, (space: Arena['space'], otherId: string) => void, number, number | undefined]>([
      ['who dropped out and stayed earns their share', (space, otherId) => space.handleEngage(false, otherId), 5, RAISE_EXPERIENCE / 6],
      ['who left before the end earns nothing, and the rest is not scaled up', (space, otherId) => space.handOver(otherId, true), 5.05, undefined],
    ])('pays each Healer their seconds held: one %s', (_label, act, healerSeconds, otherExperience) => {
      const field = arena({}, { ghost: false });
      const { space, steps } = field;
      const { healer, target } = pairFelled(space);
      const other = addHealer(space, BESIDE_TARGET[0]!, 'other', HEALER);
      engage(space, target.entityId, healer.entityId);
      engage(space, target.entityId, other.entityId);
      steps(20);
      act(space, other.entityId);
      stepsUntilRaised(field, target.entityId);
      expect(experienceOf(space, healer.entityId)).toBeCloseTo((RAISE_EXPERIENCE * healerSeconds) / COMBAT.raise.seconds, 9);
      if (otherExperience !== undefined) expect(experienceOf(space, other.entityId)).toBeCloseTo(otherExperience, 9);
    });
  });
});
