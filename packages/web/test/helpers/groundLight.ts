import * as THREE from 'three';

/**
 * The light open ground takes under full night, as luminance: the moon (intensity 0.9, `0xa9bcff`,
 * from `(-0.2, 1, 0.3)` normalized) and the sky's fill (0.8, `0x5a70b0`), worked out by hand so a
 * wrong floor cannot pass by grading itself.
 */
export const NIGHT_GROUND_LIGHT = 0.5722251411168491;

/** Linear Rec. 709 luminance, written out rather than read from the code under test. */
export function luminance(color: { r: number; g: number; b: number }): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

/**
 * Where a directional light shines from as the renderer draws it: its position less its target's,
 * read from their world matrices as they stand, so a matrix left stale shows.
 */
export function drawnDirection(light: THREE.DirectionalLight): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(light.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(light.target.matrixWorld)).normalize();
}
