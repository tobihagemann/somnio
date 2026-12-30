import { dialogLine } from '@somnio/core';
import type { QuestId } from '@somnio/core';
import type { CatalogLocale } from '@somnio/core/catalog';
import storiesJSON from './stories.json' with { type: 'json' };

/** What a quest's giver tells: its `story` before it is taken, and the `closing` words as it is turned in. */
type QuestTelling = 'story' | 'closing';

const STORIES: Record<QuestId, Record<QuestTelling, Record<CatalogLocale, string>>> = storiesJSON;

/** What a quest's giver tells `dreamerName`, its paragraphs parted by a blank line. */
export function questStory(questId: QuestId, which: QuestTelling, locale: CatalogLocale, dreamerName: string): string {
  return dialogLine(STORIES[questId][which][locale], dreamerName);
}
