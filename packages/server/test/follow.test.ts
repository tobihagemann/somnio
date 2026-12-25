import { afterEach, describe, expect, it, vi } from 'vitest';
import { FOLLOW_COOLDOWN_SECONDS, OUTDOOR_SPACE_ID } from '@somnio/core';
import type { Point } from '@somnio/core';
import type { SomnioMessage } from '@somnio/protocol';
import { AttemptLimiter } from '../src/connection/attemptLimiter.ts';
import { ConnectionActor } from '../src/connection/connectionActor.ts';
import { FRAME_BUDGETS, FRAME_LIMITS } from '../src/connection/frameLimits.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { payloads } from './support/combat.ts';
import { collectMessages } from './support/frames.ts';
import { testLogger } from './support/logger.ts';
import { attachPlayer, makeDoor, makeSector } from './support/sectorFactory.ts';
import { makeStubConnectionDependencies } from './support/stubDependencies.ts';

const STOP: SomnioMessage = { tag: 'follow', payload: { on: false } };
const STAND: SomnioMessage = { tag: 'stand', payload: {} };
const DOOR: SomnioMessage = { tag: 'useDoor', payload: { sector: 'Town', doorId: 'inside' } };

/**
 * `Town` with a door at (10, 10) into `Hall`, Alice in its trigger with Bob and Carol in touch of her,
 * each on a connection the router knows as a join leaves it, under the frame budgets on the space's clock.
 */
function town() {
  const clock = { ms: 0 };
  const frameLimiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
  const sectors = [
    makeSector('Town', makeDoor('inside', { x: 10, z: 10 }, { sector: 'Hall', door: 'exit' })),
    interiorSector('Hall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' })),
  ];
  const dependencies = makeStubConnectionDependencies({ sectors, frameLimiter, now: () => clock.ms });
  const router = dependencies.worldRouter;
  const square = router.space(OUTDOOR_SPACE_ID)!;
  const join = (at: Point, name: string) => {
    const connection = new ConnectionActor(dependencies);
    const { entityId } = attachPlayer(square, at, name, { outbox: connection.outbox });
    const accountId = crypto.randomUUID();
    router.register(connection, accountId);
    connection.markAttached(entityId, OUTDOOR_SPACE_ID, accountId);
    router.characterJoined(accountId, { id: entityId, name });
    return { connection, entityId, accountId };
  };
  /** The dreamer's session ends and a new one takes their place in the world, as a reconnect does. */
  const reconnect = (dreamer: { entityId: string; accountId: string }, name: string) => {
    router.unregister(dreamer.accountId);
    const connection = new ConnectionActor(dependencies);
    router.register(connection, dreamer.accountId);
    connection.markAttached(dreamer.entityId, OUTDOOR_SPACE_ID, dreamer.accountId);
    router.characterJoined(dreamer.accountId, { id: dreamer.entityId, name });
    return { connection, entityId: dreamer.entityId };
  };
  const alice = join({ x: 10, z: 9.7 }, 'alice');
  const bob = join({ x: 10.6, z: 9.7 }, 'bob');
  const carol = join({ x: 10, z: 9.1 }, 'carol');
  /** `follower` targets `leader` and starts following them. */
  const follow = (follower: { connection: ConnectionActor; entityId: string }, leader: { entityId: string }) => {
    square.handleTarget(leader.entityId, follower.entityId);
    return follower.connection.dispatch({ tag: 'follow', payload: { on: true, leaderId: leader.entityId } });
  };
  /** What the leader's chat would say of followers, from every frame they were sent. */
  const told = async (leader: { connection: ConnectionActor }) => payloads(await collectMessages(leader.connection.outbox), 'followed');
  return { clock, square, router, alice, bob, carol, follow, told, reconnect };
}

async function dispatchAll(connection: ConnectionActor, messages: readonly SomnioMessage[]): Promise<void> {
  for (const message of messages) expect(await connection.dispatch(message)).toEqual({ kind: 'keepOpen' });
}

describe('a follow', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tells the leader once as it starts and once as it stops, though the follower takes a door between', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    await dispatchAll(t.alice.connection, [DOOR, STOP]);
    expect(t.alice.connection.state).toMatchObject({ spaceId: 'Hall' });
    expect(await t.told(t.bob)).toEqual([
      { name: 'alice', on: true },
      { name: 'alice', on: false },
    ]);
  });

  it('takes a start once other frames have spent the posture budget, which a follow spends none of', async () => {
    const t = town();
    await dispatchAll(
      t.alice.connection,
      Array.from({ length: FRAME_LIMITS.posture.burst }, () => STAND),
    );
    await t.follow(t.alice, t.bob);
    expect(await t.told(t.bob)).toEqual([{ name: 'alice', on: true }]);
  });

  it('tells the leader of a stop sent once other frames have spent the posture budget, and of no second as the follower leaves the game', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    await dispatchAll(t.alice.connection, [...Array.from({ length: FRAME_LIMITS.posture.burst }, () => STAND), STOP]);
    expect(t.alice.connection.following).toBeUndefined();
    await t.alice.connection.drainForShutdown();
    expect(await t.told(t.bob)).toEqual([
      { name: 'alice', on: true },
      { name: 'alice', on: false },
    ]);
  });

  it.each([
    ['loses their connection', (alice: ConnectionActor) => alice.drainForShutdown()],
    ['leaves the game for their dreamers', (alice: ConnectionActor) => dispatchAll(alice, [{ tag: 'leaveGame', payload: {} }])],
  ])('tells the leader it stopped as the follower %s', async (_, leave) => {
    const t = town();
    await t.follow(t.alice, t.bob);
    await leave(t.alice.connection);
    expect(t.alice.connection.following).toBeUndefined();
    expect(await t.told(t.bob)).toEqual([
      { name: 'alice', on: true },
      { name: 'alice', on: false },
    ]);
  });

  it('tells the leader it stopped as the follower is lost in a door no space takes them through', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    for (const space of [t.square, t.router.space('Hall')!]) {
      const attach = space.attach.bind(space);
      vi.spyOn(space, 'attach').mockImplementation((...args) => {
        if (args[0].id === t.alice.entityId) throw new Error('no room');
        attach(...args);
      });
    }
    expect(await t.alice.connection.dispatch(DOOR)).toMatchObject({ kind: 'close' });
    await t.alice.connection.drainForShutdown();
    expect(await t.told(t.bob)).toEqual([
      { name: 'alice', on: true },
      { name: 'alice', on: false },
    ]);
  });

  it('refuses a start on a leader who follows the follower, telling no one', async () => {
    const t = town();
    await t.follow(t.bob, t.alice);
    await t.follow(t.alice, t.bob);
    expect(t.alice.connection.following).toBeUndefined();
    expect(await t.told(t.bob)).toEqual([]);
    expect(await t.told(t.alice)).toEqual([{ name: 'bob', on: true }]);
  });

  it('takes a start on a leader who follows a session the follower has since left', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    const bobAgain = t.reconnect(t.bob, 'bob');
    await t.follow(bobAgain, t.alice);
    expect(bobAgain.connection.following).toEqual({ leader: t.alice.connection, leaderId: t.alice.entityId, name: 'bob' });
    expect(await t.told(t.alice)).toEqual([{ name: 'bob', on: true }]);
  });

  it('keeps following the first leader, telling no one, when a start names a leader with no session in the world', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    t.router.unregister(t.carol.accountId);
    t.clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000;
    await t.follow(t.alice, t.carol);
    expect(t.alice.connection.following).toEqual({ leader: t.bob.connection, leaderId: t.bob.entityId, name: 'alice' });
    expect(await t.told(t.bob)).toEqual([{ name: 'alice', on: true }]);
  });

  it('says nothing again for a start on the leader already followed', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    t.clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000;
    await t.follow(t.alice, t.bob);
    expect(await t.told(t.bob)).toEqual([{ name: 'alice', on: true }]);
  });

  it('stops following the first leader as the follower starts following another', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    t.clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000;
    await t.follow(t.alice, t.carol);
    expect(t.alice.connection.following).toEqual({ leader: t.carol.connection, leaderId: t.carol.entityId, name: 'alice' });
    expect(await t.told(t.bob)).toEqual([
      { name: 'alice', on: true },
      { name: 'alice', on: false },
    ]);
    expect(await t.told(t.carol)).toEqual([{ name: 'alice', on: true }]);
  });

  it('keeps following the first leader, telling no one, when a start on another comes within the cooldown', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    await t.follow(t.alice, t.carol);
    expect(t.alice.connection.following).toEqual({ leader: t.bob.connection, leaderId: t.bob.entityId, name: 'alice' });
    expect(await t.told(t.bob)).toEqual([{ name: 'alice', on: true }]);
    expect(await t.told(t.carol)).toEqual([]);
  });

  it('tells a session the leader came back in nothing of a follow started before it', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    const bobAgain = t.reconnect(t.bob, 'bob');
    await dispatchAll(t.alice.connection, [STOP]);
    expect(await t.told(bobAgain)).toEqual([]);
  });

  /** The leader's connection lasts while they choose a dreamer, so only their time in the world tells the two apart. */
  it('tells a leader back in the world on the same connection nothing of a follow started before they left the game', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    await dispatchAll(t.bob.connection, [{ tag: 'leaveGame', payload: {} }]);
    t.bob.connection.markAttached(t.bob.entityId, OUTDOOR_SPACE_ID, t.bob.accountId);
    t.router.characterJoined(t.bob.accountId, { id: t.bob.entityId, name: 'bob' });
    await dispatchAll(t.alice.connection, [STOP]);
    expect(await t.told(t.bob)).toEqual([{ name: 'alice', on: true }]);
  });

  it('tells a session the leader came back in of a start on them sent after it', async () => {
    const t = town();
    await t.follow(t.alice, t.bob);
    const bobAgain = t.reconnect(t.bob, 'bob');
    t.clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000;
    await t.follow(t.alice, t.bob);
    expect(await t.told(bobAgain)).toEqual([{ name: 'alice', on: true }]);
  });

  it('does nothing for a stop with no follow', async () => {
    const t = town();
    await dispatchAll(t.alice.connection, [STOP]);
    await t.alice.connection.drainForShutdown();
    expect(await t.told(t.bob)).toEqual([]);
  });
});
