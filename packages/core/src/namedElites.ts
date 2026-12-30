import type { EliteTraitId, MonsterKindId } from './monsterKinds.ts';

/**
 * A nightmare with a name of its own, always an elite of its kind and trait, of which one stands at a
 * time (`MonsterSpawn.named`). Its name and the form a line needs of it are core catalog keys, whole,
 * since German declines the article: `name` as its plate and a line's start say it, and `target` as whom
 * a line is aimed at.
 */
export interface NamedElite {
  kind: MonsterKindId;
  trait: EliteTraitId;
  name: string;
  target: string;
}

/** The named elites, by id. An id travels the wire and stands in sector files and quests, so it is kebab-case like a record id. */
export const NAMED_ELITES = {
  'touch-me-not': { kind: 'bloom-mantis', trait: 'shielded', name: 'Touch-Me-Not', target: 'Touch-Me-Not' },
  'the-burr': { kind: 'nettle-sprite', trait: 'shielded', name: 'The Burr', target: 'the Burr' },
  'the-sculptor': { kind: 'wax-golem', trait: 'stony', name: 'The Sculptor', target: 'the Sculptor' },
  silverbeak: { kind: 'orchard-crow', trait: 'shielded', name: 'Silverbeak', target: 'Silverbeak' },
  'toll-taker': { kind: 'mud-toad', trait: 'stony', name: 'The Toll-Taker', target: 'the Toll-Taker' },
  chieftain: { kind: 'moss-troll', trait: 'stony', name: 'The Chieftain', target: 'the Chieftain' },
  'green-mayor': { kind: 'thorn-warden', trait: 'stony', name: 'The Green Mayor', target: 'the Green Mayor' },
  'long-embrace': { kind: 'strangler-vine', trait: 'shielded', name: 'The Long Embrace', target: 'the Long Embrace' },
  'old-rasp': { kind: 'scythe-cricket', trait: 'stony', name: 'Old Rasp', target: 'Old Rasp' },
  matriarch: { kind: 'grass-hyena', trait: 'stony', name: 'The Matriarch', target: 'the Matriarch' },
  'fattest-rat': { kind: 'chaff-rat', trait: 'stony', name: 'The Fattest Rat', target: 'the Fattest Rat' },
  'den-mother': { kind: 'den-lioness', trait: 'stony', name: 'The Den Mother', target: 'the Den Mother' },
  'caravan-snake': {
    kind: 'horned-viper',
    trait: 'stony',
    name: 'The Snake Under the Caravan',
    target: 'the Snake Under the Caravan',
  },
  'oldest-crocodile': {
    kind: 'reed-crocodile',
    trait: 'stony',
    name: 'The Oldest Crocodile',
    target: 'the Oldest Crocodile',
  },
  'first-to-lie-down': {
    kind: 'salt-husk',
    trait: 'stony',
    name: 'The First to Lie Down',
    target: 'the First to Lie Down',
  },
  'first-sentinel': { kind: 'bronze-sentinel', trait: 'stony', name: 'The First Sentinel', target: 'the First Sentinel' },
  'lantern-captain': { kind: 'wrecker', trait: 'stony', name: 'The Lantern Captain', target: 'the Lantern Captain' },
} as const satisfies Record<string, NamedElite>;
export type NamedEliteId = keyof typeof NAMED_ELITES;

export const NAMED_ELITE_IDS = Object.keys(NAMED_ELITES) as NamedEliteId[];

export function isNamedEliteId(value: string): value is NamedEliteId {
  return Object.hasOwn(NAMED_ELITES, value);
}

export function namedElite(id: NamedEliteId): NamedElite {
  return NAMED_ELITES[id];
}
