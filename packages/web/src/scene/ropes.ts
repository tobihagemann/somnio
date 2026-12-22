/**
 * The ropes dreamers drag the fallen by: a tube from the holder's main hand to the held body's left
 * wrist, drawn straight between them and sagging by the slack between its chord and its length. A
 * rope thrown as its hold begins flies out from the hand to the wrist, paying out as it goes.
 *
 * The ropes come from a pool of fixed size, and a hold past it draws none. Each rope's vertices are
 * written again every frame, so a rope costs no new geometry as its ends move. They hang on a root
 * of their own on the scene, never in a model holder, so no portrait shows them. They draw with one
 * material, compiled in the scene's prewarm, cast on the moving casters' shadow layer, and add no
 * light.
 */
import * as THREE from 'three';
import { ROPE_METERS } from '@somnio/core';
import { THROW_ARC } from './lootMarkers';
import { MOVING_SHADOW_LAYER } from './sunSnapshots';

/** The name every rope mesh carries. */
export const ROPE_NAME = 'somnio-rope';

/** How many holds in view draw a rope at once. */
export const ROPE_POOL_SIZE = 4;

/** How long a rope is drawn from hand to wrist, in meters: the rule's length between the two bodies' centers, less what the hand and the wrist take of it. */
export const ROPE_DRAWN_METERS = ROPE_METERS - 0.1;

/** A rope's warm brown. */
export const ROPE_COLOR = 0x8a6a42;

/** The bones a rope runs between, as `GLTFLoader` names them, the dots of `handslot.r` and `wrist.l` stripped. */
const ROPE_BONES = { holder: 'handslotr', held: 'wristl' } as const;

const ROPE_RADIUS = 0.016;
const ROPE_SEGMENTS = 28;
const ROPE_SIDES = 6;

/** How far over the held body's feet a sagging rope's middle stays, so it never sinks into the ground it lies on. */
const ROPE_FLOOR_GAP = 0.015;

/** Where a rope's end is drawn on a body without its bone, such as a placeholder: this high over its feet. */
const BONELESS_HEIGHTS: Record<keyof typeof ROPE_BONES, number> = { holder: 0.8, held: 0.1 };

/** What a rope reads of a body: what carries its model. */
export interface RopeBody {
  readonly modelHolder: THREE.Object3D;
}

/** Which way round each segment's sides are joined, shared by every rope, so each side faces out from the rope's axis. */
const ROPE_INDEX = (() => {
  const indices: number[] = [];
  for (let segment = 0; segment < ROPE_SEGMENTS; segment += 1) {
    for (let side = 0; side < ROPE_SIDES; side += 1) {
      const a = segment * ROPE_SIDES + side;
      const d = segment * ROPE_SIDES + ((side + 1) % ROPE_SIDES);
      const b = a + ROPE_SIDES;
      const c = d + ROPE_SIDES;
      indices.push(a, d, b, d, c, b);
    }
  }
  return new THREE.Uint16BufferAttribute(indices, 1);
})();

/**
 * A hold drawn: who holds the body, and, while its rope is thrown, when it leaves the hand, on the
 * clock `Ropes.tick` is given.
 */
interface Hold {
  holderId: string;
  thrownAt: number | undefined;
}

export class Ropes {
  readonly root = new THREE.Group();
  private readonly material = new THREE.MeshStandardMaterial({ color: ROPE_COLOR, roughness: 0.9 });
  private readonly pool: THREE.Mesh[] = [];
  /** Each hold, by the held body's id. */
  private readonly holds = new Map<string, Hold>();
  /** The rope each hold is drawn with, by the held body's id. */
  private readonly drawn = new Map<string, THREE.Mesh>();
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly floor = new THREE.Vector3();

  /**
   * `holderId` holds `heldId` on a rope, or, `undefined`, lets go of it. A rope `thrownAt` a time
   * draws nothing until then, and then flies out from the hand to the wrist along `THROW_ARC`.
   */
  show(heldId: string, holderId: string | undefined, thrownAt?: number): void {
    if (holderId === undefined) {
      this.holds.delete(heldId);
      this.release(heldId);
    } else this.holds.set(heldId, { holderId, thrownAt });
  }

  /** The bodies held on a rope, by id. */
  held(): Iterable<string> {
    return this.holds.keys();
  }

  clear(): void {
    this.holds.clear();
    for (const heldId of [...this.drawn.keys()]) this.release(heldId);
  }

  /**
   * Lays each rope from its holder's hand to its held body's wrist as both are drawn now, at `clock`;
   * a hold with either body out of view draws none. A rope still to be thrown draws none either, and
   * one in flight reaches as far as its flight has come. A stalled tab drops a throw, so its rope
   * hangs whole at once.
   */
  tick(clock: number, stalled: boolean, body: (entityId: string) => RopeBody | undefined): void {
    for (const [heldId, hold] of this.holds) {
      if (stalled) hold.thrownAt = undefined;
      const flown = hold.thrownAt === undefined ? 1 : (clock - hold.thrownAt) / THROW_ARC.seconds;
      if (flown >= 1) hold.thrownAt = undefined;
      const holder = body(hold.holderId);
      const held = body(heldId);
      const rope = holder === undefined || held === undefined || flown < 0 ? undefined : (this.drawn.get(heldId) ?? this.free());
      if (holder === undefined || held === undefined || rope === undefined) {
        this.release(heldId);
        continue;
      }
      this.drawn.set(heldId, rope);
      if (rope.parent !== this.root) this.root.add(rope);
      endOf(holder, 'holder', this.from);
      endOf(held, 'held', this.to);
      held.modelHolder.getWorldPosition(this.floor);
      if (flown < 1) flyTo(this.from, this.to, flown);
      layRope(rope.geometry, this.from, this.to, this.floor.y, Math.min(flown, 1) * ROPE_DRAWN_METERS);
    }
  }

  /** Compiles the ropes' program, so the first hold compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    await renderer.compileAsync(this.rope(), camera, scene);
  }

  private release(heldId: string): void {
    this.drawn.get(heldId)?.removeFromParent();
    this.drawn.delete(heldId);
  }

  /** A rope of the pool no hold draws, made while the pool can grow. */
  private free(): THREE.Mesh | undefined {
    const drawn = new Set(this.drawn.values());
    const spare = this.pool.find((rope) => !drawn.has(rope));
    if (spare !== undefined || this.pool.length >= ROPE_POOL_SIZE) return spare;
    const rope = this.rope();
    this.pool.push(rope);
    return rope;
  }

  private rope(): THREE.Mesh {
    const vertices = (ROPE_SEGMENTS + 1) * ROPE_SIDES * 3;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(vertices), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(vertices), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setIndex(ROPE_INDEX);
    const rope = new THREE.Mesh(geometry, this.material);
    rope.name = ROPE_NAME;
    // Its vertices move every frame, so no bounds hold it.
    rope.frustumCulled = false;
    rope.castShadow = true;
    rope.receiveShadow = true;
    rope.layers.enable(MOVING_SHADOW_LAYER);
    return rope;
  }
}

/** Where a rope's end is drawn on a body: at its bone, or over its feet where it has none. */
function endOf(body: RopeBody, end: keyof typeof ROPE_BONES, out: THREE.Vector3): void {
  const bone = body.modelHolder.getObjectByName(ROPE_BONES[end]);
  const at = bone ?? body.modelHolder;
  at.updateWorldMatrix(true, false);
  at.getWorldPosition(out);
  if (bone === undefined) out.y += BONELESS_HEIGHTS[end];
}

const scratch = {
  middle: new THREE.Vector3(),
  point: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  binormal: new THREE.Vector3(),
  onward: new THREE.Vector3(),
};
const UP = new THREE.Vector3(0, 1, 0);
const ACROSS = new THREE.Vector3(1, 0, 0);

/** Moves `to` to where a rope's end thrown from `from` flies `share` of its way there: along the line between, under the rise of a drop's throw. */
function flyTo(from: THREE.Vector3, to: THREE.Vector3, share: number): void {
  to.lerpVectors(from, to, share);
  to.y += THROW_ARC.rise * 4 * share * (1 - share);
}

/**
 * Writes a rope's vertices from `from` to `to`: a quadratic curve whose middle sags by the slack
 * between its chord and `length`, never below `ROPE_FLOOR_GAP` over `floor`, and straight once taut.
 */
function layRope(geometry: THREE.BufferGeometry, from: THREE.Vector3, to: THREE.Vector3, floor: number, length: number): void {
  const { middle, point, tangent, normal, binormal, onward } = scratch;
  const slack = Math.max(0, length - from.distanceTo(to));
  middle.addVectors(from, to).multiplyScalar(0.5);
  middle.y -= Math.min(Math.sqrt(slack * length) * 0.6, Math.max(0, middle.y - floor - ROPE_FLOOR_GAP) * 1.9);
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (let segment = 0; segment <= ROPE_SEGMENTS; segment += 1) {
    const k = segment / ROPE_SEGMENTS;
    point
      .copy(from)
      .multiplyScalar((1 - k) ** 2)
      .addScaledVector(middle, 2 * (1 - k) * k)
      .addScaledVector(to, k ** 2);
    tangent
      .subVectors(middle, from)
      .multiplyScalar(1 - k)
      .addScaledVector(onward.subVectors(to, middle), k)
      .normalize();
    normal.crossVectors(tangent, UP);
    if (normal.lengthSq() < 1e-8) normal.crossVectors(tangent, ACROSS);
    normal.normalize();
    binormal.crossVectors(tangent, normal);
    for (let side = 0; side < ROPE_SIDES; side += 1) {
      const turn = (side / ROPE_SIDES) * Math.PI * 2;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const index = segment * ROPE_SIDES + side;
      const nx = normal.x * cos + binormal.x * sin;
      const ny = normal.y * cos + binormal.y * sin;
      const nz = normal.z * cos + binormal.z * sin;
      normals.setXYZ(index, nx, ny, nz);
      positions.setXYZ(index, point.x + nx * ROPE_RADIUS, point.y + ny * ROPE_RADIUS, point.z + nz * ROPE_RADIUS);
    }
  }
  positions.needsUpdate = true;
  normals.needsUpdate = true;
}
