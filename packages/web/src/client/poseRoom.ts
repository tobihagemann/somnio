import { heading, headingRadians, isStripClear } from '@somnio/core';
import type { Heading, Point, SpaceCollision } from '@somnio/core';
import type { PoseFootprint } from '@/scene/animation';

/** How far apart, in degrees, the facings are that a pose is tried at. */
const TURN_STEP_DEGREES = 15;

/**
 * The facing nearest `facing` at which a body posed at `at` lies clear of the space's static world,
 * tried at `facing` first and then `TURN_STEP_DEGREES` further either way in turn, the higher heading
 * first, up to the facing opposite; `undefined` when none is.
 */
export function facingWithRoom(collision: SpaceCollision, at: Point, facing: Heading, footprint: PoseFootprint): Heading | undefined {
  for (let turn = 0; turn <= 180; turn += TURN_STEP_DEGREES) {
    const tried = turn === 0 || turn === 180 ? [facing + turn] : [facing + turn, facing - turn];
    const fitting = tried.find((candidate) => fits(collision, at, heading(candidate), footprint));
    if (fitting !== undefined) return heading(fitting);
  }
  return undefined;
}

/** Whether the footprint, taken at the facing, touches no edge, blocker, collider, or ledge (`isStripClear`). */
function fits(collision: SpaceCollision, at: Point, facing: Heading, { behind, ahead, aside, radius }: PoseFootprint): boolean {
  const yaw = headingRadians(facing);
  // The model's front is +Z and its left +X, turned by the yaw as the scene turns the body.
  return isStripClear(collision, at, { x: Math.sin(yaw), z: Math.cos(yaw) }, -behind, ahead, radius, aside);
}
