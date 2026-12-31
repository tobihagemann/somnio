import type { SceneSoundSink } from '@/scene/worldScene';

/** A sound sink that hears nothing but what `overrides` listens for. */
export function silentSink(overrides: Partial<SceneSoundSink> = {}): SceneSoundSink {
  return {
    footsteps: { models: [], contacts: {}, grounds: {}, bodies: {}, silent: [] },
    movements: {},
    prewarm: () => {},
    handled: () => undefined,
    sound: () => undefined,
    chamberChanged: () => {},
    fireworkLit: () => {},
    coinsThrown: () => {},
    standing: () => {},
    dragged: () => {},
    audible: () => true,
    silenceSpace: () => {},
    ...overrides,
  };
}
