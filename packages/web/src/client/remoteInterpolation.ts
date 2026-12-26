import { clamp } from '@somnio/core';
import type { Point } from '@somnio/core';

/** Every remote entity arrives in the same `moves` batch, so each glides across one batch interval. */
export const REMOTE_INTERPOLATION_SECONDS = 0.1;

interface Motion {
  from: Point;
  to: Point;
  startMs: number;
}

/** A boss's run down its charge's line, from `from` at `startMs` to `to` at `endMs`. */
interface Run {
  from: Point;
  to: Point;
  startMs: number;
  endMs: number;
}

/**
 * Where each remote entity is drawn between two reports from the server.
 *
 * Kept apart from the renderer so "as drawn" is one value: the predictor samples it once a tick,
 * collides the local player against the samples, and writes the same samples to the render
 * surface, so a body blocks exactly where it is seen. A swap's or a push's draw is the one
 * exception: the scene holds and eases the moved body while it blocks at these samples.
 */
export class RemoteInterpolation {
  private readonly motions = new Map<string, Motion>();
  private readonly runs = new Map<string, Run>();

  /**
   * Starts a glide to a newly reported position from where the current one has reached, or from
   * `placedAt` when there is none. Not from where the entity was last drawn: a hidden tab draws
   * nothing, and every report it receives would otherwise glide from where it was hidden.
   */
  retarget(id: string, placedAt: Point, to: Point, nowMs: number): void {
    const run = this.runs.get(id);
    this.motions.set(id, { from: this.positionAt(id, nowMs) ?? placedAt, to, startMs: nowMs });
    if (run !== undefined && nowMs >= run.endMs) this.runs.delete(id);
  }

  /**
   * Has the entity run straight from `from` to `to` over `[startMs, endMs]`, as its charge's line says,
   * rather than glide after the reports of it, which lag what the run strikes by a batch. It stands at
   * the end until the first report after it.
   */
  run(id: string, from: Point, to: Point, startMs: number, endMs: number): void {
    this.runs.set(id, { from, to, startMs, endMs });
  }

  /** Stands the entity at `at` at once, with no glide, as a move the server made of it says. */
  place(id: string, at: Point, nowMs: number): void {
    this.motions.set(id, { from: at, to: at, startMs: nowMs });
  }

  /** `undefined` for an entity that has not moved since it was placed. */
  positionAt(id: string, nowMs: number): Point | undefined {
    const run = this.runs.get(id);
    if (run !== undefined && nowMs >= run.startMs)
      return between(run.from, run.to, run.endMs === run.startMs ? 1 : (nowMs - run.startMs) / (run.endMs - run.startMs));
    const motion = this.motions.get(id);
    if (motion === undefined) return undefined;
    return between(motion.from, motion.to, (nowMs - motion.startMs) / (REMOTE_INTERPOLATION_SECONDS * 1000));
  }

  delete(id: string): void {
    this.motions.delete(id);
    this.runs.delete(id);
  }

  clear(): void {
    this.motions.clear();
    this.runs.clear();
  }
}

/** The point the share `k` of the way from `from` to `to`, held to its ends. */
function between(from: Point, to: Point, k: number): Point {
  const share = clamp(k, 0, 1);
  return { x: from.x + (to.x - from.x) * share, z: from.z + (to.z - from.z) * share };
}
