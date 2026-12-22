import {
  SECTOR_BORDER_BLEND_METERS,
  SECTOR_BORDER_NOISE_METERS,
  SECTOR_BORDER_SUPPORT_METERS,
  fbm,
  groundRaster,
  hashString,
  paddedRasterRect,
  rectsOverlap,
  sectorOrigin,
  sectorRect,
  smoothstep,
} from '@somnio/core';
import type { GroundRaster, Rect } from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS, markInfluence, markReach } from '@somnio/protocol';
import type { GroundMark, GroundPoint, GroundShape, SectorView } from '@somnio/protocol';
import { GROUND_MATERIAL_IDS, MAX_GROUND_MATERIALS, isGroundMaterialId, wobbleReachTexels } from './groundMaterials';
import type { GroundMaterialId } from './groundMaterials';

/**
 * A sector's painted ground as material weights: each texel's share of every floor material,
 * from the sector's background blended with its touching neighbors' and the marks painted over
 * them. Pure, so the scene can run it in a worker and a test can call it directly.
 *
 * Two touching sectors of equal texel size compute identical weights at every texel both
 * rasterize, so the seam between them cannot show. Two things make that hold. Every input that
 * paints a point (each background's raw weight, each mark, each noise value) is a function of the
 * point in space coordinates and of the input itself, whichever sector computes it. And every
 * input that can reach a sector's raster is among that sector's inputs.
 *
 * A field's channels carry only the floor materials that can paint it, at most
 * `MAX_GROUND_MATERIALS` of the longer list, so two fields may carry one material in different
 * channels. The weights agree by material, which is what the shader draws and every reader reads.
 */

/** What a sector's ground is rasterized from: the sector and the sectors touching it. */
export interface GroundFieldInputs {
  sector: SectorView;
  neighbors: readonly SectorView[];
}

export interface GroundField {
  raster: GroundRaster;
  /** The floor materials its channels carry, in channel order and in `GROUND_MATERIAL_IDS` order. */
  materials: GroundMaterialId[];
  /** RGBA bytes, row by row from the north-west texel: channels 0-3, then 4-7. */
  weights: [Uint8Array, Uint8Array];
  /**
   * A byte a texel, in the same order: how far the shader takes the floors there by comparing their
   * weights (see `groundFragmentChunks`) rather than as painted. It is 255 where the weights within the
   * shader's wobble of the texel (`wobbleReachTexels`) differ anywhere. Past that it falls to 0 over
   * `BORDER_EASE_TEXELS` on a floor of more than one material, which the two readings give different
   * shares, and is 0 at once on a floor of one, which reads the same either way.
   */
  borders: Uint8Array;
}

/** The part of a sector its ground, and its neighbors' grounds, depend on. Placements and doors do not paint. */
export function groundFieldKey(inputs: GroundFieldInputs): string {
  const part = (sector: SectorView): unknown => [sector.name, sector.kind, sectorOrigin(sector), sector.size, sector.ground];
  return JSON.stringify([part(inputs.sector), ...blendedNeighbors(inputs).map(part)]);
}

/** An interior blends with nothing, and outdoors only another outdoor sector's background blends in. */
function blendedNeighbors(inputs: GroundFieldInputs): SectorView[] {
  if (inputs.sector.kind === 'interior') return [];
  return inputs.neighbors.filter((neighbor) => neighbor.kind === 'outdoor' && neighbor.name !== inputs.sector.name).toSorted((a, b) => compare(a.name, b.name));
}

interface Background {
  rect: Rect;
  seed: number;
  material: GroundMaterialId;
}

interface PaintedMark {
  mark: GroundMark;
  /** The mark's points in space coordinates. */
  points: GroundPoint[];
  /** Its influence in space coordinates. */
  influence: Rect;
  seed: number;
  material: GroundMaterialId;
}

/** What paints a field: the backgrounds, then the marks. */
interface Paint {
  backgrounds: readonly Background[];
  marks: readonly PaintedMark[];
}

const warned = new Set<string>();

function warnOnce(message: string): void {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(message);
}

/** Weights for every texel of the sector's raster, a channel per floor material the field carries. */
export function rasterizeGround(inputs: GroundFieldInputs): GroundField {
  const raster = groundRaster(inputs.sector);
  const { texel, column, row, columns, rows } = raster;
  const count = columns * rows;
  const weights = new Float32Array(count * MAX_GROUND_MATERIALS);
  const paint = paintInputs(inputs);
  const materials = carried(paint, inputs.sector.name);
  const backgroundChannels = paint.backgrounds.map((background) => materials.indexOf(background.material));

  const raw = new Float32Array(paint.backgrounds.length);
  for (let j = 0; j < rows; j += 1) {
    const z = (row + j + 0.5) * texel;
    for (let i = 0; i < columns; i += 1) {
      const x = (column + i + 0.5) * texel;
      backgroundWeights(paint.backgrounds, backgroundChannels, paint.own, x, z, raw, weights, (j * columns + i) * MAX_GROUND_MATERIALS);
    }
  }

  for (const painted of paint.marks) {
    const painting = materials.indexOf(painted.material);
    if (painting === -1) continue;
    const from = Math.max(0, Math.floor(painted.influence.x / texel - column));
    const to = Math.min(columns, Math.ceil((painted.influence.x + painted.influence.width) / texel - column));
    const top = Math.max(0, Math.floor(painted.influence.z / texel - row));
    const bottom = Math.min(rows, Math.ceil((painted.influence.z + painted.influence.depth) / texel - row));
    for (let j = top; j < bottom; j += 1) {
      const z = (row + j + 0.5) * texel;
      for (let i = from; i < to; i += 1) {
        const x = (column + i + 0.5) * texel;
        const alpha = markAlpha(painted, x, z);
        if (alpha <= 0) continue;
        const offset = (j * columns + i) * MAX_GROUND_MATERIALS;
        for (let each = 0; each < MAX_GROUND_MATERIALS; each += 1) {
          weights[offset + each] = weights[offset + each]! * (1 - alpha) + (each === painting ? alpha : 0);
        }
      }
    }
  }

  const low = new Uint8Array(count * 4);
  const high = new Uint8Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    for (let channel = 0; channel < 4; channel += 1) {
      low[index * 4 + channel] = Math.round(weights[index * MAX_GROUND_MATERIALS + channel]! * 255);
      high[index * 4 + channel] = Math.round(weights[index * MAX_GROUND_MATERIALS + 4 + channel]! * 255);
    }
  }
  return { raster, materials, weights: [low, high], borders: groundBorders(low, high, columns, rows, wobbleReachTexels(texel)) };
}

/** How many texels a border's byte takes to run out on a floor of more than one material. */
const BORDER_EASE_TEXELS = 5;

/**
 * Marks every texel within `reach` texels, along each axis, of a texel whose weights differ from its
 * east or its south neighbor's, spread over the reach east and west and then north and south, and eases
 * the mark out past them (`GroundField.borders`). Past the raster's edge a texel reads as the edge's, as
 * the clamped texture does, so nothing differs there.
 */
function groundBorders(low: Uint8Array, high: Uint8Array, columns: number, rows: number, reach: number): Uint8Array {
  const differs = (a: number, b: number): boolean => {
    for (let channel = 0; channel < 4; channel += 1) {
      if (low[a * 4 + channel] !== low[b * 4 + channel] || high[a * 4 + channel] !== high[b * 4 + channel]) return true;
    }
    return false;
  };
  const steps = new Uint8Array(columns * rows);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < columns; i += 1) {
      const index = j * columns + i;
      steps[index] = (i + 1 < columns && differs(index, index + 1)) || (j + 1 < rows && differs(index, index + columns)) ? 1 : 0;
    }
  }
  const across = spread(steps, reach, rows, columns, columns, 1);
  const borders = spread(across, reach, columns, rows, 1, columns);
  for (let index = 0; index < borders.length; index += 1) borders[index] = borders[index]! * 255;
  const mixed = (index: number): boolean => {
    let materials = 0;
    for (let channel = 0; channel < 4; channel += 1) materials += (low[index * 4 + channel] === 0 ? 0 : 1) + (high[index * 4 + channel] === 0 ? 0 : 1);
    return materials > 1;
  };
  easeOut(borders, mixed, columns);
  return borders;
}

/** Runs the marks out over `BORDER_EASE_TEXELS` more texels where `mixed` lets them, a step fainter with each, from one to the four beside it. */
function easeOut(borders: Uint8Array, mixed: (index: number) => boolean, columns: number): void {
  let edge: number[] = [];
  for (let index = 0; index < borders.length; index += 1) if (borders[index] !== 0) edge.push(index);
  for (let step = 1; step <= BORDER_EASE_TEXELS; step += 1) {
    const faded = Math.round(255 * (1 - step / (BORDER_EASE_TEXELS + 1)));
    const next: number[] = [];
    const reach = (index: number): void => {
      if (borders[index] !== 0 || !mixed(index)) return;
      borders[index] = faded;
      next.push(index);
    };
    for (const index of edge) {
      const column = index % columns;
      if (column > 0) reach(index - 1);
      if (column + 1 < columns) reach(index + 1);
      if (index >= columns) reach(index - columns);
      if (index + columns < borders.length) reach(index + columns);
    }
    edge = next;
  }
}

/** Marks each texel with a mark within `reach` of it along its line: `lines` lines, `lineStride` apart, of `length` texels `stride` apart. */
function spread(marks: Uint8Array, reach: number, lines: number, length: number, lineStride: number, stride: number): Uint8Array {
  const spreadMarks = new Uint8Array(marks.length);
  for (let line = 0; line < lines; line += 1) {
    const start = line * lineStride;
    for (let at = 0; at < length; at += 1) {
      for (let from = Math.max(0, at - reach); from <= Math.min(length - 1, at + reach); from += 1) {
        if (marks[start + from * stride] === 0) continue;
        spreadMarks[start + at * stride] = 1;
        break;
      }
    }
  }
  return spreadMarks;
}

/** The floor materials the sector's field carries in its channels, as `rasterizeGround` gives them, read without rasterizing. */
export function groundFieldChannels(inputs: GroundFieldInputs): GroundMaterialId[] {
  return carried(paintInputs(inputs), inputs.sector.name);
}

/**
 * The materials of the inputs, at most `MAX_GROUND_MATERIALS` of them in `GROUND_MATERIAL_IDS`
 * order. The backgrounds' are kept first, then the marks' in the order they first paint, so a field
 * past its channels drops the marks' that come last.
 */
function carried(paint: Paint, sectorName: string): GroundMaterialId[] {
  const used = usedMaterials(paint);
  if (used.length > MAX_GROUND_MATERIALS) {
    warnOnce(
      `the ground of ${sectorName} takes ${used.length} floor materials, past ${MAX_GROUND_MATERIALS}; leaving the marks of ${used.slice(MAX_GROUND_MATERIALS).join(', ')} unpainted`,
    );
  }
  const kept = used.slice(0, MAX_GROUND_MATERIALS);
  return GROUND_MATERIAL_IDS.filter((id) => kept.includes(id));
}

/**
 * Every floor material that can paint the sector's field, however many, in `GROUND_MATERIAL_IDS`
 * order. More than `MAX_GROUND_MATERIALS` is an authoring error the editor reports, since the field
 * then leaves unpainted the marks of the materials that first paint last (`carried`).
 */
export function groundFieldMaterials(inputs: GroundFieldInputs): GroundMaterialId[] {
  const used = usedMaterials(paintInputs(inputs));
  return GROUND_MATERIAL_IDS.filter((id) => used.includes(id));
}

/** Each material the backgrounds and the marks paint with, once, in the order they first do, the backgrounds' first. */
function usedMaterials(paint: Paint): GroundMaterialId[] {
  return [...new Set([...paint.backgrounds, ...paint.marks].map((input) => input.material))];
}

/**
 * The material weights at one point of a sector's field as rasterized, bilinear between texel
 * centers, as the shader reads them, in `GROUND_MATERIAL_IDS` order whatever channels the field
 * carries them in. Clamped to the raster's edge.
 */
export function sampleGroundField(field: GroundField, x: number, z: number): number[] {
  const { texel, column, row, columns, rows } = field.raster;
  const fx = Math.min(Math.max(x / texel - column - 0.5, 0), columns - 1);
  const fz = Math.min(Math.max(z / texel - row - 0.5, 0), rows - 1);
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const right = Math.min(i + 1, columns - 1);
  const below = Math.min(j + 1, rows - 1);
  const u = fx - i;
  const v = fz - j;
  const at = (ci: number, cj: number, channel: number): number => field.weights[channel < 4 ? 0 : 1][(cj * columns + ci) * 4 + (channel % 4)]! / 255;
  const weights = GROUND_MATERIAL_IDS.map(() => 0);
  field.materials.forEach((material, channel) => {
    const top = at(i, j, channel) * (1 - u) + at(right, j, channel) * u;
    const bottom = at(i, below, channel) * (1 - u) + at(right, below, channel) * u;
    weights[GROUND_MATERIAL_IDS.indexOf(material)] = top * (1 - v) + bottom * v;
  });
  return weights;
}

/**
 * Every input that can paint the sector's raster, in the one paint order both sides of a border
 * share: the sector's and its blended neighbors' backgrounds, and every mark of theirs whose
 * influence reaches the raster, by sector name and then array index.
 */
function paintInputs(inputs: GroundFieldInputs): { backgrounds: Background[]; own: number; marks: PaintedMark[] } {
  const padded = paddedRasterRect(inputs.sector);
  // In name order, so both sides of a border sum the same raw weights in the same order.
  const sectors = [inputs.sector, ...blendedNeighbors(inputs)].toSorted((a, b) => compare(a.name, b.name));
  const own = sectors.indexOf(inputs.sector);
  const backgrounds = sectors.map((sector): Background => {
    const id = sector.ground.backgroundMaterialId;
    if (!isGroundMaterialId(id)) warnOnce(`floor material "${id}" has no recipe; drawing ${GROUND_MATERIAL_IDS[0]} instead`);
    return { rect: sectorRect(sector), seed: hashString(sector.name), material: isGroundMaterialId(id) ? id : GROUND_MATERIAL_IDS[0] };
  });
  const marks: PaintedMark[] = [];
  for (const sector of sectors) {
    const origin = sectorOrigin(sector);
    for (const mark of sector.ground.marks) {
      const local = markInfluence(mark.shape);
      const influence = { x: origin.x + local.x, z: origin.z + local.z, width: local.width, depth: local.depth };
      if (!rectsOverlap(influence, padded)) continue;
      const material = mark.materialId;
      if (!isGroundMaterialId(material)) {
        warnOnce(`floor material "${material}" has no recipe; leaving its marks unpainted`);
        continue;
      }
      const points = mark.shape.points.map((point) => ({ x: origin.x + point.x, z: origin.z + point.z }));
      marks.push({ mark, points, influence, seed: hashString(`${sector.name}/${mark.id}`), material });
    }
  }
  return { backgrounds, own, marks };
}

/** Each background's raw weight at the point, normalized into its material's channel (`channels`, by background); the sector's own background where none reaches. */
function backgroundWeights(
  backgrounds: readonly Background[],
  channels: readonly number[],
  own: number,
  x: number,
  z: number,
  raw: Float32Array,
  weights: Float32Array,
  offset: number,
): void {
  let total = 0;
  backgrounds.forEach((background, index) => {
    raw[index] = backgroundRawWeight(background, x, z);
    total += raw[index];
  });
  if (total === 0) {
    weights[offset + channels[own]!] = 1;
    return;
  }
  channels.forEach((channel, index) => {
    weights[offset + channel] = weights[offset + channel]! + raw[index]! / total;
  });
}

/**
 * A smoothstep across `SECTOR_BORDER_BLEND_METERS`, from half of it outside the rect to half of
 * it inside, of the distance to the rect broken by low-frequency noise keyed to the sector.
 */
function backgroundRawWeight(background: Background, x: number, z: number): number {
  const distance = signedRectDistance(background.rect, x, z);
  if (distance >= SECTOR_BORDER_SUPPORT_METERS) return 0;
  if (distance <= -SECTOR_BORDER_SUPPORT_METERS) return 1;
  const noise =
    (0.75 * (fbm(x * 0.22, z * 0.22, background.seed) - 0.5) + 0.25 * (fbm(x * 0.8, z * 0.8, background.seed + 1) - 0.5)) * 2 * SECTOR_BORDER_NOISE_METERS;
  const half = SECTOR_BORDER_BLEND_METERS / 2;
  return smoothstep(-half, half, -(distance + noise));
}

/**
 * How much of the mark's material the point takes: its opacity inside, nothing outside, and a
 * fade `markFeatherMeters` wide centered on the edge, which noise keyed to the mark breaks up.
 */
function markAlpha(painted: PaintedMark, x: number, z: number): number {
  const distance = shapeDistance(painted.mark.shape, x, z, painted.points);
  const reach = markReach();
  if (distance >= reach) return 0;
  if (distance <= -reach) return painted.mark.opacity;
  const noise =
    (0.72 * (fbm(x * 0.7, z * 0.7, painted.seed) - 0.5) + 0.28 * (fbm(x * 2.6, z * 2.6, painted.seed + 1) - 0.5)) *
    2 *
    SOMNIO_PROTOCOL_CONSTANTS.markEdgeNoiseMeters;
  const half = SOMNIO_PROTOCOL_CONSTANTS.markFeatherMeters / 2;
  return painted.mark.opacity * (1 - smoothstep(-half, half, distance + noise));
}

/**
 * Signed distance from the point to a mark shape's edge, negative inside. `points` are the shape's
 * points wherever the point is measured, its own sector-relative ones by default.
 */
export function shapeDistance(shape: GroundShape, x: number, z: number, points: readonly GroundPoint[] = shape.points): number {
  if (shape.kind === 'stroke') {
    if (points.length === 1) return Math.hypot(x - points[0]!.x, z - points[0]!.z) - shape.radius;
    let nearest = Number.POSITIVE_INFINITY;
    for (let index = 0; index + 1 < points.length; index += 1) nearest = Math.min(nearest, segmentDistance(x, z, points[index]!, points[index + 1]!));
    return nearest - shape.radius;
  }
  let nearest = Number.POSITIVE_INFINITY;
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const a = points[previous]!;
    const b = points[index]!;
    nearest = Math.min(nearest, segmentDistance(x, z, a, b));
    if (b.z > z !== a.z > z && x < ((a.x - b.x) * (z - b.z)) / (a.z - b.z) + b.x) inside = !inside;
  }
  return inside ? -nearest : nearest;
}

function segmentDistance(x: number, z: number, a: GroundPoint, b: GroundPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  const along = lengthSquared === 0 ? 0 : Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / lengthSquared));
  return Math.hypot(x - (a.x + along * dx), z - (a.z + along * dz));
}

/** Distance from the point to the rect, negative inside: there, minus the distance to the nearest edge. */
function signedRectDistance(rect: Rect, x: number, z: number): number {
  const dx = Math.max(rect.x - x, x - (rect.x + rect.width));
  const dz = Math.max(rect.z - z, z - (rect.z + rect.depth));
  if (dx <= 0 && dz <= 0) return Math.max(dx, dz);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0));
}

/** Code-unit order, the same on every machine, unlike `localeCompare`. */
function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
