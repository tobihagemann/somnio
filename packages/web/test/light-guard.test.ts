import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { guardDirectLights } from '@/scene/lightGuard';

const CHUNKS = THREE.ShaderChunk as Record<string, string>;
/** The chunks as three ships them, read before any test patches them. */
const SHIPPED = { ...CHUNKS };

const CALL = /RE_Direct\( directLight,/g;
const GUARDED = /if \( directLight\.visible \) RE_Direct\( directLight,/g;

/** The world's programs shade a light only where it reaches, through three's own light loop. */
describe('the direct-light guard', () => {
  afterEach(() => {
    Object.assign(CHUNKS, SHIPPED);
  });

  const guarded = (chunk: string): string => {
    guardDirectLights();
    return CHUNKS[chunk]!;
  };

  it('guards every light kind three shades directly', () => {
    const chunk = guarded('lights_fragment_begin');
    // Point, spot, sun, and directional lights. A three upgrade that reshapes the loop leaves fewer.
    expect(chunk.match(GUARDED)).toHaveLength(4);
    expect(chunk.match(CALL)).toHaveLength(4);
  });

  it('passes over the point lights and the spot lights together, and nothing else, while every one is dark', () => {
    const chunk = guarded('lights_fragment_begin');
    const from = chunk.indexOf('if ( flamesLit ) {\n');
    const to = chunk.indexOf('\n}\n', from);
    const passed = chunk.slice(from, to);
    const asked = chunk.slice(chunk.indexOf('bool flamesLit = false;'), from);
    const kinds = ['pointLights[ i ]', 'spotLights[ i ]', 'directionalLights[ i ]', 'getHemisphereLightIrradiance'];
    expect(kinds.map((kind) => passed.includes(kind))).toEqual([true, true, false, false]);
    expect(kinds.map((kind) => asked.includes(`${kind}.color != vec3( 0.0 )`))).toEqual([true, true, false, false]);
    expect(passed.match(CALL)).toHaveLength(2);
    // Whole blocks, so the branch closes where it opened.
    expect(passed.match(/^\s*#if/gm)).toHaveLength(passed.match(/^\s*#endif/gm)!.length);
  });

  it('adds up what each sun gives in its own shadow, and shades the sum once', () => {
    const chunk = guarded('lights_fragment_begin');
    const suns = chunk.slice(chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), chunk.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )'));
    const [loop, after] = suns.split('#pragma unroll_loop_end') as [string, string];
    expect(loop.indexOf('vec3 sunlight = vec3( 0.0 );')).toBeLessThan(loop.indexOf('#pragma unroll_loop_start'));
    expect(loop.indexOf('sunlight += directLight.color;')).toBeGreaterThan(loop.indexOf('getShadow( directionalShadowMap[ i ]'));
    expect(loop).not.toMatch(CALL);
    expect(after.indexOf('directLight.color = sunlight;')).toBeGreaterThan(-1);
    expect(after.indexOf('directLight.color = sunlight;')).toBeLessThan(after.search(CALL));
  });

  it('has a dark light, and a point light out of reach, light nothing before three works out how it fades', () => {
    const chunk = guarded('lights_pars_begin');
    expect(chunk).toContain('light.visible = directionalLight.color != vec3( 0.0 );');
    const point = chunk.slice(chunk.indexOf('void getPointLightInfo('), chunk.indexOf('#if NUM_SPOT_LIGHTS > 0'));
    const left = point.indexOf('return;');
    expect(point.slice(0, left)).toMatch(/pointLight\.color == vec3\( 0\.0 \) \|\| .*squaredDistance >= pointLight\.distance \* pointLight\.distance/);
    expect(point.slice(0, left)).toMatch(/light\.color = vec3\( 0\.0 \);\s*light\.visible = false;/);
    expect(point.indexOf('getDistanceAttenuation(')).toBeGreaterThan(left);
  });

  it('patches each chunk once however often it runs', () => {
    guardDirectLights();
    const before = { ...CHUNKS };
    guardDirectLights();
    expect(CHUNKS).toEqual(before);
  });

  it.each([
    ['lights_fragment_begin', '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )\n'],
    ['lights_fragment_begin', '#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )\n'],
    ['lights_fragment_begin', 'vDirectionalShadowCoord[ i ] ) : 1.0;'],
    ['lights_pars_begin', 'float lightDistance = length( lVector );\n\t\tlight.color = pointLight.color;'],
    ['lights_pars_begin', 'light.direction = directionalLight.direction;'],
  ])('throws once three reshapes %s at "%s"', (chunk, text) => {
    CHUNKS[chunk] = SHIPPED[chunk]!.replace(text, 'reshaped;');
    expect(CHUNKS[chunk]).not.toBe(SHIPPED[chunk]);
    expect(guardDirectLights).toThrow(chunk);
  });
});
