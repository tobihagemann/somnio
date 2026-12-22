/**
 * Fades a subtree out without writing to what it finds, since a model's clones share their
 * prototype's materials. While the fade runs, each mesh under the root draws with a clone of each
 * material it drew with, one clone per material however many meshes share it. The clones share their
 * originals' maps, which the prototype owns, so a fade disposes only its clones, and the scene's
 * disposal, which frees only what a mesh is marked as owning, leaves them alone.
 *
 * A clone keys another program than its original, so the scene's prewarm compiles each model a fade
 * can draw (`compileFadeOut`).
 */
import * as THREE from 'three';

/** How far out a fade is when its subtree stops casting a shadow. */
const SHADOW_GONE_AT = 0.5;

/**
 * How a subtree draws while it fades. `blended` is for one on its way out of the world: transparent,
 * and casting no shadow from halfway out, since three draws a shadow whole whatever the opacity.
 * `covered` is for one that stays: its opacity is the share of each pixel's samples it covers, so it
 * draws among the opaque things, needs no sorting, and shows none of its own far side through its
 * near one. It keeps its shadow. A canvas without multisampling draws it solid.
 */
export type FadeDrawing = 'blended' | 'covered';

export interface FadeOut {
  /** Draws the subtree `k` of the way out: 0 as it was, 1 clear. */
  to(k: number): void;
  /** Disposes the clones, first putting back what each mesh drew with when `restore`, for a subtree drawn on after. */
  end(restore: boolean): void;
}

type RenderHook = (...draw: Parameters<THREE.Object3D['onBeforeRender']>) => void;

/** What a mesh runs before and after three draws it, as values to keep and give back. */
interface RenderHooks {
  onBeforeRender: RenderHook;
  onAfterRender: RenderHook;
}

/** Starts a fade over `root`, drawing it as it was until told how far out it is. */
export function fadeOut(root: THREE.Object3D, drawing: FadeDrawing = 'blended'): FadeOut {
  const meshes: ({ mesh: THREE.Mesh } & Pick<THREE.Mesh, 'material' | 'castShadow'> & RenderHooks)[] = [];
  const clones = new Map<THREE.Material, { clone: THREE.Material; opacity: number }>();
  const cloneOf = (material: THREE.Material): THREE.Material => {
    let faded = clones.get(material);
    if (faded === undefined) {
      const clone = material.clone();
      if (drawing === 'blended') clone.transparent = true;
      faded = { clone, opacity: material.opacity };
      clones.set(material, faded);
    }
    return faded.clone;
  };
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh !== true) return;
    const { material, castShadow } = mesh;
    const { onBeforeRender, onAfterRender } = mesh as RenderHooks;
    meshes.push({ mesh, material, castShadow, onBeforeRender, onAfterRender });
    mesh.material = Array.isArray(material) ? material.map(cloneOf) : cloneOf(material);
    if (drawing === 'covered') coverWhileDrawn(mesh);
  });
  return {
    to: (k) => {
      for (const { clone, opacity } of clones.values()) clone.opacity = opacity * (1 - k);
      if (drawing === 'blended') for (const { mesh, castShadow } of meshes) mesh.castShadow = castShadow && k < SHADOW_GONE_AT;
    },
    end: (restore) => {
      if (restore) {
        for (const { mesh, ...drewWith } of meshes) Object.assign(mesh, drewWith);
      }
      for (const { clone } of clones.values()) clone.dispose();
    },
  };
}

/** Has `material`'s opacity cover samples. One already transparent goes on blending, as covering too would thin it twice. */
function cover(material: THREE.Material): void {
  material.alphaToCoverage = !material.transparent;
}

/**
 * Covers samples with each of the mesh's materials only between its two render hooks, within which three
 * both picks the program and draws. Left on, three's shadow pass would draw the mesh through a depth
 * material of each clone's own, compiled in play and freed with the clone.
 */
function coverWhileDrawn(mesh: RenderHooks): void {
  const { onBeforeRender, onAfterRender } = mesh;
  mesh.onBeforeRender = (...draw) => {
    onBeforeRender.apply(mesh, draw);
    cover(draw[4]);
  };
  mesh.onAfterRender = (...draw) => {
    draw[4].alphaToCoverage = false;
    onAfterRender.apply(mesh, draw);
  };
}

/**
 * Compiles the programs fades of `models` draw with, in `scene`'s light, so a first fade compiles
 * nothing mid-fight. Each model is faded on its own meshes, since three picks a skinned program from
 * the mesh. Those fades are never ended: a disposed clone would release the program it compiled. A
 * compile runs no mesh's render hooks, so a covered fade's clones cover samples from the start here.
 */
export async function compileFadeOut(
  renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>,
  models: readonly THREE.Object3D[],
  camera: THREE.Camera,
  scene: THREE.Scene,
  drawing: FadeDrawing = 'blended',
): Promise<void> {
  const group = new THREE.Group();
  for (const model of models) {
    fadeOut(model, drawing);
    group.add(model);
  }
  if (drawing === 'covered') {
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh === true) for (const material of [mesh.material].flat()) cover(material);
    });
  }
  await renderer.compileAsync(group, camera, scene);
}
