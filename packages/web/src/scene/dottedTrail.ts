/** A dotted trail on the ground through a run of marks in order. */
import * as THREE from 'three';
import { EDGE_TOLERANCE } from '@somnio/core';
import type { Point } from '@somnio/core';
import { GROUND_RING_LIFT } from './combatEffects';

/** How far apart a trail's dots lie, each one's radius, and how far past a mark's outer edge their centers stop, in meters. */
const TRAIL_DOT_SPACING = 0.3;
const TRAIL_DOT_RADIUS = 0.05;
const TRAIL_CLEARANCE = 0.12;
/** How many dots a trail's buffer holds at first; it grows when a placing needs more. */
const TRAIL_DOT_CAPACITY = 64;
/** A dot's flat octagon as a fan of six triangles, by corner in the ground plane. */
const TRAIL_DOT_CORNERS = [1, 2, 3, 4, 5, 6]
  .flatMap((corner) => [0, corner, corner + 1])
  .map((corner) => {
    const angle = (corner * Math.PI) / 4;
    return { x: Math.cos(angle) * TRAIL_DOT_RADIUS, z: Math.sin(angle) * TRAIL_DOT_RADIUS };
  });

/** A mark the trail passes through: where it stands on the ground, and how far from there its ring reaches. */
export interface TrailMark {
  at: Point;
  reach: number;
}

/** A mark with how far from it the dots keep: its ring's reach and the trail's clearance past it. */
interface ClearedMark {
  at: Point;
  clearance: number;
}

/** A leg of the trail as last placed: its ends, their clearances, and its dots, each as x, y, z. */
interface TrailLeg {
  from: Point;
  to: Point;
  clearances: readonly [number, number];
  dots: number[];
}

/**
 * One mesh whose dots are written in place as its marks move. It hangs on its parent only while it
 * has dots. Given a ground ring's material, it shares the rings' program.
 */
export class DottedTrail {
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly parent: THREE.Object3D;
  private readonly groundHeight: (point: Point) => number;
  /** The legs as last placed, so a leg whose ends have not moved samples no ground again. */
  private legs: TrailLeg[] = [];
  /** What `layDots` bounds the dots it writes with, kept from call to call. */
  private readonly bounds = new THREE.Box3();
  private readonly dot = new THREE.Vector3();

  constructor(parent: THREE.Object3D, material: THREE.MeshBasicMaterial, groundHeight: (point: Point) => number) {
    this.parent = parent;
    this.groundHeight = groundHeight;
    this.mesh = new THREE.Mesh(trailGeometry(TRAIL_DOT_CAPACITY), material);
  }

  setColor(color: number): void {
    this.mesh.material.color.setHex(color);
  }

  /**
   * Lays the dots along the legs from each mark to the next, clear of each mark's ring. A leg whose
   * ends and clearances match a leg the last call laid keeps its dots, wherever it now falls in the
   * run, so marks standing still, or a mark leaving the run, scan no ground for the legs left.
   */
  place(marks: readonly TrailMark[]): void {
    const cleared = marks.map(({ at, reach }) => ({ at, clearance: reach + TRAIL_CLEARANCE }));
    const legs: TrailLeg[] = [];
    let changed = Math.max(cleared.length - 1, 0) !== this.legs.length;
    for (let index = 1; index < cleared.length; index += 1) {
      const from = cleared[index - 1]!;
      const to = cleared[index]!;
      const kept = this.legs.find(
        (last) =>
          last.from.x === from.at.x &&
          last.from.z === from.at.z &&
          last.to.x === to.at.x &&
          last.to.z === to.at.z &&
          last.clearances[0] === from.clearance &&
          last.clearances[1] === to.clearance,
      );
      if (kept !== undefined) {
        changed ||= kept !== this.legs[index - 1];
        legs.push(kept);
        continue;
      }
      legs.push(this.leg(from, to));
      changed = true;
    }
    this.legs = legs;
    if (changed) this.layDots(cleared);
  }

  clear(): void {
    this.legs = [];
    this.mesh.removeFromParent();
  }

  /** The dots of the leg between two marks, every `TRAIL_DOT_SPACING` and centered between their clearances, each on the ground under it. */
  private leg(from: ClearedMark, to: ClearedMark): TrailLeg {
    const dx = to.at.x - from.at.x;
    const dz = to.at.z - from.at.z;
    const length = Math.hypot(dx, dz);
    // Ends whose clearances meet exactly leave room for one dot, however the sum rounds.
    const room = Math.max(length - to.clearance - from.clearance, 0);
    const dots: number[] = [];
    if (length - to.clearance - from.clearance >= -EDGE_TOLERANCE) {
      const count = Math.floor(room / TRAIL_DOT_SPACING) + 1;
      const first = from.clearance + (room - (count - 1) * TRAIL_DOT_SPACING) / 2;
      for (let index = 0; index < count; index += 1) {
        const along = (first + index * TRAIL_DOT_SPACING) / length;
        const point = { x: from.at.x + dx * along, z: from.at.z + dz * along };
        dots.push(point.x, this.groundHeight(point) + GROUND_RING_LIFT, point.z);
      }
    }
    return { from: { x: from.at.x, z: from.at.z }, to: { x: to.at.x, z: to.at.z }, clearances: [from.clearance, to.clearance], dots };
  }

  /**
   * Writes every leg's dots clear of every mark into the buffer, growing it when they outnumber its
   * room. A leg keeps clear of its own ends, and a dot within another mark's clearance is left out,
   * as where a mark stands on the leg between two others. The buffer's bounding sphere is set from
   * the dots written, since three culls and sorts the trail by it.
   */
  private layDots(marks: readonly ClearedMark[]): void {
    const count = this.legs.reduce((sum, leg) => sum + leg.dots.length / 3, 0);
    const room = (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).count / TRAIL_DOT_CORNERS.length;
    if (count > room) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = trailGeometry(Math.max(count, room * 2));
    }
    const positions = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    // Leg `index` runs from mark `index` to the next, which its own sampling keeps clear of already.
    const clear = (index: number, x: number, z: number): boolean =>
      marks.every((mark, at) => at === index || at === index + 1 || Math.hypot(x - mark.at.x, z - mark.at.z) >= mark.clearance);
    this.bounds.makeEmpty();
    let vertex = 0;
    for (const [index, { dots }] of this.legs.entries()) {
      for (let dot = 0; dot < dots.length; dot += 3) {
        const [x, y, z] = [dots[dot]!, dots[dot + 1]!, dots[dot + 2]!];
        if (!clear(index, x, z)) continue;
        this.bounds.expandByPoint(this.dot.set(x, y, z));
        for (const corner of TRAIL_DOT_CORNERS) {
          positions.setXYZ(vertex, x + corner.x, y, z + corner.z);
          vertex += 1;
        }
      }
    }
    if (vertex === 0) {
      this.mesh.removeFromParent();
      return;
    }
    if (this.mesh.parent === null) this.parent.add(this.mesh);
    positions.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, vertex);
    this.mesh.geometry.boundingSphere ??= new THREE.Sphere();
    this.bounds.expandByScalar(TRAIL_DOT_RADIUS).getBoundingSphere(this.mesh.geometry.boundingSphere);
  }
}

/**
 * Room for `dots` of the trail's flat octagons, written in place as the trail moves. Its normals
 * point up, unread by the material, since three keys a program on a geometry having them, and a
 * ring has them.
 */
function trailGeometry(dots: number): THREE.BufferGeometry {
  const vertices = dots * TRAIL_DOT_CORNERS.length;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array(vertices * 3).map((_, index) => (index % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  return geometry;
}
