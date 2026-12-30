import { describe, expect, it } from 'vitest';
import { bodiesBlock, buildSpaceCollision, canStand, isLegalMove } from '../src/collision.ts';
import type { Body, SpaceCollision } from '../src/collision.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { distance } from '../src/geometry.ts';
import type { Point } from '../src/geometry.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { ROPE_METERS, draggedFacing, moveRefusal, pushLanding, ropeAfter } from '../src/moves.ts';
import type { MoveKind, MoveRefusal, MoveState, Rope } from '../src/moves.ts';
import type { Sector } from '../src/sector.ts';
import { TEST_REGISTRY, outdoorSector } from './support/worldFixture.ts';

const RADIUS = SOMNIO_CONSTANTS.playerSlimRadius;

function field(overrides: Partial<Sector> = {}): SpaceCollision {
  return buildSpaceCollision({ id: 'outdoors', sectors: [outdoorSector('Field', { x: 0, z: 0 }, overrides)] }, TEST_REGISTRY);
}

const OPEN_FIELD = field();

/** A wall running north and south whose west face stands at `x`. */
function wallAt(x: number): SpaceCollision {
  return field({ blockers: [{ id: 'wall', x, z: 0, width: 0.2, depth: 20, yaw: 0 }] });
}

/** An NPC as a dreamer's move meets one. */
function npcAt(x: number, z: number): Body {
  return { x, z, radius: RADIUS };
}

function legalBothWays(collision: SpaceCollision, a: Point, b: Point, npcs: readonly Body[]): boolean {
  return isLegalMove(collision, a, b, RADIUS, npcs) && isLegalMove(collision, b, a, RADIUS, npcs);
}

function ropeLength(rope: Rope): number {
  return rope.slice(1).reduce((length, point, index) => length + distance(rope[index]!, point), 0);
}

describe('moveRefusal', () => {
  function state(kind: MoveKind): MoveState {
    return {
      mover: { id: 'mira', x: 5, z: 5, fallen: false, holding: false },
      now: 10,
      readyAt: {},
      target: {
        id: 'aurel',
        kind: 'player',
        x: 5.7,
        z: 5,
        radius: SOMNIO_CONSTANTS.playerRadius,
        fallen: kind === 'drag',
        seated: false,
        held: false,
        holding: false,
      },
      clearLine: () => true,
    };
  }

  /** Each refusal with the change that brings it, in the order the rule judges them. */
  const FAULTS: readonly [MoveRefusal, (state: MoveState, kind: MoveKind) => MoveState][] = [
    ['fallen', (s) => ({ ...s, mover: { ...s.mover, fallen: true } })],
    ['seated', (s) => ({ ...s, mover: { ...s.mover, pose: 'seated' } })],
    ['dragging', (s) => ({ ...s, mover: { ...s.mover, holding: true } })],
    ['target', (s) => ({ ...s, target: { ...s.target!, kind: 'npc' } })],
    ['targetSeated', (s) => ({ ...s, target: { ...s.target!, seated: true } })],
    ['targetFallen', (s) => ({ ...s, target: { ...s.target!, fallen: true } })],
    ['targetStanding', (s) => ({ ...s, target: { ...s.target!, fallen: false } })],
    ['targetHeld', (s) => ({ ...s, target: { ...s.target!, held: true } })],
    ['targetDragging', (s) => ({ ...s, target: { ...s.target!, holding: true } })],
    ['cooldown', (s, kind) => ({ ...s, readyAt: { [kind]: 10.5 } })],
    ['reach', (s) => ({ ...s, target: { ...s.target!, x: 8 } })],
    ['wall', (s) => ({ ...s, clearLine: () => false })],
  ];

  /** The refusals that do not judge the move: Drag is the one move on the fallen, refused on the standing, and only Swap and Push wait on a cooldown or leave a dragger be. */
  const SKIPPED: Record<MoveKind, readonly MoveRefusal[]> = {
    swap: ['targetStanding'],
    push: ['targetStanding'],
    drag: ['targetFallen', 'targetDragging', 'cooldown'],
  };

  it.each(['swap', 'push', 'drag'] as const)('allows a %s once every need is met', (kind) => {
    expect(moveRefusal(state(kind), kind)).toBeUndefined();
  });

  it.each(['swap', 'push', 'drag'] as const)('names the first need a %s misses, in the order the rule judges them', (kind) => {
    const faults = FAULTS.filter(([refusal]) => !SKIPPED[kind].includes(refusal));
    faults.forEach(([refusal], index) => {
      const faulted = faults.slice(index).reduce((judged, [, fault]) => fault(judged, kind), state(kind));
      expect(moveRefusal(faulted, kind), refusal).toBe(refusal);
    });
  });

  it('waits on no cooldown for a drag', () => {
    expect(moveRefusal({ ...state('drag'), readyAt: { swap: 99, push: 99 } }, 'drag')).toBeUndefined();
  });

  it('refuses with no other dreamer targeted: none, the mover themselves, or another kind of body', () => {
    const base = state('swap');
    expect(moveRefusal({ ...base, target: undefined }, 'swap')).toBe('target');
    expect(moveRefusal({ ...base, target: { ...base.target!, id: 'mira' } }, 'swap')).toBe('target');
    expect(moveRefusal({ ...base, target: { ...base.target!, kind: 'monster' } }, 'swap')).toBe('target');
  });

  it('takes a floor pose for no refusal, and a cooldown ending at this moment for ready', () => {
    const base = state('push');
    expect(moveRefusal({ ...base, mover: { ...base.mover, pose: 'lying' } }, 'push')).toBeUndefined();
    expect(moveRefusal({ ...base, readyAt: { push: 10 } }, 'push')).toBeUndefined();
  });

  it('refuses a line either way refuses', () => {
    const base = state('swap');
    const mover = base.mover;
    expect(moveRefusal({ ...base, clearLine: (from) => from !== mover }, 'swap')).toBe('wall');
    expect(moveRefusal({ ...base, clearLine: (from) => from === mover }, 'swap')).toBe('wall');
  });

  it('answers reach before wall for a target out of touch behind a corner, and wall once in touch', () => {
    const cornered = field({ blockers: [{ id: 'block', x: 5, z: 5, width: 2, depth: 2, yaw: 0 }] });
    const clearLine = (from: Point, to: Point): boolean => isLegalMove(cornered, from, to, RADIUS, []);
    const base = { ...state('swap'), mover: { ...state('swap').mover, x: 4.6, z: 6.5 }, clearLine };
    const far = { ...base, target: { ...base.target!, x: 6.5, z: 4.6 } };
    expect(clearLine(far.mover, far.target)).toBe(false);
    expect(moveRefusal(far, 'swap')).toBe('reach');
    const thin = field({ blockers: [{ id: 'thin', x: 5, z: 0, width: 0.05, depth: 20, yaw: 0 }] });
    const near = {
      ...state('swap'),
      mover: { ...state('swap').mover, x: 4.69, z: 5 },
      target: { ...base.target!, x: 5.36, z: 5 },
      clearLine: (from: Point, to: Point): boolean => isLegalMove(thin, from, to, RADIUS, []),
    };
    expect(moveRefusal(near, 'swap')).toBe('wall');
  });
});

describe('pushLanding', () => {
  const FROM = { x: 10, z: 10 };
  const PUSHER = { x: 9.4, z: 10 };

  it('slides the target the whole push across open ground', () => {
    const landing = pushLanding(OPEN_FIELD, [], [], PUSHER, FROM, 90)!;
    expect(landing.x).toBeCloseTo(11, 9);
    expect(landing.z).toBeCloseTo(10, 9);
  });

  it('stops the target short of a wall, an NPC, and another body', () => {
    expect(pushLanding(wallAt(10.61), [], [], PUSHER, FROM, 90)!.x).toBeCloseTo(10.4, 9);
    expect(pushLanding(OPEN_FIELD, [npcAt(10.81, 10)], [], PUSHER, FROM, 90)!.x).toBeCloseTo(10.4, 9);
    expect(pushLanding(OPEN_FIELD, [], [{ x: 11.01, z: 10, radius: SOMNIO_CONSTANTS.playerRadius }], PUSHER, FROM, 90)!.x).toBeCloseTo(10.4, 9);
  });

  it('stops the target short of a ledge it would drop off', () => {
    // The hall's porch is 1.03 m high, its south edge at z 13.35 for x 11.42 to 12.42.
    const hall = field({ placements: [{ id: 'hall-1', modelId: 'hall', x: 10, z: 10, yaw: 0, elevation: 0 }] });
    const landing = pushLanding(hall, [], [], { x: 12, z: 14.35 }, { x: 12, z: 13.75 }, 180)!;
    expect(landing.z).toBeCloseTo(13.55, 9);
  });

  it('pushes straight away from the pusher, whichever way they face', () => {
    const landing = pushLanding(OPEN_FIELD, [], [], PUSHER, FROM, 270)!;
    expect(landing.x).toBeCloseTo(11, 9);
    expect(landing.z).toBeCloseTo(10, 9);
  });

  it("pushes from coincident centers along the pusher's facing, landing clear of the pusher", () => {
    const landing = pushLanding(OPEN_FIELD, [], [], FROM, FROM, 270)!;
    expect(landing.x).toBeCloseTo(9, 9);
    expect(distance(landing, FROM)).toBeGreaterThanOrEqual(2 * SOMNIO_CONSTANTS.playerRadius);
  });

  it('answers nothing where the target has 0.03 m to move', () => {
    expect(pushLanding(wallAt(10.23), [], [], PUSHER, FROM, 90)).toBeUndefined();
  });

  it('lands clear of a pusher the target overlaps, or not at all', () => {
    const overlapping = { x: 9.46, z: 10 };
    expect(pushLanding(wallAt(10.27), [], [], overlapping, FROM, 90)).toBeUndefined();
    const landing = pushLanding(wallAt(10.32), [], [], overlapping, FROM, 90)!;
    expect(landing.x).toBeCloseTo(10.1, 9);
    expect(distance(landing, overlapping)).toBeGreaterThanOrEqual(2 * SOMNIO_CONSTANTS.playerRadius);
  });
});

describe('ropeAfter', () => {
  it('backs a cut that lies in a wall off along its leg to the first point the body stands', () => {
    // The rope grazes a wall 0.195 m off, which its samples pass and a body standing there does not.
    const grazed = field({ blockers: [{ id: 'wall', x: 4.9, z: 0, width: 0.2, depth: 9.805, yaw: 0 }] });
    const { rope, body } = ropeAfter(
      grazed,
      [],
      [
        { x: 3.98, z: 10 },
        { x: 5.18, z: 10 },
      ],
      { x: 3.88, z: 10 },
    );
    expect(body.x).toBeCloseTo(5.15, 9);
    expect(body.z).toBeCloseTo(10, 9);
    expect(rope).toEqual([{ x: 3.88, z: 10 }, body]);
    expect(canStand(grazed, body, [])).toBe(true);
  });

  it('backs a cut that touches an NPC off along its leg', () => {
    const npcs = [npcAt(5, 10.395)];
    const { body } = ropeAfter(
      OPEN_FIELD,
      npcs,
      [
        { x: 3.98, z: 10 },
        { x: 5.18, z: 10 },
      ],
      { x: 3.83, z: 10 },
    );
    expect(body.x).toBeCloseTo(5.07, 9);
    expect(canStand(OPEN_FIELD, body, npcs)).toBe(true);
  });

  it('backs off a cut that stands where the leg from it to the dragger meets an NPC', () => {
    const npcs = [npcAt(5.95, 5.38985)];
    const cut = { x: 6.2, z: 5 };
    expect(canStand(OPEN_FIELD, cut, npcs)).toBe(true);
    expect(isLegalMove(OPEN_FIELD, { x: 5, z: 5 }, cut, RADIUS, npcs)).toBe(false);
    const { rope, body } = ropeAfter(
      OPEN_FIELD,
      npcs,
      [
        { x: 5.025, z: 5 },
        { x: 6.225, z: 5 },
      ],
      { x: 5, z: 5 },
    );
    expect(body.x).toBeCloseTo(6.21, 9);
    expect(rope.every((point, index) => index === 0 || legalBothWays(OPEN_FIELD, rope[index - 1]!, point, npcs))).toBe(true);
  });

  it('keeps a bend made while slack, and pulls the body round the corner along it', () => {
    // A block fills the north-west of the corner at (10.1, 10.1); the body lies south of it, and the dragger walks east, then north past its east face, and the body comes round into the north arm.
    const cornered = field({ blockers: [{ id: 'block', x: 0, z: 0, width: 10.1, depth: 10.1, yaw: 0 }] });
    const start = { x: 9.9, z: 10.4 };
    let rope: Rope = [{ x: 10.5, z: 10.4 }, start];
    const walk = [{ x: 10.6, z: 10.4 }, ...Array.from({ length: 21 }, (_, step) => ({ x: 10.6, z: 10.3 - step * 0.1 }))];
    let body: Point = start;
    for (const draggerTo of walk) {
      const after = ropeAfter(cornered, [], rope, draggerTo);
      rope = after.rope;
      body = after.body;
      expect(canStand(cornered, after.body, []), `${draggerTo.z}`).toBe(true);
      expect(
        rope.every((point, index) => index === 0 || legalBothWays(cornered, rope[index - 1]!, point, [])),
        `${draggerTo.z}`,
      ).toBe(true);
      if (draggerTo.z.toFixed(1) === '9.9') {
        expect(rope).toHaveLength(3);
        expect(rope[1]!.z).toBeCloseTo(10.1, 9);
        expect(after.body).toEqual(start);
      }
    }
    expect(body.z).toBeLessThan(10);
  });

  it('keeps every leg legal, the body where it stands, still while slack, and the rope its length but after a back-off, over seeded walks', () => {
    for (const seed of [1, 2, 3]) {
      const random = seededSequence(hashString(`rope ${seed}`));
      for (let walk = 0; walk < 16; walk += 1) {
        const blockers = Array.from({ length: 10 }, (_, index) => ({
          id: `pillar-${index}`,
          x: 2 + random() * 15,
          z: 2 + random() * 15,
          width: 0.2 + random() * 1,
          depth: 0.2 + random() * 1,
          yaw: 0,
        }));
        const collision = field({ blockers });
        const npcs = Array.from({ length: 3 }, () => npcAt(2 + random() * 16, 2 + random() * 16));
        let dragger: Point;
        let body: Point;
        do {
          dragger = { x: 2 + random() * 16, z: 2 + random() * 16 };
          const away = random() * Math.PI * 2;
          const reach = 0.6 + random() * 0.6;
          body = { x: dragger.x + Math.sin(away) * reach, z: dragger.z + Math.cos(away) * reach };
        } while (!canStand(collision, dragger, npcs) || !canStand(collision, body, npcs) || !legalBothWays(collision, dragger, body, npcs));
        let rope: Rope = [dragger, body];
        let heading = random() * Math.PI * 2;
        for (let step = 0; step < 200; step += 1) {
          let next: Point | undefined;
          for (let attempt = 0; attempt < 8 && next === undefined; attempt += 1) {
            const candidate = { x: dragger.x + Math.sin(heading) * 0.1, z: dragger.z + Math.cos(heading) * 0.1 };
            if (isLegalMove(collision, dragger, candidate, RADIUS, npcs) && !bodiesBlock(dragger, candidate, RADIUS, [{ ...body, radius: RADIUS }]))
              next = candidate;
            else heading = random() * Math.PI * 2;
          }
          if (next === undefined) continue;
          heading += (random() - 0.5) * 0.6;
          dragger = next;
          const after = ropeAfter(collision, npcs, rope, dragger);
          const label = `${seed} walk ${walk} step ${step}`;
          expect(
            after.rope.every((point, index) => index === 0 || legalBothWays(collision, after.rope[index - 1]!, point, npcs)),
            label,
          ).toBe(true);
          expect(canStand(collision, after.body, npcs), label).toBe(true);
          const length = ropeLength(after.rope);
          if (distance(after.body, body) > 0) expect(length, label).toBeGreaterThan(ROPE_METERS - 1e-9);
          if (length > ROPE_METERS + 1e-9) expect(legalBothWays(collision, cutAt(after.rope, ROPE_METERS), after.rope.at(-2)!, npcs), label).toBe(false);
          rope = after.rope;
          body = after.body;
        }
      }
    }
  });
});

/** The point `meters` along the rope from the dragger. */
function cutAt(rope: Rope, meters: number): Point {
  let left = meters;
  for (let index = 1; index < rope.length; index += 1) {
    const leg = distance(rope[index - 1]!, rope[index]!);
    if (left <= leg) {
      const share = left / leg;
      return { x: rope[index - 1]!.x + (rope[index]!.x - rope[index - 1]!.x) * share, z: rope[index - 1]!.z + (rope[index]!.z - rope[index - 1]!.z) * share };
    }
    left -= leg;
  }
  return rope.at(-1)!;
}

describe('draggedFacing', () => {
  it('faces the body away from the rope, along its last leg', () => {
    expect(
      draggedFacing(
        [
          { x: 5, z: 5 },
          { x: 6, z: 5 },
        ],
        0,
      ),
    ).toBeCloseTo(90, 9);
    expect(
      draggedFacing(
        [
          { x: 5, z: 5 },
          { x: 5, z: 4 },
          { x: 5, z: 3 },
        ],
        0,
      ),
    ).toBeCloseTo(180, 9);
  });

  it('keeps the facing given where the last leg has no length', () => {
    expect(
      draggedFacing(
        [
          { x: 5, z: 5 },
          { x: 5, z: 5 },
        ],
        42,
      ),
    ).toBe(42);
  });
});
