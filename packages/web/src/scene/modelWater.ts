/**
 * The water that is part of a model: a spring's basin, a trough, a sluice and its ditch. The pack names
 * the material of such faces `Water`, and whatever model carries them draws them with one material of the
 * floors' own water (`groundStill`), so a channel and the pool it leaves are one, in one program for all.
 * Their vertex color says what the shader cannot see: how far the point lies from the water's edge in
 * red, and in green and blue which way of the model's and how much it runs.
 */
import * as THREE from 'three';
import { glslFloat } from './glsl';
import { GROUND_GLSL_FUNCTIONS, GROUND_RECIPES, WATER_SHORE_METERS, waterFlow } from './groundMaterials';
import { noiseLattice } from './noiseLattice';

/** The material's name in the pack. */
const WATER_NAME = 'Water';

/** How far the water has moved (`waterFlow`), which the scene brings on with its floors'. */
export const MODEL_WATER_FLOW: THREE.IUniform<number[]> = { value: waterFlow(0) };

let material: THREE.MeshStandardMaterial | undefined;

/** Has the model's faces of water drawn as water. */
export function drawWater(model: THREE.Object3D): void {
  model.traverse((object) => {
    const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (mesh.isMesh && mesh.material.name === WATER_NAME) mesh.material = waterMaterial();
  });
}

/** Shared by every model and never freed, as the noise's lattice is. */
function waterMaterial(): THREE.Material {
  if (material !== undefined) return material;
  material = new THREE.MeshStandardMaterial({ name: WATER_NAME, vertexColors: true, metalness: 0 });
  // The look takes the ground's own contact shade and noise (see `worldLook.ts`).
  material.defines = { ...material.defines, LOOK_GROUND: '' };
  const palette = GROUND_RECIPES['still-water'].palette.map((hex) => new THREE.Color(hex));
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uGroundFlow'] = MODEL_WATER_FLOW;
    shader.uniforms['uNoiseLattice'] = { value: noiseLattice() };
    shader.uniforms['uWaterPalette'] = { value: palette };
    shader.vertexShader = `varying vec3 vWaterAt;\nvarying vec2 vWaterRun;\n${shader.vertexShader.replace('#include <project_vertex>', WATER_VERTEX)}`;
    shader.fragmentShader = `varying vec3 vWaterAt;
varying vec2 vWaterRun;
uniform vec3 uWaterPalette[4];
uniform float uGroundFlow[${waterFlow(0).length}];
${GROUND_GLSL_FUNCTIONS}
${shader.fragmentShader
  .replace('vec4 diffuseColor = vec4( diffuse, opacity );', WATER_COLOR)
  .replace('#include <color_fragment>', '')
  .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = water.roughness;')
  .replace('#include <normal_fragment_maps>', 'normal = normalize( normal - ( viewMatrix * vec4( water.slope.x, 0.0, water.slope.y, 0.0 ) ).xyz );')}`;
  };
  material.customProgramCacheKey = () => 'somnio-model-water';
  return material;
}

/** How much finer than a pool's the water of a basin or a trough stirs, which holds a few hands of it. */
const FINER = 1.8;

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
