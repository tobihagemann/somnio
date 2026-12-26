import { describe, expect, it } from 'vitest';
import { wholeRows } from '@/ui/wholeRows';
import type { TextRow } from '@/ui/wholeRows';

/** Rows of text 14 px high, 16 px apart, the first 1 px down, with 8 px more before each row of `after`. */
function rowsOf(count: number, after: readonly number[] = []): TextRow[] {
  let top = 1;
  return Array.from({ length: count }, (_, index) => {
    if (after.includes(index)) top += 8;
    const row = { top, bottom: top + 14 };
    top += 16;
    return row;
  });
}

describe('the rows a list too short for all of them shows', () => {
  it('ends under the last row that fits whole', () => {
    expect(wholeRows(rowsOf(4), 0, 37)).toEqual({ from: 0, height: 31 });
    expect(wholeRows(rowsOf(4), 0, 31)).toEqual({ from: 0, height: 31 });
    // A quest's title stands further down than a line, and a room that ends in the gap before it is no cut.
    expect(wholeRows(rowsOf(4, [2]), 0, 52)).toEqual({ from: 0, height: 31 });
  });

  it('starts at a whole row once scrolled, the nearest, and shows the last whole at its end', () => {
    expect(wholeRows(rowsOf(6), 14, 37)).toEqual({ from: 17, height: 30 });
    expect(wholeRows(rowsOf(6), 6, 37)).toEqual({ from: 0, height: 31 });
    const { from, height } = wholeRows(rowsOf(6), 58, 37);
    expect([from, from + height]).toEqual([65, 95]);
  });

  it('counts pieces of text side by side as one row, the lower deciding', () => {
    const rows = [...rowsOf(2), { top: 16, bottom: 33 }];
    expect(wholeRows(rows, 0, 32)).toEqual({ from: 0, height: 15 });
    expect(wholeRows([...rows, { top: 36, bottom: 50 }], 0, 40)).toEqual({ from: 0, height: 33 });
  });

  it('leaves a room no row fits as it is', () => {
    expect(wholeRows(rowsOf(3), 5, 9)).toEqual({ from: 5, height: 9 });
  });
});
