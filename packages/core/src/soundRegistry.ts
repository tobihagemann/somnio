import type { TelegraphKind } from '@somnio/protocol';
import registryJSON from '../data/SoundRegistry.json' with { type: 'json' };
import { ABILITIES } from './abilities.ts';
import type { AbilityId } from './abilities.ts';
import { BASE_ITEMS, isBaseItemId, slotsFor } from './items.ts';
import type { BaseItemId } from './items.ts';
import { bundledModelRegistry, curtainMovement } from './modelRegistry.ts';
import type { ModelRegistry } from './modelRegistry.ts';
import { BOSS_KIND_IDS, BOSS_MOVES, MONSTER_KIND_IDS, bossCalls, bossTelegraphs, isMonsterKindId, monsterKind } from './monsterKinds.ts';
import type { BossKindId, BossMoves, HidingPlace, MonsterKindId } from './monsterKinds.ts';
import { PEOPLES } from './people.ts';
import type { People } from './people.ts';
import { registryReaders } from './registryReaders.ts';

/**
 * The sound registry: the game's moments to the effect cues they play, and each cue to the clips of the
 * published audio pack it picks from. It says what each item sounds like taken up, which items sound as blades
 * drawn or sheathed, and what each nightmare's body and blow sound like. It holds the fliers' wings in flight,
 * what each nightmare's fall plays when, what a thing handled sounds like, and the bodies that step audibly,
 * where in each gait clip their feet come down, and what a heavy body's feet sound like. It holds the title
 * theme over the pre-login screens, and each place's ambience and music by day and night, with the place each
 * sector lies in. It names clip ids, which the pack's manifest describes, so one file binds the browser's sound
 * and the pack's check.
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
  'action-rope-taut',
  'firework-launch',
  'firework-burst',
  'coin-land',
  'ui-press',
  'ui-release',
  'ui-open',
  'ui-close',
  'ui-chest-open',
  'ui-chest-close',
  'ui-error',
  'ui-coin',
  'ui-repair',
  'ui-pickup',
  'ui-drop',
  'ui-quest-accept',
  'ui-quest-ready',
  'ui-quest-complete',
  'ui-learn',
  'ui-rank-up',
] as const;
export type FixedCueId = (typeof FIXED_CUES)[number];

/** The cues a nightmare's fall plays beside its death cry, which only the registry's `falls` name. */
export const FALL_CUES = ['drop-thorn-spear', 'drop-thorn-shield', 'drop-plume-sword', 'drop-raider-club'] as const;
export type FallCueId = (typeof FALL_CUES)[number];

/** The cues of a thing handled and of what it does for it, which only the registry's `movements` name. */
export const HANDLE_CUES = [
  'handle-light',
  'handle-sun-lamp',
  'handle-nave-lamp',
  'handle-douse',
  'handle-bell',
  'handle-sluice',
  'handle-sluice-water',
  'handle-mirror',
  'handle-dig',
  'handle-bucket',
  'handle-brush',
  'handle-stake',
  'handle-sheaf',
  'handle-chest',
  'handle-bones',
  'handle-cut',
  'handle-branch',
  'handle-poppy',
  'handle-bale',
  'handle-pen-gate',
  'handle-petals',
  'handle-ribbon',
  'handle-ribbon-fall',
  'handle-stone-water',
  'handle-cobweb',
  'handle-hive-door',
  'handle-trap',
  'handle-moss',
  'handle-pipe-hum',
  'handle-wax',
  'handle-pillow',
  'handle-sapling',
  'handle-shirt',
  'handle-ice',
  'handle-ferry-bell',
  'handle-bell-answer',
  'handle-kettle',
  'handle-rushes',
  'handle-wood',
  'handle-curtain',
  'handle-ivy',
  'handle-cupboard',
  'handle-post',
  'handle-cup',
  'handle-pour',
  'handle-great-bud',
  'handle-set-down',
] as const;
type HandleCueId = (typeof HANDLE_CUES)[number];

export const EQUIP_KINDS = ['blade', 'club', 'mace', 'axe', 'shield', 'armor', 'jewel'] as const;
export type EquipKind = (typeof EQUIP_KINDS)[number];

export const HIT_CLASSES = ['blade', 'blunt'] as const;
export type HitClass = (typeof HIT_CLASSES)[number];

export const MONSTER_MATERIALS = ['flesh', 'bone', 'wood', 'ethereal'] as const;
export type MonsterMaterial = (typeof MONSTER_MATERIALS)[number];

export const MONSTER_BLOWS = ['bite', 'tusk', 'branch', 'blade', 'spectral'] as const;
export type MonsterBlow = (typeof MONSTER_BLOWS)[number];

export const CREATURE_CRIES = ['aggro', 'attack', 'hurt', 'death'] as const;

/** What a nightmare that lies in wait is heard by as it comes out, by what it lies hidden in. */
const COMING_OUT_CRIES = { sand: 'emerge', water: 'surface' } as const satisfies Record<HidingPlace, string>;
type ComingOutCueId = `creature-${MonsterKindId}-${(typeof COMING_OUT_CRIES)[HidingPlace]}`;

/** The cue the kind comes out of hiding with, or `undefined` for one that never hides. */
export function comingOutCue(kind: MonsterKindId): ComingOutCueId | undefined {
  const { hidesIn } = monsterKind(kind);
  return hidesIn === undefined ? undefined : `creature-${kind}-${COMING_OUT_CRIES[hidesIn]}`;
}

/**
 * The companions a dreamer calls, heard by their own body as a nightmare is: the Shadecaller's Shade.
 * A summon's character model is its kind. It fights only nightmares and notices none, so it has no
 * aggro cry, and its fall plays its death cry alone.
 */
export const COMPANION_KINDS = ['shade'] as const;
export type CompanionKind = (typeof COMPANION_KINDS)[number];
export const COMPANION_CRIES = ['attack', 'hurt', 'death'] as const;
type CompanionCry = (typeof COMPANION_CRIES)[number];

/** A body heard by its kind's cries, material, and blow: a nightmare's or a companion's. */
export type SoundBodyKind = MonsterKindId | CompanionKind;

export function isCompanionKind(value: string): value is CompanionKind {
  return (COMPANION_KINDS as readonly string[]).includes(value);
}

function isSoundBodyKind(value: string): value is SoundBodyKind {
  return isMonsterKindId(value) || isCompanionKind(value);
}

/**
 * The moments of a boss's fight that sound beside its moves: its slump when spent, its charge ending in rock
 * (`crash`), the rocks of its chamber coming down (`rockfall`), and the tide taking its beach. A summon sounds
 * as it feeds the boss, and as the boon of a broken one is given (`jelly`). A bud sounds as it swells, opens,
 * or bursts, and so does a whole flight of them opened (`full-bloom`).
 */
export const BOSS_SOUND_MOMENTS = ['spent', 'crash', 'rockfall', 'tide', 'feed', 'jelly', 'full-bloom', 'bud-swell', 'bud-opened', 'bud-burst'] as const;
export type BossSoundMoment = (typeof BOSS_SOUND_MOMENTS)[number];
type CreatureCry = (typeof CREATURE_CRIES)[number];

export const FOOTSTEP_SURFACES = ['grass', 'stone', 'wood', 'sand'] as const;
export type FootstepSurface = (typeof FOOTSTEP_SURFACES)[number];

/** What a floor is underfoot. A person's footsteps have no sound of their own in water, only a heavy body's. */
export const GROUND_SURFACES = [...FOOTSTEP_SURFACES, 'water'] as const;
export type GroundSurface = (typeof GROUND_SURFACES)[number];

/** The feet of the heavy bodies, each a sound of its own that several kinds may share. */
export const STEP_FEET = ['rhino', 'boar', 'paw', 'hoof', 'crocodile', 'troll', 'golem', 'bronze'] as const;
type StepFoot = (typeof STEP_FEET)[number];

/** The soft grounds heard under a heavy body's foot. A hard floor adds nothing to the foot. */
export const STEP_GROUNDS = ['grass', 'sand', 'water'] as const satisfies readonly GroundSurface[];
type StepGround = (typeof STEP_GROUNDS)[number];

/** What a dreamer does in the voice of their people. */
export const ACTION_VOICES = ['cheer', 'laugh', 'cry', 'push'] as const;
export type ActionVoice = (typeof ACTION_VOICES)[number];

export const HAND_TURNS = ['draw', 'sheathe'] as const;
export type HandTurn = (typeof HAND_TURNS)[number];

/** What an item sounds like drawn and sheathed: one of the registry's `blades`, or anything else. */
export const HANDLED_KINDS = ['blade', 'gear'] as const;
type HandledKind = (typeof HANDLED_KINDS)[number];

export type CueId =
  | FixedCueId
  | FallCueId
  | HandleCueId
  | `hit-${HitClass}-${MonsterMaterial}`
  | `body-hurt-${MonsterBlow}`
  | `creature-${MonsterKindId}-${CreatureCry}`
  | ComingOutCueId
  | `creature-${CompanionKind}-${CompanionCry}`
  | `boss-${BossKindId}-call`
  | `boss-${BossKindId}-call-cast`
  | `boss-${BossKindId}-${TelegraphKind}`
  | `boss-${BossKindId}-${TelegraphKind}-cast`
  | `boss-${BossKindId}-${BossSoundMoment}`
  | `ability-${AbilityId}`
  | `ui-equip-${EquipKind}`
  | `footstep-${FootstepSurface}`
  | `step-${StepFoot}`
  | `step-ground-${StepGround}`
  | `action-${ActionVoice}-${People}`
  | `action-${HandTurn}-${HandledKind}`
  | `action-drag-${FootstepSurface}`;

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

/** A flier's wings in flight: the loop it hovers on, the loop it crossfades to while it travels, and the fraction of its fall clip by which they have run down. */
export interface Flight {
  hover: string;
  travel: string | undefined;
  stop: number;
}

/** A sound a nightmare's fall plays: its cue, whose impact lands at the fraction `at` of the fall clip. */
export interface FallSound {
  cue: CueId;
  at: number;
}

/** A sound of a change a movement of the model registry stands for, whether or not its movement is drawn. */
export interface MovementSound {
  cue: CueId;
  /** When it starts, in seconds, counted as the movement's own times are. */
  at: number;
  /** When it starts where the movement is played back, in seconds from when that sets out. Absent for a movement never played back. */
  back?: number;
  /** Whether it sounds at the thing rather than at the hands of the dreamer handling it. */
  atThing: boolean;
  /** How far north of the thing it sounds, in meters, for one that something far off answers with. */
  north: number;
  /** Whether only the dreamer whose thing changes hears it. Everyone near them hears any other. */
  own: boolean;
}

/** What a heavy body names for its feet where it takes a person's footsteps. */
const PERSONS_STEPS = 'footstep';

/** How a heavy body's feet sound. */
export interface HeavySteps {
  cue: CueId | typeof PERSONS_STEPS;
  /** dB off the cues' level at every contact. */
  gain: number;
  /** The fractions of each gait clip at which a foot is heard to come down. */
  contacts: Record<string, number[]>;
  /** dB off besides at each of a clip's contacts, one for each. */
  gains: Record<string, number[]>;
  /** Whether the foot's cue holds its ground already, so it sounds alone on land, and the water's cue in its place in water. */
  whole: boolean;
}
/** The bodies that step audibly. */
export interface FootstepSounds {
  /** The character models that step as people do. */
  models: string[];
  /** The fractions of each gait clip at which a foot of theirs comes down. */
  contacts: Record<string, number[]>;
  /** What each soft ground adds under a heavy body's foot. */
  grounds: Partial<Record<GroundSurface, CueId>>;
  /** The heavy bodies, by character model. */
  bodies: Partial<Record<string, HeavySteps>>;
  /** The nightmare and companion kinds that step silently. */
  silent: SoundBodyKind[];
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
  /** The items drawn and sheathed as blades. Every other sounds as gear, whatever it sounds like taken up. */
  blades: BaseItemId[];
  /** What each nightmare's and each companion's body is made of, and what its blow is. */
  monsters: Partial<Record<SoundBodyKind, MonsterSound>>;
  /** The wings of each nightmare kind heard in flight; a kind without an entry flies silently. */
  flights: Partial<Record<MonsterKindId, Flight>>;
  /** What each nightmare kind's fall plays, its death cry among them; a kind without an entry cries out as its fall starts. */
  falls: Partial<Record<MonsterKindId, FallSound[]>>;
  /** What handling a thing and its change sound like, by the stem of the movement between its two models. */
  movements: Partial<Record<string, MovementSound[]>>;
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
  blades: [],
  monsters: {},
  flights: {},
  falls: {},
  movements: {},
  footsteps: { models: [], contacts: {}, grounds: {}, bodies: {}, silent: [] },
  title: undefined,
  places: {},
  sectors: {},
};

/** The kind of blow a main hand of `kind` lands, an empty hand a blunt one. */
export function hitClassOf(kind: EquipKind | undefined): HitClass {
  return kind === 'blade' || kind === 'axe' ? 'blade' : 'blunt';
}

/**
 * The moments of a boss's fight that sound: a rotation boss's slump, or for one that charges its crash and its
 * chamber's rocks coming down. One that keeps a beach adds the tide, one with a call the feed and the boon, and
 * one that flings buds theirs.
 */
export function bossSoundMoments(moves: BossMoves): BossSoundMoment[] {
  if (moves.schedule === 'due') return [];
  return [
    ...(moves.charge === undefined ? (['spent'] as const) : (['crash', 'rockfall'] as const)),
    ...(moves.tide === undefined ? [] : (['tide'] as const)),
    ...(moves.call === undefined ? [] : (['feed', 'jelly'] as const)),
    ...(moves.buds === undefined ? [] : (['full-bloom', 'bud-swell', 'bud-opened', 'bud-burst'] as const)),
  ];
}

/** Every cue a binding plays: the fixed ones and those derived from the core ids. */
export function requiredCueIds(): CueId[] {
  return [
    ...FIXED_CUES,
    ...FALL_CUES,
    ...HANDLE_CUES,
    ...HIT_CLASSES.flatMap((hitClass) => MONSTER_MATERIALS.map((material) => `hit-${hitClass}-${material}` as const)),
    ...MONSTER_BLOWS.map((blow) => `body-hurt-${blow}` as const),
    ...MONSTER_KIND_IDS.flatMap((kind) => CREATURE_CRIES.map((cry) => `creature-${kind}-${cry}` as const)),
    ...MONSTER_KIND_IDS.flatMap((kind) => comingOutCue(kind) ?? []),
    ...COMPANION_KINDS.flatMap((kind) => COMPANION_CRIES.map((cry) => `creature-${kind}-${cry}` as const)),
    ...BOSS_KIND_IDS.flatMap((kind) => [
      ...(bossCalls(BOSS_MOVES[kind]) ? [`boss-${kind}-call` as const, `boss-${kind}-call-cast` as const] : []),
      ...bossTelegraphs(BOSS_MOVES[kind]).flatMap((telegraph) => [`boss-${kind}-${telegraph}-cast` as const, `boss-${kind}-${telegraph}` as const]),
      ...bossSoundMoments(BOSS_MOVES[kind]).map((moment) => `boss-${kind}-${moment}` as const),
    ]),
    ...(Object.keys(ABILITIES) as AbilityId[]).map((id) => `ability-${id}` as const),
    ...EQUIP_KINDS.map((kind) => `ui-equip-${kind}` as const),
    ...FOOTSTEP_SURFACES.map((surface) => `footstep-${surface}` as const),
    ...STEP_FEET.map((foot) => `step-${foot}` as const),
    ...STEP_GROUNDS.map((ground) => `step-ground-${ground}` as const),
    ...ACTION_VOICES.flatMap((voice) => PEOPLES.map((people) => `action-${voice}-${people}` as const)),
    ...HAND_TURNS.flatMap((turn) => HANDLED_KINDS.map((kind) => `action-${turn}-${kind}` as const)),
    ...FOOTSTEP_SURFACES.map((surface) => `action-drag-${surface}` as const),
  ];
}

/** The bases worn somewhere, each of which sounds as it is put on. */
const WORN_BASES = (Object.keys(BASE_ITEMS) as BaseItemId[]).filter((baseId) => slotsFor(baseId).length > 0);

/**
 * Validates what the JSON shape cannot express. Every cue a binding plays has an entry, each with at least one
 * clip, and no other cue does. Every item worn has a kind and every nightmare and companion kind a sound, and
 * nothing else does. The blades are known items, none twice. A flight or a fall is only a known nightmare
 * kind's. A fall names bound cues at fractions of its clip, its kind's death cry among them, and every fall
 * cue is named by a fall. A movement is one of the model registry's, its sounds bound cues, and every handling
 * cue is named by one. Footsteps name only known character models, with contacts only for the clips those
 * models play, ascending fractions from 0 up to 1, and for a heavy body a gain at each. Every nightmare and
 * companion kind steps as a person, steps as a heavy body, or is named silent, one of the three. Each sector
 * listed names a known place.
 */
export function parseSoundRegistry(raw: unknown, models: ModelRegistry): SoundRegistry {
  const root = requireRecord(raw, 'registry');
  const places = parsePlaces(root['places']);
  const falls = parseTable(root['falls'], 'registry.falls', [], isMonsterKindId, 'nightmare kind', parseFall);
  const unnamed = FALL_CUES.find((cue) => !Object.values(falls).some((sounds) => sounds.some((sound) => sound.cue === cue)));
  if (unnamed !== undefined) throw new SoundRegistryError(`registry.falls: no fall plays "${unnamed}"`);
  const movements = parseMovementSounds(root['movements'], models);
  const unheard = HANDLE_CUES.find((cue) => !Object.values(movements).some((sounds) => sounds?.some((sound) => sound.cue === cue)));
  if (unheard !== undefined) throw new SoundRegistryError(`registry.movements: no movement plays "${unheard}"`);
  return {
    cues: parseCues(root['cues']),
    equip: parseTable(root['equip'], 'registry.equip', WORN_BASES, isBaseItemId, 'item', (value, path) => requireOneOf(value, EQUIP_KINDS, path)),
    blades: parseKnownIds(root['blades'], 'registry.blades', isBaseItemId, 'item'),
    monsters: parseTable(
      root['monsters'],
      'registry.monsters',
      [...MONSTER_KIND_IDS, ...COMPANION_KINDS],
      isSoundBodyKind,
      'nightmare or companion kind',
      (value, path) => {
        const record = requireRecord(value, path);
        return {
          material: requireOneOf(record['material'], MONSTER_MATERIALS, `${path}.material`),
          blow: requireOneOf(record['blow'], MONSTER_BLOWS, `${path}.blow`),
        };
      },
    ),
    flights: parseTable(root['flights'], 'registry.flights', [], isMonsterKindId, 'nightmare kind', (value, path) => {
      const record = requireRecord(value, path);
      return {
        hover: requireNonEmptyString(record['hover'], `${path}.hover`),
        travel: record['travel'] === undefined ? undefined : requireNonEmptyString(record['travel'], `${path}.travel`),
        stop: requireFraction(record['stop'], `${path}.stop`),
      };
    }),
    falls,
    movements,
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

/** A table with an entry for each of `ids`, and none for an id `isKnown` does not know. */
function parseTable<Id extends string, Value>(
  raw: unknown,
  path: string,
  ids: readonly string[],
  isKnown: (id: string) => id is Id,
  noun: string,
  parseValue: (value: unknown, path: string, id: Id) => Value,
): Partial<Record<Id, Value>> {
  const record = requireRecord(raw, path);
  const table: Partial<Record<Id, Value>> = {};
  for (const [id, value] of Object.entries(record)) {
    if (!isKnown(id)) throw new SoundRegistryError(`${path}.${id}: no ${noun} "${id}"`);
    table[id] = parseValue(value, `${path}.${id}`, id);
  }
  const missing = ids.find((id) => !Object.hasOwn(record, id));
  if (missing !== undefined) throw new SoundRegistryError(`${path}: nothing for "${missing}"`);
  return table;
}

/** A list of ids `isKnown` knows, none twice. */
function parseKnownIds<Id extends string>(raw: unknown, path: string, isKnown: (id: string) => id is Id, noun: string): Id[] {
  const ids = requireArray(raw, path).map((value, index) => {
    const id = requireNonEmptyString(value, `${path}[${index}]`);
    if (!isKnown(id)) throw new SoundRegistryError(`${path}[${index}]: no ${noun} "${id}"`);
    return id;
  });
  requireUniqueIds(ids, path);
  return ids;
}

function parseFall(raw: unknown, path: string, kind: MonsterKindId): FallSound[] {
  const sounds = requireArray(raw, path).map((value, index) => {
    const soundPath = `${path}[${index}]`;
    const record = requireRecord(value, soundPath);
    return { cue: requireCue(record['cue'], `${soundPath}.cue`), at: requireFraction(record['at'], `${soundPath}.at`) };
  });
  if (!sounds.some((sound) => sound.cue === `creature-${kind}-death`)) throw new SoundRegistryError(`${path}: no "creature-${kind}-death"`);
  return sounds;
}

function parseMovementSounds(raw: unknown, models: ModelRegistry): Partial<Record<string, MovementSound[]>> {
  const isMovement = (stem: string): stem is string => models.movements.some((movement) => movement.stem === stem);
  // Only a bed's curtain has its movement played back (`ModelDrawn`).
  const ways = models.objectModels.flatMap(({ id, drawn }) =>
    drawn === undefined ? [] : [curtainMovement(models, id, drawn.as), curtainMovement(models, drawn.as, id)],
  );
  const runsBack = new Set(ways.flatMap((way) => (way?.backward === true ? [way.movement.stem] : [])));
  return parseTable(raw, 'registry.movements', [], isMovement, 'movement', (value, path, stem) =>
    requireArray(value, path).map((element, index) => {
      const soundPath = `${path}[${index}]`;
      const record = requireRecord(element, soundPath);
      const cue = requireCue(record['cue'], `${soundPath}.cue`);
      const at = record['at'];
      if (typeof at !== 'number' || !(at >= 0)) throw new SoundRegistryError(`${soundPath}.at: expected seconds not below 0`);
      const back = record['back'];
      if (back !== undefined && (typeof back !== 'number' || !(back >= 0))) throw new SoundRegistryError(`${soundPath}.back: expected seconds not below 0`);
      if ((back !== undefined) !== runsBack.has(stem))
        throw new SoundRegistryError(`${soundPath}.back: expected it where the movement is played back, and nowhere else`);
      const atThing = requireMark(record['atThing'], `${soundPath}.atThing`);
      const north = record['north'] ?? 0;
      if (typeof north !== 'number' || !(north >= 0)) throw new SoundRegistryError(`${soundPath}.north: expected meters not below 0`);
      if (north > 0 && !atThing) throw new SoundRegistryError(`${soundPath}.north: expected a sound at the thing`);
      return { cue, at, ...(back === undefined ? {} : { back }), atThing, north, own: requireMark(record['own'], `${soundPath}.own`) };
    }),
  );
}

function parseFootsteps(raw: unknown, models: ModelRegistry): FootstepSounds {
  const record = requireRecord(raw, 'registry.footsteps');
  const isModel = (id: string): id is string => models.characterModels.some((rule) => rule.id === id);
  const people = parseKnownIds(record['models'], 'registry.footsteps.models', isModel, 'character model');
  const clipsOf = (ids: readonly string[]): ReadonlySet<string> =>
    new Set(models.characterModels.filter((rule) => ids.includes(rule.id)).flatMap((rule) => rule.model.expectedClips));
  const steps: FootstepSounds = {
    models: people,
    contacts: parseContacts(record['contacts'], 'registry.footsteps.contacts', clipsOf(people)),
    grounds: parseTable(record['grounds'], 'registry.footsteps.grounds', STEP_GROUNDS, isStepGround, 'ground heard underfoot', requireCue),
    bodies: parseTable(record['bodies'], 'registry.footsteps.bodies', [], isModel, 'character model', (value, path, id) =>
      parseHeavySteps(value, path, clipsOf([id])),
    ),
    silent: parseKnownIds(record['silent'], 'registry.footsteps.silent', isSoundBodyKind, 'nightmare or companion kind'),
  };
  for (const kind of [...MONSTER_KIND_IDS, ...COMPANION_KINDS]) {
    const model = isMonsterKindId(kind) ? monsterKind(kind).characterModelId : kind;
    const places = [people.includes(model), Object.hasOwn(steps.bodies, model), steps.silent.includes(kind)].filter(Boolean).length;
    if (places !== 1) throw new SoundRegistryError(`registry.footsteps: expected "${kind}" among one of models, bodies, and silent, found it in ${places}`);
  }
  return steps;
}

function isStepGround(value: string): value is StepGround {
  return (STEP_GROUNDS as readonly string[]).includes(value);
}

function parseHeavySteps(raw: unknown, path: string, clips: ReadonlySet<string>): HeavySteps {
  const record = requireRecord(raw, path);
  const contacts = parseContacts(record['contacts'], `${path}.contacts`, clips);
  const gains: Record<string, number[]> = {};
  const levels = requireRecord(record['gains'], `${path}.gains`);
  for (const [clip, fractions] of Object.entries(contacts)) {
    gains[clip] = requireArray(levels[clip], `${path}.gains.${clip}`).map((gain, index) => requireDecibels(gain, `${path}.gains.${clip}[${index}]`));
    if (gains[clip].length !== fractions.length) throw new SoundRegistryError(`${path}.gains.${clip}: expected a gain for each contact`);
  }
  return {
    cue: record['cue'] === PERSONS_STEPS ? PERSONS_STEPS : requireCue(record['cue'], `${path}.cue`),
    gain: requireDecibels(record['gain'], `${path}.gain`),
    contacts,
    gains,
    whole: requireMark(record['whole'], `${path}.whole`),
  };
}

/** The contacts of each gait clip among `clips`: ascending fractions of it, at least one. */
function parseContacts(raw: unknown, path: string, clips: ReadonlySet<string>): Record<string, number[]> {
  const contacts: Record<string, number[]> = {};
  for (const [clip, value] of Object.entries(requireRecord(raw, path))) {
    const clipPath = `${path}.${clip}`;
    if (!clips.has(clip)) throw new SoundRegistryError(`${clipPath}: no stepping model plays "${clip}"`);
    const fractions = requireArray(value, clipPath).map((fraction, index) => requireFraction(fraction, `${clipPath}[${index}]`));
    if (fractions.length === 0) throw new SoundRegistryError(`${clipPath}: expected a contact`);
    if (fractions.some((fraction, index) => index > 0 && fraction <= fractions[index - 1]!))
      throw new SoundRegistryError(`${clipPath}: expected ascending contacts`);
    contacts[clip] = fractions;
  }
  return contacts;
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

const { requireRecord, requireArray, requireNonEmptyString, requireUniqueIds, requireOneOf, requireMark } = registryReaders(SoundRegistryError);

function requireFraction(value: unknown, path: string): number {
  if (typeof value !== 'number' || !(value >= 0 && value < 1)) {
    throw new SoundRegistryError(`${path}: expected a fraction from 0 up to 1`);
  }
  return value;
}

function requireDecibels(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new SoundRegistryError(`${path}: expected dB`);
  return value;
}

const BOUND_CUES: ReadonlySet<string> = new Set(requiredCueIds());

function requireCue(value: unknown, path: string): CueId {
  const cue = requireNonEmptyString(value, path);
  if (!BOUND_CUES.has(cue)) throw new SoundRegistryError(`${path}: no cue "${cue}"`);
  return cue as CueId;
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
