import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_TOLERANCE,
  SOMNIO_CONSTANTS,
  ability,
  buildSpaceCollision,
  bundledModelRegistry,
  canStand,
  distance,
  distanceToRect,
  findPathBeside,
  forSwimmers,
  hashString,
  isBossKindId,
  monsterKind,
  npcBodies,
  npcsInWalk,
  pointAhead,
  pointRect,
  pointTarget,
  rasterizeWalkable,
  reachDistance,
  rectContains,
  sectorAt,
  sectorRect,
  spawnArea,
  straightLegClear,
  walkRasterInputs,
} from '@somnio/core';
import type * as Core from '@somnio/core';
import type { MonsterKindId, MonsterSpawn, Point, Rect, Sector, Space, SpaceCollision } from '@somnio/core';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { loadSectorCache, loadWorld } from '../src/sectors/sectorCache.ts';
import { seededRandom } from '../src/world/random.ts';
import { LEASH_MARGIN_METERS } from '../src/world/spaceActor.ts';
import { WAND, energy, payloads, progression, wearing } from './support/combat.ts';
import { entities, entityMoves, recordingOutbox } from './support/frames.ts';
import { attachPlayer, makeClockedSpace } from './support/sectorFactory.ts';

// Counted, so the sweep sees whether a step builds a raster.
vi.mock('@somnio/core', async (original) => {
  const core = await original<typeof Core>();
  return { ...core, rasterizeWalkable: vi.fn(core.rasterizeWalkable) };
});

/**
 * How many places behind something each nightmare is bolted from. `SOMNIO_REACH_PLACES=40` sweeps
 * the committed world in some minutes, for a new land or new outlines of its models.
 */
const PLACES = Number(process.env.SOMNIO_REACH_PLACES ?? 2);
/** How far apart the middles of the areas are whose nightmares are drawn at once, so that each hunts whoever drew it and no other. */
const APART_METERS = 45;
/** The longest a slow kind takes round the longest way inside its leash, or to give up. */
const LONGEST_SECONDS = 70;
/** The longest a nightmare takes home and to be whole. */
const HOME_SECONDS = 40;

const REGISTRY = bundledModelRegistry();
const MYSTIC = {
  character: { energy: energy({ healthCurrent: 1e9, healthMax: 1e9 }), progression: progression('mystic', { 'dream-bolt': 1 }) },
  inventory: wearing(WAND),
};

const kindOf = ({ kind, hatches }: MonsterSpawn): MonsterKindId => hatches?.kind ?? kind;
const middleOf = ({ x, z, width, depth }: Rect): Point => ({ x: x + width / 2, z: z + depth / 2 });
const shown = ({ x, z }: Point): string => `(${x.toFixed(2)}, ${z.toFixed(2)})`;

/** The committed world with one nightmare a spawn that chases, none an elite, and of what an egg hatches beside where the egg lies. */
const WORLD = loadWorld(
  new Map(
    [...loadSectorCache(DEV_SECTORS_DIRECTORY).values()].map((sector) => {
      const monsterSpawns = sector.monsterSpawns.flatMap((spawn): MonsterSpawn[] => {
        const kind = kindOf(spawn);
        if (isBossKindId(kind) || monsterKind(kind).chaseMetersPerSecond === 0) return [];
        const { id, x, z, width, depth, hatches } = spawn;
        const beside = hatches === undefined ? 0 : 1;
        return [{ id, kind, x: x - beside, z: z - beside, width: width + 2 * beside, depth: depth + 2 * beside, maxAlive: 1, eliteChance: 0 }];
      });
      return [sector.name, { ...sector, monsterSpawns }];
    }),
  ),
  REGISTRY,
);

interface Spawned {
  sector: Sector;
  spawn: MonsterSpawn;
  area: Rect;
}

/** The space's spawns in groups whose areas stand far apart. */
function groups(space: Space<Sector>): Spawned[][] {
  const grouped: Spawned[][] = [];
  for (const sector of space.sectors) {
    for (const spawn of sector.monsterSpawns) {
      const spawned = { sector, spawn, area: spawnArea(sector, spawn) };
      const group = grouped.find((others) => others.every(({ area }) => distance(middleOf(area), middleOf(spawned.area)) >= APART_METERS));
      if (group === undefined) grouped.push([spawned]);
      else group.push(spawned);
    }
  }
  return grouped;
}

/** What became of every try of the sweep: a hunt that ended in a strike or was given up, or none for want of a place. */
const tries = { struck: 0, gaveUp: 0, noPlace: 0 };

/** Whether the world leaves the nightmare a way to where it strikes the dreamer from, over the ground it hunts on from where it rests. */
function hasWay(space: Space<Sector>, collision: SpaceCollision, kindId: MonsterKindId, from: Point, to: Point): boolean {
  const { radius, leashMeters } = monsterKind(kindId);
  const within = { rect: pointRect(from), reach: leashMeters - LEASH_MARGIN_METERS };
  const rasters = space.sectors
    .filter((sector) => distanceToRect(from, sectorRect(sector)) <= leashMeters)
    .map((sector) => rasterizeWalkable(walkRasterInputs(collision, sector, radius)));
  return findPathBeside({ collision, rasters, radius, within }, from, pointTarget(to, reachDistance(radius)), npcBodies(space), new Set()).reached;
}

/**
 * The places whose nightmare neither struck who bolted it from there nor gave up for want of a way, the
 * nightmares not back home, and the rasters a step had to build. Each is bolted from places in
 * Dream-Bolt's range to which the world leaves it no straight way, with none but the group's in the space.
 */
function broken(spaceId: string, group: readonly Spawned[]): string[] {
  const held = WORLD.spaces.get(spaceId)!;
  // In place, so that every group's space is the same and its nightmares' ways are prepared once.
  for (const sector of held.sectors) sector.monsterSpawns = group.flatMap((spawned) => (spawned.sector === sector ? [spawned.spawn] : []));
  const { clock, space } = makeClockedSpace(WORLD, spaceId, { random: seededRandom(1), wanderRandom: seededRandom(2) });
  const collision = buildSpaceCollision(held, REGISTRY);
  const npcs = npcBodies(held);
  const dreamersNpcs = npcsInWalk(held);
  const run = (seconds: number): void => {
    for (let step = 0; step < seconds * 20; step += 1) {
      clock.ms += 50;
      space.step(0.05);
      space.flushMoves();
    }
  };
  clock.ms = 600_000;
  space.prepareWays();
  vi.mocked(rasterizeWalkable).mockClear();
  space.step(0);

  /** The spawn's nightmare where it rests now, as a dreamer who looks in on its land is shown it, or none where it is not in its area. */
  const restingIn = ({ sector, area }: Spawned): { id: string; at: Point } | undefined => {
    const { outbox, sent } = recordingOutbox();
    const { entityId } = attachPlayer(space, middleOf(area), 'scout', { outbox });
    space.handOver(entityId, false);
    const at = entities(sent).find(
      (entity) => entity.kind === 'monster' && rectContains(area, entity, EDGE_TOLERANCE) && sectorAt(held, entity)?.name === sector.name,
    );
    return at && { id: at.id, at };
  };

  /** A place in bolt range of the nightmare at rest where a dreamer can stand and it cannot come to straight, or none where the first few dozen tried are open to it. */
  const placeBehind = ({ sector, spawn }: Spawned, from: Point, round: number): Point | undefined => {
    const kind = monsterKind(spawn.kind);
    const walked = kind.swims === true ? forSwimmers(collision) : collision;
    const furthest = SOMNIO_CONSTANTS.playerRadius + kind.radius + ability('dream-bolt').range - 0.2;
    const draws = seededRandom(hashString(`${sector.name}/${spawn.id}/${round}`));
    const places = Array.from({ length: 48 }, () => pointAhead(from, draws.nextUInt32() % 360, 3 + ((draws.nextUInt32() % 1000) / 1000) * (furthest - 3)));
    return places.find(
      (place) => sectorAt(held, place) !== undefined && canStand(collision, place, dreamersNpcs) && !straightLegClear(walked, from, place, npcs, kind.radius),
    );
  };

  const nameOf = ({ sector, spawn }: Spawned): string => `${sector.name} ${spawn.id} ${spawn.kind}`;
  const wrong: string[] = [];
  /** Which nightmare rested in each spawn at first. One that does not come home leaves the world, and another takes its place. */
  const first = new Map(group.map((spawned) => [spawned, restingIn(spawned)?.id]));
  /** The spawn's own nightmare at rest, or none, noted, where it is not back home. */
  const backHome = (spawned: Spawned, when: string): { id: string; at: Point } | undefined => {
    const resting = restingIn(spawned);
    if (resting !== undefined && resting.id === first.get(spawned)) return resting;
    wrong.push(`${nameOf(spawned)}: not home ${when}`);
    return undefined;
  };
  const givenUp: { kind: MonsterKindId; from: Point; place: Point; told: string }[] = [];
  for (let round = 0; round < PLACES; round += 1) {
    if (round > 0) run(HOME_SECONDS);
    let hunted = group.flatMap((spawned) => {
      const told = nameOf(spawned);
      const resting = backHome(spawned, `by round ${round}`);
      if (resting === undefined) return [];
      const place = placeBehind(spawned, resting.at, round);
      if (place === undefined) {
        tries.noPlace += 1;
        return [];
      }
      const { outbox, sent } = recordingOutbox();
      const { entityId } = attachPlayer(space, place, told, { ...MYSTIC, outbox });
      space.handleTarget(resting.id, entityId);
      space.handleUseAbility('dream-bolt', entityId);
      return [{ id: resting.id, kind: spawned.spawn.kind, from: resting.at, place, entityId, sent, told: `${told}: ${shown(resting.at)} to ${shown(place)}` }];
    });
    for (let second = 0; second < LONGEST_SECONDS && hunted.length > 0; second += 1) {
      run(1);
      hunted = hunted.filter(({ id, kind, from, place, entityId, sent, told }) => {
        const struck = payloads(sent, 'blow').some(({ attackerId }) => attackerId === id);
        if (!struck && payloads(sent, 'fight').at(-1)?.on !== false) return true;
        tries[struck ? 'struck' : 'gaveUp'] += 1;
        if (!struck) {
          // It may have wandered on while the bolt flew, and its leash begins where the bolt found it. The dreamer is
          // told of the fight a step later, so that is one move before the last they were sent until then.
          const until = sent.findIndex(({ tag }) => tag === 'fight');
          const walked = entityMoves(sent.slice(0, until)).filter((move) => move.id === id);
          givenUp.push({ kind, from: walked.at(-2) ?? from, place, told });
        }
        space.handOver(entityId, false);
        return false;
      });
    }
    for (const { entityId, told } of hunted) {
      wrong.push(told);
      space.handOver(entityId, false);
    }
  }
  run(HOME_SECONDS);
  for (const spawned of group) backHome(spawned, 'after the last round');
  wrong.push(...vi.mocked(rasterizeWalkable).mock.calls.map(([{ sector, radius }]) => `a step built the raster of ${sector} for a body of ${radius} m`));
  for (const { kind, from, place, told } of givenUp) {
    if (hasWay(held, monsterKind(kind).swims === true ? forSwimmers(collision) : collision, kind, from, place))
      wrong.push(`${told}: gave up though it has a way`);
  }
  return wrong;
}

describe('every nightmare of the committed world', () => {
  const grouped = [...WORLD.spaces].flatMap(([id, space]) => groups(space).map((group, index) => ({ id, index, group })));

  it.each(grouped)(
    'comes to who bolts it from behind something, or gives up where it has no way, and goes home: $id, group $index',
    { timeout: 20_000 * PLACES },
    ({ id, group }) => {
      expect(broken(id, group)).toEqual([]);
    },
  );

  // A nightmare in the open has no place behind anything, and one in a pen or behind water no way out of it.
  it('is hunted from behind something nearly everywhere, and nearly always strikes', () => {
    const { struck, gaveUp, noPlace } = tries;
    const hunts = struck + gaveUp;
    expect(hunts / (hunts + noPlace)).toBeGreaterThan(0.75);
    expect(struck / hunts).toBeGreaterThan(0.85);
  });
});
