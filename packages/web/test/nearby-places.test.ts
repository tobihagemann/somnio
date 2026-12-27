import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hashString, seededSequence } from '@somnio/core';
import type { Point } from '@somnio/core';
import { describe, expect, it } from 'vitest';
import { NearbyPlaces } from '@/ui/nearbyPlaces';
import type { NearbyFrameList, NearbyScreen } from '@/ui/nearbyPlaces';
import { REPO_ROOT } from './helpers/paths';

const PLAYER: Point = { x: 100, z: 50 };
const TALL: NearbyScreen = { height: 900, shadeShown: false, listRoom: 600 };
const SHADE: NearbyScreen = { ...TALL, shadeShown: true };
const SIZE_ORDER = ['portrait', 'bar', 'tile'];

/** Dreamers standing the given meters from the player. */
function standing(away: Record<string, number>): Map<string, Point> {
  return new Map(Object.entries(away).map(([id, meters]) => [id, { x: PLAYER.x, z: PLAYER.z + meters }]));
}

/** `d1` to `d<count>` near the player, the first the nearest, without those in `gone`. */
function crowd(count: number, gone: readonly string[] = []): Map<string, Point> {
  const ids = Array.from({ length: count }, (_, index) => `d${index + 1}`);
  return standing(Object.fromEntries(ids.flatMap((id, index) => (gone.includes(id) ? [] : [[id, 1 + index / 10]]))));
}

function ids(from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `d${from + index}`);
}

describe('who counts as near', () => {
  it('lists a dreamer from 18 m on, until they are past 23 m', () => {
    const places = new NearbyPlaces(false);
    const listedAt = (meters: number): boolean => places.update(standing({ a: meters }), PLAYER, TALL, 0).count === 1;
    expect([18.1, 18, 22.9, 23, 23.1, 22, 18].map(listedAt)).toEqual([false, true, true, true, false, false, true]);
  });

  it('lets a dreamer go before they are so far that the server no longer tells their exact Health', () => {
    const server = readFileSync(resolve(REPO_ROOT, 'packages/server/src/world/spaceActor.ts'), 'utf8');
    const told = Number(/^const NEARBY_VITALS_METERS = (\d+);$/m.exec(server)?.[1]);
    const places = new NearbyPlaces(false);
    expect([18, told].map((meters) => places.update(standing({ a: meters }), PLAYER, TALL, 0).count)).toEqual([1, 0]);
  });

  it('drops one who is gone at once', () => {
    const places = new NearbyPlaces(false);
    places.update(crowd(2), PLAYER, TALL, 0);
    expect(places.update(crowd(2, ['d1']), PLAYER, TALL, 50)).toEqual({ size: 'portrait', places: [undefined, 'd2'], count: 1, more: 0 });
  });
});

describe('the places', () => {
  it('go to those who come together by how near they are', () => {
    expect(new NearbyPlaces(false).update(standing({ far: 9, near: 2, middle: 5 }), PLAYER, TALL, 0).places).toEqual(['near', 'middle', 'far']);
  });

  it('give a newcomer the first empty one, else a new one at the end', () => {
    const places = new NearbyPlaces(false);
    places.update(crowd(4), PLAYER, TALL, 0);
    places.update(crowd(4, ['d2', 'd3']), PLAYER, TALL, 50);
    expect(places.update(crowd(5, ['d2', 'd3']), PLAYER, TALL, 100).places).toEqual(['d1', 'd5', undefined, 'd4']);
    expect(places.update(crowd(5), PLAYER, TALL, 150).places).toEqual(['d1', 'd5', 'd2', 'd4', 'd3']);
  });

  it('leave only from the end, 6 s after they emptied', () => {
    const places = new NearbyPlaces(false);
    places.update(crowd(4), PLAYER, TALL, 0);
    places.update(crowd(4, ['d2']), PLAYER, TALL, 1000);
    expect(places.update(crowd(4, ['d2']), PLAYER, TALL, 60_000).places).toEqual(['d1', undefined, 'd3', 'd4']);
    const without = crowd(4, ['d2', 'd4']);
    places.update(without, PLAYER, TALL, 61_000);
    expect(places.update(without, PLAYER, TALL, 66_999).places).toEqual(['d1', undefined, 'd3', undefined]);
    expect(places.update(without, PLAYER, TALL, 67_000).places).toEqual(['d1', undefined, 'd3']);
  });

  it.each([
    [4, 'portrait'],
    [9, 'tile'],
  ])('are packed through a door, at the size they need behind it, and hold without one, as all but two of %i go', (count, size) => {
    const places = new NearbyPlaces(false);
    places.update(crowd(count), PLAYER, TALL, 0);
    const left = crowd(count, [...ids(1, 2), ...ids(5, count)]);
    const held = places.update(left, PLAYER, TALL, 50);
    expect([held.size, held.places.slice(0, 4)]).toEqual([size, [undefined, undefined, 'd3', 'd4']]);
    places.enterSpace();
    expect(places.update(left, PLAYER, TALL, 100)).toEqual({ size: 'portrait', places: ['d3', 'd4'], count: 2, more: 0 });
    // Packed the once, so the next to go leaves an empty place as ever.
    expect(places.update(standing({ d4: 2 }), PLAYER, TALL, 150).places).toEqual([undefined, 'd4']);
  });
});

describe('the size with a mouse', () => {
  it('shrinks at once for one too many, packing everyone in order, and grows back after 20 s', () => {
    const places = new NearbyPlaces(false);
    expect(places.update(crowd(7), PLAYER, TALL, 0).size).toBe('bar');
    places.update(crowd(8), PLAYER, TALL, 1000);
    expect(places.update(crowd(8, ['d3']), PLAYER, TALL, 2000)).toMatchObject({ size: 'bar', count: 7 });
    expect(places.update(crowd(10, ['d3']), PLAYER, TALL, 3000)).toEqual({ size: 'tile', places: ['d1', 'd2', ...ids(4, 10)], count: 9, more: 0 });
    const eight = crowd(10, ['d3', 'd5']);
    expect(places.update(eight, PLAYER, TALL, 4000).places).toEqual(['d1', 'd2', 'd4', undefined, ...ids(6, 10)]);
    expect(places.update(eight, PLAYER, TALL, 22_999).size).toBe('tile');
    expect(places.update(eight, PLAYER, TALL, 23_000)).toEqual({ size: 'bar', places: ['d1', 'd2', 'd4', ...ids(6, 10)], count: 8, more: 0 });
  });

  it('waits the 20 s for each size by itself', () => {
    const places = new NearbyPlaces(false);
    const sizeOf = (count: number, seconds: number): string => places.update(crowd(count), PLAYER, TALL, seconds * 1000).size;
    expect([sizeOf(9, 0), sizeOf(8, 5), sizeOf(8, 10), sizeOf(5, 11)]).toEqual(['tile', 'tile', 'tile', 'tile']);
    expect([sizeOf(5, 19), sizeOf(5, 20), sizeOf(5, 29), sizeOf(5, 30)]).toEqual(['tile', 'bar', 'bar', 'portrait']);
  });

  it('has room for 40 and counts the rest, who move up as a place empties', () => {
    const places = new NearbyPlaces(false);
    expect(places.update(crowd(45), PLAYER, TALL, 0)).toEqual({ size: 'tile', places: ids(1, 40), count: 45, more: 5 });
    expect(places.update(crowd(45, ['d7']), PLAYER, TALL, 50)).toEqual({ size: 'tile', places: [...ids(1, 6), 'd41', ...ids(8, 40)], count: 44, more: 4 });
  });
});

describe('the height the list has with a mouse', () => {
  const inRoom = (listRoom: number): NearbyScreen => ({ ...TALL, listRoom });

  it('has each size hold only as many as stand in it, down to tiles in fewer rows over the count of the rest', () => {
    const shownIn = (listRoom: number, count: number): string => {
      const { size, places, more } = new NearbyPlaces(false).update(crowd(count), PLAYER, inRoom(listRoom), 0);
      return `${places.length} ${size}, ${more} more`;
    };
    // Three frames with a portrait and two gaps take 160 px, four bars 137 px.
    expect([shownIn(160, 3), shownIn(159, 3), shownIn(137, 4), shownIn(136, 4)]).toEqual([
      '3 portrait, 0 more',
      '3 bar, 0 more',
      '4 bar, 0 more',
      '4 tile, 0 more',
    ]);
    // Three rows of tiles with their gaps and "+N more" take 119 px.
    expect([shownIn(119, 25), shownIn(118, 25), shownIn(0, 25)]).toEqual(['15 tile, 10 more', '10 tile, 15 more', '5 tile, 20 more']);
  });

  it('shrinks the frames at once as it goes, and grows them back 20 s after it was last short', () => {
    const places = new NearbyPlaces(false);
    const sizeIn = (listRoom: number, seconds: number): string => places.update(crowd(5), PLAYER, inRoom(listRoom), seconds * 1000).size;
    expect([sizeIn(270, 0), sizeIn(269, 1), sizeIn(270, 2), sizeIn(270, 20.9), sizeIn(270, 21)]).toEqual(['portrait', 'bar', 'bar', 'bar', 'portrait']);
  });
});

describe("the tiles of a finger's layout", () => {
  it('stand in three rows of five, or two on a low screen or under the frame of the Shade', () => {
    const roomOn = (screen: NearbyScreen): number => new NearbyPlaces(true).update(crowd(20), PLAYER, screen, 0).places.length;
    expect([roomOn({ ...TALL, height: 370 }), roomOn({ ...TALL, height: 369 }), roomOn(SHADE)]).toEqual([15, 10, 10]);
    expect(new NearbyPlaces(true).update(crowd(1), PLAYER, TALL, 0).size).toBe('tile');
  });

  it('take a row that goes into the count and give its places back with it', () => {
    const places = new NearbyPlaces(true);
    const before = crowd(14, ['d12']);
    places.update(crowd(14), PLAYER, TALL, 0);
    const shown = places.update(before, PLAYER, TALL, 50);
    expect(places.update(before, PLAYER, SHADE, 100)).toEqual({ size: 'tile', places: ids(1, 10), count: 13, more: 3 });
    expect(places.update(before, PLAYER, SHADE, 60_000)).toEqual({ size: 'tile', places: ids(1, 10), count: 13, more: 3 });
    expect(places.update(before, PLAYER, TALL, 60_050)).toEqual(shown);
  });

  it('give a place that empties meanwhile to one of the counted, who keeps it as the row returns', () => {
    const places = new NearbyPlaces(true);
    places.update(crowd(13), PLAYER, TALL, 0);
    places.update(crowd(13), PLAYER, SHADE, 50);
    const without = crowd(13, ['d4']);
    const held = [...ids(1, 3), 'd11', ...ids(5, 10)];
    expect(places.update(without, PLAYER, SHADE, 100)).toEqual({ size: 'tile', places: held, count: 12, more: 2 });
    expect(places.update(without, PLAYER, TALL, 150)).toEqual({ size: 'tile', places: [...held, undefined, 'd12', 'd13'], count: 12, more: 0 });
  });
});

describe('traffic of dreamers coming and going', () => {
  const STEP_MS = 100;
  const TRAFFIC_MS = 180_000;
  const GROW_BACK_STEPS = 20_000 / STEP_MS;

  /** Runs three minutes of dreamers walking in and out of reach, some gone and back, then has them all stand still. */
  function run(seed: string, coarse: boolean, among: number): { broken: string[]; joins: number; sizes: Set<string> } {
    const random = seededSequence(hashString(seed));
    const between = (least: number, most: number): number => least + (most - least) * random();
    const walkers = Array.from({ length: among }, (_, index) => ({ id: `d${index}`, away: between(1, 30), goal: between(1, 30), goneUntilMs: 0 }));
    const places = new NearbyPlaces(coarse);
    const broken: string[] = [];
    const sizes = new Set<string>();
    const counts: { atMs: number; count: number }[] = [];
    let joins = 0;
    let screen = TALL;
    let last: NearbyFrameList | undefined;
    const settled = new Set<string>();
    for (let nowMs = 0; nowMs <= TRAFFIC_MS + 60_000; nowMs += STEP_MS) {
      if (nowMs < TRAFFIC_MS) {
        for (const walker of walkers) {
          const left = walker.goal - walker.away;
          walker.away += Math.sign(left) * Math.min(Math.abs(left), 0.4);
          if (left === 0 && random() < 0.02) walker.goal = between(1, 30);
          if (random() < 0.0005) walker.goneUntilMs = nowMs + between(100, 8000);
        }
        if (random() < 0.005) screen = screen === TALL ? SHADE : TALL;
      }
      const inView = walkers.filter(({ goneUntilMs }) => goneUntilMs <= nowMs || nowMs >= TRAFFIC_MS);
      const shown = places.update(standing(Object.fromEntries(inView.map(({ id, away }) => [id, away]))), PLAYER, screen, nowMs);
      const held = shown.places.filter((id) => id !== undefined);
      const flag = (rule: string): number => broken.push(`${nowMs} ms: ${rule}`);

      counts.push({ atMs: nowMs, count: shown.count });
      const largest = Math.max(...counts.slice(-GROW_BACK_STEPS).map(({ count }) => count));
      if (shown.size !== (coarse || largest > 8 ? 'tile' : largest > 5 ? 'bar' : 'portrait')) flag(`${shown.size} for ${largest}`);
      const room = coarse ? (screen === SHADE ? 10 : 15) : [5, 8, 40][SIZE_ORDER.indexOf(shown.size)]!;
      if (shown.places.length > room) flag('more places than there is room for');
      if (held.length !== Math.min(shown.count, room)) flag('someone has neither a place nor a reason to wait');
      if (held.length + shown.more !== shown.count || new Set(held).size !== held.length) flag('the count is off');
      const byId = new Map(inView.map(({ id, away }) => [id, away]));
      if (held.some((id) => (byId.get(id) ?? Number.POSITIVE_INFINITY) > 23.001)) flag('a place for someone who is not near');
      if (shown.count < inView.filter(({ away }) => away < 18).length) flag('someone near is left out');
      const stays = last?.size === shown.size ? last.places : [];
      // A place in a row that just went is no longer there to be held.
      stays.slice(0, room).forEach((id, index) => {
        if (id !== undefined && shown.places.includes(id) && shown.places[index] !== id) flag(`${id} moved`);
      });
      if (last !== undefined) joins += held.filter((id) => !last!.places.includes(id)).length;
      if (nowMs >= TRAFFIC_MS + 21_000) settled.add(JSON.stringify(shown));
      sizes.add(shown.size);
      last = shown;
    }
    if (settled.size !== 1) broken.push('never settled');
    return { broken, joins, sizes };
  }

  it.each([
    { layout: 'a mouse', coarse: false, sizes: SIZE_ORDER },
    { layout: 'a finger', coarse: true, sizes: ['tile'] },
  ])('moves no held place while the size holds, and settles, with $layout', ({ layout, coarse, sizes }) => {
    const runs = [6, 8, 11, 15, 22, 60].map((among) => run(`${layout} ${among}`, coarse, among));
    expect(runs.flatMap(({ broken }) => broken)).toEqual([]);
    expect(Math.min(...runs.map(({ joins }) => joins))).toBeGreaterThan(20);
    expect(new Set(runs.flatMap((each) => [...each.sizes]))).toEqual(new Set(sizes));
  });
});
