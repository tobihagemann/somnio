import { describe, expect, it, vi } from 'vitest';
import { ABILITIES, BASE_ITEMS, MONSTER_KIND_IDS, PATHS, bossMoves, monsterKind } from '@somnio/core';
import type { AbilityId, MonsterKindId } from '@somnio/core';
import type * as Levels from '../../core/src/levels.ts';
import { BAND_CHECKS, BalanceMeasures, bandIssues, chainsFromTheStart } from '../scripts/balance/bands.ts';
import type { Reading, RowFights } from '../scripts/balance/bands.ts';
import { whileMoved } from './support/balance.ts';
import type { Move } from './support/balance.ts';

/**
 * Each band shown to fail by its check's name once a number its reading depends on is moved, so a
 * band that passes does so because the balance lies inside it, not because nothing reaches it. A
 * case fights afresh each row the moved number reaches, as few times as still move the reading
 * clearly out of its band.
 */

/** How many times what the rules pay a dreamer for a quest, and for a nightmare driven off, they are paid. */
const paid = vi.hoisted(() => ({ quests: 1, nightmares: 1 }));
vi.mock('../../core/src/levels.ts', async (importOriginal) => {
  const original = await importOriginal<typeof Levels>();
  return {
    ...original,
    turnInExperience: (...args: Parameters<typeof Levels.turnInExperience>) =>
      original.turnInExperience(...args) * (typeof args[0] === 'string' ? paid.quests : 1),
    nightmareExperience: (...args: Parameters<typeof Levels.nightmareExperience>) => original.nightmareExperience(...args) * paid.nightmares,
  };
});

type Side = 'below' | 'above' | 'unmeasured';

/** Each reading of the check named that `bandIssues` names, by its label, and which side of its band it lies on. */
function named(name: string, measures: BalanceMeasures): Record<string, Side> {
  const check = BAND_CHECKS.find((each) => each.name === name);
  if (check === undefined) throw new Error(`no check is named ${name}`);
  return Object.fromEntries(check.readings(measures).flatMap((reading) => (bandIssues([reading]).length === 0 ? [] : [[reading.label, sideOf(reading)]])));
}

function sideOf({ value, band }: Reading): Side {
  if (value === undefined || Number.isNaN(value)) return 'unmeasured';
  return value < band.min ? 'below' : 'above';
}

/** What the check named names with the numbers moved, over `fights`. */
function namedMoved(name: string, moves: readonly Move[], fights: RowFights = fewest(3)): Record<string, Side> {
  return whileMoved(moves, () => named(name, new BalanceMeasures(fights)));
}

/** Each row's first fights, at most `most` of them, fought on the rules as they stand then. */
function fewest(most: number): RowFights {
  const fights = chainsFromTheStart();
  return (scenario, count) => fights(scenario, Math.min(count, most));
}

/** The fights of spring's route, which none of the numbers its cases move reach, fought once for them all. */
const ROUTE_FIGHTS = fewest(5);

function healthTimes(kindIds: readonly MonsterKindId[], times: number): Move[] {
  return kindIds.map((kindId) => [monsterKind(kindId), { health: monsterKind(kindId).health * times }]);
}

/** A boss to which every dreamer after the first adds `share` of its health for one. */
function healthPerDreamer(kindId: MonsterKindId, share: number): Move {
  return [bossMoves(kindId)!.perDreamer, { health: share }];
}

function harmTimes(abilityId: AbilityId, times: number): Move {
  const { does } = ABILITIES[abilityId];
  if (does.kind !== 'harm' || typeof does.damage === 'number') throw new Error(`${abilityId} harms by no amount that grows with its rank`);
  return [does.damage, { atRank1: does.damage.atRank1 * times, perRank: does.damage.perRank * times }];
}

const MYSTIC_ABILITIES: readonly AbilityId[] = ['dream-bolt', 'weaken', 'ward', 'bind', 'veil', 'creeping-dark'];

describe('each band, with a number moved', () => {
  it(`fails "time to win alone against spring's ordinary nightmares: healer" with every kind at two fifths of its health`, () => {
    expect(namedMoved("time to win alone against spring's ordinary nightmares: healer", healthTimes(MONSTER_KIND_IDS, 0.4))).toMatchObject({
      "healer alone, ordinary nightmares of their level, the median over spring's kinds": 'below',
    });
  });

  it(`fails "time to win alone against spring's elites: healer" with every kind at two fifths of its health`, () => {
    expect(namedMoved("time to win alone against spring's elites: healer", healthTimes(MONSTER_KIND_IDS, 0.4))).toMatchObject({
      "healer alone, elites of their level, the median over spring's kinds": 'below',
    });
  });

  it(`fails "time to win against a boss alone: ver" with Ver at a quarter of her health`, () => {
    expect(namedMoved('time to win against a boss alone: ver', healthTimes(['ver'], 0.25))).toMatchObject({
      'fighter against the ver': 'below',
      'healer against the ver': 'below',
      'mystic against the ver': 'below',
    });
  });

  it.each([
    ['nothing', 0, 'below'],
    ['twice her health for one', 2, 'above'],
  ] as const)(
    'fails "time to win against a boss as three: hive-queen" with every dreamer after the first adding %s to the Hive Queen',
    (_adding, share, side) => {
      expect(namedMoved('time to win against a boss as three: hive-queen', [healthPerDreamer('hive-queen', share)])).toEqual({
        'fighter + healer + mystic against the hive-queen': side,
        'three against the hive-queen, the median over their parties': side,
      });
    },
  );

  it(`fails "time to win against a boss as three: hive-queen" with its row taken out of the results`, () => {
    const fights = fewest(3);
    const measures = new BalanceMeasures((scenario, count) => (scenario.encounter.kindId === 'hive-queen' ? [] : fights(scenario, count)));
    expect(named('time to win against a boss as three: hive-queen', measures)).toEqual({
      'fighter + healer + mystic against the hive-queen': 'unmeasured',
      'three against the hive-queen, the median over their parties': 'unmeasured',
    });
  });

  it(`fails "a fight and its rest alone, each role against the roles' mean" with Dream-Bolt three times as harmful`, () => {
    expect(namedMoved("a fight and its rest alone, each role against the roles' mean", [harmTimes('dream-bolt', 3)])).toMatchObject({
      "mystic alone, the median over spring's ordinary nightmares": 'below',
    });
  });

  it(`fails "the time to drive off one of each kind of a path's levels, each damage path against their mean" with a Shade thirty times as harmful`, () => {
    const moves: Move[] = [[PATHS.shade, { damage: PATHS.shade.damage * 30 }]];
    expect(namedMoved("the time to drive off one of each kind of a path's levels, each damage path against their mean", moves)).toMatchObject({
      'mystic-summoner alone': 'below',
    });
  });

  it(`fails "fights won alone on a path: fighter-tank" with the Skeleton Warrior at forty times its health`, () => {
    expect(namedMoved('fights won alone on a path: fighter-tank', healthTimes(['skeleton-warrior'], 40))).toMatchObject({
      'Older lands: skeleton-warrior, fighter-tank': 'below',
    });
  });

  it(`fails "minutes in each of spring's lands alone: fighter" with the Orchard Crows' refill thirty times as long`, () => {
    const moves: Move[] = [[monsterKind('orchard-crow'), { respawnSeconds: monsterKind('orchard-crow').respawnSeconds * 30 }]];
    expect(namedMoved("minutes in each of spring's lands alone: fighter", moves, ROUTE_FIGHTS)).toMatchObject({ 'fighter alone in Orchards': 'above' });
  });

  it(`fails "hours for the whole of spring alone: fighter" with every fight and rest twelve times as long`, () => {
    const longer = new BalanceMeasures((scenario, count) =>
      ROUTE_FIGHTS(scenario, count).map((fight) => ({ ...fight, seconds: fight.seconds * 12, restSeconds: fight.restSeconds * 12 })),
    );
    expect(named('hours for the whole of spring alone: fighter', longer)).toEqual({ 'fighter alone, hours for the route': 'above' });
  });

  it(`fails "each of spring's lands finished alone: fighter" with the Petal Wisp at fifty times its health`, () => {
    const wisps = fewest(5);
    const fights: RowFights = (scenario, count) => (scenario.encounter.kindId === 'petal-wisp' ? wisps : ROUTE_FIGHTS)(scenario, count);
    expect(namedMoved("each of spring's lands finished alone: fighter", healthTimes(['petal-wisp'], 50), fights)).toMatchObject({
      'fighter alone in BlossomMeadow, against the petal-wisp they fare worst against': 'below',
    });
  });

  it(`fails "the level on reaching each of spring's lands alone: fighter" with quests paying twice the experience`, () => {
    expect(namedMoved("the level on reaching each of spring's lands alone: fighter", [[paid, { quests: 2 }]], ROUTE_FIGHTS)).toMatchObject({
      "fighter alone reaching VersHeart, from its fights' level of 6": 'above',
    });
  });

  it(`fails "the level at spring's end alone: fighter" with quests paying three times the experience`, () => {
    expect(namedMoved("the level at spring's end alone: fighter", [[paid, { quests: 3 }]], ROUTE_FIGHTS)).toEqual({
      "fighter alone, the level at the route's end": 'above',
    });
  });

  it(`fails "an ability ready through a perfectly played sequence at level 18: mystic-shadow" with every ability costing a hundred times the Spirit`, () => {
    const moves: Move[] = MYSTIC_ABILITIES.map((abilityId) => [ABILITIES[abilityId], { cost: ABILITIES[abilityId].cost * 100 }]);
    expect(namedMoved('an ability ready through a perfectly played sequence at level 18: mystic-shadow', moves)).toEqual({
      'mystic-shadow against the skeleton-warrior, the share of the fight with an ability to press': 'below',
    });
  });

  it(`fails "a perfectly played sequence's gain at level 18: mystic-shadow" with Dream-Bolt three times as harmful`, () => {
    expect(namedMoved("a perfectly played sequence's gain at level 18: mystic-shadow", [harmTimes('dream-bolt', 3)])).toEqual({
      'mystic-shadow against the skeleton-warrior, harm over that of slot 1 with an ability now and then': 'above',
    });
  });

  it(`fails "short of Balance or stumbling at level 18: fighter-tank" with the Saber's swing costing four times the Balance`, () => {
    const { weapon } = BASE_ITEMS.sabre;
    const moves: Move[] = [[weapon, { balanceCost: weapon.balanceCost * 4 }]];
    expect(namedMoved('short of Balance or stumbling at level 18: fighter-tank', moves)).toEqual({
      'fighter-tank against the skeleton-warrior, the share of the fight short of Balance or stumbling': 'above',
    });
  });

  it(`fails "gaps in the sequence at spring's end: mystic" with every ability free and ready at once`, () => {
    const moves: Move[] = MYSTIC_ABILITIES.map((abilityId) => [ABILITIES[abilityId], { cost: 0, cooldownSeconds: 0 }]);
    expect(namedMoved("gaps in the sequence at spring's end: mystic", moves)).toEqual({
      'mystic alone at level 6, the share of the fight with an ability that harms or heals to press': 'above',
    });
  });

  it(`fails "the experience of mending a dreamer who holds a nightmare, against that of driving nightmares off: healer" with a nightmare driven off paying a hundredth`, () => {
    expect(
      namedMoved('the experience of mending a dreamer who holds a nightmare, against that of driving nightmares off: healer', [[paid, { nightmares: 0.01 }]]),
    ).toEqual({ 'a healer of level 6 mending a fighter who holds a plume-warden': 'above' });
  });
});
