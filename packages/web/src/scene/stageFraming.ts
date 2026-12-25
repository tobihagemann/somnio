import type * as THREE from 'three';
import { PROP_LIGHT_DECAY } from './propLights';

/** A light a stage borrows from the pool: where it hangs, its color, how bright it burns, and how far it reaches, in meters. */
interface StageLight {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  reach: number;
}

/**
 * A room framed from close by with no player to follow, for the pre-login screens: the camera looks at
 * `focus` along the rig's yaw from `pitchDegrees` above, `halfHeight` meters from the picture's middle to its
 * edge. What stands nearer the camera than `near` is left out, as the walls on the camera's side of the room
 * are.
 */
export interface StageFraming {
  pitchDegrees: number;
  focus: { x: number; y: number; z: number };
  halfHeight: number;
  near: number;
  lights: readonly StageLight[];
}

/** Gives the stage the pool's last lights, which a room whose flames need fewer than the pool has leaves dark. */
export function lightStage(pool: readonly THREE.PointLight[], { lights }: StageFraming): void {
  for (const [index, { x, y, z, color, intensity, reach }] of lights.entries()) {
    const light = pool[pool.length - lights.length + index]!;
    light.position.set(x, y, z);
    light.color.setHex(color);
    light.distance = reach;
    light.decay = PROP_LIGHT_DECAY;
    light.intensity = intensity;
  }
}
