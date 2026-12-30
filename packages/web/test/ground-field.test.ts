import { describe, expect, it, vi } from 'vitest';
import { GROUND_GUTTER_TEXELS, OUTDOOR_SPACE_ID, groundRaster, neighborSectors, sectorRect, sectorView } from '@somnio/core';
import { markPointBounds } from '@somnio/protocol';
import type { GroundMark, SectorView } from '@somnio/protocol';
import { offsetDirection } from '@/scene/cameraRig';
import { sunState } from '@/scene/dayNightSun';
import { groundFieldMaterials, groundFieldSea, rasterizeGround, sampleGroundField } from '@/scene/groundField';
import type { GroundField } from '@/scene/groundField';
import {
  FLOOR_MATERIAL_IDS,
  GROUND_MATERIAL_IDS,
  GROUND_RECIPES,
  MAX_GROUND_MATERIALS,
  TURF_FLOORS,
  groundFragmentChunks,
  groundPalette,
  isFloorMaterialId,
  waterFlow,
  wobbleReachTexels,
} from '@/scene/groundMaterials';
import type { GroundMaterialId } from '@/scene/groundMaterials';
import { LANDS } from '../../core/scripts/compose/rules.ts';
import { loadSectorFixtures } from '../../core/test/support/sectorFixture.ts';
import { interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { luminance } from './helpers/groundLight';

/**
 * The painted ground's weights, which are pure: a field is a function of a sector and the sectors
 * touching it. Two touching sectors must compute identical weights wherever both rasterize, so the
 * seam between them cannot show.
 */

const index = (id: GroundMaterialId): number => GROUND_MATERIAL_IDS.indexOf(id);
const GRASS = index('grass-meadow');
const FOREST = index('forest-floor');
const DIRT = index('dirt-path');
const COBBLE = index('cobble-town');

function land(
  name: string,
  origin: { x: number; z: number },
  size: { width: number; depth: number },
  background: string,
  marks: GroundMark[] = [],
): SectorView {
  return outdoorSector(name, origin, { size, ground: { backgroundMaterialId: background, marks } });
}

function field(sector: SectorView, neighbors: SectorView[] = []): GroundField {
  return rasterizeGround({ sector, neighbors });
}

/** The bytes of the texel at a global grid index by the material each weighs, those it carries none of left out, or `undefined` outside the field. */
function texel(of: GroundField, column: number, row: number): Partial<Record<GroundMaterialId, number>> | undefined {
  const i = column - of.raster.column;
  const j = row - of.raster.row;
  if (i < 0 || j < 0 || i >= of.raster.columns || j >= of.raster.rows) return undefined;
  const at = (j * of.raster.columns + i) * 4;
  const bytes = [...of.weights[0].subarray(at, at + 4), ...of.weights[1].subarray(at, at + 4)];
  return Object.fromEntries(of.materials.flatMap((material, channel) => (bytes[channel] === 0 ? [] : [[material, bytes[channel]]])));
}

/** Every texel two fields both rasterize, and whether each pair is equal. */
function sharedTexels(a: GroundField, b: GroundField): { count: number; differing: number } {
  let count = 0;
  let differing = 0;
  for (let row = Math.max(a.raster.row, b.raster.row); row < Math.min(a.raster.row + a.raster.rows, b.raster.row + b.raster.rows); row += 1) {
    for (
      let column = Math.max(a.raster.column, b.raster.column);
      column < Math.min(a.raster.column + a.raster.columns, b.raster.column + b.raster.columns);
      column += 1
    ) {
      count += 1;
      if (JSON.stringify(texel(a, column, row)) !== JSON.stringify(texel(b, column, row))) differing += 1;
    }
  }
  return { count, differing };
}

function mark(id: string, materialId: string, shape: GroundMark['shape'], opacity = 1): GroundMark {
  return { id, materialId, opacity, shape };
}

const square = (x: number, z: number, side: number): GroundMark['shape'] => ({
  kind: 'polygon',
  points: [
    { x, z },
    { x: x + side, z },
    { x: x + side, z: z + side },
    { x, z: z + side },
  ],
});

describe('a mark', () => {
  it('paints its material whole deep inside, nothing past its feather and noise, and a blend at its edge', () => {
    const plaza = field(land('Town', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [mark('plaza', 'cobble-town', square(5, 5, 10))]));
    expect(sampleGroundField(plaza, 10, 10)[COBBLE]).toBeCloseTo(1, 2);
    expect(sampleGroundField(plaza, 5 - 0.7, 10)[COBBLE]).toBe(0);
    const edge = Array.from({ length: 40 }, (_, index) => sampleGroundField(plaza, 5, 5.5 + index * 0.25)[COBBLE]!);
    expect(Math.min(...edge)).toBeGreaterThan(0);
    expect(Math.max(...edge)).toBeLessThan(1);
  });

  it('is skipped for a material with no recipe, and a background with none draws the first recipe', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unknown = field(land('Town', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'lava', [mark('m', 'moss', square(5, 5, 10))]));
    const weights = sampleGroundField(unknown, 10, 10);
    expect(weights[0]).toBeCloseTo(1, 2);
    expect(weights.slice(1).every((weight) => weight === 0)).toBe(true);
  });

  /** A road clamped at the border still meets its continuation there at full weight. */
  it('reaches full weight 0.15 m past the border as a 3.2 m road clamped to its bound', () => {
    const size = { width: 20, depth: 20 };
    const bounds = markPointBounds(size, { kind: 'stroke', radius: 1.6 })!;
    const road = mark('road', 'dirt-path', {
      kind: 'stroke',
      radius: 1.6,
      points: [
        { x: 5, z: 10 },
        { x: bounds.x + bounds.width, z: 10 },
      ],
    });
    const west = land('West', { x: 0, z: 0 }, size, 'grass-meadow', [road]);
    const east = land('East', { x: 20, z: 0 }, size, 'grass-meadow');
    expect(sampleGroundField(field(east, [west]), 20.15, 10)[DIRT]).toBeCloseTo(1, 2);
  });
});

/** The shader wobbles its lookup, and compares the weights it reads by height, only as far as a texel's borders byte says. */
describe('the borders', () => {
  const plaza = field(land('Town', { x: 0, z: 0 }, { width: 12, depth: 12 }, 'grass-meadow', [mark('plaza', 'cobble-town', square(3, 3, 6))]));
  const { columns, rows, texel: meters, column, row } = plaza.raster;
  /** Whether two texels, by their place in the raster, hold the same weights in every channel. */
  const same = (i: number, j: number, otherI: number, otherJ: number): boolean =>
    plaza.weights.every((bytes) =>
      [0, 1, 2, 3].every((channel) => bytes[(j * columns + i) * 4 + channel] === bytes[(otherJ * columns + otherI) * 4 + channel]),
    );
  const borderAt = (x: number, z: number): number => plaza.borders[Math.floor(z / meters - row) * columns + Math.floor(x / meters - column)]!;

  it('leave unmarked only texels whose weights hold as far as a wobbled lookup reads', () => {
    const reach = wobbleReachTexels(meters);
    const misread: string[] = [];
    for (let j = 0; j < rows; j += 1) {
      for (let i = 0; i < columns; i += 1) {
        if (plaza.borders[j * columns + i] !== 0) continue;
        for (let dj = -reach; dj <= reach; dj += 1) {
          for (let di = -reach; di <= reach; di += 1) {
            if (!same(i, j, Math.min(Math.max(i + di, 0), columns - 1), Math.min(Math.max(j + dj, 0), rows - 1))) misread.push(`${i}, ${j}`);
          }
        }
      }
    }
    expect(misread).toEqual([]);
  });

  it("mark the plaza's edge, and leave its middle and the grass away from it unmarked", () => {
    expect(borderAt(3, 6)).toBe(255);
    expect(borderAt(6, 6)).toBe(0);
    expect(borderAt(0.5, 0.5)).toBe(0);
  });

  /** The two readings give a floor painted in part different shares, so a byte that ended at once would draw a line round it. */
  it('ease out over a patch painted at half its opacity, and never over a floor of one material', () => {
    const patch: GroundMark['shape'] = { kind: 'stroke', radius: 1.3, points: [{ x: 6, z: 6 }] };
    const worn = field(land('Meadow', { x: 0, z: 0 }, { width: 12, depth: 12 }, 'grass-meadow', [mark('worn', 'dirt-path', patch, 0.5)]));
    const middle = Math.floor(6 / worn.raster.texel);
    const inward = Array.from({ length: middle - Math.floor(4.5 / worn.raster.texel) + 1 }, (_, step) => {
      const at = (middle - worn.raster.row) * worn.raster.columns + Math.floor(4.5 / worn.raster.texel) + step - worn.raster.column;
      return worn.borders[at]!;
    });
    expect(inward.filter((byte, step) => byte !== inward[step - 1])).toEqual([255, 213, 170, 128, 85, 42, 0]);
    const easedOverOne = [...worn.borders.keys()].filter((at) => {
      const eased = worn.borders[at] !== 0 && worn.borders[at] !== 255;
      return eased && worn.weights[0].subarray(at * 4, at * 4 + 4).includes(255);
    });
    expect(easedOverOne).toEqual([]);
  });
});

describe('the border between two outdoor sectors', () => {
  const west = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow');
  const east = land('East', { x: 20, z: 0 }, { width: 20, depth: 20 }, 'forest-floor');
  const westField = field(west, [east]);
  const eastField = field(east, [west]);
  const along = Array.from({ length: 81 }, (_, index) => index * 0.25);

  it('blends the two backgrounds evenly on the border line, in patches', () => {
    const onLine = along.map((z) => sampleGroundField(westField, 20, z));
    const mean = (index: number): number => onLine.reduce((sum, weights) => sum + weights[index]!, 0) / onLine.length;
    expect(mean(GRASS)).toBeGreaterThan(0.35);
    expect(mean(GRASS)).toBeLessThan(0.65);
    expect(mean(FOREST)).toBeGreaterThan(0.35);
    expect(mean(FOREST)).toBeLessThan(0.65);
    expect(new Set(onLine.map((weights) => weights[GRASS]!.toFixed(3))).size).toBeGreaterThan(1);
  });

  it('keeps each background pure 4 m or more from the border', () => {
    for (const z of along) {
      expect(sampleGroundField(westField, 16, z)[GRASS]).toBe(1);
      expect(sampleGroundField(eastField, 24, z)[FOREST]).toBe(1);
    }
  });

  it("computes in each sector's gutter exactly the neighbor's own texels", () => {
    const shared = sharedTexels(westField, eastField);
    expect(shared.count).toBeGreaterThan(0);
    expect(shared.differing).toBe(0);
  });

  /** The shader wobbles its lookup at most 0.09 m an axis; both textures read alike for every lookup within twice that of the border. */
  it('reads the same weights from either texture for a lookup wobbled across the border', () => {
    for (const z of along) {
      for (const x of [19.82, 19.9, 20, 20.1, 20.18]) {
        const fromWest = sampleGroundField(westField, x, z);
        const fromEast = sampleGroundField(eastField, x, z);
        fromWest.forEach((weight, index) => expect(weight).toBeCloseTo(fromEast[index]!, 9));
      }
    }
  });

  it('resolves overlapping opaque marks of the two sectors to the same material on both sides, whichever is drawn first', () => {
    const westPaint = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [mark('plaza', 'cobble-town', square(18.6, 8, 2.2))]);
    const eastPaint = land('East', { x: 20, z: 0 }, { width: 20, depth: 20 }, 'forest-floor', [mark('path', 'dirt-path', square(-0.8, 8.5, 2.2))]);
    const fromWest = field(westPaint, [eastPaint]);
    const fromEast = field(eastPaint, [westPaint]);
    expect(sharedTexels(fromWest, fromEast).differing).toBe(0);
    // Paint order is sector name then index: East's path is painted before West's plaza, which wins.
    expect(sampleGroundField(fromEast, 20.05, 9.5)[COBBLE]).toBeCloseTo(1, 2);
  });

  it("raises the neighbor's dirt where a road of one sector reaches across", () => {
    const road = mark('road', 'dirt-path', { kind: 'stroke', radius: 0.5, points: [{ x: 19.5, z: 10 }] });
    const painted = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [road]);
    expect(sampleGroundField(field(east, [painted]), 20.2, 10)[DIRT]).toBeGreaterThan(0);
    expect(sampleGroundField(field(east, [west]), 20.2, 10)[DIRT]).toBe(0);
  });

  it("selects a mark whose noise-widened edge reaches into the neighbor's raster, and leaves out one that stops short", () => {
    const padded = groundRaster(east).column * groundRaster(east).texel;
    // Radius plus half the feather stops short of the padded raster; the edge noise reaches 0.375 m further.
    const reaching = mark('reaching', 'dirt-path', { kind: 'stroke', radius: 0.5, points: [{ x: padded - 0.5 - 0.3 - 0.1, z: 10 }] });
    const short = mark('short', 'dirt-path', { kind: 'stroke', radius: 0.5, points: [{ x: padded - 0.5 - 0.675 - 0.01, z: 10 }] });
    for (const candidate of [reaching, short]) {
      const painted = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [candidate]);
      expect(sharedTexels(field(painted, [east]), field(east, [painted])).differing).toBe(0);
    }
    const shortPainted = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [short]);
    expect(sharedTexels(field(east, [shortPainted]), field(east, [west])).differing).toBe(0);
  });

  /** The neighbor picks its marks against its padded raster, gutter included, not against its bare rect. */
  it("paints a mark ending just short of the border into the neighbor's gutter as its own sector does", () => {
    const strip = mark('strip', 'dirt-path', {
      kind: 'polygon',
      points: [
        { x: 10, z: 1 },
        { x: 19.32, z: 1 },
        { x: 19.32, z: 19 },
        { x: 10, z: 19 },
      ],
    });
    const painted = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [strip]);
    const theirs = field(east, [painted]);
    const gutter = Array.from({ length: Math.round(20 / theirs.raster.texel) - theirs.raster.column }, (_, index) => theirs.raster.column + index);
    const rows = Array.from({ length: Math.round(18 / theirs.raster.texel) }, (_, index) => Math.round(1 / theirs.raster.texel) + index);
    expect(Math.max(...rows.flatMap((row) => gutter.map((column) => texel(theirs, column, row)!['dirt-path'] ?? 0)))).toBeGreaterThan(0);
    expect(sharedTexels(field(painted, [east]), theirs).differing).toBe(0);
  });
});

describe("a field's channels", () => {
  it('carry only the materials that can paint it, in the one order', () => {
    expect(field(land('Meadow', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow')).materials).toEqual(['grass-meadow']);
    const banked = land('River', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'petal-meadow', [
      mark('bank', 'wet-bank', square(2, 2, 6)),
      mark('water', 'meltwater', square(3, 3, 4)),
    ]);
    expect(field(banked).materials).toEqual(['petal-meadow', 'meltwater', 'wet-bank']);
  });

  /** West carries the petals' meadow in its third channel and East in its second, and their shared texels still weigh it alike. */
  it('agree with a neighbor carrying the same materials in other channels, material by material', () => {
    const west = land('West', { x: 0, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow', [
      mark('wood', 'forest-floor', square(2, 2, 4)),
      mark('comb', 'honeycomb-wax', square(2, 12, 4)),
    ]);
    const east = land('East', { x: 20, z: 0 }, { width: 20, depth: 20 }, 'petal-meadow');
    const fromWest = field(west, [east]);
    const fromEast = field(east, [west]);
    expect(fromWest.materials.indexOf('petal-meadow')).not.toBe(fromEast.materials.indexOf('petal-meadow'));
    const shared = sharedTexels(fromWest, fromEast);
    expect(shared.count).toBeGreaterThan(0);
    expect(shared.differing).toBe(0);
  });

  it('hold the backgrounds and the first marks past eight materials, and leave the last marks unpainted', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const others = FLOOR_MATERIAL_IDS.filter((id) => id !== 'grass-meadow' && id !== 'forest-floor').slice(0, 10);
    const crowded = land(
      'Crowded',
      { x: 0, z: 0 },
      { width: 40, depth: 20 },
      'grass-meadow',
      others.map((id, at) => mark(id, id, square(1 + at * 3.6, 8, 3))),
    );
    const beside = land('Beside', { x: 40, z: 0 }, { width: 20, depth: 20 }, 'forest-floor');
    expect(groundFieldMaterials({ sector: crowded, neighbors: [beside] })).toHaveLength(others.length + 2);
    const painted = field(crowded, [beside]);
    expect(painted.materials).toHaveLength(MAX_GROUND_MATERIALS);
    expect(painted.materials).toEqual(expect.arrayContaining(['grass-meadow', 'forest-floor', ...others.slice(0, MAX_GROUND_MATERIALS - 2)]));
    const last = others.at(-1)!;
    expect(sampleGroundField(painted, 2.5 + (others.length - 1) * 3.6, 9.5)[index(last)]).toBe(0);
    expect(sampleGroundField(painted, 2.5, 9.5)[index(others[0]!)]).toBeCloseTo(1, 2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Crowded'));
  });
});

describe('the sea', () => {
  const size = { width: 20, depth: 20 };
  /** A sea south of a line from `west` to `east`, painted out past the sector's sides and its south edge. */
  const sea = (west: number, east: number): GroundMark =>
    mark('sea', 'sea', {
      kind: 'polygon',
      points: [
        { x: -0.8, z: west },
        { x: 20.8, z: east },
        { x: 20.8, z: 20.8 },
        { x: -0.8, z: 20.8 },
      ],
    });

  it('takes no channel, leaves the floors under it painted, and takes all of the ground past its line', () => {
    const coast = field(land('Coast', { x: 0, z: 0 }, size, 'pale-sand', [mark('wet', 'wet-sand', square(-0.8, 8, 12)), sea(12, 12)]));
    expect(coast.materials).toEqual(['pale-sand', 'wet-sand']);
    expect(texel(coast, 50, 175)).toEqual({ 'wet-sand': 255 });
    expect(sampleGroundField(coast, 4, 11.9)[index('sea')]).toBe(0);
    const past = sampleGroundField(coast, 4, 12.1);
    expect([past[index('sea')], past.reduce((total, weight) => total + weight)]).toEqual([1, 1]);
    expect(field(land('Dry', { x: 0, z: 0 }, size, 'pale-sand')).sea).toBeUndefined();
  });

  it('draws one line across the border of two coasts, whichever computes it', () => {
    const west = land('West', { x: 0, z: 0 }, size, 'pale-sand', [sea(12, 14)]);
    const east = land('East', { x: 20, z: 0 }, size, 'white-sand', [sea(13.85, 11)]);
    const lines = [west, east].map((sector) => ({
      raster: groundRaster(sector),
      sea: groundFieldSea({ sector, neighbors: [west, east].filter((other) => other !== sector) })!,
    }));
    const [a, b] = lines as [(typeof lines)[number], (typeof lines)[number]];
    const shift = b.raster.column - a.raster.column;
    const shared = [...a.sea.slice(shift)];
    expect(shared).toHaveLength(2 * GROUND_GUTTER_TEXELS);
    expect([...b.sea.slice(0, shared.length)]).toEqual(shared);
    // No step where the one mark's line gives way to the other's.
    for (const { sea: line } of lines) line.forEach((z, column) => column > 0 && expect(Math.abs(z - line[column - 1]!)).toBeLessThan(0.05));
  });
});

describe('the border of a dry land', () => {
  /** Where the border of two lands meeting along x = 20 runs, a row of texels each: the share of `other` first passes half. */
  const border = (own: GroundMaterialId, other: GroundMaterialId): number[] => {
    const [west, east] = [land('West', { x: 0, z: 0 }, { width: 20, depth: 60 }, own), land('East', { x: 20, z: 0 }, { width: 20, depth: 60 }, other)];
    const fields = [field(west, [east]), field(east, [west])];
    return Array.from({ length: 58 }, (_, row) => {
      for (let x = 14; x < 26; x += 0.08) if (sampleGroundField(fields[x < 20 ? 0 : 1]!, x, row + 1)[index(other)]! > 0.5) return x;
      return Infinity;
    });
  };
  const spread = (line: readonly number[]): number => Math.max(...line) - Math.min(...line);

  it('strays in tongues where dry turf, sand, or salt meets another kind, further than two meadows do', () => {
    const plain = spread(border('grass-meadow', 'forest-floor'));
    for (const [own, other] of [
      ['dry-grass', 'desert-sand'],
      ['poppy-meadow', 'dry-grass'],
      ['pale-sand', 'cracked-salt'],
    ] as const)
      expect(spread(border(own, other)), `${own}|${other}`).toBeGreaterThan(plain + 0.8);
  });

  it('runs one sand into another as evenly as two meadows', () => {
    expect(border('desert-sand', 'pale-sand')).toEqual(border('grass-meadow', 'forest-floor'));
  });
});

describe('layouts', () => {
  /** Every pair of touching sectors agrees on every texel both rasterize. */
  function agree(sectors: SectorView[]): void {
    const touching = (a: SectorView, b: SectorView): boolean => {
      const ra = sectorRect(a);
      const rb = sectorRect(b);
      return rb.x <= ra.x + ra.width + 0.001 && ra.x <= rb.x + rb.width + 0.001 && rb.z <= ra.z + ra.depth + 0.001 && ra.z <= rb.z + rb.depth + 0.001;
    };
    const fields = new Map(
      sectors.map((sector) => [
        sector.name,
        field(
          sector,
          sectors.filter((other) => other !== sector && touching(sector, other)),
        ),
      ]),
    );
    for (const a of sectors) {
      for (const b of sectors) {
        if (a.name >= b.name || !touching(a, b) || groundRaster(a).texel !== groundRaster(b).texel) continue;
        const shared = sharedTexels(fields.get(a.name)!, fields.get(b.name)!);
        expect(shared.count, `${a.name}|${b.name}`).toBeGreaterThan(0);
        expect(shared.differing, `${a.name}|${b.name}`).toBe(0);
      }
    }
  }

  it('agrees across a staggered pair, a span end, and a corner three sectors meet at', () => {
    agree([
      land('A', { x: 0, z: 0 }, { width: 16, depth: 16 }, 'grass-meadow'),
      land('B', { x: 16, z: 0 }, { width: 16, depth: 32 }, 'forest-floor'),
      land('C', { x: 0, z: 16 }, { width: 16, depth: 16 }, 'dirt-path'),
    ]);
  });

  it('agrees for sectors whose origins lie off the texel grid', () => {
    agree([
      land('A', { x: 0.03, z: -0.05 }, { width: 16.1, depth: 16.1 }, 'grass-meadow', [mark('m', 'cobble-town', square(14, 6, 3))]),
      land('B', { x: 16.13, z: 4.01 }, { width: 16, depth: 16 }, 'forest-floor'),
    ]);
  });

  it('agrees for a coarse raster', () => {
    // Only the strip along the edge they share is compared. So each sector is just long enough to take the coarser
    // 0.16 m texel, and only deep enough to keep the shared span's two ends apart under the 16 m stagger.
    const long = { width: 96, depth: 32 };
    const sectors = [land('A', { x: 0, z: 0 }, long, 'grass-meadow'), land('B', { x: 96, z: 16 }, long, 'forest-floor')];
    expect(sectors.map((sector) => groundRaster(sector).texel)).toEqual([0.16, 0.16]);
    agree(sectors);
  });

  it('takes the next power-of-two texel past 81.92 m, with a gutter that covers the lookup wobble and a texel', () => {
    expect(groundRaster(land('A', { x: 0, z: 0 }, { width: 81.92, depth: 20 }, 'grass-meadow')).texel).toBeCloseTo(0.08, 12);
    const coarse = groundRaster(land('A', { x: 0, z: 0 }, { width: 82, depth: 20 }, 'grass-meadow'));
    expect(coarse.texel).toBeCloseTo(0.16, 12);
    expect(GROUND_GUTTER_TEXELS * coarse.texel).toBeGreaterThan(0.09 + coarse.texel);
    expect(groundRaster(land('A', { x: 0, z: 0 }, { width: 512, depth: 512 }, 'grass-meadow')).texel).toBeCloseTo(0.64, 12);
  });
});

describe('an interior', () => {
  it('blends with no neighbor, whatever it is handed', () => {
    const room = interiorSector('Room', { size: { width: 10, depth: 10 }, ground: { backgroundMaterialId: 'wood-warm', marks: [] } });
    const beside = land('Beside', { x: 10, z: 0 }, { width: 20, depth: 20 }, 'grass-meadow');
    const handed = field(room, [beside]);
    expect(sampleGroundField(handed, 9.9, 5)).toEqual(sampleGroundField(field(room), 9.9, 5));
    expect(sampleGroundField(handed, 9.9, 5)[index('wood-warm')]).toBe(1);
  });
});

describe('the committed world', () => {
  it('pins the floor-material ids', () => {
    expect(GROUND_MATERIAL_IDS).toEqual([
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
    ]);
    expect(isFloorMaterialId('forest-floor')).toBe(true);
    expect(isFloorMaterialId('sea')).toBe(false);
    expect(isFloorMaterialId('lava')).toBe(false);
  });

  it('names only materials the recipes draw', () => {
    const missing = loadSectorFixtures().flatMap((sector) =>
      [sector.ground.backgroundMaterialId, ...sector.ground.marks.flatMap((each) => (each.materialId === 'sea' ? [] : [each.materialId]))]
        .filter((id) => !isFloorMaterialId(id))
        .map((id) => `${sector.name}: ${id}`),
    );
    expect(missing).toEqual([]);
  });

  it('paints every ground with at most the materials one carries', () => {
    const sectors = loadSectorFixtures();
    const outdoor = sectors.filter((sector) => sector.kind === 'outdoor');
    const crowded = sectors.flatMap((sector) => {
      const neighbors = sector.kind === 'outdoor' ? neighborSectors({ id: OUTDOOR_SPACE_ID, sectors: outdoor }, sector.name) : [];
      const materials = groundFieldMaterials({ sector: sectorView(sector), neighbors: neighbors.map(sectorView) });
      return materials.length > MAX_GROUND_MATERIALS ? [`${sector.name}: ${materials.join(', ')}`] : [];
    });
    expect(crowded).toEqual([]);
  });

  it('marks glades in the woods whose own floor grows turf, and in no other', () => {
    const sectors = loadSectorFixtures();
    for (const land of LANDS) {
      if (land.wood === undefined) continue;
      const { backgroundMaterialId: floor, marks } = sectors.find((sector) => sector.name === land.sector)!.ground;
      // A wood whose own floor is laid by hand over a neighbor's has its glades laid over it by hand too.
      const byHand = marks.some(({ id }) => id.startsWith('glade-'));
      expect(land.wood.glades, land.sector).toBe(!byHand && TURF_FLOORS.some((id) => id === floor));
    }
  });
});

describe('the ground shader', () => {
  /** What draws each channel, as `[its share, its function, its painted weight, its colors]`. */
  const terms = (color: string): (string | undefined)[][] =>
    [...color.matchAll(/groundAdd\(ground, (\S+), (\w+)\(GroundPoint\(p, lo, mid, (\S+), groundNear\), (?:groundShore, )?([^)]*)\)\)/g)].map((match) =>
      match.slice(1),
    );
  /** The source of a function the declarations hold. */
  const bodyOf = (name: string): string => {
    const { declarations } = groundFragmentChunks(['meltwater'], true);
    const from = declarations.search(new RegExp(`^\\w+ ${name}\\(`, 'm'));
    return declarations.slice(from, declarations.indexOf('\n}', from));
  };

  it('draws every pattern by a function of its own, which it declares and which gives a color, a slope, and a roughness', () => {
    const drawnBy = FLOOR_MATERIAL_IDS.map((id) => {
      const { declarations, color } = groundFragmentChunks([id], false);
      const name = terms(color)[0]?.[1];
      return name !== undefined && new RegExp(`^GroundSurface ${name}\\(`, 'm').test(declarations) ? name : `${id}: undeclared`;
    });
    expect(new Set(drawnBy).size).toBe(new Set(FLOOR_MATERIAL_IDS.map((id) => GROUND_RECIPES[id].pattern)).size);
    expect(drawnBy.filter((name) => name.endsWith('undeclared'))).toEqual([]);
  });

  it('lays the sands down as one floor, each taking its part of what all of them show', () => {
    const { color } = groundFragmentChunks(['dirt-path', 'pale-sand', 'wet-sand'], false);
    const sands = '(groundWeights0.g + groundWeights0.b)';
    expect(color).toContain(`held[1] = min(1.0, ${sands} * 4.0);`);
    expect(color).toContain(`held[2] = min(1.0, ${sands} * 4.0);`);
    expect(color).toContain(`groundShare[1] = max(0.0, height[1] - top + soft) * held[1] * groundWeights0.g / max(${sands}, 0.0001);`);
    expect(groundFragmentChunks(['dirt-path', 'pale-sand'], false).color).toContain('held[1] = min(1.0, groundWeights0.g * 4.0);');
  });

  it("draws each channel by its own material's recipe in that material's palette, and nothing else", () => {
    const { color } = groundFragmentChunks(['dirt-path', 'meltwater'], false);
    expect(terms(color)).toEqual([
      ['groundShare[0]', 'groundDirt', 'groundWeights0.r', 'uGroundPalette[0], uGroundPalette[1], uGroundPalette[2], uGroundPalette[3]'],
      ['groundShare[1]', 'groundWater', 'groundWeights0.g', 'uGroundPalette[4], uGroundPalette[5], uGroundPalette[6], uGroundPalette[7]'],
    ]);
    expect(groundPalette(['dirt-path', 'meltwater']).slice(4, 8)).toEqual(GROUND_RECIPES.meltwater.palette);
  });

  /** Touching sectors carry different materials, so one absent at a point must leave the others' shares there as the sector without it reads them. */
  it('gives a material with no weight at a point no height and no share there, and mixes the compared shares in by the border', () => {
    const materials = ['grass-meadow', 'forest-floor', 'dirt-path', 'cobble-town', 'meltwater', 'wet-bank'] as const;
    const { color } = groundFragmentChunks(materials, false);
    const from = color.lastIndexOf('if (groundBorder > 0.0) {');
    const compared = color.slice(from, color.indexOf('\n}', from));
    materials.forEach((id, channel) => {
      const painted = `groundWeights${Math.floor(channel / 4)}.${'rgba'[channel % 4]}`;
      const assigned = (name: string): string[] =>
        compared.split('\n').flatMap((line) => (line.startsWith(`${name}[${channel}] = `) ? [line.slice(line.indexOf('= ') + 2, -1)] : []));
      expect(assigned('held'), id).toEqual([`min(1.0, ${painted} * 4.0)`]);
      expect(assigned('height'), id).toEqual([
        expect.stringMatching(new RegExp(`^${painted.replace('.', '\\.')} \\+ \\([^()]*\\) \\* held\\[${channel}\\] \\*`)),
      ]);
      expect(assigned('groundShare'), id).toEqual([
        `max(0.0, height[${channel}] - top + soft) * held[${channel}]`,
        `mix(${painted}, groundShare[${channel}] / sum, groundBorder)`,
      ]);
    });
  });

  /**
   * The camera never turns, and each afternoon the sun stands across from it, so level water would mirror it
   * for hours. The highlight is three's own (`BRDF_GGX` in `lights_physical_pars_fragment`), where a wave
   * faces halfway between the sun and the camera, at which it is brightest. White is 1.
   */
  it('keeps every floor too rough to mirror the sun white at any hour', () => {
    const view = offsetDirection();
    /** The luminance a floor of a roughness adds to its own color, at the worst. */
    const highlight = (roughness: number, hour: number): number => {
      const { direction: sun, sunIntensity, sunColor } = sunState(hour, undefined);
      // The sun, the camera, and the wave between them: how far the wave faces from either.
      const facing = Math.hypot(sun.x + view.x, sun.y + view.y, sun.z + view.z) / 2;
      const alphaSquared = roughness ** 4;
      const fresnel = 0.04 + 0.96 * 2 ** ((-5.55473 * facing - 6.98316) * facing);
      const visibility = 0.25 / (facing * Math.sqrt(alphaSquared + (1 - alphaSquared) * facing ** 2));
      return (sunIntensity * luminance(sunColor) * facing * fresnel * visibility) / (Math.PI * alphaSquared);
    };
    const worst = (roughness: number): number => Math.max(...Array.from({ length: 24 * 12 }, (_, step) => highlight(roughness, step / 12)));
    /** The numbers in the last argument of each surface a function makes, its roughness: one roughness, or a mix of them by shares it names. */
    const roughnesses = (body: string): number[] =>
      [...body.matchAll(/(?:return|s =) GroundSurface\(/g)].flatMap((match) => {
        let depth = 1;
        let last = match.index + match[0].length;
        for (let at = last; depth > 0; at += 1) {
          if (body[at] === '(') depth += 1;
          else if (body[at] === ')') depth -= 1;
          else if (body[at] === ',' && depth === 1) last = at + 1;
          if (depth === 0) return [...body.slice(last, at).matchAll(/\d+\.\d+/g)].map(Number);
        }
        return [];
      });
    const white = [
      ...new Set([...FLOOR_MATERIAL_IDS.map((id) => terms(groundFragmentChunks([id], false).color)[0]![1]!), 'groundRunning', 'seaWater']),
    ].flatMap((name) => {
      // What a floor is in a room, no sun ever meets.
      const body = bodyOf(name).replaceAll(/if \(groundReach <= 0\.0\) return .*;/g, '');
      // The petals lie on the meadow, the thaw's snow on short turf, and both pavings are one function's.
      const through = /groundMeadow\(|groundStubble\(|groundPaving\(/.exec(body)?.[0].slice(0, -1);
      const smoothest = Math.min(...roughnesses(body + (through === undefined ? '' : bodyOf(through))));
      return worst(smoothest) <= 0.3 ? [] : [`${name}: ${smoothest} adds ${worst(smoothest).toFixed(2)}`];
    });
    expect(white).toEqual([]);
    // Water as smooth as a lake's would blow out.
    expect(worst(0.32)).toBeGreaterThan(1);
  });

  /** A pocket of bank is painted in part over a meadow, and so is the fringe of a bank, more thinly. */
  it('lays puddles whole in a pocket of bank as the lands paint them, and none on the thin fringe of a bank', () => {
    const opacities = (kind: RegExp): number[] =>
      loadSectorFixtures().flatMap((sector) =>
        sector.ground.marks.filter((each) => each.materialId === 'wet-bank' && kind.test(each.id)).map((each) => each.opacity ?? 1),
      );
    const [, from, to] = /float whole = smoothstep\(([\d.]+), ([\d.]+), g\.painted\);/.exec(bodyOf('groundBank'))!.map(Number);
    expect(Math.min(...opacities(/-pocket/))).toBeGreaterThanOrEqual(to!);
    expect(Math.max(...opacities(/-outer$/))).toBeLessThanOrEqual(from!);
  });

  /** A lattice that ran on would be hashed at cells a 32-bit float cannot tell apart after a few hours. */
  it('scrolls the water over noise alone, whose lattice repeats', () => {
    const water = bodyOf('groundWater').replaceAll(/\/\/.*/g, '');
    const scrolled = [...water.matchAll(/uGroundFlow\[(\d)\]/g)].map((match) => {
      const line = water.slice(water.lastIndexOf('\n', match.index), water.indexOf(';', match.index));
      return /ground(?:Noise|Bump|Stones)\(/.test(line) ? 'noise' : /sin\(uGroundFlow/.test(line) ? 'phase' : line;
    });
    expect(scrolled).toEqual([...Array.from({ length: 6 }, () => 'noise'), 'phase']);
    // The false lake turns by the bend's two drifts alone, and the sea's rollers are counted round a repeat of their own.
    expect(bodyOf('groundMirage').match(/uGroundFlow\[\d\]/g)).toEqual(['uGroundFlow[4]', 'uGroundFlow[5]']);
    // Standing water drifts by two offsets of its own, taken whole or whole times over, so each still wraps with the lattice.
    const still = bodyOf('groundStill').replaceAll(/\/\/.*/g, '');
    expect(new Set(still.match(/uGroundFlow\[\d+\]/g))).toEqual(new Set(['uGroundFlow[8]', 'uGroundFlow[9]', 'uGroundFlow[10]', 'uGroundFlow[6]']));
    expect([...still.matchAll(/\b(?:one|other) \* vec2\(([\d.]+), ([\d.]+)\)/g)].flatMap(([, x, z]) => [Number(x), Number(z)]).every(Number.isInteger)).toBe(
      true,
    );
    // Water in a channel scrolls each layer at that layer's own cells a meter, so all of it goes one speed or another down the one way.
    expect(new Set(bodyOf('groundRunning').match(/uGroundFlow\[\d+\]/g))).toEqual(new Set(['uGroundFlow[0]', 'uGroundFlow[1]', 'uGroundFlow[3]']));
    expect(bodyOf('seaWater')).toContain('mod(floor(roll), 64.0000)');
    // The one hash wraps its cell, and what adds a seed to a cell wraps it first, since the sum rounds otherwise past the wrap.
    expect(bodyOf('groundHash')).toContain('mod(p, 256.0000)');
    expect(bodyOf('groundHash2')).toContain('cell = mod(cell, 256.0000);');
    expect(bodyOf('groundStones')).toContain('groundHash(mod(cell, 256.0000) + 3.7)');
  });
});

describe("the water's flow", () => {
  const span = (part: number): number => ({ 6: 2 * Math.PI, 7: 64, 10: 64 })[part] ?? 256;

  it("stays within the lattice's 256 cells at any clock", () => {
    for (const seconds of [0, 1e-9, 94.41, 3600, 8 * 3600, 400 * 86_400]) {
      waterFlow(seconds).forEach((moved, part) => {
        expect(moved).toBeGreaterThanOrEqual(0);
        expect(moved).toBeLessThan(span(part));
      });
    }
  });

  it('runs on evenly across each wrap', () => {
    const second = waterFlow(1);
    for (const seconds of [94, 206, 358, 489, 5119, 6399, 86_399]) {
      const [from, to] = [waterFlow(seconds), waterFlow(seconds + 1)];
      from.forEach((moved, part) => {
        const step = (value: number): number => ((value % span(part)) + span(part)) % span(part);
        expect(step(to[part]! - moved)).toBeCloseTo(step(second[part]!), 6);
      });
    }
  });
});
