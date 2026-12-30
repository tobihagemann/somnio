import {
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  bodyPeople,
  clamp,
  distance,
  gaitMetersPerSecond,
  localizedDialogLine,
  monsterKind,
  npcEntityId,
  outdoorDoorIds,
  peopleBody,
  placedSeats,
  seatAt,
  sectorPointInSpace,
  spaceIdOf,
} from '@somnio/core';
import type { Heading, ModelRegistry, MonsterKind, People, PlacedSeat, Point, Sector, SectorNPC } from '@somnio/core';
import type { Condition, Gait, Outfit, Posture, SpeechKind } from '@somnio/protocol';
import type { RaiseProgress } from '@/client/renderSurface';
import { currentLocale, t } from '@/i18n';
import { ORTHO_RIG, clampedScale, worldMovement } from '@/scene/cameraRig';
import type { ViewSweep } from '@/scene/worldScene';

/**
 * The splash reel: a fixed sequence of short shots of the committed world, staged in the browser
 * with scripted dreamers, NPCs, and nightmares. Positions are in the coordinates of the shot's
 * space, so an outdoor point carries its sector's origin and the North Wood lies at negative `z`.
 */

/** How long the dip to dark between two shots takes, half of it falling and half rising. */
export const DIP_SECONDS = 0.5;

/** The widest pre-login card and the tallest, in CSS pixels; every one is centered. */
export const PRE_LOGIN_CARD = { width: 440, height: 430 } as const;

/**
 * Where the wordmark band runs: from this far below the top edge to this far above the tallest card. The
 * wordmark drawn in it (`.splash-wordmark__image` in `chrome.css`) is no wider than the card, so beside the
 * card's column the world shows from the top edge down.
 */
export const WORDMARK_BAND_INSET = 24;

export interface Viewport {
  width: number;
  height: number;
}

/** A point an actor walks to in a straight line, setting off there `from` seconds into the shot, or as soon as it stands at the point before. */
interface Waypoint extends Point {
  from?: number;
}

/** A dreamer the reel invents, drawn as a player in their people's body and what they wear. Nobody points at them or targets them, so no name shows over them. */
interface PeerActor {
  kind: 'peer';
  id: string;
  name: string;
  people: People;
  outfit: Outfit;
  at: Point;
  facing: Heading;
  gait: Gait;
  path: readonly Waypoint[];
  /** Whom the dreamer turns to wherever they stand, once their path's first leg is walked. */
  faces?: string;
  /** How the dreamer's health stands as they come on, hale unless given. */
  condition?: Condition;
  /** Whether the dreamer comes on ready to strike, as one with slot 1 on stands. */
  attacking?: true;
}

/** Every NPC of a sector as its own records place them, on their seats and at their work. */
interface NPCActors {
  kind: 'npcs';
  sector: string;
}

/** A nightmare of a sector's monster spawn, starting inside its area. */
interface MonsterActor {
  kind: 'monster';
  id: string;
  spawn: { sector: string; id: string };
  at: Point;
  facing: Heading;
  path: readonly Waypoint[];
  faces?: string;
}

/** An actor of the shot before, in the same space, taken over from where the shot before left it. */
interface CarriedActor {
  kind: 'carried';
  id: string;
  path: readonly Waypoint[];
  faces?: string;
  /** Set on a nightmare in a fight or on its way home from one, which runs at its kind's chase speed. */
  chases?: true;
}

type SplashActor = PeerActor | MonsterActor | CarriedActor;

type SplashBeat =
  | { at: number; kind: 'blow'; attacker: string; target: string; hit: boolean }
  | { at: number; kind: 'condition'; id: string; condition: Condition }
  | { at: number; kind: 'raise'; target: string; raise: RaiseProgress | undefined }
  | { at: number; kind: 'speech'; speaker: string; speech: SpeechKind; text: () => string }
  /** The NPC's own first dialog step, said to `listener` as the server would greet them. */
  | { at: number; kind: 'greeting'; npc: string; listener: string };

type SplashCamera =
  /**
   * Keeps `subject`, an actor id or a fixed point, beside the card on `side`, `drop` half-heights
   * below the middle. On a window whose strip beside the card holds less than `span` meters of ground
   * across at `scale`, the camera pulls back. Where that strip is too narrow for any figure, the
   * subject stands under the card instead (`standsUnderCard`).
   */
  | { kind: 'subject'; subject: string | Point; side: 'left' | 'right'; drop: number; scale: { from: number; to: number }; span: number }
  /** A pan with no subject. On a window so wide that more than `across` meters would show to either side of the middle, the camera comes closer, so it ends short of what lies past them. */
  | { kind: 'area'; from: { point: Point; scale: number }; to: { point: Point; scale: number }; across: number };

export interface SplashShot {
  id: string;
  /** `outdoors`, or the name of an interior sector. */
  space: string;
  seconds: number;
  /** The hour lighting the shot, or the hours a time-lapse runs between; past 24 is the next day. */
  hour: number | { from: number; to: number };
  camera: SplashCamera;
  actors: readonly (SplashActor | NPCActors)[];
  beats: readonly SplashBeat[];
}

/** An actor with everything the scene needs to draw it and the script needs to move it. */
export interface StagedActor {
  id: string;
  kind: 'peer' | 'npc' | 'monster';
  characterModelId: string;
  /** A dreamer's people and what they wear, and an NPC's in a people's body; a nightmare has neither. */
  people: People | undefined;
  outfit: Outfit | undefined;
  /** How it sits or lies, or stands ready to strike; `undefined` for one that only stands. */
  posture: Posture | undefined;
  /** A nightmare's kind. */
  monster: MonsterKind | undefined;
  name: string;
  radius: number;
  metersPerSecond: number;
  gait: Gait;
  start: Point;
  facing: Heading;
  path: readonly Waypoint[];
  faces: string | undefined;
  /** How it stands as the shot opens: hale, unless its shot says otherwise or the shot before left it so. */
  condition: Condition;
  /** Whether it came over from the shot before rather than being placed. */
  carried: boolean;
}

type StagedBeat = Exclude<SplashBeat, { kind: 'greeting' }>;

export interface StagedShot extends Omit<SplashShot, 'actors' | 'beats'> {
  sectors: Sector[];
  /** The ids of each sector's doors that open to the outdoors, by sector name. */
  outdoorDoorIds: Map<string, string[]>;
  /** The places to sit in the sectors whose NPCs sit on them. */
  seats: PlacedSeat[];
  actors: StagedActor[];
  beats: StagedBeat[];
}

const AUREL = 'splash:aurel';
const MIRA = 'splash:mira';
const TAMO = 'splash:tamo';
const LINNEA = 'splash:linnea';
const ODO = 'splash:odo';
const PUGNAX = 'npc:EdariaFighterHall/pugnax';
const LIBUS = 'npc:EdariaLibrary/libus';
const QUIETA = 'npc:EdariaInn/quieta';
const WOLF = 'monster:splash-1';
const SECOND_WOLF = 'monster:splash-2';
const THIRD_WOLF = 'monster:splash-3';
const NORTH_WOOD_SPAWN = { sector: 'NorthWood', id: 'spawn-1' };

// The outfits below are what each dreamer wears in every shot they are in: neutral pieces, of the meadow's designs
// (tier 1) in town and the forest's (tier 5) in the North Wood.
const TAMO_OUTFIT: Outfit = [
  { slot: 'head', baseId: 'cap', tier: 1 },
  { slot: 'chest', baseId: 'tunic', tier: 1 },
  { slot: 'legs', baseId: 'trousers', tier: 1 },
  { slot: 'feet', baseId: 'boots', tier: 1 },
];
const LINNEA_OUTFIT: Outfit = [
  { slot: 'chest', baseId: 'tunic', tier: 1 },
  { slot: 'hands', baseId: 'gloves', tier: 1 },
  { slot: 'legs', baseId: 'trousers', tier: 1 },
  { slot: 'feet', baseId: 'boots', tier: 1 },
  { slot: 'neck', baseId: 'amulet', tier: 1 },
];
const ODO_OUTFIT: Outfit = [
  { slot: 'shoulders', baseId: 'shoulders', tier: 1 },
  { slot: 'chest', baseId: 'tunic', tier: 1 },
  { slot: 'legs', baseId: 'trousers', tier: 1 },
  { slot: 'feet', baseId: 'boots', tier: 1 },
  { slot: 'bracelet1', baseId: 'bracelet', tier: 1 },
];
const AUREL_OUTFIT: Outfit = [
  { slot: 'head', baseId: 'cap', tier: 5 },
  { slot: 'shoulders', baseId: 'shoulders', tier: 5 },
  { slot: 'chest', baseId: 'tunic', tier: 5 },
  { slot: 'hands', baseId: 'gloves', tier: 5 },
  { slot: 'legs', baseId: 'trousers', tier: 5 },
  { slot: 'feet', baseId: 'boots', tier: 1 },
  { slot: 'mainHand', baseId: 'sabre', tier: 3 },
  { slot: 'offHand', baseId: 'buckler', tier: 1 },
];
const MIRA_OUTFIT: Outfit = [
  { slot: 'chest', baseId: 'tunic', tier: 5 },
  { slot: 'legs', baseId: 'trousers', tier: 5 },
  { slot: 'feet', baseId: 'boots', tier: 5 },
  { slot: 'neck', baseId: 'amulet', tier: 5 },
  { slot: 'bracelet1', baseId: 'bracelet', tier: 5 },
  { slot: 'bracelet2', baseId: 'bracelet', tier: 5 },
  { slot: 'offHand', baseId: 'moonstone', tier: 1 },
];

/** Where the town's shot opens and the time-lapse ends, so the reel's end runs into its start. */
const TOWN_VIEW = { point: { x: 27, z: 14 }, scale: 8.5 };
/** How far the town's pictures reach to either side: up to the corner of the wall by the Library, past which there is no land. */
const TOWN_ACROSS = 15.2;

/** The reel in the order it plays. Every scripted path is a straight run between points the reel test proves legal. */
export const SPLASH_REEL: readonly SplashShot[] = [
  {
    id: 'town',
    space: OUTDOOR_SPACE_ID,
    seconds: 7,
    hour: 10,
    camera: { kind: 'area', from: TOWN_VIEW, to: { point: { x: 27.9, z: 15.3 }, scale: 8.5 }, across: TOWN_ACROSS },
    actors: [
      { kind: 'npcs', sector: 'EdariaSquare' },
      {
        kind: 'peer',
        id: TAMO,
        name: 'Tamo',
        people: 'sopors',
        outfit: TAMO_OUTFIT,
        at: { x: 20, z: 1.6 },
        facing: 0,
        gait: 'jog',
        path: [
          { x: 20.2, z: 8 },
          { x: 20, z: 13 },
          { x: 20.9, z: 15.6 },
        ],
      },
      {
        kind: 'peer',
        id: LINNEA,
        name: 'Linnea',
        people: 'lumina',
        outfit: LINNEA_OUTFIT,
        at: { x: 41.5, z: 20.8 },
        facing: 270,
        gait: 'jog',
        path: [
          { x: 36, z: 20.4 },
          { x: 30.5, z: 19.6 },
          { x: 27.4, z: 18.6 },
          { x: 25.6, z: 21.4 },
          { x: 24, z: 21.8 },
        ],
      },
      {
        kind: 'peer',
        id: ODO,
        name: 'Odo',
        people: 'umbrae',
        outfit: ODO_OUTFIT,
        at: { x: 20.4, z: 36.2 },
        facing: 180,
        gait: 'run',
        path: [
          { x: 20.6, z: 27 },
          { x: 24, z: 22.6 },
          { x: 24.4, z: 19.6 },
          { x: 23.3, z: 17.2 },
        ],
      },
    ],
    beats: [],
  },
  {
    id: 'follow-dreamer',
    space: OUTDOOR_SPACE_ID,
    seconds: 7,
    hour: 11,
    camera: { kind: 'subject', subject: AUREL, side: 'right', drop: 0.1, scale: { from: 6, to: 6 }, span: 1.25 },
    actors: [
      { kind: 'npcs', sector: 'EdariaSquare' },
      {
        kind: 'peer',
        id: AUREL,
        name: 'Aurel',
        people: 'vigils',
        outfit: AUREL_OUTFIT,
        at: { x: 20.2, z: 2.6 },
        facing: 348,
        gait: 'jog',
        path: [
          { x: 19.5, z: 6 },
          { x: 19, z: 10 },
          { x: 19.6, z: 13.8 },
        ],
      },
    ],
    beats: [],
  },
  {
    id: 'npc-greeting',
    space: 'EdariaFighterHall',
    seconds: 7,
    hour: 12,
    camera: { kind: 'subject', subject: PUGNAX, side: 'right', drop: 0.05, scale: { from: 5, to: 5 }, span: 2 },
    actors: [
      { kind: 'npcs', sector: 'EdariaFighterHall' },
      {
        kind: 'peer',
        id: MIRA,
        name: 'Mira',
        people: 'lumina',
        outfit: MIRA_OUTFIT,
        at: { x: 4.48, z: 5.6 },
        facing: 180,
        gait: 'jog',
        path: [{ x: 4.04, z: 2.4 }],
        faces: PUGNAX,
      },
    ],
    beats: [{ at: 2.1, kind: 'greeting', npc: PUGNAX, listener: 'Mira' }],
  },
  {
    id: 'speech',
    space: OUTDOOR_SPACE_ID,
    seconds: 8,
    hour: 14,
    camera: { kind: 'subject', subject: { x: 22.6, z: 24.6 }, side: 'right', drop: 0.16, scale: { from: 6.5, to: 6.5 }, span: 1.5 },
    actors: [
      { kind: 'npcs', sector: 'EdariaSquare' },
      { kind: 'peer', id: TAMO, name: 'Tamo', people: 'sopors', outfit: TAMO_OUTFIT, at: { x: 22.24, z: 23.94 }, facing: 50, gait: 'jog', path: [] },
      { kind: 'peer', id: LINNEA, name: 'Linnea', people: 'lumina', outfit: LINNEA_OUTFIT, at: { x: 22.29, z: 24.89 }, facing: 110, gait: 'jog', path: [] },
      { kind: 'peer', id: ODO, name: 'Odo', people: 'umbrae', outfit: ODO_OUTFIT, at: { x: 23.11, z: 24.31 }, facing: 320, gait: 'jog', path: [] },
    ],
    beats: [
      { at: 0.4, kind: 'speech', speaker: TAMO, speech: 'say', text: () => t('Anyone up for the North Wood?') },
      { at: 2.4, kind: 'speech', speaker: ODO, speech: 'yell', text: () => t('Watch out, nightmares around!') },
      { at: 5.4, kind: 'speech', speaker: LINNEA, speech: 'whisper', text: () => t('Meet me at the inn.') },
    ],
  },
  {
    id: 'follow-nightmare',
    space: OUTDOOR_SPACE_ID,
    seconds: 6,
    hour: 13,
    camera: { kind: 'subject', subject: WOLF, side: 'right', drop: -0.1, scale: { from: 5, to: 5 }, span: 3.5 },
    actors: [
      {
        kind: 'monster',
        id: WOLF,
        spawn: NORTH_WOOD_SPAWN,
        at: { x: 25.8, z: -51.3 },
        facing: 315,
        path: [
          { x: 24.7, z: -50.2 },
          { x: 24.9, z: -48.8 },
          { x: 25.69, z: -47.63 },
        ],
      },
      { kind: 'monster', id: SECOND_WOLF, spawn: NORTH_WOOD_SPAWN, at: { x: 24.3, z: -51.6 }, facing: 46, path: [{ x: 26.5, z: -49.47, from: 0.9 }] },
      {
        kind: 'monster',
        id: THIRD_WOLF,
        spawn: NORTH_WOOD_SPAWN,
        at: { x: 23, z: -49.4 },
        facing: 11,
        path: [
          { x: 23.4, z: -47.4 },
          { x: 24.55, z: -45.92 },
        ],
      },
    ],
    beats: [],
  },
  {
    id: 'combat',
    space: OUTDOOR_SPACE_ID,
    seconds: 8,
    hour: 13,
    camera: { kind: 'subject', subject: { x: 24.6, z: -48.9 }, side: 'right', drop: -0.08, scale: { from: 5, to: 5 }, span: 4.95 },
    actors: [
      {
        kind: 'peer',
        id: AUREL,
        name: 'Aurel',
        people: 'vigils',
        outfit: AUREL_OUTFIT,
        at: { x: 21.1, z: -51.9 },
        facing: 24,
        gait: 'jog',
        path: [{ x: 22.1, z: -49.7 }],
        faces: WOLF,
        condition: 'wounded',
        attacking: true,
      },
      { kind: 'carried', id: WOLF, path: [{ x: 22.82, z: -49.45, from: 1.2 }], faces: AUREL, chases: true },
      {
        kind: 'carried',
        id: SECOND_WOLF,
        path: [
          { x: 22.72, z: -50.15, from: 2.2 },
          { x: 26.5, z: -49.47, from: 6.9 },
        ],
        faces: AUREL,
        chases: true,
      },
      {
        kind: 'carried',
        id: THIRD_WOLF,
        path: [
          { x: 22.33, z: -48.95, from: 2.2 },
          { x: 24.55, z: -45.92, from: 6.9 },
        ],
        faces: AUREL,
        chases: true,
      },
      {
        kind: 'peer',
        id: MIRA,
        name: 'Mira',
        people: 'lumina',
        outfit: MIRA_OUTFIT,
        at: { x: 20.6, z: -34.5 },
        facing: 195,
        gait: 'run',
        path: [
          { x: 18.6, z: -41.5, from: 3.06 },
          { x: 19.4, z: -45 },
          { x: 20.6, z: -48.6 },
          { x: 21.59, z: -50.26 },
        ],
      },
    ],
    beats: [
      { at: 2.1, kind: 'blow', attacker: WOLF, target: AUREL, hit: true },
      { at: 2.1, kind: 'condition', id: AUREL, condition: 'hurt' },
      { at: 2.3, kind: 'blow', attacker: AUREL, target: WOLF, hit: true },
      { at: 2.3, kind: 'condition', id: WOLF, condition: 'wounded' },
      { at: 3.2, kind: 'blow', attacker: WOLF, target: AUREL, hit: false },
      { at: 3.3, kind: 'blow', attacker: AUREL, target: WOLF, hit: true },
      { at: 3.3, kind: 'condition', id: WOLF, condition: 'failing' },
      { at: 3.4, kind: 'blow', attacker: THIRD_WOLF, target: AUREL, hit: false },
      { at: 3.5, kind: 'blow', attacker: SECOND_WOLF, target: AUREL, hit: true },
      { at: 4.3, kind: 'blow', attacker: WOLF, target: AUREL, hit: true },
      { at: 4.3, kind: 'blow', attacker: AUREL, target: WOLF, hit: false },
      { at: 4.5, kind: 'blow', attacker: THIRD_WOLF, target: AUREL, hit: true },
      { at: 4.5, kind: 'condition', id: AUREL, condition: 'failing' },
      { at: 4.6, kind: 'blow', attacker: SECOND_WOLF, target: AUREL, hit: false },
      { at: 5.3, kind: 'blow', attacker: AUREL, target: WOLF, hit: true },
      { at: 5.3, kind: 'condition', id: WOLF, condition: 'fallen' },
      { at: 5.6, kind: 'blow', attacker: THIRD_WOLF, target: AUREL, hit: false },
      { at: 5.7, kind: 'blow', attacker: SECOND_WOLF, target: AUREL, hit: true },
      { at: 6.3, kind: 'blow', attacker: AUREL, target: SECOND_WOLF, hit: false },
      { at: 6.7, kind: 'blow', attacker: THIRD_WOLF, target: AUREL, hit: true },
      { at: 6.8, kind: 'blow', attacker: SECOND_WOLF, target: AUREL, hit: true },
      { at: 6.8, kind: 'condition', id: AUREL, condition: 'fallen' },
    ],
  },
  {
    id: 'raise',
    space: OUTDOOR_SPACE_ID,
    seconds: 8,
    hour: 13,
    camera: { kind: 'subject', subject: { x: 24.6, z: -48.9 }, side: 'right', drop: -0.08, scale: { from: 5, to: 5 }, span: 4.95 },
    actors: [
      { kind: 'carried', id: AUREL, path: [], faces: MIRA },
      { kind: 'carried', id: WOLF, path: [] },
      { kind: 'carried', id: SECOND_WOLF, path: [{ x: 26.5, z: -49.47 }], chases: true },
      { kind: 'carried', id: THIRD_WOLF, path: [{ x: 24.55, z: -45.92 }], chases: true },
      { kind: 'carried', id: MIRA, path: [{ x: 21.59, z: -50.26 }], faces: AUREL },
    ],
    beats: [
      { at: 0.6, kind: 'raise', target: AUREL, raise: { progress: 0, seconds: 6 } },
      { at: 6.6, kind: 'condition', id: AUREL, condition: 'hurt' },
      { at: 6.6, kind: 'raise', target: AUREL, raise: undefined },
    ],
  },
  {
    id: 'inn',
    space: 'EdariaInn',
    seconds: 6,
    hour: 12,
    camera: { kind: 'subject', subject: { x: 7.6, z: 1.8 }, side: 'left', drop: 0, scale: { from: 5, to: 5 }, span: 2.6 },
    actors: [
      { kind: 'npcs', sector: 'EdariaInn' },
      {
        kind: 'peer',
        id: ODO,
        name: 'Odo',
        people: 'umbrae',
        outfit: ODO_OUTFIT,
        at: { x: 7.04, z: 6.6 },
        facing: 180,
        gait: 'jog',
        path: [
          { x: 7.1, z: 4.2 },
          { x: 8.42, z: 2.95 },
        ],
        faces: QUIETA,
      },
    ],
    beats: [{ at: 2.4, kind: 'greeting', npc: QUIETA, listener: 'Odo' }],
  },
  {
    id: 'library',
    space: 'EdariaLibrary',
    seconds: 6,
    hour: 12,
    camera: { kind: 'subject', subject: { x: 6.3, z: 4.75 }, side: 'right', drop: 0.15, scale: { from: 5, to: 5 }, span: 2.5 },
    actors: [
      { kind: 'npcs', sector: 'EdariaLibrary' },
      {
        kind: 'peer',
        id: LINNEA,
        name: 'Linnea',
        people: 'lumina',
        outfit: LINNEA_OUTFIT,
        at: { x: 4.8, z: 6.4 },
        facing: 180,
        gait: 'jog',
        path: [{ x: 5.15, z: 4.95 }],
        faces: LIBUS,
      },
    ],
    beats: [{ at: 1.4, kind: 'greeting', npc: LIBUS, listener: 'Linnea' }],
  },
  {
    id: 'time-lapse',
    space: OUTDOOR_SPACE_ID,
    seconds: 8,
    hour: { from: 16, to: 34 },
    camera: { kind: 'area', from: { point: { x: 25.9, z: 12.4 }, scale: 8.5 }, to: TOWN_VIEW, across: TOWN_ACROSS },
    actors: [{ kind: 'npcs', sector: 'EdariaSquare' }],
    beats: [],
  },
];

/**
 * Resolves every shot against the sectors: its space's sectors with their doors to the outdoors,
 * each actor with its model, radius, speed, and where it stands as the shot opens, and each
 * greeting as the line it says. Throws on a reference the sectors or the shot before do not hold.
 */
export function stageReel(reel: readonly SplashShot[], sectors: readonly Sector[], registry: ModelRegistry): StagedShot[] {
  const staged: StagedShot[] = [];
  for (const shot of reel) {
    const previous = staged.at(-1);
    const spaceSectors = sectors.filter((sector) => spaceIdOf(sector) === shot.space);
    if (spaceSectors.length === 0) throw new Error(`splash shot ${shot.id}: no sectors in space ${shot.space}`);
    const seats: PlacedSeat[] = [];
    const actors = shot.actors.flatMap((actor) => {
      if (actor.kind !== 'npcs') return [stageActor(actor, shot, previous, spaceSectors, registry)];
      const sector = spaceSectors.find((candidate) => candidate.name === actor.sector);
      if (sector === undefined) throw new Error(`splash shot ${shot.id}: no sector ${actor.sector}`);
      if (sector.npcs.some((npc) => npc.pose === 'seated')) seats.push(...placedSeats(sector, registry));
      return sector.npcs.map((npc) => stageNPC(npc, sector, seats, registry));
    });
    const beats = shot.beats.map((beat): StagedBeat => {
      if (beat.kind !== 'greeting') return beat;
      const npc = findNPC(spaceSectors, beat.npc);
      if (npc === undefined) throw new Error(`splash shot ${shot.id}: no NPC ${beat.npc}`);
      return {
        at: beat.at,
        kind: 'speech',
        speaker: beat.npc,
        speech: 'say',
        text: () => localizedDialogLine(npc.greeting ?? '', currentLocale(), beat.listener),
      };
    });
    const outdoorDoors = new Map(spaceSectors.map((sector) => [sector.name, outdoorDoorIds(sector, sectors)]));
    staged.push({ ...shot, sectors: spaceSectors, outdoorDoorIds: outdoorDoors, seats, actors, beats });
  }
  return staged;
}

function stageActor(actor: SplashActor, shot: SplashShot, previous: StagedShot | undefined, sectors: readonly Sector[], registry: ModelRegistry): StagedActor {
  switch (actor.kind) {
    case 'peer':
      return {
        id: actor.id,
        kind: 'peer',
        characterModelId: peopleBody(registry, actor.people) ?? '',
        people: actor.people,
        outfit: actor.outfit,
        posture: actor.attacking && { attacking: true },
        monster: undefined,
        name: actor.name,
        radius: SOMNIO_CONSTANTS.playerRadius,
        metersPerSecond: gaitMetersPerSecond(actor.gait),
        gait: actor.gait,
        start: actor.at,
        facing: actor.facing,
        path: actor.path,
        faces: actor.faces,
        condition: actor.condition ?? 'hale',
        carried: false,
      };
    case 'monster': {
      const sector = sectors.find((candidate) => candidate.name === actor.spawn.sector);
      const spawn = sector?.monsterSpawns.find((candidate) => candidate.id === actor.spawn.id);
      if (spawn === undefined) throw new Error(`splash shot ${shot.id}: no monster spawn ${actor.spawn.sector}/${actor.spawn.id}`);
      const kind = monsterKind(spawn.kind);
      return {
        id: actor.id,
        kind: 'monster',
        characterModelId: kind.characterModelId,
        people: undefined,
        outfit: undefined,
        posture: undefined,
        monster: kind,
        name: kind.name,
        radius: kind.radius,
        metersPerSecond: kind.strollMetersPerSecond,
        gait: 'walk',
        start: actor.at,
        facing: actor.facing,
        path: actor.path,
        faces: actor.faces,
        condition: 'hale',
        carried: false,
      };
    }
    case 'carried': {
      const before = previous?.space === shot.space ? previous.actors.find((candidate) => candidate.id === actor.id) : undefined;
      if (previous === undefined || before === undefined) throw new Error(`splash shot ${shot.id}: ${actor.id} is not in the shot before`);
      return {
        ...before,
        ...(actor.chases && before.monster !== undefined && { metersPerSecond: before.monster.chaseMetersPerSecond, gait: 'run' as const }),
        start: pathPoint(before, previous.seconds),
        path: actor.path,
        faces: actor.faces,
        condition: conditionAfter(previous, before),
        carried: true,
      };
    }
  }
}

function stageNPC(npc: SectorNPC, sector: Sector, seats: readonly PlacedSeat[], registry: ModelRegistry): StagedActor {
  const start = sectorPointInSpace(sector, npc);
  const seat = npc.pose === 'seated' ? seatAt(seats, start) : undefined;
  const facing = seat?.facing ?? npc.facing;
  return {
    id: npcEntityId(sector.name, npc.id),
    kind: 'npc',
    characterModelId: npc.characterModelId,
    people: bodyPeople(registry, npc.characterModelId),
    outfit: npc.outfit,
    posture: npc.pose && { pose: npc.pose, ...(seat && { seat: seat.ref }), ...(npc.pose === 'sitting' && { facing }) },
    monster: undefined,
    name: npc.name,
    radius: SOMNIO_CONSTANTS.npcRadius,
    metersPerSecond: 0,
    gait: 'walk',
    start,
    facing,
    path: [],
    faces: undefined,
    condition: 'hale',
    carried: false,
  };
}

function findNPC(sectors: readonly Sector[], id: string): Sector['npcs'][number] | undefined {
  for (const sector of sectors) {
    const npc = sector.npcs.find((candidate) => npcEntityId(sector.name, candidate.id) === id);
    if (npc !== undefined) return npc;
  }
  return undefined;
}

/** How an actor stands once its shot has played through. */
function conditionAfter(shot: StagedShot, actor: StagedActor): Condition {
  let condition = actor.condition;
  for (const beat of shot.beats) {
    if (beat.kind === 'condition' && beat.id === actor.id) condition = beat.condition;
  }
  return condition;
}

/** The legs of an actor's path, walked at its own speed, with the seconds into the shot it sets off on each and arrives. */
function pathLegs(actor: StagedActor): { from: Point; to: Point; setsOff: number; arrives: number }[] {
  let from = actor.start;
  let arrived = 0;
  return actor.path.map((to) => {
    const setsOff = Math.max(arrived, to.from ?? 0);
    const leg = { from, to, setsOff, arrives: setsOff + distance(from, to) / actor.metersPerSecond };
    from = to;
    arrived = leg.arrives;
    return leg;
  });
}

/** Where an actor stands `seconds` into its shot, waiting before each leg of its path it has yet to set off on and stopping at the end. */
export function pathPoint(actor: StagedActor, seconds: number): Point {
  const legs = pathLegs(actor);
  const leg = legs.find(({ arrives }) => seconds < arrives);
  if (leg === undefined) {
    const { x, z } = legs.at(-1)?.to ?? actor.start;
    return { x, z };
  }
  const share = Math.max((seconds - leg.setsOff) / (leg.arrives - leg.setsOff), 0);
  return { x: leg.from.x + (leg.to.x - leg.from.x) * share, z: leg.from.z + (leg.to.z - leg.from.z) * share };
}

/** The seconds into its shot at which an actor has walked its whole path. */
export function pathSeconds(actor: StagedActor): number {
  return pathTurns(actor).at(-1) ?? 0;
}

/** Eases in and out, so a push-in, a pan, or a run through the hours starts and settles gently. */
function eased(share: number): number {
  const clamped = clamp(share, 0, 1);
  return clamped * clamped * (3 - 2 * clamped);
}

/** The narrowest strip beside the card a shot's subject stands in, in CSS pixels: about as wide as a pair at the closest scale. */
const NARROWEST_STRIP = 90;
/** How far up the room under the card its subject stands, from the window's foot: a little below its middle, for their head and what they say. */
const UNDER_CARD_ABOVE_FOOT = 0.35;

/** Whether a shot's subject stands under the card: the strips beside it are too narrow for a figure, and there is more room below. */
function standsUnderCard(viewport: Viewport): boolean {
  const beside = (viewport.width - PRE_LOGIN_CARD.width) / 2;
  return beside < NARROWEST_STRIP && (viewport.height - PRE_LOGIN_CARD.height) / 2 > Math.max(beside, 0);
}

/**
 * The camera focus that draws `subject` beside the card: horizontally midway between the widest
 * card's edge and the viewport's edge on `side`, and `drop` half-heights below the middle. On a
 * viewport with no room beside the card it stands under it, in the middle. Screen axes run `x` right
 * and `y` down. A screen-down distance on the ground is longer than on the screen by 1/sin(pitch),
 * because the camera looks down at the ground at that pitch.
 */
export function shotFocus(subject: Point, side: 'left' | 'right', drop: number, scale: number, viewport: Viewport): Point {
  const halfHeight = viewport.height / 2;
  const under = standsUnderCard(viewport);
  const across = under ? 0 : (PRE_LOGIN_CARD.width / 2 + viewport.width / 2) / 2;
  const x = ((side === 'right' ? 1 : -1) * across) / halfHeight;
  const y = under ? 1 - UNDER_CARD_ABOVE_FOOT * (1 - PRE_LOGIN_CARD.height / viewport.height) : drop;
  const pitch = (ORTHO_RIG.pitchDegrees * Math.PI) / 180;
  const offset = worldMovement(x * scale, (y * scale) / Math.sin(pitch));
  return { x: subject.x - offset.dx, z: subject.z - offset.dz };
}

/** Where the camera looks and at what scale, `seconds` into a shot. Its scale is clamped as the scene clamps it, so the focus puts the subject where the scene draws it. */
export function shotFraming(shot: StagedShot, seconds: number, viewport: Viewport): { focus: Point; scale: number } {
  const share = eased(seconds / shot.seconds);
  const camera = shot.camera;
  if (camera.kind === 'area') {
    const lerp = (from: number, to: number): number => from + (to - from) * share;
    return {
      focus: { x: lerp(camera.from.point.x, camera.to.point.x), z: lerp(camera.from.point.z, camera.to.point.z) },
      scale: clampedScale(Math.min(lerp(camera.from.scale, camera.to.scale), (camera.across * viewport.height) / viewport.width)),
    };
  }
  // Beside a card at least as wide as the window there is no strip, so the camera pulls back as far as it goes.
  const strip = standsUnderCard(viewport) ? viewport.width : (viewport.width - PRE_LOGIN_CARD.width) / 2;
  const floor = strip > 0 ? (camera.span * viewport.height) / (2 * strip) : ORTHO_RIG.maxScale;
  const scale = clampedScale(Math.max(camera.scale.from + (camera.scale.to - camera.scale.from) * share, floor));
  return { focus: shotFocus(subjectPoint(shot, camera.subject, seconds), camera.side, camera.drop, scale, viewport), scale };
}

/**
 * The ground a shot's camera sweeps, as `WorldScene.framesSector` reads it. Between the moments its
 * subject turns a corner of its path or stops, the subject moves in a straight line, so the focus moves
 * along the leg between the framings at those moments. It strays off that leg only by as much as its
 * offset beside the card changes with the scale over the leg, since its scale eases rather than moving
 * evenly. A pan's focus moves along its one leg exactly.
 */
export function shotSweep(shot: StagedShot, viewport: Viewport): ViewSweep {
  const camera = shot.camera;
  const turns = camera.kind === 'subject' && typeof camera.subject === 'string' ? pathTurns(subjectActor(shot, camera.subject)) : [];
  const moments = [0, ...turns.filter((seconds) => seconds > 0 && seconds < shot.seconds), shot.seconds];
  const framings = moments.map((seconds) => shotFraming(shot, seconds, viewport));
  // How far the focus stands from the subject a meter of scale.
  const offset = camera.kind === 'subject' ? distance(shotFocus({ x: 0, z: 0 }, camera.side, camera.drop, 1, viewport), { x: 0, z: 0 }) : 0;
  return {
    legs: framings.slice(1).map((to, index) => {
      const from = framings[index]!;
      return { from: from.focus, to: to.focus, stray: Math.abs(to.scale - from.scale) * offset };
    }),
    scale: Math.max(...framings.map((framing) => framing.scale)),
    aspect: viewport.width / viewport.height,
    worldSeconds: { from: shotWorldSeconds(shot, 0), to: shotWorldSeconds(shot, shot.seconds) },
  };
}

/** The seconds into its shot at which an actor reaches each point of its path. */
export function pathTurns(actor: StagedActor): number[] {
  return pathLegs(actor).map(({ arrives }) => arrives);
}

/** Where a shot's subject stands `seconds` in: its actor's place on its path, or the fixed point it names. */
function subjectPoint(shot: StagedShot, subject: string | Point, seconds: number): Point {
  return typeof subject === 'string' ? pathPoint(subjectActor(shot, subject), seconds) : subject;
}

function subjectActor(shot: StagedShot, id: string): StagedActor {
  const actor = shot.actors.find((candidate) => candidate.id === id);
  if (actor === undefined) throw new Error(`splash shot ${shot.id}: no subject ${id}`);
  return actor;
}

/** The world seconds lighting a shot `seconds` in. */
export function shotWorldSeconds(shot: StagedShot, seconds: number): number {
  const hour = typeof shot.hour === 'number' ? shot.hour : shot.hour.from + (shot.hour.to - shot.hour.from) * eased(seconds / shot.seconds);
  return hour * 3600;
}
