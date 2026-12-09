import * as THREE from 'three';
import { PROP_LIGHT_POOL_SIZE } from '@/scene/propLights';

/** The scene's lights, by type, which never change in number or kind: a change would compile every program again. */
export const FIXED_LIGHTS = [
  'DirectionalLight',
  'DirectionalLight',
  'HemisphereLight',
  ...Array<string>(PROP_LIGHT_POOL_SIZE).fill('PointLight'),
  'SpotLight',
].sort();

/**
 * Where a directional light shines from as the renderer draws it: its position less its target's,
 * read from their world matrices as they stand, so a matrix left stale shows.
 */
export function drawnDirection(light: THREE.DirectionalLight): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(light.matrixWorld).sub(new THREE.Vector3().setFromMatrixPosition(light.target.matrixWorld)).normalize();
}

/** Where a directional light casts its shadows from, as the renderer's shadow pass stands its shadow camera. */
export function castDirection(light: THREE.DirectionalLight): THREE.Vector3 {
  light.shadow.updateMatrices(light);
  return light.shadow.camera.position.clone().sub(light.target.position).normalize();
}
