/** The peoples a character can belong to. */
export const PEOPLES = ['vigils', 'sopors', 'umbrae', 'lumina'] as const;
export type People = (typeof PEOPLES)[number];

export function isPeople(value: string): value is People {
  return (PEOPLES as readonly string[]).includes(value);
}

/**
 * How far behind its root a fallen dreamer's body lies, in metres along the way it faces: the fall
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
