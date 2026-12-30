/**
 * Keeps a list shorter than what it says from cutting a row of text through: it ends under the last row
 * that fits whole, and once a scroll comes to rest it starts at the top of one too.
 */

/** Where a row of text lies in its list, in px from the top of all the list says. */
export interface TextRow {
  top: number;
  bottom: number;
}

/** What a list shows, in px from the top of all it says. */
export interface RowsShown {
  from: number;
  height: number;
}

/** How far a row may reach past an edge and still count as whole, in px, since layout rounds. */
const SLACK = 0.75;
/** How long a list or a box lies still before its scroll counts as at rest, in ms. */
export const REST_MS = 150;

/**
 * The whole rows that a list scrolled to `scrolled` shows in `room` px: from the one nearest its top on, or
 * down to the last where it is scrolled to its end. The room as it is where not one row fits.
 */
export function wholeRows(rows: readonly TextRow[], scrolled: number, room: number): RowsShown {
  const cutsNone = (at: number): boolean => rows.every(({ top, bottom }) => bottom <= at + SLACK || top >= at - SLACK);
  const end = Math.max(0, ...rows.map(({ bottom }) => bottom));
  const first = Math.min(...rows.map(({ top }) => top));
  const starts = [0, ...rows.flatMap(({ top }) => (top > first + SLACK ? [top] : []))].filter(cutsNone);
  const nearest = (to: number, among: readonly number[]): number =>
    among.reduce((best, start) => (Math.abs(start - to) < Math.abs(best - to) ? start : best), Number.POSITIVE_INFINITY);
  const atEnd = scrolled >= 1 && scrolled + room >= end - 1;
  const from = atEnd
    ? nearest(
        end - room,
        starts.filter((start) => start >= end - room - SLACK),
      )
    : nearest(scrolled, starts);
  const last = Math.max(0, ...rows.flatMap(({ bottom }) => (bottom <= from + room + SLACK && cutsNone(bottom) ? [bottom] : [])));
  return last > from ? { from, height: last - from } : { from: scrolled, height: room };
}

/** Has `list`, which scrolls, show whole rows alone. Answers what fits it again, for when what it says or its room changed. */
export function keepRowsWhole(list: HTMLElement): () => void {
  const fit = (): void => {
    const scrolled = list.scrollTop;
    list.style.maxHeight = '';
    if (list.scrollHeight <= list.clientHeight) return;
    const box = list.getBoundingClientRect();
    const scale = box.height / list.offsetHeight;
    const above = box.top - list.scrollTop * scale;
    const rows = textRects(list).map(({ top, bottom }) => ({ top: (top - above) / scale, bottom: (bottom - above) / scale }));
    const { from, height } = wholeRows(rows, scrolled, box.height / scale);
    list.style.maxHeight = `${height}px`;
    if (Math.abs(list.scrollTop - from) >= 1) list.scrollTop = from;
  };
  let resting: ReturnType<typeof setTimeout> | undefined;
  list.addEventListener('scroll', () => {
    clearTimeout(resting);
    resting = setTimeout(fit, REST_MS);
  });
  return fit;
}

/** Where each row of each piece of text under `node` is drawn. */
export function textRects(node: HTMLElement): DOMRect[] {
  const rects: DOMRect[] = [];
  const range = document.createRange();
  const texts = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (texts.nextNode() !== null) {
    range.selectNodeContents(texts.currentNode);
    rects.push(...range.getClientRects());
  }
  return rects;
}
