import { describe, expect, it } from 'vitest';
import { buildSpaceCollision, groundHeightAt, groundSlopeAt, isClear, resolveMove } from '../src/collision.ts';
import type { SpaceCollision } from '../src/collision.ts';
import registryJSON from '../data/ModelRegistry.json' with { type: 'json' };
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { closestOnSegment, distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry, isObstacle, moundHeightAt, parseModelRegistry, placementElevation } from '../src/modelRegistry.ts';
import type { Mound } from '../src/modelRegistry.ts';
import { sectorPointInSpace } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerRadius;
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
        objectModels: [{ id: 'dune', model: { stem: 'Dune', expectedClips: [] }, footprint: { width: 2, depth: 2 }, colliders: [], ...fields }],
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

/**
 * Every model a body walks through that does not lean from it: what lies flat or has no give, such as stone,
 * bone, wood, cloth, ice, wax, and light, and what a body does not reach. A model new to the registry that is
 * walked through is either listed here or says how far it `yields`.
 */
const STANDS_AS_IT_IS = `
  adrift-things bone bones bottles brood-niche-a brood-niche-b candle cave-passage cave-threshold clay-room-threshold
  comb-bed-a comb-bed-b comb-bed-c comb-floor-a comb-floor-b comb-threshold-a comb-threshold-b crew-boots cut-names door-mat dust-beam
  flail-rack floor-boards foam-line-a foam-line-b foam-line-c gnawed-bones-a gnawed-bones-b hatch-light hay-swath hold-bow-light
  hold-threshold hold-wall-light hut-threshold ice-shelf-a ice-shelf-b ice-shelf-c lantern lost-bale lost-bale-taken lost-light
  lumina-lamp lumina-rug mat-double mug oasis-rug oilskin-pegs open-book oval-rug palm-mat pattern-banner pebble petal-drift-a
  petal-drift-b petal-drift-c pool-steps poppy-bedroll poppy-rest-a poppy-rest-b queens-gate river-ferry road-paving-a
  road-paving-b rug rug-hearth ruin-ivy-a ruin-ivy-b ruin-ivy-c ruin-street-a ruin-street-b ruin-street-c saddle-rail salt-boots
  salt-grave salt-grave-clean sand-glass sand-glass-taken shield-banner sleeping-hollow spilt-sun-b spilt-sun-c star-cloth
  stone-room-threshold sword-shield-display taken-oars tall-poppy-cut thaw-bank-a thaw-bank-b thaw-bank-c thaw-bank-d
  thaw-slush-a thaw-slush-b thaw-slush-c threshed-wheat tide-stake tide-stake-set tide-wrack-a tide-wrack-b timber-room-threshold
  torn-sail wall-shelf wall-torch waterhole-bed waterhole-rim-b wax-eave-a wax-eave-b way-arm-a way-arm-b way-arm-c
`
  .trim()
  .split(/\s+/);

describe('a model a body walks through', () => {
  const walkedThrough = registry.objectModels.filter((rule) => !isObstacle(rule));

  it('either says how far it leans from the body or is known to stand as it is', () => {
    const still = walkedThrough.filter(({ yields }) => yields === undefined).map(({ id }) => id);
    expect(still.toSorted()).toEqual(STANDS_AS_IT_IS.toSorted());
  });

  it('leans at most as far as turf, and only where no collider keeps a body out', () => {
    const read = (fields: Record<string, unknown>) =>
      parseModelRegistry({
        ...registryJSON,
        movements: [],
        objectModels: [{ id: 'fern', model: { stem: 'Fern', expectedClips: [] }, footprint: { width: 1, depth: 1 }, ...fields }],
      });
    expect(() => read({ colliders: [], yields: 1.2 })).toThrow(/at most 1/);
    expect(() => read({ colliders: [], yields: 0 })).toThrow(/yields/);
    expect(() => read({ yields: 0.5 })).toThrow(/keep a body out/);
  });
});
