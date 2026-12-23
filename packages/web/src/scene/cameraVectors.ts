import * as THREE from 'three';
import { offsetDirection } from './cameraRig';

/** The way from what the camera looks at toward the camera, which the locked rig never turns. */
export const TOWARD_CAMERA: Readonly<THREE.Vector3> = (() => {
  const { x, y, z } = offsetDirection();
  return new THREE.Vector3(x, y, z);
})();

/** The way across the view, along the ground. */
export const ACROSS_VIEW: Readonly<THREE.Vector3> = new THREE.Vector3(TOWARD_CAMERA.z, 0, -TOWARD_CAMERA.x).normalize();

/** The way up the view. */
export const UP_VIEW: Readonly<THREE.Vector3> = new THREE.Vector3().crossVectors(TOWARD_CAMERA, ACROSS_VIEW);
