import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPO_ROOT } from './helpers/paths';

/**
 * `Scripts/check-audio-pack.mjs`, the check that holds the private audio pack to the sound registry.
 * No `npm test` sees the pack, so these run the script over a synthetic one: a registry with one cue,
 * one place, and one flight besides the title, and a manifest whose renditions are empty files.
 */

const FRAMES = 96_000;

const REGISTRY = {
  cues: { swing: { clips: ['swing-1'], vary: 'pitch' } },
  title: 'title-theme',
  places: { town: { ambience: { day: 'town-day', night: 'town-night' }, music: { day: 'town-theme', night: 'town-nocturne' } } },
  flights: { 'field-bee': { hover: 'bee-hover', travel: 'bee-travel', stop: 0.25 } },
};

interface Rendition {
  file: string;
  codec: string;
  rate: number;
  channels: number;
  frames: number;
  gain: number;
}

interface Clip {
  kind: string;
  renditions: Rendition[];
  loop?: { start: number; end: number };
  impact?: number;
}

function clip(id: string, kind: string, extra: Partial<Clip> = {}): Clip {
  const renditions = [
    { file: `${id}.webm`, codec: 'opus', rate: 48_000, channels: 2, frames: FRAMES, gain: 0 },
    { file: `${id}.mp3`, codec: 'mp3', rate: 48_000, channels: 2, frames: FRAMES, gain: 0 },
  ];
  return { kind, renditions, ...extra };
}

/** A pack that passes: every bound clip of its binding's kind, both renditions, and loops in bounds, a track played once or looped whole, and a flight's loops equally long. */
function passingClips(): Record<string, Clip> {
  return {
    'swing-1': clip('swing-1', 'sfx', { impact: 1_200 }),
    'town-day': clip('town-day', 'ambience', { loop: { start: 4_800, end: FRAMES } }),
    'town-night': clip('town-night', 'ambience', { loop: { start: 0, end: FRAMES - 4_800 } }),
    'title-theme': clip('title-theme', 'music'),
    'town-theme': clip('town-theme', 'music'),
    'town-nocturne': clip('town-nocturne', 'music', { loop: { start: 0, end: FRAMES } }),
    'bee-hover': clip('bee-hover', 'ambience', { loop: { start: 0, end: FRAMES } }),
    'bee-travel': clip('bee-travel', 'ambience', { loop: { start: 0, end: FRAMES } }),
  };
}

describe('check-audio-pack', () => {
  let directory: string;
  let audioDir: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'somnio-audio-pack-'));
    audioDir = join(directory, 'Audio');
    mkdirSync(audioDir);
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /** Writes the registry, `audio.json`, and every rendition's file. */
  function writePack(clips: Record<string, Clip>): void {
    writeFileSync(join(directory, 'SoundRegistry.json'), JSON.stringify(REGISTRY));
    writeFileSync(join(audioDir, 'audio.json'), JSON.stringify({ version: 1, clips }));
    for (const entry of Object.values(clips)) {
      for (const rendition of entry.renditions) writeFileSync(join(audioDir, rendition.file), '');
    }
  }

  function check(): { status: number | null; stdout: string; errors: string[] } {
    const result = spawnSync(process.execPath, [resolve(REPO_ROOT, 'Scripts/check-audio-pack.mjs'), join(directory, 'SoundRegistry.json'), audioDir], {
      encoding: 'utf8',
    });
    return { status: result.status, stdout: result.stdout, errors: result.stderr.split('\n').filter((line) => line.length > 0) };
  }

  it('passes a pack that holds every bound clip, printing nothing', () => {
    writePack(passingClips());

    expect(check()).toEqual({ status: 0, stdout: '', errors: [] });
  });

  it('fails a rendition whose file is not in the pack', () => {
    writePack(passingClips());
    rmSync(join(audioDir, 'swing-1.mp3'));

    expect(check()).toEqual({
      status: 1,
      stdout: '',
      errors: ["ERROR: Web/Audio clip 'swing-1' (cues.swing) names mp3 file 'swing-1.mp3', which is not in the pack."],
    });
  });

  it('fails a clip without an opus rendition', () => {
    const clips = passingClips();
    clips['swing-1']!.renditions = clips['swing-1']!.renditions.filter((rendition) => rendition.codec !== 'opus');
    writePack(clips);

    expect(check()).toEqual({ status: 1, stdout: '', errors: ["ERROR: Web/Audio clip 'swing-1' (cues.swing) has no opus rendition."] });
  });

  it('fails a clip of another kind than its binding plays it as', () => {
    const clips = passingClips();
    clips['swing-1']!.kind = 'ambience';
    writePack(clips);

    expect(check()).toEqual({ status: 1, stdout: '', errors: ["ERROR: Web/Audio clip 'swing-1' (cues.swing) is a 'ambience' clip, bound as 'sfx'."] });
  });

  it('passes a travel loop as long as its hover loop in a longer recording, its renditions listed the other way round', () => {
    const clips = passingClips();
    const travel = clips['bee-travel']!;
    travel.loop = { start: 4_800, end: FRAMES + 4_800 };
    for (const rendition of travel.renditions) rendition.frames = FRAMES + 9_600;
    travel.renditions.reverse();
    writePack(clips);

    expect(check()).toEqual({ status: 0, stdout: '', errors: [] });
  });

  it('fails a flight loop the manifest holds as another kind, and a travel loop not as long as its hover loop in a recording as long', () => {
    const clips = passingClips();
    clips['bee-hover']!.kind = 'sfx';
    clips['bee-travel']!.loop = { start: 0, end: FRAMES - 1 };
    writePack(clips);

    expect(check()).toEqual({
      status: 1,
      stdout: '',
      errors: [
        "ERROR: Web/Audio clip 'bee-hover' (flights.field-bee.hover) is a 'sfx' clip, bound as 'ambience'.",
        "ERROR: Web/Audio clip 'bee-travel' (flights.field-bee.travel) loops 95999 frames, not as long as its hover loop 'bee-hover' (96000).",
      ],
    });
  });

  it('fails a title the manifest holds as another kind', () => {
    const clips = passingClips();
    clips['title-theme']!.kind = 'ambience';
    writePack(clips);

    expect(check()).toEqual({ status: 1, stdout: '', errors: ["ERROR: Web/Audio clip 'title-theme' (title) is a 'ambience' clip, bound as 'music'."] });
  });

  it('fails a bound clip the manifest lacks', () => {
    const clips = passingClips();
    delete clips['town-nocturne'];
    writePack(clips);

    expect(check()).toEqual({ status: 1, stdout: '', errors: ["ERROR: Web/Audio clip 'town-nocturne' (places.town.music.night) is not in audio.json."] });
  });

  it('fails an ambience loop that does not start before it ends', () => {
    const clips = passingClips();
    clips['town-day']!.loop = { start: 4_800, end: 4_800 };
    writePack(clips);

    expect(check()).toEqual({
      status: 1,
      stdout: '',
      errors: [
        "ERROR: Web/Audio clip 'town-day' (places.town.ambience.day) opus rendition loops 4800..4800, not within 0..96000.",
        "ERROR: Web/Audio clip 'town-day' (places.town.ambience.day) mp3 rendition loops 4800..4800, not within 0..96000.",
      ],
    });
  });

  it('fails an ambience loop that ends past the clip', () => {
    const clips = passingClips();
    clips['town-night']!.loop = { start: 0, end: FRAMES + 1 };
    writePack(clips);

    expect(check()).toEqual({
      status: 1,
      stdout: '',
      errors: [
        "ERROR: Web/Audio clip 'town-night' (places.town.ambience.night) opus rendition loops 0..96001, not within 0..96000.",
        "ERROR: Web/Audio clip 'town-night' (places.town.ambience.night) mp3 rendition loops 0..96001, not within 0..96000.",
      ],
    });
  });

  it('fails a music loop that is not its whole file, though an ambience bed could loop so', () => {
    const clips = passingClips();
    clips['town-theme']!.loop = { start: 4_800, end: FRAMES };
    writePack(clips);

    expect(check()).toEqual({
      status: 1,
      stdout: '',
      errors: [
        "ERROR: Web/Audio clip 'town-theme' (places.town.music.day) opus rendition loops 4800..96000, not its whole file 0..96000.",
        "ERROR: Web/Audio clip 'town-theme' (places.town.music.day) mp3 rendition loops 4800..96000, not its whole file 0..96000.",
      ],
    });
  });
});
