import { quest, questExperience } from '@somnio/core';
import type { QuestId } from '@somnio/core';
import { wholeNumber } from '@/i18n';

/** What turning the quest in says it gives, in English. */
export function experienceOf(questId: QuestId): string {
  return `${wholeNumber(questExperience(quest(questId)))} experience`;
}
