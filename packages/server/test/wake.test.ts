import { describe, expect, it, vi } from 'vitest';
import { OUTDOOR_SPACE_ID, headingFromCardinal, inventoryMessage, worldSecondsAtWallTime } from '@somnio/core';
import type { Character, Inventory, ItemInstance, Point, Sector } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import { handleUseDoor, handleWake } from '../src/handlers/gameplay.ts';
import { common } from '../../core/test/support/items.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { CUDGEL, energy, payloads, wearing } from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeDoor, makeNPC, makeSector } from './support/sectorFactory.ts';
import { NOON_WALL_MS, makeStubConnectionDependencies } from './support/stubDependencies.ts';

const WORLD_SECONDS = worldSecondsAtWallTime(NOON_WALL_MS);
const JOIN_FRAMES = 9;
const FELL_AT: Point = { x: 10, z: 9.7 };
const FALLEN: Partial<Character> = { people: 'sopors', energy: energy({ healthCurrent: 0, balanceCurrent: 3, spiritCurrent: 60 }) };
const INN_SPAWN = { x: 3, z: 4, facing: headingFromCardinal('east') };

/** Trousers that add 46 Health, 6 of it their own, at `wear`. */
const trousers = (wear: number): ItemInstance => ({
  id: '00000000-0000-7000-8000-000000000051',
  ...common('trousers'),
  rarity: 'rare',
  affixes: [{ affixId: 'health', value: 40 }],
  wear,
});

const INN = 'EdariaInn';

/** `Town` with a door at (10, 10) into the inn, where Quieta stands and a dreamer who gave up wakes at (3, 4). */
function world(inn: Partial<Sector> = { spawn: INN_SPAWN }): Sector[] {
  return [
    makeSector('Town', makeDoor('inside', { x: 10, z: 10 }, { sector: INN, door: 'exit' })),
    interiorSector(INN, { ...makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' }), npcs: [makeNPC('quieta', { x: 8, z: 2 }, {})], ...inn }),
  ];
}

function attached(character: Partial<Character>, sectors = world(), inventory = wearing()) {
  const dependencies = makeStubConnectionDependencies({ sectors });
  const connection = new ConnectionActor(dependencies);
  const { entityId } = attachPlayer(dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!, FELL_AT, 'dreamer', {
    outbox: connection.outbox,
    worldSeconds: WORLD_SECONDS,
    character,
    inventory,
  });
  connection.markAttached(entityId, OUTDOOR_SPACE_ID, crypto.randomUUID());
  const snapshotIn = (spaceId: string) => dependencies.worldRouter.space(spaceId)!.snapshotForPlayer(entityId)?.character;
  const inventoryIn = (spaceId: string): Inventory | undefined => dependencies.worldRouter.space(spaceId)!.snapshotForPlayer(entityId)?.inventory;
  return { connection, dependencies, entityId, snapshotIn, inventoryIn };
}

describe('handleWake', () => {
  it('wakes a fallen dreamer at the inn, weakened, with enterSpace first', async () => {
    const w = attached(FALLEN);
    expect(handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toEqual({ spaceId: INN, arrived: true });
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toBeUndefined();
    // A quarter of each pool, whole, of a Sopor's 108 Health, 100 Balance, and 100 Spirit.
    expect(w.snapshotIn(INN)).toMatchObject({
      space: INN,
      position: { x: 3, z: 4 },
      facing: INN_SPAWN.facing,
      energy: { healthCurrent: 27, balanceCurrent: 25, spiritCurrent: 25 },
    });
    const arrival = (await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES);
    expect(arrival.map((message) => message.tag)).toEqual([
      'enterSpace',
      'sector',
      'entity',
      'inventory',
      'energy',
      'progression',
      'quests',
      'seenGround',
      'cooldowns',
      'entity',
    ]);
    expect(arrival[0]).toEqual({
      tag: 'enterSpace',
      payload: { spaceId: INN, selfId: w.entityId, people: 'sopors', worldSeconds: WORLD_SECONDS, placementRevision: 1 },
    });
    expect(arrival[2]).toMatchObject({ payload: { id: w.entityId, condition: 'failing' } });
  });

  it('wakes a Vigil with half of each pool (Half Awake)', () => {
    const w = attached({ ...FALLEN, people: 'vigils' });
    handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies);
    // Half, whole, of a Vigil's 103 Health, 103 Balance, and 102 Spirit.
    expect(w.snapshotIn(INN)?.energy).toMatchObject({ healthCurrent: 52, balanceCurrent: 52, spiritCurrent: 51 });
  });

  it('wears what they wear by 10 more, and wakes them with their share of the maximum it leaves', async () => {
    const w = attached(FALLEN, world(), wearing({ ...CUDGEL, wear: 10 }, trousers(90)));
    handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies);
    const worn = wearing({ ...CUDGEL, wear: 20 }, trousers(100));
    expect(w.inventoryIn(INN)).toEqual(worn);
    // A quarter of a Sopor's 108 Health, where the trousers made it 154.
    expect(w.snapshotIn(INN)?.energy).toMatchObject({ healthCurrent: 27, healthMax: 108 });
    const arrival = (await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES);
    expect(payloads(arrival, 'inventory')).toEqual([inventoryMessage(worn)]);
  });

  it('that fails wears nothing, and the next try wears once', () => {
    const lying = wearing({ ...CUDGEL, wear: 10 }, trousers(90));
    const w = attached(FALLEN, world(), lying);
    vi.spyOn(w.dependencies.worldRouter.space(INN)!, 'attach').mockImplementationOnce(() => {
      throw new Error('no room at the inn');
    });
    expect(handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toEqual({ spaceId: OUTDOOR_SPACE_ID, arrived: false });
    expect(w.inventoryIn(OUTDOOR_SPACE_ID)).toEqual(lying);
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)?.energy).toMatchObject({ healthCurrent: 0, healthMax: 154 });
    expect(handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toEqual({ spaceId: INN, arrived: true });
    expect(w.inventoryIn(INN)).toEqual(wearing({ ...CUDGEL, wear: 20 }, trousers(100)));
  });

  it.each<[string, Sector[]]>([
    ['a world without the inn', [makeSector('Town')]],
    ['a world whose inn has no spawn', world({})],
  ])('wakes a fallen dreamer in %s at the starter spawn', (_label, sectors) => {
    const w = attached(FALLEN, sectors);
    expect(handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toEqual({ spaceId: STARTER_SECTOR, arrived: true });
    expect(w.snapshotIn(STARTER_SECTOR)).toMatchObject({ space: STARTER_SECTOR, position: { x: 5, z: 5 }, energy: { healthCurrent: 27 } });
  });

  it('wakes a dreamer who fell in the space they wake in', () => {
    const w = attached(FALLEN, [makeSector(INN, { spawn: { x: 4, z: 4, facing: 0 } })]);
    expect(handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toEqual({ spaceId: OUTDOOR_SPACE_ID, arrived: true });
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toMatchObject({ position: { x: 4, z: 4 }, energy: { healthCurrent: 27 } });
  });

  it('names no door on the leave everyone who saw the dreamer is sent', () => {
    const w = attached(FALLEN);
    const viewer = recordingOutbox();
    attachPlayer(w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!, { x: 12, z: 9 }, 'viewer', { outbox: viewer.outbox });
    handleWake(w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies);
    expect(payloads(viewer.sent, 'leave')).toEqual([{ entityId: w.entityId, leftGame: false }]);
  });

  it('does nothing for a standing dreamer', async () => {
    const w = attached({});
    expect(await w.connection.dispatch({ tag: 'wake', payload: {} })).toEqual({ kind: 'keepOpen' });
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toMatchObject({ position: FELL_AT, energy: { healthCurrent: 100 } });
    expect((await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES)).toEqual([]);
  });

  it('leaves the connection in the space the dreamer woke in', async () => {
    const w = attached(FALLEN);
    expect(await w.connection.dispatch({ tag: 'wake', payload: {} })).toEqual({ kind: 'keepOpen' });
    expect(w.connection.state).toMatchObject({ kind: 'attached', spaceId: INN });
    await w.connection.dispatch({ tag: 'move', payload: { x: 3, z: 4.5, facing: 0, gait: 'walk', placementRevision: 1 } });
    expect(w.snapshotIn(INN)).toMatchObject({ position: { x: 3, z: 4.5 } });
  });
});

describe('a fallen dreamer at a door', () => {
  it('is answered doorRefused from inside its trigger, and stays where they fell', async () => {
    const w = attached(FALLEN);
    expect(handleUseDoor({ sector: 'Town', doorId: 'inside' }, w.entityId, OUTDOOR_SPACE_ID, w.connection, w.dependencies)).toBeUndefined();
    expect((await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES)).toEqual([{ tag: 'doorRefused', payload: { sector: 'Town', doorId: 'inside' } }]);
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toMatchObject({ position: FELL_AT });
  });
});
