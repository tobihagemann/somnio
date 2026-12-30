import { describe, expect, it } from 'vitest';
import { composeSectors } from '../scripts/compose/composeSectors.ts';
import { CORRIDOR, LANDS, TREE_SHAPES } from '../scripts/compose/rules.ts';
import type { LandRules, SownLand } from '../scripts/compose/rules.ts';
import { distance, distanceToRect, rectContains } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { sectorPointInSpace, sectorRect, spawnArea } from '../src/sector.ts';
import type { Placement } from '@somnio/protocol';
import type { Sector } from '../src/sector.ts';
import { writeSectorFile } from '../src/sectorFile.ts';
import { hiddenBy, nearestOnLine, routes } from './support/composedLands.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/** The lands strewn with low growth and what trees stand in it, the rows and plots any land may be set with, and a land dressed before its neighbors were built. */

const registry = bundledModelRegistry();
const committed: readonly Sector[] = loadSectorFixtures();
const sownLands = LANDS.filter((land): land is SownLand => land.sown !== undefined);
const sectorOf = (sectors: readonly Sector[], name: string): Sector => sectors.find((sector) => sector.name === name)!;
const generated = (sector: Sector): Placement[] => sector.placements.filter((placement) => placement.id.startsWith('gen-'));

/** The committed world composed with the Poppy Meadow's rules changed, its generated pieces of each model in the space's coordinates. */
function poppiesWith(changes: Partial<SownLand>): (modelId: string) => (Point & { yaw: number })[] {
  const lands = LANDS.map((land): LandRules =>
    land.sector === 'PoppyMeadow' && land.sown !== undefined ? { ...land, rows: [], plots: [], ...changes } : land,
  );
  const meadow = sectorOf(composeSectors(committed, lands, registry), 'PoppyMeadow');
  return (modelId) =>
    generated(meadow)
      .filter((placement) => placement.modelId === modelId)
      .map((placement) => ({ ...sectorPointInSpace(meadow, placement), yaw: placement.yaw }));
}

describe('a sown land', () => {
  it.each(sownLands.map((land) => [land.sector, land] as const))('keeps the ways of %s as open as each of its growths asks', (name, land) => {
    const sector = sectorOf(committed, name);
    const ways = [
      ...routes(committed).map(({ points, radius }) => ({ points, radius: radius + CORRIDOR })),
      ...land.clearings.map((clearing) => ({ points: [clearing], radius: clearing.radius })),
    ];
    const areas = sector.monsterSpawns.map((spawn) => spawnArea(sector, spawn));
    const set = new Set([...(land.rows ?? []), ...(land.plots ?? [])].flatMap(({ models }) => models));
    let judged = 0;
    for (const placement of generated(sector).filter(({ modelId }) => !set.has(modelId))) {
      const { width, depth } = objectModel(registry, placement.modelId)!.footprint;
      const point = sectorPointInSpace(sector, placement);
      const offWay = Math.min(...land.sown.filter(({ models }) => models.includes(placement.modelId)).map((growth) => growth.offWay));
      const off = Math.min(...ways.map((way) => nearestOnLine(way.points, point) - way.radius), ...areas.map((area) => distanceToRect(point, area)));
      // Placements are written to the millimeter, a little off where they were judged.
      expect(off - Math.hypot(width, depth) / 2, placement.id).toBeGreaterThan(offWay - 0.002);
      judged += 1;
    }
    expect(judged).toBeGreaterThan(10);
  });
});

describe('the trees of a sown land', () => {
  const treed = sownLands.flatMap((land) => {
    const models = new Set(land.sown.flatMap((growth) => (growth.trees === true ? growth.models : [])));
    return models.size === 0 ? [] : [[land.sector, land, models] as const];
  });

  it.each(treed)('hide next to none of the spawn areas, clearings, and roads of %s', (name, land, models) => {
    const sector = sectorOf(committed, name);
    const trees = generated(sector)
      .filter(({ modelId }) => models.has(modelId))
      .map((placement) => ({ ...sectorPointInSpace(sector, placement), shape: TREE_SHAPES[placement.modelId]! }));
    expect(trees.length).toBeGreaterThan(10);
    const hidden = hiddenBy(trees);
    const areas = sector.monsterSpawns.map((spawn) => spawnArea(sector, spawn));
    const ways = routes([sector]);
    const seen = { cells: 0, hidden: 0 };
    const rect = sectorRect(sector);
    for (let x = rect.x + 0.125; x < rect.x + rect.width; x += 0.25) {
      for (let z = rect.z + 0.125; z < rect.z + rect.depth; z += 0.25) {
        const point = { x, z };
        const open =
          areas.some((area) => rectContains(area, point)) ||
          land.clearings.some((clearing) => distance(point, clearing) <= clearing.radius) ||
          ways.some(({ points, radius }) => nearestOnLine(points, point) <= radius);
        if (!open) continue;
        seen.cells += 1;
        if (hidden(point)) seen.hidden += 1;
      }
    }
    expect(seen.hidden / seen.cells).toBeLessThanOrEqual(0.01);
  });
});

describe('a row', () => {
  // Straight across the Poppy Meadow, over its road.
  const line = [
    { x: 8, z: 70 },
    { x: 34, z: 70 },
  ];

  it('stands its pieces end to end along its line, and opens where a road passes through it', () => {
    const walls = poppiesWith({ rows: [{ points: line, models: ['field-wall'], overlap: 0 }], clearings: [] })('field-wall').sort((a, b) => a.x - b.x);
    const { width } = objectModel(registry, 'field-wall')!.footprint;
    expect(walls.every(({ z, yaw }) => z === 70 && yaw === 0)).toBe(true);
    const gaps = walls.slice(1).map((wall, index) => wall.x - walls[index]!.x);
    const joints = gaps.filter((gap) => Math.abs(gap - width) < 0.01);
    expect(joints.length).toBe(gaps.length - 1);
    const road = routes(committed).find(({ id }) => id === 'gen-road-south')!;
    for (const wall of walls) expect(nearestOnLine(road.points, wall)).toBeGreaterThan(road.radius + CORRIDOR);
  });

  it('sets its second line half a piece on, to the left of the way it runs', () => {
    const pieces = poppiesWith({ rows: [{ points: line, models: ['field-wall'], overlap: 0, lines: 2, apart: 1.5 }], clearings: [] })('field-wall');
    const [first, second] = [pieces.filter(({ z }) => z === 70), pieces.filter(({ z }) => z === 68.5)];
    expect(first.length + second.length).toBe(pieces.length);
    const { width } = objectModel(registry, 'field-wall')!.footprint;
    const nearest = Math.min(...second.map(({ x }) => Math.abs(x - first[0]!.x)));
    expect(nearest).toBeCloseTo(width / 2, 2);
  });
});

describe('a plot', () => {
  it('fills its outline with lines a step on from one another, along its yaw, and is sown with nothing else', () => {
    const outline = [
      { x: 26, z: 70 },
      { x: 36, z: 70 },
      { x: 36, z: 79 },
      { x: 26, z: 79 },
    ];
    const plots = [{ outline, models: ['stook'], yaw: 0, step: 3, apart: 2.5 }];
    const inside = ({ x, z }: Point): boolean => x > 26 && x < 36 && z > 70 && z < 79;
    const pieces = poppiesWith({ plots, clearings: [] });
    const stooks = pieces('stook');
    expect(stooks.length).toBeGreaterThan(6);
    expect(stooks.every(inside)).toBe(true);
    expect(new Set(stooks.map(({ z }) => z)).size).toBe(3);
    for (const stook of stooks) {
      const others = stooks.filter((other) => other !== stook && other.z === stook.z).map((other) => Math.abs(other.x - stook.x));
      expect(Math.min(...others)).toBeCloseTo(3, 2);
      const beside = stooks.filter((other) => other.z !== stook.z).map((other) => distance(other, stook));
      expect(Math.min(...beside)).toBeCloseTo(Math.hypot(1.5, 2.5), 2);
    }
    expect(pieces('poppy-clump-c').some(inside)).toBe(false);
  });
});

describe('a land dressed before its neighbors were built', () => {
  const composedWithout = new Map<string, readonly Sector[]>();
  /** The committed world composed without some lands, once for all that were dressed before the same ones. */
  const worldWithout = (later: readonly string[]): readonly Sector[] => {
    const key = later.join();
    const known =
      composedWithout.get(key) ??
      composeSectors(
        committed.filter((sector) => !later.includes(sector.name)),
        LANDS,
        registry,
      );
    composedWithout.set(key, known);
    return known;
  };

  it.each(LANDS.filter((land) => land.laterLands !== undefined).map((land) => [land.sector, land.laterLands!] as const))(
    'has %s composed the same without %j',
    (name, later) => {
      expect(writeSectorFile(sectorOf(worldWithout(later), name))).toBe(writeSectorFile(sectorOf(committed, name)));
    },
  );
});
