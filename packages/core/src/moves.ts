import { FORCED_MOVES } from '@somnio/protocol';
import type { EntityKind, ForcedMove, Pose } from '@somnio/protocol';
import { MOVE_SUBSTEP, bodiesBlockLine, isClear, isLegalMove } from './collision.ts';
import type { Body, SpaceCollision } from './collision.ts';
import { reaches } from './combat.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import { facingToward, pointAhead } from './heading.ts';
import type { Heading } from './heading.ts';
import { FALLEN_BODY_BEHIND } from './people.ts';
import type { People } from './people.ts';

/** How long a dreamer waits between two swaps. */
export const SWAP_COOLDOWN_SECONDS = 10;

/** How long a dreamer waits between two pushes. */
export const PUSH_COOLDOWN_SECONDS = 5;

/** How long a dreamer waits between starting to follow one dreamer and starting again. */
export const FOLLOW_COOLDOWN_SECONDS = 5;

/** How far a push moves its target at most. */
export const PUSH_METERS = 1;

/** How long a drag's rope is, between the centers of the dragger and the body. */
export const ROPE_METERS = 1.2;

/** The step a cut of the rope backs off by, along its leg, to a point the leg reaches legally. */
const ROPE_BACK_STEP = 0.01;

/** The ways one dreamer moves another: the two the server places at once, and the drag. */
export const MOVE_KINDS = [...FORCED_MOVES, 'drag'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];

export function isMoveKind(value: string): value is MoveKind {
  return (MOVE_KINDS as readonly string[]).includes(value);
}

/** What a move reads of the dreamer making it. */
export interface Mover extends Point {
  id: string;
  pose?: Pose | undefined;
  fallen: boolean;
  /** Whether they drag a body. */
  holding: boolean;
}

/** What a move reads of the body it acts on. */
export interface MoveTarget extends Body {
  id: string;
  kind: EntityKind;
  fallen: boolean;
  /** Whether they sit on a seat. */
  seated: boolean;
  /** Whether another dreamer drags them. */
  held: boolean;
  /** Whether they drag a body. */
  holding: boolean;
}

/** What a rule reads to judge a move. */
export interface MoveState {
  mover: Mover;
  /** The caller's clock, in the unit of the ready times. */
  now: number;
  /** When each forced move's cooldown ends; a move left out is ready. */
  readyAt: Partial<Record<ForcedMove, number>>;
  /** The body the move acts on, or `undefined` when the request's target is not the mover's target in their view. */
  target: MoveTarget | undefined;
  /** Whether a body passes along the straight line from one point to the other (`isLegalMove` at `playerSlimRadius`). */
  clearLine: (from: Point, to: Point) => boolean;
}

/** The first of `moveRefusal`'s needs a move misses. */
export type MoveRefusal =
  | 'fallen'
  | 'seated'
  | 'dragging'
  | 'target'
  | 'targetSeated'
  | 'targetFallen'
  | 'targetStanding'
  | 'targetHeld'
  | 'targetDragging'
  | 'cooldown'
  | 'reach'
  | 'wall';

/**
 * Why the dreamer cannot make the move now, or `undefined` when they can: the one rule the server
 * judges a move by and the client grays it by.
 *
 * The mover stands, sits on no seat, and drags no body. A floor pose is no refusal, since the move
 * ends it. The target is another dreamer on no seat, held by nobody. A drag takes only the fallen,
 * and a swap or a push only the standing who drag nobody, so no move but the hold's own displaces
 * either end of a rope. A swap or a push waits out its cooldown.
 *
 * The target stands in touch, and the line between the two bodies passes both ways. The line is
 * judged only once in touch, so a target out of reach behind a corner is walked up to first.
 */
export function moveRefusal(state: MoveState, kind: MoveKind): MoveRefusal | undefined {
  const { mover, target } = state;
  if (mover.fallen) return 'fallen';
  if (mover.pose === 'seated') return 'seated';
  if (mover.holding) return 'dragging';
  if (target === undefined || target.kind !== 'player' || target.id === mover.id) return 'target';
  if (target.seated) return 'targetSeated';
  if (kind !== 'drag' && target.fallen) return 'targetFallen';
  if (kind === 'drag' && !target.fallen) return 'targetStanding';
  if (target.held) return 'targetHeld';
  if (kind !== 'drag' && target.holding) return 'targetDragging';
  if (kind !== 'drag' && state.now < (state.readyAt[kind] ?? state.now)) return 'cooldown';
  if (!reaches(mover, target)) return 'reach';
  return state.clearLine(mover, target) && state.clearLine(target, mover) ? undefined : 'wall';
}

/**
 * Where a push moves a target standing at `from`: straight away from the pusher at `pusher`, or
 * along `pusherFacing` where their centers meet (`facingToward`), up to `PUSH_METERS` as
 * `marchedLanding` marches it. `bodies`, the other players and monsters, stop it, and it lands clear
 * of them and of the pusher. The pusher stops no step, since the target starts against them, so the
 * march may cross an overlap it is leaving but lands only clear. `undefined` where no step lands clear.
 */
export function pushLanding(
  collision: SpaceCollision,
  npcs: readonly Body[],
  bodies: readonly Body[],
  pusher: Point,
  from: Point,
  pusherFacing: Heading,
): Point | undefined {
  const heading = facingToward(pusher, from, pusherFacing);
  const radius = SOMNIO_CONSTANTS.playerRadius;
  const clearOf = [...bodies, { ...pusher, radius }];
  const clear = (point: Point): boolean => clearOf.every((body) => distance(point, body) >= radius + body.radius);
  return marchedLanding(collision, npcs, bodies, clear, from, heading, PUSH_METERS);
}

/**
 * Where a dreamer standing at `from`, facing `facing`, lies once fallen: back where the middle of
 * their body lies, `FALLEN_BODY_BEHIND` behind them, marched in `MOVE_SUBSTEP` steps short of the
 * first step their body cannot take from `from` (`isLegalMove`), at the last point `playerRadius`
 * clear of the world, since a body lying down needs more room than one standing. So a wall behind
 * them stops it short, at `from` itself where no step has that room. Other players and nightmares
 * stop no step, as the server judges no dreamer's walk against them.
 */
export function fallenLanding(collision: SpaceCollision, npcs: readonly Body[], from: Point, facing: Heading, people: People): Point {
  const roomToLie = (point: Point): boolean => isClear(collision, point, SOMNIO_CONSTANTS.playerRadius);
  return marchedLanding(collision, npcs, [], roomToLie, from, facing + 180, FALLEN_BODY_BEHIND[people]) ?? from;
}

/**
 * The farthest point up to `meters` from `from` along `heading`, marched in `MOVE_SUBSTEP` steps,
 * short of the first step a body cannot take from `from` (`isLegalMove`) or that `bodies` stop
 * (`bodiesBlockLine`), at which `lands` holds. `undefined` where it holds at none.
 */
function marchedLanding(
  collision: SpaceCollision,
  npcs: readonly Body[],
  bodies: readonly Body[],
  lands: (point: Point) => boolean,
  from: Point,
  heading: Heading,
  meters: number,
): Point | undefined {
  const { playerRadius, playerSlimRadius } = SOMNIO_CONSTANTS;
  const count = Math.ceil(meters / MOVE_SUBSTEP);
  let landing: Point | undefined;
  for (let index = 1; index <= count; index += 1) {
    const length = (meters * index) / count;
    const point = pointAhead(from, heading, length);
    if (!isLegalMove(collision, from, point, playerSlimRadius, npcs) || bodiesBlockLine(from, point, playerRadius, bodies)) break;
    if (lands(point)) landing = point;
  }
  return landing;
}

/** A drag's rope, from the dragger, first, through the bends it wraps round, to the body, last. */
export type Rope = readonly Point[];

/**
 * The rope after the dragger moves to `draggerTo`, and where the body lies on it.
 *
 * The rope gains the dragger's new point and is pulled tight: from each point kept, the dragger's
 * first, it keeps the furthest later point a legal leg reaches both ways, else the next. While it is
 * longer than `ROPE_METERS`, the body moves along it toward the dragger by the excess, dropping each
 * leg used up whole and cutting the leg it stops on.
 *
 * A cut stands only where the leg from it to the next point toward the dragger passes both ways, so
 * the body lies where it can stand, since `isLegalMove` judges a shortened leg by samples of its
 * own. Otherwise the cut backs off toward the leg's start in `ROPE_BACK_STEP` steps to the first
 * point that passes. At worst it reaches that start, a bend or where the body lay.
 *
 * The caller keeps the rope after every call, a slack one included, so a bend made slack is kept for
 * the next pull.
 */
export function ropeAfter(collision: SpaceCollision, npcs: readonly Body[], rope: Rope, draggerTo: Point): { rope: Rope; body: Point } {
  const radius = SOMNIO_CONSTANTS.playerSlimRadius;
  const legal = (a: Point, b: Point): boolean => isLegalMove(collision, a, b, radius, npcs) && isLegalMove(collision, b, a, radius, npcs);
  const pulled = tightened([draggerTo, ...rope], legal);
  let excess = ropeLength(pulled) - ROPE_METERS;
  while (excess > 0) {
    const start = pulled.at(-1)!;
    const toward = pulled.at(-2)!;
    const leg = distance(start, toward);
    if (leg <= excess) {
      pulled.pop();
      excess -= leg;
      continue;
    }
    pulled[pulled.length - 1] = cutBack(start, toward, excess, legal);
    break;
  }
  return { rope: pulled, body: pulled.at(-1)! };
}

/** The points pulled tight as `pullString` pulls a path: from each kept, the furthest later one `legal` joins it to, else the next. */
function tightened(points: readonly Point[], legal: (a: Point, b: Point) => boolean): Point[] {
  const kept = [points[0]!];
  let index = 0;
  while (index < points.length - 1) {
    let next = points.length - 1;
    while (next > index + 1 && !legal(points[index]!, points[next]!)) next -= 1;
    kept.push(points[next]!);
    index = next;
  }
  return kept;
}

/** The point `meters` from `start` toward `toward` whose leg to `toward` is `legal`, else the first such point backing off toward `start`, else `start`. */
function cutBack(start: Point, toward: Point, meters: number, legal: (a: Point, b: Point) => boolean): Point {
  const length = distance(start, toward);
  for (let back = 0; meters - back * ROPE_BACK_STEP > 0; back += 1) {
    const share = (meters - back * ROPE_BACK_STEP) / length;
    const point = { x: start.x + (toward.x - start.x) * share, z: start.z + (toward.z - start.z) * share };
    if (legal(toward, point)) return point;
  }
  return start;
}

function ropeLength(rope: Rope): number {
  let length = 0;
  for (let index = 1; index < rope.length; index += 1) length += distance(rope[index - 1]!, rope[index]!);
  return length;
}

/**
 * The way a dragged body faces: from the rope's last bend, or the dragger, to the body, so away
 * from the dragger, or `current` where that leg has no length. The fall's last frame lays the head
 * a half turn from the facing (−179.3° from the root, within 0.1° for every people's body), so the
 * head points back along the rope.
 */
export function draggedFacing(rope: Rope, current: Heading): Heading {
  return facingToward(rope.at(-2)!, rope.at(-1)!, current);
}
