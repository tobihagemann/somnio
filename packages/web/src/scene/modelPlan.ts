import { distance, distanceToRect, resolveDoor, sectorDropModels, sectorModels, sectorPointInSpace, sectorStandingModels, spaceIdOf } from '@somnio/core';
import type { ModelPlace, ModelRegistry, Point, Rect, Sector } from '@somnio/core';

/** How much further off a drop's model counts than the nightmare that leaves it, so what stands and walks there comes first. */
const DROP_METERS = 40;

/** The furthest off the rooms a dreamer can wake in ever count, so a fall soon finds them loaded. */
const WAKE_METERS = 60;

/** Where a door, or waking, puts a dreamer. */
interface Arrival {
  space: string;
  arrival: Point;
}

interface PlannedSpace {
  /** By stem, where the space can show the model. */
  shown: Map<string, Rect[]>;
  /** The same of what stands there as a dreamer comes, which a join waits for. */
  standing: Map<string, Rect[]>;
  drops: Map<string, Rect[]>;
  /** The doors out of the space, each with its opening and where it leads. */
  doors: (Arrival & { doorway: Point })[];
}

/**
 * How far off every model of the committed world is from a point of it, on foot and through its doors,
 * which is the order a client loads them in. What each sector shows is read from its file
 * (`sectorModels`), so a new land, nightmare, or room is in it without a word here.
 */
export class ModelPlan {
  private readonly committed: () => readonly Sector[];
  private readonly registry: ModelRegistry;
  private planned: { spaces: ReadonlyMap<string, PlannedSpace>; wakes: readonly Arrival[] } | undefined;

  constructor(committed: () => readonly Sector[], registry: ModelRegistry) {
    this.committed = committed;
    this.registry = registry;
  }

  /** Reads the world, which takes longer than a frame has, so the first `metersFrom` need not. */
  read(): void {
    this.planned ??= planOf(this.committed(), this.registry);
  }

  /** By stem, how far off the nearest edge of each model is, of those that stand within `meters` of `at` in the space as a dreamer comes there. */
  near(spaceId: string, at: Point, meters: number): Map<string, number> {
    this.read();
    const near = new Map<string, number>();
    const reach = new Map(this.registry.objectModels.map(({ model, footprint }) => [model.stem, Math.hypot(footprint.width, footprint.depth) / 2]));
    for (const [stem, rects] of this.planned!.spaces.get(spaceId)?.standing ?? []) {
      const away = Math.max(0, Math.min(...rects.map((rect) => distanceToRect(at, rect))) - (reach.get(stem) ?? 0));
      if (away <= meters) near.set(stem, away);
    }
    return near;
  }

  /** By stem, how many meters off the nearest place that shows the model is from `at` in the space. A model no committed sector shows is not in it. */
  metersFrom(spaceId: string, at: Point): Map<string, number> {
    const meters = new Map<string, number>();
    const note = (places: Map<string, Rect[]>, from: Point, before: number): void => {
      for (const [stem, rects] of places) {
        let nearest = meters.get(stem) ?? Infinity;
        for (const rect of rects) nearest = Math.min(nearest, before + distanceToRect(from, rect));
        meters.set(stem, nearest);
      }
    };
    this.read();
    const { spaces, wakes } = this.planned!;
    for (const [id, { at: arrival, walked }] of reachedFrom(spaces, wakes, spaceId, at)) {
      const space = spaces.get(id)!;
      note(space.shown, arrival, walked);
      note(space.drops, arrival, walked + DROP_METERS);
    }
    return meters;
  }
}

function planOf(sectors: readonly Sector[], registry: ModelRegistry): { spaces: Map<string, PlannedSpace>; wakes: Arrival[] } {
  const spaces = new Map<string, PlannedSpace>();
  const byName = new Map(sectors.map((sector) => [sector.name, sector]));
  for (const sector of sectors) {
    const id = spaceIdOf(sector);
    const space: PlannedSpace = spaces.get(id) ?? { shown: new Map(), standing: new Map(), drops: new Map(), doors: [] };
    spaces.set(id, space);
    collect(space.shown, sectorModels(sector, registry));
    collect(space.standing, sectorStandingModels(sector, registry));
    collect(space.drops, sectorDropModels(sector, registry));
    for (const door of sector.doors) {
      const target = byName.get(door.target.sector);
      const counterpart = target?.doors.find((candidate) => candidate.id === door.target.door);
      if (target === undefined || counterpart === undefined || spaceIdOf(target) === id) continue;
      const near = resolveDoor(sector, door, registry);
      const far = resolveDoor(target, counterpart, registry);
      if (near !== undefined && far !== undefined) space.doors.push({ doorway: near.doorway, space: spaceIdOf(target), arrival: far.arrival });
    }
  }
  const wakes = sectors.flatMap((sector) =>
    sector.spawn === undefined ? [] : [{ space: spaceIdOf(sector), arrival: sectorPointInSpace(sector, sector.spawn) }],
  );
  return { spaces, wakes };
}

/** Each space on foot from `at`, with where the shortest way there comes in and how far that is. */
function reachedFrom(
  spaces: ReadonlyMap<string, PlannedSpace>,
  wakes: readonly Arrival[],
  spaceId: string,
  at: Point,
): Map<string, { at: Point; walked: number }> {
  const open = new Map([[spaceId, { at, walked: 0 }]]);
  const reached = new Map<string, { at: Point; walked: number }>();
  const offer = ({ space, arrival }: Arrival, walked: number): void => {
    if (!reached.has(space) && walked < (open.get(space)?.walked ?? Infinity)) open.set(space, { at: arrival, walked });
  };
  for (const wake of wakes) offer(wake, WAKE_METERS);
  while (open.size > 0) {
    const [id, entry] = [...open].reduce((nearest, candidate) => (candidate[1].walked < nearest[1].walked ? candidate : nearest));
    open.delete(id);
    const space = spaces.get(id);
    if (space === undefined) continue;
    reached.set(id, entry);
    for (const door of space.doors) offer(door, entry.walked + distance(entry.at, door.doorway));
  }
  return reached;
}

function collect(into: Map<string, Rect[]>, places: readonly ModelPlace[]): void {
  for (const { stem, at } of places) {
    const rects = into.get(stem);
    if (rects === undefined) into.set(stem, [at]);
    else rects.push(at);
  }
}
