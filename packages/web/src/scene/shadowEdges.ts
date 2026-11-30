import * as THREE from 'three';

/**
 * three's PCF taps, statement by statement, from the radius they are spread by: five Vogel-disk
 * samples, the disk turned per screen pixel by a noise.
 */
const THREE_TAPS = [
  'vec2 radius = shadowRadius * texelSize;',
  'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;',
  'shadow = (',
  ...[0, 1, 2, 3, 4].map(
    (sample) => `texture( shadowMap, vec3( shadowCoord.xy + vogelDiskSample( ${sample}, 5, phi ) * radius, shadowCoord.z ) )${sample < 4 ? ' +' : ''}`,
  ),
  ') * 0.2;',
];

/**
 * The taps exactly as three writes them, with only whitespace and comment lines between statements.
 * A three that renames or reshapes anything in them leaves the chunk unpatched, rather than patched
 * to a name it lacks, such as the sampler or the radius the grid reads.
 */
const NOISY_TAPS = new RegExp(THREE_TAPS.map((statement) => statement.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*(?:\\/\\/[^\\n]*\\s*)*'));

/** A fixed 3x3 grid of hardware-filtered taps, `shadow.radius` texels apart. */
const GRID_TAPS = `vec2 radius = shadowRadius * texelSize;
				shadow = 0.0;
				for ( int ix = - 1; ix <= 1; ix ++ ) {
					for ( int iy = - 1; iy <= 1; iy ++ ) {
						shadow += texture( shadowMap, vec3( shadowCoord.xy + vec2( float( ix ), float( iy ) ) * radius, shadowCoord.z ) );
					}
				}
				shadow /= 9.0;`;

/**
 * Softens a shadow's edge with the same taps at every pixel. three turns its taps by a noise fixed to
 * the screen's pixels, so an edge moving across the screen, as every edge does while the camera follows
 * the player, slides through that noise and its pixels sparkle. A fixed grid of filtered taps changes
 * smoothly as the edge moves, so it glides.
 *
 * A program's cache key does not hold the chunk's text, so this runs before any program compiles:
 * as each renderer is made.
 */
export function smoothShadowEdges(): void {
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(NOISY_TAPS, GRID_TAPS);
}
