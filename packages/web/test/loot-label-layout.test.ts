import { describe, expect, it } from 'vitest';
import { boxAt, overlaps } from '@/scene/bubbleLayout';
import type { ScreenPoint, ScreenRect } from '@/scene/bubbleLayout';
import { layoutLabels } from '@/scene/lootLabelLayout';
import type { LabelRequest } from '@/scene/lootLabelLayout';

const SIZE = { width: 1.6, height: 0.36 };

/** A name whose drop lies at a point of the screen, its model 0.3 m across, and the name under it. */
function drop(x: number, y: number, held?: ScreenPoint): { label: LabelRequest; model: ScreenRect } {
  return { label: { home: { x, y: y - 0.45 }, size: SIZE, held }, model: boxAt({ x, y }, { width: 0.3, height: 0.3 }) };
}

function layout(drops: ReturnType<typeof drop>[]): { offsets: ScreenPoint[]; boxes: ScreenRect[] } {
  const labels = drops.map(({ label }) => label);
  const offsets = layoutLabels({ labels, models: drops.map(({ model }) => model) });
  return { offsets, boxes: labels.map(({ home, size }, index) => boxAt({ x: home.x + offsets[index]!.x, y: home.y + offsets[index]!.y }, size)) };
}

const STAYS = { x: 0, y: 0 };

describe('the names of drops', () => {
  it('leaves each under its own drop where they have the room', () => {
    expect(layout([drop(0, 0), drop(2, 0), drop(0, 2)]).offsets).toEqual([STAYS, STAYS, STAYS]);
  });

  it('keeps every name clear of every other, for drops lying as close as they like', () => {
    const covered: string[] = [];
    for (const [heap, step] of Object.entries({ 'on one spot': 0, 'a hand apart': 0.1, 'as a boss leaves them': 0.7 })) {
      const { boxes } = layout(Array.from({ length: 16 }, (_, index) => drop((index % 4) * step, Math.floor(index / 4) * step)));
      boxes.forEach((box, index) => boxes.slice(index + 1).forEach((other) => overlaps(box, other, 0) && covered.push(heap)));
    }
    expect(covered).toEqual([]);
  });

  it("moves a name off another drop's model, which a press there is for", () => {
    const { offsets, boxes } = layout([drop(0, 0), drop(0.9, -0.45)]);
    expect(offsets[1]).toEqual(STAYS);
    expect(offsets[0]).not.toEqual(STAYS);
    expect(overlaps(boxes[0]!, drop(0.9, -0.45).model, 0)).toBe(false);
  });

  it('holds a name where it was placed as the one it made room for goes, and gives a new one what room is left', () => {
    const [, moved] = layout([drop(0, 0), drop(0.2, 0.1)]).offsets;
    expect(moved).not.toEqual(STAYS);
    expect(layout([drop(0.2, 0.1, moved)]).offsets).toEqual([moved]);
    // A drop that came first but is drawn only now makes way for the name standing there.
    const { offsets } = layout([drop(0, 0), drop(0.2, 0.1, STAYS)]);
    expect(offsets[1]).toEqual(STAYS);
    expect(offsets[0]).not.toEqual(STAYS);
  });

  it('finds a name a place right beside another, whichever way the numbers round', () => {
    // The x, the y, and the width of two names. Compared with no tolerance, the second has no place left.
    const pairs = [
      [0.091, 0.058, 1.341, 0.238, 0.099, 1.347],
      [0.028, 0.117, 1.86, 0.355, 0.132, 1.008],
      [0.095, 0.25, 1.216, 0.388, 0.077, 1.395],
      [0.012, 0.109, 1.189, 0.105, 0.157, 1.195],
    ] as const;
    for (const [x, y, width, otherX, otherY, otherWidth] of pairs) {
      const labels = [
        { home: { x, y }, size: { width, height: 0.368 }, held: undefined },
        { home: { x: otherX, y: otherY }, size: { width: otherWidth, height: 0.368 }, held: undefined },
      ];
      expect(layoutLabels({ labels, models: [] })[1]).not.toEqual(STAYS);
    }
  });
});
