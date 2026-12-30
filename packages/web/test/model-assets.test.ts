import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joinGait } from '@/scene/carryGaits';
import { HttpModelAssets } from '@/scene/modelAssets';
import { carryGaitsGLB, skinnedGLB } from './helpers/glb';
import { propsToStream } from './helpers/modelAssets';

const { stems: STEMS, registry: PROPS } = propsToStream(24);

/** A request under way, answered by the test or never. */
interface OpenRequest {
  file: string;
  answer: (response: Response) => void;
}

/** Every request in the order it was asked, by its file's name and query, and those still open. An aborted one is open no longer, as in a browser. */
let asked: string[];
let open: OpenRequest[];

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  open = [];
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
    const { signal } = init ?? {};
    if (signal?.aborted === true) return Promise.reject(new Error('aborted'));
    const file = input.slice('/assets/Models/'.length);
    asked.push(file);
    return new Promise<Response>((resolve, reject) => {
      const request: OpenRequest = { file, answer: resolve };
      open.push(request);
      signal?.addEventListener('abort', () => {
        open = open.filter((each) => each !== request);
        reject(new Error('aborted'));
      });
    });
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Long enough with nothing coming for a request to count as hanging as the wait is tried again. */
const QUIET_MS = 3000;
const turn = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
const files = (stems: readonly string[]): string[] => stems.map((stem) => `${stem}.glb`);

async function answer(file: string, response: Response): Promise<void> {
  const request = open.find((each) => each.file === file)!;
  open = open.filter((each) => each !== request);
  request.answer(response);
  await turn();
}

/** The pack over props the player waits for, the first of them the nearest. */
async function waitedFor(stems: readonly string[]): Promise<HttpModelAssets> {
  const assets = new HttpModelAssets(PROPS);
  assets.stream({ compile: () => Promise.resolve(), settled: () => {} });
  assets.order(new Map(stems.map((stem, index) => [stem, index])), true);
  await turn();
  return assets;
}

describe('a wait for models tried again', () => {
  it('asks again for what hangs alone, as many at once as before, and keeps what has come and what waits in turn', async () => {
    const stems = STEMS.slice(0, 13);
    const assets = await waitedFor(stems);
    await answer('manifest.json', Response.json({}));
    await answer('Prop0.glb', new Response(skinnedGLB()));
    expect(open.map(({ file }) => file)).toEqual(files(stems.slice(1, 11)));

    asked = [];
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    assets.retry(stems);
    await turn();
    expect(asked).toEqual(files(stems.slice(1, 11)));
    expect(open).toHaveLength(10);

    await answer('Prop1.glb', new Response(skinnedGLB()));
    expect(asked.slice(10)).toEqual(['Prop11.glb']);
    assets.parse(Infinity, true);
    await turn();
    expect(['prop0', 'prop1', 'prop2'].map((id) => assets.object(id) !== undefined)).toEqual([true, true, false]);
  });

  it('leaves a request that has only begun or still brings something, and asks again once it brings nothing', async () => {
    const assets = await waitedFor(['Prop0']);
    await answer('manifest.json', Response.json({}));
    let bring!: (bytes: Uint8Array) => void;
    const slow = new ReadableStream<Uint8Array>({ start: (controller) => (bring = (bytes) => controller.enqueue(bytes)) });
    await answer('Prop0.glb', new Response(slow));
    for (let second = 0; second < 5; second += 1) {
      assets.retry(['Prop0']);
      await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
      bring(new Uint8Array(8));
      await turn();
    }
    expect(asked.slice(1)).toEqual(['Prop0.glb']);

    await vi.advanceTimersByTimeAsync(QUIET_MS);
    assets.retry(['Prop0']);
    await turn();
    expect(asked.slice(1)).toEqual(['Prop0.glb', 'Prop0.glb']);
  });

  it('asks for one that failed ahead of the time it would have been tried', async () => {
    const assets = await waitedFor(['Prop0']);
    await answer('manifest.json', Response.json({}));
    await answer('Prop0.glb', new Response(null, { status: 502 }));
    expect(open).toEqual([]);

    assets.retry(['Prop0']);
    await turn();
    expect(asked.slice(1)).toEqual(['Prop0.glb', 'Prop0.glb']);
    // The try it would have had asks for nothing more.
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked).toHaveLength(3);
  });

  it('comes ahead of requests that hang for models no longer waited for, which then wait for an order that names them', async () => {
    const [former, now] = [STEMS.slice(0, 10), STEMS.slice(10, 20)];
    const assets = await waitedFor(former);
    await answer('manifest.json', Response.json({}));
    assets.order(new Map(now.map((stem, index) => [stem, index])), true);
    await turn();
    expect(asked.slice(1)).toEqual(files(former));

    asked = [];
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    assets.retry(now);
    await turn();
    expect(asked).toEqual(files(now));
    await answer('Prop10.glb', new Response(skinnedGLB()));
    expect(open.map(({ file }) => file)).toEqual(files(now.slice(1)));

    assets.order(new Map([...former, ...now].map((stem, index) => [stem, index])), true);
    await turn();
    expect(asked.slice(10)).toEqual(['Prop0.glb']);
  });

  it('keeps the place of a worn piece no order names, and of no other model', async () => {
    const assets = await waitedFor(STEMS.slice(0, 9));
    await answer('manifest.json', Response.json({}));
    void assets.wear('WearCap');
    assets.order(new Map([['Prop10', 0]]), true);
    await turn();
    expect(open).toHaveLength(10);

    asked = [];
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    assets.retry(['Prop10']);
    await turn();
    expect(asked).toEqual(['Prop10.glb', 'WearCap.glb']);
  });

  it('leaves out a worn piece that waits its turn while the player waits for others, and brings it with the next order they do not wait for', async () => {
    const now = STEMS.slice(0, 10);
    const assets = await waitedFor(now);
    await answer('manifest.json', Response.json({}));
    void assets.wear('WearCap');
    assets.order(new Map(now.map((stem, index) => [stem, index])), true);
    await answer('Prop0.glb', new Response(skinnedGLB()));
    expect(asked.slice(1)).toEqual(files(now));

    assets.order(new Map(now.map((stem, index) => [stem, index])));
    await turn();
    expect(asked.slice(11)).toEqual(['WearCap.glb']);
  });

  it('is joined by none that failed before and is no longer waited for', async () => {
    const assets = await waitedFor(['Prop0']);
    await answer('manifest.json', Response.json({}));
    await answer('Prop0.glb', new Response(null, { status: 502 }));
    assets.order(new Map([['Prop1', 0]]), true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(asked.slice(2)).toEqual(['Prop1.glb']);

    assets.order(new Map([['Prop0', 0]]), true);
    await turn();
    expect(asked.slice(3)).toEqual(['Prop0.glb']);
  });

  it('brings every file as soon as if it had not been tried again, however slowly each comes', async () => {
    const stems = STEMS.slice(0, 13);
    const without = await cameSlowly(stems, []);
    expect(Object.keys(without)).toHaveLength(14);
    expect(without['manifest.json']).toBe(3500);
    expect(without['Prop0.glb']).toBe(12_500);
    expect(await cameSlowly(stems, [3000, 5000, 7000])).toEqual(without);
  });
});

/**
 * When each file came, in milliseconds since the wait began, over a connection that brings a piece of
 * each every half second, the manifest whole after 3.5 s and a model after 9, with the wait tried again at `presses`.
 */
async function cameSlowly(stems: readonly string[], presses: readonly number[]): Promise<Record<string, number>> {
  const came: Record<string, number> = {};
  const since = performance.now();
  vi.stubGlobal('fetch', (input: string, { signal }: { signal: AbortSignal }) => {
    if (signal.aborted) return Promise.reject(new Error('aborted'));
    const file = input.slice('/assets/Models/'.length);
    const [content, pieces] = file === 'manifest.json' ? [new TextEncoder().encode('{"Other":"a1"}'), 7] : [new Uint8Array(skinnedGLB()), 18];
    const size = Math.ceil(content.length / pieces);
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        let brought = 0;
        const coming = setInterval(() => {
          controller.enqueue(content.slice(brought * size, (brought + 1) * size));
          brought += 1;
          if (brought < pieces) return;
          clearInterval(coming);
          controller.close();
          came[file] = performance.now() - since;
        }, 500);
        signal.addEventListener('abort', () => {
          clearInterval(coming);
          controller.error(new Error('aborted'));
        });
      },
    });
    return Promise.resolve(new Response(body));
  });
  const assets = await waitedFor(stems);
  for (const at of presses) {
    await vi.advanceTimersByTimeAsync(at - (performance.now() - since));
    assets.retry(stems.filter((stem) => assets.awaitsFile(stem)));
  }
  await vi.advanceTimersByTimeAsync(60_000);
  return came;
}

describe("the pack's manifest", () => {
  it('is waited for half a minute at the most, and the models are then asked for under their plain addresses', async () => {
    await waitedFor(['Prop0']);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(asked).toEqual(['manifest.json']);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked).toEqual(['manifest.json', 'Prop0.glb']);
  });

  it('is asked for again as the wait is tried again while it hangs, and kept once it has come', async () => {
    const assets = await waitedFor(['Prop0']);
    await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
    assets.retry(['Prop0']);
    await turn();
    expect(asked).toEqual(['manifest.json']);

    await vi.advanceTimersByTimeAsync(1);
    assets.retry(['Prop0']);
    await turn();
    expect([asked, open.map(({ file }) => file)]).toEqual([['manifest.json', 'manifest.json'], ['manifest.json']]);

    await answer('manifest.json', Response.json({ Prop0: 'a1' }));
    expect(asked.slice(2)).toEqual(['Prop0.glb?h=a1']);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    assets.retry(['Prop0']);
    await turn();
    expect(asked.slice(3)).toEqual(['Prop0.glb?h=a1']);
  });

  it('takes nothing of the time a model asked for after it may bring nothing', async () => {
    const assets = await waitedFor(['Prop0']);
    await vi.advanceTimersByTimeAsync(3500);
    await answer('manifest.json', Response.json({}));
    await vi.advanceTimersByTimeAsync(500);
    assets.retry(['Prop0']);
    await turn();
    expect(asked).toEqual(['manifest.json', 'Prop0.glb']);

    await vi.advanceTimersByTimeAsync(QUIET_MS - 500);
    assets.retry(['Prop0']);
    await turn();
    expect(asked).toEqual(['manifest.json', 'Prop0.glb', 'Prop0.glb']);
  });
});

describe('the gaits with full hands', () => {
  it("are read off the pack's one model of them once it has come, the parts for each pair of hands and their turns", async () => {
    const assets = new HttpModelAssets({ ...PROPS, carryGaits: { stem: 'CarryGaits', expectedClips: ['Running_A'] } });
    assets.stream({ compile: () => Promise.resolve(), settled: () => {} });
    assets.order(new Map([['CarryGaits', 0]]), true);
    await turn();
    await answer('manifest.json', Response.json({}));
    expect(assets.carryGaits()).toBeUndefined();
    await answer('CarryGaits.glb', new Response(carryGaitsGLB()));
    await vi.advanceTimersByTimeAsync(1000);

    const { clips, pairs } = assets.carryGaits()!;
    expect(pairs).toEqual({ 'heavy+': ['spine_0'] });
    const [run] = clips;
    const spine = joinGait(run!, run!, pairs['heavy+']!).tracks.find(({ name }) => name === 'spine.quaternion')!;
    expect([...spine.times]).toEqual([0, 0.5]);
    [0, 0, 0, 1, 0, Math.SQRT1_2, 0, Math.SQRT1_2].forEach((value, index) => expect(spine.values[index]).toBeCloseTo(value, 4));
  });
});
