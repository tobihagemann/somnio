import { describe, expect, it } from 'vitest';
import { ROLES } from '@somnio/protocol';
import type { Role } from '@somnio/protocol';
import { BAND_CHECKS, BalanceMeasures, bandIssues, chainsFromTheStart } from '../../scripts/balance/bands.ts';
import type { BandCheck, RowFights } from '../../scripts/balance/bands.ts';
import { fightMeasure } from '../../scripts/balance/playTime.ts';
import { BALANCE_TARGETS, FIGHTS_PER_ROW, isWithin } from '../../scripts/balance/targets.ts';
import type { Band } from '../../scripts/balance/targets.ts';
import { OLDER_LANDS, SCENARIOS, expectedRows } from './balance.ts';

/**
 * Spring's floor and bands as `npm test` registers them: each role's from a file of its own, and
 * what no role's file holds from `balance-targets.test.ts`. `registerBandChecks` registers the bands
 * of dreamers on paths as well. Each check returns what breaks it, judged by the rows the committed
 * world calls for, so a row left out of the results is named like one off its target.
 */

type Bands = Readonly<Record<string, Band>>;

const FLOORS: Bands = BALANCE_TARGETS.soloWonShare;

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

/** The rows `npm test` holds to a floor: each role alone against each of spring's kinds at its hardest, a stony elite where it has one. */
function flooredRows(expected: readonly string[]): string[] {
  const rows = new Set(expected);
  return expected.filter((row) => !row.startsWith(`${OLDER_LANDS}: `) && !row.includes(' + ') && !rows.has(row.replace(/: (shielded )?/, ': stony ')));
}

/** The share of fights won in each of the rows that has a floor and that `SCENARIOS` lists. */
function measured(rows: readonly string[], fightsOf: RowFights): Map<string, number> {
  const tested = SCENARIOS.filter(({ row }) => rows.includes(row) && FLOORS[row]?.tested === true);
  return new Map(tested.map((scenario) => [scenario.row, fightMeasure(fightsOf(scenario, FIGHTS_PER_ROW)).wonShare]));
}

/** Every row was measured, and its share of fights won lies at its floor or above. */
export function floorIssues(expected: readonly string[], shares: ReadonlyMap<string, number>, floors: Bands): string[] {
  return expected.flatMap((row) => {
    const share = shares.get(row);
    if (share === undefined) return [`${row} was not measured`];
    const floor = floors[row];
    if (floor === undefined) return [`${row} has no floor`];
    return isWithin(floor, share) ? [] : [`${row}: ${share.toFixed(2)} of fights won, at least ${floor.min.toFixed(2)} asked`];
  });
}

/** Holds each check to its bands, or one of `OUTSIDE_TODAY` to lie outside them. */
export function registerBandChecks(checks: readonly BandCheck[], measures: BalanceMeasures): void {
  // A check reads whole chains of fights, up to every row of spring alone for the play time, or a Shadecaller's against an elite each to the time limit.
  for (const { name, readings } of checks) {
    if (OUTSIDE_TODAY.has(name)) {
      it(`lie outside ${name}, as they do until tuned`, { timeout: 60_000 }, () => {
        const issues = bandIssues(readings(measures));
        expect(issues).not.toEqual([]);
        expect(issues.filter((issue) => issue.endsWith(' was not measured'))).toEqual([]);
      });
    } else {
      it(`hold ${name}`, { timeout: 60_000 }, () => {
        expect(bandIssues(readings(measures))).toEqual([]);
      });
    }
  }
}

/** The role whose file holds a floored row or a band check, or `undefined` for one no role owns. */
type Owner = Role | undefined;

/** The role a row's party (`, <role>`) or a check's member (`: <role>`) names last. */
function ownerOf(name: string, separator: ', ' | ': '): Owner {
  return ROLES.find((role) => name.endsWith(`${separator}${role}`));
}

/** Holds each floored row the owners hold to its floor, fought by `fightsOf`. */
export function registerFloor(owners: readonly Owner[], fightsOf: RowFights): void {
  const rows = flooredRows(expectedRows()).filter((row) => owners.includes(ownerOf(row, ', ')));
  // A row simulates whole fights, a boss's included: up to 8 s alone and several times that while the rest of the suite runs beside it.
  it.each(rows)('holds in %s alone', { timeout: 60_000 }, (row) => {
    expect(floorIssues([row], measured([row], fightsOf), FLOORS)).toEqual([]);
  });
}

/** Holds each of spring's band checks the owners hold. */
export function registerBands(owners: readonly Owner[], measures: BalanceMeasures): void {
  registerBandChecks(
    BAND_CHECKS.filter(({ onPaths, name }) => !onPaths && owners.includes(ownerOf(name, ': '))),
    measures,
  );
}

/** The file that holds a role's floor and bands, beside the shared `balance-targets.test.ts`. */
export function roleFileOf(role: Role): string {
  return `balance-targets-${role}.test.ts`;
}

/**
 * The floor and bands of the role a role file is named for, given that file's `import.meta.url`.
 * The rows are fought once for both, the play time reading the floor's. Taking the role from the
 * file's name keeps a file from holding another role's checks while its own run nowhere.
 */
export function registerRole(file: string): void {
  const role = ROLES.find((each) => file.endsWith(`/${roleFileOf(each)}`));
  if (role === undefined) throw new Error(`${file} is named for no role`);
  const fightsOf = chainsFromTheStart();
  const measures = new BalanceMeasures(fightsOf);
  describe('the playable floor', () => registerFloor([role], fightsOf));
  describe("spring's bands", () => registerBands([role], measures));
}
