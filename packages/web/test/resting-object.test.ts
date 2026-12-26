import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { RestingObject } from '@/scene/restingObject';

/** A holder at x = 1 whose child stands 2 further, with where the child was last placed. */
function held(): { root: THREE.Object3D; holder: RestingObject; child: THREE.Object3D; placedAt: () => number } {
  const root = new THREE.Object3D();
  const holder = new RestingObject();
  const child = new THREE.Object3D();
  holder.position.x = 1;
  child.position.x = 2;
  root.add(holder.add(child));
  return { root, holder, child, placedAt: () => new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).x };
}

describe('a resting object', () => {
  it('is placed once as it begins to rest, then passed over until it is stirred or wakes', () => {
    const { root, holder, child, placedAt } = held();
    holder.resting = true;
    root.updateMatrixWorld();
    expect(placedAt()).toBe(3);

    child.position.x = 5;
    root.updateMatrixWorld();
    expect(placedAt()).toBe(3);

    holder.stir();
    root.updateMatrixWorld();
    expect(placedAt()).toBe(6);

    holder.position.x = 10;
    root.updateMatrixWorld(true);
    expect(placedAt()).toBe(6);
    holder.resting = false;
    root.updateMatrixWorld();
    expect(placedAt()).toBe(15);
  });
});
