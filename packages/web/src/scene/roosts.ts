/**
 * The nightmares of a night pack that hang asleep by day, in the arches their land keeps for them. The
 * server knows no sleeper: by day the scene draws them itself, and nobody can pick, name, or wake one. As
 * the pack comes at dusk, each of its nightmares takes a sleeper's own body, which lets go and flies to
 * where the nightmare stands, and as they go at dawn, their bodies fly back and take hold again. So nobody
 * sees one of them twice, or one gone.
 */
import { DAY_END_HOUR, distance, headingFromVector, modelToWorld, pointAhead, sectorPointInSpace, sunIsUp } from '@somnio/core';
import type { Heading, Point } from '@somnio/core';
import type { SectorView } from '@somnio/protocol';

/** What hangs on a model by day: whose body, and where on the ground under each place its root stands and which way it faces, in the model's own axes. */
const ROOSTS: Readonly<Record<string, { characterModelId: string; hangs: readonly Point[]; facing: Heading }>> = {
  'market-arcade': {
    characterModelId: 'lantern-moth',
    hangs: [
      { x: -1.411, z: 0.776 },
      { x: -0.011, z: 0.776 },
      { x: 1.389, z: 0.776 },
    ],
    facing: 180,
  },
};

/** How long after sunset the last of a pack may still hang: it comes one by one, each its respawn after the one before, which is a minute, or 24 of the world's. */
const LEAVING_HOURS = 1.25;
/** How far ahead of sunset the client's clock may still stand as the server's pack comes. */
const CLOCK_SLACK_HOURS = 0.1;
/** How far from its place a sleeper's nightmare may be at dawn to fly home, and how far off one counts as abroad. */
const HOMING_METERS = 30;
/** The mean pace of a flight, which sets out and lands gently, and the least time one takes. */
const FLIGHT = { metersPerSecond: 1.8, leastSeconds: 0.8 };
/** How long a flight has left once its nightmare fights, since its blows count from where it stands. */
const HURRIED_SECONDS = 0.35;
/** How far straight out of its arch a flight leads before it bends, clear of the pillars. */
const CLEAR_METERS = 1.6;
/** When a body that wakes has let go, dropped, and spread its wings, in seconds into `Wake`. */
const LET_GO_SECONDS = 0.92;

interface RoostPlace {
  sector: string;
  characterModelId: string;
  at: Point;
  facing: Heading;
  /** The point before the arch that a flight leads over. */
  before: Point;
}

/** A body on its way from where it was drawn over `via` to its entity's position, on the scene's clock. */
interface Flight {
  from: Point;
  via: Point;
  startsAt: number;
  seconds: number;
}

/** A body the roost draws: one of the scene's own, with its `place`, or a nightmare's on its way out. */
type Roosting = { place: RoostPlace; flight: Flight | undefined } | { place: undefined; flight: Flight; hurried: boolean };

/** What the roosts need of the scene that draws their bodies. */
export interface RoostScene {
  /** Draws a sleeper as a body of the scene's own, hung in its place at once. */
  hang(id: string, characterModelId: string, at: Point, facing: Heading): void;
  /** Takes a sleeper out of the scene at once. */
  remove(id: string): void;
  /** Has the body of `from` be `to`'s from now on, a sleeper's belonging where `home` says. */
  hand(from: string, to: string, home?: { at: Point; facing: Heading }): void;
  /** Where the body is drawn now. */
  drawnAt(id: string): Point;
  /** Whether the nightmare fights, or was driven off. */
  fights(id: string): boolean;
  /** Whether the view could show a body at the point. */
  inView(at: Point): boolean;
  /** Where each nightmare drawn by the model that is not driven off stands. */
  standing(characterModelId: string): Point[];
}

/** How many of the places have a sleeper at the hour while `abroad` of the pack stand somewhere. */
export function sleepersAt(hour: number, places: number, abroad: number): number {
  const asleep = sunIsUp(hour) || (hour >= DAY_END_HOUR && hour < DAY_END_HOUR + LEAVING_HOURS);
  return asleep ? Math.max(0, places - abroad) : 0;
}

export class Roosts {
  private readonly scene: RoostScene;
  private readonly bodies = new Map<string, Roosting>();
  /** The places of each sector whose sleepers were hung by the hour once, by its name. */
  private readonly places = new Map<string, readonly RoostPlace[]>();
  private hung = 0;

  constructor(scene: RoostScene) {
    this.scene = scene;
  }

  clear(): void {
    this.bodies.clear();
    this.places.clear();
  }

  /** Drops what is kept of a body that left the scene. */
  forget(id: string): void {
    this.bodies.delete(id);
  }

  /** Whether the body is a sleeper of the scene's own, which is nobody's to pick. */
  owns(id: string): boolean {
    return this.bodies.get(id)?.place !== undefined;
  }

  /** The pose the roost holds the body in, if any: asleep, or on the wing, which it wakes into. */
  poseOf(id: string): 'hidden' | 'walking' | undefined {
    const body = this.bodies.get(id);
    if (body === undefined || isHurried(body)) return undefined;
    return body.flight === undefined ? 'hidden' : 'walking';
  }

  /** Where a body on its way is drawn, its entity standing at `to`. */
  drawnAt(id: string, to: Point, clock: number): Point | undefined {
    const flight = this.bodies.get(id)?.flight;
    return flight === undefined ? undefined : flownTo(flight, to, progress(flight, clock));
  }

  /** The way a body on its way faces: as it hung until it sets out, then the way it flies. */
  facingOf(id: string, to: Point, clock: number): Heading | undefined {
    const body = this.bodies.get(id);
    if (body?.flight === undefined || isHurried(body)) return undefined;
    const { flight } = body;
    const k = progress(flight, clock);
    if (clock < flight.startsAt) return headingFromVector(flight.from.x - flight.via.x, flight.from.z - flight.via.z);
    const [here, next] = [flownTo(flight, to, Math.max(0, k - 0.02)), flownTo(flight, to, Math.min(1, k + 0.02))];
    return headingFromVector(next.x - here.x, next.z - here.z);
  }

  /**
   * A nightmare new in view takes the nearest sleeper of its body over, if one hangs and the pack is
   * due, and flies from its arch to where it stands. Answers whether it did.
   */
  wake(id: string, characterModelId: string, at: Point, hour: number | undefined, clock: number, still: boolean): boolean {
    if (hour === undefined || (sunIsUp(hour) && hour < DAY_END_HOUR - CLOCK_SLACK_HOURS)) return false;
    const asleep = [...this.bodies].flatMap(([sleeper, { place, flight }]) =>
      place?.characterModelId === characterModelId && flight === undefined && distance(place.at, at) <= HOMING_METERS ? [{ sleeper, place }] : [],
    );
    const nearest = asleep.toSorted((a, b) => distance(a.place.at, at) - distance(b.place.at, at))[0];
    if (nearest === undefined) return false;
    const { sleeper, place } = nearest;
    this.scene.hand(sleeper, id);
    if (!still) this.bodies.set(id, { place: undefined, hurried: false, flight: flightOver(place.at, place.before, at, clock + LET_GO_SECONDS) });
    return true;
  }

  /** A nightmare leaving with the night flies back to the nearest place free, if one is near. Answers whether it does. */
  comeHome(id: string, characterModelId: string, clock: number, still: boolean): boolean {
    const from = this.scene.drawnAt(id);
    const taken = new Set([...this.bodies.values()].map(({ place }) => place));
    const free = [...this.places.values()]
      .flat()
      .filter((place) => place.characterModelId === characterModelId && !taken.has(place) && distance(place.at, from) <= HOMING_METERS);
    const place = free.toSorted((a, b) => distance(a.at, from) - distance(b.at, from))[0];
    if (place === undefined) return false;
    const sleeper = this.newId(place);
    this.scene.hand(id, sleeper, place);
    this.bodies.set(sleeper, { place, flight: still ? undefined : flightOver(from, place.before, place.at, clock) });
    return true;
  }

  /**
   * Ends the flights that have landed, and hangs or takes away sleepers by the hour: at once for a sector
   * just drawn or after a stall, as nobody saw how it came to be, and else only where the view does not
   * reach. The scene without a clock has no hour and hangs none.
   */
  step(sectors: Iterable<SectorView>, hour: number | undefined, clock: number, stalled: boolean): void {
    for (const [id, body] of this.bodies) {
      if (body.flight === undefined) continue;
      if (stalled || progress(body.flight, clock) >= 1) {
        if (body.place === undefined) this.bodies.delete(id);
        else body.flight = undefined;
      } else if (body.place === undefined && !body.hurried && this.scene.fights(id)) {
        const from = this.scene.drawnAt(id);
        this.bodies.set(id, { place: undefined, hurried: true, flight: { from, via: from, startsAt: clock, seconds: HURRIED_SECONDS } });
      }
    }
    if (hour === undefined) return;
    const drawn = new Set<string>();
    for (const sector of sectors) {
      drawn.add(sector.name);
      const known = this.places.get(sector.name);
      const places = known ?? roostPlaces(sector);
      if (known === undefined) this.places.set(sector.name, places);
      if (places.length > 0) this.hangByHour(places, hour, known === undefined || stalled);
    }
    for (const name of this.places.keys()) if (!drawn.has(name)) this.leave(name);
  }

  private hangByHour(places: readonly RoostPlace[], hour: number, atOnce: boolean): void {
    const [{ characterModelId, at }] = places as [RoostPlace];
    const sleepers = new Map([...this.bodies].flatMap(([id, { place }]) => (place !== undefined && places.includes(place) ? [[place, id] as const] : [])));
    const abroad = this.scene.standing(characterModelId).filter((point) => distance(point, at) <= HOMING_METERS).length;
    let missing = sleepersAt(hour, places.length, abroad) - sleepers.size;
    for (const place of places) {
      if (missing === 0) return;
      if (!atOnce && this.scene.inView(place.at)) continue;
      const sleeper = sleepers.get(place);
      if (missing > 0 && sleeper === undefined) {
        const id = this.newId(place);
        this.bodies.set(id, { place, flight: undefined });
        this.scene.hang(id, characterModelId, place.at, place.facing);
        missing -= 1;
      } else if (missing < 0 && sleeper !== undefined) {
        this.scene.remove(sleeper);
        this.bodies.delete(sleeper);
        missing += 1;
      }
    }
  }

  /** Lets go of a sector no longer drawn, and of its sleepers. */
  private leave(name: string): void {
    this.places.delete(name);
    for (const [id, { place }] of this.bodies) {
      if (place?.sector !== name) continue;
      this.scene.remove(id);
      this.bodies.delete(id);
    }
  }

  private newId({ sector }: RoostPlace): string {
    this.hung += 1;
    return `roost:${sector}/${this.hung}`;
  }
}

/** Whether the body only catches its nightmare up, which has a pose and a way to face of its own. */
function isHurried(body: Roosting): boolean {
  return body.place === undefined && body.hurried;
}

function roostPlaces(sector: SectorView): RoostPlace[] {
  return sector.placements.flatMap((placement) => {
    const roost = Object.hasOwn(ROOSTS, placement.modelId) ? ROOSTS[placement.modelId] : undefined;
    if (roost === undefined) return [];
    const facing = roost.facing + placement.yaw;
    return roost.hangs.map((hang) => {
      const at = sectorPointInSpace(sector, modelToWorld(placement, hang));
      return { sector: sector.name, characterModelId: roost.characterModelId, at, facing, before: pointAhead(at, facing + 180, CLEAR_METERS) };
    });
  });
}

function flightOver(from: Point, via: Point, to: Point, startsAt: number): Flight {
  const meters = distance(from, via) + distance(via, to);
  return { from, via, startsAt, seconds: Math.max(FLIGHT.leastSeconds, meters / FLIGHT.metersPerSecond) };
}

/** How far a flight has come, 0 until it sets out. */
function progress({ startsAt, seconds }: Flight, clock: number): number {
  return Math.min(1, Math.max(0, (clock - startsAt) / seconds));
}

/** Where a flight is at the share `k` of its time: on the bow it draws under its middle point, setting out and landing gently. */
function flownTo({ from, via }: Flight, to: Point, k: number): Point {
  const eased = k * k * (3 - 2 * k);
  const on = (a: number, b: number, c: number): number => (1 - eased) ** 2 * a + 2 * eased * (1 - eased) * b + eased ** 2 * c;
  return { x: on(from.x, via.x, to.x), z: on(from.z, via.z, to.z) };
}
