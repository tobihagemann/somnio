import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { NO_LUCK, NO_PROGRESSION, NO_QUESTS, NO_SEEN_GROUND, NO_STATS, fullPools, headingFromCardinal, commonInstance } from '@somnio/core';
import type { Character, Chest, Inventory, Progression, QuestLog } from '@somnio/core';
import { PostgresAccountRepository } from '../../src/repositories/accounts.ts';
import { CharacterNameTakenError, PostgresCharacterRepository, hasBeenPlayed } from '../../src/repositories/characters.ts';
import { RepositoryDecodingError } from '../../src/repositories/errors.ts';
import { bagOf } from '../../../core/test/support/items.ts';
import { PostgresItemRepository } from '../../src/repositories/items.ts';
import { PostgresQuestRepository } from '../../src/repositories/quests.ts';
import { holdLock, startDatabase } from './support/harness.ts';
import type { DatabaseHarness } from './support/harness.ts';

const NOTHING: Inventory = { coins: 0, equipped: {}, bag: [] };

describe('character repository', () => {
  let harness: DatabaseHarness;
  let accounts: PostgresAccountRepository;
  let characters: PostgresCharacterRepository;
  let items: PostgresItemRepository;

  beforeAll(async () => {
    harness = await startDatabase();
    accounts = new PostgresAccountRepository(harness.db);
    characters = new PostgresCharacterRepository(harness.db);
    items = new PostgresItemRepository(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('round-trips create and findByName with every energy field, the starting coins and items, and never played', async () => {
    const account = await accounts.create('alice@example.com', 'hash');
    const kit: Inventory = { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) };
    const created = await characters.create(account.id, 'Alice the Bold', 'lumina', kit);
    const fetched = await characters.findByName('Alice the Bold');
    expect(fetched?.id).toBe(created.id);
    expect(fetched?.lastSeen).toEqual(created.lastSeen);
    expect(hasBeenPlayed(fetched!)).toBe(false);
    expect(await items.load(created.id)).toEqual(kit);
    expect(fetched?.people).toBe('lumina');
    expect(fetched?.space).toBe('EdariaLibrary');
    expect(fetched?.position).toEqual({ x: 0, z: 0 });
    expect(fetched?.facing).toBe(headingFromCardinal('south'));
    // Full pools, with the Lumina's lean of 2 Health and 6 Spirit.
    expect(fetched?.energy).toEqual({
      healthCurrent: 102,
      healthMax: 102,
      balanceCurrent: 100,
      balanceMax: 100,
      spiritCurrent: 106,
      spiritMax: 106,
    });
    expect(fetched?.progression).toEqual(NO_PROGRESSION);
  });

  it("reads the account's characters only once a checkpoint still being written is done, so the chest read next is the one it leaves", async () => {
    const account = await accounts.create('stuck@example.com', 'hash');
    const leaving = await characters.create(account.id, 'Stuck', 'vigils', NOTHING);
    // As many shelves as before, so the row is held by any save and not only by one that buys a shelf.
    const chest: Chest = { shelves: 1, items: [{ shelf: 0, place: 3, item: commonInstance('sword') }] };
    const saved = { ...leaving, lastSeen: new Date(Date.now() + 60_000) };
    /** How many connections wait for a lock with a statement like this one. */
    const waiting = async (statement: string): Promise<number> =>
      (await sql`SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query ILIKE ${statement}`.execute(harness.db)).rows.length;
    // The checkpoint writes the quests last, so it waits there with all else written and nothing committed.
    const release = await holdLock(harness.connect(), (transaction) => sql`LOCK TABLE character_quests IN SHARE MODE`.execute(transaction));
    onTestFinished(release);
    const written = characters.persistCheckpoint(saved, { ...NOTHING, chest });
    await expect.poll(() => waiting('delete from "character_quests"%'), { timeout: 10_000 }).toBe(1);
    const read = characters.findByAccount(account.id);
    // Under the pool's statement timeout, which would end the checkpoint waiting meanwhile.
    await expect.poll(() => waiting('%from "accounts"%for share'), { timeout: 4000 }).toBe(1);
    await release();
    expect(await written).toBe(true);
    expect((await read).map(({ id, lastSeen }) => [id, lastSeen])).toEqual([[leaving.id, saved.lastSeen]]);
    expect(await items.loadChest(account.id)).toEqual(chest);
  });

  it('surfaces a taken name and a confusable one as a taken name, leaving no starting items behind', async () => {
    const owner = await accounts.create('owner-a@example.com', 'h');
    const other = await accounts.create('owner-b@example.com', 'h');
    await characters.create(owner.id, 'ADMIN', 'vigils', NOTHING);
    await expect(characters.create(other.id, 'admin', 'vigils', { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) })).rejects.toThrow(
      CharacterNameTakenError,
    );
    // All-Cyrillic "АDMIN" slips past `name_normalized`; the confusable skeleton catches it.
    await expect(characters.create(other.id, 'АDMIN', 'vigils', { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) })).rejects.toThrow(
      CharacterNameTakenError,
    );
    expect(await characters.findByAccount(other.id)).toEqual([]);
    const rows = await sql<{
      count: string;
    }>`SELECT COUNT(*) AS count FROM items i JOIN characters c ON c.id = i.character_id WHERE c.account_id = ${other.id}`.execute(harness.db);
    expect(rows.rows[0]?.count).toBe('0');
  });

  it('stores the same NFKC base as the runtime computes', async () => {
    // Guards against ICU version skew between Node and postgres:16 — the two uniqueness layers
    // must agree on the normalized base. Full-width "Ｍｅｒｃｕｓ" exercises compatibility folding.
    const owner = await accounts.create('nfkc@example.com', 'h');
    const name = 'Ｍｅｒｃｕｓ';
    await characters.create(owner.id, name, 'vigils', NOTHING);
    const stored = await sql<{
      name_normalized: string;
    }>`SELECT name_normalized FROM characters WHERE name = ${name}`.execute(harness.db);
    expect(stored.rows[0]?.name_normalized).toBe(name.normalize('NFKC').toLowerCase());
  });

  it.each([
    ['health', '150, 100, 100, 100, 100, 100'],
    ['balance', '100, 100, 150, 100, 100, 100'],
    ['spirit', '100, 100, 100, 100, 150, 100'],
  ])('blocks %s_current greater than its max through the CHECK constraint', async (label, energy) => {
    const account = await accounts.create(`check-${label}@example.com`, 'h');
    await expect(
      sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins, level, experience
      ) VALUES (
        ${crypto.randomUUID()}, ${account.id}, ${`over-${label}`}, 'vigils', 'EdariaLibrary', 0, 0, 0,
        ${sql.raw(energy)}, NOW(), ${`over-${label}`}, 0, 1, 0
      )`.execute(harness.db),
    ).rejects.toThrow();
  });

  it('reports false from snapshot when no row matches', async () => {
    const phantom: Character = {
      id: crypto.randomUUID(),
      name: 'Phantom',
      people: 'sopors',
      space: 'EdariaLibrary',
      position: { x: 0, z: 0 },
      facing: 0,
      energy: fullPools(NO_STATS),
      progression: NO_PROGRESSION,
      quests: NO_QUESTS,
      luck: NO_LUCK,
      seen: NO_SEEN_GROUND,
      lastSeen: new Date(),
    };
    expect(await characters.snapshot(phantom)).toBe(false);
  });

  it('skips a snapshot whose last_seen is older than the persisted row', async () => {
    const account = await accounts.create('stale-tester@example.com', 'stub');
    const original = await characters.create(account.id, 'Stale', 'umbrae', NOTHING);

    const fresh = {
      ...original,
      position: { x: 5, z: 5 },
      lastSeen: new Date(original.lastSeen.getTime() + 60_000),
    };
    expect(await characters.snapshot(fresh)).toBe(true);

    const stale = { ...original, position: { x: 99, z: 99 }, lastSeen: original.lastSeen };
    expect(await characters.snapshot(stale)).toBe(false);

    expect((await characters.findByName('Stale'))?.position).toEqual({ x: 5, z: 5 });
  });

  it('persists a checkpoint atomically and skips a stale one without touching the coins or the items', async () => {
    const account = await accounts.create('checkpoint-tester@example.com', 'stub');
    const original = await characters.create(account.id, 'Checkpoint', 'vigils', NOTHING);
    const carried: Inventory = { coins: 100, equipped: { mainHand: commonInstance('cudgel') }, bag: [] };

    const fresh = {
      ...original,
      position: { x: 8, z: 8 },
      lastSeen: new Date(original.lastSeen.getTime() + 60_000),
    };
    expect(await characters.persistCheckpoint(fresh, carried)).toBe(true);
    expect(await items.load(original.id)).toEqual(carried);

    const stale = { ...original, position: { x: 1, z: 1 }, lastSeen: original.lastSeen };
    expect(await characters.persistCheckpoint(stale, NOTHING)).toBe(false);
    expect(await items.load(original.id)).toEqual(carried);
    expect((await characters.findByName('Checkpoint'))?.position).toEqual({ x: 8, z: 8 });
  });

  it('round-trips the role, the path, the talents, and every bar through a checkpoint, by name and by account', async () => {
    const account = await accounts.create('lucid@example.com', 'stub');
    const original = await characters.create(account.id, 'Lucid', 'lumina', NOTHING);
    const progression: Progression = {
      level: 12,
      experience: 40,
      role: 'healer',
      spec: 'healer-mender',
      talents: [
        { talentId: 'depth', rank: 2 },
        { talentId: 'renewal', rank: 1 },
        { talentId: 'touch', rank: 2 },
      ],
      bars: { 'healer-mender': [undefined, 'renewal', undefined, undefined, undefined], own: [undefined, undefined, undefined, undefined, undefined] },
    };
    const grown = { ...original, progression, lastSeen: new Date(original.lastSeen.getTime() + 60_000) };
    expect(await characters.persistCheckpoint(grown, NOTHING)).toBe(true);
    expect(await characters.findByName('Lucid')).toEqual(grown);
    expect(await characters.findByAccount(account.id)).toEqual([grown]);

    // A later checkpoint replaces the talent rows rather than adding to them.
    const later = {
      ...grown,
      progression: {
        ...progression,
        talents: [{ talentId: 'touch', rank: 1 }],
        bars: { own: ['renewal' as const, undefined, undefined, undefined, undefined] },
      },
      lastSeen: new Date(grown.lastSeen.getTime() + 60_000),
    };
    expect(await characters.persistCheckpoint(later, NOTHING)).toBe(true);
    expect(await characters.findByName('Lucid')).toEqual(later);
  });

  it('round-trips the luck through a checkpoint, a count of none leaving no row and loading as none', async () => {
    const account = await accounts.create('lucky@example.com', 'stub');
    const original = await characters.create(account.id, 'Lucky', 'umbrae', NOTHING);
    expect(original.luck).toEqual({ rare: 0, sets: {} });
    const lucky = { ...original, luck: { rare: 17, sets: { 'hive-queen': 3, ver: 1 } }, lastSeen: new Date(original.lastSeen.getTime() + 60_000) };
    expect(await characters.persistCheckpoint(lucky, NOTHING)).toBe(true);
    expect((await characters.findByName('Lucky'))?.luck).toEqual(lucky.luck);
    const later = { ...lucky, luck: { rare: 0, sets: { 'hive-queen': 0, ver: 2 } }, lastSeen: new Date(lucky.lastSeen.getTime() + 60_000) };
    expect(await characters.persistCheckpoint(later, NOTHING)).toBe(true);
    expect((await characters.findByName('Lucky'))?.luck).toEqual({ rare: 0, sets: { ver: 2 } });
    const rows = await sql<{ key: string }>`SELECT key FROM character_luck WHERE character_id = ${original.id} ORDER BY key`.execute(harness.db);
    expect(rows.rows.map(({ key }) => key)).toEqual(['set:ver']);
  });

  it('round-trips the explored ground through a checkpoint, that of a sector it does not know included', async () => {
    const account = await accounts.create('explorer@example.com', 'stub');
    const original = await characters.create(account.id, 'Explorer', 'lumina', NOTHING);
    expect((await characters.findByName('Explorer'))?.seen).toEqual(new Map());
    const everyByte = Uint8Array.from({ length: 256 }, (_, byte) => byte);
    const seen = new Map([
      ['BeeFields', everyByte],
      ['SunkenLand', Uint8Array.of(0xff, 0x01)],
    ]);
    const explored = { ...original, seen, lastSeen: new Date(original.lastSeen.getTime() + 60_000) };
    expect(await characters.persistCheckpoint(explored, NOTHING)).toBe(true);
    expect((await characters.findByName('Explorer'))?.seen).toEqual(seen);
    expect((await characters.findByAccount(account.id)).map((character) => character.seen)).toEqual([seen]);
  });

  it('leaves the talent rows alone when a checkpoint is skipped as stale', async () => {
    const account = await accounts.create('stale-ranks@example.com', 'stub');
    const original = await characters.create(account.id, 'StaleRanks', 'vigils', NOTHING);
    const talents = [{ talentId: 'strike', rank: 1 }];
    const fresh = {
      ...original,
      progression: { ...NO_PROGRESSION, role: 'fighter' as const, talents },
      lastSeen: new Date(original.lastSeen.getTime() + 60_000),
    };
    expect(await characters.persistCheckpoint(fresh, NOTHING)).toBe(true);
    expect(await characters.persistCheckpoint({ ...original, lastSeen: original.lastSeen }, NOTHING)).toBe(false);
    expect((await characters.findByName('StaleRanks'))?.progression.talents).toEqual(talents);
  });

  it('leaves the quest rows alone when a checkpoint is skipped as stale', async () => {
    const account = await accounts.create('stale-quests@example.com', 'stub');
    const original = await characters.create(account.id, 'StaleQuests', 'vigils', NOTHING);
    const quests: QuestLog = { active: [{ questId: 'restless-graves', progress: [3] }], done: ['fighter-trial'], bounties: [] };
    const fresh = { ...original, quests, lastSeen: new Date(original.lastSeen.getTime() + 60_000) };
    expect(await characters.persistCheckpoint(fresh, NOTHING)).toBe(true);
    const older: QuestLog = { active: [{ questId: 'newcomer-errand', progress: [1, 0, 0, 0, 0] }], done: [], bounties: [] };
    expect(await characters.persistCheckpoint({ ...original, quests: older, lastSeen: original.lastSeen }, NOTHING)).toBe(false);
    expect(await new PostgresQuestRepository(harness.db).load(original.id)).toEqual({ quests, retired: 0 });
  });

  it.each([
    ['a talent', sql`INSERT INTO character_talents (character_id, talent_id, rank) SELECT id, 'fireball', 1 FROM characters WHERE name = 'Odd'`],
    ['a level past the cap', sql`UPDATE characters SET level = 31 WHERE name = 'Odd'`],
    ['an experience that is not a number', sql`UPDATE characters SET experience = 'NaN' WHERE name = 'Odd'`],
    ['an endless experience', sql`UPDATE characters SET experience = 'Infinity' WHERE name = 'Odd'`],
    ['a path', sql`UPDATE characters SET role = 'fighter', spec = 'fighter-mage' WHERE name = 'Odd'`],
    ['a path of another role', sql`UPDATE characters SET role = 'fighter', spec = 'healer-mender' WHERE name = 'Odd'`],
    ['a bar', sql`INSERT INTO character_bars (character_id, bar_key, place, ability_id) SELECT id, 'fighter', 0, 'cleave' FROM characters WHERE name = 'Odd'`],
    ['an explored ground that is a list', sql`UPDATE characters SET seen_ground = '["AQ=="]' WHERE name = 'Odd'`],
    ['an explored ground of numbers', sql`UPDATE characters SET seen_ground = '{"BeeFields": 1}' WHERE name = 'Odd'`],
    ['an explored ground that is not base64', sql`UPDATE characters SET seen_ground = '{"BeeFields": "A Q=="}' WHERE name = 'Odd'`],
  ])('throws on %s it does not know', async (_label, corrupt) => {
    const account = await accounts.create(`odd-${crypto.randomUUID().slice(0, 6)}@example.com`, 'h');
    await characters.create(account.id, 'Odd', 'vigils', NOTHING);
    await corrupt.execute(harness.db);
    await expect(characters.findByName('Odd')).rejects.toThrow(RepositoryDecodingError);
    await sql`DELETE FROM characters WHERE name = 'Odd'`.execute(harness.db);
  });

  it('loads a talent held past its last rank at its last rank, so the points past it are free again', async () => {
    const account = await accounts.create('past-last@example.com', 'h');
    await characters.create(account.id, 'PastLast', 'vigils', NOTHING);
    await sql`UPDATE characters SET role = 'fighter' WHERE name = 'PastLast'`.execute(harness.db);
    await sql`INSERT INTO character_talents (character_id, talent_id, rank) SELECT id, 'toughening', 5 FROM characters WHERE name = 'PastLast'`.execute(
      harness.db,
    );
    expect((await characters.findByName('PastLast'))?.progression.talents).toEqual([{ talentId: 'toughening', rank: 3 }]);
  });

  it('reads a place holding an ability it does not know, and a place with no row, as empty', async () => {
    const account = await accounts.create('old-bar@example.com', 'h');
    await characters.create(account.id, 'OldBar', 'vigils', NOTHING);
    await sql`INSERT INTO character_bars (character_id, bar_key, place, ability_id) SELECT id, 'own', 1, 'fireball' FROM characters WHERE name = 'OldBar'`.execute(
      harness.db,
    );
    await sql`INSERT INTO character_bars (character_id, bar_key, place, ability_id) SELECT id, 'own', 3, 'cleave' FROM characters WHERE name = 'OldBar'`.execute(
      harness.db,
    );
    expect((await characters.findByName('OldBar'))?.progression.bars).toEqual({ own: [undefined, undefined, undefined, 'cleave', undefined] });
  });

  it('admits the three roles and refuses any other role and a pool below zero through the CHECK constraints', async () => {
    const account = await accounts.create('checks@example.com', 'h');
    await characters.create(account.id, 'Checked', 'vigils', NOTHING);
    for (const role of ['fighter', 'healer', 'mystic']) await sql`UPDATE characters SET role = ${role} WHERE name = 'Checked'`.execute(harness.db);
    await expect(sql`UPDATE characters SET role = 'heiler' WHERE name = 'Checked'`.execute(harness.db)).rejects.toThrow();
    await expect(sql`UPDATE characters SET health_current = -1 WHERE name = 'Checked'`.execute(harness.db)).rejects.toThrow();
    await expect(sql`UPDATE characters SET level = 0 WHERE name = 'Checked'`.execute(harness.db)).rejects.toThrow();
    await expect(sql`UPDATE characters SET experience = -1 WHERE name = 'Checked'`.execute(harness.db)).rejects.toThrow();
  });

  it('saves the level and the experience gathered since, and loads a row holding more than its level asks levels higher, never lower', async () => {
    const account = await accounts.create('levels@example.com', 'h');
    const created = await characters.create(account.id, 'Climber', 'vigils', NOTHING);
    expect(await characters.findByName('Climber')).toMatchObject({ progression: { level: 1, experience: 0 } });
    const climbed = { ...created, progression: { ...created.progression, level: 2, experience: 12.5 }, lastSeen: new Date() };
    expect(await characters.persistCheckpoint(climbed, NOTHING)).toBe(true);
    expect(await characters.findByName('Climber')).toMatchObject({ progression: { level: 2, experience: 12.5 } });
    // Level 2 asks 1,815 and level 3 2,040, as a retuned curve might ask less than the row was saved against.
    await sql`UPDATE characters SET experience = 5000 WHERE name = 'Climber'`.execute(harness.db);
    expect(await characters.findByName('Climber')).toMatchObject({ progression: { level: 4, experience: 5000 - 1815 - 2040 } });
  });

  it('resolves nothing for an unknown name', async () => {
    expect(await characters.findByName('nonexistent')).toBeUndefined();
  });

  it('lists no characters for an account without any', async () => {
    const account = await accounts.create('empty@example.com', 'h');
    expect(await characters.findByAccount(account.id)).toEqual([]);
  });

  it('throws on an unknown people', async () => {
    const account = await accounts.create('weird@example.com', 'h');
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins, level, experience
    ) VALUES (
      ${crypto.randomUUID()}, ${account.id}, 'WeirdPeople', 'elves', 'EdariaLibrary', 0, 0, 0,
      100, 100, 100, 100, 100, 100, NOW(), 'weirdpeople', 0, 1, 0
    )`.execute(harness.db);
    await expect(characters.findByName('WeirdPeople')).rejects.toThrow(RepositoryDecodingError);
  });

  it('lists every character on the account, the one played last first and those never played last by name', async () => {
    const account = await accounts.create('lister@example.com', 'hash');
    await characters.create(account.id, 'Delta', 'vigils', NOTHING);
    await characters.create(account.id, 'Beta', 'vigils', NOTHING);
    const earlier = await characters.create(account.id, 'Gamma', 'lumina', NOTHING);
    const later = await characters.create(account.id, 'Alpha', 'lumina', NOTHING);
    expect(await characters.snapshot({ ...earlier, lastSeen: new Date(Date.now() - 60_000) })).toBe(true);
    expect(await characters.snapshot({ ...later, lastSeen: new Date() })).toBe(true);
    expect((await characters.findByAccount(account.id)).map((character) => character.name)).toEqual(['Alpha', 'Gamma', 'Beta', 'Delta']);
  });

  it("deletes one of the account's characters with its rows, and not another account's", async () => {
    const owner = await accounts.create('deleter@example.com', 'h');
    const stranger = await accounts.create('stranger@example.com', 'h');
    const doomed = await characters.create(owner.id, 'Doomed', 'vigils', { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) });
    const keptKit: Inventory = { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) };
    const kept = await characters.create(owner.id, 'Kept', 'vigils', keptKit);
    const grown = {
      ...doomed,
      progression: { ...NO_PROGRESSION, role: 'fighter' as const, talents: [{ talentId: 'strike', rank: 1 }] },
      quests: { active: [{ questId: 'follow-through-task' as const, progress: [1] }], done: ['fighter-trial' as const], bounties: [] },
      lastSeen: new Date(),
    };
    expect(await characters.persistCheckpoint(grown, { coins: 100, equipped: {}, bag: bagOf([commonInstance('dagger')]) })).toBe(true);

    expect(await characters.delete(stranger.id, doomed.id)).toBe(false);
    expect(await characters.delete(owner.id, doomed.id)).toBe(true);
    expect(await characters.delete(owner.id, doomed.id)).toBe(false);

    expect((await characters.findByAccount(owner.id)).map((character) => character.id)).toEqual([kept.id]);
    const doomedItems = await sql<{ count: string }>`SELECT COUNT(*) AS count FROM items WHERE character_id = ${doomed.id}`.execute(harness.db);
    expect(doomedItems.rows[0]?.count).toBe('0');
    expect(await items.load(kept.id)).toEqual(keptKit);
    const talents = await sql<{ count: string }>`SELECT COUNT(*) AS count FROM character_talents WHERE character_id = ${doomed.id}`.execute(harness.db);
    expect(talents.rows[0]?.count).toBe('0');
    const quests = await sql<{ count: string }>`SELECT COUNT(*) AS count FROM character_quests WHERE character_id = ${doomed.id}`.execute(harness.db);
    expect(quests.rows[0]?.count).toBe('0');
  });
});
