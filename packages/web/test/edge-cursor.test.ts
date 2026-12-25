import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOTSPOTS } from '@/ui/cursors';
import { element, isHidden } from '@/ui/dom';
import { EdgeCursor } from '@/ui/edgeCursor';
import { WEB_ROOT } from './helpers/paths';

describe('the cursor along the edges of the window', () => {
  let page: HTMLElement;
  let cursor: EdgeCursor;
  let shape: string;
  const life = { current: new AbortController() };

  beforeEach(() => {
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1000);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(600);
    shape = 'point';
    vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({ getPropertyValue: () => ` ${shape}` }) as unknown as CSSStyleDeclaration);
    life.current = new AbortController();
    page = element('div');
    document.body.append(page);
    cursor = new EdgeCursor(life.current.signal);
  });

  afterEach(() => {
    life.current.abort();
    page.remove();
    document.documentElement.classList.remove('cursor-drawn');
    vi.restoreAllMocks();
  });

  const move = (clientX: number, clientY: number, pointerType = 'mouse'): boolean =>
    page.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX, clientY, pointerType }));
  /** Where the page draws the cursor, or `undefined` while it leaves that to the browser. */
  const drawn = (): string | undefined => {
    expect(document.documentElement.classList.contains('cursor-drawn')).toBe(!isHidden(cursor.root));
    return isHidden(cursor.root) ? undefined : cursor.root.style.transform;
  };

  it('is drawn by the page where its picture would reach past the window, and by the browser elsewhere', () => {
    move(500, 300);
    expect(drawn()).toBeUndefined();
    // The last place the browser shows the 48 px picture, 3 px of it before the pointer, is 955.
    move(956, 300);
    expect(drawn()).toBe('translate(953px, 297px)');
    move(500, 590);
    expect(drawn()).toBe('translate(497px, 587px)');
    move(2, 300);
    expect(drawn()).toBe('translate(-1px, 297px)');
    move(500, 300);
    expect(drawn()).toBeUndefined();
  });

  it('takes the shape of what lies under it, and of what changes there under a resting mouse', () => {
    move(990, 300);
    expect(cursor.root.srcset).toContain('/point.png');
    shape = 'fist';
    cursor.draw();
    expect(cursor.root.srcset).toContain('/fist.png');
    expect(drawn()).toBe('translate(964px, 272px)');
  });

  it('leaves a field its text cursor, a finger none, and the browser its own once the mouse has left the page', () => {
    shape = 'text';
    move(990, 300);
    expect(drawn()).toBeUndefined();
    shape = 'point';
    move(990, 300, 'touch');
    expect(drawn()).toBeUndefined();
    move(990, 300);
    expect(drawn()).toBeDefined();
    document.documentElement.dispatchEvent(new PointerEvent('pointerleave'));
    expect(drawn()).toBeUndefined();
  });

  it('points at the same point of each picture as the browser does', () => {
    const css = readFileSync(resolve(WEB_ROOT, 'src/ui/hud.css'), 'utf8');
    for (const [name, [x, y]] of Object.entries(HOTSPOTS)) {
      expect(css, name).toContain(`url('/assets/UI/Cursors/${name}-2x.png') 2x) ${x} ${y},`);
      expect(css, name).toContain(`--cursor: ${name};`);
    }
  });
});
