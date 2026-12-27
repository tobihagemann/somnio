/**
 * The marks over the carriers with a quest for the player, an NPC or a fixture, by its carrier id:
 * a gold ! over one who gives a quest they may take on, a gold ? over one a quest of theirs is ready
 * to be turned in at, the same in blue for a bounty, and a gray ? over one a quest or bounty of theirs
 * not finished yet is turned in at. A mark hangs on an NPC's body node beside its model holder, never
 * in it, so no portrait shows it, or on a fixture's anchor, and faces the camera as a nameplate does, a
 * gap above the head or the model's top. The marks come from a pool of fixed size, and a carrier past
 * it shows none. They draw with one of five materials, compiled in the scene's prewarm, and add no
 * light. Their pictures come from the asset pack, loaded in the prewarm too, and a mark shows nothing
 * until its own is in.
 */
import * as THREE from 'three';
import type { QuestMarker } from '@somnio/core';
import { cssColor, footPlate, overlayMaterial } from './overlayArt';

/** The name every mark's mesh carries. */
export const QUEST_MARKER_NAME = 'somnio-quest-marker';

/** How many carriers in view show a mark at once. */
export const QUEST_MARKER_POOL_SIZE = 8;

/** The gold of the marks' pictures, in which the HUD says a quest to take on or to turn in. */
export const QUEST_MARKER_GOLD = 0xf4ad3e;

/** The blue a bounty to take on or to turn in is marked in: lighter and greener than a rare item's. */
const BOUNTY_MARKER_BLUE = 0x5ccfff;

/** The muted gray the HUD marks a quest not finished yet in. */
export const QUEST_MARKER_GRAY = 0xb8b8b8;

/** The marks that are a quest's. A bounty has marks of its own but for `inProgress`, which the two share. */
export type QuestOwnMarker = Exclude<QuestMarker, 'bountyOffer' | 'bountyTurnIn'>;

/** The picture of each quest's mark, `colorless` for one drawn in gray. */
export const QUEST_MARKER_PICTURES: Readonly<Record<QuestOwnMarker, { url: string; colorless: boolean }>> = {
  offer: { url: '/assets/UI/Kit/quest-offer.png', colorless: false },
  turnIn: { url: '/assets/UI/Kit/quest-ready.png', colorless: false },
  inProgress: { url: '/assets/UI/Kit/quest-ready.png', colorless: true },
};

/** Every mark's picture of the pack's, and what recolors it: a bounty's is the quest's in its blue. */
export const QUEST_MARKS: Readonly<Record<QuestMarker, { url: string; recolor?: readonly ['hue' | 'saturation', string] }>> = {
  offer: { url: QUEST_MARKER_PICTURES.offer.url },
  turnIn: { url: QUEST_MARKER_PICTURES.turnIn.url },
  bountyOffer: { url: QUEST_MARKER_PICTURES.offer.url, recolor: ['hue', cssColor(BOUNTY_MARKER_BLUE)] },
  bountyTurnIn: { url: QUEST_MARKER_PICTURES.turnIn.url, recolor: ['hue', cssColor(BOUNTY_MARKER_BLUE)] },
  inProgress: { url: QUEST_MARKER_PICTURES.inProgress.url, recolor: ['saturation', '#808080'] },
};

/** How large a picture is, and how many overlay pixels a mark is drawn across. */
const PICTURE_SIZE = { file: 128, drawn: 35 } as const;

/** How far above the top of the head a mark's foot stands, in meters. */
const HEAD_GAP = 0.2;

interface Mark {
  /** Faces the camera and stands over the head; the mesh inside it rests its foot on its origin. */
  container: THREE.Object3D;
  mesh: THREE.Mesh;
}

/** What each mark is drawn with. */
type MarkArt = Record<QuestMarker, { canvas: HTMLCanvasElement; material: THREE.MeshBasicMaterial; geometry: THREE.PlaneGeometry }>;

export class QuestMarkers {
  private readonly orientation: THREE.Quaternion;
  /** Has a mark draw over the see-through spots (`FadeOccluders.hang`). */
  private readonly hang: (object: THREE.Object3D) => void;
  /** Made on first need, so a scene that never shows, measures, or compiles a mark makes none. */
  private drawn: MarkArt | undefined;
  private picturesAsked = false;
  private readonly pool: Mark[] = [];
  /** The mark each carrier shows, and which, by its carrier id. */
  private readonly worn = new Map<string, { mark: Mark; marker: QuestMarker }>();
  private overlayScale = 1;

  constructor(orientation: THREE.Quaternion, hang: (object: THREE.Object3D) => void) {
    this.orientation = orientation;
    this.hang = hang;
  }

  /** Hangs the mark on `node`, an NPC's body node or a fixture's anchor, or takes the carrier's mark away for none. */
  show(carrierId: string, node: THREE.Object3D, marker: QuestMarker | undefined): void {
    if (marker === undefined) {
      this.forget(carrierId);
      return;
    }
    const mark = this.worn.get(carrierId)?.mark ?? this.free();
    if (mark === undefined) return;
    this.worn.set(carrierId, { mark, marker });
    mark.mesh.material = this.art[marker].material;
    mark.mesh.geometry = this.art[marker].geometry;
    if (mark.container.parent !== node) node.add(mark.container);
  }

  /** The mark the carrier shows, if any. */
  markerOf(carrierId: string): QuestMarker | undefined {
    return this.worn.get(carrierId)?.marker;
  }

  /** Takes the carrier's mark off and gives it back to the pool. */
  forget(carrierId: string): void {
    this.worn.get(carrierId)?.mark.container.removeFromParent();
    this.worn.delete(carrierId);
  }

  clear(): void {
    for (const carrierId of [...this.worn.keys()]) this.forget(carrierId);
  }

  /** Draws each mark at this many times its size, as the plaques are. */
  setOverlayScale(scale: number): void {
    this.overlayScale = scale;
    for (const { container } of this.pool) container.scale.setScalar(scale);
  }

  /**
   * How far the tallest and widest mark reaches past the top of what carries it, as drawn now: `up`
   * meters of gap above the top, then `tall` meters of mark facing the camera, and `across` meters to
   * either side of its middle.
   */
  reach(): { up: number; tall: number; across: number } {
    const sizes = Object.values(this.art).map(({ geometry }) => geometry.parameters);
    return {
      up: HEAD_GAP,
      tall: Math.max(...sizes.map(({ height }) => height)) * this.overlayScale,
      across: (Math.max(...sizes.map(({ width }) => width)) / 2) * this.overlayScale,
    };
  }

  /** Stands each mark a gap above its carrier, as tall as `headHeight` says it stands. */
  place(headHeight: (carrierId: string) => number | undefined): void {
    for (const [carrierId, { mark }] of this.worn) mark.container.position.y = (headHeight(carrierId) ?? 0) + HEAD_GAP;
  }

  /** Asks for the marks' pictures once. Each shows on its marks as it comes in, and one that fails leaves them empty. */
  loadPictures(): void {
    if (this.picturesAsked) return;
    this.picturesAsked = true;
    const loader = new THREE.ImageLoader();
    const pictures = new Map<string, Promise<HTMLImageElement>>();
    const pictureAt = (url: string): Promise<HTMLImageElement> => {
      const asked = pictures.get(url) ?? loader.loadAsync(url);
      pictures.set(url, asked);
      return asked;
    };
    for (const marker of Object.keys(QUEST_MARKS) as QuestMarker[]) {
      const { url, recolor } = QUEST_MARKS[marker];
      const { canvas, material } = this.art[marker];
      pictureAt(url)
        .then((glyph) => {
          const context = canvas.getContext('2d');
          if (context === null) return;
          context.drawImage(recolor === undefined ? glyph : recolored(glyph, ...recolor), 0, 0, canvas.width, canvas.height);
          material.map!.needsUpdate = true;
        })
        .catch((error: unknown) => console.error(`quest mark "${marker}" has no picture`, error));
    }
  }

  /** Compiles the marks' program, so the first giver in view compiles nothing. */
  async compile(renderer: Pick<THREE.WebGLRenderer, 'compileAsync'>, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const group = new THREE.Group();
    group.add(...Object.values(this.art).map(({ material, geometry }) => new THREE.Mesh(geometry, material)));
    await renderer.compileAsync(group, camera, scene);
  }

  private get art(): MarkArt {
    this.drawn ??= { offer: markArt(), turnIn: markArt(), bountyOffer: markArt(), bountyTurnIn: markArt(), inProgress: markArt() };
    return this.drawn;
  }

  /** A mark of the pool no carrier shows, made while the pool can grow. */
  private free(): Mark | undefined {
    const worn = new Set([...this.worn.values()].map(({ mark }) => mark));
    const spare = this.pool.find((mark) => !worn.has(mark));
    if (spare !== undefined || this.pool.length >= QUEST_MARKER_POOL_SIZE) return spare;
    const container = new THREE.Object3D();
    container.quaternion.copy(this.orientation);
    container.scale.setScalar(this.overlayScale);
    const mesh = new THREE.Mesh(this.art.offer.geometry, this.art.offer.material);
    mesh.name = QUEST_MARKER_NAME;
    this.hang(mesh);
    container.add(mesh);
    const mark = { container, mesh };
    this.pool.push(mark);
    return mark;
  }
}

/** An empty canvas as large as a picture, its material, and the plane a mark is drawn on with its foot on the origin. */
function markArt(): MarkArt[QuestMarker] {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_SIZE.file;
  canvas.height = PICTURE_SIZE.file;
  const { texture, geometry } = footPlate({ canvas, widthPixels: PICTURE_SIZE.drawn, heightPixels: PICTURE_SIZE.drawn });
  return { canvas, material: overlayMaterial(texture), geometry };
}

/** The picture with `color` blended over it by its `blend`, its lights and darks kept. A blend rather than a canvas `filter`, which Safari lacks. */
export function recolored(picture: HTMLImageElement, blend: 'hue' | 'saturation', color: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_SIZE.file;
  canvas.height = PICTURE_SIZE.file;
  const context = canvas.getContext('2d');
  if (context === null) return canvas;
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = blend;
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}
