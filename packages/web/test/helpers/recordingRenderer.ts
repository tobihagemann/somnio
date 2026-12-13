import * as THREE from 'three';

/** One render the scene asked for: through which camera, into which target, what it drew, and what each shadow light it collected drew where. */
interface RecordedRender {
  camera: THREE.Camera;
  target: THREE.WebGLRenderTarget | null;
  /** Each mesh three would draw for the camera: visible, on its layers, and meeting its frustum unless never culled. */
  drawn: THREE.Object3D[];
  /**
   * Each shadow pass three would run for the camera: every visible shadow-casting light on its layers
   * whose shadow is due, with the layers its shadow camera draws, the map it draws them into, where
   * the pass stands its shadow camera, and the casters it draws, culled as `drawn` is by its frustum.
   */
  shadows: { layers: number; map: THREE.RenderTarget | null; from: THREE.Vector3; casters: THREE.Object3D[] }[];
}

export type RecordingRenderer = THREE.WebGLRenderer & { renders: RecordedRender[] };

/** A scene's hook round a render as three calls it, which its types give only as an object's. */
type SceneHook = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void;

/** The meshes under `scene` on `layers` that a pass whose frustum is `frustum` draws, as three culls them; `casting` keeps only shadow casters. */
function culled(scene: THREE.Object3D, layers: number, frustum: THREE.Frustum, casting: boolean): THREE.Object3D[] {
  const kept: THREE.Object3D[] = [];
  scene.traverseVisible((object) => {
    if (!(object as THREE.Mesh).isMesh || (object.layers.mask & layers) === 0 || (casting && !object.castShadow)) return;
    if (!object.frustumCulled || frustum.intersectsObject(object)) kept.push(object);
  });
  return kept;
}

/**
 * A renderer that records each render asked of it, as three would run it: the matrices brought up to
 * date, the scene's `onBeforeRender` and `onAfterRender` round it, and what its camera and its shadow
 * passes would draw. It holds a render target of its own to give back.
 */
export function recordingRenderer(): RecordingRenderer {
  let target: THREE.WebGLRenderTarget | null = null;
  const renders: RecordedRender[] = [];
  const renderer = {
    renders,
    domElement: document.createElement('canvas'),
    getRenderTarget: () => target,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    render: (scene: THREE.Object3D, camera: THREE.Camera) => {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      if ((scene as THREE.Scene).isScene) (scene.onBeforeRender as SceneHook)(renderer, scene as THREE.Scene, camera);
      const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const drawn = culled(scene, camera.layers.mask, view, false);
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
        shadows.push({ layers, map: shadow.map, from: shadow.camera.position.clone(), casters: culled(scene, layers, shadow.getFrustum(), true) });
      });
      renders.push({ camera, target, drawn, shadows });
      if ((scene as THREE.Scene).isScene) (scene.onAfterRender as SceneHook)(renderer, scene as THREE.Scene, camera);
    },
  } as unknown as RecordingRenderer;
  return renderer;
}
