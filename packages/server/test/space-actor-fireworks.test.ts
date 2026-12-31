import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { OUTDOOR_SPACE_ID, commonInstance, commonItem } from '@somnio/core';
import type { Character, Inventory, ItemInstance, Point, Sector } from '@somnio/core';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { BESIDE_GHOST, COINS, CUDGEL, arena, attackGhost, carrying, payloads, wearing, FALLEN, caps } from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeNPC, makeSectorLine, makeWorld } from './support/sectorFactory.ts';

const MARKET = 'npc:TestSector/market';
const MERCUS = 'npc:TestSector/mercus';
const AT_MARKET: Point = { x: 5, z: 5 };
const { maxBagItems, maxStack } = SOMNIO_PROTOCOL_CONSTANTS;

const fireworks = (count: number): ItemInstance => ({ ...commonInstance('fireworks'), ...(count === 1 ? {} : { count }) });

describe('buying fireworks at the market', () => {
  /** A dreamer who carries `inventory` and stands at the market keeper, with a shopkeeper as near. */
  function market(inventory: Inventory, options: { at?: Point; character?: Partial<Character> } = {}) {
    const npcs = [makeNPC('market', { x: 5, z: 4 }, {}, 'market'), makeNPC('mercus', { x: 6, z: 4 }, {}, 'shopkeeper')];
    const { space } = arena({ npcs }, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(space, options.at ?? AT_MARKET, 'dreamer', { outbox, inventory, character: options.character ?? {} });
    return {
      buy: (count: number, baseId = 'fireworks', carrierId = MARKET) => space.handleBuyWare(carrierId, baseId, count, entityId),
      inventory: () => space.snapshotForPlayer(entityId)!.inventory,
      trades: () => payloads(sent, 'inventory').slice(1),
    };
  }

  it.each([
    [1, 25],
    [5, 125],
  ])('takes exactly the price of %i, and says so with them in the bag', (count, coins) => {
    const m = market(carrying({ coins }));
    m.buy(count);
    const counted = count === 1 ? {} : { count };
    expect(m.inventory()).toEqual({ ...carrying(), bag: [{ place: 0, item: { id: expect.any(String), ...commonItem('fireworks'), ...counted } }] });
    expect(m.trades().map(({ trade }) => trade)).toEqual([{ kind: 'bought', baseId: 'fireworks', tier: 1, rarity: 'common', ...counted, coins }]);
  });

  it('fills a stack in a full bag, and lays one more beside a stack that is full', () => {
    const [nearlyFull, whole] = [fireworks(maxStack - 2), fireworks(maxStack)];
    const crowded = market(carrying({ coins: COINS, bag: [nearlyFull, ...caps(maxBagItems - 1)] }));
    crowded.buy(2);
    expect(crowded.inventory().bag[0]!.item).toEqual({ ...nearlyFull, count: maxStack });
    const roomy = market(carrying({ coins: COINS, bag: [whole] }));
    roomy.buy(1);
    expect(roomy.inventory().bag).toEqual([
      { place: 0, item: whole },
      { place: 1, item: { ...fireworks(1), id: expect.any(String) } },
    ]);
  });

  it.each<[string, Inventory, Parameters<typeof market>[1], [number, string?, string?]]>([
    ['one coin short', carrying({ coins: 124 }), {}, [5]],
    ['more than a full bag has room for', carrying({ coins: COINS, bag: [fireworks(maxStack - 2), ...caps(maxBagItems - 1)] }), {}, [3]],
    ['what the market does not sell', carrying({ coins: COINS }), {}, [1, 'cudgel']],
    ['what is only a property of any table', carrying({ coins: COINS }), {}, [1, 'constructor']],
    ['at a shopkeeper', carrying({ coins: COINS }), {}, [1, 'fireworks', MERCUS]],
    ['from beyond speaking distance', carrying({ coins: COINS }), { at: { x: 5, z: 6.1 } }, [1]],
    ['by a fallen dreamer', carrying({ coins: COINS }), { character: FALLEN }, [1]],
  ])('changes nothing and says nothing for %s', (_label, before, options, request) => {
    const m = market(before, options);
    m.buy(...request);
    expect(m.inventory()).toEqual(before);
    expect(m.trades()).toEqual([]);
  });
});

describe('lighting a firework', () => {
  /** A dreamer who carries `inventory` in a space over `sectors`, where the space's others join by `join`. */
  function night(sectors: readonly Sector[], spaceId: string, inventory: Inventory, character: Partial<Character> = {}) {
    const { space } = makeClockedSpace(makeWorld(sectors), spaceId);
    const join = (at: Point, name: string, options: { inventory?: Inventory; character?: Partial<Character> } = {}) => {
      const { outbox, sent } = recordingOutbox();
      return { id: attachPlayer(space, at, name, { outbox, spaceId, ...options }).entityId, sent };
    };
    const lighter = join({ x: 5, z: 5 }, 'lighter', { inventory, character });
    return { space, join, lighter, bag: () => space.snapshotForPlayer(lighter.id)!.inventory.bag };
  }

  it('takes one from the stack, the last with the stack, and shows each to all who see the sector, alike and no two the same', () => {
    const stack = fireworks(maxStack);
    const { space, join, lighter, bag } = night(makeSectorLine(), OUTDOOR_SPACE_ID, carrying({ bag: [stack] }));
    const [near, far] = [join({ x: 25, z: 5 }, 'near'), join({ x: 45, z: 5 }, 'far')];
    space.handleUseItem(stack.id, lighter.id);
    expect(bag()).toEqual([{ place: 0, item: { ...stack, count: maxStack - 1 } }]);
    expect(payloads(lighter.sent, 'inventory').at(-1)!.bag).toMatchObject([{ place: 0, item: { id: stack.id, count: maxStack - 1 } }]);
    for (let lit = 1; lit < maxStack; lit += 1) space.handleUseItem(stack.id, lighter.id);
    expect(bag()).toEqual([]);
    space.handleUseItem(stack.id, lighter.id);
    const shown = payloads(lighter.sent, 'firework');
    expect(shown.map(({ x, z }) => [x, z])).toEqual(Array.from({ length: maxStack }, () => [5, 5]));
    expect(new Set(shown.map(({ seed }) => seed)).size).toBe(maxStack);
    expect(payloads(near.sent, 'firework')).toEqual(shown);
    expect(payloads(far.sent, 'firework')).toEqual([]);
  });

  const openHall = interiorSector('Hall', { sky: true });
  delete openHall.brightness;
  it.each<[string, Sector, boolean]>([
    ['is refused in a room, and leaves the stack', interiorSector('Hall'), false],
    ['works in a room with no roof', openHall, true],
  ])('%s', (_label, room, lit) => {
    const stack = fireworks(2);
    const { space, lighter, bag } = night([room], 'Hall', carrying({ bag: [stack] }));
    space.handleUseItem(stack.id, lighter.id);
    expect(payloads(lighter.sent, 'firework')).toHaveLength(lit ? 1 : 0);
    expect(bag()).toEqual([{ place: 0, item: lit ? { ...fireworks(1), id: stack.id } : stack }]);
  });

  it('is refused to a fallen dreamer, and for an item that is not used up or not there', () => {
    const [stack, cap] = [fireworks(2), commonInstance('cap')];
    const inventory = carrying({ bag: [stack, cap] });
    const fallen = night(makeSectorLine(), OUTDOOR_SPACE_ID, inventory, FALLEN);
    fallen.space.handleUseItem(stack.id, fallen.lighter.id);
    const standing = night(makeSectorLine(), OUTDOOR_SPACE_ID, inventory);
    for (const id of [cap.id, 'gone']) standing.space.handleUseItem(id, standing.lighter.id);
    for (const { lighter, bag } of [fallen, standing]) {
      expect(bag()).toEqual(inventory.bag);
      expect(payloads(lighter.sent, 'firework')).toEqual([]);
    }
  });

  it('stands a sitting dreamer up', () => {
    const stack = fireworks(2);
    const { space, lighter } = night(makeSectorLine(), OUTDOOR_SPACE_ID, carrying({ bag: [stack] }));
    space.handleEmote('sit', lighter.id);
    space.handleUseItem(stack.id, lighter.id);
    expect(payloads(lighter.sent, 'posture').map(({ posture }) => posture.pose)).toEqual(['sitting', undefined]);
  });

  it('works while a nightmare fights the dreamer', () => {
    const { space, steps } = arena();
    const stack = fireworks(2);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(space, BESIDE_GHOST, 'fighter', { outbox, inventory: { ...wearing(CUDGEL), bag: carrying({ bag: [stack] }).bag } });
    attackGhost(space, entityId);
    steps(20);
    expect(payloads(sent, 'fight').at(-1)).toEqual({ on: true });
    space.handleUseItem(stack.id, entityId);
    expect(payloads(sent, 'firework')).toHaveLength(1);
  });
});
