import { describe, expect, it } from 'vitest';
import { hashString } from '@somnio/core';
import { DANCE_PHRASES } from '@/scene/animation';
import { phraseBag } from '@/scene/dancePhrases';

/** Seeds as the scene takes them, from entity ids of every shape, and a run of plain numbers. */
const SEEDS = [
  ...['', 'self', 'peer', 'mira', 'npc:libus', '0192f4c3-7a1b-7c2d-9e3f-4a5b6c7d8e9f'].map(hashString),
  ...Array.from({ length: 1000 }, (_, index) => hashString(`dreamer-${index}`)),
  ...Array.from({ length: 1000 }, (_, index) => index),
];

/** The first `count` phrases a bag of `seed` draws. */
function drawn(seed: number, count: number): string[] {
  const draw = phraseBag(seed);
  return Array.from({ length: count }, () => draw());
}

describe('phraseBag', () => {
  it('draws every phrase once before any comes again, for every seed', () => {
    for (const seed of SEEDS) {
      const phrases = drawn(seed, 40);
      for (let start = 0; start < phrases.length; start += DANCE_PHRASES.length) {
        expect([...phrases.slice(start, start + DANCE_PHRASES.length)].sort(), `seed ${seed}`).toEqual([...DANCE_PHRASES]);
      }
    }
  });

  it('never draws the same phrase twice in a row, across a refill included', () => {
    for (const seed of SEEDS) {
      const phrases = drawn(seed, 40);
      phrases.forEach((phrase, index) => expect(phrase === phrases[index - 1], `seed ${seed}, draw ${index}`).toBe(false));
    }
  });

  it('draws the same order for the same seed', () => {
    for (const seed of SEEDS) expect(drawn(seed, 40)).toEqual(drawn(seed, 40));
  });

  it('opens on each phrase about as often', () => {
    const openings = new Map<string, number>();
    for (const seed of SEEDS) {
      const phrases = drawn(seed, 40);
      for (let start = 0; start < phrases.length; start += DANCE_PHRASES.length) openings.set(phrases[start]!, (openings.get(phrases[start]!) ?? 0) + 1);
    }
    const all = SEEDS.length * 10;
    for (const phrase of DANCE_PHRASES) expect(openings.get(phrase)! / all, phrase).toBeGreaterThan(0.22);
  });
});
