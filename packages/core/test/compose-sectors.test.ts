import { describe, expect, it } from 'vitest';
import { composeSectors } from '../scripts/compose/composeSectors.ts';
import { DOOR_PATH, LAMPS, LANDS, LINKS, OPENINGS, PLAZA, ROADS, SPLASH_KEEP_OUTS, STREETS } from '../scripts/compose/rules.ts';
import type { KeepOut } from '../scripts/compose/rules.ts';
import { buildSpaceCollision, canStand, npcBodies } from '../src/collision.ts';
import { distance, distanceToRect, modelToWorld, rectCenter, rectContains, worldToModel } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { monsterKind } from '../src/monsterKinds.ts';
import { sectorPointInSpace, sectorRect, spawnArea, spawnRoute } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { writeSectorFile } from '../src/sectorFile.ts';
import { OUTDOOR_SPACE_ID, resolveDoor } from '../src/world.ts';
import { corridors, margin, nearestOnLine, routes } from './support/composedLands.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/** The land generator: seeded and stable on its own output, and never touching what was authored by hand. */

const registry = bundledModelRegistry();
const compose = (sectors: readonly Sector[], lands = LANDS): Sector[] => composeSectors(sectors, lands, registry);
const files = (sectors: readonly Sector[]): Record<string, string> => Object.fromEntries(sectors.map((sector) => [sector.name, writeSectorFile(sector)]));

let cachedWorld: readonly Sector[] | undefined;
/** The committed world composed once and shared, so a test that reads it must leave it as it is. */
const composedWorld = (): readonly Sector[] => (cachedWorld ??= compose(loadSectorFixtures()));

const woods = new Set(LANDS.filter((land) => land.wood !== undefined).map((land) => land.sector));
/** The lands strewn with low growth. */
const sown = new Set(LANDS.filter((land) => land.sown !== undefined).map((land) => land.sector));
/** The lands dressed with clusters by chance. A wood and a sown land are dressed by rules of their own, which `compose-woods.test.ts` and `compose-sown.test.ts` hold them to. */
const clustered = (sectors: readonly Sector[]): Sector[] => sectors.filter((sector) => !woods.has(sector.name) && !sown.has(sector.name));

/** Every generated placement of the outdoor lands but the street lamps, which stand beside the streets, in the space's coordinates, with the radius of the circle round its footprint. */
function crowns(sectors: readonly Sector[]): { id: string; point: Point; radius: number }[] {
  return sectors
    .filter((sector) => sector.kind === 'outdoor')
    .flatMap((sector) =>
      sector.placements
        .filter((placement) => placement.id.startsWith('gen-') && !placement.id.startsWith('gen-lamp-'))
        .map((placement) => {
          const footprint = objectModel(registry, placement.modelId)!.footprint;
          return {
            id: `${sector.name}/${placement.id}`,
            point: sectorPointInSpace(sector, placement),
            radius: Math.hypot(footprint.width, footprint.depth) / 2,
          };
        }),
    );
}

/** The sector's street lamps as placed: each one's yaw, its post's middle, how far the post's corners reach from there, and its lantern. */
function streetLamps(sector: Sector): { id: string; yaw: number; post: Point; reach: number; lantern: Point }[] {
  return sector.placements
    .filter((placement) => placement.id.startsWith('gen-lamp-'))
    .map((placement) => {
      const { colliders, light } = objectModel(registry, placement.modelId)!;
      const transform = { ...sectorPointInSpace(sector, placement), yaw: placement.yaw };
      const [foot] = colliders;
      return {
        id: placement.id,
        yaw: placement.yaw,
        post: modelToWorld(transform, rectCenter(foot!)),
        reach: Math.hypot(foot!.width, foot!.depth) / 2,
        lantern: modelToWorld(transform, light!),
      };
    });
}

/** The plaza's edge as painted, closed, in the space's coordinates. */
function plazaOutline(sectors: readonly Sector[]): Point[] {
  const square = sectors.find((sector) => sector.name === 'EdariaSquare')!;
  const points = square.ground.marks.find((mark) => mark.id === PLAZA.id)!.shape.points.map((point) => sectorPointInSpace(square, point));
  return [...points, points[0]!];
}

/**
 * Every composed path of the kind `prefix` names stands clear of what blocks from its point `first`
 * on, and ends on the edge of the nearest of `goals`. A door path's first point is the doorway, in
 * the building's threshold, so its walk starts at the arrival point after it and skips 1.5 m round it.
 */
function expectPathsWalkable(sectors: readonly Sector[], prefix: string, first: number, count: number, goals: readonly KeepOut[] = STREETS): void {
  const outdoor = sectors.filter((sector) => sector.kind === 'outdoor');
  const space = { id: OUTDOOR_SPACE_ID, sectors: outdoor };
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcBodies(space);
  const paths = outdoor.flatMap((sector) =>
    sector.ground.marks.filter((mark) => mark.id.startsWith(prefix)).map((mark) => mark.shape.points.map((point) => sectorPointInSpace(sector, point))),
  );
  expect(paths).toHaveLength(count);
  for (const points of paths) {
    const start = points[first]!;
    for (let index = first; index + 1 < points.length; index += 1) {
      const from = points[index]!;
      const to = points[index + 1]!;
      const steps = Math.ceil(distance(from, to) / 0.05);
      for (let step = 0; step <= steps; step += 1) {
        const sample = { x: from.x + ((to.x - from.x) * step) / steps, z: from.z + ((to.z - from.z) * step) / steps };
        if (first === 0 || distance(sample, start) >= 1.5) expect(canStand(collision, sample, npcs), JSON.stringify(sample)).toBe(true);
      }
    }
    const end = points.at(-1)!;
    expect(Math.min(...goals.map((goal) => nearestOnLine(goal.points, end) - goal.radius))).toBeCloseTo(0, 2);
  }
}

describe('composing the lands', () => {
  it('writes the same bytes composing the committed world, and composing that again', () => {
    const once = composedWorld();
    expect(files(compose(once))).toEqual(files(once));
    expect(files(once)).toEqual(files(loadSectorFixtures()));
  });

  it('dresses a land differently from another seed', () => {
    const generated = (sectors: readonly Sector[]): string[] =>
      sectors
        .find((sector) => sector.name === 'NorthMeadow')!
        .placements.filter((placement) => placement.id.startsWith('gen-'))
        .map((placement) => JSON.stringify(placement));
    const reseeded = LANDS.map((land) => (land.sector === 'NorthMeadow' ? { ...land, seed: land.seed + 1 } : land));
    expect(generated(compose(loadSectorFixtures(), reseeded))).not.toEqual(generated(composedWorld()));
  });

  it('keeps every crown off every corridor and clearing', () => {
    const composed = composedWorld();
    const keepOuts = corridors(composed);
    const clearings = LANDS.flatMap((land) => land.clearings);
    for (const crown of crowns(clustered(composed))) {
      // Placements are written to the millimeter, a little off where they were judged.
      const radius = crown.radius - 0.001;
      expect(margin(keepOuts, crown.point) - radius, crown.id).toBeGreaterThan(0);
      expect(Math.min(...clearings.map((clearing) => distance(crown.point, clearing) - clearing.radius)) - radius, crown.id).toBeGreaterThan(0);
    }
  });

  it('thins the dressing over every monster spawn area, and keeps some there', () => {
    const composed = composedWorld();
    const keepOuts = corridors(composed);
    const clearings = LANDS.flatMap((land) => land.clearings);
    const spawnAreas = composed
      .filter((sector) => sector.kind === 'outdoor')
      .flatMap((sector) => sector.monsterSpawns.map((spawn) => spawnArea(sector, spawn)));
    const dressed = clustered(composed).filter((sector) => LANDS.some((land) => land.sector === sector.name));
    // What was placed by hand, as the circle round each footprint: ground it covers is dressed already.
    const scenery = dressed.flatMap((sector) =>
      sector.placements
        .filter((placement) => !placement.id.startsWith('gen-'))
        .map((placement) => {
          const footprint = objectModel(registry, placement.modelId)!.footprint;
          return { point: sectorPointInSpace(sector, placement), radius: Math.hypot(footprint.width, footprint.depth) / 2 };
        }),
    );
    // Ground a typical crown could stand on, well clear of every corridor and clearing and of the scenery placed by hand.
    const open = (point: Point): boolean =>
      margin(keepOuts, point) >= 3 &&
      clearings.every((clearing) => distance(point, clearing) - clearing.radius >= 3) &&
      scenery.every((placed) => distance(point, placed.point) >= placed.radius);
    const over = { placements: 0, cells: 0 };
    const beside = { placements: 0, cells: 0 };
    const tally = (point: Point): typeof over | undefined => (!open(point) ? undefined : spawnAreas.some((area) => rectContains(area, point)) ? over : beside);
    for (const crown of crowns(dressed)) {
      const counted = tally(crown.point);
      if (counted !== undefined) counted.placements += 1;
    }
    for (const rect of dressed.filter((sector) => sector.kind === 'outdoor').map(sectorRect)) {
      for (let x = rect.x + 0.25; x < rect.x + rect.width; x += 0.5) {
        for (let z = rect.z + 0.25; z < rect.z + rect.depth; z += 0.5) {
          const counted = tally({ x, z });
          if (counted !== undefined) counted.cells += 1;
        }
      }
    }
    expect(over.placements).toBeGreaterThan(0);
    expect(over.placements / over.cells / (beside.placements / beside.cells)).toBeLessThanOrEqual(0.8);
  });

  it("keeps each leg of a monster spawn's route a corridor as wide as its kind's body, clear of every crown", () => {
    const sectors = loadSectorFixtures();
    const meadow = sectors.find((sector) => sector.name === 'BlossomMeadow')!;
    const wisps = meadow.monsterSpawns.find((spawn) => spawn.id === 'wisps-southeast')!;
    wisps.route = [
      { x: 1, z: 1 },
      { x: 9, z: 1 },
      { x: 9, z: 5.4 },
      { x: 1, z: 5.4 },
    ];
    const composed = compose(sectors).find((sector) => sector.name === 'BlossomMeadow')!;
    const route = spawnRoute(composed, wisps)!;
    const legs = route.map((from, index) => ({ points: [from, route[(index + 1) % route.length]!], radius: monsterKind(wisps.kind).radius }));
    for (const crown of crowns([composed])) expect(margin(legs, crown.point) - (crown.radius - 0.001), crown.id).toBeGreaterThan(0);
  });

  it('thins the dressing beside every corridor', () => {
    const composed = composedWorld();
    const keepOuts = corridors(composed);
    const dressed = clustered(composed);
    const near = { placements: 0, cells: 0 };
    const far = { placements: 0, cells: 0 };
    const band = (value: number): typeof near | undefined => (value >= 0 && value < 1.5 ? near : value >= 3 && value < 6 ? far : undefined);
    for (const crown of crowns(dressed)) {
      const counted = band(margin(keepOuts, crown.point) - crown.radius);
      if (counted !== undefined) counted.placements += 1;
    }
    for (const rect of dressed.filter((sector) => sector.kind === 'outdoor').map(sectorRect)) {
      for (let x = rect.x + 0.25; x < rect.x + rect.width; x += 0.5) {
        for (let z = rect.z + 0.25; z < rect.z + rect.depth; z += 0.5) {
          // A typical crown's radius, so a cell's margin reads as a placement's would there.
          const counted = band(margin(keepOuts, { x, z }) - 0.7);
          if (counted !== undefined) counted.cells += 1;
        }
      }
    }
    expect(near.placements / near.cells / (far.placements / far.cells)).toBeLessThanOrEqual(0.7);
  });

  it('routes and clears every wall gap of the town', () => {
    const gaps = [
      { x: 20.48, z: 0 },
      { x: 0, z: 20.48 },
      { x: 40.96, z: 20.48 },
      { x: 20.48, z: 40.96 },
      { x: 9.28, z: 15.68 },
      { x: 15.68, z: 9.28 },
      { x: 31.68, z: 15.68 },
      { x: 25.28, z: 9.28 },
      { x: 9.28, z: 25.28 },
      { x: 15.68, z: 31.68 },
      { x: 31.68, z: 25.28 },
      { x: 25.28, z: 31.68 },
    ];
    const painted = routes(composedWorld());
    const unrouted = gaps.filter((gap) => !painted.some((route) => nearestOnLine(route.points, gap) <= route.radius));
    expect(unrouted).toEqual([]);
  });

  it('routes every door path round what blocks, from its doorway to the edge of the nearest road', () => {
    expectPathsWalkable(composedWorld(), 'gen-path-', 1, 26, ROADS);
  });

  it('routes a door path round an NPC standing on its way', () => {
    const sectors = loadSectorFixtures();
    const square = sectors.find((sector) => sector.name === 'EdariaSquare')!;
    square.npcs.push({ id: 'loiterer', name: 'Loiterer', characterModelId: 'fighter-master', x: 15.2, z: 8.8, facing: 0, dialog: [] });
    expectPathsWalkable(compose(sectors), 'gen-path-', 1, 26, ROADS);
  });

  it('routes each unused compound opening from the street into its yard', () => {
    const composed = composedWorld();
    expectPathsWalkable(composed, 'gen-opening-', 0, OPENINGS.length);
    const painted = routes(composed);
    const byId = (id: string): KeepOut | undefined => painted.find((route) => route.id === id);
    for (const opening of OPENINGS) expect(byId(opening.id), opening.id).toBeDefined();
    const joins = {
      'gen-opening-nw-south': ['gen-path-to-edariainn', 'gen-path-to-edariahealerhall'],
      'gen-opening-sw-north': ['gen-path-to-edariamystictower'],
    };
    for (const [opening, paths] of Object.entries(joins)) {
      const start = byId(opening)!.points[0]!;
      const doorPaths = paths.map((id) => byId(id)!);
      expect(Math.min(...doorPaths.map((path) => nearestOnLine(path.points, start))), opening).toBeLessThanOrEqual(DOOR_PATH.radius + 0.01);
    }
  });

  it("joins a compound's two doors whose paths do not meet, from one's arrival point to the edge of the other's path", () => {
    const composed = composedWorld();
    const painted = routes(composed);
    const byId = (id: string): KeepOut => painted.find((route) => route.id === id)!;
    expectPathsWalkable(
      composed,
      'gen-link-',
      0,
      LINKS.length,
      painted.filter((route) => route.id.startsWith('gen-path-')),
    );
    for (const link of LINKS) {
      const points = byId(link.id).points;
      expect(points[0], link.id).toEqual(byId(`gen-path-${link.from}`).points[1]);
      expect(nearestOnLine(byId(`gen-path-${link.to}`).points, points.at(-1)!), link.id).toBeCloseTo(DOOR_PATH.radius, 2);
    }
  });

  it("turns each street lamp's arm square over its own street, toward the spot it lights, and never away from the camera", () => {
    // Worked out by hand: the lantern hangs 0.74 m from its post, and the streets are 3.2 m wide with their middle lines at 20.48.
    const [northSouth, westEast] = ['gen-street-north-south', 'gen-street-west-east'];
    const lamps = {
      'gen-lamp-north-square': { yaw: 0, lantern: { x: 19.24, z: 16.2 }, street: northSouth },
      'gen-lamp-north-doors': { yaw: 180, lantern: { x: 21.72, z: 7.6 }, street: northSouth },
      'gen-lamp-east-square': { yaw: 270, lantern: { x: 23.9, z: 19.24 }, street: westEast },
      'gen-lamp-east-doors': { yaw: 90, lantern: { x: 30.8, z: 21.72 }, street: westEast },
      'gen-lamp-south-square': { yaw: 180, lantern: { x: 21.72, z: 25.6 }, street: northSouth },
      'gen-lamp-south-doors': { yaw: 0, lantern: { x: 19.24, z: 30.8 }, street: northSouth },
      'gen-lamp-west-square': { yaw: 270, lantern: { x: 16.2, z: 19.24 }, street: westEast },
      'gen-lamp-west-doors': { yaw: 90, lantern: { x: 10.9, z: 21.72 }, street: westEast },
    };
    const composed = composedWorld().flatMap((sector) => streetLamps(sector));
    expect(composed.map(({ id }) => id)).toEqual(Object.keys(lamps));
    for (const { id, yaw, post, lantern } of composed) {
      const expected = lamps[id as keyof typeof lamps];
      expect(yaw, id).toBe(expected.yaw);
      expect(lantern.x, id).toBeCloseTo(expected.lantern.x, 3);
      expect(lantern.z, id).toBeCloseTo(expected.lantern.z, 3);
      const street = STREETS.find((road) => road.id === expected.street)!;
      expect(nearestOnLine(street.points, lantern), id).toBeLessThan(street.radius);
      // The spot it lights is the middle of that street, further along the arm than the lantern.
      const { lights } = LAMPS.find((lamp) => lamp.id === id)!;
      expect(nearestOnLine(street.points, lights), id).toBeCloseTo(0, 9);
      expect(nearestOnLine([post, lights], lantern), id).toBeCloseTo(0, 3);
      // From the camera a lantern hung north-west of its post would hide behind it.
      expect(yaw > 100 && yaw < 150, id).toBe(false);
    }
  });

  it("stands each street lamp's post off every road, path, door, and splash path, and out of everything else placed", () => {
    const composed = composedWorld();
    const paved = [...routes(composed), { points: plazaOutline(composed), radius: 0 }];
    for (const sector of composed) {
      const lamps = streetLamps(sector);
      for (const { id, post, reach } of lamps) {
        expect(margin(paved, post), id).toBeGreaterThan(reach);
        expect(distance(post, PLAZA.center), id).toBeGreaterThan(PLAZA.radius);
        expect(margin(SPLASH_KEEP_OUTS, post), id).toBeGreaterThan(0);
        for (const door of sector.doors) expect(distance(post, resolveDoor(sector, door, registry)!.arrival), id).toBeGreaterThan(2);
        for (const npc of sector.npcs) expect(distance(post, sectorPointInSpace(sector, npc)), id).toBeGreaterThan(1);
        for (const placement of sector.placements) {
          if (placement.id === id) continue;
          const { width, depth } = objectModel(registry, placement.modelId)!.footprint;
          const local = worldToModel({ ...sectorPointInSpace(sector, placement), yaw: placement.yaw }, post);
          expect(distanceToRect(local, { x: -width / 2, z: -depth / 2, width, depth }), `${id} and ${placement.id}`).toBeGreaterThan(reach);
        }
      }
    }
  });

  it("paints a land's worn ground and door paths with its own earth, and a road with the floor it names", () => {
    const floors = (sectors: readonly Sector[]): [string, string][] =>
      sectors
        .find(({ name }) => name === 'Graveyard')!
        .ground.marks.filter(({ id }) => id.startsWith('gen-'))
        .map(({ id, materialId }) => [id, materialId]);
    const red = LANDS.map((land) => (land.sector === 'Graveyard' ? { ...land, earth: 'red-earth' } : land));
    const painted = floors(compose(loadSectorFixtures(), red));
    const isEarth = (id: string): boolean => /^gen-(worn|path)-/.test(id);
    expect(new Set(painted.flatMap(([id, floor]) => (isEarth(id) ? [floor] : [])))).toEqual(new Set(['red-earth']));
    expect(painted.filter(([id]) => !isEarth(id))).toEqual(floors(composedWorld()).filter(([id]) => !isEarth(id)));
  });

  it('keeps a hand-authored placement and mark through two runs, the mark painted after every generated one', () => {
    const sectors = loadSectorFixtures();
    const meadow = sectors.find((sector) => sector.name === 'NorthMeadow')!;
    const well = { id: 'old-well', modelId: 'well', x: 4, z: 4, yaw: 0, elevation: 0 };
    const touchUp = { id: 'touch-up', materialId: 'grass-meadow', opacity: 1, shape: { kind: 'stroke' as const, radius: 1, points: [{ x: 15.4, z: 20 }] } };
    meadow.placements.push(well);
    meadow.ground.marks.push(touchUp);

    const twice = compose(compose(sectors)).find((sector) => sector.name === 'NorthMeadow')!;

    expect(twice.placements).toContainEqual(well);
    expect(twice.ground.marks.at(-1)).toEqual(touchUp);
    expect(twice.ground.marks.slice(0, -1).every((mark) => mark.id.startsWith('gen-'))).toBe(true);
  });
});
