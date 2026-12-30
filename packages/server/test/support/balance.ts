import {
  ABILITIES,
  COMBAT,
  ELITE_TRAIT_IDS,
  FIRST_TALENT,
  LAND_TABLE,
  MONSTER_KINDS,
  MONSTER_KIND_IDS,
  EMPTY_BAR,
  NO_PROGRESSION,
  NO_QUESTS,
  PATHS,
  SOMNIO_CONSTANTS,
  SPEC_LEVEL,
  TELEGRAPHS,
  abilitiesTaught,
  abilityAllowed,
  abilityRefusal,
  activeBuild,
  angularDistance,
  barKey,
  buildSpaceCollision,
  canStand,
  chooseSpec,
  commonItem,
  distance,
  countingEquipment,
  countingSetBonuses,
  countingStats,
  effect,
  experienceBetween,
  fullPools,
  footingAfterBlow,
  FRESH_FOOTING,
  gaitAllowed,
  gaitMetersPerSecond,
  hashString,
  headingFromVector,
  isBossKindId,
  isLegalMove,
  isSpec,
  isSummonedKindId,
  isWardrobeBase,
  keeperOf,
  leapEnd,
  laidArea,
  learnTalent,
  mayPlace,
  mayTake,
  monsterKind,
  namedElite,
  npcBodies,
  parseModelRegistry,
  pointAhead,
  poolShare,
  raises,
  reachDistance,
  reaches,
  rectCenter,
  rectContains,
  relativeDirection,
  resolveDoor,
  resolveMove,
  rockStands,
  roleTreePoints,
  rollItem,
  rotationMoves,
  scaled,
  setPieceItem,
  shoreMeters,
  spawnArea,
  specRole,
  specTreePoints,
  speedMultiplier,
  specsOf,
  straightLegClear,
  sureStepped,
  swingAllowed,
  swingFreed,
  swingFor,
  takenRank,
  telegraph,
  telegraphCovers,
  tideAt,
  waveSeconds,
  withBar,
  wokenEnergy,
} from '@somnio/core';
import type {
  AbilityBody,
  AbilityDeed,
  AbilityId,
  AbilityRefusal,
  AbilityState,
  Bar,
  BaseItemId,
  Body,
  BossCharge,
  BossKindId,
  BossTide,
  EffectId,
  EliteTraitId,
  SwingFooting,
  HeldTalent,
  Inventory,
  Item,
  LevelProgress,
  MonsterKindId,
  MonsterSpawn,
  NamedEliteId,
  People,
  Point,
  Progression,
  Rect,
  RotationBossMoves,
  Sector,
  SetBonuses,
  SetTier,
  SpaceCollision,
  Stats,
  Swing,
  TalentId,
  WardrobeBaseId,
} from '@somnio/core';
import { getCallSites } from 'node:util';
import registryJSON from '@somnio/core/data/ModelRegistry.json' with { type: 'json' };
import { ROLES } from '@somnio/protocol';
import type { BossMoment, Energy, Gait, Placement, Role, SomnioMessage, Spec, TelegraphKind, TelegraphMessage, TideMessage } from '@somnio/protocol';
import { carrying } from '../../../core/test/support/items.ts';
import { DEV_SECTORS_DIRECTORY } from '../../src/config.ts';
import { ConnectionOutbox } from '../../src/connection/outbox.ts';
import { loadSectorCache } from '../../src/sectors/sectorCache.ts';
import type { LoadedWorld } from '../../src/sectors/sectorCache.ts';
import { seededRandom } from '../../src/world/random.ts';
import type { RandomSource } from '../../src/world/random.ts';
import type { SpaceActor } from '../../src/world/spaceActor.ts';
import { traitRoll } from './combat.ts';
import { makeCharacter, makeClockedSpace, makeSector, makeWorld } from './sectorFactory.ts';

/**
 * Scripted dreamers fighting real nightmares in a real `SpaceActor`, to measure how long fights take
 * and who wins them. The dreamers act only through the actor's request handlers, and everything
 * they and the results know comes from the frames they are sent, where they stand, and their own
 * snapshot. Every random stream is seeded, so one seed always gives one result. Nothing here needs
 * Vitest, so a script can run it in plain Node.
 */

/** The levels a build is written for: spring's six, summer's six, then those of the older lands' kinds. */
const BUILD_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 18] as const;
export type BuildLevel = (typeof BUILD_LEVELS)[number];

function isBuildLevel(level: number): level is BuildLevel {
  return (BUILD_LEVELS as readonly number[]).includes(level);
}

/** What a dreamer of a people and a role, on a path from `SPEC_LEVEL`, has taken and wears by a level. */
interface Build {
  people: People;
  role: Role;
  spec?: Spec;
  level: BuildLevel;
  talents: readonly HeldTalent[];
  /** The abilities the path gives. */
  granted: readonly AbilityId[];
  bar: Bar;
  inventory: Inventory;
}

/** Who a dreamer of a party is: a role, or from `SPEC_LEVEL` one of its paths. */
export type Member = Role | Spec;

/**
 * The order each role spends its points in, one entry a point, after the first rank its trial
 * gives: the six of spring that `Docs/TALENTS.md` spends, then on toward its fifteen of level 24.
 * Within spring's six, what keeps a lone dreamer standing comes first (the Fighter's Toughening and
 * Brace, the Mystic's Weaken), since the elites of spring's third ring meet them at level 4.
 */
const PICK_ORDER: Record<Role, readonly TalentId[]> = {
  // prettier-ignore
  fighter: [
    'strike', 'guard', 'toughening', 'brace', 'lunge', 'cleave',
    'strike', 'guard', 'lunge', 'challenge', 'follow-through', 'momentum', 'momentum', 'balance-recovery', 'rally',
  ],
  // prettier-ignore
  healer: [
    'depth', 'depth', 'renewal', 'drawn-breath', 'drawn-breath', 'deep-mend',
    'touch', 'drawing-back', 'depth', 'radiance', 'renewal', 'deep-mend', 'radiance', 'calm', 'healer-spirit-deepening',
  ],
  // prettier-ignore
  mystic: [
    'dream-bolt', 'dream-bolt', 'weaken', 'gathered-dreams', 'gathered-dreams', 'bind',
    'ward', 'ward', 'dream-bolt', 'weaken', 'bind', 'mystic-spirit-deepening', 'mystic-spirit-deepening', 'sense-the-fallen', 'veil',
  ],
};

/** The order each path spends its own points in: the eight `Docs/TALENTS.md` spends, what a lone dreamer feels soonest first. */
const SPEC_PICK_ORDER: Record<Spec, readonly TalentId[]> = {
  'fighter-tank': ['broad-wall', 'carrying-voice', 'riposte', 'riposte', 'dig-in', 'stand-between', 'stand-between', 'last-stand'],
  'fighter-blades': ['alternating-hands', 'alternating-hands', 'single-minded', 'running-start', 'unbroken', 'sidestep', 'running-start', 'finishing-blows'],
  'healer-mender': ['afterglow', 'far-light', 'swift-light', 'overflow', 'far-light', 'swift-return', 'swift-return', 'full-moon'],
  'healer-warden': ['rising-moon', 'rising-moon', 'strength-in-need', 'wide-moonlight', 'silver-skin', 'renewing-blows', 'renewing-blows', 'last-light'],
  'mystic-shadow': ['wandering-dark', 'unseen-hand', 'gift-of-the-dark', 'gift-of-the-dark', 'cold-grasp', 'shared-secret', 'shared-secret', 'long-night'],
  'mystic-summoner': ['shared-ward', 'shared-ward', 'defiant-shade', 'leaping-shade', 'parting-grip', 'last-farewell', 'last-farewell', 'one-mind'],
};

/** What each path puts on its bar, in the order of slots 2 to 6, of the abilities its build knows: the Shadecaller knows six and leaves out Weaken. */
const SPEC_BARS: Record<Spec, readonly AbilityId[]> = {
  'fighter-tank': ['shield-wall', 'challenge', 'brace', 'cleave', 'lunge', 'rally'],
  'fighter-blades': ['flurry', 'lunge', 'cleave', 'brace', 'challenge', 'rally'],
  'healer-mender': ['shared-light', 'renewal', 'deep-mend', 'radiance', 'calm'],
  'healer-warden': ['moonstrike', 'renewal', 'deep-mend', 'radiance', 'calm'],
  'mystic-shadow': ['creeping-dark', 'dream-bolt', 'weaken', 'ward', 'bind', 'veil'],
  'mystic-summoner': ['call-shade', 'recall-shade', 'dream-bolt', 'ward', 'bind', 'weaken'],
};

/** How an item of a kit is made: rolled at a tier and rarity, or a piece of the role's set of the tier. */
type Make = { tier: 1 | 2 | 3; rarity: 'common' | 'uncommon' | 'rare' } | { tier: SetTier; rarity: 'set' };

type Hold = 'start' | 'spring' | 'crypt';

/** What each role holds, main hand first: from the start, once spring pays for better, and from the crypt's tier. */
const HANDS: Record<Role, Record<Hold, readonly BaseItemId[]>> = {
  fighter: { start: ['cudgel', 'buckler'], spring: ['sword', 'shield'], crypt: ['sabre', 'skull-shield'] },
  healer: { start: ['cudgel', 'moonstone'], spring: ['dagger', 'moonstone'], crypt: ['bone-dagger', 'moonstone'] },
  mystic: { start: ['cudgel', 'wand'], spring: ['dagger', 'wand'], crypt: ['bone-dagger', 'skull-staff'] },
};

/** What a path holds where it holds other than its role: a weapon in each hand. */
const SPEC_HANDS: Partial<Record<Spec, Partial<Record<Hold, readonly BaseItemId[]>>>> = {
  'fighter-blades': { spring: ['sword', 'sword'], crypt: ['sabre', 'sabre'] },
};

/** The armor and jewelry a kit fills, in the order it is found. The third to the sixth are the slots of summer's set the Sunmane drops. */
const WARDROBE: readonly WardrobeBaseId[] = ['tunic', 'trousers', 'boots', 'cap', 'shoulders', 'gloves', 'amulet', 'bracelet', 'bracelet'];

/**
 * What a dreamer has found by each level. `wardrobe` fills `WARDROBE` from its start, so many pieces of
 * each make in turn. From level 10 a dreamer wears what the Sunmane gave them of summer's set, beside
 * spring's until it outnumbers those, and by 14 what Aestas gave them too.
 */
const KITS: Record<BuildLevel, { hands: Hold; make: Make; wardrobe: readonly (readonly [number, Make])[] }> = {
  1: { hands: 'start', make: { tier: 1, rarity: 'common' }, wardrobe: [[1, { tier: 1, rarity: 'common' }]] },
  2: { hands: 'start', make: { tier: 1, rarity: 'common' }, wardrobe: [[4, { tier: 1, rarity: 'common' }]] },
  3: {
    hands: 'spring',
    make: { tier: 1, rarity: 'common' },
    wardrobe: [
      [2, { tier: 1, rarity: 'uncommon' }],
      [5, { tier: 1, rarity: 'common' }],
    ],
  },
  4: {
    hands: 'spring',
    make: { tier: 1, rarity: 'uncommon' },
    wardrobe: [
      [5, { tier: 1, rarity: 'uncommon' }],
      [4, { tier: 1, rarity: 'common' }],
    ],
  },
  5: {
    hands: 'spring',
    make: { tier: 1, rarity: 'uncommon' },
    wardrobe: [
      [2, { tier: 1, rarity: 'set' }],
      [1, { tier: 1, rarity: 'rare' }],
      [6, { tier: 1, rarity: 'uncommon' }],
    ],
  },
  6: {
    hands: 'spring',
    make: { tier: 1, rarity: 'rare' },
    wardrobe: [
      [2, { tier: 1, rarity: 'set' }],
      [3, { tier: 1, rarity: 'rare' }],
      [4, { tier: 1, rarity: 'uncommon' }],
    ],
  },
  7: {
    hands: 'spring',
    make: { tier: 1, rarity: 'rare' },
    wardrobe: [
      [3, { tier: 1, rarity: 'set' }],
      [4, { tier: 1, rarity: 'rare' }],
      [2, { tier: 1, rarity: 'uncommon' }],
    ],
  },
  8: {
    hands: 'spring',
    make: { tier: 1, rarity: 'rare' },
    wardrobe: [
      [4, { tier: 1, rarity: 'set' }],
      [5, { tier: 1, rarity: 'rare' }],
    ],
  },
  9: {
    hands: 'spring',
    make: { tier: 2, rarity: 'uncommon' },
    wardrobe: [
      [4, { tier: 1, rarity: 'set' }],
      [1, { tier: 2, rarity: 'rare' }],
      [4, { tier: 1, rarity: 'rare' }],
    ],
  },
  10: {
    hands: 'spring',
    make: { tier: 2, rarity: 'uncommon' },
    wardrobe: [
      [4, { tier: 1, rarity: 'set' }],
      [1, { tier: 2, rarity: 'set' }],
      [1, { tier: 2, rarity: 'rare' }],
      [3, { tier: 1, rarity: 'rare' }],
    ],
  },
  11: {
    hands: 'spring',
    make: { tier: 2, rarity: 'rare' },
    wardrobe: [
      [3, { tier: 1, rarity: 'set' }],
      [3, { tier: 2, rarity: 'set' }],
      [3, { tier: 2, rarity: 'rare' }],
    ],
  },
  12: {
    hands: 'spring',
    make: { tier: 2, rarity: 'rare' },
    wardrobe: [
      [2, { tier: 2, rarity: 'rare' }],
      [4, { tier: 2, rarity: 'set' }],
      [3, { tier: 2, rarity: 'rare' }],
    ],
  },
  14: {
    hands: 'crypt',
    make: { tier: 3, rarity: 'common' },
    wardrobe: [
      [6, { tier: 2, rarity: 'set' }],
      [3, { tier: 2, rarity: 'rare' }],
    ],
  },
  18: { hands: 'crypt', make: { tier: 3, rarity: 'rare' }, wardrobe: [[9, { tier: 3, rarity: 'rare' }]] },
};

/** The build of each role at each level. */
export const BUILDS: Readonly<Record<Role, Readonly<Record<BuildLevel, Build>>>> = {
  fighter: buildsOf('fighter') as Record<BuildLevel, Build>,
  healer: buildsOf('healer') as Record<BuildLevel, Build>,
  mystic: buildsOf('mystic') as Record<BuildLevel, Build>,
};

/** The build of each path at each level from `SPEC_LEVEL`. */
const SPEC_BUILDS = Object.fromEntries(ROLES.flatMap((role) => specsOf(role).map((spec) => [spec, buildsOf(role, spec)]))) as Readonly<
  Record<Spec, Readonly<Partial<Record<BuildLevel, Build>>>>
>;

/** The builds of the role, or of its path from `SPEC_LEVEL`, by level. */
function buildsOf(role: Role, spec?: Spec): Partial<Record<BuildLevel, Build>> {
  const levels = spec === undefined ? BUILD_LEVELS : BUILD_LEVELS.filter((level) => level >= SPEC_LEVEL);
  return Object.fromEntries(
    levels.map((level): [BuildLevel, Build] => {
      const { talents, granted, bar } = activeBuild(progressionOf(role, level, spec));
      return [level, { people: 'vigils', role, ...(spec === undefined ? {} : { spec }), level, talents, granted, bar, inventory: kitOf(role, level, spec) }];
    }),
  );
}

/** The build of the member at the level, a Vigil unless another people is given. */
export function buildOf(member: Member, level: BuildLevel, people: People = 'vigils'): Build {
  const build = isSpec(member) ? SPEC_BUILDS[member][level] : BUILDS[member][level];
  if (build === undefined) throw new Error(`no ${member} of level ${level} is written`);
  return { ...build, people };
}

/**
 * The progression the level's points buy in the role's order, and from `SPEC_LEVEL` on the path in
 * its own order, each talent one the rules let the dreamer take then. A role's bar is as its
 * abilities took it while they were learned, a path's the one `SPEC_BARS` writes.
 */
function progressionOf(role: Role, level: BuildLevel, spec: Spec | undefined): Progression {
  let progression = learnTalent({ ...NO_PROGRESSION, role, level }, FIRST_TALENT[role]);
  const learn = (talentId: TalentId): void => {
    if (!mayTake(activeBuild(progression), talentId)) throw new Error(`a ${spec ?? role} of level ${level} cannot take ${talentId} then`);
    progression = learnTalent(progression, talentId);
  };
  PICK_ORDER[role].slice(0, roleTreePoints(level)).forEach(learn);
  if (spec === undefined) return progression;
  progression = chooseSpec(progression, spec);
  SPEC_PICK_ORDER[spec].slice(0, specTreePoints(level)).forEach(learn);
  const build = activeBuild(progression);
  const known = new Set(abilitiesTaught(build));
  const places = SPEC_BARS[spec].filter((abilityId) => known.has(abilityId)).slice(0, EMPTY_BAR.length);
  const bar = EMPTY_BAR.map((_, place) => places[place]);
  if (!mayPlace(build, bar)) throw new Error(`a ${spec} of level ${level} cannot put ${places.join(', ')} on the bar`);
  return withBar(progression, bar);
}

function kitOf(role: Role, level: BuildLevel, spec: Spec | undefined): Inventory {
  const kit = KITS[level];
  const hands = (spec === undefined ? undefined : SPEC_HANDS[spec]?.[kit.hands]) ?? HANDS[role][kit.hands];
  const pieces = kit.wardrobe.flatMap(([count, make]) => Array.from({ length: count }, () => make));
  const items = [...hands.map((baseId) => made(baseId, kit.make, role, level)), ...pieces.map((make, index) => made(WARDROBE[index]!, make, role, level))];
  return carrying({
    worn: items.map((item, index) => ({ id: `00000000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`, ...item })),
    ...(spec === undefined ? {} : { spec }),
  });
}

/** An item of a kit at the level, requiring that level, each of its rolls the middle one. The Moonstone comes only as the trial gives it. */
function made(baseId: BaseItemId, make: Make, role: Role, level: BuildLevel): Item {
  if (baseId === 'moonstone') return commonItem(baseId);
  return make.rarity === 'set' ? setPieceItem(baseId as WardrobeBaseId, make.tier, role, level) : rollItem(baseId, make.tier, make.rarity, level, () => 0.5);
}

/** The build with every piece of armor and jewelry it wears one of its role's set of the tier. */
export function inSet(build: Build, tier: SetTier): Build {
  const worn = Object.values(build.inventory.equipped).map((item) =>
    isWardrobeBase(item.baseId) ? { id: item.id, ...setPieceItem(item.baseId, tier, build.role, build.level) } : item,
  );
  return { ...build, inventory: carrying({ worn, ...(build.spec === undefined ? {} : { spec: build.spec }) }) };
}

/** Every pool of the build at its maximum. */
export function fullPoolsOf(build: Build): Energy {
  return fullPools(countingStats(build.inventory.equipped, build));
}

/** A nightmare to fight: its kind, and for an elite the trait it carries. */
export interface Encounter {
  kindId: MonsterKindId;
  trait?: EliteTraitId;
}

/** Where a fight is held, its world built once and used by every fight there. */
interface Ground {
  world: LoadedWorld;
  spaceId: string;
  collision: SpaceCollision;
  npcs: readonly Body[];
  /** A boss's chamber, which its fight is kept to. */
  chamber: Rect | undefined;
  /** Where the party starts, the first first. */
  starts: readonly Point[];
}

const CHAMBER_METERS = 30;
/** How far from a nightmare in the middle of a synthetic chamber the party starts: beyond the notice of every kind. */
const START_METERS = 9;
/** How far apart the party starts. */
const START_GAP = 0.9;
/** The most starts a chamber is given, one for each dreamer of the largest party. */
const MOST_DREAMERS = 8;
/** Longer than any fight, so nothing driven off is refilled. */
const NO_REFILL_SECONDS = 1_000_000;

/** The committed sectors, loaded once. */
export const committed = memo(() => loadSectorCache(DEV_SECTORS_DIRECTORY));
const registry = memo(() => parseModelRegistry(registryJSON));
const grounds = new Map<string, Ground>();

function memo<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

function groundNamed(name: string, make: () => Ground): Ground {
  const ground = grounds.get(name) ?? make();
  grounds.set(name, ground);
  return ground;
}

function groundOf(world: LoadedWorld, sector: Sector, chamber: Rect | undefined, starts: (stands: (point: Point) => boolean) => readonly Point[]): Ground {
  const spaceId = world.sectorSpace.get(sector.name)!;
  const space = world.spaces.get(spaceId)!;
  const collision = buildSpaceCollision(space, world.registry);
  const npcs = npcBodies(space);
  return { world, spaceId, collision, npcs, chamber, starts: starts((point) => canStand(collision, point, npcs, KEEPS_OFF_THINGS)) };
}

/** An empty square of ground holding the spawns given, the party starting side by side at `start`. */
function syntheticGround(side: number, monsterSpawns: MonsterSpawn[], start: Point): Ground {
  const sector = makeSector('Chamber', { size: { width: side, depth: side }, monsterSpawns });
  return groundOf(makeWorld([sector]), sector, undefined, () => [0, 1, -1, 2, -2].map((place) => ({ x: start.x + place * START_GAP, z: start.z })));
}

function singleSpawn(kindId: MonsterKindId, at: Point, eliteChance: number): MonsterSpawn {
  return { id: `${kindId}-${at.x}-${at.z}`, kind: kindId, ...at, width: 0, depth: 0, maxAlive: 1, eliteChance, respawnSeconds: NO_REFILL_SECONDS };
}

/** The committed sector a boss rests in, alone in its world and keeping no other nightmare. */
function lairGround(kindId: MonsterKindId): Ground {
  const lair = [...committed().values()].find((sector) => sector.monsterSpawns.some((spawn) => spawn.kind === kindId));
  if (lair === undefined) throw new Error(`no sector keeps a ${kindId}`);
  const spawn = lair.monsterSpawns.find((candidate) => candidate.kind === kindId)!;
  const chamber = spawnArea(lair, spawn);
  const sector: Sector = { ...lair, monsterSpawns: [{ ...spawn, respawnSeconds: NO_REFILL_SECONDS }] };
  // Where the party stands as a boss first charges decides which rock that charge finds, so one who charges is met where his door lets them in.
  const arrival = rotationMoves(kindId)?.charge !== undefined ? resolveDoor(lair, lair.doors[0]!, registry())?.arrival : undefined;
  return groundOf(makeWorld([sector], registry()), sector, chamber, (stands) => chamberStarts(chamber, stands, arrival));
}

/**
 * Points of the chamber to start from, apart from each other: those nearest `arrival`, or without one, those
 * nearest the point farthest from the chamber's center.
 */
function chamberStarts(chamber: Rect, stands: (point: Point) => boolean, arrival: Point | undefined): Point[] {
  const center = rectCenter(chamber);
  const points: Point[] = [];
  for (let x = chamber.x + 0.25; x < chamber.x + chamber.width; x += 0.25) {
    for (let z = chamber.z + 0.25; z < chamber.z + chamber.depth; z += 0.25) if (stands({ x, z })) points.push({ x, z });
  }
  const first = arrival ?? points.reduce((best, point) => (distance(point, center) > distance(best, center) ? point : best));
  const starts: Point[] = [];
  for (const point of points.sort((one, other) => distance(one, first) - distance(other, first))) {
    if (starts.every((start) => distance(start, point) >= START_GAP)) starts.push(point);
    if (starts.length === MOST_DREAMERS) break;
  }
  return starts;
}

const NEVER: RandomSource = { nextUInt32: () => 0xffff_ffff };

/** The nightmare standing in its space, on a clock the caller advances: a boss in its committed lair, any other in a synthetic chamber. */
function balanceEncounter(encounter: Encounter, seed: number) {
  const { kindId, trait } = encounter;
  const ground = groundNamed(`${kindId} ${trait === undefined ? '' : 'elite'}`, () => {
    if (isBossKindId(kindId)) return lairGround(kindId);
    const middle = { x: CHAMBER_METERS / 2, z: CHAMBER_METERS / 2 };
    return syntheticGround(CHAMBER_METERS, [singleSpawn(kindId, middle, trait === undefined ? 0 : 1)], { x: middle.x, z: middle.z + START_METERS });
  });
  return openGround(ground, seed, trait);
}

/** The ground's space with every spawn filled, each random stream its own by the seed, its rolls paired (`PairedRolls`), and an elite's rolls fixed to the trait. */
function openGround(ground: Ground, seed: number, trait?: EliteTraitId) {
  const stream = (name: string): RandomSource => seededRandom(hashString(`${seed}/${name}`));
  const rolls = new PairedRolls(seed);
  const { clock, space } = makeClockedSpace(ground.world, ground.spaceId, {
    random: rolls,
    critRandom: rolls.crits,
    lootRandom: stream('loot'),
    eliteRandom: trait === undefined ? NEVER : traitRoll(trait),
    wanderRandom: stream('wander'),
    speechRandom: stream('speech'),
  });
  clock.ms = FIRST_FILL_MS;
  space.step(0);
  return { clock, space, ground, rolls };
}

/** When every spawn has filled for the first time. */
const FIRST_FILL_MS = 60_000;

/**
 * The space's `random`, and its `critRandom` as `crits`, each roll drawn from a stream of its own by
 * the source, the `SpaceActor` method that rolls it, and the fight of the run it falls in: a
 * dreamer's swings apart from a nightmare's strikes and a Shade's, and a swing's critical strike
 * apart from whether it lands. So two builds fighting from one seed meet the same rolls, the third swing of a fight
 * landing for both or for neither, however differently their fights are timed, and a comparison of
 * them measures what tells them apart rather than two runs' luck. One stream would hand its rolls out
 * in the order they fall, which the first difference of timing reshuffles for the rest of the run.
 */
class PairedRolls implements RandomSource {
  /** The nightmares driven off so far, so each fight of a run starts on rolls of its own. */
  fight = 0;
  private readonly seed: number;
  private readonly streams = new Map<string, RandomSource>();

  constructor(seed: number) {
    this.seed = seed;
  }

  /** The space's `critRandom`, paired as its `random` is. */
  readonly crits: RandomSource = { nextUInt32: () => this.draw('crit') };

  nextUInt32(): number {
    return this.draw('random');
  }

  private draw(source: string): number {
    // The stack is the one place a roll says who rolls it.
    const roller = getCallSites(ROLL_DEPTH).find(({ scriptName }) => scriptName.endsWith('spaceActor.ts'))?.functionName;
    const key = `${source}/${roller}/${this.fight}`;
    let stream = this.streams.get(key);
    if (stream === undefined) {
      stream = seededRandom(hashString(`${this.seed}/${key}`));
      this.streams.set(key, stream);
    }
    return stream.nextUInt32();
  }
}

/** How deep in a roll's stack the method that rolls it lies at most: below `draw`, `nextUInt32`, and the `random.ts` helper that calls it. */
const ROLL_DEPTH = 5;

/** A frame a dreamer of the party was sent: when, in seconds since the party came, and whom, by their place in the party. */
export interface SeenFrame {
  at: number;
  dreamer: number;
  message: SomnioMessage;
}
/** Called with every frame as it is sent, and by a chain with which of its fights, from 0, it is of. */
export type FrameWatcher = (frame: SeenFrame, fight: number) => void;

/** The entity id of the dreamer at a place in the party, from 0. */
export function dreamerId(place: number): string {
  return `dreamer-${place + 1}`;
}

/** A nightmare as the frames show it. */
interface SeenNightmare extends Body {
  id: string;
  kindId: MonsterKindId;
  elite: boolean;
  standing: boolean;
  summoned: boolean;
  /** Whom it last struck at. */
  struck: string | undefined;
  /** Its health, a share of its maximum, as the last `vitals` of it showed, which only its targeter is sent. */
  health: number;
}

/** A Shadecaller's Shade as the frames show it, its Health a share of its maximum. */
interface SeenShade {
  id: string;
  health: number;
}

interface SeenCast extends TelegraphMessage {
  /** When it was first seen. */
  seenAt: number;
  /** When it strikes, or a line its caster runs down begins to be run. */
  endsAt: number;
  /** When it is gone: as it strikes, or once its caster or its wave has run it. */
  goneAt: number;
}

/** What is done with each frame that matters, by its tag; a tag left out is passed over. */
type FrameReaders = { [T in SomnioMessage['tag']]?: (payload: Extract<SomnioMessage, { tag: T }>['payload']) => void };

function read(readers: FrameReaders, message: SomnioMessage): void {
  (readers[message.tag] as ((payload: SomnioMessage['payload']) => void) | undefined)?.(message.payload);
}

/** How far each step moves the clock on. */
export const STEP_SECONDS = 0.05;
/** The steps between two `moves` flushes, a tenth of a second. */
const FLUSH_STEPS = 2;
/** The time between two reports of a walk. */
const REPORT_MS = 300;

/** Hands each frame on as it is sent and holds none. */
class WatchedOutbox extends ConnectionOutbox {
  private readonly see: (frame: string) => void;

  constructor(see: (frame: string) => void) {
    super(1);
    this.see = see;
  }

  override send(frame: string): void {
    this.see(frame);
  }
}

/** A party in a space, what its frames have shown it, and the steps of the clock it fights through. */
class Battle {
  readonly clock: { ms: number };
  readonly space: SpaceActor;
  readonly ground: Ground;
  readonly rolls: PairedRolls;
  readonly policy: EncounterPolicy;
  readonly resting: boolean;
  /** Whether the party harms the nightmares, or only holds them and mends. */
  readonly strikes: boolean;
  readonly conduct: Conduct;
  readonly dreamers: ScriptedDreamer[];
  readonly nightmares = new Map<string, SeenNightmare>();
  readonly casts = new Map<string, SeenCast>();
  /** When each kind of telegraph was last cast. */
  private readonly castAt = new Map<TelegraphKind, number>();
  /** The tide on the beach the fight is held on, and when it was told of. */
  private tide: (TideMessage & { toldAt: number }) | undefined;
  /** Each dreamer's standing Shade, by the dreamer's entity id. */
  readonly shades = new Map<string, SeenShade>();
  /** When each effect each entity holds ends. */
  readonly effects = new Map<string, Map<EffectId, number>>();
  /** The nightmares driven off, but for a boss's summons. */
  drivenOff = 0;
  /** When the fight began: the first notice, blow, or ability at a nightmare. */
  begunAt: number | undefined;
  /** The ground's collision and placements as they stand now, once a fight has brought rocks down. */
  collision: SpaceCollision;
  placements: readonly Placement[];
  private readonly cameAt: number;
  /** Who takes each bud and each nurse. */
  private readonly takers = new Map<string, ScriptedDreamer>();
  private steps = 0;

  constructor(
    { clock, space, ground, rolls }: { clock: { ms: number }; space: SpaceActor; ground: Ground; rolls: PairedRolls },
    party: readonly Build[],
    pools: readonly Energy[],
    options: {
      policy: EncounterPolicy;
      resting?: boolean;
      strikes?: boolean | undefined;
      plays?: readonly Play[] | undefined;
      conduct?: Conduct | undefined;
      watch?: ((frame: SeenFrame) => void) | undefined;
    },
  ) {
    this.clock = clock;
    this.space = space;
    this.ground = ground;
    this.collision = ground.collision;
    this.placements = ground.world.spaces.get(ground.spaceId)!.sectors[0]!.placements;
    this.rolls = rolls;
    this.policy = options.policy;
    this.resting = options.resting ?? false;
    this.strikes = options.strikes ?? true;
    this.conduct = options.conduct ?? 'heeds';
    this.cameAt = clock.ms;
    this.dreamers = party.map((build, place) => new ScriptedDreamer(this, build, place, pools[place]!, options.plays?.[place] ?? 'sequence'));
    for (const dreamer of this.dreamers) {
      const { id, place, build, energy } = dreamer;
      const outbox = new WatchedOutbox((frame) => {
        // Every dreamer sees the same world, so the first's frames stand for all but what each is told alone.
        if (place !== 0 && options.watch === undefined && !OWN_FRAME.test(frame)) return;
        const message = JSON.parse(frame) as SomnioMessage;
        read(dreamer.readers, message);
        if (place === 0) read(this.readers, message);
        options.watch?.({ at: this.seconds, dreamer: place, message });
      });
      const character = {
        ...makeCharacter(ground.starts[place]!, id, ground.spaceId),
        id,
        people: build.people,
        energy,
        progression: {
          level: build.level,
          experience: 0,
          role: build.role,
          spec: build.spec,
          talents: [...build.talents],
          bars: { [barKey(build.spec)]: build.bar },
        },
        quests: NO_QUESTS,
      };
      space.attach(character, build.inventory, outbox, 0, 'en');
    }
  }

  /** Seconds since the party came. */
  get seconds(): number {
    return (this.clock.ms - this.cameAt) / 1000;
  }

  /** Steps on until `over` or the limit, and says whether it was over in time. */
  run(over: () => boolean, limitSeconds: number): boolean {
    while (!over()) {
      if (this.seconds >= limitSeconds) return false;
      this.clock.ms += STEP_SECONDS * 1000;
      this.endCasts();
      for (const dreamer of this.dreamers) dreamer.act();
      this.space.step(STEP_SECONDS);
      this.steps += 1;
      if (this.steps % FLUSH_STEPS === 0) this.space.flushMoves();
    }
    return true;
  }

  standingDreamers(): ScriptedDreamer[] {
    return this.dreamers.filter((dreamer) => !dreamer.fallen);
  }

  standingNightmares(): SeenNightmare[] {
    return [...this.nightmares.values()].filter((nightmare) => nightmare.standing);
  }

  boss(): SeenNightmare | undefined {
    return this.standingNightmares().find((nightmare) => isBossKindId(nightmare.kindId));
  }

  holds(entityId: string, effectId: EffectId): boolean {
    return (this.effects.get(entityId)?.get(effectId) ?? 0) > this.clock.ms;
  }

  effectsOn(entityId: string): EffectId[] {
    return [...(this.effects.get(entityId) ?? [])].flatMap(([effectId, endsAt]) => (endsAt > this.clock.ms ? [effectId] : []));
  }

  /** The moves that harm, under way. */
  harming(): SeenCast[] {
    return this.casts.size === 0 ? [] : [...this.casts.values()].filter((cast) => TELEGRAPHS[cast.kind].damage > 0);
  }

  /** The buds filling, in the order they fill. */
  buds(): SeenCast[] {
    return this.casts.size === 0 ? [] : [...this.casts.values()].filter((cast) => cast.kind === 'bud').sort((one, other) => one.endsAt - other.endsAt);
  }

  /** The moves of the boss the party fights, where it keeps a rotation. */
  private get rotation(): RotationBossMoves | undefined {
    const boss = this.boss();
    return boss === undefined ? undefined : rotationMoves(boss.kindId);
  }

  /** The seconds until the boss next casts the telegraph, by its rhythm since it last cast it or since the fight began, none once it is due, or `undefined` where it keeps none. */
  secondsToBeat(kind: TelegraphKind): number | undefined {
    const moves = this.rotation;
    if (moves === undefined || this.begunAt === undefined) return undefined;
    const beat = moves.beats.find((candidate) => candidate.act === 'cast' && candidate.telegraph === kind);
    if (typeof beat?.at !== 'number') return undefined;
    const last = this.castAt.get(kind);
    const due = last === undefined ? this.begunAt + moves.firstCycleSeconds + beat.at : last + moves.cycleSeconds;
    return Math.max(0, due - this.seconds);
  }

  /** Where the rocks the boss may be lured into stand. */
  standingRocks(): Point[] {
    const rocks = this.lure?.rocks;
    return rocks === undefined ? [] : this.placements.filter(({ modelId }) => rockStands(rocks, modelId));
  }

  /** The charge the boss may be lured into rock by. */
  get lure(): BossCharge | undefined {
    return this.rotation?.charge;
  }

  /** The rules of the tide the party fights in, by the boss that keeps the beach. */
  private get tideRules(): BossTide | undefined {
    return this.rotation?.tide;
  }

  /** Whether the sea harms whoever stands at the point, or will once the tide stands where it is going. */
  inSea(point: Point): boolean {
    const { tide, tideRules: rules } = this;
    if (tide === undefined || rules === undefined) return false;
    const meters = Math.min(tide.to, tideAt(tide.meters, tide.to, rules.metersPerSecond, (this.clock.ms - tide.toldAt) / 1000));
    return shoreMeters(rules.beach, tide, point) > meters + rules.wadeMeters;
  }

  /**
   * Who lures a charge: a dreamer alone, or the last of a party's standing dreamers whom the boss did not
   * strike at last.
   */
  lurer(): ScriptedDreamer | undefined {
    const standing = this.standingDreamers();
    const struck = this.boss()?.struck;
    return standing.findLast((dreamer) => dreamer.id !== struck) ?? standing[0];
  }

  /** Who goes to the bud or the nurse: of the standing dreamers with the fewest to go to, the nearest, until they fall. */
  takerOf(id: string, at: Point): ScriptedDreamer | undefined {
    const taker = this.takers.get(id);
    if (taker !== undefined && !taker.fallen) return taker;
    const taken = (dreamer: ScriptedDreamer): number => [...this.takers].filter(([other, by]) => by === dreamer && this.underWay(other)).length;
    const [chosen] = this.standingDreamers().sort((one, other) => taken(one) - taken(other) || distance(one.at, at) - distance(other.at, at));
    if (chosen !== undefined) this.takers.set(id, chosen);
    return chosen;
  }

  private underWay(id: string): boolean {
    return this.casts.has(id) || this.nightmares.get(id)?.standing === true;
  }

  private readonly readers: FrameReaders = {
    entity: ({ id, kind, characterModelId, x, z, radius, rank, summonedBy, condition, ownerId }) => {
      if (kind === 'summon' && ownerId !== undefined) this.shades.set(ownerId, { id, health: 1 });
      if (kind !== 'monster') return;
      const kindId = MONSTER_KIND_IDS.find((candidate) => MONSTER_KINDS[candidate].characterModelId === characterModelId)!;
      const standing = condition !== 'fallen';
      this.nightmares.set(id, {
        id,
        kindId,
        x,
        z,
        radius,
        elite: rank === 'elite',
        standing,
        summoned: summonedBy !== undefined,
        struck: undefined,
        health: 1,
      });
    },
    moves: ({ moves }) => {
      for (const { id, x, z } of moves) {
        const nightmare = this.nightmares.get(id);
        if (nightmare !== undefined) Object.assign(nightmare, { x, z });
      }
    },
    vitals: ({ entityId, health }) => {
      const nightmare = this.nightmares.get(entityId);
      if (nightmare !== undefined) nightmare.health = health;
    },
    condition: ({ entityId, condition }) => {
      const nightmare = this.nightmares.get(entityId);
      if (nightmare === undefined || !nightmare.standing || condition !== 'fallen') return;
      nightmare.standing = false;
      if (!nightmare.summoned) {
        this.drivenOff += 1;
        this.rolls.fight = this.drivenOff;
      }
      for (const cast of this.casts.values()) if (cast.casterId === entityId) this.casts.delete(cast.id);
    },
    leave: ({ entityId }) => {
      this.nightmares.delete(entityId);
      for (const [ownerId, shade] of this.shades) if (shade.id === entityId) this.shades.delete(ownerId);
    },
    telegraph: (cast) => {
      const endsAt = this.clock.ms + cast.seconds * 1000;
      const { runs, rolls } = telegraph(cast.kind);
      const reach = cast.reach ?? 0;
      const runSeconds = runs !== undefined ? reach / runs.metersPerSecond : rolls !== undefined ? waveSeconds(reach, rolls.metersPerSecond) : 0;
      this.castAt.set(cast.kind, this.seconds);
      this.casts.set(cast.id, { ...cast, seenAt: this.clock.ms, endsAt, goneAt: endsAt + runSeconds * 1000 });
    },
    tide: (tide) => {
      this.tide = { ...tide, toldAt: this.clock.ms };
    },
    placements: ({ placements }) => {
      const { world, spaceId } = this.ground;
      const space = world.spaces.get(spaceId)!;
      this.placements = this.placements.map((held) => placements.find(({ id }) => id === held.id) ?? held);
      this.collision = buildSpaceCollision({ ...space, sectors: [{ ...space.sectors[0]!, placements: [...this.placements] }] }, world.registry);
    },
    effects: ({ entityId, effects }) =>
      this.effects.set(
        entityId,
        new Map(effects.map(({ effectId, seconds }) => [effectId as EffectId, this.clock.ms + (seconds ?? Number.POSITIVE_INFINITY) * 1000])),
      ),
    blow: ({ attackerId, targetId }) => {
      const striker = this.nightmares.get(attackerId);
      if (striker !== undefined) striker.struck = targetId;
      this.begunAt ??= this.seconds;
    },
    notice: () => {
      this.begunAt ??= this.seconds;
    },
    ability: ({ targetId }) => {
      if (targetId !== undefined && this.nightmares.has(targetId)) this.begunAt ??= this.seconds;
    },
  };

  /** Forgets the telegraphs that have struck or filled. */
  private endCasts(): void {
    for (const cast of this.casts.values()) if (cast.goneAt < this.clock.ms) this.casts.delete(cast.id);
  }
}

/** The frames a dreamer is sent that tell of themselves, and the blows, which tell when their swing is due. */
const OWN_FRAME = /^\{"tag":"(energy|cooldowns|ability|vitals|progression|blow)"/;

/** The shares of health a Healer begins and stops mending at. A Moonmender waits for Mercy's line, below which a Mend gives more. */
const MENDS_FROM = 0.6;
const MENDS_TO = 0.9;
/** The share of each pool a party rests to. */
const RESTED_SHARE = 0.7;
/** How long before a strike a dreamer means to be out of its area, and before a bud fills to be in it. */
const SPARE_SECONDS = 0.75;
/** How long a dreamer allows for breaking a nurse once beside it. */
const BREAK_SECONDS = 7;
/** How far from contact a dreamer walks up to a body. */
const BESIDE_METERS = 0.1;
/** How far from the way to their foe a dreamer may face before they turn to it. */
const FACING_DEGREES = 30;
/** How far within Dream-Bolt's range a Mystic who stands back walks up to their foe. */
const STANDS_BACK_METERS = 1;
/** How many meters nearer to their foe one who fights from afar would rather stand than walk another. */
const STANDS_NEARER_PER_METER = 0.4;
/** How far a Mystic keeps from a nightmare they have bound. */
const KEEPS_OFF_METERS = 2.5;

/**
 * How a dreamer uses their abilities: `sequence` each as soon as it is called for, and `nowAndThen`
 * one at most every `NOW_AND_THEN_SECONDS`, swinging slot 1 meanwhile, as a player who mostly
 * leaves their bar be.
 */
export type Play = 'sequence' | 'nowAndThen';
const NOW_AND_THEN_SECONDS = 10;

/**
 * What a party does of a boss's moves: `heeds` them, stepping out of each and luring a charge into
 * rock; `ignores` them, fighting on where they stand and leaving its nurses and buds be; keeps `lockedOn` it, stepping out of each
 * where it can but never turning from it, so it backs away at half pace and leads it nowhere; or heeds them from `afar`, each
 * who fights at range as far off as the chamber and their range let them.
 */
export type Conduct = 'heeds' | 'ignores' | 'lockedOn' | 'afar';
/** How long a dreamer takes to see a warning for what it is before they set out. */
const REACTION_SECONDS = 0.7;
/**
 * How far a dreamer in a fight keeps their center from what stands still. The game lets them come as near as
 * `playerSlimRadius`, but one with a foe on them does not press through the crack behind a pillar.
 */
const KEEPS_OFF_THINGS = SOMNIO_CONSTANTS.playerRadius;
/** How far past the edge of a strike's area a dreamer steps. */
const REFUGE_CLEAR_METERS = 0.15;
/** How long before a charge is cast one who lures it means to stand at the rock, so a boss after them has followed. */
const LURES_AHEAD_SECONDS = 2.5;
/** How far from a rock's middle one who lures a charge stands, 0.8 m off its face. */
const LURE_METERS = 1.4;
/** How far from its boss a rock lies at least for one to stand between them. */
const LURE_ROOM_METERS = 3;

/** What leaves an ability waiting rather than unwanted: its Spirit or its cooldown, or a Shade to fall or to stand. */
const WAITS_FOR: readonly AbilityRefusal[] = ['cost', 'cooldown', 'summoned', 'unsummoned'];

/** Where a dreamer walks to, and how fast. */
interface Walk {
  to: Point;
  gait: Gait;
}

/** One dreamer of a party: what they know of themselves, and what they do each step. */
class ScriptedDreamer {
  readonly id: string;
  readonly place: number;
  readonly build: Build;
  at: Point;
  energy: Energy;
  foe: SeenNightmare | undefined;
  healthGained = 0;
  healthLost = 0;
  experience = 0;
  /** The seconds of the fight they had a foe in it, which the measures below are shares of. */
  measuredSeconds = 0;
  /** The seconds of the fight they had nothing on their bar to press, every ability of it waiting (`WAITS_FOR`). */
  idleSeconds = 0;
  /** The seconds of the fight every ability on their bar that harms or heals waited (`harmsOrHeals`), or none was on it. */
  gapSeconds = 0;
  /** The seconds of the fight they were off balance: stumbling, or with their swing due at their foe in reach and less Balance than it costs. */
  offBalanceSeconds = 0;
  private readonly battle: Battle;
  private readonly play: Play;
  private readonly rotation: readonly RotationRule[];
  private readonly stats: Stats;
  private readonly swing: Swing | undefined;
  /** The bonuses of the set steps they wear enough of. */
  private readonly bonuses: SetBonuses;
  private progress: LevelProgress;
  /** When their next swing of the main hand is due, by the last one they made. */
  private swingDueAt = 0;
  /** What their own last blows leave for their next swing, as their `blow` frames show it (`footingAfterBlow`). */
  private footing: SwingFooting = FRESH_FOOTING;
  /** Whether they swing at their foe. */
  private attacking = false;
  private abilityUsedAt = Number.NEGATIVE_INFINITY;
  /** Whether the space is handling an ability of theirs, so each blow of theirs it shows is that ability's, no swing. */
  private usingAbility = false;
  private facing = 0;
  private target: string | undefined;
  private mending = false;
  private raising: ScriptedDreamer | undefined;
  private channeling = false;
  private globalReadyAt = 0;
  private readyAt: Partial<Record<AbilityId, number>> = {};
  /** Since when they have walked without a report of it. */
  private walkingSince: number | undefined;
  private leap: { to: Point; metersPerSecond: number } | undefined;
  private refuge: Point | undefined;
  /** The rock they mean to lure the next charge into. */
  private lureRock: Point | undefined;

  constructor(battle: Battle, build: Build, place: number, energy: Energy, play: Play) {
    this.battle = battle;
    this.id = dreamerId(place);
    this.place = place;
    this.build = build;
    this.play = play;
    this.rotation = battle.resting ? [] : rotationFor(build.spec ?? build.role).filter(({ abilityId }) => battle.strikes || harmless(abilityId));
    this.stats = countingStats(build.inventory.equipped, build);
    this.swing = swingFor(countingEquipment(build.inventory.equipped, build.level).mainHand, this.stats);
    this.bonuses = countingSetBonuses(build.inventory.equipped, { role: build.role, spec: build.spec, level: build.level });
    this.progress = { level: build.level, experience: 0 };
    this.at = battle.ground.starts[place]!;
    this.energy = energy;
  }

  get fallen(): boolean {
    return this.energy.healthCurrent <= 0;
  }

  get alone(): boolean {
    return this.battle.dreamers.length === 1;
  }

  healthShare(): number {
    return poolShare(this.energy.healthCurrent, this.energy.healthMax);
  }

  balanceShare(): number {
    return poolShare(this.energy.balanceCurrent, this.energy.balanceMax);
  }

  rested(): boolean {
    const { healthCurrent, healthMax, balanceCurrent, balanceMax, spiritCurrent, spiritMax } = this.energy;
    return healthCurrent >= RESTED_SHARE * healthMax && balanceCurrent >= RESTED_SHARE * balanceMax && spiritCurrent >= RESTED_SHARE * spiritMax;
  }

  readonly readers: FrameReaders = {
    energy: (energy) => {
      this.healthGained += Math.max(0, energy.healthCurrent - this.energy.healthCurrent);
      this.healthLost += Math.max(0, this.energy.healthCurrent - energy.healthCurrent);
      const stood = !this.fallen;
      this.energy = energy;
      if (!stood || !this.fallen) return;
      this.leap = undefined;
      this.walkingSince = undefined;
      this.channeling = false;
    },
    cooldowns: ({ globalSeconds, cooldowns }) => {
      const now = this.battle.clock.ms;
      this.globalReadyAt = now + globalSeconds * 1000;
      this.readyAt = Object.fromEntries(cooldowns.map(({ abilityId, seconds }) => [abilityId, now + seconds * 1000]));
    },
    ability: ({ entityId, phase }) => {
      if (entityId === this.id && phase !== undefined) this.channeling = phase === 'start';
    },
    vitals: ({ entityId, health }) => {
      const { shade } = this;
      if (entityId === shade?.id) shade.health = health;
    },
    progression: (progress) => {
      this.experience += experienceBetween(this.progress, progress);
      this.progress = { level: progress.level, experience: progress.experience };
    },
    blow: (blow) => {
      const swing = !this.usingAbility;
      if (swing && blow.attackerId === this.id && blow.hand === undefined && this.swing !== undefined)
        this.swingDueAt = this.battle.clock.ms + this.swing.seconds * 1000;
      this.footing = footingAfterBlow(this.footing, blow, this.id, swing, this.build.talents);
    },
  };

  /** Their standing Shade, or `undefined` while none stands. */
  get shade(): SeenShade | undefined {
    return this.battle.shades.get(this.id);
  }

  /** A step: an ability where one is called for, slot 1 on whom it should be, and a walk or a turn. */
  act(): void {
    this.at = this.battle.space.positionOf(this.id)!;
    if (this.fallen) return;
    this.foe = this.chooseFoe();
    this.measure();
    if (this.leap !== undefined) {
      this.walk(this.leap.to, 'run', this.leap.metersPerSecond);
      return;
    }
    this.useAbility();
    if (this.leap !== undefined) return;
    this.useSlotOne();
    this.move();
  }

  /** Counts the step of the fight toward its measures: whether they had nothing to press, nothing that harms or heals, and whether they were off balance. */
  private measure(): void {
    if (this.battle.begunAt === undefined || this.foe === undefined) return;
    this.measuredSeconds += STEP_SECONDS;
    if (this.waits(() => true)) this.idleSeconds += STEP_SECONDS;
    if (this.waits(harmsOrHeals)) this.gapSeconds += STEP_SECONDS;
    if (this.offBalance(this.foe)) this.offBalanceSeconds += STEP_SECONDS;
  }

  /** Whether every ability on their bar that `counts` waits (`WAITS_FOR`), the global cooldown aside, while no channel of theirs is under way. */
  private waits(counts: (abilityId: AbilityId) => boolean): boolean {
    if (this.channeling) return false;
    const state = { ...this.abilityState(), globalReadyAt: 0 };
    return this.build.bar.every((abilityId) => {
      const refusal = abilityId === undefined || !counts(abilityId) ? 'untaught' : abilityRefusal(state, abilityId, undefined);
      return refusal === 'untaught' || (refusal !== undefined && WAITS_FOR.includes(refusal));
    });
  }

  /** Whether they stumble, or their swing at the foe is due and the foe in reach, but they hold less Balance than it costs, so it is short or waits. */
  private offBalance(foe: SeenNightmare): boolean {
    if (this.holds('stumbling')) return true;
    if (!this.attacking || this.swing === undefined || this.battle.clock.ms < this.swingDueAt || !this.inTouch(foe)) return false;
    const { mainHand } = countingEquipment(this.build.inventory.equipped, this.build.level);
    const free = swingFreed('mainHand', this.footing, this.build.talents, this.battle.effectsOn(this.id));
    const swing = swingAllowed([], mainHand, this.stats, this.energy.balanceCurrent, free, this.swing);
    return swing === undefined || swing.short === true;
  }

  /** The nightmare they fight: a nurse it is time to break, else by the policy a boss's summons, else the one they are on, else the nearest. */
  private chooseFoe(): SeenNightmare | undefined {
    const standing = this.battle.standingNightmares();
    const fought = standing.filter((nightmare) => !nightmare.summoned);
    if (this.battle.policy.summons === 'intercept') {
      if (this.battle.conduct === 'ignores') return this.nearest(fought);
      const due = this.nearest(standing.filter((nightmare) => nightmare.summoned && this.breaksNow(nightmare)));
      if (due !== undefined) return due;
    } else {
      const summoned = this.nearest(standing.filter((nightmare) => nightmare.summoned));
      if (summoned !== undefined) return summoned;
    }
    return fought.find((nightmare) => nightmare.id === this.foe?.id) ?? this.nearest(fought);
  }

  private nearest<B extends Point>(bodies: readonly B[]): B | undefined {
    return bodies.reduce<B | undefined>((best, body) => (best === undefined || distance(this.at, body) < distance(this.at, best) ? body : best), undefined);
  }

  /** Whether the nurse is theirs and they have to set out now to break it before it feeds its boss. */
  private breaksNow(nurse: SeenNightmare): boolean {
    const boss = this.battle.boss();
    if (boss === undefined || this.battle.takerOf(nurse.id, nurse) !== this) return false;
    if (nurse.id === this.foe?.id) return true;
    const feedsIn = distance(nurse, boss) / monsterKind(nurse.kindId).chaseMetersPerSecond;
    return feedsIn <= distance(this.at, nurse) / gaitMetersPerSecond('run') + BREAK_SECONDS;
  }

  /** Whether they and the nightmare reach each other. */
  inTouch(nightmare: SeenNightmare): boolean {
    return reaches(this.at, nightmare);
  }

  holds(effectId: EffectId): boolean {
    return this.battle.holds(this.id, effectId);
  }

  foeHolds(effectId: EffectId): boolean {
    return this.foe !== undefined && this.battle.holds(this.foe.id, effectId);
  }

  /** Whether they can leap to the point and stay a while: no strike is to land there, and a bud of theirs can wait. */
  mayLeapTo(point: Point): boolean {
    if (this.battle.harming().some((cast) => covers(cast, point))) return false;
    const bud = this.ownBud();
    return bud === undefined || (bud.endsAt - this.battle.clock.ms) / 1000 > distance(point, bud) / gaitMetersPerSecond('run') + 2 * SPARE_SECONDS;
  }

  /** The first of the buds that are theirs to fill. */
  private ownBud(): SeenCast | undefined {
    return this.battle.policy.tendsBuds && this.battle.conduct !== 'ignores'
      ? this.battle.buds().find((cast) => this.battle.takerOf(cast.id, cast) === this)
      : undefined;
  }

  /** The nightmares in touch. */
  beset(): SeenNightmare[] {
    return this.battle.standingNightmares().filter((nightmare) => this.inTouch(nightmare));
  }

  /** The standing nightmares that last struck at someone `whom` picks. */
  strikersOf(whom: (entityId: string) => boolean): SeenNightmare[] {
    return this.battle.standingNightmares().filter((nightmare) => nightmare.struck !== undefined && whom(nightmare.struck));
  }

  /** The standing dreamers of the party, the most hurt first. */
  hurtFirst(): ScriptedDreamer[] {
    return this.battle.standingDreamers().sort((one, other) => one.healthShare() - other.healthShare());
  }

  private useAbility(): void {
    if (this.channeling || this.battle.clock.ms < this.globalReadyAt) return;
    if (this.play === 'nowAndThen' && this.battle.clock.ms < this.abilityUsedAt + NOW_AND_THEN_SECONDS * 1000) return;
    for (const { abilityId, aim } of this.rotation) {
      const aimed = aim(this);
      const used = ABILITIES[abilityId];
      if (aimed === undefined || !this.mayUse(abilityId, aimed)) continue;
      if (used.aim === 'enemy' || used.aim === 'ally') this.take(aimed);
      const foe = this.battle.nightmares.get(aimed);
      this.usingAbility = true;
      this.battle.space.handleUseAbility(abilityId, this.id);
      this.usingAbility = false;
      this.abilityUsedAt = this.battle.clock.ms;
      if (used.does.kind === 'leap' && foe !== undefined && this.battle.clock.ms < this.globalReadyAt) {
        this.walkingSince = this.battle.clock.ms;
        this.leap = { to: leapEnd(this.body(), foe, used.range), metersPerSecond: used.does.metersPerSecond };
      }
      return;
    }
  }

  private body(): AbilityBody {
    return { ...this.at, radius: SOMNIO_CONSTANTS.playerRadius, kind: 'dreamer', fallen: this.fallen };
  }

  private mayUse(abilityId: AbilityId, aimed: string): boolean {
    const nightmare = this.battle.nightmares.get(aimed);
    const target: AbilityBody | undefined =
      nightmare === undefined
        ? this.battle.dreamers.find((dreamer) => dreamer.id === aimed)?.body()
        : { x: nightmare.x, z: nightmare.z, radius: nightmare.radius, kind: 'nightmare', fallen: false };
    return abilityAllowed(this.abilityState(), abilityId, target) !== undefined;
  }

  /** What the rules read of them to judge an ability use now. */
  private abilityState(): AbilityState<AbilityBody> {
    const { npcs } = this.battle.ground;
    const { collision } = this.battle;
    return {
      caster: this.body(),
      build: this.build,
      hands: this.build.inventory.equipped,
      quests: [],
      energy: this.energy,
      now: this.battle.clock.ms,
      globalReadyAt: this.globalReadyAt,
      readyAt: this.readyAt,
      bonuses: this.bonuses,
      channeling: this.channeling,
      dragging: false,
      summoned: this.shade !== undefined,
      leapsFrom: this.at,
      clearLine: (from: Point, to: Point) => straightLegClear(collision, from, to, npcs),
    };
  }

  private take(targetId: string): void {
    if (this.target === targetId) return;
    this.target = targetId;
    this.battle.space.handleTarget(targetId, this.id);
  }

  /** Slot 1 on the dreamer they mend, else on their foe, unless they leave their foe to their Shade. */
  private useSlotOne(): void {
    const mended = this.chooseMended();
    const targetId = mended?.id ?? this.foe?.id;
    if (targetId === undefined) return;
    this.take(targetId);
    this.attacking = mended === undefined && this.battle.strikes && !this.keepsBack();
    this.battle.space.handleEngage(mended !== undefined || this.attacking, this.id);
  }

  /** Whether they leave the fighting to their Shade, standing back to bolt what it fights: a Shadecaller while their Shade stands. */
  keepsBack(): boolean {
    return this.build.spec === 'mystic-summoner' && this.shade !== undefined;
  }

  /** Whom a Healer raises or mends now, the fallen first, then the most hurt until they are nearly whole. */
  private chooseMended(): ScriptedDreamer | undefined {
    if (this.build.role !== 'healer') return undefined;
    const spirit = this.energy.spiritCurrent;
    if (this.raising?.fallen !== true) {
      const begins = raises(this.build.talents) && spirit >= COMBAT.raise.spiritCost;
      this.raising = begins ? this.battle.dreamers.find((dreamer) => dreamer.fallen) : undefined;
    }
    if (this.raising !== undefined) return this.raising;
    const mostHurt = this.hurtFirst()[0]!;
    const [from, to] = this.battle.resting ? [RESTED_SHARE, RESTED_SHARE] : [this.build.spec === 'healer-mender' ? PATHS.mercy.below : MENDS_FROM, MENDS_TO];
    this.mending = spirit >= COMBAT.mend.spiritCost && mostHurt.healthShare() < (this.mending ? to : from);
    return this.mending ? mostHurt : undefined;
  }

  /** Walks where they should stand, or stands and faces their foe. Out of a strike's way comes before everything. */
  private move(): void {
    const escape = this.escape();
    if (escape === undefined && this.channeling) {
      this.walkingSince = undefined;
      return;
    }
    const walk = escape ?? this.goal();
    if (walk === undefined || distance(this.at, walk.to) < 1e-6) {
      this.walkingSince = undefined;
      this.faceFoe();
      return;
    }
    this.walk(walk.to, walk.gait);
  }

  /** The way out of a strike that would catch them, once it is time to take it. */
  private escape(): Walk | undefined {
    if (this.battle.conduct === 'ignores') return undefined;
    const harming = this.battle.harming().filter((cast) => this.battle.clock.ms >= cast.seenAt + REACTION_SECONDS * 1000);
    const covering = harming.filter((cast) => covers(cast, this.at));
    if (covering.length === 0) {
      this.refuge = undefined;
      return this.outOfSea();
    }
    this.refuge ??= this.nearestRefuge(harming);
    if (this.refuge === undefined) return undefined;
    return this.inTime(this.refuge, Math.min(...covering.map((cast) => cast.endsAt)));
  }

  /** The way up the beach out of the sea, for one who stands in it. */
  private outOfSea(): Walk | undefined {
    if (!this.battle.inSea(this.at)) return undefined;
    const to = this.nearestRefuge([]);
    return to === undefined ? undefined : { to, gait: 'run' };
  }

  /** The run to a point they mean to stand on by `deadline`, once it is time to set out. */
  private inTime(to: Point, deadline: number): Walk | undefined {
    const left = (deadline - this.battle.clock.ms) / 1000;
    if (left > distance(this.at, to) / this.pace(to, this.gaitNow('run')) + SPARE_SECONDS) return undefined;
    return { to, gait: 'run' };
  }

  /** The nearest point they can run straight to, clear of every nightmare's body and of the sea, that no strike under way covers. In a boss's fight it lies in its chamber, but for one who fights from `afar`, whom the edge may be nearer to. */
  private nearestRefuge(harming: readonly SeenCast[]): Point | undefined {
    const { npcs, chamber } = this.battle.ground;
    const { collision } = this.battle;
    const within = this.battle.conduct === 'afar' ? undefined : chamber;
    for (let away = 0.25; away <= 12; away += 0.25) {
      for (let turn = 0; turn < 24; turn += 1) {
        const radians = (turn * Math.PI) / 12;
        const point = { x: this.at.x + Math.sin(radians) * away, z: this.at.z + Math.cos(radians) * away };
        if ((within !== undefined && !rectContains(within, point)) || this.battle.inSea(point)) continue;
        if (
          harming.some((cast) => around(point, REFUGE_CLEAR_METERS).some((near) => covers(cast, near))) ||
          !canStand(collision, point, npcs, KEEPS_OFF_THINGS)
        )
          continue;
        if (!straightLegClear(collision, this.at, point, npcs, KEEPS_OFF_THINGS)) continue;
        if (this.battle.standingNightmares().every((body) => distance(body, point) >= body.radius + SOMNIO_CONSTANTS.playerRadius)) return point;
      }
    }
    return undefined;
  }

  /** The walk to where they want to stand, unless a strike is still to come there. */
  private goal(): Walk | undefined {
    const walk = this.budToTend() ?? this.toLure() ?? this.besideMended() ?? this.besideFoe();
    if (this.battle.conduct === 'ignores') return walk;
    return walk !== undefined && this.battle.harming().some((cast) => covers(cast, walk.to) && !covers(cast, this.at)) ? undefined : walk;
  }

  /** The walk into the first of their buds to fill, once it is time to go there. */
  private budToTend(): Walk | undefined {
    const bud = this.ownBud();
    if (bud === undefined) return undefined;
    const inside = this.towards(bud, TELEGRAPHS.bud.area.radius - BESIDE_METERS);
    return this.inTime(inside?.to ?? this.at, bud.endsAt);
  }

  /**
   * The walk to where a charge soon to be cast at them runs into rock: alone, before the standing
   * rock nearest the boss, which follows them there, and in a party behind it, the farthest from it.
   */
  private toLure(): Walk | undefined {
    const boss = this.battle.boss();
    const castIn = this.battle.lure === undefined ? undefined : this.battle.secondsToBeat('charge');
    if (this.battle.conduct !== 'heeds' || boss === undefined || castIn === undefined || this.battle.lurer() !== this) return undefined;
    const away = (rock: Point): number => distance(rock, boss);
    const rocks = this.battle.standingRocks().sort((one, other) => away(one) - away(other));
    // One he stands at leaves no room before it.
    const rock = rocks.find((candidate) => candidate === this.lureRock || away(candidate) >= LURE_ROOM_METERS);
    this.lureRock = undefined;
    if (rock === undefined) return undefined;
    const to = pointToward(rock, boss, this.alone ? LURE_METERS : -LURE_METERS);
    if (castIn > distance(this.at, to) / this.pace(to, 'run') + LURES_AHEAD_SECONDS) return undefined;
    this.lureRock = rock;
    return { to, gait: 'run' };
  }

  private besideMended(): Walk | undefined {
    const mended = this.battle.dreamers.find((dreamer) => dreamer.id === this.target && dreamer !== this);
    if (mended === undefined) return undefined;
    const playerReach = reachDistance(SOMNIO_CONSTANTS.playerRadius);
    const within = mended.fallen ? playerReach : scaled(COMBAT.mend.reach, takenRank(this.build.talents, 'touch'));
    return this.towards(mended.at, within - COMBAT.reachSlack + BESIDE_METERS, within) ?? { to: this.at, gait: 'run' };
  }

  private besideFoe(): Walk | undefined {
    const foe = this.foe;
    if (foe === undefined) return undefined;
    const bolts = SOMNIO_CONSTANTS.playerRadius + foe.radius + ABILITIES['dream-bolt'].range;
    if (this.battle.conduct === 'afar' && this.build.role === 'mystic') return this.farFrom(foe, bolts);
    if (this.keepsBack()) {
      return this.towards(foe, bolts - STANDS_BACK_METERS, bolts);
    }
    if (this.build.role === 'mystic' && this.alone && this.foeHolds('bound')) {
      const away = distance(this.at, foe);
      if (away >= KEEPS_OFF_METERS || away === 0) return undefined;
      return { to: pointToward(foe, this.at, KEEPS_OFF_METERS), gait: 'run' };
    }
    return this.towards(foe, reachDistance(foe.radius) - COMBAT.reachSlack + BESIDE_METERS, reachDistance(foe.radius));
  }

  /**
   * The walk to where they fight their foe from as far off as they can, within `bolts` of it and inside a
   * boss's chamber, whose boss evades what comes from outside. A summon they bolt from where they stand.
   */
  private farFrom(foe: SeenNightmare, bolts: number): Walk | undefined {
    if (foe.summoned) return this.towards(foe, bolts - STANDS_BACK_METERS, bolts);
    const { npcs, chamber } = this.battle.ground;
    const keeps = bolts - STANDS_BACK_METERS;
    const stands = (point: Point): boolean =>
      (chamber === undefined || rectContains(chamber, point)) && !this.battle.inSea(point) && canStand(this.battle.collision, point, npcs, KEEPS_OFF_THINGS);
    const worth = (point: Point): number => distance(point, foe) - STANDS_NEARER_PER_METER * distance(point, this.at);
    const away = distance(this.at, foe);
    if (away >= keeps - BESIDE_METERS && away <= bolts && stands(this.at)) return undefined;
    let best = away <= bolts && stands(this.at) ? this.at : undefined;
    for (let meters = keeps; meters >= reachDistance(foe.radius); meters -= 0.5) {
      for (let turn = 0; turn < 360; turn += 11.25) {
        const point = pointAhead(foe, turn, meters);
        if (stands(point) && (best === undefined || worth(point) > worth(best) + BESIDE_METERS)) best = point;
      }
    }
    return best === undefined || best === this.at ? undefined : { to: best, gait: 'run' };
  }

  /** The walk toward the body to `stops` meters from its center, or `undefined` while they stand within `reach` of it. */
  private towards(body: Point, stops: number, reach = stops): Walk | undefined {
    return distance(this.at, body) <= reach ? undefined : { to: pointToward(body, this.at, stops), gait: 'run' };
  }

  /** Turns on the spot toward their foe once it stands too far off the way they face. */
  private faceFoe(): void {
    if (this.foe === undefined) return;
    const facing = headingFromVector(this.foe.x - this.at.x, this.foe.z - this.at.z);
    if (Math.abs(angularDistance(this.facing, facing)) > FACING_DEGREES) this.report(this.at, facing, 'run');
  }

  /** Walks on toward `to`, and reports it every `REPORT_MS` and as they arrive, never further than the time walked covers. */
  private walk(to: Point, asked: Gait, leapMetersPerSecond?: number): void {
    const gait = this.gaitNow(asked);
    const metersPerSecond = leapMetersPerSecond ?? this.pace(to, gait);
    const now = this.battle.clock.ms;
    this.walkingSince ??= now - STEP_SECONDS * 1000;
    const walked = now - this.walkingSince;
    const away = distance(this.at, to);
    const meters = Math.min(away, (metersPerSecond * walked) / 1000);
    if (meters < away && walked < REPORT_MS) return;
    const stride = this.stride(to, meters);
    this.walkingSince = now;
    if (distance(stride, this.at) > 0) this.report(stride, this.facingOnTheWay(stride), gait);
    if (meters === away || distance(stride, this.at) === 0) this.leap = undefined;
  }

  /** The gait they move at when they ask for `gait`, as their client holds them to it: no run under an effect that slows them. */
  private gaitNow(gait: Gait): Gait {
    return gaitAllowed(gait, this.battle.effectsOn(this.id), false, sureStepped(this.build.talents));
  }

  /** How fast they move toward `to` at the gait, facing the way they go, or their foe where they keep locked on it. */
  private pace(to: Point, gait: Gait): number {
    const travel = headingFromVector(to.x - this.at.x, to.z - this.at.z);
    return gaitMetersPerSecond(gait) * speedMultiplier(relativeDirection(travel, this.facingOnTheWay(to)));
  }

  private facingOnTheWay(to: Point): number {
    const faced = this.battle.conduct === 'lockedOn' && this.foe !== undefined ? this.foe : to;
    return headingFromVector(faced.x - this.at.x, faced.z - this.at.z);
  }

  /** Where a stride toward `to` ends, as the client takes it: straight, gliding along what is in the way, or round it where that stops them. */
  private stride(to: Point, meters: number): Point {
    const { npcs } = this.battle.ground;
    const { collision } = this.battle;
    const others = this.battle.standingDreamers().filter((dreamer) => dreamer !== this);
    const bodies = [...this.battle.standingNightmares(), ...others.map((dreamer) => dreamer.body())];
    const heading = Math.atan2(to.x - this.at.x, to.z - this.at.z);
    let best = this.at;
    for (const turn of [0, Math.PI / 3, -Math.PI / 3, (2 * Math.PI) / 3, (-2 * Math.PI) / 3]) {
      let position: Point;
      let length = meters;
      // A glide round a corner is legal step by step but not straight, so it is reported in shorter parts.
      do {
        const aim = { x: this.at.x + Math.sin(heading + turn) * length, z: this.at.z + Math.cos(heading + turn) * length };
        position = resolveMove(collision, this.at, aim, KEEPS_OFF_THINGS, npcs, bodies).position;
        length /= 2;
      } while (!isLegalMove(collision, this.at, position, KEEPS_OFF_THINGS, npcs));
      if (distance(position, this.at) >= meters / 2) return position;
      if (distance(position, this.at) > distance(best, this.at)) best = position;
    }
    return best;
  }

  private report(to: Point, facing: number, gait: Gait): void {
    this.facing = facing;
    this.battle.space.handleMove({ x: to.x, z: to.z, facing, gait, placementRevision: 0 }, this.id);
  }
}

/**
 * Whether the ability harms or heals: by what it does, or by the effect it puts on, a harm or a
 * heal over time. An ability that waits to be needed, as Brace, Lunge, or Challenge, does neither.
 */
function harmsOrHeals(abilityId: AbilityId): boolean {
  const { does } = ABILITIES[abilityId];
  switch (does.kind) {
    case 'effect':
      return effect(does.effectId).harmPerSecond !== undefined || effect(does.effectId).healthPerSecond !== undefined;
    case 'strike':
    case 'harm':
    case 'heal':
    case 'sharedHeal':
    case 'mendingBlow':
      return true;
    case 'leap':
    case 'steady':
    case 'calm':
    case 'callShade':
    case 'recallShade':
      return false;
  }
}

/** Whether what an ability does harms a nightmare, or leads up to harming it. */
function harmingDeed(does: AbilityDeed): boolean {
  switch (does.kind) {
    case 'strike':
    case 'harm':
    case 'leap':
    case 'mendingBlow':
    case 'callShade':
      return true;
    case 'effect':
    case 'steady':
    case 'heal':
    case 'calm':
    case 'sharedHeal':
    case 'recallShade':
      return false;
  }
}

/** Whether the ability leaves every nightmare unharmed, as one a dreamer may use who holds a nightmare but never strikes it. */
function harmless(abilityId: AbilityId): boolean {
  const { aim, does } = ABILITIES[abilityId];
  return aim !== 'enemy' && !harmingDeed(does);
}

/** The point `meters` from `from` on the way to `to`. */
function pointToward(from: Point, to: Point, meters: number): Point {
  const away = distance(from, to);
  return { x: from.x + ((to.x - from.x) * meters) / away, z: from.z + ((to.z - from.z) * meters) / away };
}

/** The point, and four round it `meters` off. */
function around({ x, z }: Point, meters: number): Point[] {
  return [
    { x, z },
    ...[-meters, meters].flatMap((off) => [
      { x: x + off, z },
      { x, z: z + off },
    ]),
  ];
}

function covers(cast: SeenCast, point: Point): boolean {
  return telegraphCovers(laidArea(cast.kind, cast.reach), cast, point);
}

/** An ability a role weighs each step: whom it is aimed at when it is called for, the dreamer themselves for one that lands round them. */
interface RotationRule {
  abilityId: AbilityId;
  aim: (dreamer: ScriptedDreamer) => string | undefined;
}

const self = (called: (dreamer: ScriptedDreamer) => boolean) => (dreamer: ScriptedDreamer) => (called(dreamer) ? dreamer.id : undefined);
const atFoe = (called: (dreamer: ScriptedDreamer, foe: SeenNightmare) => boolean) => (dreamer: ScriptedDreamer) =>
  dreamer.foe !== undefined && called(dreamer, dreamer.foe) ? dreamer.foe.id : undefined;

/** The Spirit a Mystic keeps back from Dream-Bolt against an elite or a boss: what the next Weaken and Ward cost. */
const KEPT_SPIRIT = ABILITIES.weaken.cost + ABILITIES.ward.cost;
/** The health from which a nightmare is worth weakening. */
const WEAKEN_FROM_HEALTH = 100;
/** How near a nightmare that flings no blow comes before a Mystic wards whoever it is after. */
const WARDS_WITHIN_METERS = 4;

const ROTATIONS: Record<Role, readonly RotationRule[]> = {
  fighter: [
    { abilityId: 'brace', aim: self((dreamer) => dreamer.healthShare() < 0.5 && dreamer.beset().length > 0) },
    { abilityId: 'challenge', aim: self((dreamer) => dreamer.strikersOf((id) => id !== dreamer.id).length > 0) },
    { abilityId: 'rally', aim: self((dreamer) => dreamer.balanceShare() < 0.5) },
    { abilityId: 'lunge', aim: atFoe((dreamer, foe) => distance(dreamer.at, foe) > reachDistance(foe.radius) + 1 && dreamer.mayLeapTo(foe)) },
    { abilityId: 'cleave', aim: self((dreamer) => dreamer.beset().length > 1 || (dreamer.beset().length > 0 && dreamer.balanceShare() > 0.5)) },
  ],
  healer: [
    { abilityId: 'calm', aim: self((dreamer) => !dreamer.alone && dreamer.strikersOf((id) => id === dreamer.id).length > 0) },
    { abilityId: 'radiance', aim: self((dreamer) => dreamer.hurtFirst().filter((ally) => ally.healthShare() < 0.7).length > 1) },
    { abilityId: 'deep-mend', aim: (dreamer) => dreamer.hurtFirst().find((ally) => ally.healthShare() < 0.5)?.id },
    { abilityId: 'renewal', aim: (dreamer) => dreamer.hurtFirst().find((ally) => ally.healthShare() < 0.75 && !ally.holds('renewing'))?.id },
  ],
  // Veil is left out: under it a nightmare loses everyone it fights, gives up, and heals whole.
  mystic: [
    { abilityId: 'dream-bolt', aim: atFoe((_dreamer, foe) => foe.kindId === 'nurse-bee') },
    {
      abilityId: 'weaken',
      aim: atFoe((dreamer, foe) => !dreamer.foeHolds('weakened') && (foe.elite || monsterKind(foe.kindId).health >= WEAKEN_FROM_HEALTH)),
    },
    { abilityId: 'ward', aim: (dreamer) => wardedBy(dreamer)?.id },
    {
      abilityId: 'bind',
      aim: atFoe((dreamer, foe) => dreamer.alone && dreamer.healthShare() < 0.5 && dreamer.inTouch(foe) && !isBossKindId(foe.kindId)),
    },
    {
      abilityId: 'dream-bolt',
      aim: atFoe((dreamer, foe) => dreamer.energy.spiritCurrent >= ABILITIES['dream-bolt'].cost + (foe.elite || isBossKindId(foe.kindId) ? KEPT_SPIRIT : 0)),
    },
  ],
};

/**
 * Whom a Mystic wards: the dreamer their foe struck at last, or the nearest to it while it has struck at no one, once within
 * `WARDS_WITHIN_METERS` of it, or wherever it struck them where it flings its blows, and not already warded. A boss's summons are passed over.
 */
function wardedBy(dreamer: ScriptedDreamer): ScriptedDreamer | undefined {
  const { foe } = dreamer;
  if (foe === undefined || isSummonedKindId(foe.kindId)) return undefined;
  const party = dreamer.hurtFirst();
  const struck = party.find((ally) => ally.id === foe.struck);
  const after = struck ?? party.sort((one, other) => distance(one.at, foe) - distance(other.at, foe))[0]!;
  const comesToThem = distance(after.at, foe) <= WARDS_WITHIN_METERS || (struck !== undefined && rotationMoves(foe.kindId)?.flings !== undefined);
  return comesToThem && !after.holds('warded') ? after : undefined;
}

/** The share of its Health below which a Shadecaller recalls a Shade a nightmare strikes at. */
const RECALLS_BELOW = 0.3;

/** What each path weighs before its role's rotation: its own abilities. */
const SPEC_ROTATIONS: Record<Spec, readonly RotationRule[]> = {
  'fighter-tank': [
    {
      abilityId: 'shield-wall',
      aim: self((dreamer) => (dreamer.beset().length > 0 && dreamer.healthShare() < 0.6) || dreamer.strikersOf((id) => id !== dreamer.id).length > 0),
    },
  ],
  'fighter-blades': [{ abilityId: 'flurry', aim: self((dreamer) => dreamer.foe !== undefined && dreamer.inTouch(dreamer.foe)) }],
  'healer-mender': [
    {
      abilityId: 'shared-light',
      aim: (dreamer) => (dreamer.hurtFirst().filter((ally) => ally.healthShare() < 0.7).length > 1 ? dreamer.hurtFirst()[0]!.id : undefined),
    },
  ],
  'healer-warden': [{ abilityId: 'moonstrike', aim: atFoe((dreamer, foe) => dreamer.inTouch(foe)) }],
  'mystic-shadow': [{ abilityId: 'creeping-dark', aim: atFoe((dreamer) => !dreamer.foeHolds('creeping-dark')) }],
  'mystic-summoner': [
    { abilityId: 'call-shade', aim: self((dreamer) => dreamer.shade === undefined) },
    {
      abilityId: 'recall-shade',
      aim: self((dreamer) => {
        const { shade } = dreamer;
        return shade !== undefined && shade.health < RECALLS_BELOW && dreamer.strikersOf((id) => id === shade.id).length > 0;
      }),
    },
  ],
};

/** What a dreamer of the role or the path uses, in the order they weigh it: each step the first that is called for and that the rules allow. */
function rotationFor(member: Member): readonly RotationRule[] {
  return isSpec(member) ? [...SPEC_ROTATIONS[member], ...ROTATIONS[specRole(member)]] : ROTATIONS[member];
}

/** What a kind's fight asks besides stepping out of every strike's area, which every fight does. */
interface EncounterPolicy {
  /** What becomes of a boss's summons: each broken by one dreamer before it feeds the boss, or all fought before it. */
  summons: 'intercept' | 'first';
  /** Whether each bud is stood in as it fills. */
  tendsBuds: boolean;
}

function encounterPolicy(kindId: MonsterKindId): EncounterPolicy {
  return { summons: kindId === 'hive-queen' ? 'intercept' : 'first', tendsBuds: kindId === 'ver' };
}

interface FightResult {
  outcome: 'won' | 'lost' | 'timedOut';
  /** From the first notice, blow, or ability at the nightmare until it was over. */
  seconds: number;
  /** The health the party gained together, mended or recovered. */
  healthGained: number;
  /** The health the party lost together. */
  healthLost: number;
  /** The experience the party gathered together. */
  experience: number;
  /**
   * The seconds each dreamer had a foe in the fight, and of those the seconds they had nothing to
   * press, nothing that harms or heals, and those they were off balance, the party's added together.
   * Each is a sum of the same steps, so a share of them is exact.
   */
  measuredSeconds: number;
  idleSeconds: number;
  gapSeconds: number;
  offBalanceSeconds: number;
  /** The pools of each dreamer, in the party's order, as the fight ended. */
  endingPools: readonly Energy[];
  /** What `simulateFight` takes to fight this fight again. */
  seed: number;
}

/** A fight of a chain, with the seconds the party rested after it. */
export interface ChainFight extends FightResult {
  restSeconds: number;
}

/** How long a fight may take, approach included. */
const TIME_LIMIT_SECONDS = { nightmare: 180, elite: 300, boss: 900 } as const;

function limitOf({ kindId, trait }: Encounter): number {
  return TIME_LIMIT_SECONDS[isBossKindId(kindId) ? 'boss' : trait === undefined ? 'nightmare' : 'elite'];
}

/** One fight of the party against the nightmare, from the pools given, or whole. */
export function simulateFight({
  encounter,
  party,
  startingPools = party.map(fullPoolsOf),
  seed,
  strikes,
  plays,
  conduct,
  limitSeconds = limitOf(encounter),
  watch,
}: {
  encounter: Encounter;
  party: readonly Build[];
  startingPools?: readonly Energy[];
  seed: number;
  /** Whether the party harms the nightmare, or only holds it and mends, until the time is up. */
  strikes?: boolean;
  /** How each dreamer of the party plays, in its order, `sequence` for one left out. */
  plays?: readonly Play[];
  /** What the party does of a boss's moves, `heeds` them unless given. */
  conduct?: Conduct;
  /** How long the fight may take, approach included: the nightmare's time limit unless given. */
  limitSeconds?: number;
  watch?: ((frame: SeenFrame) => void) | undefined;
}): FightResult {
  const battle = new Battle(balanceEncounter(encounter, seed), party, startingPools, {
    policy: encounterPolicy(encounter.kindId),
    strikes,
    plays,
    conduct,
    watch,
  });
  const over = battle.run(() => battle.drivenOff > 0 || battle.dreamers.every((dreamer) => dreamer.fallen), limitSeconds);
  return {
    outcome: battle.drivenOff > 0 ? 'won' : over ? 'lost' : 'timedOut',
    seconds: battle.seconds - (battle.begunAt ?? 0),
    ...partyTotals(battle),
    endingPools: poolsOf(battle),
    seed,
  };
}

/** A fight against a boss, with the moments of it the first dreamer of the party was told of. */
interface BossFight extends FightResult {
  moments: readonly BossMoment[];
}

/** `fights` fights of the party against the boss, each whole and alike but for its rolls, which the boss and the fight's place among them seed. */
export function simulateBossFights(
  kindId: BossKindId,
  party: readonly Build[],
  { fights, conduct, limitSeconds }: { fights: number; conduct: Conduct; limitSeconds: number },
): BossFight[] {
  return Array.from({ length: fights }, (_, index) => {
    const moments: BossMoment[] = [];
    const result = simulateFight({
      encounter: { kindId },
      party,
      seed: hashString(`${kindId}/${index}`),
      conduct,
      limitSeconds,
      watch: ({ dreamer, message }) => {
        if (dreamer === 0 && message.tag === 'bossMoment') moments.push(message.payload.moment);
      },
    });
    return { ...result, moments };
  });
}

type PartyTotal = 'healthGained' | 'healthLost' | 'experience' | 'measuredSeconds' | 'idleSeconds' | 'gapSeconds' | 'offBalanceSeconds';

function partyTotals({ dreamers }: Battle): Pick<FightResult, PartyTotal> {
  const total = (of: PartyTotal): number => dreamers.reduce((sum, dreamer) => sum + dreamer[of], 0);
  return {
    healthGained: total('healthGained'),
    healthLost: total('healthLost'),
    experience: total('experience'),
    measuredSeconds: total('measuredSeconds'),
    idleSeconds: total('idleSeconds'),
    gapSeconds: total('gapSeconds'),
    offBalanceSeconds: total('offBalanceSeconds'),
  };
}

function poolsOf({ space, dreamers }: Battle): Energy[] {
  return dreamers.map(({ id }) => space.snapshotForPlayer(id)!.character.energy);
}

/**
 * `fights` fights one after another, the first whole. After each the party
 * rests until every pool of every dreamer is at 70%, and each comes to the next fresh but for their
 * pools. After a lost fight they rest from what a wake leaves them.
 */
export function simulateChain({
  encounter,
  party,
  fights,
  seed,
  watch,
}: {
  encounter: Encounter;
  party: readonly Build[];
  fights: number;
  seed: number;
  watch?: FrameWatcher;
}): ChainFight[] {
  const results: ChainFight[] = [];
  let pools: readonly Energy[] = party.map(fullPoolsOf);
  for (let fight = 0; fight < fights; fight += 1) {
    const result = simulateFight({
      encounter,
      party,
      startingPools: pools,
      seed: hashString(`${seed}/${fight}`),
      watch: watch === undefined ? undefined : (frame) => watch(frame, fight),
    });
    const rested = rest(
      party,
      result.outcome === 'lost' ? result.endingPools.map((ended, place) => wokenEnergy(ended, party[place]!.people)) : result.endingPools,
    );
    results.push({ ...result, restSeconds: rested.seconds });
    pools = rested.pools;
  }
  return results;
}

/** Longer than any rest takes. */
const REST_LIMIT_SECONDS = 1800;

/** The party resting with no nightmare about. A Healer raises the fallen and mends the hurt meanwhile. With none who can raise them, the fallen wake. */
function rest(party: readonly Build[], pools: readonly Energy[]): { seconds: number; pools: readonly Energy[] } {
  const raiser = party.some((build, place) => pools[place]!.healthCurrent > 0 && raises(build.talents));
  const from = pools.map((held, place) => (held.healthCurrent > 0 || raiser ? held : wokenEnergy(held, party[place]!.people)));
  const ground = groundNamed('rest', () => syntheticGround(CHAMBER_METERS, [], { x: CHAMBER_METERS / 2, z: CHAMBER_METERS / 2 }));
  const battle = new Battle(openGround(ground, 0), party, from, { policy: encounterPolicy('ghost'), resting: true });
  if (!battle.run(() => battle.dreamers.every((dreamer) => dreamer.rested()), REST_LIMIT_SECONDS)) throw new Error('the party never rested');
  return { seconds: battle.seconds, pools: poolsOf(battle) };
}

/** How many nightmares an endurance run holds. */
const ENDURANCE_NIGHTMARES = 30;
const ENDURANCE_COLUMNS = 6;
/** Far enough apart that none notices a dreamer fighting another. */
const ENDURANCE_GAP_METERS = 13;
const ENDURANCE_LIMIT_SECONDS = 3600;

interface EnduranceResult {
  drivenOff: number;
  /** How far they got with the next: the share of its health taken from the standing nightmare nearest to being driven off as they fell. */
  partway: number;
  /** `all` for a party that drove every one off, which tells nothing of how long it lasts. */
  outcome: 'fell' | 'all' | 'timedOut';
}

/** The party going from one nightmare of the kind, or one elite of it with the trait, to the next with no rest, until they have all fallen. */
export function simulateEndurance({
  party,
  encounter: { kindId, trait },
  seed,
  watch,
}: {
  party: readonly Build[];
  encounter: Encounter;
  seed: number;
  watch?: ((frame: SeenFrame) => void) | undefined;
}): EnduranceResult {
  const ground = groundNamed(`${kindId} ${trait === undefined ? '' : 'elite'} endurance`, () => {
    const spawns = Array.from({ length: ENDURANCE_NIGHTMARES }, (_, index) => {
      const at = { x: (index % ENDURANCE_COLUMNS) + 0.5, z: Math.floor(index / ENDURANCE_COLUMNS) + 0.5 };
      return singleSpawn(kindId, { x: at.x * ENDURANCE_GAP_METERS, z: at.z * ENDURANCE_GAP_METERS }, trait === undefined ? 0 : 1);
    });
    return syntheticGround(ENDURANCE_COLUMNS * ENDURANCE_GAP_METERS, spawns, { x: ENDURANCE_GAP_METERS, z: 0.5 });
  });
  const battle = new Battle(openGround(ground, seed, trait), party, party.map(fullPoolsOf), { policy: encounterPolicy(kindId), watch });
  const over = battle.run(() => battle.drivenOff === ENDURANCE_NIGHTMARES || battle.dreamers.every((dreamer) => dreamer.fallen), ENDURANCE_LIMIT_SECONDS);
  return {
    drivenOff: battle.drivenOff,
    partway: Math.max(0, ...battle.standingNightmares().map(({ health }) => 1 - health)),
    outcome: !over ? 'timedOut' : battle.drivenOff === ENDURANCE_NIGHTMARES ? 'all' : 'fell',
  };
}

/** What every kind outside spring's lands is listed under. */
export const OLDER_LANDS = 'Older lands';

/** One row of the matrix: a party against a nightmare, each dreamer with the build of its kind's level. */
export interface Scenario {
  /** The row's name, as `expectedRows` gives it. */
  row: string;
  /** An outdoor land of spring, a lair under the land it opens from, or `OLDER_LANDS`. */
  land: string;
  encounter: Encounter;
  party: readonly Member[];
  level: BuildLevel;
  /** The named elite the row fights, where the land keeps no other elite of its kind. */
  named?: NamedEliteId;
}

/**
 * Whom each land of spring and of summer keeps: its ordinary kinds, those that also come as elites, its named
 * elite where it keeps no other, and its boss.
 */
const PROGRESSION: Readonly<
  Record<string, { kinds: readonly MonsterKindId[]; elites?: readonly MonsterKindId[]; named?: NamedEliteId; boss?: MonsterKindId }>
> = {
  BlossomMeadow: { kinds: ['petal-wisp', 'meadow-hare'] },
  BeeFields: { kinds: ['field-bee', 'bloom-mantis'], named: 'touch-me-not' },
  BlossomWood: { kinds: ['nettle-sprite', 'blossom-stag', 'werewolf'], named: 'the-burr' },
  Hive: { kinds: ['hive-guard', 'wax-golem', 'comb-drone'], named: 'the-sculptor', boss: 'hive-queen' },
  Orchards: { kinds: ['orchard-crow'], named: 'silverbeak' },
  ThawRivers: { kinds: ['melt-newt', 'mud-toad'], named: 'toll-taker' },
  TrollVillage: { kinds: ['troll-raider', 'moss-troll'], elites: ['troll-raider'], named: 'chieftain' },
  OvergrownRuin: { kinds: ['thorn-warden', 'bud-shaman', 'lantern-moth'], elites: ['thorn-warden', 'lantern-moth'] },
  Jungle: { kinds: ['plume-warden', 'strangler-vine'], elites: ['plume-warden', 'strangler-vine'] },
  VersHeart: { kinds: ['bloom-thrall'], elites: ['bloom-thrall'], boss: 'ver' },
  EarlySummer: { kinds: ['swarm-scout', 'briar-fox', 'dusk-chafer', 'brood-grub'] },
  PoppyMeadow: { kinds: ['scythe-cricket', 'poppy-sleeper'], named: 'old-rasp' },
  WheatFields: { kinds: ['chaff-rat', 'noon-witch'], named: 'fattest-rat' },
  Savanna: { kinds: ['grass-hyena', 'dust-rhino'], named: 'matriarch' },
  LionDen: { kinds: ['den-lioness', 'pride-guard'], named: 'den-mother', boss: 'sunmane' },
  Desert: { kinds: ['horned-viper', 'dust-devil', 'moon-scorpion'], elites: ['horned-viper', 'dust-devil', 'moon-scorpion'] },
  Oasis: { kinds: ['reed-crocodile'], named: 'oldest-crocodile' },
  Wastes: { kinds: ['waste-vulture', 'mirage', 'salt-husk'], elites: ['waste-vulture', 'mirage', 'salt-husk'] },
  SunkenTemple: { kinds: ['sun-scarab', 'bronze-sentinel', 'drowned-cantor'], elites: ['sun-scarab', 'bronze-sentinel', 'drowned-cantor'] },
  PirateShore: { kinds: ['wrecker', 'reef-crab', 'drowned-deckhand'], elites: ['wrecker', 'reef-crab', 'drowned-deckhand'] },
  AestasHeart: { kinds: ['surf-stallion'], elites: ['surf-stallion'], boss: 'aestas' },
};

/** Whom the older lands keep. */
const OLDER: readonly { kindId: MonsterKindId; elite?: true }[] = [
  { kindId: 'ghost' },
  { kindId: 'wolf' },
  { kindId: 'boar' },
  { kindId: 'bogey' },
  { kindId: 'skeleton-minion', elite: true },
  { kindId: 'skeleton-warrior', elite: true },
  { kindId: 'necromancer' },
];

const PARTIES: readonly (readonly Role[])[] = [
  ['fighter'],
  ['healer'],
  ['mystic'],
  ['fighter', 'healer'],
  ['fighter', 'mystic'],
  ['healer', 'mystic'],
  ['fighter', 'healer', 'mystic'],
];

/** The parties of `PARTIES`, each role in turn on each of its paths. */
const PATH_PARTIES: readonly (readonly Spec[])[] = PARTIES.flatMap((party) =>
  party.reduce<Spec[][]>((sofar, role) => sofar.flatMap((before) => specsOf(role).map((spec) => [...before, spec])), [[]]),
);

const TRAITS: readonly EliteTraitId[] = ['stony', 'shielded'];

function rowName(land: string, { kindId, trait }: Encounter, party: readonly Member[]): string {
  return `${land}: ${trait === undefined ? '' : `${trait} `}${kindId}, ${party.join(' + ')}`;
}

/**
 * Every party against the kind, and its elites where it has them, each with the build of the kind's
 * level: of roles, or from `SPEC_LEVEL` of paths in their roles' place.
 */
function rowsAgainst(land: string, kindId: MonsterKindId, elite: boolean): Scenario[] {
  return rowsOf(land, [{ kindId }, ...(elite ? TRAITS.map((trait) => ({ kindId, trait })) : [])]);
}

/** Every party against each encounter, all of one kind. */
function rowsOf(land: string, encounters: readonly Encounter[]): Scenario[] {
  const { kindId } = encounters[0]!;
  const { level } = monsterKind(kindId);
  if (!isBuildLevel(level)) throw new Error(`${kindId} stands at level ${level}, for which no build is written`);
  const parties = level >= SPEC_LEVEL ? PATH_PARTIES : PARTIES;
  return encounters.flatMap((encounter) => parties.map((party) => ({ row: rowName(land, encounter, party), land, encounter, party, level })));
}

/** Every row the balance is measured by. */
export const SCENARIOS: readonly Scenario[] = [
  ...Object.entries(PROGRESSION).flatMap(([land, { kinds, elites, named, boss }]) => [
    ...kinds.flatMap((kindId) => rowsAgainst(land, kindId, elites?.includes(kindId) === true)),
    ...(named === undefined ? [] : rowsOf(land, [{ kindId: namedElite(named).kind, trait: namedElite(named).trait }]).map((row) => ({ ...row, named }))),
    ...(boss === undefined ? [] : rowsAgainst(land, boss, false)),
  ]),
  ...OLDER.flatMap(({ kindId, elite }) => rowsAgainst(OLDER_LANDS, kindId, elite === true)),
];

/** A chain of the scenario's fights. */
export function simulateScenario({ encounter, party, level }: Scenario, options: { fights: number; seed: number; watch?: FrameWatcher }): ChainFight[] {
  return simulateChain({ encounter, party: party.map((member) => buildOf(member, level)), ...options });
}

/**
 * The name of every row there must be, worked out apart from `SCENARIOS`: each kind the committed
 * spawns keep, as an ordinary nightmare, an elite of each trait, or a boss, wherever a spawn can
 * give one, a named elite of its own trait, and a grub in its egg's place, against every party of one of each role at most, and against a kind of `SPEC_LEVEL` or
 * more every such party of one path of each role.
 */
export function expectedRows(): string[] {
  const parties = ROLES.reduce<Role[][]>((sofar, role) => [...sofar, ...sofar.map((party) => [...party, role])], [[]]).filter((party) => party.length > 0);
  const onPaths = parties.flatMap((party) =>
    specsOf(party[0]!).flatMap((first) =>
      party.slice(1).reduce<Spec[][]>((sofar, role) => specsOf(role).flatMap((spec) => sofar.map((before) => [...before, spec])), [[first]]),
    ),
  );
  const rows = new Set<string>();
  for (const sector of committed().values()) {
    const land = Object.hasOwn(LAND_TABLE, sector.name) ? landOf(sector.name) : OLDER_LANDS;
    for (const { kind: spawned, eliteChance = 0, named, hatches } of sector.monsterSpawns) {
      const kind = hatches?.kind ?? spawned;
      const encounters: Encounter[] = [];
      if (named !== undefined) encounters.push({ kindId: kind, trait: namedElite(named).trait });
      else if (isBossKindId(kind) || eliteChance < 1) encounters.push({ kindId: kind });
      if (!isBossKindId(kind) && eliteChance > 0) encounters.push(...ELITE_TRAIT_IDS.map((trait) => ({ kindId: kind, trait })));
      const against = monsterKind(kind).level >= SPEC_LEVEL ? onPaths : parties;
      for (const encounter of encounters) for (const party of against) rows.add(rowName(land, encounter, party));
    }
  }
  return [...rows];
}

/** The outdoor land a sector of `LAND_TABLE` counts with: the one its keeper stands in. */
function landOf(sector: string): string {
  return /^npc:([^/]+)\//.exec(keeperOf(sector)!)![1]!;
}

/** A number of the rules moved in place: what holds it, and what it becomes. */
export type Move = readonly [holder: object, moved: object];

/**
 * What `measure` gives with each move made, every number put back after, and one the holder did not
 * have taken away again, so a check can be shown to fail on rules no committed file holds.
 */
export function whileMoved<T>(moves: readonly Move[], measure: () => T): T {
  const kept = moves.flatMap(([holder, moved]) =>
    Object.keys(moved).map((key) => ({ holder, key, had: Object.hasOwn(holder, key), was: Reflect.get(holder, key) as unknown })),
  );
  for (const [holder, moved] of moves) Object.assign(holder, moved);
  try {
    return measure();
  } finally {
    for (const { holder, key, had, was } of kept.toReversed()) {
      if (had) Reflect.set(holder, key, was);
      else Reflect.deleteProperty(holder, key);
    }
  }
}
