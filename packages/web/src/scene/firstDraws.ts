import * as THREE from 'three';

/** Small enough that what is drawn covers no pixel. */
const VANISHING = 1e-6;

/** What draws the world: its context says how far the GPU process is, and its properties which program a material draws with. */
export type FirstDrawRenderer = Pick<THREE.WebGLRenderer, 'getContext' | 'properties'>;

/** One mesh still to be drawn, and what it hangs in. */
interface FirstDraw {
  root: THREE.Object3D;
  mesh: THREE.Object3D;
  /** The layers it draws on. Until its turn it is on none, which unlike `visible` leaves what hangs on it to be drawn. */
  layers: number;
  /** Whether it is drawn ahead of those not needed soon. */
  soon: boolean;
}

/**
 * Draws what brought a new program once while nothing of the world is seen, shrunk to nothing.
 *
 * A linked program is only half of what a draw needs. The browser builds a pipeline from it at the first
 * draw in each blend and target, and the frames of every page stand still meanwhile. On a first visit that
 * takes about 90 ms for a lit program and 150 ms for a ground's, and next to nothing once the system's cache
 * holds it. Drawn here, in the world's own scene, light, and target, it happens behind what covers the
 * world. One mesh is drawn for each pipeline. The next ones wait until the GPU has drawn the last, and are
 * twice as many each time it did so at once, so a first visit builds one pipeline at a time and any later
 * one goes through them all in a few frames.
 */
export class FirstDraws {
  /** Hangs in the scene, holding what the next render draws for the first time. */
  readonly root = new THREE.Group();
  private readonly waiting: FirstDraw[] = [];
  private readonly dispose: (root: THREE.Object3D) => void;
  private drawn: FirstDraw[] = [];
  /** Each pipeline drawn so far, by the program and the states of a material it depends on. */
  private built = new Set<string>();
  /** How many the next batch draws. */
  private batch = 1;
  /** A fence after each frame rendered unseen that the GPU has not come to yet, the oldest first. */
  private fences: WebGLSync[] = [];

  constructor(dispose: (root: THREE.Object3D) => void) {
    this.dispose = dispose;
    this.root.scale.setScalar(VANISHING);
  }

  /** Whether anything still waits for its first draw. */
  get due(): boolean {
    return this.waiting.length > 0;
  }

  /** Whether the GPU has done every frame but the last one. */
  get caughtUp(): boolean {
    return this.fences.length <= 1;
  }

  /** Takes `root`, which nothing else draws, until every pipeline under it has been drawn once, ahead of the rest where it is `soon` needed. */
  add(root: THREE.Object3D, soon = false): void {
    const meshes = new Map<unknown, THREE.Object3D>();
    root.traverse((object) => {
      const { material } = object as THREE.Mesh;
      object.frustumCulled = false;
      if (material !== undefined && !meshes.has(material)) meshes.set(material, object);
    });
    const draws = [...meshes.values()].map((mesh) => ({ root, mesh, layers: mesh.layers.mask, soon }));
    root.traverse((object) => object.layers.disableAll());
    const behind = soon ? this.waiting.findIndex((draw) => !draw.soon) : -1;
    this.waiting.splice(behind === -1 ? this.waiting.length : behind, 0, ...draws);
  }

  /** Before each render: lets go of what the last one drew, and has this one draw the next where it `draws`. `unseen` says whether to follow how far the GPU is. */
  step(renderer: FirstDrawRenderer, unseen: boolean, draws: boolean): void {
    if (!unseen && this.fences.length === 0 && this.drawn.length === 0) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    while (this.fences.length > 0 && gl.getSyncParameter(this.fences[0]!, gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(this.fences.shift()!);
    const drewLast = this.drawn.length > 0;
    const behind = this.fences.length > 0;
    this.letGo();
    const fence = unseen ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (fence !== null) this.fences.push(fence);
    if (behind) this.batch = 1;
    // What the last frame drew counts as drawn once the GPU has come to its fence, which was only set now.
    if (!draws || behind || drewLast || !this.due) return;
    while (this.due && this.drawn.length < this.batch) {
      const next = this.waiting.shift()!;
      if (this.isBuilt(renderer, next.mesh)) this.disposeIfDone(next.root);
      else this.drawn.push(next);
    }
    this.batch *= 2;
    for (const { root, mesh, layers } of this.drawn) {
      mesh.layers.mask = layers;
      this.root.add(root);
    }
  }

  /** Starts over with how far the GPU is and what it has built, both lost with a context. */
  restart(): void {
    this.fences = [];
    this.built.clear();
  }

  /** Whether an earlier draw had the pipeline built that draws `mesh`, and counts it as built from now on. */
  private isBuilt({ properties }: FirstDrawRenderer, mesh: THREE.Object3D): boolean {
    const material = (mesh as THREE.Mesh).material as THREE.Material;
    const { currentProgram } = properties.get(material) as { currentProgram?: THREE.WebGLProgram };
    const pipeline = [currentProgram?.id, material.transparent, material.blending, material.colorWrite].join();
    if (currentProgram !== undefined && this.built.has(pipeline)) return true;
    this.built.add(pipeline);
    return false;
  }

  private letGo(): void {
    const { drawn } = this;
    this.drawn = [];
    for (const { root, mesh } of drawn) {
      mesh.layers.disableAll();
      this.root.remove(root);
    }
    for (const root of new Set(drawn.map((draw) => draw.root))) this.disposeIfDone(root);
  }

  private disposeIfDone(root: THREE.Object3D): void {
    if (![...this.waiting, ...this.drawn].some((draw) => draw.root === root)) this.dispose(root);
  }
}
