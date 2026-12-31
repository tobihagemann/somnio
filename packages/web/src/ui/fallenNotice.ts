import { raiseShownAt, wholeSecondsLeft } from '@/client';
import type { ClientRaise } from '@/client';
import { currentLocale, formatNameList, t } from '@/i18n';
import { button, element, setHidden } from './dom';
import { TimedBar, raiseTiming } from './unitFrames';

/**
 * What a fallen dreamer is shown: what fallen means, the raise under way if there is one, with a bar
 * filling toward its end, and the way to give up. Giving up takes two steps and names where the
 * dreamer will wake, because it ends the venture and cannot be taken back.
 */

export interface FallenState {
  fallen: boolean;
  /** The raise under way on the fallen dreamer, as `GameplaySession.raiseOf` keeps it. */
  raise: ClientRaise | undefined;
}

export class FallenNotice {
  readonly root: HTMLElement;

  private readonly raise: HTMLElement;
  private readonly raiseText = element('p', { className: 'service-text' });
  private readonly raiseBar = new TimedBar('hud-bar');
  private readonly raiseProgress: HTMLElement;
  private shownRaise: ClientRaise | undefined;
  private readonly giveUp: HTMLButtonElement;
  private readonly confirmation: HTMLElement;

  constructor(onWake: () => void) {
    this.raiseProgress = element('div', { attributes: { role: 'progressbar', 'aria-label': t('Being drawn back') }, children: [this.raiseBar.root] });
    this.raise = element('div', { className: 'fallen-notice__raise hidden', children: [this.raiseText, this.raiseProgress] });
    this.giveUp = button(t('Give up'), () => this.confirm(true), { className: 'fantasy-button fantasy-button--danger' });
    this.confirmation = element('div', {
      className: 'fallen-notice__confirmation hidden',
      children: [
        element('p', { className: 'service-text', text: t('You will wake at the inn, weakened, and your gear wears further.') }),
        element('div', {
          className: 'form-actions',
          children: [button(t('Stay'), () => this.confirm(false)), button(t('Wake there'), onWake, { className: 'fantasy-button fantasy-button--danger' })],
        }),
      ],
    });
    this.root = element('section', {
      className: 'fantasy-panel fantasy-panel--opaque fallen-notice hidden',
      attributes: { 'aria-label': t('You have fallen'), 'aria-live': 'polite' },
      children: [
        element('h1', { className: 'overlay-title', text: t('You have fallen') }),
        element('p', { className: 'service-text fallen-notice__state', text: t('You cannot move, but you can still speak. A Healer can draw you back.') }),
        this.raise,
        this.giveUp,
        this.confirmation,
      ],
    });
  }

  /** A raise keeps its elements from snapshot to snapshot, but for the fill, which each new timing starts anew where the raise stands. */
  render(state: FallenState, nowMs: number): void {
    // Standing again withdraws a confirmation left open, so the next fall starts from the first step.
    if (!state.fallen) this.confirm(false);
    setHidden(this.root, !state.fallen);
    setHidden(this.raise, state.raise === undefined);
    this.raiseBar.render(state.raise === undefined ? undefined : raiseTiming(state.raise), nowMs);
    // A new timing says its share even where as many seconds are left.
    if (state.raise !== this.shownRaise) this.raiseProgress.removeAttribute('aria-valuetext');
    this.shownRaise = state.raise;
    this.tick(nowMs);
    if (state.raise === undefined) return;
    const said = raiseWords(state.raise.healerNames);
    if (this.raiseText.textContent !== said) this.raiseText.textContent = said;
  }

  /** The share of the raise done and the seconds left, which a screen reader asks the bar for. They move with time rather than with a frame from the server. */
  tick(nowMs: number): void {
    if (this.shownRaise === undefined) return;
    const left = t('%@ s', String(wholeSecondsLeft(this.shownRaise.endsAtMs, nowMs)));
    if (this.raiseProgress.getAttribute('aria-valuetext') === left) return;
    this.raiseProgress.setAttribute('aria-valuetext', left);
    this.raiseProgress.setAttribute('aria-valuenow', String(Math.round(100 * raiseShownAt(this.shownRaise, (nowMs - this.shownRaise.atMs) / 1000))));
  }

  private confirm(asking: boolean): void {
    setHidden(this.giveUp, asking);
    setHidden(this.confirmation, !asking);
  }
}

function raiseWords(healerNames: readonly string[]): string {
  if (healerNames.length === 0) return t('Being drawn back');
  const names = formatNameList(healerNames, currentLocale());
  return healerNames.length === 1 ? t('%@ draws you back', names) : t('%@ draw you back', names);
}
