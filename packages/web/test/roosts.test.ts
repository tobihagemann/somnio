import { bundledModelRegistry, distance, sectorPointInSpace, sectorView, spawnArea, distanceToRect } from '@somnio/core';
import type { Point } from '@somnio/core';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { sleepersAt } from '@/scene/roosts';
import { WorldScene } from '@/scene/worldScene';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { entityStateOf } from './helpers/entityState';
import { stubModelAssets } from './helpers/modelAssets';
import { clientEntity } from './helpers/worldFixture';

const RUIN = loadSectorFixtures().find(({ name }) => name === 'OvergrownRuin')!;
const PACK = RUIN.monsterSpawns.find(({ kind, hours }) => kind === 'lantern-moth' && hours === 'night')!;
const HAUNT = spawnArea(RUIN, PACK);
const CLIPS = ['Idle', 'Walking_A', 'Running_A', 'Punch', 'Roost', 'Wake', 'Settle'].map(
  (name) => new THREE.AnimationClip(name, name === 'Settle' ? 3 : 1, []),
);
const STEP = 1 / 30;
/** World seconds an hour lasts, and how many a second. */
const HOUR = 3600;
const RATE = 24;

interface Drawn {
  id: string;
  at: Point;
  clip: string | undefined;
}

/** The ruin drawn at an hour, on clocks the test moves on. */
function ruinAt(hour: number, { reducedMotion = false } = {}) {
  let ms = 0;
  const assets = stubModelAssets({ character: () => new THREE.Mesh(new THREE.BoxGeometry(0.4, 1, 0.4)), clipsFor: () => CLIPS });
  const scene = new WorldScene(
    assets,
    bundledModelRegistry(),
    1.6,
    reducedMotion,
    () => ms,
    undefined,
    undefined,
    () => ms,
  );
  scene.setClock(hour * HOUR);
  const come = (id: string, at: Point, overrides = {}): void =>
    scene.placeEntity(clientEntity({ id, kind: 'monster', characterModelId: 'lantern-moth', gait: 'walk', position: at, ...overrides }));
  const moths = (): Drawn[] => {
    const states = (scene as unknown as { entityStates: Map<string, { characterModelId: string }> }).entityStates;
    return [...states].flatMap(([id, { characterModelId }]) => {
      if (characterModelId !== 'lantern-moth') return [];
      const state = entityStateOf(scene, id);
      const { x, z } = state.node.position;
      return [{ id, at: { x, z }, clip: state.action?.getClip().name }];
    });
  };
  const tick = (): void => {
    ms += STEP * 1000;
    scene.tick(STEP);
  };
  return {
    scene,
    come,
    moths,
    tick,
    hide: (seconds: number) => (ms += seconds * 1000),
    /** Runs it so long, and answers the most moths drawn at once, the fewest, and the furthest any body moved in a step. */
    run: (seconds: number) => {
      const seen = { most: 0, fewest: Infinity, furthest: 0 };
      let before = moths();
      for (let elapsed = 0; elapsed < seconds; elapsed += STEP) {
        tick();
        const now = moths();
        seen.most = Math.max(seen.most, now.length);
        seen.fewest = Math.min(seen.fewest, now.length);
        // A body that changes hands goes on where it was, whatever it is called now.
        for (const { at } of now) seen.furthest = Math.max(seen.furthest, Math.min(...before.map((other) => distance(other.at, at))));
        before = now;
      }
      return seen;
    },
  };
}

const spot = (dx: number, dz: number): Point => ({ x: HAUNT.x + dx, z: HAUNT.z + dz });
/** No faster than a flight's quickest, with a little for the way it bends. */
const STRIDE = 4 * STEP;

function drawnRuin(hour: number, options?: { reducedMotion?: boolean }) {
  const ruin = ruinAt(hour, options);
  ruin.scene.addSector(sectorView(RUIN));
  ruin.tick();
  return ruin;
}

describe('sleepersAt', () => {
  it('hangs one in every place by day less those abroad, and keeps the last until the pack has come', () => {
    expect([6, 12, 19.9, 20.5].map((hour) => sleepersAt(hour, 3, 0))).toEqual([3, 3, 3, 3]);
    expect([6.1, 20.5].map((hour) => sleepersAt(hour, 3, 2))).toEqual([1, 1]);
    expect([21.5, 0, 5.9].map((hour) => sleepersAt(hour, 3, 0))).toEqual([0, 0, 0]);
    expect(sleepersAt(12, 3, 4)).toBe(0);
  });
});

describe('the moths of the arcade', () => {
  it('hang by day, as many as the pack of the night, near where it stands, and nobody can pick one', () => {
    const { scene, come, moths } = drawnRuin(12);
    expect(moths().map(({ clip }) => clip)).toEqual(['Roost', 'Roost', 'Roost']);
    expect(PACK.maxAlive).toBe(moths().length);
    const arcade = sectorPointInSpace(
      RUIN,
      RUIN.placements.find(({ modelId }) => modelId === 'market-arcade')!,
    );
    for (const { at } of moths()) {
      expect(distance(at, arcade)).toBeLessThan(2);
      expect(distanceToRect(at, HAUNT)).toBeLessThan(8);
    }
    scene.placeEntity(clientEntity({ position: spot(0, 0) }));
    scene.camera.updateMatrixWorld();
    const pickedAt = ({ x, z }: Point): string | undefined => {
      const seen = new THREE.Vector3(x, 0.5, z).project(scene.camera);
      return scene.entityAt(seen.x, seen.y);
    };
    expect(moths().map(({ at }) => pickedAt(at))).toEqual([undefined, undefined, undefined]);
    // A nightmare of the server's, which only a fight keeps there by day, is picked where one hung.
    come('monster:1', moths()[0]!.at);
    expect(pickedAt(moths()[0]!.at)).toBe('monster:1');
  });

  it('are gone at night for whoever comes then, and hang nowhere on a scene without a clock', () => {
    expect(drawnRuin(23).moths()).toEqual([]);
    const still = new WorldScene(stubModelAssets(), bundledModelRegistry(), 1, false);
    still.addSector(sectorView(RUIN));
    still.tick(STEP);
    expect((still as unknown as { entityStates: Map<string, unknown> }).entityStates.size).toBe(0);
  });

  it('let go one by one as the pack comes, each body flying to where its nightmare stands, none twice and none gone', () => {
    const ruin = drawnRuin(19.99);
    ruin.run(2);
    for (const [index, at] of [spot(0.4, 0.5), spot(2, 1.4), spot(1, 2.6)].entries()) {
      ruin.come(`monster:${index}`, at);
      const first = ruin.moths();
      expect(first).toHaveLength(3);
      ruin.tick();
      expect(entityStateOf(ruin.scene, `monster:${index}`).action!.getClip().name).toBe('Wake');
      const seen = ruin.run(8);
      expect([seen.most, seen.fewest]).toEqual([3, 3]);
      expect(seen.furthest).toBeLessThan(STRIDE);
      const there = ruin.moths().find(({ id }) => id === `monster:${index}`)!;
      expect([distance(there.at, at), there.clip]).toEqual([0, 'Idle']);
    }
    expect(ruin.moths().map(({ id }) => id)).toEqual(['monster:0', 'monster:1', 'monster:2']);
  });

  it('fly home at dawn and take hold, none twice and none gone, and one that still fights comes after', () => {
    const ruin = drawnRuin(5.95);
    for (const [index, at] of [spot(0.4, 0.5), spot(2, 1.4), spot(1, 2.6)].entries()) ruin.come(`monster:${index}`, at);
    ruin.run(8);
    expect(ruin.moths()).toHaveLength(3);
    ruin.scene.crumbleEntity('monster:0');
    ruin.scene.crumbleEntity('monster:2');
    const seen = ruin.run(10);
    expect([seen.most, seen.fewest]).toEqual([3, 3]);
    expect(seen.furthest).toBeLessThan(STRIDE);
    expect(ruin.moths().filter(({ clip }) => clip === 'Roost')).toHaveLength(2);
    ruin.scene.crumbleEntity('monster:1');
    ruin.run(10);
    expect(ruin.moths().map(({ clip }) => clip)).toEqual(['Roost', 'Roost', 'Roost']);
    const arches = drawnRuin(12).moths();
    for (const { at } of ruin.moths()) expect(Math.min(...arches.map((arch) => distance(arch.at, at)))).toBeLessThan(0.01);
  });

  it('catch their nightmare up at once as it fights', () => {
    const ruin = drawnRuin(19.99);
    ruin.run(2);
    ruin.come('monster:1', spot(0.4, 0.5));
    ruin.run(0.3);
    ruin.scene.updateGait('monster:1', 'run');
    ruin.run(0.5);
    expect(distance(ruin.moths().find(({ id }) => id === 'monster:1')!.at, spot(0.4, 0.5))).toBeLessThan(0.01);
  });

  it('stand as the hour has them once a hidden tab shows again, whatever came or went meanwhile', () => {
    const evening = drawnRuin(19.5);
    evening.hide((3.5 * HOUR) / RATE);
    evening.come('monster:1', spot(0.4, 0.5));
    evening.tick();
    evening.tick();
    expect(evening.moths().map(({ id, at }) => [id, at])).toEqual([['monster:1', spot(0.4, 0.5)]]);

    evening.hide((9 * HOUR) / RATE);
    evening.scene.crumbleEntity('monster:1');
    evening.tick();
    evening.tick();
    expect(evening.moths()).toHaveLength(3);
    expect(evening.moths().every(({ id }) => id.startsWith('roost:'))).toBe(true);
  });

  it('are where they belong at once under reduced motion', () => {
    const ruin = drawnRuin(19.99, { reducedMotion: true });
    ruin.run(2);
    ruin.come('monster:1', spot(0.4, 0.5));
    ruin.tick();
    expect(ruin.moths().find(({ id }) => id === 'monster:1')!.at).toEqual(spot(0.4, 0.5));
    expect(ruin.moths()).toHaveLength(3);
  });

  it('go with the land they hang in', () => {
    const ruin = drawnRuin(12);
    ruin.scene.removeSector(RUIN.name);
    ruin.tick();
    expect(ruin.moths()).toEqual([]);
  });
});
