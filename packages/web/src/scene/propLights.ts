/**
 * The light a room's hearth, lamps, candles, and torches give: a warm pool round each flame and a halo on
 * it. The pool is a fixed set of point lights, so the number of lights in the scene, and with it
 * every shader program, stays the same whatever room is drawn.
 */
import type { LightKind } from '@somnio/core';

/** How many pool lights a room has. A room with more flames than this has flames standing close together share one (`shareLights`). */
export const PROP_LIGHT_POOL_SIZE = 8;

export const PROP_LIGHT_COLOR = 0xffa24f;
/** How far a flame's pool reaches, in meters, and how it falls off over that reach. */
export const PROP_LIGHT_DISTANCE = 4.2;
export const PROP_LIGHT_DECAY = 1.4;

/** The kinds of flame a prop carries: every light kind but the skylight. */
export type FlameKind = Exclude<LightKind, 'skylight'>;

/** Each kind of flame's pool intensity, in three.js units, and the size of its halo, in meters. */
export const PROP_LIGHT_PRESETS: Record<FlameKind, { intensity: number; halo: number }> = {
  candle: { intensity: 1.3, halo: 0.35 },
  hearth: { intensity: 3.2, halo: 0.75 },
  lamp: { intensity: 1.6, halo: 0.4 },
  torch: { intensity: 2.4, halo: 0.55 },
};

/**
 * Light falling from the ceiling over a prop, as through an opening over the Queen's dais. It hangs
 * where the prop's `light` says, shows no flame and no halo, holds steady, and is a paler white than
 * the flames. It reaches only a little further than it hangs high, so it pools on the floor under
 * it, brightest at the middle, and leaves the walls to the flames.
 */
export const SKYLIGHT = { color: 0xfff0d2, intensity: 9, distance: 4.6, decay: PROP_LIGHT_DECAY };

/**
 * How many of the pool's lights a room's flames share (`shareLights`) once each of its skylights has
 * taken one of its own, first. The flames always keep one, so a room's skylights past the pool's
 * size less one go unlit.
 */
export function flameLights(skylights: number, lights: number = PROP_LIGHT_POOL_SIZE): number {
  return lights - Math.min(skylights, lights - 1);
}

/** A flame's two waves: a slow swell and a quick ripple, the ripple turned twice as far by a flame's phase. */
const SWELL = { amplitude: 0.06, rate: 11 };
const RIPPLE = { amplitude: 0.04, rate: 27 };

/** A flame's brightness factor at a moment, within 10% of 1, its swell and ripple shifted by `phase`. */
export function flameFlicker(seconds: number, phase: number): number {
  return 1 + SWELL.amplitude * Math.sin(seconds * SWELL.rate + phase) + RIPPLE.amplitude * Math.sin(seconds * RIPPLE.rate + 2 * phase);
}

/** How closely two flames `gap` apart in phase rise and fall together over the flicker's period, from 1 in step to below 0 against it. */
export function flickerCorrelation(gap: number): number {
  const swell = SWELL.amplitude ** 2;
  const ripple = RIPPLE.amplitude ** 2;
  return (swell * Math.cos(gap) + ripple * Math.cos(2 * gap)) / (swell + ripple);
}

/** Where a flame burns, in meters in the space, and how bright its kind burns (`PROP_LIGHT_PRESETS`). */
export interface Flame {
  x: number;
  y: number;
  z: number;
  intensity: number;
}

/**
 * The phase of each of a room's flames, spread evenly round the circle, one step to a flame. Each
 * flame in turn takes the step left that keeps it most out of step with those before it, each of
 * them weighed by the inverse square of how far apart the two burn. So flames burning side by side
 * flicker against each other, and only flames far apart may come near in step.
 */
export function flamePhases(flames: readonly Flame[]): number[] {
  const steps = flames.map((_, index) => (2 * Math.PI * index) / flames.length);
  const free = new Set(steps.keys());
  const phases: number[] = [];
  for (const flame of flames) {
    let best = -1;
    let bestInStep = Infinity;
    for (const step of free) {
      const inStep = phases.reduce(
        (sum, phase, other) => sum + flickerCorrelation(steps[step]! - phase) / Math.max(squaredDistance(flame, flames[other]!), MIN_SQUARED_DISTANCE),
        0,
      );
      if (inStep < bestInStep) {
        best = step;
        bestInStep = inStep;
      }
    }
    free.delete(best);
    phases.push(steps[best]!);
  }
  return phases;
}

/** Flames nearer than 0.5 m weigh as though they stood that far apart, so two at one point do not outweigh the rest. */
const MIN_SQUARED_DISTANCE = 0.25;

/**
 * Which flames share each of the `lights` pool lights, as lists of indices into `flames`. While the
 * room holds no more flames than lights, each has its own. Past that, the two groups whose centers
 * (`sharedCenter`) stand nearest together merge, the earliest pair on a tie, until no more groups
 * are left than lights. The result follows from the flames and their order alone, so every client
 * and the editor share a room's lights alike.
 */
export function shareLights(flames: readonly Flame[], lights: number = PROP_LIGHT_POOL_SIZE): number[][] {
  const groups = flames.map((_, index) => [index]);
  while (groups.length > lights) {
    const centers = groups.map((group) => sharedCenter(group.map((index) => flames[index]!)));
    let nearest = { first: 0, second: 1, distance: Infinity };
    for (let first = 0; first < groups.length; first += 1) {
      for (let second = first + 1; second < groups.length; second += 1) {
        const distance = squaredDistance(centers[first]!, centers[second]!);
        if (distance < nearest.distance) nearest = { first, second, distance };
      }
    }
    groups[nearest.first]!.push(...groups[nearest.second]!);
    groups.splice(nearest.second, 1);
  }
  return groups;
}

/**
 * Where flames sharing a pool light stand together: their center, each weighed by its intensity. It is
 * taken from the first flame, so a light of one flame stands exactly where that flame burns.
 */
function sharedCenter(flames: readonly Flame[]): { x: number; y: number; z: number } {
  const [first] = flames;
  const total = flames.reduce((sum, flame) => sum + flame.intensity, 0);
  const weighed = (axis: 'x' | 'y' | 'z') => first![axis] + flames.reduce((sum, flame) => sum + flame.intensity * (flame[axis] - first![axis]), 0) / total;
  return { x: weighed('x'), y: weighed('y'), z: weighed('z') };
}

/**
 * Where a pool light shared by `flames` stands and how far it reaches. It stands over their center
 * (`sharedCenter`) by as far as the flame furthest from it stands, and reaches that much further than
 * a flame's reach, so it lights about as far round them as they do. Standing at the center, the
 * sum of their intensities would pool under it many times brighter than the flames do round them,
 * and raised that far it spreads over the floor they light: fitted to the floors of the Hive Combs
 * and the Queen's Cell, the light it casts strays from what each flame alone would cast by about
 * 0.4 of it, where at the center it strays by 0.86. A light of one flame stands where it burns.
 */
export function sharedLight(flames: readonly Flame[]): { x: number; y: number; z: number; reach: number } {
  const center = sharedCenter(flames);
  let furthest = 0;
  for (const flame of flames) furthest = Math.max(furthest, squaredDistance(flame, center));
  const spread = Math.sqrt(furthest);
  return { x: center.x, y: center.y + spread, z: center.z, reach: PROP_LIGHT_DISTANCE + spread };
}

function squaredDistance(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
