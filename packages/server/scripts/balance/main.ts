// Measures the balance of the committed world and prints it as markdown: every fight of
// `SCENARIOS`, how long spring takes each role and summer each path alone, what their coins buy on
// the way, and every band `npm test` holds but the peoples' parity.
//
// Run by hand from the repository root, after changing combat, gear, prices, or the lands:
//
//     node packages/server/scripts/balance/main.ts [--seeds N]
//
// N is how many fights, each with a seed of its own, a row is measured by. It exits with 1 when a
// row there must be was not printed.

import { parseArgs } from 'node:util';
import {
  NEUTRAL_RARITIES,
  SEASON_LEVELS,
  SPEC_GRANTS,
  SPEC_LEVEL,
  dayGoods,
  goodPrice,
  isSpec,
  monsterKind,
  nightmareLabelKey,
  resetPrice,
  roleLabelKey,
  specRole,
} from '@somnio/core';
import type { DropRank, NeutralItem, NeutralRarity } from '@somnio/core';
import { ROLES, SPECS } from '@somnio/protocol';
import type { Role } from '@somnio/protocol';
import { SCENARIOS, buildOf, expectedRows, simulateScenario } from '../../test/support/balance.ts';
import type { BuildLevel, ChainFight, Scenario } from '../../test/support/balance.ts';
import { placeNameIn } from '../../../web/src/i18n/placeNames.ts';
import { BAND_CHECKS, BalanceMeasures, median, rankOf, written, writtenBand } from './bands.ts';
import type { Reading } from './bands.ts';
import { CLIMB_SEASONS, COIN_SOURCES, EXPERIENCE_SOURCES, climbHours } from './playTime.ts';
import type { CoinSource, CoinStretch, ExperienceSource, LandFoe, LandTime, PlayTime } from './playTime.ts';
import { BALANCE_TARGETS, FIGHTS_PER_ROW, UNTIMED_LANDS, isWithin } from './targets.ts';
import type { Band } from './targets.ts';

const SEED = 1;

const RANK_NAMES: Record<DropRank, string> = { nightmare: 'ordinary', elite: 'elite', boss: 'boss' };
const COIN_NAMES: Record<CoinSource, string> = {
  nightmares: 'Nightmares driven off',
  sales: 'Selling all they drop',
  quests: 'Quests',
  bounties: 'Bounties',
};
const EXPERIENCE_NAMES: Record<ExperienceSource, string> = {
  nightmares: 'Nightmares driven off, mending in the fight included',
  quests: 'Quests',
  bounties: 'Bounties',
};
/** The rarities of the traders' goods, by the names dreamers read. */
const GOOD_NAMES: Record<NeutralRarity, string> = { common: 'Common', uncommon: 'Magic', rare: 'Rare' };
/** How many dreamers' goods of the day the price of a good is the median over. */
const GOODS_DREAMERS = 200;

const ROLE_NAMES = ROLES.map(roleLabelKey);
const PARTY_NAMES = [...new Set(SCENARIOS.filter((scenario) => !onPaths(scenario)).map(partyName))];
const FLOORS: Readonly<Record<string, Band>> = BALANCE_TARGETS.soloWonShare;

const fightsPerRow = seedsAsked();
const measured: { scenario: Scenario; fights: readonly ChainFight[] }[] = [];
const measures = new BalanceMeasures((scenario) => measured.find((each) => each.scenario === scenario)!.fights);
const printed = new Set<string>();
/** Every number outside its band, for the closing summary. */
const outside: string[] = [];

print(
  '# Balance report',
  `Each row of fights is ${fightsPerRow} in a row by scripted dreamers in the real game, resting between them, lost ones included. ` +
    'The play time is worked out from those fights, the quests, and how fast nightmares come back.' +
    (fightsPerRow < FIGHTS_PER_ROW
      ? ` The floors of the shares won are set for ${FIGHTS_PER_ROW} fights a row, so with fewer a share can miss its floor by chance.`
      : ''),
  'A number between ** and ** lies outside its band. The summary at the end lists each one.',
  '## Fights',
  'Each cell is the median time to win, over the fights won, and the share of all fights won. ' +
    'The build level says how well trained and equipped the dreamers are. Only a role alone in spring has a band, a floor for the share won. ' +
    "Against a nightmare of level 10 or more, each dreamer is on one of their role's paths, and those fights stand in a table of their own, a line for each party.",
);
for (const land of new Set(SCENARIOS.map((scenario) => scenario.land))) {
  for (const scenario of SCENARIOS.filter((each) => each.land === land))
    measured.push({ scenario, fights: simulateScenario(scenario, { fights: fightsPerRow, seed: SEED }) });
  print(`### ${landName(land)}`, fightTable(land));
  if (measured.some(({ scenario }) => scenario.land === land && onPaths(scenario))) print(`### ${landName(land)}, on paths`, pathTable(land));
}

const missing = expectedRows().filter((row) => !printed.has(row));
if (missing.length === 0) {
  printPlayTime();
  printBands();
}

print('## Summary', `${printed.size} rows of fights printed.`);
if (missing.length > 0) {
  print(`Missing rows, ${missing.length}. The play time and the bands need them all, so they were left out:`, list(missing));
  process.exitCode = 1;
}
print(outside.length === 0 ? 'No number lies outside its band.' : `Numbers outside their band, ${outside.length}:`, list(outside));

function seedsAsked(): number {
  try {
    const { seeds } = parseArgs({ options: { seeds: { type: 'string', default: String(FIGHTS_PER_ROW) } } }).values;
    if (/^[1-9]\d*$/.test(seeds)) return Number(seeds);
    throw new Error(`--seeds takes a whole number of at least 1, not "${seeds}"`);
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exit(1);
  }
}

function fightTable(land: string): string {
  const ofLand = measured.filter(({ scenario }) => scenario.land === land && !onPaths(scenario));
  const lineOf = (scenario: Scenario): string => `${nightmareName(scenario)}, ${scenario.level}`;
  const lines = [...new Set(ofLand.map(({ scenario }) => lineOf(scenario)))].map((line) => ofLand.filter(({ scenario }) => lineOf(scenario) === line));
  return table(
    ['Nightmare', 'Rank', 'Build level', ...PARTY_NAMES],
    lines.map((line) => {
      const { scenario } = line[0]!;
      const cells = PARTY_NAMES.map((party) => line.find((each) => partyName(each.scenario) === party)).map((each) =>
        each === undefined ? '' : fightCell(each.scenario, each.fights),
      );
      return [nightmareName(scenario), RANK_NAMES[rankOf(scenario)], String(scenario.level), ...cells];
    }),
  );
}

/** The land's fights of dreamers on paths, a line for each party and a column for each nightmare. */
function pathTable(land: string): string {
  const ofLand = measured.filter(({ scenario }) => scenario.land === land && onPaths(scenario));
  const columnOf = (scenario: Scenario): string => `${nightmareName(scenario)}, ${scenario.level}`;
  const columns = [...new Set(ofLand.map(({ scenario }) => columnOf(scenario)))];
  const parties = [...new Set(ofLand.map(({ scenario }) => partyName(scenario)))];
  return table(
    ['Party', ...columns],
    parties.map((party) => [
      party,
      ...columns.map((column) => {
        const each = ofLand.find(({ scenario }) => partyName(scenario) === party && columnOf(scenario) === column);
        return each === undefined ? '' : fightCell(each.scenario, each.fights);
      }),
    ]),
  );
}

function fightCell(scenario: Scenario, fights: readonly ChainFight[]): string {
  printed.add(scenario.row);
  const won = fights.filter(({ outcome }) => outcome === 'won').map(({ seconds }) => seconds);
  const share = won.length / fights.length;
  const cell = won.length === 0 ? 'never won' : `${median(won).toFixed(0)} s, ${percent(share)}`;
  const floor = FLOORS[scenario.row];
  if (floor === undefined) return cell;
  return marked(
    cell,
    share,
    floor,
    `${landName(scenario.land)}, ${nightmareName(scenario)}, ${partyName(scenario)} alone: ${percent(share)} of fights won, at least ${percent(floor.min)} asked`,
    ` (\`${scenario.row}\`)`,
  );
}

/** A land of summer's minutes, and the levels on reaching it and on leaving it. */
function summerCell({ minutes, arrivalLevel, leavingLevel }: LandTime): string {
  if (minutes === undefined) return 'not finished';
  return `${minutes.toFixed(1)}, ${arrivalLevel.toFixed(1)} to ${leavingLevel.toFixed(1)}`;
}

function printPlayTime(): void {
  const times = ROLES.map((role) => ({ role, time: measures.playTime(role) }));
  const summers = SPECS.map((path) => ({ path, time: measures.summerTime(path) }));
  const line = (label: string, cell: (time: PlayTime, role: Role) => string): string[] => [label, ...times.map(({ time, role }) => cell(time, role))];

  const { landMinutes, springHours } = BALANCE_TARGETS;
  print(
    '## Play time',
    'One dreamer alone through spring, from the Library to the end of its quests, averaged over a start at each hour of the world.',
    '### Minutes in each land',
    `The band is ${bandText(landMinutes, 'minutes')} a land. Where a role wins too few fights to finish a land, the nightmare in its way stands instead of a time. ` +
      'Where it gets through but loses too often to count as finishing the land alone, the nightmare it fares worst against stands beside the time.',
    table(
      ['Land', ...ROLE_NAMES],
      [
        ...times[0]!.time.lands.map(({ land }, index) =>
          line(UNTIMED_LANDS.has(land) ? `${landName(land)}, no band` : landName(land), ({ lands }) => landCell(lands[index]!)),
        ),
        line('Edaria, no band', ({ edariaMinutes }) => edariaMinutes.toFixed(1)),
      ],
    ),
    '### The whole of spring',
    `The band is ${bandText(springHours, 'hours')} for the route. A rare or a set piece counts whether it drops or a quest gives it.`,
    table(
      ['', ...ROLE_NAMES],
      [
        line('Hours for the route', ({ spring }) => marked(spring?.hours.toFixed(1) ?? 'not finished', spring?.hours, springHours)),
        line('Hours for each rare', ({ spring }) => spring?.hoursPerRare.toFixed(2) ?? 'not finished'),
        line('Hours for each set piece', ({ spring }) => spring?.hoursPerSetPiece.toFixed(2) ?? 'not finished'),
        line('Ordinary nightmares for each rare they drop', ({ nightmaresPerRare }) => nightmaresPerRare.toFixed(0)),
        line('Level at the end', ({ spring }) => spring?.level.toFixed(2) ?? 'not finished'),
        line('Hours for each level', ({ spring }) => spring?.hoursPerLevel.toFixed(2) ?? 'not finished'),
      ],
    ),
    '### Level on reaching each land',
    'The level, with the share of the way to the next, a dreamer setting out at level 1 has on first reaching each land.',
    table(
      ['Land', ...ROLE_NAMES],
      times[0]!.time.lands.map(({ land }, index) => line(landName(land), ({ lands }) => lands[index]!.arrivalLevel.toFixed(2))),
    ),
    '### Experience an hour',
    "Over the route through spring. A fight's experience was measured at the nightmare's level and is scaled to the dreamer's.",
    table(
      ['Source', ...ROLE_NAMES],
      [
        ...EXPERIENCE_SOURCES.map((source) => line(EXPERIENCE_NAMES[source], ({ spring }) => spring?.experiencePerHour[source].toFixed(0) ?? 'not finished')),
        line('All together', ({ spring }) => (spring === undefined ? 'not finished' : sum(Object.values(spring.experiencePerHour)).toFixed(0))),
      ],
    ),
    '### The wait for a set piece from a boss',
    'The hours it takes when the boss is fought again each time it comes back, and how many wins that takes.',
    table(
      ['Boss', ...ROLE_NAMES],
      times[0]!.time.bosses.map(({ kindId }, index) =>
        line(monsterKind(kindId).name, ({ bosses }) => {
          const { hoursPerSetPiece, killsPerSetPiece } = bosses[index]!;
          return hoursPerSetPiece === undefined ? 'wins too few fights' : `${hoursPerSetPiece.toFixed(2)} h, ${killsPerSetPiece.toFixed(1)} wins`;
        }),
      ),
    ),
    '### Coins an hour',
    'Over the route through spring. Selling counts everything nightmares drop, so it is the most it can bring.',
    table(
      ['Source', ...ROLE_NAMES],
      [
        ...COIN_SOURCES.map((source) => line(COIN_NAMES[source], ({ spring }) => spring?.coinsPerHour[source].toFixed(0) ?? 'not finished')),
        line('All together', ({ spring }) => (spring === undefined ? 'not finished' : sum(Object.values(spring.coinsPerHour)).toFixed(0))),
      ],
    ),
    '### The whole of summer',
    `One dreamer alone through summer's lands in their order, setting out from Edaria's south gate at level 7 and taking their path at level ${SPEC_LEVEL}, over its ${summers[0]!.time.quests} quests: ` +
      "the minutes in each land and the levels on first reaching and on last leaving it, then the whole of it, and what they have gathered on reaching Aestas' Heart. Its goal is to end near level 14.",
    table(
      ['Land', ...summers.map(({ path }) => SPEC_GRANTS[path].labelKey)],
      [
        ...summers[0]!.time.lands.map(({ land }, index) => [landName(land), ...summers.map(({ time }) => summerCell(time.lands[index]!))]),
        ['Hours for the route', ...summers.map(({ time }) => time.hours.toFixed(1))],
        ['Level at the end', ...summers.map(({ time }) => time.level.toFixed(2))],
        ['Falls', ...summers.map(({ time }) => time.falls.toFixed(1))],
        ['Coins at the Heart', ...summers.map(({ time }) => time.atTheHeart.coins.toFixed(0))],
        ['What all they dropped sells for', ...summers.map(({ time }) => time.atTheHeart.sales.toFixed(0))],
        ['Rares at the Heart', ...summers.map(({ time }) => time.atTheHeart.rares.toFixed(1))],
        ['Set pieces at the Heart', ...summers.map(({ time }) => time.atTheHeart.setPieces.toFixed(1))],
      ],
    ),
    '### What coins buy',
    "Over the route through spring, and over summer's up to Aestas' Heart, on the coins nightmares, quests, and bounties give, with what selling would add beside them. " +
      'Each fall is given up and repaired in full, in the kit of the fight it was lost in. ' +
      `A good's price is the median over the goods of the day of ${GOODS_DREAMERS} dreamers of the season's levels.`,
    '#### Spring',
    coinTable(
      'spring',
      ROLE_NAMES,
      times.map(({ time }) => time.spring?.purse),
    ),
    "#### Summer, up to Aestas' Heart",
    coinTable(
      'summer',
      summers.map(({ path }) => SPEC_GRANTS[path].labelKey),
      summers.map(({ time }) => time.purse),
    ),
    "### The climb to winter's Heart, a projection",
    `A projection, checked against nothing, since neither autumn nor winter is built: from the start of autumn (level ${SEASON_LEVELS.autumn.first}) on, the even ` +
      "kills each level asks for (nightmares of the dreamer's own level), at spring's seconds a kill, with kills giving the share of the experience they gave in spring.",
    table(
      ['Season', ...ROLE_NAMES],
      [
        ...CLIMB_SEASONS.map((season) =>
          line(`Hours through ${season}`, ({ spring }) => (spring === undefined ? 'not finished' : climbHours(spring, season).toFixed(1))),
        ),
        line(`Hours from the start of autumn (level ${SEASON_LEVELS.autumn.first}) to winter's Heart`, ({ spring }) =>
          spring === undefined ? 'not finished' : CLIMB_SEASONS.reduce((hours, season) => hours + climbHours(spring, season), 0).toFixed(1),
        ),
      ],
    ),
  );
}

/** What coins buy over a stretch of the season, a column for each dreamer, which says `not finished` for one who does not finish it. */
function coinTable(season: 'spring' | 'summer', names: readonly string[], purses: readonly (CoinStretch | undefined)[]): string {
  const line = (label: string, cell: (purse: CoinStretch) => string): string[] => [
    label,
    ...purses.map((purse) => (purse === undefined ? 'not finished' : cell(purse))),
  ];
  const { last } = SEASON_LEVELS[season];
  const goods = goodsOf(season);
  return table(
    ['', ...names],
    [
      line('Hours', ({ hours }) => hours.toFixed(1)),
      line('Coins an hour', ({ coinsPerHour }) => coinsPerHour.toFixed(0)),
      line('Selling all they drop, an hour', ({ salesPerHour }) => salesPerHour.toFixed(0)),
      line('Falls', ({ falls }) => falls.toFixed(2)),
      line('Coins to repair after them', ({ repairs }) => repairs.toFixed(0)),
      line(`Coins for one reset at level ${last}`, () => resetPrice(last).toFixed(0)),
      ...NEUTRAL_RARITIES.map((rarity) => {
        const price = median(goods.filter((good) => good.rarity === rarity).map(goodPrice));
        return line(`Minutes for a ${GOOD_NAMES[rarity]} good of ${price.toFixed(0)} coins`, ({ coinsPerHour }) => ((price / coinsPerHour) * 60).toFixed(1));
      }),
    ],
  );
}

/** The goods of a day of `GOODS_DREAMERS` dreamers of the season's levels in the kits of their fights, each path and each level in turn, below `SPEC_LEVEL` the path's role. */
function goodsOf(season: 'spring' | 'summer'): NeutralItem[] {
  const { first, last } = SEASON_LEVELS[season];
  return Array.from({ length: GOODS_DREAMERS }, (_, index) => {
    const path = SPECS[index % SPECS.length]!;
    const level = (first + (Math.floor(index / SPECS.length) % (last - first + 1))) as BuildLevel;
    const { role, spec, inventory } = buildOf(level < SPEC_LEVEL ? specRole(path) : path, level);
    return dayGoods(0, 'trader', { id: `dreamer-${index}`, level, role, spec }, inventory.equipped);
  }).flat();
}

/** Every check of `BAND_CHECKS`, a table each, with the number each reads. */
function printBands(): void {
  print(
    '## Bands',
    "Each check `npm test` holds, with what it reads and the band each number has to lie in, but the peoples' parity, " +
      'whose runs are the costliest, which `balance-peoples.test.ts` alone holds and names. ' +
      "A path's time to drive off and its fights won alone are read against each nightmare of the older lands from level 10, at its own level, " +
      'and the rest of its checks at level 18 against the Skeleton Warrior. Spring ends at level 6, the last level its nightmares stand at.',
  );
  for (const { name, readings } of BAND_CHECKS) {
    print(
      `### ${name[0]!.toUpperCase()}${name.slice(1)}`,
      table(
        ['Reading', 'Measured', 'Band'],
        readings(measures).map((reading) => [reading.label, readingCell(reading), writtenBand(reading.band, reading.unit)]),
      ),
    );
  }
}

function readingCell({ label, value, band, unit }: Reading): string {
  const shown = value === undefined || Number.isNaN(value) ? 'not measured' : written(value, unit);
  return marked(shown, value, band, `${label}: ${shown}, ${writtenBand(band, unit)} asked`);
}

function landCell({ land, minutes, beyond, worst, finishedAlone }: LandTime): string {
  const foes = minutes === undefined ? beyond : finishedAlone ? [] : [worst];
  const inTheWay = foes.map(({ kindId, wonShare }: LandFoe) => `${monsterKind(kindId).name} ${percent(wonShare)}`).join(', ');
  const cell = [minutes?.toFixed(1), inTheWay].filter(Boolean).join(', ');
  return UNTIMED_LANDS.has(land) ? cell : marked(cell, minutes, BALANCE_TARGETS.landMinutes);
}

/**
 * The cell as it stands in a table, marked where its value lies outside the band, and kept for the
 * summary with the finding given. A number the bands' section also reads gives none, so the summary
 * names it once.
 */
function marked(cell: string, value: number | undefined, band: Band, finding?: string, where = ''): string {
  if (isWithin(band, value)) return cell;
  if (finding !== undefined) outside.push(`${finding} by ${band.source}${band.tested ? ', which `npm test` checks' : ''}${where}`);
  return `**${cell}**`;
}

function bandText({ min, max }: Band, unit: string): string {
  return `${min} to ${max} ${unit}`;
}

function nightmareName({ encounter: { kindId, trait } }: Scenario): string {
  return nightmareLabelKey(monsterKind(kindId).name, trait);
}

function partyName({ party }: Scenario): string {
  return party.map((member) => (isSpec(member) ? SPEC_GRANTS[member].labelKey : roleLabelKey(member))).join(' + ');
}

/** Whether the scenario's dreamers are on paths. */
function onPaths({ party }: Scenario): boolean {
  return party.some(isSpec);
}

function landName(land: string): string {
  return placeNameIn(land, (key) => key);
}

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function percent(share: number): string {
  return `${Number((share * 100).toFixed(1))}%`;
}

function list(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join('\n');
}

/** A markdown table whose columns also line up as plain text, the first to the left and the rest to the right. */
function table(head: readonly string[], lines: readonly (readonly string[])[]): string {
  const widths = head.map((_, column) => Math.max(3, ...[head, ...lines].map((line) => line[column]!.length)));
  const padded = (line: readonly string[]): string =>
    `| ${line.map((cell, column) => (column === 0 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join(' | ')} |`;
  const rule = widths.map((width, column) => (column === 0 ? '-'.repeat(width) : `${'-'.repeat(width - 1)}:`));
  return [head, rule, ...lines].map(padded).join('\n');
}

function print(...blocks: readonly string[]): void {
  for (const block of blocks) if (block !== '') process.stdout.write(`${block}\n\n`);
}
