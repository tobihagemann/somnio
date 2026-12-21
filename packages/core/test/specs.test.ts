import { ROLES, SPECS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { abilitiesTaught } from '../src/abilities.ts';
import { statsOf } from '../src/combat.ts';
import { NO_PROGRESSION } from '../src/progression.ts';
import type { Progression } from '../src/progression.ts';
import {
  EMPTY_BAR,
  OWN_BAR,
  SPEC_GRANTS,
  activeBuild,
  chooseSpec,
  isBarKey,
  learnTalent,
  mayPlace,
  progressionMessage,
  progressionOf,
  resetBuild,
  specRefusal,
  specRole,
  specsOf,
  withBar,
} from '../src/specs.ts';
import type { Bar } from '../src/specs.ts';
import { takenRank } from '../src/talents.ts';
import { talents } from './support/talents.ts';

const fighter = (level: number, held: Parameters<typeof talents>[0], bars: Progression['bars'] = {}): Progression => ({
  ...NO_PROGRESSION,
  level,
  role: 'fighter',
  talents: talents(held),
  bars,
});

const bar = (...places: Bar): Bar => [...places, ...EMPTY_BAR].slice(0, EMPTY_BAR.length);

describe('the paths', () => {
  it('divides each role into two paths of its own, every path one role’s', () => {
    for (const role of ROLES) {
      expect(specsOf(role)).toHaveLength(2);
      for (const spec of specsOf(role)) expect(specRole(spec)).toBe(role);
    }
    expect([...ROLES.flatMap(specsOf)].sort()).toEqual([...SPECS].sort());
  });

  it('keys a bar by a path or the dreamer’s own, and nothing else', () => {
    for (const key of [OWN_BAR, ...SPECS]) expect(isBarKey(key)).toBe(true);
    expect(isBarKey('fighter')).toBe(false);
    expect(isBarKey('toString')).toBe(false);
  });

  it('lets a dreamer take a path of their role from level 10', () => {
    expect(specRefusal(fighter(10, { strike: 1 }), 'fighter-tank')).toBeUndefined();
    expect(specRefusal(fighter(9, { strike: 1 }), 'fighter-tank')).toBe('level');
    expect(specRefusal(fighter(30, { strike: 1 }), 'healer-mender')).toBe('role');
    expect(specRefusal({ ...NO_PROGRESSION, level: 30 }, 'fighter-tank')).toBe('role');
  });

  it('offers the Mystics both their paths', () => {
    const mystic: Progression = { ...NO_PROGRESSION, role: 'mystic', level: 10 };
    expect(specRefusal(mystic, 'mystic-shadow')).toBeUndefined();
    expect(specRefusal(mystic, 'mystic-summoner')).toBeUndefined();
  });

  it('gives each path an ability of its own and names its passive, and the Shadecaller two abilities and no passive', () => {
    for (const spec of SPECS.filter((other) => other !== 'mystic-summoner')) {
      expect(SPEC_GRANTS[spec].abilities, spec).toHaveLength(1);
      expect(SPEC_GRANTS[spec].passiveKey, spec).toBeDefined();
    }
    expect(SPEC_GRANTS['mystic-summoner']).toEqual({ labelKey: 'Shadecaller', abilities: ['call-shade', 'recall-shade'] });
  });
});

describe('the build in use', () => {
  it('reads only the talents of the role’s tree, so a talent of another tree counts nowhere', () => {
    const progression = fighter(12, { strike: 2, depth: 5, renewal: 1 }, { [OWN_BAR]: bar('renewal') });
    const build = activeBuild(progression);
    expect(build.talents).toEqual(talents({ strike: 2 }));
    expect(build.bar).toEqual(EMPTY_BAR);
    expect(statsOf({}, build).mendDepth).toBe(0);
  });

  it('uses the dreamer’s own bar until they take a path, then that path’s', () => {
    const own = bar('cleave');
    const tank = bar(undefined, 'cleave');
    const progression = fighter(10, { strike: 1, cleave: 1 }, { [OWN_BAR]: own, 'fighter-tank': tank });
    expect(activeBuild(progression).bar).toEqual(own);
    expect(activeBuild({ ...progression, spec: 'fighter-tank' }).bar).toEqual(tank);
  });

  it('leaves empty each place holding an ability the build does not know, and reads a bar never begun as empty', () => {
    expect(activeBuild(fighter(10, { strike: 1 }, { [OWN_BAR]: bar('cleave', 'lunge') })).bar).toEqual(EMPTY_BAR);
    expect(activeBuild(fighter(10, { strike: 1, cleave: 1 })).bar).toEqual(EMPTY_BAR);
  });
});

describe('learning', () => {
  it('puts an ability newly learned on the first empty place of the bar in use', () => {
    const learned = learnTalent(fighter(10, { strike: 2 }, { [OWN_BAR]: bar(undefined, 'lunge') }), 'cleave');
    expect(learned.bars[OWN_BAR]).toEqual(bar('cleave'));
  });

  it('moves nothing for a further rank, or a talent that teaches no ability', () => {
    const held = fighter(10, { strike: 2, cleave: 1 }, { [OWN_BAR]: bar(undefined, 'cleave') });
    expect(learnTalent(held, 'cleave').bars[OWN_BAR]).toEqual(bar(undefined, 'cleave'));
    expect(learnTalent(held, 'guard').bars[OWN_BAR]).toEqual(bar(undefined, 'cleave'));
  });

  it('puts the trial’s first talent’s ability on a bar never begun', () => {
    expect(learnTalent({ ...NO_PROGRESSION, role: 'mystic' }, 'ward').bars[OWN_BAR]).toEqual(bar('ward'));
  });
});

describe('a reset', () => {
  it('takes back the role’s tree, emptying the places of the abilities it taught, and keeps every other tree’s talents', () => {
    const reset = resetBuild(fighter(10, { strike: 2, cleave: 1, touch: 1 }, { [OWN_BAR]: bar('cleave') }), 'fighter');
    expect(reset.talents).toEqual(talents({ touch: 1, strike: 1 }));
    expect(reset.bars[OWN_BAR]).toEqual(EMPTY_BAR);
  });

  it('keeps an emptied place empty once the ability is learned again, and gives it the first empty place', () => {
    const reset = resetBuild(fighter(10, { strike: 2, cleave: 1 }, { [OWN_BAR]: bar(undefined, undefined, 'cleave') }), 'fighter');
    expect(learnTalent(reset, 'cleave').bars[OWN_BAR]).toEqual(bar('cleave'));
  });
});

describe('choosing a path', () => {
  const before = fighter(12, { strike: 2, cleave: 1 }, { [OWN_BAR]: bar(undefined, 'cleave') });

  it('begins a path taken for the first time from the bar in use, the ability it gives taking the first empty place', () => {
    const chosen = chooseSpec(before, 'fighter-blades');
    expect(chosen.spec).toBe('fighter-blades');
    expect(chosen.bars['fighter-blades']).toEqual(bar('flurry', 'cleave'));
    expect(chosen.bars[OWN_BAR]).toEqual(bar(undefined, 'cleave'));
  });

  it('leaves the ability a path gives waiting in the book when the bar in use is full', () => {
    const full = fighter(
      12,
      { strike: 2, guard: 1, 'balance-recovery': 1, cleave: 1, brace: 1, lunge: 1, rally: 1, challenge: 1 },
      {
        [OWN_BAR]: bar('cleave', 'brace', 'lunge', 'rally', 'challenge'),
      },
    );
    const chosen = chooseSpec(full, 'fighter-tank');
    expect(chosen.bars['fighter-tank']).toEqual(bar('cleave', 'brace', 'lunge', 'rally', 'challenge'));
    expect(abilitiesTaught(activeBuild(chosen))).toContain('shield-wall');
  });

  it('brings a path taken before back with its bar as it was left, an emptied place included', () => {
    const tank = withBar(chooseSpec(before, 'fighter-tank'), EMPTY_BAR);
    const blades = withBar(chooseSpec(tank, 'fighter-blades'), bar('cleave'));
    expect(blades.bars['fighter-blades']).toEqual(bar('cleave'));
    expect(chooseSpec(blades, 'fighter-tank').bars['fighter-tank']).toEqual(EMPTY_BAR);
    expect(chooseSpec(chooseSpec(blades, 'fighter-tank'), 'fighter-blades').bars['fighter-blades']).toEqual(bar('cleave'));
  });

  it('empties a returning path’s places whose abilities a reset took meanwhile', () => {
    const blades = chooseSpec(chooseSpec(before, 'fighter-tank'), 'fighter-blades');
    const reset = resetBuild(blades, 'fighter');
    expect(chooseSpec(reset, 'fighter-tank').bars['fighter-tank']).toEqual(bar('shield-wall'));
  });

  it('counts the talents of a path not in use nowhere, and a reset leaves them alone', () => {
    const blades: Progression = { ...fighter(14, { strike: 1, 'broad-wall': 2, 'alternating-hands': 1 }), spec: 'fighter-blades' };
    expect(activeBuild(blades).talents).toEqual(talents({ strike: 1, 'alternating-hands': 1 }));
    expect(activeBuild(blades).granted).toEqual(['flurry']);
    const reset = resetBuild(blades, 'fighter');
    expect(takenRank(reset.talents, 'broad-wall')).toBe(2);
    expect(takenRank(reset.talents, 'alternating-hands')).toBe(0);
  });
});

describe('placing the bar', () => {
  const build = activeBuild(fighter(10, { strike: 2, cleave: 1, lunge: 1 }));

  it('takes five places, each empty or an ability the build knows', () => {
    expect(mayPlace(build, bar('lunge', undefined, 'cleave'))).toBe(true);
    expect(mayPlace(build, EMPTY_BAR)).toBe(true);
  });

  it.each([
    ['an ability the build does not know', bar('brace')],
    ['an ability on two places', bar('cleave', 'cleave')],
    ['six places', [...EMPTY_BAR, undefined]],
    ['four places', EMPTY_BAR.slice(1)],
  ] as const)('refuses %s', (_label, places) => {
    expect(mayPlace(build, places)).toBe(false);
  });
});

describe('the progression frame', () => {
  it('carries every talent, the path in use, and the bar in use as the build reads it, which the client reads back as its build', () => {
    const progression: Progression = {
      ...fighter(12, { strike: 2, cleave: 1, touch: 1 }, { [OWN_BAR]: bar('lunge'), 'fighter-tank': bar('brace', 'cleave') }),
      spec: 'fighter-tank',
    };
    const message = progressionMessage(progression);
    expect(message).toEqual({
      level: 12,
      experience: 0,
      role: 'fighter',
      spec: 'fighter-tank',
      talents: talents({ strike: 2, cleave: 1, touch: 1 }),
      bar: [{}, { abilityId: 'cleave' }, {}, {}, {}],
    });
    expect(activeBuild(progressionOf(message))).toEqual(activeBuild(progression));
  });
});
