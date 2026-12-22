import { describe, expect, it } from 'vitest';
import { hash2, seededSequence } from '@somnio/core';
import { FLAT_TILT, GrassSpring, indexTufts } from '@/scene/grassSpring';
import type { GrassBatch, GrassContact } from '@/scene/grassSpring';

/** Grass leaning under a body's feet and springing back once let go, frame by frame. */

const FRAME = 1 / 60;

/** Tufts rooted at `at`, an x and a z each. */
function grass(at: readonly number[], halfWidth = 0.07): GrassBatch {
  const roots = new Float32Array(at);
  return { roots, index: indexTufts(roots), halfWidth, tilts: new Float32Array(at.length) };
}

function tuft(x = 5, z = 5): { spring: GrassSpring; batch: GrassBatch } {
  const spring = new GrassSpring();
  const batch = grass([x, z]);
  spring.add(batch);
  return { spring, batch };
}

function run(spring: GrassSpring, contacts: readonly GrassContact[], seconds: number): void {
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += FRAME) spring.step(contacts, FRAME);
}

const tilt = (batch: GrassBatch): number => Math.hypot(batch.tilts[0]!, batch.tilts[1]!);

describe('the grass spring', () => {
  it('leaves a tuft no contact touches upright', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 6, z: 5, radius: 0.06 }], 0.5);
    expect(tilt(batch)).toBe(0);
  });

  it('leans a tuft away from a foot 2 cm off its root, past half a radian within 0.15 s', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.15);
    expect(tilt(batch)).toBeGreaterThan(0.5);
    expect(batch.tilts[0]).toBeGreaterThan(0);
    expect(Math.abs(batch.tilts[1]!)).toBeLessThan(1e-6);
  });

  it('leans a tuft its own way when the contact stands right on its root', () => {
    const first = tuft(5, 5);
    const second = tuft(7.3, 2.1);
    run(first.spring, [{ x: 5, z: 5, radius: 0.06 }], 0.3);
    run(second.spring, [{ x: 7.3, z: 2.1, radius: 0.06 }], 0.3);
    expect(tilt(first.batch)).toBeGreaterThan(0.5);
    expect(Math.atan2(first.batch.tilts[1]!, first.batch.tilts[0]!)).not.toBeCloseTo(Math.atan2(second.batch.tilts[1]!, second.batch.tilts[0]!), 3);
  });

  it('leans a tuft beside the middle of a capsule away from its line, as far as its lean', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.5, z: 4.98, end: { x: 5.5, z: 4.98 }, radius: 0.05, lean: FLAT_TILT }], 0.5);
    expect(tilt(batch)).toBeCloseTo(FLAT_TILT, 2);
    expect(Math.abs(batch.tilts[0]!)).toBeLessThan(1e-6);
    expect(batch.tilts[1]).toBeGreaterThan(0);
  });

  it('springs back below 0.1 rad between 0.8 and 1.4 s after the contact leaves', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    let seconds = 0;
    while (tilt(batch) >= 0.1 && seconds < 3) {
      spring.step([], FRAME);
      seconds += FRAME;
    }
    expect(seconds).toBeGreaterThan(0.8);
    expect(seconds).toBeLessThan(1.4);
  });

  it('leans a tuft by exactly the contacts that reach it, however many others the scene holds', () => {
    // Rooted at a cell's edge, with a contact on each side of the edge.
    const near = [
      { x: 4.97, z: 5.01, radius: 0.06 },
      { x: 5, z: 5.06, end: { x: 5.3, z: 5.1 }, radius: 0.05 },
    ];
    const far = Array.from({ length: 200 }, (_, index) => ({ x: 20 + (index % 20), z: 20 + Math.floor(index / 20), radius: 0.06 }));
    const alone = tuft(5.02, 5);
    const crowded = tuft(5.02, 5);
    run(alone.spring, near, 0.3);
    run(crowded.spring, [...far.slice(0, 100), near[0]!, ...far.slice(100), near[1]!], 0.3);
    expect(tilt(alone.batch)).toBeGreaterThan(0.3);
    expect(Array.from(crowded.batch.tilts)).toEqual(Array.from(alone.batch.tilts));
  });

  it('leans a wide tuft under a contact that reaches it from another cell than its root', () => {
    const spring = new GrassSpring();
    const batch = grass([4.95, 5], 0.9);
    spring.add(batch);
    // 1.15 m off its root, within its 1.2 m reach, two cells on.
    run(spring, [{ x: 6.1, z: 5, radius: 0.3 }], 3);
    expect(tilt(batch)).toBeGreaterThan(0.05);
  });

  /** The tilts after `dt` more seconds, worked out over every tuft and every contact, with no index to go by. */
  function plainStep(roots: Float32Array, halfWidth: number, tilts: number[], contacts: readonly GrassContact[], dt: number): number[] {
    return tilts.flatMap((_, at) => {
      if (at % 2 === 1) return [];
      const [rootX, rootZ] = [roots[at]!, roots[at + 1]!];
      let [x, z, most, pressRate] = [0, 0, 0, 14];
      for (const contact of contacts) {
        const [alongX, alongZ] = contact.end === undefined ? [0, 0] : [contact.end.x - contact.x, contact.end.z - contact.z];
        const length = alongX ** 2 + alongZ ** 2;
        const share = length === 0 ? 0 : Math.min(1, Math.max(0, ((rootX - contact.x) * alongX + (rootZ - contact.z) * alongZ) / length));
        const [offX, offZ] = [rootX - contact.x - alongX * share, rootZ - contact.z - alongZ * share];
        const away = Math.hypot(offX, offZ);
        const depth = (1 - away / (contact.radius + halfWidth)) * (contact.lean ?? 1);
        if (depth <= 0) continue;
        // A contact right on the root pushes the tuft its own way.
        const own = hash2(Math.round(rootX * 1000), Math.round(rootZ * 1000), 0) * Math.PI * 2;
        const [wayX, wayZ] = away < 0.001 ? [Math.cos(own), Math.sin(own)] : [offX / away, offZ / away];
        [x, z] = [x + wayX * depth, z + wayZ * depth];
        most = Math.max(most, contact.lean ?? 1);
        pressRate = Math.max(pressRate, contact.pressRate ?? 14);
      }
      const pushed = Math.hypot(x, z);
      const lean = Math.min(most, pushed * 1.5);
      const target = pushed === 0 ? [0, 0] : [x * (lean / pushed), z * (lean / pushed)];
      const from = [tilts[at]!, tilts[at + 1]!];
      const rate = 1 - Math.exp(-(lean > Math.hypot(from[0]!, from[1]!) ? pressRate : 2.2) * dt);
      // Rounded as the batch keeps them, since a tuft leaning as far as it is pushed turns at one rate or the other by the last digit.
      const to = from.map((value, axis) => Math.fround(value + (target[axis]! - value) * rate));
      return pushed === 0 && Math.hypot(to[0]!, to[1]!) <= 0.01 ? [0, 0] : to;
    });
  }

  it('leans every tuft of every batch as a plain search over all of them says, through contacts crossing from tile to tile', () => {
    const next = seededSequence(7);
    // Four tiles of 3 m about a corner, one of them west and north of the space's origin.
    const batches = [
      [-3, -3],
      [0, -3],
      [-3, 0],
      [0, 0],
    ].map(([x, z]) =>
      grass(
        Array.from({ length: 800 }, (_, at) => (at % 2 === 0 ? x! : z!) + 3 * next()),
        0.06,
      ),
    );
    const spring = new GrassSpring();
    for (const batch of batches) spring.add(batch);
    let plain = batches.map((batch) => Array.from(batch.tilts));
    const movers = Array.from({ length: 9 }, (_, index) => ({
      x: 5 * next() - 2.5,
      z: 5 * next() - 2.5,
      paceX: 4 * next() - 2,
      paceZ: 4 * next() - 2,
      radius: 0.04 + 0.2 * next(),
      end: index % 3 === 0 ? { x: next() - 0.5, z: next() - 0.5 } : undefined,
      lying: index % 4 === 0 ? { lean: FLAT_TILT, pressRate: 80 } : {},
    }));
    let touched = 0;
    for (let frame = 0; frame < 90; frame += 1) {
      // Half a second in, the last of them let go.
      const contacts = (frame > 60 ? movers.slice(0, 3) : movers).map(({ x, z, paceX, paceZ, radius, end, lying }) => {
        const at = { x: x + paceX * frame * FRAME, z: z + paceZ * frame * FRAME };
        return { ...at, radius, ...lying, ...(end === undefined ? {} : { end: { x: at.x + end.x, z: at.z + end.z } }) };
      });
      spring.step(contacts, FRAME);
      plain = batches.map((batch, index) => plainStep(batch.roots, batch.halfWidth, plain[index]!, contacts, FRAME));
      const off = batches.map((batch, index) => Math.max(...batch.tilts.map((value, at) => Math.abs(value - plain[index]![at]!))));
      expect(Math.max(...off), `frame ${frame}`).toBeLessThan(1e-4);
      touched += plain.flat().filter((value) => value !== 0).length;
    }
    expect(touched).toBeGreaterThan(1000);
  });

  it('brings a tuft let go to rest upright within 3 s', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    run(spring, [], 3);
    expect(tilt(batch)).toBe(0);
    expect(spring.step([], FRAME).size).toBe(0);
  });

  it('reports a batch changed only while one of its tufts moves', () => {
    const { spring, batch } = tuft();
    expect(spring.step([], FRAME).size).toBe(0);
    // Its cell is searched, while the tuft lies out of the contact's reach and stays at rest.
    expect(spring.step([{ x: 5.4, z: 5, radius: 0.06 }], FRAME).size).toBe(0);
    expect(spring.step([{ x: 4.98, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(true);
  });

  it('keeps a tuft springing back when another batch is removed', () => {
    const { spring, batch } = tuft();
    const other = grass([9, 9]);
    spring.add(other);
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    expect(tilt(batch)).toBeGreaterThan(0.5);

    spring.remove(other);
    run(spring, [], 3);

    expect(tilt(batch)).toBeLessThan(0.01);
  });

  it('forgets a removed batch, so a contact on its tufts moves nothing, while a batch sharing their ground still leans', () => {
    const { spring, batch } = tuft();
    const removed = grass([5.02, 5]);
    spring.add(removed);

    spring.remove(removed);
    const changed = spring.step([{ x: 5, z: 5, radius: 0.06 }], FRAME);

    expect(changed.has(removed)).toBe(false);
    expect(tilt(removed)).toBe(0);
    expect(changed.has(batch)).toBe(true);
  });

  it('bends a batch again once it is added after being removed, or after a clear', () => {
    for (const forget of [(spring: GrassSpring, batch: GrassBatch) => spring.remove(batch), (spring: GrassSpring) => spring.clear()]) {
      const { spring, batch } = tuft();
      forget(spring, batch);
      spring.add(batch);
      expect(spring.step([{ x: 4.98, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(true);
    }
  });

  it('leaves the tufts of a batch removed as they lean, springing back no further', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    const leaning = tilt(batch);

    spring.remove(batch);
    expect(spring.step([], FRAME).size).toBe(0);
    expect(tilt(batch)).toBe(leaning);
  });
});
