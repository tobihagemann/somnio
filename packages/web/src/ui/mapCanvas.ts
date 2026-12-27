import { element, prefersReducedMotion } from './dom';
import type { Tip } from './hudTooltip';
import { PaintedMap } from './mapPainter';
import type { MapMarks, MapPainter, MapView } from './mapPainter';

/** The least time between two looks at what a map shows, and by how much a frame may come early for one. */
const LOOK_EVERY_MS = 33;
const FRAME_JITTER_MS = 3;

/** The most device px a CSS px is painted with. */
const MAX_PIXEL_RATIO = 3;

/** Positions are compared in this many steps a px, so a body that all but stands paints nothing. */
const STEPS_PER_PIXEL = 4;

/** What a map says under a pointer, and the box on the page its tip stands by. */
export interface MapTip {
  tip: Tip;
  box: { left: number; top: number; width: number; height: number };
}

/** The canvas a map is painted on, again only once something it shows has changed. */
export class MapCanvas {
  readonly node: HTMLCanvasElement;
  private readonly painter: MapPainter;
  private readonly still = prefersReducedMotion();
  private lookedMs = Number.NEGATIVE_INFINITY;
  private shown: string | undefined;
  private last: PaintedMap | undefined;

  constructor(painter: MapPainter, className: string) {
    this.painter = painter;
    this.node = element('canvas', { className });
    this.node.addEventListener('contextrestored', () => painter.drawAnew());
  }

  /** The map as last shown. */
  get painted(): PaintedMap | undefined {
    return this.last;
  }

  /** Whether enough time has passed since `show` for another look at what the map shows. */
  isDue(nowMs: number): boolean {
    return nowMs - this.lookedMs >= LOOK_EVERY_MS - FRAME_JITTER_MS;
  }

  /** Shows the map, whose marks answer a pointer as they are now, and paints it where what it draws changed since it was last painted. */
  show(view: MapView, marks: MapMarks, nowMs: number): void {
    this.lookedMs = nowMs;
    this.last = new PaintedMap(view, marks);
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const pulseMs = this.still || !this.last.dots.some(({ mark }) => mark.look === 'hunter') ? 0 : nowMs;
    const shown = [this.painter.revision, ratio, pulseMs, ...shownOf(this.last)].join();
    if (shown === this.shown) return;
    this.shown = shown;
    this.painter.paint(this.node, ratio, this.last, pulseMs);
  }
}

/** What moves on a map, as short words that change where a painted px does. A dot the map does not reach is none of it. */
function shownOf({ view, marks: { self }, dots }: PaintedMap): (string | number)[] {
  const { spaceId, middle, pixelsPerMeter, width, height } = view;
  const step = (pixels: number): number => Math.round(pixels * STEPS_PER_PIXEL);
  return [
    spaceId,
    step(middle.x * pixelsPerMeter),
    step(middle.z * pixelsPerMeter),
    pixelsPerMeter,
    width,
    height,
    step(self.at.x * pixelsPerMeter),
    step(self.at.z * pixelsPerMeter),
    Math.round(self.facing),
    ...dots.flatMap(({ mark, at }) => [mark.look, step(at.x), step(at.y)]),
  ];
}
