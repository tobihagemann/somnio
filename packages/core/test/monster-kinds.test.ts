import { describe, expect, it } from 'vitest';
import { BOSS_KIND_IDS, BOSS_MOVES, bossHarm, bossHealth, bossLines, bossParty, byDreamers, monsterKind } from '../src/monsterKinds.ts';
import type { BossMoves } from '../src/monsterKinds.ts';

describe("a boss's party", () => {
  it('counts each dreamer of its level or above as one, one below it by a fifth less for each level, and never less than one in all', () => {
    expect([12, 13, 30].map((level) => bossParty(12, [12, level]))).toEqual([2, 2, 2]);
    expect([11, 10, 9, 8, 7, 1].map((level) => bossParty(12, [12, level]))).toEqual([1.8, 1.6, 1.4, 1.2, 1, 1]);
    expect([[], [1], [9, 9], [12]].map((levels) => bossParty(12, levels))).toEqual([1, 1, 1, 1]);
  });

  it.each(BOSS_KIND_IDS)('adds the same health to %s for every dreamer after the first, up to any number', (kindId) => {
    const kind = monsterKind(kindId);
    const { perDreamer } = BOSS_MOVES[kindId];
    const healths = [1, 2, 3, 19, 20].map((party) => bossHealth(kind, perDreamer, party));
    expect(healths[0]).toBe(kind.health);
    const share = healths[1]! - healths[0]!;
    expect(share).toBeGreaterThan(0);
    expect([healths[2]! - healths[1]!, healths[4]! - healths[3]!].every((more) => Math.abs(more - share) <= 1)).toBe(true);
  });

  it('adds to its harm up to four dreamers, and no more after', () => {
    expect([1, 1.5, 2, 4, 5, 20].map((party) => bossHarm(0.5, party))).toEqual([1, 1.25, 1.5, 2.5, 2.5, 2.5]);
  });

  it('reads a table from one, a part of a dreamer left out, and the last for more than it lists', () => {
    expect([1, 1.8, 2, 3, 40].map((party) => byDreamers(['one', 'two', 'more'], party))).toEqual(['one', 'one', 'two', 'more', 'more']);
  });
});

describe("a rotation boss's beats", () => {
  /** The server does a `call` beat by the boss's `call`, and a `fling` by its `buds`. */
  it('name a call only for a boss with a call, and a fling only for one with buds', () => {
    for (const kind of BOSS_KIND_IDS) {
      const moves: BossMoves = BOSS_MOVES[kind];
      if (moves.schedule !== 'rotation') continue;
      const acts = moves.beats.map((beat) => beat.act);
      expect([acts.includes('call'), acts.includes('fling')], kind).toEqual([moves.call !== undefined, moves.buds !== undefined]);
    }
  });
});

describe("a boss's lines", () => {
  /** Each is keyed in the dialog catalog, which a core test holds every line `bossLines` gives to, so a line it left out would go untranslated unnoticed. */
  it('lists every line each boss says: as its fight begins, on each beat or move, on entering a phase, and as it is driven off', () => {
    expect(Object.fromEntries(BOSS_KIND_IDS.map((kind) => [kind, bossLines(BOSS_MOVES[kind])]))).toEqual({
      'hive-queen': [
        'More mouths at my comb? Then you will feed it.',
        'Daughters, wake. Your queen hungers.',
        'Hold still. One sting, and you sleep.',
        'Down, all of you. Feel the hive breathe.',
        'You cut my comb. Now every cell wakes.',
        'The comb outlives its queen. Next spring, another.',
      ],
      ver: [
        'Is it spring? Still? I woke so long ago, and nothing will stop waking.',
        'Take them. Every bud wants to wake.',
        'Breathe it in. Breathe until you sleep.',
        'Come close. The bloom is gentlest at its heart.',
        'Quiet now... I remember the thaw. The first green. Let me rest.',
      ],
      sunmane: [
        'You brought me no sun. Then I will take what light you have.',
        'Run, little one. Give me something to chase.',
        'Hear what the dark hears.',
        'Even the rock kneels to me.',
        'It is dim in here... Domitor? Is it evening?',
      ],
      aestas: [
        'Stay. The day is not over. I will not let it be over.',
        'It left me once. Watch how it comes home.',
        'Do not trust the quiet water.',
        'Look up. There is no evening here.',
        'Oh... the shadows are long. How cool it is. Let it set.',
      ],
      necromancer: [
        'Who walks among my dead? Stay, then. The graves have room for all of you.',
        'Hear my dead wail! Let the dream forget your names!',
        'No grave holds me. The dream frays, and I rise again.',
      ],
    });
  });
});
