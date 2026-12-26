/**
 * The smoke that rises off a smudge pot burning: a few soft puffs one after another, each swelling and
 * thinning as it climbs and leaning on the wind. A pot just lit sends its first puff up from the coals.
 * Every plume shares one set of materials, one to each puff in turn, so a plume costs a draw a puff and
 * no program of its own. Under reduced motion the puffs hang where they are.
 */
import * as THREE from 'three';

/** How many puffs a plume holds, how long one climbs, from what height and how far, in meters, how wide it is from first to last, how far the wind carries it, and how dense it is at its thickest. */
const PLUME = { puffs: 6, seconds: 5, from: 0.5, rise: 2.1, width: [0.45, 1.5], drift: 0.8, density: 1 } as const;

/** How dense a puff is along its climb: thickening quickly off the coals, then thinning to nothing. */
export function puffDensity(along: number): number {
  return PLUME.density * Math.min(1, along / 0.15) * (1 - along) ** 1.1;
}

export class Smoke {
  private readonly reducedMotion: boolean;
  private readonly hang: (object: THREE.Object3D) => void;
  private materials: THREE.SpriteMaterial[] | undefined;
  /** The plumes, by the node each rises off. */
  private readonly plumes = new Map<THREE.Object3D, { plume: THREE.Group; litAt: number }>();

  constructor(reducedMotion: boolean, hang: (object: THREE.Object3D) => void) {
    this.reducedMotion = reducedMotion;
    this.hang = hang;
  }

  /** Has the node smoke until it is forgotten, from the coals up if it is lit just now, at `litAt` on the clock, and as if it always had otherwise. */
  add(node: THREE.Object3D, litAt = -Infinity): void {
    const plume = new THREE.Group();
    for (const material of this.puffMaterials()) {
      const puff = new THREE.Sprite(material);
      this.hang(puff);
      plume.add(puff);
    }
    // The wind blows one way across the world, however the pot is turned.
    plume.rotation.y = -node.rotation.y;
    node.add(plume);
    this.plumes.set(node, { plume, litAt });
    this.pose(plume, Math.max(litAt, 0), litAt);
  }

  /** Lets go of the node's plume, if it has one, as the node is taken away. */
  forget(node: THREE.Object3D): void {
    this.plumes.get(node)?.plume.removeFromParent();
    this.plumes.delete(node);
  }

  clear(): void {
    for (const node of [...this.plumes.keys()]) this.forget(node);
  }

  tick(clock: number): void {
    if (this.plumes.size === 0) return;
    const at = this.reducedMotion ? 0 : clock;
    this.puffMaterials().forEach((material, index) => {
      material.opacity = puffDensity(alongOf(at, index));
    });
    if (!this.reducedMotion) for (const { plume, litAt } of this.plumes.values()) this.pose(plume, at, litAt);
  }

  private pose(plume: THREE.Group, clock: number, litAt: number): void {
    plume.children.forEach((puff, index) => {
      const along = alongOf(clock, index);
      // A puff already climbing as the pot was lit is not one of its own.
      puff.visible = this.reducedMotion || along * PLUME.seconds <= clock - litAt;
      const lean = PLUME.drift * along ** 1.6;
      puff.position.set(lean, PLUME.from + PLUME.rise * along, -lean / 2 + 0.06 * Math.sin(5 * along + index));
      puff.scale.setScalar(THREE.MathUtils.lerp(PLUME.width[0], PLUME.width[1], along));
    });
  }

  private puffMaterials(): THREE.SpriteMaterial[] {
    if (this.materials === undefined) {
      const map = puffTexture();
      this.materials = Array.from(
        { length: PLUME.puffs },
        () => new THREE.SpriteMaterial({ map, color: 0xd6d1c6, opacity: 0, depthWrite: false, toneMapped: false }),
      );
    }
    return this.materials;
  }
}

/** How far along its climb the puff `index` is, from 0 at the coals to 1. */
function alongOf(clock: number, index: number): number {
  return (clock / PLUME.seconds + index / PLUME.puffs) % 1;
}

/** A soft round puff, a little thicker to one side. */
function puffTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context !== null) {
    for (const [x, y, radius] of [
      [32, 32, 30],
      [26, 28, 18],
    ] as const) {
      const puff = context.createRadialGradient(x, y, 0, x, y, radius);
      puff.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
      puff.addColorStop(0.5, 'rgba(255, 255, 255, 0.28)');
      puff.addColorStop(1, 'rgba(255, 255, 255, 0)');
      context.fillStyle = puff;
      context.fillRect(0, 0, 64, 64);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
