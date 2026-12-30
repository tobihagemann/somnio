import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, npcsInWalk } from '../src/collision.ts';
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
import { routes } from './support/composedLands.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { interiorSector } from './support/worldFixture.ts';

/**
 * Every place to sit in the committed rooms and lands can be walked to from the door and sat on, whoever sits
 * on the others, and slid onto from each of its entries over the open sides of its seat alone. Every
 * entry of every place is clear of its sector and its NPCs, so a dreamer stood up onto any of them can
 * walk off. A sitter stands on their place's point, inside what the seat blocks, so no walk plans
 * round their body, but an entry beyond a place someone holds is closed. With every other place
 * taken, a place keeps at least one entry that a walk from each door ends on. Fewer sitters only open
 * more entries, and a walk to a seat heads for the entry whose walk ends there by the shorter path, so
 * that one entry holds the place open whoever sits elsewhere. Each place turns only where its sitter's
 * legs have room. In a land without a door the walk comes from its road.
 */

const registry = bundledModelRegistry();
const withSeats = loadSectorFixtures().filter((sector) => sector.placements.some((placement) => objectModel(registry, placement.modelId)?.seats !== undefined));
const rooms = withSeats.filter((sector) => sector.kind === 'interior');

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

/** What keeps a place of the sector from being sat on, one line for each failure. */
function seatReachFailures(sector: Sector): string[] {
  const space = { id: sector.name, sectors: [sector] };
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcsInWalk(space);
  const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, sector))] };
  const doorways = sector.doors.map((door) => resolveDoor(sector, door, registry)!.arrival);
  const arrivals = doorways.length > 0 ? doorways : routes([sector])[0]!.points.slice(1, 2);
  const seats = placedSeats(sector, registry);
  const named = (seat: PlacedSeat): string => `${sector.name} ${seat.ref.placementId} place ${seat.ref.place}`;
  const walkEndsAt = (entry: Point): boolean =>
    arrivals.every((arrival) => distance(findPath(grid, arrival, entry, npcs, new Set()).waypoints.at(-1) ?? arrival, entry) <= SEAT_TOLERANCE);

  const failures: string[] = [];
  for (const placement of sector.placements) {
    const places = objectModel(registry, placement.modelId)?.seats?.length ?? 0;
    for (let place = 0; place < places; place += 1) {
      if (!seats.some((seat) => seat.ref.placementId === placement.id && seat.ref.place === place)) {
        failures.push(`${sector.name} ${placement.id} place ${place}: no entry of it is clear`);
      }
    }
  }
  for (const seat of seats) {
    const placement = sector.placements.find(({ id }) => id === seat.ref.placementId)!;
    const model = objectModel(registry, placement.modelId)!;
    const anchor = model.seats![seat.ref.place]!;
    const transform = { ...sectorPointInSpace(sector, placement), yaw: placement.yaw };
    seat.entries.forEach((entry, index) => {
      const closed = sidesCrossed(worldToModel(transform, entry.point), anchor, model.footprint, anchor.facing).filter((side) => !anchor.open.includes(side));
      if (closed.length > 0) failures.push(`${named(seat)}: entry ${index} slides onto the place over its closed ${closed.join(' and ')}`);
      if (!canStand(collision, entry.point, npcs)) failures.push(`${named(seat)}: entry ${index} is not clear of its sector and its NPCs`);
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
 * never. The Fighter Hall's benches stand in pairs against its walls, so at most a pair's outer ends are left, and
 * the Arena's at the foot of its stands, with no room behind. The stools of the Healer Hall and the Threshing
 * Barn stand by the beds, and the Oasis' poufs at its tables.
 */
const COMMITTED_TURNS: Record<string, number[]> = {
  'EdariaArena bench-1 0': [],
  'EdariaArena bench-1 1': [],
  'EdariaArena bench-2 0': [],
  'EdariaArena bench-2 1': [],
  'EdariaArena bench-3 0': [],
  'EdariaArena bench-3 1': [],
  'EdariaArena bench-4 0': [],
  'EdariaArena bench-4 1': [],
  'EdariaFighterHall bench-1 0': [],
  'EdariaFighterHall bench-1 1': [1],
  'EdariaFighterHall bench-2 0': [],
  'EdariaFighterHall bench-2 1': [],
  'EdariaFighterHall bench-3 0': [3],
  'EdariaFighterHall bench-3 1': [],
  'EdariaFighterHall bench-4 0': [],
  'EdariaFighterHall bench-4 1': [1],
  'EdariaHealerHall stool-1 0': [],
  'EdariaHealerHall stool-2 0': [],
  'EdariaHealerHall stool-3 0': [],
  'EdariaHealerHall stool-4 0': [],
  'EdariaHealerHall stool-5 0': [2, 3],
  'EdariaInn bench-1 0': [2, 3],
  'EdariaInn bench-1 1': [1, 2],
  'EdariaInn chair-1 0': [],
  'EdariaInn chair-2 0': [],
  'EdariaInn stool-1 0': [1, 2],
  'EdariaInn stool-2 0': [2],
  'EdariaInn stool-3 0': [2],
  'EdariaInn stool-4 0': [2, 3],
  'EdariaInn chair-3 0': [],
  'EdariaInn chair-4 0': [],
  'EdariaInn chair-5 0': [],
  'EdariaInn chair-6 0': [],
  'EdariaInn stool-5 0': [1, 2, 3],
  'EdariaInn stool-6 0': [1, 2, 3],
  'EdariaLibrary chair-1 0': [],
  'EdariaLibrary chair-2 0': [],
  'EdariaLibrary chair-3 0': [],
  'EdariaLibrary chair-4 0': [],
  'EdariaLibrary chair-5 0': [],
  'EdariaLibrary armchair-1 0': [],
  'EdariaLibrary armchair-2 0': [],
  'EdariaLibrary chair-6 0': [],
  'EdariaLibrary chair-7 0': [],
  'EdariaMysticTower stool-1 0': [1, 2, 3],
  'EdariaMysticTower stool-2 0': [1, 2, 3],
  'EdariaMysticTower chair-1 0': [],
  'EdariaDomedHouse pouf-blue-1 0': [1, 2, 3],
  'EdariaDomedHouse pouf-ochre-1 0': [1, 3],
  'EdariaDomedHouse pouf-blue-2 0': [2, 3],
  'EdariaDomedHouse pouf-ochre-2 0': [1, 2],
  'EdariaNarrowHouse stool-1 0': [1, 2, 3],
  'EdariaNarrowHouse stool-2 0': [1, 2, 3],
  'EdariaNarrowHouse stool-3 0': [1, 2, 3],
  'EdariaPointedHouse chair-1 0': [],
  'EdariaRedHouse chair-1 0': [],
  'EdariaRedHouse chair-2 0': [],
  'EdariaTurfHouse bench-1 0': [2, 3],
  'EdariaTurfHouse bench-1 1': [1, 2],
  'EdariaTurfHouse bench-2 0': [2, 3],
  'EdariaTurfHouse bench-2 1': [1, 2],
  'CombDrying bench-1 0': [],
  'CombDrying bench-1 1': [1],
  'CombDrying bench-2 0': [3],
  'CombDrying bench-2 1': [],
  'CombDrying stool-1 0': [1, 2, 3],
  'HoneyLoft stool-1 0': [1, 2, 3],
  'HoneyLoft bench-1 0': [2, 3],
  'HoneyLoft bench-1 1': [1, 2],
  'HoneyLoft bench-2 0': [2, 3],
  'HoneyLoft bench-2 1': [1, 2],
  'PomariasPress chair-1 0': [],
  'PomariasPress bench-1 0': [2, 3],
  'PomariasPress bench-1 1': [1, 2],
  'PomariasPress bench-2 0': [2, 3],
  'PomariasPress bench-2 1': [1, 2],
  'TwoBridges bench-1 0': [2],
  'TwoBridges bench-1 1': [1, 2],
  'TwoBridges bench-2 0': [2, 3],
  'TwoBridges bench-2 1': [2],
  'TwoBridges armchair-1 0': [],
  'TwoBridges bench-3 0': [2, 3],
  'TwoBridges bench-3 1': [2],
  'TwoBridges bench-4 0': [2],
  'TwoBridges bench-4 1': [1, 2],
  'TwoBridges bench-5 0': [2],
  'TwoBridges bench-5 1': [1, 2],
  'TwoBridges bench-6 0': [2, 3],
  'TwoBridges bench-6 1': [2],
  'TwoBridges bench-7 0': [2, 3],
  'TwoBridges bench-7 1': [1, 2],
  'TwoBridges bench-8 0': [2, 3],
  'TwoBridges bench-8 1': [1, 2],
  'TwoBridges bench-9 0': [2, 3],
  'TwoBridges bench-9 1': [1, 2],
  'TwoBridges bench-10 0': [2, 3],
  'TwoBridges bench-10 1': [1, 2],
  'TwoBridges bench-11 0': [2, 3],
  'TwoBridges bench-11 1': [1, 2],
  'TwoBridges bench-12 0': [2, 3],
  'TwoBridges bench-12 1': [1, 2],
  'HornWatch bench-1 0': [2, 3],
  'HornWatch bench-1 1': [1, 2],
  'HornWatch bench-2 0': [2, 3],
  'HornWatch bench-2 1': [1, 2],
  'HornWatch stool-1 0': [1, 2, 3],
  'NetMenders stool-1 0': [1, 2, 3],
  'NetMenders bench-1 0': [2, 3],
  'NetMenders bench-1 1': [1, 2],
  'NetMenders stool-2 0': [1, 2, 3],
  'NetMenders stool-3 0': [1, 2, 3],
  'NetMenders stool-4 0': [1, 2, 3],
  'RushWeavers stool-1 0': [1, 2, 3],
  'RushWeavers stool-2 0': [1, 2, 3],
  'RushWeavers bench-1 0': [2, 3],
  'RushWeavers bench-1 1': [1, 2],
  'RushWeavers stool-3 0': [1, 2, 3],
  'RushWeavers stool-4 0': [1, 2, 3],
  'Bridgewrights bench-1 0': [2, 3],
  'Bridgewrights bench-1 1': [1, 2],
  'Bridgewrights bench-2 0': [2, 3],
  'Bridgewrights bench-2 1': [1, 2],
  'SmokeKitchen stool-1 0': [1, 2, 3],
  'SmokeKitchen bench-1 0': [2, 3],
  'SmokeKitchen bench-1 1': [1, 2],
  'SmokeKitchen bench-2 0': [2, 3],
  'SmokeKitchen bench-2 1': [1, 2],
  'SmokeKitchen bench-3 0': [2, 3],
  'SmokeKitchen bench-3 1': [1, 2],
  'ReedCradle stool-1 0': [1, 3],
  'ReedCradle bench-1 0': [3],
  'ReedCradle bench-1 1': [1],
  'ReedCradle bench-2 0': [2, 3],
  'ReedCradle bench-2 1': [1, 2],
  'ThreshingBarn stool-1 0': [2, 3],
  'ThreshingBarn bench-1 0': [2, 3],
  'ThreshingBarn bench-1 1': [1, 2],
  'WaterHouse pouf-blue-1 0': [1, 2, 3],
  'WaterHouse pouf-ochre-1 0': [1, 2, 3],
  'Caravanserai pouf-ochre-1 0': [1, 2, 3],
  'Caravanserai pouf-blue-1 0': [1, 2],
  'Caravanserai pouf-ochre-2 0': [2, 3],
  'Caravanserai pouf-blue-2 0': [1, 2, 3],
  'Caravanserai pouf-ochre-3 0': [1, 2, 3],
  'Caravanserai divan-1 0': [],
  'Caravanserai divan-1 1': [],
  'Caravanserai divan-2 0': [],
  'Caravanserai divan-2 1': [],
  'LampLoft stool-1 0': [1, 2, 3],
  'DateStore pouf-ochre-1 0': [2, 3],
  'WrecksHold crew-bench-1 0': [2],
  'WrecksHold crew-bench-1 1': [1, 2],
  'WrecksHold crew-bench-2 0': [2, 3],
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

/** A room 6 m square with its door in the south wall and, across it, a table with a chair at each end and a bench beside it. */
function commonRoom(...seated: readonly [placementId: string, place: number][]): Sector {
  const placed = (id: string, modelId: string, x: number, z: number, yaw: number) => ({ id, modelId, x, z, yaw, elevation: 0 });
  const room = interiorSector('CommonRoom', {
    size: { width: 6, depth: 6 },
    placements: [
      placed('threshold', 'timber-room-threshold', 3, 5.68, 0),
      placed('table-1', 'long-table', 3, 2.6, 0),
      placed('chair-1', 'chair', 1.93, 2.6, 90),
      placed('chair-2', 'chair', 4.07, 2.6, 270),
      placed('bench-1', 'bench', 3, 1.96, 0),
    ],
    doors: [{ id: 'exit', placement: 'threshold', anchor: 'main', target: { sector: 'Square', door: 'in' } }],
  });
  const seats = placedSeats(room, registry);
  const npcs = seated.map(([placementId, place], index): Sector['npcs'][number] => {
    const { point } = seats.find(({ ref }) => ref.placementId === placementId && ref.place === place)!;
    return { id: `guest-${index}`, name: 'Guest', characterModelId: 'dreamer-vigils', ...point, facing: 0, dialog: [], pose: 'seated' };
  });
  return { ...room, npcs };
}

describe('a room with guests on its seats', () => {
  it("leaves every way to its other places open, a chair's and a bench's beside a guest included", () => {
    expect(seatReachFailures(commonRoom())).toEqual([]);
    expect(seatReachFailures(commonRoom(['chair-1', 0], ['bench-1', 0]))).toEqual([]);
  });
});

describe('the committed rooms and lands', () => {
  it.each(withSeats.map((sector) => [sector.name, sector] as const))('let a dreamer walk from the door to every place of %s and sit there', (_name, sector) => {
    expect(seatReachFailures(sector)).toEqual([]);
  });

  it("turn each room's place only the ways its seat allows and its sitter's legs have room for in the room", () => {
    const turns = rooms.flatMap((room) => placedSeats(room, registry).map((seat) => [`${room.name} ${seat.ref.placementId} ${seat.ref.place}`, seat.turns]));
    expect(Object.fromEntries(turns)).toEqual(COMMITTED_TURNS);
  });
});
