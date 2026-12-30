import {
  SERVICES,
  SOMNIO_PROTOCOL_CONSTANTS,
  WireDecodingError,
  decodeNPCOutfit,
  decodeSectorView,
  encodeSectorView,
  isAbsent,
  mapArray,
  mapRecords,
  requireFloat,
  requireId,
  requireInt32,
  requireMeters,
  requireNested,
  requireObject,
  requirePositiveMeters,
  requireString,
  requireStringEnum,
  requireUnitInterval,
  utf8ByteLength,
} from '@somnio/protocol';
import type { Outfit } from '@somnio/protocol';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { rectContains } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import { heading } from './heading.ts';
import { isBaseItemId, itemLabelKey, slotsFor } from './items.ts';
import { MONSTER_KIND_IDS, callPoints, isEggKindId, isSummonedKindId, rotationMoves } from './monsterKinds.ts';
import { NAMED_ELITE_IDS, namedElite } from './namedElites.ts';
import { LISTENER_ROLES, QUEST_STANDINGS, dialogLineFits, dialogLineInBudget, listenerRolesFor } from './npcDialog.ts';
import type { DialogCondition, DialogStep, ListenerRole } from './npcDialog.ts';
import { PEOPLES } from './people.ts';
import { QUEST_IDS } from './quests.ts';
import { NPC_POSES, SPAWN_HOURS } from './sector.ts';
import type { Hatches, MonsterSpawn, PeopleGreeting, Sector, SectorNPC, SectorSpawn } from './sector.ts';

/**
 * The `.somnio-sector` disk codec: the sector view the wire carries plus the server-side content, as plain JSON
 * with recursively sorted keys, a 2-space indent, and a trailing newline. Defaults are left out (`yaw` and
 * `elevation` at 0, a mark's `opacity` at 1, a spawn's `eliteChance` at 0, empty record arrays and marks, an
 * NPC's empty `dialog`, `greetings`, and `outfit`, an unset `spawn`, `service`, `greeting`, `pose`, `wokenBy`,
 * step `when`, or a monster spawn's `route`, `hours`, `respawnSeconds`, `named`, or `hatches`), so an unedited
 * open-and-save is byte-stable.
 *
 * The sector name is never part of the JSON: it is the filename, supplied by the reader.
 */

/** One error type for both directions of the codec. */
export class SectorFileError extends Error {
  readonly reason: string;

  constructor(reason: string) {
    super(reason);
    this.name = 'SectorFileError';
    this.reason = reason;
  }
}

export function readSectorFile(text: string, name: string): Sector {
  // UTF-8 bytes, not UTF-16 code units.
  const byteCount = utf8ByteLength(text);
  if (byteCount > SOMNIO_CONSTANTS.maxSectorFileBytes) {
    throw new SectorFileError(`sector file size out of range: ${byteCount} bytes`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new SectorFileError(`sector file is not valid JSON: ${String(error)}`);
  }
  try {
    const root = requireObject(parsed, 'sector');
    const view = decodeSectorView({ ...root, name }, 'sector');
    const ground = { x: 0, z: 0, ...view.size };
    const npcs = mapRecords(root, 'npcs', 'sector', SOMNIO_CONSTANTS.maxSectorNPCs, decodeNPC);
    npcs.forEach((npc, index) => {
      if (!rectContains(ground, npc)) {
        throw new WireDecodingError(`sector.npcs[${index}]`, `stands outside the sector at (${npc.x}, ${npc.z})`);
      }
      if (npc.wokenBy !== undefined && !view.things.some((thing) => thing.id === npc.wokenBy)) {
        throw new WireDecodingError(`sector.npcs[${index}].wokenBy`, `no thing "${npc.wokenBy}" in this sector`);
      }
    });
    const monsterSpawns = mapRecords(root, 'monsterSpawns', 'sector', SOMNIO_CONSTANTS.maxSectorMonsterSpawns, decodeMonsterSpawn);
    monsterSpawns.forEach((spawn, index) => {
      const path = `sector.monsterSpawns[${index}]`;
      requireOnGround(spawn, path, ground);
      const calmedBy = spawn.hatches?.calmedBy;
      if (calmedBy !== undefined && !view.things.some((thing) => thing.group === calmedBy)) {
        throw new WireDecodingError(`${path}.hatches.calmedBy`, `no thing of the group "${calmedBy}" in this sector`);
      }
    });
    return {
      ...view,
      ...(isAbsent(root, 'spawn') ? {} : { spawn: decodeSpawn(requireNested(root, 'spawn', 'sector'), 'sector.spawn') }),
      npcs,
      monsterSpawns,
    };
  } catch (error) {
    if (error instanceof WireDecodingError) throw new SectorFileError(error.message);
    throw error;
  }
}

function decodeSpawn(container: Record<string, unknown>, path: string): SectorSpawn {
  return {
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: heading(requireFloat(container, 'facing', path)),
  };
}

function decodeNPC(container: Record<string, unknown>, path: string): SectorNPC {
  // The reader ignores keys it does not know, so an old file would read as an NPC with nothing to say, and the next save would write that out.
  if (Object.hasOwn(container, 'dialogScript')) {
    throw new WireDecodingError(`${path}.dialogScript`, 'replaced by "dialog", a list of steps');
  }
  const service = isAbsent(container, 'service') ? undefined : requireStringEnum(container, 'service', path, SERVICES);
  const listenerRoles = listenerRolesFor(service);
  return {
    id: requireId(container, 'id', path),
    name: requireString(container, 'name', path),
    characterModelId: requireString(container, 'characterModelId', path),
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    facing: heading(requireFloat(container, 'facing', path)),
    ...(isAbsent(container, 'greeting') ? {} : { greeting: requireDialogLine(container, 'greeting', path) }),
    ...decodeGreetings(container, path),
    dialog: isAbsent(container, 'dialog')
      ? []
      : mapArray(container, 'dialog', path, SOMNIO_CONSTANTS.maxNPCDialogSteps, (step, stepPath) => decodeDialogStep(step, stepPath, listenerRoles)),
    ...(service === undefined ? {} : { service }),
    ...decodeNPCWorn(container, path),
    ...decodeNPCPose(container, path),
  };
}

function decodeNPCPose(container: Record<string, unknown>, path: string): Pick<SectorNPC, 'pose' | 'wokenBy'> {
  if (isAbsent(container, 'pose')) {
    if (!isAbsent(container, 'wokenBy')) throw new WireDecodingError(`${path}.wokenBy`, 'only one lying down is woken');
    return {};
  }
  const pose = requireStringEnum(container, 'pose', path, NPC_POSES);
  if (isAbsent(container, 'wokenBy')) return { pose };
  if (pose !== 'lying') throw new WireDecodingError(`${path}.wokenBy`, 'only one lying down is woken');
  return { pose, wokenBy: requireId(container, 'wokenBy', path) };
}

/**
 * What an NPC wears and holds, left out when it wears nothing: each item a base worn in a slot it
 * fits, in a design that exists, and each NPC-only piece by its wear id.
 */
function decodeNPCWorn(container: Record<string, unknown>, path: string): { outfit?: Outfit } {
  if (isAbsent(container, 'outfit')) return {};
  const outfit = decodeNPCOutfit(container, 'outfit', path);
  outfit.forEach((piece, index) => {
    if (piece.baseId === undefined) return;
    const { slot, baseId, tier, line } = piece;
    const piecePath = `${path}.outfit[${index}]`;
    if (!isBaseItemId(baseId) || !slotsFor(baseId).includes(slot)) throw new WireDecodingError(`${piecePath}.baseId`, `no item "${baseId}" is worn in ${slot}`);
    if (itemLabelKey(baseId, tier, line) === undefined) {
      throw new WireDecodingError(piecePath, `no design of ${baseId} at tier ${tier}${line === undefined ? '' : ` in the ${line} line`}`);
    }
  });
  return outfit.length === 0 ? {} : { outfit };
}

/** The greetings an NPC says to the dreamers of a people, at most one for each people, left out when it has none. */
function decodeGreetings(container: Record<string, unknown>, path: string): { greetings?: PeopleGreeting[] } {
  if (isAbsent(container, 'greetings')) return {};
  const greetings = mapArray(container, 'greetings', path, PEOPLES.length, (greeting, greetingPath) => ({
    people: requireStringEnum(greeting, 'people', greetingPath, PEOPLES),
    text: requireDialogLine(greeting, 'text', greetingPath),
  }));
  greetings.forEach(({ people }, index) => {
    if (greetings.findIndex((other) => other.people === people) !== index) {
      throw new WireDecodingError(`${path}.greetings[${index}].people`, `greets the ${people} a second time`);
    }
  });
  return greetings.length === 0 ? {} : { greetings };
}

function decodeDialogStep(container: Record<string, unknown>, path: string, listenerRoles: readonly ListenerRole[]): DialogStep {
  return {
    text: requireDialogLine(container, 'text', path),
    ...(isAbsent(container, 'when') ? {} : { when: decodeDialogCondition(requireNested(container, 'when', path), `${path}.when`, listenerRoles) }),
  };
}

function decodeDialogCondition(container: Record<string, unknown>, path: string, listenerRoles: readonly ListenerRole[]): DialogCondition {
  switch (Object.keys(container).sort().join(',')) {
    case 'role': {
      const role = requireStringEnum(container, 'role', path, LISTENER_ROLES);
      if (!listenerRoles.includes(role)) {
        throw new WireDecodingError(`${path}.role`, `"${role}" is for a master's steps, and this NPC is no master`);
      }
      return { role };
    }
    case 'quest,state':
      return { quest: requireStringEnum(container, 'quest', path, QUEST_IDS), state: requireStringEnum(container, 'state', path, QUEST_STANDINGS) };
    case 'people':
      return { people: requireStringEnum(container, 'people', path, PEOPLES) };
    default:
      throw new WireDecodingError(path, 'expected "role" alone, "quest" and "state", or "people" alone');
  }
}

/** A greeting or a step's text: not blank, within the say cap however long the name it is said to, and within `npcDialogLineGraphemes`. */
function requireDialogLine(container: Record<string, unknown>, key: string, path: string): string {
  const text = requireString(container, key, path);
  if (text.trim() === '') {
    throw new WireDecodingError(`${path}.${key}`, 'says nothing');
  }
  if (!dialogLineFits(text)) {
    throw new WireDecodingError(`${path}.${key}`, `can exceed ${SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes} UTF-8 bytes once spoken`);
  }
  if (!dialogLineInBudget(text)) {
    throw new WireDecodingError(`${path}.${key}`, `runs past ${SOMNIO_CONSTANTS.npcDialogLineGraphemes} graphemes`);
  }
  return text;
}

function encodeNPC({ dialog, ...npc }: SectorNPC): Record<string, unknown> {
  return dialog.length === 0 ? npc : { ...npc, dialog };
}

/** The kinds a spawn may keep: every kind but those only a boss brings into its fight (`SUMMONED_KINDS`). */
export const SPAWNED_KIND_IDS = MONSTER_KIND_IDS.filter((id) => !isSummonedKindId(id));

function decodeMonsterSpawn(container: Record<string, unknown>, path: string): MonsterSpawn {
  const maxAlive = requireInt32(container, 'maxAlive', path);
  if (maxAlive < 1 || maxAlive > SOMNIO_CONSTANTS.maxSpawnAlive) {
    throw new WireDecodingError(`${path}.maxAlive`, `expected 1 to ${SOMNIO_CONSTANTS.maxSpawnAlive}, got ${maxAlive}`);
  }
  const width = requirePositiveMeters(container, 'width', path);
  const depth = requirePositiveMeters(container, 'depth', path);
  const kind = requireStringEnum(container, 'kind', path, SPAWNED_KIND_IDS);
  const spawn: MonsterSpawn = {
    id: requireId(container, 'id', path),
    kind,
    x: requireMeters(container, 'x', path),
    z: requireMeters(container, 'z', path),
    width,
    depth,
    maxAlive,
    eliteChance: isAbsent(container, 'eliteChance') ? 0 : requireUnitInterval(container, 'eliteChance', path),
    ...(isAbsent(container, 'route') ? {} : { route: decodeRoute(container, path, { x: 0, z: 0, width, depth }) }),
    ...(isAbsent(container, 'hours') ? {} : { hours: requireStringEnum(container, 'hours', path, SPAWN_HOURS) }),
    ...(isAbsent(container, 'respawnSeconds') ? {} : { respawnSeconds: decodeRespawnSeconds(container, path) }),
    ...(isAbsent(container, 'named') ? {} : { named: requireStringEnum(container, 'named', path, NAMED_ELITE_IDS) }),
    ...(isAbsent(container, 'hatches') ? {} : { hatches: decodeHatches(requireNested(container, 'hatches', path), `${path}.hatches`) }),
  };
  if (spawn.hatches !== undefined && !isEggKindId(kind)) throw new WireDecodingError(`${path}.hatches`, `a ${kind} is no egg`);
  if (spawn.named !== undefined) requireNamedSpawn(spawn, path);
  return spawn;
}

function decodeHatches(container: Record<string, unknown>, path: string): Hatches {
  return {
    kind: requireStringEnum(container, 'kind', path, SPAWNED_KIND_IDS),
    ...(isAbsent(container, 'calmedBy') ? {} : { calmedBy: requireId(container, 'calmedBy', path) }),
  };
}

/** Refuses a named elite's spawn of another kind than its own, of more than one alive, with a chance beside its certainty, or back too soon or too late. */
function requireNamedSpawn({ kind, named, maxAlive, eliteChance, respawnSeconds }: MonsterSpawn, path: string): void {
  const { min, max } = SOMNIO_CONSTANTS.namedRespawnSeconds;
  if (namedElite(named!).kind !== kind) throw new WireDecodingError(`${path}.named`, `"${named}" is a ${namedElite(named!).kind}, not a ${kind}`);
  if (maxAlive !== 1) throw new WireDecodingError(`${path}.maxAlive`, `a named elite stands alone, got ${maxAlive}`);
  if (eliteChance !== 0) throw new WireDecodingError(`${path}.eliteChance`, 'a named elite is always one');
  if (respawnSeconds === undefined || respawnSeconds < min || respawnSeconds > max) {
    throw new WireDecodingError(`${path}.respawnSeconds`, `a named elite comes back after ${min} to ${max}`);
  }
}

function decodeRespawnSeconds(container: Record<string, unknown>, path: string): number {
  const seconds = requireInt32(container, 'respawnSeconds', path);
  if (seconds < 1 || seconds > SOMNIO_CONSTANTS.maxSpawnRespawnSeconds) {
    throw new WireDecodingError(`${path}.respawnSeconds`, `expected 1 to ${SOMNIO_CONSTANTS.maxSpawnRespawnSeconds}, got ${seconds}`);
  }
  return seconds;
}

/** A spawn's route: two points or more, each inside the area, relative to its corner. */
function decodeRoute(container: Record<string, unknown>, path: string, area: Rect): Point[] {
  const route = mapArray(container, 'route', path, SOMNIO_CONSTANTS.maxSpawnRoutePoints, (point, pointPath) => {
    const decoded = { x: requireMeters(point, 'x', pointPath), z: requireMeters(point, 'z', pointPath) };
    if (!rectContains(area, decoded)) throw new WireDecodingError(pointPath, `lies outside the spawn's area at (${decoded.x}, ${decoded.z})`);
    return decoded;
  });
  if (route.length < 2) throw new WireDecodingError(`${path}.route`, 'needs two points or more');
  return route;
}

/**
 * Refuses a spawn whose area reaches past the sector's rect, or a calling boss's spawn with a call
 * point off that rect. A summon flies straight from its point to the boss, who keeps to the area, so
 * with both inside one sector every step of the flight stays on its ground. A boss's beach
 * (`BossTide`) has to be as large as its lanes.
 */
function requireOnGround(spawn: MonsterSpawn, path: string, ground: Rect): void {
  const northWest = { x: spawn.x, z: spawn.z };
  const southEast = { x: spawn.x + spawn.width, z: spawn.z + spawn.depth };
  if (!rectContains(ground, northWest) || !rectContains(ground, southEast)) {
    throw new WireDecodingError(path, `its area reaches past the sector at (${spawn.x}, ${spawn.z}), ${spawn.width} by ${spawn.depth}`);
  }
  const moves = rotationMoves(spawn.kind);
  if (moves === undefined) return;
  if (moves.tide !== undefined) {
    const { lanes, laneMeters, depth } = moves.tide.beach;
    if (spawn.width !== lanes * laneMeters || spawn.depth !== depth)
      throw new WireDecodingError(path, `the beach of its ${spawn.kind} measures ${spawn.width} by ${spawn.depth}, not ${lanes * laneMeters} by ${depth}`);
  }
  if (moves.call === undefined) return;
  callPoints(moves.call, spawn).forEach((point, index) => {
    if (!rectContains(ground, point)) {
      throw new WireDecodingError(path, `call point ${index} of its ${spawn.kind} lies outside the sector at (${point.x.toFixed(2)}, ${point.z.toFixed(2)})`);
    }
  });
}

function encodeMonsterSpawn({ eliteChance, ...spawn }: MonsterSpawn): Record<string, unknown> {
  return eliteChance === 0 ? spawn : { ...spawn, eliteChance };
}

/**
 * The output is run through `readSectorFile` before it is returned, so the writer can never
 * persist a file its own reader would refuse.
 */
export function writeSectorFile(sector: Sector): string {
  const body: Record<string, unknown> = {
    ...encodeSectorView(sector),
    ...(sector.spawn === undefined ? {} : { spawn: sector.spawn }),
    ...(sector.npcs.length === 0 ? {} : { npcs: sector.npcs.map(encodeNPC) }),
    ...(sector.monsterSpawns.length === 0 ? {} : { monsterSpawns: sector.monsterSpawns.map(encodeMonsterSpawn) }),
  };
  delete body['name'];
  const text = `${JSON.stringify(sortedKeys(body), undefined, 2)}\n`;
  readSectorFile(text, sector.name);
  return text;
}

function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .map((key) => [key, sortedKeys(record[key])]),
  );
}
