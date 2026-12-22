import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { smoothShadowEdges } from '@/scene/shadowEdges';

/** The chunk as three ships it, read before any test patches it. */
const SHIPPED = THREE.ShaderChunk.shadowmap_pars_fragment;
const TAP = /texture\( shadowMap, vec3\( (\w+(?:\.x)?(?:, \w+\.y)?), shadowCoord\.z \) \)/g;

/** The world's shadow edges are filtered by the same taps at every pixel, through three's own PCF function. */
describe('the shadow edges', () => {
  /** What `getShadow` runs in place of three's taps. */
  const taps = (): string => {
    smoothShadowEdges();
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    const from = chunk.indexOf('vec2 at = shadowCoord.xy');
    return chunk.slice(from, chunk.indexOf('/ 9.0;', from) + 6);
  };

  it('replaces the noise-turned taps with four at fixed places, each weighed by its own row and column', () => {
    const read = taps();
    // The sun and the door's spot light shadow through `getShadow`, the function patched. No point
    // light casts a shadow, so `getPointShadow` keeps three's taps.
    // A three upgrade that reshapes its PCF taps leaves the noise-turned disk in place.
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).not.toMatch(/vogelDiskSample\( 0, 5, phi \) \* radius/);
    expect(read).not.toContain('gl_FragCoord');
    expect([...read.matchAll(TAP)].map((match) => match[1])).toEqual(['low', 'high.x, low.y', 'low.x, high.y', 'high']);
    expect([...read.matchAll(/(\w+Weight)\.x \* (\w+Weight)\.y/g)].map((match) => match.slice(1))).toEqual([
      ['lowWeight', 'lowWeight'],
      ['highWeight', 'lowWeight'],
      ['lowWeight', 'highWeight'],
      ['highWeight', 'highWeight'],
    ]);
  });

  /** The two axes are alike, so the shader's own lines, worked out here along one of them, say what a row of taps gives. */
  it('gives along each axis the mean of three filtered taps a texel apart', () => {
    expect([...taps().matchAll(/vec2 (\w+ = [^;]*);/g)].map((match) => match[1])).toEqual([
      'at = shadowCoord.xy * shadowMapSize - 0.5',
      'cell = floor( at )',
      'f = at - cell',
      'lowWeight = 2.0 - f',
      'highWeight = 1.0 + f',
      'low = ( cell - 0.5 + 1.0 / lowWeight ) * texelSize',
      'high = ( cell + 1.5 + f / highWeight ) * texelSize',
    ]);
    const TEXELS = 16;
    const lit = Array.from({ length: TEXELS }, (_, texel) => (texel * 7) % 5 < 2);
    /** A hardware-filtered tap at `coordinate`, from 0 to 1 over the map. */
    const tap = (coordinate: number): number => {
      const at = coordinate * TEXELS - 0.5;
      const texel = Math.floor(at);
      return Number(lit[texel]) * (1 - (at - texel)) + Number(lit[texel + 1]) * (at - texel);
    };
    for (const texels of [5, 5.25, 5.5, 5.93, 6.31, 7.5, 8.77]) {
      const coordinate = texels / TEXELS;
      const at = coordinate * TEXELS - 0.5;
      const cell = Math.floor(at);
      const f = at - cell;
      const [lowWeight, highWeight] = [2 - f, 1 + f];
      const [low, high] = [(cell - 0.5 + 1 / lowWeight) / TEXELS, (cell + 1.5 + f / highWeight) / TEXELS];
      const grid = (tap(coordinate - 1 / TEXELS) + tap(coordinate) + tap(coordinate + 1 / TEXELS)) / 3;
      expect((lowWeight * tap(low) + highWeight * tap(high)) / 3, `${texels}`).toBeCloseTo(grid, 9);
    }
  });

  it.each([
    [
      'the sampler',
      (chunk: string) =>
        chunk.replaceAll('texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample', 'texture( pcfDepthMap, vec3( shadowCoord.xy + vogelDiskSample'),
    ],
    [
      'the radius',
      (chunk: string) =>
        chunk
          .replace('vec2 radius = shadowRadius * texelSize;', 'vec2 sampleRadius = shadowRadius * texelSize;')
          .replaceAll(' * radius, shadowCoord.z', ' * sampleRadius, shadowCoord.z'),
    ],
    ['the map size', (chunk: string) => chunk.replaceAll('vec2( 1.0 ) / shadowMapSize;', 'vec2( 1.0 ) / mapSize;')],
    ['the coordinates', (chunk: string) => chunk.replaceAll('vec3( shadowCoord.xy + vogelDiskSample', 'vec3( projected.xy + vogelDiskSample')],
  ])('leaves the shipped chunk unpatched once three renames %s in its taps', (_label, rename) => {
    const reshaped = rename(SHIPPED);
    expect(reshaped).not.toBe(SHIPPED);
    const before = THREE.ShaderChunk.shadowmap_pars_fragment;
    try {
      THREE.ShaderChunk.shadowmap_pars_fragment = reshaped;
      smoothShadowEdges();
      expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(reshaped);
    } finally {
      THREE.ShaderChunk.shadowmap_pars_fragment = before;
    }
  });

  it.each([0, 1, 2, 3, 4])('leaves the shipped chunk unpatched once three reshapes its tap %i alone', (sample) => {
    const reshaped = SHIPPED.replace(`vogelDiskSample( ${sample}, 5, phi )`, `vogelDiskSample( ${sample}, 6, phi )`);
    expect(reshaped).not.toBe(SHIPPED);
    const before = THREE.ShaderChunk.shadowmap_pars_fragment;
    try {
      THREE.ShaderChunk.shadowmap_pars_fragment = reshaped;
      smoothShadowEdges();
      expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(reshaped);
    } finally {
      THREE.ShaderChunk.shadowmap_pars_fragment = before;
    }
  });

  it('patches the chunk once however often it runs', () => {
    smoothShadowEdges();
    const before = THREE.ShaderChunk.shadowmap_pars_fragment;
    smoothShadowEdges();
    expect(THREE.ShaderChunk.shadowmap_pars_fragment).toBe(before);
  });
});
