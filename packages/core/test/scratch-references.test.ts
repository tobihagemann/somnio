import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

/** The bullet in `AGENTS.md` that states the rule, which has to name the folder. */
const THE_RULE = /^AGENTS\.md:\d+:- \*\*No `[.]turbo\/` references\*\*/;

/** The patterns write the folder's dot as `[.]`, so that this file does not match itself. */
it('names no path under the scratch folder git ignores in any tracked file', () => {
  const found = execFileSync('git', ['grep', '-nE', '(^|[^a-z])[.]turbo/', '--', ':/', ':(top,exclude).gitignore'], { cwd: REPO_ROOT, encoding: 'utf8' })
    .trim()
    .split('\n');
  // The rule's own bullet shows that the search finds what it looks for.
  expect(found.filter((line) => THE_RULE.test(line))).toHaveLength(1);
  expect(
    found.filter((line) => !THE_RULE.test(line)),
    'git ignores that folder, so the path leads nowhere for anyone else: state the rule itself, or move what is referred to into a tracked path such as Docs/',
  ).toEqual([]);
});
