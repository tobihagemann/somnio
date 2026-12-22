import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers/paths';

/**
 * `Scripts/audio-hashes.mjs`, which writes each rendition's hash into the pack's `audio.json`, for
 * the client to ask for it under. No `npm test` sees the pack, so this runs the script over a
 * synthetic one.
 */

function shortHash(contents: string): string {
  return createHash('sha256').update(contents).digest('hex').slice(0, 12);
}

describe('audio-hashes', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'somnio-audio-hashes-'));
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  it("adds the first 12 hex characters of each rendition's SHA-256, and keeps everything else the manifest says", () => {
    const manifest = {
      version: 1,
      clips: {
        swing: {
          kind: 'sfx',
          renditions: [
            { file: 'swing.webm', codec: 'opus', gain: -0.2 },
            { file: 'swing.mp3', codec: 'mp3', gain: 0 },
          ],
          impact: 1_200,
        },
      },
    };
    writeFileSync(join(directory, 'audio.json'), JSON.stringify(manifest));
    writeFileSync(join(directory, 'swing.webm'), 'opus bytes');
    writeFileSync(join(directory, 'swing.mp3'), 'mp3 bytes');

    const result = spawnSync(process.execPath, [resolve(REPO_ROOT, 'Scripts/audio-hashes.mjs'), directory], { encoding: 'utf8' });

    expect({ status: result.status, stdout: result.stdout, stderr: result.stderr }).toEqual({ status: 0, stdout: '', stderr: '' });
    const [opus, mp3] = manifest.clips.swing.renditions;
    expect(JSON.parse(readFileSync(join(directory, 'audio.json'), 'utf8'))).toEqual({
      version: 1,
      clips: {
        swing: {
          ...manifest.clips.swing,
          renditions: [
            { ...opus, hash: shortHash('opus bytes') },
            { ...mp3, hash: shortHash('mp3 bytes') },
          ],
        },
      },
    });
  });
});
