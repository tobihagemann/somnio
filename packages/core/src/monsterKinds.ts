import type { NightmareRank, TelegraphKind } from '@somnio/protocol';
import type { EffectId } from './effects.ts';
import { rectCenter } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import { headingRadians } from './heading.ts';
import type { Heading } from './heading.ts';
import type { Tier } from './items.ts';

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
 * Every nightmare kind, by id: those a monster spawn can name, and those only a boss brings into its
 * fight (`SUMMONED_KINDS`). The Ghost and spring's nightmares are of the first tier. Spring's grow harder ring by ring out from the square, each ring's kinds having more health
 * and striking harder than any of the rings within it, so within a ring a quick, frail kind and a
 * slow, heavy one differ by pace, aim, and the balance they take. The Hive Queen and Ver, spring's
 * bosses, hold where they rest, and the Nurse Bee and the Thornling come only at their call (see
 * `SUMMONED_KINDS`); a Nurse Bee never strikes. The beasts of the second tier are a
 * quick, frail Wolf that runs in packs, a tough Boar that knocks the balance out of a dreamer, and a
 * rare, slow, heavy Bogey. The skeletons of the third tier hit harder than a
 * Ghost, to meet the third tier's gear: a Skeleton is quick and frail, a Skeleton Warrior slow and
 * hard to drive off, and the Necromancer, a boss, outlasts any of them by far and comes back only
 * long after it is driven off.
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
    health: 6500,
    strikeSeconds: 2.2,
    hitChance: 0.7,
    damage: 12,
    balanceDamage: 6,
    bounty: 300,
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
 * How a nightmare at rest moves while some dreamer sees its sector: every `everySeconds`, a random
 * span between `min` and `max`, it walks at its kind's stroll speed to a random point of its spawn
 * area. A boss and its summons never wander.
 */
export const NIGHTMARE_WANDER = { everySeconds: { min: 6, max: 15 } } as const;

/**
 * Where a telegraphed move strikes, laid at its origin and heading as it is cast: a `circle` of
 * `radius` round the origin; a `ring` from `innerRadius` out to `radius`, whose middle is safe; or a
 * `line` from the origin `length` along the heading, `halfWidth` to either side of it.
 */
export type TelegraphArea =
  { shape: 'circle'; radius: number } | { shape: 'ring'; innerRadius: number; radius: number } | { shape: 'line'; length: number; halfWidth: number };

/**
 * A move a nightmare telegraphs on the ground before it strikes there. Once `seconds` have run it
 * strikes every dreamer inside its area, center within it, whom nightmares do not leave alone.
 */
export interface Telegraph {
  area: TelegraphArea;
  seconds: number;
  damage: number;
  balanceDamage: number;
}

/**
 * Each telegraphed move by its kind, which both sides read: the client draws its area and fills it
 * over `seconds`, or over a longer warning the `telegraph` frame names. A `bud` harms no one: it is
 * the circle a bud fills, which a dreamer stands in to tend it.
 */
export const TELEGRAPHS = {
  wail: { area: { shape: 'circle', radius: 4 }, seconds: 2.5, damage: 45, balanceDamage: 15 },
  sting: { area: { shape: 'line', length: 7, halfWidth: 0.9 }, seconds: 2, damage: 28, balanceDamage: 12 },
  'wing-gust': { area: { shape: 'circle', radius: 3 }, seconds: 4, damage: 22, balanceDamage: 15 },
  choke: { area: { shape: 'circle', radius: 3.5 }, seconds: 4, damage: 40, balanceDamage: 15 },
  bloom: { area: { shape: 'ring', innerRadius: 2.5, radius: 8 }, seconds: 3.5, damage: 45, balanceDamage: 15 },
  bud: { area: { shape: 'circle', radius: 1.5 }, seconds: 11, damage: 0, balanceDamage: 0 },
} as const satisfies Record<TelegraphKind, Telegraph>;

/** Where a telegraphed move was cast: its origin and the heading it was cast along, which only a line reads. */
export interface TelegraphCast {
  x: number;
  z: number;
  heading: Heading;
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
      const radians = headingRadians(cast.heading);
      const along = dx * Math.sin(radians) + dz * Math.cos(radians);
      const across = dx * Math.cos(radians) - dz * Math.sin(radians);
      return along >= 0 && along <= area.length && Math.abs(across) <= area.halfWidth;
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
 * A boss that casts each of its `moves` when it is due, one at a time, holding still until it
 * strikes. Every `callEverySeconds`, from the start of a fight, it calls up to `perCall` minions of
 * the kind `minions.kind` round it, within `withinMeters`, while fewer than `maxAlive` stand.
 */
export interface DueBossMoves {
  schedule: 'due';
  giveUpSeconds: number;
  moves: readonly BossMove[];
  minions: { kind: MonsterKindId; maxAlive: number; perCall: number; callEverySeconds: number; withinMeters: number };
  lines: BossLines;
}

/**
 * A beat of a rotation, at `at` seconds into each cycle, or `afterFlight` seconds after the last bud
 * of the cycle's flight fills: the boss calls up its summons (`call`), flings its buds (`fling`), or
 * casts a telegraphed move (`cast`). It says `line` as it does.
 */
export type BossBeat = { at: number | { afterFlight: number }; line: string } & (
  { act: 'call' } | { act: 'fling' } | { act: 'cast'; telegraph: TelegraphKind }
);

/**
 * A rotation boss's summons, who fly from fixed points to feed it. A call brings `perCall` of the
 * kind, by the dreamers in its chamber as the fight began, at `releaseSeconds` into the call, from
 * `points`, offsets from its chamber's center wherever it stands (`callPoints`). The sector reader
 * refuses a spawn with a point off its sector. A point may lie in a wall. In a call for one dreamer each further
 * summon leaves the free point nearest the one before, and a fight's first call starts from the
 * point farthest from the boss. A summon flies straight at it through every body, never turned by
 * threat, and one that comes within `feedWithinMeters` of it feeds it: it gives the boss
 * `healShare` of its health and the next of the `gorged` stacks, and leaves. A summon driven off
 * puts `royal-jelly` on the dreamer who drove it off and on each standing dreamer within
 * `jellyMeters` of them, and takes the top `gorged` stack off. A call whose every summon was driven
 * off costs the boss `hungerShare` of its health at once, credited to those who drove them off, and
 * puts `hungry` on it.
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

/**
 * A rotation boss's buds. A fling lays `perFling` buds, by the dreamers in its chamber as the fight
 * began, each a `bud` telegraph between `nearestMeters` and `farthestMeters` from the boss toward a
 * dreamer in the chamber, a tender first and a Fighter last. A further bud toward a dreamer one
 * already lies toward lands `besideDegrees` beside it, either side in turn. A bud fills over its
 * telegraph's seconds, each further bud `staggerSeconds` later than the one before. The boss holds
 * its strikes until the fling's `releaseSeconds`. A bud with a dreamer inside as it fills opens: it
 * soothes the boss by `sootheShare` of its health, credited to those inside, and gives each of them
 * `health` and `balance`. A flight whose every bud opened puts `spent` on the boss for
 * `fullBloomSeconds`. A bud no one tends bursts: it gives the boss `burstShare` of its health back and
 * raises a summon of `burstKind` at its point while fewer than `maxStanding` of the boss's stand.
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
 * A boss that holds where it rests and never chases, running its `beats` every `cycleSeconds`, the
 * first cycle `firstCycleSeconds` into a fight, each move cast on its beat whether or not anyone
 * stands in it, though a beat waits while a move that harms is under way, or while a call or a fling
 * winds up. Its health as a fight
 * begins is `healthByDreamers`, by the dreamers in its chamber then, from one, the last for any more.
 * Each of its `phases` it enters once a fight, the first time its health falls to `belowShare` of
 * its maximum, saying the phase's `line`, and each phase entered brings one more summon to a call
 * and one more bud to a fling. A move's first cast in a fight warns and harms as `FIRST_CAST` says,
 * and a move that had a dreamer in its area as it was cast and catches no one as it strikes leaves
 * the boss `spent`.
 */
export interface RotationBossMoves {
  schedule: 'rotation';
  giveUpSeconds: number;
  cycleSeconds: number;
  firstCycleSeconds: number;
  beats: readonly BossBeat[];
  healthByDreamers: readonly number[];
  phases: readonly { belowShare: number; line?: string }[];
  call?: BossCall;
  buds?: BossBuds;
  lines: BossLines;
}

/**
 * What a boss does besides striking, once it has a dreamer to chase: its moves on a `due` schedule,
 * as the Necromancer's, or on a `rotation`, as spring's bosses'. Its fight ends once it has had no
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
    healthByDreamers: [3800, 3850, 3900, 4750, 5850],
    phases: [{ belowShare: 0.5, line: 'You cut my comb. Now every cell wakes.' }],
    call: {
      kind: 'nurse-bee',
      perCall: [1, 2, 2, 3, 3],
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
    cycleSeconds: 30,
    firstCycleSeconds: 3,
    beats: [
      { at: 0, act: 'fling', line: 'Take them. Every bud wants to wake.' },
      { at: 3, act: 'cast', telegraph: 'choke', line: 'Breathe it in. Breathe until you sleep.' },
      { at: { afterFlight: 3 }, act: 'cast', telegraph: 'bloom', line: 'Come close. The bloom is gentlest at its heart.' },
    ],
    healthByDreamers: [6500, 7500, 8200, 11000, 13000],
    phases: [{ belowShare: 0.66 }, { belowShare: 0.33 }],
    buds: {
      perFling: [1, 2, 2, 3, 3],
      releaseSeconds: 1.75,
      nearestMeters: 5.5,
      farthestMeters: 7,
      besideDegrees: 40,
      staggerSeconds: 3.5,
      sootheShare: 0.07,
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
  necromancer: {
    schedule: 'due',
    giveUpSeconds: 5,
    moves: [{ telegraph: 'wail', firstSeconds: 4, everySeconds: 10, line: 'Hear my dead wail! Let the dream forget your names!' }],
    minions: { kind: 'skeleton-minion', maxAlive: 2, perCall: 1, callEverySeconds: 20, withinMeters: 3 },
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

/** The entry of a table by dreamers, from one, for the count given: the first for none, and the last for more than it lists. */
export function byDreamers<T>(table: readonly T[], dreamers: number): T {
  return table[Math.min(Math.max(dreamers, 1), table.length) - 1]!;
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
  /**
   * An elite's name for each kind it may be: a core catalog key, whole rather than a prefix, since
   * a German adjective takes the noun's gender.
   */
  names: Record<Exclude<MonsterKindId, BossKindId | SummonedKindId>, string>;
}

/** The traits an elite rolls one of as it spawns, by id. An id travels the wire, so it is kebab-case like an effect id. */
export const ELITE_TRAITS = {
  stony: {
    effectId: 'stony',
    names: {
      ghost: 'Stony Ghost',
      'petal-wisp': 'Stony Petal Wisp',
      'meadow-hare': 'Stony Meadow Hare',
      'field-bee': 'Stony Field Bee',
      'bloom-mantis': 'Stony Bloom Mantis',
      'nettle-sprite': 'Stony Nettle Sprite',
      'blossom-stag': 'Stony Blossom Stag',
      werewolf: 'Stony Werewolf',
      'hive-guard': 'Stony Hive Guard',
      'wax-golem': 'Stony Wax Golem',
      'comb-drone': 'Stony Comb Drone',
      'orchard-crow': 'Stony Orchard Crow',
      'melt-newt': 'Stony Melt Newt',
      'mud-toad': 'Stony Mud Toad',
      'bud-shaman': 'Stony Bud Shaman',
      'lantern-moth': 'Stony Lantern Moth',
      'troll-raider': 'Stony Troll Raider',
      'thorn-warden': 'Stony Thorn Warden',
      'moss-troll': 'Stony Moss Troll',
      'plume-warden': 'Stony Plume Warden',
      'bloom-thrall': 'Stony Bloom Thrall',
      'strangler-vine': 'Stony Strangler Vine',
      wolf: 'Stony Wolf',
      boar: 'Stony Boar',
      bogey: 'Stony Bogey',
      'skeleton-minion': 'Stony Skeleton',
      'skeleton-warrior': 'Stony Skeleton Warrior',
    },
  },
  shielded: {
    effectId: 'shielded',
    renewSeconds: 8,
    names: {
      ghost: 'Shielded Ghost',
      'petal-wisp': 'Shielded Petal Wisp',
      'meadow-hare': 'Shielded Meadow Hare',
      'field-bee': 'Shielded Field Bee',
      'bloom-mantis': 'Shielded Bloom Mantis',
      'nettle-sprite': 'Shielded Nettle Sprite',
      'blossom-stag': 'Shielded Blossom Stag',
      werewolf: 'Shielded Werewolf',
      'hive-guard': 'Shielded Hive Guard',
      'wax-golem': 'Shielded Wax Golem',
      'comb-drone': 'Shielded Comb Drone',
      'orchard-crow': 'Shielded Orchard Crow',
      'melt-newt': 'Shielded Melt Newt',
      'mud-toad': 'Shielded Mud Toad',
      'bud-shaman': 'Shielded Bud Shaman',
      'lantern-moth': 'Shielded Lantern Moth',
      'troll-raider': 'Shielded Troll Raider',
      'thorn-warden': 'Shielded Thorn Warden',
      'moss-troll': 'Shielded Moss Troll',
      'plume-warden': 'Shielded Plume Warden',
      'bloom-thrall': 'Shielded Bloom Thrall',
      'strangler-vine': 'Shielded Strangler Vine',
      wolf: 'Shielded Wolf',
      boar: 'Shielded Boar',
      bogey: 'Shielded Bogey',
      'skeleton-minion': 'Shielded Skeleton',
      'skeleton-warrior': 'Shielded Skeleton Warrior',
    },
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

/** How many times its kind's health an elite has. */
export const ELITE_HEALTH_SHARE = 2.8;

/**
 * The health a nightmare of the kind spawns with, and heals back up to after giving up: more for an
 * elite. A rotation boss's maximum is set again for the dreamers in its chamber as each fight begins
 * (`healthByDreamers`), and it heals back up to that maximum after giving up.
 */
export function nightmareHealth(kind: MonsterKind, rank: NightmareRank | undefined): number {
  return rank === 'elite' ? Math.round(kind.health * ELITE_HEALTH_SHARE) : kind.health;
}

/** The kind a nightmare's name names, which is what its `entity` frame carries, or `undefined` for a name no kind has. */
export function monsterKindIdNamed(kindName: string): MonsterKindId | undefined {
  return MONSTER_KIND_IDS.find((id) => MONSTER_KINDS[id].name === kindName);
}

/**
 * The catalog key a nightmare is named by, from its kind's name and the trait it carries: an elite
 * by its trait's name for its kind, and any other by its kind's name.
 */
export function nightmareLabelKey(kindName: string, trait: EliteTraitId | undefined): string {
  const kindId = monsterKindIdNamed(kindName);
  if (kindId === undefined || trait === undefined) return kindName;
  const names: Partial<Record<MonsterKindId, string>> = eliteTrait(trait).names;
  return names[kindId] ?? kindName;
}

/**
 * The catalog key a nightmare is named by as whom a line is aimed at, in its definite form ("the
 * Ghost", "dem Gespenst"): one whole key per label `nightmareLabelKey` gives, since German declines
 * the article and the adjective, and a kind with a person's name by its name alone. `undefined` for
 * a kind this build does not know.
 */
export function nightmareTargetKey(kindName: string, trait: EliteTraitId | undefined): string | undefined {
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
export function nightmarePointedAtKey(kindName: string, trait: EliteTraitId | undefined): string | undefined {
  const key = nightmareTargetKey(kindName, trait);
  return key === undefined ? undefined : `at ${key}`;
}
