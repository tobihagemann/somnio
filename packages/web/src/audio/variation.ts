import type { SoundVariation } from '@somnio/core';

const PITCH_SEMITONES = 1;
const LEVEL_DB = 1.5;

/** One of a cue's takes, each equally likely, but never `last` while it has another. */
export function pickTake(clips: readonly string[], last: string | undefined, random: () => number): string {
  const takes = clips.length > 1 ? clips.filter((clipId) => clipId !== last) : clips;
  return takes[Math.min(Math.floor(random() * takes.length), takes.length - 1)]!;
}

/** How one play of a cue's take varies: its playback rate, and dB off its level. */
export function variation(vary: SoundVariation, random: () => number): { rate: number; db: number } {
  const spread = (): number => random() * 2 - 1;
  switch (vary) {
    case 'pitch':
      return { rate: 2 ** ((spread() * PITCH_SEMITONES) / 12), db: spread() * LEVEL_DB };
    case 'level':
      return { rate: 1, db: spread() * LEVEL_DB };
    case 'none':
      return { rate: 1, db: 0 };
  }
}
