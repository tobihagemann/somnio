/**
 * The hour's light in a room as its windows and hatches let it in, unlike a skylight, which shines alike
 * at every hour. The day's strength goes with the lamps outdoors: it is whole while none is lit.
 */
import * as THREE from 'three';
import type { Daylight } from '@somnio/core';
import { lampLevel } from './dayNightSun';

/** How a daylight falls off over its reach. */
const DECAY = 1.3;
/** The color every daylight has turned to by night. */
const MOONLIGHT = new THREE.Color(0x8fa6e0);
/** The share of its glow, its color, and its opacity a surface showing the daylight itself keeps at night. */
const SURFACE_AT_NIGHT = { glow: 0.6, color: 0.25, opacity: 0.7 };
/** How the material of such a surface is named in its model. */
const SURFACE_NAME = /Daylight$/;

/** How much of the day's light there is at a fractional hour of the day, from 0 at night to 1. */
export function dayShare(hourOfDay: number): number {
  return 1 - lampLevel(hourOfDay);
}

/** Whether what is seen of the daylight itself, such as the dust in its beam, is drawn: while more than half of the day's light is there. */
export function showsByDay(day: number): boolean {
  return day > 0.5;
}

/** Has a pool light shine as the daylight does with `day` of the day's light there. Where it hangs is the caller's. */
export function shineAsDaylight(light: THREE.PointLight, { color, intensity, distance, night }: Daylight, day: number): void {
  light.color.set(color).lerp(MOONLIGHT, 1 - day);
  light.intensity = intensity * THREE.MathUtils.lerp(night, 1, day);
  light.distance = distance;
  light.decay = DECAY;
}

/** The surfaces of the models in rooms that show the daylight itself, a hatch's square on the floor or a gap between planks, which dim and cool with it. */
export class DaylitSurfaces {
  /** Each surface's material, with how it looks by day. */
  private readonly byDay = new Map<THREE.MeshStandardMaterial, { glow: number; emissive: THREE.Color; color: THREE.Color; opacity: number }>();

  /** Takes in the daylit surfaces of a model that stands in a room. Its materials are the cache's, one to all of the model's placements. */
  add(model: THREE.Object3D): void {
    model.traverse((node) => {
      const { material } = node as THREE.Mesh;
      for (const each of [material ?? []].flat()) {
        if (!SURFACE_NAME.test(each.name) || !(each instanceof THREE.MeshStandardMaterial) || this.byDay.has(each)) continue;
        this.byDay.set(each, { glow: each.emissiveIntensity, emissive: each.emissive.clone(), color: each.color.clone(), opacity: each.opacity });
      }
    });
  }

  light(day: number): void {
    const { lerp } = THREE.MathUtils;
    for (const [material, { glow, emissive, color, opacity }] of this.byDay) {
      material.emissive.copy(emissive).lerp(MOONLIGHT, 1 - day);
      material.emissiveIntensity = glow * lerp(SURFACE_AT_NIGHT.glow, 1, day);
      material.color.copy(color).multiplyScalar(lerp(SURFACE_AT_NIGHT.color, 1, day));
      material.opacity = opacity * lerp(SURFACE_AT_NIGHT.opacity, 1, day);
    }
  }
}
