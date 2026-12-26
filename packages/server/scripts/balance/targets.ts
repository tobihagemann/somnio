import { OLDER_LANDS, SCENARIOS } from '../../test/support/balance.ts';
import type { Scenario } from '../../test/support/balance.ts';

/** What the balance is held to. */

/** Where a measured number has to lie, ends included. */
export interface Band {
  min: number;
  max: number;
  source: 'Docs/WORLD.md' | 'the owner, 2026-12-17' | 'the owner, 2026-12-25' | "summer's cast, 2026-12-22";
  /** Whether `npm test` holds the number to it. The report marks a number outside any band. */
  tested: boolean;
}

/**
 * How many fights a row is measured by. The standard error of a share won is then under 6 points
 * from the 80% line up, less than a third of the 20 points between the line and a row always won.
 */
export const FIGHTS_PER_ROW = 50;

/**
 * How many fights a row is measured by where only its times are read: a time to win, or a share of
 * a fight's time. Over five seeds, each reading of so many fights a row spread by less than a third
 * of its band's reach.
 */
export const TIMING_FIGHTS = 10;

/** The share of its solo fights each role has to win against whatever the seasons' lands keep. */
const PLAYABLE_SHARE = 0.8;
const OWNER: Band['source'] = 'the owner, 2026-12-17';
const BOSS_PARTIES: Band['source'] = 'the owner, 2026-12-25';
/** The figures the named elites were drafted with. */
const SUMMER_CAST: Band['source'] = "summer's cast, 2026-12-22";
const MARGIN_STANDARD_ERRORS = 2;

/**
 * The shares of solo fights won in spring on 2026-12-18, with spring's six talent points spent,
 * over 500 fights a row, and over 3,000 for a row under 97%. A row left out won every one: the
 * Healer wins every fight of spring.
 */
const BASELINE_SHARES: Readonly<Record<string, number>> = {
  'Orchards: stony orchard-crow, fighter': 0.91,
  'Orchards: shielded orchard-crow, fighter': 0.98,
  'Orchards: stony orchard-crow, mystic': 0.99,
  'ThawRivers: stony melt-newt, fighter': 0.88,
  'ThawRivers: stony melt-newt, mystic': 0.98,
  'ThawRivers: stony mud-toad, fighter': 0.92,
  'TrollVillage: stony moss-troll, fighter': 0.99,
  'Jungle: stony plume-warden, fighter': 0.93,
  'Jungle: stony plume-warden, mystic': 0.93,
  'Jungle: stony strangler-vine, fighter': 0.96,
  'VersHeart: stony bloom-thrall, fighter': 0.96,
  'VersHeart: ver, fighter': 0.99,
};

/** The lands the minutes a land is held to leave out: Ver's Heart holds Ver's quest alone, so its minutes are her fight's. */
export const UNTIMED_LANDS: ReadonlySet<string> = new Set(['VersHeart']);

const SEASONS_SOLO = SCENARIOS.filter(({ land, party }) => land !== OLDER_LANDS && party.length === 1);

/** Each number the balance is held to, with its band. */
export const BALANCE_TARGETS = {
  /** The minutes a lone dreamer spends in each of spring's lands. */
  landMinutes: { min: 20, max: 40, source: 'Docs/WORLD.md', tested: true },
  /** The hours of a lone dreamer's whole route through spring. */
  springHours: { min: 3, max: 5, source: 'Docs/WORLD.md', tested: true },
  /** A lone dreamer's level at the end of spring, a fraction for the way to the next. */
  springLevel: { min: 6.5, max: 8, source: OWNER, tested: true },
  /** How many levels from the level of a land's fights a lone dreamer reaches it at. */
  arrivalLevels: { min: -1, max: 1, source: OWNER, tested: true },
  /** The share of fights a lone dreamer wins against each nightmare they have to drive off: in each of spring's lands, and on a path at its level. */
  wonAlone: { min: PLAYABLE_SHARE, max: 1, source: OWNER, tested: true },
  /**
   * The median seconds a lone dreamer of each role takes to win against the ordinary nightmares of the seasons'
   * lands below `SPEC_LEVEL` and against spring's elites, each of its level: quick fights for a Fighter, slow
   * ones for a Healer.
   */
  timeToWin: {
    fighter: { nightmare: { min: 6, max: 10, source: OWNER, tested: true }, elite: { min: 30, max: 50, source: OWNER, tested: true } },
    healer: { nightmare: { min: 12, max: 20, source: OWNER, tested: true }, elite: { min: 50, max: 80, source: OWNER, tested: true } },
    mystic: { nightmare: { min: 8, max: 15, source: OWNER, tested: true }, elite: { min: 40, max: 70, source: OWNER, tested: true } },
  },
  /** The median seconds a named elite of its level takes a lone dreamer before their path, as summer's cast was drafted. */
  namedTimeToWin: {
    fighter: { min: 15, max: 30, source: SUMMER_CAST, tested: true },
    healer: { min: 60, max: 100, source: SUMMER_CAST, tested: true },
    mystic: { min: 60, max: 100, source: SUMMER_CAST, tested: true },
  },
  /** The median seconds a boss takes a dreamer alone, of any role or path. */
  bossAlone: { min: 120, max: 240, source: OWNER, tested: true },
  /**
   * The seconds a boss takes three dreamers of its level who heed its warnings, about two minutes: the
   * median over every party of one of each role, each on any path of its own.
   */
  bossTogether: { min: 105, max: 150, source: BOSS_PARTIES, tested: true },
  /** The median seconds a boss takes any one party of three or more, whose paths harm it faster or slower. */
  bossParty: { min: 85, max: 175, source: BOSS_PARTIES, tested: true },
  /** The seconds it takes three in the whole set of its tier, the median over their parties: about a minute and a half at the least. */
  bossTogetherInSet: { min: 85, max: 150, source: BOSS_PARTIES, tested: true },
  /** The share of fights a party of three or more may win who ignore a boss's warnings, over all its parties. */
  bossIgnored: { min: 0, max: 0.4, source: BOSS_PARTIES, tested: true },
  /** How far a lone dreamer of each role may lie from the three roles' mean in a fight and its rest together, so that no role levels much slower. */
  fightAndRest: { min: -0.25, max: 0.25, source: OWNER, tested: true },
  /** How far each path that deals harm may lie from their mean in the time to drive off one of each kind of its levels. */
  damagePaths: { min: -0.1, max: 0.1, source: OWNER, tested: true },
  /** The share of a fight a path's sequence, played perfectly at the highest level built, has an ability ready to press. Provisional. */
  readyAtTop: { min: 0.9, max: 1, source: OWNER, tested: true },
  /** How many times the harm or healing of slot 1 with an ability now and then the sequence gives. Provisional. */
  sequenceGain: { min: 1.25, max: 1.45, source: OWNER, tested: true },
  /** The share of a fight a role's sequence at spring's end has an ability that harms or heals ready, which leaves clear gaps. Provisional. */
  readyAtSpringsEnd: { min: 0, max: 0.75, source: OWNER, tested: true },
  /** The share of a fight's time a path is short of Balance for its swing or stumbling at the highest level built. Provisional. */
  offBalanceAtTop: { min: 0, max: 0.05, source: OWNER, tested: true },
  /** The experience an hour of mending a dreamer who holds a nightmare but never strikes it, as a share of that of driving nightmares off alone. */
  mendingExperience: { min: 0, max: 1, source: OWNER, tested: true },
  /**
   * The share of fights won by each role, or each path, alone in the seasons' lands, by row. Each row has a
   * floor of its own, since a boss or an elite nobody can drive off would hardly lower the share of a whole
   * land.
   */
  soloWonShare: Object.fromEntries(SEASONS_SOLO.map((scenario) => [scenario.row, floorOf(scenario)])),
  /** How far a lone dreamer of each people, on each path, may lie from the four peoples' mean in time to win. */
  peopleTimeToWin: { min: -0.05, max: 0.05, source: 'the owner, 2026-12-17', tested: true },
  /** How far a lone dreamer of each people, on each path, may lie from the four peoples' mean in how many nightmares they outlast without rest. */
  peopleEndurance: { min: -0.1, max: 0.1, source: 'the owner, 2026-12-17', tested: true },
} as const satisfies Record<string, Band | Readonly<Record<string, Band | Readonly<Record<string, Band>>>>>;

function floorOf(scenario: Scenario): Band {
  const baseline = BASELINE_SHARES[scenario.row] ?? 1;
  return { min: Math.min(PLAYABLE_SHARE, lowerBound(baseline, FIGHTS_PER_ROW)), max: 1, source: 'the owner, 2026-12-17', tested: isHardest(scenario) };
}

/** The lower end of the Wilson interval of a share over so many fights, which unlike the plain standard error keeps its width at 0 and 1. */
function lowerBound(share: number, fights: number): number {
  const spread = MARGIN_STANDARD_ERRORS ** 2 / fights;
  const middle = share + spread / 2;
  const margin = MARGIN_STANDARD_ERRORS * Math.sqrt((share * (1 - share)) / fights + spread / (4 * fights));
  return (middle - margin) / (1 + spread);
}

/**
 * Whether the row holds its kind at its hardest: a stony elite where the kind has one. The easier
 * ones are won at least as often, and would take the tests too long.
 */
function isHardest({ encounter: { kindId, trait } }: Scenario): boolean {
  return trait === 'stony' || !SEASONS_SOLO.some(({ encounter }) => encounter.kindId === kindId && encounter.trait === 'stony');
}

/** Each value's distance from the mean of them all, as a share of that mean: the one comparison every parity band reads. */
export function offMean(values: readonly number[]): number[] {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.map((value) => (value - mean) / mean);
}

/** Whether a measured number lies in its band. One that could not be measured does not. */
export function isWithin({ min, max }: Band, value: number | undefined): boolean {
  return value !== undefined && value >= min && value <= max;
}
