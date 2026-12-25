import { BOUNTY_KINDS, QUESTS, QUEST_IDS, bountyQuest, quest } from '@somnio/core';
import type { Bounty, BountyKindId, QuestMarker } from '@somnio/core';
import { describe, expect, it } from 'vitest';
import { NIGHTMARE_PICTURES, TROPHY_PICTURES, questMark, questPicture } from '@/ui/questPictures';

describe('the picture a quest is shown with', () => {
  it('is, beside a carrier with nothing to picture, the mark they wear, gray for one not done yet', () => {
    const drawn = (marker: QuestMarker) => {
      const mark = questMark(marker);
      return [mark.getAttribute('src'), mark.classList.contains('quest-mark--colorless')];
    };
    expect([drawn('offer'), drawn('turnIn'), drawn('inProgress')]).toEqual([
      ['/assets/UI/Kit/quest-offer.png', false],
      ['/assets/UI/Kit/quest-ready.png', false],
      ['/assets/UI/Kit/quest-ready.png', true],
    ]);
  });

  it("is a bounty's trophy to gather, or its nightmare to drive off", () => {
    const bounty: Bounty = { day: 3, land: 'Graveyard', monsterKind: 'skeleton-warrior', objective: 'collect', count: 2, reward: { coins: 60 } };
    expect(questPicture(bountyQuest(bounty))).toEqual({ shows: 'trophy', url: '/assets/UI/Trophies/skeleton-warrior.png' });
    expect(questPicture(bountyQuest({ ...bounty, objective: 'driveOff' }))).toEqual({ shows: 'nightmare', url: '/assets/UI/Nightmares/skeleton-warrior.png' });
  });

  it('is of the first objective that has one, past a visit before it', () => {
    const visitsFirst = { ...quest('into-the-bloom'), objectives: [...quest('a-word-to-the-orchards').objectives, ...quest('into-the-bloom').objectives] };
    expect(questPicture(visitsFirst)).toEqual({ shows: 'trophy', url: '/assets/UI/Trophies/plume-warden.png' });
    expect(questPicture(quest('the-swollen-comb'))).toEqual({ shows: 'nightmare', url: '/assets/UI/Nightmares/field-bee.png' });
  });

  it('is none for a quest with nothing to picture, a nightmare of any kind among it', () => {
    expect([quest('newcomer-errand'), quest('drawing-back-task'), quest('follow-through-task')].map(questPicture)).toEqual([undefined, undefined, undefined]);
  });

  it('is there for every kind a bounty or a committed quest names', () => {
    const bountyKinds = Object.keys(BOUNTY_KINDS) as BountyKindId[];
    const objectives = QUEST_IDS.flatMap((questId) => QUESTS[questId].objectives);
    const gathered = objectives.flatMap((objective) => (objective.kind === 'collect' ? [objective.monsterKind] : []));
    const drivenOff = objectives.flatMap((objective) => (objective.kind === 'driveOff' && objective.monsterKind !== undefined ? [objective.monsterKind] : []));
    expect([...bountyKinds, ...gathered].filter((kind) => TROPHY_PICTURES[kind] === undefined)).toEqual([]);
    expect([...bountyKinds, ...drivenOff].filter((kind) => NIGHTMARE_PICTURES[kind] === undefined)).toEqual([]);
  });
});
