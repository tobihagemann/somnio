import { describe, expect, it } from 'vitest';
import { QUEST_IDS, SOMNIO_CONSTANTS, graphemeCount, isBossKindId, isQuestId, quest } from '@somnio/core';
import type { QuestId } from '@somnio/core';
import { CATALOG_LOCALES, catalogViolations, questStory, readCatalog } from '@/i18n';
import storiesJSON from '@/i18n/stories.json' with { type: 'json' };

const TELLINGS = ['story', 'closing'] as const;

/** The quests whose closing words round off the story of a whole land, and so have more room. */
const GREAT_ENDINGS: readonly QuestId[] = [
  'what-the-well-breathes',
  'let-them-land',
  'somebody-to-keep-watch',
  'the-queen-in-the-comb',
  'the-third-pillow',
  'the-empty-chair',
  'somebody-rings-back',
  'the-chieftain',
  'the-green-mayor',
  'it-opens-once',
  'soothing-ver',
  'into-the-crypt',
  'a-home-for-the-queenless',
  'do-not-lie-down',
  'the-matriarch',
  'bread-before-dark',
  'the-lion-who-ate-the-sun',
  'water-for-the-road',
  'the-oldest-crocodile',
  'the-first-to-lie-down',
  'disks-for-the-door',
  'the-crew-comes-home',
  'soothing-aestas',
];

/** The most graphemes a text may have, the dreamer's name counted as in a line of dialog. */
const LIMITS = { story: 330, bossStory: 570, closing: 200, greatEnding: 280 };
const COUNTED_NAME = 'x'.repeat(SOMNIO_CONSTANTS.npcDialogNameGraphemes);

function asksForBoss(questId: QuestId): boolean {
  return quest(questId).objectives.some(
    (objective) => 'monsterKind' in objective && objective.monsterKind !== undefined && isBossKindId(objective.monsterKind),
  );
}

function limitOf(questId: QuestId, which: (typeof TELLINGS)[number]): number {
  if (which === 'story') {
    return asksForBoss(questId) ? LIMITS.bossStory : LIMITS.story;
  }
  return GREAT_ENDINGS.includes(questId) ? LIMITS.greatEnding : LIMITS.closing;
}

/** The committed texts as a catalog, each pair of languages keyed by its quest and which of the two it is. */
const TEXTS = Object.fromEntries(
  Object.entries(storiesJSON).flatMap(([questId, tellings]) => Object.entries(tellings).map(([which, text]) => [`${questId} ${which}`, text] as const)),
);

/** What `questStory` tells of each quest, in both languages. */
const TOLD = QUEST_IDS.flatMap((questId) =>
  TELLINGS.flatMap((which) =>
    CATALOG_LOCALES.map((locale) => ({ questId, which, label: `${questId} ${which} ${locale}`, text: questStory(questId, which, locale, COUNTED_NAME) })),
  ),
);

describe('questStory', () => {
  it('has a story and closing words in both languages for every quest, with ASCII ellipses', () => {
    const keys = QUEST_IDS.flatMap((questId) => TELLINGS.map((which) => `${questId} ${which}`));
    expect(catalogViolations(readCatalog(TEXTS), keys)).toEqual([]);
  });

  it('holds no text for an id no quest has', () => {
    expect(Object.keys(storiesJSON).filter((id) => !isQuestId(id))).toEqual([]);
  });

  it("keeps each text within its limit, a boss's story and a great ending longer than another", () => {
    const over = TOLD.flatMap(({ questId, which, label, text }) => {
      const graphemes = graphemeCount(text);
      return graphemes > limitOf(questId, which) ? [`${label}: ${graphemes}`] : [];
    });
    expect(over).toEqual([]);
  });

  it('parts each text into three paragraphs at most', () => {
    expect(TOLD.filter(({ text }) => text.split('\n\n').length > 3).map(({ label }) => label)).toEqual([]);
  });

  it('names the dreamer as often in German as in English', () => {
    const names = (text: string): number => text.split('$name').length - 1;
    expect(Object.keys(TEXTS).filter((key) => names(TEXTS[key]!.en) !== names(TEXTS[key]!.de))).toEqual([]);
  });

  it('writes the name wherever a text asks for it', () => {
    const closing = 'Hush. Hear that? Nothing. What a lovely sound. Take an apple, Mira. This one has only one hole in it.';
    expect(questStory('crows-in-the-rows', 'closing', 'en', 'Mira')).toBe(closing);
  });
});
