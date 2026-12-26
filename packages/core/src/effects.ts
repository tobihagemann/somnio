/**
 * A number that deepens with the rank of the talent behind it: `atRank1` at the first rank, and
 * `perRank` more for each rank after. A plain number holds at every rank.
 */
export type Scaled = number | { atRank1: number; perRank: number };

/** A scaled number at the rank given, from 1. */
export function scaled(value: Scaled, rank: number): number {
  return typeof value === 'number' ? value : value.atRank1 + value.perRank * (rank - 1);
}

/** A scaled number at the rank given, or `fallback` for one left out. */
export function scaledOr<F>(value: Scaled | undefined, rank: number, fallback: F): number | F {
  return value === undefined ? fallback : scaled(value, rank);
}

/**
 * An effect on a dreamer or a nightmare, timed or held until it is taken off, and what it changes
 * while it holds. A share left out is 1, so it changes nothing.
 */
export interface Effect {
  /** How long it holds, by the rank of the ability that applied it; left out for one held until taken off, as an elite's trait, which holds as long as its holder. */
  seconds?: Scaled;
  /** The share of the harm that reaches its holder. */
  damageTaken?: number;
  /** The share of its holder's harm that lands. */
  damageDealt?: number;
  /**
   * The limit on how its holder moves. `gaitAllowed` holds a dreamer holding any limit to a jog, but
   * Brace on a dreamer of Sure Step. A `rooted` nightmare holds where it stands, and a `slowed` one
   * chases no faster than it strolls.
   */
  movement?: 'noRun' | 'rooted' | 'slowed';
  /** The share of the threat its holder's deeds raise. */
  threatGenerated?: number;
  /** Its holder, a nightmare, turns on the dreamer who applied it, whoever else it holds threat against. */
  turnsOnSource?: true;
  /** The health a second it gives its holder, by the rank of the ability that applied it, which makes it a heal over time, so a fall ends it. */
  healthPerSecond?: Scaled;
  /**
   * The harm it takes in its holder's place, by the rank of the ability that applied it, or at rank 1
   * for an elite's trait: a shield, worn down by each hit it takes and gone once it has taken all it
   * holds.
   */
  absorb?: Scaled;
  /** Nightmares leave its holder alone: off their tables, and out of whom they chase and strike, while it holds. */
  unseen?: true;
  /** Its holder's swings cost no Balance while it holds. */
  freeSwings?: true;
  /** The share of the pause between its holder's swings that runs while it holds. */
  swingPause?: number;
  /** The harm a second it does its holder, a nightmare, from its caster: a harm over time. Each caster's runs on its own. */
  harmPerSecond?: number;
  /** No Balance comes back to its holder while it holds, by recovery or by a swing that lands. */
  noBalanceBack?: true;
  /** What it adds to the chance that a nightmare's strike lands on its holder, a dreamer. */
  hitChanceTaken?: number;
  /** What it adds to the chance that a nightmare's strike at its holder, a dreamer, is a critical strike. */
  critChanceTaken?: number;
}

/**
 * The effects, by id: the abilities' timed ones, the elites' traits, which hold as long as their holder, and
 * the states a boss's fight lays, which come from the world rather than a dreamer's ability (see `BOSS_MOVES`):
 * `spent`, `hungry`, the `gorged` and `blood` stacks, and `overgrown` on a boss, and `royal-jelly` on a
 * dreamer. `stumbling` comes from a dreamer's own swing made short of Balance. An id travels the wire, so it is
 * kebab-case like a record id. An effect applied again to a holder that has it starts its seconds over rather
 * than stacking, but for a harm over time from another caster, which runs beside it (`harmPerSecond`).
 */
export const EFFECTS = {
  braced: { seconds: { atRank1: 4, perRank: 1 }, damageTaken: 0.5, movement: 'noRun' },
  challenged: { seconds: 6, turnsOnSource: true },
  rallied: { seconds: 4, freeSwings: true },
  renewing: { seconds: 10, healthPerSecond: { atRank1: 2.5, perRank: 0.75 } },
  calmed: { seconds: 8, threatGenerated: 0.5 },
  warded: { seconds: 12, absorb: { atRank1: 12, perRank: 5 } },
  weakened: { seconds: { atRank1: 8, perRank: 2 }, damageDealt: 0.6 },
  bound: { seconds: { atRank1: 3, perRank: 1 }, movement: 'rooted' },
  veiled: { seconds: 5, unseen: true },
  'shield-walled': { seconds: 6, damageTaken: 0.7 },
  flurrying: { seconds: 6, swingPause: 0.9 },
  'borrowed-time': { seconds: 4, noBalanceBack: true },
  stumbling: { seconds: 1, hitChanceTaken: 0.15, critChanceTaken: 0.25 },
  overflow: { seconds: 8, absorb: { atRank1: 10, perRank: 10 } },
  'creeping-dark': { seconds: 12, harmPerSecond: 26 },
  'cold-grasp': { seconds: 2, movement: 'slowed' },
  stony: { damageTaken: 0.6 },
  shielded: { absorb: 15 },
  spent: { seconds: 5, damageTaken: 1.5 },
  hungry: { seconds: 2.2 },
  'gorged-1': { damageDealt: 1.15 },
  'gorged-2': { damageDealt: 1.3 },
  'gorged-3': { damageDealt: 1.45 },
  'gorged-4': { damageDealt: 1.6 },
  overgrown: { damageDealt: 1.3 },
  'blood-1': { damageDealt: 1.15 },
  'blood-2': { damageDealt: 1.3 },
  'blood-3': { damageDealt: 1.45 },
  'blood-4': { damageDealt: 1.6 },
  'royal-jelly': { seconds: 8, damageDealt: 1.25, healthPerSecond: 2 },
} as const satisfies Record<string, Effect>;
export type EffectId = keyof typeof EFFECTS;

export function isEffectId(value: string): value is EffectId {
  return Object.hasOwn(EFFECTS, value);
}

export function effect(effectId: EffectId): Effect {
  return EFFECTS[effectId];
}

/** How long the effect holds when an ability of the rank given applies it; without end for a trait's. */
export function effectSeconds(effectId: EffectId, rank: number): number {
  return scaledOr(effect(effectId).seconds, rank, Number.POSITIVE_INFINITY);
}

/** The harm the effect takes in its holder's place when an ability of the rank given applies it, or an elite's trait at rank 1; 0 for an effect that is no shield. */
export function effectAbsorb(effectId: EffectId, rank: number): number {
  return scaledOr(effect(effectId).absorb, rank, 0);
}

/** The harm a second the effect does its holder; 0 for an effect that harms nothing. */
export function effectHarmPerSecond(effectId: EffectId): number {
  return effect(effectId).harmPerSecond ?? 0;
}

/** The health a second the effect gives its holder when an ability of the rank given applies it; 0 for an effect that heals nothing. */
export function effectHealthPerSecond(effectId: EffectId, rank: number): number {
  return scaledOr(effect(effectId).healthPerSecond, rank, 0);
}
