import type { PageRect, PortraitSlot } from '@/scene/portraits';

/** Where a portrait is drawn on the canvas, and the part of that its page or panel shows. */
export interface PortraitPlace {
  slot: PortraitSlot;
  rect: PageRect;
  shown: PageRect;
}

/** How far each hole reaches past its portrait's rim, in pixels, under the ring or the fill round it, so no rim of the layer shows inside. A side where a page or a panel cuts the portrait has no rim. */
const HOLE_REACH = 1;

/**
 * Leaves the portraits open in the layers laid over the canvas they are drawn on: a circle for each, but the
 * rect of the Character window's body. The holes are mask layers in `--portrait-holes`, which a layer that
 * covers the canvas takes out of itself with `mask: linear-gradient(#000 0 0) subtract,
 * var(--portrait-holes)`. A layer that moves would take its holes along, so it stands in a still wrapper that
 * carries the mask.
 */
export class PortraitHoles {
  private readonly roots: readonly HTMLElement[];
  private shown: string | undefined;

  constructor(...roots: readonly HTMLElement[]) {
    this.roots = roots;
  }

  open(places: readonly PortraitPlace[], canvas: PageRect): void {
    const holes = places.filter(({ shown }) => shown.width > 0 && shown.height > 0).map((place) => hole(place, canvas));
    const mask = holes.length === 0 ? 'none' : holes.join(', ');
    if (mask === this.shown) return;
    this.shown = mask;
    for (const root of this.roots) root.style.setProperty('--portrait-holes', mask);
  }
}

function hole({ slot, rect, shown }: PortraitPlace, canvas: PageRect): string {
  const left = shown.left - reach(shown.left - rect.left);
  const top = shown.top - reach(shown.top - rect.top);
  const right = shown.left + shown.width + reach(rect.left + rect.width - shown.left - shown.width);
  const bottom = shown.top + shown.height + reach(rect.top + rect.height - shown.top - shown.height);
  const radius = px(rect.width / 2 + HOLE_REACH);
  const middle = `${px(rect.left + rect.width / 2 - left)} ${px(rect.top + rect.height / 2 - top)}`;
  const image = slot === 'body' ? 'linear-gradient(#000 0 0)' : `radial-gradient(circle at ${middle}, #000 ${radius}, transparent ${radius})`;
  const size = `${px(right - left)} ${px(bottom - top)}`;
  return `${image} ${px(left - canvas.left)} ${px(top - canvas.top)} / ${size} no-repeat`;
}

/** How far a hole reaches past the shown part of its portrait at a side where `cut` pixels of it are cut off. The rects' sums may differ by a rounding. */
function reach(cut: number): number {
  return cut < 0.01 ? HOLE_REACH : 0;
}

function px(pixels: number): string {
  return `${Math.round(pixels * 100) / 100}px`;
}
