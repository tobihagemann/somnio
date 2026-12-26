import { describe, expect, it } from 'vitest';
import { bundledModelRegistry, modelToWorld, objectModel, rectContains, sectorOrigin, sectorRect, seededSequence } from '@somnio/core';
import type { Point } from '@somnio/core';
import { TOWARD_CAMERA } from '@/scene/cameraVectors';
import { OUTDOOR_FLAME, PROP_LIGHT_POOL_SIZE, nearestFlames } from '@/scene/propLights';
import { committedSectors } from '@/splash/sectors';

/** `count` flames round (0, 0), `radius` meters off. */
const ring = (count: number, radius: number): Point[] =>
  Array.from({ length: count }, (_, index) => {
    const angle = (2 * Math.PI * index) / count;
    return { x: radius * Math.cos(angle), z: radius * Math.sin(angle) };
  });

describe('the flames the pool lights outdoors', () => {
  const STEP_METERS = 0.05;
  const roll = seededSequence(9);
  /** Flames as a land could hold them: a ring of 9 to 12, up to 20 strewn about, or up to 20 along streets 7 m apart. */
  const layouts: (() => Point[])[] = [
    () => ring(9 + Math.floor(4 * roll()), 8).map(({ x, z }) => ({ x: x + 30, z: z + 30 })),
    () => Array.from({ length: 1 + Math.floor(20 * roll()) }, () => ({ x: 60 * roll(), z: 60 * roll() })),
    () => Array.from({ length: 1 + Math.floor(20 * roll()) }, (_, index) => ({ x: 7 * (index % 5) + roll(), z: 7 * Math.floor(index / 5) + roll() })),
  ];

  it('are eight at most, change by no more than a walk makes them, and burn whole within 29 m where no more than eight are in reach', () => {
    let [mostLit, largestChange, leastWithin, crowded] = [0, 0, 1, 0];
    for (let walk = 0; walk < 600; walk += 1) {
      const flames = layouts[walk % layouts.length]!();
      const heading = 2 * Math.PI * roll();
      const at = { x: 60 * roll(), z: 60 * roll() };
      let before = nearestFlames(flames, at);
      for (let step = 0; step < 120; step += 1) {
        at.x += STEP_METERS * Math.cos(heading);
        at.z += STEP_METERS * Math.sin(heading);
        const shares = nearestFlames(flames, at);
        const distances = flames.map((flame) => Math.hypot(flame.x - at.x, flame.z - at.z));
        mostLit = Math.max(mostLit, shares.filter((share) => share > 0).length);
        for (const [index, share] of shares.entries()) largestChange = Math.max(largestChange, Math.abs(share - before[index]!));
        if (distances.filter((distance) => distance < 32).length > PROP_LIGHT_POOL_SIZE) crowded += 1;
        else for (const [index, distance] of distances.entries()) if (distance <= 29) leastWithin = Math.min(leastWithin, shares[index]!);
        before = shares;
      }
    }
    expect(mostLit).toBe(PROP_LIGHT_POOL_SIZE);
    // The flame and the edge of the pool's reach can each come a step closer, over the 3 m a light comes up.
    expect(largestChange).toBeLessThanOrEqual((2 * STEP_METERS) / 3 + 1e-9);
    expect(leastWithin).toBe(1);
    // Enough of the 72,000 steps had more flames in reach than the pool lights.
    expect(crowded).toBeGreaterThan(20_000);
  });

  it('come up from 32 m off to 29 m where no ninth stands nearer', () => {
    const flames = [0, 29, 30.5, 32, 40].map((x) => ({ x, z: 0 }));
    expect(nearestFlames(flames, { x: 0, z: 0 })).toEqual([1, 1, 0.5, 0, 0]);
  });

  it('come up over the 3 m short of the ninth nearest', () => {
    const shares = nearestFlames([...ring(4, 3), ...ring(4, 6.5), { x: 8, z: 0 }, { x: 0, z: 12 }], { x: 0, z: 0 });
    for (const [index, share] of [1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 0, 0].entries()) expect(shares[index]).toBeCloseTo(share, 9);
  });

  it('are none of nine that stand equally far off', () => {
    const nine = [-1, 1].flatMap((x) =>
      [-1, 1].flatMap((z) => [
        { x: 3 * x, z: 4 * z },
        { x: 4 * x, z: 3 * z },
      ]),
    );
    expect(nearestFlames(nine, { x: 0, z: 0 })).toEqual(Array(8).fill(1));
    expect(nearestFlames([...nine, { x: 5, z: 0 }], { x: 0, z: 0 })).toEqual(Array(9).fill(0));
  });
});

describe('the committed lands', () => {
  const registry = bundledModelRegistry();
  const lands = committedSectors().filter((sector) => sector.kind === 'outdoor');
  const flames = lands.flatMap((land) => {
    const origin = sectorOrigin(land);
    return land.placements.flatMap((placement) => {
      const light = objectModel(registry, placement.modelId)?.light;
      if (light === undefined || light.kind === 'skylight' || light.kind === 'daylight') return [];
      // Where its halo is drawn, which its light shines from: over the lamp's own flame, a little toward the camera.
      const at = modelToWorld({ x: origin.x + placement.x, z: origin.z + placement.z, yaw: placement.yaw }, light);
      return [{ x: at.x + OUTDOOR_FLAME.lift * TOWARD_CAMERA.x, z: at.z + OUTDOOR_FLAME.lift * TOWARD_CAMERA.z }];
    });
  });

  /** Where nine stand about as near as one another, the pool dims them all. */
  it('hold the ninth nearest flame at least 3 m further off than the nearest wherever a player stands within 8 m of one', () => {
    expect(flames.length).toBeGreaterThan(0);
    const close: string[] = [];
    for (const flame of flames) {
      for (let x = flame.x - 8; x <= flame.x + 8; x += 0.5) {
        for (let z = flame.z - 8; z <= flame.z + 8; z += 0.5) {
          if (Math.hypot(x - flame.x, z - flame.z) > 8 || !lands.some((land) => rectContains(sectorRect(land), { x, z }))) continue;
          const distances = flames.map((each) => Math.hypot(each.x - x, each.z - z)).sort((a, b) => a - b);
          const further = (distances[PROP_LIGHT_POOL_SIZE] ?? Infinity) - distances[0]!;
          if (!(further >= 3)) close.push(`${further} m at ${x}, ${z}`);
        }
      }
    }
    expect(close).toEqual([]);
  });
});
