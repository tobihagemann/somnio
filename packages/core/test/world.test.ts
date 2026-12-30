import type { Door, Outfit } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { modelToWorld } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import { placedSeats } from '../src/seats.ts';
import type { MonsterSpawn, Sector, SectorNPC } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID, WorldError, buildWorld, doorContains, doorOpenAt, neighborSectors, outdoorDoorIds, resolveDoor, sectorAt } from '../src/world.ts';
import { TEST_REGISTRY, interiorSector, outdoorSector } from './support/worldFixture.ts';

const HALL = { id: 'hall-1', modelId: 'hall', x: 10, z: 10, yaw: 270, elevation: 0 };
const TOWN_DOOR: Door = { id: 'to-room', placement: 'hall-1', anchor: 'main', target: { sector: 'Room', door: 'exit' } };
const ROOM_DOOR: Door = { id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'Town', door: 'to-room' } };

/** A town with a hall and the room behind its door: one sound pair of doors. */
function town(overrides: Partial<Sector> = {}): Sector {
  return outdoorSector('Town', { x: 0, z: 0 }, { placements: [HALL], doors: [TOWN_DOOR], ...overrides });
}

function room(overrides: Partial<Sector> = {}): Sector {
  return interiorSector('Room', { placements: [{ id: 'door-1', modelId: 'door', x: 5, z: 9.9, yaw: 0, elevation: 0 }], doors: [ROOM_DOOR], ...overrides });
}

function guide(x: number, z: number): SectorNPC {
  return { id: 'guide', name: 'Guide', characterModelId: 'hero', x, z, facing: 0, dialog: [] };
}

function doorsOf(sectors: Sector[], name: string): string[] {
  const world = buildWorld(sectors, TEST_REGISTRY);
  const space = world.spaces.get(world.sectorSpace.get(name)!)!;
  return space.sectors.find((sector) => sector.name === name)!.doors.map((door) => door.id);
}

describe('buildWorld', () => {
  it('puts every outdoor sector in one space and each interior in its own', () => {
    const world = buildWorld([town(), outdoorSector('Meadow', { x: 0, z: -20 }), room()], TEST_REGISTRY);
    expect([...world.spaces.keys()]).toEqual([OUTDOOR_SPACE_ID, 'Room']);
    expect(world.spaces.get(OUTDOOR_SPACE_ID)!.sectors.map((sector) => sector.name)).toEqual(['Town', 'Meadow']);
    expect(Object.fromEntries(world.sectorSpace)).toEqual({ Town: OUTDOOR_SPACE_ID, Meadow: OUTDOOR_SPACE_ID, Room: 'Room' });
    expect(world.issues).toEqual([]);
    expect(doorsOf([town(), room()], 'Town')).toEqual(['to-room']);
  });

  it('throws on outdoor sectors that overlap, and accepts ones that touch', () => {
    expect(() => buildWorld([town(), outdoorSector('Meadow', { x: 10, z: 0 }), room()], TEST_REGISTRY)).toThrow(WorldError);
    expect(() => buildWorld([town(), outdoorSector('Meadow', { x: 20, z: 0 }), room()], TEST_REGISTRY)).not.toThrow();
  });

  it('throws on an outdoor sector the camera could see past', () => {
    const narrow = outdoorSector('Strip', { x: 0, z: 0 }, { size: { width: SOMNIO_CONSTANTS.minOutdoorSectorExtent - 0.1, depth: 20 } });
    expect(() => buildWorld([narrow], TEST_REGISTRY)).toThrow(/smaller than 16 meters/);
    expect(() => buildWorld([interiorSector('Closet', { size: { width: 3, depth: 3 } })], TEST_REGISTRY)).not.toThrow();
  });

  it('throws on a sector named like the outdoor space', () => {
    expect(() => buildWorld([interiorSector(OUTDOOR_SPACE_ID)], TEST_REGISTRY)).toThrow(/cannot be named/);
  });

  it('throws on a spawn a body cannot stand on, reading it relative to its sector', () => {
    const box = { id: 'box-1', modelId: 'box', x: 5, z: 5, yaw: 0, elevation: 0 };
    expect(() => buildWorld([interiorSector('Start', { placements: [box], spawn: { x: 5, z: 5, facing: 0 } })], TEST_REGISTRY)).toThrow(
      /spawn of sector Start/,
    );
    expect(() => buildWorld([outdoorSector('Start', { x: 100, z: 0 }, { spawn: { x: 5, z: 5, facing: 0 } })], TEST_REGISTRY)).not.toThrow();
  });

  it('throws on a spawn an NPC stands on, and accepts one in contact with it', () => {
    const start = (npcX: number): Sector => interiorSector('Start', { spawn: { x: 5, z: 5, facing: 0 }, npcs: [guide(npcX, 5)] });
    expect(() => buildWorld([start(5.3)], TEST_REGISTRY)).toThrow(/spawn of sector Start/);
    expect(() => buildWorld([start(5.4)], TEST_REGISTRY)).not.toThrow();
  });

  it('judges a spawn against an NPC where its sector puts it in the space', () => {
    const spawn = { x: 5, z: 5, facing: 0 };
    const east = (overrides: Partial<Sector> = {}): Sector => outdoorSector('East', { x: 20, z: 0 }, { npcs: [guide(5.3, 5)], ...overrides });
    // East's guide stands at (25.3, 5) in the space: on East's spawn at (25, 5), and nowhere near West's at (5, 5).
    expect(() => buildWorld([outdoorSector('West', { x: 0, z: 0 }), east({ spawn })], TEST_REGISTRY)).toThrow(/spawn of sector East/);
    expect(() => buildWorld([outdoorSector('West', { x: 0, z: 0 }, { spawn }), east()], TEST_REGISTRY)).not.toThrow();
  });

  it('reports a door whose target is missing and drops it', () => {
    const sectors = [town()];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'target door "exit" in Room does not exist' },
    ]);
    expect(doorsOf(sectors, 'Town')).toEqual([]);
  });

  it('reports a door whose target does not point back', () => {
    const sectors = [town(), room({ doors: [{ ...ROOM_DOOR, target: { sector: 'Town', door: 'other' } }] })];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'target door "exit" in Room does not point back' },
      { sector: 'Room', record: 'door', id: 'exit', message: 'target door "other" in Town does not exist' },
    ]);
  });

  it('reports a door that does not resolve, and its counterpart with it', () => {
    const sectors = [town({ doors: [{ ...TOWN_DOOR, anchor: 'side' }] }), room()];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'placement "hall-1" has no door anchor "side"' },
      { sector: 'Room', record: 'door', id: 'exit', message: 'target door "to-room" in Town is inert' },
    ]);
    expect(doorsOf(sectors, 'Room')).toEqual([]);
  });

  it('reports a door whose arrival point is blocked, and its counterpart with it', () => {
    const sectors = [town(), room({ blockers: [{ id: 'crate', x: 4.5, z: 8.6, width: 1, depth: 1, yaw: 0 }] })];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'target door "exit" in Room is inert' },
      { sector: 'Room', record: 'door', id: 'exit', message: 'the arrival point (5.00, 9.10) is not clear' },
    ]);
  });

  it('reports a door whose arrival point an NPC stands on, and its counterpart with it', () => {
    const sectors = [town(), room({ npcs: [guide(5.3, 9.1)] })];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'target door "exit" in Room is inert' },
      { sector: 'Room', record: 'door', id: 'exit', message: 'the arrival point (5.00, 9.10) is not clear' },
    ]);
    expect(doorsOf(sectors, 'Town')).toEqual([]);
  });

  it("reports a door whose arrival point lies within a nightmare's notice of a monster spawn's area once, and keeps it live", () => {
    // The room's door puts an arriving body at (5, 9.1); a Ghost notices within 3.84 m.
    const spawn = (id: string, depth: number): MonsterSpawn => ({ id, kind: 'ghost', x: 4, z: 7.5, width: 2, depth, maxAlive: 1, eliteChance: 0 });
    const spawned = (...monsterSpawns: MonsterSpawn[]): Sector[] => [town(), room({ monsterSpawns })];
    const inNotice = {
      sector: 'Room',
      record: 'door',
      id: 'exit',
      message: 'the arrival point (5.00, 9.10) lies within notice of monster spawn "spawn-1" in Room',
    };
    expect(buildWorld(spawned(spawn('spawn-1', 1)), TEST_REGISTRY).issues).toEqual([inNotice]);
    expect(doorsOf(spawned(spawn('spawn-1', 1)), 'Room')).toEqual(['exit']);
    expect(buildWorld(spawned(spawn('spawn-1', 1), spawn('spawn-2', 1)), TEST_REGISTRY).issues).toEqual([inNotice]);
    // 0.9 m from the area is beyond a strike's 0.85 m reach, and within notice all the same.
    expect(buildWorld(spawned(spawn('spawn-1', 0.7)), TEST_REGISTRY).issues).toEqual([inNotice]);
    // A spawn in another sector of the space notices the door too, measured in the space's coordinates:
    // the hall's door puts an arriving body 0.28 m north of Field.
    const field = outdoorSector('Field', { x: 100, z: -30 }, { monsterSpawns: [{ ...spawn('spawn-1', 1), x: 8.5, z: 0, width: 1 }] });
    const hallTown = town({ origin: { x: 100, z: -50 }, placements: [{ ...HALL, z: 17.5 }] });
    expect(buildWorld([hallTown, field, room()], TEST_REGISTRY).issues).toEqual([
      { sector: 'Town', record: 'door', id: 'to-room', message: 'the arrival point (109.10, -30.28) lies within notice of monster spawn "spawn-1" in Field' },
    ]);
    // A nightmare's center may stand EDGE_TOLERANCE past its area on either axis, so the notice is
    // measured from the widened area: along a side and diagonally off a corner, just within it and just beyond.
    const issueCount = (monsterSpawn: MonsterSpawn): number => buildWorld(spawned(monsterSpawn), TEST_REGISTRY).issues.length;
    const southEdge = (z: number): MonsterSpawn => ({ ...spawn('spawn-1', z - 1), z: 1 });
    expect([issueCount(southEdge(9.1 - 3.8405)), issueCount(southEdge(9.1 - 3.8415))]).toEqual([1, 0]);
    const cornerOff = (away: number): MonsterSpawn => ({ ...spawn('spawn-1', 9.1 - away), x: 0, z: 0, width: 5 - away });
    expect([issueCount(cornerOff(2.716)), issueCount(cornerOff(2.7166))]).toEqual([1, 0]);
    // A boss notices only inside its area, so an arrival outside it counts only within a strike's reach.
    const boss = (depth: number): MonsterSpawn => ({ ...spawn('spawn-1', depth), kind: 'necromancer' });
    expect([issueCount(boss(1)), issueCount(boss(0.7))]).toEqual([1, 0]);
    // An inert door is reported for what makes it inert, and for nothing more.
    expect(buildWorld([room({ monsterSpawns: [spawn('spawn-1', 1)] })], TEST_REGISTRY).issues).toEqual([
      { sector: 'Room', record: 'door', id: 'exit', message: 'target door "to-room" in Town does not exist' },
    ]);
  });

  it("reports each leg of a spawn's route a body of its kind cannot walk straight, its leg back to the first point included", () => {
    // A wall along x = 10 from z = 4 to z = 16, which the route walks round.
    const wall = { id: 'wall', x: 9.9, z: 4, width: 0.2, depth: 12, yaw: 0 };
    const issues = (route: Point[]): string[] => {
      const spawn: MonsterSpawn = { id: 'spawn-1', kind: 'wolf', x: 2, z: 2, width: 16, depth: 16, maxAlive: 1, eliteChance: 0, route };
      const field = outdoorSector('Field', { x: 0, z: 0 }, { blockers: [wall], monsterSpawns: [spawn] });
      return buildWorld([field], TEST_REGISTRY).issues.map((issue) => `${issue.record} ${issue.id}: ${issue.message}`);
    };
    const around = [
      { x: 2, z: 0 },
      { x: 14, z: 0 },
      { x: 14, z: 16 },
      { x: 2, z: 16 },
    ];
    expect(issues(around)).toEqual([]);
    expect(issues(around.toSpliced(2, 1))).toEqual(['monsterSpawn spawn-1: the route leg from (16.00, 2.00) to (4.00, 18.00) is no straight walk for a wolf']);
    expect(issues([...around.slice(1), around[0]!, { x: 2, z: 8 }])).toEqual([
      'monsterSpawn spawn-1: the route leg from (4.00, 10.00) to (16.00, 2.00) is no straight walk for a wolf',
    ]);
  });

  it('reports a route leg through a gap narrower than its body, though wider than its body less the path tolerance', () => {
    // A wolf's radius is 0.3 m: a slit in a wall along x = 10, centered on z = 10, of the given width.
    const issueCount = (gap: number): number => {
      const depth = 8 - gap / 2;
      const blockers = [
        { id: 'north', x: 9.9, z: 2, width: 0.2, depth, yaw: 0 },
        { id: 'south', x: 9.9, z: 18 - depth, width: 0.2, depth, yaw: 0 },
      ];
      const route = [
        { x: 2, z: 8 },
        { x: 14, z: 8 },
      ];
      const spawn: MonsterSpawn = { id: 'spawn-1', kind: 'wolf', x: 2, z: 2, width: 16, depth: 16, maxAlive: 1, eliteChance: 0, route };
      return buildWorld([outdoorSector('Field', { x: 0, z: 0 }, { blockers, monsterSpawns: [spawn] })], TEST_REGISTRY).issues.length;
    };
    expect([issueCount(0.61), issueCount(0.594)]).toEqual([0, 2]);
  });

  it('reports a seated NPC on no place of a seat, as when its chair was moved from under it, and the second of two on one', () => {
    const registry = bundledModelRegistry();
    const kitchen = (chairX: number, ...npcs: SectorNPC[]): Sector =>
      interiorSector('Kitchen', { placements: [{ id: 'chair-1', modelId: 'chair', x: chairX, z: 5, yaw: 90, elevation: 0 }], npcs });
    const issues = (sector: Sector): string[] => buildWorld([sector], registry).issues.map((issue) => `${issue.record} ${issue.id}: ${issue.message}`);
    const [seat] = placedSeats(kitchen(5), registry);
    const sitter = (id: string): SectorNPC => ({ ...guide(seat!.point.x, 5), id, pose: 'seated' });

    expect(issues(kitchen(5, sitter('cook')))).toEqual([]);
    expect(issues(kitchen(5.5, sitter('cook')))).toEqual([`npc cook: is seated at (${seat!.point.x}, 5), on no seat's place`]);
    expect(issues(kitchen(5, sitter('cook'), sitter('maid')))).toEqual(['npc maid: is seated on "chair-1", where "cook" sits already']);
  });

  it("reports an NPC's outfit no client draws: any on a model of its own, else each piece neither a hand nor its body draws, an NPC-only piece only in its row's slot", () => {
    const registry = {
      ...TEST_REGISTRY,
      handModels: [{ id: 'sword' as const, stem: 'HandSword', carry: 'blade' as const }],
      npcWear: [{ id: 'apron', slot: 'chest' as const, covers: [], wear: { default: 'WearApron' } }],
    };
    const issues = (npc: SectorNPC): string[] =>
      buildWorld([interiorSector('Bakery', { npcs: [npc] })], registry).issues.map((issue) => `${issue.record} ${issue.id}: ${issue.message}`);
    const baker = (outfit: Outfit): SectorNPC => ({ ...guide(5, 5), id: 'baker', outfit });

    expect(
      issues(
        baker([
          { slot: 'mainHand', baseId: 'sword', tier: 1 },
          { slot: 'chest', wearId: 'apron' },
        ]),
      ),
    ).toEqual([]);
    expect(
      issues(
        baker([
          { slot: 'offHand', baseId: 'moonstone', tier: 1 },
          { slot: 'head', baseId: 'cap', tier: 1 },
          { slot: 'chest', wearId: 'robe' },
        ]),
      ),
    ).toEqual([
      'npc baker: the registry draws nothing of its moonstone in offHand on the vigils',
      'npc baker: the registry draws nothing of its cap in head on the vigils',
      'npc baker: the registry draws nothing of its robe in chest on the vigils',
    ]);
    expect(issues(baker([{ slot: 'head', wearId: 'apron' }]))).toEqual(['npc baker: the registry draws nothing of its apron in head on the vigils']);
    expect(issues({ ...baker([{ slot: 'chest', wearId: 'apron' }]), characterModelId: 'ghost' })).toEqual([
      'npc baker: wears an outfit, but its model "ghost" is no people\'s body',
    ]);
  });

  it('carries the collision issues of every space', () => {
    const sectors = [town(), room({ placements: [...room().placements, { id: 'mystery-1', modelId: 'mystery', x: 2, z: 2, yaw: 0, elevation: 0 }] })];
    expect(buildWorld(sectors, TEST_REGISTRY).issues).toEqual([
      { sector: 'Room', record: 'placement', id: 'mystery-1', message: expect.stringContaining('not in the registry') },
    ]);
  });
});

/**
 * A client blends a sector's ground only with the sectors touching it, so two that do not touch
 * must stand clear of each other's blend: past the 4 m a background paints beyond its rect, plus the
 * gutter its raster reaches beyond.
 */
describe('the spacing of outdoor sectors', () => {
  it('reports two sectors standing 1 m apart under each of them, and still loads the world', () => {
    const west = outdoorSector('West', { x: 0, z: 0 });
    const east = outdoorSector('East', { x: 21, z: 0 });
    const world = buildWorld([west, east], TEST_REGISTRY);
    expect(world.issues).toEqual([
      { sector: 'West', record: 'sector', id: 'East', message: expect.stringContaining('0.64 m from East without touching it') },
      { sector: 'East', record: 'sector', id: 'West', message: expect.stringContaining('from West') },
    ]);
    expect(world.spaces.get(OUTDOOR_SPACE_ID)?.sectors).toHaveLength(2);
  });

  /** A flat 4.5 m rule would pass this layout: A's 2.56 m gutter at 0.64 m texels reaches within 1.95 m of C, and C's within 1.92 m of A, where B blends C in and A does not. */
  it('counts the gutter of a coarse raster', () => {
    const size = { width: 512, depth: 512 };
    const a = outdoorSector('A', { x: 0, z: 0 }, { size });
    const b = outdoorSector('B', { x: 512, z: 128 }, { size });
    const c = outdoorSector('C', { x: 0, z: 516.51 }, { size });
    const issues = buildWorld([a, b, c], TEST_REGISTRY).issues;
    expect(issues.map((issue) => `${issue.sector}/${issue.id}`)).toEqual(['A/C', 'C/A']);
    expect(issues[0]!.message).toContain('1.92 m');
  });

  it('reports nothing for sectors that touch, or that stand far enough apart', () => {
    const issues = buildWorld(
      [outdoorSector('A', { x: 0, z: 0 }), outdoorSector('B', { x: 20, z: 0 }), outdoorSector('C', { x: 44.33, z: 0 })],
      TEST_REGISTRY,
    ).issues;
    expect(issues).toEqual([]);
  });
});

describe('adjacency', () => {
  // The committed outdoor layout, whose origins and sizes are decimal meters that do not sum exactly, plus a sector touching only at a corner.
  const town = outdoorSector('Town', { x: 0, z: 0 }, { size: { width: 40.96, depth: 40.96 } });
  const meadow = outdoorSector('Meadow', { x: 5.12, z: -30.72 }, { size: { width: 30.72, depth: 30.72 } });
  const forest = outdoorSector('Forest', { x: 5.12, z: -61.44 }, { size: { width: 30.72, depth: 30.72 } });
  const corner = outdoorSector('Corner', { x: 40.96, z: -20 });
  const space = { id: OUTDOOR_SPACE_ID, sectors: [town, meadow, forest, corner] };

  it('finds the sectors sharing an edge or a corner, and no others', () => {
    expect(neighborSectors(space, 'Town')).toEqual([meadow, corner]);
    expect(neighborSectors(space, 'Meadow')).toEqual([town, forest]);
    expect(neighborSectors(space, 'Forest')).toEqual([meadow]);
    expect(neighborSectors(space, 'Nowhere')).toEqual([]);
  });

  it('finds the sector under a point', () => {
    expect(sectorAt(space, { x: 10, z: 5 })).toBe(town);
    expect(sectorAt(space, { x: 10, z: -5 })).toBe(meadow);
    expect(sectorAt(space, { x: 10, z: -35 })).toBe(forest);
    expect(sectorAt(space, { x: 0, z: -5 })).toBeUndefined();
  });
});

describe('resolveDoor', () => {
  it('puts the arrival point 0.8 m out of the doorway, facing away from it, in space coordinates', () => {
    const resolved = resolveDoor(town({ origin: { x: 100, z: -50 } }), TOWN_DOOR, TEST_REGISTRY)!;
    // The hall's door side points south at yaw 270; its anchor is 1.42 m out and 0.9 m along the front.
    expect(resolved.doorway.x).toBeCloseTo(100 + 10 - 0.9, 9);
    expect(resolved.doorway.z).toBeCloseTo(-50 + 10 + 1.42, 9);
    expect(resolved.arrival.x).toBeCloseTo(100 + 10 - 0.9, 9);
    expect(resolved.arrival.z).toBeCloseTo(-50 + 10 + 1.42 + 0.8, 9);
    expect(resolved.facing).toBe(0);
    expect(resolved.transform).toEqual({ x: 110, z: -40, yaw: 270 });
  });

  it('lays the trigger in front of the anchor: its width across, the trigger depth out', () => {
    const outward = resolveDoor(town(), TOWN_DOOR, TEST_REGISTRY)!.trigger;
    expect(outward.x).toBe(1.42);
    expect(outward.z).toBeCloseTo(0.14, 9);
    expect(outward.width).toBe(SOMNIO_CONSTANTS.doorTriggerDepth);
    expect(outward.depth).toBe(1.52);

    const inward = resolveDoor(room(), ROOM_DOOR, TEST_REGISTRY)!;
    expect(inward.trigger).toEqual({ x: -0.77, z: -SOMNIO_CONSTANTS.doorTriggerDepth, width: 1.54, depth: SOMNIO_CONSTANTS.doorTriggerDepth });
    expect(inward.arrival.x).toBeCloseTo(5, 9);
    expect(inward.arrival.z).toBeCloseTo(9.1, 9);
    expect(inward.facing).toBe(180);
  });

  it('is undefined for a missing placement, an unmapped model, and a missing anchor', () => {
    expect(resolveDoor(town({ placements: [] }), TOWN_DOOR, TEST_REGISTRY)).toBeUndefined();
    expect(resolveDoor(town({ placements: [{ ...HALL, modelId: 'mystery' }] }), TOWN_DOOR, TEST_REGISTRY)).toBeUndefined();
    expect(resolveDoor(town(), { ...TOWN_DOOR, anchor: 'side' }, TEST_REGISTRY)).toBeUndefined();
  });
});

describe('doorContains', () => {
  it.each([270, 30])('follows the placement at yaw %i', (yaw) => {
    const hall = { ...HALL, yaw };
    const resolved = resolveDoor(town({ placements: [hall] }), TOWN_DOOR, TEST_REGISTRY)!;
    const inside = modelToWorld(hall, { x: 1.8, z: 0.9 });
    const beyond = modelToWorld(hall, { x: 2.1, z: 0.9 });
    expect(doorContains(resolved, inside, 0)).toBe(true);
    expect(doorContains(resolved, beyond, 0)).toBe(false);
    expect(doorContains(resolved, beyond, SOMNIO_CONSTANTS.doorUseSlack)).toBe(true);
    // The arrival point lies outside the trigger, so an arriving body does not turn straight back.
    expect(doorContains(resolved, resolved.arrival, 0)).toBe(false);
  });
});

describe('doorOpenAt', () => {
  const HOUR = 3600;

  it('opens a door at every hour, and a nightOnly door from the sun going down at 20:00 to its rising', () => {
    const hours = [0, 5.5, 6, 12, 19.5, 20, 23.5];
    expect(hours.map((hour) => doorOpenAt(TOWN_DOOR, hour * HOUR))).toEqual([true, true, true, true, true, true, true]);
    expect(hours.map((hour) => doorOpenAt({ ...TOWN_DOOR, nightOnly: true }, hour * HOUR))).toEqual([true, true, false, false, false, true, true]);
  });
});

describe('outdoorDoorIds', () => {
  it("names a room's doors that lead outdoors, and none of an outdoor sector's or a room's that lead to another room", () => {
    const cellarDoor: Door = { id: 'to-cellar', placement: 'door-1', anchor: 'main', target: { sector: 'Cellar', door: 'exit' } };
    const hall = room({ doors: [cellarDoor, ROOM_DOOR] });
    const cellar = interiorSector('Cellar', { doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'Room', door: 'to-cellar' } }] });
    const sectors = [town(), hall, cellar];

    expect(outdoorDoorIds(hall, sectors)).toEqual(['exit']);
    expect(outdoorDoorIds(cellar, sectors)).toEqual([]);
    expect(
      outdoorDoorIds(outdoorSector('Field', { x: 20, z: 0 }, { doors: [{ ...TOWN_DOOR, target: { sector: 'Town', door: 'to-field' } }] }), sectors),
    ).toEqual([]);
  });
});
