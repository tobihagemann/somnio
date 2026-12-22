import * as THREE from 'three';

/** three's statement of how large a texel is, which both its own taps and the grid's read. */
const TEXEL_SIZE = 'vec2 texelSize = vec2( 1.0 ) / shadowMapSize;';

/**
 * three's PCF taps, statement by statement, from the texel size they are spread by: five Vogel-disk
 * samples, the disk turned per screen pixel by a noise.
 */
const THREE_TAPS = [
  TEXEL_SIZE,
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
 * to a name it lacks, such as the sampler or the map size the grid reads.
 */
const NOISY_TAPS = new RegExp(THREE_TAPS.map((statement) => statement.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*(?:\\/\\/[^\\n]*\\s*)*'));

/**
 * The mean of a fixed 3x3 grid of hardware-filtered taps a texel apart, read in four. The grid covers four
 * texels a side, which weigh 1 - f, 1, 1, and f by how far, `f`, the middle tap stands past a texel's
 * center. A filtered tap between two texels gives them any two weights, so one tap placed by those weights
 * reads each pair.
 */
const GRID_TAPS = `${TEXEL_SIZE}
				vec2 at = shadowCoord.xy * shadowMapSize - 0.5;
				vec2 cell = floor( at );
				vec2 f = at - cell;
				vec2 lowWeight = 2.0 - f;
				vec2 highWeight = 1.0 + f;
				vec2 low = ( cell - 0.5 + 1.0 / lowWeight ) * texelSize;
				vec2 high = ( cell + 1.5 + f / highWeight ) * texelSize;
				shadow = (
					lowWeight.x * lowWeight.y * texture( shadowMap, vec3( low, shadowCoord.z ) ) +
					highWeight.x * lowWeight.y * texture( shadowMap, vec3( high.x, low.y, shadowCoord.z ) ) +
					lowWeight.x * highWeight.y * texture( shadowMap, vec3( low.x, high.y, shadowCoord.z ) ) +
					highWeight.x * highWeight.y * texture( shadowMap, vec3( high, shadowCoord.z ) )
				) / 9.0;`;

/**
 * Softens a shadow's edge with the same taps at every pixel. three turns its taps by a noise fixed to
 * the screen's pixels, so an edge moving across the screen, as every edge does while the camera follows
 * the player, slides through that noise and its pixels sparkle. A fixed grid of filtered taps changes
 * smoothly as the edge moves, so it glides. The taps read as for a `shadow.radius` of 1, three's own,
 * which every light here keeps.
 *
 * A program's cache key does not hold the chunk's text, so this runs before any program compiles:
 * as each renderer is made.
 */
export function smoothShadowEdges(): void {
  THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(NOISY_TAPS, GRID_TAPS);
}
