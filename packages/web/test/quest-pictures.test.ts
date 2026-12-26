import { BOUNTY_KINDS, QUESTS, QUEST_IDS, bountyIdOf, bountyQuest, quest } from '@somnio/core';
import type { Bounty, BountyKindId, QuestId } from '@somnio/core';
import { describe, expect, it } from 'vitest';
import type { QuestOwnMarker } from '@/scene/questMarkers';
import { NIGHTMARE_PICTURES, PERSON_PICTURES, PLACE_PICTURES, THING_PICTURES, TROPHY_PICTURES, questMark, questPicture } from '@/ui/questPictures';

describe('the picture a quest is shown with', () => {
  const shown = (questId: QuestId) => questPicture(questId, quest(questId));

  it('is, for one without, the mark its carrier wears, gray for one not done yet', () => {
    const drawn = (marker: QuestOwnMarker) => {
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
    const driven: Bounty = { ...bounty, objective: 'driveOff' };
    expect(questPicture(bountyIdOf(bounty), bountyQuest(bounty))).toEqual({ frame: 'square', url: '/assets/UI/Trophies/skeleton-warrior.png' });
    expect(questPicture(bountyIdOf(driven), bountyQuest(driven))).toEqual({ frame: 'ring', url: '/assets/UI/Nightmares/skeleton-warrior.png' });
  });

  it('is of the first objective that has one', () => {
    expect(shown('the-swollen-comb')).toEqual({ frame: 'ring', url: '/assets/UI/Nightmares/field-bee.png' });
    // Mercus, before the board, the masters, and the tower.
    expect(shown('newcomer-errand')).toEqual({ frame: 'ring', url: '/assets/UI/Persons/mercus.png' });
    const placeFirst = { ...quest('into-the-bloom'), objectives: [...quest('the-hay-that-hums').objectives, ...quest('into-the-bloom').objectives] };
    expect(questPicture('into-the-bloom', placeFirst)).toEqual({ frame: 'square', url: '/assets/UI/Trophies/plume-warden.png' });
  });

  it("is a named nightmare's kind, and the kind to lead", () => {
    expect(shown('the-loudest-cricket')).toEqual({ frame: 'ring', url: '/assets/UI/Nightmares/scythe-cricket.png' });
    expect(shown('show-it-your-back')).toEqual({ frame: 'ring', url: '/assets/UI/Nightmares/dust-rhino.png' });
  });

  it('is the thing to handle, and what marks the place to reach or stay at', () => {
    expect(shown('open-the-sluices')).toEqual({ frame: 'square', url: '/assets/UI/Things/sluices.png' });
    expect(shown('the-hay-that-hums')).toEqual({ frame: 'square', url: '/assets/UI/Places/the-hay-that-hums.png' });
    expect(shown('rest-at-noon')).toEqual({ frame: 'square', url: '/assets/UI/Places/rest-at-noon.png' });
  });

  it('is the person to find, never whoever gives the quest and has something taken along', () => {
    expect(shown('east-of-the-gate')).toEqual({ frame: 'ring', url: '/assets/UI/Persons/verna.png' });
    expect(quest('bread-before-dark').objectives[0]).toMatchObject({ kind: 'visit', carrier: quest('bread-before-dark').giver });
    expect(shown('bread-before-dark')).toEqual({ frame: 'ring', url: '/assets/UI/Persons/venator.png' });
  });

  it('is what is to be done where a quest names no one and nothing: the blow, the shield where a fall undoes it, and the mend', () => {
    expect([shown('fighter-trial'), shown('follow-through-task'), shown('drawing-back-task')]).toEqual([
      { frame: 'square', url: '/assets/UI/Abilities/attack.png' },
      { frame: 'square', url: '/assets/UI/Abilities/brace.png' },
      { frame: 'square', url: '/assets/UI/Abilities/mend.png' },
    ]);
  });

  it('is there for every kind a bounty or a committed quest names', () => {
    const bountyKinds = Object.keys(BOUNTY_KINDS) as BountyKindId[];
    const objectives = QUEST_IDS.flatMap((questId) => QUESTS[questId].objectives);
    const gathered = objectives.flatMap((objective) => (objective.kind === 'collect' ? [objective.monsterKind] : []));
    const drivenOff = objectives.flatMap((objective) => (objective.kind === 'driveOff' && objective.monsterKind !== undefined ? [objective.monsterKind] : []));
    expect([...bountyKinds, ...gathered].filter((kind) => TROPHY_PICTURES[kind] === undefined)).toEqual([]);
    expect([...bountyKinds, ...drivenOff].filter((kind) => NIGHTMARE_PICTURES[kind] === undefined)).toEqual([]);
  });

  it('is there for every committed quest', () => {
    expect(QUEST_IDS.filter((questId) => shown(questId) === undefined)).toEqual([]);
  });

  it('is of nothing that no quest asks for', () => {
    const objectives = QUEST_IDS.flatMap((questId) => quest(questId).objectives.map((objective) => ({ objective, giver: quest(questId).giver })));
    const things = objectives.flatMap(({ objective }) => (objective.kind === 'handle' ? [objective.things] : []));
    const persons = objectives.flatMap(({ objective, giver }) =>
      objective.kind === 'visit' && objective.carrier.startsWith('npc:') && objective.carrier !== giver ? [objective.carrier] : [],
    );
    const places = QUEST_IDS.filter((questId) => quest(questId).objectives.every(({ kind }) => kind === 'reach' || kind === 'stay'));
    expect(Object.keys(THING_PICTURES).toSorted()).toEqual([...new Set(things)].toSorted());
    expect(Object.keys(PERSON_PICTURES).toSorted()).toEqual([...new Set(persons)].toSorted());
    expect(Object.keys(PLACE_PICTURES).toSorted()).toEqual(places.toSorted());
  });
});
