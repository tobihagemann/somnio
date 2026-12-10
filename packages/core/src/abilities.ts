import type { Energy } from '@somnio/protocol';
import type { Body } from './collision.ts';
import { COMBAT, handAllows } from './combat.ts';
import type { EngageTarget, HandNeed } from './combat.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { scaled, scaledOr } from './effects.ts';
import type { EffectId, Scaled } from './effects.ts';
import { clamp, distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import type { Hands } from './items.ts';
import { TEACHING_IDS, rankOf, teaching } from './lucidity.ts';
import type { HeldRank, TeachingId } from './lucidity.ts';
import type { SetBonuses } from './sets.ts';
import { SPEECH } from './speech.ts';

/**
 * The abilities on the belt's slots 2–6, each taught by a teaching's first rank and deepened by its
 * further ranks, and the rules over them that the server applies and the client follows. Slot 1 is
 * not one of them: its swings and mends keep their own rhythm and never start or wait on a cooldown
 * here. The numbers are tuned in play.
 */

/** The pool an ability spends. */
export type AbilityPool = 'balance' | 'spirit';

/**
 * What an ability lands on, from the dreamer's one target. An `enemy` ability lands on the target
 * while it is a nightmare not yet driven off, in range. An `ally` ability lands on the target while
 * it is a standing dreamer in range, the caster included, and on the caster while the target is no
 * dreamer. A `self` ability lands on the caster, and an `area` one on the bodies round the caster.
 */
export type AbilityAim = 'enemy' | 'ally' | 'self' | 'area';

/** What an ability does where it lands. */
export type AbilityDeed =
  /** A swing at every nightmare a swing meets, for a share of the swing's damage. */
  | { kind: 'strike'; damageShare: Scaled }
  /** Harm sent at the recipient, a nightmare, as a bolt: it lands as the bolt arrives (`boltFlightSeconds`). */
  | { kind: 'harm'; damage: Scaled }
  /** A timed effect, holding for its seconds at the ability's rank. */
  | { kind: 'effect'; effectId: EffectId }
  /** A leap to the recipient, as far as the ability's range, which the caster's client moves them through. */
  | { kind: 'leap'; metersPerSecond: number }
  /** Some of a pool given back at once. */
  | { kind: 'restore'; pool: AbilityPool; amount: Scaled }
  /** Health given back at once to each standing dreamer it lands on, up to their maximum. Only the raise stands a fallen one up. */
  | { kind: 'heal'; amount: Scaled }
  /** The caster's threat on every nightmare's table cut to `threatKept` of itself at once, and a timed effect on the caster after. */
  | { kind: 'calm'; threatKept: number; effectId: EffectId };

export interface Ability {
  pool: AbilityPool;
  cost: number;
  cooldownSeconds: Scaled;
  aim: AbilityAim;
  /** How far beyond contact a body stands at most to be reached: the target for `enemy` and `ally`, every body round the caster for `area`. */
  range: number;
  /** Which bodies round the caster an `area` ability lands on, of those still standing. */
  among?: EngageTarget;
  /** What the caster holds in hand to use it, by the rule slot 1 holds to. */
  hand: HandNeed;
  /**
   * How long the caster channels it before it lands, by its rank; left out for an ability that lands
   * the moment it is used. A channel breaks when the caster moves, goes through a door, or falls, or
   * the recipient falls, leaves, or is out of the caster's view as it would land, and then it lands
   * nothing.
   */
  channelSeconds?: Scaled;
  does: AbilityDeed;
}

/** The abilities, by id, each taught by the teaching that names it as its `ability`. An id travels the wire. */
export const ABILITIES = {
  cleave: {
    pool: 'balance',
    cost: 16,
    cooldownSeconds: 6,
    aim: 'area',
    range: COMBAT.reachSlack,
    among: 'nightmare',
    hand: 'mainHand',
    does: { kind: 'strike', damageShare: { atRank1: 0.6, perRank: 0.2 } },
  },
  challenge: {
    pool: 'balance',
    cost: 10,
    cooldownSeconds: 20,
    aim: 'area',
    range: 5,
    among: 'nightmare',
    hand: 'mainHand',
    does: { kind: 'effect', effectId: 'challenged' },
  },
  brace: { pool: 'balance', cost: 15, cooldownSeconds: 15, aim: 'self', range: 0, hand: 'mainHand', does: { kind: 'effect', effectId: 'braced' } },
  lunge: {
    pool: 'balance',
    cost: 12,
    cooldownSeconds: { atRank1: 10, perRank: -2 },
    aim: 'enemy',
    range: 6,
    hand: 'mainHand',
    does: { kind: 'leap', metersPerSecond: 8 },
  },
  /** A shout heard as far as a said line carries, center to center. */
  rally: {
    pool: 'balance',
    cost: 10,
    cooldownSeconds: 30,
    aim: 'area',
    range: SPEECH.say.reachMeters - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'mainHand',
    does: { kind: 'restore', pool: 'balance', amount: { atRank1: 20, perRank: 5 } },
  },
  'deep-mend': {
    pool: 'spirit',
    cost: 18,
    cooldownSeconds: 6,
    aim: 'ally',
    range: 5,
    hand: 'moonstone',
    channelSeconds: { atRank1: 1.5, perRank: -0.15 },
    does: { kind: 'heal', amount: { atRank1: 35, perRank: 10 } },
  },
  renewal: {
    pool: 'spirit',
    cost: 15,
    cooldownSeconds: 3,
    aim: 'ally',
    range: 5,
    hand: 'moonstone',
    does: { kind: 'effect', effectId: 'renewing' },
  },
  /** A light as far round the Healer as five meters, center to center. */
  radiance: {
    pool: 'spirit',
    cost: 22,
    cooldownSeconds: 12,
    aim: 'area',
    range: 5 - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'moonstone',
    does: { kind: 'heal', amount: { atRank1: 15, perRank: 5 } },
  },
  calm: {
    pool: 'spirit',
    cost: 10,
    cooldownSeconds: 20,
    aim: 'self',
    range: 0,
    hand: 'moonstone',
    does: { kind: 'calm', threatKept: 0.5, effectId: 'calmed' },
  },
  ward: { pool: 'spirit', cost: 15, cooldownSeconds: 12, aim: 'ally', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'warded' } },
  weaken: { pool: 'spirit', cost: 12, cooldownSeconds: 12, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'weakened' } },
  bind: { pool: 'spirit', cost: 14, cooldownSeconds: 15, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'bound' } },
  'dream-bolt': {
    pool: 'spirit',
    cost: 12,
    cooldownSeconds: 3,
    aim: 'enemy',
    range: 8,
    hand: 'focus',
    does: { kind: 'harm', damage: { atRank1: 12, perRank: 3 } },
  },
  /** A mist as far round the Mystic as five meters, center to center. */
  veil: {
    pool: 'spirit',
    cost: 25,
    cooldownSeconds: 45,
    aim: 'area',
    range: 5 - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'focus',
    does: { kind: 'effect', effectId: 'veiled' },
  },
} as const satisfies Record<string, Ability>;
export type AbilityId = keyof typeof ABILITIES;

/**
 * A bolt's flight. It leaves the hand as the cast pushes out, `releaseSeconds` after the use: the
 * 0.35 share of the pack's 0.9167 s `Ranged_Magic_Shoot` clip at which the casting hand reaches
 * furthest (`STRIKE_AT` in the web client's combat effects). It then flies at `metersPerSecond`.
 */
const BOLT_FLIGHT = { releaseSeconds: 0.32, metersPerSecond: 22 } as const;

/**
 * The seconds from a bolt's use until it arrives at a nightmare `meters` off, center to center, as
 * they stand at the use: when the server lands its harm, and when the client draws it arriving.
 */
export function boltFlightSeconds(meters: number): number {
  return BOLT_FLIGHT.releaseSeconds + meters / BOLT_FLIGHT.metersPerSecond;
}

export function isAbilityId(value: string): value is AbilityId {
  return Object.hasOwn(ABILITIES, value);
}

/** The teaching whose first rank teaches the ability. */
export function abilityTeaching(abilityId: AbilityId): TeachingId {
  return TEACHING_IDS.find((id) => teaching(id).ability === abilityId)!;
}

export function ability(abilityId: AbilityId): Ability {
  return ABILITIES[abilityId];
}

/** The rank the dreamer holds of the teaching that teaches the ability; 0 when they hold none. */
export function abilityRank(ranks: readonly HeldRank[], abilityId: AbilityId): number {
  return rankOf(ranks, abilityTeaching(abilityId));
}

/** The ability's cooldown at the rank given, Lunge's shortened by the set's `lungeCooldown`. */
export function abilityCooldownSeconds(abilityId: AbilityId, rank: number, bonuses: SetBonuses): number {
  const seconds = scaled(ability(abilityId).cooldownSeconds, rank);
  return abilityId === 'lunge' ? seconds * bonuses.lungeCooldown : seconds;
}

/** How long the ability channels at the rank given, or `undefined` for one that lands at once. Deep Mend's is shortened by the set's `deepMendChannel`. */
export function abilityChannelSeconds(abilityId: AbilityId, rank: number, bonuses: SetBonuses): number | undefined {
  const seconds = scaledOr(ability(abilityId).channelSeconds, rank, undefined);
  return seconds !== undefined && abilityId === 'deep-mend' ? seconds * bonuses.deepMendChannel : seconds;
}

/** The abilities a dreamer's ranks teach, in the order of the teachings that teach them, which is the belt's order. */
export function abilitiesTaught(ranks: readonly HeldRank[]): AbilityId[] {
  return TEACHING_IDS.flatMap((id) => {
    const ability = teaching(id).ability;
    return ability !== undefined && rankOf(ranks, id) >= 1 ? [ability] : [];
  });
}

/** The short wait every ability use starts before any ability can be used again. */
export const GLOBAL_COOLDOWN_SECONDS = 0.75;

/** A body an ability may land on, as its rules see it: what it is to slot 1, nothing for an NPC, and whether it has fallen. */
export interface AbilityBody extends Body {
  kind: EngageTarget | undefined;
  fallen: boolean;
}

/**
 * Where a leap of at most `meters` from the caster toward the target lands: on the straight line
 * between their centers, as far as the two come into contact, or the caster's own point where the
 * centers meet.
 */
export function leapEnd(caster: Body, target: Body, meters: number): Point {
  const away = distance(caster, target);
  if (away === 0) return { x: caster.x, z: caster.z };
  const length = clamp(away - caster.radius - target.radius, 0, meters);
  return { x: caster.x + ((target.x - caster.x) / away) * length, z: caster.z + ((target.z - caster.z) / away) * length };
}

function withinRange(caster: Point, body: Body, range: number): boolean {
  return distance(caster, body) <= SOMNIO_CONSTANTS.playerRadius + body.radius + range;
}

/** The bodies an `area` ability lands on round the caster: those of its `among` that stand, within its range. */
export function areaRecipients<B extends AbilityBody>(ability: Ability, caster: Point, bodies: Iterable<B>): B[] {
  return [...bodies].filter((body) => body.kind === ability.among && !body.fallen && withinRange(caster, body, ability.range));
}

/**
 * Who an ability lands on, or is centered on, from the caster's one target; `undefined` when there
 * is nobody. An `ally` ability falls back to the caster only when the target is no dreamer: at a
 * fallen dreamer, whom only slot 1 raises, or at one out of range, it lands on nobody.
 */
export function abilityRecipient<B extends AbilityBody>(ability: Ability, caster: B, target: B | undefined): B | undefined {
  switch (ability.aim) {
    case 'enemy':
      return target?.kind === 'nightmare' && withinRange(caster, target, ability.range) ? target : undefined;
    case 'ally':
      if (target?.kind !== 'dreamer') return caster;
      return !target.fallen && withinRange(caster, target, ability.range) ? target : undefined;
    case 'self':
    case 'area':
      return caster;
  }
}

/** What a rule reads of a dreamer to judge an ability use. */
export interface AbilityState<B extends AbilityBody> {
  caster: B;
  ranks: readonly HeldRank[];
  hands: Hands;
  energy: Pick<Energy, 'balanceCurrent' | 'spiritCurrent'>;
  /** The caller's clock, in the unit of the ready times. */
  now: number;
  /** When the global cooldown ends. */
  globalReadyAt: number;
  /** When each ability's own cooldown ends; an ability left out is ready. */
  readyAt: Partial<Record<AbilityId, number>>;
  /** Whether a channel of theirs is under way, during which no other ability is used. */
  channeling: boolean;
  /** Whether they drag a body, during which no leap is used, since it would yank the body along the rope. */
  dragging: boolean;
  /**
   * Where a leap of theirs would set out: where they stand, or a seated caster's seat exit, since a
   * use stands them onto it first and their position lies inside the seat's collider.
   */
  leapsFrom: Point;
  /** Whether a body passes along the straight line from one point to the other at the full radius (`straightLegClear`), as a leap's steps move it. */
  clearLine: (from: Point, to: Point) => boolean;
}

/** Where each pool an ability spends or gives back lies in the pools, and its maximum. */
export const POOL_FIELDS = {
  balance: { current: 'balanceCurrent', max: 'balanceMax' },
  spirit: { current: 'spiritCurrent', max: 'spiritMax' },
} as const satisfies Record<AbilityPool, { current: keyof Energy; max: keyof Energy }>;

/** The first of `abilityAllowed`'s needs a dreamer misses. */
export type AbilityRefusal = 'fallen' | 'channeling' | 'dragging' | 'untaught' | 'hand' | 'cost' | 'cooldown' | 'recipient' | 'wall';

/**
 * Why the dreamer cannot use the ability now, or who it lands on: they stand, channel nothing, drag
 * no body for a leap, hold its teaching, hold what its kit needs in hand, have its cost in its pool,
 * are past both its own cooldown and the global one, and it has a recipient. A leap also needs a
 * clear line from where it sets out to where it lands. The recipient and the range are judged from
 * the caster, the landing from `leapsFrom`.
 */
function judgedUse<B extends AbilityBody>(state: AbilityState<B>, abilityId: AbilityId, target: B | undefined): AbilityRefusal | { recipient: B } {
  const used = ability(abilityId);
  if (state.caster.fallen) return 'fallen';
  if (state.channeling) return 'channeling';
  if (state.dragging && used.does.kind === 'leap') return 'dragging';
  if (abilityRank(state.ranks, abilityId) < 1) return 'untaught';
  if (!handAllows(used.hand, state.hands)) return 'hand';
  if (state.energy[POOL_FIELDS[used.pool].current] < used.cost) return 'cost';
  if (state.now < state.globalReadyAt || state.now < (state.readyAt[abilityId] ?? state.now)) return 'cooldown';
  const recipient = abilityRecipient(used, state.caster, target);
  if (recipient === undefined) return 'recipient';
  if (used.does.kind === 'leap' && !state.clearLine(state.leapsFrom, leapLanding(state, recipient, used.range))) return 'wall';
  return { recipient };
}

/** Where the caster's leap of at most `meters` toward the recipient lands, set out from `leapsFrom`. */
function leapLanding<B extends AbilityBody>(state: AbilityState<B>, recipient: Body, meters: number): Point {
  return leapEnd({ ...state.caster, ...state.leapsFrom }, recipient, meters);
}

/** Why the dreamer cannot use the ability now (`judgedUse`), or `undefined` when they can. */
export function abilityRefusal<B extends AbilityBody>(state: AbilityState<B>, abilityId: AbilityId, target: B | undefined): AbilityRefusal | undefined {
  const judged = judgedUse(state, abilityId, target);
  return typeof judged === 'string' ? judged : undefined;
}

/** Who the ability lands on if the dreamer uses it now, or `undefined` when `abilityRefusal` names a need they miss. */
export function abilityAllowed<B extends AbilityBody>(state: AbilityState<B>, abilityId: AbilityId, target: B | undefined): B | undefined {
  const judged = judgedUse(state, abilityId, target);
  return typeof judged === 'string' ? undefined : judged.recipient;
}
