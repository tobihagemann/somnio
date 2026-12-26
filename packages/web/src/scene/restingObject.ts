import * as THREE from 'three';

/**
 * A holder whose subtree can be told to rest while it is far out of view. three walks the whole scene on
 * every render to place each object, a body's bones among them, whether or not it draws it, and a land
 * holds thousands. A resting subtree is placed once more after it was last stirred, then passed over.
 */
export class RestingObject extends THREE.Object3D {
  /** Whether nothing under it shows or is asked about, so its places may stand as they are. */
  resting = false;
  private placed = false;

  /** Something under it moved or was added, so it is placed again on the next render even while it rests. */
  stir(): void {
    this.placed = false;
  }

  override updateMatrixWorld(force?: boolean): void {
    if (this.resting && this.placed) return;
    super.updateMatrixWorld(force);
    this.placed = true;
  }
}
