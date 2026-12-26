import { describe, expect, it } from 'vitest';
import { footDown } from '@/audio/footsteps';

describe('footDown', () => {
  it('answers the contact a clip ran past, round its end too, and none where it passed none', () => {
    const contacts = [0, 0.4, 0.98];
    expect(footDown(contacts, undefined, 0.38, 0.42)).toBe(1);
    expect(footDown(contacts, undefined, 0.42, 0.44)).toBeUndefined();
    expect(footDown(contacts, undefined, 0.99, 0.01)).toBe(0);
    expect(footDown(contacts, undefined, 0.4, 0.4)).toBeUndefined();
  });

  it('answers the foot that bears most of the several a slow frame ran past', () => {
    expect(footDown([0.271, 0.362, 0.521], [-10, -6, -10], 0.26, 0.38)).toBe(1);
    expect(footDown([0.021, 0.863], [-10, -6], 0.86, 0.03)).toBe(1);
  });
});
