import { describe, expect, it, vi } from 'vitest';
import { entry } from '../src/scene/weakEntry';

describe('entry', () => {
  it('makes what a key holds once, an undefined one included', () => {
    const map = new WeakMap<object, string | undefined>();
    const key = {};
    const make = vi.fn((): string | undefined => undefined);

    expect(entry(map, key, make)).toBeUndefined();
    expect(entry(map, key, make)).toBeUndefined();
    expect(make).toHaveBeenCalledTimes(1);
  });

  it('keeps one made value per key', () => {
    const map = new WeakMap<object, string[]>();
    const first = {};
    const second = {};

    const made = entry(map, first, () => []);
    expect(entry(map, first, () => ['other'])).toBe(made);
    expect(entry(map, second, () => ['other'])).toEqual(['other']);
  });
});
