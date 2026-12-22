/**
 * How loud and where a sound is heard: whole within a few meters of the player's dreamer, fading
 * smoothly to nothing at the edge of hearing, and panned by how far it lies to the side of the
 * screen.
 */
import { clamp } from '@somnio/core';
import type { Point } from '@somnio/core';

const HEARING_FULL_METERS = 4;
export const HEARING_SILENT_METERS = 20;
const PAN_SPAN_METERS = 12;
const PAN_LIMIT = 0.7;

/** Where the player hears from: their dreamer's position, the camera's screen-right along the ground as a unit vector, and their dreamer's entity id. */
export interface Listener {
  position: Point;
  right: Point;
  self: string | undefined;
}

/** The level a sound `distance` meters off is heard at, from 1 down to 0. */
export function falloff(distance: number): number {
  const share = clamp((distance - HEARING_FULL_METERS) / (HEARING_SILENT_METERS - HEARING_FULL_METERS), 0, 1);
  return 1 - share * share * (3 - 2 * share);
}

/** The level and the stereo pan of a sound at `at`, as `listener` hears it. */
export function hearing(listener: Listener, at: Point): { gain: number; pan: number } {
  const dx = at.x - listener.position.x;
  const dz = at.z - listener.position.z;
  const side = (dx * listener.right.x + dz * listener.right.z) / PAN_SPAN_METERS;
  return { gain: falloff(Math.hypot(dx, dz)), pan: clamp(side, -PAN_LIMIT, PAN_LIMIT) };
}

/** How a sound at a body, or at none, is heard at full level from straight ahead. */
export const CENTERED = { gain: 1, pan: 0 };

/** The level and the stereo pan of a sound at the entity's body, which stands at `at`: the player's own is heard centered at full level. */
export function hearingOf(listener: Listener, entityId: string, at: Point): { gain: number; pan: number } {
  return entityId === listener.self ? CENTERED : hearing(listener, at);
}
