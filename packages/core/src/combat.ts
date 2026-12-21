import type { Avoidance, BlowMessage, Condition, Energy, Gait, Hand, NightmareRank, Role } from '@somnio/protocol';
import type { Body } from './collision.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { effect, scaled } from './effects.ts';
import type { Scaled } from './effects.ts';
import type { EffectId } from './effects.ts';
import { clamp, distance } from './geometry.ts';
import type { Point } from './geometry.ts';
import { angularDistance, headingFromVector } from './heading.ts';
import type { Heading } from './heading.ts';
import { affix, itemAffixes } from './affixes.ts';
import { NO_STATS, baseItem, countingEquipment } from './items.ts';
import type { BaseItemId, Equipment, Hands, Item, NeutralRarity, StatId, Stats, Weapon } from './items.ts';
import { levelStats } from './levels.ts';
import { PATHS } from './paths.ts';
import { PEOPLE_TRAIT_RULES, peopleStats } from './people.ts';
import type { People } from './people.ts';
import { forbidsStriking } from './quests.ts';
import type { ActiveQuest } from './quests.ts';
import type { SetBonuses } from './sets.ts';
import { takenRank } from './talents.ts';
import type { HeldTalent, TalentId } from './talents.ts';
import type { MonsterKind } from './monsterKinds.ts';

/**
 * Fighting, mending, and the three pools: every starting value in one table, and the rules over
 * it that the server applies and the client follows. The numbers are tuned in play.
 */
export const COMBAT = {
  /** Every pool's maximum before any rank raises it. */
  basePool: 100,

  bareHands: { damage: 4, balanceCost: 8, seconds: 1 } satisfies Weapon,
  /** The share a weapon's rarity adds to the damage of each of its swings. */
  rarityDamage: { common: 0, uncommon: 0.1, rare: 0.2 } satisfies Record<NeutralRarity, number>,
  /**
   * A strike ability takes its share of the swing's damage a second over this long, whatever the
   * weapon's speed, so a quick weapon's ability strikes as hard as a slow one's of the same damage a
   * second.
   */
  strikeSwingSeconds: 1,
  /** A dreamer's chance to land a swing. */
  hitChance: 0.75,
  damagePerStrikeRank: 3,
  /** The share of the swing interval, in percent, each Follow-Through rank takes off. */
  swingSpeedPerFollowThroughRank: 10,
  /** How wide in front of a dreamer a swing looks for a nightmare to meet. */
  swingArcDegrees: 120,
  /** A swing slows the dreamer who makes it to this share of their speed, for this long. */
  swingSlow: { factor: 0.7, seconds: 0.4 },
  /**
   * Critical strikes. A dreamer's swing, strike, bolt, tick of a harm or a heal over time, and heal
   * is critical at `chance`, raised by the Critical Strike their gear and talents give up to
   * `gearCap`. A nightmare's strike at a dreamer is critical at `nightmareChance`, and `perLevelAbove`
   * more for each level it stands above them. A critical harm lands `harm` times, and a critical
   * heal gives `heal` times.
   */
  crit: { chance: 0.05, gearCap: 0.25, harm: 2, heal: 1.5, nightmareChance: 0.05, perLevelAbove: 0.002 },
  /** The Critical Strike, in percent, each Keen Eye rank adds to the dreamer's swings and strikes. */
  critPerKeenEyeRank: 1,
  /** The Critical Strike, in percent, each Welling Light rank adds to the Healer's heals. */
  critPerWellingLightRank: 1,
  /** The Critical Strike, in percent, each No Escape rank adds to a Dream-Bolt at a bound nightmare, past the cap. */
  critPerNoEscapeRank: 15,
  /** What each point of Guard takes off a nightmare's hit chance. */
  hitChancePerGuard: 0.01,
  /** How wide in front of a dreamer they avoid a nightmare's strike: Guard holds, and a miss is blocked, parried, or dodged. */
  avoidanceArcDegrees: 180,
  guardPerGuardRank: 8,

  /**
   * Balance a second each role recovers, whatever they do, and a dreamer with no role yet. Fighters
   * recover fastest, so nightmares hit them least.
   */
  balancePerSecond: { fighter: 14, healer: 13, mystic: 7, none: 13 } satisfies Record<Role | 'none', number>,
  /** The share of a swing's Balance a swing that lands gives back. A miss gives nothing. */
  swingGiveBack: 0.5,
  /** The least Balance a swing needs: one made with less than it costs but at least this is short, and makes its dreamer stumble. */
  minSwingBalance: 1,
  /** The share, in percent, each Balance Recovery rank adds to the recovery. */
  balanceRecoveryPerRank: 25,
  healthPerSecond: 1,
  /** Spirit a second: slowly while a nightmare fights the dreamer, quickly outside a fight. */
  spiritPerSecond: { inFight: 1, outOfFight: 10 },
  healthPerTougheningRank: 10,
  spiritPerDeepeningRank: 10,
  /** The Spirit Momentum gives back for each nightmare driven off. */
  momentumSpirit: 15,
  /** The Spirit each Drawn Breath rank gives back for each blow of the dreamer's that lands. */
  spiritPerDrawnBreathRank: 1,
  /** The health each Giving Hands rank mends a Healer by with each touch that mends another dreamer. */
  healthPerGivingHandsRank: 2,
  /** The Spirit each Gathered Dreams rank gives back as a Dream-Bolt lands. */
  spiritPerGatheredDreamsRank: 3,
  /** How long a Mystic with Listening stands still before their Spirit comes back faster in a fight. */
  listeningStillSeconds: 2,

  /** `reach` is how far apart, center to center, a Healer and the dreamer they mend stand at most, by the rank of Touch. */
  mend: { health: 10, healthPerDepthRank: 5, spiritCost: 8, seconds: 1, reach: { atRank1: 3, perRank: 1 } satisfies Scaled },
  raise: { seconds: 6, spiritCost: 40, healthFraction: 0.25, graceSeconds: 5 },
  /** The threat each point of health mended raises against the Healer, shared among the nightmares holding threat against the dreamer mended. A hit raises as much threat as the harm it lands. */
  threatPerHealthMended: 0.5,
  /** The share of each pool a dreamer who gave up wakes with. */
  weakenedFraction: 0.25,

  /** How far beyond contact a swing, a strike, or a Moonstone still reaches. */
  reachSlack: 0.25,
  /** How far a standing dreamer who did not fight a nightmare may stand from it as it is driven off and still share its bounty and experience. */
  shareRadius: 6,
  /** How long a nightmare driven off lies before it is gone, by its rank: `nightmare` for an ordinary one, else its `NightmareRank`. */
  lieSeconds: { nightmare: 30, elite: 60, boss: 120 } satisfies Record<'nightmare' | NightmareRank, number>,
  /** A nightmare that gave up recovers its maximum health over this long, from the moment it gives up. */
  giveUpHealSeconds: 8,
} as const;

/** The bands between the maximum and none, from the top, each above its share of the maximum. */
const HARMED_BANDS = [
  { condition: 'grazed', above: 0.75 },
  { condition: 'wounded', above: 0.5 },
  { condition: 'hurt', above: 0.25 },
  { condition: 'failing', above: 0 },
] as const;

/** The band a health total stands in: hale only at the maximum, then by quarters. Anything above zero is still standing. */
export function conditionOf(current: number, max: number): Condition {
  if (current <= 0) return 'fallen';
  if (current >= max) return 'hale';
  const part = current / max;
  for (const band of HARMED_BANDS) if (part > band.above) return band.condition;
  return 'failing';
}

/** The middle of a condition's band as a share of the maximum: what a bar shows of a health known only by its band. */
export function conditionMidpoint(condition: Condition): number {
  if (condition === 'hale') return 1;
  if (condition === 'fallen') return 0;
  const at = HARMED_BANDS.findIndex((band) => band.condition === condition);
  const top = at === 0 ? 1 : HARMED_BANDS[at - 1]!.above;
  return (top + HARMED_BANDS[at]!.above) / 2;
}

/** A pool's share of its maximum. A maximum of zero or less comes only from a broken frame, and would not divide to a share. */
export function poolShare(current: number, max: number): number {
  return max > 0 ? clamp(current / max, 0, 1) : 0;
}

/**
 * The gait a dreamer asking for `gait` moves at: a walk while they drag a body, and no faster than a
 * jog while an effect they hold slows them, but for `braced` on a dreamer of Sure Step
 * (`sureStepped`).
 */
export function gaitAllowed(gait: Gait, effects: readonly EffectId[], dragging = false, sureStepped = false): Gait {
  if (dragging) return 'walk';
  const slows = (effectId: EffectId): boolean => effect(effectId).movement !== undefined && !(sureStepped && effectId === 'braced');
  return gait === 'run' && effects.some(slows) ? 'jog' : gait;
}

/** Whether Sure Step frees the dreamer's Brace from slowing them. */
export function sureStepped(talents: readonly HeldTalent[]): boolean {
  return takenRank(talents, 'sure-step') >= 1;
}

/** The Balance a second a dreamer of the role, or of none, recovers, raised by their rank of Balance Recovery. */
export function balancePerSecond(role: Role | undefined, talents: readonly HeldTalent[]): number {
  return COMBAT.balancePerSecond[role ?? 'none'] * (1 + balanceRecoveryShare(talents) / 100);
}

/** The share, in percent, the dreamer's rank of Balance Recovery adds to their Balance's recovery. */
export function balanceRecoveryShare(talents: readonly HeldTalent[]): number {
  return COMBAT.balanceRecoveryPerRank * takenRank(talents, 'balance-recovery');
}

/**
 * The Health a second a dreamer of the people recovers: outside a fight half again as fast for a
 * Sopor (Long Breath), and a quarter faster beside a Lumina who `warms` them (Shared Warmth).
 */
export function healthPerSecond(people: People | undefined, inFight: boolean, warmed: boolean): number {
  if (inFight) return COMBAT.healthPerSecond;
  return COMBAT.healthPerSecond * (1 + (people === 'sopors' ? PEOPLE_TRAIT_RULES.longBreathShare : 0) + (warmed ? PEOPLE_TRAIT_RULES.sharedWarmth.share : 0));
}

/** Whether a Lumina standing at `from` warms another dreamer standing at `to` (Shared Warmth). */
export function warms(from: Point, to: Point): boolean {
  return distance(from, to) <= PEOPLE_TRAIT_RULES.sharedWarmth.meters;
}

/** The share of each pool a dreamer of the people wakes with after giving up: half for a Vigil (Half Awake), else `weakenedFraction`. */
export function wakeShare(people: People): number {
  return people === 'vigils' ? PEOPLE_TRAIT_RULES.halfAwakeShare : COMBAT.weakenedFraction;
}

/** The pools a dreamer of the people wakes with after giving up: each at their `wakeShare` of its maximum, rounded up. */
export function wokenEnergy(energy: Energy, people: People): Energy {
  const woken = (max: number): number => Math.ceil(max * wakeShare(people));
  return { ...energy, healthCurrent: woken(energy.healthMax), balanceCurrent: woken(energy.balanceMax), spiritCurrent: woken(energy.spiritMax) };
}

/**
 * The Spirit a second a dreamer recovers: in a fight raised by Spirit Recovery, and by `listening`,
 * the rank of Listening that holds for them now (`listeningRank`), and outside one the same for
 * everyone.
 */
export function spiritPerSecond(stats: Stats, inFight: boolean, listening = 0): number {
  return inFight ? COMBAT.spiritPerSecond.inFight * (1 + stats.spiritRecovery / 100) * (1 + listening) : COMBAT.spiritPerSecond.outOfFight;
}

/** The rank of Listening that holds for a dreamer who has stood still for `stillSeconds`: theirs once they have stood still long enough, else none. */
export function listeningRank(talents: readonly HeldTalent[], stillSeconds: number): number {
  return stillSeconds >= COMBAT.listeningStillSeconds ? takenRank(talents, 'listening') : 0;
}

/**
 * What True Aim makes of a dreamer's next blow while their last one missed: it is `sure` to land,
 * and from the second rank it is `free`, costing no Balance as a swing.
 */
export function trueAim(talents: readonly HeldTalent[], lastMissed: boolean): { sure: boolean; free: boolean } {
  const rank = lastMissed ? takenRank(talents, 'true-aim') : 0;
  return { sure: rank >= 1, free: rank >= 2 };
}

/**
 * What a dreamer's own last blows leave for their next swing (`swingFreed`): whether their last blow
 * at a nightmare missed (True Aim), whether their last swing of the main hand landed (Alternating
 * Hands), and whether a nightmare's miss frees their next swing of the main hand (Riposte). The
 * server holds it, and their client follows it from their `blow` frames (`footingAfterBlow`).
 */
export interface SwingFooting {
  lastMissed: boolean;
  mainLanded: boolean;
  riposteFree: boolean;
}

/** The footing a dreamer comes into a space with, before any blow. */
export const FRESH_FOOTING: SwingFooting = { lastMissed: false, mainLanded: false, riposteFree: false };

/**
 * The dreamer's footing after a `blow` that names them: their own blow says whether it missed,
 * unless evaded, and their own swing of the main hand (`swing`, not an ability's blow) whether it
 * landed, spending a free one Riposte left. A nightmare's miss at them frees their next swing of the
 * main hand by Riposte's second rank.
 */
export function footingAfterBlow(
  footing: SwingFooting,
  { attackerId, targetId, hit, evaded, hand }: Pick<BlowMessage, 'attackerId' | 'targetId' | 'hit' | 'evaded' | 'hand'>,
  dreamerId: string,
  swing: boolean,
  talents: readonly HeldTalent[],
): SwingFooting {
  if (attackerId === dreamerId) {
    const mainSwing = swing && hand === undefined;
    return {
      lastMissed: evaded === true ? footing.lastMissed : !hit,
      mainLanded: mainSwing ? hit : footing.mainLanded,
      riposteFree: mainSwing ? false : footing.riposteFree,
    };
  }
  return targetId === dreamerId && !hit && takenRank(talents, 'riposte') >= 2 ? { ...footing, riposteFree: true } : footing;
}

/**
 * Whether the dreamer's swing of the hand is freed of Balance, so it costs none, is never short,
 * and gives none back as it lands: while an effect they hold frees their swings (`rallied`), after
 * a miss by True Aim's second rank (`trueAim`), in a Flurry by Borrowed Time, the main hand's after
 * a nightmare's miss by Riposte's second rank, and the off hand's after a swing of the main hand
 * that landed by Alternating Hands' second rank (`offHandCostShare`).
 */
export function swingFreed(hand: Hand, footing: SwingFooting, talents: readonly HeldTalent[], effects: readonly EffectId[]): boolean {
  if (effects.some((effectId) => effect(effectId).freeSwings === true) || trueAim(talents, footing.lastMissed).free) return true;
  if (takenRank(talents, 'borrowed-time') >= 1 && effects.includes('flurrying')) return true;
  return hand === 'mainHand' ? footing.riposteFree : offHandCostShare(talents, footing.mainLanded) === 0;
}

/** The share of its own Balance a Twinblade's swing of the off hand costs: after a swing of the main hand that landed, half by Alternating Hands and none at its second rank, else all. */
export function offHandCostShare(talents: readonly HeldTalent[], mainLanded: boolean): number {
  const rank = takenRank(talents, 'alternating-hands');
  return rank > 0 && mainLanded ? scaled(PATHS.alternatingHandsCost, rank) : 1;
}

/** The talent that deepens each role's Spirit. */
const SPIRIT_DEEPENING: Record<Role, TalentId | undefined> = { fighter: undefined, healer: 'healer-spirit-deepening', mystic: 'mystic-spirit-deepening' };

/**
 * What a dreamer's level, people, talents, and the gear they wear add to the rules: the level by
 * `levelStats`, the people's leaning by `peopleStats`, each talent's ranks by what the talent does,
 * and each item's base stats and affixes. The equipment counts as given, so a dreamer's own stats are
 * `countingStats`'s, of what counts at their level. Spirit deepens only by the deepening of the
 * dreamer's role. A dreamer whose level is not given counts as level 1, and one whose people is not
 * given leans nowhere.
 */
export function statsOf(
  equipment: Equipment,
  { role, talents, level = 1, people }: { role?: Role | undefined; talents: readonly HeldTalent[]; level?: number | undefined; people?: People | undefined },
): Stats {
  const deepening = role === undefined ? undefined : SPIRIT_DEEPENING[role];
  const stats: Stats = {
    ...NO_STATS,
    healthMax: COMBAT.healthPerTougheningRank * takenRank(talents, 'toughening'),
    spiritMax: deepening === undefined ? 0 : COMBAT.spiritPerDeepeningRank * takenRank(talents, deepening),
    damage: COMBAT.damagePerStrikeRank * takenRank(talents, 'strike'),
    guard: COMBAT.guardPerGuardRank * takenRank(talents, 'guard'),
    swingSpeed: COMBAT.swingSpeedPerFollowThroughRank * takenRank(talents, 'follow-through'),
    mendDepth: COMBAT.mend.healthPerDepthRank * takenRank(talents, 'depth'),
    critChance: COMBAT.critPerKeenEyeRank * takenRank(talents, 'keen-eye'),
    mendCritChance: COMBAT.critPerWellingLightRank * takenRank(talents, 'welling-light'),
  };
  for (const added of [levelStats(level), peopleStats(people), ...wornStats(equipment)]) {
    for (const stat of Object.keys(added) as StatId[]) stats[stat] += added[stat];
  }
  return stats;
}

/** A dreamer's own stats (`statsOf`), of what they wear that counts at their level (`countingEquipment`). */
export function countingStats(
  equipment: Equipment,
  reader: { role?: Role | undefined; talents: readonly HeldTalent[]; level: number; people?: People | undefined },
): Stats {
  return statsOf(countingEquipment(equipment, reader.level), reader);
}

/** The stats a swing reads, which a weapon's lines in the off hand add to its own swing alone (`offHandSwing`). */
const SWING_STATS = ['damage', 'swingSpeed'] as const satisfies readonly StatId[];

/** What each item a dreamer wears adds to their stats (`itemStats`), a weapon in the off hand all but its swing's lines (`SWING_STATS`). */
function wornStats(equipment: Equipment): Stats[] {
  return Object.values(equipment).map((item) => {
    const stats = itemStats(item);
    if (item === equipment.offHand && holdsWeapon(item)) for (const stat of SWING_STATS) stats[stat] = 0;
    return stats;
  });
}

function holdsWeapon(item: Item | undefined): item is Item {
  return item !== undefined && baseItem(item.baseId).weapon !== undefined;
}

/** What one item adds to a dreamer's stats: its base's own stats and each of its lines (`itemAffixes`). */
export function itemStats(item: Item): Stats {
  const stats: Stats = { ...NO_STATS };
  const implicit: Partial<Stats> = baseItem(item.baseId).implicit ?? {};
  for (const stat of Object.keys(implicit) as StatId[]) stats[stat] += implicit[stat]!;
  for (const { affixId, value } of itemAffixes(item)) stats[affix(affixId).stat] += value;
  return stats;
}

export interface Swing {
  damage: number;
  balanceCost: number;
  /** How long until the next swing. */
  seconds: number;
  /** The harm a strike ability's share is taken of: the swing's damage a second, before its pause is shortened, over `strikeSwingSeconds`. */
  strike: number;
  /** Set on a swing made with less Balance than it costs, which spends all that is left and makes its dreamer stumble. */
  short?: true;
}

/**
 * The swing a dreamer makes with what they hold in the main hand: bare hands for nothing, the
 * weapon's for a weapon, its damage raised by its rarity (`weaponOf`), and `undefined` for anything
 * else, which does not swing. Their Damage adds to each swing for every second of the weapon's
 * speed, so it adds as much damage a second to a quick weapon as to a slow one, and Swing Speed
 * shortens the pause.
 */
export function swingFor(mainHand: Item | undefined, stats: Stats): Swing | undefined {
  const weapon = mainHand === undefined ? COMBAT.bareHands : weaponOf(mainHand);
  if (weapon === undefined) return undefined;
  return {
    damage: weapon.damage + stats.damage * weapon.seconds,
    balanceCost: weapon.balanceCost,
    seconds: weapon.seconds * (1 - stats.swingSpeed / 100),
    strike: (weapon.damage / weapon.seconds + stats.damage) * COMBAT.strikeSwingSeconds,
  };
}

/**
 * What an item swings as: its base's weapon, its damage raised by the item's rarity
 * (`COMBAT.rarityDamage`), or `undefined` for an item that does not swing. An epic is a set piece,
 * never a weapon.
 */
function weaponOf(item: Item): Weapon | undefined {
  const weapon = baseItem(item.baseId).weapon;
  if (weapon === undefined || item.rarity === 'epic') return weapon;
  return { ...weapon, damage: weapon.damage * (1 + COMBAT.rarityDamage[item.rarity]) };
}

/** The damage a second of a swing, at its pause. */
export function damagePerSecond(swing: Swing): number {
  return swing.damage / swing.seconds;
}

/**
 * The swing of a weapon in the off hand, which a Twinblade makes once for each swing of the main
 * hand, midway between them (Second Blade): `offHandDamageShare` of the damage a second that weapon
 * would do in the main hand, its own lines counted in place of the main hand's, at its own Balance a
 * second, each taken over the main hand's pause. So the off hand keeps the main hand's rhythm, and
 * costs a second what its own weapon would. `undefined` with no weapon in the off hand.
 */
export function offHandSwing(equipment: Equipment, stats: Stats): Swing | undefined {
  const { mainHand, offHand } = equipment;
  if (!holdsWeapon(offHand)) return undefined;
  const own: Stats = { ...stats };
  const main = mainHand === undefined ? NO_STATS : itemStats(mainHand);
  const off = itemStats(offHand);
  for (const stat of SWING_STATS) own[stat] += off[stat] - main[stat];
  const swing = swingFor(offHand, own)!;
  const rhythm = swingFor(mainHand, stats)!.seconds;
  const pace = rhythm / swing.seconds;
  return {
    damage: swing.damage * pace * PATHS.offHandDamageShare,
    balanceCost: wholeAmount(swing.balanceCost * pace),
    seconds: rhythm,
    strike: swing.strike * PATHS.offHandDamageShare,
  };
}

/**
 * The swing a dreamer makes now, if they can make one: no quest they hold forbids striking, and what
 * they hold in the main hand swings. They need at least `minSwingBalance`, unless the swing is `free`
 * of Balance (`swingFreed`) and costs none. With less Balance than its cost the swing is `short`: it
 * costs all they hold, so Balance never goes below none.
 */
export function swingAllowed(
  quests: readonly Pick<ActiveQuest, 'questId'>[],
  mainHand: Item | undefined,
  stats: Stats,
  balance: number,
  free: boolean,
  swing: Swing | undefined = swingFor(mainHand, stats),
): Swing | undefined {
  if (forbidsStriking(quests)) return undefined;
  if (swing === undefined) return undefined;
  const balanceCost = free ? 0 : swing.balanceCost;
  if (balance >= balanceCost) return { ...swing, balanceCost };
  return balance >= COMBAT.minSwingBalance ? { ...swing, balanceCost: balance, short: true } : undefined;
}

/** The Balance a swing of that cost gives back as it lands, whole. */
export function swingGivenBack(balanceCost: number): number {
  return wholeAmount(balanceCost * COMBAT.swingGiveBack);
}

/** How many swings in a row `swingsBeforeStumbling` counts at most. */
export const STUMBLE_SWINGS_COUNTED = 20;

/** How many swings in a row a dreamer makes before they stumble: a count, more than `STUMBLE_SWINGS_COUNTED`, or never. */
export type StumbleReading = number | 'more' | 'never';

/**
 * How many swings in a row a dreamer makes in full before one is short and makes them stumble, at
 * an even match. They swing `swings` in turn: a main hand's alone, or a Twinblade's main hand and then
 * their off hand. From a full pool of `balanceMax`, a swing is short with less Balance left than it
 * costs. Otherwise it costs its Balance less what landing gives back (`swingGivenBack`) at a dreamer's
 * chance to land (`hitChance`), and `balancePerSecond` recovers over the pause to the next swing, the
 * first swing's pause shared among them. `'more'` past `STUMBLE_SWINGS_COUNTED`, and `'never'` where
 * Balance keeps up, a turn of the swings leaving no less than the turn before began with.
 */
export function swingsBeforeStumbling(swings: readonly Swing[], balanceMax: number, balancePerSecond: number): StumbleReading {
  const recovered = (balancePerSecond * swings[0]!.seconds) / swings.length;
  let balance = balanceMax;
  let made = 0;
  for (;;) {
    const began = balance;
    for (const swing of swings) {
      if (balance < swing.balanceCost) return made;
      if (made === STUMBLE_SWINGS_COUNTED) return 'more';
      made += 1;
      balance = Math.min(balanceMax, balance - swing.balanceCost + COMBAT.hitChance * swingGivenBack(swing.balanceCost) + recovered);
    }
    if (balance >= began) return 'never';
  }
}

/** What slot 1 does at the target. */
export type EngageAction = 'attack' | 'mend';

/** What a target is to slot 1. */
export type EngageTarget = 'nightmare' | 'dreamer';

/**
 * What a kit needs in hand: `mainHand` an empty main hand or a weapon in it, `moonstone` the
 * Moonstone in the off hand, `focus` a focus in the off hand, `shield` a shield in the off hand,
 * `twoWeapons` a weapon in each hand, and `moonblade` a weapon in the main hand and the Moonstone in
 * the off hand.
 */
export type HandNeed = 'mainHand' | 'moonstone' | 'focus' | 'shield' | 'twoWeapons' | 'moonblade';

/** Whether what is in the hands serves a kit, for slot 1 and the abilities alike. */
export function handAllows(need: HandNeed, { mainHand, offHand }: Hands): boolean {
  switch (need) {
    case 'mainHand':
      return mainHand === undefined || baseItem(mainHand.baseId).weapon !== undefined;
    case 'moonstone':
      return offHand?.baseId === ('moonstone' satisfies BaseItemId);
    case 'focus':
      return offHand !== undefined && baseItem(offHand.baseId).focus === true;
    case 'shield':
      return offHand !== undefined && baseItem(offHand.baseId).shield === true;
    case 'twoWeapons':
      return holdsWeapon(mainHand) && holdsWeapon(offHand);
    case 'moonblade':
      return holdsWeapon(mainHand) && offHand?.baseId === ('moonstone' satisfies BaseItemId);
  }
}

/**
 * How a nightmare's strike that missed a dreamer reads to them: one they `faced` blocked by a shield
 * in the off hand, else parried by a weapon in a hand, else dodged, and one from behind a plain miss.
 */
export function avoidanceOf(hands: Hands, faced: boolean): Avoidance | undefined {
  if (!faced) return undefined;
  if (handAllows('shield', hands)) return 'block';
  return holdsWeapon(hands.mainHand) || holdsWeapon(hands.offHand) ? 'parry' : 'dodge';
}

/** What keeps slot 1 from attacking a nightmare: `hand` something in the main hand that does not swing, `striking` a quest held that forbids striking. */
export type AttackRefusal = 'hand' | 'striking';

/** Why slot 1 cannot attack a nightmare now, or `undefined` when it can. `engageAction` reads it, and the HUD names it. */
export function attackRefusal(hands: Hands, quests: readonly Pick<ActiveQuest, 'questId'>[]): AttackRefusal | undefined {
  if (!handAllows('mainHand', hands)) return 'hand';
  return forbidsStriking(quests) ? 'striking' : undefined;
}

/**
 * What slot 1 does at a target. Each hand does its own job: Attack at a nightmare not yet driven
 * off, with the main hand empty or holding a weapon and no quest held that forbids striking, and
 * Mend at a dreamer, the Healer themselves included, for a Healer with the Moonstone in the off
 * hand. So a Healer holding both does either, by the target. At anything else it does nothing, and
 * cannot be switched on.
 */
export function engageAction(
  target: EngageTarget | undefined,
  role: Role | undefined,
  hands: Hands,
  quests: readonly Pick<ActiveQuest, 'questId'>[],
): EngageAction | undefined {
  if (target === 'nightmare') return attackRefusal(hands, quests) === undefined ? 'attack' : undefined;
  if (target === 'dreamer' && role === 'healer' && handAllows('moonstone', hands)) return 'mend';
  return undefined;
}

/**
 * Whether a Healer holding the talents at `from` mends a standing dreamer at `to`: as far as their
 * rank of Touch reaches, every Healer holding its first, and Far Light further. Raising a fallen one
 * reaches as far as `raiseReach`.
 */
export function mendReaches(from: Point, to: Point, talents: readonly HeldTalent[]): boolean {
  const reach = scaled(COMBAT.mend.reach, Math.max(1, takenRank(talents, 'touch'))) + farLightMeters(talents);
  return distance(from, to) <= reach;
}

/** How much further Far Light reaches Mend and every mending ability, by its rank. */
export function farLightMeters(talents: readonly HeldTalent[]): number {
  return PATHS.farLightMetersPerRank * takenRank(talents, 'far-light');
}

/** Whether a Healer holding the talents may raise the fallen, beginning a raise or joining one: they hold Drawing Back. */
export function raises(talents: readonly HeldTalent[]): boolean {
  return takenRank(talents, 'drawing-back') > 0;
}

/**
 * How far apart, center to center, a Healer holding the talents and a fallen dreamer stand at most
 * when the Moonstone takes hold to raise them: in touch, as `reaches` measures it, or Swift Return's
 * meters. The server judges a raise by it, and the client walks a Healer that near.
 */
export function raiseReach(talents: readonly HeldTalent[]): number {
  const touch = reachDistance(SOMNIO_CONSTANTS.playerRadius);
  return takenRank(talents, 'swift-return') >= 1 ? Math.max(touch, PATHS.swiftReturn.meters) : touch;
}

/** How far apart a dreamer and a body of `radius` stand at most when one reaches the other: contact, and the reach slack beyond. */
export function reachDistance(radius: number): number {
  return SOMNIO_CONSTANTS.playerRadius + radius + COMBAT.reachSlack;
}

/** Whether a dreamer at `from` reaches a body, or is reached by it. */
export function reaches(from: Point, body: Body): boolean {
  return distance(from, body) <= reachDistance(body.radius);
}

/**
 * Whether a swing meets the body: it stands in reach, inside the arc in front of the dreamer. One
 * whose center lies within the dreamer's own radius is in front wherever they face.
 */
export function swingMeets(from: Point, facing: Heading, body: Body): boolean {
  return reaches(from, body) && inArc(from, facing, body, COMBAT.swingArcDegrees);
}

/**
 * Whether a dreamer at `from` facing `facing` faces a nightmare's strike from `attacker`: it stands
 * in the half in front of them, its edge included, or with its center within their own radius.
 */
export function facesStrike(from: Point, facing: Heading, attacker: Point): boolean {
  return inArc(from, facing, attacker, COMBAT.avoidanceArcDegrees);
}

/** Whether `to` lies within the arc of `arcDegrees` centered on `facing` at `from`. One within the dreamer's own radius is in front wherever they face. */
function inArc(from: Point, facing: Heading, to: Point, arcDegrees: number): boolean {
  return (
    distance(from, to) < SOMNIO_CONSTANTS.playerRadius || Math.abs(angularDistance(facing, headingFromVector(to.x - from.x, to.z - from.z))) <= arcDegrees / 2
  );
}

/**
 * A nightmare's chance to land its strike on a dreamer: lower with Guard on a strike they `faced`
 * (`facesStrike`), its kind's own chance from behind, higher by the `hitChanceTaken` of each effect
 * they hold (`stumbling`).
 */
export function strikeChance(kind: MonsterKind, stats: Stats, effects: readonly EffectId[], faced: boolean): number {
  const taken = effects.reduce((sum, effectId) => sum + (effect(effectId).hitChanceTaken ?? 0), 0);
  const guarded = faced ? COMBAT.hitChancePerGuard * stats.guard : 0;
  return clamp(kind.hitChance - guarded + taken, 0, 1);
}

/** What a critical strike makes larger: a dreamer's or a nightmare's `harm`, or a `heal`. */
export type CritKind = 'harm' | 'heal';

/**
 * The chance that a dreamer's harm or heal is a critical strike: `COMBAT.crit.chance`, raised by the
 * Critical Strike their gear and talents give, a heal's Welling Light beside it, by no more than
 * `gearCap`. Then `bonus`, in percent, goes past the cap, as a talent gives at a moment (No Escape,
 * Heat of Battle).
 */
export function dreamerCritChance(stats: Stats, kind: CritKind, bonus = 0): number {
  const added = stats.critChance + (kind === 'heal' ? stats.mendCritChance : 0);
  return COMBAT.crit.chance + Math.min(COMBAT.crit.gearCap, added / 100) + bonus / 100;
}

/**
 * The chance that a nightmare's strike at a dreamer is a critical strike: `nightmareChance`, more
 * for each level it stands above them, and the `critChanceTaken` of each effect they hold
 * (`stumbling`).
 */
export function nightmareCritChance(nightmareLevel: number, dreamerLevel: number, effects: readonly EffectId[]): number {
  const taken = effects.reduce((sum, effectId) => sum + (effect(effectId).critChanceTaken ?? 0), 0);
  return COMBAT.crit.nightmareChance + COMBAT.crit.perLevelAbove * Math.max(0, nightmareLevel - dreamerLevel) + taken;
}

/** An amount as a critical strike makes it: a harm `COMBAT.crit.harm` times, a heal `heal` times. */
export function criticalAmount(amount: number, kind: CritKind): number {
  return amount * COMBAT.crit[kind];
}

/** How near another's threat comes to a dreamer's, as a share of it, for the threat display to call it close. */
export const THREAT_CLOSE_SHARE = 0.9;

/** Where a dreamer stands in a nightmare's mind, as their threat display shows it (`ThreatMessage`): a status from 0 to 3 and their share in whole percent. */
export interface ThreatStanding {
  status: 0 | 1 | 2 | 3;
  share?: number;
}

/**
 * Where the foe `foeId` stands on a nightmare's threat table, `aimedAt` naming whom it is after.
 * While it is after them, the status is 3, or 2 once the highest of the rest comes within
 * `THREAT_CLOSE_SHARE` of their threat, and the share is theirs of that highest. Otherwise the status
 * is 1 while it is after someone and their threat comes within that share of the threat it holds
 * against them, else 0. The share is then theirs of that threat, or of the highest on its table while
 * it is after no one. One off its table stands at 0 with no share. A share of no threat, or of a
 * threat of none, is left out.
 */
export function threatStanding(threat: ReadonlyMap<string, number>, foeId: string, aimedAt: string | undefined): ThreatStanding {
  const mine = threat.get(foeId);
  if (mine === undefined) return { status: 0 };
  const others = [...threat].filter(([id]) => id !== foeId).map(([, amount]) => amount);
  const shareOf = (of: number | undefined): Pick<ThreatStanding, 'share'> => (of === undefined || of <= 0 ? {} : { share: Math.round((100 * mine) / of) });
  if (aimedAt === foeId) {
    const rest = others.length === 0 ? undefined : Math.max(...others);
    return { status: rest !== undefined && rest >= THREAT_CLOSE_SHARE * mine ? 2 : 3, ...shareOf(rest) };
  }
  const leader = aimedAt === undefined ? Math.max(mine, ...others) : threat.get(aimedAt);
  const close = aimedAt !== undefined && leader !== undefined && mine >= THREAT_CLOSE_SHARE * leader;
  return { status: close ? 1 : 0, ...shareOf(leader) };
}

/**
 * An amount an effect or a rank changed, as the whole number a pool holds: rounded once, half up,
 * before it touches the pool.
 */
export function wholeAmount(amount: number): number {
  return Math.round(amount);
}

/**
 * The harm a hit of `amount` lands: its share by the `damageDealt` of each effect its dealer holds
 * and the `damageTaken` of each its taker holds, whole, and never less than 1.
 */
export function harmTaken(amount: number, dealer: readonly EffectId[], taker: readonly EffectId[]): number {
  return shieldedHarm(amount, dealer, taker, 0).landed;
}

/**
 * A hit of `amount` on a taker behind a shield still holding `shield`: the shield takes what it can
 * of the hit's share before it is made whole, and the rest lands, whole and never less than 1. A hit
 * the shield takes all of lands nothing.
 */
export function shieldedHarm(amount: number, dealer: readonly EffectId[], taker: readonly EffectId[], shield: number): { landed: number; absorbed: number } {
  const share = amount * effectShare(dealer, 'damageDealt') * effectShare(taker, 'damageTaken');
  const absorbed = Math.min(shield, share);
  return { landed: absorbed === share && absorbed > 0 ? 0 : Math.max(1, wholeAmount(share - absorbed)), absorbed };
}

/**
 * The threat a deed of `amount` raises against a nightmare: its share by the `threatGenerated` of
 * each effect the doer holds.
 */
export function threatRaised(amount: number, doer: readonly EffectId[]): number {
  return amount * effectShare(doer, 'threatGenerated');
}

/** The product of the share `key` of each effect held. */
function effectShare(effects: readonly EffectId[], key: 'damageDealt' | 'damageTaken' | 'threatGenerated'): number {
  return effects.reduce((product, effectId) => product * (effect(effectId)[key] ?? 1), 1);
}

/** Each pool's maximum: the base pool and what the dreamer's stats add to it. */
export function maxPools(stats: Stats): Pick<Energy, 'healthMax' | 'balanceMax' | 'spiritMax'> {
  return {
    healthMax: COMBAT.basePool + stats.healthMax,
    balanceMax: COMBAT.basePool + stats.balanceMax,
    spiritMax: COMBAT.basePool + stats.spiritMax,
  };
}

/** Every pool at the maximum the stats give. */
export function fullPools(stats: Stats): Energy {
  const maxima = maxPools(stats);
  return { healthCurrent: maxima.healthMax, balanceCurrent: maxima.balanceMax, spiritCurrent: maxima.spiritMax, ...maxima };
}

/** The health one touch of the Moonstone restores. */
export function mendAmount(stats: Stats): number {
  return COMBAT.mend.health + stats.mendDepth;
}

/** The share of a ward's shield a caster of these stats and set bonuses puts up. */
export function wardShare(stats: Stats, bonuses: SetBonuses): number {
  return (1 + stats.wardStrength / 100) * bonuses.wardAbsorb;
}

/**
 * The work, in pace-seconds, that the Healers holding on to a raise add over `seconds`: each adds
 * one a second once their pause, from `pausedSeconds`, is over. Both sides pace a raise by it.
 */
export function raiseWorkOver(pausedSeconds: readonly number[], seconds: number): number {
  return pausedSeconds.reduce((sum, paused) => sum + Math.max(0, seconds - paused), 0);
}

/** The seconds the Healers holding on to a raise take to add `work` more, the inverse of `raiseWorkOver`; never, with none holding on. */
export function raiseSecondsFor(work: number, pausedSeconds: readonly number[]): number {
  const paceFrom = [...pausedSeconds].sort((a, b) => a - b);
  if (paceFrom.length === 0) return Infinity;
  let pace = 1;
  let at = paceFrom[0]!;
  let left = work;
  while (pace < paceFrom.length && left > pace * (paceFrom[pace]! - at)) {
    left -= pace * (paceFrom[pace]! - at);
    at = paceFrom[pace]!;
    pace += 1;
  }
  return at + left / pace;
}
