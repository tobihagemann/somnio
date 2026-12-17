import { describe, expect, it } from 'vitest';
import { BOSS_MOVES, OUTDOOR_SPACE_ID, distance, headingFromVector, localizedDialogLine, rectCenter, rectContains, sectorRect, spawnArea } from '@somnio/core';
import type { Character, Point } from '@somnio/core';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import type { EffectsMessage, SomnioMessage, TelegraphMessage } from '@somnio/protocol';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { loadSectorCache, loadWorld } from '../src/sectors/sectorCache.ts';
import { seededRandom } from '../src/world/random.ts';
import { CUDGEL, WAND, coinsOf, energy, energyOf, engage, face, lucidity, payloads, wearing } from './support/combat.ts';
import { entities, entityMoves, recordingOutbox, serverSays } from './support/frames.ts';
import { attachPlayer, landsAtCenter, makeClockedSpace, makeMonsterGround, makeSector, makeWorld } from './support/sectorFactory.ts';
import type { AttachPlayerOptions } from './support/sectorFactory.ts';

const BOSS = 'monster:1';
const FIRST_SUMMON = 'monster:2';
const LAIR_AT: Point = { x: 10, z: 10 };
const STEP_MS = 50;
/** A Fighter with 150 health, whose every landed cudgel swing takes 23. */
const TOUGH: Partial<Character> = { lucidity: lucidity('fighter', { strike: 5, toughening: 5 }), energy: energy({ healthCurrent: 150, healthMax: 150 }) };

/** A Fighter whose landed cudgel swing takes `damage`: 8 for the cudgel and 3 for each rank of Strike. */
function hitting(damage: number): AttachPlayerOptions {
  return { character: { ...TOUGH, lucidity: lucidity('fighter', { strike: (damage - 8) / 3, toughening: 5 }) }, inventory: wearing(CUDGEL) };
}

/**
 * A boss of the kind standing at `at` (`LAIR_AT` unless given), whose chamber reaches `reach` m each
 * way (8 unless given), on a clock the test advances in 50 ms steps.
 * Once it stands, every roll is `dice.roll`: at 0.9 no strike of a nightmare and no swing of a
 * dreamer lands, and below 0.6 every one does. `begin` steps once, which
 * begins the fight of a boss that notices a dreamer then, and the times `until` runs to are counted
 * from that step. Every frame `watcher` is sent is noted with the time it came.
 */
function lair(kind: 'hive-queen' | 'ver', { at = LAIR_AT, reach = 8 }: { at?: Point; reach?: number } = {}) {
  const spawn = { ...makeMonsterGround(at, reach), kind };
  const placing = landsAtCenter(reach);
  const dice = { roll: 0.9 };
  let standing = false;
  const { clock, space } = makeClockedSpace(makeWorld([makeSector('Lair', { monsterSpawns: [spawn] })]), OUTDOOR_SPACE_ID, {
    random: { nextUInt32: () => (standing ? Math.floor(dice.roll * 0x1_0000_0000) : placing.nextUInt32()) },
    wanderRandom: placing,
  });
  clock.ms = 60_000;
  space.step(0);
  standing = true;
  const watcher = recordingOutbox();
  attachPlayer(space, { x: 19.5, z: 19.5 }, 'watcher', { outbox: watcher.outbox });
  const log: { at: number; message: SomnioMessage }[] = [];
  let startMs = clock.ms;
  const step = (): void => {
    clock.ms += STEP_MS;
    space.step(STEP_MS / 1000);
    space.flushMoves();
    for (const message of watcher.sent.slice(log.length)) log.push({ at: (clock.ms - startMs) / 1000, message });
  };
  for (const message of watcher.sent) log.push({ at: 0, message });
  const begin = (): void => {
    startMs = clock.ms + STEP_MS;
    step();
  };
  const until = (seconds: number): void => {
    while (clock.ms < startMs + Math.round(seconds * 1000)) step();
  };
  /** The frames of the tag the watcher was sent, each with when it came. */
  const timed = <T extends SomnioMessage['tag']>(tag: T) =>
    log.flatMap(({ at, message }) => (message.tag === tag ? [{ at, payload: message.payload as Extract<SomnioMessage, { tag: T }>['payload'] }] : []));
  return { clock, space, dice, begin, until, timed, watcher };
}

/** The effects the watcher was told the entity holds, each frame with when it came. */
function effectsOf(timed: ReturnType<typeof lair>['timed'], entityId: string): { at: number; effects: EffectsMessage['effects'] }[] {
  return timed('effects')
    .filter(({ payload }) => payload.entityId === entityId)
    .map(({ at, payload }) => ({ at, effects: payload.effects }));
}

/** The latest share of the boss's health a dreamer who targets it was sent. */
function healthShare(sent: readonly SomnioMessage[]): number | undefined {
  return payloads(sent, 'vitals')
    .filter((vitals) => vitals.entityId === BOSS)
    .at(-1)?.health;
}

/** Lands one swing of the dreamer at the boss, standing in its reach and facing it, then lets slot 1 go. */
function swingOnce(world: ReturnType<typeof lair>, entityId: string): void {
  const { space, dice } = world;
  face(space, entityId, LAIR_AT);
  engage(space, BOSS, entityId);
  const roll = dice.roll;
  dice.roll = 0.5;
  space.step(0);
  dice.roll = roll;
  space.handleEngage(false, entityId);
}

/** Walks the dreamer to `to` in reports no longer than the movement allowance holds, two steps of the clock apart. */
function walkTo(world: ReturnType<typeof lair>, entityId: string, to: Point): void {
  const { space, clock } = world;
  for (;;) {
    const from = space.positionOf(entityId)!;
    const away = distance(from, to);
    if (away < 1e-9) return;
    const stride = Math.min(away, 1);
    const next = { x: from.x + ((to.x - from.x) * stride) / away, z: from.z + ((to.z - from.z) * stride) / away };
    clock.ms += 300;
    space.handleMove({ ...next, facing: headingFromVector(to.x - from.x, to.z - from.z), gait: 'jog', placementRevision: 0 }, entityId);
  }
}

describe('the Hive Queen', () => {
  /** In the Queen's reach, south of her. */
  const BESIDE_QUEEN: Point = { x: 10, z: 10.95 };

  it('runs her rotation on its beats, each move cast whether or not anyone stands in it, its first cast warning a second longer', () => {
    const world = lair('hive-queen');
    // Inside her notice and outside her Wing Gust, east-south-east of her, where her Sting is laid.
    attachPlayer(world.space, { x: 14, z: 12 }, 'alice', { character: TOUGH });
    world.begin();
    world.until(40);
    expect(world.timed('bossMoment').map(({ at, payload }) => [at, payload])).toEqual([
      [3, { bossId: BOSS, moment: 'call' }],
      [23, { bossId: BOSS, moment: 'call' }],
    ]);
    expect(world.timed('telegraph').map(({ at, payload: { kind, seconds, totalSeconds } }) => [at, kind, seconds, totalSeconds])).toEqual([
      [11, 'sting', 3, 3],
      [15, 'wing-gust', 5, 5],
      [31, 'sting', 2, 2],
      [35, 'wing-gust', 4, 4],
    ]);
    // The Sting is laid toward the dreamer she chases.
    expect(world.timed('telegraph')[0]!.payload.heading).toBeCloseTo(headingFromVector(4, 2));
    // Her first nurse leaves at the call's release, from the niche farthest from her.
    expect(world.timed('entity').find(({ payload }) => payload.id === FIRST_SUMMON)).toMatchObject({
      at: 5,
      payload: { x: expect.closeTo(3.56, 6) as number, z: expect.closeTo(15.12, 6) as number, summonedBy: BOSS },
    });
  });

  it('takes her health for the dreamers in her chamber as her fight begins, and no new arrival changes it', () => {
    const shareAfterHit = (dreamers: number, arriving: number): number | undefined => {
      const world = lair('hive-queen');
      const striker = recordingOutbox();
      const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hitting(308), outbox: striker.outbox }).entityId;
      for (let index = 1; index < dreamers; index += 1) attachPlayer(world.space, { x: 8 + index, z: 13 }, `dreamer-${index}`);
      world.begin();
      for (let index = 0; index < arriving; index += 1) attachPlayer(world.space, { x: 8 + index, z: 14 }, `late-${index}`);
      swingOnce(world, strikerId);
      world.until(1);
      return healthShare(striker.sent);
    };
    // 308 of 1500, of 2800, and of 1500 again.
    expect([shareAfterHit(1, 0), shareAfterHit(3, 0), shareAfterHit(1, 2)]).toEqual([0.79, 0.89, 0.79]);
  });

  it('is fed by a nurse that flies straight to her through a body: she heals and grows Gorged, which every viewer is told', () => {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hitting(308), outbox: striker.outbox }).entityId;
    const niche = { x: 3.56, z: 15.12 };
    world.begin();
    // Halfway along the nurse's line from the niche to her, come once her fight began, so her call still brings one.
    attachPlayer(world.space, { x: (niche.x + LAIR_AT.x) / 2, z: (niche.z + LAIR_AT.z) / 2 }, 'in-the-way', { character: TOUGH });
    swingOnce(world, strikerId);
    world.until(14);
    // 9 s of flight at 0.65 m/s from the niche, past the body halfway along, on the straight line.
    const flown = entityMoves(world.watcher.sent)
      .filter((move) => move.id === FIRST_SUMMON)
      .at(-1)!;
    expect(distance(flown, niche)).toBeCloseTo(0.65 * 9, 1);
    expect(distance(flown, niche) + distance(flown, LAIR_AT)).toBeCloseTo(distance(niche, LAIR_AT), 6);
    expect(healthShare(striker.sent)).toBe(0.79);
    world.until(17);
    expect(world.timed('leave').filter(({ payload }) => payload.entityId === FIRST_SUMMON)).toEqual([
      { at: expect.closeTo(16.35, 0) as number, payload: { entityId: FIRST_SUMMON, leftGame: false, fedId: BOSS } },
    ]);
    // 1192 and 8% of 1500.
    expect(healthShare(striker.sent)).toBe(0.87);
    expect(effectsOf(world.timed, BOSS).map(({ effects }) => effects)).toEqual([[{ effectId: 'gorged-1' }]]);
    expect(payloads(world.watcher.sent, 'blow').filter((blow) => blow.attackerId === FIRST_SUMMON)).toEqual([]);
  });

  /** Stands a breaker, facing the nurse that has just left its niche and engaged on it, 1.2 m along its line toward her, and gives a point 1 m across that line from them. */
  function breakerOnTheLine(world: ReturnType<typeof lair>, nurseId: string) {
    const nurse = entities(world.watcher.sent).find((entity) => entity.id === nurseId)!;
    const away = distance(nurse, LAIR_AT);
    const at = { x: nurse.x + ((LAIR_AT.x - nurse.x) * 1.2) / away, z: nurse.z + ((LAIR_AT.z - nurse.z) * 1.2) / away };
    const breaker = recordingOutbox();
    const breakerId = attachPlayer(world.space, at, 'breaker', { ...hitting(23), outbox: breaker.outbox }).entityId;
    face(world.space, breakerId, nurse);
    engage(world.space, nurseId, breakerId);
    return { at, breakerId, breaker, across: { x: at.x - (LAIR_AT.z - nurse.z) / away, z: at.z + (LAIR_AT.x - nurse.x) / away } };
  }

  it('splashes Royal Jelly on whoever breaks a nurse and those within 2 m, pays them nothing, and starves for a call wholly broken', () => {
    const world = lair('hive-queen');
    const tank = recordingOutbox();
    const tankId = attachPlayer(world.space, BESIDE_QUEEN, 'tank', { character: TOUGH, outbox: tank.outbox }).entityId;
    world.space.handleTarget(BOSS, tankId);
    world.begin();
    world.until(5);
    const { at, breakerId, breaker, across } = breakerOnTheLine(world, FIRST_SUMMON);
    const near = attachPlayer(world.space, across, 'near').entityId;
    const far = attachPlayer(world.space, { x: at.x + 3 * (across.x - at.x), z: at.z + 3 * (across.z - at.z) }, 'far').entityId;
    world.dice.roll = 0.5;
    world.until(7);
    world.dice.roll = 0.9;
    world.space.handleEngage(false, breakerId);
    expect(payloads(world.watcher.sent, 'leave').filter((leave) => leave.entityId === FIRST_SUMMON)).toEqual([]);
    const jelly = [breakerId, near, far].map((id) => effectsOf(world.timed, id).map(({ effects }) => effects.map((held) => held.effectId)));
    expect(jelly).toEqual([[['royal-jelly']], [['royal-jelly']], []]);
    expect(effectsOf(world.timed, BOSS).map(({ effects }) => effects)).toEqual([[{ effectId: 'hungry', seconds: 2.2 }]]);
    world.until(8);
    // 6% of her 1500, taken with no blow.
    expect(healthShare(tank.sent)).toBe(0.94);
    expect(coinsOf(world.space, breakerId)).toBe(0);
    expect(payloads(breaker.sent, 'loot')).toEqual([]);
  });

  it('loses a Gorged stack to each nurse broken', () => {
    const world = lair('hive-queen');
    attachPlayer(world.space, BESIDE_QUEEN, 'tank', { character: TOUGH });
    world.begin();
    // Her first nurse feeds her; her second call's nurse is broken on its way.
    world.until(25);
    breakerOnTheLine(world, 'monster:3');
    world.dice.roll = 0.5;
    world.until(27);
    expect(effectsOf(world.timed, BOSS).map(({ effects }) => effects.map((held) => held.effectId))).toEqual([['gorged-1'], [], ['hungry']]);
  });

  it('sends no nurse from a niche outside every sector of her space, wherever else it lies', () => {
    // A chamber 4 m each way round (5, 10), 1 m from the sector's west edge, which four of her niches lie beyond.
    const at = { x: 5, z: 10 };
    const world = lair('hive-queen', { at, reach: 4 });
    for (const x of [3, 4, 5, 6, 7]) attachPlayer(world.space, { x, z: 11 }, `dreamer-${x}`, { character: TOUGH });
    world.begin();
    world.until(5);
    const nurses = entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS);
    // Five dreamers ask for three, which the three niches left give, outside her chamber as they all are.
    expect(nurses.map(({ x, z }) => [x, z].map((meters) => Math.round(meters * 100) / 100)).sort((a, b) => a[0]! - b[0]!)).toEqual([
      [2.44, 4.84],
      [8.84, 4.84],
      [11.4, 4.84],
    ]);
  });

  it('rouses once at half her health, saying so, and brings one more nurse to each call, from neighboring niches for one dreamer', () => {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hitting(758), outbox: striker.outbox }).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(6);
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['rouse', 'call']);
    const rouse = BOSS_MOVES['hive-queen'].phases[0].line;
    expect(serverSays(striker.sent).filter((text) => text === rouse)).toHaveLength(1);
    const nurses = entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS);
    expect(nurses.map(({ x, z }) => [x, z].map((meters) => Math.round(meters * 100) / 100))).toEqual([
      [3.56, 15.12],
      [3.56, 12.56],
    ]);
  });

  it('says each of her lines once to an English and a German listener, each in their own language', () => {
    const world = lair('hive-queen');
    const english = recordingOutbox();
    const german = recordingOutbox();
    attachPlayer(world.space, BESIDE_QUEEN, 'english', { outbox: english.outbox, character: TOUGH });
    attachPlayer(world.space, { x: 10.95, z: 10 }, 'german', { outbox: german.outbox, character: TOUGH, locale: 'de' });
    world.begin();
    world.until(12);
    const { begin } = BOSS_MOVES['hive-queen'].lines;
    const [call, sting] = BOSS_MOVES['hive-queen'].beats;
    const lines = [begin, call.line, sting.line];
    expect(serverSays(english.sent)).toEqual(lines.map((line) => localizedDialogLine(line, 'en', '')));
    expect(serverSays(german.sent)).toEqual(lines.map((line) => localizedDialogLine(line, 'de', '')));
    expect(serverSays(german.sent)).not.toEqual(serverSays(english.sent));
  });

  it('keeps the harm a Dream-Bolt from beyond her notice dealt before her fight began, as the fight takes her health for her chamber', () => {
    const world = lair('hive-queen');
    const mystic = recordingOutbox();
    // In her chamber, 7.5 m south of her: beyond her notice, within the bolt's reach.
    const mysticId = attachPlayer(world.space, { x: 10, z: 17.5 }, 'mystic', {
      outbox: mystic.outbox,
      character: { lucidity: lucidity('mystic', { 'dream-bolt': 1 }) },
      inventory: wearing(WAND),
    }).entityId;
    world.space.handleTarget(BOSS, mysticId);
    world.space.handleUseAbility('dream-bolt', mysticId);
    world.begin();
    world.until(6);
    // Her fight began as the bolt landed, her call 3 s into it.
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['call']);
    // The bolt's 12 of her 1500.
    expect(healthShare(mystic.sent)).toBe(0.99);
  });

  it('gives her fight up once no one stands in her chamber, losing her Gorged but not what has its own seconds', () => {
    const world = lair('hive-queen');
    const tankId = attachPlayer(world.space, BESIDE_QUEEN, 'tank', { character: TOUGH }).entityId;
    world.begin();
    // Her first nurse feeds her at 16.35 s.
    world.until(17);
    walkTo(world, tankId, { x: 10, z: 19.5 });
    world.until(40);
    // Her Wing Gust, cast as he stood in it, strikes once he has stepped out, leaving her Spent, which runs out after she gives up.
    expect(effectsOf(world.timed, BOSS).map(({ effects }) => effects.map((held) => held.effectId))).toEqual([
      ['gorged-1'],
      ['gorged-1', 'spent'],
      ['spent'],
      [],
    ]);
  });

  it('sends a dreamer who comes into view of her Sting under way the heading it was cast along and its whole warning', () => {
    const world = lair('hive-queen');
    const aliceId = attachPlayer(world.space, BESIDE_QUEEN, 'alice', { character: TOUGH }).entityId;
    world.begin();
    world.until(11);
    const cast = world.timed('telegraph')[0]!.payload;
    world.space.handleMove({ x: 11, z: 11, facing: 0, gait: 'walk', placementRevision: 0 }, aliceId);
    world.until(12);
    const late = recordingOutbox();
    attachPlayer(world.space, { x: 4, z: 4 }, 'late', { outbox: late.outbox });
    expect(payloads(late.sent, 'telegraph')).toEqual([{ ...cast, seconds: 2 } satisfies TelegraphMessage]);
  });
});

describe('Ver', () => {
  /** In Ver's reach, south of her. */
  const BESIDE_VER: Point = { x: 10, z: 10.9 };

  it('says her waking line whole across her chamber, past a say’s clear 6 m, and as speech outside it', () => {
    const world = lair('ver');
    const across = recordingOutbox();
    const outside = recordingOutbox();
    attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH });
    // 7.5 m east of her, inside her chamber (which reaches 8 m each way), beyond her notice.
    attachPlayer(world.space, { x: 17.5, z: 10 }, 'across', { outbox: across.outbox, character: TOUGH });
    // 9 m east of her, just outside her chamber.
    attachPlayer(world.space, { x: 19, z: 10 }, 'outside', { outbox: outside.outbox, character: TOUGH });
    world.begin();
    world.until(1);
    const begin = localizedDialogLine(BOSS_MOVES.ver.lines.begin, 'en', '');
    const said = (sent: readonly SomnioMessage[]) =>
      sent.flatMap((message) => (message.tag === 'serverSay' && message.payload.entityId === BOSS ? [message.payload] : []));
    expect(said(across.sent).map(({ text, clarity }) => ({ text, clarity }))).toEqual([{ text: begin, clarity: 1 }]);
    expect(said(outside.sent).map(({ clarity }) => clarity)).toEqual([expect.closeTo(0.5, 5)]);
  });

  it('chokes the first time for half its harm and warns a second longer, and in full after', () => {
    const world = lair('ver');
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH }).entityId;
    world.begin();
    const losses: number[][] = [];
    for (const strikesAt of [11, 40]) {
      world.until(strikesAt - 0.05);
      const before = energyOf(world.space, aliceId);
      world.until(strikesAt);
      const after = energyOf(world.space, aliceId);
      losses.push([before.healthCurrent - after.healthCurrent, before.balanceCurrent - after.balanceCurrent]);
    }
    expect(losses).toEqual([
      [20, 8],
      [40, 15],
    ]);
  });

  it.each([
    ['is Spent by a Choke a dreamer stood in as it was cast and stepped out of', { x: 10, z: 15.5 }, [{ effectId: 'spent', seconds: 5 }]],
    ['is not Spent by a Choke that caught the dreamer who stood in it', BESIDE_VER, undefined],
  ] as const)('%s', (_label, standsAt, spent) => {
    const world = lair('ver');
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH }).entityId;
    world.begin();
    world.until(7);
    walkTo(world, aliceId, standsAt);
    world.until(11);
    expect(effectsOf(world.timed, BOSS).find(({ at }) => at === 11)?.effects).toEqual(spent);
  });

  it('is not Spent by a Choke no one stood in', () => {
    const world = lair('ver');
    attachPlayer(world.space, { x: 10, z: 15.5 }, 'alice', { character: TOUGH });
    world.begin();
    world.until(12);
    expect(effectsOf(world.timed, BOSS)).toEqual([]);
  });

  it('flings a bud toward the dreamer, which opens as it fills with them in it: soothed, they are healed, a whole flight is Full Bloom, and the Bloom comes 3 s later', () => {
    const world = lair('ver');
    const alice = recordingOutbox();
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', {
      outbox: alice.outbox,
      character: { ...TOUGH, energy: energy({ healthCurrent: 100, healthMax: 150 }) },
    }).entityId;
    world.space.handleTarget(BOSS, aliceId);
    world.begin();
    world.until(3);
    const bud = world.timed('telegraph')[0]!;
    // Thrown 6.85 m, as far as the dice let it, toward her.
    expect(bud).toMatchObject({ at: 3, payload: { kind: 'bud', x: 10, z: expect.closeTo(16.85, 6) as number, seconds: 11, totalSeconds: 11 } });
    world.until(7);
    walkTo(world, aliceId, { x: 10, z: 16.5 });
    // Running to and fro in the bud for its last 2 s, which takes balance and recovers none.
    world.until(12);
    for (let step = 1; step <= 39; step += 1) {
      world.space.handleMove({ x: 10, z: step % 2 === 0 ? 16.5 : 16.65, facing: 0, gait: 'run', placementRevision: 0 }, aliceId);
      world.until(12 + step * 0.05);
    }
    const before = energyOf(world.space, aliceId);
    world.until(14);
    expect(world.timed('budOutcome')).toEqual([{ at: 14, payload: { id: bud.payload.id, outcome: 'opened' } }]);
    const after = energyOf(world.space, aliceId);
    expect([after.healthCurrent - before.healthCurrent, after.balanceCurrent - before.balanceCurrent]).toEqual([15, 15]);
    // The Choke she was in as it was cast and out of as it struck, then the Full Bloom.
    expect(effectsOf(world.timed, BOSS)).toEqual([
      { at: 11, effects: [{ effectId: 'spent', seconds: 5 }] },
      { at: 14, effects: [{ effectId: 'spent', seconds: 6 }] },
    ]);
    expect(world.timed('bossMoment')).toEqual([{ at: 14, payload: { bossId: BOSS, moment: 'fullBloom' } }]);
    world.until(15);
    // 7% of her 6500, taken with no blow.
    expect(healthShare(alice.sent)).toBe(0.93);
    world.until(17);
    expect(world.timed('telegraph').map(({ at, payload: { kind, totalSeconds } }) => [at, kind, totalSeconds])).toEqual([
      [3, 'bud', 11],
      [6, 'choke', 5],
      [17, 'bloom', 4.5],
    ]);
  });

  it('bursts a bud no one tends, taking 5% back and raising a Thornling at its point', () => {
    const world = lair('ver');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_VER, 'striker', { ...hitting(308), outbox: striker.outbox }).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(3);
    const bud = world.timed('telegraph')[0]!.payload;
    world.until(13.95);
    expect(healthShare(striker.sent)).toBe(0.95);
    world.until(14.5);
    expect(world.timed('budOutcome')).toEqual([{ at: 14, payload: { id: bud.id, outcome: 'burst' } }]);
    expect(healthShare(striker.sent)).toBe(1);
    expect(entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)).toMatchObject([{ characterModelId: 'thornling', x: bud.x, z: bud.z }]);
  });

  it('raises no more than 4 Thornlings, and is Overgrown while 3 or more stand', () => {
    const world = lair('ver');
    for (let index = 0; index < 5; index += 1) {
      const radians = (index * 2 * Math.PI) / 5;
      attachPlayer(world.space, { x: LAIR_AT.x + Math.sin(radians), z: LAIR_AT.z + Math.cos(radians) }, `dreamer-${index}`, { character: TOUGH });
    }
    world.begin();
    world.until(55);
    expect(world.timed('budOutcome').map(({ payload }) => payload.outcome)).toEqual(Array.from({ length: 6 }, () => 'burst'));
    expect(entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)).toHaveLength(4);
    // Laid as the third bud bursts, and held while the fourth stands beside them.
    const overgrown = effectsOf(world.timed, BOSS).filter(({ effects }) => effects.some((held) => held.effectId === 'overgrown'));
    expect(overgrown[0]!.at).toBe(21);
    expect(
      effectsOf(world.timed, BOSS)
        .at(-1)!
        .effects.map((held) => held.effectId),
    ).toContain('overgrown');
  });

  it('flings one more bud below 66% and one more below 33%, each filling 3.5 s after the one before, the Bloom 3 s after the last', () => {
    const world = lair('ver');
    const strikerId = attachPlayer(world.space, BESIDE_VER, 'striker', hitting(4400)).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(24);
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['rouse', 'rouse']);
    expect(world.timed('telegraph').map(({ at, payload: { kind, totalSeconds } }) => [at, kind, totalSeconds])).toEqual([
      [3, 'bud', 11],
      [3, 'bud', 14.5],
      [3, 'bud', 18],
      [6, 'choke', 5],
      [24, 'bloom', 4.5],
    ]);
  });
});

describe('Ver, flinging and tending', () => {
  /** In Ver's reach, south of her. */
  const BESIDE_VER: Point = { x: 10, z: 10.9 };
  const HEALER: Partial<Character> = { ...TOUGH, lucidity: lucidity('healer') };

  it('flings at a tender before a Fighter, and a further bud toward each 40° beside the one before', () => {
    const world = lair('ver');
    // 5027 of her 7500 for two dreamers, below 33%: two more buds, four in all.
    const fighterId = attachPlayer(world.space, BESIDE_VER, 'fighter', hitting(5027)).entityId;
    const healerAt = { x: 14, z: 10 };
    attachPlayer(world.space, healerAt, 'healer', { character: HEALER });
    world.begin();
    swingOnce(world, fighterId);
    world.until(3);
    const toHealer = headingFromVector(healerAt.x - LAIR_AT.x, healerAt.z - LAIR_AT.z);
    const toFighter = headingFromVector(BESIDE_VER.x - LAIR_AT.x, BESIDE_VER.z - LAIR_AT.z);
    const headings = world.timed('telegraph').map(({ payload }) => (payload.heading + 360) % 360);
    expect(headings).toHaveLength(4);
    [toHealer, toFighter, toHealer + 40, toFighter + 40].forEach((heading, index) => expect(headings[index]).toBeCloseTo(heading % 360, 6));
  });

  it("drives her off by a bud's soothing alone, crediting its tender, who shares her though they never struck her", () => {
    const world = lair('ver');
    // 7100 of her 7500 for two dreamers leaves 400, less than a bud's soothing of 525.
    const fighterId = attachPlayer(world.space, BESIDE_VER, 'fighter', hitting(7100)).entityId;
    // In her chamber beyond her notice, inside the bud flung toward them 6.85 m from her.
    const healerId = attachPlayer(world.space, { x: 10, z: 17.5 }, 'healer', { character: HEALER }).entityId;
    world.begin();
    swingOnce(world, fighterId);
    world.until(15);
    expect(world.timed('budOutcome').map(({ at, payload }) => [at, payload.outcome])).toEqual([[14, 'opened']]);
    // Her bounty of 300, shared by the two.
    expect([coinsOf(world.space, fighterId), coinsOf(world.space, healerId)]).toEqual([150, 150]);
  });

  it('waits for her buds in flight before giving her fight up', () => {
    const world = lair('ver');
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH }).entityId;
    world.begin();
    world.until(4);
    world.space.handOver(aliceId, false);
    world.until(20);
    // The bud flung at 3 s bursts as it fills at 14 s, and its Thornling crumbles as she gives up then.
    expect(world.timed('budOutcome').map(({ at, payload }) => [at, payload.outcome])).toEqual([[14, 'burst']]);
    const thornling = entities(world.watcher.sent).find((entity) => entity.summonedBy === BOSS)!;
    expect(world.timed('leave').filter(({ payload }) => payload.entityId === thornling.id)).toEqual([
      { at: 14, payload: { entityId: thornling.id, leftGame: false, crumbled: true } },
    ]);
  });

  /** Five dreamers round her, whose three buds of her first flight all burst by 21 s, raising three Thornlings. */
  function overgrownBy21(): ReturnType<typeof lair> & { dreamers: string[] } {
    const world = lair('ver');
    const dreamers = Array.from({ length: 5 }, (_, index) => {
      const radians = (index * 2 * Math.PI) / 5;
      return attachPlayer(world.space, { x: LAIR_AT.x + Math.sin(radians), z: LAIR_AT.z + Math.cos(radians) }, `dreamer-${index}`, { character: TOUGH })
        .entityId;
    });
    world.begin();
    world.until(21);
    expect(
      effectsOf(world.timed, BOSS)
        .at(-1)!
        .effects.map((held) => held.effectId),
    ).toContain('overgrown');
    return { ...world, dreamers };
  }

  it('lifts her Overgrown once a Thornling driven off leaves fewer than three standing', () => {
    const world = overgrownBy21();
    const thornling = entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)[0]!;
    const strikerId = attachPlayer(world.space, { x: thornling.x + 0.7, z: thornling.z }, 'striker', hitting(50)).entityId;
    face(world.space, strikerId, thornling);
    engage(world.space, thornling.id, strikerId);
    world.dice.roll = 0.5;
    world.space.step(0);
    world.dice.roll = 0.9;
    expect(
      payloads(world.watcher.sent, 'condition')
        .filter((condition) => condition.entityId === thornling.id)
        .at(-1)?.condition,
    ).toBe('fallen');
    expect(
      payloads(world.watcher.sent, 'effects')
        .filter((effects) => effects.entityId === BOSS)
        .at(-1)!.effects,
    ).toEqual([]);
  });

  it('loses her Overgrown as she gives her fight up', () => {
    const world = overgrownBy21();
    for (const id of world.dreamers) world.space.handOver(id, false);
    world.until(30);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([]);
  });
});

describe('the Necromancer calling', () => {
  it('calls each minion up clear of the ones called before it', () => {
    const spawn = { ...makeMonsterGround(LAIR_AT, 8), kind: 'necromancer' as const };
    const placing = landsAtCenter(8);
    // Two draws a try: its bearing and how far. The second try lands on the first's point, and the third 2 m west of the Necromancer.
    const rolls = [0.25, 0.5, 0.25, 0.5, 0.75, 0.5];
    let standing = false;
    const { clock, space } = makeClockedSpace(makeWorld([makeSector('Lair', { monsterSpawns: [spawn] })]), OUTDOOR_SPACE_ID, {
      random: { nextUInt32: () => (standing ? Math.floor((rolls.shift() ?? 0.9) * 0x1_0000_0000) : placing.nextUInt32()) },
      wanderRandom: placing,
    });
    clock.ms = 60_000;
    space.step(0);
    standing = true;
    const watcher = recordingOutbox();
    attachPlayer(space, { x: 10, z: 11.5 }, 'alice', { character: TOUGH, outbox: watcher.outbox });
    clock.ms += STEP_MS;
    space.step(STEP_MS / 1000);
    const minions = entities(watcher.sent).filter((entity) => entity.summonedBy === BOSS);
    expect(minions.map(({ x, z }) => [x, z].map((meters) => Math.round(meters * 100) / 100))).toEqual([
      [12, 10],
      [8, 10],
    ]);
  });
});

describe("the Hive Queen in the Queen's Cell", () => {
  const world = loadWorld(loadSectorCache(DEV_SECTORS_DIRECTORY), registryJSON);
  const cell = world.spaces.get('QueensCell')!.sectors[0]!;
  const center = rectCenter(spawnArea(cell, cell.monsterSpawns[0]!));
  const niches = BOSS_MOVES['hive-queen'].call.points.map((offset) => ({ x: center.x + offset.x, z: center.z + offset.z }));

  /**
   * The cell on a clock the test advances in 50 ms steps, with a Fighter standing at each of
   * `standing` as the Queen first spawns, the first of them watching, and the one at `striker` hitting
   * for 2153. Once she stands every roll of the space is `dice.roll`: at 0.9 no strike or swing lands.
   */
  function queensCell(standing: readonly Point[], striker = -1) {
    const dice = { roll: 0.9 };
    const placing = seededRandom(1);
    let spawned = false;
    const { clock, space } = makeClockedSpace(world, 'QueensCell', {
      random: { nextUInt32: () => (spawned ? Math.floor(dice.roll * 0x1_0000_0000) : placing.nextUInt32()) },
    });
    const watcher = recordingOutbox();
    const ids = standing.map(
      (at, index) =>
        attachPlayer(space, at, `dreamer-${index}`, {
          ...(index === striker ? hitting(2153) : { character: TOUGH }),
          spaceId: 'QueensCell',
          ...(index === 0 ? { outbox: watcher.outbox } : {}),
        }).entityId,
    );
    clock.ms = 60_000;
    space.step(0);
    spawned = true;
    /** Steps on through her first call's release, 5 s into her fight. */
    const throughFirstCall = (): void => {
      for (let step = 0; step < 120; step += 1) {
        clock.ms += STEP_MS;
        space.step(STEP_MS / 1000);
      }
    };
    const nurses = () => entities(watcher.sent).filter((entity) => entity.summonedBy === BOSS);
    return { space, dice, ids, watcher, throughFirstCall, nurses };
  }

  /** The niche each nurse left, by its index in `call.points`, or -1 for a nurse that left none of them. */
  function nichesLeft(nurses: readonly Point[]): number[] {
    return nurses.map((nurse) => niches.findIndex((niche) => distance(niche, nurse) < 1e-9));
  }

  /** Five dreamers abreast 0.95 m south of her center, the middle one in her reach. */
  const FIVE = [-1, -0.5, 0, 0.5, 1].map((dx) => ({ x: center.x + dx, z: center.z + 0.95 }));

  /** A dreamer on the cell's center as she first spawns puts her at a free point off it, where niches laid round her would fall outside the cell. */
  it('sends her nurses from niches round its center, wherever in it she rests', () => {
    const { throughFirstCall, nurses, watcher } = queensCell([center]);
    const queen = entities(watcher.sent).find((entity) => entity.id === BOSS)!;
    expect(distance(queen, center)).toBeGreaterThan(1);
    throughFirstCall();
    expect(nurses()).toHaveLength(1);
    for (const nurse of nurses()) {
      expect(rectContains(sectorRect(cell), nurse), nurse.id).toBe(true);
      expect(nichesLeft([nurse]), nurse.id).not.toEqual([-1]);
    }
  });

  // Her niches are set in the cell's walls, most outside her chamber and not clear for a body, which a nurse flying through every body needs none of.
  it('sends three nurses for five dreamers from three of her niches', () => {
    const { throughFirstCall, nurses } = queensCell(FIVE);
    throughFirstCall();
    const left = nichesLeft(nurses());
    expect(left).toHaveLength(3);
    expect(left).not.toContain(-1);
    expect(new Set(left).size).toBe(3);
  });

  it('sends four nurses for five dreamers below half her health, from four of her niches', () => {
    const { space, dice, ids, throughFirstCall, nurses, watcher } = queensCell(FIVE, 2);
    const striker = ids[2]!;
    // Of her 4300 health for five, a swing as her fight begins takes 2153, past half.
    face(space, striker, center);
    engage(space, BOSS, striker);
    dice.roll = 0.5;
    space.step(0);
    dice.roll = 0.9;
    space.handleEngage(false, striker);
    throughFirstCall();
    expect(payloads(watcher.sent, 'bossMoment').map(({ moment }) => moment)).toEqual(['rouse', 'call']);
    const left = nichesLeft(nurses());
    expect(left).toHaveLength(4);
    expect(left).not.toContain(-1);
    expect(new Set(left).size).toBe(4);
  });
});

describe('where a boss rests', () => {
  /** A source whose every draw is 0, which puts a free point drawn at random on its area's north-west corner. */
  const ALWAYS_ZERO = { nextUInt32: () => 0 };

  /** Where the boss of the kind spawns in a chamber reaching 8 m each way round `LAIR_AT`, a dreamer standing at `standing`. */
  function spawnedAt(kind: 'hive-queen' | 'necromancer', standing: Point): Point {
    const spawn = { ...makeMonsterGround(LAIR_AT, 8), kind };
    const { clock, space } = makeClockedSpace(makeWorld([makeSector('Lair', { monsterSpawns: [spawn] })]), OUTDOOR_SPACE_ID, {
      random: ALWAYS_ZERO,
      wanderRandom: ALWAYS_ZERO,
    });
    const watcher = recordingOutbox();
    attachPlayer(space, standing, 'watcher', { outbox: watcher.outbox });
    clock.ms = 60_000;
    space.step(0);
    const boss = entities(watcher.sent).find((entity) => entity.id === BOSS)!;
    return { x: boss.x, z: boss.z };
  }

  it('rests a rotation boss at its chamber center, where its summons fly from round it, and elsewhere only while a body stands there', () => {
    expect(spawnedAt('hive-queen', { x: 19.5, z: 19.5 })).toEqual(LAIR_AT);
    expect(spawnedAt('hive-queen', LAIR_AT)).toEqual({ x: 2, z: 2 });
  });

  it('spawns the Necromancer at a free point of its chamber, as any nightmare', () => {
    expect(spawnedAt('necromancer', { x: 19.5, z: 19.5 })).toEqual({ x: 2, z: 2 });
  });
});
