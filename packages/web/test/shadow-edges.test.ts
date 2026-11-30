import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { smoothShadowEdges } from '@/scene/shadowEdges';

/** The chunk as three ships it, read before any test patches it. */
const SHIPPED = THREE.ShaderChunk.shadowmap_pars_fragment;
const GRID_TAP = 'shadow += texture( shadowMap, vec3( shadowCoord.xy + vec2( float( ix ), float( iy ) ) * radius, shadowCoord.z ) );';

/** The world's shadow edges are filtered by the same taps at every pixel, through three's own PCF function. */
describe('the shadow edges', () => {
  it('replaces the noise-turned taps with a fixed grid spread by its own radius', () => {
    smoothShadowEdges();
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
    // The sun and the door's spot light shadow through `getShadow`, the function patched. No point
    // light casts a shadow, so `getPointShadow` keeps three's taps.
    // A three upgrade that reshapes its PCF taps leaves the noise-turned disk in place.
    expect(chunk).not.toMatch(/vogelDiskSample\( 0, 5, phi \) \* radius/);
    expect(chunk).toMatch(
      /vec2 radius = shadowRadius \* texelSize;\s*shadow = 0\.0;\s*for \( int ix = - 1; ix <= 1; ix \+\+ \) \{\s*for \( int iy = - 1; iy <= 1; iy \+\+ \) \{/,
    );
    expect(chunk.split(GRID_TAP)).toHaveLength(2);
    expect(chunk.match(/shadow \/= 9\.0;/g)).toHaveLength(1);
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
