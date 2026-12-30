import type * as THREE from 'three';
import { bundledModelRegistry, neighborSectors, sectorView, spaceIdOf } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { HttpModelAssets } from '@/scene/modelAssets';
import { WorldScene, createWorldRenderer } from '@/scene/worldScene';
import { committedSectors } from '@/splash/sectors';

const TICK_SECONDS = 1 / 30;
/** How long a scene may take to settle, which on a busy machine is minutes rather than seconds. */
const SETTLE_LIMIT_MS = 180_000;
/** How many frames the shadows take to stand still once the scene has settled. */
const SHADOW_STEPS = 12;

/** A scene nobody watches, and what draws it. */
export interface UnseenScene {
  scene: WorldScene;
  renderer: THREE.WebGLRenderer;
}

/**
 * Has each committed sector named visited, or every one, one after another in the game's own renderer. The lands it
 * touches are drawn round it as in play, so what stands on a border is whole and the grounds blend. It throws before the
 * first for a name no sector has, and at the first whose visit fails, naming it.
 */
export async function visitCommittedSectors(
  names: readonly string[] | undefined,
  { aspect, turfShare }: { aspect: number; turfShare: number },
  visit: (view: SectorView, drawnIn: UnseenScene) => Promise<void>,
): Promise<void> {
  const views = new Map(committedSectors().map((sector) => [sector.name, sectorView(sector)]));
  const asked = (names ?? [...views.keys()]).map((name) => {
    const view = views.get(name);
    if (view === undefined) throw new Error(`no committed sector is called "${name}"`);
    return view;
  });
  const registry = bundledModelRegistry();
  const renderer = createWorldRenderer(document.createElement('canvas'));
  try {
    renderer.setPixelRatio(1);
    const scene = new WorldScene(new HttpModelAssets(registry), registry, aspect, true);
    // Nobody watches, so its loading work need not keep to a frame's budget.
    scene.unseen = true;
    scene.setDetail({ turfShare, clouds: false });
    await scene.prewarm();
    for (const view of asked) {
      const space = { id: spaceIdOf(view), sectors: [...views.values()].filter((other) => spaceIdOf(other) === spaceIdOf(view)) };
      const drawn = [view, ...neighborSectors(space, view.name)];
      for (const sector of drawn) scene.addSector(sector);
      try {
        await visit(view, { scene, renderer });
      } catch (cause) {
        throw new Error(`"${view.name}" was not finished: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
      }
      for (const { name } of drawn) scene.removeSector(name);
    }
  } finally {
    renderer.dispose();
  }
}

/** Moves the scene on by a tick at the hour, with the maps its next render reads. */
export function advance({ scene, renderer }: UnseenScene, worldSeconds: number): void {
  scene.setClock(worldSeconds);
  scene.tick(TICK_SECONDS);
  scene.drawCaptures(renderer);
}

/**
 * Runs `step`, which moves the scene on and draws it, until all in view is whole and its shadows stand still, and throws
 * where that does not come. It ends on a step, whose drawing the canvas holds until the next frame.
 */
export async function settle({ scene, renderer }: UnseenScene, step: () => void): Promise<void> {
  const startedMs = performance.now();
  // A scene just framed anew says what it held before until it has moved on once.
  step();
  while (!scene.isSettled()) {
    if (performance.now() - startedMs > SETTLE_LIMIT_MS) throw new Error('the scene did not settle');
    await nextFrame();
    step();
  }
  const placeholders = scene._placeholderObjectCount();
  if (placeholders > 0) throw new Error(`placements there or beside it without their model: ${placeholders}`);
  // The sun's shadows are captured over frames, and `isSettled` does not speak for them.
  scene.markStaticShadowsDirty(true);
  for (let frame = 0; frame < SHADOW_STEPS; frame += 1) {
    await nextFrame();
    step();
  }
  // A renderer whose context is lost draws nothing and says nothing.
  if (renderer.getContext().isContextLost()) throw new Error('the browser lost the drawing context');
}

/** Lets the page answer between two pictures. */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
