import { describe, expect, it } from 'vitest';
import { composeSectors } from '../scripts/compose/composeSectors.ts';
import { CAMERA, LANDS, TREE_SHAPES } from '../scripts/compose/rules.ts';
import type { WoodLand } from '../scripts/compose/rules.ts';
import { buildSpaceCollision, npcBodies } from '../src/collision.ts';
import { distance, distanceToRect, rectCenter, rectContains } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry, objectModel } from '../src/modelRegistry.ts';
import { monsterKind } from '../src/monsterKinds.ts';
import { BODY_CLEARANCE, PATHFINDING, legWalkable, rasterizeWalkable, walkRasterInputs } from '../src/pathfinding.ts';
import { QUESTS } from '../src/quests.ts';
import { sectorPointInSpace, sectorRect, spawnArea, spawnRoute } from '../src/sector.ts';
import type { Sector } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID } from '../src/world.ts';
import { corridors, margin, nearestOnLine, routes } from './support/composedLands.ts';
import { loadSectorFixtures } from './support/sectorFixture.ts';

/** The woods' own rule: trees in groups that hide next to none of the floor a dreamer plays on, held over the committed lands. */

const registry = bundledModelRegistry();
const committed: readonly Sector[] = loadSectorFixtures();
const woods = LANDS.filter((land): land is WoodLand => land.wood !== undefined);
const sectorOf = (sectors: readonly Sector[], name: string): Sector => sectors.find((sector) => sector.name === name)!;
const generated = (sector: Sector): Sector['placements'] => sector.placements.filter((placement) => placement.id.startsWith('gen-'));

/** The committed world with a route round the edge of the Autumn Wood's boars' area, composed with another seed for the woods. */
function routedWorld(): readonly Sector[] {
  const world = loadSectorFixtures();
  const boars = sectorOf(world, 'AutumnWood').monsterSpawns.find((spawn) => spawn.kind === 'boar')!;
  boars.route = [
    { x: 0, z: 0 },
    { x: boars.width, z: 0 },
    { x: boars.width, z: boars.depth },
    { x: 0, z: boars.depth },
  ];
  const lands = LANDS.map((land) => (land.wood === undefined ? land : { ...land, seed: 8919 }));
  return composeSectors(world, lands, registry);
}

/** The places of the sector the quests ask a dreamer to reach, in the space's coordinates. */
function questPlaces(sector: Sector): (Point & { radius: number })[] {
  return Object.values(QUESTS).flatMap((quest) =>
    quest.objectives.flatMap((objective) =>
      objective.kind === 'reach' && objective.sector === sector.name && objective.place !== undefined
        ? [{ ...sectorPointInSpace(sector, objective.place), radius: objective.place.radius }]
        : [],
    ),
  );
}

/** Every generated placement in the space's coordinates, with the circle its body fills whichever way it is turned: round its colliders, or its footprint without any. */
function bodies(sector: Sector): { id: string; point: Point; radius: number }[] {
  return generated(sector).map((placement) => {
    const { colliders, footprint } = objectModel(registry, placement.modelId)!;
    const corners = colliders.flatMap((rect) => [rect.x, rect.x + rect.width].flatMap((x) => [rect.z, rect.z + rect.depth].map((z) => Math.hypot(x, z))));
    return {
      id: placement.id,
      point: sectorPointInSpace(sector, placement),
      // Placements are written to the millimeter, a little off where they were judged.
      radius: (corners.length > 0 ? Math.max(...corners) : Math.hypot(footprint.width, footprint.depth) / 2) - 0.001,
    };
  });
}

/** How much of the wood's walkable ground, in square meters, no walk from its road reaches, and a test for whether one ends within `reach` of a point. */
function walked(name: string): { cutOff: number; reaches: (point: Point, reach: number) => boolean } {
  const space = { id: OUTDOOR_SPACE_ID, sectors: committed.filter((sector) => sector.kind === 'outdoor') };
  const wood = sectorOf(committed, name);
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcBodies(space);
  const raster = rasterizeWalkable(walkRasterInputs(collision, wood));
  const middle = (cell: number): Point => ({
    x: (raster.column + (cell % raster.columns) + 0.5) * PATHFINDING.cell,
    z: (raster.row + Math.floor(cell / raster.columns) + 0.5) * PATHFINDING.cell,
  });
  const standable = new Set<number>();
  raster.cells.forEach((bits, cell) => {
    if (bits !== 0 && npcs.every((npc) => distance(middle(cell), npc) >= npc.radius + BODY_CLEARANCE)) standable.add(cell);
  });
  const road = routes([wood])[0]!;
  const start = [...standable].find((cell) => nearestOnLine(road.points, middle(cell)) < road.radius)!;
  const reached = new Set([start]);
  // A set hands out what is added while it is walked, so this runs until no cell is left to go on to.
  for (const cell of reached) {
    const column = cell % raster.columns;
    for (const next of [column > 0 ? cell - 1 : -1, column + 1 < raster.columns ? cell + 1 : -1, cell - raster.columns, cell + raster.columns]) {
      if (standable.has(next) && !reached.has(next) && legWalkable(collision, middle(cell), middle(next), npcs)) reached.add(next);
    }
  }
  return {
    cutOff: (standable.size - reached.size) * PATHFINDING.cell ** 2,
    reaches: (point, reach) => [...reached].some((cell) => distance(middle(cell), point) <= reach),
  };
}

describe('composing the woods', () => {
  it.each(woods.map((land) => [land.sector, land] as const))(
    'plants every tree %s asks for, and hides at most a hundredth of its spawn areas and quest places',
    (name, land) => {
      const wood = sectorOf(committed, name);
      const trees = generated(wood)
        .filter((placement) => land.trees.includes(placement.modelId))
        .map((placement) => ({ ...sectorPointInSpace(wood, placement), shape: TREE_SHAPES[placement.modelId]! }));
      expect(trees).toHaveLength(land.wood.trees);

      const yaw = (CAMERA.yawDegrees * Math.PI) / 180;
      const climb = Math.tan((CAMERA.pitchDegrees * Math.PI) / 180);
      const hidden = (point: Point): boolean =>
        trees.some(({ x, z, shape }) => {
          const up = ((x - point.x) * Math.sin(yaw) + (z - point.z) * Math.cos(yaw)) * climb;
          const aside = Math.abs((x - point.x) * Math.cos(yaw) - (z - point.z) * Math.sin(yaw));
          return up >= 0 && up <= shape.height && aside <= (up < shape.crownStart ? 0.25 : shape.crownRadius);
        });
      const areas = wood.monsterSpawns.map((spawn) => spawnArea(wood, spawn));
      const places = questPlaces(wood);
      const rect = sectorRect(wood);
      const seen = { cells: 0, hidden: 0 };
      for (let x = rect.x + 0.125; x < rect.x + rect.width; x += 0.25) {
        for (let z = rect.z + 0.125; z < rect.z + rect.depth; z += 0.25) {
          if (!areas.some((area) => rectContains(area, { x, z })) && !places.some((place) => distance(place, { x, z }) <= place.radius)) continue;
          seen.cells += 1;
          if (hidden({ x, z })) seen.hidden += 1;
        }
      }
      expect(seen.cells).toBeGreaterThan(0);
      expect(seen.hidden / seen.cells).toBeLessThanOrEqual(0.01);
    },
  );

  it.each(woods.map((land) => land.sector))('leaves every spawn area, NPC, and quest place of %s in reach of its road, with at most 1 m² cut off', (name) => {
    const wood = sectorOf(committed, name);
    const { cutOff, reaches } = walked(name);
    for (const spawn of wood.monsterSpawns) expect(reaches(rectCenter(spawnArea(wood, spawn)), 0.6), spawn.id).toBe(true);
    for (const place of questPlaces(wood)) expect(reaches(place, 0.6), JSON.stringify(place)).toBe(true);
    for (const npc of wood.npcs) expect(reaches(sectorPointInSpace(wood, npc), 1.4), npc.id).toBe(true);
    expect(cutOff).toBeLessThanOrEqual(1);
  });

  it('keeps every trunk, bush, and rock whole off every corridor, clearing, spawn area, and quest place', () => {
    const keepOuts = corridors(committed);
    for (const land of woods) {
      const wood = sectorOf(committed, land.sector);
      const circles = [...land.clearings, ...questPlaces(wood)];
      for (const { id, point, radius } of bodies(wood)) {
        expect(margin(keepOuts, point), `${land.sector}/${id}`).toBeGreaterThan(radius);
        for (const circle of circles) expect(distance(point, circle) - circle.radius, `${land.sector}/${id}`).toBeGreaterThan(radius);
        for (const spawn of wood.monsterSpawns) expect(distanceToRect(point, spawnArea(wood, spawn)), `${land.sector}/${id}`).toBeGreaterThan(radius);
      }
    }
  });

  it("keeps each leg of a monster spawn's route clear of every trunk, bush, and rock, as wide as its kind's body", () => {
    const wood = sectorOf(routedWorld(), 'AutumnWood');
    const route = spawnRoute(
      wood,
      wood.monsterSpawns.find((spawn) => spawn.kind === 'boar')!,
    )!;
    const legs = route.map((from, index) => ({ points: [from, route[(index + 1) % route.length]!], radius: monsterKind('boar').radius }));
    for (const { id, point, radius } of bodies(wood)) expect(margin(legs, point), id).toBeGreaterThan(radius);
  });

  /** Dressed in name order, the Autumn Wood of this seed would change what the Graveyard and the West Meadow are given. */
  it.each(woods.map((land) => land.sector))(
    'changes no other land from another seed for %s alone, another wood among them, nor what stands in it by hand',
    (name) => {
      const lands = LANDS.map((land) => (land.sector === name ? { ...land, seed: 8919 } : land));
      const after = composeSectors(committed, lands, registry);
      expect(after.filter((sector) => sector.name !== name)).toEqual(committed.filter((sector) => sector.name !== name));
      const byHand = (sector: Sector): unknown => [
        sector.placements.filter((placement) => !placement.id.startsWith('gen-')),
        sector.ground.marks.filter((mark) => !mark.id.startsWith('gen-')),
      ];
      const [before, wood] = [committed, after].map((sectors) => sectorOf(sectors, name));
      expect(generated(wood!)).not.toEqual(generated(before!));
      expect(byHand(wood!)).toEqual(byHand(before!));
    },
    30_000,
  );

  it('marks each spawn area and clearing with lighter grass under every road, but for the Autumn Wood, whose floor grows none', () => {
    for (const land of woods) {
      const wood = sectorOf(committed, land.sector);
      const glades = wood.ground.marks.filter((mark) => mark.id.startsWith('gen-glade-'));
      expect(glades, land.sector).toHaveLength(land.sector === 'AutumnWood' ? 0 : wood.monsterSpawns.length + land.clearings.length);
      expect(wood.ground.marks.slice(0, glades.length), land.sector).toEqual(glades);
      const rect = sectorRect(wood);
      const open = [...wood.monsterSpawns.map((spawn) => rectCenter(spawnArea(wood, spawn))), ...land.clearings];
      glades.forEach(({ materialId, opacity, shape }, index) => {
        expect([materialId, opacity]).toEqual(['grass-meadow', 0.5]);
        if (shape.kind !== 'stroke') throw new Error('a glade is a stroke');
        const middle = { x: rect.x + (shape.points[0]!.x + shape.points.at(-1)!.x) / 2, z: rect.z + (shape.points[0]!.z + shape.points.at(-1)!.z) / 2 };
        expect(distance(middle, open[index]!), `${land.sector} ${index + 1}`).toBeLessThan(0.01);
        const area = wood.monsterSpawns[index] === undefined ? undefined : spawnArea(wood, wood.monsterSpawns[index]);
        expect(shape.radius).toBeCloseTo(
          area === undefined ? 0.84 * land.clearings[index - wood.monsterSpawns.length]!.radius : 0.42 * Math.min(area.width, area.depth),
          2,
        );
        // From end to end of the spawn area's longer axis.
        if (area !== undefined) expect(distance(shape.points[0]!, shape.points.at(-1)!) + 2 * shape.radius).toBeCloseTo(Math.max(area.width, area.depth), 2);
      });
    }
  });

  it('refuses a wood without room for every tree', () => {
    const wood = woods.find((land) => land.sector === 'NorthWood')!;
    const crowded = { ...wood, wood: { ...wood.wood, trees: 1000 } };
    expect(() => composeSectors([sectorOf(committed, 'NorthWood')], [crowded], registry)).toThrow(/NorthWood has room for \d+ of its 1000 trees/);
  });
});
