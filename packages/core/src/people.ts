import { NO_STATS } from './items.ts';
import type { Stats } from './items.ts';

/** The peoples a character can belong to. */
export const PEOPLES = ['vigils', 'sopors', 'umbrae', 'lumina'] as const;
export type People = (typeof PEOPLES)[number];

export function isPeople(value: string): value is People {
  return (PEOPLES as readonly string[]).includes(value);
}

/**
 * How far behind its root a fallen dreamer's body lies, in meters along the way it faces: the fall
 * (`Death_A`) lays it on its back from its root, which stays at its feet, to its head behind it.
 * Each is the middle of the skinned vertices along the facing at the clip's last frame, on the
 * published bodies at the client's character scale and the people's scale, loaded with three's
 * `GLTFLoader` and posed by an `AnimationMixer`. Across the facing the middle stands within 2 mm of
 * the root.
 */
export const FALLEN_BODY_BEHIND: Record<People, number> = { vigils: 0.3551, sopors: 0.3952, umbrae: 0.3136, lumina: 0.3416 };

const LABEL_KEYS: Record<People, string> = { vigils: 'Vigils', sopors: 'Sopors', umbrae: 'Umbrae', lumina: 'Lumina' };

/** The catalog key of a people's display name, which the consumer resolves in its locale. */
export function peopleLabelKey(people: People): string {
  return LABEL_KEYS[people];
}

/**
 * What each people brings: eight points leaned into the pools' maxima, and one small trait, by the
 * catalog key of its name. Each trait keeps out of a fight alone as far as it can, so no people
 * comes out best for any path.
 */
export const PEOPLE_TRAITS: Record<People, { leans: Partial<Pick<Stats, 'healthMax' | 'balanceMax' | 'spiritMax'>>; traitKey: string }> = {
  vigils: { leans: { healthMax: 3, balanceMax: 3, spiritMax: 2 }, traitKey: 'Half Awake' },
  lumina: { leans: { healthMax: 2, spiritMax: 6 }, traitKey: 'Shared Warmth' },
  umbrae: { leans: { balanceMax: 4, spiritMax: 4 }, traitKey: 'Light Step' },
  sopors: { leans: { healthMax: 8 }, traitKey: 'Long Breath' },
};

/** What each trait does, in numbers. */
export const PEOPLE_TRAIT_RULES = {
  /** Half Awake: the share of each pool a Vigil who gave up wakes with. */
  halfAwakeShare: 0.5,
  /** Shared Warmth: how near a Lumina another dreamer gets Health back faster outside a fight, and the share faster. */
  sharedWarmth: { meters: 5, share: 0.25 },
  /** Light Step: how much nearer a nightmare notices an Umbra. */
  lightStepMeters: 1,
  /** Long Breath: the share faster a Sopor gets Health back outside a fight. */
  longBreathShare: 0.5,
} as const;

/** What the people leans into the pools' maxima; nothing for a people this build does not know. */
export function peopleStats(people: People | undefined): Stats {
  return { ...NO_STATS, ...(people === undefined ? {} : PEOPLE_TRAITS[people].leans) };
}

/** How near a nightmare that notices dreamers `aggroRadius` away notices one of the people: an Umbra by Light Step nearer. */
export function noticeRadius(aggroRadius: number, people: People): number {
  return people === 'umbrae' ? Math.max(0, aggroRadius - PEOPLE_TRAIT_RULES.lightStepMeters) : aggroRadius;
}
