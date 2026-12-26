import { describe, expect, it } from 'vitest';
import { coreCatalog } from '../src/catalog.ts';
import { distance, modelToWorld, rectContains } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { angularDistance, headingFromVector } from '../src/heading.ts';
import { bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { monsterKind } from '../src/monsterKinds.ts';
import { sectorRect } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { landLevels, placedSights } from '../src/sights.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

describe('a sight', () => {
  const sector = outdoorSector(
    'Land',
    { x: 100, z: 0 },
    {
      placements: [
        { id: 'post', modelId: 'box', x: 10, z: 10, yaw: 0, elevation: 0 },
        { id: 'north-board', modelId: 'board', x: 10, z: 10, yaw: 90, elevation: 1 },
        { id: 'south-board', modelId: 'board', x: 10, z: 10, yaw: 270, elevation: 1 },
      ],
      sights: [
        { id: 'stone', placement: 'post', title: 'Stone', line: 'It says nothing.' },
        {
          id: 'fork',
          placement: 'post',
          title: 'Signpost',
          arms: [
            { placement: 'north-board', land: 'North' },
            { placement: 'south-board', land: 'South' },
            { placement: 'post', land: 'Nowhere' },
          ],
        },
      ],
    },
  );

  it('stands where its placement does, and points each arm whose model points anywhere as its board is turned', () => {
    const [stone, fork] = placedSights(sector, TEST_REGISTRY);
    expect(stone).toEqual({ id: 'sight:Land/stone', sight: sector.sights[0], position: { x: 110, z: 10 }, arms: [] });
    expect(fork!.arms).toEqual([
      { land: 'North', facing: 180 },
      { land: 'South', facing: 0 },
    ]);
  });

  it('gives the levels at home in each land its arms name that keeps nightmares', () => {
    const spawning = (name: string, ...kinds: ('wolf' | 'ghost')[]): Sector =>
      outdoorSector(
        name,
        { x: 0, z: 0 },
        { monsterSpawns: kinds.map((kind, index) => ({ id: `s-${index}`, kind, x: 0, z: 0, width: 4, depth: 4, maxAlive: 1, eliteChance: 0 })) },
      );
    const levels = [monsterKind('wolf').level, monsterKind('ghost').level];
    expect(landLevels(sector, [spawning('North', 'wolf', 'ghost'), spawning('South')])).toEqual([
      { land: 'North', lowest: Math.min(...levels), highest: Math.max(...levels) },
    ]);
  });
});

/** How far from a post a road that leaves its fork is looked for, past the bend it leaves by. */
const FORK_METERS = 6.5;
/** How far apart two points where roads leave the fork may lie and still be one way. */
const ONE_WAY_METERS = 2.5;
/** How near a sector's edge a road has to come to lead over it. */
const EDGE_METERS = 2.5;
/** The most an arm may point past where its road leaves the fork. */
const TOLERANCE_DEGREES = 45;
/** How far a post may stand from any point of the roads its fork takes in: the fork's own reach, and the post's stand beside the road. */
const POST_METERS = 10;

interface RoadPoint extends Point {
  stroke: number;
  index: number;
  /** Whether its road begins or ends here. */
  end: boolean;
  radius: number;
}

/** The roads painted in a sector, each as its points in order. */
function roadsOf(sector: Sector): RoadPoint[][] {
  return sector.ground.marks.flatMap(({ shape }, stroke): RoadPoint[][] =>
    shape.kind === 'stroke' && shape.points.length >= 5
      ? [shape.points.map((point, index) => ({ ...point, stroke, index, end: index === 0 || index === shape.points.length - 1, radius: shape.radius }))]
      : [],
  );
}

/** The ways that leave the fork round a post or any other point, by the roads painted in its sector: where each leaves it, and the outdoor lands it leads to without coming back through the fork. A track that leads to none is no way. */
function waysFrom(sector: Sector, post: Point, sectors: readonly Sector[]): { at: Point; lands: Set<string> }[] {
  const roads = roadsOf(sector);
  const { width, depth } = sector.size;
  /** The outdoor land a road's end at the sector's edge leads over into, past the side it lies nearest. */
  const over = ({ x, z, end }: RoadPoint): string | undefined => {
    const out = Math.min(x, z, width - x, depth - z);
    if (!end || out >= EDGE_METERS) return undefined;
    const beyond = x === out ? { x: -4, z } : z === out ? { x, z: -4 } : width - x === out ? { x: width + 4, z } : { x, z: depth + 4 };
    const at = { x: sector.origin!.x + beyond.x, z: sector.origin!.z + beyond.z };
    return sectors.find((other) => other.kind === 'outdoor' && rectContains(sectorRect(other), at))?.name;
  };
  // A post near a border has a road leave the sector before it leaves the fork.
  const inFork = (point: RoadPoint): boolean => distance(point, post) < FORK_METERS && over(point) === undefined;
  const points = roads.flat();
  const leaving = roads.flatMap((road) =>
    road.flatMap((point, index) => {
      const next = road[index + 1];
      return next === undefined || inFork(point) === inFork(next) ? [] : [inFork(point) ? next : point];
    }),
  );
  const exits = leaving.filter((point, index) => leaving.findIndex((other) => distance(point, other) < ONE_WAY_METERS) === index);
  const joined = (a: RoadPoint, b: RoadPoint): boolean => (a.stroke === b.stroke ? Math.abs(a.index - b.index) === 1 : distance(a, b) <= a.radius + b.radius);
  return exits.flatMap((at) => {
    const seen = new Set([at]);
    for (const from of seen) for (const point of points) if (!inFork(point) && !seen.has(point) && joined(from, point)) seen.add(point);
    const lands = new Set([...seen].flatMap((point) => over(point) ?? []));
    return lands.size === 0 ? [] : [{ at, lands }];
  });
}

describe('the committed sights', () => {
  const registry = bundledModelRegistry();
  const sectors = loadSectorFixtures();
  const posts = sectors.flatMap((sector) =>
    sector.sights.flatMap((sight) => (sight.arms === undefined ? [] : [{ sector, sight, name: `${sector.name} ${sight.id}` }])),
  );

  it('say what they say in both languages', () => {
    const said = new Set(sectors.flatMap(({ sights }) => sights.flatMap(({ title, line }) => [title, ...(line === undefined ? [] : [line])])));
    expect(said.size).toBeGreaterThan(20);
    for (const key of said) for (const locale of ['en', 'de'] as const) expect(coreCatalog[locale][key], `${key} (${locale})`).toBeTruthy();
  });

  it('hang every board of the world on a post that names a land by it, touching it', () => {
    for (const sector of sectors) {
      const boards = sector.placements.filter(({ modelId }) => objectModel(registry, modelId)?.points !== undefined);
      const hung = sector.sights.flatMap(({ arms = [] }) => arms.map(({ placement }) => placement));
      expect(hung.toSorted(), sector.name).toEqual(boards.map(({ id }) => id).toSorted());
      for (const { placement: postId, arms = [] } of sector.sights) {
        const post = sector.placements.find(({ id }) => id === postId)!;
        for (const { placement } of arms) {
          const board = boards.find(({ id }) => id === placement)!;
          // The board's own middle lies out along the way it points, its back against the post's side.
          const onBoard = modelToWorld(board, { x: -0.22, z: -0.115 });
          expect(distance(onBoard, post), `${sector.name} ${placement}`).toBeLessThan(0.005);
        }
      }
    }
    expect(posts.length).toBeGreaterThan(0);
  });

  it.each(posts)('name every way that leaves the fork by $name, one arm each, along its road', ({ sector, sight, name }) => {
    const post = sector.placements.find(({ id }) => id === sight.placement)!;
    const ways = waysFrom(sector, post, sectors);
    const { arms } = placedSights(sector, registry).find((placed) => placed.sight === sight)!;
    expect(ways.length, `${name}: a post stands where at least three ways part`).toBeGreaterThanOrEqual(3);
    const named = ways.map(({ at, lands }) => {
      const along = headingFromVector(at.x - post.x, at.z - post.z);
      return arms.filter(({ land, facing }) => lands.has(land) && Math.abs(angularDistance(facing, along)) <= TOLERANCE_DEGREES).length;
    });
    expect(named, `${name}: ${ways.map(({ lands }) => [...lands].join('/')).join(', ')}`).toEqual(ways.map(() => 1));
    expect(arms.length).toBe(ways.length);
  });

  // The town's streets ring it, so each of them leads to every land and none has a land of its own: its post stands by hand.
  it('name, at every fork where three ways or more each lead to a land no other does, a land of each', () => {
    const forks = new Set<string>();
    const unnamed = new Set<string>();
    for (const sector of sectors.filter(({ kind }) => kind === 'outdoor')) {
      const standing = sector.sights.flatMap(({ placement, arms = [] }) =>
        arms.length === 0 ? [] : [{ at: sector.placements.find(({ id }) => id === placement)!, arms }],
      );
      for (const point of roadsOf(sector).flat()) {
        const ways = waysFrom(sector, point, sectors);
        const own = ways
          .map(({ lands }) => [...lands].filter((land) => ways.filter((way) => way.lands.has(land)).length === 1))
          .filter(({ length }) => length > 0);
        if (own.length < 3) continue;
        const fork = `${sector.name}: ${own
          .map((lands) => lands.toSorted().join('/'))
          .toSorted()
          .join(', ')}`;
        forks.add(fork);
        const named = standing.flatMap(({ at, arms }) => (distance(at, point) <= POST_METERS ? arms.map(({ land }) => land) : []));
        if (!own.every((lands) => lands.some((land) => named.includes(land)))) unnamed.add(fork);
      }
    }
    expect(forks.size).toBeGreaterThan(5);
    expect([...unnamed]).toEqual([]);
  });
});
