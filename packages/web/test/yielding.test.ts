import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { objectModel } from '@somnio/core';
import type { ModelRegistry } from '@somnio/core';
import { rasterizeGround } from '@/scene/groundField';
import { GrassSpring } from '@/scene/grassSpring';
import type { GrassBatch } from '@/scene/grassSpring';
import { YIELD_CELL_METERS, scatterSector } from '@/scene/scatter';
import { stemPoints, writeYield, yieldsBy } from '@/scene/yielding';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';

/** A stem at `x` with a blossom that hangs a finger over its top, touching nothing. */
function flower(x: number): THREE.BufferGeometry[] {
  return [new THREE.BoxGeometry(0.02, 0.4, 0.02).translate(x, 0.2, 0), new THREE.SphereGeometry(0.06, 6, 4).translate(x + 0.03, 0.47, 0)];
}

const FERN = {
  id: 'fern',
  model: { stem: 'Fern', expectedClips: [] },
  footprint: { width: 1, depth: 0.6 },
  solidity: 'soft' as const,
  colliders: [],
  walkSurfaces: [],
  doors: [],
  yields: 0.8,
};
const registry: ModelRegistry = { ...TEST_REGISTRY, objectModels: [...TEST_REGISTRY.objectModels, FERN] };

function pointsUnder(placements: { modelId: string; x: number; z: number }[]) {
  const sector = outdoorSector('Field', { x: 0, z: 0 }, { placements: placements.map((each, index) => ({ id: `p-${index}`, yaw: 0, elevation: 0, ...each })) });
  return scatterSector({ sector, neighbors: [], field: rasterizeGround({ sector, neighbors: [] }), registry }).plants;
}

describe('where a plant reads its lean', () => {
  it('is one point for a stem and the blossom over it, and another for the next', () => {
    const geometry = mergeGeometries([...flower(-0.3), ...flower(0.3)]);
    const points = stemPoints(geometry);
    const positions = geometry.getAttribute('position');
    const reads = new Map<number, Set<string>>();
    for (let vertex = 0; vertex < positions.count; vertex += 1) {
      const side = Math.sign(positions.getX(vertex));
      reads.set(side, (reads.get(side) ?? new Set()).add(`${points[vertex * 2]!.toFixed(3)} ${points[vertex * 2 + 1]!.toFixed(3)}`));
    }
    expect([...reads.values()].map((each) => each.size)).toEqual([1, 1]);
    expect(points[0]).toBeCloseTo(-0.3, 1);
  });

  it('is kept with the model, whose plants share one program', () => {
    const plant = (): THREE.Mesh => new THREE.Mesh(mergeGeometries(flower(0)), new THREE.MeshStandardMaterial());
    const [one, other] = [plant(), plant()];
    yieldsBy(one, 0.9);
    yieldsBy(other, 0.5);
    expect(one.geometry.getAttribute('aYieldAt').count).toBe(one.geometry.getAttribute('position').count);
    const keys = [one, other].map((mesh) => (mesh.material as THREE.Material).customProgramCacheKey());
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).not.toBe(new THREE.MeshStandardMaterial().customProgramCacheKey());
  });
});

describe('the points under the plants', () => {
  it('lie on one grid of the space under what gives way alone, each once', () => {
    expect(objectModel(registry, 'box')!.yields).toBeUndefined();
    expect(pointsUnder([{ modelId: 'box', x: 5, z: 5 }])).toBeUndefined();
    const one = pointsUnder([{ modelId: 'fern', x: 5, z: 5 }])!;
    const both = pointsUnder([
      { modelId: 'fern', x: 5, z: 5 },
      { modelId: 'fern', x: 5, z: 5 },
    ])!;
    expect(both.roots).toEqual(one.roots);
    for (const at of one.roots) expect(Math.abs(at / YIELD_CELL_METERS - Math.round(at / YIELD_CELL_METERS))).toBeLessThan(1e-4);
    // A cell past the footprint on every side.
    expect([...one.roots].filter((_, index) => index % 2 === 0).reduce((low, x) => Math.min(low, x), Infinity)).toBeCloseTo(4.4, 5);
  });

  it('lean from a body and come back upright in the texture the plants read', () => {
    const { roots, index } = pointsUnder([{ modelId: 'fern', x: 5, z: 5 }])!;
    const batch: GrassBatch = { roots, index, halfWidth: 0.2, tilts: new Float32Array(roots.length) };
    const spring = new GrassSpring();
    spring.add(batch);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    yieldsBy(mesh, 1);
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '#include <project_vertex>', fragmentShader: '' };
    (mesh.material as THREE.Material).onBeforeCompile(
      shader as unknown as THREE.WebGLProgramParametersWithUniforms,
      undefined as unknown as THREE.WebGLRenderer,
    );
    expect(shader.vertexShader).toContain('uYield');
    const texture = shader.uniforms['uYield']!.value as THREE.DataTexture;
    const leanAt = (x: number, z: number): number =>
      (texture.image.data as Uint8Array)[(Math.round(z / YIELD_CELL_METERS) * 256 + Math.round(x / YIELD_CELL_METERS)) * 2]! - 128;

    for (let frame = 0; frame < 20; frame += 1) spring.step([{ x: 5, z: 5, radius: 0.06 }], 1 / 60);
    writeYield(spring, [batch]);
    expect(leanAt(5.2, 5)).toBeGreaterThan(20);
    expect(leanAt(4.8, 5)).toBeLessThan(-20);
    expect(leanAt(5.6, 5)).toBe(0);

    for (let frame = 0; frame < 300; frame += 1) spring.step([], 1 / 60);
    writeYield(spring, [batch]);
    expect(spring.leaningOf(batch).size).toBe(0);
    expect((texture.image.data as Uint8Array).every((byte) => byte === 128)).toBe(true);
  });
});
