import { describe, expect, it, vi } from 'vitest';
import { OUTDOOR_SPACE_ID, commonInstance } from '@somnio/core';
import type { Character, Inventory } from '@somnio/core';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import { handleUseDoor } from '../src/handlers/gameplay.ts';
import type { Logger } from '../src/logging.ts';
import { CheckpointSaves } from '../src/world/checkpointWriter.ts';
import type { CheckpointContext } from '../src/world/checkpointWriter.ts';
import type { PlayerCheckpoint } from '../src/world/spaceActor.ts';
import { CUDGEL, WAND, carrying } from './support/combat.ts';
import { recordingLogger, testLogger } from './support/logger.ts';
import { attachPlayer, makeCharacter, makeDoor, makeSector } from './support/sectorFactory.ts';
import { makeStubConnectionDependencies } from './support/stubDependencies.ts';
import { RepositoryFailure, StubCharacterRepository } from './support/stubRepositories.ts';

interface HeldWrite {
  character: Character;
  inventory: Inventory;
  resolve: () => void;
  reject: () => void;
}

/** A character repository whose every checkpoint write waits until the test resolves or fails it by hand. */
class DeferredCharacterRepository extends StubCharacterRepository {
  readonly writes: HeldWrite[] = [];

  override persistCheckpoint(character: Character, inventory: Inventory): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      this.writes.push({ character, inventory, resolve: () => resolve(true), reject: () => reject(new RepositoryFailure()) });
    });
  }
}

/** Lets every settled write's continuation run, however many awaits deep. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const THROWN: CheckpointContext = { origin: 'drop', space: OUTDOOR_SPACE_ID };
const PERIODIC: CheckpointContext = { origin: 'periodic', space: OUTDOOR_SPACE_ID };

function snapshots(count: number): PlayerCheckpoint[] {
  const character = makeCharacter({ x: 1, z: 1 });
  return Array.from({ length: count }, (_, index) => ({
    character: { ...character, lastSeen: new Date(character.lastSeen.getTime() + index + 1) },
    inventory: carrying({ coins: index }),
  }));
}

describe('CheckpointSaves', () => {
  it('writes one save at a time per dreamer, then only the latest asked for meanwhile', async () => {
    const characters = new DeferredCharacterRepository();
    const saves = new CheckpointSaves(characters, testLogger());
    const asked = snapshots(5);
    for (const snapshot of asked) void saves.request(snapshot, THROWN);
    expect(characters.writes.map(({ inventory }) => inventory)).toEqual([asked[0]!.inventory]);

    characters.writes[0]!.resolve();
    await settle();
    expect(characters.writes.map(({ character, inventory }) => [character, inventory])).toEqual(
      [asked[0]!, asked[4]!].map(({ character, inventory }) => [character, inventory]),
    );

    characters.writes[1]!.resolve();
    await settle();
    expect(characters.writes).toHaveLength(2);
    // With nothing in flight, the dreamer's next save is written at once.
    void saves.request(asked[4]!, THROWN);
    expect(characters.writes).toHaveLength(3);
  });

  it('writes the pending save after the one in flight fails, logging the failure under who asked for it', async () => {
    const characters = new DeferredCharacterRepository();
    const { logger, records } = recordingLogger();
    const saves = new CheckpointSaves(characters, logger);
    const [first, second] = snapshots(2);
    void saves.request(first!, { origin: 'drop', space: 'Hall' });
    void saves.request(second!, { origin: 'periodic', space: 'Hall' });

    characters.writes[0]!.reject();
    await settle();
    expect(characters.writes.map(({ inventory }) => inventory)).toEqual([first!.inventory, second!.inventory]);
    expect(records).toMatchObject([{ msg: 'failed to persist player snapshot', origin: 'drop', space: 'Hall', character_id: first!.character.id }]);
  });

  it('keeps the dreamers apart: one in flight for each', () => {
    const characters = new DeferredCharacterRepository();
    const saves = new CheckpointSaves(characters, testLogger());
    const [one] = snapshots(1);
    const [other] = snapshots(1);
    void saves.request(one!, THROWN);
    void saves.request(other!, THROWN);
    expect(characters.writes.map(({ character }) => character.id)).toEqual([one!.character.id, other!.character.id]);
  });

  it('answers each request once its snapshot, or a newer one in its place, is written, fails, or is dropped, and no sooner', async () => {
    const characters = new DeferredCharacterRepository();
    const saves = new CheckpointSaves(characters, testLogger());
    const ended: string[] = [];
    const [first, second, third, fourth] = snapshots(4);
    const request = (name: string, snapshot: PlayerCheckpoint, context: CheckpointContext) =>
      void saves.request(snapshot, context).then(() => ended.push(name));
    request('failed', first!, THROWN);
    request('replaced', second!, PERIODIC);
    request('written', third!, THROWN);
    await settle();
    expect(ended).toEqual([]);

    characters.writes[0]!.reject();
    await settle();
    expect(ended).toEqual(['failed']);
    request('dropped', fourth!, PERIODIC);
    characters.writes[1]!.resolve();
    void saves.settle(first!.character.id);
    await settle();
    expect(ended.toSorted()).toEqual(['dropped', 'failed', 'replaced', 'written']);
    expect(characters.writes.map(({ inventory }) => inventory)).toEqual([first!.inventory, third!.inventory]);
  });
});

/** `Town` with a door at (10, 10) into the interior `Hall`, whose door at (5, 9) leads back. */
const TOWN = [
  makeSector('Town', makeDoor('inside', { x: 10, z: 10 }, { sector: 'Hall', door: 'exit' })),
  interiorSector('Hall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' })),
];

/** The bag after the cudgel is thrown from its first place, the wand still in its second. */
const WAND_LEFT: Inventory = { coins: 0, equipped: {}, bag: [{ place: 1, item: WAND }] };

/** A dreamer at Town's door, carrying a cudgel and a wand, over a repository whose writes the test settles. */
function dreamerAtTheDoor(logger: Logger = testLogger()) {
  const characters = new DeferredCharacterRepository();
  const dependencies = makeStubConnectionDependencies({ sectors: TOWN, characters, logger });
  const connection = new ConnectionActor(dependencies);
  const accountId = crypto.randomUUID();
  const town = dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!;
  const { entityId } = attachPlayer(town, { x: 10, z: 9.7 }, 'dropper', { outbox: connection.outbox, inventory: carrying({ bag: [CUDGEL, WAND] }) });
  expect(dependencies.worldRouter.register(connection, accountId)).toBe(true);
  connection.markAttached(entityId, OUTDOOR_SPACE_ID, accountId);
  return { characters, dependencies, connection, accountId, entityId, town };
}

describe('the saves of throws to the ground', () => {
  it('share one lane per dreamer across the spaces a door takes them through', async () => {
    const d = dreamerAtTheDoor();
    d.town.handleDropItem(CUDGEL.id, 0, d.entityId);
    expect(handleUseDoor({ sector: 'Town', doorId: 'inside' }, d.entityId, OUTDOOR_SPACE_ID, d.connection, d.dependencies)).toEqual({
      spaceId: 'Hall',
      arrived: true,
    });
    d.dependencies.worldRouter.space('Hall')!.handleDropItem(WAND.id, 0, d.entityId);
    expect(d.characters.writes.map(({ inventory }) => inventory)).toEqual([WAND_LEFT]);

    d.characters.writes[0]!.resolve();
    await settle();
    expect(d.characters.writes.map(({ character, inventory }) => [character.space, inventory])).toEqual([
      [OUTDOOR_SPACE_ID, WAND_LEFT],
      ['Hall', carrying()],
    ]);
  });

  it('on a disconnect, drop the pending save and wait for the one in flight before writing the newer snapshot and letting the account go', async () => {
    const d = dreamerAtTheDoor();
    await d.connection.dispatch({ tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 0 } });
    await d.connection.dispatch({ tag: 'dropItem', payload: { itemId: WAND.id, heading: 0 } });
    // A step after the second throw, so the disconnect's snapshot differs from the one pending.
    await d.connection.dispatch({ tag: 'move', payload: { x: 10, z: 9.5, facing: 180, gait: 'walk', placementRevision: 0 } });
    expect(d.characters.writes).toHaveLength(1);

    const drained = d.connection.drainForShutdown();
    await settle();
    expect(d.characters.writes).toHaveLength(1);
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(false);

    d.characters.writes[0]!.resolve();
    await settle();
    expect(d.characters.writes.map(({ character, inventory }) => [character.position, inventory])).toEqual([
      [{ x: 10, z: 9.7 }, WAND_LEFT],
      [{ x: 10, z: 9.5 }, carrying()],
    ]);
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(false);

    d.characters.writes[1]!.resolve();
    await drained;
    expect(d.characters.writes).toHaveLength(2);
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(true);
  });

  /** A write the pool timed out rejects, as these do by hand. */
  it('let the account go once the drop save in flight and the disconnect write have both failed, logging each', async () => {
    const { logger, records } = recordingLogger();
    const d = dreamerAtTheDoor(logger);
    await d.connection.dispatch({ tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 0 } });
    const drained = d.connection.drainForShutdown();
    await settle();
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(false);

    d.characters.writes[0]!.reject();
    await settle();
    expect(d.characters.writes).toHaveLength(2);
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(false);

    d.characters.writes[1]!.reject();
    await drained;
    expect(d.dependencies.worldRouter.register(new ConnectionActor(d.dependencies), d.accountId)).toBe(true);
    expect(records.filter((record) => record['msg'] === 'failed to persist player snapshot').map((record) => record['origin'])).toEqual(['drop', 'disconnect']);
  });
});

describe('the periodic saves', () => {
  /** Each write takes longer than the next throw, so the first dreamer's lane is never idle. */
  it('reach a second dreamer while the first throws without a pause', async () => {
    const d = dreamerAtTheDoor();
    const thrown = Array.from({ length: 3 }, () => commonInstance('dagger'));
    const thrower = attachPlayer(d.town, { x: 5, z: 5 }, 'thrower', { inventory: carrying({ bag: thrown }) });
    d.town.handOver(d.entityId, true);
    const second = attachPlayer(d.town, { x: 15, z: 5 }, 'second');
    const throwNext = () => d.town.handleDropItem(thrown.shift()!.id, 0, thrower.entityId);
    throwNext();
    const pass = d.dependencies.worldRouter.checkpointAll();
    for (const write of [0, 1]) {
      throwNext();
      d.characters.writes[write]!.resolve();
      await settle();
    }
    expect(d.characters.writes.map(({ character }) => character.id).toSorted()).toEqual([
      ...[thrower.entityId, thrower.entityId, thrower.entityId, second.entityId].toSorted(),
    ]);
    for (const { resolve } of d.characters.writes) resolve();
    await pass;
  });

  it('take each snapshot as its turn comes, in the space the dreamer stands in by then, and pass over one who has left', async () => {
    const d = dreamerAtTheDoor();
    const hall = d.dependencies.worldRouter.space('Hall')!;
    const walker = attachPlayer(hall, { x: 5, z: 5 }, 'walker', { spaceId: 'Hall' });
    const leaver = attachPlayer(hall, { x: 6, z: 5 }, 'leaver', { spaceId: 'Hall' });
    const pass = d.dependencies.worldRouter.checkpointAll();
    const { checkpoint } = hall.handOver(walker.entityId, false)!;
    d.town.attach({ ...checkpoint.character, space: OUTDOOR_SPACE_ID }, checkpoint.inventory, walker.outbox, 0, 'en');
    hall.handOver(leaver.entityId, true);
    d.characters.writes[0]!.resolve();
    await settle();
    expect(d.characters.writes.map(({ character }) => [character.id, character.space])).toEqual([
      [d.entityId, OUTDOOR_SPACE_ID],
      [walker.entityId, OUTDOOR_SPACE_ID],
    ]);
    d.characters.writes[1]!.resolve();
    await pass;
  });
});

describe('an account is let go', () => {
  type Dreamer = ReturnType<typeof dreamerAtTheDoor>;
  const isFree = ({ dependencies, accountId }: Dreamer) => {
    const free = dependencies.worldRouter.register(new ConnectionActor(dependencies), accountId);
    if (free) dependencies.worldRouter.unregister(accountId);
    return free;
  };

  it('on a disconnect, only once a periodic save under way has ended, the one waiting behind it dropped', async () => {
    const d = dreamerAtTheDoor();
    const passes = [d.dependencies.worldRouter.checkpointAll(), d.dependencies.worldRouter.checkpointAll()];
    const drained = d.connection.drainForShutdown();
    await settle();
    expect([d.characters.writes.length, isFree(d)]).toEqual([1, false]);
    d.characters.writes[0]!.resolve();
    await settle();
    expect([d.characters.writes.length, isFree(d)]).toEqual([2, false]);
    d.characters.writes[1]!.resolve();
    await Promise.all([drained, ...passes]);
    expect([d.characters.writes.length, isFree(d)]).toEqual([2, true]);
  });

  it('after a transfer lost them, only once the save under way has ended, the one waiting behind it dropped', async () => {
    const d = dreamerAtTheDoor();
    await d.connection.dispatch({ tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 0 } });
    await d.connection.dispatch({ tag: 'dropItem', payload: { itemId: WAND.id, heading: 0 } });
    for (const space of [d.town, d.dependencies.worldRouter.space('Hall')!]) {
      vi.spyOn(space, 'attach').mockImplementation(() => {
        throw new Error('no room');
      });
    }
    expect(await d.connection.dispatch({ tag: 'useDoor', payload: { sector: 'Town', doorId: 'inside' } })).toMatchObject({ kind: 'close' });
    const drained = d.connection.drainForShutdown();
    await settle();
    expect(isFree(d)).toBe(false);
    d.characters.writes[0]!.resolve();
    await drained;
    expect([d.characters.writes.length, isFree(d)]).toEqual([1, true]);
  });

  it('by a shutdown that stops waiting for them, not at all', async () => {
    const d = dreamerAtTheDoor();
    const drain = d.connection.drainForShutdown.bind(d.connection);
    let drained: Promise<void> | undefined;
    vi.spyOn(d.connection, 'drainForShutdown').mockImplementation(() => {
      drained = drain();
      return Promise.resolve();
    });
    await d.dependencies.worldRouter.drainAll();
    expect(isFree(d)).toBe(false);
    d.characters.writes[0]!.resolve();
    await drained;
    expect(isFree(d)).toBe(true);
  });
});
