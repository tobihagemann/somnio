/** How much of the world's look is drawn, which slow frames take down a step at a time. */
export interface Detail {
  /** How much of each tile of turf is drawn. */
  turfShare: number;
  /** Whether clouds shade the sun. */
  clouds: boolean;
  /** The finest the world is drawn, in pixels per CSS pixel. */
  maxPixelRatio: number;
}

/**
 * The finest the world is ever drawn, in pixels per CSS pixel. A phone at 3 would shade 2.25 times the
 * pixels of a cap at 2, for detail its screen barely shows. The speech bubbles' 2D canvas keeps the
 * display's own ratio, since its text costs little and blurs when scaled.
 */
export const MAX_PIXEL_RATIO = 2;

/** From the full look down, what shows least going first. */
export const DETAIL_STEPS: readonly Detail[] = [
  { turfShare: 1, clouds: true, maxPixelRatio: MAX_PIXEL_RATIO },
  { turfShare: 0.5, clouds: true, maxPixelRatio: MAX_PIXEL_RATIO },
  { turfShare: 0.5, clouds: false, maxPixelRatio: MAX_PIXEL_RATIO },
  { turfShare: 0.5, clouds: false, maxPixelRatio: 1.5 },
  { turfShare: 0.5, clouds: false, maxPixelRatio: 1 },
];

/** How long the frames judged at once last. */
const WINDOW_MS = 4000;
/** Frames come in time while their median stays at or under this: 45 a second, so every frame of a 60 Hz display. */
const IN_TIME_MS = 22;
/** How far apart, as a share, two windows' medians may lie and still read as the same pace. */
const SAME_PACE = 0.05;
/** How long after a space is revealed its frames say nothing yet, while models, programs, and grounds still arrive. */
const SETTLE_MS = 5000;
/** The most one frame counts toward a window or the wait, so one long stall cannot fill either and be judged alone. */
const LONGEST_COUNTED_MS = 250;

/**
 * Settles how much detail this device draws in time, from how often its frames come. While they stay
 * slow it takes one step down a window, and it stops at the first whose frames come in time. Nothing steps
 * back up once they do, or the picture would swing. A step is held for the page's life only: stored, one
 * busy moment would dull every later visit.
 *
 * A display may itself hold the rate, as a phone saving power does at 30 a second. Then every window of a
 * try reads the same down to the last step, so the try gives back all it took, and no other begins until
 * the pace changes. Steps that change nothing here, such as a pixel ratio the display never had or turf in
 * a room, are tried all the same, since which they are changes with the page's zoom, its display, and the
 * place. They read the same too, so the outcome holds.
 */
export class DetailGovernor {
  private current = 0;
  private intervals: number[] = [];
  private windowMs = 0;
  private settlingMs = SETTLE_MS;
  /** The steps being taken in a slow stretch: the step it began at, its first window's median, and whether every window since read the same. */
  private attempt: { from: number; paceMs: number; alike: boolean } | undefined;
  /** The pace no step changed. */
  private heldPaceMs: number | undefined;

  /** The step to draw at, an index into `DETAIL_STEPS`. */
  get step(): number {
    return this.current;
  }

  /**
   * Takes the frame that came `intervalMs` after the one before, 0 for one with none before it to time,
   * as after a hidden tab. `inPlay` is whether it shows the game in a space already revealed.
   */
  frame(intervalMs: number, inPlay: boolean): void {
    if (!inPlay) this.settlingMs = SETTLE_MS;
    const countedMs = Math.min(intervalMs, LONGEST_COUNTED_MS);
    if (this.settlingMs > 0 || intervalMs === 0) {
      if (inPlay) this.settlingMs -= countedMs;
      this.startWindow();
      return;
    }
    this.intervals.push(intervalMs);
    this.windowMs += countedMs;
    if (this.windowMs < WINDOW_MS) return;
    this.judge(median(this.intervals));
    this.startWindow();
  }

  private startWindow(): void {
    this.intervals = [];
    this.windowMs = 0;
  }

  private judge(paceMs: number): void {
    if (paceMs <= IN_TIME_MS) {
      this.attempt = undefined;
      this.heldPaceMs = undefined;
      return;
    }
    if (this.heldPaceMs !== undefined) {
      if (samePace(paceMs, this.heldPaceMs)) return;
      this.heldPaceMs = undefined;
    }
    const last = DETAIL_STEPS.length - 1;
    if (this.attempt === undefined) {
      if (this.current === last) return;
      this.attempt = { from: this.current, paceMs, alike: true };
    }
    this.attempt.alike &&= samePace(paceMs, this.attempt.paceMs);
    if (this.current < last) {
      this.current += 1;
      return;
    }
    if (this.attempt.alike) {
      this.heldPaceMs = this.attempt.paceMs;
      this.current = this.attempt.from;
    }
    this.attempt = undefined;
  }
}

function samePace(paceMs: number, otherMs: number): boolean {
  return Math.abs(paceMs - otherMs) <= SAME_PACE * otherMs;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.ceil(half) - 1]! + sorted[Math.floor(half)]!) / 2;
}
