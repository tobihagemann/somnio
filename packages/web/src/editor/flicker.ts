import * as THREE from 'three';
import { clamp, sectorRect, underSky } from '@somnio/core';
import type { Point, Rect } from '@somnio/core';
import { cameraPosition, frustumBounds, worldMovement, ORTHO_RIG } from '@/scene/cameraRig';
import { SUN_SHADOW } from '@/scene/dayNightSun';
import { advance, nextFrame, settle, visitCommittedSectors } from './committedScene';
import type { UnseenScene } from './committedScene';

/** The drawing buffer of a view, and the vertical half-height it shows, the game's own zoom. */
const VIEW = { width: 1280, height: 896, scale: ORTHO_RIG.defaultScale } as const;
const PIXEL_METERS = (2 * VIEW.scale) / VIEW.height;
/** The hours whose suns a land is looked at by, a high one and a low one. A room's light and the moon stand still. */
const HOURS = [13, 8];

/**
 * The camera's far plane, in meters, four times the game's. It makes the steps of the depth buffer four times as
 * coarse, a tenth of a millimeter, so two faces that change hands at some places of the game's camera do at every one.
 */
const FAR_CLIP = 4 * ORTHO_RIG.farClip;
/**
 * Camera moves that leave a steady picture as it was but for its place: by whole pixels across and down, and toward
 * the viewer and with another far plane, in meters, which change nothing but how the depths round. A move by an odd
 * number of pixels would change the pairs a shader takes its derivatives over, and with them the edges of what pours.
 */
const STILL_MOVES: readonly CameraMove[] = Array.from({ length: 16 }, (_, k) => ({
  across: 4 * (((k * 7) % 16) - 8),
  down: 4 * (((k * 5) % 11) - 5),
  along: 0.0071 * (k + 1) ** 1.8,
  far: FAR_CLIP * (1 + 0.0137 * k),
}));
const AT_REST: CameraMove = { across: 0, down: 0, along: 0, far: FAR_CLIP };
/** Camera moves by part of a pixel, spread evenly over one. */
const PART_MOVES: readonly CameraMove[] = Array.from({ length: 16 }, (_, k) => ({ across: ((k * 5) % 16) / 16, down: k / 16, along: 0, far: FAR_CLIP }));
/** How many snapshots of the sun are looked at in a row. */
const SUN_STEPS = 8;

/** The side, in pixels, of the squares that marked pixels are counted in. */
const SQUARE = 32;
/**
 * How far a channel (0 to 255) has to jump for its pixel to be marked, and how many marked pixels a square needs to be
 * told. For `depth` the jump is between two pictures that ought to be the same, for `part` past all that lies beside the
 * pixel, and for `sun` between two suns.
 */
const LIMITS = {
  depth: { jump: 12, pixels: 6 },
  // A petal, a stalk, or a stitch marks up to twenty. A floor's or a bench's seams mark more.
  part: { jump: 56, pixels: 24 },
  // A face that shadows itself does so faintly, by about ten, and all over: with `SUN_SHADOW.normalBias` at 0.02 such
  // squares mark up to 870. The shadows of wheat and dry grass that pass mark up to 370.
  sun: { jump: 5, pixels: 512 },
};
/** How many times over its own reach a pixel's light has to go up and down as the sun steps on. A shadow that passes takes it once or twice. */
const SUN_SWINGS = 3;

/** The pixels along a view's edges that are not judged, since a move shows what lies past them. */
const MARGIN = 32;

interface CameraMove {
  across: number;
  down: number;
  along: number;
  far: number;
}

export interface Flicker {
  sector: string;
  /**
   * What makes it flicker: `depth`, two faces at one distance from the camera, `part`, something thinner than a
   * pixel, or `sun`, a face that falls in and out of shadow as the sun steps on.
   */
  kind: keyof typeof LIMITS;
  /** Pixels marked at the game's own zoom, in one square of the screen. */
  pixels: number;
  /** Where on the ground the square's middle lies. */
  at: Point;
  /** What is drawn there, the nearest first, each with how far behind the first it lies, in millimeters. */
  faces: string[];
  /** The place enlarged, and beside it the same with the marked pixels red, as a data URL. */
  picture: string;
}

type Found = Omit<Flicker, 'sector'>;

/**
 * Looks for what flickers in each committed sector named, or in every one, in the game's own renderer: it covers a
 * sector with views, moves the camera and the sun by little, and marks the pixels that jump where a steady picture
 * would not. `tell` is called with each find. It throws at the first sector that does not settle whole, naming it
 * (`visitCommittedSectors`).
 */
export async function findFlicker(tell: (found: Flicker) => void, names?: readonly string[]): Promise<void> {
  // The turf's blades are thinner than a pixel, and stand over what is looked for.
  await visitCommittedSectors(names, { aspect: VIEW.width / VIEW.height, turfShare: 0 }, async (view, drawnIn) => {
    drawnIn.renderer.setSize(VIEW.width, VIEW.height, false);
    const eye = new Eye(drawnIn);
    for (const focus of viewsOver(sectorRect(view))) {
      for (const found of await eye.look(focus, underSky(view))) tell({ sector: view.name, ...found });
    }
  });
}

/** The points a camera looks at one after another to show all that stands on a rect, up to a tall wall's height. */
function viewsOver(rect: Rect): Point[] {
  const corners = [0, 1].flatMap((east) => [0, 1].map((south) => ({ x: rect.x + east * rect.width, z: rect.z + south * rect.depth })));
  const right = worldMovement(1, 0);
  const down = worldMovement(0, 1);
  const spread = (axis: { dx: number; dz: number }, step: number, before: number): number[] => {
    const along = corners.map(({ x, z }) => x * axis.dx + z * axis.dz);
    const first = Math.min(...along) - before;
    const length = Math.max(...along) - first;
    const count = Math.ceil(length / step);
    return Array.from({ length: count }, (_, k) => first + (length * (k + 0.5)) / count);
  };
  // A meter down the ground is seen foreshortened by the pitch, and a wall behind it rises over it.
  const pitch = Math.sin(THREE.MathUtils.degToRad(ORTHO_RIG.pitchDegrees));
  const across = spread(right, (VIEW.width - 2 * MARGIN) * PIXEL_METERS, 0);
  return spread(down, ((VIEW.height - 2 * MARGIN) * PIXEL_METERS) / pitch, 2).flatMap((z) =>
    across.map((x) => ({ x: right.dx * x + down.dx * z, z: right.dz * x + down.dz * z })),
  );
}

/** One view of a settled scene, drawn again and again with the camera or the sun moved by little. */
class Eye {
  private readonly camera = new THREE.OrthographicCamera();
  private focus: Point = { x: 0, z: 0 };
  private worldSeconds = 0;
  private readonly drawnIn: UnseenScene;

  constructor(drawnIn: UnseenScene) {
    this.drawnIn = drawnIn;
  }

  async look(focus: Point, openAir: boolean): Promise<Found[]> {
    await this.settle(focus, HOURS[0]!);
    const still = this.drawn();
    const found = [...this.patches('depth', still, await this.unlikeWhenMoved(still)), ...this.patches('part', still, await this.unlikeInParts())];
    if (!openAir) return found;
    found.push(...this.patches('sun', still, await this.swingingWithTheSun()));
    await this.settle(focus, HOURS[1]!);
    return [...found, ...this.patches('sun', this.drawn(), await this.swingingWithTheSun())];
  }

  private async settle(focus: Point, hour: number): Promise<void> {
    this.focus = focus;
    this.worldSeconds = hour * 60 * 60;
    this.drawnIn.scene.frameShot(focus, VIEW.scale);
    await settle(this.drawnIn, () => this.step());
  }

  private step(): void {
    advance(this.drawnIn, this.worldSeconds);
    this.draw();
  }

  private aim({ across, down, along, far }: CameraMove): void {
    const { camera } = this;
    const at = cameraPosition({ x: this.focus.x, y: 0, z: this.focus.z });
    Object.assign(camera, frustumBounds(VIEW.scale, VIEW.width / VIEW.height), { near: ORTHO_RIG.nearClip, far });
    camera.updateProjectionMatrix();
    camera.position.set(at.x, at.y, at.z);
    camera.lookAt(this.focus.x, 0, this.focus.z);
    camera.translateX(across * PIXEL_METERS);
    camera.translateY(-down * PIXEL_METERS);
    camera.translateZ(along);
    camera.updateMatrixWorld(true);
  }

  private draw(move = AT_REST): void {
    const { scene, renderer } = this.drawnIn;
    this.aim(move);
    // Between two pictures the world's clock runs on, and with it the shadows. So does the editor's own scene, with whose
    // water this one's shares a clock.
    scene.setClock(this.worldSeconds);
    scene.tick(0);
    renderer.render(scene.scene, this.camera);
  }

  /** The view as RGBA bytes, its lowest row first. */
  private drawn(move = AT_REST): Uint8Array {
    this.draw(move);
    const gl = this.drawnIn.renderer.getContext();
    const bytes = new Uint8Array(VIEW.width * VIEW.height * 4);
    gl.readPixels(0, 0, VIEW.width, VIEW.height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    return bytes;
  }

  private async unlikeWhenMoved(still: Uint8Array): Promise<Uint8Array> {
    const marked = new Uint8Array(VIEW.width * VIEW.height);
    for (const move of STILL_MOVES) {
      await nextFrame();
      const moved = this.drawn(move);
      forEachPixel((pixel, x, y) => {
        // Rows run upward, so what the camera moves down for climbs.
        if (apart(still, pixel, moved, (y + move.down) * VIEW.width + x - move.across) > LIMITS.depth.jump) marked[pixel] = 1;
      });
    }
    return withoutLines(marked);
  }

  private async unlikeInParts(): Promise<Uint8Array> {
    const pictures: Uint8Array[] = [];
    for (const move of PART_MOVES) {
      await nextFrame();
      pictures.push(this.drawn(move));
    }
    const mean = new Uint8Array(pictures[0]!.length);
    for (let k = 0; k < mean.length; k += 1) mean[k] = pictures.reduce((sum, picture) => sum + picture[k]!, 0) / pictures.length;
    const jumps = new Uint8Array(VIEW.width * VIEW.height);
    forEachPixel((pixel) => {
      for (let channel = 0; channel < 3; channel += 1) {
        let low = 255;
        let high = 0;
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const beside = mean[(pixel + dy * VIEW.width + dx) * 4 + channel]!;
            low = Math.min(low, beside);
            high = Math.max(high, beside);
          }
        }
        for (const picture of pictures) {
          const drawn = picture[pixel * 4 + channel]!;
          if (drawn < low - LIMITS.part.jump || drawn > high + LIMITS.part.jump) jumps[pixel] = 1;
        }
      }
    });
    return jumps;
  }

  private async swingingWithTheSun(): Promise<Uint8Array> {
    const start = this.worldSeconds;
    const greens: Uint8Array[] = [];
    for (let step = 0; step < SUN_STEPS; step += 1) {
      await nextFrame();
      this.worldSeconds = start + step * SUN_SHADOW.snapshotSeconds;
      this.step();
      this.drawnIn.scene.markStaticShadowsDirty(true);
      this.step();
      const picture = this.drawn();
      greens.push(Uint8Array.from({ length: VIEW.width * VIEW.height }, (_, pixel) => picture[pixel * 4 + 1]!));
    }
    this.worldSeconds = start;
    const marked = new Uint8Array(VIEW.width * VIEW.height);
    forEachPixel((pixel) => {
      let low = 255;
      let high = 0;
      let way = 0;
      for (let step = 0; step < SUN_STEPS; step += 1) {
        const green = greens[step]![pixel]!;
        low = Math.min(low, green);
        high = Math.max(high, green);
        if (step > 0) way += Math.abs(green - greens[step - 1]![pixel]!);
      }
      if (high - low > LIMITS.sun.jump && way > SUN_SWINGS * (high - low)) marked[pixel] = 1;
    });
    return marked;
  }

  private patches(kind: Flicker['kind'], still: Uint8Array, marked: Uint8Array): Found[] {
    this.aim(AT_REST);
    const squares = new Map<number, number[]>();
    marked.forEach((mark, pixel) => {
      if (mark === 0) return;
      const square = Math.floor(Math.floor(pixel / VIEW.width) / SQUARE) * VIEW.width + Math.floor((pixel % VIEW.width) / SQUARE);
      const known = squares.get(square);
      if (known === undefined) squares.set(square, [pixel]);
      else known.push(pixel);
    });
    return [...squares.values()]
      .filter((pixels) => pixels.length >= LIMITS[kind].pixels)
      .map((pixels) => {
        const middle = pixels[Math.floor(pixels.length / 2)]!;
        const x = middle % VIEW.width;
        const y = Math.floor(middle / VIEW.width);
        const { at, faces } = this.under(x, y);
        return { kind, pixels: pixels.length, at, faces, picture: enlarged(still, marked, x, y) };
      });
  }

  /** What the ray through a pixel of the camera as it is aimed meets, and where on the ground it ends. */
  private under(x: number, y: number): { at: Point; faces: string[] } {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((2 * (x + 0.5)) / VIEW.width - 1, (2 * (y + 0.5)) / VIEW.height - 1), this.camera);
    const ground = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0)), new THREE.Vector3())!;
    ray.layers.enableAll();
    const hits = ray.intersectObject(this.drawnIn.scene.scene).filter(({ object }) => object.visible);
    const faces = hits.slice(0, 3).map(({ object, distance }) => `${object.name || object.type} ${((distance - hits[0]!.distance) * 1000).toFixed(2)}`);
    return { at: { x: ground.x, z: ground.z }, faces };
  }
}

function forEachPixel(visit: (pixel: number, x: number, y: number) => void): void {
  for (let y = MARGIN; y < VIEW.height - MARGIN; y += 1) for (let x = MARGIN; x < VIEW.width - MARGIN; x += 1) visit(y * VIEW.width + x, x, y);
}

function apart(one: Uint8Array, pixel: number, two: Uint8Array, other: number): number {
  let most = 0;
  for (let channel = 0; channel < 3; channel += 1) most = Math.max(most, Math.abs(one[pixel * 4 + channel]! - two[other * 4 + channel]!));
  return most;
}

/**
 * The marks but for the lines one pixel wide. An edge that stands right on a row of pixels takes it or leaves it by a
 * rounding, which a camera at rest shows and one that moves does not.
 */
function withoutLines(marked: Uint8Array): Uint8Array {
  const kept = new Uint8Array(marked.length);
  forEachPixel((pixel) => {
    let near = 0;
    for (const row of [-VIEW.width, 0, VIEW.width]) for (const column of [-1, 0, 1]) near += marked[pixel + row + column]!;
    if (marked[pixel] === 1 && near > 3) kept[pixel] = 1;
  });
  return kept;
}

/** The square round a pixel, moved to lie inside the picture, enlarged, as drawn and with what is marked in red. */
function enlarged(picture: Uint8Array, marked: Uint8Array, x: number, y: number): string {
  const side = 96;
  const zoom = 4;
  const small = new OffscreenCanvas(2 * side, side);
  const pixels = new ImageData(2 * side, side);
  const left = clamp(x - side / 2, 0, VIEW.width - side);
  const top = clamp(y + side / 2, side - 1, VIEW.height - 1);
  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const from = (top - row) * VIEW.width + left + column;
      for (const [half, red] of [
        [0, false],
        [side, marked[from] === 1],
      ] as const) {
        const color = red ? [255, 0, 0] : [0, 1, 2].map((channel) => picture[from * 4 + channel]!);
        pixels.data.set([...color, 255], (row * 2 * side + half + column) * 4);
      }
    }
  }
  small.getContext('2d')!.putImageData(pixels, 0, 0);
  const canvas = document.createElement('canvas');
  canvas.width = 2 * side * zoom;
  canvas.height = side * zoom;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingEnabled = false;
  context.drawImage(small, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}
