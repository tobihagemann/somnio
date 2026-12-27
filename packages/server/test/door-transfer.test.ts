import { afterEach, describe, expect, it, vi } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { COMBAT, OUTDOOR_SPACE_ID, headingFromCardinal, monsterKind, placedSeats, worldSecondsAtWallTime } from '@somnio/core';
import type { Character, Inventory, ModelRegistry, Point, Sector } from '@somnio/core';
import { CLOSE_GOING_AWAY, ConnectionActor } from '../src/connection/connectionActor.ts';
import { TRANSFER_LOST, handleUseDoor } from '../src/handlers/gameplay.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { MOONSTONE, characterOf, energy, engage, face, progression, payloads, wearing, wounded } from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { SEATED_REGISTRY, attachPlayer, makeDoor, makeMonsterSpawn, makeNPC, makeSector, makeSectorLine } from './support/sectorFactory.ts';
import { NOON_WALL_MS, makeStubConnectionDependencies } from './support/stubDependencies.ts';
import { StubCharacterRepository } from './support/stubRepositories.ts';

const WORLD_SECONDS = worldSecondsAtWallTime(NOON_WALL_MS);
/** The first join of a player alone in a one-sector view: `enterSpace`, `sector`, `entity`, `inventory`, `energy`, `progression`, `quests`, `seenGround`, `cooldowns`. */
const JOIN_FRAMES = 9;
/** Not the fresh character's default, so a join that dropped the character's people would show. */
const PEOPLE = 'umbrae';

/** `Town` with a door at (10, 10) into the interior `Hall`, whose door at (5, 9) leads back. */
function town(hall: Partial<Sector> = {}): Sector[] {
  return [
    makeSector('Town', makeDoor('inside', { x: 10, z: 10 }, { sector: 'Hall', door: 'exit' })),
    interiorSector('Hall', { ...makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' }), ...hall }),
  ];
}

function attachedAt(
  sectors: Sector[],
  at: Point,
  characters = new StubCharacterRepository(),
  character: Partial<Character> = {},
  wallMs = NOON_WALL_MS,
  now?: () => number,
  registry?: ModelRegistry,
) {
  const dependencies = makeStubConnectionDependencies({ sectors, characters, wallNow: () => wallMs, now, registry });
  const connection = new ConnectionActor(dependencies);
  const { entityId } = attachPlayer(dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!, at, 'walker', {
    outbox: connection.outbox,
    worldSeconds: worldSecondsAtWallTime(wallMs),
    character: { people: PEOPLE, ...character },
  });
  connection.markAttached(entityId, OUTDOOR_SPACE_ID, crypto.randomUUID());
  const useDoor = (sector: string, doorId: string) => handleUseDoor({ sector, doorId }, entityId, OUTDOOR_SPACE_ID, connection, dependencies);
  const snapshotIn = (spaceId: string) => dependencies.worldRouter.space(spaceId)!.snapshotForPlayer(entityId)?.character;
  return { connection, dependencies, entityId, useDoor, snapshotIn };
}

describe('handleUseDoor', () => {
  it('moves the player in front of the counterpart door, facing away from it', () => {
    const w = attachedAt(town(), { x: 10, z: 9.7 });
    expect(w.useDoor('Town', 'inside')).toEqual({ spaceId: 'Hall', arrived: true });
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toBeUndefined();
    expect(w.snapshotIn('Hall')).toMatchObject({ space: 'Hall', position: { x: 5, z: 8.2 }, facing: headingFromCardinal('north') });
  });

  it("starts the arrival with exactly one enterSpace, carrying the world clock and the character's people", async () => {
    const w = attachedAt(town(), { x: 10, z: 9.7 });
    w.useDoor('Town', 'inside');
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
    ]);
    expect(arrival[0]).toEqual({
      tag: 'enterSpace',
      payload: { spaceId: 'Hall', selfId: w.entityId, people: PEOPLE, worldSeconds: WORLD_SECONDS, placementRevision: 1 },
    });
  });

  it('names the door taken on the leave everyone who saw the player is sent', () => {
    const w = attachedAt(town(), { x: 10, z: 9.7 });
    const viewer = recordingOutbox();
    attachPlayer(w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!, { x: 12, z: 9 }, 'viewer', { outbox: viewer.outbox });
    w.useDoor('Town', 'inside');
    expect(payloads(viewer.sent, 'leave')).toEqual([{ entityId: w.entityId, leftGame: false, door: { sector: 'Town', doorId: 'inside' } }]);
  });

  it('accepts a player within the slack around the trigger and refuses one beyond it', () => {
    // The trigger reaches from z 10 north to z 9.42; the slack adds a meter.
    const within = attachedAt(town(), { x: 10, z: 8.6 });
    expect(within.useDoor('Town', 'inside')).toMatchObject({ spaceId: 'Hall', arrived: true });
    const beyond = attachedAt(town(), { x: 10, z: 8 });
    expect(beyond.useDoor('Town', 'inside')).toBeUndefined();
  });

  it.each([
    ['refuses a dreamer seated outside the slack, though their exit lies within it', true, undefined],
    ['accepts a dreamer standing on that exit', false, { spaceId: 'Hall', arrived: true }],
  ])('%s', (_label, seated, outcome) => {
    // A chair north of the door, looking at it: its point lies 0.37 m beyond the slack, and its front entry, where its sitter came from, 0.13 m within it.
    const [square, hall] = town();
    const chair = { id: 'chair-1', modelId: 'chair', x: 10, z: 8, yaw: 0, elevation: 0 };
    const sectors = [{ ...square!, placements: [...square!.placements, chair] }, hall!];
    const [seat] = placedSeats(sectors[0]!, SEATED_REGISTRY);
    const front = seat!.entries.find(({ point }) => point.x === 10)!.point;
    const w = attachedAt(sectors, front, undefined, {}, NOON_WALL_MS, undefined, SEATED_REGISTRY);
    if (seated) w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!.handleTakeSeat(seat!.ref, w.entityId);
    expect(w.useDoor('Town', 'inside')).toEqual(outcome);
  });

  it.each([
    ['from outside its trigger', 'Town', 'inside', { x: 3, z: 3 }],
    ['for a door the sector does not have', 'Town', 'cellar', { x: 10, z: 9.7 }],
    ['for a door of another space', 'Hall', 'exit', { x: 10, z: 9.7 }],
  ])('answers a useDoor %s with doorRefused and leaves the player in place', async (_label, sector, doorId, at) => {
    const w = attachedAt(town(), at);
    expect(w.useDoor(sector, doorId)).toBeUndefined();
    expect((await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES)).toEqual([{ tag: 'doorRefused', payload: { sector, doorId } }]);
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toMatchObject({ space: OUTDOOR_SPACE_ID, position: at });
  });

  /** The world clock stands still in the stub, so the hour of the join is the hour of the request. */
  it.each([
    ['refuses by day', 19.9, undefined],
    ['opens at night', 20, { spaceId: 'Hall', arrived: true }],
  ])('%s a door that opens only at night', async (_label, hour, outcome) => {
    const [square, hall] = town();
    const nightOnly = { ...square!, doors: square!.doors.map((door) => ({ ...door, nightOnly: true as const })) };
    const w = attachedAt([nightOnly, hall!], { x: 10, z: 9.7 }, undefined, {}, Date.UTC(2026, 11, 1) + hour * 150_000);
    expect(w.useDoor('Town', 'inside')).toEqual(outcome);
    if (outcome === undefined) {
      expect((await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES)).toEqual([{ tag: 'doorRefused', payload: { sector: 'Town', doorId: 'inside' } }]);
    }
  });

  it('resolves the door by its sector when two sectors of the space share a door id', () => {
    const sectors = [
      ...makeSectorLine({
        west: makeDoor('in', { x: 10, z: 10 }, { sector: 'WestHall', door: 'exit' }),
        middle: makeDoor('in', { x: 10, z: 10 }, { sector: 'MiddleHall', door: 'exit' }),
      }),
      interiorSector('WestHall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'West', door: 'in' })),
      interiorSector('MiddleHall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'Middle', door: 'in' })),
    ];
    // In the trigger of Middle's door, which stands at x 30 in the space.
    const w = attachedAt(sectors, { x: 30, z: 9.7 });
    expect(w.useDoor('West', 'in')).toBeUndefined();
    expect(w.useDoor('Middle', 'in')).toEqual({ spaceId: 'MiddleHall', arrived: true });
  });

  it('leaves the connection in the space the player arrived in, for the next move and for the disconnect checkpoint', async () => {
    const characters = new StubCharacterRepository();
    const persistCheckpoint = vi.spyOn(characters, 'persistCheckpoint');
    const w = attachedAt(town(), { x: 10, z: 9.7 }, characters);
    expect(await w.connection.dispatch({ tag: 'useDoor', payload: { sector: 'Town', doorId: 'inside' } })).toEqual({ kind: 'keepOpen' });
    await w.connection.dispatch({ tag: 'move', payload: { x: 5, z: 8, facing: 180, gait: 'walk', placementRevision: 1 } });
    expect(w.snapshotIn('Hall')).toMatchObject({ position: { x: 5, z: 8 } });
    await w.connection.drainForShutdown();
    expect(persistCheckpoint.mock.calls).toEqual([[expect.objectContaining({ id: w.entityId, space: 'Hall', position: { x: 5, z: 8 } }), wearing()]]);
    expect(w.snapshotIn('Hall')).toBeUndefined();
  });

  /** One placement carrying more than `maxFrameLength` of `modelId` makes the target's `sector` frame fail to encode. */
  it('puts the player back in the source space when the target cannot attach, with exactly one enterSpace', async () => {
    const oversized = { id: 'oversized', modelId: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1), x: 1, z: 1, yaw: 0, elevation: 0 };
    const hall = town()[1]!;
    const w = attachedAt(town({ placements: [...hall.placements, oversized] }), { x: 10, z: 9.7 });
    const outcome = w.useDoor('Town', 'inside');
    expect(outcome).not.toBe(TRANSFER_LOST);
    expect(outcome).toEqual({ spaceId: OUTDOOR_SPACE_ID, arrived: false });
    expect(w.snapshotIn(OUTDOOR_SPACE_ID)).toMatchObject({ space: OUTDOOR_SPACE_ID, position: { x: 10, z: 9.7 } });
    expect(w.snapshotIn('Hall')).toBeUndefined();
    // The restoring `enterSpace` is what releases the client's wait for the transfer.
    const restore = (await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES);
    expect(restore.map((message) => message.tag)).toEqual([
      'enterSpace',
      'sector',
      'entity',
      'inventory',
      'energy',
      'progression',
      'quests',
      'seenGround',
      'cooldowns',
    ]);
    expect(restore[0]).toMatchObject({ payload: { spaceId: OUTDOOR_SPACE_ID, people: PEOPLE, placementRevision: 1 } });
  });

  describe('with an ability used half a second before', () => {
    /** Braced for 4 s, Brace's own cooldown 15 s, and the global one 0.75 s, each half a second along. */
    const RUNNING = {
      cooldowns: { globalSeconds: 0.25, cooldowns: [{ abilityId: 'brace', seconds: 14.5 }] },
      effects: { effects: [{ effectId: 'braced', seconds: 3.5 }] },
    };

    function braced(sectors: Sector[]) {
      const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
      const w = attachedAt(sectors, { x: 10, z: 9.7 }, new StubCharacterRepository(), { progression: progression('fighter', { brace: 1 }) });
      w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!.handleUseAbility('brace', w.entityId);
      now.mockReturnValue(1500);
      return w;
    }

    afterEach(() => vi.restoreAllMocks());

    it('carries its effect and its cooldowns through the door, sending both after enterSpace', async () => {
      const w = braced(town());
      expect(w.useDoor('Town', 'inside')).toEqual({ spaceId: 'Hall', arrived: true });
      const arrival = (await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES + 4);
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
        'effects',
      ]);
      expect(arrival.at(-2)).toEqual({ tag: 'cooldowns', payload: RUNNING.cooldowns });
      expect(arrival.at(-1)).toEqual({ tag: 'effects', payload: { entityId: w.entityId, ...RUNNING.effects } });
      const hall = w.dependencies.worldRouter.space('Hall')!;
      hall.handleUseAbility('brace', w.entityId);
      expect(hall.snapshotForPlayer(w.entityId)!.character.energy.spiritCurrent).toBe(85);
    });

    it('shows the effect it carries to a dreamer already standing where it arrives', () => {
      const w = braced(town());
      const watcher = recordingOutbox();
      attachPlayer(w.dependencies.worldRouter.space('Hall')!, { x: 3, z: 5 }, 'watcher', { spaceId: 'Hall', outbox: watcher.outbox });
      w.useDoor('Town', 'inside');
      const shown = watcher.sent.filter(
        (message) => (message.tag === 'entity' && message.payload.id === w.entityId) || (message.tag === 'effects' && message.payload.entityId === w.entityId),
      );
      expect(shown.map((message) => message.tag)).toEqual(['entity', 'effects']);
      expect(shown[1]).toEqual({ tag: 'effects', payload: { entityId: w.entityId, ...RUNNING.effects } });
    });

    it('carries them back with the player when the target cannot attach', async () => {
      const oversized = { id: 'oversized', modelId: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1), x: 1, z: 1, yaw: 0, elevation: 0 };
      const hall = town()[1]!;
      const w = braced(town({ placements: [...hall.placements, oversized] }));
      expect(w.useDoor('Town', 'inside')).toEqual({ spaceId: OUTDOOR_SPACE_ID, arrived: false });
      const restore = (await collectMessages(w.connection.outbox)).slice(JOIN_FRAMES + 4);
      expect(restore.map((message) => message.tag)).toEqual([
        'enterSpace',
        'sector',
        'entity',
        'inventory',
        'energy',
        'progression',
        'quests',
        'seenGround',
        'cooldowns',
        'effects',
      ]);
      expect(restore.at(-2)).toEqual({ tag: 'cooldowns', payload: RUNNING.cooldowns });
      expect(restore.at(-1)).toEqual({ tag: 'effects', payload: { entityId: w.entityId, ...RUNNING.effects } });
    });
  });

  describe('with a tick of a heal over time due and not yet given as the player leaves', () => {
    /** Renewal at its first rank gives 2.5 a second for 10 s, 25 in all. Its first tick, 2 with 0.5 owed, is 10 ms due. */
    function renewed(characters = new StubCharacterRepository()) {
      const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
      // Rolls that never make a tick of the Renewal a critical heal.
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      const w = attachedAt(town(), { x: 10, z: 9.7 }, characters, wounded(40));
      const square = w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!;
      const healer = attachPlayer(square, { x: 8, z: 9.7 }, 'healer', {
        character: { progression: progression('healer', { touch: 2, renewal: 1 }) },
        inventory: wearing(MOONSTONE),
      });
      square.handleTarget(w.entityId, healer.entityId);
      square.handleUseAbility('renewal', healer.entityId);
      now.mockReturnValue(2010);
      return { ...w, now };
    }

    afterEach(() => vi.restoreAllMocks());

    it('arrives through the door with the tick given, and is given the whole health', () => {
      const w = renewed();
      w.useDoor('Town', 'inside');
      const arrived = w.snapshotIn('Hall')!.energy.healthCurrent;
      expect(arrived).toBe(42);
      // Beside another wounded alike, so what Renewal gives on is the gap between the two.
      const hall = w.dependencies.worldRouter.space('Hall')!;
      const other = attachPlayer(hall, { x: 3, z: 3 }, 'other', { character: wounded(42) });
      for (let ms = 2060; ms <= 14_000; ms += 50) {
        w.now.mockReturnValue(ms);
        hall.step(0.05);
      }
      const gap = w.snapshotIn('Hall')!.energy.healthCurrent - characterOf(hall, other.entityId).energy.healthCurrent;
      expect(arrived - 40 + gap).toBe(25);
    });

    it('saves the health of the tick on a disconnect', async () => {
      const characters = new StubCharacterRepository();
      const persistCheckpoint = vi.spyOn(characters, 'persistCheckpoint');
      const w = renewed(characters);
      await w.connection.drainForShutdown();
      expect(persistCheckpoint.mock.calls).toEqual([
        [expect.objectContaining({ id: w.entityId, energy: expect.objectContaining({ healthCurrent: 42 }) }), wearing()],
      ]);
    });
  });

  describe('carrying what runs on the server clock', () => {
    /** Town and Hall on one clock the test advances, with the walker attached at `at` in Town. */
    function onOneClock(sectors: Sector[], at: Point) {
      const clock = { ms: 0 };
      const w = attachedAt(sectors, at, new StubCharacterRepository(), {}, NOON_WALL_MS, () => clock.ms);
      return { clock, ...w, town: w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!, hall: w.dependencies.worldRouter.space('Hall')! };
    }

    /** A Ghost before each door: in Town north of where the walker stands, and in Hall north of where they arrive. */
    it('carries the swing timer, so a dreamer who swung just before the door swings again only once it is up', async () => {
      const ghosts = town({ monsterSpawns: [makeMonsterSpawn({ x: 5, z: 7.5 })] });
      const sectors = [{ ...ghosts[0]!, monsterSpawns: [makeMonsterSpawn({ x: 10, z: 9 })] }, ghosts[1]!];
      const w = onOneClock(sectors, { x: 10, z: 9.7 });
      w.clock.ms = monsterKind('ghost').respawnSeconds * 1000;
      w.town.step(0);
      w.hall.step(0);
      face(w.town, w.entityId, { x: 10, z: 9 });
      engage(w.town, 'monster:1', w.entityId);
      w.town.step(0);

      expect(w.useDoor('Town', 'inside')).toEqual({ spaceId: 'Hall', arrived: true });
      engage(w.hall, 'monster:1', w.entityId);
      // A second after the swing in Town, and not before, the next lands in Hall.
      for (const ms of [0, 950, 50]) {
        w.clock.ms += ms;
        w.hall.step(0);
      }
      const swings = payloads(await collectMessages(w.connection.outbox), 'blow').filter((blow) => blow.attackerId === w.entityId);
      expect(swings).toHaveLength(2);
    });

    it('does not refill the allowance on arrival', () => {
      const w = onOneClock(town(), { x: 10, z: 3 });
      // 6.7 m walked to the door leaves 0.8 m of allowance.
      w.town.handleMove({ x: 10, z: 9.7, facing: 180, gait: 'walk', placementRevision: 0 }, w.entityId);
      w.useDoor('Town', 'inside');
      w.hall.handleMove({ x: 5, z: 7, facing: 0, gait: 'walk', placementRevision: 1 }, w.entityId);
      expect(w.snapshotIn('Hall')).toMatchObject({ position: { x: 5, z: 8.2 } });
      // 2 s refill the allowance to its cap, so 6.1 m walked is taken.
      w.clock.ms += 2000;
      w.hall.handleMove({ x: 5, z: 2.1, facing: 0, gait: 'walk', placementRevision: 1 }, w.entityId);
      expect(w.snapshotIn('Hall')).toMatchObject({ position: { x: 5, z: 2.1 } });
    });

    it('counts the rest taken before the door into the allowance', () => {
      const w = onOneClock(town(), { x: 10, z: 3 });
      w.town.handleMove({ x: 10, z: 9.7, facing: 180, gait: 'walk', placementRevision: 0 }, w.entityId);
      // 2 s at the door refill the allowance to its cap, which 3 m walked on arrival fits.
      w.clock.ms += 2000;
      w.useDoor('Town', 'inside');
      w.hall.handleMove({ x: 5, z: 5.2, facing: 0, gait: 'walk', placementRevision: 1 }, w.entityId);
      expect(w.snapshotIn('Hall')).toMatchObject({ position: { x: 5, z: 5.2 } });
    });
  });

  /** A greeting the dialog catalog translates, said to whoever arrives within speaking distance. */
  const GREETING = 'Welcome, $name!';

  it('takes the language NPCs speak to the player in through the door', async () => {
    const w = attachedAt(town({ npcs: [makeNPC('greeter', { x: 5, z: 7 }, { greeting: GREETING })] }), { x: 10, z: 9.7 });
    w.connection.locale = 'de';
    w.useDoor('Town', 'inside');
    w.dependencies.worldRouter.space('Hall')!.step(0.05);
    expect(payloads(await collectMessages(w.connection.outbox), 'serverSay').map((line) => line.text)).toEqual(['Willkommen, walker!']);
  });

  it('keeps the language NPCs speak to the player in when the target cannot attach', async () => {
    const oversized = { id: 'oversized', modelId: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1), x: 1, z: 1, yaw: 0, elevation: 0 };
    const [outside, hall] = town();
    const sectors = [
      { ...outside!, npcs: [makeNPC('greeter', { x: 11, z: 8.5 }, { greeting: GREETING })] },
      { ...hall!, placements: [...hall!.placements, oversized] },
    ];
    const w = attachedAt(sectors, { x: 10, z: 9.7 });
    w.connection.locale = 'de';
    expect(w.useDoor('Town', 'inside')).toEqual({ spaceId: OUTDOOR_SPACE_ID, arrived: false });
    w.dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!.step(0.05);
    expect(payloads(await collectMessages(w.connection.outbox), 'serverSay').map((line) => line.text)).toEqual(['Willkommen, walker!']);
  });

  describe('with a fallen dreamer dragged', () => {
    afterEach(() => vi.restoreAllMocks());

    /** Bob lies fallen 0.6 m north of Alice in Town, each on a connection the router knows as a join leaves it, Alice targeting him. */
    function besideTheFallen({
      sectors = town(),
      at = { x: 10, z: 9.7 },
      alice = {},
      inventory = wearing(),
    }: { sectors?: Sector[]; at?: Point; alice?: Partial<Character>; inventory?: Inventory } = {}) {
      const clock = { ms: 0 };
      const dependencies = makeStubConnectionDependencies({ sectors, now: () => clock.ms });
      const router = dependencies.worldRouter;
      const square = router.space(OUTDOOR_SPACE_ID)!;
      const join = (position: Point, name: string, character: Partial<Character>, worn: Inventory) => {
        const connection = new ConnectionActor(dependencies);
        const { entityId } = attachPlayer(square, position, name, { outbox: connection.outbox, character, inventory: worn });
        const accountId = crypto.randomUUID();
        router.register(connection, accountId);
        connection.markAttached(entityId, OUTDOOR_SPACE_ID, accountId);
        router.characterJoined(accountId, { id: entityId, name });
        return { connection, entityId };
      };
      const a = join(at, 'alice', alice, inventory);
      const b = join({ x: at.x, z: at.z - 0.6 }, 'bob', { energy: energy({ healthCurrent: 0 }) }, wearing());
      square.handleTarget(b.entityId, a.entityId);
      return {
        clock,
        router,
        square,
        hall: router.space('Hall')!,
        alice: a,
        bob: b,
        drag: () => square.handleDrag(true, b.entityId, a.entityId),
        useDoor: () => handleUseDoor({ sector: 'Town', doorId: 'inside' }, a.entityId, OUTDOOR_SPACE_ID, a.connection, dependencies),
      };
    }

    it("brings the body through, held, telling both, and the fallen dreamer's connection answers from where they arrived", async () => {
      const d = besideTheFallen();
      const [alice, bob] = [d.alice.entityId, d.bob.entityId];
      d.drag();
      expect(d.useDoor()).toEqual({ spaceId: 'Hall', arrived: true });
      expect(d.square.positionOf(bob)).toBeUndefined();
      expect(d.hall.isFallen(bob)).toBe(true);
      expect(d.hall.snapshotForPlayer(bob)!.character).toMatchObject({ position: { x: 5, z: 8.2 }, facing: headingFromCardinal('north') });
      expect(d.hall.holdOf(alice)).toBe(bob);
      // Giving up leaves the space Bob was brought to, letting go of the hold there.
      expect(await d.bob.connection.dispatch({ tag: 'wake', payload: {} })).toEqual({ kind: 'keepOpen' });
      expect(d.hall.positionOf(bob)).toBeUndefined();
      const hold = { targetId: bob, holderId: alice };
      for (const { outbox } of [d.alice.connection, d.bob.connection]) {
        const sent = await collectMessages(outbox);
        expect(
          payloads(sent, 'enterSpace')
            .map(({ spaceId }) => spaceId)
            .slice(0, 2),
        ).toEqual([OUTDOOR_SPACE_ID, 'Hall']);
        expect(payloads(sent, 'held')).toEqual([{ ...hold, taken: true }, { targetId: bob }, hold, { targetId: bob }]);
      }
    });

    const OVERSIZED = { id: 'oversized', modelId: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1), x: 1, z: 1, yaw: 0, elevation: 0 };

    it.each([
      [
        'the dragger cannot attach beyond the door',
        () => besideTheFallen({ sectors: town({ placements: [...town()[1]!.placements, OVERSIZED] }) }),
        { spaceId: OUTDOOR_SPACE_ID, arrived: false },
      ],
      [
        'the fallen dreamer alone cannot',
        () => {
          const d = besideTheFallen();
          const attach = d.hall.attach.bind(d.hall);
          vi.spyOn(d.hall, 'attach').mockImplementation((...args) => {
            if (args[0].id === d.bob.entityId) throw new Error('no room for the fallen');
            attach(...args);
          });
          return d;
        },
        { spaceId: 'Hall', arrived: true },
      ],
    ])('ends the hold, linking no one again, where %s', (_label, setUp, outcome) => {
      const d = setUp();
      const [alice, bob] = [d.alice.entityId, d.bob.entityId];
      d.drag();
      expect(d.useDoor()).toEqual(outcome);
      expect(d.square.isFallen(bob)).toBe(true);
      expect(d.bob.connection.state).toMatchObject({ kind: 'attached', spaceId: OUTDOOR_SPACE_ID });
      expect(d.square.holdOf(alice)).toBeUndefined();
      expect(d.hall.holdOf(alice)).toBeUndefined();
    });

    it("closes the fallen dreamer's socket where neither space takes them back, leaving them nowhere, the dragger arriving alone", async () => {
      const d = besideTheFallen();
      const [alice, bob] = [d.alice.entityId, d.bob.entityId];
      for (const space of [d.hall, d.square]) {
        const attach = space.attach.bind(space);
        vi.spyOn(space, 'attach').mockImplementation((...args) => {
          if (args[0].id === bob) throw new Error('no room for the fallen');
          attach(...args);
        });
      }
      let closed: { code: number; reason: string } | undefined;
      const run = d.bob.connection.runConnection({
        send: async () => {},
        close: (code, reason) => {
          closed = { code, reason };
        },
        pause: () => {},
        resume: () => {},
        onMessage: () => {},
        onClose: () => {},
      });
      d.drag();
      expect(d.useDoor()).toEqual({ spaceId: 'Hall', arrived: true });
      await run;
      expect(closed).toEqual({ code: CLOSE_GOING_AWAY, reason: 'connection closed' });
      expect(d.bob.connection.state).toEqual({ kind: 'awaitingLogin' });
      expect(d.router.connectionOf(bob)).toBeUndefined();
      expect(d.square.positionOf(bob)).toBeUndefined();
      expect(d.hall.positionOf(bob)).toBeUndefined();
      expect(d.hall.positionOf(alice)).toBeDefined();
      expect(d.hall.holdOf(alice)).toBeUndefined();
    });

    it("names the door on the leave of the body brought through as on the dragger's", () => {
      const d = besideTheFallen();
      const viewer = recordingOutbox();
      attachPlayer(d.square, { x: 12, z: 9 }, 'viewer', { outbox: viewer.outbox });
      d.drag();
      d.useDoor();
      const door = { sector: 'Town', doorId: 'inside' };
      expect(payloads(viewer.sent, 'leave')).toEqual([
        { entityId: d.alice.entityId, leftGame: false, door },
        { entityId: d.bob.entityId, leftGame: false, door },
      ]);
    });

    it('moves neither through a door that refuses the dragger', () => {
      const d = besideTheFallen({ at: { x: 3, z: 3 } });
      d.drag();
      expect(d.useDoor()).toBeUndefined();
      expect(d.square.holdOf(d.alice.entityId)).toBe(d.bob.entityId);
      expect(d.bob.connection.state).toMatchObject({ spaceId: OUTDOOR_SPACE_ID });
    });

    it('leaves behind, standing where they lay, a dreamer whose raise the Healer dragging them completes as they go', () => {
      const d = besideTheFallen({ alice: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) }, inventory: wearing(MOONSTONE) });
      const [alice, bob] = [d.alice.entityId, d.bob.entityId];
      engage(d.square, bob, alice);
      d.square.step(0);
      // The raise's whole time held, with no step since to complete it.
      d.clock.ms += COMBAT.raise.seconds * 1000;
      d.drag();
      expect(d.square.holdOf(alice)).toBe(bob);
      expect(d.useDoor()).toEqual({ spaceId: 'Hall', arrived: true });
      expect(d.square.isFallen(bob)).toBe(false);
      expect(d.square.positionOf(bob)).toEqual({ x: 10, z: 9.1 });
      expect(d.hall.positionOf(bob)).toBeUndefined();
      expect(d.hall.holdOf(alice)).toBeUndefined();
      expect(d.bob.connection.state).toMatchObject({ spaceId: OUTDOOR_SPACE_ID });
    });
  });
});
