import { describe, expect, it } from 'vitest';
import { bundledModelRegistry, objectModel, placementElevation, underSky } from '@somnio/core';
import type { FlameKind, LightKind, Sector } from '@somnio/core';
import {
  PROP_LIGHT_DISTANCE,
  PROP_LIGHT_POOL_SIZE,
  PROP_LIGHT_PRESETS,
  SKYLIGHT,
  flameFlicker,
  flameLights,
  flamePhases,
  flickerCorrelation,
  shareLights,
  sharedLight,
} from '@/scene/propLights';
import type { Flame } from '@/scene/propLights';
import { committedSectors } from '@/splash/sectors';

/** A flame at a point on the floor, burning as a candle does. */
function candle(x: number, z: number): Flame {
  return { x, y: 1, z, intensity: PROP_LIGHT_PRESETS.candle.intensity };
}

describe('the committed rooms', () => {
  const registry = bundledModelRegistry();
  const rooms = committedSectors()
    .filter((sector) => !underSky(sector))
    .map((room) => [room.name, room] as const);

  /** Each light that falls in, a skylight's or a daylight's, or else each flame, a lamp's a dreamer may light among them, where its placement turns it, as the scene hangs it. */
  const lightsOf = (room: Sector, skylight: boolean): { x: number; y: number; z: number; kind: LightKind }[] =>
    room.placements.flatMap((placement) => {
      const rule = objectModel(registry, placement.modelId);
      const lit = room.things.find((thing) => thing.placement === placement.id)?.doneModelId;
      const light = rule?.light ?? (lit === undefined ? undefined : objectModel(registry, lit)?.light);
      if (light === undefined || (light.kind === 'skylight' || light.kind === 'daylight') !== skylight) return [];
      const yaw = (placement.yaw * Math.PI) / 180;
      return [
        {
          x: placement.x + light.x * Math.cos(yaw) + light.z * Math.sin(yaw),
          y: placementElevation(placement, rule) + light.y,
          z: placement.z - light.x * Math.sin(yaw) + light.z * Math.cos(yaw),
          kind: light.kind,
        },
      ];
    });

  const flamesOf = (room: Sector): Flame[] =>
    lightsOf(room, false).map(({ kind, ...at }) => ({ ...at, intensity: PROP_LIGHT_PRESETS[kind as FlameKind].intensity }));

  it.each(rooms)('lights %s, every flame within 2 m of the light it shares', (_name, room) => {
    const flames = flamesOf(room);
    expect(flames.length + lightsOf(room, true).length).toBeGreaterThan(0);
    const shared = shareLights(flames, flameLights(lightsOf(room, true).length));
    expect(shared.length + lightsOf(room, true).length).toBeLessThanOrEqual(PROP_LIGHT_POOL_SIZE);
    expect(shared.flat().sort((a, b) => a - b)).toEqual([...flames.keys()]);
    for (const group of shared) {
      const members = group.map((index) => flames[index]!);
      expect(sharedLight(members).reach - PROP_LIGHT_DISTANCE).toBeLessThanOrEqual(2);
    }
  });

  /** The dreamer screens light their stage in the Library with three of the pool's lights (`dreamerStage.ts`). */
  it("leaves three of the pool's lights dark in the Library", () => {
    const library = rooms.find(([name]) => name === 'EdariaLibrary')![1];
    expect(lightsOf(library, true).length + flamesOf(library).length).toBeLessThanOrEqual(PROP_LIGHT_POOL_SIZE - 3);
  });

  /**
   * The Queen stands on her dais in the middle of the cell, out of every flame's reach, so light from
   * the ceiling pools on it: hanging over the dais, reaching its floor and every edge of its top, and
   * no wall.
   */
  it("lights the Queen's dais from the ceiling", () => {
    const cell = rooms.find(([name]) => name === 'QueensCell')![1];
    const dais = cell.placements.find((placement) => placement.modelId === 'queen-dais')!;
    const [skylight, ...others] = lightsOf(cell, true);
    expect(others).toEqual([]);
    expect(Math.hypot(skylight!.x - dais.x, skylight!.z - dais.z)).toBeLessThan(1e-9);
    const top = objectModel(registry, 'queen-dais')!.walkSurfaces;
    for (const surface of top) {
      for (const [x, z] of [
        [surface.x, surface.z],
        [surface.x + surface.width, surface.z + surface.depth],
      ]) {
        expect(Math.hypot(x!, z!, skylight!.y - surface.height)).toBeLessThan(SKYLIGHT.distance);
      }
    }
    const nearestWall = Math.min(dais.x, cell.size.width - dais.x, dais.z, cell.size.depth - dais.z);
    expect(Math.hypot(nearestWall, skylight!.y)).toBeGreaterThan(SKYLIGHT.distance);
  });

  /** Flames 3 m apart light much of the same floor, so flickering in step they would read as one flame. */
  it.each(rooms)('keeps every two flames of %s within 3 m of each other out of step', (_name, room) => {
    const flames = flamesOf(room);
    const phases = flamePhases(flames);
    for (let first = 0; first < flames.length; first += 1) {
      for (let second = first + 1; second < flames.length; second += 1) {
        const [a, b] = [flames[first]!, flames[second]!];
        if (Math.hypot(a.x - b.x, a.z - b.z) > 3) continue;
        expect(flickerCorrelation(phases[first]! - phases[second]!), `flames ${first} and ${second}`).toBeLessThan(0.6);
      }
    }
  });
});

describe('sharing the pool', () => {
  it('gives each flame a light of its own while the pool has enough', () => {
    const flames = Array.from({ length: PROP_LIGHT_POOL_SIZE }, (_, index) => candle(index, 0));
    expect(shareLights(flames)).toEqual(flames.map((_, index) => [index]));
  });

  it('has the two flames standing nearest share a light once the pool runs short', () => {
    const flames = [...Array.from({ length: PROP_LIGHT_POOL_SIZE }, (_, index) => candle(index * 3, 0)), candle(9.5, 0)];
    expect(shareLights(flames)).toEqual([[0], [1], [2], [3, 8], [4], [5], [6], [7]]);
  });

  it('raises a shared light over its flames weighed center by as far as the furthest of them, and reaches that much further', () => {
    const flames = [candle(0, 0), { x: 4, y: 1, z: 0, intensity: 3 * PROP_LIGHT_PRESETS.candle.intensity }];
    expect(sharedLight(flames)).toEqual({ x: 3, y: 4, z: 0, reach: PROP_LIGHT_DISTANCE + 3 });
  });

  it('moves over evenly from one flame to the middle as the other it shares with is lit', () => {
    const lit = (burns: number) => sharedLight([candle(0, 0), { ...candle(4, 0), burns }]);
    expect(lit(0)).toEqual(sharedLight([candle(0, 0)]));
    expect(lit(1)).toEqual(sharedLight([candle(0, 0), candle(4, 0)]));
    const steps = Array.from({ length: 101 }, (_, step) => lit(step / 100));
    for (const [index, { x, y, reach }] of steps.slice(1).entries()) {
      const before = steps[index]!;
      expect(Math.hypot(x - before.x, y - before.y, reach - before.reach)).toBeLessThan(0.1);
    }
  });

  it('stands a light of one flame where it burns', () => {
    const flame = { x: 0.7, y: 0.6, z: 9.3, intensity: PROP_LIGHT_PRESETS.candle.intensity };
    expect(sharedLight([flame])).toEqual({ x: 0.7, y: 0.6, z: 9.3, reach: PROP_LIGHT_DISTANCE });
  });
});

describe('the flicker', () => {
  /** How closely two flames rise and fall together over one whole period of the flicker, from 1 in step to -1 opposed. */
  function sampledCorrelation(first: number, second: number): number {
    const samples = Array.from({ length: 2000 }, (_, index) => (2 * Math.PI * index) / 2000);
    const swing = (phase: number) => samples.map((seconds) => flameFlicker(seconds, phase) - 1);
    const [a, b] = [swing(first), swing(second)];
    const dot = (x: number[], y: number[]) => x.reduce((sum, value, index) => sum + value * y[index]!, 0);
    return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
  }

  it.each([0, 0.4, 1, 2, Math.PI])('says how far two flames %f apart in phase flicker together', (gap) => {
    expect(flickerCorrelation(gap)).toBeCloseTo(sampledCorrelation(0, gap), 6);
  });
});
