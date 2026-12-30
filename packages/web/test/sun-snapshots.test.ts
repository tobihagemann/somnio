import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SUN_SHADOW } from '@/scene/dayNightSun';
import { PORTRAIT_LAYERS } from '@/scene/portraits';
import {
  CAPTURE_LAYER,
  CAPTURE_MERGE_LAYER,
  MERGE_LAYERS,
  MOVING_SHADOW_LAYER,
  STATIC_SHADOW_LAYERS,
  SunSnapshots,
  nextCapture,
  outrunsSnapshots,
  snapshotCenter,
  snapshotTimes,
} from '@/scene/sunSnapshots';
import type { SnapshotKey } from '@/scene/sunSnapshots';
import { castDirection } from './helpers/fixedLights';
import { recordingRenderer } from './helpers/recordingRenderer';
import type { RecordingRenderer } from './helpers/recordingRenderer';

const UP = new THREE.Vector3(0, 1, 0);
const MORNING = new THREE.Vector3(1, 1, 0).normalize();
const LATER = new THREE.Vector3(1, 1.01, 0).normalize();
const EVEN_LATER = new THREE.Vector3(1, 1.02, 0).normalize();
const CENTER = new THREE.Vector3();

function key(direction: THREE.Vector3, center = CENTER, version = 0): SnapshotKey {
  return { direction, center, version };
}

/** The mask of a camera that draws exactly `layers`. */
function mask(...layers: number[]): number {
  return layers.reduce((bits, layer) => bits | (1 << layer), 0);
}

/** Snapshots in a scene of their own, as the world holds them, with a renderer that records each capture. */
function staged(): { snapshots: SunSnapshots; scene: THREE.Scene; renderer: RecordingRenderer } {
  const snapshots = new SunSnapshots();
  const scene = new THREE.Scene();
  scene.add(...snapshots.objects());
  return { snapshots, scene, renderer: recordingRenderer() };
}

/** Each sun's merge caster, which writes its snapshot into its map: the first sun's, then the second's. */
function merges(snapshots: SunSnapshots): THREE.Mesh[] {
  const helpers = snapshots.objects().find((object) => object.name === 'somnio-sun-snapshots')!;
  return [6, 7].map((layer) => helpers.children.find((child) => child.layers.isEnabled(layer)) as THREE.Mesh);
}

/** Whether each sun draws its snapshot into its map yet: its merge caster shows once the snapshot is whole. */
function merged(snapshots: SunSnapshots): boolean[] {
  return merges(snapshots).map((mesh) => mesh.visible);
}

/** The snapshot each sun's merge caster reads. */
function shown(snapshots: SunSnapshots): (THREE.Texture | null)[] {
  return merges(snapshots).map((mesh) => (mesh.customDepthMaterial as THREE.ShaderMaterial).uniforms.snapshot!.value as THREE.Texture | null);
}

/** Where a sun shines from. */
function from(sun: THREE.DirectionalLight): THREE.Vector3 {
  return sun.position.clone().sub(sun.target.position).normalize();
}

/** The frames one snapshot's capture takes, a part of the static casters each. */
const PARTS = STATIC_SHADOW_LAYERS.length;
/** What a capture taken whole draws. */
const WHOLE = mask(...STATIC_SHADOW_LAYERS);

/** Captures one snapshot, a part a frame. */
function captureOne(snapshots: SunSnapshots, scene: THREE.Scene, renderer: RecordingRenderer): void {
  for (let frame = 0; frame < PARTS; frame += 1) snapshots.capture(renderer, scene);
}

/** Captures both snapshots, enough for nothing more to be due. */
function settle(snapshots: SunSnapshots, scene: THREE.Scene, renderer: RecordingRenderer): void {
  captureOne(snapshots, scene, renderer);
  captureOne(snapshots, scene, renderer);
}

describe('the sun snapshots', () => {
  it('brackets a world time by the snapshots either side, and says how far it lies between them', () => {
    const interval = SUN_SHADOW.snapshotSeconds;
    expect(snapshotTimes(10 * interval)).toEqual({ earlier: 10 * interval, later: 11 * interval, fade: 0 });
    expect(snapshotTimes(10.25 * interval)).toEqual({ earlier: 10 * interval, later: 11 * interval, fade: 0.25 });
  });

  it('takes a snapshot every 4 real seconds, 96 seconds of the world', () => {
    expect(snapshotTimes(120)).toEqual({ earlier: 96, later: 192, fade: 0.25 });
  });

  it('centers the box on the whole step nearest the focus on every axis', () => {
    expect(snapshotCenter(new THREE.Vector3(6.5, 1.9, -9.9), new THREE.Vector3()).toArray()).toEqual([8, 0, -8]);
    expect(snapshotCenter(new THREE.Vector3(1.9, 2.1, 10.1), new THREE.Vector3()).toArray()).toEqual([0, 4, 12]);
  });

  it('captures nothing while the snapshots held are the ones wanted, as at night when the moon stands still', () => {
    expect(nextCapture([key(UP), key(UP)], [key(UP), key(UP)])).toEqual({ swap: false, capture: undefined });
  });

  it('turns the later snapshot into the earlier at its tick, and captures only the next', () => {
    expect(nextCapture([key(MORNING), key(LATER)], [key(LATER), key(EVEN_LATER)])).toEqual({ swap: true, capture: 1 });
  });

  it('turns the later snapshot into the earlier at its tick even when the static casters changed since, and captures it again', () => {
    expect(nextCapture([key(MORNING, CENTER, 5), key(LATER, CENTER, 5)], [key(LATER, CENTER, 6), key(EVEN_LATER, CENTER, 6)])).toEqual({
      swap: true,
      capture: 0,
    });
  });

  it('never swaps two snapshots taken from the same place, as at night, when only the static casters changed', () => {
    expect(nextCapture([key(UP, CENTER, 1), key(UP, CENTER, 1)], [key(UP, CENTER, 2), key(UP, CENTER, 2)])).toEqual({ swap: false, capture: 0 });
  });

  it('captures one snapshot at a time when both are stale, the earlier first', () => {
    const moved = new THREE.Vector3(4, 0, 0);
    expect(nextCapture([key(MORNING), key(LATER)], [key(MORNING, moved), key(LATER, moved)])).toEqual({ swap: false, capture: 0 });
    expect(nextCapture([key(MORNING, moved), key(LATER)], [key(MORNING, moved), key(LATER, moved)])).toEqual({ swap: false, capture: 1 });
    expect(nextCapture([key(MORNING), key(LATER)], [key(MORNING, CENTER, 1), key(LATER, CENTER, 1)])).toEqual({ swap: false, capture: 0 });
  });

  it('captures first the stale snapshot whose static casters are older, so the two take turns', () => {
    expect(nextCapture([key(MORNING, CENTER, 5), key(LATER, CENTER, 3)], [key(MORNING, CENTER, 6), key(LATER, CENTER, 6)])).toEqual({
      swap: false,
      capture: 1,
    });
    expect(nextCapture([key(MORNING, CENTER, 5), undefined], [key(MORNING, CENTER, 6), key(LATER, CENTER, 6)])).toEqual({ swap: false, capture: 1 });
  });

  it('shares no layer with a portrait, nor one shadow pass with another, and leaves layer 0 to the world', () => {
    const layers = [...Object.values(PORTRAIT_LAYERS), MOVING_SHADOW_LAYER, ...STATIC_SHADOW_LAYERS, ...MERGE_LAYERS, CAPTURE_LAYER, CAPTURE_MERGE_LAYER].sort(
      (a, b) => a - b,
    );
    expect(layers).toEqual([...new Set(layers)]);
    expect(layers[0]).toBeGreaterThan(0);
    expect(layers.at(-1)).toBeLessThan(32);
  });

  it('draws only the moving casters and its own merge caster into each sun’s map', () => {
    const { snapshots } = staged();
    expect(snapshots.suns.map((sun) => sun.shadow.camera.layers.mask)).toEqual([mask(5, 6), mask(5, 7)]);
  });

  it('captures a snapshot in four parts on four frames, through the capture light alone, and gives the renderer its target back', () => {
    const { snapshots, scene, renderer } = staged();
    const held = new THREE.WebGLRenderTarget(1, 1);
    renderer.setRenderTarget(held);
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    const [first, second] = shown(snapshots);
    const drawnInto = () => renderer.renders.at(-1)!.shadows[0]!.map!.depthTexture;
    /** What the merge caster of a capture brings into the part being drawn. */
    const broughtIn = () => {
      const helpers = snapshots.objects().find((object) => object.name === 'somnio-sun-snapshots')!;
      const merge = helpers.children.find((child) => child.layers.isEnabled(10)) as THREE.Mesh;
      return (merge.customDepthMaterial as THREE.ShaderMaterial).uniforms.snapshot!.value as THREE.Texture | null;
    };

    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(1);
    expect(renderer.renders[0]!.target).not.toBe(held);
    expect(renderer.getRenderTarget()).toBe(held);
    expect(renderer.renders[0]!.shadows).toHaveLength(1);
    expect(renderer.renders[0]!.shadows[0]!.layers).toBe(mask(4));

    for (const layer of STATIC_SHADOW_LAYERS.slice(1, -1)) {
      const soFar = drawnInto();
      expect([first, second]).not.toContain(soFar);
      snapshots.capture(renderer, scene);
      expect(renderer.renders.at(-1)!.shadows[0]!.layers).toBe(mask(layer, 10));
      expect(broughtIn()).toBe(soFar);
      expect(drawnInto()).not.toBe(soFar);
      expect(merged(snapshots)).toEqual([false, false]);
    }

    const soFar = drawnInto();
    expect([first, second]).not.toContain(soFar);
    snapshots.capture(renderer, scene);
    expect(renderer.renders.at(-1)!.shadows[0]!.layers).toBe(mask(STATIC_SHADOW_LAYERS.at(-1)!, 10));
    expect(broughtIn()).toBe(soFar);
    expect(drawnInto()).toBe(first);
    expect(merged(snapshots)).toEqual([true, false]);

    captureOne(snapshots, scene, renderer);
    expect(renderer.renders).toHaveLength(2 * PARTS);
    expect(drawnInto()).toBe(second);
    expect(merged(snapshots)).toEqual([true, true]);
    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(2 * PARTS);
  });

  it('hands the later snapshot to the first sun at its tick, and captures the next into the map it gave up', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    settle(snapshots, scene, renderer);
    const [first, second] = shown(snapshots);

    snapshots.want(LATER, EVEN_LATER, CENTER, 0, 1, new THREE.Color());
    snapshots.capture(renderer, scene);
    expect(shown(snapshots)).toEqual([second, first]);
    expect(castDirection(snapshots.suns[0])).toEqual(expect.objectContaining({ x: expect.closeTo(LATER.x, 9), y: expect.closeTo(LATER.y, 9) }));
    expect(renderer.renders).toHaveLength(2 * PARTS + 1);

    for (let part = 1; part < PARTS; part += 1) snapshots.capture(renderer, scene);
    expect(renderer.renders.at(-1)!.shadows[0]!.map!.depthTexture).toBe(first);
    expect(merged(snapshots)).toEqual([true, true]);
  });

  it('finishes a capture begun before the static casters changed, and captures them again behind it', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());

    snapshots.capture(renderer, scene);
    snapshots.markDirty();
    for (let part = 1; part < PARTS; part += 1) snapshots.capture(renderer, scene);
    expect(merged(snapshots)).toEqual([true, false]);
    settle(snapshots, scene, renderer);
    expect(renderer.renders).toHaveLength(3 * PARTS);
    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(3 * PARTS);
  });

  it('keeps both snapshots coming while the static casters change every frame, as while a sector builds', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    settle(snapshots, scene, renderer);
    const settled = renderer.renders.length;

    for (let frame = 0; frame < 4 * PARTS; frame += 1) {
      snapshots.markDirty();
      snapshots.capture(renderer, scene);
    }

    const finished = renderer.renders.slice(settled).filter((render) => render.shadows[0]!.layers === mask(STATIC_SHADOW_LAYERS.at(-1)!, 10));
    expect(finished.map((render) => render.shadows[0]!.map!.depthTexture)).toEqual([...shown(snapshots), ...shown(snapshots)]);
  });

  it('captures both snapshots whole at once after a change no frame may show, as a revealed space', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    settle(snapshots, scene, renderer);

    snapshots.markDirty(true);
    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(2 * PARTS + 2);
    expect(renderer.renders.slice(-2).map((render) => render.shadows[0]!.layers)).toEqual([WHOLE, WHOLE]);
    expect(renderer.renders.slice(-2).map((render) => render.shadows[0]!.map!.depthTexture)).toEqual(shown(snapshots));
    snapshots.markDirty();
    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(2 * PARTS + 3);
  });

  it('drops a capture under way when it captures whole, so the casters before the change never show', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    snapshots.capture(renderer, scene);

    snapshots.markDirty(true);
    snapshots.capture(renderer, scene);
    snapshots.capture(renderer, scene);
    expect(renderer.renders.slice(1).map((render) => render.shadows[0]!.layers)).toEqual([WHOLE, WHOLE]);
  });

  it('captures both snapshots whole again once a lost context is restored, since it lost their depth', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(UP, UP, CENTER, 0, 1, new THREE.Color());
    settle(snapshots, scene, renderer);

    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    snapshots.capture(renderer, scene);
    expect(renderer.renders.slice(2 * PARTS).map((render) => render.shadows[0]!.layers)).toEqual([WHOLE, WHOLE]);
    expect(merged(snapshots)).toEqual([true, true]);
  });

  it('lights the first sun alone and captures its snapshot whole each frame while it follows the clock', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.follow(MORNING, CENTER, 2, new THREE.Color());
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([2, 0]);

    expect(snapshots.capture(renderer, scene)).toBe(true);
    expect(renderer.renders.map((render) => render.shadows[0]!.layers)).toEqual([WHOLE]);
    expect(merged(snapshots)[0]).toBe(true);
    expect(snapshots.capture(renderer, scene)).toBe(false);
    snapshots.follow(LATER, CENTER, 2, new THREE.Color());
    snapshots.capture(renderer, scene);
    expect(renderer.renders).toHaveLength(2);

    snapshots.want(LATER, EVEN_LATER, CENTER, 0.5, 2, new THREE.Color());
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([2, 0]);
    captureOne(snapshots, scene, renderer);
    expect(renderer.renders).toHaveLength(2 + PARTS);
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([1, 1]);
  });

  it('keeps the light off a sun whose snapshot was taken from elsewhere, as after a long hide, until it is captured again', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0.5, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    snapshots.follow(UP, CENTER, 2, new THREE.Color());
    snapshots.capture(renderer, scene);

    snapshots.want(LATER, EVEN_LATER, CENTER, 0.5, 2, new THREE.Color());
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([2, 0]);
    captureOne(snapshots, scene, renderer);
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([0, 2]);
    captureOne(snapshots, scene, renderer);
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([1, 1]);
  });

  it('starts a capture over when the box re-centers again before its last part', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0.5, 2, new THREE.Color());
    settle(snapshots, scene, renderer);

    snapshots.want(MORNING, LATER, new THREE.Vector3(4, 0, 0), 0.5, 2, new THREE.Color());
    snapshots.capture(renderer, scene);
    snapshots.want(MORNING, LATER, new THREE.Vector3(8, 0, 0), 0.5, 2, new THREE.Color());
    snapshots.capture(renderer, scene);
    expect(renderer.renders.slice(2 * PARTS).map((render) => render.shadows[0]!.layers)).toEqual([mask(4), mask(4)]);
  });

  it('follows a clock running faster than twice the pace of the world however its frames are paced, and one gap of a whole span', () => {
    // A time-lapse, a little slower than the splash's: 15 world hours in 8 real seconds.
    const lapse = (15 * 3600) / 8;
    for (const hz of [60, 144, 240, 360]) expect(outrunsSnapshots(lapse / hz, 1 / hz)).toBe(true);
    expect(outrunsSnapshots(lapse * 0.003, 0.003)).toBe(true);
    // A world day each real hour: 24 world seconds a real one.
    expect(outrunsSnapshots(24 / 60, 1 / 60)).toBe(false);
    expect(outrunsSnapshots(48, 1)).toBe(false);
    expect(outrunsSnapshots(48.1, 1)).toBe(true);
    expect(outrunsSnapshots(72, 3)).toBe(false);
    expect(outrunsSnapshots(95.9, 95.9 / 24)).toBe(false);
    expect(outrunsSnapshots(96, 4)).toBe(true);
  });

  it('lets go a second snapshot whose static casters or center changed when it follows', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(UP, UP, CENTER, 0, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    snapshots.markDirty();
    snapshots.follow(UP, CENTER, 2, new THREE.Color());
    expect(merged(snapshots)).toEqual([true, false]);

    const moved = staged();
    moved.snapshots.want(UP, UP, CENTER, 0, 2, new THREE.Color());
    settle(moved.snapshots, moved.scene, moved.renderer);
    moved.snapshots.follow(UP, new THREE.Vector3(4, 0, 0), 2, new THREE.Color());
    expect(merged(moved.snapshots)).toEqual([true, false]);
  });

  it('captures nothing while it follows a direction that has not moved, as at night, and keeps the second snapshot', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(UP, UP, CENTER, 0, 2, new THREE.Color());
    settle(snapshots, scene, renderer);

    snapshots.follow(UP, CENTER, 2, new THREE.Color());
    snapshots.capture(renderer, scene);
    snapshots.want(UP, UP, CENTER, 0, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    expect(renderer.renders).toHaveLength(2 * PARTS);
    expect(merged(snapshots)).toEqual([true, true]);
  });

  it('listens for a restored context once, however many frames it captures', () => {
    const { snapshots, scene, renderer } = staged();
    const listen = vi.spyOn(renderer.domElement, 'addEventListener');
    snapshots.want(MORNING, LATER, CENTER, 0, 1, new THREE.Color());
    settle(snapshots, scene, renderer);

    expect(listen.mock.calls.filter(([type]) => type === 'webglcontextrestored')).toHaveLength(1);
  });

  it('keeps sharing the light while the box re-centers, since a snapshot taken round another center shows the same shadows', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0.5, 2, new THREE.Color());
    settle(snapshots, scene, renderer);

    const moved = new THREE.Vector3(4, 0, 0);
    for (let frame = 0; frame < 2 * PARTS; frame += 1) {
      snapshots.want(MORNING, LATER, moved, 0.5, 2, new THREE.Color());
      snapshots.capture(renderer, scene);
      expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([1, 1]);
    }
  });

  it('lights the scene from where the sun stands while each sun casts its shadow from its snapshot, as under a sun below the floor', () => {
    const { snapshots, scene, renderer } = staged();
    const low = new THREE.Vector3(1, 0.1, 0).normalize();
    snapshots.shine(low, 0.25);
    snapshots.want(MORNING, LATER, CENTER, 0.5, 2, new THREE.Color());
    settle(snapshots, scene, renderer);

    for (const sun of snapshots.suns) {
      expect(from(sun).distanceTo(low)).toBeLessThan(1e-9);
      expect(sun.shadow.intensity).toBe(0.25);
    }
    expect(castDirection(snapshots.suns[0]).distanceTo(MORNING)).toBeLessThan(1e-9);
    expect(castDirection(snapshots.suns[1]).distanceTo(LATER)).toBeLessThan(1e-9);
    // The capture's camera stands where the sun's does, so the snapshot's depth lines up with the map the sun samples.
    expect(renderer.renders.at(-1)!.shadows[0]!.from.toArray()).toEqual(snapshots.suns[1].shadow.camera.position.toArray());
  });

  it('shares the sun between its two lights by how far the fade has gone', () => {
    const { snapshots } = staged();
    snapshots.want(MORNING, LATER, CENTER, 0.25, 2, new THREE.Color());
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([1.5, 0.5]);
  });

  it('lights the first sun alone while both snapshots are wanted from one direction, as at night, and draws no map for the dark one', () => {
    const { snapshots, scene, renderer } = staged();
    snapshots.want(UP, UP, CENTER, 0.25, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([2, 0]);
    expect(snapshots.suns.map((sun) => sun.shadow.autoUpdate)).toEqual([true, false]);

    snapshots.want(MORNING, LATER, CENTER, 0.25, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    expect(snapshots.suns.map((sun) => sun.shadow.autoUpdate)).toEqual([true, true]);
  });

  it('draws a dark sun’s map once as it is made and once after a restored context, since three binds it to the lit materials all the same', () => {
    const { snapshots, scene, renderer } = staged();
    const camera = new THREE.PerspectiveCamera();
    const maps = () => renderer.renders.at(-1)!.shadows.map((shadow) => shadow.map);
    const both = snapshots.suns.map((sun) => sun.shadow.map);
    snapshots.want(UP, UP, CENTER, 0, 2, new THREE.Color());
    settle(snapshots, scene, renderer);
    expect(snapshots.suns.map((sun) => sun.intensity)).toEqual([2, 0]);

    renderer.render(scene, camera);
    expect(maps()).toEqual(both);
    renderer.render(scene, camera);
    expect(maps()).toEqual([both[0]]);

    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    snapshots.capture(renderer, scene);
    renderer.render(scene, camera);
    expect(maps()).toEqual(both);
    renderer.render(scene, camera);
    expect(maps()).toEqual([both[0]]);
  });
});
