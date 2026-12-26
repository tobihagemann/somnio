import type { Placement, TelegraphKind } from '@somnio/protocol';
import { MOVE_SUBSTEP, isClear, modelsTouched } from './collision.ts';
import type { PlacedModel, SpaceCollision } from './collision.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { EDGE_TOLERANCE, modelToWorld, rectContains, worldToModel } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import { heading, pointAhead } from './heading.ts';
import type { Heading } from './heading.ts';
import { TELEGRAPHS } from './monsterKinds.ts';
import type { BossRocks, Telegraph, TelegraphArea, TelegraphCast } from './monsterKinds.ts';

/** The telegraph's area as it lies on the ground: its kind's, a line or a beach only as long as its `reach` says where it has one. */
export function laidArea(kind: TelegraphKind, reach: number | undefined): TelegraphArea {
  const { area } = telegraph(kind);
  if (reach === undefined) return area;
  switch (area.shape) {
    case 'line':
      return { ...area, length: reach };
    case 'lanes':
      return { ...area, depth: reach };
    case 'circle':
    case 'ring':
      return area;
  }
}

/** The telegraph of the kind, by the fields any may have. */
export function telegraph(kind: TelegraphKind): Telegraph {
  return TELEGRAPHS[kind];
}

/** A boss's run down its charge's line. */
export interface ChargeRun {
  /** How far its middle runs. */
  meters: number;
  /** How far its front comes from where its middle set out, which is how long the line on the ground is. */
  reach: number;
  /** The rock it ends at, still standing. */
  rock: PlacedModel | undefined;
}

/**
 * The run of a boss of `radius` down its charge's line, to where its front, `frontMeters` ahead of its middle,
 * has come `length` meters or is stopped. A circle as wide as its body goes ahead with its edge at the front.
 * The run ends where that circle would touch a rock, a wall, or a ledge, or its center would leave the chamber,
 * `area`. Bodies are no part of it: the boss runs through them.
 */
export function chargeRun(
  collision: SpaceCollision,
  area: Rect,
  { x, z, heading: ahead }: TelegraphCast,
  radius: number,
  length: number,
  frontMeters: number,
  rocks: BossRocks,
): ChargeRun {
  const most = length - frontMeters;
  let meters = 0;
  let rock: PlacedModel | undefined;
  // How far that circle's center goes ahead of the boss's middle.
  const lead = frontMeters - radius;
  for (let ran = MOVE_SUBSTEP; ; ran += MOVE_SUBSTEP) {
    const point = pointAhead({ x, z }, ahead, ran);
    if (!isClear(collision, point, radius) || !rectContains(area, point, EDGE_TOLERANCE)) {
      meters = Math.max(0, ran - MOVE_SUBSTEP - lead);
      rock = modelsTouched(collision, point, radius).find((model) => rockStands(rocks, model.modelId));
      break;
    }
    if (ran >= most + lead) {
      meters = most;
      break;
    }
  }
  return { meters, reach: meters + frontMeters, rock };
}

/**
 * Whether a boss of `radius` that has run `ran` meters down the line cast at `cast` is just coming to
 * a dreamer standing at `point`: its front, `frontMeters` ahead of its middle, has reached them, and
 * it is not past them yet, so stepping in behind it is safe. One its front came to only since it had
 * run `before` meters is reached though it is past them now. As it sets off, `before` is `-Infinity`.
 */
export function runReaches(cast: TelegraphCast, ran: number, radius: number, frontMeters: number, point: Point, before: number): boolean {
  const { z: along } = worldToModel({ x: cast.x, z: cast.z, yaw: cast.heading }, point);
  const { playerRadius } = SOMNIO_CONSTANTS;
  const reached = (meters: number): boolean => along <= meters + frontMeters + playerRadius;
  return reached(ran) && (!reached(before) || along >= ran - radius - playerRadius);
}

/** Whether the model is one of the boss's rocks standing, whole or cracked. */
export function rockStands(rocks: BossRocks, modelId: string): boolean {
  return modelId === rocks.whole || modelId === rocks.cracked;
}

/** The rock brought down along `toward`: its stump where it stood, and its shaft lying that way. */
export function fallenRock(rocks: BossRocks, rock: Placement, toward: Heading): Placement {
  const yaw = heading(toward - 90);
  const stump = modelToWorld({ x: 0, z: 0, yaw }, rocks.stump);
  return { ...rock, modelId: rocks.down, x: rock.x - stump.x, z: rock.z - stump.z, yaw };
}
