/**
 * The window panes that are part of a model, a house's or a tower's. The pack names the material of such
 * faces `Window`, and whatever model carries them draws them with one material: dark glass by day that
 * glows warm from inside as the lamps outdoors are lit. The glow is the pane's own and lights nothing round it.
 */
import * as THREE from 'three';
import { lampLevel } from './dayNightSun';

/** The material's name in the pack. */
const WINDOW_NAME = 'Window';
/** A pane's glow with the lamps outdoors fully lit. */
const GLOW = new THREE.Color(0xffb35c);

/** Shared by every model and never freed, as the models' water is. */
const PANE = new THREE.MeshStandardMaterial({ name: WINDOW_NAME, color: 0x34434c, roughness: 0.35, metalness: 0, side: THREE.DoubleSide });

/** Has the model's panes drawn as windows. */
export function drawWindows(model: THREE.Object3D): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (mesh.isMesh && mesh.material.name === WINDOW_NAME) mesh.material = PANE;
  });
}

/** Has every pane glow as far as the lamps outdoors are lit at a fractional hour of the day in `[0, 24)`. */
export function lightWindows(hourOfDay: number): void {
  PANE.emissive.copy(GLOW).multiplyScalar(lampLevel(hourOfDay));
}
