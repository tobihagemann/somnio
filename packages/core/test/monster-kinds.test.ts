import { describe, expect, it } from 'vitest';
import { BOSS_KIND_IDS, BOSS_MOVES, bossLines, bossMoves, byDreamers, monsterKind, nightmareHealth } from '../src/monsterKinds.ts';
import type { BossKindId, BossMoves } from '../src/monsterKinds.ts';

describe("a boss's health", () => {
  it('reads a table by dreamers from one, the first for none and the last for more than it lists', () => {
    const { healthByDreamers } = BOSS_MOVES['hive-queen'];
    expect([0, 1, 2, 5, 6, 40].map((dreamers) => byDreamers(healthByDreamers, dreamers))).toEqual([1500, 1500, 2100, 4300, 4300, 4300]);
  });

  /** A rotation boss spawns with its kind's health, so a fight begun by one dreamer finds it whole. */
  it("spawns a rotation boss with its health for one dreamer, its kind's", () => {
    const rotations = BOSS_KIND_IDS.flatMap((kind): [BossKindId, number][] => {
      const moves = bossMoves(kind)!;
      return moves.schedule === 'rotation' ? [[kind, moves.healthByDreamers[0]!]] : [];
    });
    expect(rotations).toEqual([
      ['hive-queen', 1500],
      ['ver', 6500],
    ]);
    for (const [kind, health] of rotations) expect(nightmareHealth(monsterKind(kind), 'boss')).toBe(health);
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
      necromancer: [
        'Who walks among my dead? Stay, then. The graves have room for all of you.',
        'Hear my dead wail! Let the dream forget your names!',
        'No grave holds me. The dream frays, and I rise again.',
      ],
    });
  });
});
