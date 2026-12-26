import type * as THREE from 'three';
import type { Point } from '@somnio/core';
import type { OneShot } from '@/scene/animation';
import type { WorldScene } from '@/scene/worldScene';

/** A name or a Health bar: its frame, and the mesh in it that shows its picture. */
interface Plaque {
  container: THREE.Object3D;
  plate: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
}

/** The canvas a plaque's picture is painted on. */
export function canvasOf({ plate }: Plaque): HTMLCanvasElement {
  return plate.material.map!.image as HTMLCanvasElement;
}

/** What a test reads of the scene's own state of an entity's body. */
interface EntityState {
  /** What the body hangs on, translation only, with the plaques and the rings. */
  readonly node: THREE.Object3D;
  /** Between the node and the model holder, moved by a blow's stagger and lift. */
  readonly jolt: THREE.Object3D;
  /** Carries the yaw and the model. */
  readonly modelHolder: THREE.Object3D;
  /** The mixer that plays the body, `undefined` for a placeholder. */
  readonly mixer: THREE.AnimationMixer | undefined;
  /** The action the body's own layer last took up, what it plays now. */
  readonly action: THREE.AnimationAction | undefined;
  /** The one-shot the body plays, `undefined` while it plays its looping pose. */
  readonly oneShot: { readonly kind: OneShot } | undefined;
  /** Where the entity stands on the ground plane. */
  readonly position: Point;
  /** The name over the head and the Health bar at the feet. */
  readonly namePlaque: Plaque | undefined;
  readonly healthBar: Plaque | undefined;
  /** How far above its node the model reaches standing, measured as the model is put in. */
  readonly headHeight: number;
  /** How far across the ground the model reaches from its feet, measured as the model is put in. */
  readonly bodyReach: number;
}

/** The scene's own state of an entity's body, read past its privacy. The entity must be in the scene. */
export function entityStateOf(scene: WorldScene, entityId: string): EntityState {
  const state = (scene as unknown as { entityStates: Map<string, EntityState> }).entityStates.get(entityId);
  if (state === undefined) throw new Error(`no body in the scene for ${entityId}`);
  return state;
}
