import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FadeOccluders } from '@/scene/fadeOccluders';
import { HttpModelAssets } from '@/scene/modelAssets';
import { drawWindows } from '@/scene/modelWindows';
import { WorldScene } from '@/scene/worldScene';
import { TEST_REGISTRY } from '../../core/test/support/worldFixture.ts';
import { propsToStream, stubModelAssets } from './helpers/modelAssets';

type Wall = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

/** A house of a wall and a pane of glass in it, as the pack names them. */
function house(): THREE.Group {
  const model = new THREE.Group();
  for (const name of ['HouseClay', 'Window']) model.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ name })));
  return model;
}

const meshes = (model: THREE.Object3D): [wall: Wall, pane: Wall] => model.children as [Wall, Wall];

/** How the pane glows in a world that stands at a fractional hour of the day. */
function glowAt(hour: number, { material }: Wall): THREE.Color {
  const scene = new WorldScene(
    stubModelAssets(),
    TEST_REGISTRY,
    1,
    false,
    () => 0,
    undefined,
    undefined,
    () => 0,
  );
  scene.setClock(hour * 3600);
  scene.tick(0.016);
  return material.emissive.clone().multiplyScalar(material.emissiveIntensity);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a model's windows", () => {
  it('are drawn with one material whatever the model, and the rest of it as it came', async () => {
    const parsed: THREE.Group[] = [];
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(new Uint8Array(4))));
    vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockImplementation(() => {
      parsed.push(house());
      return Promise.resolve({ scene: parsed.at(-1)!, animations: [] } as unknown as GLTF);
    });
    const assets = new HttpModelAssets(propsToStream(2).registry);
    await assets.prewarm();
    const [one, other] = ['prop0', 'prop1'].map((id) => meshes(assets.object(id)!));
    expect(one![1].material).toBe(other![1].material);
    expect(one![0].material).not.toBe(other![0].material);
    expect(one![0].material.name).toBe('HouseClay');
  });

  it('glow at night and not by day, and come on with the lamps outdoors', () => {
    const model = house();
    drawWindows(model);
    const [wall, pane] = meshes(model);
    expect(glowAt(12, pane).getHex()).toBe(0);
    const night = glowAt(23, pane);
    expect(night.r).toBeGreaterThan(0.5);
    expect(glowAt(3, pane)).toEqual(night);
    // Halfway through the 1.6 hours the lamps take from 17.8 on.
    expect(glowAt(18.6, pane).r).toBeCloseTo(night.r / 2, 6);
    expect(glowAt(23, wall).getHex()).toBe(0);
  });

  it('glow alike behind a see-through spot that was first opened at another hour', async () => {
    const model = house();
    drawWindows(model);
    const [, pane] = meshes(model);
    const { material: whole } = pane;
    glowAt(12, pane);
    const compiler = { compileAsync: (root: THREE.Object3D) => Promise.resolve(root) };
    await new FadeOccluders(1).compile(compiler, [model], new THREE.OrthographicCamera(), new THREE.Scene());
    const drawn = [pane, ...(pane.children as Wall[])];
    expect(drawn.map(({ material }) => material === whole)).toEqual([false, false, false, false]);
    const night = glowAt(23, pane);
    expect(night.r).toBeGreaterThan(0.5);
    for (const { material } of drawn) expect(material.emissive).toEqual(night);
  });
});
