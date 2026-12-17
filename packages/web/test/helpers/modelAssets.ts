import type { ModelAssets } from '@/scene/modelAssets';

/** Model assets that load nothing and measure nothing, with `overrides` in place of what a test draws. */
export function stubModelAssets(overrides: Partial<ModelAssets> = {}): ModelAssets {
  return {
    prewarm: async () => {},
    character: () => undefined,
    hand: () => undefined,
    ground: () => undefined,
    trophy: () => undefined,
    object: () => undefined,
    wear: () => Promise.resolve(undefined),
    retryWear: () => {},
    clipsFor: () => [],
    prototypeMeshes: () => undefined,
    ...overrides,
  };
}
