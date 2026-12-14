import type { Emote, Pose } from '@somnio/protocol';

/** The pose each emote sets the body in. A gesture, an emote with none here, plays once, standing. */
export const EMOTE_POSES: Readonly<Record<Emote, Pose | undefined>> = {
  wave: undefined,
  cheer: undefined,
  bow: undefined,
  salute: undefined,
  point: undefined,
  laugh: 'laughing',
  cry: 'crying',
  dance: 'dancing',
  kneel: 'kneeling',
  sit: 'sitting',
  lie: 'lying',
  pushups: 'pushups',
  situps: 'situps',
};
