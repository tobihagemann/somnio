import {
  COMBAT,
  ELITE_TRAIT_IDS,
  FALLEN_BODY_BEHIND,
  NO_PROGRESSION,
  NO_STATS,
  OUTDOOR_SPACE_ID,
  distance,
  fullPools,
  headingFromVector,
  learnTalent,
  monsterKind,
  peopleStats,
  setPieceItem,
  commonInstance,
} from '@somnio/core';
import type { Character, EliteTraitId, Inventory, ItemInstance, ModelRegistry, NeutralInstance, Point, Progression, Sector, TalentId } from '@somnio/core';
import type { Energy, Role, SomnioMessage } from '@somnio/protocol';
import { carrying, common } from '../../../core/test/support/items.ts';
import { talents } from '../../../core/test/support/talents.ts';
import type { PlayerCheckpoint, SpaceActor } from '../../src/world/spaceActor.ts';
import { attachPlayer, landsAtCenter, makeClockedSpace, makeMonsterGround, makeMonsterSpawn, makeSector, makeWorld } from './sectorFactory.ts';

export const GHOST_AT: Point = { x: 10, z: 10 };
/** In reach of the nightmare at `GHOST_AT`, and south of it. */
export const BESIDE_GHOST: Point = { x: 10, z: 10.7 };
/** Where a Vigil felled at `BESIDE_GHOST`, facing south as they join, lies: back toward the Ghost by their body. */
export const FALLEN_BESIDE_GHOST: Point = { x: BESIDE_GHOST.x, z: BESIDE_GHOST.z - FALLEN_BODY_BEHIND.vigils };
export const GHOST = 'monster:1';
export const RESPAWN_MS = monsterKind('ghost').respawnSeconds * 1000;
const STEP_SECONDS = 0.05;

export const COINS = 100;
/** Common tier-1 items under fixed ids. */
export const CUDGEL: NeutralInstance = { id: '00000000-0000-7000-8000-000000000001', ...common('cudgel') };
export const MOONSTONE: NeutralInstance = { id: '00000000-0000-7000-8000-000000000002', ...common('moonstone') };
export const WAND: NeutralInstance = { id: '00000000-0000-7000-8000-000000000003', ...common('wand') };

export { carrying };

/** So many caps, each under an id of its own. */
export const caps = (count: number): ItemInstance[] => Array.from({ length: count }, () => commonInstance('cap'));

/** Armor and jewelry bases whose own stats touch no swing, worn in this order by `setWorn`. */
const SET_BASES = ['cap', 'shoulders', 'tunic', 'trousers', 'boots', 'amulet'] as const;

/**
 * The first `pieces` of `SET_BASES` at tier 3: set pieces of the role's line, with their design's
 * stat lines, or Commons with none for `undefined`.
 */
export function setWorn(pieces: 2 | 4 | 6, line: Role | undefined): ItemInstance[] {
  return SET_BASES.slice(0, pieces).map((baseId, index) => ({
    id: `00000000-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`,
    ...(line === undefined ? { ...common(baseId), tier: 3 } : setPieceItem(baseId, 3, line, 1)),
  }));
}

/** An inventory with no coins and an empty bag, wearing each item in the slot equipping it takes. */
export function wearing(...worn: ItemInstance[]): Inventory {
  return carrying({ worn });
}

export function energy(overrides: Partial<Energy> = {}): Energy {
  return { ...fullPools(NO_STATS), ...overrides };
}

/** A dreamer with no Health left. */
export const FALLEN: Partial<Character> = { energy: energy({ healthCurrent: 0 }) };

/** Every pool of a Vigil, the people a test's dreamer is, at the maximum their lean gives. */
export const FULL_VIGIL: Energy = fullPools(peopleStats('vigils'));

/** A dreamer at `healthCurrent` and every other pool full. */
export function wounded(healthCurrent: number): Partial<Character> {
  return { energy: energy({ healthCurrent }) };
}

/**
 * What a dreamer of the role who learned the talents rank by rank has grown into, each ability they
 * know on their bar in the order they learned it, at the first level unless `overrides` says otherwise.
 */
export function progression(role: Progression['role'], held: Partial<Record<TalentId, number>> = {}, overrides: Partial<Progression> = {}): Progression {
  let grown: Progression = { ...NO_PROGRESSION, role };
  for (const { talentId, rank } of talents(held)) for (let taken = 0; taken < rank; taken += 1) grown = learnTalent(grown, talentId as TalentId);
  return { ...grown, ...overrides };
}

/** A Fighter whose every landed cudgel swing takes 23 of a Ghost's 60 health, so three drive it off. */
export const STRIKER: Partial<Character> = { progression: progression('fighter', { strike: 5 }) };

/**
 * One 20 x 20 m sector on a clock the test advances, where every roll lands while `dice.hit` is
 * set and misses otherwise. With `ghost`, a Ghost already stands at `GHOST_AT`. With `ground`, its
 * spawn area reaches that many meters each way, and every wander lands where it stands. With `drops`,
 * every dreamer who shares a nightmare driven off finds a dagger where it stood: a rare from an
 * ordinary one, and a common one for each roll of an elite's or a boss's. With `elite`, the Ghost is an elite carrying that trait. With
 * `registry`, the world's models are that registry's.
 */
export function arena(
  overrides: Partial<Sector> = {},
  options: { ghost?: boolean; ground?: number; sectors?: Sector[]; drops?: boolean; elite?: EliteTraitId; registry?: ModelRegistry } = {},
) {
  /** `hit` lands every strike and swing, or none; `crit` is every critical strike's roll, from 0 up to 1, which never makes one. */
  const dice = { hit: true, crit: 1 };
  const ghost = options.ghost ?? true;
  const spawn = {
    ...(options.ground === undefined ? makeMonsterSpawn(GHOST_AT) : makeMonsterGround(GHOST_AT, options.ground)),
    eliteChance: options.elite === undefined ? 0 : 1,
  };
  const sector = makeSector('TestSector', { ...(ghost ? { monsterSpawns: [spawn] } : {}), ...overrides });
  const lands = landsAtCenter(options.ground ?? 0);
  const { clock, wall, space } = makeClockedSpace(makeWorld([sector, ...(options.sectors ?? [])], options.registry), OUTDOOR_SPACE_ID, {
    random: { nextUInt32: () => (dice.hit ? lands.nextUInt32() : 0xffff_ffff) },
    ...(options.drops === true ? { lootRandom: { nextUInt32: () => 0 } } : {}),
    ...(options.elite === undefined ? {} : { eliteRandom: traitRoll(options.elite) }),
    wanderRandom: lands,
    critRandom: { nextUInt32: () => Math.min(0xffff_ffff, Math.floor(dice.crit * 0x1_0000_0000)) },
  });
  if (ghost) {
    clock.ms = RESPAWN_MS;
    space.step(0);
  }
  /** Runs the simulation for `count` steps of 50 ms, calling `each` before every one. */
  const steps = (count: number, each: () => void = () => {}): void => {
    for (let index = 0; index < count; index += 1) {
      clock.ms += STEP_SECONDS * 1000;
      each();
      space.step(STEP_SECONDS);
    }
  };
  return { clock, wall, space, dice, steps };
}

/**
 * Has a Fighter beside the Ghost strike it twice and leave, so its table empties and it gives up
 * where it stands with 14 of its 60 health. It waits there, evading everything, until it has healed
 * whole about 6 s later. Gives back the checkpoint the Fighter left with.
 */
export function strikeAndLeave(space: SpaceActor, steps: (count: number) => void): PlayerCheckpoint {
  const striker = attachPlayer(space, BESIDE_GHOST, 'striker', { character: STRIKER, inventory: wearing(CUDGEL) });
  attackGhost(space, striker.entityId);
  steps(21);
  const { checkpoint } = space.handOver(striker.entityId, false)!;
  steps(1);
  return checkpoint;
}

/** Rolls that make every nightmare spawned an elite carrying `trait`. */
export function traitRoll(trait: EliteTraitId): { nextUInt32: () => number } {
  const roll = Math.floor(((ELITE_TRAIT_IDS.indexOf(trait) + 0.5) / ELITE_TRAIT_IDS.length) * 0x1_0000_0000);
  return { nextUInt32: () => roll };
}

/** Turns the dreamer on the spot toward `point`, as their client reports a turn. */
export function face(space: SpaceActor, entityId: string, point: Point): void {
  const at = characterOf(space, entityId).position;
  space.handleMove({ x: at.x, z: at.z, facing: headingFromVector(point.x - at.x, point.z - at.z), gait: 'walk', placementRevision: 0 }, entityId);
}

/**
 * Steps the space `count` times a swing of `seconds` apart, bare hands' by default (as long as a cudgel's), so an engaged striker of that swing whose
 * next swing is due now swings `count` times.
 */
export function runSwings(world: { space: SpaceActor; clock: { ms: number } }, count: number, seconds: number = COMBAT.bareHands.seconds): void {
  for (let swing = 0; swing < count; swing += 1) {
    world.space.step(0);
    world.clock.ms += seconds * 1000;
  }
}

/** Walks the dreamer to `to` in reports no longer than the movement allowance holds, two steps of the clock apart. */
export function walkTo(world: { space: SpaceActor; clock: { ms: number } }, entityId: string, to: Point): void {
  const { space, clock } = world;
  for (;;) {
    const from = space.positionOf(entityId)!;
    const away = distance(from, to);
    if (away < 1e-9) return;
    const stride = Math.min(away, 1);
    const next = { x: from.x + ((to.x - from.x) * stride) / away, z: from.z + ((to.z - from.z) * stride) / away };
    clock.ms += 300;
    space.handleMove({ ...next, facing: headingFromVector(to.x - from.x, to.z - from.z), gait: 'jog', placementRevision: 0 }, entityId);
    if (distance(space.positionOf(entityId)!, from) === 0) throw new Error(`${entityId} cannot walk on from (${from.x}, ${from.z}) to (${to.x}, ${to.z})`);
  }
}

/** Each striker, standing in reach of `GHOST_AT`, swings at the nightmare standing there once a second, `swings` times. */
export function strike(world: { space: SpaceActor; clock: { ms: number } }, nightmare: string, swings: number, ...strikers: string[]): void {
  for (const striker of strikers) {
    face(world.space, striker, GHOST_AT);
    engage(world.space, nightmare, striker);
  }
  runSwings(world, swings);
}

/** Turns the dreamer toward the Ghost, targets it, and switches Attack on, as their client would. */
export function attackGhost(space: SpaceActor, entityId: string): void {
  face(space, entityId, GHOST_AT);
  engage(space, GHOST, entityId);
}

/** Targets the entity and switches slot 1 on, as a press on its body and then on slot 1 does. */
export function engage(space: SpaceActor, targetId: string, entityId: string): void {
  space.handleTarget(targetId, entityId);
  space.handleEngage(true, entityId);
}

export function characterOf(space: SpaceActor, entityId: string): Character {
  return space.snapshotForPlayer(entityId)!.character;
}

export function energyOf(space: SpaceActor, entityId: string): Energy {
  return characterOf(space, entityId).energy;
}

export function coinsOf(space: SpaceActor, entityId: string): number {
  return space.snapshotForPlayer(entityId)!.inventory.coins;
}

/** The seconds left of the effect the dreamer holds, or `undefined` for one they hold not, read as they leave the space. */
export function secondsOf(space: SpaceActor, entityId: string, effectId: string): number | undefined {
  return space.handOver(entityId, false)!.transient.effects.find((held) => held.effectId === effectId)?.seconds;
}

/** The coins in the piles lying for the dreamer alone, as the frames they were sent leave them. */
export function coinsLying(messages: readonly SomnioMessage[]): number {
  const gone = new Set(payloads(messages, 'lootGone').map(({ lootId }) => lootId));
  const own = payloads(messages, 'loot').filter(({ lootId, shared }) => shared !== true && !gone.has(lootId));
  return own.reduce((sum, { contents }) => sum + (contents.kind === 'coins' ? contents.amount : 0), 0);
}

type PayloadOf<T extends SomnioMessage['tag']> = Extract<SomnioMessage, { tag: T }>['payload'];

/** The payload of every frame carrying `tag`, in order. */
export function payloads<T extends SomnioMessage['tag']>(messages: readonly SomnioMessage[], tag: T): PayloadOf<T>[] {
  return messages.flatMap((message) => (message.tag === tag ? [message.payload as PayloadOf<T>] : []));
}
