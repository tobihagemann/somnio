import { distance } from '@somnio/core';
import type { Point } from '@somnio/core';

/** How a nearby dreamer's frame is drawn, the largest first: with a portrait, as a bar, or as a tile. */
export type NearbySize = 'portrait' | 'bar' | 'tile';

/** The frames of the dreamers near the player, as they stand now. */
export interface NearbyFrameList {
  size: NearbySize;
  /** Who holds each place, by entity id, in the order the places stand. `undefined` is an empty place, which keeps its room. */
  places: readonly (string | undefined)[];
  /** How many dreamers are near, those without a place included. */
  count: number;
  /** How many of them have no place, since every one there is room for is held. */
  more: number;
}

/** What the page leaves the frames. */
export interface NearbyScreen {
  /** The page's height, in px. */
  height: number;
  /** Whether the Shade's frame shows. */
  shadeShown: boolean;
  /** How tall the list may stand with a mouse, in px before the HUD's scale. */
  listRoom: number;
}

/** How near a dreamer comes to be listed, and how far one listed may go, in meters, so nobody flickers at the edge. */
const REACH = { join: 18, leave: 23 };
/** Each size with a mouse, the largest first: how many dreamers it is for at most, how many stand beside each other, and how tall a row is and the gap under it, in px before the HUD's scale, mirroring `hud.css`. */
const SIZES: readonly { size: NearbySize; most: number; across: number; height: number; gap: number }[] = [
  { size: 'portrait', most: 5, across: 1, height: 50, gap: 5 },
  { size: 'bar', most: 8, across: 1, height: 32, gap: 3 },
  { size: 'tile', most: 40, across: 5, height: 30, gap: 3 },
];
/** How tall "+N more" stands under a mouse's tiles, in px before the HUD's scale, mirroring `hud.css`. */
const MORE_HEIGHT = 23;
/** The rows of tiles a finger's layout has room for: fewer on a screen lower than `lowHeight` px or under the Shade's frame. */
const FINGER_TILES = { across: 5, rows: 3, fewRows: 2, lowHeight: 370 };
/** How long a larger size has to have been enough before the frames grow back to it, in ms. */
const GROW_BACK_MS = 20_000;
/** How long an empty place at the end is kept, in ms. */
const HOLD_EMPTY_MS = 6000;

interface Place {
  holder: string | undefined;
  emptiedMs: number;
}

/**
 * Who of the dreamers near the player has which place, so that no frame moves as others come and go:
 * a newcomer takes the first empty place, and empty places go only from the end. Everyone is packed
 * in order only as the size changes or the player comes into another space.
 */
export class NearbyPlaces {
  private readonly coarse: boolean;
  /** Who is near, the longest first. */
  private readonly near = new Set<string>();
  /** The size everyone was last packed at, `undefined` to pack them with the next look. */
  private size: NearbySize | undefined;
  /** When the count last asked for each size. */
  private readonly neededMs = new Map<NearbySize, number>();
  /** All places, those past the present room included. Their dreamers are counted meanwhile, and are back in them with the room unless one within it emptied first. */
  private places: Place[] = [];

  constructor(coarse: boolean) {
    this.coarse = coarse;
  }

  /** The player came into another space: those still near are packed in their order, and the crowd left behind no longer keeps the frames small. */
  enterSpace(): void {
    this.neededMs.clear();
    this.size = undefined;
  }

  /** Takes in where the others stand, seen from the player at `from`. */
  update(dreamers: ReadonlyMap<string, Point>, from: Point, screen: NearbyScreen, nowMs: number): NearbyFrameList {
    this.meet(dreamers, from);
    for (const place of this.places) if (place.holder !== undefined && !this.near.has(place.holder)) vacate(place, nowMs);
    const { size, most } = this.coarse ? fingerTiles(screen) : this.sizeNeeded(screen, nowMs);
    if (size !== this.size) {
      this.size = size;
      this.places = this.places.filter(({ holder }) => holder !== undefined);
    }
    this.fill(most, nowMs);
    this.dropEmptyEnd(nowMs);
    const places = this.places.slice(0, most).map(({ holder }) => holder);
    const held = places.filter((holder) => holder !== undefined).length;
    return { size, places, count: this.near.size, more: this.near.size - held };
  }

  private meet(dreamers: ReadonlyMap<string, Point>, from: Point): void {
    for (const id of this.near) {
      const at = dreamers.get(id);
      if (at === undefined || distance(at, from) > REACH.leave) this.near.delete(id);
    }
    const joining = [...dreamers].map(([id, at]) => ({ id, away: distance(at, from) })).filter(({ id, away }) => away <= REACH.join && !this.near.has(id));
    for (const { id } of joining.sort((a, b) => a.away - b.away)) this.near.add(id);
  }

  /** The size that the largest count of the last `GROW_BACK_MS` asks for, in the room there was for it. */
  private sizeNeeded({ listRoom }: NearbyScreen, nowMs: number): { size: NearbySize; most: number } {
    const sizes = SIZES.map((each) => ({ size: each.size, most: mouseMost(each, listRoom) }));
    const needed = sizes.find(({ most }) => this.near.size <= most) ?? sizes.at(-1)!;
    this.neededMs.set(needed.size, nowMs);
    return sizes.findLast(({ size }) => nowMs - (this.neededMs.get(size) ?? Number.NEGATIVE_INFINITY) < GROW_BACK_MS) ?? needed;
  }

  /** Gives everyone near who is not among the first `most` places the first empty one there, or a new one at the end. */
  private fill(most: number, nowMs: number): void {
    const shown = new Set(this.places.slice(0, most).map(({ holder }) => holder));
    for (const id of this.near) {
      if (shown.has(id)) continue;
      const empty = this.places.slice(0, most).find(({ holder }) => holder === undefined);
      if (empty === undefined) {
        if (this.places.length >= most) break;
        this.places.push({ holder: id, emptiedMs: nowMs });
        continue;
      }
      const unshown = this.places.find(({ holder }) => holder === id);
      if (unshown !== undefined) vacate(unshown, nowMs);
      empty.holder = id;
    }
  }

  private dropEmptyEnd(nowMs: number): void {
    const kept = this.places.findLastIndex(({ holder, emptiedMs }) => holder !== undefined || nowMs - emptiedMs < HOLD_EMPTY_MS);
    this.places.length = kept + 1;
  }
}

function vacate(place: Place, nowMs: number): void {
  place.holder = undefined;
  place.emptiedMs = nowMs;
}

/** How many frames of a size a list `room` px tall holds. The tiles leave room under them for "+N more" and keep one row in any window. */
function mouseMost({ size, most, across, height, gap }: (typeof SIZES)[number], room: number): number {
  const tiles = size === 'tile';
  const rows = Math.floor((room - (tiles ? MORE_HEIGHT : 0) + gap) / (height + gap));
  return Math.min(most, across * Math.max(tiles ? 1 : 0, rows));
}

function fingerTiles({ height, shadeShown }: NearbyScreen): { size: NearbySize; most: number } {
  const rows = shadeShown || height < FINGER_TILES.lowHeight ? FINGER_TILES.fewRows : FINGER_TILES.rows;
  return { size: 'tile', most: FINGER_TILES.across * rows };
}
