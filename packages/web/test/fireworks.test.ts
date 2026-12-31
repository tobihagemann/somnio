import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { FIREWORK_BURSTS_AT, Fireworks } from '@/scene/fireworks';

const GROUND = new THREE.Vector3(10, 1, 10);
const METERS_PER_PIXEL = 0.016;

/** One firework lit at the clock's start, and what of it burns `seconds` in. */
function lit(seed = 0): { fireworks: Fireworks; burningAt: (seconds: number) => { at: THREE.Vector3; color: THREE.Color }[] } {
  const fireworks = new Fireworks(new THREE.Quaternion(), false);
  fireworks.light(GROUND, seed);
  const { geometry } = fireworks.root.children[0] as THREE.Points;
  const burningAt = (seconds: number): { at: THREE.Vector3; color: THREE.Color }[] => {
    fireworks.tick(seconds, false, METERS_PER_PIXEL);
    const [positions, colors] = [geometry.getAttribute('position'), geometry.getAttribute('color')];
    return Array.from({ length: positions.count }, (_, index) => ({
      at: new THREE.Vector3().fromBufferAttribute(positions, index),
      color: new THREE.Color(colors.getX(index), colors.getY(index), colors.getZ(index)),
    })).filter(({ color }) => color.r + color.g + color.b > 0);
  };
  return { fireworks, burningAt };
}

describe('a firework', () => {
  it('climbs straight up from the ground, and more sparks burn from each of its bursts on', () => {
    const { burningAt } = lit();
    const climbing = burningAt(FIREWORK_BURSTS_AT[0]! - 0.1);
    expect(climbing.length).toBeGreaterThan(0);
    expect(climbing.every(({ at }) => at.x === GROUND.x && at.z === GROUND.z && at.y > GROUND.y)).toBe(true);
    for (const burst of FIREWORK_BURSTS_AT) {
      const before = burningAt(burst - 0.01).length;
      expect(burningAt(burst + 0.01).length, `burst at ${burst} s`).toBeGreaterThan(before + 50);
    }
  });

  it('bursts in the colors of its seed, whatever sign that has', () => {
    const colors = (seed: number): string[] => [
      ...new Set(
        lit(seed)
          .burningAt(0.81)
          .map(({ color }) => color.getHexString()),
      ),
    ];
    expect(colors(1)).toEqual(colors(5));
    expect(colors(-3)).toEqual(colors(1));
    expect(colors(2)).not.toEqual(colors(1));
  });

  it.each<[string, (fireworks: Fireworks) => void]>([
    ['its last spark burns out', (fireworks) => fireworks.tick(4, false, METERS_PER_PIXEL)],
    ['the tab stalls', (fireworks) => fireworks.tick(0.5, true, METERS_PER_PIXEL)],
    ['a new space starts', (fireworks) => fireworks.clear()],
  ])('goes with its buffers once %s, and leaves what every firework draws with', (_label, end) => {
    const { fireworks } = lit();
    const { geometry, material } = fireworks.root.children[0] as THREE.Points<THREE.BufferGeometry, THREE.Material>;
    const [freed, kept] = [vi.spyOn(geometry, 'dispose'), vi.spyOn(material, 'dispose')];
    end(fireworks);
    expect(fireworks.root.children).toEqual([]);
    expect(freed).toHaveBeenCalledTimes(1);
    expect(kept).not.toHaveBeenCalled();
  });

  it('draws its sparks as wide in the world however large the canvas is', () => {
    const { fireworks } = lit();
    const { material } = fireworks.root.children[0] as THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
    const widths = [0.016, 0.032].map((metersPerPixel) => {
      fireworks.tick(0.5, false, metersPerPixel);
      return material.size * metersPerPixel;
    });
    expect(widths[1]).toBeCloseTo(widths[0]!, 9);
  });

  it('is one glow that swells and dims where it stands under reduced motion', () => {
    const fireworks = new Fireworks(new THREE.Quaternion(), true);
    fireworks.light(GROUND, 0);
    const [glow, ...rest] = fireworks.root.children as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
    expect(rest).toEqual([]);
    const seen = [0.5, 1.4, 2, 2.6, 3.1].map((seconds) => {
      fireworks.tick(seconds, false, METERS_PER_PIXEL);
      return { opacity: glow!.material.opacity, at: glow!.position.toArray() };
    });
    expect(new Set(seen.map(({ at }) => at.join())).size).toBe(1);
    const [before, rising, full, dimming] = seen.map(({ opacity }) => opacity) as [number, number, number, number, number];
    expect(before).toBe(0);
    expect(full).toBeGreaterThan(rising);
    expect(full).toBeGreaterThan(dimming);
    fireworks.tick(4, false, METERS_PER_PIXEL);
    expect(fireworks.root.children).toEqual([]);
  });
});
