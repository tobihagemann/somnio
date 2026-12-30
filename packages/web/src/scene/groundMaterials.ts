/**
 * The floor materials: one painterly recipe per id, which gives a color, a slope to light it by, and a
 * roughness, drawn by the ground's shader from the world position, so no floor is ever a texture
 * fetched from the pack. This is the one list of floor-material ids, which every picker reads.
 */
import type { GroundSurface } from '@somnio/core';
import { glslFloat } from './glsl';

type GroundPattern =
  | 'meadow'
  | 'petals'
  | 'petalDrift'
  | 'thaw'
  | 'stubble'
  | 'wheat'
  | 'forest'
  | 'jungle'
  | 'litter'
  | 'dirt'
  | 'sand'
  | 'salt'
  | 'bank'
  | 'wetSand'
  | 'water'
  | 'still'
  | 'mirage'
  | 'cobble'
  | 'flagstone'
  | 'overgrown'
  | 'planks'
  | 'comb';

/**
 * The floor-material ids. A ground's channels carry at most eight of them, each field its own (see
 * `groundField.ts`). The sea takes no channel: it lies over whatever is painted under it.
 */
export const GROUND_MATERIAL_IDS = [
  'grass-meadow',
  'forest-floor',
  'dirt-path',
  'cobble-town',
  'stone-arena',
  'wood-warm',
  'leaf-litter',
  'petal-meadow',
  'fallen-petals',
  'clover-meadow',
  'honey-grass',
  'blossom-moss',
  'orchard-grass',
  'thaw-meadow',
  'troll-moss',
  'ruin-moss',
  'heart-moss',
  'meltwater',
  'jungle-floor',
  'honeycomb-wax',
  'wet-bank',
  'poppy-meadow',
  'dry-grass',
  'tawny-grass',
  'stubble',
  'wheat',
  'red-earth',
  'den-dust',
  'trodden-clay',
  'desert-sand',
  'pale-sand',
  'white-sand',
  'wet-sand',
  'cracked-salt',
  'sun-paving',
  'clay-paving',
  'nave-paving',
  'ship-planks',
  'still-water',
  'drowned-water',
  'false-lake',
  'sea',
] as const;
export type GroundMaterialId = (typeof GROUND_MATERIAL_IDS)[number];
/** The materials a ground's channels carry: every one but the sea. */
export type FloorMaterialId = Exclude<GroundMaterialId, 'sea'>;
export const FLOOR_MATERIAL_IDS: readonly FloorMaterialId[] = GROUND_MATERIAL_IDS.filter((id) => id !== 'sea');

/** The most floor materials one ground carries: its weights ride two RGBA textures. */
export const MAX_GROUND_MATERIALS = 8;

interface GroundRecipe {
  pattern: GroundPattern;
  /**
   * Base, dark, light, and accent, as sRGB hex. A pattern may read the last three for a part of its own.
   * The dark is the joints of paving, the deep of water, and the cracks in salt. The light is the pale
   * shallows of water, the seam between planks, the rim of comb, and the straw on a bank.
   *
   * The accent is the moss between paving, a path's pebbles, a wood's fallen leaves, a petal's pink, rust
   * among litter, and a jungle leaf's ochre. On what is wet it is foam on water, the line round standing
   * water, a bank's puddle, and the film on wet sand. Elsewhere it is the honey pooling in comb, the worn
   * tread of planks, and the silt on salt. The meadow, the dry turfs, and sand leave it unused.
   */
  palette: readonly [number, number, number, number];
}

export const GROUND_RECIPES: Readonly<Record<FloorMaterialId, GroundRecipe>> = {
  'grass-meadow': { pattern: 'meadow', palette: [0x7fae4c, 0x5f9140, 0xa3c764, 0xa3c764] },
  'forest-floor': { pattern: 'forest', palette: [0x66793c, 0x4a5c30, 0x8c8a4c, 0x8c6a3c] },
  'dirt-path': { pattern: 'dirt', palette: [0xbf9a66, 0x967449, 0xd9be8e, 0xa9a094] },
  'cobble-town': { pattern: 'cobble', palette: [0xa9a196, 0x5c5850, 0xc9c2b5, 0x7f9a58] },
  'stone-arena': { pattern: 'flagstone', palette: [0x9c958a, 0x55524c, 0xbab3a6, 0x7f9a58] },
  'wood-warm': { pattern: 'planks', palette: [0xb07d4c, 0x8c5d37, 0x4a3020, 0xc4935c] },
  'leaf-litter': { pattern: 'litter', palette: [0x8f5c31, 0x553b25, 0xc4863c, 0x9c512b] },
  'petal-meadow': { pattern: 'petals', palette: [0x82b24f, 0x629442, 0xa8cb68, 0xfc9cb6] },
  'fallen-petals': { pattern: 'petalDrift', palette: [0x82b24f, 0x629442, 0xa8cb68, 0xfdc9d3] },
  'clover-meadow': { pattern: 'petals', palette: [0xa3bb4a, 0x86a23c, 0xcdd672, 0xfff4e6] },
  'honey-grass': { pattern: 'stubble', palette: [0xc3bb5e, 0xa3a04a, 0xdfd78c, 0xdfd78c] },
  'blossom-moss': { pattern: 'forest', palette: [0x76a46a, 0x598a62, 0x9dc27b, 0xf0aebb] },
  'orchard-grass': { pattern: 'stubble', palette: [0x9cc56a, 0x84b35b, 0xc0db8c, 0xc0db8c] },
  'thaw-meadow': { pattern: 'thaw', palette: [0xc3c38e, 0xa0ad78, 0xddd8ab, 0xeaf4f7] },
  'troll-moss': { pattern: 'forest', palette: [0x819544, 0x627736, 0xa2ad5b, 0x8a6643] },
  'ruin-moss': { pattern: 'overgrown', palette: [0x8ea384, 0x708970, 0xb0bf9c, 0xb4b0a2] },
  'heart-moss': { pattern: 'petals', palette: [0x5d9c78, 0x437f69, 0x8fc096, 0xffa3ba] },
  meltwater: { pattern: 'water', palette: [0x4fb2c6, 0x1f6d90, 0x8fdce0, 0xf2fffd] },
  'jungle-floor': { pattern: 'jungle', palette: [0x5a7743, 0x2c4c32, 0x768959, 0x9d7a48] },
  'honeycomb-wax': { pattern: 'comb', palette: [0xe1aa5e, 0xa9773d, 0xf4cd92, 0xc4904c] },
  'wet-bank': { pattern: 'bank', palette: [0x876e5a, 0x6e5c49, 0xc2a464, 0x67727c] },
  'poppy-meadow': { pattern: 'petals', palette: [0x76a04a, 0x5b8840, 0x95b85e, 0xa5242f] },
  'dry-grass': { pattern: 'stubble', palette: [0xd0be9b, 0xbca883, 0xddcfb3, 0xddcfb3] },
  'tawny-grass': { pattern: 'meadow', palette: [0xc2a562, 0xa58849, 0xd6be7f, 0xd6be7f] },
  stubble: { pattern: 'stubble', palette: [0xdfb75c, 0xc89f48, 0xeccf82, 0xeccf82] },
  wheat: { pattern: 'wheat', palette: [0xcaa454, 0xab863f, 0xe2c579, 0xe2c579] },
  'red-earth': { pattern: 'dirt', palette: [0xaa7150, 0x925c44, 0xba8460, 0x99694f] },
  'den-dust': { pattern: 'dirt', palette: [0xc49c8e, 0xab8275, 0xd3b1a3, 0x865f59] },
  'trodden-clay': { pattern: 'dirt', palette: [0xcda878, 0xb28b5f, 0xdfc096, 0xa98660] },
  'desert-sand': { pattern: 'sand', palette: [0xdcae68, 0xc89550, 0xf0cf95, 0xb99b74] },
  'pale-sand': { pattern: 'sand', palette: [0xddc08c, 0xc7a575, 0xefddb3, 0xbba681] },
  'white-sand': { pattern: 'sand', palette: [0xead6a8, 0xd6bd8a, 0xf8ebc9, 0xcdbb98] },
  'wet-sand': { pattern: 'wetSand', palette: [0xb39b72, 0x9b8260, 0xd0ba92, 0x9bb5ac] },
  'cracked-salt': { pattern: 'salt', palette: [0xe6e1da, 0xc6c1c4, 0xf0ebe2, 0xdad5d2] },
  'sun-paving': { pattern: 'flagstone', palette: [0xd2c8b2, 0x8f8878, 0xe0d8c4, 0xc2ac80] },
  'clay-paving': { pattern: 'flagstone', palette: [0xddcba6, 0xefdfbd, 0xe2d1ae, 0xe6d5b2] },
  'nave-paving': { pattern: 'flagstone', palette: [0xdddccb, 0xa9b4a6, 0xe9e7d7, 0xb3c2ad] },
  'ship-planks': { pattern: 'planks', palette: [0xa9a093, 0x877f75, 0x3d3835, 0xc0b7a9] },
  'still-water': { pattern: 'still', palette: [0x52b1ad, 0x257d83, 0x99dacc, 0xf0fdf8] },
  'drowned-water': { pattern: 'still', palette: [0x4f908b, 0x2d6266, 0x86bdb2, 0xc6e2d7] },
  'false-lake': { pattern: 'mirage', palette: [0xb9d3dc, 0x8fb6c8, 0xdce9ea, 0xf8fbf8] },
};

/** The sea's base, deep, pale, and foam, and the sand it wets, as sRGB hex: one sea on every coast, so two lands' meet unseen. */
export const SEA_PALETTE = [0x4fb3a8, 0x237b86, 0xa3ddcb, 0xfafffb, 0x86693f] as const;

/**
 * Whether a floor is water a body stands in, rather than on, drawn by how far a point of it lies from its shore, so its
 * ground binds that (`GroundField.shore`). The false lake is only the look of it, and the sea is no floor.
 */
export function isWater(id: string): boolean {
  return isFloorMaterialId(id) && (GROUND_RECIPES[id].pattern === 'water' || GROUND_RECIPES[id].pattern === 'still');
}

/**
 * What scatter grows on a floor (`scatterSector`): turf with flowers, the forest's sparser turf with
 * pebbles, stubble half as high as turf and thinner, standing wheat, leaf litter's pebbles alone, a path's
 * pebbles along its edge, and nothing on a bare floor (paving, boards, earth, sand, salt), a sodden one, or
 * a bank. Turf runs on over a floor's blend into those, thinning raggedly into a bank, and flowers and
 * pebbles stop short of the fringe of a sodden floor or a bank.
 */
export type GroundGrowth = 'grass' | 'forest' | 'stubble' | 'wheat' | 'litter' | 'path' | 'bare' | 'sodden' | 'bank';
export const TURF_GROWTHS = ['grass', 'forest', 'stubble', 'wheat'] as const satisfies readonly GroundGrowth[];

/** How each floor is met beyond its look: what grows on it, and what a foot coming down on it sounds as. A floor added says both. */
export const GROUND_USES: Readonly<Record<GroundMaterialId, { growth: GroundGrowth; footstep: GroundSurface }>> = {
  'grass-meadow': { growth: 'grass', footstep: 'grass' },
  'forest-floor': { growth: 'forest', footstep: 'grass' },
  'dirt-path': { growth: 'path', footstep: 'grass' },
  'cobble-town': { growth: 'bare', footstep: 'stone' },
  'stone-arena': { growth: 'bare', footstep: 'stone' },
  'wood-warm': { growth: 'bare', footstep: 'wood' },
  'leaf-litter': { growth: 'litter', footstep: 'grass' },
  'petal-meadow': { growth: 'grass', footstep: 'grass' },
  'fallen-petals': { growth: 'bare', footstep: 'grass' },
  'clover-meadow': { growth: 'grass', footstep: 'grass' },
  'honey-grass': { growth: 'stubble', footstep: 'grass' },
  'blossom-moss': { growth: 'forest', footstep: 'grass' },
  'orchard-grass': { growth: 'stubble', footstep: 'grass' },
  'thaw-meadow': { growth: 'stubble', footstep: 'grass' },
  'troll-moss': { growth: 'forest', footstep: 'grass' },
  'ruin-moss': { growth: 'stubble', footstep: 'grass' },
  'heart-moss': { growth: 'stubble', footstep: 'grass' },
  meltwater: { growth: 'sodden', footstep: 'water' },
  'jungle-floor': { growth: 'forest', footstep: 'grass' },
  'honeycomb-wax': { growth: 'sodden', footstep: 'wood' },
  'wet-bank': { growth: 'bank', footstep: 'grass' },
  'poppy-meadow': { growth: 'grass', footstep: 'grass' },
  'dry-grass': { growth: 'stubble', footstep: 'grass' },
  'tawny-grass': { growth: 'grass', footstep: 'grass' },
  stubble: { growth: 'stubble', footstep: 'grass' },
  wheat: { growth: 'wheat', footstep: 'grass' },
  'red-earth': { growth: 'bare', footstep: 'grass' },
  'den-dust': { growth: 'bare', footstep: 'sand' },
  'trodden-clay': { growth: 'bare', footstep: 'sand' },
  'desert-sand': { growth: 'bare', footstep: 'sand' },
  'pale-sand': { growth: 'bare', footstep: 'sand' },
  'white-sand': { growth: 'bare', footstep: 'sand' },
  'wet-sand': { growth: 'bank', footstep: 'sand' },
  'cracked-salt': { growth: 'bare', footstep: 'sand' },
  'sun-paving': { growth: 'bare', footstep: 'stone' },
  'clay-paving': { growth: 'bare', footstep: 'stone' },
  'nave-paving': { growth: 'bare', footstep: 'stone' },
  'ship-planks': { growth: 'bare', footstep: 'wood' },
  'still-water': { growth: 'sodden', footstep: 'water' },
  'drowned-water': { growth: 'sodden', footstep: 'water' },
  'false-lake': { growth: 'sodden', footstep: 'sand' },
  sea: { growth: 'sodden', footstep: 'water' },
};

/** The floors that grow turf, by whose index a tuft says which it stands on. */
export const TURF_FLOORS = FLOOR_MATERIAL_IDS.filter((id) => (TURF_GROWTHS as readonly GroundGrowth[]).includes(GROUND_USES[id].growth));

/** Whether the client draws a floor of this id by a recipe of its own, as it does any but the sea and an id it does not know. */
export function isFloorMaterialId(id: string): id is FloorMaterialId {
  return (FLOOR_MATERIAL_IDS as readonly string[]).includes(id);
}

const glslVec2 = ([x, y]: readonly [number, number]): string => `vec2(${glslFloat(x)}, ${glslFloat(y)})`;

/**
 * How many cells the noise's lattice spans before it repeats. The water scrolls over it for as long as
 * the page is open, and the hash of a far cell falls apart in the shader's 32-bit floats, so each layer
 * scrolls by cells taken modulo this and reads the same noise across the wrap.
 */
export const GROUND_LATTICE_CELLS = 256;

/** How fast the water runs, in meters a second along the world's x. */
const WATER_SPEED = 0.55;
/** What the water is drawn from: noise of so many cells a meter along x and z, each layer scrolled along x at its own multiple of the water's speed. */
const WATER_LAYERS = {
  swell: { cells: [1.3, 2.9], pace: 1 },
  chop: { cells: [2.9, 5.6], pace: 1.7 },
  net: { cells: [1.9, 1.9], pace: 0.5 },
  glint: { cells: [1.5, 11], pace: 1.5 },
} as const;
/** The slow noise that bends the layers: its cells a meter, and how many cells a second its two parts drift, each along both axes. */
const WATER_BEND = { cells: 0.7, drifts: [-0.05, 0.04] } as const;
/** How many cells of the noise what pours runs down in a second (`modelWater.ts`). */
export const POUR_CELLS = 3;
/** How fast the foam breathes, in radians a second. */
const WATER_BREATH = 1.1;
/** The two speeds the light on standing water drifts at, one along each axis, in cells of the noise's lattice a second. */
const STILL_DRIFTS = [0.13, 0.1] as const;
/**
 * The rings that open on standing water, one to a cell `apart` meters wide. A turn lasts `seconds`, `rests`
 * times as long as the ring it begins with, and after `turns` turns the rings' places repeat.
 */
const STILL_RINGS = { apart: 2.4, seconds: 11, rests: 4, turns: 64 };
/** How far from its shore water is as deep as it gets, in meters. */
export const WATER_SHORE_METERS = 2;
/** How many meters apart the sea's rollers come in, how many a second they run toward the shore, and after how many their pattern repeats. */
const ROLLERS = { apart: 3.1, speed: 0.55, repeat: 64 };

/**
 * How far each part of the water has moved after `seconds`, for `uGroundFlow`: its layers' scroll, then
 * its bend's, in lattice cells, the foam's breath in radians, how many of the sea's rollers have run in,
 * the drifts of the light on standing water, in cells, how many turns its rings have had, and how far
 * what pours has fallen, in cells.
 */
export function waterFlow(seconds: number): number[] {
  const { swell, chop, net, glint } = WATER_LAYERS;
  const cells = [swell, chop, net, glint].map((layer) => WATER_SPEED * layer.pace * layer.cells[0]);
  return [
    ...[...cells, ...WATER_BEND.drifts].map((speed) => wrap(seconds * speed, GROUND_LATTICE_CELLS)),
    wrap(seconds * WATER_BREATH, 2 * Math.PI),
    wrap((seconds * ROLLERS.speed) / ROLLERS.apart, ROLLERS.repeat),
    ...STILL_DRIFTS.map((speed) => wrap(seconds * speed, GROUND_LATTICE_CELLS)),
    wrap(seconds / STILL_RINGS.seconds, STILL_RINGS.turns),
    wrap(seconds * POUR_CELLS, GROUND_LATTICE_CELLS),
  ];
}

/** `value` brought into 0 to `span`, `span` itself left out. */
function wrap(value: number, span: number): number {
  return ((value % span) + span) % span;
}

/** How dark the ground is where things stand on it, close against them and wide round them. */
const GROUND_CONTACT = { tight: 0.5, wide: 0.42 };

/** The hash of a cell of the noise's lattice, as a GLSL function of this name. */
export const noiseHashGLSL = (name: string): string => `
float ${name}(vec2 p) {
  p = fract(mod(p, ${glslFloat(GROUND_LATTICE_CELLS)}) * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}`;

/**
 * The hash of a cell, and the noise over the cells, as GLSL. The noise is read from the lattice's texture
 * (`noiseLattice.ts`), which holds the same hash, so its material binds `uNoiseLattice`.
 */
export const GROUND_NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoiseLattice;${noiseHashGLSL('groundHash')}
// The hashes of a cell, the next along x, the next along y, and the one past both.
vec4 groundCorners(vec2 cell) { return texture2D(uNoiseLattice, (cell + 0.5) / ${glslFloat(GROUND_LATTICE_CELLS)}); }
float groundNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec4 corners = groundCorners(i);
  return mix(mix(corners.x, corners.y, u.x), mix(corners.z, corners.w, u.x), u.y);
}
`;

/**
 * What the ground and the turf on it both draw by, as GLSL: the noise, the color of what grows on a floor,
 * and the shade of what stands there. Hashes are of world position, so two sectors' grounds meet without a
 * seam and a blade finds its floor's color.
 */
export const TURF_GLSL_FUNCTIONS = /* glsl */ `
${GROUND_NOISE_GLSL}
// Where a floor is drawn: the point, broad and middling noise there, how much of the floor is painted
// there, and how close things stand, tight in x and wide in y.
struct GroundPoint { vec2 at; float lo; float mid; float painted; vec2 contact; };

float groundFbm(vec2 p) { return 0.5 * groundNoise(p) + 0.3 * groundNoise(p * 2.03 + 17.0) + 0.2 * groundNoise(p * 4.1 + 3.0); }
float groundLo(vec2 p) { return groundFbm(p * 0.22); }
float groundMid(vec2 p) { return groundFbm(p * 0.9 + 3.0); }
// The color of what grows on a floor, before anything lies on it.
vec3 groundTurf(GroundPoint g, vec3 base, vec3 dark, vec3 light) {
  vec3 c = mix(base, dark, smoothstep(0.34, 0.68, g.lo) * 0.85);
  return mix(c, light, smoothstep(0.52, 0.8, g.mid) * 0.5);
}
// What a contact map holds at a point: tight in red, wide in green, and what lies on the ground in blue.
// The rect it covers is its corner, then its size. It is drawn from above with north up, and a texture's
// rows run up from its south edge.
vec3 groundStanding(sampler2D map, vec4 rect, vec2 p) { return texture2D(map, vec2(0.0, 1.0) + vec2(1.0, -1.0) * (p - rect.xy) / rect.zw).rgb; }
float groundContactShade(vec2 contact) {
  return clamp(${glslFloat(GROUND_CONTACT.tight)} * smoothstep(0.0, 0.62, contact.x) + ${glslFloat(GROUND_CONTACT.wide)} * smoothstep(0.02, 0.6, contact.y), 0.0, 0.8);
}
`;

/**
 * Cell helpers, and one function per ground pattern, as GLSL. Each gives the floor's color, the slope its
 * light falls on, and its roughness at a point.
 */
export const GROUND_GLSL_FUNCTIONS = /* glsl */ `
${TURF_GLSL_FUNCTIONS}
// The camera never turns, so for hours each afternoon a level floor mirrors the sun into it, white where its
// roughness is under 0.5.
struct GroundSurface { vec3 color; vec2 slope; float roughness; };
// Where the light is, as the look says it ('LOOK_REACH'): 1 by day, less by night, 0 in a room.
float groundReach = 0.0;
// How far a pixel reaches along x and along z, in meters.
vec2 groundPixel = vec2(0.0);
// Takes a lattice cell, brought within the lattice before anything is added to it.
vec2 groundHash2(vec2 cell) {
  cell = mod(cell, ${glslFloat(GROUND_LATTICE_CELLS)});
  return vec2(groundHash(cell), groundHash(cell + 19.19));
}
// The noise as groundNoise gives it in x, and its slope in yz.
vec3 groundBump(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  vec4 corners = groundCorners(i);
  float across = corners.y - corners.x, down = corners.z - corners.x, both = corners.x - corners.y - corners.z + corners.w;
  return vec3(corners.x + across * u.x + down * u.y + both * u.x * u.y, du * (vec2(across, down) + both * u.yx));
}
// How far out in a leaf's outline a point lies, 1 on its edge: an oval, or as pointed goes to 1, one drawn out to a tip at either end.
float groundOutline(vec2 along, float pointed) { return mix(length(along), along.x * along.x + abs(along.y), pointed); }
// A leaf in some cells of a jittered grid, its half-length and half-width given as shares of a cell and
// its shadow offset meters off: how much it and its shadow cover, the way out from its midrib, and a hash to pick its hue by.
struct GroundLeaf { float cover; float shadow; vec2 side; float hash; };
GroundLeaf groundLeaf(vec2 p, float cells, float chance, float seed, vec2 radii, float pointed, vec2 offset) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 d = f - (0.3 + 0.4 * groundHash2(c + seed));
  float a = groundHash(c + seed + 2.0) * 6.2832;
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 along = turn * d, under = turn * (d - offset * cells);
  float on = step(1.0 - chance, groundHash(c + seed + 9.0));
  return GroundLeaf(
    on * (1.0 - smoothstep(0.7, 1.0, groundOutline(along / radii, pointed))),
    on * (1.0 - smoothstep(0.7, 1.0, groundOutline(under / radii, pointed))),
    vec2(0.0, clamp(along.y / (0.3 * radii.y), -1.0, 1.0)) * turn,
    groundHash(c + seed + 5.0)
  );
}
// A stalk lying near the heading of the raft its cell is in, which turns slowly over the ground, so
// the stalks of one raft lie roughly one way. It is given as a leaf is.
GroundLeaf groundStalk(vec2 p, float cells, float chance, float seed, vec2 offset) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 d = f - (0.45 + 0.1 * groundHash2(c + seed));
  float a = groundNoise((c + 0.5) / cells * 0.9 + seed) * 12.566 + (groundHash(c + seed + 2.0) - 0.5) * 0.64;
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 along = turn * d, under = turn * (d - offset * cells);
  vec2 radii = vec2(0.28 + 0.16 * groundHash(c + seed + 3.0), 0.07);
  float on = step(1.0 - chance, groundHash(c + seed + 9.0));
  return GroundLeaf(
    on * (1.0 - smoothstep(0.65, 1.0, length(along / radii))),
    on * (1.0 - smoothstep(0.65, 1.0, length(under / radii))),
    vec2(0.0, clamp(along.y / radii.y, -1.0, 1.0)) * turn,
    groundHash(c + seed + 5.0)
  );
}
// The nearest stones of a jittered grid: x how far the point lies from the line halfway between the nearest two, where their joint
// runs, yz the way from the nearest to the second, w the nearest's hash.
vec4 groundStones(vec2 p, float jitter) {
  vec2 ci = floor(p), cf = fract(p);
  float d1 = 8.0, d2 = 8.0;
  vec2 cell = ci, first = vec2(0.0), second = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 n = vec2(float(x), float(y));
    vec2 center = n + 0.5 + jitter * (groundHash2(ci + n) - 0.5) - cf;
    float d = dot(center, center);
    if (d < d1) { d2 = d1; second = first; d1 = d; first = center; cell = ci + n; } else if (d < d2) { d2 = d; second = center; }
  }
  vec2 way = normalize(second - first);
  return vec4(dot(0.5 * (first + second), way), way, groundHash(mod(cell, ${glslFloat(GROUND_LATTICE_CELLS)}) + 3.7));
}
// A round pebble in some cells of a jittered grid: x how much it covers, yz its slope, w its hash.
vec4 groundPebble(vec2 p, float cells, float chance, float seed) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  float a = groundHash(c + seed + 2.0) * 6.2832;
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  float size = 0.15 + 0.17 * groundHash(c + seed + 8.0);
  vec2 e = turn * (f - (0.36 + 0.28 * groundHash2(c + seed))) / (size * vec2(1.0, 0.74));
  float r = length(e);
  vec2 outward = r > 0.001 ? (e / r) * turn : vec2(0.0);
  float on = step(1.0 - chance, groundHash(c + seed + 9.0));
  return vec4(on * (1.0 - smoothstep(0.82, 1.0, r)), outward * smoothstep(0.35, 1.0, r), groundHash(c + seed + 5.0));
}
GroundSurface groundMeadow(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 accent) {
  vec3 bump = groundBump(g.at * 5.0);
  return GroundSurface(groundTurf(g, base, dark, light) * (0.62 + 0.2 * bump.x), bump.yz * 0.1, 1.0);
}
// A petal's color, pink or ivory. Ivory, which has no palette color of its own, is the pink lifted toward cream.
vec3 groundPetalColor(vec3 pink, float hash) {
  vec3 ivory = vec3(pink.r, mix(pink.g, pink.r, 0.74), mix(pink.b, pink.r, 0.4));
  return mix(pink, ivory, step(0.54, hash));
}
// The meadow strewn with fallen blossom: small clusters of petals.
GroundSurface groundPetals(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 pink) {
  GroundSurface s = groundMeadow(g, base, dark, light, pink);
  // The meadow's own noise bends the drifts.
  float drift = smoothstep(0.62, 0.78, groundNoise(g.at * vec2(1.6, 2.9) + g.mid * 3.0));
  // Most of the meadow lies outside every drift, so the petals are looked for only inside one.
  if (drift <= 0.0) return s;
  GroundLeaf petal = groundLeaf(g.at, 4.5, 0.85 * drift, 21.0, vec2(0.3, 0.19), 0.0, vec2(0.0));
  s.color = mix(s.color, groundPetalColor(pink, petal.hash), petal.cover * 0.9);
  return s;
}
// Petals blown together until only a little of the meadow shows between them, each on the shade of those it lies on.
GroundSurface groundPetalDrift(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 pink) {
  GroundSurface s = groundMeadow(g, base, dark, light, pink);
  GroundLeaf under = groundLeaf(g.at + 0.37, 6.4, 0.95, 43.0, vec2(0.46, 0.3), 0.0, vec2(0.0));
  GroundLeaf over = groundLeaf(g.at, 7.2, 0.9, 21.0, vec2(0.42, 0.27), 0.0, vec2(0.02));
  s.color = mix(s.color, groundPetalColor(pink, under.hash) * 0.84, under.cover);
  s.color = mix(s.color * (1.0 - 0.25 * over.shadow), groundPetalColor(pink, over.hash), over.cover);
  return s;
}
// Dry turf cut or grazed short, the ground between its blades nearly as light as they are.
GroundSurface groundStubble(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 accent) {
  vec3 bump = groundBump(g.at * 5.0);
  return GroundSurface(groundTurf(g, base, dark, light) * (0.8 + 0.12 * bump.x), bump.yz * 0.1, 1.0);
}
// Last year's grass as winter left it, pressed flat in rafts, with old snow lying thin where it has not gone yet.
GroundSurface groundThaw(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 snow) {
  GroundSurface s = groundStubble(g, base, dark, light, snow);
  GroundLeaf stalk = groundStalk(g.at, 3.6, 0.55, 59.0, vec2(0.0, 0.016));
  s.color = mix(s.color, dark * 0.55, stalk.shadow * 0.5);
  s.color = mix(s.color, light * (0.92 + 0.2 * stalk.hash), stalk.cover * 0.9);
  vec3 lie = groundBump(g.at * 2.1 + 71.0);
  float drift = groundFbm(g.at * 0.42 + 47.0) + 0.11 * (lie.x - 0.5);
  // The ground is dark and wet round what is left of the snow.
  s.color *= 1.0 - 0.22 * smoothstep(0.55, 0.62, drift);
  float cover = smoothstep(0.62, 0.65, drift);
  s.color = mix(s.color, snow * (0.88 + 0.12 * smoothstep(0.65, 0.74, drift)), cover);
  s.slope = mix(s.slope, lie.yz * 0.12, cover);
  return s;
}
// The shaded ground among standing wheat.
GroundSurface groundWheat(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 accent) {
  vec3 bump = groundBump(g.at * 5.0);
  return GroundSurface(groundTurf(g, base, dark, light) * (0.5 + 0.2 * bump.x), bump.yz * 0.1, 1.0);
}
// A wood's floor: moss, thinning in patches to brown earth where the fallen leaves gather.
GroundSurface groundForest(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 rust) {
  vec3 bump = groundBump(g.at * 3.4);
  vec3 c = groundTurf(g, base, dark, light) * (0.66 + 0.25 * bump.x);
  float bare = smoothstep(0.45, 0.7, g.mid);
  c = mix(c, rust * 0.42, bare * 0.45);
  GroundLeaf leaf = groundLeaf(g.at, 5.2, 0.3 + 0.35 * bare, 33.0, vec2(0.34, 0.17), 0.0, vec2(0.02, 0.03));
  c = mix(c, dark * 0.4, leaf.shadow * 0.6);
  vec3 hue = leaf.hash < 0.45 ? rust : leaf.hash < 0.75 ? mix(rust, light, 0.6) : light;
  c = mix(c, hue * (0.8 + 0.4 * fract(leaf.hash * 7.0)), leaf.cover * 0.9);
  return GroundSurface(c, bump.yz * 0.16, 1.0);
}
// Dark moss under a canopy, strewn with big folded leaves over their shadows: ochre, ochre in the
// sun, olive, the moss's own green, and ochre in shade.
GroundSurface groundJungle(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 ochre) {
  vec3 bump = groundBump(g.at * 3.0);
  vec3 c = groundTurf(g, base, dark, light) * (0.76 + 0.36 * bump.x);
  vec2 slope = bump.yz * 0.2;
  GroundLeaf leaf = groundLeaf(g.at, 2.0, 0.92, 33.0, vec2(0.36, 0.17), 1.0, vec2(0.03, 0.03));
  c = mix(c, dark * 0.5, leaf.shadow * 0.7);
  float hash = leaf.hash;
  vec3 hue = hash < 0.25 ? ochre : hash < 0.45 ? ochre * 1.2 : hash < 0.6 ? mix(base, ochre, 0.4) : hash < 0.8 ? mix(base, dark, 0.35) : mix(ochre, dark, 0.35);
  c = mix(c, hue * (0.9 + 0.2 * fract(hash * 7.0)), leaf.cover * 0.95);
  return GroundSurface(c, mix(slope, leaf.side * -0.5, leaf.cover), mix(1.0, 0.8, leaf.cover));
}
// Fallen leaves gathered in drifts over brown earth, small ones under big ones, each folded along its midrib.
GroundSurface groundLitter(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 rust) {
  vec3 bump = groundBump(g.at * 2.6);
  vec3 c = mix(base, dark, smoothstep(0.34, 0.68, g.lo) * 0.65) * (0.92 + 0.24 * bump.x);
  vec2 slope = bump.yz * 0.16;
  float drift = smoothstep(0.42, 0.66, g.mid);
  GroundLeaf small = groundLeaf(g.at, 5.0, 0.12 + 0.5 * drift, 13.0, vec2(0.38, 0.22), 1.0, vec2(0.01, 0.015));
  c = mix(c, dark * 0.6, small.shadow * 0.5);
  c = mix(c, (small.hash < 0.6 ? rust * 0.8 : base * 1.1) * (0.88 + 0.24 * fract(small.hash * 7.0)), small.cover * 0.9);
  slope = mix(slope, small.side * -0.35, small.cover);
  GroundLeaf big = groundLeaf(g.at, 3.0, 0.14 + 0.4 * drift, 11.0, vec2(0.38, 0.22), 1.0, vec2(0.02, 0.028));
  c = mix(c, dark * 0.6, big.shadow * 0.6);
  c = mix(c, (big.hash < 0.5 ? rust * 1.1 : big.hash < 0.8 ? mix(rust, light, 0.5) : light * 0.95) * (0.88 + 0.24 * fract(big.hash * 7.0)), big.cover * 0.95);
  slope = mix(slope, big.side * -0.5, big.cover);
  return GroundSurface(c, slope, 1.0);
}
// Trodden earth, with pebbles set in it that gather toward the path's sides.
GroundSurface groundDirt(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 stone) {
  vec3 swell = groundBump(g.at * 1.7 + 4.0), grit = groundBump(g.at * 9.0);
  vec2 slope = swell.yz * 0.13 + grit.yz * 0.05;
  vec3 c = mix(base, dark, smoothstep(0.3, 0.72, 0.6 * swell.x + 0.4 * g.lo) * 0.8);
  c = mix(c, light, smoothstep(0.55, 0.9, grit.x) * 0.35);
  float side = 1.0 - smoothstep(0.55, 0.95, g.painted);
  float chance = 0.1 + 0.35 * side;
  vec4 pebble = groundPebble(g.at, 3.6, chance, 61.0);
  c = mix(c, dark * 0.6, groundPebble(g.at - vec2(0.018, 0.022), 3.6, chance, 61.0).x * 0.7);
  c = mix(c, stone * (0.8 + 0.4 * pebble.w), pebble.x);
  slope = mix(slope, pebble.yz * 0.8, pebble.x);
  vec4 small = groundPebble(g.at, 8.0, 0.1 + 0.25 * side, 67.0);
  c = mix(c, mix(stone, light, 0.5) * (0.8 + 0.4 * small.w), small.x * 0.9);
  return GroundSurface(c, mix(slope, small.yz * 0.6, small.x), 1.0);
}
// Dry sand the wind combed: runs of ripples that swell and die out, each a lit line with a hollow close
// behind it. Every sand has the same ripples, so two of them meet by their color alone.
GroundSurface groundSand(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 accent) {
  vec3 swell = groundBump(g.at * 0.55 + 4.0), fine = groundBump(g.at * 1.3 + 9.0);
  vec2 way = vec2(0.4229, 0.9062);
  float t = fract(dot(g.at, way) * 2.3 + swell.x * 3.4 + fine.x * 0.7);
  float lie = smoothstep(0.36, 0.7, groundNoise(g.at * vec2(0.5, 0.3) + 31.0));
  float crest = smoothstep(0.0, 0.72, t) * (1.0 - smoothstep(0.8, 1.0, t));
  float lit = smoothstep(0.62, 0.76, t) * (1.0 - smoothstep(0.78, 0.86, t));
  float hollow = smoothstep(0.84, 0.94, t) * (1.0 - smoothstep(0.96, 1.0, t));
  vec3 c = mix(base, dark, smoothstep(0.42, 0.75, g.lo) * 0.3);
  c = mix(c, light, lit * lie * 0.34);
  c = mix(c, dark, hollow * lie * 0.45);
  return GroundSurface(c, way * (0.03 - 0.2 * hollow) * lie * crest + swell.yz * 0.05, 1.0);
}
// Salt cracked into plates 1 to 5 m across, a jittered grid stretched and squeezed by slow noise. Over
// broad stretches the cracks all but close, and a few places have shrunk again into small plates.
GroundSurface groundSalt(GroundPoint g, vec3 base, vec3 crack, vec3 light, vec3 silt) {
  // Small kinks, so that a crack never runs in a smooth curve.
  vec2 p = g.at + 0.22 * (vec2(groundNoise(g.at * 1.9 + 13.0), groundNoise(g.at * 1.9 + 57.0)) - 0.5);
  vec2 warp = vec2(groundNoise(p * 0.19 + 3.0), groundNoise(p * 0.19 + 41.0));
  vec4 plate = groundStones(p * 0.385 + warp * 1.5, 1.0);
  float gap = plate.x / 0.385;
  float whole = smoothstep(0.4, 0.56, groundFbm(p * 0.13 + 7.0));
  float width = mix(0.022, 0.006, whole) * (0.6 + 0.8 * groundNoise(p * 2.7));
  float open = (1.0 - smoothstep(width, width + 0.022, gap)) * mix(1.0, 0.18, whole) * smoothstep(0.12, 0.4, groundNoise(p * 0.8 + 61.0) + 0.3 * (1.0 - whole));
  float shrunk = smoothstep(0.6, 0.7, groundFbm(p * 0.24 + 23.0)) * (1.0 - whole);
  float fine = shrunk > 0.0 ? (1.0 - smoothstep(0.004, 0.02, groundStones(p * 1.5 + warp * 1.7, 1.0).x / 1.5)) * 0.55 * shrunk : 0.0;
  // Salt creeps up a crack's lips.
  float lip = (1.0 - smoothstep(width, width + 0.1, gap)) * mix(1.0, 0.25, whole);
  vec3 grain = groundBump(p * 3.1 + 9.0);
  vec3 c = mix(base, light, smoothstep(0.34, 0.66, g.lo) * 0.8) * (0.965 + 0.05 * grain.x);
  c = mix(c, silt, smoothstep(0.58, 0.8, groundFbm(p * 0.4 + 71.0)) * 0.35);
  c = mix(c, light, lip * 0.5);
  c = mix(c, crack, max(open, fine));
  return GroundSurface(c, plate.yz * lip * 0.16 * (1.0 - open) + grain.yz * 0.03, 0.95);
}
// A thawed bank: dark alluvium with cool puddles of sky, and rafts of flattened straw over their
// shadows, the stalks of each raft lying roughly one way.
GroundSurface groundBank(GroundPoint g, vec3 base, vec3 dark, vec3 straw, vec3 puddle) {
  vec3 swell = groundBump(g.at * 0.94 + 5.0), ooze = groundBump(g.at * 2.9 + 11.0);
  // A pocket is ground painted only in part: its puddles lie smaller and its straw closer than a whole bank's.
  float pocket = 1.0 - smoothstep(0.72, 0.95, g.painted);
  float silt = mix(swell.x, ooze.x, 0.4 + 0.4 * pocket);
  vec3 c = mix(base, dark, smoothstep(0.3, 0.75, silt) * 0.8) * (0.86 + 0.24 * ooze.x);
  // Puddles lie on a bank and in a pocket, not over the grass at their fringe.
  float whole = smoothstep(0.45, 0.66, g.painted);
  float wet = smoothstep(0.65, 0.7, silt) * whole;
  // The mud darkens where it soaks, toward a puddle's edge.
  c *= 1.0 - 0.3 * smoothstep(0.52, 0.66, silt) * whole;
  c = mix(c, puddle * (0.92 + 0.16 * groundNoise(g.at * vec2(1.2, 5.0) + 43.0)), wet);
  GroundSurface s = GroundSurface(c, (swell.yz * 0.12 + ooze.yz * -0.2) * (1.0 - wet), mix(0.85, 0.6, wet));
  float raft = smoothstep(0.42, 0.62, groundNoise(g.at * 1.4 + 51.0) + 0.2 * pocket) * (1.0 - wet);
  if (raft <= 0.0) return s;
  GroundLeaf stalk = groundStalk(g.at, 4.5, 0.85 * raft, 59.0, vec2(0.0, 0.016));
  s.color = mix(s.color, dark * 0.4, stalk.shadow * 0.7);
  vec3 hue = stalk.hash < 0.34 ? straw : stalk.hash < 0.67 ? straw * vec3(0.8, 0.95, 0.8) : straw * vec3(0.63, 0.76, 0.64);
  s.color = mix(s.color, hue, stalk.cover * 0.95);
  s.slope = mix(s.slope, stalk.side * -0.6, stalk.cover);
  s.roughness = mix(s.roughness, 1.0, stalk.cover);
  return s;
}
// Sand water has wet: darker in pools, with the faint broken lines it left as it fell and a film still on it.
GroundSurface groundWetSand(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 film) {
  vec3 swell = groundBump(g.at * 0.6 + 5.0);
  vec3 c = mix(base, dark, smoothstep(0.35, 0.75, swell.x) * 0.5);
  float lap = g.at.y + 0.9 * groundNoise(g.at * vec2(0.45, 0.2) + 3.0) + 1.6 * groundNoise(g.at * vec2(0.13, 0.31) + 27.0);
  float line = abs(fract(lap / 0.95) - 0.5) * 0.95;
  c = mix(c, light, (1.0 - smoothstep(0.02, 0.05, line)) * smoothstep(0.35, 0.6, groundNoise(g.at * 0.8 + 17.0)) * 0.5);
  c = mix(c, film, smoothstep(0.6, 0.95, swell.x) * 0.12);
  return GroundSurface(c, swell.yz * 0.05, 0.62);
}
// Water running along the world's x, meters from its nearest shore: deep in its middle, pale in the
// shallows along its banks and round what stands in it, with foam breathing against both.
GroundSurface groundWater(GroundPoint g, float meters, vec3 base, vec3 deep, vec3 pale, vec3 foam) {
  vec2 p = g.at;
  vec2 bend = 0.35 * vec2(groundNoise(p * ${glslFloat(WATER_BEND.cells)} - uGroundFlow[4]), groundNoise(p * ${glslFloat(WATER_BEND.cells)} + 9.0 - uGroundFlow[5]));
  vec3 swell = groundBump((p + bend) * ${glslVec2(WATER_LAYERS.swell.cells)} - vec2(uGroundFlow[0], 0.0));
  vec3 chop = groundBump((p - bend) * ${glslVec2(WATER_LAYERS.chop.cells)} + 5.0 - vec2(uGroundFlow[1], 0.0));
  float shore = clamp(g.contact.y * 1.5 + g.contact.x * 0.5 + (1.0 - smoothstep(0.55, 1.0, g.painted)) * 0.8, 0.0, 1.0);
  float shallows = 1.0 - smoothstep(0.15, 1.5, meters + 0.9 * (groundNoise(p * 0.55 + 15.0) - 0.5));
  float depth = 1.0 - smoothstep(0.05, 0.75, max(shore, 0.72 * shallows) + (swell.x - 0.5) * 0.12);
  vec3 c = mix(mix(pale, base, 0.55), deep, depth * 0.85);
  float crest = 0.6 * swell.x + 0.4 * chop.x;
  c = mix(c, base * 1.12, smoothstep(0.5, 0.85, crest) * 0.5);
  // Light caught in a net, clearest on the shallows, and long glints riding the current.
  float net = 1.0 - smoothstep(0.0, 0.12, groundStones((p + bend * 1.4) * ${glslVec2(WATER_LAYERS.net.cells)} - vec2(uGroundFlow[2], 0.0), 0.9).x);
  c = mix(c, pale, net * (0.18 + 0.4 * max(shore, 0.6 * shallows)) * 0.7);
  float glint = smoothstep(0.8, 0.93, groundNoise(p * ${glslVec2(WATER_LAYERS.glint.cells)} + 23.0 - vec2(uGroundFlow[3], 0.0)) * (0.75 + 0.4 * swell.x));
  c = mix(c, foam, glint * 0.5);
  // Two lines of foam that breathe against the shore.
  float beat = 0.05 * sin(uGroundFlow[6] + p.x * 1.4) + 0.1 * (chop.x - 0.5);
  float edge = shore + beat;
  float line = smoothstep(0.56, 0.62, edge) * (1.0 - 0.75 * smoothstep(0.68, 0.84, edge));
  line += 0.6 * (1.0 - smoothstep(0.0, 0.05, abs(shore + beat * 1.6 - 0.4))) * smoothstep(0.35, 0.6, swell.x);
  line = clamp(line, 0.0, 1.0);
  // Only the crests are smooth enough to sparkle as the sun stands across from the camera.
  float sparkle = smoothstep(0.62, 0.8, crest);
  return GroundSurface(mix(c, foam, line * 0.85), swell.yz * vec2(0.1, 0.17) + chop.yz * vec2(0.08, 0.11), mix(mix(0.7, 0.5, sparkle), 1.0, line));
}
// Standing water, shore meters from its nearest shore: pale in its shallows and deep in its middle. Its
// light wanders two ways at once, so it stirs and runs nowhere. A thin line laps at its edge, and a ring
// opens here and there. Outdoors glints come and go over it in drifts, a little fainter by night.
GroundSurface groundStill(GroundPoint g, float shore, vec3 base, vec3 deep, vec3 pale, vec3 line) {
  vec2 p = g.at;
  vec2 one = vec2(uGroundFlow[8], -uGroundFlow[9]), other = vec2(-uGroundFlow[9], uGroundFlow[8]);
  vec3 swell = groundBump(p * 0.62 + one + 3.0);
  vec3 chop = groundBump(p * vec2(1.7, 2.3) + other);
  float d = shore + 0.35 * (swell.x - 0.5);
  vec3 c = mix(mix(pale, base, 0.35), base, smoothstep(0.05, 0.55, d));
  c = mix(c, deep, smoothstep(0.35, ${glslFloat(WATER_SHORE_METERS)}, d) * 0.72);
  c = mix(c, base * 1.1, smoothstep(0.55, 0.85, 0.5 * swell.x + 0.5 * chop.x) * 0.45);
  // Where two drifting folds of light cross they draw a net on the bottom, clearest where it is near.
  vec2 bent = p + 0.5 * (swell.yz + chop.yz);
  float folds = (1.0 - abs(2.0 * groundNoise(bent * 1.5 + one + 11.0) - 1.0)) * (1.0 - abs(2.0 * groundNoise(bent * 2.1 + other + 29.0) - 1.0));
  float net = smoothstep(0.5, 0.9, folds);
  c = mix(c, pale, net * (0.62 - 0.34 * smoothstep(0.3, 1.8, d)) * (groundReach > 0.0 ? 1.0 : 1.35));
  c = mix(c, deep * 0.8, smoothstep(0.1, 0.7, g.contact.x) * 0.45);
  // It laps round whatever stands in it.
  float lapped = g.contact.y + 0.05 * sin(uGroundFlow[6] + p.x * 1.4) + 0.12 * (chop.x - 0.5);
  c = mix(c, line, (1.0 - smoothstep(0.02, 0.07, abs(lapped - 0.36))) * 0.42);
  vec2 slope = swell.yz * 0.07 + chop.yz * 0.09;
  // A ring opening in some cells of a wide grid, each at a time of its own and then somewhere else.
  vec2 cell = floor(p / ${glslFloat(STILL_RINGS.apart)});
  float clock = uGroundFlow[10] + groundHash(cell + 5.0), turn = mod(floor(clock), ${glslFloat(STILL_RINGS.turns)}), age = fract(clock) * ${glslFloat(STILL_RINGS.rests)};
  if (age < 1.0) {
    vec2 at = (fract(p / ${glslFloat(STILL_RINGS.apart)}) - 0.5 - 0.44 * (groundHash2(cell + turn * 3.0) - 0.5)) * ${glslFloat(STILL_RINGS.apart)};
    float reach = length(at), past = reach - 0.62 * sqrt(age);
    float ring = (1.0 - smoothstep(0.0, 0.065, abs(past)) + 0.6 * (1.0 - smoothstep(0.0, 0.06, abs(past + 0.14))) * step(0.14, reach)) * (1.0 - age) * smoothstep(0.35, 0.7, shore);
    c = mix(c, line, ring * 0.34);
    slope += ring * 0.25 * at / max(reach, 0.01);
  }
  // Two thin lines lapping at the shore, the inner one coming in from the water and dying away.
  float lap = 0.5 + 0.5 * sin(uGroundFlow[6] + groundNoise(p * 0.6 + 7.0) * 9.0);
  float rag = 0.09 * (chop.x - 0.5);
  float lines = (1.0 - smoothstep(0.015, 0.05, abs(shore + rag - 0.05 - 0.07 * lap))) * 0.75;
  lines += (1.0 - smoothstep(0.01, 0.05, abs(shore + rag - 0.42 + 0.2 * lap))) * 0.4 * lap * smoothstep(0.35, 0.6, swell.x);
  c = mix(c, line, clamp(lines, 0.0, 1.0));
  // The glints: the sun's by day, the moon's a little fainter by night, and none in a room.
  float day = smoothstep(${glslFloat(0.45)}, 1.0, groundReach), outdoors = smoothstep(0.0, 0.3, groundReach);
  float drift = smoothstep(0.48, 0.8, groundNoise(p * 0.7 + other + 61.0));
  float spark = groundNoise(p * vec2(9.0, 26.0) + one * vec2(6.0, 4.0)) * (0.5 + 0.6 * groundNoise(p * vec2(5.0, 11.0) - other * vec2(4.0, 3.0) + 40.0));
  float glint = smoothstep(0.69, 0.88, spark + 0.1 * (drift - 0.6)) * drift * outdoors * smoothstep(0.1, 0.5, shore);
  c = mix(c, line, glint * mix(0.75, 0.9, day));
  // No sun stands over a room for smooth water to mirror whole, so there it is as smooth as water is and catches the lamps.
  if (groundReach <= 0.0) return GroundSurface(c, slope * 1.7, 0.22);
  return GroundSurface(c, slope, mix(0.62, 0.5, glint));
}
// Standing water's own water where it runs along way through a channel, shore meters from its nearest side:
// the same tones, drawn out along the way it goes, and glints riding it.
GroundSurface groundRunning(vec2 p, vec2 way, float shore, vec3 base, vec3 deep, vec3 pale, vec3 line) {
  vec2 q = vec2(dot(p, way), dot(p, vec2(-way.y, way.x)));
  float bend = 0.12 * (groundNoise(vec2(q.x * 1.5 - uGroundFlow[3], q.y * 2.0 + 31.0)) - 0.5);
  vec3 swell = groundBump(vec2(q.x * 1.3 - uGroundFlow[0], (q.y + bend) * 4.5));
  vec3 chop = groundBump(vec2(q.x * 2.9 - uGroundFlow[1], (q.y - bend) * 8.0 + 5.0));
  float d = shore + 0.2 * (swell.x - 0.5);
  vec3 c = mix(mix(pale, base, 0.35), base, smoothstep(0.05, 0.4, d));
  c = mix(c, deep, smoothstep(0.35, 1.4, d) * 0.72);
  c = mix(c, base * 1.12, smoothstep(0.5, 0.85, 0.55 * swell.x + 0.45 * chop.x) * 0.5);
  c = mix(c, pale, smoothstep(0.62, 0.9, chop.x) * 0.35);
  float glint = smoothstep(0.72, 0.88, groundNoise(vec2(q.x * 1.5 - uGroundFlow[3], (q.y + bend) * 17.0 + 23.0)) * (0.75 + 0.4 * swell.x));
  c = mix(c, line, glint * (groundReach > 0.0 ? 0.75 : 0.6));
  c = mix(c, line, (1.0 - smoothstep(0.02, 0.075, shore + 0.06 * (chop.x - 0.5))) * 0.6);
  vec2 across = vec2(swell.y * 0.05 + chop.y * 0.06, swell.z * 0.1 + chop.z * 0.1);
  vec2 slope = across.x * way + across.y * vec2(-way.y, way.x);
  if (groundReach <= 0.0) return GroundSurface(c, slope, 0.22);
  return GroundSurface(c, slope, mix(0.62, 0.5, glint));
}
// A lake that is not there: it stands glassy and turns slowly in place, darkens close against what stands
// on it, and meets a floor in one thin pale line.
GroundSurface groundMirage(GroundPoint g, vec3 base, vec3 deep, vec3 pale, vec3 line) {
  vec2 bend = 0.6 * vec2(groundNoise(g.at * 0.5 - uGroundFlow[4]), groundNoise(g.at * 0.5 + 9.0 - uGroundFlow[5]));
  vec3 swell = groundBump((g.at + bend) * 0.8 + 3.0);
  vec3 c = mix(base, deep, smoothstep(0.3, 0.75, swell.x) * 0.55);
  float net = 1.0 - smoothstep(0.0, 0.16, groundStones((g.at + bend * 1.5) * 1.1, 0.95).x);
  c = mix(c, pale, net * 0.13);
  c = mix(c, deep * 0.8, smoothstep(0.1, 0.7, g.contact.x) * 0.5);
  float edge = 1.0 - smoothstep(0.55, 1.0, g.painted);
  c = mix(c, line, (1.0 - smoothstep(0.05, 0.14, abs(edge - 0.55))) * 0.5);
  return GroundSurface(c, swell.yz * 0.05, 0.62);
}
// Stones laid close, each with its own tone and lean and its edges worn round, moss in some of the joints.
GroundSurface groundPaving(GroundPoint g, float cells, float jitter, vec3 base, vec3 dark, vec3 light, vec3 moss) {
  vec4 stone = groundStones(g.at * cells, jitter);
  float joint = 0.016 + 0.022 * groundNoise(g.at * 7.0);
  float top = smoothstep(joint, joint + 0.04, stone.x);
  float bevel = 1.0 - smoothstep(joint, joint + 0.2, stone.x);
  vec2 lean = groundHash2(vec2(stone.w * 91.0, stone.w * 37.0)) - 0.5;
  vec3 face = groundBump(g.at * 6.0 + stone.w * 40.0);
  vec3 c = mix(base, light, stone.w * 0.75) * (0.86 + 0.2 * fract(stone.w * 13.0)) * (0.93 + 0.14 * face.x) * (1.0 - 0.22 * bevel);
  vec3 gap = mix(dark * 0.85, moss * 0.62, smoothstep(0.5, 0.68, g.mid) * 0.8);
  return GroundSurface(mix(gap, c, top), (stone.yz * bevel * 0.85 + lean * 0.16 + face.yz * 0.045) * top, 0.92);
}
GroundSurface groundCobble(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 moss) {
  return groundPaving(g, 2.5, 0.62, base, dark, light, moss);
}
GroundSurface groundFlagstone(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 moss) {
  return groundPaving(g, 1.25, 0.6, base, dark, light, moss);
}
// Paving a meadow has grown over: its stones lie bare in a few places and are guessed at round them.
GroundSurface groundOvergrown(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 stone) {
  GroundSurface s = groundStubble(g, base, dark, light, stone);
  float bare = smoothstep(0.58, 0.66, groundFbm(g.at * 0.34 + 37.0) + 0.12 * (g.mid - 0.5));
  if (bare <= 0.0) return s;
  GroundSurface paving = groundFlagstone(g, stone, dark * 0.55, stone * 1.1, base);
  return GroundSurface(mix(s.color, paving.color, bare * 0.85), mix(s.slope, paving.slope, bare), 1.0);
}
// Floorboards along x, each with its own tone, lean, and grain, their edges worn round and the tread paler.
GroundSurface groundPlanks(GroundPoint g, vec3 base, vec3 dark, vec3 seam, vec3 worn) {
  float row = floor(g.at.y / 0.24);
  float along = (g.at.x + groundHash(vec2(row, 3.0)) * 2.0) / 1.5;
  vec2 board = vec2(row, floor(along));
  float hash = groundHash(board + 0.5);
  // Meters from the board's middle, and to its nearest side and end.
  vec2 off = (vec2(fract(along), fract(g.at.y / 0.24)) - 0.5) * vec2(1.5, 0.24);
  vec2 inside = vec2(0.75, 0.12) - abs(off);
  // A seam is narrower than a pixel. So it is drawn over one and as much paler, or it would break into dots that crawl along it
  // as the camera moves.
  vec2 reach = max(vec2(0.0055), 0.75 * groundPixel);
  vec2 seams = 0.0055 / reach * (1.0 - smoothstep(0.36 * reach, 1.64 * reach, inside));
  float top = 1.0 - max(seams.x, seams.y);
  vec2 edge = (1.0 - smoothstep(0.004, 0.035, inside)) * sign(off);
  // The grain runs with the board and swells in the middle of it.
  vec3 grain = groundBump(vec2(g.at.x * 1.6 + hash * 50.0, g.at.y * 26.0 + groundNoise(g.at * vec2(1.3, 3.0)) * 3.0));
  vec3 c = mix(base * 1.06, dark * 0.94, hash) * (0.88 + 0.2 * fract(hash * 13.0));
  c = mix(c, dark * 0.8, smoothstep(0.55, 0.85, grain.x) * 0.45);
  c = mix(c, worn, smoothstep(0.5, 0.75, g.mid) * 0.35);
  vec2 slope = edge * -0.55 + vec2(0.0, grain.z * 0.035) + (groundHash2(board) - 0.5) * vec2(0.05, 0.14);
  return GroundSurface(mix(seam * 0.8, c, top), slope * top, 0.78);
}
// Wax comb: staggered six-sided cells as large as those of the comb that stands on it, pale raised rims round
// darker wells, and broad flows that soften and bury some rims, darker and glossier where the honey runs deepest.
GroundSurface groundComb(GroundPoint g, vec3 base, vec3 dark, vec3 light, vec3 honey) {
  vec2 p = g.at;
  vec2 q = p * vec2(3.5, 4.04) + (vec2(groundNoise(p * 0.5 + 81.0), groundNoise(p * 0.56 + 83.0)) - 0.5) * 0.24;
  float nearest = 2.0, tone = 0.0;
  vec2 rise = vec2(0.0);
  for (int parity = 0; parity < 2; parity++) {
    float shift = float(parity);
    float row = floor((q.y - shift) * 0.5 + 0.5) * 2.0 + shift;
    float column = floor(q.x - 0.5 * shift + 0.5);
    vec2 d = vec2(q.x - column - 0.5 * shift, q.y - row);
    float straight = 2.0 * abs(d.x), slant = abs(d.x) + 1.5 * abs(d.y);
    float hex = max(straight, slant);
    if (hex < nearest) { nearest = hex; tone = groundHash(vec2(column, row) + 85.0) - 0.5; rise = straight > slant ? vec2(sign(d.x), 0.0) : sign(d) * vec2(0.555, 0.832); }
  }
  float depth = clamp(0.63 + (groundFbm(p * 0.875 + 87.0) - 0.5) * 1.2 + tone * 0.26, 0.13, 1.0);
  float rim = smoothstep(0.78, 0.9, nearest);
  // The wall climbs from the well to the rim, whose top is rounded.
  float wall = smoothstep(0.6, 0.78, nearest) * (1.0 - smoothstep(0.84, 0.94, nearest));
  vec3 flow = groundBump(p * 2.3 + 89.0);
  vec3 c = mix(honey, base, smoothstep(0.2, 0.6, depth)) * (0.9 + 0.2 * flow.x) * (1.0 + tone * 0.3 * depth);
  c = mix(c, dark, smoothstep(0.35, 0.8, nearest) * (1.0 - rim) * depth * 0.7);
  c = mix(c, light, rim * depth * 0.85);
  return GroundSurface(c, rise * wall * depth * 0.7 + flow.yz * 0.08, mix(0.5, 0.8, depth));
}
`;

/**
 * The sea, as GLSL over the ground's helpers, for the ground and for the sheet a boss's tide moves on
 * (`sea.ts`), so the two draw one sea. `uSeaLine` holds the z of the sea's line under each column of the
 * land's raster, and `uSeaLineAt` the x of the first and how far apart they stand. South of its line the
 * sea is drawn by how far past it a point lies.
 */
export const SEA_GLSL_FUNCTIONS = /* glsl */ `
uniform sampler2D uSeaLine;
uniform vec2 uSeaLineAt;
float seaLine(float x) {
  float at = max((x - uSeaLineAt.x) / uSeaLineAt.y, 0.0);
  int last = textureSize(uSeaLine, 0).x - 1;
  int west = min(int(at), last);
  return mix(texelFetch(uSeaLine, ivec2(west, 0), 0).r, texelFetch(uSeaLine, ivec2(min(west + 1, last), 0), 0).r, fract(at));
}
// How far past a line the point lies, the water's edge uneven and breathing.
float seaPast(vec2 p, float line) {
  return p.y - line + 0.34 * (groundNoise(vec2(p.x * 0.9, uGroundFlow[5])) - 0.5) + 0.1 * sin(uGroundFlow[6] + p.x * 0.35);
}
// The shallows by night, a good step paler, so who stands in them shows. The look's reach falls as the night comes.
vec3 seaByNight(vec3 color, float d, vec3 pale, vec3 foam, float reach) {
  return mix(color, mix(pale, foam, 0.55), 0.5 * smoothstep(0.0, 0.55, 1.0 - reach) * (1.0 - smoothstep(1.2, 3.6, d)));
}
// How much of the sand the water hides, clear at its edge.
float seaCover(float d) { return d > 0.0 ? 0.62 + 0.36 * smoothstep(0.0, 1.6, d) : 0.0; }
// The water at d meters past its line, against a shore to the north: pale shallows, rollers running in and
// breaking, lace on the shallows, and a rim of foam.
GroundSurface seaWater(vec2 p, float d, vec3 base, vec3 deep, vec3 pale, vec3 foam) {
  vec3 swell = groundBump(p * vec2(0.5, 0.9) + vec2(2.0, 2.0 - uGroundFlow[4]));
  vec3 chop = groundBump(p * vec2(1.3, 2.2) + vec2(uGroundFlow[5], 7.0 + uGroundFlow[0]));
  vec3 c = mix(mix(pale, base, smoothstep(0.2, 3.2, d)), deep, smoothstep(2.5, 12.0, d + swell.x * 2.0) * 0.9);
  c = mix(c, base * 1.15, smoothstep(0.55, 0.85, chop.x) * 0.3);
  float roll = (d + 1.1 * groundNoise(vec2(p.x * 0.22, 11.0)) - 0.4) / ${glslFloat(ROLLERS.apart)} + uGroundFlow[7];
  float t = fract(roll), which = mod(floor(roll), ${glslFloat(ROLLERS.repeat)});
  float alive = smoothstep(1.2, 2.4, d) * (1.0 - smoothstep(8.0, 13.0, d) * 0.7);
  float broken = smoothstep(0.32, 0.55, groundNoise(vec2(p.x * 0.42, which * 5.3) + 41.0));
  float lip = smoothstep(0.0, 0.03, t) * (1.0 - smoothstep(0.05, 0.05 + 0.13 * (0.5 + chop.x), t)) * alive * broken;
  float back = smoothstep(0.1, 0.2, t) * (1.0 - smoothstep(0.2, 0.62, t)) * alive;
  c = mix(c, deep, smoothstep(0.86, 0.98, t) * alive * 0.4);
  c = mix(c, pale, back * (0.3 + 0.3 * chop.x));
  // The lace is looked for only where it shows, since it costs the most of what is drawn here.
  float lace = d < 1.5 || (back > 0.05 && d < 7.0) ? 1.0 - smoothstep(0.0, 0.16, groundStones(p * vec2(1.7, 2.1) + swell.xy, 0.9).x) : 0.0;
  float edge = 1.0 - smoothstep(0.16, 0.34, abs(d - 0.18 + 0.2 * (chop.x - 0.5)) + 0.1);
  edge = max(edge, lace * (1.0 - smoothstep(0.3, 1.5, d)) * 0.7);
  float white = clamp(max(lip, edge) + lace * back * 0.25 * (1.0 - smoothstep(4.0, 7.0, d)), 0.0, 1.0);
  return GroundSurface(mix(c, foam, white * 0.92), swell.yz * 0.1 + chop.yz * 0.09, mix(0.58, 1.0, white));
}`;

/** How far a floor's slope tilts the way the ground faces, of what the patterns give. */
const GROUND_RELIEF = 0.75;
/**
 * How far the shader moves a weight lookup off the true position, so a mark's edge reads painted
 * rather than rasterized. Each axis moves at most half this, so the raster's gutter clears it.
 */
const GROUND_LOOKUP_WOBBLE_METERS = 0.18;

/**
 * How many texels of `texel` meters from a lookup's nearest texel its weights can be read from once
 * wobbled: half a texel to the true position's texel edge, the wobble along an axis, and a texel more
 * for the bilinear filter. A texel whose weights hold this far round it reads the same however the
 * lookup wobbles (see `GroundField.borders`).
 */
export function wobbleReachTexels(texel: number): number {
  return Math.ceil(0.5 + GROUND_LOOKUP_WOBBLE_METERS / 2 / texel + 1);
}

/**
 * How a floor meets another. What grows or lies loose (`cover`) stands over sand, a path, or paving, cut
 * crisp and ragged with a shade at its foot, and melts into another cover. Sand drifts over paving and earth,
 * and all of it, dry or wet, lies as one floor whose colors run into each other as they are painted. A bank,
 * salt, and spilled wax keep a soft edge in layers, and soften whatever meets them.
 */
type GroundEdge = 'cover' | 'sand' | 'path' | 'paving' | 'water' | 'soft';

/** How high each stands where two floors meet, over its own weight. `groundRag` is noise from 0 to 1. */
const EDGE_HEIGHTS: Readonly<Record<GroundEdge, string>> = {
  cover: '0.1 + 0.3 * groundRag',
  sand: '0.04 + 0.16 * groundRag',
  path: '0.0',
  paving: '0.04 + 0.05 * groundRag',
  water: '0.0',
  soft: '0.05 * groundRag',
};

/** The function that draws each pattern, and how its floor meets another. */
const PATTERNS: Readonly<Record<GroundPattern, { draw: string; edge: GroundEdge }>> = {
  meadow: { draw: 'groundMeadow', edge: 'cover' },
  petals: { draw: 'groundPetals', edge: 'cover' },
  petalDrift: { draw: 'groundPetalDrift', edge: 'cover' },
  thaw: { draw: 'groundThaw', edge: 'cover' },
  stubble: { draw: 'groundStubble', edge: 'cover' },
  wheat: { draw: 'groundWheat', edge: 'cover' },
  forest: { draw: 'groundForest', edge: 'cover' },
  jungle: { draw: 'groundJungle', edge: 'cover' },
  litter: { draw: 'groundLitter', edge: 'cover' },
  dirt: { draw: 'groundDirt', edge: 'path' },
  sand: { draw: 'groundSand', edge: 'sand' },
  salt: { draw: 'groundSalt', edge: 'soft' },
  bank: { draw: 'groundBank', edge: 'soft' },
  wetSand: { draw: 'groundWetSand', edge: 'sand' },
  water: { draw: 'groundWater', edge: 'water' },
  still: { draw: 'groundStill', edge: 'water' },
  mirage: { draw: 'groundMirage', edge: 'water' },
  cobble: { draw: 'groundCobble', edge: 'paving' },
  flagstone: { draw: 'groundFlagstone', edge: 'paving' },
  overgrown: { draw: 'groundOvergrown', edge: 'cover' },
  planks: { draw: 'groundPlanks', edge: 'paving' },
  comb: { draw: 'groundComb', edge: 'soft' },
};

/** The cache key of the program drawing a ground whose channels carry these materials, with a sea over them or none: one program for each set a field carries. */
export function groundProgramKey(materials: readonly FloorMaterialId[], sea: boolean): string {
  return `somnio-ground:${[...materials, ...(sea ? ['sea'] : [])].join(',')}`;
}

/** The palette of each channel carrying these materials, in channel order, four sRGB hex colors a channel. */
export function groundPalette(materials: readonly FloorMaterialId[]): number[] {
  return materials.flatMap((id) => GROUND_RECIPES[id].palette);
}

/**
 * The fragment of a ground whose channels carry `materials`, by what it replaces in three's: the
 * color, the way the ground faces, and its roughness. It draws only the channels' recipes, so a ground
 * costs what its own materials cost, however many the world holds. `vGroundPosition` is the world position.
 *
 * The two weight textures are read at a lookup wobbled, and the weights compared by height, only where
 * the borders texture says so, since both are costly. The weights are renormalized, and each channel with
 * weight is drawn by its material's recipe in its palette (`groundPalette`).
 *
 * With a `sea`, the water lies over all of that past its line, and the sand before it is wet.
 *
 * It sets `groundContact`, the shade of what stands on the ground, which the look's chunks read from a
 * material that defines `LOOK_GROUND` (see `worldLook.ts`).
 */
export function groundFragmentChunks(
  materials: readonly FloorMaterialId[],
  sea: boolean,
): { declarations: string; color: string; normal: string; roughness: string } {
  const painted = materials.map((_, channel) => `groundWeights${Math.floor(channel / 4)}.${'rgba'[channel % 4]}`);
  const patterns = materials.map((id) => PATTERNS[GROUND_RECIPES[id].pattern]);
  const edges = patterns.map((pattern) => pattern.edge);
  const each = (line: (channel: number) => string): string => materials.map((_, channel) => line(channel)).join('\n');
  const terms = each((channel) => {
    const colors = [0, 1, 2, 3].map((color) => `uGroundPalette[${channel * 4 + color}]`).join(', ');
    const point = `GroundPoint(p, lo, mid, ${painted[channel]}, groundNear)${isWater(materials[channel]!) ? ', groundShore' : ''}`;
    return `if (groundShare[${channel}] > 0.002) groundAdd(ground, groundShare[${channel}], ${patterns[channel]!.draw}(${point}, ${colors}));`;
  });
  const wet = materials.some(isWater);
  return {
    declarations: `varying vec3 vGroundPosition;
${wet ? 'uniform sampler2D uGroundShore;\nuniform vec4 uGroundShoreRect;' : ''}
uniform sampler2D uGroundWeights0;
uniform sampler2D uGroundWeights1;
uniform sampler2D uGroundBorders;
uniform vec2 uGroundOrigin;
uniform vec2 uGroundSize;
uniform vec3 uGroundPalette[${Math.max(materials.length, 1) * 4}];
uniform sampler2D uGroundContacts;
uniform vec4 uGroundContactRect;
uniform float uGroundFlow[${waterFlow(0).length}];
${GROUND_GLSL_FUNCTIONS}
${sea ? `uniform vec3 uSeaPalette[${SEA_PALETTE.length}];\n${SEA_GLSL_FUNCTIONS}` : ''}
void groundAdd(inout GroundSurface ground, float share, GroundSurface layer) {
  ground.color += share * layer.color;
  ground.slope += share * layer.slope;
  ground.roughness += share * layer.roughness;
}`,
    color: `vec2 p = vGroundPosition.xz;
vec2 lookup = (p - uGroundOrigin) / uGroundSize;
float groundBorder = texture2D(uGroundBorders, lookup).r;
if (groundBorder > 0.0) {
  vec2 wobble = vec2(groundFbm(p * 1.7), groundFbm(p * 1.7 + 7.1)) - 0.5;
  lookup = (p + wobble * ${glslFloat(GROUND_LOOKUP_WOBBLE_METERS)} - uGroundOrigin) / uGroundSize;
}
vec4 groundWeights0 = texture2D(uGroundWeights0, lookup);
vec4 groundWeights1 = texture2D(uGroundWeights1, lookup);
float groundTotal = dot(groundWeights0, vec4(1.0)) + dot(groundWeights1, vec4(1.0));
if (groundTotal > 0.001) { groundWeights0 /= groundTotal; groundWeights1 /= groundTotal; } else { groundWeights0 = vec4(1.0, 0.0, 0.0, 0.0); }
float groundShare[${materials.length}];
${each((channel) => `groundShare[${channel}] = ${painted[channel]};`)}
float groundLedge = 0.0;
${comparison(painted, edges)}
vec2 groundNear = groundStanding(uGroundContacts, uGroundContactRect, p).rg;
float lo = groundLo(p);
float mid = groundMid(p);
groundReach = fogFar;
groundPixel = vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y))));
${wet ? `float groundShore = ${glslFloat(WATER_SHORE_METERS)} * texture2D(uGroundShore, (p - uGroundShoreRect.xy) / uGroundShoreRect.zw).r;` : ''}
GroundSurface ground = GroundSurface(vec3(0.0), vec2(0.0), 0.0);
${terms}
ground.color *= 1.0 - 0.42 * groundLedge;
ground.slope *= ${glslFloat(GROUND_RELIEF)};
float groundContact = groundContactShade(groundNear);
${edges.flatMap((edge, channel) => (edge === 'water' ? [`groundContact *= 1.0 - 0.8 * groundShare[${channel}];`] : [])).join('\n')}
${sea ? SEA_LAYER : ''}
vec4 diffuseColor = vec4(ground.color, opacity);`,
    normal: `normal = normalize((viewMatrix * vec4(normalize(vec3(-ground.slope.x, 1.0, -ground.slope.y)), 0.0)).xyz);`,
    roughness: 'float roughnessFactor = ground.roughness;',
  };
}

/** How far up the sand the sea wets it, in meters, and how much. */
const SEA_WETS = { meters: 1.5, share: 0.36 };

/** The sea over the floors blended so far, foaming round what stands in it. */
const SEA_LAYER = /* glsl */ `float seaD = seaPast(p, seaLine(p.x));
ground.color = mix(ground.color, uSeaPalette[4], ${glslFloat(SEA_WETS.share)} * smoothstep(${glslFloat(-SEA_WETS.meters)}, 0.0, seaD + 0.7 * (groundNoise(p * vec2(0.9, 0.5) + 77.0) - 0.5)));
if (seaD > 0.0) {
  GroundSurface water = seaWater(p, seaD, uSeaPalette[0], uSeaPalette[1], uSeaPalette[2], uSeaPalette[3]);
  float ring = groundNear.y + 0.05 * sin(uGroundFlow[6] + p.x * 1.4) + 0.12 * (groundNoise(p * 3.1 + 5.0) - 0.5);
  water.color = mix(water.color, uSeaPalette[2], 0.45 * smoothstep(0.05, 0.4, ring));
  water.color = mix(water.color, uSeaPalette[3], 0.85 * (1.0 - smoothstep(0.03, 0.09, abs(ring - 0.42))));
  water.color = seaByNight(water.color, seaD, uSeaPalette[2], uSeaPalette[3], fogFar);
  float cover = seaCover(seaD);
  ground.color = mix(ground.color, water.color, cover);
  ground.slope = mix(ground.slope, water.slope, cover);
  ground.roughness = mix(ground.roughness, water.roughness, cover);
  groundContact *= 1.0 - 0.8 * cover;
}`;

/**
 * The reading by height of a texel near a border: each floor stands as high as its weight and its edge
 * have it, and takes its share by how near it comes to the highest. The border's byte mixes that share
 * in, so a floor painted in part, which the two readings give different shares, shows no line where the
 * byte runs out. A floor with no weight has no height and no share, so a ground whose neighbor carries
 * more materials reads as the neighbor does along the line they share.
 */
function comparison(painted: readonly string[], edges: readonly GroundEdge[]): string {
  const heights = (...kinds: GroundEdge[]): string[] => edges.flatMap((edge, channel) => (kinds.includes(edge) ? [`height[${channel}]`] : []));
  const weights = (kind: GroundEdge): string[] => painted.filter((_, channel) => edges[channel] === kind);
  const highest = (list: readonly string[]): string => (list.length === 0 ? '0.0' : list.reduce((all, each) => `max(${all}, ${each})`));
  const covers = weights('cover');
  const softs = weights('soft');
  const flats = heights('sand', 'path', 'paving');
  const sands = weights('sand');
  // Every sand stands as high as all of it together, and takes its part of what that shows.
  const weightOf = (channel: number): string => (edges[channel] === 'sand' && sands.length > 1 ? `(${sands.join(' + ')})` : painted[channel]!);
  const partOf = (channel: number): string => (weightOf(channel) === painted[channel] ? '' : ` * ${painted[channel]} / max(${weightOf(channel)}, 0.0001)`);
  const lines = [
    'float groundRag = 0.6 * groundNoise(p * 9.0) + 0.4 * groundNoise(p * 21.0);',
    `float held[${edges.length}];`,
    `float height[${edges.length}];`,
    ...edges.flatMap((edge, channel) => [
      `held[${channel}] = min(1.0, ${weightOf(channel)} * 4.0);`,
      `height[${channel}] = ${weightOf(channel)} + (${EDGE_HEIGHTS[edge]}) * held[${channel}] * (1.0 - 0.5 * ${weightOf(channel)});`,
    ]),
    `float top = ${highest(edges.map((_, channel) => `height[${channel}]`))};`,
    // How far below the highest a floor still shows.
    'float soft = 0.07;',
    ...(softs.length > 0 ? [`soft += 0.55 * min(1.0, 3.0 * (${softs.join(' + ')}));`] : []),
    // Two covers melt over all of their blend, wherever little else is painted among them.
    ...(covers.length > 1
      ? [`float covered = ${covers.join(' + ')};`, `soft += 0.9 * smoothstep(0.0, 0.25, covered - ${highest(covers)}) * smoothstep(0.5, 0.9, covered);`]
      : []),
    'float sum = 0.0;',
    ...edges.flatMap((_, channel) => [
      `groundShare[${channel}] = max(0.0, height[${channel}] - top + soft) * held[${channel}]${partOf(channel)};`,
      `sum += groundShare[${channel}];`,
    ]),
    ...edges.map((_, channel) => `groundShare[${channel}] = mix(${painted[channel]}, groundShare[${channel}] / sum, groundBorder);`),
    ...(covers.length > 0 && flats.length > 0
      ? [
          `float cover = ${highest(heights('cover'))}, level = ${highest(flats)};`,
          'groundLedge = groundBorder * step(cover, level) * (1.0 - smoothstep(0.02, 0.34, level - cover)) * smoothstep(0.15, 0.4, level) * smoothstep(0.02, 0.2, cover);',
        ]
      : []),
  ];
  return `if (groundBorder > 0.0) {\n${lines.join('\n')}\n}`;
}
