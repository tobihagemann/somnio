import { describe, expect, it } from 'vitest';
import { OWN_BAR } from '@somnio/core';
import type { Point } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { BarPlaceMessage } from '@somnio/protocol';
import { BESIDE_GHOST, CUDGEL, GHOST, arena, carrying, characterOf, energy, payloads, progression, strike, wearing } from './support/combat.ts';
import { common } from '../../core/test/support/items.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeNPC } from './support/sectorFactory.ts';

const PUGNAX = 'npc:TestSector/pugnax';
const AT_PUGNAX: Point = { x: 4, z: 5 };
const EMPTY: BarPlaceMessage[] = [{}, {}, {}, {}, {}];

/** The arena with Pugnax standing in its corner, the Ghost in its middle unless `ghost` is false. */
const hall = (ghost = true) =>
  arena({ npcs: [makeNPC('pugnax', { x: 4, z: 4 }, {}, 'fighterMaster'), makeNPC('sana', { x: 16, z: 4 }, {}, 'healerMaster')] }, { ghost });

/** A Fighter of the level who learned Strike to its last rank and Cleave, Cleave on their own bar's second place, whose three hits drive the Ghost off. */
const fighter = (level: number) =>
  progression('fighter', { strike: 5, cleave: 1 }, { level, bars: { [OWN_BAR]: [undefined, 'cleave', undefined, undefined, undefined] } });

/** A dagger under a fixed id, which a Fighter of two weapons holds in the off hand. */
const DAGGER = { id: '00000000-0000-7000-8000-000000000011', ...common('dagger') };

describe('the bar', () => {
  it('uses only an ability on a place of the bar in use', () => {
    const world = arena();
    const recorded = recordingOutbox();
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', {
      outbox: recorded.outbox,
      character: {
        progression: progression(
          'fighter',
          { strike: 2, cleave: 1 },
          { level: 4, bars: { [OWN_BAR]: [undefined, undefined, undefined, undefined, undefined] } },
        ),
        energy: energy(),
      },
      inventory: wearing(CUDGEL),
    });
    world.space.handleTarget(GHOST, alice.entityId);
    world.space.handleUseAbility('cleave', alice.entityId);
    expect(payloads(recorded.sent, 'ability')).toEqual([]);
    world.space.handleSetBar([{ abilityId: 'cleave' }, {}, {}, {}, {}], alice.entityId);
    world.space.handleUseAbility('cleave', alice.entityId);
    expect(payloads(recorded.sent, 'ability')).toMatchObject([{ entityId: alice.entityId, abilityId: 'cleave' }]);
  });

  it('puts the places whole, a gap kept, and tells the dreamer', () => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: fighter(4) } });
    recorded.sent.splice(0);
    space.handleSetBar([{}, {}, {}, { abilityId: 'cleave' }, {}], alice.entityId);
    expect(payloads(recorded.sent, 'progression').map(({ bar }) => bar)).toEqual([[{}, {}, {}, { abilityId: 'cleave' }, {}]]);
    expect(characterOf(space, alice.entityId).progression.bars[OWN_BAR]).toEqual([undefined, undefined, undefined, 'cleave', undefined]);
  });

  it.each([
    ['an ability the dreamer does not know', [{ abilityId: 'lunge' }, {}, {}, {}, {}]],
    ['an ability there is not', [{ abilityId: 'fireball' }, {}, {}, {}, {}]],
    ['four places', [{}, {}, {}, {}]],
  ])('refuses %s, sending nothing', (_label, places) => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: fighter(4) } });
    recorded.sent.splice(0);
    space.handleSetBar(places, alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toEqual([]);
  });

  it('is not set while a nightmare holds the dreamer on its table', () => {
    const world = arena();
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', { character: { progression: fighter(4) }, inventory: wearing(CUDGEL) });
    world.steps(2);
    world.space.handleSetBar(EMPTY, alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.bars[OWN_BAR]).toEqual([undefined, 'cleave', undefined, undefined, undefined]);
    strike(world, GHOST, 3, alice.entityId);
    world.steps(1);
    world.space.handleSetBar(EMPTY, alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.bars[OWN_BAR]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('puts an ability newly learned on the first empty place, and empties its place when a reset takes it back', () => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', {
      outbox: recorded.outbox,
      character: {
        progression: progression('fighter', { strike: 3 }, { level: 5, bars: { [OWN_BAR]: [undefined, undefined, undefined, undefined, undefined] } }),
      },
      inventory: carrying({ coins: 250 }),
    });
    recorded.sent.splice(0);
    space.handleSpendTalent('cleave', alice.entityId);
    space.handleResetTalents(PUGNAX, alice.entityId);
    expect(payloads(recorded.sent, 'progression').map(({ bar }) => bar)).toEqual([[{ abilityId: 'cleave' }, {}, {}, {}, {}], EMPTY]);
  });
});

describe('choosing a path', () => {
  it("takes a path of the dreamer's role at its master from level 10, beginning its bar from the bar in use and the ability the path gives", () => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: fighter(10) } });
    recorded.sent.splice(0);
    space.handleChooseSpec(PUGNAX, 'fighter-blades', alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toMatchObject([
      { spec: 'fighter-blades', bar: [{ abilityId: 'flurry' }, { abilityId: 'cleave' }, {}, {}, {}] },
    ]);
    expect(characterOf(space, alice.entityId).progression.bars['fighter-blades']).toEqual(['flurry', 'cleave', undefined, undefined, undefined]);
  });

  it('keeps each path’s bar as it was left', () => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: fighter(10) } });
    space.handleChooseSpec(PUGNAX, 'fighter-tank', alice.entityId);
    space.handleSetBar(EMPTY, alice.entityId);
    space.handleChooseSpec(PUGNAX, 'fighter-blades', alice.entityId);
    space.handleSetBar([{}, { abilityId: 'cleave' }, {}, {}, {}], alice.entityId);
    recorded.sent.splice(0);
    space.handleChooseSpec(PUGNAX, 'fighter-tank', alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toMatchObject([{ spec: 'fighter-tank', bar: EMPTY }]);
    expect(characterOf(space, alice.entityId).progression.bars['fighter-blades']).toEqual([undefined, 'cleave', undefined, undefined, undefined]);
  });

  it.each([
    ['below level 10', fighter(9), PUGNAX, 'fighter-tank'],
    ['of another role', fighter(10), PUGNAX, 'healer-mender'],
    ["at another role's master", fighter(10), 'npc:TestSector/sana', 'fighter-tank'],
    ['with no role', { ...fighter(10), role: undefined }, PUGNAX, 'fighter-tank'],
  ] as const)('refuses a path %s, sending nothing', (_label, grown, carrierId, spec) => {
    const { space } = hall(false);
    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: grown } });
    recorded.sent.splice(0);
    space.handleChooseSpec(carrierId, spec, alice.entityId);
    expect(payloads(recorded.sent, 'progression')).toEqual([]);
    expect(characterOf(space, alice.entityId).progression.spec).toBeUndefined();
  });

  it('puts a weapon in a free off hand only on the path of two weapons', () => {
    const { space } = hall(false);
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { character: { progression: fighter(10) }, inventory: carrying({ worn: [CUDGEL], bag: [DAGGER] }) });
    space.handleChooseSpec(PUGNAX, 'fighter-blades', alice.entityId);
    space.handleEquip(DAGGER.id, undefined, alice.entityId);
    expect(space.snapshotForPlayer(alice.entityId)!.inventory.equipped).toEqual({ mainHand: CUDGEL, offHand: DAGGER });
  });

  it('puts the off hand’s weapon in the bag on leaving the path of two weapons, before the path, and is refused with no room for it', () => {
    const { space } = hall(false);
    const blades = { ...fighter(10), spec: 'fighter-blades' as const };
    const worn = { worn: [CUDGEL, DAGGER], spec: 'fighter-blades' as const };
    const full = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, place) => ({ ...common('cap'), id: `cap-${place}` }));
    const bob = attachPlayer(space, AT_PUGNAX, 'bob', { character: { progression: blades }, inventory: carrying({ ...worn, bag: full }) });
    space.handleChooseSpec(PUGNAX, 'fighter-tank', bob.entityId);
    const refused = space.snapshotForPlayer(bob.entityId)!;
    expect([refused.character.progression.spec, refused.inventory.equipped]).toEqual(['fighter-blades', { mainHand: CUDGEL, offHand: DAGGER }]);

    const recorded = recordingOutbox();
    const alice = attachPlayer(space, AT_PUGNAX, 'alice', { outbox: recorded.outbox, character: { progression: blades }, inventory: carrying(worn) });
    recorded.sent.splice(0);
    space.handleChooseSpec(PUGNAX, 'fighter-tank', alice.entityId);
    expect(recorded.sent.map(({ tag }) => tag).filter((tag) => tag === 'inventory' || tag === 'progression')).toEqual(['inventory', 'progression']);
    const taken = space.snapshotForPlayer(alice.entityId)!;
    expect([taken.character.progression.spec, taken.inventory]).toEqual([
      'fighter-tank',
      { coins: 0, equipped: { mainHand: CUDGEL }, bag: [{ place: 0, item: DAGGER }] },
    ]);
  });

  it('is refused while a nightmare holds the dreamer on its table, and taken once it is driven off', () => {
    const world = arena({ npcs: [makeNPC('pugnax', { x: 10, z: 12 }, {}, 'fighterMaster')] });
    const alice = attachPlayer(world.space, BESIDE_GHOST, 'alice', { character: { progression: fighter(10) }, inventory: wearing(CUDGEL) });
    world.steps(2);
    world.space.handleChooseSpec(PUGNAX, 'fighter-tank', alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.spec).toBeUndefined();
    strike(world, GHOST, 3, alice.entityId);
    world.steps(1);
    world.space.handleChooseSpec(PUGNAX, 'fighter-tank', alice.entityId);
    expect(characterOf(world.space, alice.entityId).progression.spec).toBe('fighter-tank');
  });
});
