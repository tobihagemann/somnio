/** How long the player stands in a land before it counts as entered, in ms. A room counts at once, since its door leaves no border to walk along. */
const LAND_ENTERED_MS = 1000;
/** How long a name that showed is not said again, in ms. */
const SAID_AGAIN_MS = 20_000;

/** Where the player stands: the sector, and whether it is a room rather than a land. */
export interface StoodIn {
  sector: string;
  room: boolean;
}

/** What says a place's name over the world: in its turn, which `onShown` tells of, unless it is dropped before. One that shows can be cut short. */
export interface PlaceSayer {
  say: (sector: string, onShown: (atMs: number) => void) => void;
  drop: () => void;
  cut: () => void;
}

/**
 * When the name of a place is said: once as the player enters it, but not for the first place of a session,
 * nor within 20 s of when it last showed. Something else may hold a name back for as long as it stands, so
 * a name still waiting goes as the player leaves its place, and is said if they come back. The big map
 * says where the player is by itself, so while it is open no name shows, and each that would have counts
 * as said.
 */
export class PlaceBand {
  private readonly sayer: PlaceSayer;
  private here: string | undefined;
  private hereSinceMs = 0;
  private inRoom = false;
  /** The place last entered, which stays so while the player is briefly over its border. */
  private entered: string | undefined;
  private started = false;
  /** How far the name of the place the player stands in has come, if it was to be said. */
  private name: 'waiting' | 'shown' | undefined;
  private readonly shownAtMs = new Map<string, number>();

  constructor(sayer: PlaceSayer) {
    this.sayer = sayer;
  }

  /** Takes in where the player stands now, `undefined` between two spaces, and whether the big map is open. */
  follow(place: StoodIn | undefined, mapOpen: boolean, nowMs: number): void {
    if (place?.sector !== this.here) {
      if (this.name === 'waiting') this.entered = undefined;
      // A door ends the room for good, where a land's border may be only brushed.
      if (this.inRoom) this.sayer.cut();
      this.inRoom = place?.room === true;
      this.name = undefined;
      this.here = place?.sector;
      this.hereSinceMs = nowMs;
    }
    if (mapOpen) {
      if (this.name === 'waiting') this.markSaid(this.here!, nowMs);
      this.sayer.cut();
    }
    // Every frame, since a name cut off as it shows waits again, and the player may have left its place by then.
    if (this.name === undefined || mapOpen) this.sayer.drop();
    if (place === undefined) return;
    const { sector, room } = place;
    if (!this.started) {
      this.started = true;
      this.entered = sector;
    }
    if (sector === this.entered || (!room && nowMs - this.hereSinceMs < LAND_ENTERED_MS)) return;
    this.entered = sector;
    // The name of the place left may still show, and would stand over this one.
    this.sayer.cut();
    if (nowMs - (this.shownAtMs.get(sector) ?? Number.NEGATIVE_INFINITY) < SAID_AGAIN_MS) return;
    if (mapOpen) {
      this.markSaid(sector, nowMs);
      return;
    }
    this.name = 'waiting';
    this.sayer.say(sector, (atMs) => this.markSaid(sector, atMs));
  }

  private markSaid(sector: string, atMs: number): void {
    this.name = 'shown';
    this.shownAtMs.set(sector, atMs);
  }

  /** Forgets every place as the session ends, so the next dreamer's starts anew. */
  forget(): void {
    this.here = undefined;
    this.entered = undefined;
    this.started = false;
    this.name = undefined;
    this.shownAtMs.clear();
  }
}
