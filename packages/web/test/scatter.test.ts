import { describe, expect, it } from 'vitest';
import { SECTOR_BORDER_SUPPORT_METERS, SOMNIO_CONSTANTS, bundledModelRegistry, objectModel, rectContains, resolveDoor, worldToModel } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';
import { rasterizeGround, sampleGroundField } from '@/scene/groundField';
import { GROUND_MATERIAL_IDS } from '@/scene/groundMaterials';
import type { GroundMaterialId } from '@/scene/groundMaterials';
import { scatterSector } from '@/scene/scatter';
import type { Scatter } from '@/scene/scatter';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';

/** What grows on the ground: placed by seed, so the same inputs grow the same, and kept off what blocks, the doors, and the paving. */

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

describe('scatter', () => {
  it('grows the same from the same sector and neighbors', () => {
    const first = grow(meadow(), [wood()]);
    expect(first.tufts.length).toBeGreaterThan(100);
    expect(first.flowers.length).toBeGreaterThan(0);
    expect(first.pebbles.length).toBeGreaterThan(0);
    expect(grow(meadow(), [wood()])).toEqual(first);
  });

  it('grows no tufts on leaf litter, where forest floor grows them, and the same pebbles', () => {
    const forest = grow(wood(), []);
    const litter = grow(wood('leaf-litter'), []);
    expect(forest.tufts.length).toBeGreaterThan(0);
    expect(litter.tufts).toEqual([]);
    expect(litter.pebbles.length).toBeGreaterThan(0);
    expect(litter.pebbles).toEqual(forest.pebbles);
  });

  it("grows the petals' meadow as the meadow and the jungle's floor as the forest's", () => {
    const meadowFlat = (backgroundMaterialId: GroundMaterialId): SectorView =>
      outdoorSector('Flat', { x: 0, z: 0 }, { size: { width: 20, depth: 20 }, ground: { backgroundMaterialId, marks: [] } });
    expect(grow(meadowFlat('petal-meadow'), [])).toEqual(grow(meadowFlat('grass-meadow'), []));
    expect(grow(wood('jungle-floor'), [])).toEqual(grow(wood(), []));
  });

  it('grows nothing on wax, water, or a wet bank, nor where they reach past an eighth of the ground', () => {
    for (const background of ['honeycomb-wax', 'meltwater', 'wet-bank'] as const) {
      expect(grow(wood(background), [])).toEqual({ tufts: [], pebbles: [], flowers: [] });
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
    const items = [...scatter.tufts, ...scatter.pebbles, ...scatter.flowers];
    expect(items.length).toBeGreaterThan(100);
    for (const item of items) {
      const weights = sampleGroundField(field, item.x, item.z);
      expect(sodden.reduce((sum, index) => sum + weights[index]!, 0)).toBeLessThanOrEqual(0.12);
    }
    // A road where the water was lets grass grow on its feathered edge, nearer the line than the water's fringe allows.
    const nearest = (grown: Scatter): number => Math.min(...grown.tufts.map((tuft) => Math.abs(tuft.z - 10)));
    expect(nearest(scatter)).toBeGreaterThan(nearest(grow(river('dirt-path'), [])));
  });

  it('changes only near the border when a neighbor leaves', () => {
    const key = (scatter: Scatter): Set<string> => new Set([...scatter.tufts, ...scatter.pebbles, ...scatter.flowers].map((item) => `${item.x},${item.z}`));
    const withWood = key(grow(meadow(), [wood()]));
    const alone = key(grow(meadow(), []));
    const differing = [...withWood].filter((item) => !alone.has(item)).concat([...alone].filter((item) => !withWood.has(item)));
    expect(differing.length).toBeGreaterThan(0);
    for (const item of differing) expect(Number(item.split(',')[0])).toBeGreaterThan(20 - SECTOR_BORDER_SUPPORT_METERS);
  });

  it('keeps off the paving, the footprints that block, and the door triggers, here and next door', () => {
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
    for (const item of [...scatter.tufts, ...scatter.pebbles, ...scatter.flowers]) {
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
});
