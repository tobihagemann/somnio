import * as THREE from 'three';
import { editChunk } from './shaderChunks';

/** three's direct-light call, run once per light in `lights_fragment_begin`. */
const DIRECT_LIGHT_CALL = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const GUARDED_CALL = `if ( directLight.visible ) ${DIRECT_LIGHT_CALL}`;

const POINT_LIGHTS = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )\n';
/** The first block after the point and the spot lights'. */
const SUN_LIGHTS = '#if ( NUM_SUN_LIGHTS > 0 ) && defined( RE_Direct )\n';
/** Whether any light of the pool burns, or the door's. It reads uniforms alone, so the whole draw takes one branch. */
const FLAMES_LIT = `bool flamesLit = false;
#if NUM_POINT_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		flamesLit = flamesLit || pointLights[ i ].color != vec3( 0.0 );
	}
	#pragma unroll_loop_end
#endif
#if NUM_SPOT_LIGHTS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		flamesLit = flamesLit || spotLights[ i ].color != vec3( 0.0 );
	}
	#pragma unroll_loop_end
#endif
if ( flamesLit ) {
`;

const SUN_LOOP = '#pragma unroll_loop_start\n\tfor ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {';
const SUN_LOOP_END = `vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif\n\t\t${GUARDED_CALL}\n\t}\n\t#pragma unroll_loop_end`;
const SUNS_SHADED_ONCE = `vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		sunlight += directLight.color;
	}
	#pragma unroll_loop_end
	getDirectionalLightInfo( directionalLights[ 0 ], directLight );
	directLight.color = sunlight;
	directLight.visible = sunlight != vec3( 0.0 );
	${GUARDED_CALL}`;

const POINT_LIGHT_DISTANCE = `vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );`;
const POINT_LIGHT_GUARD = `vec3 lVector = pointLight.position - geometryPosition;
		float squaredDistance = dot( lVector, lVector );
		if ( pointLight.color == vec3( 0.0 ) || ( pointLight.distance > 0.0 && squaredDistance >= pointLight.distance * pointLight.distance ) ) {
			light.color = vec3( 0.0 );
			light.visible = false;
			return;
		}
		float lightDistance = sqrt( squaredDistance );
		light.direction = lVector / lightDistance;`;

const SUN_VISIBLE = 'light.direction = directionalLight.direction;\n\t\tlight.visible = true;';

/**
 * Skips the work of a light that adds nothing to a fragment, and shades the two suns as one. No pixel
 * changes. The scene keeps a fixed set of lights so its programs never change: a pool of point lights for
 * the flames (see `propLights.ts`) and a spot light for a room's door, every one of them dark outdoors by
 * day, and two suns fading from one to the other (see `sunSnapshots.ts`), one of them often dark. three
 * runs its whole shading model for each of them in every lit fragment, reading a dark sun's shadow map
 * too. Here:
 *
 * - With no flame burning, the pool and the spot light are passed over by one test of their uniforms. A
 *   test a light instead costs an outdoor frame about half a millisecond more.
 * - With some burning, one that is dark or out of reach of the fragment stops at its distance.
 * - A dark sun's shadow is not read.
 * - The suns' light is added up, each in its own shadow, and shaded once, from where the first shines. Both
 *   shine from one direction while both burn (`SunSnapshots.shine`).
 */
export function guardDirectLights(): void {
  const bare = THREE.ShaderChunk.lights_fragment_begin.replaceAll(GUARDED_CALL, DIRECT_LIGHT_CALL);
  THREE.ShaderChunk.lights_fragment_begin = bare.replaceAll(DIRECT_LIGHT_CALL, GUARDED_CALL);
  editChunk('lights_fragment_begin', POINT_LIGHTS, `${FLAMES_LIT}${POINT_LIGHTS}`);
  editChunk('lights_fragment_begin', SUN_LIGHTS, `}\n${SUN_LIGHTS}`);
  editChunk('lights_fragment_begin', SUN_LOOP, `vec3 sunlight = vec3( 0.0 );\n\t${SUN_LOOP}`);
  editChunk('lights_fragment_begin', SUN_LOOP_END, SUNS_SHADED_ONCE);
  editChunk('lights_pars_begin', POINT_LIGHT_DISTANCE, POINT_LIGHT_GUARD);
  editChunk('lights_pars_begin', SUN_VISIBLE, 'light.direction = directionalLight.direction;\n\t\tlight.visible = directionalLight.color != vec3( 0.0 );');
}
