import { seededSequence, seededShuffle } from '@somnio/core';
import { DANCE_PHRASES } from './animation';

type DancePhrase = (typeof DANCE_PHRASES)[number];

/**
 * The order a body dances its phrases in, drawn one at a time. Every phrase comes once, in a shuffle
 * of all of them, before any comes again. No phrase comes twice in a row: a shuffle that would open
 * on the phrase just danced opens on another, chosen by the same sequence. The same seed draws the
 * same order on every machine.
 */
export function phraseBag(seed: number): () => DancePhrase {
  const random = seededSequence(seed);
  let bag: DancePhrase[] = [];
  let last: DancePhrase | undefined;
  return () => {
    if (bag.length === 0) {
      bag = seededShuffle(DANCE_PHRASES, random);
      if (bag[0] === last) {
        const other = 1 + Math.floor(random() * (bag.length - 1));
        [bag[0], bag[other]] = [bag[other]!, bag[0]!];
      }
    }
    last = bag.shift()!;
    return last;
  };
}
