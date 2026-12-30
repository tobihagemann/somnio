import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_TOLERANCE,
  OUTDOOR_SPACE_ID,
  buildSpaceCollision,
  distance,
  exploreGround,
  legWalkable,
  monsterKind,
  rasterizeWalkable,
  reachDistance,
} from '@somnio/core';
import type * as Core from '@somnio/core';
import type { Body, MonsterKindId, Point, Sector } from '@somnio/core';
import type { Blocker, SomnioMessage } from '@somnio/protocol';
import { seededRandom } from '../src/world/random.ts';
import type { RandomSource } from '../src/world/random.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import { Ways } from '../src/world/ways.ts';
import type { Errand, Wayfarer } from '../src/world/ways.ts';
import { TEST_REGISTRY, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { WAND, energy, payloads, progression, wearing } from './support/combat.ts';
import { entities, entityMoves, recordingOutbox } from './support/frames.ts';
import { attachPlayer, landsAtCenter, makeClockedSpace, makeMonsterGround, makeSector, makeWorld } from './support/sectorFactory.ts';

// Counted, so a test sees which searches a step runs, and whether it builds a raster.
vi.mock('@somnio/core', async (original) => {
  const core = await original<typeof Core>();
  return { ...core, exploreGround: vi.fn(core.exploreGround), rasterizeWalkable: vi.fn(core.rasterizeWalkable) };
});

const HOME: Point = { x: 7, z: 10 };
const BESIDE = reachDistance(monsterKind('ghost').radius);
/** Health enough for every strike of these fights. */
const STOUT = { character: { energy: energy({ healthCurrent: 100_000, healthMax: 100_000 }) } };
const MYSTIC = {
  character: { ...STOUT.character, progression: progression('mystic', { 'dream-bolt': 1 }) },
  inventory: wearing(WAND),
};

function wall(id: string, x: number, z: number, width: number, depth: number): Blocker {
  return { id, x, z, width, depth, yaw: 0 };
}

/** A hedge from the sector's north edge to its south edge, 5 m east of home unless said, whole or with a gap `from` to `to`. */
function hedge(gap?: { from: number; to: number }, x = 12): Blocker[] {
  if (gap === undefined) return [wall('hedge', x, 0, 0.3, 20)];
  return [wall('north', x, 0, 0.3, gap.from), wall('south', x, gap.to, 0.3, 20 - gap.to)];
}

/** Ghosts standing at rest round home in one 20 x 20 m sector with a watcher beyond their notice, on a clock the returned `steps` runs by 50 ms a step. */
function ground(
  overrides: Partial<Sector>,
  {
    ghosts = 1,
    half = 3,
    kind = 'ghost',
    wanderRandom = landsAtCenter(3),
  }: { ghosts?: number; half?: number; kind?: MonsterKindId; wanderRandom?: RandomSource } = {},
) {
  const random = ghosts === 1 ? landsAtCenter(3) : seededRandom(7);
  const monsterSpawns = [{ ...makeMonsterGround(HOME, half, ghosts), kind }];
  const { clock, space } = makeClockedSpace(makeWorld([makeSector('TestSector', { monsterSpawns, ...overrides })]), undefined, { random, wanderRandom });
  for (let ghost = 0; ghost < ghosts; ghost += 1) {
    clock.ms += 600_000;
    space.step(0);
  }
  const watcher = recordingOutbox();
  attachPlayer(space, { x: 1, z: 19 }, 'watcher', { outbox: watcher.outbox });
  const steps = (count: number): void => {
    for (let step = 0; step < count; step += 1) {
      clock.ms += 50;
      space.step(0.05);
      space.flushMoves();
    }
  };
  return { space, steps, sent: watcher.sent, ids: entities(watcher.sent).flatMap(({ id, kind: seen }) => (seen === 'monster' ? [id] : [])) };
}

/** Steps until `done` holds, for 5 s at most: what a test waits for so long never comes, and the steps would run on for good. */
function stepsUntil(steps: (count: number) => void, done: () => boolean): void {
  for (let step = 0; step < 5 * 20 && !done(); step += 1) steps(1);
  expect(done()).toBe(true);
}

/** The ways the nightmares went, each from where the watcher first saw it. */
function tracks(sent: readonly SomnioMessage[]): Map<string, Point[]> {
  const ways = new Map(entities(sent).flatMap((entity) => (entity.kind === 'monster' ? [[entity.id, [{ x: entity.x, z: entity.z }]]] : [])));
  for (const { id, x, z } of entityMoves(sent)) ways.get(id)?.push({ x, z });
  return ways;
}

const metersOf = (way: readonly Point[]): number => way.slice(1).reduce((meters, point, index) => meters + distance(way[index]!, point), 0);

const strikers = (sent: readonly SomnioMessage[], targetId: string): Set<string> =>
  new Set(payloads(sent, 'blow').flatMap((blow) => (blow.targetId === targetId ? [blow.attackerId] : [])));

function bolt(space: SpaceActor, targetId: string, entityId: string): void {
  space.handleTarget(targetId, entityId);
  space.handleUseAbility('dream-bolt', entityId);
}

describe('a nightmare whose straight way is blocked', () => {
  it('walks round a hedge to who bolts it from behind, by a way hardly longer than the shortest', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge({ from: 15, to: 17 }) });
    const alice = attachPlayer(space, { x: 14, z: 10 }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    steps(11 * 20);
    expect(strikers(sent, alice.entityId)).toEqual(new Set(ids));
    // The straight legs by the gap's near edge, less the reach it strikes from.
    const corner = { x: 12.15, z: 15 + monsterKind('ghost').radius };
    const shortest = distance(HOME, corner) + distance(corner, { x: 14, z: 10 }) - BESIDE;
    expect(metersOf(tracks(sent).get(ids[0]!)!)).toBeLessThan(shortest * 1.1);
  });

  it('takes a way round that comes within a meter of the end of its leash', () => {
    const { leashMeters } = monsterKind('wolf');
    // The hedge ends where a wolf that rounds it gets no nearer to the end of its leash than half a meter.
    const { space, steps, sent, ids } = ground(
      { size: { width: 20, depth: 31 }, blockers: [wall('hedge', 9, 0, 0.4, HOME.z + leashMeters - 1.3)] },
      { kind: 'wolf' },
    );
    const alice = attachPlayer(space, { x: 11, z: HOME.z }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    steps(15 * 20);
    expect(strikers(sent, alice.entityId)).toEqual(new Set(ids));
  });

  it('comes through a gap with its whole pack', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge({ from: 13, to: 14 }) }, { ghosts: 4, half: 1.4 });
    expect(ids).toHaveLength(4);
    const alice = attachPlayer(space, { x: 15, z: 10 }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    steps(12 * 20);
    expect([...tracks(sent).values()].filter((way) => way.at(-1)!.x < 12.3)).toEqual([]);
    expect(strikers(sent, alice.entityId).size).toBeGreaterThanOrEqual(3);
  });

  it('does not swing between the two ends of a hedge as who it hunts paces behind it', () => {
    const { space, steps, sent, ids } = ground({ blockers: [wall('hedge', 12, 4, 0.3, 12)] });
    const alice = attachPlayer(space, { x: 14, z: 10 }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    for (let step = 0; step < 60; step += 1) {
      space.handleMove({ x: 14, z: 10 + 0.4 * Math.sin(step / 4), facing: 0, gait: 'walk', placementRevision: 0 }, alice.entityId);
      steps(1);
    }
    const way = tracks(sent).get(ids[0]!)!;
    const turnsBack = way.slice(2).filter((point, index) => (point.z - way[index + 1]!.z) * (way[index + 1]!.z - way[index]!.z) < 0);
    expect(turnsBack).toEqual([]);
  });
});

describe('a nightmare that followed its pack far from home', () => {
  /** One of the kind each 3.8 m from the west, a dreamer just near enough to the last to draw it, and `rock` on the line they run along. */
  function packOf(kind: MonsterKindId, count: number, rock: Blocker, lands: { width: number; beyond?: Sector }) {
    const { aggroRadius } = monsterKind(kind);
    const homes = Array.from({ length: count }, (_, index) => 6 + 3.8 * index);
    const monsterSpawns = homes.map((x, index) => ({ ...makeMonsterGround({ x, z: 10 }, 0.5, 1), id: `pack-${index}`, kind }));
    const land = makeSector('TestSector', { size: { width: lands.width, depth: 20 }, monsterSpawns, blockers: [rock] });
    const world = makeWorld([land, ...(lands.beyond === undefined ? [] : [lands.beyond])]);
    const { clock, space } = makeClockedSpace(world, undefined, { random: landsAtCenter(0.5), wanderRandom: landsAtCenter(0.5) });
    space.prepareWays();
    vi.mocked(rasterizeWalkable).mockClear();
    clock.ms = 600_000;
    space.step(0);
    const { outbox, sent } = recordingOutbox();
    const at = { x: homes.at(-1)! + aggroRadius - 0.3, z: 10 };
    const { entityId } = attachPlayer(space, at, 'runner', { ...STOUT, outbox });
    const pack = entities(sent).filter((entity) => entity.kind === 'monster');
    const [last, next] = pack.toSorted((one, other) => one.x - other.x);
    return {
      space,
      sent,
      at,
      entityId,
      last: last!,
      home: { x: last!.x, z: last!.z },
      next: next!,
      step: (): void => {
        clock.ms += 50;
        space.step(0.05);
        space.flushMoves();
      },
      run: (): void => space.handleMove({ ...at, facing: 90, gait: 'run', placementRevision: 0 }, entityId),
      placeOf: (id: string): Point => tracks(sent).get(id)!.at(-1)!,
      furthestFrom: (home: Point): number =>
        Math.max(
          ...tracks(sent)
            .get(last!.id)!
            .map((point) => distance(point, home)),
        ),
    };
  }

  /** The dreamer draws the leader, runs east round the rock that lies on the line home, and then draws the follower, whose own leash begins only there, on to its end. */
  it.each(['wolf', 'boar', 'werewolf'] as const)('walks round a rock back to it: a %s', (kind) => {
    const { leashMeters } = monsterKind(kind);
    const { sent, at, entityId, last: follower, home, step, run, placeOf, furthestFrom } = packOf(kind, 2, wall('rock', 19.5, 11.6, 1, 1), { width: 60 });
    let goal = 9.8 + leashMeters - 0.5;
    for (let count = 0; count < 15 * 20; count += 1) {
      const aside = at.x > 23 && at.z < 14 ? Math.SQRT1_2 : 1;
      if (at.x < goal) {
        at.x = Math.min(goal, at.x + 0.15 * aside);
        if (aside !== 1) at.z += 0.15 * aside;
        run();
      }
      step();
      if (goal < 30 && payloads(sent, 'notice').some(({ monsterId }) => monsterId === follower.id) && strikers(sent, entityId).has(follower.id))
        goal = placeOf(follower.id).x + leashMeters + 6;
    }
    expect(furthestFrom(home)).toBeGreaterThan(leashMeters + 10);
    for (let count = 0; count < 15 * 20; count += 1) step();
    expect(payloads(sent, 'leave')).toEqual([]);
    expect(distance(placeOf(follower.id), home)).toBeLessThan(EDGE_TOLERANCE);
  });

  /**
   * The dreamer draws the last of three, waits at the end of its leash for the one before it to come up, and
   * runs on with that one after them. The first follows, round a rock the dreamer passes on the other side, so
   * far that its way home is looked for over the land beyond theirs too.
   */
  it('runs on after one that runs on after another, and home, over ground prepared before any of it', () => {
    const { leashMeters } = monsterKind('wolf');
    const beyond = outdoorSector('Beyond', { x: 54, z: 0 });
    const { space, at, entityId, last, next, home, step, run, placeOf, furthestFrom } = packOf('wolf', 3, wall('rock', 26, 9.6, 1, 2.4), {
      width: 54,
      beyond,
    });
    let goal = 13.6 + leashMeters - 2;
    for (let count = 0; count < 20 * 20; count += 1) {
      if (at.x < goal) {
        const aside = at.x > 23 && at.x < 27.5 ? 8.3 : 11.5;
        at.z += Math.max(-0.1, Math.min(0.1, aside - at.z));
        at.x = Math.min(goal, at.x + 0.12);
        run();
      } else if (placeOf(next.id).x > at.x - 2.5) goal = 38;
      step();
    }
    expect(furthestFrom(home)).toBeGreaterThan(2 * leashMeters);
    space.handOver(entityId, false);
    const { outbox, sent: later } = recordingOutbox();
    attachPlayer(space, { x: 1, z: 19 }, 'watcher', { outbox });
    for (let count = 0; count < 20 * 20; count += 1) step();
    expect(payloads(later, 'leave')).toEqual([]);
    expect(distance(tracks(later).get(last.id)!.at(-1)!, home)).toBeLessThan(EDGE_TOLERANCE);
    expect(rasterizeWalkable).not.toHaveBeenCalled();
  });
});

describe('a nightmare with no way to whom it hunts', () => {
  it('gives up after 3 s, goes home, and is stirred by them no more while they stand there', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge() });
    const fought = recordingOutbox();
    const alice = attachPlayer(space, { x: 13, z: 10 }, 'alice', { ...MYSTIC, outbox: fought.outbox });
    bolt(space, ids[0]!, alice.entityId);
    steps(4 * 20);
    expect(payloads(fought.sent, 'fight')).toEqual([{ on: true }, { on: false }]);
    bolt(space, ids[0]!, alice.entityId);
    steps(1);
    expect(payloads(sent, 'ability').at(-1)).toMatchObject({ abilityId: 'dream-bolt', evaded: true });
    steps(30 * 20);
    expect(distance(tracks(sent).get(ids[0]!)!.at(-1)!, HOME)).toBeLessThan(EDGE_TOLERANCE);
    expect(payloads(sent, 'notice')).toHaveLength(1);
    expect(strikers(sent, alice.entityId)).toEqual(new Set());
  });

  it('turns to another it hunts and can reach', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge() });
    const alice = attachPlayer(space, { x: 13, z: 10 }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    const bob = attachPlayer(space, { x: 10, z: 8 }, 'bob', STOUT);
    steps(5 * 20);
    expect(strikers(sent, bob.entityId)).toEqual(new Set(ids));
  });

  it('fights on when one it can reach comes on the step it would have given up', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge() });
    const alice = attachPlayer(space, { x: 13, z: 10 }, 'alice', MYSTIC);
    vi.mocked(exploreGround).mockClear();
    bolt(space, ids[0]!, alice.entityId);
    stepsUntil(steps, () => vi.mocked(exploreGround).mock.calls.length > 0);
    // It found no way on that step, so its 3 s are up 60 steps on.
    steps(59);
    const stands = tracks(sent).get(ids[0]!)!.at(-1)!;
    const told = recordingOutbox();
    const bob = attachPlayer(space, { x: stands.x - 1, z: stands.z }, 'bob', { ...STOUT, outbox: told.outbox });
    steps(3 * 20);
    expect(strikers(sent, bob.entityId)).toEqual(new Set(ids));
    expect(payloads(told.sent, 'fight')).toEqual([{ on: true }]);
  });

  it('notices one it was cut off from afresh once they have left and come back, though it fought on meanwhile', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge(undefined, 9) });
    const spot = { x: 10.7, z: 10 };
    const alice = attachPlayer(space, spot, 'alice', MYSTIC);
    vi.mocked(exploreGround).mockClear();
    bolt(space, ids[0]!, alice.entityId);
    stepsUntil(steps, () => vi.mocked(exploreGround).mock.calls.length > 0);
    const bob = attachPlayer(space, { x: 6, z: 10 }, 'bob', STOUT);
    steps(20);
    expect(strikers(sent, bob.entityId)).toEqual(new Set(ids));
    space.handOver(alice.entityId, false);
    steps(1);
    const told = recordingOutbox();
    attachPlayer(space, spot, 'alice', { character: { ...MYSTIC.character, id: alice.entityId }, outbox: told.outbox });
    space.handOver(bob.entityId, false);
    steps(2 * 20);
    expect(payloads(told.sent, 'fight')).toEqual([{ on: true }]);
  });

  it('looks again after a while for a way to one who stands still, and comes once the body in the only gap is gone', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge({ from: 14.5, to: 15.4 }, 9) });
    const fallen = attachPlayer(space, { x: 9.15, z: 14.95 }, 'fallen', { character: { energy: energy({ healthCurrent: 0 }) } });
    const alice = attachPlayer(space, { x: 10, z: 10 }, 'alice', STOUT);
    steps(12 * 20);
    expect(payloads(sent, 'notice')).toHaveLength(1);
    expect(strikers(sent, alice.entityId)).toEqual(new Set());
    space.handOver(fallen.entityId, false);
    steps(20 * 20);
    expect(strikers(sent, alice.entityId)).toEqual(new Set(ids));
  });

  it('too wide for the gap a dreamer slips through, gives up on them beyond it, and comes for them once they are back', () => {
    const { space, steps, sent, ids } = ground({ blockers: hedge({ from: 9.65, to: 10.35 }) }, { kind: 'moss-troll' });
    const fought = recordingOutbox();
    const alice = attachPlayer(space, { x: 13.5, z: 10 }, 'alice', { ...MYSTIC, outbox: fought.outbox });
    bolt(space, ids[0]!, alice.entityId);
    steps(4 * 20);
    expect(payloads(fought.sent, 'fight')).toEqual([{ on: true }, { on: false }]);
    // Whole and at rest again.
    steps(10 * 20);
    for (let x = 13.4; x > 9; x -= 0.1) {
      space.handleMove({ x, z: 10, facing: 270, gait: 'jog', placementRevision: 0 }, alice.entityId);
      steps(1);
    }
    steps(3 * 20);
    expect(strikers(sent, alice.entityId)).toEqual(new Set(ids));
  });
});

describe('a course', () => {
  /** What finds the wayfarers' ways over a sector of `blockers` round the `crowd`, its searches served and its clock run by hand. */
  function wayfaring(blockers: Blocker[], wayfarers: Wayfarer[], crowd: (everyone: boolean) => Body[] = () => []) {
    const space = makeWorld([makeSector('TestSector', { blockers })]).spaces.get(OUTDOOR_SPACE_ID)!;
    const collision = buildSpaceCollision(space, TEST_REGISTRY);
    const clock = { ms: 0 };
    const ways = new Ways(
      { space, collision, swimmersCollision: collision },
      (_wayfarer, everyone) => crowd(everyone),
      () => wayfarers,
      () => clock.ms,
    );
    return { ways, clock, collision };
  }

  const ghostAt = (position: Point): Wayfarer => ({ position, kind: monsterKind('ghost'), course: undefined });
  const toFoe = (goal: Point, to = 'foe'): Errand => ({ to, goal, reach: BESIDE, within: { rect: { x: 0, z: 0, width: 20, depth: 20 }, reach: 0 } });

  it('gives way to another as soon as its last leg no longer reaches whom it leads to, however near its end lies to them', () => {
    // Round the hedge's south end to whoever stands behind it, who then steps behind a second hedge open only to the north.
    const ghost = ghostAt({ x: 10, z: 12 });
    const { ways, clock, collision } = wayfaring([wall('hedge', 12, 4, 0.3, 12), wall('second', 14.5, 9, 0.3, 11)], [ghost]);
    ways.lead(ghost, toFoe({ x: 13.6, z: 12 }));
    ways.serve();
    expect(ghost.course).toMatchObject({ arrives: true });
    expect(ghost.course!.points[0]!.z).toBeGreaterThan(16);
    clock.ms += 300;
    const goal = { x: 15.7, z: 12 };
    ways.lead(ghost, toFoe(goal));
    ways.serve();
    const { arrives, points } = ghost.course!;
    expect(arrives).toBe(true);
    expect(distance(points.at(-1)!, goal)).toBeLessThanOrEqual(BESIDE);
    const legs = points.map((point, index) => legWalkable(collision, points[index - 1] ?? ghost.position, point, [], ghost.kind.radius));
    expect(legs).not.toContain(false);
  });

  it('gives way to another once its end no longer reaches whom it leads to, held up or not', () => {
    // As above, but the second hedge leaves them only an opening too narrow for the ghost.
    const second = [wall('north', 14.5, 0, 0.3, 11.75), wall('south', 14.5, 12.25, 0.3, 7.75)];
    for (const heldSeconds of [0, 1.5]) {
      const ghost = ghostAt({ x: 10, z: 12 });
      const { ways, clock } = wayfaring([wall('hedge', 12, 4, 0.3, 12), ...second], [ghost]);
      ways.lead(ghost, toFoe({ x: 13.6, z: 12 }));
      ways.serve();
      expect(ghost.course).toMatchObject({ arrives: true });
      // It never takes a step from here on.
      clock.ms += 50;
      ways.lead(ghost, toFoe({ x: 13.6, z: 12 }));
      clock.ms += 250 + heldSeconds * 1000;
      expect(ways.heldUp(ghost.course!)).toBe(heldSeconds > 0);
      for (let step = 0; step < 3 * 20; step += 1) {
        ways.lead(ghost, toFoe({ x: 15.7, z: 12 }));
        ways.serve();
        clock.ms += 50;
      }
      expect(ghost.course!.arrives, `held up for ${heldSeconds} s`).toBe(false);
    }
  });

  it('is sought again once a second while its end follows who strides up and down, and twice as often with no way to them', () => {
    const sought = [wall('hedge', 12, 4, 0.3, 12), wall('closed', 12, 0, 0.3, 20)].map((hedge) => {
      const ghost = ghostAt({ x: 10, z: 12 });
      const { ways, clock } = wayfaring([hedge], [ghost]);
      const ask = vi.spyOn(ways, 'ask');
      for (let step = 0; step < 5 * 20; step += 1) {
        const strode = (step * 0.1) % 4;
        ways.lead(ghost, toFoe({ x: 13.6, z: 11 + Math.min(strode, 4 - strode) }));
        ways.serve();
        clock.ms += 50;
      }
      return { arrives: ghost.course!.arrives, asked: ask.mock.calls.length };
    });
    expect(sought).toEqual([
      { arrives: true, asked: 5 },
      { arrives: false, asked: 9 },
    ]);
  });

  it('to a place where a body lies ends beside it, and stays there while who walks it is held up', () => {
    const place = { x: 14, z: 12 };
    const fallen = { ...place, radius: 0.3 };
    const ghost = ghostAt({ x: 10, z: 12 });
    const { ways, clock } = wayfaring([], [ghost], () => [fallen]);
    const errand = { ...toFoe(place, 'home'), reach: 0 };
    ways.lead(ghost, errand);
    ways.serve();
    const ends: number[] = [];
    let held = false;
    for (let step = 0; step < 3 * 20; step += 1) {
      clock.ms += 50;
      held ||= ways.heldUp(ghost.course!);
      ways.lead(ghost, errand);
      if (ghost.course!.arrives === true) ends.push(distance(ghost.course!.points.at(-1)!, place));
      ways.serve();
    }
    expect(held).toBe(true);
    expect(ends).toHaveLength(3 * 20);
    expect(Math.min(...ends)).toBeGreaterThan(fallen.radius + ghost.kind.radius);
  });

  it('is kept while a crowd that has to part first fills the only gap on it', () => {
    // Everyone who stands about counts only for one held up: they step aside for any other.
    const standing = [{ x: 12.15, z: 16.6, radius: 0.5 }];
    const gap = [wall('north', 12, 0, 0.3, 16), wall('south', 12, 17.2, 0.3, 2.8)];
    const ghost = ghostAt({ x: 10, z: 12 });
    const { ways, clock } = wayfaring(gap, [ghost], (everyone) => (everyone ? standing : []));
    const errand = toFoe({ x: 13.6, z: 12 });
    ways.lead(ghost, errand);
    ways.serve();
    const { points } = ghost.course!;
    expect(points.length).toBeGreaterThan(1);
    const ask = vi.spyOn(ways, 'ask');
    for (let step = 0; step < 3 * 20; step += 1) {
      clock.ms += 50;
      ways.lead(ghost, errand);
      ways.serve();
      expect(ghost.course).toMatchObject({ arrives: true, points });
    }
    expect(ways.heldUp(ghost.course!)).toBe(true);
    expect(ask.mock.calls.map(([, , , everyone]) => everyone)).toContain(true);
  });

  /** How many of the searches waiting each step serves, until none waits. */
  function served(ways: { serve: () => void }, wayfarers: readonly Wayfarer[]): number[] {
    const waiting = (): number => wayfarers.filter(({ course }) => course?.sought === true).length;
    const counts: number[] = [];
    for (let left = waiting(); left > 0 && counts.length < 100; left = waiting()) {
      ways.serve();
      counts.push(left - waiting());
    }
    return counts;
  }

  const inARow = (): Wayfarer[] => Array.from({ length: 30 }, (_, index) => ghostAt({ x: 7, z: 5 + index / 3 }));

  it('is searched for in turn with those of a whole land, a few a step, and so again over ground explored before', () => {
    const wayfarers = inARow();
    const { ways, clock } = wayfaring(hedge(), wayfarers);
    const lead = (z: number): void => wayfarers.forEach((wayfarer, index) => ways.lead(wayfarer, toFoe({ x: 14, z }, `foe-${index}`)));
    lead(10);
    const first = served(ways, wayfarers);
    expect(first.reduce((sum, count) => sum + count, 0)).toBe(wayfarers.length);
    expect(Math.max(...first)).toBeLessThanOrEqual(3);
    expect(wayfarers.map(({ course }) => course!.arrives)).not.toContain(true);
    clock.ms += 1000;
    lead(10.3);
    vi.mocked(exploreGround).mockClear();
    const again = served(ways, wayfarers);
    expect(again.reduce((sum, count) => sum + count, 0)).toBe(wayfarers.length);
    expect(exploreGround).not.toHaveBeenCalled();
    expect(Math.max(...again)).toBeLessThanOrEqual(4);
  });

  it('taken over from one of the pack costs its share of a step too', () => {
    const wayfarers = inARow();
    const { ways } = wayfaring(hedge({ from: 15, to: 17 }), wayfarers);
    for (const wayfarer of wayfarers) ways.lead(wayfarer, toFoe({ x: 14, z: 10 }));
    const counts = served(ways, wayfarers);
    expect(wayfarers.map(({ course }) => course!.arrives)).not.toContain(undefined);
    expect(Math.max(...counts)).toBeLessThanOrEqual(4);
  });

  it('nobody follows any more costs a step nothing', () => {
    const wayfarers = inARow();
    const { ways } = wayfaring(hedge(), wayfarers);
    const [last] = wayfarers.slice(-1);
    for (const wayfarer of wayfarers) ways.lead(wayfarer, toFoe({ x: 14, z: 10 }));
    // Those before the last go nowhere any more, or after another foe, whom they ask for behind it.
    for (const [index, wayfarer] of wayfarers.slice(0, -1).entries()) {
      if (index % 2 === 0) wayfarer.course = undefined;
      else ways.lead(wayfarer, toFoe({ x: 14, z: 10 }, 'another'));
    }
    ways.serve();
    expect(last!.course!.arrives).toBe(false);
  });
});

describe('the searches of a space', () => {
  /** A ghost behind a hedge from the Mystic whose bolt has just reached it, its search for a way to them waiting, with the bolts of `others` a step behind. */
  function hunting(others = 0) {
    const grounds = ground({ blockers: hedge() });
    const { space, steps, sent, ids } = grounds;
    const alice = attachPlayer(space, { x: 13, z: 10 }, 'alice', MYSTIC);
    bolt(space, ids[0]!, alice.entityId);
    steps(1);
    for (let index = 0; index < others; index += 1) bolt(space, ids[0]!, attachPlayer(space, { x: 13, z: 9 }, `mystic-${index}`, MYSTIC).entityId);
    stepsUntil(steps, () => payloads(sent, 'notice').length > 0);
    vi.mocked(exploreGround).mockClear();
    return { ...grounds, alice };
  }

  it('are run for a nightmare still hunting', () => {
    hunting().steps(1);
    expect(exploreGround).toHaveBeenCalledTimes(1);
  });

  it('are run no more once whom it hunts has left', () => {
    const { space, steps, alice } = hunting();
    space.handOver(alice.entityId, false);
    steps(1);
    expect(exploreGround).not.toHaveBeenCalled();
  });

  it('are run no more once it is driven off', () => {
    const { steps, sent, ids } = hunting(20);
    steps(1);
    expect(payloads(sent, 'condition')).toContainEqual({ entityId: ids[0], condition: 'fallen' });
    expect(exploreGround).not.toHaveBeenCalled();
  });
});

describe('a nightmare wandering its ground', () => {
  /** Lands every wander 2 m east of home, the draws of when it wanders apart. */
  function eastward(): RandomSource {
    let draw = 0;
    return { nextUInt32: () => [0, 500, 300][draw++ % 3]! };
  }

  it('walks round a wall across it to the point it picked', () => {
    const { steps, sent, ids } = ground({ blockers: [wall('wall', 8, 8, 0.3, 4)] }, { wanderRandom: eastward() });
    steps(40 * 20);
    const way = tracks(sent).get(ids[0]!)!;
    expect(Math.max(...way.map(({ x }) => x))).toBeGreaterThan(8.3 + monsterKind('ghost').radius);
  });

  it('stays where it is rather than walk at a wall with no way round', () => {
    const { steps, sent, ids } = ground({ blockers: [wall('wall', 8, 0, 0.3, 20)] }, { wanderRandom: eastward() });
    steps(40 * 20);
    expect(tracks(sent).get(ids[0]!)).toHaveLength(1);
  });
});
