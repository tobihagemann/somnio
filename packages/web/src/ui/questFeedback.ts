import type { Rarity } from '@somnio/protocol';
import { t } from '@/i18n';
import { element, setHidden } from './dom';

/** How long the line over the world says a count, in ms, fading in and out over its time. */
export const QUEST_LINE_MS = 3200;
/** How long the line says a hint, in ms, which is read in the middle of a fight. */
const HINT_LINE_MS = 7000;
/** How long the banner says a quest taken on, done, or turned in, in ms, fading in and out over its time. */
export const QUEST_BANNER_MS = 4500;

/** A line of a quest held and how far it has come, as the line says it. A hint has no count. */
export interface QuestCount {
  text: string;
  count?: string;
}

/** A quest taken on, and what it asks for, as the banner says it: a line for each objective line. */
export interface QuestAccepted {
  title: string;
  lines: readonly string[];
}

/** A quest held that is now done, and where to turn it in, as the banner says it. */
export interface QuestDone {
  title: string;
  returnTo: string;
}

/** A quest turned in, and what it paid, as the banner says it: what it granted and paid in one line, and each item it gave by name in its rarity. */
export interface QuestTurnIn {
  title: string;
  paid: string;
  items: readonly { name: string; rarity: Rarity }[];
}

/** The name of a place the player came to, and what is told each time it shows. */
interface PlaceName {
  said: HTMLElement;
  onShown: (atMs: number) => void;
}

/**
 * What is said over the world under the target frame: one line as a count moves in a quest held, or for
 * a hint, and a banner, larger and in gold, as a quest is taken on, done, or turned in, a level is
 * risen, a path is taken, a master resets the talents, or the player comes to another place. Each is
 * timed on the HUD's clock and ends on its tick.
 *
 * One shows at a time. A newer count replaces the line and starts it over, and a banner cuts the line
 * short. A banner waits behind those that show or wait before it, and a place's name behind every other
 * banner. A count waits behind them all. The newest name replaces any name that waits, and the newest
 * count any count.
 *
 * What is taller than the room left to it (`tick`) waits as well, in the same order, but a count that
 * fits passes a banner that does not. What showed as the room went goes back to the head of its kind,
 * unless it had half its time already or, for a count or a place's name, a newer one waits.
 */
export class QuestFeedback {
  readonly line: HTMLElement;
  readonly banner: HTMLElement;
  private shown: { place: HTMLElement; said: HTMLElement; startedAtMs: number; durationMs: number; placeName: PlaceName | undefined } | undefined;
  private readonly waitingBanners: HTMLElement[] = [];
  private waitingPlaceName: PlaceName | undefined;
  private waitingCount: { said: HTMLElement; durationMs: number } | undefined;
  private room = Infinity;
  /** How tall each saying stands, and in how wide a column, since a narrower one wraps it. */
  private readonly heights = new WeakMap<HTMLElement, { height: number; width: number }>();

  constructor() {
    this.line = element('div', { className: 'hud-quest-line hidden', attributes: { role: 'status', 'aria-live': 'polite' } });
    this.banner = element('div', { className: 'hud-quest-banner hidden', attributes: { role: 'status', 'aria-live': 'polite' } });
  }

  /** Says a count over the world, in its turn. */
  showCount({ text, count }: QuestCount, nowMs: number): void {
    const said = element('p', {
      className: 'hud-quest-line__said',
      children:
        count === undefined
          ? [document.createTextNode(text)]
          : [document.createTextNode(`${text}: `), element('span', { className: 'hud-quest-line__count', text: count })],
    });
    this.waitingCount = { said, durationMs: count === undefined ? HINT_LINE_MS : QUEST_LINE_MS };
    this.sayNext(nowMs);
  }

  /** Says a hint over the world, as a count is said but for longer. */
  showHint(text: string, nowMs: number): void {
    this.showCount({ text }, nowMs);
  }

  /** Says a quest taken on over the world, in its turn. */
  showAccepted({ title, lines }: QuestAccepted, nowMs: number): void {
    this.showBanner(
      title,
      lines.map((line) => element('p', { className: 'hud-quest-banner__line', text: line })),
      nowMs,
      t('Quest accepted'),
    );
  }

  /** Says a quest done over the world, in its turn. */
  showDone({ title, returnTo }: QuestDone, nowMs: number): void {
    this.showBanner(title, [element('p', { className: 'hud-quest-banner__line', text: returnTo })], nowMs);
  }

  /** Says a quest turned in over the world, in its turn. */
  showTurnIn({ title, paid, items }: QuestTurnIn, nowMs: number): void {
    this.showBanner(
      title,
      [
        ...(paid === '' ? [] : [element('p', { className: 'hud-quest-banner__line', text: paid })]),
        ...items.map(({ name, rarity }) => element('p', { className: `hud-quest-banner__line hud-quest-banner__item hud-rarity--${rarity}`, text: name })),
      ],
      nowMs,
    );
  }

  /** Says a path taken over the world, its name in gold under a small `kicker`, in its turn. */
  showPathTaken(kicker: string, title: string, lines: readonly string[], nowMs: number): void {
    this.showBanner(
      title,
      lines.map((text) => element('p', { className: 'hud-quest-banner__line', text })),
      nowMs,
      kicker,
    );
  }

  /**
   * Says a level risen or a tree reset over the world, in its turn: `title` over `lines`, then what the level
   * gave the pools, small, where there is room for it.
   */
  showLevelUp(title: string, lines: readonly string[], gains: string | undefined, nowMs: number): void {
    this.showBanner(
      title,
      [
        ...lines.map((line) => element('p', { className: 'hud-quest-banner__line', text: line })),
        ...(gains === undefined ? [] : [element('p', { className: 'hud-quest-banner__line hud-quest-banner__line--small', text: gains })]),
      ],
      nowMs,
    );
  }

  /**
   * Says the name of the place the player came to over the world, in its turn, from the next tick on, which
   * knows the room there is. `onShown` is told as it shows, which may be long after.
   */
  showPlace(name: string, onShown: (atMs: number) => void): void {
    this.waitingPlaceName = { said: bannerSaid(name, []), onShown };
  }

  /** Takes away a place's name that waits. One that shows has its time. */
  dropPlace(): void {
    this.waitingPlaceName = undefined;
  }

  /** Takes away a place's name that shows. Every other banner has its time. */
  cutPlace(): void {
    if (this.shown?.placeName !== undefined) this.end();
  }

  /** Whether a banner shows, a place's name included. */
  get showsBanner(): boolean {
    return this.shown?.place === this.banner;
  }

  /** Ends what has had its time, takes back what is taller than `room` now, and says what waits next and fits. `room` is in px, and nothing fits in 0. */
  tick(nowMs: number, room: number): void {
    this.room = room;
    if (this.shown !== undefined) {
      if (!this.fits(this.shown.place, this.shown.said)) this.takeBack(nowMs);
      else if (nowMs >= this.shown.startedAtMs + this.shown.durationMs) this.end();
    }
    this.sayNext(nowMs);
  }

  /** Says the banner that has waited longest, or else the place's name or then the count that waits, where it fits. Only a banner showing holds any of them back. */
  private sayNext(nowMs: number): void {
    if (this.showsBanner) return;
    const placeName = this.waitingBanners.length === 0 ? this.waitingPlaceName : undefined;
    const banner = placeName?.said ?? this.waitingBanners[0];
    if (banner !== undefined && this.fits(this.banner, banner)) {
      if (placeName === undefined) this.waitingBanners.shift();
      else this.waitingPlaceName = undefined;
      this.say(this.banner, banner, QUEST_BANNER_MS, nowMs, placeName);
      placeName?.onShown(nowMs);
      return;
    }
    const count = this.waitingCount;
    if (count === undefined || !this.fits(this.line, count.said)) return;
    this.waitingCount = undefined;
    this.say(this.line, count.said, count.durationMs, nowMs);
  }

  /** Whether the room holds what is said. */
  private fits(place: HTMLElement, said: HTMLElement): boolean {
    if (this.room === Infinity) return true;
    if (this.room <= 0) return false;
    const width = place.parentElement?.clientWidth ?? 0;
    let measured = this.heights.get(said);
    if (measured?.width !== width) {
      measured = { height: standingHeight(place, said), width };
      this.heights.set(said, measured);
    }
    return measured.height <= this.room;
  }

  /** Takes away what shows and what waits, as the HUD hides. */
  clear(): void {
    this.end();
    this.waitingBanners.length = 0;
    this.waitingPlaceName = undefined;
    this.waitingCount = undefined;
  }

  private takeBack(nowMs: number): void {
    const shown = this.shown;
    if (shown === undefined) return;
    this.end();
    if (nowMs >= shown.startedAtMs + shown.durationMs / 2) return;
    if (shown.placeName !== undefined) this.waitingPlaceName ??= shown.placeName;
    else if (shown.place === this.banner) this.waitingBanners.unshift(shown.said);
    else this.waitingCount ??= shown;
  }

  /** A banner, said at once unless it has to wait its turn. */
  private showBanner(title: string, lines: readonly HTMLElement[], nowMs: number, kicker?: string): void {
    this.waitingBanners.push(bannerSaid(title, lines, kicker));
    this.sayNext(nowMs);
  }

  /** Shows what is said in its place for its time. Its fade is a CSS animation, which starts only on a new element, so each saying is one. */
  private say(place: HTMLElement, said: HTMLElement, durationMs: number, nowMs: number, placeName?: PlaceName): void {
    this.end();
    said.style.animationDuration = `${durationMs}ms`;
    place.replaceChildren(said);
    setHidden(place, false);
    this.shown = { place, said, startedAtMs: nowMs, durationMs, placeName };
  }

  private end(): void {
    if (this.shown === undefined) return;
    setHidden(this.shown.place, true);
    this.shown.place.replaceChildren();
    this.shown = undefined;
  }
}

/** What a banner says: its title in gold over its lines and under a small `kicker` where it has one. */
function bannerSaid(title: string, lines: readonly HTMLElement[], kicker?: string): HTMLElement {
  return element('div', {
    className: 'hud-quest-banner__said',
    children: [
      ...(kicker === undefined ? [] : [element('p', { className: 'hud-quest-banner__kicker', text: kicker })]),
      element('p', { className: 'hud-quest-banner__title', text: title }),
      ...lines,
    ],
  });
}

/**
 * How tall `said` stands in `place`, in px. A copy laid out beside `place` is measured, since moving
 * what shows would start its fade over and have a screen reader say it again.
 */
function standingHeight(place: HTMLElement, said: HTMLElement): number {
  const copy = element('div', { className: place.className, attributes: { 'aria-hidden': 'true' }, children: [said.cloneNode(true)] });
  Object.assign(copy.style, { position: 'absolute', insetInline: '0', visibility: 'hidden' });
  setHidden(copy, false);
  place.after(copy);
  const height = copy.offsetHeight;
  copy.remove();
  return height;
}
