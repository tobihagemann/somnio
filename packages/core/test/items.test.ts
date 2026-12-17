import { ROLES } from '@somnio/protocol';
import { describe, expect, it, vi } from 'vitest';
import { coreCatalog, catalogViolations, lookupIn } from '../src/catalog.ts';
import { AFFIXES } from '../src/affixes.ts';
import { BASE_ITEMS, baseItem, isBaseItemId, itemLabelKey, newItemId, commonInstance } from '../src/items.ts';
import { TEACHINGS, roleLabelKey } from '../src/lucidity.ts';
import { ELITE_TRAITS, ELITE_TRAIT_IDS, MONSTER_KINDS, nightmarePointedAtKey, nightmareTargetKey } from '../src/monsterKinds.ts';
import type { MonsterKind, MonsterKindId } from '../src/monsterKinds.ts';
import { PEOPLES, peopleLabelKey } from '../src/people.ts';
import { BOUNTY_KINDS, BOUNTY_KINDS_FOR_ONE, BOUNTY_LABEL_KEY, isBountyKindId } from '../src/bounties.ts';
import { QUESTS, TROPHIES, trophyLabelKey } from '../src/quests.ts';
import { SET_BONUSES, SET_TITLE_KEYS } from '../src/sets.ts';

const CORE_KEYS = [
  '%@ of Haste',
  '%@ of Mending',
  '%@ of Might',
  '%@ of Poise',
  '%@ of Reverie',
  '%@ of Steadiness',
  '%@ of Stillness',
  '%@ of Vigor',
  '%@ of Warding',
  '%@ of the Bulwark',
  "A Newcomer's Errand",
  'A Word for Verna',
  'A Word to the Orchards',
  'Antler Tine',
  'Balance Recovery',
  'Bark-Grip Gloves',
  'Bear Claw',
  'Bee Sting',
  'Beech Leaf',
  'Bind',
  'Bind also Weakens its nightmare.',
  'Bloom Mantis',
  'Bloom Thrall',
  'Blossom Antler Tip',
  'Blossom Stag',
  'Boar',
  "Boar's Tusk",
  'Bogey',
  "Bogey's Knot",
  'Bone Dagger',
  'Bounty: %@',
  'Brace',
  'Brace lasts 2 s longer.',
  'Brush Pants',
  'Buckler',
  'Bud Pendant',
  'Bud Shaman',
  'Bud Shoulders',
  'Burial Hauberk',
  'Calm',
  'Candle Gloves',
  'Challenge',
  'Chamomile',
  'Chapel Boots',
  'Chapel Pants',
  'Chapel Shoulders',
  'Chapel Stole',
  'Cleave',
  'Cleave strikes each nightmare a fifth harder.',
  'Climbing Boots',
  'Comb Drone',
  'Comb by Comb',
  'Compass Rose',
  'Courier Shoulders',
  'Courier Straw Hat',
  'Courier Tunic',
  'Cracked Skull',
  'Cracked Skulls',
  'Crow Feather',
  'Crows in the Rows',
  'Crypt Chausses',
  'Crypt Gauntlets',
  'Crypt Grille',
  'Crypt Pauldrons',
  'Crypt Sabatons',
  'Cudgel',
  'Dagger',
  'Daisy',
  'Deck Boots',
  'Deep Mend',
  "Deep Mend's channel is a third shorter.",
  'Depth',
  'Dispatch Gloves',
  'Dispatch Wristband',
  'Drawing Back',
  'Dream-Bolt',
  'Dream-Bolt harms a fifth more.',
  'Drive off %@ Bloom Mantises there.',
  'Drive off %@ Bloom Thralls there.',
  'Drive off %@ Blossom Stags there.',
  'Drive off %@ Boars there.',
  'Drive off %@ Bogeys there.',
  'Drive off %@ Bud Shamans there.',
  'Drive off %@ Comb Drones there.',
  'Drive off %@ Field Bees there.',
  'Drive off %@ Ghosts there.',
  'Drive off %@ Hive Guards there.',
  'Drive off %@ Lantern Moths there.',
  'Drive off %@ Meadow Hares there.',
  'Drive off %@ Melt Newts there.',
  'Drive off %@ Moss Trolls there.',
  'Drive off %@ Mud Toads there.',
  'Drive off %@ Nettle Sprites there.',
  'Drive off %@ Orchard Crows there.',
  'Drive off %@ Petal Wisps there.',
  'Drive off %@ Plume Wardens there.',
  'Drive off %@ Skeleton Warriors there.',
  'Drive off %@ Skeletons there.',
  'Drive off %@ Strangler Vines there.',
  'Drive off %@ Thorn Wardens there.',
  'Drive off %@ Troll Raiders there.',
  'Drive off %@ Wax Golems there.',
  'Drive off %@ Werewolves there.',
  'Drive off %@ Wolves there.',
  'Drive off 2 Bud Shamans in the Overgrown Ruin.',
  'Drive off 2 Werewolves in the Blossom Wood.',
  'Drive off 3 Bloom Mantises in the Bee Fields.',
  'Drive off 3 Mud Toads at the Thaw Rivers.',
  'Drive off 3 Strangler Vines in the Jungle.',
  'Drive off 3 nightmares.',
  'Drive off 4 Lantern Moths in the Overgrown Ruin.',
  'Drive off 4 Moss Trolls in Troll Village.',
  'Drive off 4 Skeletons in the Graveyard.',
  'Drive off 4 Thorn Wardens in the Overgrown Ruin.',
  'Drive off 5 Melt Newts at the Thaw Rivers.',
  'Drive off 5 Petal Wisps in the Blossom Meadow.',
  'Drive off 6 Field Bees in the Bee Fields.',
  'Drive off 6 Orchard Crows in the Orchards.',
  'Drive off 8 Comb Drones in the Hive Combs.',
  'Drive off a Bloom Mantis there.',
  'Drive off a Bloom Thrall there.',
  'Drive off a Blossom Stag there.',
  'Drive off a Boar there.',
  'Drive off a Bogey there.',
  'Drive off a Bud Shaman there.',
  'Drive off a Comb Drone there.',
  'Drive off a Field Bee there.',
  'Drive off a Ghost there.',
  'Drive off a Hive Guard there.',
  'Drive off a Lantern Moth there.',
  'Drive off a Meadow Hare there.',
  'Drive off a Melt Newt there.',
  'Drive off a Moss Troll there.',
  'Drive off a Mud Toad there.',
  'Drive off a Nettle Sprite there.',
  'Drive off a Petal Wisp there.',
  'Drive off a Plume Warden there.',
  'Drive off a Skeleton Warrior there.',
  'Drive off a Skeleton there.',
  'Drive off a Strangler Vine there.',
  'Drive off a Thorn Warden there.',
  'Drive off a Troll Raider there.',
  'Drive off a Wax Golem there.',
  'Drive off a Werewolf there.',
  'Drive off a Wolf there.',
  'Drive off a nightmare.',
  'Drive off an Orchard Crow there.',
  'Drive off the Blossom Stag in the Blossom Wood.',
  "Drive off the Hive Queen in the Queen's Cell.",
  'Drive off the Necromancer in the burial chamber.',
  'East of the Gate',
  'Eyespot Scale',
  'Fen Boots',
  'Fern Spiral',
  'Ferry Guards',
  "Ferryman's Raincoat",
  'Field Bee',
  'Field Pants',
  'Fighter',
  'Find Pomaria in the Orchards.',
  'Find Verna in the Blossom Meadow.',
  "Find the Mystics' tower on the square.",
  'Find the hidden places Tacita speaks of.',
  'Follow-Through',
  "Forester's Feather Band",
  'Garden Boots',
  'Garden Pants',
  'Gate Rivet',
  'Gather %@ Bee Stings from Field Bees.',
  'Gather %@ Blossom Antler Tips from Blossom Stags.',
  "Gather %@ Boar's Tusks from Boars.",
  "Gather %@ Bogey's Knots from Bogeys.",
  'Gather %@ Cracked Skulls from Skeleton Warriors.',
  'Gather %@ Crow Feathers from Orchard Crows.',
  'Gather %@ Eyespot Scales from Lantern Moths.',
  'Gather %@ Ghostly Wisps from Ghosts.',
  'Gather %@ Guard Mandibles from Hive Guards.',
  "Gather %@ Hare's Feet from Meadow Hares.",
  'Gather %@ Mantis Hooks from Bloom Mantises.',
  'Gather %@ Moss Caps from Moss Trolls.',
  'Gather %@ Nettle Barbs from Nettle Sprites.',
  'Gather %@ Newt Crests from Melt Newts.',
  'Gather %@ Old Bones from Skeletons.',
  'Gather %@ Plumes from Plume Wardens.',
  "Gather %@ Shaman's Buds from Bud Shamans.",
  "Gather %@ Thrall's Briars from Bloom Thralls.",
  'Gather %@ Troll Tusks from Troll Raiders.',
  'Gather %@ Vine Nectaries from Strangler Vines.',
  "Gather %@ Warden's Thorns from Thorn Wardens.",
  'Gather %@ Wart Stones from Mud Toads.',
  'Gather %@ Wax Cores from Wax Golems.',
  'Gather %@ Wax Plates from Comb Drones.',
  'Gather %@ Werewolf Tufts from Werewolves.',
  'Gather %@ Wisp Petals from Petal Wisps.',
  "Gather %@ Wolf's Fangs from Wolves.",
  'Gather 2 Wax Cores from Wax Golems.',
  'Gather 3 Cracked Skulls from Skeleton Warriors.',
  "Gather 3 Hare's Feet from Meadow Hares.",
  'Gather 3 Troll Tusks from Troll Raiders.',
  'Gather 4 Plumes from Plume Wardens.',
  'Gather a Bee Sting from Field Bees.',
  'Gather a Blossom Antler Tip from Blossom Stags.',
  "Gather a Boar's Tusk from Boars.",
  "Gather a Bogey's Knot from Bogeys.",
  'Gather a Cracked Skull from Skeleton Warriors.',
  'Gather a Crow Feather from Orchard Crows.',
  'Gather a Ghostly Wisp from Ghosts.',
  'Gather a Guard Mandible from Hive Guards.',
  "Gather a Hare's Foot from Meadow Hares.",
  'Gather a Mantis Hook from Bloom Mantises.',
  'Gather a Moss Cap from Moss Trolls.',
  'Gather a Nettle Barb from Nettle Sprites.',
  'Gather a Newt Crest from Melt Newts.',
  'Gather a Plume from Plume Wardens.',
  "Gather a Shaman's Bud from Bud Shamans.",
  "Gather a Thrall's Briar from Bloom Thralls.",
  'Gather a Troll Tusk from Troll Raiders.',
  'Gather a Vine Nectary from Strangler Vines.',
  "Gather a Warden's Thorn from Thorn Wardens.",
  'Gather a Wart Stone from Mud Toads.',
  'Gather a Wax Core from Wax Golems.',
  'Gather a Wax Plate from Comb Drones.',
  'Gather a Werewolf Tuft from Werewolves.',
  'Gather a Wisp Petal from Petal Wisps.',
  "Gather a Wolf's Fang from Wolves.",
  'Gather an Eyespot Scale from Lantern Moths.',
  'Gather an Old Bone from Skeletons.',
  'Gathering Gloves',
  'Ghost',
  'Ghostly Wisp',
  'Grave Iron Kettle Helm',
  'Guard',
  'Guard Mandible',
  'Half-Remembered',
  "Hare's Foot",
  'Hares on the Road',
  'Healer',
  'Heartbloom',
  "Herbalist's Blouse",
  'Hide Mitts',
  'Hive Guard',
  'Hive Queen',
  'Into the Bloom',
  'Into the Crypt',
  'Iron Buckler',
  'Lantern Cage',
  'Lantern Moth',
  'Leaf Gaiters',
  'Leaf Shoulder',
  'Linen Wimple',
  'Lumina',
  'Lunge',
  "Lunge's cooldown is a third shorter, and each Lunge gives back 10 Balance.",
  'Mace',
  'Mantis Hook',
  'Maple Twig',
  'Marsh Boots',
  'Marsh Eye',
  'Marsh Pants',
  'Marsh Shoulders',
  'Marsh Veil',
  'Marsh Witch Hat',
  'Meadow Hare',
  'Meet Pugnax and Sana in their halls.',
  'Melt Newt',
  'Mend 60 health on other dreamers.',
  'Mending Others',
  'Moonstone',
  'Moss Cap',
  'Moss Troll',
  'Moths at the Lamps',
  'Mud Toad',
  'Mystic',
  "Navigator's Epaulets",
  'Necromancer',
  "Necromancer's Sigil",
  'Nettle Barb',
  'Nettle Sprite',
  'Newt Crest',
  'Nurse Bee',
  'Oiled Storm Brim',
  'Old Bone',
  'Orchard Crow',
  'Patrol Boots',
  'Patrol Pants',
  'Pelt Guards',
  'Petal Shoulders',
  'Petal Wisp',
  'Plume',
  'Plume Warden',
  'Portcullis',
  "Queen's Crown",
  'Radiance',
  'Radiance heals a third more.',
  'Rally',
  'Read the bounty board on the square.',
  "Reader's Pants",
  "Reader's Slippers",
  'Reading Glasses',
  'Reed Eye',
  'Reed Knot',
  'Reedwork Gloves',
  'Renewal',
  'Renewal lasts 4 s longer.',
  'Restless Graves',
  'Round Shield',
  'Saber',
  "Sailmaker's Gloves",
  'Scribe Gloves',
  "Seer's Half Mantle",
  'Sense the Fallen',
  "Shaman's Bud",
  'Shielded Bloom Mantis',
  'Shielded Bloom Thrall',
  'Shielded Blossom Stag',
  'Shielded Boar',
  'Shielded Bogey',
  'Shielded Bud Shaman',
  'Shielded Comb Drone',
  'Shielded Field Bee',
  'Shielded Ghost',
  'Shielded Hive Guard',
  'Shielded Lantern Moth',
  'Shielded Meadow Hare',
  'Shielded Melt Newt',
  'Shielded Moss Troll',
  'Shielded Mud Toad',
  'Shielded Nettle Sprite',
  'Shielded Orchard Crow',
  'Shielded Petal Wisp',
  'Shielded Plume Warden',
  'Shielded Skeleton',
  'Shielded Skeleton Warrior',
  'Shielded Strangler Vine',
  'Shielded Thorn Warden',
  'Shielded Troll Raider',
  'Shielded Wax Golem',
  'Shielded Werewolf',
  'Shielded Wolf',
  'Shore Coat',
  'Short Sword',
  'Skeleton',
  'Skeleton Warrior',
  'Skull Shield',
  'Skull Staff',
  'Soothe Ver in her Heart.',
  'Soothing Ver',
  'Sopors',
  'Sounding Weight',
  'Spirit Deepening',
  'Stand at the dry well in the Blossom Meadow.',
  'Stand by the ferry bell at the Thaw Rivers.',
  'Stand in the lone doorframe in the Overgrown Ruin.',
  'Stony Bloom Mantis',
  'Stony Bloom Thrall',
  'Stony Blossom Stag',
  'Stony Boar',
  'Stony Bogey',
  'Stony Bud Shaman',
  'Stony Comb Drone',
  'Stony Field Bee',
  'Stony Ghost',
  'Stony Hive Guard',
  'Stony Lantern Moth',
  'Stony Meadow Hare',
  'Stony Melt Newt',
  'Stony Moss Troll',
  'Stony Mud Toad',
  'Stony Nettle Sprite',
  'Stony Orchard Crow',
  'Stony Petal Wisp',
  'Stony Plume Warden',
  'Stony Skeleton',
  'Stony Skeleton Warrior',
  'Stony Strangler Vine',
  'Stony Thorn Warden',
  'Stony Troll Raider',
  'Stony Wax Golem',
  'Stony Werewolf',
  'Stony Wolf',
  'Storm Pants',
  'Strangled Paths',
  'Strangler Vine',
  'Strike',
  'Tarred Reed Brim',
  'The Crypt Warden (%1$@/6)',
  'The Dawn Watch (%1$@/6)',
  "The Fighters' Trial",
  'The First Garden (%1$@/6)',
  'The First Green',
  'The Green Oracle (%1$@/6)',
  "The Healers' Trial",
  'The Mantis in the Clover',
  'The Marsh Witch (%1$@/6)',
  "The Mystics' Trial",
  'The Queen in the Comb',
  'The Stag in Bloom',
  'The Strangled Town',
  'The Swollen Comb',
  'The Votive Flame (%1$@/6)',
  'Thorn Warden',
  'Thornling',
  "Thrall's Briar",
  'Three Without a Fall',
  'Toads at the Ford',
  'Touch',
  'Toughening',
  'Tower Pendant',
  'Trail Boots',
  'Trail Cape',
  'Trail Leathers',
  "Trapper's Baldric",
  "Trapper's Hide Band",
  'Troll Raider',
  'Troll Tusk',
  'Tusks for the Bridge',
  'Umbrae',
  'Veil',
  'Ver',
  'Vigils',
  'Vine Nectary',
  'Visit Mercus in his shop.',
  'Votive Candle',
  'Votive Gloves',
  'Wader Pants',
  'Walk to the Bee Fields and come back.',
  'Wand',
  'War Axe',
  'Ward',
  'Ward holds a quarter more.',
  "Warden's Thorn",
  'Wart Stone',
  'Watch Battlements',
  'Watch Browguard',
  'Watch Gauntlets',
  'Watch Jerkin',
  'Wax Core',
  'Wax Golem',
  'Wax Plate',
  'Wax Taper',
  'Weaken',
  'Werewolf',
  'Werewolf Tuft',
  'What Walks at Night',
  'What the Thaw Carries',
  'Wheat-Ear Pendant',
  'Willow Garland',
  'Wisp Petal',
  'Woken Too Early',
  'Wolf',
  "Wolf's Fang",
  'at Ver',
  'at the Bloom Mantis',
  'at the Bloom Thrall',
  'at the Blossom Stag',
  'at the Boar',
  'at the Bogey',
  'at the Bud Shaman',
  'at the Comb Drone',
  'at the Field Bee',
  'at the Ghost',
  'at the Hive Guard',
  'at the Hive Queen',
  'at the Lantern Moth',
  'at the Meadow Hare',
  'at the Melt Newt',
  'at the Moss Troll',
  'at the Mud Toad',
  'at the Necromancer',
  'at the Nettle Sprite',
  'at the Nurse Bee',
  'at the Orchard Crow',
  'at the Petal Wisp',
  'at the Plume Warden',
  'at the Shielded Bloom Mantis',
  'at the Shielded Bloom Thrall',
  'at the Shielded Blossom Stag',
  'at the Shielded Boar',
  'at the Shielded Bogey',
  'at the Shielded Bud Shaman',
  'at the Shielded Comb Drone',
  'at the Shielded Field Bee',
  'at the Shielded Ghost',
  'at the Shielded Hive Guard',
  'at the Shielded Lantern Moth',
  'at the Shielded Meadow Hare',
  'at the Shielded Melt Newt',
  'at the Shielded Moss Troll',
  'at the Shielded Mud Toad',
  'at the Shielded Nettle Sprite',
  'at the Shielded Orchard Crow',
  'at the Shielded Petal Wisp',
  'at the Shielded Plume Warden',
  'at the Shielded Skeleton',
  'at the Shielded Skeleton Warrior',
  'at the Shielded Strangler Vine',
  'at the Shielded Thorn Warden',
  'at the Shielded Troll Raider',
  'at the Shielded Wax Golem',
  'at the Shielded Werewolf',
  'at the Shielded Wolf',
  'at the Skeleton',
  'at the Skeleton Warrior',
  'at the Stony Bloom Mantis',
  'at the Stony Bloom Thrall',
  'at the Stony Blossom Stag',
  'at the Stony Boar',
  'at the Stony Bogey',
  'at the Stony Bud Shaman',
  'at the Stony Comb Drone',
  'at the Stony Field Bee',
  'at the Stony Ghost',
  'at the Stony Hive Guard',
  'at the Stony Lantern Moth',
  'at the Stony Meadow Hare',
  'at the Stony Melt Newt',
  'at the Stony Moss Troll',
  'at the Stony Mud Toad',
  'at the Stony Nettle Sprite',
  'at the Stony Orchard Crow',
  'at the Stony Petal Wisp',
  'at the Stony Plume Warden',
  'at the Stony Skeleton',
  'at the Stony Skeleton Warrior',
  'at the Stony Strangler Vine',
  'at the Stony Thorn Warden',
  'at the Stony Troll Raider',
  'at the Stony Wax Golem',
  'at the Stony Werewolf',
  'at the Stony Wolf',
  'at the Strangler Vine',
  'at the Thorn Warden',
  'at the Thornling',
  'at the Troll Raider',
  'at the Wax Golem',
  'at the Werewolf',
  'at the Wolf',
  'the Bloom Mantis',
  'the Bloom Thrall',
  'the Blossom Stag',
  'the Boar',
  'the Bogey',
  'the Bud Shaman',
  'the Comb Drone',
  'the Field Bee',
  'the Ghost',
  'the Hive Guard',
  'the Hive Queen',
  'the Lantern Moth',
  'the Meadow Hare',
  'the Melt Newt',
  'the Moss Troll',
  'the Mud Toad',
  'the Necromancer',
  'the Nettle Sprite',
  'the Nurse Bee',
  'the Orchard Crow',
  'the Petal Wisp',
  'the Plume Warden',
  'the Shielded Bloom Mantis',
  'the Shielded Bloom Thrall',
  'the Shielded Blossom Stag',
  'the Shielded Boar',
  'the Shielded Bogey',
  'the Shielded Bud Shaman',
  'the Shielded Comb Drone',
  'the Shielded Field Bee',
  'the Shielded Ghost',
  'the Shielded Hive Guard',
  'the Shielded Lantern Moth',
  'the Shielded Meadow Hare',
  'the Shielded Melt Newt',
  'the Shielded Moss Troll',
  'the Shielded Mud Toad',
  'the Shielded Nettle Sprite',
  'the Shielded Orchard Crow',
  'the Shielded Petal Wisp',
  'the Shielded Plume Warden',
  'the Shielded Skeleton',
  'the Shielded Skeleton Warrior',
  'the Shielded Strangler Vine',
  'the Shielded Thorn Warden',
  'the Shielded Troll Raider',
  'the Shielded Wax Golem',
  'the Shielded Werewolf',
  'the Shielded Wolf',
  'the Skeleton',
  'the Skeleton Warrior',
  'the Stony Bloom Mantis',
  'the Stony Bloom Thrall',
  'the Stony Blossom Stag',
  'the Stony Boar',
  'the Stony Bogey',
  'the Stony Bud Shaman',
  'the Stony Comb Drone',
  'the Stony Field Bee',
  'the Stony Ghost',
  'the Stony Hive Guard',
  'the Stony Lantern Moth',
  'the Stony Meadow Hare',
  'the Stony Melt Newt',
  'the Stony Moss Troll',
  'the Stony Mud Toad',
  'the Stony Nettle Sprite',
  'the Stony Orchard Crow',
  'the Stony Petal Wisp',
  'the Stony Plume Warden',
  'the Stony Skeleton',
  'the Stony Skeleton Warrior',
  'the Stony Strangler Vine',
  'the Stony Thorn Warden',
  'the Stony Troll Raider',
  'the Stony Wax Golem',
  'the Stony Werewolf',
  'the Stony Wolf',
  'the Strangler Vine',
  'the Thorn Warden',
  'the Thornling',
  'the Troll Raider',
  'the Wax Golem',
  'the Werewolf',
  'the Wolf',
];

describe('items', () => {
  it('resolves the cudgel by its base, whatever its tier', () => {
    expect(itemLabelKey('cudgel', 1)).toBe('Cudgel');
    expect(itemLabelKey('cudgel', 3)).toBe('Cudgel');
  });

  it('resolves armor and jewelry by their design at each tier', () => {
    expect(
      (['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet'] as const).map((baseId) =>
        [1, 2, 3, 4, 5].map((tier) => itemLabelKey(baseId, tier)),
      ),
    ).toEqual([
      ['Courier Straw Hat', "Forester's Feather Band", 'Tarred Reed Brim', "Trapper's Hide Band", 'Oiled Storm Brim'],
      ['Courier Shoulders', 'Leaf Shoulder', 'Ferry Guards', 'Pelt Guards', "Navigator's Epaulets"],
      ['Courier Tunic', 'Trail Cape', "Ferryman's Raincoat", "Trapper's Baldric", 'Shore Coat'],
      ['Dispatch Gloves', 'Bark-Grip Gloves', 'Reedwork Gloves', 'Hide Mitts', "Sailmaker's Gloves"],
      ['Field Pants', 'Brush Pants', 'Wader Pants', 'Trail Leathers', 'Storm Pants'],
      ['Trail Boots', 'Leaf Gaiters', 'Fen Boots', 'Climbing Boots', 'Deck Boots'],
      ['Wheat-Ear Pendant', 'Beech Leaf', 'Lantern Cage', 'Bear Claw', 'Compass Rose'],
      ['Dispatch Wristband', 'Maple Twig', 'Reed Knot', 'Antler Tine', 'Sounding Weight'],
    ]);
  });

  it("resolves a set piece by its line's design at a tier the line has one, and to nothing at a tier it has none", () => {
    expect(
      (['cap', 'shoulders', 'tunic', 'gloves', 'trousers', 'boots', 'amulet', 'bracelet'] as const).map((baseId) =>
        ROLES.map((role) => itemLabelKey(baseId, 3, role)),
      ),
    ).toEqual([
      ['Grave Iron Kettle Helm', 'Linen Wimple', 'Marsh Witch Hat'],
      ['Crypt Pauldrons', 'Chapel Shoulders', 'Marsh Shoulders'],
      ['Burial Hauberk', 'Chapel Stole', 'Marsh Veil'],
      ['Crypt Gauntlets', 'Votive Gloves', 'Candle Gloves'],
      ['Crypt Chausses', 'Chapel Pants', 'Marsh Pants'],
      ['Crypt Sabatons', 'Chapel Boots', 'Marsh Boots'],
      ['Portcullis', 'Votive Candle', 'Marsh Eye'],
      ['Crypt Grille', 'Wax Taper', 'Reed Eye'],
    ]);
    expect(itemLabelKey('cap', 2, 'healer')).toBeUndefined();
    expect(itemLabelKey('sword', 3, 'healer')).toBeUndefined();
  });

  it('resolves nothing for an unknown id, the purse and inherited object keys included, or for a tier no design is made in', () => {
    expect(itemLabelKey('longsword', 1)).toBeUndefined();
    expect(itemLabelKey('purse', 1)).toBeUndefined();
    expect(itemLabelKey('toString', 1)).toBeUndefined();
    expect(itemLabelKey('ring', 1)).toBeUndefined();
    expect(itemLabelKey('tunic', 6)).toBeUndefined();
  });

  it('names each new item by a UUIDv7, so items sort by id in the order they were made', () => {
    const now = vi.spyOn(Date, 'now');
    const made = [1_700_000_000_000, 1_700_000_000_001, 1_800_000_000_000].map((ms) => {
      now.mockReturnValue(ms);
      return commonInstance('dagger');
    });
    now.mockRestore();
    expect(made.every(({ id }) => /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id))).toBe(true);
    const ids = made.map(({ id }) => id);
    expect([...ids].reverse().sort()).toEqual(ids);
    expect(newItemId()).not.toBe(newItemId());
  });

  it('ships English and German for an item label', () => {
    expect(lookupIn(coreCatalog, 'en', 'Cudgel', [])).toBe('Cudgel');
    expect(lookupIn(coreCatalog, 'de', 'Cudgel', [])).toBe('Knüppel');
  });
});

describe('core catalog', () => {
  it('satisfies every catalog rule for its keys', () => {
    expect(Object.keys(coreCatalog.en).sort()).toEqual(CORE_KEYS);
    expect(catalogViolations(coreCatalog, CORE_KEYS)).toEqual([]);
  });

  it('holds exactly the labels of the items and their suffixes, the peoples, the roles, the teachings, the nightmares, elites included, the quests and their objectives, the bounties, the trophies, and the sets', () => {
    const labels = [
      ...Object.keys(BASE_ITEMS)
        .filter(isBaseItemId)
        .map(baseItem)
        .flatMap((item) =>
          item.tierLabelKeys === undefined
            ? [item.labelKey]
            : [...Object.values(item.tierLabelKeys), ...Object.values(item.lineLabelKeys).flatMap((tiers) => Object.values(tiers))],
        ),
      ...Object.values(AFFIXES).map((line) => line.nameKey),
      ...PEOPLES.map(peopleLabelKey),
      ...ROLES.map(roleLabelKey),
      ...Object.values(TEACHINGS).map((teaching) => teaching.labelKey),
      ...Object.values(MONSTER_KINDS).map((kind) => kind.name),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names)),
      ...Object.values(MONSTER_KINDS).map((kind) => nightmareTargetKey(kind.name, undefined)!),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names).map((name) => `the ${name}`)),
      ...Object.values(MONSTER_KINDS).map((kind) => nightmarePointedAtKey(kind.name, undefined)!),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names).map((name) => `at the ${name}`)),
      ...Object.values(QUESTS).flatMap((quest) => [quest.labelKey, ...quest.objectives.map((objective) => objective.labelKey)]),
      BOUNTY_LABEL_KEY,
      ...[BOUNTY_KINDS, BOUNTY_KINDS_FOR_ONE].flatMap((table) => Object.values(table).flatMap((lines) => Object.values(lines))),
      ...Object.values(TROPHIES),
      ...Object.values(SET_TITLE_KEYS).flatMap((tiers) => Object.values(tiers)),
      ...Object.values(SET_BONUSES).flatMap((steps) => steps.map((step) => step.textKey)),
    ];
    // Several entries share a key, such as the Healers' and the Mystics' Spirit Deepening, the masters' hand-offs to Verna, or the hidden places the Mystics' trial says by one line.
    expect([...new Set(labels)].sort()).toEqual(CORE_KEYS);
  });

  it('writes the names of the items, the trophies, the quests, the teachings, the nightmares, and the sets in Title Case', () => {
    const minorWords = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to']);
    const names = [
      ...Object.keys(BASE_ITEMS)
        .filter(isBaseItemId)
        .map(baseItem)
        .flatMap((item) =>
          item.tierLabelKeys === undefined
            ? [item.labelKey]
            : [...Object.values(item.tierLabelKeys), ...Object.values(item.lineLabelKeys).flatMap((tiers) => Object.values(tiers))],
        ),
      ...Object.values(AFFIXES).map((line) => line.nameKey),
      ...Object.values(TROPHIES),
      ...Object.values(QUESTS).map((quest) => quest.labelKey),
      ...Object.values(TEACHINGS).map((teaching) => teaching.labelKey),
      ...Object.values(MONSTER_KINDS).map((kind) => kind.name),
      ...Object.values(ELITE_TRAITS).flatMap((trait) => Object.values(trait.names)),
      ...Object.values(SET_TITLE_KEYS).flatMap((tiers) => Object.values(tiers)),
    ];
    // A word is lowercase only as a minor word after the first; a placeholder such as `%@` is no word.
    const inSentenceCase = names.filter((name) =>
      name.split(' ').some((word, index) => !(index > 0 && minorWords.has(word)) && word.split('-').some((part) => /^[a-z]/.test(part))),
    );
    expect(inSentenceCase).toEqual([]);
  });

  it('names a trophy as its trophy is named in every line that asks for it', () => {
    const asked: [MonsterKindId, string, number][] = [
      ...Object.keys(BOUNTY_KINDS)
        .filter(isBountyKindId)
        .flatMap((kind): [MonsterKindId, string, number][] => [
          [kind, BOUNTY_KINDS[kind].collect, 2],
          [kind, BOUNTY_KINDS_FOR_ONE[kind].collect, 1],
        ]),
      ...Object.values(QUESTS).flatMap((quest) =>
        quest.objectives.flatMap((objective): [MonsterKindId, string, number][] =>
          objective.kind === 'collect' ? [[objective.monsterKind, objective.labelKey, objective.count]] : [],
        ),
      ),
    ];
    // A line counting several names them in the plural, which keeps the name whole but for these.
    const irregular: Record<string, string> = { "Hare's Foot": "Hare's Feet", 'Vine Nectary': 'Vine Nectaries' };
    expect(asked.length).toBeGreaterThan(Object.keys(BOUNTY_KINDS).length);
    for (const [kind, line, count] of asked) {
      const trophy = trophyLabelKey(kind)!;
      expect(line, kind).toContain(count === 1 ? trophy : (irregular[trophy] ?? trophy));
    }
  });

  it('names every nightmare, each elite by its trait, as whom a line is aimed at, in German in the dative', () => {
    for (const kind of Object.values<MonsterKind>(MONSTER_KINDS)) {
      if (kind.properName === true) continue;
      for (const trait of [undefined, ...ELITE_TRAIT_IDS]) {
        const key = nightmareTargetKey(kind.name, trait);
        expect(key === undefined ? undefined : coreCatalog.de[key], `${kind.name} ${trait ?? ''}`).toMatch(/^(dem|der) /);
      }
    }
    expect(nightmareTargetKey('Stony Ghost', undefined)).toBeUndefined();
  });

  it("names a nightmare with a person's name bare as whom a line is aimed at, and with its preposition as what Point points at", () => {
    expect([nightmareTargetKey('Ver', undefined), nightmarePointedAtKey('Ver', undefined)]).toEqual(['Ver', 'at Ver']);
    expect(coreCatalog.de['at Ver']).toBe('auf Ver');
  });

  it('names every nightmare, each elite by its trait, as what Point points at, in German in the accusative', () => {
    for (const kind of Object.values<MonsterKind>(MONSTER_KINDS)) {
      if (kind.properName === true) continue;
      for (const trait of [undefined, ...ELITE_TRAIT_IDS]) {
        const key = nightmarePointedAtKey(kind.name, trait);
        expect(key === undefined ? undefined : coreCatalog.de[key], `${kind.name} ${trait ?? ''}`).toMatch(/^auf (den|das|die) /);
      }
    }
    expect(['Ghost', 'Boar', 'Field Bee'].map((name) => coreCatalog.de[nightmarePointedAtKey(name, 'stony')!])).toEqual([
      'auf das Steinerne Gespenst',
      'auf den Steinernen Keiler',
      'auf die Steinerne Feldbiene',
    ]);
    expect(nightmarePointedAtKey('Stony Ghost', undefined)).toBeUndefined();
  });
});

/** The validator is the only guard on the catalogs, so each rule is armed with a case that trips it. */
describe('catalogViolations', () => {
  const clean = { en: { 'Hello %@...': 'Hello %@...' }, de: { 'Hello %@...': 'Hallo %@...' } };

  it('passes a catalog satisfying every rule', () => {
    expect(catalogViolations(clean, ['Hello %@...'])).toEqual([]);
  });

  it('reports a missing locale', () => {
    const tables = { en: { Key: 'Key' }, de: {} };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['missingLocale']);
  });

  it('reports an empty value', () => {
    const tables = { en: { Key: 'Key' }, de: { Key: '' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['emptyValue']);
  });

  it('reports a Unicode ellipsis in either value', () => {
    const tables = { en: { Key: 'Wait\u2026' }, de: { Key: 'Warten...' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['unicodeEllipsis']);
  });

  it('reports a placeholder mismatch', () => {
    const tables = { en: { Key: 'Hello %@' }, de: { Key: 'Hallo %1$@ %2$@' } };
    expect(catalogViolations(tables, ['Key']).map((violation) => violation.rule)).toEqual(['placeholderMismatch']);
  });

  it('ignores keys outside the expected set', () => {
    const tables = { en: { Key: 'Key', Extra: 'Extra' }, de: { Key: 'Key' } };
    expect(catalogViolations(tables, ['Key'])).toEqual([]);
  });

  it('reads as English when a key falls through', () => {
    // Keys are the English source strings, so the fallback is readable rather than an identifier.
    for (const key of CORE_KEYS) expect(coreCatalog.en[key]).toBe(key);
  });
});
