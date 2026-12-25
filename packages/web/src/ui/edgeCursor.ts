import { CURSOR_PICTURES, CURSOR_SIZE, HOTSPOTS } from './cursors';
import type { CursorShape } from './cursors';
import { element, setHidden } from './dom';

/** How much further in than the browser needs the page takes over, so a quick mouse meets no gap between the two. */
const MARGIN = 6;
/** How far the open hand and the fist reach before their hotspot, the farthest of all shapes. */
const GRIP = 28;

/**
 * Draws the gauntlet along the window's edges. A browser shows a cursor's picture only where all of it
 * lies inside the page, and its own arrow elsewhere, and the gauntlet reaches down and to the right of
 * the point it points at. So within a picture's width of an edge the page hides the cursor and draws
 * the same picture at the same place, cut off by the window. The shape is the one the element under
 * the mouse asks for, by the `--cursor` its style sets (`hud.css`). A field to type in keeps the
 * browser's text cursor, which is small.
 */
export class EdgeCursor {
  readonly root: HTMLImageElement;
  private shown = '';
  private at: { x: number; y: number } | undefined;
  private under: EventTarget | null = null;

  constructor(signal: AbortSignal) {
    this.root = element('img', { className: 'edge-cursor hidden', attributes: { alt: '', 'aria-hidden': 'true', width: CURSOR_SIZE, height: CURSOR_SIZE } });
    const options = { capture: true, signal };
    const follow = (event: PointerEvent): void => {
      this.at = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : undefined;
      this.under = event.target;
      this.draw();
    };
    for (const type of ['pointermove', 'pointerover', 'pointerdown', 'pointerup'] as const) document.addEventListener(type, follow, options);
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        this.at = undefined;
        this.draw();
      },
      { signal },
    );
  }

  /** Draws the cursor where the mouse is, or hides it. Each frame as well, since what lies under a resting mouse and what a press does there change. */
  draw(): void {
    const { at, under } = this;
    const near = at !== undefined && nearEdge(at.x, at.y);
    const shape = near && under instanceof Element ? shapeOf(under) : undefined;
    setHidden(this.root, shape === undefined);
    document.documentElement.classList.toggle('cursor-drawn', shape !== undefined);
    if (at === undefined || shape === undefined) return;
    if (this.shown !== shape) {
      this.shown = shape;
      this.root.srcset = CURSOR_PICTURES[shape];
    }
    const [hotX, hotY] = HOTSPOTS[shape];
    this.root.style.transform = `translate(${at.x - hotX}px, ${at.y - hotY}px)`;
  }
}

/** Whether some shape held at the point could reach past the window: the farthest any does before its hotspot, or after it. */
function nearEdge(x: number, y: number): boolean {
  const before = GRIP + MARGIN;
  const after = CURSOR_SIZE + MARGIN;
  return x < before || y < before || x + after > window.innerWidth || y + after > window.innerHeight;
}

function shapeOf(under: Element): CursorShape | undefined {
  const name = getComputedStyle(under).getPropertyValue('--cursor').trim();
  return Object.hasOwn(CURSOR_PICTURES, name) ? (name as CursorShape) : undefined;
}
