import { clamp } from '@somnio/core';

/**
 * The orthographic camera rig — pure placement math for the
 * fixed 3/4 orthographic camera, kept free of Three.js so it stays unit-testable.
 */

export const ORTHO_RIG = {
  pitchDegrees: 45,
  yawDegrees: 35,
  /** Pure translation under an orthographic projection; only has to clear the near plane. */
  cameraDistance: 50,
  defaultScale: 7,
  maxScale: 24,
  nearClip: 0.05,
  farClip: 500,
} as const;

export const PLAYER_ZOOM = { minFactor: 0.78, maxFactor: 1.4, scrollGain: 0.015 } as const;

/** Derived so the rig bound and the zoom clamp agree by construction. */
export const MIN_SCALE = ORTHO_RIG.defaultScale / PLAYER_ZOOM.maxFactor;

export function clampedScale(scale: number): number {
  return clamp(scale, MIN_SCALE, ORTHO_RIG.maxScale);
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Orthographic frustum bounds for a viewport.
 *
 * **`scale` is the vertical HALF-height**, not the full extent: the render spans `2 x scale`
 * meters vertically. The orthographic `scale` is the vertical world half-extent; treating it as
 * full height makes every unprojection overshoot the drawn geometry by exactly 2x from the view
 * center, and the editor's picking math depends on it.
 *
 * Consequently this is **not** Three.js's usual `frustumSize / 2` idiom. Applying that idiom to a
 * value that is already a half-height halves it again, and the whole world renders at 2x
 * magnification — which looks plausible until it is compared with the reference framing.
 */
export function frustumBounds(scale: number, aspect: number): { left: number; right: number; top: number; bottom: number } {
  return { left: -scale * aspect, right: scale * aspect, top: scale, bottom: -scale };
}

export function applyFrustum(
  camera: { left: number; right: number; top: number; bottom: number; updateProjectionMatrix(): void },
  scale: number,
  aspect: number,
): void {
  Object.assign(camera, frustumBounds(scale, aspect));
  camera.updateProjectionMatrix();
}

/**
 * Rotates a screen-space movement vector (x right, y down) into floor axes (x east, z south), so
 * "up" on the yawed camera walks away from the viewer instead of drifting along world north. Pure
 * rotation, so a unit input stays unit length.
 */
export function worldMovement(screenDX: number, screenDY: number): { dx: number; dz: number } {
  const yaw = (ORTHO_RIG.yawDegrees * Math.PI) / 180;
  return {
    dx: screenDX * Math.cos(yaw) + screenDY * Math.sin(yaw),
    dz: -screenDX * Math.sin(yaw) + screenDY * Math.cos(yaw),
  };
}

/**
 * The unit direction `elevation` radians above the ground at `bearing` radians round the up axis,
 * measured as a body's yaw is, from +z toward +x.
 */
export function directionAt(bearing: number, elevation: number): Vec3 {
  return {
    x: Math.cos(elevation) * Math.sin(bearing),
    y: Math.sin(elevation),
    z: Math.cos(elevation) * Math.cos(bearing),
  };
}

/** Unit direction from the focus point toward the camera, from the fixed yaw and the pitch, the rig's own unless given. */
export function offsetDirection(pitchDegrees: number = ORTHO_RIG.pitchDegrees): Vec3 {
  return directionAt((ORTHO_RIG.yawDegrees * Math.PI) / 180, (pitchDegrees * Math.PI) / 180);
}

export function cameraPosition(focus: Vec3, pitchDegrees?: number): Vec3 {
  const direction = offsetDirection(pitchDegrees);
  return {
    x: focus.x + direction.x * ORTHO_RIG.cameraDistance,
    y: focus.y + direction.y * ORTHO_RIG.cameraDistance,
    z: focus.z + direction.z * ORTHO_RIG.cameraDistance,
  };
}

/**
 * DOM wheel deltas into the units `PLAYER_ZOOM.scrollGain` is tuned for.
 *
 * `PLAYER_ZOOM.scrollGain` is sized for a few delta units per mouse-wheel notch. Chrome and
 * Safari on macOS report ~100 px for the same notch, and
 * `exp(100 * 0.015)` is 4.5x: more than twice the entire 0.78-1.4 range, so one notch would pin the
 * camera at a stop with no steps in between. Both the sign and the scale therefore have to be converted,
 * not just the sign.
 *
 * Deliberately proportional rather than quantized to whole notches: a trackpad reports a stream of
 * small pixel deltas, and dividing by the same constant keeps it continuous instead of stair-stepping.
 */
export const WHEEL_NOTCH = {
  /** DOM_DELTA_PIXEL: one notch in Chrome/Safari on macOS. */
  pixels: 100,
  /** DOM_DELTA_LINE, which Firefox reports. */
  lines: 3,
  /** DOM_DELTA_PAGE. */
  pages: 1,
  /**
   * What one notch is worth to `applyScrollZoom`. Sized so a notch moves the factor ~5.9%, about
   * 10 notches across the range.
   */
  zoomDelta: 3.85,
} as const;

export function wheelDeltaToZoomDelta(deltaY: number, deltaMode: number): number {
  const perNotch = deltaMode === 1 ? WHEEL_NOTCH.lines : deltaMode === 2 ? WHEEL_NOTCH.pages : WHEEL_NOTCH.pixels;
  return (deltaY / perNotch) * WHEEL_NOTCH.zoomDelta;
}

/**
 * Session-only scroll zoom. Multiplicative steps keep the feel uniform across the range — one wheel
 * tick moves the same *fraction* at either clamp end.
 */
export function applyScrollZoom(factor: number, deltaY: number, range: { minFactor: number; maxFactor: number } = PLAYER_ZOOM): number {
  return clamp(factor * Math.exp(deltaY * PLAYER_ZOOM.scrollGain), range.minFactor, range.maxFactor);
}

/** The camera scale for a zoom factor: larger factor means more magnified, so smaller scale. */
export function scaleForZoomFactor(zoomFactor: number): number {
  return clampedScale(ORTHO_RIG.defaultScale / zoomFactor);
}
