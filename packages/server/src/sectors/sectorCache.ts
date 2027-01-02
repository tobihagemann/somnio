import { readFileSync, readdirSync, statSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { basename, extname, join } from 'node:path';
import type { Door } from '@somnio/protocol';
import {
  QUEST_IDS,
  SOMNIO_CONSTANTS,
  WorldError,
  buildWorld,
  fixtureCarrierId,
  isQuestId,
  neededQuests,
  npcEntityId,
  parseModelRegistry,
  quest,
  readSectorFile,
  rectContains,
  resolveDoor,
  sectorPointInSpace,
} from '@somnio/core';
import type { Character, ModelRegistry, QuestObjective, ResolvedDoor, Sector, SectorSpawn, World } from '@somnio/core';
import { STARTER_SECTOR } from '@somnio/data';

export type SectorCacheErrorKind = 'unreadable' | 'tooLarge' | 'parseFailed' | 'noSectorsLoaded';

export class SectorCacheError extends Error {
  readonly kind: SectorCacheErrorKind;
  readonly path: string;

  constructor(kind: SectorCacheErrorKind, path: string, message: string) {
    super(message);
    this.name = 'SectorCacheError';
    this.kind = kind;
    this.path = path;
  }
}

const EXTENSION = '.somnio-sector';

/**
 * Reads every `.somnio-sector` file in `directory` (sorted, other entries skipped) and keys each
 * by its extension-stripped filename — the filename-as-sector-id convention door targets rely
 * on. Throws on the first file that is unreadable, too large, or fails to parse, so startup fails
 * closed.
 */
export function loadSectorCache(directory: string): Map<string, Sector> {
  let entries: string[];
  try {
    entries = readdirSync(directory);
  } catch {
    throw new SectorCacheError('unreadable', directory, `sectors directory is unreadable: ${directory}`);
  }
  const sectors = new Map<string, Sector>();
  for (const entry of entries.sort()) {
    if (entry.startsWith('.') || extname(entry) !== EXTENSION) continue;
    const name = basename(entry, EXTENSION);
    const path = join(directory, entry);
    let stats: Stats;
    try {
      stats = statSync(path);
    } catch {
      throw new SectorCacheError('unreadable', path, `sector file is unreadable: ${path}`);
    }
    // Checked before the read, because the reader's own cap runs on text already in memory. Only a
    // regular file's size bounds its read: a FIFO or a device reports 0 and reads without end.
    if (!stats.isFile()) throw new SectorCacheError('unreadable', path, `sector file is not a regular file: ${path}`);
    if (stats.size > SOMNIO_CONSTANTS.maxSectorFileBytes) {
      throw new SectorCacheError('tooLarge', path, `sector file is ${stats.size} bytes, over the ${SOMNIO_CONSTANTS.maxSectorFileBytes}-byte cap: ${path}`);
    }
    let text: string;
    try {
      text = readFileSync(path, 'utf8');
    } catch {
      throw new SectorCacheError('unreadable', path, `sector file is unreadable: ${path}`);
    }
    try {
      sectors.set(name, readSectorFile(text, name));
    } catch (error) {
      throw new SectorCacheError('parseFailed', path, `sector ${name} failed to parse: ${String(error)}`);
    }
  }
  return sectors;
}

/** The world would otherwise boot empty and every login would fail. */
export function requireSectorsLoaded(sectors: ReadonlyMap<string, Sector>, directory: string): void {
  if (sectors.size === 0) {
    throw new SectorCacheError('noSectorsLoaded', directory, `no sectors loaded from ${directory} (expected at least one ${EXTENSION} file)`);
  }
}

/** The sector whose spawn a dreamer who gave up wakes at. */
export const WAKE_SECTOR = 'EdariaInn';

/**
 * What the rules name that the loaded sectors lack. The world loads all the same: without the inn's spawn a
 * dreamer who gives up wakes at the starter spawn, and a quest that names a carrier or a sector not loaded, a
 * place outside the sector it names, more things than the sector holds, or a named elite no sector keeps cannot
 * be taken, passed, or turned in. A nightmare led to a bed it cannot come to, as one off
 * the world's edge, goes home without a sleep.
 */
export function ruleSectorIssues(sectors: ReadonlyMap<string, Sector>): string[] {
  const issues: string[] = [];
  if (sectors.get(WAKE_SECTOR)?.spawn === undefined) issues.push(`sector ${WAKE_SECTOR} has no spawn to wake at`);
  const carriers = new Set(
    [...sectors.values()].flatMap((sector) => [
      ...sector.npcs.map((npc) => npcEntityId(sector.name, npc.id)),
      ...sector.fixtures.map((fixture) => fixtureCarrierId(sector.name, fixture.id)),
    ]),
  );
  for (const questId of QUEST_IDS) {
    const { giver, turnIn, needs, objectives } = quest(questId);
    const named = new Set([giver, turnIn, ...objectives.flatMap((objective) => (objective.kind === 'visit' ? [objective.carrier] : []))]);
    for (const carrier of named) {
      if (!carriers.has(carrier)) issues.push(`the ${questId} quest names carrier ${carrier}, which is not loaded`);
    }
    // The quest table is read from JSON, so a quest it needs is an id no type checked.
    const needed: string[] = needs === undefined ? [] : neededQuests(needs);
    for (const named of needed.filter((candidate) => !isQuestId(candidate))) issues.push(`the ${questId} quest needs quest ${named}, which does not exist`);
    issues.push(...objectives.flatMap((objective) => objectiveIssues(objective, sectors)).map((issue) => `the ${questId} quest ${issue}`));
  }
  return issues;
}

/** What an objective names that the loaded sectors lack: its sector, its place and its bed in it, as many things of its group, or a spawn that keeps its named elite. */
function objectiveIssues(objective: QuestObjective, sectors: ReadonlyMap<string, Sector>): string[] {
  if (objective.kind === 'driveOff' && objective.named !== undefined) {
    const { named } = objective;
    const kept = [...sectors.values()].some(({ monsterSpawns }) => monsterSpawns.some((spawn) => spawn.named === named));
    return kept ? [] : [`names ${named}, which no loaded sector keeps`];
  }
  if (!('sector' in objective) || objective.sector === undefined) return [];
  const sector = sectors.get(objective.sector);
  if (sector === undefined) return [`names sector ${objective.sector}, which is not loaded`];
  const issues: string[] = [];
  const points = { place: 'place' in objective ? objective.place : undefined, bed: 'bed' in objective ? objective.bed : undefined };
  for (const [what, point] of Object.entries(points)) {
    if (point !== undefined && !rectContains({ x: 0, z: 0, ...sector.size }, point)) {
      issues.push(`names a ${what} at (${point.x}, ${point.z}) outside sector ${objective.sector}`);
    }
  }
  const group = 'things' in objective ? objective.things : undefined;
  const wanted = objective.kind === 'handle' ? objective.count : 1;
  const things = sector.things.filter((thing) => thing.group === group && (objective.kind !== 'handle' || thing.verb !== undefined));
  if (group !== undefined && things.length < wanted) {
    issues.push(`asks for ${wanted} things of ${group} in sector ${objective.sector}, which has ${things.length}`);
  }
  return issues;
}

/**
 * The world the server runs: its spaces, the registry their collision and doors resolve through,
 * where a character with nowhere to stand is put, and where a dreamer who gave up wakes.
 */
export interface LoadedWorld extends World {
  registry: ModelRegistry;
  starterSpawn: Pick<Character, 'space' | 'position' | 'facing'>;
  wakeSpawn: LoadedWorld['starterSpawn'];
}

/**
 * Builds the world from the loaded sectors. Throws on a registry that does not parse (falling
 * back to an empty one would serve a world with no collision and every door inert), on a world
 * `buildWorld` refuses, and on a starter sector without a spawn. A world without the inn, or with
 * an inn that has no spawn, wakes its dreamers at the starter spawn.
 */
export function loadWorld(sectors: ReadonlyMap<string, Sector>, rawRegistry: unknown): LoadedWorld {
  const registry = parseModelRegistry(rawRegistry);
  const world = buildWorld([...sectors.values()], registry);
  const starter = sectors.get(STARTER_SECTOR);
  if (starter?.spawn === undefined) throw new WorldError(`starter sector ${STARTER_SECTOR} has no spawn`);
  const spawnIn = (sector: Sector, spawn: SectorSpawn): LoadedWorld['starterSpawn'] => ({
    space: world.sectorSpace.get(sector.name)!,
    position: sectorPointInSpace(sector, spawn),
    facing: spawn.facing,
  });
  const starterSpawn = spawnIn(starter, starter.spawn);
  const inn = sectors.get(WAKE_SECTOR);
  return { ...world, registry, starterSpawn, wakeSpawn: inn?.spawn === undefined ? starterSpawn : spawnIn(inn, inn.spawn) };
}

/** A live door of one of the space's sectors, resolved into the space. */
export function doorIn(world: LoadedWorld, spaceId: string, sectorName: string, doorId: string): { door: Door; resolved: ResolvedDoor } | undefined {
  const sector = world.spaces.get(spaceId)?.sectors.find((candidate) => candidate.name === sectorName);
  const door = sector?.doors.find((candidate) => candidate.id === doorId);
  if (sector === undefined || door === undefined) return undefined;
  const resolved = resolveDoor(sector, door, world.registry);
  return resolved === undefined ? undefined : { door, resolved };
}

/** The door a live door leads to, and its space. The world keeps a door only as half of a sound pair, so both resolve. */
export function counterpartOf(world: LoadedWorld, door: Door): { spaceId: string; resolved: ResolvedDoor } {
  const spaceId = world.sectorSpace.get(door.target.sector)!;
  return { spaceId, resolved: doorIn(world, spaceId, door.target.sector, door.target.door)!.resolved };
}
