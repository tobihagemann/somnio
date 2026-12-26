import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BOSS_MOVES, TELEGRAPHS } from '@somnio/core';
import { Sea } from '@/scene/sea';
import type { BeachMoves } from '@/scene/sea';

const { metersPerSecond } = BOSS_MOVES.aestas.tide;
const SPOT = { x: 110, z: 52 };
const TIDE = { sector: 'Heart', ...SPOT, meters: 16, to: 16 };

/** The sea on a beach whose spot lies at `SPOT`, stepped by `step`, and what it draws. */
function sea() {
  const water = new Sea();
  let nowMs = 1000;
  const [sheet, rollers, , spray] = water.root.children as [THREE.Mesh, THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh];
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '' };
  (sheet.material as THREE.MeshStandardMaterial).onBeforeCompile(shader as never, undefined as never);
  const step = (seconds: number, moves?: BeachMoves, slice = 0.05): void => {
    for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += slice) {
      nowMs += slice * 1000;
      water.tick(slice, nowMs / 1000, nowMs, moves);
    }
  };
  const uniform = <T>(name: string): T => shader.uniforms[name]!.value as T;
  /** Where each roller drawn stands. */
  const standing = (): THREE.Vector3[] =>
    Array.from({ length: rollers.visible ? rollers.count : 0 }, (_, index) => {
      const matrix = new THREE.Matrix4();
      rollers.getMatrixAt(index, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
  return {
    water,
    step,
    uniform,
    standing,
    rollers,
    spray,
    turn: (meters: number, to: number, sector = 'Heart') => water.turn({ ...TIDE, sector, meters, to }, nowMs),
  };
}

describe('the sea on a beach', () => {
  it('shows from when its tide is told of until its sector, and no other, leaves the view', () => {
    const { water, turn } = sea();
    expect(water.root.visible).toBe(false);
    turn(16, 16);
    expect(water.root.visible).toBe(true);
    water.clear('Shore');
    expect(water.root.visible).toBe(true);
    water.clear('Heart');
    expect(water.root.visible).toBe(false);
  });

  it('comes in at the pace the rules give, and leaves the sand wet behind it as it goes out', () => {
    const { step, turn, uniform } = sea();
    turn(16, 13);
    step(1);
    expect(uniform('uSeaTide')).toBeCloseTo(16 - metersPerSecond, 1);
    step(3);
    expect(uniform('uSeaTide')).toBe(13);
    expect(uniform('uSeaSoaked')).toBe(13);
    turn(13, 16);
    step(2);
    expect(uniform('uSeaTide')).toBe(16);
    expect(uniform<number>('uSeaSoaked')).toBeLessThan(14.5);
    step(10);
    expect(uniform('uSeaSoaked')).toBe(16);
  });

  it('answers how much more of a beach the tide goes on to take, and nothing for one just come into view', () => {
    const { turn } = sea();
    expect([turn(16, 13), turn(13, 12), turn(12, 16), turn(16, 13, 'Shore')]).toEqual([0, 1, -4, 0]);
  });

  it('lies along the line its own land paints, and straight where its tide is out where that paints none', () => {
    const { water, turn, uniform } = sea();
    turn(16, 16);
    const rect = { x: 90, z: 40, width: 40, depth: 40 };
    const line = Float32Array.of(66, 66.5, 65.5, 66);
    const lies = (): { line: number[]; at: number[] } => ({
      line: [...(uniform<THREE.DataTexture>('uSeaLine').image.data as Float32Array)],
      at: uniform<THREE.Vector2>('uSeaLineAt').toArray(),
    });
    water.shore('Shore', line, rect);
    water.shore('Heart', undefined, rect);
    expect(lies()).toEqual({ line: [SPOT.z - TELEGRAPHS.wave.area.northMeters + 16], at: [110, 40] });
    water.shore('Heart', line, rect);
    expect(lies()).toEqual({ line: [...line], at: [95, 10] });
  });

  it('answers where its edge runs as the tide stands, moved up the beach and lying as painted well past its sides', () => {
    const { water, turn, step } = sea();
    expect(water.lineAt(SPOT.x)).toBeUndefined();
    turn(16, 13);
    // Two columns to a meter, painted 1 m farther out for each 10 m east.
    const rect = { x: SPOT.x - 50, z: 0, width: 100, depth: 100 };
    const painted = (x: number): number => 66 + (x - SPOT.x) / 10;
    water.shore(
      'Heart',
      Float32Array.from({ length: 200 }, (_, column) => painted(rect.x + (column + 0.5) / 2)),
      rect,
    );
    step(3);
    expect(water.lineAt(SPOT.x)).toBeCloseTo(painted(SPOT.x) - 3, 1);
    expect(water.lineAt(SPOT.x + 5)).toBeCloseTo(painted(SPOT.x + 5) - 3, 1);
    expect(water.lineAt(SPOT.x + 40)).toBeCloseTo(painted(SPOT.x + 40), 1);
  });

  it('brings a roller up each lane a wave floods, off the tide line as it breaks, and leaves water draining on those alone', () => {
    const { step, turn, uniform, standing } = sea();
    turn(16, 16);
    const wave = { lanes: [0, 3], reach: 16 };
    step(0.05, { spot: SPOT, wave: { ...wave, gathered: 0 } });
    const north = SPOT.z - TELEGRAPHS.wave.area.northMeters;
    expect(standing().map(({ x }) => x)).toEqual([102, 114]);
    expect(standing()[0]!.z).toBeGreaterThan(north + 16);
    expect(uniform<Float32Array>('uSeaFlood')).toEqual(new Float32Array(5));
    step(0.05, { spot: SPOT, wave: { ...wave, gathered: 1, front: 9 } });
    expect(standing()[0]!.z).toBeCloseTo(north + 9);
    expect([...uniform<Float32Array>('uSeaFlood')]).toEqual([1, 0, 0, 1, 0]);
    step(1);
    expect(standing()).toEqual([]);
    const film = [...uniform<Float32Array>('uSeaFilm')];
    expect(film[0]).toBeCloseTo(0.8, 1);
    expect(film.map((left) => left > 0)).toEqual([true, false, false, true, false]);
    step(5);
    expect([...uniform<Float32Array>('uSeaFilm')]).toEqual([0, 0, 0, 0, 0]);
  });

  it('clears a roller toward the end of its back, where its edge would show on the water, and nowhere at its crest', () => {
    const { geometry } = sea().rollers;
    const [position, color] = [geometry.getAttribute('position'), geometry.getAttribute('color')];
    const vertices = Array.from({ length: position.count }, (_, index) => ({ back: position.getZ(index), up: position.getY(index), alpha: color.getW(index) }));
    const end = Math.max(...vertices.map(({ back }) => back));
    expect(vertices.filter(({ back, up }) => up === 0 && back > end - 0.7).every(({ alpha }) => alpha === 0)).toBe(true);
    expect(vertices.filter(({ up }) => up > 0.95).every(({ alpha }) => alpha === 1)).toBe(true);
  });

  it('takes no wave of a beach elsewhere', () => {
    const { step, turn, standing } = sea();
    turn(16, 16);
    step(0.05, { spot: { x: 10, z: 10 }, wave: { lanes: [1], reach: 16, gathered: 0.5 } });
    expect(standing()).toEqual([]);
  });

  it('throws foam up where it bursts, and lets it go within a second', () => {
    const { water, step, turn, spray } = sea();
    turn(16, 16);
    water.splash({ x: 104, z: 55 }, 1, 1000);
    step(0.1);
    expect(spray.visible).toBe(true);
    step(0.9);
    expect(spray.visible).toBe(false);
  });
});
