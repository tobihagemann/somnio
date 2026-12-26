/**
 * The glint on each thing of the land a quest still asks the player to handle, by the thing's id: a
 * small star of light that catches on it now and then, as the sun does on glass, so a thing is found by
 * looking. It hangs at the model's top, a little toward the camera, and is hidden by the world like
 * anything else. Each keeps a beat of its own, so a row of them never winks together. Under reduced
 * motion it stands steady. Every glint draws with one material, compiled in the scene's prewarm, and
 * adds no light.
 */
import * as THREE from 'three';

/** The name every glint's sprite carries. */
export const THING_GLINT_NAME = 'somnio-thing-glint';

/** How wide a glint is at its brightest, in meters at an overlay scale of 1, and the share of that it never falls under. */
const GLINT = { size: 0.55, least: 0.3 };

/** How long a glint takes from one flash to the next, and the share of it the flash lasts. */
const BEAT = { seconds: 3.2, flash: 0.3 };

/** The share of a full turn the golden ratio moves each glint's beat on by. */
const GOLDEN_SHARE = 0.618034;

/** How big a glint is drawn at a moment of its beat, as a share of its full size. */
export function glintShare(seconds: number, index: number): number {
  const along = (seconds / BEAT.seconds + index * GOLDEN_SHARE) % 1;
  if (along >= BEAT.flash) return GLINT.least;
  return GLINT.least + (1 - GLINT.least) * Math.sin((Math.PI * along) / BEAT.flash) ** 2;
}

export class ThingGlints {
  private readonly reducedMotion: boolean;
  /** Has a glint draw over the see-through spots (`FadeOccluders.hang`). */
  private readonly hang: (object: THREE.Object3D) => void;
  private material: THREE.SpriteMaterial | undefined;
  private readonly lit = new Map<string, { sprite: THREE.Sprite; index: number }>();
  private next = 0;
  private overlayScale = 1;

  constructor(reducedMotion: boolean, hang: (object: THREE.Object3D) => void) {
    this.reducedMotion = reducedMotion;
    this.hang = hang;
  }

  /** Hangs the thing's glint on `node` at `at`, a point of the node's own space, unless it has one already. */
  show(thingId: string, node: THREE.Object3D, at: THREE.Vector3): void {
    if (this.lit.has(thingId)) return;
    const sprite = this.sprite();
    this.hang(sprite);
    sprite.position.copy(at);
    node.add(sprite);
    this.lit.set(thingId, { sprite, index: this.next });
    this.size(sprite, GLINT.least);
    this.next += 1;
  }

  has(thingId: string): boolean {
    return this.lit.has(thingId);
  }

  forget(thingId: string): void {
    this.lit.get(thingId)?.sprite.removeFromParent();
    this.lit.delete(thingId);
  }

  clear(): void {
    for (const thingId of [...this.lit.keys()]) this.forget(thingId);
  }

  /** Draws every glint as much larger as the view is zoomed out past where the overlay reads at its own size. */
  setOverlayScale(scale: number): void {
    this.overlayScale = scale;
    for (const { sprite } of this.lit.values()) this.size(sprite, GLINT.least);
  }

  tick(clock: number): void {
    if (this.reducedMotion) return;
    for (const { sprite, index } of this.lit.values()) this.size(sprite, glintShare(clock, index));
  }

  /** Under reduced motion a glint is drawn at its full size, whatever the share. */
  private size(sprite: THREE.Sprite, share: number): void {
    sprite.scale.setScalar(GLINT.size * this.overlayScale * (this.reducedMotion ? 1 : share));
  }

  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    await renderer.compileAsync(this.sprite(), camera, scene);
  }

  private sprite(): THREE.Sprite {
    this.material ??= new THREE.SpriteMaterial({ map: glintTexture(), depthWrite: false, toneMapped: false });
    const sprite = new THREE.Sprite(this.material);
    sprite.name = THING_GLINT_NAME;
    return sprite;
  }
}

/** A star of four thin rays round a bright middle, in a faint warm halo. */
function glintTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context !== null) {
    const at = 64;
    const halo = context.createRadialGradient(at, at, 0, at, at, 40);
    halo.addColorStop(0, 'rgba(255, 226, 150, 0.55)');
    halo.addColorStop(1, 'rgba(255, 210, 110, 0)');
    context.fillStyle = halo;
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = '#fffbe8';
    context.beginPath();
    for (let point = 0; point < 8; point += 1) {
      const angle = (point * Math.PI) / 4;
      const reach = point % 2 === 0 ? 62 : 8;
      context.lineTo(at + Math.sin(angle) * reach, at - Math.cos(angle) * reach);
    }
    context.closePath();
    context.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
