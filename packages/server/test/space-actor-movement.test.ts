import { describe, expect, it } from 'vitest';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Gait } from '@somnio/protocol';
import {
  ABILITIES,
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
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import { GHOST, GHOST_AT, arena, energy, energyOf, lucidity } from './support/combat.ts';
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

const wall = (id: string, z: number, depth: number) => ({ id, x: 9.9, z, width: 0.2, depth });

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
    const { clock, space } = field({ blockers: [{ id: 'box', x: 8, z: 8, width: 4, depth: 2 }] });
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
    ['a gap narrower than the body', { blockers: [wall('north', 0, 9.75), wall('south', 10.25, 9.75)] }],
  ])('does not let a fully accrued allowance carry a move through %s', async (_label, overrides) => {
    const { space } = field(overrides);
    const mover = attachPlayer(space, { x: 9.2, z: 10 });
    space.handleMove(move(10.8, 10), mover.entityId);
    expect(await corrections(mover.outbox)).toEqual([{ x: 9.2, z: 10 }]);
  });

  it('accepts the same move through a gap the body fits', async () => {
    const { space } = field({ blockers: [wall('north', 0, 9.65), wall('south', 10.35, 9.65)] });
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
  /** A dreamer at `at` whose balance stands at `balance`, on a field wide enough to run across. */
  function walker(balance: number, at: Point = { x: 2, z: 10 }) {
    const { clock, space } = field({ size: { width: 100, depth: 20 } });
    const mover = attachPlayer(space, at, 'walker', { character: { energy: energy({ balanceCurrent: balance }) } });
    const balanceNow = () => energyOf(space, mover.entityId).balanceCurrent;
    return { clock, space, mover, balanceNow };
  }

  /** Walks 7.5 m east in one report, which spends the whole allowance and the whole pace credit. */
  function spendBoth(space: SpaceActor, entityId: string): void {
    const at = positionOf(space, entityId)!;
    space.handleMove(move(at.x + 7.5, at.z, 90, 'walk'), entityId);
  }

  it('drains balance and holds recovery for a client that runs while reporting a walk', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    for (let report = 1; report <= 200; report += 1) {
      clock.ms += 100;
      space.handleMove(move(2 + 0.3 * report, 10, 90, 'walk'), mover.entityId);
      space.step(0.1);
    }
    expect(positionOf(space, mover.entityId)).toEqual({ x: 2 + 0.3 * 200, z: 10 });
    expect(balanceNow()).toBeLessThan(50);
  });

  it('charges nothing for an honest walk a stall bunched by just under the credit', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    let x = 2;
    const report = () => {
      x += 0.1;
      space.handleMove(move(x, 10, 90, 'walk'), mover.entityId);
    };
    for (let onTime = 0; onTime < 20; onTime += 1) {
      clock.ms += 100;
      report();
    }
    clock.ms += 7400;
    for (let held = 0; held < 74; held += 1) report();
    expect(positionOf(space, mover.entityId)).toEqual({ x, z: 10 });
    expect(balanceNow()).toBe(100);
  });

  /** After 2 s the allowance is back at its 7.5 m cap, the credit only at 2.5 s, so the credit binds first. */
  it('charges a walk past the credit once the credit, not the allowance, has run out', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    spendBoth(space, mover.entityId);
    clock.ms += 2000;
    let x = positionOf(space, mover.entityId)!.x;
    for (let report = 0; report < 25; report += 1) {
      x += 0.1;
      space.handleMove(move(x, 10, 90, 'walk'), mover.entityId);
    }
    expect(balanceNow()).toBe(100);
    space.handleMove(move(x + 0.4, 10, 90, 'walk'), mover.entityId);
    expect(positionOf(space, mover.entityId)).toEqual({ x: x + 0.4, z: 10 });
    expect(balanceNow()).toBe(99);
  });

  /**
   * 0.55 m walked against 0.25 s of credit runs 0.3 m, which drains a whole unit. A 1 mm jog a
   * millisecond later fits the credit, and must not bring jog recovery back inside the window.
   */
  it('holds recovery at the running pace for the window after a charged move, whatever the next move reports', () => {
    const { clock, space, mover, balanceNow } = walker(50);
    spendBoth(space, mover.entityId);
    clock.ms += 200;
    const at = positionOf(space, mover.entityId)!;
    space.handleMove(move(at.x + 0.55, 10, 90, 'walk'), mover.entityId);
    expect(balanceNow()).toBe(49);
    clock.ms += 1;
    space.handleMove(move(at.x + 0.551, 10, 90, 'jog'), mover.entityId);
    clock.ms += 239;
    space.step(0.24);
    expect(balanceNow()).toBe(49);
  });

  it('carries the running hold through a hand-over, so recovery on arrival waits for its window to end', () => {
    const { clock, space, mover, balanceNow } = walker(50);
    spendBoth(space, mover.entityId);
    clock.ms += 200;
    space.handleMove(move(positionOf(space, mover.entityId)!.x + 0.55, 10, 90, 'walk'), mover.entityId);
    const { checkpoint, transient } = space.handOver(mover.entityId, false)!;
    space.attach(checkpoint.character, checkpoint.inventory, new ConnectionOutbox(4096), 0, 'en', transient);
    const recovered: number[] = [];
    for (let step = 0; step < 2; step += 1) {
      clock.ms += 240;
      space.step(0.24);
      recovered.push(balanceNow());
    }
    // 12 balance a second standing for 0.24 s is 2.88, so the second step recovers two whole units.
    expect(recovered).toEqual([49, 51]);
  });

  /** Ten seconds of jogging on time leave the credit full, so it covers a stall's bunch of just under the allowance after them. */
  it('charges nothing for an honest jog a stall bunched by just under the allowance', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    let x = 2;
    const report = () => {
      x += 0.2;
      space.handleMove(move(x, 10, 90, 'jog'), mover.entityId);
    };
    for (let onTime = 0; onTime < 100; onTime += 1) {
      clock.ms += 100;
      report();
    }
    clock.ms += 3700;
    for (let held = 0; held < 37; held += 1) report();
    expect(positionOf(space, mover.entityId)).toEqual({ x, z: 10 });
    expect(balanceNow()).toBe(100);
  });

  /** A blow winds the jogger as a stall begins: 1 s of jogging and 4 s of winded walking arrive together, 6 m the allowance accepts and 5 s of credit. */
  it('charges nothing for an honest bunch that turns from a jog to a walk', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    let x = 2;
    const report = (gait: Gait, meters: number) => {
      x += meters;
      space.handleMove(move(x, 10, 90, gait), mover.entityId);
    };
    for (let onTime = 0; onTime < 100; onTime += 1) {
      clock.ms += 100;
      report('jog', 0.2);
    }
    clock.ms += 5000;
    for (let held = 0; held < 10; held += 1) report('jog', 0.2);
    for (let held = 0; held < 40; held += 1) report('walk', 0.1);
    expect(positionOf(space, mover.entityId)).toEqual({ x, z: 10 });
    expect(balanceNow()).toBe(100);
  });

  /**
   * 3.75 m a second reported as a jog spends 1.875 s of credit a second against the 1.25 s
   * refilled, so the 7.5 s of credit last 12 s; the 4 s after them cover 15 m against 5 s of
   * credit, and the 5 m past it were run.
   */
  it("charges a client that covers the allowance's pace while reporting a jog once its credit is spent", () => {
    const { clock, space, mover, balanceNow } = walker(100);
    for (let report = 1; report <= 160; report += 1) {
      clock.ms += 100;
      space.handleMove(move(2 + 0.375 * report, 10, 90, 'jog'), mover.entityId);
      if (report === 120) expect(balanceNow()).toBe(100);
    }
    expect(positionOf(space, mover.entityId)).toEqual({ x: 2 + 0.375 * 160, z: 10 });
    // 5 m run drains 16.7.
    expect(balanceNow()).toBe(83);
  });

  /**
   * The credit refills the same whatever gait is reported, so tiny reports at a faster gait buy
   * nothing for the walk reports beside them: each schedule below covers 2.4 m a second reported
   * as walking for 10 s, 24 s of credit against the 20 s refilled and held, and is charged the 4 m
   * past it, as walking alone is.
   */
  it.each([
    { schedule: 'nothing', reports: [] },
    { schedule: 'a jog, pausing before it', reports: [{ afterMs: 99, gait: 'jog' }] },
    { schedule: 'a jog, pausing before the walk', reports: [{ afterMs: 1, gait: 'jog' }] },
    {
      schedule: 'a run, then a jog',
      reports: [
        { afterMs: 98, gait: 'run' },
        { afterMs: 1, gait: 'jog' },
      ],
    },
    {
      schedule: 'two jogs',
      reports: [
        { afterMs: 51, gait: 'jog' },
        { afterMs: 48, gait: 'jog' },
      ],
    },
  ] as const)('charges a client that slips $schedule beside each walk', ({ reports }) => {
    const { clock, space, mover, balanceNow } = walker(100);
    let x = 2;
    for (let cycle = 0; cycle < 100; cycle += 1) {
      for (const { afterMs, gait } of reports) {
        clock.ms += afterMs;
        x += 0.000_001;
        space.handleMove(move(x, 10, 90, gait), mover.entityId);
      }
      clock.ms += 100 - reports.reduce((spent, { afterMs }) => spent + afterMs, 0);
      x += 0.24 - 0.000_001 * reports.length;
      space.handleMove(move(x, 10, 90, 'walk'), mover.entityId);
    }
    expect(positionOf(space, mover.entityId)).toEqual({ x, z: 10 });
    // 4 m run drains 13.3.
    expect(balanceNow()).toBe(87);
  });

  /** A turn on the spot reported as a run does not change how fast the credit refilled since the last move, before a door or a disconnect. */
  it('carries through a hand-over the credit the time since the last move refilled, whatever a turn reported', () => {
    const carried = (turn: Gait | undefined) => {
      const { clock, space, mover } = walker(100);
      spendBoth(space, mover.entityId);
      clock.ms += 2000;
      const at = positionOf(space, mover.entityId)!;
      if (turn !== undefined) space.handleMove(move(at.x, at.z, 0, turn), mover.entityId);
      return space.handOver(mover.entityId, false)!.transient.paceCredit;
    };
    expect([carried(undefined), carried('jog'), carried('run')]).toEqual([2.5, 2.5, 2.5]);
  });

  /** A run reported once a second holds recovery at the running pace for the second it covers, as a run reported every 100 ms does: 4 runs of 3 m drain 40, and only the step at each second's end recovers. */
  it('recovers next to nothing between run reports however seldom the client sends them', () => {
    const { clock, space, mover, balanceNow } = walker(50);
    for (let second = 1; second <= 4; second += 1) {
      space.handleMove(move(2 + 3 * second, 10, 90, 'run'), mover.entityId);
      for (let step = 0; step < 20; step += 1) {
        clock.ms += 50;
        space.step(0.05);
      }
    }
    expect(balanceNow()).toBe(12);
  });

  /**
   * Each use adds the way to the target at a walk to the credit past its cap, but no more than one
   * way's past it, however often Lunge is used standing still. 24 s at the allowance's pace
   * reported as a jog spend 45 s of credit against the 7.5 s and one way held and what refills once
   * the credit is back under its cap: about 6.3 s past it, 12.7 m run, which drains 42.
   */
  it("banks no more than one leap's credit from Lunge used again and again", () => {
    const { clock, space } = arena({ size: { width: 150, depth: 30 } });
    const contact = monsterKind('ghost').radius + SOMNIO_CONSTANTS.playerRadius;
    const from = GHOST_AT.z - contact - 2.9;
    const fighter = attachPlayer(space, { x: GHOST_AT.x, z: from }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    space.handleTarget(GHOST, fighter.entityId);
    for (let use = 0; use < 4; use += 1) {
      clock.ms += 10_000;
      space.handleUseAbility('lunge', fighter.entityId);
    }
    const balance = () => energyOf(space, fighter.entityId).balanceCurrent;
    expect(balance()).toBe(100 - 4 * 12);
    for (let report = 1; report <= 240; report += 1) {
      clock.ms += 100;
      space.handleMove(move(GHOST_AT.x + 0.375 * report, from, 90, 'jog'), fighter.entityId);
    }
    expect(positionOf(space, fighter.entityId)).toEqual({ x: GHOST_AT.x + 0.375 * 240, z: from });
    expect(balance()).toBe(10);
  });

  /** The whole way to the target at a walk goes into the credit, so the credit right after a Lunge from a full credit reads its cap and that many seconds. */
  it("adds the way to Lunge's target at a walk to the pace credit", () => {
    const { space } = arena({ size: { width: 30, depth: 30 } });
    const contact = monsterKind('ghost').radius + SOMNIO_CONSTANTS.playerRadius;
    const fighter = attachPlayer(space, { x: GHOST_AT.x, z: GHOST_AT.z - contact - 2.9 }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(space.handOver(fighter.entityId, false)!.transient.paceCredit).toBeCloseTo(7.5 + contact + 2.9, 9);
  });

  /** 1.5 m walked leave 6 s of credit, which the 2 s before Lunge refill to the cap, so the way is added to 7.5 s, not to the 6 s last counted. */
  it("adds the way to Lunge's target to the credit the time since the last move refilled", () => {
    const { clock, space } = arena({ size: { width: 30, depth: 30 } });
    const contact = monsterKind('ghost').radius + SOMNIO_CONSTANTS.playerRadius;
    const from = GHOST_AT.z - contact - 2.9;
    const fighter = attachPlayer(space, { x: GHOST_AT.x - 1.5, z: from }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    space.handleMove(move(GHOST_AT.x, from, 90, 'walk'), fighter.entityId);
    clock.ms += 2000;
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(space.handOver(fighter.entityId, false)!.transient.paceCredit).toBeCloseTo(7.5 + contact + 2.9, 9);
  });

  /** The leap's 2.9 m reported at a walk over half a second, with the allowance refilled a second and the credit spent. */
  it("charges nothing for Lunge's leap that a winded client reports at a walk", async () => {
    const { clock, space } = arena({ size: { width: 30, depth: 30 } });
    const contact = monsterKind('ghost').radius + SOMNIO_CONSTANTS.playerRadius;
    const from = GHOST_AT.z - contact - 2.9;
    const fighter = attachPlayer(space, { x: GHOST_AT.x - 7.5, z: from }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 14 }) },
    });
    space.handleMove(move(GHOST_AT.x, from, 180, 'walk'), fighter.entityId);
    clock.ms += 1000;
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    expect(energyOf(space, fighter.entityId).balanceCurrent).toBe(2);
    for (let report = 1; report <= 5; report += 1) {
      clock.ms += 100;
      space.handleMove(move(GHOST_AT.x, from + 0.58 * report, 0, 'walk'), fighter.entityId);
    }
    expect(positionOf(space, fighter.entityId)).toEqual({ x: GHOST_AT.x, z: from + 0.58 * 5 });
    expect(energyOf(space, fighter.entityId).balanceCurrent).toBe(2);
    expect(await corrections(fighter.outbox)).toEqual([]);
  });

  /**
   * A leap reported as a run holds recovery at the running pace for as long as its meters take at
   * the leap's 8 m a second, not at a run's 3: by its last report, held only for the window after it.
   */
  it("holds recovery for Lunge's leap reported as a run only as long as the leap takes", () => {
    const { clock, space } = arena({ size: { width: 30, depth: 30 } });
    const contact = monsterKind('ghost').radius + SOMNIO_CONSTANTS.playerRadius;
    const from = GHOST_AT.z - contact - 2.9;
    const fighter = attachPlayer(space, { x: GHOST_AT.x, z: from }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    space.handleTarget(GHOST, fighter.entityId);
    space.handleUseAbility('lunge', fighter.entityId);
    for (let report = 1; report <= 5; report += 1) {
      clock.ms += 100;
      space.handleMove(move(GHOST_AT.x, from + 0.58 * report, 0, 'run'), fighter.entityId);
    }
    expect(space.handOver(fighter.entityId, false)!.transient.runningSeconds).toBeCloseTo(0.25, 9);
  });

  /** Ten 0.3 m runs reported in the same millisecond: the first holds for the window, and each after it adds its 0.1 s at a run, however the reports bunch. */
  it('holds recovery for every run of a bunch, one after another', () => {
    const { space, mover } = walker(100);
    for (let report = 1; report <= 10; report += 1) space.handleMove(move(2 + 0.3 * report, 10, 90, 'run'), mover.entityId);
    expect(space.handOver(mover.entityId, false)!.transient.runningSeconds).toBeCloseTo(1.15, 9);
  });

  /** 3 m run hold recovery for a second; a 4 m walk right after, past the 2.5 s of credit 2 s refilled, is charged but leaves that second whole. */
  it('keeps a run hold whole through a charged walk after it', () => {
    const { clock, space, mover, balanceNow } = walker(100);
    spendBoth(space, mover.entityId);
    clock.ms += 2000;
    const at = positionOf(space, mover.entityId)!;
    space.handleMove(move(at.x + 3, 10, 90, 'run'), mover.entityId);
    space.handleMove(move(at.x + 7, 10, 90, 'walk'), mover.entityId);
    expect(balanceNow()).toBeLessThan(90);
    expect(space.handOver(mover.entityId, false)!.transient.runningSeconds).toBeCloseTo(1, 9);
  });

  /**
   * Reports however seldom hold recovery at their gait for as long as their meters take at it, and
   * a slower gait's report beside them cannot cut that short. Over 4 s of 50 ms steps, standing
   * would recover 48.
   */
  it.each([
    // Jogging recovers 4.8 a second; the step that ends each second's hold recovers standing.
    { schedule: 'a jog of 2 m once a second', balance: 50, reports: [{ atMs: 0, gait: 'jog', meters: 2 }], recovered: 20 },
    // Moving while winded recovers nothing; the step that ends each second's hold recovers standing.
    { schedule: 'a winded walk of 1 m once a second', balance: 5, reports: [{ atMs: 0, gait: 'walk', meters: 1 }], recovered: 2 },
    {
      schedule: 'a jog of 0.2 m with a 1 µm walk after it every 100 ms',
      balance: 50,
      reports: Array.from({ length: 10 }, (_, report) => [
        { atMs: 100 * report, gait: 'jog' as const, meters: 0.2 },
        { atMs: 100 * report + 1, gait: 'walk' as const, meters: 0.000_001 },
      ]).flat(),
      recovered: 19,
    },
  ] as const)('recovers at the gait of $schedule, not as standing', ({ balance, reports, recovered }) => {
    const { clock, space, mover, balanceNow } = walker(balance);
    let x = 2;
    for (let second = 0; second < 4; second += 1) {
      let next = 0;
      for (let step = 1; step <= 20; step += 1) {
        const stepAt = 1000 * second + 50 * step;
        for (; next < reports.length && 1000 * second + reports[next]!.atMs < stepAt; next += 1) {
          const { atMs, gait, meters } = reports[next]!;
          clock.ms = 1000 * second + atMs;
          x += meters;
          space.handleMove(move(x, 10, 90, gait), mover.entityId);
        }
        clock.ms = stepAt;
        space.step(0.05);
      }
    }
    expect(balanceNow()).toBe(balance + recovered);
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
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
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
    const blockers = [{ id: 'blocker-1', x: 10.45, z: 5.8, width: 0.35, depth: 0.8 }];
    const world = arena({ size: { width: 30, depth: 30 }, blockers });
    const fighter = attachPlayer(world.space, { x: LUNGE_FROM.x - 7.5, z: LUNGE_FROM.z }, 'fighter', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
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
    expect(energyOf(world.space, world.fighter.entityId).balanceCurrent).toBe(100 - 2 * ABILITIES.lunge.cost);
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
    const { clock, world, space } = field({ blockers: [{ id: 'box', x: 8, z: 8, width: 4, depth: 2 }] });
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
        const next = resolveMove(collision, position, { x: position.x + heading * length, z: position.z - heading * length }, RADIUS, [], []).position;
        if (!isLegalMove(collision, lastReport, next, RADIUS, [])) report();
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
    expect(lastReport.z).toBeLessThan(8 - RADIUS);
  });
});
