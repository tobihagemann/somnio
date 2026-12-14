import type { TelegraphKind } from '@somnio/protocol';
import registryJSON from '../data/SoundRegistry.json' with { type: 'json' };
import { ABILITIES } from './abilities.ts';
import type { AbilityId } from './abilities.ts';
import { BASE_ITEMS, isBaseItemId } from './items.ts';
import type { BaseItemId } from './items.ts';
import { bundledModelRegistry } from './modelRegistry.ts';
import type { ModelRegistry } from './modelRegistry.ts';
import { BOSS_KIND_IDS, BOSS_MOVES, MONSTER_KIND_IDS, isMonsterKindId } from './monsterKinds.ts';
import type { BossKindId, MonsterKindId } from './monsterKinds.ts';
import { registryReaders } from './registryReaders.ts';

/**
 * The sound registry: the game's moments to the effect cues they play, each cue to the clips of the
 * published audio pack it picks from, what each item sounds like taken up and what each nightmare's
 * body and blow sound like, the bodies that step audibly and where in each gait clip their feet come
 * down, the title theme over the pre-login screens, and each place's ambience and music by day and
 * night, with the place each sector lies in. It names clip ids, which the pack's manifest describes, so
 * one file binds the browser's sound and the pack's check.
 */

/** How a cue's takes vary: by pitch and level, by level alone, or not at all. */
export const SOUND_VARIATIONS = ['pitch', 'level', 'none'] as const;
export type SoundVariation = (typeof SOUND_VARIATIONS)[number];

/** The cues the bindings name literally; every other cue is derived from a core id. */
export const FIXED_CUES = [
  'swing',
  'block-wood',
  'body-fall',
  'ability-ward-absorb',
  'ability-ward-break',
  'ability-deep-mend-cast',
  'ability-healer-raise',
  'ability-healer-raise-cast',
  'ability-dream-bolt-flight',
  'ability-dream-bolt-impact',
  'ability-mend-tick',
  'ability-renewal-tick',
  'ui-open',
  'ui-close',
  'ui-error',
  'ui-coin',
  'ui-pickup',
  'ui-drop',
  'ui-quest-accept',
  'ui-quest-ready',
  'ui-quest-complete',
  'ui-learn',
  'ui-rank-up',
] as const;
export type FixedCueId = (typeof FIXED_CUES)[number];

export const EQUIP_KINDS = ['blade', 'club', 'mace', 'axe', 'shield', 'armor', 'jewel'] as const;
export type EquipKind = (typeof EQUIP_KINDS)[number];

export const HIT_CLASSES = ['blade', 'blunt'] as const;
export type HitClass = (typeof HIT_CLASSES)[number];

export const MONSTER_MATERIALS = ['flesh', 'bone', 'wood', 'ethereal'] as const;
export type MonsterMaterial = (typeof MONSTER_MATERIALS)[number];

export const MONSTER_BLOWS = ['bite', 'tusk', 'branch', 'blade', 'spectral'] as const;
export type MonsterBlow = (typeof MONSTER_BLOWS)[number];

export const CREATURE_CRIES = ['aggro', 'attack', 'hurt', 'death'] as const;
type CreatureCry = (typeof CREATURE_CRIES)[number];

export const FOOTSTEP_SURFACES = ['grass', 'stone', 'wood'] as const;
export type FootstepSurface = (typeof FOOTSTEP_SURFACES)[number];

export type CueId =
  | FixedCueId
  | `hit-${HitClass}-${MonsterMaterial}`
  | `body-hurt-${MonsterBlow}`
  | `creature-${MonsterKindId}-${CreatureCry}`
  | `boss-${BossKindId}-call`
  | `boss-${BossKindId}-${TelegraphKind}`
  | `boss-${BossKindId}-${TelegraphKind}-cast`
  | `ability-${AbilityId}`
  | `ui-equip-${EquipKind}`
  | `footstep-${FootstepSurface}`;

/** A cue's takes, each equally likely, and how each play of one varies. */
export interface SoundCue {
  clips: string[];
  vary: SoundVariation;
}

/** What a blow sounds like landing on a nightmare's body, and what its own blow sounds like landing on a dreamer. */
export interface MonsterSound {
  material: MonsterMaterial;
  blow: MonsterBlow;
}

/** The bodies that step audibly, and the fractions of each gait clip at which a foot comes down. */
export interface FootstepSounds {
  models: string[];
  contacts: Record<string, number[]>;
}

export interface DayAndNight {
  day: string;
  night: string;
}

/** A place's looping bed and its music, each a clip id by day and by night. */
export interface PlaceSounds {
  ambience: DayAndNight;
  music: DayAndNight;
}

export interface SoundRegistry {
  cues: Partial<Record<CueId, SoundCue>>;
  /** What taking up an item of each base sounds like. */
  equip: Partial<Record<BaseItemId, EquipKind>>;
  monsters: Partial<Record<MonsterKindId, MonsterSound>>;
  footsteps: FootstepSounds;
  /** The music over the pre-login screens. */
  title: string | undefined;
  places: Record<string, PlaceSounds>;
  /** The place each sector, by name, lies in. */
  sectors: Record<string, string>;
}

/** Empty registry: every lookup resolves `undefined`, so nothing sounds. */
const SILENT_REGISTRY: SoundRegistry = {
  cues: {},
  equip: {},
  monsters: {},
  footsteps: { models: [], contacts: {} },
  title: undefined,
  places: {},
  sectors: {},
};

/** The kind of blow a main hand of `kind` lands, an empty hand a blunt one. */
export function hitClassOf(kind: EquipKind | undefined): HitClass {
  return kind === 'blade' || kind === 'axe' ? 'blade' : 'blunt';
}

/** Every cue a binding plays: the fixed ones and those derived from the core ids. */
export function requiredCueIds(): CueId[] {
  return [
    ...FIXED_CUES,
    ...HIT_CLASSES.flatMap((hitClass) => MONSTER_MATERIALS.map((material) => `hit-${hitClass}-${material}` as const)),
    ...MONSTER_BLOWS.map((blow) => `body-hurt-${blow}` as const),
    ...MONSTER_KIND_IDS.flatMap((kind) => CREATURE_CRIES.map((cry) => `creature-${kind}-${cry}` as const)),
    ...BOSS_KIND_IDS.flatMap((kind) => [
      `boss-${kind}-call` as const,
      ...BOSS_MOVES[kind].moves.flatMap(({ telegraph }) => [`boss-${kind}-${telegraph}-cast` as const, `boss-${kind}-${telegraph}` as const]),
    ]),
    ...(Object.keys(ABILITIES) as AbilityId[]).map((id) => `ability-${id}` as const),
    ...EQUIP_KINDS.map((kind) => `ui-equip-${kind}` as const),
    ...FOOTSTEP_SURFACES.map((surface) => `footstep-${surface}` as const),
  ];
}

/**
 * Validates what the JSON shape cannot express. Every cue a binding plays has an entry, each with at
 * least one clip, and no other cue does. Every item has a kind and every nightmare kind a sound, and
 * nothing else does. Footsteps name only known character models, with contacts only for the clips
 * those models play, ascending fractions from 0 up to 1. Each sector listed names a known place.
 */
export function parseSoundRegistry(raw: unknown, models: ModelRegistry): SoundRegistry {
  const root = requireRecord(raw, 'registry');
  const places = parsePlaces(root['places']);
  return {
    cues: parseCues(root['cues']),
    equip: parseTable(root['equip'], 'registry.equip', Object.keys(BASE_ITEMS), isBaseItemId, 'item', (value, path) => requireOneOf(value, EQUIP_KINDS, path)),
    monsters: parseTable(root['monsters'], 'registry.monsters', MONSTER_KIND_IDS, isMonsterKindId, 'nightmare kind', (value, path) => {
      const record = requireRecord(value, path);
      return {
        material: requireOneOf(record['material'], MONSTER_MATERIALS, `${path}.material`),
        blow: requireOneOf(record['blow'], MONSTER_BLOWS, `${path}.blow`),
      };
    }),
    footsteps: parseFootsteps(root['footsteps'], models),
    title: requireNonEmptyString(root['title'], 'registry.title'),
    places,
    sectors: parseSectors(root['sectors'], places),
  };
}

function parseCues(raw: unknown): Partial<Record<CueId, SoundCue>> {
  const required: readonly string[] = requiredCueIds();
  const record = requireRecord(raw, 'registry.cues');
  const cues: Partial<Record<CueId, SoundCue>> = {};
  for (const [id, value] of Object.entries(record)) {
    const path = `registry.cues.${id}`;
    if (!required.includes(id)) throw new SoundRegistryError(`${path}: no binding plays it`);
    const cue = requireRecord(value, path);
    const clips = requireArray(cue['clips'], `${path}.clips`).map((clip, index) => requireNonEmptyString(clip, `${path}.clips[${index}]`));
    if (clips.length === 0) throw new SoundRegistryError(`${path}.clips: expected a clip`);
    requireUniqueIds(clips, `${path}.clips`);
    cues[id as CueId] = { clips, vary: requireOneOf(cue['vary'], SOUND_VARIATIONS, `${path}.vary`) };
  }
  const missing = required.find((id) => !Object.hasOwn(record, id));
  if (missing !== undefined) throw new SoundRegistryError(`registry.cues: no cue "${missing}"`);
  return cues;
}

/** A table with an entry for each of `ids` and no other. */
function parseTable<Id extends string, Value>(
  raw: unknown,
  path: string,
  ids: readonly string[],
  isKnown: (id: string) => id is Id,
  noun: string,
  parseValue: (value: unknown, path: string) => Value,
): Partial<Record<Id, Value>> {
  const record = requireRecord(raw, path);
  const table: Partial<Record<Id, Value>> = {};
  for (const [id, value] of Object.entries(record)) {
    if (!isKnown(id)) throw new SoundRegistryError(`${path}.${id}: no ${noun} "${id}"`);
    table[id] = parseValue(value, `${path}.${id}`);
  }
  const missing = ids.find((id) => !Object.hasOwn(record, id));
  if (missing !== undefined) throw new SoundRegistryError(`${path}: nothing for "${missing}"`);
  return table;
}

function parseFootsteps(raw: unknown, models: ModelRegistry): FootstepSounds {
  const record = requireRecord(raw, 'registry.footsteps');
  const stepping = requireArray(record['models'], 'registry.footsteps.models').map((value, index) => {
    const path = `registry.footsteps.models[${index}]`;
    const id = requireNonEmptyString(value, path);
    if (!models.characterModels.some((rule) => rule.id === id)) throw new SoundRegistryError(`${path}: no character model "${id}"`);
    return id;
  });
  requireUniqueIds(stepping, 'registry.footsteps.models');
  const clips = new Set(models.characterModels.filter((rule) => stepping.includes(rule.id)).flatMap((rule) => rule.model.expectedClips));
  const contacts: Record<string, number[]> = {};
  for (const [clip, value] of Object.entries(requireRecord(record['contacts'], 'registry.footsteps.contacts'))) {
    const path = `registry.footsteps.contacts.${clip}`;
    if (!clips.has(clip)) throw new SoundRegistryError(`${path}: no stepping model plays "${clip}"`);
    const fractions = requireArray(value, path).map((fraction, index) => requireFraction(fraction, `${path}[${index}]`));
    if (fractions.length === 0) throw new SoundRegistryError(`${path}: expected a contact`);
    if (fractions.some((fraction, index) => index > 0 && fraction <= fractions[index - 1]!))
      throw new SoundRegistryError(`${path}: expected ascending contacts`);
    contacts[clip] = fractions;
  }
  return { models: stepping, contacts };
}

function parsePlaces(raw: unknown): Record<string, PlaceSounds> {
  const places: Record<string, PlaceSounds> = {};
  for (const [id, value] of Object.entries(requireRecord(raw, 'registry.places'))) {
    const path = `registry.places.${id}`;
    const record = requireRecord(value, path);
    places[id] = { ambience: parseDayAndNight(record['ambience'], `${path}.ambience`), music: parseDayAndNight(record['music'], `${path}.music`) };
  }
  return places;
}

function parseDayAndNight(raw: unknown, path: string): DayAndNight {
  const record = requireRecord(raw, path);
  return { day: requireNonEmptyString(record['day'], `${path}.day`), night: requireNonEmptyString(record['night'], `${path}.night`) };
}

function parseSectors(raw: unknown, places: Record<string, PlaceSounds>): Record<string, string> {
  const sectors: Record<string, string> = {};
  for (const [name, value] of Object.entries(requireRecord(raw, 'registry.sectors'))) {
    const path = `registry.sectors.${name}`;
    const place = requireNonEmptyString(value, path);
    if (!Object.hasOwn(places, place)) throw new SoundRegistryError(`${path}: no place "${place}"`);
    sectors[name] = place;
  }
  return sectors;
}

export class SoundRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SoundRegistryError';
  }
}

const { requireRecord, requireArray, requireNonEmptyString, requireUniqueIds, requireOneOf } = registryReaders(SoundRegistryError);

function requireFraction(value: unknown, path: string): number {
  if (typeof value !== 'number' || !(value >= 0 && value < 1)) {
    throw new SoundRegistryError(`${path}: expected a fraction from 0 up to 1`);
  }
  return value;
}

/**
 * The committed registry, held to the committed model registry.
 *
 * Degrades to silence on a corrupt file rather than throwing: a game without sound still plays,
 * whereas a throw here would take down the whole client over one bad id.
 */
export function bundledSoundRegistry(): SoundRegistry {
  try {
    return parseSoundRegistry(registryJSON, bundledModelRegistry());
  } catch (error) {
    console.error('sound registry is unreadable; falling back to silence', error);
    return SILENT_REGISTRY;
  }
}
