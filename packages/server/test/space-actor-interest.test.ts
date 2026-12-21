import { describe, expect, it } from 'vitest';
import type { SomnioMessage } from '@somnio/protocol';
import { PATHS, SPEC_GRANTS } from '@somnio/core';
import type { Sector } from '@somnio/core';
import type { SpaceActor, SpaceActorOptions } from '../src/world/spaceActor.ts';
import { MOONSTONE, energy, energyOf, engage, payloads, progression, wearing } from './support/combat.ts';
import { collectMessages, entities, entityMoves, vitalsOutbox } from './support/frames.ts';
import { attachPlayer, landsAtCenter, makeClockedSpace, makeMonsterGround, makeSectorLine, makeWorld } from './support/sectorFactory.ts';

/** West (x 0 to 20), Middle (20 to 40), East (40 to 60): West and East are not neighbors. */
function line(overrides: { east?: Partial<Sector> } = {}, options: Partial<SpaceActorOptions> = {}) {
  const { clock, space } = makeClockedSpace(makeWorld(makeSectorLine(overrides)), undefined, options);
  const join = (name: string, x: number) => attachPlayer(space, { x, z: 10 }, name);
  /** Walks along z = 10 in accepted moves, a second of clock apart. */
  const walk = (entityId: string, toX: number) => {
    let x = space.snapshotForPlayer(entityId)!.character.position.x;
    while (x !== toX) {
      x = toX > x ? Math.min(x + 1.5, toX) : Math.max(x - 1.5, toX);
      clock.ms += 1000;
      space.handleMove({ x, z: 10, facing: 0, gait: 'jog', placementRevision: 0 }, entityId);
    }
  };
  return { clock, space, join, walk };
}

function sectorNames(messages: readonly SomnioMessage[]): string[] {
  return messages.flatMap((message) => (message.tag === 'sector' ? [message.payload.sector.name] : []));
}

/** The `entity` and `leave` frames about one entity, in order. */
function sightings(messages: readonly SomnioMessage[], entityId: string): string[] {
  return messages.flatMap((message) => {
    if (message.tag === 'entity' && message.payload.id === entityId) return ['entity'];
    if (message.tag === 'leave' && message.payload.entityId === entityId) return [`leave:${message.payload.leftGame}`];
    return [];
  });
}

describe('interest on a line of three sectors', () => {
  it('a join is sent its own sector and the neighbors, and the entities standing in them', async () => {
    const { join } = line();
    const far = join('far', 45);
    const near = join('near', 25);
    const watcher = join('watcher', 5);
    const messages = await collectMessages(watcher.outbox);
    expect(sectorNames(messages)).toEqual(['West', 'Middle']);
    expect(entities(messages).map((entity) => entity.id)).toEqual([watcher.entityId, near.entityId]);
    // The far player never hears of the watcher either.
    expect(sightings(await collectMessages(far.outbox), watcher.entityId)).toEqual([]);
  });

  it('a stationary observer gets entity when a player crosses from the third sector into the second, and leave when it crosses back', async () => {
    const { space, join, walk } = line();
    const observer = join('observer', 5);
    const walker = join('walker', 42);
    walk(walker.entityId, 39);
    space.flushMoves();
    walk(walker.entityId, 42);
    space.flushMoves();
    const messages = await collectMessages(observer.outbox);
    expect(sightings(messages, walker.entityId)).toEqual(['entity', 'leave:false']);
    expect(entities(messages).find((entity) => entity.id === walker.entityId)).toMatchObject({ x: 39, z: 10 });
    // Its moves reach the observer only while it is in view.
    expect(entityMoves(messages)).toEqual([{ id: walker.entityId, x: 39, z: 10, facing: 0, gait: 'jog' }]);
  });

  it('a stationary observer gets entity when a monster crosses from the third sector into the second, and leave when it crosses back', async () => {
    // Its spawn area reaches 4 m past East's west edge, into Middle.
    const { clock, space, join, walk } = line({ east: { monsterSpawns: [makeMonsterGround({ x: 1, z: 10 }, 5)] } }, { random: landsAtCenter(5) });
    const observer = join('observer', 5);
    const bait = join('bait', 38.5);
    clock.ms = 60_000;
    space.step(0);
    // The monster stands at x 41 in East and chases the bait west across the border.
    for (let pass = 0; pass < 20; pass += 1) space.step(0.05);
    // The bait walks east through it, and the monster follows back.
    walk(bait.entityId, 42.5);
    for (let pass = 0; pass < 30; pass += 1) space.step(0.05);
    expect(sightings(await collectMessages(observer.outbox), 'monster:1')).toEqual(['entity', 'leave:false']);
    expect(sightings(await collectMessages(bait.outbox), 'monster:1')).toEqual(['entity']);
  });

  it('a player who walks to the third sector and back is sent the first sector again', async () => {
    const { join, walk } = line();
    const stayer = join('stayer', 5);
    const walker = join('walker', 18.5);
    walk(walker.entityId, 41);
    walk(walker.entityId, 38);
    const messages = await collectMessages(walker.outbox);
    expect(sectorNames(messages)).toEqual(['West', 'Middle', 'East', 'West']);
    // The player left behind in the first sector goes out of view and comes back with it.
    expect(sightings(messages, stayer.entityId)).toEqual(['entity', 'leave:false', 'entity']);
    expect(sightings(await collectMessages(stayer.outbox), walker.entityId)).toEqual(['entity', 'leave:false', 'entity']);
  });
});

describe('a Pool of Light on a line of three sectors', () => {
  /** A Moonmender holding Pool of Light at x 5 in West, who lays one at their own feet with Shared Light, and its frame as laid. */
  function laid(space: SpaceActor) {
    const bar = SPEC_GRANTS['healer-mender'].abilities;
    const healer = attachPlayer(space, { x: 5, z: 10 }, 'healer', {
      character: {
        progression: progression(
          'healer',
          { 'pool-of-light': 1 },
          { level: 10, spec: 'healer-mender', bars: { 'healer-mender': [0, 1, 2, 3, 4].map((place) => bar[place]) } },
        ),
      },
      inventory: wearing(MOONSTONE),
    });
    space.handleTarget(healer.entityId, healer.entityId);
    space.handleUseAbility('shared-light', healer.entityId);
    return { healer, pool: { id: 'pool-1', x: 5, z: 10, radius: PATHS.poolOfLight.meters, seconds: PATHS.poolOfLight.seconds } };
  }

  it('is sent as it is laid to everyone who sees its sector, and to no one else', async () => {
    const { space, join } = line();
    const near = join('near', 25);
    const far = join('far', 45);
    const { pool } = laid(space);
    expect(payloads(await collectMessages(near.outbox), 'poolOfLight')).toEqual([pool]);
    expect(payloads(await collectMessages(far.outbox), 'poolOfLight')).toEqual([]);
  });

  it('is sent with its seconds left to a dreamer who comes into view of it, and with none as it leaves their view', async () => {
    const { clock, space, join, walk } = line();
    const walker = join('walker', 45);
    const { pool } = laid(space);
    clock.ms += 1000;
    const late = join('late', 25);
    walk(walker.entityId, 39);
    walk(walker.entityId, 42);
    expect(payloads(await collectMessages(late.outbox), 'poolOfLight')).toEqual([{ ...pool, seconds: 5 }]);
    expect(payloads(await collectMessages(walker.outbox), 'poolOfLight')).toEqual([
      { ...pool, seconds: 1 },
      { ...pool, seconds: 0 },
    ]);
  });

  it('ends for everyone who sees it as its caster leaves the space', async () => {
    const { space, join } = line();
    const near = join('near', 25);
    const { healer, pool } = laid(space);
    space.handOver(healer.entityId, true);
    expect(payloads(await collectMessages(near.outbox), 'poolOfLight')).toEqual([pool, { ...pool, seconds: 0 }]);
  });
});

describe('a target on a line of three sectors', () => {
  it('drops a target standing out of view', () => {
    const { clock, space, join } = line();
    const watcher = vitalsOutbox(clock);
    const watcherId = attachPlayer(space, { x: 5, z: 10 }, 'watcher', { outbox: watcher.outbox }).entityId;
    const far = join('far', 45);
    const near = join('near', 25);
    space.handleTarget(far.entityId, watcherId);
    space.handleTarget(near.entityId, watcherId);
    expect(watcher.sent.map(({ entityId }) => entityId)).toEqual([near.entityId]);
  });

  it('lets a target go once it leaves view, so it is sent nothing when it comes back', () => {
    const { clock, space, walk } = line();
    const watcher = vitalsOutbox(clock);
    const watcherId = attachPlayer(space, { x: 5, z: 10 }, 'watcher', { outbox: watcher.outbox }).entityId;
    const walker = attachPlayer(space, { x: 25, z: 10 }, 'walker', {
      character: { progression: progression('healer', { touch: 2 }), energy: energy({ healthCurrent: 50 }) },
      inventory: wearing(MOONSTONE),
    });
    space.handleTarget(walker.entityId, watcherId);
    walk(walker.entityId, 45);
    space.step(0.05);
    // Out of view, the walker mends themselves, so a target kept would be sent the change.
    engage(space, walker.entityId, walker.entityId);
    space.step(0.05);
    walk(walker.entityId, 25);
    space.step(0.05);
    expect(energyOf(space, walker.entityId).healthCurrent).toBeGreaterThan(50);
    expect(watcher.sent.map(({ entityId }) => entityId)).toEqual([walker.entityId]);
  });

  it('switches Mend off once its target leaves view, so the Healer mends them no more when they are back and targeted again', () => {
    const { space, walk } = line();
    const healerId = attachPlayer(space, { x: 5, z: 10 }, 'healer', {
      character: { progression: progression('healer', { touch: 2 }) },
      inventory: wearing(MOONSTONE),
    }).entityId;
    const patient = attachPlayer(space, { x: 6, z: 10 }, 'patient', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(space, patient.entityId, healerId);
    walk(patient.entityId, 45);
    space.step(0.05);
    walk(patient.entityId, 6);
    space.handleTarget(patient.entityId, healerId);
    space.step(0.05);
    expect(energyOf(space, patient.entityId).healthCurrent).toBe(50);
  });
});
