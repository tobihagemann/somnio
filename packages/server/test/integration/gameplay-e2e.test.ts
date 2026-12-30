import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  NO_PROGRESSION,
  NO_QUESTS,
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  SPEECH,
  buildSpaceCollision,
  dialogLine,
  dialogStepFits,
  distance,
  doorContains,
  headingFromCardinal,
  isLegalMove,
  npcsInWalk,
  resolveDoor,
  worldSecondsAtWallTime,
} from '@somnio/core';
import type { Point } from '@somnio/core';
import { PostgresCharacterRepository, STARTER_SECTOR } from '@somnio/data';
import { CLOSE_GOING_AWAY } from '../../src/connection/connectionActor.ts';
import { FRAME_LIMITS } from '../../src/connection/frameLimits.ts';
import { TestClient } from '../support/liveServer.ts';
import {
  bootTestServer,
  closeAndAwaitCleanup,
  drainFrames,
  emailFor,
  fixtureWorld,
  frame,
  joinFreshPlayer,
  joinFreshPlayerAt,
  loginOverWire,
  pollUntil,
  registerFrame,
  selfPosition,
  standableNear,
  startDatabase,
  uniqueName,
} from './support/harness.ts';
import type { DatabaseHarness, TestServer } from './support/harness.ts';

const LIBUS = `npc:${STARTER_SECTOR}/libus`;
/** The wall clock the server's world clock reads, frozen so a join's `enterSpace` carries a clock the test can name. */
const WALL_MS = Date.UTC(2027, 2, 14, 21, 7, 33);

let harness: DatabaseHarness;
let server: TestServer;
const world = fixtureWorld();
const librarySector = world.spaces.get(STARTER_SECTOR)!.sectors[0]!;
const square = world.spaces.get(OUTDOOR_SPACE_ID)!.sectors.find((sector) => sector.name === 'EdariaSquare')!;
const libraryExit = resolveDoor(
  librarySector,
  librarySector.doors.find((door) => door.id === 'exit')!,
  world.registry,
)!;
const townhallDoor = resolveDoor(
  square,
  square.doors.find((door) => door.id === 'to-edarialibrary')!,
  world.registry,
)!;

function library() {
  return server.server.worldRouter.space(STARTER_SECTOR)!;
}

/** A point a short step from `from` that a player can stand on. */
function stepFrom(from: Point): Point {
  return standableNear(library(), from, 2 * SOMNIO_CONSTANTS.playerRadius + 0.2);
}

beforeAll(async () => {
  harness = await startDatabase();
  server = await bootTestServer(harness.url, { wallNow: () => WALL_MS });
});
// A closed socket's server-side unregister and `leave` broadcast finish after the client's own
// close event, so without this a test's first joiner can receive the previous test's stale
// `leave` ahead of the one it waits for.
afterEach(async () => {
  await pollUntil(() => Promise.resolve(server.server.worldRouter.loggedInPlayerCount() === 0 ? true : undefined));
});
afterAll(async () => {
  await server.stop();
  await harness.stop();
});

describe('gameplay end to end', () => {
  it('register then login flow surfaces success codes', async () => {
    const email = emailFor(uniqueName('alice'));
    const client = await TestClient.open(server.url);
    await client.next();
    client.send(registerFrame(email));
    expect(await client.next()).toEqual({ tag: 'registerResult', payload: { result: 'ok' } });
    client.send(frame({ tag: 'login', payload: { email, password: 'secret-pass' } }));
    expect(await client.next()).toEqual({ tag: 'loginResult', payload: { result: 'ok' } });
    await client.close();
  });

  it('a fresh player joins the starter sector at its spawn, with the world clock in enterSpace', async () => {
    const joined = await joinFreshPlayer(server.url, 'fresh');
    const tags = joined.join.map((message) => message.tag);
    expect(tags.slice(tags.indexOf('enterSpace'), tags.indexOf('enterSpace') + 8)).toEqual([
      'enterSpace',
      'sector',
      'entity',
      'inventory',
      'energy',
      'progression',
      'quests',
      'seenGround',
    ]);
    expect(joined.spaceId).toBe(STARTER_SECTOR);
    expect(selfPosition(joined)).toEqual({ x: librarySector.spawn!.x, z: librarySector.spawn!.z });
    const enter = joined.join.find((message) => message.tag === 'enterSpace')!;
    const worldSeconds = enter.tag === 'enterSpace' ? enter.payload.worldSeconds : Number.NaN;
    expect(worldSeconds).toBe(worldSecondsAtWallTime(WALL_MS));
    expect(joined.join.filter((message) => message.tag === 'entity').map((message) => message.tag === 'entity' && message.payload.id)).toContain(LIBUS);
    await joined.client.close();
  });

  it('a move reaches a peer in the same space in a moves batch and never echoes to the mover', async () => {
    const listener = await joinFreshPlayer(server.url, 'peer-a');
    const mover = await joinFreshPlayer(server.url, 'peer-b');
    const target = stepFrom(selfPosition(mover));
    mover.client.send(frame({ tag: 'move', payload: { ...target, facing: headingFromCardinal('east'), gait: 'walk', placementRevision: 0 } }));
    const { target: observed } = await listener.client.until('moves');
    expect(observed).toEqual({ tag: 'moves', payload: { moves: [{ id: mover.entityId, ...target, facing: headingFromCardinal('east'), gait: 'walk' }] } });
    // Nothing the mover received since its join is its own move echoed back, or a correction.
    const after = await drainFrames(mover.client);
    expect(after.filter((message) => message.tag === 'moves' || message.tag === 'correction')).toEqual([]);
    await mover.client.close();
    await listener.client.close();
  });

  it('a listener hears only the burst of a speaker who floods past the speech budget', async () => {
    const listener = await joinFreshPlayer(server.url, 'hearer');
    const speaker = await joinFreshPlayer(server.url, 'flooder');
    await drainFrames(listener.client);
    for (let line = 0; line < 2 * FRAME_LIMITS.speech.burst; line += 1) {
      speaker.client.send(frame({ tag: 'clientSay', payload: { text: `line ${line}`, kind: 'say' } }));
    }
    await drainFrames(speaker.client);
    const heard = (await drainFrames(listener.client)).filter((message) => message.tag === 'serverSay' && message.payload.entityId === speaker.entityId);
    expect(heard).toHaveLength(FRAME_LIMITS.speech.burst);
    await speaker.client.close();
    await listener.client.close();
  });

  it('a door transfer moves the player in front of the counterpart door and broadcasts a leave naming the door', async () => {
    const stayer = await joinFreshPlayer(server.url, 'stay');
    const walker = await joinFreshPlayerAt(server, 'walk', { space: STARTER_SECTOR, position: libraryExit.arrival });
    walker.client.send(frame({ tag: 'useDoor', payload: { sector: STARTER_SECTOR, doorId: 'exit' } }));
    const { target: enter } = await walker.client.until('enterSpace');
    expect(enter).toMatchObject({ tag: 'enterSpace', payload: { spaceId: OUTDOOR_SPACE_ID, selfId: walker.entityId } });
    const arrival = await drainFrames(walker.client);
    expect(arrival.flatMap((message) => (message.tag === 'sector' ? [message.payload.sector.name] : []))).toContain('EdariaSquare');
    const self = arrival.find((message) => message.tag === 'entity' && message.payload.id === walker.entityId);
    expect(self).toMatchObject({ payload: { x: townhallDoor.arrival.x, z: townhallDoor.arrival.z, facing: townhallDoor.facing } });
    const { target: leave } = await stayer.client.until('leave');
    expect(leave).toEqual({ tag: 'leave', payload: { entityId: walker.entityId, leftGame: false, door: { sector: STARTER_SECTOR, doorId: 'exit' } } });
    await walker.client.close();
    await stayer.client.close();
  });

  /**
   * On the square's main street, because no furnished room has a legal straight run longer than the
   * 7.5 m a full movement allowance covers. So the move is refused for its length alone, and the
   * townhall door is used from outside its trigger.
   */
  it('a move further than the allowance and a door used from afar are both refused', async () => {
    const outdoors = server.server.worldRouter.space(OUTDOOR_SPACE_ID)!;
    const space = world.spaces.get(OUTDOOR_SPACE_ID)!;
    const start = standableNear(outdoors, { x: 20.5, z: 26 }, 1);
    const target = standableNear(outdoors, { x: 20.5, z: 35 }, 1);
    expect(distance(start, target)).toBeGreaterThan(7.5);
    expect(isLegalMove(buildSpaceCollision(space, world.registry), start, target, SOMNIO_CONSTANTS.playerSlimRadius, npcsInWalk(space))).toBe(true);
    expect(doorContains(townhallDoor, start, SOMNIO_CONSTANTS.doorUseSlack)).toBe(false);
    const cheat = await joinFreshPlayerAt(server, 'cheat', { space: OUTDOOR_SPACE_ID, position: start });
    expect(selfPosition(cheat)).toEqual(start);
    cheat.client.send(frame({ tag: 'move', payload: { ...target, facing: 0, gait: 'run', placementRevision: 0 } }));
    cheat.client.send(frame({ tag: 'useDoor', payload: { sector: 'EdariaSquare', doorId: 'to-edarialibrary' } }));
    // Nightmares moving in Blossom Meadow next door are in view too, so only the answers to the two requests are read.
    const answers = (await drainFrames(cheat.client)).filter((message) => message.tag === 'correction' || message.tag === 'doorRefused');
    expect(answers).toEqual([
      { tag: 'correction', payload: start },
      { tag: 'doorRefused', payload: { sector: 'EdariaSquare', doorId: 'to-edarialibrary' } },
    ]);
    expect(outdoors.snapshotForPlayer(cheat.entityId)?.character.position).toEqual(start);
    await cheat.client.close();
  });

  it('an NPC greets the player who comes within speaking distance, answers their interact with its next line, and says none to one who asks from afar', async () => {
    const libus = librarySector.npcs.find((npc) => npc.id === 'libus')!;
    const beside = standableNear(library(), libus, SOMNIO_CONSTANTS.speakingDistance);
    const talker = await joinFreshPlayerAt(server, 'talker', { space: STARTER_SECTOR, position: beside });
    const line = (step: string) => ({
      tag: 'serverSay',
      payload: {
        entityId: LIBUS,
        name: libus.name,
        kind: 'say',
        text: dialogLine(step, talker.name),
        clarity: 1,
        x: libus.x,
        z: libus.z,
      },
    });
    // The greeting comes on a space step, which can run before the join's drain is answered.
    const greeting = talker.join.find((message) => message.tag === 'serverSay') ?? (await talker.client.until('serverSay')).target;
    expect(greeting).toEqual(line(libus.greeting!));
    const corners = [0, librarySector.size.width].flatMap((x) => [0, librarySector.size.depth].map((z) => ({ x, z })));
    const furthest = corners.reduce((best, corner) => (distance(corner, libus) > distance(best, libus) ? corner : best));
    const listening = standableNear(library(), furthest, 1);
    const afar = await joinFreshPlayerAt(server, 'afar', { space: STARTER_SECTOR, position: listening });
    expect(selfPosition(afar)).toEqual(listening);
    expect(distance(listening, libus)).toBeGreaterThan(SPEECH.say.clearMeters);
    expect(distance(listening, libus)).toBeLessThan(SPEECH.say.reachMeters);
    afar.client.send(frame({ tag: 'interact', payload: { carrierId: LIBUS } }));
    // Each is told the other's health at a space step of its own time (`nearbyVitals`), so that frame is passed over.
    const answered = async () => (await drainFrames(afar.client)).filter((message) => message.tag !== 'nearbyVitals');
    // The drain is answered behind the `interact`, so the one from afar is handled before the one from beside.
    expect(await answered()).toEqual([]);
    talker.client.send(frame({ tag: 'interact', payload: { carrierId: LIBUS } }));
    // A fresh dreamer hears the first step for one who may take Libus's errand.
    const firstStep = libus.dialog.find((step) =>
      dialogStepFits(step.when, { progression: NO_PROGRESSION, quests: NO_QUESTS, people: undefined }, libus.service),
    )!;
    expect((await talker.client.until('serverSay')).target).toEqual(line(firstStep.text));
    // The one from afar stands past the clear radius of Libus's lines, so they hear the line crumbled, and nothing else since the `interact`.
    const overheard = await answered();
    expect(overheard).toMatchObject([{ tag: 'serverSay', payload: { entityId: LIBUS, kind: 'say' } }]);
    const [said] = overheard;
    const payload = said?.tag === 'serverSay' ? said.payload : undefined;
    expect(payload?.clarity).toBeLessThan(1);
    expect(payload?.text).toContain('...');
    await talker.client.close();
    await afar.client.close();
  });

  it('graceful shutdown drains in-flight frames before closing connections', async () => {
    const local = await startDatabase();
    const own = await bootTestServer(local.url);
    try {
      const { name, client } = await joinFreshPlayer(own.url, 'drainer');
      const characters = new PostgresCharacterRepository(local.db);
      const beforeShutdown = (await characters.findByName(name))!.lastSeen;
      const shutdown = own.server.shutdown();
      const closed = await client.closed;
      await shutdown;
      expect([CLOSE_GOING_AWAY, 1000]).toContain(closed.code);
      // The drain's snapshot landed: the shutdown checkpoint advanced the row, not only the close.
      const afterShutdown = (await characters.findByName(name))!.lastSeen;
      expect(afterShutdown.getTime()).toBeGreaterThan(beforeShutdown.getTime());
    } finally {
      own.logging.cleanup();
      await local.stop();
    }
  });

  it('a login requesting a session token can resume without a password', async () => {
    const name = uniqueName('resumer');
    const client = await TestClient.open(server.url);
    await client.next();
    client.send(registerFrame(emailFor(name)));
    await client.until('registerResult');
    await client.close();
    const first = await loginOverWire(server.url, name, { requestSessionToken: true });
    const token = first.join.find((message) => message.tag === 'sessionToken');
    expect(token?.tag).toBe('sessionToken');
    await closeAndAwaitCleanup(first, server);
    const second = await TestClient.open(server.url);
    await second.next();
    if (token?.tag === 'sessionToken') second.send(frame({ tag: 'redeemSession', payload: { token: token.payload.token } }));
    expect(await second.next()).toEqual({ tag: 'loginResult', payload: { result: 'ok' } });
    await second.close();
  });
});
