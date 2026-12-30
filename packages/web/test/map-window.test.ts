import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { NO_SEEN_GROUND, cellMiddles, distance, rectCenter, sectorRect, seenCellsOf, seenGrid } from '@somnio/core';
import type { Point, SeenGround } from '@somnio/core';
import { outdoorDoorOf } from '@/ui/mapMarks';
import { committedSectors } from '@/splash/sectors';
import { MapPainter, NORTH_TURN } from '@/ui/mapPainter';
import type { MapState } from '@/ui/mapPainter';
import { MapWindow } from '@/ui/mapWindow';
import { placeName } from '@/ui/placeNames';
import { LETTER_PIXELS, heldPictures, recordedContexts, seenFrom, stateOf } from './helpers/mapState';
import type { Op } from './helpers/mapState';
import { clientEntity } from './helpers/worldFixture';

/**
 * The big map, against `happy-dom`, whose canvases have no context: which ground it shows is read from
 * what a recording one is told, and what a mark says from where it was laid out.
 */

const [WIDTH, HEIGHT] = [800, 500];
/** Where the map's canvas stands on the page. */
const [LEFT, TOP] = [100, 60];

let lifetime = new AbortController();

afterEach(() => {
  lifetime.abort();
  lifetime = new AbortController();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const LANDS = committedSectors().filter(({ kind }) => kind === 'outdoor');
const landRect = (name: string) => sectorRect(LANDS.find((sector) => sector.name === name)!);
const everyLandSeen = () => seenFrom(...LANDS.map((sector) => rectCenter(sectorRect(sector))));
const TOWN = rectCenter(landRect('EdariaSquare'));
/** A land over 160 m east of the town, with none beside it once the ground in its middle alone is seen. */
const FAR = rectCenter(landRect('Jungle'));

/** How far a point lies from the middle of the nearest cell seen, in meters. */
const awayFrom = (seen: SeenGround, point: Point): number =>
  Math.min(
    ...LANDS.flatMap((land) => {
      const { columns, rows } = seenGrid(land);
      const [middleOf, isCellSeen] = [cellMiddles(land), seenCellsOf(seen, land)];
      return Array.from({ length: columns * rows }, (_, index) => index).flatMap((index) => (isCellSeen(index) ? [distance(point, middleOf(index))] : []));
    }),
  );

/** Stands in for what tells a part of its new size, and hands back what tells the last one made. */
function resizes(): () => void {
  let report = (): void => undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(resized: () => void) {
        report = resized;
      }

      observe() {}

      disconnect() {}
    },
  );
  onTestFinished(() => void vi.unstubAllGlobals());
  return () => report();
}

/** An open map of 800 x 500 px, painted for `state`, whose frames the test runs. */
function openMap(state: MapState = stateOf(), coarse = false) {
  const records = recordedContexts();
  const clock = { ms: 1000 };
  const map = new MapWindow(
    new MapPainter(),
    coarse,
    () => undefined,
    () => clock.ms,
    lifetime.signal,
  );
  document.body.append(map.window.root);
  const canvas = map.window.root.querySelector<HTMLCanvasElement>('.hud-world-map__ground')!;
  const laidOut = { width: WIDTH, height: HEIGHT };
  vi.spyOn(canvas, 'clientWidth', 'get').mockImplementation(() => laidOut.width);
  vi.spyOn(canvas, 'clientHeight', 'get').mockImplementation(() => laidOut.height);
  vi.spyOn(canvas, 'getBoundingClientRect').mockImplementation(() => new DOMRect(LEFT, TOP, laidOut.width, laidOut.height));
  const shown = { state };
  const frame = (ms = 40): void => {
    clock.ms += ms;
    map.tick(clock.ms, shown.state);
  };
  const open = (): void => {
    map.window.root.classList.remove('hidden');
    frame();
  };
  open();
  /** What the last paint told the map's canvas. */
  const painted = (): Op[] => {
    const ops = records.find((record) => record.canvas === canvas)!;
    return ops.slice(ops.findLastIndex(({ name }) => name === 'setTransform'));
  };
  /** The point of the ground in the map's middle, and how many px a meter has. */
  const look = (): { x: number; z: number; pixelsPerMeter: number } => {
    const ops = painted();
    const [x, z] = ops.filter(({ name }) => name === 'translate')[1]!.args as [number, number];
    return { x: -x, z: -z, pixelsPerMeter: ops.find(({ name }) => name === 'scale')!.args[0] as number };
  };
  /** The point of the ground at a point of the map, in px from its left top corner. */
  const groundAt = (x: number, y: number): Point => {
    const { x: east, z: south, pixelsPerMeter } = look();
    const [right, down] = [(x - WIDTH / 2) / pixelsPerMeter, (y - HEIGHT / 2) / pixelsPerMeter];
    const [cos, sin] = [Math.cos(NORTH_TURN), Math.sin(NORTH_TURN)];
    return { x: east + right * cos + down * sin, z: south - right * sin + down * cos };
  };
  const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): void =>
    void canvas.dispatchEvent(
      new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', button: 0, clientX: LEFT + x, clientY: TOP + y, bubbles: true, ...init }),
    );
  /** Where a pointer that pressed at the map's left top corner goes to take the map's middle this many meters east and south. */
  const pulled = (east: number, south: number): [x: number, y: number] => {
    const { pixelsPerMeter } = look();
    const [cos, sin] = [Math.cos(NORTH_TURN), Math.sin(NORTH_TURN)];
    return [-(east * cos - south * sin) * pixelsPerMeter, -(east * sin + south * cos) * pixelsPerMeter];
  };
  const wheel = (deltaY: number, x: number, y: number): void => {
    // happy-dom's `WheelEvent` carries no place on the page.
    canvas.dispatchEvent(Object.assign(new WheelEvent('wheel', { deltaY, cancelable: true }), { clientX: LEFT + x, clientY: TOP + y }));
    frame();
  };
  const names = (): string[] => painted().flatMap(({ name, args }) => (name === 'fillText' ? [String(args[0])] : []));
  const findMe = (): void => {
    [...map.window.root.querySelectorAll('button')].find((node) => node.textContent === 'Find me')!.click();
    frame();
  };
  return { map, records, canvas, laidOut, shown, frame, open, painted, look, groundAt, pointer, pulled, wheel, names, findMe };
}

function expectNear(point: Point, expected: Point): void {
  expect([point.x, point.z].map((side) => Math.round(side * 100) / 100)).toEqual([expected.x, expected.z].map((side) => Math.round(side * 100) / 100));
}

describe('what the big map shows', () => {
  it('opens round the player, and names the lands with ground seen alone, each over its middle', () => {
    const west = { x: landRect('EdariaSquare').x - 5, z: 20 };
    const { look, names, painted } = openMap(stateOf({ seen: seenFrom(west), self: { at: west, facing: 0 } }));
    expectNear(look(), west);
    expect(names().toSorted()).toEqual(['Edaria', 'West Meadow']);
    const town = landRect('EdariaSquare');
    const { x, z, pixelsPerMeter } = look();
    const [east, south] = [(town.x + town.width / 2 - x) * pixelsPerMeter, (town.z + town.depth / 2 - z) * pixelsPerMeter];
    const [, across, down] = painted().find(({ name, args }) => name === 'fillText' && args[0] === 'Edaria')!.args as [string, number, number];
    expect(across).toBeCloseTo(east * Math.cos(NORTH_TURN) - south * Math.sin(NORTH_TURN), 5);
    expect(down).toBeLessThan(east * Math.sin(NORTH_TURN) + south * Math.cos(NORTH_TURN));
  });

  it('shows a player in a room at the door outdoors the room is reached by, and none of the bodies in the room', () => {
    const joris = clientEntity({ id: 'joris', kind: 'peer', name: 'Joris', position: { x: 2, z: 2 } });
    const { map, look, pointer, shown, frame } = openMap(
      stateOf({ spaceId: 'EdariaInn', self: { at: { x: 2, z: 2 }, facing: 0 }, entities: new Map([[joris.id, joris]]) }),
    );
    const door = outdoorDoorOf('EdariaInn')!.at;
    expectNear(look(), door);
    pointer('pointermove', WIDTH / 2, HEIGHT / 2);
    expect(map.tip()).toBeUndefined();
    shown.state = stateOf({ self: { at: door, facing: 0 }, entities: new Map([[joris.id, { ...joris, position: door }]]) });
    frame();
    expect(map.tip()?.tip.lines).toContain('Joris');
  });

  it('leaves out names that would run into each other, and keeps the same ones as it is dragged', () => {
    const all = everyLandSeen();
    const { names, painted, wheel, pointer, frame } = openMap(stateOf({ seen: all }));
    const near = names();
    expect(near).toHaveLength(all.size);
    for (let turn = 0; turn < 12; turn += 1) wheel(100, WIDTH / 2, HEIGHT / 2);
    const far = names();
    expect(far).toContain(placeName('EdariaSquare'));
    expect(far.length).toBeLessThan(near.length);
    const boxes = painted()
      .filter(({ name }) => name === 'fillText')
      .map(({ args }) => ({ half: (String(args[0]).length * LETTER_PIXELS) / 2, x: args[1] as number, y: args[2] as number }));
    const meeting = boxes.flatMap((a, index) => boxes.slice(index + 1).filter((b) => Math.abs(a.x - b.x) < a.half + b.half && Math.abs(a.y - b.y) < 17));
    expect(meeting).toEqual([]);
    pointer('pointerdown', 400, 250);
    pointer('pointermove', 100, 50);
    frame();
    expect(names()).toEqual(far);
  });

  it('takes a land whose stored bits do not fit its grid for one not seen', () => {
    const pictures = heldPictures();
    const seen = new Map(LANDS.map(({ name }) => [name, new Uint8Array(3).fill(0xff)]));
    /** The lands named and pictured, and where a drag as far as it goes ends. */
    const showing = (state: MapState) => {
      const { look, names, pointer, frame } = openMap(state);
      const named = names();
      pointer('pointerdown', 10, 10);
      pointer('pointermove', 10, 4000);
      pointer('pointermove', 4000, 4000);
      frame();
      return { named, end: look() };
    };
    const nothingSeen = showing(stateOf());
    const asked = pictures.asked().toSorted();
    expect(asked.length).toBeLessThan(LANDS.length);
    expect(showing(stateOf({ seen }))).toEqual(nothingSeen);
    expect([...new Set(pictures.asked())].toSorted()).toEqual(asked);
  });

  it('draws each picture of its legend again once the browser gives the canvas back blank', () => {
    const { map, records } = openMap();
    const legend = records.filter(({ canvas }) => map.window.root.querySelector('.hud-world-map__legend')!.contains(canvas));
    expect(legend).toHaveLength(7);
    const drawn = legend.map((ops) => ops.splice(0));
    // Some browsers say so of a picture that is still there.
    const cleared = drawn.map((ops) => ops.findIndex(({ name }) => name === 'clearRect'));
    expect(drawn.map((ops, index) => cleared[index]! >= 0 && !ops.slice(0, cleared[index]).some(({ name }) => /^(fill|stroke)/.test(name)))).toEqual(
      legend.map(() => true),
    );
    for (const { canvas } of legend) canvas.dispatchEvent(new Event('contextrestored'));
    expect(legend.map((ops) => [...ops])).toEqual(drawn);
  });

  it('is painted at its new size in the next frame once it is laid out another way', () => {
    const report = resizes();
    const { canvas, laidOut, frame } = openMap();
    expect([canvas.width, canvas.height]).toEqual([WIDTH, HEIGHT]);
    Object.assign(laidOut, { width: 600, height: 400 });
    report();
    frame(8);
    expect([canvas.width, canvas.height]).toEqual([600, 400]);
  });

  it('shows some of an explored land again once it is laid out much lower', () => {
    const report = resizes();
    const seen = seenFrom(FAR);
    const { laidOut, look, pointer, pulled, frame } = openMap(stateOf({ seen, self: { at: TOWN, facing: 0 } }));
    pointer('pointerdown', 0, 0);
    pointer('pointermove', ...pulled(60, 0));
    frame();
    const { pixelsPerMeter } = look();
    const height = 150;
    expect(awayFrom(seen, look())).toBeGreaterThan(height / 2 / pixelsPerMeter);
    laidOut.height = height;
    report();
    frame();
    expect(awayFrom(seen, look())).toBeLessThan(height / 2 / pixelsPerMeter);
  });

  it('opens round the player again after it was dragged and zoomed', () => {
    const { map, look, wheel, open } = openMap();
    const before = look();
    wheel(-300, 700, 100);
    expect(look()).not.toEqual(before);
    map.window.root.classList.add('hidden');
    map.closed();
    open();
    expect(look()).toEqual(before);
  });
});

describe('moving the big map', () => {
  it('moves the ground with a drag from one frame to the next, and back round the player on Find me', () => {
    const { look, groundAt, pointer, frame, findMe } = openMap(stateOf({ seen: seenFrom({ x: 60, z: 20 }) }));
    const before = look();
    const grabbed = groundAt(300, 200);
    pointer('pointerdown', 300, 200);
    pointer('pointermove', 260, 170);
    pointer('pointermove', 240, 210);
    // Ahead of the next look at what moves on the map.
    frame(8);
    expectNear(groundAt(240, 210), grabbed);
    pointer('pointerup', 240, 210);
    pointer('pointermove', 500, 400);
    frame();
    expectNear(groundAt(240, 210), grabbed);
    findMe();
    expect(look()).toEqual(before);
  });

  it('keeps its middle on the lands with ground seen, however far it is dragged', () => {
    const { look, pointer, frame } = openMap(stateOf({ seen: NO_SEEN_GROUND }));
    const town = landRect('EdariaSquare');
    pointer('pointerdown', 10, 10);
    for (let pull = 0; pull < 20; pull += 1) pointer('pointermove', 10, 10 + 400 * (pull + 1));
    frame();
    const { x, z } = look();
    expect([x, z].map(Math.round)).toEqual([town.x, town.z].map(Math.round));
  });

  it('keeps some explored ground in view wherever it is dragged, and goes over from one land to the next', () => {
    const meadow = rectCenter(landRect('BlossomMeadow'));
    const seen = seenFrom(meadow, FAR);
    const { look, pointer, pulled, wheel, frame, findMe } = openMap(stateOf({ seen, self: { at: TOWN, facing: 0 } }));
    for (let turn = 0; turn < 20; turn += 1) wheel(-100, WIDTH / 2, HEIGHT / 2);
    /** Drags the map so its middle goes this many meters east and south. */
    const drag = (east: number, south: number): void => {
      pointer('pointerdown', 0, 0);
      pointer('pointermove', ...pulled(east, south));
      pointer('pointerup', 0, 0);
      frame();
    };
    drag(meadow.x - TOWN.x, meadow.z - TOWN.z);
    expectNear(look(), meadow);

    const lost: string[] = [];
    for (let degrees = 0; degrees < 360; degrees += 15) {
      findMe();
      const [east, south] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
      for (let pull = 1; pull <= 20; pull += 1) {
        drag(25 * east, 25 * south);
        const middle = look();
        const nearest = awayFrom(seen, middle);
        if (nearest > HEIGHT / 2 / middle.pixelsPerMeter) lost.push(`${degrees} degrees, pull ${pull}: ${nearest} m from any ground seen`);
      }
    }
    expect(lost).toEqual([]);
  });

  it('gets over a wide gap between two explored lands with one slow drag, showing some of either after every move', () => {
    const seen = seenFrom(FAR);
    const { look, pointer, pulled, frame } = openMap(stateOf({ seen, self: { at: TOWN, facing: 0 } }));
    const [x, y] = pulled(FAR.x - TOWN.x, FAR.z - TOWN.z);
    const lost: string[] = [];
    pointer('pointerdown', 0, 0);
    for (let move = 1; move <= 100; move += 1) {
      pointer('pointermove', (x * move) / 100, (y * move) / 100);
      frame();
      const nearest = awayFrom(seen, look());
      if (nearest > HEIGHT / 2 / look().pixelsPerMeter) lost.push(`move ${move}: ${nearest} m from any ground seen`);
    }
    expect(lost).toEqual([]);
    expectNear(look(), FAR);
  });

  describe('dragged on past where it stops', () => {
    /** The map with the town and a far land explored, held by a mouse that went 60 m east of the town's middle and 20 m past where the map stopped. */
    function stopped() {
      const report = resizes();
      const map = openMap(stateOf({ seen: seenFrom(FAR), self: { at: TOWN, facing: 0 } }));
      const { look, pointer, pulled, frame } = map;
      const [x, y] = pulled(83, 0);
      pointer('pointerdown', 0, 0);
      pointer('pointermove', x, y);
      frame();
      expect(look().x).toBeLessThan(TOWN.x + 65);
      return { ...map, report, at: { x, y }, letGo: () => pointer('pointerup', x, y) };
    }

    it('opens round the player again, and stays there as it is told its size', () => {
      const { map, look, open, report, frame, letGo } = stopped();
      letGo();
      map.window.root.classList.add('hidden');
      map.closed();
      open();
      expectNear(look(), TOWN);
      report();
      frame();
      expectNear(look(), TOWN);
    });

    it.each(['held', 'let go'])('stays where it is while it is laid out taller, the drag %s', (how) => {
      const { laidOut, look, report, frame, letGo } = stopped();
      const before = look();
      if (how === 'let go') letGo();
      laidOut.height = 700;
      report();
      frame();
      expect(look()).toEqual(before);
    });

    it('zooms about its middle by a second finger that comes down across it', () => {
      const { look, pointer, frame, at } = stopped();
      const { x, z, pixelsPerMeter } = look();
      /** A point a share of the way from the map's middle to the held pointer, or across from it. */
      const along = (share: number): [x: number, y: number] => [WIDTH / 2 + (at.x - WIDTH / 2) * share, HEIGHT / 2 + (at.y - HEIGHT / 2) * share];
      pointer('pointerdown', ...along(-1), { pointerId: 2 });
      pointer('pointermove', ...along(0.5));
      pointer('pointermove', ...along(-0.5), { pointerId: 2 });
      frame();
      expect(look().pixelsPerMeter).toBeCloseTo(pixelsPerMeter / 2, 5);
      expectNear(look(), { x, z });
    });

    it('starts from what it shows with the next press', () => {
      const { look, pointer, pulled, frame, letGo } = stopped();
      const { x, z } = look();
      letGo();
      pointer('pointerdown', 0, 0);
      pointer('pointermove', ...pulled(-10, 0));
      frame();
      expectNear(look(), { x: x - 10, z });
    });

    it('zooms about the pointer by the wheel', () => {
      const { groundAt, wheel, letGo } = stopped();
      letGo();
      const under = groundAt(450, 220);
      wheel(50, 450, 220);
      expectNear(groundAt(450, 220), under);
    });

    it('comes back round the player on Find me', () => {
      const { look, findMe } = stopped();
      findMe();
      expectNear(look(), TOWN);
    });
  });

  it.each([
    ['the window loses the focus', () => window.dispatchEvent(new Event('blur'))],
    ['the browser takes the pointer', () => window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }))],
  ])('lets go of a drag as %s', (_, interrupt) => {
    const { look, pointer, frame } = openMap();
    const before = look();
    pointer('pointerdown', 300, 200);
    pointer('pointermove', 280, 190);
    frame();
    const dragged = look();
    expect(dragged).not.toEqual(before);
    interrupt();
    pointer('pointermove', 240, 150);
    frame();
    expect(look()).toEqual(dragged);
  });

  it('zooms by the wheel about the pointer, between 1.6 and 16 px a meter', () => {
    const { look, groundAt, wheel } = openMap();
    const under = groundAt(450, 220);
    wheel(-100, 450, 220);
    expect(look().pixelsPerMeter).toBeCloseTo(4.6 * 1.245, 1);
    expectNear(groundAt(450, 220), under);
    for (let turn = 0; turn < 20; turn += 1) wheel(-100, 450, 220);
    expect(look().pixelsPerMeter).toBe(16);
    expectNear(groundAt(450, 220), under);
    for (let turn = 0; turn < 20; turn += 1) wheel(100, 400, 250);
    expect(look().pixelsPerMeter).toBe(1.6);
  });

  it('zooms and moves by two fingers, the ground under them staying there', () => {
    const { look, groundAt, pointer, frame } = openMap(stateOf(), true);
    const finger = (pointerId: number) => ({ pointerId, pointerType: 'touch' });
    const [left, right] = [groundAt(360, 240), groundAt(440, 240)];
    const { pixelsPerMeter } = look();
    pointer('pointerdown', 360, 240, finger(1));
    pointer('pointerdown', 440, 240, finger(2));
    pointer('pointermove', 330, 260, finger(1));
    pointer('pointermove', 490, 260, finger(2));
    frame();
    expect(look().pixelsPerMeter).toBeCloseTo(2 * pixelsPerMeter, 5);
    expectNear(groundAt(330, 260), left);
    expectNear(groundAt(490, 260), right);
    // One lifted, the other drags on from where it is.
    pointer('pointerup', 330, 260, finger(1));
    pointer('pointermove', 500, 270, finger(2));
    frame();
    expect(look().pixelsPerMeter).toBeCloseTo(2 * pixelsPerMeter, 5);
    expectNear(groundAt(500, 270), right);
  });

  it('goes on from two fingers held where they are once it is laid out narrower', () => {
    const report = resizes();
    const { laidOut, look, pointer, frame } = openMap(stateOf(), true);
    const { pixelsPerMeter } = look();
    pointer('pointerdown', 330, 250, { pointerId: 1, pointerType: 'touch' });
    pointer('pointerdown', 470, 250, { pointerId: 2, pointerType: 'touch' });
    laidOut.width = 600;
    report();
    frame();
    pointer('pointermove', 331, 250, { pointerId: 1, pointerType: 'touch' });
    frame();
    expect(look().pixelsPerMeter).toBeCloseTo((pixelsPerMeter * 139) / 140, 5);
  });
});

describe('what the big map says', () => {
  const mira = (at: Point): MapState => stateOf({ entities: new Map([['mira', clientEntity({ id: 'mira', kind: 'peer', name: 'Mira', position: at })]]) });
  const player = stateOf().self.at;
  const cursorOf = ({ window }: MapWindow): string | undefined => /cursor-\w+/.exec(window.root.querySelector('canvas')!.className)?.[0];

  it('says a mark a mouse rests on under a pointing gauntlet, over the mark, and nothing on the ground, which has its name written on it, nor while the map is dragged', () => {
    const { map, pointer } = openMap(mira(player));
    pointer('pointermove', WIDTH / 2 + 4, HEIGHT / 2);
    const { tip, box } = map.tip()!;
    expect(tip.title).toBe('Mira');
    expect([box.left + box.width / 2, box.top + box.height / 2]).toEqual([LEFT + WIDTH / 2, TOP + HEIGHT / 2]);
    expect(cursorOf(map)).toBe('cursor-point');
    pointer('pointermove', WIDTH / 2 + 30, HEIGHT / 2 + 4);
    expect(map.tip()).toBeUndefined();
    expect(cursorOf(map)).toBe('cursor-open');
    pointer('pointermove', WIDTH / 2, HEIGHT / 2);
    pointer('pointerdown', WIDTH / 2, HEIGHT / 2);
    expect(map.tip()).toBeUndefined();
  });

  it('says the mark under a mouse again once it lets go there after a click or a drag, and not where it lets go over something else', () => {
    const { map, pointer, frame } = openMap(mira(player));
    const [x, y] = [WIDTH / 2, HEIGHT / 2];
    pointer('pointerdown', x, y);
    expect(map.tip()).toBeUndefined();
    pointer('pointerup', x, y);
    expect(map.tip()?.tip.title).toBe('Mira');
    expect(cursorOf(map)).toBe('cursor-point');
    pointer('pointerdown', x, y);
    pointer('pointermove', x + 50, y + 20);
    pointer('pointerup', x + 50, y + 20);
    frame();
    expect(map.tip()?.tip.title).toBe('Mira');
    pointer('pointerdown', x + 50, y + 20);
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: LEFT + x + 50, clientY: TOP + y + 20 }));
    expect(map.tip()).toBeUndefined();
    expect(cursorOf(map)).toBe('cursor-open');
  });

  it('says nothing for a resting mouse once the map is laid out another way, until the mouse moves', () => {
    const report = resizes();
    const { map, laidOut, pointer, frame } = openMap(mira(player));
    pointer('pointermove', WIDTH / 2, HEIGHT / 2);
    expect(map.tip()?.tip.title).toBe('Mira');
    Object.assign(laidOut, { width: 600, height: 150 });
    report();
    frame();
    expect(map.tip()).toBeUndefined();
    pointer('pointermove', 300, 75);
    expect(map.tip()?.tip.title).toBe('Mira');
  });

  it('says a mark a finger tapped for 4 s, and none one slid from', () => {
    const { map, pointer, frame } = openMap(mira(player), true);
    const [x, y] = [WIDTH / 2, HEIGHT / 2];
    const touch = { pointerType: 'touch' };
    pointer('pointermove', x, y, touch);
    expect(map.tip()).toBeUndefined();
    pointer('pointerdown', x, y, touch);
    pointer('pointerup', x, y, touch);
    frame(3990);
    expect(map.tip()?.tip.title).toBe('Mira');
    frame(10);
    expect(map.tip()).toBeUndefined();
    pointer('pointerdown', x, y, touch);
    pointer('pointermove', x + 40, y, touch);
    pointer('pointermove', x, y, touch);
    pointer('pointerup', x, y, touch);
    frame();
    expect(map.tip()).toBeUndefined();
  });

  it('says nothing of a mark that comes to lie where a finger tapped, by Find me or by walking there', () => {
    const peer = (id: string, name: string, position: Point) => [id, clientEntity({ id, kind: 'peer', name, position })] as const;
    const [mira, joris] = [peer('mira', 'Mira', player), peer('joris', 'Joris', { x: player.x + 10, z: player.z })];
    const { map, shown, pointer, pulled, frame, findMe } = openMap(stateOf({ entities: new Map([mira, joris]) }), true);
    const slide = (x: number, y: number): void => {
      pointer('pointerdown', 0, 0, { pointerType: 'touch' });
      pointer('pointermove', x, y, { pointerType: 'touch' });
      pointer('pointerup', x, y, { pointerType: 'touch' });
      frame();
    };
    const tapMiddle = (): string | undefined => {
      pointer('pointerdown', WIDTH / 2, HEIGHT / 2, { pointerType: 'touch' });
      pointer('pointerup', WIDTH / 2, HEIGHT / 2, { pointerType: 'touch' });
      frame();
      return map.tip()?.tip.title;
    };
    slide(...pulled(10, 0));
    expect(tapMiddle()).toBe('Joris');
    findMe();
    expect(map.tip()).toBeUndefined();
    expect(tapMiddle()).toBe('Mira');

    shown.state = stateOf({ entities: new Map([joris]) });
    expect(tapMiddle()).toBeUndefined();
    shown.state = stateOf({ entities: new Map([mira, joris]) });
    frame();
    expect(map.tip()).toBeUndefined();
  });
});
