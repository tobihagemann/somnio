import { describe, expect, it } from 'vitest';
import {
  BOSS_MOVES,
  COMBAT,
  FIRST_CAST,
  OUTDOOR_SPACE_ID,
  SOMNIO_CONSTANTS,
  TELEGRAPHS,
  callPoints,
  distance,
  flungSeconds,
  headingFromVector,
  localizedDialogLine,
  modelToWorld,
  monsterKind,
  parseModelRegistry,
  reachDistance,
  rectCenter,
  rectContains,
  sectorRect,
  spawnArea,
} from '@somnio/core';
import type { Bar, BossKindId, Character, Point } from '@somnio/core';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import type { EffectsMessage, Placement, SomnioMessage, TelegraphMessage } from '@somnio/protocol';
import { DEV_SECTORS_DIRECTORY } from '../src/config.ts';
import { loadSectorCache, loadWorld } from '../src/sectors/sectorCache.ts';
import { seededRandom } from '../src/world/random.ts';
import { CUDGEL, MOONSTONE, WAND, coinsLying, coinsOf, energy, energyOf, engage, face, progression, payloads, walkTo, wearing } from './support/combat.ts';
import { collectMessages, entities, entityMoves, recordingOutbox, serverSays } from './support/frames.ts';
import { attachPlayer, landsAtCenter, makeClockedSpace, makeMonsterGround, makeSector, makeWorld } from './support/sectorFactory.ts';
import type { AttachPlayerOptions } from './support/sectorFactory.ts';

const BOSS = 'monster:1';
const FIRST_SUMMON = 'monster:2';
const LAIR_AT: Point = { x: 10, z: 10 };
const STEP_MS = 50;
const REGISTRY = parseModelRegistry(registryJSON);
/** A Fighter with 150 health, whose every landed cudgel swing takes 23. */
const TOUGH: Partial<Character> = { progression: progression('fighter', { strike: 5, toughening: 5 }), energy: energy({ healthCurrent: 150, healthMax: 150 }) };

/** `TOUGH` at the boss's level, so it counts them whole. */
function peer(kind: BossKindId): Partial<Character> {
  return { ...TOUGH, progression: { ...TOUGH.progression!, level: monsterKind(kind).level } };
}

/** A Fighter whose landed cudgel swing takes `damage`: 8 for the cudgel and 3 for each rank of Strike. */
function hitting(damage: number): AttachPlayerOptions {
  return { character: { ...TOUGH, progression: progression('fighter', { strike: (damage - 8) / 3, toughening: 5 }) }, inventory: wearing(CUDGEL) };
}

/** `hitting` at the boss's level. */
function hittingAsPeer(kind: BossKindId, damage: number): AttachPlayerOptions {
  const { character, inventory } = hitting(damage);
  return { character: { ...character, progression: { ...character!.progression!, level: monsterKind(kind).level } }, inventory: inventory! };
}

/**
 * A boss of the kind standing at `LAIR_AT`, whose chamber reaches 8 m each way, or for Aestas her
 * beach laid round it, on a clock the test advances in 50 ms steps. Once it stands, every roll is `dice.roll`: at 0.9 no strike of a
 * nightmare and no swing of a dreamer lands, and below 0.6 every one does. `begin` steps once,
 * which begins the fight of a boss that notices a dreamer then, and the times `until` runs to are
 * counted from that step. Every frame `watcher` is sent is noted with the time it came.
 */
function lair(kind: BossKindId, placements: Placement[] = []) {
  const beach = kind === 'aestas' ? { x: 0, z: 8, width: 20, depth: 16 } : {};
  const spawn = { ...makeMonsterGround(LAIR_AT, 8), kind, ...beach };
  const placing = landsAtCenter(8);
  const dice = { roll: 0.9 };
  let standing = false;
  const { clock, space } = makeClockedSpace(
    makeWorld([makeSector('Lair', { size: { width: 40, depth: 40 }, monsterSpawns: [spawn], placements })], placements.length > 0 ? REGISTRY : undefined),
    OUTDOOR_SPACE_ID,
    {
      random: { nextUInt32: () => (standing ? Math.floor(dice.roll * 0x1_0000_0000) : placing.nextUInt32()) },
      wanderRandom: placing,
    },
  );
  clock.ms = 60_000;
  space.step(0);
  standing = true;
  const watcher = recordingOutbox();
  attachPlayer(space, { x: 39.5, z: 39.5 }, 'watcher', { outbox: watcher.outbox });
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

/** Where the last frame that moved the entity put it, or `undefined` for one that never moved. */
function lastAt(world: ReturnType<typeof lair>, entityId: string): Point | undefined {
  const move = entityMoves(world.watcher.sent)
    .filter(({ id }) => id === entityId)
    .at(-1);
  return move === undefined ? undefined : { x: move.x, z: move.z };
}

/** Lands one swing of the dreamer at the boss standing at `at`, in its reach and facing it, then lets slot 1 go. */
function swingOnce(world: ReturnType<typeof lair>, entityId: string, at: Point = LAIR_AT): void {
  const { space, dice } = world;
  face(space, entityId, at);
  engage(space, BOSS, entityId);
  const roll = dice.roll;
  dice.roll = 0.5;
  space.step(0);
  dice.roll = roll;
  space.handleEngage(false, entityId);
}

describe('a boss and its party', () => {
  /** In the Queen's reach, south of her and to either side. */
  const BESIDE_QUEEN: Point = { x: 10, z: 10.95 };
  const WEST_OF_HER: Point = { x: 9.2, z: 10.5 };
  /** A swing of the striker takes 1142 of her 3800 for one dreamer, and of her 6650 for two. */
  const HIT = 1142;

  it('leaves each sharer five piles of coins of their own that add up to their share, and changes no purse', () => {
    const world = lair('hive-queen');
    const [striker, mate] = [recordingOutbox(), recordingOutbox()];
    // One swing takes all of her 6650 for two dreamers.
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hittingAsPeer('hive-queen', 6800), outbox: striker.outbox }).entityId;
    const mateId = attachPlayer(world.space, WEST_OF_HER, 'mate', { character: peer('hive-queen'), outbox: mate.outbox }).entityId;
    world.begin();
    swingOnce(world, strikerId);
    const piles = [striker, mate].map(({ sent }) => payloads(sent, 'loot').filter(({ contents }) => contents.kind === 'coins'));
    expect(piles.map((own) => own.length)).toEqual([5, 5]);
    expect(new Set(piles.flat().map(({ lootId }) => lootId)).size).toBe(10);
    expect([striker, mate].map(({ sent }) => coinsLying(sent))).toEqual([75, 75]);
    expect([strikerId, mateId].map((id) => coinsOf(world.space, id))).toEqual([0, 0]);
  });

  /** The Queen's fight begun by a striker of her level alone and struck once, and what they see of her health. */
  function begunAlone() {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hittingAsPeer('hive-queen', HIT), outbox: striker.outbox }).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(1);
    expect(healthShare(striker.sent)).toBe(0.7);
    /** Her share once the striker has hit her again. */
    const shareAfterHit = (at: number): number | undefined => {
      swingOnce(world, strikerId);
      world.until(at);
      return healthShare(striker.sent);
    };
    return { ...world, striker, strikerId, shareAfterHit };
  }

  it('has its health for the dreamers in its chamber as its fight begins, whichever schedule it keeps', () => {
    const shareAfterHit = (kind: BossKindId, dreamers: number, character: Partial<Character>): number | undefined => {
      const world = lair(kind);
      const striker = recordingOutbox();
      const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hittingAsPeer(kind, 3269), outbox: striker.outbox }).entityId;
      for (let index = 1; index < dreamers; index += 1) attachPlayer(world.space, { x: 8 + index, z: 13 }, `dreamer-${index}`, { character });
      world.begin();
      swingOnce(world, strikerId);
      world.until(1);
      return healthShare(striker.sent);
    };
    // 3269 of 3800 and of 9500, and of 10,900 and 27,250.
    expect([1, 3].map((dreamers) => shareAfterHit('hive-queen', dreamers, peer('hive-queen')))).toEqual([0.14, 0.66]);
    expect([1, 3].map((dreamers) => shareAfterHit('necromancer', dreamers, peer('necromancer')))).toEqual([0.7, 0.88]);
    // Two at the first level are far below him, and add nothing.
    expect(shareAfterHit('necromancer', 3, TOUGH)).toBe(0.7);
  });

  it('grows by a dreamer who joins its fight by harming it, keeps its share of health, and stays grown when they leave', () => {
    const { space, until, watcher, striker, shareAfterHit, ...world } = begunAlone();
    const joinerId = attachPlayer(space, WEST_OF_HER, 'joiner', hittingAsPeer('hive-queen', 8)).entityId;
    swingOnce({ ...world, space, until, watcher }, joinerId);
    until(2);
    expect(healthShare(striker.sent)).toBe(0.7);
    space.handOver(joinerId, false);
    // 1142 of 6650, where it would be 0.4 of her 3800.
    expect(shareAfterHit(4)).toBe(0.53);
  });

  it('counts a dreamer once a fight, though they leave and come back', () => {
    const { space, until, watcher, striker, shareAfterHit, ...world } = begunAlone();
    const options = hittingAsPeer('hive-queen', 8);
    const { character: joiner } = attachPlayer(space, WEST_OF_HER, 'joiner', options);
    swingOnce({ ...world, space, until, watcher }, joiner.id);
    until(2);
    space.handOver(joiner.id, false);
    space.attach(joiner, options.inventory!, recordingOutbox().outbox, 0, 'en');
    swingOnce({ ...world, space, until, watcher }, joiner.id);
    until(4);
    expect(healthShare(striker.sent)).toBe(0.7);
    expect(shareAfterHit(6)).toBe(0.53);
  });

  it('does not grow by one who comes into its chamber and only stands there, chased or not', () => {
    const { space, until, shareAfterHit } = begunAlone();
    attachPlayer(space, WEST_OF_HER, 'passer-by', { character: peer('hive-queen') });
    until(2);
    expect(shareAfterHit(4)).toBe(0.4);
  });

  it('grows by one who helps a dreamer who fights it, and not by one who helps a passer-by', () => {
    const shareWithRenewalOn = (helped: 'striker' | 'passer-by'): number | undefined => {
      const { space, until, strikerId, shareAfterHit } = begunAlone();
      const passerById = attachPlayer(space, WEST_OF_HER, 'passer-by', { character: peer('hive-queen') }).entityId;
      const character = { progression: progression('healer', { touch: 2, renewal: 1 }, { level: monsterKind('hive-queen').level }) };
      const healerId = attachPlayer(space, { x: 10, z: 13 }, 'healer', { character, inventory: wearing(MOONSTONE) }).entityId;
      space.handleTarget(helped === 'striker' ? strikerId : passerById, healerId);
      space.handleUseAbility('renewal', healerId);
      until(2);
      return shareAfterHit(4);
    };
    expect([shareWithRenewalOn('striker'), shareWithRenewalOn('passer-by')]).toEqual([0.53, 0.4]);
  });

  it('strikes harder, and its moves too, the more it fights', () => {
    /** What the first of her blows that lands, or of her moves, takes of the one she chases by `seconds`, with every roll `roll`. */
    const taken = (dreamers: number, tag: 'blow' | 'landed', roll: number, seconds: number): number | undefined => {
      const world = lair('hive-queen');
      const { outbox, sent } = recordingOutbox();
      attachPlayer(world.space, BESIDE_QUEEN, 'held', { character: peer('hive-queen'), outbox });
      for (let index = 1; index < dreamers; index += 1)
        attachPlayer(world.space, { x: 3 + index, z: 17 }, `dreamer-${index}`, { character: peer('hive-queen') });
      world.begin();
      world.dice.roll = roll;
      world.until(seconds);
      return payloads(sent, tag).find(({ amount }) => (amount ?? 0) > 0)?.amount;
    };
    expect([1, 2, 3].map((dreamers) => taken(dreamers, 'blow', 0.5, 2.5))).toEqual([6, 12, 18]);
    // Her first Sting, half of 28, and with six tenths of that more for each dreamer after the first.
    expect([1, 3].map((dreamers) => taken(dreamers, 'landed', 0.9, 14.5))).toEqual([14, 31]);
  });

  it('is fed by one nurse with a share of its health for one dreamer', () => {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hittingAsPeer('hive-queen', 2663), outbox: striker.outbox }).entityId;
    attachPlayer(world.space, { x: 3, z: 17 }, 'far-off', { character: peer('hive-queen') });
    world.begin();
    swingOnce(world, strikerId);
    world.until(18);
    const fed = world.timed('leave').filter(({ payload }) => payload.fedId === BOSS).length;
    expect(fed).toBeGreaterThan(0);
    // Of her 6650 for two, 3987 and 304 for each nurse.
    expect(healthShare(striker.sent)).toBe(Math.round(((3987 + 304 * fed) / 6650) * 100) / 100);
  });
});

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

  it('is fed by a nurse that flies straight to her through a body: she heals and grows Gorged, which every viewer is told', () => {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hitting(1142), outbox: striker.outbox }).entityId;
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
    expect(healthShare(striker.sent)).toBe(0.7);
    world.until(17);
    expect(world.timed('leave').filter(({ payload }) => payload.entityId === FIRST_SUMMON)).toEqual([
      { at: expect.closeTo(16.35, 0) as number, payload: { entityId: FIRST_SUMMON, leftGame: false, fedId: BOSS } },
    ]);
    // 2658 and 8% of 3800.
    expect(healthShare(striker.sent)).toBe(0.78);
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
    // 6% of her 3800, taken with no blow.
    expect(healthShare(tank.sent)).toBe(0.94);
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

  it('rouses once at half her health, saying so, and brings one more nurse to each call, from neighboring niches for one dreamer', () => {
    const world = lair('hive-queen');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_QUEEN, 'striker', { ...hitting(1910), outbox: striker.outbox }).entityId;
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
      character: { progression: progression('mystic', { 'dream-bolt': 3 }) },
      inventory: wearing(WAND),
    }).entityId;
    world.space.handleTarget(BOSS, mysticId);
    world.space.handleUseAbility('dream-bolt', mysticId);
    world.begin();
    world.until(6);
    // Her fight began as the bolt landed, her call 3 s into it.
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['call']);
    // The bolt's 20 at its third rank of her 3800.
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

describe('a boss and whoever fights it', () => {
  // Over the chamber's west edge and back in, past where Ver's clearing ends, off the north end of Aestas' beach, and across from where one who chases stands by then.
  it.each([
    ['hive-queen', { x: 1.5, z: 10 }, { x: 2.4, z: 10 }],
    ['ver', { x: 10, z: 24.5 }, { x: 10, z: 17.5 }],
    ['sunmane', { x: 1.5, z: 10 }, { x: 17.6, z: 10 }],
    ['aestas', { x: 2, z: 7.5 }, { x: 2, z: 8.4 }],
    ['necromancer', { x: 1.5, z: 10 }, { x: 17.6, z: 10 }],
  ] as const)('keeps after one who steps out of its chamber and back in beyond its notice: %s', (kind, out, back) => {
    const world = lair(kind);
    const alice = recordingOutbox();
    const aliceId = attachPlayer(world.space, { x: 4.5, z: 10 }, 'alice', { character: TOUGH, outbox: alice.outbox }).entityId;
    const hunted = () => payloads(alice.sent, 'hunters').at(-1)?.monsterIds;
    world.begin();
    world.until(1);
    expect(hunted()).toContain(BOSS);
    walkTo(world, aliceId, out);
    world.space.step(0);
    expect(hunted()).not.toContain(BOSS);
    walkTo(world, aliceId, back);
    expect(distance(back, lastAt(world, BOSS) ?? LAIR_AT)).toBeGreaterThan(monsterKind(kind).aggroRadius);
    world.space.step(0);
    expect(hunted()).toContain(BOSS);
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

  it('chokes by turns: on the dreamer farthest from her, then round herself, each the first time for half its harm and with a second longer to warn', () => {
    const world = lair('ver');
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH }).entityId;
    world.begin();
    const losses: number[][] = [];
    // On the dreamer, round her, and on the dreamer again.
    for (const strikesAt of [11, 33, 54]) {
      world.until(strikesAt - 0.05);
      const before = energyOf(world.space, aliceId);
      world.until(strikesAt);
      const after = energyOf(world.space, aliceId);
      losses.push([before.healthCurrent - after.healthCurrent, before.balanceCurrent - after.balanceCurrent]);
    }
    expect(losses).toEqual([
      [28, 8],
      [28, 8],
      [55, 15],
    ]);
    expect(
      world
        .timed('telegraph')
        .filter(({ payload }) => payload.kind === 'choke')
        .map(({ at, payload: { x, z, totalSeconds } }) => [at, { x, z }, totalSeconds]),
    ).toEqual([
      [6, BESIDE_VER, 5],
      [28, LAIR_AT, 5],
      [50, BESIDE_VER, 4],
    ]);
  });

  it('fells a Shieldbearer who takes a share of its harm to a mate only once, though it then strikes them too, so their gear wears once', () => {
    const world = lair('ver');
    const tank = recordingOutbox();
    // The mate is struck first, so the share of their harm has felled the Shieldbearer before the Choke's own harm reaches them.
    attachPlayer(world.space, BESIDE_VER, 'mate', { character: TOUGH });
    world.begin();
    // She chokes at 11 s, too soon for the Shieldbearer to rest.
    world.until(10.5);
    const tankId = attachPlayer(world.space, { x: 11, z: 10.9 }, 'tank', {
      character: { progression: progression('fighter', { 'stand-between': 2 }, { level: 10, spec: 'fighter-tank' }), energy: energy({ healthCurrent: 5 }) },
      inventory: wearing(CUDGEL),
      outbox: tank.outbox,
    }).entityId;
    world.until(12);
    const told = tank.sent.flatMap((message) => {
      if (message.tag === 'landed') return message.payload.targetId === tankId ? ['harm'] : [];
      return message.tag === 'condition' && message.payload.entityId === tankId ? [message.payload.condition] : [];
    });
    expect(told).toEqual(['harm', 'fallen', 'harm']);
    expect(world.space.snapshotForPlayer(tankId)!.inventory).toEqual(wearing({ ...CUDGEL, wear: 10 }));
    expect(payloads(tank.sent, 'correction')).toHaveLength(1);
  });

  it.each([
    ['fighting', false],
    ['recalled', true],
  ] as const)("does a Shadecaller's Shade %s a quarter of a Choke's harm, since it does not step out", (_label, recalled) => {
    const world = lair('ver');
    const owned = recordingOutbox();
    const ownerId = attachPlayer(world.space, BESIDE_VER, 'alice', {
      character: {
        progression: progression(
          'mystic',
          {},
          { level: 10, spec: 'mystic-summoner', bars: { 'mystic-summoner': ['call-shade', 'recall-shade', undefined, undefined, undefined] } },
        ),
      },
      inventory: wearing(WAND),
      outbox: owned.outbox,
    }).entityId;
    world.space.handleUseAbility('call-shade', ownerId);
    world.begin();
    world.until(2);
    if (recalled) world.space.handleUseAbility('recall-shade', ownerId);
    world.until(11);
    // A quarter of the first Choke's 27.5 on the Shade of 145 a level-10 Vigil Mystic's 121 Health gives.
    expect(
      payloads(owned.sent, 'vitals')
        .filter(({ entityId }) => entityId === `summon:${ownerId}`)
        .map(({ health }) => health),
    ).toEqual([1, 0.95]);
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

  it('holds whoever fights her past her chamber as far as her clearing reaches, so she neither gives up nor leaves them be there', () => {
    const world = lair('ver');
    const told = recordingOutbox();
    const aliceId = attachPlayer(world.space, { x: 10, z: 15 }, 'alice', {
      character: { ...TOUGH, energy: energy({ healthCurrent: 900, healthMax: 900 }) },
      outbox: told.outbox,
    }).entityId;
    // One who only stands by, as near as she would be held at.
    const bystander = recordingOutbox();
    attachPlayer(world.space, { x: 19, z: 10 }, 'bystander', { character: TOUGH, outbox: bystander.outbox });
    world.begin();
    world.until(1);
    // Past the rim of her Bloom, where one who dodges it outward stands.
    walkTo(world, aliceId, { x: 10, z: 22.3 });
    world.until(13);
    expect(payloads(told.sent, 'hunters').at(-1)?.monsterIds).toContain(BOSS);
    expect(world.timed('blowFlung').at(-1)!.at).toBeGreaterThan(5);
    expect(world.timed('telegraph').find(({ payload }) => payload.kind === 'choke')!.payload).toMatchObject({ x: 10, z: 22.3 });
    expect(payloads(bystander.sent, 'hunters')).toEqual([]);
    walkTo(world, aliceId, { x: 10, z: 24.5 });
    world.until(23);
    expect(payloads(told.sent, 'hunters').at(-1)?.monsterIds).toEqual([]);
    // She has given up by the time of her second fling, at 25 s.
    world.until(27);
    expect(world.timed('telegraph').filter(({ payload }) => payload.kind === 'bud')).toHaveLength(1);
  });

  it('is not Spent by a Bloom no one stood in', () => {
    const world = lair('ver');
    attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH });
    world.begin();
    world.until(20);
    expect(world.timed('telegraph').at(-1)).toMatchObject({ at: 15, payload: { kind: 'bloom', totalSeconds: 4.5 } });
    expect(effectsOf(world.timed, BOSS)).toEqual([]);
  });

  it('flings a bud toward the dreamer, which opens as it fills with them in it: soothed, they are healed, a whole flight is Full Bloom, and the Bloom comes 3 s later', () => {
    const world = lair('ver');
    const alice = recordingOutbox();
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', {
      outbox: alice.outbox,
      // A Mystic's Balance comes back slowly enough that hers is still short of full as the bud fills, and her Health too from half.
      character: { ...TOUGH, progression: progression('mystic', { toughening: 5 }), energy: energy({ healthCurrent: 50, balanceCurrent: 0 }) },
    }).entityId;
    world.space.handleTarget(BOSS, aliceId);
    world.begin();
    world.until(3);
    const bud = world.timed('telegraph')[0]!;
    // Thrown 6.85 m, as far as the dice let it, toward her.
    expect(bud).toMatchObject({ at: 3, payload: { kind: 'bud', x: 10, z: expect.closeTo(16.85, 6) as number, seconds: 9, totalSeconds: 9 } });
    world.until(7);
    walkTo(world, aliceId, { x: 10, z: 16.5 });
    world.until(12);
    expect(world.timed('budOutcome')).toEqual([{ at: 12, payload: { id: bud.payload.id, outcome: 'opened' } }]);
    // The bud's two frames, its health and its balance, come last in their step, after the step's recovery.
    const [before, , after] = payloads(alice.sent, 'energy').slice(-3);
    expect([after!.healthCurrent - before!.healthCurrent, after!.balanceCurrent - before!.balanceCurrent]).toEqual([15, 15]);
    // The Choke she was in as it was cast and out of as it struck, then the Full Bloom.
    expect(effectsOf(world.timed, BOSS)).toEqual([
      { at: 11, effects: [{ effectId: 'spent', seconds: 5 }] },
      { at: 12, effects: [{ effectId: 'spent', seconds: 6 }] },
    ]);
    expect(world.timed('bossMoment')).toEqual([{ at: 12, payload: { bossId: BOSS, moment: 'fullBloom' } }]);
    world.until(15);
    // 8% of her 6000, taken with no blow.
    expect(healthShare(alice.sent)).toBe(0.92);
    expect(world.timed('telegraph').map(({ at, payload: { kind, totalSeconds } }) => [at, kind, totalSeconds])).toEqual([
      [3, 'bud', 9],
      [6, 'choke', 5],
      [15, 'bloom', 4.5],
    ]);
  });

  it('bursts a bud no one tends, taking 5% back and raising a Thornling at its point', () => {
    const world = lair('ver');
    const striker = recordingOutbox();
    const strikerId = attachPlayer(world.space, BESIDE_VER, 'striker', { ...hitting(302), outbox: striker.outbox }).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(3);
    const bud = world.timed('telegraph')[0]!.payload;
    world.until(11.95);
    expect(healthShare(striker.sent)).toBe(0.95);
    world.until(12.5);
    expect(world.timed('budOutcome')).toEqual([{ at: 12, payload: { id: bud.id, outcome: 'burst' } }]);
    expect(healthShare(striker.sent)).toBe(1);
    expect(entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)).toMatchObject([{ characterModelId: 'thornling', x: bud.x, z: bud.z }]);
  });

  it('raises no more than 4 Thornlings, and is Overgrown while 3 or more stand', () => {
    const world = lair('ver');
    for (let index = 0; index < 5; index += 1) {
      const radians = (index * 2 * Math.PI) / 5;
      attachPlayer(world.space, { x: LAIR_AT.x + Math.sin(radians), z: LAIR_AT.z + Math.cos(radians) }, `dreamer-${index}`, { character: peer('ver') });
    }
    world.begin();
    world.until(41);
    expect(world.timed('budOutcome').map(({ payload }) => payload.outcome)).toEqual(Array.from({ length: 6 }, () => 'burst'));
    expect(entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)).toHaveLength(4);
    // Laid as the third bud bursts, and held while the fourth stands beside them.
    const overgrown = effectsOf(world.timed, BOSS).filter(({ effects }) => effects.some((held) => held.effectId === 'overgrown'));
    expect(overgrown[0]!.at).toBe(18);
    expect(
      effectsOf(world.timed, BOSS)
        .at(-1)!
        .effects.map((held) => held.effectId),
    ).toContain('overgrown');
  });

  it('flings one more bud below 66% and one more below 33%, each filling 3 s after the one before, the Bloom 3 s after the last', () => {
    const world = lair('ver');
    const strikerId = attachPlayer(world.space, BESIDE_VER, 'striker', hitting(4400)).entityId;
    world.begin();
    swingOnce(world, strikerId);
    world.until(21);
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['rouse', 'rouse']);
    expect(world.timed('telegraph').map(({ at, payload: { kind, totalSeconds } }) => [at, kind, totalSeconds])).toEqual([
      [3, 'bud', 9],
      [3, 'bud', 12],
      [3, 'bud', 15],
      [6, 'choke', 5],
      [21, 'bloom', 4.5],
    ]);
  });
});

describe.each(['ver', 'aestas'] as const)('a flung blow: %s', (kind) => {
  /** 5 m south of her, far out of her reach. */
  const AFAR: Point = { x: 10, z: 15 };
  const FLIGHT_SECONDS = flungSeconds(BOSS_MOVES[kind].flings, distance(LAIR_AT, AFAR));

  /** Her fight with a dreamer at `at` who holds a cudgel and faces her. Her first beat comes at 3 s. */
  function fought(at: Point) {
    const world = lair(kind);
    const alice = recordingOutbox();
    const aliceId = attachPlayer(world.space, at, 'alice', { character: TOUGH, inventory: wearing(CUDGEL), outbox: alice.outbox }).entityId;
    face(world.space, aliceId, LAIR_AT);
    world.begin();
    return { ...world, alice, aliceId };
  }

  it('flies at whom she is after beyond her reach and strikes them as it arrives, for the harm of her strike', () => {
    const world = fought(AFAR);
    world.dice.roll = 0.5;
    world.until(2);
    const flung = world.timed('blowFlung');
    const { at } = flung[0]!;
    expect(flung).toEqual([{ at, payload: { attackerId: BOSS, targetId: world.aliceId, seconds: FLIGHT_SECONDS } }]);
    const [blow, ...rest] = world.timed('blow');
    expect(rest).toEqual([]);
    expect(blow!.payload).toEqual({ attackerId: BOSS, targetId: world.aliceId, hit: true });
    expect(blow!.at - at).toBeGreaterThanOrEqual(FLIGHT_SECONDS - 1e-9);
    expect(blow!.at - at).toBeLessThan(FLIGHT_SECONDS + STEP_MS / 1000);
    expect(payloads(world.alice.sent, 'blow')).toMatchObject([{ hit: true, amount: monsterKind(kind).damage }]);
  });

  it('is parried by one who faces her, as a strike in reach is', () => {
    const world = fought(AFAR);
    world.until(2);
    expect(payloads(world.alice.sent, 'blow')).toEqual([{ attackerId: BOSS, targetId: world.aliceId, hit: false, avoided: 'parry' }]);
  });

  it('is no throw at one in her reach', () => {
    const world = fought({ x: 10, z: 10.9 });
    world.until(2);
    expect(world.timed('blowFlung')).toEqual([]);
    expect(world.timed('blow')).toHaveLength(1);
  });

  it.each([
    ['who left meanwhile', (world: ReturnType<typeof fought>) => void world.space.handOver(world.aliceId, false)],
    [
      'once she is driven off',
      (world: ReturnType<typeof fought>) => {
        const strikerId = attachPlayer(world.space, { x: 10.9, z: 10 }, 'striker', hitting(29_000)).entityId;
        swingOnce(world, strikerId);
      },
    ],
  ])('strikes nobody %s', (_label, ends) => {
    const world = fought(AFAR);
    world.dice.roll = 0.5;
    world.until(0.05);
    expect(world.timed('blowFlung')).toHaveLength(1);
    ends(world);
    world.until(2);
    expect(world.timed('blow').filter(({ payload }) => payload.attackerId === BOSS)).toEqual([]);
  });

  it('strikes nobody who left and came back under the same id meanwhile, but in a blow flung at them since', () => {
    const world = fought(AFAR);
    world.dice.roll = 0.5;
    world.until(0.05);
    expect(world.timed('blowFlung')).toHaveLength(1);
    world.space.handOver(world.aliceId, false);
    attachPlayer(world.space, AFAR, 'alice', { character: { ...TOUGH, id: world.aliceId } });
    world.until(5);
    const [, second] = world.timed('blowFlung');
    expect(world.timed('blow')[0]!.at).toBeGreaterThanOrEqual(second!.at + FLIGHT_SECONDS - 1e-9);
  });

  it('strikes nobody who is unseen by then', () => {
    const world = lair(kind);
    const mystic: Partial<Character> = { ...TOUGH, progression: progression('mystic', { veil: 1 }) };
    const { entityId } = attachPlayer(world.space, AFAR, 'mystic', { character: mystic, inventory: wearing(WAND) });
    world.begin();
    world.dice.roll = 0.5;
    world.until(0.05);
    expect(world.timed('blowFlung')).toHaveLength(1);
    world.space.handleUseAbility('veil', entityId);
    world.until(2);
    expect(effectsOf(world.timed, entityId).at(-1)!.effects).toHaveLength(1);
    expect(world.timed('blow')).toEqual([]);
  });
});

describe("Ver's thorn in flight", () => {
  it('strikes nobody who has fallen by then', () => {
    const struck: string[] = [];
    let fellBefore = 0;
    // One who stands still falls to one of her moves or to a Thornling, by their health, and to some of them a thorn is on its way.
    for (let health = 60; health <= 220; health += 5) {
      const world = lair('ver');
      const stands = { ...TOUGH, energy: energy({ healthCurrent: health, healthMax: 400 }) };
      const { entityId } = attachPlayer(world.space, { x: 10, z: 13 }, 'alice', { character: stands });
      world.begin();
      world.dice.roll = 0.5;
      world.until(21);
      const fell = world.timed('condition').find(({ payload }) => payload.entityId === entityId && payload.condition === 'fallen');
      if (fell === undefined || !world.timed('blowFlung').some(({ at, payload }) => at < fell.at && at + payload.seconds > fell.at + STEP_MS / 1000)) continue;
      fellBefore += 1;
      for (const { at, payload } of world.timed('blow')) if (payload.targetId === entityId && at > fell.at) struck.push(`${health} health: at ${at}`);
    }
    expect(fellBefore).toBeGreaterThan(0);
    expect(struck).toEqual([]);
  });

  /** Ver after a Shade that drew her and then left her reach for a Thornling of hers, on the step she flings at it. */
  function flungAtShade() {
    const world = lair('ver');
    const bar: Bar = ['call-shade', 'recall-shade', undefined, undefined, undefined];
    const casterId = attachPlayer(world.space, { x: 10, z: 15 }, 'caller', {
      character: {
        progression: progression('mystic', {}, { level: 12, spec: 'mystic-summoner', bars: { 'mystic-summoner': bar } }),
        energy: energy({ healthCurrent: 9000, healthMax: 9000 }),
      },
      inventory: wearing(WAND),
    }).entityId;
    const shadeId = `summon:${casterId}`;
    world.space.handleTarget(BOSS, casterId);
    world.space.handleUseAbility('call-shade', casterId);
    world.begin();
    // Her first bud has burst by then, and the Shade's strikes land from then on.
    world.until(12.2);
    world.dice.roll = 0.5;
    world.until(14);
    world.dice.roll = 0.9;
    world.space.handleTarget(FIRST_SUMMON, casterId);
    const flungAt = () => world.timed('blowFlung').find(({ payload }) => payload.targetId === shadeId);
    for (let at = 14; flungAt() === undefined && at < 30; at += STEP_MS / 1000) world.until(at);
    const { at, payload } = flungAt()!;
    const blows = () => world.timed('blow').filter((blow) => blow.payload.attackerId === BOSS && blow.payload.targetId === shadeId && blow.at > at);
    return { ...world, casterId, blows, landsAt: at + payload.seconds };
  }

  it('strikes the Shade it was flung at, and none recalled meanwhile', () => {
    const struck = flungAtShade();
    struck.until(struck.landsAt + 0.1);
    expect(struck.blows()).toHaveLength(1);
    const recalled = flungAtShade();
    recalled.space.handleUseAbility('recall-shade', recalled.casterId);
    recalled.until(recalled.landsAt + 0.1);
    expect(recalled.blows()).toEqual([]);
  });
});

describe('Aestas after a Shadecaller out of her reach', () => {
  it('strikes at their Shade while it stands in her reach, and flings at them once it is recalled', () => {
    const world = lair('aestas');
    const casterId = attachPlayer(world.space, { x: 10, z: 15 }, 'alice', {
      character: {
        progression: progression(
          'mystic',
          {},
          { level: 12, spec: 'mystic-summoner', bars: { 'mystic-summoner': ['call-shade', 'recall-shade', undefined, undefined, undefined] } },
        ),
      },
      inventory: wearing(WAND),
    }).entityId;
    const shadeId = `summon:${casterId}`;
    world.space.handleTarget(BOSS, casterId);
    world.space.handleUseAbility('call-shade', casterId);
    world.space.handleEngage(true, casterId);
    world.begin();
    // Their Shade has run up to her by then.
    world.until(2.9);
    const struck = world.timed('blow').filter(({ payload }) => payload.attackerId === BOSS);
    expect(struck.at(-1)?.payload.targetId).toBe(shadeId);
    const flung = world.timed('blowFlung').length;
    world.space.handleUseAbility('recall-shade', casterId);
    world.until(16);
    expect(world.timed('blowFlung').length).toBeGreaterThan(flung);
    expect(world.timed('blowFlung').at(-1)!.payload.targetId).toBe(casterId);
  });
});

describe('Ver, flinging and tending', () => {
  /** In Ver's reach, south of her. */
  const BESIDE_VER: Point = { x: 10, z: 10.9 };
  const HEALER: Partial<Character> = { ...TOUGH, progression: progression('healer', {}, { level: monsterKind('ver').level }) };

  it('flings at a tender before a Fighter, and a further bud toward each 40° beside the one before', () => {
    const world = lair('ver');
    // 6803 of her 9900 for two dreamers, below 33%: two more buds, four in all.
    const fighterId = attachPlayer(world.space, BESIDE_VER, 'fighter', hittingAsPeer('ver', 6803)).entityId;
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

  it("drives her off by a bud's soothing alone, crediting its tender, who shares her though they never struck her", async () => {
    const world = lair('ver');
    // 9500 of her 9900 for two dreamers leaves 400, less than a bud's soothing of 480, 8% of her health for one.
    const fighter = attachPlayer(world.space, BESIDE_VER, 'fighter', hittingAsPeer('ver', 9500));
    // In her chamber beyond her notice, inside the bud flung toward them 6.85 m from her.
    const healer = attachPlayer(world.space, { x: 10, z: 17.5 }, 'healer', { character: HEALER });
    world.begin();
    swingOnce(world, fighter.entityId);
    world.until(15);
    expect(world.timed('budOutcome').map(({ at, payload }) => [at, payload.outcome])).toEqual([[12, 'opened']]);
    // Her bounty of 300, shared by the two.
    expect([coinsLying(await collectMessages(fighter.outbox)), coinsLying(await collectMessages(healer.outbox))]).toEqual([150, 150]);
  });

  it('is harmed from past the edge of her chamber by one she still fights there', () => {
    const world = lair('ver');
    const mystic: Partial<Character> = { ...TOUGH, progression: progression('mystic', { 'dream-bolt': 1 }) };
    const { entityId } = attachPlayer(world.space, { x: 10, z: 15 }, 'mystic', { character: mystic, inventory: wearing(WAND) });
    world.begin();
    world.until(1);
    walkTo(world, entityId, { x: 10, z: 18.6 });
    world.space.handleTarget(BOSS, entityId);
    world.space.handleUseAbility('dream-bolt', entityId);
    world.until(3);
    const bolts = world.timed('ability').filter(({ payload }) => payload.abilityId === 'dream-bolt');
    expect(bolts.map(({ payload }) => payload.evaded === true)).toEqual([false]);
  });

  it('raises her Thornlings into the fight, each after the nearest of those she fights, wherever in her chamber they stand', () => {
    const world = lair('ver');
    const told = { fighter: recordingOutbox(), near: recordingOutbox(), bystander: recordingOutbox() };
    // The two who fight her stand on her north and her west side, the bud flung at the first landing 6.85 m north of her.
    const fighterId = attachPlayer(world.space, { x: 10, z: 9.1 }, 'fighter', { ...hittingAsPeer('ver', 11), outbox: told.fighter.outbox }).entityId;
    const nearId = attachPlayer(world.space, { x: 9.1, z: 10 }, 'near', { ...hittingAsPeer('ver', 11), outbox: told.near.outbox }).entityId;
    // One who only stands by, beyond her notice and a Thornling's own.
    attachPlayer(world.space, { x: 17.5, z: 10 }, 'bystander', { character: peer('ver'), outbox: told.bystander.outbox });
    world.begin();
    swingOnce(world, fighterId);
    swingOnce(world, nearId);
    world.until(12.5);
    const thornling = entities(world.watcher.sent).find((entity) => entity.summonedBy === BOSS)!;
    const nearer = distance(thornling, { x: 10, z: 9.1 }) < distance(thornling, { x: 9.1, z: 10 }) ? told.fighter : told.near;
    expect(distance(thornling, { x: 10, z: 9.1 })).toBeGreaterThan(monsterKind('thornling').aggroRadius);
    expect(payloads(nearer.sent, 'hunters').at(-1)?.monsterIds).toContain(thornling.id);
    for (const other of Object.values(told).filter((each) => each !== nearer))
      expect(payloads(other.sent, 'hunters').flatMap(({ monsterIds }) => monsterIds)).not.toContain(thornling.id);
    world.until(16);
    expect(world.timed('blow').map(({ payload }) => payload.attackerId)).toContain(thornling.id);
  });

  it('waits for her buds in flight before giving her fight up', () => {
    const world = lair('ver');
    const aliceId = attachPlayer(world.space, BESIDE_VER, 'alice', { character: TOUGH }).entityId;
    world.begin();
    world.until(4);
    world.space.handOver(aliceId, false);
    world.until(20);
    // The bud flung at 3 s bursts as it fills at 12 s, and its Thornling crumbles as she gives up then.
    expect(world.timed('budOutcome').map(({ at, payload }) => [at, payload.outcome])).toEqual([[12, 'burst']]);
    const thornling = entities(world.watcher.sent).find((entity) => entity.summonedBy === BOSS)!;
    expect(world.timed('leave').filter(({ payload }) => payload.entityId === thornling.id)).toEqual([
      { at: 12, payload: { entityId: thornling.id, leftGame: false, crumbled: true } },
    ]);
  });

  /** Five dreamers round her, whose three buds of her first flight all burst by 18 s, raising three Thornlings. */
  function overgrownBy18(): ReturnType<typeof lair> & { dreamers: string[] } {
    const world = lair('ver');
    const dreamers = Array.from({ length: 5 }, (_, index) => {
      const radians = (index * 2 * Math.PI) / 5;
      return attachPlayer(world.space, { x: LAIR_AT.x + Math.sin(radians), z: LAIR_AT.z + Math.cos(radians) }, `dreamer-${index}`, { character: peer('ver') })
        .entityId;
    });
    world.begin();
    world.until(18);
    expect(
      effectsOf(world.timed, BOSS)
        .at(-1)!
        .effects.map((held) => held.effectId),
    ).toContain('overgrown');
    return { ...world, dreamers };
  }

  it('lifts her Overgrown once a Thornling driven off leaves fewer than three standing', () => {
    const world = overgrownBy18();
    const { id } = entities(world.watcher.sent).filter((entity) => entity.summonedBy === BOSS)[0]!;
    const thornling = { id, ...lastAt(world, id)! };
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
    const world = overgrownBy18();
    for (const id of world.dreamers) world.space.handOver(id, false);
    world.until(30);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([]);
  });
});

describe('the Sunmane', () => {
  const MOVES = BOSS_MOVES.sunmane;
  const { charge } = TELEGRAPHS;
  const pillar = (id: string, x: number, z: number): Placement => ({ id, modelId: MOVES.charge.rocks.whole, x, z, yaw: 0, elevation: 0 });
  /** Four pillars, the one in the east on his line to a dreamer beyond it. */
  const PILLARS = [pillar('east', 14, 10), pillar('north', 10, 4), pillar('west', 4, 10), pillar('south', 10, 16)];
  /** When he starts to run his first charge: cast 3 s in, its warning a second longer the first time. */
  const FIRST_RUN = 3 + charge.seconds + FIRST_CAST.extraSeconds;
  /** His full health in a fight against one dreamer, which the shares are of. */
  const HEALTH = monsterKind('sunmane').health;

  /** A dreamer in his reach, off to the `side` away from his line, whom he fights where he rests rather than going after the one farther off. */
  const bait = (world: ReturnType<typeof lair>, side: 'west' | 'south'): string =>
    attachPlayer(world.space, side === 'west' ? { x: 9.1, z: 10 } : { x: 10, z: 10.9 }, 'bait', { character: TOUGH }).entityId;

  /** Where he stood as the last frame of `until` said, or at rest. */
  const bossAt = (world: ReturnType<typeof lair>): Point => lastAt(world, BOSS) ?? LAIR_AT;

  /** One report of a step the dreamer takes at once, with the time it took left out. */
  const step = (world: ReturnType<typeof lair>, id: string, to: Point): void =>
    world.space.handleMove({ ...to, facing: 0, gait: 'jog', placementRevision: 0 }, id);

  it('charges at the dreamer farthest from him and roars 11 s later, every 24 s, each a second longer the first time, and chases between', () => {
    const world = lair('sunmane');
    attachPlayer(world.space, { x: 10, z: 12 }, 'near', { character: TOUGH });
    attachPlayer(world.space, { x: 10, z: 4.5 }, 'far', { character: TOUGH });
    world.begin();
    world.until(28);
    expect(world.timed('telegraph').map(({ at, payload: { kind, seconds, totalSeconds } }) => [at, kind, seconds, totalSeconds])).toEqual([
      [3, 'charge', 3.5, 3.5],
      [14, 'roar', 5.5, 5.5],
      [27, 'charge', 2.5, 2.5],
    ]);
    const cast = world.timed('telegraph')[0]!.payload;
    // He followed the nearer of them, and laid the line past them both at the farther.
    expect(cast.z).toBeGreaterThan(LAIR_AT.z);
    expect(cast.heading).toBeCloseTo(headingFromVector(10 - cast.x, 4.5 - cast.z));
  });

  it('strikes a dreamer in his line as he reaches them, not as he sets off, and tastes blood', () => {
    const world = lair('sunmane');
    const { outbox, sent } = recordingOutbox();
    attachPlayer(world.space, { x: 10, z: 3.5 }, 'alice', { character: TOUGH, outbox });
    bait(world, 'south');
    world.begin();
    const reaches = FIRST_RUN + (LAIR_AT.z - 3.5 - charge.runs.frontMeters - SOMNIO_CONSTANTS.playerRadius) / charge.runs.metersPerSecond;
    const harmed = (): number => payloads(sent, 'landed').filter(({ kind }) => kind === 'harm').length;
    world.until(Math.floor(reaches * 20 - 1) / 20);
    expect(harmed()).toBe(0);
    world.until(Math.ceil(reaches * 20 + 1) / 20);
    expect(harmed()).toBe(1);
    world.until(FIRST_RUN + 2);
    expect(effectsOf(world.timed, BOSS).map(({ effects }) => effects)).toEqual([[{ effectId: 'blood-1' }]]);
    expect(world.timed('bossMoment')).toEqual([]);
  });

  it('strikes a dreamer in his line though one late step carries him past them', () => {
    const world = lair('sunmane');
    const { outbox, sent } = recordingOutbox();
    attachPlayer(world.space, { x: 10, z: LAIR_AT.z - 1.7 }, 'alice', { character: TOUGH, outbox });
    bait(world, 'south');
    world.begin();
    world.until(FIRST_RUN);
    world.clock.ms += 400;
    world.space.step(0.4);
    world.until(FIRST_RUN + 2);
    expect(payloads(sent, 'landed').filter(({ kind }) => kind === 'harm')).toHaveLength(1);
  });

  it('spares whoever steps in behind him as he runs, and walks back to where he rests, striking no one, when he meets nothing', () => {
    const world = lair('sunmane');
    const id = attachPlayer(world.space, { x: 10, z: 3.5 }, 'alice', { character: TOUGH }).entityId;
    bait(world, 'south');
    // Beside his line, and into it once he is past.
    const behind = attachPlayer(world.space, { x: 11.5, z: 9.5 }, 'behind', { character: TOUGH }).entityId;
    world.begin();
    world.until(5);
    step(world, id, { x: 11.5, z: 3.5 });
    world.until(FIRST_RUN + 0.35);
    step(world, behind, { x: 11, z: 9.5 });
    world.dice.roll = 0.5;
    world.until(FIRST_RUN + 1.1);
    // To the chamber's north edge, 8 m off, where his front may come no farther.
    const ended = bossAt(world);
    expect(LAIR_AT.z - ended.z).toBeCloseTo(world.timed('telegraph')[0]!.payload.reach! - charge.runs.frontMeters, 1);
    world.until(FIRST_RUN + 5);
    expect([id, behind].map((entityId) => energyOf(world.space, entityId).healthCurrent >= 150)).toEqual([true, true]);
    expect(distance(bossAt(world), LAIR_AT)).toBeLessThan(distance(ended, LAIR_AT) - 3);
    expect(world.timed('effects').filter(({ payload }) => payload.entityId === BOSS)).toEqual([]);
  });

  it('runs into a rock on his line: he loses 7%, lies open for 6 s doing nothing, and the rock cracks', () => {
    const world = lair('sunmane', PILLARS);
    const { outbox, sent } = recordingOutbox();
    // Behind the pillar in the east, where his line never reaches them.
    const id = attachPlayer(world.space, { x: 16, z: 10 }, 'alice', { character: TOUGH, outbox }).entityId;
    const baitId = bait(world, 'west');
    world.space.handleTarget(BOSS, id);
    world.begin();
    world.until(FIRST_RUN);
    const cast = world.timed('telegraph')[0]!.payload;
    world.until(FIRST_RUN + 1);
    const [crash] = world.timed('bossMoment');
    expect(crash!.payload).toEqual({ bossId: BOSS, moment: 'crash' });
    expect(crash!.at - FIRST_RUN).toBeCloseTo((cast.reach! - charge.runs.frontMeters) / charge.runs.metersPerSecond, 1);
    // His front stands at the pillar's face, 0.6 m from its middle.
    expect(cast.x + cast.reach!).toBeCloseTo(14 - 0.6, 1);
    expect(healthShare(sent)).toBe(0.93);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([{ effectId: 'spent', seconds: 6 }]);
    expect(world.timed('placements').map(({ payload }) => payload)).toEqual([
      { sector: 'Lair', placements: [{ ...PILLARS[0], modelId: MOVES.charge.rocks.cracked }] },
    ]);
    const lies = bossAt(world);
    step(world, baitId, { x: 9.1, z: 10.5 });
    world.dice.roll = 0.5;
    world.until(crash!.at + 5.9);
    expect(bossAt(world)).toEqual(lies);
    expect(world.timed('blow').filter(({ at }) => at > crash!.at)).toEqual([]);
  });

  it('tastes blood for each dreamer his roar catches', () => {
    const world = lair('sunmane');
    const ids = [bait(world, 'south'), attachPlayer(world.space, { x: 13, z: 8 }, 'other', { character: TOUGH }).entityId];
    world.begin();
    // Out of his charge's line, laid at the one farther off, and back.
    world.until(4);
    step(world, ids[1]!, { x: 11.5, z: 6.5 });
    world.until(FIRST_RUN + 1.5);
    expect(effectsOf(world.timed, BOSS)).toEqual([]);
    world.until(14 + 5.5);
    expect(ids.map((id) => energyOf(world.space, id).healthCurrent < 150)).toEqual([true, true]);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([{ effectId: 'blood-2' }]);
  });

  it('lies open where he stands once his roar catches no one who stood in it', () => {
    const world = lair('sunmane');
    const id = bait(world, 'south');
    world.begin();
    world.until(4);
    // Off his first charge's line, then out of his roar, to where he would follow.
    step(world, id, { x: 11.5, z: 10.9 });
    world.until(14.2);
    const at = bossAt(world);
    walkTo(world, id, { x: at.x > 10 ? at.x - 6.5 : at.x + 6.5, z: at.z });
    world.until(19.6);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([{ effectId: 'spent', seconds: 5 }]);
    world.until(24);
    expect(bossAt(world)).toEqual(at);
    world.until(26);
    expect(bossAt(world)).not.toEqual(at);
  });

  /** The fight taken to his second half by a swing for half his health, by default once his first charge has cracked the pillar in the east. */
  function belowHalf(swingsAt = 8) {
    const world = lair('sunmane', PILLARS);
    const lurer = attachPlayer(world.space, { x: 16, z: 10 }, 'lurer', { character: TOUGH }).entityId;
    const baitId = bait(world, 'west');
    world.begin();
    world.until(swingsAt);
    const { x, z } = bossAt(world);
    const striker = attachPlayer(world.space, { x, z: z + 0.95 }, 'striker', hitting(8 + 3 * Math.ceil(HEALTH / 5))).entityId;
    swingOnce(world, striker, { x, z });
    world.until(swingsAt + 0.2);
    return { world, all: [lurer, baitId, striker] };
  }

  it('brings two of the pillars down below half, the cracked one first, falling away from him, and roars with less warning', () => {
    const { world } = belowHalf();
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['crash', 'rouse']);
    const fallen = world.timed('placements').at(-1)!.payload.placements;
    expect(fallen.map(({ id, modelId }) => [id, modelId])).toEqual([
      ['east', MOVES.charge.rocks.down],
      ['north', MOVES.charge.rocks.down],
    ]);
    // Its stump stands where the pillar did, its shaft lying east, along the model's own x.
    const at = modelToWorld(fallen[0]!, MOVES.charge.rocks.stump);
    expect([at.x, at.z]).toEqual([expect.closeTo(14, 6) as number, expect.closeTo(10, 6) as number]);
    expect(Math.cos((fallen[0]!.yaw * Math.PI) / 180)).toBeCloseTo(1, 1);
    world.until(20);
    // Its first cast's extra second comes on top.
    expect(world.timed('telegraph').at(-1)!.payload).toMatchObject({ kind: 'roar', totalSeconds: 3.4 + FIRST_CAST.extraSeconds });
  });

  it('enters his second half only once a charge under way has run its line, to the rock it was laid to', () => {
    const { world, all } = belowHalf(5);
    // Off his line, where they stood to swing.
    world.space.handOver(all[2]!, false);
    expect(world.timed('bossMoment')).toEqual([]);
    world.until(FIRST_RUN + 1);
    expect(world.timed('bossMoment').map(({ payload }) => payload.moment)).toEqual(['crash', 'rouse']);
  });

  it('runs straight over the ground a pillar stood on at one who stands beyond it', () => {
    const { world, all } = belowHalf();
    const [lurer, ...others] = all;
    for (const id of others) world.space.handOver(id, false);
    const from = bossAt(world);
    expect(from.x).toBeLessThan(14);
    world.until(26);
    const to = world.space.positionOf(lurer!)!;
    expect(distance(bossAt(world), to)).toBeLessThanOrEqual(reachDistance(monsterKind('sunmane').radius));
    // How far he ever stood off the line to them.
    const off = entityMoves(world.watcher.sent).flatMap(({ id, x, z }) =>
      id === BOSS && x > from.x ? [Math.abs((to.x - from.x) * (z - from.z) - (to.z - from.z) * (x - from.x)) / distance(from, to)] : [],
    );
    expect(Math.max(...off)).toBeLessThan(0.05);
  });

  it('opens the ground a pillar stood on, and shows a dreamer who joins later the pillars as they lie', () => {
    const { world, all } = belowHalf();
    step(world, all[0]!, { x: 14, z: 10 });
    expect(world.space.positionOf(all[0]!)).toEqual({ x: 14, z: 10 });
    const late = recordingOutbox();
    attachPlayer(world.space, { x: 3, z: 17 }, 'late', { outbox: late.outbox });
    const [lairView] = payloads(late.sent, 'sector').filter(({ sector }) => sector.name === 'Lair');
    expect(lairView!.sector.placements.map(({ id, modelId }) => [id, modelId.replace('rest-pillar', '')])).toEqual([
      ['east', '-down'],
      ['north', '-down'],
      ['west', ''],
      ['south', ''],
    ]);
  });

  /** The pillars that stood up again, in the order they did, after the crash and the fall changed them. */
  const stoodUp = (world: ReturnType<typeof lair>): Placement[] =>
    world
      .timed('placements')
      .slice(2)
      .flatMap(({ payload }) => payload.placements);

  it('stands the pillars up whole as he walks home, so a fight that begins as he gets there finds them standing', () => {
    const { world, all } = belowHalf();
    for (const id of all) world.space.handOver(id, false);
    const begun = world.timed('notice').length;
    world.until(8.2 + MOVES.giveUpSeconds + 1);
    attachPlayer(world.space, { x: 10, z: 12 }, 'next', { character: TOUGH });
    world.until(40);
    expect(world.timed('notice')).toHaveLength(begun + 1);
    // He lay beside the one in the east, which waits until he is off it.
    expect(stoodUp(world)).toEqual([PILLARS[1], PILLARS[0]]);
    expect(world.timed('placements').at(-1)!.at).toBeLessThan(world.timed('notice').at(-1)!.at);
  });

  it('stands the pillars up whole for whoever waits as he comes back, once driven off', () => {
    const { world, all } = belowHalf();
    world.until(12);
    swingOnce(world, all[2]!, bossAt(world));
    world.until(12.2);
    expect(world.timed('condition').map(({ payload }) => payload)).toContainEqual({ entityId: BOSS, condition: 'fallen' });
    for (const id of [all[0]!, all[2]!]) world.space.handOver(id, false);
    world.clock.ms += monsterKind('sunmane').respawnSeconds * 1000;
    world.until((world.clock.ms - 60_000) / 1000 + 1);
    expect(stoodUp(world)).toEqual([PILLARS[0], PILLARS[1]]);
  });

  it('makes no home of the place of a pillar that lies, which stands again once his own place is left', () => {
    const { world, all } = belowHalf();
    world.until(12);
    swingOnce(world, all[2]!, bossAt(world));
    world.until(12.2);
    for (const id of all) world.space.handOver(id, false);
    const { entityId } = attachPlayer(world.space, LAIR_AT, 'inHisPlace', { character: TOUGH });
    // Centimeters into his chamber: where the pillar in the north stood, and then clear ground between it and the west.
    const rolls = [800, 200, 500, 500];
    Object.defineProperty(world.dice, 'roll', { get: () => ((rolls.shift() ?? 0) + 0.5) / 0x1_0000_0000 });
    world.clock.ms += monsterKind('sunmane').respawnSeconds * 1000;
    world.until((world.clock.ms - 60_000) / 1000 + STEP_MS / 1000);
    expect(entities(world.watcher.sent).at(-1)).toMatchObject({ id: 'monster:2', x: 7, z: 7 });
    world.space.handOver(entityId, false);
    world.until((world.clock.ms - 60_000) / 1000 + 40);
    expect(new Set(stoodUp(world))).toEqual(new Set([PILLARS[0], PILLARS[1]]));
  });

  it('stands the pillars up whole once he gives up, each only while no one is near it', () => {
    const { world, all } = belowHalf();
    for (const id of all) world.space.handOver(id, false);
    // Outside his chamber, with the pillar in the east still beside them.
    const id = attachPlayer(world.space, { x: 18.5, z: 10 }, 'outside').entityId;
    walkTo(world, id, { x: 15.9, z: 10 });
    world.until(9);
    walkTo(world, id, { x: 18.2, z: 10 });
    expect(stoodUp(world)).toEqual([]);
    world.until(40);
    expect(stoodUp(world)).toEqual([PILLARS[1], PILLARS[0]]);
  });

  it('stands no pillar up through a Shade, though its owner stands clear of it', () => {
    const { world, all } = belowHalf();
    for (const id of all) world.space.handOver(id, false);
    const owned = recordingOutbox();
    // North of his chamber, 2.1 m from the pillar there, the Shade behind them 0.9 m from it.
    const { entityId: id } = attachPlayer(world.space, { x: 10, z: 1.9 }, 'owner', {
      character: {
        progression: progression(
          'mystic',
          {},
          { level: 10, spec: 'mystic-summoner', bars: { 'mystic-summoner': ['call-shade', undefined, undefined, undefined, undefined] } },
        ),
      },
      inventory: wearing(WAND),
      outbox: owned.outbox,
    });
    face(world.space, id, { x: 10, z: 0 });
    world.space.handleUseAbility('call-shade', id);
    const [shade] = entities(owned.sent).filter(({ kind }) => kind === 'summon');
    expect(distance(shade!, PILLARS[1]!)).toBeCloseTo(0.9);
    world.until(40);
    expect(stoodUp(world)).toEqual([PILLARS[0]]);
    walkTo(world, id, { x: 15, z: 1.5 });
    world.until(45);
    expect(stoodUp(world)).toEqual([PILLARS[0], PILLARS[1]]);
  });

  it('sends a dreamer who comes in on his warning the line as it lies, and one who comes in on his run the same with nothing left of it', () => {
    const world = lair('sunmane', PILLARS);
    attachPlayer(world.space, { x: 16, z: 10 }, 'alice', { character: TOUGH });
    bait(world, 'west');
    const joining = (name: string) => {
      const { outbox, sent } = recordingOutbox();
      attachPlayer(world.space, { x: 3, z: 17 }, name, { outbox });
      return payloads(sent, 'telegraph');
    };
    world.begin();
    world.until(4);
    const cast = world.timed('telegraph')[0]!.payload;
    expect(joining('late')).toEqual([{ ...cast, seconds: 2.5 }]);
    world.until(FIRST_RUN + 0.1);
    expect(joining('later')).toEqual([{ ...cast, seconds: 0 }]);
  });
});

describe('Aestas', () => {
  const MOVES = BOSS_MOVES.aestas;
  const { tide } = MOVES;
  const { wave, pull, noon } = TELEGRAPHS;
  const HEALTH = monsterKind('aestas').health;
  /** When her first wave starts to roll: cast 3 s in, its warning a second longer the first time. */
  const FIRST_WAVE = 3 + wave.seconds + FIRST_CAST.extraSeconds;
  /**
   * Beside her, in lane 2, the middle one. The test's rolls flood it with lanes 0 and 3, and leave lanes 1
   * and 4 dry.
   */
  const BESIDE: Point = { x: 10, z: 11.2 };
  const IN_LANE_1: Point = { x: 7, z: 11.2 };
  const DRY = [1, 4];

  const alone = (world: ReturnType<typeof lair>, at: Point = BESIDE, options: AttachPlayerOptions = { character: TOUGH }) => {
    const { outbox, sent } = recordingOutbox();
    const { entityId: id } = attachPlayer(world.space, at, 'alice', { ...options, outbox });
    world.space.handleTarget(BOSS, id);
    const harms = (): number[] =>
      payloads(sent, 'landed')
        .filter(({ kind, targetId }) => kind === 'harm' && targetId === id)
        .map(({ amount }) => amount);
    /** One report of a step they take at once, with the time it took left out. */
    const step = (to: Point): void => world.space.handleMove({ ...to, facing: 0, gait: 'jog', placementRevision: 0 }, id);
    return { id, sent, harms, step };
  };
  const casts = (world: ReturnType<typeof lair>) => world.timed('telegraph').map(({ at, payload }) => ({ at, ...payload }));
  const tides = (world: ReturnType<typeof lair>) => world.timed('tide').map(({ at, payload: { meters, to } }) => ({ at, meters, to }));

  it('stands on her spot with the sea at the end of the beach, and casts her wave, her pull, and High Noon every 36 s, each a second longer the first time', () => {
    const world = lair('aestas');
    // In a lane that stays dry, 5 m from her.
    alone(world, { x: 5, z: 10 });
    expect(entities(world.watcher.sent).find(({ id }) => id === BOSS)).toMatchObject(LAIR_AT);
    expect(world.timed('tide').map(({ payload }) => payload)).toEqual([{ sector: 'Lair', ...LAIR_AT, meters: 16, to: 16 }]);
    world.begin();
    world.until(50);
    // The first has fallen by then, having stepped out of nothing.
    attachPlayer(world.space, { x: 5, z: 11 }, 'bob', { character: TOUGH });
    world.until(96);
    expect(casts(world).map(({ at, kind, totalSeconds }) => [at, kind, totalSeconds])).toEqual([
      [3, 'wave', 5.2],
      [12, 'pull', 4],
      [23, 'noon', 4.6],
      [39, 'wave', 4.2],
      [48, 'pull', 3],
      // Round herself, so a first cast of its own.
      [59, 'noon', 4.6],
      [75, 'wave', 4.2],
      [84, 'pull', 3],
      [95, 'noon', 3.6],
    ]);
  });

  it('rolls her wave up all but two lanes, one of them never the dreamer’s, strikes them as the water reaches them, and is fed once, the sea keeping a meter of sand', () => {
    const world = lair('aestas');
    const { id, harms } = alone(world);
    swingOnce(world, id);
    world.begin();
    world.until(FIRST_WAVE);
    expect(casts(world)[0]).toMatchObject({ ...LAIR_AT, lanes: [0, 2, 3], reach: 16 });
    // They stand 3.2 m down the beach, and the water comes from its end.
    const reached = FIRST_WAVE + (16 - 3.2) / wave.rolls.metersPerSecond;
    world.until(reached - 0.1);
    expect(harms()).toEqual([]);
    world.until(reached + 0.1);
    expect(harms()).toEqual([Math.round(wave.damage / 2)]);
    expect(tides(world)).toHaveLength(1);
    world.until(FIRST_WAVE + 4);
    expect(harms()).toHaveLength(1);
    expect(tides(world).slice(1)).toEqual([{ at: expect.closeTo(FIRST_WAVE + 16.6 / 5, 1) as number, meters: 16, to: 16 - tide.fedMeters }]);
    expect(effectsOf(world.timed, BOSS)).toEqual([]);
  });

  it('is broken on by a wave that catches no one: 7% soothed, spent for 5 s in which she strikes no one, her pull waiting until she is up, and each dreamer mended by the cool water', () => {
    const world = lair('aestas');
    const { id, sent, harms, step } = alone(world, BESIDE, { character: { ...TOUGH, energy: energy({ healthCurrent: 100, healthMax: 150 }) } });
    world.begin();
    world.until(5);
    step(IN_LANE_1);
    world.until(FIRST_WAVE + 3.4);
    expect(healthShare(sent)).toBe(0.93);
    expect(effectsOf(world.timed, BOSS).at(-1)!.effects).toEqual([{ effectId: 'spent', seconds: 5 }]);
    expect(payloads(sent, 'mend').map(({ amount }) => amount)).toEqual([tide.health]);
    const broke = effectsOf(world.timed, BOSS).at(-1)!.at;
    step(BESIDE);
    world.dice.roll = 0.5;
    world.until(broke + 4.9);
    expect(world.timed('blow').filter(({ at }) => at > 3)).toEqual([]);
    // Its beat came at 12.
    expect(casts(world).map(({ kind }) => kind)).toEqual(['wave']);
    world.until(broke + 5.1);
    expect(casts(world).at(-1)).toMatchObject({ at: expect.closeTo(broke + 5, 0) as number, kind: 'pull', lanes: DRY });
    expect(harms()).toEqual([]);
    expect(tides(world)).toHaveLength(1);
    expect(energyOf(world.space, id).healthCurrent).toBeGreaterThanOrEqual(130);
  });

  it('gives nothing for a wave that found no one on the beach', () => {
    const world = lair('aestas');
    const { sent, step } = alone(world);
    world.begin();
    world.until(6);
    step({ x: 10, z: 7 });
    world.until(FIRST_WAVE + 3.5);
    step(BESIDE);
    world.until(FIRST_WAVE + 4);
    expect([effectsOf(world.timed, BOSS), payloads(sent, 'mend')]).toEqual([[], []]);
    expect(healthShare(sent) ?? 1).toBe(1);
  });

  it('pulls back out through the lanes that stayed dry alone, and is left standing by a pull that catches no one', () => {
    const world = lair('aestas');
    const stays = alone(world, IN_LANE_1);
    const { outbox, sent } = recordingOutbox();
    attachPlayer(world.space, { x: 10, z: 20 }, 'bob', { character: TOUGH, outbox });
    attachPlayer(world.space, { x: 11, z: 20 }, 'carol', { character: TOUGH });
    world.begin();
    world.until(12 + 4.1);
    expect(stays.harms()).toEqual([pull.damage / 2]);
    // The wave alone caught him.
    expect(payloads(sent, 'landed').filter(({ kind }) => kind === 'harm')).toHaveLength(1);
    stays.step({ x: 9, z: 11.2 });
    const spent = effectsOf(world.timed, BOSS).length;
    world.until(52);
    expect(effectsOf(world.timed, BOSS)).toHaveLength(spent);
  });

  it('calls High Noon down on the dreamer farthest from her and round herself in turn, and is fed a tenth by one that catches anyone', () => {
    const world = lair('aestas');
    const { id, step, sent } = alone(world, BESIDE, hitting(8 + 3 * Math.ceil(HEALTH / 9)));
    attachPlayer(world.space, { x: 5, z: 18 }, 'far', { character: TOUGH });
    world.begin();
    world.until(4);
    swingOnce(world, id);
    step({ x: 5, z: 10 });
    const noons = () => casts(world).filter(({ kind }) => kind === 'noon');
    /** What her health gained from `from` to `to`, in hundredths of it. */
    const gained = (from: number, to: number): number => {
      world.until(from);
      const before = healthShare(sent)!;
      world.until(to);
      return Math.round((healthShare(sent)! - before) * 100);
    };
    // Caught by it, the farther one alone.
    expect(gained(27, 28)).toBe(10);
    world.until(50);
    attachPlayer(world.space, { x: 5, z: 18 }, 'farther', { character: TOUGH });
    step({ x: 5, z: 12 });
    world.until(59);
    expect(noons().map(({ x, z }) => ({ x, z }))).toEqual([{ x: 5, z: 18 }, LAIR_AT]);
    step({ x: 5, z: 17.5 });
    expect(gained(63, 64)).toBe(0);
  });

  it('calls High Noon down on the farthest dreamer in her own turn too while no one stands within it round her', () => {
    const world = lair('aestas');
    const { step } = alone(world, { x: 10, z: 16.5 });
    world.begin();
    step({ x: 10, z: 17.5 });
    world.until(59);
    expect(
      casts(world)
        .filter(({ kind }) => kind === 'noon')
        .map(({ z, totalSeconds }) => [z, totalSeconds]),
    ).toEqual([
      [17.5, noon.seconds + FIRST_CAST.extraSeconds],
      [17.5, noon.seconds],
    ]);
  });

  /** A dreamer whose one swing brings her below the share of her health, who then stands in the lane that stays dry. */
  function broughtBelow(share: number, swingsAt = 4) {
    const world = lair('aestas');
    const dreamer = alone(world, BESIDE, hitting(8 + 3 * Math.ceil((HEALTH * (1 - share)) / 3)));
    world.begin();
    world.until(swingsAt);
    swingOnce(world, dreamer.id);
    dreamer.step(IN_LANE_1);
    return { world, ...dreamer };
  }

  it('has the tide take 3 m of the beach at 75, 50, and 25% of her health, never past the last 7, and only once a wave under way has rolled in', () => {
    const { world } = broughtBelow(0.24);
    // Her first wave stands off the beach, laid to the tide line as it was.
    expect(casts(world)[0]!.reach).toBe(16);
    world.until(FIRST_WAVE + 3.2);
    expect(tides(world)).toHaveLength(1);
    world.until(FIRST_WAVE + 3.6);
    expect(tides(world).at(-1)).toMatchObject({ meters: 16, to: tide.leastMeters });
    expect(world.timed('bossMoment')).toEqual([]);
    world.until(FIRST_WAVE + 4.4);
    const late = recordingOutbox();
    attachPlayer(world.space, { x: 30, z: 5 }, 'late', { outbox: late.outbox });
    const [seen] = payloads(late.sent, 'tide');
    expect(seen!.to).toBe(7);
    expect(seen!.meters).toBeCloseTo(16 - tide.metersPerSecond, 0);
    world.until(39);
    // Below half one lane alone stays dry, and the wave comes in over the sand that is left.
    expect(casts(world).filter(({ kind }) => kind === 'wave')[1]).toMatchObject({ lanes: [0, 1, 2, 4], reach: 7 });
  });

  it('harms whoever stands past the tide line for 6 a second while she fights, and no one before or after', () => {
    const { world, harms, step, sent } = broughtBelow(0.24, 13);
    const { outbox, sent: told } = recordingOutbox();
    const wader = attachPlayer(world.space, { x: 5, z: 16.5 }, 'wader', { character: TOUGH, outbox }).entityId;
    const seaHarms = (): number => payloads(told, 'landed').filter(({ kind, amount }) => kind === 'harm' && amount === tide.seaHarm).length;
    const dry = 13 + (16 - (16.5 - 8)) / tide.metersPerSecond;
    world.until(dry);
    expect(seaHarms()).toBe(0);
    world.until(dry + 3.3);
    expect(seaHarms()).toBe(3);
    expect(harms().filter((amount) => amount === tide.seaHarm)).toEqual([]);
    // Everyone off the beach: she gives up, and the sea lies where it came to, harmless, until no one stands on the sand.
    for (const z of [11, 7.5]) {
      world.space.handleMove({ x: 5, z, facing: 0, gait: 'run', placementRevision: 0 }, wader);
      world.until(dry + 6);
    }
    step({ x: 5, z: 7 });
    world.until(60);
    const last = seaHarms();
    expect(tides(world).at(-1)).toMatchObject({ meters: 7, to: 16 });
    world.until(70);
    walkTo(world, wader, { x: 5, z: 24.8 });
    world.until(75);
    expect(seaHarms()).toBe(last);
    expect(healthShare(sent)).toBe(1);
  });

  it('keeps the tide where it came as she gives up, until no one stands on the sand', () => {
    const { world, step, id } = broughtBelow(0.6, 13);
    world.until(14);
    step({ x: 5, z: 7.5 });
    // Beyond her notice, and still on her beach.
    const stays = attachPlayer(world.space, { x: 19, z: 17.5 }, 'stays').entityId;
    world.space.handOver(id, false);
    world.until(60);
    // Her wave caught them too, for a meter more.
    expect(tides(world).at(-1)!.to).toBe(12);
    world.space.handOver(stays, false);
    world.until(61);
    expect(tides(world).at(-1)).toMatchObject({ meters: 12, to: 16 });
  });

  it('lets the tide out as she gives up with no one on the sand, though the next dreamer comes in before she has healed', () => {
    const { world, id } = broughtBelow(0.6, 13);
    world.until(14);
    world.space.handOver(id, false);
    world.until(14 + MOVES.giveUpSeconds + 1);
    const begun = world.timed('notice').length;
    attachPlayer(world.space, BESIDE, 'next', { character: TOUGH });
    world.until(14 + MOVES.giveUpSeconds + COMBAT.giveUpHealSeconds + 1);
    expect(world.timed('notice')).toHaveLength(begun + 1);
    expect(tides(world).at(-1)).toMatchObject({ meters: 12, to: 16 });
    expect(tides(world).at(-1)!.at).toBeLessThan(world.timed('notice').at(-1)!.at);
  });

  it('is soothed: she says so, and the tide goes out at once though dreamers stand on the sand', () => {
    const { world, id, step } = broughtBelow(0.45, 13);
    world.until(17);
    step(BESIDE);
    swingOnce(world, id);
    world.until(17.1);
    expect(world.timed('condition').map(({ payload }) => payload)).toContainEqual({ entityId: BOSS, condition: 'fallen' });
    expect(tides(world).at(-1)).toMatchObject({ meters: 9, to: 16 });
  });

  it('shows a dreamer who comes in on her wave how far it has rolled, and strikes them only if its water is still to reach them', () => {
    const world = lair('aestas');
    alone(world, IN_LANE_1);
    attachPlayer(world.space, { x: 10, z: 11.2 }, 'bob', { character: TOUGH });
    world.begin();
    const joining = (at: Point) => {
      const { outbox, sent } = recordingOutbox();
      attachPlayer(world.space, at, crypto.randomUUID(), { outbox, character: TOUGH });
      return sent;
    };
    world.until(4);
    const cast = world.timed('telegraph')[0]!.payload;
    expect(payloads(joining({ x: 30, z: 5 }), 'telegraph')).toEqual([{ ...cast, seconds: 4.2 }]);
    world.until(FIRST_WAVE + 1);
    const [ahead, behind] = [joining({ x: 14, z: 13 }), joining({ x: 14, z: 22 })];
    expect(payloads(ahead, 'telegraph')).toEqual([{ ...cast, seconds: 0, ran: expect.closeTo(1, 1) as number }]);
    world.until(FIRST_WAVE + 4);
    expect([ahead, behind].map((sent) => payloads(sent, 'landed').filter(({ kind }) => kind === 'harm').length)).toEqual([1, 0]);
  });
});

describe('the Necromancer calling', () => {
  it.each([
    ['one', 0, [[12, 10]]],
    [
      'two against three',
      2,
      [
        [12, 10],
        [8, 10],
      ],
    ],
  ])('calls %s up clear of every body standing', (_minions, others, called) => {
    const spawn = { ...makeMonsterGround(LAIR_AT, 8), kind: 'necromancer' as const };
    const placing = landsAtCenter(8);
    // Two draws a try: its bearing and how far. The first try lands on Alice, 1.5 m south of the Necromancer, the second 2 m east of it, and the third 2 m west.
    const rolls = [0, 0.25, 0.25, 0.5, 0.75, 0.5];
    let standing = false;
    const { clock, space } = makeClockedSpace(makeWorld([makeSector('Lair', { monsterSpawns: [spawn] })]), OUTDOOR_SPACE_ID, {
      random: { nextUInt32: () => (standing ? Math.floor((rolls.shift() ?? 0.9) * 0x1_0000_0000) : placing.nextUInt32()) },
      wanderRandom: placing,
    });
    clock.ms = 60_000;
    space.step(0);
    standing = true;
    const watcher = recordingOutbox();
    attachPlayer(space, { x: 10, z: 11.5 }, 'alice', { character: peer('necromancer'), outbox: watcher.outbox });
    for (let index = 0; index < others; index += 1) attachPlayer(space, { x: 3 + index, z: 17 }, `dreamer-${index}`, { character: peer('necromancer') });
    clock.ms += STEP_MS;
    space.step(STEP_MS / 1000);
    const minions = entities(watcher.sent).filter((entity) => entity.summonedBy === BOSS);
    expect(minions.map(({ x, z }) => [x, z].map((meters) => Math.round(meters * 100) / 100))).toEqual(called);
  });
});

describe("the Hive Queen in the Queen's Cell", () => {
  const world = loadWorld(loadSectorCache(DEV_SECTORS_DIRECTORY), registryJSON);
  const cell = world.spaces.get('QueensCell')!.sectors[0]!;
  const chamber = spawnArea(cell, cell.monsterSpawns[0]!);
  const center = rectCenter(chamber);
  const niches = callPoints(BOSS_MOVES['hive-queen'].call, chamber);

  /**
   * The cell on a clock the test advances in 50 ms steps, with a Fighter standing at each of
   * `standing` as the Queen first spawns, the first of them watching, and the one at `striker` hitting
   * for 7703. Once she stands every roll of the space is `dice.roll`: at 0.9 no strike or swing lands.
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
          ...(index === striker ? hittingAsPeer('hive-queen', 7703) : { character: peer('hive-queen') }),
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
    // Of her 15,200 health for five, a swing as her fight begins takes 7703, past half.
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
