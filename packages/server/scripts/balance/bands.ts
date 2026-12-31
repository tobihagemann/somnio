import { SPEC_LEVEL, isBossKindId, isMonsterKindId, isSpec, monsterKind, specRole, specsOf } from '@somnio/core';
import type { DropRank, MonsterKindId } from '@somnio/core';
import { ROLES, SPECS } from '@somnio/protocol';
import type { Role, Spec } from '@somnio/protocol';
import { OLDER_LANDS, SCENARIOS, buildOf, committed, fullPoolsOf, simulateFight, simulateScenario, whileMoved } from '../../test/support/balance.ts';
import type { ChainFight, Encounter, Member, Play, Scenario } from '../../test/support/balance.ts';
import { fightMeasure, playTime, summerTime } from './playTime.ts';
import type { FightLookup, FightMeasure, KitLookup, PlayTime, SeasonTime } from './playTime.ts';
import { BALANCE_TARGETS, FIGHTS_PER_ROW, TIMING_FIGHTS, UNTIMED_LANDS, isWithin, offMean } from './targets.ts';
import type { Band } from './targets.ts';

/**
 * The bands every measured number is held to, each check a set of readings that `npm test` holds
 * to their bands and the report prints. A check measures what it reads through `BalanceMeasures`,
 * so a row of `SCENARIOS` that several checks read is fought once.
 */

/** How a number is written. */
type Unit = 'seconds' | 'minutes' | 'hours' | 'share' | 'offMean' | 'level' | 'levels' | 'times';

/** A measured number and the band it is held to. `undefined` for one that could not be measured. */
export interface Reading {
  label: string;
  value: number | undefined;
  band: Band;
  unit: Unit;
}

/** A check's readings, each held to its band: one role's, path's, or boss's, or each role's or path's against their mean. Its name says what it holds. */
export interface BandCheck {
  name: string;
  /** Whether it reads dreamers on paths, at the levels of the older lands, or dreamers of spring. */
  onPaths: boolean;
  readings: (measures: BalanceMeasures) => Reading[];
}

/** How a row's fights are had: the first `fights` of its chain, or as many as the caller measured. */
export type RowFights = (scenario: Scenario, fights: number) => readonly ChainFight[];

/**
 * Each row's chain from seed 1, fought once as far as asked: a shorter ask reads its start, since a
 * chain's fights come one by one from its seed, and a longer one fights it afresh.
 */
export function chainsFromTheStart(): RowFights {
  const chains = new Map<string, readonly ChainFight[]>();
  return (scenario, fights) => {
    const known = chains.get(scenario.row);
    if (known !== undefined && known.length >= fights) return known.slice(0, fights);
    const fought = simulateScenario(scenario, { fights, seed: 1 });
    chains.set(scenario.row, fought);
    return fought;
  };
}

type Build = ReturnType<typeof buildOf>;

/** The paths that deal harm, held to each other. */
const DAMAGE_PATHS: readonly Spec[] = ['fighter-blades', 'mystic-shadow', 'mystic-summoner'];
/** The highest level a path is built for, the best kit with it, and the ordinary nightmare of that level. */
const TOP_LEVEL = 18;
const AT_THE_TOP: Encounter = { kindId: 'skeleton-warrior' };
/** The level of spring's last nightmares, the nearest to its end a build is written for. */
const SPRINGS_END = 6;
/** How many fights a sequence is compared with slot 1 and an ability now and then by, each pair on the same rolls. */
const SEQUENCE_FIGHTS = 120;
/**
 * How far the nightmare's health is spread over those fights, evenly from 15% below its kind's to 15%
 * above it. A fight is won on a whole swing, so against one health every fight would end on much the
 * same swing, and the gain would jump as a little more harm saved one. Spread, the winning swing
 * falls at a different place in each fight, and the gain moves smoothly with harm.
 */
const SEQUENCE_HEALTH_SPREAD = 0.3;
/** How many times a dreamer holds a nightmare to be mended, each until the fight's time is up. */
const HOLDS = 4;
/**
 * The party a Moonmender's sequence is measured by: a Shieldbearer who holds the nightmare and two
 * Twinblades beside, all of them hurt, so the healing asked for outlasts what any sequence gives.
 */
const MENDED: readonly Spec[] = ['fighter-tank', 'fighter-blades', 'fighter-blades'];
/** The share of their Health the party starts with, and how long their healing is counted, both short of the Healer mending them whole. */
const HURT_SHARE = 0.1;
const MENDING_SECONDS = 6;

/** Everything a check reads, each row fought once however many checks read it, and each role's play time worked out once. */
export class BalanceMeasures {
  private readonly fightsOf: RowFights;
  private readonly times = new Map<Role, PlayTime>();

  constructor(fightsOf: RowFights) {
    this.fightsOf = fightsOf;
  }

  fights(scenario: Scenario, count: number): readonly ChainFight[] {
    return this.fightsOf(scenario, count);
  }

  /**
   * The fights of a lone dreamer's row, as many as the play time reads. A row whose share won decides whether a
   * land is finished alone is fought as often as a floor's; a shielded elite's, which only weighs in the time
   * by an elite's chance, as often as a time is measured.
   */
  loneFights(scenario: Scenario): readonly ChainFight[] {
    return this.fights(scenario, rankOf(scenario) !== 'elite' || scenario.encounter.trait === 'stony' ? FIGHTS_PER_ROW : TIMING_FIGHTS);
  }

  /** The play time of the role alone through spring. */
  playTime(role: Role): PlayTime {
    const known = this.times.get(role);
    if (known !== undefined) return known;
    const time = playTime({ sectors: committed(), role, fights: this.soloFights(role), kits: soloKits(role) });
    this.times.set(role, time);
    return time;
  }

  /** The play time alone through summer of a dreamer who takes the path at `SPEC_LEVEL`. */
  summerTime(path: Spec): SeasonTime {
    const role = specRole(path);
    return summerTime({ sectors: committed(), role, fights: this.soloFights(role, [path]), kits: soloKits(role, [path]) });
  }

  /** The role's fights alone. An elite's are the mean over its traits, and those against a kind of `SPEC_LEVEL` or more the mean over `paths`. */
  private soloFights(role: Role, paths: readonly Spec[] = specsOf(role)): FightLookup {
    return (kindId, rank) => {
      const rows = soloRows(kindId, role, paths).filter((scenario) => rankOf(scenario) === rank);
      if (rows.length === 0) return undefined;
      return meanMeasure(rows.map((scenario) => fightMeasure(this.loneFights(scenario))));
    };
  }
}

/** What the role wears in its fights alone against a kind, on one of `paths` from `SPEC_LEVEL`. */
function soloKits(role: Role, paths: readonly Spec[] = specsOf(role)): KitLookup {
  return (kindId) => {
    const kits = new Set(soloRows(kindId, role, paths).map(({ party, level }) => buildOf(party[0]!, level).inventory));
    const [kit] = kits;
    if (kit === undefined || kits.size > 1) throw new Error(`a ${role} meets a ${kindId} alone in ${kits.size} kits, not one`);
    return kit;
  };
}

/** The rows of the role, or of one of `paths`, alone against a kind. */
function soloRows(kindId: MonsterKindId, role: Role, paths: readonly Spec[]): Scenario[] {
  const alone: readonly Member[] = [role, ...paths];
  return SCENARIOS.filter(({ encounter, party }) => encounter.kindId === kindId && party.length === 1 && alone.includes(party[0]!));
}

function meanMeasure(measures: readonly FightMeasure[]): FightMeasure {
  const of = (field: keyof FightMeasure): number => mean(measures.map((measure) => measure[field]));
  return { seconds: of('seconds'), restSeconds: of('restSeconds'), wonShare: of('wonShare'), experience: of('experience') };
}

export function rankOf({ encounter: { kindId, trait } }: Scenario): DropRank {
  if (isBossKindId(kindId)) return 'boss';
  return trait === undefined ? 'nightmare' : 'elite';
}

/** The rows of a lone dreamer of the role or path, of the seasons' lands or of the older ones. */
function aloneRows(member: Role | Spec, seasons: boolean): Scenario[] {
  return SCENARIOS.filter(({ land, party }) => (land !== OLDER_LANDS) === seasons && party.length === 1 && party[0] === member);
}

/** The median seconds of the fights won, or `undefined` with none won. */
function medianWon(fights: readonly { outcome: string; seconds: number }[]): number | undefined {
  const won = fights.filter(({ outcome }) => outcome === 'won').map(({ seconds }) => seconds);
  return won.length === 0 ? undefined : median(won);
}

/** The median over the rows of each one's median time to win, the rows never won left out. */
function medianTimeToWin(measures: BalanceMeasures, rows: readonly Scenario[]): number | undefined {
  const times = rows.flatMap((scenario) => medianWon(measures.loneFights(scenario)) ?? []);
  return times.length === 0 ? undefined : median(times);
}

/** Each value's distance from the mean of them all, none while any is unmeasured. */
function parity(labels: readonly string[], values: readonly (number | undefined)[], band: Band): Reading[] {
  const measured = values.every((value) => value !== undefined) ? offMean(values) : undefined;
  return labels.map((label, index) => ({ label, value: measured?.[index], band, unit: 'offMean' }));
}

/** The share of the fights' time each dreamer had something on their bar to press: any ability (`idleSeconds`), or one that harms or heals (`gapSeconds`). */
function readyShare(fights: readonly ChainFight[], idle: 'idleSeconds' | 'gapSeconds'): number {
  return 1 - measuredShare(fights, idle);
}

/** The share of the fights' measured time (`measuredSeconds`) the measure took. */
function measuredShare(fights: readonly ChainFight[], measure: 'idleSeconds' | 'gapSeconds' | 'offBalanceSeconds'): number {
  return sum(fights.map((fight) => fight[measure])) / sum(fights.map(({ measuredSeconds }) => measuredSeconds));
}

/** The seeds of a comparison, one a fight. */
function seeds(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1);
}

/**
 * How many times the harm of slot 1 with an ability now and then the path's perfectly played
 * sequence gives, seed by seed on the same rolls and the same health against the nightmare of its
 * level, its health spread over the seeds (`SEQUENCE_HEALTH_SPREAD`): the time a casual player takes
 * to win over the time the sequence takes, of the seeds both won. A Moonmender's harm is slot 1
 * alone, so theirs is the healing they give a hurt party (`groupHealing`).
 */
function sequenceGain(spec: Spec): number | undefined {
  if (spec === 'healer-mender') return groupHealing(spec, 'sequence') / groupHealing(spec, 'nowAndThen');
  const kind = monsterKind(AT_THE_TOP.kindId);
  const healthShare = (seed: number): number => 1 - SEQUENCE_HEALTH_SPREAD / 2 + (SEQUENCE_HEALTH_SPREAD * (seed - 1)) / (SEQUENCE_FIGHTS - 1);
  const won = (play: Play): (number | undefined)[] =>
    seeds(SEQUENCE_FIGHTS).map((seed) => {
      const { outcome, seconds } = whileMoved([[kind, { health: Math.round(kind.health * healthShare(seed)) }]], () =>
        simulateFight({ encounter: AT_THE_TOP, party: [buildOf(spec, TOP_LEVEL)], seed, plays: [play] }),
      );
      return outcome === 'won' ? seconds : undefined;
    });
  const sequence = won('sequence');
  const casual = won('nowAndThen');
  const both = seeds(SEQUENCE_FIGHTS).flatMap((_, index) => (sequence[index] === undefined || casual[index] === undefined ? [] : [index]));
  if (both.length === 0) return undefined;
  return sum(both.map((index) => casual[index]!)) / sum(both.map((index) => sequence[index]!));
}

/**
 * The health a Healer of the path gives the party `MENDED` and themselves, who all start at
 * `HURT_SHARE` of their Health while the first holds the nightmare of the highest level and nobody
 * strikes it, over the first `MENDING_SECONDS`. Every one of them stays hurt throughout, so what
 * is measured is how fast the Healer mends, not how much harm there is to mend.
 */
function groupHealing(healer: Spec, play: Play): number {
  const party = [...MENDED, healer].map((member) => buildOf(member, TOP_LEVEL));
  const hurt = party.map((build) => {
    const pools = fullPoolsOf(build);
    return { ...pools, healthCurrent: Math.ceil(pools.healthMax * HURT_SHARE) };
  });
  const plays = party.map((_, place): Play => (place === MENDED.length ? play : 'sequence'));
  const fights = seeds(HOLDS).map((seed) =>
    simulateFight({ encounter: AT_THE_TOP, party, startingPools: hurt, seed, strikes: false, plays, limitSeconds: MENDING_SECONDS }),
  );
  return sum(fights.map(({ healthGained }) => healthGained));
}

/** The experience a second the healer gains mending the holder, who holds the nightmare while neither strikes it, until each fight's time is up. */
function mendingPerSecond(holder: Build, healer: Build, encounter: Encounter): number {
  const holds = seeds(HOLDS).map((seed) => simulateFight({ encounter, party: [holder, healer], seed, strikes: false }));
  return sum(holds.map(({ experience }) => experience)) / sum(holds.map(({ seconds }) => seconds));
}

/** The experience a second a lone Healer gains driving the row's nightmares off, the rest after each counted. */
function drivingOffPerSecond(measures: BalanceMeasures, row: Scenario): number {
  const fights = measures.fights(row, TIMING_FIGHTS);
  return sum(fights.map(({ experience }) => experience)) / sum(fights.map(({ seconds, restSeconds }) => seconds + restSeconds));
}

/**
 * The lone dreamers the time to win against a boss alone leaves out, by boss. A Moonmender heals and
 * harms by slot 1 alone, so their fight alone against the Necromancer, whose Skeletons they outlast
 * rather than outfight, is as long as their patience, which the band does not judge. So is the one
 * against Aestas, whose every move they outwalk.
 */
const BOSS_ALONE_LEFT_OUT: Partial<Record<MonsterKindId, readonly Spec[]>> = { necromancer: ['healer-mender'], aestas: ['healer-mender'] };

/**
 * The paths a perfectly played sequence's gain leaves out. A Shadecaller's harm is their Shade's,
 * which strikes as often whatever they press, so how much more their sequence gives than slot 1
 * says nothing of how it is played.
 */
const SEQUENCE_GAIN_LEFT_OUT: ReadonlySet<Spec> = new Set(['mystic-summoner']);

const BOSSES: readonly MonsterKindId[] = [
  ...new Set(SCENARIOS.filter(({ encounter }) => isBossKindId(encounter.kindId)).map(({ encounter }) => encounter.kindId)),
];

/** The lowest level a land's fights are built for, which a dreamer should reach it near. */
function landLevel(land: string): number {
  return Math.min(...SCENARIOS.filter((scenario) => scenario.land === land).map(({ level }) => level));
}

function partyLabel({ party }: Scenario): string {
  return party.join(' + ');
}

/** A check of one band for each member, its readings `read` gives the member: a role, a path, or a boss, which is on paths from `SPEC_LEVEL`. */
function eachOf<M extends string>(members: readonly M[], name: string, read: (measures: BalanceMeasures, member: M) => Reading[]): BandCheck[] {
  const onPaths = (member: M): boolean => isSpec(member) || (isMonsterKindId(member) && monsterKind(member).level >= SPEC_LEVEL);
  return members.map((member) => ({ name: `${name}: ${member}`, onPaths: onPaths(member), readings: (measures) => read(measures, member) }));
}

/** Every check, in the order the report prints them. */
export const BAND_CHECKS: readonly BandCheck[] = [
  ...(['nightmare', 'elite'] as const).flatMap((rank) =>
    eachOf(ROLES, `time to win alone against ${rank === 'nightmare' ? "spring's ordinary nightmares" : "spring's elites"}`, (measures, role) => [
      {
        label: `${role} alone, ${rank === 'nightmare' ? 'ordinary nightmares' : 'elites'} of their level, the median over spring's kinds`,
        value: medianTimeToWin(
          measures,
          aloneRows(role, true).filter((scenario) => rankOf(scenario) === rank && scenario.named === undefined),
        ),
        band: BALANCE_TARGETS.timeToWin[role][rank],
        unit: 'seconds',
      },
    ]),
  ),
  ...eachOf(ROLES, 'time to win alone against the named elites', (measures, role) => [
    {
      label: `${role} alone, the median over the named elites a dreamer meets before their path`,
      value: medianTimeToWin(
        measures,
        aloneRows(role, true).filter((scenario) => scenario.named !== undefined),
      ),
      band: BALANCE_TARGETS.namedTimeToWin[role],
      unit: 'seconds',
    },
  ]),
  ...eachOf(BOSSES, 'time to win against a boss alone', (measures, kindId) =>
    bossReadings(measures, kindId, 1, BALANCE_TARGETS.bossAlone, BOSS_ALONE_LEFT_OUT[kindId]),
  ),
  ...eachOf(BOSSES, 'time to win against a boss as three', (measures, kindId) => {
    const parties = bossReadings(measures, kindId, 3, BALANCE_TARGETS.bossParty);
    const times = parties.flatMap(({ value }) => value ?? []);
    return [
      ...parties,
      {
        label: `three against the ${kindId}, the median over their parties`,
        value: times.length === 0 ? undefined : median(times),
        band: BALANCE_TARGETS.bossTogether,
        unit: 'seconds',
      },
    ];
  }),
  {
    name: "a fight and its rest alone, each role against the roles' mean",
    onPaths: false,
    readings: (measures) =>
      parity(
        ROLES.map((role) => `${role} alone, the median over spring's ordinary nightmares`),
        ROLES.map((role) => {
          const rows = aloneRows(role, true).filter((scenario) => rankOf(scenario) === 'nightmare');
          return median(rows.map((scenario) => fightMeasure(measures.loneFights(scenario))).map(({ seconds, restSeconds }) => seconds + restSeconds));
        }),
        BALANCE_TARGETS.fightAndRest,
      ),
  },
  {
    name: "the time to drive off one of each kind of a path's levels, each damage path against their mean",
    onPaths: true,
    readings: (measures) =>
      parity(
        DAMAGE_PATHS.map((spec) => `${spec} alone`),
        DAMAGE_PATHS.map((spec) => {
          const rows = aloneRows(spec, false).filter((scenario) => rankOf(scenario) === 'nightmare');
          const times = rows.map((scenario) => medianWon(measures.fights(scenario, TIMING_FIGHTS)));
          return times.every((time) => time !== undefined) ? sum(times) : undefined;
        }),
        BALANCE_TARGETS.damagePaths,
      ),
  },
  ...eachOf(SPECS, 'fights won alone on a path', (measures, spec) =>
    aloneRows(spec, false)
      .filter((scenario) => rankOf(scenario) === 'nightmare' || scenario.encounter.trait === 'stony')
      .map((scenario) => ({
        label: scenario.row,
        value: fightMeasure(measures.fights(scenario, FIGHTS_PER_ROW)).wonShare,
        band: BALANCE_TARGETS.wonAlone,
        unit: 'share',
      })),
  ),
  ...eachOf(ROLES, "minutes in each of spring's lands alone", (measures, role) =>
    measures
      .playTime(role)
      .lands.filter(({ land }) => !UNTIMED_LANDS.has(land))
      .map(({ land, minutes }) => ({ label: `${role} alone in ${land}`, value: minutes, band: BALANCE_TARGETS.landMinutes, unit: 'minutes' })),
  ),
  ...eachOf(ROLES, "each of spring's lands finished alone", (measures, role) =>
    measures.playTime(role).lands.map(({ land, worst }) => ({
      label: `${role} alone in ${land}, against the ${worst.kindId} they fare worst against`,
      value: worst.wonShare,
      band: BALANCE_TARGETS.wonAlone,
      unit: 'share',
    })),
  ),
  ...eachOf(ROLES, "the level on reaching each of spring's lands alone", (measures, role) =>
    measures.playTime(role).lands.map(({ land, arrivalLevel }) => ({
      label: `${role} alone reaching ${land}, from its fights' level of ${landLevel(land)}`,
      value: arrivalLevel - landLevel(land),
      band: BALANCE_TARGETS.arrivalLevels,
      unit: 'levels',
    })),
  ),
  ...eachOf(ROLES, 'hours for the whole of spring alone', (measures, role) => [
    { label: `${role} alone, hours for the route`, value: measures.playTime(role).spring?.hours, band: BALANCE_TARGETS.springHours, unit: 'hours' },
  ]),
  ...eachOf(ROLES, "the level at spring's end alone", (measures, role) => [
    { label: `${role} alone, the level at the route's end`, value: measures.playTime(role).spring?.level, band: BALANCE_TARGETS.springLevel, unit: 'level' },
  ]),
  ...eachOf(SPECS, `an ability ready through a perfectly played sequence at level ${TOP_LEVEL}`, (measures, spec) => [
    {
      label: `${spec} against the ${AT_THE_TOP.kindId}, the share of the fight with an ability to press`,
      value: readyShare(measures.fights(atTheTop(spec), TIMING_FIGHTS), 'idleSeconds'),
      band: BALANCE_TARGETS.readyAtTop,
      unit: 'share',
    },
  ]),
  ...eachOf(
    SPECS.filter((spec) => !SEQUENCE_GAIN_LEFT_OUT.has(spec)),
    `a perfectly played sequence's gain at level ${TOP_LEVEL}`,
    (_measures, spec) => [
      {
        label: `${spec} against the ${AT_THE_TOP.kindId}, ${spec === 'healer-mender' ? 'healing' : 'harm'} over that of slot 1 with an ability now and then`,
        value: sequenceGain(spec),
        band: BALANCE_TARGETS.sequenceGain,
        unit: 'times',
      },
    ],
  ),
  ...eachOf(SPECS, `short of Balance or stumbling at level ${TOP_LEVEL}`, (measures, spec) => {
    const fights = measures.fights(atTheTop(spec), TIMING_FIGHTS);
    return [
      {
        label: `${spec} against the ${AT_THE_TOP.kindId}, the share of the fight short of Balance or stumbling`,
        value: measuredShare(fights, 'offBalanceSeconds'),
        band: BALANCE_TARGETS.offBalanceAtTop,
        unit: 'share',
      },
    ];
  }),
  ...eachOf(ROLES, "gaps in the sequence at spring's end", (measures, role) => [
    {
      label: `${role} alone at level ${SPRINGS_END}, the share of the fight with an ability that harms or heals to press`,
      value: readyShare(springsEndFights(measures, role), 'gapSeconds'),
      band: BALANCE_TARGETS.readyAtSpringsEnd,
      unit: 'share',
    },
  ]),
  ...eachOf(
    ['healer', 'healer-mender'] as const,
    'the experience of mending a dreamer who holds a nightmare, against that of driving nightmares off',
    (measures, healer) => {
      const [holder, level, encounter] =
        healer === 'healer' ? (['fighter', SPRINGS_END, { kindId: 'plume-warden' }] as const) : (['fighter-tank', TOP_LEVEL, AT_THE_TOP] as const);
      return [
        {
          label: `a ${healer} of level ${level} mending a ${holder} who holds a ${encounter.kindId}`,
          value:
            mendingPerSecond(buildOf(holder, level), buildOf(healer, level), encounter) / drivingOffPerSecond(measures, aloneRow(healer, encounter.kindId)),
          band: BALANCE_TARGETS.mendingExperience,
          unit: 'times',
        },
      ];
    },
  ),
];

/** The readings of each party of `size` against the boss, but for a lone dreamer `leftOut` names. */
function bossReadings(measures: BalanceMeasures, kindId: MonsterKindId, size: number, band: Band, leftOut: readonly Spec[] = []): Reading[] {
  const held = ({ encounter, party }: Scenario): boolean =>
    encounter.kindId === kindId && party.length === size && !(size === 1 && leftOut.some((spec) => party[0] === spec));
  return SCENARIOS.filter(held).map((scenario) => ({
    label: `${partyLabel(scenario)} against the ${kindId}`,
    value: medianWon(measures.fights(scenario, TIMING_FIGHTS)),
    band,
    unit: 'seconds',
  }));
}

/** The path's row alone against the ordinary nightmare of the highest level. */
function atTheTop(spec: Spec): Scenario {
  return aloneRow(spec, AT_THE_TOP.kindId);
}

/** The role's fights alone against each ordinary nightmare of spring's end. */
function springsEndFights(measures: BalanceMeasures, role: Role): ChainFight[] {
  return aloneRows(role, true)
    .filter((scenario) => rankOf(scenario) === 'nightmare' && scenario.level === SPRINGS_END)
    .flatMap((scenario) => measures.fights(scenario, TIMING_FIGHTS));
}

function aloneRow(member: Role | Spec, kindId: MonsterKindId): Scenario {
  return SCENARIOS.find(({ party, encounter }) => party.length === 1 && party[0] === member && encounter.kindId === kindId && encounter.trait === undefined)!;
}

/** What breaks each reading's band, named by its label. */
export function bandIssues(readings: readonly Reading[]): string[] {
  return readings.flatMap(({ label, value, band, unit }) => {
    if (value === undefined || Number.isNaN(value)) return [`${label} was not measured`];
    return isWithin(band, value) ? [] : [`${label}: ${written(value, unit)}, ${writtenBand(band, unit)} asked`];
  });
}

export function writtenBand({ min, max }: Band, unit: Unit): string {
  return `${written(min, unit)} to ${written(max, unit)}`;
}

/** The number as a reading of the unit is written. */
export function written(value: number, unit: Unit): string {
  switch (unit) {
    case 'seconds':
      return `${value.toFixed(1)} s`;
    case 'minutes':
      return `${value.toFixed(1)} min`;
    case 'hours':
      return `${value.toFixed(2)} h`;
    case 'share':
      return `${Number((value * 100).toFixed(1))}%`;
    case 'offMean':
      return `${value >= 0 ? '+' : ''}${Number((value * 100).toFixed(1))}%`;
    case 'level':
      return value.toFixed(2);
    case 'levels':
      return `${value >= 0 ? '+' : ''}${value.toFixed(2)}`;
    case 'times':
      return `${value.toFixed(2)}×`;
  }
}

export function median(values: readonly number[]): number {
  const sorted = values.toSorted((one, other) => one - other);
  const middle = sorted.length / 2;
  return (sorted[Math.ceil(middle) - 1]! + sorted[Math.floor(middle)]!) / 2;
}

function mean(values: readonly number[]): number {
  return sum(values) / values.length;
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
