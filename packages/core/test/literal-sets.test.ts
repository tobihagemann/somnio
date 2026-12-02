import { GAITS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { describe, expect, it } from 'vitest';
import { ABILITIES } from '../src/abilities.ts';
import { SOMNIO_CONSTANTS } from '../src/constants.ts';
import { EFFECTS } from '../src/effects.ts';
import { MOVE_ALLOWANCE_SECONDS, gaitMetresPerSecond } from '../src/gait.ts';
import { AFFIXES, rollItem } from '../src/affixes.ts';
import { BOUNTY_KINDS } from '../src/bounties.ts';
import { hashString, seededSequence } from '../src/hash.ts';
import { BASE_ITEMS, BRACELET_SLOTS, NEUTRAL_RARITIES, SET_TIERS, TIERS } from '../src/items.ts';
import { FIRST_TEACHING, TEACHINGS, TEACHING_IDS, TRIAL_QUESTS, isTeachingId, teaching } from '../src/lucidity.ts';
import { BOSS_MOVES, ELITE_TRAITS, ELITE_TRAIT_IDS, MONSTER_KINDS, MONSTER_KIND_IDS, bossMoves, isEliteTraitId, monsterKind } from '../src/monsterKinds.ts';
import { MOVE_KINDS, isMoveKind } from '../src/moves.ts';
import { LISTENER_ROLES, QUEST_STANDINGS } from '../src/npcDialog.ts';
import { PEOPLES } from '../src/people.ts';
import { QUESTS, TROPHIES } from '../src/quests.ts';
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
      sword: { labelKey: 'Short sword', slot: 'mainHand', tier: 1, value: 150, weapon: { damage: 11, balanceCost: 24 } },
      mace: { labelKey: 'Mace', slot: 'mainHand', tier: 1, value: 240, weapon: { damage: 14, balanceCost: 32 } },
      buckler: { labelKey: 'Buckler', slot: 'offHand', tier: 1, value: 40, implicit: { guard: 2 } },
      shield: { labelKey: 'Round shield', slot: 'offHand', tier: 1, value: 90, implicit: { guard: 4 } },
      moonstone: { labelKey: 'Moonstone', slot: 'offHand', tier: 1, value: 0, trialOnly: true },
      wand: { labelKey: 'Wand', slot: 'offHand', tier: 1, value: 80, focus: true },
      'bone-dagger': { labelKey: 'Bone dagger', slot: 'mainHand', tier: 3, value: 150, weapon: { damage: 10, balanceCost: 12 } },
      sabre: { labelKey: 'Sabre', slot: 'mainHand', tier: 3, value: 360, weapon: { damage: 18, balanceCost: 26 } },
      'war-axe': { labelKey: 'War axe', slot: 'mainHand', tier: 3, value: 600, weapon: { damage: 24, balanceCost: 36 } },
      'iron-buckler': { labelKey: 'Iron buckler', slot: 'offHand', tier: 3, value: 100, implicit: { guard: 5 } },
      'skull-shield': { labelKey: 'Skull shield', slot: 'offHand', tier: 3, value: 225, implicit: { guard: 9 } },
      'skull-staff': { labelKey: 'Skull staff', slot: 'offHand', tier: 3, value: 200, focus: true, implicit: { spiritMax: 10 } },
      cap: {
        tierLabelKeys: { 1: 'Courier straw hat', 2: "Forester's feather band", 3: 'Tarred reed brim', 4: "Trapper's hide band", 5: 'Oiled storm brim' },
        lineLabelKeys: { fighter: { 3: 'Grave iron kettle helm' }, healer: { 3: 'Linen wimple' }, mystic: { 3: 'Marsh witch hat' } },
        slot: 'head',
        tier: 1,
        value: 25,
        implicit: { spiritRecovery: 5 },
      },
      shoulders: {
        tierLabelKeys: { 1: 'Courier shoulders', 2: 'Leaf shoulder', 3: 'Ferry guards', 4: 'Pelt guards', 5: "Navigator's epaulettes" },
        lineLabelKeys: { fighter: { 3: 'Crypt pauldrons' }, healer: { 3: 'Vigil shoulders' }, mystic: { 3: 'Marsh shoulders' } },
        slot: 'shoulders',
        tier: 1,
        value: 40,
        implicit: { balanceRecovery: 10 },
      },
      tunic: {
        tierLabelKeys: { 1: 'Courier tunic', 2: 'Trail cape', 3: "Ferryman's raincoat", 4: "Trapper's baldric", 5: 'Shore coat' },
        lineLabelKeys: { fighter: { 3: 'Burial hauberk' }, healer: { 3: 'Vigil stole' }, mystic: { 3: 'Marsh veil' } },
        slot: 'chest',
        tier: 1,
        value: 50,
        implicit: { guard: 3 },
      },
      gloves: {
        tierLabelKeys: { 1: 'Dispatch gloves', 2: 'Bark-grip gloves', 3: 'Reedwork gloves', 4: 'Hide mitts', 5: "Sailmaker's gloves" },
        lineLabelKeys: { fighter: { 3: 'Crypt gauntlets' }, healer: { 3: 'Votive gloves' }, mystic: { 3: 'Candle gloves' } },
        slot: 'hands',
        tier: 1,
        value: 25,
        implicit: { swingSpeed: 4 },
      },
      trousers: {
        tierLabelKeys: { 1: 'Field trousers', 2: 'Brush trousers', 3: 'Wader trousers', 4: 'Trail leathers', 5: 'Storm trousers' },
        lineLabelKeys: { fighter: { 3: 'Crypt chausses' }, healer: { 3: 'Vigil trousers' }, mystic: { 3: 'Marsh trousers' } },
        slot: 'legs',
        tier: 1,
        value: 40,
        implicit: { healthMax: 6 },
      },
      boots: {
        tierLabelKeys: { 1: 'Trail boots', 2: 'Leaf gaiters', 3: 'Fen boots', 4: 'Climbing boots', 5: 'Deck boots' },
        lineLabelKeys: { fighter: { 3: 'Crypt sabatons' }, healer: { 3: 'Chapel boots' }, mystic: { 3: 'Marsh boots' } },
        slot: 'feet',
        tier: 1,
        value: 25,
        implicit: { balanceMax: 5 },
      },
      amulet: {
        tierLabelKeys: { 1: 'Wheat-ear pendant', 2: 'Beech leaf', 3: 'Lantern cage', 4: 'Bear claw', 5: 'Compass rose' },
        lineLabelKeys: { fighter: { 3: 'Portcullis' }, healer: { 3: 'Votive candle' }, mystic: { 3: 'Marsh eye' } },
        slot: 'neck',
        tier: 1,
        value: 70,
        implicit: { spiritMax: 5 },
      },
      bracelet: {
        tierLabelKeys: { 1: 'Dispatch wristband', 2: 'Maple twig', 3: 'Reed knot', 4: 'Antler tine', 5: 'Sounding weight' },
        lineLabelKeys: { fighter: { 3: 'Crypt grille' }, healer: { 3: 'Wax taper' }, mystic: { 3: 'Reed eye' } },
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
        nameKey: '%@ of Vigour',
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
        chaseMetresPerSecond: 2.4,
        strollMetresPerSecond: 1.2,
        aggroRadius: 3.84,
        leashMetres: 12,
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
        chaseMetresPerSecond: 2.8,
        strollMetresPerSecond: 1.4,
        aggroRadius: 4.2,
        leashMetres: 14,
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
        chaseMetresPerSecond: 2.3,
        strollMetresPerSecond: 1.15,
        aggroRadius: 3.6,
        leashMetres: 13,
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
        chaseMetresPerSecond: 1.9,
        strollMetresPerSecond: 0.95,
        aggroRadius: 4.5,
        leashMetres: 12,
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
        chaseMetresPerSecond: 2.6,
        strollMetresPerSecond: 1.3,
        aggroRadius: 4.5,
        leashMetres: 15,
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
        chaseMetresPerSecond: 2.2,
        strollMetresPerSecond: 1.1,
        aggroRadius: 4.5,
        leashMetres: 15,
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
        chaseMetresPerSecond: 2,
        strollMetresPerSecond: 1,
        aggroRadius: 6,
        leashMetres: 0,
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
      const { chaseMetresPerSecond, strollMetresPerSecond } = monsterKind(id);
      expect(chaseMetresPerSecond, id).toBeLessThan(gaitMetresPerSecond('run'));
      expect(strollMetresPerSecond, id).toBeGreaterThan(0);
      expect(strollMetresPerSecond, id).toBeLessThan(chaseMetresPerSecond);
    }
    expect(monsterKind('wolf').chaseMetresPerSecond).toBeGreaterThan(monsterKind('boar').chaseMetresPerSecond);
    expect(monsterKind('boar').chaseMetresPerSecond).toBeGreaterThan(monsterKind('bogey').chaseMetresPerSecond);
  });

  /** A trophy's name and a bounty's lines are catalog keys the client renders, so a line swapped with another kind's would name the wrong nightmare. */
  it('pins the trophy and the bounty lines of each kind', () => {
    expect(TROPHIES).toEqual({
      ghost: 'Ghostly wisp',
      wolf: "Wolf's fang",
      boar: "Boar's tusk",
      bogey: "Bogey's knot",
      'skeleton-minion': 'Old bone',
      'skeleton-warrior': 'Cracked skull',
      necromancer: "Necromancer's sigil",
    });
    expect(BOUNTY_KINDS).toEqual({
      ghost: { driveOff: 'Drive off %@ Ghosts there.', collect: 'Gather %@ ghostly wisps from Ghosts.' },
      wolf: { driveOff: 'Drive off %@ Wolves there.', collect: "Gather %@ wolf's fangs from Wolves." },
      boar: { driveOff: 'Drive off %@ Boars there.', collect: "Gather %@ boar's tusks from Boars." },
      bogey: { driveOff: 'Drive off %@ Bogeys there.', collect: "Gather %@ bogey's knots from Bogeys." },
      'skeleton-minion': { driveOff: 'Drive off %@ Skeletons there.', collect: 'Gather %@ old bones from Skeletons.' },
      'skeleton-warrior': { driveOff: 'Drive off %@ Skeleton Warriors there.', collect: 'Gather %@ cracked skulls from Skeleton Warriors.' },
    });
  });

  /** A spawn of a boss's kind spawns a boss, so a kind renamed out of this table would come back as an ordinary nightmare. */
  it('pins the bosses', () => {
    expect(Object.keys(BOSS_MOVES)).toEqual(['necromancer']);
    expect(bossMoves('necromancer')).toBe(BOSS_MOVES.necromancer);
    expect(bossMoves('skeleton-minion')).toBeUndefined();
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
  it("pins each role's set steps and title", () => {
    expect(SET_BONUSES).toEqual({
      fighter: [
        { pieces: 2, textKey: 'Cleave strikes each nightmare a fifth harder.', sets: { cleaveShare: 1.2 } },
        { pieces: 4, textKey: 'Brace lasts 2 s longer.', sets: { bracedSeconds: 2 } },
        { pieces: 6, textKey: "Lunge's cooldown is a third shorter, and each Lunge gives back 10 Balance.", sets: { lungeCooldown: 2 / 3, lungeBalance: 10 } },
      ],
      healer: [
        { pieces: 2, textKey: 'Renewal lasts 4 s longer.', sets: { renewingSeconds: 4 } },
        { pieces: 4, textKey: "Deep mend's channel is a third shorter.", sets: { deepMendChannel: 2 / 3 } },
        { pieces: 6, textKey: 'Radiance heals a third more.', sets: { radianceHeal: 4 / 3 } },
      ],
      mystic: [
        { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
        { pieces: 4, textKey: 'Dream-bolt harms a fifth more.', sets: { boltHarm: 1.2 } },
        { pieces: 6, textKey: 'Bind also Weakens its nightmare.', sets: { bindWeakens: true } },
      ],
    });
    expect(SET_TITLE_KEYS).toEqual({ fighter: "Fighters' set (%1$@/6)", healer: "Healers' set (%1$@/6)", mystic: "Mystics' set (%1$@/6)" });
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
      whisper: { clearMetres: 1.5, reachMetres: 3 },
      say: { clearMetres: 6, reachMetres: 12 },
      yell: { clearMetres: 40, reachMetres: 80 },
      doorMuffleMetres: 44,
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
      'necromancer-wail',
      'necromancer-wail-cast',
      'necromancer-call',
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
    expect(EQUIP_KINDS).toEqual(['blade', 'club', 'mace', 'axe', 'shield', 'armour', 'jewel']);
    expect(HIT_CLASSES).toEqual(['blade', 'blunt']);
    expect(MONSTER_MATERIALS).toEqual(['flesh', 'bone', 'wood', 'ethereal']);
    expect(MONSTER_BLOWS).toEqual(['bite', 'tusk', 'branch', 'blade', 'spectral']);
    expect(CREATURE_CRIES).toEqual(['aggro', 'attack', 'hurt', 'death']);
    expect(FOOTSTEP_SURFACES).toEqual(['grass', 'stone', 'wood']);
  });

  it('gives every gait a speed', () => {
    expect(GAITS.map(gaitMetresPerSecond)).toEqual([1, 2, 3]);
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
      npcDialogLineGraphemes: 100,
      npcDialogNameGraphemes: 12,
      maxNPCDialogSteps: 32,
      npcDialogSkipFloorSeconds: 1,
      npcGreetingPauseSeconds: 30,
      minOutdoorSectorExtent: 16,
      speechBubbleWidthPixels: 150,
      speechBubbleFontSize: 10,
      speechReadBaseSeconds: 1,
      speechReadGraphemesPerSecond: 15,
      speechReadMinSeconds: 3,
      maxSectorFileBytes: 16_777_216,
    });
  });
});
