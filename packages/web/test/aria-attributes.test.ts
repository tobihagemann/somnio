import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { expect, it } from 'vitest';
import { WEB_ROOT } from './helpers/paths';
import { sourceFiles } from './helpers/sourceFiles';

/** `toggleAttribute` writes an empty value, which WAI-ARIA reads as the state not being set. */
it('never sets an aria state with toggleAttribute', () => {
  const files = sourceFiles(/\.ts$/);
  expect(files.length).toBeGreaterThan(100);
  const toggled = files.flatMap((path) => {
    const text = readFileSync(path, 'utf8');
    return [...text.matchAll(/\btoggleAttribute\(\s*['"`]aria-/g)].map(
      (match) => `${relative(WEB_ROOT, path)}:${text.slice(0, match.index).split('\n').length}`,
    );
  });
  expect(
    toggled,
    "set the state with setAttribute('aria-hidden', 'true') and removeAttribute('aria-hidden'), and assert getAttribute(...) === 'true' in its test",
  ).toEqual([]);
});
