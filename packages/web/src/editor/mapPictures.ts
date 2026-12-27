import * as THREE from 'three';
import { bundledModelRegistry, neighborSectors, rectCenter, sectorRect, sectorView, spaceIdOf } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import type { Point } from '@somnio/core';
import { HttpModelAssets } from '@/scene/modelAssets';
import { WorldScene, createWorldRenderer } from '@/scene/worldScene';
import { committedSectors } from '@/splash/sectors';
import { MAP_PICTURE_API_PREFIX } from './sectorName';

/** How many of a picture's pixels a meter takes. */
const PIXELS_PER_METER = { outdoor: 10, interior: 30 };
/** The scene is drawn at this many times the picture's size and scaled down, since a blade of grass is thinner than a pixel. */
const OVERSAMPLING = 4;
const PICTURE_QUALITY = 0.8;
/** Late in the morning, when the sun is bright and still gives everything a shadow. */
const PICTURE_WORLD_SECONDS = 10.5 * 60 * 60;
const TICK_SECONDS = 1 / 30;
/** How long a sector may take to settle, which on a busy machine is minutes rather than seconds. */
const SETTLE_LIMIT_MS = 180_000;
/** How high over the ground the camera hangs, clear of all that stands on it. */
const CAMERA_HEIGHT = 60;

/**
 * Takes the maps' picture of each committed sector named, or of every one, and has the dev server write it
 * into `SOMNIO_MAP_PICTURES_DIR` as `<Sector>.webp`: the sector by day with nobody in it, straight from
 * above, north up, its edges the picture's. It throws at the first sector whose picture is not whole or not
 * written, naming it, and that sector's older picture stays.
 */
export async function takeMapPictures(names: readonly string[] = committedSectors().map(({ name }) => name)): Promise<void> {
  const views = new Map(committedSectors().map((sector) => [sector.name, sectorView(sector)]));
  const asked = names.map((name) => {
    const view = views.get(name);
    if (view === undefined) throw new Error(`no committed sector is called "${name}"`);
    return view;
  });
  const registry = bundledModelRegistry();
  const renderer = createWorldRenderer(document.createElement('canvas'));
  try {
    const scene = new WorldScene(new HttpModelAssets(registry), registry, 1, true);
    // Nobody watches, so its loading work need not keep to a frame's budget.
    scene.unseen = true;
    scene.setDetail({ turfShare: 1, clouds: false });
    await scene.prewarm();
    for (const view of asked) {
      const space = { id: spaceIdOf(view), sectors: [...views.values()].filter((other) => spaceIdOf(other) === spaceIdOf(view)) };
      // The lands it touches are drawn round it as in play, so what stands on a border is whole over the two pictures and the grounds blend.
      const drawn = [view, ...neighborSectors(space, view.name)];
      for (const sector of drawn) scene.addSector(sector);
      try {
        await writePicture(view.name, await takePicture(scene, renderer, view));
      } catch (cause) {
        throw new Error(`the picture of "${view.name}" was not taken: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
      }
      for (const { name } of drawn) scene.removeSector(name);
    }
  } finally {
    renderer.dispose();
  }
}

async function takePicture(scene: WorldScene, renderer: THREE.WebGLRenderer, view: SectorView): Promise<Blob> {
  const rect = sectorRect(view);
  const { width, depth } = rect;
  const middle = rectCenter(rect);
  const scale = PIXELS_PER_METER[view.kind];
  const size = { width: Math.round(width * scale), height: Math.round(depth * scale) };
  renderer.setPixelRatio(1);
  renderer.setSize(size.width * OVERSAMPLING, size.height * OVERSAMPLING, false);
  scene.frameShot(middle, Math.max(width, depth) / 2);

  const camera = cameraAbove(middle, width, depth);
  const draw = (): void => {
    scene.setClock(PICTURE_WORLD_SECONDS);
    scene.tick(TICK_SECONDS);
    scene.drawCaptures(renderer);
    renderer.render(scene.scene, camera);
  };
  const startedMs = performance.now();
  while (!scene.isSettled()) {
    if (performance.now() - startedMs > SETTLE_LIMIT_MS) throw new Error('the scene did not settle');
    draw();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
  const placeholders = scene._placeholderObjectCount();
  if (placeholders > 0) throw new Error(`placements there or beside it without their model: ${placeholders}`);
  // The sun's shadows are captured over frames, and `isSettled` does not speak for them.
  scene.markStaticShadowsDirty(true);
  draw();
  // A renderer whose context is lost draws nothing and says nothing.
  if (renderer.getContext().isContextLost()) throw new Error('the browser lost the drawing context');
  return encoded(renderer.domElement, size);
}

/**
 * A camera straight above `middle`, north up. It hangs north of what it shows and has it below its own
 * middle, since the haze begins a little above the middle of a view and thickens upward.
 */
function cameraAbove(middle: Point, width: number, depth: number): THREE.OrthographicCamera {
  const north = depth;
  const camera = new THREE.OrthographicCamera(-width / 2, width / 2, depth / 2 - north, -depth / 2 - north, 0.1, 2 * CAMERA_HEIGHT);
  camera.up.set(0, 0, -1);
  camera.position.set(middle.x, CAMERA_HEIGHT, middle.z - north);
  camera.lookAt(middle.x, 0, middle.z - north);
  return camera;
}

async function encoded(drawn: HTMLCanvasElement, { width, height }: { width: number; height: number }): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(drawn, 0, 0, width, height);
  const picture = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', PICTURE_QUALITY));
  if (picture?.type !== 'image/webp') throw new Error('this browser writes no WebP');
  return picture;
}

async function writePicture(name: string, picture: Blob): Promise<void> {
  const response = await fetch(`${MAP_PICTURE_API_PREFIX}/${encodeURIComponent(name)}`, { method: 'PUT', body: picture });
  if (!response.ok) throw new Error(`the dev server did not write it: ${response.status}`);
}
