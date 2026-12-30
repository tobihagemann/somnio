import type { NightmareRank, TelegraphKind } from '@somnio/protocol';
import type { EffectId } from './effects.ts';
import { clamp, rectCenter, worldToModel } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import type { Heading } from './heading.ts';
import type { Tier } from './items.ts';
import { isNamedEliteId, namedElite } from './namedElites.ts';

/** What a nightmare that lies in wait lies hidden in: `sand`, buried, or `water`, sunk in a pool. */
export const HIDING_PLACES = ['sand', 'water'] as const;
export type HidingPlace = (typeof HIDING_PLACES)[number];

export interface MonsterKind {
  /** The name an entity of this kind carries: a core catalog key, which the client translates. */
  name: string;
  /** Set on a kind whose name is a person's, which takes no article, so a line aimed at it names it bare. */
  properName?: true;
  /** The tier of what it drops. */
  tier: Tier;
  /**
   * The level it stands at, which an elite of it keeps: within its season's band (`SEASON_LEVELS`),
   * rising ring by ring out from the square, and a boss's that of the strongest kind of its lair.
   */
  level: number;
  characterModelId: string;
  radius: number;
  /** How fast it moves in a fight, following its pack, and walking home. */
  chaseMetersPerSecond: number;
  /** How fast it wanders. */
  strollMetersPerSecond: number;
  /** Set on a kind that lies in wait: at rest it lies hidden where it stands and never wanders, and comes out before it does anything (see `COMING_OUT_SECONDS`). */
  hidesIn?: HidingPlace;
  /** Set on a kind that swims: water too deep to wade (`Blocker.deepWater`), which stops every other body, does not stop it. */
  swims?: true;
  /** How close a player has to come for the monster to give chase. */
  aggroRadius: number;
  /**
   * The farthest it chases from where its fight began before giving up. A boss's is 0, unread: a
   * boss and its summons are leashed to the boss's chamber instead.
   */
  leashMeters: number;
  /**
   * How long a spawn waits before it fills a free slot, unless the spawn sets its own
   * (`MonsterSpawn.respawnSeconds`), though at most a minute for its first fill after its space starts.
   */
  respawnSeconds: number;
  health: number;
  /** The gap between two of its strikes. */
  strikeSeconds: number;
  /** Its chance to land a strike on a dreamer at full balance with no Guard. */
  hitChance: number;
  damage: number;
  /** The balance a landed strike takes besides the health. */
  balanceDamage: number;
  /** Coins split among the standing dreamers near it when it is driven off. */
  bounty: number;
}

/**
 * Every nightmare kind, by id: those a monster spawn can name, and those only a boss brings into its fight
 * (`SUMMONED_KINDS`).
 *
 * The Ghost and spring's nightmares are of the first tier. Spring's grow harder ring by ring out from the
 * square, each ring's kinds having more health and striking harder than any of the rings within it. So within a
 * ring a quick, frail kind and a slow, heavy one differ by pace, aim, and the balance they take. The Swarm
 * Scout, the Briar Fox, and the Dusk Chafer, Early Summer's, are of the first tier at spring's last level. The
 * Hive Queen and Ver, spring's bosses, hold where they rest, and the Nurse Bee and the Thornling come only in
 * their fights. A Nurse Bee never strikes.
 *
 * Summer's, from the Scythe Cricket to the Surf Stallion, are of the second tier and grow harder ring by ring
 * the same way. The Sunmane, the boss of summer's lair, chases between his moves, and Aestas, the Heart of
 * summer, stands on her beach. The second tier's other beasts are a quick, frail Wolf that runs in packs, a
 * tough Boar that knocks the balance out of a dreamer, and a rare, slow, heavy Bogey.
 *
 * The skeletons of the third tier hit harder than a Ghost, to meet the third tier's gear. A Skeleton is quick
 * and frail, a Skeleton Warrior slow and hard to drive off, and the Necromancer, a boss, outlasts either by far
 * and comes back only long after it is driven off.
 */
export const MONSTER_KINDS = {
  ghost: {
    name: 'Ghost',
    tier: 1,
    level: 2,
    characterModelId: 'ghost',
    radius: 0.3,
    chaseMetersPerSecond: 2.4,
    strollMetersPerSecond: 1.2,
    aggroRadius: 3.84,
    leashMeters: 12,
    respawnSeconds: 60,
    health: 60,
    strikeSeconds: 1.5,
    hitChance: 0.6,
    damage: 9,
    balanceDamage: 5,
    bounty: 12,
  },
  'petal-wisp': {
    name: 'Petal Wisp',
    tier: 1,
    level: 1,
    characterModelId: 'petal-wisp',
    radius: 0.25,
    chaseMetersPerSecond: 2.2,
    strollMetersPerSecond: 1.1,
    aggroRadius: 3.5,
    leashMeters: 12,
    respawnSeconds: 45,
    health: 55,
    strikeSeconds: 1.6,
    hitChance: 0.55,
    damage: 3,
    balanceDamage: 3,
    bounty: 8,
  },
  'meadow-hare': {
    name: 'Meadow Hare',
    tier: 1,
    level: 1,
    characterModelId: 'meadow-hare',
    radius: 0.25,
    chaseMetersPerSecond: 3.6,
    strollMetersPerSecond: 1.3,
    aggroRadius: 3.8,
    leashMeters: 12,
    respawnSeconds: 50,
    health: 70,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 3,
    balanceDamage: 4,
    bounty: 10,
  },
  'field-bee': {
    name: 'Field Bee',
    tier: 1,
    level: 2,
    characterModelId: 'field-bee',
    radius: 0.25,
    chaseMetersPerSecond: 3.6,
    strollMetersPerSecond: 1.4,
    aggroRadius: 4.5,
    leashMeters: 12,
    respawnSeconds: 45,
    health: 85,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 4,
    balanceDamage: 4,
    bounty: 12,
  },
  'bloom-mantis': {
    name: 'Bloom Mantis',
    tier: 1,
    level: 2,
    characterModelId: 'bloom-mantis',
    radius: 0.3,
    chaseMetersPerSecond: 2,
    strollMetersPerSecond: 0.48,
    aggroRadius: 3.2,
    leashMeters: 13,
    respawnSeconds: 60,
    health: 110,
    strikeSeconds: 1.8,
    hitChance: 0.65,
    damage: 5,
    balanceDamage: 10,
    bounty: 16,
  },
  'nettle-sprite': {
    name: 'Nettle Sprite',
    tier: 1,
    level: 2,
    characterModelId: 'nettle-sprite',
    radius: 0.25,
    chaseMetersPerSecond: 2.7,
    strollMetersPerSecond: 1.35,
    aggroRadius: 4,
    leashMeters: 12,
    respawnSeconds: 50,
    health: 90,
    strikeSeconds: 1.2,
    hitChance: 0.6,
    damage: 4,
    balanceDamage: 3,
    bounty: 13,
  },
  'blossom-stag': {
    name: 'Blossom Stag',
    tier: 1,
    level: 2,
    characterModelId: 'blossom-stag',
    radius: 0.4,
    chaseMetersPerSecond: 2.4,
    strollMetersPerSecond: 1.2,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 120,
    health: 120,
    strikeSeconds: 1.9,
    hitChance: 0.65,
    damage: 5,
    balanceDamage: 14,
    bounty: 17,
  },
  werewolf: {
    name: 'Werewolf',
    tier: 1,
    level: 2,
    characterModelId: 'werewolf',
    radius: 0.35,
    chaseMetersPerSecond: 3.6,
    strollMetersPerSecond: 1,
    aggroRadius: 5,
    leashMeters: 14,
    respawnSeconds: 90,
    health: 120,
    strikeSeconds: 1.3,
    hitChance: 0.65,
    damage: 5,
    balanceDamage: 6,
    bounty: 17,
  },
  'hive-guard': {
    name: 'Hive Guard',
    tier: 1,
    level: 3,
    characterModelId: 'hive-guard',
    radius: 0.3,
    chaseMetersPerSecond: 3.5,
    strollMetersPerSecond: 1.35,
    aggroRadius: 4.5,
    leashMeters: 13,
    respawnSeconds: 50,
    health: 100,
    strikeSeconds: 1.4,
    hitChance: 0.62,
    damage: 4,
    balanceDamage: 5,
    bounty: 14,
  },
  'wax-golem': {
    name: 'Wax Golem',
    tier: 1,
    level: 3,
    characterModelId: 'wax-golem',
    radius: 0.4,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.9,
    aggroRadius: 3.5,
    leashMeters: 15,
    respawnSeconds: 120,
    health: 120,
    strikeSeconds: 2.2,
    hitChance: 0.65,
    damage: 5,
    balanceDamage: 12,
    bounty: 17,
  },
  'comb-drone': {
    name: 'Comb Drone',
    tier: 1,
    level: 4,
    characterModelId: 'comb-drone',
    radius: 0.3,
    chaseMetersPerSecond: 3.3,
    strollMetersPerSecond: 1.15,
    aggroRadius: 4,
    leashMeters: 13,
    respawnSeconds: 60,
    health: 125,
    strikeSeconds: 1.6,
    hitChance: 0.62,
    damage: 5,
    balanceDamage: 6,
    bounty: 15,
  },
  'nurse-bee': {
    name: 'Nurse Bee',
    tier: 1,
    level: 4,
    characterModelId: 'nurse-bee',
    radius: 0.25,
    chaseMetersPerSecond: 0.65,
    strollMetersPerSecond: 0.3,
    aggroRadius: 0,
    leashMeters: 12,
    respawnSeconds: 45,
    health: 12,
    strikeSeconds: 2,
    hitChance: 0,
    damage: 0,
    balanceDamage: 0,
    bounty: 0,
  },
  'hive-queen': {
    name: 'Hive Queen',
    tier: 1,
    level: 4,
    characterModelId: 'hive-queen',
    radius: 0.6,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.9,
    aggroRadius: 6,
    leashMeters: 0,
    respawnSeconds: 600,
    health: 3800,
    strikeSeconds: 2,
    hitChance: 0.6,
    damage: 6,
    balanceDamage: 4,
    bounty: 150,
  },
  'orchard-crow': {
    name: 'Orchard Crow',
    tier: 1,
    level: 4,
    characterModelId: 'orchard-crow',
    radius: 0.25,
    chaseMetersPerSecond: 3.8,
    strollMetersPerSecond: 1.45,
    aggroRadius: 5,
    leashMeters: 12,
    respawnSeconds: 50,
    health: 135,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 6,
    balanceDamage: 4,
    bounty: 19,
  },
  'newt-egg': {
    name: 'Newt Egg',
    tier: 1,
    level: 4,
    characterModelId: 'newt-egg',
    radius: 0.25,
    chaseMetersPerSecond: 0,
    strollMetersPerSecond: 0,
    aggroRadius: 0,
    leashMeters: 0,
    respawnSeconds: 90,
    health: 45,
    strikeSeconds: 1,
    hitChance: 0,
    damage: 0,
    balanceDamage: 0,
    bounty: 0,
  },
  'melt-newt': {
    name: 'Melt Newt',
    tier: 1,
    level: 4,
    characterModelId: 'melt-newt',
    radius: 0.3,
    chaseMetersPerSecond: 2.5,
    strollMetersPerSecond: 1.25,
    aggroRadius: 4.2,
    leashMeters: 13,
    respawnSeconds: 55,
    health: 140,
    strikeSeconds: 1.4,
    hitChance: 0.62,
    damage: 6,
    balanceDamage: 5,
    bounty: 20,
  },
  'mud-toad': {
    name: 'Mud Toad',
    tier: 1,
    level: 4,
    characterModelId: 'mud-toad',
    radius: 0.35,
    chaseMetersPerSecond: 1.9,
    strollMetersPerSecond: 0.95,
    aggroRadius: 3.8,
    leashMeters: 14,
    respawnSeconds: 100,
    health: 170,
    strikeSeconds: 2.1,
    hitChance: 0.65,
    damage: 6,
    balanceDamage: 10,
    bounty: 24,
  },
  'bud-shaman': {
    name: 'Bud Shaman',
    tier: 1,
    level: 5,
    characterModelId: 'bud-shaman',
    radius: 0.3,
    chaseMetersPerSecond: 2.4,
    strollMetersPerSecond: 0.54,
    aggroRadius: 5,
    leashMeters: 13,
    respawnSeconds: 60,
    health: 180,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 9,
    balanceDamage: 5,
    bounty: 26,
  },
  'lantern-moth': {
    name: 'Lantern Moth',
    tier: 1,
    level: 5,
    characterModelId: 'lantern-moth',
    radius: 0.3,
    chaseMetersPerSecond: 3.4,
    strollMetersPerSecond: 1.4,
    aggroRadius: 5.5,
    leashMeters: 13,
    respawnSeconds: 60,
    health: 190,
    strikeSeconds: 1.2,
    hitChance: 0.6,
    damage: 9,
    balanceDamage: 4,
    bounty: 27,
  },
  'troll-raider': {
    name: 'Troll Raider',
    tier: 1,
    level: 5,
    characterModelId: 'troll-raider',
    radius: 0.4,
    chaseMetersPerSecond: 2.5,
    strollMetersPerSecond: 1.25,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 100,
    health: 195,
    strikeSeconds: 1.5,
    hitChance: 0.63,
    damage: 9,
    balanceDamage: 6,
    bounty: 28,
  },
  'thorn-warden': {
    name: 'Thorn Warden',
    tier: 1,
    level: 5,
    characterModelId: 'thorn-warden',
    radius: 0.35,
    chaseMetersPerSecond: 2.3,
    strollMetersPerSecond: 0.51,
    aggroRadius: 4.5,
    leashMeters: 14,
    respawnSeconds: 90,
    health: 210,
    strikeSeconds: 1.7,
    hitChance: 0.65,
    damage: 10,
    balanceDamage: 8,
    bounty: 30,
  },
  'moss-troll': {
    name: 'Moss Troll',
    tier: 1,
    level: 5,
    characterModelId: 'moss-troll',
    radius: 0.45,
    chaseMetersPerSecond: 2,
    strollMetersPerSecond: 1,
    aggroRadius: 4.2,
    leashMeters: 15,
    respawnSeconds: 120,
    health: 230,
    strikeSeconds: 2.3,
    hitChance: 0.68,
    damage: 10,
    balanceDamage: 16,
    bounty: 33,
  },
  'plume-warden': {
    name: 'Plume Warden',
    tier: 1,
    level: 6,
    characterModelId: 'plume-warden',
    radius: 0.35,
    chaseMetersPerSecond: 2.8,
    strollMetersPerSecond: 0.56,
    aggroRadius: 5,
    leashMeters: 14,
    respawnSeconds: 90,
    health: 250,
    strikeSeconds: 1.3,
    hitChance: 0.65,
    damage: 11,
    balanceDamage: 6,
    bounty: 36,
  },
  'bloom-thrall': {
    name: 'Bloom Thrall',
    tier: 1,
    level: 6,
    characterModelId: 'bloom-thrall',
    radius: 0.4,
    chaseMetersPerSecond: 2.2,
    strollMetersPerSecond: 1.1,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 110,
    health: 280,
    strikeSeconds: 1.8,
    hitChance: 0.68,
    damage: 11,
    balanceDamage: 10,
    bounty: 40,
  },
  'strangler-vine': {
    name: 'Strangler Vine',
    tier: 1,
    level: 6,
    characterModelId: 'strangler-vine',
    radius: 0.45,
    chaseMetersPerSecond: 1.6,
    strollMetersPerSecond: 0.8,
    aggroRadius: 3.5,
    leashMeters: 15,
    respawnSeconds: 120,
    health: 310,
    strikeSeconds: 2.4,
    hitChance: 0.7,
    damage: 12,
    balanceDamage: 18,
    bounty: 44,
  },
  thornling: {
    name: 'Thornling',
    tier: 1,
    level: 6,
    characterModelId: 'thornling',
    radius: 0.3,
    chaseMetersPerSecond: 2,
    strollMetersPerSecond: 1.1,
    aggroRadius: 4,
    leashMeters: 13,
    respawnSeconds: 45,
    health: 45,
    strikeSeconds: 1.6,
    hitChance: 0.6,
    damage: 8,
    balanceDamage: 4,
    bounty: 0,
  },
  ver: {
    name: 'Ver',
    properName: true,
    tier: 1,
    level: 6,
    characterModelId: 'ver',
    radius: 0.5,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.9,
    aggroRadius: 7,
    leashMeters: 0,
    respawnSeconds: 900,
    health: 6000,
    strikeSeconds: 2.2,
    hitChance: 0.7,
    damage: 12,
    balanceDamage: 6,
    bounty: 300,
  },
  'swarm-scout': {
    name: 'Swarm Scout',
    tier: 1,
    level: 6,
    characterModelId: 'swarm-scout',
    radius: 0.25,
    chaseMetersPerSecond: 3.5,
    strollMetersPerSecond: 1.4,
    aggroRadius: 4.5,
    leashMeters: 12,
    respawnSeconds: 50,
    health: 245,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 11,
    balanceDamage: 4,
    bounty: 35,
  },
  'briar-fox': {
    name: 'Briar Fox',
    tier: 1,
    level: 6,
    characterModelId: 'briar-fox',
    radius: 0.3,
    chaseMetersPerSecond: 3.6,
    strollMetersPerSecond: 1.3,
    aggroRadius: 4.5,
    leashMeters: 13,
    respawnSeconds: 60,
    health: 260,
    strikeSeconds: 1.4,
    hitChance: 0.65,
    damage: 11,
    balanceDamage: 6,
    bounty: 37,
  },
  'dusk-chafer': {
    name: 'Dusk Chafer',
    tier: 1,
    level: 6,
    characterModelId: 'dusk-chafer',
    radius: 0.35,
    chaseMetersPerSecond: 2.6,
    strollMetersPerSecond: 1.1,
    aggroRadius: 4.5,
    leashMeters: 13,
    respawnSeconds: 70,
    health: 280,
    strikeSeconds: 1.9,
    hitChance: 0.65,
    damage: 12,
    balanceDamage: 12,
    bounty: 40,
  },
  'brood-egg': {
    name: 'Brood Egg',
    tier: 1,
    level: 6,
    characterModelId: 'brood-egg',
    radius: 0.25,
    chaseMetersPerSecond: 0,
    strollMetersPerSecond: 0,
    aggroRadius: 0,
    leashMeters: 0,
    respawnSeconds: 90,
    health: 60,
    strikeSeconds: 1,
    hitChance: 0,
    damage: 0,
    balanceDamage: 0,
    bounty: 0,
  },
  'brood-grub': {
    name: 'Brood Grub',
    tier: 1,
    level: 6,
    characterModelId: 'brood-grub',
    radius: 0.25,
    chaseMetersPerSecond: 0.96,
    strollMetersPerSecond: 0.39,
    aggroRadius: 4,
    leashMeters: 10,
    respawnSeconds: 90,
    health: 90,
    strikeSeconds: 1.8,
    hitChance: 0.6,
    damage: 6,
    balanceDamage: 5,
    bounty: 0,
  },
  'scythe-cricket': {
    name: 'Scythe Cricket',
    tier: 2,
    level: 7,
    characterModelId: 'scythe-cricket',
    radius: 0.3,
    chaseMetersPerSecond: 3.5,
    strollMetersPerSecond: 1.2,
    aggroRadius: 4.2,
    leashMeters: 13,
    respawnSeconds: 50,
    health: 280,
    strikeSeconds: 1.3,
    hitChance: 0.6,
    damage: 12,
    balanceDamage: 5,
    bounty: 45,
  },
  'poppy-sleeper': {
    name: 'Poppy Sleeper',
    tier: 2,
    level: 7,
    characterModelId: 'poppy-sleeper',
    radius: 0.3,
    chaseMetersPerSecond: 1.9,
    strollMetersPerSecond: 0.5,
    aggroRadius: 3.4,
    leashMeters: 13,
    respawnSeconds: 70,
    health: 330,
    strikeSeconds: 2,
    hitChance: 0.65,
    damage: 12,
    balanceDamage: 12,
    bounty: 49,
  },
  'grass-hyena': {
    name: 'Grass Hyena',
    tier: 2,
    level: 8,
    characterModelId: 'grass-hyena',
    radius: 0.35,
    chaseMetersPerSecond: 3.6,
    strollMetersPerSecond: 1.3,
    aggroRadius: 4.8,
    leashMeters: 14,
    respawnSeconds: 60,
    health: 350,
    strikeSeconds: 1.3,
    hitChance: 0.62,
    damage: 13,
    balanceDamage: 6,
    bounty: 50,
  },
  'dust-rhino': {
    name: 'Dust Rhino',
    tier: 2,
    level: 8,
    characterModelId: 'dust-rhino',
    radius: 0.47,
    chaseMetersPerSecond: 2.8,
    strollMetersPerSecond: 1,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 110,
    health: 400,
    strikeSeconds: 2.4,
    hitChance: 0.68,
    damage: 14,
    balanceDamage: 18,
    bounty: 54,
  },
  'chaff-rat': {
    name: 'Chaff Rat',
    tier: 2,
    level: 8,
    characterModelId: 'chaff-rat',
    radius: 0.25,
    chaseMetersPerSecond: 3.4,
    strollMetersPerSecond: 1.3,
    aggroRadius: 4,
    leashMeters: 12,
    respawnSeconds: 45,
    health: 340,
    strikeSeconds: 1.2,
    hitChance: 0.6,
    damage: 13,
    balanceDamage: 4,
    bounty: 50,
  },
  'noon-witch': {
    name: 'Noon Witch',
    tier: 2,
    level: 8,
    characterModelId: 'noon-witch',
    radius: 0.3,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.55,
    aggroRadius: 4,
    leashMeters: 13,
    respawnSeconds: 90,
    health: 385,
    strikeSeconds: 1.9,
    hitChance: 0.66,
    damage: 14,
    balanceDamage: 10,
    bounty: 53,
  },
  'den-lioness': {
    name: 'Den Lioness',
    tier: 2,
    level: 8,
    characterModelId: 'den-lioness',
    radius: 0.4,
    chaseMetersPerSecond: 3.8,
    strollMetersPerSecond: 1.4,
    aggroRadius: 5,
    leashMeters: 15,
    respawnSeconds: 80,
    health: 370,
    strikeSeconds: 1.4,
    hitChance: 0.65,
    damage: 14,
    balanceDamage: 9,
    bounty: 52,
  },
  'pride-guard': {
    name: 'Pride Guard',
    tier: 2,
    level: 9,
    characterModelId: 'pride-guard',
    radius: 0.45,
    chaseMetersPerSecond: 2.7,
    strollMetersPerSecond: 1.1,
    aggroRadius: 4,
    leashMeters: 14,
    respawnSeconds: 80,
    health: 410,
    strikeSeconds: 1.7,
    hitChance: 0.66,
    damage: 14,
    balanceDamage: 12,
    bounty: 55,
  },
  sunmane: {
    name: 'Sunmane',
    tier: 2,
    level: 9,
    characterModelId: 'sunmane',
    radius: 0.5,
    chaseMetersPerSecond: 2.6,
    strollMetersPerSecond: 1,
    aggroRadius: 6.5,
    leashMeters: 0,
    respawnSeconds: 600,
    health: 9700,
    strikeSeconds: 2,
    hitChance: 0.6,
    damage: 11,
    balanceDamage: 6,
    bounty: 225,
  },
  'horned-viper': {
    name: 'Horned Viper',
    tier: 2,
    level: 10,
    characterModelId: 'horned-viper',
    radius: 0.3,
    chaseMetersPerSecond: 2.2,
    strollMetersPerSecond: 0.7,
    hidesIn: 'sand',
    aggroRadius: 3.2,
    leashMeters: 12,
    respawnSeconds: 70,
    health: 450,
    strikeSeconds: 1.7,
    hitChance: 0.68,
    damage: 15,
    balanceDamage: 6,
    bounty: 58,
  },
  'dust-devil': {
    name: 'Dust Devil',
    tier: 2,
    level: 10,
    characterModelId: 'dust-devil',
    radius: 0.35,
    chaseMetersPerSecond: 3.3,
    strollMetersPerSecond: 1.2,
    aggroRadius: 4.8,
    leashMeters: 14,
    respawnSeconds: 60,
    health: 440,
    strikeSeconds: 1.3,
    hitChance: 0.62,
    damage: 15,
    balanceDamage: 12,
    bounty: 57,
  },
  'moon-scorpion': {
    name: 'Moon Scorpion',
    tier: 2,
    level: 10,
    characterModelId: 'moon-scorpion',
    radius: 0.4,
    chaseMetersPerSecond: 2.5,
    strollMetersPerSecond: 1,
    aggroRadius: 4.5,
    leashMeters: 13,
    respawnSeconds: 80,
    health: 500,
    strikeSeconds: 1.6,
    hitChance: 0.6,
    damage: 16,
    balanceDamage: 8,
    bounty: 62,
  },
  'reed-crocodile': {
    name: 'Reed Crocodile',
    tier: 2,
    level: 10,
    characterModelId: 'reed-crocodile',
    radius: 0.45,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.6,
    hidesIn: 'water',
    swims: true,
    aggroRadius: 3.4,
    leashMeters: 9,
    respawnSeconds: 100,
    health: 530,
    strikeSeconds: 2.2,
    hitChance: 0.68,
    damage: 16,
    balanceDamage: 16,
    bounty: 64,
  },
  'waste-vulture': {
    name: 'Waste Vulture',
    tier: 2,
    level: 11,
    characterModelId: 'waste-vulture',
    radius: 0.35,
    chaseMetersPerSecond: 2.7,
    strollMetersPerSecond: 1.1,
    aggroRadius: 5.5,
    leashMeters: 14,
    respawnSeconds: 70,
    health: 570,
    strikeSeconds: 1.4,
    hitChance: 0.58,
    damage: 17,
    balanceDamage: 6,
    bounty: 67,
  },
  mirage: {
    name: 'Mirage',
    tier: 2,
    level: 11,
    characterModelId: 'mirage',
    radius: 0.3,
    chaseMetersPerSecond: 3.4,
    strollMetersPerSecond: 1.2,
    aggroRadius: 5.5,
    leashMeters: 14,
    respawnSeconds: 80,
    health: 560,
    strikeSeconds: 1.3,
    hitChance: 0.56,
    damage: 17,
    balanceDamage: 5,
    bounty: 66,
  },
  'salt-husk': {
    name: 'Salt Husk',
    tier: 2,
    level: 11,
    characterModelId: 'salt-husk',
    radius: 0.4,
    chaseMetersPerSecond: 1.9,
    strollMetersPerSecond: 0.4,
    aggroRadius: 4,
    leashMeters: 14,
    respawnSeconds: 110,
    health: 660,
    strikeSeconds: 2.2,
    hitChance: 0.62,
    damage: 18,
    balanceDamage: 16,
    bounty: 74,
  },
  'sun-scarab': {
    name: 'Sun Scarab',
    tier: 2,
    level: 11,
    characterModelId: 'sun-scarab',
    radius: 0.35,
    chaseMetersPerSecond: 2.3,
    strollMetersPerSecond: 0.9,
    aggroRadius: 4,
    leashMeters: 13,
    respawnSeconds: 70,
    health: 580,
    strikeSeconds: 1.6,
    hitChance: 0.6,
    damage: 17,
    balanceDamage: 8,
    bounty: 68,
  },
  'bronze-sentinel': {
    name: 'Bronze Sentinel',
    tier: 2,
    level: 11,
    characterModelId: 'bronze-sentinel',
    radius: 0.4,
    chaseMetersPerSecond: 2.1,
    strollMetersPerSecond: 0.4,
    aggroRadius: 4.4,
    leashMeters: 14,
    respawnSeconds: 110,
    health: 670,
    strikeSeconds: 2.1,
    hitChance: 0.62,
    damage: 18,
    balanceDamage: 14,
    bounty: 74,
  },
  'drowned-cantor': {
    name: 'Drowned Cantor',
    tier: 2,
    level: 11,
    characterModelId: 'drowned-cantor',
    radius: 0.35,
    chaseMetersPerSecond: 2.4,
    strollMetersPerSecond: 0.45,
    aggroRadius: 4.2,
    leashMeters: 13,
    respawnSeconds: 80,
    health: 610,
    strikeSeconds: 1.5,
    hitChance: 0.57,
    damage: 17,
    balanceDamage: 8,
    bounty: 70,
  },
  wrecker: {
    name: 'Wrecker',
    tier: 2,
    level: 12,
    characterModelId: 'wrecker',
    radius: 0.35,
    chaseMetersPerSecond: 2.7,
    strollMetersPerSecond: 0.6,
    aggroRadius: 5,
    leashMeters: 14,
    respawnSeconds: 90,
    health: 710,
    strikeSeconds: 1.5,
    hitChance: 0.6,
    damage: 19,
    balanceDamage: 8,
    bounty: 77,
  },
  'reef-crab': {
    name: 'Reef Crab',
    tier: 2,
    level: 12,
    characterModelId: 'reef-crab',
    radius: 0.45,
    chaseMetersPerSecond: 2.4,
    strollMetersPerSecond: 0.9,
    aggroRadius: 4,
    leashMeters: 13,
    respawnSeconds: 100,
    health: 790,
    strikeSeconds: 2.2,
    hitChance: 0.64,
    damage: 21,
    balanceDamage: 16,
    bounty: 83,
  },
  'drowned-deckhand': {
    name: 'Drowned Deckhand',
    tier: 2,
    level: 12,
    characterModelId: 'drowned-deckhand',
    radius: 0.35,
    chaseMetersPerSecond: 2,
    strollMetersPerSecond: 0.5,
    aggroRadius: 4.5,
    leashMeters: 13,
    respawnSeconds: 90,
    health: 750,
    strikeSeconds: 1.8,
    hitChance: 0.6,
    damage: 20,
    balanceDamage: 10,
    bounty: 80,
  },
  'surf-stallion': {
    name: 'Surf Stallion',
    tier: 2,
    level: 12,
    characterModelId: 'surf-stallion',
    radius: 0.45,
    chaseMetersPerSecond: 3.9,
    strollMetersPerSecond: 1.2,
    aggroRadius: 5.2,
    leashMeters: 15,
    respawnSeconds: 100,
    health: 730,
    strikeSeconds: 1.5,
    hitChance: 0.57,
    damage: 20,
    balanceDamage: 12,
    bounty: 79,
  },
  aestas: {
    name: 'Aestas',
    properName: true,
    tier: 2,
    level: 12,
    characterModelId: 'aestas',
    radius: 0.8,
    chaseMetersPerSecond: 1.8,
    strollMetersPerSecond: 0.9,
    aggroRadius: 7,
    leashMeters: 0,
    respawnSeconds: 900,
    health: 15_500,
    strikeSeconds: 2.2,
    hitChance: 0.7,
    damage: 14,
    balanceDamage: 8,
    bounty: 450,
  },

  wolf: {
    name: 'Wolf',
    tier: 2,
    level: 8,
    characterModelId: 'wolf',
    radius: 0.3,
    chaseMetersPerSecond: 3.8,
    strollMetersPerSecond: 1.4,
    aggroRadius: 4.2,
    leashMeters: 14,
    respawnSeconds: 50,
    health: 55,
    strikeSeconds: 1.1,
    hitChance: 0.6,
    damage: 10,
    balanceDamage: 4,
    bounty: 13,
  },
  boar: {
    name: 'Boar',
    tier: 2,
    level: 10,
    characterModelId: 'boar',
    radius: 0.35,
    chaseMetersPerSecond: 2.3,
    strollMetersPerSecond: 1.15,
    aggroRadius: 3.6,
    leashMeters: 13,
    respawnSeconds: 70,
    health: 380,
    strikeSeconds: 1.7,
    hitChance: 0.7,
    damage: 20,
    balanceDamage: 12,
    bounty: 24,
  },
  bogey: {
    name: 'Bogey',
    tier: 2,
    level: 12,
    characterModelId: 'bogey',
    radius: 0.4,
    chaseMetersPerSecond: 1.9,
    strollMetersPerSecond: 0.95,
    aggroRadius: 4.5,
    leashMeters: 12,
    respawnSeconds: 240,
    health: 500,
    strikeSeconds: 2.2,
    hitChance: 0.72,
    damage: 26,
    balanceDamage: 9,
    bounty: 45,
  },
  'skeleton-minion': {
    name: 'Skeleton',
    tier: 3,
    level: 14,
    characterModelId: 'skeleton-minion',
    radius: 0.3,
    chaseMetersPerSecond: 2.6,
    strollMetersPerSecond: 1.3,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 45,
    health: 300,
    strikeSeconds: 1.2,
    hitChance: 0.65,
    damage: 14,
    balanceDamage: 5,
    bounty: 14,
  },
  'skeleton-warrior': {
    name: 'Skeleton Warrior',
    tier: 3,
    level: 18,
    characterModelId: 'skeleton-warrior',
    radius: 0.3,
    chaseMetersPerSecond: 2.2,
    strollMetersPerSecond: 1.1,
    aggroRadius: 4.5,
    leashMeters: 15,
    respawnSeconds: 75,
    health: 720,
    strikeSeconds: 1.8,
    hitChance: 0.8,
    damage: 27,
    balanceDamage: 10,
    bounty: 30,
  },
  necromancer: {
    name: 'Necromancer',
    tier: 3,
    level: 18,
    characterModelId: 'necromancer',
    radius: 0.3,
    chaseMetersPerSecond: 2,
    strollMetersPerSecond: 1,
    aggroRadius: 6,
    leashMeters: 0,
    respawnSeconds: 600,
    health: 10900,
    strikeSeconds: 2,
    hitChance: 0.7,
    damage: 20,
    balanceDamage: 12,
    bounty: 200,
  },
} as const satisfies Record<string, MonsterKind>;
export type MonsterKindId = keyof typeof MONSTER_KINDS;

export const MONSTER_KIND_IDS = Object.keys(MONSTER_KINDS) as MonsterKindId[];

export function isMonsterKindId(value: string): value is MonsterKindId {
  return Object.hasOwn(MONSTER_KINDS, value);
}

export function monsterKind(id: MonsterKindId): MonsterKind {
  return MONSTER_KINDS[id];
}

/**
 * How a pack stirs. A nightmare at rest or wandering within `radiusMeters` of one that sets off,
 * starting a fight or starting to follow, becomes aware of it `delaySeconds` later and follows it, not
 * knowing whom or why. It starts a fight of its own only once a dreamer comes within its own notice,
 * and stirs its own neighbors as it starts following, each hop as much later.
 */
export const NIGHTMARE_AWARENESS = { radiusMeters: 4, delaySeconds: 1 } as const;

/**
 * How long a nightmare that lies in wait (`MonsterKind.hidesIn`) takes to come out: from when it
 * notices someone, or its neighbor stirs, it neither moves nor strikes for as long. It holds the
 * bodies' clips of coming out, 22 frames at 24 fps, and is the time a pack's awareness takes, so one
 * its neighbor stirs is out as it sets off.
 */
export const COMING_OUT_SECONDS = NIGHTMARE_AWARENESS.delaySeconds;

/**
 * How a nightmare at rest moves while some dreamer sees its sector: every `everySeconds`, a random
 * span between `min` and `max`, it walks at its kind's stroll speed to a random point of its spawn
 * area. A boss and its summons never wander, nor does a kind that lies in wait.
 */
export const NIGHTMARE_WANDER = { everySeconds: { min: 6, max: 15 } } as const;

/**
 * Where a telegraphed move strikes, laid at its origin and heading as it is cast: a `circle` of
 * `radius` round the origin; a `ring` from `innerRadius` out to `radius`, whose middle is safe; a
 * `line` from the origin `length` along the heading, `halfWidth` to either side of it; or some of the
 * `lanes` of a beach (`LanesArea`).
 */
export type TelegraphArea =
  | { shape: 'circle'; radius: number }
  | { shape: 'ring'; innerRadius: number; radius: number }
  | { shape: 'line'; length: number; halfWidth: number }
  | LanesArea;

/**
 * A beach laid round the spot its boss stands on, whatever the heading: `lanes` side by side from west
 * to east, each `laneMeters` wide, the spot in the middle of them and `northMeters` south of where they
 * begin. They run `depth` meters south over the sand to the tide line and on into the sea, `reachMeters`
 * in all.
 */
export interface LanesArea {
  shape: 'lanes';
  lanes: number;
  laneMeters: number;
  northMeters: number;
  depth: number;
  reachMeters: number;
}

/**
 * A move a nightmare telegraphs on the ground before it strikes there. Once `seconds` have run it
 * strikes every dreamer inside its area, center within it, whom nightmares do not leave alone.
 */
export interface Telegraph {
  area: TelegraphArea;
  seconds: number;
  damage: number;
  balanceDamage: number;
  /**
   * Set on a line its caster runs down once its seconds have run: how fast, and how far its front is
   * ahead of its middle. It strikes each dreamer as the caster reaches them (`runReaches`), not all at
   * once.
   */
  runs?: { metersPerSecond: number; frontMeters: number };
  /**
   * Set on lanes a wave rolls up once its seconds have run: how fast, from the tide line on. It
   * strikes each dreamer as its water reaches them (`waveReaches`), not all at once.
   */
  rolls?: { metersPerSecond: number };
}

/** Aestas' beach: 20 by 16 m of sand, five lanes wide. */
const BEACH: LanesArea = { shape: 'lanes', lanes: 5, laneMeters: 4, northMeters: 2, depth: 16, reachMeters: 25 };

/**
 * Each telegraphed move by its kind, which both sides read: the client draws its area and fills it
 * over `seconds`, or over a longer warning the `telegraph` frame names. A `bud` harms no one: it is
 * the circle a bud fills, which a dreamer stands in to tend it.
 */
export const TELEGRAPHS = {
  wail: { area: { shape: 'circle', radius: 4 }, seconds: 2.5, damage: 45, balanceDamage: 15 },
  sting: { area: { shape: 'line', length: 7, halfWidth: 0.9 }, seconds: 2, damage: 28, balanceDamage: 12 },
  'wing-gust': { area: { shape: 'circle', radius: 3 }, seconds: 4, damage: 22, balanceDamage: 15 },
  choke: { area: { shape: 'circle', radius: 3.5 }, seconds: 4, damage: 55, balanceDamage: 15 },
  bloom: { area: { shape: 'ring', innerRadius: 2.5, radius: 12 }, seconds: 3.5, damage: 70, balanceDamage: 15 },
  bud: { area: { shape: 'circle', radius: 1.5 }, seconds: 9, damage: 0, balanceDamage: 0 },
  charge: { area: { shape: 'line', length: 10, halfWidth: 1.2 }, seconds: 2.5, damage: 34, balanceDamage: 14, runs: { metersPerSecond: 7, frontMeters: 1 } },
  roar: { area: { shape: 'circle', radius: 6 }, seconds: 4.5, damage: 38, balanceDamage: 15 },
  wave: { area: BEACH, seconds: 4.2, damage: 55, balanceDamage: 20, rolls: { metersPerSecond: 5 } },
  pull: { area: BEACH, seconds: 3, damage: 40, balanceDamage: 20 },
  noon: { area: { shape: 'circle', radius: 6.5 }, seconds: 3.6, damage: 90, balanceDamage: 20 },
} as const satisfies Record<TelegraphKind, Telegraph>;

/**
 * Where a telegraphed move was cast: its origin and the heading it was cast along, which only a line
 * reads. `reach` is how far a line runs where something stops it short of its length, or how far the
 * sand of a beach reached to the tide line. `lanes` are the lanes of a beach it strikes, from 0 in the west.
 */
export interface TelegraphCast {
  x: number;
  z: number;
  heading: Heading;
  reach?: number;
  lanes?: readonly number[];
}

/** The lane of a beach laid round `spot` that the point lies in, from 0 in the west, or `undefined` beside or past the ends of them all. */
export function laneAt(area: LanesArea, spot: Point, point: Point): number | undefined {
  const lane = Math.floor((point.x - spot.x) / area.laneMeters + area.lanes / 2);
  const along = shoreMeters(area, spot, point);
  return lane < 0 || lane >= area.lanes || along < 0 || along > area.reachMeters ? undefined : lane;
}

/** How far down a beach laid round `spot` the point lies, from its north end toward the sea and on into it. */
export function shoreMeters(area: LanesArea, spot: Point, point: Point): number {
  return point.z - spot.z + area.northMeters;
}

/** Whether `point` lies inside `area` cast at `cast`, its edge included. */
export function telegraphCovers(area: TelegraphArea, cast: TelegraphCast, point: Point): boolean {
  const dx = point.x - cast.x;
  const dz = point.z - cast.z;
  switch (area.shape) {
    case 'circle':
      return Math.hypot(dx, dz) <= area.radius;
    case 'ring': {
      const away = Math.hypot(dx, dz);
      return away >= area.innerRadius && away <= area.radius;
    }
    case 'line': {
      const { x: across, z: along } = worldToModel({ x: cast.x, z: cast.z, yaw: cast.heading }, point);
      return along >= 0 && along <= area.length && Math.abs(across) <= area.halfWidth;
    }
    case 'lanes': {
      const lane = laneAt(area, cast, point);
      return lane !== undefined && cast.lanes?.includes(lane) === true;
    }
  }
}

/**
 * The kinds only a boss brings into its fight, never a spawn. Driven off, one pays, drops, and
 * counts for nothing, so a boss's summons are never a source of coins or experience, and none is ever
 * an elite, leaves a trophy, or is named by a bounty.
 */
export const SUMMONED_KINDS = ['nurse-bee', 'thornling'] as const satisfies readonly MonsterKindId[];
export type SummonedKindId = (typeof SUMMONED_KINDS)[number];

export function isSummonedKindId(value: string): value is SummonedKindId {
  return (SUMMONED_KINDS as readonly string[]).includes(value);
}

/** The kinds that hatch another (`MonsterSpawn.hatches`). An egg lies where it stands and strikes no one. */
export const EGG_KINDS = ['newt-egg', 'brood-egg'] as const satisfies readonly MonsterKindId[];
export type EggKindId = (typeof EGG_KINDS)[number];

export function isEggKindId(value: string): value is EggKindId {
  return (EGG_KINDS as readonly string[]).includes(value);
}

/**
 * Every egg, and the grub of a wild comb. Driven off, or broken, one pays and drops nothing, leaves no trophy,
 * and is never an elite or a bounty, though a quest that names it counts it. The Melt Newt an egg hatches is
 * the ordinary nightmare, and pays as one.
 */
export const BROOD_KINDS = [...EGG_KINDS, 'brood-grub'] as const satisfies readonly MonsterKindId[];
export type BroodKindId = (typeof BROOD_KINDS)[number];

export function isBroodKindId(value: string): value is BroodKindId {
  return (BROOD_KINDS as readonly string[]).includes(value);
}

/** The kinds that pay and drop nothing: a boss's summons, the eggs, and a comb's brood. */
export type UnpaidKindId = SummonedKindId | BroodKindId;

/**
 * How an egg hatches. A dreamer who comes `withinMeters` of it, or a neighbor that sets off to fight, stirs it.
 * It breaks open `seconds` later, once fewer than `maxStanding` of what its sector's eggs hatched stand there.
 */
export const HATCHING = { withinMeters: 5, seconds: 12, maxStanding: 3 } as const;

/**
 * One of a boss's telegraphed moves under the `due` schedule. It is cast `firstSeconds` into a fight
 * and then `everySeconds` after it last struck, once a dreamer stands where it would strike. As it
 * casts it, the boss says `line`, English, keyed in the dialog catalog.
 */
export interface BossMove {
  telegraph: TelegraphKind;
  firstSeconds: number;
  everySeconds: number;
  line: string;
}

/** What a boss says as each fight begins and as it is driven off, English and keyed in the dialog catalog, naming no one. */
interface BossLines {
  begin: string;
  drivenOff: string;
}

/**
 * What each dreamer after the first adds to a boss, as a share of what it has for one. It adds to the boss's
 * health, and to the harm of its strikes and of each telegraphed move, which grows no further than for
 * `HARM_GROWS_TO` dreamers. How many it counts is its party (`bossParty`). One move of each season's last boss,
 * Ver's `bloom` and Aestas' `noon`, fells a healthy dreamer of its level from a party of three on, and the
 * Necromancer's `wail` does from four on. Every other move leaves them standing, whatever the party.
 */
export interface BossGrowth {
  health: number;
  moves: Partial<Record<TelegraphKind, number>>;
  strikes: number;
}

/** The most dreamers a boss's harm grows for, since more of them fall no slower to one strike than so many do. */
const HARM_GROWS_TO = 4;
/** How many levels below a boss a dreamer no longer counts in its party. */
const LEVELS_UNCOUNTED = 5;

/**
 * How many dreamers a boss counts those of the `levels` as: one of its level or above as one, and
 * each level below it a fifth less, so a friend who can hardly hurt it hardly strengthens it. It counts
 * one at the least.
 */
export function bossParty(bossLevel: number, levels: Iterable<number>): number {
  let fifths = 0;
  for (const level of levels) fifths += clamp(LEVELS_UNCOUNTED + level - bossLevel, 0, LEVELS_UNCOUNTED);
  return Math.max(1, fifths / LEVELS_UNCOUNTED);
}

/** The most health a boss of the kind has against the party. */
export function bossHealth(kind: MonsterKind, { health }: BossGrowth, party: number): number {
  return Math.round(kind.health * (1 + health * (party - 1)));
}

/** How many times its harm against one a boss's moves, or its strikes, deal against the party. */
export function bossHarm(perDreamer: number, party: number): number {
  return 1 + perDreamer * (Math.min(party, HARM_GROWS_TO) - 1);
}

/**
 * A boss that casts each of its `moves` when it is due, one at a time, holding still until it
 * strikes. Every `callEverySeconds`, from the start of a fight, it calls up to `perCall` minions of
 * the kind `minions.kind` round it, within `withinMeters`, while fewer than `maxAlive` stand, both by
 * its party (`byDreamers`).
 */
export interface DueBossMoves {
  schedule: 'due';
  giveUpSeconds: number;
  perDreamer: BossGrowth;
  moves: readonly BossMove[];
  minions: { kind: MonsterKindId; maxAlive: readonly number[]; perCall: readonly number[]; callEverySeconds: number; withinMeters: number };
  lines: BossLines;
}

/**
 * A beat of a rotation, at `at` seconds into each cycle, or `afterFlight` seconds after the last bud
 * of the cycle's flight fills: the boss calls up its summons (`call`), flings its buds (`fling`), or
 * casts a telegraphed move (`cast`). It says `line` as it does.
 */
export type BossBeat = { at: number | { afterFlight: number }; line: string } & ({ act: 'call' } | { act: 'fling' } | BossCastBeat);

/**
 * A beat that casts a telegraphed move, toward the dreamer the boss chases, or the one of its chamber
 * `farthest` from it. One that lands `byTurns` falls on the dreamer farthest from the boss and round
 * the boss itself in turn, the dreamer first, and on the dreamer again where no one stands round the
 * boss. Once the boss has entered a phase it warns for `rousedSeconds` in place of its
 * telegraph's seconds.
 */
interface BossCastBeat {
  act: 'cast';
  telegraph: TelegraphKind;
  toward?: 'farthest';
  lands?: 'byTurns';
  rousedSeconds?: number;
}

/**
 * A rotation boss's summons, who fly from fixed points to feed it. A call brings `perCall` of the kind, by its
 * party as the call begins (`byDreamers`), at `releaseSeconds` into the call, from `points`, offsets from its
 * chamber's center wherever it stands (`callPoints`). The sector reader refuses a spawn with a point off its
 * sector. A point may lie in a wall. In a call against a party of one each further summon leaves the free point
 * nearest the one before, and a fight's first call starts from the point farthest from the boss. A summon flies
 * straight at it through every body, never turned by threat, and one that comes within `feedWithinMeters` of it
 * feeds it: it gives the boss `healShare` of its health for one and the next of the `gorged` stacks, and
 * leaves. A summon driven off puts `royal-jelly` on the dreamer who drove it off and on each standing dreamer
 * within `jellyMeters` of them, and takes the top `gorged` stack off. A call whose every summon was driven off
 * costs the boss `hungerShare` of its health at once, credited to those who drove them off, and puts `hungry`
 * on it.
 */
export interface BossCall {
  kind: SummonedKindId;
  perCall: readonly number[];
  releaseSeconds: number;
  points: readonly Point[];
  feedWithinMeters: number;
  healShare: number;
  jellyMeters: number;
  hungerShare: number;
}

/** Where a call's summons leave from: its `points` laid round the center of the boss's chamber, `area`. */
export function callPoints(call: BossCall, area: Rect): Point[] {
  const center = rectCenter(area);
  return call.points.map((offset) => ({ x: center.x + offset.x, z: center.z + offset.z }));
}

/** The character model a boss's bud is drawn as, at its point for its warning. */
export const BUD_MODEL_ID = 'ver-bud';

/**
 * A rotation boss's buds. A fling lays `perFling` of them, by its party then (`byDreamers`). Each is a `bud`
 * telegraph between `nearestMeters` and `farthestMeters` from the boss toward a dreamer in the chamber, a
 * tender first and a Fighter last. A further bud toward a dreamer one already lies toward lands `besideDegrees`
 * beside it, either side in turn. A bud fills over its telegraph's seconds, each further bud `staggerSeconds`
 * later than the one before. The boss holds its strikes until the fling's `releaseSeconds`. A bud with a
 * dreamer inside as it fills opens: it soothes the boss by `sootheShare` of its health for one, credited to
 * those inside, and gives each of them `health` and `balance`. A flight whose every bud opened puts `spent` on
 * the boss for `fullBloomSeconds`. A bud no one tends bursts: it gives the boss `burstShare` of its health for
 * one back and raises a summon of `burstKind` at its point while fewer than `maxStanding` of the boss's stand.
 * While `overgrownAt` or more stand, the boss holds `overgrown`.
 */
export interface BossBuds {
  perFling: readonly number[];
  releaseSeconds: number;
  nearestMeters: number;
  farthestMeters: number;
  besideDegrees: number;
  staggerSeconds: number;
  sootheShare: number;
  health: number;
  balance: number;
  fullBloomSeconds: number;
  burstShare: number;
  burstKind: SummonedKindId;
  maxStanding: number;
  overgrownAt: number;
}

/**
 * A boss's charge: the cast of a line it runs down itself (`Telegraph.runs`), through every body, to the first
 * thing that stops it (`chargeRun`). One that struck a dreamer is done at its line's end. One that struck no
 * one and ends at a standing rock of `rocks` crashes. That costs the boss `crashShare` of its health, credited
 * to the dreamers of its chamber, cracks the rock, and leaves the boss lying `spent` for `crashSeconds`. After
 * any other the boss walks back to where it rests, striking no one on its way, until its next beat.
 */
export interface BossCharge {
  crashShare: number;
  crashSeconds: number;
  rocks: BossRocks;
}

/**
 * The rocks of a boss's chamber, by the models of the placements that stand for them: `whole`,
 * `cracked` once the boss ran into it, and `down`, which stands in no one's way and stops no charge.
 * The `down` model lies along its own x from its stump, which it carries at `stump` and which stands
 * where the rock stood.
 */
export interface BossRocks {
  whole: string;
  cracked: string;
  down: string;
  stump: Point;
}

/**
 * The tide on a boss's `beach`, its chamber, with the sea along its south side.
 *
 * The wave floods every lane but `dryLanes` of them, never the one most dreamers stand in and as far as may be
 * none out of a dreamer's reach (`dryLanes` in `tide.ts`), and its Pull runs back out through those that stayed
 * dry. A wave that catches no one breaks on the boss. That costs it `breakShare` of its health, credited to the
 * dreamers of its beach, leaves it `spent`, and gives each of them `health` as cool water. After one that
 * catches anyone the tide takes `fedMeters` of sand. For each dreamer a move catches, the boss gets the move's
 * `fedShares` of its health for one back, and of its maximum at the most.
 *
 * The tide never leaves less than `leastMeters` and comes and goes at `metersPerSecond`. It stays where it came
 * until the boss is out of its fight with no dreamer on the sand. While the fight runs, whoever stands more
 * than `wadeMeters` past the tide line loses `seaHarm` Health a second.
 */
export interface BossTide {
  beach: LanesArea;
  dryLanes: number;
  breakShare: number;
  health: number;
  fedShares: Partial<Record<TelegraphKind, number>>;
  fedMeters: number;
  leastMeters: number;
  metersPerSecond: number;
  wadeMeters: number;
  seaHarm: number;
}

/**
 * How a boss flings its blow at whomever it chases beyond its reach, in its chamber or as far past it as `keepsMeters` has it: it
 * leaves the boss `releaseSeconds` after the throw and flies at `metersPerSecond` (`flungSeconds`).
 */
export interface FlungBlow {
  releaseSeconds: number;
  metersPerSecond: number;
}

/**
 * The seconds from a boss's throw until its blow lands on a dreamer `meters` off, center to center, as
 * they stand at the throw.
 */
export function flungSeconds({ releaseSeconds, metersPerSecond }: FlungBlow, meters: number): number {
  return releaseSeconds + meters / metersPerSecond;
}

/**
 * A boss that holds where it rests and never chases, or that `chases` between its beats. It runs its `beats`
 * every `cycleSeconds`, the first cycle `firstCycleSeconds` into a fight. Each move is cast on its beat whether
 * or not anyone stands in it, though a beat waits while a move that harms is under way, or while a call or a
 * fling winds up. The boss grows by `perDreamer` with its party. Whoever fought it in its fight it holds past its
 * chamber's edge too, as far as `keepsMeters` from where it stands, where the open ground round it reaches further.
 *
 * It enters each of its `phases` once a fight, the first time its health falls to `belowShare` of its maximum,
 * saying the phase's `line` where it has one. Each phase entered brings one more summon to a call and one more
 * bud to a fling. It may bring `rocksDown` more of the chamber's rocks down, have the tide take `tideMeters` of
 * the beach, and leave only `dryLanes` of its lanes dry from then on.
 *
 * A move's first cast in a fight warns and harms as `FIRST_CAST` says. A move that had a dreamer in its area as
 * it was cast and catches no one as it strikes leaves the boss `spent`. A charge ends as `BossCharge` says
 * instead, and of the moves of a boss with a `tide` only the wave leaves it so (`BossTide`). One that chases
 * lies open while it is spent, neither moving nor striking. For each dreamer one of its moves catches, a boss
 * with a `bloodShare` takes that share of its health for one back and the next of the `blood` stacks.
 */
export interface RotationBossMoves {
  schedule: 'rotation';
  chases?: true;
  giveUpSeconds: number;
  cycleSeconds: number;
  firstCycleSeconds: number;
  beats: readonly BossBeat[];
  perDreamer: BossGrowth;
  keepsMeters?: number;
  flings?: FlungBlow;
  bloodShare?: number;
  phases: readonly { belowShare: number; line?: string; rocksDown?: number; tideMeters?: number; dryLanes?: number }[];
  call?: BossCall;
  buds?: BossBuds;
  charge?: BossCharge;
  tide?: BossTide;
  lines: BossLines;
}

/**
 * What a boss does besides striking, once it has a dreamer to chase: its moves on a `due` schedule,
 * as the Necromancer's, or on a `rotation`, as the seasons' bosses'. Its fight ends once it has had no
 * one to chase for `giveUpSeconds` and no telegraph of its, a move or a bud, is under way.
 */
export type BossMoves = DueBossMoves | RotationBossMoves;

/** How a rotation boss's move warns and harms the first time it is cast in a fight: `extraSeconds` longer, and at `harmShare` of its harm. */
export const FIRST_CAST = { extraSeconds: 1, harmShare: 0.5 } as const;

/** The niches in the walls of the Queen's Cell, offsets from its center, where the Hive Queen rests. */
const QUEENS_NICHES: readonly Point[] = [
  { x: 6.4, z: -5.16 },
  { x: 3.84, z: -5.16 },
  { x: -2.56, z: -5.16 },
  { x: -5.12, z: -5.16 },
  { x: -6.44, z: -1.28 },
  { x: -6.44, z: 2.56 },
  { x: -6.44, z: 5.12 },
];

/** The bosses' moves, by their kind. A nightmare of one of these kinds spawns as a boss and never as an elite. */
export const BOSS_MOVES = {
  'hive-queen': {
    schedule: 'rotation',
    giveUpSeconds: 5,
    cycleSeconds: 20,
    firstCycleSeconds: 3,
    beats: [
      { at: 0, act: 'call', line: 'Daughters, wake. Your queen hungers.' },
      { at: 8, act: 'cast', telegraph: 'sting', line: 'Hold still. One sting, and you sleep.' },
      { at: 12, act: 'cast', telegraph: 'wing-gust', line: 'Down, all of you. Feel the hive breathe.' },
    ],
    perDreamer: { health: 0.75, moves: { sting: 0.6, 'wing-gust': 0.6 }, strikes: 1 },
    phases: [{ belowShare: 0.5, line: 'You cut my comb. Now every cell wakes.' }],
    call: {
      kind: 'nurse-bee',
      perCall: [1, 2, 2, 3, 3, 4, 4, 5],
      releaseSeconds: 2,
      points: QUEENS_NICHES,
      feedWithinMeters: 0.85,
      healShare: 0.08,
      jellyMeters: 2,
      hungerShare: 0.06,
    },
    lines: {
      begin: 'More mouths at my comb? Then you will feed it.',
      drivenOff: 'The comb outlives its queen. Next spring, another.',
    },
  },
  ver: {
    schedule: 'rotation',
    giveUpSeconds: 5,
    cycleSeconds: 22,
    firstCycleSeconds: 3,
    beats: [
      { at: 0, act: 'fling', line: 'Take them. Every bud wants to wake.' },
      { at: 3, act: 'cast', telegraph: 'choke', lands: 'byTurns', line: 'Breathe it in. Breathe until you sleep.' },
      { at: { afterFlight: 3 }, act: 'cast', telegraph: 'bloom', line: 'Come close. The bloom is gentlest at its heart.' },
    ],
    perDreamer: { health: 0.65, moves: { choke: 0.4, bloom: 0.7 }, strikes: 1 },
    keepsMeters: 14,
    flings: { releaseSeconds: 0.37, metersPerSecond: 12 },
    phases: [{ belowShare: 0.66 }, { belowShare: 0.33 }],
    buds: {
      perFling: [1, 2, 2, 3, 3],
      releaseSeconds: 1.75,
      nearestMeters: 5.5,
      farthestMeters: 7,
      besideDegrees: 40,
      staggerSeconds: 3,
      sootheShare: 0.08,
      health: 15,
      balance: 15,
      fullBloomSeconds: 6,
      burstShare: 0.05,
      burstKind: 'thornling',
      maxStanding: 4,
      overgrownAt: 3,
    },
    lines: {
      begin: 'Is it spring? Still? I woke so long ago, and nothing will stop waking.',
      drivenOff: 'Quiet now... I remember the thaw. The first green. Let me rest.',
    },
  },
  sunmane: {
    schedule: 'rotation',
    chases: true,
    giveUpSeconds: 5,
    cycleSeconds: 24,
    firstCycleSeconds: 3,
    beats: [
      { at: 0, act: 'cast', telegraph: 'charge', toward: 'farthest', line: 'Run, little one. Give me something to chase.' },
      { at: 11, act: 'cast', telegraph: 'roar', rousedSeconds: 3.4, line: 'Hear what the dark hears.' },
    ],
    perDreamer: { health: 0.35, moves: { charge: 0.8, roar: 0.8 }, strikes: 1 },
    bloodShare: 0.05,
    phases: [{ belowShare: 0.5, rocksDown: 2, line: 'Even the rock kneels to me.' }],
    charge: {
      crashShare: 0.07,
      crashSeconds: 6,
      rocks: { whole: 'rest-pillar', cracked: 'rest-pillar-cracked', down: 'rest-pillar-down', stump: { x: -0.127, z: -0.009 } },
    },
    lines: {
      begin: 'You brought me no sun. Then I will take what light you have.',
      drivenOff: 'It is dim in here... Domitor? Is it evening?',
    },
  },
  aestas: {
    schedule: 'rotation',
    giveUpSeconds: 5,
    cycleSeconds: 36,
    firstCycleSeconds: 3,
    beats: [
      { at: 0, act: 'cast', telegraph: 'wave', line: 'It left me once. Watch how it comes home.' },
      { at: 9, act: 'cast', telegraph: 'pull', line: 'Do not trust the quiet water.' },
      { at: 20, act: 'cast', telegraph: 'noon', lands: 'byTurns', line: 'Look up. There is no evening here.' },
    ],
    perDreamer: { health: 0.45, moves: { wave: 0.65, pull: 0.75, noon: 1 }, strikes: 1 },
    flings: { releaseSeconds: 0.37, metersPerSecond: 12 },
    phases: [
      { belowShare: 0.75, tideMeters: 3 },
      { belowShare: 0.5, tideMeters: 3, dryLanes: 1 },
      { belowShare: 0.25, tideMeters: 3 },
    ],
    tide: {
      beach: BEACH,
      dryLanes: 2,
      breakShare: 0.07,
      health: 30,
      fedShares: { wave: 0.05, noon: 0.1 },
      fedMeters: 1,
      leastMeters: 7,
      metersPerSecond: 1.5,
      wadeMeters: 0.15,
      seaHarm: 6,
    },
    lines: {
      begin: 'Stay. The day is not over. I will not let it be over.',
      drivenOff: 'Oh... the shadows are long. How cool it is. Let it set.',
    },
  },
  necromancer: {
    schedule: 'due',
    giveUpSeconds: 5,
    perDreamer: { health: 0.75, moves: { wail: 1.8 }, strikes: 1 },
    moves: [{ telegraph: 'wail', firstSeconds: 4, everySeconds: 10, line: 'Hear my dead wail! Let the dream forget your names!' }],
    minions: { kind: 'skeleton-minion', maxAlive: [2, 2, 4, 4, 6], perCall: [1, 1, 2, 2, 3], callEverySeconds: 20, withinMeters: 3 },
    lines: {
      begin: 'Who walks among my dead? Stay, then. The graves have room for all of you.',
      drivenOff: 'No grave holds me. The dream frays, and I rise again.',
    },
  },
} as const satisfies Partial<Record<MonsterKindId, BossMoves>>;
export type BossKindId = keyof typeof BOSS_MOVES;

export const BOSS_KIND_IDS = Object.keys(BOSS_MOVES) as BossKindId[];

export function isBossKindId(value: string): value is BossKindId {
  return Object.hasOwn(BOSS_MOVES, value);
}

/** The moves of a boss of the kind, or `undefined` for a kind that is no boss. */
export function bossMoves(id: MonsterKindId): BossMoves | undefined {
  const moves: Partial<Record<MonsterKindId, BossMoves>> = BOSS_MOVES;
  return moves[id];
}

/** The boss's moves of a kind on the `rotation` schedule, or `undefined` for any other kind. */
export function rotationMoves(id: MonsterKindId): RotationBossMoves | undefined {
  const moves = bossMoves(id);
  return moves?.schedule === 'rotation' ? moves : undefined;
}

/** The entry of a table by dreamers, from one, for the party given, a part of a dreamer left out: the last for more than it lists. */
export function byDreamers<T>(table: readonly T[], party: number): T {
  return table[Math.min(Math.floor(party), table.length) - 1]!;
}

/** Every telegraph a boss lays: its moves', and a fling's buds. */
export function bossTelegraphs(moves: BossMoves): TelegraphKind[] {
  if (moves.schedule === 'due') return moves.moves.map((move) => move.telegraph);
  return moves.beats.flatMap((beat): TelegraphKind[] => {
    switch (beat.act) {
      case 'cast':
        return [beat.telegraph];
      case 'fling':
        return ['bud'];
      case 'call':
        return [];
    }
  });
}

/** Every line a boss says: as a fight begins, as it casts, calls, or flings, as it enters a phase, and as it is driven off. */
export function bossLines(moves: BossMoves): string[] {
  const acts = moves.schedule === 'due' ? moves.moves.map((move) => move.line) : moves.beats.map((beat) => beat.line);
  const phases = moves.schedule === 'due' ? [] : moves.phases.flatMap((phase) => (phase.line === undefined ? [] : [phase.line]));
  return [moves.lines.begin, ...acts, ...phases, moves.lines.drivenOff];
}

/** Whether a boss calls summons up: the Necromancer its minions, and a rotation boss with a `call` its summons. Ver's Thornlings rise from her buds at no call. */
export function bossCalls(moves: BossMoves): boolean {
  return moves.schedule === 'due' || moves.call !== undefined;
}

/** Every kind a boss brings into its fight, its summons: the Necromancer's minions, what a rotation boss's call brings, and what its buds raise. */
export function bossSummons(moves: BossMoves): MonsterKindId[] {
  if (moves.schedule === 'due') return [moves.minions.kind];
  return [...(moves.call === undefined ? [] : [moves.call.kind]), ...(moves.buds === undefined ? [] : [moves.buds.burstKind])];
}

/**
 * What sets an elite apart from its kind: an effect it holds as long as it stands, which every
 * harm meets on its way in. A trait whose effect can end, a shield spent, puts it on again whole
 * `renewSeconds` after the step that finds it gone.
 */
export interface EliteTrait {
  effectId: EffectId;
  renewSeconds?: number;
  /** What stands before the name of its kind in an elite's name (`eliteLabelKey`). */
  adjective: string;
}

/** The traits an elite rolls one of as it spawns, by id. An id travels the wire, so it is kebab-case like an effect id. */
export const ELITE_TRAITS = {
  stony: {
    effectId: 'stony',
    adjective: 'Stony',
  },
  shielded: {
    effectId: 'shielded',
    renewSeconds: 8,
    adjective: 'Shielded',
  },
} as const satisfies Record<string, EliteTrait>;
export type EliteTraitId = keyof typeof ELITE_TRAITS;

export const ELITE_TRAIT_IDS = Object.keys(ELITE_TRAITS) as EliteTraitId[];

export function isEliteTraitId(value: string): value is EliteTraitId {
  return Object.hasOwn(ELITE_TRAITS, value);
}

export function eliteTrait(id: EliteTraitId): EliteTrait {
  return ELITE_TRAITS[id];
}

/**
 * The name of an elite of the kind with the trait: a core catalog key, whole, since a German adjective
 * takes the noun's gender. A kind that is never an elite, a boss, a summons, an egg, or a comb's brood, keeps
 * its own.
 */
function eliteLabelKey(id: MonsterKindId, trait: EliteTraitId): string {
  const { name } = MONSTER_KINDS[id];
  return isBossKindId(id) || isSummonedKindId(id) || isBroodKindId(id) ? name : `${eliteTrait(trait).adjective} ${name}`;
}

/** How many times its kind's health an elite has. */
export const ELITE_HEALTH_SHARE = 2.8;

/**
 * The health a nightmare of the kind spawns with, and heals back up to after giving up: more for an
 * elite. A boss's maximum is set again for its party as each fight begins and as it grows
 * (`bossHealth`), and it heals back up to that maximum after giving up.
 */
export function nightmareHealth(kind: MonsterKind, rank: NightmareRank | undefined): number {
  return rank === 'elite' ? Math.round(kind.health * ELITE_HEALTH_SHARE) : kind.health;
}

/** The kind a nightmare's name names, which is what its `entity` frame carries, or `undefined` for a name no kind has. */
export function monsterKindIdNamed(kindName: string): MonsterKindId | undefined {
  return MONSTER_KIND_IDS.find((id) => MONSTER_KINDS[id].name === kindName);
}

/**
 * The catalog key a nightmare is named by, from its kind's name, the trait it carries, and the named
 * elite it is: one with a name of its own by that, any other elite by its trait's name for its kind,
 * and any other by its kind's name.
 */
export function nightmareLabelKey(kindName: string, trait: EliteTraitId | undefined, named?: string): string {
  if (named !== undefined && isNamedEliteId(named)) return namedElite(named).name;
  const kindId = monsterKindIdNamed(kindName);
  if (kindId === undefined || trait === undefined) return kindName;
  return eliteLabelKey(kindId, trait);
}

/**
 * The catalog key a nightmare is named by as whom a line is aimed at, in its definite form ("the
 * Ghost", "dem Gespenst"): one whole key per label `nightmareLabelKey` gives, since German declines
 * the article and the adjective, a kind with a person's name by its name alone, and a named elite by
 * its own. `undefined` for a kind this build does not know.
 */
export function nightmareTargetKey(kindName: string, trait: EliteTraitId | undefined, named?: string): string | undefined {
  if (named !== undefined && isNamedEliteId(named)) return namedElite(named).target;
  const kindId = monsterKindIdNamed(kindName);
  if (kindId === undefined) return undefined;
  const kind: MonsterKind = MONSTER_KINDS[kindId];
  return kind.properName === true ? kindName : `the ${nightmareLabelKey(kindName, trait)}`;
}

/**
 * The catalog key a kind of nightmare is named by as what a line says something of, in its definite
 * form at the line's start ("The Ghost", "Das Gespenst"), since German declines the article, and a
 * kind with a person's name by its name alone.
 */
export function nightmareSubjectKey(monsterKind: MonsterKindId): string {
  const kind: MonsterKind = MONSTER_KINDS[monsterKind];
  return kind.properName === true ? kind.name : `The ${kind.name}`;
}

/**
 * The catalog key a nightmare is named by as what Point points at, with the preposition ("at the
 * Ghost", "auf das Gespenst"), since German puts it in the accusative there where `nightmareTargetKey`
 * gives the dative. `undefined` for a kind this build does not know.
 */
export function nightmarePointedAtKey(kindName: string, trait: EliteTraitId | undefined, named?: string): string | undefined {
  const key = nightmareTargetKey(kindName, trait, named);
  return key === undefined ? undefined : `at ${key}`;
}
