import type { Kysely } from 'kysely';
import { isBountyId, isQuestId, quest, storedBounty } from '@somnio/core';
import type { ActiveQuest, QuestLog, QuestOrBountyId } from '@somnio/core';
import type { SomnioDatabase } from '../db.ts';
import type { Database } from '../schema.ts';
import { RepositoryDecodingError } from './errors.ts';

/**
 * A character's quest log as it loads: the quests, and how many bounties held it left out as
 * retired, of a kind this build no longer knows.
 */
export interface LoadedQuests {
  quests: QuestLog;
  retired: number;
}

/**
 * A character's quest log is written with the character, through `persistCheckpoint`, and on its own
 * only as a join gives up the bounties held that the world no longer sets.
 */
export interface QuestRepository {
  /**
   * The quests the character holds and those they turned in, each list in the order it was stored,
   * but a sound bounty held of a kind this build no longer knows, which counts as retired. The
   * bounties of an earlier day, held or turned in, are dropped as the character joins a space.
   */
  load(characterId: string): Promise<LoadedQuests>;
  /** Replaces the character's quest rows with the log, in one transaction. */
  replace(characterId: string, quests: QuestLog): Promise<void>;
}

export class PostgresQuestRepository implements QuestRepository {
  private readonly db: SomnioDatabase;

  constructor(db: SomnioDatabase) {
    this.db = db;
  }

  async load(characterId: string): Promise<LoadedQuests> {
    const rows = await this.db
      .selectFrom('character_quests')
      .select(['quest_id', 'state', 'progress', 'definition'])
      .where('character_id', '=', characterId)
      .orderBy('place')
      .execute();
    const active: ActiveQuest[] = [];
    const done: QuestOrBountyId[] = [];
    let retired = 0;
    for (const row of rows) {
      const questId = decodeQuestId(row.quest_id);
      if (row.state === 'active') {
        const held = decodeHeld(questId, row.progress, row.definition);
        if (held === undefined) retired += 1;
        else active.push(held);
      } else if (row.state === 'done') done.push(questId);
      else throw new RepositoryDecodingError('state', row.state);
    }
    return { quests: { active, done }, retired };
  }

  replace(characterId: string, quests: QuestLog): Promise<void> {
    return this.db.transaction().execute(async (transaction) => {
      await transaction.deleteFrom('character_quests').where('character_id', '=', characterId).execute();
      await insertQuests(transaction, characterId, quests);
    });
  }
}

function decodeQuestId(raw: string): QuestOrBountyId {
  if (!isQuestId(raw) && !isBountyId(raw)) throw new RepositoryDecodingError('quest_id', raw);
  return raw;
}

/**
 * A held quest: a bounty by the definition it was taken by, which must be the one its id names, and
 * a committed quest by none. A bounty sound in every way but a kind this build no longer knows is
 * retired, `undefined`.
 */
function decodeHeld(questId: QuestOrBountyId, progress: unknown, definition: unknown): ActiveQuest | undefined {
  if (isQuestId(questId)) {
    if (definition !== null) throw new RepositoryDecodingError('definition', JSON.stringify(definition));
    return { questId, progress: decodeProgress(progress, quest(questId).objectives.length) };
  }
  const bounty = storedBounty(definition, questId);
  if (bounty === undefined) throw new RepositoryDecodingError('definition', JSON.stringify(definition));
  // Every bounty asks one thing, of whatever kind.
  const counted = decodeProgress(progress, 1);
  return bounty === 'retired' ? undefined : { questId, progress: counted, definition: bounty };
}

/** One count, never below nothing, for each of the quest's objectives. */
function decodeProgress(raw: unknown, objectives: number): number[] {
  const sound =
    Array.isArray(raw) && raw.length === objectives && raw.every((value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  if (!sound) throw new RepositoryDecodingError('progress', JSON.stringify(raw));
  return raw as number[];
}

/**
 * Writes each quest of the log as a row of the character's: the held with their progress, a bounty
 * with its definition too, then the turned in, each at its place in its list.
 */
export async function insertQuests(db: Kysely<Database>, characterId: string, quests: QuestLog): Promise<void> {
  const active = quests.active.map(({ questId, progress, definition }, place) => ({
    quest_id: questId,
    state: 'active',
    place,
    progress: JSON.stringify(progress),
    definition: definition === undefined ? null : JSON.stringify(definition),
  }));
  const done = quests.done.map((questId, place) => ({ quest_id: questId, state: 'done', place, progress: null, definition: null }));
  const rows = [...active, ...done].map((row) => ({ character_id: characterId, ...row }));
  if (rows.length > 0) await db.insertInto('character_quests').values(rows).execute();
}
