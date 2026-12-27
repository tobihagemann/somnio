import { describe, expect, it } from 'vitest';
import type { Character, Inventory, Point } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { NearbyVitalsMessage } from '@somnio/protocol';
import {
  BESIDE_GHOST,
  CUDGEL,
  FULL_VIGIL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  STRIKER,
  WAND,
  arena,
  attackGhost,
  energy,
  engage,
  payloads,
  progression,
  walkTo,
  wearing,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace, makeMonsterSpawn, makeSectorLine, makeWorld } from './support/sectorFactory.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';

/** A dreamer whole unless `character` says otherwise, on an outbox that records what they are sent. */
function join(space: SpaceActor, at: Point, name: string, { character, inventory }: { character?: Partial<Character>; inventory?: Inventory } = {}) {
  const { outbox, sent } = recordingOutbox();
  const { entityId } = attachPlayer(space, at, name, {
    character: { energy: FULL_VIGIL, ...character },
    ...(inventory === undefined ? {} : { inventory }),
    outbox,
  });
  return { entityId, sent };
}

/** The frame's dreamers for the health share of each, by entity id. */
function listed(...shares: [entityId: string, health: number][]): NearbyVitalsMessage {
  return { dreamers: shares.map(([entityId, health]) => ({ entityId, health })).sort((a, b) => (a.entityId < b.entityId ? -1 : 1)) };
}

/** A land 60 m wide with no nightmare in it. */
function wideLand() {
  return arena({ size: { width: 60, depth: 20 } }, { ghost: false });
}

describe('the health of the dreamers near a player', () => {
  it('is sent exact, on a change, no sooner than a quarter second after the last', () => {
    const { clock, space, steps } = wideLand();
    const watcher = join(space, { x: 12, z: 5 }, 'watcher');
    const healer = join(space, { x: 5, z: 5 }, 'healer', { character: { progression: progression('healer', { touch: 2 }) }, inventory: wearing(MOONSTONE) });
    const hurt = join(space, { x: 5, z: 5.7 }, 'hurt', { character: { energy: energy({ healthCurrent: 50 }) } });
    const start = clock.ms;
    const sentAt: number[] = [];
    // Read before each step, so a new frame went out at the step 50 ms ago.
    const run = (count: number) =>
      steps(count, () => {
        while (sentAt.length < payloads(watcher.sent, 'nearbyVitals').length) sentAt.push(clock.ms - 50 - start);
      });
    run(1);
    engage(space, hurt.entityId, healer.entityId);
    run(9);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([
      listed([healer.entityId, 1], [hurt.entityId, 0.49]),
      listed([healer.entityId, 1], [hurt.entityId, 0.58]),
    ]);
    expect(sentAt).toEqual([50, 300]);
  });

  it('is sent for those within 25 m alone, and an empty list once the last one goes', () => {
    const world = wideLand();
    const { space, steps } = world;
    const watcher = join(space, { x: 5, z: 10 }, 'watcher');
    const stayer = join(space, { x: 10, z: 5 }, 'stayer');
    const walker = join(space, { x: 30, z: 10 }, 'walker');
    steps(1);
    walkTo(world, walker.entityId, { x: 30.5, z: 10 });
    steps(1);
    walkTo(world, walker.entityId, { x: 29, z: 10 });
    steps(1);
    space.handOver(walker.entityId, true);
    steps(5);
    space.handOver(stayer.entityId, false);
    steps(20);
    const both = listed([stayer.entityId, 1], [walker.entityId, 1]);
    const one = listed([stayer.entityId, 1]);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([both, one, both, one, { dreamers: [] }]);
  });

  it('is sent no more while no share changes, however the dreamers move among each other, and never to one alone', () => {
    const world = wideLand();
    const { space, steps } = world;
    const watcher = join(space, { x: 5, z: 10 }, 'watcher');
    steps(5);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([]);
    const near = join(space, { x: 8, z: 10 }, 'near');
    const far = join(space, { x: 12, z: 5 }, 'far');
    steps(1);
    walkTo(world, near.entityId, { x: 14, z: 10 });
    steps(5);
    walkTo(world, far.entityId, { x: 7, z: 5 });
    steps(5);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([listed([near.entityId, 1], [far.entityId, 1])]);
  });

  it('leaves out a dreamer within 25 m whose land the player does not see', () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const watcher = join(space, { x: 19, z: 10 }, 'watcher');
    join(space, { x: 41, z: 10 }, 'unseen');
    space.step(0.05);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([]);
  });

  it('is sent for the nearest where more stand near than a frame carries', () => {
    const { space, steps } = wideLand();
    const watcher = join(space, { x: 1, z: 10 }, 'watcher');
    const { maxNearbyVitals } = SOMNIO_PROTOCOL_CONSTANTS;
    // The farthest join first.
    const others = Array.from({ length: maxNearbyVitals + 2 }, (_, index) => join(space, { x: 24 - index * 0.1, z: 10 }, `other ${index}`).entityId);
    steps(20);
    expect(payloads(watcher.sent, 'nearbyVitals')).toEqual([listed(...others.slice(2).map((id): [string, number] => [id, 1]))]);
  });
});

describe('the nightmares after a player', () => {
  it('are sent as a chase begins, as it turns to another, and as it ends', () => {
    const { space, steps } = arena();
    const alice = join(space, BESIDE_GHOST, 'alice', { inventory: wearing(CUDGEL) });
    const bystander = join(space, { x: 18, z: 18 }, 'bystander');
    attackGhost(space, alice.entityId);
    steps(5);
    expect(payloads(alice.sent, 'hunters')).toEqual([{ monsterIds: [GHOST] }]);
    const bob = join(space, { x: 10, z: 9.3 }, 'bob', { character: STRIKER, inventory: wearing(CUDGEL) });
    attackGhost(space, bob.entityId);
    steps(1);
    expect(payloads(alice.sent, 'hunters').at(-1)).toEqual({ monsterIds: [] });
    expect(payloads(bob.sent, 'hunters')).toEqual([{ monsterIds: [GHOST] }]);
    // Bob drives it off, and it lies there.
    steps(45);
    expect(payloads(alice.sent, 'hunters')).toHaveLength(2);
    expect(payloads(bob.sent, 'hunters')).toEqual([{ monsterIds: [GHOST] }, { monsterIds: [] }]);
    expect(payloads(bystander.sent, 'hunters')).toEqual([]);
  });

  it("leave out one that turned to the player's Shade", () => {
    // A stony Skeleton Warrior, which outlasts the Shade.
    const { clock, space, steps } = arena({ monsterSpawns: [{ ...makeMonsterSpawn(GHOST_AT), kind: 'skeleton-warrior', eliteChance: 1 }] }, { elite: 'stony' });
    const bars = { 'mystic-summoner': ['call-shade', 'weaken', undefined, undefined, undefined] } as const;
    const owner = join(space, { x: 10, z: 16 }, 'owner', {
      character: { progression: progression('mystic', { weaken: 1, 'defiant-shade': 1 }, { level: 10, spec: 'mystic-summoner', bars }) },
      inventory: wearing(WAND),
    });
    space.handleUseAbility('call-shade', owner.entityId);
    clock.ms += 1000;
    space.handleTarget(GHOST, owner.entityId);
    space.handleUseAbility('weaken', owner.entityId);
    steps(100);
    expect(payloads(owner.sent, 'threat').at(-1)?.targetId).toBe(`summon:${owner.entityId}`);
    expect(payloads(owner.sent, 'hunters')).toEqual([{ monsterIds: [GHOST] }, { monsterIds: [] }]);
  });
});
