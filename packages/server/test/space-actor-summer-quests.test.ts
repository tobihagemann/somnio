import { describe, expect, it } from 'vitest';
import {
  COMBAT,
  buildSpaceCollision,
  distance,
  drivesOff,
  facingToward,
  findPath,
  HANDLING,
  HATCHING,
  NO_QUESTS,
  OUTDOOR_SPACE_ID,
  QUESTS,
  monsterKind,
  namedElite,
  nightmareHealth,
  bundledModelRegistry,
  rasterizeWalkable,
  sectorPointInSpace,
  walkRasterInputs,
} from '@somnio/core';
import type { Character, ItemInstance, MonsterSpawn, Point, QuestId, QuestLog, Sector } from '@somnio/core';
import type { Posture, SomnioMessage, Thing } from '@somnio/protocol';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { loadSectorCache } from '../src/sectors/sectorCache.ts';
import {
  BESIDE_GHOST,
  COINS,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  STRIKER,
  WAND,
  arena,
  attackGhost,
  carrying,
  characterOf,
  energyOf,
  engage,
  face,
  payloads,
  progression,
  wearing,
  walkTo,
  wounded,
} from './support/combat.ts';
import { collectMessages, entities, entityMoves, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeMonsterSpawn, makeNPC, makeSector, makeWorld } from './support/sectorFactory.ts';

const registry = bundledModelRegistry();
const holding = (questId: QuestId, progress = QUESTS[questId].objectives.map(() => 0)): Partial<Character> => ({
  quests: { ...NO_QUESTS, active: [{ questId, progress }] },
});
const logOf = (space: Parameters<typeof characterOf>[0], entityId: string): QuestLog => characterOf(space, entityId).quests;
const POT: Point = { x: 5, z: 5 };
const BESIDE_POT: Point = { x: 5, z: 5.9 };
const POT_ID = 'thing:EarlySummer/pot-1';

/** Early Summer in little: three smudge pots, with whatever else a test puts there. */
const pots = (overrides: Partial<Sector> = {}): Partial<Sector> => ({
  name: 'EarlySummer',
  placements: [1, 2, 3].map((n) => ({ id: `pot-${n}`, modelId: 'smudge-pot', x: POT.x + 3 * (n - 1), z: POT.z, yaw: 0, elevation: 0 })),
  things: [1, 2, 3].map((n): Thing => ({ id: `pot-${n}`, placement: `pot-${n}`, group: 'smudge-pots', verb: 'light', doneModelId: 'smudge-pot-lit' })),
  ...overrides,
});
const steps = (seconds: number): number => Math.ceil(seconds / 0.05) + 1;

/** Walks a dreamer of the world to a point of the land's space by the way a tap finds, `stride` meters a step, and calls `each` after every step. They face `watched`, or south. */
function walker(world: ReturnType<typeof arena>, land: Sector) {
  const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [land] }, registry);
  const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, land))] };
  return (entityId: string, to: Point, stride: number, each: () => void = () => {}, watched?: () => Point): void => {
    for (const waypoint of findPath(grid, world.space.positionOf(entityId)!, to, [], new Set()).waypoints) {
      for (let left = Math.ceil(distance(world.space.positionOf(entityId)!, waypoint) / stride); left > 0; left -= 1) {
        const from = world.space.positionOf(entityId)!;
        const share = Math.min(1, stride / distance(from, waypoint));
        const next = { x: from.x + (waypoint.x - from.x) * share, z: from.z + (waypoint.z - from.z) * share };
        const facing = watched === undefined ? 0 : facingToward(next, watched(), 0);
        world.space.handleMove({ ...next, facing, gait: 'run', placementRevision: 0 }, entityId);
        world.steps(1);
        each();
      }
      expect(distance(world.space.positionOf(entityId)!, waypoint), `the way to (${waypoint.x}, ${waypoint.z})`).toBeLessThan(1e-9);
    }
  };
}

describe('handling a thing', () => {
  it('is done after its time, counted and named in the quest of whoever did it, and shown to everyone who sees them', () => {
    const world = arena(pots(), { ghost: false, registry });
    const lighter = attachPlayer(world.space, BESIDE_POT, 'lighter', { character: holding('smoke-for-the-swarm') });
    const { outbox, sent } = recordingOutbox();
    const other = attachPlayer(world.space, { x: 5, z: 4.1 }, 'other', { character: holding('smoke-for-the-swarm'), outbox });
    world.space.handleHandle(POT_ID, lighter.entityId);
    world.space.handleHandle(POT_ID, other.entityId);
    world.steps(steps(HANDLING.light.seconds) - 3);
    expect(logOf(world.space, lighter.entityId).active[0]!.progress).toEqual([0]);
    world.steps(4);
    expect(logOf(world.space, lighter.entityId).active).toEqual([{ questId: 'smoke-for-the-swarm', progress: [1], handled: [POT_ID] }]);
    expect(logOf(world.space, other.entityId).active[0]!.handled).toEqual([POT_ID]);
    const shown = (): unknown[] => payloads(sent, 'handling').flatMap(({ entityId, state }) => (entityId === lighter.entityId ? [state] : []));
    const once = ['begun', 'done'];
    expect(shown()).toEqual(once);
    world.space.handleHandle(POT_ID, lighter.entityId);
    expect(shown(), 'a thing done is no longer asked for').toEqual(once);
  });

  it('breaks the first off for a second begun meanwhile, and counts the second alone', () => {
    // The first two pots, both within reach of whoever stands between them.
    const second = { ...POT, x: POT.x + 1.4 };
    const world = arena(
      pots({
        placements: [POT, second, { ...POT, x: 12 }].map((at, index) => ({ id: `pot-${index + 1}`, modelId: 'smudge-pot', ...at, yaw: 0, elevation: 0 })),
      }),
      { ghost: false, registry },
    );
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, { x: POT.x + 0.7, z: 5.6 }, 'lighter', { character: holding('smoke-for-the-swarm'), outbox });
    const SECOND_ID = 'thing:EarlySummer/pot-2';
    const shown = (): [string, string][] => payloads(sent, 'handling').map(({ thingId, state }) => [thingId, state]);
    world.space.handleHandle(POT_ID, entityId);
    world.steps(steps(HANDLING.light.seconds / 2));
    world.space.handleHandle(SECOND_ID, entityId);
    const begun = [
      [POT_ID, 'begun'],
      [POT_ID, 'broken'],
      [SECOND_ID, 'begun'],
    ];
    expect(shown()).toEqual(begun);
    world.steps(steps(HANDLING.light.seconds / 2) + 1);
    expect(shown(), 'its own whole time, not what the first had left').toEqual(begun);
    world.steps(steps(HANDLING.light.seconds / 2));
    expect(shown()).toEqual([...begun, [SECOND_ID, 'done']]);
    expect(logOf(world.space, entityId).active).toEqual([{ questId: 'smoke-for-the-swarm', progress: [1], handled: [SECOND_ID] }]);
  });

  it('gets a dreamer who sits up as they begin, for everyone who sees them', () => {
    const world = arena(pots(), { ghost: false, registry });
    const { entityId } = attachPlayer(world.space, BESIDE_POT, 'lighter', { character: holding('smoke-for-the-swarm') });
    const { outbox, sent } = recordingOutbox();
    attachPlayer(world.space, { x: 5, z: 8 }, 'watcher', { outbox });
    const poses = (): (string | undefined)[] => payloads(sent, 'posture').flatMap((frame) => (frame.entityId === entityId ? [frame.posture.pose] : []));
    world.space.handleEmote('sit', entityId);
    expect(poses()).toEqual(['sitting']);
    world.space.handleHandle(POT_ID, entityId);
    expect(poses()).toEqual(['sitting', undefined]);
    world.steps(steps(HANDLING.light.seconds));
    expect(payloads(sent, 'handling').map(({ state }) => state)).toEqual(['begun', 'done']);
    expect(poses()).toEqual(['sitting', undefined]);
  });

  it('begins only for a quest that asks for it, and only within reach', async () => {
    const world = arena(pots(), { ghost: false, registry });
    const stranger = attachPlayer(world.space, BESIDE_POT, 'stranger');
    const far = attachPlayer(world.space, { x: 5, z: 8 }, 'far', { character: holding('smoke-for-the-swarm') });
    world.space.handleHandle(POT_ID, stranger.entityId);
    world.space.handleHandle(POT_ID, far.entityId);
    world.space.handleHandle('thing:EarlySummer/none', far.entityId);
    expect(payloads(await collectMessages(stranger.outbox), 'handling')).toEqual([]);
  });

  it('breaks off as the dreamer walks off or a nightmare strikes at them, a miss included, with nothing counted', async () => {
    const world = arena(pots({ monsterSpawns: [] }), { ghost: false, registry });
    const walker = attachPlayer(world.space, BESIDE_POT, 'walker', { character: holding('smoke-for-the-swarm') });
    world.space.handleHandle(POT_ID, walker.entityId);
    walkTo(world, walker.entityId, { x: 5, z: 6.1 });
    world.steps(steps(HANDLING.light.seconds));
    expect(logOf(world.space, walker.entityId).active[0]!.progress).toEqual([0]);
    expect(payloads(await collectMessages(walker.outbox), 'handling').map(({ state }) => state)).toEqual(['begun', 'broken']);

    const beside = { x: GHOST_AT.x, z: GHOST_AT.z + 1.6 };
    const struck = arena(
      {
        name: 'EarlySummer',
        placements: [{ id: 'pot-1', modelId: 'smudge-pot', ...beside, yaw: 0, elevation: 0 }],
        things: [{ id: 'pot-1', placement: 'pot-1', group: 'smudge-pots', verb: 'light', doneModelId: 'smudge-pot-lit' }],
      },
      { registry },
    );
    struck.dice.hit = false;
    const target = attachPlayer(struck.space, BESIDE_GHOST, 'target', { character: holding('smoke-for-the-swarm') });
    struck.space.handleHandle(POT_ID, target.entityId);
    struck.steps(steps(HANDLING.light.seconds));
    expect(payloads(await collectMessages(target.outbox), 'handling').map(({ state }) => state)).toEqual(['begun', 'broken']);
    expect(logOf(struck.space, target.entityId).active[0]!.handled).toBeUndefined();
  });

  it('kneels to a thing its verb is done kneeling at, and stands up after', () => {
    const world = arena(
      {
        name: 'EarlySummer',
        placements: [{ id: 'pot-1', modelId: 'smudge-pot', ...POT, yaw: 0, elevation: 0 }],
        things: [{ id: 'pot-1', placement: 'pot-1', group: 'smudge-pots', verb: 'dig' }],
      },
      { ghost: false, registry },
    );
    const digger = attachPlayer(world.space, BESIDE_POT, 'digger', { character: holding('smoke-for-the-swarm') });
    const seen = async (): Promise<(string | undefined)[]> => payloads(await collectMessages(digger.outbox), 'posture').map(({ posture }) => posture.pose);
    world.space.handleHandle(POT_ID, digger.entityId);
    world.steps(steps(HANDLING.dig.seconds));
    return expect(seen()).resolves.toEqual(['kneeling', undefined]);
  });

  describe('dug out among others', () => {
    const HEALER: Partial<Character> = {
      progression: progression('healer', { touch: 2, 'drawing-back': 1, 'deep-mend': 1, renewal: 1 }),
      ...holding('smoke-for-the-swarm'),
    };
    const FAENIA = 'npc:EarlySummer/faenia';
    /** Beside the pot, within the swing of a digger west of it. */
    const EGG_AT: Point = { x: 4.65, z: 4.4 };

    /** A digger beside the pot with a hurt dreamer, a fallen one, a drop, and a carrier in reach. */
    function dig(character: Partial<Character> = HEALER, hand = MOONSTONE, at: Point = BESIDE_POT) {
      const world = arena(
        {
          name: 'EarlySummer',
          placements: [{ id: 'pot-1', modelId: 'smudge-pot', ...POT, yaw: 0, elevation: 0 }],
          things: [{ id: 'pot-1', placement: 'pot-1', group: 'smudge-pots', verb: 'dig' }],
          npcs: [makeNPC('faenia', { x: 6, z: 6.8 }, {})],
          monsterSpawns: [{ ...makeMonsterSpawn(EGG_AT), kind: 'brood-egg', hatches: { kind: 'brood-grub' } }],
        },
        { ghost: false, registry },
      );
      world.clock.ms = 60_000;
      world.space.step(0);
      const { outbox, sent } = recordingOutbox();
      const [spare, dropped] = ['8', '9'].map((n) => ({ ...CUDGEL, id: `00000000-0000-7000-8000-00000000000${n}` })) as [ItemInstance, ItemInstance];
      const { entityId: id } = attachPlayer(world.space, at, 'digger', {
        character,
        outbox,
        inventory: carrying({ coins: COINS, worn: [hand], bag: [spare, dropped] }),
      });
      const hurt = attachPlayer(world.space, { x: 5.8, z: 5.9 }, 'hurt', { character: wounded(50) }).entityId;
      const fallen = attachPlayer(world.space, { x: 5, z: 6.6 }, 'fallen', { character: wounded(0) }).entityId;
      world.space.handleDropItem(dropped.id, 90, id);
      const states = (): string[] => payloads(sent, 'handling').flatMap(({ entityId, state }) => (entityId === id ? [state] : []));
      return { ...world, id, sent, hurt, fallen, spare, states };
    }

    it.each<[string, (world: ReturnType<typeof dig>) => unknown]>([
      ['a fallen one', ({ space, id }) => space.handleHandle(POT_ID, id)],
      [
        'one dragging a body',
        ({ space, id, fallen }) => {
          space.handleTarget(fallen, id);
          space.handleDrag(true, fallen, id);
          space.handleHandle(POT_ID, id);
          space.handleDrag(false, undefined, id);
        },
      ],
      [
        'one in a channel',
        ({ space, id, hurt }) => {
          space.handleTarget(hurt, id);
          space.handleUseAbility('deep-mend', id);
          space.handleHandle(POT_ID, id);
        },
      ],
    ])('is not begun by %s', (name, attempt) => {
      const world = dig(name === 'a fallen one' ? { ...HEALER, ...wounded(0) } : HEALER);
      attempt(world);
      expect(world.states()).toEqual([]);
      if (name === 'a fallen one') return;
      world.steps(steps(2));
      world.space.handleHandle(POT_ID, world.id);
      expect(world.states()).toEqual(['begun']);
    });

    it.each<[string, (world: ReturnType<typeof dig>) => unknown]>([
      ['using an ability', ({ space, id }) => space.handleUseAbility('renewal', id)],
      ['sitting down', ({ space, id }) => space.handleEmote('sit', id)],
      ['waving', ({ space, id }) => space.handleEmote('wave', id)],
      ['standing up', ({ space, id }) => space.handleStand(undefined, id)],
      [
        'taking hold of a fallen one',
        ({ space, id, fallen }) => {
          space.handleTarget(fallen, id);
          space.handleDrag(true, fallen, id);
        },
      ],
      [
        'being pushed',
        ({ space, id, hurt }) => {
          space.handleTarget(id, hurt);
          space.handlePush(id, hurt);
        },
      ],
      [
        'being swapped',
        ({ space, id, hurt }) => {
          space.handleTarget(id, hurt);
          space.handleSwap(id, hurt);
        },
      ],
      ['pushing', ({ space, id, hurt }) => space.handlePush(hurt, id)],
      ['dropping an item', ({ space, id, spare }) => space.handleDropItem(spare.id, 0, id)],
      ['throwing coins', ({ space, id }) => space.handleDropCoins(10, 0, id)],
      ['picking up a drop', ({ space, id, sent }) => space.handlePickUp(payloads(sent, 'loot')[0]!.lootId, id)],
      ['speaking to a carrier', ({ space, id }) => space.handleInteract(FAENIA, id)],
      ['switching slot 1 on', ({ space, id }) => space.handleEngage(true, id)],
      ['giving the quest up', (world) => [world.space.handleAbandonQuest('smoke-for-the-swarm', world.id), world.steps(1)]],
    ])('is broken off by %s, with nothing counted', (_, deed) => {
      const world = dig();
      world.space.handleTarget(world.hurt, world.id);
      world.space.handleHandle(POT_ID, world.id);
      expect(world.states()).toEqual(['begun']);
      deed(world);
      expect(world.states()).toEqual(['begun', 'broken']);
      world.steps(steps(HANDLING.dig.seconds));
      expect(world.states()).toEqual(['begun', 'broken']);
      expect(logOf(world.space, world.id).active.flatMap(({ handled = [] }) => handled)).toEqual([]);
    });

    it.each<[string, (world: ReturnType<typeof dig>) => string, (world: ReturnType<typeof dig>, targetId: string) => unknown]>([
      [
        'mend',
        ({ hurt }) => hurt,
        ({ space, sent }, targetId) => {
          expect(payloads(sent, 'mend').map((frame) => frame.targetId)).toEqual([targetId]);
          expect(energyOf(space, targetId).healthCurrent).toBeGreaterThan(50);
        },
      ],
      [
        'raise',
        ({ fallen }) => fallen,
        ({ sent, id }, targetId) =>
          expect(payloads(sent, 'raising').map((frame) => [frame.targetId, frame.state, frame.healerIds])).toEqual([[targetId, 'holding', [id]]]),
      ],
    ])('is broken off by a %s of their own, with slot 1 on before it', (_, targetOf, expectDone) => {
      const world = dig();
      const targetId = targetOf(world);
      engage(world.space, targetId, world.id);
      world.space.handleHandle(POT_ID, world.id);
      expect(world.states()).toEqual(['begun']);
      world.steps(1);
      expect(world.states()).toEqual(['begun', 'broken']);
      expectDone(world, targetId);
      world.steps(steps(HANDLING.dig.seconds));
      expect(world.states()).toEqual(['begun', 'broken']);
      expect(logOf(world.space, world.id).active[0]!.handled).toBeUndefined();
    });

    it('is broken off by a swing of their own', () => {
      const world = dig({ ...STRIKER, ...holding('smoke-for-the-swarm') }, CUDGEL, { x: 4.2, z: 5 });
      face(world.space, world.id, EGG_AT);
      engage(world.space, GHOST, world.id);
      world.space.handleHandle(POT_ID, world.id);
      expect(world.states()).toEqual(['begun']);
      world.steps(1);
      expect(world.states()).toEqual(['begun', 'broken']);
      expect(payloads(world.sent, 'blow').map(({ attackerId }) => attackerId)).toEqual([world.id]);
    });
  });
});

describe('holding a place', () => {
  const TREE = QUESTS['still-as-the-tree'].objectives[0]!;
  const tree = TREE.kind === 'stay' ? TREE.place : undefined;

  it('counts the seconds stood there on end, and starts over on a step out', () => {
    const world = arena({ name: 'Savanna', size: { width: 30, depth: 30 } }, { ghost: false });
    const { entityId } = attachPlayer(world.space, { x: tree!.x, z: tree!.z }, 'tester', { character: holding('still-as-the-tree') });
    const progress = (): number => logOf(world.space, entityId).active[0]!.progress[0]!;
    world.steps(steps(12));
    expect(progress()).toBe(12);
    walkTo(world, entityId, { x: tree!.x + 2, z: tree!.z });
    world.steps(1);
    expect(progress()).toBe(0);
    walkTo(world, entityId, { x: tree!.x, z: tree!.z });
    world.steps(steps(25));
    expect(progress()).toBe(20);
    walkTo(world, entityId, { x: tree!.x + 2, z: tree!.z });
    world.steps(1);
    expect(progress(), 'met for good').toBe(20);
  });

  it('starts over on a step out and back in that come between two steps', () => {
    const world = arena({ name: 'Savanna', size: { width: 30, depth: 30 } }, { ghost: false });
    const { entityId } = attachPlayer(world.space, { x: tree!.x, z: tree!.z }, 'tester', { character: holding('still-as-the-tree') });
    const progress = (): number => logOf(world.space, entityId).active[0]!.progress[0]!;
    const report = (x: number): void => world.space.handleMove({ x, z: tree!.z, facing: 0, gait: 'run', placementRevision: 0 }, entityId);
    world.steps(steps(12));
    report(tree!.x + 0.6);
    report(tree!.x + 0.3);
    world.steps(1);
    expect(progress(), 'a move inside it').toBe(12);
    walkTo(world, entityId, { x: tree!.x + tree!.radius - 0.1, z: tree!.z });
    report(tree!.x + tree!.radius + 0.1);
    report(tree!.x + tree!.radius - 0.1);
    world.steps(1);
    expect(progress()).toBe(0);
    world.steps(steps(3));
    expect(progress()).toBe(3);
  });

  it('starts over on a fall there', () => {
    const spawn = makeMonsterSpawn({ x: tree!.x, z: tree!.z - 0.7 });
    const world = arena({ name: 'Savanna', size: { width: 30, depth: 30 }, monsterSpawns: [spawn] }, { ghost: false });
    world.clock.ms = 60_000;
    world.space.step(0);
    const { entityId } = attachPlayer(world.space, { x: tree!.x, z: tree!.z }, 'tester', { character: { ...holding('still-as-the-tree'), ...wounded(5) } });
    const progress = (): number => logOf(world.space, entityId).active[0]!.progress[0]!;
    world.dice.hit = false;
    world.steps(steps(6));
    expect(progress()).toBe(6);
    world.dice.hit = true;
    world.steps(steps(4));
    expect(energyOf(world.space, entityId).healthCurrent).toBe(0);
    expect(progress()).toBe(0);
  });

  it('starts over with the quest given up while standing there and taken on again', () => {
    const venator = makeNPC('venator', { x: tree!.x, z: tree!.z + 1 }, {});
    const world = arena({ name: 'Savanna', size: { width: 30, depth: 30 }, npcs: [venator] }, { ghost: false });
    const { entityId } = attachPlayer(world.space, { x: tree!.x, z: tree!.z }, 'tester', {
      character: { quests: { ...holding('still-as-the-tree').quests!, done: ['where-the-water-was'] } },
    });
    world.steps(steps(12));
    world.space.handleAbandonQuest('still-as-the-tree', entityId);
    world.steps(1);
    world.space.handleAcceptQuest('npc:Savanna/venator', 'still-as-the-tree', entityId);
    world.steps(1);
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual([0]);
  });

  it.each([
    [8.9, 0],
    [12, 10],
    [17, 0],
  ])('counts one of an hour only then: at %s, %i seconds', (hour, expected) => {
    const objective = QUESTS['rest-at-noon'].objectives[0]!;
    const place = objective.kind === 'stay' ? objective.place : undefined;
    const { space, clock } = makeClockedSpace(makeWorld([makeSector('WheatFields', { size: { width: 30, depth: 30 } })]), OUTDOOR_SPACE_ID, {
      worldSeconds: () => hour * 3600,
    });
    const { entityId } = attachPlayer(space, { x: place!.x, z: place!.z }, 'tester', { character: holding('rest-at-noon') });
    for (let step = 0; step < steps(11); step += 1) {
      clock.ms += 50;
      space.step(0.05);
    }
    expect(logOf(space, entityId).active[0]!.progress).toEqual([expected]);
  });

  it('starts over as its hour ends while the dreamer stands there', () => {
    const objective = QUESTS['rest-at-noon'].objectives[0]!;
    const place = objective.kind === 'stay' ? objective.place : undefined;
    let hour = 16.9;
    const { space, clock } = makeClockedSpace(makeWorld([makeSector('WheatFields', { size: { width: 30, depth: 30 } })]), OUTDOOR_SPACE_ID, {
      worldSeconds: () => hour * 3600,
    });
    const { entityId } = attachPlayer(space, { x: place!.x, z: place!.z }, 'tester', { character: holding('rest-at-noon') });
    const after = (seconds: number): number => {
      for (let step = 0; step < steps(seconds); step += 1) {
        clock.ms += 50;
        space.step(0.05);
      }
      return logOf(space, entityId).active[0]!.progress[0]!;
    };
    expect(after(6)).toBe(6);
    hour = 17;
    expect(after(1)).toBe(0);
    hour = 9;
    expect(after(5)).toBe(5);
  });
});

describe('leading a nightmare', () => {
  const pen = QUESTS['show-it-your-back'].objectives[0]!;
  const place = pen.kind === 'lead' ? pen.place : undefined;

  it('counts once it stands in the place and whoever it chases does not, and pens it there', async () => {
    const at = { x: place!.x, z: place!.z };
    const spawn: MonsterSpawn = { ...makeMonsterSpawn(at), kind: 'dust-rhino' };
    const world = arena({ name: 'Savanna', size: { width: 40, depth: 40 }, monsterSpawns: [spawn] }, { ghost: false });
    world.clock.ms = 60_000;
    world.space.step(0);
    const { entityId, outbox } = attachPlayer(world.space, { x: at.x, z: at.z + 1 }, 'tester', {
      character: holding('show-it-your-back'),
    });
    world.steps(4);
    expect(logOf(world.space, entityId).active[0]!.progress, 'inside with it').toEqual([0]);
    walkTo(world, entityId, { x: at.x, z: at.z + place!.radius + 0.3 });
    world.steps(1);
    expect(logOf(world.space, entityId).active[0]!.progress, 'still at its gate').toEqual([0]);
    walkTo(world, entityId, { x: at.x, z: at.z + place!.radius + 1 });
    world.steps(1);
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual([1]);
    world.steps(steps(5));
    world.space.flushMoves();
    const told = await collectMessages(outbox);
    expect(payloads(told, 'fight').map(({ on }) => on)).toEqual([true, false]);
    expect(
      entityMoves(told).findLast(({ id }) => id === GHOST),
      'walked to the middle of the pen',
    ).toMatchObject(at);
  });

  it('holds it there a minute, evading every swing, then lets it walk home and fight again', () => {
    const at = { x: place!.x, z: place!.z };
    const home = { x: at.x - 4, z: at.z };
    const spawn: MonsterSpawn = { ...makeMonsterSpawn(home), kind: 'dust-rhino' };
    const world = arena({ name: 'Savanna', size: { width: 40, depth: 40 }, monsterSpawns: [spawn] }, { ghost: false });
    world.clock.ms = 60_000;
    world.space.step(0);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, at, 'tester', {
      character: { ...STRIKER, ...holding('show-it-your-back') },
      inventory: wearing(CUDGEL),
      outbox,
    });
    world.dice.hit = false;
    world.steps(1);
    walkTo(world, entityId, { x: at.x + place!.radius + 1.2, z: at.z });
    world.steps(steps(4));
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual([1]);
    const stands = (): Point | undefined => {
      world.space.flushMoves();
      return entityMoves(sent).findLast(({ id }) => id === GHOST);
    };
    const blows = () => payloads(sent, 'blow').filter(({ attackerId }) => attackerId === entityId);
    const swingBeside = (point: Point): void => {
      walkTo(world, entityId, { x: point.x + 0.8, z: point.z });
      face(world.space, entityId, point);
      engage(world.space, GHOST, entityId);
      world.steps(2);
      world.space.handleEngage(false, entityId);
    };
    world.dice.hit = true;
    swingBeside(at);
    expect(blows()).toEqual([{ attackerId: entityId, targetId: GHOST, hit: false, evaded: true }]);
    world.steps(steps(50));
    expect(stands()).toMatchObject(at);
    expect(payloads(sent, 'fight').at(-1)).toEqual({ on: false });
    // Out of its notice, both in the pen and at home.
    walkTo(world, entityId, { x: at.x + 6, z: at.z });
    world.steps(steps(20));
    expect(stands()).toMatchObject(home);
    swingBeside(home);
    expect(blows()).toHaveLength(2);
    expect(blows()[1]).toMatchObject({ hit: true });
    expect(blows()[1]!.evaded).toBeUndefined();
    expect(payloads(sent, 'fight').at(-1)).toEqual({ on: true });
  });

  it('heals it where it is penned, as if it had given up', () => {
    const at = { x: place!.x, z: place!.z };
    const world = arena(
      { name: 'Savanna', size: { width: 40, depth: 40 }, monsterSpawns: [{ ...makeMonsterSpawn(at), kind: 'dust-rhino' }] },
      { ghost: false },
    );
    world.clock.ms = 60_000;
    world.space.step(0);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, { x: at.x, z: at.z + 1 }, 'tester', {
      character: { ...STRIKER, ...holding('show-it-your-back') },
      inventory: wearing(CUDGEL),
      outbox,
    });
    face(world.space, entityId, at);
    engage(world.space, GHOST, entityId);
    world.steps(steps(3));
    world.space.handleEngage(false, entityId);
    const condition = () => payloads(sent, 'condition').findLast((told) => told.entityId === GHOST)?.condition;
    expect(condition()).toBe('grazed');
    walkTo(world, entityId, { x: at.x, z: at.z + place!.radius + 1 });
    world.steps(1);
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual([1]);
    world.steps(steps(COMBAT.giveUpHealSeconds));
    expect(condition()).toBe('hale');
    world.space.flushMoves();
    expect(entityMoves(sent).findLast(({ id }) => id === GHOST)).toMatchObject(at);
  });

  it('counts for a dreamer who backs out of the pen round its corner at 1.5 m a second, facing it close before them', () => {
    const land = loadSectorCache(DEV_SECTORS_DIRECTORY).get('Savanna')!;
    const at = (x: number, z: number): Point => sectorPointInSpace(land, { x, z });
    const world = arena({ ...land, monsterSpawns: [{ ...makeMonsterSpawn({ x: 29.6, z: 34 }), kind: 'dust-rhino' }] }, { ghost: false, registry });
    world.clock.ms = 120_000;
    world.space.step(0);
    world.dice.hit = false;
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, at(29.6, 32), 'tester', { character: holding('show-it-your-back'), outbox });
    const rhino = (): Point => {
      world.space.flushMoves();
      return entityMoves(sent).findLast(({ id }) => id === GHOST)!;
    };
    const walk = walker(world, land);
    walk(entityId, at(29.4, 26.4), 0.16);
    world.steps(steps(1));
    const progress = () => logOf(world.space, entityId).active[0]!.progress[0];
    expect(progress()).toBe(0);
    let apart: number | undefined;
    const look = (): void => {
      if (progress() === 1) apart ??= distance(rhino(), world.space.positionOf(entityId)!);
    };
    walk(entityId, at(31.5, 31.5), 0.075, look, rhino);
    expect(apart).toBeLessThan(1.5);
  });

  it('counts a second one led there too, which keeps out of the first and walks home at once', () => {
    const at = { x: place!.x, z: place!.z };
    const rhino = (id: string, home: Point): MonsterSpawn => ({ ...makeMonsterSpawn(home), id, kind: 'dust-rhino' });
    const far = { x: at.x, z: at.z - 9 };
    const world = arena({ name: 'Savanna', size: { width: 40, depth: 40 }, monsterSpawns: [rhino('first', at), rhino('second', far)] }, { ghost: false });
    world.clock.ms = 60_000;
    world.space.step(0);
    world.dice.hit = false;
    const { outbox, sent } = recordingOutbox();
    const stands = (id: string): Point => {
      world.space.flushMoves();
      return entityMoves(sent).findLast((move) => move.id === id) ?? { [GHOST]: at, 'monster:2': far }[id]!;
    };
    let nearest = Infinity;
    const wait = (seconds: number, until: () => boolean = () => false): void => {
      for (let waited = 0; waited < steps(seconds) && !until(); waited += 1) {
        world.steps(1);
        nearest = Math.min(nearest, distance(stands(GHOST), stands('monster:2')));
      }
    };
    const lead = (name: string, from: Point): void => {
      const { entityId } = attachPlayer(world.space, from, name, { character: holding('show-it-your-back'), outbox });
      world.steps(4);
      walkTo(world, entityId, { x: at.x, z: at.z + place!.radius + 1 });
      wait(15, () => logOf(world.space, entityId).active[0]!.progress[0] === 1);
      expect(logOf(world.space, entityId).active[0]!.progress, name).toEqual([1]);
      walkTo(world, entityId, { x: at.x + 9, z: at.z + 8 });
    };
    lead('one', { x: at.x, z: at.z + 1 });
    lead('two', { x: far.x, z: far.z + 1 });
    wait(20, () => distance(stands('monster:2'), far) < 0.01);
    expect(stands('monster:2')).toMatchObject(far);
    expect(stands(GHOST)).toMatchObject(at);
    expect(nearest).toBeGreaterThanOrEqual(2 * monsterKind('dust-rhino').radius - 1e-6);
  });

  it('pens a nightmare led to one place while another is penned at another', () => {
    const at = { x: place!.x, z: place!.z };
    const objective = QUESTS['bring-him-to-bed'].objectives[0]!;
    const moss = (objective.kind === 'lead' ? objective.place : undefined)!;
    const size = { width: 40, depth: 40 };
    const village = makeSector('TrollVillage', {
      size,
      origin: { x: 40, z: 0 },
      monsterSpawns: [{ ...makeMonsterSpawn({ x: moss.x, z: moss.z }), kind: 'moss-troll' }],
    });
    const savanna = { name: 'Savanna', size, monsterSpawns: [{ ...makeMonsterSpawn(at), kind: 'dust-rhino' as const }] };
    const world = arena(savanna, { ghost: false, sectors: [village] });
    world.clock.ms = 60_000;
    world.space.step(0);
    world.dice.hit = false;
    const lead = (quest: QuestId, from: Point): SomnioMessage[] => {
      const { outbox, sent } = recordingOutbox();
      const { entityId } = attachPlayer(world.space, { x: from.x, z: from.z - 1 }, quest, { character: holding(quest), outbox });
      world.steps(4);
      walkTo(world, entityId, { x: from.x, z: from.z - 4 });
      world.steps(steps(6));
      expect(logOf(world.space, entityId).active[0]!.progress, quest).toEqual([1]);
      return sent;
    };
    lead('show-it-your-back', at);
    const told = lead('bring-him-to-bed', sectorPointInSpace(village, moss));
    expect(payloads(told, 'posture').map(({ posture }) => posture)).toEqual([{ pose: 'lying' }]);
  });

  /**
   * Troll Village with a Moss Troll and the `followers` besides, and a dreamer who has had the troll follow them into
   * the turf bed from `behind` meters off and stopped just past its pillow. With `taken`, somebody stands in the bed.
   */
  function ledToBed(followers: MonsterSpawn[] = [], { taken = false, behind = 2.2, stride = 0.1 } = {}) {
    const land = loadSectorCache(DEV_SECTORS_DIRECTORY).get('TrollVillage')!;
    const at = (x: number, z: number): Point => sectorPointInSpace(land, { x, z });
    const troll: MonsterSpawn = { ...makeMonsterSpawn({ x: 37.4, z: 34.2 - behind }), kind: 'moss-troll' };
    const world = arena({ ...land, monsterSpawns: [troll, ...followers] }, { ghost: false, registry });
    world.clock.ms = 120_000;
    world.space.step(0);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, at(37.4, 34.2), 'tester', { character: holding('bring-him-to-bed'), outbox });
    world.dice.hit = false;
    const objective = QUESTS['bring-him-to-bed'].objectives[0]!;
    const lies = (objective.kind === 'lead' ? objective.bed : undefined)!;
    const bed = { ...at(lies.x, lies.z), facing: lies.facing };
    if (taken) attachPlayer(world.space, bed, 'in-bed');
    const walk = walker(world, land);
    const runThrough = (runner: string, each?: () => void): void => {
      for (const tapped of [at(37.1, 37.7), at(37.9, 39.5)]) walk(runner, tapped, stride, each);
    };
    runThrough(entityId);
    for (let waited = 0; logOf(world.space, entityId).active[0]!.progress[0] === 0 && waited < steps(4); waited += 1) world.steps(1);
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual([1]);
    const stands = (id: string): Point | undefined => {
      world.space.flushMoves();
      return entityMoves(sent).findLast((move) => move.id === id);
    };
    return { world, entityId, at, bed, stands, told: sent, runThrough };
  }

  it('counts for a dreamer who has a Moss Troll follow them into the turf bed and stops just past its pillow, and has him sleep there, stand up, and only then walk home', async () => {
    const { world, at, bed, stands, told } = ledToBed();
    const poses = (): Posture[] => payloads(told, 'posture').flatMap(({ entityId, posture }) => (entityId === GHOST ? [posture] : []));
    const inBed = { x: expect.closeTo(bed.x, 9), z: expect.closeTo(bed.z, 9), facing: bed.facing };
    const until = (happens: () => boolean): void => {
      for (let waited = 0; !happens() && waited < steps(70); waited += 1) world.steps(1);
    };
    until(() => poses().length === 1);
    const lay = world.clock.ms;
    world.steps(steps(1));
    expect(stands(GHOST)).toMatchObject(inBed);
    expect(poses()).toEqual([{ pose: 'lying' }]);
    const late = attachPlayer(world.space, at(37.9, 39.9), 'late');
    expect(entities(await collectMessages(late.outbox)).find(({ id }) => id === GHOST)).toMatchObject({ ...inBed, posture: { pose: 'lying' } });
    until(() => poses().length === 2);
    const rose = world.clock.ms;
    expect(poses()).toEqual([{ pose: 'lying' }, {}]);
    expect((rose - lay) / 1000).toBeCloseTo(55, 0);
    until(() => distance(stands(GHOST)!, bed) > 0.01);
    expect((world.clock.ms - rose) / 1000).toBeCloseTo(4.5, 0);
  });

  it.each([1.2, 3, 4])('counts for a dreamer who runs through with him %s m behind, and has him sleep there', (behind) => {
    const { world, told } = ledToBed([], { behind, stride: 0.16 });
    world.steps(steps(8));
    expect(payloads(told, 'posture').map(({ entityId, posture }) => [entityId, posture])).toEqual([[GHOST, { pose: 'lying' }]]);
  });

  it('sends him home without a sleep where somebody stands in the bed', () => {
    const { world, bed, stands, told } = ledToBed([], { taken: true });
    const poses = (): number => payloads(told, 'posture').filter(({ entityId }) => entityId === GHOST).length;
    world.steps(steps(50));
    expect(distance(stands(GHOST)!, bed), 'waiting beside it').toBeLessThan(3);
    world.steps(steps(25));
    expect(distance(stands(GHOST)!, bed)).toBeGreaterThan(3);
    expect(poses()).toBe(0);
  });

  it.each([
    ['led to the bed', true],
    ['only after somebody', false],
  ])('keeps a second troll %s out of the first, who sleeps on alone', (_, asked) => {
    const { world, at, bed, stands, told, runThrough } = ledToBed([{ ...makeMonsterSpawn({ x: 36.6, z: 24 }), id: 'second', kind: 'moss-troll' }]);
    world.steps(steps(6));
    const { entityId: late } = attachPlayer(world.space, at(37.2, 26), 'late', asked ? { character: holding('bring-him-to-bed') } : {});
    world.steps(steps(0.5));
    let nearest = Infinity;
    const look = (): void => void (nearest = Math.min(nearest, distance(stands(GHOST)!, stands('monster:2')!)));
    runThrough(late, look);
    for (let waited = 0; waited < steps(12); waited += 1) {
      world.steps(1);
      look();
    }
    expect(logOf(world.space, late).active.map(({ progress }) => progress)).toEqual(asked ? [[1]] : []);
    expect(nearest).toBeGreaterThanOrEqual(2 * monsterKind('moss-troll').radius - 1e-6);
    if (asked) expect(distance(stands('monster:2')!, bed), 'on his way home').toBeGreaterThan(3);
    expect(payloads(told, 'posture').map(({ entityId }) => entityId)).toEqual([GHOST]);
  });

  it('leaves the way past it open to every other nightmare, though it lies in the only one', () => {
    const raider = (id: string, home: Point): MonsterSpawn => ({ ...makeMonsterSpawn(home), id, kind: 'troll-raider' });
    const { world, at, stands, runThrough } = ledToBed([raider('raider-1', { x: 35.4, z: 24 }), raider('raider-2', { x: 36.6, z: 24 })]);
    world.steps(steps(6));
    const { entityId: late } = attachPlayer(world.space, at(37.2, 26.5), 'late');
    world.steps(steps(0.5));
    runThrough(late);
    const nearest = [Infinity, Infinity];
    for (let waited = 0; waited < steps(6); waited += 1) {
      world.steps(1);
      ['monster:2', 'monster:3'].forEach((id, index) => (nearest[index] = Math.min(nearest[index]!, distance(stands(id)!, world.space.positionOf(late)!))));
    }
    expect(Math.max(...nearest)).toBeLessThan(2);
  });
});

describe('a named elite', () => {
  it('is always an elite of its trait, says its name, and counts for the quest that asks for it alone', async () => {
    const spawn: MonsterSpawn = { ...makeMonsterSpawn(GHOST_AT), kind: 'scythe-cricket', respawnSeconds: 720, named: 'old-rasp' };
    const world = arena(
      { name: 'PoppyMeadow', monsterSpawns: [spawn, { ...spawn, id: 'other', x: 3, z: 3, eliteChance: 0, named: undefined! }] },
      { ghost: false },
    );
    world.clock.ms = 60_000;
    world.space.step(0);
    const { outbox } = attachPlayer(world.space, { x: 18, z: 18 }, 'watcher');
    const [rasp, cricket] = entities(await collectMessages(outbox)).filter(({ kind }) => kind === 'monster');
    expect(rasp).toMatchObject({ name: 'Scythe Cricket', rank: 'elite', trait: namedElite('old-rasp').trait, named: 'old-rasp' });
    expect(cricket!.named).toBeUndefined();
    const asked = QUESTS['the-loudest-cricket'].objectives[0]!;
    expect(drivesOff(asked, 'scythe-cricket', 'PoppyMeadow', 'old-rasp')).toBe(true);
    expect(drivesOff(asked, 'scythe-cricket', 'PoppyMeadow')).toBe(false);
    expect(nightmareHealth(monsterKind('scythe-cricket'), 'elite')).toBeGreaterThan(monsterKind('scythe-cricket').health);
  });

  it.each([
    ['an ordinary one of its kind', undefined, [0]],
    ['it', 'old-rasp', [1]],
  ] as const)('is counted as driven off for %s: %s', (_, named, expected) => {
    const spawn: MonsterSpawn = { ...makeMonsterSpawn(GHOST_AT), kind: 'scythe-cricket', ...(named === undefined ? {} : { named }) };
    const world = arena({ name: 'PoppyMeadow', monsterSpawns: [spawn] }, { ghost: false });
    world.clock.ms = 60_000;
    world.space.step(0);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, BESIDE_GHOST, 'striker', {
      character: { progression: progression('fighter', { strike: 1000 }), ...holding('the-loudest-cricket') },
      inventory: wearing(CUDGEL),
      outbox,
    });
    attackGhost(world.space, entityId);
    world.steps(1);
    expect(payloads(sent, 'condition')).toContainEqual({ entityId: GHOST, condition: 'fallen' });
    expect(logOf(world.space, entityId).active[0]!.progress).toEqual(expected);
  });
});

describe('an egg', () => {
  const eggs = (count: number): MonsterSpawn[] =>
    Array.from({ length: count }, (_, index) => ({
      ...makeMonsterSpawn({ x: GHOST_AT.x + index, z: GHOST_AT.z }),
      id: `egg-${index + 1}`,
      kind: 'brood-egg',
      hatches: { kind: 'brood-grub', calmedBy: 'smudge-pots' },
    }));
  const comb = (count: number, character: Partial<Character> = {}) => {
    const world = arena(pots({ monsterSpawns: eggs(count) }), { ghost: false, registry });
    world.clock.ms = 60_000;
    world.space.step(0);
    const dreamer = attachPlayer(world.space, { x: 18, z: 18 }, 'tester', { character: { ...STRIKER, ...character }, inventory: wearing(CUDGEL) });
    const standing = async (): Promise<string[]> => {
      const late = attachPlayer(world.space, { x: 19, z: 19 }, `late-${world.clock.ms}`);
      const seen = entities(await collectMessages(late.outbox)).filter(({ kind }) => kind === 'monster');
      world.space.handOver(late.entityId, true);
      return seen.map(({ name }) => name).sort();
    };
    return { ...world, ...dreamer, standing };
  };

  it('hatches a grub once a dreamer came near and left it alone, and never more than three stand', async () => {
    const world = comb(5);
    world.steps(steps(HATCHING.seconds));
    expect(await world.standing()).toEqual(Array(5).fill('Brood Egg'));
    walkTo(world, world.entityId, { x: GHOST_AT.x + 2, z: GHOST_AT.z + 4 });
    world.steps(1);
    walkTo(world, world.entityId, { x: 18, z: 18 });
    world.steps(steps(HATCHING.seconds));
    expect(await world.standing()).toEqual(['Brood Egg', 'Brood Egg', 'Brood Grub', 'Brood Grub', 'Brood Grub']);
    const told = payloads(await collectMessages(world.outbox), 'leave');
    expect(told.filter(({ hatched }) => hatched === true)).toHaveLength(3);
    world.steps(steps(200));
    expect(await world.standing(), 'each grub keeps the slot of its egg').toEqual(['Brood Egg', 'Brood Egg', 'Brood Grub', 'Brood Grub', 'Brood Grub']);
  });

  it.each([
    ['hatches', 'thin-the-swarm', ['Brood Grub', 'Ghost']],
    ['rests, calmed for whoever fights there,', 'smoke-for-the-swarm', ['Brood Egg', 'Ghost']],
  ] as const)('%s as a nightmare beside it begins a fight', (_, done, expected) => {
    const beside = { ...eggs(1)[0]!, x: GHOST_AT.x - 3.5 };
    const world = arena(pots({ monsterSpawns: [makeMonsterSpawn(GHOST_AT), { ...beside, id: 'egg' }] }), { ghost: false, registry });
    world.clock.ms = 60_000;
    world.space.step(0);
    world.dice.hit = false;
    const { outbox, sent } = recordingOutbox();
    // In the Ghost's notice, and out of the egg's.
    attachPlayer(world.space, { x: GHOST_AT.x + 3, z: GHOST_AT.z }, 'tester', { character: { quests: { ...NO_QUESTS, done: [done] } }, outbox });
    world.steps(steps(HATCHING.seconds + 1));
    expect(payloads(sent, 'fight')).toEqual([{ on: true }]);
    const late = recordingOutbox();
    attachPlayer(world.space, { x: 19, z: 19 }, 'late', { outbox: late.outbox });
    const standing = entities(late.sent).filter(({ kind }) => kind === 'monster');
    expect(standing.map(({ name }) => name).sort()).toEqual(expected);
  });

  it('holds nobody in a fight while their harm runs on it', () => {
    const world = comb(1);
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(world.space, { x: GHOST_AT.x, z: GHOST_AT.z + 3 }, 'mystic', {
      character: {
        progression: progression(
          'mystic',
          {},
          { spec: 'mystic-shadow', bars: { 'mystic-shadow': ['creeping-dark', undefined, undefined, undefined, undefined] } },
        ),
      },
      inventory: wearing(WAND),
      outbox,
    });
    world.space.handleTarget(GHOST, entityId);
    world.space.handleUseAbility('creeping-dark', entityId);
    world.steps(steps(2.5));
    expect(payloads(sent, 'landed').filter(({ targetId }) => targetId === GHOST).length).toBeGreaterThan(1);
    expect(payloads(sent, 'fight')).toEqual([]);
  });

  it('rests while the only dreamer near lit all the pots that calm the comb', async () => {
    const world = comb(2, { quests: { active: [], done: ['smoke-for-the-swarm'], bounties: [] } });
    walkTo(world, world.entityId, { x: GHOST_AT.x, z: GHOST_AT.z + 1 });
    world.steps(steps(HATCHING.seconds * 2));
    expect(await world.standing()).toEqual(['Brood Egg', 'Brood Egg']);
  });

  it('counts broken toward its quest, pays nothing, and holds nobody in a fight', async () => {
    const world = comb(1, holding('before-they-hatch'));
    walkTo(world, world.entityId, { x: GHOST_AT.x, z: GHOST_AT.z + 0.6 });
    face(world.space, world.entityId, GHOST_AT);
    engage(world.space, GHOST, world.entityId);
    await collectMessages(world.outbox);
    world.steps(steps(8));
    expect(logOf(world.space, world.entityId).active[0]!.progress).toEqual([1]);
    const told = await collectMessages(world.outbox);
    expect(payloads(told, 'inventory')).toEqual([]);
    expect(payloads(told, 'loot')).toEqual([]);
    expect(payloads(told, 'progression')).toEqual([]);
    expect(payloads(told, 'fight').at(-1)?.on ?? false).toBe(false);
  });

  it('of a newt pays nothing broken in time, and the newt it hatches pays once', () => {
    const newtEgg: MonsterSpawn = { ...makeMonsterSpawn(GHOST_AT), kind: 'newt-egg', hatches: { kind: 'melt-newt' } };
    const paidFor = (waits: number): { named: string[]; paid: number } => {
      const world = arena({ name: 'ThawRivers', monsterSpawns: [newtEgg] }, { ghost: false, registry });
      world.clock.ms = 60_000;
      world.space.step(0);
      const { outbox, sent } = recordingOutbox();
      const at = { x: GHOST_AT.x, z: GHOST_AT.z + 0.6 };
      const { entityId } = attachPlayer(world.space, at, 'tester', { character: STRIKER, inventory: wearing(CUDGEL), outbox });
      world.steps(steps(waits));
      const { id, name } = entities(sent).findLast(({ kind }) => kind === 'monster')!;
      const before = sent.length;
      face(world.space, entityId, GHOST_AT);
      engage(world.space, id, entityId);
      world.steps(steps(40));
      const told = sent.slice(before);
      const fallen = payloads(told, 'condition').filter(({ entityId: body, condition }) => body === id && condition === 'fallen');
      return { named: fallen.map(() => name), paid: payloads(told, 'progression').length };
    };
    expect(paidFor(1)).toEqual({ named: ['Newt Egg'], paid: 0 });
    expect(paidFor(HATCHING.seconds + 1)).toEqual({ named: ['Melt Newt'], paid: 1 });
  });
});

it('wakes a sleeper for whoever rang their bell alone', async () => {
  const bell = { x: 5, z: 5 };
  const world = arena(
    {
      name: 'PoppyMeadow',
      placements: [{ id: 'bell', modelId: 'smudge-pot', ...bell, yaw: 0, elevation: 0 }],
      things: [{ id: 'bell', placement: 'bell', group: 'wake-bells', verb: 'ring' }],
      npcs: [{ ...makeNPC('iter', { x: 7, z: 5 }, {}), pose: 'lying', wokenBy: 'bell' }],
    },
    { ghost: false, registry },
  );
  const recorded = recordingOutbox();
  const ringer = attachPlayer(world.space, { x: 5, z: 5.9 }, 'ringer', { character: holding('wake-them-gently'), outbox: recorded.outbox });
  const other = attachPlayer(world.space, { x: 9, z: 9 }, 'other');
  const poses = (messages: readonly SomnioMessage[]): (string | undefined)[] => [
    ...entities(messages).flatMap(({ kind, posture }) => (kind === 'npc' ? [posture?.pose] : [])),
    ...payloads(messages, 'posture').flatMap(({ entityId, posture }) => (entityId.startsWith('npc:') ? [posture.pose] : [])),
  ];
  world.space.handleHandle('thing:PoppyMeadow/bell', ringer.entityId);
  world.steps(steps(HANDLING.ring.seconds));
  expect(poses(recorded.sent)).toEqual(['lying', 'sitting']);
  world.space.handleAbandonQuest('wake-them-gently', ringer.entityId);
  expect(poses(recorded.sent)).toEqual(['lying', 'sitting', 'lying']);
  expect(poses(await collectMessages(other.outbox))).toEqual(['lying']);
});

it('gives the load of a quest that carries one as the quest is taken on, and again at its giver after a fall', () => {
  const messor = makeNPC('messor', { x: 5, z: 5 }, {});
  const world = arena({ name: 'WheatFields', npcs: [messor] }, { ghost: false });
  const { entityId } = attachPlayer(world.space, { x: 5, z: 6 }, 'carrier', {
    character: { quests: { ...NO_QUESTS, done: ['the-fattest-rat'] } },
  });
  world.space.handleAcceptQuest('npc:WheatFields/messor', 'bread-before-dark', entityId);
  expect(logOf(world.space, entityId).active).toEqual([{ questId: 'bread-before-dark', progress: [1, 0] }]);

  const fallen = attachPlayer(world.space, { x: 5, z: 4 }, 'fallen', { character: holding('bread-before-dark') });
  world.space.handleInteract('npc:WheatFields/messor', fallen.entityId);
  expect(logOf(world.space, fallen.entityId).active[0]!.progress).toEqual([1, 0]);
});
