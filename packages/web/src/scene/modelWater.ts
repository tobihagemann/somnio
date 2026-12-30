/**
 * The water that is part of a model: a spring's basin, a trough, a sluice and its ditch, and what pours,
 * from a spout, over a lip, or out of a tap. The pack names the material of such faces, and whatever model
 * carries them draws them with one material for each name.
 *
 * `Water` is the floors' own (`groundStill`), so a channel and the pool it leaves are one. Its vertex color
 * says what the shader cannot see: how far the point lies from the water's edge in red, and in green and
 * blue which way of the model's and how much it runs.
 *
 * `Falling`, `Meltwater` where a river goes over, and `Ale` for what an inn has on tap pour: streaks and
 * lumps run down them, and where one has broken up it is cut away, so it stays opaque. Its vertex color
 * says how long ago the water at a point left its lip in red, how far it has broken up in green, and
 * where it lies across the stream in blue.
 */
import * as THREE from 'three';
import { glslFloat } from './glsl';
import { GROUND_GLSL_FUNCTIONS, GROUND_NOISE_GLSL, GROUND_RECIPES, POUR_CELLS, WATER_SHORE_METERS, waterFlow } from './groundMaterials';
import { noiseLattice } from './noiseLattice';

/** How far the water has moved (`waterFlow`), which the scene brings on with its floors'. */
export const MODEL_WATER_FLOW: THREE.IUniform<number[]> = { value: waterFlow(0) };

const WATER_PALETTE = GROUND_RECIPES['still-water'].palette;

/** Each material the pack names, and how it is made. */
const LIQUIDS: Readonly<Record<string, () => THREE.Material>> = {
  Water: () =>
    liquid('Water', WATER_PALETTE, {
      key: 'somnio-model-water',
      vertex: WATER_VERTEX,
      varyings: WATER_VARYINGS,
      functions: GROUND_GLSL_FUNCTIONS,
      color: WATER_COLOR,
      normal: WATER_NORMAL,
    }),
  Falling: () => pouring('Falling', WATER_PALETTE),
  Meltwater: () => pouring('Meltwater', GROUND_RECIPES.meltwater.palette),
  Ale: () => pouring('Ale', [0xffa31f, 0xc96a10, 0xffc04a, 0xfff0c4]),
};

/** Shared by every model and never freed, as the noise's lattice is. */
const materials = new Map<string, THREE.Material>();

/** Has the model's faces of water drawn as water. */
export function drawWater(model: THREE.Object3D): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (!mesh.isMesh) return;
    const { name } = mesh.material;
    const make = LIQUIDS[name];
    if (make === undefined) return;
    if (!materials.has(name)) materials.set(name, make());
    mesh.material = materials.get(name)!;
  });
}

/** How a liquid's faces are drawn: the program's key, what its vertex stage tells the fragment, and the GLSL that ends in a `GroundSurface water` and a `diffuseColor`. */
interface LiquidShader {
  readonly key: string;
  readonly varyings: string;
  readonly vertex: string;
  readonly functions: string;
  readonly color: string;
  readonly normal: string;
}

function liquid(name: string, colors: readonly number[], { key, varyings, vertex, functions, color, normal }: LiquidShader): THREE.Material {
  const material = new THREE.MeshStandardMaterial({ name, vertexColors: true, metalness: 0 });
  // The look takes the ground's own contact shade and noise (see `worldLook.ts`).
  material.defines = { ...material.defines, LOOK_GROUND: '' };
  const palette = colors.map((hex) => new THREE.Color(hex));
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uGroundFlow'] = MODEL_WATER_FLOW;
    shader.uniforms['uNoiseLattice'] = { value: noiseLattice() };
    shader.uniforms['uWaterPalette'] = { value: palette };
    shader.vertexShader = `${varyings}\n${shader.vertexShader.replace('#include <project_vertex>', vertex)}`;
    shader.fragmentShader = `${varyings}
uniform vec3 uWaterPalette[4];
uniform float uGroundFlow[${waterFlow(0).length}];
${functions}
${shader.fragmentShader
  .replace('vec4 diffuseColor = vec4( diffuse, opacity );', color)
  .replace('#include <color_fragment>', '')
  .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = water.roughness;')
  .replace('#include <normal_fragment_maps>', normal)}`;
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** What is cut away of it leaves a smooth edge, which the samples of a pixel make, so it stays opaque. */
function pouring(name: string, colors: readonly number[]): THREE.Material {
  const material = liquid(name, colors, POURING);
  material.alphaToCoverage = true;
  // The canvas keeps its own alpha, or the page would shine through those edges.
  material.blending = THREE.CustomBlending;
  material.blendSrc = THREE.OneFactor;
  material.blendDst = THREE.ZeroFactor;
  material.blendSrcAlpha = THREE.ZeroFactor;
  material.blendDstAlpha = THREE.OneFactor;
  return material;
}

/** How much finer than a pool's the water of a basin or a trough stirs, which holds a few hands of it. */
const FINER = 1.8;

const WATER_VARYINGS = 'varying vec3 vWaterAt;\nvarying vec2 vWaterRun;';

const WATER_VERTEX = /* glsl */ `#include <project_vertex>
vWaterAt = vec3( ( modelMatrix * vec4( transformed, 1.0 ) ).xz, color.r * ${glslFloat(WATER_SHORE_METERS)} );
vec2 waterRun = 2.0 * color.gb - 1.0;
// A color's byte misses 0.5 by a little, which far from the origin would shear water that runs one way.
waterRun *= step( 0.01, abs( waterRun ) );
vWaterRun = ( modelMatrix * vec4( waterRun.x, 0.0, waterRun.y, 0.0 ) ).xz;`;

const WATER_COLOR = /* glsl */ `vec2 p = vWaterAt.xy;
groundReach = fogFar;
GroundPoint at = GroundPoint( p * ${glslFloat(FINER)}, 0.5, 0.5, 1.0, vec2( 0.0 ) );
GroundSurface water = groundStill( at, vWaterAt.z, uWaterPalette[ 0 ], uWaterPalette[ 1 ], uWaterPalette[ 2 ], uWaterPalette[ 3 ] );
float running = length( vWaterRun );
if ( running > 0.02 ) {
	GroundSurface run = groundRunning( p, vWaterRun / running, vWaterAt.z, uWaterPalette[ 0 ], uWaterPalette[ 1 ], uWaterPalette[ 2 ], uWaterPalette[ 3 ] );
	float share = min( running, 1.0 );
	water = GroundSurface( mix( water.color, run.color, share ), mix( water.slope, run.slope, share ), mix( water.roughness, run.roughness, share ) );
}
water.slope *= 0.75;
float groundContact = 0.0;
vec4 diffuseColor = vec4( water.color, opacity );`;

const WATER_NORMAL = 'normal = normalize( normal - ( viewMatrix * vec4( water.slope.x, 0.0, water.slope.y, 0.0 ) ).xyz );';

/** What red and blue count at 1: seconds since the lip, and meters across (`LONGEST` and `WIDEST` in the assets repository's `scenery_water.py`). */
const POUR_SPANS = { seconds: 2, across: 8 };

/**
 * What pours is drawn by the time since it left its lip, less the clock. A pattern laid out so falls as
 * water does, faster and drawn out longer the farther down. Every layer runs a whole number of times
 * `POUR_CELLS`, so its scroll wraps unseen.
 */
const POURING: LiquidShader = {
  key: 'somnio-model-pouring',
  varyings: 'varying vec3 vPour;',
  vertex: /* glsl */ `#include <project_vertex>
vPour = color * vec3( ${glslFloat(POUR_SPANS.seconds * POUR_CELLS)}, 1.0, ${glslFloat(POUR_SPANS.across)} );`,
  functions: `struct GroundSurface { vec3 color; vec2 slope; float roughness; };\n${GROUND_NOISE_GLSL}`,
  color: /* glsl */ `float since = vPour.x - uGroundFlow[${waterFlow(0).length - 1}], broken = vPour.y, across = vPour.z;
// Lumps: thick water and thin by turns. Where it has broken up, the thin is gone and the rest is drops,
// cut back from the edge of the body as one sees it.
float lump = 0.5 * groundNoise( vec2( across * 5.0, 4.0 * since ) ) + 0.25 + 0.25 * sin( 6.2832 * ( 2.0 * since + 0.9 * groundNoise( vec2( across * 9.0 + 19.0, since ) ) ) );
float facing = abs( vNormal.z ) / max( length( vNormal.xz ), 0.001 );
float gone = mix( 0.1, 1.8, broken ) + ( 0.5 - lump ) * mix( 0.4, 1.5, broken );
float whole = clamp( ( facing - gone ) / max( fwidth( facing - gone ), 0.0001 ) + 0.5, 0.0, 1.0 );
if ( whole <= 0.0 ) discard;
float streak = groundNoise( vec2( across * 30.0 + 7.0, 2.0 * since ) );
float thin = groundNoise( vec2( across * 13.0 + 31.0, 2.0 * since ) );
vec3 poured = mix( uWaterPalette[ 0 ], uWaterPalette[ 2 ], 0.35 + 0.65 * smoothstep( 0.3, 0.6, lump ) );
poured = mix( poured, uWaterPalette[ 0 ], smoothstep( 0.5, 0.75, thin ) * 0.7 * ( 1.0 - broken ) );
float white = smoothstep( 0.52, 0.68, mix( streak, lump, min( 0.15 + 1.4 * broken, 1.0 ) ) );
poured = mix( poured, uWaterPalette[ 3 ], max( white, smoothstep( 0.2, 0.6, broken ) ) * 0.95 );
GroundSurface water = GroundSurface( poured, vec2( 0.0 ), 0.5 );
float groundContact = 0.0;
vec4 diffuseColor = vec4( water.color, whole );`,
  // Light goes through it, so its shaded side is hardly darker.
  normal: 'normal = normalize( 0.4 * normal + ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );',
};
