import { expect, it } from 'vitest';
import { COMBAT, monsterKind, reachDistance } from '@somnio/core';
import { seededRandom } from '../../src/world/random.ts';
import { CUDGEL, RESPAWN_MS, STRIKER, coinsLying, engage, face, payloads, wearing } from '../support/combat.ts';
import { collectMessages, entities, recordingOutbox } from '../support/frames.ts';
import { attachPlayer, makeClockedSpace } from '../support/sectorFactory.ts';
import { fixtureWorld, standableNear } from './support/harness.ts';

const GHOST = monsterKind('ghost');
/** On the refuge by the door, which no Ghost of the Arena comes to. */
const REFUGE_AT = { x: 8.5, z: 8 };

/**
 * The committed Arena on a clock and a seeded roll: a booted server has neither seam, and its
 * first Ghost spawns a minute after boot.
 */
it('a Ghost of the committed Arena is fought until it falls and lies its lie time, and its spawn then keeps a full count alive again', async () => {
  const { clock, space } = makeClockedSpace(fixtureWorld(), 'EdariaArena', { random: seededRandom(3) });
  clock.ms = RESPAWN_MS;
  space.step(0);
  const scout = attachPlayer(space, REFUGE_AT, 'scout', { spaceId: 'EdariaArena' });
  space.handOver(scout.entityId, true);
  const [ghost] = entities(await collectMessages(scout.outbox)).filter((entity) => entity.kind === 'monster');
  if (ghost === undefined) throw new Error('no Ghost spawned in the Arena');

  const { outbox, sent: fight } = recordingOutbox();
  const fighter = attachPlayer(space, standableNear(space, ghost, reachDistance(GHOST.radius)), 'fighter', {
    spaceId: 'EdariaArena',
    outbox,
    character: STRIKER,
    inventory: wearing(CUDGEL),
  });
  // It stands in reach, so it strikes her where it is and she faces it there for every swing.
  face(space, fighter.entityId, ghost);
  engage(space, ghost.id, fighter.entityId);
  const step = (): void => {
    clock.ms += 50;
    space.step(0.05);
  };
  for (let count = 0; count < 400 && coinsLying(fight) === 0; count += 1) step();
  // Its lie.
  for (let count = 0; count < COMBAT.lieSeconds.nightmare / 0.05; count += 1) step();
  // Its bounty lies for her, and her purse stays empty until she picks it up.
  expect(coinsLying(fight)).toBe(GHOST.bounty);
  expect(space.snapshotForPlayer(fighter.entityId)!.inventory.coins).toBe(0);
  expect(space.isFallen(fighter.entityId)).toBe(false);
  space.handOver(fighter.entityId, true);
  expect(payloads(fight, 'blow').filter((blow) => blow.attackerId === fighter.entityId && blow.hit)).toHaveLength(3);
  expect(
    payloads(fight, 'condition')
      .filter((sent) => sent.entityId === ghost.id)
      .at(-1),
  ).toEqual({ entityId: ghost.id, condition: 'fallen' });
  expect(payloads(fight, 'leave')).toContainEqual({ entityId: ghost.id, leftGame: false });

  // The spawn keeps three alive. Counting the one driven off, that takes a fourth.
  for (let refill = 0; refill < 4; refill += 1) {
    clock.ms += RESPAWN_MS;
    space.step(0);
  }
  const observer = attachPlayer(space, REFUGE_AT, 'observer', { spaceId: 'EdariaArena' });
  const alive = entities(await collectMessages(observer.outbox)).filter((entity) => entity.kind === 'monster');
  expect(alive.map((entity) => entity.id).sort()).toEqual(['monster:2', 'monster:3', 'monster:4']);
});
