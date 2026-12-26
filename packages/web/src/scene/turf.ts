/**
 * The turf on a sector's ground: short tufts of blades, or clumps of wheat, that take the floor's own color
 * at the root and lighten toward the tip, drawn a tile a draw from what `scatterSector` placed. The shader
 * leaves out the tufts that something lies on by the sector's contact map, so turf reaches every prop's
 * real shape and grows under what stands clear of it.
 */
import * as THREE from 'three';
import { rectCenter, seededSequence } from '@somnio/core';
import type { Rect } from '@somnio/core';
import type { SectorContacts } from './contactMaps';
import { glslFloat } from './glsl';
import { FLAT_TILT } from './grassSpring';
import { GROUND_NOISE_GLSL, GROUND_RECIPES, TURF_FLOORS, TURF_GLSL_FUNCTIONS } from './groundMaterials';
import { noiseLattice } from './noiseLattice';
import { TURF_BLADES, WHEAT_STALKS } from './scatter';
import type { TurfTile } from './scatter';

type VertexShader = Pick<THREE.WebGLProgramParametersWithUniforms, 'uniforms' | 'vertexShader'>;

/**
 * Tilts a vertex about its instance's root by the instance's tilt and a light wind, rather than
 * shearing it, so a blade keeps its length. The ground is at height 0 wherever scatter grows.
 */
const BEND_VERTEX = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
mvPosition = instanceMatrix * mvPosition;
#endif
vec4 bendWorld = modelMatrix * mvPosition;
float bendHeight = max(bendWorld.y, 0.0);
vec2 wind = vec2(sin(uWindTime * 1.6 + bendWorld.x * 0.9 + bendWorld.z * 0.4), cos(uWindTime * 1.2 + bendWorld.z * 0.8)) * 0.06;
vec2 tilt = aTilt + wind;
float angle = min(length(tilt), ${glslFloat(FLAT_TILT)});
vec2 tiltDirection = angle > 0.0001 ? tilt / length(tilt) : vec2(0.0);
bendWorld.xz += tiltDirection * bendHeight * sin(angle);
bendWorld.y = bendHeight * cos(angle);
mvPosition = viewMatrix * bendWorld;
gl_Position = projectionMatrix * mvPosition;
`;

/** Has the vertex stage tilt each instance about its root by its `aTilt` and by the wind, which runs by the clock `wind` holds. */
export function bendInstances(shader: VertexShader, wind: THREE.IUniform<number>): void {
  shader.uniforms['uWindTime'] = wind;
  shader.vertexShader = `attribute vec2 aTilt;\nuniform float uWindTime;\n${shader.vertexShader.replace('#include <project_vertex>', BEND_VERTEX)}`;
}

/**
 * When the ground and its turf draw among what is solid. It is set because three sorts solid meshes by
 * material before depth. Turf comes after everything that stands on the ground, so its stencil holds the
 * pixels where a blade is what shows. The ground comes after all other solid things, so the depth test drops
 * it wherever one already stands, before its costly shader runs. The ground's depth goes back under the
 * blades once both are drawn.
 */
export const GROUND_DRAW_ORDER = { turf: 0.5, ground: 1, depth: 2 };
/** What the stencil holds where a blade shows. It holds one more where a placement stands before that blade in a see-through spot (see `fadeOccluders.ts`), and 0 where none shows. */
export const TURF_STENCIL = 1;

/** How light a blade is at its root, where it stands among others, and at its tip, of its floor's color. */
const BLADE_LIGHT = { root: 0.58, tip: 1.34 };
/** How much less of the ground's contact shade a blade's tip takes than its root. */
const TIP_CLEARS_SHADE = 0.45;

const TURF_VERTEX = /* glsl */ `
vec3 transformed = vec3( position );
vec2 turfRoot = instanceMatrix[ 3 ].xz;
vec2 turfAt = turfRoot + 0.6 * position.xz;
int turfFloor = int( aFloor + 0.5 ) * 3;
GroundPoint turfPoint = GroundPoint( turfAt, groundLo( turfAt ), groundMid( turfAt ), 1.0, vec2( 0.0 ) );
vTurf = groundTurf( turfPoint, uTurf[ turfFloor ], uTurf[ turfFloor + 1 ], uTurf[ turfFloor + 2 ] );
vTurf *= mix( ${glslFloat(BLADE_LIGHT.root)}, ${glslFloat(BLADE_LIGHT.tip)} * ( 0.9 + 0.2 * groundHash( floor( turfAt * 60.0 ) ) ), aAlong );
vec3 turfStanding = groundStanding( uTurfContacts, uTurfContactRect, turfRoot );
vTurfContact = groundContactShade( turfStanding.rg ) * ( 1.0 - ${glslFloat(TIP_CLEARS_SHADE)} * aAlong );
// Something lies here, so the tuft shrinks to its root and draws nothing.
if ( turfStanding.b > 0.4 ) transformed = vec3( 0.0 );
`;

/**
 * What a sector's turf draws with, for the sector alone, since it reads what stands on that one's ground.
 * Every one shares a program, and `LOOK_TURF` has the look take the blades' own contact shade and noise
 * (see `worldLook.ts`).
 */
export function turfMaterial(contacts: SectorContacts, wind: THREE.IUniform<number>): THREE.Material {
  const material = new THREE.MeshLambertMaterial({
    side: THREE.DoubleSide,
    stencilWrite: true,
    stencilRef: TURF_STENCIL,
    stencilZPass: THREE.ReplaceStencilOp,
  });
  material.defines = { ...material.defines, LOOK_TURF: '' };
  const palette = TURF_FLOORS.flatMap((id) => GROUND_RECIPES[id].palette.slice(0, 3)).map((hex) => new THREE.Color(hex));
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uTurf'] = { value: palette };
    shader.uniforms['uNoiseLattice'] = { value: noiseLattice() };
    shader.uniforms['uTurfContacts'] = contacts.map;
    shader.uniforms['uTurfContactRect'] = contacts.rect;
    bendInstances(shader, wind);
    shader.vertexShader = `attribute float aAlong;
attribute float aFloor;
uniform vec3 uTurf[${palette.length}];
uniform sampler2D uTurfContacts;
uniform vec4 uTurfContactRect;
varying vec3 vTurf;
varying float vTurfContact;
${TURF_GLSL_FUNCTIONS}
${shader.vertexShader.replace('#include <begin_vertex>', TURF_VERTEX)}`;
    // Both sides of a blade are lit as the ground under it is, whichever faces the camera.
    shader.fragmentShader = `varying vec3 vTurf;
varying float vTurfContact;
${GROUND_NOISE_GLSL}
${shader.fragmentShader
  .replace('#include <color_fragment>', 'diffuseColor.rgb = vTurf;')
  .replace('#include <normal_fragment_maps>', 'normal = normalize( vNormal );')}`;
  };
  material.customProgramCacheKey = () => 'somnio-turf';
  return material;
}

/**
 * A tile's tufts as one draw. The instances share the worker's arrays and the tile's box, since three
 * would measure every tuft the first time the tile is culled.
 */
export function turfMesh(tile: TurfTile, material: THREE.Material): THREE.InstancedMesh {
  const geometry = tile.kind === 'wheat' ? wheatGeometry() : tuftGeometry();
  geometry.setAttribute('aFloor', new THREE.InstancedBufferAttribute(tile.floors, 1));
  const mesh = new THREE.InstancedMesh(geometry, material, 0);
  mesh.instanceMatrix = new THREE.InstancedBufferAttribute(tile.matrices, 16);
  mesh.count = tile.floors.length;
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(...tile.min), new THREE.Vector3(...tile.max));
  mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new THREE.Sphere());
  mesh.renderOrder = GROUND_DRAW_ORDER.turf;
  return mesh;
}

/** Has a tile draw this share of its tufts, spread evenly over it, since the worker shuffled them. */
export function thinTurf(tile: THREE.InstancedMesh, share: number): void {
  tile.count = Math.ceil(tile.instanceMatrix.count * share);
}

/** Shared by every sector and never freed. */
const GROUND_DEPTH_MATERIAL = new THREE.MeshBasicMaterial({
  colorWrite: false,
  depthFunc: THREE.AlwaysDepth,
  stencilWrite: true,
  stencilRef: 0,
  stencilFunc: THREE.NotEqualStencilFunc,
});

/**
 * Gives every pixel that shows a blade over `rect` the depth of the ground under it, once all that is solid
 * is drawn. What is drawn after, a ring, a telegraph's area, a body's shade, or a plaque at a body's feet,
 * then lies over the turf rather than being cut up by it, while a body or a prop hides it as ever.
 */
export function groundDepthMesh({ x, z, width, depth }: Rect): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
  const center = rectCenter({ x, z, width, depth });
  geometry.translate(center.x, 0, center.z);
  const mesh = new THREE.Mesh(geometry, GROUND_DEPTH_MATERIAL);
  mesh.renderOrder = GROUND_DRAW_ORDER.depth;
  return mesh;
}

/** Which tuft the seeded blades make, chosen by eye. */
const TUFT_SEED = 1;

/** One tuft, whose blades each narrow to a tip. `aAlong` runs from 0 at the root to 1 at the tip. */
function tuftGeometry(): THREE.BufferGeometry {
  const { count, height, out, lean, width } = TURF_BLADES;
  const next = seededSequence(TUFT_SEED);
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * next();
  const positions: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  for (let blade = 0; blade < count; blade += 1) {
    const angle = ((blade + next() * 0.8) / count) * Math.PI * 2;
    const [outX, outZ] = [Math.cos(angle), Math.sin(angle)];
    const root = between(out);
    const tall = between(height);
    const leaning = between(lean);
    const face = angle + Math.PI / 2 + next() - 0.5;
    const [halfX, halfZ] = [(Math.cos(face) * width) / 2, (Math.sin(face) * width) / 2];
    const first = positions.length / 3;
    const pair = (share: number, up: number, wide: number): void => {
      const [x, z] = [outX * (root + leaning * share), outZ * (root + leaning * share)];
      positions.push(x - halfX * wide, tall * up, z - halfZ * wide, x + halfX * wide, tall * up, z + halfZ * wide);
      along.push(up, up);
    };
    pair(0, 0, 1);
    pair(0.35, 0.55, 0.85);
    positions.push(outX * (root + leaning), tall, outZ * (root + leaning));
    along.push(1);
    index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2, first + 2, first + 3, first + 4);
  }
  return clumpGeometry(positions, along, index);
}

/**
 * How light a stalk of wheat is, from 0 as a blade's root to 1 as its tip: where its ear begins, then the
 * ear at its foot, its widest, and its tip. The ears stand out pale over the stalks.
 */
const WHEAT_LIGHT = { stalk: 0.42, ear: [0.62, 0.96, 1] } as const;

/** One clump of wheat: stalks that lean out a little, each with an ear as wide in every direction. */
function wheatGeometry(): THREE.BufferGeometry {
  const { count, height, out, lean, width, ear } = WHEAT_STALKS;
  const next = seededSequence(TUFT_SEED);
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * next();
  const positions: number[] = [];
  const along: number[] = [];
  const index: number[] = [];
  for (let stalk = 0; stalk < count; stalk += 1) {
    const angle = ((stalk + next() * 0.8) / count) * Math.PI * 2;
    const root = between(out);
    const tall = between(height);
    const leaning = between(lean);
    const at = (up: number): [number, number] => {
      const from = root + leaning * (up / tall) ** 2;
      return [Math.cos(angle) * from, Math.sin(angle) * from];
    };
    const face = next() * Math.PI;
    const foot = tall - ear.length;
    const half = (turned: number, wide: number): [number, number] => [(Math.cos(turned) * wide) / 2, (Math.sin(turned) * wide) / 2];
    // The stalk, up into the ear.
    const first = positions.length / 3;
    const [halfX, halfZ] = half(face, width);
    for (const [up, light] of [
      [0, 0],
      [foot + 0.02, WHEAT_LIGHT.stalk],
    ] as const) {
      const [x, z] = at(up);
      positions.push(x - halfX, up, z - halfZ, x + halfX, up, z + halfZ);
      along.push(light, light);
    }
    index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
    // The ear, a long leaf widest a third of the way up, twice across itself so it never turns its edge to the camera.
    const widest = foot + ear.length * 0.35;
    const [low, middle, tip] = [at(foot), at(widest), at(tall)];
    for (const turned of [face, face + Math.PI / 2]) {
      const [wideX, wideZ] = half(turned, ear.width);
      const base = positions.length / 3;
      positions.push(low[0], foot, low[1], middle[0] - wideX, widest, middle[1] - wideZ, middle[0] + wideX, widest, middle[1] + wideZ, tip[0], tall, tip[1]);
      along.push(WHEAT_LIGHT.ear[0], WHEAT_LIGHT.ear[1], WHEAT_LIGHT.ear[1], WHEAT_LIGHT.ear[2]);
      index.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  return clumpGeometry(positions, along, index);
}

function clumpGeometry(positions: number[], along: number[], index: number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  // Straight up, so the blades are lit as the ground they grow from.
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      along.flatMap(() => [0, 1, 0]),
      3,
    ),
  );
  geometry.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
  geometry.setIndex(index);
  return geometry;
}
