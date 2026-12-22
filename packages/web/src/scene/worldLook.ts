/**
 * The world's look past its lights: cloud shadows on the sun, a darkened foot where a prop meets the
 * ground, a soft rim on bodies and props, a little haze, and a grade over it all. It lives in three's
 * own shader chunks, so every lit material carries it, and what it reads comes with the scene's fog
 * (`LookClock`), so none needs a uniform of its own. An unlit material, such as a plaque's, a ring's, or
 * a halo's, takes none of it.
 */
import * as THREE from 'three';
import { turnShares } from './dayNightSun';
import { glslFloat } from './glsl';
import { noiseHashGLSL } from './groundMaterials';
import { editChunk, requireChunkText } from './shaderChunks';

/** Cloud shadows: how dark, how many noise cells a meter, and how many meters a second they drift. */
const CLOUDS = { strength: 0.35, scale: 0.06, speed: 0.22 };
/** The shade at a prop's foot: how strong at the ground, how many meters up it fades out, and what a whole shade multiplies the light by. */
const FOOT = { strength: 0.5, height: 0.8, tint: [0.16, 0.17, 0.24] };
const RIM = 0.1;
/** The haze's share at its thickest, and how far above the middle of the view, in meters, it begins and is thickest. */
const HAZE = { amount: 0.06, start: 4, end: 14 };
const GRADE = { saturation: 1.04, contrast: 1.04, shadows: [0, 0.002, 0.008], highlights: [1.01, 1, 0.985] };

const vec3 = (channels: readonly number[]): string => `vec3( ${channels.map(glslFloat).join(', ')} )`;

/** The clouds' noise, worked out by the hash itself where a material brings no texture of it, and the grade. The hash is the ground's own, or a cloud's shadow would break where a prop meets the ground. */
const LOOK_FUNCTIONS = /* glsl */ `
		#if defined( LOOK_GROUND ) || defined( LOOK_TURF )
		#define lookNoise groundNoise
		#else
		${noiseHashGLSL('lookHash')}
		float lookNoise( vec2 p ) {
			vec2 cell = floor( p );
			vec2 u = smoothstep( 0.0, 1.0, p - cell );
			return mix(
				mix( lookHash( cell ), lookHash( cell + vec2( 1.0, 0.0 ) ), u.x ),
				mix( lookHash( cell + vec2( 0.0, 1.0 ) ), lookHash( cell + vec2( 1.0, 1.0 ) ), u.x ),
				u.y
			);
		}
		#endif
		vec3 lookGrade( vec3 color ) {
			float light = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
			color = max( mix( vec3( light ), color, ${glslFloat(GRADE.saturation)} ), 0.0 );
			color = 0.18 * pow( color / 0.18, vec3( ${glslFloat(GRADE.contrast)} ) );
			color += ${vec3(GRADE.shadows)} * ( 1.0 - saturate( light * 3.0 ) );
			color *= mix( vec3( 1.0 ), ${vec3(GRADE.highlights)}, saturate( light * 1.5 ) );
			return saturate( color );
		}`;

/**
 * What the fragment takes of the clouds and of the shade under things. A material that works out its own
 * contact shade says so with a define: `LOOK_GROUND` reads a `float groundContact` its fragment stage
 * has set, and `LOOK_TURF` a varying `float vTurfContact`. Neither takes the rim. Both bring the noise the
 * clouds are drawn from too, the same one read more cheaply (`GROUND_NOISE_GLSL`).
 */
const LOOK_SHADE = /* glsl */ `
float lookSun = 1.0;
#ifdef USE_FOG
#define LOOK_LIT
vec3 lookWorld = cameraPosition - ( vec4( vViewPosition, 0.0 ) * viewMatrix ).xyz;
float lookUpward = max( ( vec4( normal, 0.0 ) * viewMatrix ).y, 0.0 );
if ( fogFar > 0.0 && fogNear >= 0.0 ) {
	vec2 lookDrift = lookWorld.xz * ${glslFloat(CLOUDS.scale)} + fogNear * ${glslFloat(CLOUDS.speed * CLOUDS.scale)} * vec2( 1.0, 0.45 );
	float lookCloud = 0.65 * lookNoise( lookDrift ) + 0.35 * lookNoise( lookDrift * 2.7 + 11.0 );
	lookSun -= ${glslFloat(CLOUDS.strength)} * fogFar * smoothstep( 0.46, 0.66, lookCloud );
}
#if defined( LOOK_GROUND )
float lookContact = groundContact;
#elif defined( LOOK_TURF )
float lookContact = vTurfContact;
#else
float lookLow = 1.0 - smoothstep( 0.0, ${glslFloat(FOOT.height)}, lookWorld.y );
float lookContact = fogFar < 0.0 ? 0.0 : ${glslFloat(FOOT.strength)} * lookLow * lookLow * ( 1.0 - 0.85 * lookUpward );
#endif
#endif
`;

const LOOK_LIGHT = /* glsl */ `#ifdef LOOK_LIT
outgoingLight *= mix( vec3( 1.0 ), ${vec3(FOOT.tint)}, lookContact );
if ( fogFar > 0.0 ) {
	#if ! defined( LOOK_GROUND ) && ! defined( LOOK_TURF )
	float lookEdge = 1.0 - max( normal.z, 0.0 );
	outgoingLight += ${glslFloat(2 * RIM)} * lookEdge * lookEdge * lookEdge * ( 0.35 + 0.65 * lookUpward ) * ( diffuseColor.rgb + 0.12 ) * hemisphereLights[ 0 ].skyColor;
	#endif
	outgoingLight = mix( outgoingLight, fogColor, ${glslFloat(HAZE.amount)} * fogFar * smoothstep( ${glslFloat(HAZE.start)}, ${glslFloat(HAZE.end)}, - vViewPosition.y ) );
}
#endif
`;

/** three's blend toward the fog, the last line of `fog_fragment`. */
const FOG_BLEND = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

/**
 * Puts the look in three's chunks (`editChunk`). The grade follows the tone mapping in the fragment's own
 * body rather than standing in three's `CustomToneMapping`: three puts that function ahead of the program,
 * before the fog's uniforms are declared.
 */
export function installWorldLook(): void {
  editChunk('fog_pars_fragment', 'uniform float fogFar;', `uniform float fogFar;\n${LOOK_FUNCTIONS}`);
  editChunk('lights_fragment_begin', 'vec3 geometryPosition = - vViewPosition;', `${LOOK_SHADE}vec3 geometryPosition = - vViewPosition;`);
  const sunlight = 'getDirectionalLightInfo( directionalLight, directLight );';
  editChunk('lights_fragment_begin', sunlight, `${sunlight}\n\t\tdirectLight.color *= lookSun;`);
  editChunk('opaque_fragment', '#ifdef OPAQUE', `${LOOK_LIGHT}#ifdef OPAQUE`);
  const toneMapping = 'gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );';
  editChunk(
    'tonemapping_fragment',
    toneMapping,
    `${toneMapping}\n\t#ifdef LOOK_LIT\n\tif ( fogFar > 0.0 ) gl_FragColor.rgb = lookGrade( gl_FragColor.rgb );\n\t#endif`,
  );
  // Nothing fogs: the fog only carries what the look reads.
  if (THREE.ShaderChunk.fog_fragment !== '') {
    requireChunkText('fog_fragment', FOG_BLEND);
    THREE.ShaderChunk.fog_fragment = '';
  }
}

/**
 * Where the light is, as the fog's `far` says it to the shaders:
 *
 * - above 0, outdoors: clouds and haze by that much, 1 by day and `night` at night, with the rim, the
 *   grade, and the darkened foot whole
 * - 0, in a room: the darkened foot alone
 * - below 0, in a portrait: nothing of the look
 */
export const LOOK_REACH = { day: 1, night: 0.45, room: 0, portrait: -1 };

/** Tuned as they reach the shader: three hands a fog's color over in the screen's color space, and the haze mixes it in as it comes. */
const HAZE_COLORS = { noon: new THREE.Color(0xdde8ee), twilight: new THREE.Color(0xf0c8a8), night: new THREE.Color(0x2a3860) };
/** How much darker than its color the haze stands at full night. */
const NIGHT_HAZE_DIMMING = 0.72;
/** What the fog's `near` says while no clouds are drawn. */
const NO_CLOUDS = -1;

/**
 * What the look's shaders read, carried by the scene's fog, whose uniforms three refreshes on every
 * material: its color is the haze, `near` the look's clock in seconds, or below 0 for no cloud shadows,
 * and `far` where the light is (`LOOK_REACH`). The fog stays one object for the scene's life, since
 * whether a scene has a fog is part of every program's key.
 */
export class LookClock {
  readonly fog = new THREE.Fog(0xffffff, 0, LOOK_REACH.day);
  /** How long the look has moved for, which the wind and the clouds run by. */
  seconds = 0;
  /** Whether clouds shade the sun, from the next tick on. */
  clouds = true;
  private readonly still: boolean;

  /** `still` holds the look's motion, for a player who asks for less. */
  constructor(still: boolean) {
    this.still = still;
  }

  tick(dt: number): void {
    if (!this.still) this.seconds += dt;
    this.fog.near = this.clouds ? this.seconds : NO_CLOUDS;
  }

  /** Takes the look of an hour outdoors, or of a room, whatever the hour. */
  light(hourOfDay: number, indoors: boolean): void {
    const { day, night } = turnShares(hourOfDay);
    this.fog.far = indoors ? LOOK_REACH.room : THREE.MathUtils.lerp(LOOK_REACH.day, LOOK_REACH.night, night);
    this.fog.color
      .copy(HAZE_COLORS.twilight)
      .lerp(HAZE_COLORS.noon, day)
      .lerp(HAZE_COLORS.night, night)
      .multiplyScalar(1 - NIGHT_HAZE_DIMMING * night);
  }
}
