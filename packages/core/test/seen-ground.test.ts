import type { SectorView } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { sectorOrigin } from '../src/sector.ts';
import { NO_SEEN_GROUND, SEEN_CELL_METERS, SEEN_REACH_METERS, TOWN_SECTOR, hasSeenGround, isSeen, reveal, seenGrid } from '../src/seenGround.ts';
import type { SeenGround } from '../src/seenGround.ts';
import { OUTDOOR_SPACE_ID, neighborSectors, sectorAt } from '../src/world.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';
import { interiorSector, outdoorSector } from './support/worldFixture.ts';

const LANDS = loadSectorFixtures().filter((sector) => sector.kind === 'outdoor');
const OUTDOORS = { id: OUTDOOR_SPACE_ID, sectors: LANDS };

const land = (name: string) => LANDS.find((sector) => sector.name === name)!;

function cellMiddles(sector: SectorView): Point[] {
  const origin = sectorOrigin(sector);
  const { columns, rows } = seenGrid(sector);
  return Array.from({ length: columns * rows }, (_, index) => ({
    x: origin.x + ((index % columns) + 0.5) * SEEN_CELL_METERS,
    z: origin.z + (Math.floor(index / columns) + 0.5) * SEEN_CELL_METERS,
  }));
}

/** The points of a walk over the lands in short steps and now and then a leap, turned back at the world's edge. */
function walk(seed: number, steps: number): Point[] {
  const random = seededSequence(hashString(`seen ground ${seed}`));
  const start = LANDS[Math.floor(random() * LANDS.length)]!;
  const origin = sectorOrigin(start);
  const points = [{ x: origin.x + random() * start.size.width, z: origin.z + random() * start.size.depth }];
  let heading = random() * 2 * Math.PI;
  for (let step = 0; step < steps; step += 1) {
    heading += (random() - 0.5) * 0.5;
    const meters = random() < 0.02 ? 8 : 0.4;
    const from = points.at(-1)!;
    const to = { x: from.x + Math.sin(heading) * meters, z: from.z + Math.cos(heading) * meters };
    if (sectorAt(OUTDOORS, to) === undefined) heading += 2;
    else points.push(to);
  }
  return points;
}

describe('explored ground', () => {
  it('is every cell within reach of a point walked over, in whichever land it lies, and no other', () => {
    const wrong: string[] = [];
    let crossings = 0;
    for (let seed = 0; seed < 12; seed += 1) {
      const points = walk(seed, 400);
      let seen: SeenGround = NO_SEEN_GROUND;
      points.forEach((point, index) => {
        seen = reveal(seen, LANDS, point).seen;
        if (index > 0 && sectorAt(OUTDOORS, point) !== sectorAt(OUTDOORS, points[index - 1]!)) crossings += 1;
      });
      for (const sector of LANDS) {
        if (sector.name === TOWN_SECTOR) continue;
        for (const middle of cellMiddles(sector)) {
          const nearest = points.reduce((least, point) => Math.min(least, distance(point, middle)), Number.POSITIVE_INFINITY);
          if (Math.abs(nearest - SEEN_REACH_METERS) < 1e-9) continue;
          if (isSeen(seen, sector, middle) !== nearest < SEEN_REACH_METERS)
            wrong.push(`walk ${seed}: ${sector.name} (${middle.x}, ${middle.z}), ${nearest} m off`);
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(crossings).toBeGreaterThan(10);
  });

  it('reaches a land that lies near without touching the one stood in', () => {
    const [northMeadow, blossomMeadow] = [land('NorthMeadow'), land('BlossomMeadow')];
    expect(neighborSectors(OUTDOORS, northMeadow.name)).not.toContain(blossomMeadow);
    const southEast = { x: 35, z: -1 };
    expect(sectorAt(OUTDOORS, southEast)).toBe(northMeadow);

    const { seen, gained } = reveal(NO_SEEN_GROUND, LANDS, southEast);

    expect(gained).toContain(blossomMeadow.name);
    expect(isSeen(seen, blossomMeadow, { x: 42, z: 1 })).toBe(true);
    expect(isSeen(seen, blossomMeadow, { x: 60, z: 20 })).toBe(false);
  });

  it('is kept row by row, the lowest bit of a byte first', () => {
    const sector = outdoorSector('Strip', { x: 100, z: 50 }, { size: { width: 12.8, depth: 7.68 } });
    expect(seenGrid(sector)).toEqual({ columns: 5, rows: 3 });
    // Within reach lie the first cells of the first two rows alone.
    const { seen } = reveal(NO_SEEN_GROUND, [sector], { x: 91, z: 51.28 });
    expect(seen).toEqual(new Map([['Strip', Uint8Array.of(0b0010_0001, 0)]]));
  });

  it('covers a land whose size is no multiple of a cell up to its far edges', () => {
    const sector = outdoorSector('Odd', { x: 0, z: 0 });
    expect(seenGrid(sector)).toEqual({ columns: 8, rows: 8 });
    const { seen } = reveal(NO_SEEN_GROUND, [sector], { x: 20, z: 20 });
    expect(isSeen(seen, sector, { x: 20, z: 20 })).toBe(true);
    expect(isSeen(seen, sector, { x: 21, z: 20 })).toBe(false);
  });

  it('leaves the ground it was given alone, and gives it back when nothing is new', () => {
    const sector = outdoorSector('Field', { x: 0, z: 0 });
    const cells = Buffer.alloc(8);
    const before: SeenGround = new Map([[sector.name, cells]]);

    const first = reveal(before, [sector], { x: 2, z: 2 });

    expect(first.gained).toEqual([sector.name]);
    expect(isSeen(first.seen, sector, { x: 2, z: 2 })).toBe(true);
    expect(isSeen(before, sector, { x: 2, z: 2 })).toBe(false);
    const again = reveal(first.seen, [sector], { x: 2, z: 2 });
    expect(again.seen).toBe(first.seen);
    expect(again.gained).toEqual([]);
  });

  it('counts stored bits of another length as unseen, replaces them, and keeps those of a sector it does not know', () => {
    const beeFields = land('BeeFields');
    const [middle] = cellMiddles(beeFields);
    const gone = Uint8Array.of(7);
    for (const length of [3, 33]) {
      const stored: SeenGround = new Map([
        [beeFields.name, new Uint8Array(length).fill(0xff)],
        ['LongGone', gone],
      ]);
      expect(isSeen(stored, beeFields, middle!)).toBe(false);

      const { seen, gained } = reveal(stored, [beeFields], middle!);

      expect(gained).toEqual([beeFields.name]);
      expect(seen.get(beeFields.name)).toEqual(reveal(NO_SEEN_GROUND, [beeFields], middle!).seen.get(beeFields.name));
      expect(seen.get('LongGone')).toBe(gone);
    }
  });

  it('is in a land once any bit that fits its grid is set, and in the town always', () => {
    const sector = outdoorSector('Strip', { x: 100, z: 50 }, { size: { width: 12.8, depth: 7.68 } });
    const isIn = (cells?: Uint8Array): boolean => hasSeenGround(cells === undefined ? NO_SEEN_GROUND : new Map([[sector.name, cells]]), sector);
    expect([Uint8Array.of(0, 0b100), Uint8Array.of(0, 0), Uint8Array.of(0xff), Uint8Array.of(0xff, 0xff, 0xff), undefined].map(isIn)).toEqual([
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(hasSeenGround(NO_SEEN_GROUND, land(TOWN_SECTOR))).toBe(true);
  });

  it('is the whole of a land always seen, and nothing of a room', () => {
    expect(cellMiddles(land(TOWN_SECTOR)).every((middle) => isSeen(NO_SEEN_GROUND, land(TOWN_SECTOR), middle))).toBe(true);
    expect(reveal(NO_SEEN_GROUND, [interiorSector('Room')], { x: 5, z: 5 })).toEqual({ seen: NO_SEEN_GROUND, gained: [] });
  });
});
