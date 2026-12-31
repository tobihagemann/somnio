import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { Migrator } from 'kysely/migration';
import type { Migration, MigrationProvider } from 'kysely/migration';
import { down as dreamersDown, up as dreamersUp } from './migrations/0001_dreamers.ts';
import { down as itemsDown, up as itemsUp } from './migrations/0002_items.ts';
import { down as questsDown, up as questsUp } from './migrations/0003_quests.ts';
import { down as newcomerErrandDown, up as newcomerErrandUp } from './migrations/0004_newcomer_errand.ts';
import { down as dropNPCDialogStatesDown, up as dropNPCDialogStatesUp } from './migrations/0005_drop_npc_dialog_states.ts';
import { down as wardrobeSlotsDown, up as wardrobeSlotsUp } from './migrations/0006_wardrobe_slots.ts';
import { down as itemLinesDown, up as itemLinesUp } from './migrations/0007_item_lines.ts';
import { down as dropWorldClockDown, up as dropWorldClockUp } from './migrations/0008_drop_world_clock.ts';
import { down as autumnWoodMovedDown, up as autumnWoodMovedUp } from './migrations/0009_autumn_wood_moved.ts';
import { down as levelsDown, up as levelsUp } from './migrations/0010_levels.ts';
import { down as talentsDown, up as talentsUp } from './migrations/0011_talents.ts';
import { down as specsDown, up as specsUp } from './migrations/0012_specs.ts';
import { down as luckDown, up as luckUp } from './migrations/0013_luck.ts';
import { down as steadinessPoolDown, up as steadinessPoolUp } from './migrations/0014_steadiness_pool.ts';
import { down as requiredLevelDown, up as requiredLevelUp } from './migrations/0015_required_level.ts';
import { down as southMeadowRemovedDown, up as southMeadowRemovedUp } from './migrations/0016_south_meadow_removed.ts';
import { down as handledThingsDown, up as handledThingsUp } from './migrations/0017_handled_things.ts';
import { down as dayBountiesDown, up as dayBountiesUp } from './migrations/0018_day_bounties.ts';
import { down as bossTrophiesDown, up as bossTrophiesUp } from './migrations/0019_boss_trophies.ts';
import { down as seenGroundDown, up as seenGroundUp } from './migrations/0020_seen_ground.ts';
import { down as wearStacksChestDown, up as wearStacksChestUp } from './migrations/0021_wear_stacks_chest.ts';

/** The migration list, in order. In memory rather than a filesystem walk: nothing compiles the tree. */
export const MIGRATIONS: Record<string, Migration> = {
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
  '0015_required_level': { up: requiredLevelUp, down: requiredLevelDown },
  '0016_south_meadow_removed': { up: southMeadowRemovedUp, down: southMeadowRemovedDown },
  '0017_handled_things': { up: handledThingsUp, down: handledThingsDown },
  '0018_day_bounties': { up: dayBountiesUp, down: dayBountiesDown },
  '0019_boss_trophies': { up: bossTrophiesUp, down: bossTrophiesDown },
  '0020_seen_ground': { up: seenGroundUp, down: seenGroundDown },
  '0021_wear_stacks_chest': { up: wearStacksChestUp, down: wearStacksChestDown },
};

const provider: MigrationProvider = {
  getMigrations: () => Promise.resolve(MIGRATIONS),
};

/**
 * The database still carries an earlier schema, either the Swift-era one (its `schema_migrations`
 * table) or an earlier TypeScript one (a `0001_initial` or `0001_metric_world` migration row), which
 * the first migration cannot be applied over; such a database has to be dropped and recreated.
 */
export class LegacyDatabaseError extends Error {
  constructor() {
    super(
      'the database still carries an earlier schema; this server needs a fresh database ' +
        '(locally: `docker compose down -v`; in production: drop and recreate the database)',
    );
    this.name = 'LegacyDatabaseError';
  }
}

export class MigrationError extends Error {
  readonly migrationName: string | undefined;

  constructor(migrationName: string | undefined, cause: unknown) {
    super(`migration ${migrationName ?? '<unknown>'} failed: ${String(cause)}`, { cause });
    this.name = 'MigrationError';
    this.migrationName = migrationName;
  }
}

/**
 * Applies every pending migration. A database that carries an earlier schema is reported as the
 * cutover step rather than as the bare failure it causes. The Swift-era one fails the first
 * migration's own `CREATE TABLE`, rolled back in Kysely's transaction. An earlier TypeScript one is refused
 * by Kysely before any migration runs, as an error with no failed result, because its executed
 * migration is no longer registered.
 */
export async function migrateToLatest<DB>(db: Kysely<DB>): Promise<void> {
  const migrator = new Migrator({ db, provider });
  const { error, results } = await migrator.migrateToLatest();
  if (error === undefined) return;
  const failed = results?.find((result) => result.status === 'Error')?.migrationName;
  if ((failed === undefined || failed === '0001_dreamers') && (await hasLegacySchema(db))) {
    throw new LegacyDatabaseError();
  }
  throw new MigrationError(failed, error);
}

async function hasLegacySchema<DB>(db: Kysely<DB>): Promise<boolean> {
  const tables = await sql<{ swift: boolean; kysely: boolean }>`
    SELECT to_regclass('schema_migrations') IS NOT NULL AS swift, to_regclass('kysely_migration') IS NOT NULL AS kysely
  `.execute(db);
  if (tables.rows[0]?.swift === true) return true;
  if (tables.rows[0]?.kysely !== true) return false;
  const previous = await sql`SELECT 1 FROM kysely_migration WHERE name IN ('0001_initial', '0001_metric_world')`.execute(db);
  return previous.rows.length > 0;
}
