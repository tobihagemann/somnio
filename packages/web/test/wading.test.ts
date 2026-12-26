import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GroundMark, SectorView } from '@somnio/protocol';
import { rasterizeGround, shoreDistance } from '@/scene/groundField';
import { WATER_SHORE_METERS, groundFragmentChunks, isWater, standsIn } from '@/scene/groundMaterials';
import { WADING_POOL_SIZE, Wading, easedDepth, wadeDepth } from '@/scene/wading';
import type { WadingBody } from '@/scene/wading';
import { interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';

const pool = (materialId: string, x: number, z: number, width: number, depth: number): GroundMark => ({
  id: `${materialId}-${x}-${z}`,
  materialId,
  opacity: 1,
  shape: {
    kind: 'polygon',
    points: [
      { x, z },
      { x: x + width, z },
      { x: x + width, z: z + depth },
      { x, z: z + depth },
    ],
  },
});

function land(name: string, x: number, marks: GroundMark[]): SectorView {
  return outdoorSector(name, { x, z: 0 }, { size: { width: 20, depth: 20 }, ground: { backgroundMaterialId: 'grass-meadow', marks } });
}

describe('how far water lies from its shore', () => {
  it('grows from nothing at the edge to its most in the middle, and is nothing on dry ground', () => {
    const field = rasterizeGround({ sector: land('Lake', 0, [pool('still-water', 4, 4, 10, 10)]), neighbors: [] });
    expect(shoreDistance(field, 9, 9)).toBeCloseTo(WATER_SHORE_METERS, 2);
    expect(shoreDistance(field, 5, 9)).toBeGreaterThan(0.6);
    expect(shoreDistance(field, 5, 9)).toBeLessThan(1.4);
    expect(shoreDistance(field, 2, 9)).toBe(0);
  });

  it('is cut by what is painted over the water, and by no lake that is not there', () => {
    const ford = rasterizeGround({ sector: land('Ford', 0, [pool('meltwater', 0, 5, 20, 10), pool('dirt-path', 8, 5, 4, 10)]), neighbors: [] });
    expect(shoreDistance(ford, 10, 10)).toBe(0);
    expect(shoreDistance(ford, 4, 10)).toBeGreaterThan(1.8);
    expect(rasterizeGround({ sector: land('Salt', 0, [pool('false-lake', 4, 4, 10, 10)]), neighbors: [] }).shore).toBeUndefined();
  });

  it('reads one river through two lands alike, with no shore where they meet', () => {
    const [west, east] = [land('West', 0, [pool('meltwater', 0, 5, 20.4, 10)]), land('East', 20, [pool('meltwater', -0.4, 5, 20.4, 10)])];
    const [here, there] = [rasterizeGround({ sector: west, neighbors: [east] }), rasterizeGround({ sector: east, neighbors: [west] })];
    for (let z = 4; z < 16; z += 0.37) expect(shoreDistance(here, 20, z)).toBeCloseTo(shoreDistance(there, 20, z), 6);
    expect(shoreDistance(here, 20, 10)).toBeCloseTo(WATER_SHORE_METERS, 2);
  });

  it('is the way past its line for the sea', () => {
    const coast = rasterizeGround({ sector: land('Coast', 0, [pool('sea', -1, 12, 22, 9)]), neighbors: [] });
    expect(shoreDistance(coast, 10, 11)).toBe(0);
    expect(shoreDistance(coast, 10, 12.7)).toBeCloseTo(0.7, 5);
    expect(shoreDistance(coast, 10, 19)).toBe(WATER_SHORE_METERS);
  });

  it('has a drowned room deep to its walls, and shallow by what stands out of it', () => {
    const nave = interiorSector('Nave', {
      size: { width: 12, depth: 12 },
      ground: { backgroundMaterialId: 'drowned-water', marks: [pool('nave-paving', 6, 0, 6, 12)] },
    });
    const field = rasterizeGround({ sector: nave, neighbors: [] });
    expect(shoreDistance(field, 0.3, 6)).toBeCloseTo(WATER_SHORE_METERS, 2);
    expect(shoreDistance(field, 5.5, 6)).toBeLessThan(1);
    expect(shoreDistance(field, 9, 6)).toBe(0);
  });

  it('is bound by the grounds whose water is drawn by it', () => {
    expect(isWater('meltwater') && isWater('still-water') && isWater('drowned-water')).toBe(true);
    expect(isWater('false-lake') || isWater('wet-bank') || isWater('nothing')).toBe(false);
    expect(standsIn('meltwater')).toBe(false);
    expect(groundFragmentChunks(['still-water'], false).declarations).toContain('uniform sampler2D uGroundShore;');
    expect(groundFragmentChunks(['meltwater', 'false-lake'], false).declarations).not.toContain('uGroundShore');
  });
});

describe('how deep a body stands', () => {
  it('goes down a soft slope from the shore, with no step in it', () => {
    let before = wadeDepth(0, 0.75, false);
    expect(before).toBe(0);
    for (let meters = 0.05; meters <= WATER_SHORE_METERS; meters += 0.05) {
      const depth = wadeDepth(meters, 0.75, false);
      expect(depth).toBeGreaterThanOrEqual(before);
      expect(depth - before).toBeLessThan(0.02);
      before = depth;
    }
    expect(before).toBeCloseTo(0.2, 9);
  });

  it('never has the water take a small nightmare, nor one that lies', () => {
    expect(wadeDepth(WATER_SHORE_METERS, 0.3, false)).toBeCloseTo(0.09, 9);
    expect(wadeDepth(WATER_SHORE_METERS, 3, false)).toBeCloseTo(0.2, 9);
    expect(wadeDepth(WATER_SHORE_METERS, 0.75, true)).toBeLessThan(0.1);
  });

  it('settles on the depth it stands at', () => {
    let depth = 0;
    for (let frame = 0; frame < 120; frame += 1) depth = easedDepth(depth, 0.2, 1 / 60);
    expect(depth).toBe(0.2);
  });
});

describe('the marks round a body in water', () => {
  const body = (fields: Partial<WadingBody> = {}): WadingBody => ({ id: 'one', x: 0, z: 0, reach: 0.24, depth: 0.2, moving: false, running: false, ...fields });
  const mesh = (wading: Wading): THREE.InstancedMesh => wading.root.children[0] as THREE.InstancedMesh;
  const kinds = (wading: Wading): number[] => {
    const marks = mesh(wading).geometry.getAttribute('aMark');
    return Array.from({ length: mesh(wading).count }, (_, index) => marks.getX(index));
  };
  /** Takes a body `meters` along x over a second. */
  const goes = (wading: Wading, meters: number, fields: Partial<WadingBody>, still = false): void => {
    for (let frame = 0; frame <= 60; frame += 1) wading.tick([body({ x: (meters * frame) / 60, moving: true, ...fields })], 10 + frame / 60, still);
  };

  it('draws a line round one that stands, and nothing while no one wades', () => {
    const wading = new Wading();
    wading.tick([], 0, false);
    expect(mesh(wading).visible).toBe(false);
    wading.tick([body()], 0, false);
    expect(kinds(wading)).toEqual([0]);
  });

  it('leaves rings behind one that walks, and throws up drops round one that runs', () => {
    const [walked, ran] = [new Wading(), new Wading()];
    goes(walked, 1.5, {});
    goes(ran, 3, { running: true });
    expect(new Set(kinds(walked))).toEqual(new Set([0, 1]));
    expect(new Set(kinds(ran))).toEqual(new Set([0, 1, 2]));
    // All of it is over a while after the body stands still, its line aside.
    ran.tick([body({ x: 3 })], 20, false);
    expect(kinds(ran)).toEqual([0]);
  });

  it('leaves its rings to either side of its way by turns, no two alike, so none lie there as a coil', () => {
    const wading = new Wading();
    goes(wading, 3, { running: true });
    const at = new THREE.Matrix4();
    const marks = mesh(wading).geometry.getAttribute('aMark');
    const rings = kinds(wading).flatMap((kind, index) => {
      if (kind !== 1) return [];
      mesh(wading).getMatrixAt(index, at);
      return [{ x: at.elements[12], z: at.elements[14], own: marks.getW(index) }];
    });
    expect(rings.length).toBeGreaterThan(2);
    rings.sort((one, other) => one.x - other.x);
    for (const [index, ring] of rings.slice(1).entries()) {
      expect(ring.x - rings[index]!.x).toBeGreaterThan(0.5);
      expect(Math.sign(ring.z)).toBe(-Math.sign(rings[index]!.z));
    }
    expect(new Set(rings.map(({ own }) => own)).size).toBe(rings.length);
  });

  it('keeps to the line alone under reduced motion, and to the pool however many wade', () => {
    const still = new Wading();
    goes(still, 3, { running: true }, true);
    expect(kinds(still)).toEqual([0]);
    const crowd = new Wading();
    crowd.tick(
      Array.from({ length: WADING_POOL_SIZE + 5 }, (_, index) => body({ id: `body-${index}` })),
      0,
      false,
    );
    expect(mesh(crowd).count).toBe(WADING_POOL_SIZE);
  });

  it('gives up the oldest marks where more run than the pool holds, never a line round a body or a splash just thrown up', () => {
    const crowd = new Wading();
    const frames = 90;
    for (let frame = 0; frame <= frames; frame += 1) {
      const runs = Array.from({ length: 24 }, (_, index) => body({ id: `body-${index}`, x: frame / 20, z: index, moving: true, running: true }));
      crowd.tick(runs, 10 + frame / 60, false);
    }
    expect(mesh(crowd).count).toBe(WADING_POOL_SIZE);
    const marks = mesh(crowd).geometry.getAttribute('aMark');
    const agesOf = (kind: number, seconds: number): number[] => kinds(crowd).flatMap((each, index) => (each === kind ? [marks.getY(index) * seconds] : []));
    const [rings, drops] = [agesOf(1, 1.5), agesOf(2, 0.55)];
    expect(kinds(crowd).filter((kind) => kind === 0)).toHaveLength(24);
    // A step falls every seventh frame and throws up drops, and every other one leaves a ring.
    expect(Math.min(...drops)).toBeLessThan(7 / 60 + 1e-6);
    expect(Math.min(...rings)).toBeLessThan(14 / 60 + 1e-6);
    // A ring lasts 1.5 s where the pool has room for it.
    expect(Math.max(...rings)).toBeLessThan(1);
  });

  it('takes a body put elsewhere at once for one that waded none of the way', () => {
    const wading = new Wading();
    wading.tick([body({ moving: true })], 0, false);
    wading.tick([body({ x: 9, moving: true, running: true })], 0.02, false);
    expect(kinds(wading)).toEqual([0]);
  });
});
