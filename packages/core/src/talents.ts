import { ROLES } from '@somnio/protocol';
import type { Role, Spec } from '@somnio/protocol';
import type { AbilityId } from './abilities.ts';

/**
 * What a dreamer grows into by their levels: each role's tree of talents, which every path of the
 * role shares, bought with the points the levels give (`roleTreePoints`). A tree is rows of
 * talents: a row opens once the tree holds the points it asks, a talent may need another of its own
 * tree at a rank, and an either-or holds two talents of which a dreamer takes one. The numbers each
 * rank changes are with the rules they change, `COMBAT`'s and the abilities'.
 */

/** A tree talents stand in: a role's, which both its paths share, or a path's own (`SPECS`). */
export type TalentTree = Role | Spec;

export interface Talent {
  tree: TalentTree;
  /** The catalog key of the talent's display name. */
  labelKey: string;
  maxRank: number;
  /** The points spent in its tree before its row opens. */
  opensAfter: number;
  /** The rank of another talent of its own tree to hold before it can be taken. */
  needs?: { talentId: string; rank: number };
  /** The either-or it stands in: of the two talents naming it, a dreamer takes one, and the other stays shut until a reset. */
  choice?: string;
  /** The ability its first rank teaches, which its further ranks deepen. */
  ability?: AbilityId;
  /**
   * The talent of the role's tree it deepens, an ability's or another, so that it does nothing until
   * the dreamer holds that talent. A path's talent may deepen a talent of its role's tree.
   */
  deepens?: string;
}

/**
 * The talents, by id, each tree's in its rows' order. An id is persisted and travels the wire, so it
 * is kebab-case like a record id.
 */
export const TALENTS = {
  strike: { tree: 'fighter', labelKey: 'Strike', maxRank: 5, opensAfter: 0 },
  guard: { tree: 'fighter', labelKey: 'Guard', maxRank: 3, opensAfter: 0 },
  'balance-recovery': { tree: 'fighter', labelKey: 'Balance Recovery', maxRank: 3, opensAfter: 0 },
  toughening: { tree: 'fighter', labelKey: 'Toughening', maxRank: 3, opensAfter: 0 },
  lunge: { tree: 'fighter', labelKey: 'Lunge', maxRank: 3, opensAfter: 2, needs: { talentId: 'strike', rank: 2 }, ability: 'lunge' },
  brace: { tree: 'fighter', labelKey: 'Brace', maxRank: 3, opensAfter: 2, needs: { talentId: 'guard', rank: 1 }, ability: 'brace' },
  rally: { tree: 'fighter', labelKey: 'Rally', maxRank: 3, opensAfter: 2, needs: { talentId: 'balance-recovery', rank: 1 }, ability: 'rally' },
  cleave: { tree: 'fighter', labelKey: 'Cleave', maxRank: 3, opensAfter: 2, ability: 'cleave' },
  challenge: { tree: 'fighter', labelKey: 'Challenge', maxRank: 1, opensAfter: 4, needs: { talentId: 'brace', rank: 1 }, ability: 'challenge' },
  'follow-through': { tree: 'fighter', labelKey: 'Follow-Through', maxRank: 3, opensAfter: 4, needs: { talentId: 'cleave', rank: 1 } },
  'keen-eye': { tree: 'fighter', labelKey: 'Keen Eye', maxRank: 3, opensAfter: 4 },
  momentum: { tree: 'fighter', labelKey: 'Momentum', maxRank: 2, opensAfter: 6, choice: 'momentum-or-true-aim' },
  'true-aim': { tree: 'fighter', labelKey: 'True Aim', maxRank: 2, opensAfter: 6, choice: 'momentum-or-true-aim' },
  touch: { tree: 'healer', labelKey: 'Touch', maxRank: 3, opensAfter: 0 },
  depth: { tree: 'healer', labelKey: 'Depth', maxRank: 5, opensAfter: 0 },
  renewal: { tree: 'healer', labelKey: 'Renewal', maxRank: 3, opensAfter: 0, ability: 'renewal' },
  'healer-spirit-deepening': { tree: 'healer', labelKey: 'Spirit Deepening', maxRank: 3, opensAfter: 0 },
  'drawing-back': { tree: 'healer', labelKey: 'Drawing Back', maxRank: 1, opensAfter: 2, needs: { talentId: 'touch', rank: 2 } },
  radiance: { tree: 'healer', labelKey: 'Radiance', maxRank: 3, opensAfter: 2, needs: { talentId: 'depth', rank: 1 }, ability: 'radiance' },
  'drawn-breath': { tree: 'healer', labelKey: 'Drawn Breath', maxRank: 2, opensAfter: 2, choice: 'drawn-breath-or-giving-hands' },
  'giving-hands': { tree: 'healer', labelKey: 'Giving Hands', maxRank: 2, opensAfter: 2, choice: 'drawn-breath-or-giving-hands' },
  'deep-mend': { tree: 'healer', labelKey: 'Deep Mend', maxRank: 3, opensAfter: 4, ability: 'deep-mend' },
  calm: { tree: 'healer', labelKey: 'Calm', maxRank: 1, opensAfter: 4, ability: 'calm' },
  'welling-light': { tree: 'healer', labelKey: 'Welling Light', maxRank: 3, opensAfter: 4 },
  ward: { tree: 'mystic', labelKey: 'Ward', maxRank: 3, opensAfter: 0, ability: 'ward' },
  'dream-bolt': { tree: 'mystic', labelKey: 'Dream-Bolt', maxRank: 3, opensAfter: 0, ability: 'dream-bolt' },
  'gathered-dreams': {
    tree: 'mystic',
    labelKey: 'Gathered Dreams',
    maxRank: 2,
    opensAfter: 0,
    choice: 'gathered-dreams-or-listening',
    deepens: 'dream-bolt',
  },
  listening: { tree: 'mystic', labelKey: 'Listening', maxRank: 2, opensAfter: 0, choice: 'gathered-dreams-or-listening' },
  weaken: { tree: 'mystic', labelKey: 'Weaken', maxRank: 3, opensAfter: 2, ability: 'weaken' },
  'sense-the-fallen': { tree: 'mystic', labelKey: 'Sense the Fallen', maxRank: 1, opensAfter: 2 },
  'mystic-spirit-deepening': { tree: 'mystic', labelKey: 'Spirit Deepening', maxRank: 3, opensAfter: 2 },
  bind: { tree: 'mystic', labelKey: 'Bind', maxRank: 3, opensAfter: 4, needs: { talentId: 'weaken', rank: 1 }, ability: 'bind' },
  veil: { tree: 'mystic', labelKey: 'Veil', maxRank: 1, opensAfter: 4, needs: { talentId: 'bind', rank: 1 }, ability: 'veil' },
  'no-escape': { tree: 'mystic', labelKey: 'No Escape', maxRank: 2, opensAfter: 6, needs: { talentId: 'bind', rank: 1 }, deepens: 'dream-bolt' },
  'broad-wall': { tree: 'fighter-tank', labelKey: 'Broad Wall', maxRank: 2, opensAfter: 0 },
  'carrying-voice': { tree: 'fighter-tank', labelKey: 'Carrying Voice', maxRank: 2, opensAfter: 0, deepens: 'challenge' },
  'sure-step': { tree: 'fighter-tank', labelKey: 'Sure Step', maxRank: 1, opensAfter: 2, choice: 'sure-step-or-dig-in', deepens: 'brace' },
  'dig-in': { tree: 'fighter-tank', labelKey: 'Dig In', maxRank: 1, opensAfter: 2, choice: 'sure-step-or-dig-in', deepens: 'brace' },
  riposte: { tree: 'fighter-tank', labelKey: 'Riposte', maxRank: 2, opensAfter: 2 },
  'stand-between': { tree: 'fighter-tank', labelKey: 'Stand Between', maxRank: 2, opensAfter: 4 },
  'last-stand': { tree: 'fighter-tank', labelKey: 'Last Stand', maxRank: 1, opensAfter: 6, choice: 'last-stand-or-rousing-wall' },
  'rousing-wall': { tree: 'fighter-tank', labelKey: 'Rousing Wall', maxRank: 1, opensAfter: 6, choice: 'last-stand-or-rousing-wall' },
  'alternating-hands': { tree: 'fighter-blades', labelKey: 'Alternating Hands', maxRank: 2, opensAfter: 0 },
  'running-start': { tree: 'fighter-blades', labelKey: 'Running Start', maxRank: 2, opensAfter: 0, deepens: 'lunge' },
  'whirling-cleave': {
    tree: 'fighter-blades',
    labelKey: 'Whirling Cleave',
    maxRank: 1,
    opensAfter: 2,
    choice: 'whirling-cleave-or-single-minded',
    deepens: 'cleave',
  },
  'single-minded': { tree: 'fighter-blades', labelKey: 'Single-Minded', maxRank: 1, opensAfter: 2, choice: 'whirling-cleave-or-single-minded' },
  unbroken: { tree: 'fighter-blades', labelKey: 'Unbroken', maxRank: 2, opensAfter: 2 },
  sidestep: { tree: 'fighter-blades', labelKey: 'Sidestep', maxRank: 2, opensAfter: 4, deepens: 'lunge' },
  'heat-of-battle': { tree: 'fighter-blades', labelKey: 'Heat of Battle', maxRank: 1, opensAfter: 4 },
  'borrowed-time': { tree: 'fighter-blades', labelKey: 'Borrowed Time', maxRank: 1, opensAfter: 6, choice: 'borrowed-time-or-finishing-blows' },
  'finishing-blows': { tree: 'fighter-blades', labelKey: 'Finishing Blows', maxRank: 1, opensAfter: 6, choice: 'borrowed-time-or-finishing-blows' },
  'far-light': { tree: 'healer-mender', labelKey: 'Far Light', maxRank: 2, opensAfter: 0 },
  afterglow: { tree: 'healer-mender', labelKey: 'Afterglow', maxRank: 2, opensAfter: 0 },
  unhurried: { tree: 'healer-mender', labelKey: 'Unhurried', maxRank: 1, opensAfter: 2, choice: 'unhurried-or-swift-light', deepens: 'deep-mend' },
  'swift-light': { tree: 'healer-mender', labelKey: 'Swift Light', maxRank: 1, opensAfter: 2, choice: 'unhurried-or-swift-light', deepens: 'deep-mend' },
  overflow: { tree: 'healer-mender', labelKey: 'Overflow', maxRank: 2, opensAfter: 2 },
  'swift-return': { tree: 'healer-mender', labelKey: 'Swift Return', maxRank: 2, opensAfter: 4, deepens: 'drawing-back' },
  'full-moon': { tree: 'healer-mender', labelKey: 'Full Moon', maxRank: 1, opensAfter: 6, choice: 'full-moon-or-pool-of-light' },
  'pool-of-light': { tree: 'healer-mender', labelKey: 'Pool of Light', maxRank: 1, opensAfter: 6, choice: 'full-moon-or-pool-of-light' },
  'wide-moonlight': { tree: 'healer-warden', labelKey: 'Wide Moonlight', maxRank: 2, opensAfter: 0 },
  'rising-moon': { tree: 'healer-warden', labelKey: 'Rising Moon', maxRank: 2, opensAfter: 0 },
  'shining-arc': { tree: 'healer-warden', labelKey: 'Shining Arc', maxRank: 1, opensAfter: 2, choice: 'shining-arc-or-silver-skin' },
  'silver-skin': { tree: 'healer-warden', labelKey: 'Silver Skin', maxRank: 1, opensAfter: 2, choice: 'shining-arc-or-silver-skin' },
  'strength-in-need': { tree: 'healer-warden', labelKey: 'Strength in Need', maxRank: 2, opensAfter: 2 },
  'renewing-blows': { tree: 'healer-warden', labelKey: 'Renewing Blows', maxRank: 2, opensAfter: 4, deepens: 'renewal' },
  moonflare: { tree: 'healer-warden', labelKey: 'Moonflare', maxRank: 1, opensAfter: 4 },
  'last-light': { tree: 'healer-warden', labelKey: 'Last Light', maxRank: 1, opensAfter: 6, choice: 'last-light-or-heavy-moon' },
  'heavy-moon': { tree: 'healer-warden', labelKey: 'Heavy Moon', maxRank: 1, opensAfter: 6, choice: 'last-light-or-heavy-moon' },
  'unseen-hand': { tree: 'mystic-shadow', labelKey: 'Unseen Hand', maxRank: 2, opensAfter: 0 },
  'wandering-dark': { tree: 'mystic-shadow', labelKey: 'Wandering Dark', maxRank: 2, opensAfter: 0 },
  'split-bolt': { tree: 'mystic-shadow', labelKey: 'Split Bolt', maxRank: 1, opensAfter: 2, choice: 'split-bolt-or-cold-grasp', deepens: 'dream-bolt' },
  'cold-grasp': { tree: 'mystic-shadow', labelKey: 'Cold Grasp', maxRank: 1, opensAfter: 2, choice: 'split-bolt-or-cold-grasp', deepens: 'dream-bolt' },
  'gift-of-the-dark': { tree: 'mystic-shadow', labelKey: 'Gift of the Dark', maxRank: 2, opensAfter: 2 },
  'shared-secret': { tree: 'mystic-shadow', labelKey: 'Shared Secret', maxRank: 2, opensAfter: 4 },
  'long-night': { tree: 'mystic-shadow', labelKey: 'Long Night', maxRank: 1, opensAfter: 6, choice: 'long-night-or-sudden-night', deepens: 'dream-bolt' },
  'sudden-night': { tree: 'mystic-shadow', labelKey: 'Sudden Night', maxRank: 1, opensAfter: 6, choice: 'long-night-or-sudden-night', deepens: 'weaken' },
  'shared-ward': { tree: 'mystic-summoner', labelKey: 'Shared Ward', maxRank: 2, opensAfter: 0, deepens: 'ward' },
  'parting-grip': { tree: 'mystic-summoner', labelKey: 'Parting Grip', maxRank: 2, opensAfter: 0 },
  'giving-shade': { tree: 'mystic-summoner', labelKey: 'Giving Shade', maxRank: 1, opensAfter: 2, choice: 'giving-shade-or-defiant-shade' },
  'defiant-shade': { tree: 'mystic-summoner', labelKey: 'Defiant Shade', maxRank: 1, opensAfter: 2, choice: 'giving-shade-or-defiant-shade' },
  'leaping-shade': { tree: 'mystic-summoner', labelKey: 'Leaping Shade', maxRank: 2, opensAfter: 2 },
  'last-farewell': { tree: 'mystic-summoner', labelKey: 'Last Farewell', maxRank: 2, opensAfter: 4 },
  'in-your-place': { tree: 'mystic-summoner', labelKey: 'In Your Place', maxRank: 1, opensAfter: 6, choice: 'in-your-place-or-one-mind' },
  'one-mind': { tree: 'mystic-summoner', labelKey: 'One Mind', maxRank: 1, opensAfter: 6, choice: 'in-your-place-or-one-mind', deepens: 'dream-bolt' },
} as const satisfies Record<string, Talent>;
export type TalentId = keyof typeof TALENTS;

export const TALENT_IDS = Object.keys(TALENTS) as TalentId[];

export function talent(id: TalentId): Talent {
  return TALENTS[id];
}

export function isTalentId(value: string): value is TalentId {
  return Object.hasOwn(TALENTS, value);
}

/** The talent of the role's tree the talent deepens, if any (`Talent.deepens`). */
export function deepenedTalent(talentId: TalentId): TalentId | undefined {
  const deepens = talent(talentId).deepens;
  return deepens !== undefined && isTalentId(deepens) ? deepens : undefined;
}

/** The talent a trial gives its role at rank 1, free: it costs no point, and a reset keeps it. */
export const FIRST_TALENT: Record<Role, TalentId> = { fighter: 'strike', healer: 'touch', mystic: 'ward' };

/** A talent a dreamer holds, at the rank they hold it. */
export interface HeldTalent {
  talentId: string;
  rank: number;
}

/** The rank the dreamer holds of the talent; 0 when they hold none. */
export function takenRank(talents: readonly HeldTalent[], talentId: TalentId): number {
  return talents.find((held) => held.talentId === talentId)?.rank ?? 0;
}

/** The points a dreamer of the level has for their role's tree: one a level from 2 to 9, then one each odd level from 11. */
export function roleTreePoints(level: number): number {
  return Math.min(level - 1, 8) + Math.max(0, Math.floor((level - 9) / 2));
}

/** The points a dreamer of the level has for each of their role's paths: one each even level from 10. */
export function specTreePoints(level: number): number {
  return Math.max(0, Math.floor((level - 8) / 2));
}

/** The role whose tree the tree is, or `undefined` for a path's. */
function treeRole(tree: TalentTree): Role | undefined {
  return ROLES.find((role) => role === tree);
}

/** The points a dreamer of the level has for the tree: `roleTreePoints` for a role's, and `specTreePoints` for a path's, each path's to itself. */
export function treePoints(tree: TalentTree, level: number): number {
  return treeRole(tree) === undefined ? specTreePoints(level) : roleTreePoints(level);
}

/** The points a dreamer has spent in the tree: the ranks they hold there, less a role's free first rank. */
export function pointsSpent(talents: readonly HeldTalent[], tree: TalentTree): number {
  let spent = 0;
  for (const held of talents) if (isTalentId(held.talentId) && talent(held.talentId).tree === tree) spent += held.rank;
  const free = treeRole(tree);
  return free !== undefined && takenRank(talents, FIRST_TALENT[free]) >= 1 ? spent - 1 : spent;
}

/** The points spent in the trees of the build in use: the role's, and the path's in use. */
export function pointsSpentInBuild(talents: readonly HeldTalent[], role: Role, spec: Spec | undefined): number {
  return pointsSpent(talents, role) + (spec === undefined ? 0 : pointsSpent(talents, spec));
}

/** The points left to spend in the trees of the build in use: the role's, and the path's in use. */
export function pointsLeft(talents: readonly HeldTalent[], role: Role, spec: Spec | undefined, level: number): number {
  return treePoints(role, level) + (spec === undefined ? 0 : treePoints(spec, level)) - pointsSpentInBuild(talents, role, spec);
}

/** The need of the talent the dreamer does not meet yet, if any. */
export function unmetNeed(talents: readonly HeldTalent[], talentId: TalentId): Talent['needs'] {
  const needs = talent(talentId).needs;
  if (needs === undefined) return undefined;
  return talents.some((held) => held.talentId === needs.talentId && held.rank >= needs.rank) ? undefined : needs;
}

/** The other talent of the talent's either-or, if it stands in one. */
export function choicePartner(talentId: TalentId): TalentId | undefined {
  const choice = talent(talentId).choice;
  return choice === undefined ? undefined : TALENT_IDS.find((other) => other !== talentId && talent(other).choice === choice);
}

/**
 * Why a dreamer holding the talents cannot take the talent's next rank, by its own tree alone: `full`
 * at its last rank, `row` while its tree holds fewer points than its row asks, `needs` while its
 * need is unmet, and `choice` once the other of its either-or is taken.
 */
export type TalentShut = 'full' | 'row' | 'needs' | 'choice';

export function talentShut(talents: readonly HeldTalent[], talentId: TalentId): TalentShut | undefined {
  const taken = talent(talentId);
  if (takenRank(talents, talentId) >= taken.maxRank) return 'full';
  if (pointsSpent(talents, taken.tree) < taken.opensAfter) return 'row';
  if (unmetNeed(talents, talentId) !== undefined) return 'needs';
  const partner = choicePartner(talentId);
  return partner !== undefined && takenRank(talents, partner) >= 1 ? 'choice' : undefined;
}

/** What of a dreamer the talent rules read: their role, the path in use, their level, and their talents. */
export interface TalentReader {
  role: Role | undefined;
  spec: Spec | undefined;
  level: number;
  talents: readonly HeldTalent[];
}

/**
 * Why the dreamer cannot take the talent's next rank, or `undefined` when they can: `tree` for a
 * talent of a tree that is neither their role's nor their path's in use, then what shuts it in its
 * tree (`talentShut`), then `points` with no point left for its tree (`treePoints`).
 */
export function talentRefusal({ role, spec, level, talents }: TalentReader, talentId: TalentId): TalentShut | 'tree' | 'points' | undefined {
  const tree = talent(talentId).tree;
  if (tree !== role && tree !== spec) return 'tree';
  const shut = talentShut(talents, talentId);
  if (shut !== undefined) return shut;
  return pointsSpent(talents, tree) >= treePoints(tree, level) ? 'points' : undefined;
}

/** Whether the dreamer can take the talent's next rank now. */
export function mayTake(reader: TalentReader, talentId: TalentId): boolean {
  return talentRefusal(reader, talentId) === undefined;
}

/** The talents with one more rank of the talent, which the dreamer may take (`mayTake`). */
export function takeTalent(talents: readonly HeldTalent[], talentId: TalentId): HeldTalent[] {
  const rank = takenRank(talents, talentId) + 1;
  return talents.some((held) => held.talentId === talentId)
    ? talents.map((held) => (held.talentId === talentId ? { talentId, rank } : held))
    : [...talents, { talentId, rank }];
}

/**
 * The talents after a reset of the role's tree and the tree of the path in use: every talent of
 * another tree, another path's included, is kept, and the role's first talent at its free rank.
 */
export function resetTalents(talents: readonly HeldTalent[], role: Role, spec: Spec | undefined): HeldTalent[] {
  const cleared = (tree: TalentTree): boolean => tree === role || tree === spec;
  return [...talents.filter((held) => !isTalentId(held.talentId) || !cleared(talent(held.talentId).tree)), { talentId: FIRST_TALENT[role], rank: 1 }];
}
