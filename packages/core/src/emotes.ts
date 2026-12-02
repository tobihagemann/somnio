import type { Emote, Pose } from '@somnio/protocol';

/** The pose each emote sets the body in; a wave and a cheer play once, standing. */
export const EMOTE_POSES: Readonly<Record<Emote, Pose | undefined>> = {
  wave: undefined,
  cheer: undefined,
  sit: 'sitting',
  lie: 'lying',
  pushups: 'pushups',
  situps: 'situps',
};
