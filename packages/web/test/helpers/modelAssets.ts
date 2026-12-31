import type { ModelRegistry } from '@somnio/core';
import type { ModelAssets } from '@/scene/modelAssets';
import { TEST_REGISTRY } from '../../../core/test/support/worldFixture.ts';

/** A registry of `count` props alone, `prop0` and on, by the stems of their files, `Prop0` and on. */
export function propsToStream(count: number): { stems: string[]; registry: ModelRegistry } {
  const stems = Array.from({ length: count }, (_, index) => `Prop${index}`);
  const objectModels = stems.map((stem) => ({ ...TEST_REGISTRY.objectModels[0]!, id: stem.toLowerCase(), model: { stem, expectedClips: [] } }));
  return { stems, registry: { ...TEST_REGISTRY, characterModels: [], objectModels } };
}

/** Model assets that load nothing and measure nothing, with `overrides` in place of what a test draws. */
export function stubModelAssets(overrides: Partial<ModelAssets> = {}): ModelAssets {
  return {
    prewarm: async () => {},
    stream: () => {},
    order: () => {},
    awaits: () => false,
    awaitsFile: () => false,
    streaming: false,
    parse: () => 0,
    character: () => undefined,
    hand: () => undefined,
    ground: () => undefined,
    trophy: () => undefined,
    coin: () => undefined,
    object: () => undefined,
    carryGaits: () => undefined,
    movement: () => undefined,
    wear: () => Promise.resolve(undefined),
    retry: () => {},
    clipsFor: () => [],
    prototypeMeshes: () => undefined,
    ...overrides,
  };
}
