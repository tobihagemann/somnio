import type { PageRect } from '@/scene/portraits';
import { element, isHidden, prefersReducedMotion, setHidden } from './dom';
import { PortraitHoles } from './portraitHoles';
import type { PortraitPlace } from './portraitHoles';

/** How long the lids take to close over the world and open again. They are shut half way through. */
const BLINK_MS = 2300;
/** How long the gray takes to lift as the player stands again. */
const LIFT_MS = 600;

export interface FallVeilState {
  /** The space the player is in, an object of its own for every join; `undefined` outside the world. */
  space: object | undefined;
  /** Whether the player lies fallen; `undefined` until their own body has arrived in the space. */
  fallen: boolean | undefined;
}

/**
 * What a fall does to the screen. The eyes close over the world once and open on it gray but for the
 * middle, where the camera holds the player, under dark edges and a slow mist. `ground` lies right
 * over the canvas and `lids` over the speech too, and both under the HUD. The portraits are drawn on
 * that canvas, so every layer leaves them open.
 */
export class FallVeil {
  readonly ground: HTMLElement;
  readonly lids: HTMLElement;

  private readonly holes: PortraitHoles;
  private readonly reducedMotion = prefersReducedMotion();
  private readonly canGray = window.CSS?.supports?.('backdrop-filter', 'grayscale(1)') === true && window.CSS.supports('mask-composite', 'subtract');
  private known: { space: object; fallen: boolean } | undefined;
  private shownMeter: string | undefined;
  private shownNight: string | undefined;
  private lidsEndAtMs = 0;
  private liftEndsAtMs = Number.POSITIVE_INFINITY;

  constructor() {
    const edge = element('div', { className: 'fall-veil__edge' });
    this.ground = element('div', {
      className: 'fall-veil hidden',
      attributes: { 'aria-hidden': 'true' },
      children: [
        element('div', { className: 'fall-veil__gray' }),
        element('div', {
          className: 'fall-veil__still',
          children: this.reducedMotion ? [edge] : [element('div', { className: 'fall-veil__mist' }), edge],
        }),
      ],
    });
    this.lids = element('div', {
      className: 'fall-veil fall-veil__still hidden',
      attributes: { 'aria-hidden': 'true' },
      children: [element('div', { className: 'fall-veil__lid fall-veil__lid--top' }), element('div', { className: 'fall-veil__lid fall-veil__lid--bottom' })],
    });
    for (const root of [this.ground, this.lids]) root.style.setProperty('--fall-blink', `${BLINK_MS}ms`);
    this.ground.style.setProperty('--fall-lift', `${LIFT_MS}ms`);
    this.holes = new PortraitHoles(this.ground, this.lids);
    this.setFullDetail(true);
  }

  /**
   * Shows how the player lies or stands. Only a fall in a space they stood in closes the lids: what a
   * space is entered with shows as it is, and until the player's own body arrives there nothing changes.
   */
  render({ space, fallen }: FallVeilState, nowMs: number): void {
    if (space === undefined) {
      this.known = undefined;
      this.clear();
      return;
    }
    if (fallen === undefined) return;
    const entered = this.known?.space !== space;
    if (!entered && this.known?.fallen === fallen) return;
    this.known = { space, fallen };
    if (fallen) this.fall(!entered && !this.reducedMotion, nowMs);
    else if (entered) this.clear();
    else this.lift(nowMs);
  }

  /** Whether the device draws the full detail. One that had to give some up gets the edges alone, as a browser without what the gray takes does. */
  setFullDetail(full: boolean): void {
    this.ground.classList.toggle('fall-veil--edges', !full || !this.canGray);
  }

  /** Lays the middle and the portraits open where this frame draws them, a meter of the world `pixelsPerMeter` tall on the page. */
  follow(canvas: PageRect, pixelsPerMeter: number, portraits: readonly PortraitPlace[]): void {
    if (isHidden(this.ground) && isHidden(this.lids)) return;
    this.holes.open(portraits, canvas);
    const meter = `${pixelsPerMeter.toFixed(2)}px`;
    if (meter === this.shownMeter) return;
    this.shownMeter = meter;
    this.ground.style.setProperty('--fall-meter', meter);
  }

  /** Darkens the gray less the further night has fallen (`night`, 0 to 1), since the world is dark by itself then. */
  setNight(night: number): void {
    const share = night.toFixed(2);
    if (share === this.shownNight || isHidden(this.ground)) return;
    this.shownNight = share;
    this.ground.style.setProperty('--fall-night', share);
  }

  /** Takes away the lids and the lifted gray once they have run. */
  tick(nowMs: number): void {
    if (nowMs >= this.lidsEndAtMs) this.endBlink();
    if (nowMs >= this.liftEndsAtMs) this.clearGround();
  }

  private fall(blink: boolean, nowMs: number): void {
    this.clear();
    setHidden(this.ground, false);
    if (!blink) return;
    this.ground.classList.add('fall-veil--blink');
    setHidden(this.lids, false);
    this.lidsEndAtMs = nowMs + BLINK_MS;
  }

  private lift(nowMs: number): void {
    this.ground.classList.add('fall-veil--lifting');
    this.liftEndsAtMs = nowMs + LIFT_MS;
  }

  private clear(): void {
    this.endBlink();
    this.clearGround();
  }

  private endBlink(): void {
    setHidden(this.lids, true);
    this.ground.classList.remove('fall-veil--blink');
  }

  private clearGround(): void {
    setHidden(this.ground, true);
    this.ground.classList.remove('fall-veil--lifting');
    this.liftEndsAtMs = Number.POSITIVE_INFINITY;
  }
}
