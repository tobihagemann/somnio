import {
  EDGE_TOLERANCE,
  GOAL_APPROACH,
  REACH_MARGIN,
  distance,
  distanceToRect,
  exploreGround,
  findPath,
  findPathBeside,
  isExplored,
  legWalkable,
  nearestExplored,
  pointTarget,
  rasterizeWalkable,
  rectDistance,
  sectorRect,
  walkRasterInputs,
} from '@somnio/core';
import type { Body, ExploredGround, FoundPath, MonsterKind, PathGrid, Point, Rect, Sector, Space, SpaceCollision, WalkRaster, WalkRegion } from '@somnio/core';

/**
 * How the nightmares of a space find their way round what blocks them. A nightmare heads straight at
 * its goal while the static world leaves the straight way clear, and steers round bodies as it goes.
 * Where the world blocks it, it follows a course, the points of a path searched over the walk rasters
 * for its own body (`findPath`). Searches wait in one queue and a step serves only so many of them, so
 * a whole land hunting at once never holds a step up.
 */

/** The cells a step's searches may expand. The search that passes it is finished, so a step takes at most one more than this. */
const CELLS_PER_STEP = 3_000;
/** How far a goal moves before its course is judged again, and how often at most while it moves. */
const GOAL_MOVED_METERS = 0.25;
const JUDGE_SECONDS = 0.2;
/** How often at most a course that comes to its goal, and one that does not, is searched for again while the goal moves. */
const SEARCH_SECONDS = 1;
const SEARCH_AGAIN_SECONDS = 0.5;
/** How much shorter another way has to be before a nightmare leaves the one it is on, so that it does not swing between the two ends of a hedge. */
const SHORTER_METERS = 3;
/** One that has come no `PROGRESS_METERS` nearer along its course for this long is held up. */
const HELD_SECONDS = 1;
const PROGRESS_METERS = 0.01;
/** How much nearer to a goal it has no way to a nightmare has to be able to come before it walks on there. */
const NEARER_METERS = 0.5;
/** How near a corner of its course a nightmare makes for the next as soon as the way there is clear. */
const CORNER_METERS = 0.75;
/** How far off its region a body can stand and still be in a wayfarer's way on it: the two widest radii. */
const BODY_REACH_METERS = 1.5;
/** What every search costs besides the cells it expands, one answered by a pack's way or from ground already explored too, counted in cells. */
const SEARCH_COST_CELLS = 750;
/** What exploring all the ground of a leash costs, counted in cells of a search. */
const EXPLORE_COST_CELLS = 2_000;

/** Where a nightmare means to go. */
export interface Errand {
  /** Whom or what it goes to: another starts its course afresh. */
  to: string;
  goal: Point;
  /** How near the goal it has to come. */
  reach: number;
  /** The ground its way keeps to. */
  within: WalkRegion;
}

/** How a nightmare gets to where it means to go. */
export interface Course {
  to: string;
  /** Where the goal was as the course was last judged. */
  goal: Point;
  /** The points still to walk through, none where it heads straight at the goal. */
  points: Point[];
  /** Whether it comes to the goal. Where it does not, its points end as near as it can come. `undefined` until its search is done. */
  arrives: boolean | undefined;
  judgedAt: number;
  soughtAt: number;
  /** Whether a search for it waits in the queue. */
  sought: boolean;
  /** The fewest meters it has had left, and when it last came nearer. */
  least: number;
  leastAt: number;
}

export interface Wayfarer {
  position: Point;
  kind: Pick<MonsterKind, 'radius' | 'swims'>;
  course: Course | undefined;
}

/** Each space's rasters by sector, radius, and whether they are a swimmer's, kept as long as the space stands as it is. */
const spaceRasters = new WeakMap<Space<Sector>, Map<string, WalkRaster>>();

export class Ways<W extends Wayfarer> {
  private space: Space<Sector>;
  private collision: SpaceCollision;
  private swimmersCollision: SpaceCollision;
  /** Whom a wayfarer's search plans round: those who never step aside, or everyone where they stand. */
  private readonly crowd: (wayfarer: W, everyone: boolean) => Body[];
  private readonly wayfarers: () => Iterable<W>;
  private readonly now: () => number;
  /** The ground each wayfarer can come to, so that no goal beyond it is searched for. */
  private readonly grounds = new WeakMap<W, { collision: SpaceCollision; within: WalkRegion; bodies: readonly Body[]; ground: ExploredGround }>();
  /** The searches asked for, in turn, and the cells the step may still spend on them. */
  private readonly searches: (() => void)[] = [];
  private cellsLeft = 0;

  constructor(
    ground: { space: Space<Sector>; collision: SpaceCollision; swimmersCollision: SpaceCollision },
    crowd: (wayfarer: W, everyone: boolean) => Body[],
    wayfarers: () => Iterable<W>,
    now: () => number,
  ) {
    this.space = ground.space;
    this.collision = ground.collision;
    this.swimmersCollision = ground.swimmersCollision;
    this.crowd = crowd;
    this.wayfarers = wayfarers;
    this.now = now;
  }

  /** Takes the ground as it stands from now, after a rock of it fell or stood again. */
  changeGround(space: Space<Sector>, collision: SpaceCollision, swimmersCollision: SpaceCollision): void {
    this.space = space;
    this.collision = collision;
    this.swimmersCollision = swimmersCollision;
  }

  /** Builds the rasters a search over the region would need for a body of the kind, so that no step of the fight builds them. */
  prepare(kind: Wayfarer['kind'], within: WalkRegion): void {
    this.rasters(kind, within);
  }

  /** Runs the searches that wait, first come first served, until the step's cells are spent. */
  serve(): void {
    this.cellsLeft = CELLS_PER_STEP;
    while (this.cellsLeft > 0 && this.searches.length > 0) this.searches.shift()!();
  }

  /**
   * Asks for a search from where the wayfarer stands once its turn comes, unless `errand` then answers
   * that nobody needs it, round those who never step aside or round `everyone` as they stand then.
   */
  ask(wayfarer: W, errand: () => Errand | undefined, done: (found: FoundPath) => void, everyone = false): void {
    this.searches.push(() => {
      const wanted = errand();
      if (wanted === undefined) return;
      this.cellsLeft -= SEARCH_COST_CELLS;
      done(this.search(wayfarer, wanted, everyone));
    });
  }

  /**
   * The wayfarer's course to the errand's goal as it stands now, begun afresh for another goal. It is
   * judged again as the goal moves and as the wayfarer is held up: straight at the goal where the world
   * leaves that clear, else the course it is on with its end moved after the goal, and a search for
   * another where that end is cut off, or a while after the last.
   */
  lead(wayfarer: W, errand: Errand): Course {
    const now = this.now();
    if (wayfarer.course?.to !== errand.to) {
      wayfarer.course = {
        to: errand.to,
        goal: errand.goal,
        points: [],
        arrives: undefined,
        judgedAt: now,
        soughtAt: Number.NEGATIVE_INFINITY,
        sought: false,
        least: Number.POSITIVE_INFINITY,
        leastAt: now,
      };
      this.judge(wayfarer, wayfarer.course, errand, false);
      return wayfarer.course;
    }
    const { course } = wayfarer;
    this.turnCorners(wayfarer, course);
    const left = metersLeft(wayfarer.position, course);
    if (left <= course.least - PROGRESS_METERS) {
      course.least = left;
      course.leastAt = now;
    }
    const since = now - course.judgedAt;
    const held = this.heldUp(course);
    if (held ? since >= HELD_SECONDS * 1000 : distance(course.goal, errand.goal) > GOAL_MOVED_METERS && since >= JUDGE_SECONDS * 1000) {
      this.judge(wayfarer, course, errand, held);
    }
    return course;
  }

  /** Whether whoever is on the course has come no nearer for a while. */
  heldUp(course: Course): boolean {
    return this.now() - course.leastAt >= HELD_SECONDS * 1000;
  }

  /** Whether the static world, and `bodies`, leave the straight way to within the errand's reach clear. */
  private straight({ position, kind }: Wayfarer, { goal, reach }: Errand, bodies: readonly Body[] = []): boolean {
    return legWalkable(this.collisionFor(kind), position, reachedFrom(position, goal, reach), bodies, kind.radius);
  }

  private judge(wayfarer: W, course: Course, errand: Errand, held: boolean): void {
    const now = this.now();
    const moved = distance(course.goal, errand.goal);
    if (moved > GOAL_MOVED_METERS) {
      course.least = Number.POSITIVE_INFINITY;
      course.leastAt = now;
    }
    course.goal = errand.goal;
    course.judgedAt = now;
    // On the heels of a foe it steers round the fallen as round any body, until they hold it up.
    if (this.straight(wayfarer, errand, held || errand.reach === 0 ? this.crowd(wayfarer, false) : [])) {
      course.points = [];
      course.arrives = true;
      return;
    }
    // A way to a place may end beside it, where a body lies on it, so its end is asked about only once the goal has moved.
    const leads = course.arrives === true && course.points.length > 0 && (moved === 0 || this.moveEnd(wayfarer, course, errand));
    const pause = leads && !held ? SEARCH_SECONDS : course.arrives === false ? SEARCH_AGAIN_SECONDS : 0;
    // Where no corner of its course leads to the goal any more, it walks on along it only until another way is found.
    if (course.arrives === true && !leads) course.arrives = undefined;
    if (course.sought || now - course.soughtAt < pause * 1000) return;
    this.seek(wayfarer, course, errand, held && course.arrives !== false);
  }

  /** Asks for a search for the course, round `everyone` for one held up. */
  private seek(wayfarer: W, course: Course, errand: Errand, everyone: boolean): void {
    course.sought = true;
    this.ask(
      wayfarer,
      () => {
        course.sought = false;
        const straight = course.arrives === true && course.points.length === 0;
        return wayfarer.course === course && !straight ? { ...errand, goal: course.goal } : undefined;
      },
      (found) => {
        if (everyone && !found.reached) this.waitOrSeek(wayfarer, course, errand);
        else this.lay(wayfarer, course, found, everyone);
      },
      everyone,
    );
  }

  /** One held up with no way round everyone waits on its course for them to part, and one with no course it can walk on is sought one round those who never step aside. */
  private waitOrSeek(wayfarer: W, course: Course, errand: Errand): void {
    const next = course.arrives === true ? course.points[0] : undefined;
    const { position, kind } = wayfarer;
    if (next === undefined || !legWalkable(this.collisionFor(kind), position, next, [], kind.radius)) this.seek(wayfarer, course, errand, false);
  }

  /** Puts the wayfarer on what a search found, unless the course it is on comes to the goal too and is hardly longer. */
  private lay(wayfarer: W, course: Course, found: FoundPath, everyone: boolean): void {
    course.soughtAt = this.now();
    const onIt = course.arrives === true && course.points.length > 0;
    const { position } = wayfarer;
    const another = { points: found.waypoints, goal: course.goal };
    if (onIt && !everyone && found.reached && metersLeft(position, course) <= metersLeft(position, another) + SHORTER_METERS) return;
    course.points = found.waypoints;
    course.arrives = found.reached;
    course.least = Number.POSITIVE_INFINITY;
    course.leastAt = course.soughtAt;
  }

  /** Moves the end of a course that comes to the goal after it, cutting the corners it no longer needs. False where no corner of it leads there. */
  private moveEnd({ kind }: Wayfarer, course: Course, { goal, reach }: Errand): boolean {
    if (distance(course.points.at(-1)!, goal) <= reach) return true;
    const corner = course.points.findIndex((point) => legWalkable(this.collisionFor(kind), point, reachedFrom(point, goal, reach), [], kind.radius));
    if (corner === -1) return false;
    course.points = [...course.points.slice(0, corner + 1), reachedFrom(course.points[corner]!, goal, reach)];
    return true;
  }

  /** Drops each corner the wayfarer has come to, and the one it nears as soon as the way to the next is clear. */
  private turnCorners({ position, kind }: Wayfarer, course: Course): void {
    while (course.points.length > 0) {
      const away = distance(position, course.points[0]!);
      const next = course.points[1];
      const turns = next !== undefined && away <= CORNER_METERS && legWalkable(this.collisionFor(kind), position, next, [], kind.radius);
      if (away > EDGE_TOLERANCE && !turns) return;
      course.points.shift();
    }
  }

  private search(wayfarer: W, errand: Errand, everyone: boolean): FoundPath {
    const { position, kind } = wayfarer;
    const { goal, reach, within } = errand;
    const shared = everyone || wayfarer.course?.arrives === true ? undefined : this.packsWay(wayfarer, errand);
    if (shared !== undefined) return { waypoints: shared, reached: true, capped: false, retries: 0, expansions: 0 };
    const grid = { collision: this.collisionFor(kind), rasters: this.rasters(kind, within), radius: kind.radius, within };
    // Whom it goes to is no body in its way.
    const bodies = this.crowd(wayfarer, everyone).filter(
      (body) => (reach === 0 || distance(body, goal) > 0) && distanceToRect(body, within.rect) <= within.reach + BODY_REACH_METERS,
    );
    // A place is nearly always come to, and by a search far cheaper than exploring the wide ground it is sought over.
    const ground =
      reach === 0 && wayfarer.course?.arrives !== false ? undefined : everyone ? this.explored(grid, position, bodies) : this.groundOf(wayfarer, grid, bodies);
    const nearest = ground === undefined ? undefined : nearestExplored(ground, goal);
    if (nearest !== undefined && distance(nearest, goal) > (reach === 0 ? GOAL_APPROACH : reach - REACH_MARGIN)) {
      const { course } = wayfarer;
      const onItsWay =
        course?.to === errand.to && course.arrives === false && distance(course.points.at(-1) ?? position, goal) <= distance(nearest, goal) + NEARER_METERS;
      if (onItsWay) return { waypoints: course.points, reached: false, capped: false, retries: 0, expansions: 0 };
      return { ...this.counted(findPath(grid, position, nearest, bodies, new Set())), reached: false };
    }
    if (reach === 0) return this.counted(findPath(grid, position, goal, bodies, new Set()));
    return this.counted(findPathBeside(grid, position, pointTarget(goal, reach), bodies, new Set()));
  }

  /** Counts the cells a search expanded among those the step may spend. */
  private counted(found: FoundPath): FoundPath {
    this.cellsLeft -= found.expansions;
    return found;
  }

  /** All the ground the wayfarer can come to on the grid's region, kept while it keeps to that region and the same bodies stand round it. */
  private groundOf(wayfarer: W, grid: PathGrid & { within: WalkRegion }, bodies: readonly Body[]): ExploredGround | undefined {
    const held = this.grounds.get(wayfarer);
    if (held !== undefined && held.collision === grid.collision && isExplored(held.ground, wayfarer.position)) {
      const sameRegion = held.within.reach === grid.within.reach && sameRect(held.within.rect, grid.within.rect);
      const sameBodies = held.bodies.length === bodies.length && held.bodies.every((body, index) => distance(body, bodies[index]!) === 0);
      if (sameRegion && sameBodies) return held.ground;
    }
    const ground = this.explored(grid, wayfarer.position, bodies);
    if (ground !== undefined) this.grounds.set(wayfarer, { collision: grid.collision, within: grid.within, bodies, ground });
    return ground;
  }

  private explored(grid: PathGrid, from: Point, bodies: readonly Body[]): ExploredGround | undefined {
    this.cellsLeft -= EXPLORE_COST_CELLS;
    return exploreGround(grid, from, bodies);
  }

  /** The rest of the way another on the same errand has found, no narrower than this one and going the same waters, from the furthest point of it this one can walk straight to. */
  private packsWay({ position, kind }: Wayfarer, { to, goal, reach, within }: Errand): Point[] | undefined {
    for (const { course, kind: other } of this.wayfarers()) {
      if (course === undefined || course.to !== to || course.arrives !== true || course.points.length === 0) continue;
      if (other.radius < kind.radius || (other.swims === true) !== (kind.swims === true) || distance(course.points.at(-1)!, goal) > reach) continue;
      const from = course.points.findLastIndex((point) => legWalkable(this.collisionFor(kind), position, point, [], kind.radius));
      if (from === -1) continue;
      const rest = course.points.slice(from);
      if (rest.every((point) => distanceToRect(point, within.rect) <= within.reach)) return rest;
    }
    return undefined;
  }

  private collisionFor(kind: Wayfarer['kind']): SpaceCollision {
    return kind.swims === true ? this.swimmersCollision : this.collision;
  }

  /** The rasters for a body of the kind of the sectors within the region, each built the first time it is needed. */
  private rasters(kind: Wayfarer['kind'], { rect, reach }: WalkRegion): WalkRaster[] {
    const collision = this.collisionFor(kind);
    const waters = collision === this.collision ? 'waded' : 'swum';
    let built = spaceRasters.get(this.space);
    if (built === undefined) spaceRasters.set(this.space, (built = new Map<string, WalkRaster>()));
    return this.space.sectors
      .filter((sector) => rectDistance(sectorRect(sector), rect) <= reach)
      .map((sector) => {
        const keyed = (radius: number): string => `${sector.name}:${waters}:${radius}`;
        const held = built.get(keyed(kind.radius));
        if (held !== undefined) return held;
        const wider = [...built.values()].find((raster) => raster.radius > kind.radius && built.get(keyed(raster.radius)) === raster);
        const raster = rasterizeWalkable(walkRasterInputs(collision, sector, kind.radius), wider);
        built.set(keyed(kind.radius), raster);
        return raster;
      });
  }
}

/** The meters left along the course from the point, on to the goal where its points end short of it. */
export function metersLeft(from: Point, { points, goal }: Pick<Course, 'points' | 'goal'>): number {
  let at = from;
  let left = 0;
  for (const point of points) {
    left += distance(at, point);
    at = point;
  }
  return left + distance(at, goal);
}

function sameRect(a: Rect, b: Rect): boolean {
  return a.x === b.x && a.z === b.z && a.width === b.width && a.depth === b.depth;
}

/** The point on the straight way from `from` to the goal that is just within reach of it: the goal itself where it has to be come to, and `from` where it is in reach already. */
function reachedFrom(from: Point, goal: Point, reach: number): Point {
  if (reach === 0) return goal;
  const away = distance(from, goal);
  const share = Math.max(0, away - reach + REACH_MARGIN) / away;
  return away === 0 ? from : { x: from.x + (goal.x - from.x) * share, z: from.z + (goal.z - from.z) * share };
}
