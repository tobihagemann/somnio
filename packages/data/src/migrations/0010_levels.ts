import { sql } from 'kysely';
import type { Kysely } from 'kysely';

/*
 * Every table below is written here rather than read from core, so this migration keeps doing what
 * it did whatever the teachings, the quests, or the level curve later become.
 */

/** Each teaching as studying knew it: its role, its last rank, and whether a quest taught its first rank, which practice then never paid for. */
const TEACHINGS: Readonly<Record<string, { role: string; maxRank: number; gated: boolean }>> = {
  strike: { role: 'fighter', maxRank: 5, gated: false },
  guard: { role: 'fighter', maxRank: 3, gated: false },
  'follow-through': { role: 'fighter', maxRank: 3, gated: true },
  'balance-recovery': { role: 'fighter', maxRank: 3, gated: false },
  toughening: { role: 'fighter', maxRank: 5, gated: false },
  cleave: { role: 'fighter', maxRank: 3, gated: false },
  challenge: { role: 'fighter', maxRank: 1, gated: false },
  brace: { role: 'fighter', maxRank: 3, gated: false },
  lunge: { role: 'fighter', maxRank: 3, gated: false },
  rally: { role: 'fighter', maxRank: 3, gated: false },
  touch: { role: 'healer', maxRank: 3, gated: false },
  depth: { role: 'healer', maxRank: 5, gated: false },
  'drawing-back': { role: 'healer', maxRank: 1, gated: true },
  'spirit-deepening': { role: 'healer', maxRank: 5, gated: false },
  'deep-mend': { role: 'healer', maxRank: 3, gated: false },
  renewal: { role: 'healer', maxRank: 3, gated: false },
  radiance: { role: 'healer', maxRank: 3, gated: false },
  calm: { role: 'healer', maxRank: 1, gated: false },
  ward: { role: 'mystic', maxRank: 3, gated: false },
  weaken: { role: 'mystic', maxRank: 3, gated: false },
  bind: { role: 'mystic', maxRank: 3, gated: false },
  'dream-bolt': { role: 'mystic', maxRank: 3, gated: false },
  veil: { role: 'mystic', maxRank: 1, gated: false },
  'sense-the-fallen': { role: 'mystic', maxRank: 1, gated: false },
  'mystic-spirit-deepening': { role: 'mystic', maxRank: 5, gated: false },
};

/**
 * The experience each of spring's quests gives, those every dreamer is offered whatever their role
 * and people: Libus's two, the chain from Verna to Ver, and the keepers' own. The trials, the
 * role-only words and tasks, the Vigils' quest, and Memor's three are left out.
 */
const SPRING_QUESTS: Readonly<Record<string, number>> = {
  'newcomer-errand': 75,
  'east-of-the-gate': 75,
  'the-first-green': 150,
  'a-word-to-the-orchards': 75,
  'the-swollen-comb': 180,
  'the-queen-in-the-comb': 390,
  'what-the-thaw-carries': 195,
  'the-strangled-town': 210,
  'into-the-bloom': 225,
  'soothing-ver': 450,
  'hares-on-the-road': 150,
  'the-mantis-in-the-clover': 165,
  'what-walks-at-night': 165,
  'the-stag-in-bloom': 165,
  'comb-by-comb': 195,
  'crows-in-the-rows': 195,
  'toads-at-the-ford': 195,
  'woken-too-early': 210,
  'tusks-for-the-bridge': 210,
  'moths-at-the-lamps': 210,
  'strangled-paths': 225,
};

/** The experience each level from the first asks before the next, up to the level a dreamer who finished spring stands at. */
const CURVE = [1600, 1815, 2040, 2275, 2520, 2775];

/** The practice the next rank took, for a dreamer holding `rank` ranks. */
function practiceNeeded(rank: number): number {
  return 20 + 15 * rank;
}

/** The practice a teaching's ranks and the practice toward its next took, a gated teaching's first rank counting none. */
function practiceEarned(teachingId: string, rank: number, practice: number): number {
  const { maxRank, gated } = TEACHINGS[teachingId]!;
  let earned = rank < maxRank ? practice : 0;
  for (let held = gated ? 1 : 0; held < Math.min(rank, maxRank); held += 1) earned += practiceNeeded(held);
  return earned;
}

/** The share of all a role's practice takes that the ranks earned. */
function practiceShare(role: string, ranks: readonly { teachingId: string; rank: number; practice: number }[]): number {
  const ofRole = Object.keys(TEACHINGS).filter((teachingId) => TEACHINGS[teachingId]!.role === role);
  const mastered = ofRole.reduce((sum, teachingId) => sum + practiceEarned(teachingId, TEACHINGS[teachingId]!.maxRank, 0), 0);
  const earned = ranks
    .filter(({ teachingId }) => ofRole.includes(teachingId))
    .reduce((sum, held) => sum + practiceEarned(held.teachingId, held.rank, held.practice), 0);
  return earned / mastered;
}

/** The share of spring's quests' experience the quests turned in give. */
function questShare(done: readonly string[]): number {
  const all = Object.values(SPRING_QUESTS).reduce((sum, experience) => sum + experience, 0);
  return done.reduce((sum, questId) => sum + (SPRING_QUESTS[questId] ?? 0), 0) / all;
}

/** The level and the experience since it that the share of the whole curve reaches. */
function levelAt(share: number): { level: number; experience: number } {
  let experience = Math.min(1, share) * CURVE.reduce((sum, asked) => sum + asked, 0);
  let level = 1;
  for (const asked of CURVE) {
    if (experience < asked) break;
    experience -= asked;
    level += 1;
  }
  return { level, experience };
}

/**
 * Levels replace studying as the measure of growth. Each character is placed on the curve by the
 * larger of two shares: the practice they earned in their role over all it takes to master it, and
 * the experience of spring's quests they turned in over all of them. The whole of either is level 7,
 * where a dreamer who finished spring stands. A character with no role is placed by their quests.
 * Ranks, study, and everything else are left as they were.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('characters')
    .addColumn('level', 'integer', (column) => column.notNull().defaultTo(1))
    .addColumn('experience', 'double precision', (column) => column.notNull().defaultTo(0))
    .execute();
  await db.schema
    .alterTable('characters')
    .addCheckConstraint('characters_level_floor_check', sql`level >= 1`)
    .execute();
  await db.schema
    .alterTable('characters')
    .addCheckConstraint('characters_experience_floor_check', sql`experience >= 0`)
    .execute();

  const characters = await sql<{ id: string; role: string | null }>`SELECT id, role FROM characters`.execute(db);
  const ranks = await sql<{ characterId: string; teachingId: string; rank: number; practice: number }>`
    SELECT character_id AS "characterId", teaching_id AS "teachingId", rank, practice FROM character_ranks
  `.execute(db);
  const done = await sql<{ characterId: string; questId: string }>`
    SELECT character_id AS "characterId", quest_id AS "questId" FROM character_quests WHERE state = 'done'
  `.execute(db);
  for (const { id, role } of characters.rows) {
    const byPractice =
      role === null
        ? 0
        : practiceShare(
            role,
            ranks.rows.filter(({ characterId }) => characterId === id),
          );
    const byQuests = questShare(done.rows.filter(({ characterId }) => characterId === id).map(({ questId }) => questId));
    const { level, experience } = levelAt(Math.max(byPractice, byQuests));
    await sql`UPDATE characters SET level = ${level}, experience = ${experience} WHERE id = ${id}`.execute(db);
  }

  await db.schema
    .alterTable('characters')
    .alterColumn('level', (column) => column.dropDefault())
    .alterColumn('experience', (column) => column.dropDefault())
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.alterTable('characters').dropColumn('level').dropColumn('experience').execute();
}
