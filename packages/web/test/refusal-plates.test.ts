import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { REFUSAL_PLATE, REFUSAL_PLATE_NAMES, RefusalPlates } from '@/scene/refusalPlates';

const HOLD_MS = REFUSAL_PLATE.holdSeconds * 1000;
const FADE_MS = REFUSAL_PLATE.fadeSeconds * 1000;

/** The kind's plate's mesh, if it was ever shown. */
function plateOf(plates: RefusalPlates, kind: keyof typeof REFUSAL_PLATE_NAMES): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined {
  return plates.root.getObjectByName(REFUSAL_PLATE_NAMES[kind]) as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> | undefined;
}

/** Whether the kind's plate is drawn, and how opaque. */
function drawn(plates: RefusalPlates, kind: keyof typeof REFUSAL_PLATE_NAMES): { visible: boolean; opacity: number } {
  const mesh = plateOf(plates, kind)!;
  return { visible: mesh.parent!.visible, opacity: mesh.material.opacity };
}

/** Where the kind's plate's foot stands in the world. */
function footOf(plates: RefusalPlates, kind: keyof typeof REFUSAL_PLATE_NAMES): THREE.Vector3 {
  return plateOf(plates, kind)!.parent!.position.clone();
}

describe('RefusalPlates', () => {
  it('holds a plate whole, fades it over its last seconds, and hides it at its deadline', () => {
    const plates = new RefusalPlates(new THREE.Quaternion(), false);
    const clock = { now: 1000 };
    plates.show('bagFull', new THREE.Vector3(2, 0.3, 4), clock.now);

    clock.now += HOLD_MS - FADE_MS;
    plates.tick(clock.now);
    expect(drawn(plates, 'bagFull')).toEqual({ visible: true, opacity: 1 });

    clock.now += FADE_MS / 2;
    plates.tick(clock.now);
    expect(drawn(plates, 'bagFull').opacity).toBeCloseTo(0.5, 6);

    clock.now += FADE_MS / 2;
    plates.tick(clock.now);
    expect(drawn(plates, 'bagFull').visible).toBe(false);
  });

  it('holds a plate whole until its deadline under reduced motion', () => {
    const plates = new RefusalPlates(new THREE.Quaternion(), true);
    plates.show('doorClosed', new THREE.Vector3(), 0);
    plates.tick(HOLD_MS - 1);
    expect(drawn(plates, 'doorClosed')).toEqual({ visible: true, opacity: 1 });
    plates.tick(HOLD_MS);
    expect(drawn(plates, 'doorClosed').visible).toBe(false);
  });

  it("moves a kind's one plate to a newer refusal and starts its time again, leaving the other kind's plate as it was", () => {
    const plates = new RefusalPlates(new THREE.Quaternion(), false);
    plates.show('bagFull', new THREE.Vector3(1, 0, 1), 0);
    plates.show('doorClosed', new THREE.Vector3(5, 2.2, 5), 0);
    plates.tick(HOLD_MS - FADE_MS / 2);

    plates.show('bagFull', new THREE.Vector3(3, 0, 3), HOLD_MS - FADE_MS / 2);
    expect(plates.root.children).toHaveLength(2);
    expect(footOf(plates, 'bagFull')).toEqual(new THREE.Vector3(3, 0, 3));
    expect(drawn(plates, 'bagFull')).toEqual({ visible: true, opacity: 1 });
    expect(footOf(plates, 'doorClosed')).toEqual(new THREE.Vector3(5, 2.2, 5));

    plates.tick(HOLD_MS);
    expect(drawn(plates, 'bagFull')).toEqual({ visible: true, opacity: 1 });
    expect(drawn(plates, 'doorClosed').visible).toBe(false);
  });

  it('hides every plate on clear', () => {
    const plates = new RefusalPlates(new THREE.Quaternion(), false);
    plates.show('bagFull', new THREE.Vector3(), 0);
    plates.show('doorClosed', new THREE.Vector3(), 0);
    plates.clear();
    expect([drawn(plates, 'bagFull').visible, drawn(plates, 'doorClosed').visible]).toEqual([false, false]);
  });

  it('draws each plate at the overlay scale, one shown later too, facing the way it is turned', () => {
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.6, 0.8, 0, 'YXZ'));
    const plates = new RefusalPlates(orientation, false);
    plates.show('bagFull', new THREE.Vector3(), 0);
    plates.setOverlayScale(1.5);
    plates.show('doorClosed', new THREE.Vector3(), 0);
    for (const kind of ['bagFull', 'doorClosed'] as const) {
      const container = plateOf(plates, kind)!.parent!;
      expect(container.scale).toEqual(new THREE.Vector3(1.5, 1.5, 1.5));
      expect(container.quaternion.equals(orientation)).toBe(true);
    }
  });
});
