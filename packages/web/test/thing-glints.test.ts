import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Smoke, puffDensity } from '@/scene/smoke';
import { ThingGlints, glintShare } from '@/scene/thingGlints';

describe('a glint', () => {
  it('flashes each on a beat of its own and never goes out', () => {
    const shares = Array.from({ length: 200 }, (_, step) => step / 20);
    for (const index of [0, 1, 2]) {
      const seen = shares.map((seconds) => glintShare(seconds, index));
      expect(Math.min(...seen)).toBeGreaterThan(0.2);
      expect(Math.max(...seen)).toBeGreaterThan(0.95);
    }
    expect(shares.some((seconds) => Math.abs(glintShare(seconds, 0) - glintShare(seconds, 1)) > 0.5)).toBe(true);
  });

  it('is drawn as much larger as the overlay is where the view is zoomed out', () => {
    const glints = new ThingGlints(false, () => {});
    const node = new THREE.Object3D();
    glints.show('thing:Land/pot', node, new THREE.Vector3());
    glints.tick(0.3);
    const size = node.children[0]!.scale.x;
    glints.setOverlayScale(2);
    glints.tick(0.3);
    expect(node.children[0]!.scale.x).toBeCloseTo(2 * size, 6);
  });

  it('stands steady under reduced motion', () => {
    const glints = new ThingGlints(true, () => {});
    const node = new THREE.Object3D();
    glints.show('thing:Land/pot', node, new THREE.Vector3(0, 1, 0));
    const [sprite] = node.children;
    const size = sprite!.scale.x;
    glints.tick(0.5);
    expect(sprite!.scale.x).toBe(size);
    glints.forget('thing:Land/pot');
    expect(node.children).toEqual([]);
  });
});

it('lets smoke rise off its pot, thin to nothing, and stop once the pot is gone', () => {
  expect([puffDensity(0), puffDensity(1)]).toEqual([0, 0]);
  const smoke = new Smoke(false, () => {});
  const pot = new THREE.Object3D();
  smoke.add(pot);
  const [plume] = pot.children;
  const height = (): number => plume!.children[0]!.position.y;
  smoke.tick(0);
  const from = height();
  smoke.tick(1);
  const risen = height();
  expect(risen).toBeGreaterThan(from);
  smoke.forget(pot);
  smoke.tick(2);
  expect(height()).toBe(risen);
  expect(pot.children).toEqual([]);
});

it('sends the first puff of a pot just lit up from the coals, where one long burning shows its whole plume', () => {
  const smoke = new Smoke(false, () => {});
  const [burning, lit] = [new THREE.Object3D(), new THREE.Object3D()];
  smoke.add(burning);
  smoke.add(lit, 12);
  const heights = (pot: THREE.Object3D): number[] => pot.children[0]!.children.filter(({ visible }) => visible).map(({ position }) => position.y);
  const coals = Math.min(...heights(burning));
  smoke.tick(12.5);
  expect([heights(burning).length, heights(lit).length]).toEqual([6, 1]);
  expect(heights(lit)[0]).toBeLessThan(coals + 0.5);
  smoke.tick(17);
  expect(heights(lit)).toHaveLength(6);
});
