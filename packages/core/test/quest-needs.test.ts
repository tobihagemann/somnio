import { describe, expect, it, vi } from 'vitest';
import { NO_PROGRESSION } from '../src/progression.ts';
import { NO_QUESTS, mayAccept, shareOutcomeFor } from '../src/quests.ts';
import type { QuestId, QuestLog } from '../src/quests.ts';
import { NOBODY } from './support/questReader.ts';

/**
 * Two quests whose needs no committed quest has yet: one needing two quests turned in, and a
 * people's quest needing its people and its story's last quest.
 */
const BOTH = 'needs-both' as QuestId;
const LUMINA = 'lumina-story' as QuestId;

vi.mock('../data/quests.json', async (importOriginal) => {
  const committed = (await importOriginal<{ default: Record<string, object> }>()).default;
  const asked = {
    giver: 'npc:EdariaShop/mercus',
    turnIn: 'npc:EdariaShop/mercus',
    objectives: [{ kind: 'driveOff', count: 1, labelKey: 'Drive off a nightmare.' }],
  };
  return {
    default: {
      ...committed,
      'needs-both': { ...asked, labelKey: 'Both', needs: { quests: ['restless-graves', 'cracked-skulls'] } },
      'lumina-story': { ...asked, labelKey: 'Lumina', needs: { people: 'lumina', quest: 'restless-graves' } },
    },
  };
});

const turnedIn = (...done: QuestId[]): QuestLog => ({ active: [], done, bounties: [] });

describe('the needs of a quest', () => {
  it('are met only once every quest it needs is turned in', () => {
    expect([
      mayAccept(BOTH, NO_QUESTS, NOBODY),
      mayAccept(BOTH, turnedIn('restless-graves'), NOBODY),
      mayAccept(BOTH, turnedIn('restless-graves', 'cracked-skulls'), NOBODY),
    ]).toEqual([false, false, true]);
  });

  it('are met only by a dreamer of the people it needs, once its quest is turned in, the people joining the role on the reader', () => {
    const lumina = { ...NO_PROGRESSION, people: 'lumina' as const };
    const vigil = { ...NO_PROGRESSION, people: 'vigils' as const };
    expect([
      mayAccept(LUMINA, NO_QUESTS, lumina),
      mayAccept(LUMINA, turnedIn('restless-graves'), vigil),
      mayAccept(LUMINA, turnedIn('restless-graves'), NOBODY),
      mayAccept(LUMINA, turnedIn('restless-graves'), lumina),
    ]).toEqual([false, false, false, true]);
    expect([
      shareOutcomeFor({ questId: LUMINA }, turnedIn('restless-graves'), vigil),
      shareOutcomeFor({ questId: LUMINA }, turnedIn('restless-graves'), lumina),
    ]).toEqual(['cannotYet', undefined]);
  });
});
