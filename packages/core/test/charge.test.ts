import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import registryJSON from '../data/ModelRegistry.json' with { type: 'json' };
import type { Placement } from '@somnio/protocol';
import { chargeRun, fallenRock, laidArea, rockStands, runReaches } from '../src/charge.ts';
import { MOVE_SUBSTEP, buildSpaceCollision, modelsTouched } from '../src/collision.ts';
import { distance, modelToWorld } from '../src/geometry.ts';
import { pointAhead } from '../src/heading.ts';
import { objectModel, parseModelRegistry } from '../src/modelRegistry.ts';
import { BOSS_MOVES, MONSTER_KIND_IDS, TELEGRAPHS, rotationMoves } from '../src/monsterKinds.ts';
import { interiorSector } from './support/worldFixture.ts';

const REGISTRY = parseModelRegistry(registryJSON);
const { rocks } = BOSS_MOVES.sunmane.charge;
const { frontMeters } = TELEGRAPHS.charge.runs;
const RADIUS = 0.5;
/** How far a pillar's outline reaches out from its middle. */
const FACE = 0.6;
const SIDE = 20;
const FROM = { x: 5, z: 10 };

const rock = (x: number, z: number, modelId: string = rocks.whole): Placement => ({ id: `rock-${x}-${z}`, modelId, x, z, yaw: 0, elevation: 0 });

/** The run east from `FROM` in a room of 20 m holding the placements. */
function eastward(placements: Placement[], area = { x: 0, z: 0, width: SIDE, depth: SIDE }) {
  const collision = buildSpaceCollision({ id: 'Room', sectors: [interiorSector('Room', { size: { width: SIDE, depth: SIDE }, placements })] }, REGISTRY);
  return { collision, run: chargeRun(collision, area, { ...FROM, heading: 90 }, RADIUS, TELEGRAPHS.charge.area.length, frontMeters, rocks) };
}

describe('chargeRun', () => {
  it('runs its whole line where nothing is in its way', () => {
    expect(eastward([]).run).toEqual({ meters: 9, reach: 10, rock: undefined });
  });

  it('ends with its front at the face of a standing rock, whole or cracked, and names it', () => {
    for (const modelId of [rocks.whole, rocks.cracked]) {
      const { run } = eastward([rock(12, 10, modelId)]);
      expect(run.rock?.placement).toBe('rock-12-10');
      // It stops a step short, or right at it.
      expect(run.reach).toBeCloseTo(12 - FACE - MOVE_SUBSTEP / 2 - FROM.x, 1);
      expect(run.meters).toBeCloseTo(run.reach - frontMeters, 9);
    }
  });

  it('runs past a rock its body clears, and over one brought down', () => {
    expect(eastward([rock(12, 10 + FACE + RADIUS + 0.1)]).run.rock).toBeUndefined();
    expect(eastward([rock(12, 10, rocks.down)]).run).toEqual({ meters: 9, reach: 10, rock: undefined });
  });

  it("stops at a wall and at its chamber's edge, crashing into neither", () => {
    const wall = eastward([], { x: 0, z: 0, width: 8, depth: SIDE }).run;
    expect(wall.rock).toBeUndefined();
    expect(wall.meters).toBeCloseTo(3 - (frontMeters - RADIUS), 1);
  });

  it('stands at once where the rock is already before it', () => {
    const { run } = eastward([rock(FROM.x + FACE + RADIUS + 0.05, 10)]);
    expect([run.meters, run.rock?.placement]).toEqual([0, `rock-${FROM.x + FACE + RADIUS + 0.05}-10`]);
  });
});

describe('runReaches', () => {
  const { metersPerSecond } = TELEGRAPHS.charge.runs;
  const cast = { ...FROM, heading: 90, kind: 'charge' as const };

  /** Which steps of a run, `stepSeconds` apart, come to a dreamer `at` meters down the line by the seconds. */
  function met(at: (seconds: number) => number, stepSeconds: number): number[] {
    const steps: number[] = [];
    let before = Number.NEGATIVE_INFINITY;
    for (let seconds = 0; seconds * metersPerSecond <= 9; seconds += stepSeconds) {
      const ran = seconds * metersPerSecond;
      if (runReaches(cast, ran, RADIUS, frontMeters, pointAhead(FROM, 90, at(seconds)), before)) steps.push(seconds);
      before = ran;
    }
    return steps;
  }

  it('comes to everyone on the line, however far one step carries the run', () => {
    for (const stepSeconds of [0.05, 0.4, 1]) {
      for (const along of [0.1, 1.7, 3, 6.9])
        expect(
          met(() => along, stepSeconds),
          `${along} m, every ${stepSeconds} s`,
        ).not.toEqual([]);
    }
  });

  it('spares one who steps in behind it', () => {
    expect(met((seconds) => (seconds < 0.5 ? 20 : seconds * metersPerSecond - RADIUS - 0.4), 0.05)).toEqual([]);
  });
});

describe("a boss's rocks", () => {
  /** Whoever stands beside one as it changes would else stand in it, and every move out of an outline is refused. */
  it('block no more cracked than whole, and nothing once down', () => {
    const charges = MONSTER_KIND_IDS.flatMap((kind) => rotationMoves(kind)?.charge ?? []);
    expect(charges).not.toEqual([]);
    for (const { rocks } of charges) {
      const colliders = (modelId: string) => objectModel(REGISTRY, modelId)!.colliders;
      const whole = colliders(rocks.whole);
      expect(colliders(rocks.cracked).filter((outline) => !whole.some((each) => isDeepStrictEqual(each, outline)))).toEqual([]);
      expect(colliders(rocks.down)).toEqual([]);
    }
  });
});

describe('fallenRock', () => {
  it('lies along the heading from a stump where the rock stood, in no one’s way', () => {
    const stood = rock(12, 10);
    const lies = fallenRock(rocks, stood, 30);
    expect([lies.id, lies.modelId, rockStands(rocks, lies.modelId)]).toEqual([stood.id, rocks.down, false]);
    expect(distance(modelToWorld(lies, rocks.stump), stood)).toBeCloseTo(0, 9);
    // The shaft lies along the model's x, about 1.2 m from its stump.
    expect(distance(modelToWorld(lies, { x: rocks.stump.x + 1.2, z: rocks.stump.z }), pointAhead(stood, 30, 1.2))).toBeCloseTo(0, 9);
    const { collision } = eastward([lies]);
    expect(modelsTouched(collision, stood, 0.3)).toEqual([]);
  });

  it('names models the registry holds', () => {
    for (const id of [rocks.whole, rocks.cracked, rocks.down])
      expect(
        REGISTRY.objectModels.some((model) => model.id === id),
        id,
      ).toBe(true);
  });
});

describe('laidArea', () => {
  it("cuts a line to its reach and leaves every other area its kind's", () => {
    expect(laidArea('charge', 4)).toEqual({ ...TELEGRAPHS.charge.area, length: 4 });
    expect(laidArea('charge', undefined)).toEqual(TELEGRAPHS.charge.area);
    expect(laidArea('roar', undefined)).toEqual(TELEGRAPHS.roar.area);
  });
});
