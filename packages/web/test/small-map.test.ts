import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OUTDOOR_SPACE_ID,
  QUEST_IDS,
  TOWN_SECTOR,
  distance,
  isSeen,
  placedFixtures,
  quest,
  rectCenter,
  rectDistance,
  reveal,
  sectorOrigin,
  sectorRect,
  seenGrid,
} from '@somnio/core';
import type { Bounty, Point, Sector, SeenGround } from '@somnio/core';
import type { MapPin } from '@/ui/mapMarks';
import { questTitle } from '@/ui/questText';
import { committedSectors } from '@/splash/sectors';
import { MapPainter, NORTH_TURN, PaintedMap } from '@/ui/mapPainter';
import type { MapState, MapView } from '@/ui/mapPainter';
import { SmallMap } from '@/ui/smallMap';
import type { ClientEntity } from '@/client';
import { heldPictures, recordedContexts, seenFrom, stateOf } from './helpers/mapState';
import type { CanvasOps, Op } from './helpers/mapState';
import { clientEntity } from './helpers/worldFixture';

/**
 * The round map at the top right, against `happy-dom`, whose canvases have no context: what it says
 * under a mouse comes from where its marks were laid out, and what it paints from a context that
 * records what it is told. How it looks is a browser's to show.
 */

const LANDS = committedSectors().filter(({ kind }) => kind === 'outdoor');
const ROOMS = committedSectors().filter(({ kind }) => kind === 'interior');
const land = (name: string): Sector => committedSectors().find((sector) => sector.name === name)!;
const cellsOf = (sector: Sector): number => seenGrid(sector).columns * seenGrid(sector).rows;

function bitsSet(bytes: Uint8Array = new Uint8Array()): number {
  return bytes.reduce((sum, byte) => sum + byte.toString(2).replaceAll('0', '').length, 0);
}

function entities(...bodies: ClientEntity[]): MapState['entities'] {
  return new Map(bodies.map((body) => [body.id, body]));
}

const peer = (name: string, position: Point): ClientEntity => clientEntity({ id: name, kind: 'peer', name, position });

/** A map of 184 px with its left top corner at 1000, 16, and a mouse over it. */
function mapWithMouse() {
  const map = new SmallMap(new MapPainter(), false, () => undefined);
  vi.spyOn(map.root, 'getBoundingClientRect').mockReturnValue(new DOMRect(1000, 16, 184, 184));
  const middle = { x: 1000 + 92, y: 16 + 92 };
  const move = (x: number, y: number, pointerType = 'mouse'): void =>
    void map.root.dispatchEvent(new PointerEvent('pointermove', { clientX: middle.x + x, clientY: middle.y + y, pointerType }));
  return { map, move, says: () => map.tip()?.tip };
}

const paints = (ops: Op[]): number => ops.filter(({ name }) => name === 'setTransform').length;

/** The record of the canvas the cloud is cut out of. */
const cutOf = (records: CanvasOps[]): CanvasOps =>
  records.find((record) => record.some(({ name, args }) => name === 'globalCompositeOperation' && args[0] === 'destination-out'))!;

/** The cells cut from the cloud since it last lay whole, and how many draws it took in all. */
function cloudCuts(records: CanvasOps[]): { cut: number; drawn: number } {
  const ops = cutOf(records);
  const laid = ops.findLastIndex(({ name, args }) => name === 'globalCompositeOperation' && args[0] === 'copy');
  return { cut: ops.slice(laid + 2).filter(({ name }) => name === 'drawImage').length, drawn: ops.filter(({ name }) => name === 'drawImage').length };
}

afterEach(() => vi.restoreAllMocks());

describe('what the small map says under a mouse', () => {
  it('names the mark there, turned as the camera shows the world, and stands beside the whole map, level with it', () => {
    const { map, move, says } = mapWithMouse();
    // 30 m reach across the 75.44 px of the ring's hole, and north lies 35 degrees right of the screen's top.
    const pixels = (10 * 184 * 0.82) / 2 / 30;
    const state = stateOf();
    const at = { x: state.self.at.x, z: state.self.at.z - 10 };
    map.tick(0, { ...state, entities: entities(peer('Mira', at)) });
    move(pixels * Math.sin(NORTH_TURN), -pixels * Math.cos(NORTH_TURN));
    expect(says()?.title).toBe('Mira');
    const { box } = map.tip()!;
    expect([box.left, box.width]).toEqual([1000, 184]);
    expect(box.top + box.height / 2).toBeCloseTo(16 + 92 - pixels * Math.cos(NORTH_TURN), 5);
  });

  it('keeps saying it over ticks without a move, follows what moves under the mouse, and says nothing once the mouse has left or the map gave way', () => {
    const { map, move, says } = mapWithMouse();
    const state = stateOf();
    const beside = (meters: number) => ({ ...state, entities: entities(peer('Mira', { x: state.self.at.x + meters, z: state.self.at.z })) });
    move(0, 0);
    map.tick(0, beside(0));
    map.tick(100, beside(0));
    expect(says()?.title).toBe('Mira');
    map.tick(200, beside(12));
    expect(says()?.title).toBe('Edaria');
    map.tick(300, beside(0));
    map.root.classList.add('hidden');
    expect(says()).toBeUndefined();
    map.root.classList.remove('hidden');
    map.root.dispatchEvent(new PointerEvent('pointerleave'));
    expect(says()).toBeUndefined();
    // A finger has no hover, and its tap opens the big map.
    move(0, 0, 'touch');
    expect(says()).toBeUndefined();
  });

  it('names the place the ground lies in where it is seen, and nothing on the cloud', () => {
    const { map, move, says } = mapWithMouse();
    const west = { x: sectorRect(land('EdariaSquare')).x - 5, z: 20 };
    map.tick(0, stateOf({ seen: seenFrom(west), self: { at: west, facing: 0 } }));
    move(0, 0);
    expect(says()).toEqual({ title: 'West Meadow', lines: [] });
    map.tick(100, stateOf({ self: { at: west, facing: 0 } }));
    expect(says()).toBeUndefined();
  });

  it('says nothing in a room this build does not know', () => {
    const { map, move, says } = mapWithMouse();
    move(0, 0);
    map.tick(0, stateOf());
    expect(says()?.title).toBe('Edaria');
    map.tick(100, stateOf({ spaceId: 'NoSuchRoom' }));
    expect(says()).toBeUndefined();
  });

  it('names the dreamer who took the place of another, though nothing is painted again', () => {
    const records = recordedContexts();
    const { map, move, says } = mapWithMouse();
    const { at } = stateOf().self;
    move(0, 0);
    map.tick(0, stateOf({ entities: entities(peer('Mira', at)) }));
    expect(says()?.title).toBe('Mira');
    map.tick(100, stateOf({ entities: entities(peer('Joris', at)) }));
    expect(says()?.title).toBe('Joris');
    expect(paints(records[0]!)).toBe(1);
  });

  it('says the nearest of several marks first and the others by name under it, one with the same words once', () => {
    const { map, move, says } = mapWithMouse();
    const state = stateOf({ seen: seenFrom({ x: 58, z: 30 }), self: { at: { x: 58, z: 30 }, facing: 0 } });
    const wisp = (id: string, x: number) => clientEntity({ id, kind: 'monster', name: 'Petal Wisp', position: { x, z: 30 } });
    const hunted = {
      ...state,
      entities: entities(wisp('monster:1', 58), wisp('monster:2', 58.5), peer('Joris', { x: 59, z: 30 })),
      hunters: new Set(['monster:1', 'monster:2']),
    };
    map.tick(0, hunted);
    move(0, 0);
    expect(says()).toEqual({ title: 'Petal Wisp', lines: ['It is after you.', 'Joris'] });
  });

  it('names six of a crowd on one spot at most', () => {
    const { map, move, says } = mapWithMouse();
    const names = ['Mira', 'Joris', 'Bren', 'Cato', 'Dara', 'Edda', 'Finn', 'Gero'];
    map.tick(0, stateOf({ entities: entities(...names.map((name) => peer(name, stateOf().self.at))) }));
    move(0, 0);
    expect(says()).toEqual({ title: 'Mira', lines: ['Joris', 'Bren', 'Cato', 'Dara', 'Edda'] });
  });

  it('shows a pin past the rim at the rim, where it says what it does', () => {
    const { map, move, says } = mapWithMouse();
    // Libus waits behind a door of the town, far east of the player.
    map.tick(0, stateOf({ self: { at: { x: -60, z: 20 }, facing: 0 } }));
    const said = new Set<string | undefined>();
    for (let degrees = 0; degrees < 360; degrees += 3) {
      move(67 * Math.cos((degrees * Math.PI) / 180), 67 * Math.sin((degrees * Math.PI) / 180));
      said.add(says()?.title);
    }
    expect(said).toContain(questTitle(quest('newcomer-errand')));
  });
});

describe('an area half under the cloud', () => {
  const view: MapView = {
    spaceId: OUTDOOR_SPACE_ID,
    middle: { x: 0, z: 0 },
    pixelsPerMeter: 4,
    width: 400,
    height: 400,
    round: false,
    markScale: 1,
    named: false,
  };
  const says = { title: 'The First Green', lines: ['Petal Wisps: 2/5'] };

  // The Blossom Meadow's cells are seen as far as x = 40.96 + 4 cells.
  const meadow = land('BlossomMeadow');
  const origin = sectorOrigin(meadow);
  const { columns, rows } = seenGrid(meadow);
  const bits = new Uint8Array(Math.ceil((columns * rows) / 8));
  for (let index = 0; index < columns * rows; index += 1) if (index % columns < 4) bits[index >> 3]! |= 1 << (index & 7);
  const edge = origin.x + 4 * 2.56;
  const ground = { spaceId: OUTDOOR_SPACE_ID, seen: new Map([[meadow.name, bits]]) };

  it.each([
    ['on the seen side', edge - 1],
    ['under the cloud', edge + 1],
  ])('answers a mouse on its seen half alone with its middle %s', (_, x) => {
    const at = { x, z: origin.z + 20 };
    const map = new PaintedMap(
      { ...view, middle: at },
      { ground, self: { at, facing: 0 }, dots: [], pins: [], areas: [{ space: OUTDOOR_SPACE_ID, at, radius: 6, says, quests: ['the-first-green'] }] },
    );
    /** What the map says at a point of the ground, in meters east of the cloud's edge. */
    const saidAt = (meters: number) => {
      const east = (edge + meters - at.x) * view.pixelsPerMeter;
      return map.marksAt({ x: east * Math.cos(NORTH_TURN), y: east * Math.sin(NORTH_TURN) })?.says;
    };
    expect([-8, -4, -0.5, 0.5, 4, 8].map(saidAt)).toEqual([undefined, says, says, undefined, undefined, undefined]);
  });
});

describe('what the small map paints', () => {
  it('paints once more only where something it shows changed, and looks at most every 33 ms', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const at = stateOf().self.at;
    const facing = (degrees: number): MapState => stateOf({ self: { at, facing: degrees } });
    map.tick(0, facing(0));
    const ops = records[0]!;
    expect(paints(ops)).toBe(1);
    for (let ms = 16; ms < 1000; ms += 16) map.tick(ms, facing(0));
    expect(paints(ops)).toBe(1);
    for (let frame = 0; frame < 60; frame += 1) map.tick(1000 + frame * 8, facing(frame));
    expect(paints(ops)).toBe(1 + 15);
  });

  it('paints once more where the quests alone changed', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const state = stateOf();
    map.tick(0, state);
    map.tick(100, state);
    expect(paints(records[0]!)).toBe(1);
    map.tick(200, { ...state, quests: { active: [{ questId: 'newcomer-errand', progress: [1, 0, 1, 1, 1] }], done: [], bounties: [] } });
    expect(paints(records[0]!)).toBe(2);
  });

  it.each(['dreamer', 'hunter'] as const)('paints nothing for a %s past its rim who moves, and again for one within it', (look) => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const { x, z } = stateOf().self.at;
    let ms = 0;
    const paintsWith = (east: number): number => {
      const at = { x: x + east, z };
      const body = look === 'dreamer' ? peer('Mira', at) : clientEntity({ id: 'wisp', kind: 'monster', name: 'Petal Wisp', position: at });
      map.tick((ms += 100), stateOf({ entities: entities(body), hunters: new Set(['wisp']) }));
      return paints(records[0]!);
    };
    expect([-40, -42, -44, -10, -12].map(paintsWith)).toEqual([1, 1, 1, 2, 3]);
  });

  it('turns the arrow of the player the way they face, as the screen shows the world', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const { at } = stateOf().self;
    /** How far the arrow is turned from the top of the screen, clockwise in whole degrees from 0 to 359. */
    const turnedFor = (facing: number, index: number): number => {
      map.tick(index * 100, stateOf({ self: { at, facing } }));
      const [radians] = records[0]!.findLast(({ name }) => name === 'rotate')!.args as [number];
      return (Math.round((radians * 180) / Math.PI) + 360) % 360;
    };
    const north = Math.round((NORTH_TURN * 180) / Math.PI);
    const facings = { north: 180, east: 90, south: 0 };
    expect(Object.values(facings).map(turnedFor)).toEqual([north, north + 90, north + 180]);
  });

  it('lays the cloud over the lands and the areas, and under the dots', async () => {
    const pictures = heldPictures();
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const at = { x: 58, z: 20 };
    const state = stateOf({
      seen: seenFrom(at),
      self: { at, facing: 0 },
      quests: { active: [{ questId: 'the-first-green', progress: [0] }], done: QUEST_IDS, bounties: [] },
      entities: entities(peer('Mira', at)),
    });
    map.tick(0, state);
    await pictures.load('BlossomMeadow');
    const from = records[0]!.length;
    map.tick(100, state);
    const cover = cutOf(records).canvas;
    const layers = records[0]!.slice(from).flatMap(({ name, args }) => {
      if (name === 'drawImage' && args[0] === cover) return ['cloud'];
      if (name === 'drawImage' && !(args[0] instanceof HTMLCanvasElement)) return ['land'];
      // No dot is as large as an area's circle.
      return name === 'arc' ? [(args[2] as number) > 5 ? 'area' : 'dot'] : [];
    });
    expect(layers.filter((layer, index) => layer !== layers[index - 1])).toEqual(['land', 'area', 'cloud', 'dot']);
  });

  it.each([
    ['pulses the mark', false, 3],
    ['holds the mark still for a player who asked for less motion, the one', true, 1],
  ])('%s of a nightmare after the player', (_, reduced, times) => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({ matches: reduced && query.includes('reduced-motion') }) as MediaQueryList);
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const wisp = clientEntity({ id: 'monster:1', kind: 'monster', name: 'Petal Wisp', position: stateOf().self.at });
    const hunted = stateOf({ entities: entities(wisp), hunters: new Set(['monster:1']) });
    for (const ms of [0, 100, 200]) map.tick(ms, hunted);
    expect(paints(records[0]!)).toBe(times);
  });

  it('cuts only cells newly seen from the cloud, and lays it whole again for a dreamer who has not seen what it was cut for', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const town = cellsOf(land(TOWN_SECTOR));
    const [first, then, other] = [
      { x: 55, z: 20 },
      { x: 58, z: 20 },
      { x: 20, z: -20 },
    ];
    const seenCells = (seen: SeenGround): number =>
      LANDS.filter(({ name }) => name !== TOWN_SECTOR).reduce((cells, { name }) => cells + bitsSet(seen.get(name)), 0);
    const mine = seenFrom(first);
    const more = reveal(mine, LANDS, then).seen;
    const theirs = seenFrom(other);
    const cover = () => cloudCuts(records);
    map.tick(0, stateOf({ seen: mine }));
    expect(cover().cut).toBe(town + seenCells(mine));
    const { drawn } = cover();
    map.tick(100, stateOf({ seen: more }));
    expect(cover()).toEqual({ cut: town + seenCells(more), drawn: drawn + seenCells(more) - seenCells(mine) });
    map.tick(200, stateOf({ seen: theirs }));
    expect(cover().cut).toBe(town + seenCells(theirs));
  });

  it('cuts the cloud round the middle of each seen cell', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const seen = seenFrom({ x: 55, z: -20 });
    map.tick(0, stateOf({ seen }));
    const ops = cutOf(records);
    // Where the map lays the canvas the cloud is cut out of, its units meters of the ground.
    const [, left, top, width] = records[0]!.findLast(({ name, args }) => name === 'drawImage' && args[0] === ops.canvas)!.args as [unknown, ...number[]];
    const metersPerPixel = width! / ops.canvas.width;
    const round = ({ x, z }: Point): string => `${x.toFixed(3)} ${z.toFixed(3)}`;
    const cuts = ops
      .slice(ops.findIndex(({ args }) => args[0] === 'destination-out'))
      .filter(({ name }) => name === 'drawImage')
      .map(({ args }) => args.slice(1) as [number, number, number, number])
      .map(([x, y, across, down]) => round({ x: left! + (x + across / 2) * metersPerPixel, z: top! + (y + down / 2) * metersPerPixel }));
    const middles = LANDS.flatMap((sector) => {
      const { x, z } = sectorOrigin(sector);
      const { columns } = seenGrid(sector);
      return Array.from({ length: cellsOf(sector) }, (_, index) => ({
        x: x + ((index % columns) + 0.5) * 2.56,
        z: z + (Math.floor(index / columns) + 0.5) * 2.56,
      }))
        .filter((middle) => isSeen(seen, sector, middle))
        .map(round);
    });
    expect(cuts.toSorted()).toEqual(middles.toSorted());
  });

  it("draws a bounty's pin at its carrier from the quest's picture in blue, and from a new one once a canvas came back blank", async () => {
    const pictures = heldPictures();
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const board = placedFixtures(land(TOWN_SECTOR)).find(({ fixture }) => fixture.service === 'bountyBoard')!.position;
    const bounty: Bounty = { day: 5, land: 'BlossomMeadow', monsterKind: 'petal-wisp', objective: 'driveOff', count: 6, reward: { coins: 10 } };
    const state = stateOf({ self: { at: { x: board.x - 5, z: board.z }, facing: 0 }, quests: { active: [], done: QUEST_IDS, bounties: [bounty] } });
    const recolored = (): CanvasOps[] => records.filter((ops) => ops.some(({ name, args }) => name === 'globalCompositeOperation' && args[0] === 'hue'));
    /** The pins the map drew since it was last asked: from which canvas, and round which point of the map. */
    const pins = () =>
      records[0]!
        .splice(0)
        .filter(({ name, args }) => name === 'drawImage' && recolored().some(({ canvas }) => canvas === args[0]))
        .map(({ args: [art, x, y, across, down] }) => ({ art, at: [(x as number) + (across as number) / 2, (y as number) + (down as number) / 2] }));
    map.tick(0, state);
    expect(pins()).toEqual([]);
    await pictures.load('/assets/UI/Kit/quest-offer.png');
    map.tick(100, state);
    const [first, ...rest] = pins();
    const pixels = (5 * 184 * 0.82) / 2 / 30;
    expect(first!.at).toEqual([expect.closeTo(pixels * Math.cos(NORTH_TURN), 5), expect.closeTo(pixels * Math.sin(NORTH_TURN), 5)]);
    expect(rest).toEqual([]);

    records[0]!.canvas.dispatchEvent(new Event('contextrestored'));
    map.tick(200, state);
    const [again] = pins();
    expect(again!.at).toEqual(first!.at);
    expect(again!.art === first!.art).toBe(false);
  });

  it.each(['map', 'cloud'])('paints the map from nothing kept once the canvas of the %s came back blank', (which) => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const state = stateOf({ seen: seenFrom({ x: 55, z: 20 }) });
    map.tick(0, state);
    map.tick(100, state);
    expect(paints(records[0]!)).toBe(1);
    const { cut } = cloudCuts(records);
    const { canvas } = which === 'map' ? records[0]! : cutOf(records);
    for (const ops of records) ops.length = 0;
    canvas.dispatchEvent(new Event('contextrestored'));
    map.tick(200, state);
    expect(paints(records[0]!)).toBe(1);
    expect(cloudCuts(records).cut).toBe(cut);
    const drawnFrom = new Set(records.flatMap((ops) => ops.filter(({ name }) => name === 'drawImage').map(({ args }) => args[0])));
    expect(records.filter(({ canvas: source, length }) => drawnFrom.has(source) && length === 0)).toEqual([]);
  });

  it('colors the cloud for the night in small steps as it falls, and cuts nothing again for it', () => {
    const records = recordedContexts();
    const painter = new MapPainter();
    const map = new SmallMap(painter, false, () => undefined);
    const seen = seenFrom({ x: 55, z: 20 });
    const cut = () => cutOf(records);
    const coats = () => cut().filter(({ name, args }) => name === 'globalCompositeOperation' && args[0] === 'source-atop').length;
    map.tick(0, stateOf({ seen }));
    const drawn = cut().filter(({ name }) => name === 'drawImage').length;
    const painted = paints(records[0]!);
    map.tick(100, stateOf({ seen, night: 0.01 }));
    expect([coats(), paints(records[0]!)]).toEqual([0, painted]);
    map.tick(200, stateOf({ seen, night: 0.5 }));
    map.tick(300, stateOf({ seen, night: 1 }));
    map.tick(400, stateOf({ seen, night: 1 }));
    expect([coats(), paints(records[0]!)]).toEqual([2, painted + 2]);
    expect(cut().filter(({ name }) => name === 'drawImage')).toHaveLength(drawn + 2);
  });

  it('cuts a whole world seen over several paints', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const all = new Map(LANDS.map((sector) => [sector.name, new Uint8Array(Math.ceil(cellsOf(sector) / 8)).fill(0xff)]));
    for (let ms = 0; ms < 2000; ms += 40) map.tick(ms, stateOf({ seen: all }));
    expect(cloudCuts(records).drawn).toBe(1 + LANDS.reduce((cells, sector) => cells + cellsOf(sector), 0));
    const painted = paints(records[0]!);
    expect(painted).toBeGreaterThan(1);
    expect(painted).toBeLessThan(10);
  });

  it('asks for the picture of a land once it or the ground beside it is seen in view, and of a room once it is entered, and lays each a little past its rect, so no seam shows between two', async () => {
    const pictures = heldPictures();
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const town = sectorRect(land('EdariaSquare'));
    map.tick(0, stateOf());
    const besideTown = LANDS.filter((sector) => rectDistance(sectorRect(sector), town) < 5.4).map(({ name }) => name);
    expect(pictures.asked().toSorted()).toEqual(besideTown.toSorted());
    expect(besideTown.length).toBeLessThan(LANDS.length);
    /** How far the pictures lap past the west, the north, the east, and the south edge of the town, in meters. */
    const laps = () =>
      records[0]!
        .filter(({ name, args }) => name === 'drawImage' && !(args[0] instanceof HTMLCanvasElement))
        .map(({ args }) => args.slice(1) as [number, number, number, number])
        .map(([x, z, width, depth]) => [town.x - x, town.z - z, x + width - town.x - town.width, z + depth - town.z - town.depth]);
    expect(laps()).toEqual([]);
    await pictures.load('EdariaSquare');
    map.tick(100, stateOf());
    expect(laps()).toHaveLength(1);
    for (const lap of laps()[0]!) {
      expect(lap).toBeGreaterThan(0.05);
      expect(lap).toBeLessThan(0.6);
    }
    map.tick(200, stateOf({ spaceId: 'EdariaInn', self: { at: { x: 2, z: 2 }, facing: 0 } }));
    expect(pictures.asked()).toContain('EdariaInn');
  });

  it('fits every room whole into the ring, with no cloud on it', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    const [hole, unfit] = [(184 * 0.82) / 2, [] as string[]];
    let ms = 0;
    for (const room of ROOMS) {
      const from = records[0]?.length ?? 0;
      map.tick((ms += 100), stateOf({ spaceId: room.name, self: { at: { x: 1, z: 1 }, facing: 0 } }));
      const ops = records[0]!.slice(from);
      const [scale] = ops.find(({ name }) => name === 'scale')!.args as [number];
      const [x, z] = ops.filter(({ name }) => name === 'translate')[1]!.args as [number, number];
      const rect = sectorRect(room);
      const farthest = Math.max(
        ...[rect.x, rect.x + rect.width].flatMap((cornerX) =>
          [rect.z, rect.z + rect.depth].map((cornerZ) => distance({ x: cornerX, z: cornerZ }, { x: -x, z: -z })),
        ),
      );
      if (Math.abs(farthest * scale - hole) > 0.01 || ops.some(({ name }) => name === 'drawImage')) unfit.push(room.name);
    }
    expect(unfit).toEqual([]);
  });
});

describe('the names of the lands', () => {
  it('stand over the middle of the land, and under it where a pin is in the way', () => {
    const records = recordedContexts();
    const painter = new MapPainter();
    const view: MapView = {
      spaceId: OUTDOOR_SPACE_ID,
      middle: rectCenter(sectorRect(land(TOWN_SECTOR))),
      pixelsPerMeter: 4,
      width: 400,
      height: 400,
      round: false,
      markScale: 1,
      named: true,
    };
    /** How far under the middle of the town its name stands, in px. */
    const nameDown = (pins: MapPin[]): number => {
      const canvas = document.createElement('canvas');
      const { spaceId, seen, self } = stateOf();
      painter.paint(canvas, 1, new PaintedMap(view, { ground: { spaceId, seen }, self, dots: [], areas: [], pins }), 0);
      return records.find((ops) => ops.canvas === canvas)!.find(({ name }) => name === 'fillText')!.args[2] as number;
    };
    const down = nameDown([]);
    expect(down).toBeLessThan(0);
    // As far up the screen from the middle as the name stands.
    const meters = -down / view.pixelsPerMeter;
    const at = { x: view.middle.x - meters * Math.sin(NORTH_TURN), z: view.middle.z - meters * Math.cos(NORTH_TURN) };
    const pin: MapPin = { space: OUTDOOR_SPACE_ID, at, marker: 'offer', says: { title: 'East of the Gate', lines: [] }, quests: ['east-of-the-gate'] };
    expect(nameDown([pin])).toBeCloseTo(-down, 5);
  });
});

describe('the wheel over the small map', () => {
  it('changes how far it reaches from 16 to 45 m, and leaves the reach alone in a room', () => {
    const records = recordedContexts();
    const map = new SmallMap(new MapPainter(), false, () => undefined);
    let ms = 0;
    const reach = (): number => {
      map.tick((ms += 100), stateOf());
      const scales = records[0]!.filter(({ name, args }) => name === 'scale' && args[0] !== 1);
      return (184 * 0.82) / 2 / (scales.at(-1)!.args[0] as number);
    };
    const turn = (deltaY: number, times: number): void => {
      for (let count = 0; count < times; count += 1) map.root.dispatchEvent(new WheelEvent('wheel', { deltaY, cancelable: true }));
    };
    expect(reach()).toBeCloseTo(30, 5);
    turn(100, 20);
    expect(reach()).toBeCloseTo(45, 5);
    turn(-100, 20);
    expect(reach()).toBeCloseTo(16, 5);
    map.tick((ms += 100), stateOf({ spaceId: 'EdariaInn', self: { at: { x: 2, z: 2 }, facing: 0 } }));
    turn(100, 20);
    expect(reach()).toBeCloseTo(16, 5);
  });
});
