import { describe, expect, it } from 'vitest';
import { laidArea } from '../src/charge.ts';
import { BOSS_MOVES, TELEGRAPHS, laneAt, telegraphCovers } from '../src/monsterKinds.ts';
import { beachSpot, dryLanes, floodedLanes, tideAt, waveFront, waveReaches, waveSeconds } from '../src/tide.ts';

const { beach } = BOSS_MOVES.aestas.tide;
/** A beach whose north-west corner lies at (100, 50). */
const SPOT = beachSpot(beach, { x: 100, z: 50, width: 20, depth: 16 });
const { metersPerSecond } = TELEGRAPHS.wave.rolls;

describe('a beach', () => {
  it('lies in lanes round the spot its boss rests on, from its north end into the sea', () => {
    expect(SPOT).toEqual({ x: 110, z: 52 });
    expect([100.1, 103.9, 104.1, 110, 119.9].map((x) => laneAt(beach, SPOT, { x, z: 60 }))).toEqual([0, 0, 1, 2, 4]);
    for (const outside of [
      { x: 99.9, z: 60 },
      { x: 120.1, z: 60 },
      { x: 110, z: 49.9 },
      { x: 110, z: 75.1 },
    ])
      expect(laneAt(beach, SPOT, outside)).toBeUndefined();
    // In the sea, past the tide line.
    expect(laneAt(beach, SPOT, { x: 110, z: 67 })).toBe(2);
  });

  it('is struck in the lanes a cast names alone', () => {
    const cast = { ...SPOT, heading: 0, lanes: [1, 4] };
    expect([102, 106, 110, 114, 118].map((x) => telegraphCovers(TELEGRAPHS.wave.area, cast, { x, z: 60 }))).toEqual([false, true, false, false, true]);
    expect(laidArea('wave', 7)).toEqual({ ...beach, depth: 7 });
    expect(telegraphCovers(TELEGRAPHS.pull.area, { ...SPOT, heading: 0 }, { x: 106, z: 60 })).toBe(false);
  });
});

describe('a tide', () => {
  it('comes and goes at its pace, and stands where it was going once there', () => {
    expect([0, 1, 2, 9].map((seconds) => tideAt(16, 13, 1.5, seconds))).toEqual([16, 14.5, 13, 13]);
    expect([0, 2, 9].map((seconds) => tideAt(7, 16, 1.5, seconds))).toEqual([7, 10, 16]);
  });
});

describe('a wave', () => {
  /** Which steps of a wave rolling 16 m of sand, twenty a second, catch a dreamer whose place down the beach `at` gives by the seconds. */
  function caught(at: (seconds: number) => number): number[] {
    const steps: number[] = [];
    let before = Number.POSITIVE_INFINITY;
    for (let seconds = 0; seconds <= waveSeconds(16, metersPerSecond); seconds += 0.05) {
      const front = waveFront(16, metersPerSecond, seconds);
      if (waveReaches(front, before, at(seconds))) steps.push(seconds);
      before = front;
    }
    return steps;
  }

  it('catches a dreamer as its water reaches them, and one in the sea as it breaks', () => {
    expect(caught(() => 6)[0]).toBeCloseTo((16 - 6) / metersPerSecond, 1);
    expect(caught(() => 16.8)[0]).toBe(0);
    expect(caught(() => 0.2)[0]).toBeCloseTo((16 - 0.2) / metersPerSecond, 1);
  });

  it('spares one who steps in behind it', () => {
    const north = -10;
    expect(caught((seconds) => (seconds < 1 ? north : waveFront(16, metersPerSecond, seconds) + 1.2))).toEqual([]);
  });
});

describe('the lanes a wave leaves dry', () => {
  /** Every choice there is, by the rolls. */
  const choices = (standing: readonly number[], count: number): string[] => [
    ...new Set(Array.from({ length: 40 }, (_, index) => dryLanes(standing, count, () => index / 40).join())),
  ];

  it('are never the one a lone dreamer stands in, one of them within two lanes of them, and no two side by side', () => {
    for (let mine = 0; mine < beach.lanes; mine += 1) {
      const standing = Array.from({ length: beach.lanes }, (_, lane) => Number(lane === mine));
      for (const count of [1, 2]) {
        const drawn = choices(standing, count).map((dry) => dry.split(',').map(Number));
        expect(drawn.length).toBeGreaterThan(1);
        for (const dry of drawn) {
          expect(dry).toHaveLength(count);
          expect(dry).not.toContain(mine);
          expect(Math.min(...dry.map((lane) => Math.abs(lane - mine)))).toBeLessThanOrEqual(2);
          if (count === 2) expect(dry[1]! - dry[0]!).toBeGreaterThan(1);
        }
      }
    }
  });

  it('are not the one most of a party stand in, and leave none of the rest out of reach where they can', () => {
    expect(choices([1, 0, 0, 0, 3], 1)).toEqual(['2']);
    // Whichever is left dry, one of the two at the ends lies three lanes off.
    expect(choices([1, 0, 3, 0, 1], 1)).toEqual(['0', '1', '3', '4']);
    expect(choices([1, 0, 3, 0, 1], 2)).toEqual(['0,3', '0,4', '1,3', '1,4']);
  });

  it('leave the rest to be flooded', () => {
    expect(floodedLanes(beach, [1, 3])).toEqual([0, 2, 4]);
  });
});
