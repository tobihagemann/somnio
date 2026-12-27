import { clamp, headingFromVector } from '@somnio/core';
import type { Heading } from '@somnio/core';
import { worldMovement } from '@/scene/cameraRig';
import { element } from './dom';
import type { Point2D } from './mapPainter';

/** How wide and tall the square at the bottom left is that a thumb may land in, and the radius of the stick's rim, in px. */
export const STICK_ZONE = 176;
const RIM = 56;

/** How far the thumb is pushed before the player walks, from where they run, and from where a thumb that lifts leaves them walking on, as shares of the rim. */
const WALKS_FROM = 0.14;
const RUNS_FROM = 0.55;
const WALKS_ON_FROM = 1.6;

/** How near the middle of its square a thumb lands that leaves the rim there, in px, and how near the square's edge the rim's middle comes. */
const HOME_RADIUS = 34;
const RIM_INSET = 62;

/** What the stick tells of the thumb on it. */
export interface ThumbStickCallbacks {
  /** The thumb pushes the way `heading` points on the screen, again as it moves. */
  onPush: (heading: Heading, gait: 'jog' | 'run') => void;
  /** The thumb came to rest: it landed, came back to the middle, or was lost. */
  onRest: () => void;
  /** The thumb lifted from a push, `walkOn` when from the dashed ring or past it. */
  onLift: (walkOn: boolean) => void;
}

/** A thumb's push: a unit direction on the screen, and how far, as a share of the rim. */
interface Push {
  toward: Point2D;
  share: number;
}

/**
 * A finger's stick at the bottom left. Its rim comes to where the thumb lands and the knob stays under
 * the thumb, at the rim at the most. Past the dashed ring a thumb that lifts leaves the player walking
 * on, which the knob then shows until that walk ends (`followLocked`).
 */
export class ThumbStick {
  readonly root: HTMLElement;
  private readonly base: HTMLElement;
  private readonly knob = element('div', { className: 'hud-stick__knob' });
  private readonly callbacks: ThumbStickCallbacks;
  /** The pointer on the stick, and where in its square the rim's middle stands meanwhile. */
  private held: { pointerId: number; middle: Point2D } | undefined;
  private push: Push | undefined;
  /** Whether a walk goes on that a lifted thumb left under way. */
  private locked = false;

  constructor(callbacks: ThumbStickCallbacks) {
    this.callbacks = callbacks;
    this.base = element('div', { className: 'hud-stick__base', children: [this.knob] });
    this.root = element('div', { className: 'hud-stick', attributes: { 'aria-hidden': 'true' }, children: [this.base] });
    this.root.style.setProperty('--hud-stick-rim', `${RIM}px`);
    this.root.style.setProperty('--hud-stick-ring', `${RIM * WALKS_ON_FROM}px`);
    this.root.addEventListener('pointerdown', (event) => this.land(event));
    this.root.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.held?.pointerId) this.move(event);
    });
    this.root.addEventListener('pointerup', (event) => {
      if (event.pointerId !== this.held?.pointerId) return;
      // It may lift a little off its last move, and where it lifts decides whether the walk goes on.
      this.move(event);
      this.lift();
    });
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      this.root.addEventListener(type, (event) => {
        if (event.pointerId === this.held?.pointerId) this.letGo();
      });
    }
    this.show({ x: 0, y: 0 });
  }

  /** Lets go of a thumb on the stick, whose walk ends with it. It takes no part again until it lands anew. A walk going on by itself goes on. */
  letGo(): void {
    if (this.held === undefined) return;
    this.held = undefined;
    this.push = undefined;
    this.show({ x: 0, y: 0 });
    this.callbacks.onRest();
  }

  /** Whether the walk the thumb left under way still goes on. A wall, a door, or a fall ends it with no touch of the stick. */
  followLocked(goesOn: boolean): void {
    if (goesOn || !this.locked) return;
    this.locked = false;
    if (this.held === undefined) this.show({ x: 0, y: 0 });
  }

  private land(event: PointerEvent): void {
    if (this.held !== undefined || event.button !== 0) return;
    event.preventDefault();
    try {
      this.root.setPointerCapture(event.pointerId);
    } catch {
      // The finger is up already, and its `pointerup` follows.
    }
    const at = this.pointOf(event);
    const home = { x: STICK_ZONE / 2, y: STICK_ZONE / 2 };
    const inset = (value: number): number => clamp(value, RIM_INSET, STICK_ZONE - RIM_INSET);
    const middle = Math.hypot(at.x - home.x, at.y - home.y) < HOME_RADIUS ? home : { x: inset(at.x), y: inset(at.y) };
    this.held = { pointerId: event.pointerId, middle };
    this.locked = false;
    this.callbacks.onRest();
    this.move(event);
  }

  private move(event: PointerEvent): void {
    const { middle } = this.held!;
    const at = this.pointOf(event);
    const [dx, dy] = [at.x - middle.x, at.y - middle.y];
    const far = Math.hypot(dx, dy);
    const share = far / RIM;
    const pushed = this.push !== undefined;
    this.push = share < WALKS_FROM ? undefined : { toward: { x: dx / far, y: dy / far }, share };
    const within = Math.min(1, RIM / Math.max(far, RIM));
    this.show({ x: dx * within, y: dy * within });
    if (this.push !== undefined) {
      const { dx: east, dz: south } = worldMovement(this.push.toward.x, this.push.toward.y);
      this.callbacks.onPush(headingFromVector(east, south), share < RUNS_FROM ? 'jog' : 'run');
    } else if (pushed) this.callbacks.onRest();
  }

  private lift(): void {
    const { push } = this;
    this.held = undefined;
    this.push = undefined;
    const walkOn = push !== undefined && push.share >= WALKS_ON_FROM;
    this.locked = walkOn;
    this.show(walkOn ? { x: push.toward.x * RIM, y: push.toward.y * RIM } : { x: 0, y: 0 });
    if (push !== undefined) this.callbacks.onLift(walkOn);
  }

  /** Where a pointer is in the stick's square. */
  private pointOf({ clientX, clientY }: PointerEvent): Point2D {
    const { left, top } = this.root.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  }

  /** Stands the rim where the thumb landed, or in the middle of its square, with the knob `knob` px off its middle. */
  private show(knob: Point2D): void {
    const middle = this.held?.middle ?? { x: STICK_ZONE / 2, y: STICK_ZONE / 2 };
    this.base.style.left = `${middle.x}px`;
    this.base.style.top = `${middle.y}px`;
    this.knob.style.translate = `${knob.x}px ${knob.y}px`;
    this.root.classList.toggle('hud-stick--held', this.held !== undefined);
    this.root.classList.toggle('hud-stick--jog', this.push !== undefined && this.push.share < RUNS_FROM);
    this.root.classList.toggle('hud-stick--ready', this.push !== undefined && this.push.share >= WALKS_ON_FROM);
    this.root.classList.toggle('hud-stick--locked', this.locked);
  }
}
