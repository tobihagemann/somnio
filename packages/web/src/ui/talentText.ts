import {
  ABILITIES,
  COMBAT,
  PATHS,
  PEOPLE_TRAIT_RULES,
  SOMNIO_CONSTANTS,
  ability,
  abilityLabelKey,
  effect,
  effectAbsorb,
  effectHarmPerSecond,
  effectSeconds,
  scaled,
  scaledOr,
  talent,
  roleLabelKey,
  SPEC_GRANTS,
} from '@somnio/core';
import type { Ability, AbilityId, People, TalentId } from '@somnio/core';
import type { Role, Spec } from '@somnio/protocol';
import { decimal, t, wholeNumber } from '@/i18n';

/**
 * What a talent does, as its tip in the Talents window and an ability's slot say it: what it does
 * whatever its rank, and what each rank does. Every `%@` is read from the rule it describes. A number
 * said in words ("a third", "2.3 times") is pinned to its rule by `talent-text-numbers.test.ts`.
 */

/** A talent's display name in the player's language. */
export function talentName(talentId: TalentId): string {
  return t(talent(talentId).labelKey);
}

/** What the talent does whatever its rank, beside what each rank does; `undefined` for one whose ranks say it all. */
export function talentSays(talentId: TalentId): string | undefined {
  switch (talentId) {
    case 'lunge':
      return t('Leap to the nightmare you target.');
    case 'brace':
      return t('Take half the harm, but you move slowly.');
    case 'rally':
      return t(
        'Shout to steady yourself and every dreamer who hears you. For %@ s after, their swings cost no Balance and never stumble.',
        decimal(effectSeconds('rallied', 1)),
      );
    case 'cleave':
      return t('Strike every nightmare in front of you at once.');
    case 'touch':
      return t('With the Moonstone in hand, Mend heals the dreamer you target, or you.');
    case 'renewal':
      return t('Mend a little every second for %@ s.', decimal(effectSeconds('renewing', 1)));
    case 'radiance':
      return t('Mend everyone near you at once.');
    case 'deep-mend':
      return t('Stand still and pour out a deep mend. Moving breaks it off.');
    case 'ward':
      return t('A shield takes the harm of the next blows for %@ s.', decimal(effectSeconds('warded', 1)));
    case 'dream-bolt':
      return t('Send a bolt of dream that never misses.');
    case 'weaken':
      return t('It strikes %@%% softer.', wholeNumber(100 * (1 - (effect('weakened').damageDealt ?? 1))));
    case 'bind':
      return t('Hold it where it stands. It still strikes whoever is in reach.');
    case 'strike':
    case 'guard':
    case 'balance-recovery':
    case 'toughening':
    case 'challenge':
    case 'follow-through':
    case 'keen-eye':
    case 'momentum':
    case 'true-aim':
    case 'depth':
    case 'healer-spirit-deepening':
    case 'drawing-back':
    case 'drawn-breath':
    case 'giving-hands':
    case 'calm':
    case 'welling-light':
    case 'gathered-dreams':
    case 'listening':
    case 'sense-the-fallen':
    case 'mystic-spirit-deepening':
    case 'veil':
    case 'no-escape':
    case 'broad-wall':
    case 'carrying-voice':
    case 'sure-step':
    case 'dig-in':
    case 'riposte':
    case 'stand-between':
    case 'last-stand':
    case 'rousing-wall':
    case 'alternating-hands':
    case 'running-start':
    case 'whirling-cleave':
    case 'single-minded':
    case 'unbroken':
    case 'sidestep':
    case 'heat-of-battle':
    case 'borrowed-time':
    case 'finishing-blows':
    case 'far-light':
    case 'afterglow':
    case 'unhurried':
    case 'swift-light':
    case 'overflow':
    case 'swift-return':
    case 'full-moon':
    case 'pool-of-light':
    case 'wide-moonlight':
    case 'rising-moon':
    case 'shining-arc':
    case 'silver-skin':
    case 'strength-in-need':
    case 'renewing-blows':
    case 'moonflare':
    case 'last-light':
    case 'heavy-moon':
    case 'unseen-hand':
    case 'wandering-dark':
    case 'split-bolt':
    case 'cold-grasp':
    case 'gift-of-the-dark':
    case 'shared-secret':
    case 'long-night':
    case 'sudden-night':
    case 'shared-ward':
    case 'parting-grip':
    case 'giving-shade':
    case 'defiant-shade':
    case 'leaping-shade':
    case 'last-farewell':
    case 'in-your-place':
    case 'one-mind':
      return undefined;
  }
}

/**
 * What an ability a path gives does, as its slot's tip says it; `undefined` for one a talent teaches,
 * which its talent says (`talentSays`, `heldRankLine`). A path's ability has no ranks.
 */
export function pathAbilitySays(abilityId: AbilityId): string | undefined {
  switch (abilityId) {
    case 'shield-wall':
      return t(
        'Everyone it covers takes %1$@%% less harm for %2$@ s.',
        wholeNumber(100 * (1 - (effect('shield-walled').damageTaken ?? 1))),
        decimal(effectSeconds('shield-walled', 1)),
      );
    case 'flurry':
      return t('Both hands swing a ninth faster for %@ s.', decimal(effectSeconds('flurrying', 1)));
    case 'shared-light': {
      const does = ABILITIES['shared-light'].does;
      return t('Mend your target and the two most hurt within %1$@ m of them, %2$@ Health each.', decimal(does.meters), wholeNumber(does.amount));
    }
    case 'moonstrike':
      return t('One blow for 2.3 times the harm, which mends the most hurt dreamer near you by all of it.');
    case 'creeping-dark':
      return t(
        'It takes %1$@ harm over %2$@ s.',
        wholeNumber(effectHarmPerSecond('creeping-dark') * effectSeconds('creeping-dark', 1)),
        decimal(effectSeconds('creeping-dark', 1)),
      );
    case 'call-shade':
      return t('A Shade with %@%% of your Health fights at your side. Nightmares turn on it.', wholeNumber(100 * PATHS.shade.healthShare));
    case 'recall-shade':
      return t('It lets go of every nightmare and comes back to your side until you strike again.');
    case 'cleave':
    case 'challenge':
    case 'brace':
    case 'lunge':
    case 'rally':
    case 'deep-mend':
    case 'renewal':
    case 'radiance':
    case 'calm':
    case 'ward':
    case 'weaken':
    case 'bind':
    case 'dream-bolt':
    case 'veil':
      return undefined;
  }
}

/** How the path plays, under its name where a dreamer chooses it. */
export function pathLine(spec: Spec): string {
  switch (spec) {
    case 'fighter-tank':
      return t('Stand in front with a shield. Nightmares stay on you, and the dreamers behind you take less harm.');
    case 'fighter-blades':
      return t('Fight with a weapon in each hand. Nothing falls faster, and nothing shields you.');
    case 'healer-mender':
      return t('Keep everyone standing from further back. No one mends more, and no one swings less.');
    case 'healer-warden':
      return t('Strike with a weapon while the Moonstone glows in your other hand. Every hit mends someone.');
    case 'mystic-shadow':
      return t('Lay a slow dark on nightmares and let it work unseen. Others wonder why they falter.');
    case 'mystic-summoner':
      return t('Call a Shade out of your own dream. It walks with you, fights what you fight, and takes the blows.');
  }
}

/** What the path's passive does, which holds while the path is in use; `undefined` for a path whose pieces are both abilities. */
export function pathPassiveSays(spec: Spec): string | undefined {
  switch (spec) {
    case 'fighter-tank':
      return t('While you hold a shield, nightmares mind you twice as much, and you take %@%% less harm.', wholeNumber(100 * (1 - PATHS.standFast.harmTaken)));
    case 'fighter-blades':
      return t('A weapon in your off hand swings between the swings of the other, for about a third of its harm. Each swing costs Balance.');
    case 'healer-mender':
      return t('Mend, Deep Mend, and Renewal give a fifth more to a dreamer below half Health.');
    case 'healer-warden':
      return t(
        'Each swing that lands mends the most hurt dreamer within %1$@ m, you included, by %2$@%% of its harm.',
        decimal(PATHS.moonlitEdge.meters),
        wholeNumber(100 * PATHS.moonlitEdge.share),
      );
    case 'mystic-shadow':
      return t('Dream-Bolt harms a nightmare under your Creeping Dark 2.6 times as much.');
    case 'mystic-summoner':
      return undefined;
  }
}

/** What the people's trait does. */
export function peopleTraitSays(people: People): string {
  switch (people) {
    case 'vigils':
      return t('When you give up and wake at the inn, you wake with half of each pool instead of a quarter.');
    case 'lumina':
      return t(
        'Other dreamers within %@ m of you get Health back a quarter faster while no nightmare fights them.',
        decimal(PEOPLE_TRAIT_RULES.sharedWarmth.meters),
      );
    case 'umbrae':
      return t('Nightmares notice you from %@ m less far away.', decimal(PEOPLE_TRAIT_RULES.lightStepMeters));
    case 'sopors':
      return t('Out of a fight, your Health comes back half again as fast.');
  }
}

/** What the held rank of an ability's talent does, said whole, as its slot's tip says it: an ability's ranks each change one number. */
export function heldRankLine(talentId: TalentId, rank: number): string {
  return rankLinesOf(talentId, true)[Math.max(1, rank) - 1]!;
}

/** What each rank of the talent does, from the first. A talent of one rank has one line, which says the whole of it. */
export function talentRankLines(talentId: TalentId): string[] {
  return rankLinesOf(talentId, false);
}

/**
 * What each rank of the talent does: the first said whole and each after it by what that rank
 * brings, or with `whole` each said whole, as the first is.
 */
function rankLinesOf(talentId: TalentId, whole: boolean): string[] {
  /** Each rank's line from its first: `first` and `next` say the rank's number, `value`. */
  const rankLines = (value: (rank: number) => number, first: (value: string) => string, next: (value: string) => string): string[] =>
    Array.from({ length: talent(talentId).maxRank }, (_, index) => (index === 0 || whole ? first : next)(wholeNumber(value(index + 1))));
  /** Each rank's line as `rankLines` says it, for a number that need not be whole, such as seconds or meters. */
  const decimalRankLines = (value: (rank: number) => number, first: (value: string) => string, next: (value: string) => string): string[] =>
    Array.from({ length: talent(talentId).maxRank }, (_, index) => (index === 0 || whole ? first : next)(decimal(value(index + 1))));
  /** The seconds an ability's effect holds at each rank. */
  const effectRankLines = (held: Parameters<typeof effectSeconds>[0], first: (value: string) => string, next: (value: string) => string): string[] =>
    rankLines((rank) => effectSeconds(held, rank), first, next);
  switch (talentId) {
    case 'strike':
      return rankLines(
        (rank) => rank * COMBAT.damagePerStrikeRank,
        (v) => t('Your swings do %@ more damage a second.', v),
        (v) => t('%@ more.', v),
      );
    case 'guard':
      return rankLines(
        (rank) => rank * COMBAT.guardPerGuardRank * COMBAT.hitChancePerGuard * 100,
        (v) => t('Nightmares miss you %@ times more in 100.', v),
        (v) => t('%@ times more.', v),
      );
    case 'balance-recovery':
      return [t('Balance comes back a quarter faster, so you stumble less.'), t('Half again as fast.'), t('Three quarters faster.')];
    case 'toughening':
      return rankLines(
        (rank) => rank * COMBAT.healthPerTougheningRank,
        (v) => t('%@ more Health.', v),
        (v) => t('%@ more.', v),
      );
    case 'lunge':
      return rankLines(
        (rank) => scaled(ability('lunge').cooldownSeconds, rank),
        (v) => t('Ready again after %@ s.', v),
        (v) => t('After %@ s.', v),
      );
    case 'brace':
      return effectRankLines(
        'braced',
        (v) => t('Holds for %@ s.', v),
        (v) => t('%@ s.', v),
      );
    case 'rally':
      return rankLines(
        (rank) => deedAmount('rally', rank),
        (v) => t('Gives %@ Balance.', v),
        (v) => t('%@.', v),
      );
    case 'cleave':
      return Array.from({ length: talent(talentId).maxRank }, (_, index) => {
        const share = decimal(deedAmount('cleave', index + 1));
        return index === 0 || whole ? t('For %@ times a swing.', share) : t('%@ times.', share);
      });
    case 'challenge':
      return [t('Turn every nightmare near you on yourself for %@ s.', decimal(effectSeconds('challenged', 1)))];
    case 'follow-through':
      return rankLines(
        (rank) => rank * COMBAT.swingSpeedPerFollowThroughRank,
        (v) => t('The pause between swings is %@%% shorter.', v),
        (v) => t('%@%% shorter.', v),
      );
    case 'keen-eye':
      return rankLines(
        (rank) => rank * COMBAT.critPerKeenEyeRank,
        (v) => t('%@ in 100 more of your swings and strikes are critical.', v),
        (v) => t('%@ in 100 more.', v),
      );
    case 'momentum':
      return [t('Driving off a nightmare gives back %@ Spirit.', String(COMBAT.momentumSpirit)), t('It also readies %@ at once.', talentName('lunge'))];
    case 'true-aim':
      return [t('After a miss, your next swing always lands.'), t('That swing also costs no Balance, so it never stumbles.')];
    case 'touch':
      return rankLines(
        (rank) => scaled(COMBAT.mend.reach, rank),
        (v) => t('Mend from %@ m away.', v),
        (v) => t('From %@ m.', v),
      );
    case 'depth':
      return rankLines(
        (rank) => rank * COMBAT.mend.healthPerDepthRank,
        (v) => t('Each touch mends %@ more.', v),
        (v) => t('%@ more.', v),
      );
    case 'renewal':
      return rankLines(
        (rank) => scaledOr(effect('renewing').healthPerSecond, rank, 0) * effectSeconds('renewing', rank),
        (v) => t('%@ Health in all.', v),
        (v) => t('%@ in all.', v),
      );
    case 'healer-spirit-deepening':
    case 'mystic-spirit-deepening':
      return rankLines(
        (rank) => rank * COMBAT.spiritPerDeepeningRank,
        (v) => t('%@ more Spirit.', v),
        (v) => t('%@ more.', v),
      );
    case 'drawing-back':
      return [t('Turn on Mend at a fallen dreamer and stay beside them to raise them.')];
    case 'radiance':
      return rankLines(
        (rank) => deedAmount('radiance', rank),
        (v) => t('%@ Health each.', v),
        (v) => t('%@ each.', v),
      );
    case 'drawn-breath':
      return rankLines(
        (rank) => rank * COMBAT.spiritPerDrawnBreathRank,
        (v) => t('Each swing that lands gives back %@ Spirit.', v),
        (v) => t('%@ Spirit.', v),
      );
    case 'giving-hands':
      return rankLines(
        (rank) => rank * COMBAT.healthPerGivingHandsRank,
        (v) => t('Mending another dreamer mends you %@ with every touch.', v),
        (v) => t('%@ with every touch.', v),
      );
    case 'deep-mend':
      return Array.from({ length: talent(talentId).maxRank }, (_, index) => {
        const health = wholeNumber(deedAmount('deep-mend', index + 1));
        const seconds = decimal(scaledOr(ability('deep-mend').channelSeconds, index + 1, 0));
        return index === 0 || whole ? t('%1$@ Health after %2$@ s.', health, seconds) : t('%1$@ after %2$@ s.', health, seconds);
      });
    case 'calm':
      return [t('Nightmares forget half their anger at you, and you stir them half as much for %@ s.', decimal(effectSeconds('calmed', 1)))];
    case 'welling-light':
      return rankLines(
        (rank) => rank * COMBAT.critPerWellingLightRank,
        (v) => t('%@ in 100 more of your mends are critical.', v),
        (v) => t('%@ in 100 more.', v),
      );
    case 'ward':
      return rankLines(
        (rank) => scaledOr(effect('warded').absorb, rank, 0),
        (v) => t('Holds %@ harm.', v),
        (v) => t('%@ harm.', v),
      );
    case 'dream-bolt':
      return rankLines(
        (rank) => deedAmount('dream-bolt', rank),
        (v) => t('%@ harm.', v),
        (v) => t('%@ harm.', v),
      );
    case 'gathered-dreams':
      return rankLines(
        (rank) => rank * COMBAT.spiritPerGatheredDreamsRank,
        (v) => t('Each Dream-Bolt gives back %@ Spirit as it lands.', v),
        (v) => t('%@ Spirit.', v),
      );
    case 'listening':
      return [
        t('Stand still for %@ s in a fight, and Spirit comes back twice as fast until you move.', decimal(COMBAT.listeningStillSeconds)),
        t('Three times as fast.'),
      ];
    case 'weaken':
      return effectRankLines(
        'weakened',
        (v) => t('For %@ s.', v),
        (v) => t('For %@ s.', v),
      );
    case 'bind':
      return effectRankLines(
        'bound',
        (v) => t('For %@ s.', v),
        (v) => t('For %@ s.', v),
      );
    case 'sense-the-fallen':
      return [t('Always see which way each fallen dreamer lies, however far off.')];
    case 'veil':
      return [t('Hide everyone near you for %@ s. The nightmares forget you were there.', decimal(effectSeconds('veiled', 1)))];
    case 'no-escape':
      return rankLines(
        (rank) => rank * COMBAT.critPerNoEscapeRank,
        (v) => t('%1$@ is critical %2$@ times more in 100 at a bound nightmare.', talentName('dream-bolt'), v),
        (v) => t('%@ times more.', v),
      );
    case 'broad-wall':
      return Array.from({ length: talent(talentId).maxRank }, (_, index) => {
        // Shield Wall's own reach, center to center, as its slot says it.
        const meters = decimal(ability('shield-wall').range + 2 * SOMNIO_CONSTANTS.playerRadius + (index + 1) * PATHS.broadWallMetersPerRank);
        if (index === 0) return t('Shield Wall reaches %@ m, as far as a Mystic stands.', meters);
        return whole ? t('Shield Wall reaches %@ m.', meters) : t('%@ m.', meters);
      });
    case 'carrying-voice':
      return rankLines(
        (rank) => ability('challenge').range + rank * PATHS.carryingVoiceMetersPerRank,
        (v) => t('Challenge reaches %@ m.', v),
        (v) => t('%@ m.', v),
      );
    case 'sure-step':
      return [t('You move at full speed while you Brace.')];
    case 'dig-in':
      return [t('While you Brace, each blow you take gives you %@ Spirit.', wholeNumber(PATHS.digInSpirit))];
    case 'riposte':
      return [t('When a nightmare misses you, your next swing comes at once.'), t('It also costs no Balance, so it never stumbles.')];
    case 'stand-between':
      return [t('You take a fifth of the harm done to dreamers within %@ m in their place.', decimal(PATHS.standBetween.meters)), t('Two fifths.')];
    case 'last-stand':
      return [t('A blow that would fell you leaves you 1 Health and raises Shield Wall. Once every %@ minutes.', wholeNumber(PATHS.lastStandSeconds / 60))];
    case 'rousing-wall':
      return [t('Shield Wall gives %@ Balance to everyone it covers.', wholeNumber(PATHS.rousingWallBalance))];
    case 'alternating-hands':
      return [t('After your main hand lands, the off-hand swing costs half its Balance.'), t('It costs none.')];
    case 'running-start':
      return decimalRankLines(
        (rank) => scaled(PATHS.runningStartSeconds, rank),
        (v) => t('A Lunge starts a Flurry for %@ s as you arrive.', v),
        (v) => t('For %@ s.', v),
      );
    case 'whirling-cleave':
      return [t('Cleave strikes with both hands, one after the other.')];
    case 'single-minded':
      return [
        t(
          'Each hit in a row on the same nightmare lands %1$@ harder, up to %2$@. A miss or another target starts it over.',
          wholeNumber(PATHS.singleMinded.perHit),
          wholeNumber(PATHS.singleMinded.most),
        ),
      ];
    case 'unbroken':
      return decimalRankLines(
        (rank) => scaled(PATHS.unbrokenSeconds, rank),
        (v) => t('Each nightmare driven off in a Flurry makes it last %@ s longer.', v),
        (v) => t('%@ s longer.', v),
      );
    case 'sidestep':
      return [t('The first strike at you after a Lunge misses.'), t('The first two miss.')];
    case 'heat-of-battle':
      return [t('In a %1$@, your swings and strikes are critical %2$@ times more in 100.', t(abilityLabelKey('flurry')), wholeNumber(PATHS.heatOfBattleCrit))];
    case 'borrowed-time':
      return [t('Swings in a Flurry cost no Balance and never stumble. For %@ s after it, none comes back.', decimal(effectSeconds('borrowed-time', 1)))];
    case 'finishing-blows':
      return [t('Against a nightmare below a fifth of its health, both hands swing together and always land.')];
    case 'far-light':
      return decimalRankLines(
        (rank) => rank * PATHS.farLightMetersPerRank,
        (v) => t('Mend and every mending ability reach %@ m further.', v),
        (v) => t('%@ m further.', v),
      );
    case 'afterglow':
      return decimalRankLines(
        (rank) => scaled(PATHS.afterglowSeconds, rank),
        (v) => t('Shared Light and Deep Mend leave a Renewal behind for %@ s.', v),
        (v) => t('For %@ s.', v),
      );
    case 'unhurried':
      return [t('You can walk while you pour out a Deep Mend.')];
    case 'swift-light':
      return [t('Deep Mend lands at once on a dreamer below a third of their Health. Once every %@ s.', decimal(PATHS.swiftLight.seconds))];
    case 'overflow':
      return Array.from({ length: talent(talentId).maxRank }, (_, index) => {
        const most = wholeNumber(effectAbsorb('overflow', index + 1));
        return index === 0 || whole
          ? t('Mending past full Health becomes a shield of up to %1$@ for %2$@ s.', most, decimal(effectSeconds('overflow', index + 1)))
          : t('Up to %@.', most);
      });
    case 'swift-return':
      return [t('You raise the fallen from %@ m away.', decimal(PATHS.swiftReturn.meters)), t('They stand up with half their Health.')];
    case 'full-moon':
      return [t('Shared Light mends every dreamer within %@ m of your target.', decimal(PATHS.fullMoonMeters))];
    case 'pool-of-light':
      return [t('Shared Light leaves a light on the ground for %@ s that mends whoever stands in it.', decimal(PATHS.poolOfLight.seconds))];
    case 'wide-moonlight':
      return [t('Moonlit Edge also mends a second dreamer, half as much.'), t('And a third.')];
    case 'rising-moon':
      return decimalRankLines(
        (rank) => scaled(PATHS.risingMoonSeconds, rank),
        (v) => t('Each swing that lands readies Moonstrike %@ s sooner.', v),
        (v) => t('%@ s sooner.', v),
      );
    case 'shining-arc':
      return [t('Moonstrike hits every nightmare in front of you.')];
    case 'silver-skin':
      return [t('What Moonstrike mends past full Health becomes a shield of up to %@.', wholeNumber(PATHS.silverSkinShield))];
    case 'strength-in-need':
      return Array.from({ length: talent(talentId).maxRank }, (_, index) => {
        const percent = wholeNumber(100 * scaled(PATHS.strengthInNeed.faster, index + 1));
        return index === 0 || whole
          ? t('While a dreamer within %1$@ m is below half Health, your swings come %2$@%% faster.', decimal(PATHS.strengthInNeed.meters), percent)
          : t('%@%% faster.', percent);
      });
    case 'renewing-blows':
      return [
        t('Each swing that lands makes your Renewals within %@ m last half a second longer.', decimal(PATHS.renewingBlows.meters)),
        t('A whole second longer.'),
      ];
    case 'moonflare':
      return [t('A critical %@ also makes its mend critical.', t(abilityLabelKey('moonstrike')))];
    case 'last-light':
      return [
        t(
          'When a dreamer within %1$@ m falls below a quarter of their Health, Moonstrike is ready at once. Once every %2$@ s.',
          decimal(PATHS.lastLight.meters),
          decimal(PATHS.lastLight.seconds),
        ),
      ];
    case 'heavy-moon':
      return [t('After three swings in a row that land, your next Moonstrike costs no Spirit.')];
    case 'unseen-hand':
      return [t('Creeping Dark stirs half as much anger at you.'), t('It stirs none.')];
    case 'wandering-dark':
      return [
        t('When its nightmare is driven off, Creeping Dark moves on to the nearest one within %@ m for the time left.', decimal(PATHS.wanderingDarkMeters)),
        t('To the nearest two.'),
      ];
    case 'split-bolt':
      return [t('Dream-Bolt also hits a second nightmare under your Creeping Dark, for half.')];
    case 'cold-grasp':
      return [t('Dream-Bolt slows a nightmare under your Creeping Dark to a walk for %@ s.', decimal(effectSeconds('cold-grasp', 1)))];
    case 'gift-of-the-dark':
      return decimalRankLines(
        (rank) => scaled(PATHS.giftOfTheDarkSeconds, rank),
        (v) => t('Each Creeping Dark gives you 1 Spirit every %@ s.', v),
        (v) => t('Every %@ s.', v),
      );
    case 'shared-secret':
      return rankLines(
        (rank) => rank * PATHS.sharedSecretSpiritPerRank,
        (v) => t('Dreamers who hit a nightmare under your Creeping Dark get %@ Spirit back with each hit.', v),
        (v) => t('%@ Spirit.', v),
      );
    case 'long-night':
      return [t('Dream-Bolt starts Creeping Dark over on the nightmare it hits.')];
    case 'sudden-night':
      return [t('Weaken brings down all the harm your Creeping Dark has left at once.')];
    case 'shared-ward':
      return [t('A Ward on yourself also shields your Shade for half of what it holds.'), t('For all of it.')];
    case 'parting-grip':
      return decimalRankLines(
        (rank) => scaled(PATHS.partingGripSeconds, rank),
        (v) => t('When you recall your Shade, the nightmares fighting it stay where they stand for %@ s.', v),
        (v) => t('For %@ s.', v),
      );
    case 'giving-shade':
      return [t('Each strike your Shade lands gives you %@ Spirit.', wholeNumber(PATHS.givingShadeSpirit))];
    case 'defiant-shade':
      return [t('Your Shade stirs twice the anger, so nightmares stay on it.')];
    case 'leaping-shade':
      return decimalRankLines(
        (rank) => scaled(PATHS.leapingShadeMeters, rank),
        (v) => t('Your Shade leaps to your target from up to %@ m away.', v),
        (v) => t('From up to %@ m.', v),
      );
    case 'last-farewell':
      return decimalRankLines(
        (rank) => scaled(PATHS.lastFarewell.seconds, rank),
        (v) => t('When your Shade falls, every nightmare within %1$@ m is Weakened for %2$@ s.', decimal(PATHS.lastFarewell.meters), v),
        (v) => t('For %@ s.', v),
      );
    case 'in-your-place':
      return [t('A blow that would fell you fells your Shade instead, if it stands within %@ m.', decimal(PATHS.inYourPlaceMeters))];
    case 'one-mind':
      return [t('When your Dream-Bolt hits the nightmare your Shade is fighting, the Shade strikes at once.')];
  }
}

/** What an ability's deed amounts to at the rank: a strike's share of a swing, a heal's health, harm, or Balance given back. */
function deedAmount(abilityId: 'cleave' | 'rally' | 'radiance' | 'deep-mend' | 'dream-bolt', rank: number): number {
  const does = ability(abilityId).does;
  switch (does.kind) {
    case 'strike':
      return scaled(does.damageShare, rank);
    case 'steady':
      return scaled(does.balance, rank);
    case 'heal':
      return scaled(does.amount, rank);
    case 'harm':
      return scaled(does.damage, rank);
    case 'effect':
    case 'leap':
    case 'calm':
    case 'sharedHeal':
    case 'mendingBlow':
    case 'callShade':
    case 'recallShade':
      return 0;
  }
}

/** Who an ability lands on and how far it reaches, from its aim: beyond contact, or center to center round the caster for dreamers. */
export function abilityReach(used: Ability): string {
  const meters = decimal(used.range);
  switch (used.aim) {
    case 'enemy':
      // An ability that reaches no further than a swing reaches its nightmare in touch.
      return used.range === COMBAT.reachSlack ? t('The nightmare you target, in reach') : t('The nightmare you target, up to %@ m away', meters);
    case 'ally':
      return t('The dreamer you target, up to %@ m away, or yourself', meters);
    case 'self':
      return t('Yourself');
    case 'area':
      if (used.does.kind === 'strike') return t('Nightmares in reach, in front of you');
      if (used.among === 'nightmare') return t('Nightmares up to %@ m around you', meters);
      // Every dreamer's body is the same size, so the reach beyond contact reads as one distance center to center: the range and two bodies' radii.
      return t('You and dreamers up to %@ m around you', decimal(used.range + 2 * SOMNIO_CONSTANTS.playerRadius));
  }
}

/** "3 points to spend", or "1 point to spend". */
export function pointsToSpendLine(points: number): string {
  return points === 1 ? t('1 point to spend') : t('%@ points to spend', String(points));
}

/** A role's name in the reader's language. */
export function roleName(role: Role): string {
  return t(roleLabelKey(role));
}

/** A path's name in the reader's language. */
export function pathName(spec: Spec): string {
  return t(SPEC_GRANTS[spec].labelKey);
}
