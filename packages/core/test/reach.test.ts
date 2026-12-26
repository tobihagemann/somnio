import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, canStand, npcBodies } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { heading, pointAhead } from '../src/heading.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import { PATHFINDING, findPathBeside, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import type { PathGrid } from '../src/pathfinding.ts';
import { inReach, metersFrom, nearestOfTarget, pointTarget } from '../src/reach.ts';
import type { ReachTarget } from '../src/reach.ts';
import { placedFixtures, sectorPointInSpace } from '../src/sector.ts';
import { placedThings } from '../src/things.ts';
import { buildWorld } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerRadius;

/** The length of the walk along the waypoints. */
function walked(from: Point, waypoints: readonly Point[]): number {
  return waypoints.reduce((meters, waypoint, index) => meters + distance(index === 0 ? from : waypoints[index - 1]!, waypoint), 0);
}

describe('a target', () => {
  // A bench 4 m wide and 1 m deep, turned a quarter, so its long side runs along z.
  const bench: ReachTarget = { transform: { x: 10, z: 10, yaw: 90 }, extent: [{ x: -2, z: -0.5, width: 4, depth: 1 }], reach: 0.7 };

  it('is reached from every side of the ground it takes up, turned as it stands', () => {
    for (const from of [
      { x: 11.2, z: 11.9 },
      { x: 8.8, z: 8.1 },
      { x: 10, z: 12.69 },
      { x: 10, z: 7.31 },
    ])
      expect(inReach(bench, from)).toBe(true);
    expect(inReach(bench, { x: 11.3, z: 10 })).toBe(false);
    expect(metersFrom(bench, { x: 13.5, z: 6 })).toBeCloseTo(Math.hypot(3, 2), 9);
    expect(nearestOfTarget(bench, { x: 13.5, z: 6 })).toEqual({ x: expect.closeTo(10.5, 9), z: expect.closeTo(8, 9) });
  });

  it('may be one point', () => {
    expect(inReach(pointTarget({ x: 3, z: 4 }, 2), { x: 3, z: 6 })).toBe(true);
    expect(inReach(pointTarget({ x: 3, z: 4 }, 2), { x: 3, z: 6.1 })).toBe(false);
  });
});

describe('a path beside a target', () => {
  /** A 20 m field with a wall 9 m long from its west edge at z 9.8 to 10.2, and a thing let into it at x 6. */
  const sector = outdoorSector('Field', { x: 0, z: 0 }, { blockers: [{ id: 'wall', x: 0, z: 9.8, width: 9, depth: 0.4, yaw: 0 }] });
  const collision = buildSpaceCollision({ id: 'outdoors', sectors: [sector] }, TEST_REGISTRY);
  const grid = { collision, rasters: [rasterizeWalkable(walkRasterInputs(collision, sector))] };
  const inWall: ReachTarget = { transform: { x: 6, z: 10, yaw: 0 }, extent: [{ x: -0.5, z: -0.2, width: 1, depth: 0.4 }], reach: 0.7, stance: RADIUS + 0.05 };
  const beside = (from: Point, target: ReachTarget, bodies = [] as { x: number; z: number; radius: number }[]) =>
    findPathBeside(grid, from, target, bodies, new Set());

  it('ends on the side the walker comes from, stepped up to it', () => {
    for (const from of [
      { x: 6, z: 14 },
      { x: 6, z: 6 },
    ]) {
      const { reached, waypoints } = beside(from, inWall);
      const end = waypoints.at(-1)!;
      expect(reached).toBe(true);
      expect(Math.sign(end.z - 10)).toBe(Math.sign(from.z - 10));
      expect(metersFrom(inWall, end)).toBeCloseTo(RADIUS + 0.05, 6);
      expect(walked(from, waypoints)).toBeLessThan(4);
    }
  });

  it('goes to a free spot where another body stands on the nearest', () => {
    const taken = { x: 6, z: 10.6, radius: RADIUS };
    const { reached, waypoints } = beside({ x: 6, z: 14 }, inWall, [taken]);
    const end = waypoints.at(-1)!;
    expect(reached).toBe(true);
    expect(inReach(inWall, end)).toBe(true);
    expect(distance(end, taken)).toBeGreaterThanOrEqual(2 * RADIUS);
  });

  it('stands still once in reach of a target with no stance, and steps up to one with it', () => {
    const at = { x: 6, z: 10.85 };
    const { transform, extent, reach } = inWall;
    expect(beside(at, { transform, extent, reach }).waypoints).toEqual([]);
    expect(metersFrom(inWall, beside(at, inWall).waypoints.at(-1)!)).toBeCloseTo(RADIUS + 0.05, 6);
  });

  it('ends in front of what stands between, rather than going round it', () => {
    const beyond = pointTarget({ x: 6, z: 9 }, 2, 0.7);
    const { reached, waypoints } = beside({ x: 6, z: 14 }, beyond);
    expect(reached).toBe(true);
    expect(waypoints.at(-1)!.z).toBeGreaterThan(10.2 + RADIUS - 1e-6);
    expect(waypoints.at(-1)!.z).toBeLessThan(10.2 + RADIUS + 0.06);
  });

  it('comes as near as it can to a target it cannot reach', () => {
    const { reached, waypoints } = beside({ x: 6, z: 14 }, { ...inWall, transform: { x: 23, z: 14, yaw: 0 } });
    expect(reached).toBe(false);
    expect(waypoints.at(-1)!.x).toBeGreaterThan(19);
  });
});

/** The directions round a target it is tried from. */
const DIRECTIONS = Array.from({ length: 24 }, (_, index) => index * 15);
/** How far past what it blocks a body still counts as standing round it. */
const ROUND_METERS = 1.5;
/** The most a walk up to it may be from there. */
const SHORT_WALK_METERS = 1.75;

/**
 * What a dreamer comes to from one side alone, and why. The rest is come to from at least two sides,
 * two directions more than a quarter turn apart.
 */
const ONE_SIDED: Record<string, string> = {
  'WrecksHold sea-chest-1': 'stands in the corner of the hull and the bow, with a row of hammocks across its other side',
};

describe('everything a dreamer acts on in the committed world', () => {
  const registry = bundledModelRegistry();
  const { spaces } = buildWorld(loadSectorFixtures(), registry);
  const targets = [...spaces.values()].flatMap((space) => {
    const named = space.sectors.flatMap((sector): { name: string; target: ReachTarget }[] => [
      ...placedThings(sector, registry).flatMap((placed) =>
        placed.thing.verb === undefined ? [] : [{ name: `${sector.name} ${placed.thing.id}`, target: placed }],
      ),
      ...placedFixtures(sector).map(({ id, position }) => ({ name: `${sector.name} ${id}`, target: pointTarget(position, SOMNIO_CONSTANTS.speakingDistance) })),
      ...sector.npcs.map((npc) => ({
        name: `${sector.name} ${npc.id}`,
        target: pointTarget(sectorPointInSpace(sector, npc), SOMNIO_CONSTANTS.speakingDistance, 2 * RADIUS),
      })),
    ]);
    return named.length === 0 ? [] : [{ space, named }];
  });

  it.each(targets.map(({ space, named }) => [space.id, { space, named }] as const))(
    'is acted on from wherever a body can stand round it, by a short walk, in %s',
    (_id, { space, named }) => {
      const collision = buildSpaceCollision(space, registry);
      const npcs = npcBodies(space);
      const grid: PathGrid = { collision, rasters: space.sectors.map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector))) };
      const failures: string[] = [];
      for (const { name, target } of named) {
        const { x, z } = target.transform;
        const stands = DIRECTIONS.flatMap((direction) => {
          for (let out = 0; out <= 4; out += PATHFINDING.cell / 5) {
            const from = pointAhead({ x, z }, heading(direction), out);
            const away = metersFrom(target, from);
            if (away > 0 && away <= ROUND_METERS && canStand(collision, from, npcs)) return [{ direction, from }];
          }
          return [];
        });
        const acts = stands.filter(({ from }) => {
          const { reached, waypoints } = findPathBeside(grid, from, target, npcs, new Set());
          return reached && inReach(target, waypoints.at(-1) ?? from) && walked(from, waypoints) <= SHORT_WALK_METERS;
        });
        if (stands.length === 0) failures.push(`${name}: no body can stand round it`);
        if (acts.length < stands.length * 0.75) failures.push(`${name}: from ${acts.length} of the ${stands.length} directions a body can stand in`);
        const apart = Math.max(0, ...acts.flatMap((one) => acts.map((other) => 180 - Math.abs(180 - Math.abs(one.direction - other.direction)))));
        if (apart <= 90 !== name in ONE_SIDED) failures.push(`${name}: ${apart <= 90 ? 'from one side alone' : 'listed as one-sided, but is not'}`);
      }
      expect(failures).toEqual([]);
    },
    60_000,
  );
});
