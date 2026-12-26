import * as THREE from 'three';
import type { ObjectModelRule, Point, Size } from '@somnio/core';

/**
 * Placement math kept apart from the scene so its rules, the placeholder's footprint and the eased
 * height, are testable without a renderer.
 */

/**
 * Uniform scale of every character model, and so a character's height in meters: the asset
 * pipeline stages each one 1 m tall.
 *
 * A constant, never measured from the loaded model. Skinned-mesh bounds include animation
 * envelopes and merge accessory meshes unpredictably, so measuring at runtime mis-sizes
 * characters model by model.
 */
export const CHARACTER_SCALE = 0.74;

/** How tall a placeholder box stands in for a model that is not drawn. */
export const PLACEHOLDER_HEIGHT = 0.64;

/** The ground a placement's placeholder covers: the registry footprint, or a small box for a model the registry does not know. */
export function placeholderFootprint(rule: ObjectModelRule | undefined): Size {
  return rule?.footprint ?? { width: PLACEHOLDER_HEIGHT, depth: PLACEHOLDER_HEIGHT };
}

/** How quickly a rendered height closes on the ground under it. */
const HEIGHT_EASE_SECONDS = 0.08;

/** A rendered height this close to the ground is on it. */
const HEIGHT_SNAP = 0.001;

/**
 * One frame of a rendered height over ground that went from `before` to `ground`. On a slope the body stays
 * on the ground, since a height that eased after it would sink the feet on the way up and have them walk on
 * air on the way down. A step eases (`easedHeight`), and what is left of one still does once on a slope.
 */
export function followedHeight(current: number, before: number, ground: number, sloped: boolean, deltaTimeSeconds: number): number {
  return easedHeight(sloped ? current + ground - before : current, ground, deltaTimeSeconds);
}

const UP = new THREE.Vector3(0, 1, 0);
/** Lays a plane that faces +Z flat on the floor, facing up. */
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

/** Turns what lies level on the floor to lie on ground that slopes so (`groundSlopeAt`). */
export function slopeTurn(slope: Point, target = new THREE.Quaternion()): THREE.Quaternion {
  return slope.x === 0 && slope.z === 0 ? target.identity() : target.setFromUnitVectors(UP, new THREE.Vector3(-slope.x, 1, -slope.z).normalize());
}

/** Lays a ring, a plane that faces +Z, on ground that slopes so, turned by so many radians in its own plane. */
export function layRing(ring: THREE.Object3D, slope: Point, turn = 0): void {
  slopeTurn(slope, ring.quaternion).multiply(FLAT);
  if (turn !== 0) ring.rotateZ(turn);
}

/**
 * One frame of a rendered height easing toward the ground height, which steps a tread at a time.
 */
export function easedHeight(current: number, ground: number, deltaTimeSeconds: number): number {
  const eased = current + (ground - current) * (1 - Math.exp(-deltaTimeSeconds / HEIGHT_EASE_SECONDS));
  return Math.abs(ground - eased) < HEIGHT_SNAP ? ground : eased;
}
