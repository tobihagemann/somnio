import { EDGE_TOLERANCE } from '@somnio/core';
import { boxAt, overlaps } from './bubbleLayout';
import type { ScreenPoint, ScreenRect, ScreenSize } from './bubbleLayout';

/**
 * Where the names of the drops go on the screen, all of them at once, so that each can be read and pressed.
 *
 * Everything is in meters on the screen, `x` right and `y` up. A name goes under its own drop when that
 * place is free. Otherwise it takes the nearest place clear of every other name, leaning toward below. It
 * goes a little further rather than cover a drop's model, since a press on a name is a press on its own
 * drop. A name placed before keeps its place while that is clear of every name and model.
 */

export interface LabelRequest {
  /** The middle of the name in its place under its drop. */
  home: ScreenPoint;
  size: ScreenSize;
  /** How far from `home` it was placed before, or `undefined` for one placed for the first time. */
  held: ScreenPoint | undefined;
}

export interface LabelLayoutInput {
  /** In the order the drops came: each name keeps clear of those before it, and every new one of all placed before. */
  labels: readonly LabelRequest[];
  /** What each drop's model covers of the screen, their own included. */
  models: readonly ScreenRect[];
}

/** The nearest two names come. */
const LABEL_MARGIN = 0.03;
/** What covering a drop's model costs, in meters the name would rather go. */
const MODEL_COVERED = 1.6;
/** How much further a meter up counts than one down, since a name reads as belonging to what stands over it. */
const UP_COST = 2;

/** How far from its `home` each name goes, in the order given. */
export function layoutLabels({ labels, models }: LabelLayoutInput): ScreenPoint[] {
  const placed: ScreenRect[] = [];
  const offsets: ScreenPoint[] = labels.map(() => ({ x: 0, y: 0 }));

  // Both forgive a rounding, since the places tried stand right beside what they keep clear of.
  const clearOfNames = (box: ScreenRect): boolean => placed.every((other) => !overlaps(box, other, LABEL_MARGIN - EDGE_TOLERANCE));
  const modelsUnder = (box: ScreenRect): number => models.filter((model) => overlaps(box, model, -EDGE_TOLERANCE)).length;
  const boxOf = ({ home, size }: LabelRequest, { x, y }: ScreenPoint): ScreenRect => boxAt({ x: home.x + x, y: home.y + y }, size);
  const put = (index: number, offset: ScreenPoint): void => {
    offsets[index] = offset;
    placed.push(boxOf(labels[index]!, offset));
  };

  /** The cheapest place that covers no name, among those in line with the drop or right beside a name or a model. */
  const nearest = (label: LabelRequest): ScreenPoint => {
    const { home, size } = label;
    const across = [0];
    const up = [0];
    const tryBeside = ({ left, right, bottom, top }: ScreenRect, margin: number): void => {
      across.push(left - margin - size.width / 2 - home.x, right + margin + size.width / 2 - home.x);
      up.push(bottom - margin - size.height / 2 - home.y, top + margin + size.height / 2 - home.y);
    };
    for (const name of placed) tryBeside(name, LABEL_MARGIN);
    for (const model of models) tryBeside(model, 0);
    let best: { offset: ScreenPoint; cost: number } | undefined;
    for (const x of across) {
      for (const y of up) {
        const away = Math.abs(x) + (y > 0 ? UP_COST * y : -y);
        if (best !== undefined && away >= best.cost) continue;
        const box = boxOf(label, { x, y });
        if (!clearOfNames(box)) continue;
        const cost = away + MODEL_COVERED * modelsUnder(box);
        if (best === undefined || cost < best.cost) best = { offset: { x, y }, cost };
      }
    }
    // The place right under the lowest name is always among them, and clear.
    return best!.offset;
  };

  const waiting: number[] = [];
  labels.forEach((label, index) => {
    const { held } = label;
    if (held !== undefined && clearOfNames(boxOf(label, held)) && modelsUnder(boxOf(label, held)) === 0) put(index, held);
    else waiting.push(index);
  });
  for (const index of waiting) put(index, nearest(labels[index]!));
  return offsets;
}
