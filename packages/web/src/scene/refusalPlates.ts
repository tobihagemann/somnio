/**
 * The plates that say a refusal where the player looks: over a drop their full bag cannot take, at
 * the top of a doorway shut for the day, over a place the player cannot sit on, and over the player's
 * own head where their body has no room to pose or their Spirit is short of an ability. Each is a
 * dark plate like a name plaque, facing the camera as a plaque does. Each kind has one plate, so a
 * newer refusal of a kind moves it and starts its time again. A plate holds
 * `REFUSAL_PLATE.holdSeconds`, fading over the last `fadeSeconds` of them, and under reduced motion
 * holds whole until it goes. It draws through the world, after the drops' names, with their
 * material's settings, so it compiles no program of its own and adds no light.
 */
import * as THREE from 'three';
import type { Refusal } from '@/client/renderSurface';
import { t } from '@/i18n';
import { LOOT_LABEL_ORDER } from './lootMarkers';
import { footPlate, overlayMaterial, renderNamePlaque } from './overlayArt';

/** The name of the group the plates hang on. */
const REFUSAL_PLATES_NAME = 'somnio-refusal-plates';

/** The name each kind's plate's mesh carries. */
export const REFUSAL_PLATE_NAMES: Readonly<Record<Refusal['kind'], string>> = {
  bagFull: 'somnio-refusal-bag-full',
  doorClosed: 'somnio-refusal-door-closed',
  seatTaken: 'somnio-refusal-seat-taken',
  noRoom: 'somnio-refusal-no-room',
  noSpirit: 'somnio-refusal-no-spirit',
};

/** How long a plate shows, the last `fadeSeconds` of it fading, and how far above a drop's model on screen it stands, in meters. */
export const REFUSAL_PLATE = { holdSeconds: 1.8, fadeSeconds: 0.35, gap: 0.15 } as const;

const REFUSAL_PLATE_BACKGROUND = 'rgb(34, 34, 34)';
const REFUSAL_PLATE_INK = 'rgb(255, 255, 255)';

/** What each kind's plate says. */
function textOf(kind: Refusal['kind']): string {
  switch (kind) {
    case 'bagFull':
      return t('Bag full');
    case 'doorClosed':
      return t('Opens at night');
    case 'seatTaken':
      return t('Seat taken');
    case 'noRoom':
      return t('No room here');
    case 'noSpirit':
      return t('Not enough Spirit');
  }
}

interface Plate {
  /** Faces the camera and stands where the refusal is shown; the mesh inside it rests its foot on its origin. */
  container: THREE.Object3D;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  /** When it goes, on the clock `show` and `tick` are given, or `undefined` while it shows nothing. */
  goesAtMs: number | undefined;
}

export class RefusalPlates {
  readonly root = new THREE.Object3D();
  private readonly orientation: THREE.Quaternion;
  private readonly reducedMotion: boolean;
  /** Each kind's plate, made the first time the kind is shown. */
  private readonly plates = new Map<Refusal['kind'], Plate>();
  private overlayScale = 1;

  constructor(orientation: THREE.Quaternion, reducedMotion: boolean) {
    this.orientation = orientation;
    this.reducedMotion = reducedMotion;
    this.root.name = REFUSAL_PLATES_NAME;
  }

  /** Stands the kind's plate with its foot at `at`, from wherever it showed, and starts its time again at `nowMs`. */
  show(kind: Refusal['kind'], at: THREE.Vector3, nowMs: number): void {
    const plate = this.plateOf(kind);
    plate.container.position.copy(at);
    plate.container.visible = true;
    plate.mesh.material.opacity = 1;
    plate.goesAtMs = nowMs + REFUSAL_PLATE.holdSeconds * 1000;
  }

  /** Fades each plate over its last `REFUSAL_PLATE.fadeSeconds`, or holds it whole under reduced motion, and hides it once its time is up. */
  tick(nowMs: number): void {
    for (const plate of this.plates.values()) {
      if (plate.goesAtMs === undefined) continue;
      const left = (plate.goesAtMs - nowMs) / 1000;
      if (left <= 0) this.hide(plate);
      else plate.mesh.material.opacity = this.reducedMotion ? 1 : Math.min(1, left / REFUSAL_PLATE.fadeSeconds);
    }
  }

  clear(): void {
    for (const plate of this.plates.values()) this.hide(plate);
  }

  /** Draws each plate at this many times its size, as the plaques are. */
  setOverlayScale(scale: number): void {
    this.overlayScale = scale;
    for (const { container } of this.plates.values()) container.scale.setScalar(scale);
  }

  /** The kind's plate, made and drawn on the first show. */
  private plateOf(kind: Refusal['kind']): Plate {
    const shown = this.plates.get(kind);
    if (shown !== undefined) return shown;
    const { texture, geometry } = footPlate(renderNamePlaque(textOf(kind), REFUSAL_PLATE_BACKGROUND, true, REFUSAL_PLATE_INK));
    const material = overlayMaterial(texture);
    material.depthTest = false;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = REFUSAL_PLATE_NAMES[kind];
    mesh.renderOrder = LOOT_LABEL_ORDER + 1;
    const container = new THREE.Object3D();
    container.quaternion.copy(this.orientation);
    container.scale.setScalar(this.overlayScale);
    container.add(mesh);
    this.root.add(container);
    const made = { container, mesh, goesAtMs: undefined };
    this.plates.set(kind, made);
    return made;
  }

  private hide(plate: Plate): void {
    plate.container.visible = false;
    plate.goesAtMs = undefined;
  }
}
