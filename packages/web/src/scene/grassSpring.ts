import { hash2 } from '@somnio/core';

/**
 * The lean of grass under bodies. Each tuft keeps a tilt, a 2-vector in radians toward the
 * ground direction it leans; a body's feet, toes, and lower legs, what its hands hold, and a drop
 * lying on the ground push the tufts they touch, which lean over quickly and spring back slowly
 * once let go.
 */

/**
 * Something that touches grass: a circle on the ground, or, with an `end`, a capsule from its
 * center to `end`. It leans the tufts it touches at most `lean` radians, by default `MAX_TILT`,
 * at `pressRate` per second, by default `PRESS_RATE`.
 */
export interface GrassContact {
  x: number;
  z: number;
  end?: { x: number; z: number };
  radius: number;
  lean?: number;
  pressRate?: number;
}

/** Roots, an x and a z each, filed by the 1 m cells of the rect they span: `order` lists them cell by cell, row by row, and cell `c`'s lie from `starts[c]` to `starts[c + 1]`. */
export interface TuftIndex {
  x: number;
  z: number;
  columns: number;
  rows: number;
  starts: Uint32Array;
  order: Uint32Array;
}

export function indexTufts(roots: Float32Array): TuftIndex {
  const count = roots.length / 2;
  let [west, north, east, south] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let tuft = 0; tuft < count; tuft += 1) {
    const x = roots[tuft * 2]!;
    const z = roots[tuft * 2 + 1]!;
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, z);
    south = Math.max(south, z);
  }
  const cells = {
    x: Math.floor(west),
    z: Math.floor(north),
    columns: Math.floor(east) - Math.floor(west) + 1,
    rows: Math.floor(south) - Math.floor(north) + 1,
  };
  const cellOf = (tuft: number): number => (Math.floor(roots[tuft * 2 + 1]!) - cells.z) * cells.columns + Math.floor(roots[tuft * 2]!) - cells.x;
  const starts = new Uint32Array(cells.columns * cells.rows + 1);
  for (let tuft = 0; tuft < count; tuft += 1) starts[cellOf(tuft) + 1]! += 1;
  for (let cell = 1; cell < starts.length; cell += 1) starts[cell]! += starts[cell - 1]!;
  const next = starts.slice();
  const order = new Uint32Array(count);
  for (let tuft = 0; tuft < count; tuft += 1) {
    const cell = cellOf(tuft);
    order[next[cell]!] = tuft;
    next[cell]! += 1;
  }
  return { ...cells, starts, order };
}

/**
 * One batch of tufts: their roots and the index of them, their half-width, and the tilts the shader reads,
 * two floats a tuft. Every contact leans them at least `lean`, where given, as tall stalks have to part for
 * what stands among them to be seen.
 */
export interface GrassBatch {
  roots: Float32Array;
  index: TuftIndex;
  halfWidth: number;
  lean?: number;
  tilts: Float32Array;
}

const MAX_TILT = 1;
/** The lean of grass pressed flat, short of the ground so no blade lies in it. */
export const FLAT_TILT = 1.5;
/** How fast a touched tuft leans to its target and a released one comes back, per second. */
const PRESS_RATE = 14;
/** How long a tuft a contact starts touching takes to lean all but 5% of the way to its target. */
export const PRESS_SETTLE_SECONDS = Math.log(20) / PRESS_RATE;
const RELEASE_RATE = 2.2;
/** How fast a drop landing on grass presses it, per second: at once, as an impact does. */
export const IMPACT_PRESS_RATE = 80;
/** Contacts nearer the root than this lean the tuft its own way, since they have no direction of their own. */
const CENTERED = 0.001;
/** A tilt this small, under 4 mm at a blade's tip, is upright. */
const SETTLED = 0.01;

/** What pushes a tuft: the ways away from every contact over it added up, the greatest `lean` among them, and the fastest `pressRate`. */
interface Push {
  x: number;
  z: number;
  most: number;
  pressRate: number;
}

const NO_PUSHES: ReadonlyMap<number, Push> = new Map();
const NONE: ReadonlySet<number> = new Set();

export class GrassSpring {
  /** Each batch, with its tufts not yet upright, which keep springing back with no contact near. */
  private readonly leaning = new Map<GrassBatch, Set<number>>();

  add(batch: GrassBatch): void {
    this.leaning.set(batch, new Set());
  }

  /** Forgets the batch, whose tufts stay as they lean. */
  remove(batch: GrassBatch): void {
    this.leaning.delete(batch);
  }

  clear(): void {
    this.leaning.clear();
  }

  /** The batch's tufts not upright, by their place in it. */
  leaningOf(batch: GrassBatch): ReadonlySet<number> {
    return this.leaning.get(batch) ?? NONE;
  }

  /**
   * Advances every tuft a contact reaches, or still coming back, by `dt` seconds, and returns the
   * batches whose tilts changed.
   */
  step(contacts: readonly GrassContact[], dt: number): Set<GrassBatch> {
    const release = 1 - Math.exp(-RELEASE_RATE * dt);
    const spans = contacts.map(spanOf);
    const changed = new Set<GrassBatch>();
    for (const [batch, leaning] of this.leaning) {
      const pushes = pushesOn(batch, spans);
      if (pushes.size === 0 && leaning.size === 0) continue;
      const { tilts } = batch;
      for (const tuft of pushes.keys()) leaning.add(tuft);
      for (const tuft of leaning) {
        const target = targetTilt(pushes.get(tuft));
        const x = tilts[tuft * 2]!;
        const z = tilts[tuft * 2 + 1]!;
        const rate = Math.hypot(target.x, target.z) > Math.hypot(x, z) ? 1 - Math.exp(-target.pressRate * dt) : release;
        tilts[tuft * 2] = x + (target.x - x) * rate;
        tilts[tuft * 2 + 1] = z + (target.z - z) * rate;
        if (target.x === 0 && target.z === 0 && Math.hypot(tilts[tuft * 2]!, tilts[tuft * 2 + 1]!) <= SETTLED) {
          leaning.delete(tuft);
          tilts[tuft * 2] = 0;
          tilts[tuft * 2 + 1] = 0;
        }
        // Only a tuft whose tilt moved sends its batch to the GPU again.
        if (tilts[tuft * 2] !== x || tilts[tuft * 2 + 1] !== z) changed.add(batch);
      }
    }
    return changed;
  }
}

/** A contact with the sides of the rect it lies in, worked out once a step, since every batch is held against every contact. */
interface ContactSpan {
  contact: GrassContact;
  west: number;
  east: number;
  north: number;
  south: number;
}

function spanOf(contact: GrassContact): ContactSpan {
  const { x, z, end = contact } = contact;
  return { contact, west: Math.min(x, end.x), east: Math.max(x, end.x), north: Math.min(z, end.z), south: Math.max(z, end.z) };
}

/** Each tuft of the batch a contact reaches, by its place in the batch: away from the nearest point of every contact over it, deeper in pushing further. */
function pushesOn(batch: GrassBatch, spans: readonly ContactSpan[]): ReadonlyMap<number, Push> {
  const { roots, index, halfWidth, lean: least = 0 } = batch;
  let pushes: Map<number, Push> | undefined;
  for (const { contact, west, east, north, south } of spans) {
    const reach = contact.radius + halfWidth;
    if (east + reach < index.x || west - reach >= index.x + index.columns || south + reach < index.z || north - reach >= index.z + index.rows) continue;
    const first = Math.max(Math.floor(west - reach) - index.x, 0);
    const last = Math.min(Math.floor(east + reach) - index.x, index.columns - 1);
    const top = Math.max(Math.floor(north - reach) - index.z, 0);
    const bottom = Math.min(Math.floor(south + reach) - index.z, index.rows - 1);
    for (let row = top; row <= bottom; row += 1) {
      // A row's cells lie one after another, so a span of them is one run of the order.
      const until = index.starts[row * index.columns + last + 1]!;
      for (let at = index.starts[row * index.columns + first]!; at < until; at += 1) {
        const tuft = index.order[at]!;
        const rootX = roots[tuft * 2]!;
        const rootZ = roots[tuft * 2 + 1]!;
        const nearest = nearestOn(contact, rootX, rootZ);
        const dx = rootX - nearest.x;
        const dz = rootZ - nearest.z;
        if (Math.abs(dx) >= reach || Math.abs(dz) >= reach) continue;
        const distance = Math.hypot(dx, dz);
        if (distance >= reach) continue;
        const lean = Math.max(contact.lean ?? MAX_TILT, least);
        const depth = (1 - distance / reach) * lean;
        pushes ??= new Map();
        let push = pushes.get(tuft);
        if (push === undefined) {
          push = { x: 0, z: 0, most: 0, pressRate: PRESS_RATE };
          pushes.set(tuft, push);
        }
        push.most = Math.max(push.most, lean);
        push.pressRate = Math.max(push.pressRate, contact.pressRate ?? PRESS_RATE);
        if (distance < CENTERED) {
          const angle = hash2(Math.round(rootX * 1000), Math.round(rootZ * 1000), 0) * Math.PI * 2;
          push.x += Math.cos(angle) * depth;
          push.z += Math.sin(angle) * depth;
        } else {
          push.x += (dx / distance) * depth;
          push.z += (dz / distance) * depth;
        }
      }
    }
  }
  return pushes ?? NO_PUSHES;
}

/** Where a pushed tuft leans, at most as far as the greatest `lean` among its contacts, and how fast; upright with no push. */
function targetTilt(push: Push | undefined): { x: number; z: number; pressRate: number } {
  const length = push === undefined ? 0 : Math.hypot(push.x, push.z);
  if (push === undefined || length === 0) return { x: 0, z: 0, pressRate: PRESS_RATE };
  const scale = Math.min(push.most, length * 1.5) / length;
  return { x: push.x * scale, z: push.z * scale, pressRate: push.pressRate };
}

/** The point of the contact nearest the root: its center, or the nearest point of its capsule's segment. */
function nearestOn(contact: GrassContact, rootX: number, rootZ: number): { x: number; z: number } {
  if (contact.end === undefined) return contact;
  const alongX = contact.end.x - contact.x;
  const alongZ = contact.end.z - contact.z;
  const lengthSquared = alongX * alongX + alongZ * alongZ;
  const share = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((rootX - contact.x) * alongX + (rootZ - contact.z) * alongZ) / lengthSquared));
  return { x: contact.x + alongX * share, z: contact.z + alongZ * share };
}
