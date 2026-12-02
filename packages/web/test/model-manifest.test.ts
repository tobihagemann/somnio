import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers/paths';

/**
 * `Scripts/model-manifest.mjs`, which writes the models directory's `manifest.json` that the client
 * asks for each model under. No `npm test` sees the pack, so these run the script over a synthetic
 * models directory.
 */

function shortHash(contents: string): string {
  return createHash('sha256').update(contents).digest('hex').slice(0, 12);
}

describe('model-manifest', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'somnio-model-manifest-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it('maps each .glb file to the first 12 hex characters of its SHA-256, in stem order, a __proto__ stem included', () => {
    writeFileSync(join(directory, 'stool.glb'), 'stool bytes');
    writeFileSync(join(directory, '__proto__.glb'), 'proto bytes');
    writeFileSync(join(directory, '.hidden.glb'), 'hidden bytes');
    writeFileSync(join(directory, 'notes.txt'), 'notes');
    mkdirSync(join(directory, 'nested.glb'));

    const result = spawnSync(process.execPath, [resolve(REPO_ROOT, 'Scripts/model-manifest.mjs'), directory], { encoding: 'utf8' });

    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(Object.entries(JSON.parse(readFileSync(join(directory, 'manifest.json'), 'utf8')) as Record<string, string>)).toEqual([
      ['__proto__', shortHash('proto bytes')],
      ['stool', shortHash('stool bytes')],
    ]);
  });
});
