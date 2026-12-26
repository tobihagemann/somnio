/**
 * The soft round shade under each body, which no contact map holds, since a body moves and a map is
 * drawn only as what stands on its ground changes. All of them are one instanced mesh on the scene,
 * outside every model holder, so together they cost one draw, and no portrait, shadow map, or press
 * sees them. Its one material is compiled in the scene's prewarm.
 */
import * as THREE from 'three';
import type { Point } from '@somnio/core';
import { whiteTexture } from './lightMaterials';
import { slopeTurn } from './placement';

/** The name the shades' mesh carries. */
export const BODY_SHADES_NAME = 'somnio-body-shades';

/** How many bodies in view stand on a shade at once. */
export const BODY_SHADE_POOL_SIZE = 128;

const SHADE_COLOR = 0x0a0c1c;
/** How dark a shade is at its middle, and at `BEND` of the way out, from where it runs out to nothing at its edge. */
const DARKNESS = { middle: 0.62, bend: 0.34 };
const BEND = 0.45;
/** Over the ground it lies on, and under every ring and mark. */
const SHADE_LIFT = 0.03;
/** How high over the ground a body hangs with half its shade left. */
const HALF_SHADE_METERS = 0.8;

/** A body's shade: its middle on the ground, how far it reaches along its heading and across it, how high over the ground the body hangs, and how much of the body is there to see. */
export interface BodyShade {
  x: number;
  y: number;
  z: number;
  /** The way it reaches `along`, in radians from the space's south. */
  heading: number;
  along: number;
  across: number;
  height: number;
  shown: number;
  /** The way the ground it lies on slopes, level by default. */
  slope?: Point;
}

export class BodyShades {
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  /** White at each shade's strength, by which its instance is drawn. */
  private readonly strengths = new THREE.InstancedBufferAttribute(new Float32Array(BODY_SHADE_POOL_SIZE * 4).fill(1), 4);
  private readonly matrix = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Quaternion();
  private readonly reach = new THREE.Vector3();

  constructor() {
    const material = new THREE.MeshBasicMaterial({
      map: whiteTexture(64, 64, (u, v) => {
        const out = Math.hypot(u - 0.5, v - 0.5) * 2;
        const { lerp } = THREE.MathUtils;
        return out < BEND ? lerp(DARKNESS.middle, DARKNESS.bend, out / BEND) : lerp(DARKNESS.bend, 0, Math.min(1, (out - BEND) / (1 - BEND)));
      }),
      color: SHADE_COLOR,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    geometry.setAttribute('color', this.strengths.setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.InstancedMesh(geometry, material, BODY_SHADE_POOL_SIZE);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.name = BODY_SHADES_NAME;
    this.mesh.count = 0;
    this.mesh.visible = false;
    // The bodies move every frame, so no bounds hold it.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.root.add(this.mesh);
  }

  /** Draws these shades and no others, as many as the pool holds. */
  lay(shades: readonly BodyShade[]): void {
    this.mesh.count = Math.min(shades.length, BODY_SHADE_POOL_SIZE);
    this.mesh.visible = this.mesh.count > 0;
    for (let index = 0; index < this.mesh.count; index += 1) {
      const { x, y, z, heading, along, across, height, shown, slope } = shades[index]!;
      this.at.set(x, y + SHADE_LIFT, z);
      this.turn.setFromAxisAngle(UP, heading);
      if (slope !== undefined) this.turn.premultiply(slopeTurn(slope, this.tilt));
      this.mesh.setMatrixAt(index, this.matrix.compose(this.at, this.turn, this.reach.set(across, 1, along)));
      this.strengths.setW(index, (shown * HALF_SHADE_METERS) / (HALF_SHADE_METERS + Math.max(0, height)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strengths.needsUpdate = true;
  }

  /** Compiles the shades' program, so the first body compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    await renderer.compileAsync(this.root, camera, scene);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
