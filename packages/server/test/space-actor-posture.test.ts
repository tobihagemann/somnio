import { describe, expect, it } from 'vitest';
import { ABILITIES, FALLEN_BODY_BEHIND, OUTDOOR_SPACE_ID, SEAT_TOLERANCE, SOMNIO_CONSTANTS, leapEnd, monsterKind, placedSeats } from '@somnio/core';
import type { Character, PlacedSeat, Point } from '@somnio/core';
import type { Posture, SomnioMessage } from '@somnio/protocol';
import { STARTER_SECTOR } from '@somnio/data';
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import { NO_TRANSIENT } from '../src/world/spaceActor.ts';
import {
  BESIDE_GHOST,
  CUDGEL,
  FULL_VIGIL,
  GHOST,
  GHOST_AT,
  MOONSTONE,
  STRIKER,
  arena,
  carrying,
  characterOf,
  energy,
  engage,
  face,
  progression,
  payloads,
  runSwings,
  wearing,
  wounded,
} from './support/combat.ts';
import { entities, entityMoves, recordingOutbox } from './support/frames.ts';
import {
  attachPlayer,
  landsAtCenter,
  makeCharacter,
  makeClockedSpace,
  makeMonsterGround,
  makeNPC,
  makeSector,
  makeSectorLine,
  makeWorld,
  SEATED_REGISTRY,
} from './support/sectorFactory.ts';

/**
 * A chair at (5, 5) turned to look east, a bench at (12, 5) looking south, a stool at (16, 5)
 * looking south with a counter, a box 2 m by 1 m, just east of it, from x 16.5, and a cushion at
 * (8, 3) looking south.
 */
const HALL = makeSector('Hall', {
  placements: [
    { id: 'chair-1', modelId: 'chair', x: 5, z: 5, yaw: 90, elevation: 0 },
    { id: 'bench-1', modelId: 'bench', x: 12, z: 5, yaw: 0, elevation: 0 },
    { id: 'stool-1', modelId: 'stool', x: 16, z: 5, yaw: 0, elevation: 0 },
    { id: 'counter-1', modelId: 'box', x: 17.5, z: 5, yaw: 0, elevation: 0 },
    { id: 'cushion-1', modelId: 'cushion', x: 8, z: 3, yaw: 0, elevation: 0 },
  ],
});
const [CHAIR, BENCH_WEST, BENCH_EAST, STOOL, CUSHION] = placedSeats(HALL, SEATED_REGISTRY) as [PlacedSeat, PlacedSeat, PlacedSeat, PlacedSeat, PlacedSeat];
/** Where a dreamer stands against the counter's south face, looking south, with the counter behind them. */
const BY_THE_COUNTER = { x: 17.5, z: 5.85 };
/** The chair's entries, at the sitter's left, to the north, and at their right, to the south. */
const [CHAIR_NORTH, CHAIR_SOUTH] = CHAIR.entries.map(({ point }) => point) as [Point, Point];
/** The bench's two ends, each its own place's entry first. */
const [WEST_END, EAST_END] = [BENCH_WEST.entries[0]!.point, BENCH_EAST.entries[0]!.point];

function hall() {
  return makeClockedSpace(makeWorld([HALL], SEATED_REGISTRY));
}

/** What every frame since `from` told of the dreamer's posture, in order. */
function posturesOf(sent: readonly SomnioMessage[], entityId: string, from = 0): Posture[] {
  return payloads(sent.slice(from), 'posture').flatMap((frame) => (frame.entityId === entityId ? [frame.posture] : []));
}

/** The tags of the frames since `from` that a nightmare reaching the dreamer sends them, in order. */
function struckTags(sent: readonly SomnioMessage[], entityId: string, from: number): string[] {
  const aboutThem = (message: SomnioMessage): boolean =>
    message.tag === 'energy' ||
    message.tag === 'correction' ||
    (message.tag === 'blow' && message.payload.targetId === entityId) ||
    ((message.tag === 'condition' || message.tag === 'posture') && message.payload.entityId === entityId);
  return sent
    .slice(from)
    .filter(aboutThem)
    .map((message) => message.tag);
}

/** The arena with no Ghost and a chair at (5, 5) looking south, and the chair's one place. */
function chairArena() {
  const placements = [{ id: 'chair-1', modelId: 'chair', x: 5, z: 5, yaw: 0, elevation: 0 }];
  const [chair] = placedSeats(makeSector('TestSector', { placements }), SEATED_REGISTRY);
  return { ...arena({ placements }, { ghost: false, registry: SEATED_REGISTRY }), chair: chair! };
}

function offset(point: Point, meters: number): Point {
  return { x: point.x + meters, z: point.z };
}

describe('a posture', () => {
  it('sits a dreamer on the floor for everyone who sees them, and stands them up once, saying nothing on standing', () => {
    const { space } = arena({}, { ghost: false });
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice');
    const viewer = recordingOutbox();
    attachPlayer(space, { x: 6, z: 5 }, 'viewer', { outbox: viewer.outbox });
    space.handleEmote('sit', alice.entityId);
    space.handleEmote('sit', alice.entityId);
    space.handleStand(undefined, alice.entityId);
    space.handleStand(undefined, alice.entityId);
    expect(posturesOf(viewer.sent, alice.entityId)).toEqual([{ pose: 'sitting', facing: 0 }, {}]);
    expect(payloads(viewer.sent, 'emoted')).toEqual([
      { entityId: alice.entityId, emoteId: 'sit', line: { name: 'alice' } },
      { entityId: alice.entityId, emoteId: 'sit', line: { name: 'alice' } },
    ]);
  });

  it('ends on a move away, not on a turn on the spot, which keeps the facing it held', () => {
    const { space } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { outbox });
    space.handleEmote('lie', alice.entityId);
    space.handleMove({ x: 5, z: 5, facing: 90, gait: 'walk', placementRevision: 0 }, alice.entityId);
    expect(characterOf(space, alice.entityId).facing).toBe(0);
    expect(posturesOf(sent, alice.entityId)).toEqual([{ pose: 'lying' }]);
    space.handleMove({ x: 5.1, z: 5, facing: 90, gait: 'walk', placementRevision: 0 }, alice.entityId);
    expect(posturesOf(sent, alice.entityId)).toEqual([{ pose: 'lying' }, {}]);
    expect(characterOf(space, alice.entityId).facing).toBe(90);
  });

  it('ends as slot 1 goes on, out of reach, and keeps the hands sheathed until the first swing draws them', () => {
    const { space, steps } = arena();
    const { outbox, sent } = recordingOutbox();
    // Beyond a Ghost's notice, so nothing strikes back while slot 1 waits.
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    space.handleSheathe(alice.entityId);
    space.handleEmote('sit', alice.entityId);
    face(space, alice.entityId, GHOST_AT);
    engage(space, GHOST, alice.entityId);
    steps(10);
    expect(posturesOf(sent, alice.entityId)).toEqual([
      { sheathed: true },
      { pose: 'sitting', facing: 0, sheathed: true },
      { sheathed: true },
      { sheathed: true, attacking: true },
    ]);
    space.handleMove({ x: BESIDE_GHOST.x, z: BESIDE_GHOST.z, facing: 180, gait: 'run', placementRevision: 0 }, alice.entityId);
    const before = sent.length;
    steps(1);
    const after = sent.slice(before);
    expect(after.findIndex((message) => message.tag === 'posture')).toBeLessThan(after.findIndex((message) => message.tag === 'blow'));
    expect(posturesOf(after, alice.entityId)).toEqual([{ attacking: true }]);
  });

  it('holds through an engage that asks for slot 1 already on', () => {
    const { space } = arena();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    face(space, alice.entityId, GHOST_AT);
    engage(space, GHOST, alice.entityId);
    space.handleEmote('sit', alice.entityId);
    space.handleEngage(true, alice.entityId);
    expect(posturesOf(sent, alice.entityId)).toEqual([{ pose: 'sitting', facing: expect.any(Number) }]);
  });

  it('ends with the hands drawn as a swing is made, before its blow', () => {
    const { space, steps } = arena();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, BESIDE_GHOST, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    face(space, alice.entityId, GHOST_AT);
    space.handleSheathe(alice.entityId);
    engage(space, GHOST, alice.entityId);
    space.handleEmote('sit', alice.entityId);
    const before = sent.length;
    steps(1);
    const tags = sent.slice(before).map((message) => message.tag);
    expect(tags.indexOf('posture')).toBeLessThan(tags.indexOf('blow'));
    expect(posturesOf(sent, alice.entityId, before)).toEqual([{}, { attacking: true }]);
  });

  it('ends with the hands drawn as an ability is used, before its frame, standing a seated dreamer up onto their exit', () => {
    const { space, chair } = chairArena();
    const { outbox, sent } = recordingOutbox();
    const entry = chair.entries[0]!.point;
    const alice = attachPlayer(space, entry, 'alice', { outbox, character: { progression: progression('fighter', { brace: 1 }) } });
    space.handleSheathe(alice.entityId);
    space.handleTakeSeat(chair.ref, alice.entityId);
    const before = sent.length;
    space.handleUseAbility('brace', alice.entityId);
    const tags = sent.slice(before).map((message) => message.tag);
    expect(tags.indexOf('posture')).toBeLessThan(tags.indexOf('ability'));
    expect(payloads(sent.slice(before), 'posture')).toEqual([{ entityId: alice.entityId, posture: {}, exit: 0, placementRevision: 2 }]);
    expect(characterOf(space, alice.entityId).position).toEqual(entry);
  });

  /**
   * The seat's point lies inside the chair's collider, so the leap's clear line holds only from the
   * exit the use stands them onto, and the leap's moves set out from there toward the nightmare.
   * With the allowance spent before they sat, the leap is carried by its exemption alone.
   */
  it("takes a seated Fighter's Lunge at a nightmare in range, judging its line and landing from their exit", () => {
    const placements = [{ id: 'chair-1', modelId: 'chair', x: GHOST_AT.x, z: GHOST_AT.z - 4, yaw: 0, elevation: 0 }];
    const [chair] = placedSeats(makeSector('TestSector', { placements }), SEATED_REGISTRY) as [PlacedSeat];
    const { space } = arena({ placements }, { registry: SEATED_REGISTRY });
    const { outbox, sent } = recordingOutbox();
    const entry = chair.entries[0]!.point;
    const alice = makeCharacter(entry, 'alice');
    const fighter = { ...alice, progression: progression('fighter', { strike: 2, lunge: 1 }), energy: energy({ balanceCurrent: 100 }) };
    space.attach(fighter, carrying(), outbox, 0, 'en', { ...NO_TRANSIENT, allowance: 0 });
    space.handleTarget(GHOST, alice.id);
    space.handleTakeSeat(chair.ref, alice.id);
    expect(payloads(sent, 'posture').at(-1)).toMatchObject({ posture: { pose: 'seated' } });
    const before = sent.length;
    space.handleUseAbility('lunge', alice.id);
    expect(payloads(sent.slice(before), 'ability')).toEqual([{ entityId: alice.id, abilityId: 'lunge', targetId: GHOST }]);
    expect(characterOf(space, alice.id).position).toEqual(entry);
    const landing = leapEnd({ ...entry, radius: SOMNIO_CONSTANTS.playerRadius }, { ...GHOST_AT, radius: monsterKind('ghost').radius }, ABILITIES.lunge.range);
    space.handleMove({ x: landing.x, z: landing.z, facing: 0, gait: 'run', placementRevision: 2 }, alice.id);
    expect(payloads(sent.slice(before), 'correction')).toEqual([]);
    expect(characterOf(space, alice.id).position).toEqual(landing);
    expect(space.handOver(alice.id, false)!.transient.allowance).toBe(0);
  });

  it("ends as a seated Healer's Moonstone mends, before the mend, standing them up onto their exit", () => {
    const { space, steps, chair } = chairArena();
    const { outbox, sent } = recordingOutbox();
    const entry = chair.entries[0]!.point;
    const healer = attachPlayer(space, entry, 'healer', {
      outbox,
      character: { progression: progression('healer', { touch: 2 }) },
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 6.5, z: 5.05 }, 'bob', { character: wounded(50) });
    engage(space, bob.entityId, healer.entityId);
    space.handleTakeSeat(chair.ref, healer.entityId);
    const before = sent.length;
    steps(1);
    const tags = sent.slice(before).map((message) => message.tag);
    expect(tags.indexOf('posture')).toBeLessThan(tags.indexOf('mend'));
    expect(payloads(sent.slice(before), 'posture')).toEqual([{ entityId: healer.entityId, posture: {}, exit: 0, placementRevision: 2 }]);
    expect(characterOf(space, healer.entityId).position).toEqual(entry);
  });

  it('ends as a Healer takes hold of a raise, before the raise', () => {
    const { space, steps } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      outbox,
      character: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) },
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 5, z: 5.7 }, 'bob', { character: { energy: energy({ healthCurrent: 0 }) } });
    engage(space, bob.entityId, healer.entityId);
    space.handleEmote('sit', healer.entityId);
    const before = sent.length;
    steps(1);
    const tags = sent.slice(before).map((message) => message.tag);
    expect(tags.indexOf('posture')).toBeLessThan(tags.indexOf('raising'));
    expect(posturesOf(sent, healer.entityId, before)).toEqual([{}]);
  });

  it('ends as the dreamer asks a carrier to go on, picks a drop up, or waves, which plays standing', () => {
    const { space } = arena({ npcs: [makeNPC('guard', { x: 5, z: 7 }, {})] }, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { outbox, inventory: carrying({ bag: [CUDGEL] }) });
    space.handleDropItem(CUDGEL.id, 90, alice.entityId);
    const acts = [
      () => space.handleInteract('npc:TestSector/guard', alice.entityId),
      () => space.handlePickUp('loot-1', alice.entityId),
      () => space.handleEmote('wave', alice.entityId),
    ];
    for (const act of acts) {
      space.handleEmote('sit', alice.entityId);
      const before = sent.length;
      act();
      expect(posturesOf(sent, alice.entityId, before)).toEqual([{}]);
      expect(sent[before]!.tag).toBe('posture');
    }
  });

  it('ends as a worn item is thrown, ahead of the throw, the inventory, and the emptied hand', () => {
    const { space } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { outbox, inventory: wearing(CUDGEL) });
    space.handleEmote('situps', alice.entityId);
    const before = sent.length;
    space.handleDropItem(CUDGEL.id, 90, alice.entityId);
    expect(sent.slice(before).map((message) => message.tag)).toEqual(['posture', 'loot', 'inventory', 'outfit']);
  });

  it('keeps a pose through an emote, a sheathe, and a seat a fallen dreamer asks for', () => {
    const { space } = hall();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, CHAIR_NORTH, 'alice', { outbox, character: { energy: energy({ healthCurrent: 0 }) } });
    space.handleEmote('wave', alice.entityId);
    space.handleSheathe(alice.entityId);
    space.handleTakeSeat(CHAIR.ref, alice.entityId);
    expect(payloads(sent, 'emoted')).toEqual([]);
    expect(payloads(sent, 'posture')).toEqual([]);
  });

  it('flips the hands at each sheathe, whatever the pose', () => {
    const { space } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 5, z: 5 }, 'alice', { outbox });
    space.handleSheathe(alice.entityId);
    space.handleEmote('lie', alice.entityId);
    space.handleSheathe(alice.entityId);
    expect(posturesOf(sent, alice.entityId)).toEqual([{ sheathed: true }, { pose: 'lying', sheathed: true }, { pose: 'lying' }]);
  });

  it('puts nothing away while slot 1 is on as Attack, though it draws sheathed hands', () => {
    const { space } = arena();
    const { outbox, sent } = recordingOutbox();
    // Beyond a Ghost's notice, so no swing draws the hands while slot 1 waits.
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { outbox, character: STRIKER, inventory: wearing(CUDGEL) });
    engage(space, GHOST, alice.entityId);
    space.handleSheathe(alice.entityId);
    expect(posturesOf(sent, alice.entityId)).toEqual([]);
    space.handleEngage(false, alice.entityId);
    space.handleSheathe(alice.entityId);
    engage(space, GHOST, alice.entityId);
    space.handleSheathe(alice.entityId);
    expect(posturesOf(sent, alice.entityId)).toEqual([{ sheathed: true }, {}]);
  });

  it("puts a Healer's hands away while slot 1 mends a dreamer", () => {
    const { space } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      outbox,
      character: { progression: progression('healer', { touch: 2 }) },
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 5, z: 5.7 }, 'bob', { character: wounded(50) });
    engage(space, bob.entityId, healer.entityId);
    space.handleSheathe(healer.entityId);
    expect(posturesOf(sent, healer.entityId)).toEqual([{ sheathed: true }]);
  });

  it('carries sheathed hands through a door into the next space, and nothing of the pose', () => {
    const world = makeWorld([makeSector('Field')]);
    const outdoors = makeClockedSpace(world, OUTDOOR_SPACE_ID).space;
    const inn = makeClockedSpace(world, STARTER_SECTOR).space;
    const alice = attachPlayer(outdoors, { x: 5, z: 5 }, 'alice');
    outdoors.handleSheathe(alice.entityId);
    outdoors.handleEmote('sit', alice.entityId);
    const { checkpoint, transient } = outdoors.handOver(alice.entityId, false)!;
    expect(transient.sheathed).toBe(true);
    const { outbox, sent } = recordingOutbox();
    inn.attach({ ...checkpoint.character, space: STARTER_SECTOR, position: { x: 5, z: 5 } }, checkpoint.inventory, outbox, 0, 'en', transient);
    expect(entities(sent).find((entity) => entity.id === alice.entityId)?.posture).toEqual({ sheathed: true });
  });

  it('shows a posed dreamer in their posture to a viewer coming into view, and one standing with drawn hands in none', () => {
    const { space } = makeClockedSpace(makeWorld(makeSectorLine()));
    const alice = attachPlayer(space, { x: 50, z: 10 }, 'alice');
    const bob = attachPlayer(space, { x: 51, z: 10 }, 'bob');
    const viewer = recordingOutbox();
    const { entityId } = attachPlayer(space, { x: 19.5, z: 10 }, 'viewer', { outbox: viewer.outbox });
    space.handleEmote('sit', alice.entityId);
    space.handleMove({ x: 20.5, z: 10, facing: 90, gait: 'walk', placementRevision: 0 }, entityId);
    const shown = entities(viewer.sent);
    expect(shown.find((entity) => entity.id === alice.entityId)?.posture).toEqual({ pose: 'sitting', facing: 0 });
    expect(shown.find((entity) => entity.id === bob.entityId)).not.toHaveProperty('posture');
  });
});

describe('the stance squared up to strike', () => {
  /** The steps of 50 ms in the 250 ms the step holds a change of a dreamer's stance back after the last it sent. */
  const STANCE_STEPS = 5;

  /** Alice, a Fighter holding a cudgel at `at` and turned to the Ghost, and a viewer who sees her, both beyond its notice. */
  function squaringUp(at: Point = { x: 10, z: 15 }, character: Partial<Character> = STRIKER) {
    const world = arena();
    const viewer = recordingOutbox();
    const alice = attachPlayer(world.space, at, 'alice', { character, inventory: wearing(CUDGEL) });
    const { entityId: viewerId } = attachPlayer(world.space, { x: 15, z: 15 }, 'viewer', { outbox: viewer.outbox });
    face(world.space, alice.entityId, GHOST_AT);
    return { ...world, aliceId: alice.entityId, viewerId, viewer: viewer.sent };
  }

  function bodyOf(sent: readonly SomnioMessage[], entityId: string) {
    return entities(sent).find((entity) => entity.id === entityId);
  }

  it('goes to everyone who sees a dreamer engaging a nightmare at the next step, in one frame for a burst of requests', () => {
    const { space, steps, aliceId, viewerId, viewer } = squaringUp();
    engage(space, GHOST, aliceId);
    space.handleEngage(false, aliceId);
    space.handleTarget(viewerId, aliceId);
    engage(space, GHOST, aliceId);
    expect(posturesOf(viewer, aliceId)).toEqual([]);
    steps(1);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
    steps(5);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
  });

  it('holds a change back for 250 ms after the last it sent, then sends the stance as it stands', () => {
    const { space, steps, aliceId, viewer } = squaringUp();
    engage(space, GHOST, aliceId);
    steps(1);
    space.handleEngage(false, aliceId);
    steps(1);
    engage(space, GHOST, aliceId);
    steps(1);
    space.handleEngage(false, aliceId);
    steps(STANCE_STEPS - 3);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
    steps(1);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }, {}]);
  });

  it('sends nothing for a change held back that settles back within the 250 ms', () => {
    const { space, steps, aliceId, viewer } = squaringUp();
    engage(space, GHOST, aliceId);
    steps(1);
    space.handleEngage(false, aliceId);
    steps(1);
    engage(space, GHOST, aliceId);
    steps(STANCE_STEPS * 2);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
  });

  it.each([
    ['retargeting to a dreamer', ({ space, aliceId, viewerId }) => space.handleTarget(viewerId, aliceId), {}],
    ['switching slot 1 off', ({ space, aliceId }) => space.handleEngage(false, aliceId), {}],
    ['taking a pose', ({ space, aliceId }) => space.handleEmote('sit', aliceId), { pose: 'sitting', facing: expect.any(Number) }],
  ] as [string, (stance: ReturnType<typeof squaringUp>) => void, Posture][])('goes on %s, in one frame', (_label, act, posture) => {
    const stance = squaringUp();
    engage(stance.space, GHOST, stance.aliceId);
    stance.steps(STANCE_STEPS);
    const from = stance.viewer.length;
    act(stance);
    stance.steps(1);
    expect(posturesOf(stance.viewer, stance.aliceId, from)).toEqual([posture]);
  });

  it('goes once 250 ms have passed after a fall in the step that sent it', () => {
    const { space, steps, aliceId, viewer } = squaringUp(BESIDE_GHOST, { ...STRIKER, ...wounded(9) });
    engage(space, GHOST, aliceId);
    steps(1);
    expect(space.isFallen(aliceId)).toBe(true);
    steps(STANCE_STEPS - 1);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
    steps(1);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }, {}]);
  });

  it('goes in the step the nightmare is driven off', () => {
    const { space, clock, aliceId, viewer } = squaringUp(BESIDE_GHOST);
    engage(space, GHOST, aliceId);
    runSwings({ space, clock }, 2);
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }]);
    runSwings({ space, clock }, 1);
    expect(payloads(viewer, 'condition')).toContainEqual({ entityId: GHOST, condition: 'fallen' });
    expect(posturesOf(viewer, aliceId)).toEqual([{ attacking: true }, {}]);
  });

  it('never comes to a Healer mending a dreamer', () => {
    const { space, steps } = arena({}, { ghost: false });
    const { outbox, sent } = recordingOutbox();
    const healer = attachPlayer(space, { x: 5, z: 5 }, 'healer', {
      character: { progression: progression('healer', { touch: 2 }) },
      inventory: wearing(MOONSTONE),
    });
    const bob = attachPlayer(space, { x: 5, z: 5.7 }, 'bob', { outbox, character: wounded(50) });
    engage(space, bob.entityId, healer.entityId);
    steps(5);
    expect(payloads(sent, 'mend')).not.toEqual([]);
    expect(posturesOf(sent, healer.entityId)).toEqual([]);
  });

  it('shows a dreamer coming into view the stance last sent, which the next step brings up to date', () => {
    const { space, steps, aliceId } = squaringUp();
    engage(space, GHOST, aliceId);
    const early = recordingOutbox();
    attachPlayer(space, { x: 5, z: 18 }, 'early', { outbox: early.outbox });
    steps(1);
    const late = recordingOutbox();
    attachPlayer(space, { x: 6, z: 18 }, 'late', { outbox: late.outbox });
    expect(bodyOf(early.sent, aliceId)).not.toHaveProperty('posture');
    expect(posturesOf(early.sent, aliceId)).toEqual([{ attacking: true }]);
    expect(bodyOf(late.sent, aliceId)?.posture).toEqual({ attacking: true });
  });

  it('sends nothing for slot 1 on and off within a step, leaving a dreamer who came into view between them seeing her stand', () => {
    const { space, steps, aliceId, viewer } = squaringUp();
    engage(space, GHOST, aliceId);
    const joiner = recordingOutbox();
    attachPlayer(space, { x: 5, z: 18 }, 'joiner', { outbox: joiner.outbox });
    space.handleEngage(false, aliceId);
    steps(1);
    expect(bodyOf(joiner.sent, aliceId)).not.toHaveProperty('posture');
    expect(posturesOf(joiner.sent, aliceId)).toEqual([]);
    expect(posturesOf(viewer, aliceId)).toEqual([]);
  });
});

describe('a nightmare reaching a posed dreamer', () => {
  /** Sits Alice beside the Ghost and steps until its first blow at her, giving back the tags and the postures of the frames sent after the sit. */
  function sitUntilStruck(options: { health?: number; hit?: boolean; shield?: number } = {}) {
    const { space, steps, dice } = arena();
    dice.hit = options.hit ?? true;
    const { outbox, sent } = recordingOutbox();
    const alice = makeCharacter(BESIDE_GHOST, 'alice');
    const transient =
      options.shield === undefined
        ? NO_TRANSIENT
        : { ...NO_TRANSIENT, effects: [{ effectId: 'warded' as const, seconds: 60, sourceId: alice.id, rank: 1, shield: options.shield }] };
    space.attach({ ...alice, energy: energy({ healthCurrent: options.health ?? FULL_VIGIL.healthMax }) }, carrying(), outbox, 0, 'en', transient);
    space.handleEmote('sit', alice.id);
    const from = sent.length;
    for (let step = 0; step < 100 && !payloads(sent.slice(from), 'blow').some((blow) => blow.targetId === alice.id); step += 1) steps(1);
    return { tags: struckTags(sent, alice.id, from), postures: posturesOf(sent, alice.id, from) };
  }

  it.each([
    ['a hit it survives within its band', { health: 90 }, ['blow', 'energy', 'posture']],
    ['a hit that crosses into another band', {}, ['blow', 'energy', 'condition', 'posture']],
    ['a miss', { hit: false }, ['blow', 'posture']],
    ['a hit a shield takes whole', { shield: 100 }, ['blow', 'posture']],
    ['a lethal hit', { health: 5 }, ['blow', 'energy', 'condition', 'correction', 'posture']],
  ] as const)('stands them up last, after %s', (_label, options, tags) => {
    const struck = sitUntilStruck(options);
    expect(struck.tags).toEqual(tags);
    expect(struck.postures).toEqual([{}]);
  });

  /** A Necromancer at (10, 10) in a chamber 6 m each way; once it stands no roll lands a strike. */
  function lair() {
    const placing = landsAtCenter(6);
    let standing = false;
    const sector = makeSector('Lair', { monsterSpawns: [{ ...makeMonsterGround({ x: 10, z: 10 }, 6), kind: 'necromancer' }] });
    const { clock, space } = makeClockedSpace(makeWorld([sector]), OUTDOOR_SPACE_ID, {
      random: { nextUInt32: () => (standing ? 0xffff_ff00 : placing.nextUInt32()) },
      wanderRandom: placing,
    });
    clock.ms = 60_000;
    space.step(0);
    standing = true;
    const steps = (count: number): void => {
      for (let index = 0; index < count; index += 1) {
        clock.ms += 50;
        space.step(0.05);
      }
    };
    return { space, steps };
  }

  it.each([
    ['surviving it', 100, ['energy', 'condition', 'posture']],
    ['felled by it', 35, ['energy', 'condition', 'correction', 'posture']],
  ] as const)('stands a dreamer caught in the wail up last, %s, with no blow', (_label, health, tags) => {
    const { space, steps } = lair();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 10.7 }, 'alice', { outbox, character: { energy: energy({ healthCurrent: health }) } });
    // The wail begins 4 s into the fight and strikes 2.5 s later.
    steps(81 + 49);
    space.handleEmote('sit', alice.entityId);
    const from = sent.length;
    steps(1);
    expect(struckTags(sent, alice.entityId, from)).toEqual(tags);
    expect(posturesOf(sent, alice.entityId, from)).toEqual([{}]);
  });
});

describe('an emote', () => {
  /**
   * West at x 0 and Far at x 24, 4 m apart, so neither sees the other. Alice emotes at (19, 2) in
   * West. Near hears her from 11.99 m and Edge sees her from 12 m in West; Over hears her from 6 m
   * in Far, and Beyond, 12.5 m off in Far, neither hears nor sees her.
   */
  function crowd() {
    const actor = makeClockedSpace(makeWorld([makeSector('West'), { ...makeSector('Far'), origin: { x: 24, z: 0 } }])).space;
    const alice = recordingOutbox();
    const aliceId = attachPlayer(actor, { x: 19, z: 2 }, 'alice', { outbox: alice.outbox }).entityId;
    const listeners = Object.fromEntries(
      (
        [
          ['near', { x: 7.01, z: 2 }],
          ['edge', { x: 7, z: 2 }],
          ['over', { x: 25, z: 2 }],
          ['beyond', { x: 31.5, z: 2 }],
        ] as const
      ).map(([name, at]) => {
        const listener = recordingOutbox();
        attachPlayer(actor, at, name, { outbox: listener.outbox });
        return [name, listener.sent];
      }),
    ) as Record<'near' | 'edge' | 'over' | 'beyond', SomnioMessage[]>;
    return { space: actor, aliceId, alice: alice.sent, listeners };
  }

  it('says its line to everyone within a say of the emoter, the emoter included, and shows a wave without it to the rest who see them', () => {
    const { space, aliceId, alice, listeners } = crowd();
    space.handleEmote('wave', aliceId);
    const line = { entityId: aliceId, emoteId: 'wave', line: { name: 'alice' } };
    expect(payloads(alice, 'emoted')).toEqual([line]);
    expect(payloads(listeners.near, 'emoted')).toEqual([line]);
    expect(payloads(listeners.over, 'emoted')).toEqual([line]);
    expect(payloads(listeners.edge, 'emoted')).toEqual([{ entityId: aliceId, emoteId: 'wave' }]);
    expect(payloads(listeners.beyond, 'emoted')).toEqual([]);
  });

  it('shows a pose to a viewer out of hearing only as their posture', () => {
    const { space, aliceId, listeners } = crowd();
    space.handleEmote('sit', aliceId);
    expect(payloads(listeners.over, 'emoted')).toEqual([{ entityId: aliceId, emoteId: 'sit', line: { name: 'alice' } }]);
    expect(payloads(listeners.edge, 'emoted')).toEqual([]);
    expect(posturesOf(listeners.edge, aliceId)).toEqual([{ pose: 'sitting', facing: 0 }]);
    expect(posturesOf(listeners.over, aliceId)).toEqual([]);
  });

  it('names the body the emoter targets as its entity frame does: a dreamer, an NPC, and an elite nightmare with its trait, and none once it is gone', () => {
    const { space } = arena({ npcs: [makeNPC('guard', { x: 9, z: 15 }, {})] }, { elite: 'stony' });
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, { x: 10, z: 15 }, 'alice', { outbox });
    const bob = attachPlayer(space, { x: 11, z: 15 }, 'bob');
    const guard = entities(sent).find((entity) => entity.kind === 'npc')!;
    space.handleTarget(bob.entityId, alice.entityId);
    space.handleEmote('cheer', alice.entityId);
    space.handleTarget(guard.id, alice.entityId);
    space.handleEmote('wave', alice.entityId);
    space.handleTarget(GHOST, alice.entityId);
    space.handleEmote('wave', alice.entityId);
    space.handleTarget(alice.entityId, alice.entityId);
    space.handleEmote('wave', alice.entityId);
    space.handleTarget(bob.entityId, alice.entityId);
    space.handOver(bob.entityId, true);
    space.handleEmote('wave', alice.entityId);
    expect(payloads(sent, 'emoted').map((emoted) => emoted.line)).toEqual([
      { name: 'alice', target: { id: bob.entityId, kind: 'player', name: 'bob' } },
      { name: 'alice', target: { id: guard.id, kind: 'npc', name: guard.name } },
      { name: 'alice', target: { id: GHOST, kind: 'monster', name: monsterKind('ghost').name, trait: 'stony' } },
      { name: 'alice' },
      { name: 'alice' },
    ]);
  });
});

describe('a seat', () => {
  /** The hall with Alice attached at `at`, a viewer watching her moves, and her own frames. */
  function seatedHall(at: Point) {
    const { space } = hall();
    const own = recordingOutbox();
    const alice = attachPlayer(space, at, 'alice', { outbox: own.outbox });
    const viewer = recordingOutbox();
    attachPlayer(space, { x: 8, z: 8 }, 'viewer', { outbox: viewer.outbox });
    /** Where the viewer last saw Alice stand, after the moves the step holds back go out. */
    const shownAt = (): Point | undefined => {
      space.flushMoves();
      const move = entityMoves(viewer.sent).findLast((entry) => entry.id === alice.entityId);
      return move === undefined ? undefined : { x: move.x, z: move.z };
    };
    return { space, alice: alice.entityId, sent: own.sent, viewer: viewer.sent, shownAt };
  }

  it.each([
    ['north', CHAIR_NORTH],
    ['south', CHAIR_SOUTH],
  ])("moves a dreamer within its tolerance of the chair's %s side onto its point, facing its way for everyone", (_side, entry) => {
    const { space, alice, sent, viewer } = seatedHall(offset(entry, SEAT_TOLERANCE - 0.01));
    space.handleTakeSeat(CHAIR.ref, alice);
    space.flushMoves();
    expect(posturesOf(sent, alice)).toEqual([{ pose: 'seated', seat: CHAIR.ref }]);
    expect(entityMoves(viewer)).toEqual([{ id: alice, ...CHAIR.point, facing: 90, gait: 'jog' }]);
    expect(payloads(sent, 'correction')).toEqual([]);
  });

  it('takes a report from where the dreamer sat down, sent before they learned they sat, or from inside the seat where they sit, as a turn on the spot, keeping the seat', () => {
    const at = offset(CHAIR_NORTH, SEAT_TOLERANCE - 0.01);
    const { space, alice, sent, shownAt } = seatedHall(at);
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleMove({ ...at, facing: 200, gait: 'walk', placementRevision: 0 }, alice);
    space.handleMove({ ...CHAIR.point, facing: 210, gait: 'jog', placementRevision: 1 }, alice);
    expect(shownAt()).toEqual(CHAIR.point);
    expect(posturesOf(sent, alice)).toEqual([{ pose: 'seated', seat: CHAIR.ref }]);
    expect(payloads(sent, 'correction')).toEqual([]);
  });

  it('refuses a dreamer just outside its tolerance, sending nothing', () => {
    const { space, alice, viewer } = seatedHall(offset(CHAIR_NORTH, SEAT_TOLERANCE + 0.01));
    space.handleTakeSeat(CHAIR.ref, alice);
    space.flushMoves();
    expect(payloads(viewer, 'posture')).toEqual([]);
    expect(entityMoves(viewer)).toEqual([]);
    expect(characterOf(space, alice).facing).toBe(0);
  });

  it.each([
    ['a placement with no such place', { ...CHAIR.ref, place: 1 }],
    ['a placement of no seat', { ...CHAIR.ref, placementId: 'nothing' }],
    ['a sector of another space', { ...CHAIR.ref, sector: STARTER_SECTOR }],
  ])('sends nothing for %s', (_label, ref) => {
    const { space, alice, sent } = seatedHall(CHAIR_NORTH);
    space.handleTakeSeat(ref, alice);
    expect(payloads(sent, 'posture')).toEqual([]);
  });

  it('takes one dreamer to a place, sending nothing to one who already sits on it or one who finds it held', () => {
    const { space } = hall();
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, CHAIR_NORTH, 'alice', { outbox });
    const bob = attachPlayer(space, CHAIR_SOUTH, 'bob');
    space.handleTakeSeat(CHAIR.ref, alice.entityId);
    space.handleTakeSeat(CHAIR.ref, alice.entityId);
    space.handleTakeSeat(CHAIR.ref, bob.entityId);
    expect(payloads(sent, 'posture')).toEqual([{ entityId: alice.entityId, posture: { pose: 'seated', seat: CHAIR.ref }, entry: 0, placementRevision: 1 }]);
    space.handleStand(undefined, alice.entityId);
    space.handleTakeSeat(CHAIR.ref, bob.entityId);
    expect(posturesOf(sent, bob.entityId)).toEqual([{ pose: 'seated', seat: CHAIR.ref }]);
  });

  it.each([
    ['west, then east', [BENCH_WEST, BENCH_EAST]],
    ['east, then west', [BENCH_EAST, BENCH_WEST]],
  ])("seats two on a bench's two places from their own ends, %s", (_label, places) => {
    const { space } = hall();
    const { outbox, sent } = recordingOutbox();
    const sitters = places.map((place, index) => ({
      place,
      id: attachPlayer(space, place.entries[0]!.point, `sitter-${index}`, { outbox: index === 0 ? outbox : new ConnectionOutbox(4096) }).entityId,
    }));
    for (const { place, id } of sitters) space.handleTakeSeat(place.ref, id);
    const [own, other] = sitters as [(typeof sitters)[number], (typeof sitters)[number]];
    expect(payloads(sent, 'posture')).toEqual([
      { entityId: own.id, posture: { pose: 'seated', seat: own.place.ref }, entry: 0, placementRevision: 1 },
      { entityId: other.id, posture: { pose: 'seated', seat: other.place.ref } },
    ]);
  });

  it("shows an NPC seated on the place it stands on, facing its seat's way, and seats no dreamer there or past it, but one on an empty chair", () => {
    const npcs = [
      { ...makeNPC('cook', CHAIR.point, {}), pose: 'seated' as const },
      { ...makeNPC('maid', BENCH_WEST.point, {}), pose: 'seated' as const },
    ];
    const { space } = makeClockedSpace(makeWorld([{ ...HALL, npcs }], SEATED_REGISTRY));
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, CHAIR_NORTH, 'alice', { outbox });
    const bob = attachPlayer(space, WEST_END, 'bob', { outbox });
    const carol = attachPlayer(space, STOOL.entries[0]!.point, 'carol', { outbox });
    const seen = entities(sent).filter(({ kind, id }) => kind === 'npc' && id === 'npc:Hall/cook');
    expect(seen[0]).toMatchObject({ ...CHAIR.point, facing: 90, posture: { pose: 'seated', seat: CHAIR.ref } });
    space.handleTakeSeat(CHAIR.ref, alice.entityId);
    space.handleTakeSeat(BENCH_EAST.ref, bob.entityId);
    space.handleTakeSeat(STOOL.ref, carol.entityId);
    expect(payloads(sent, 'posture').map(({ entityId, posture }) => [entityId, posture.seat])).toEqual(
      Array.from({ length: 3 }, () => [carol.entityId, STOOL.ref]),
    );
  });

  it("seats a dreamer on a bench's place from its far end while the place between is free, and refuses them once it is held", () => {
    const { space, alice, sent } = seatedHall(EAST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    expect(posturesOf(sent, alice)).toEqual([{ pose: 'seated', seat: BENCH_WEST.ref }]);
    const bob = attachPlayer(space, EAST_END, 'bob');
    space.handleStand(undefined, alice);
    const carol = attachPlayer(space, EAST_END, 'carol');
    space.handleTakeSeat(BENCH_EAST.ref, carol.entityId);
    space.handleTakeSeat(BENCH_WEST.ref, bob.entityId);
    expect(posturesOf(sent, bob.entityId)).toEqual([]);
  });

  it('slides a dreamer to the free other place of their bench without standing, and not onto one held', () => {
    const { space, alice, sent, shownAt } = seatedHall(WEST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTakeSeat(BENCH_EAST.ref, alice);
    expect(posturesOf(sent, alice)).toEqual([
      { pose: 'seated', seat: BENCH_WEST.ref },
      { pose: 'seated', seat: BENCH_EAST.ref },
    ]);
    expect(shownAt()).toEqual(BENCH_EAST.point);
    const bob = attachPlayer(space, WEST_END, 'bob');
    space.handleTakeSeat(BENCH_WEST.ref, bob.entityId);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    expect(posturesOf(sent, alice)).toHaveLength(2);
    expect(shownAt()).toEqual(BENCH_EAST.point);
  });

  it.each([
    ['a chair, onto the side they sat down from', CHAIR, CHAIR_SOUTH, [], CHAIR_SOUTH],
    ["a bench's place entered from its own end, onto that end", BENCH_WEST, WEST_END, [], WEST_END],
    ["a bench's place entered from the far end, onto its own end", BENCH_WEST, EAST_END, [], WEST_END],
    ["a bench's place slid to, onto that place's own end", BENCH_WEST, WEST_END, [BENCH_EAST], EAST_END],
  ] as const)('stands a dreamer up off %s, saving them there', (_label, seat, from, slides, exit) => {
    const { space, alice, sent, shownAt } = seatedHall(from);
    space.handleTakeSeat(seat.ref, alice);
    for (const next of slides) space.handleTakeSeat(next.ref, alice);
    expect(characterOf(space, alice).position).toEqual(exit);
    space.handleStand(undefined, alice);
    expect(posturesOf(sent, alice).at(-1)).toEqual({});
    expect(shownAt()).toEqual(exit);
    expect(characterOf(space, alice).position).toEqual(exit);
  });

  it('stands a dreamer up onto the entry their stand names, saving them there', () => {
    const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
    space.handleTakeSeat(CHAIR.ref, alice);
    const inFront = CHAIR.entries[2]!.point;
    space.handleStand(2, alice);
    expect(posturesOf(sent, alice)).toEqual([{ pose: 'seated', seat: CHAIR.ref }, {}]);
    expect(shownAt()).toEqual(inFront);
    expect(characterOf(space, alice).position).toEqual(inFront);
  });

  it('names in the frame leaving the seat the entry it stood the dreamer up onto, and sends nothing for a stand after it', () => {
    const { space, alice, sent } = seatedHall(WEST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTakeSeat(BENCH_EAST.ref, attachPlayer(space, EAST_END, 'bob').entityId);
    space.handleStand(BENCH_WEST.entries.length - 1, alice);
    space.handleStand(2, alice);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleStand(2, alice);
    const frames = payloads(sent, 'posture').filter(({ entityId }) => entityId === alice);
    expect(frames.map(({ exit }) => exit)).toEqual([undefined, 0, undefined, 2]);
  });

  it("stands a dreamer up onto their seat's exit where the entry their stand names passes a held place or is none of their place's", () => {
    const { space, alice, sent, shownAt } = seatedHall(WEST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    const bob = attachPlayer(space, EAST_END, 'bob');
    space.handleTakeSeat(BENCH_EAST.ref, bob.entityId);
    expect(BENCH_WEST.entries.at(-1)!.passes).toEqual([1]);
    space.handleStand(BENCH_WEST.entries.length - 1, alice);
    expect(posturesOf(sent, alice).at(-1)).toEqual({});
    expect(shownAt()).toEqual(WEST_END);

    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleStand(BENCH_WEST.entries.length, alice);
    expect(posturesOf(sent, alice).at(-1)).toEqual({});
    expect(shownAt()).toEqual(WEST_END);
  });

  it.each([
    ['away from the seat', { x: CHAIR_NORTH.x, z: CHAIR_NORTH.z - 0.2 }],
    ['to within its tolerance of the entry they sat down from', { x: CHAIR_NORTH.x, z: CHAIR_NORTH.z - (SEAT_TOLERANCE - 0.01) }],
  ])("stands a dreamer up onto the exit on a move at their seat's placement revision %s, and judges the move from there", (_label, away) => {
    const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleMove({ ...away, facing: 180, gait: 'walk', placementRevision: 1 }, alice);
    expect(payloads(sent, 'posture').filter(({ entityId }) => entityId === alice)).toEqual([
      { entityId: alice, posture: { pose: 'seated', seat: CHAIR.ref }, entry: 0, placementRevision: 1 },
      { entityId: alice, posture: {}, exit: 0, placementRevision: 2 },
    ]);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(shownAt()).toEqual(away);
  });

  it.each([
    ['onto its exit', undefined, CHAIR_NORTH],
    ['onto the entry their stand names', 2, CHAIR.entries[2]!.point],
  ] as const)(
    "takes a report from the seat's point, sent before the dreamer learned it stood them up %s, as a turn on the spot there",
    (_label, entry, exit) => {
      const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
      space.handleTakeSeat(CHAIR.ref, alice);
      space.handleStand(entry, alice);
      space.handleMove({ ...CHAIR.point, facing: 200, gait: 'walk', placementRevision: 1 }, alice);
      expect(payloads(sent, 'correction')).toEqual([]);
      expect(shownAt()).toEqual(exit);
      expect(characterOf(space, alice).facing).toBe(200);
    },
  );

  it("takes a report from the seat's point, sent before the dreamer learned they stood up off a turned stool and lay down, as a turn on the spot where they lie", () => {
    const { space, alice, sent, shownAt } = seatedHall(STOOL.entries[0]!.point);
    const ahead = STOOL.entries.find(({ point }) => point.x === STOOL.point.x && point.z < STOOL.point.z)!.point;
    space.handleTakeSeat(STOOL.ref, alice);
    space.handleTurn(2, alice);
    space.handleStand(undefined, alice);
    space.handleEmote('lie', alice);
    space.handleMove({ ...STOOL.point, facing: 180, gait: 'walk', placementRevision: 1 }, alice);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(posturesOf(sent, alice).at(-1)).toEqual({ pose: 'lying' });
    expect(shownAt()).toEqual(ahead);
  });

  it('takes a report from the place a dreamer slid off along a bench, sent before they learned of the slide, as a turn on the spot, keeping the place slid to', () => {
    const { space, alice, sent, shownAt } = seatedHall(WEST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTakeSeat(BENCH_EAST.ref, alice);
    space.handleMove({ ...BENCH_WEST.point, facing: 120, gait: 'jog', placementRevision: 1 }, alice);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(posturesOf(sent, alice)).toEqual([
      { pose: 'seated', seat: BENCH_WEST.ref },
      { pose: 'seated', seat: BENCH_EAST.ref },
    ]);
    expect(shownAt()).toEqual(BENCH_EAST.point);
    expect(characterOf(space, alice).facing).toBe(120);
  });

  it('keeps a dreamer seated on a seat that blocks nothing through a report from the entry they sat down from, sent before they learned they sat', () => {
    const entry = CUSHION.entries[0]!.point;
    const { space, alice, sent, shownAt } = seatedHall(entry);
    space.handleTakeSeat(CUSHION.ref, alice);
    space.handleMove({ ...entry, facing: 90, gait: 'walk', placementRevision: 0 }, alice);
    expect(posturesOf(sent, alice)).toEqual([{ pose: 'seated', seat: CUSHION.ref }]);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(shownAt()).toEqual(CUSHION.point);
    expect(characterOf(space, alice).facing).toBe(90);
  });

  it('judges a report at the placement revision of the stand-up from the point of a seat that blocks nothing as a move there', () => {
    const { space, alice, sent, shownAt } = seatedHall(CUSHION.entries[0]!.point);
    space.handleTakeSeat(CUSHION.ref, alice);
    space.handleStand(undefined, alice);
    space.handleMove({ ...CUSHION.point, facing: 90, gait: 'walk', placementRevision: 2 }, alice);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(shownAt()).toEqual(CUSHION.point);
  });

  it("judges a report at the placement revision of the stand-up from the seat's point as a move, which its collider refuses", () => {
    const away = { x: CHAIR_NORTH.x, z: CHAIR_NORTH.z - 0.2 };
    const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleStand(undefined, alice);
    space.handleMove({ ...away, facing: 180, gait: 'walk', placementRevision: 2 }, alice);
    space.handleMove({ ...CHAIR.point, facing: 200, gait: 'walk', placementRevision: 2 }, alice);
    expect(payloads(sent, 'correction')).toEqual([away]);
    expect(shownAt()).toEqual(away);
  });

  it('judges a report at the placement revision of the stand-up from the entry the dreamer sat down from as any other move', () => {
    const { space, alice, sent, shownAt } = seatedHall(WEST_END);
    const behind = BENCH_WEST.entries[2]!.point;
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleStand(2, alice);
    expect(characterOf(space, alice).position).toEqual(behind);
    space.handleMove({ ...WEST_END, facing: 270, gait: 'walk', placementRevision: 2 }, alice);
    expect(payloads(sent, 'correction')).toEqual([behind]);
    expect(shownAt()).toEqual(behind);
  });

  it("keeps a dreamer on the place they slid to through a report from the bench's shared end, sent before they learned they sat", () => {
    const { space, alice, sent, shownAt } = seatedHall(EAST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTakeSeat(BENCH_EAST.ref, alice);
    for (const placementRevision of [0, 1]) space.handleMove({ ...EAST_END, facing: 30, gait: 'walk', placementRevision }, alice);
    expect(posturesOf(sent, alice)).toEqual([
      { pose: 'seated', seat: BENCH_WEST.ref },
      { pose: 'seated', seat: BENCH_EAST.ref },
    ]);
    expect(payloads(sent, 'correction')).toEqual([]);
    expect(shownAt()).toEqual(BENCH_EAST.point);
  });

  it('names in its own seated frames the placement revision of each seat move and the entry the dreamer counts as having come from', () => {
    const { space, alice, sent } = seatedHall(EAST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTakeSeat(BENCH_EAST.ref, alice);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    const farEnd = BENCH_WEST.entries.findIndex(({ point }) => point.x === EAST_END.x && point.z === EAST_END.z);
    expect(payloads(sent, 'posture').map(({ entry, placementRevision }) => ({ entry, placementRevision }))).toEqual([
      { entry: farEnd, placementRevision: 1 },
      { entry: 0, placementRevision: 2 },
      { entry: farEnd, placementRevision: 3 },
    ]);
  });

  it('turns a dreamer on the spot and moves them nowhere on a report from before a seat move, and drops one from a revision the server never made', () => {
    const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleStand(undefined, alice);
    const away = { x: CHAIR_NORTH.x, z: CHAIR_NORTH.z - 1 };
    space.handleMove({ ...away, facing: 120, gait: 'run', placementRevision: 1 }, alice);
    expect(shownAt()).toEqual(CHAIR_NORTH);
    expect(characterOf(space, alice).facing).toBe(120);
    space.handleMove({ ...away, facing: 150, gait: 'run', placementRevision: 3 }, alice);
    expect(shownAt()).toEqual(CHAIR_NORTH);
    expect(characterOf(space, alice).facing).toBe(120);
    expect(payloads(sent, 'correction')).toEqual([]);
    space.handleMove({ ...away, facing: 150, gait: 'run', placementRevision: 2 }, alice);
    expect(shownAt()).toEqual(away);
  });

  it('leaves a seat for the floor on a pose emote, sitting down on its exit, and the seat for the next dreamer', () => {
    const { space, alice, sent, shownAt } = seatedHall(CHAIR_NORTH);
    const bob = attachPlayer(space, CHAIR_SOUTH, 'bob');
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleEmote('sit', alice);
    space.handleTakeSeat(CHAIR.ref, bob.entityId);
    expect(posturesOf(sent, alice)).toEqual([
      { pose: 'seated', seat: CHAIR.ref },
      { pose: 'sitting', facing: 90 },
    ]);
    expect(posturesOf(sent, bob.entityId)).toEqual([{ pose: 'seated', seat: CHAIR.ref }]);
    expect(shownAt()).toEqual(CHAIR_NORTH);
  });

  it('stands a dreamer felled on their seat up onto its exit and lays them back from there, which the lethal correction carries, their posture still last', () => {
    // A chair south of the Ghost, looking at it.
    const placements = [{ id: 'chair-1', modelId: 'chair', x: 10, z: 11, yaw: 180, elevation: 0 }];
    const { space, steps } = arena({ placements }, { registry: SEATED_REGISTRY });
    const [chair] = placedSeats(makeSector('TestSector', { placements }), SEATED_REGISTRY);
    const entry = chair!.entries[0]!.point;
    const lies = layBackSouth(entry);
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, entry, 'alice', { outbox, character: { energy: energy({ healthCurrent: 5 }) } });
    space.handleTakeSeat(chair!.ref, alice.entityId);
    const from = sent.length;
    for (let step = 0; step < 100 && payloads(sent.slice(from), 'blow').length === 0; step += 1) steps(1);
    expect(struckTags(sent, alice.entityId, from)).toEqual(['blow', 'energy', 'condition', 'correction', 'posture']);
    expect(payloads(sent.slice(from), 'correction')).toEqual([lies]);
    expect(payloads(sent.slice(from), 'posture')).toEqual([{ entityId: alice.entityId, posture: {}, exit: 0, placementRevision: 2 }]);
    expect(characterOf(space, alice.entityId).position).toEqual(lies);
  });

  /** Where a Vigil facing north, as a sitter on the chair looking at the Ghost does, lies once felled standing at `at`: back south by their body. */
  function layBackSouth(at: Point): Point {
    return { x: at.x, z: at.z + FALLEN_BODY_BEHIND.vigils };
  }

  /**
   * Alice seated on a chair south of the Ghost, looking at it, stepped until its strike fells her
   * off it, with a viewer watching her moves, and a Healer to raise her once asked.
   */
  function felledOffChair() {
    const placements = [{ id: 'chair-1', modelId: 'chair', x: 10, z: 11, yaw: 180, elevation: 0 }];
    const { space, steps } = arena({ placements }, { registry: SEATED_REGISTRY });
    const [chair] = placedSeats(makeSector('TestSector', { placements }), SEATED_REGISTRY) as [PlacedSeat];
    const entry = chair.entries[0]!.point;
    const { outbox, sent } = recordingOutbox();
    const alice = attachPlayer(space, entry, 'alice', { outbox, character: { energy: energy({ healthCurrent: 5 }) } }).entityId;
    const viewer = recordingOutbox();
    attachPlayer(space, { x: 3, z: 18 }, 'viewer', { outbox: viewer.outbox });
    space.handleTakeSeat(chair.ref, alice);
    for (let step = 0; step < 100 && !space.isFallen(alice); step += 1) steps(1);
    const raise = (): void => {
      const healer = attachPlayer(space, offset(entry, 0.7), 'healer', {
        character: { progression: progression('healer', { touch: 2, 'drawing-back': 1 }) },
        inventory: wearing(MOONSTONE),
      });
      engage(space, alice, healer.entityId);
      for (let step = 0; step < 400 && space.isFallen(alice); step += 1) steps(1);
      expect(space.isFallen(alice)).toBe(false);
    };
    return { space, chair, entry, lies: layBackSouth(entry), alice, sent, viewer: viewer.sent, raise };
  }

  it('takes a report from the seat, sent before the dreamer learned they were felled off it, as a turn on the spot once they are raised', () => {
    const { space, chair, lies, alice, sent, raise } = felledOffChair();
    raise();
    const from = sent.length;
    space.handleMove({ ...chair.point, facing: 0, gait: 'walk', placementRevision: 1 }, alice);
    expect(payloads(sent.slice(from), 'correction')).toEqual([]);
    expect(characterOf(space, alice).position).toEqual(lies);
  });

  it('changes nothing of a dreamer lying fallen, not even their facing, on a report from before they were felled off their seat, and sends no correction', () => {
    const { space, chair, lies, alice, sent, viewer, raise } = felledOffChair();
    expect(space.isFallen(alice)).toBe(true);
    expect(payloads(sent, 'posture').at(-1)).toEqual({ entityId: alice, posture: {}, exit: 0, placementRevision: 2 });
    const facing = characterOf(space, alice).facing;
    const turned = (facing + 90) % 360;
    space.flushMoves();
    const [from, seen] = [sent.length, viewer.length];
    space.handleMove({ ...chair.point, facing: turned, gait: 'walk', placementRevision: 1 }, alice);
    space.flushMoves();
    expect(sent.slice(from)).toEqual([]);
    expect(entityMoves(viewer.slice(seen)).filter(({ id }) => id === alice)).toEqual([]);
    expect(characterOf(space, alice)).toMatchObject({ position: lies, facing });
    // Raised, the same report turns her on the spot.
    raise();
    space.handleMove({ ...chair.point, facing: turned, gait: 'walk', placementRevision: 1 }, alice);
    expect(characterOf(space, alice)).toMatchObject({ position: lies, facing: turned });
  });

  it('stands a dreamer raised after a fall off their seat, who sits down again, onto the exit their next stand gives under a new placement revision', () => {
    const { space, chair, entry, alice, sent, raise } = felledOffChair();
    expect(payloads(sent, 'posture').at(-1)).toEqual({ entityId: alice, posture: {}, exit: 0, placementRevision: 2 });
    raise();
    space.handleMove({ ...entry, facing: 0, gait: 'walk', placementRevision: 2 }, alice);
    space.handleTakeSeat(chair.ref, alice);
    expect(payloads(sent, 'posture').at(-1)).toEqual({ entityId: alice, posture: { pose: 'seated', seat: chair.ref }, entry: 0, placementRevision: 3 });
    const inFront = chair.entries[2]!.point;
    space.handleStand(2, alice);
    expect(payloads(sent, 'posture').at(-1)).toEqual({ entityId: alice, posture: {}, exit: 2, placementRevision: 4 });
    expect(characterOf(space, alice).position).toEqual(inFront);
  });
});

describe("a sitter's look and turn", () => {
  /** The hall with Alice attached at `at`, a viewer watching her, and the frames each is sent. */
  function lookingHall(at: Point) {
    const { space } = hall();
    const own = recordingOutbox();
    const alice = attachPlayer(space, at, 'alice', { outbox: own.outbox }).entityId;
    const viewer = recordingOutbox();
    attachPlayer(space, { x: 8, z: 8 }, 'viewer', { outbox: viewer.outbox });
    /** The facing the viewer last saw Alice look, after the moves the step holds back go out. */
    const lookShown = (): number | undefined => {
      space.flushMoves();
      return entityMoves(viewer.sent).findLast((entry) => entry.id === alice)?.facing;
    };
    return { space, alice, sent: own.sent, viewer: viewer.sent, lookShown };
  }

  it('leaves the placement revision alone as a sitter turns and sheathes, so a report at it still stands them up off the bench and moves them', () => {
    const { space, alice, sent } = lookingHall(WEST_END);
    const away = offset(WEST_END, -0.3);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTurn(3, alice);
    space.handleSheathe(alice);
    expect(posturesOf(sent, alice).at(-1)).toEqual({ pose: 'seated', seat: BENCH_WEST.ref, turn: 3, sheathed: true });
    space.handleMove({ ...away, facing: 270, gait: 'walk', placementRevision: 1 }, alice);
    expect(posturesOf(sent, alice).at(-1)).toEqual({ sheathed: true });
    expect(characterOf(space, alice).position).toEqual(away);
  });

  it("stores a seated dreamer's look as their facing and shows it to everyone, their seat and their body's way unchanged", () => {
    const { space, alice, viewer, lookShown } = lookingHall(CHAIR_NORTH);
    space.handleTakeSeat(CHAIR.ref, alice);
    space.handleMove({ ...CHAIR.point, facing: 150, gait: 'jog', placementRevision: 0 }, alice);
    expect(characterOf(space, alice).facing).toBe(150);
    expect(lookShown()).toBe(150);
    expect(posturesOf(viewer, alice)).toEqual([{ pose: 'seated', seat: CHAIR.ref }]);
  });

  it("stores a floor sitter's look as their facing, their posture keeping the way they sat down facing", () => {
    const { space, alice, viewer, lookShown } = lookingHall({ x: 8, z: 12 });
    space.handleMove({ x: 8, z: 12, facing: 45, gait: 'jog', placementRevision: 0 }, alice);
    space.handleEmote('sit', alice);
    space.handleMove({ x: 8, z: 12, facing: 300, gait: 'jog', placementRevision: 0 }, alice);
    expect(lookShown()).toBe(300);
    expect(posturesOf(viewer, alice)).toEqual([{ pose: 'sitting', facing: 45 }]);
  });

  it.each([
    ['a stool, toward the room', STOOL, 2],
    ['a stool, along the counter', STOOL, 3],
    ["a bench's place, toward its own end", BENCH_WEST, 3],
    ["a bench's place, to face the back", BENCH_WEST, 2],
  ] as const)('turns a sitter on %s for everyone', (_label, seat, quarters) => {
    const { space, alice, viewer } = lookingHall(seat.entries[0]!.point);
    space.handleTakeSeat(seat.ref, alice);
    space.handleTurn(quarters, alice);
    expect(posturesOf(viewer, alice)).toEqual([
      { pose: 'seated', seat: seat.ref },
      { pose: 'seated', seat: seat.ref, turn: quarters },
    ]);
  });

  it.each([
    ['a chair, which never turns', CHAIR, 1],
    ['a stool, into the counter its legs would go into', STOOL, 1],
    ["a bench's place, toward the other place", BENCH_WEST, 1],
  ] as const)('sends nothing for a turn on %s', (_label, seat, quarters) => {
    const { space, alice, viewer } = lookingHall(seat.entries[0]!.point);
    space.handleTakeSeat(seat.ref, alice);
    space.handleTurn(quarters, alice);
    expect(posturesOf(viewer, alice)).toEqual([{ pose: 'seated', seat: seat.ref }]);
    expect(seat.turns).not.toContain(quarters);
  });

  it('turns a floor sitter from the way they sat down facing, but never to face the counter at their back, and back to none', () => {
    const { space, alice, viewer } = lookingHall(BY_THE_COUNTER);
    space.handleEmote('sit', alice);
    space.handleTurn(2, alice);
    space.handleTurn(1, alice);
    space.handleTurn(0, alice);
    expect(posturesOf(viewer, alice)).toEqual([
      { pose: 'sitting', facing: 0 },
      { pose: 'sitting', facing: 0, turn: 1 },
      { pose: 'sitting', facing: 0 },
    ]);
  });

  it('sends nothing for a turn of a dreamer standing, lying, or fallen, or one to the turn they hold', () => {
    const { space, alice, viewer } = lookingHall({ x: 8, z: 12 });
    space.handleTurn(1, alice);
    space.handleEmote('lie', alice);
    space.handleTurn(1, alice);
    space.handleEmote('sit', alice);
    space.handleTurn(0, alice);
    expect(posturesOf(viewer, alice)).toEqual([{ pose: 'lying' }, { pose: 'sitting', facing: 0 }]);
  });

  it('saves a turned sitter on the entry ahead of their body, and stands them up onto it on a stand naming none', () => {
    const { space, alice, sent } = lookingHall(STOOL.entries[0]!.point);
    const ahead = STOOL.entries.findIndex(({ point }) => point.x === STOOL.point.x && point.z < STOOL.point.z);
    space.handleTakeSeat(STOOL.ref, alice);
    space.handleTurn(2, alice);
    expect(space.snapshotForPlayer(alice)!.character.position).toEqual(STOOL.entries[ahead]!.point);
    space.handleStand(undefined, alice);
    expect(payloads(sent, 'posture').at(-1)).toEqual({ entityId: alice, posture: {}, exit: ahead, placementRevision: 2 });
    expect(characterOf(space, alice).position).toEqual(STOOL.entries[ahead]!.point);
  });

  it('starts a sitter unturned on the place they slide to, and on the floor after a seat', () => {
    const { space, alice, viewer } = lookingHall(WEST_END);
    space.handleTakeSeat(BENCH_WEST.ref, alice);
    space.handleTurn(3, alice);
    space.handleTakeSeat(BENCH_EAST.ref, alice);
    space.handleTurn(1, alice);
    space.handleEmote('sit', alice);
    expect(posturesOf(viewer, alice)).toEqual([
      { pose: 'seated', seat: BENCH_WEST.ref },
      { pose: 'seated', seat: BENCH_WEST.ref, turn: 3 },
      { pose: 'seated', seat: BENCH_EAST.ref },
      { pose: 'seated', seat: BENCH_EAST.ref, turn: 1 },
      { pose: 'sitting', facing: 0 },
    ]);
  });
});
