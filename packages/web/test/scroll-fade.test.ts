import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { AppShell } from '@/ui';
import { element } from '@/ui/dom';
import { blankUnderFade, followScrollFades } from '@/ui/scrollFade';
import { REST_MS } from '@/ui/wholeRows';
import { WEB_ROOT } from './helpers/paths';
import { ownShell } from './helpers/shells';

describe('where the fade at the foot of a scrolling box ends', () => {
  /** Two paragraphs of three rows of text 20 px high, 21 px apart, with 10 px more between them. */
  const STORY = [0, 21, 42, 73, 94, 115].map((top) => ({ top, bottom: top + 20 }));

  it('ends at the foot while it dims a row there', () => {
    expect(blankUnderFade(STORY, 62, 20)).toBe(0);
    expect(blankUnderFade(STORY, 53, 20)).toBe(0);
    expect(blankUnderFade(STORY, 45, 20)).toBe(0);
    expect(blankUnderFade(STORY, 90, 32)).toBe(0);
    expect(blankUnderFade(STORY, 65, 20)).toBe(0);
  });

  it('ends over the gap the foot falls into, its middle on the last row', () => {
    // The last row ends at 62, and the next starts at 73.
    expect(blankUnderFade(STORY, 73, 20)).toBe(11);
    expect(blankUnderFade(STORY, 80, 20)).toBe(18);
  });

  it('ends over a row of which the foot leaves the empty top alone', () => {
    // The top 7 px of the third row, which starts at 42.
    expect(blankUnderFade(STORY, 49, 20)).toBe(8);
  });

  it('hides nothing of a button in part, and stays deep over a row lower than it is', () => {
    expect(blankUnderFade([{ top: 0, bottom: 60 }], 76, 20)).toBe(16);
    expect(blankUnderFade([{ top: 0, bottom: 20 }], 60, 48)).toBe(26);
  });

  it('stays at the foot over nothing at all', () => {
    expect(blankUnderFade([], 60, 20)).toBe(0);
    expect(blankUnderFade([{ top: 40, bottom: 40 }], 60, 20)).toBe(0);
  });
});

/** The custom properties of `chrome.css` that the script reads and sets. */
const DEPTH = '--somnio-scroll-fade-depth';
const BLANK = '--somnio-scroll-blank';

const blankOf = (box: HTMLElement): string => box.style.getPropertyValue(BLANK);

/** A box that scrolls, whose fade is 20 px deep. */
function scrollBox(...children: HTMLElement[]): HTMLElement {
  const box = element('div', { className: 'fantasy-scroll', children });
  box.style.setProperty(DEPTH, '20px');
  return box;
}

const story = (): HTMLElement => element('p', { text: 'What I sweep off the road has to go somewhere.' });

/**
 * Lays the page out for the rest of the test: each box 70 px high, holding 200 px, and drawn at half its
 * size from 100 px down the page, with every piece of text a row 40 px high from the box's top on. A test
 * may change `says`, how much a box holds, and `rowTop`. `buttons` says from where to where in its box each lies.
 */
function laidOut(buttons: ReadonlyMap<Element, readonly [number, number]> = new Map()) {
  const page = { says: 200, rowTop: 0 };
  const drawn = (from: number, to: number): DOMRect => new DOMRect(0, 100 + from / 2, 50, (to - from) / 2);
  vi.useFakeTimers();
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(70);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(70);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(() => page.says);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('fantasy-scroll')) return drawn(0, 70);
    const button = buttons.get(this);
    return button === undefined ? new DOMRect() : drawn(...button);
  });
  vi.spyOn(Range.prototype, 'getClientRects').mockImplementation(() => [drawn(page.rowTop, page.rowTop + 40)] as unknown as DOMRectList);
  const watching = new Map<Element, (entries: { target: Element }[]) => void>();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private readonly resized: (entries: { target: Element }[]) => void;

      constructor(resized: (entries: { target: Element }[]) => void) {
        this.resized = resized;
      }

      observe(part: Element): void {
        watching.set(part, this.resized);
      }

      disconnect(): void {
        for (const [part, resized] of watching) if (resized === this.resized) watching.delete(part);
      }
    },
  );
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const report = (target: Element): void => {
    expect([...watching.keys()]).toContain(target);
    watching.get(target)!([{ target }]);
  };
  return { page, watching, report };
}

describe('the boxes of a page that scroll', () => {
  /** Follows the fades of `boxes`, in a page of their own, until the test ends. */
  function follow(...boxes: HTMLElement[]) {
    const lifetime = new AbortController();
    onTestFinished(() => lifetime.abort());
    const main = element('main', { children: boxes });
    document.body.replaceChildren(main);
    followScrollFades(main, lifetime.signal);
    return { main, lifetime };
  }

  it('move their fade onto a row as they are laid out and as a scroll comes to rest, those made later too', async () => {
    const { page, watching, report } = laidOut();
    const first = scrollBox(story());
    const { main, lifetime } = follow(first);

    report(first.firstElementChild!);
    expect(blankOf(first)).toBe('30px');
    page.rowTop = 40;
    first.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(REST_MS - 1);
    expect(blankOf(first)).toBe('30px');
    vi.advanceTimersByTime(1);
    expect(blankOf(first)).toBe('0px');

    page.rowTop = 0;
    const later = scrollBox(story());
    main.append(element('section', { children: [later] }));
    await vi.advanceTimersByTimeAsync(0);
    report(later);
    expect(blankOf(later)).toBe('30px');
    const closing = element('p', { text: 'Thank you.' });
    later.replaceChildren(closing);
    await vi.advanceTimersByTimeAsync(0);
    report(closing);

    lifetime.abort();
    expect(watching.size).toBe(0);
  });

  it('leave no more blank than the gap at the foot, however little is left to scroll', () => {
    const { page, report } = laidOut();
    const box = scrollBox(story());
    follow(box);
    // The row ends 30 px over the foot.
    for (const left of [40, 20, 10, 1]) {
      box.style.removeProperty(BLANK);
      page.says = 70 + left;
      report(box);
      expect(blankOf(box), `${left} px left`).toBe('30px');
    }
  });

  it('end on a row near the foot by the fade as it is there, as shallow as what is left to scroll', () => {
    const { page, report } = laidOut();
    const box = scrollBox(story());
    box.style.setProperty(DEPTH, '48px');
    follow(box);
    // The row ends 8 px over the foot, within the whole fade and out of reach of one 4 px deep.
    page.rowTop = 22;
    const blanks = [60, 4].map((left) => {
      page.says = 70 + left;
      report(box);
      return blankOf(box);
    });
    expect(blanks).toEqual(['0px', '8px']);
  });

  it('count a button as a row, whole', () => {
    const [shown, cut] = [element('button'), element('button')];
    const { report } = laidOut(
      new Map([
        [shown, [44, 60]],
        [cut, [50, 94]],
      ]),
    );
    const boxes = [shown, cut].map((button) => scrollBox(story(), button));
    follow(...boxes);
    boxes.forEach(report);
    // The fade takes in the last button over the foot, and one that the foot cuts through.
    expect(boxes.map(blankOf)).toEqual(['8px', '0px']);
  });

  it('are followed by the shell in all its container holds', async () => {
    const { report } = laidOut();
    const container = element('div');
    document.body.replaceChildren(container);
    ownShell(new AppShell({ container, capabilities: { hasWebGL: true }, startRendering: false }));
    const box = scrollBox(story());
    container.append(box);
    await vi.advanceTimersByTimeAsync(0);
    report(box);
    expect(blankOf(box)).toBe('30px');
  });

  it('fade by the properties the script names, neither the fade nor the blank larger than what is left to scroll', () => {
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/chrome.css'), 'utf8');
    const rule = /\n\.fantasy-scroll \{([^}]*)\}/.exec(css)![1]!;
    const below = '--somnio-scroll-below';
    expect(rule).toMatch(new RegExp(`\\n {2}${DEPTH}: \\d+px;`));
    for (const name of [BLANK, below]) expect(css).toContain(`@property ${name} {\n  syntax: '<length>';\n  inherits: false;\n  initial-value: 0px;\n}`);
    const [blank, fade] = [BLANK, DEPTH].map((name) => `min(var(${name}), var(${below}))`);
    expect(rule.replace(/\s+/g, ' ')).toContain(
      `linear-gradient( to bottom, #000 calc(100% - ${blank} - ${fade}), transparent calc(100% - ${blank}) ); animation: somnio-scroll-more-below linear both; animation-timeline: scroll(self);`,
    );
    // The keyframes run over as much of the scroll as they count down, so what is below is always what is left.
    const reach = /animation-range: calc\(100% - (\d+px)\) 100%;/.exec(rule)![1];
    expect(css.replace(/\s+/g, ' ')).toContain(`@keyframes somnio-scroll-more-below { from { ${below}: ${reach}; } to { ${below}: 0px; } }`);
  });
});
