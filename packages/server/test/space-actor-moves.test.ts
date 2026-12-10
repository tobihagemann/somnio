import { describe, expect, it } from 'vitest';
import { ABILITIES, FOLLOW_COOLDOWN_SECONDS, PUSH_COOLDOWN_SECONDS, SWAP_COOLDOWN_SECONDS, placedSeats } from '@somnio/core';
import type { Character, Inventory, MoveKind, PlacedSeat, Point, Sector } from '@somnio/core';
import type { SomnioMessage } from '@somnio/protocol';
import { outdoorSector } from '../../core/test/support/worldFixture.ts';
import { Departures } from '../src/world/departures.ts';
import type { SpaceActor } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  COINS,
  CUDGEL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  STRIKER,
  arena,
  carrying,
  characterOf,
  energy,
  energyOf,
  engage,
  face,
  lucidity,
  payloads,
  strike,
  wearing,
} from './support/combat.ts';
import { recordingOutbox } from './support/frames.ts';
import { SEATED_REGISTRY, attachPlayer, makeNPC, makeSector, makeSectorLine } from './support/sectorFactory.ts';

const FALLEN: Partial<Character> = { energy: energy({ healthCurrent: 0 }) };
const HEALER: Partial<Character> = { lucidity: lucidity('healer', { touch: 2, 'drawing-back': 1 }) };
const FIGHTER: Partial<Character> = { lucidity: lucidity('fighter', { brace: 1 }) };
const MYSTIC: Partial<Character> = { lucidity: lucidity('mystic', { ward: 1, 'sense-the-fallen': 1 }) };

/** A chair at (8, 5) looking south, with a dreamer's place on it. */
const CHAIR_PLACEMENT = { id: 'chair-1', modelId: 'chair', x: 8, z: 5, yaw: 0, elevation: 0 };
const [CHAIR] = placedSeats(makeSector('TestSector', { placements: [CHAIR_PLACEMENT] }), SEATED_REGISTRY) as [PlacedSeat];
/** In front of the chair, in touch of its sitter. */
const BEFORE_CHAIR: Point = { x: 8, z: 5.75 };
/** A second chair, north of (5, 5), so that a dreamer standing there stands on its front entry. */
const FRONT_ENTRY = CHAIR.entries.reduce((front, entry) => (entry.point.z > front.point.z ? entry : front));
const CHAIR_NORTH_PLACEMENT = {
  ...CHAIR_PLACEMENT,
  id: 'chair-2',
  x: 5 - (FRONT_ENTRY.point.x - CHAIR_PLACEMENT.x),
  z: 5 - (FRONT_ENTRY.point.z - CHAIR_PLACEMENT.z),
};
const [CHAIR_NORTH] = placedSeats(makeSector('TestSector', { placements: [CHAIR_NORTH_PLACEMENT] }), SEATED_REGISTRY) as [PlacedSeat];

/** What a frame of a move says: who moved whom, who holds whom, and where the server put a dreamer. */
const MOVE_TAGS = new Set<string>(['moved', 'held', 'placed']);

interface JoinOptions {
  character?: Partial<Character>;
  inventory?: Inventory;
}

/**
 * The arena with a chair, and with the Ghost only where asked, over `sectors` besides its own, where
 * every dreamer joins on an outbox that records what it is sent.
 */
function field(overrides: Partial<Sector> = {}, { sectors = [], ghost = false }: { sectors?: Sector[]; ghost?: boolean } = {}) {
  const world = arena({ placements: [CHAIR_PLACEMENT], ...overrides }, { ghost, registry: SEATED_REGISTRY, sectors });
  const joined: SomnioMessage[][] = [];
  const join = (at: Point, name: string, options: JoinOptions = {}) => {
    const { outbox, sent } = recordingOutbox();
    const player = attachPlayer(world.space, at, name, { ...options, outbox });
    joined.push(sent);
    return { ...player, sent };
  };
  /** Every frame sent to anyone from now on, read when called. */
  const from = () => {
    const marks = joined.map((sent) => sent.length);
    return () => joined.flatMap((sent, index) => sent.slice(marks[index] ?? 0));
  };
  return { ...world, join, from };
}

type Field = ReturnType<typeof field>;

function positionOf(space: SpaceActor, entityId: string): Point {
  return characterOf(space, entityId).position;
}

function send(space: SpaceActor, kind: MoveKind, targetId: string, entityId: string): void {
  switch (kind) {
    case 'swap':
      space.handleSwap(targetId, entityId);
      return;
    case 'push':
      space.handlePush(targetId, entityId);
      return;
    case 'drag':
      space.handleDrag(true, targetId, entityId);
      return;
  }
}

/** Takes hold of the fallen dreamer as a press does: targets them, then drags. */
function drag(space: SpaceActor, targetId: string, entityId: string): void {
  space.handleTarget(targetId, entityId);
  space.handleDrag(true, targetId, entityId);
}

/** Reports a walk to the point, at the dreamer's placement revision, as their client reports a step. */
function walk(space: SpaceActor, entityId: string, to: Point, placementRevision = 0, gait: 'walk' | 'jog' | 'run' = 'walk'): void {
  space.handleMove({ ...to, facing: 0, gait, placementRevision }, entityId);
}

/** Alice at (5, 5) with Bob in touch east of her, and Carol in touch south of her, Alice targeting Bob. */
function trio(options: { a?: Partial<Character>; b?: Partial<Character>; c?: Partial<Character>; bAt?: Point; aAt?: Point; sector?: Partial<Sector> } = {}) {
  const f = field(options.sector);
  const join = (at: Point, name: string, character: Partial<Character> | undefined) => f.join(at, name, character === undefined ? {} : { character });
  const a = join(options.aAt ?? { x: 5, z: 5 }, 'alice', options.a);
  const b = join(options.bAt ?? { x: 5.6, z: 5 }, 'bob', options.b);
  const c = join({ x: 5, z: 5.6 }, 'carol', options.c);
  f.space.handleTarget(b.entityId, a.entityId);
  return { ...f, a, b, c };
}

/** For a drag, a fallen target; for a swap or a push, a standing one. */
function targetFor(kind: MoveKind): Partial<Character> {
  return kind === 'drag' ? FALLEN : {};
}

/** Each way a move is refused, for the moves it applies to, set up so that only it refuses: who moves whom. */
const REFUSALS: [string, readonly MoveKind[], (kind: MoveKind) => { f: Field; moverId: string; targetId: string }][] = [
  [
    'a fallen mover',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({ a: FALLEN, b: targetFor(kind) });
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a mover sitting on a seat',
    ['swap', 'push', 'drag'],
    (kind) => {
      const f = field();
      const sitter = f.join(CHAIR.entries[0]!.point, 'sitter');
      f.space.handleTakeSeat(CHAIR.ref, sitter.entityId);
      const target = f.join(BEFORE_CHAIR, 'target', { character: targetFor(kind) });
      f.space.handleTarget(target.entityId, sitter.entityId);
      return { f, moverId: sitter.entityId, targetId: target.entityId };
    },
  ],
  [
    'a mover dragging a body',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({ c: FALLEN, b: targetFor(kind) });
      drag(t.space, t.c.entityId, t.a.entityId);
      t.space.handleTarget(t.b.entityId, t.a.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a mover targeting nothing',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({ b: targetFor(kind) });
      t.space.handleTarget(undefined, t.a.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a target other than the mover selected',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({ b: targetFor(kind), c: targetFor(kind) });
      t.space.handleTarget(t.c.entityId, t.a.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'the mover themselves',
    ['swap', 'push', 'drag'],
    () => {
      const t = trio();
      t.space.handleTarget(t.a.entityId, t.a.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.a.entityId };
    },
  ],
  [
    'a target sitting on a seat',
    ['swap', 'push', 'drag'],
    () => {
      const f = field();
      const sitter = f.join(CHAIR.entries[0]!.point, 'sitter');
      f.space.handleTakeSeat(CHAIR.ref, sitter.entityId);
      const mover = f.join(BEFORE_CHAIR, 'mover');
      f.space.handleTarget(sitter.entityId, mover.entityId);
      return { f, moverId: mover.entityId, targetId: sitter.entityId };
    },
  ],
  [
    'a fallen target',
    ['swap', 'push'],
    () => {
      const t = trio({ b: FALLEN });
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a standing target',
    ['drag'],
    () => {
      const t = trio();
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a target another dreamer drags',
    ['drag'],
    () => {
      const t = trio({ b: FALLEN });
      drag(t.space, t.b.entityId, t.c.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a target dragging a body',
    ['swap', 'push'],
    () => {
      const t = trio({ c: FALLEN });
      drag(t.space, t.c.entityId, t.b.entityId);
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a move still cooling down',
    ['swap', 'push'],
    (kind) => {
      const t = trio();
      send(t.space, kind, t.b.entityId, t.a.entityId);
      // A push leaves Bob out of touch, so Alice walks up to him again.
      const bob = positionOf(t.space, t.b.entityId);
      if (kind === 'push') walk(t.space, t.a.entityId, { x: bob.x - 0.6, z: bob.z });
      t.clock.ms += (kind === 'swap' ? SWAP_COOLDOWN_SECONDS : PUSH_COOLDOWN_SECONDS) * 1000 - 1;
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a target out of touch',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({ bAt: { x: 6, z: 5 }, b: targetFor(kind) });
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
  [
    'a target behind a thin wall',
    ['swap', 'push', 'drag'],
    (kind) => {
      const t = trio({
        aAt: { x: 4.9, z: 5 },
        bAt: { x: 5.7, z: 5 },
        sector: { blockers: [{ id: 'wall', x: 5.25, z: 4, width: 0.1, depth: 2 }] },
        b: targetFor(kind),
      });
      return { f: t, moverId: t.a.entityId, targetId: t.b.entityId };
    },
  ],
];

describe('a move refused', () => {
  const rows = REFUSALS.flatMap(([label, kinds, setUp]) => kinds.map((kind) => [kind, label, setUp] as const));

  it.each(rows)('refuses a %s on %s, moving no one and telling no one', (kind, _label, setUp) => {
    const { f, moverId, targetId } = setUp(kind);
    const ids = [...new Set([moverId, targetId])];
    const before = ids.map((id) => positionOf(f.space, id));
    const sent = f.from();
    send(f.space, kind, targetId, moverId);
    expect(sent().filter((message) => MOVE_TAGS.has(message.tag))).toEqual([]);
    expect(ids.map((id) => positionOf(f.space, id))).toEqual(before);
  });
});

describe('a swap', () => {
  it('shows everyone who sees either the swap before placing each where the other stood, facing the other, under a new revision', () => {
    const { a, b, c, space } = trio();
    space.handleSwap(b.entityId, a.entityId);
    const moved = { move: 'swap', actorId: a.entityId, targetId: b.entityId, actorTo: { x: 5.6, z: 5 }, targetTo: { x: 5, z: 5 } };
    for (const player of [a, b, c]) expect(payloads(player.sent, 'moved')).toEqual([moved]);
    for (const player of [a, b]) {
      const tags = player.sent.map((message) => message.tag);
      expect(tags.indexOf('moved')).toBeLessThan(tags.indexOf('placed'));
    }
    expect(payloads(a.sent, 'placed')).toEqual([{ x: 5.6, z: 5, facing: 270, placementRevision: 1 }]);
    expect(payloads(b.sent, 'placed')).toEqual([{ x: 5, z: 5, facing: 90, placementRevision: 1 }]);
    expect(payloads(c.sent, 'placed')).toEqual([]);
    expect([positionOf(space, a.entityId), positionOf(space, b.entityId)]).toEqual([
      { x: 5.6, z: 5 },
      { x: 5, z: 5 },
    ]);
  });

  it('only turns the swapped dreamer on a report from before it, and moves them on one from after', () => {
    const { a, b, space } = trio();
    space.handleSwap(b.entityId, a.entityId);
    space.handleMove({ x: 5.7, z: 5, facing: 45, gait: 'walk', placementRevision: 0 }, b.entityId);
    expect(characterOf(space, b.entityId)).toMatchObject({ position: { x: 5, z: 5 }, facing: 45 });
    walk(space, b.entityId, { x: 4.9, z: 5 }, 1);
    expect(positionOf(space, b.entityId)).toEqual({ x: 4.9, z: 5 });
  });

  it("leaves a Healer's slot 1 on, so it mends the dreamer they swapped with", () => {
    const { space, steps, join } = field();
    const healer = join({ x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const hurt = join({ x: 5.6, z: 5 }, 'hurt', { character: { energy: energy({ healthCurrent: 50 }) } });
    engage(space, hurt.entityId, healer.entityId);
    space.handleSwap(hurt.entityId, healer.entityId);
    expect(payloads(hurt.sent, 'moved')).toHaveLength(1);
    steps(1);
    expect(energyOf(space, hurt.entityId).healthCurrent).toBe(60);
  });
});

describe('a push', () => {
  it('slides the target a meter straight away from the pusher, who stays where they stand, and tells the target alone where', () => {
    const { a, b, c, space } = trio();
    space.handlePush(b.entityId, a.entityId);
    const moved = { move: 'push', actorId: a.entityId, targetId: b.entityId, targetTo: { x: 6.6, z: 5 } };
    for (const player of [a, b, c]) expect(payloads(player.sent, 'moved')).toEqual([moved]);
    expect(payloads(b.sent, 'placed')).toEqual([{ x: 6.6, z: 5, facing: 0, placementRevision: 1 }]);
    expect(payloads(a.sent, 'placed')).toEqual([]);
    expect(positionOf(space, a.entityId)).toEqual({ x: 5, z: 5 });
  });

  it('stops the target short of a body in its way, clear of it', () => {
    const { a, b, space, join } = trio();
    const blocker = join({ x: 6.8, z: 5 }, 'blocker');
    space.handlePush(b.entityId, a.entityId);
    const landed = positionOf(space, b.entityId);
    expect(landed.x).toBeGreaterThan(5.6);
    expect(landed.x).toBeLessThan(6.6);
    expect(landed.x).toBeLessThanOrEqual(positionOf(space, blocker.entityId).x - 0.6);
  });

  it('slides a target standing on the pusher the way the pusher faces', () => {
    const { a, b, space } = trio({ bAt: { x: 5, z: 5 } });
    face(space, a.entityId, { x: 6, z: 5 });
    space.handlePush(b.entityId, a.entityId);
    expect(positionOf(space, b.entityId)).toEqual({ x: 6, z: 5 });
  });

  it('moves no one, and starts no cooldown, where the target has no room to move', () => {
    const { a, b, space } = trio({ sector: { blockers: [{ id: 'wall', x: 5.9, z: 4, width: 0.4, depth: 2 }] } });
    space.handlePush(b.entityId, a.entityId);
    expect(payloads(b.sent, 'moved')).toEqual([]);
    expect([positionOf(space, a.entityId), positionOf(space, b.entityId)]).toEqual([
      { x: 5, z: 5 },
      { x: 5.6, z: 5 },
    ]);
    expect(space.handOver(a.entityId, false)!.transient.pushSeconds).toBe(0);
  });

  it("ends a lying pusher's pose, and a refused push keeps it", () => {
    const walled = trio({ sector: { blockers: [{ id: 'wall', x: 5.9, z: 4, width: 0.4, depth: 2 }] } });
    walled.space.handleEmote('lie', walled.a.entityId);
    walled.space.handlePush(walled.b.entityId, walled.a.entityId);
    expect(payloads(walled.b.sent, 'posture').map(({ posture }) => posture)).toEqual([{ pose: 'lying' }]);

    const open = trio();
    open.space.handleEmote('lie', open.a.entityId);
    open.space.handlePush(open.b.entityId, open.a.entityId);
    expect(payloads(open.b.sent, 'posture').map(({ posture }) => posture)).toEqual([{ pose: 'lying' }, {}]);
  });

  it.each([
    ['stops the target clear of a nightmare standing in the way', false],
    ['slides the target the whole meter past a nightmare lying driven off', true],
  ] as const)('%s', (_label, drivenOff) => {
    const f = field({}, { ghost: true });
    if (drivenOff) {
      const striker = f.join(BESIDE_GHOST, 'striker', { character: STRIKER, inventory: wearing(CUDGEL) });
      strike(f, GHOST, 3, striker.entityId);
    }
    const alice = f.join({ x: 8.4, z: 10 }, 'alice');
    const bob = f.join({ x: 9, z: 10 }, 'bob');
    f.space.handleTarget(bob.entityId, alice.entityId);
    f.space.handlePush(bob.entityId, alice.entityId);
    const lands = positionOf(f.space, bob.entityId);
    if (drivenOff) expect(lands.x).toBeCloseTo(10, 9);
    else {
      // The Ghost, 0.3 m round, stands at (10, 10).
      expect(lands.x).toBeGreaterThan(9.25);
      expect(Math.hypot(lands.x - GHOST_AT.x, lands.z - GHOST_AT.z)).toBeGreaterThanOrEqual(0.6);
    }
  });

  it('shows two pushes of one body before a flush each with its own landing', () => {
    const { a, b, space, join } = trio();
    // Out of Bob's touch until Alice's push lands him beside her.
    const dan = join({ x: 6.6, z: 5.6 }, 'dan');
    space.handlePush(b.entityId, a.entityId);
    space.handleTarget(b.entityId, dan.entityId);
    space.handlePush(b.entityId, dan.entityId);
    const landings = payloads(b.sent, 'placed').map(({ x, z }) => ({ x, z }));
    expect(landings).toHaveLength(2);
    expect(payloads(dan.sent, 'moved').map(({ targetTo }) => targetTo)).toEqual(landings);
    expect(positionOf(space, b.entityId)).toEqual(landings[1]);
  });
});

describe('a move cooldown', () => {
  /** How the mover leaves and comes back: through a door, or by reconnecting a second later. */
  const ways = [
    ['swap', 'a door'],
    ['push', 'a door'],
    ['push', 'a reconnect'],
  ] as const;

  it.each(ways)('carries a %s cooldown through %s, refused just before it ends and taken as it ends', (kind, way) => {
    const { a, b, space, clock } = trio();
    const cooldownMs = (kind === 'swap' ? SWAP_COOLDOWN_SECONDS : PUSH_COOLDOWN_SECONDS) * 1000;
    send(space, kind, b.entityId, a.entityId);
    clock.ms = 1000;
    const departures = new Departures(() => clock.ms);
    const { checkpoint, transient } = space.handOver(a.entityId, way === 'a reconnect')!;
    if (way === 'a reconnect') {
      departures.leave(a.entityId, transient);
      clock.ms = 2000;
    }
    const bob = positionOf(space, b.entityId);
    const { outbox, sent } = recordingOutbox();
    const character = { ...checkpoint.character, position: { x: bob.x - 0.6, z: bob.z } };
    space.attach(character, checkpoint.inventory, outbox, 0, 'en', way === 'a reconnect' ? departures.takeReturning(a.entityId) : transient);
    const left = (cooldownMs - clock.ms) / 1000;
    expect(payloads(sent, 'cooldowns')).toEqual([{ globalSeconds: 0, cooldowns: [], moves: kind === 'swap' ? { swapSeconds: left } : { pushSeconds: left } }]);
    space.handleTarget(b.entityId, a.entityId);
    clock.ms = cooldownMs - 1;
    send(space, kind, b.entityId, a.entityId);
    expect(payloads(sent, 'moved')).toEqual([]);
    clock.ms = cooldownMs;
    send(space, kind, b.entityId, a.entityId);
    expect(payloads(sent, 'moved')).toHaveLength(1);
  });

  it('rides along whole in the cooldowns frame an ability use sends, and sends none of its own', () => {
    const { a, b, space, clock } = trio({ a: FIGHTER });
    space.handlePush(b.entityId, a.entityId);
    expect(payloads(a.sent, 'cooldowns')).toHaveLength(1);
    clock.ms = 1000;
    space.handleUseAbility('brace', a.entityId);
    expect(payloads(a.sent, 'cooldowns').at(-1)!.moves).toEqual({ pushSeconds: PUSH_COOLDOWN_SECONDS - 1 });
  });
});

describe('starting to follow', () => {
  it("starts following the dreamer targeted, answering the follower's name, and starts the cooldown", () => {
    const { a, b, space } = trio();
    expect(space.startFollow(a.entityId, b.entityId)).toBe('alice');
    expect(space.handOver(a.entityId, false)!.transient.followSeconds).toBe(FOLLOW_COOLDOWN_SECONDS);
  });

  /** Each way a start is refused, set up so that only it refuses: who would follow whom. */
  const refusals: [string, () => { space: SpaceActor; followerId: string; leaderId: string }][] = [
    [
      'a leader of the same space out of view',
      () => {
        const f = field({}, { sectors: makeSectorLine().slice(1) });
        const alice = f.join({ x: 5, z: 5 }, 'alice');
        const bob = f.join({ x: 39.5, z: 10 }, 'bob');
        f.space.handleTarget(bob.entityId, alice.entityId);
        // Into East, which Alice in TestSector does not see.
        walk(f.space, bob.entityId, { x: 40.5, z: 10 });
        return { space: f.space, followerId: alice.entityId, leaderId: bob.entityId };
      },
    ],
    [
      'a leader in view but not targeted',
      () => {
        const t = trio();
        return { space: t.space, followerId: t.a.entityId, leaderId: t.c.entityId };
      },
    ],
    [
      'the follower themselves',
      () => {
        const t = trio();
        t.space.handleTarget(t.a.entityId, t.a.entityId);
        return { space: t.space, followerId: t.a.entityId, leaderId: t.a.entityId };
      },
    ],
    [
      'a fallen follower',
      () => {
        const t = trio({ a: FALLEN });
        return { space: t.space, followerId: t.a.entityId, leaderId: t.b.entityId };
      },
    ],
    [
      'a start inside the cooldown',
      () => {
        const t = trio();
        t.space.startFollow(t.a.entityId, t.b.entityId);
        t.clock.ms += FOLLOW_COOLDOWN_SECONDS * 1000 - 1;
        return { space: t.space, followerId: t.a.entityId, leaderId: t.b.entityId };
      },
    ],
    [
      'a start inside the cooldown after a reconnect',
      () => {
        const t = trio();
        t.space.startFollow(t.a.entityId, t.b.entityId);
        t.clock.ms = 1000;
        const departures = new Departures(() => t.clock.ms);
        const { checkpoint, transient } = t.space.handOver(t.a.entityId, true)!;
        departures.leave(t.a.entityId, transient);
        t.clock.ms = 2000;
        t.space.attach(checkpoint.character, checkpoint.inventory, recordingOutbox().outbox, 0, 'en', departures.takeReturning(t.a.entityId));
        t.space.handleTarget(t.b.entityId, t.a.entityId);
        t.clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000 - 1;
        return { space: t.space, followerId: t.a.entityId, leaderId: t.b.entityId };
      },
    ],
  ];

  it.each(refusals)('refuses %s', (_label, setUp) => {
    const { space, followerId, leaderId } = setUp();
    expect(space.startFollow(followerId, leaderId)).toBeUndefined();
  });

  it('takes a start once the cooldown has run, and says what is left of it in the cooldowns frame', () => {
    const { a, b, space, clock } = trio({ a: FIGHTER });
    space.startFollow(a.entityId, b.entityId);
    clock.ms = 1000;
    space.handleUseAbility('brace', a.entityId);
    expect(payloads(a.sent, 'cooldowns').at(-1)!.moves).toEqual({ followSeconds: FOLLOW_COOLDOWN_SECONDS - 1 });
    clock.ms = FOLLOW_COOLDOWN_SECONDS * 1000;
    expect(space.startFollow(a.entityId, b.entityId)).toBe('alice');
  });
});

/** Every hold frame a dreamer was sent about the held dreamer. */
function holdsOf(sent: readonly SomnioMessage[], heldId: string) {
  return payloads(sent, 'held').filter((frame) => frame.targetId === heldId);
}

describe('a drag', () => {
  /** A wall from z 0 to 8 at x 5 to 5.4, with Bob fallen just past its south end and Alice west of him. */
  const CORNER: Partial<Sector> = { blockers: [{ id: 'wall', x: 5, z: 0, width: 0.4, depth: 8 }] };

  it('leaves the body lying while the rope is slack round a corner, then pulls it along the bend it kept, only ever where a body stands', () => {
    const { space, join } = field(CORNER);
    const bob = join({ x: 5.2, z: 8.45 }, 'bob', { character: FALLEN });
    const alice = join({ x: 4.5, z: 8.45 }, 'alice');
    drag(space, bob.entityId, alice.entityId);
    // Round the wall's end: the straight line back to Bob now passes through the wall.
    walk(space, alice.entityId, { x: 4.5, z: 8.2 });
    walk(space, alice.entityId, { x: 4.5, z: 7.9 });
    expect(payloads(bob.sent, 'placed')).toEqual([]);
    for (let z = 7.6; z > 4.9; z -= 0.3) walk(space, alice.entityId, { x: 4.5, z });
    const placed = payloads(bob.sent, 'placed');
    expect(placed.length).toBeGreaterThan(1);
    expect(placed.every((point) => space.canStand(point))).toBe(true);
    // The first pull runs toward the bend Alice made at (4.5, 8.2), not straight at her.
    const first = placed[0]!;
    expect((first.x - 5.2) * (8.2 - 8.45) - (first.z - 8.45) * (4.5 - 5.2)).toBeCloseTo(0, 9);
    const last = positionOf(space, bob.entityId);
    expect(last.x).toBeCloseTo(4.5, 9);
    expect(last.z).toBeLessThan(8);
  });

  it('holds the dragger to a walk, so jogged reports past the pace credit drain balance as running, where the same reports alone do not', () => {
    const balanceAfter = (holding: boolean): number => {
      const { space, join, clock } = field({}, { sectors: makeSectorLine().slice(1) });
      const bob = join({ x: 2.3, z: 10 }, 'bob', { character: FALLEN });
      const alice = join({ x: 3, z: 10 }, 'alice');
      if (holding) drag(space, bob.entityId, alice.entityId);
      for (let step = 1; step <= 200; step += 1) {
        clock.ms += 100;
        walk(space, alice.entityId, { x: 3 + step * 0.2, z: 10 }, 0, 'jog');
      }
      return energyOf(space, alice.entityId).balanceCurrent;
    };
    expect(balanceAfter(false)).toBe(energy().balanceMax);
    expect(balanceAfter(true)).toBeLessThan(energy().balanceMax);
  });

  /** Alice drags Bob, fallen beside her, while Vera watches; each way the hold ends. */
  const ENDS: [string, (scene: { f: Field; alice: string; bob: string }) => void][] = [
    ['Alice letting go', ({ f, alice }) => f.space.handleDrag(false, undefined, alice)],
    ['Alice taking a door', ({ f, alice }) => f.space.handOver(alice, false)],
    ['Bob leaving the world', ({ f, bob }) => f.space.handOver(bob, true)],
    [
      'Bob being raised',
      ({ f, bob }) => {
        const healer = f.join({ x: 5.6, z: 4.4 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
        engage(f.space, bob, healer.entityId);
        for (let step = 0; step < 200 && f.space.isFallen(bob); step += 1) f.steps(1);
        expect(f.space.isFallen(bob)).toBe(false);
      },
    ],
  ];

  it.each(ENDS)('ends on %s, telling whoever saw it begin', (_label, end) => {
    const f = field();
    const alice = f.join({ x: 5, z: 5 }, 'alice');
    const bob = f.join({ x: 5.6, z: 5 }, 'bob', { character: FALLEN });
    const vera = f.join({ x: 12, z: 12 }, 'vera');
    drag(f.space, bob.entityId, alice.entityId);
    end({ f, alice: alice.entityId, bob: bob.entityId });
    expect(holdsOf(vera.sent, bob.entityId)).toEqual([{ targetId: bob.entityId, holderId: alice.entityId, taken: true }, { targetId: bob.entityId }]);
    expect(f.space.holdOf(alice.entityId)).toBeUndefined();
  });

  it('ends as the dragger falls', () => {
    const f = field({}, { ghost: true });
    const alice = f.join({ x: 10, z: 10.7 }, 'alice', { character: { energy: energy({ healthCurrent: 1 }) } });
    const bob = f.join({ x: 10.6, z: 11.2 }, 'bob', { character: FALLEN });
    const vera = f.join({ x: 14, z: 14 }, 'vera');
    drag(f.space, bob.entityId, alice.entityId);
    for (let step = 0; step < 100 && !f.space.isFallen(alice.entityId); step += 1) f.steps(1);
    expect(f.space.isFallen(alice.entityId)).toBe(true);
    expect(holdsOf(vera.sent, bob.entityId)).toEqual([{ targetId: bob.entityId, holderId: alice.entityId, taken: true }, { targetId: bob.entityId }]);
  });

  it.each([
    ['changed', true],
    ['cleared', false],
  ] as const)('lets go on letting go with the target %s', (_label, retarget) => {
    const { a, b, c, space } = trio({ b: FALLEN });
    drag(space, b.entityId, a.entityId);
    space.handleTarget(retarget ? c.entityId : undefined, a.entityId);
    expect(space.holdOf(a.entityId)).toBe(b.entityId);
    space.handleDrag(false, undefined, a.entityId);
    expect(space.holdOf(a.entityId)).toBeUndefined();
    expect(holdsOf(c.sent, b.entityId).at(-1)).toEqual({ targetId: b.entityId });
  });

  it('shows a Mystic who senses the fallen where the dragged body now lies', () => {
    const { a, b, space, join } = trio({ b: FALLEN });
    const mystic = join({ x: 2, z: 2 }, 'mystic', { character: MYSTIC });
    drag(space, b.entityId, a.entityId);
    const before = payloads(mystic.sent, 'sensed').length;
    // Two pulls, each past the rope's 1.2 m, so each moves the body.
    walk(space, a.entityId, { x: 4.2, z: 5 });
    const first = positionOf(space, b.entityId);
    walk(space, a.entityId, { x: 3.8, z: 5 });
    const lies = positionOf(space, b.entityId);
    expect(first.x).toBeCloseTo(5.4, 9);
    expect(lies.x).toBeCloseTo(5, 9);
    // Every pull waits for the flush, which sends one frame however many pulls came before it.
    expect(payloads(mystic.sent, 'sensed')).toHaveLength(before);
    space.flushMoves();
    expect(payloads(mystic.sent, 'sensed')).toHaveLength(before + 1);
    expect(payloads(mystic.sent, 'sensed').at(-1)!.bearings).toEqual([{ name: 'bob', ...lies }]);
    space.flushMoves();
    expect(payloads(mystic.sent, 'sensed')).toHaveLength(before + 1);
  });

  it('shows a dreamer who joins every hold in view, without the moment it began, after both bodies', () => {
    const { a, b, space, join } = trio({ b: FALLEN });
    drag(space, b.entityId, a.entityId);
    const vera = join({ x: 12, z: 12 }, 'vera');
    expect(holdsOf(vera.sent, b.entityId)).toEqual([{ targetId: b.entityId, holderId: a.entityId }]);
    const tags = vera.sent.map((message) => message.tag);
    expect(tags.lastIndexOf('entity')).toBeLessThan(tags.indexOf('held'));
  });

  /** Bob lies fallen in West with Alice beside him, and Vera stands in East, seeing Middle and East but not West. */
  function acrossTheLine() {
    const f = field({}, { sectors: makeSectorLine().slice(1) });
    const bob = f.join({ x: 17, z: 10 }, 'bob', { character: FALLEN });
    const alice = f.join({ x: 17.7, z: 10 }, 'alice');
    const vera = f.join({ x: 50, z: 10 }, 'vera');
    drag(f.space, bob.entityId, alice.entityId);
    for (let x = 17.9; x < 21.05; x += 0.2) walk(f.space, alice.entityId, { x, z: 10 });
    return { ...f, alice, bob, vera };
  }

  it('shows a dreamer standing still a hold as its holder comes into their view, after the holder', () => {
    const { alice, bob, vera, space } = acrossTheLine();
    expect(positionOf(space, bob.entityId).x).toBeLessThan(20);
    expect(holdsOf(vera.sent, bob.entityId)).toEqual([{ targetId: bob.entityId, holderId: alice.entityId }]);
    const tags = vera.sent.map((message) => message.tag);
    expect(tags.indexOf('entity', tags.indexOf('sector') + 1)).toBeLessThan(tags.indexOf('held'));
  });

  it('tells a dreamer who sees only the holder that the hold ended', () => {
    const { alice, bob, vera, space } = acrossTheLine();
    space.handleDrag(false, undefined, alice.entityId);
    expect(holdsOf(vera.sent, bob.entityId).at(-1)).toEqual({ targetId: bob.entityId });
  });

  it('shows a dreamer walking back into view of the holder alone the hold again, without the moment it began', () => {
    const far = outdoorSector('Far', { x: 60, z: 0 });
    const f = field({}, { sectors: [...makeSectorLine().slice(1), far] });
    const bob = f.join({ x: 19.5, z: 10 }, 'bob', { character: FALLEN });
    const alice = f.join({ x: 20.2, z: 10 }, 'alice');
    const vera = f.join({ x: 58, z: 10 }, 'vera');
    drag(f.space, bob.entityId, alice.entityId);
    walk(f.space, vera.entityId, { x: 61, z: 10 });
    walk(f.space, vera.entityId, { x: 58, z: 10 });
    expect(holdsOf(vera.sent, bob.entityId)).toEqual([
      { targetId: bob.entityId, holderId: alice.entityId, taken: true },
      { targetId: bob.entityId, holderId: alice.entityId },
    ]);
  });

  /** A request Alice makes, what she is and holds, what she does before taking hold, and whether it was taken. */
  interface Request {
    alice: JoinOptions;
    sector?: Partial<Sector>;
    before?: (f: Field, alice: string) => void;
    act: (f: Field, alice: string, will: string) => void;
    taken: (f: Field, alice: string, will: string, sent: readonly SomnioMessage[]) => boolean;
  }

  const TAKEN_WHILE_DRAGGING: [string, Request][] = [
    [
      'slot 1',
      {
        alice: { character: HEALER, inventory: wearing(MOONSTONE) },
        act: (f, alice, will) => {
          engage(f.space, will, alice);
          f.steps(1);
        },
        taken: (f, _alice, will) => energyOf(f.space, will).healthCurrent > 50,
      },
    ],
    [
      'an ability',
      {
        alice: { character: FIGHTER },
        act: (f, alice) => f.space.handleUseAbility('brace', alice),
        taken: (_f, _alice, _will, sent) => payloads(sent, 'ability').length > 0,
      },
    ],
  ];

  const WHILE_DRAGGING: [string, Request][] = [
    [
      'an emote',
      {
        alice: {},
        act: (f, alice) => f.space.handleEmote('wave', alice),
        taken: (_f, _alice, _will, sent) => payloads(sent, 'emoted').length > 0,
      },
    ],
    [
      'a pick-up',
      {
        alice: { inventory: carrying({ bag: [CUDGEL] }) },
        before: (f, alice) => f.space.handleDropItem(CUDGEL.id, 270, alice),
        act: (f, alice) => f.space.handlePickUp('loot-1', alice),
        taken: (f, alice) => f.space.snapshotForPlayer(alice)!.inventory.bag.length > 0,
      },
    ],
    [
      'a seat',
      {
        alice: {},
        sector: { placements: [CHAIR_PLACEMENT, CHAIR_NORTH_PLACEMENT] },
        act: (f, alice) => f.space.handleTakeSeat(CHAIR_NORTH.ref, alice),
        taken: (_f, _alice, _will, sent) => payloads(sent, 'posture').some(({ posture }) => posture.pose === 'seated'),
      },
    ],
    [
      'a drop',
      {
        alice: { inventory: carrying({ bag: [CUDGEL] }) },
        act: (f, alice) => f.space.handleDropItem(CUDGEL.id, 270, alice),
        taken: (_f, _alice, _will, sent) => payloads(sent, 'loot').length > 0,
      },
    ],
    [
      'a trade at a carrier',
      {
        alice: { inventory: carrying({ coins: COINS }) },
        sector: { npcs: [makeNPC('mercus', { x: 5, z: 3.8 }, {}, 'shopkeeper')] },
        act: (f, alice) => f.space.handleBuy('npc:TestSector/mercus', 'dagger', alice),
        taken: (_f, _alice, _will, sent) => payloads(sent, 'inventory').some(({ trade }) => trade !== undefined),
      },
    ],
  ];

  /** Whether the request is taken from Alice beside Bob, fallen, and Will, hurt, in reach of her Moonstone, with Bob held or not. */
  function taken(request: Request, holding: boolean): boolean {
    const f = field(request.sector);
    const alice = f.join({ x: 5, z: 5 }, 'alice', request.alice);
    const bob = f.join({ x: 5.6, z: 5 }, 'bob', { character: FALLEN });
    const will = f.join({ x: 4.4, z: 5.6 }, 'will', { character: { energy: energy({ healthCurrent: 50 }) } });
    request.before?.(f, alice.entityId);
    if (holding) drag(f.space, bob.entityId, alice.entityId);
    const sent = f.from();
    request.act(f, alice.entityId, will.entityId);
    return request.taken(f, alice.entityId, will.entityId, sent());
  }

  it.each(TAKEN_WHILE_DRAGGING)('takes %s from a dreamer dragging a body as from one who is not', (_label, request) => {
    expect(taken(request, false)).toBe(true);
    expect(taken(request, true)).toBe(true);
  });

  it.each(WHILE_DRAGGING)('refuses %s to a dreamer dragging a body, and takes it from one who is not', (_label, request) => {
    expect(taken(request, false)).toBe(true);
    expect(taken(request, true)).toBe(false);
  });

  it('refuses Lunge to a dreamer dragging a body, since the leap would yank it along, and takes it from one who is not', () => {
    const lunged = (holding: boolean): boolean => {
      const f = field({}, { ghost: true });
      const alice = f.join(BESIDE_GHOST, 'alice', {
        character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
      });
      const bob = f.join({ x: BESIDE_GHOST.x, z: BESIDE_GHOST.z + 0.6 }, 'bob', { character: FALLEN });
      if (holding) drag(f.space, bob.entityId, alice.entityId);
      f.space.handleTarget(GHOST, alice.entityId);
      const sent = f.from();
      f.space.handleUseAbility('lunge', alice.entityId);
      return payloads(sent(), 'ability').length > 0;
    };
    expect(lunged(false)).toBe(true);
    expect(lunged(true)).toBe(false);
  });

  it('takes back the leap and the pace credit a Lunge lent as the Fighter takes hold, since a dragger walks', () => {
    /** 3 m beyond contact, north of the Ghost, and where a Lunge from there lands. */
    const lungeFrom = { x: GHOST_AT.x, z: GHOST_AT.z + 0.6 + 3 };
    const landing = { x: GHOST_AT.x, z: GHOST_AT.z + 0.6 };
    /**
     * What the Fighter leaves with after a Lunge at the Ghost, taking hold of Bob and letting go after it or
     * not, then running the 3 m to the landing: the pace credit, and how long recovery reads them as running.
     */
    const afterLunge = (holding: boolean): { credit: number; running: number } => {
      const f = field({}, { ghost: true });
      const alice = f.join(lungeFrom, 'alice', {
        character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
      });
      const bob = f.join({ x: lungeFrom.x, z: lungeFrom.z + 0.6 }, 'bob', { character: FALLEN });
      f.space.handleTarget(GHOST, alice.entityId);
      f.space.handleUseAbility('lunge', alice.entityId);
      if (holding) {
        drag(f.space, bob.entityId, alice.entityId);
        expect(f.space.holdOf(alice.entityId)).toBe(bob.entityId);
        f.space.handleDrag(false, undefined, alice.entityId);
      }
      walk(f.space, alice.entityId, landing, 0, 'run');
      expect(positionOf(f.space, alice.entityId).z).toBeCloseTo(landing.z, 9);
      const { paceCredit, runningSeconds } = f.space.handOver(alice.entityId, false)!.transient;
      return { credit: paceCredit, running: runningSeconds };
    };
    // A full credit is 7.5 s, what the allowance covers at a walk. The Lunge lends 3.6 s past it, its 3.6 m to the
    // Ghost at a walk, and would hold recovery for the 3 m to the landing at the leap's 8 m/s rather than a run's 3 m/s.
    const kept = afterLunge(false);
    expect(kept.credit).toBeCloseTo(7.5 + 3.6, 9);
    expect(kept.running).toBeCloseTo(3 / 8, 9);
    const settled = afterLunge(true);
    expect(settled.credit).toBeCloseTo(7.5, 9);
    expect(settled.running).toBeCloseTo(3 / 3, 9);
    // Taking hold takes the credit back while the rope is still in hand, not only once it is let go.
    const f = field({}, { ghost: true });
    const alice = f.join(BESIDE_GHOST, 'alice', {
      character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
    });
    const bob = f.join({ x: BESIDE_GHOST.x, z: BESIDE_GHOST.z + 0.6 }, 'bob', { character: FALLEN });
    f.space.handleTarget(GHOST, alice.entityId);
    f.space.handleUseAbility('lunge', alice.entityId);
    drag(f.space, bob.entityId, alice.entityId);
    expect(f.space.holdOf(alice.entityId)).toBe(bob.entityId);
    expect(f.space.handOver(alice.entityId, false)!.transient.paceCredit).toBeCloseTo(7.5, 9);
  });

  it("charges the allowance again for a Lunge's leap once the Fighter takes hold", () => {
    const lungeFrom = { x: GHOST_AT.x, z: GHOST_AT.z - 0.6 - ABILITIES.lunge.range };
    /** Whether a 6 m report toward the Ghost is taken right after a Lunge from an allowance spent to nothing, the Fighter taking hold of Bob and letting go in between or not. */
    const leapTaken = (holding: boolean): boolean => {
      const f = field({}, { ghost: true });
      const alice = f.join({ x: lungeFrom.x - 7.5, z: lungeFrom.z }, 'alice', {
        character: { lucidity: lucidity('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) },
      });
      const bob = f.join({ x: lungeFrom.x + 0.6, z: lungeFrom.z }, 'bob', { character: FALLEN });
      walk(f.space, alice.entityId, lungeFrom, 0, 'run');
      expect(positionOf(f.space, alice.entityId)).toEqual(lungeFrom);
      f.space.handleTarget(GHOST, alice.entityId);
      f.space.handleUseAbility('lunge', alice.entityId);
      if (holding) {
        drag(f.space, bob.entityId, alice.entityId);
        expect(f.space.holdOf(alice.entityId)).toBe(bob.entityId);
        f.space.handleDrag(false, undefined, alice.entityId);
      }
      const sent = f.from();
      walk(f.space, alice.entityId, { x: lungeFrom.x, z: lungeFrom.z + 6 }, 0, 'run');
      return payloads(sent(), 'correction').length === 0;
    };
    expect(leapTaken(false)).toBe(true);
    expect(leapTaken(true)).toBe(false);
  });

  it("leaves a Healer's slot 1 on as they take hold, so it raises the body they drag", () => {
    const { space, steps, join } = field();
    const healer = join({ x: 5, z: 5 }, 'healer', { character: HEALER, inventory: wearing(MOONSTONE) });
    const fallen = join({ x: 5.6, z: 5 }, 'fallen', { character: FALLEN });
    engage(space, fallen.entityId, healer.entityId);
    space.handleDrag(true, fallen.entityId, healer.entityId);
    steps(1);
    expect(payloads(fallen.sent, 'raising').at(-1)).toMatchObject({ healerIds: [healer.entityId], state: 'holding' });
  });

  it('lets a dreamer dragging a body sheathe and draw again', () => {
    const { a, b, c, space } = trio({ b: FALLEN });
    drag(space, b.entityId, a.entityId);
    space.handleSheathe(a.entityId);
    space.handleSheathe(a.entityId);
    expect(
      payloads(c.sent, 'posture')
        .filter(({ entityId }) => entityId === a.entityId)
        .map(({ posture }) => posture),
    ).toEqual([{ sheathed: true }, {}]);
    expect(space.holdOf(a.entityId)).toBe(b.entityId);
  });
});
