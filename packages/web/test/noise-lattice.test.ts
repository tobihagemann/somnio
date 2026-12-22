import { describe, expect, it } from 'vitest';
import { GROUND_NOISE_GLSL } from '@/scene/groundMaterials';
import { latticeHash, noiseLattice } from '@/scene/noiseLattice';

/** The lattice the ground's and the turf's noise is read from, which must hold what the shader's own hash gives. */
describe("the noise's lattice", () => {
  it.each([
    // x and y are the fractions of 123.339996 and 456.209991, 32 bits' nearest to 123.34 and 456.21, times the cell, and d is x(x + 45.32) + y(y + 45.32).
    [0, 0, 0],
    // x 0.3399963, y 0, d 15.524232: 15.864228 * 15.524232 = 246.2799
    [1, 0, 0.2799],
    // x 0, y 0.2099915, d 9.560909: 9.560909 * 9.770901 = 93.4187
    [0, 1, 0.4187],
    // x 0.3399963, y 0.2099915, d 25.085141: 25.425137 * 25.295132 = 643.1322
    [1, 1, 0.1322],
  ])('hashes cell %i, %i as worked out by hand', (column, row, expected) => {
    expect(latticeHash(column, row)).toBeCloseTo(expected, 3);
  });

  /** Rounded after each multiplication, or in 64-bit floats, it is 0.6936, and other cells stray further. */
  it('hashes a cell as an Apple GPU does, which rounds the dot product once', () => {
    expect(latticeHash(1, 18)).toBe(0.694091796875);
  });

  it("hashes by the shader's own numbers, over as many cells", () => {
    expect(GROUND_NOISE_GLSL).toContain('p = fract(mod(p, 256.0000) * vec2(123.34, 456.21));\n  p += dot(p, p + 45.32);\n  return fract(p.x * p.y);');
    const { width, height } = noiseLattice().image;
    expect([width, height]).toEqual([256, 256]);
  });

  it('holds each cell with the next along x, the next along y, and the one past both, round the edge as within', () => {
    const texels = noiseLattice().image.data as Float32Array;
    const texel = (column: number, row: number): number[] => [...texels.slice((row * 256 + column) * 4, (row * 256 + column) * 4 + 4)];
    for (const [column, row, right, below] of [
      [17, 40, 18, 41],
      [255, 3, 0, 4],
      [9, 255, 10, 0],
      [255, 255, 0, 0],
    ] as const) {
      expect(texel(column, row)).toEqual([latticeHash(column, row), latticeHash(right, row), latticeHash(column, below), latticeHash(right, below)]);
    }
  });
});
