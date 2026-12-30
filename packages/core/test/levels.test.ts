import { LEVEL_CAP } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { NO_STATS } from '../src/items.ts';
import { SEASONS } from '../src/lands.ts';
import {
  SEASON_LEVELS,
  bountyExperience,
  companionShare,
  darkHarm,
  conColorOf,
  experienceToNext,
  gained,
  grayGap,
  isLevel,
  killExperience,
  levelStats,
  mendExperience,
  nightmareExperience,
  questExperience,
  questPay,
  tierBand,
  turnInLevel,
} from '../src/levels.ts';
import { monsterKind } from '../src/monsterKinds.ts';
import { quest } from '../src/quests.ts';

describe('the season bands', () => {
  it("runs each season's band on from the one before, from level 1 to the cap", () => {
    const bands = [...SEASONS, 'sleeper' as const].map((season) => SEASON_LEVELS[season]);
    expect(bands[0]!.first).toBe(1);
    for (const [index, band] of bands.entries()) {
      expect(band.last).toBeGreaterThanOrEqual(band.first);
      if (index > 0) expect(band.first).toBe(bands[index - 1]!.last + 1);
    }
    expect(bands.at(-1)!.last).toBe(LEVEL_CAP);
  });
});

describe('tierBand', () => {
  it("gives each tier the band of the season whose tier it is, and the fifth the Sleeper's dungeon's", () => {
    expect([1, 2, 3, 4, 5].map((tier) => tierBand(tier as 1 | 2 | 3 | 4 | 5))).toEqual([
      SEASON_LEVELS.spring,
      SEASON_LEVELS.summer,
      SEASON_LEVELS.autumn,
      SEASON_LEVELS.winter,
      SEASON_LEVELS.sleeper,
    ]);
  });
});

describe('isLevel', () => {
  it('admits the whole numbers from 1 to the cap alone', () => {
    expect([1, LEVEL_CAP].map(isLevel)).toEqual([true, true]);
    expect([0, LEVEL_CAP + 1, 2.5, Number.NaN].map(isLevel)).toEqual([false, false, false, false]);
  });
});

describe('the level curve', () => {
  it('counts an even kill as 45 and 5 a level', () => {
    expect(killExperience(1)).toBe(50);
    expect(killExperience(30)).toBe(195);
  });

  it('asks about 32 even kills of the first level and 60 of the last before the cap, and nothing at the cap', () => {
    expect(experienceToNext(1)).toBe(50 * 32);
    expect(experienceToNext(29)).toBe(190 * 60);
    expect(experienceToNext(LEVEL_CAP)).toBeUndefined();
  });
});

describe('gained', () => {
  it('adds the amount within a level', () => {
    expect(gained(1, 100, 50)).toEqual({ level: 1, experience: 150 });
  });

  it('rises through each level the amount fills, keeping what is left over', () => {
    expect(gained(1, 1550, 100)).toEqual({ level: 2, experience: 50 });
    expect(gained(1, 0, 13_025)).toEqual({ level: 7, experience: 0 });
  });

  it('carries a stored excess over with nothing added, as after a retune', () => {
    expect(gained(2, 5000, 0)).toEqual({ level: 4, experience: 5000 - 1815 - 2040 });
  });

  it('stops at the cap and gathers nothing there', () => {
    expect(gained(29, 11_000, 500)).toEqual({ level: LEVEL_CAP, experience: 0 });
    expect(gained(LEVEL_CAP, 0, 999)).toEqual({ level: LEVEL_CAP, experience: 0 });
  });
});

describe('grayGap', () => {
  it('widens from 5 to 6 past level 10 and to 7 past level 20', () => {
    expect([1, 10, 11, 20, 21, 30].map(grayGap)).toEqual([5, 5, 6, 6, 7, 7]);
  });
});

describe('nightmareExperience', () => {
  it('pays a kill of the level for an even nightmare, twice it for an elite, and five times for a boss', () => {
    expect(nightmareExperience(5, 'nightmare', 5)).toBe(70);
    expect(nightmareExperience(5, 'elite', 5)).toBe(140);
    expect(nightmareExperience(5, 'boss', 5)).toBe(350);
  });

  it('pays 5% more a level above, up to four, at no more than four above', () => {
    expect(nightmareExperience(7, 'nightmare', 5)).toBeCloseTo(80 * 1.1, 9);
    expect(nightmareExperience(9, 'nightmare', 5)).toBeCloseTo(90 * 1.2, 9);
    expect(nightmareExperience(12, 'nightmare', 5)).toBeCloseTo(90 * 1.2, 9);
  });

  it('falls evenly below to nothing once the nightmare is gray', () => {
    expect(nightmareExperience(3, 'nightmare', 5)).toBeCloseTo(60 * 0.6, 9);
    expect(nightmareExperience(1, 'nightmare', 5)).toBeCloseTo(50 * 0.2, 9);
    expect(nightmareExperience(1, 'boss', 6)).toBe(0);
    expect(nightmareExperience(6, 'nightmare', 11)).toBeCloseTo(75 / 6, 9);
    expect(nightmareExperience(5, 'nightmare', 11)).toBe(0);
  });
});

describe('conColorOf', () => {
  it('reads red from 4 above, orange 2 or 3 above, yellow within 1, and green below that', () => {
    expect([9, 8, 7, 6, 5, 4, 3, 1].map((level) => conColorOf(level, 5))).toEqual(['red', 'orange', 'orange', 'yellow', 'yellow', 'yellow', 'green', 'green']);
  });

  it('reads gray from the gray gap below, which widens with the level', () => {
    expect(conColorOf(1, 6)).toBe('gray');
    expect(conColorOf(5, 10)).toBe('gray');
    expect(conColorOf(6, 11)).toBe('green');
    expect(conColorOf(5, 11)).toBe('gray');
    expect(conColorOf(15, 21)).toBe('green');
    expect(conColorOf(14, 21)).toBe('gray');
  });
});

describe('companionShare', () => {
  it('adds a tenth for each other sharer, up to three', () => {
    expect([0, 1, 2, 3, 4].map(companionShare).map((share) => Math.round(share * 10) / 10)).toEqual([1, 1.1, 1.2, 1.3, 1.3]);
  });
});

describe('darkHarm', () => {
  it('grows a Mystic’s dark harm by 10% a level above the first', () => {
    expect(darkHarm(1)).toBe(1);
    expect(darkHarm(10)).toBeCloseTo(1.9);
    expect(darkHarm(30)).toBeCloseTo(3.9);
  });
});

describe('levelStats', () => {
  it('adds 2 Health, 1 Balance, and 1 Spirit a level above the first', () => {
    expect(levelStats(1)).toEqual(NO_STATS);
    expect(levelStats(7)).toEqual({ ...NO_STATS, healthMax: 12, balanceMax: 6, spiritMax: 6 });
  });
});

describe('mendExperience', () => {
  it("pays an even nightmare's worth for each 80 health of its harm mended, a quarter for mending oneself, and nothing for a gray one's", () => {
    expect(mendExperience(80, 5, 5, false)).toBe(70);
    expect(mendExperience(8, 5, 5, false)).toBeCloseTo(7, 9);
    expect(mendExperience(80, 5, 5, true)).toBe(17.5);
    expect(mendExperience(80, 1, 6, false)).toBe(0);
  });
});

describe('questExperience', () => {
  const spring = questPay('spring');

  it("pays by spring's row in a season with no pay of its own yet, the turn into it, the Sleeper's dungeon, and outside every land", () => {
    const seasons = ['autumn', 'winter', { turn: ['summer', 'autumn'] }, 'sleeper', undefined] as const;
    expect(seasons.map(questPay)).toEqual(seasons.map(() => spring));
    expect(questPay({ turn: ['spring', 'summer'] })).toEqual(questPay('summer'));
    expect(questPay('summer')).not.toEqual(spring);
  });

  it("gives the errand's pay for a quest that only sends the dreamer somewhere, at the first level of the band of its season, or 1 outside every land", () => {
    expect(quest('a-word-to-the-orchards').objectives.map(({ kind }) => kind)).toEqual(['visit']);
    expect(questExperience(quest('a-word-to-the-orchards'))).toBe(spring.errand * 50);
    expect(
      questExperience({ objectives: [{ kind: 'reach', sector: 'Graveyard', labelKey: '' }], giver: 'npc:Graveyard/memor', turnIn: 'npc:Graveyard/memor' }),
    ).toBe(spring.errand * 50);
  });

  it("gives the task's pay, in kills of the highest level among the kinds it asks for", () => {
    const asked = quest('the-strangled-town').objectives.flatMap((objective) => ('monsterKind' in objective ? [objective.monsterKind] : []));
    const level = Math.max(...asked.map((kind) => monsterKind(kind).level));
    expect(questExperience(quest('the-strangled-town'))).toBe(spring.task * killExperience(level));
    expect(questExperience(quest('drawing-back-task'))).toBe(spring.task * 50);
  });

  it('pays by the season of the land it is given in, a boss alike in each', () => {
    const errand = { objectives: [{ kind: 'visit' as const, carrier: 'npc:BeeFields/mellita', labelKey: '' }], turnIn: 'npc:BeeFields/mellita' };
    expect(questExperience({ ...errand, giver: 'npc:EarlySummer/faenia' })).toBe(0.5 * killExperience(6));
    expect(questExperience({ ...errand, giver: 'npc:Orchards/pomaria' })).toBe(spring.errand * killExperience(1));
    expect(questExperience(quest('red-for-sana'))).toBe(killExperience(7));
    expect(questExperience(quest('the-loudest-cricket'))).toBe(killExperience(monsterKind('scythe-cricket').level));
    const boss = { objectives: [{ kind: 'driveOff' as const, monsterKind: 'aestas' as const, count: 1, labelKey: '' }] };
    expect(questExperience({ ...boss, giver: 'npc:AestasHeart/litora', turnIn: 'npc:AestasHeart/litora' })).toBe(
      6 * killExperience(monsterKind('aestas').level),
    );
  });

  it('stands, asking for no kind, at the higher level of the lands it is given and turned in at, a turn at the last of its band', () => {
    expect([turnInLevel('red-for-sana'), quest('red-for-sana').turnIn]).toEqual([7, 'npc:EdariaHealerHall/sana']);
    expect([turnInLevel('south-of-the-gate'), quest('south-of-the-gate').giver]).toEqual([7, 'npc:EdariaSquare/unda']);
    expect(turnInLevel('smoke-for-the-swarm')).toBe(6);
  });

  it("stands, asking for no kind in one of summer's outer lands, at that land's own level", () => {
    expect((['dig-out-the-well', 'names-under-the-salt', 'false-lights'] as const).map(turnInLevel)).toEqual([10, 11, 12]);
    expect([turnInLevel('salt-and-silence'), turnInLevel('viators-lost-load')], 'the higher of its two lands').toEqual([11, 10]);
  });

  it('gives six kills of the level of a boss it asks for', () => {
    expect(questExperience(quest('soothing-ver'))).toBe(6 * killExperience(monsterKind('ver').level));
  });
});

describe('bountyExperience', () => {
  it('gives half an ordinary nightmare of its kind for each it asks, read against the dreamer, and none once it is gray', () => {
    const level = monsterKind('melt-newt').level;
    expect(bountyExperience({ monsterKind: 'melt-newt', count: 3 }, level)).toBe((3 * killExperience(level)) / 2);
    expect(bountyExperience({ monsterKind: 'melt-newt', count: 3 }, level + 5)).toBe(0);
  });
});
