import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, npcBodies } from '../src/collision.ts';
import { distance, worldToModel } from '../src/geometry.ts';
import type { Point, Size } from '../src/geometry.ts';
import { cardinalStep } from '../src/heading.ts';
import { bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import type { SeatSide } from '../src/modelRegistry.ts';
import { findPath, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import { SEAT_TOLERANCE, placedSeats, reachedFrom } from '../src/seats.ts';
import type { PlacedSeat } from '../src/seats.ts';
import { sectorPointInSpace } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { resolveDoor } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/**
 * Every place to sit in the committed rooms can be walked to from the door and sat on, whoever sits
 * on the others, and slid onto from each of its entries over the open sides of its seat alone. Every
 * entry of every place is clear of the room and its NPCs, so a dreamer stood up onto any of them can
 * walk off. A sitter stands on their place's point, inside what the seat blocks, so no walk plans
 * round their body, but an entry beyond a place someone holds is closed. With every other place
 * taken, a place keeps at least one entry that a walk from each door ends on. Fewer sitters only open
 * more entries, and a walk to a seat heads for the entry whose walk ends there by the shorter path, so
 * that one entry holds the place open whoever sits elsewhere. Each place turns only where its sitter's
 * legs have room in the room.
 */

const registry = bundledModelRegistry();
const rooms = loadSectorFixtures().filter(
  (sector) => sector.kind === 'interior' && sector.placements.some((placement) => objectModel(registry, placement.modelId)?.seats !== undefined),
);

/**
 * The sides of a model's footprint, seen from a sitter looking `facing`, that the straight way from
 * `from`, outside the footprint, to `to`, inside it, comes in over: two where it comes in at a corner.
 */
function sidesCrossed(from: Point, to: Point, footprint: Size, facing: number): SeatSide[] {
  const half = { x: footprint.width / 2, z: footprint.depth / 2 };
  const crossings = (['x', 'z'] as const).flatMap((axis) => {
    const outward = from[axis] > half[axis] ? 1 : from[axis] < -half[axis] ? -1 : 0;
    if (outward === 0) return [];
    const along = (from[axis] - outward * half[axis]) / (from[axis] - to[axis]);
    return [{ along, normal: { x: axis === 'x' ? outward : 0, z: axis === 'z' ? outward : 0 } }];
  });
  const last = Math.max(...crossings.map(({ along }) => along));
  const ahead = cardinalStep(facing);
  const left = { x: ahead.z, z: -ahead.x };
  return crossings
    .filter(({ along }) => along > last - 1e-9)
    .map(({ normal }): SeatSide => {
      const forward = normal.x * ahead.x + normal.z * ahead.z;
      if (forward !== 0) return forward > 0 ? 'front' : 'back';
      return normal.x * left.x + normal.z * left.z > 0 ? 'left' : 'right';
    });
}

/** What keeps a place of the room from being sat on, one line for each failure. */
function seatReachFailures(room: Sector): string[] {
  const space = { id: room.name, sectors: [room] };
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcBodies(space);
  const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, room))] };
  const arrivals = room.doors.map((door) => resolveDoor(room, door, registry)!.arrival);
  const seats = placedSeats(room, registry);
  const named = (seat: PlacedSeat): string => `${room.name} ${seat.ref.placementId} place ${seat.ref.place}`;
  const walkEndsAt = (entry: Point): boolean =>
    arrivals.every((arrival) => distance(findPath(grid, arrival, entry, npcs, new Set()).waypoints.at(-1) ?? arrival, entry) <= SEAT_TOLERANCE);

  const failures: string[] = [];
  for (const placement of room.placements) {
    const places = objectModel(registry, placement.modelId)?.seats?.length ?? 0;
    for (let place = 0; place < places; place += 1) {
      if (!seats.some((seat) => seat.ref.placementId === placement.id && seat.ref.place === place)) {
        failures.push(`${room.name} ${placement.id} place ${place}: no entry of it is clear`);
      }
    }
  }
  for (const seat of seats) {
    const placement = room.placements.find(({ id }) => id === seat.ref.placementId)!;
    const model = objectModel(registry, placement.modelId)!;
    const anchor = model.seats![seat.ref.place]!;
    const transform = { ...sectorPointInSpace(room, placement), yaw: placement.yaw };
    seat.entries.forEach((entry, index) => {
      const closed = sidesCrossed(worldToModel(transform, entry.point), anchor, model.footprint, anchor.facing).filter((side) => !anchor.open.includes(side));
      if (closed.length > 0) failures.push(`${named(seat)}: entry ${index} slides onto the place over its closed ${closed.join(' and ')}`);
      if (!canStand(collision, entry.point, npcs)) failures.push(`${named(seat)}: entry ${index} is not clear of the room and its NPCs`);
    });
    if (!seat.entries.some((entry) => reachedFrom(entry, () => true) && walkEndsAt(entry.point))) {
      failures.push(`${named(seat)}: with every other place taken, no open entry ends a walk from every door`);
    }
  }
  return failures;
}

/**
 * The quarter turns each committed place keeps, by room, placement, and place. A stool turns every
 * way its legs have room, a bench's place to its own end and to the back, and a chair and an armchair
 * never. The Fighter Hall's benches stand against a wall, so only their ends are left. The stools of the
 * Healer Hall and the Threshing Barn stand by the beds, and the Oasis' poufs at its tables.
 */
const COMMITTED_TURNS: Record<string, number[]> = {
  'EdariaArena bench-1 0': [2],
  'EdariaArena bench-1 1': [2],
  'EdariaArena bench-2 0': [2],
  'EdariaArena bench-2 1': [1, 2],
  'EdariaArena bench-3 0': [2, 3],
  'EdariaArena bench-3 1': [2],
  'EdariaArena bench-4 0': [2],
  'EdariaArena bench-4 1': [1, 2],
  'EdariaFighterHall bench-1 0': [3],
  'EdariaFighterHall bench-1 1': [1],
  'EdariaFighterHall bench-2 0': [3],
  'EdariaFighterHall bench-2 1': [1],
  'EdariaFighterHall bench-3 0': [3],
  'EdariaFighterHall bench-3 1': [1],
  'EdariaFighterHall bench-4 0': [3],
  'EdariaFighterHall bench-4 1': [1],
  'EdariaHealerHall stool-1 0': [2, 3],
  'EdariaHealerHall stool-2 0': [2, 3],
  'EdariaHealerHall stool-3 0': [2, 3],
  'EdariaHealerHall stool-4 0': [1, 2],
  'EdariaHealerHall stool-5 0': [1, 2],
  'EdariaInn bench-1 0': [2, 3],
  'EdariaInn bench-1 1': [1, 2],
  'EdariaInn stool-4 0': [1, 2, 3],
  'EdariaInn stool-1 0': [1, 2, 3],
  'EdariaInn stool-5 0': [1, 2, 3],
  'EdariaInn chair-1 0': [],
  'EdariaInn chair-2 0': [],
  'EdariaInn chair-3 0': [],
  'EdariaInn chair-4 0': [],
  'EdariaInn stool-2 0': [1, 2],
  'EdariaInn stool-3 0': [2, 3],
  'EdariaLibrary chair-2 0': [],
  'EdariaLibrary chair-3 0': [],
  'EdariaLibrary chair-4 0': [],
  'EdariaLibrary chair-5 0': [],
  'EdariaLibrary armchair-1 0': [],
  'EdariaLibrary armchair-2 0': [],
  'EdariaLibrary chair-1 0': [],
  'EdariaMysticTower stool-1 0': [1, 2, 3],
  'EdariaMysticTower stool-2 0': [1, 2, 3],
  'CombDrying p30 0': [2, 3],
  'CombDrying p30 1': [1, 2],
  'HoneyLoft p26 0': [1, 2, 3],
  'PomariasPress p34 0': [],
  'PomariasPress p43 0': [2, 3],
  'PomariasPress p43 1': [1, 2],
  'TwoBridges p37 0': [],
  'TwoBridges p38 0': [2, 3],
  'TwoBridges p38 1': [2],
  'TwoBridges p40 0': [2],
  'TwoBridges p40 1': [1, 2],
  'TwoBridges p46 0': [2, 3],
  'TwoBridges p46 1': [1, 2],
  'TwoBridges p47 0': [2, 3],
  'TwoBridges p47 1': [1, 2],
  'HornWatch p24 0': [1, 2, 3],
  'NetMenders p24 0': [1, 2, 3],
  'NetMenders p31 0': [1, 2, 3],
  'NetMenders p32 0': [1, 2, 3],
  'RushWeavers p27 0': [1, 2, 3],
  'RushWeavers p31 0': [1, 2, 3],
  'Bridgewrights p29 0': [2, 3],
  'Bridgewrights p29 1': [1, 2],
  'SmokeKitchen p34 0': [2, 3],
  'SmokeKitchen p34 1': [1, 2],
  'ReedCradle p29 0': [2, 3],
  'ReedCradle p29 1': [1, 2],
  'ThreshingBarn stool-1 0': [3],
  'ThreshingBarn bench-1 0': [2, 3],
  'ThreshingBarn bench-1 1': [1, 2],
  'WaterHouse pouf-blue-1 0': [2, 3],
  'WaterHouse pouf-ochre-1 0': [2, 3],
  'Caravanserai pouf-ochre-1 0': [2, 3],
  'Caravanserai pouf-blue-1 0': [2],
  'Caravanserai pouf-ochre-2 0': [2, 3],
  'Caravanserai pouf-blue-2 0': [2, 3],
  'Caravanserai pouf-ochre-3 0': [2, 3],
  'Caravanserai divan-1 0': [],
  'Caravanserai divan-1 1': [],
  'Caravanserai divan-2 0': [],
  'Caravanserai divan-2 1': [],
  'LampLoft stool-1 0': [1, 2, 3],
  'DateStore pouf-ochre-1 0': [2, 3],
  'WrecksHold crew-bench-1 0': [2],
  'WrecksHold crew-bench-1 1': [2],
  'WrecksHold crew-bench-2 0': [2],
  'WrecksHold crew-bench-2 1': [2],
  'WrecksHold crew-bench-3 0': [2, 3],
  'WrecksHold crew-bench-3 1': [2],
  'WrecksHold crew-bench-4 0': [2],
  'WrecksHold crew-bench-4 1': [1, 2],
  'WreckersHut keg-seat-1 0': [1, 2, 3],
  'WreckersHut keg-seat-2 0': [1, 2, 3],
  'WreckersHut keg-seat-3 0': [1, 2, 3],
  'WreckersHut keg-seat-4 0': [1, 2, 3],
};

describe('the committed rooms', () => {
  it.each(rooms.map((room) => [room.name, room] as const))('let a dreamer walk from the door to every place of %s and sit there', (_name, room) => {
    expect(seatReachFailures(room)).toEqual([]);
  });

  it("turn each place only the ways its seat allows and its sitter's legs have room for in the room", () => {
    const turns = rooms.flatMap((room) => placedSeats(room, registry).map((seat) => [`${room.name} ${seat.ref.placementId} ${seat.ref.place}`, seat.turns]));
    expect(Object.fromEntries(turns)).toEqual(COMMITTED_TURNS);
  });
});
