import { describe, expect, it } from 'vitest';
import { BAND_CHECKS, BalanceMeasures, bandIssues, chainsFromTheStart } from '../scripts/balance/bands.ts';

/**
 * What the balance of dreamers on paths is held to, at the levels of the older lands. A file of its
 * own beside spring's, since its fights take a while and the two then run side by side.
 */

const MEASURES = new BalanceMeasures(chainsFromTheStart());

describe('the bands of dreamers on paths', () => {
  // A check reads whole chains of fights, a Shadecaller's against an elite each to the time limit.
  for (const { name, readings } of BAND_CHECKS.filter(({ onPaths }) => onPaths)) {
    it(`hold ${name}`, { timeout: 60_000 }, () => {
      expect(bandIssues(readings(MEASURES))).toEqual([]);
    });
  }
});
