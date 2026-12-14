import { ROLES } from '@somnio/protocol';
import { describe, expect, it, vi } from 'vitest';
import { coreCatalog, catalogViolations, lookupIn } from '../src/catalog.ts';
import { AFFIXES } from '../src/affixes.ts';
import { BASE_ITEMS, baseItem, isBaseItemId, itemLabelKey, newItemId, commonInstance } from '../src/items.ts';
import { TEACHINGS, roleLabelKey } from '../src/lucidity.ts';
import { ELITE_TRAITS, ELITE_TRAIT_IDS, MONSTER_KINDS, nightmarePointedAtKey, nightmareTargetKey } from '../src/monsterKinds.ts';
import type { MonsterKindId } from '../src/monsterKinds.ts';
import { PEOPLES, peopleLabelKey } from '../src/people.ts';
import { BOUNTY_KINDS, BOUNTY_LABEL_KEY, isBountyKindId } from '../src/bounties.ts';
import { QUESTS, TROPHIES } from '../src/quests.ts';
import { SET_BONUSES, SET_TITLE_KEYS } from '../src/sets.ts';

const CORE_KEYS = [
  '%@ of Haste',
  '%@ of Mending',
  '%@ of Might',
  '%@ of Poise',
  '%@ of Reverie',
  '%@ of Steadiness',
  '%@ of Stillness',
  '%@ of Vigor',
  '%@ of Warding',
  '%@ of the Bulwark',
  "A Newcomer's Errand",
  'A Word for Memor',
  'Antler Tine',
  'Balance Recovery',
  'Bark-Grip Gloves',
  'Bear Claw',
  'Beech Leaf',
  'Bind',
  'Bind also Weakens its nightmare.',
  'Boar',
  "Boar's Tusk",
  'Bogey',
  "Bogey's Knot",
  'Bone Dagger',
  'Bounty: %@',
  'Brace',
  'Brace lasts 2 s longer.',
  'Brush Pants',
  'Buckler',
  'Burial Hauberk',
  'Calm',
  'Candle Gloves',
  'Challenge',
  'Chapel Boots',
  'Cleave',
  'Cleave strikes each nightmare a fifth harder.',
  'Climbing Boots',
  'Compass Rose',
  'Courier Shoulders',
  'Courier Straw Hat',
  'Courier Tunic',
  'Cracked Skull',
  'Cracked Skulls',
  'Crypt Chausses',
  'Crypt Gauntlets',
  'Crypt Grille',
  'Crypt Pauldrons',
  'Crypt Sabatons',
  'Cudgel',
  'Dagger',
  'Deck Boots',
  'Deep Mend',
  "Deep Mend's channel is a third shorter.",
  'Depth',
  'Dispatch Gloves',
  'Dispatch Wristband',
  'Drawing Back',
  'Dream-Bolt',
  'Dream-Bolt harms a fifth more.',
  'Drive off %@ Boars there.',
  'Drive off %@ Bogeys there.',
  'Drive off %@ Ghosts there.',
  'Drive off %@ Skeleton Warriors there.',
  'Drive off %@ Skeletons there.',
  'Drive off %@ Wolves there.',
  'Drive off 3 nightmares.',
  'Drive off 4 Skeletons in the Graveyard.',
  'Drive off a nightmare.',
  'Drive off the Necromancer in the burial chamber.',
  'Fen Boots',
  'Ferry Guards',
  "Ferryman's Raincoat",
  'Field Pants',
  'Fighter',
  "Fighters' Set (%1$@/6)",
  'Find Memor in the Graveyard.',
  "Find the Mystics' tower on the square.",
  'Find the hidden places Tacita speaks of.',
  'Follow-Through',
  "Forester's Feather Band",
  "Gather %@ Boar's Tusks from Boars.",
  "Gather %@ Bogey's Knots from Bogeys.",
  'Gather %@ Cracked Skulls from Skeleton Warriors.',
  'Gather %@ Ghostly Wisps from Ghosts.',
  'Gather %@ Old Bones from Skeletons.',
  "Gather %@ Wolf's Fangs from Wolves.",
  'Gather 3 Cracked Skulls from Skeleton Warriors.',
  'Ghost',
  'Ghostly Wisp',
  'Grave Iron Kettle Helm',
  'Guard',
  'Healer',
  "Healers' Set (%1$@/6)",
  'Hide Mitts',
  'Into the Crypt',
  'Iron Buckler',
  'Lantern Cage',
  'Leaf Gaiters',
  'Leaf Shoulder',
  'Linen Wimple',
  'Lumina',
  'Lunge',
  "Lunge's cooldown is a third shorter, and each Lunge gives back 10 Balance.",
  'Mace',
  'Maple Twig',
  'Marsh Boots',
  'Marsh Eye',
  'Marsh Pants',
  'Marsh Shoulders',
  'Marsh Veil',
  'Marsh Witch Hat',
  'Meet Pugnax and Sana in their halls.',
  'Mend 60 health on other dreamers.',
  'Mending Others',
  'Moonstone',
  'Mystic',
  "Mystics' Set (%1$@/6)",
  "Navigator's Epaulets",
  'Necromancer',
  "Necromancer's Sigil",
  'Oiled Storm Brim',
  'Old Bone',
  'Pelt Guards',
  'Portcullis',
  'Radiance',
  'Radiance heals a third more.',
  'Rally',
  'Read the bounty board on the square.',
  'Reed Eye',
  'Reed Knot',
  'Reedwork Gloves',
  'Renewal',
  'Renewal lasts 4 s longer.',
  'Restless Graves',
  'Round Shield',
  'Saber',
  "Sailmaker's Gloves",
  'Sense the Fallen',
  'Shielded Boar',
  'Shielded Bogey',
  'Shielded Ghost',
  'Shielded Skeleton',
  'Shielded Skeleton Warrior',
  'Shielded Wolf',
  'Shore Coat',
  'Short Sword',
  'Skeleton',
  'Skeleton Warrior',
  'Skull Shield',
  'Skull Staff',
  'Sopors',
  'Sounding Weight',
  'Spirit Deepening',
  'Stony Boar',
  'Stony Bogey',
  'Stony Ghost',
  'Stony Skeleton',
  'Stony Skeleton Warrior',
  'Stony Wolf',
  'Storm Pants',
  'Strike',
  'Tarred Reed Brim',
  "The Fighters' Trial",
  "The Healers' Trial",
  "The Mystics' Trial",
  'Three Without a Fall',
  'Touch',
  'Toughening',
  'Trail Boots',
  'Trail Cape',
  'Trail Leathers',
  "Trapper's Baldric",
  "Trapper's Hide Band",
  'Umbrae',
  'Veil',
  'Vigil Pants',
  'Vigil Shoulders',
  'Vigil Stole',
  'Vigils',
  'Visit Mercus in his shop.',
  'Votive Candle',
  'Votive Gloves',
  'Wader Pants',
  'Walk to the North Wood and come back.',
  'Wand',
  'War Axe',
  'Ward',
  'Ward holds a quarter more.',
  'Wax Taper',
  'Weaken',
  'Wheat-Ear Pendant',
  'Wolf',
  "Wolf's Fang",
  'at the Boar',
  'at the Bogey',
  'at the Ghost',
  'at the Necromancer',
  'at the Shielded Boar',
  'at the Shielded Bogey',
  'at the Shielded Ghost',
  'at the Shielded Skeleton',
  'at the Shielded Skeleton Warrior',
  'at the Shielded Wolf',
  'at the Skeleton',
  'at the Skeleton Warrior',
  'at the Stony Boar',
  'at the Stony Bogey',
  'at the Stony Ghost',
  'at the Stony Skeleton',
  'at the Stony Skeleton Warrior',
  'at the Stony Wolf',
  'at the Wolf',
  'the Boar',
  'the Bogey',
  'the Ghost',
  'the Necromancer',
  'the Shielded Boar',
  'the Shielded Bogey',
  'the Shielded Ghost',
  'the Shielded Skeleton',
  'the Shielded Skeleton Warrior',
  'the Shielded Wolf',
  'the Skeleton',
  'the Skeleton Warrior',
  'the Stony Boar',
  'the Stony Bogey',
  'the Stony Ghost',
  'the Stony Skeleton',
  'the Stony Skeleton Warrior',
  'the Stony Wolf',
  'the Wolf',
];

describe('items', () => {
  it('resolves the cudgel by its base, whatever its tier', () => {
    expect(itemLabelKey('cudgel', 1)).toBe('Cudgel');
    expect(itemLabelKey('cudgel', 3)).toBe('Cudgel');
  });

  it('resolves armor and jewelry by their design at each tier', () => {
    expect(
      (['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet'] as const).map((baseId) =>
        [1, 2, 3, 4, 5].map((tier) => itemLabelKey(baseId, tier)),
      ),
    ).toEqual([
      ['Courier Straw Hat', "Forester's Feather Band", 'Tarred Reed Brim', "Trapper's Hide Band", 'Oiled Storm Brim'],
      ['Courier Shoulders', 'Leaf Shoulder', 'Ferry Guards', 'Pelt Guards', "Navigator's Epaulets"],
      ['Courier Tunic', 'Trail Cape', "Ferryman's Raincoat", "Trapper's Baldric", 'Shore Coat'],
      ['Dispatch Gloves', 'Bark-Grip Gloves', 'Reedwork Gloves', 'Hide Mitts', "Sailmaker's Gloves"],
      ['Field Pants', 'Brush Pants', 'Wader Pants', 'Trail Leathers', 'Storm Pants'],
      ['Trail Boots', 'Leaf Gaiters', 'Fen Boots', 'Climbing Boots', 'Deck Boots'],
      ['Wheat-Ear Pendant', 'Beech Leaf', 'Lantern Cage', 'Bear Claw', 'Compass Rose'],
      ['Dispatch Wristband', 'Maple Twig', 'Reed Knot', 'Antler Tine', 'Sounding Weight'],
    ]);
  });

  it("resolves a set piece by its line's design at a tier the line has one, and to nothing at a tier it has none", () => {
    expect(
      (['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet'] as const).map((baseId) =>
        ROLES.map((role) => itemLabelKey(baseId, 3, role)),
      ),
    ).toEqual([
      ['Grave Iron Kettle Helm', 'Linen Wimple', 'Marsh Witch Hat'],
      ['Crypt Pauldrons', 'Vigil Shoulders', 'Marsh Shoulders'],
      ['Burial Hauberk', 'Vigil Stole', 'Marsh Veil'],
      ['Crypt Gauntlets', 'Votive Gloves', 'Candle Gloves'],
      ['Crypt Chausses', 'Vigil Pants', 'Marsh Pants'],
      ['Crypt Sabatons', 'Chapel Boots', 'Marsh Boots'],
      ['Portcullis', 'Votive Candle', 'Marsh Eye'],
      ['Crypt Grille', 'Wax Taper', 'Reed Eye'],
    ]);
    expect(itemLabelKey('cap', 1, 'healer')).toBeUndefined();
    expect(itemLabelKey('sword', 3, 'healer')).toBeUndefined();
  });

  it('resolves nothing for an unknown id, the purse and inherited object keys included, or for a tier no design is made in', () => {
    expect(itemLabelKey('longsword', 1)).toBeUndefined();
    expect(itemLabelKey('purse', 1)).toBeUndefined();
    expect(itemLabelKey('toString', 1)).toBeUndefined();
    expect(itemLabelKey('ring', 1)).toBeUndefined();
    expect(itemLabelKey('tunic', 6)).toBeUndefined();
  });

  it('names each new item by a UUIDv7, so items sort by id in the order they were made', () => {
    const now = vi.spyOn(Date, 'now');
    const made = [1_700_000_000_000, 1_700_000_000_001, 1_800_000_000_000].map((ms) => {
      now.mockReturnValue(ms);
      return commonInstance('dagger');
    });
    now.mockRestore();
    expect(made.every(({ id }) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    const ids = made.map(({ id }) => id);
    expect([...ids].reverse().sort()).toEqual(ids);
    expect(newItemId()).not.toBe(newItemId());
  });

  it('ships English and German for an item label', () => {
    expect(lookupIn(coreCatalog, 'en', 'Cudgel', [])).toBe('Cudgel');
    expect(lookupIn(coreCatalog, 'de', 'Cudgel', [])).toBe('Knüppel');
  });
});

describe('core catalog', () => {
  it('satisfies every catalog rule for its keys', () => {
    expect(Object.keys(coreCatalog.en).sort()).toEqual(CORE_KEYS);
    expect(catalogViolations(coreCatalog, CORE_KEYS)).toEqual([]);
  });

  it('holds exactly the labels of the items and their suffixes, the peoples, the roles, the teachings, the nightmares, elites included, the quests and their objectives, the bounties, the trophies, and the sets', () => {
    const labels = [
      ...Object.keys(BASE_ITEMS)
        .filter(isBaseItemId)
        .map(baseItem)
        .flatMap((item) =>
          item.tierLabelKeys === undefined
            ? [item.labelKey]
            : [...Object.values(item.tierLabelKeys), ...Object.values(item.lineLabelKeys).flatMap((tiers) => Object.values(tiers))],
        ),
      ...Object.values(AFFIXES).map((line) => line.nameKey),
      ...PEOPLES.map(peopleLabelKey),
      ...ROLES.map(roleLabelKey),
      ...Object.values(TEACHINGS).map((teaching) => teaching.labelKey),
      ...Object.values(MONSTER_KINDS).map((kind) => kind.name),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names)),
      ...Object.values(MONSTER_KINDS).map((kind) => `the ${kind.name}`),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names).map((name) => `the ${name}`)),
      ...Object.values(MONSTER_KINDS).map((kind) => `at the ${kind.name}`),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names).map((name) => `at the ${name}`)),
      ...Object.values(QUESTS).flatMap((quest) => [quest.labelKey, ...quest.objectives.map((objective) => objective.labelKey)]),
      BOUNTY_LABEL_KEY,
      ...Object.values(BOUNTY_KINDS).flatMap((lines) => Object.values(lines)),
      ...Object.values(TROPHIES),
      ...Object.values(SET_TITLE_KEYS).flatMap((tiers) => Object.values(tiers)),
      ...Object.values(SET_BONUSES).flatMap((steps) => steps.map((step) => step.textKey)),
    ];
    // Several entries share a key, such as the Healers' and the Mystics' Spirit Deepening, the masters' hand-offs to Memor, or the hidden places the Mystics' trial says by one line.
    expect([...new Set(labels)].sort()).toEqual(CORE_KEYS);
  });

  it('writes the names of the items, the trophies, the quests, the teachings, the nightmares, and the sets in Title Case', () => {
    const minorWords = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);
    const names = [
      ...Object.keys(BASE_ITEMS)
        .filter(isBaseItemId)
        .map(baseItem)
        .flatMap((item) =>
          item.tierLabelKeys === undefined
            ? [item.labelKey]
            : [...Object.values(item.tierLabelKeys), ...Object.values(item.lineLabelKeys).flatMap((tiers) => Object.values(tiers))],
        ),
      ...Object.values(AFFIXES).map((line) => line.nameKey),
      ...Object.values(TROPHIES),
      ...Object.values(QUESTS).map((quest) => quest.labelKey),
      ...Object.values(TEACHINGS).map((teaching) => teaching.labelKey),
      ...Object.values(MONSTER_KINDS).map((kind) => kind.name),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names)),
      ...Object.values(SET_TITLE_KEYS).flatMap((tiers) => Object.values(tiers)),
    ];
    // A word is lowercase only as a minor word after the first; a placeholder such as `%@` is no word.
    const inSentenceCase = names.filter((name) =>
      name.split(' ').some((word, index) => !(index > 0 && minorWords.has(word)) && word.split('-').some((part) => /^[a-z]/.test(part))),
    );
    expect(inSentenceCase).toEqual([]);
  });

  it('names a trophy as its trophy is named in every line that asks for it', () => {
    const asked: [MonsterKindId, string][] = [
      ...Object.keys(BOUNTY_KINDS)
        .filter(isBountyKindId)
        .map((kind): [MonsterKindId, string] => [kind, BOUNTY_KINDS[kind].collect]),
      ...Object.values(QUESTS).flatMap((quest) =>
        quest.objectives.flatMap((objective): [MonsterKindId, string][] => (objective.kind === 'collect' ? [[objective.monsterKind, objective.labelKey]] : [])),
      ),
    ];
    expect(asked.length).toBeGreaterThan(Object.keys(BOUNTY_KINDS).length);
    for (const [kind, line] of asked) expect(line, kind).toContain(TROPHIES[kind]);
  });

  it('names every nightmare, each elite by its trait, as whom a line is aimed at, in German in the dative', () => {
    for (const { name } of Object.values(MONSTER_KINDS)) {
      for (const trait of [undefined, ...ELITE_TRAIT_IDS]) {
        const key = nightmareTargetKey(name, trait);
        expect(key === undefined ? undefined : coreCatalog.de[key], `${name} ${trait ?? ''}`).toMatch(/^dem /);
      }
    }
    expect(nightmareTargetKey('Stony Ghost', undefined)).toBeUndefined();
  });

  it('names every nightmare, each elite by its trait, as what Point points at, in German in the accusative', () => {
    for (const { name } of Object.values(MONSTER_KINDS)) {
      for (const trait of [undefined, ...ELITE_TRAIT_IDS]) {
        const key = nightmarePointedAtKey(name, trait);
        expect(key === undefined ? undefined : coreCatalog.de[key], `${name} ${trait ?? ''}`).toMatch(/^auf (den|das) /);
      }
    }
    expect(['Ghost', 'Boar'].map((name) => coreCatalog.de[nightmarePointedAtKey(name, 'stony')!])).toEqual([
      'auf das Steinerne Gespenst',
      'auf den Steinernen Keiler',
    ]);
    expect(nightmarePointedAtKey('Stony Ghost', undefined)).toBeUndefined();
  });
});

/** The validator is the only guard on the catalogs, so each rule is armed with a case that trips it. */
describe('catalogViolations', () => {
  const clean = { en: { 'Hello %@...': 'Hello %@...' }, de: { 'Hello %@...': 'Hallo %@...' } };

  it('passes a catalog satisfying every rule', () => {
    expect(catalogViolations(clean, ['Hello %@...'])).toEqual([]);
  });

  it('reports a missing locale', () => {
    const tables = { en: { Key: 'Key' }, de: {} };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['missingLocale']);
  });

  it('reports an empty value', () => {
    const tables = { en: { Key: 'Key' }, de: { Key: '' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['emptyValue']);
  });

  it('reports a Unicode ellipsis in either value', () => {
    const tables = { en: { Key: 'Wait\u2026' }, de: { Key: 'Warten...' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['unicodeEllipsis']);
  });

  it('reports a placeholder mismatch', () => {
    const tables = { en: { Key: 'Hello %@' }, de: { Key: 'Hallo %1$@ %2$@' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['placeholderMismatch']);
  });

  it('ignores keys outside the expected set', () => {
    const tables = { en: { Key: 'Key', Extra: 'Extra' }, de: { Key: 'Key' } };
    expect(catalogViolations(tables, ['Key'])).toEqual([]);
  });

  it('reads as English when a key falls through', () => {
    // Keys are the English source strings, so the fallback is readable rather than an identifier.
    for (const key of CORE_KEYS) expect(coreCatalog.en[key]).toBe(key);
  });
});
