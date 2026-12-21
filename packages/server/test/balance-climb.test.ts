import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { climbHours } from '../scripts/balance/playTime.ts';
import type { SpringTime } from '../scripts/balance/playTime.ts';

/** A spring that ends at `level`, 40 s of the route a kill, and kills earning half of its experience. */
function springEndingAt(level: number): SpringTime {
  return {
    hours: 4,
    hoursPerRare: 1,
    hoursPerSetPiece: 1,
    coinsPerHour: { nightmares: 0, sales: 0, quests: 0, bounties: 0 },
    level,
    hoursPerLevel: 1,
    experiencePerHour: { nightmares: 300, quests: 200, bounties: 100 },
    secondsPerKill: 40,
  };
}

/** The hours of the levels from `first` to `last` taken whole: each asks 31 more than its level even kills, half of them fought, 40 s each. */
function wholeLevelsHours(first: number, last: number): number {
  let seconds = 0;
  for (let level = first; level <= last; level += 1) seconds += (31 + level) * 0.5 * 40;
  return seconds / 3600;
}

describe("the climb to winter's Heart", () => {
  it('takes the kills of each level that kills earn of it, at the route seconds a kill', () => {
    expect(climbHours(springEndingAt(7), 'summer')).toBeCloseTo(wholeLevelsHours(7, 12), 10);
    expect(climbHours(springEndingAt(7), 'winter')).toBeCloseTo(wholeLevelsHours(19, 24), 10);
  });

  it("counts what is left of the level spring ends part-way through, and from spring's end every season up to winter's", () => {
    const partWay = springEndingAt(6.5);
    expect(climbHours(partWay, 'winter', true)).toBeCloseTo(0.5 * wholeLevelsHours(6, 6) + wholeLevelsHours(7, 24), 10);
    expect(climbHours(springEndingAt(8.25), 'summer')).toBeCloseTo(0.75 * wholeLevelsHours(8, 8) + wholeLevelsHours(9, 12), 10);
  });
});

describe('the balance report', () => {
  // The report fights every row once with one seed, about 10 s alone and longer beside the rest of the suite.
  it('runs to its summary, the play time, the climb, and the bands printed', { timeout: 120_000 }, () => {
    const report = execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/balance/main.ts', import.meta.url)), '--seeds', '1'], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      // Below the test's own timeout, so a report that hangs is ended and fails the test rather than holding its worker.
      timeout: 100_000,
    });
    for (const heading of ['## Fights', '## Play time', "### The climb to winter's Heart, a projection", '## Bands', '## Summary'])
      expect(report, heading).toContain(`\n${heading}\n`);
  });
});
