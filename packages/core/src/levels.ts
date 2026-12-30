import { LEVEL_CAP } from '@somnio/protocol';
import type { Bounty } from './bounties.ts';
import { NO_STATS } from './items.ts';
import type { Stats, Tier } from './items.ts';
import { SEASONS, landOf, seasonTier } from './lands.ts';
import type { LandSeason, Season } from './lands.ts';
import type { DropRank } from './loot.ts';
import { isBossKindId, monsterKind } from './monsterKinds.ts';
import type { MonsterKindId } from './monsterKinds.ts';
import { namedElite } from './namedElites.ts';
import { quest } from './quests.ts';
import type { Quest, QuestId } from './quests.ts';
import { carrierSector } from './sector.ts';

/**
 * Levels and experience: how much a dreamer gains, how much each level asks, and how a nightmare's
 * level reads against theirs. Every number is tuned in play, as `COMBAT`'s are.
 */

/** The levels each season's nightmares stand at, and the Sleeper's dungeon's, first to last. */
export const SEASON_LEVELS = {
  spring: { first: 1, last: 6 },
  summer: { first: 7, last: 12 },
  autumn: { first: 13, last: 18 },
  winter: { first: 19, last: 24 },
  sleeper: { first: 25, last: 30 },
} as const satisfies Record<Season | 'sleeper', { first: number; last: number }>;

/** The band of levels a tier's nightmares stand at: that of the season, or the dungeon, whose tier it is. */
export function tierBand(tier: Tier): { first: number; last: number } {
  return SEASON_LEVELS[([...SEASONS, 'sleeper'] as const).find((season) => seasonTier(season) === tier)!];
}

/** How a target's level reads against the dreamer's, from far below to far above. */
export const CON_COLORS = ['gray', 'green', 'yellow', 'orange', 'red'] as const;
export type ConColor = (typeof CON_COLORS)[number];

/** A dreamer's level and the experience gathered since they reached it. */
export interface LevelProgress {
  level: number;
  experience: number;
}

/** How many times an ordinary nightmare's experience each rank of foe gives. */
const RANK_EXPERIENCE = { nightmare: 1, elite: 2, boss: 5 } as const satisfies Record<DropRank, number>;

/** The most levels above a dreamer a nightmare pays more for. */
const LEVELS_ABOVE_PAID = 4;

/** Whether the value is a level a dreamer can stand at: a whole number from 1 to `LEVEL_CAP`. */
export function isLevel(value: number): boolean {
  return Number.isInteger(value) && value >= 1 && value <= LEVEL_CAP;
}

/** The experience an ordinary nightmare of the level gives a dreamer of the same level: the unit every other amount is counted in. */
export function killExperience(level: number): number {
  return 45 + 5 * level;
}

/** The experience the level asks before the next, or none at the cap. */
export function experienceToNext(level: number): number | undefined {
  return level >= LEVEL_CAP ? undefined : killExperience(level) * (31 + level);
}

/** How many levels below a dreamer a nightmare turns gray and gives nothing. */
export function grayGap(level: number): number {
  if (level <= 10) return 5;
  return level <= 20 ? 6 : 7;
}

/**
 * The experience a dreamer gains for a nightmare of the kind's level and the rank driven off, before
 * the companion share: an even nightmare's, 5% more for each level above them up to four, paid at
 * no more than four above, and falling evenly to none at the gray gap below.
 */
export function nightmareExperience(kindLevel: number, rank: DropRank, dreamerLevel: number): number {
  const above = kindLevel - dreamerLevel;
  const share = above >= 0 ? 1 + 0.05 * Math.min(above, LEVELS_ABOVE_PAID) : Math.max(0, 1 + above / grayGap(dreamerLevel));
  return killExperience(Math.min(kindLevel, dreamerLevel + LEVELS_ABOVE_PAID)) * share * RANK_EXPERIENCE[rank];
}

/** How a target of the level reads to a dreamer of their own: red from 4 above, orange 2 or 3 above, yellow within 1, gray from the gray gap below, and green between. */
export function conColorOf(targetLevel: number, ownLevel: number): ConColor {
  const above = targetLevel - ownLevel;
  if (above >= 4) return 'red';
  if (above >= 2) return 'orange';
  if (above >= -1) return 'yellow';
  return above > -grayGap(ownLevel) ? 'green' : 'gray';
}

/** How much health mended is worth the experience of the nightmare that took it. */
const HEALTH_MENDED_PER_KILL = 80;

/** The share of mending's experience a Healer gains mending themselves. */
const SELF_MEND_SHARE = 0.25;

/**
 * The experience a Healer gains for mending health a nightmare of `woundLevel` took: an even
 * nightmare's worth for each `HEALTH_MENDED_PER_KILL`, as `nightmareExperience` reads the level
 * against theirs, and a quarter of it for mending themselves.
 */
export function mendExperience(health: number, woundLevel: number, healerLevel: number, self: boolean): number {
  const paid = (health * nightmareExperience(woundLevel, 'nightmare', healerLevel)) / HEALTH_MENDED_PER_KILL;
  return self ? paid * SELF_MEND_SHARE : paid;
}

/** How many times a kill of its level a quest gives: one that only sends the dreamer somewhere, any other, and one that asks for a boss. */
interface QuestPay {
  errand: number;
  task: number;
  boss: number;
}

/**
 * What the quests of a season's lands give, for each season that has a pay of its own. A season whose lands
 * ask much gives less for each errand and task, or its quests would carry a dreamer past the next season's
 * first level.
 */
const QUEST_PAY = {
  spring: { errand: 0.25, task: 0.5, boss: 6 },
  summer: { errand: 0.5, task: 1, boss: 6 },
} satisfies Partial<Record<Season, QuestPay>>;

/**
 * What a quest given in a land of the season gives. A turn's lands pay as the later of their two seasons does.
 * Every season without a pay of its own yet pays as spring's do, and so do the Sleeper's dungeon and a quest
 * given outside every land, as in Edaria.
 */
export function questPay(season: LandSeason | undefined): QuestPay {
  const pays: Partial<Record<Season | 'sleeper', QuestPay>> = QUEST_PAY;
  const paidAs = typeof season === 'object' ? season.turn[1] : season;
  return (paidAs === undefined ? undefined : pays[paidAs]) ?? QUEST_PAY.spring;
}

/**
 * The experience turning in a quest gives, worked out from what it asks, so no number is stored to
 * go stale as kinds are retuned: what the land it is given in pays (`questPay`), times a kill of its
 * level (`questLevel`).
 */
export function questExperience({ objectives, giver, turnIn }: Pick<Quest, 'objectives' | 'giver' | 'turnIn'>): number {
  const sector = carrierSector(giver);
  const pay = questPay(sector === undefined ? undefined : landOf(sector)?.season);
  const errand = objectives.every((objective) => objective.kind === 'visit' || objective.kind === 'reach');
  const times = askedKinds(objectives).some(isBossKindId) ? pay.boss : errand ? pay.errand : pay.task;
  return times * killExperience(questLevel({ objectives, giver, turnIn }));
}

/** A quest's level: the highest of the kinds it asks for, else the higher of the levels of the lands it is given and turned in at (`landLevel`). */
function questLevel({ objectives, giver, turnIn }: Pick<Quest, 'objectives' | 'giver' | 'turnIn'>): number {
  const kinds = askedKinds(objectives);
  return kinds.length > 0 ? Math.max(...kinds.map((kind) => monsterKind(kind).level)) : Math.max(landLevel(giver), landLevel(turnIn));
}

function askedKinds(objectives: Quest['objectives']): MonsterKindId[] {
  return objectives.flatMap((objective) => {
    if (objective.kind === 'driveOff' && objective.named !== undefined) return [namedElite(objective.named).kind];
    return 'monsterKind' in objective && objective.monsterKind !== undefined ? [objective.monsterKind] : [];
  });
}

/**
 * The level of a quest that asks for no nightmare at the land a carrier stands in: the land's own
 * (`Land.questLevel`), else the first of its season's band, the last of a turn's, which lies at the
 * end of its lower season, or 1 outside every land.
 */
function landLevel(carrierId: string): number {
  const sector = carrierSector(carrierId);
  const land = sector === undefined ? undefined : landOf(sector);
  if (land === undefined) return 1;
  if (land.questLevel !== undefined) return land.questLevel;
  const band = tierBand(seasonTier(land.season));
  return typeof land.season === 'string' ? band.first : band.last;
}

/**
 * The experience turning in a bounty gives a dreamer of the level: half an ordinary nightmare's of
 * its kind for each it asks, worked out at the turn-in, so a bounty of a land they outgrew gives none.
 */
export function bountyExperience({ monsterKind: kind, count }: Pick<Bounty, 'monsterKind' | 'count'>, dreamerLevel: number): number {
  return (count * nightmareExperience(monsterKind(kind).level, 'nightmare', dreamerLevel)) / 2;
}

/** The level of a committed quest (`questLevel`), or of a bounty, its kind's: what its turn-in pays experience by, and what its gear requires. */
export function turnInLevel(turnedIn: QuestId | Bounty): number {
  return typeof turnedIn === 'string' ? questLevel(quest(turnedIn)) : monsterKind(turnedIn.monsterKind).level;
}

/** The experience turning in a committed quest, or a bounty, gives a dreamer of the level. */
export function turnInExperience(turnedIn: QuestId | Bounty, dreamerLevel: number): number {
  return typeof turnedIn === 'string' ? questExperience(quest(turnedIn)) : bountyExperience(turnedIn, dreamerLevel);
}

/** What each sharer's experience for a nightmare is multiplied by: a tenth more for each other sharer, up to three. */
export function companionShare(otherSharers: number): number {
  return 1 + 0.1 * Math.min(3, otherSharers);
}

/**
 * The one rule of gaining experience: the amount is added, and each level it fills is risen through,
 * its experience spent. At the cap nothing is gathered.
 */
export function gained(level: number, experience: number, amount: number): LevelProgress {
  let progress: LevelProgress = { level, experience: experience + amount };
  for (;;) {
    const toNext = experienceToNext(progress.level);
    if (toNext === undefined) return { level: progress.level, experience: 0 };
    if (progress.experience < toNext) return progress;
    progress = { level: progress.level + 1, experience: progress.experience - toNext };
  }
}

/** The experience gathered from one level and experience to a later one, each level risen through counting all it asked: what `gained` added. */
export function experienceBetween(from: LevelProgress, to: LevelProgress): number {
  let gathered = to.experience - from.experience;
  for (let level = from.level; level < to.level; level += 1) gathered += experienceToNext(level) ?? 0;
  return gathered;
}

/**
 * The share of a Mystic's dark harm at the level: Dream-Bolt's and Creeping Dark's grow by 10% for
 * each level above the first, since nothing a Mystic wears raises their harm as a Fighter's swing
 * grows with gear.
 */
export function darkHarm(level: number): number {
  return 1 + 0.1 * (level - 1);
}

/** What a level adds to the pool maxima: 2 Health, 1 Balance, and 1 Spirit for each level above the first. */
export function levelStats(level: number): Stats {
  const above = level - 1;
  return { ...NO_STATS, healthMax: 2 * above, balanceMax: above, spiritMax: above };
}
