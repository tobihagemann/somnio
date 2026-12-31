import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { bundledModelRegistry, sectorModels } from '@somnio/core';
import type { Sector } from '@somnio/core';
import type { JoiningDreamer } from '@somnio/protocol';
import { ClientWorld } from '@/client';
import { HttpModelAssets } from '@/scene/modelAssets';
import type { ModelAssets, ModelStream } from '@/scene/modelAssets';
import { FirstDraws } from '@/scene/firstDraws';
import { ModelPlan } from '@/scene/modelPlan';
import { SharedImages } from '@/scene/sharedImages';
import { LOADING_BUDGET_MS, WorldScene } from '@/scene/worldScene';
import { committedSectors } from '@/splash/sectors';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { skinnedGLB } from './helpers/glb';
import { propsToStream, stubModelAssets } from './helpers/modelAssets';
import { clientEntity } from './helpers/worldFixture';

const { stems: STEMS, registry: PROPS } = propsToStream(14);
const meters = (entries: Record<string, number>): Map<string, number> => new Map(Object.entries(entries));

describe('the models streamed', () => {
  /** Each model asked for so far and not answered yet, by stem, and every one asked for in order. */
  let open: Map<string, (response: Response | Error) => void>;
  let asked: string[];
  let settled: [stem: string, came: boolean][];
  let compiled: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    open = new Map();
    asked = [];
    settled = [];
    compiled = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      const stem = /Models\/(.+)\.glb/.exec(String(input instanceof Request ? input.url : input))?.[1];
      if (stem === undefined) return Promise.resolve(Response.json({}));
      asked.push(stem);
      return new Promise<Response>((resolve, reject) => open.set(stem, (answer) => (answer instanceof Error ? reject(answer) : resolve(answer))));
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const turn = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

  async function streamed(order: Map<string, number>): Promise<HttpModelAssets> {
    const assets = new HttpModelAssets(PROPS);
    assets.stream({
      compile: (stem) => {
        compiled.push(stem);
        return Promise.resolve();
      },
      settled: (stem, came) => settled.push([stem, came]),
    });
    assets.order(order);
    await turn();
    return assets;
  }

  async function answer(stem: string, response: Response | Error = new Response(skinnedGLB())): Promise<void> {
    open.get(stem)!(response);
    open.delete(stem);
    await turn();
  }

  it('asks for the nearest first, for few of those further off at once, and for one that comes near ahead of all that wait', async () => {
    const order = Object.fromEntries(STEMS.map((stem, index) => [stem, 100 - index]));
    const assets = await streamed(meters(order));
    expect(asked).toEqual(['Prop13', 'Prop12', 'Prop11', 'Prop10']);

    assets.order(meters({ ...order, Prop0: 3 }));
    await turn();
    expect(asked.slice(4)).toEqual(['Prop0']);

    void assets.wear('WearCap');
    await turn();
    expect(asked.slice(5)).toEqual(['WearCap']);

    assets.order(meters(order), true);
    await turn();
    expect(asked.slice(6)).toEqual(['Prop9', 'Prop8', 'Prop7', 'Prop6']);
  });

  it('asks for none an order leaves out until a later one names it', async () => {
    const assets = await streamed(meters({ Prop1: 50, Prop2: 51, Prop3: 52, Prop4: 53, Prop5: 54 }));
    assets.order(meters({ Prop6: 1 }));
    await answer('Prop1');
    await answer('Prop2');
    expect(asked).toEqual(['Prop1', 'Prop2', 'Prop3', 'Prop4', 'Prop6']);
    expect(assets.awaits('Prop5')).toBe(true);

    assets.order(meters({ Prop5: 54 }));
    await turn();
    expect(asked.at(-1)).toBe('Prop5');
  });

  it('lets a model be read once it is compiled, and no sooner', async () => {
    const assets = await streamed(meters({ Prop1: 1 }));
    expect(assets.awaitsFile('Prop1')).toBe(true);
    await answer('Prop1');
    expect([assets.object('prop1'), assets.awaits('Prop1'), assets.awaitsFile('Prop1'), compiled]).toEqual([undefined, true, false, []]);

    assets.parse(Infinity, true);
    await turn();
    expect([assets.object('prop1') !== undefined, assets.awaits('Prop1'), compiled, settled]).toEqual([true, false, ['Prop1'], [['Prop1', true]]]);
  });

  it('parses as many as the room of a frame holds, the nearest first, and one at least where asked to', async () => {
    const assets = await streamed(meters({ Prop1: 3, Prop2: 2, Prop3: 1 }));
    for (const stem of ['Prop1', 'Prop2', 'Prop3']) await answer(stem);

    expect(assets.parse(0.1, false)).toBe(0);
    const one = assets.parse(0.1, true);
    await turn();
    expect(settled).toEqual([['Prop3', true]]);
    expect(assets.parse(one * 2.5, false)).toBeCloseTo(one * 2, 6);
    await turn();
    expect(settled).toEqual([
      ['Prop3', true],
      ['Prop2', true],
      ['Prop1', true],
    ]);
  });

  it('parses what has come with no frame asking for it, as in a hidden tab', async () => {
    const assets = await streamed(meters({ Prop1: 1 }));
    await answer('Prop1');
    await vi.advanceTimersByTimeAsync(250);
    expect(assets.object('prop1')).toBeDefined();
  });

  it('tries a model the network fails twice more soon, then gives it up for now, and takes it when a later try brings it', async () => {
    const assets = await streamed(meters({ Prop1: 1 }));
    await answer('Prop1', new Error('offline'));
    await vi.advanceTimersByTimeAsync(1000);
    await answer('Prop1', new Response(null, { status: 502 }));
    expect([assets.awaits('Prop1'), settled]).toEqual([true, []]);
    await vi.advanceTimersByTimeAsync(2000);
    await answer('Prop1', new Error('offline'));
    expect([assets.awaits('Prop1'), settled, asked.length]).toEqual([false, [['Prop1', false]], 3]);

    await vi.advanceTimersByTimeAsync(10_000);
    await answer('Prop1');
    assets.parse(Infinity, true);
    await turn();
    expect([assets.object('prop1') !== undefined, settled.at(-1)]).toEqual([true, ['Prop1', true]]);
  });

  it('gives a model the server refuses up at once, and never asks again for one that does not parse', async () => {
    const assets = await streamed(meters({ Prop1: 1, Prop2: 2 }));
    await answer('Prop1', new Response(null, { status: 404 }));
    await answer('Prop2', new Response('not a model'));
    assets.parse(Infinity, true);
    await turn();
    expect(settled).toEqual([
      ['Prop1', false],
      ['Prop2', false],
    ]);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(asked).toEqual(['Prop1', 'Prop2', 'Prop1']);
  });

  it('counts a request that brings nothing for half a minute as failed', async () => {
    const aborted: string[] = [];
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
      if (input.endsWith('manifest.json')) return Promise.resolve(Response.json({}));
      asked.push(input);
      return new Promise((_, reject) => init!.signal!.addEventListener('abort', () => (aborted.push(input), reject(new Error('aborted')))));
    });
    await streamed(meters({ Prop1: 1 }));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(aborted).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1001);
    expect([aborted.length, asked.length]).toEqual([1, 2]);
  });

  it('answers whoever wears a piece from then on with what a later try brought', async () => {
    const assets = await streamed(meters({}));
    const first = assets.wear('WearCap');
    await turn();
    await answer('WearCap', new Response(null, { status: 404 }));
    expect(await first).toBeUndefined();

    await vi.advanceTimersByTimeAsync(10_000);
    await answer('WearCap');
    assets.parse(Infinity, true);
    await turn();
    expect(settled.at(-1)).toEqual(['WearCap', true]);
    expect(await assets.wear('WearCap')).toBeInstanceOf(THREE.Object3D);
  });
});

describe('an image several models carry', () => {
  /** A parser of a file with one texture over the image of these bytes, which counts the images decoded. */
  const parser = (bytes: number[], decoded: number[][]): GLTFParser =>
    ({
      json: { textures: [{ source: 0 }], images: [{ bufferView: 0, name: 'atlas' }] },
      getDependency: () => Promise.resolve(new Uint8Array(bytes).buffer),
      loadTextureImage: () => {
        decoded.push(bytes);
        return Promise.resolve(new THREE.Texture({ width: 1, height: 1 } as unknown as HTMLImageElement));
      },
    }) as unknown as GLTFParser;

  it('is decoded once and uploaded once, each model with a texture of its own over it', async () => {
    const decoded: number[][] = [];
    const { plugin } = new SharedImages();
    const load = (bytes: number[]): Promise<THREE.Texture> => plugin(parser(bytes, decoded)).loadTexture!(0)!;

    const first = await load([1, 2, 3]);
    const { version } = first.source;
    const [second, other] = [await load([1, 2, 3]), await load([1, 2, 4])];

    expect(decoded).toEqual([
      [1, 2, 3],
      [1, 2, 4],
    ]);
    expect([second === first, second.source === first.source, first.source.version, other.source === first.source]).toEqual([false, true, version, false]);
  });
});

describe('how far off each model is', () => {
  const registry = bundledModelRegistry();
  const plan = new ModelPlan(committedSectors, registry);
  const nearest = (stems: Iterable<string>, order: Map<string, number>): number => Math.min(...[...stems].map((stem) => order.get(stem)!));
  const own = (name: string): Set<string> =>
    new Set(
      sectorModels(
        committedSectors().find((sector) => sector.name === name)!,
        registry,
      ).map(({ stem }) => stem),
    );

  it('is known from any land and any room for every model a sector can show', () => {
    const shown = new Set(
      committedSectors()
        .flatMap((sector) => sectorModels(sector, registry))
        .map(({ stem }) => stem),
    );
    for (const [space, at] of [
      ['outdoors', { x: 20, z: 20 }],
      ['outdoors', { x: 60, z: 220 }],
      ['SunmanesRest', { x: 7, z: 7 }],
    ] as const) {
      const order = plan.metersFrom(space, at);
      expect([...shown].filter((stem) => !order.has(stem))).toEqual([]);
    }
  });

  it('grows with the way there, through a door counted from its opening', () => {
    const boss = 'Sunmane';
    const inside = plan.metersFrom('SunmanesRest', { x: 7.68, z: 7.68 }).get(boss)!;
    const near = plan.metersFrom('outdoors', { x: 61, z: 102 }).get(boss)!;
    const far = plan.metersFrom('outdoors', { x: 20, z: 20 }).get(boss)!;
    expect(inside).toBeLessThan(near);
    expect(near).toBeLessThan(far);
  });

  it('names what stands round a point of its space alone as a dreamer comes, with neither a movement nor what a thing becomes', () => {
    const near = plan.near('outdoors', { x: 60.48, z: 141.31 }, 12);
    expect(['SluiceShut', 'SluiceDitch'].filter((stem) => !near.has(stem))).toEqual([]);
    expect(['MoveSluice', 'SluiceOpen', 'SluiceDitchWet'].filter((stem) => near.has(stem))).toEqual([]);
    expect(Math.max(...near.values())).toBeLessThanOrEqual(12);
    expect(near.has('Sunmane')).toBe(false);
    expect(plan.near('Nowhere', { x: 0, z: 0 }, 12).size).toBe(0);
  });

  it('puts the room a fallen dreamer wakes in ahead of the lands beyond the next, however far off it is', () => {
    const order = plan.metersFrom('outdoors', { x: 225, z: 20 });
    expect(nearest([...own('EdariaInn')], order)).toBeLessThanOrEqual(60);
    expect(Math.max(...[...own('EdariaInn')].map((stem) => order.get(stem)!))).toBeLessThan(75);
  });
});

describe('a scene its models stream into', () => {
  const work = { ms: 0 };
  beforeEach(() => {
    work.ms = 0;
  });

  /** A scene in play whose models come, or are given up on, as the test says, each body and prop put in, or box in its place, taking `costs` of the clock. */
  function streaming(costs = 0, committed: Sector[] = [], registry = TEST_REGISTRY) {
    const here = new Set<string>();
    const gone = new Set<string>();
    /** The stems of the models whose files are here, read or not. */
    const files = new Set<string>();
    const orders: ReadonlyMap<string, number>[] = [];
    let into!: ModelStream;
    const read = (registered: readonly { id: string; model: { stem: string } }[], id: string): THREE.Object3D | undefined => {
      const stem = registered.find((rule) => rule.id === id)?.model.stem;
      if (stem === undefined || (!here.has(stem) && !gone.has(stem))) return undefined;
      work.ms += costs;
      if (!here.has(stem)) return undefined;
      return new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1).translate(0, 1, 0), new THREE.MeshStandardMaterial({ name: stem }));
    };
    const assets: ModelAssets = {
      ...stubModelAssets({
        stream: (scene) => (into = scene),
        order: (named) => void orders.push(named),
        awaits: (stem) => !here.has(stem) && !gone.has(stem),
        awaitsFile: (stem) => !here.has(stem) && !gone.has(stem) && !files.has(stem),
        character: (id) => read(TEST_REGISTRY.characterModels, id),
        object: (id) => read(TEST_REGISTRY.objectModels, id),
      }),
      streaming: true,
    };
    const scene = new WorldScene(assets, registry, 1, false, () => work.ms, { rasterize: () => {} });
    scene.streamModels(new ModelPlan(() => committed, registry));
    const settle = (stem: string, came: boolean): void => {
      (came ? here : gone).add(stem);
      gone.delete(came ? stem : '');
      into.settled(stem, came);
    };
    const drawn = (name: string): number => {
      let count = 0;
      scene.scene.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | undefined;
        if (material?.name === name) count += 1;
      });
      return count;
    };
    /** How many boxes stand for a model that failed. */
    const boxes = (): number => {
      let count = 0;
      scene.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry instanceof THREE.BoxGeometry && (mesh.material as THREE.Material).name === '') count += 1;
      });
      return count;
    };
    return { scene, orders, settle, files, drawn, boxes };
  }

  const meadow = (placements: [modelId: string, x: number, z: number][]) =>
    outdoorSector(
      'Meadow',
      { x: 0, z: 0 },
      { size: { width: 80, depth: 80 }, placements: placements.map(([modelId, x, z], index) => ({ id: `p-${index}`, modelId, x, z, yaw: 0, elevation: 0 })) },
    );

  it('draws nothing where a model is still to come, a box where it was given up on, and the model once a later try brings it', () => {
    const { scene, settle, drawn, boxes } = streaming();
    scene.addSector(meadow([['box', 12, 10]]));
    scene.placeEntity(clientEntity());
    scene.tick(0.01);
    expect([drawn('Box'), boxes()]).toEqual([0, 0]);

    settle('Box', false);
    scene.tick(0.01);
    expect([drawn('Box'), boxes()]).toEqual([0, 1]);

    settle('Box', true);
    scene.tick(0.01);
    expect([drawn('Box'), boxes(), scene._placeholderObjectCount()]).toEqual([1, 0, 0]);
  });

  it('orders both models of a pile of coins with a pouch, and the coin alone for a smaller one, from where they lie', () => {
    const { scene, orders } = streaming(0, [], { ...TEST_REGISTRY, coinModels: { coin: 'GroundCoin', pouch: 'GroundCoinPouch' } });
    scene.addSector(meadow([]));
    scene.placeEntity(clientEntity());
    scene.showLoot({ lootId: 'few', x: 13, z: 10, contents: { kind: 'coins', amount: 10 } });
    scene.showLoot({ lootId: 'many', x: 16, z: 10, contents: { kind: 'coins', amount: 600 } });
    scene.tick(0.01);
    expect(orders.at(-1)!.get('GroundCoin')).toBeCloseTo(3, 6);
    expect(orders.at(-1)!.get('GroundCoinPouch')).toBeCloseTo(6, 6);
  });

  it('shows a body still to come as its name alone, a hale nightmare its own too, and puts it in as it comes', () => {
    const { scene, settle, drawn, boxes } = streaming();
    scene.addSector(meadow([]));
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', characterModelId: 'ghost', name: 'Ghost' }));
    const named = (): boolean => {
      let shown = false;
      scene.scene.traverse((object) => {
        const { material, geometry } = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        if (geometry instanceof THREE.PlaneGeometry && material.map?.image instanceof HTMLCanvasElement) shown = true;
      });
      return shown;
    };
    expect([boxes(), named()]).toEqual([0, true]);

    settle('Ghost', false);
    scene.tick(0.01);
    expect([boxes(), named()]).toEqual([1, false]);

    settle('Ghost', true);
    scene.tick(0.01);
    expect([drawn('Ghost'), boxes(), named()]).toEqual([1, 0, false]);
  });

  it.each([[['Hero', 'Box', 'Rug', 'Ghost']], [['Hero', 'Ghost', 'Box', 'Rug']]])(
    'counts the surroundings as drawn once all within reach of the view has come or failed, in the order %j, whatever is still to come beyond',
    (order) => {
      const { scene, settle } = streaming();
      scene.addSector(
        meadow([
          ['box', 14, 10],
          ['rug', 20, 10],
          ['hall', 70, 70],
        ]),
      );
      scene.placeEntity(clientEntity());
      scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', characterModelId: 'ghost', position: { x: 16, z: 12 } }));
      const drawn = order.map((stem) => {
        settle(stem, stem !== 'Rug');
        scene.tick(0.01);
        return scene.surroundingsDrawn();
      });
      expect(drawn).toEqual([false, false, false, true]);
    },
  );

  /** What the first frames draw has the browser build pipelines, up to 0.15 s each on a first visit, which would show as a stall. */
  it('shows an entry the world once the GPU has kept up for a few frames with all of it here, and after 0.7 s however far behind it is', () => {
    const gpu = { SYNC_STATUS: 1, SIGNALED: 2, fenceSync: () => ({}), deleteSync: () => {}, busy: false, getSyncParameter: () => (gpu.busy ? 0 : 2) };
    const entering = (busyFrames: number): number => {
      const { scene, settle } = streaming();
      vi.spyOn(scene, 'drawSunSnapshots').mockReturnValue(undefined);
      vi.spyOn(scene, 'drawContacts').mockReturnValue(undefined);
      const renderer = { getContext: () => gpu } as unknown as THREE.WebGLRenderer;
      scene.unseen = true;
      scene.addSector(meadow([['box', 14, 10]]));
      scene.placeEntity(clientEntity());
      let frames = 0;
      const frame = (): boolean => {
        gpu.busy = frames <= busyFrames;
        work.ms += 16;
        scene.tick(0.016);
        const drawn = scene.surroundingsDrawn();
        scene.drawCaptures(renderer);
        return drawn;
      };
      for (let waits = 0; waits < 10; waits += 1) expect(frame()).toBe(false);
      for (const stem of ['Hero', 'Box', 'Rug']) settle(stem, true);
      do frames += 1;
      while (!frame());
      return frames;
    };
    const [kept, behind, never] = [entering(0), entering(12), entering(Infinity)];
    expect(kept).toBeLessThanOrEqual(6);
    expect(behind).toBeGreaterThan(12);
    expect(behind).toBeLessThanOrEqual(18);
    expect(never * 16).toBeGreaterThanOrEqual(700);
    expect(never * 16).toBeLessThan(750);
  });

  it('draws what waits for its first draw while a join waits for its files or nothing is seen, and in an entry only once all of it is here', () => {
    const { scene, settle } = streaming();
    vi.spyOn(scene, 'drawSunSnapshots').mockReturnValue(undefined);
    vi.spyOn(scene, 'drawContacts').mockReturnValue(undefined);
    const step = vi.spyOn(FirstDraws.prototype, 'step').mockReturnValue(undefined);
    const draws = (): boolean => {
      scene.tick(0.016);
      scene.drawCaptures({} as THREE.WebGLRenderer);
      return step.mock.calls.at(-1)![2];
    };
    const dreamer: JoiningDreamer = { people: 'umbrae', outfit: [], place: { spaceId: 'outdoors', x: 10, z: 10 } };
    expect(draws()).toBe(false);
    scene.prepareJoin(dreamer, false);
    expect(draws()).toBe(false);
    scene.prepareJoin(dreamer, true);
    expect(draws()).toBe(true);
    scene.prepareJoin(undefined, false);
    scene.unseen = true;
    expect(draws()).toBe(true);

    scene.addSector(meadow([['box', 14, 10]]));
    scene.placeEntity(clientEntity());
    expect(draws()).toBe(false);
    for (const stem of ['Hero', 'Box', 'Rug']) settle(stem, true);
    draws();
    expect(draws()).toBe(true);
    work.ms += 300;
    expect(draws()).toBe(false);
  });

  it('warns of an obstacle still to come right by the player alone, and of none a body walks through', () => {
    const near = (placements: Parameters<typeof meadow>[0]): boolean => {
      const { scene } = streaming();
      scene.addSector(meadow(placements));
      scene.placeEntity(clientEntity());
      return scene.unseenObstacleNear();
    };
    expect([near([['box', 13, 10]]), near([['box', 18, 10]]), near([['rug', 11, 10]])]).toEqual([true, false, false]);
  });

  it('puts what came in over the frames the loading budget takes in play, and at once while nothing of the world is seen', () => {
    const props = Array.from({ length: 9 }, (_, index): [string, number, number] => ['box', 12 + index, 14]);
    const framesFor = (unseen: boolean): number => {
      const { scene, settle, drawn } = streaming(2);
      scene.addSector(meadow(props));
      scene.placeEntity(clientEntity());
      scene.tick(0.01);
      scene.unseen = unseen;
      settle('Box', true);
      let frames = 0;
      for (; drawn('Box') < props.length; frames += 1) {
        const before = work.ms;
        scene.tick(0.01);
        if (!unseen) expect(work.ms - before).toBeLessThanOrEqual(LOADING_BUDGET_MS);
      }
      return frames;
    };
    expect([framesFor(true), framesFor(false)]).toEqual([1, 3]);
  });

  it('stands a box for each body given up on once, so the bodies and props after them are put in over the next frames', () => {
    const { scene, settle, drawn, boxes } = streaming(4);
    scene.addSector(meadow([['box', 12, 14]]));
    for (const [index, id] of ['monster:1', 'monster:2'].entries()) {
      scene.placeEntity(clientEntity({ id, kind: 'monster', characterModelId: 'ghost', position: { x: 10 + index, z: 12 } }));
    }
    scene.placeEntity(clientEntity());
    scene.tick(0.01);
    settle('Ghost', false);
    settle('Hero', true);
    settle('Box', true);
    const shown = Array.from({ length: 3 }, () => {
      scene.tick(0.01);
      return [boxes(), drawn('Hero'), drawn('Box')];
    });
    expect(shown).toEqual([
      [1, 0, 0],
      [2, 0, 0],
      [2, 1, 1],
    ]);

    settle('Ghost', true);
    for (let frame = 0; frame < 2; frame += 1) scene.tick(0.01);
    expect([boxes(), drawn('Ghost')]).toEqual([0, 2]);
  });

  it('lets only what an entry waits for load while nothing of the world is seen, the nearest first, and the rest once it is', () => {
    const { scene, orders } = streaming();
    scene.unseen = true;
    scene.addSector(
      meadow([
        ['box', 14, 10],
        ['rug', 12, 10],
        ['hall', 70, 70],
      ]),
    );
    scene.placeEntity(clientEntity());
    scene.placeEntity(clientEntity({ id: 'monster:1', kind: 'monster', characterModelId: 'ghost', position: { x: 60, z: 60 } }));
    scene.tick(0.01);
    const first = orders.at(-1)!;
    expect([...first.keys()].sort()).toEqual(['Box', 'Hero', 'Rug']);
    expect(first.get('Rug')!).toBeLessThan(first.get('Box')!);

    scene.unseen = false;
    scene.tick(0.01);
    const next = orders.at(-1)!;
    expect(['Hall', 'Ghost', 'Door', 'Dais'].filter((stem) => !next.has(stem))).toEqual([]);
    expect(next.get('Ghost')!).toBeLessThan(next.get('Door')!);
  });

  describe('where the player is about to join', () => {
    const placement = (modelId: string, x: number, z: number) => ({ id: `${modelId}-1`, modelId, x, z, yaw: 0, elevation: 0 });
    const shore = outdoorSector(
      'Shore',
      { x: 0, z: 0 },
      { size: { width: 80, depth: 80 }, placements: [placement('box', 12, 10), placement('rug', 14, 10), placement('hall', 70, 70)] },
    );
    const dreamer: JoiningDreamer = {
      people: 'vigils',
      outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 1 }],
      place: { spaceId: 'outdoors', x: 10, z: 10 },
    };

    it('loads what they will see there with what the reel needs, and alone, the nearest first, once they wait for it', () => {
      const { scene, orders } = streaming(0, [shore]);
      scene.addSector(meadow([['door', 5, 5]]));
      scene.prepareJoin(dreamer, false);
      scene.tick(0.01);
      expect(['Box', 'Rug', 'Door'].filter((stem) => !orders.at(-1)!.has(stem))).toEqual([]);
      scene.prepareJoin(dreamer, true);
      const waited = orders.at(-1)!;
      expect([...waited.keys()].sort()).toEqual(['Box', 'Hero', 'Rug']);
      expect(waited.get('Box')!).toBeLessThan(waited.get('Rug')!);
      const { length } = orders;
      work.ms += 5000;
      scene.tick(0.01);
      expect(orders).toHaveLength(length);
      scene.prepareJoin(undefined, false);
      scene.tick(0.01);
      expect(orders.at(-1)!.has('Door')).toBe(true);
    });

    it('is ready once the file of every model of it is here, or was given up on, and at once with no dreamer named', () => {
      const { scene, settle, files } = streaming(0, [shore]);
      expect(scene.joinPrepared()).toBe(true);
      scene.prepareJoin(dreamer, true);
      expect(scene.joinPrepared()).toBe(false);
      for (const stem of ['Hero', 'Rug']) files.add(stem);
      settle('Box', false);
      expect(scene.joinPrepared()).toBe(true);
      scene.prepareJoin({ ...dreamer, place: { ...dreamer.place, x: 65, z: 65 } }, true);
      expect(scene.joinPrepared()).toBe(false);
    });
  });

  it('holds the shot of a sector until its models are here', () => {
    const { scene, settle } = streaming();
    scene.addSector(meadow([['box', 14, 10]]));
    scene.addSector(outdoorSector('Beside', { x: 80, z: 0 }, { placements: [{ id: 'p-0', modelId: 'rug', x: 5, z: 5, yaw: 0, elevation: 0 }] }));
    expect([scene.awaitsModels(['Meadow']), scene.awaitsModels(['Beside'])]).toEqual([true, true]);
    settle('Box', true);
    scene.tick(0.01);
    expect([scene.awaitsModels(['Meadow']), scene.awaitsModels(['Beside'])]).toEqual([false, true]);
  });

  it('asks a room entered for what it holds before the space left behind', () => {
    const { scene, orders } = streaming();
    scene.addSector(meadow([['hall', 40, 40]]));
    scene.placeEntity(clientEntity());
    scene.tick(0.01);

    scene.enterSpace(new ClientWorld('Room', TEST_REGISTRY));
    scene.unseen = true;
    scene.addSector(interiorSector('Room', { placements: [{ id: 'p-0', modelId: 'rug', x: 5, z: 5, yaw: 0, elevation: 0 }] }));
    scene.placeEntity(clientEntity({ position: { x: 5, z: 6 } }));
    scene.tick(0.01);
    expect([...orders.at(-1)!.keys()].sort()).toEqual(['Hero', 'Rug']);
  });
});
