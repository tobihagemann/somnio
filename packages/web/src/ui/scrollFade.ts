import { REST_MS, textRects } from './wholeRows';
import type { TextRow } from './wholeRows';

/**
 * Keeps the fade at the foot of a scrolling box (`.fantasy-scroll`) on something it shows. A box cut in the
 * gap between two paragraphs would fade that gap alone, and nothing would say that more lies below.
 */

/** What shows in a box beside its text. A button counts whole, and anything with nothing in it is a picture or a line. */
const SHOWN_PARTS = 'button, svg, :empty';

/** Where the fade shows a row as dimmed, neither nearly whole nor nearly gone, as shares of its depth over its end. */
const DIMS = { from: 0.6, to: 0.25 } as const;

/**
 * How far over the foot of a box the fade ends, in px: 0 where it dims a row there, and else as far as takes
 * its middle onto the last row over the foot. A row counts by its middle half, since its letters leave the rest
 * all but empty. Rows and foot are in px down one axis, and the fade is `depth` deep.
 */
export function blankUnderFade(rows: readonly TextRow[], foot: number, depth: number): number {
  const over: TextRow[] = [];
  for (const row of rows.filter(({ top, bottom }) => bottom > top)) {
    const quarter = (row.bottom - row.top) / 4;
    if (row.bottom - quarter < foot - depth * DIMS.from) over.push(row);
    else if (row.top + quarter <= foot - depth * DIMS.to) return 0;
  }
  if (over.length === 0) return 0;
  const { top, bottom } = over.reduce((lowest, row) => (row.bottom > lowest.bottom ? row : lowest));
  return Math.max(0, foot - Math.max(bottom, (top + bottom + depth) / 2));
}

/** Where the fade at the foot of `box` starts and ends, in px over the foot, by the sums of the mask of `.fantasy-scroll` in `chrome.css`. */
export function fadeSpan(box: HTMLElement): { from: number; to: number } {
  const style = getComputedStyle(box);
  // A browser that leaves the registered properties out draws no fade either.
  const px = (name: string): number => Number.parseFloat(style.getPropertyValue(`--somnio-scroll-${name}`)) || 0;
  const below = px('below');
  const to = Math.min(px('blank'), below);
  return { from: to + Math.min(px('fade-depth'), below), to };
}

/** Has the fade of `box` end where a row shows. */
function endOnRow(box: HTMLElement): void {
  const left = box.scrollHeight - box.clientHeight - box.scrollTop;
  const depth = Number.parseFloat(getComputedStyle(box).getPropertyValue('--somnio-scroll-fade-depth'));
  if (left <= 0 || depth === 0) return;
  const { top, bottom, height } = box.getBoundingClientRect();
  const scale = height / box.offsetHeight;
  const parts = [...box.querySelectorAll(SHOWN_PARTS)].map((part) => part.getBoundingClientRect());
  const rows = [...textRects(box), ...parts].filter((row) => row.bottom > top && row.top < bottom);
  // As the scroll moves on, `chrome.css` keeps the blank and the fade each no larger than what is left to scroll.
  box.style.setProperty('--somnio-scroll-blank', `${blankUnderFade(rows, bottom, Math.min(depth, left) * scale) / scale}px`);
}

/**
 * Keeps the fade of every scrolling box in `page` on a row, now and in what comes to stand there: as a box is
 * laid out, as what it holds or its room changes, and as its scroll comes to rest. It ends when `signal` aborts.
 */
export function followScrollFades(page: HTMLElement, signal: AbortSignal): void {
  const boxes = page.getElementsByClassName('fantasy-scroll') as HTMLCollectionOf<HTMLElement>;
  let watched = 0;
  // It reports a part as it is first watched too, and always once the page is laid out.
  const sizes = new ResizeObserver((entries) => {
    for (const box of new Set(entries.map(({ target }) => target.closest<HTMLElement>('.fantasy-scroll')))) if (box !== null) endOnRow(box);
  });
  const watch = (): void => {
    sizes.disconnect();
    for (const box of boxes) for (const part of [box, ...box.children]) sizes.observe(part);
    watched = boxes.length;
  };
  const content = new MutationObserver((records) => {
    if (boxes.length !== watched || records.some(({ target }) => target instanceof Element && target.classList.contains('fantasy-scroll'))) watch();
  });
  content.observe(page, { childList: true, subtree: true });
  watch();
  const resting = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  page.addEventListener(
    'scroll',
    ({ target }) => {
      if (!(target instanceof HTMLElement) || !target.classList.contains('fantasy-scroll')) return;
      clearTimeout(resting.get(target));
      const rest = (): void => {
        resting.delete(target);
        endOnRow(target);
      };
      resting.set(target, setTimeout(rest, REST_MS));
    },
    // A scroll does not bubble.
    { capture: true, signal },
  );
  signal.addEventListener('abort', () => {
    sizes.disconnect();
    content.disconnect();
  });
}
