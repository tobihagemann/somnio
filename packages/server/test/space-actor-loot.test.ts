import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ITEM_DROP_RADIUS,
  MAX_PERSONAL_DROPS,
  MAX_SHARED_DROPS,
  OUTDOOR_SPACE_ID,
  SCATTER_DISTANCE,
  SHARED_LOOT_SECONDS,
  THROW_DISTANCE,
  coinPileSize,
  distance,
  monsterKind,
  setPieceItem,
  withinPickupReach,
} from '@somnio/core';
import type { Inventory, ItemInstance, Point } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { LootKind, SomnioMessage } from '@somnio/protocol';
import { common } from '../../core/test/support/items.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { PersonalDrops } from '../src/world/personalDrops.ts';
import { seededRandom } from '../src/world/random.ts';
import type { PlayerCheckpoint, SpaceActor } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  COINS,
  CUDGEL,
  FULL_VIGIL,
  GHOST_AT,
  MOONSTONE,
  RESPAWN_MS,
  STRIKER,
  arena,
  attackGhost,
  carrying,
  coinsOf,
  payloads,
  runSwings,
  strike,
  wounded,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeMonsterSpawn, makeSector, makeSectorLine, makeWorld } from './support/sectorFactory.ts';
import type { AttachPlayerOptions } from './support/sectorFactory.ts';

/** The item every dreamer sharing the Ghost finds where it was driven off, in an arena with drops, whose rolls of 0 give a rare first. */
const DAGGER_DROP = { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'rare' } as const;

/** Caps enough to fill a bag, their ids in the order a dreamer came by them. */
const FULL_BAG: ItemInstance[] = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({
  id: `00000000-0000-7000-8000-${String(index + 10).padStart(12, '0')}`,
  ...common('cap'),
}));

/** A dreamer on a recording outbox. */
function join(space: SpaceActor, at: Point, name: string, inventory: Inventory = carrying(), character: AttachPlayerOptions['character'] = {}) {
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(space, at, name, { outbox, inventory, character });
  return { entityId, sent };
}

/**
 * An arena with drops where a Fighter beside the Ghost drives it off with three swings. Bystanders
 * join first, `near` within the share radius and `far` beyond it.
 */
function driveOff(strikerInventory: Inventory = carrying({ worn: [CUDGEL] })) {
  const fight = arena({}, { drops: true });
  const { clock, space } = fight;
  const near = join(space, { x: 10, z: 15.9 }, 'near');
  const far = join(space, { x: 10, z: 16.1 }, 'far');
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(space, BESIDE_GHOST, 'striker', { outbox, character: STRIKER, inventory: strikerInventory });
  const striker = { entityId, sent };
  attackGhost(space, entityId);
  runSwings({ space, clock }, 3);
  const lootOf = (dreamer: { sent: SomnioMessage[] }) => dropsOf(dreamer, 'item')[0]!.lootId;
  return { ...fight, striker, near, far, lootOf };
}

/** Every drop of the kind the dreamer was shown, in the order it was. */
const dropsOf = (dreamer: { sent: SomnioMessage[] }, kind: LootKind) => payloads(dreamer.sent, 'loot').filter(({ contents }) => contents.kind === kind);
/** The ids of the drops of the kind the dreamer was told are gone, in the order they went. */
const goneOf = (dreamer: { sent: SomnioMessage[] }, kind: LootKind) => {
  const shown = new Set(dropsOf(dreamer, kind).map(({ lootId }) => lootId));
  return gone(dreamer).flatMap(({ lootId }) => (shown.has(lootId) ? [lootId] : []));
};

const gone = (dreamer: { sent: SomnioMessage[] }) => payloads(dreamer.sent, 'lootGone');
const pickedUp = (dreamer: { sent: SomnioMessage[] }) => payloads(dreamer.sent, 'inventory').flatMap((inventory) => inventory.pickedUp ?? []);
const dropped = (dreamer: { sent: SomnioMessage[] }) => payloads(dreamer.sent, 'inventory').flatMap((inventory) => inventory.dropped ?? []);

/** Walks the dreamer along their line of z to `toX` in accepted moves, a second of clock apart. */
function walkTo(space: SpaceActor, clock: { ms: number }, entityId: string, toX: number): void {
  const { z, ...at } = space.snapshotForPlayer(entityId)!.character.position;
  let x = at.x;
  while (x !== toX) {
    x = toX > x ? Math.min(x + 1.5, toX) : Math.max(x - 1.5, toX);
    clock.ms += 1000;
    space.handleMove({ x, z, facing: 0, gait: 'jog', placementRevision: 0 }, entityId);
  }
}

/**
 * Where a dreamer's drops scatter to from where the Ghost stood, as near as a scatter goes: rolls of
 * 0 fan the two out from south, the coins first and the dagger north.
 */
const SCATTERED = {
  coins: { x: GHOST_AT.x, z: GHOST_AT.z + SCATTER_DISTANCE.min },
  dagger: { x: GHOST_AT.x, z: GHOST_AT.z - SCATTER_DISTANCE.min },
};
/** In reach of the Ghost and of the dagger, north of the one and south of the other. */
const NORTH_OF_GHOST: Point = { x: GHOST_AT.x, z: GHOST_AT.z - 0.7 };
/** North of the Ghost, within reach of the dagger. */
const BY_THE_DAGGER = { x: 10, z: 9.4, facing: 180, gait: 'jog', placementRevision: 0 } as const;

describe('a drop', () => {
  it("scatters from where the nightmare was driven off for each dreamer sharing it, fanned out apart from the others' and the coins first, sent to that dreamer alone", () => {
    const { striker, near, far, lootOf } = driveOff();
    const share = { kind: 'coins', amount: monsterKind('ghost').bounty / 2 };
    for (const dreamer of [striker, near]) {
      expect(payloads(dreamer.sent, 'loot')).toEqual([
        { lootId: expect.any(String), ...SCATTERED.coins, contents: share, from: GHOST_AT },
        { lootId: lootOf(dreamer), ...SCATTERED.dagger, contents: DAGGER_DROP, from: GHOST_AT },
      ]);
    }
    expect(lootOf(near)).not.toBe(lootOf(striker));
    expect(payloads(far.sent, 'loot')).toEqual([]);
  });

  it("is picked up into the bag from within reach, gone for its owner, and answered with what was picked up, requiring the nightmare's level", () => {
    const { space, striker, near, lootOf } = driveOff();
    space.handlePickUp(lootOf(near), striker.entityId);
    expect([gone(striker), gone(near), pickedUp(striker)]).toEqual([[], [], []]);

    space.handleMove(BY_THE_DAGGER, striker.entityId);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect(gone(striker)).toEqual([{ lootId: lootOf(striker), taken: true }]);
    expect(pickedUp(striker)).toEqual([DAGGER_DROP]);
    expect(space.snapshotForPlayer(striker.entityId)!.inventory.bag).toEqual([
      { place: 0, item: expect.objectContaining({ baseId: 'dagger', tier: 1, rarity: 'rare', requiredLevel: monsterKind('ghost').level }) },
    ]);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect(pickedUp(striker)).toHaveLength(1);
  });

  it('is refused out of reach and into a full bag, and stays where it lies', () => {
    const { space, striker, near, lootOf } = driveOff(carrying({ worn: [CUDGEL], bag: FULL_BAG }));
    space.handleMove(BY_THE_DAGGER, striker.entityId);
    space.handlePickUp(lootOf(near), near.entityId);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect([gone(near), pickedUp(near), gone(striker), pickedUp(striker)]).toEqual([[], [], [], []]);

    // Within reach, and with a cap worn out of the bag.
    space.handleMove({ x: 10.8, z: 9, facing: 0, gait: 'jog', placementRevision: 0 }, near.entityId);
    space.handlePickUp(lootOf(near), near.entityId);
    space.handleEquip(FULL_BAG[0]!.id, undefined, striker.entityId);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect([pickedUp(near), pickedUp(striker)]).toEqual([[DAGGER_DROP], [DAGGER_DROP]]);
  });

  it('lies for its owner alone wherever they stand: shown to no one else who comes into view of its sector, and not gone as its owner goes out of view', () => {
    const hits = { nextUInt32: () => 0 };
    const world = makeWorld(makeSectorLine({ west: { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] } }));
    const { clock, space } = makeClockedSpace(world, OUTDOOR_SPACE_ID, { random: hits, lootRandom: hits });
    clock.ms = RESPAWN_MS;
    space.step(0);
    const striker = join(space, NORTH_OF_GHOST, 'striker', carrying({ worn: [CUDGEL] }), STRIKER);
    const east = join(space, { x: 45, z: 10 }, 'east');
    attackGhost(space, striker.entityId);
    runSwings({ space, clock }, 3);
    const [drop] = dropsOf(striker, 'item');
    expect(drop?.contents).toEqual(DAGGER_DROP);

    walkTo(space, clock, east.entityId, 25);
    walkTo(space, clock, striker.entityId, 45);
    expect([payloads(east.sent, 'loot'), gone(striker)]).toEqual([[], []]);
    walkTo(space, clock, striker.entityId, NORTH_OF_GHOST.x);
    space.handlePickUp(drop!.lootId, striker.entityId);
    expect(pickedUp(striker)).toEqual([DAGGER_DROP]);
  });

  it('lies on the ground for hours on the clock of the space', () => {
    const { clock, space, striker, lootOf } = driveOff();
    clock.ms += 24 * 3600 * 1000;
    space.step(0);
    expect(gone(striker)).toEqual([]);
    space.handleMove(BY_THE_DAGGER, striker.entityId);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect(pickedUp(striker)).toEqual([DAGGER_DROP]);
  });
});

/**
 * The outdoor arena and the room `Hall`, each with a Ghost at `GHOST_AT`, on one clock and one
 * ledger of drops, as the world's spaces are, and a Fighter beside the outdoor Ghost whose drive-offs
 * each leave them a pile of coins and a dagger. `moveTo` hands them over to a space beside its Ghost on the same
 * outbox, as a door or a wake does.
 */
function twoArenas() {
  const ghost = { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] };
  const world = makeWorld([makeSector('TestSector', ghost), interiorSector('Hall', { size: { width: 20, depth: 20 }, ...ghost })]);
  const personalDrops = new PersonalDrops();
  const hits = { nextUInt32: () => 0 };
  const { clock, space: outdoors } = makeClockedSpace(world, OUTDOOR_SPACE_ID, { random: hits, lootRandom: hits, personalDrops });
  const { space: hall } = makeClockedSpace(world, 'Hall', { random: hits, lootRandom: hits, personalDrops, now: () => clock.ms });
  const spaceIds = new Map([
    [outdoors, OUTDOOR_SPACE_ID],
    [hall, 'Hall'],
  ]);
  const ghostsDriven = new Map([
    [outdoors, 0],
    [hall, 0],
  ]);
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(outdoors, NORTH_OF_GHOST, 'striker', { outbox, character: STRIKER, inventory: carrying({ worn: [CUDGEL] }) });
  const striker = { entityId, sent };
  let current = outdoors;
  /** Waits out the Ghost's respawn, resting, and drives the new one off with three swings. */
  const driveOffIn = (space: SpaceActor) => {
    clock.ms += RESPAWN_MS;
    space.step(RESPAWN_MS / 1000);
    const number = ghostsDriven.get(space)! + 1;
    ghostsDriven.set(space, number);
    strike({ space, clock }, `monster:${number}`, 3, entityId);
  };
  const moveTo = (space: SpaceActor) => {
    const { checkpoint, transient } = current.handOver(entityId, false)!;
    space.attach({ ...checkpoint.character, space: spaceIds.get(space)!, position: NORTH_OF_GHOST }, checkpoint.inventory, outbox, 0, 'en', transient);
    current = space;
  };
  return { outdoors, hall, personalDrops, striker, driveOffIn, moveTo };
}

/** The frames the dreamer was sent since `mark` frames in. */
const since = (dreamer: { sent: SomnioMessage[] }, mark: number) => ({ sent: dreamer.sent.slice(mark) });

describe("a drop from a nightmare across the world's spaces", () => {
  it('waits for its owner through a door and a wake, and is sent again without its throw as they come back into its space', () => {
    const { outdoors, hall, striker, driveOffIn, moveTo } = twoArenas();
    driveOffIn(outdoors);
    const lying = payloads(striker.sent, 'loot').map(({ from: _from, ...drop }) => drop);
    expect(lying.map(({ contents }) => contents.kind)).toEqual(['coins', 'item']);

    let mark = striker.sent.length;
    moveTo(hall);
    expect(payloads(since(striker, mark).sent, 'loot')).toEqual([]);
    mark = striker.sent.length;
    moveTo(outdoors);
    const back = since(striker, mark).sent;
    expect(payloads(back, 'loot')).toEqual(lying);
    expect(back.at(-1)).toEqual({ tag: 'loot', payload: lying.at(-1) });
    mark = striker.sent.length;
    // A wake hands the dreamer over as a door does, here into the space the drop lies in.
    moveTo(outdoors);
    expect(payloads(since(striker, mark).sent, 'loot')).toEqual(lying);
    expect(gone(striker)).toEqual([]);

    mark = striker.sent.length;
    outdoors.handlePickUp(lying.at(-1)!.lootId, striker.entityId);
    expect(pickedUp(since(striker, mark))).toEqual([DAGGER_DROP]);
  });

  it('is gone once its owner leaves the world, so a new login of theirs finds none', () => {
    const { outdoors, hall, personalDrops, striker, driveOffIn, moveTo } = twoArenas();
    driveOffIn(outdoors);
    moveTo(hall);
    driveOffIn(hall);
    const daggers = dropsOf(striker, 'item').map(({ lootId }) => lootId);
    const left = hall.handOver(striker.entityId, true)!;
    // As the router does once the departing account's checkpoint is written.
    personalDrops.forget(striker.entityId);

    for (const [space, spaceId] of [
      [outdoors, OUTDOOR_SPACE_ID],
      [hall, 'Hall'],
    ] as const) {
      const login = recordingOutbox();
      space.attach({ ...left.checkpoint.character, space: spaceId, position: NORTH_OF_GHOST }, left.checkpoint.inventory, login.outbox, 0, 'en');
      for (const lootId of daggers) space.handlePickUp(lootId, striker.entityId);
      expect([payloads(login.sent, 'loot'), pickedUp(login)]).toEqual([[], []]);
      space.handOver(striker.entityId, true);
    }
  });

  it("past the cap takes its owner's oldest of its sort away wherever it lies, the coins counted apart from the items, telling them only where they stand", () => {
    const { outdoors, hall, striker, driveOffIn, moveTo } = twoArenas();
    driveOffIn(outdoors);
    moveTo(hall);
    let mark = striker.sent.length;
    for (let count = 1; count < MAX_PERSONAL_DROPS; count += 1) driveOffIn(hall);
    const laid = payloads(since(striker, mark).sent, 'loot').map(({ lootId }) => lootId);
    expect(gone(striker)).toEqual([]);

    moveTo(outdoors);
    driveOffIn(outdoors);
    expect(gone(striker)).toEqual([{ lootId: 'loot-1' }, { lootId: 'loot-2' }]);
    driveOffIn(outdoors);
    expect(gone(striker)).toHaveLength(2);

    mark = striker.sent.length;
    moveTo(hall);
    expect(payloads(since(striker, mark).sent, 'loot').map(({ lootId }) => lootId)).toEqual(laid.slice(2));
  });

  it('frees its place under the cap once its owner picks it up', () => {
    const { outdoors, striker, driveOffIn } = twoArenas();
    for (let count = 0; count < MAX_PERSONAL_DROPS; count += 1) driveOffIn(outdoors);
    const [first, second] = dropsOf(striker, 'item');
    const step = ({ x, z }: Point) => outdoors.handleMove({ x, z, facing: 0, gait: 'jog', placementRevision: 0 }, striker.entityId);
    step(second!);
    outdoors.handlePickUp(second!.lootId, striker.entityId);
    expect(pickedUp(striker)).toEqual([DAGGER_DROP]);
    step(NORTH_OF_GHOST);

    driveOffIn(outdoors);
    expect(goneOf(striker, 'item')).toEqual([second!.lootId]);
    driveOffIn(outdoors);
    expect(goneOf(striker, 'item')).toEqual([second!.lootId, first!.lootId]);
  });
});

/** The drops, two by two, that lie closer than the room each keeps round its point. */
const overlapping = (drops: ReturnType<typeof dropsOf>) => {
  const radius = ({ contents }: (typeof drops)[number]) => (contents.kind === 'coins' ? coinPileSize(contents.amount).radius : ITEM_DROP_RADIUS);
  return drops.flatMap((drop, index) =>
    drops.slice(index + 1).flatMap((other) => (distance(drop, other) < radius(drop) + radius(other) ? [[drop.lootId, other.lootId]] : [])),
  );
};

describe('the coins of a nightmare', () => {
  it('lie for each sharer alone and change no purse until picked up, which adds exactly them to the purse with a full bag', () => {
    const { space, striker, near } = driveOff(carrying({ coins: COINS, worn: [CUDGEL], bag: FULL_BAG }));
    const share = { kind: 'coins', amount: monsterKind('ghost').bounty / 2 } as const;
    const [own, mates] = [striker, near].map((dreamer) => dropsOf(dreamer, 'coins')[0]!);
    expect([coinsOf(space, striker.entityId), coinsOf(space, near.entityId)]).toEqual([COINS, 0]);

    // Both piles lie where the striker reaches them.
    space.handlePickUp(mates!.lootId, striker.entityId);
    expect([gone(near), coinsOf(space, striker.entityId)]).toEqual([[], COINS]);
    space.handlePickUp(own!.lootId, striker.entityId);
    expect(space.snapshotForPlayer(striker.entityId)!.inventory).toEqual(carrying({ coins: COINS + share.amount, worn: [CUDGEL], bag: FULL_BAG }));
    expect([gone(striker), pickedUp(striker)]).toEqual([[{ lootId: own!.lootId, taken: true }], [share]]);
  });

  it('stay where they lie rather than fill a purse past what its frame carries', () => {
    const { space, striker } = driveOff(carrying({ coins: 2 ** 31 - 1, worn: [CUDGEL] }));
    space.handlePickUp(dropsOf(striker, 'coins')[0]!.lootId, striker.entityId);
    expect([gone(striker), coinsOf(space, striker.entityId)]).toEqual([[], 2 ** 31 - 1]);
  });

  it("scatter clear of every drop their owner sees there, an earlier nightmare's and one thrown for anyone, and so do the finds beside them", () => {
    const { outdoors, striker, driveOffIn } = twoArenas();
    // Where the next nightmare's coins would fall.
    const thrower = join(outdoors, { x: SCATTERED.coins.x, z: SCATTERED.coins.z + THROW_DISTANCE }, 'thrower', carrying({ bag: [UNCOMMON_CAP] }));
    outdoors.handleDropItem(UNCOMMON_CAP.id, 180, thrower.entityId);
    for (let count = 0; count < 3; count += 1) driveOffIn(outdoors);
    const lying = payloads(striker.sent, 'loot');
    expect([lying.length, overlapping(lying)]).toEqual([7, []]);
  });
});

describe("a dreamer's wait for a rare", () => {
  it('counts the ordinary nightmares each dreamer shares apart from every other, in their checkpoint, and carries the count through a door', () => {
    // No roll gives a rare short of the certain one, so each nightmare driven off counts one more.
    const { clock, space } = arena();
    const striker = join(space, BESIDE_GHOST, 'striker', carrying({ worn: [CUDGEL] }), STRIKER);
    const near = join(space, { x: 10, z: 15.9 }, 'near');
    strike({ space, clock }, 'monster:1', 3, striker.entityId);
    expect(space.handOver(near.entityId, false)!.checkpoint.character.luck).toEqual({ rare: 1, sets: {} });

    const { checkpoint, transient } = space.handOver(striker.entityId, false)!;
    space.attach(checkpoint.character, checkpoint.inventory, recordingOutbox().outbox, 0, 'en', transient);
    clock.ms += RESPAWN_MS;
    space.step(RESPAWN_MS / 1000);
    strike({ space, clock }, 'monster:2', 3, striker.entityId);
    expect(space.handOver(striker.entityId, false)!.checkpoint.character.luck).toEqual({ rare: 2, sets: {} });
  });
});

/** An uncommon tier-3 cap whose tier and stat line have to survive the ground. */
const UNCOMMON_CAP: ItemInstance = {
  id: '00000000-0000-7000-8000-000000000009',
  baseId: 'cap',
  tier: 3,
  rarity: 'uncommon',
  affixes: [{ affixId: 'guard', value: 2 }],
  requiredLevel: 13,
};
const CAP_DROP = { kind: 'item', baseId: 'cap', tier: 3, rarity: 'uncommon' } as const;

/** A piece of the Votive Flame, the Healers' set at tier 3, whose line everyone who sees it worn is shown. */
const HEALER_GLOVES: ItemInstance = { id: '00000000-0000-7000-8000-00000000000a', ...setPieceItem('gloves', 3, 'healer', 1) };

/** Where the dreamer in West throws the uncommon cap from, and where it lands thrown east in the open. */
const DROPPER_AT = { x: 5, z: 10 };
const LANDED = { x: expect.closeTo(DROPPER_AT.x + THROW_DISTANCE, 9), z: DROPPER_AT.z };

/**
 * West (x 0 to 20), Middle (20 to 40), East (40 to 60), where a dreamer in West throws the uncommon
 * cap east: `beside` stands within pickup reach of where it lands, `middle` sees West from Middle,
 * and `east` does not.
 */
function dropInWest() {
  const { clock, space } = makeClockedSpace(makeWorld(makeSectorLine()));
  const dropper = join(space, DROPPER_AT, 'dropper', carrying({ worn: [CUDGEL], bag: [UNCOMMON_CAP] }));
  const beside = join(space, { x: 5.8, z: 10 }, 'beside');
  const middle = join(space, { x: 25, z: 10 }, 'middle');
  const east = join(space, { x: 45, z: 10 }, 'east');
  space.handleDropItem(UNCOMMON_CAP.id, 90, dropper.entityId);
  const walk = (entityId: string, toX: number) => walkTo(space, clock, entityId, toX);
  const lootId = payloads(dropper.sent, 'loot')[0]!.lootId;
  return { clock, space, dropper, beside, middle, east, walk, lootId };
}

describe('an item dropped to the ground', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is refused for the Moonstone, worn or carried, for an item the dreamer does not have, and from a fallen dreamer', () => {
    const persisted: PlayerCheckpoint[] = [];
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()), OUTDOOR_SPACE_ID, {
      requestDropSave: (checkpoint) => {
        persisted.push(checkpoint);
      },
    });
    const wearing = join(space, { x: 5, z: 10 }, 'wearing', carrying({ worn: [MOONSTONE] }));
    const carrier = join(space, { x: 6, z: 10 }, 'carrier', carrying({ bag: [MOONSTONE] }));
    const fallen = join(space, { x: 8, z: 10 }, 'fallen', carrying({ worn: [CUDGEL], bag: [UNCOMMON_CAP] }), wounded(0));
    for (const itemId of [MOONSTONE.id, UNCOMMON_CAP.id]) space.handleDropItem(itemId, 90, wearing.entityId);
    space.handleDropItem(MOONSTONE.id, 90, carrier.entityId);
    for (const itemId of [CUDGEL.id, UNCOMMON_CAP.id]) space.handleDropItem(itemId, 90, fallen.entityId);
    for (const dreamer of [wearing, carrier, fallen]) expect([payloads(dreamer.sent, 'loot'), dropped(dreamer)]).toEqual([[], []]);
    expect(space.snapshotForPlayer(wearing.entityId)!.inventory).toEqual(carrying({ worn: [MOONSTONE] }));
    expect(space.snapshotForPlayer(carrier.entityId)!.inventory).toEqual(carrying({ bag: [MOONSTONE] }));
    expect(space.snapshotForPlayer(fallen.entityId)!.inventory).toEqual(carrying({ worn: [CUDGEL], bag: [UNCOMMON_CAP] }));
    expect(persisted).toEqual([]);
  });

  it("saves the dropper's checkpoint without it the moment it is thrown, ordered after one taken before in the same millisecond", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const persisted: PlayerCheckpoint[] = [];
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()), OUTDOOR_SPACE_ID, {
      requestDropSave: (checkpoint) => {
        persisted.push(checkpoint);
      },
    });
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ worn: [CUDGEL], bag: [UNCOMMON_CAP] }));
    const beside = join(space, { x: 5.8, z: 10 }, 'beside');
    const before = space.snapshotForPlayer(dropper.entityId)!;

    space.handleDropItem(UNCOMMON_CAP.id, 90, dropper.entityId);
    expect(persisted.map(({ character, inventory }) => [character.id, inventory])).toEqual([[dropper.entityId, carrying({ worn: [CUDGEL] })]]);
    expect(persisted[0]!.character.lastSeen.getTime()).toBeGreaterThan(before.character.lastSeen.getTime());

    space.handlePickUp(payloads(dropper.sent, 'loot')[0]!.lootId, beside.entityId);
    expect(pickedUp(beside)).toEqual([CAP_DROP]);
    expect(persisted).toHaveLength(1);
  });

  it('past the cap of the space takes its oldest one away for everyone who sees it, and no drop from a nightmare', () => {
    const { space, striker, near, lootOf } = driveOff();
    const droppers = Array.from({ length: Math.ceil((MAX_SHARED_DROPS + 1) / FULL_BAG.length) }, (_, index) =>
      join(space, { x: 2 + index * 2, z: 3 }, `dropper-${index}`, carrying({ bag: FULL_BAG })),
    );
    const throws = droppers.flatMap((dropper) => FULL_BAG.map((item) => () => space.handleDropItem(item.id, 90, dropper.entityId)));
    for (const toss of throws.slice(0, MAX_SHARED_DROPS)) toss();
    expect(gone(striker)).toEqual([]);

    const oldest = payloads(striker.sent, 'loot').find(({ shared }) => shared === true)!.lootId;
    throws[MAX_SHARED_DROPS]!();
    for (const dreamer of [striker, near, ...droppers]) expect(gone(dreamer)).toEqual([{ lootId: oldest }]);
    space.handleMove(BY_THE_DAGGER, striker.entityId);
    space.handlePickUp(lootOf(striker), striker.entityId);
    expect(pickedUp(striker)).toEqual([DAGGER_DROP]);
  });

  it('is picked up by no fallen dreamer, neither their own drop nor one dropped for anyone, though both lie within reach', () => {
    const { space, striker, lootOf } = driveOff();
    const thrower = join(space, { x: 10, z: 7.6 }, 'thrower', carrying({ bag: [UNCOMMON_CAP] }));
    space.handleDropItem(UNCOMMON_CAP.id, 0, thrower.entityId);
    const shared = payloads(thrower.sent, 'loot')[0]!;
    const { checkpoint } = space.handOver(striker.entityId, false)!;
    const fallen = recordingOutbox();
    const lying = { x: 10, z: 9.2 };
    const character = { ...checkpoint.character, position: lying, energy: { ...checkpoint.character.energy, healthCurrent: 0 } };
    space.attach(character, checkpoint.inventory, fallen.outbox, 0, 'en');
    expect([withinPickupReach(lying, SCATTERED.dagger), withinPickupReach(lying, shared)]).toEqual([true, true]);

    for (const lootId of [lootOf(striker), shared.lootId]) space.handlePickUp(lootId, striker.entityId);
    expect([gone(fallen), pickedUp(fallen)]).toEqual([[], []]);
  });

  it('takes a worn item off and throws it in one step with the bag full, shown thrown from the hand it left before that hand is shown empty, the inventory after', () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ worn: [CUDGEL, UNCOMMON_CAP, HEALER_GLOVES], bag: FULL_BAG }));
    const beside = join(space, { x: 5.8, z: 10 }, 'beside');
    const order = (dreamer: { sent: SomnioMessage[] }, from: number) =>
      dreamer.sent.slice(from).flatMap(({ tag }) => (tag === 'loot' || tag === 'outfit' || tag === 'inventory' ? [tag] : []));
    const marks = [dropper.sent.length, beside.sent.length] as const;

    space.handleDropItem(CUDGEL.id, 90, dropper.entityId);
    expect([order(dropper, marks[0]), order(beside, marks[1])]).toEqual([
      ['loot', 'inventory', 'outfit'],
      ['loot', 'outfit'],
    ]);
    const cudgel = { kind: 'item', baseId: 'cudgel', tier: 1, rarity: 'common' } as const;
    expect(payloads(beside.sent, 'loot').map(({ contents, from }) => [contents, from])).toEqual([
      [cudgel, { ...DROPPER_AT, entityId: dropper.entityId, hand: 'mainHand' }],
    ]);
    expect(payloads(beside.sent, 'outfit').at(-1)).toEqual({
      entityId: dropper.entityId,
      outfit: [
        { slot: 'head', baseId: 'cap', tier: 3 },
        { slot: 'hands', baseId: 'gloves', tier: 3, line: 'healer' },
      ],
    });
    expect(dropped(dropper)).toEqual([cudgel]);

    const thrown = [dropper.sent.length, beside.sent.length] as const;
    space.handleDropItem(UNCOMMON_CAP.id, 90, dropper.entityId);
    expect([order(dropper, thrown[0]), order(beside, thrown[1])]).toEqual([
      ['loot', 'inventory', 'outfit'],
      ['loot', 'outfit'],
    ]);
    expect(payloads(beside.sent, 'loot').at(-1)!.from).toEqual({ ...DROPPER_AT, entityId: dropper.entityId });
    expect(space.snapshotForPlayer(dropper.entityId)!.inventory).toEqual(carrying({ worn: [HEALER_GLOVES], bag: FULL_BAG }));
  });

  it('leaves the bag at once and lands a throw away along the heading, thrown from the dreamer for everyone who sees its sector, and no one else', () => {
    const { space, dropper, beside, middle, east, lootId } = dropInWest();
    expect(dropped(dropper)).toEqual([CAP_DROP]);
    expect(space.snapshotForPlayer(dropper.entityId)!.inventory.bag).toEqual([]);
    for (const dreamer of [dropper, beside, middle]) {
      expect(payloads(dreamer.sent, 'loot')).toEqual([
        { lootId, ...LANDED, contents: CAP_DROP, shared: true, from: { ...DROPPER_AT, entityId: dropper.entityId } },
      ]);
    }
    expect(payloads(east.sent, 'loot')).toEqual([]);
    const late = join(space, { x: 30, z: 10 }, 'late');
    expect(payloads(late.sent, 'loot')).toEqual([{ lootId, ...LANDED, contents: CAP_DROP, shared: true }]);
  });

  it('lands short of a wall in the way, on the side it was thrown from', () => {
    const wall = { id: 'wall', x: 5.6, z: 0, width: 0.2, depth: 20, yaw: 0 };
    const { space } = makeClockedSpace(makeWorld(makeSectorLine({ west: { blockers: [wall] } })));
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ bag: [UNCOMMON_CAP] }));
    space.handleDropItem(UNCOMMON_CAP.id, 90, dropper.entityId);
    const [landed] = payloads(dropper.sent, 'loot');
    expect(landed!.z).toBe(DROPPER_AT.z);
    expect(landed!.x).toBeGreaterThan(DROPPER_AT.x);
    expect(landed!.x).toBeLessThan(wall.x);
  });

  it('comes into view and goes out of it with its sector, lying where it landed', () => {
    const { east, walk, lootId } = dropInWest();
    walk(east.entityId, 39);
    expect(payloads(east.sent, 'loot')).toEqual([{ lootId, ...LANDED, contents: CAP_DROP, shared: true }]);
    walk(east.entityId, 42);
    expect(gone(east)).toEqual([{ lootId }]);
  });

  it('is picked up whole by whoever asks first from within reach, and is gone for everyone who saw it', () => {
    const { space, dropper, beside, middle, east, lootId } = dropInWest();
    space.handlePickUp(lootId, middle.entityId);
    expect(pickedUp(middle)).toEqual([]);

    space.handlePickUp(lootId, beside.entityId);
    space.handlePickUp(lootId, dropper.entityId);
    expect([pickedUp(beside), pickedUp(dropper)]).toEqual([[CAP_DROP], []]);
    const taken = space.snapshotForPlayer(beside.entityId)!.inventory.bag[0]?.item;
    expect(taken).toEqual({ ...UNCOMMON_CAP, id: expect.any(String) });
    expect(taken!.id).not.toBe(UNCOMMON_CAP.id);
    for (const dreamer of [dropper, beside, middle]) expect(gone(dreamer)).toEqual([{ lootId, taken: true }]);
    expect(gone(east)).toEqual([]);
  });

  it('keeps the wear and the count of what was thrown for whoever picks it up, and shows the count alone', () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const worn: ItemInstance = { ...CUDGEL, wear: 40 };
    const stack: ItemInstance = { id: '00000000-0000-7000-8000-0000000000f1', ...common('fireworks'), count: 5 };
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ worn: [worn], bag: [stack] }));
    const beside = join(space, { x: 5.8, z: 10 }, 'beside');
    for (const { id } of [worn, stack]) space.handleDropItem(id, 90, dropper.entityId);
    const shown = [
      { kind: 'item', baseId: 'cudgel', tier: 1, rarity: 'common' },
      { kind: 'item', baseId: 'fireworks', tier: 1, rarity: 'common', count: 5 },
    ];
    const lying = payloads(beside.sent, 'loot');
    expect([dropped(dropper), lying.map(({ contents }) => contents)]).toEqual([shown, shown]);
    for (const { lootId } of lying) space.handlePickUp(lootId, beside.entityId);
    expect(pickedUp(beside)).toEqual(shown);
    expect(space.snapshotForPlayer(beside.entityId)!.inventory.bag.map(({ item }) => item)).toEqual(
      [worn, stack].map((item) => ({ ...item, id: expect.any(String) })),
    );
  });

  it("keeps a set piece's line from the hand that threw it to the bag of whoever picks it up", () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ worn: [HEALER_GLOVES] }));
    const beside = join(space, { x: 5.8, z: 10 }, 'beside');
    space.handleDropItem(HEALER_GLOVES.id, 90, dropper.entityId);
    const gloves = { kind: 'item', baseId: 'gloves', tier: 3, rarity: 'epic', line: 'healer' } as const;
    expect(dropped(dropper)).toEqual([gloves]);
    const [lying] = payloads(beside.sent, 'loot');
    expect(lying!.contents).toEqual(gloves);
    space.handlePickUp(lying!.lootId, beside.entityId);
    expect(pickedUp(beside)).toEqual([gloves]);
    expect(space.snapshotForPlayer(beside.entityId)!.inventory.bag[0]?.item).toEqual({ ...HEALER_GLOVES, id: expect.any(String) });
  });

  it('is gone for everyone who sees it once it has lain on the ground for its time', () => {
    const { clock, space, dropper, middle, east, lootId } = dropInWest();
    clock.ms += SHARED_LOOT_SECONDS * 1000 - 1;
    space.step(0);
    expect(gone(dropper)).toEqual([]);
    clock.ms += 1;
    space.step(0);
    expect([gone(dropper), gone(middle), gone(east)]).toEqual([[{ lootId }], [{ lootId }], []]);
  });

  it('is held by one dreamer alone in every checkpoint, and stays on the ground when its dropper leaves', () => {
    const { space, dropper, beside, lootId } = dropInWest();
    const holders = () =>
      space
        .playerIds()
        .map((id) => space.snapshotForPlayer(id)!)
        .filter(({ inventory }) => inventory.bag.some(({ item }) => item.baseId === 'cap' && item.rarity === 'uncommon'));
    expect(holders()).toEqual([]);

    const left = space.handOver(dropper.entityId, true)!;
    expect(left.checkpoint.inventory).toEqual(carrying({ worn: [CUDGEL] }));
    space.handlePickUp(lootId, beside.entityId);
    expect(holders().map(({ character }) => character.id)).toEqual([beside.entityId]);
  });
});

/** West, Middle, and East as for the thrown cap, where a dreamer in West holds the coins, on spaces that note each save a throw asks for. */
function purseInWest(coins: number, bag: readonly ItemInstance[] = []) {
  const persisted: PlayerCheckpoint[] = [];
  const { clock, space } = makeClockedSpace(makeWorld(makeSectorLine()), OUTDOOR_SPACE_ID, {
    requestDropSave: (checkpoint) => {
      persisted.push(checkpoint);
    },
  });
  const thrower = join(space, DROPPER_AT, 'thrower', carrying({ coins, bag }));
  return { clock, space, thrower, persisted };
}

describe('coins thrown to the ground', () => {
  it('leave the purse at once, down to the last, saved without them, and lie as one pile for everyone who sees the sector, for the first to ask', () => {
    const { space, thrower, persisted } = purseInWest(COINS);
    const beside = join(space, { x: 5.8, z: 10 }, 'beside', carrying({ coins: 7, bag: FULL_BAG }));
    const east = join(space, { x: 45, z: 10 }, 'east');
    space.handleDropCoins(COINS, 90, thrower.entityId);
    const pile = { kind: 'coins', amount: COINS } as const;
    expect([coinsOf(space, thrower.entityId), dropped(thrower)]).toEqual([0, [pile]]);
    expect(persisted.map(({ character, inventory }) => [character.id, inventory])).toEqual([[thrower.entityId, carrying()]]);
    const lootId = payloads(thrower.sent, 'loot')[0]!.lootId;
    for (const dreamer of [thrower, beside]) {
      expect(payloads(dreamer.sent, 'loot')).toEqual([
        { lootId, ...LANDED, contents: pile, shared: true, from: { ...DROPPER_AT, entityId: thrower.entityId } },
      ]);
    }
    expect(payloads(east.sent, 'loot')).toEqual([]);

    for (const { entityId } of [beside, thrower]) space.handlePickUp(lootId, entityId);
    expect([coinsOf(space, beside.entityId), coinsOf(space, thrower.entityId)]).toEqual([7 + COINS, 0]);
    expect([pickedUp(beside), pickedUp(thrower)]).toEqual([[pile], []]);
  });

  it('are refused beyond the purse, for none, for less, for a part of one, and from a fallen dreamer', () => {
    const { space, thrower, persisted } = purseInWest(COINS);
    const fallen = join(space, { x: 8, z: 10 }, 'fallen', carrying({ coins: COINS }), wounded(0));
    for (const amount of [COINS + 1, 0, -5, 1.5]) space.handleDropCoins(amount, 90, thrower.entityId);
    space.handleDropCoins(10, 90, fallen.entityId);
    for (const dreamer of [thrower, fallen]) {
      expect([payloads(dreamer.sent, 'loot'), dropped(dreamer), coinsOf(space, dreamer.entityId)]).toEqual([[], [], COINS]);
    }
    expect(persisted).toEqual([]);
  });

  it('land clear of the drops the thrower sees there, though thrown the same way', () => {
    const { space, thrower } = purseInWest(1000, [UNCOMMON_CAP]);
    space.handleDropItem(UNCOMMON_CAP.id, 90, thrower.entityId);
    for (const amount of [1, 40, 120, 600]) space.handleDropCoins(amount, 90, thrower.entityId);
    const lying = payloads(thrower.sent, 'loot');
    expect([lying.length, overlapping(lying)]).toEqual([5, []]);
  });

  it('past the cap of the space take the oldest pile away, and no item', () => {
    const { space, thrower } = purseInWest(MAX_SHARED_DROPS + 1, FULL_BAG);
    for (const { id } of FULL_BAG) space.handleDropItem(id, 90, thrower.entityId);
    for (let count = 0; count < MAX_SHARED_DROPS; count += 1) space.handleDropCoins(1, 90, thrower.entityId);
    expect(gone(thrower)).toEqual([]);
    space.handleDropCoins(1, 90, thrower.entityId);
    expect(gone(thrower)).toEqual([{ lootId: dropsOf(thrower, 'coins')[0]!.lootId }]);
  });
});

describe('a pick-up of a stack', () => {
  it('goes into a full bag where a stack has room for all of it, and stays whole on the ground where none has', () => {
    const fireworks = (n: number, count: number): ItemInstance => ({ id: `00000000-0000-7000-8000-0000000000f${n}`, ...common('fireworks'), count });
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const dropper = join(space, DROPPER_AT, 'dropper', carrying({ bag: [fireworks(1, 5), fireworks(2, 2)] }));
    const held = fireworks(3, 18);
    const beside = join(space, { x: 5.8, z: 10 }, 'beside', carrying({ bag: [held, ...FULL_BAG.slice(1)] }));
    for (const n of [1, 2]) space.handleDropItem(fireworks(n, 1).id, 90, dropper.entityId);
    const [five, two] = payloads(beside.sent, 'loot').map(({ lootId }) => lootId);
    for (const lootId of [five!, two!]) space.handlePickUp(lootId, beside.entityId);
    expect(gone(beside)).toEqual([{ lootId: two, taken: true }]);
    expect(space.snapshotForPlayer(beside.entityId)!.inventory.bag[0]!.item).toEqual({ ...held, count: 20 });
  });
});

describe('the coins of the world', () => {
  /** Within the share radius of the Ghost and past its notice, one for each bystander. */
  const NEAR: readonly Point[] = [
    { x: 10, z: 15.9 },
    { x: 4.1, z: 10 },
    { x: 15.9, z: 10 },
  ];
  /** Past the share radius. */
  const FAR: readonly Point[] = [
    { x: 2, z: 2 },
    { x: 18, z: 2 },
    { x: 2, z: 18 },
    { x: 18, z: 18 },
  ];

  interface Pile {
    lootId: string;
    at: Point;
    amount: number;
    /** The dreamer it lies for alone; none for one thrown. */
    owner?: number;
    /** When a thrown one is gone. */
    endsAt?: number;
  }

  it('are kept through shares, throws, pick-ups, full bags, expiry, caps, and leaving: every purse and pile holds what the rules leave it', () => {
    const personalDrops = new PersonalDrops();
    const { clock, space } = makeClockedSpace(makeWorld([makeSector('TestSector', { monsterSpawns: [makeMonsterSpawn(GHOST_AT)] })]), OUTDOOR_SPACE_ID, {
      random: { nextUInt32: () => 0 },
      lootRandom: seededRandom(11),
      personalDrops,
    });
    const rolls = seededRandom(5);
    const upTo = (most: number): number => rolls.nextUInt32() % most;
    // The first carries a full bag throughout, and the last never picks up a pile, so theirs run past the cap.
    const dreamers = FAR.map((at, index) => {
      const { outbox, sent } = recordingOutbox();
      const inventory = carrying({ coins: 200, worn: [CUDGEL], bag: index === 0 ? FULL_BAG : [] });
      return { outbox, sent, id: attachPlayer(space, at, `dreamer-${index}`, { outbox, inventory, character: STRIKER }).entityId, joinedAt: 0 };
    });
    /** Hands the dreamer over and back at the point, whole again, as a door back into the space does. */
    const place = (index: number, position: Point, leaves = false): void => {
      const dreamer = dreamers[index]!;
      const { checkpoint, transient } = space.handOver(dreamer.id, leaves)!;
      if (leaves) personalDrops.forget(dreamer.id);
      dreamer.joinedAt = dreamer.sent.length;
      const character = { ...checkpoint.character, position, energy: FULL_VIGIL };
      space.attach(character, checkpoint.inventory, dreamer.outbox, 0, 'en', leaves ? undefined : transient);
    };
    /** The coin piles the dreamer is shown now, by id. */
    const shown = (index: number): Map<string, { amount: number; at: Point }> => {
      const sinceJoin = { sent: dreamers[index]!.sent.slice(dreamers[index]!.joinedAt) };
      const left = new Set(gone(sinceJoin).map(({ lootId }) => lootId));
      return new Map(
        payloads(sinceJoin.sent, 'loot').flatMap(({ lootId, x, z, contents }) =>
          contents.kind === 'coins' && !left.has(lootId) ? [[lootId, { amount: contents.amount, at: { x, z } }] as const] : [],
        ),
      );
    };

    const purses = dreamers.map(() => 200);
    let piles: Pile[] = [];
    let paidIn = 200 * dreamers.length;
    const lost = { expired: 0, pastOwnCap: 0, pastThrownCap: 0, left: 0 };
    const seen = { intoFullBag: 0, thrown: 0, refused: 0 };
    const broken: string[] = [];
    let looked = 0;

    const sum = (amounts: readonly number[]): number => amounts.reduce((total, amount) => total + amount, 0);
    const lose = (why: keyof typeof lost, gonePiles: readonly Pile[]): void => {
      lost[why] += sum(gonePiles.map(({ amount }) => amount));
      piles = piles.filter((pile) => !gonePiles.includes(pile));
    };
    /** Holds every purse, and what each dreamer is shown, against the ledger, which knows the rules alone. */
    const check = (after: string): void => {
      looked += 1;
      const held = dreamers.map(({ id }) => coinsOf(space, id));
      if (held.some((coins, index) => coins !== purses[index])) broken.push(`${after}: purses ${held.join()} for ${purses.join()}`);
      const lying = dreamers.map((_, index) => shown(index));
      lying.forEach((own, index) => {
        const expected = piles.filter(({ owner }) => owner === undefined || owner === index).map(({ lootId, amount }) => `${lootId} ${amount}`);
        const actual = [...own].map(([lootId, { amount }]) => `${lootId} ${amount}`);
        if (expected.toSorted().join() !== actual.toSorted().join()) broken.push(`${after}: dreamer ${index} is shown ${actual.join()} for ${expected.join()}`);
      });
      const total = sum(held) + sum([...new Map(lying.flatMap((own) => [...own])).values()].map(({ amount }) => amount));
      if (total !== paidIn - sum(Object.values(lost))) broken.push(`${after}: ${total} coins of ${paidIn} paid in, less ${JSON.stringify(lost)}`);
    };
    /** Takes in the pile the last act laid for the dreamer, or for anyone, as one the ledger did not know. */
    const laid = (index: number, pile: Omit<Pile, 'lootId' | 'at'>): void => {
      const known = new Set(piles.map(({ lootId }) => lootId));
      const fresh = [...shown(index)].filter(([lootId]) => !known.has(lootId)).map(([lootId, { at }]) => ({ lootId, at }));
      if (fresh.length === 1) piles.push({ ...pile, ...fresh[0]! });
      else broken.push(`${fresh.length} new piles for dreamer ${index}`);
      const alike = piles.filter(({ owner }) => owner === pile.owner);
      const cap = pile.owner === undefined ? MAX_SHARED_DROPS : MAX_PERSONAL_DROPS;
      lose(pile.owner === undefined ? 'pastThrownCap' : 'pastOwnCap', alike.slice(0, Math.max(0, alike.length - cap)));
    };

    const throwCoins = (index: number, amount: number): void => {
      space.handleDropCoins(amount, upTo(360), dreamers[index]!.id);
      if (amount > purses[index]!) return;
      purses[index]! -= amount;
      laid(index, { amount, endsAt: clock.ms + SHARED_LOOT_SECONDS * 1000 });
    };
    /** Lets time go by with everyone out of the Ghost's notice. */
    const wait = (ms: number): void => {
      FAR.forEach((at, index) => place(index, at));
      clock.ms += ms;
      space.step(ms / 1000);
      lose(
        'expired',
        piles.filter(({ endsAt }) => endsAt !== undefined && endsAt <= clock.ms),
      );
    };

    for (let round = 1; round <= 70; round += 1) {
      wait(RESPAWN_MS);
      check(`round ${round}, the wait`);

      const striker = upTo(dreamers.length);
      const sharers = dreamers.flatMap((_, index) => (index === striker || index === dreamers.length - 1 || upTo(2) === 0 ? [index] : []));
      const bystanders = sharers.filter((index) => index !== striker);
      place(striker, BESIDE_GHOST);
      bystanders.forEach((index, at) => place(index, NEAR[at]!));
      strike({ space, clock }, `monster:${round}`, 3, dreamers[striker]!.id);
      const share = Math.floor(monsterKind('ghost').bounty / sharers.length);
      paidIn += share * sharers.length;
      for (const index of sharers) laid(index, { amount: share, owner: index });
      check(`round ${round}, the shares of ${sharers.join()}`);

      // Every tenth round one dreamer throws coin after coin, more than may lie.
      const [throws, most] = round % 10 === 0 ? [MAX_SHARED_DROPS + 5, 1] : [upTo(4), 60];
      const spender = purses.indexOf(Math.max(...purses));
      for (let count = 0; count < throws; count += 1) throwCoins(round % 10 === 0 ? spender : upTo(dreamers.length), 1 + upTo(most));
      check(`round ${round}, the throws`);

      for (let count = upTo(6); count > 0 && piles.length > 0; count -= 1) {
        const index = upTo(dreamers.length - 1);
        const pile = piles[upTo(piles.length)]!;
        place(index, pile.at);
        space.handlePickUp(pile.lootId, dreamers[index]!.id);
        if (pile.owner === undefined || pile.owner === index) {
          purses[index]! += pile.amount;
          piles = piles.filter((other) => other !== pile);
          if (index === 0) seen.intoFullBag += 1;
          if (pile.owner === undefined) seen.thrown += 1;
        } else seen.refused += 1;
        check(`round ${round}, the pick-up of ${pile.lootId} by ${index}`);
      }

      if (round % 15 === 0) {
        const index = upTo(dreamers.length - 1);
        place(index, FAR[index]!, true);
        lose(
          'left',
          piles.filter(({ owner }) => owner === index),
        );
        check(`round ${round}, the leaving of ${index}`);
      }
      if (round % 12 === 0) {
        wait(SHARED_LOOT_SECONDS * 1000);
        check(`round ${round}, the quarter of an hour`);
      }
    }
    expect(broken).toEqual([]);
    expect(looked).toBeGreaterThan(300);
    for (const [what, count] of Object.entries({ ...lost, ...seen })) expect(count, what).toBeGreaterThan(0);
  });
});
