import { describe, expect, it } from 'vitest';
import { CONTACT_TOLERANCE, buildSpaceCollision, collisionNear, isLegalMove, npcBodies } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { modelToWorld } from '../src/geometry.ts';
import type { Point, Rect } from '../src/geometry.ts';
import { LAND_CELL_METERS, LAND_TABLE, SEASONS, SEASON_CELLS, keeperOf, landCell, ringOf, seasonTier } from '../src/lands.ts';
import type { Land, LandSeason, SeasonCells } from '../src/lands.ts';
import { tierBand } from '../src/levels.ts';
import { bundledModelRegistry } from '../src/modelRegistry.ts';
import type { ModelRegistry } from '../src/modelRegistry.ts';
import { BOSS_MOVES, bossMoves, bossSummons, monsterKind } from '../src/monsterKinds.ts';
import type { MonsterKindId } from '../src/monsterKinds.ts';
import { QUESTS } from '../src/quests.ts';
import type { Quest } from '../src/quests.ts';
import { npcEntityId, sectorRect } from '../src/sector.ts';
import type { MonsterSpawn, Sector, SectorNPC } from '../src/sector.ts';
import { OUTDOOR_SPACE_ID, buildWorld } from '../src/world.ts';
import { LEGACY_LANDS } from './support/legacyLands.ts';
import { SECTOR_FIXTURE_NAMES, loadSectorFixtures } from './support/sectorFixture.ts';
import { TEST_REGISTRY, interiorSector, outdoorSector } from './support/worldFixture.ts';

/**
 * What the land table promises of the committed world. Each check returns what breaks it, so a
 * small world of its own proves the check catches what it is for. That covers cases the committed
 * table never meets, since it reaches no further than summer.
 */

/** The one room that keeps nightmares and is no land of a season: the Arena, whose bounty is handed in at the board. */
const ARENA = 'EdariaArena';

const EDARIA_CELL: Point = { x: 0, z: 0 };

type Lands = Readonly<Record<string, Land>>;
type Givers = Readonly<Record<string, Pick<Quest, 'giver'>>>;

/** Whether the two are the same season, turn, or the Sleeper's dungeon, a turn whichever way round its two seasons are named. */
function sameSeason(a: LandSeason, b: LandSeason): boolean {
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return a.turn.every((season) => b.turn.includes(season));
}

/** Whether one of the two is a turn naming the other, a season. */
function turnOf(a: LandSeason, b: LandSeason): boolean {
  const names = (turn: LandSeason, season: LandSeason): boolean =>
    typeof turn !== 'string' && typeof season === 'string' && (turn.turn as readonly string[]).includes(season);
  return names(a, b) || names(b, a);
}

function sameCell(a: Point, b: Point): boolean {
  return a.x === b.x && a.z === b.z;
}

function cellRing(cell: Point): number {
  return Math.max(Math.abs(cell.x), Math.abs(cell.z));
}

/** The kinds a sector keeps: those its spawns name, and the kinds each of its bosses brings into its fight. */
function keptKinds(sector: Sector): Set<MonsterKindId> {
  const kinds = new Set<MonsterKindId>();
  for (const spawn of sector.monsterSpawns) {
    kinds.add(spawn.kind);
    const moves = bossMoves(spawn.kind);
    for (const summoned of moves === undefined ? [] : bossSummons(moves)) kinds.add(summoned);
  }
  return kinds;
}

const SUMMONED = new Set<MonsterKindId>(Object.values(BOSS_MOVES).flatMap((moves) => bossSummons(moves)));

/** A kind neither a boss nor one a boss brings into its fight. */
function ordinary(kind: MonsterKindId): boolean {
  return bossMoves(kind) === undefined && !SUMMONED.has(kind);
}

/** The first outdoor sector the sector's doors lead to, through as many rooms as it takes: the sector itself outdoors. */
function firstOutdoorLand(sector: Sector, byName: ReadonlyMap<string, Sector>): Sector | undefined {
  const seen = new Set([sector.name]);
  const queue = [sector];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    if (next.kind === 'outdoor') return next;
    for (const door of next.doors) {
      const target = byName.get(door.target.sector);
      if (target === undefined || seen.has(target.name)) continue;
      seen.add(target.name);
      queue.push(target);
    }
  }
  return undefined;
}

/**
 * Every sector that keeps nightmares is a land of the table, a legacy land, or the Arena, and none
 * is both. Every cell holds a land of its season, and both lists name only sectors.
 */
function coverageIssues(lands: Lands, legacy: readonly string[], seasonCells: readonly SeasonCells[], sectors: readonly Sector[]): string[] {
  const issues: string[] = [];
  const names = new Set(sectors.map((sector) => sector.name));
  for (const name of [...Object.keys(lands), ...legacy]) {
    if (!names.has(name)) issues.push(`${name} is no sector`);
  }
  for (const name of legacy) {
    if (Object.hasOwn(lands, name)) issues.push(`${name} is both a land and a legacy land`);
  }
  for (const sector of sectors) {
    if (sector.monsterSpawns.length === 0 || Object.hasOwn(lands, sector.name) || legacy.includes(sector.name) || sector.name === ARENA) continue;
    issues.push(`${sector.name} keeps nightmares but is no land`);
  }
  for (const { season, cells } of seasonCells) {
    for (const cell of cells) {
      const held = sectors.some(
        (sector) =>
          sector.kind === 'outdoor' && sameCell(landCell(sector), cell) && lands[sector.name] !== undefined && sameSeason(lands[sector.name]!.season, season),
      );
      if (!held) issues.push(`cell (${cell.x}, ${cell.z}) holds no land of its season`);
    }
  }
  return issues;
}

/** Every kind a land keeps, its bosses' summons included, is of its season's tier. */
function tierIssues(lands: Lands, sectors: readonly Sector[]): string[] {
  return sectors.flatMap((sector) => {
    const land = lands[sector.name];
    if (land === undefined) return [];
    const tier = seasonTier(land.season);
    return [...keptKinds(sector)].filter((kind) => monsterKind(kind).tier !== tier).map((kind) => `${sector.name} keeps ${kind}, not of tier ${tier}`);
  });
}

/** No other land keeps a kind a land keeps. A room is of the land its doors lead to, so its kinds may live on both sides of its door. */
function sharedKindIssues(lands: Lands, sectors: readonly Sector[]): string[] {
  const byName = new Map(sectors.map((sector) => [sector.name, sector]));
  const outdoors = new Map(sectors.map((sector) => [sector, firstOutdoorLand(sector, byName) ?? sector]));
  return sectors.flatMap((sector) => {
    if (lands[sector.name] === undefined) return [];
    const kinds = keptKinds(sector);
    return sectors.flatMap((other) =>
      outdoors.get(other) === outdoors.get(sector)
        ? []
        : [...keptKinds(other)].filter((kind) => kinds.has(kind)).map((kind) => `${sector.name} shares ${kind} with ${other.name}`),
    );
  });
}

/** Each land of the table with its season, the ring it lies in, and the ordinary kinds it keeps. An interior lies in the ring of the land its doors lead to. */
function placedLands(lands: Lands, sectors: readonly Sector[]): { name: string; season: LandSeason; ring: number; kinds: MonsterKindId[] }[] {
  const byName = new Map(sectors.map((sector) => [sector.name, sector]));
  return sectors.flatMap((sector) => {
    const land = lands[sector.name];
    const outdoor = firstOutdoorLand(sector, byName);
    if (land === undefined || outdoor === undefined) return [];
    return [{ name: sector.name, season: land.season, ring: ringOf(outdoor), kinds: [...keptKinds(sector)].filter(ordinary) }];
  });
}

/**
 * In each season or turn, every ordinary kind of a land further out has more health and a harder
 * strike than every ordinary kind of a land nearer in.
 */
function ringIssues(lands: Lands, sectors: readonly Sector[]): string[] {
  const placed = placedLands(lands, sectors);
  const issues: string[] = [];
  for (const outer of placed) {
    for (const inner of placed) {
      if (outer.ring <= inner.ring || !sameSeason(outer.season, inner.season)) continue;
      for (const kind of outer.kinds) {
        for (const nearer of inner.kinds) {
          const [out, inn] = [monsterKind(kind), monsterKind(nearer)];
          if (out.health <= inn.health || out.damage <= inn.damage) issues.push(`${kind} of ${outer.name} does not out-stat ${nearer} of ${inner.name}`);
        }
      }
    }
  }
  return issues;
}

/**
 * Every kind a sector keeps, its bosses and their summons included, stands at a level within the
 * band of its land's season, or of its own tier outside the table. In each season or turn, every
 * ordinary kind of a land further out stands at least as high as every ordinary kind of a land
 * nearer in.
 */
function levelIssues(lands: Lands, sectors: readonly Sector[]): string[] {
  const issues = sectors.flatMap((sector) => {
    const land = lands[sector.name];
    return [...keptKinds(sector)].flatMap((kind) => {
      const { level, tier } = monsterKind(kind);
      const { first, last } = tierBand(land === undefined ? tier : seasonTier(land.season));
      return level < first || level > last ? [`${kind} of ${sector.name} stands at level ${level}, outside ${first} to ${last}`] : [];
    });
  });
  const placed = placedLands(lands, sectors);
  for (const outer of placed) {
    for (const inner of placed) {
      if (outer.ring <= inner.ring || !sameSeason(outer.season, inner.season)) continue;
      for (const kind of outer.kinds) {
        for (const nearer of inner.kinds) {
          if (monsterKind(kind).level < monsterKind(nearer).level) issues.push(`${kind} of ${outer.name} stands below ${nearer} of ${inner.name}`);
        }
      }
    }
  }
  return issues;
}

/**
 * A boss stands at the level of the strongest ordinary kind of its lair: the sectors whose first
 * outdoor land is its own sector's, that land included.
 */
function bossLevelIssues(sectors: readonly Sector[]): string[] {
  const byName = new Map(sectors.map((sector) => [sector.name, sector]));
  return sectors.flatMap((sector) => {
    const outdoor = firstOutdoorLand(sector, byName);
    const lair = sectors.filter((other) => other === sector || (outdoor !== undefined && firstOutdoorLand(other, byName) === outdoor));
    const levels = lair.flatMap((room) => [...keptKinds(room)].filter(ordinary).map((kind) => monsterKind(kind).level));
    return sector.monsterSpawns.flatMap(({ kind }) => {
      const { level } = monsterKind(kind);
      if (bossMoves(kind) === undefined) return [];
      if (levels.length === 0) return [`${kind} of ${sector.name} has no ordinary kind in its lair`];
      const strongest = Math.max(...levels);
      return level === strongest ? [] : [`${kind} of ${sector.name} stands at level ${level}, its lair's strongest kind at ${strongest}`];
    });
  });
}

/**
 * Each land's keeper is an NPC who greets and gives a quest, standing in the land itself outdoors,
 * in the first outdoor land an interior's doors lead to, and inside the dungeon for a room of it.
 */
function keeperIssues(lands: Lands, sectors: readonly Sector[], quests: Givers): string[] {
  const byName = new Map(sectors.map((sector) => [sector.name, sector]));
  const npcs = new Map<string, { sector: Sector; npc: SectorNPC }>();
  for (const sector of sectors) {
    for (const npc of sector.npcs) npcs.set(npcEntityId(sector.name, npc.id), { sector, npc });
  }
  return sectors.flatMap((sector) => {
    const land = lands[sector.name];
    if (land === undefined) return [];
    const issues: string[] = [];
    const keeper = npcs.get(land.keeper);
    if (keeper === undefined) return [`${sector.name}'s keeper ${land.keeper} is no NPC`];
    if (land.season === 'sleeper') {
      if (lands[keeper.sector.name]?.season !== 'sleeper') issues.push(`${sector.name}'s keeper stands outside the dungeon`);
    } else if (keeper.sector !== firstOutdoorLand(sector, byName)) {
      issues.push(`${sector.name}'s keeper stands in ${keeper.sector.name}`);
    }
    if ((keeper.npc.greeting ?? '').trim() === '') issues.push(`${sector.name}'s keeper says no greeting`);
    if (!Object.values(quests).some((quest) => quest.giver === land.keeper)) issues.push(`${sector.name}'s keeper gives no quest`);
    return issues;
  });
}

/** Each outdoor land lies in a cell its season or turn holds. */
function cellIssues(lands: Lands, seasonCells: readonly SeasonCells[], sectors: readonly Sector[]): string[] {
  return sectors.flatMap((sector) => {
    const land = lands[sector.name];
    if (land === undefined || sector.kind !== 'outdoor') return [];
    const cell = landCell(sector);
    const held = seasonCells.some(({ season, cells }) => sameSeason(season, land.season) && cells.some((each) => sameCell(each, cell)));
    return held ? [] : [`${sector.name} lies in cell (${cell.x}, ${cell.z}), which its season does not hold`];
  });
}

/** A point in the frame of an edge: how far along it from its start, and how far across it outward. */
interface FramePoint {
  along: number;
  across: number;
}

/** Where a line of constant `across` meets the line through `p` and `q` moved `offset` to either side, as `along` values: none where the two are parallel. */
function lineRoots(p: FramePoint, q: FramePoint, offset: number, across: number): number[] {
  const along = q.along - p.along;
  const rise = q.across - p.across;
  if (rise === 0) return [];
  const length = Math.hypot(along, rise);
  const normal = { along: -rise / length, across: along / length };
  return (offset === 0 ? [0] : [offset, -offset]).map((shift) => {
    const share = (across - p.across - normal.across * shift) / rise;
    return p.along + share * along + normal.along * shift;
  });
}

/** Where a line of constant `across` meets the circle of `radius` round `center`, as `along` values. */
function circleRoots(center: FramePoint, radius: number, across: number): number[] {
  const off = across - center.across;
  if (radius <= 0 || Math.abs(off) > radius) return [];
  const half = Math.sqrt(radius * radius - off * off);
  return [center.along - half, center.along + half];
}

/** Where a line of constant `across` meets the outline of the polygon or segment grown by `reach`, among other points: its corners' circles and its sides' lines moved `reach` out. */
function outlineRoots(corners: readonly FramePoint[], reach: number, across: number): number[] {
  const sides =
    corners.length === 2 ? [[corners[0]!, corners[1]!] as const] : corners.map((corner, index) => [corner, corners[(index + 1) % corners.length]!] as const);
  return [...corners.flatMap((corner) => circleRoots(corner, reach, across)), ...sides.flatMap(([p, q]) => lineRoots(p, q, reach, across))];
}

function rectCorners(rect: Rect): Point[] {
  const [west, north, east, south] = [rect.x, rect.z, rect.x + rect.width, rect.z + rect.depth];
  return [
    { x: west, z: north },
    { x: east, z: north },
    { x: east, z: south },
    { x: west, z: south },
  ];
}

/**
 * An edge of an outdoor land is open where it leads into its own season or turn, into Edaria, or,
 * with both cells within the second ring, between a season and a turn of it. No step across any
 * other edge is legal, whether out over a season's rim or over a seam between seasons. Each stretch
 * of such an edge a dreamer's center could pass over is reported.
 *
 * Every walk across passes over the edge, at whatever slant it was approached from, and `isLegalMove`
 * judges every point a move passes at no less than its path radius, inside the space and clear of
 * every feature and NPC. So a point of the edge clear at that radius is where any crossing can be,
 * and none is where none is. The space's own outline counts among the features, so an edge with
 * nothing beyond it is never crossed. Whether a point is clear changes only where the edge meets a
 * feature's or an NPC's outline grown by that radius. Every such point is tried, and one point
 * between each two, between which nothing changes, so no opening is missed however narrow.
 */
function edgeIssues(lands: Lands, seasonCells: readonly SeasonCells[], sectors: readonly Sector[], registry: ModelRegistry): string[] {
  const seasonAt = (cell: Point): LandSeason | undefined => seasonCells.find(({ cells }) => cells.some((each) => sameCell(each, cell)))?.season;
  const closed = sectors.flatMap((sector) => {
    const land = lands[sector.name];
    if (land === undefined || sector.kind !== 'outdoor') return [];
    const cell = landCell(sector);
    const sides = [
      { x: 1, z: 0, name: 'east' },
      { x: -1, z: 0, name: 'west' },
      { x: 0, z: 1, name: 'south' },
      { x: 0, z: -1, name: 'north' },
    ];
    return sides.flatMap((side) => {
      const across = { x: cell.x + side.x, z: cell.z + side.z };
      const beyond = seasonAt(across);
      const open =
        sameCell(across, EDARIA_CELL) ||
        (beyond !== undefined && (sameSeason(beyond, land.season) || (turnOf(beyond, land.season) && cellRing(cell) <= 2 && cellRing(across) <= 2)));
      return open ? [] : [{ sector, side }];
    });
  });
  if (closed.length === 0) return [];
  const space = buildWorld(sectors, registry).spaces.get(OUTDOOR_SPACE_ID)!;
  const collision = buildSpaceCollision(space, registry);
  const npcs = npcBodies(space);
  const pathRadius = SOMNIO_CONSTANTS.playerRadius - SOMNIO_CONSTANTS.pathTolerance;
  return closed.flatMap(({ sector, side }) => {
    const rect = sectorRect(sector);
    const length = side.x === 0 ? rect.width : rect.depth;
    const start = { x: side.x > 0 ? rect.x + rect.width : rect.x, z: side.z > 0 ? rect.z + rect.depth : rect.z };
    const along = { x: Math.abs(side.z), z: Math.abs(side.x) };
    const pointAt = (at: number): Point => ({ x: start.x + along.x * at, z: start.z + along.z * at });
    const frame = (point: Point): FramePoint => ({
      along: (point.x - start.x) * along.x + (point.z - start.z) * along.z,
      across: (point.x - start.x) * side.x + (point.z - start.z) * side.z,
    });
    const end = pointAt(length);
    const near = collisionNear(
      collision,
      { x: Math.min(start.x, end.x), z: Math.min(start.z, end.z), width: Math.abs(end.x - start.x), depth: Math.abs(end.z - start.z) },
      pathRadius,
    );
    const solids = [
      ...near.edges.map(({ a, b }) => [a, b]),
      ...near.blockers.map(({ transform, rect }) => rectCorners(rect).map((corner) => modelToWorld(transform, corner))),
      ...near.models.flatMap((model) => [
        ...model.colliders.map((collider) => rectCorners(collider).map((corner) => modelToWorld(model.transform, corner))),
        ...model.ledges.map(({ a, b }) => [modelToWorld(model.transform, a), modelToWorld(model.transform, b)]),
      ]),
    ].map((corners) => corners.map(frame));
    const roots = [
      ...solids.flatMap((corners) => outlineRoots(corners, pathRadius - CONTACT_TOLERANCE, 0)),
      ...npcs.flatMap((npc) => circleRoots(frame(npc), pathRadius + npc.radius - CONTACT_TOLERANCE, 0)),
    ];
    const marks = [...new Set([0, length, ...roots.filter((root) => root > 0 && root < length)])].sort((a, b) => a - b);
    const tried = marks.flatMap((mark, index) => (index === 0 ? [mark] : [(marks[index - 1]! + mark) / 2, mark]));
    // A move that ends where it starts judges that point alone, at the radius it is given.
    const passable = (at: number): boolean => isLegalMove(collision, pointAt(at), pointAt(at), pathRadius, npcs);
    const shown = (at: number): string => {
      const point = pointAt(at);
      return `(${point.x.toFixed(3)}, ${point.z.toFixed(3)})`;
    };
    const stretches: { first: number; last: number }[] = [];
    let open = false;
    for (const at of tried) {
      const legal = passable(at);
      if (legal && open) stretches.at(-1)!.last = at;
      else if (legal) stretches.push({ first: at, last: at });
      open = legal;
    }
    return stretches.map(({ first, last }) => `${sector.name} is left ${side.name}ward between ${shown(first)} and ${shown(last)}`);
  });
}

describe('the land table', () => {
  const sectors = loadSectorFixtures();
  const lands: Lands = LAND_TABLE;

  it('covers every sector that keeps nightmares, and every cell of the seasons', () => {
    expect(coverageIssues(lands, LEGACY_LANDS, SEASON_CELLS, sectors)).toEqual([]);
  });

  it("holds every land's nightmares, its bosses' summons included, to its season's tier", () => {
    expect(tierIssues(lands, sectors)).toEqual([]);
  });

  it('gives every land nightmare kinds no other land keeps, its own rooms aside', () => {
    expect(sharedKindIssues(lands, sectors)).toEqual([]);
  });

  it("makes each season's nightmares tougher ring by ring", () => {
    expect(ringIssues(lands, sectors)).toEqual([]);
  });

  it("stands every land's nightmares within their band's levels, rising ring by ring", () => {
    expect(levelIssues(lands, sectors)).toEqual([]);
  });

  it('stands every boss at the level of the strongest kind of its lair', () => {
    expect(bossLevelIssues(sectors)).toEqual([]);
  });

  it('gives every land a keeper who greets and gives a quest, standing where the land is kept', () => {
    expect(keeperIssues(LAND_TABLE, sectors, QUESTS)).toEqual([]);
  });

  it("lays every outdoor land in a cell of its season's", () => {
    expect(cellIssues(lands, SEASON_CELLS, sectors)).toEqual([]);
  });

  it("refuses every step out over a season's rim or across a seam", () => {
    expect(edgeIssues(lands, SEASON_CELLS, sectors, bundledModelRegistry())).toEqual([]);
  });

  it("stands the quests of a land in summer's outer rings that ask for no nightmare at its lowest nightmares, and leaves every other land's to its season", () => {
    for (const { name, season, ring, kinds } of placedLands(lands, sectors)) {
      const { questLevel } = lands[name]!;
      const lowest = Math.min(...kinds.map((kind) => monsterKind(kind).level));
      const outer = season === 'summer' && ring >= 3 && sectors.find((sector) => sector.name === name)!.kind === 'outdoor';
      expect(questLevel, name).toBe(outer ? lowest : undefined);
    }
  });

  it('names a keeper only for a land of the table', () => {
    const table: Lands = LAND_TABLE;
    for (const name of SECTOR_FIXTURE_NAMES) expect(keeperOf(name)).toBe(table[name]?.keeper);
  });
});

describe('the land checks', () => {
  const cell = (x: number, z: number): Point => ({ x: x * LAND_CELL_METERS, z: z * LAND_CELL_METERS });
  const size = { width: LAND_CELL_METERS, depth: LAND_CELL_METERS };
  const spawn = (kind: MonsterKindId): MonsterSpawn => ({ id: `spawn-${kind}`, kind, x: 1, z: 1, width: 4, depth: 4, maxAlive: 1, eliteChance: 0 });
  const keeper = (greeting?: string): SectorNPC => ({
    id: 'keeper',
    name: 'Keeper',
    characterModelId: 'hero',
    x: 20,
    z: 20,
    facing: 0,
    dialog: [],
    ...(greeting === undefined ? {} : { greeting }),
  });
  const door = (to: string) => ({ id: `to-${to.toLowerCase()}`, placement: 'door-1', anchor: 'main', target: { sector: to, door: 'exit' } });
  const outdoor = (name: string, at: Point, overrides: Partial<Sector> = {}) => outdoorSector(name, at, { size, ...overrides });
  const spring = (keeperIn: string): Land => ({ season: 'spring', keeper: npcEntityId(keeperIn, 'keeper') });

  it('reads the tier of a season, of a turn as the lower of its two, and of the dungeon', () => {
    expect(([...SEASONS, 'sleeper'] as const).map((season) => seasonTier(season))).toEqual([1, 2, 3, 4, 5]);
    expect(seasonTier({ turn: ['autumn', 'summer'] })).toBe(2);
  });

  it('places an outdoor land by the cell holding its center, a ring out for each cell, diagonals too', () => {
    const inset = outdoorSector('Inset', { x: -30.72, z: 5.12 }, { size: { width: 30.72, depth: 30.72 } });
    expect(landCell(inset)).toEqual({ x: -1, z: 0 });
    expect(ringOf(outdoor('Far', cell(2, -3)))).toBe(3);
    expect(ringOf(outdoor('Home', cell(0, 0)))).toBe(0);
  });

  it('finds a sector that keeps nightmares outside both lists, a list naming no sector, and a cell with no land', () => {
    const sectors = [outdoor('Bloom', cell(1, 0), { monsterSpawns: [spawn('ghost')] }), interiorSector(ARENA, { monsterSpawns: [spawn('ghost')] })];
    expect(coverageIssues({}, [], [], sectors)).toEqual(['Bloom keeps nightmares but is no land']);
    expect(coverageIssues({}, ['Bloom'], [], sectors)).toEqual([]);
    expect(coverageIssues({ Gone: spring('Gone') }, ['Bloom', 'Lost'], [], sectors)).toEqual(['Gone is no sector', 'Lost is no sector']);
    expect(coverageIssues({ Bloom: spring('Bloom') }, ['Bloom'], [], sectors)).toEqual(['Bloom is both a land and a legacy land']);
    const cells: SeasonCells[] = [
      {
        season: 'spring',
        cells: [
          { x: 1, z: 0 },
          { x: 2, z: 0 },
        ],
      },
    ];
    expect(coverageIssues({ Bloom: spring('Bloom') }, [], cells, sectors)).toEqual(['cell (2, 0) holds no land of its season']);
  });

  it("finds a kind of another tier than its land's season, a boss's summons included", () => {
    const sectors = [
      outdoor('Bloom', cell(1, 0), { monsterSpawns: [spawn('ghost'), spawn('wolf')] }),
      interiorSector('Lair', { monsterSpawns: [spawn('necromancer')] }),
    ];
    expect(tierIssues({ Bloom: spring('Bloom') }, sectors)).toEqual(['Bloom keeps wolf, not of tier 1']);
    expect(tierIssues({ Lair: { season: 'autumn', keeper: '' } }, sectors)).toEqual([]);
    expect(tierIssues({ Lair: { season: { turn: ['summer', 'autumn'] }, keeper: '' } }, sectors)).toEqual([
      'Lair keeps necromancer, not of tier 2',
      'Lair keeps skeleton-minion, not of tier 2',
    ]);
  });

  it("finds a kind a land shares with another sector, a boss's summons included", () => {
    const sectors = [
      outdoor('Bones', cell(-2, 0), { monsterSpawns: [spawn('skeleton-minion')] }),
      interiorSector('Lair', { monsterSpawns: [spawn('necromancer')] }),
    ];
    expect(sharedKindIssues({ Lair: { season: 'autumn', keeper: '' } }, sectors)).toEqual(['Lair shares skeleton-minion with Bones']);
  });

  it('finds an ordinary kind further out that a kind nearer in matches, leaving bosses and their summons out and taking the ring of an interior from its door', () => {
    const near = outdoor('Near', cell(-1, 0), { monsterSpawns: [spawn('skeleton-warrior')] });
    const far = outdoor('Far', cell(-2, 0), { monsterSpawns: [spawn('ghost')] });
    const autumn: Land = { season: 'autumn', keeper: '' };
    expect(ringIssues({ Near: autumn, Far: autumn }, [near, far])).toEqual(['ghost of Far does not out-stat skeleton-warrior of Near']);
    expect(ringIssues({ Near: autumn, Far: { season: 'summer', keeper: '' } }, [near, far])).toEqual([]);
    const lair = interiorSector('Lair', { doors: [door('Far')], monsterSpawns: [spawn('necromancer')] });
    const cellar = interiorSector('Cellar', { doors: [door('Far')], monsterSpawns: [spawn('boar')] });
    expect(ringIssues({ Near: autumn, Lair: autumn }, [near, far, lair])).toEqual([]);
    expect(ringIssues({ Near: autumn, Cellar: autumn }, [near, far, cellar])).toEqual(['boar of Cellar does not out-stat skeleton-warrior of Near']);
  });

  it("finds a kind outside its land's band or its tier's, and one further out standing below one nearer in, taking the ring of an interior from its door", () => {
    const near = outdoor('Near', cell(1, 0), { monsterSpawns: [spawn('bloom-thrall')] });
    const far = outdoor('Far', cell(2, 0), { monsterSpawns: [spawn('meadow-hare')] });
    const graves = outdoor('Graves', cell(-2, 0), { monsterSpawns: [spawn('wolf')] });
    expect(levelIssues({ Near: spring('Near'), Far: spring('Far') }, [near, far])).toEqual(['meadow-hare of Far stands below bloom-thrall of Near']);
    expect(levelIssues({ Near: spring('Near'), Far: { season: 'summer', keeper: '' } }, [near, far])).toEqual([
      'meadow-hare of Far stands at level 1, outside 7 to 12',
    ]);
    expect(levelIssues({}, [near, far, graves])).toEqual([]);
    expect(levelIssues({ Graves: { season: 'autumn', keeper: '' } }, [graves])).toEqual(['wolf of Graves stands at level 8, outside 13 to 18']);
    const cellar = interiorSector('Cellar', { doors: [door('Near')], monsterSpawns: [spawn('meadow-hare')] });
    expect(levelIssues({ Far: spring('Far'), Cellar: spring('Near') }, [near, far, cellar])).toEqual([]);
  });

  it("finds a boss standing off the level of its lair's strongest kind, counting the rooms that open from its land and the land itself, never its summons", () => {
    const bones = outdoor('Bones', cell(-2, 0), { monsterSpawns: [spawn('skeleton-minion')] });
    const crypt = interiorSector('Crypt', { doors: [door('Bones')], monsterSpawns: [spawn('skeleton-warrior')] });
    const lair = interiorSector('Lair', { doors: [door('Crypt')], monsterSpawns: [spawn('necromancer')] });
    expect(bossLevelIssues([bones, crypt, lair])).toEqual([]);
    const sty = outdoor('Sty', cell(-2, 0), { monsterSpawns: [spawn('boar')] });
    const elsewhere = outdoor('Elsewhere', cell(-3, 0), { monsterSpawns: [spawn('skeleton-warrior')] });
    const byTheSty = interiorSector('Lair', { doors: [door('Sty')], monsterSpawns: [spawn('necromancer')] });
    expect(bossLevelIssues([sty, byTheSty, elsewhere])).toEqual(["necromancer of Lair stands at level 18, its lair's strongest kind at 10"]);
    expect(bossLevelIssues([bones, interiorSector('Lair', { doors: [door('Bones')], monsterSpawns: [spawn('necromancer')] })])).toEqual([
      'necromancer of Lair has no ordinary kind in its lair',
    ]);
  });

  it('finds a keeper who is no NPC, stands elsewhere, says no greeting, or gives no quest', () => {
    const bloom = outdoor('Bloom', cell(1, 0), { npcs: [keeper('Welcome.')] });
    const hive = interiorSector('Hive', { doors: [door('Cellar')] });
    const cellar = interiorSector('Cellar', { doors: [door('Bloom')] });
    const sectors = [bloom, hive, cellar, outdoor('Hush', cell(2, 0), { npcs: [keeper()] })];
    const quests: Givers = { errand: { giver: npcEntityId('Bloom', 'keeper') } };
    expect(keeperIssues({ Bloom: spring('Bloom'), Hive: spring('Bloom') }, sectors, quests)).toEqual([]);
    expect(keeperIssues({ Bloom: spring('Nowhere') }, sectors, quests)).toEqual(["Bloom's keeper npc:Nowhere/keeper is no NPC"]);
    expect(keeperIssues({ Hive: spring('Hush') }, sectors, quests)).toEqual([
      "Hive's keeper stands in Hush",
      "Hive's keeper says no greeting",
      "Hive's keeper gives no quest",
    ]);
    expect(keeperIssues({ Bloom: spring('Bloom') }, sectors, {})).toEqual(["Bloom's keeper gives no quest"]);
    const deep = interiorSector('Deep', { doors: [door('Bloom')], npcs: [keeper('Sleep.')] });
    const sleeperQuests: Givers = { ...quests, last: { giver: npcEntityId('Deep', 'keeper') } };
    expect(keeperIssues({ Hive: { season: 'sleeper', keeper: npcEntityId('Bloom', 'keeper') } }, [...sectors, deep], sleeperQuests)).toEqual([
      "Hive's keeper stands outside the dungeon",
    ]);
    expect(
      keeperIssues(
        { Hive: { season: 'sleeper', keeper: npcEntityId('Deep', 'keeper') }, Deep: { season: 'sleeper', keeper: npcEntityId('Deep', 'keeper') } },
        [...sectors, deep],
        sleeperQuests,
      ),
    ).toEqual([]);
  });

  it('finds an outdoor land outside the cells its season holds', () => {
    const sectors = [outdoor('Bloom', cell(1, 0)), outdoor('Drift', cell(0, 1))];
    const cells: SeasonCells[] = [
      { season: 'spring', cells: [{ x: 1, z: 0 }] },
      { season: { turn: ['spring', 'summer'] }, cells: [{ x: 0, z: 1 }] },
    ];
    expect(cellIssues({ Bloom: spring('Bloom'), Drift: { season: { turn: ['summer', 'spring'] }, keeper: '' } }, cells, sectors)).toEqual([]);
    expect(cellIssues({ Drift: spring('Drift') }, cells, sectors)).toEqual(['Drift lies in cell (0, 1), which its season does not hold']);
  });

  it('finds a step out over a rim, across a seam, or into a turn past the second ring, and lets one into its own season, Edaria, or a turn within it', () => {
    const wall = (id: string, x: number, z: number, width: number, depth: number) => ({ id, x, z, width, depth, yaw: 0 });
    const bloom = outdoor('Bloom', cell(1, 0));
    const bough = outdoor('Bough', cell(3, 0));
    const sectors = [
      outdoor('Home', cell(0, 0)),
      outdoor('Bud', cell(2, 0)),
      outdoor('Frost', cell(1, -1)),
      outdoor('Drift', cell(1, 1)),
      outdoor('Late', cell(3, 1)),
      outdoor('Rim', cell(4, 0)),
    ];
    const lands = { Bloom: spring('Bloom'), Bud: spring('Bud'), Bough: spring('Bough') };
    const cells: SeasonCells[] = [
      {
        season: 'spring',
        cells: [
          { x: 1, z: 0 },
          { x: 2, z: 0 },
          { x: 3, z: 0 },
        ],
      },
      { season: 'winter', cells: [{ x: 1, z: -1 }] },
      {
        season: { turn: ['spring', 'summer'] },
        cells: [
          { x: 1, z: 1 },
          { x: 3, z: 1 },
        ],
      },
    ];
    const crossed = (issues: string[]) => [...new Set(issues.map((issue) => issue.replace(/ between .*/, '')))];
    expect(crossed(edgeIssues(lands, cells, [bloom, bough, ...sectors], TEST_REGISTRY))).toEqual([
      'Bloom is left northward',
      'Bough is left eastward',
      'Bough is left southward',
    ]);
    const sealedBloom = { ...bloom, blockers: [wall('north', 0, 0, LAND_CELL_METERS, 0.2)] };
    const sealedBough = {
      ...bough,
      blockers: [wall('east', LAND_CELL_METERS - 0.2, 0, 0.2, LAND_CELL_METERS), wall('south', 0, LAND_CELL_METERS - 0.2, LAND_CELL_METERS, 0.2)],
    };
    expect(edgeIssues(lands, cells, [sealedBloom, sealedBough, ...sectors], TEST_REGISTRY)).toEqual([]);

    // An opening wider than a body's path but narrower than the half meter between two tries at a
    // fixed spacing, centered between two of them, as at 10.25 m and 10.75 m along the edge.
    const opened = (width: number) => ({
      ...bloom,
      blockers: [wall('north-west', 0, 0, 10.5 - width / 2, 0.2), wall('north-east', 10.5 + width / 2, 0, LAND_CELL_METERS - 10.5 - width / 2, 0.2)],
    });
    expect(edgeIssues(lands, cells, [opened(0.7), sealedBough, ...sectors], TEST_REGISTRY)).toEqual([
      'Bloom is left northward between (51.400, 0.000) and (51.520, 0.000)',
    ]);
    expect(edgeIssues(lands, cells, [opened(0.56), sealedBough, ...sectors], TEST_REGISTRY)).toEqual([]);

    // A wall just behind the opening leaves no room to stand square to it, so the opening is only
    // walked through by a dreamer coming at it sideways along the narrow strip between the two.
    const behind = { ...opened(0.7), blockers: [...opened(0.7).blockers, wall('behind', 10, 0.9, 1, 0.2)] };
    const world = [behind, sealedBough, ...sectors];
    const space = buildWorld(world, TEST_REGISTRY).spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(space, TEST_REGISTRY);
    const strip = { x: 51.46, z: 0.55 };
    expect([
      isLegalMove(collision, { x: 49, z: 0.55 }, strip, SOMNIO_CONSTANTS.playerRadius, []),
      isLegalMove(collision, strip, { x: 51.46, z: -0.75 }, SOMNIO_CONSTANTS.playerRadius, []),
    ]).toEqual([true, true]);
    expect(edgeIssues(lands, cells, world, TEST_REGISTRY)).toEqual(['Bloom is left northward between (51.400, 0.000) and (51.520, 0.000)']);
  });
});
