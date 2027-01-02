import { describe, expect, it } from 'vitest';
import {
  BOSS_MOMENTS,
  BUD_OUTCOMES,
  CHARACTER_RESULTS,
  CONDITIONS,
  EMOTES,
  ENTITY_KINDS,
  EQUIP_SLOTS,
  FORCED_MOVES,
  GAITS,
  GROUND_SHAPE_KINDS,
  HANDS,
  LOCALES,
  LOGIN_RESULTS,
  LOOT_KINDS,
  NIGHTMARE_RANKS,
  POSES,
  AVOIDANCES,
  LANDED_KINDS,
  RAISING_STATES,
  HANDLING_STATES,
  RARITIES,
  ABILITY_PHASES,
  BOUNTY_OBJECTIVES,
  QUEST_SHARE_OUTCOMES,
  REGISTER_RESULTS,
  ROLES,
  SPECS,
  SECTOR_KINDS,
  SERVICES,
  THING_VERBS,
  SPEECH_KINDS,
  TELEGRAPH_KINDS,
  TRADE_KINDS,
  OversizedFrameError,
  SOMNIO_PROTOCOL_CONSTANTS,
  UnrecognizedTagError,
  WireDecodingError,
  base64ByteLength,
  bountyId,
  bountyIdParts,
  decodeBase64,
  decodeSomnioMessage,
  encodeBase64,
  encodeSomnioMessage,
  LEVEL_CAP,
  MAX_WIRE_FRAME_SIZE,
  sameOutfit,
  truncateToUTF8Bytes,
  utf8ByteLength,
} from '../src/index.ts';
import type { OutfitPiece, SomnioMessage } from '../src/index.ts';
import { GOLDEN_FRAME_ENTRIES } from './support/goldenFrameCatalog.ts';

/**
 * Round trips, frame limits, and the decode-time rejections: TypeScript types are erased, so the
 * runtime validators are the only thing standing between a drifted or hostile frame and the
 * handlers.
 */

function roundTrip(message: SomnioMessage): SomnioMessage {
  return decodeSomnioMessage(encodeSomnioMessage(message));
}

function frame(tag: string, payload: Record<string, unknown>): string {
  return JSON.stringify({ tag, payload });
}

describe('frame limits', () => {
  it('holds the WS frame ceiling strictly above the encoder guard', () => {
    expect(MAX_WIRE_FRAME_SIZE).toBeGreaterThan(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength);
  });

  it('rejects an outbound message larger than maxFrameLength', () => {
    const oversized = 'x'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + 1);
    expect(() => encodeSomnioMessage({ tag: 'adminSay', payload: { text: oversized } })).toThrow(OversizedFrameError);
  });

  it('encodes a max-bounded message without tripping the guard', () => {
    const frame = encodeSomnioMessage({ tag: 'adminSay', payload: { text: 'well within bounds' } });
    expect(utf8ByteLength(frame)).toBeLessThanOrEqual(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength);
  });

  /** The server splits a crowd's moves at the per-frame cap, so a full frame has to encode or its movers freeze. */
  it('encodes a full moves frame of the longest ids, each escaped to six bytes a character', () => {
    const id = '\u0001'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxEntityIdUTF8Bytes);
    const moves = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame }, () => ({
      id,
      x: -9999.123456789,
      z: -9999.123456789,
      facing: 359.123456789,
      gait: 'walk' as const,
    }));
    expect(() => encodeSomnioMessage({ tag: 'moves', payload: { moves } })).not.toThrow();
  });

  /** A join sends all of a dreamer's explored ground in one frame. */
  it('carries the ground of as many lands as the cap, each at the caps of its name and its cells', () => {
    const cells = encodeBase64(new Uint8Array(SOMNIO_PROTOCOL_CONSTANTS.maxSeenCellsBytes).fill(255));
    const lands = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands }, (_, index) => ({
      sector: String(index).padStart(SOMNIO_PROTOCOL_CONSTANTS.maxSectorNameUTF8Bytes, 'a'),
      cells,
    }));
    const message: SomnioMessage = { tag: 'seenGround', payload: { lands } };
    expect(roundTrip(message)).toEqual(message);
  });

  /**
   * The browser `WebSocket` has no `maxFrameSize` knob, so the inbound cap has to be enforced in
   * the decoder. Without this the oversized case in the server-facing conformance suite passes
   * while the browser accepts the frame.
   */
  it('rejects an inbound frame larger than maxFrameLength', () => {
    const frame = `{"tag":"adminSay","payload":{"text":"${'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength)}"}}`;
    expect(() => decodeSomnioMessage(frame)).toThrow(OversizedFrameError);
  });
});

describe('tag discrimination', () => {
  it('throws on an unrecognized tag', () => {
    expect(() => decodeSomnioMessage('{"tag":"notAVerb","payload":{}}')).toThrow(UnrecognizedTagError);
  });

  it('no longer knows equipToggle', () => {
    expect(() => decodeSomnioMessage(frame('equipToggle', { slot: 1, hand: 'right' }))).toThrow(UnrecognizedTagError);
  });

  it('throws on malformed JSON', () => {
    expect(() => decodeSomnioMessage('{ not json')).toThrow(WireDecodingError);
  });

  it('throws on a zero-byte frame', () => {
    expect(() => decodeSomnioMessage('')).toThrow(WireDecodingError);
  });

  it('throws on a known tag with a malformed payload', () => {
    expect(() => decodeSomnioMessage('{"tag":"move","payload":{}}')).toThrow(WireDecodingError);
  });
});

describe('runtime validation the erased types cannot do', () => {
  const energy = { healthCurrent: 100, healthMax: 100, balanceCurrent: 50, balanceMax: 100, spiritCurrent: 25, spiritMax: 50 };
  const move = { x: 10.25, z: 20.5, facing: 137.5, gait: 'jog', placementRevision: 3 };
  const entity = {
    id: 'monster:7',
    kind: 'monster',
    characterModelId: 'ghost',
    name: 'Ghost',
    radius: 0.3,
    x: 0,
    z: 0,
    facing: 0,
    gait: 'jog',
    condition: 'hale',
    level: 1,
  };
  const bar = [{ abilityId: 'cleave' }, {}, {}, {}, {}];
  const progression = { level: 2, experience: 0, talents: [{ talentId: 'strike', rank: 1 }], bar };
  const item = {
    id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b',
    baseId: 'sword',
    tier: 1,
    rarity: 'uncommon',
    affixes: [{ affixId: 'damage', value: 2 }],
    requiredLevel: 1,
  };
  const bagged = { place: 0, item };
  const inventory = { coins: 100, equipped: [], bag: [bagged] };
  const loot = { lootId: 'loot-1', x: 1, z: 2, contents: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'uncommon' } };
  const goods = { carrierId: 'npc:a/b', day: 20817, goods: [item] };
  const chest = { carrierId: 'fixture:a/b', shelves: 2, items: [{ shelf: 1, place: 0, item }] };
  const outfitPiece = { slot: 'chest', baseId: 'tunic', tier: 3 };
  const apron = { slot: 'chest', wearId: 'apron' };
  const dressedNPC = { ...entity, id: 'npc:EdariaSquare/baker', kind: 'npc', characterModelId: 'dreamer-sopors', name: 'Baker' };
  const seat = { sector: 'EdariaFighterHall', placementId: 'bench-1', place: 0 };
  const emoteTarget = { id: 'monster:7', kind: 'monster', name: 'Ghost' };
  const character = { id: 'c', name: 'Saibot', people: 'vigils', level: 1, outfit: [outfitPiece] };
  const say = { entityId: 'a', name: 'Alice', kind: 'say', text: 'hallo', clarity: 1, x: 0, z: 0 };
  const raising = { targetId: 'b', healerIds: ['a'], state: 'holding', progress: 0, seconds: 6 };
  const telegraph = { id: 'telegraph-1', casterId: 'monster:3', kind: 'wail', x: 4, z: 6, heading: 30, seconds: 2.5, totalSeconds: 3.5 };
  const poolOfLight = { id: 'pool-1', x: 4, z: 6, radius: 2, seconds: 6 };
  const bounty = { day: 3, land: 'Graveyard', monsterKind: 'ghost', objective: 'collect', count: 4, reward: { coins: 48, gear: 1 } };
  const room = { name: 'Cellar', kind: 'interior', brightness: 50, size: { width: 10, depth: 10 }, ground: { backgroundMaterialId: 'wood-warm', marks: [] } };

  it('rejects a missing required field', () => {
    expect(() => decodeSomnioMessage(frame('energy', { healthCurrent: 100 }))).toThrow(/healthMax: expected Int32, got nothing/);
  });

  it('rejects a wrong JSON type', () => {
    expect(() => decodeSomnioMessage(frame('adminSay', { text: 42 }))).toThrow(/expected a string, got number/);
  });

  it('rejects a non-object payload', () => {
    expect(() => decodeSomnioMessage('{"tag":"adminSay","payload":"hi"}')).toThrow(WireDecodingError);
  });

  /** `1e999` is valid JSON that parses to Infinity, which `JSON.stringify` cannot write, so the frame is literal. */
  it('rejects a non-finite number', () => {
    expect(() => decodeSomnioMessage('{"tag":"move","payload":{"x":0,"z":0,"facing":1e999,"gait":"walk"}}')).toThrow(/facing: expected a finite number/);
  });

  const overCapEntityId = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxEntityIdUTF8Bytes + 1);
  const overCapId = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes + 1);
  const overCapSectorName = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSectorNameUTF8Bytes + 1);

  it.each<[string, string, Record<string, unknown>, RegExp]>([
    ['an out-of-range integer', 'energy', { ...energy, healthCurrent: 3_000_000_000 }, /Int32 out of range: 3000000000/],
    ['a fractional value in an integer field', 'energy', { ...energy, spiritMax: 12.5 }, /fractional 12.5/],
    ['an unknown login result', 'loginResult', { result: 'locked' }, /unknown value "locked"/],
    ['a numeric register result', 'registerResult', { result: 0 }, /result: expected a string, got number/],
    ['an unknown character result', 'characterResult', { result: 'taken' }, /unknown value "taken"/],
    ['an empty character id', 'selectCharacter', { characterId: '' }, /characterId: expected a non-empty string/],
    ['an over-cap character id', 'deleteCharacter', { characterId: overCapEntityId }, /characterId: exceeds 320 UTF-8 bytes/],
    ['an over-cap character name', 'characters', { characters: [{ ...character, name: overCapId }] }, /name: exceeds 64 UTF-8 bytes/],
    ['a people outside the id alphabet', 'characters', { characters: [{ ...character, people: 'Vigils' }] }, /people: expected an id/],
    ['a character without a place', 'characters', { characters: [{ ...character, outfit: [] }] }, /place: expected an object/],
    ['an unknown role on a character', 'characters', { characters: [{ ...character, role: 'bard' }] }, /role: unknown value "bard"/],
    ['a character without a level', 'characters', { characters: [{ ...character, level: undefined }] }, /level: expected Int32, got nothing/],
    ['a character without an outfit', 'characters', { characters: [{ ...character, outfit: undefined }] }, /outfit: expected an array, got nothing/],
    [
      'more characters than an account holds',
      'characters',
      // The first character is no object, so only a count checked before the characters reports the cap.
      { characters: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount }, (_, index) => ({ ...character, id: `c${index}` }))] },
      /characters: exceeds 4 records \(got 5\)/,
    ],
    ['an unknown gait', 'move', { ...move, gait: 'sprint' }, /unknown value "sprint"/],
    ['a coordinate past the meter cap', 'move', { ...move, x: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1 }, /x: exceeds 10000 meters/],
    ['a move without its placement revision', 'move', { ...move, placementRevision: undefined }, /placementRevision: expected Int32, got nothing/],
    ['a negative placement revision on a move', 'move', { ...move, placementRevision: -1 }, /placementRevision: expected a non-negative number, got -1/],
    ['a fractional placement revision on a move', 'move', { ...move, placementRevision: 1.5 }, /placementRevision: expected Int32, got fractional 1.5/],
    ['a placement revision past Int32 on a move', 'move', { ...move, placementRevision: 2_147_483_648 }, /placementRevision: Int32 out of range: 2147483648/],
    ['a placement revision of no number on a move', 'move', { ...move, placementRevision: '3' }, /placementRevision: expected Int32, got string/],
    ['a negative coordinate past the meter cap', 'correction', { x: 0, z: -10_000.5 }, /z: exceeds 10000 meters/],
    ['an item id outside the id alphabet on an equip', 'equip', { itemId: 'Sword 1' }, /itemId: expected an id/],
    ['a ring slot, which is no equip slot, on an equip', 'equip', { itemId: 'bracelet-1', slot: 'ring1' }, /slot: unknown value "ring1"/],
    ['a bag place below 0 on a move', 'moveItem', { itemId: 'cap-1', place: -1 }, /place: expected a bag place from 0 to 23, got -1/],
    ['a bag place past the bag on a move', 'moveItem', { itemId: 'cap-1', place: 24 }, /place: expected a bag place from 0 to 23, got 24/],
    ['a fractional bag place on a move', 'moveItem', { itemId: 'cap-1', place: 1.5 }, /place: expected Int32/],
    ['an unknown slot on an unequip', 'unequip', { slot: 'charm' }, /unknown value "charm"/],
    ['an empty carrier id', 'interact', { carrierId: '' }, /carrierId: expected a non-empty string/],
    ['an over-cap carrier id', 'interact', { carrierId: overCapEntityId }, /carrierId: exceeds 320 UTF-8 bytes/],
    ['an empty target', 'target', { targetId: '' }, /targetId: expected a non-empty string/],
    ['an over-cap target', 'target', { targetId: overCapEntityId }, /targetId: exceeds 320 UTF-8 bytes/],
    ['an engage that is neither on nor off', 'engage', { on: 'yes' }, /on: expected a bool/],
    ['a door id outside the id alphabet', 'useDoor', { sector: 'EdariaSquare', doorId: 'Main Door' }, /doorId: expected an id/],
    ['an empty door id', 'doorRefused', { sector: 'EdariaSquare', doorId: '' }, /doorId: expected an id/],
    ['an over-cap door id', 'useDoor', { sector: 'EdariaSquare', doorId: overCapId }, /doorId: exceeds 64 UTF-8 bytes/],
    ['an over-cap sector name on useDoor', 'useDoor', { sector: overCapSectorName, doorId: 'main' }, /sector: exceeds 247 UTF-8 bytes/],
    ['an empty sector name on useDoor', 'useDoor', { sector: '', doorId: 'main' }, /sector: expected a non-empty string/],
    ['an over-cap sector name on doorRefused', 'doorRefused', { sector: overCapSectorName, doorId: 'main' }, /sector: exceeds 247 UTF-8 bytes/],
    ['an empty sector name on doorRefused', 'doorRefused', { sector: '', doorId: 'main' }, /sector: expected a non-empty string/],
    [
      'an over-cap space id',
      'enterSpace',
      { spaceId: overCapSectorName, selfId: 'a', people: 'vigils', worldSeconds: 0, placementRevision: 0 },
      /spaceId: exceeds 247 UTF-8 bytes/,
    ],
    [
      'an empty space id',
      'enterSpace',
      { spaceId: '', selfId: 'a', people: 'vigils', worldSeconds: 0, placementRevision: 0 },
      /spaceId: expected a non-empty string/,
    ],
    [
      'a negative world time',
      'enterSpace',
      { spaceId: 'outdoors', selfId: 'a', people: 'vigils', worldSeconds: -1, placementRevision: 0 },
      /worldSeconds: expected a non-negative number/,
    ],
    [
      'a join without its placement revision',
      'enterSpace',
      { spaceId: 'outdoors', selfId: 'a', people: 'vigils', worldSeconds: 0 },
      /placementRevision: expected Int32, got nothing/,
    ],
    [
      'a negative placement revision on a join',
      'enterSpace',
      { spaceId: 'outdoors', selfId: 'a', people: 'vigils', worldSeconds: 0, placementRevision: -2 },
      /placementRevision: expected a non-negative number, got -2/,
    ],
    [
      'a join without its people',
      'enterSpace',
      { spaceId: 'outdoors', selfId: 'a', worldSeconds: 0, placementRevision: 0 },
      /people: expected a string, got nothing/,
    ],
    [
      'a join whose people is outside the id alphabet',
      'enterSpace',
      { spaceId: 'outdoors', selfId: 'a', people: 'Vigils', worldSeconds: 0, placementRevision: 0 },
      /people: expected an id/,
    ],
    ['an unknown entity kind', 'entity', { ...entity, kind: 'ghost' }, /unknown value "ghost"/],
    ['a zero entity radius', 'entity', { ...entity, radius: 0 }, /radius: expected a positive length/],
    ['an over-cap id in a moves batch', 'moves', { moves: [{ ...move, id: overCapEntityId }] }, /moves\[0\]\.id: exceeds 320 UTF-8 bytes/],
    [
      'more moves in a batch than the cap',
      'moves',
      // The first move is no object, so only a count checked before the moves reports the cap.
      { moves: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame }, (_, index) => ({ ...move, id: `m${index}` }))] },
      /moves: exceeds 256 records \(got 257\)/,
    ],
    ['a negative purse', 'inventory', { ...inventory, coins: -1 }, /coins: expected a non-negative number/],
    ['a negative count of other sessions', 'otherSessions', { count: -1 }, /count: expected a non-negative number/],
    ['a negative count of other sessions revoked', 'otherSessionsRevoked', { revoked: true, count: -1 }, /count: expected a non-negative number/],
    ['an empty item id', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, id: '' } }] }, /bag\[0\]\.item\.id: expected an id/],
    ['an over-cap base id', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, baseId: overCapId } }] }, /baseId: exceeds 64 UTF-8 bytes/],
    ['a tier below 1', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, tier: 0 } }] }, /tier: expected a tier of 1 or more/],
    ['an unknown rarity', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, rarity: 'legendary' } }] }, /unknown value "legendary"/],
    [
      'an unknown line',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, rarity: 'epic', line: 'bard' } }] },
      /item\.line: unknown value "bard"/,
    ],
    [
      'an epic item without its line',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, rarity: 'epic' } }] },
      /bag\[0\]\.item\.line: expected the line of an epic item, got nothing/,
    ],
    [
      'a line on an item that is not epic',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, line: 'healer' } }] },
      /bag\[0\]\.item\.line: expected no line on an item of rarity "uncommon", got "healer"/,
    ],
    [
      'an item without the level it requires',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, requiredLevel: undefined } }] },
      /bag\[0\]\.item\.requiredLevel/,
    ],
    [
      'an item requiring no level',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, requiredLevel: 0 } }] },
      /bag\[0\]\.item\.requiredLevel: expected a level from 1 to 30, got 0/,
    ],
    [
      'an item requiring a level past the cap',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, requiredLevel: 31 } }] },
      /bag\[0\]\.item\.requiredLevel: expected a level from 1 to 30, got 31/,
    ],
    [
      'an item requiring a part of a level',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, requiredLevel: 1.5 } }] },
      /bag\[0\]\.item\.requiredLevel/,
    ],
    ['an item worn by nothing', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, wear: 0 } }] }, /wear: expected a wear from 1 to 100, got 0/],
    [
      'an item worn past the whole',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, wear: 101 } }] },
      /wear: expected a wear from 1 to 100, got 101/,
    ],
    ['a stack of one', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, count: 1 } }] }, /count: expected a stack from 2 to 20, got 1/],
    ['a stack past the cap', 'inventory', { ...inventory, bag: [{ place: 0, item: { ...item, count: 21 } }] }, /count: expected a stack from 2 to 20, got 21/],
    [
      'a negative affix value',
      'inventory',
      { ...inventory, bag: [{ place: 0, item: { ...item, affixes: [{ affixId: 'damage', value: -1 }] } }] },
      /value: expected a non-negative number/,
    ],
    [
      'more affixes than the cap',
      'inventory',
      // The first affix is no object, so only a count checked before the affixes reports the cap.
      {
        ...inventory,
        bag: [{ place: 0, item: { ...item, affixes: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxItemAffixes }, () => item.affixes[0])] } }],
      },
      /affixes: exceeds 8 records \(got 9\)/,
    ],
    ['a bag place past the bag', 'inventory', { ...inventory, bag: [{ ...bagged, place: 24 }] }, /bag\[0\]\.place: expected a bag place from 0 to 23, got 24/],
    [
      'two items at one bag place',
      'inventory',
      { ...inventory, bag: [bagged, { place: 0, item: { ...item, id: 'other' } }] },
      /bag\[1\]\.place: place 0 held twice/,
    ],
    ['an unknown equipped slot', 'inventory', { ...inventory, equipped: [{ slot: 'charm', item }] }, /equipped\[0\]\.slot: unknown value "charm"/],
    [
      'a slot worn twice',
      'inventory',
      {
        ...inventory,
        equipped: [
          { slot: 'mainHand', item },
          { slot: 'mainHand', item: { ...item, id: 'b' } },
        ],
      },
      /equipped\[1\]\.slot: slot "mainHand" worn twice/,
    ],
    [
      'more equipped items than there are slots',
      'inventory',
      // The first is no object, so only a count checked before the items reports the cap.
      { ...inventory, equipped: [7, ...EQUIP_SLOTS.map((slot) => ({ slot, item }))] },
      /equipped: exceeds 11 records \(got 12\)/,
    ],
    [
      'more bag items than the cap',
      'inventory',
      // The first item is no object, so only a count checked before the bag reports the cap.
      {
        ...inventory,
        bag: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({ place: index, item: { ...item, id: `i${index}` } }))],
      },
      /bag: exceeds 24 records \(got 25\)/,
    ],
    [
      'an unknown trade',
      'inventory',
      { ...inventory, trade: { kind: 'stolen', baseId: 'dagger', tier: 1, rarity: 'common', coins: 60 } },
      /trade\.kind: unknown value "stolen"/,
    ],
    [
      'a trade for negative coins',
      'inventory',
      { ...inventory, trade: { kind: 'sold', baseId: 'dagger', tier: 1, rarity: 'common', coins: -1 } },
      /trade\.coins: expected a non-negative number/,
    ],
    [
      'a trade of an epic item without its line',
      'inventory',
      { ...inventory, trade: { kind: 'sold', baseId: 'cap', tier: 3, rarity: 'epic', coins: 160 } },
      /trade\.line: expected the line of an epic item, got nothing/,
    ],
    [
      'a trade of an item that is not epic with a line',
      'inventory',
      { ...inventory, trade: { kind: 'sold', baseId: 'cap', tier: 3, rarity: 'rare', line: 'mystic', coins: 60 } },
      /trade\.line: expected no line on an item of rarity "rare", got "mystic"/,
    ],
    [
      'a repair of an item without its tier',
      'inventory',
      { ...inventory, trade: { kind: 'repaired', coins: 5, item: { baseId: 'cap', rarity: 'rare' } } },
      /trade\.item\.tier: expected Int32, got nothing/,
    ],
    ['a reset for no coins named', 'inventory', { ...inventory, trade: { kind: 'reset' } }, /trade\.coins: expected Int32, got nothing/],
    ['an unknown kind of pick-up', 'inventory', { ...inventory, pickedUp: { kind: 'relic', baseId: 'cap' } }, /pickedUp\.kind: unknown value "relic"/],
    ['an unknown kind of reward', 'inventory', { ...inventory, rewarded: [{ kind: 'relic', baseId: 'cap' }] }, /rewarded\[0\]\.kind: unknown value "relic"/],
    [
      'more rewards than a bag holds',
      'inventory',
      {
        ...inventory,
        rewarded: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems + 1 }, () => ({ kind: 'item', baseId: 'cap', tier: 1, rarity: 'uncommon' })),
      },
      /rewarded: exceeds 24 records \(got 25\)/,
    ],
    [
      'more items to buy back than the shopkeeper holds',
      'inventory',
      // The first item is no object, so only a count checked before the items reports the cap.
      { ...inventory, buyBack: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems }, (_, index) => ({ ...item, id: `i${index}` }))] },
      /buyBack: exceeds 24 records \(got 25\)/,
    ],
    ['one item to buy back held twice', 'inventory', { ...inventory, buyBack: [item, item] }, /buyBack\[1\]\.id: item "[^"]+" held twice/],
    ['an item id outside the id alphabet on a drop', 'dropItem', { itemId: 'Cap 1', heading: 90 }, /itemId: expected an id/],
    ['a drop with no heading', 'dropItem', { itemId: 'cap-1' }, /heading: expected a finite number, got nothing/],
    ['a drop with a heading of text', 'dropItem', { itemId: 'cap-1', heading: 'north' }, /heading: expected a finite number/],
    ['a drop with a null heading', 'dropItem', { itemId: 'cap-1', heading: null }, /heading: expected a finite number, got null/],
    ['an unknown kind of drop', 'inventory', { ...inventory, dropped: { kind: 'relic', baseId: 'cap' } }, /dropped\.kind: unknown value "relic"/],
    ['a throw of no coins', 'dropCoins', { amount: 0, heading: 90 }, /amount: expected an amount of 1 or more, got 0/],
    ['a throw of part of a coin', 'dropCoins', { amount: 1.5, heading: 90 }, /amount: expected Int32, got fractional 1\.5/],
    ['a throw of coins with no heading', 'dropCoins', { amount: 10 }, /heading: expected a finite number, got nothing/],
    ['a use of an item id outside the id alphabet', 'useItem', { itemId: 'Rocket 1' }, /itemId: expected an id/],
    ['a loot id outside the id alphabet', 'pickUp', { lootId: 'Loot 1' }, /lootId: expected an id/],
    ['loot of an unknown kind', 'loot', { ...loot, contents: { kind: 'relic' } }, /contents\.kind: unknown value "relic"/],
    [
      'a trophy of a kind outside the id alphabet',
      'loot',
      { ...loot, contents: { kind: 'trophy', monsterKind: 'Skeleton Warrior' } },
      /contents\.monsterKind: expected an id/,
    ],
    [
      'an item drop of no tier',
      'loot',
      { ...loot, contents: { kind: 'item', baseId: 'cap', rarity: 'uncommon' } },
      /contents\.tier: expected Int32, got nothing/,
    ],
    ['a pile of no coins', 'loot', { ...loot, contents: { kind: 'coins', amount: 0 } }, /contents\.amount: expected an amount of 1 or more, got 0/],
    ['loot of a stack of one', 'loot', { ...loot, contents: { ...loot.contents, count: 1 } }, /contents\.count: expected a stack from 2 to 20, got 1/],
    ['loot of an unknown rarity', 'loot', { ...loot, contents: { ...loot.contents, rarity: 'legendary' } }, /contents\.rarity: unknown value "legendary"/],
    [
      'epic loot without its line',
      'loot',
      { ...loot, contents: { ...loot.contents, rarity: 'epic' } },
      /contents\.line: expected the line of an epic item, got nothing/,
    ],
    [
      'a line on loot that is not epic',
      'inventory',
      { ...inventory, pickedUp: { ...loot.contents, line: 'fighter' } },
      /pickedUp\.line: expected no line on an item of rarity "uncommon", got "fighter"/,
    ],
    ['loot shared by a string', 'loot', { ...loot, shared: 'yes' }, /shared: expected a bool/],
    ['loot without its contents', 'loot', { lootId: 'loot-1', x: 1, z: 2 }, /contents: expected an object/],
    ['loot past the meter cap', 'loot', { ...loot, x: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1 }, /x: exceeds 10000 meters/],
    [
      'loot thrown from past the meter cap',
      'loot',
      { ...loot, from: { x: 0, z: -SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters - 1 } },
      /from\.z: exceeds 10000 meters/,
    ],
    ['loot thrown by a malformed entity', 'loot', { ...loot, from: { x: 0, z: 0, entityId: 7 } }, /from\.entityId: expected a string/],
    ['loot thrown from an unknown hand', 'loot', { ...loot, from: { x: 0, z: 0, entityId: 'a', hand: 'head' } }, /from\.hand: unknown value "head"/],
    ['loot gone without its id', 'lootGone', {}, /lootId: expected a string, got nothing/],
    ['an over-cap good on a buy', 'buy', { carrierId: 'npc:a/b', itemId: overCapId }, /itemId: exceeds 64 UTF-8 bytes/],
    ['a buy naming a base', 'buy', { carrierId: 'npc:a/b', baseId: 'dagger' }, /itemId: expected a string, got nothing/],
    ['goods asked of no one', 'askGoods', {}, /carrierId: expected a string, got nothing/],
    ['no wares bought', 'buyWare', { carrierId: 'npc:a/b', baseId: 'fireworks', count: 0 }, /count: expected a count from 1 to 20, got 0/],
    ['more wares bought than a stack', 'buyWare', { carrierId: 'npc:a/b', baseId: 'fireworks', count: 21 }, /count: expected a count from 1 to 20, got 21/],
    ['a repair of an item id outside the id alphabet', 'repair', { carrierId: 'npc:a/b', itemId: 'Short Sword' }, /itemId: expected an id/],
    ['a chest opened nowhere', 'openChest', {}, /carrierId: expected a string, got nothing/],
    ['an item put on no shelf', 'putInChest', { carrierId: 'fixture:a/b', itemId: 'cap-1' }, /shelf: expected Int32, got nothing/],
    [
      'an item put on a shelf past the chest',
      'putInChest',
      { carrierId: 'fixture:a/b', itemId: 'cap-1', shelf: 5 },
      /shelf: expected a shelf from 0 to 4, got 5/,
    ],
    [
      'an item put past the end of a shelf',
      'putInChest',
      { carrierId: 'fixture:a/b', itemId: 'cap-1', shelf: 0, place: 24 },
      /place: expected a chest place from 0 to 23, got 24/,
    ],
    [
      'an item taken to a place past the bag',
      'takeFromChest',
      { carrierId: 'fixture:a/b', itemId: 'cap-1', place: 24 },
      /place: expected a bag place from 0 to 23, got 24/,
    ],
    ['a shelf bought past the chest', 'buyShelf', { carrierId: 'fixture:a/b', shelf: 5 }, /shelf: expected a shelf from 0 to 4, got 5/],
    ['goods of a day before the first', 'goods', { ...goods, day: -1 }, /day: expected a non-negative number/],
    [
      'more goods than a day has',
      'goods',
      // The first good is no object, so only a count checked before the goods reports the cap.
      { ...goods, goods: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxDayGoods }, (_, index) => ({ ...item, id: `i${index}` }))] },
      /goods: exceeds 6 records \(got 7\)/,
    ],
    ['one good shown twice', 'goods', { ...goods, goods: [item, item] }, /goods\[1\]\.id: item "[^"]+" held twice/],
    ['a chest without a shelf', 'chest', { ...chest, shelves: 0, items: [] }, /shelves: expected a count of shelves from 1 to 5, got 0/],
    ['a chest of more shelves than there are', 'chest', { ...chest, shelves: 6 }, /shelves: expected a count of shelves from 1 to 5, got 6/],
    ['a chest unavailable with a shelf', 'chest', { ...chest, unavailable: true }, /shelves: expected a count of shelves from 0 to 0, got 2/],
    [
      'more items than the shelves of a chest hold',
      'chest',
      // The first item is no object, so only a count checked before the items reports the cap.
      { ...chest, shelves: 1, items: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces }, (_, place) => ({ shelf: 0, place, item }))] },
      /items: exceeds 24 records \(got 25\)/,
    ],
    [
      'an item on a shelf the chest has not',
      'chest',
      { ...chest, items: [{ shelf: 2, place: 0, item }] },
      /items\[0\]\.shelf: expected a shelf from 0 to 1, got 2/,
    ],
    [
      'two items at one place of a shelf',
      'chest',
      { ...chest, items: [chest.items[0], { shelf: 1, place: 0, item: { ...item, id: 'other' } }] },
      /items\[1\]\.place: place 0 of shelf 1 held twice/,
    ],
    ['a firework of half a seed', 'firework', { x: 1, z: 2, seed: 0.5 }, /seed: expected Int32, got fractional 0\.5/],
    ['a firework past the meter cap', 'firework', { x: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1, z: 2, seed: 1 }, /x: exceeds 10000 meters/],
    [
      'an outfit of more pieces than there are slots',
      'outfit',
      // The first piece is no object, so only a count checked before the pieces reports the cap.
      { entityId: 'a', outfit: [7, ...Array.from({ length: EQUIP_SLOTS.length }, () => outfitPiece)] },
      /outfit: exceeds 11 records \(got 12\)/,
    ],
    ['an outfit wearing one slot twice', 'outfit', { entityId: 'a', outfit: [outfitPiece, outfitPiece] }, /outfit\[1\]\.slot: slot "chest" worn twice/],
    ['an outfit piece in a ring slot', 'outfit', { entityId: 'a', outfit: [{ ...outfitPiece, slot: 'ring1' }] }, /outfit\[0\]\.slot: unknown value "ring1"/],
    ['an outfit piece of tier 0', 'outfit', { entityId: 'a', outfit: [{ ...outfitPiece, tier: 0 }] }, /outfit\[0\]\.tier: expected a tier of 1 or more/],
    ['an outfit piece of an unknown line', 'outfit', { entityId: 'a', outfit: [{ ...outfitPiece, line: 'bard' }] }, /outfit\[0\]\.line: unknown value "bard"/],
    ['an outfit piece of a base outside the id alphabet', 'outfit', { entityId: 'a', outfit: [{ ...outfitPiece, baseId: 'Tunic' }] }, /baseId: expected an id/],
    ["an NPC-only piece on a dreamer's outfit", 'outfit', { entityId: 'a', outfit: [apron] }, /outfit\[0\]\.baseId: expected a string, got nothing/],
    [
      "an NPC-only piece on a player's entity",
      'entity',
      { ...entity, id: 'a', kind: 'player', characterModelId: undefined, people: 'vigils', outfit: [apron] },
      /outfit\[0\]\.baseId: expected a string, got nothing/,
    ],
    [
      'an NPC-only piece with a base',
      'entity',
      { ...dressedNPC, outfit: [{ ...apron, baseId: 'tunic' }] },
      /outfit\[0\]\.baseId: expected nothing beside a wear id/,
    ],
    ['an NPC-only piece with a tier', 'entity', { ...dressedNPC, outfit: [{ ...apron, tier: 1 }] }, /outfit\[0\]\.tier: expected nothing beside a wear id/],
    ['an NPC-only piece outside the id alphabet', 'entity', { ...dressedNPC, outfit: [{ ...apron, wearId: 'Apron' }] }, /outfit\[0\]\.wearId: expected an id/],
    ["an NPC's item and NPC-only piece in one slot", 'entity', { ...dressedNPC, outfit: [outfitPiece, apron] }, /outfit\[1\]\.slot: slot "chest" worn twice/],
    [
      'a player without a people',
      'entity',
      { ...entity, id: 'a', kind: 'player', characterModelId: 'dreamer-vigils' },
      /people: expected a string, got nothing/,
    ],
    ['a nightmare without a model', 'entity', { ...entity, characterModelId: undefined, people: 'vigils' }, /characterModelId: expected a string, got nothing/],
    ['a ware outside the id alphabet on a sell', 'sell', { carrierId: 'npc:a/b', itemId: 'Short Sword' }, /itemId: expected an id/],
    ['a sell without its shopkeeper', 'sell', { itemId: 'dagger' }, /carrierId: expected a string, got nothing/],
    ['an item id outside the id alphabet on a buy-back', 'buyBack', { carrierId: 'npc:a/b', itemId: 'Short Sword' }, /itemId: expected an id/],
    ['a buy-back without its shopkeeper', 'buyBack', { itemId: 'cap-1' }, /carrierId: expected a string, got nothing/],
    ['an over-cap leaving entity id', 'leave', { entityId: overCapEntityId, leftGame: true }, /entityId: exceeds 320 UTF-8 bytes/],
    ['a crumble that is no bool', 'leave', { entityId: 'monster:8', leftGame: false, crumbled: 1 }, /crumbled: expected a bool/],
    ['a summon both crumbled and fed', 'leave', { entityId: 'monster:8', leftGame: false, crumbled: true, fedId: 'monster:3' }, /fedId: expected no fedId/],
    ['an egg both hatched and crumbled', 'leave', { entityId: 'monster:8', leftGame: false, crumbled: true, hatched: true }, /hatched: expected no hatched/],
    ['a feeding that names no entity', 'leave', { entityId: 'monster:8', leftGame: false, fedId: 7 }, /fedId: expected a string/],
    ['a leave through a door that is no object', 'leave', { entityId: 'a', leftGame: false, door: 'gate' }, /door: expected an object/],
    [
      'a leave through a door without its id',
      'leave',
      { entityId: 'a', leftGame: false, door: { sector: 'EdariaSquare' } },
      /door\.doorId: expected a string, got nothing/,
    ],
    ['an unknown condition on an entity', 'entity', { ...entity, condition: 'dying' }, /unknown value "dying"/],
    ['an unknown service', 'entity', { ...entity, service: 'banker' }, /unknown value "banker"/],
    ['an unknown nightmare rank', 'entity', { ...entity, rank: 'champion' }, /rank: unknown value "champion"/],
    ['an elite trait that is no id', 'entity', { ...entity, rank: 'elite', trait: 'Stony' }, /trait: expected an id/],
    ['a summoner that is no string', 'entity', { ...entity, summonedBy: 3 }, /summonedBy: expected a string, got number/],
    ['an over-cap summoner', 'entity', { ...entity, summonedBy: overCapEntityId }, /summonedBy: exceeds 320 UTF-8 bytes/],
    ['a summon without its owner', 'entity', { ...entity, id: 'summon:a', kind: 'summon' }, /ownerId: expected a string, got nothing/],
    ['an owner on a nightmare', 'entity', { ...entity, ownerId: 'a' }, /ownerId: expected no owner on an entity of kind "monster"/],
    ['a nightmare without a level', 'entity', { ...entity, level: undefined }, /level: expected Int32, got nothing/],
    ['a dreamer of level 0', 'entity', { ...entity, id: 'a', kind: 'player', people: 'vigils', level: 0 }, /level: expected a level from 1 to 30, got 0/],
    ['a level past the cap', 'progression', { ...progression, level: 31 }, /level: expected a level from 1 to 30, got 31/],
    ['a fractional level', 'levelUp', { entityId: 'a', level: 2.5 }, /level: expected Int32, got fractional 2.5/],
    ['negative experience', 'progression', { ...progression, experience: -1 }, /experience: expected a non-negative number/],
    ['a level up without its dreamer', 'levelUp', { level: 2 }, /entityId: expected a string, got nothing/],
    ['a nightmare kind that is no id', 'noExperience', { monsterKind: 'Wolf' }, /monsterKind: expected an id/],
    ['an unknown telegraph kind', 'telegraph', { ...telegraph, kind: 'howl' }, /kind: unknown value "howl"/],
    ['a telegraph id outside the id alphabet', 'telegraph', { ...telegraph, id: 'Wail 1' }, /id: expected an id/],
    ['a telegraph without its caster', 'telegraph', { ...telegraph, casterId: undefined }, /casterId: expected a string, got nothing/],
    ['a telegraph without its heading', 'telegraph', { ...telegraph, heading: undefined }, /heading: expected/],
    ['a telegraph reaching nowhere', 'telegraph', { ...telegraph, reach: 0 }, /reach: expected a positive/],
    ['a telegraph striking a lane past the last', 'telegraph', { ...telegraph, lanes: [0, 8] }, /lanes\[1\]: expected a lane from 0 to 7/],
    ['a telegraph striking a lane twice', 'telegraph', { ...telegraph, lanes: [2, 2] }, /lanes\[1\]: expected a lane/],
    ['a telegraph striking more lanes than a beach has', 'telegraph', { ...telegraph, lanes: [0, 1, 2, 3, 4, 5, 6, 7, 0] }, /exceeds 8 lanes/],
    ['a telegraph rolling in while it still warns', 'telegraph', { ...telegraph, ran: 0.5 }, /ran: expected none with 2.5 seconds/],
    ['a tide with no sand left', 'tide', { sector: 'AestasHeart', x: 4, z: 6, meters: 0, to: 13 }, /meters: expected a positive/],
    ['changed placements without their sector', 'placements', { placements: [] }, /sector: expected/],
    ['a telegraph with negative time left', 'telegraph', { ...telegraph, seconds: -1 }, /seconds: expected a non-negative number/],
    ['a telegraph without its whole warning', 'telegraph', { ...telegraph, totalSeconds: undefined }, /totalSeconds: expected/],
    [
      'a telegraph with more time left than its whole warning',
      'telegraph',
      { ...telegraph, totalSeconds: 2 },
      /totalSeconds: expected at least the seconds left/,
    ],
    ['an unknown bud outcome', 'budOutcome', { id: 'telegraph-1', outcome: 'wilted' }, /outcome: unknown value "wilted"/],
    ['a bud outcome without its telegraph', 'budOutcome', { outcome: 'burst' }, /id: expected/],
    ['an unknown boss moment', 'bossMoment', { bossId: 'monster:3', moment: 'dance' }, /moment: unknown value "dance"/],
    ['a boss moment naming no boss', 'bossMoment', { moment: 'call' }, /bossId: expected a string, got nothing/],
    ['a telegraph past the meter cap', 'telegraph', { ...telegraph, x: 1e9 }, /x: /],
    [
      'levels of a land that run the wrong way',
      'sector',
      { sector: room, landLevels: [{ land: 'Savanna', lowest: 8, highest: 7 }] },
      /landLevels\[0\]: expected levels/,
    ],
    ['an outdoor door id outside the id alphabet', 'sector', { sector: room, outdoorDoorIds: ['Exit'] }, /outdoorDoorIds\[0\]: expected an id/],
    [
      'more outdoor doors than a sector holds doors',
      'sector',
      { sector: room, outdoorDoorIds: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxSectorDoors + 1 }, (_, index) => `d${index}`) },
      /outdoorDoorIds: exceeds \d+ ids/,
    ],
    ['an unknown condition', 'condition', { entityId: 'monster:7', condition: 'dying' }, /unknown value "dying"/],
    ['an unknown emote', 'emote', { emoteId: 'shrug' }, /emoteId: unknown value "shrug"/],
    ['a seat entry past the ring', 'stand', { entry: 8 }, /entry: expected a seat entry from 0 to 7, got 8/],
    ['a seat entry below 0', 'stand', { entry: -1 }, /entry: expected a seat entry from 0 to 7, got -1/],
    ['a fractional seat entry', 'stand', { entry: 1.5 }, /entry/],
    ['a seat place past the seat', 'takeSeat', { seat: { ...seat, place: 24 } }, /seat\.place: expected a seat place from 0 to 23, got 24/],
    ['a seat place below 0', 'takeSeat', { seat: { ...seat, place: -1 } }, /seat\.place: expected a seat place from 0 to 23, got -1/],
    ['a seat placement outside the id alphabet', 'takeSeat', { seat: { ...seat, placementId: 'Bench 1' } }, /placementId: expected an id/],
    ['an over-cap seat sector', 'takeSeat', { seat: { ...seat, sector: overCapSectorName } }, /seat\.sector: exceeds 247 UTF-8 bytes/],
    ['a seat taken without its seat', 'takeSeat', {}, /seat: expected an object/],
    ['a turn past a whole turn', 'turn', { quarters: 4 }, /quarters: expected a quarter turn from 0 to 3, got 4/],
    ['a turn below 0', 'turn', { quarters: -1 }, /quarters: expected a quarter turn from 0 to 3, got -1/],
    ['a fractional turn', 'turn', { quarters: 0.5 }, /quarters/],
    ['a swap of no one', 'swap', {}, /targetId: expected a string, got nothing/],
    ['an empty push target', 'push', { targetId: '' }, /targetId: expected a non-empty string/],
    ['a drag without its on', 'drag', { targetId: 'a' }, /on: expected a bool/],
    ['a hold taken of no one', 'drag', { on: true }, /targetId: expected a string, got nothing/],
    ['a let go naming a body', 'drag', { on: false, targetId: 'a' }, /targetId: expected no target on letting go/],
    ['a follow without its on', 'follow', { leaderId: 'a' }, /on: expected a bool/],
    ['a follow of no one', 'follow', { on: true }, /leaderId: expected a string, got nothing/],
    ['a stop naming a leader', 'follow', { on: false, leaderId: 'a' }, /leaderId: expected no leader on stopping/],
    ['a follower without a name', 'followed', { on: true }, /name: expected a string, got nothing/],
    ['a follower name past the identifier cap', 'followed', { name: 'x'.repeat(65), on: true }, /name: exceeds 64 UTF-8 bytes/],
    ['a follow notice without its on', 'followed', { name: 'Lyra' }, /on: expected a bool/],
    ['an unknown pose', 'posture', { entityId: 'a', posture: { pose: 'crouching' } }, /pose: unknown value "crouching"/],
    ['a seated pose without its seat', 'posture', { entityId: 'a', posture: { pose: 'seated' } }, /posture\.seat: expected the seat of a seated pose/],
    ['a seat on another pose', 'posture', { entityId: 'a', posture: { pose: 'lying', seat } }, /posture\.seat: expected no seat outside the seated pose/],
    ['a seat without a pose', 'entity', { ...entity, posture: { seat } }, /posture\.seat: expected no seat outside the seated pose/],
    ['a floor sit without its facing', 'posture', { entityId: 'a', posture: { pose: 'sitting' } }, /posture\.facing: expected the facing of a floor sit/],
    [
      'a facing on another pose',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat, facing: 90 } },
      /posture\.facing: expected no facing outside the sitting pose/,
    ],
    ['a floor sit facing no number', 'posture', { entityId: 'a', posture: { pose: 'sitting', facing: 'south' } }, /posture\.facing: expected a finite number/],
    [
      'a turn of a lying body',
      'posture',
      { entityId: 'a', posture: { pose: 'lying', turn: 1 } },
      /posture\.turn: expected no turn outside a sitting or seated pose/,
    ],
    ['a turn of a standing body', 'entity', { ...entity, posture: { turn: 2 } }, /posture\.turn: expected no turn outside a sitting or seated pose/],
    [
      'a turn sent as none',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat, turn: 0 } },
      /posture\.turn: expected a turn of 1 or more, or nothing/,
    ],
    [
      'a turn past a whole turn on a seat',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat, turn: 4 } },
      /posture\.turn: expected a quarter turn from 0 to 3, got 4/,
    ],
    ['hands sheathed by false', 'posture', { entityId: 'a', posture: { sheathed: false } }, /posture\.sheathed: expected true or nothing/],
    ['an attacking stance by false', 'posture', { entityId: 'a', posture: { attacking: false } }, /posture\.attacking: expected true or nothing/],
    [
      'an attacking stance in a pose',
      'posture',
      { entityId: 'a', posture: { pose: 'kneeling', attacking: true } },
      /posture\.attacking: expected no attacking stance in a pose/,
    ],
    ['a posture change without its posture', 'posture', { entityId: 'a' }, /posture: expected an object/],
    ['a seat exit past the ring', 'posture', { entityId: 'a', posture: {}, exit: 8 }, /exit: expected a seat entry from 0 to 7, got 8/],
    ['a seat exit while seated', 'posture', { entityId: 'a', posture: { pose: 'seated', seat }, exit: 0 }, /exit: expected no exit while seated/],
    [
      'a seat entry past the ring',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat }, entry: 8, placementRevision: 1 },
      /entry: expected a seat entry from 0 to 7, got 8/,
    ],
    ['a seat entry off a seat', 'posture', { entityId: 'a', posture: {}, entry: 0, placementRevision: 1 }, /entry: expected no entry off a seat/],
    [
      'a seat entry without its placement revision',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat }, entry: 0 },
      /entry: expected the entry and the placement revision of a seated frame together/,
    ],
    [
      'a seated placement revision without its entry',
      'posture',
      { entityId: 'a', posture: { pose: 'seated', seat }, placementRevision: 1 },
      /entry: expected the entry and the placement revision of a seated frame together/,
    ],
    [
      'a negative placement revision on a posture',
      'posture',
      { entityId: 'a', posture: {}, exit: 0, placementRevision: -1 },
      /placementRevision: expected a non-negative number, got -1/,
    ],
    [
      'a placement revision of no number on a posture',
      'posture',
      { entityId: 'a', posture: {}, exit: 0, placementRevision: true },
      /placementRevision: expected Int32, got boolean/,
    ],
    [
      'a placement revision off a seat without its exit',
      'posture',
      { entityId: 'a', posture: {}, placementRevision: 1 },
      /exit: expected the exit of a frame off a seat that carries a placement revision/,
    ],
    [
      'a placement revision on a floor pose without its exit',
      'posture',
      { entityId: 'a', posture: { pose: 'lying' }, placementRevision: 1 },
      /exit: expected the exit of a frame off a seat that carries a placement revision/,
    ],
    ['an unknown forced move', 'moved', { move: 'drag', actorId: 'a', targetId: 'b', targetTo: { x: 1, z: 2 } }, /move: unknown value "drag"/],
    [
      "a swap without the swapper's point",
      'moved',
      { move: 'swap', actorId: 'a', targetId: 'b', targetTo: { x: 1, z: 2 } },
      /actorTo: expected the swapper's point/,
    ],
    [
      "a push with the pusher's point",
      'moved',
      { move: 'push', actorId: 'a', targetId: 'b', actorTo: { x: 0, z: 0 }, targetTo: { x: 1, z: 2 } },
      /actorTo: expected no point for the pusher/,
    ],
    ['a move without where the target went', 'moved', { move: 'push', actorId: 'a', targetId: 'b' }, /targetTo: expected an object/],
    [
      'a moved point past the meter cap',
      'moved',
      { move: 'push', actorId: 'a', targetId: 'b', targetTo: { x: 1, z: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1 } },
      /targetTo\.z: exceeds 10000 meters/,
    ],
    ['a hold of no one', 'held', { holderId: 'a' }, /targetId: expected a string, got nothing/],
    ['a hold taken that is false', 'held', { targetId: 'b', holderId: 'a', taken: false }, /taken: expected true or nothing/],
    ['a hold taken without its holder', 'held', { targetId: 'b', taken: true }, /taken: expected no hold taken without its holder/],
    ['a placing without its revision', 'placed', { x: 1, z: 2, facing: 90 }, /placementRevision: expected Int32, got nothing/],
    [
      'a negative placement revision on a placing',
      'placed',
      { x: 1, z: 2, facing: 90, placementRevision: -1 },
      /placementRevision: expected a non-negative number, got -1/,
    ],
    ['a placing without its facing', 'placed', { x: 1, z: 2, placementRevision: 1 }, /facing: expected a finite number, got nothing/],
    ['an unknown emote emoted', 'emoted', { entityId: 'a', emoteId: 'shrug' }, /emoteId: unknown value "shrug"/],
    ['an emote line without its name', 'emoted', { entityId: 'a', emoteId: 'wave', line: {} }, /line\.name: expected a string, got nothing/],
    [
      'an emote target of an unknown kind',
      'emoted',
      { entityId: 'a', emoteId: 'wave', line: { name: 'Aurel', target: { ...emoteTarget, kind: 'ghost' } } },
      /target\.kind: unknown value "ghost"/,
    ],
    [
      'an emote target trait outside the id alphabet',
      'emoted',
      { entityId: 'a', emoteId: 'wave', line: { name: 'Aurel', target: { ...emoteTarget, trait: 'Stony' } } },
      /target\.trait: expected an id/,
    ],
    ['an unknown role', 'progression', { ...progression, role: 'bard' }, /unknown value "bard"/],
    ['a quest id outside the id alphabet', 'acceptQuest', { carrierId: 'npc:a/b', questId: 'Fighter Trial' }, /questId: expected an id/],
    ['a quest to give up without its id', 'abandonQuest', {}, /questId/],
    ['a held quest id outside the id alphabet', 'quests', { active: [{ questId: 'Fighter Trial', progress: [0] }], done: [] }, /questId: expected an id/],
    ['negative quest progress', 'quests', { active: [{ questId: 'a', progress: [-1] }], done: [] }, /progress\[0\]: expected a non-negative number/],
    ['quest progress that is no number', 'quests', { active: [{ questId: 'a', progress: ['1'] }], done: [] }, /progress\[0\]: expected a finite number/],
    [
      'more objectives than the cap',
      'quests',
      // The first count is no number, so only a count checked before the progress reports the cap.
      { active: [{ questId: 'a', progress: ['x', ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives }, () => 0)] }], done: [] },
      /progress: exceeds 8 objectives \(got 9\)/,
    ],
    [
      'more held quests than the cap',
      'quests',
      { active: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests }, (_, index) => ({ questId: `q${index}`, progress: [] }))], done: [] },
      /active: exceeds 10 records \(got 11\)/,
    ],
    [
      'more turned-in quests than the cap',
      'quests',
      { active: [], done: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxDoneQuests }, (_, index) => `q${index}`)] },
      /done: exceeds 256 ids \(got 257\)/,
    ],
    ['a quest turned in twice', 'quests', { active: [], done: ['a', 'a'] }, /done\[1\]: duplicate id "a"/],
    ['a bounty id asking what no bounty asks', 'acceptQuest', { carrierId: 'npc:a/b', questId: 'bounty:3:Graveyard:ghost:slay' }, /questId: expected an id/],
    ['a bounty id whose day has a leading zero', 'abandonQuest', { questId: 'bounty:03:Graveyard:ghost:collect' }, /questId: expected an id/],
    ['a bounty id with a kind outside the id alphabet', 'abandonQuest', { questId: 'bounty:3:Graveyard:Ghost:collect' }, /questId: expected an id/],
    ['a quest id past the quest id cap', 'abandonQuest', { questId: `bounty:3:${'a'.repeat(400)}:ghost:collect` }, /questId: exceeds 352 UTF-8 bytes/],
    [
      'a bounty held without what it asks',
      'quests',
      { active: [{ questId: 'bounty:3:Graveyard:ghost:collect', progress: [0], definition: { ...bounty, objective: undefined } }], done: [], bounties: [] },
      /definition\.objective/,
    ],
    ['a bounty asking for none', 'quests', { active: [], done: [], bounties: [{ ...bounty, count: 0 }] }, /count: expected a count of 1 or more/],
    [
      'a bounty paying an item of no tier',
      'quests',
      { active: [], done: [], bounties: [{ ...bounty, reward: { coins: 1, gear: 0 } }] },
      /gear: expected a tier/,
    ],
    [
      'a bounty paying negative coins',
      'quests',
      { active: [], done: [], bounties: [{ ...bounty, reward: { coins: -1, gear: 1 } }] },
      /coins: expected a non-negative/,
    ],
    [
      'a bounty paying an item that is no number',
      'quests',
      { active: [], done: [], bounties: [{ ...bounty, reward: { coins: 1, gear: '1' } }] },
      /reward\.gear: expected Int32/,
    ],
    ['a bounty paying no coins at all', 'quests', { active: [], done: [], bounties: [{ ...bounty, reward: { gear: 1 } }] }, /reward\.coins: expected Int32/],
    ['a bounty asking what no bounty asks', 'quests', { active: [], done: [], bounties: [{ ...bounty, objective: 'slay' }] }, /unknown value "slay"/],
    [
      'more bounties than the cap',
      'quests',
      { active: [], done: [], bounties: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBounties }, () => bounty)] },
      /bounties: exceeds 3 records \(got 4\)/,
    ],
    ['a quest to share outside the id alphabet', 'shareQuest', { questId: 'Fighter Trial' }, /questId: expected an id/],
    ['a share of no quest', 'shareQuest', {}, /questId: expected a string, got nothing/],
    ['an answer to offer 0', 'answerQuestOffer', { offerId: 0, take: true }, /offerId: expected an offer id of 1 or more, got 0/],
    ['a fractional offer id', 'answerQuestOffer', { offerId: 1.5, take: true }, /offerId: expected Int32/],
    ['an answer that is neither take nor not', 'answerQuestOffer', { offerId: 1, take: 'yes' }, /take: expected a bool/],
    ['an offer of id 0', 'questOffer', { offerId: 0, fromName: 'Ida', questId: 'a' }, /offerId: expected an offer id of 1 or more, got 0/],
    ['an offer from no one', 'questOffer', { offerId: 1, questId: 'a' }, /fromName: expected a string, got nothing/],
    ['an offer from an over-cap name', 'questOffer', { offerId: 1, fromName: overCapId, questId: 'a' }, /fromName: exceeds 64 UTF-8 bytes/],
    ['an offer of a quest outside the id alphabet', 'questOffer', { offerId: 1, fromName: 'Ida', questId: 'Fighter Trial' }, /questId: expected an id/],
    ['a share reaching fewer than none', 'questShared', { reached: -1 }, /reached: expected a non-negative number/],
    ['an unknown share outcome', 'questShareAnswer', { questId: 'a', name: 'Mira', outcome: 'refused' }, /outcome: unknown value "refused"/],
    ['a share answer from an over-cap name', 'questShareAnswer', { questId: 'a', name: overCapId, outcome: 'took' }, /name: exceeds 64 UTF-8 bytes/],
    ['a share answer without its quest', 'questShareAnswer', { name: 'Mira', outcome: 'took' }, /questId: expected a string, got nothing/],
    ['no bounty running out', 'bountiesRanOut', { count: 0 }, /count: expected a count of 1 or more, got 0/],
    ['a talent to spend outside the id alphabet', 'spendTalent', { talentId: 'followThrough' }, /talentId: expected an id/],
    ['a talent to spend without its id', 'spendTalent', {}, /talentId: expected a string, got nothing/],
    ['a reset without its master', 'resetTalents', {}, /carrierId: expected a string, got nothing/],
    ['a path no role divides into', 'chooseSpec', { carrierId: 'npc:a/b', spec: 'fighter-mage' }, /spec: unknown value "fighter-mage"/],
    ['a path asked of no master', 'chooseSpec', { spec: 'fighter-tank' }, /carrierId: expected a string, got nothing/],
    ['a bar of six places', 'setBar', { places: [...bar, {}] }, /places: exceeds 5 records \(got 6\)/],
    ['a bar of four places', 'setBar', { places: bar.slice(1) }, /places: expected 5 places, got 4/],
    [
      'an ability on two places',
      'setBar',
      { places: [{ abilityId: 'cleave' }, {}, { abilityId: 'cleave' }, {}, {}] },
      /places\[2\]\.abilityId: ability "cleave" on two places/,
    ],
    ['an ability on a place outside the id alphabet', 'setBar', { places: [{ abilityId: 'Deep Mend' }, {}, {}, {}, {}] }, /abilityId: expected an id/],
    ['a path no role divides into in progression', 'progression', { ...progression, spec: 'mystic' }, /spec: unknown value "mystic"/],
    ['progression without its bar', 'progression', { level: 2, experience: 0, talents: [] }, /bar: expected an array, got nothing/],
    [
      'a talent held outside the id alphabet',
      'progression',
      { ...progression, talents: [{ talentId: 'Follow Through', rank: 1 }] },
      /talentId: expected an id/,
    ],
    ['a talent held at no rank', 'progression', { ...progression, talents: [{ talentId: 'strike', rank: 0 }] }, /rank: expected a rank of 1 or more, got 0/],
    ['a fractional rank', 'progression', { ...progression, talents: [{ talentId: 'strike', rank: 1.5 }] }, /fractional 1.5/],
    [
      'a talent held twice',
      'progression',
      {
        ...progression,
        talents: [
          { talentId: 'strike', rank: 1 },
          { talentId: 'strike', rank: 2 },
        ],
      },
      /talents\[1\]\.talentId: talent "strike" held twice/,
    ],
    ['progression without its talents', 'progression', { level: 2, experience: 0 }, /talents: expected an array, got nothing/],
    [
      'more talents than the cap',
      'progression',
      // The first talent is no object, so only a count checked before the talents reports the cap.
      { ...progression, talents: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxTalents }, (_, index) => ({ talentId: `t${index}`, rank: 1 }))] },
      /talents: exceeds 128 records \(got 129\)/,
    ],
    ['an unknown raising state', 'raising', { ...raising, state: 'paused' }, /unknown value "paused"/],
    ['a raise held by no one', 'raising', { ...raising, healerIds: [] }, /healerIds: expected at least one healer/],
    [
      'a raise held by more Healers than the cap',
      'raising',
      // The first id is no string, so only a count checked before the ids reports the cap.
      { ...raising, healerIds: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers }, (_, index) => `h${index}`)] },
      /healerIds: exceeds 32 ids \(got 33\)/,
    ],
    ['a Healer named twice in a raise', 'raising', { ...raising, healerIds: ['a', 'c', 'a'] }, /healerIds\[2\]: duplicate id "a"/],
    ['a Healer id that is no string', 'raising', { ...raising, healerIds: ['a', 7] }, /healerIds\[1\]: expected a string, got number/],
    ['an empty Healer id', 'raising', { ...raising, healerIds: ['a', ''] }, /healerIds\[1\]: expected a non-empty string/],
    ['an over-cap Healer id', 'raising', { ...raising, healerIds: [overCapEntityId] }, /healerIds\[0\]: exceeds 320 UTF-8 bytes/],
    ['a raise past its end', 'raising', { ...raising, progress: 1.5 }, /progress: expected a number from 0 to 1, got 1.5/],
    ['a raise with negative time left', 'raising', { ...raising, seconds: -1 }, /seconds: expected a non-negative number/],
    [
      'a pause for each of fewer Healers than hold on',
      'raising',
      { ...raising, pausedSeconds: [0, 1] },
      /pausedSeconds: expected one pause per Healer \(1\), got 2/,
    ],
    ['a pause that is no number', 'raising', { ...raising, pausedSeconds: ['1'] }, /pausedSeconds\[0\]: expected a finite number, got string/],
    ['a negative pause', 'raising', { ...raising, pausedSeconds: [-1] }, /pausedSeconds\[0\]: expected a non-negative number/],
    ['a blow without its outcome', 'blow', { attackerId: 'a', targetId: 'b' }, /hit: expected a bool/],
    ['a blow without its target', 'blow', { attackerId: 'a', hit: false }, /targetId: expected a string, got nothing/],
    ['an evaded blow that is no bool', 'blow', { attackerId: 'a', targetId: 'b', hit: false, evaded: 1 }, /evaded: expected a bool/],
    ['a blow naming the main hand, which no blow names', 'blow', { attackerId: 'a', targetId: 'b', hit: true, hand: 'mainHand' }, /hand/],
    ['a miss that says what landed', 'blow', { attackerId: 'a', targetId: 'b', hit: false, amount: 3 }, /amount: expected no amount on a miss/],
    ['a hit that says how it was avoided', 'blow', { attackerId: 'a', targetId: 'b', hit: true, amount: 3, avoided: 'dodge' }, /avoided: expected it only/],
    ['an evaded blow that says how it was avoided', 'blow', { attackerId: 'a', targetId: 'b', hit: false, evaded: true, avoided: 'block' }, /avoided/],
    ['an unknown way to avoid a blow', 'blow', { attackerId: 'a', targetId: 'b', hit: false, avoided: 'duck' }, /unknown value "duck"/],
    ['a blow flung at nobody', 'blowFlung', { attackerId: 'a', seconds: 1 }, /targetId: expected a string, got nothing/],
    ['a blow flung to land before it was', 'blowFlung', { attackerId: 'a', targetId: 'b', seconds: -1 }, /seconds: expected a non-negative number/],
    ['a critical strike without its amount', 'blow', { attackerId: 'a', targetId: 'b', hit: true, crit: true }, /amount: expected the amount/],
    ['a critical strike of false', 'blow', { attackerId: 'a', targetId: 'b', hit: true, amount: 3, crit: false }, /crit: expected true or nothing/],
    [
      'a shield that took none',
      'blow',
      { attackerId: 'a', targetId: 'b', hit: true, amount: 3, absorbed: 0 },
      /absorbed: expected an absorbed share of 1 or more/,
    ],
    ['a negative amount', 'blow', { attackerId: 'a', targetId: 'b', hit: true, amount: -1 }, /amount: expected a non-negative number/],
    ['a fractional amount', 'blow', { attackerId: 'a', targetId: 'b', hit: true, amount: 2.5 }, /amount/],
    ['a blow that heals past full', 'blow', { attackerId: 'a', targetId: 'b', hit: true, amount: 3, overheal: 2 }, /overheal: expected nothing here/],
    ['a mend without its target', 'mend', {}, /targetId: expected/],
    ['a mend a shield took', 'mend', { targetId: 'a', amount: 3, absorbed: 2 }, /absorbed: expected nothing here/],
    ['a mend past full without its amount', 'mend', { targetId: 'a', overheal: 2 }, /amount: expected the amount/],
    ['a landing without its amount', 'landed', { targetId: 'a', kind: 'harm' }, /amount: expected the amount that landed/],
    ['a landing of an unknown kind', 'landed', { targetId: 'a', kind: 'slow', amount: 3 }, /unknown value "slow"/],
    ['a heal a shield took', 'landed', { targetId: 'a', kind: 'heal', amount: 3, absorbed: 2 }, /absorbed: expected nothing here/],
    ['a harm past full', 'landed', { targetId: 'a', kind: 'harm', amount: 3, overheal: 2 }, /overheal: expected nothing here/],
    ['a threat status past 3', 'threat', { monsterId: 'monster:7', status: 4 }, /status: expected a status from 0 to 3, got 4/],
    ['a threat without its nightmare', 'threat', { status: 1 }, /monsterId: expected a string, got nothing/],
    ['a negative threat share', 'threat', { monsterId: 'monster:7', status: 1, share: -5 }, /share: expected a non-negative number/],
    ['a pool of light with no radius', 'poolOfLight', { ...poolOfLight, radius: 0 }, /radius: expected a positive length/],
    ['a pool of light with negative time left', 'poolOfLight', { ...poolOfLight, seconds: -1 }, /seconds: expected a non-negative number/],
    ['a pool of light without its id', 'poolOfLight', { ...poolOfLight, id: undefined }, /id: expected/],
    ['a pool of light past the meter cap', 'poolOfLight', { ...poolOfLight, z: 1e9 }, /z: /],
    ['a notice without its nightmare', 'notice', {}, /monsterId: expected a string, got nothing/],
    ['a sensed bearing without its name', 'sensed', { bearings: [{ x: 1, z: 2 }] }, /name: expected a string, got nothing/],
    ['an over-cap sensed name', 'sensed', { bearings: [{ name: overCapId, x: 1, z: 2 }] }, /name: exceeds 64 UTF-8 bytes/],
    [
      'a sensed bearing past the meter cap',
      'sensed',
      { bearings: [{ name: 'Mira', x: 1, z: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1 }] },
      /z: exceeds 10000 meters/,
    ],
    [
      'more sensed bearings than the cap',
      'sensed',
      // The first bearing is no object, so only a count checked before the bearings reports the cap.
      { bearings: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxSensedBearings }, (_, index) => ({ name: `d${index}`, x: 0, z: 0 }))] },
      /bearings: exceeds 32 records \(got 33\)/,
    ],
    ['vitals below 0', 'vitals', { entityId: 'monster:7', health: -0.01 }, /health: expected a number from 0 to 1, got -0.01/],
    ['vitals above 1', 'vitals', { entityId: 'monster:7', health: 1.01 }, /health: expected a number from 0 to 1, got 1.01/],
    ['vitals without their entity', 'vitals', { health: 0.5 }, /entityId: expected a string, got nothing/],
    [
      'more explored lands than the cap',
      'seenGround',
      // The first land is no object, so only a count checked before the lands reports the cap.
      { lands: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands }, (_, index) => ({ sector: `s${index}`, cells: 'AQ==' }))] },
      /lands: exceeds 128 records \(got 129\)/,
    ],
    [
      'a land explored twice',
      'seenGround',
      {
        lands: [
          { sector: 'Graveyard', cells: 'AQ==' },
          { sector: 'Graveyard', cells: 'Ag==' },
        ],
      },
      /lands\[1\]\.sector: land "Graveyard" named twice/,
    ],
    ['an over-cap explored land', 'seenGround', { lands: [{ sector: overCapSectorName, cells: 'AQ==' }] }, /sector: exceeds 247 UTF-8 bytes/],
    ['an explored land without its cells', 'seenGround', { lands: [{ sector: 'Graveyard' }] }, /cells: expected a string, got nothing/],
    ['an explored land with no cells', 'seenGround', { lands: [{ sector: 'Graveyard', cells: '' }] }, /cells: expected a non-empty string/],
    ['cells outside the base64 alphabet', 'seenGround', { lands: [{ sector: 'Graveyard', cells: 'A-_=' }] }, /cells: expected padded base64/],
    ['cells without their padding', 'seenGround', { lands: [{ sector: 'Graveyard', cells: 'AQ' }] }, /cells: expected padded base64/],
    ['cells padded in the middle', 'seenGround', { lands: [{ sector: 'Graveyard', cells: 'AQ==AQ==' }] }, /cells: expected padded base64/],
    [
      'cells one byte past the cap, their text no longer than the cap takes',
      'seenGround',
      { lands: [{ sector: 'Graveyard', cells: encodeBase64(new Uint8Array(SOMNIO_PROTOCOL_CONSTANTS.maxSeenCellsBytes + 1)) }] },
      /cells: exceeds 5120 bytes \(got 5121\)/,
    ],
    [
      'a text longer than any cells, before it is read as base64',
      'seenGround',
      { lands: [{ sector: 'Graveyard', cells: '!'.repeat(6829) }] },
      /cells: exceeds 6828 UTF-8 bytes \(got 6829\)/,
    ],
    [
      'more nearby dreamers than the cap',
      'nearbyVitals',
      // The first dreamer is no object, so only a count checked before the dreamers reports the cap.
      { dreamers: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxNearbyVitals }, (_, index) => ({ entityId: `d${index}`, health: 1 }))] },
      /dreamers: exceeds 128 records \(got 129\)/,
    ],
    [
      'a nearby dreamer named twice',
      'nearbyVitals',
      {
        dreamers: [
          { entityId: 'a', health: 1 },
          { entityId: 'a', health: 0.5 },
        ],
      },
      /dreamers\[1\]\.entityId: dreamer "a" named twice/,
    ],
    ['a nearby dreamer above full health', 'nearbyVitals', { dreamers: [{ entityId: 'a', health: 1.01 }] }, /health: expected a number from 0 to 1, got 1.01/],
    [
      'more hunters than the cap',
      'hunters',
      // The first id is no string, so only a count checked before the ids reports the cap.
      { monsterIds: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxHunters }, (_, index) => `monster:${index}`)] },
      /monsterIds: exceeds 64 ids \(got 65\)/,
    ],
    ['a hunter named twice', 'hunters', { monsterIds: ['monster:7', 'monster:7'] }, /monsterIds\[1\]: duplicate id "monster:7"/],
    ['an ability id outside the id alphabet', 'useAbility', { abilityId: 'Brace' }, /abilityId: expected an id/],
    ['a use of no ability', 'useAbility', {}, /abilityId: expected a string, got nothing/],
    ['an ability used by no one', 'ability', { abilityId: 'brace' }, /entityId: expected a string, got nothing/],
    ['an empty ability target', 'ability', { entityId: 'a', abilityId: 'brace', targetId: '' }, /targetId: expected a non-empty string/],
    ['an unknown ability phase', 'ability', { entityId: 'a', abilityId: 'deep-mend', phase: 'paused' }, /unknown value "paused"/],
    ['a channel begun without its length', 'ability', { entityId: 'a', abilityId: 'deep-mend', phase: 'start' }, /seconds: expected the seconds of a channel/],
    ['a channel under way without its time left', 'ability', { entityId: 'a', abilityId: 'deep-mend', phase: 'channel' }, /seconds: expected the seconds/],
    [
      'a channel with negative time left',
      'ability',
      { entityId: 'a', abilityId: 'deep-mend', phase: 'channel', seconds: -1 },
      /seconds: expected a non-negative number/,
    ],
    [
      'a landed channel with seconds',
      'ability',
      { entityId: 'a', abilityId: 'deep-mend', phase: 'done', seconds: 0 },
      /seconds: expected no seconds outside a channel/,
    ],
    ['an instant ability with seconds', 'ability', { entityId: 'a', abilityId: 'brace', seconds: 1 }, /seconds: expected no seconds outside a channel/],
    ['an evasion that is no bool', 'ability', { entityId: 'a', abilityId: 'dream-bolt', evaded: 1 }, /evaded: expected a bool/],
    ['an effect id outside the id alphabet', 'effects', { entityId: 'a', effects: [{ effectId: 'Braced', seconds: 1 }] }, /effectId: expected an id/],
    [
      'an effect with negative time left',
      'effects',
      { entityId: 'a', effects: [{ effectId: 'braced', seconds: -1 }] },
      /seconds: expected a non-negative number/,
    ],
    [
      'more effects than the cap',
      'effects',
      // The first effect is no object, so only a count checked before the effects reports the cap.
      { entityId: 'a', effects: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxEntityEffects }, (_, index) => ({ effectId: `e${index}` }))] },
      /effects: exceeds 32 records \(got 33\)/,
    ],
    ['a global cooldown with negative time left', 'cooldowns', { globalSeconds: -0.5, cooldowns: [] }, /globalSeconds: expected a non-negative number/],
    ['a cooldown without its time left', 'cooldowns', { globalSeconds: 0, cooldowns: [{ abilityId: 'brace' }] }, /seconds: expected a finite number/],
    [
      'a move cooldown with negative time left',
      'cooldowns',
      { globalSeconds: 0, cooldowns: [], moves: { swapSeconds: -1 } },
      /moves\.swapSeconds: expected a non-negative number/,
    ],
    [
      'a follow cooldown with negative time left',
      'cooldowns',
      { globalSeconds: 0, cooldowns: [], moves: { followSeconds: -1 } },
      /moves\.followSeconds: expected a non-negative number/,
    ],
    ['move cooldowns that are no object', 'cooldowns', { globalSeconds: 0, cooldowns: [], moves: 5 }, /moves: expected an object/],
    [
      'more cooldowns than the cap',
      'cooldowns',
      // The first cooldown is no object, so only a count checked before the cooldowns reports the cap.
      {
        globalSeconds: 0,
        cooldowns: [7, ...Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxAbilityCooldowns }, (_, index) => ({ abilityId: `a${index}`, seconds: 1 }))],
      },
      /cooldowns: exceeds 32 records \(got 33\)/,
    ],
    ['an unknown speech kind on a clientSay', 'clientSay', { text: 'hallo', kind: 'sing' }, /unknown value "sing"/],
    ['a clientSay without its kind', 'clientSay', { text: 'hallo' }, /kind: expected a string, got nothing/],
    ['an unknown locale on a login', 'login', { email: 'info@example.com', password: 'hunter2', locale: 'fr' }, /locale: unknown value "fr"/],
    ['an unknown locale on a redeemSession', 'redeemSession', { token: 'tok-abc', locale: 'en-GB' }, /locale: unknown value "en-GB"/],
    ['an unknown speech kind on a serverSay', 'serverSay', { ...say, kind: 'sing' }, /unknown value "sing"/],
    ['a clarity below 0', 'serverSay', { ...say, clarity: -0.1 }, /clarity: expected a number from 0 to 1, got -0.1/],
    ['a clarity above 1', 'serverSay', { ...say, clarity: 1.5 }, /clarity: expected a number from 0 to 1, got 1.5/],
    ['a voice past the meter cap', 'serverSay', { ...say, x: SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters + 1 }, /x: exceeds 10000 meters/],
  ])('rejects %s', (_case, tag, payload, expected) => {
    expect(() => decodeSomnioMessage(frame(tag, payload))).toThrow(expected);
  });

  /** One byte under the rejection, so the cases above pin boundaries rather than "large values fail". */
  it('accepts values at their caps', () => {
    const atCapEntityId = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxEntityIdUTF8Bytes);
    const atCapId = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes);
    const atCapSectorName = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSectorNameUTF8Bytes);
    expect(() => decodeSomnioMessage(frame('target', { targetId: atCapEntityId }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('interact', { carrierId: `npc:${atCapSectorName}/${atCapId}` }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('interact', { carrierId: `fixture:${atCapSectorName}/${atCapId}` }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('useDoor', { sector: atCapSectorName, doorId: atCapId }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('doorRefused', { sector: atCapSectorName, doorId: atCapId }))).not.toThrow();
    expect(() =>
      decodeSomnioMessage(frame('enterSpace', { spaceId: atCapSectorName, selfId: 'a', people: 'vigils', worldSeconds: 0, placementRevision: 0 })),
    ).not.toThrow();
    expect(() => decodeSomnioMessage(frame('move', { ...move, x: -SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('move', { ...move, placementRevision: 0 }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('move', { ...move, placementRevision: 2_147_483_647 }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('posture', { entityId: 'a', posture: { pose: 'seated', seat }, entry: 7, placementRevision: 0 }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('posture', { entityId: 'a', posture: {}, exit: 7, placementRevision: 2_147_483_647 }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('posture', { entityId: 'a', posture: { pose: 'lying' }, exit: 0 }))).not.toThrow();
    expect(() =>
      decodeSomnioMessage(frame('enterSpace', { spaceId: 'outdoors', selfId: 'a', people: 'vigils', worldSeconds: 0, placementRevision: 0 })),
    ).not.toThrow();
    expect(() => decodeSomnioMessage(frame('inventory', { ...inventory, coins: 0, bag: [{ place: 0, item: { ...item, baseId: atCapId } }] }))).not.toThrow();
    const atCapBag = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems }, (_, index) => ({
      place: SOMNIO_PROTOCOL_CONSTANTS.maxBagItems - 1 - index,
      item: { ...item, id: `i${index}` },
    }));
    expect(() => decodeSomnioMessage(frame('inventory', { ...inventory, bag: atCapBag }))).not.toThrow();
    const atCapAffixes = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxItemAffixes }, () => item.affixes[0]);
    expect(() => decodeSomnioMessage(frame('inventory', { ...inventory, bag: [{ place: 0, item: { ...item, affixes: atCapAffixes } }] }))).not.toThrow();
    const everySlotWorn = EQUIP_SLOTS.map((slot) => ({ slot, item }));
    expect(() => decodeSomnioMessage(frame('inventory', { ...inventory, equipped: everySlotWorn }))).not.toThrow();
    const wornAndStacked = [
      { place: 0, item: { ...item, wear: 1, count: 2 } },
      { place: 1, item: { ...item, wear: 100, count: 20 } },
    ];
    expect(() => decodeSomnioMessage(frame('inventory', { ...inventory, bag: wornAndStacked }))).not.toThrow();
    const atCapChest = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves * SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces }, (_, index) => ({
      shelf: Math.floor(index / SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces),
      place: index % SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces,
      item: { ...item, id: `i${index}` },
    }));
    expect(() => decodeSomnioMessage(frame('chest', { ...chest, shelves: SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves, items: atCapChest }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('dropCoins', { amount: 1, heading: 0 }))).not.toThrow();
    const atCapMoves = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame }, (_, index) => ({ ...move, id: `m${index}` }));
    expect(() => decodeSomnioMessage(frame('moves', { moves: atCapMoves }))).not.toThrow();
    const atCapTalents = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxTalents }, (_, index) => ({ talentId: `t${index}`, rank: 1 }));
    expect(() => decodeSomnioMessage(frame('progression', { ...progression, talents: atCapTalents }))).not.toThrow();
    expect(() => decodeSomnioMessage(frame('setBar', { places: bar }))).not.toThrow();
    const atCapHealers = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers }, (_, index) => `h${index}`);
    expect(() => decodeSomnioMessage(frame('raising', { targetId: 'b', healerIds: atCapHealers, state: 'holding', progress: 0, seconds: 0 }))).not.toThrow();
    const atCapCharacters = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount }, (_, index) => ({
      ...character,
      id: `c${index}`,
      name: atCapId,
      outfit: [],
      place: { spaceId: 'outdoors', x: 1, z: 2 },
    }));
    expect(() => decodeSomnioMessage(frame('characters', { characters: atCapCharacters }))).not.toThrow();
    const atCapEffects = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxEntityEffects }, (_, index) => ({ effectId: `e${index}`, seconds: 1 }));
    expect(() => decodeSomnioMessage(frame('effects', { entityId: 'a', effects: atCapEffects }))).not.toThrow();
    const atCapCooldowns = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxAbilityCooldowns }, (_, index) => ({ abilityId: `a${index}`, seconds: 1 }));
    expect(() => decodeSomnioMessage(frame('cooldowns', { globalSeconds: 0, cooldowns: atCapCooldowns }))).not.toThrow();
    const atCapQuests = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests }, (_, index) => ({
      questId: `q${index}`,
      progress: Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives }, () => 0),
    }));
    const atCapDone = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxDoneQuests }, (_, index) => `d${index}`);
    const atCapBounties = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxBounties }, () => bounty);
    expect(() => decodeSomnioMessage(frame('quests', { active: atCapQuests, done: atCapDone, bounties: atCapBounties }))).not.toThrow();
    const longest = bountyId({
      day: 2_147_483_647,
      land: 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSectorNameUTF8Bytes),
      monsterKind: 'k'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes),
      objective: 'driveOff',
    });
    expect(() => decodeSomnioMessage(frame('abandonQuest', { questId: longest }))).not.toThrow();
    const atCapBearings = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxSensedBearings }, (_, index) => ({ name: `d${index}`, x: 0, z: 0 }));
    expect(() => decodeSomnioMessage(frame('sensed', { bearings: atCapBearings }))).not.toThrow();
    const atCapNearby = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxNearbyVitals }, (_, index) => ({ entityId: `d${index}`, health: 1 }));
    expect(() => decodeSomnioMessage(frame('nearbyVitals', { dreamers: atCapNearby }))).not.toThrow();
    const atCapHunters = Array.from({ length: SOMNIO_PROTOCOL_CONSTANTS.maxHunters }, (_, index) => `monster:${index}`);
    expect(() => decodeSomnioMessage(frame('hunters', { monsterIds: atCapHunters }))).not.toThrow();
  });
});

describe('round trips', () => {
  /** The database repository writes and reads the same bytes through `Buffer`. */
  it.each([0, 1, 2, 3, 4, 5, 6, 256])('writes and reads %i bytes as Node does, and tells how many a text holds', (length) => {
    const bytes = Uint8Array.from({ length }, (_, index) => 255 - index);
    expect(encodeBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    expect(base64ByteLength(encodeBase64(bytes))).toBe(length);
  });

  it('reads a bounty id back to what it names, a land holding a colon included', () => {
    const parts = { day: 168000, land: 'Old:Graves', monsterKind: 'skeleton-warrior', objective: 'driveOff' } as const;
    expect(bountyId(parts)).toBe('bounty:168000:Old:Graves:skeleton-warrior:driveOff');
    expect(bountyIdParts(bountyId(parts))).toEqual(parts);
    expect([bountyIdParts('fighter-trial'), bountyIdParts('bounty:2147483648:Graveyard:ghost:collect')]).toEqual([undefined, undefined]);
  });

  it.each(GOLDEN_FRAME_ENTRIES.map((entry) => [entry.name, entry.message] as const))('%s round-trips', (_name, message) => {
    expect(roundTrip(message)).toEqual(message);
  });

  it('login round-trips without the optional token request', () => {
    const message: SomnioMessage = {
      tag: 'login',
      payload: { email: 'info@example.com', password: 'hunter2' },
    };
    const decoded = roundTrip(message);
    expect(decoded).toEqual(message);
    expect('requestSessionToken' in decoded.payload).toBe(false);
  });

  /** Without a locale the server speaks English, so the key must stay absent rather than decode to a default. */
  it.each(['login', 'redeemSession'] as const)('%s decodes without a locale, and with each locale', (tag) => {
    const payload = tag === 'login' ? { email: 'info@example.com', password: 'hunter2' } : { token: 'tok-abc' };
    expect('locale' in decodeSomnioMessage(frame(tag, payload)).payload).toBe(false);
    for (const locale of LOCALES) expect(decodeSomnioMessage(frame(tag, { ...payload, locale }))).toEqual({ tag, payload: { ...payload, locale } });
  });

  /** The golden catalog records one member of each result set, and not this one. */
  it.each(['loginResult', 'registerResult'] as const)('%s decodes a throttled result', (tag) => {
    expect(decodeSomnioMessage(frame(tag, { result: 'throttled' }))).toEqual({ tag, payload: { result: 'throttled' } });
  });

  /** A bounty that pays coins alone must stay without an item rather than decode to a tier. */
  it('quests decodes a bounty that pays no item without a gear key', () => {
    const bounty = { day: 3, land: 'Graveyard', monsterKind: 'ghost', objective: 'collect', count: 4, reward: { coins: 48, gear: null } };
    const decoded = decodeSomnioMessage(frame('quests', { active: [], done: [], bounties: [bounty] }));
    expect(decoded).toEqual({ tag: 'quests', payload: { active: [], done: [], bounties: [{ ...bounty, reward: { coins: 48 } }] } });
  });

  it('progression decodes a dreamer with no role and no path without the keys, and an empty place without its ability', () => {
    const decoded = decodeSomnioMessage(
      frame('progression', { level: 1, experience: 0, role: null, spec: null, talents: [], bar: [{ abilityId: null }, {}, {}, {}, {}] }),
    );
    expect(decoded).toEqual({ tag: 'progression', payload: { level: 1, experience: 0, talents: [], bar: [{}, {}, {}, {}, {}] } });
  });

  /** Without a target a `target` clears, so the key must stay absent. */
  it('effects decodes an effect that lasts as long as its holder without a seconds key', () => {
    const decoded = decodeSomnioMessage(frame('effects', { entityId: 'monster:7', effects: [{ effectId: 'stony' }] }));
    expect(decoded).toEqual({ tag: 'effects', payload: { entityId: 'monster:7', effects: [{ effectId: 'stony' }] } });
  });

  it('target round-trips without a target', () => {
    const message: SomnioMessage = { tag: 'target', payload: {} };
    const decoded = roundTrip(message);
    expect(decoded).toEqual(message);
    expect('targetId' in decoded.payload).toBe(false);
  });

  it('entity decodes an NPC without a service without the key', () => {
    const decoded = decodeSomnioMessage(
      frame('entity', { id: 'a', kind: 'npc', characterModelId: 'libus', name: 'Libus', radius: 0.3, x: 0, z: 0, facing: 0, gait: 'walk', condition: 'hale' }),
    );
    expect('service' in decoded.payload).toBe(false);
    expect('people' in decoded.payload).toBe(false);
    expect('outfit' in decoded.payload).toBe(false);
    expect('rank' in decoded.payload).toBe(false);
    expect('trait' in decoded.payload).toBe(false);
    expect('posture' in decoded.payload).toBe(false);
    expect('level' in decoded.payload).toBe(false);
  });

  /** A standing dreamer with drawn hands is told by keys left out, so a frame sending them as null must decode without them. */
  it('posture decodes a standing, drawn dreamer without pose, seat, facing, turn, or sheathed keys', () => {
    const decoded = decodeSomnioMessage(frame('posture', { entityId: 'a', posture: { pose: null, seat: null, facing: null, turn: null, sheathed: null } }));
    expect(decoded).toEqual({ tag: 'posture', payload: { entityId: 'a', posture: {} } });
  });

  /** A dreamer coming into view of an attacker learns the stance from the `entity` frame alone. */
  it('entity round-trips an attacking dreamer', () => {
    const message: SomnioMessage = {
      tag: 'entity',
      payload: {
        id: 'a',
        kind: 'player',
        people: 'vigils',
        name: 'Aurel',
        radius: 0.3,
        x: 0,
        z: 0,
        facing: 0,
        gait: 'walk',
        condition: 'hale',
        level: 1,
        outfit: [],
        posture: { attacking: true },
      },
    };
    expect(roundTrip(message)).toEqual(message);
  });

  /** A move is sent as it is cast with all of its whole warning still to run. */
  it('telegraph round-trips one with its whole warning left', () => {
    const message: SomnioMessage = {
      tag: 'telegraph',
      payload: { id: 'telegraph-1', casterId: 'monster:3', kind: 'sting', x: 4, z: 6, heading: 30, seconds: 3, totalSeconds: 3 },
    };
    expect(roundTrip(message)).toEqual(message);
  });

  /** A verb with nothing to say still has to carry an object, and whatever a client puts in it is dropped. */
  it.each(['wake', 'leaveGame', 'revokeOtherSessions'] as const)('%s decodes to an empty payload', (tag) => {
    expect(decodeSomnioMessage(frame(tag, { extra: 1 }))).toEqual({ tag, payload: {} });
  });

  /** Only the frame a trade produced says what was traded, so every other frame must decode without the key. */
  it('inventory decodes a frame no trade produced without a trade key', () => {
    const inventory = { coins: 100, equipped: [], bag: [] };
    const decoded = decodeSomnioMessage(frame('inventory', { ...inventory, trade: null }));
    expect(decoded).toEqual({ tag: 'inventory', payload: inventory });
    expect('trade' in decoded.payload).toBe(false);
  });

  /** The golden frames carry an Epic's line on each item frame and outfit piece. A neutral one sent with `line: null` decodes without the key. */
  it('decodes a neutral item, trade, drop, and outfit piece without a line key', () => {
    const item = { id: 'cap-1', baseId: 'cap', tier: 3, rarity: 'rare', line: null, affixes: [], requiredLevel: 13 };
    const contents = { kind: 'item', baseId: 'cap', tier: 3, rarity: 'rare', line: null };
    const inventory = decodeSomnioMessage(
      frame('inventory', {
        coins: 0,
        equipped: [{ slot: 'head', item }],
        bag: [],
        trade: { kind: 'sold', baseId: 'cap', tier: 3, rarity: 'rare', line: null, coins: 60 },
        dropped: contents,
      }),
    );
    const loot = decodeSomnioMessage(frame('loot', { lootId: 'loot-1', x: 0, z: 0, contents }));
    const outfit = decodeSomnioMessage(frame('outfit', { entityId: 'a', outfit: [{ slot: 'head', baseId: 'cap', tier: 3, line: null }] }));
    if (inventory.tag !== 'inventory' || loot.tag !== 'loot' || outfit.tag !== 'outfit') throw new Error('decoded the wrong tag');
    const decoded = [
      inventory.payload.equipped[0]!.item,
      inventory.payload.trade!,
      inventory.payload.dropped!,
      loot.payload.contents,
      outfit.payload.outfit[0]!,
    ];
    expect(decoded.map((value) => 'line' in value)).toEqual([false, false, false, false, false]);
  });

  it("entity decodes an NPC's outfit of items and NPC-only pieces", () => {
    const outfit = [
      { slot: 'mainHand', wearId: 'rolling-pin' },
      { slot: 'chest', wearId: 'apron' },
      { slot: 'feet', baseId: 'boots', tier: 1 },
    ];
    const decoded = decodeSomnioMessage(
      frame('entity', {
        id: 'npc:EdariaSquare/baker',
        kind: 'npc',
        characterModelId: 'dreamer-sopors',
        name: 'Baker',
        radius: 0.3,
        x: 0,
        z: 0,
        facing: 0,
        gait: 'walk',
        condition: 'hale',
        outfit,
      }),
    );
    expect(decoded.tag === 'entity' && decoded.payload.outfit).toEqual(outfit);
  });

  it('sameOutfit tells an NPC-only piece from another and from an item', () => {
    const apron: OutfitPiece[] = [{ slot: 'chest', wearId: 'apron' }];
    const robe: OutfitPiece[] = [{ slot: 'chest', wearId: 'robe' }];
    const tunic: OutfitPiece[] = [{ slot: 'chest', baseId: 'tunic', tier: 1 }];
    expect([sameOutfit(apron, robe), sameOutfit(apron, tunic), sameOutfit(apron, [{ ...apron[0]! }])]).toEqual([false, false, true]);
  });

  it('sameOutfit tells two outfits apart by a line alone', () => {
    const neutral: OutfitPiece[] = [{ slot: 'head', baseId: 'cap', tier: 3 }];
    const healer: OutfitPiece[] = [{ slot: 'head', baseId: 'cap', tier: 3, line: 'healer' }];
    const mystic: OutfitPiece[] = [{ slot: 'head', baseId: 'cap', tier: 3, line: 'mystic' }];
    expect([sameOutfit(neutral, healer), sameOutfit(healer, mystic), sameOutfit(healer, [{ ...healer[0]! }])]).toEqual([false, false, true]);
  });

  /** World time is fractional and far past what an integer or a narrowed float field could carry. */
  it('enterSpace round-trips a fractional world time near year 500 exactly', () => {
    const message: SomnioMessage = {
      tag: 'enterSpace',
      payload: { spaceId: 'EdariaLibrary', selfId: 'a', people: 'vigils', worldSeconds: 500 * 12 * 28 * 86_400 + 0.125, placementRevision: 7 },
    };
    expect(roundTrip(message)).toEqual(message);
  });

  /** A resume straight into the world learns the player's own people from `enterSpace` alone. */
  it.each(['vigils', 'sopors', 'umbrae', 'lumina'])('enterSpace round-trips the people %s', (people) => {
    const message: SomnioMessage = { tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId: 'a', people, worldSeconds: 0, placementRevision: 0 } };
    expect(roundTrip(message)).toEqual(message);
  });
});

describe('UTF-8 byte counting', () => {
  /**
   * `String.prototype.length` counts UTF-16 code units, so it disagrees with every protocol byte cap
   * the moment a field carries non-ASCII text. These are the cases that actually diverge.
   */
  it.each([
    ['Grussformel', 11, 11],
    ['Grüße', 5, 7],
    ['Gespenst \u{1F47B}', 11, 13],
  ])('%s is %i UTF-16 units but %i UTF-8 bytes', (text, units, bytes) => {
    expect(text.length).toBe(units);
    expect(utf8ByteLength(text)).toBe(bytes);
  });

  it('truncates on a code-point boundary rather than splitting a character', () => {
    const truncated = truncateToUTF8Bytes('äää', 3);
    expect(utf8ByteLength(truncated)).toBeLessThanOrEqual(3);
    expect(truncated).toBe('ä');
  });

  it('truncates an astral character without emitting a replacement character', () => {
    const truncated = truncateToUTF8Bytes('\u{1F47B}\u{1F47B}', 6);
    expect(truncated).toBe('\u{1F47B}');
    expect(truncated).not.toContain('�');
  });
});

/**
 * Literal pins for the string sets this package owns.
 *
 * Nothing else catches a renamed member: every consumer encodes and decodes with the same constant,
 * so a rename round-trips cleanly through the codec tests, and the golden frames record one member
 * per set, never the whole set. The tables are literal here, not read from another file: this
 * package is the single implementation.
 */
describe('string literal sets', () => {
  it('pins EntityKind', () => {
    expect(ENTITY_KINDS).toEqual(['player', 'npc', 'monster', 'summon']);
  });

  it('pins Gait', () => {
    expect(GAITS).toEqual(['walk', 'jog', 'run']);
  });

  it('pins Emote', () => {
    expect(EMOTES).toEqual(['wave', 'cheer', 'bow', 'salute', 'point', 'laugh', 'cry', 'dance', 'kneel', 'sit', 'lie', 'pushups', 'situps']);
  });

  it('pins ForcedMove', () => {
    expect(FORCED_MOVES).toEqual(['swap', 'push']);
  });

  it('pins Pose', () => {
    expect(POSES).toEqual(['sitting', 'lying', 'pushups', 'situps', 'seated', 'dancing', 'kneeling', 'laughing', 'crying']);
  });

  it('pins GroundShapeKind', () => {
    expect(GROUND_SHAPE_KINDS).toEqual(['stroke', 'polygon']);
  });

  it('pins EquipSlot', () => {
    expect(EQUIP_SLOTS).toEqual(['mainHand', 'offHand', 'head', 'shoulders', 'chest', 'hands', 'legs', 'feet', 'neck', 'bracelet1', 'bracelet2']);
  });

  it('pins Hand', () => {
    expect(HANDS).toEqual(['mainHand', 'offHand']);
  });

  it('pins Rarity', () => {
    expect(RARITIES).toEqual(['common', 'uncommon', 'rare', 'epic']);
  });

  it('pins SectorKind', () => {
    expect(SECTOR_KINDS).toEqual(['outdoor', 'interior']);
  });

  it('pins LoginResult', () => {
    expect(LOGIN_RESULTS).toEqual(['ok', 'badCredentials', 'alreadyLoggedIn', 'throttled']);
  });

  it('pins CharacterResult', () => {
    expect(CHARACTER_RESULTS).toEqual(['ok', 'nameExists', 'nameNotAllowed', 'full', 'failure']);
  });

  it('pins RegisterResult', () => {
    expect(REGISTER_RESULTS).toEqual(['ok', 'emailExists', 'failure', 'throttled']);
  });

  it('pins Role', () => {
    expect(ROLES).toEqual(['fighter', 'healer', 'mystic']);
  });

  it('pins Spec', () => {
    expect(SPECS).toEqual(['fighter-tank', 'fighter-blades', 'healer-mender', 'healer-warden', 'mystic-shadow', 'mystic-summoner']);
  });

  it('pins Service', () => {
    expect(SERVICES).toEqual(['fighterMaster', 'healerMaster', 'mysticMaster', 'shopkeeper', 'bountyBoard', 'smith', 'market', 'chest']);
  });

  it('pins Locale', () => {
    expect(LOCALES).toEqual(['en', 'de']);
  });

  it('pins Condition', () => {
    expect(CONDITIONS).toEqual(['hale', 'grazed', 'wounded', 'hurt', 'failing', 'fallen']);
  });

  it('pins RaisingState', () => {
    expect(RAISING_STATES).toEqual(['holding', 'broken', 'done']);
  });

  it('pins ThingVerb', () => {
    expect(THING_VERBS).toEqual(['light', 'douse', 'open', 'dig', 'ring', 'pick', 'brush', 'turn', 'cut', 'set', 'search']);
  });

  it('pins HandlingState', () => {
    expect(HANDLING_STATES).toEqual(['begun', 'done', 'broken']);
  });

  it('pins AbilityPhase', () => {
    expect(ABILITY_PHASES).toEqual(['start', 'channel', 'done', 'broken']);
  });

  it('pins SpeechKind', () => {
    expect(SPEECH_KINDS).toEqual(['whisper', 'say', 'yell']);
  });

  it('pins Avoidance', () => {
    expect(AVOIDANCES).toEqual(['dodge', 'parry', 'block']);
  });

  it('pins LandedKind', () => {
    expect(LANDED_KINDS).toEqual(['harm', 'heal']);
  });

  it('pins TradeKind', () => {
    expect(TRADE_KINDS).toEqual(['bought', 'sold', 'boughtBack', 'repaired', 'reset', 'shelf']);
  });

  it('pins LootKind', () => {
    expect(LOOT_KINDS).toEqual(['item', 'trophy', 'coins']);
  });

  it('pins NightmareRank', () => {
    expect(NIGHTMARE_RANKS).toEqual(['elite', 'boss']);
  });

  it('pins BountyObjective', () => {
    expect(BOUNTY_OBJECTIVES).toEqual(['driveOff', 'collect']);
  });

  it('pins QuestShareOutcome', () => {
    expect(QUEST_SHARE_OUTCOMES).toEqual(['took', 'didNotTake', 'logFull', 'holds', 'done', 'bountiesTaken', 'cannotYet']);
  });

  it('pins TelegraphKind', () => {
    expect(TELEGRAPH_KINDS).toEqual(['wail', 'sting', 'wing-gust', 'choke', 'bloom', 'bud', 'charge', 'roar', 'wave', 'pull', 'noon']);
  });

  it('pins BossMoment', () => {
    expect(BOSS_MOMENTS).toEqual(['call', 'rouse', 'fullBloom', 'crash']);
  });

  it('pins BudOutcome', () => {
    expect(BUD_OUTCOMES).toEqual(['opened', 'burst']);
  });
});

/**
 * The protocol constants as literals. The client holds the `helloVersion` the server sends to strict
 * equality; the byte caps are what the registration form and the server's handlers both read.
 */
describe('protocol constants', () => {
  it('pins the frame and handshake constants', () => {
    expect(SOMNIO_PROTOCOL_CONSTANTS.helloVersion).toBe(51);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength).toBe(1_048_576);
    expect(SOMNIO_PROTOCOL_CONSTANTS.frameSizeSlack).toBe(64);
    expect(MAX_WIRE_FRAME_SIZE).toBe(1_048_640);
  });

  it('pins the byte caps', () => {
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes).toBe(64);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxPasswordUTF8Bytes).toBe(128);
    expect(SOMNIO_PROTOCOL_CONSTANTS.minPasswordUTF8Bytes).toBe(8);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes).toBe(256);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSessionTokenUTF8Bytes).toBe(256);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxEntityIdUTF8Bytes).toBe(320);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorNameUTF8Bytes).toBe(247);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxQuestIdUTF8Bytes).toBe(352);
  });

  it('pins the world caps', () => {
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxCoordinateMeters).toBe(10_000);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorExtentMeters).toBe(512);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorPlacements).toBe(4096);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorBlockers).toBe(4096);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorDoors).toBe(4096);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorFixtures).toBe(4096);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorThings).toBe(4096);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorSights).toBe(256);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSightArms).toBe(8);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundMarks).toBe(512);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSectorGroundPoints).toBe(8192);
    expect(SOMNIO_PROTOCOL_CONSTANTS.markFeatherMeters).toBe(0.6);
    expect(SOMNIO_PROTOCOL_CONSTANTS.markEdgeNoiseMeters).toBe(0.375);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxMarkStrokeRadiusMeters).toBe(10);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxRaiseHealers).toBe(32);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxBagItems).toBe(24);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSeatPlaces).toBe(24);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxStack).toBe(20);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems).toBe(24);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxDayGoods).toBe(6);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxChestShelves).toBe(5);
    expect(SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces).toBe(24);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxActiveQuests).toBe(10);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxQuestObjectives).toBe(8);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxHandledThings).toBe(32);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxDoneQuests).toBe(256);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxBounties).toBe(3);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxItemAffixes).toBe(8);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxTalents).toBe(128);
    expect(SOMNIO_PROTOCOL_CONSTANTS.barPlaces).toBe(5);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxEntityEffects).toBe(32);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxAbilityCooldowns).toBe(32);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSensedBearings).toBe(32);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSeenLands).toBe(128);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxSeenCellsBytes).toBe(5120);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxNearbyVitals).toBe(128);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxHunters).toBe(64);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount).toBe(4);
    expect(SOMNIO_PROTOCOL_CONSTANTS.maxMovesPerFrame).toBe(256);
    expect(LEVEL_CAP).toBe(30);
  });
});

/**
 * The field-level byte caps.
 *
 * These are hostile-server guards rather than conveniences — the server bounds what it *accepts*,
 * nothing bounds what it sends — so "the call is present" and "the call fires" are different claims,
 * and only the second one protects anything. `maxFrameLength` is a frame-level check and is covered
 * separately; a 1 MiB `serverSay` sits comfortably inside it.
 */
describe('inbound field byte caps', () => {
  const say = { entityId: 'a', name: 'Alice', kind: 'say', clarity: 1, x: 0, z: 0 };

  it('rejects a serverSay past the say cap', () => {
    const overCap = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes + 1);
    expect(() => decodeSomnioMessage(frame('serverSay', { ...say, text: overCap }))).toThrow(WireDecodingError);
    // One byte under is accepted, so the test pins the boundary rather than "long strings fail".
    const atCap = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes);
    expect(() => decodeSomnioMessage(frame('serverSay', { ...say, text: atCap }))).not.toThrow();
  });

  /** A speaker's name is an entity name by another route, bounded the same way. */
  it('truncates an over-cap speaker name on a serverSay instead of rejecting the frame', () => {
    const cap = SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes;
    const decoded = decodeSomnioMessage(frame('serverSay', { ...say, name: 'a'.repeat(cap + 40), text: 'hallo' }));
    if (decoded.tag !== 'serverSay') throw new Error('expected a serverSay frame');
    expect(utf8ByteLength(decoded.payload.name)).toBe(cap);
  });

  /** Counted in UTF-8 bytes, not code units: 100 emoji are 400 bytes but a `.length` of 200. */
  it('counts the say cap in UTF-8 bytes rather than code units', () => {
    const emoji = '😀'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes / 4 + 1);
    expect(emoji.length).toBeLessThan(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes);
    expect(utf8ByteLength(emoji)).toBeGreaterThan(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes);
    expect(() => decodeSomnioMessage(frame('serverSay', { ...say, text: emoji }))).toThrow(WireDecodingError);
  });

  it('rejects an adminSay past the say cap', () => {
    const overCap = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes + 1);
    expect(() => decodeSomnioMessage(frame('adminSay', { text: overCap }))).toThrow(WireDecodingError);
  });

  it('rejects a sessionToken past the token cap', () => {
    const overCap = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSessionTokenUTF8Bytes + 1);
    expect(() => decodeSomnioMessage(frame('sessionToken', { token: overCap, expiresInSeconds: 60 }))).toThrow(WireDecodingError);
  });

  /**
   * An entity name is retained three times over — the entity map, the roster (which re-runs a
   * collating sort on every arrival), and the `left` chat line — so it costs far more than the one
   * bitmap `renderName` clamps at raster time.
   *
   * Truncated rather than rejected, and the distinction is the point: this field also carries
   * operator-authored NPC and monster names, which nothing in the sector format bounds. Rejecting
   * would refuse a whole sector on nothing worse than a long label.
   */
  it('truncates an over-cap entity name instead of rejecting the frame', () => {
    const base = { id: 'a', kind: 'npc', characterModelId: 'libus', radius: 0.3, x: 0, z: 0, facing: 0, gait: 'walk', condition: 'hale' };
    const cap = SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes;
    const decoded = decodeSomnioMessage(frame('entity', { ...base, name: 'a'.repeat(cap + 40) }));
    if (decoded.tag !== 'entity') throw new Error('expected an entity frame');
    expect(utf8ByteLength(decoded.payload.name)).toBe(cap);

    const atCap = 'a'.repeat(cap);
    const kept = decodeSomnioMessage(frame('entity', { ...base, name: atCap }));
    if (kept.tag !== 'entity') throw new Error('expected an entity frame');
    expect(kept.payload.name).toBe(atCap);
  });

  /** An emoter's and their target's names are entity names by another route, bounded the same way, and cut on a code-point boundary. */
  it('truncates an over-cap emoter and target name on an emoted instead of rejecting the frame', () => {
    const cap = SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes;
    const overCap = 'ä'.repeat(cap);
    const target = { id: 'a', kind: 'player', name: overCap };
    const decoded = decodeSomnioMessage(frame('emoted', { entityId: 'b', emoteId: 'wave', line: { name: overCap, target } }));
    if (decoded.tag !== 'emoted') throw new Error('expected an emoted frame');
    expect([decoded.payload.line?.name, decoded.payload.line?.target?.name]).toEqual(['ä'.repeat(cap / 2), 'ä'.repeat(cap / 2)]);
  });

  /**
   * The client-to-server fields decode uncapped. The server answers an over-cap `clientSay` by
   * dropping it, an over-cap `redeemSession` with `badCredentials`, and an over-cap
   * `revokeSession` with `sessionRevoked(false)` — all with the socket kept open, which it can
   * only do if the frame reaches its handler rather than failing at decode.
   */
  it('decodes an over-cap clientSay, redeemSession, and revokeSession', () => {
    const overCapSay = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSayUTF8Bytes + 44);
    expect(decodeSomnioMessage(frame('clientSay', { text: overCapSay, kind: 'say' }))).toEqual({
      tag: 'clientSay',
      payload: { text: overCapSay, kind: 'say' },
    });
    const overCapToken = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSessionTokenUTF8Bytes + 44);
    expect(decodeSomnioMessage(frame('redeemSession', { token: overCapToken }))).toEqual({
      tag: 'redeemSession',
      payload: { token: overCapToken },
    });
    expect(decodeSomnioMessage(frame('revokeSession', { token: overCapToken }))).toEqual({
      tag: 'revokeSession',
      payload: { token: overCapToken },
    });
  });
});
