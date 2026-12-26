import type { Kysely } from 'kysely';
import { isBountyId, isQuestId, quest, storedBounty, storedThings } from '@somnio/core';
import type { ActiveQuest, Bounty, QuestLog, QuestOrBountyId } from '@somnio/core';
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
   * The quests the character holds, those they turned in, and their bounties of the day, each list in
   * the order it was stored, but without a sound bounty of a kind this build no longer knows, which
   * counts as retired when held. The bounties of an earlier day are dropped as the character joins a
   * space.
   */
  load(characterId: string): Promise<LoadedQuests>;
  /** Replaces the character's quest and bounty rows with the log, in one transaction. */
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
      .select(['quest_id', 'state', 'progress', 'handled', 'definition'])
      .where('character_id', '=', characterId)
      .orderBy('place')
      .execute();
    const active: ActiveQuest[] = [];
    const done: QuestOrBountyId[] = [];
    let retired = 0;
    for (const row of rows) {
      const questId = decodeQuestId(row.quest_id);
      if (row.state === 'active') {
        const held = decodeHeld(questId, row);
        if (held === undefined) retired += 1;
        else active.push(held);
      } else if (row.state === 'done') done.push(questId);
      else throw new RepositoryDecodingError('state', row.state);
    }
    const bountyRows = await this.db.selectFrom('character_bounties').select('definition').where('character_id', '=', characterId).orderBy('place').execute();
    return { quests: { active, done, bounties: bountyRows.flatMap(({ definition }) => decodeChosen(definition) ?? []) }, retired };
  }

  replace(characterId: string, quests: QuestLog): Promise<void> {
    return this.db.transaction().execute((transaction) => replaceQuests(transaction, characterId, quests));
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
function decodeHeld(
  questId: QuestOrBountyId,
  { progress, handled, definition }: { progress: unknown; handled: unknown; definition: unknown },
): ActiveQuest | undefined {
  if (isQuestId(questId)) {
    if (definition !== null) throw new RepositoryDecodingError('definition', JSON.stringify(definition));
    return { questId, progress: decodeProgress(progress, quest(questId).objectives.length), ...decodeHandled(handled) };
  }
  const bounty = storedBounty(definition, questId);
  if (bounty === undefined) throw new RepositoryDecodingError('definition', JSON.stringify(definition));
  // Every bounty asks one thing, of whatever kind.
  const counted = decodeProgress(progress, 1);
  return bounty === 'retired' ? undefined : { questId, progress: counted, definition: bounty };
}

/** One of the bounties of the day, `undefined` for one retired. */
function decodeChosen(definition: unknown): Bounty | undefined {
  const bounty = storedBounty(definition);
  if (bounty === undefined) throw new RepositoryDecodingError('definition', JSON.stringify(definition));
  return bounty === 'retired' ? undefined : bounty;
}

/** One count, never below nothing, for each of the quest's objectives. */
function decodeProgress(raw: unknown, objectives: number): number[] {
  const sound =
    Array.isArray(raw) && raw.length === objectives && raw.every((value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  if (!sound) throw new RepositoryDecodingError('progress', JSON.stringify(raw));
  return raw as number[];
}

/** The things handled for a quest, left out for a row that names none. */
function decodeHandled(raw: unknown): { handled?: string[] } {
  if (raw === null) return {};
  const handled = storedThings(raw);
  if (handled === undefined) throw new RepositoryDecodingError('handled', JSON.stringify(raw));
  return { handled };
}

/**
 * Writes each quest of the log as a row of the character's, in place of those they had: the held with
 * their progress, a bounty with its definition too, then the turned in, each at its place in its
 * list. Their bounties of the day go into rows of their own.
 */
export async function replaceQuests(db: Kysely<Database>, characterId: string, quests: QuestLog): Promise<void> {
  await db.deleteFrom('character_quests').where('character_id', '=', characterId).execute();
  await db.deleteFrom('character_bounties').where('character_id', '=', characterId).execute();
  const active = quests.active.map(({ questId, progress, handled, definition }, place) => ({
    quest_id: questId,
    state: 'active',
    place,
    progress: JSON.stringify(progress),
    handled: handled === undefined ? null : JSON.stringify(handled),
    definition: definition === undefined ? null : JSON.stringify(definition),
  }));
  const done = quests.done.map((questId, place) => ({ quest_id: questId, state: 'done', place, progress: null, handled: null, definition: null }));
  const rows = [...active, ...done].map((row) => ({ character_id: characterId, ...row }));
  if (rows.length > 0) await db.insertInto('character_quests').values(rows).execute();
  const bountyRows = quests.bounties.map((bounty, place) => ({ character_id: characterId, place, definition: JSON.stringify(bounty) }));
  if (bountyRows.length > 0) await db.insertInto('character_bounties').values(bountyRows).execute();
}
