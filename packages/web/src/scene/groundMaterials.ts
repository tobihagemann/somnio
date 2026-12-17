/**
 * The floor materials: one painterly recipe per id, drawn by the ground's shader from the world
 * position alone, so no floor is ever a texture fetched from the pack. This is the one list of
 * floor-material ids, which every picker reads.
 */
import type { FootstepSurface } from '@somnio/core';

type GroundPattern = 'meadow' | 'petals' | 'forest' | 'jungle' | 'litter' | 'dirt' | 'bank' | 'water' | 'cobble' | 'flagstone' | 'planks' | 'comb';

/** The floor-material ids. A ground's channels carry at most eight of them, each field its own (see `groundField.ts`). */
export const GROUND_MATERIAL_IDS = [
  'grass-meadow',
  'forest-floor',
  'dirt-path',
  'cobble-town',
  'stone-arena',
  'wood-warm',
  'leaf-litter',
  'petal-meadow',
  'meltwater',
  'jungle-floor',
  'honeycomb-wax',
  'wet-bank',
] as const;
export type GroundMaterialId = (typeof GROUND_MATERIAL_IDS)[number];

/** The most floor materials one ground carries: its weights ride two RGBA textures. */
export const MAX_GROUND_MATERIALS = 8;

interface GroundRecipe {
  pattern: GroundPattern;
  /**
   * Base, dark, light, and accent, as sRGB hex. The light is the seam for planks, the rim for
   * comb, and the straw for a bank. The accent is a petal's pink, a jungle leaf's ochre, a glint
   * on water, a bank's puddle, and the honey pooling in comb; the other patterns leave it unused.
   */
  palette: readonly [number, number, number, number];
}

export const GROUND_RECIPES: Readonly<Record<GroundMaterialId, GroundRecipe>> = {
  'grass-meadow': { pattern: 'meadow', palette: [0x8db552, 0x6e9840, 0xb2cf72, 0xb2cf72] },
  'forest-floor': { pattern: 'forest', palette: [0x6f7c3b, 0x56622d, 0x8f8d4c, 0x8f8d4c] },
  'dirt-path': { pattern: 'dirt', palette: [0xc8a46c, 0xa88456, 0xdcc391, 0xdcc391] },
  'cobble-town': { pattern: 'cobble', palette: [0xaaa398, 0x6f6a63, 0xc8c2b6, 0xc8c2b6] },
  'stone-arena': { pattern: 'flagstone', palette: [0x9c958a, 0x5f5b55, 0xbab3a6, 0xbab3a6] },
  'wood-warm': { pattern: 'planks', palette: [0xb07d4c, 0x8c5d37, 0x4a3020, 0x4a3020] },
  'leaf-litter': { pattern: 'litter', palette: [0x8a5530, 0x4e3524, 0xc4863c, 0xc4863c] },
  'petal-meadow': { pattern: 'petals', palette: [0x91ba54, 0x719c42, 0xb6d475, 0xfc9cb6] },
  meltwater: { pattern: 'water', palette: [0x66bbca, 0x4796b0, 0x73c6d1, 0xd4f6f2] },
  'jungle-floor': { pattern: 'jungle', palette: [0x5a7743, 0x2c4c32, 0x768959, 0x9d7a48] },
  'honeycomb-wax': { pattern: 'comb', palette: [0xe1aa5e, 0xa9773d, 0xf4cd92, 0xc4904c] },
  'wet-bank': { pattern: 'bank', palette: [0x876e5a, 0x6e5c49, 0xc2a464, 0x67727c] },
};

/**
 * What scatter grows on a floor (`scatterSector`): grass, the forest's sparser grass with pebbles,
 * leaf litter's pebbles alone, a path's pebbles along its edge, and nothing on a paved floor or a
 * sodden one, nor toward a sodden one's fringe.
 */
export type GroundGrowth = 'grass' | 'forest' | 'litter' | 'path' | 'paved' | 'sodden';

/** How each floor is met beyond its look: what grows on it, and what a foot coming down on it sounds as. A floor added says both. */
export const GROUND_USES: Readonly<Record<GroundMaterialId, { growth: GroundGrowth; footstep: FootstepSurface }>> = {
  'grass-meadow': { growth: 'grass', footstep: 'grass' },
  'forest-floor': { growth: 'forest', footstep: 'grass' },
  'dirt-path': { growth: 'path', footstep: 'grass' },
  'cobble-town': { growth: 'paved', footstep: 'stone' },
  'stone-arena': { growth: 'paved', footstep: 'stone' },
  'wood-warm': { growth: 'paved', footstep: 'wood' },
  'leaf-litter': { growth: 'litter', footstep: 'grass' },
  'petal-meadow': { growth: 'grass', footstep: 'grass' },
  meltwater: { growth: 'sodden', footstep: 'grass' },
  'jungle-floor': { growth: 'forest', footstep: 'grass' },
  'honeycomb-wax': { growth: 'sodden', footstep: 'wood' },
  'wet-bank': { growth: 'sodden', footstep: 'grass' },
};

export function isGroundMaterialId(id: string): id is GroundMaterialId {
  return (GROUND_MATERIAL_IDS as readonly string[]).includes(id);
}

/** Noise and cell helpers, and one color function per ground pattern, as GLSL. Hashes are of world position, so two sectors' grounds meet without a seam. */
const GROUND_GLSL_FUNCTIONS = /* glsl */ `
float groundHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 groundHash2(vec2 p) { return vec2(groundHash(p), groundHash(p + 19.19)); }
float groundNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(groundHash(i), groundHash(i + vec2(1.0, 0.0)), u.x), mix(groundHash(i + vec2(0.0, 1.0)), groundHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float groundFbm(vec2 p) { return 0.5 * groundNoise(p) + 0.3 * groundNoise(p * 2.03 + 17.0) + 0.2 * groundNoise(p * 4.1 + 3.0); }
// A soft round fleck in a fraction of the cells of a jittered grid.
float groundFleck(vec2 p, float cells, float chance, float seed) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 center = 0.25 + 0.5 * groundHash2(c + seed);
  float r = 0.18 + 0.14 * groundHash(c + seed + 4.0);
  return step(1.0 - chance, groundHash(c + seed + 9.0)) * (1.0 - smoothstep(r * 0.55, r, length(f - center)));
}
// A leaf at a random angle in a fraction of the cells of a jittered grid: x is its coverage, y a hash to pick its hue by.
vec2 groundLeaf(vec2 p, float cells, float chance, float seed) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 d = f - (0.3 + 0.4 * groundHash2(c + seed));
  float a = groundHash(c + seed + 2.0) * 6.2832;
  d = vec2(cos(a) * d.x + sin(a) * d.y, cos(a) * d.y - sin(a) * d.x);
  float r = length(d / vec2(0.27, 0.13));
  return vec2(step(1.0 - chance, groundHash(c + seed + 9.0)) * (1.0 - smoothstep(0.7, 1.0, r)), groundHash(c + seed + 5.0));
}
// A leaf as above, its half-length and half-width given as shares of a cell, and its shadow offset meters off: x is its coverage, y its shadow's, z a hash to pick its hue by.
vec3 groundLeaf(vec2 p, float cells, float chance, float seed, vec2 radii, vec2 offset) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 d = f - (0.3 + 0.4 * groundHash2(c + seed));
  vec2 o = d - offset * cells;
  float a = groundHash(c + seed + 2.0) * 6.2832;
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  float on = step(1.0 - chance, groundHash(c + seed + 9.0));
  return vec3(on * (1.0 - smoothstep(0.7, 1.0, length(turn * d / radii))), on * (1.0 - smoothstep(0.7, 1.0, length(turn * o / radii))), groundHash(c + seed + 5.0));
}
// A stalk lying near the heading of the raft its cell is in, which turns slowly over the ground, so
// the stalks of one raft lie roughly one way, and its shadow offset meters off: x is its coverage,
// y its shadow's, z a hash to pick its hue by.
vec3 groundStalk(vec2 p, float cells, float chance, float seed, vec2 offset) {
  vec2 c = floor(p * cells), f = fract(p * cells);
  vec2 d = f - (0.45 + 0.1 * groundHash2(c + seed));
  vec2 o = d - offset * cells;
  float a = groundNoise((c + 0.5) / cells * 0.9 + seed) * 12.566 + (groundHash(c + seed + 2.0) - 0.5) * 0.64;
  mat2 turn = mat2(cos(a), -sin(a), sin(a), cos(a));
  vec2 radii = vec2(0.28 + 0.16 * groundHash(c + seed + 3.0), 0.07);
  float on = step(1.0 - chance, groundHash(c + seed + 9.0));
  return vec3(on * (1.0 - smoothstep(0.65, 1.0, length(turn * d / radii))), on * (1.0 - smoothstep(0.65, 1.0, length(turn * o / radii))), groundHash(c + seed + 5.0));
}
// Stones of a Voronoi cell pattern, mortar between them.
vec3 groundStones(vec2 p, float cells, vec3 a, vec3 b, vec3 mortar) {
  vec2 cp = p * cells, ci = floor(cp), cf = fract(cp);
  float f1 = 8.0, f2 = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 n = vec2(float(x), float(y));
    float d = length(n + 0.15 + 0.7 * groundHash2(ci + n) - cf);
    if (d < f1) { f2 = f1; f1 = d; id = groundHash(ci + n + 3.7); } else if (d < f2) { f2 = d; }
  }
  return mix(mortar, mix(a, b, id * 0.6 + 0.2), smoothstep(0.02, 0.07, f2 - f1));
}
vec3 groundMeadow(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  vec3 c = mix(base, dark, smoothstep(0.3, 0.7, lo));
  c = mix(c, light, smoothstep(0.55, 0.85, mid) * 0.45);
  c = mix(c, light, groundFleck(p, 7.0, 0.12, 1.0) * 0.35);
  return mix(c, dark * 0.85, groundFleck(p, 9.0, 0.06, 2.0) * 0.3);
}
// The meadow strewn with fallen blossom: small clusters of petals, pink and ivory, each petal over
// its shadow. Ivory, which has no palette color of its own, is the pink lifted toward cream.
vec3 groundPetals(vec2 p, vec3 base, vec3 dark, vec3 light, vec3 pink, float lo, float mid) {
  vec3 c = groundMeadow(p, base, dark, light, lo, mid);
  // The meadow's own broad noise bends the drifts.
  float drift = smoothstep(0.62, 0.78, groundNoise(p * vec2(1.6, 2.9) + mid * 3.0));
  // Most of the meadow lies outside every drift, so the petals are looked for only inside one.
  if (drift <= 0.0) return c;
  vec3 petal = groundLeaf(p, 4.5, 0.85 * drift, 21.0, vec2(0.3, 0.19), vec2(0.0, 0.02));
  c = mix(c, dark * 0.62, petal.y * 0.5);
  vec3 ivory = vec3(pink.r, mix(pink.g, pink.r, 0.74), mix(pink.b, pink.r, 0.4));
  return mix(c, mix(pink, ivory, step(0.54, petal.z)), petal.x * 0.9);
}
vec3 groundForest(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  vec3 c = mix(base, dark, smoothstep(0.3, 0.7, lo));
  c = mix(c, light, smoothstep(0.6, 0.85, mid) * 0.35);
  c = mix(c, dark * 0.8, groundFleck(p, 8.0, 0.18, 5.0) * 0.45);
  return mix(c, light, groundFleck(p, 5.0, 0.05, 6.0) * 0.4);
}
// Dark moss under a canopy, strewn with big folded leaves over their shadows: ochre, ochre in the
// sun, ochre in shade, olive, and the moss's own green.
vec3 groundJungle(vec2 p, vec3 base, vec3 dark, vec3 light, vec3 ochre, float lo, float mid) {
  vec3 c = mix(base, mix(base, dark, 0.5), smoothstep(0.3, 0.7, lo));
  c = mix(c, light, smoothstep(0.58, 0.85, mid) * 0.35);
  c = mix(c, dark, groundFleck(p, 9.0, 0.25, 31.0) * 0.4);
  vec3 leaf = groundLeaf(p, 2.0, 0.92, 33.0, vec2(0.32, 0.14), vec2(0.03, 0.03));
  c = mix(c, dark * 0.6, leaf.y * 0.6);
  float hash = leaf.z;
  vec3 hue = hash < 0.25 ? ochre : hash < 0.45 ? ochre * 1.2 : hash < 0.6 ? mix(base, ochre, 0.4) : hash < 0.8 ? mix(base, dark, 0.35) : mix(ochre, dark, 0.35);
  return mix(c, hue * (0.9 + 0.2 * fract(hash * 7.0)), leaf.x * 0.9);
}
// Rust, which has no palette color of its own, is the base lifted toward red.
// The big leaves are rust or the light's ochre, the small ones rust or a deeper dark.
vec3 groundLitter(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  vec3 c = mix(base, dark, smoothstep(0.3, 0.7, lo));
  c = mix(c, light, smoothstep(0.6, 0.85, mid) * 0.25);
  vec3 rust = base * vec3(1.3, 0.9, 0.8);
  vec2 big = groundLeaf(p, 3.5, 0.3, 11.0);
  c = mix(c, mix(rust, light, step(0.5, big.y)), big.x * 0.8);
  vec2 small = groundLeaf(p, 5.5, 0.25, 13.0);
  return mix(c, mix(dark * 0.8, rust, step(0.55, small.y)), small.x * 0.6);
}
vec3 groundDirt(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  vec3 c = mix(base, dark, smoothstep(0.3, 0.75, groundFbm(p * 0.6 + 9.0)));
  c = mix(c, light, groundFleck(p, 9.0, 0.1, 7.0) * 0.5);
  return mix(c, dark * 0.85, groundFleck(p, 12.0, 0.06, 8.0) * 0.4);
}
// A thawed bank: dark alluvium with cool puddles of sky, and rafts of flattened straw over their
// shadows, the stalks of each raft lying roughly one way.
vec3 groundBank(vec2 p, vec3 base, vec3 dark, vec3 straw, vec3 puddle, float lo, float mid) {
  float silt = 0.6 * groundNoise(p * 0.94 + 5.0) + 0.4 * groundNoise(p * 2.9 + 11.0);
  vec3 c = mix(base, dark, smoothstep(0.3, 0.75, silt) * 0.8);
  c = mix(c, dark * 0.8, groundFleck(p, 11.0, 0.14, 41.0) * 0.45);
  float wet = smoothstep(0.64, 0.76, silt);
  c = mix(c, puddle * (0.92 + 0.16 * groundNoise(p * vec2(1.2, 5.0) + 43.0)), wet);
  float raft = smoothstep(0.42, 0.62, groundNoise(p * 1.4 + 51.0)) * (1.0 - wet);
  if (raft <= 0.0) return c;
  vec3 stalk = groundStalk(p, 4.5, 0.85 * raft, 59.0, vec2(0.0, 0.016));
  c = mix(c, dark * 0.5, stalk.y * 0.6);
  vec3 hue = stalk.z < 0.34 ? straw : stalk.z < 0.67 ? straw * vec3(0.8, 0.95, 0.8) : straw * vec3(0.63, 0.76, 0.64);
  return mix(c, hue, stalk.x * 0.9);
}
// Meltwater: broad slow pools and drift bands, and short glints of the sky lying in little stacks,
// all drawn out along the world's x, as if the thaw ran east.
vec3 groundWater(vec2 p, vec3 base, vec3 dark, vec3 light, vec3 glint, float lo, float mid) {
  float pool = 0.45 * groundNoise(p * vec2(0.5, 0.69) + 3.0) + 0.55 * groundNoise(p * vec2(0.81, 1.63) + 9.0);
  float drift = groundNoise(p * vec2(0.875, 4.8) + 17.0);
  float ripple = groundNoise(p * vec2(1.75, 10.75) + 23.0);
  vec3 c = mix(dark, base, smoothstep(0.2, 0.7, pool));
  c = mix(c, dark * 0.85, smoothstep(0.55, 0.2, drift) * 0.5);
  c = mix(c, light, smoothstep(0.5, 0.9, 0.55 * drift + 0.45 * ripple) * 0.8);
  // A stack of two to five glints in some cells of a grid 1.2 m along x and 0.5 m across.
  vec2 q = p * vec2(0.83, 2.0);
  vec2 ci = floor(q), cf = fract(q);
  vec2 jitter = groundHash2(ci + vec2(61.0, 7.0));
  float lines = 2.0 + floor(groundHash(ci + vec2(63.0, 3.0)) * 4.0);
  float across = (cf.y - 0.2 - 0.3 * jitter.y) / 0.1;
  float line = clamp(floor(across + 0.5), 0.0, lines - 1.0);
  float reach = 0.12 + 0.2 * groundHash(ci + vec2(line, 65.0));
  float along = (cf.x - 0.5 - (jitter.x - 0.5) * 0.4 - (groundHash(ci + vec2(line, 69.0)) - 0.5) * 0.2) / reach;
  float shine = step(0.62 - 0.2 * drift, groundHash(ci + vec2(67.0, 13.0))) * (1.0 - smoothstep(0.15, 0.32, abs(across - line))) * (1.0 - smoothstep(0.6, 1.0, abs(along)));
  return mix(c, glint, shine * (0.3 + 0.35 * groundHash(ci + vec2(line, 71.0))));
}
vec3 groundCobble(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  return groundStones(p, 2.4, base, light, dark) * (0.92 + 0.16 * lo);
}
vec3 groundFlagstone(vec2 p, vec3 base, vec3 dark, vec3 light, float lo, float mid) {
  return groundStones(p, 1.1, base, light, dark) * (0.9 + 0.2 * mid);
}
vec3 groundPlanks(vec2 p, vec3 base, vec3 dark, vec3 seam, float lo, float mid) {
  float row = floor(p.y / 0.24);
  float offset = groundHash(vec2(row, 3.0)) * 2.0;
  float segment = floor((p.x + offset) / 1.5);
  vec2 f = vec2(fract((p.x + offset) / 1.5), fract(p.y / 0.24));
  float edge = max(1.0 - smoothstep(0.0, 0.05, f.y), 1.0 - smoothstep(0.0, 0.01, f.x));
  vec3 wood = mix(base, dark, groundHash(vec2(row, segment) + 0.5)) * (0.9 + 0.2 * groundFbm(vec2(p.x * 0.7, row * 3.1)));
  wood *= 0.94 + 0.06 * sin(p.x * 38.0 + groundFbm(p * 3.0) * 6.0);
  return mix(wood, seam, edge * 0.6);
}
// Wax comb: staggered six-sided cells, pale rims round darker wells lit from one side, and broad
// flows that soften and bury some rims, darker where they run deepest.
vec3 groundComb(vec2 p, vec3 base, vec3 dark, vec3 light, vec3 honey, float lo, float mid) {
  vec2 q = p * vec2(1.72, 1.98) + (vec2(groundNoise(p * 0.5 + 81.0), groundNoise(p * 0.56 + 83.0)) - 0.5) * 0.24;
  float nearest = 2.0, tone = 0.0, slope = 0.0;
  for (int parity = 0; parity < 2; parity++) {
    float shift = float(parity);
    float row = floor((q.y - shift) * 0.5 + 0.5) * 2.0 + shift;
    float column = floor(q.x - 0.5 * shift + 0.5);
    vec2 d = vec2(q.x - column - 0.5 * shift, q.y - row);
    float hex = max(2.0 * abs(d.x), abs(d.x) + 1.5 * abs(d.y));
    if (hex < nearest) { nearest = hex; tone = groundHash(vec2(column, row) + 85.0) - 0.5; slope = d.x + d.y; }
  }
  float depth = clamp(0.63 + (groundFbm(p * 0.875 + 87.0) - 0.5) * 1.2 + tone * 0.26, 0.13, 1.0);
  float rim = exp(-pow((nearest - 0.93) / 0.096, 2.0));
  float well = exp(-pow((nearest - 0.74) / 0.12, 2.0));
  vec3 c = mix(honey, base, smoothstep(0.2, 0.6, depth)) * (0.94 + 0.12 * groundNoise(p * 2.3 + 89.0));
  c = mix(c, dark, clamp(well * (0.6 - 1.2 * slope), 0.0, 1.0) * depth * 0.7);
  return mix(c, light, rim * depth) * (1.0 + tone * 0.3 * depth);
}
`;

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

const PATTERN_FUNCTIONS: Readonly<Record<GroundPattern, string>> = {
  meadow: 'groundMeadow',
  petals: 'groundPetals',
  forest: 'groundForest',
  jungle: 'groundJungle',
  litter: 'groundLitter',
  dirt: 'groundDirt',
  bank: 'groundBank',
  water: 'groundWater',
  cobble: 'groundCobble',
  flagstone: 'groundFlagstone',
  planks: 'groundPlanks',
  comb: 'groundComb',
};
/** The patterns whose color function takes the accent. */
const ACCENTED: ReadonlySet<GroundPattern> = new Set(['petals', 'jungle', 'bank', 'water', 'comb']);

/** The cache key of the program drawing a ground whose channels carry these materials: one program for each set a field carries. */
export function groundProgramKey(materials: readonly GroundMaterialId[]): string {
  return `somnio-ground:${materials.join(',')}`;
}

/** The palette of each channel carrying these materials, in channel order, four sRGB hex colors a channel. */
export function groundPalette(materials: readonly GroundMaterialId[]): number[] {
  return materials.flatMap((id) => GROUND_RECIPES[id].palette);
}

/**
 * The fragment color of a ground whose channels carry `materials`. The two weight textures are read
 * at a lookup wobbled only where the borders texture says the wobble can change what it reads, since
 * the wobble's two fbm cost about a tenth of an outdoor frame. The weights are renormalized, and each
 * channel with weight is drawn by its material's recipe in its palette (`groundPalette`).
 * `vGroundPosition` is the world position. Only the channels' recipes are drawn, so a ground costs
 * what its own materials cost, however many the world holds.
 */
export function groundFragmentChunks(materials: readonly GroundMaterialId[]): { declarations: string; color: string } {
  const terms = materials.map((id, channel) => {
    const { pattern } = GROUND_RECIPES[id];
    const weight = `groundWeights${Math.floor(channel / 4)}.${'rgba'[channel % 4]}`;
    const colors = Array.from({ length: ACCENTED.has(pattern) ? 4 : 3 }, (_, color) => `uGroundPalette[${channel * 4 + color}]`).join(', ');
    return `if (${weight} > 0.002) groundColor += ${weight} * ${PATTERN_FUNCTIONS[pattern]}(p, ${colors}, lo, mid);`;
  });
  return {
    declarations: `varying vec3 vGroundPosition;
uniform sampler2D uGroundWeights0;
uniform sampler2D uGroundWeights1;
uniform sampler2D uGroundBorders;
uniform vec2 uGroundOrigin;
uniform vec2 uGroundSize;
uniform vec3 uGroundPalette[${Math.max(materials.length, 1) * 4}];
${GROUND_GLSL_FUNCTIONS}`,
    color: `vec2 p = vGroundPosition.xz;
vec2 lookup = (p - uGroundOrigin) / uGroundSize;
// The wobble is worked out only where it can change what the lookup reads.
if (texture2D(uGroundBorders, lookup).r > 0.0) {
  vec2 wobble = vec2(groundFbm(p * 1.7), groundFbm(p * 1.7 + 7.1)) - 0.5;
  lookup = (p + wobble * ${GROUND_LOOKUP_WOBBLE_METERS.toFixed(2)} - uGroundOrigin) / uGroundSize;
}
vec4 groundWeights0 = texture2D(uGroundWeights0, lookup);
vec4 groundWeights1 = texture2D(uGroundWeights1, lookup);
float groundTotal = dot(groundWeights0, vec4(1.0)) + dot(groundWeights1, vec4(1.0));
if (groundTotal > 0.001) { groundWeights0 /= groundTotal; groundWeights1 /= groundTotal; } else { groundWeights0 = vec4(1.0, 0.0, 0.0, 0.0); }
float lo = groundFbm(p * 0.22);
float mid = groundFbm(p * 0.9 + 3.0);
vec3 groundColor = vec3(0.0);
${terms.join('\n')}
vec4 diffuseColor = vec4(groundColor, opacity);`,
  };
}
