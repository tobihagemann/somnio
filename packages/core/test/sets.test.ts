import type { EquipSlot, Role } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { SET_TIERS } from '../src/items.ts';
import type { Equipment, SetPiece, SetTier, WardrobeBaseId } from '../src/items.ts';
import { NO_SET_BONUSES, SET_BONUSES, SET_TITLE_KEYS, countingSetBonuses, countingSetTier, setLineFor, setPieces, shownSetPieces } from '../src/sets.ts';
import type { SetStep } from '../src/sets.ts';
import { common } from './support/items.ts';

/** Every slot an armor or jewelry piece is worn in, with a base worn there. */
const ARMOR_SLOTS: readonly [EquipSlot, WardrobeBaseId][] = [
  ['head', 'cap'],
  ['shoulders', 'shoulders'],
  ['chest', 'tunic'],
  ['hands', 'gloves'],
  ['legs', 'trousers'],
  ['feet', 'boots'],
  ['neck', 'amulet'],
  ['bracelet1', 'bracelet'],
  ['bracelet2', 'bracelet'],
];

/** A piece of the line's set at the tier. */
const piece = (baseId: WardrobeBaseId, line: Role, tier: SetTier = 3): SetPiece => ({ baseId, tier, rarity: 'epic', affixes: [], line, requiredLevel: 1 });

/** The first `count` armor and jewelry slots wearing a piece of the line's set at the tier, and the hands holding neutral items. */
const wearing = (count: number, line: Role, tier: SetTier = 3): Equipment => ({
  mainHand: common('sword'),
  offHand: common('wand'),
  ...Object.fromEntries(ARMOR_SLOTS.slice(0, count).map(([slot, baseId]) => [slot, piece(baseId, line, tier)])),
});

/** The bonuses of the steps given, together, a later step's over an earlier one's. */
const after = (...steps: SetStep[]) => steps.reduce((bonuses, step) => ({ ...bonuses, ...step.sets }), NO_SET_BONUSES);

describe('setPieces', () => {
  it("counts only the line's pieces worn", () => {
    const equipment: Equipment = { ...wearing(3, 'healer'), legs: piece('trousers', 'mystic'), feet: common('boots') };
    expect(setPieces(equipment, 'healer', 3)).toBe(3);
    expect(setPieces(equipment, 'mystic', 3)).toBe(1);
    expect(setPieces(equipment, 'fighter', 3)).toBe(0);
  });

  it('counts a piece in every armor and jewelry slot', () => {
    expect(setPieces(wearing(9, 'fighter'), 'fighter', 3)).toBe(9);
  });

  it("counts a line's pieces of each tier as a set of their own", () => {
    const equipment: Equipment = { head: piece('cap', 'fighter', 1), chest: piece('tunic', 'fighter', 3) };
    expect([setPieces(equipment, 'fighter', 1), setPieces(equipment, 'fighter', 3)]).toEqual([1, 1]);
  });
});

describe('shownSetPieces', () => {
  it('counts as setPieces does up to six, the pieces a title counts to', () => {
    expect([3, 6, 9].map((count) => shownSetPieces(wearing(count, 'mystic'), 'mystic', 3))).toEqual([3, 6, 6]);
  });
});

describe('countingSetTier', () => {
  const fighter = { role: 'fighter', level: 1 } as const;

  it('counts the set of the tier with the most pieces worn, the higher tier on a tie', () => {
    const fourOfOne = { legs: piece('trousers', 'fighter', 3), feet: piece('boots', 'fighter', 3), ...wearing(4, 'fighter', 1) };
    const twoOfEach = { ...wearing(2, 'fighter', 1), legs: piece('trousers', 'fighter', 3), feet: piece('boots', 'fighter', 3) };
    expect([countingSetTier(fourOfOne, fighter), countingSetTier(twoOfEach, fighter)]).toEqual([1, 3]);
  });

  it("leaves out the pieces above the dreamer's level", () => {
    const above = {
      ...wearing(2, 'fighter', 1),
      legs: { ...piece('trousers', 'fighter', 3), requiredLevel: 13 },
      feet: { ...piece('boots', 'fighter', 3), requiredLevel: 13 },
    };
    expect([countingSetTier(above, { role: 'fighter', level: 12 }), countingSetTier(above, { role: 'fighter', level: 13 })]).toEqual([1, 3]);
  });

  it('leaves out the pieces worn out', () => {
    const worn = (wear: number): Equipment => ({
      ...wearing(2, 'fighter', 1),
      legs: { ...piece('trousers', 'fighter', 3), wear },
      feet: { ...piece('boots', 'fighter', 3), wear },
    });
    expect([countingSetTier(worn(99), fighter), countingSetTier(worn(100), fighter)]).toEqual([3, 1]);
  });

  it('counts none for no role or no piece of the line worn', () => {
    expect([countingSetTier(wearing(6, 'healer'), { role: undefined, level: 1 }), countingSetTier(wearing(6, 'healer'), { role: 'mystic', level: 1 })]).toEqual(
      [undefined, undefined],
    );
  });
});

describe('countingSetBonuses', () => {
  it.each(['fighter', 'healer', 'mystic'] as const)('reaches each step of the %s set at 2, 4, and 6 pieces and holds at 9', (role) => {
    const [two, four, six] = SET_BONUSES[3][role] as [SetStep, SetStep, SetStep];
    const reached = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((count) => countingSetBonuses(wearing(count, role), { role, spec: undefined, level: 1 }));
    expect(new Set([NO_SET_BONUSES, after(two), after(two, four), after(two, four, six)].map((bonuses) => JSON.stringify(bonuses))).size).toBe(4);
    expect(reached).toEqual([
      NO_SET_BONUSES,
      NO_SET_BONUSES,
      after(two),
      after(two),
      after(two, four),
      after(two, four),
      after(two, four, six),
      after(two, four, six),
      after(two, four, six),
      after(two, four, six),
    ]);
  });

  it("gives the steps of the set that counts alone, and that set's title", () => {
    const fighter = { role: 'fighter', level: 1 } as const;
    const [two, four] = SET_BONUSES[1].fighter as [SetStep, SetStep, SetStep];
    const equipment = { legs: piece('trousers', 'fighter', 3), feet: piece('boots', 'fighter', 3), ...wearing(4, 'fighter', 1) };
    const tier = countingSetTier(equipment, fighter)!;
    expect(countingSetBonuses(equipment, { role: 'fighter', spec: undefined, level: 1 })).toEqual(after(two, four));
    expect([SET_TITLE_KEYS.fighter[tier], shownSetPieces(equipment, 'fighter', tier)]).toEqual(['The Dawn Watch', 4]);
  });

  it("counts no piece above the dreamer's level until they reach it", () => {
    const [two] = SET_BONUSES[3].fighter as [SetStep, SetStep, SetStep];
    const above = Object.fromEntries(
      Object.entries(wearing(4, 'fighter')).map(([slot, item], index) => [slot, index < 4 ? item : { ...item, requiredLevel: 13 }]),
    );
    expect(countingSetBonuses(above, { role: 'fighter', spec: undefined, level: 12 })).toEqual(after(two));
    expect(countingSetBonuses(above, { role: 'fighter', spec: undefined, level: 13 })).toEqual(
      countingSetBonuses(wearing(4, 'fighter'), { role: 'fighter', spec: undefined, level: 1 }),
    );
  });

  it("gives nothing for another role's pieces or for no role", () => {
    expect(countingSetBonuses(wearing(6, 'healer'), { role: 'mystic', spec: undefined, level: 1 })).toEqual(NO_SET_BONUSES);
    expect(countingSetBonuses(wearing(6, 'healer'), { role: undefined, spec: undefined, level: 1 })).toEqual(NO_SET_BONUSES);
  });

  it("gives a dreamer in two spring pieces their role's step, and once they take a path that path's", () => {
    const spring = wearing(2, 'healer', 1);
    expect(countingSetBonuses(spring, { role: 'healer', spec: undefined, level: 1 })).toEqual(after(SET_BONUSES[1].healer[0]!));
    expect(countingSetBonuses(spring, { role: 'healer', spec: 'healer-warden', level: 1 })).toEqual(after(SET_BONUSES[1]['healer-warden'][0]!));
    expect(countingSetBonuses(spring, { role: 'healer', spec: 'healer-warden', level: 1 })).not.toEqual(
      countingSetBonuses(spring, { role: 'healer', spec: undefined, level: 1 }),
    );
  });

  it("gives each season's set steps of its own, so no two seasons' are alike for any line", () => {
    for (const line of Object.keys(SET_BONUSES[1]) as (keyof (typeof SET_BONUSES)[1])[]) {
      const texts = SET_TIERS.map((tier) => SET_BONUSES[tier][line].map((step) => step.textKey).join(' '));
      expect(new Set(texts).size, line).toBe(SET_TIERS.length);
    }
  });

  it('sets each bonus, and the seconds of each ability and effect, by one step of a line alone, so reaching a step never undoes another', () => {
    for (const lines of Object.values(SET_BONUSES)) {
      for (const [line, steps] of Object.entries(lines)) {
        const fields = steps.flatMap(({ sets }) =>
          Object.entries(sets).flatMap(([field, value]) => (typeof value === 'object' ? Object.keys(value).map((id) => `${field} ${id}`) : [field])),
        );
        expect(new Set(fields).size, line).toBe(fields.length);
      }
    }
  });

  it('readies the ability of each step sooner, a later step keeping what an earlier one readied', () => {
    const readySooner = (count: number) => countingSetBonuses(wearing(count, 'fighter', 2), { role: 'fighter', spec: undefined, level: 1 }).readySooner;
    expect(Object.keys(readySooner(2))).toEqual(['lunge']);
    expect(Object.keys(readySooner(4))).toEqual(['lunge', 'cleave']);
    expect(readySooner(4).lunge).toBe(readySooner(2).lunge);
  });
});

describe('setLineFor', () => {
  it("shows a reader their path's steps of their own role's set, and any other set's role's own", () => {
    expect(setLineFor('fighter', { role: 'fighter', spec: 'fighter-tank' })).toBe('fighter-tank');
    expect(setLineFor('fighter', { role: 'fighter', spec: undefined })).toBe('fighter');
    expect(setLineFor('mystic', { role: 'fighter', spec: 'fighter-tank' })).toBe('mystic');
    expect(setLineFor('mystic', { role: undefined, spec: undefined })).toBe('mystic');
  });
});
