import { describe, expect, it } from 'vitest';
import type { BaseItemId, Character, Inventory, ItemInstance, Point } from '@somnio/core';
import { inventoryMessage } from '@somnio/core';
import { common } from '../../core/test/support/items.ts';
import { BESIDE_GHOST, MOONSTONE, arena, carrying, energyOf, engage, payloads, progression, wearing, wounded } from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer } from './support/sectorFactory.ts';

type Arena = ReturnType<typeof arena>;

/** Health a Ghost's one hit of 9 takes. */
const FRAIL: Partial<Character> = wounded(5);

const item = (index: number, baseId: BaseItemId): ItemInstance => ({ id: `00000000-0000-7000-8000-00000000030${index}`, ...common(baseId) });
const SWORD = item(1, 'sword');
const SHIELD = item(2, 'shield');
const CAP = item(3, 'cap');
const AMULET = item(4, 'amulet');
const DAGGER = item(5, 'dagger');
const OTHER_CAP = item(6, 'cap');
const BOOTS = item(7, 'boots');
const BRACELET = item(8, 'bracelet');
/** Trousers that add 46 Health, 6 of it their own, at `wear`. */
const trousers = (wear: number): ItemInstance => ({
  id: '00000000-0000-7000-8000-000000000309',
  ...common('trousers'),
  rarity: 'rare',
  affixes: [{ affixId: 'health', value: 40 }],
  wear,
});

const inventoryOf = ({ space }: Arena, entityId: string): Inventory => space.snapshotForPlayer(entityId)!.inventory;

/** A dreamer beside the Ghost, and every frame they are sent. */
function join({ space }: Arena, inventory: Inventory, character: Partial<Character> = {}, at: Point = BESIDE_GHOST) {
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(space, at, 'dreamer', { character, inventory, outbox });
  return { entityId, sent };
}

/** The dreamer leaves the game and comes back as they were saved. */
function comeBack({ space }: Arena, entityId: string) {
  const { checkpoint } = space.handOver(entityId, true)!;
  const { outbox, sent } = recordingOutbox();
  space.attach(checkpoint.character, checkpoint.inventory, outbox, 0, 'en');
  return { entityId, sent };
}

describe('a fall', () => {
  it('wears each weapon, off hand, and piece of armor worn by 10 and nothing else, in one frame, and shows no one another outfit', () => {
    const world = arena();
    const watcher = recordingOutbox();
    attachPlayer(world.space, { x: 1, z: 1 }, 'watcher', { outbox: watcher.outbox });
    const bag = [{ ...DAGGER, wear: 30 }];
    const dreamer = join(world, carrying({ coins: 7, worn: [SWORD, SHIELD, { ...CAP, wear: 95 }, AMULET, BRACELET], bag }), FRAIL);
    world.steps(1);
    expect(world.space.isFallen(dreamer.entityId)).toBe(true);
    const worn = [
      { ...SWORD, wear: 10 },
      { ...SHIELD, wear: 10 },
      { ...CAP, wear: 100 },
    ];
    const after = carrying({ coins: 7, worn: [...worn, AMULET, BRACELET], bag });
    expect(inventoryOf(world, dreamer.entityId)).toEqual(after);
    expect(payloads(dreamer.sent, 'inventory').slice(1)).toEqual([inventoryMessage(after)]);
    expect(payloads(watcher.sent, 'outfit')).toEqual([]);
  });

  it('lowers the maximum a worn-out piece added to, and leaves the dreamer fallen with no Health', () => {
    const world = arena();
    const { entityId } = join(world, wearing(trousers(90)), FRAIL);
    expect(energyOf(world.space, entityId).healthMax).toBe(103 + 46);
    world.steps(1);
    expect(world.space.isFallen(entityId)).toBe(true);
    expect(energyOf(world.space, entityId)).toMatchObject({ healthCurrent: 0, healthMax: 103 });
  });

  it('costs no more to be raised from, nor to leave the game and come back', () => {
    const world = arena();
    const { entityId } = join(world, wearing(SWORD), FRAIL);
    world.steps(1);
    const worn = wearing({ ...SWORD, wear: 10 });
    comeBack(world, entityId);
    expect(inventoryOf(world, entityId)).toEqual(worn);
    world.dice.hit = false;
    const healer = { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) };
    const healerId = attachPlayer(world.space, { x: 10.6, z: 10.7 }, 'healer', { character: healer, inventory: wearing(MOONSTONE) }).entityId;
    engage(world.space, entityId, healerId);
    world.steps(130);
    expect(world.space.isFallen(entityId)).toBe(false);
    expect(inventoryOf(world, entityId)).toEqual(worn);
  });
});

describe('a change of gear', () => {
  const WORN: Inventory = carrying({ worn: [SWORD, SHIELD, CAP, BRACELET], bag: [DAGGER, OTHER_CAP, BOOTS] });
  type Request = [string, (space: Arena['space'], entityId: string) => void];
  /** Each of the ways to change what is worn elsewhere than in the hands. */
  const BODY: Request[] = [
    ['wearing a piece in an empty slot', (space, id) => space.handleEquip(BOOTS.id, undefined, id)],
    ['wearing a piece in place of another', (space, id) => space.handleEquip(OTHER_CAP.id, undefined, id)],
    ['a bracelet on the other wrist', (space, id) => space.handleEquip(BRACELET.id, 'bracelet2', id)],
    ['putting a piece away', (space, id) => space.handleUnequip('head', id)],
    ['moving a worn piece into the bag', (space, id) => space.handleMoveItem(CAP.id, 8, id)],
    ['moving a worn piece onto one like it', (space, id) => space.handleMoveItem(CAP.id, 1, id)],
    ['throwing a worn piece', (space, id) => space.handleDropItem(CAP.id, 90, id)],
  ];
  const HANDS: Request[] = [
    ['wearing another weapon', (space, id) => space.handleEquip(DAGGER.id, undefined, id)],
    ['putting the shield away', (space, id) => space.handleUnequip('offHand', id)],
    ['moving the weapon into the bag', (space, id) => space.handleMoveItem(SWORD.id, 8, id)],
    ['throwing the weapon', (space, id) => space.handleDropItem(SWORD.id, 90, id)],
  ];

  /** The requests of `requests` that changed what the dreamer carries, or were answered with a frame, each made in a scene of its own. */
  const taken = (requests: readonly Request[], scene: () => { world: Arena; dreamer: ReturnType<typeof join> }): string[] =>
    requests.flatMap(([label, request]) => {
      const { world, dreamer } = scene();
      const [before, frames] = [inventoryOf(world, dreamer.entityId), dreamer.sent.length];
      request(world.space, dreamer.entityId);
      return inventoryOf(world, dreamer.entityId) === before && dreamer.sent.length === frames ? [] : [label];
    });
  const labels = (requests: readonly Request[]) => requests.map(([label]) => label);

  /** Beside a Ghost that misses, once it has noticed them. */
  const inAFight = () => {
    const world = arena();
    world.dice.hit = false;
    const dreamer = join(world, WORN);
    world.steps(1);
    expect(payloads(dreamer.sent, 'fight')).toEqual([]);
    world.steps(1);
    expect(payloads(dreamer.sent, 'fight').at(-1)).toEqual({ on: true });
    return { world, dreamer };
  };
  const atPeace = () => {
    const world = arena({}, { ghost: false });
    return { world, dreamer: join(world, WORN) };
  };
  const fallen = () => {
    const world = arena();
    const dreamer = join(world, WORN, FRAIL);
    world.steps(1);
    expect(world.space.isFallen(dreamer.entityId)).toBe(true);
    return { world, dreamer };
  };
  const fallenAndBack = () => {
    const { world, dreamer } = fallen();
    return { world, dreamer: comeBack(world, dreamer.entityId) };
  };
  const SORTING: Request[] = [['sorting the bag', (space, id) => space.handleMoveItem(DAGGER.id, 2, id)]];

  it('is taken whole at peace', () => {
    expect(taken([...BODY, ...HANDS], atPeace)).toEqual(labels([...BODY, ...HANDS]));
  });

  it('is taken in the hands alone in a fight, and changes and sends nothing elsewhere', () => {
    expect(taken([...BODY, ...HANDS], inAFight)).toEqual(labels(HANDS));
  });

  it.each([
    ['lies fallen', fallen],
    ['lies fallen after leaving the game and coming back', fallenAndBack],
  ])('changes and sends nothing while the dreamer %s, the hands included', (_label, scene) => {
    expect(taken([...BODY, ...HANDS], scene)).toEqual([]);
  });

  it.each([
    ['in a fight', inAFight],
    ['lying fallen', fallen],
  ])('of the bag alone is always taken: %s', (_label, scene) => {
    expect(taken(SORTING, scene)).toEqual(labels(SORTING));
  });
});
