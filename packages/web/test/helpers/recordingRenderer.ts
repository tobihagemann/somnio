import type * as THREE from 'three';

/** One render the scene asked for: through which camera, into which target, and what each shadow light it collected drew where. */
interface RecordedRender {
  camera: THREE.Camera;
  target: THREE.WebGLRenderTarget | null;
  /**
   * Each shadow pass three would run for the camera: every visible shadow-casting light on its layers
   * whose shadow is due, with the layers its shadow camera draws, the map it draws them into, and where
   * the pass stands its shadow camera.
   */
  shadows: { layers: number; map: THREE.RenderTarget | null; from: THREE.Vector3 }[];
}

export type RecordingRenderer = THREE.WebGLRenderer & { renders: RecordedRender[] };

/** A renderer that records each render the sun's snapshots ask for, and holds a render target of its own to give back. */
export function recordingRenderer(): RecordingRenderer {
  let target: THREE.WebGLRenderTarget | null = null;
  const renders: RecordedRender[] = [];
  return {
    renders,
    domElement: document.createElement('canvas'),
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    render: (scene: THREE.Object3D, camera: THREE.Camera) => {
      const shadows: RecordedRender['shadows'] = [];
      scene.traverseVisible((object) => {
        const light = object as THREE.DirectionalLight;
        if (!(light.isLight && light.castShadow && light.layers.test(camera.layers))) return;
        const shadow = light.shadow;
        if (!shadow.autoUpdate && !shadow.needsUpdate) return;
        shadow.needsUpdate = false;
        // A shadow camera on no layer but 0 draws with the viewing camera's layers.
        const layers = (shadow.camera.layers.mask & ~1) !== 0 ? shadow.camera.layers.mask : camera.layers.mask;
        shadow.updateMatrices(light);
        shadows.push({ layers, map: shadow.map, from: shadow.camera.position.clone() });
      });
      renders.push({ camera, target, shadows });
    },
  } as unknown as RecordingRenderer;
}
