import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { THROW_ARC } from '@/scene/lootMarkers';
import { ROPE_COLOR, ROPE_DRAWN_METRES, ROPE_NAME, ROPE_POOL_SIZE, Ropes } from '@/scene/ropes';
import type { RopeBody } from '@/scene/ropes';
import { MOVING_SHADOW_LAYER } from '@/scene/sunSnapshots';

/**
 * The ropes the fallen are dragged by: from the holder's main hand to the held body's left wrist,
 * sagging while slack, from a pool of fixed size.
 */

/** A body standing at `at` whose skeleton carries a main hand slot and a left wrist where the pack's bodies carry them, as `GLTFLoader` names them. */
function body(at: THREE.Vector3Like, bones: { handslotr?: THREE.Vector3Like; wristl?: THREE.Vector3Like } = {}): RopeBody {
  const modelHolder = new THREE.Object3D();
  modelHolder.position.copy(at);
  const root = Object.assign(new THREE.Bone(), { name: 'root' });
  for (const [name, place] of Object.entries(bones)) {
    const bone = Object.assign(new THREE.Bone(), { name });
    bone.position.copy(place);
    root.add(bone);
  }
  modelHolder.add(root);
  return { modelHolder };
}

/** Where each ring of a rope stands: the middle of its vertices, from the holder's end to the held body's. */
function rings(rope: THREE.Mesh): THREE.Vector3[] {
  const positions = rope.geometry.getAttribute('position');
  const sides = 6;
  return Array.from({ length: positions.count / sides }, (_, ring) => {
    const centre = new THREE.Vector3();
    for (let side = 0; side < sides; side += 1) centre.add(new THREE.Vector3().fromBufferAttribute(positions, ring * sides + side));
    return centre.divideScalar(sides);
  });
}

function drawn(ropes: Ropes): THREE.Mesh[] {
  return ropes.root.children.filter((child): child is THREE.Mesh => child.name === ROPE_NAME);
}

function expectAt(actual: THREE.Vector3, expected: THREE.Vector3Like): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.z).toBeCloseTo(expected.z, 6);
}

describe('a rope', () => {
  it("runs from the holder's handslotr bone to the held body's wristl bone, its sides facing out", () => {
    const bodies = new Map([
      ['mira', body({ x: 2, y: 0, z: 3 }, { handslotr: { x: -0.2, y: 0.8, z: 0.1 } })],
      ['brin', body({ x: 3, y: 0, z: 3 }, { wristl: { x: 0.1, y: 0.06, z: -0.2 } })],
    ]);
    const ropes = new Ropes();
    ropes.show('brin', 'mira');
    ropes.tick(0, false, (id) => bodies.get(id));

    const [rope] = drawn(ropes);
    const centres = rings(rope!);
    expectAt(centres[0]!, { x: 1.8, y: 0.8, z: 3.1 });
    expectAt(centres.at(-1)!, { x: 3.1, y: 0.06, z: 2.8 });
    // Each triangle's front faces the way its first vertex's normal points: out from the rope.
    const positions = rope!.geometry.getAttribute('position');
    const normals = rope!.geometry.getAttribute('normal');
    const index = rope!.geometry.getIndex()!;
    const [a, b, c] = [0, 1, 2].map((corner) => new THREE.Vector3().fromBufferAttribute(positions, index.getX(corner)));
    const face = new THREE.Vector3().subVectors(b!, a!).cross(new THREE.Vector3().subVectors(c!, a!));
    expect(face.dot(new THREE.Vector3().fromBufferAttribute(normals, index.getX(0)))).toBeGreaterThan(0);
    expect(
      new THREE.Vector3()
        .subVectors(a!, centres[0]!)
        .normalize()
        .dot(new THREE.Vector3().fromBufferAttribute(normals, index.getX(0))),
    ).toBeCloseTo(1, 6);
  });

  it('hangs straight once taut, and sags while slack, never into the ground under the held body', () => {
    const hand = { handslotr: { x: 0, y: 0.5, z: 0 } };
    const wrist = { wristl: { x: 0, y: 0.5, z: 0 } };
    const middleOf = (apart: number): THREE.Vector3 => {
      const bodies = new Map([
        ['mira', body({ x: 0, y: 0, z: 0 }, hand)],
        ['brin', body({ x: apart, y: 0, z: 0 }, wrist)],
      ]);
      const ropes = new Ropes();
      ropes.show('brin', 'mira');
      ropes.tick(0, false, (id) => bodies.get(id));
      const centres = rings(drawn(ropes)[0]!);
      return centres[(centres.length - 1) / 2]!;
    };

    expectAt(middleOf(ROPE_DRAWN_METRES), { x: ROPE_DRAWN_METRES / 2, y: 0.5, z: 0 });
    expectAt(middleOf(1.5), { x: 0.75, y: 0.5, z: 0 });
    const slack = middleOf(0.8);
    const slacker = middleOf(0.3);
    expect(slack.y).toBeLessThan(0.5);
    expect(slacker.y).toBeLessThan(slack.y);
    expect(slacker.y).toBeGreaterThan(0);
  });

  it("thrown, draws nothing until it leaves the hand, then flies its end out to the wrist along a drop throw's arc and hangs whole once there", () => {
    const bodies = new Map([
      ['mira', body({ x: 0, y: 0, z: 0 }, { handslotr: { x: 0, y: 0.5, z: 0 } })],
      ['brin', body({ x: ROPE_DRAWN_METRES, y: 0, z: 0 }, { wristl: { x: 0, y: 0.5, z: 0 } })],
    ]);
    const ropes = new Ropes();
    ropes.show('brin', 'mira', 2);
    ropes.tick(1.99, false, (id) => bodies.get(id));
    expect(drawn(ropes)).toHaveLength(0);

    ropes.tick(2 + THROW_ARC.seconds / 2, false, (id) => bodies.get(id));
    const flying = rings(drawn(ropes)[0]!);
    expectAt(flying[0]!, { x: 0, y: 0.5, z: 0 });
    expectAt(flying.at(-1)!, { x: ROPE_DRAWN_METRES / 2, y: 0.5 + THROW_ARC.rise, z: 0 });

    ropes.tick(2 + THROW_ARC.seconds, false, (id) => bodies.get(id));
    expectAt(rings(drawn(ropes)[0]!).at(-1)!, { x: ROPE_DRAWN_METRES, y: 0.5, z: 0 });
  });

  it('hangs a thrown rope whole at once in a stalled tab, and never throws it again after', () => {
    const bodies = new Map([
      ['mira', body({ x: 0, y: 0, z: 0 }, { handslotr: { x: 0, y: 0.5, z: 0 } })],
      ['brin', body({ x: 1, y: 0, z: 0 }, { wristl: { x: 0, y: 0.5, z: 0 } })],
    ]);
    const ropes = new Ropes();
    ropes.show('brin', 'mira', 2);
    ropes.tick(1, true, (id) => bodies.get(id));
    expectAt(rings(drawn(ropes)[0]!).at(-1)!, { x: 1, y: 0.5, z: 0 });
    ropes.tick(1.5, false, (id) => bodies.get(id));
    expectAt(rings(drawn(ropes)[0]!).at(-1)!, { x: 1, y: 0.5, z: 0 });
  });

  it('draws only while both bodies are in view, and lets go when told', () => {
    const bodies = new Map([
      ['mira', body({ x: 0, y: 0, z: 0 })],
      ['brin', body({ x: 1, y: 0, z: 0 })],
    ]);
    const ropes = new Ropes();
    ropes.show('brin', 'mira');
    const seen = new Map(bodies);
    seen.delete('mira');
    ropes.tick(0, false, (id) => seen.get(id));
    expect(drawn(ropes)).toHaveLength(0);
    ropes.tick(0, false, (id) => bodies.get(id));
    expect(drawn(ropes)).toHaveLength(1);
    ropes.show('brin', undefined);
    ropes.tick(0, false, (id) => bodies.get(id));
    expect(drawn(ropes)).toHaveLength(0);
  });

  it(`draws ${ROPE_POOL_SIZE} holds at most, from one pool, and a rope let go draws the next hold`, () => {
    const bodies = new Map(Array.from({ length: 2 * (ROPE_POOL_SIZE + 1) }, (_, index) => [`body-${index}`, body({ x: index, y: 0, z: 0 })]));
    const ropes = new Ropes();
    for (let hold = 0; hold <= ROPE_POOL_SIZE; hold += 1) ropes.show(`body-${2 * hold + 1}`, `body-${2 * hold}`);
    ropes.tick(0, false, (id) => bodies.get(id));
    const first = drawn(ropes);
    expect(first).toHaveLength(ROPE_POOL_SIZE);

    ropes.show('body-1', undefined);
    ropes.tick(0, false, (id) => bodies.get(id));
    const next = drawn(ropes);
    expect(next).toHaveLength(ROPE_POOL_SIZE);
    expect(new Set([...first, ...next]).size).toBe(ROPE_POOL_SIZE);
    expect(rings(next.find((rope) => !first.slice(1).includes(rope))!).at(-1)!.x).toBeCloseTo(2 * ROPE_POOL_SIZE + 1, 6);
  });

  it("casts on the moving casters' shadow layer, in one warm brown material, and draws whatever the camera frames", () => {
    const bodies = new Map(Array.from({ length: 4 }, (_, index) => [`body-${index}`, body({ x: index, y: 0, z: 0 })]));
    const ropes = new Ropes();
    ropes.show('body-1', 'body-0');
    ropes.show('body-3', 'body-2');
    ropes.tick(0, false, (id) => bodies.get(id));
    const [one, two] = drawn(ropes);
    for (const rope of [one!, two!]) {
      expect(rope.castShadow).toBe(true);
      expect(rope.layers.isEnabled(MOVING_SHADOW_LAYER)).toBe(true);
      expect(rope.frustumCulled).toBe(false);
    }
    expect(one!.material).toBe(two!.material);
    expect((one!.material as THREE.MeshStandardMaterial).color.getHex()).toBe(ROPE_COLOR);
  });
});
