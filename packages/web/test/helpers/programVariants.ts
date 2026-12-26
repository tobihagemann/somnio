import type * as THREE from 'three';
import { vi } from 'vitest';
import type { PrewarmRenderer } from '@/scene/worldScene';

/** What of the scene a mesh draws in three keys into its program. */
interface Surroundings {
  fogged: boolean;
  lights: number;
}

const surroundingsIn = (scene: THREE.Scene | null | undefined): Surroundings => ({
  fogged: (scene?.fog ?? null) !== null,
  lights: scene === null || scene === undefined ? 0 : sceneLightCount(scene),
});

/**
 * The program variant a mesh draws with a material, keyed by the parts of three.js's key that differ
 * between the scene's draws: what the material is, how its shaders read, and what of the mesh's
 * geometry, skeleton, and instances they read, whether the scene it draws in has a fog and how many
 * lights, and whether it draws into a `target` rather than the canvas, whose colors and tone mapping differ.
 */
function variantOf(object: THREE.Object3D, material: THREE.Material, { fogged, lights }: Surroundings, target: THREE.WebGLRenderTarget | null): string {
  const { geometry } = object as THREE.Mesh;
  return [
    material.type,
    material.side,
    material.transparent,
    material.customProgramCacheKey(),
    (material as THREE.ShaderMaterial).vertexShader,
    (material as THREE.ShaderMaterial).fragmentShader,
    ((material as THREE.MeshBasicMaterial).map ?? null) !== null,
    material.vertexColors,
    material.vertexColors && geometry.getAttribute('color')?.itemSize === 4,
    (object as THREE.SkinnedMesh).isSkinnedMesh === true,
    (object as THREE.InstancedMesh).isInstancedMesh === true,
    ((object as THREE.InstancedMesh).instanceColor ?? null) !== null,
    geometry.hasAttribute('position'),
    geometry.hasAttribute('normal'),
    // three keys the scene's fog into every program, one whose material takes none included.
    (material as THREE.MeshBasicMaterial).fog === true,
    fogged,
    lights,
    target !== null,
  ].join('|');
}

/**
 * What `read` says of each mesh the world's camera draws under `root`, with each of its materials. A
 * mesh off layer 0, as the sun's merge casters, draws only into shadow maps.
 */
function readUnder<T>(root: THREE.Object3D, read: (object: THREE.Object3D, material: THREE.Material) => T): T[] {
  const reads: T[] = [];
  root.traverse((object) => {
    const { material } = object as THREE.Mesh;
    if (material === undefined || !object.layers.isEnabled(0)) return;
    for (const each of Array.isArray(material) ? material : [material]) reads.push(read(object, each));
  });
  return reads;
}

/** The scene `object` hangs in, or `undefined` for one in none. */
function sceneOf(object: THREE.Object3D): THREE.Scene | undefined {
  for (let at: THREE.Object3D | null = object; at !== null; at = at.parent) if ((at as THREE.Scene).isScene) return at as THREE.Scene;
  return undefined;
}

/** The program variant of each mesh drawn under `root`, or of those `include` picks, into `target` or else the canvas. */
export function programVariants(
  root: THREE.Object3D,
  include: (object: THREE.Object3D) => boolean = () => true,
  target: THREE.WebGLRenderTarget | null = null,
): Set<string> {
  const surroundings = surroundingsIn(sceneOf(root));
  return new Set(readUnder(root, (object, material) => (include(object) ? [variantOf(object, material, surroundings, target)] : [])).flat());
}

/**
 * A stand-in for the renderer in `WorldScene.prewarm`. Its `compileAsync` keeps, for each program
 * variant it was handed, the materials it was handed with that are not yet disposed. three keeps a
 * program while a material that drew with it lives, so a variant with none left would compile again.
 */
export function recordingCompiler(): {
  /** What `prewarm` is given: `compileAsync`, the render target bound as it is called, the programs compiled, and the canvas whose context may be lost. */
  renderer: PrewarmRenderer;
  compileAsync: ReturnType<typeof vi.fn<(root: THREE.Object3D, camera: THREE.Camera, scene?: THREE.Scene | null) => Promise<THREE.Object3D>>>;
  /** What is drawn under the roots, into the target bound now, in a variant never compiled. */
  uncompiled: (...roots: THREE.Object3D[]) => string[];
  /** Those of `variants` no compiled material still holds. */
  unheld: (variants: Iterable<string>) => string[];
  /** Those compiled whose first use is still to come. */
  unused: () => string[];
  /** The variants compiled that have not linked yet, which the test adds and takes out. */
  linking: Set<string>;
} {
  const holders = new Map<string, Set<THREE.Material>>();
  const used = new Set<string>();
  const linking = new Set<string>();
  let target: THREE.WebGLRenderTarget | null = null;
  const compileAsync = vi.fn((root: THREE.Object3D, _camera: THREE.Camera, scene?: THREE.Scene | null) => {
    const surroundings = surroundingsIn(scene);
    readUnder(root, (object, material) => {
      const variant = variantOf(object, material, surroundings, target);
      const held = holders.get(variant) ?? new Set<THREE.Material>();
      holders.set(variant, held);
      if (held.has(material)) return;
      held.add(material);
      material.addEventListener('dispose', () => held.delete(material));
    });
    return Promise.resolve(root);
  });
  const drawn = (roots: THREE.Object3D[]): string[] => [...new Set(roots.flatMap((root) => [...programVariants(root, undefined, target)]))];
  return {
    renderer: {
      domElement: document.createElement('canvas'),
      compileAsync,
      getRenderTarget: () => target,
      setRenderTarget: (next) => {
        target = next as THREE.WebGLRenderTarget | null;
      },
      info: {
        get programs() {
          return [...holders.keys()].map(
            (variant) => ({ isReady: () => !linking.has(variant), getUniforms: () => used.add(variant) }) as unknown as THREE.WebGLProgram,
          );
        },
      },
    },
    compileAsync,
    uncompiled: (...roots) => drawn(roots).filter((variant) => !holders.has(variant)),
    unheld: (variants) => [...variants].filter((variant) => (holders.get(variant)?.size ?? 0) === 0),
    unused: () => [...holders.keys()].filter((variant) => !used.has(variant)),
    linking,
  };
}

/** How many lights the scene holds anywhere in its graph. A light added changes every lit program, so a prewarm that adds one compiles in vain. */
export function sceneLightCount(scene: THREE.Scene): number {
  let count = 0;
  scene.traverse((object) => {
    if ((object as THREE.Light).isLight) count += 1;
  });
  return count;
}
