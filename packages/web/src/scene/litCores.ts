/**
 * The lights a nightmare's body carries: the core of a boss that dims and flares with its fight, drawn
 * by the body's own materials, and the light one sheds in a room, which takes a light of the pool.
 */
import * as THREE from 'three';
import type { MonsterKindId } from '@somnio/core';
import { markOwned } from './ownedResources';

/** The light a boss's body carries, which rises and falls with its fight: the materials it is drawn with, which are this body's own, and how brightly it burns now, 1 as they were made. */
export interface LitCore {
  materials: { material: THREE.MeshStandardMaterial; color: THREE.Color }[];
  glow: number;
}

/** What carries a boss's light, by its character model: a glowing material, and what hangs on some bones of its body. Aestas' is her gaze and the cracks in her sun, and the sun itself. */
const LIT_CORES: Readonly<Record<string, { material: string; bones: readonly string[] }>> = {
  aestas: { material: 'Aestas core body', bones: ['Sun0', 'Sun1', 'Sun2', 'Disk'] },
};
const LIT_COLOR = new THREE.Color();
/** How soon a core comes to the glow its fight asks. */
const CORE_EASE_SECONDS = 0.3;
/** When in its fall the light a soothed boss carries begins to go, and when it is out but for `left` of it. */
const CORE_GOES = { from: 1.2, to: 4.4, left: 0.05 };

/** What is left of a core's color at its dimmest, a share for each channel, the most of its blue, so it goes cold. */
const CORE_OUT = new THREE.Color(0.3, 0.28, 0.36);

/**
 * The light the model carries, drawn with clones of its materials so no other body of the kind changes.
 * Each clone keeps its original's program. What hangs on the core's bones is drawn apart from the rest
 * of the body for it, as one more mesh.
 */
export function litCore(model: THREE.Object3D, characterModelId: string): LitCore | undefined {
  const core = LIT_CORES[characterModelId];
  if (core === undefined) return undefined;
  const materials: LitCore['materials'] = [];
  const own = (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>): void => {
    mesh.material = mesh.material.clone();
    markOwned(mesh, { geometry: false, material: true });
    materials.push({ material: mesh.material, color: mesh.material.color.clone() });
  };
  const meshes: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[] = [];
  model.traverse((object) => {
    if ((object as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(object as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>);
  });
  for (const mesh of meshes) {
    if (mesh.material.name === core.material) {
      own(mesh);
      continue;
    }
    const { rest, part } = splitByBones(mesh, core.bones);
    const lit = mesh.clone();
    lit.bind(mesh.skeleton, mesh.bindMatrix);
    lit.geometry = part;
    mesh.geometry = rest;
    mesh.parent!.add(lit);
    own(lit);
  }
  return { materials, glow: 1 };
}

/** Each body's geometry split by `splitByBones`, kept for as long as the model's own, whose vertices both halves draw from. */
const SPLIT_BODIES = new WeakMap<THREE.BufferGeometry, { rest: THREE.BufferGeometry; part: THREE.BufferGeometry }>();

/** The mesh's geometry in two over the same vertices: the triangles whose first corner one of the named bones carries most of (`part`), and the others (`rest`). */
function splitByBones({ geometry, skeleton }: THREE.SkinnedMesh, names: readonly string[]): { rest: THREE.BufferGeometry; part: THREE.BufferGeometry } {
  const held = SPLIT_BODIES.get(geometry);
  if (held !== undefined) return held;
  const index = geometry.getIndex()!;
  const joints = geometry.getAttribute('skinIndex');
  const weights = geometry.getAttribute('skinWeight');
  const carried = (vertex: number): boolean => {
    let most = 0;
    for (let slot = 1; slot < 4; slot += 1) if (weights.getComponent(vertex, slot) > weights.getComponent(vertex, most)) most = slot;
    return names.includes(skeleton.bones[joints.getComponent(vertex, most)]!.name);
  };
  const sides: [number[], number[]] = [[], []];
  for (let corner = 0; corner < index.count; corner += 3) {
    const triangle = [index.getX(corner), index.getX(corner + 1), index.getX(corner + 2)];
    sides[carried(triangle[0]!) ? 1 : 0].push(...triangle);
  }
  const [rest, part] = sides.map((side) => {
    const half = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) half.setAttribute(name, attribute);
    return half.setIndex(side);
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
  SPLIT_BODIES.set(geometry, { rest, part });
  return { rest, part };
}

/** How much of its light a soothed boss still carries so many seconds into its fall. */
export function coreLeft(fallenSeconds: number): number {
  return 1 - (1 - CORE_GOES.left) * THREE.MathUtils.smoothstep(fallenSeconds, CORE_GOES.from, CORE_GOES.to);
}

/** Has the core burn closer to the glow asked of it, brighter than its own materials above 1 and colder below. */
export function easeCore(core: LitCore, asked: number, dt: number): void {
  core.glow += (asked - core.glow) * (1 - Math.exp(-dt / CORE_EASE_SECONDS));
  for (const { material, color } of core.materials) {
    material.emissiveIntensity = core.glow;
    if (core.glow > 1) material.color.copy(color).multiplyScalar(core.glow);
    else material.color.copy(color).lerp(LIT_COLOR.copy(color).multiply(CORE_OUT), 1 - core.glow);
  }
}

/** A light a nightmare's body carries in a room: at a bone, so far toward the camera that it falls on the body's front. */
export interface CarriedLight {
  bone: string;
  towardCamera: number;
  color: number;
  intensity: number;
  distance: number;
}

/** The light the Sunmane swallowed shines out of his mane, on his face, which the cave would leave dark, and on the ground round him. */
export const CARRIED_LIGHTS: Partial<Record<MonsterKindId, CarriedLight>> = {
  sunmane: { bone: 'Head', towardCamera: 0.8, color: 0xffa552, intensity: 2.6, distance: 5 },
};
