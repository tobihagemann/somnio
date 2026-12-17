import { describe, expect, it } from 'vitest';
import { FLAT_TILT, GrassSpring } from '@/scene/grassSpring';
import type { GrassBatch, GrassContact } from '@/scene/grassSpring';

/** Grass leaning under a body's feet and springing back once let go, frame by frame. */

const FRAME = 1 / 60;

function tuft(x = 5, z = 5): { spring: GrassSpring; batch: GrassBatch } {
  const spring = new GrassSpring();
  const batch = { roots: new Float32Array([x, z]), halfWidths: new Float32Array([0.07]), tilts: new Float32Array(2) };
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
    // Rooted at a bucket's edge, with a contact on each side of the edge.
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

  it('keeps a wide tuft leaning under a contact that reaches it from beyond the buckets a contact visits', () => {
    const spring = new GrassSpring();
    const batch = { roots: new Float32Array([4.95, 5]), halfWidths: new Float32Array([0.9]), tilts: new Float32Array(2) };
    spring.add(batch);
    run(spring, [{ x: 4.9, z: 5, radius: 0.06 }], 0.3);
    // 0.65 m off its root, within its 0.96 m reach, while its bucket lies past those the contact visits.
    run(spring, [{ x: 5.6, z: 5, radius: 0.06 }], 3);
    expect(tilt(batch)).toBeGreaterThan(0.4);
  });

  it('reports a batch changed only while one of its tufts moves', () => {
    const { spring, batch } = tuft();
    expect(spring.step([], FRAME).size).toBe(0);
    // Its bucket is visited, while the tuft lies out of the contact's reach and stays at rest.
    expect(spring.step([{ x: 5.4, z: 5, radius: 0.06 }], FRAME).size).toBe(0);
    expect(spring.step([{ x: 4.98, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(true);
  });

  it('keeps a tuft springing back when another batch is removed', () => {
    const { spring, batch } = tuft();
    const other = { roots: new Float32Array([9, 9]), halfWidths: new Float32Array([0.07]), tilts: new Float32Array(2) };
    spring.add(other);
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    expect(tilt(batch)).toBeGreaterThan(0.5);

    spring.remove(other);
    run(spring, [], 3);

    expect(tilt(batch)).toBeLessThan(0.01);
  });

  it('forgets a removed batch, so a contact on its tufts moves nothing, while a batch sharing their ground still leans', () => {
    const { spring, batch } = tuft();
    const removed = { roots: new Float32Array([5.02, 5]), halfWidths: new Float32Array([0.07]), tilts: new Float32Array(2) };
    spring.add(removed);

    spring.remove(removed);
    const changed = spring.step([{ x: 5, z: 5, radius: 0.06 }], FRAME);

    expect(changed.has(removed)).toBe(false);
    expect(tilt(removed)).toBe(0);
    expect(changed.has(batch)).toBe(true);
  });

  it('bends a batch again once it is added after being retired and removed, or after a clear', () => {
    for (const forget of [(spring: GrassSpring, batch: GrassBatch) => spring.remove(batch), (spring: GrassSpring) => spring.clear()]) {
      const { spring, batch } = tuft();
      spring.retire(batch);
      forget(spring, batch);
      spring.add(batch);
      expect(spring.step([{ x: 4.98, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(true);
    }
  });

  it('stops moving a retired batch, springing back or touched, and forgets it once removed after', () => {
    const { spring, batch } = tuft();
    run(spring, [{ x: 4.98, z: 5, radius: 0.06 }], 0.5);
    const leaning = tilt(batch);

    spring.retire(batch);
    expect(spring.step([], FRAME).has(batch)).toBe(false);
    expect(spring.step([{ x: 5.02, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(false);
    expect(spring.step([], FRAME).has(batch)).toBe(false);
    expect(tilt(batch)).toBe(leaning);

    spring.remove(batch);
    expect(spring.step([{ x: 4.98, z: 5, radius: 0.06 }], FRAME).has(batch)).toBe(false);
  });
});
