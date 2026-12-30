import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS, encodeSomnioMessage } from '@somnio/protocol';
import type { SomnioMessage } from '@somnio/protocol';
import { DetailGovernor, DETAIL_STEPS } from '@/scene/detail';
import { prototypeMeshesOf } from '@/scene/modelAssets';
import { WorldScene } from '@/scene/worldScene';
import { AppShell } from '@/ui';
import { element } from '@/ui/dom';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { fakeSocketFactory } from './helpers/fakeSocket';
import { stubModelAssets } from './helpers/modelAssets';
import { recordingRenderer } from './helpers/recordingRenderer';
import { ownShell } from './helpers/shells';
import { tabTo } from './helpers/visibility';
import { enterSpaceFrame, entityFrame, sectorFrame } from './helpers/worldFixture';

const LAST = DETAIL_STEPS.length - 1;

describe('the detail governor', () => {
  /** A governor whose space was revealed long enough ago for its frames to be judged. */
  const settled = (): DetailGovernor => {
    const governor = new DetailGovernor();
    for (let frame = 0; frame < 20; frame += 1) governor.frame(250, true);
    return governor;
  };
  /** Runs `windows` windows of frames, each as far apart as `paceAt` says for the step drawn, and answers the step after each. */
  const play = (governor: DetailGovernor, windows: number, paceAt: (step: number) => number): number[] =>
    Array.from({ length: windows }, () => {
      const pace = paceAt(governor.step);
      for (let ms = 0; ms < 4000; ms += pace) governor.frame(pace, true);
      return governor.step;
    });
  /** How far apart the frames of a display of `hz` come when one costs `costs[step]` ms, each waiting for the next refresh. */
  const shown =
    (hz: number, costs: readonly number[]) =>
    (step: number): number =>
      Math.ceil(Math.max(1, (costs[step]! * hz) / 1000 - 1e-9)) * (1000 / hz);

  it.each([
    ['60 Hz', 1000 / 60],
    ['120 Hz', 1000 / 120],
    ['a 120 Hz display drawing every second frame', 1000 / 60],
    ['50 Hz', 20],
    ['the slowest pace still in time', 22],
  ])('leaves the full look while frames come in time: %s', (_label, pace) => {
    expect(play(settled(), 10, () => pace)).toEqual(Array<number>(10).fill(0));
  });

  it('steps down once a window while frames stay slow, and stops at the first step in time for good', () => {
    const governor = settled();
    expect(play(governor, 5, shown(60, [40, 32, 28, 16, 12]))).toEqual([1, 2, 3, 3, 3]);
    // A lighter place gives nothing back.
    expect(play(governor, 5, () => 1000 / 120)).toEqual([3, 3, 3, 3, 3]);
    // A refresh twice as fast asks no more of a frame.
    expect(play(settled(), 4, shown(120, [40, 26, 16, 14, 12]))).toEqual([1, 2, 2, 2]);
    // Every step helps and none enough, so the last one stays.
    expect(play(settled(), 7, shown(60, [90, 80, 60, 45, 30]))).toEqual([1, 2, 3, 4, 4, 4, 4]);
  });

  it('steps on from where it stands in a heavier place later', () => {
    const governor = settled();
    expect(play(governor, 3, shown(60, [30, 16, 14, 10, 8]))).toEqual([1, 1, 1]);
    expect(play(governor, 4, shown(60, [60, 32, 28, 16, 10]))).toEqual([2, 3, 3, 3]);
  });

  it('gives back all it took on a display held to 30 a second, and tries no more until the pace changes', () => {
    const governor = settled();
    const held = shown(30, [9, 8, 7, 5, 4]);
    expect(play(governor, 12, held)).toEqual([1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0]);
    // Let go and held again, it asks again.
    expect(play(governor, 1, () => 1000 / 120)).toEqual([0]);
    expect(play(governor, 5, held)).toEqual([1, 2, 3, 4, 0]);
    // Slower still, it is the device that is slow, not the display.
    expect(play(governor, 5, shown(30, [90, 80, 60, 45, 30]))).toEqual([1, 2, 3, 4, 4]);
  });

  it('goes back to where it stood when the display is held later on', () => {
    const governor = settled();
    expect(play(governor, 3, shown(60, [40, 32, 16, 12, 10]))).toEqual([1, 2, 2]);
    expect(play(governor, 5, () => 1000 / 30)).toEqual([3, 4, 2, 2, 2]);
  });

  it('follows a display whose refresh moves between 30 and 120 with what a frame costs', () => {
    const costs = [30, 26, 21, 15, 9];
    expect(play(settled(), 5, (step) => Math.min(1000 / 30, costs[step]!))).toEqual([1, 2, 2, 2, 2]);
    // The rate sinks to 30 for saving power and rises again, whatever is drawn.
    const governor = settled();
    const rates = [120, 60, 30, 30, 30, 30, 30, 30, 120];
    expect(rates.flatMap((hz) => play(governor, 1, () => 1000 / hz))).toEqual([0, 0, 1, 2, 3, 4, 0, 0, 0]);
  });

  it('judges a window by its median, so neither a spike nor a long stall steps down', () => {
    const governor = settled();
    governor.frame(60_000, true);
    for (let frame = 0; frame < 1000; frame += 1) governor.frame(frame % 10 === 0 ? 180 : 1000 / 60, true);
    expect(governor.step).toBe(0);
  });

  it('takes the middle of an even window between its two middle frames', () => {
    const governor = settled();
    // 20 and 24 ms by turns are 22 at the middle, still in time.
    for (let frame = 0; frame < 182; frame += 1) governor.frame(frame % 2 === 0 ? 20 : 24, true);
    expect(governor.step).toBe(0);
  });

  it('starts its window over after a frame with nothing before it to time', () => {
    const governor = settled();
    for (let ms = 0; ms < 3900; ms += 100) governor.frame(100, true);
    governor.frame(0, true);
    for (let ms = 0; ms < 3900; ms += 100) governor.frame(100, true);
    expect(governor.step).toBe(0);
    governor.frame(100, true);
    expect(governor.step).toBe(1);
  });

  it('judges no frame out of play, and none for 5 s after', () => {
    const governor = settled();
    for (let ms = 0; ms < 3900; ms += 100) governor.frame(100, true);
    for (let ms = 0; ms < 60_000; ms += 100) governor.frame(100, false);
    for (let ms = 0; ms < 5000 + 3900; ms += 100) governor.frame(100, true);
    expect(governor.step).toBe(0);
    governor.frame(100, true);
    expect(governor.step).toBe(1);
  });
});

describe('a step of detail in the scene', () => {
  const makeScene = (): WorldScene => {
    const pebble = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshStandardMaterial()));
    return new WorldScene(
      stubModelAssets({ prototypeMeshes: () => prototypeMeshesOf(pebble) }),
      TEST_REGISTRY,
      1,
      false,
      () => 0,
      undefined,
      undefined,
      () => 0,
    );
  };
  /** What share of its tufts each tile draws, to the tuft. */
  const shares = (scene: WorldScene): { count: number; whole: number }[] => {
    const tiles: { count: number; whole: number }[] = [];
    scene.scene.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (mesh.isInstancedMesh === true && mesh.geometry.hasAttribute('aFloor')) tiles.push({ count: mesh.count, whole: mesh.instanceMatrix.count });
    });
    return tiles;
  };

  it('draws half the tufts of every tile, one arriving later included, and all of them again', () => {
    const scene = makeScene();
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.tick(0.1);
    const before = shares(scene);
    expect(before.length).toBeGreaterThan(0);
    expect(before.every(({ count, whole }) => count === whole && whole > 100)).toBe(true);

    scene.setDetail(DETAIL_STEPS[1]!);
    expect(shares(scene)).toEqual(before.map(({ whole }) => ({ count: Math.ceil(whole / 2), whole })));
    scene.addSector(outdoorSector('East', { x: 20, z: 0 }));
    for (let frame = 0; frame < 3; frame += 1) scene.tick(0.1);
    expect(shares(scene).length).toBeGreaterThan(before.length);
    expect(shares(scene).every(({ count, whole }) => count === Math.ceil(whole / 2))).toBe(true);

    scene.setDetail(DETAIL_STEPS[0]!);
    expect(shares(scene).every(({ count, whole }) => count === whole)).toBe(true);
  });

  it("holds the clouds back by the look's clock alone, which runs on, and draws them again", () => {
    const scene = makeScene();
    scene.addSector(outdoorSector('West', { x: 0, z: 0 }));
    scene.setClock(23 * 3600);
    scene.tick(0.1);
    const fog = scene.scene.fog as THREE.Fog;
    const { far } = fog;
    expect(fog.near).toBeCloseTo(0.1, 9);

    scene.setDetail(DETAIL_STEPS[2]!);
    scene.tick(0.1);
    expect([fog.near < 0, fog.far]).toEqual([true, far]);
    scene.setDetail(DETAIL_STEPS[0]!);
    scene.tick(0.1);
    expect(fog.near).toBeCloseTo(0.3, 9);
  });

  it('takes the turf first, then the clouds, then the pixels, and never gives any back on the way', () => {
    expect(DETAIL_STEPS.map(({ turfShare, clouds, maxPixelRatio }) => [turfShare, clouds, maxPixelRatio])).toEqual([
      [1, true, 2],
      [0.5, true, 2],
      [0.5, false, 2],
      [0.5, false, 1.5],
      [0.5, false, 1],
    ]);
  });
});

describe('detail in the game', () => {
  let container: HTMLElement;
  let resized = (): void => {};

  beforeEach(() => {
    container = element('div');
    document.body.append(container);
    resized = () => {};
    vi.stubGlobal('devicePixelRatio', 3);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private readonly watched: Element[] = [];
        constructor(report: (entries: { target: Element }[]) => void) {
          const others = resized;
          resized = () => {
            others();
            if (this.watched.length > 0) report(this.watched.map((target) => ({ target })));
          };
        }
        observe(target: Element): void {
          this.watched.push(target);
        }
        disconnect(): void {
          this.watched.length = 0;
        }
      },
    );
  });

  afterEach(() => {
    container.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  /** A shell drawing through a renderer that logs what is asked of it, on the login card until `join`. */
  function drawing() {
    let clock = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const { factory, latest } = fakeSocketFactory();
    const shell = ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false, socketFactory: factory }));
    // Its first frame would draw the grounds of every sector its shots frame, which takes seconds.
    vi.spyOn(shell.splash!, 'update').mockImplementation(() => {});
    const log: string[] = [];
    let ratio = 1;
    const recorded = recordingRenderer();
    const renderer = Object.assign(recorded, {
      info: { reset: () => {}, render: { calls: 0, triangles: 0 }, programs: [] },
      getPixelRatio: () => ratio,
      setPixelRatio: (next: number) => (ratio = next),
      setSize: (width: number, height: number) => log.push(`size ${width}x${height} at ${ratio}`),
      render: () => log.push('render'),
    });
    (shell as unknown as { renderer: unknown }).renderer = renderer;
    const frame = (intervalMs: number): void => {
      clock += intervalMs;
      (shell as unknown as { onFrame(timestamp: number): void }).onFrame(clock);
    };
    /** Draws frames 200 ms apart for this long, and answers the step they end at. */
    const slowFor = (seconds: number): number => {
      for (let drawn = 0; drawn < seconds * 5; drawn += 1) frame(200);
      return shell.frameStats.summary()!.detailStep;
    };
    /** Joins, and draws the first frame of the space, from which the wait runs. */
    const join = (): ((message: SomnioMessage) => void) => {
      shell.controller.beginSession({ kind: 'login', credentials: { email: 'tester@example.com', password: 'hunter22', rememberMe: false } });
      const deliver = (message: SomnioMessage): void => latest().deliverText(encodeSomnioMessage(message));
      latest().open();
      deliver({ tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } });
      deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      deliver(enterSpaceFrame());
      deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
      deliver(entityFrame());
      frame(200);
      return deliver;
    };
    return { shell, log, ratio: () => ratio, frame, slowFor, join };
  }

  it('follows slow frames down to the last step, sizes the canvas only ahead of a render, keeps the cap through a resize, and gives all back', () => {
    const p = drawing();
    p.join();
    resized();
    expect(p.ratio()).toBe(2);
    p.slowFor(5);
    p.log.length = 0;
    const taken = Array.from({ length: LAST }, () => [p.slowFor(4), p.ratio(), p.log.at(-1)]);
    expect(taken).toEqual([
      [1, 2, 'render'],
      [2, 2, 'render'],
      [3, 1.5, 'render'],
      [4, 1, 'render'],
    ]);
    const fog = p.shell.scene!.scene.fog as THREE.Fog;
    expect(fog.near).toBeLessThan(0);

    Object.defineProperties(container, { clientWidth: { value: 640 }, clientHeight: { value: 360 } });
    resized();
    expect(p.log.at(-1)).toBe('size 640x360 at 1');

    // No step changed how often a frame came, so the last window brings everything back.
    expect([p.slowFor(4), p.ratio()]).toEqual([0, 2]);
    expect(fog.near).toBeGreaterThan(0);
  });

  it("draws the sun's snapshots and the contact maps ahead of each render of the world", () => {
    const p = drawing();
    p.join();
    p.log.length = 0;
    vi.spyOn(p.shell.scene!, 'drawCaptures').mockImplementation(() => p.log.push('captures'));
    p.frame(200);
    expect(p.log.slice(0, 2)).toEqual(['captures', 'render']);
  });

  it('judges neither the reel before login, nor a door held, nor the 5 s after a space is shown', () => {
    const p = drawing();
    p.frame(200);
    expect(p.slowFor(30)).toBe(0);
    const deliver = p.join();
    expect(p.slowFor(8.8)).toBe(0);
    expect(p.slowFor(0.2)).toBe(1);

    deliver(enterSpaceFrame('Hall'));
    expect(p.slowFor(30)).toBe(1);
    deliver(sectorFrame(interiorSector('Hall')));
    deliver(entityFrame({ x: 5, z: 5 }));
    p.frame(200);
    expect(p.slowFor(8.8)).toBe(1);
    expect(p.slowFor(0.2)).toBe(2);
    // A door whose space and body both come between two frames is held through none of them.
    deliver(enterSpaceFrame());
    deliver(sectorFrame(outdoorSector('Meadow', { x: 0, z: 0 })));
    deliver(entityFrame());
    p.frame(200);
    expect(p.slowFor(8.8)).toBe(2);
    expect(p.slowFor(0.2)).toBe(3);
  });

  it('judges no window across a time the tab was hidden', () => {
    const p = drawing();
    p.join();
    p.slowFor(5);
    p.slowFor(3.8);
    tabTo('hidden');
    tabTo('visible');
    p.frame(60_000);
    expect(p.slowFor(3.8)).toBe(0);
    expect(p.slowFor(0.2)).toBe(1);
  });
});
