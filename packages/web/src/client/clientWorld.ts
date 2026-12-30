import {
  buildSpaceCollision,
  findPath,
  findPathBeside,
  neighborSectors,
  placedFixtures,
  placedSeats,
  placedSights,
  placedThings,
  resolveDoor,
  sectorAt,
  underSky,
  walkRasterInputs,
} from '@somnio/core';
import type {
  AbilityBody,
  Body,
  EliteTraitId,
  EngageTarget,
  FoundPath,
  ModelRegistry,
  NamedEliteId,
  People,
  PlacedFixture,
  PlacedSeat,
  PlacedSight,
  PlacedThing,
  ReachTarget,
  Point,
  ResolvedDoor,
  SpaceCollision,
  WalkRaster,
  WorldEntity,
} from '@somnio/core';
import type { Condition, LandLevels, NightmareRank, Outfit, Placement, Posture, SectorView, Service } from '@somnio/protocol';
import type { WorldRenderSurface } from './renderSurface';
import { defaultWalkRasterizer } from './walkRasterizer';
import type { WalkRasterizer } from './walkRasterizer';

/** An entity as the client holds it: where it is drawn, the body radius the server gave it, and how its health stands. */
export interface ClientEntity extends WorldEntity {
  radius: number;
  condition: Condition;
  /** A dreamer's or a nightmare's level, or a summon's owner's, as its `entity` frame or a later `levelUp` said; `undefined` for an NPC. */
  level: number | undefined;
  /** What asking an NPC offers beyond its dialog. */
  service: Service | undefined;
  /** A dreamer's people, when this build knows it; its body is `characterModelId`. */
  people: People | undefined;
  /** What a dreamer wears and holds. */
  outfit: Outfit | undefined;
  /** How a dreamer's body stands: posed, seated, or sheathed; `undefined` standing with drawn hands. */
  posture: Posture | undefined;
  /** Set on a nightmare above its kind's ordinary run. */
  rank: NightmareRank | undefined;
  /** The trait an elite carries, when this build knows it. */
  trait: EliteTraitId | undefined;
  /** The named elite it is, when this build knows it. */
  named?: NamedEliteId | undefined;
  /** The dreamer whose summon it is, on a summon alone. */
  ownerId?: string;
}

/** Whether the entity is a nightmare driven off: lying inert, it is nothing to face, act on, or walk round. */
export function drivenOff(entity: Pick<ClientEntity, 'kind' | 'condition'>): boolean {
  return entity.kind === 'monster' && entity.condition === 'fallen';
}

/** What the entity is to slot 1: a nightmare not yet driven off, a dreamer, or nothing, as an NPC and a summon are. */
export function engageKind(entity: Pick<ClientEntity, 'kind' | 'condition'>): EngageTarget | undefined {
  if (entity.kind === 'npc' || entity.kind === 'summon' || drivenOff(entity)) return undefined;
  return entity.kind === 'monster' ? 'nightmare' : 'dreamer';
}

/** The body as an ability's rules see it, standing `at`. */
export function abilityBody(body: Pick<ClientEntity, 'kind' | 'condition' | 'radius'>, at: Point): AbilityBody {
  return { x: at.x, z: at.z, radius: body.radius, kind: engageKind(body), fallen: body.condition === 'fallen' };
}

/** A door of a held sector with its trigger resolved, addressed the way `useDoor` names it. */
export interface ClientDoor {
  sector: string;
  doorId: string;
  resolved: ResolvedDoor;
  nightOnly: boolean;
}

/**
 * The space the client stands in: every sector received since `enterSpace`, and the collision
 * built from all of them.
 *
 * Sector data is never dropped. The predicted sector can differ from the one the server accepted
 * (a dip across a border between two reports, or a rejected crossing), and the server sends a
 * sector again only on an accepted change, so evicting one here would leave a border that blocks.
 * What follows the predicted position is the draw set: the predicted sector plus its neighbors.
 */
export class ClientWorld {
  readonly spaceId: string;
  /** Rebuilt whenever a sector arrives. */
  collision: SpaceCollision;
  doors: ClientDoor[] = [];
  /** The fixtures of the held sectors, each where its placement stands. */
  fixtures: PlacedFixture[] = [];
  /** The things of the held sectors a quest may ask for, each where its placement stands. */
  things: PlacedThing[] = [];
  /** The sights of the held sectors, each where its placement stands. */
  sights: PlacedSight[] = [];
  /** The levels at home in the lands the held sectors' signposts name, by land, as their frames gave them. */
  readonly landLevels = new Map<string, LandLevels>();
  /** Each place to sit on in the held sectors, with where a dreamer stands to sit on it. */
  seats: PlacedSeat[] = [];
  /** The sector the predicted position was last found in. */
  predictedSector: string | undefined;

  private readonly registry: ModelRegistry;
  private readonly sectors: SectorView[] = [];
  /** The ids of each held sector's doors that open to the outdoors, as its frame named them. */
  private readonly outdoorDoorIds = new Map<string, readonly string[]>();
  /** Each held sector's seats, found once per frame of it, since finding them builds the sector's collision alone. */
  private readonly sectorSeats = new Map<string, PlacedSeat[]>();
  private readonly drawn = new Set<string>();
  private readonly walkRasterizer: WalkRasterizer;
  /** Each sector's walk raster, kept until the raster for its current inputs replaces it. */
  private readonly walkRasters = new Map<string, WalkRaster>();
  /** The raster each sector waits for; one asked for earlier is stale when it arrives. */
  private readonly walkGenerations = new Map<string, number>();
  private walkGeneration = 0;

  constructor(spaceId: string, registry: ModelRegistry, walkRasterizer: WalkRasterizer = defaultWalkRasterizer()) {
    this.spaceId = spaceId;
    this.registry = registry;
    this.walkRasterizer = walkRasterizer;
    this.collision = buildSpaceCollision({ id: spaceId, sectors: this.sectors }, registry);
  }

  /** Whether the space lies under the open sky: the outdoors, and a room with no roof. */
  get underSky(): boolean {
    return this.sectors.some(underSky);
  }

  addSector(sector: SectorView, outdoorDoorIds: readonly string[] = [], landLevels: readonly LandLevels[] = []): void {
    for (const levels of landLevels) this.landLevels.set(levels.land, levels);
    const index = this.sectors.findIndex((held) => held.name === sector.name);
    if (index === -1) this.sectors.push(sector);
    else this.sectors[index] = sector;
    this.outdoorDoorIds.set(sector.name, outdoorDoorIds);
    this.collision = buildSpaceCollision({ id: this.spaceId, sectors: this.sectors }, this.registry);
    this.doors = this.sectors.flatMap((held) =>
      held.doors.flatMap((door) => {
        const resolved = resolveDoor(held, door, this.registry);
        return resolved === undefined ? [] : [{ sector: held.name, doorId: door.id, resolved, nightOnly: door.nightOnly === true }];
      }),
    );
    this.fixtures = this.sectors.flatMap(placedFixtures);
    this.things = this.sectors.flatMap((held) => placedThings(held, this.registry));
    this.sights = this.sectors.flatMap((held) => placedSights(held, this.registry));
    this.sectorSeats.set(sector.name, placedSeats(sector, this.registry));
    this.seats = this.sectors.flatMap((held) => this.sectorSeats.get(held.name) ?? []);
    // A sector edge with no held neighbor blocks, so the sectors touching this one walk differently now too.
    this.rasterizeWalkable(sector);
    for (const neighbor of neighborSectors({ id: this.spaceId, sectors: this.sectors }, sector.name)) this.rasterizeWalkable(neighbor);
  }

  /**
   * Replaces the held sector's placements of the same ids with `placements`, as a fight changed them, in its
   * collision and its paths.
   */
  changePlacements(name: string, placements: readonly Placement[]): void {
    const sector = this.sectors.find((held) => held.name === name);
    if (sector === undefined) return;
    const changed = new Map(placements.map((placement) => [placement.id, placement]));
    this.addSector({ ...sector, placements: sector.placements.map((placement) => changed.get(placement.id) ?? placement) }, this.outdoorDoorIds.get(name));
  }

  /**
   * A path from `from` toward `to` round the held sectors' static world and `bodies`, over the walk
   * rasters computed so far. `excludedEdges` is the walk's: the search adds to it, and every re-plan
   * of one walk passes the same set.
   */
  findPath(from: Point, to: Point, bodies: readonly Body[], excludedEdges: Set<string>): FoundPath {
    return findPath({ collision: this.collision, rasters: this.walkRasters.values() }, from, to, bodies, excludedEdges);
  }

  /** A path from `from` to the nearest spot in reach of the target, searched as `findPath` searches one. */
  findPathBeside(from: Point, target: ReachTarget, bodies: readonly Body[], excludedEdges: Set<string>): FoundPath {
    return findPathBeside({ collision: this.collision, rasters: this.walkRasters.values() }, from, target, bodies, excludedEdges);
  }

  private rasterizeWalkable(sector: SectorView): void {
    this.walkGeneration += 1;
    const generation = this.walkGeneration;
    this.walkGenerations.set(sector.name, generation);
    this.walkRasterizer.rasterize(walkRasterInputs(this.collision, sector), (raster) => {
      if (this.walkGenerations.get(sector.name) === generation) this.walkRasters.set(sector.name, raster);
    });
  }

  /**
   * Moves the draw set to the sector holding `point` and its neighbors, adding and removing
   * sectors on the surface. A point no held sector covers leaves the draw set as it is.
   */
  follow(point: Point, surface: Pick<WorldRenderSurface, 'addSector' | 'removeSector'>): void {
    const space = { id: this.spaceId, sectors: this.sectors };
    const predicted = sectorAt(space, point);
    if (predicted === undefined) return;
    this.predictedSector = predicted.name;
    const wanted = [predicted, ...neighborSectors(space, predicted.name)];
    const names = new Set(wanted.map((sector) => sector.name));
    for (const name of [...this.drawn]) {
      if (names.has(name)) continue;
      this.drawn.delete(name);
      surface.removeSector(name);
    }
    for (const sector of wanted) {
      if (this.drawn.has(sector.name)) continue;
      this.drawn.add(sector.name);
      surface.addSector(sector, this.outdoorDoorIds.get(sector.name));
    }
  }
}
