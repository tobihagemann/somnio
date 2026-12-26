/**
 * The light a hearth, a lamp, a candle, or a torch gives, in a room at any hour and outdoors at night: a
 * warm pool round each flame and a halo on it. The pool is a fixed set of point lights, so the number of
 * lights in the scene, and with it every shader program, stays the same whatever is drawn.
 */
import { clamp, distance, hash2 } from '@somnio/core';
import type { FlameKind, Point } from '@somnio/core';

/**
 * How many pool lights there are. A room with more flames than this has flames standing close together
 * share one (`shareLights`), and outdoors those nearest the camera's focus take one each (`nearestFlames`).
 */
export const PROP_LIGHT_POOL_SIZE = 8;

export const PROP_LIGHT_COLOR = 0xffa24f;
/** How far a flame's pool reaches, in meters, and how it falls off over that reach. */
export const PROP_LIGHT_DISTANCE = 4.2;
export const PROP_LIGHT_DECAY = 1.4;

/** Each kind of flame's pool intensity, in three.js units, and the size of its halo, in meters. */
export const PROP_LIGHT_PRESETS: Record<FlameKind, { intensity: number; halo: number }> = {
  candle: { intensity: 1.3, halo: 0.35 },
  hearth: { intensity: 3.2, halo: 0.75 },
  lamp: { intensity: 1.6, halo: 0.4 },
  torch: { intensity: 2.4, halo: 0.55 },
};

/**
 * What a flame outdoors is lit by in place of a room's: its light's color, how many times as bright and as
 * far as in a room it shines, how many times as wide its halo is, and how far toward the camera, in
 * meters, the halo hangs. That is far enough that a lantern's glass lies behind the halo and glows, and
 * short of the near slopes of its roof, which stay dark. At 0.3 m all but the roof's nearest corner would glow too.
 */
export const OUTDOOR_FLAME = { color: 0xffc88c, intensity: 4.6, reach: 1.8, halo: 3.4, lift: 0.22 };

/**
 * How far from the camera's focus, in meters, a flame outdoors has a pool light at the furthest, and over
 * how many meters its light comes up. The first is past the corner of the widest view and a flame's reach.
 */
const NEAREST_FLAMES = { reach: 32, fade: 3 };

/**
 * Light falling from the ceiling over a prop, as through an opening over the Queen's dais. It hangs
 * where the prop's `light` says, shows no flame and no halo, holds steady, and is a paler white than
 * the flames. It reaches only a little further than it hangs high, so it pools on the floor under
 * it, brightest at the middle, and leaves the walls to the flames.
 */
export const SKYLIGHT = { color: 0xfff0d2, intensity: 9, distance: 4.6, decay: PROP_LIGHT_DECAY };

/**
 * How many of the pool's lights are left for a room's flames to share (`shareLights`) once each of its
 * skylights and daylights has taken one of its own. The flames always keep one, so skylights and daylights
 * past the pool's size less one go unlit.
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
  /** How far it burns now, 0 for a lamp a dreamer could light. Left out, it burns as ever, 1. */
  burns?: number;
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

/** The phase of a flame outdoors, from where it stands, so it stays the same as other flames come and go. */
export function flamePhaseAt({ x, z }: Point): number {
  return 2 * Math.PI * hash2(Math.round(x * 100), Math.round(z * 100), 0);
}

/** Flames nearer than 0.5 m weigh as though they stood that far apart, so two at one point do not outweigh the rest. */
const MIN_SQUARED_DISTANCE = 0.25;

/**
 * How much of its light the pool gives each flame outdoors, from 0 to 1, in the flames' order. Each comes up
 * over the last meters before the edge of what the pool lights. That edge is where the first flame past the
 * pool's size stands, or `NEAREST_FLAMES.reach` where that is nearer. So no more flames are lit than the
 * pool has lights, and none jumps on or off as the focus moves. Where more flames than the pool has lights
 * stand about equally far off, all of them are dim, so `prop-lights.test.ts` holds the committed lands to
 * spacing theirs further apart.
 */
export function nearestFlames(flames: readonly Point[], focus: Point): number[] {
  const distances = flames.map((flame) => distance(flame, focus));
  const edge = Math.min(distances.toSorted((a, b) => a - b)[PROP_LIGHT_POOL_SIZE] ?? Infinity, NEAREST_FLAMES.reach);
  return distances.map((away) => clamp((edge - away) / NEAREST_FLAMES.fade, 0, 1));
}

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
 * Where flames sharing a pool light stand together: their center, each weighed by its intensity, or by
 * `weight`. It is taken from the first flame, so a light of one flame stands exactly where that flame burns.
 */
function sharedCenter(flames: readonly Flame[], weight = ({ intensity }: Flame): number => intensity): { x: number; y: number; z: number } {
  const [first] = flames;
  const total = flames.reduce((sum, flame) => sum + weight(flame), 0);
  const weighed = (axis: 'x' | 'y' | 'z') => first![axis] + flames.reduce((sum, flame) => sum + weight(flame) * (flame[axis] - first![axis]), 0) / total;
  return { x: weighed('x'), y: weighed('y'), z: weighed('z') };
}

/**
 * Where a pool light shared by `flames` stands and how far it reaches. It stands over their center
 * (`sharedCenter`) by as far as the flame furthest from it stands, and reaches that much further than
 * a flame's reach, so it lights about as far round them as they do. Standing at the center, the
 * sum of their intensities would pool under it many times brighter than the flames do round them,
 * and raised that far it spreads over the floor they light: fitted to the floors of the Hive Combs
 * and the Queen's Cell, the light it casts strays from what each flame alone would cast by about
 * 0.4 of it, where at the center it strays by 0.86. A light of one flame stands where it burns. A
 * flame counts for as much as it burns, so the light moves over evenly as one of its lamps is lit.
 */
export function sharedLight(flames: readonly Flame[]): { x: number; y: number; z: number; reach: number } {
  const burning = flames.filter(({ burns = 1 }) => burns > 0);
  if (burning.length === 0) return { ...sharedCenter(flames), reach: PROP_LIGHT_DISTANCE };
  const center = sharedCenter(burning, ({ intensity, burns = 1 }) => intensity * burns);
  let furthest = 0;
  for (const flame of burning) furthest = Math.max(furthest, squaredDistance(flame, center) * Math.min(flame.burns ?? 1, 1) ** 2);
  const spread = Math.sqrt(furthest);
  return { x: center.x, y: center.y + spread, z: center.z, reach: PROP_LIGHT_DISTANCE + spread };
}

function squaredDistance(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
