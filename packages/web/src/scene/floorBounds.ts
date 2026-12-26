/** Keeping what is drawn flat on the ground to a room's floor, so nothing of a mark by its wall shows on the emptiness behind it. */
import * as THREE from 'three';

/** The floor outdoors, which ends nowhere, by its north-west and its south-east corner. */
export const EVERYWHERE = new THREE.Vector4(-1e6, -1e6, 1e6, 1e6);

/** For a fragment shader: `keepToFloor` discards what lies past `uFloor`, by where it lies in the space. */
export const KEEP_TO_FLOOR_GLSL =
  'uniform vec4 uFloor; void keepToFloor(vec2 at) { if (any(lessThan(at, uFloor.xy)) || any(greaterThan(at, uFloor.zw))) discard; }';

/** Has the mark keep to `floor`, whose corners it reads as they change. */
export function keptToFloor(mesh: THREE.Mesh, floor: THREE.IUniform<THREE.Vector4>): THREE.Mesh {
  (mesh.material as THREE.ShaderMaterial).uniforms['uFloor'] = floor;
  return mesh;
}
