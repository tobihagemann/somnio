import { GAITS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../src/abilities.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { EFFECTS } from '../src/effects.ts';
import { MOVE_ALLOWANCE_SECONDS, gaitMetersPerSecond } from '../src/gait.ts';
import { AFFIXES, rollItem } from '../src/affixes.ts';
import { BOUNTY_KINDS } from '../src/bounties.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { BASE_ITEMS, BRACELET_SLOTS, NEUTRAL_RARITIES, SET_TIERS, TIERS } from '../src/items.ts';
import { SEASONS } from '../src/lands.ts';
import { FIRST_TEACHING, TEACHINGS, TEACHING_IDS, TRIAL_QUESTS, isTeachingId, teaching } from '../src/lucidity.ts';
import { BOSS_MOVES, ELITE_TRAITS, ELITE_TRAIT_IDS, MONSTER_KINDS, MONSTER_KIND_IDS, bossMoves, isEliteTraitId, monsterKind } from '../src/monsterKinds.ts';
import { MOVE_KINDS, isMoveKind } from '../src/moves.ts';
import { LISTENER_ROLES, QUEST_STANDINGS } from '../src/npcDialog.ts';
import { PEOPLES } from '../src/people.ts';
import { QUESTS, TROPHIES } from '../src/quests.ts';
import { SPAWN_HOURS } from '../src/sector.ts';
import { SET_BONUSES, SET_TITLE_KEYS } from '../src/sets.ts';
import {
  CREATURE_CRIES,
  EQUIP_KINDS,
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
    expect(SET_TIERS).toEqual([3]);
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
        lineLabelKeys: { fighter: { 3: 'Grave Iron Kettle Helm' }, healer: { 3: 'Linen Wimple' }, mystic: { 3: 'Marsh Witch Hat' } },
        slot: 'head',
        tier: 1,
        value: 25,
        implicit: { spiritRecovery: 5 },
      },
      shoulders: {
        tierLabelKeys: { 1: 'Courier Shoulders', 2: 'Leaf Shoulder', 3: 'Ferry Guards', 4: 'Pelt Guards', 5: "Navigator's Epaulets" },
        lineLabelKeys: { fighter: { 3: 'Crypt Pauldrons' }, healer: { 3: 'Vigil Shoulders' }, mystic: { 3: 'Marsh Shoulders' } },
        slot: 'shoulders',
        tier: 1,
        value: 40,
        implicit: { balanceRecovery: 10 },
      },
      tunic: {
        tierLabelKeys: { 1: 'Courier Tunic', 2: 'Trail Cape', 3: "Ferryman's Raincoat", 4: "Trapper's Baldric", 5: 'Shore Coat' },
        lineLabelKeys: { fighter: { 3: 'Burial Hauberk' }, healer: { 3: 'Vigil Stole' }, mystic: { 3: 'Marsh Veil' } },
        slot: 'chest',
        tier: 1,
        value: 50,
        implicit: { guard: 3 },
      },
      gloves: {
        tierLabelKeys: { 1: 'Dispatch Gloves', 2: 'Bark-Grip Gloves', 3: 'Reedwork Gloves', 4: 'Hide Mitts', 5: "Sailmaker's Gloves" },
        lineLabelKeys: { fighter: { 3: 'Crypt Gauntlets' }, healer: { 3: 'Votive Gloves' }, mystic: { 3: 'Candle Gloves' } },
        slot: 'hands',
        tier: 1,
        value: 25,
        implicit: { swingSpeed: 4 },
      },
      trousers: {
        tierLabelKeys: { 1: 'Field Pants', 2: 'Brush Pants', 3: 'Wader Pants', 4: 'Trail Leathers', 5: 'Storm Pants' },
        lineLabelKeys: { fighter: { 3: 'Crypt Chausses' }, healer: { 3: 'Vigil Pants' }, mystic: { 3: 'Marsh Pants' } },
        slot: 'legs',
        tier: 1,
        value: 40,
        implicit: { healthMax: 6 },
      },
      boots: {
        tierLabelKeys: { 1: 'Trail Boots', 2: 'Leaf Gaiters', 3: 'Fen Boots', 4: 'Climbing Boots', 5: 'Deck Boots' },
        lineLabelKeys: { fighter: { 3: 'Crypt Sabatons' }, healer: { 3: 'Chapel Boots' }, mystic: { 3: 'Marsh Boots' } },
        slot: 'feet',
        tier: 1,
        value: 25,
        implicit: { balanceMax: 5 },
      },
      amulet: {
        tierLabelKeys: { 1: 'Wheat-Ear Pendant', 2: 'Beech Leaf', 3: 'Lantern Cage', 4: 'Bear Claw', 5: 'Compass Rose' },
        lineLabelKeys: { fighter: { 3: 'Portcullis' }, healer: { 3: 'Votive Candle' }, mystic: { 3: 'Marsh Eye' } },
        slot: 'neck',
        tier: 1,
        value: 70,
        implicit: { spiritMax: 5 },
      },
      bracelet: {
        tierLabelKeys: { 1: 'Dispatch Wristband', 2: 'Maple Twig', 3: 'Reed Knot', 4: 'Antler Tine', 5: 'Sounding Weight' },
        lineLabelKeys: { fighter: { 3: 'Crypt Grille' }, healer: { 3: 'Wax Taper' }, mystic: { 3: 'Reed Eye' } },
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
    expect(MONSTER_KIND_IDS).toEqual(['ghost', 'wolf', 'boar', 'bogey', 'skeleton-minion', 'skeleton-warrior', 'necromancer']);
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
      wolf: "Wolf's Fang",
      boar: "Boar's Tusk",
      bogey: "Bogey's Knot",
      'skeleton-minion': 'Old Bone',
      'skeleton-warrior': 'Cracked Skull',
      necromancer: "Necromancer's Sigil",
    });
    expect(BOUNTY_KINDS).toEqual({
      ghost: { driveOff: 'Drive off %@ Ghosts there.', collect: 'Gather %@ Ghostly Wisps from Ghosts.' },
      wolf: { driveOff: 'Drive off %@ Wolves there.', collect: "Gather %@ Wolf's Fangs from Wolves." },
      boar: { driveOff: 'Drive off %@ Boars there.', collect: "Gather %@ Boar's Tusks from Boars." },
      bogey: { driveOff: 'Drive off %@ Bogeys there.', collect: "Gather %@ Bogey's Knots from Bogeys." },
      'skeleton-minion': { driveOff: 'Drive off %@ Skeletons there.', collect: 'Gather %@ Old Bones from Skeletons.' },
      'skeleton-warrior': { driveOff: 'Drive off %@ Skeleton Warriors there.', collect: 'Gather %@ Cracked Skulls from Skeleton Warriors.' },
    });
  });

  /** A spawn of a boss's kind spawns a boss, so a kind renamed out of this table would come back as an ordinary nightmare. */
  it('pins the bosses', () => {
    expect(Object.keys(BOSS_MOVES)).toEqual(['necromancer']);
    expect(bossMoves('necromancer')).toBe(BOSS_MOVES.necromancer);
    expect(bossMoves('skeleton-minion')).toBeUndefined();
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
      fighter: { 3: "Fighters' Set (%1$@/6)" },
      healer: { 3: "Healers' Set (%1$@/6)" },
      mystic: { 3: "Mystics' Set (%1$@/6)" },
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
      'word-for-memor-fighter': ['visit'],
      'word-for-memor-healer': ['visit'],
      'word-for-memor-mystic': ['visit'],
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

  /** The sound registry names each cue's variation and each fixed cue by these, so a renamed member would orphan its binding. */
  it('pins the sound variations and the fixed cues', () => {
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
  });

  /** The derived cue ids are spelled from these, and the registry's `equip` and `monsters` name them, so a renamed member would orphan its cues and entries. */
  it('pins the vocabularies the derived cues are spelled from', () => {
    expect(EQUIP_KINDS).toEqual(['blade', 'club', 'mace', 'axe', 'shield', 'armor', 'jewel']);
    expect(HIT_CLASSES).toEqual(['blade', 'blunt']);
    expect(MONSTER_MATERIALS).toEqual(['flesh', 'bone', 'wood', 'ethereal']);
    expect(MONSTER_BLOWS).toEqual(['bite', 'tusk', 'branch', 'blade', 'spectral']);
    expect(CREATURE_CRIES).toEqual(['aggro', 'attack', 'hurt', 'death']);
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
