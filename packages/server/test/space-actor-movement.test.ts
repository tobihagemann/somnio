import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Gait } from '@somnio/protocol';
import {
  ABILITIES,
  COMBAT,
  MOVE_SUBSTEP,
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  buildSpaceCollision,
  distance,
  gaitMetersPerSecond,
  isLegalMove,
  monsterKind,
  resolveMove,
} from '@somnio/core';
import type { Point, Sector } from '@somnio/core';
import type { ConnectionOutbox } from '../src/connection/outbox.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import { GHOST, GHOST_AT, arena, energy, energyOf, progression } from './support/combat.ts';
import { collectMessages, entities, entityMoves } from './support/frames.ts';
import { recordingLogger, testLogger } from './support/logger.ts';
import { attachPlayer, makeClockedSpace, makeNPC, makeSector, makeSectorLine, makeWorld } from './support/sectorFactory.ts';

const RADIUS = SOMNIO_CONSTANTS.playerRadius;

/** One 20 x 20 m sector on a clock the test advances. */
function field(overrides: Partial<Sector> = {}, logger = testLogger()) {
  const world = makeWorld([makeSector('Field', overrides)]);
  return { world, ...makeClockedSpace(world, OUTDOOR_SPACE_ID, { logger }) };
}

function move(x: number, z: number, facing = 0, gait: Gait = 'jog') {
  return { x, z, facing, gait, placementRevision: 0 };
}

function positionOf(space: SpaceActor, entityId: string): Point | undefined {
  return space.snapshotForPlayer(entityId)?.character.position;
}

async function corrections(outbox: ConnectionOutbox): Promise<Point[]> {
  return (await collectMessages(outbox)).flatMap((message) => (message.tag === 'correction' ? [message.payload] : []));
}

const wall = (id: string, z: number, depth: number) => ({ id, x: 9.9, z, width: 0.2, depth, yaw: 0 });

describe('SpaceActor.handleMove', () => {
  it('accepts a clear move and relays it to the peers in the next flush, not to the mover', async () => {
    const { space } = field();
    const mover = attachPlayer(space, { x: 5, z: 5 });
    const peer = attachPlayer(space, { x: 15, z: 15 }, 'peer');
    space.handleMove(move(5.5, 5.5, 90, 'run'), mover.entityId);
    space.flushMoves();
    expect(positionOf(space, mover.entityId)).toEqual({ x: 5.5, z: 5.5 });
    expect(entityMoves(await collectMessages(peer.outbox))).toEqual([{ id: mover.entityId, x: 5.5, z: 5.5, facing: 90, gait: 'run' }]);
    const own = await collectMessages(mover.outbox);
    expect(own.filter((message) => message.tag === 'moves' || message.tag === 'correction')).toEqual([]);
  });

  /** A client refuses a `moves` frame over the cap, so a crowd's batch goes out in as many frames as it takes, none lost. */
  it('splits a batch larger than one frame holds across frames, in order', async () => {
    const { space } = field();
    const peer = attachPlayer(space, { x: 19, z: 19 }, 'peer');
    const count = SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame + 1;
    const movers = Array.from({ length: count }, (_, index) => attachPlayer(space, { x: 1 + (index % 17), z: 1 + Math.floor(index / 17) }, `mover-${index}`));
    for (const mover of movers) space.handleMove(move(mover.character.position.x + 0.1, mover.character.position.z), mover.entityId);
    space.flushMoves();
    const messages = await collectMessages(peer.outbox);
    expect(messages.flatMap((message) => (message.tag === 'moves' ? [message.payload.moves.length] : []))).toEqual([
      SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame,
      1,
    ]);
    expect(entityMoves(messages).map((entry) => entry.id)).toEqual(movers.map((mover) => mover.entityId));
  });

  /** A client may send any degree value; the stored and broadcast facing is the wrapped one. */
  it('normalizes the facing before storing and broadcasting it', async () => {
    const { space } = field();
    const mover = attachPlayer(space, { x: 5, z: 5 });
    const peer = attachPlayer(space, { x: 15, z: 15 }, 'peer');
    space.handleMove(move(5.1, 5, 450), mover.entityId);
    space.flushMoves();
    expect(space.snapshotForPlayer(mover.entityId)?.character.facing).toBe(90);
    expect(entityMoves(await collectMessages(peer.outbox))[0]?.facing).toBe(90);
    space.handleMove(move(5.2, 5, -90), mover.entityId);
    expect(space.snapshotForPlayer(mover.entityId)?.character.facing).toBe(270);
  });

  it('rejects a move that crosses a blocker and corrects the client to the last accepted position', async () => {
    const { space } = field({ blockers: [wall('wall', 0, 20)] });
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    space.handleMove(move(10.8, 10), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 9.2, z: 10 });
    expect(await corrections(mover.outbox)).toEqual([{ x: 9.2, z: 10 }]);
  });

  it('rejects a move out of the world', async () => {
    const { space } = field();
    const mover = attachPlayer(space, { x: 0.5, z: 10 });
    space.handleMove(move(-0.5, 10), mover.entityId);
    expect(await corrections(mover.outbox)).toEqual([{ x: 0.5, z: 10 }]);
  });

  it('spends an allowance that only the server clock refills, so rapid messages buy no distance', async () => {
    const { clock, space } = field();
    const mover = attachPlayer(space, { x: 5, z: 5 });
    // Two seconds of running with a quarter to spare: 7.5 m in the bank at the join.
    space.handleMove(move(9, 5), mover.entityId);
    space.handleMove(move(12.4, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 12.4, z: 5 });
    for (let message = 0; message < 20; message += 1) space.handleMove(move(12.6, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 12.4, z: 5 });
    clock.ms += 100;
    space.handleMove(move(12.7, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 12.7, z: 5 });
    expect(await corrections(mover.outbox)).toHaveLength(20);
  });

  it('never banks more than two seconds of allowance', () => {
    const { clock, space } = field();
    const mover = attachPlayer(space, { x: 5, z: 5 });
    clock.ms += 60_000;
    space.handleMove(move(12.6, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 5, z: 5 });
    space.handleMove(move(12.5, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 12.5, z: 5 });
  });

  it('accepts the reports a stalled connection held back when they arrive together, up to what the allowance holds', () => {
    /** A client running east, reporting 0.3 m every 100 ms, whose reports of a stall all arrive as it ends: which of those were accepted. */
    const burstAfterStall = (stallMs: number): boolean[] => {
      const { clock, space } = field();
      const mover = attachPlayer(space, { x: 2, z: 10 });
      let x = 2;
      const report = (): boolean => {
        x += 0.3;
        space.handleMove(move(x, 10, 90, 'run'), mover.entityId);
        return positionOf(space, mover.entityId)?.x === x;
      };
      for (let onTime = 0; onTime < 5; onTime += 1) {
        clock.ms += 100;
        report();
      }
      clock.ms += stallMs;
      return Array.from({ length: stallMs / 100 }, report);
    };
    expect(burstAfterStall(1500)).toEqual(Array.from({ length: 15 }, () => true));
    // The 7.5 m the allowance holds is 25 reports to within rounding, so the 25th is left unjudged.
    const overdrawn = burstAfterStall(3000);
    expect(overdrawn.slice(0, 24)).toEqual(Array.from({ length: 24 }, () => true));
    expect(overdrawn.slice(25)).toEqual(Array.from({ length: 5 }, () => false));
  });

  it('charges a move with an illegal path its length, as if it had been walked', async () => {
    const { clock, space } = field({ blockers: [wall('wall', 0, 20)] });
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    // Four 1.6 m moves through the wall leave 1.1 m of the 7.5 m: not the 1.2 m back to x 8.
    for (let attempt = 0; attempt < 4; attempt += 1) space.handleMove(move(10.8, 10), mover.entityId);
    space.handleMove(move(8, 10), mover.entityId);
    // 20 ms refill 0.075 m, which is still short; 40 ms refill the 0.15 m that covers it.
    clock.ms += 20;
    space.handleMove(move(8, 10), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 9.2, z: 10 });
    clock.ms += 20;
    space.handleMove(move(8, 10), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 8, z: 10 });
    expect(await corrections(mover.outbox)).toEqual(Array.from({ length: 6 }, () => ({ x: 9.2, z: 10 })));
  });

  it('charges nothing for a move longer than the allowance', async () => {
    const { space } = field();
    const mover = attachPlayer(space, { x: 5, z: 5 });
    for (let attempt = 0; attempt < 3; attempt += 1) space.handleMove(move(12.6, 5), mover.entityId);
    space.handleMove(move(12.5, 5), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 12.5, z: 5 });
    expect(await corrections(mover.outbox)).toEqual(Array.from({ length: 3 }, () => ({ x: 5, z: 5 })));
  });

  /**
   * A client running north past a box and east round its north-west corner at (8, 8), whose
   * reports of a stall arrive together. The corner waypoint is the first the allowance does not
   * cover, so the report after it is measured from the position before the corner, and that
   * straight line cuts through the box.
   */
  it('charges the report after a waypoint the allowance refused, which cuts the corner the waypoint went round', async () => {
    const { clock, space } = field({ blockers: [{ id: 'box', x: 8, z: 8, width: 4, depth: 2, yaw: 0 }] });
    const mover = attachPlayer(space, { x: 7.6, z: 15.6 });
    // 24 reports of 0.3 m spend 7.2 m of the 7.5 m, up to 0.4 m short of the corner's latitude.
    for (let report = 1; report <= 24; report += 1) space.handleMove(move(7.6, 15.6 - 0.3 * report, 180, 'run'), mover.entityId);
    const beforeCorner = { x: 7.6, z: 15.6 - 0.3 * 24 };
    expect(positionOf(space, mover.entityId)).toEqual(beforeCorner);
    // The waypoint is 0.8 m on, more than the 0.3 m left.
    space.handleMove(move(7.6, 7.6, 180, 'run'), mover.entityId);
    // 250 ms later 1.24 m are banked: enough for the 1.13 m to the next report, whose path is not legal.
    clock.ms += 250;
    space.handleMove(move(8.4, 7.6, 90, 'run'), mover.entityId);
    // That leaves 0.11 m: a legal 0.3 m step the bank covered before the charge is refused, a 0.1 m one accepted.
    space.handleMove(move(7.6, 8.1, 180, 'run'), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual(beforeCorner);
    space.handleMove(move(7.6, 8.3, 180, 'run'), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 7.6, z: 8.3 });
    expect(await corrections(mover.outbox)).toEqual(Array.from({ length: 3 }, () => beforeCorner));
  });

  describe('against the step height', () => {
    // The hall's porch is a meter up, with its stair run on the east side at z 10.04 to 11.76.
    const hall = { placements: [{ id: 'hall-1', modelId: 'hall', x: 10, z: 10, yaw: 0, elevation: 0 }] };

    it('rejects a move from the ground onto the porch', async () => {
      const { space } = field(hall);
      const mover = attachPlayer(space, { x: 12.72, z: 12.5 });
      space.handleMove(move(12.12, 12.5), mover.entityId);
      expect(await corrections(mover.outbox)).toEqual([{ x: 12.72, z: 12.5 }]);
    });

    it('accepts the same climb up the treads', async () => {
      const { clock, space } = field(hall);
      const mover = attachPlayer(space, { x: 14.5, z: 10.9 });
      for (let x = 14.25; x >= 12; x -= 0.25) {
        clock.ms += 100;
        space.handleMove(move(x, 10.9), mover.entityId);
      }
      expect(positionOf(space, mover.entityId)).toEqual({ x: 12, z: 10.9 });
      expect(await corrections(mover.outbox)).toEqual([]);
    });
  });

  it("accepts a move through another player's position", async () => {
    const { space } = field();
    attachPlayer(space, { x: 10, z: 10 }, 'bystander');
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    space.handleMove(move(10, 10), mover.entityId);
    space.handleMove(move(10.8, 10), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: 10.8, z: 10 });
    expect(await corrections(mover.outbox)).toEqual([]);
  });

  it('blocks at an NPC where its sector puts it in the space, which is where its entity is drawn', async () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine({ middle: { npcs: [makeNPC('guard', { x: 10, z: 10 }, {})] } })));
    // Middle starts at x 20, so its guard stands at (30, 10); (10, 10) is open ground in West.
    const beside = attachPlayer(space, { x: 29, z: 10 }, 'beside');
    const elsewhere = attachPlayer(space, { x: 9, z: 10 }, 'elsewhere');
    space.handleMove(move(30, 10), beside.entityId);
    space.handleMove(move(10, 10), elsewhere.entityId);
    expect(positionOf(space, elsewhere.entityId)).toEqual({ x: 10, z: 10 });
    expect(await corrections(elsewhere.outbox)).toEqual([]);
    const seen = await collectMessages(beside.outbox);
    expect(seen.flatMap((message) => (message.tag === 'correction' ? [message.payload] : []))).toEqual([{ x: 29, z: 10 }]);
    expect(entities(seen).filter((entity) => entity.kind === 'npc')).toMatchObject([{ id: 'npc:Middle/guard', x: 30, z: 10 }]);
  });

  it.each<[string, Partial<Sector>]>([
    ['an NPC', { npcs: [makeNPC('guard', { x: 10, z: 10 }, {})] }],
    ['a gap narrower than the body', { blockers: [wall('north', 0, 9.85), wall('south', 10.15, 9.85)] }],
  ])('does not let a fully accrued allowance carry a move through %s', async (_label, overrides) => {
    const { space } = field(overrides);
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    space.handleMove(move(10.8, 10), mover.entityId);
    expect(await corrections(mover.outbox)).toEqual([{ x: 9.2, z: 10 }]);
  });

  it('accepts the same move through a gap the body fits', async () => {
    const { space } = field({ blockers: [wall('north', 0, 9.79), wall('south', 10.21, 9.79)] });
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    space.handleMove(move(10.8, 10), mover.entityId);
    expect(await corrections(mover.outbox)).toEqual([]);
  });

  it('logs a rejected move once per player every five seconds, with the count it held back', () => {
    const { logger, records } = recordingLogger();
    const { clock, space } = field({}, logger);
    const mover = attachPlayer(space, { x: 5, z: 5 });
    const rejected = () => records.filter((record) => record['msg'] === 'move rejected');
    for (let message = 0; message < 4; message += 1) space.handleMove(move(15, 5), mover.entityId);
    expect(rejected()).toMatchObject([{ level: 40, entity_id: mover.entityId, from: '5,5', to: '15,5', suppressed_since_last: 0 }]);
    clock.ms += 5000;
    space.handleMove(move(15, 5), mover.entityId);
    expect(rejected()).toHaveLength(2);
    expect(rejected()[1]).toMatchObject({ suppressed_since_last: 3 });
  });
});

/**
 * A walk or a jog spends a credit of seconds at its gait's speed. The credit refills at 1.25 s a
 * second whatever gait is reported and holds 7.5 s, what the allowance covers at a walk. Meters
 * past it were run.
 */
describe('SpaceActor.handleMove against the reported gait', () => {
  /** Running is free: a dreamer who runs gets Balance back at their role's rate, as one standing still does. */
  it('drains nothing for a run, and recovers as standing does', () => {
    const { clock, space } = field({ size: { width: 100, depth: 20 } });
    const runner = attachPlayer(space, { x: 2, z: 10 }, 'runner', { character: { energy: energy({ balanceCurrent: 50 }) } });
    for (let step = 1; step <= 32; step += 1) {
      clock.ms += 125;
      space.handleMove(move(2 + 0.375 * step, 10, 90, 'run'), runner.entityId);
      space.step(0.125);
    }
    expect(positionOf(space, runner.entityId)).toEqual({ x: 14, z: 10 });
    expect(energyOf(space, runner.entityId).balanceCurrent).toBe(50 + 4 * COMBAT.balancePerSecond.none);
  });
});

describe("SpaceActor.handleMove over Lunge's leap", () => {
  const CONTACT = monsterKind('ghost').radius + RADIUS;
  /** As far off the Ghost as Lunge reaches, south of it, so the leap runs north along x = 10. */
  const LUNGE_FROM: Point = { x: GHOST_AT.x, z: GHOST_AT.z - CONTACT - ABILITIES.lunge.range };
  /** Where a Lunge from `LUNGE_FROM` lands: in contact with the Ghost. */
  const LANDING: Point = { x: LUNGE_FROM.x, z: LUNGE_FROM.z + ABILITIES.lunge.range };
  /** The 1.25 s run after a whole leap, at a run's 3 m a second, that a hidden tab's 2 s catch-up reports with it. */
  const RUN_AFTER = 1.25 * 3;
  /** How far off the Ghost a move may head and still count as the leap (the server's `LEAP_AIM_SLACK_METERS`). */
  const SLACK = 1.25;

  /** Moves the Ghost as its chase would, which nothing in these tests drives. */
  function moveGhost(space: SpaceActor, to: Point): void {
    (space as unknown as { monsters: Map<string, { position: Point }> }).monsters.get(GHOST)!.position = to;
  }

  function lunger(at: Point) {
    const world = arena({ size: { width: 30, depth: 30 } });
    const fighter = attachPlayer(world.space, at, 'fighter', {
      character: { progression: progression('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    world.space.handleTarget(GHOST, fighter.entityId);
    const allowance = () => world.space.handOver(fighter.entityId, false)!.transient.allowance;
    return { ...world, fighter, allowance };
  }

  /** Reports the leap north to the Ghost and the run east after it in one move, after a 2 s stall. */
  function stalledLeap(world: { clock: { ms: number }; space: SpaceActor }, entityId: string): Point {
    const to = { x: LANDING.x + RUN_AFTER, z: LANDING.z };
    world.clock.ms += 2000;
    world.space.handleMove(move(to.x, to.z, 90, 'run'), entityId);
    return to;
  }

  it('takes a whole leap and the run after it bunched into one report, charging the allowance only past the leap', async () => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    const to = stalledLeap(world, world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(to);
    // The report comes 6 m nearer the Ghost, north, which the leap carries, and the run east after it is
    // charged but for as much of it as heads within the slack of the Ghost.
    const left = world.allowance();
    expect(left).toBeGreaterThan(7.5 - RUN_AFTER);
    expect(left).toBeLessThanOrEqual(7.5 - RUN_AFTER + SLACK);
  });

  /** The stall refills the allowance by its 7.5 m, so what is left after the report says the leap's progress was exempt. */
  it('takes the same report from an allowance spent to nothing just before Lunge', async () => {
    const world = lunger({ x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z });
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    const to = stalledLeap(world, world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(to);
    const left = world.allowance();
    expect(left).toBeGreaterThan(7.5 - RUN_AFTER);
    expect(left).toBeLessThanOrEqual(7.5 - RUN_AFTER + SLACK);
  });

  /**
   * The Fighter runs east, beside the Ghost, for 2.2 s at a run before their client starts the leap,
   * which their allowance carries. The leap, 6 m toward the Ghost from there, and the run after it
   * to contact come in one report after a 2 s stall: 8.7 m straight toward the Ghost, of which the
   * leap carries its 6.6 m.
   */
  it('takes a leap the Fighter set out on only after running on beside the Ghost, reported bunched after a stall', async () => {
    const world = lunger({ x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z });
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    let at = LUNGE_FROM;
    for (let report = 1; report <= 22; report += 1) {
      world.clock.ms += 100;
      at = { x: LUNGE_FROM.x + 0.3 * report, z: LUNGE_FROM.z };
      world.space.handleMove(move(at.x, at.z, 90, 'run'), world.fighter.entityId);
    }
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(at);
    const away = distance(at, GHOST_AT);
    const contact = { x: at.x + ((GHOST_AT.x - at.x) / away) * (away - CONTACT), z: at.z + ((GHOST_AT.z - at.z) / away) * (away - CONTACT) };
    expect(distance(at, contact)).toBeGreaterThan(7.5);
    world.clock.ms += 2000;
    world.space.handleMove(move(contact.x, contact.z, 315, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(contact);
  });

  /** A modified client's Lunge held back and spent on a move that does not head for the Ghost. */
  it.each([
    { way: 'beside the Ghost', to: { x: LUNGE_FROM.x + 7.5 + 0.5, z: LUNGE_FROM.z } },
    { way: 'away from the Ghost', to: { x: LUNGE_FROM.x - 7.2, z: LUNGE_FROM.z - 2.5 } },
  ])('charges a report $way past the slack after Lunge, so one past the allowance is corrected', async ({ to }) => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    expect(distance(LUNGE_FROM, to)).toBeGreaterThan(7.5);
    world.space.handleMove(move(to.x, to.z, 90, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([LUNGE_FROM]);
  });

  /** A Lunge from contact carries a step toward the Ghost only as far as the slack past its center, so 2 m north are charged the rest. */
  it("carries a step from contact no further than the slack past the Ghost's center", () => {
    const at = { x: GHOST_AT.x, z: GHOST_AT.z - CONTACT };
    const world = lunger(at);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.space.handleMove(move(at.x, at.z + 2, 0, 'run'), world.fighter.entityId);
    expect(world.allowance()).toBeCloseTo(7.5 - (2 - CONTACT - SLACK), 9);
  });

  /**
   * The Fighter's client stands on the Ghost's own point, as a modified one may: a report from there
   * heads into the slack whichever way it goes, so the leap carries it only to the slack's edge, and
   * 12 m east from there are corrected.
   */
  it("carries a report from the Ghost's own point only to the slack's edge", async () => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    const center = { x: LUNGE_FROM.x, z: LUNGE_FROM.z + 2 };
    moveGhost(world.space, center);
    world.space.handleMove(move(center.x, center.z, 0, 'run'), world.fighter.entityId);
    const off = { x: center.x + 1.5, z: center.z };
    world.space.handleMove(move(off.x, off.z, 90, 'run'), world.fighter.entityId);
    world.space.handleMove(move(off.x + 12, off.z, 90, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([off]);
    // The step onto the Ghost's point was carried whole, and the 1.5 m off it all but the part past the slack.
    expect(world.allowance()).toBeCloseTo(7.5 - (1.5 - SLACK), 9);
  });

  /**
   * The Ghost walks 6 m east after Lunge finds it, and the Fighter's client leaps at it there from an
   * allowance spent to nothing. The leap carries the step toward where the server holds the Ghost
   * now, which heads about 31 degrees past the slack of where it stood, so the 0.375 m the 0.1 s
   * refill leaves is all still there.
   */
  it('carries a leap toward the Ghost where the server holds it now, after it walked off where Lunge found it', async () => {
    const world = lunger({ x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z });
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    const now = { x: GHOST_AT.x + 6, z: GHOST_AT.z };
    moveGhost(world.space, now);
    world.clock.ms += 100;
    const away = distance(LUNGE_FROM, now);
    const to = { x: LUNGE_FROM.x + ((now.x - LUNGE_FROM.x) / away) * 0.8, z: LUNGE_FROM.z + ((now.z - LUNGE_FROM.z) / away) * 0.8 };
    world.space.handleMove(move(to.x, to.z, 45, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(world.allowance()).toBeCloseTo(0.375, 9);
  });

  /**
   * The Fighter's client leaps at the Ghost where it drew it as Lunge was answered, and a 2 s stall
   * bunches the leap into one report while the Ghost walks 5.6 m on east. The leap carries the 6 m
   * toward where the Ghost stood as Lunge found it, though they head about 32 degrees past the slack
   * of where the server holds it now.
   */
  it('carries a leap toward where the Ghost stood as Lunge found it, though it walked off during a stall', async () => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    moveGhost(world.space, { x: GHOST_AT.x + 5.6, z: GHOST_AT.z });
    world.clock.ms += 2000;
    world.space.handleMove(move(LANDING.x, LANDING.z, 0, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(world.allowance()).toBeCloseTo(7.5, 9);
  });

  /**
   * The Fighter uses Lunge 1.5 m off the Ghost, from an allowance spent to nothing, and runs 3 m off
   * south during the second their answer takes, which is charged in full, then leaps the 3.9 m back
   * to contact in 0.8 m reports. The leap carries its whole reach from wherever the client stands as
   * the answer comes, so the 0.75 m the run left, and the 0.375 m each report's 0.1 s refills, are
   * all still there.
   */
  it('carries a leap from where the Fighter ran off to while the answer came, longer than the way as Lunge was used', async () => {
    const at = { x: GHOST_AT.x, z: GHOST_AT.z - 1.5 };
    const world = lunger({ x: at.x - 7.5, z: at.z });
    world.space.handleMove(move(at.x, at.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.clock.ms += 1000;
    world.space.handleMove(move(at.x, at.z - 3, 180, 'run'), world.fighter.entityId);
    for (let report = 1; report <= 5; report += 1) {
      world.clock.ms += 100;
      world.space.handleMove(move(at.x, at.z - 3 + Math.min(3 + 1.5 - CONTACT, 0.8 * report), 0, 'run'), world.fighter.entityId);
    }
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(world.allowance()).toBeCloseTo(0.75 + 5 * 0.375, 9);
  });

  /**
   * From an allowance spent to nothing, a leap's reports arrive in one millisecond, as after a hidden
   * tab's catch-up, each 0.7 m straight at a Ghost that lies off both axes. What is left of each once
   * the leap's part is taken out is rounding, which is never charged.
   */
  it('charges nothing for the rounding left of a diagonal leap bunched into one millisecond, from a spent allowance', async () => {
    // A start from which every report leaves a residue of about 1e-16 m.
    const start = { x: 7.25, z: 6.1 };
    const away = distance(start, GHOST_AT);
    const way = { x: (GHOST_AT.x - start.x) / away, z: (GHOST_AT.z - start.z) / away };
    const world = lunger({ x: start.x + 7.5, z: start.z });
    world.space.handleMove(move(start.x, start.z, 270, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    let at = start;
    for (let report = 1; report <= 5; report += 1) {
      at = { x: start.x + way.x * 0.7 * report, z: start.z + way.z * 0.7 * report };
      world.space.handleMove(move(at.x, at.z, 37, 'run'), world.fighter.entityId);
    }
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(at);
  });

  /**
   * The Fighter runs on east, beside the Ghost, through a stall before their client hears the
   * Lunge was taken, the run's reports bunched and spending the allowance, then leaps from there
   * straight at the Ghost: the leap carries every step that comes nearer it, wherever it set out.
   */
  it('takes a leap set out after a bunched run beside the Ghost, from wherever the Fighter stood then', async () => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    const ran = { x: LUNGE_FROM.x + 7.5, z: LUNGE_FROM.z };
    world.clock.ms += 2000;
    world.space.handleMove(move(ran.x, ran.z, 90, 'run'), world.fighter.entityId);
    const away = distance(ran, GHOST_AT);
    let at = ran;
    for (let step = 1; step <= 3; step += 1) {
      world.clock.ms += 50;
      at = { x: ran.x + ((GHOST_AT.x - ran.x) / away) * 0.8 * step, z: ran.z + ((GHOST_AT.z - ran.z) / away) * 0.8 * step };
      world.space.handleMove(move(at.x, at.z, 315, 'run'), world.fighter.entityId);
    }
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual(at);
  });

  /**
   * A modified client folds a sideways run into the leap's report, east or west of the Ghost: the
   * leap carries the part that heads within the slack of the Ghost, along the slack's edge on that
   * side, and the rest of the 5 m report, the sine of its turn past that edge, is charged.
   */
  it.each([
    { side: 'east', x: 3 },
    { side: 'west', x: -3 },
  ])("charges a move's part beside the Ghost past the slack, however it is folded into the leap ($side)", ({ x }) => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.space.handleMove(move(LUNGE_FROM.x + x, LUNGE_FROM.z + 4, 30, 'run'), world.fighter.entityId);
    const pastEdge = Math.atan2(3, 4) - Math.asin(SLACK / distance(LUNGE_FROM, GHOST_AT));
    expect(world.allowance()).toBeCloseTo(7.5 - 5 * Math.sin(pastEdge), 9);
  });

  /**
   * From this start, the edge of the slack's cone lies so exactly on its circle that rounding puts
   * the edge a hair outside it. A 1 m report square to the way to the Ghost is still charged the sine
   * of its turn past that edge, not its whole length.
   */
  it('charges a report past the slack its turn past the edge, where rounding puts the edge just outside the slack', () => {
    const start = { x: 3.65, z: 9.25 };
    const world = lunger(start);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.space.handleMove(move(start.x, start.z - 1, 180, 'run'), world.fighter.entityId);
    const away = distance(start, GHOST_AT);
    const turn = Math.acos(-(GHOST_AT.z - start.z) / away);
    expect(world.allowance()).toBeCloseTo(7.5 - Math.sin(turn - Math.asin(SLACK / away)), 9);
  });

  /**
   * From an allowance spent to nothing, a modified client reports a move into the Ghost's slack
   * through a blocker beside the leap's line. The move is refused but spends the leap's meters it
   * would have carried, as it spends the allowance, so the honest-looking reports after it are
   * charged past what is left and corrected.
   */
  it('spends the leap on a move into the slack that a blocker refuses', async () => {
    const blockers = [{ id: 'blocker-1', x: 10.45, z: 5.8, width: 0.35, depth: 0.8, yaw: 0 }];
    const world = arena({ size: { width: 30, depth: 30 }, blockers });
    const fighter = attachPlayer(world.space, { x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z }, 'fighter', {
      character: { progression: progression('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    world.space.handleTarget(GHOST, fighter.entityId);
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), fighter.entityId);
    world.space.handleUseAbility('lunge', fighter.entityId);
    world.space.handleMove(move(10.9, 9.5, 0, 'run'), fighter.entityId);
    for (let report = 1; report <= 2; report += 1) {
      world.clock.ms += 100;
      world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z + 0.8 * report, 0, 'run'), fighter.entityId);
    }
    // The move through the blocker is refused, and the second report finds no leap left to carry it.
    expect(await corrections(fighter.outbox)).toEqual([LUNGE_FROM, { x: LUNGE_FROM.x, z: LUNGE_FROM.z + 0.8 }]);
  });

  /**
   * From an allowance spent to nothing, the leap carries 6 m toward the Ghost in one report, and the
   * Ghost then walks 10 m on north. A further 2 m toward it is carried only by the 0.6 m the leap's
   * reach has left, so it is corrected.
   */
  it("carries no more than the leap's reach toward a Ghost that walks on", async () => {
    const world = lunger({ x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z });
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.space.handleMove(move(LANDING.x, LANDING.z, 0, 'run'), world.fighter.entityId);
    moveGhost(world.space, { x: GHOST_AT.x, z: GHOST_AT.z + 10 });
    world.space.handleMove(move(LANDING.x, LANDING.z + 2, 0, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([LANDING]);
  });

  /**
   * The Ghost is gone from the space before the leap is reported, as a minion that crumbles. From an
   * allowance spent to nothing, the leap still carries its step toward where the Ghost stood as Lunge
   * found it, so the 0.375 m the 0.1 s refill leaves is all still there.
   */
  it('carries a leap toward where the Ghost stood as Lunge found it, once it is gone from the space', async () => {
    const world = lunger({ x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z });
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    (world.space as unknown as { monsters: Map<string, unknown> }).monsters.delete(GHOST);
    world.clock.ms += 100;
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z + 0.8, 0, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(world.allowance()).toBeCloseTo(0.375, 9);
  });

  /**
   * The server holds the Ghost at contact as Lunge is used, so the leap lands at the Fighter's own
   * feet, while their client draws it 0.65 m further off, a step's lag behind, and leaps that gap.
   * From an allowance spent to nothing, the leap carries the whole step, which stays within the
   * slack past the Ghost's center.
   */
  it('takes a leap toward a Ghost drawn behind where the server holds it at contact, from a spent allowance', async () => {
    const at = { x: GHOST_AT.x, z: GHOST_AT.z - CONTACT };
    const world = lunger({ x: at.x - 7.5, z: at.z });
    world.space.handleMove(move(at.x, at.z, 90, 'run'), world.fighter.entityId);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.clock.ms += 100;
    world.space.handleMove(move(at.x, at.z + 0.65, 0, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([]);
    expect(positionOf(world.space, world.fighter.entityId)).toEqual({ x: at.x, z: at.z + 0.65 });
  });

  /** To the landing, back, and to it again: the second Lunge set the leap's meters rather than adding to them, so the third report is charged past them. */
  it("exempts one leap's meters, not two, from Lunge used twice", async () => {
    const world = lunger(LUNGE_FROM);
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    world.clock.ms += ABILITIES.lunge.cooldownSeconds.atRank1 * 1000;
    world.space.handleUseAbility('lunge', world.fighter.entityId);
    expect(energyOf(world.space, world.fighter.entityId).spiritCurrent).toBe(100 - 2 * ABILITIES.lunge.cost);
    world.space.handleMove(move(LANDING.x, LANDING.z, 0, 'run'), world.fighter.entityId);
    world.space.handleMove(move(LUNGE_FROM.x, LUNGE_FROM.z, 180, 'run'), world.fighter.entityId);
    world.space.handleMove(move(LANDING.x, LANDING.z, 0, 'run'), world.fighter.entityId);
    expect(await corrections(world.fighter.outbox)).toEqual([LUNGE_FROM]);
  });
});

/**
 * An honest client, as the predictor moves and reports: substeps of at most 5 cm through
 * `resolveMove`, a report every 100 ms, and a waypoint report before any substep that would make
 * the segment from the last report one `isLegalMove` refuses.
 */
describe('a corner slide reported by an honest client', () => {
  const cases = (['jog', 'run'] as const).flatMap((gait) => [16, 50, 99, 150].map((frameMs) => ({ gait, frameMs })));

  it.each(cases)('is accepted at a $gait with $frameMs ms frames', async ({ gait, frameMs }) => {
    const { clock, world, space } = field({ blockers: [{ id: 'box', x: 8, z: 8, width: 4, depth: 2, yaw: 0 }] });
    const collision = buildSpaceCollision(world.spaces.get(OUTDOOR_SPACE_ID)!, world.registry);
    let position: Point = { x: 7.5, z: 9.5 };
    const mover = attachPlayer(space, position);
    let lastReport = position;
    let sinceReport = 0;
    const report = () => {
      space.handleMove(move(position.x, position.z, 135, gait), mover.entityId);
      lastReport = position;
    };
    // North-east into the box's west face, along it, and round its north-west corner.
    const heading = Math.SQRT1_2;
    for (let elapsed = 0; elapsed < 2000; elapsed += frameMs) {
      clock.ms += frameMs;
      for (let remaining = (gaitMetersPerSecond(gait) * frameMs) / 1000; remaining > 1e-9; remaining -= MOVE_SUBSTEP) {
        const length = Math.min(MOVE_SUBSTEP, remaining);
        const next = resolveMove(
          collision,
          position,
          { x: position.x + heading * length, z: position.z - heading * length },
          SOMNIO_CONSTANTS.playerSlimRadius,
          [],
          [],
        ).position;
        if (!isLegalMove(collision, lastReport, next, SOMNIO_CONSTANTS.playerSlimRadius, [])) report();
        position = next;
      }
      sinceReport += frameMs;
      if (sinceReport >= 100) {
        report();
        sinceReport = 0;
      }
    }
    expect(await corrections(mover.outbox)).toEqual([]);
    expect(positionOf(space, mover.entityId)).toEqual(lastReport);
    expect(lastReport.x).toBeGreaterThan(8.3);
    expect(lastReport.z).toBeLessThan(8 - SOMNIO_CONSTANTS.playerSlimRadius);
  });
});
