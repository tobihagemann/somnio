import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildSpaceCollision, bundledModelRegistry, canStand, newItemId, commonInstance, sectorAt } from '@somnio/core';
import type { Role } from '@somnio/protocol';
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
import { down as autumnWoodMovedDown, up as autumnWoodMovedUp } from '../../src/migrations/0009_autumn_wood_moved.ts';
import { down as levelsDown, up as levelsUp } from '../../src/migrations/0010_levels.ts';
import { down as talentsDown, up as talentsUp } from '../../src/migrations/0011_talents.ts';
import { down as specsDown, up as specsUp } from '../../src/migrations/0012_specs.ts';
import { down as luckDown, up as luckUp } from '../../src/migrations/0013_luck.ts';
import { down as steadinessPoolDown, up as steadinessPoolUp } from '../../src/migrations/0014_steadiness_pool.ts';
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
      'character_bars',
      'character_luck',
      'character_quests',
      'character_talents',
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

  it('keeps the role of a dreamer who held a task, and drops the task', async () => {
    const hale = await new PostgresCharacterRepository(harness.db).findByName('Hale');
    expect(hale?.progression.role).toBe('healer');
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
        mainHand: { id: held, baseId: 'cudgel', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 },
        bracelet1: { id: onLeft, baseId: 'bracelet', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'mend-depth', value: 3 }], requiredLevel: 7 },
        bracelet2: { id: onRight, baseId: 'bracelet', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 },
      },
      bag: [
        { place: 3, item: { id: cap, baseId: 'cap', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 7 } },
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
            requiredLevel: 13,
          },
        },
      ],
    });
  });

  it('saves shoulders worn in their slot and loads them back', async () => {
    const shoulders = { ...commonInstance('shoulders'), tier: 2 as const, requiredLevel: 7 };
    const repository = new PostgresItemRepository(harness.db);
    const before = await repository.load(characterId);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, required_level, equipped_slot, bag_place)
      VALUES (${shoulders.id}, ${characterId}, 'shoulders', 2, 'common', '[]', 7, 'shoulders', NULL)`.execute(harness.db);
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
          requiredLevel: 13,
        },
        head: { id: plainCap, baseId: 'cap', tier: 3, rarity: 'common', affixes: [], requiredLevel: 13 },
      },
      bag: [
        { place: 4, item: { id: magicAmulet, baseId: 'amulet', tier: 2, rarity: 'uncommon', affixes: [{ affixId: 'spirit', value: 9 }], requiredLevel: 7 } },
      ],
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

describe('upgrading a database from before levels', () => {
  let harness: DatabaseHarness;
  const shoulders = newItemId();
  /** Every quest of spring a dreamer of any role and people is offered, in the order they are taken. */
  const SPRING = [
    'newcomer-errand',
    'east-of-the-gate',
    'the-first-green',
    'hares-on-the-road',
    'a-word-to-the-orchards',
    'the-mantis-in-the-clover',
    'what-walks-at-night',
    'the-stag-in-bloom',
    'the-swollen-comb',
    'comb-by-comb',
    'the-queen-in-the-comb',
    'crows-in-the-rows',
    'what-the-thaw-carries',
    'toads-at-the-ford',
    'woken-too-early',
    'tusks-for-the-bridge',
    'the-strangled-town',
    'moths-at-the-lamps',
    'into-the-bloom',
    'strangled-paths',
    'soothing-ver',
  ];
  /** Each teaching of the role at its last rank as studying knew it: the ranks of a dreamer who mastered the role. */
  const LAST_RANKS: Record<Role, Record<string, number>> = {
    fighter: { strike: 5, guard: 3, 'follow-through': 3, 'balance-recovery': 3, toughening: 5, cleave: 3, challenge: 1, brace: 3, lunge: 3, rally: 3 },
    healer: { touch: 3, depth: 5, 'drawing-back': 1, 'spirit-deepening': 5, 'deep-mend': 3, renewal: 3, radiance: 3, calm: 1 },
    mystic: { ward: 3, weaken: 3, bind: 3, 'dream-bolt': 3, veil: 1, 'sense-the-fallen': 1, 'mystic-spirit-deepening': 5 },
  };
  const mastered = (role: Role) => Object.entries(LAST_RANKS[role]).map(([id, rank]) => [id, rank, 0] as const);
  const saves: [name: string, role: Role | null, ranks: (readonly [string, number, number])[], done: string[]][] = [
    ['Warden', 'fighter', mastered('fighter'), []],
    ['Mender', 'healer', mastered('healer'), []],
    ['Seer', 'mystic', mastered('mystic'), []],
    // Half of the 710 practice the Mystic's teachings take: 105 for each of three at rank 3, and 20 and 20 more toward Bind.
    [
      'Halfway',
      'mystic',
      [
        ['ward', 3, 0],
        ['weaken', 3, 0],
        ['dream-bolt', 3, 0],
        ['bind', 1, 20],
      ],
      [],
    ],
    ['Springer', 'healer', [['touch', 1, 0]], ['healer-trial', 'word-for-memor-healer', 'restless-graves', ...SPRING]],
    ['Wanderer', null, [], ['newcomer-errand', 'east-of-the-gate', 'restless-graves']],
  ];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforeLevels = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
          }),
      },
    });
    expect((await beforeLevels.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'levels@example.com')`.execute(harness.db);
    for (const [name, role, ranks, done] of saves) {
      const id = crypto.randomUUID();
      await sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, coins
      ) VALUES (
        ${id}, ${accountId}, ${name}, 'sopors', 'BlossomMeadow', 3, 4, 90, 80, 100, 100, 100, 100, 100, NOW(), ${name.toLowerCase()}, ${role}, 120
      )`.execute(harness.db);
      for (const [teachingId, rank, practice] of ranks) {
        await sql`INSERT INTO character_ranks (character_id, teaching_id, rank, practice) VALUES (${id}, ${teachingId}, ${rank}, ${practice})`.execute(
          harness.db,
        );
      }
      for (const [place, questId] of done.entries()) {
        await sql`INSERT INTO character_quests (character_id, quest_id, state, place) VALUES (${id}, ${questId}, 'done', ${place})`.execute(harness.db);
      }
    }
    await sql`INSERT INTO character_quests (character_id, quest_id, state, place, progress)
      SELECT id, 'the-first-green', 'active', 0, '[5]' FROM characters WHERE name = 'Wanderer'`.execute(harness.db);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, line, affixes, equipped_slot, bag_place)
      SELECT ${shoulders}, id, 'shoulders', 1, 'epic', 'healer', '[]', 'shoulders', NULL FROM characters WHERE name = 'Springer'`.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  async function progressOf(name: string) {
    const character = await new PostgresCharacterRepository(harness.db).findByName(name);
    return { level: character?.progression.level, experience: character?.progression.experience };
  }

  it.each(['Warden', 'Mender', 'Seer'])('puts %s, who mastered their role, at level 7', async (name) => {
    expect(await progressOf(name)).toEqual({ level: 7, experience: 0 });
  });

  it('puts a Mystic half trained, who finished no quest, at the level half the way to 7 reaches', async () => {
    // Half of the 13,025 level 7 takes is 6,512.5: the 1,600, 1,815, and 2,040 of levels 1 to 3, and 1,057.5 toward level 5.
    expect(await progressOf('Halfway')).toEqual({ level: 4, experience: 1057.5 });
  });

  it('puts a Healer who trained little but finished spring at level 7, by the larger of the two', async () => {
    expect(await progressOf('Springer')).toEqual({ level: 7, experience: 0 });
  });

  it("places a dreamer with no role by the share of spring's quests they finished, counting none they hold or of another land", async () => {
    // Libus's two give 75 each of the 4,110 all of spring's give.
    const { level, experience } = await progressOf('Wanderer');
    expect(level).toBe(1);
    expect(experience).toBeCloseTo((150 / 4110) * 13_025, 6);
  });

  it('keeps the people, the place, the pools, the role, the coins, what is worn, and the quests', async () => {
    const springer = await new PostgresCharacterRepository(harness.db).findByName('Springer');
    expect(springer).toMatchObject({
      people: 'sopors',
      space: 'BlossomMeadow',
      position: { x: 3, z: 4 },
      facing: 90,
      energy: { healthCurrent: 80, healthMax: 100 },
      progression: { role: 'healer' },
    });
    expect(await new PostgresItemRepository(harness.db).load(springer!.id)).toEqual({
      coins: 120,
      equipped: { shoulders: { id: shoulders, baseId: 'shoulders', tier: 1, rarity: 'epic', affixes: [], line: 'healer', requiredLevel: 1 } },
      bag: [],
    });
    expect((await new PostgresQuestRepository(harness.db).load(springer!.id)).quests.done).toEqual([
      'healer-trial',
      'word-for-memor-healer',
      'restless-graves',
      ...SPRING,
    ]);
  });
});

describe('upgrading a database from before talents', () => {
  let harness: DatabaseHarness;
  const sword = newItemId();
  const saves: [name: string, role: Role | null, level: number, ranks: [string, number][], study: string | null][] = [
    [
      'Pugnacious',
      'fighter',
      7,
      [
        ['strike', 5],
        ['toughening', 5],
        ['guard', 2],
      ],
      'guard',
    ],
    ['Tender', 'healer', 4, [['depth', 3]], 'depth'],
    ['Warder', 'mystic', 2, [], null],
    ['Unsworn', null, 1, [], null],
  ];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforeTalents = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
            '0010_levels': { up: levelsUp, down: levelsDown },
          }),
      },
    });
    expect((await beforeTalents.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'talents@example.com')`.execute(harness.db);
    for (const [name, role, level, ranks, study] of saves) {
      const id = crypto.randomUUID();
      await sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, study, coins, level, experience
      ) VALUES (
        ${id}, ${accountId}, ${name}, 'lumina', 'BeeFields', 5, 6, 180, 90, 110, 100, 100, 100, 100, NOW(), ${name.toLowerCase()}, ${role}, ${study}, 75, ${level}, 120.5
      )`.execute(harness.db);
      for (const [teachingId, rank] of ranks) {
        await sql`INSERT INTO character_ranks (character_id, teaching_id, rank, practice) VALUES (${id}, ${teachingId}, ${rank}, 12.5)`.execute(harness.db);
      }
    }
    await sql`INSERT INTO character_quests (character_id, quest_id, state, place) SELECT id, 'fighter-trial', 'done', 0 FROM characters WHERE name = 'Pugnacious'`.execute(
      harness.db,
    );
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, line, affixes, equipped_slot, bag_place)
      SELECT ${sword}, id, 'sword', 1, 'common', NULL, '[]', 'mainHand', NULL FROM characters WHERE name = 'Pugnacious'`.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  async function progressionOf(name: string) {
    return (await new PostgresCharacterRepository(harness.db).findByName(name))?.progression;
  }

  it.each([
    ['a Fighter', 'Pugnacious', 'fighter', 7, 'strike'],
    ['a Healer', 'Tender', 'healer', 4, 'touch'],
    ['a Mystic', 'Warder', 'mystic', 2, 'ward'],
  ] as const)("gives %s their role's first talent alone, every point unspent, and keeps their level", async (_label, name, role, level, first) => {
    expect(await progressionOf(name)).toMatchObject({ level, experience: 120.5, role, talents: [{ talentId: first, rank: 1 }] });
  });

  it('gives a dreamer with no role no talent', async () => {
    expect(await progressionOf('Unsworn')).toMatchObject({ level: 1, experience: 120.5, role: undefined, talents: [] });
  });

  it('drops the ranks and the study', async () => {
    const table = await sql<{ exists: string | null }>`SELECT to_regclass('character_ranks') AS exists`.execute(harness.db);
    expect(table.rows[0]?.exists).toBeNull();
    const columns = await sql<{ column_name: string }>`
      SELECT column_name FROM information_schema.columns WHERE table_name = 'characters' AND column_name = 'study'
    `.execute(harness.db);
    expect(columns.rows).toEqual([]);
  });

  it('keeps the people, the place, the pools, the coins, what is worn, and the quests', async () => {
    const pugnacious = await new PostgresCharacterRepository(harness.db).findByName('Pugnacious');
    expect(pugnacious).toMatchObject({
      people: 'lumina',
      space: 'BeeFields',
      position: { x: 5, z: 6 },
      facing: 180,
      energy: { healthCurrent: 90, healthMax: 110 },
    });
    expect(await new PostgresItemRepository(harness.db).load(pugnacious!.id)).toEqual({
      coins: 75,
      equipped: { mainHand: { id: sword, ...common('sword') } },
      bag: [],
    });
    expect((await new PostgresQuestRepository(harness.db).load(pugnacious!.id)).quests.done).toEqual(['fighter-trial']);
  });
});

describe('upgrading a database from before paths', () => {
  let harness: DatabaseHarness;
  const saves: [name: string, role: Role | null, talents: [string, number][]][] = [
    [
      'Fivefold',
      'fighter',
      [
        ['strike', 3],
        ['rally', 1],
        ['lunge', 2],
        ['challenge', 1],
        ['brace', 1],
        ['cleave', 1],
        ['guard', 1],
      ],
    ],
    [
      'Mender',
      'healer',
      [
        ['touch', 1],
        ['renewal', 1],
        ['deep-mend', 1],
      ],
    ],
    ['Bare', 'fighter', [['strike', 1]]],
    ['Unsworn', null, []],
  ];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforePaths = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
            '0010_levels': { up: levelsUp, down: levelsDown },
            '0011_talents': { up: talentsUp, down: talentsDown },
          }),
      },
    });
    expect((await beforePaths.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'paths@example.com')`.execute(harness.db);
    for (const [name, role, talents] of saves) {
      const id = crypto.randomUUID();
      await sql`INSERT INTO characters (
        id, account_id, name, people, space, position_x, position_z, facing,
        health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, coins, level, experience
      ) VALUES (
        ${id}, ${accountId}, ${name}, 'vigils', 'BeeFields', 5, 6, 180, 90, 110, 100, 100, 100, 100, NOW(), ${name.toLowerCase()}, ${role}, 75, 12, 20
      )`.execute(harness.db);
      for (const [talentId, rank] of talents) {
        await sql`INSERT INTO character_talents (character_id, talent_id, rank) VALUES (${id}, ${talentId}, ${rank})`.execute(harness.db);
      }
    }
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  async function progressionOf(name: string) {
    return (await new PostgresCharacterRepository(harness.db).findByName(name))?.progression;
  }

  it.each([
    ['five abilities in the order the belt held them', 'Fivefold', ['cleave', 'challenge', 'brace', 'lunge', 'rally']],
    ['two abilities, then empty places', 'Mender', ['deep-mend', 'renewal', undefined, undefined, undefined]],
    ['no ability as five empty places', 'Bare', [undefined, undefined, undefined, undefined, undefined]],
    ['no role as five empty places', 'Unsworn', [undefined, undefined, undefined, undefined, undefined]],
  ] as const)("fills each dreamer's own bar with %s, and gives no one a path", async (_label, name, bar) => {
    expect(await progressionOf(name)).toMatchObject({ spec: undefined, bars: { own: bar } });
  });

  it('moves no talent', async () => {
    expect((await progressionOf('Fivefold'))?.talents).toEqual(
      [
        ['brace', 1],
        ['challenge', 1],
        ['cleave', 1],
        ['guard', 1],
        ['lunge', 2],
        ['rally', 1],
        ['strike', 3],
      ].map(([talentId, rank]) => ({ talentId, rank })),
    );
  });

  it('refuses a place outside the bar', async () => {
    await expect(
      sql`INSERT INTO character_bars (character_id, bar_key, place, ability_id) SELECT id, 'fighter-tank', 5, NULL FROM characters WHERE name = 'Bare'`.execute(
        harness.db,
      ),
    ).rejects.toThrow();
  });
});

describe('upgrading a database from before luck', () => {
  let harness: DatabaseHarness;

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforeLuck = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
            '0010_levels': { up: levelsUp, down: levelsDown },
            '0011_talents': { up: talentsUp, down: talentsDown },
            '0012_specs': { up: specsUp, down: specsDown },
          }),
      },
    });
    expect((await beforeLuck.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'luck@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, coins, level, experience
    ) VALUES (
      ${crypto.randomUUID()}, ${accountId}, 'Unlucky', 'sopors', 'BeeFields', 5, 6, 180, 90, 110, 100, 100, 100, 100, NOW(), 'unlucky', 'mystic', 75, 8, 20
    )`.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('loads a character saved before it with no misses toward a rare or a set piece', async () => {
    expect((await new PostgresCharacterRepository(harness.db).findByName('Unlucky'))?.luck).toEqual({ rare: 0, sets: {} });
  });

  it('refuses misses below none', async () => {
    await expect(
      sql`INSERT INTO character_luck (character_id, key, misses) SELECT id, 'rare', -1 FROM characters WHERE name = 'Unlucky'`.execute(harness.db),
    ).rejects.toThrow();
  });
});

describe('upgrading a database from before Steadiness became a Balance pool', () => {
  let harness: DatabaseHarness;
  let characterId: string;
  const [steadyTunic, steadyAmulet, steadySword, plainCap] = [newItemId(), newItemId(), newItemId(), newItemId()];

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforePool = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
            '0010_levels': { up: levelsUp, down: levelsDown },
            '0011_talents': { up: talentsUp, down: talentsDown },
            '0012_specs': { up: specsUp, down: specsDown },
            '0013_luck': { up: luckUp, down: luckDown },
          }),
      },
    });
    expect((await beforePool.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    characterId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'steady@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, coins, level, experience
    ) VALUES (
      ${characterId}, ${accountId}, 'Steady', 'vigils', 'BeeFields', 5, 6, 180, 90, 110, 100, 100, 100, 100, NOW(), 'steady', 'fighter', 75, 8, 20
    )`.execute(harness.db);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, equipped_slot, bag_place) VALUES
      (${steadyTunic}, ${characterId}, 'tunic', 1, 'rare', '[{"affixId": "health", "value": 6}, {"affixId": "balance-recovery", "value": 15}, {"affixId": "balance", "value": 4}]', 'chest', NULL),
      (${steadyAmulet}, ${characterId}, 'amulet', 1, 'uncommon', '[{"affixId": "balance-recovery", "value": 5}]', NULL, 2),
      (${steadySword}, ${characterId}, 'sword', 2, 'uncommon', '[{"affixId": "damage", "value": 3}, {"affixId": "balance-recovery", "value": 22}]', 'mainHand', NULL),
      (${plainCap}, ${characterId}, 'cap', 1, 'uncommon', '[{"affixId": "guard", "value": 2}]', 'head', NULL)
    `.execute(harness.db);
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('turns each Steadiness line into Balance at three fifths of its value, rounded, in its place, and leaves every other line as it was', async () => {
    expect(await new PostgresItemRepository(harness.db).load(characterId)).toEqual({
      coins: 75,
      equipped: {
        mainHand: {
          id: steadySword,
          baseId: 'sword',
          tier: 2,
          rarity: 'uncommon',
          affixes: [
            { affixId: 'damage', value: 3 },
            { affixId: 'steadiness', value: 13 },
          ],
          requiredLevel: 7,
        },
        head: { id: plainCap, baseId: 'cap', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 1 },
        chest: {
          id: steadyTunic,
          baseId: 'tunic',
          tier: 1,
          rarity: 'rare',
          affixes: [
            { affixId: 'health', value: 6 },
            { affixId: 'steadiness', value: 9 },
            { affixId: 'balance', value: 4 },
          ],
          requiredLevel: 1,
        },
      },
      bag: [
        {
          place: 2,
          item: { id: steadyAmulet, baseId: 'amulet', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'steadiness', value: 3 }], requiredLevel: 1 },
        },
      ],
    });
  });
});

describe('upgrading a database from before items required a level', () => {
  let harness: DatabaseHarness;
  let characterId: string;
  const ids = Array.from({ length: 8 }, () => newItemId());
  let before: Record<string, unknown>[];
  const rows = async () =>
    (await sql<Record<string, unknown>>`SELECT * FROM items ORDER BY id`.execute(harness.db)).rows.map(({ required_level: _required, ...row }) => row);

  beforeAll(async () => {
    harness = await startDatabase({ migrate: false });
    const beforeLevels = new Migrator({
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
            '0009_autumn_wood_moved': { up: autumnWoodMovedUp, down: autumnWoodMovedDown },
            '0010_levels': { up: levelsUp, down: levelsDown },
            '0011_talents': { up: talentsUp, down: talentsDown },
            '0012_specs': { up: specsUp, down: specsDown },
            '0013_luck': { up: luckUp, down: luckDown },
            '0014_steadiness_pool': { up: steadinessPoolUp, down: steadinessPoolDown },
          }),
      },
    });
    expect((await beforeLevels.migrateToLatest()).error).toBeUndefined();
    const accountId = crypto.randomUUID();
    characterId = crypto.randomUUID();
    await sql`INSERT INTO accounts (id, password_hash, email) VALUES (${accountId}, 'h', 'levels@example.com')`.execute(harness.db);
    await sql`INSERT INTO characters (
      id, account_id, name, people, space, position_x, position_z, facing,
      health_current, health_max, balance_current, balance_max, spirit_current, spirit_max, last_seen, name_skeleton, role, coins, level, experience
    ) VALUES (
      ${characterId}, ${accountId}, 'Geared', 'vigils', 'BeeFields', 5, 6, 180, 90, 110, 100, 100, 100, 100, NOW(), 'geared', 'healer', 75, 4, 20
    )`.execute(harness.db);
    await sql`INSERT INTO items (id, character_id, base_id, tier, rarity, line, affixes, equipped_slot, bag_place) VALUES
      (${ids[0]}, ${characterId}, 'cudgel', 1, 'common', NULL, '[]', 'mainHand', NULL),
      (${ids[1]}, ${characterId}, 'moonstone', 1, 'common', NULL, '[]', 'offHand', NULL),
      (${ids[2]}, ${characterId}, 'cap', 1, 'epic', 'healer', '[]', 'head', NULL),
      (${ids[3]}, ${characterId}, 'tunic', 2, 'uncommon', NULL, '[{"affixId": "health", "value": 8}]', 'chest', NULL),
      (${ids[4]}, ${characterId}, 'amulet', 3, 'epic', 'healer', '[]', NULL, 0),
      (${ids[5]}, ${characterId}, 'sabre', 3, 'rare', NULL, '[{"affixId": "damage", "value": 3}, {"affixId": "steadiness", "value": 9}, {"affixId": "balance", "value": 6}]', NULL, 4),
      (${ids[6]}, ${characterId}, 'boots', 4, 'common', NULL, '[]', NULL, 5),
      (${ids[7]}, ${characterId}, 'bracelet', 5, 'common', NULL, '[]', NULL, 6)
    `.execute(harness.db);
    before = await rows();
    await migrateToLatest(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it("gives every item its tier's first level, and leaves everything else about it as it was", async () => {
    const levels = await sql<{ id: string; required_level: number }>`SELECT id, required_level FROM items`.execute(harness.db);
    expect(Object.fromEntries(levels.rows.map(({ id, required_level }) => [id, required_level]))).toEqual({
      [ids[0]!]: 1,
      [ids[1]!]: 1,
      [ids[2]!]: 1,
      [ids[3]!]: 7,
      [ids[4]!]: 13,
      [ids[5]!]: 13,
      [ids[6]!]: 19,
      [ids[7]!]: 25,
    });
    expect(await rows()).toEqual(before);
  });

  it('refuses a level outside 1 to 30', async () => {
    for (const level of [0, 31]) {
      await expect(sql`UPDATE items SET required_level = ${level} WHERE id = ${ids[0]}`.execute(harness.db)).rejects.toThrow(/items_required_level_check/);
    }
  });
});
