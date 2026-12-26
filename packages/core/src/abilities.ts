import type { Energy } from '@somnio/protocol';
import type { Body } from './collision.ts';
import { COMBAT, farLightMeters, handAllows, wholeAmount } from './combat.ts';
import type { EngageTarget, HandNeed } from './combat.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { effect, scaled, scaledOr } from './effects.ts';
import type { EffectId, Scaled } from './effects.ts';
import { clamp, distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import type { Hands } from './items.ts';
import type { SetBonuses } from './sets.ts';
import type { Build } from './specs.ts';
import { SPEECH } from './speech.ts';
import { PATHS } from './paths.ts';
import { forbidsStriking } from './quests.ts';
import type { ActiveQuest } from './quests.ts';
import { TALENT_IDS, takenRank, talent } from './talents.ts';
import type { HeldTalent, TalentId } from './talents.ts';

/**
 * The abilities a dreamer puts on the bar's places, slots 2–6, each taught by a talent's first rank
 * and deepened by its further ranks, or given by a path, and the rules over them that the server
 * applies and the client follows. Slot 1 is not one of them: its swings and mends keep their own
 * rhythm and never start or wait on a cooldown here. The numbers are tuned in play.
 */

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
  /** Balance given back at once to each standing dreamer it lands on, up to their maximum, and a timed effect on each. */
  | { kind: 'steady'; balance: Scaled; effectId: EffectId }
  /** Health given back at once to each standing dreamer it lands on, up to their maximum. Only the raise stands a fallen one up. */
  | { kind: 'heal'; amount: Scaled }
  /** The caster's threat on every nightmare's table cut to `threatKept` of itself at once, and a timed effect on the caster after. */
  | { kind: 'calm'; threatKept: number; effectId: EffectId }
  /** Health given to the recipient and to the `others` most hurt standing dreamers within `meters` of them, center to center. */
  | { kind: 'sharedHeal'; amount: number; others: number; meters: number }
  /** One blow at the recipient for `damageShare` of the caster's swing, whose harm mends the most hurt standing dreamer within `meters` of the caster, center to center. */
  | { kind: 'mendingBlow'; damageShare: number; meters: number }
  /** The caster's Shade called to their side, while none of theirs stands. */
  | { kind: 'callShade' }
  /** The caster's Shade, wherever it stands, let go of every nightmare and sent back to their side. */
  | { kind: 'recallShade' };

export interface Ability {
  /** The catalog key of the name of an ability a path gives; one a talent teaches is named by its talent. */
  labelKey?: string;
  /** The Spirit it costs. */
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

/**
 * The abilities, by id, in the book's order: each role's kit, taught by the talent that names it as
 * its `ability`, then the paths' (`SPEC_GRANTS`). An id travels the wire and is stored on a bar.
 */
export const ABILITIES = {
  cleave: {
    cost: 16,
    cooldownSeconds: 3,
    aim: 'area',
    range: COMBAT.reachSlack,
    among: 'nightmare',
    hand: 'mainHand',
    does: { kind: 'strike', damageShare: { atRank1: 2.4, perRank: 0.3 } },
  },
  challenge: {
    cost: 10,
    cooldownSeconds: 20,
    aim: 'area',
    range: 5,
    among: 'nightmare',
    hand: 'mainHand',
    does: { kind: 'effect', effectId: 'challenged' },
  },
  brace: { cost: 15, cooldownSeconds: 15, aim: 'self', range: 0, hand: 'mainHand', does: { kind: 'effect', effectId: 'braced' } },
  lunge: {
    cost: 12,
    cooldownSeconds: { atRank1: 10, perRank: -2 },
    aim: 'enemy',
    range: 6,
    hand: 'mainHand',
    does: { kind: 'leap', metersPerSecond: 8 },
  },
  /** A shout heard as far as a said line carries, center to center. */
  rally: {
    cost: 10,
    cooldownSeconds: 30,
    aim: 'area',
    range: SPEECH.say.reachMeters - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'mainHand',
    does: { kind: 'steady', balance: { atRank1: 20, perRank: 10 }, effectId: 'rallied' },
  },
  'deep-mend': {
    cost: 18,
    cooldownSeconds: 6,
    aim: 'ally',
    range: 5,
    hand: 'moonstone',
    channelSeconds: { atRank1: 1.5, perRank: -0.15 },
    does: { kind: 'heal', amount: { atRank1: 35, perRank: 10 } },
  },
  renewal: {
    cost: 15,
    cooldownSeconds: 3,
    aim: 'ally',
    range: 5,
    hand: 'moonstone',
    does: { kind: 'effect', effectId: 'renewing' },
  },
  /** A light as far round the Healer as five meters, center to center. */
  radiance: {
    cost: 22,
    cooldownSeconds: 12,
    aim: 'area',
    range: 5 - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'moonstone',
    does: { kind: 'heal', amount: { atRank1: 55, perRank: 10 } },
  },
  calm: {
    cost: 10,
    cooldownSeconds: 20,
    aim: 'self',
    range: 0,
    hand: 'moonstone',
    does: { kind: 'calm', threatKept: 0.5, effectId: 'calmed' },
  },
  ward: { cost: 15, cooldownSeconds: 12, aim: 'ally', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'warded' } },
  weaken: { cost: 12, cooldownSeconds: 12, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'weakened' } },
  bind: { cost: 14, cooldownSeconds: 15, aim: 'enemy', range: 6, hand: 'focus', does: { kind: 'effect', effectId: 'bound' } },
  'dream-bolt': {
    cost: 12,
    cooldownSeconds: 3,
    aim: 'enemy',
    range: 8,
    hand: 'focus',
    does: { kind: 'harm', damage: { atRank1: 12, perRank: 4 } },
  },
  /** A mist as far round the Mystic as five meters, center to center. */
  veil: {
    cost: 25,
    cooldownSeconds: 45,
    aim: 'area',
    range: 5 - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'focus',
    does: { kind: 'effect', effectId: 'veiled' },
  },
  /** A wall of shields as far round the Shieldbearer as four meters, center to center. */
  'shield-wall': {
    labelKey: 'Shield Wall',
    cost: 20,
    cooldownSeconds: 45,
    aim: 'area',
    range: 4 - 2 * SOMNIO_CONSTANTS.playerRadius,
    among: 'dreamer',
    hand: 'shield',
    does: { kind: 'effect', effectId: 'shield-walled' },
  },
  flurry: { labelKey: 'Flurry', cost: 10, cooldownSeconds: 30, aim: 'self', range: 0, hand: 'twoWeapons', does: { kind: 'effect', effectId: 'flurrying' } },
  'shared-light': {
    labelKey: 'Shared Light',
    cost: 24,
    cooldownSeconds: 10,
    aim: 'ally',
    range: 5,
    hand: 'moonstone',
    does: { kind: 'sharedHeal', amount: 50, others: 2, meters: 6 },
  },
  moonstrike: {
    labelKey: 'Moonstrike',
    cost: 12,
    cooldownSeconds: 6,
    aim: 'enemy',
    range: COMBAT.reachSlack,
    hand: 'moonblade',
    does: { kind: 'mendingBlow', damageShare: 2.3, meters: 12 },
  },
  'creeping-dark': {
    labelKey: 'Creeping Dark',
    cost: 14,
    cooldownSeconds: 6,
    aim: 'enemy',
    range: 8,
    hand: 'focus',
    does: { kind: 'effect', effectId: 'creeping-dark' },
  },
  /** Ready again only once the Shade falls, `PATHS.shade.callAgainSeconds` after (see `SpaceActor`), so it has no cooldown of its own. */
  'call-shade': { labelKey: 'Call Shade', cost: 25, cooldownSeconds: 0, aim: 'self', range: 0, hand: 'focus', does: { kind: 'callShade' } },
  'recall-shade': { labelKey: 'Recall Shade', cost: 5, cooldownSeconds: 8, aim: 'self', range: 0, hand: 'focus', does: { kind: 'recallShade' } },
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

/** The talent that teaches each ability one teaches, looked up rather than searched for, since every space step reads a dreamer's build through it. */
const ABILITY_TALENTS: ReadonlyMap<AbilityId, TalentId> = new Map(
  TALENT_IDS.flatMap((id) => {
    const taught = talent(id).ability;
    return taught === undefined ? [] : [[taught, id] as const];
  }),
);

/** The talent whose first rank teaches the ability, or `undefined` for one a path gives. */
export function abilityTalent(abilityId: AbilityId): TalentId | undefined {
  return ABILITY_TALENTS.get(abilityId);
}

export function ability(abilityId: AbilityId): Ability {
  return ABILITIES[abilityId];
}

/**
 * Whether a quest that forbids striking (`forbidsStriking`) keeps a dreamer from the ability: every
 * one that lands on a nightmare, whatever it does there, Flurry, which only quickens swings, and Call
 * Shade, whose Shade fights for them. What mends, wards, steadies, or hides a dreamer stays, and so
 * does Recall Shade, which ends its Shade's fight.
 */
export function strikes({ aim, among, does }: Ability): boolean {
  if (aim === 'enemy' || among === 'nightmare' || does.kind === 'callShade') return true;
  return does.kind === 'effect' && effect(does.effectId).swingPause !== undefined;
}

/** The catalog key of the ability's name: its own for one a path gives, else its talent's. */
export function abilityLabelKey(abilityId: AbilityId): string {
  return ability(abilityId).labelKey ?? talent(abilityTalent(abilityId)!).labelKey;
}

/** The abilities Mend's reach widens with, by Far Light. */
const MENDING_ABILITIES: readonly AbilityId[] = ['deep-mend', 'renewal', 'radiance', 'shared-light'];

/**
 * The ability as the build's talents make it reach: Broad Wall widens Shield Wall, Carrying Voice
 * Challenge, and Far Light every mending ability. Every rule that judges a reach reads it.
 */
export function abilityAt(abilityId: AbilityId, talents: readonly HeldTalent[]): Ability {
  const used = ability(abilityId);
  const further = furtherReach(abilityId, talents);
  return further === 0 ? used : { ...used, range: used.range + further };
}

/** The meters the talents widen the ability's reach by: Broad Wall's Shield Wall, Carrying Voice's Challenge, and Far Light's mending abilities. */
function furtherReach(abilityId: AbilityId, talents: readonly HeldTalent[]): number {
  if (abilityId === 'shield-wall') return PATHS.broadWallMetersPerRank * takenRank(talents, 'broad-wall');
  if (abilityId === 'challenge') return PATHS.carryingVoiceMetersPerRank * takenRank(talents, 'carrying-voice');
  return MENDING_ABILITIES.includes(abilityId) ? farLightMeters(talents) : 0;
}

/**
 * The rank the dreamer's build holds of the ability: the first for one the path in use gives (`SPEC_GRANTS`),
 * else the rank of the talent that teaches it; 0 when the build knows it not.
 */
export function abilityRank({ talents, granted }: Pick<Build, 'talents' | 'granted'>, abilityId: AbilityId): number {
  if (granted.includes(abilityId)) return 1;
  const taughtBy = abilityTalent(abilityId);
  return taughtBy === undefined ? 0 : takenRank(talents, taughtBy);
}

/** The ability's cooldown at the rank given, Lunge's shortened by the set's `lungeCooldown`, and each by its `readySooner`, never below none. */
export function abilityCooldownSeconds(abilityId: AbilityId, rank: number, bonuses: SetBonuses): number {
  const seconds = scaled(ability(abilityId).cooldownSeconds, rank) * (abilityId === 'lunge' ? bonuses.lungeCooldown : 1);
  return Math.max(0, seconds - (bonuses.readySooner[abilityId] ?? 0));
}

/** The Spirit the ability costs, Lunge's cut by the set's `lungeCost`. */
export function abilityCost(abilityId: AbilityId, bonuses: SetBonuses): number {
  const { cost } = ability(abilityId);
  return abilityId === 'lunge' ? wholeAmount(cost * bonuses.lungeCost) : cost;
}

/** How long the ability channels at the rank given, or `undefined` for one that lands at once. Deep Mend's is shortened by the set's `deepMendChannel`. */
export function abilityChannelSeconds(abilityId: AbilityId, rank: number, bonuses: SetBonuses): number | undefined {
  const seconds = scaledOr(ability(abilityId).channelSeconds, rank, undefined);
  return seconds !== undefined && abilityId === 'deep-mend' ? seconds * bonuses.deepMendChannel : seconds;
}

/** Whether moving breaks the dreamer's channel of the ability: it does every channel, but a Deep Mend of a Moonmender of Unhurried's. */
export function moveBreaksChannel(abilityId: AbilityId, talents: readonly HeldTalent[]): boolean {
  return !(abilityId === 'deep-mend' && takenRank(talents, 'unhurried') >= 1);
}

/** The abilities a dreamer's build knows, by its talents and its path, in the book's order (`ABILITIES`'), whatever the order they were learned in. */
export function abilitiesTaught(build: Pick<Build, 'talents' | 'granted'>): AbilityId[] {
  return (Object.keys(ABILITIES) as AbilityId[]).filter((abilityId) => abilityRank(build, abilityId) >= 1);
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
  /** The build in use (`activeBuild`): what it knows of each ability, and its bar, the only place an ability is used from. */
  build: Pick<Build, 'talents' | 'granted' | 'bar'>;
  hands: Hands;
  /** The quests they hold, one of which may forbid striking (`strikes`). */
  quests: readonly Pick<ActiveQuest, 'questId'>[];
  energy: Pick<Energy, 'spiritCurrent'>;
  /** The set's steps the dreamer reaches, which may cut a cost. */
  bonuses: SetBonuses;
  /** The abilities whose next use costs no Spirit, as Heavy Moon makes Moonstrike's. */
  freeUses?: readonly AbilityId[];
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
  /** Whether a Shade of theirs stands, which Call Shade waits for to fall and Recall Shade needs; left out for none. */
  summoned?: boolean;
  /**
   * Where a leap of theirs would set out: where they stand, or a seated caster's seat exit, since a
   * use stands them onto it first and their position lies inside the seat's collider.
   */
  leapsFrom: Point;
  /** Whether a body passes along the straight line from one point to the other at the full radius (`straightLegClear`), as a leap's steps move it. */
  clearLine: (from: Point, to: Point) => boolean;
}

/** The first of `abilityAllowed`'s needs a dreamer misses. */
export type AbilityRefusal =
  'fallen' | 'channeling' | 'dragging' | 'untaught' | 'notOnBar' | 'hand' | 'striking' | 'cost' | 'cooldown' | 'summoned' | 'unsummoned' | 'recipient' | 'wall';

/**
 * Why the dreamer cannot use the ability now, or who it lands on. They stand, channel nothing, know it, hold it
 * on their bar, hold what its kit needs in hand, have its cost in Spirit, and are past both its own cooldown
 * and the global one, and it has a recipient. One that `strikes` needs them to hold no quest that forbids
 * striking. Call Shade needs no Shade of theirs to stand, and Recall Shade needs one. A leap needs them to drag
 * no body, and a clear line from where it sets out to where it lands. The recipient and the range are judged
 * from the caster, the landing from `leapsFrom`.
 */
function judgedUse<B extends AbilityBody>(state: AbilityState<B>, abilityId: AbilityId, target: B | undefined): AbilityRefusal | { recipient: B } {
  const used = abilityAt(abilityId, state.build.talents);
  if (state.caster.fallen) return 'fallen';
  if (state.channeling) return 'channeling';
  if (state.dragging && used.does.kind === 'leap') return 'dragging';
  if (abilityRank(state.build, abilityId) < 1) return 'untaught';
  if (!state.build.bar.includes(abilityId)) return 'notOnBar';
  if (!handAllows(used.hand, state.hands)) return 'hand';
  if (strikes(used) && forbidsStriking(state.quests)) return 'striking';
  if (state.energy.spiritCurrent < abilityCostFor(state, abilityId)) return 'cost';
  if (state.now < state.globalReadyAt || state.now < (state.readyAt[abilityId] ?? state.now)) return 'cooldown';
  if (used.does.kind === 'callShade' && state.summoned === true) return 'summoned';
  if (used.does.kind === 'recallShade' && state.summoned !== true) return 'unsummoned';
  const recipient = abilityRecipient(used, state.caster, target);
  if (recipient === undefined) return 'recipient';
  if (used.does.kind === 'leap' && !state.clearLine(state.leapsFrom, leapLanding(state, recipient, used.range))) return 'wall';
  return { recipient };
}

/** What a dreamer's free uses are judged by (`freeAbilityUses`). */
export interface FreeUseFacts {
  talents: readonly HeldTalent[];
  /** The swings in a row of theirs that landed, which Heavy Moon counts. */
  landedInRow: number;
  /** The Moonstrikes of theirs in this space, which a set's `freeMoonstrikeEvery` counts. */
  moonstrikes: number;
  /** The steps of their set they reach. */
  bonuses: SetBonuses;
  /** Whether a Dream-Bolt of theirs was loosed at their target already, or the target is no nightmare. */
  boltedTarget: boolean;
  /** Whether a Creeping Dark of theirs holds on a nightmare. */
  darkHolds: boolean;
}

/**
 * The abilities whose next use costs the dreamer no Spirit (`freeUses`). Moonstrike is free once Heavy Moon has
 * counted its swings in a row that land, or by a set (`setFreesMoonstrike`). With `firstBoltFree` a Dream-Bolt
 * is free at a nightmare the dreamer has not bolted yet, and with `secondDarkFree` a Creeping Dark is while
 * another of theirs holds. The server counts what this reads, and the client counts it from its own `blow` and
 * `ability` frames.
 */
export function freeAbilityUses(facts: FreeUseFacts): AbilityId[] {
  const { talents, landedInRow, bonuses, boltedTarget, darkHolds } = facts;
  const heavyMoon = takenRank(talents, 'heavy-moon') >= 1 && landedInRow >= PATHS.heavyMoonSwings;
  return [
    ...(heavyMoon || setFreesMoonstrike(facts) ? (['moonstrike'] as const) : []),
    ...(bonuses.firstBoltFree && !boltedTarget ? (['dream-bolt'] as const) : []),
    ...(bonuses.secondDarkFree && darkHolds ? (['creeping-dark'] as const) : []),
  ];
}

/** Whether the dreamer's set frees their next Moonstrike of Spirit: every `freeMoonstrikeEvery`th. */
function setFreesMoonstrike({ bonuses, moonstrikes }: FreeUseFacts): boolean {
  return bonuses.freeMoonstrikeEvery > 0 && (moonstrikes + 1) % bonuses.freeMoonstrikeEvery === 0;
}

/**
 * What the dreamer's counts read after a Moonstrike of theirs, used on the facts given: one Moonstrike
 * more, and no swings in a row where Heavy Moon freed it. One their set frees leaves Heavy Moon's
 * swings counted.
 */
export function afterMoonstrike(facts: FreeUseFacts): Pick<FreeUseFacts, 'landedInRow' | 'moonstrikes'> {
  const spent = freeAbilityUses(facts).includes('moonstrike') && !setFreesMoonstrike(facts);
  return { landedInRow: spent ? 0 : facts.landedInRow, moonstrikes: facts.moonstrikes + 1 };
}

/** The Spirit the ability costs the dreamer now: none for a use their state frees (`freeUses`), else `abilityCost`. */
export function abilityCostFor(state: Pick<AbilityState<AbilityBody>, 'bonuses' | 'freeUses'>, abilityId: AbilityId): number {
  return state.freeUses?.includes(abilityId) === true ? 0 : abilityCost(abilityId, state.bonuses);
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
