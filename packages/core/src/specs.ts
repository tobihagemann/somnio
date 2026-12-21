import { ROLES, SOMNIO_PROTOCOL_CONSTANTS, SPECS } from '@somnio/protocol';
import type { BarPlaceMessage, ProgressionMessage, Role, Spec } from '@somnio/protocol';
import { abilitiesTaught, isAbilityId } from './abilities.ts';
import type { AbilityId } from './abilities.ts';
import type { Progression } from './progression.ts';
import { isTalentId, resetTalents, takeTalent, takenRank, talent } from './talents.ts';
import type { TalentId, TalentReader } from './talents.ts';

/**
 * A dreamer's paths, the build in use, and their bars. From level 10 a dreamer takes one of their
 * role's two paths at its master and may change between them there. Each path keeps a tree and a
 * bar of its own, while the role's tree is shared by both. Every rule reads a dreamer's talents
 * through the build in use (`activeBuild`), so a talent of a path not in use counts nowhere.
 */

/** The level from which a dreamer may take one of their role's paths. */
export const SPEC_LEVEL = 10;

const ROLE_SPECS: Record<Role, readonly Spec[]> = {
  fighter: ['fighter-tank', 'fighter-blades'],
  healer: ['healer-mender', 'healer-warden'],
  mystic: ['mystic-shadow', 'mystic-summoner'],
};

/** The two paths the role divides into. */
export function specsOf(role: Role): readonly Spec[] {
  return ROLE_SPECS[role];
}

/** The role the path is one of. */
export function specRole(spec: Spec): Role {
  return ROLES.find((role) => ROLE_SPECS[role].includes(spec))!;
}

export function isSpec(value: string): value is Spec {
  return (SPECS as readonly string[]).includes(value);
}

/**
 * What a path is and gives at once as it is taken, with no point spent: its name, its abilities,
 * each at its first rank, which talents of its tree deepen, and its passive's name. The passive holds
 * while the path is in use, so the rule of a passive reads the build's `spec`.
 */
export interface SpecGrant {
  /** The catalog key of the path's name. */
  labelKey: string;
  abilities: readonly AbilityId[];
  /** The catalog key of its passive's name, which the path has from the start; none for a path whose pieces are both abilities. */
  passiveKey?: string;
}

export const SPEC_GRANTS: Record<Spec, SpecGrant> = {
  'fighter-tank': { labelKey: 'Shieldbearer', abilities: ['shield-wall'], passiveKey: 'Stand Fast' },
  'fighter-blades': { labelKey: 'Twinblade', abilities: ['flurry'], passiveKey: 'Second Blade' },
  'healer-mender': { labelKey: 'Moonmender', abilities: ['shared-light'], passiveKey: 'Mercy' },
  'healer-warden': { labelKey: 'Moonblade', abilities: ['moonstrike'], passiveKey: 'Moonlit Edge' },
  'mystic-shadow': { labelKey: 'Nightweaver', abilities: ['creeping-dark'], passiveKey: 'Nightfall' },
  'mystic-summoner': { labelKey: 'Shadecaller', abilities: ['call-shade', 'recall-shade'] },
};

/** The places of a bar in the order of slots 2 to 6, each holding an ability or nothing. */
export type Bar = readonly (AbilityId | undefined)[];

/** The key of the bar a dreamer uses until they take a path, after which each path has its own. */
export const OWN_BAR = 'own';

/** The key a bar is kept by: the dreamer's own (`OWN_BAR`), or a path's. */
export type BarKey = typeof OWN_BAR | Spec;

/** Each bar a dreamer began, by its key. A bar never begun is left out, which a bar emptied on purpose is not. */
export type Bars = Partial<Record<BarKey, Bar>>;

/** A bar with nothing on it. */
export const EMPTY_BAR: Bar = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.barPlaces }, () => undefined);

export function isBarKey(value: string): value is BarKey {
  return value === OWN_BAR || isSpec(value);
}

/** The key of the bar in use with the path in use. */
export function barKey(spec: Spec | undefined): BarKey {
  return spec ?? OWN_BAR;
}

/**
 * The build in use: the talents of the role's tree and of the tree of the path in use, the
 * abilities that path gives, and its bar, each place holding an ability the build does not know
 * left empty.
 */
export interface Build extends TalentReader {
  granted: readonly AbilityId[];
  bar: Bar;
}

/**
 * The build the dreamer's progression puts in use, the one reader of their talents for every rule.
 * A bar comes into use only through it, so a bar left while its path was not in use is judged by
 * what its build knows once it returns.
 */
export function activeBuild({ role, spec, level, talents, bars }: Progression): Build {
  const inUse = talents.filter(({ talentId }) => {
    if (!isTalentId(talentId)) return false;
    const { tree } = talent(talentId);
    return tree === role || tree === spec;
  });
  const granted = spec === undefined ? [] : SPEC_GRANTS[spec].abilities;
  const known = new Set(abilitiesTaught({ talents: inUse, granted }));
  const bar = (bars[barKey(spec)] ?? EMPTY_BAR).map((abilityId) => (abilityId !== undefined && known.has(abilityId) ? abilityId : undefined));
  return { role, spec, level, talents: inUse, granted, bar };
}

/** How many dreamers each swing of slot 1 that lands mends by Moonlit Edge: none off the Moonblade path, else one, and one more a rank of Wide Moonlight. */
export function moonlitEdgeMends({ spec, talents }: TalentReader): number {
  return spec === 'healer-warden' ? 1 + takenRank(talents, 'wide-moonlight') : 0;
}

/**
 * The progression with the bar in use as its build reads it, and each of the abilities `learned`
 * that is not on it at the first empty place. With none left, the rest wait in the book.
 */
function settledBar(progression: Progression, learned: readonly AbilityId[]): Progression {
  const places = [...activeBuild(progression).bar];
  for (const abilityId of learned) {
    const empty = places.indexOf(undefined);
    if (empty === -1) break;
    if (!places.includes(abilityId)) places[empty] = abilityId;
  }
  return withBar(progression, places);
}

/** The abilities the build of `after` knows that the build of `before` did not. */
function newlyKnown(after: Progression, before: Progression): AbilityId[] {
  const known = new Set(abilitiesTaught(activeBuild(before)));
  return abilitiesTaught(activeBuild(after)).filter((abilityId) => !known.has(abilityId));
}

/**
 * The progression with one more rank of the talent (`takeTalent`), for a dreamer who may take it
 * (`mayTake`) or as a trial's free first talent. An ability it teaches takes the first empty place
 * of the bar in use.
 */
export function learnTalent(progression: Progression, talentId: TalentId): Progression {
  const learned = { ...progression, talents: takeTalent(progression.talents, talentId) };
  return settledBar(learned, newlyKnown(learned, progression));
}

/**
 * The progression after the role's master takes back the role's tree and the tree of the path in
 * use (`resetTalents`), another path's talents kept. An ability no longer known leaves its place on
 * the bar in use empty.
 */
export function resetBuild(progression: Progression, role: Role): Progression {
  return settledBar({ ...progression, talents: resetTalents(progression.talents, role, progression.spec) }, []);
}

/**
 * Why the dreamer cannot take the path: `role` for a path of a role not theirs, or with no role,
 * and `level` below `SPEC_LEVEL`.
 */
export type SpecRefusal = 'role' | 'level';

export function specRefusal({ role, level }: Progression, spec: Spec): SpecRefusal | undefined {
  if (role === undefined || specRole(spec) !== role) return 'role';
  return level < SPEC_LEVEL ? 'level' : undefined;
}

/**
 * The progression with the path in use, which the dreamer may take (`specRefusal`). A path taken for
 * the first time begins its bar from the bar in use, each ability its build knows that the build in
 * use did not taking an empty place. One taken before comes back with its bar as it was left. On
 * either, an ability its build does not know leaves its place empty.
 */
export function chooseSpec(progression: Progression, spec: Spec): Progression {
  const chosen = { ...progression, spec };
  if (progression.bars[spec] !== undefined) return settledBar(chosen, []);
  const begun = { ...chosen, bars: { ...progression.bars, [spec]: activeBuild(progression).bar } };
  return settledBar(begun, newlyKnown(begun, progression));
}

/** Whether the build may put the places on its bar: one for each of slots 2 to 6, each empty or holding an ability it knows, none twice. */
export function mayPlace(build: Build, places: Bar): boolean {
  const known = new Set(abilitiesTaught(build));
  const held = places.filter((abilityId) => abilityId !== undefined);
  return places.length === EMPTY_BAR.length && new Set(held).size === held.length && held.every((abilityId) => known.has(abilityId));
}

/** The progression with the places as the bar in use, which the build may put there (`mayPlace`). */
export function withBar(progression: Progression, places: Bar): Progression {
  return { ...progression, bars: { ...progression.bars, [barKey(progression.spec)]: places } };
}

/** The places a `progression` frame or a `setBar` carries for the bar. */
export function barMessage(bar: Bar): BarPlaceMessage[] {
  return bar.map((abilityId) => (abilityId === undefined ? {} : { abilityId }));
}

/** The bar the places say, an ability id `isAbilityId` does not know left empty. */
export function barOf(places: readonly BarPlaceMessage[]): Bar {
  return places.map(({ abilityId }) => (abilityId !== undefined && isAbilityId(abilityId) ? abilityId : undefined));
}

/** The `progression` frame of what the dreamer has grown into: every talent they hold, in every tree, and the bar in use as their build reads it. */
export function progressionMessage(progression: Progression): ProgressionMessage {
  const { level, experience, role, spec, talents } = progression;
  return {
    level,
    experience,
    ...(role === undefined ? {} : { role }),
    ...(spec === undefined ? {} : { spec }),
    talents: talents.map(({ talentId, rank }) => ({ talentId, rank })),
    bar: barMessage(activeBuild(progression).bar),
  };
}

/** What a `progression` frame says the dreamer has grown into, without any talent `isTalentId` does not know, its bar the one in use. */
export function progressionOf(message: ProgressionMessage): Progression {
  const { level, experience, role, spec } = message;
  return {
    level,
    experience,
    role,
    spec,
    talents: message.talents.filter(({ talentId }) => isTalentId(talentId)),
    bars: { [barKey(spec)]: barOf(message.bar) },
  };
}
