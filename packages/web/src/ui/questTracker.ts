import { heldQuest, objectiveLines, questComplete } from '@somnio/core';
import type { ActiveQuest, QuestLog, QuestOrBountyId } from '@somnio/core';
import { t } from '@/i18n';
import { element, isHidden, setHidden } from './dom';
import { HUD_ICONS, glyph } from './hudIcons';
import { countdown, lineMet, objectiveCount, questLogCount, questTitle, returnLine, runsOutAt, tickCountdowns } from './questText';
import type { Countdown } from './questText';
import { keepRowsWhole } from './wholeRows';

/** Where the viewer's choice to hide the tracker's list is kept. */
const HIDDEN_KEY = 'somnio.questTracker.hidden';

/** How many quests the tracker lists, those that moved most recently first; the Quest log holds the rest. */
export const TRACKER_SHOWN = 3;

/**
 * A quest held as the tracker says it. While it is under way it has how far each line still open has
 * come, and a line counting those met ("2 done"). Once done it has where to turn it in alone. A bounty
 * also has when the board turns, in epoch milliseconds.
 */
export interface TrackedQuest {
  questId: QuestOrBountyId;
  title: string;
  lines: { text: string; count: string }[];
  met: string | undefined;
  returnTo: string | undefined;
  turnsAtMs: number | undefined;
}

/**
 * The quests held, always in view beside the world: at most three, those that moved most recently
 * first, the latest leading, then the rest in the log's order. Each has its title and its lines still
 * open, with those met counted under them ("2 done"). One done has where to turn it in instead, and a
 * bounty how long it has left. Past the three, "+N more" opens the Quest log. Its heading
 * counts the quests held against the log's room, and a press on it hides and shows the list, a choice
 * kept per browser. While a window leaves room for the heading alone, a press on it opens the Quest log
 * instead. A finger's tracker folds the list to its first quest, with a press that unfolds the rest. A
 * list longer than its room scrolls, and shows whole rows alone. The tracker keeps its elements while
 * what it says is unchanged.
 */
export class QuestTracker {
  readonly root: HTMLElement;
  private readonly head: HTMLButtonElement;
  private readonly heldCount: HTMLElement;
  private readonly list: HTMLElement;
  private readonly more: HTMLButtonElement;
  private readonly fold: HTMLButtonElement;
  private readonly coarse: boolean;
  /** Fits the list to its room in whole rows, for when the room changed: the window's size, or the tracker shown again. */
  readonly fit: () => void;
  /** Names the carrier, by its id, that a done quest is turned in at. */
  private readonly carrierName: (carrierId: string) => string;
  private listHidden = readHidden();
  /** Whether a window leaves the tracker room for its heading alone, whatever the player chose. */
  private headingAlone = false;
  private unfolded = false;
  /** The quests that moved, the latest first, which the tracker lists first while they are held. */
  private recent: QuestOrBountyId[] = [];
  /** The quest that moved since the last render, whose title flashes as the list is rebuilt for it. */
  private flashing: QuestOrBountyId | undefined;
  private shown: string | undefined;
  private tracked: readonly TrackedQuest[] = [];
  private held = 0;
  private countdowns: Countdown[] = [];
  /** The tracker's collapsed width as last laid out, with the count its heading said then. */
  private measured: { count: string; width: number } | undefined;

  /** `onOpenLog` opens the Quest log, from "+N more" and from a heading left alone, and `onToggleList` hears the heading hide or show the list. */
  constructor(coarse: boolean, carrierName: (carrierId: string) => string, onOpenLog: () => void, onToggleList: () => void) {
    this.coarse = coarse;
    this.carrierName = carrierName;
    this.heldCount = element('span', { className: 'hud-tracker__held' });
    this.head = element('button', {
      className: 'hud-tracker__head',
      attributes: { type: 'button' },
      children: [
        glyph(HUD_ICONS.quests),
        element('span', { text: t('Quests') }),
        this.heldCount,
        element('span', { className: 'hud-tracker__chevron', attributes: { 'aria-hidden': 'true' } }),
      ],
    });
    this.head.addEventListener('click', () => {
      if (this.headingAlone) {
        onOpenLog();
        return;
      }
      this.listHidden = !this.listHidden;
      writeHidden(this.listHidden);
      this.showState();
      onToggleList();
    });
    this.list = element('div', { className: 'hud-tracker__list fantasy-scroll', attributes: { role: 'list' } });
    this.fit = keepRowsWhole(this.list);
    this.more = element('button', { className: 'hud-tracker__more', attributes: { type: 'button' } });
    this.more.addEventListener('click', onOpenLog);
    this.fold = element('button', { className: 'hud-tracker__fold', attributes: { type: 'button' } });
    this.fold.addEventListener('click', () => {
      this.unfolded = !this.unfolded;
      this.showState();
    });
    this.root = element('section', {
      className: 'fantasy-plate hud-tracker hidden',
      attributes: { 'aria-label': t('Quests') },
      children: [this.head, this.list, this.more, ...(coarse ? [this.fold] : [])],
    });
    this.showState();
  }

  /** What the tracker lists, in its order, as last rendered. */
  get quests(): readonly TrackedQuest[] {
    return this.tracked;
  }

  /** Whether the player holds no quest, so the tracker does not show at all. */
  get empty(): boolean {
    return this.held === 0;
  }

  /** Whether the list shows under the heading, rather than the heading alone. */
  get listShown(): boolean {
    return !this.listHidden && !this.headingAlone;
  }

  /**
   * How wide a finger's tracker stands, in px, while its list is hidden and it is its heading alone,
   * shown or not. A mouse's is as wide as its column either way. The heading's width changes only with
   * its count, so it is laid out once per count rather than on every render. `undefined` while the list
   * shows, or while the tracker lays out at no width.
   */
  measureCollapsedWidth(): number | undefined {
    if (!this.listHidden) return undefined;
    const count = questLogCount(this.held);
    if (this.measured?.count === count) return this.measured.width;
    const width = this.laidOut(() => this.root.offsetWidth);
    if (width === 0) return undefined;
    this.measured = { count, width };
    return width;
  }

  /**
   * How far down a mouse's tracker ends, in px, drawn at `scale`: its heading alone, or its list with it.
   * It is laid out for that and put back, whichever of the two shows now and whether any does.
   */
  footOf(part: 'heading' | 'list', scale: number): number {
    const foot = this.laidOut(() => {
      this.showState(part === 'list');
      return this.root.offsetTop + this.root.offsetHeight * scale;
    });
    this.showState();
    return foot;
  }

  /** What `measure` reads of the tracker laid out, whether it shows or not. */
  private laidOut(measure: () => number): number {
    const hidden = isHidden(this.root);
    setHidden(this.root, false);
    const measured = measure();
    setHidden(this.root, hidden);
    return measured;
  }

  /** Leaves the heading alone while a window or a carrier's panel needs the list's room. A press on it then opens the Quest log, since the list has no room to show. */
  setHeadingAlone(alone: boolean): void {
    if (alone === this.headingAlone) return;
    this.headingAlone = alone;
    this.showState();
  }

  /** Whether a finger's list shows its first quest alone. */
  get folded(): boolean {
    return this.coarse && !this.unfolded;
  }

  /** The quest moved, so it is listed first and its title flashes. */
  moved(questId: QuestOrBountyId): void {
    this.recent = [questId, ...this.recent.filter((recent) => recent !== questId)];
    this.flashing = questId;
  }

  /** `wallMs` is the time now in epoch milliseconds, which a bounty's time left is counted from. Reports whether what the tracker says changed. */
  render(quests: QuestLog, wallMs: number): boolean {
    this.recent = this.recent.filter((questId) => quests.active.some((held) => held.questId === questId));
    const moved = this.recent.map((questId) => quests.active.find((held) => held.questId === questId)!);
    const ordered = [...moved, ...quests.active.filter((held) => !moved.includes(held))];
    const tracked = ordered.slice(0, TRACKER_SHOWN).map((held) => trackedQuest(held, this.carrierName));
    const flashing = this.flashing;
    this.flashing = undefined;
    // A heading or a fold replaced between press and release is never pressed, and the shell
    // renders on every `energy` frame, so the list is rebuilt only when what it says has changed.
    const shown = JSON.stringify([tracked, ordered.length]);
    if (shown === this.shown) return false;
    this.shown = shown;
    this.tracked = tracked;
    this.held = ordered.length;
    this.countdowns = [];
    this.list.replaceChildren(
      ...tracked.map(({ questId, title, lines, met, returnTo, turnsAtMs }) => {
        const runsOut = turnsAtMs === undefined ? undefined : countdown('hud-tracker__expires', turnsAtMs, (left) => t('Runs out in %@', left));
        if (runsOut !== undefined) this.countdowns.push(runsOut);
        return element('div', {
          className: `hud-tracker__quest${returnTo === undefined ? '' : ' hud-tracker__quest--done'}${questId === flashing ? ' hud-tracker__quest--moved' : ''}`,
          attributes: { role: 'listitem', 'data-quest': questId },
          children: [
            element('p', { className: 'hud-tracker__title', text: title }),
            ...lines.map(({ text, count }) =>
              element('p', {
                className: 'hud-tracker__line',
                children: [
                  document.createTextNode(text),
                  element('span', { className: 'hud-tracker__colon', text: ': ' }),
                  element('span', { className: 'hud-tracker__count', text: count }),
                ],
              }),
            ),
            ...(met === undefined ? [] : [element('p', { className: 'hud-tracker__met', text: met })]),
            ...(returnTo === undefined ? [] : [element('p', { className: 'hud-tracker__return', text: returnTo })]),
            ...(runsOut === undefined ? [] : [runsOut.node]),
          ],
        });
      }),
    );
    this.tick(wallMs);
    this.showState();
    return true;
  }

  /** How long each bounty listed has left, which moves with time rather than with a frame from the server. */
  tick(wallMs: number): void {
    tickCountdowns(this.countdowns, wallMs);
  }

  /** What a press on the heading does. */
  private get headLabel(): string {
    if (this.headingAlone) return t('Quest log');
    return this.listHidden ? t('Show quests (%@)', String(this.held)) : t('Hide quests');
  }

  /** Shows the list or the heading alone, and a finger's list folded or not, on the elements it has. */
  private showState(listShown = this.listShown): void {
    const listed = this.tracked.length;
    const listGone = !listShown;
    this.root.classList.toggle('hud-tracker--collapsed', listGone);
    this.root.classList.toggle('hud-tracker--heading-alone', this.headingAlone);
    if (this.headingAlone) this.head.removeAttribute('aria-expanded');
    else this.head.setAttribute('aria-expanded', String(!listGone));
    this.head.setAttribute('aria-label', this.headLabel);
    this.heldCount.textContent = questLogCount(this.held);
    setHidden(this.list, listGone);
    [...this.list.children].forEach((quest, index) => setHidden(quest as HTMLElement, this.folded && index > 0));
    // A finger's fold unfolds the quests listed; past those, the Quest log holds the rest.
    setHidden(this.more, listGone || this.folded || this.held <= listed);
    this.more.textContent = t('+%@ more', String(this.held - listed));
    setHidden(this.fold, listGone || listed < 2);
    this.fold.textContent = this.unfolded ? t('Tap to fold') : t('+%@ more', String(listed - 1));
    this.fit();
  }
}

/** A quest held as the tracker says it: a done one by where to turn it in alone. */
function trackedQuest(held: ActiveQuest, carrierName: (carrierId: string) => string): TrackedQuest {
  const said = heldQuest(held);
  const title = questTitle(said, held.definition);
  const turnsAtMs = runsOutAt(held);
  if (questComplete(held)) return { questId: held.questId, title, lines: [], met: undefined, returnTo: returnLine(held, carrierName), turnsAtMs };
  const all = objectiveLines(said, held.progress);
  const open = all.filter((line) => !lineMet(line));
  const metCount = all.length - open.length;
  return {
    questId: held.questId,
    title,
    lines: open.map(objectiveCount),
    met: metCount === 0 ? undefined : t('%@ done', String(metCount)),
    returnTo: undefined,
    turnsAtMs,
  };
}

/** The viewer's choice to hide the list, kept in `localStorage`, which throws in a sandboxed frame and when site data is blocked: then the list shows. */
function readHidden(): boolean {
  try {
    return globalThis.localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

/** A choice that cannot be kept holds for this page alone. */
function writeHidden(hidden: boolean): void {
  try {
    if (hidden) globalThis.localStorage.setItem(HIDDEN_KEY, '1');
    else globalThis.localStorage.removeItem(HIDDEN_KEY);
  } catch {
    // Kept in memory only.
  }
}
