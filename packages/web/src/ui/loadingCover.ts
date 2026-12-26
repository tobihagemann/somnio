import { t } from '@/i18n';
import { button, element, setHidden, smallButton } from './dom';

/**
 * How long the cover stands before it says what it waits for, unless told to say so at once, so a short one
 * stays silent.
 */
const SAID_MS = 500;
/** How long the player waits before they are offered to load the world again. */
const STALLED_MS = 3000;

/** Says the world is loading, and after a while offers to load it again. */
export class LoadingNote {
  readonly root: HTMLElement;

  private readonly again: HTMLButtonElement;
  /** Since when the player waits, while they do. */
  private sinceMs: number | undefined;

  constructor(onRetry: () => void) {
    this.again = smallButton(t('Try Again'), onRetry);
    setHidden(this.again, true);
    this.root = element('div', {
      className: 'loading-note hidden',
      attributes: { role: 'status' },
      children: [element('p', { text: t('Loading the world...') }), this.again],
    });
  }

  /** Shows the note while the player waits. */
  render(waiting: boolean, nowMs: number): void {
    this.sinceMs = waiting ? (this.sinceMs ?? nowMs) : undefined;
    setHidden(this.root, !waiting);
    setHidden(this.again, this.sinceMs === undefined || nowMs - this.sinceMs < STALLED_MS);
  }
}

/**
 * What hides the world and the HUD while the player's own body is dressed and what stands round them
 * loads on entering a space, so they never see themselves undressed or the place bare. What it covers
 * keeps its state but takes no focus, keys, or pointer, and the cover holds the keyboard until it
 * lowers. Once it has stood a moment, or at once where told to, it says the world is loading, and after a
 * while it offers to load it again. Only the world being drawn lowers it, but a fight lowers one raised
 * again in play.
 */
export class LoadingCover {
  readonly root: HTMLElement;

  private readonly covered: readonly HTMLElement[];
  private readonly card: HTMLElement;
  private readonly again: HTMLElement;
  /** When the cover rose, while it stands. */
  private raisedAtMs: number | undefined;
  /** What had the keyboard as the cover rose, which gets it back as the cover lowers. */
  private returnFocus: HTMLElement | undefined;

  constructor(covered: readonly HTMLElement[], onRetry: () => void) {
    this.covered = covered;
    this.again = element('div', { className: 'form-actions hidden', children: [button(t('Try Again'), onRetry)] });
    this.card = element('div', {
      className: 'fantasy-panel fantasy-panel--opaque notice loading-cover__card hidden',
      attributes: { 'aria-live': 'polite' },
      children: [element('p', { className: 'service-text', text: t('Loading the world...') }), this.again],
    });
    this.root = element('div', {
      className: 'blocking-notice loading-cover hidden',
      attributes: { role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Loading the world...'), tabindex: -1 },
      children: [this.card],
    });
  }

  get shown(): boolean {
    return this.raisedAtMs !== undefined;
  }

  /**
   * Raises or lowers the cover. Lowering hands the keyboard back to what had it as the cover rose
   * only with `handBack`. That is false while something over the cover, such as the game menu or the
   * turn-sideways card, holds the player. With `sayAtOnce` it says what it waits for as it rises.
   */
  render(covering: boolean, nowMs: number, handBack: boolean, sayAtOnce: boolean): void {
    if (covering && !this.shown) {
      this.raise(nowMs);
      setHidden(this.card, !sayAtOnce);
    } else if (!covering && this.shown) this.lower(handBack);
    this.tick(nowMs);
  }

  /**
   * Says the world is loading once the cover has stood `SAID_MS`, if it does not yet, and offers to load it
   * again after `STALLED_MS`.
   */
  tick(nowMs: number): void {
    if (this.raisedAtMs === undefined) return;
    const stood = nowMs - this.raisedAtMs;
    if (stood >= SAID_MS && this.card.classList.contains('hidden')) setHidden(this.card, false);
    if (stood >= STALLED_MS && this.again.classList.contains('hidden')) setHidden(this.again, false);
  }

  private raise(nowMs: number): void {
    const focused = document.activeElement;
    this.returnFocus = focused instanceof HTMLElement && focused !== document.body ? focused : undefined;
    this.raisedAtMs = nowMs;
    setHidden(this.root, false);
    this.root.focus({ preventScroll: true });
    // After the focus has moved, since a field made inert drops it without handing it on.
    for (const node of this.covered) node.inert = true;
  }

  private lower(handBack: boolean): void {
    this.raisedAtMs = undefined;
    for (const node of this.covered) node.inert = false;
    const holding = this.root.contains(document.activeElement);
    setHidden(this.root, true);
    setHidden(this.card, true);
    setHidden(this.again, true);
    // Unless the keyboard went elsewhere meanwhile.
    if (handBack && holding && this.returnFocus?.isConnected === true) this.returnFocus.focus({ preventScroll: true });
    this.returnFocus = undefined;
  }
}
