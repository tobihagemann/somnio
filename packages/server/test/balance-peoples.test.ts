import { describe, expect, it } from 'vitest';
import { PEOPLES, PEOPLE_TRAITS } from '@somnio/core';
import type { People } from '@somnio/core';
import { SPECS } from '@somnio/protocol';
import type { Spec } from '@somnio/protocol';
import { BALANCE_TARGETS, isWithin, offMean } from '../scripts/balance/targets.ts';
import type { Band } from '../scripts/balance/targets.ts';
import { buildOf, simulateEndurance, simulateFight, whileMoved } from './support/balance.ts';
import type { Encounter } from './support/balance.ts';

/**
 * The peoples' parity: no people comes out measurably best for any path. A file of its own beside
 * the other balance files, since its fights take a while and the files then run side by side.
 *
 * Each people fights each seed's fights on the same rolls (`PairedRolls`), so the peoples are
 * compared seed by seed: what parts them is what tells them apart, not each run's luck.
 */

/** The Skeleton Warrior's level, the highest a path is built for. */
const PARITY_LEVEL = 18;
const SKELETON_WARRIOR: Encounter = { kindId: 'skeleton-warrior' };
const STONY_SKELETON_WARRIOR: Encounter = { kindId: 'skeleton-warrior', trait: 'stony' };
const SHIELDED_SKELETON_WARRIOR: Encounter = { kindId: 'skeleton-warrior', trait: 'shielded' };
/** The fights a time to win is the mean of, each from full pools. */
const PARITY_FIGHTS = 10;
/**
 * The most a people's standard error may be, as a share of how far its band reaches from the
 * mean, so that a people inside the band lies there by more than luck.
 */
const MOST_SPREAD = 1 / 3;

/**
 * What each path's time to win alone is measured against: the Skeleton Warrior's elites, whose
 * fights run long enough to tell 5% apart. Most paths drive off an ordinary one within a few
 * swings, each about a tenth of the fight. A Twinblade and a Shieldbearer drive off a shielded one
 * too quickly as well, in about two of its shield's regrowths, so whether the fight ends before the
 * second regrowth turns on when it began, which an Umbra's Light Step moves.
 */
const TIMED: Readonly<Record<Spec, readonly Encounter[]>> = {
  'fighter-tank': [STONY_SKELETON_WARRIOR],
  'fighter-blades': [STONY_SKELETON_WARRIOR],
  'healer-mender': [STONY_SKELETON_WARRIOR, SHIELDED_SKELETON_WARRIOR],
  'healer-warden': [STONY_SKELETON_WARRIOR, SHIELDED_SKELETON_WARRIOR],
  'mystic-shadow': [STONY_SKELETON_WARRIOR, SHIELDED_SKELETON_WARRIOR],
  'mystic-summoner': [STONY_SKELETON_WARRIOR, SHIELDED_SKELETON_WARRIOR],
};

/**
 * What each path's endurance alone is measured against, and over how many runs: the Skeleton
 * Warrior's shielded elite for a Twinblade and its stony elite for a Nightweaver, either of whom
 * outlasts thirty Skeleton Warriors as often as not. A run is the costliest measure here, so each
 * path has as few as keep every people's standard error within `MOST_SPREAD` of the band. A Healer
 * of either path, a Shieldbearer, and a Shadecaller are left out, since no nightmare built runs them
 * low alone: a Healer outlasts thirty stony Skeleton Warriors, and a Shieldbearer and a Shadecaller
 * do in some runs, which then tell nothing.
 */
const ENDURANCE: Readonly<Partial<Record<Spec, { encounter: Encounter; runs: number }>>> = {
  'fighter-blades': { encounter: SHIELDED_SKELETON_WARRIOR, runs: 24 },
  'mystic-shadow': { encounter: STONY_SKELETON_WARRIOR, runs: 20 },
};

/** Each people's measure of each seed, `undefined` for a seed that tells nothing. */
type Runs = Readonly<Record<People, readonly (number | undefined)[]>>;

function byPeople(measure: (people: People) => readonly (number | undefined)[]): Runs {
  return Object.fromEntries(PEOPLES.map((people) => [people, measure(people)])) as Record<People, readonly (number | undefined)[]>;
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** The seconds of each fight a lone dreamer of the path and the people won, `undefined` for one they did not. */
function timesToWin(spec: Spec, people: People, encounter: Encounter): (number | undefined)[] {
  return Array.from({ length: PARITY_FIGHTS }, (_, fight) => {
    const { outcome, seconds } = simulateFight({ encounter, party: [buildOf(spec, PARITY_LEVEL, people)], seed: fight + 1 });
    return outcome === 'won' ? seconds : undefined;
  });
}

/**
 * How many nightmares a lone dreamer of the path and the people drives off before they fall, run by
 * run, the one they fall to counted by the share of its health they took. Nothing once a run
 * outlasts them all, which tells nothing.
 */
function endurances(spec: Spec, people: People, encounter: Encounter, runs: number): number[] {
  const results = Array.from({ length: runs }, (_, run) => simulateEndurance({ party: [buildOf(spec, PARITY_LEVEL, people)], encounter, seed: run + 1 }));
  return results.every(({ outcome }) => outcome === 'fell') ? results.map(({ drivenOff, partway }) => drivenOff + partway) : [];
}

/**
 * Each people measured, its distance from the four peoples' mean within the band, and the standard
 * error of that distance within `MOST_SPREAD` of the band. Only the seeds every people measured
 * count, so each is compared on the same fights.
 */
function parityIssues(label: string, runs: Runs, band: Band): string[] {
  const unmeasured = PEOPLES.filter((people) => runs[people].every((run) => run === undefined));
  if (unmeasured.length > 0) return unmeasured.map((people) => `${label}, ${people}: nothing to measure`);
  const seeds = runs[PEOPLES[0]].flatMap((_, seed) => (PEOPLES.every((people) => runs[people][seed] !== undefined) ? [seed] : []));
  const measured = PEOPLES.map((people) => seeds.map((seed) => runs[people][seed]!));
  const off = offMean(measured.map(mean));
  const errors = standardErrors(measured);
  const mostError = (MOST_SPREAD * (band.max - band.min)) / 2;
  return PEOPLES.flatMap((people, index) => [
    ...(isWithin(band, off[index]) ? [] : [`${label}, ${people}: ${percentOff(off[index]!)} from the peoples' mean, within ${percentOff(band.max)} asked`]),
    ...(errors[index]! <= mostError ? [] : [`${label}, ${people}: a standard error of ${percentOff(errors[index]!)}, within ${percentOff(mostError)} asked`]),
  ]);
}

/** The standard error of each set's distance from the sets' mean, as a share of that mean, from the seeds' differences: each set's measure of a seed less the sets' mean of it. */
function standardErrors(sets: readonly (readonly number[])[]): number[] {
  const seeds = sets[0]!.map((_, seed) => mean(sets.map((set) => set[seed]!)));
  const whole = mean(seeds);
  return sets.map((set) => {
    const differences = set.map((value, seed) => value - seeds[seed]!);
    const average = mean(differences);
    const variance = differences.reduce((sum, difference) => sum + (difference - average) ** 2, 0) / (differences.length - 1);
    return Math.sqrt(variance / differences.length) / whole;
  });
}

function percentOff(share: number): string {
  return `${(share * 100).toFixed(1)}%`;
}

function encounterName({ kindId, trait }: Encounter): string {
  return `${trait === undefined ? '' : `${trait} `}${kindId}`;
}

describe("the peoples' parity", () => {
  const timed = SPECS.flatMap((spec) =>
    TIMED[spec].map((encounter): [string, Spec, Encounter] => [`${spec} against the ${encounterName(encounter)}`, spec, encounter]),
  );
  const outlasted = SPECS.flatMap((spec) => {
    const measured = ENDURANCE[spec];
    return measured === undefined ? [] : [[`${spec} against ${encounterName(measured.encounter)}s`, spec, measured] as const];
  });

  // Each simulates whole fights for each of four peoples, several times as long while the rest of the suite runs beside it.
  it.each(timed)('holds in time to win alone: %s', { timeout: 30_000 }, (label, spec, encounter) => {
    expect(
      parityIssues(
        `time to win, ${label}`,
        byPeople((people) => timesToWin(spec, people, encounter)),
        BALANCE_TARGETS.peopleTimeToWin,
      ),
    ).toEqual([]);
  });

  it.each(outlasted)('holds in endurance alone: %s', { timeout: 90_000 }, (label, spec, { encounter, runs }) => {
    expect(
      parityIssues(
        `endurance, ${label}`,
        byPeople((people) => endurances(spec, people, encounter, runs)),
        BALANCE_TARGETS.peopleEndurance,
      ),
    ).toEqual([]);
  });

  it('fails in time to win alone: fighter-blades against the skeleton-warrior, with the Umbrae swinging 30% sooner', () => {
    const issues = whileMoved([[PEOPLE_TRAITS.umbrae.leans, { swingSpeed: 30 }]], () =>
      parityIssues(
        'time to win, fighter-blades against the skeleton-warrior',
        byPeople((people) => timesToWin('fighter-blades', people, SKELETON_WARRIOR)),
        BALANCE_TARGETS.peopleTimeToWin,
      ),
    );
    expect(issues).toContainEqual(expect.stringMatching(/^time to win, fighter-blades against the skeleton-warrior, umbrae: -[\d.]+% from the peoples' mean/));
  });

  it('fails in endurance alone: fighter-blades against skeleton-warriors, with the Sopors given 60 Health more', { timeout: 90_000 }, () => {
    const { leans } = PEOPLE_TRAITS.sopors;
    const { encounter, runs } = ENDURANCE['fighter-blades']!;
    const issues = whileMoved([[leans, { healthMax: (leans.healthMax ?? 0) + 60 }]], () =>
      parityIssues(
        'endurance, fighter-blades against skeleton-warriors',
        byPeople((people) => endurances('fighter-blades', people, encounter, runs)),
        BALANCE_TARGETS.peopleEndurance,
      ),
    );
    expect(issues).toContainEqual(expect.stringMatching(/^endurance, fighter-blades against skeleton-warriors, sopors: [\d.]+% from the peoples' mean/));
  });

  it('names a people too far from the mean, one measured too loosely, and one that could not be measured', () => {
    const band = BALANCE_TARGETS.peopleTimeToWin;
    expect(parityIssues('time to win', { vigils: [10, 10], sopors: [11, 11], umbrae: [10, 10], lumina: [10, 10] }, band)).toEqual([
      "time to win, sopors: 7.3% from the peoples' mean, within 5.0% asked",
    ]);
    expect(parityIssues('time to win', { vigils: [10, 10], sopors: [9.6, 10.4], umbrae: [10, 10], lumina: [10, 10] }, band)).toEqual([
      'time to win, sopors: a standard error of 3.0%, within 1.7% asked',
    ]);
    expect(parityIssues('time to win', { vigils: [10, 9, 10], sopors: [10, undefined, 10], umbrae: [10, 12, 10], lumina: [10, 9, 10] }, band)).toEqual([]);
    expect(parityIssues('time to win', { vigils: [10], sopors: [10], umbrae: [10], lumina: [undefined] }, band)).toEqual([
      'time to win, lumina: nothing to measure',
    ]);
  });
});
