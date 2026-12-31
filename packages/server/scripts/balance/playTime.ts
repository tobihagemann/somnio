import {
  DAY_END_HOUR,
  DAY_START_HOUR,
  DROP_ODDS,
  HANDLING,
  LAND_TABLE,
  NO_QUESTS,
  QUEST_GEAR_RARITIES,
  QUEST_IDS,
  SEASON_LEVELS,
  WEAR,
  WORLD_TIME_RATE,
  advancedQuests,
  bountyLands,
  bountyTurnedInAt,
  bundledModelRegistry,
  dayBounties,
  distance,
  drivesOff,
  experienceToNext,
  fixtureCarrierId,
  gained,
  gaitMetersPerSecond,
  hashString,
  heldQuest,
  hourOfDay,
  isBossKindId,
  isBroodKindId,
  isQuestId,
  isSetTier,
  killExperience,
  landCell,
  mayAccept,
  mayTakeBounty,
  meanWait,
  monsterKind,
  neededQuests,
  nightmareExperience,
  npcEntityId,
  objectiveGoal,
  objectiveOpen,
  placedFixtures,
  quest,
  questComplete,
  rareChance,
  rectCenter,
  repairAllPrice,
  resolveDoor,
  rollDrops,
  setChance,
  tierBand,
  salePrice,
  sectorPointInSpace,
  sectorRect,
  seededSequence,
  spawnArea,
  spawnRespawnSeconds,
  sunIsUp,
  turnInExperience,
  turnedInAt,
  visiting,
  withAccepted,
  withAcceptedBounty,
  withTurnedIn,
  wornBy,
} from '@somnio/core';
import type {
  BossKindId,
  ActiveQuest,
  Bounty,
  DropRank,
  Inventory,
  Land,
  LevelProgress,
  MonsterKindId,
  MonsterSpawn,
  Point,
  QuestId,
  QuestLog,
  QuestObjective,
  QuestReward,
  Sector,
  Tier,
} from '@somnio/core';
import { SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import type { Role } from '@somnio/protocol';
import { WAKE_SECTOR } from '../../src/sectors/sectorCache.ts';

/**
 * How long a lone dreamer takes through a season: a route over the committed lands and quests, walked
 * event by event against the lands' own spawn timers, with each fight as long as it was measured.
 * It simulates no fight and rolls nothing, so a fight that may be lost, or a nightmare that may be
 * an elite, counts by its chance.
 */

/**
 * How long a stop at a carrier takes: the presses and a line or two, and each quest's story read as it is taken on
 * and its closing words as it is turned in. A story runs to about 59 words and closing words to 29, read at 238
 * words a minute, the usual figure for reading silently. An estimate, since nothing measures our players. A bounty
 * tells no story.
 */
const CARRIER_SECONDS = { stop: 10, story: 15, closing: 6 };
/** How long a fallen dreamer lies before they stand in the inn: to see that nobody comes and press to wake. An estimate, as above. */
const WAKE_SECONDS = 10;
/** How many nightmares the dreamer meets on the way for each one a quest asks for. */
const MET_PER_ASKED = 0.5;
/** The share of fights below which a nightmare counts as one the dreamer cannot drive off. */
const WINNABLE_SHARE = 0.2;
/** The share of its fights a dreamer wins against each nightmare of a land they finish alone. */
const ALONE_SHARE = 0.8;
/** A bounty of a kind asks and pays the same on every day, so any day's will do. */
const ANY_DAY = 0;
/** How many foes' drops the price of a foe's drops is averaged over. */
const SALE_SAMPLES = 20_000;
/** The last quest of each thread of the chain: from the Library to the first land, and from there to spring's Heart. No quest of the second needs one of the first. */
const CHAIN_ENDS = ['east-of-the-gate', 'soothing-ver'] as const satisfies readonly QuestId[];
/** The same of summer: from Edaria's south gate to the first land, and from there to summer's Heart. */
const SUMMER_CHAIN_ENDS = ['south-of-the-gate', 'soothing-aestas'] as const satisfies readonly QuestId[];
/** Where a dreamer sets out into summer: at Edaria's south gate. */
const SUMMER_START = 'npc:EdariaSquare/unda';
/** How long an egg takes to break, a few swings. An estimate, since no fight measures one. */
const EGG_SECONDS = 5;

const HOURS_PER_DAY = 24;
/** The real seconds of an hour of the world. */
const WORLD_HOUR_SECONDS = 3600 / WORLD_TIME_RATE;
const WORLD_DAY_SECONDS = HOURS_PER_DAY * WORLD_HOUR_SECONDS;

function questsThrough(last: QuestId): QuestId[] {
  return [...neededQuests(quest(last).needs ?? {}).flatMap(questsThrough), last];
}

/** What a season asks of a dreamer who plays it through alone: its lands in the order they come to them, its chain, and every quest given there. */
class SeasonRoute {
  /** The quests that lead through the season, in order. */
  readonly chain: readonly QuestId[];
  /** Every quest of the route: the chain, and those each land gives to anyone. */
  readonly quests: readonly QuestId[];
  /** The season's lands, each the sector its keeper stands in. */
  readonly landNames: readonly string[];
  /** The carrier the dreamer sets out from, what they turned in before, and the level they set out at. */
  readonly start: string;
  readonly before: readonly QuestId[];
  readonly level: number;
  private readonly lands: Readonly<Record<string, Land>>;

  constructor(lands: Readonly<Record<string, Land>>, chainEnds: readonly QuestId[], from: { start?: string; before: readonly QuestId[]; level: number }) {
    this.lands = lands;
    this.chain = chainEnds.flatMap(questsThrough).filter((questId) => !from.before.includes(questId));
    this.landNames = [...new Set(Object.keys(lands).flatMap((sector) => this.landOf(sector) ?? []))];
    this.quests = QUEST_IDS.filter((questId) => {
      const { giver, needs } = quest(questId);
      return this.chain.includes(questId) || (this.landOfCarrier(giver) !== undefined && needs?.people === undefined && needs?.role === undefined);
    });
    this.start = from.start ?? quest(this.chain[0]!).giver;
    this.before = from.before;
    this.level = from.level;
  }

  /** The land a sector counts with: the sector its keeper stands in, so a lair's rooms count with the outdoor land they open from. None for any other sector. */
  landOf(sector: string): string | undefined {
    const land = this.lands[sector];
    return land === undefined ? undefined : this.sectorOfNPC(land.keeper);
  }

  /** The land an NPC stands in, by its carrier id. None for any other carrier. */
  landOfCarrier(carrier: string): string | undefined {
    const sector = this.sectorOfNPC(carrier);
    return sector === undefined ? undefined : this.landOf(sector);
  }

  private sectorOfNPC(carrier: string): string | undefined {
    return Object.keys(this.lands).find((sector) => carrier.startsWith(npcEntityId(sector, '')));
  }
}

const isSpring = ([, { season }]: [string, Land]): boolean => season === 'spring';

const SPRING_ROUTE = new SeasonRoute(Object.fromEntries(Object.entries<Land>(LAND_TABLE).filter(isSpring)), CHAIN_ENDS, {
  before: [],
  level: 1,
});

const SUMMER_ROUTE = new SeasonRoute(Object.fromEntries(Object.entries<Land>(LAND_TABLE).filter((entry) => !isSpring(entry))), SUMMER_CHAIN_ENDS, {
  start: SUMMER_START,
  before: SPRING_ROUTE.quests,
  level: SEASON_LEVELS.summer.first,
});

/** How a dreamer fares against a nightmare over a chain of fights, lost ones included. */
export interface FightMeasure {
  /** The mean length of a fight. */
  seconds: number;
  /** The mean rest after one. */
  restSeconds: number;
  wonShare: number;
  /** The mean experience a fight gives a dreamer of the nightmare's level, mending in it included. */
  experience: number;
}

/** The measure of a chain of fights, or of several together. */
export function fightMeasure(
  fights: readonly { outcome: 'won' | 'lost' | 'timedOut'; seconds: number; restSeconds: number; experience: number }[],
): FightMeasure {
  const mean = (of: (fight: (typeof fights)[number]) => number): number => fights.reduce((sum, fight) => sum + of(fight), 0) / fights.length;
  return {
    seconds: mean((fight) => fight.seconds),
    restSeconds: mean((fight) => fight.restSeconds),
    wonShare: mean((fight) => (fight.outcome === 'won' ? 1 : 0)),
    experience: mean((fight) => fight.experience),
  };
}

/** The measure against a nightmare of a kind and rank, with the build a dreamer brings to its land, an elite's over every trait. */
export type FightLookup = (kindId: MonsterKindId, rank: DropRank) => FightMeasure | undefined;

/** What a dreamer carries in their fights against a nightmare of a kind, whatever its rank. */
export type KitLookup = (kindId: MonsterKindId) => Inventory;

export interface PlayTimeInput {
  sectors: ReadonlyMap<string, Sector>;
  role: Role;
  fights: FightLookup;
  kits: KitLookup;
}

/** Real seconds from the start of a run until the world's clock next reads `hour` after `after`, the run starting at `startHour`. */
function nextHour(hour: number, startHour: number, after: number): number {
  const first = ((hour - startHour + HOURS_PER_DAY) % HOURS_PER_DAY) * WORLD_HOUR_SECONDS;
  return first + (Math.floor((after - first) / WORLD_DAY_SECONDS) + 1) * WORLD_DAY_SECONDS;
}

/** A spawn at a moment: how many stand, and when it may bring the next. */
interface SpawnState {
  at: number;
  standing: number;
  refillAt: number;
}

/**
 * One spawn's nightmares over a run, as the server keeps them (`SpaceActor.runMonsterSpawns`,
 * `freeSpawnSlot`, and `crumbleByDay`). It starts full, brings one nightmare each respawn time while
 * any is missing, and counts that time afresh from each one driven off. A night spawn fills only
 * while the sun is down, and what stands of it at sunrise crumbles. Every time is in real seconds
 * from the start of the run, which begins at `startHour` of the world's day.
 */
export class SpawnSupply {
  private readonly spawn: MonsterSpawn;
  private readonly startHour: number;
  private state: SpawnState;

  constructor(spawn: MonsterSpawn, startHour: number) {
    this.spawn = spawn;
    this.startHour = startHour;
    this.state = { at: 0, standing: this.opensFrom(0) === 0 ? spawn.maxAlive : 0, refillAt: 0 };
  }

  /** The first moment at or after `from` one stands to be fought. `from` lies no earlier than the last one driven off. */
  standsAt(from: number): number {
    const { standing, refillAt } = this.advanced(this.state, from, 0);
    return standing > 0 ? from : this.opensFrom(refillAt);
  }

  /** Drives one off that stood at `begunAt`, in a fight that lasted until `at`. */
  driveOff(begunAt: number, at: number): void {
    const begun = this.advanced(this.state, begunAt, 0);
    if (begun.standing === 0) throw new Error(`no ${this.spawn.kind} of ${this.spawn.id} stands then`);
    const ended = this.advanced({ ...begun, standing: begun.standing - 1 }, at, 1);
    this.state = { ...ended, refillAt: at + spawnRespawnSeconds(this.spawn) };
  }

  /** The state run on to `to`, with `fought` more in a fight, which hold their slots and do not crumble. */
  private advanced(state: SpawnState, to: number, fought: number): SpawnState {
    let now = state;
    if (this.spawn.hours === 'night') {
      for (let dawn = this.next(DAY_START_HOUR, now.at); dawn <= to; dawn = this.next(DAY_START_HOUR, dawn)) {
        now = this.filled(now, dawn, fought);
        if (now.standing > 0) now = { at: dawn, standing: 0, refillAt: dawn + spawnRespawnSeconds(this.spawn) };
      }
    }
    return this.filled(now, to, fought);
  }

  private filled({ standing, refillAt }: SpawnState, to: number, fought: number): SpawnState {
    const filled = { at: to, standing, refillAt };
    while (filled.standing + fought < this.spawn.maxAlive) {
      const at = this.opensFrom(filled.refillAt);
      if (at > to) break;
      filled.standing += 1;
      filled.refillAt = at + spawnRespawnSeconds(this.spawn);
    }
    return filled;
  }

  /** The first moment at or after `from` in the spawn's hours. */
  private opensFrom(from: number): number {
    const byDay = sunIsUp(hourOfDay(this.startHour * 3600 + from * WORLD_TIME_RATE));
    return this.spawn.hours === 'night' && byDay ? this.next(DAY_END_HOUR, from) : from;
  }

  private next(hour: number, after: number): number {
    return nextHour(hour, this.startHour, after);
  }
}

/** A point of a sector, in its space's coordinates. */
interface Spot {
  sector: string;
  point: Point;
}

/** A part of a walk, in one sector. */
interface Stretch {
  sector: string;
  seconds: number;
}

/** Dreamers travel at a run, which is free and the default. */
const RUN_METERS_PER_SECOND = gaitMetersPerSecond('run');

/**
 * The ways between places. Within a sector a dreamer walks straight, and between sectors from center
 * to center, across the edge two cells of the land grid share or through a door, by the shortest way.
 */
class Atlas {
  private readonly sectors: ReadonlyMap<string, Sector>;
  private readonly carriers = new Map<string, Spot>();
  private readonly legs: ReadonlyMap<string, readonly { to: string; stretches: readonly Stretch[] }[]>;
  private readonly ways = new Map<string, readonly Stretch[]>();
  /** Where a dreamer who gave up wakes. */
  private readonly wakePoint: Spot;

  constructor(sectors: ReadonlyMap<string, Sector>) {
    this.sectors = sectors;
    for (const sector of sectors.values()) {
      for (const npc of sector.npcs) this.carriers.set(npcEntityId(sector.name, npc.id), { sector: sector.name, point: sectorPointInSpace(sector, npc) });
      for (const { fixture, position } of placedFixtures(sector))
        this.carriers.set(fixtureCarrierId(sector.name, fixture.id), { sector: sector.name, point: position });
    }
    this.legs = new Map([...sectors.values()].map((sector) => [sector.name, [...this.legsAcross(sector), ...this.legsThroughDoors(sector)]]));
    const inn = this.sector(WAKE_SECTOR);
    if (inn.spawn === undefined) throw new Error(`${WAKE_SECTOR} has no spawn to wake at`);
    this.wakePoint = { sector: inn.name, point: sectorPointInSpace(inn, inn.spawn) };
  }

  carrier(id: string): Spot {
    const spot = this.carriers.get(id);
    if (spot === undefined) throw new Error(`no sector holds the carrier ${id}`);
    return spot;
  }

  sector(name: string): Sector {
    const sector = this.sectors.get(name);
    if (sector === undefined) throw new Error(`no sector is named ${name}`);
    return sector;
  }

  walk(from: Spot, to: Spot): readonly Stretch[] {
    if (from.sector === to.sector) return [stretch(from.sector, from.point, to.point)];
    return [
      stretch(from.sector, from.point, this.center(from.sector)),
      ...this.way(from.sector, to.sector),
      stretch(to.sector, this.center(to.sector), to.point),
    ];
  }

  walkSeconds(from: Spot, to: Spot): number {
    return secondsOf(this.walk(from, to));
  }

  /** The way back to a fight lost, from where the dreamer wakes. */
  walkBack(to: Spot): readonly Stretch[] {
    return this.walk(this.wakePoint, to);
  }

  private center(name: string): Point {
    return rectCenter(sectorRect(this.sector(name)));
  }

  private legsAcross(sector: Sector): { to: string; stretches: Stretch[] }[] {
    if (sector.kind !== 'outdoor') return [];
    const cell = landCell(sector);
    return [...this.sectors.values()].flatMap((other) => {
      if (other.kind !== 'outdoor') return [];
      const otherCell = landCell(other);
      if (Math.abs(cell.x - otherCell.x) + Math.abs(cell.z - otherCell.z) !== 1) return [];
      const { seconds } = stretch(sector.name, this.center(sector.name), this.center(other.name));
      return [{ to: other.name, stretches: [sector.name, other.name].map((name) => ({ sector: name, seconds: seconds / 2 })) }];
    });
  }

  private legsThroughDoors(sector: Sector): { to: string; stretches: Stretch[] }[] {
    return sector.doors.flatMap((door) => {
      const target = this.sectors.get(door.target.sector);
      const counterpart = target?.doors.find((candidate) => candidate.id === door.target.door);
      if (target === undefined || counterpart === undefined) return [];
      const [out, into] = [resolveDoor(sector, door, bundledModelRegistry()), resolveDoor(target, counterpart, bundledModelRegistry())];
      if (out === undefined || into === undefined) return [];
      const stretches = [stretch(sector.name, this.center(sector.name), out.arrival), stretch(target.name, into.arrival, this.center(target.name))];
      return [{ to: target.name, stretches }];
    });
  }

  /** The shortest way from one sector's center to another's. */
  private way(from: string, to: string): readonly Stretch[] {
    const key = `${from} ${to}`;
    const known = this.ways.get(key);
    if (known !== undefined) return known;
    const open = new Map<string, readonly Stretch[]>([[from, []]]);
    const closed = new Set<string>();
    for (;;) {
      const nearest = least([...open], ([, stretches]) => secondsOf(stretches));
      if (nearest === undefined) throw new Error(`no way leads from ${from} to ${to}`);
      const [reached, way] = nearest;
      if (reached === to) {
        this.ways.set(key, way);
        return way;
      }
      open.delete(reached);
      closed.add(reached);
      for (const leg of this.legs.get(reached)!) {
        if (closed.has(leg.to)) continue;
        const longer = [...way, ...leg.stretches];
        const sofar = open.get(leg.to);
        if (sofar === undefined || secondsOf(longer) < secondsOf(sofar)) open.set(leg.to, longer);
      }
    }
  }
}

function stretch(sector: string, from: Point, to: Point): Stretch {
  return { sector, seconds: distance(from, to) / RUN_METERS_PER_SECOND };
}

function secondsOf(stretches: readonly Pick<Stretch, 'seconds'>[]): number {
  return stretches.reduce((sum, { seconds }) => sum + seconds, 0);
}

/** The item with the least of what `of` gives, the first of several. */
function least<T>(items: readonly T[], of: (item: T) => number): T | undefined {
  let best: { item: T; value: number } | undefined;
  for (const item of items) {
    const value = of(item);
    if (best === undefined || value < best.value) best = { item, value };
  }
  return best?.item;
}

/** A rank a spawn's nightmares may come as, and how often. */
interface FoeRank {
  rank: DropRank;
  share: number;
}

/** What it takes to drive off one nightmare of a spawn, on average over its ranks. */
interface FightCost {
  ranks: readonly FoeRank[];
  /** The fights until one is won, all together. */
  fightSeconds: number;
  /** The rest after the one won. */
  restSeconds: number;
  /** How many are lost before it, and the rest after those. */
  losses: number;
  lostRestSeconds: number;
  /** What they all give a dreamer of the nightmare's level. */
  experience: number;
}

/** A spawn of a land, with what one of its nightmares costs the dreamer: nothing for one they cannot drive off. */
interface LandSpawn {
  spawn: MonsterSpawn;
  kindId: MonsterKindId;
  center: Spot;
  cost: FightCost | undefined;
}

interface RouteLand {
  name: string;
  spawns: readonly LandSpawn[];
  /** The land's commonest kind, and the bounty for it. */
  commonest: MonsterKindId;
  bounty: Bounty;
}

/** The ranks a spawn's nightmares come as. */
function ranksOf({ kind, eliteChance, named }: MonsterSpawn): FoeRank[] {
  if (isBossKindId(kind)) return [{ rank: 'boss', share: 1 }];
  if (named !== undefined) return [{ rank: 'elite', share: 1 }];
  const ranks: FoeRank[] = [
    { rank: 'nightmare', share: 1 - eliteChance },
    { rank: 'elite', share: eliteChance },
  ];
  return ranks.filter(({ share }) => share > 0);
}

/**
 * What a spawn's nightmare costs. A dreamer who cannot drive off its elites leaves them be and
 * fights the rest, and one who cannot drive off its ordinary nightmares leaves the spawn alone.
 */
function fightCost(spawn: MonsterSpawn, fights: FightLookup): FightCost | undefined {
  const ranks = ranksOf(spawn);
  if (spawn.hatches !== undefined) return { ranks, fightSeconds: EGG_SECONDS, restSeconds: 0, losses: 0, lostRestSeconds: 0, experience: 0 };
  const winnable = ranks.filter(({ rank }) => measured(fights, spawn.kind, rank).wonShare >= WINNABLE_SHARE);
  if (winnable[0]?.rank !== ranks[0]!.rank) return undefined;
  const whole = winnable.reduce((sum, { share }) => sum + share, 0);
  const cost = {
    ranks: winnable.map(({ rank, share }) => ({ rank, share: share / whole })),
    fightSeconds: 0,
    restSeconds: 0,
    losses: 0,
    lostRestSeconds: 0,
    experience: 0,
  };
  for (const { rank, share } of cost.ranks) {
    const { seconds, restSeconds, wonShare, experience } = measured(fights, spawn.kind, rank);
    const losses = 1 / wonShare - 1;
    cost.fightSeconds += share * seconds * (1 + losses);
    cost.restSeconds += share * restSeconds;
    cost.losses += share * losses;
    cost.lostRestSeconds += share * restSeconds * losses;
    cost.experience += share * experience * (1 + losses);
  }
  return cost;
}

function measured(fights: FightLookup, kindId: MonsterKindId, rank: DropRank): FightMeasure {
  const measure = fights(kindId, rank);
  if (measure === undefined) throw new Error(`no fight was measured against a ${kindId} of rank ${rank}`);
  return measure;
}

function routeLand(name: string, atlas: Atlas, sectors: readonly Sector[], fights: FightLookup): RouteLand {
  const spawns = sectors.flatMap((sector) =>
    sector.monsterSpawns.map((spawn): LandSpawn => {
      const center = { sector: sector.name, point: rectCenter(spawnArea(atlas.sector(sector.name), spawn)) };
      return { spawn, kindId: spawn.kind, center, cost: fightCost(spawn, fights) };
    }),
  );
  const kinds = bountyLands(sectors).flatMap((land) => land.kinds.filter(({ rare }) => rare === undefined).map((kept) => ({ sector: land.name, kept })));
  const commonest = least(kinds, ({ kept }) => -kept.alive);
  if (commonest === undefined) throw new Error(`${name} keeps no nightmare at every hour`);
  const [bounty] = dayBounties(ANY_DAY, [{ name: commonest.sector, kinds: [commonest.kept], wayLevel: 0 }]);
  return { name, spawns, commonest: commonest.kept.kind, bounty: bounty! };
}

/** A season as a dreamer with these fights finds it. */
interface SeasonWalk {
  route: SeasonRoute;
  atlas: Atlas;
  lands: readonly RouteLand[];
}

function walkOf(route: SeasonRoute, { sectors, fights }: PlayTimeInput): SeasonWalk {
  const atlas = new Atlas(sectors);
  return {
    route,
    atlas,
    lands: route.landNames.map((name) =>
      routeLand(
        name,
        atlas,
        [...sectors.values()].filter((sector) => route.landOf(sector.name) === name),
        fights,
      ),
    ),
  };
}

/** Whether driving off a nightmare of the spawn counts toward the objective. A trophy is found wherever its kind is driven off. */
function countsToward(objective: QuestObjective, { spawn, kindId, center }: LandSpawn): boolean {
  return drivesOff(objective, kindId, center.sector, spawn.named) || (objective.kind === 'collect' && objective.monsterKind === kindId);
}

/** One event of a run, in order: what the dreamer spent it on, how long it took, and in which land, none for Edaria. */
type RouteEvent = { land: string | undefined; seconds: number } & (
  | { kind: 'rest' | 'wake' | 'walk' | 'wait' }
  /** A thing handled, a place held, or a nightmare led somewhere. */
  | { kind: 'deed' }
  /** One nightmare driven off, with the fights lost to it before, and the experience they give a dreamer of its level. */
  | { kind: 'fight'; monsterKind: MonsterKindId; ranks: readonly FoeRank[]; losses: number; experience: number }
  /** A stop at a carrier, with what was turned in and taken there. */
  | { kind: 'carrier'; carrier: string; turnedIn: readonly ActiveQuest[]; taken: readonly ActiveQuest['questId'][] }
);

/** Something to do at a spot that is no fight, and how long it takes there. */
interface Deed {
  objective: QuestObjective;
  spot: Spot;
  seconds: number;
}

/** The dreamer as the quest rules read them, of no people whose own quest they would be given. */
const ANYONE = { people: undefined };

/** A dreamer on the route, from where it starts at `startHour` until its chain is done and every land of it played. The route's first lands suit the level it is set out at, so their bounties stand for the day's three. */
class Journey {
  readonly events: RouteEvent[] = [];
  private readonly walk: SeasonWalk;
  private readonly route: SeasonRoute;
  private readonly startHour: number;
  private readonly supplies: ReadonlyMap<LandSpawn, SpawnSupply>;
  private readonly visited = new Set<string>();
  private spot: Spot;
  private seconds = 0;
  private log: QuestLog;
  /** The nightmares met on the way and not fought yet. */
  private met = 0;

  constructor(walk: SeasonWalk, startHour: number) {
    this.walk = walk;
    this.route = walk.route;
    this.startHour = startHour;
    this.log = { ...NO_QUESTS, done: [...walk.route.before], bounties: walk.lands.slice(0, SOMNIO_PROTOCOL_CONSTANTS.maxBounties).map(({ bounty }) => bounty) };
    this.supplies = new Map(walk.lands.flatMap(({ spawns }) => spawns.map((each) => [each, new SpawnSupply(each.spawn, startHour)])));
    this.spot = walk.atlas.carrier(walk.route.start);
  }

  /** Plays the chain through, and then every land it never led to. A land the chain passes over is played before the first one beyond it. */
  play(): RouteEvent[] {
    for (let next = this.nextQuest(); next !== undefined; next = this.nextQuest()) {
      const before = this.log;
      const land = this.landAskedFor(next);
      const passed = land === undefined ? [] : this.route.landNames.slice(0, this.route.landNames.indexOf(land));
      for (const other of passed) if (!this.visited.has(other)) this.playLand(other);
      this.playLand(land);
      if (this.log === before) throw new Error(`the route gets no further with ${next}`);
    }
    for (const land of this.route.landNames) if (!this.visited.has(land)) this.playLand(land);
    return this.events;
  }

  private nextQuest(): QuestId | undefined {
    return this.route.chain.find((questId) => !this.log.done.includes(questId));
  }

  /** The land the quest sends the dreamer to now, none for Edaria: its giver's, then its objectives' in order, then its turn-in's. */
  private landAskedFor(questId: QuestId): string | undefined {
    const { giver, turnIn } = quest(questId);
    if (!this.log.active.some((held) => held.questId === questId)) return this.route.landOfCarrier(giver);
    const objective = this.unmet().find((each) => each.held.questId === questId)?.objective;
    return objective === undefined ? this.route.landOfCarrier(turnIn) : this.landOfObjective(objective);
  }

  private landOfObjective(objective: QuestObjective): string | undefined {
    switch (objective.kind) {
      case 'visit':
        return this.route.landOfCarrier(objective.carrier);
      case 'reach':
      case 'handle':
      case 'stay':
      case 'lead':
        return this.route.landOf(objective.sector);
      case 'driveOff':
      case 'collect':
        return this.walk.lands.find(({ spawns }) => spawns.some((each) => countsToward(objective, each)))?.name;
      case 'mend':
        return undefined;
    }
  }

  private unmet(): { held: ActiveQuest; objective: QuestObjective }[] {
    return this.log.active.flatMap((held) =>
      heldQuest(held).objectives.flatMap((objective, index) => (objectiveOpen(held, index) ? [{ held, objective }] : [])),
    );
  }

  /** Everything to do in the land, or in Edaria: takes its quests, does what any quest held asks there, then turns in what is done, until nothing is left. */
  private playLand(name: string | undefined): void {
    if (name !== undefined) this.visited.add(name);
    const land = this.walk.lands.find((candidate) => candidate.name === name);
    const carriers = [...new Set(this.route.quests.flatMap(carriersOf))].filter((carrier) => this.route.landOfCarrier(carrier) === name);
    const nearest = (asked: (carrier: string) => boolean): string | undefined =>
      least(carriers.filter(asked), (carrier) => this.walkSeconds(this.walk.atlas.carrier(carrier)));
    for (;;) {
      const asked = nearest(
        (carrier) => this.offers(carrier) || this.unmet().some(({ objective }) => objective.kind === 'visit' && objective.carrier === carrier),
      );
      const deed = asked === undefined ? this.nextDeed(name) : undefined;
      // One that has to wait for its hour comes last, once nothing else is left to do meanwhile.
      const now = deed !== undefined && this.secondsToHour(deed.objective) === 0 ? deed : undefined;
      const fight = asked === undefined && now === undefined && land !== undefined ? this.nextFight(land) : undefined;
      if (asked !== undefined) this.stopAt(asked);
      else if (now !== undefined) this.doDeed(now);
      else if (fight !== undefined) this.fight(land!, fight);
      else if (deed !== undefined) this.doDeed(deed);
      else {
        const turnIn = nearest((carrier) => this.log.active.some((held) => questComplete(held) && turnedInAt(held, { id: carrier })));
        if (turnIn === undefined) return;
        this.stopAt(turnIn);
      }
    }
  }

  private offers(carrier: string): boolean {
    return this.questsOffered(carrier).length > 0 || this.bountiesOffered(carrier).length > 0;
  }

  private questsOffered(carrier: string): QuestId[] {
    return this.route.quests.filter((questId) => quest(questId).giver === carrier && mayAccept(questId, this.log, ANYONE));
  }

  private bountiesOffered(carrier: string): Bounty[] {
    return this.log.bounties.filter((bounty) => bountyTurnedInAt(bounty, { id: carrier }) && mayTakeBounty(bounty, this.log));
  }

  private stopAt(carrier: string): void {
    this.walkTo(this.walk.atlas.carrier(carrier));
    this.log = advancedQuests(this.log, visiting(carrier));
    const turnedIn = this.log.active.filter((held) => questComplete(held) && turnedInAt(held, { id: carrier }));
    for (const { questId } of turnedIn) this.log = withTurnedIn(this.log, questId);
    const before = this.log.active;
    for (const questId of this.questsOffered(carrier)) this.log = withAccepted(this.log, questId);
    for (const bounty of this.bountiesOffered(carrier)) this.log = withAcceptedBounty(this.log, bounty);
    const taken = this.log.active.slice(before.length).map(({ questId }) => questId);
    this.log = advancedQuests(this.log, (objective, progress) => (this.hopeless(objective) ? objectiveGoal(objective) : progress));
    const told = (questIds: readonly ActiveQuest['questId'][]): number => questIds.filter(isQuestId).length;
    const seconds = CARRIER_SECONDS.stop + CARRIER_SECONDS.story * told(taken) + CARRIER_SECONDS.closing * told(turnedIn.map(({ questId }) => questId));
    this.spend({ kind: 'carrier', land: this.route.landOf(this.spot.sector), seconds, carrier, turnedIn, taken });
  }

  /** Whether the dreamer can drive off none of the nightmares the objective asks for. The route goes on as if it were met, so that the lands after it are measured too. */
  private hopeless(objective: QuestObjective): boolean {
    const asked = this.walk.lands.flatMap(({ spawns }) => spawns.filter((each) => countsToward(objective, each)));
    return asked.length > 0 && asked.every(({ cost }) => cost === undefined);
  }

  /** The next thing to do in the land that is no fight, the one with the shortest walk and wait: a place to reach or to hold, a thing to handle, or a nightmare to lead. */
  private nextDeed(land: string | undefined): Deed | undefined {
    const deeds = this.unmet().flatMap(({ held, objective }) => {
      if (!('sector' in objective) || objective.sector === undefined || this.route.landOf(objective.sector) !== land) return [];
      return this.deedOf(objective, held) ?? [];
    });
    return least(deeds, ({ objective, spot }) => this.secondsToHour(objective) + this.walkSeconds(spot));
  }

  private deedOf(objective: QuestObjective, held: ActiveQuest): Deed | undefined {
    if (objective.kind !== 'reach' && objective.kind !== 'handle' && objective.kind !== 'stay' && objective.kind !== 'lead') return undefined;
    const sector = this.walk.atlas.sector(objective.sector);
    const at = (point: Point): Spot => ({ sector: sector.name, point: sectorPointInSpace(sector, point) });
    switch (objective.kind) {
      case 'reach':
        return {
          objective,
          spot: objective.place === undefined ? { sector: sector.name, point: rectCenter(sectorRect(sector)) } : at(objective.place),
          seconds: 0,
        };
      case 'handle': {
        const done = held.progress[heldQuest(held).objectives.indexOf(objective)] ?? 0;
        const thing = sector.things.filter(({ group }) => group === objective.things)[done]!;
        return { objective, spot: at(sector.placements.find(({ id }) => id === thing.placement)!), seconds: HANDLING[thing.verb!].seconds };
      }
      case 'stay':
        return { objective, spot: at(objective.place), seconds: objective.seconds };
      case 'lead': {
        const herd = this.walk.lands.flatMap(({ spawns }) => spawns.filter(({ kindId }) => kindId === objective.monsterKind));
        const spot = at(objective.place);
        const from = least(herd, ({ center }) => distance(center.point, spot.point))!.center;
        return { objective, spot: from, seconds: distance(from.point, spot.point) / monsterKind(objective.monsterKind).chaseMetersPerSecond };
      }
    }
  }

  /** The seconds until the hours an objective keeps to begin: none while they last, and for one that keeps to no hours. */
  private secondsToHour(objective: QuestObjective): number {
    if (objective.kind !== 'stay' || objective.hours === undefined) return 0;
    const { from, to } = objective.hours;
    const hour = hourOfDay(this.startHour * 3600 + this.seconds * WORLD_TIME_RATE);
    return hour >= from && hour < to ? 0 : nextHour(from, this.startHour, this.seconds) - this.seconds;
  }

  /** Walks to a deed, waits for its hour where it has one, and does it. */
  private doDeed({ objective, spot, seconds }: Deed): void {
    this.walkTo(spot);
    const land = this.route.landOf(spot.sector);
    const wait = this.secondsToHour(objective);
    if (wait > 0) this.spend({ kind: 'wait', land, seconds: wait });
    if (seconds > 0) this.spend({ kind: 'deed', land, seconds });
    this.log = advancedQuests(this.log, (each, progress) =>
      each !== objective ? progress : objective.kind === 'handle' ? progress + 1 : objectiveGoal(objective),
    );
  }

  /**
   * The spawn the dreamer turns to: of each kind asked for or met on the way, the spawn where one is
   * driven off soonest, and of those the one whose fight begins first.
   */
  private nextFight(land: RouteLand): LandSpawn | undefined {
    const unmet = this.unmet();
    const wanted = land.spawns.flatMap((each) => {
      const { cost, kindId, center } = each;
      const asked = unmet.some(({ objective }) => countsToward(objective, each)) || (this.met >= 1 && kindId === land.commonest);
      if (cost === undefined || !asked) return [];
      const begins = this.supplies.get(each)!.standsAt(this.seconds + this.walkSeconds(center));
      return [{ each, begins, ends: begins + untilDrivenOff(this.walk.atlas, center, cost) }];
    });
    const soonest = [...new Set(wanted.map(({ each }) => each.kindId))].map((kindId) =>
      least(
        wanted.filter(({ each }) => each.kindId === kindId),
        ({ ends }) => ends,
      ),
    );
    return least(soonest, (fight) => fight!.begins)?.each;
  }

  /** Walks to the spawn, waits for a nightmare, and fights until one is driven off, waking and walking back after each fight lost. */
  private fight(land: RouteLand, each: LandSpawn): void {
    const { kindId, center } = each;
    const cost = each.cost!;
    this.walkTo(center);
    const supply = this.supplies.get(each)!;
    const begunAt = supply.standsAt(this.seconds);
    if (begunAt > this.seconds) this.spend({ kind: 'wait', land: land.name, seconds: begunAt - this.seconds });
    this.seconds = begunAt;
    if (cost.losses > 0) {
      this.spend({ kind: 'wake', land: land.name, seconds: cost.losses * WAKE_SECONDS });
      for (const { sector, seconds } of this.walk.atlas.walkBack(center)) {
        this.spend({ kind: 'walk', land: this.route.landOf(sector), seconds: cost.losses * seconds });
      }
      this.spend({ kind: 'rest', land: land.name, seconds: cost.lostRestSeconds });
    }
    this.spend({
      kind: 'fight',
      land: land.name,
      seconds: cost.fightSeconds,
      monsterKind: kindId,
      ranks: cost.ranks,
      losses: cost.losses,
      experience: cost.experience,
    });
    supply.driveOff(begunAt, this.seconds);
    this.spend({ kind: 'rest', land: land.name, seconds: cost.restSeconds });
    const before = this.log;
    this.log = advancedQuests(this.log, (objective, progress) => (countsToward(objective, each) ? progress + 1 : progress));
    const askedByQuest = this.log.active.some((held, index) => held.definition === undefined && held !== before.active[index]);
    if (askedByQuest) this.met += MET_PER_ASKED;
    else if (this.met >= 1 && kindId === land.commonest) this.met -= 1;
  }

  private walkSeconds(to: Spot): number {
    return this.walk.atlas.walkSeconds(this.spot, to);
  }

  private walkTo(to: Spot): void {
    for (const { sector, seconds } of this.walk.atlas.walk(this.spot, to))
      if (seconds > 0) this.spend({ kind: 'walk', land: this.route.landOf(sector), seconds });
    this.spot = to;
  }

  private spend(event: RouteEvent): void {
    this.events.push(event);
    this.seconds += event.seconds;
  }
}

/** From the start of the first fight until a nightmare is driven off, each fight lost before it costing the wake, the rest, and the way back. */
function untilDrivenOff(atlas: Atlas, center: Spot, { fightSeconds, lostRestSeconds, losses }: FightCost): number {
  return fightSeconds + lostRestSeconds + losses * (WAKE_SECONDS + secondsOf(atlas.walkBack(center)));
}

function carriersOf(questId: QuestId): string[] {
  const { giver, turnIn, objectives } = quest(questId);
  return [giver, turnIn, ...objectives.flatMap((objective) => (objective.kind === 'visit' ? [objective.carrier] : []))];
}

/** What one foe driven off leaves a dreamer, on average. */
interface ExpectedDrops {
  rares: number;
  setPieces: number;
  /** What the shopkeeper pays for all of it. */
  coins: number;
}

/**
 * What a foe of the tier and rank leaves a dreamer of the role with no path: the items worked out
 * from the odds, an ordinary nightmare's rares from the mean wait for one, a boss's set pieces from
 * the mean wait for one, and their price averaged over drops rolled, a boss's set pieces among them.
 */
function expectedDrops(tier: Tier, rank: DropRank, role: Role, bossKind?: BossKindId): ExpectedDrops {
  const { rolls, chance, rarities } = DROP_ODDS[rank];
  const rares = rank === 'nightmare' ? 1 / meanWait(rareChance) : rolls * chance * rareShare(rarities);
  const setPieces = rank === 'boss' && isSetTier(tier) ? 1 / meanWait(setChance) : 0;
  return { rares, setPieces, coins: expectedSale(tier, rank, role, bossKind) };
}

function rareShare(weights: Readonly<Record<'common' | 'uncommon' | 'rare', number>>): number {
  return weights.rare / (weights.common + weights.uncommon + weights.rare);
}

const sales = new Map<string, number>();

function expectedSale(tier: Tier, rank: DropRank, role: Role, bossKind: BossKindId | undefined): number {
  const key = `drops ${tier} ${rank} ${role} ${bossKind ?? ''}`;
  const known = sales.get(key);
  if (known !== undefined) return known;
  const random = seededSequence(hashString(key));
  let coins = 0;
  let misses = 0;
  for (let sample = 0; sample < SALE_SAMPLES; sample += 1) {
    const rolled = rollDrops({ tier, level: tierBand(tier).first, rank, role, spec: undefined, bossKind, misses, owned: [] }, random);
    misses = rolled.misses;
    for (const item of rolled.items) coins += salePrice(item);
  }
  sales.set(key, coins / SALE_SAMPLES);
  return coins / SALE_SAMPLES;
}

/** Where coins come from. `sales` are of everything nightmares drop, so they are the most it can bring. What a quest or a bounty gives is kept. */
export const COIN_SOURCES = ['nightmares', 'sales', 'quests', 'bounties'] as const;
export type CoinSource = (typeof COIN_SOURCES)[number];

/** What events pay. */
interface Pay {
  coins: Record<CoinSource, number>;
  rares: number;
  setPieces: number;
}

function payOf(events: readonly RouteEvent[], role: Role): Pay {
  const pay: Pay = { coins: { nightmares: 0, sales: 0, quests: 0, bounties: 0 }, rares: 0, setPieces: 0 };
  for (const event of events) {
    if (event.kind === 'fight') {
      if (isBroodKindId(event.monsterKind)) continue;
      const { tier, bounty } = monsterKind(event.monsterKind);
      pay.coins.nightmares += bounty;
      for (const { rank, share } of event.ranks) {
        const drops = expectedDrops(tier, rank, role, rank === 'boss' && isBossKindId(event.monsterKind) ? event.monsterKind : undefined);
        pay.coins.sales += share * drops.coins;
        pay.rares += share * drops.rares;
        pay.setPieces += share * drops.setPieces;
      }
    } else if (event.kind === 'carrier') {
      for (const held of event.turnedIn) {
        const reward: QuestReward = heldQuest(held).reward ?? {};
        pay.coins[held.definition === undefined ? 'quests' : 'bounties'] += reward.coins ?? 0;
        if (reward.gear === undefined) continue;
        if (reward.setPiece === true && isSetTier(reward.gear)) pay.setPieces += 1;
        else if (reward.gearRarity === undefined) pay.rares += rareShare(QUEST_GEAR_RARITIES);
      }
    }
  }
  return pay;
}

/** What a run through a stretch of a season earns, and what its falls cost, on average. */
export interface CoinStretch {
  hours: number;
  /** From nightmares, quests, and bounties. */
  coinsPerHour: number;
  /** What selling everything nightmares drop brings beside them. */
  salesPerHour: number;
  falls: number;
  /** What repairing after every fall costs. */
  repairs: number;
}

/** What `runs` runs earn and what their falls cost, on average, from the events of them all. A lone dreamer has nobody to raise them, so each fall is given up and costs both wears. */
export function coinStretch(events: readonly RouteEvent[], runs: number, { role, kits }: Pick<PlayTimeInput, 'role' | 'kits'>): CoinStretch {
  const { coins } = payOf(events, role);
  const hours = secondsOf(events) / 3600;
  // An egg fells nobody, and no fight against one is measured, so it has no kit.
  const fallen = events.filter((event) => event.kind === 'fight').filter(({ losses }) => losses > 0);
  return {
    hours: hours / runs,
    coinsPerHour: (coins.nightmares + coins.quests + coins.bounties) / hours,
    salesPerHour: coins.sales / hours,
    falls: fallen.reduce((sum, { losses }) => sum + losses, 0) / runs,
    repairs: fallen.reduce((sum, { losses, monsterKind: kindId }) => sum + losses * fallPrice(kits(kindId)), 0) / runs,
  };
}

/** What repairing everything worn costs after a fall given up. */
function fallPrice(kit: Inventory): number {
  return repairAllPrice(wornBy(wornBy(kit, WEAR.fall), WEAR.giveUp).equipped);
}

/** Where experience comes from. A fight's includes what mending in it gives. */
export const EXPERIENCE_SOURCES = ['nightmares', 'quests', 'bounties'] as const;
export type ExperienceSource = (typeof EXPERIENCE_SOURCES)[number];

/** How a dreamer grows over a run: their level on first reaching each land, once they have done the last thing there, and at the end, and the experience from each source. */
interface Growth {
  arrivals: ReadonlyMap<string, number>;
  leavings: ReadonlyMap<string, number>;
  level: number;
  experience: Record<ExperienceSource, number>;
}

/**
 * A run's events taken in order by a dreamer setting out at a level, each paying as the rules pay a
 * dreamer of the level they stand at then. A fight's experience was measured at its nightmare's
 * level, so it is scaled as `nightmareExperience` reads that level against theirs, mending's alike.
 */
function growthOf(events: readonly RouteEvent[], from: number): Growth {
  let progress: LevelProgress = { level: from, experience: 0 };
  const arrivals = new Map<string, number>();
  const leavings = new Map<string, number>();
  const experience: Record<ExperienceSource, number> = { nightmares: 0, quests: 0, bounties: 0 };
  const gain = (source: ExperienceSource, amount: number): void => {
    experience[source] += amount;
    progress = gained(progress.level, progress.experience, amount);
  };
  for (const event of events) {
    if (event.land !== undefined && !arrivals.has(event.land)) arrivals.set(event.land, levelOf(progress));
    if (event.kind === 'fight') {
      const { level } = monsterKind(event.monsterKind);
      gain('nightmares', (event.experience * nightmareExperience(level, 'nightmare', progress.level)) / killExperience(level));
    } else if (event.kind === 'carrier') {
      for (const { questId, definition } of event.turnedIn) {
        gain(definition === undefined ? 'quests' : 'bounties', turnInExperience(definition === undefined ? questId : definition, progress.level));
      }
    }
    if (event.land !== undefined && event.kind !== 'walk') leavings.set(event.land, levelOf(progress));
  }
  return { arrivals, leavings, level: levelOf(progress), experience };
}

/** The level, and the share of the way to the next gathered. */
function levelOf({ level, experience }: LevelProgress): number {
  const toNext = experienceToNext(level);
  return toNext === undefined ? level : level + experience / toNext;
}

/** A nightmare of a land as the dreamer finds it. */
export interface LandFoe {
  kindId: MonsterKindId;
  rank: DropRank;
  wonShare: number;
}

export interface LandTime {
  land: string;
  /** Every minute spent in the land. None while a nightmare of the route there cannot be driven off. */
  minutes: number | undefined;
  /** The nightmares of the route there that cannot be driven off. */
  beyond: readonly LandFoe[];
  /**
   * The nightmare the dreamer fares worst against of every one a quest of the route asks for in the
   * land and one of each kind that sets a bounty there, and whether they finish the land alone.
   */
  worst: LandFoe;
  finishedAlone: boolean;
  /** The level the dreamer reaches the land at, and the one they stand at once they have done the last thing there, each a fraction for the way to the next. */
  arrivalLevel: number;
  leavingLevel: number;
}

/** A boss fought again each time it comes back. */
interface BossWait {
  kindId: MonsterKindId;
  killsPerSetPiece: number;
  /** None for a boss the dreamer cannot drive off. */
  hoursPerSetPiece: number | undefined;
}

/** The whole route through spring, and what it brings. */
export interface SpringTime {
  hours: number;
  /** Hours of the route for each rare and each set piece found on it, quests' gifts included. */
  hoursPerRare: number;
  hoursPerSetPiece: number;
  coinsPerHour: Readonly<Record<CoinSource, number>>;
  /** The coins of the whole route. */
  purse: CoinStretch;
  /** The level at the end, a fraction for the way to the next, and the hours each level took on average. */
  level: number;
  hoursPerLevel: number;
  experiencePerHour: Readonly<Record<ExperienceSource, number>>;
  /** The seconds of the route for each nightmare driven off on it. */
  secondsPerKill: number;
}

/** The seasons after summer up to winter's Heart, each projected by `climbHours`. */
export const CLIMB_SEASONS = ['autumn', 'winter'] as const;

/**
 * The hours a dreamer who goes on as they went through spring takes through the season's levels.
 * Each level asks the kills of their own level its experience comes to (`experienceToNext` over
 * `killExperience`), of which kills earn the share of spring's experience they earned there. Each
 * kill takes spring's seconds a kill, which already holds the rest of the route's time.
 */
export function climbHours(spring: SpringTime, season: (typeof CLIMB_SEASONS)[number]): number {
  const experience = Object.values(spring.experiencePerHour).reduce((total, perHour) => total + perHour, 0);
  const killShare = spring.experiencePerHour.nightmares / experience;
  let seconds = 0;
  for (let level = SEASON_LEVELS[season].first; level <= SEASON_LEVELS[season].last; level += 1) {
    seconds += (experienceToNext(level)! / killExperience(level)) * killShare * spring.secondsPerKill;
  }
  return seconds / 3600;
}

export interface PlayTime {
  /** Spring's lands in order, averaged over a start at each hour of the world's day, as every number of the route is. */
  lands: readonly LandTime[];
  edariaMinutes: number;
  /** None while some land gives no time. */
  spring: SpringTime | undefined;
  /** The ordinary nightmares driven off for each rare they drop. */
  nightmaresPerRare: number;
  bosses: readonly BossWait[];
}

/** A season played through from each hour of the world's day, and what is read off every run. */
class SeasonRuns {
  readonly walk: SeasonWalk;
  readonly events: readonly RouteEvent[];
  /** Every run's events until the dreamer first reaches the season's last land, its Heart. */
  readonly toTheHeart: readonly RouteEvent[];
  readonly growths: readonly Growth[];
  readonly lands: readonly LandTime[];

  constructor(route: SeasonRoute, input: PlayTimeInput) {
    this.walk = walkOf(route, input);
    const runs = Array.from({ length: HOURS_PER_DAY }, (_, startHour) => new Journey(this.walk, startHour).play());
    this.events = runs.flat();
    const heart = route.landNames.at(-1);
    this.toTheHeart = runs.flatMap((events) =>
      events.slice(
        0,
        events.findIndex(({ land }) => land === heart),
      ),
    );
    this.growths = runs.map((events) => growthOf(events, route.level));
    this.lands = this.walk.lands.map((land): LandTime => {
      const { name } = land;
      const { route: met, every } = foesOf(route, land, input.fights);
      const beyond = met.filter(({ wonShare }) => wonShare < WINNABLE_SHARE);
      const worst = least(every, ({ wonShare }) => wonShare)!;
      return {
        land: name,
        minutes: beyond.length > 0 ? undefined : this.minutesOf((event) => event.land === name),
        beyond,
        worst,
        finishedAlone: worst.wonShare >= ALONE_SHARE,
        arrivalLevel: this.meanGrowth(({ arrivals }) => arrivals.get(name)!),
        leavingLevel: this.meanGrowth(({ leavings }) => leavings.get(name)!),
      };
    });
  }

  get hours(): number {
    return this.minutesOf(() => true) / 60;
  }

  get level(): number {
    return this.meanGrowth((growth) => growth.level);
  }

  perRun(total: number): number {
    return total / this.growths.length;
  }

  minutesOf(counts: (event: RouteEvent) => boolean): number {
    return this.perRun(this.events.reduce((sum, event) => sum + (counts(event) ? event.seconds : 0), 0)) / 60;
  }

  meanGrowth(of: (growth: Growth) => number): number {
    return this.perRun(this.growths.reduce((sum, growth) => sum + of(growth), 0));
  }
}

/** What a dreamer has gathered on reaching the season's Heart, quests' gifts included. */
interface Gathered {
  /** From nightmares, quests, and bounties. */
  coins: number;
  /** What everything nightmares dropped sells for. */
  sales: number;
  rares: number;
  setPieces: number;
}

/** How long a season takes a lone dreamer, land by land, the level they end it at, and what it cost and brought them. */
export interface SeasonTime {
  lands: readonly LandTime[];
  hours: number;
  level: number;
  quests: number;
  /** How often they fall over the whole of it. */
  falls: number;
  atTheHeart: Gathered;
  /** The coins of the way there. */
  purse: CoinStretch;
}

/** How long summer takes a lone dreamer who comes to it at its first level. */
export function summerTime(input: PlayTimeInput): SeasonTime {
  const runs = new SeasonRuns(SUMMER_ROUTE, input);
  const { coins, rares, setPieces } = payOf(runs.toTheHeart, input.role);
  return {
    lands: runs.lands,
    hours: runs.hours,
    level: runs.level,
    quests: SUMMER_ROUTE.quests.length,
    falls: runs.perRun(runs.events.reduce((sum, event) => sum + (event.kind === 'fight' ? event.losses : 0), 0)),
    atTheHeart: {
      coins: runs.perRun(coins.nightmares + coins.quests + coins.bounties),
      sales: runs.perRun(coins.sales),
      rares: runs.perRun(rares),
      setPieces: runs.perRun(setPieces),
    },
    purse: coinStretch(runs.toTheHeart, runs.growths.length, input),
  };
}

/** How long spring takes a lone dreamer of the role, and what it brings them. */
export function playTime(input: PlayTimeInput): PlayTime {
  const { role } = input;
  const runs = new SeasonRuns(SPRING_ROUTE, input);
  const { walk: spring, events, lands, hours, level } = runs;
  const pay = payOf(events, role);
  const perRun = (total: number): number => runs.perRun(total);

  return {
    lands,
    edariaMinutes: runs.minutesOf((event) => event.land === undefined),
    spring: lands.some(({ minutes }) => minutes === undefined)
      ? undefined
      : {
          hours,
          hoursPerRare: hours / perRun(pay.rares),
          hoursPerSetPiece: hours / perRun(pay.setPieces),
          coinsPerHour: Object.fromEntries(COIN_SOURCES.map((source) => [source, perRun(pay.coins[source]) / hours])) as Record<CoinSource, number>,
          purse: coinStretch(events, runs.growths.length, input),
          level,
          hoursPerLevel: hours / (level - 1),
          experiencePerHour: Object.fromEntries(
            EXPERIENCE_SOURCES.map((source) => [source, runs.meanGrowth((growth) => growth.experience[source]) / hours]),
          ) as Record<ExperienceSource, number>,
          secondsPerKill: (hours * 3600) / perRun(events.filter((event) => event.kind === 'fight').length),
        },
    nightmaresPerRare: 1 / expectedDrops(monsterKind(spring.lands[0]!.commonest).tier, 'nightmare', role).rares,
    bosses: bossWaits(spring, role),
  };
}

/** The nightmares the route fights in the land, and those and one of each kind that sets a bounty there. */
function foesOf({ quests }: SeasonRoute, { spawns, commonest }: RouteLand, fights: FightLookup): { route: LandFoe[]; every: LandFoe[] } {
  const objectives = quests.flatMap((questId) => quest(questId).objectives);
  const foes = (kept: (each: LandSpawn) => boolean): LandFoe[] =>
    [...new Set(spawns.filter((each) => each.spawn.hatches === undefined && kept(each)).map(({ kindId }) => kindId))].map((kindId) => {
      const ranks = spawns.filter((each) => each.kindId === kindId).map(({ spawn }) => ranksOf(spawn)[0]!.rank);
      const rank = ranks.includes('nightmare') ? 'nightmare' : ranks[0]!;
      return { kindId, rank, wonShare: measured(fights, kindId, rank).wonShare };
    });
  const asked = (each: LandSpawn): boolean => objectives.some((objective) => countsToward(objective, each));
  const route = (each: LandSpawn): boolean => asked(each) || each.kindId === commonest;
  return { route: foes(route), every: foes((each) => route(each) || (each.spawn.hours === undefined && !isBossKindId(each.kindId))) };
}

/** Each boss of the season, fought as soon as it stands again, its respawn counted from its fall and long enough to rest in. */
function bossWaits({ atlas, lands }: SeasonWalk, role: Role): BossWait[] {
  return lands.flatMap(({ spawns }) =>
    spawns.flatMap(({ spawn, kindId, center, cost }): BossWait[] => {
      if (!isBossKindId(kindId)) return [];
      const { setPieces } = expectedDrops(monsterKind(kindId).tier, 'boss', role, kindId);
      const killsPerSetPiece = 1 / setPieces;
      if (cost === undefined) return [{ kindId, killsPerSetPiece, hoursPerSetPiece: undefined }];
      const seconds = spawnRespawnSeconds(spawn) + untilDrivenOff(atlas, center, cost);
      return [{ kindId, killsPerSetPiece, hoursPerSetPiece: (seconds * killsPerSetPiece) / 3600 }];
    }),
  );
}
