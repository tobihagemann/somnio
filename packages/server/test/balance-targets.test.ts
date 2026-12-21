import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLES } from '@somnio/protocol';
import { BalanceMeasures, bandIssues, chainsFromTheStart } from '../scripts/balance/bands.ts';
import type { Band } from '../scripts/balance/targets.ts';
import { SCENARIOS, expectedRows } from './support/balance.ts';
import { floorIssues, registerBands, registerFloor, roleFileOf } from './support/balanceChecks.ts';

/**
 * What the balance is held to in spring beyond any one role: the rows the committed world calls for,
 * the roles' parity, and the bosses. Each role's floor and bands have a file of their own, and so do
 * the bands of dreamers on paths, which all run beside this one.
 */

const EXPECTED = expectedRows();
const fightsOf = chainsFromTheStart();
const MEASURES = new BalanceMeasures(fightsOf);

/**
 * Whose floor and bands this file holds: what no role owns, and any role whose file is missing, so
 * every row and check runs in some file, whichever role its name ends with.
 */
const OWNERS = [undefined, ...ROLES.filter((role) => !existsSync(new URL(roleFileOf(role), import.meta.url)))];

/** Every row is listed, and nothing else is. */
function rowIssues(expected: readonly string[], listed: readonly string[]): string[] {
  return [
    ...expected.filter((row) => !listed.includes(row)).map((row) => `${row} is not listed`),
    ...listed.filter((row) => !expected.includes(row)).map((row) => `${row} is listed for nothing the world keeps`),
  ];
}

describe('the scenarios', () => {
  it('list every row the committed world calls for, and no other', () => {
    expect(
      rowIssues(
        EXPECTED,
        SCENARIOS.map(({ row }) => row),
      ),
    ).toEqual([]);
  });

  it('name a row taken out of the list', () => {
    const [left, ...listed] = SCENARIOS.map(({ row }) => row);
    expect(rowIssues(EXPECTED, listed)).toEqual([`${left} is not listed`]);
  });
});

describe('the playable floor', () => {
  registerFloor(OWNERS, fightsOf);

  it('names a row below its floor and one left out of the results', () => {
    const floor: Band = { min: 0.8, max: 1, source: 'the owner, 2026-12-17', tested: true };
    const rows = ['Meadow: wisp, fighter', 'Meadow: wisp, healer', 'Meadow: wisp, mystic'];
    const shares = new Map([
      ['Meadow: wisp, fighter', 0.8],
      ['Meadow: wisp, healer', 0.78],
    ]);

    expect(floorIssues(rows, shares, Object.fromEntries(rows.map((row) => [row, floor])))).toEqual([
      'Meadow: wisp, healer: 0.78 of fights won, at least 0.80 asked',
      'Meadow: wisp, mystic was not measured',
    ]);
  });
});

describe("spring's bands", () => {
  registerBands(OWNERS, MEASURES);

  it('name a reading outside its band and one that could not be measured', () => {
    const band: Band = { min: 6, max: 10, source: 'the owner, 2026-12-17', tested: true };
    expect(
      bandIssues([
        { label: 'fighter alone', value: 5.6, band, unit: 'seconds' },
        { label: 'healer alone', value: 10, band, unit: 'seconds' },
        { label: 'mystic alone', value: undefined, band, unit: 'seconds' },
      ]),
    ).toEqual(['fighter alone: 5.6 s, 6.0 s to 10.0 s asked', 'mystic alone was not measured']);
  });
});
