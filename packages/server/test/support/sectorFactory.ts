import type { Door, Locale, Service } from '@somnio/protocol';
import { NO_LUCK, NO_PROGRESSION, NO_QUESTS, NO_SEEN_GROUND, NO_STATS, OUTDOOR_SPACE_ID, fullPools, headingFromCardinal, rectOutline } from '@somnio/core';
import type { Character, DialogStep, Inventory, ModelRegistry, MonsterSpawn, ObjectModelRule, Point, Sector, SectorNPC } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../../core/test/support/worldFixture.ts';
import { ConnectionOutbox } from '../../src/connection/outbox.ts';
import { loadWorld } from '../../src/sectors/sectorCache.ts';
import type { LoadedWorld } from '../../src/sectors/sectorCache.ts';
import type { RandomSource } from '../../src/world/random.ts';
import { SpaceActor } from '../../src/world/spaceActor.ts';
import type { SpaceActorOptions } from '../../src/world/spaceActor.ts';
import { testLogger } from './logger.ts';

/** A 20 x 20 m outdoor sector at the space's origin unless overridden. */
export function makeSector(name = 'TestSector', overrides: Partial<Sector> = {}): Sector {
  return outdoorSector(name, { x: 0, z: 0 }, overrides);
}

/** Three 20 x 20 m outdoor sectors in a line running east: `West` at x 0, `Middle` at x 20, `East` at x 40. */
export function makeSectorLine(overrides: { west?: Partial<Sector>; middle?: Partial<Sector>; east?: Partial<Sector> } = {}): Sector[] {
  return [
    outdoorSector('West', { x: 0, z: 0 }, overrides.west),
    outdoorSector('Middle', { x: 20, z: 0 }, overrides.middle),
    outdoorSector('East', { x: 40, z: 0 }, overrides.east),
  ];
}

/**
 * The served world over `sectors` and `registry`, the test registry unless given. Every world needs
 * the starter sector, so one is added (a 10 x 10 m interior with its spawn in the middle) unless
 * `sectors` brings its own.
 */
export function makeWorld(sectors: readonly Sector[] = [], registry: ModelRegistry = TEST_REGISTRY): LoadedWorld {
  const all = sectors.some((sector) => sector.name === STARTER_SECTOR)
    ? sectors
    : [...sectors, interiorSector(STARTER_SECTOR, { spawn: { x: 5, z: 5, facing: headingFromCardinal('south') } })];
  return loadWorld(new Map(all.map((sector) => [sector.name, sector])), registry);
}

const prop = (stem: string) => ({ stem, expectedClips: [] });

/**
 * The test registry with four seats, each looking south at yaw 0. A chair has one place, closed
 * behind and never turning. A stool has one, open all round and turning every way. A bench has two,
 * open all round, each turning to its own end and to the back. These three block as their footprints
 * do. A cushion has one place, open all round, never turning, and blocking nothing.
 */
export const SEATED_REGISTRY: ModelRegistry = {
  ...TEST_REGISTRY,
  objectModels: [
    ...TEST_REGISTRY.objectModels,
    {
      id: 'chair',
      model: prop('Chair'),
      footprint: { width: 0.4, depth: 0.4 },
      solidity: 'solid',
      colliders: [rectOutline({ x: -0.2, z: -0.2, width: 0.4, depth: 0.4 })],
      walkSurfaces: [],
      doors: [],
      seats: [{ x: 0, z: 0.05, y: 0.2, facing: 0, open: ['front', 'left', 'right'], turns: [] }],
    },
    {
      id: 'stool',
      model: prop('Stool'),
      footprint: { width: 0.3, depth: 0.3 },
      solidity: 'solid',
      colliders: [rectOutline({ x: -0.15, z: -0.15, width: 0.3, depth: 0.3 })],
      walkSurfaces: [],
      doors: [],
      seats: [{ x: 0, z: 0, y: 0.2, facing: 0, open: ['front', 'back', 'left', 'right'], turns: [1, 2, 3] }],
    },
    {
      id: 'bench',
      model: prop('Bench'),
      footprint: { width: 0.8, depth: 0.4 },
      solidity: 'solid',
      colliders: [rectOutline({ x: -0.4, z: -0.2, width: 0.8, depth: 0.4 })],
      walkSurfaces: [],
      doors: [],
      seats: [
        { x: -0.2, z: 0, y: 0.2, facing: 0, open: ['front', 'back', 'left', 'right'], turns: [2, 3] },
        { x: 0.2, z: 0, y: 0.2, facing: 0, open: ['front', 'back', 'left', 'right'], turns: [1, 2] },
      ],
    },
    {
      id: 'cushion',
      model: prop('Cushion'),
      footprint: { width: 0.4, depth: 0.4 },
      solidity: 'soft',
      colliders: [],
      walkSurfaces: [],
      doors: [],
      seats: [{ x: 0, z: 0, y: 0.1, facing: 0, open: ['front', 'back', 'left', 'right'], turns: [] }],
    },
  ] satisfies ObjectModelRule[],
};

/**
 * A door on a `door` placement of its own at `at`, opening north: its trigger is the 0.58 m of
 * ground north of `at` and it puts an arriving body 0.8 m north of `at`. Spread into a sector's
 * overrides; a door works only when its target points back.
 */
export function makeDoor(id: string, at: Point, target: Door['target']): Pick<Sector, 'placements' | 'doors'> {
  return {
    placements: [{ id: `${id}-frame`, modelId: 'door', ...at, yaw: 0, elevation: 0 }],
    doors: [{ id, placement: `${id}-frame`, anchor: 'main', target }],
  };
}

export function makeNPC(id: string, at: Point, script: Pick<SectorNPC, 'greeting' | 'greetings'> & { dialog?: DialogStep[] }, service?: Service): SectorNPC {
  return {
    id,
    name: 'test-npc',
    characterModelId: 'hero',
    ...at,
    facing: headingFromCardinal('south'),
    ...(script.greeting === undefined ? {} : { greeting: script.greeting }),
    ...(script.greetings === undefined ? {} : { greetings: script.greetings }),
    dialog: script.dialog ?? [],
    ...(service === undefined ? {} : { service }),
  };
}

/** Dialog steps for everyone, one for each text. */
export function unconditionalSteps(...texts: string[]): DialogStep[] {
  return texts.map((text) => ({ text }));
}

/**
 * A spawn whose area is the single point `at`, so the spawn position is independent of the RNG;
 * `size` widens it for placement sampling. A single point keeps its monster from wandering.
 */
export function makeMonsterSpawn(at: Point, size = 0, maxAlive = 1): MonsterSpawn {
  return { id: 'spawn-1', kind: 'ghost', ...at, width: size, depth: size, maxAlive, eliteChance: 0 };
}

/** A spawn whose area, where its monsters wander and walk back into, is a square of side `2 * half` centered on `at`. */
export function makeMonsterGround(at: Point, half: number, maxAlive = 1): MonsterSpawn {
  return { id: 'spawn-1', kind: 'ghost', x: at.x - half, z: at.z - half, width: 2 * half, depth: 2 * half, maxAlive, eliteChance: 0 };
}

/**
 * A source whose every draw lands placement on the center of a `makeMonsterGround` area of the
 * same `half`, so its monster spawns exactly on `at`. Every later roll is near 0, so every strike
 * and swing hits.
 */
export function landsAtCenter(half: number): RandomSource {
  return { nextUInt32: () => Math.round(half * 100) };
}

export function makeCharacter(position: Point, name = 'tester', space: string = OUTDOOR_SPACE_ID): Character {
  return {
    id: crypto.randomUUID(),
    name,
    people: 'vigils',
    space,
    position,
    facing: headingFromCardinal('south'),
    energy: fullPools(NO_STATS),
    progression: NO_PROGRESSION,
    quests: NO_QUESTS,
    luck: NO_LUCK,
    seen: NO_SEEN_GROUND,
    lastSeen: new Date(),
  };
}

/** Rolls that never drop anything, so a nightmare driven off leaves nothing on the ground unless a test asks for drops. */
const NO_DROPS: RandomSource = { nextUInt32: () => 0xffff_ffff };

/** Rolls that never make a critical strike, so a harm or a heal lands at its amount unless a test asks for critical strikes. */
export const NO_CRITS: RandomSource = { nextUInt32: () => 0xffff_ffff };

/** One space of the world on a clock the test advances, and on a wall clock it sets for the bounty board's day. */
export function makeClockedSpace(world: LoadedWorld, spaceId: string = OUTDOOR_SPACE_ID, options: Partial<SpaceActorOptions> = {}) {
  const clock = { ms: 0 };
  const wall = { ms: 0 };
  const space = new SpaceActor(world, spaceId, {
    logger: testLogger(),
    now: () => clock.ms,
    wallNow: () => wall.ms,
    lootRandom: NO_DROPS,
    critRandom: NO_CRITS,
    requestDropSave: () => {},
    ...options,
  });
  return { clock, wall, space };
}

export interface AttachPlayerOptions {
  /** The space the character's row names, for a test that attaches to another space than the outdoor one. */
  spaceId?: string;
  outbox?: ConnectionOutbox;
  worldSeconds?: number;
  /** What the character differs in from a fresh one: its id, as of one who comes back, its people, its pools, what it has grown into, its quests, and the ground it explored. */
  character?: Partial<Pick<Character, 'id' | 'people' | 'energy' | 'progression' | 'quests' | 'seen'>>;
  inventory?: Inventory;
  /** The language NPCs speak to the player in; English unless given. */
  locale?: Locale;
}

/** Attaches a new character at `at`, on an outbox of its own unless one is given. */
export function attachPlayer(space: SpaceActor, at: Point, name = 'tester', options: AttachPlayerOptions = {}) {
  const outbox = options.outbox ?? new ConnectionOutbox(4096);
  const character = { ...makeCharacter(at, name, options.spaceId), ...options.character };
  space.attach(character, options.inventory ?? { coins: 0, equipped: {}, bag: [] }, outbox, options.worldSeconds ?? 0, options.locale ?? 'en');
  return { outbox, character, entityId: character.id };
}
