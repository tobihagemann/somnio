import { describe, expect, it } from 'vitest';
import { buildSpaceCollision } from '@somnio/core';
import type { Sector, SpaceCollision } from '@somnio/core';
import { facingWithRoom } from '@/client/poseRoom';
import type { PoseFootprint } from '@/scene/animation';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';

/** A body lying from its root to its head 0.7 m behind it, 0.2 m round an axis 0.5 m long: the head reaches past the wall from 0.3 m off it. */
const LYING: PoseFootprint = { behind: 0.5, ahead: 0, aside: 0, radius: 0.2 };

/** A 20 m meadow with nothing round it, its edges walls at x and z of 0 and 20. */
function meadow(overrides: Partial<Sector> = {}): SpaceCollision {
  return buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Meadow', { x: 0, z: 0 }, overrides)] }, TEST_REGISTRY);
}

describe('the facing a pose has room at', () => {
  it('keeps the facing where the body fits it', () => {
    expect(facingWithRoom(meadow(), { x: 10, z: 10 }, 270, LYING)).toBe(270);
    // Facing north along the east wall, the head lies south along it, clear of it.
    expect(facingWithRoom(meadow(), { x: 19.7, z: 10 }, 180, LYING)).toBe(180);
  });

  it('turns a body whose head would lie through the wall behind it to the nearest facing that keeps it clear, the higher first', () => {
    // Facing west 0.3 m off the east wall, the head reaches 0.4 m past it. Every turn short of a
    // quarter leaves the head over 0.1 m east of the root, which with the 0.2 m round it touches the
    // wall; a quarter turn either way lays it along the wall, south first.
    expect(facingWithRoom(meadow(), { x: 19.7, z: 10 }, 270, LYING)).toBe(0);
  });

  it('turns a body in a corner until its head points away from both walls', () => {
    // Facing north in the south-east corner, the head lies through the south wall. A quarter turn
    // west would lay it through the east one, so it takes the quarter turn east.
    expect(facingWithRoom(meadow(), { x: 19.7, z: 19.7 }, 180, LYING)).toBe(90);
  });

  it('finds no facing where the body fits no way', () => {
    // A pocket 0.62 m square between four blockers holds a dreamer standing but no body 0.7 m long.
    const pocket = meadow({
      blockers: [
        { id: 'west', x: 8, z: 8, width: 1.69, depth: 4, yaw: 0 },
        { id: 'east', x: 10.31, z: 8, width: 1.69, depth: 4, yaw: 0 },
        { id: 'north', x: 9.69, z: 8, width: 0.62, depth: 1.69, yaw: 0 },
        { id: 'south', x: 9.69, z: 10.31, width: 0.62, depth: 1.69, yaw: 0 },
      ],
    });
    expect(facingWithRoom(pocket, { x: 10, z: 10 }, 270, LYING)).toBeUndefined();
  });
});
