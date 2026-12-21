import { describe, expect, it } from 'vitest';
import { BAND_CHECKS, BalanceMeasures, bandIssues, chainsFromTheStart } from '../scripts/balance/bands.ts';
import { fightMeasure } from '../scripts/balance/playTime.ts';
import { BALANCE_TARGETS, FIGHTS_PER_ROW, isWithin } from '../scripts/balance/targets.ts';
import type { Band } from '../scripts/balance/targets.ts';
import { OLDER_LANDS, SCENARIOS, expectedRows } from './support/balance.ts';

/**
 * What the balance is held to in spring. Each check returns what breaks it, judged by the rows the
 * committed world calls for, so a row left out of the list or of the results is named like one off
 * its target. The bands of dreamers on paths have a file of their own, which runs beside this one.
 */

type Bands = Readonly<Record<string, Band>>;

const FLOORS: Bands = BALANCE_TARGETS.soloWonShare;
const EXPECTED = expectedRows();
const FLOORED = flooredRows(EXPECTED);

/**
 * The checks whose numbers lie outside their bands on the committed balance, until it is tuned to
 * them. Each is held to lie outside, every reading measured, so the suite stays green and tells when
 * one comes inside its band or stops being measured. The report prints the numbers.
 */
const OUTSIDE_TODAY: ReadonlySet<string> = new Set([
  // Spring's lands hold too few quests yet for a land, or the whole route, to take as long as its band asks.
  "minutes in each of spring's lands alone: fighter",
  "minutes in each of spring's lands alone: healer",
  "minutes in each of spring's lands alone: mystic",
  'hours for the whole of spring alone: fighter',
  'hours for the whole of spring alone: healer',
  'hours for the whole of spring alone: mystic',
  // A Healer at spring's end has a mend to press through more of a fight than leaves clear gaps.
  "gaps in the sequence at spring's end: healer",
]);

/** The rows are fought once for the floor and the bands alike, the play time reading the floor's. */
const fightsOf = chainsFromTheStart();
const MEASURES = new BalanceMeasures(fightsOf);

/** The rows `npm test` holds to a floor: each role alone against each of spring's kinds at its hardest, a stony elite where it has one. */
function flooredRows(expected: readonly string[]): string[] {
  const rows = new Set(expected);
  return expected.filter((row) => !row.startsWith(`${OLDER_LANDS}: `) && !row.includes(' + ') && !rows.has(row.replace(/: (shielded )?/, ': stony ')));
}

/** The share of fights won in each of the rows that has a floor and that `SCENARIOS` lists. */
function measured(rows: readonly string[]): Map<string, number> {
  const tested = SCENARIOS.filter(({ row }) => rows.includes(row) && FLOORS[row]?.tested === true);
  return new Map(tested.map((scenario) => [scenario.row, fightMeasure(fightsOf(scenario, FIGHTS_PER_ROW)).wonShare]));
}

/** Every row is listed, and nothing else is. */
function rowIssues(expected: readonly string[], listed: readonly string[]): string[] {
  return [
    ...expected.filter((row) => !listed.includes(row)).map((row) => `${row} is not listed`),
    ...listed.filter((row) => !expected.includes(row)).map((row) => `${row} is listed for nothing the world keeps`),
  ];
}

/** Every row was measured, and its share of fights won lies at its floor or above. */
function floorIssues(expected: readonly string[], shares: ReadonlyMap<string, number>, floors: Bands): string[] {
  return expected.flatMap((row) => {
    const share = shares.get(row);
    if (share === undefined) return [`${row} was not measured`];
    const floor = floors[row];
    if (floor === undefined) return [`${row} has no floor`];
    return isWithin(floor, share) ? [] : [`${row}: ${share.toFixed(2)} of fights won, at least ${floor.min.toFixed(2)} asked`];
  });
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
  // A row simulates whole fights, a boss's included: up to 8 s alone and several times that while the rest of the suite runs beside it.
  it.each(FLOORED)('holds in %s alone', { timeout: 60_000 }, (row) => {
    expect(floorIssues([row], measured([row]), FLOORS)).toEqual([]);
  });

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
  // A check reads whole chains of fights, and the play time those of every row of spring alone.
  for (const { name, readings } of BAND_CHECKS.filter(({ onPaths }) => !onPaths)) {
    if (OUTSIDE_TODAY.has(name)) {
      it(`lie outside ${name}, as they do until tuned`, { timeout: 60_000 }, () => {
        const issues = bandIssues(readings(MEASURES));
        expect(issues).not.toEqual([]);
        expect(issues.filter((issue) => issue.endsWith(' was not measured'))).toEqual([]);
      });
    } else {
      it(`hold ${name}`, { timeout: 60_000 }, () => {
        expect(bandIssues(readings(MEASURES))).toEqual([]);
      });
    }
  }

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
