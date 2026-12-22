/**
 * What stands between the camera and the player's own body or their target fades until they show
 * through it, and comes back once it no longer hides them. A placement fades whole, however little of
 * it is in the way, and draws covered (`fadeOut`), so its shadow stays. A lamp's halo stays too, since
 * the lamp goes on lighting the ground round it.
 */
import * as THREE from 'three';
import { TOWARD_CAMERA } from './cameraVectors';
import { fadeOut } from './fadeOut';
import type { FadeOut } from './fadeOut';
import { entry } from './weakEntry';

/**
 * How long until each ray is cast again, in seconds of the scene's clock. Each is cast in the first frame
 * after it is due, so within 0.1 s at 45 frames a second. The rays take turns, since under trees of 5,000
 * triangles each, casting all of them at once would show in a frame's script.
 */
const LOOK_SECONDS = 0.075;
/** How long a placement takes to fade, and to come back. */
const FADE_SECONDS = 0.18;
/** How much of a faded placement is left to see. */
const FADED_OPACITY = 0.3;
/** How far toward the camera something can stand and still hide a body, further than the tallest placement reaches along the view. */
const REACH_METERS = 30;

/** A placement as it stands: the ball round its meshes, and those meshes. What else hangs on it, a lamp's halo, hides nothing. */
interface Occluder {
  sphere: THREE.Sphere;
  meshes: THREE.Mesh[];
}

export class FadeOccluders {
  private readonly fades = new Map<THREE.Object3D, { fade: FadeOut; amount: number }>();
  private readonly occluders = new WeakMap<THREE.Object3D, Occluder>();
  /** What each ray met as it was last cast. */
  private readonly met: ReadonlySet<THREE.Object3D>[];
  /** The ray cast next. */
  private next = 0;
  /** How many rays are due, in part for the next. Starts with every one, so the first step looks for all. */
  private due: number;
  private readonly raycaster = new THREE.Raycaster(new THREE.Vector3(), TOWARD_CAMERA.clone().negate(), 0, REACH_METERS);

  /** `rays` is the most points looked for at once, a ray each. */
  constructor(rays: number) {
    this.met = new Array<ReadonlySet<THREE.Object3D>>(rays).fill(new Set());
    this.due = rays;
  }

  /**
   * Casts the rays now due for which of `placements` hide any of `points`, each point in the same place
   * every time, and takes every fade a step on. Both are asked for once, and only where a ray is cast.
   */
  step(dt: number, points: () => readonly THREE.Vector3[], placements: () => readonly THREE.Object3D[]): void {
    const rays = this.met.length;
    this.due += (dt * rays) / LOOK_SECONDS;
    const casts = Math.min(Math.floor(this.due), rays);
    this.due %= 1;
    if (casts > 0) {
      const [looked, standing] = [points(), placements()];
      for (let cast = 0; cast < casts; cast += 1) {
        const point = looked[this.next];
        const met = point === undefined ? new Set<THREE.Object3D>() : this.hiding(point, standing);
        for (const node of met) if (!this.fades.has(node)) this.fades.set(node, { fade: fadeOut(node, 'covered'), amount: 0 });
        this.met[this.next] = met;
        this.next = (this.next + 1) % rays;
      }
    }
    for (const [node, faded] of this.fades) {
      const hides = this.met.some((met) => met.has(node));
      faded.amount = THREE.MathUtils.clamp(faded.amount + (hides ? dt : -dt) / FADE_SECONDS, 0, 1);
      if (faded.amount === 0) {
        faded.fade.end(true);
        this.fades.delete(node);
      } else {
        faded.fade.to((1 - FADED_OPACITY) * faded.amount);
      }
    }
  }

  /** Forgets a placement about to go or to take another model, drawn as it was again at once. */
  forget(node: THREE.Object3D): void {
    this.fades.get(node)?.fade.end(true);
    this.fades.delete(node);
    this.occluders.delete(node);
  }

  /** Draws everything as it was again, and casts every ray at the next step. */
  clear(): void {
    for (const { fade } of this.fades.values()) fade.end(true);
    this.fades.clear();
    this.met.fill(new Set());
    this.due = this.met.length;
  }

  /** Those of `placements` a ray meets on its way to `point`. It runs from the camera's side, so it meets the faces the camera sees and passes a one-sided face from behind, as that draws. */
  private hiding(point: THREE.Vector3, placements: readonly THREE.Object3D[]): Set<THREE.Object3D> {
    const { ray } = this.raycaster;
    ray.origin.copy(point).addScaledVector(TOWARD_CAMERA, REACH_METERS);
    return new Set(
      placements.filter((node) => {
        const { sphere, meshes } = this.occluderAt(node);
        return ray.intersectsSphere(sphere) && this.raycaster.intersectObjects(meshes, false).length > 0;
      }),
    );
  }

  /** The placement as an occluder, measured the first time it is asked for, since one never moves once built. */
  private occluderAt(node: THREE.Object3D): Occluder {
    return entry(this.occluders, node, () => {
      // It may be asked for before the world's first render of the placement.
      node.updateWorldMatrix(true, true);
      const meshes: THREE.Mesh[] = [];
      const bounds = new THREE.Box3();
      node.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh !== true) return;
        meshes.push(mesh);
        if (mesh.geometry.boundingBox === null) mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
      });
      return { sphere: bounds.getBoundingSphere(new THREE.Sphere()), meshes };
    });
  }
}
