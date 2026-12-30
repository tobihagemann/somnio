import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, collisionNear, isClear } from '../src/collision.ts';
import type { SpaceCollision } from '../src/collision.ts';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import {
  closestOnSegment,
  closestOnShape,
  distance,
  distanceToRect,
  distanceToShape,
  modelToWorld,
  pointRect,
  rectContains,
  worldToModel,
} from '../src/geometry.ts';
import type { Point, Rect, Segment } from '../src/geometry.ts';
import { LAND_TABLE } from '../src/lands.ts';
import { someModelNear } from '../src/modelGrid.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import type { ModelRegistry } from '../src/modelRegistry.ts';
import { sectorOrigin, sectorPointInSpace, sectorRect } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID, resolveDoor } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerSlimRadius;
/** How far from something drawn a dreamer may be stopped: a hand's breadth. */
const SEEN_WITHIN = 0.1;
/** The widest opening between two drawn things that a blocker may close from one to the other. */
const OPENING = 0.8;
/** How far before the edge of painted water a dreamer may be stopped: its paint fades over as much to either side. */
const WATER_WITHIN = SOMNIO_PROTOCOL_CONSTANTS.markFeatherMeters / 2;
/** How far behind a door's trigger a dreamer may be stopped, on the sill that is drawn there. */
const SILL = 0.4;
/** How far from something drawn the line between two lands may stop a dreamer, where nobody may stand on it: as deep as the hollows between the round pieces of the row that stands up to it. */
const HOLLOW = 0.35;
/** What stops a dreamer before something drawn over their head alone, which blocks nobody, and where it does most: the winding stair where it comes down in the Mystic Tower. */
const BEFORE_WHAT_HANGS = [
  'EdariaMysticTower/wall-23 stops a dreamer 0.38 m short of anything drawn in EdariaMysticTower at (1.5, 1.5)',
  'EdariaMysticTower/wall-24 stops a dreamer 0.46 m short of anything drawn in EdariaMysticTower at (1.5, 1.6)',
];
/** How far apart the points tried along a wall lie. The gap grows no faster than the point moves, so between two of them it is at most half of this wider. */
const STEP = 0.05;
/** The grid the ground on foot is flooded over, fine enough to go through the narrowest gap a dreamer does. */
const GRID = 0.1;
/** The side of the tiles the grid's cells are judged in, each against the little that stands near it. */
const TILE = 2;
/** What the sides of the lands and the rooms are called in a line. */
const EDGE = 'the edge';
/** The floors a dreamer sees they cannot cross, where a blocker holds them. */
const WATER = new Set(['meltwater', 'sea', 'still-water']);

/** How far a point lies from the nearest water painted near it, `Infinity` where none is near. */
function offWater(sectors: readonly Sector[]): (point: Point) => number {
  const shapes = sectors.flatMap((sector) =>
    sector.ground.marks.flatMap(({ materialId, shape }) => {
      if (!WATER.has(materialId)) return [];
      const points = shape.points.map((point) => sectorPointInSpace(sector, point));
      const closed = shape.kind === 'polygon';
      const sides = points.flatMap((a, index) => (closed || index + 1 < points.length ? [{ a, b: points[(index + 1) % points.length]! }] : []));
      return [{ sides, closed, radius: shape.kind === 'stroke' ? shape.radius : 0 }];
    }),
  );
  return (point) => {
    let nearest = Infinity;
    for (const { sides, closed, radius } of shapes) {
      const crossed = sides.filter(({ a, b }) => a.z > point.z !== b.z > point.z && point.x < a.x + ((point.z - a.z) / (b.z - a.z)) * (b.x - a.x));
      if (closed && crossed.length % 2 === 1) return 0;
      for (const side of sides) nearest = Math.min(nearest, Math.max(0, distance(point, closestOnSegment(point, side)) - radius));
    }
    return nearest;
  };
}

/** Where a space's doors and spawns set a dreamer down. */
function startsIn(sectors: readonly Sector[], registry: ModelRegistry): Point[] {
  return sectors.flatMap((sector) => [
    ...(sector.spawn === undefined ? [] : [sectorPointInSpace(sector, sector.spawn)]),
    ...sector.doors.flatMap((door) => resolveDoor(sector, door, registry)?.arrival ?? []),
  ]);
}

interface Walked {
  /** Whether a dreamer comes within a step of the point. */
  reaches: (point: Point) => boolean;
  /** The share of the rect a dreamer comes to stand on. */
  share: (rect: Rect) => number;
}

/** The ground a dreamer reaches on foot from any of the points, over `GRID`. */
function onFoot(collision: SpaceCollision, from: readonly Point[]): Walked {
  const west = Math.min(...collision.sectors.map(({ x }) => x));
  const north = Math.min(...collision.sectors.map(({ z }) => z));
  const columns = Math.ceil((Math.max(...collision.sectors.map(({ x, width }) => x + width)) - west) / GRID) + 1;
  const rows = Math.ceil((Math.max(...collision.sectors.map(({ z, depth }) => z + depth)) - north) / GRID) + 1;
  const cellAt = ({ x, z }: Point): number => Math.round((z - north) / GRID) * columns + Math.round((x - west) / GRID);
  const tiles = new Map<number, SpaceCollision>();
  const clear = (cell: number): boolean => {
    const point = { x: west + (cell % columns) * GRID, z: north + Math.floor(cell / columns) * GRID };
    const [across, down] = [Math.floor((point.x - west) / TILE), Math.floor((point.z - north) / TILE)];
    const key = down * columns + across;
    let near = tiles.get(key);
    if (near === undefined) {
      near = collisionNear(collision, { x: west + across * TILE, z: north + down * TILE, width: TILE, depth: TILE }, RADIUS);
      tiles.set(key, near);
    }
    return isClear(near, point, RADIUS);
  };
  const reached = new Uint8Array(columns * rows);
  const queue: number[] = [];
  const visit = (cell: number): void => {
    if (reached[cell] !== 0 || !clear(cell)) return;
    reached[cell] = 1;
    queue.push(cell);
  };
  from.forEach((point) => visit(cellAt(point)));
  for (let cell = queue.pop(); cell !== undefined; cell = queue.pop()) [cell + 1, cell - 1, cell + columns, cell - columns].forEach(visit);
  return {
    reaches: (point) => [0, 1, -1].some((down) => [0, 1, -1].some((across) => reached[cellAt(point) + down * columns + across] === 1)),
    share: ({ x, z, width, depth }) => {
      let count = 0;
      for (let down = GRID / 2; down < depth; down += GRID) {
        for (let across = GRID / 2; across < width; across += GRID) count += reached[cellAt({ x: x + across, z: z + down })]!;
      }
      return (count * GRID ** 2) / (width * depth);
    },
  };
}

interface Judged {
  /** One line for each wall that stops a dreamer unseen, with its widest gap, `Infinity` where nothing is drawn within 4 m. */
  unseen: string[];
  /** By sector, at how many points along its walls a dreamer was stopped. */
  stops: Map<string, number>;
  /** By sector, the share of it a dreamer comes to on foot. */
  walked: Map<string, number>;
}

/**
 * Where a dreamer walking from one of `starts` is stopped by a blocker or by the world's or a room's edge with nothing
 * drawn near the point they are stopped at: no collider, no opening between two that the stop lies across, no water, and
 * no door to walk out through.
 */
function unseenWalls(sectors: readonly Sector[], registry: ModelRegistry, starts: readonly Point[], openEdges: readonly string[] = []): Judged {
  const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [...sectors] }, registry);
  const ground = onFoot(collision, starts);
  const water = offWater(sectors);
  const doors = sectors.flatMap((sector) => sector.doors.flatMap((door) => resolveDoor(sector, door, registry) ?? []));
  const offColliders = (point: Point, within: number): number => {
    let nearest = Infinity;
    someModelNear(collision.modelGrid, pointRect(point), within, ({ transform, colliders }) => {
      const local = worldToModel(transform, point);
      for (const collider of colliders) nearest = Math.min(nearest, distanceToShape(local, collider));
      return nearest <= SEEN_WITHIN;
    });
    return nearest;
  };
  /** Whether a point lies on the shortest way across an opening between two drawn things. */
  const closesOpening = (point: Point): boolean => {
    const sides: Point[] = [];
    someModelNear(collision.modelGrid, pointRect(point), OPENING, ({ transform, colliders }) => {
      const local = worldToModel(transform, point);
      sides.push(...colliders.map((collider) => modelToWorld(transform, closestOnShape(local, collider))));
      return false;
    });
    return sides.some((a, index) =>
      sides.slice(0, index).some((b) => distance(a, b) <= OPENING && distance(point, closestOnSegment(point, { a, b })) <= SEEN_WITHIN),
    );
  };
  /** How far a point is from anything drawn, 0 where something says why a dreamer stops there. */
  const gapAt = (point: Point): number => {
    const near = offColliders(point, SEEN_WITHIN);
    if (near <= SEEN_WITHIN) return near;
    const offDoor = Math.min(...doors.map(({ transform, trigger }) => distanceToRect(worldToModel(transform, point), trigger)));
    const offWater = water(point);
    if (closesOpening(point) || offWater <= WATER_WITHIN || offDoor <= SILL) return 0;
    return Math.min(offColliders(point, 4), offWater, offDoor);
  };
  const sectorAt = (point: Point): Sector | undefined => sectors.find((sector) => rectContains(sectorRect(sector), point));
  const walls = [
    ...sectors
      .flatMap((sector) => sector.blockers.map((blocker) => `${sector.name}/${blocker.id}`))
      .map((name, index) => {
        const { transform, shape } = collision.blockers[index]!;
        return { name, sides: shape.map(({ a, b }): Segment => ({ a: modelToWorld(transform, a), b: modelToWorld(transform, b) })) };
      }),
    ...collision.edges.map(({ a, b }) => ({
      name: EDGE,
      sides: [
        { a, b },
        { a: b, b: a },
      ],
    })),
  ];
  const stops = new Map<string, number>();
  const unseen = walls.flatMap(({ name, sides }) => {
    let widest = { gap: 0, line: '' };
    for (const { a, b } of sides) {
      const length = distance(a, b);
      const along = { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
      const count = Math.ceil(length / STEP);
      for (let index = 0; index <= count; index += 1) {
        const at = { x: a.x + (along.x * length * index) / count, z: a.z + (along.z * length * index) / count };
        const stood = { x: at.x - along.z * (RADIUS + 0.01), z: at.z + along.x * (RADIUS + 0.01) };
        const land = sectorAt(stood);
        if (land === undefined || !ground.reaches(stood) || !isClear(collision, stood, RADIUS)) continue;
        stops.set(land.name, (stops.get(land.name) ?? 0) + 1);
        const gap = gapAt(at);
        const seen = sectorAt(at) === land || name === EDGE ? SEEN_WITHIN : HOLLOW;
        if (gap <= Math.max(seen, widest.gap) || (name === EDGE && openEdges.includes(land.name))) continue;
        const { x, z } = sectorOrigin(land);
        widest = {
          gap,
          line: `${name} stops a dreamer ${gap.toFixed(2)} m short of anything drawn in ${land.name} at (${(at.x - x).toFixed(1)}, ${(at.z - z).toFixed(1)})`,
        };
      }
    }
    return widest.line === '' ? [] : [widest.line];
  });
  return { unseen, stops, walked: new Map(sectors.map((sector) => [sector.name, ground.share(sectorRect(sector))])) };
}

describe('a wall a dreamer cannot see', () => {
  const registry = bundledModelRegistry();

  const field = (blockers: Sector['blockers'], placements: Sector['placements'] = [], marks: Sector['ground']['marks'] = []): string[] =>
    unseenWalls(
      [outdoorSector('Field', { x: 0, z: 0 }, { blockers, placements, ground: { backgroundMaterialId: 'grass', marks } })],
      TEST_REGISTRY,
      [{ x: 3, z: 3 }],
      ['Field'],
    ).unseen;
  const wall = { id: 'wall', x: 9, z: 9.6, width: 2, depth: 0.8, yaw: 90 };
  const box = { id: 'box-1', modelId: 'box', x: 10, z: 10, yaw: 90, elevation: 0 };

  it('is reported where the blocker stands turned, with how far it is from what is drawn', () => {
    expect(field([wall])).toEqual(['Field/wall stops a dreamer Infinity m short of anything drawn in Field at (9.6, 11.0)']);
    expect(field([wall], [box])).toEqual([]);
    expect(field([{ ...wall, x: 9.15 }], [box])).toEqual([]);
    expect(field([{ ...wall, x: 9.3 }], [box])).toEqual(['Field/wall stops a dreamer 0.20 m short of anything drawn in Field at (10.7, 11.0)']);
  });

  it('is none where the blocker closes a narrow opening from one thing to the other, and one where it stands before it or the opening is wide', () => {
    const beside = (apart: number) => [box, { ...box, id: 'box-2', z: 12 + apart }];
    const across = { id: 'wall', x: 9.95, z: 10.95, width: 0.1, depth: 1, yaw: 0 };
    expect(field([across], beside(0.75))).toEqual([]);
    expect(field([{ ...across, x: 10.65 }], beside(0.75))).toHaveLength(1);
    expect(field([across], beside(0.9))).toEqual(['Field/wall stops a dreamer 0.45 m short of anything drawn in Field at (9.9, 11.4)']);
  });

  it('is none where the blocker holds water', () => {
    const points = [
      { x: 9.5, z: 8.9 },
      { x: 10.5, z: 8.9 },
      { x: 10.5, z: 11.1 },
      { x: 9.5, z: 11.1 },
    ];
    const lake = (materialId: string) => [{ id: 'lake', materialId, opacity: 1, shape: { kind: 'polygon' as const, points } }];
    expect(field([wall], [], lake('still-water'))).toEqual([]);
    expect(field([wall], [], lake('dirt'))).toHaveLength(1);
  });

  it('is no deep water: what holds a swimmer off nothing is painted as water at every corner', () => {
    const sectors = loadSectorFixtures();
    const water = offWater(sectors);
    const deep = sectors.flatMap((sector) => sector.blockers.filter(({ deepWater }) => deepWater === true).map((blocker) => ({ sector, blocker })));
    expect(deep.map(({ sector }) => sector.name)).toContain('Oasis');
    for (const { sector, blocker } of deep) {
      const { x, z, width, depth } = blocker;
      for (const corner of [
        { x, z },
        { x: x + width, z },
        { x, z: z + depth },
        { x: x + width, z: z + depth },
      ])
        expect(water(sectorPointInSpace(sector, corner)), `${sector.name}/${blocker.id}`).toBe(0);
    }
  });

  /** Every start stands clear, or the walk from it would judge nothing. */
  const judged = (space: readonly Sector[], openEdges: readonly string[] = []): Judged => {
    const starts = startsIn(space, registry);
    const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [...space] }, registry);
    expect(starts.filter((start) => !isClear(collision, start, RADIUS))).toEqual([]);
    return unseenWalls(space, registry, starts, openEdges);
  };

  it('stands nowhere in the lands of the year, but for the open rim of the Blossom Wood', () => {
    const lands: Partial<Record<string, unknown>> = LAND_TABLE;
    const outdoor = loadSectorFixtures().filter(({ kind }) => kind === 'outdoor');
    const older = outdoor.filter(({ name }) => lands[name] === undefined).map(({ name }) => name);
    const { unseen, stops, walked } = judged(outdoor, [...older, 'BlossomWood']);
    expect(unseen).toEqual([]);
    expect([...walked].filter(([, share]) => share < 0.3)).toEqual([]);
    expect(Math.max(...stops.values())).toBeGreaterThan(1000);
  });

  it('stands nowhere in a room but at a door', () => {
    const rooms = loadSectorFixtures().filter(({ kind }) => kind === 'interior');
    const results = rooms.map((room) => judged([room]));
    expect(results.flatMap(({ unseen }) => unseen)).toEqual(BEFORE_WHAT_HANGS);
    expect(results.flatMap(({ walked }) => [...walked]).filter(([, share]) => share < 0.2)).toEqual([]);
    expect(rooms.filter(({ name }, index) => (results[index]!.stops.get(name) ?? 0) < 10).map(({ name }) => name)).toEqual([]);
  });
});
