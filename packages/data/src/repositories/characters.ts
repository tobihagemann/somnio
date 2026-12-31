import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import {
  EMPTY_BAR,
  NO_LUCK,
  NO_PROGRESSION,
  NO_QUESTS,
  NO_SEEN_GROUND,
  fullPools,
  gained,
  headingFromCardinal,
  isAbilityId,
  isBarKey,
  isBossKindId,
  isLevel,
  isPeople,
  isRole,
  isSpec,
  isTalentId,
  peopleStats,
  specRole,
  talent,
} from '@somnio/core';
import type { AbilityId, BarKey, Bars, Character, HeldTalent, Inventory, LevelProgress, Luck, People, Progression, SeenGround } from '@somnio/core';
import type { SomnioDatabase } from '../db.ts';
import { confusableSkeleton } from '../namePolicy/namePolicy.ts';
import type { Database } from '../schema.ts';
import { RepositoryDecodingError, isUniqueViolation } from './errors.ts';
import { insertItems, replaceItems } from './items.ts';
import { replaceQuests } from './quests.ts';

/** Surfaced from the unique-name constraint race, so the handler answers `nameExists`. */
export class CharacterNameTakenError extends Error {
  constructor() {
    super('character name taken');
    this.name = 'CharacterNameTakenError';
  }
}

/** A character read here holds no quests: its quest log is the quest repository's, loaded on joining. */
export interface CharacterRepository {
  /** Provisions the character with its starting coins and items in one transaction, never played. */
  create(accountId: string, name: string, people: People, starterInventory: Inventory): Promise<Character>;
  /**
   * The account's characters in `compareCharacters` order. A checkpoint with a chest in it whose commit is
   * still under way, also one the pool's timeouts gave up on, is waited for, so what a join reads next, the
   * chest above all, is never older than what it leaves. The read fails where that takes longer than the
   * statement timeout. It waits for no other write, so the account's saves are settled first.
   */
  findByAccount(accountId: string): Promise<Character[]>;
  findByName(name: string): Promise<Character | undefined>;
  /**
   * Persists the character's own row, leaving its talent, bar, and luck rows as they are, skipped when the row's
   * `last_seen` is already at or past the snapshot's — another writer committed fresher state.
   * Returns whether the update landed.
   */
  snapshot(character: Character): Promise<boolean>;
  /**
   * Atomically persists the character with its coins and replaces its talent, bar, luck, item, quest, and
   * bounty rows in one transaction, gated by the same `last_seen` skip-if-stale guard. With a chest in the
   * inventory it replaces the account's chest, its shelves and its item rows, as well, and without one it
   * leaves the chest alone. Returns `false` (touching none of it) when the character update was skipped as stale.
   */
  persistCheckpoint(character: Character, inventory: Inventory): Promise<boolean>;
  /** Deletes one of the account's characters with its talent, bar, luck, item, quest, and bounty rows; `false` when the account has no such character. */
  delete(accountId: string, characterId: string): Promise<boolean>;
}

export const STARTER_SECTOR = 'EdariaLibrary';

/** The `last_seen` of a character created but never played: it sorts last, and any real snapshot is newer. */
const NEVER_PLAYED_MS = 0;

/** Both name constraints answer a taken name, whichever one the database reports first. */
const CHARACTER_NAME_CONSTRAINTS: ReadonlySet<string> = new Set(['characters_name_normalized_key', 'characters_name_skeleton_key']);

const CHARACTER_COLUMNS = [
  'id',
  'name',
  'people',
  'space',
  'position_x',
  'position_z',
  'facing',
  'health_current',
  'health_max',
  'balance_current',
  'balance_max',
  'spirit_current',
  'spirit_max',
  'last_seen',
  'role',
  'level',
  'experience',
  'spec',
  'seen_ground',
] as const;

type CharacterRow = {
  id: string;
  name: string;
  people: string;
  space: string;
  position_x: number;
  position_z: number;
  facing: number;
  health_current: number;
  health_max: number;
  balance_current: number;
  balance_max: number;
  spirit_current: number;
  spirit_max: number;
  last_seen: Date;
  role: string | null;
  level: number;
  experience: number;
  spec: string | null;
  seen_ground: unknown;
};

type TalentRow = {
  character_id: string;
  talent_id: string;
  rank: number;
};

type BarRow = {
  character_id: string;
  bar_key: string;
  place: number;
  ability_id: string | null;
};

type LuckRow = {
  character_id: string;
  key: string;
  misses: number;
};

/** The key of the luck row of the rare's count. */
const RARE_LUCK_KEY = 'rare';

/** The prefix of the key of a luck row of a boss's set count, before the boss's kind. */
const SET_LUCK_PREFIX = 'set:';

/**
 * Spawn defaults: the starter sector's space, full energy with the people's lean, no role, the
 * first level, no explored ground, the `(0, 0)` sentinel the runtime re-resolves, and never played.
 */
export function newCharacter(id: string, name: string, people: People): Character {
  return {
    id,
    name,
    people,
    space: STARTER_SECTOR,
    position: { x: 0, z: 0 },
    facing: headingFromCardinal('south'),
    energy: fullPools(peopleStats(people)),
    progression: NO_PROGRESSION,
    quests: NO_QUESTS,
    luck: NO_LUCK,
    seen: NO_SEEN_GROUND,
    lastSeen: new Date(NEVER_PLAYED_MS),
  };
}

export function hasBeenPlayed(character: Character): boolean {
  return character.lastSeen.getTime() > NEVER_PLAYED_MS;
}

/**
 * The order of an account's characters: most recently played first, so the never played, at the
 * epoch, come last. Ties go by name in code-unit order, which no database collation can change,
 * then by id.
 */
export function compareCharacters(a: Character, b: Character): number {
  return b.lastSeen.getTime() - a.lastSeen.getTime() || compareCodeUnits(a.name, b.name) || compareCodeUnits(a.id, b.id);
}

function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function decodeRole(field: string, raw: string): NonNullable<Progression['role']> {
  if (!isRole(raw)) throw new RepositoryDecodingError(field, raw);
  return raw;
}

/** A talent held, at no more than its last rank, so a talent whose last rank came down gives back the points past it. */
function decodeTalent({ talent_id: talentId, rank }: TalentRow): HeldTalent {
  if (!isTalentId(talentId)) throw new RepositoryDecodingError('talent_id', talentId);
  return { talentId, rank: Math.min(rank, talent(talentId).maxRank) };
}

/** The path in use, one of the role's own. */
function decodeSpec(raw: string, role: Progression['role']): NonNullable<Progression['spec']> {
  if (!isSpec(raw) || specRole(raw) !== role) throw new RepositoryDecodingError('spec', raw);
  return raw;
}

/** Each bar begun, by its key, every place it has no row for or whose ability this build does not know left empty. */
function decodeBars(barRows: readonly BarRow[]): Bars {
  const bars: Partial<Record<BarKey, (AbilityId | undefined)[]>> = {};
  for (const { bar_key: barKey, place, ability_id: abilityId } of barRows) {
    if (!isBarKey(barKey)) throw new RepositoryDecodingError('bar_key', barKey);
    (bars[barKey] ??= [...EMPTY_BAR])[place] = abilityId !== null && isAbilityId(abilityId) ? abilityId : undefined;
  }
  return bars;
}

/**
 * The level and the experience gathered since it. Where the row holds more than its level now asks,
 * as after a retune of the curve, the dreamer rises through the levels it fills.
 */
function decodeLevelProgress(row: CharacterRow): LevelProgress {
  if (!isLevel(row.level)) throw new RepositoryDecodingError('level', String(row.level));
  if (!Number.isFinite(row.experience) || row.experience < 0) throw new RepositoryDecodingError('experience', String(row.experience));
  return gained(row.level, row.experience, 0);
}

/**
 * The luck the rows count, a count with no row at none. A row of a boss this build does not know is
 * passed over, since no kill can read it, and goes at the next checkpoint.
 */
function decodeLuck(luckRows: readonly LuckRow[]): Luck {
  let luck = NO_LUCK;
  for (const { key, misses } of luckRows) {
    if (!Number.isInteger(misses) || misses < 0) throw new RepositoryDecodingError('misses', String(misses));
    const bossKind = key.startsWith(SET_LUCK_PREFIX) ? key.slice(SET_LUCK_PREFIX.length) : undefined;
    if (key === RARE_LUCK_KEY) luck = { ...luck, rare: misses };
    else if (bossKind !== undefined && isBossKindId(bossKind)) luck = { ...luck, sets: { ...luck.sets, [bossKind]: misses } };
    else if (bossKind === undefined) throw new RepositoryDecodingError('key', key);
  }
  return luck;
}

/** The luck rows of the character's luck: one for each count above none. */
function luckRowsOf(characterId: string, luck: Luck): LuckRow[] {
  const counts: [string, number][] = [
    [RARE_LUCK_KEY, luck.rare],
    ...Object.entries(luck.sets).map(([bossKind, misses]): [string, number] => [`${SET_LUCK_PREFIX}${bossKind}`, misses]),
  ];
  return counts.filter(([, misses]) => misses > 0).map(([key, misses]) => ({ character_id: characterId, key, misses }));
}

/** The ground explored in each sector named, one this build does not know included. */
function decodeSeenGround(raw: unknown): SeenGround {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new RepositoryDecodingError('seen_ground', JSON.stringify(raw));
  return new Map(
    Object.entries(raw).map(([sectorName, cells]: [string, unknown]) => {
      const bits = typeof cells === 'string' ? Buffer.from(cells, 'base64') : undefined;
      // `Buffer.from` skips what is not base64, so text it changed does not encode back to itself.
      if (bits === undefined || bits.toString('base64') !== cells) throw new RepositoryDecodingError('seen_ground', JSON.stringify(raw));
      return [sectorName, new Uint8Array(bits)];
    }),
  );
}

function encodeSeenGround(seen: SeenGround): string {
  return JSON.stringify(Object.fromEntries([...seen].map(([sectorName, cells]) => [sectorName, Buffer.from(cells).toString('base64')])));
}

function decodeCharacter(row: CharacterRow, talentRows: readonly TalentRow[], barRows: readonly BarRow[], luckRows: readonly LuckRow[]): Character {
  if (!isPeople(row.people)) throw new RepositoryDecodingError('people', row.people);
  const role = row.role === null ? undefined : decodeRole('role', row.role);
  return {
    id: row.id,
    name: row.name,
    people: row.people,
    space: row.space,
    position: { x: row.position_x, z: row.position_z },
    facing: row.facing,
    energy: {
      healthCurrent: row.health_current,
      healthMax: row.health_max,
      balanceCurrent: row.balance_current,
      balanceMax: row.balance_max,
      spiritCurrent: row.spirit_current,
      spiritMax: row.spirit_max,
    },
    progression: {
      ...decodeLevelProgress(row),
      role,
      spec: row.spec === null ? undefined : decodeSpec(row.spec, role),
      talents: talentRows.map(decodeTalent),
      bars: decodeBars(barRows),
    },
    quests: NO_QUESTS,
    luck: decodeLuck(luckRows),
    seen: decodeSeenGround(row.seen_ground),
    lastSeen: row.last_seen,
  };
}

function characterColumns(character: Character) {
  return {
    people: character.people,
    space: character.space,
    position_x: character.position.x,
    position_z: character.position.z,
    facing: character.facing,
    health_current: character.energy.healthCurrent,
    health_max: character.energy.healthMax,
    balance_current: character.energy.balanceCurrent,
    balance_max: character.energy.balanceMax,
    spirit_current: character.energy.spiritCurrent,
    spirit_max: character.energy.spiritMax,
    last_seen: character.lastSeen,
    role: character.progression.role ?? null,
    level: character.progression.level,
    experience: character.progression.experience,
    spec: character.progression.spec ?? null,
    seen_ground: encodeSeenGround(character.seen),
  };
}

async function insertCharacter(db: Kysely<Database>, accountId: string, character: Character, coins: number): Promise<void> {
  await db
    .insertInto('characters')
    .values({
      id: character.id,
      account_id: accountId,
      name: character.name,
      ...characterColumns(character),
      name_skeleton: confusableSkeleton(character.name),
      coins,
    })
    .execute();
}

/**
 * The guarded update both persistence paths share: `last_seen <` so an older snapshot never
 * overwrites a newer one, and the row's account returned, or `undefined` when it was skipped.
 */
async function guardedUpdate(db: Kysely<Database>, character: Character): Promise<{ account_id: string } | undefined> {
  return db
    .updateTable('characters')
    .set(characterColumns(character))
    .where('id', '=', character.id)
    .where('last_seen', '<', character.lastSeen)
    .returning('account_id')
    .executeTakeFirst();
}

export class PostgresCharacterRepository implements CharacterRepository {
  private readonly db: SomnioDatabase;

  constructor(db: SomnioDatabase) {
    this.db = db;
  }

  async create(accountId: string, name: string, people: People, starterInventory: Inventory): Promise<Character> {
    const character = newCharacter(crypto.randomUUID(), name, people);
    try {
      await this.db.transaction().execute(async (transaction) => {
        await insertCharacter(transaction, accountId, character, starterInventory.coins);
        await insertItems(transaction, accountId, character.id, starterInventory);
      });
    } catch (error) {
      if (isUniqueViolation(error, CHARACTER_NAME_CONSTRAINTS)) throw new CharacterNameTakenError();
      throw error;
    }
    return character;
  }

  async findByAccount(accountId: string): Promise<Character[]> {
    // A checkpoint updates the account's row with the chest and holds it until its commit is done.
    await this.db.selectFrom('accounts').select('id').where('id', '=', accountId).forShare().execute();
    const rows = await this.db.selectFrom('characters').select(CHARACTER_COLUMNS).where('account_id', '=', accountId).execute();
    return (await this.withProgressionRows(rows)).sort(compareCharacters);
  }

  /** NFKC-only lookup through `name_normalized`; cross-script confusables (`name_skeleton`) are not resolved here. */
  async findByName(name: string): Promise<Character | undefined> {
    const row = await this.db
      .selectFrom('characters')
      .select(CHARACTER_COLUMNS)
      .where('name_normalized', '=', sql<string>`LOWER(NORMALIZE(${name}, NFKC))`)
      .executeTakeFirst();
    return row === undefined ? undefined : (await this.withProgressionRows([row]))[0];
  }

  /** Decodes the rows with each one's talent, bar, and luck rows, ordered so a character reads back the same every time. */
  private async withProgressionRows(rows: readonly CharacterRow[]): Promise<Character[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((row) => row.id);
    const talentRows = await this.db.selectFrom('character_talents').selectAll().where('character_id', 'in', ids).orderBy('talent_id').execute();
    const barRows = await this.db.selectFrom('character_bars').selectAll().where('character_id', 'in', ids).orderBy('bar_key').orderBy('place').execute();
    const luckRows = await this.db.selectFrom('character_luck').selectAll().where('character_id', 'in', ids).orderBy('key').execute();
    return rows.map((row) =>
      decodeCharacter(
        row,
        talentRows.filter((held) => held.character_id === row.id),
        barRows.filter((place) => place.character_id === row.id),
        luckRows.filter((count) => count.character_id === row.id),
      ),
    );
  }

  async snapshot(character: Character): Promise<boolean> {
    return (await guardedUpdate(this.db, character)) !== undefined;
  }

  persistCheckpoint(character: Character, inventory: Inventory): Promise<boolean> {
    return this.db.transaction().execute(async (transaction) => {
      const updated = await guardedUpdate(transaction, character);
      if (updated === undefined) return false;
      await transaction.deleteFrom('character_talents').where('character_id', '=', character.id).execute();
      const talentRows = character.progression.talents.map((held) => ({ character_id: character.id, talent_id: held.talentId, rank: held.rank }));
      if (talentRows.length > 0) await transaction.insertInto('character_talents').values(talentRows).execute();
      await transaction.deleteFrom('character_bars').where('character_id', '=', character.id).execute();
      const barRows = Object.entries(character.progression.bars).flatMap(([barKey, bar]) =>
        bar.map((abilityId, place) => ({ character_id: character.id, bar_key: barKey, place, ability_id: abilityId ?? null })),
      );
      if (barRows.length > 0) await transaction.insertInto('character_bars').values(barRows).execute();
      await transaction.deleteFrom('character_luck').where('character_id', '=', character.id).execute();
      const luckRows = luckRowsOf(character.id, character.luck);
      if (luckRows.length > 0) await transaction.insertInto('character_luck').values(luckRows).execute();
      await transaction.updateTable('characters').set({ coins: inventory.coins }).where('id', '=', character.id).execute();
      if (inventory.chest !== undefined) {
        await transaction.updateTable('accounts').set({ chest_shelves: inventory.chest.shelves }).where('id', '=', updated.account_id).execute();
      }
      await replaceItems(transaction, updated.account_id, character.id, inventory);
      await replaceQuests(transaction, character.id, character.quests);
      return true;
    });
  }

  async delete(accountId: string, characterId: string): Promise<boolean> {
    const deleted = await this.db.deleteFrom('characters').where('id', '=', characterId).where('account_id', '=', accountId).returning('id').execute();
    return deleted.length > 0;
  }
}
