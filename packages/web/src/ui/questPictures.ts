import type { MonsterKindId, QuestMarker, QuestObjective, QuestTerms } from '@somnio/core';
import { QUEST_MARKER_PICTURES } from '@/scene/questMarkers';
import { element, picture } from './dom';

/**
 * The pictures a quest is shown with, from the asset pack's `UI/Trophies/`, `UI/Nightmares/`, and
 * `UI/Givers/`, where `Scripts/bundle-web-assets.sh` names each one: a trophy for each kind a bounty or a
 * committed quest has a dreamer gather from, a nightmare for each one has them drive off, and whoever
 * gives a quest that has neither, by carrier id.
 */
export const TROPHY_PICTURES: Partial<Record<MonsterKindId, string>> = {
  'bloom-mantis': '/assets/UI/Trophies/bloom-mantis.png',
  'bloom-thrall': '/assets/UI/Trophies/bloom-thrall.png',
  'blossom-stag': '/assets/UI/Trophies/blossom-stag.png',
  boar: '/assets/UI/Trophies/boar.png',
  bogey: '/assets/UI/Trophies/bogey.png',
  'bud-shaman': '/assets/UI/Trophies/bud-shaman.png',
  'comb-drone': '/assets/UI/Trophies/comb-drone.png',
  'field-bee': '/assets/UI/Trophies/field-bee.png',
  ghost: '/assets/UI/Trophies/ghost.png',
  'hive-guard': '/assets/UI/Trophies/hive-guard.png',
  'lantern-moth': '/assets/UI/Trophies/lantern-moth.png',
  'meadow-hare': '/assets/UI/Trophies/meadow-hare.png',
  'melt-newt': '/assets/UI/Trophies/melt-newt.png',
  'moss-troll': '/assets/UI/Trophies/moss-troll.png',
  'mud-toad': '/assets/UI/Trophies/mud-toad.png',
  'nettle-sprite': '/assets/UI/Trophies/nettle-sprite.png',
  'orchard-crow': '/assets/UI/Trophies/orchard-crow.png',
  'petal-wisp': '/assets/UI/Trophies/petal-wisp.png',
  'plume-warden': '/assets/UI/Trophies/plume-warden.png',
  'skeleton-minion': '/assets/UI/Trophies/skeleton-minion.png',
  'skeleton-warrior': '/assets/UI/Trophies/skeleton-warrior.png',
  'strangler-vine': '/assets/UI/Trophies/strangler-vine.png',
  'thorn-warden': '/assets/UI/Trophies/thorn-warden.png',
  'troll-raider': '/assets/UI/Trophies/troll-raider.png',
  'wax-golem': '/assets/UI/Trophies/wax-golem.png',
  werewolf: '/assets/UI/Trophies/werewolf.png',
  wolf: '/assets/UI/Trophies/wolf.png',
};

export const NIGHTMARE_PICTURES: Partial<Record<MonsterKindId, string>> = {
  'bloom-mantis': '/assets/UI/Nightmares/bloom-mantis.png',
  'bloom-thrall': '/assets/UI/Nightmares/bloom-thrall.png',
  'blossom-stag': '/assets/UI/Nightmares/blossom-stag.png',
  boar: '/assets/UI/Nightmares/boar.png',
  bogey: '/assets/UI/Nightmares/bogey.png',
  'bud-shaman': '/assets/UI/Nightmares/bud-shaman.png',
  'comb-drone': '/assets/UI/Nightmares/comb-drone.png',
  'field-bee': '/assets/UI/Nightmares/field-bee.png',
  ghost: '/assets/UI/Nightmares/ghost.png',
  'hive-guard': '/assets/UI/Nightmares/hive-guard.png',
  'hive-queen': '/assets/UI/Nightmares/hive-queen.png',
  'lantern-moth': '/assets/UI/Nightmares/lantern-moth.png',
  'meadow-hare': '/assets/UI/Nightmares/meadow-hare.png',
  'melt-newt': '/assets/UI/Nightmares/melt-newt.png',
  'moss-troll': '/assets/UI/Nightmares/moss-troll.png',
  'mud-toad': '/assets/UI/Nightmares/mud-toad.png',
  necromancer: '/assets/UI/Nightmares/necromancer.png',
  'nettle-sprite': '/assets/UI/Nightmares/nettle-sprite.png',
  'orchard-crow': '/assets/UI/Nightmares/orchard-crow.png',
  'petal-wisp': '/assets/UI/Nightmares/petal-wisp.png',
  'plume-warden': '/assets/UI/Nightmares/plume-warden.png',
  'skeleton-minion': '/assets/UI/Nightmares/skeleton-minion.png',
  'skeleton-warrior': '/assets/UI/Nightmares/skeleton-warrior.png',
  'strangler-vine': '/assets/UI/Nightmares/strangler-vine.png',
  'thorn-warden': '/assets/UI/Nightmares/thorn-warden.png',
  'troll-raider': '/assets/UI/Nightmares/troll-raider.png',
  ver: '/assets/UI/Nightmares/ver.png',
  'wax-golem': '/assets/UI/Nightmares/wax-golem.png',
  werewolf: '/assets/UI/Nightmares/werewolf.png',
  wolf: '/assets/UI/Nightmares/wolf.png',
};

export const GIVER_PICTURES: Readonly<Record<string, string>> = {
  'npc:BlossomMeadow/verna': '/assets/UI/Givers/verna.png',
  'npc:EdariaFighterHall/pugnax': '/assets/UI/Givers/pugnax.png',
  'npc:EdariaHealerHall/sana': '/assets/UI/Givers/sana.png',
  'npc:EdariaLibrary/libus': '/assets/UI/Givers/libus.png',
  'npc:EdariaMysticTower/tacita': '/assets/UI/Givers/tacita.png',
  'npc:Orchards/pomaria': '/assets/UI/Givers/pomaria.png',
};

/** What a quest is shown as: a trophy to gather, on a square plate, or a nightmare to drive off or whoever gives it, in a ring. */
export interface QuestPicture {
  shows: 'trophy' | 'nightmare' | 'giver';
  url: string;
}

/**
 * The picture of the first objective that has one, whatever is done toward it, so a quest keeps its
 * picture from the offer to the turn-in. One with nothing to picture, as a hand-off, shows `giver`, a
 * carrier id, if one is passed and has a picture. Otherwise it has none.
 */
export function questPicture({ objectives }: QuestTerms, giver?: string): QuestPicture | undefined {
  for (const objective of objectives) {
    const found = objectivePicture(objective);
    if (found !== undefined) return found;
  }
  const url = giver === undefined ? undefined : GIVER_PICTURES[giver];
  return url === undefined ? undefined : { shows: 'giver', url };
}

function objectivePicture(objective: QuestObjective): QuestPicture | undefined {
  switch (objective.kind) {
    case 'collect': {
      const url = TROPHY_PICTURES[objective.monsterKind];
      return url === undefined ? undefined : { shows: 'trophy', url };
    }
    case 'driveOff': {
      const url = objective.monsterKind === undefined ? undefined : NIGHTMARE_PICTURES[objective.monsterKind];
      return url === undefined ? undefined : { shows: 'nightmare', url };
    }
    case 'visit':
    case 'reach':
    case 'mend':
      return undefined;
  }
}

/** The mark a carrier wears for a quest, beside one with nothing to picture: a gold ! for one offered, a gold ? for one done, and a gray ? for one not done yet. */
export function questMark(marker: QuestMarker): HTMLElement {
  const { url, colorless } = QUEST_MARKER_PICTURES[marker];
  const mark = picture(url);
  mark.classList.add('quest-mark');
  mark.classList.toggle('quest-mark--colorless', colorless);
  return mark;
}

/** A quest's picture (`questPicture`) on its plate or in its ring, as an element, or nothing for a quest without one. */
export function questPlate(terms: QuestTerms, giver?: string): HTMLElement[] {
  const found = questPicture(terms, giver);
  return found === undefined ? [] : [element('div', { className: `quest-picture quest-picture--${found.shows}`, children: [picture(found.url)] })];
}
