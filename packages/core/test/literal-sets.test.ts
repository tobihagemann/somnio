import { GAITS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../src/abilities.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { EFFECTS } from '../src/effects.ts';
import { MOVE_ALLOWANCE_SECONDS, gaitMetersPerSecond } from '../src/gait.ts';
import { AFFIXES, rollItem } from '../src/affixes.ts';
import { BOUNTY_KINDS, BOUNTY_KINDS_FOR_ONE } from '../src/bounties.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { BASE_ITEMS, BRACELET_SLOTS, NEUTRAL_RARITIES, SET_TIERS, TIERS } from '../src/items.ts';
import { SEASONS } from '../src/lands.ts';
import { FIRST_TEACHING, TEACHINGS, TEACHING_IDS, TRIAL_QUESTS, isTeachingId, teaching } from '../src/lucidity.ts';
import {
  BOSS_MOVES,
  ELITE_TRAITS,
  ELITE_TRAIT_IDS,
  MONSTER_KINDS,
  MONSTER_KIND_IDS,
  SUMMONED_KINDS,
  TELEGRAPHS,
  bossMoves,
  bossSummons,
  isEliteTraitId,
  isSummonedKindId,
  monsterKind,
} from '../src/monsterKinds.ts';
import { MOVE_KINDS, isMoveKind } from '../src/moves.ts';
import { LISTENER_ROLES, QUEST_STANDINGS } from '../src/npcDialog.ts';
import { PEOPLES } from '../src/people.ts';
import { QUESTS, TROPHIES } from '../src/quests.ts';
import { SPAWN_HOURS } from '../src/sector.ts';
import { SET_BONUSES, SET_TITLE_KEYS } from '../src/sets.ts';
import {
  BOSS_SOUND_MOMENTS,
  CREATURE_CRIES,
  EQUIP_KINDS,
  FALL_CUES,
  FIXED_CUES,
  FOOTSTEP_SURFACES,
  HIT_CLASSES,
  MONSTER_BLOWS,
  MONSTER_MATERIALS,
  SOUND_VARIATIONS,
} from '../src/soundRegistry.ts';
import { SPEECH, SPEECH_PACE } from '../src/speech.ts';

/**
 * Literal pins for the string sets and tables this package owns. Their members are persisted
 * (`people`, a base id, an affix id) or written into sector files (`kind`), so a renamed member would round-trip
 * cleanly through every codec test while orphaning every saved row that carries the old name.
 */
describe('literal sets', () => {
  it('pins the peoples', () => {
    expect(PEOPLES).toEqual(['vigils', 'sopors', 'umbrae', 'lumina']);
  });

  it("pins the seasons in the year's order", () => {
    expect(SEASONS).toEqual(['spring', 'summer', 'autumn', 'winter']);
  });

  it('pins the tiers, the set tiers, the neutral rarities, and the bracelet slots', () => {
    expect(TIERS).toEqual([1, 2, 3, 4, 5]);
    expect(SET_TIERS).toEqual([1, 3]);
    expect(NEUTRAL_RARITIES).toEqual(['common', 'uncommon', 'rare']);
    expect(BRACELET_SLOTS).toEqual(['bracelet1', 'bracelet2']);
  });

  it('pins the base items', () => {
    expect(BASE_ITEMS).toEqual({
      dagger: { labelKey: 'Dagger', slot: 'mainHand', tier: 1, value: 60, weapon: { damage: 6, balanceCost: 10 } },
      cudgel: { labelKey: 'Cudgel', slot: 'mainHand', tier: 1, value: 30, weapon: { damage: 8, balanceCost: 18 } },
      sword: { labelKey: 'Short Sword', slot: 'mainHand', tier: 1, value: 150, weapon: { damage: 11, balanceCost: 24 } },
      mace: { labelKey: 'Mace', slot: 'mainHand', tier: 1, value: 240, weapon: { damage: 14, balanceCost: 32 } },
      buckler: { labelKey: 'Buckler', slot: 'offHand', tier: 1, value: 40, implicit: { guard: 2 } },
      shield: { labelKey: 'Round Shield', slot: 'offHand', tier: 1, value: 90, implicit: { guard: 4 } },
      moonstone: { labelKey: 'Moonstone', slot: 'offHand', tier: 1, value: 0, trialOnly: true },
      wand: { labelKey: 'Wand', slot: 'offHand', tier: 1, value: 80, focus: true },
      'bone-dagger': { labelKey: 'Bone Dagger', slot: 'mainHand', tier: 3, value: 150, weapon: { damage: 10, balanceCost: 12 } },
      sabre: { labelKey: 'Saber', slot: 'mainHand', tier: 3, value: 360, weapon: { damage: 18, balanceCost: 26 } },
      'war-axe': { labelKey: 'War Axe', slot: 'mainHand', tier: 3, value: 600, weapon: { damage: 24, balanceCost: 36 } },
      'iron-buckler': { labelKey: 'Iron Buckler', slot: 'offHand', tier: 3, value: 100, implicit: { guard: 5 } },
      'skull-shield': { labelKey: 'Skull Shield', slot: 'offHand', tier: 3, value: 225, implicit: { guard: 9 } },
      'skull-staff': { labelKey: 'Skull Staff', slot: 'offHand', tier: 3, value: 200, focus: true, implicit: { spiritMax: 10 } },
      cap: {
        tierLabelKeys: { 1: 'Courier Straw Hat', 2: "Forester's Feather Band", 3: 'Tarred Reed Brim', 4: "Trapper's Hide Band", 5: 'Oiled Storm Brim' },
        lineLabelKeys: {
          fighter: { 1: 'Watch Browguard', 3: 'Grave Iron Kettle Helm' },
          healer: { 1: 'Willow Garland', 3: 'Linen Wimple' },
          mystic: { 1: 'Reading Glasses', 3: 'Marsh Witch Hat' },
        },
        slot: 'head',
        tier: 1,
        value: 25,
        implicit: { spiritRecovery: 5 },
      },
      shoulders: {
        tierLabelKeys: { 1: 'Courier Shoulders', 2: 'Leaf Shoulder', 3: 'Ferry Guards', 4: 'Pelt Guards', 5: "Navigator's Epaulets" },
        lineLabelKeys: {
          fighter: { 1: 'Watch Battlements', 3: 'Crypt Pauldrons' },
          healer: { 1: 'Petal Shoulders', 3: 'Chapel Shoulders' },
          mystic: { 1: 'Bud Shoulders', 3: 'Marsh Shoulders' },
        },
        slot: 'shoulders',
        tier: 1,
        value: 40,
        implicit: { balanceRecovery: 10 },
      },
      tunic: {
        tierLabelKeys: { 1: 'Courier Tunic', 2: 'Trail Cape', 3: "Ferryman's Raincoat", 4: "Trapper's Baldric", 5: 'Shore Coat' },
        lineLabelKeys: {
          fighter: { 1: 'Watch Jerkin', 3: 'Burial Hauberk' },
          healer: { 1: "Herbalist's Blouse", 3: 'Chapel Stole' },
          mystic: { 1: "Seer's Half Mantle", 3: 'Marsh Veil' },
        },
        slot: 'chest',
        tier: 1,
        value: 50,
        implicit: { guard: 3 },
      },
      gloves: {
        tierLabelKeys: { 1: 'Dispatch Gloves', 2: 'Bark-Grip Gloves', 3: 'Reedwork Gloves', 4: 'Hide Mitts', 5: "Sailmaker's Gloves" },
        lineLabelKeys: {
          fighter: { 1: 'Watch Gauntlets', 3: 'Crypt Gauntlets' },
          healer: { 1: 'Gathering Gloves', 3: 'Votive Gloves' },
          mystic: { 1: 'Scribe Gloves', 3: 'Candle Gloves' },
        },
        slot: 'hands',
        tier: 1,
        value: 25,
        implicit: { swingSpeed: 4 },
      },
      trousers: {
        tierLabelKeys: { 1: 'Field Pants', 2: 'Brush Pants', 3: 'Wader Pants', 4: 'Trail Leathers', 5: 'Storm Pants' },
        lineLabelKeys: {
          fighter: { 1: 'Patrol Pants', 3: 'Crypt Chausses' },
          healer: { 1: 'Garden Pants', 3: 'Chapel Pants' },
          mystic: { 1: "Reader's Pants", 3: 'Marsh Pants' },
        },
        slot: 'legs',
        tier: 1,
        value: 40,
        implicit: { healthMax: 6 },
      },
      boots: {
        tierLabelKeys: { 1: 'Trail Boots', 2: 'Leaf Gaiters', 3: 'Fen Boots', 4: 'Climbing Boots', 5: 'Deck Boots' },
        lineLabelKeys: {
          fighter: { 1: 'Patrol Boots', 3: 'Crypt Sabatons' },
          healer: { 1: 'Garden Boots', 3: 'Chapel Boots' },
          mystic: { 1: "Reader's Slippers", 3: 'Marsh Boots' },
        },
        slot: 'feet',
        tier: 1,
        value: 25,
        implicit: { balanceMax: 5 },
      },
      amulet: {
        tierLabelKeys: { 1: 'Wheat-Ear Pendant', 2: 'Beech Leaf', 3: 'Lantern Cage', 4: 'Bear Claw', 5: 'Compass Rose' },
        lineLabelKeys: {
          fighter: { 1: 'Tower Pendant', 3: 'Portcullis' },
          healer: { 1: 'Daisy', 3: 'Votive Candle' },
          mystic: { 1: 'Bud Pendant', 3: 'Marsh Eye' },
        },
        slot: 'neck',
        tier: 1,
        value: 70,
        implicit: { spiritMax: 5 },
      },
      bracelet: {
        tierLabelKeys: { 1: 'Dispatch Wristband', 2: 'Maple Twig', 3: 'Reed Knot', 4: 'Antler Tine', 5: 'Sounding Weight' },
        lineLabelKeys: {
          fighter: { 1: 'Gate Rivet', 3: 'Crypt Grille' },
          healer: { 1: 'Chamomile', 3: 'Wax Taper' },
          mystic: { 1: 'Fern Spiral', 3: 'Reed Eye' },
        },
        slot: 'bracelet',
        tier: 1,
        value: 50,
        implicit: { damage: 1 },
      },
    });
  });

  it('pins the affixes', () => {
    expect(AFFIXES).toEqual({
      health: {
        stat: 'healthMax',
        worth: 5,
        nameKey: '%@ of Vigor',
        slots: ['offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
        tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] },
      },
      balance: {
        stat: 'balanceMax',
        worth: 5,
        nameKey: '%@ of Poise',
        slots: ['mainHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
        tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] },
      },
      spirit: { stat: 'spiritMax', worth: 5, nameKey: '%@ of Reverie', slots: ['offHand', 'neck', 'bracelet'], tiers: { 1: [3, 8], 2: [6, 13], 3: [10, 18] } },
      damage: {
        stat: 'damage',
        worth: 13,
        nameKey: '%@ of Might',
        slots: ['mainHand', 'hands', 'neck', 'bracelet'],
        tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] },
      },
      guard: {
        stat: 'guard',
        worth: 13,
        nameKey: '%@ of the Bulwark',
        slots: ['offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet'],
        tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] },
      },
      'swing-speed': { stat: 'swingSpeed', worth: 5, nameKey: '%@ of Haste', slots: ['mainHand', 'hands'], tiers: { 1: [3, 8], 2: [6, 11], 3: [9, 14] } },
      'balance-recovery': {
        stat: 'balanceRecovery',
        worth: 3,
        nameKey: '%@ of Steadiness',
        slots: ['mainHand', 'head', 'shoulders', 'chest', 'legs', 'feet', 'neck', 'bracelet'],
        tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
      },
      'spirit-recovery': {
        stat: 'spiritRecovery',
        worth: 3,
        nameKey: '%@ of Stillness',
        slots: ['offHand', 'neck', 'bracelet'],
        tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
      },
      'mend-depth': {
        stat: 'mendDepth',
        worth: 13,
        nameKey: '%@ of Mending',
        slots: ['offHand', 'neck', 'bracelet'],
        tiers: { 1: [1, 3], 2: [2, 5], 3: [4, 7] },
      },
      'ward-strength': {
        stat: 'wardStrength',
        worth: 3,
        nameKey: '%@ of Warding',
        slots: ['offHand', 'neck', 'bracelet'],
        tiers: { 1: [5, 15], 2: [10, 22], 3: [16, 30] },
      },
    });
  });

  /** An `inventory` frame carries every affix of each item, and its decoder refuses more than the cap. */
  it('fits every affix a rare item rolls in one inventory frame', () => {
    const random = seededSequence(hashString('affix cap'));
    const most = Math.max(...Array.from({ length: 100 }, () => rollItem('amulet', 1, 'rare', random).affixes.length));
    expect(most).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxItemAffixes);
  });

  it('pins the monster kinds', () => {
    expect(MONSTER_KIND_IDS).toEqual([
      'ghost',
      'petal-wisp',
      'meadow-hare',
      'field-bee',
      'bloom-mantis',
      'nettle-sprite',
      'blossom-stag',
      'werewolf',
      'hive-guard',
      'wax-golem',
      'comb-drone',
      'nurse-bee',
      'hive-queen',
      'orchard-crow',
      'melt-newt',
      'mud-toad',
      'bud-shaman',
      'lantern-moth',
      'troll-raider',
      'thorn-warden',
      'moss-troll',
      'plume-warden',
      'bloom-thrall',
      'strangler-vine',
      'thornling',
      'ver',
      'wolf',
      'boar',
      'bogey',
      'skeleton-minion',
      'skeleton-warrior',
      'necromancer',
    ]);
    expect(MONSTER_KINDS).toEqual({
      ghost: {
        name: 'Ghost',
        tier: 1,
        characterModelId: 'ghost',
        radius: 0.3,
        chaseMetersPerSecond: 2.4,
        strollMetersPerSecond: 1.2,
        aggroRadius: 3.84,
        leashMeters: 12,
        respawnSeconds: 60,
        health: 60,
        strikeSeconds: 1.5,
        hitChance: 0.6,
        damage: 9,
        balanceDamage: 5,
        bounty: 12,
      },
      'petal-wisp': {
        name: 'Petal Wisp',
        tier: 1,
        characterModelId: 'petal-wisp',
        radius: 0.25,
        chaseMetersPerSecond: 2.2,
        strollMetersPerSecond: 1.1,
        aggroRadius: 3.5,
        leashMeters: 12,
        respawnSeconds: 45,
        health: 40,
        strikeSeconds: 1.6,
        hitChance: 0.55,
        damage: 6,
        balanceDamage: 3,
        bounty: 8,
      },
      'meadow-hare': {
        name: 'Meadow Hare',
        tier: 1,
        characterModelId: 'meadow-hare',
        radius: 0.25,
        chaseMetersPerSecond: 2.6,
        strollMetersPerSecond: 1.3,
        aggroRadius: 3.8,
        leashMeters: 12,
        respawnSeconds: 50,
        health: 50,
        strikeSeconds: 1.3,
        hitChance: 0.6,
        damage: 7,
        balanceDamage: 4,
        bounty: 10,
      },
      'field-bee': {
        name: 'Field Bee',
        tier: 1,
        characterModelId: 'field-bee',
        radius: 0.25,
        chaseMetersPerSecond: 2.8,
        strollMetersPerSecond: 1.4,
        aggroRadius: 4.5,
        leashMeters: 12,
        respawnSeconds: 45,
        health: 60,
        strikeSeconds: 1.3,
        hitChance: 0.6,
        damage: 8,
        balanceDamage: 4,
        bounty: 12,
      },
      'bloom-mantis': {
        name: 'Bloom Mantis',
        tier: 1,
        characterModelId: 'bloom-mantis',
        radius: 0.3,
        chaseMetersPerSecond: 2,
        strollMetersPerSecond: 0.48,
        aggroRadius: 3.2,
        leashMeters: 13,
        respawnSeconds: 60,
        health: 80,
        strikeSeconds: 1.8,
        hitChance: 0.65,
        damage: 10,
        balanceDamage: 10,
        bounty: 16,
      },
      'nettle-sprite': {
        name: 'Nettle Sprite',
        tier: 1,
        characterModelId: 'nettle-sprite',
        radius: 0.25,
        chaseMetersPerSecond: 2.7,
        strollMetersPerSecond: 1.35,
        aggroRadius: 4,
        leashMeters: 12,
        respawnSeconds: 50,
        health: 65,
        strikeSeconds: 1.2,
        hitChance: 0.6,
        damage: 8,
        balanceDamage: 3,
        bounty: 13,
      },
      'blossom-stag': {
        name: 'Blossom Stag',
        tier: 1,
        characterModelId: 'blossom-stag',
        radius: 0.4,
        chaseMetersPerSecond: 2.4,
        strollMetersPerSecond: 1.2,
        aggroRadius: 4.5,
        leashMeters: 15,
        respawnSeconds: 120,
        health: 85,
        strikeSeconds: 1.9,
        hitChance: 0.65,
        damage: 10,
        balanceDamage: 14,
        bounty: 17,
      },
      werewolf: {
        name: 'Werewolf',
        tier: 1,
        characterModelId: 'werewolf',
        radius: 0.35,
        chaseMetersPerSecond: 2.8,
        strollMetersPerSecond: 1,
        aggroRadius: 5,
        leashMeters: 14,
        respawnSeconds: 90,
        health: 85,
        strikeSeconds: 1.3,
        hitChance: 0.65,
        damage: 10,
        balanceDamage: 6,
        bounty: 17,
      },
      'hive-guard': {
        name: 'Hive Guard',
        tier: 1,
        characterModelId: 'hive-guard',
        radius: 0.3,
        chaseMetersPerSecond: 2.7,
        strollMetersPerSecond: 1.35,
        aggroRadius: 4.5,
        leashMeters: 13,
        respawnSeconds: 50,
        health: 70,
        strikeSeconds: 1.4,
        hitChance: 0.62,
        damage: 9,
        balanceDamage: 5,
        bounty: 14,
      },
      'wax-golem': {
        name: 'Wax Golem',
        tier: 1,
        characterModelId: 'wax-golem',
        radius: 0.4,
        chaseMetersPerSecond: 1.8,
        strollMetersPerSecond: 0.9,
        aggroRadius: 3.5,
        leashMeters: 15,
        respawnSeconds: 120,
        health: 85,
        strikeSeconds: 2.2,
        hitChance: 0.65,
        damage: 10,
        balanceDamage: 12,
        bounty: 17,
      },
      'comb-drone': {
        name: 'Comb Drone',
        tier: 1,
        characterModelId: 'comb-drone',
        radius: 0.3,
        chaseMetersPerSecond: 2.3,
        strollMetersPerSecond: 1.15,
        aggroRadius: 4,
        leashMeters: 13,
        respawnSeconds: 60,
        health: 75,
        strikeSeconds: 1.6,
        hitChance: 0.62,
        damage: 9,
        balanceDamage: 6,
        bounty: 15,
      },
      'nurse-bee': {
        name: 'Nurse Bee',
        tier: 1,
        characterModelId: 'nurse-bee',
        radius: 0.25,
        chaseMetersPerSecond: 0.65,
        strollMetersPerSecond: 0.3,
        aggroRadius: 0,
        leashMeters: 12,
        respawnSeconds: 45,
        health: 12,
        strikeSeconds: 2,
        hitChance: 0,
        damage: 0,
        balanceDamage: 0,
        bounty: 0,
      },
      'hive-queen': {
        name: 'Hive Queen',
        tier: 1,
        characterModelId: 'hive-queen',
        radius: 0.6,
        chaseMetersPerSecond: 1.8,
        strollMetersPerSecond: 0.9,
        aggroRadius: 6,
        leashMeters: 0,
        respawnSeconds: 600,
        health: 1500,
        strikeSeconds: 2,
        hitChance: 0.6,
        damage: 6,
        balanceDamage: 4,
        bounty: 150,
      },
      'orchard-crow': {
        name: 'Orchard Crow',
        tier: 1,
        characterModelId: 'orchard-crow',
        radius: 0.25,
        chaseMetersPerSecond: 2.9,
        strollMetersPerSecond: 1.45,
        aggroRadius: 5,
        leashMeters: 12,
        respawnSeconds: 50,
        health: 95,
        strikeSeconds: 1.2,
        hitChance: 0.6,
        damage: 11,
        balanceDamage: 4,
        bounty: 19,
      },
      'melt-newt': {
        name: 'Melt Newt',
        tier: 1,
        characterModelId: 'melt-newt',
        radius: 0.3,
        chaseMetersPerSecond: 2.5,
        strollMetersPerSecond: 1.25,
        aggroRadius: 4.2,
        leashMeters: 13,
        respawnSeconds: 55,
        health: 100,
        strikeSeconds: 1.4,
        hitChance: 0.62,
        damage: 11,
        balanceDamage: 5,
        bounty: 20,
      },
      'mud-toad': {
        name: 'Mud Toad',
        tier: 1,
        characterModelId: 'mud-toad',
        radius: 0.35,
        chaseMetersPerSecond: 1.9,
        strollMetersPerSecond: 0.95,
        aggroRadius: 3.8,
        leashMeters: 14,
        respawnSeconds: 100,
        health: 120,
        strikeSeconds: 2.1,
        hitChance: 0.65,
        damage: 12,
        balanceDamage: 14,
        bounty: 24,
      },
      'bud-shaman': {
        name: 'Bud Shaman',
        tier: 1,
        characterModelId: 'bud-shaman',
        radius: 0.3,
        chaseMetersPerSecond: 2.4,
        strollMetersPerSecond: 0.54,
        aggroRadius: 5,
        leashMeters: 13,
        respawnSeconds: 60,
        health: 130,
        strikeSeconds: 1.3,
        hitChance: 0.6,
        damage: 13,
        balanceDamage: 5,
        bounty: 26,
      },
      'lantern-moth': {
        name: 'Lantern Moth',
        tier: 1,
        characterModelId: 'lantern-moth',
        radius: 0.3,
        chaseMetersPerSecond: 2.8,
        strollMetersPerSecond: 1.4,
        aggroRadius: 5.5,
        leashMeters: 13,
        respawnSeconds: 60,
        health: 135,
        strikeSeconds: 1.2,
        hitChance: 0.6,
        damage: 13,
        balanceDamage: 4,
        bounty: 27,
      },
      'troll-raider': {
        name: 'Troll Raider',
        tier: 1,
        characterModelId: 'troll-raider',
        radius: 0.4,
        chaseMetersPerSecond: 2.5,
        strollMetersPerSecond: 1.25,
        aggroRadius: 4.5,
        leashMeters: 15,
        respawnSeconds: 100,
        health: 140,
        strikeSeconds: 1.5,
        hitChance: 0.63,
        damage: 14,
        balanceDamage: 6,
        bounty: 28,
      },
      'thorn-warden': {
        name: 'Thorn Warden',
        tier: 1,
        characterModelId: 'thorn-warden',
        radius: 0.35,
        chaseMetersPerSecond: 2.3,
        strollMetersPerSecond: 0.51,
        aggroRadius: 4.5,
        leashMeters: 14,
        respawnSeconds: 90,
        health: 150,
        strikeSeconds: 1.7,
        hitChance: 0.65,
        damage: 14,
        balanceDamage: 8,
        bounty: 30,
      },
      'moss-troll': {
        name: 'Moss Troll',
        tier: 1,
        characterModelId: 'moss-troll',
        radius: 0.45,
        chaseMetersPerSecond: 2,
        strollMetersPerSecond: 1,
        aggroRadius: 4.2,
        leashMeters: 15,
        respawnSeconds: 120,
        health: 165,
        strikeSeconds: 2.3,
        hitChance: 0.68,
        damage: 15,
        balanceDamage: 16,
        bounty: 33,
      },
      'plume-warden': {
        name: 'Plume Warden',
        tier: 1,
        characterModelId: 'plume-warden',
        radius: 0.35,
        chaseMetersPerSecond: 2.8,
        strollMetersPerSecond: 0.56,
        aggroRadius: 5,
        leashMeters: 14,
        respawnSeconds: 90,
        health: 180,
        strikeSeconds: 1.3,
        hitChance: 0.65,
        damage: 16,
        balanceDamage: 6,
        bounty: 36,
      },
      'bloom-thrall': {
        name: 'Bloom Thrall',
        tier: 1,
        characterModelId: 'bloom-thrall',
        radius: 0.4,
        chaseMetersPerSecond: 2.2,
        strollMetersPerSecond: 1.1,
        aggroRadius: 4.5,
        leashMeters: 15,
        respawnSeconds: 110,
        health: 200,
        strikeSeconds: 1.8,
        hitChance: 0.68,
        damage: 17,
        balanceDamage: 10,
        bounty: 40,
      },
      'strangler-vine': {
        name: 'Strangler Vine',
        tier: 1,
        characterModelId: 'strangler-vine',
        radius: 0.45,
        chaseMetersPerSecond: 1.6,
        strollMetersPerSecond: 0.8,
        aggroRadius: 3.5,
        leashMeters: 15,
        respawnSeconds: 120,
        health: 220,
        strikeSeconds: 2.4,
        hitChance: 0.7,
        damage: 18,
        balanceDamage: 18,
        bounty: 44,
      },
      thornling: {
        name: 'Thornling',
        tier: 1,
        characterModelId: 'thornling',
        radius: 0.3,
        chaseMetersPerSecond: 2,
        strollMetersPerSecond: 1.1,
        aggroRadius: 4,
        leashMeters: 13,
        respawnSeconds: 45,
        health: 45,
        strikeSeconds: 1.6,
        hitChance: 0.6,
        damage: 8,
        balanceDamage: 4,
        bounty: 0,
      },
      ver: {
        name: 'Ver',
        properName: true,
        tier: 1,
        characterModelId: 'ver',
        radius: 0.5,
        chaseMetersPerSecond: 1.8,
        strollMetersPerSecond: 0.9,
        aggroRadius: 7,
        leashMeters: 0,
        respawnSeconds: 900,
        health: 6500,
        strikeSeconds: 2.2,
        hitChance: 0.7,
        damage: 12,
        balanceDamage: 6,
        bounty: 300,
      },
      wolf: {
        name: 'Wolf',
        tier: 2,
        characterModelId: 'wolf',
        radius: 0.3,
        chaseMetersPerSecond: 2.8,
        strollMetersPerSecond: 1.4,
        aggroRadius: 4.2,
        leashMeters: 14,
        respawnSeconds: 50,
        health: 55,
        strikeSeconds: 1.1,
        hitChance: 0.6,
        damage: 10,
        balanceDamage: 4,
        bounty: 13,
      },
      boar: {
        name: 'Boar',
        tier: 2,
        characterModelId: 'boar',
        radius: 0.35,
        chaseMetersPerSecond: 2.3,
        strollMetersPerSecond: 1.15,
        aggroRadius: 3.6,
        leashMeters: 13,
        respawnSeconds: 70,
        health: 130,
        strikeSeconds: 1.7,
        hitChance: 0.62,
        damage: 15,
        balanceDamage: 12,
        bounty: 24,
      },
      bogey: {
        name: 'Bogey',
        tier: 2,
        characterModelId: 'bogey',
        radius: 0.4,
        chaseMetersPerSecond: 1.9,
        strollMetersPerSecond: 0.95,
        aggroRadius: 4.5,
        leashMeters: 12,
        respawnSeconds: 240,
        health: 260,
        strikeSeconds: 2.2,
        hitChance: 0.65,
        damage: 20,
        balanceDamage: 9,
        bounty: 45,
      },
      'skeleton-minion': {
        name: 'Skeleton',
        tier: 3,
        characterModelId: 'skeleton-minion',
        radius: 0.3,
        chaseMetersPerSecond: 2.6,
        strollMetersPerSecond: 1.3,
        aggroRadius: 4.5,
        leashMeters: 15,
        respawnSeconds: 45,
        health: 70,
        strikeSeconds: 1.2,
        hitChance: 0.6,
        damage: 12,
        balanceDamage: 5,
        bounty: 14,
      },
      'skeleton-warrior': {
        name: 'Skeleton Warrior',
        tier: 3,
        characterModelId: 'skeleton-warrior',
        radius: 0.3,
        chaseMetersPerSecond: 2.2,
        strollMetersPerSecond: 1.1,
        aggroRadius: 4.5,
        leashMeters: 15,
        respawnSeconds: 75,
        health: 160,
        strikeSeconds: 1.8,
        hitChance: 0.65,
        damage: 20,
        balanceDamage: 10,
        bounty: 30,
      },
      necromancer: {
        name: 'Necromancer',
        tier: 3,
        characterModelId: 'necromancer',
        radius: 0.3,
        chaseMetersPerSecond: 2,
        strollMetersPerSecond: 1,
        aggroRadius: 6,
        leashMeters: 0,
        respawnSeconds: 600,
        health: 900,
        strikeSeconds: 2,
        hitChance: 0.7,
        damage: 24,
        balanceDamage: 12,
        bounty: 200,
      },
    });
    expect(monsterKind('ghost')).toBe(MONSTER_KINDS.ghost);
  });

  it('holds every kind to the speed rules', () => {
    for (const id of MONSTER_KIND_IDS) {
      const { chaseMetersPerSecond, strollMetersPerSecond } = monsterKind(id);
      expect(chaseMetersPerSecond, id).toBeLessThan(gaitMetersPerSecond('run'));
      expect(strollMetersPerSecond, id).toBeGreaterThan(0);
      expect(strollMetersPerSecond, id).toBeLessThan(chaseMetersPerSecond);
    }
    expect(monsterKind('wolf').chaseMetersPerSecond).toBeGreaterThan(monsterKind('boar').chaseMetersPerSecond);
    expect(monsterKind('boar').chaseMetersPerSecond).toBeGreaterThan(monsterKind('bogey').chaseMetersPerSecond);
  });

  /** A trophy's name and a bounty's lines are catalog keys the client renders, so a line swapped with another kind's would name the wrong nightmare. */
  it('pins the trophy and the bounty lines of each kind', () => {
    expect(TROPHIES).toEqual({
      ghost: 'Ghostly Wisp',
      'petal-wisp': 'Wisp Petal',
      'meadow-hare': "Hare's Foot",
      'field-bee': 'Bee Sting',
      'bloom-mantis': 'Mantis Hook',
      'nettle-sprite': 'Nettle Barb',
      'blossom-stag': 'Blossom Antler Tip',
      werewolf: 'Werewolf Tuft',
      'hive-guard': 'Guard Mandible',
      'wax-golem': 'Wax Core',
      'comb-drone': 'Wax Plate',
      'hive-queen': "Queen's Crown",
      'orchard-crow': 'Crow Feather',
      'melt-newt': 'Newt Crest',
      'mud-toad': 'Wart Stone',
      'bud-shaman': "Shaman's Bud",
      'lantern-moth': 'Eyespot Scale',
      'troll-raider': 'Troll Tusk',
      'thorn-warden': "Warden's Thorn",
      'moss-troll': 'Moss Cap',
      'plume-warden': 'Plume',
      'bloom-thrall': "Thrall's Briar",
      'strangler-vine': 'Vine Nectary',
      ver: 'Heartbloom',
      wolf: "Wolf's Fang",
      boar: "Boar's Tusk",
      bogey: "Bogey's Knot",
      'skeleton-minion': 'Old Bone',
      'skeleton-warrior': 'Cracked Skull',
      necromancer: "Necromancer's Sigil",
    });
    expect(BOUNTY_KINDS).toEqual({
      ghost: { driveOff: 'Drive off %@ Ghosts there.', collect: 'Gather %@ Ghostly Wisps from Ghosts.' },
      'petal-wisp': { driveOff: 'Drive off %@ Petal Wisps there.', collect: 'Gather %@ Wisp Petals from Petal Wisps.' },
      'meadow-hare': { driveOff: 'Drive off %@ Meadow Hares there.', collect: "Gather %@ Hare's Feet from Meadow Hares." },
      'field-bee': { driveOff: 'Drive off %@ Field Bees there.', collect: 'Gather %@ Bee Stings from Field Bees.' },
      'bloom-mantis': { driveOff: 'Drive off %@ Bloom Mantises there.', collect: 'Gather %@ Mantis Hooks from Bloom Mantises.' },
      'nettle-sprite': { driveOff: 'Drive off %@ Nettle Sprites there.', collect: 'Gather %@ Nettle Barbs from Nettle Sprites.' },
      'blossom-stag': { driveOff: 'Drive off %@ Blossom Stags there.', collect: 'Gather %@ Blossom Antler Tips from Blossom Stags.' },
      werewolf: { driveOff: 'Drive off %@ Werewolves there.', collect: 'Gather %@ Werewolf Tufts from Werewolves.' },
      'hive-guard': { driveOff: 'Drive off %@ Hive Guards there.', collect: 'Gather %@ Guard Mandibles from Hive Guards.' },
      'wax-golem': { driveOff: 'Drive off %@ Wax Golems there.', collect: 'Gather %@ Wax Cores from Wax Golems.' },
      'comb-drone': { driveOff: 'Drive off %@ Comb Drones there.', collect: 'Gather %@ Wax Plates from Comb Drones.' },
      'orchard-crow': { driveOff: 'Drive off %@ Orchard Crows there.', collect: 'Gather %@ Crow Feathers from Orchard Crows.' },
      'melt-newt': { driveOff: 'Drive off %@ Melt Newts there.', collect: 'Gather %@ Newt Crests from Melt Newts.' },
      'mud-toad': { driveOff: 'Drive off %@ Mud Toads there.', collect: 'Gather %@ Wart Stones from Mud Toads.' },
      'bud-shaman': { driveOff: 'Drive off %@ Bud Shamans there.', collect: "Gather %@ Shaman's Buds from Bud Shamans." },
      'lantern-moth': { driveOff: 'Drive off %@ Lantern Moths there.', collect: 'Gather %@ Eyespot Scales from Lantern Moths.' },
      'troll-raider': { driveOff: 'Drive off %@ Troll Raiders there.', collect: 'Gather %@ Troll Tusks from Troll Raiders.' },
      'thorn-warden': { driveOff: 'Drive off %@ Thorn Wardens there.', collect: "Gather %@ Warden's Thorns from Thorn Wardens." },
      'moss-troll': { driveOff: 'Drive off %@ Moss Trolls there.', collect: 'Gather %@ Moss Caps from Moss Trolls.' },
      'plume-warden': { driveOff: 'Drive off %@ Plume Wardens there.', collect: 'Gather %@ Plumes from Plume Wardens.' },
      'bloom-thrall': { driveOff: 'Drive off %@ Bloom Thralls there.', collect: "Gather %@ Thrall's Briars from Bloom Thralls." },
      'strangler-vine': { driveOff: 'Drive off %@ Strangler Vines there.', collect: 'Gather %@ Vine Nectaries from Strangler Vines.' },
      wolf: { driveOff: 'Drive off %@ Wolves there.', collect: "Gather %@ Wolf's Fangs from Wolves." },
      boar: { driveOff: 'Drive off %@ Boars there.', collect: "Gather %@ Boar's Tusks from Boars." },
      bogey: { driveOff: 'Drive off %@ Bogeys there.', collect: "Gather %@ Bogey's Knots from Bogeys." },
      'skeleton-minion': { driveOff: 'Drive off %@ Skeletons there.', collect: 'Gather %@ Old Bones from Skeletons.' },
      'skeleton-warrior': { driveOff: 'Drive off %@ Skeleton Warriors there.', collect: 'Gather %@ Cracked Skulls from Skeleton Warriors.' },
    });
    expect(BOUNTY_KINDS_FOR_ONE).toEqual({
      ghost: { driveOff: 'Drive off a Ghost there.', collect: 'Gather a Ghostly Wisp from Ghosts.' },
      'petal-wisp': { driveOff: 'Drive off a Petal Wisp there.', collect: 'Gather a Wisp Petal from Petal Wisps.' },
      'meadow-hare': { driveOff: 'Drive off a Meadow Hare there.', collect: "Gather a Hare's Foot from Meadow Hares." },
      'field-bee': { driveOff: 'Drive off a Field Bee there.', collect: 'Gather a Bee Sting from Field Bees.' },
      'bloom-mantis': { driveOff: 'Drive off a Bloom Mantis there.', collect: 'Gather a Mantis Hook from Bloom Mantises.' },
      'nettle-sprite': { driveOff: 'Drive off a Nettle Sprite there.', collect: 'Gather a Nettle Barb from Nettle Sprites.' },
      'blossom-stag': { driveOff: 'Drive off a Blossom Stag there.', collect: 'Gather a Blossom Antler Tip from Blossom Stags.' },
      werewolf: { driveOff: 'Drive off a Werewolf there.', collect: 'Gather a Werewolf Tuft from Werewolves.' },
      'hive-guard': { driveOff: 'Drive off a Hive Guard there.', collect: 'Gather a Guard Mandible from Hive Guards.' },
      'wax-golem': { driveOff: 'Drive off a Wax Golem there.', collect: 'Gather a Wax Core from Wax Golems.' },
      'comb-drone': { driveOff: 'Drive off a Comb Drone there.', collect: 'Gather a Wax Plate from Comb Drones.' },
      'orchard-crow': { driveOff: 'Drive off an Orchard Crow there.', collect: 'Gather a Crow Feather from Orchard Crows.' },
      'melt-newt': { driveOff: 'Drive off a Melt Newt there.', collect: 'Gather a Newt Crest from Melt Newts.' },
      'mud-toad': { driveOff: 'Drive off a Mud Toad there.', collect: 'Gather a Wart Stone from Mud Toads.' },
      'bud-shaman': { driveOff: 'Drive off a Bud Shaman there.', collect: "Gather a Shaman's Bud from Bud Shamans." },
      'lantern-moth': { driveOff: 'Drive off a Lantern Moth there.', collect: 'Gather an Eyespot Scale from Lantern Moths.' },
      'troll-raider': { driveOff: 'Drive off a Troll Raider there.', collect: 'Gather a Troll Tusk from Troll Raiders.' },
      'thorn-warden': { driveOff: 'Drive off a Thorn Warden there.', collect: "Gather a Warden's Thorn from Thorn Wardens." },
      'moss-troll': { driveOff: 'Drive off a Moss Troll there.', collect: 'Gather a Moss Cap from Moss Trolls.' },
      'plume-warden': { driveOff: 'Drive off a Plume Warden there.', collect: 'Gather a Plume from Plume Wardens.' },
      'bloom-thrall': { driveOff: 'Drive off a Bloom Thrall there.', collect: "Gather a Thrall's Briar from Bloom Thralls." },
      'strangler-vine': { driveOff: 'Drive off a Strangler Vine there.', collect: 'Gather a Vine Nectary from Strangler Vines.' },
      wolf: { driveOff: 'Drive off a Wolf there.', collect: "Gather a Wolf's Fang from Wolves." },
      boar: { driveOff: 'Drive off a Boar there.', collect: "Gather a Boar's Tusk from Boars." },
      bogey: { driveOff: 'Drive off a Bogey there.', collect: "Gather a Bogey's Knot from Bogeys." },
      'skeleton-minion': { driveOff: 'Drive off a Skeleton there.', collect: 'Gather an Old Bone from Skeletons.' },
      'skeleton-warrior': { driveOff: 'Drive off a Skeleton Warrior there.', collect: 'Gather a Cracked Skull from Skeleton Warriors.' },
    });
  });

  /** A spawn of a boss's kind spawns a boss, so a kind renamed out of this table would come back as an ordinary nightmare. */
  it('pins the bosses', () => {
    expect(Object.keys(BOSS_MOVES)).toEqual(['hive-queen', 'ver', 'necromancer']);
    expect(bossMoves('necromancer')).toBe(BOSS_MOVES.necromancer);
    expect(bossMoves('skeleton-minion')).toBeUndefined();
  });

  /** A kind only a boss brings into its fight pays, drops, and counts for nothing, so a kind dropped from this list would pay out every time its boss brings one. */
  it('pins the summons, each one a rotation boss brings into its fight', () => {
    expect(SUMMONED_KINDS).toEqual(['nurse-bee', 'thornling']);
    expect(Object.values(BOSS_MOVES).flatMap((moves) => (moves.schedule === 'rotation' ? bossSummons(moves) : []))).toEqual(SUMMONED_KINDS);
    expect(isSummonedKindId('thornling')).toBe(true);
    expect(isSummonedKindId('skeleton-minion')).toBe(false);
  });

  /** Both sides read a telegraph's area and seconds from this table, so a change to one is a wire break. */
  it('pins the telegraphs', () => {
    expect(TELEGRAPHS).toEqual({
      wail: { area: { shape: 'circle', radius: 4 }, seconds: 2.5, damage: 45, balanceDamage: 15 },
      sting: { area: { shape: 'line', length: 7, halfWidth: 0.9 }, seconds: 2, damage: 28, balanceDamage: 12 },
      'wing-gust': { area: { shape: 'circle', radius: 3 }, seconds: 4, damage: 22, balanceDamage: 15 },
      choke: { area: { shape: 'circle', radius: 3.5 }, seconds: 4, damage: 40, balanceDamage: 15 },
      bloom: { area: { shape: 'ring', innerRadius: 2.5, radius: 8 }, seconds: 3.5, damage: 45, balanceDamage: 15 },
      bud: { area: { shape: 'circle', radius: 1.5 }, seconds: 11, damage: 0, balanceDamage: 0 },
    });
  });

  it('pins the hours a monster spawn may keep to', () => {
    expect(SPAWN_HOURS).toEqual(['night']);
  });

  /** A trait id travels on an elite's `entity` frame, and its effect id on the `effects` frames. */
  it('pins the elite traits', () => {
    expect(ELITE_TRAIT_IDS).toEqual(['stony', 'shielded']);
    expect(ELITE_TRAITS).toEqual({
      stony: {
        effectId: 'stony',
        names: {
          ghost: 'Stony Ghost',
          'petal-wisp': 'Stony Petal Wisp',
          'meadow-hare': 'Stony Meadow Hare',
          'field-bee': 'Stony Field Bee',
          'bloom-mantis': 'Stony Bloom Mantis',
          'nettle-sprite': 'Stony Nettle Sprite',
          'blossom-stag': 'Stony Blossom Stag',
          werewolf: 'Stony Werewolf',
          'hive-guard': 'Stony Hive Guard',
          'wax-golem': 'Stony Wax Golem',
          'comb-drone': 'Stony Comb Drone',
          'orchard-crow': 'Stony Orchard Crow',
          'melt-newt': 'Stony Melt Newt',
          'mud-toad': 'Stony Mud Toad',
          'bud-shaman': 'Stony Bud Shaman',
          'lantern-moth': 'Stony Lantern Moth',
          'troll-raider': 'Stony Troll Raider',
          'thorn-warden': 'Stony Thorn Warden',
          'moss-troll': 'Stony Moss Troll',
          'plume-warden': 'Stony Plume Warden',
          'bloom-thrall': 'Stony Bloom Thrall',
          'strangler-vine': 'Stony Strangler Vine',
          wolf: 'Stony Wolf',
          boar: 'Stony Boar',
          bogey: 'Stony Bogey',
          'skeleton-minion': 'Stony Skeleton',
          'skeleton-warrior': 'Stony Skeleton Warrior',
        },
      },
      shielded: {
        effectId: 'shielded',
        renewSeconds: 8,
        names: {
          ghost: 'Shielded Ghost',
          'petal-wisp': 'Shielded Petal Wisp',
          'meadow-hare': 'Shielded Meadow Hare',
          'field-bee': 'Shielded Field Bee',
          'bloom-mantis': 'Shielded Bloom Mantis',
          'nettle-sprite': 'Shielded Nettle Sprite',
          'blossom-stag': 'Shielded Blossom Stag',
          werewolf: 'Shielded Werewolf',
          'hive-guard': 'Shielded Hive Guard',
          'wax-golem': 'Shielded Wax Golem',
          'comb-drone': 'Shielded Comb Drone',
          'orchard-crow': 'Shielded Orchard Crow',
          'melt-newt': 'Shielded Melt Newt',
          'mud-toad': 'Shielded Mud Toad',
          'bud-shaman': 'Shielded Bud Shaman',
          'lantern-moth': 'Shielded Lantern Moth',
          'troll-raider': 'Shielded Troll Raider',
          'thorn-warden': 'Shielded Thorn Warden',
          'moss-troll': 'Shielded Moss Troll',
          'plume-warden': 'Shielded Plume Warden',
          'bloom-thrall': 'Shielded Bloom Thrall',
          'strangler-vine': 'Shielded Strangler Vine',
          wolf: 'Shielded Wolf',
          boar: 'Shielded Boar',
          bogey: 'Shielded Bogey',
          'skeleton-minion': 'Shielded Skeleton',
          'skeleton-warrior': 'Shielded Skeleton Warrior',
        },
      },
    });
    expect(isEliteTraitId('stony')).toBe(true);
    expect(isEliteTraitId('toString')).toBe(false);
  });

  /** A teaching id is stored with every rank a character holds, beside the character's one role. */
  it('pins the teachings with their roles', () => {
    expect(Object.fromEntries(TEACHING_IDS.map((id) => [id, TEACHINGS[id].role]))).toEqual({
      strike: 'fighter',
      guard: 'fighter',
      'follow-through': 'fighter',
      'balance-recovery': 'fighter',
      toughening: 'fighter',
      cleave: 'fighter',
      challenge: 'fighter',
      brace: 'fighter',
      lunge: 'fighter',
      rally: 'fighter',
      touch: 'healer',
      depth: 'healer',
      'drawing-back': 'healer',
      'spirit-deepening': 'healer',
      'deep-mend': 'healer',
      renewal: 'healer',
      radiance: 'healer',
      calm: 'healer',
      ward: 'mystic',
      weaken: 'mystic',
      bind: 'mystic',
      'dream-bolt': 'mystic',
      veil: 'mystic',
      'sense-the-fallen': 'mystic',
      'mystic-spirit-deepening': 'mystic',
    });
    expect(FIRST_TEACHING).toEqual({ fighter: 'strike', healer: 'touch', mystic: 'ward' });
  });

  it('pins the ability each teaching teaches', () => {
    expect(Object.fromEntries(TEACHING_IDS.flatMap((id) => (teaching(id).ability === undefined ? [] : [[id, teaching(id).ability]])))).toEqual({
      cleave: 'cleave',
      challenge: 'challenge',
      brace: 'brace',
      lunge: 'lunge',
      rally: 'rally',
      'deep-mend': 'deep-mend',
      renewal: 'renewal',
      radiance: 'radiance',
      calm: 'calm',
      ward: 'ward',
      weaken: 'weaken',
      bind: 'bind',
      'dream-bolt': 'dream-bolt',
      veil: 'veil',
    });
  });

  /** Each step's text is a catalog key the client renders, so a text swapped with another step's would promise the wrong bonus. */
  it("pins each role's set steps and each of its sets' titles", () => {
    expect(SET_BONUSES).toEqual({
      fighter: [
        { pieces: 2, textKey: 'Cleave strikes each nightmare a fifth harder.', sets: { cleaveShare: 1.2 } },
        { pieces: 4, textKey: 'Brace lasts 2 s longer.', sets: { bracedSeconds: 2 } },
        { pieces: 6, textKey: "Lunge's cooldown is a third shorter, and each Lunge gives back 10 Balance.", sets: { lungeCooldown: 2 / 3, lungeBalance: 10 } },
      ],
      healer: [
        { pieces: 2, textKey: 'Renewal lasts 4 s longer.', sets: { renewingSeconds: 4 } },
        { pieces: 4, textKey: "Deep Mend's channel is a third shorter.", sets: { deepMendChannel: 2 / 3 } },
        { pieces: 6, textKey: 'Radiance heals a third more.', sets: { radianceHeal: 4 / 3 } },
      ],
      mystic: [
        { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
        { pieces: 4, textKey: 'Dream-Bolt harms a fifth more.', sets: { boltHarm: 1.2 } },
        { pieces: 6, textKey: 'Bind also Weakens its nightmare.', sets: { bindWeakens: true } },
      ],
    });
    expect(SET_TITLE_KEYS).toEqual({
      fighter: { 1: 'The Dawn Watch (%1$@/6)', 3: 'The Crypt Warden (%1$@/6)' },
      healer: { 1: 'The First Garden (%1$@/6)', 3: 'The Votive Flame (%1$@/6)' },
      mystic: { 1: 'The Green Oracle (%1$@/6)', 3: 'The Marsh Witch (%1$@/6)' },
    });
  });

  /** A `lucidity` frame carries a rank for each teaching held, and its decoder refuses more than the cap. */
  it('fits a rank of every teaching in one lucidity frame', () => {
    expect(TEACHING_IDS.length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxLucidityRanks);
  });

  /** An `effects` frame lists each effect its holder holds, and a `cooldowns` frame each cooldown running; their decoders refuse more than the caps. */
  it("fits every effect in one effects frame and every ability's cooldown in one cooldowns frame", () => {
    expect(Object.keys(EFFECTS).length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxEntityEffects);
    expect(Object.keys(ABILITIES).length).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxAbilityCooldowns);
  });

  /** A quest's id is persisted with the progress of each of its objectives, which means something only against the kind of objective it counts. */
  it('pins every quest by id with the kinds of its objectives, and the trial and gate each names', () => {
    expect(Object.fromEntries(Object.entries(QUESTS).map(([id, quest]) => [id, quest.objectives.map((objective) => objective.kind)]))).toEqual({
      'fighter-trial': ['driveOff'],
      'healer-trial': ['reach'],
      'mystic-trial': ['reach', 'reach', 'reach'],
      'follow-through-task': ['driveOff'],
      'drawing-back-task': ['mend'],
      'newcomer-errand': ['visit', 'visit', 'visit', 'visit', 'reach'],
      'east-of-the-gate': ['visit'],
      'word-for-memor-fighter': ['visit'],
      'word-for-memor-healer': ['visit'],
      'word-for-memor-mystic': ['visit'],
      'the-first-green': ['driveOff'],
      'a-word-to-the-orchards': ['visit'],
      'the-swollen-comb': ['driveOff', 'collect'],
      'the-queen-in-the-comb': ['driveOff'],
      'what-the-thaw-carries': ['driveOff'],
      'the-strangled-town': ['driveOff', 'driveOff'],
      'into-the-bloom': ['collect'],
      'soothing-ver': ['driveOff'],
      'half-remembered': ['reach', 'reach', 'reach'],
      'hares-on-the-road': ['collect'],
      'the-mantis-in-the-clover': ['driveOff'],
      'what-walks-at-night': ['driveOff'],
      'the-stag-in-bloom': ['driveOff'],
      'comb-by-comb': ['driveOff'],
      'crows-in-the-rows': ['driveOff'],
      'toads-at-the-ford': ['driveOff'],
      'woken-too-early': ['driveOff'],
      'tusks-for-the-bridge': ['collect'],
      'moths-at-the-lamps': ['driveOff'],
      'strangled-paths': ['driveOff'],
      'restless-graves': ['driveOff'],
      'cracked-skulls': ['collect'],
      'into-the-crypt': ['driveOff'],
    });
    expect(TRIAL_QUESTS).toEqual({ fighter: 'fighter-trial', healer: 'healer-trial', mystic: 'mystic-trial' });
    const gated = TEACHING_IDS.filter((id) => teaching(id).gate !== undefined);
    expect(Object.fromEntries(gated.map((id) => [id, teaching(id).gate]))).toEqual({
      'follow-through': 'follow-through-task',
      'drawing-back': 'drawing-back-task',
    });
  });

  it('names only its own teachings in what a teaching needs, each of the same role', () => {
    for (const id of TEACHING_IDS) {
      const needs = teaching(id).needs;
      if (needs === undefined) continue;
      expect(isTeachingId(needs.teachingId) && teaching(needs.teachingId).role).toBe(teaching(id).role);
    }
  });

  it('pins how far each kind of speech carries', () => {
    expect(SPEECH).toEqual({
      whisper: { clearMeters: 1.5, reachMeters: 3 },
      say: { clearMeters: 6, reachMeters: 12 },
      yell: { clearMeters: 40, reachMeters: 80 },
      doorMuffleMeters: 44,
    });
  });

  it('pins the pace a speaker is held to', () => {
    expect(SPEECH_PACE).toEqual({ burst: 8, perSecond: 1 });
  });

  it('pins the ways one dreamer moves another', () => {
    expect(MOVE_KINDS).toEqual(['swap', 'push', 'drag']);
    expect(MOVE_KINDS.every(isMoveKind)).toBe(true);
    expect(['letGo', 'wave', 'Swap'].some(isMoveKind)).toBe(false);
  });

  it('pins whom a dialog step can be for', () => {
    expect(LISTENER_ROLES).toEqual(['none', 'own', 'other']);
    expect(QUEST_STANDINGS).toEqual(['offered', 'held', 'done']);
  });

  /** The sound registry names each cue's variation, each fixed cue, and each fall cue by these, so a renamed member would orphan its binding. */
  it('pins the sound variations, the fixed cues, and the fall cues', () => {
    expect(SOUND_VARIATIONS).toEqual(['pitch', 'level', 'none']);
    expect(FIXED_CUES).toEqual([
      'swing',
      'block-wood',
      'body-fall',
      'ability-ward-absorb',
      'ability-ward-break',
      'ability-deep-mend-cast',
      'ability-healer-raise',
      'ability-healer-raise-cast',
      'ability-dream-bolt-flight',
      'ability-dream-bolt-impact',
      'ability-mend-tick',
      'ability-renewal-tick',
      'ui-open',
      'ui-close',
      'ui-error',
      'ui-coin',
      'ui-pickup',
      'ui-drop',
      'ui-quest-accept',
      'ui-quest-ready',
      'ui-quest-complete',
      'ui-learn',
      'ui-rank-up',
    ]);
    expect(FALL_CUES).toEqual(['drop-thorn-spear', 'drop-plume-sword', 'drop-raider-club', 'wing-hive-guard-death']);
  });

  /** The derived cue ids are spelled from these, and the registry's `equip` and `monsters` name them, so a renamed member would orphan its cues and entries. */
  it('pins the vocabularies the derived cues are spelled from', () => {
    expect(EQUIP_KINDS).toEqual(['blade', 'club', 'mace', 'axe', 'shield', 'armor', 'jewel']);
    expect(HIT_CLASSES).toEqual(['blade', 'blunt']);
    expect(MONSTER_MATERIALS).toEqual(['flesh', 'bone', 'wood', 'ethereal']);
    expect(MONSTER_BLOWS).toEqual(['bite', 'tusk', 'branch', 'blade', 'spectral']);
    expect(CREATURE_CRIES).toEqual(['aggro', 'attack', 'hurt', 'death']);
    expect(BOSS_SOUND_MOMENTS).toEqual(['spent', 'feed', 'jelly', 'full-bloom', 'bud-swell', 'bud-opened', 'bud-burst']);
    expect(FOOTSTEP_SURFACES).toEqual(['grass', 'stone', 'wood']);
  });

  it('gives every gait a speed', () => {
    expect(GAITS.map(gaitMetersPerSecond)).toEqual([1, 2, 3]);
  });

  it('pins how much travel the movement allowance holds', () => {
    expect(MOVE_ALLOWANCE_SECONDS).toBe(2);
  });
});

/** Both sides of the movement check read these, so their values are pinned, not only their use. */
describe('constants', () => {
  it('are pinned to their literal values', () => {
    expect(SOMNIO_CONSTANTS).toEqual({
      playerRadius: 0.3,
      npcRadius: 0.3,
      pathTolerance: 0.01,
      maxStepHeight: 0.3,
      doorTriggerDepth: 0.58,
      speakingDistance: 2,
      doorUseSlack: 1,
      maxSectorNPCs: 4096,
      maxSectorMonsterSpawns: 4096,
      maxSpawnAlive: 16,
      maxSpawnRoutePoints: 32,
      maxSpawnRespawnSeconds: 3600,
      npcDialogLineGraphemes: 100,
      npcDialogNameGraphemes: 12,
      maxNPCDialogSteps: 32,
      npcDialogSkipFloorSeconds: 1,
      npcGreetingPauseSeconds: 30,
      minOutdoorSectorExtent: 16,
      speechBubbleWidthPixels: 156,
      speechBubbleFontSize: 10,
      speechReadBaseSeconds: 1,
      speechReadGraphemesPerSecond: 15,
      speechReadMinSeconds: 3,
      maxSectorFileBytes: 16_777_216,
    });
  });
});
