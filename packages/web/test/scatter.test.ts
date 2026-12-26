import { describe, expect, it } from 'vitest';
import { SECTOR_BORDER_SUPPORT_METERS, SOMNIO_CONSTANTS, bundledModelRegistry, objectModel, rectContains, resolveDoor, worldToModel } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { rasterizeGround, sampleGroundField } from '@/scene/groundField';
import { GROUND_MATERIAL_IDS, TURF_FLOORS } from '@/scene/groundMaterials';
import type { GroundMaterialId } from '@/scene/groundMaterials';
import { TURF_REACH, WHEAT_REACH, scatterSector } from '@/scene/scatter';
import type { Scatter } from '@/scene/scatter';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';

/** What grows on the ground: placed by seed, so the same inputs grow the same, and kept off the doors and the paving, the flowers and pebbles off what blocks too. */

const registry = bundledModelRegistry();

const meadow = (): SectorView =>
  outdoorSector(
    'Meadow',
    { x: 0, z: 0 },
    {
      size: { width: 20, depth: 20 },
      ground: {
        backgroundMaterialId: 'grass-meadow',
        marks: [
          {
            id: 'road',
            materialId: 'dirt-path',
            opacity: 1,
            shape: {
              kind: 'stroke',
              radius: 1.2,
              points: [
                { x: 2, z: 10 },
                { x: 18, z: 12 },
              ],
            },
          },
          {
            id: 'plaza',
            materialId: 'cobble-town',
            opacity: 1,
            shape: {
              kind: 'polygon',
              points: [
                { x: 3, z: 2 },
                { x: 7, z: 2 },
                { x: 7, z: 6 },
                { x: 3, z: 6 },
              ],
            },
          },
        ],
      },
      placements: [
        { id: 'house', modelId: 'building-house', x: 15.9, z: 5.9, yaw: 270, elevation: 0 },
        { id: 'oak', modelId: 'tree-1-b', x: 5, z: 16, yaw: 30, elevation: 0 },
        // Blocks nothing, so only the door scan keeps the grass off its trigger, which crosses a bucket's edge.
        { id: 'cellar', modelId: 'timber-room-threshold', x: 9.9, z: 15.9, yaw: 0, elevation: 0 },
      ],
      doors: [
        { id: 'to-shop', placement: 'house', anchor: 'main', target: { sector: 'Shop', door: 'exit' } },
        { id: 'to-cellar', placement: 'cellar', anchor: 'main', target: { sector: 'Cellar', door: 'exit' } },
      ],
    },
  );
const wood = (backgroundMaterialId: GroundMaterialId = 'forest-floor'): SectorView =>
  outdoorSector(
    'Wood',
    { x: 20, z: 0 },
    {
      size: { width: 20, depth: 20 },
      ground: { backgroundMaterialId, marks: [] },
      placements: [{ id: 'oak', modelId: 'tree-1-c', x: 0.4, z: 15, yaw: 0, elevation: 0 }],
    },
  );
/** Neighbors to the north and west, each with a tree whose footprint crosses into the meadow. */
const north = (): SectorView =>
  outdoorSector(
    'North',
    { x: 0, z: -20 },
    {
      size: { width: 20, depth: 20 },
      ground: { backgroundMaterialId: 'grass-meadow', marks: [] },
      placements: [{ id: 'oak', modelId: 'tree-1-b', x: 10, z: 19.8, yaw: 0, elevation: 0 }],
    },
  );
const west = (): SectorView =>
  outdoorSector(
    'West',
    { x: -20, z: 0 },
    {
      size: { width: 20, depth: 20 },
      ground: { backgroundMaterialId: 'grass-meadow', marks: [] },
      placements: [{ id: 'oak', modelId: 'tree-1-c', x: 19.8, z: 6, yaw: 0, elevation: 0 }],
    },
  );

function grow(sector: SectorView, neighbors: SectorView[]): Scatter {
  return scatterSector({ sector, neighbors, field: rasterizeGround({ sector, neighbors }), registry });
}

/** Where each tuft stands and on which floor, tile by tile. */
function tufts(scatter: Scatter): { x: number; z: number; floor: GroundMaterialId }[] {
  return scatter.turf.flatMap(({ roots, floors }) =>
    Array.from(floors, (floor, tuft) => ({ x: roots[tuft * 2]!, z: roots[tuft * 2 + 1]!, floor: TURF_FLOORS[floor]! })),
  );
}

const flat = (materialId: GroundMaterialId, side = 20): SectorView =>
  outdoorSector('Flat', { x: 0, z: 0 }, { size: { width: side, depth: side }, ground: { backgroundMaterialId: materialId, marks: [] } });

describe('scatter', () => {
  it('grows the same from the same sector and neighbors', () => {
    const first = grow(meadow(), [wood()]);
    expect(tufts(first).length).toBeGreaterThan(10_000);
    expect(first.flowers.length).toBeGreaterThan(0);
    expect(first.pebbles.length).toBeGreaterThan(0);
    expect(grow(meadow(), [wood()])).toEqual(first);
  });

  it('grows no turf on leaf litter, where forest floor grows it, and the same pebbles', () => {
    const forest = grow(wood(), []);
    const litter = grow(wood('leaf-litter'), []);
    expect(forest.turf.length).toBeGreaterThan(0);
    expect(litter.turf).toEqual([]);
    expect(litter.pebbles.length).toBeGreaterThan(0);
    expect(litter.pebbles).toEqual(forest.pebbles);
  });

  it("grows the petals' meadow as the meadow and the jungle's floor as the forest's, each tuft on its own floor", () => {
    const places = (scatter: Scatter): unknown => ({ ...scatter, turf: tufts(scatter).map(({ x, z }) => [x, z]) });
    for (const [like, material] of [
      ['grass-meadow', 'petal-meadow'],
      ['forest-floor', 'jungle-floor'],
    ] as const) {
      const [one, other] = [grow(flat(like), []), grow(flat(material), [])];
      expect(places(other)).toEqual(places(one));
      expect(new Set(tufts(one).map((tuft) => tuft.floor))).toEqual(new Set([like]));
      expect(new Set(tufts(other).map((tuft) => tuft.floor))).toEqual(new Set([material]));
    }
  });

  it('grows nothing on wax, water, or a wet bank, no flower or pebble where they reach past an eighth of the ground, and turf until they hold 0.4', () => {
    for (const background of ['honeycomb-wax', 'meltwater', 'wet-bank'] as const) {
      expect(grow(wood(background), [])).toEqual({ turf: [], pebbles: [], flowers: [] });
    }
    const river = (materialId: GroundMaterialId): SectorView =>
      outdoorSector(
        'River',
        { x: 0, z: 0 },
        {
          size: { width: 20, depth: 20 },
          ground: {
            backgroundMaterialId: 'grass-meadow',
            marks: [
              {
                id: 'water',
                materialId,
                opacity: 1,
                shape: {
                  kind: 'stroke',
                  radius: 2,
                  points: [
                    { x: 0, z: 10 },
                    { x: 20, z: 10 },
                  ],
                },
              },
            ],
          },
        },
      );
    const sector = river('meltwater');
    const field = rasterizeGround({ sector, neighbors: [] });
    const sodden = (['honeycomb-wax', 'meltwater', 'wet-bank'] as const).map((id) => GROUND_MATERIAL_IDS.indexOf(id));
    const scatter = scatterSector({ sector, neighbors: [], field, registry });
    const wettest = (items: readonly { x: number; z: number }[]): number =>
      Math.max(
        ...items.map((item) => {
          const weights = sampleGroundField(field, item.x, item.z);
          return sodden.reduce((sum, index) => sum + weights[index]!, 0);
        }),
      );
    expect(scatter.flowers.length).toBeGreaterThan(50);
    expect(wettest([...scatter.pebbles, ...scatter.flowers])).toBeLessThanOrEqual(0.12);
    expect(wettest(tufts(scatter))).toBeLessThanOrEqual(0.401);
    expect(wettest(tufts(scatter))).toBeGreaterThan(0.35);
  });

  /** A pocket is a dab of bank painted in part over a meadow. The blades' own height would draw a hard ring where turf ended at once. */
  it('thins the turf raggedly into a pocket of bank, a few low tufts standing inside, and grows none on a bank proper or on thin wax', () => {
    const centers = [4, 11, 18, 25].flatMap((x) => [4, 11, 18, 25].map((z) => ({ x, z })));
    /** A meadow with dabs of the material, and how many tufts stand on a square meter where it holds between two shares of the ground. */
    const dabbed = (materialId: GroundMaterialId, opacity: number) => {
      const marks = centers.map((point, at) => ({ id: `dab-${at}`, materialId, opacity, shape: { kind: 'stroke' as const, radius: 1.8, points: [point] } }));
      const sector = outdoorSector('Dabbed', { x: 0, z: 0 }, { size: { width: 29, depth: 29 }, ground: { backgroundMaterialId: 'grass-meadow', marks } });
      const field = rasterizeGround({ sector, neighbors: [] });
      const { turf } = scatterSector({ sector, neighbors: [], field, registry });
      const shareAt = (x: number, z: number): number => sampleGroundField(field, x, z)[GROUND_MATERIAL_IDS.indexOf(materialId)]!;
      const grown = turf.flatMap(({ matrices, roots, floors }) =>
        Array.from(floors, (_, tuft) => ({ share: shareAt(roots[tuft * 2]!, roots[tuft * 2 + 1]!), height: matrices[tuft * 16 + 5]! })),
      );
      const ground = Array.from({ length: 145 * 145 }, (_, at) => shareAt(0.1 + (at % 145) * 0.2, 0.1 + Math.floor(at / 145) * 0.2));
      const density = (from: number, to: number): number => {
        const within = (share: number): boolean => share >= from && share <= to;
        return grown.filter((tuft) => within(tuft.share)).length / (ground.filter(within).length * 0.04);
      };
      return { grown, density };
    };

    const pockets = dabbed('wet-bank', 0.69);
    const meadowDensity = pockets.density(0, 0);
    const shares = [
      [0.1, 0.25],
      [0.25, 0.4],
      [0.4, 0.55],
      [0.55, 0.66],
      [0.67, 0.7],
    ].map(([from, to]) => pockets.density(from!, to!) / meadowDensity);
    // Each step toward the middle holds less, and none loses half the meadow's turf at once.
    [1, ...shares].forEach((share, at, all) => {
      if (at === 0) return;
      expect(share).toBeLessThan(all[at - 1]! + 0.05);
      expect(all[at - 1]! - share).toBeLessThan(0.45);
    });
    expect(shares.at(-1)).toBeGreaterThan(0.05);
    expect(shares.at(-1)).toBeLessThan(0.4);
    const mean = (wet: boolean): number => {
      const those = pockets.grown.filter((tuft) => (wet ? tuft.share > 0.67 : tuft.share === 0));
      return those.reduce((sum, tuft) => sum + tuft.height, 0) / those.length;
    };
    expect(mean(true)).toBeLessThan(0.8 * mean(false));

    expect(dabbed('wet-bank', 1).density(0.901, 1)).toBe(0);
    expect(dabbed('honeycomb-wax', 0.52).density(0.401, 1)).toBe(0);
  });

  it('grows dry turf half as high as the meadow and thinner, with no flowers', () => {
    const [green, dry] = [grow(flat('grass-meadow'), []), grow(flat('dry-grass'), [])];
    const tallest = (scatter: Scatter): number => Math.max(...scatter.turf.flatMap(({ matrices }) => [...matrices].filter((_, at) => at % 16 === 5)));
    expect(tallest(dry) / tallest(green)).toBeCloseTo(0.5, 2);
    expect(tufts(dry).length / tufts(green).length).toBeCloseTo(0.73 / 0.97, 2);
    expect(dry.flowers).toEqual([]);
    expect(green.flowers.length).toBeGreaterThan(0);
  });

  it('stands wheat in tiles of its own, as high as its stalks reach, beside the turf round it', () => {
    const field = { id: 'field', materialId: 'wheat', opacity: 1, shape: { kind: 'stroke' as const, radius: 5, points: [{ x: 10, z: 10 }] } };
    const { turf } = grow(
      outdoorSector('Field', { x: 0, z: 0 }, { size: { width: 20, depth: 20 }, ground: { backgroundMaterialId: 'stubble', marks: [field] } }),
      [],
    );
    const heights = { turf: TURF_REACH.height, wheat: WHEAT_REACH.height };
    expect(new Set(turf.map(({ kind }) => kind))).toEqual(new Set(['turf', 'wheat']));
    for (const { kind, floors, max } of turf) {
      expect(max[1]).toBe(heights[kind]);
      expect(new Set(Array.from(floors, (floor) => TURF_FLOORS[floor]))).toEqual(new Set([kind === 'wheat' ? 'wheat' : 'stubble']));
    }
  });

  it('stands each tuft on a floor painted under it, two turfs mingling as their shares go', () => {
    const [sector, neighbors] = [meadow(), [wood()]];
    const field = rasterizeGround({ sector, neighbors });
    const near = tufts(scatterSector({ sector, neighbors, field, registry })).filter((tuft) => tuft.x > 14);
    const shareOf = (tuft: { x: number; z: number }, id: GroundMaterialId): number =>
      sampleGroundField(field, tuft.x, tuft.z)[GROUND_MATERIAL_IDS.indexOf(id)]!;
    for (const tuft of near) expect(shareOf(tuft, tuft.floor)).toBeGreaterThan(0);
    // Where the forest's share is about a third, so are its tufts, thinned a little as the forest's are.
    const mixed = near.filter((tuft) => Math.abs(shareOf(tuft, 'forest-floor') - 0.35) < 0.1);
    expect(mixed.length).toBeGreaterThan(200);
    const forest = mixed.filter((tuft) => tuft.floor === 'forest-floor').length / mixed.length;
    expect(forest).toBeGreaterThan(0.25);
    expect(forest).toBeLessThan(0.45);
  });

  /** A grid of whole cells would leave up to a cell bare along the far edges, a line between two lands. */
  it("grows as densely along a sector's far edges as in its middle", () => {
    const grown = tufts(grow(flat('grass-meadow', 20.14), []));
    const strip = (from: number, axis: 'x' | 'z'): number => grown.filter((tuft) => tuft[axis] >= from && tuft[axis] < from + 0.14).length;
    for (const axis of ['x', 'z'] as const) expect(strip(20, axis)).toBeGreaterThan(0.7 * strip(10, axis));
  });

  it('packs the turf in tiles of 8 m, each with its box and an index of all its tufts, any leading half of which is spread over all of it', () => {
    const { turf } = grow(flat('grass-meadow'), []);
    expect(turf).toHaveLength(9);
    for (const { matrices, roots, floors, index, min, max } of turf) {
      const count = floors.length;
      const xs = Array.from({ length: count }, (_, tuft) => roots[tuft * 2]!);
      const zs = Array.from({ length: count }, (_, tuft) => roots[tuft * 2 + 1]!);
      expect(Math.max(...xs) - Math.min(...xs)).toBeLessThanOrEqual(8);
      expect(Array.from({ length: count }, (_, tuft) => [matrices[tuft * 16 + 12], matrices[tuft * 16 + 14]])).toEqual(xs.map((x, tuft) => [x, zs[tuft]]));
      expect([min[0], max[0]]).toEqual([expect.closeTo(Math.min(...xs) - TURF_REACH.across, 5), expect.closeTo(Math.max(...xs) + TURF_REACH.across, 5)]);
      expect([min[2], max[2]]).toEqual([expect.closeTo(Math.min(...zs) - TURF_REACH.across, 5), expect.closeTo(Math.max(...zs) + TURF_REACH.across, 5)]);
      const filed = Array.from({ length: index.columns * index.rows }, (_, cell) => Array.from(index.order.slice(index.starts[cell], index.starts[cell + 1])));
      expect(filed.flat().toSorted((a, b) => a - b)).toEqual(xs.map((_, tuft) => tuft));
      filed.forEach((held, cell) => {
        for (const tuft of held)
          expect([Math.floor(xs[tuft]!) - index.x, Math.floor(zs[tuft]!) - index.z]).toEqual([cell % index.columns, Math.floor(cell / index.columns)]);
      });
      for (const values of [xs, zs]) {
        const middle = (Math.min(...values) + Math.max(...values)) / 2;
        const below = (part: readonly number[]): number => part.filter((value) => value < middle).length / part.length;
        expect(Math.abs(below(values.slice(0, count / 2)) - below(values))).toBeLessThan(0.08);
      }
    }
  });

  it("walks at most 400 cells a side, however large the editor's sector", () => {
    const long = outdoorSector('Long', { x: 0, z: 0 }, { size: { width: 512, depth: 16 }, ground: { backgroundMaterialId: 'grass-meadow', marks: [] } });
    const grown = tufts(grow(long, []));
    expect(grown.length).toBeLessThanOrEqual(400 * 104);
    expect(grown.length).toBeGreaterThan(0.8 * 400 * 104);
  });

  it('changes only near the border when a neighbor leaves', () => {
    const key = (scatter: Scatter): Set<string> => new Set([...tufts(scatter), ...scatter.pebbles, ...scatter.flowers].map((item) => `${item.x},${item.z}`));
    const withWood = key(grow(meadow(), [wood()]));
    const alone = key(grow(meadow(), []));
    const differing = [...withWood].filter((item) => !alone.has(item)).concat([...alone].filter((item) => !withWood.has(item)));
    expect(differing.length).toBeGreaterThan(0);
    for (const item of differing) expect(Number(item.split(',')[0])).toBeGreaterThan(20 - SECTOR_BORDER_SUPPORT_METERS);
  });

  /** Drawn thinned, a tile shows its leading tufts, so another order would swap the grass beside the player as they walk. */
  it('keeps the order of the tufts in every tile away from the border when a neighbor leaves', () => {
    const roots = (scatter: Scatter): number[][] =>
      scatter.turf.filter(({ max }) => max[0] < 20 - SECTOR_BORDER_SUPPORT_METERS).map((tile) => Array.from(tile.roots));
    const alone = roots(grow(meadow(), []));
    expect(alone.length).toBeGreaterThan(1);
    expect(roots(grow(meadow(), [wood()]))).toEqual(alone);
  });

  it('keeps the flowers and pebbles off the paving, the footprints that block, and the door triggers, here and next door', () => {
    const sector = meadow();
    const neighbors = [wood(), north(), west()];
    const field = rasterizeGround({ sector, neighbors });
    const scatter = scatterSector({ sector, neighbors, field, registry });
    const paved = (['dirt-path', 'cobble-town'] as const).map((id) => GROUND_MATERIAL_IDS.indexOf(id));
    const blocking = [sector, ...neighbors].flatMap((each) =>
      each.placements.map((placement) => ({
        transform: { x: each.origin!.x + placement.x, z: each.origin!.z + placement.z, yaw: placement.yaw },
        rule: objectModel(registry, placement.modelId)!,
      })),
    );
    const doors = sector.doors.map((door) => resolveDoor(sector, door, registry)!);
    for (const item of [...scatter.pebbles, ...scatter.flowers]) {
      const weights = sampleGroundField(field, item.x, item.z);
      for (const index of paved) expect(weights[index]).toBeLessThanOrEqual(0.5);
      for (const { transform, rule } of blocking) {
        const { width, depth } = rule.footprint;
        expect(rectContains({ x: -width / 2, z: -depth / 2, width, depth }, worldToModel(transform, item))).toBe(false);
      }
      for (const door of doors) {
        expect(rectContains(door.trigger, worldToModel(door.transform, item), SOMNIO_CONSTANTS.playerRadius)).toBe(false);
        expect(Math.hypot(item.x - door.arrival.x, item.z - door.arrival.z)).toBeGreaterThanOrEqual(0.5);
      }
    }
  });

  it("grows turf up to a tree's trunk under its crown, on to where a path holds most of the ground, and off every door here and next door", () => {
    const sector = meadow();
    const neighbors = [wood(), north(), west()];
    const field = rasterizeGround({ sector, neighbors });
    const grown = tufts(scatterSector({ sector, neighbors, field, registry }));
    const oak = sector.placements.find((each) => each.id === 'oak')!;
    expect(Math.min(...grown.map((tuft) => Math.hypot(tuft.x - oak.x, tuft.z - oak.z)))).toBeLessThan(0.1);
    const trodden = grown.map((tuft) => {
      const weights = sampleGroundField(field, tuft.x, tuft.z);
      return Math.max(weights[GROUND_MATERIAL_IDS.indexOf('dirt-path')]!, weights[GROUND_MATERIAL_IDS.indexOf('cobble-town')]!);
    });
    expect(Math.max(...trodden)).toBeLessThanOrEqual(0.621);
    expect(Math.max(...trodden)).toBeGreaterThan(0.55);
    for (const door of sector.doors.map((each) => resolveDoor(sector, each, registry)!)) {
      for (const tuft of grown) {
        expect(rectContains(door.trigger, worldToModel(door.transform, tuft), SOMNIO_CONSTANTS.playerRadius - 1e-5)).toBe(false);
        expect(Math.hypot(tuft.x - door.arrival.x, tuft.z - door.arrival.z)).toBeGreaterThan(0.5 - 1e-5);
      }
    }
  });
});
