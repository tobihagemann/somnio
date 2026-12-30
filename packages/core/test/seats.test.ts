import type { Placement } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { buildSpaceCollision } from '../src/collision.ts';
import { centeredRect, distance, rectOutline } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { parseModelRegistry } from '../src/modelRegistry.ts';
import { PEOPLES } from '../src/people.ts';
import { SEAT_TOLERANCE, entryAt, floorSitTurns, looksAround, placedSeats, reachedFrom, slidesTo, seatExit, turnedFacing } from '../src/seats.ts';
import type { PlacedSeat } from '../src/seats.ts';
import { interiorSector, outdoorSector } from './support/worldFixture.ts';

const prop = (stem: string) => ({ stem, expectedClips: [] });

/** A model's footprint and the collider that blocks the whole of it. */
const standing = (width: number, depth: number) => ({ footprint: { width, depth }, colliders: [rectOutline(centeredRect({ width, depth }))] });

const ALL_ROUND = ['front', 'back', 'left', 'right'];

/** Four places round something, each looking its own way outward, their hips 0.5 m from its middle. */
const ROUND = [0, 90, 180, 270].map((facing) => ({
  x: 0.5 * Math.round(Math.sin((facing * Math.PI) / 180)),
  z: 0.5 * Math.round(Math.cos((facing * Math.PI) / 180)),
  y: 0.2,
  facing,
  open: ['front'],
}));

/**
 * Every seat model's footprint reaches 0.2 m from its center along the way its places look, and a
 * stool's, a chair's, and an armchair's 0.2 m across it too, so a stool's entries at its sides,
 * behind it, and in front of it lie 0.2 m out from its center's lines, plus the player's 0.3 m radius
 * and a 0.05 m margin: 0.55 m. Its corners' lie that 0.35 m from the footprint's corners, 0.2 + 0.35
 * / √2 out along each line. A bench's 0.4 m half-length puts its ends' entries 0.75 m out, and the
 * settle's 0.6 m its ends' 0.95 m. The stool, the bench, and the settle are open all
 * round, the chair everywhere but behind, and the armchair in front alone. The stool turns every way,
 * each place of the bench to its own end and to the back, and the rest never.
 */
const REGISTRY = parseModelRegistry({
  characterModels: [{ id: 'hero', model: { stem: 'Hero', expectedClips: ['Idle'] } }],
  peoples: PEOPLES.map((people) => ({ people, model: 'hero', scale: [1, 1, 1] })),
  objectModels: [
    { id: 'box', model: prop('Box'), ...standing(1, 1) },
    {
      id: 'stool',
      model: prop('Stool'),
      ...standing(0.4, 0.4),
      seats: [{ x: 0, z: 0.05, y: 0.2, facing: 0, open: ALL_ROUND, turns: [1, 2, 3] }],
    },
    {
      id: 'chair',
      model: prop('Chair'),
      ...standing(0.4, 0.4),
      seats: [{ x: 0, z: 0.05, y: 0.2, facing: 0, open: ['front', 'left', 'right'] }],
    },
    { id: 'armchair', model: prop('Armchair'), ...standing(0.4, 0.4), seats: [{ x: 0, z: 0.05, y: 0.2, facing: 0, open: ['front'] }] },
    {
      id: 'bench',
      model: prop('Bench'),
      ...standing(0.8, 0.4),
      seats: [
        { x: -0.2, z: 0, y: 0.2, facing: 0, open: ALL_ROUND, turns: [2, 3] },
        { x: 0.2, z: 0, y: 0.2, facing: 0, open: ALL_ROUND, turns: [1, 2] },
      ],
    },
    {
      id: 'settle',
      model: prop('Settle'),
      ...standing(0.4, 1.2),
      seats: [
        { x: 0, z: -0.45, y: 0.25, facing: 90, open: ALL_ROUND },
        { x: 0, z: 0.45, y: 0.25, facing: 90, open: ALL_ROUND },
      ],
    },
    { id: 'well', model: prop('Well'), ...standing(1.2, 1.2), seats: ROUND },
    { id: 'stepped-well', model: prop('SteppedWell'), ...standing(1.46, 1.46), seats: ROUND },
  ],
});

function placement(modelId: string, x: number, z: number, yaw = 0, id = `${modelId}-1`): Placement {
  return { id, modelId, x, z, yaw, elevation: 0 };
}

function seatsIn(...placements: Placement[]): PlacedSeat[] {
  return placedSeats(interiorSector('Room', { placements }), REGISTRY);
}

function expectNear(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.z).toBeCloseTo(expected.z, 9);
}

/** How far a corner's entry lies out from the footprint's corner along each of its edges. */
const CORNER = 0.35 / Math.SQRT2;

describe('placedSeats', () => {
  it("gives a stool's place a ring of eight entries round it, in the coordinates of its space: its sides level with the seat, then behind and the back corners, then in front and the front corners", () => {
    const sector = outdoorSector('Square', { x: 100, z: -50 }, { placements: [placement('stool', 10, 10)] });
    const [seat, ...rest] = placedSeats(sector, REGISTRY);
    expect(rest).toEqual([]);
    expect(seat!.ref).toEqual({ sector: 'Square', placementId: 'stool-1', place: 0 });
    expectNear(seat!.point, { x: 110, z: -39.95 });
    expect(seat!.entries.map(({ passes }) => passes)).toEqual([[], [], [], [], [], [], [], []]);
    const out = 0.2 + CORNER;
    [
      { x: 110.55, z: -39.95 },
      { x: 109.45, z: -39.95 },
      { x: 110, z: -40.55 },
      { x: 110 + out, z: -40 - out },
      { x: 110 - out, z: -40 - out },
      { x: 110, z: -39.45 },
      { x: 110 + out, z: -40 + out },
      { x: 110 - out, z: -40 + out },
    ].forEach((expected, index) => expectNear(seat!.entries[index]!.point, expected));
    expect(seat!.facing).toBe(0);
    expect(seat!.height).toBe(0.2);
  });

  it("keeps of the ring only the entries beyond open sides: a chair's sides, its front, and its front corners, and an armchair's front alone", () => {
    const out = 0.2 + CORNER;
    const [chair] = seatsIn(placement('chair', 5, 5));
    expect(chair!.entries.map(({ point }) => point)).toHaveLength(5);
    [
      { x: 5.55, z: 5.05 },
      { x: 4.45, z: 5.05 },
      { x: 5, z: 5.55 },
      { x: 5 + out, z: 5 + out },
      { x: 5 - out, z: 5 + out },
    ].forEach((expected, index) => expectNear(chair!.entries[index]!.point, expected));
    const [armchair] = seatsIn(placement('armchair', 5, 5, 0, 'armchair-1'));
    expect(armchair!.entries).toHaveLength(1);
    expectNear(armchair!.entries[0]!.point, { x: 5, z: 5.55 });
  });

  it.each([
    [0, { x: 5, z: 5.05 }, { x: 5.55, z: 5.05 }, { x: 4.45, z: 5.05 }],
    [90, { x: 5.05, z: 5 }, { x: 5.05, z: 4.45 }, { x: 5.05, z: 5.55 }],
    [180, { x: 5, z: 4.95 }, { x: 4.45, z: 4.95 }, { x: 5.55, z: 4.95 }],
    [270, { x: 4.95, z: 5 }, { x: 4.95, z: 5.55 }, { x: 4.95, z: 4.45 }],
  ])("turns a chair at yaw %i, and leaves out the sitter's left while something stands there", (yaw, point, left, right) => {
    const [open] = seatsIn(placement('chair', 5, 5, yaw));
    expectNear(open!.point, point);
    expectNear(open!.entries[0]!.point, left);
    expectNear(open!.entries[1]!.point, right);
    expect(open!.facing).toBe(yaw);
    const [walled] = seatsIn(placement('chair', 5, 5, yaw), placement('box', left.x, left.z, 0, 'box-1'));
    expect(walled!.entries.some(({ point }) => distance(point, left) < 1e-9)).toBe(false);
    expectNear(walled!.entries[0]!.point, right);
  });

  it('leaves out a place with no entry clear, the edges of its room blocking as walls do', () => {
    const sector = interiorSector('Closet', { size: { width: 0.9, depth: 0.9 }, placements: [placement('chair', 0.45, 0.45)] });
    expect(placedSeats(sector, REGISTRY)).toEqual([]);
  });

  it('comes to a chair tucked to a table from its sides, the one the table covers level with the seat moved back along it to the first clear point', () => {
    // The table's near edge lies 0.02 m over the front of the chair's footprint, so neither its front nor its front corners are clear, and its left only 0.1 m back from level with the seat.
    const [tucked] = seatsIn(placement('chair', 5, 5), placement('box', 5.2, 5.68, 0, 'table-1'));
    expect(tucked!.entries).toHaveLength(2);
    expectNear(tucked!.entries[0]!.point, { x: 5.55, z: 4.95 });
    expectNear(tucked!.entries[1]!.point, { x: 4.45, z: 5.05 });
  });

  it("moves a side's entry back no further than level with the chair's back, which a sitter never slides over", () => {
    // A body at the chair's left meets the box until 0.02 m behind level with the chair's back, and with the box 0.04 m further south, until 0.02 m short of it.
    const [walled] = seatsIn(placement('chair', 5, 5), placement('box', 5.55, 5.48, 0, 'box-1'));
    expect(walled!.entries.some(({ point }) => point.x > 5)).toBe(false);
    const [clear] = seatsIn(placement('chair', 5, 5), placement('box', 5.55, 5.52, 0, 'box-1'));
    expectNear(clear!.entries[0]!.point, { x: 5.55, z: 4.8 });
  });

  it('judges an entry against its own sector alone, so the sector edge blocks whatever lies beyond it', () => {
    const sector = outdoorSector('Square', { x: 100, z: -50 }, { placements: [placement('chair', 19.6, 4)] });
    const entries = placedSeats(sector, REGISTRY)[0]!.entries;
    expect(entries.map(({ point }) => point.x + 0.3 <= 120)).toEqual([true, true, true]);
    expectNear(entries[0]!.point, { x: 119.05, z: -45.95 });
  });

  it('leaves out a place whose point lies outside its own sector, though an entry of it lies inside', () => {
    const sector = outdoorSector('Square', { x: 0, z: 0 }, { placements: [placement('bench', 20, 10)] });
    expect(placedSeats(sector, REGISTRY).map((seat) => seat.ref.place)).toEqual([0]);
  });

  it("rings each of a bench's two places round its own half: its own end and the corner behind it, behind and in front of it, the corner in front of its end, and last the far end past the other place", () => {
    const seats = seatsIn(placement('bench', 5, 5, 90));
    expect(seats.map((seat) => seat.ref.place)).toEqual([0, 1]);
    expectNear(seats[0]!.point, { x: 5, z: 5.2 });
    expectNear(seats[1]!.point, { x: 5, z: 4.8 });
    expect(seats.map((seat) => seat.entries.map(({ passes }) => passes))).toEqual([
      [[], [], [], [], [], [1]],
      [[], [], [], [], [], [0]],
    ]);
    const out = 0.2 + CORNER;
    const end = 0.4 + CORNER;
    [
      { x: 5, z: 5.75 },
      { x: 5 - out, z: 5 + end },
      { x: 4.45, z: 5.2 },
      { x: 5.55, z: 5.2 },
      { x: 5 + out, z: 5 + end },
      { x: 5, z: 4.25 },
    ].forEach((expected, index) => expectNear(seats[0]!.entries[index]!.point, expected));
    expectNear(seats[1]!.entries[0]!.point, { x: 5, z: 4.25 });
    expectNear(seats[1]!.entries[2]!.point, { x: 4.45, z: 4.8 });
    expectNear(seats[1]!.entries[5]!.point, { x: 5, z: 5.75 });
    expect(seats.map((seat) => seat.facing)).toEqual([90, 90]);
  });

  it("reaches a bench's place whose own end is blocked from the far end alone", () => {
    const [west, east] = seatsIn(placement('bench', 5, 5, 90), placement('box', 5, 5.75));
    expect(west!.entries.map(({ passes }) => passes)).toEqual([[1]]);
    expectNear(west!.entries[0]!.point, { x: 5, z: 4.25 });
    expect(east!.entries.map(({ passes }) => passes)).toEqual([[], [], [], [], []]);
  });

  it('gives two places side by side along a model that looks across its depth an entry beyond each of its ends', () => {
    const seats = seatsIn(placement('settle', 5, 5));
    expectNear(seats[0]!.entries[0]!.point, { x: 5, z: 4.05 });
    expectNear(seats[1]!.entries[0]!.point, { x: 5, z: 5.95 });
    expect(seats.map((seat) => [seat.facing, seat.height])).toEqual([
      [90, 0.25],
      [90, 0.25],
    ]);
  });

  it('comes to each place of a seat that runs round something from in front of it, at the first clear point ahead', () => {
    const places = seatsIn(placement('well', 5, 5));
    expect(places.map(({ facing, entries }) => [facing, entries.length])).toEqual([
      [0, 1],
      [90, 1],
      [180, 1],
      [270, 1],
    ]);
    // The rim ends 0.1 m ahead of the hips, so the first point tried, 0.35 m from them, is clear of it.
    expectNear(places[1]!.entries[0]!.point, { x: 5.85, z: 5 });
  });

  it('comes to a place whose seat reaches out under the sitter from further ahead, and to none that is blocked all the way out', () => {
    // The step ends 0.23 m ahead of the hips, and a body stands 0.2 m off it, so of the points tried the first clear one lies 0.45 m from them.
    const [, east] = seatsIn(placement('stepped-well', 5, 5));
    expectNear(east!.entries[0]!.point, { x: 5.95, z: 5 });
    const beside = seatsIn(placement('stepped-well', 5, 5), placement('box', 6.1, 5));
    expect(beside.map(({ ref }) => ref.place)).toEqual([0, 2, 3]);
  });

  it('slides a sitter to the other place of a bench, and round a longer seat only to the places next to theirs', () => {
    const [left, right] = seatsIn(placement('bench', 5, 5));
    expect([slidesTo(left, right!), slidesTo(right, left!)]).toEqual([true, true]);
    const well = seatsIn(placement('well', 5, 5));
    expect(well.map((to) => slidesTo(well[0], to))).toEqual([false, true, false, true]);
    expect([slidesTo(undefined, left!), slidesTo(left, well[1]!)]).toEqual([false, false]);
  });

  it("raises a place's sitting surface by its placement's elevation", () => {
    const [seat] = seatsIn({ ...placement('stool', 5, 5), elevation: 0.3 });
    expect(seat!.height).toBeCloseTo(0.5, 9);
  });

  it('seats nothing on a model without seats or one the registry lacks', () => {
    expect(seatsIn(placement('box', 2, 2), placement('lost', 4, 4))).toEqual([]);
  });
});

describe('an entry', () => {
  it('is the one a dreamer stands within the tolerance of', () => {
    const [chair] = seatsIn(placement('chair', 5, 5));
    const [left, right] = chair!.entries;
    expect(entryAt(chair!, { x: left!.point.x - SEAT_TOLERANCE, z: left!.point.z })).toBe(left);
    expect(entryAt(chair!, right!.point)).toBe(right);
    expect(entryAt(chair!, { x: left!.point.x - SEAT_TOLERANCE - 0.01, z: left!.point.z })).toBeUndefined();
    expect(entryAt(chair!, chair!.point)).toBeUndefined();
  });

  it('reaches its place while every place it passes is free', () => {
    const [west] = seatsIn(placement('bench', 5, 5, 90));
    const [own] = west!.entries;
    const far = west!.entries.at(-1);
    expect(reachedFrom(own!, () => true)).toBe(true);
    expect(reachedFrom(far!, () => false)).toBe(true);
    expect(reachedFrom(far!, (place) => place === 1)).toBe(false);
  });
});

describe('seatExit', () => {
  it('stands a dreamer up off a chair onto the entry they sat down from', () => {
    const [chair] = seatsIn(placement('chair', 5, 5));
    for (const entry of chair!.entries) expect(seatExit(chair!, entry.point, 0)).toBe(entry);
  });

  it("stands a dreamer up off a bench's place onto its own end, whichever end they came from or slid from", () => {
    const [west, east] = seatsIn(placement('bench', 5, 5, 90));
    expect(seatExit(west!, west!.entries[0]!.point, 0)).toBe(west!.entries[0]);
    expect(seatExit(west!, west!.entries.at(-1)!.point, 0)).toBe(west!.entries[0]);
    expect(seatExit(east!, west!.entries[0]!.point, 0)).toBe(east!.entries[0]);
  });

  it('stands a dreamer up back the way they came where their place has no end of its own', () => {
    const [west] = seatsIn(placement('bench', 5, 5, 90), placement('box', 5, 5.75));
    expect(seatExit(west!, west!.entries[0]!.point, 0)).toBe(west!.entries[0]);
  });

  it.each([
    ['a quarter, to their left', 1, { x: 5.55, z: 5.05 }],
    ['a half, behind the stool', 2, { x: 5, z: 4.45 }],
    ['three quarters, to their right', 3, { x: 4.45, z: 5.05 }],
  ])('stands a dreamer turned %s up ahead of their body, wherever they sat down from', (_label, turn, ahead) => {
    const [stool] = seatsIn(placement('stool', 5, 5));
    for (const entry of stool!.entries) expectNear(seatExit(stool!, entry.point, turn).point, ahead);
  });

  it("stands a dreamer turned to a bench's end or its back up onto that end or behind their place, whichever end they came from", () => {
    const [west] = seatsIn(placement('bench', 5, 5));
    const [ownEnd, , behind] = west!.entries;
    for (const entry of west!.entries) {
      expect(seatExit(west!, entry.point, 3)).toBe(ownEnd);
      expect(seatExit(west!, entry.point, 2)).toBe(behind);
    }
  });

  it('stands a turned dreamer up the way they came where nothing lies ahead of their body', () => {
    const [stool] = seatsIn(placement('stool', 5, 5), placement('box', 5.95, 5.05, 0, 'box-1'));
    const came = stool!.entries[1]!;
    expect(stool!.entries.some(({ point }) => point.x > 5.3)).toBe(false);
    expect(seatExit(stool!, came.point, 1)).toBe(came);
  });
});

describe("a sitter's turns", () => {
  it("are a place's own, its legs having room past the seat's footprint, and a chair's none", () => {
    expect(seatsIn(placement('stool', 5, 5)).map(({ turns }) => turns)).toEqual([[1, 2, 3]]);
    expect(seatsIn(placement('bench', 5, 5)).map(({ turns }) => turns)).toEqual([
      [2, 3],
      [1, 2],
    ]);
    expect(seatsIn(placement('chair', 5, 5)).map(({ turns }) => turns)).toEqual([[]]);
  });

  it.each([
    ["beside a box whose face lies 0.05 m past the stool's edge, never toward it", 5.75, [2, 3]],
    ['beside one whose face lies 0.05 m past where the legs reach, 0.6 m from the hips, every way', 6.15, [1, 2, 3]],
  ])('take a stool %s', (_label, boxX, turns) => {
    const [stool] = seatsIn(placement('stool', 5, 5), placement('box', boxX, 5.05, 0, 'box-1'));
    expect(stool!.turns).toEqual(turns);
  });

  it("leave out a bench's back against the wall it stands at", () => {
    const sector = interiorSector('Hall', { placements: [placement('bench', 5, 0.25)] });
    expect(placedSeats(sector, REGISTRY).map(({ turns }) => turns)).toEqual([[3], [1]]);
  });

  it.each([
    ['in the open', 5, [1, 2, 3]],
    ['0.65 m from the wall behind them', 0.65, [1, 2, 3]],
    ['0.55 m from the wall behind them, never to face it', 0.55, [1, 3]],
  ])('take a floor sit every way its legs have room, %s', (_label, z, turns) => {
    const room = interiorSector('Room');
    const collision = buildSpaceCollision({ id: room.name, sectors: [room] }, REGISTRY);
    expect(floorSitTurns(collision, { x: 5, z }, 0)).toEqual(turns);
  });

  it('turn a body toward its left by quarters, from any way it faces', () => {
    expect(turnedFacing(0, 1)).toBe(90);
    expect(turnedFacing(270, 1)).toBe(0);
    expect(turnedFacing(45, 2)).toBe(225);
    expect(turnedFacing(90, 3)).toBe(0);
  });

  it('belong to a body sitting on a seat or on the floor alone', () => {
    expect(looksAround('seated')).toBe(true);
    expect(looksAround('sitting')).toBe(true);
    for (const pose of ['lying', 'pushups', 'situps', undefined] as const) expect(looksAround(pose)).toBe(false);
  });
});
