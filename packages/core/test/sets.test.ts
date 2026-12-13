import type { EquipSlot, Role } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import type { Equipment, Item, Tier, WardrobeBaseId } from '../src/items.ts';
import { NO_SET_BONUSES, SET_BONUSES, SET_TITLE_KEYS, countingSetTier, setBonusesOf, setPieces, shownSetPieces } from '../src/sets.ts';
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

/** A piece of the line's set at the tier. A tier `SET_TIERS` does not hold yet stands for a set a later tier adds, which the type has no piece of. */
const piece = (baseId: WardrobeBaseId, line: Role, tier: Tier = 3): Item => ({ baseId, tier, rarity: 'epic', affixes: [], line }) as Item;

/** The first `count` armor and jewelry slots wearing a piece of the line's set, and the hands holding neutral items. */
const wearing = (count: number, line: Role): Equipment => ({
  mainHand: common('sword'),
  offHand: common('wand'),
  ...Object.fromEntries(ARMOR_SLOTS.slice(0, count).map(([slot, baseId]) => [slot, piece(baseId, line)])),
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
    const equipment: Equipment = { head: piece('cap', 'fighter', 3), chest: piece('tunic', 'fighter', 4) };
    expect([setPieces(equipment, 'fighter', 3), setPieces(equipment, 'fighter', 4)]).toEqual([1, 1]);
  });
});

describe('shownSetPieces', () => {
  it('counts as setPieces does up to six, the pieces a title counts to', () => {
    expect([3, 6, 9].map((count) => shownSetPieces(wearing(count, 'mystic'), 'mystic', 3))).toEqual([3, 6, 6]);
  });
});

describe('countingSetTier', () => {
  it('counts the set of the tier with the most pieces worn, the higher tier on a tie', () => {
    const fourOfThree = { legs: piece('trousers', 'fighter', 4), feet: piece('boots', 'fighter', 4), ...wearing(4, 'fighter') };
    const twoOfEach = { ...wearing(2, 'fighter'), legs: piece('trousers', 'fighter', 4), feet: piece('boots', 'fighter', 4) };
    expect([countingSetTier(fourOfThree, 'fighter'), countingSetTier(twoOfEach, 'fighter')]).toEqual([3, 4]);
  });

  it('counts none for no role or no piece of the line worn', () => {
    expect([countingSetTier(wearing(6, 'healer'), undefined), countingSetTier(wearing(6, 'healer'), 'mystic')]).toEqual([undefined, undefined]);
  });
});

describe('setBonusesOf', () => {
  it.each(['fighter', 'healer', 'mystic'] as const)('reaches each step of the %s set at 2, 4, and 6 pieces and holds at 9', (role) => {
    const [two, four, six] = SET_BONUSES[role] as [SetStep, SetStep, SetStep];
    const reached = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((count) => setBonusesOf(wearing(count, role), role));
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
    const [two, four] = SET_BONUSES.fighter as [SetStep, SetStep, SetStep];
    const equipment = { legs: piece('trousers', 'fighter', 4), feet: piece('boots', 'fighter', 4), ...wearing(4, 'fighter') };
    const tier = countingSetTier(equipment, 'fighter')!;
    expect(setBonusesOf(equipment, 'fighter')).toEqual(after(two, four));
    expect([SET_TITLE_KEYS.fighter[tier], shownSetPieces(equipment, 'fighter', tier)]).toEqual(["Fighters' Set (%1$@/6)", 4]);
  });

  it("gives nothing for another role's pieces or for no role", () => {
    expect(setBonusesOf(wearing(6, 'healer'), 'mystic')).toEqual(NO_SET_BONUSES);
    expect(setBonusesOf(wearing(6, 'healer'), undefined)).toEqual(NO_SET_BONUSES);
  });
});
