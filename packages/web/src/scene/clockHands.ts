/**
 * The hands of the clocks that placed models carry, turned by the world's hour. The pack makes each hand a
 * node of its own at the middle of its clock's face, its +z out of the face, pointing at twelve.
 */
import * as THREE from 'three';
import { RestingObject } from './restingObject';

/** How a hand's node is named. Where several faces show hands, a number follows. */
const HAND_NAME = /^(Hour|Minute)Hand(?![a-z])/;
/** How many world seconds a hand takes to go round. */
const ROUND_SECONDS = { Hour: 12 * 3600, Minute: 3600 } as const;

const OUT_OF_FACE = new THREE.Vector3(0, 0, 1);

interface ClockHand {
  node: THREE.Object3D;
  /** How it stands in its model, pointing at twelve. */
  atTwelve: THREE.Quaternion;
  roundSeconds: number;
}

export class ClockHands {
  /** The hands, by the placement's node they stand under. */
  private readonly hands = new Map<THREE.Object3D, ClockHand[]>();
  private readonly turned = new THREE.Quaternion();

  /**
   * Turns the hands of the model under the placement's `node`, if it has any, until the node is forgotten.
   * They cast no shadow, since the sun captures what stands still only every few seconds.
   */
  add(node: THREE.Object3D): void {
    const hands = handsUnder(node);
    if (hands.length === 0) return;
    for (const hand of hands) hand.node.traverse((object) => (object.castShadow = false));
    this.hands.set(node, hands);
  }

  forget(node: THREE.Object3D): void {
    this.hands.delete(node);
  }

  clear(): void {
    this.hands.clear();
  }

  /** Points every hand at the world time, but those of a sector that rests, which nothing shows. */
  turn(worldSeconds: number): void {
    for (const [placed, hands] of this.hands) {
      if (placed.parent instanceof RestingObject && placed.parent.resting) continue;
      for (const { node, atTwelve, roundSeconds } of hands) {
        // Seen with +z toward the viewer, a positive turn runs against the clock.
        const angle = (-2 * Math.PI * (worldSeconds % roundSeconds)) / roundSeconds;
        node.quaternion.copy(atTwelve).multiply(this.turned.setFromAxisAngle(OUT_OF_FACE, angle));
      }
    }
  }
}

/** The hands under `root`. A hand's own meshes may carry its name too, so none is looked for under one. */
function handsUnder(root: THREE.Object3D): ClockHand[] {
  const kind = HAND_NAME.exec(root.name)?.[1] as keyof typeof ROUND_SECONDS | undefined;
  if (kind !== undefined) return [{ node: root, atTwelve: root.quaternion.clone(), roundSeconds: ROUND_SECONDS[kind] }];
  return root.children.flatMap(handsUnder);
}
