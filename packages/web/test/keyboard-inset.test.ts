import { describe, expect, it, onTestFinished } from 'vitest';
import { followKeyboard } from '@/ui/keyboardInset';
import type { KeyboardInset } from '@/ui/keyboardInset';

/** A phone's page on its side, 343 px tall, and the visual viewport over it as the test shapes it. */
const PAGE = 343;

/** What `followKeyboard` tells of each shape the viewport takes. */
function phone(startsAt = PAGE) {
  const viewport = Object.assign(new EventTarget(), { height: startsAt, offsetTop: 0, scale: 1 });
  const before = Object.getOwnPropertyDescriptor(window, 'visualViewport');
  Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
  onTestFinished(() => {
    if (before === undefined) Reflect.deleteProperty(window, 'visualViewport');
    else Object.defineProperty(window, 'visualViewport', before);
  });
  const page = document.createElement('div');
  page.getBoundingClientRect = () => new DOMRect(0, 0, 734, PAGE);
  const told: (KeyboardInset | undefined)[] = [];
  const ends = new AbortController();
  followKeyboard(page, (inset) => told.push(inset), ends.signal);
  const shape = (type: 'resize' | 'scroll', next: Partial<{ height: number; offsetTop: number; scale: number }>) => {
    told.length = 0;
    Object.assign(viewport, next);
    viewport.dispatchEvent(new Event(type));
    return told;
  };
  return { shape, ends };
}

describe("a phone's on-screen keyboard", () => {
  it('is told by what it takes of the foot and leaves in view, and once as it goes', () => {
    const { shape } = phone();
    expect(shape('resize', { height: 157 })).toEqual([{ hiddenFoot: 186, seenHeight: 157 }]);
    expect(shape('resize', { height: 137 })).toEqual([{ hiddenFoot: 206, seenHeight: 137 }]);
    expect(shape('resize', { height: PAGE })).toEqual([undefined]);
    expect(shape('resize', { height: PAGE })).toEqual([]);
  });

  it('counts from 60 px, so what little is left behind once it has gone is no keyboard', () => {
    const { shape } = phone();
    expect(shape('resize', { height: PAGE - 60 })).toEqual([{ hiddenFoot: 60, seenHeight: PAGE - 60 }]);
    expect(shape('resize', { height: PAGE - 59 })).toEqual([undefined]);
    expect(shape('scroll', { height: PAGE - 24, offsetTop: 24 })).toEqual([]);
  });

  it('stays up as the view scrolls over the page, down to its foot and past it', () => {
    const { shape } = phone();
    shape('resize', { height: 157 });
    expect(shape('scroll', { offsetTop: 90 })).toEqual([{ hiddenFoot: 96, seenHeight: 157 }]);
    expect(shape('scroll', { offsetTop: 186 })).toEqual([{ hiddenFoot: 0, seenHeight: 157 }]);
    expect(shape('scroll', { offsetTop: 200 })).toEqual([{ hiddenFoot: 0, seenHeight: 157 }]);
  });

  it('is not told of a page zoomed in, which shows less of itself too', () => {
    const { shape } = phone();
    expect(shape('resize', { height: PAGE / 2, scale: 2 })).toEqual([]);
    expect(shape('resize', { height: 157 / 2, scale: 2, offsetTop: 10 })).toEqual([{ hiddenFoot: PAGE - 10 - 157 / 2, seenHeight: 157 / 2 }]);
  });

  it('is told no more once the page is done with it', () => {
    const { shape, ends } = phone();
    ends.abort();
    expect(shape('resize', { height: 157 })).toEqual([]);
  });
});
