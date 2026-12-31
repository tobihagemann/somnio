import { ROLES } from '@somnio/protocol';
import type { Role } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { AFFIXES, affix, itemAffixes, itemNameKeys, rollItem } from '../src/affixes.ts';
import type { AffixId } from '../src/affixes.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { BASE_ITEMS, NEUTRAL_RARITIES, SET_TIERS, baseItem, isWardrobeBase, setPieceItem } from '../src/items.ts';
import type { BaseItemId, Item, Tier } from '../src/items.ts';

const ROLLED_BASES = (Object.keys(BASE_ITEMS) as BaseItemId[]).filter((baseId) => baseItem(baseId).trialOnly !== true && baseItem(baseId).slot !== undefined);
const AFFIX_IDS = Object.keys(AFFIXES) as AffixId[];
const SAMPLES_PER_BASE = 200;

/** The tiers nightmares drop. */
const DROPPED_TIERS = [1, 2, 3] as const satisfies readonly Tier[];

/** Every rarity a roll gives of every base that rolls, rolled at the tier from one seed. */
function sample(tier: Tier): Item[] {
  const random = seededSequence(hashString(`affixes ${tier}`));
  return ROLLED_BASES.flatMap((baseId) =>
    NEUTRAL_RARITIES.flatMap((rarity) => Array.from({ length: SAMPLES_PER_BASE }, () => rollItem(baseId, tier, rarity, 1, random))),
  );
}

describe.each(DROPPED_TIERS)('rollItem at tier %i', (tier) => {
  const items = sample(tier);

  it('rolls no affix on a common item, one or two on an uncommon one, and three or four on a rare one, each count turning up', () => {
    const counts = (rarity: Item['rarity']) => new Set(items.filter((item) => item.rarity === rarity).map((item) => item.affixes.length));
    expect([counts('common'), counts('uncommon'), counts('rare')]).toEqual([new Set([0]), new Set([1, 2]), new Set([3, 4])]);
  });

  it("keeps each item's base and tier", () => {
    expect(new Set(items.map((item) => item.baseId))).toEqual(new Set(ROLLED_BASES));
    expect(items.every((item) => item.tier === tier)).toBe(true);
  });

  it('rolls no affix twice on one item', () => {
    for (const item of items) expect(new Set(item.affixes.map((rolled) => rolled.affixId)).size).toBe(item.affixes.length);
  });

  it('offers every kind of slot at least the four affixes a rare rolls', () => {
    for (const baseId of ROLLED_BASES) {
      const offered = AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes(baseItem(baseId).slot!) && affix(affixId).tiers[tier] !== undefined);
      expect(offered.length, baseId).toBeGreaterThanOrEqual(4);
    }
  });

  it("rolls only affixes allowed on the item's slot", () => {
    for (const item of items) {
      for (const rolled of item.affixes) expect(affix(rolled.affixId).slots).toContain(baseItem(item.baseId).slot);
    }
  });

  it("rolls every value within its tier's range, both ends included", () => {
    const seen = new Map<AffixId, Set<number>>();
    for (const item of items) {
      for (const { affixId, value } of item.affixes) {
        const [least, most] = affix(affixId).tiers[tier]!;
        expect(Number.isInteger(value) && value >= least && value <= most, `${affixId} ${value}`).toBe(true);
        seen.set(affixId, (seen.get(affixId) ?? new Set()).add(value));
      }
    }
    for (const [affixId, values] of seen) {
      const [least, most] = affix(affixId).tiers[tier]!;
      expect([values.has(least), values.has(most)], affixId).toEqual([true, true]);
    }
  });

  it('never rolls the Moonstone', () => {
    expect(() => rollItem('moonstone', tier, 'common', 1, seededSequence(1))).toThrow();
  });
});

/** The lines each role puts to use. */
const ROLE_LINES: Record<Role, readonly AffixId[]> = {
  fighter: ['health', 'balance', 'guard', 'steadiness', 'spirit', 'spirit-recovery', 'damage', 'swing-speed'],
  healer: ['health', 'balance', 'guard', 'steadiness', 'spirit', 'spirit-recovery', 'mend-depth'],
  mystic: ['health', 'balance', 'guard', 'steadiness', 'spirit', 'spirit-recovery', 'ward-strength'],
};

describe('setPieceItem', () => {
  it("makes an epic of the role's line at the tier, with no rolled lines saved", () => {
    expect(setPieceItem('cap', 3, 'healer', 18)).toEqual({ baseId: 'cap', tier: 3, rarity: 'epic', affixes: [], line: 'healer', requiredLevel: 18 });
  });

  it("names a set piece by its line's design alone, without the suffix of its strongest roll", () => {
    expect(itemNameKeys(setPieceItem('cap', 3, 'healer', 1))).toEqual({ labelKey: 'Linen Wimple' });
  });
});

describe('itemAffixes', () => {
  const designs = ROLLED_BASES.filter(isWardrobeBase).flatMap((baseId) => ROLES.map((role) => ({ baseId, role })));

  it('gives every set piece five lines of use to its role, none twice, each at the most it rolls at the tier', () => {
    expect(designs).toHaveLength(24);
    for (const tier of SET_TIERS) {
      for (const { baseId, role } of designs) {
        const lines = itemAffixes(setPieceItem(baseId, tier, role, 1));
        expect(new Set(lines.map((line) => line.affixId)).size, `${role} ${baseId}`).toBe(5);
        for (const { affixId, value } of lines) {
          expect(ROLE_LINES[role], `${role} ${baseId}`).toContain(affixId);
          expect(value, `${role} ${baseId} ${affixId} at tier ${tier}`).toBe(affix(affixId).tiers[tier]![1]);
        }
      }
    }
  });

  it('gives every set piece each line a rare of its slot rolls that its role uses, so it outdoes the best such rare', () => {
    for (const { baseId, role } of designs) {
      const rolledThere = AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes(baseItem(baseId).slot!) && ROLE_LINES[role].includes(affixId));
      const carried = itemAffixes(setPieceItem(baseId, 3, role, 1)).map((line) => line.affixId);
      expect(carried, `${role} ${baseId}`).toEqual(expect.arrayContaining(rolledThere));
    }
  });

  it('gives any other item the lines it rolled', () => {
    const rolled: Item = { baseId: 'amulet', tier: 3, rarity: 'rare', affixes: [{ affixId: 'damage', value: 5 }], requiredLevel: 13 };
    expect(itemAffixes(rolled)).toEqual([{ affixId: 'damage', value: 5 }]);
  });
});

describe('AFFIXES', () => {
  it('rolls on shoulders the lines a chest rolls', () => {
    expect(AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes('shoulders'))).toEqual(
      AFFIX_IDS.filter((affixId) => affix(affixId).slots.includes('chest')),
    );
  });

  it('rolls every line higher at each dropped tier than at the one before', () => {
    for (const affixId of AFFIX_IDS) {
      for (const [lower, higher] of [
        [1, 2],
        [2, 3],
      ] as const) {
        const [leastLower, mostLower] = affix(affixId).tiers[lower]!;
        const [leastHigher, mostHigher] = affix(affixId).tiers[higher]!;
        expect([leastHigher > leastLower, mostHigher > mostLower], `${affixId} ${lower}-${higher}`).toEqual([true, true]);
      }
    }
  });
});

describe('itemNameKeys', () => {
  const trousers = (tier: Tier, affixes: Item['affixes']): Item => ({ baseId: 'trousers', tier, rarity: 'uncommon', affixes, requiredLevel: 1 });

  it('names a common item after its base alone, by its design at its tier', () => {
    expect(itemNameKeys({ baseId: 'trousers', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 })).toEqual({ labelKey: 'Field Pants' });
    expect(itemNameKeys({ baseId: 'trousers', tier: 3, rarity: 'common', affixes: [], requiredLevel: 13 })).toEqual({ labelKey: 'Wader Pants' });
  });

  it('adds the suffix of the line rolled nearest the most it rolls at the item tier', () => {
    expect(
      itemNameKeys(
        trousers(1, [
          { affixId: 'health', value: 5 },
          { affixId: 'guard', value: 2 },
        ]),
      ),
    ).toEqual({
      labelKey: 'Field Pants',
      suffixKey: '%@ of the Bulwark',
    });
    expect(
      itemNameKeys(
        trousers(3, [
          { affixId: 'health', value: 12 },
          { affixId: 'guard', value: 4 },
        ]),
      ).suffixKey,
    ).toBe('%@ of Vigor');
  });

  it('breaks a tie by the order the lines are declared in, whatever the order the item holds them in', () => {
    const health = { affixId: 'health', value: 8 } as const;
    const guard = { affixId: 'guard', value: 3 } as const;
    expect(itemNameKeys(trousers(1, [health, guard])).suffixKey).toBe('%@ of Vigor');
    expect(itemNameKeys(trousers(1, [guard, health])).suffixKey).toBe('%@ of Vigor');
  });

  it('passes over a line with no range at the item tier', () => {
    expect(itemNameKeys(trousers(4, [{ affixId: 'health', value: 8 }]))).toEqual({ labelKey: 'Trail Leathers' });
  });
});
