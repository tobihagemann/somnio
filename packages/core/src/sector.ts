import type { Fixture, Outfit, SectorView, Service } from '@somnio/protocol';
import type { Point, Rect } from './geometry.ts';
import type { Heading } from './heading.ts';
import { monsterKind } from './monsterKinds.ts';
import type { MonsterKindId } from './monsterKinds.ts';
import type { NamedEliteId } from './namedElites.ts';
import type { DialogStep } from './npcDialog.ts';
import type { People } from './people.ts';

/**
 * The sector model: the client's view of a sector plus the content only the server acts on.
 * Every record position is relative to the sector's own north-west corner.
 */

/** Where a new character enters the world, in the starter sector, and where a dreamer who gave up wakes, in the inn. */
export interface SectorSpawn {
  x: number;
  z: number;
  facing: Heading;
}

export interface SectorNPC {
  id: string;
  name: string;
  characterModelId: string;
  x: number;
  z: number;
  facing: Heading;
  /** Said to whoever comes near, in English. */
  greeting?: string;
  /** Said in place of `greeting` to a dreamer of a people, in English, one at most for each people. */
  greetings?: PeopleGreeting[];
  /** The steps said when asked, in order, each to a dreamer it fits. */
  dialog: DialogStep[];
  /** What asking the NPC offers beyond its dialog. */
  service?: Service;
  /** What an NPC drawn in a people's body wears and holds: items, and pieces of the model registry's `npcWear`. */
  outfit?: Outfit;
  /** How its body lies or sits in place of standing. One `seated` faces its seat's way, whatever its `facing`. */
  pose?: NPCPose;
  /** For one lying: the sector's thing, by its record id, whose handling wakes it. For each dreamer who did that, it sits up. */
  wokenBy?: string;
}

/** The poses an NPC may hold in place of standing. One `seated` stands on the point of a seat's place, which is its seat (`seatAt`). */
export const NPC_POSES = ['lying', 'sitting', 'seated'] as const;
export type NPCPose = (typeof NPC_POSES)[number];

/** A greeting an NPC says to a dreamer of one people in place of its own. */
export interface PeopleGreeting {
  people: People;
  text: string;
}

/** An area that keeps up to `maxAlive` monsters of one kind alive. */
export interface MonsterSpawn {
  id: string;
  kind: MonsterKindId;
  x: number;
  z: number;
  width: number;
  depth: number;
  maxAlive: number;
  /** The chance, from 0 to 1, that a monster it spawns is an elite. */
  eliteChance: number;
  /**
   * The points its monsters walk in a loop in place of wandering, each relative to the area's
   * north-west corner and inside the area, so the area carries them wherever it moves.
   */
  route?: Point[];
  /** The hours it keeps its monsters alive in: every hour unless given. */
  hours?: SpawnHours;
  /** The whole seconds it waits to refill a slot, in place of its kind's `respawnSeconds`. */
  respawnSeconds?: number;
  /** The named elite it keeps, one alive, in place of rolling for an elite by chance. */
  named?: NamedEliteId;
  /** What its eggs hatch (`HATCHING`), for a spawn of eggs. An egg's slot stays taken until what hatched of it is driven off. */
  hatches?: Hatches;
}

/**
 * What an egg hatches: a nightmare of `kind`. A dreamer who did all the things of the sector's group
 * `calmedBy` stirs no egg, neither by coming near nor by a fight beside it.
 */
export interface Hatches {
  kind: MonsterKindId;
  calmedBy?: string;
}

/** The hours a monster spawn may keep its monsters to: `night`, while the sun is down. */
export const SPAWN_HOURS = ['night'] as const;
export type SpawnHours = (typeof SPAWN_HOURS)[number];

/** How long the spawn waits to refill a slot: its own respawn time, else its kind's. */
export function spawnRespawnSeconds(spawn: MonsterSpawn): number {
  return spawn.respawnSeconds ?? monsterKind(spawn.kind).respawnSeconds;
}

/** The spawn's route in its space: its points from the area's corner. */
export function spawnRoute(sector: SectorView, spawn: MonsterSpawn): Point[] | undefined {
  const area = spawnArea(sector, spawn);
  return spawn.route?.map((point) => ({ x: area.x + point.x, z: area.z + point.z }));
}

/** Each leg of the spawn's route in its space, its last point back to its first included: none without a route. */
export function spawnRouteLegs(sector: SectorView, spawn: MonsterSpawn): [Point, Point][] {
  const route = spawnRoute(sector, spawn) ?? [];
  return route.map((from, index) => [from, route[(index + 1) % route.length]!]);
}

export interface Sector extends SectorView {
  spawn?: SectorSpawn;
  npcs: SectorNPC[];
  monsterSpawns: MonsterSpawn[];
}

/** The subset of a sector a client is sent. */
export function sectorView(sector: Sector): SectorView {
  return {
    name: sector.name,
    kind: sector.kind,
    ...(sector.origin === undefined ? {} : { origin: sector.origin }),
    ...(sector.brightness === undefined ? {} : { brightness: sector.brightness }),
    ...(sector.sky === undefined ? {} : { sky: sector.sky }),
    size: sector.size,
    ground: sector.ground,
    placements: sector.placements,
    blockers: sector.blockers,
    doors: sector.doors,
    fixtures: sector.fixtures,
    things: sector.things,
    sights: sector.sights,
  };
}

/** Whether the sector lies under the open sky, lit by the world clock: every outdoor one, and an interior with no roof. */
export function underSky({ kind, sky }: Pick<SectorView, 'kind' | 'sky'>): boolean {
  return kind === 'outdoor' || sky === true;
}

/** Where the sector's north-west corner sits in its space: the `origin` outdoors, the space's own origin for an interior. */
export function sectorOrigin(sector: SectorView): Point {
  return sector.origin ?? { x: 0, z: 0 };
}

/** The ground the sector covers, in its space's coordinates. */
export function sectorRect(sector: SectorView): Rect {
  const origin = sectorOrigin(sector);
  return { x: origin.x, z: origin.z, width: sector.size.width, depth: sector.size.depth };
}

/** The entity id an NPC of the sector goes by, on the wire and as a quest's carrier. */
export function npcEntityId(sectorName: string, npcId: string): string {
  return `npc:${sectorName}/${npcId}`;
}

/** The id a fixture of the sector goes by as a service carrier, on the wire and in `quests.json`. A fixture is never an entity. */
export function fixtureCarrierId(sectorName: string, fixtureId: string): string {
  return `fixture:${sectorName}/${fixtureId}`;
}

/** The sector a carrier stands in, read from its id (`npcEntityId`, `fixtureCarrierId`), or `undefined` for a service. */
export function carrierSector(carrierId: string): string | undefined {
  return /^(?:npc|fixture):(.+)\/[^/]+$/.exec(carrierId)?.[1];
}

/** A fixture by its carrier id, standing at its placement's center in the coordinates of its sector's space. */
export interface PlacedFixture {
  id: string;
  sector: string;
  fixture: Fixture;
  position: Point;
}

/** The sector's fixtures where they stand. The decoder holds each to a placement of the sector. */
export function placedFixtures(sector: SectorView): PlacedFixture[] {
  return sector.fixtures.flatMap((fixture) => {
    const placement = sector.placements.find((candidate) => candidate.id === fixture.placement);
    if (placement === undefined) return [];
    return [{ id: fixtureCarrierId(sector.name, fixture.id), sector: sector.name, fixture, position: sectorPointInSpace(sector, placement) }];
  });
}

/** A sector-relative point in the coordinates of the sector's space. */
export function sectorPointInSpace(sector: SectorView, point: Point): Point {
  const origin = sectorOrigin(sector);
  return { x: origin.x + point.x, z: origin.z + point.z };
}

/** A monster spawn's area in the coordinates of its sector's space: where its monsters spawn, wander, and walk back into. */
export function spawnArea(sector: SectorView, spawn: MonsterSpawn): Rect {
  return { ...sectorPointInSpace(sector, spawn), width: spawn.width, depth: spawn.depth };
}
