import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

/**
 * One Vitest invocation for the whole workspace. Every package's unit suite is a project that
 * runs without Docker; the integration projects (testcontainers Postgres) join the list only
 * when `SOMNIO_INTEGRATION=1`, so the default `npm test` never starts a container.
 */
const unitProjects = [
  'packages/protocol/vitest.config.ts',
  'packages/core/vitest.config.ts',
  'packages/data/vitest.config.ts',
  'packages/server/vitest.config.ts',
  'packages/cli/vitest.config.ts',
  'packages/web/vitest.config.ts',
];

const integrationProjects = ['packages/data/vitest.integration.config.ts', 'packages/server/vitest.integration.config.ts'];

/**
 * The longest files, longest first by their durations with no results cache. CI starts with no
 * results cache, so this order is the one CI uses. A renamed file drops out of the list and runs
 * among the other uncached files, by size.
 */
const KNOWN_HEAVY = [
  'packages/server/test/balance-targets-healer-mender.test.ts',
  'packages/server/test/balance-paths.test.ts',
  'packages/server/test/balance-targets-healer.test.ts',
  'packages/server/test/balance-targets-mystic.test.ts',
  'packages/server/test/balance-targets.test.ts',
  'packages/server/test/balance-targets-fighter.test.ts',
  'packages/server/test/balance-targets-healer-warden.test.ts',
  'packages/server/test/balance-climb.test.ts',
  'packages/server/test/balance-peoples.test.ts',
  'packages/server/test/balance-targets-fighter-blades.test.ts',
  'packages/server/test/balance-targets-fighter-tank.test.ts',
  'packages/server/test/balance-targets-mystic-shadow.test.ts',
  'packages/server/test/balance-targets-mystic-summoner.test.ts',
  'packages/server/test/balance-sunmane.test.ts',
  'packages/server/test/balance-aestas.test.ts',
  'packages/web/test/ui.test.ts',
];

/** Compared field by field, each ascending. */
type SortKey = readonly [groupOrder: number, tier: number, first: number, second: number];

/**
 * Starts the longest files first across every project. Vitest's own `sort` orders by project
 * name before duration, so a heavy file would wait behind every smaller project's. Within a
 * group order, the listed files with no cached result come first, in the list's order. The
 * cached files follow, failed first and then longest first, and every other file comes last,
 * largest first. The module id breaks ties, so the order is the same on every run.
 */
class LongestFirstSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const listed = new Map(KNOWN_HEAVY.map((path, index) => [resolve(this.ctx.config.root, path), index]));
    const keyed = await Promise.all(files.map(async (spec) => ({ spec, key: await this.keyOf(spec, listed) })));
    keyed.sort((a, b) => compareKeys(a.key, b.key) || compareText(a.spec.moduleId, b.spec.moduleId));
    return keyed.map(({ spec }) => spec);
  }

  private async keyOf(spec: TestSpecification, listed: ReadonlyMap<string, number>): Promise<SortKey> {
    const { groupOrder } = spec.project.config.sequence;
    const cached = this.ctx.cache.getTestSpecificationResult(spec);
    const rank = listed.get(spec.moduleId);
    if (!cached && rank !== undefined) return [groupOrder, 0, rank, 0];
    if (cached) return [groupOrder, 1, cached.failed ? 0 : 1, -cached.duration];
    return [groupOrder, 2, -(await sizeOf(spec.moduleId)), 0];
  }
}

function compareKeys(a: SortKey, b: SortKey): number {
  for (let field = 0; field < a.length; field++) {
    const difference = a[field]! - b[field]!;
    if (difference !== 0) return difference;
  }
  return 0;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size;
  } catch {
    return 0;
  }
}

export default defineConfig({
  test: {
    projects: process.env.SOMNIO_INTEGRATION === '1' ? [...unitProjects, ...integrationProjects] : unitProjects,
    sequence: { sequencer: LongestFirstSequencer },
  },
});
