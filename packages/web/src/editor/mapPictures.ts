import * as THREE from 'three';
import { rectCenter, sectorRect } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import type { Point } from '@somnio/core';
import { advance, settle, visitCommittedSectors } from './committedScene';
import type { UnseenScene } from './committedScene';
import { MAP_PICTURE_API_PREFIX } from './sectorName';

/** How many of a picture's pixels a meter takes. */
const PIXELS_PER_METER = { outdoor: 10, interior: 30 };
/** The scene is drawn at this many times the picture's size and scaled down, since a blade of grass is thinner than a pixel. */
const OVERSAMPLING = 4;
const PICTURE_QUALITY = 0.8;
/** Late in the morning, when the sun is bright and still gives everything a shadow. */
const PICTURE_WORLD_SECONDS = 10.5 * 60 * 60;
/** How high over the ground the camera hangs, clear of all that stands on it. */
const CAMERA_HEIGHT = 60;

/**
 * Takes the maps' picture of each committed sector named, or of every one, and has the dev server write it
 * into `SOMNIO_MAP_PICTURES_DIR` as `<Sector>.webp`: the sector by day with nobody in it, straight from
 * above, north up, its edges the picture's. It throws at the first sector whose picture is not whole or not
 * written, naming it (`visitCommittedSectors`), and that sector's older picture stays.
 */
export async function takeMapPictures(names?: readonly string[]): Promise<void> {
  await visitCommittedSectors(names, { aspect: 1, turfShare: 1 }, async (view, drawnIn) => writePicture(view.name, await takePicture(drawnIn, view)));
}

async function takePicture(drawnIn: UnseenScene, view: SectorView): Promise<Blob> {
  const { scene, renderer } = drawnIn;
  const rect = sectorRect(view);
  const { width, depth } = rect;
  const middle = rectCenter(rect);
  const scale = PIXELS_PER_METER[view.kind];
  const size = { width: Math.round(width * scale), height: Math.round(depth * scale) };
  renderer.setSize(size.width * OVERSAMPLING, size.height * OVERSAMPLING, false);
  scene.frameShot(middle, Math.max(width, depth) / 2);

  const camera = cameraAbove(middle, width, depth);
  await settle(drawnIn, () => {
    advance(drawnIn, PICTURE_WORLD_SECONDS);
    renderer.render(scene.scene, camera);
  });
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
