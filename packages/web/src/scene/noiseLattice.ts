/**
 * The noise's lattice as a texture: what the shader's own hash (`GROUND_NOISE_GLSL`) gives each cell and
 * the three it is blended with, so a noise takes one read in place of four hashes. The ground draws
 * some ten noises a fragment, and the turf on it six a vertex.
 */
import * as THREE from 'three';
import { GROUND_LATTICE_CELLS } from './groundMaterials';

/** As the shader has them, in 32-bit floats. */
const [ACROSS, DOWN, LIFT] = [Math.fround(123.34), Math.fround(456.21), Math.fround(45.32)];

/**
 * The shader's `groundHash` of a cell of the lattice, bit for bit as an Apple GPU rounds it, which fuses the
 * dot product's second term. Every other lit thing works out its clouds by the hash itself, so the two have
 * to agree.
 */
export function latticeHash(column: number, row: number): number {
  const { fround } = Math;
  const x = fract(fround(column * ACROSS));
  const y = fract(fround(row * DOWN));
  const dot = fround(y * fround(y + LIFT) + fround(x * fround(x + LIFT)));
  return fract(fround(fround(x + dot) * fround(y + dot)));
}

const fract = (value: number): number => value - Math.floor(value);

let texture: THREE.DataTexture | undefined;

/** The lattice's texture for `uNoiseLattice`, a cell a texel. Shared by every ground and turf and never freed. */
export function noiseLattice(): THREE.DataTexture {
  if (texture !== undefined) return texture;
  const size = GROUND_LATTICE_CELLS;
  const hashes = Float32Array.from({ length: size * size }, (_, cell) => latticeHash(cell % size, Math.floor(cell / size)));
  const corners = new Float32Array(hashes.length * 4);
  for (let row = 0; row < size; row += 1) {
    const [here, next] = [row * size, ((row + 1) % size) * size];
    for (let column = 0; column < size; column += 1) {
      const right = (column + 1) % size;
      corners.set([hashes[here + column]!, hashes[here + right]!, hashes[next + column]!, hashes[next + right]!], (here + column) * 4);
    }
  }
  // Whole floats, since a value rounded further moves a leaf or a petal here and there. No filter takes them.
  texture = new THREE.DataTexture(corners, size, size, THREE.RGBAFormat, THREE.FloatType);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
