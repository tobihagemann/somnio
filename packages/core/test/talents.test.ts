import { LEVEL_CAP, ROLES, SPECS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { nightmareExperience } from '../src/levels.ts';
import { MONSTER_KINDS } from '../src/monsterKinds.ts';
import { isSpec, specRole } from '../src/specs.ts';
import {
  FIRST_TALENT,
  TALENT_IDS,
  deepenedTalent,
  isTalentId,
  mayTake,
  pointsLeft,
  pointsSpent,
  pointsSpentInBuild,
  resetTalents,
  roleTreePoints,
  specTreePoints,
  takeTalent,
  takenRank,
  talent,
  talentRefusal,
} from '../src/talents.ts';
import type { HeldTalent, TalentId } from '../src/talents.ts';
import { talents } from './support/talents.ts';

/** The talents grouped by a key of each. */
function groupedBy(ids: readonly TalentId[], key: (id: TalentId) => string): TalentId[][] {
  const groups = new Map<string, TalentId[]>();
  for (const id of ids) groups.set(key(id), [...(groups.get(key(id)) ?? []), id]);
  return [...groups.values()];
}

/** What the trial leaves a dreamer of the role: its first talent at its free rank. */
const trialOf = (role: (typeof ROLES)[number]): HeldTalent[] => [{ talentId: FIRST_TALENT[role], rank: 1 }];

/** The talents a dreamer of the role and level holds after taking each rank in turn, every one of which they may take as they come to it. */
function takenInTurn(role: (typeof ROLES)[number], level: number, order: readonly TalentId[]): HeldTalent[] {
  return order.reduce((held, talentId) => {
    expect(talentRefusal({ role, spec: undefined, level, talents: held }, talentId), talentId).toBeUndefined();
    return takeTalent(held, talentId);
  }, trialOf(role));
}

describe('the role trees', () => {
  /** Each row and need is the tree's in Docs/TALENTS.md, so a talent opens where the talent window draws it. */
  it("pins each talent's last rank, the points its row asks, what it needs, its either-or, and what it deepens", () => {
    expect(
      Object.fromEntries(
        TALENT_IDS.map((id) => {
          const { maxRank, opensAfter, needs, choice, deepens } = talent(id);
          return [id, { maxRank, opensAfter, needs, choice, deepens }];
        }),
      ),
    ).toEqual({
      strike: { maxRank: 5, opensAfter: 0 },
      guard: { maxRank: 3, opensAfter: 0 },
      'balance-recovery': { maxRank: 3, opensAfter: 0 },
      toughening: { maxRank: 3, opensAfter: 0 },
      lunge: { maxRank: 3, opensAfter: 2, needs: { talentId: 'strike', rank: 2 } },
      brace: { maxRank: 3, opensAfter: 2, needs: { talentId: 'guard', rank: 1 } },
      rally: { maxRank: 3, opensAfter: 2, needs: { talentId: 'balance-recovery', rank: 1 } },
      cleave: { maxRank: 3, opensAfter: 2 },
      challenge: { maxRank: 1, opensAfter: 4, needs: { talentId: 'brace', rank: 1 } },
      'follow-through': { maxRank: 3, opensAfter: 4, needs: { talentId: 'cleave', rank: 1 } },
      'keen-eye': { maxRank: 3, opensAfter: 4 },
      momentum: { maxRank: 2, opensAfter: 6, choice: 'momentum-or-true-aim' },
      'true-aim': { maxRank: 2, opensAfter: 6, choice: 'momentum-or-true-aim' },
      touch: { maxRank: 3, opensAfter: 0 },
      depth: { maxRank: 5, opensAfter: 0 },
      renewal: { maxRank: 3, opensAfter: 0 },
      'healer-spirit-deepening': { maxRank: 3, opensAfter: 0 },
      'drawing-back': { maxRank: 1, opensAfter: 2, needs: { talentId: 'touch', rank: 2 } },
      radiance: { maxRank: 3, opensAfter: 2, needs: { talentId: 'depth', rank: 1 } },
      'drawn-breath': { maxRank: 2, opensAfter: 2, choice: 'drawn-breath-or-giving-hands' },
      'giving-hands': { maxRank: 2, opensAfter: 2, choice: 'drawn-breath-or-giving-hands' },
      'deep-mend': { maxRank: 3, opensAfter: 4 },
      calm: { maxRank: 1, opensAfter: 4 },
      'welling-light': { maxRank: 3, opensAfter: 4 },
      ward: { maxRank: 3, opensAfter: 0 },
      'dream-bolt': { maxRank: 3, opensAfter: 0 },
      'gathered-dreams': { maxRank: 2, opensAfter: 0, choice: 'gathered-dreams-or-listening', deepens: 'dream-bolt' },
      listening: { maxRank: 2, opensAfter: 0, choice: 'gathered-dreams-or-listening' },
      weaken: { maxRank: 3, opensAfter: 2 },
      'sense-the-fallen': { maxRank: 1, opensAfter: 2 },
      'mystic-spirit-deepening': { maxRank: 3, opensAfter: 2 },
      bind: { maxRank: 3, opensAfter: 4, needs: { talentId: 'weaken', rank: 1 } },
      veil: { maxRank: 1, opensAfter: 4, needs: { talentId: 'bind', rank: 1 } },
      'no-escape': { maxRank: 2, opensAfter: 6, needs: { talentId: 'bind', rank: 1 }, deepens: 'dream-bolt' },
      'broad-wall': { maxRank: 2, opensAfter: 0 },
      'carrying-voice': { maxRank: 2, opensAfter: 0, deepens: 'challenge' },
      'sure-step': { maxRank: 1, opensAfter: 2, choice: 'sure-step-or-dig-in', deepens: 'brace' },
      'dig-in': { maxRank: 1, opensAfter: 2, choice: 'sure-step-or-dig-in', deepens: 'brace' },
      riposte: { maxRank: 2, opensAfter: 2 },
      'stand-between': { maxRank: 2, opensAfter: 4 },
      'last-stand': { maxRank: 1, opensAfter: 6, choice: 'last-stand-or-rousing-wall' },
      'rousing-wall': { maxRank: 1, opensAfter: 6, choice: 'last-stand-or-rousing-wall' },
      'alternating-hands': { maxRank: 2, opensAfter: 0 },
      'running-start': { maxRank: 2, opensAfter: 0, deepens: 'lunge' },
      'whirling-cleave': { maxRank: 1, opensAfter: 2, choice: 'whirling-cleave-or-single-minded', deepens: 'cleave' },
      'single-minded': { maxRank: 1, opensAfter: 2, choice: 'whirling-cleave-or-single-minded' },
      unbroken: { maxRank: 2, opensAfter: 2 },
      sidestep: { maxRank: 2, opensAfter: 4, deepens: 'lunge' },
      'heat-of-battle': { maxRank: 1, opensAfter: 4 },
      'borrowed-time': { maxRank: 1, opensAfter: 6, choice: 'borrowed-time-or-finishing-blows' },
      'finishing-blows': { maxRank: 1, opensAfter: 6, choice: 'borrowed-time-or-finishing-blows' },
      'far-light': { maxRank: 2, opensAfter: 0 },
      afterglow: { maxRank: 2, opensAfter: 0 },
      unhurried: { maxRank: 1, opensAfter: 2, choice: 'unhurried-or-swift-light', deepens: 'deep-mend' },
      'swift-light': { maxRank: 1, opensAfter: 2, choice: 'unhurried-or-swift-light', deepens: 'deep-mend' },
      overflow: { maxRank: 2, opensAfter: 2 },
      'swift-return': { maxRank: 2, opensAfter: 4, deepens: 'drawing-back' },
      'full-moon': { maxRank: 1, opensAfter: 6, choice: 'full-moon-or-pool-of-light' },
      'pool-of-light': { maxRank: 1, opensAfter: 6, choice: 'full-moon-or-pool-of-light' },
      'wide-moonlight': { maxRank: 2, opensAfter: 0 },
      'rising-moon': { maxRank: 2, opensAfter: 0 },
      'shining-arc': { maxRank: 1, opensAfter: 2, choice: 'shining-arc-or-silver-skin' },
      'silver-skin': { maxRank: 1, opensAfter: 2, choice: 'shining-arc-or-silver-skin' },
      'strength-in-need': { maxRank: 2, opensAfter: 2 },
      'renewing-blows': { maxRank: 2, opensAfter: 4, deepens: 'renewal' },
      moonflare: { maxRank: 1, opensAfter: 4 },
      'last-light': { maxRank: 1, opensAfter: 6, choice: 'last-light-or-heavy-moon' },
      'heavy-moon': { maxRank: 1, opensAfter: 6, choice: 'last-light-or-heavy-moon' },
      'unseen-hand': { maxRank: 2, opensAfter: 0 },
      'wandering-dark': { maxRank: 2, opensAfter: 0 },
      'split-bolt': { maxRank: 1, opensAfter: 2, choice: 'split-bolt-or-cold-grasp', deepens: 'dream-bolt' },
      'cold-grasp': { maxRank: 1, opensAfter: 2, choice: 'split-bolt-or-cold-grasp', deepens: 'dream-bolt' },
      'gift-of-the-dark': { maxRank: 2, opensAfter: 2 },
      'shared-secret': { maxRank: 2, opensAfter: 4 },
      'long-night': { maxRank: 1, opensAfter: 6, choice: 'long-night-or-sudden-night', deepens: 'dream-bolt' },
      'sudden-night': { maxRank: 1, opensAfter: 6, choice: 'long-night-or-sudden-night', deepens: 'weaken' },
      'shared-ward': { maxRank: 2, opensAfter: 0, deepens: 'ward' },
      'parting-grip': { maxRank: 2, opensAfter: 0 },
      'giving-shade': { maxRank: 1, opensAfter: 2, choice: 'giving-shade-or-defiant-shade' },
      'defiant-shade': { maxRank: 1, opensAfter: 2, choice: 'giving-shade-or-defiant-shade' },
      'leaping-shade': { maxRank: 2, opensAfter: 2 },
      'last-farewell': { maxRank: 2, opensAfter: 4 },
      'in-your-place': { maxRank: 1, opensAfter: 6, choice: 'in-your-place-or-one-mind' },
      'one-mind': { maxRank: 1, opensAfter: 6, choice: 'in-your-place-or-one-mind', deepens: 'dream-bolt' },
    });
  });

  it("deepens only a talent of its own role's tree", () => {
    for (const id of TALENT_IDS) {
      const deepens = talent(id).deepens;
      if (deepens === undefined) continue;
      expect(deepenedTalent(id), id).toBe(deepens);
      const { tree } = talent(id);
      expect(talent(deepenedTalent(id)!).tree, id).toBe(isSpec(tree) ? specRole(tree) : tree);
    }
  });

  /** A reset takes back a role's tree alone, so a talent of a path's tree that needed one of the role's would be stranded. */
  it('needs only talents of its own tree, at a rank they reach, so resetting the role tree can never strand a path', () => {
    for (const id of TALENT_IDS) {
      const needs = talent(id).needs;
      if (needs === undefined) continue;
      expect(isTalentId(needs.talentId), id).toBe(true);
      const needed = talent(needs.talentId as TalentId);
      expect([needed.tree, needs.rank <= needed.maxRank, needed.opensAfter <= talent(id).opensAfter], id).toEqual([talent(id).tree, true, true]);
    }
  });

  it('pairs each either-or, two talents of one tree in one row', () => {
    const choices = TALENT_IDS.filter((id) => talent(id).choice !== undefined);
    for (const pair of groupedBy(choices, (id) => talent(id).choice!)) {
      expect(pair.length, pair[0]).toBe(2);
      expect(new Set(pair.map((id) => `${talent(id).tree} ${talent(id).opensAfter}`)).size, pair[0]).toBe(1);
    }
  });

  /** Something is always left out: no built land pays a dreamer far enough to fill a tree. */
  it('holds more ranks in each role tree than the points of the highest level built content pays toward', () => {
    const strongest = Math.max(...Object.values(MONSTER_KINDS).map((kind) => kind.level));
    const highest =
      Array.from({ length: LEVEL_CAP }, (_, index) => index + 1).find((level) => nightmareExperience(strongest, 'boss', level) === 0) ?? LEVEL_CAP;
    for (const role of ROLES) {
      const ids = TALENT_IDS.filter((id) => talent(id).tree === role);
      const points = groupedBy(ids, (id) => talent(id).choice ?? id).reduce((sum, group) => sum + Math.max(...group.map((id) => talent(id).maxRank)), 0) - 1;
      expect(points, role).toBeGreaterThan(roleTreePoints(highest));
    }
    for (const spec of SPECS.filter((built) => TALENT_IDS.some((id) => talent(id).tree === built))) {
      const ids = TALENT_IDS.filter((id) => talent(id).tree === spec);
      const points = groupedBy(ids, (id) => talent(id).choice ?? id).reduce((sum, group) => sum + Math.max(...group.map((id) => talent(id).maxRank)), 0);
      expect(points, spec).toBeGreaterThan(specTreePoints(highest));
    }
  });

  it('gives the trial its role first talent, a talent of that role', () => {
    for (const role of ROLES) expect(talent(FIRST_TALENT[role]).tree).toBe(role);
  });

  it('knows the talents, and nothing inherited from an object', () => {
    expect(isTalentId('follow-through')).toBe(true);
    expect(isTalentId('followThrough')).toBe(false);
    expect(isTalentId('toString')).toBe(false);
  });
});

describe('the points', () => {
  it('gives a role point a level from 2 to 9, then a path point each even level and a role point each odd one', () => {
    const levels = [1, 2, 7, 9, 10, 11, 12, 24, 30];
    expect(levels.map(roleTreePoints)).toEqual([0, 1, 6, 8, 8, 9, 9, 15, 18]);
    expect(levels.map(specTreePoints)).toEqual([0, 0, 0, 0, 1, 1, 2, 8, 11]);
  });

  it('gives one point a level from level 2, and none at level 1', () => {
    for (let level = 1; level <= LEVEL_CAP; level += 1) expect(roleTreePoints(level) + specTreePoints(level), String(level)).toBe(level - 1);
  });

  it("counts the ranks spent in a tree, the trial's free rank costing none", () => {
    expect(pointsSpent(talents({ strike: 3, guard: 2, touch: 1 }), 'fighter')).toBe(4);
    expect(pointsSpent(talents({ guard: 2 }), 'fighter')).toBe(2);
    expect(pointsSpent(talents({ strike: 3 }), 'healer')).toBe(0);
  });

  it("counts the points spent and left in the role's tree and the tree of the path in use alone, the other path's points left out", () => {
    const held = talents({ strike: 3, guard: 2, riposte: 2, 'alternating-hands': 1 });
    expect([pointsSpentInBuild(held, 'fighter', undefined), pointsSpentInBuild(held, 'fighter', 'fighter-tank')]).toEqual([4, 6]);
    expect(pointsSpentInBuild(held, 'fighter', 'fighter-blades')).toBe(5);
    // Level 12 gives 9 role points and 2 for each path.
    expect([
      pointsLeft(held, 'fighter', undefined, 12),
      pointsLeft(held, 'fighter', 'fighter-tank', 12),
      pointsLeft(held, 'fighter', 'fighter-blades', 12),
    ]).toEqual([5, 5, 6]);
  });
});

describe('taking a talent', () => {
  const fighter = { role: 'fighter' as const, spec: undefined, level: 30 };

  it.each([
    ["one of another role's tree", talents({ strike: 1 }), 'touch', 'tree'],
    ['one held at its last rank', talents({ strike: 5 }), 'strike', 'full'],
    ['one whose row its tree has not opened', talents({ strike: 2 }), 'cleave', 'row'],
    ['one whose need is unmet', talents({ strike: 1, guard: 1, toughening: 1 }), 'lunge', 'needs'],
    ['one whose either-or partner is taken', talents({ strike: 5, guard: 3, momentum: 1 }), 'true-aim', 'choice'],
  ] as const)('refuses %s', (_label, held, talentId, refusal) => {
    expect(talentRefusal({ ...fighter, talents: held }, talentId)).toBe(refusal);
    expect(mayTake({ ...fighter, talents: held }, talentId)).toBe(false);
  });

  it('refuses a talent with no point left for its tree, and takes it once a level gives one', () => {
    const held = talents({ strike: 2, guard: 1 });
    expect(talentRefusal({ role: 'fighter', spec: undefined, level: 3, talents: held }, 'cleave')).toBe('points');
    expect(talentRefusal({ role: 'fighter', spec: undefined, level: 4, talents: held }, 'cleave')).toBeUndefined();
  });

  it('adds a rank to one held, and the first rank of one not held', () => {
    expect(takeTalent(talents({ strike: 1, guard: 1 }), 'strike')).toEqual(talents({ strike: 2, guard: 1 }));
    expect(takeTalent(talents({ strike: 1 }), 'cleave')).toEqual(talents({ strike: 1, cleave: 1 }));
    expect(takenRank(talents({ strike: 2 }), 'cleave')).toBe(0);
  });

  /** The ways Docs/TALENTS.md gives to spend spring's six points and the fifteen of level 24, each rank taken as the trees allow. */
  it.each([
    ['fighter', 7, ['strike', 'guard', 'lunge', 'brace', 'toughening', 'cleave']],
    [
      'fighter',
      24,
      [
        'strike',
        'strike',
        'guard',
        'guard',
        'lunge',
        'lunge',
        'brace',
        'toughening',
        'cleave',
        'challenge',
        'follow-through',
        'momentum',
        'momentum',
        'balance-recovery',
        'rally',
      ],
    ],
    ['healer', 7, ['depth', 'depth', 'renewal', 'drawn-breath', 'drawn-breath', 'deep-mend']],
    [
      'healer',
      24,
      [
        'depth',
        'depth',
        'renewal',
        'drawn-breath',
        'drawn-breath',
        'deep-mend',
        'touch',
        'drawing-back',
        'radiance',
        'radiance',
        'calm',
        'healer-spirit-deepening',
        'depth',
        'renewal',
        'deep-mend',
      ],
    ],
    ['mystic', 7, ['dream-bolt', 'dream-bolt', 'gathered-dreams', 'gathered-dreams', 'weaken', 'bind']],
    [
      'mystic',
      24,
      [
        'dream-bolt',
        'dream-bolt',
        'gathered-dreams',
        'gathered-dreams',
        'weaken',
        'bind',
        'dream-bolt',
        'weaken',
        'bind',
        'ward',
        'ward',
        'sense-the-fallen',
        'veil',
        'mystic-spirit-deepening',
        'mystic-spirit-deepening',
      ],
    ],
  ] as const)('lets a %s of level %i spend every point', (role, level, order) => {
    const held = takenInTurn(role, level, order);
    expect(pointsSpent(held, role)).toBe(roleTreePoints(level));
    expect(TALENT_IDS.filter((id) => mayTake({ role, spec: undefined, level, talents: held }, id))).toEqual([]);
  });
});

describe('a reset', () => {
  it("takes back the role's tree, keeping the trial's free rank and every talent of another tree", () => {
    expect(resetTalents(talents({ strike: 3, guard: 2, touch: 2 }), 'fighter', undefined)).toEqual(talents({ touch: 2, strike: 1 }));
    expect(resetTalents([], 'mystic', 'mystic-shadow')).toEqual(talents({ ward: 1 }));
  });
});
