import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, groundHeightAt, groundHeightUnder, groundSlopeAt, isClear, resolveMove } from '../src/collision.ts';
import type { SpaceCollision } from '../src/collision.ts';
import registryJSON from '../data/ModelRegistry.json' with { type: 'json' };
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { closestOnSegment, distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry, moundHeightAt, parseModelRegistry, placementElevation } from '../src/modelRegistry.ts';
import type { Mound } from '../src/modelRegistry.ts';
import { sectorPointInSpace } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerSlimRadius;
const registry = bundledModelRegistry();

/** One model of the committed registry alone on an outdoor field, its origin at (10, 10). */
function alone(modelId: string, yaw = 0, elevation = 0): SpaceCollision {
  const placements = [{ id: 'one', modelId, x: 10, z: 10, yaw, elevation }];
  return buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: [outdoorSector('Field', { x: 0, z: 0 }, { placements })] }, registry);
}

/** Walks straight across the model's middle from a way round it, and answers the heights stood at and whether anything turned the walk. */
function across(collision: SpaceCollision, degrees: number): { heights: number[]; blocked: boolean } {
  const [x, z] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  let at: Point = { x: 10 + x * 4, z: 10 + z * 4 };
  const heights: number[] = [];
  let blocked = false;
  for (let step = 0; step < 100; step += 1) {
    const move = resolveMove(collision, at, { x: at.x - x * 0.08, z: at.z - z * 0.08 }, RADIUS, [], []);
    blocked ||= move.blocked;
    at = move.position;
    heights.push(groundHeightAt(collision, at));
  }
  return { heights, blocked };
}

describe('the ground under a disc', () => {
  it.each(['old-snow-a', 'temple-steps-a', 'temple-steps-corner'])('is the highest of %s anywhere under it', (modelId) => {
    const collision = alone(modelId, 25);
    const radius = 0.15;
    const wrong: unknown[] = [];
    let raised = 0;
    for (let x = 8; x <= 12; x += 0.13) {
      for (let z = 8; z <= 12; z += 0.13) {
        let highest = 0;
        for (let out = 0; out <= radius; out += radius / 10) {
          for (let degrees = 0; degrees < 360; degrees += 10) {
            const angle = (degrees * Math.PI) / 180;
            highest = Math.max(highest, groundHeightAt(collision, { x: x + out * Math.sin(angle), z: z + out * Math.cos(angle) }));
          }
        }
        if (highest > 0) raised += 1;
        if (groundHeightUnder(collision, { x, z }, radius) < highest - 0.002) wrong.push([x, z, highest]);
      }
    }
    expect(wrong).toEqual([]);
    expect(raised).toBeGreaterThan(100);
  });

  it('takes in a step the disc reaches over, and none it only comes near', () => {
    const collision = alone('temple-steps-a');
    // The north end of its lowest tread, at z -0.85 in the model.
    const edge = 10 - 0.85;
    expect(groundHeightUnder(collision, { x: 10, z: edge - 0.17 }, 0.15)).toBe(0);
    expect(groundHeightUnder(collision, { x: 10, z: edge - 0.13 }, 0.15)).toBe(0.09);
  });
});

describe('a mound', () => {
  const mound: Mound = {
    x: -1,
    z: -1,
    cell: 1,
    rows: [
      [0, 0, 0],
      [0, 20, 0],
      [0, 0, 0],
    ],
  };

  it('is even between the corners of its grid and level past its rim', () => {
    expect(moundHeightAt(mound, { x: 0, z: 0 })).toBe(0.2);
    expect(moundHeightAt(mound, { x: 0.5, z: 0 })).toBeCloseTo(0.1, 9);
    expect(moundHeightAt(mound, { x: 0.5, z: -0.5 })).toBeCloseTo(0.05, 9);
    expect(moundHeightAt(mound, { x: 1, z: 0 })).toBe(0);
    expect(moundHeightAt(mound, { x: -3, z: 0 })).toBe(0);
  });

  it('is read from rows of whole centimeters, its rim on the floor and no corner a step over the next', () => {
    const read = (fields: Record<string, unknown>) =>
      parseModelRegistry({
        ...registryJSON,
        movements: [],
        objectModels: [{ id: 'dune', model: { stem: 'Dune', expectedClips: [] }, footprint: { width: 2, depth: 2 }, solidity: 'ground', ...fields }],
      }).objectModels[0]!.mound;
    const rows = (...given: number[][]) => ({ mound: { x: -1, z: -1, cell: 1, rows: given } });
    expect(() => read(rows([0, 0, 0], [0, 20, 0]))).toThrow(/at least 3 by 3/);
    expect(() => read(rows([0, 0, 0], [0, 20, 0], [0, 0]))).toThrow(/at least 3 by 3/);
    expect(() => read(rows([0, 0, 0], [0, 2.5, 0], [0, 0, 0]))).toThrow(/whole centimeters/);
    expect(() => read(rows([0, 0, 0], [1, 20, 0], [0, 0, 0]))).toThrow(/rim must lie on the floor/);
    expect(() => read(rows([0, 0, 0], [0, 31, 0], [0, 0, 0]))).toThrow(/rises more than 30 cm/);
    expect(() => read({ ...rows([0, 0, 0], [0, 20, 0], [0, 0, 0]), walkSurfaces: [{ x: 0, z: 0, width: 1, depth: 1, height: 0.2 }] })).toThrow(
      /beside walk surfaces/,
    );
  });
});

it('reads again a registry it has read', () => {
  const registry = bundledModelRegistry();
  expect(parseModelRegistry(registry)).toEqual(registry);
});

describe('the dunes', () => {
  it.each(['sand-dune-b', 'sand-dune-c'])('%s is walked over from every side, up and down a slope with no step in it', (modelId) => {
    for (const yaw of [0, 37]) {
      const collision = alone(modelId, yaw);
      let highest = 0;
      for (let degrees = 0; degrees < 360; degrees += 15) {
        const { heights, blocked } = across(collision, degrees);
        expect(blocked).toBe(false);
        expect(heights.at(-1)).toBe(0);
        highest = Math.max(highest, ...heights);
        // A step of 8 cm rises and falls no further than the steepest a mound may be.
        for (let index = 1; index < heights.length; index += 1) expect(Math.abs(heights[index]! - heights[index - 1]!)).toBeLessThan(0.17);
      }
      expect(highest).toBeGreaterThan(modelId === 'sand-dune-b' ? 0.35 : 0.8);
    }
  });

  it('keep the highest a wall, whose foot alone is walked up', () => {
    const collision = alone('sand-dune-a');
    expect(isClear(collision, { x: 10, z: 10 }, RADIUS)).toBe(false);
    // Over its middle, not round either end.
    for (const degrees of [80, 90, 100, 260, 270, 280]) expect(across(collision, degrees).blocked).toBe(true);
  });

  it('close a land where they are walls, and stand nowhere else as one', () => {
    const outdoor = loadSectorFixtures().filter(({ kind }) => kind === 'outdoor');
    const { edges } = buildSpaceCollision({ id: OUTDOOR_SPACE_ID, sectors: outdoor }, registry);
    const walls = outdoor.flatMap((sector) =>
      sector.placements.filter(({ modelId }) => modelId === 'sand-dune-a').map((each) => sectorPointInSpace(sector, each)),
    );
    expect(walls.length).toBeGreaterThan(0);
    for (const at of walls) expect(Math.min(...edges.map((edge) => distance(at, closestOnSegment(at, edge))))).toBeLessThan(5);
  });

  it('say the way they slope, and nothing off them', () => {
    const collision = alone('sand-dune-c');
    const [north, south] = [groundSlopeAt(collision, { x: 9.7, z: 9.6 }), groundSlopeAt(collision, { x: 9.7, z: 11 })];
    expect(north.z).toBeGreaterThan(0.2);
    expect(south.z).toBeLessThan(-0.2);
    expect(groundSlopeAt(collision, { x: 5, z: 5 })).toEqual({ x: 0, z: 0 });
  });

  it('stand on the ground whatever a record says', () => {
    const lifted = alone('sand-dune-b', 0, 0.5);
    expect(lifted.issues.map(({ message }) => message)).toEqual(['elevation 0.5 is ignored: model "sand-dune-b" is a mound']);
    const rule = registry.objectModels.find(({ id }) => id === 'sand-dune-b')!;
    expect(placementElevation({ id: 'one', modelId: rule.id, x: 0, z: 0, yaw: 0, elevation: 0.5 }, rule)).toBe(0);
  });
});

/** Every soft model that does not lean from a body: what lies too low to lean, is heaped or gone stiff, or is cut. One new to the registry is either listed here or says how far it `yields`. */
const SOFT_AND_STILL = `
  blown-ribbon-a blown-ribbon-a-taken blown-ribbon-b blown-ribbon-b-taken blown-ribbon-c blown-ribbon-c-taken
  frozen-shirt-a frozen-shirt-a-taken frozen-shirt-b frozen-shirt-b-taken garden-cushions hay-swath petal-heap petal-heap-scattered
  ruin-ivy-a ruin-ivy-b ruin-ivy-c rush-bundle rush-bundle-laid snowdrops-a snowdrops-b tall-poppy-cut torn-sail turf-quilt
`
  .trim()
  .split(/\s+/);

describe('a soft model', () => {
  it('either says how far it leans from the body or is known to stand as it is', () => {
    const still = registry.objectModels.filter(({ solidity, yields }) => solidity === 'soft' && yields === undefined).map(({ id }) => id);
    expect(still.toSorted()).toEqual(SOFT_AND_STILL.toSorted());
  });

  it('leans at most as far as turf, and no other model leans', () => {
    const read = (fields: Record<string, unknown>) =>
      parseModelRegistry({
        ...registryJSON,
        movements: [],
        objectModels: [{ id: 'fern', model: { stem: 'Fern', expectedClips: [] }, footprint: { width: 1, depth: 1 }, ...fields }],
      });
    expect(() => read({ solidity: 'soft', yields: 1.2 })).toThrow(/at most 1/);
    expect(() => read({ solidity: 'soft', yields: 0 })).toThrow(/yields/);
    expect(() => read({ solidity: 'flat', yields: 0.5 })).toThrow(/only a soft model leans/);
  });
});
