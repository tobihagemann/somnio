import { describe } from 'vitest';
import { BAND_CHECKS, BalanceMeasures, chainsFromTheStart } from '../scripts/balance/bands.ts';
import { registerBandChecks } from './support/balanceChecks.ts';

/**
 * What the balance of dreamers on paths is held to, at the levels of the older lands. A file of its
 * own beside the other balance files, since its fights take a while and the files then run side by
 * side.
 */

const MEASURES = new BalanceMeasures(chainsFromTheStart());

describe('the bands of dreamers on paths', () => {
  registerBandChecks(
    BAND_CHECKS.filter(({ onPaths }) => onPaths),
    MEASURES,
  );
});
