import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { WEB_ROOT } from './paths';

/** Every file under `src` whose name matches, by its absolute path. */
export function sourceFiles(name: RegExp): string[] {
  const root = resolve(WEB_ROOT, 'src');
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => name.test(path))
    .map((path) => resolve(root, path));
}
