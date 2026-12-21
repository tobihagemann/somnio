import type { HeldTalent, TalentId } from '../../src/talents.ts';

/** The talents a dreamer holds, by talent. */
export function talents(held: Partial<Record<TalentId, number>>): HeldTalent[] {
  return Object.entries(held).map(([talentId, rank]) => ({ talentId, rank }));
}
