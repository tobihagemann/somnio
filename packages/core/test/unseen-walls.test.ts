import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, isClear } from '../src/collision.ts';
import type { SpaceCollision } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { closestOnSegment, distance, distanceToRect, modelToWorld, rectContains, worldToModel } from '../src/geometry.ts';
import type { Point, Rect, Segment } from '../src/geometry.ts';
import { LAND_TABLE } from '../src/lands.ts';
import { someModelNear } from '../src/modelGrid.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import type { ModelRegistry } from '../src/modelRegistry.ts';
import { sectorOrigin, sectorPointInSpace, sectorRect } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerRadius;
/** How far from something drawn a dreamer may be stopped. */
const SEEN_WITHIN = 0.4;
/** How far apart the points tried along a wall lie. The gap grows no faster than the point moves, so between two of them it is at most half of this wider. */
const STEP = 0.05;
/** The grid the ground on foot is flooded over. */
const GRID = 0.25;
/** The floors a dreamer sees they cannot cross, where a blocker holds them. */
const WATER = new Set(['meltwater', 'sea', 'still-water']);

/** The sides of the rect as a transform turns it, counter-clockwise round it, so its outside lies to the right of each. */
function sidesOf(rect: Rect, at: (corner: Point) => Point): Segment[] {
  const corners = [
    { x: rect.x, z: rect.z },
    { x: rect.x, z: rect.z + rect.depth },
    { x: rect.x + rect.width, z: rect.z + rect.depth },
    { x: rect.x + rect.width, z: rect.z },
  ].map(at);
  return corners.map((a, index) => ({ a, b: corners[(index + 1) % corners.length]! }));
}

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

/** The ground a dreamer reaches on foot from a point, over `GRID`: whether some of it lies within a step of the given point. */
function onFoot(collision: SpaceCollision, from: Point): (point: Point) => boolean {
  const key = (column: number, row: number): number => column * 65_536 + row;
  const reached = new Map<number, boolean>();
  const queue = [{ column: Math.round(from.x / GRID), row: Math.round(from.z / GRID) }];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    const { column, row } = at;
    if (reached.has(key(column, row))) continue;
    const clear = isClear(collision, { x: column * GRID, z: row * GRID }, RADIUS);
    reached.set(key(column, row), clear);
    if (clear) queue.push({ column: column + 1, row }, { column: column - 1, row }, { column, row: row + 1 }, { column, row: row - 1 });
  }
  return ({ x, z }) => {
    const [column, row] = [Math.round(x / GRID), Math.round(z / GRID)];
    return [0, 1, -1].some((across) => [0, 1, -1].some((down) => reached.get(key(column + across, row + down)) === true));
  };
}

/**
 * Where a dreamer walking from `from` is stopped by a blocker or by the world's edge with nothing drawn
 * within `SEEN_WITHIN` of the point they are stopped at: no collider and no water. One line for each
 * wall, with its widest gap, `Infinity` where nothing is drawn within 4 m.
 */
function unseenWalls(sectors: readonly Sector[], registry: ModelRegistry, from: Point, openEdges: readonly string[] = []): string[] {
  const collision = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [...sectors] }, registry);
  const reached = onFoot(collision, from);
  const water = offWater(sectors);
  const offColliders = (point: Point, within: number): number => {
    let nearest = Infinity;
    someModelNear(collision.modelGrid, { ...point, width: 0, depth: 0 }, within, ({ transform, colliders }) => {
      const local = worldToModel(transform, point);
      for (const collider of colliders) nearest = Math.min(nearest, distanceToRect(local, collider));
      return nearest <= SEEN_WITHIN;
    });
    return nearest;
  };
  const gapAt = (point: Point): number => {
    const near = offColliders(point, SEEN_WITHIN);
    return near <= SEEN_WITHIN ? near : Math.min(offColliders(point, 4), water(point));
  };
  const sectorAt = (point: Point): Sector | undefined => sectors.find((sector) => rectContains(sectorRect(sector), point));
  const walls = [
    ...sectors
      .flatMap((sector) => sector.blockers.map((blocker) => `${sector.name}/${blocker.id}`))
      .map((name, index) => {
        const { transform, rect } = collision.blockers[index]!;
        return { name, sides: sidesOf(rect, (corner) => modelToWorld(transform, corner)) };
      }),
    ...collision.edges.map(({ a, b }) => ({
      name: 'the edge of the world',
      sides: [
        { a, b },
        { a: b, b: a },
      ],
    })),
  ];
  return walls.flatMap(({ name, sides }) => {
    let widest = { gap: SEEN_WITHIN, line: '' };
    for (const { a, b } of sides) {
      const length = distance(a, b);
      const along = { x: (b.x - a.x) / length, z: (b.z - a.z) / length };
      const count = Math.ceil(length / STEP);
      for (let index = 0; index <= count; index += 1) {
        const at = { x: a.x + (along.x * length * index) / count, z: a.z + (along.z * length * index) / count };
        const stood = { x: at.x - along.z * (RADIUS + 0.01), z: at.z + along.x * (RADIUS + 0.01) };
        if (!reached(stood) || !isClear(collision, stood, RADIUS)) continue;
        const gap = gapAt(at);
        const land = sectorAt(stood);
        if (gap <= widest.gap || land === undefined || (name === 'the edge of the world' && openEdges.includes(land.name))) continue;
        const { x, z } = sectorOrigin(land);
        widest = {
          gap,
          line: `${name} stops a dreamer ${gap.toFixed(2)} m short of anything drawn in ${land.name} at (${(at.x - x).toFixed(1)}, ${(at.z - z).toFixed(1)})`,
        };
      }
    }
    return widest.line === '' ? [] : [widest.line];
  });
}

describe('a wall a dreamer cannot see', () => {
  const field = (blockers: Sector['blockers'], placements: Sector['placements'] = [], marks: Sector['ground']['marks'] = []): string[] =>
    unseenWalls(
      [outdoorSector('Field', { x: 0, z: 0 }, { blockers, placements, ground: { backgroundMaterialId: 'grass', marks } })],
      TEST_REGISTRY,
      { x: 3, z: 3 },
      ['Field'],
    );
  const wall = { id: 'wall', x: 9, z: 9.6, width: 2, depth: 0.8, yaw: 90 };

  it('is reported where the blocker stands turned, with how far it is from what is drawn', () => {
    expect(field([wall])).toEqual(['Field/wall stops a dreamer Infinity m short of anything drawn in Field at (9.6, 11.0)']);
    const box = { id: 'box-1', modelId: 'box', x: 10, z: 10, yaw: 90, elevation: 0 };
    expect(field([wall], [box])).toEqual([]);
    expect(field([{ ...wall, x: 9.5 }], [box])).toEqual(['Field/wall stops a dreamer 0.40 m short of anything drawn in Field at (10.9, 11.0)']);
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

  it('stands nowhere in the lands of the year, but for the open rim of the Blossom Wood', () => {
    const lands: Partial<Record<string, unknown>> = LAND_TABLE;
    const outdoor = loadSectorFixtures().filter(({ kind }) => kind === 'outdoor');
    const older = outdoor.filter(({ name }) => lands[name] === undefined).map(({ name }) => name);
    expect(unseenWalls(outdoor, bundledModelRegistry(), { x: 20, z: 22 }, [...older, 'BlossomWood'])).toEqual([]);
  });
});
