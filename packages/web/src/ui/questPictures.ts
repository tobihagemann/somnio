import { isQuestId, namedElite, quest } from '@somnio/core';
import type { MonsterKindId, QuestId, QuestObjective, QuestOrBountyId, QuestTerms } from '@somnio/core';
import { QUEST_MARKER_PICTURES } from '@/scene/questMarkers';
import type { QuestOwnMarker } from '@/scene/questMarkers';
import { ABILITY_PICTURES, SLOT_ONE_PICTURES } from './abilityPictures';
import { element, picture } from './dom';

/**
 * The pictures a quest is shown with, from the asset pack's `UI/`, where `Scripts/bundle-web-assets.sh`
 * names each one. `Trophies/` has one for each kind a bounty or a committed quest has a dreamer gather
 * from, and `Nightmares/` one for each kind to drive off or lead, a named one as its kind. `Things/` has
 * one for each group of things to handle, and `Persons/` one for each person to visit, by carrier id.
 * `Places/` has one for what marks the place, by the quest, for each quest that only has a dreamer reach
 * or stay at one.
 */
export const TROPHY_PICTURES: Partial<Record<MonsterKindId, string>> = {
  aestas: '/assets/UI/Trophies/aestas.png',
  'bloom-mantis': '/assets/UI/Trophies/bloom-mantis.png',
  'bloom-thrall': '/assets/UI/Trophies/bloom-thrall.png',
  'blossom-stag': '/assets/UI/Trophies/blossom-stag.png',
  boar: '/assets/UI/Trophies/boar.png',
  bogey: '/assets/UI/Trophies/bogey.png',
  'briar-fox': '/assets/UI/Trophies/briar-fox.png',
  'bronze-sentinel': '/assets/UI/Trophies/bronze-sentinel.png',
  'bud-shaman': '/assets/UI/Trophies/bud-shaman.png',
  'chaff-rat': '/assets/UI/Trophies/chaff-rat.png',
  'comb-drone': '/assets/UI/Trophies/comb-drone.png',
  'den-lioness': '/assets/UI/Trophies/den-lioness.png',
  'drowned-cantor': '/assets/UI/Trophies/drowned-cantor.png',
  'drowned-deckhand': '/assets/UI/Trophies/drowned-deckhand.png',
  'dusk-chafer': '/assets/UI/Trophies/dusk-chafer.png',
  'dust-devil': '/assets/UI/Trophies/dust-devil.png',
  'dust-rhino': '/assets/UI/Trophies/dust-rhino.png',
  'field-bee': '/assets/UI/Trophies/field-bee.png',
  ghost: '/assets/UI/Trophies/ghost.png',
  'grass-hyena': '/assets/UI/Trophies/grass-hyena.png',
  'hive-guard': '/assets/UI/Trophies/hive-guard.png',
  'hive-queen': '/assets/UI/Trophies/hive-queen.png',
  'horned-viper': '/assets/UI/Trophies/horned-viper.png',
  'lantern-moth': '/assets/UI/Trophies/lantern-moth.png',
  'meadow-hare': '/assets/UI/Trophies/meadow-hare.png',
  'melt-newt': '/assets/UI/Trophies/melt-newt.png',
  mirage: '/assets/UI/Trophies/mirage.png',
  'moon-scorpion': '/assets/UI/Trophies/moon-scorpion.png',
  'moss-troll': '/assets/UI/Trophies/moss-troll.png',
  'mud-toad': '/assets/UI/Trophies/mud-toad.png',
  necromancer: '/assets/UI/Trophies/necromancer.png',
  'nettle-sprite': '/assets/UI/Trophies/nettle-sprite.png',
  'noon-witch': '/assets/UI/Trophies/noon-witch.png',
  'orchard-crow': '/assets/UI/Trophies/orchard-crow.png',
  'petal-wisp': '/assets/UI/Trophies/petal-wisp.png',
  'plume-warden': '/assets/UI/Trophies/plume-warden.png',
  'poppy-sleeper': '/assets/UI/Trophies/poppy-sleeper.png',
  'pride-guard': '/assets/UI/Trophies/pride-guard.png',
  'reed-crocodile': '/assets/UI/Trophies/reed-crocodile.png',
  'reef-crab': '/assets/UI/Trophies/reef-crab.png',
  'salt-husk': '/assets/UI/Trophies/salt-husk.png',
  'scythe-cricket': '/assets/UI/Trophies/scythe-cricket.png',
  'skeleton-minion': '/assets/UI/Trophies/skeleton-minion.png',
  'skeleton-warrior': '/assets/UI/Trophies/skeleton-warrior.png',
  'strangler-vine': '/assets/UI/Trophies/strangler-vine.png',
  'sun-scarab': '/assets/UI/Trophies/sun-scarab.png',
  sunmane: '/assets/UI/Trophies/sunmane.png',
  'surf-stallion': '/assets/UI/Trophies/surf-stallion.png',
  'swarm-scout': '/assets/UI/Trophies/swarm-scout.png',
  'thorn-warden': '/assets/UI/Trophies/thorn-warden.png',
  'troll-raider': '/assets/UI/Trophies/troll-raider.png',
  ver: '/assets/UI/Trophies/ver.png',
  'waste-vulture': '/assets/UI/Trophies/waste-vulture.png',
  'wax-golem': '/assets/UI/Trophies/wax-golem.png',
  werewolf: '/assets/UI/Trophies/werewolf.png',
  wolf: '/assets/UI/Trophies/wolf.png',
  wrecker: '/assets/UI/Trophies/wrecker.png',
};

export const NIGHTMARE_PICTURES: Partial<Record<MonsterKindId, string>> = {
  aestas: '/assets/UI/Nightmares/aestas.png',
  'bloom-mantis': '/assets/UI/Nightmares/bloom-mantis.png',
  'bloom-thrall': '/assets/UI/Nightmares/bloom-thrall.png',
  'blossom-stag': '/assets/UI/Nightmares/blossom-stag.png',
  boar: '/assets/UI/Nightmares/boar.png',
  bogey: '/assets/UI/Nightmares/bogey.png',
  'briar-fox': '/assets/UI/Nightmares/briar-fox.png',
  'bronze-sentinel': '/assets/UI/Nightmares/bronze-sentinel.png',
  'brood-egg': '/assets/UI/Nightmares/brood-egg.png',
  'bud-shaman': '/assets/UI/Nightmares/bud-shaman.png',
  'chaff-rat': '/assets/UI/Nightmares/chaff-rat.png',
  'comb-drone': '/assets/UI/Nightmares/comb-drone.png',
  'den-lioness': '/assets/UI/Nightmares/den-lioness.png',
  'drowned-cantor': '/assets/UI/Nightmares/drowned-cantor.png',
  'drowned-deckhand': '/assets/UI/Nightmares/drowned-deckhand.png',
  'dusk-chafer': '/assets/UI/Nightmares/dusk-chafer.png',
  'dust-devil': '/assets/UI/Nightmares/dust-devil.png',
  'dust-rhino': '/assets/UI/Nightmares/dust-rhino.png',
  'field-bee': '/assets/UI/Nightmares/field-bee.png',
  ghost: '/assets/UI/Nightmares/ghost.png',
  'grass-hyena': '/assets/UI/Nightmares/grass-hyena.png',
  'hive-guard': '/assets/UI/Nightmares/hive-guard.png',
  'hive-queen': '/assets/UI/Nightmares/hive-queen.png',
  'horned-viper': '/assets/UI/Nightmares/horned-viper.png',
  'lantern-moth': '/assets/UI/Nightmares/lantern-moth.png',
  'meadow-hare': '/assets/UI/Nightmares/meadow-hare.png',
  'melt-newt': '/assets/UI/Nightmares/melt-newt.png',
  mirage: '/assets/UI/Nightmares/mirage.png',
  'moon-scorpion': '/assets/UI/Nightmares/moon-scorpion.png',
  'moss-troll': '/assets/UI/Nightmares/moss-troll.png',
  'mud-toad': '/assets/UI/Nightmares/mud-toad.png',
  necromancer: '/assets/UI/Nightmares/necromancer.png',
  'nettle-sprite': '/assets/UI/Nightmares/nettle-sprite.png',
  'newt-egg': '/assets/UI/Nightmares/newt-egg.png',
  'noon-witch': '/assets/UI/Nightmares/noon-witch.png',
  'orchard-crow': '/assets/UI/Nightmares/orchard-crow.png',
  'petal-wisp': '/assets/UI/Nightmares/petal-wisp.png',
  'plume-warden': '/assets/UI/Nightmares/plume-warden.png',
  'poppy-sleeper': '/assets/UI/Nightmares/poppy-sleeper.png',
  'pride-guard': '/assets/UI/Nightmares/pride-guard.png',
  'reed-crocodile': '/assets/UI/Nightmares/reed-crocodile.png',
  'reef-crab': '/assets/UI/Nightmares/reef-crab.png',
  'salt-husk': '/assets/UI/Nightmares/salt-husk.png',
  'scythe-cricket': '/assets/UI/Nightmares/scythe-cricket.png',
  'skeleton-minion': '/assets/UI/Nightmares/skeleton-minion.png',
  'skeleton-warrior': '/assets/UI/Nightmares/skeleton-warrior.png',
  'strangler-vine': '/assets/UI/Nightmares/strangler-vine.png',
  'sun-scarab': '/assets/UI/Nightmares/sun-scarab.png',
  sunmane: '/assets/UI/Nightmares/sunmane.png',
  'surf-stallion': '/assets/UI/Nightmares/surf-stallion.png',
  'swarm-scout': '/assets/UI/Nightmares/swarm-scout.png',
  'thorn-warden': '/assets/UI/Nightmares/thorn-warden.png',
  'troll-raider': '/assets/UI/Nightmares/troll-raider.png',
  ver: '/assets/UI/Nightmares/ver.png',
  'waste-vulture': '/assets/UI/Nightmares/waste-vulture.png',
  'wax-golem': '/assets/UI/Nightmares/wax-golem.png',
  werewolf: '/assets/UI/Nightmares/werewolf.png',
  wolf: '/assets/UI/Nightmares/wolf.png',
  wrecker: '/assets/UI/Nightmares/wrecker.png',
};

export const THING_PICTURES: Readonly<Record<string, string>> = {
  'bee-baths': '/assets/UI/Things/bee-baths.png',
  'blooming-shoots': '/assets/UI/Things/blooming-shoots.png',
  'blown-ribbons': '/assets/UI/Things/blown-ribbons.png',
  'blown-saplings': '/assets/UI/Things/blown-saplings.png',
  'bone-heaps': '/assets/UI/Things/bone-heaps.png',
  'buried-wells': '/assets/UI/Things/buried-wells.png',
  'date-palms': '/assets/UI/Things/date-palms.png',
  'fallen-sheaves': '/assets/UI/Things/fallen-sheaves.png',
  'false-lanterns': '/assets/UI/Things/false-lanterns.png',
  'ferry-bell': '/assets/UI/Things/ferry-bell.png',
  'ferry-ice': '/assets/UI/Things/ferry-ice.png',
  'first-things': '/assets/UI/Things/first-things.png',
  'frozen-shirts': '/assets/UI/Things/frozen-shirts.png',
  'full-cups': '/assets/UI/Things/full-cups.png',
  'great-bud': '/assets/UI/Things/great-bud.png',
  'house-signs': '/assets/UI/Things/house-signs.png',
  'lost-bales': '/assets/UI/Things/lost-bales.png',
  'nave-lamps': '/assets/UI/Things/nave-lamps.png',
  'old-hives': '/assets/UI/Things/old-hives.png',
  'old-lamps': '/assets/UI/Things/old-lamps.png',
  'petal-heaps': '/assets/UI/Things/petal-heaps.png',
  'ribbon-pole': '/assets/UI/Things/ribbon-pole.png',
  'rush-mats': '/assets/UI/Things/rush-mats.png',
  'salt-graves': '/assets/UI/Things/salt-graves.png',
  'sand-glass': '/assets/UI/Things/sand-glass.png',
  'sea-chests': '/assets/UI/Things/sea-chests.png',
  sluices: '/assets/UI/Things/sluices.png',
  'smudge-pots': '/assets/UI/Things/smudge-pots.png',
  'spare-pillow': '/assets/UI/Things/spare-pillow.png',
  'stolen-spoons': '/assets/UI/Things/stolen-spoons.png',
  'street-lamps': '/assets/UI/Things/street-lamps.png',
  'sun-mirrors': '/assets/UI/Things/sun-mirrors.png',
  'tall-poppies': '/assets/UI/Things/tall-poppies.png',
  'thorn-branches': '/assets/UI/Things/thorn-branches.png',
  'tide-stakes': '/assets/UI/Things/tide-stakes.png',
  'town-pages': '/assets/UI/Things/town-pages.png',
  'troll-kettles': '/assets/UI/Things/troll-kettles.png',
  'wake-bells': '/assets/UI/Things/wake-bells.png',
  'warm-wax': '/assets/UI/Things/warm-wax.png',
  'wax-pipes': '/assets/UI/Things/wax-pipes.png',
  waymarks: '/assets/UI/Things/waymarks.png',
  'wolf-traps': '/assets/UI/Things/wolf-traps.png',
  'wooden-bear': '/assets/UI/Things/wooden-bear.png',
};

export const PERSON_PICTURES: Readonly<Record<string, string>> = {
  'npc:AestasHeart/litora': '/assets/UI/Persons/litora.png',
  'npc:BeeFields/mellita': '/assets/UI/Persons/mellita.png',
  'npc:BlossomMeadow/verna': '/assets/UI/Persons/verna.png',
  'npc:EdariaFighterHall/pugnax': '/assets/UI/Persons/pugnax.png',
  'npc:EdariaHealerHall/sana': '/assets/UI/Persons/sana.png',
  'npc:EdariaInn/quieta': '/assets/UI/Persons/quieta.png',
  'npc:EdariaShop/mercus': '/assets/UI/Persons/mercus.png',
  'npc:EdariaSquare/nuntius': '/assets/UI/Persons/nuntius.png',
  'npc:EdariaSquare/unda': '/assets/UI/Persons/unda.png',
  'npc:Hive/lentus': '/assets/UI/Persons/lentus.png',
  'npc:Oasis/fontana': '/assets/UI/Persons/fontana.png',
  'npc:Orchards/pomaria': '/assets/UI/Persons/pomaria.png',
  'npc:OvergrownRuin/vetus': '/assets/UI/Persons/vetus.png',
  'npc:PirateShore/nauta': '/assets/UI/Persons/nauta.png',
  'npc:PoppyMeadow/flammea': '/assets/UI/Persons/flammea.png',
  'npc:Savanna/venator': '/assets/UI/Persons/venator.png',
  'npc:VersHeart/custos': '/assets/UI/Persons/custos.png',
  'npc:Wastes/salinus': '/assets/UI/Persons/salinus.png',
};

export const PLACE_PICTURES: Partial<Record<QuestId, string>> = {
  'barefoot-past-the-pride': '/assets/UI/Places/barefoot-past-the-pride.png',
  'do-not-lie-down': '/assets/UI/Places/do-not-lie-down.png',
  'follow-no-water': '/assets/UI/Places/follow-no-water.png',
  'from-well-to-well': '/assets/UI/Places/from-well-to-well.png',
  'half-remembered': '/assets/UI/Places/half-remembered.png',
  'healer-trial': '/assets/UI/Places/healer-trial.png',
  'let-them-land': '/assets/UI/Places/let-them-land.png',
  'mystic-trial': '/assets/UI/Places/mystic-trial.png',
  'rest-at-noon': '/assets/UI/Places/rest-at-noon.png',
  'shade-by-shade': '/assets/UI/Places/shade-by-shade.png',
  'somebody-to-keep-watch': '/assets/UI/Places/somebody-to-keep-watch.png',
  'still-as-the-tree': '/assets/UI/Places/still-as-the-tree.png',
  'supper-for-four': '/assets/UI/Places/supper-for-four.png',
  'tell-the-bees': '/assets/UI/Places/tell-the-bees.png',
  'the-empty-chair': '/assets/UI/Places/the-empty-chair.png',
  'the-hay-that-hums': '/assets/UI/Places/the-hay-that-hums.png',
  'the-one-who-sleeps': '/assets/UI/Places/the-one-who-sleeps.png',
  'the-watch-goes-round': '/assets/UI/Places/the-watch-goes-round.png',
  'three-cold-hearths': '/assets/UI/Places/three-cold-hearths.png',
  'until-it-fades': '/assets/UI/Places/until-it-fades.png',
  'what-the-well-breathes': '/assets/UI/Places/what-the-well-breathes.png',
  'what-winter-forgot': '/assets/UI/Places/what-winter-forgot.png',
  'where-the-boots-stop': '/assets/UI/Places/where-the-boots-stop.png',
  'where-the-petals-go': '/assets/UI/Places/where-the-petals-go.png',
  'where-the-water-was': '/assets/UI/Places/where-the-water-was.png',
  'yesterdays-path': '/assets/UI/Places/yesterdays-path.png',
};

/**
 * What a quest is shown as: a thing in a square frame, be it a trophy, something to handle, a place, or
 * what is to be done, or in a ring someone, a nightmare or a person.
 */
export interface QuestPicture {
  frame: 'square' | 'ring';
  url: string;
}

/**
 * The picture of what a quest is about: of its first objective that has one, whatever is done toward it,
 * so a quest keeps its picture from the offer to the turn-in. Any quest may ask for something there is no
 * picture of, and then has none.
 */
export function questPicture(questId: QuestOrBountyId, terms: QuestTerms): QuestPicture | undefined {
  for (const objective of terms.objectives) {
    const found = objectivePicture(objective, questId, terms);
    if (found !== undefined) return found;
  }
  return undefined;
}

function objectivePicture(objective: QuestObjective, questId: QuestOrBountyId, { withoutFalling }: QuestTerms): QuestPicture | undefined {
  switch (objective.kind) {
    case 'collect':
      return framed('square', TROPHY_PICTURES[objective.monsterKind]);
    case 'driveOff':
    case 'lead': {
      const kind = objectiveKind(objective);
      if (kind !== undefined) return framed('ring', NIGHTMARE_PICTURES[kind]);
      // Any nightmare at all is the blow it takes, or, where a fall undoes it, the shield that keeps a dreamer standing.
      return framed('square', withoutFalling === true ? ABILITY_PICTURES.brace : SLOT_ONE_PICTURES.attack);
    }
    case 'visit':
      // To take something from whoever gives the quest, or bring it back, does not say whom it is about.
      return isQuestId(questId) && objective.carrier === quest(questId).giver ? undefined : framed('ring', PERSON_PICTURES[objective.carrier]);
    case 'mend':
      return framed('square', SLOT_ONE_PICTURES.mend);
    case 'handle':
      return framed('square', THING_PICTURES[objective.things]);
    case 'reach':
    case 'stay':
      return isQuestId(questId) ? framed('square', PLACE_PICTURES[questId]) : undefined;
  }
}

function framed(frame: QuestPicture['frame'], url: string | undefined): QuestPicture | undefined {
  return url === undefined ? undefined : { frame, url };
}

/** The kind of nightmare an objective names, a named one's by its name, or none for any at all. */
function objectiveKind(objective: Extract<QuestObjective, { kind: 'driveOff' | 'lead' }>): MonsterKindId | undefined {
  return objective.kind === 'driveOff' && objective.named !== undefined ? namedElite(objective.named).kind : objective.monsterKind;
}

/** The mark a carrier wears for a quest, at the end of the quest's line in its panel: a gold ! for one offered, a gold ? for one done, and a gray ? for one not done yet. */
export function questMark(marker: QuestOwnMarker): HTMLElement {
  const { url, colorless } = QUEST_MARKER_PICTURES[marker];
  const mark = picture(url);
  mark.classList.add('quest-mark');
  mark.classList.toggle('quest-mark--colorless', colorless);
  return mark;
}

/** A quest's picture (`questPicture`) in its frame, as an element, or nothing for a quest without one. */
export function questPlate(questId: QuestOrBountyId, terms: QuestTerms): HTMLElement[] {
  const found = questPicture(questId, terms);
  return found === undefined ? [] : [element('div', { className: `quest-picture quest-picture--${found.frame}`, children: [picture(found.url)] })];
}
