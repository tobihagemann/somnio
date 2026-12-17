import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSpaceCollision, bundledModelRegistry, canStand, newItemId, commonInstance, sectorAt } from '@somnio/core';
import { common } from '../../../core/test/support/items.ts';
import { loadSectorFixtures } from '../../../core/test/support/sectorFixture.ts';
import { LegacyDatabaseError, MigrationError, migrateToLatest } from '../../src/migrate.ts';
import { down as dreamersDown, up as dreamersUp } from '../../src/migrations/0001_dreamers.ts';
import { down as itemsDown, up as itemsUp } from '../../src/migrations/0002_items.ts';
import { down as questsDown, up as questsUp } from '../../src/migrations/0003_quests.ts';
import { down as newcomerErrandDown, up as newcomerErrandUp } from '../../src/migrations/0004_newcomer_errand.ts';
import { down as dropNPCDialogStatesDown, up as dropNPCDialogStatesUp } from '../../src/migrations/0005_drop_npc_dialog_states.ts';
import { down as wardrobeSlotsDown, up as wardrobeSlotsUp } from '../../src/migrations/0006_wardrobe_slots.ts';
import { down as itemLinesDown, up as itemLinesUp } from '../../src/migrations/0007_item_lines.ts';
import { down as dropWorldClockDown, up as dropWorldClockUp } from '../../src/migrations/0008_drop_world_clock.ts';
import { PostgresCharacterRepository } from '../../src/repositories/characters.ts';
import { PostgresItemRepository } from '../../src/repositories/items.ts';
import { PostgresQuestRepository } from '../../src/repositories/quests.ts';
import { startDatabase } from './support/harness.ts';
import type { DatabaseHarness } from './support/harness.ts';

describe('migrations', () => {
  let harness: DatabaseHarness;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('applies the schema and is idempotent on a migrated database', async () => {
    await migrateToLatest(harness.db);
    await migrateToLatest(harness.db);
    const tables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name
    `.execute(harness.db);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'accounts',
      'character_quests',
      'character_ranks',
      'characters',
      'items',
      'kysely_migration',
      'kysely_migration_lock',
      'sessions',
    ]);
  });

  it('creates the named constraints, the skeleton column, and the session indexes', async () => {
    const constraints = await sql<{ constraint_name: string }>`
      SELECT constraint_name FROM information_schema.table_constraints
      WHERE table_name IN ('accounts', 'characters') AND constraint_type = 'UNIQUE'
      ORDER BY constraint_name
    `.execute(harness.db);
    expect(constraints.rows.map((row) => row.constraint_name)).toEqual([
      'accounts_email_normalized_key',
      'characters_name_normalized_key',
      'characters_name_skeleton_key',
    ]);
    const columns = await sql<{ column_name: string; is_nullable: string }>`
      SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'characters'
    `.execute(harness.db);
    expect(columns.rows.find((row) => row.column_name === 'name_skeleton')?.is_nullable).toBe('NO');
    const indexes = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes WHERE tablename = 'sessions' ORDER BY indexname
    `.execute(harness.db);
    expect(indexes.rows.map((row) => row.indexname)).toEqual(['sessions_account_id_idx', 'sessions_expires_at_idx', 'sessions_pkey']);
  });

  it('cascades sessions when their account is deleted', async () => {
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email)
      VALUES (${accountId}, 'h', 'c@example.com')`.execute(harness.db);
    await sql`INSERT INTO sessions (token_digest, account_id, expires_at)
      VALUES ('deadbeef', ${accountId}, NOW() + INTERVAL '30 days')`.execute(harness.db);
    await sql`DELETE FROM accounts WHERE id = ${accountId}`.execute(harness.db);
    const remaining = await sql<{
      count: string;
    }>`SELECT COUNT(*) AS count FROM sessions WHERE account_id = ${accountId}`.execute(harness.db);
    expect(Number(remaining.rows[0]?.count)).toBe(0);
  });
});

describe('migrating a database that is not fresh', () => {
  let harness: DatabaseHarness;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('refuses the Swift-era schema by naming the cutover', async () => {
    await sql`CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY)`.execute(harness.db);
    await sql`CREATE TABLE accounts (id UUID PRIMARY KEY)`.execute(harness.db);
    await expect(migrateToLatest(harness.db)).rejects.toThrow(LegacyDatabaseError);
    // The failed migration rolled back: `characters` does not exist.
    const characters = await sql<{
      exists: string | null;
    }>`SELECT to_regclass('characters') AS exists`.execute(harness.db);
    expect(characters.rows[0]?.exists).toBeNull();
  });

  it('reports any other failure as a migration error', async () => {
    await sql`DROP TABLE schema_migrations`.execute(harness.db);
    await expect(migrateToLatest(harness.db)).rejects.toThrow(MigrationError);
  });

  it.each(['0001_initial', '0001_metric_world'])('refuses an earlier TypeScript schema, recorded as %s, by naming the cutover', async (name) => {
    // Kysely's own bookkeeping table, carrying a migration this server no longer registers.
    await sql`CREATE TABLE IF NOT EXISTS kysely_migration (name VARCHAR(255) PRIMARY KEY, timestamp VARCHAR(255) NOT NULL)`.execute(harness.db);
    await sql`INSERT INTO kysely_migration (name, timestamp) VALUES (${name}, ${new Date().toISOString()})`.execute(harness.db);
    await expect(migrateToLatest(harness.db)).rejects.toThrow(LegacyDatabaseError);
    await sql`DELETE FROM kysely_migration WHERE name = ${name}`.execute(harness.db);
  });
});

describe('upgrading a database from the first schema', () => {
  let harness: DatabaseHarness;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const first = new Migrator({
      db: harness.db,
      provider: { getMigrations: () => Promise.resolve({ '0001_dreamers': { up: dreamersUp, down: dreamersDown } }) },
    });
    expect((await first.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'old@example.com')`.execute(harness.db);
    for (const [name, role, coins] of [
      ['Hale', 'healer', 37],
      ['Myst', 'mystic', 250],
      ['Plain', null, null],
    ] as const) {
      const id = crypto.randomUUID();
      await sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role
      ) VALUES (
        ${id}, ${accountId}, ${name}, 'vigils', 'EdariaLibrary', 0, 0, 0, 100, 100, 100, 100, 100, 100, NOW(), ${name.toLowerCase()}, ${role}
      )`.execute(harness.db);
      if (coins !== null) {
        await sql`INSERT INTO inventory_rows (character_id, slot, item_id, quantity) VALUES (${id}, 0, 'purse', ${coins})`.execute(harness.db);
      }
      await sql`INSERT INTO inventory_rows (character_id, slot, item_id, quantity, equipped_hand) VALUES (${id}, 1, 'mace', 1, 'right')`.execute(harness.db);
    }
    await sql`UPDATE characters SET task_role = 'healer', task_teaching = 'drawing-back', task_progress = 22.5 WHERE name = 'Hale'`.execute(harness.db);
    await sql`INSERT INTO character_ranks (character_id, teaching_id, rank, practice) SELECT id, 'touch', 2, 12.5 FROM characters WHERE name = 'Hale'`.execute(
      harness.db,
    );
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  async function inventoryOf(name: string) {
    const character = await sql<{ id: string }>`SELECT id FROM characters WHERE name = ${name}`.execute(harness.db);
    return new PostgresItemRepository(harness.db).load(character.rows[0]!.id);
  }

  it.each([
    ['a Healer their Moonstone', 'Hale', 37, { offHand: { id: expect.any(String), ...common('moonstone') } }],
    ['a Mystic a plain focus', 'Myst', 250, { offHand: { id: expect.any(String), ...common('wand') } }],
    ['a dreamer with no role nothing', 'Plain', 0, {}],
  ])('keeps the coins, gives the starter kit in place of the rows, and puts in hand for %s', async (_label, name, coins, equipped) => {
    expect(await inventoryOf(name)).toEqual({ coins, equipped, bag: [{ place: 0, item: { id: expect.any(String), ...common('cudgel') } }] });
  });

  it('keeps the role and the ranks of a dreamer who held a task, and drops the task', async () => {
    const hale = await new PostgresCharacterRepository(harness.db).findByName('Hale');
    expect(hale?.lucidity).toEqual({ role: 'healer', ranks: [{ teachingId: 'touch', rank: 2, practice: 12.5 }], study: undefined });
    expect(await new PostgresQuestRepository(harness.db).load(hale!.id)).toEqual({ quests: { active: [], done: [] }, retired: 0 });
    const columns = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'characters' AND column_name LIKE 'task%'
    `.execute(harness.db);
    expect(columns.rows).toEqual([]);
  });

  it('drops the inventory rows', async () => {
    const rows = await sql<{ exists: string | null }>`SELECT to_regclass('inventory_rows') AS exists`.execute(harness.db);
    expect(rows.rows[0]?.exists).toBeNull();
  });
});

describe('upgrading a database from the first quest log', () => {
  let harness: DatabaseHarness;
  let characterId: string;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const questLog = new Migrator({
      db: harness.db,
      provider: {
        getMigrations: () =>
          Promise.resolve({
            '0001_dreamers': { up: dreamersUp, down: dreamersDown },
            '0002_items': { up: itemsUp, down: itemsDown },
            '0003_quests': { up: questsUp, down: questsDown },
          }),
      },
    });
    expect((await questLog.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    characterId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'errand@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins
    ) VALUES (
      ${characterId}, ${accountId}, 'Errand', 'vigils', 'EdariaLibrary', 0, 0, 0, 100, 100, 100, 100, 100, 100, NOW(), 'errand', 0
    )`.execute(harness.db);
    await sql`INSERT INTO character_quests (character_id, quest_id, state, place, progress)
      VALUES (${characterId}, 'newcomer-errand', 'active', 0, '[1, 1]')`.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it("keeps a held errand's two visits and opens its new objectives", async () => {
    expect(await new PostgresQuestRepository(harness.db).load(characterId)).toEqual({
      quests: { active: [{ questId: 'newcomer-errand', progress: [1, 1, 0, 0, 0] }], done: [] },
      retired: 0,
    });
  });
});

describe('upgrading a database from the ring slots', () => {
  let harness: DatabaseHarness;
  let characterId: string;
  const [onLeft, onRight, bagged, held, cap] = [newItemId(), newItemId(), newItemId(), newItemId(), newItemId()];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const ringSlots = new Migrator({
      db: harness.db,
      provider: {
        getMigrations: () =>
          Promise.resolve({
            '0001_dreamers': { up: dreamersUp, down: dreamersDown },
            '0002_items': { up: itemsUp, down: itemsDown },
            '0003_quests': { up: questsUp, down: questsDown },
            '0004_newcomer_errand': { up: newcomerErrandUp, down: newcomerErrandDown },
            '0005_drop_npc_dialog_states': { up: dropNPCDialogStatesUp, down: dropNPCDialogStatesDown },
          }),
      },
    });
    expect((await ringSlots.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    characterId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'rings@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins
    ) VALUES (
      ${characterId}, ${accountId}, 'Ringer', 'vigils', 'EdariaLibrary', 0, 0, 0, 100, 100, 100, 100, 100, 100, NOW(), 'ringer', 0
    )`.execute(harness.db);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot, bag_place) VALUES
      (${onLeft}, ${characterId}, 'ring', 2, 'magic', '[{"affixId": "mend-depth", "value": 3}]', 'ring1', NULL),
      (${onRight}, ${characterId}, 'ring', 1, 'plain', '[]', 'ring2', NULL),
      (${bagged}, ${characterId}, 'ring', 3, 'rare', '[{"affixId": "damage", "value": 5}, {"affixId": "spirit", "value": 12}, {"affixId": "ward-strength", "value": 20}]', NULL, 7),
      (${held}, ${characterId}, 'cudgel', 1, 'plain', '[]', 'mainHand', NULL),
      (${cap}, ${characterId}, 'cap', 2, 'magic', '[{"affixId": "guard", "value": 2}]', NULL, 3)
    `.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('turns each ring into a bracelet in the same place, with its tier, rarity, and rolls, and leaves every other item as it was', async () => {
    expect(await new PostgresItemRepository(harness.db).load(characterId)).toEqual({
      coins: 0,
      equipped: {
        mainHand: { id: held, baseId: 'cudgel', tier: 1, rarity: 'common', affixes: [] },
        bracelet1: { id: onLeft, baseId: 'bracelet', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'mend-depth', value: 3 }] },
        bracelet2: { id: onRight, baseId: 'bracelet', tier: 1, rarity: 'common', affixes: [] },
      },
      bag: [
        { place: 3, item: { id: cap, baseId: 'cap', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }] } },
        {
          place: 7,
          item: {
            id: bagged,
            baseId: 'bracelet',
            tier: 3,
            rarity: 'rare',
            affixes: [
              { affixId: 'damage', value: 5 },
              { affixId: 'spirit', value: 12 },
              { affixId: 'ward-strength', value: 20 },
            ],
          },
        },
      ],
    });
  });

  it('saves shoulders worn in their slot and loads them back', async () => {
    const shoulders = { ...commonInstance('shoulders'), tier: 2 as const };
    const repository = new PostgresItemRepository(harness.db);
    const before = await repository.load(characterId);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot, bag_place)
      VALUES (${shoulders.id}, ${characterId}, 'shoulders', 2, 'common', '[]', 'shoulders', NULL)`.execute(harness.db);
    expect(await repository.load(characterId)).toEqual({ ...before, equipped: { ...before.equipped, shoulders } });
  });
});

describe('upgrading a database from the plain and magic rarities', () => {
  let harness: DatabaseHarness;
  let characterId: string;
  const [plainCap, magicAmulet, rareSword] = [newItemId(), newItemId(), newItemId()];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const oldRarities = new Migrator({
      db: harness.db,
      provider: {
        getMigrations: () =>
          Promise.resolve({
            '0001_dreamers': { up: dreamersUp, down: dreamersDown },
            '0002_items': { up: itemsUp, down: itemsDown },
            '0003_quests': { up: questsUp, down: questsDown },
            '0004_newcomer_errand': { up: newcomerErrandUp, down: newcomerErrandDown },
            '0005_drop_npc_dialog_states': { up: dropNPCDialogStatesUp, down: dropNPCDialogStatesDown },
            '0006_wardrobe_slots': { up: wardrobeSlotsUp, down: wardrobeSlotsDown },
          }),
      },
    });
    expect((await oldRarities.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    characterId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'rarities@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins
    ) VALUES (
      ${characterId}, ${accountId}, 'Hoarder', 'vigils', 'EdariaLibrary', 0, 0, 0, 100, 100, 100, 100, 100, 100, NOW(), 'hoarder', 0
    )`.execute(harness.db);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot, bag_place) VALUES
      (${plainCap}, ${characterId}, 'cap', 3, 'plain', '[]', 'head', NULL),
      (${magicAmulet}, ${characterId}, 'amulet', 2, 'magic', '[{"affixId": "spirit", "value": 9}]', NULL, 4),
      (${rareSword}, ${characterId}, 'sword', 3, 'rare', '[{"affixId": "damage", "value": 5}, {"affixId": "swing-speed", "value": 10}, {"affixId": "balance", "value": 12}]', 'mainHand', NULL)
    `.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('renames plain to common and magic to uncommon, keeps rare, and gives no item a line', async () => {
    expect(await new PostgresItemRepository(harness.db).load(characterId)).toEqual({
      coins: 0,
      equipped: {
        mainHand: {
          id: rareSword,
          baseId: 'sword',
          tier: 3,
          rarity: 'rare',
          affixes: [
            { affixId: 'damage', value: 5 },
            { affixId: 'swing-speed', value: 10 },
            { affixId: 'balance', value: 12 },
          ],
        },
        head: { id: plainCap, baseId: 'cap', tier: 3, rarity: 'common', affixes: [] },
      },
      bag: [{ place: 4, item: { id: magicAmulet, baseId: 'amulet', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'spirit', value: 9 }] } }],
    });
  });
});

describe('upgrading a database from before the Autumn Wood moved', () => {
  let harness: DatabaseHarness;
  /** On Blossom Meadow's road, which now covers the Autumn Wood's old place. */
  const inTheWood = { x: 60, z: 20.3 };
  const saves = [
    ['Woodsman', 'outdoors', inTheWood],
    // The east gate's edge, which the old layout gave the Autumn Wood, loaded first, and the square's side of it.
    ['Gatecrosser', 'outdoors', { x: 40.96, z: 20.48 }],
    ['Gatekeeper', 'outdoors', { x: 40.958, z: 20.48 }],
    ['Grazier', 'outdoors', { x: 20, z: -15 }],
    ['Mourner', 'outdoors', { x: -50, z: 20 }],
    ['Reader', 'EdariaLibrary', { x: 3, z: 4 }],
  ] as const;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforeTheMove = new Migrator({
      db: harness.db,
      provider: {
        getMigrations: () =>
          Promise.resolve({
            '0001_dreamers': { up: dreamersUp, down: dreamersDown },
            '0002_items': { up: itemsUp, down: itemsDown },
            '0003_quests': { up: questsUp, down: questsDown },
            '0004_newcomer_errand': { up: newcomerErrandUp, down: newcomerErrandDown },
            '0005_drop_npc_dialog_states': { up: dropNPCDialogStatesUp, down: dropNPCDialogStatesDown },
            '0006_wardrobe_slots': { up: wardrobeSlotsUp, down: wardrobeSlotsDown },
            '0007_item_lines': { up: itemLinesUp, down: itemLinesDown },
            '0008_drop_world_clock': { up: dropWorldClockUp, down: dropWorldClockDown },
          }),
      },
    });
    expect((await beforeTheMove.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'wood@example.com')`.execute(harness.db);
    for (const [name, space, position] of saves) {
      await sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, coins
      ) VALUES (
        ${crypto.randomUUID()}, ${accountId}, ${name}, 'vigils', ${space}, ${position.x}, ${position.z}, 90, 100, 100, 100, 100, 100, 100, NOW(), ${name.toLowerCase()}, 0
      )`.execute(harness.db);
    }
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  async function placeOf(name: string) {
    const rows = await sql<{ space: string; x: number; z: number; facing: number }>`
      SELECT space, position_x AS x, position_z AS z, facing FROM characters WHERE name = ${name}
    `.execute(harness.db);
    return rows.rows[0];
  }

  it('sends a save in the moved land home to the Library, though its spot is ground a body stands on in the land there now', async () => {
    const outdoors = { id: 'outdoors', sectors: loadSectorFixtures().filter((sector) => sector.kind === 'outdoor') };
    expect(sectorAt(outdoors, inTheWood)?.name).toBe('BlossomMeadow');
    expect(canStand(buildSpaceCollision(outdoors, bundledModelRegistry()), inTheWood, [])).toBe(true);
    expect(await placeOf('Woodsman')).toEqual({ space: 'EdariaLibrary', x: 0, z: 0, facing: 90 });
    expect(await placeOf('Gatecrosser')).toEqual({ space: 'EdariaLibrary', x: 0, z: 0, facing: 90 });
  });

  it.each([
    ['on the square side of the gate', 'Gatekeeper'],
    ['in an unmoved land', 'Grazier'],
    ['in the Graveyard', 'Mourner'],
    ['in a room', 'Reader'],
  ])('leaves a save %s where it was', async (_label, name) => {
    const [, space, position] = saves.find(([each]) => each === name)!;
    expect(await placeOf(name)).toEqual({ space, ...position, facing: 90 });
  });
});
