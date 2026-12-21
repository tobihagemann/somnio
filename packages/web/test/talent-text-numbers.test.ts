import { ABILITIES, COMBAT, PATHS, PEOPLE_TRAIT_RULES, scaled, talent } from '@somnio/core';
import { describe, expect, it } from 'vitest';
import { pathAbilitySays, pathPassiveSays, peopleTraitSays, talentRankLines } from '../src/ui/talentText';

/**
 * The tips that say a number in words ("a third", "2.3 times", "three swings"), which no `%@` reads
 * from its rule. Each is pinned to the constant it describes, so retuning the constant fails here
 * until the wording is retuned with it.
 */
describe('a tip that says its number in words', () => {
  it.each([
    ['Moonstrike', () => pathAbilitySays('moonstrike'), '2.3 times the harm', ABILITIES.moonstrike.does.damageShare, 2.3],
    ['Second Blade', () => pathPassiveSays('fighter-blades'), 'about a third of its harm', Math.round(1 / PATHS.offHandDamageShare), 3],
    ['Mercy, how much more', () => pathPassiveSays('healer-mender'), 'a fifth more', PATHS.mercy.heal, 1.2],
    ['Mercy, below what', () => pathPassiveSays('healer-mender'), 'below half Health', PATHS.mercy.below, 0.5],
    ['Nightfall', () => pathPassiveSays('mystic-shadow'), '2.6 times as much', PATHS.nightfallHarm, 2.6],
    ['Half Awake', () => peopleTraitSays('vigils'), 'half of each pool', PEOPLE_TRAIT_RULES.halfAwakeShare, 0.5],
    ['Half Awake, the others', () => peopleTraitSays('vigils'), 'instead of a quarter', COMBAT.weakenedFraction, 0.25],
    ['Shared Warmth', () => peopleTraitSays('lumina'), 'a quarter faster', PEOPLE_TRAIT_RULES.sharedWarmth.share, 0.25],
    ['Long Breath', () => peopleTraitSays('sopors'), 'half again as fast', PEOPLE_TRAIT_RULES.longBreathShare, 0.5],
    ['Balance Recovery, rank 1', () => talentRankLines('balance-recovery')[0], 'a quarter faster', COMBAT.balanceRecoveryPerRank, 25],
    ['Balance Recovery, rank 2', () => talentRankLines('balance-recovery')[1], 'Half again', 2 * COMBAT.balanceRecoveryPerRank, 50],
    ['Balance Recovery, rank 3', () => talentRankLines('balance-recovery')[2], 'Three quarters', 3 * COMBAT.balanceRecoveryPerRank, 75],
    ['Stand Between, rank 1', () => talentRankLines('stand-between')[0], 'a fifth of the harm', PATHS.standBetween.sharePerRank, 0.2],
    ['Stand Between, rank 2', () => talentRankLines('stand-between')[1], 'Two fifths', 2 * PATHS.standBetween.sharePerRank, 0.4],
    ['Finishing Blows', () => talentRankLines('finishing-blows')[0], 'below a fifth', PATHS.finishingBlowsBelow, 0.2],
    ['Swift Light', () => talentRankLines('swift-light')[0], 'below a third', PATHS.swiftLight.below, 1 / 3],
    ['Swift Return', () => talentRankLines('swift-return')[1], 'half their Health', PATHS.swiftReturn.healthFraction, 0.5],
    ['Wide Moonlight', () => talentRankLines('wide-moonlight')[0], 'half as much', PATHS.wideMoonlightShare, 0.5],
    ['Wide Moonlight, its ranks', () => talentRankLines('wide-moonlight')[1], 'And a third', talent('wide-moonlight').maxRank, 2],
    ['Strength in Need', () => talentRankLines('strength-in-need')[0], 'below half Health', PATHS.strengthInNeed.below, 0.5],
    ['Renewing Blows, rank 1', () => talentRankLines('renewing-blows')[0], 'half a second longer', scaled(PATHS.renewingBlows.seconds, 1), 0.5],
    ['Renewing Blows, rank 2', () => talentRankLines('renewing-blows')[1], 'A whole second longer', scaled(PATHS.renewingBlows.seconds, 2), 1],
    ['Last Light', () => talentRankLines('last-light')[0], 'below a quarter', PATHS.lastLight.below, 0.25],
    ['Heavy Moon', () => talentRankLines('heavy-moon')[0], 'three swings', PATHS.heavyMoonSwings, 3],
    ['Unseen Hand, rank 1', () => talentRankLines('unseen-hand')[0], 'half as much anger', PATHS.unseenHandThreat.atRank1, 0.5],
    ['Unseen Hand, rank 2', () => talentRankLines('unseen-hand')[1], 'It stirs none', PATHS.unseenHandThreat.atRank1 + PATHS.unseenHandThreat.perRank, 0],
    ['Split Bolt', () => talentRankLines('split-bolt')[0], 'for half', PATHS.splitBoltShare, 0.5],
    ['Shared Ward, rank 1', () => talentRankLines('shared-ward')[0], 'half of what it holds', scaled(PATHS.sharedWardShare, 1), 0.5],
    ['Shared Ward, rank 2', () => talentRankLines('shared-ward')[1], 'For all of it', scaled(PATHS.sharedWardShare, 2), 1],
  ] as const)('%s', (_name, line, words, value, said) => {
    expect(line()).toContain(words);
    expect(value).toBeCloseTo(said, 10);
  });
});
