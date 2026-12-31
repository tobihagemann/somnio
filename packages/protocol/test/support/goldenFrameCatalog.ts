import { SOMNIO_PROTOCOL_CONSTANTS } from '../../src/index.ts';
import type { ItemMessage, SectorView, SomnioMessage } from '../../src/index.ts';

/**
 * The canonical golden-frame set: one named frame per message tag, plus fully populated nested
 * payloads.
 *
 * This catalog is the *only* declaration of the fixture contents; `golden-frames.test.ts` records
 * what pinning them against a committed file catches that the round trips cannot.
 */
export interface GoldenFrameEntry {
  name: string;
  message: SomnioMessage;
}

const PLAYER_ID = '0b9f6c1e-5d4a-4e7b-9a6c-1d2e3f4a5b6c';
const OTHER_PLAYER_ID = '7c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f';
const FALLEN_PLAYER_ID = '3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7';
const NPC_ID = 'npc:EdariaLibrary/libus';
const MASTER_ID = 'npc:EdariaFighterHall/pugnax';
const SHOPKEEPER_ID = 'npc:EdariaShop/mercus';
const BOARD_ID = 'fixture:EdariaSquare/fixture-1';
const SMITH_ID = 'npc:EdariaSquare/incus';
const MARKET_KEEPER_ID = 'npc:EdariaSquare/nundinus';
const CHEST_ID = 'fixture:EdariaInn/chest';
const SWORD_ID = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a2b';
const MOONSTONE_ID = '0190a1b2-c3d5-7a1b-9c2d-3e4f5a6b7c8d';
const CAP_ID = '0190a1b2-c3d6-7b2c-8d3e-4f5a6b7c8d9e';
const BRACELET_ID = '0190a1b2-c3d7-7c3d-8e4f-5a6b7c8d9eaf';
const FIREWORKS_ID = '0190a1b2-c3d8-7d4e-8f5a-6b7c8d9eafb0';
const LOOT_ID = 'loot-12';
const BENCH_SEAT = { sector: 'EdariaFighterHall', placementId: 'bench-1', place: 1 } as const;
const BOUNTY_ID = 'bounty:168000:Graveyard:skeleton-warrior:collect';
const BOUNTY = {
  day: 168000,
  land: 'Graveyard',
  monsterKind: 'skeleton-warrior',
  objective: 'collect',
  count: 4,
  reward: { coins: 120, gear: 3 },
} as const;

/** A Healer's set piece. */
const SET_PIECE: ItemMessage = {
  id: CAP_ID,
  baseId: 'cap',
  tier: 3,
  rarity: 'epic',
  line: 'healer',
  affixes: [
    { affixId: 'health', value: 14 },
    { affixId: 'guard', value: 5 },
    { affixId: 'balance', value: 12 },
    { affixId: 'steadiness', value: 20 },
  ],
  requiredLevel: 18,
};

const FIREWORKS: ItemMessage = { id: FIREWORKS_ID, baseId: 'fireworks', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1, count: 5 };

const WORN_SWORD: ItemMessage = {
  id: SWORD_ID,
  baseId: 'sword',
  tier: 1,
  rarity: 'rare',
  affixes: [{ affixId: 'damage', value: 2 }],
  requiredLevel: 4,
  wear: 70,
};

/** Every record array populated at once, both ground mark shapes, and a placement that carries a non-zero `yaw` and `elevation`. */
const outdoorSector: SectorView = {
  name: 'EdariaSquare',
  kind: 'outdoor',
  origin: { x: 0, z: 0 },
  size: { width: 40.96, depth: 40.96 },
  ground: {
    backgroundMaterialId: 'grass-meadow',
    marks: [
      {
        id: 'plaza',
        materialId: 'cobble-town',
        opacity: 1,
        shape: {
          kind: 'polygon',
          points: [
            { x: 16, z: 0 },
            { x: 24.96, z: 0 },
            { x: 24.96, z: 20 },
          ],
        },
      },
      {
        id: 'road',
        materialId: 'dirt-path',
        opacity: 0.8,
        shape: {
          kind: 'stroke',
          radius: 1.6,
          points: [
            { x: 2, z: 20 },
            { x: 38.96, z: 22 },
          ],
        },
      },
    ],
  },
  placements: [
    { id: 'townhall', modelId: 'building-townhall', x: 36.8, z: 4.48, yaw: 270, elevation: 0.75 },
    { id: 'tower', modelId: 'building-tower', x: 3.6, z: 28.5, yaw: 0, elevation: 0 },
    { id: 'notice-board-1', modelId: 'notice-board', x: 18.15, z: 18.1, yaw: 35, elevation: 0 },
  ],
  blockers: [
    { id: 'north-cliff', x: 0, z: 0, width: 16, depth: 0.64, yaw: 0 },
    { id: 'slanted-cliff', x: 16, z: 1.2, width: 4.5, depth: 0.64, yaw: 335 },
  ],
  doors: [
    { id: 'to-edarialibrary', placement: 'townhall', anchor: 'main', target: { sector: 'EdariaLibrary', door: 'exit' } },
    { id: 'to-edariamystictower', placement: 'tower', anchor: 'main', target: { sector: 'EdariaMysticTower', door: 'exit' }, nightOnly: true },
  ],
  fixtures: [{ id: 'fixture-1', placement: 'notice-board-1', service: 'bountyBoard' }],
  things: [
    { id: 'smudge-pot-1', placement: 'notice-board-1', group: 'smudge-pots', verb: 'light', doneModelId: 'smudge-pot-lit' },
    {
      id: 'sluice-1',
      placement: 'notice-board-1',
      group: 'sluices',
      verb: 'open',
      doneModelId: 'sluice-open',
      also: [{ placement: 'tower', doneModelId: 'sluice-ditch-wet', after: 3.1 }],
    },
    { id: 'pen-gate', placement: 'notice-board-1', group: 'thorn-pen', doneModelId: 'thorn-pen-gate' },
  ],
  sights: [
    { id: 'gravestone-1', placement: 'notice-board-1', title: 'Serena', line: 'She only wanted to lie down for a moment.' },
    { id: 'signpost', placement: 'notice-board-1', title: 'Signpost', arms: [{ placement: 'tower', land: 'Savanna' }] },
  ],
};

const interiorSector: SectorView = {
  name: 'EdariaLibrary',
  kind: 'interior',
  brightness: 75,
  size: { width: 10.24, depth: 7.68 },
  ground: { backgroundMaterialId: 'wood-warm', marks: [] },
  placements: [{ id: 'door-1', modelId: 'timber-room-threshold', x: 5.12, z: 7.36, yaw: 0, elevation: 0 }],
  blockers: [],
  doors: [{ id: 'exit', placement: 'door-1', anchor: 'main', target: { sector: 'EdariaSquare', door: 'to-edarialibrary' } }],
  fixtures: [],
  things: [],
  sights: [],
};

/** A room with no roof, which the sky lights in place of a brightness of its own. */
const openSkySector: SectorView = { ...interiorSector, sky: true };
delete openSkySector.brightness;

/** Every tag must appear, so a new message cannot ship without a fixture. */
export const GOLDEN_FRAME_ENTRIES: readonly GoldenFrameEntry[] = [
  { name: 'login', message: { tag: 'login', payload: { email: 'info@example.com', password: 'hunter2' } } },
  {
    name: 'login-with-session-request',
    message: {
      tag: 'login',
      payload: { email: 'info@example.com', password: 'hunter2', requestSessionToken: true },
    },
  },
  { name: 'login-with-locale', message: { tag: 'login', payload: { email: 'info@example.com', password: 'hunter2', locale: 'de' } } },
  {
    name: 'register',
    message: {
      tag: 'register',
      payload: {
        email: 'info@example.com',
        password: 'passw0rd',
        passwordRepeat: 'passw0rd',
      },
    },
  },
  { name: 'createCharacter', message: { tag: 'createCharacter', payload: { name: 'Saibot', people: 'vigils' } } },
  { name: 'selectCharacter', message: { tag: 'selectCharacter', payload: { characterId: PLAYER_ID } } },
  { name: 'deleteCharacter', message: { tag: 'deleteCharacter', payload: { characterId: OTHER_PLAYER_ID } } },
  { name: 'move', message: { tag: 'move', payload: { x: 10.25, z: 20.5, facing: 137.5, gait: 'jog', placementRevision: 4 } } },
  { name: 'clientSay', message: { tag: 'clientSay', payload: { text: 'Hallo Welt', kind: 'say' } } },
  { name: 'clientSay-yell', message: { tag: 'clientSay', payload: { text: 'Hilfe!', kind: 'yell' } } },
  { name: 'emote', message: { tag: 'emote', payload: { emoteId: 'wave' } } },
  { name: 'stand', message: { tag: 'stand', payload: {} } },
  { name: 'stand-onto-entry', message: { tag: 'stand', payload: { entry: 3 } } },
  { name: 'sheathe', message: { tag: 'sheathe', payload: {} } },
  { name: 'takeSeat', message: { tag: 'takeSeat', payload: { seat: BENCH_SEAT } } },
  { name: 'turn', message: { tag: 'turn', payload: { quarters: 3 } } },
  { name: 'swap', message: { tag: 'swap', payload: { targetId: OTHER_PLAYER_ID } } },
  { name: 'push', message: { tag: 'push', payload: { targetId: FALLEN_PLAYER_ID } } },
  { name: 'drag', message: { tag: 'drag', payload: { on: true, targetId: FALLEN_PLAYER_ID } } },
  { name: 'drag-let-go', message: { tag: 'drag', payload: { on: false } } },
  { name: 'follow', message: { tag: 'follow', payload: { on: true, leaderId: OTHER_PLAYER_ID } } },
  { name: 'follow-stop', message: { tag: 'follow', payload: { on: false } } },
  { name: 'equip', message: { tag: 'equip', payload: { itemId: SWORD_ID } } },
  { name: 'equip-into-slot', message: { tag: 'equip', payload: { itemId: BRACELET_ID, slot: 'bracelet2' } } },
  { name: 'unequip', message: { tag: 'unequip', payload: { slot: 'offHand' } } },
  { name: 'moveItem', message: { tag: 'moveItem', payload: { itemId: CAP_ID, place: 7 } } },
  { name: 'dropItem', message: { tag: 'dropItem', payload: { itemId: CAP_ID, heading: 247.5 } } },
  { name: 'dropCoins', message: { tag: 'dropCoins', payload: { amount: 120, heading: 247.5 } } },
  { name: 'pickUp', message: { tag: 'pickUp', payload: { lootId: LOOT_ID } } },
  { name: 'useItem', message: { tag: 'useItem', payload: { itemId: FIREWORKS_ID } } },
  { name: 'interact', message: { tag: 'interact', payload: { carrierId: NPC_ID } } },
  { name: 'interact-fixture', message: { tag: 'interact', payload: { carrierId: BOARD_ID } } },
  { name: 'handle', message: { tag: 'handle', payload: { thingId: 'thing:EarlySummer/smudge-pot-1' } } },
  { name: 'target', message: { tag: 'target', payload: { targetId: 'monster:7' } } },
  { name: 'target-none', message: { tag: 'target', payload: {} } },
  { name: 'engage-on', message: { tag: 'engage', payload: { on: true } } },
  { name: 'engage-off', message: { tag: 'engage', payload: { on: false } } },
  { name: 'useAbility', message: { tag: 'useAbility', payload: { abilityId: 'brace' } } },
  { name: 'useDoor', message: { tag: 'useDoor', payload: { sector: 'EdariaSquare', doorId: 'to-edarialibrary' } } },
  { name: 'acceptQuest', message: { tag: 'acceptQuest', payload: { carrierId: MASTER_ID, questId: 'follow-through-task' } } },
  { name: 'turnInQuest', message: { tag: 'turnInQuest', payload: { carrierId: MASTER_ID, questId: 'follow-through-task' } } },
  { name: 'abandonQuest', message: { tag: 'abandonQuest', payload: { questId: 'follow-through-task' } } },
  { name: 'acceptQuest-bounty', message: { tag: 'acceptQuest', payload: { carrierId: BOARD_ID, questId: BOUNTY_ID } } },
  { name: 'shareQuest', message: { tag: 'shareQuest', payload: { questId: 'follow-through-task' } } },
  { name: 'shareQuest-bounty', message: { tag: 'shareQuest', payload: { questId: BOUNTY_ID } } },
  { name: 'answerQuestOffer-take', message: { tag: 'answerQuestOffer', payload: { offerId: 7, take: true } } },
  { name: 'answerQuestOffer-not-now', message: { tag: 'answerQuestOffer', payload: { offerId: 7, take: false } } },
  { name: 'spendTalent', message: { tag: 'spendTalent', payload: { talentId: 'follow-through' } } },
  { name: 'resetTalents', message: { tag: 'resetTalents', payload: { carrierId: MASTER_ID } } },
  { name: 'chooseSpec', message: { tag: 'chooseSpec', payload: { carrierId: MASTER_ID, spec: 'fighter-tank' } } },
  { name: 'setBar', message: { tag: 'setBar', payload: { places: [{}, { abilityId: 'lunge' }, {}, { abilityId: 'cleave' }, {}] } } },
  { name: 'askGoods', message: { tag: 'askGoods', payload: { carrierId: SHOPKEEPER_ID } } },
  { name: 'buy', message: { tag: 'buy', payload: { carrierId: SHOPKEEPER_ID, itemId: SWORD_ID } } },
  { name: 'sell', message: { tag: 'sell', payload: { carrierId: SHOPKEEPER_ID, itemId: CAP_ID } } },
  { name: 'buyBack', message: { tag: 'buyBack', payload: { carrierId: SHOPKEEPER_ID, itemId: CAP_ID } } },
  { name: 'buyWare', message: { tag: 'buyWare', payload: { carrierId: MARKET_KEEPER_ID, baseId: 'fireworks', count: 5 } } },
  { name: 'repair', message: { tag: 'repair', payload: { carrierId: SMITH_ID, itemId: SWORD_ID } } },
  { name: 'repair-everything', message: { tag: 'repair', payload: { carrierId: SMITH_ID } } },
  { name: 'openChest', message: { tag: 'openChest', payload: { carrierId: CHEST_ID } } },
  { name: 'putInChest', message: { tag: 'putInChest', payload: { carrierId: CHEST_ID, itemId: CAP_ID, shelf: 1 } } },
  { name: 'putInChest-at-place', message: { tag: 'putInChest', payload: { carrierId: CHEST_ID, itemId: CAP_ID, shelf: 0, place: 23 } } },
  { name: 'takeFromChest', message: { tag: 'takeFromChest', payload: { carrierId: CHEST_ID, itemId: CAP_ID } } },
  { name: 'takeFromChest-to-place', message: { tag: 'takeFromChest', payload: { carrierId: CHEST_ID, itemId: CAP_ID, place: 7 } } },
  { name: 'buyShelf', message: { tag: 'buyShelf', payload: { carrierId: CHEST_ID, shelf: 1 } } },
  { name: 'wake', message: { tag: 'wake', payload: {} } },
  { name: 'leaveGame', message: { tag: 'leaveGame', payload: {} } },
  { name: 'redeemSession', message: { tag: 'redeemSession', payload: { token: 'tok-abc' } } },
  { name: 'redeemSession-with-locale', message: { tag: 'redeemSession', payload: { token: 'tok-abc', locale: 'de' } } },
  { name: 'revokeSession', message: { tag: 'revokeSession', payload: { token: 'tok-abc' } } },
  { name: 'revokeOtherSessions', message: { tag: 'revokeOtherSessions', payload: {} } },
  {
    name: 'hello',
    message: { tag: 'hello', payload: { protocolVersion: SOMNIO_PROTOCOL_CONSTANTS.helloVersion } },
  },
  { name: 'loginResult', message: { tag: 'loginResult', payload: { result: 'ok' } } },
  { name: 'registerResult', message: { tag: 'registerResult', payload: { result: 'emailExists' } } },
  {
    name: 'characters',
    message: {
      tag: 'characters',
      payload: {
        characters: [
          {
            id: PLAYER_ID,
            name: 'Saibot',
            people: 'vigils',
            role: 'healer',
            level: 14,
            outfit: [
              { slot: 'mainHand', baseId: 'mace', tier: 1 },
              { slot: 'head', baseId: 'cap', tier: 3, line: 'healer' },
            ],
            place: { spaceId: 'outdoors', x: 18.6, z: 220.4 },
          },
          { id: OTHER_PLAYER_ID, name: 'Ida', people: 'umbrae', level: 1, outfit: [], place: { spaceId: 'EdariaInn', x: 3, z: 4.5 } },
        ],
      },
    },
  },
  { name: 'characterResult', message: { tag: 'characterResult', payload: { result: 'nameExists' } } },
  {
    name: 'enterSpace',
    message: { tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId: PLAYER_ID, people: 'umbrae', worldSeconds: 14_515_243_200.5, placementRevision: 3 } },
  },
  { name: 'sector', message: { tag: 'sector', payload: { sector: outdoorSector, landLevels: [{ land: 'Savanna', lowest: 7, highest: 8 }] } } },
  {
    name: 'placements',
    message: {
      tag: 'placements',
      payload: { sector: 'SunmanesRest', placements: [{ id: 'pillar-1', modelId: 'rest-pillar-down', x: 3.5, z: 9.5, yaw: 200, elevation: 0 }] },
    },
  },
  { name: 'sector-interior', message: { tag: 'sector', payload: { sector: interiorSector, outdoorDoorIds: ['exit'] } } },
  { name: 'sector-open-sky', message: { tag: 'sector', payload: { sector: openSkySector, outdoorDoorIds: ['exit'] } } },
  {
    name: 'entity',
    message: {
      tag: 'entity',
      payload: {
        id: NPC_ID,
        kind: 'npc',
        characterModelId: 'libus',
        name: 'Libus',
        radius: 0.3,
        x: 5.12,
        z: 3.84,
        facing: 359.96875,
        gait: 'walk',
        condition: 'hale',
      },
    },
  },
  {
    name: 'entity-player',
    message: {
      tag: 'entity',
      payload: {
        id: OTHER_PLAYER_ID,
        kind: 'player',
        people: 'sopors',
        name: 'Alice',
        radius: 0.3,
        x: 12.5,
        z: 7.25,
        facing: 90,
        gait: 'run',
        condition: 'grazed',
        level: 7,
        outfit: [
          { slot: 'mainHand', baseId: 'sword', tier: 1 },
          { slot: 'offHand', baseId: 'moonstone', tier: 1 },
          { slot: 'head', baseId: 'cap', tier: 3 },
          { slot: 'chest', baseId: 'tunic', tier: 2 },
          { slot: 'bracelet2', baseId: 'bracelet', tier: 5 },
        ],
      },
    },
  },
  {
    name: 'entity-player-seated',
    message: {
      tag: 'entity',
      payload: {
        id: OTHER_PLAYER_ID,
        kind: 'player',
        people: 'umbrae',
        name: 'Alice',
        radius: 0.3,
        x: 3.5,
        z: 4.25,
        facing: 180,
        gait: 'walk',
        condition: 'hale',
        level: 1,
        outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 1 }],
        posture: { pose: 'seated', seat: BENCH_SEAT, turn: 1, sheathed: true },
      },
    },
  },
  {
    name: 'entity-with-service',
    message: {
      tag: 'entity',
      payload: {
        id: MASTER_ID,
        kind: 'npc',
        characterModelId: 'fighter-master',
        name: 'Pugnax',
        radius: 0.3,
        x: 37.32,
        z: 33.2,
        facing: 0,
        gait: 'jog',
        condition: 'hale',
        service: 'fighterMaster',
      },
    },
  },
  {
    name: 'entity-mystic-master',
    message: {
      tag: 'entity',
      payload: {
        id: 'npc:EdariaMysticTower/tacita',
        kind: 'npc',
        characterModelId: 'libus',
        name: 'Tacita',
        radius: 0.3,
        x: 4.5,
        z: 3.25,
        facing: 180,
        gait: 'jog',
        condition: 'hale',
        service: 'mysticMaster',
      },
    },
  },
  {
    name: 'entity-dressed-npc',
    message: {
      tag: 'entity',
      payload: {
        id: 'npc:EdariaSquare/baker',
        kind: 'npc',
        characterModelId: 'dreamer-sopors',
        name: 'Baker',
        radius: 0.3,
        x: 12.5,
        z: 8.25,
        facing: 90,
        gait: 'walk',
        condition: 'hale',
        outfit: [
          { slot: 'mainHand', wearId: 'rolling-pin' },
          { slot: 'chest', wearId: 'apron' },
          { slot: 'feet', baseId: 'boots', tier: 2 },
        ],
      },
    },
  },
  {
    name: 'entity-elite',
    message: {
      tag: 'entity',
      payload: {
        id: 'monster:7',
        kind: 'monster',
        characterModelId: 'ghost',
        name: 'Ghost',
        radius: 0.3,
        x: 14.5,
        z: 6.25,
        facing: 180,
        gait: 'jog',
        condition: 'wounded',
        level: 2,
        rank: 'elite',
        trait: 'shielded',
      },
    },
  },
  {
    name: 'entity-named-elite',
    message: {
      tag: 'entity',
      payload: {
        id: 'monster:11',
        kind: 'monster',
        characterModelId: 'scythe-cricket',
        name: 'Scythe Cricket',
        radius: 0.3,
        x: 33.4,
        z: 74.4,
        facing: 0,
        gait: 'walk',
        condition: 'hale',
        level: 7,
        rank: 'elite',
        trait: 'stony',
        named: 'old-rasp',
      },
    },
  },
  {
    name: 'entity-boss',
    message: {
      tag: 'entity',
      payload: {
        id: 'monster:3',
        kind: 'monster',
        characterModelId: 'necromancer',
        name: 'Necromancer',
        radius: 0.3,
        x: 9,
        z: 4.5,
        facing: 0,
        gait: 'jog',
        condition: 'hurt',
        level: 18,
        rank: 'boss',
      },
    },
  },
  {
    name: 'entity-summoned',
    message: {
      tag: 'entity',
      payload: {
        id: 'monster:9',
        kind: 'monster',
        characterModelId: 'skeleton-minion',
        name: 'Skeleton',
        radius: 0.3,
        x: 10.75,
        z: 6,
        facing: 0,
        gait: 'jog',
        condition: 'hale',
        level: 18,
        summonedBy: 'monster:3',
      },
    },
  },
  {
    name: 'entity-summon',
    message: {
      tag: 'entity',
      payload: {
        id: 'summon:f0e1d2c3-b4a5-4697-8a7b-6c5d4e3f2a1b',
        kind: 'summon',
        characterModelId: 'ghost',
        name: 'Shade',
        radius: 0.3,
        x: 4.5,
        z: -2,
        facing: 90,
        gait: 'run',
        condition: 'grazed',
        level: 12,
        ownerId: 'f0e1d2c3-b4a5-4697-8a7b-6c5d4e3f2a1b',
      },
    },
  },
  {
    name: 'moves',
    message: {
      tag: 'moves',
      payload: {
        moves: [
          { id: PLAYER_ID, x: 10.25, z: 20.5, facing: 0, gait: 'run' },
          { id: 'monster:7', x: 12, z: -3.5, facing: 222.5, gait: 'jog' },
        ],
      },
    },
  },
  { name: 'correction', message: { tag: 'correction', payload: { x: 10.25, z: 20.5 } } },
  { name: 'doorRefused', message: { tag: 'doorRefused', payload: { sector: 'EdariaSquare', doorId: 'to-edarialibrary' } } },
  {
    name: 'serverSay',
    message: { tag: 'serverSay', payload: { entityId: NPC_ID, name: 'Libus', kind: 'say', text: 'Greetings, Saibot!', clarity: 1, x: 5.12, z: 3.84 } },
  },
  {
    name: 'serverSay-through-door',
    message: { tag: 'serverSay', payload: { entityId: PLAYER_ID, name: 'Saibot', kind: 'yell', text: 'Hilfe ... hier!', clarity: 0.375, x: 36.8, z: 7.04 } },
  },
  {
    name: 'energy',
    message: {
      tag: 'energy',
      payload: {
        healthCurrent: 100,
        healthMax: 100,
        balanceCurrent: 50,
        balanceMax: 100,
        spiritCurrent: 25,
        spiritMax: 50,
      },
    },
  },
  {
    name: 'inventory',
    message: {
      tag: 'inventory',
      payload: {
        coins: 100,
        equipped: [
          {
            slot: 'mainHand',
            item: {
              id: SWORD_ID,
              baseId: 'sword',
              tier: 1,
              rarity: 'rare',
              affixes: [
                { affixId: 'damage', value: 2 },
                { affixId: 'swing-speed', value: 5 },
                { affixId: 'balance', value: 7 },
              ],
              requiredLevel: 4,
            },
          },
          { slot: 'offHand', item: { id: MOONSTONE_ID, baseId: 'moonstone', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 } },
        ],
        bag: [{ place: 3, item: { id: CAP_ID, baseId: 'cap', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 1 } }],
      },
    },
  },
  {
    name: 'inventory-set-piece',
    message: { tag: 'inventory', payload: { coins: 100, equipped: [{ slot: 'head', item: SET_PIECE }], bag: [] } },
  },
  {
    name: 'inventory-after-trade',
    message: {
      tag: 'inventory',
      payload: {
        coins: 105,
        equipped: [],
        bag: [],
        trade: { kind: 'sold', baseId: 'cap', tier: 1, rarity: 'uncommon', coins: 25 },
        buyBack: [{ id: CAP_ID, baseId: 'cap', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 1 }],
      },
    },
  },
  {
    name: 'inventory-after-trade-set-piece',
    message: {
      tag: 'inventory',
      payload: {
        coins: 260,
        equipped: [],
        bag: [],
        trade: { kind: 'sold', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer', coins: 160 },
        buyBack: [SET_PIECE],
      },
    },
  },
  {
    name: 'inventory-after-buy-back',
    message: {
      tag: 'inventory',
      payload: {
        coins: 80,
        equipped: [],
        bag: [{ place: 0, item: { id: CAP_ID, baseId: 'cap', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 1 } }],
        trade: { kind: 'boughtBack', baseId: 'cap', tier: 1, rarity: 'uncommon', coins: 25 },
      },
    },
  },
  {
    name: 'inventory-worn-and-stacked',
    message: { tag: 'inventory', payload: { coins: 100, equipped: [{ slot: 'mainHand', item: WORN_SWORD }], bag: [{ place: 0, item: FIREWORKS }] } },
  },
  {
    name: 'inventory-after-purchase-of-several',
    message: {
      tag: 'inventory',
      payload: { coins: 5, equipped: [], bag: [], trade: { kind: 'bought', baseId: 'fireworks', tier: 1, rarity: 'common', count: 5, coins: 125 } },
    },
  },
  {
    name: 'inventory-after-repair',
    message: {
      tag: 'inventory',
      payload: { coins: 58, equipped: [], bag: [], trade: { kind: 'repaired', coins: 42, item: { baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } } },
    },
  },
  {
    name: 'inventory-after-repair-of-everything',
    message: { tag: 'inventory', payload: { coins: 10, equipped: [], bag: [], trade: { kind: 'repaired', coins: 90 } } },
  },
  {
    name: 'inventory-after-reset',
    message: { tag: 'inventory', payload: { coins: 100, equipped: [], bag: [], trade: { kind: 'reset', coins: 600 } } },
  },
  {
    name: 'inventory-after-shelf',
    message: { tag: 'inventory', payload: { coins: 100, equipped: [], bag: [], trade: { kind: 'shelf', coins: 500 } } },
  },
  {
    name: 'inventory-after-drop',
    message: {
      tag: 'inventory',
      payload: { coins: 100, equipped: [], bag: [], dropped: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'uncommon' } },
    },
  },
  {
    name: 'inventory-after-pick-up',
    message: {
      tag: 'inventory',
      payload: {
        coins: 100,
        equipped: [],
        bag: [{ place: 3, item: { id: CAP_ID, baseId: 'cap', tier: 1, rarity: 'uncommon', affixes: [{ affixId: 'guard', value: 2 }], requiredLevel: 1 } }],
        pickedUp: { kind: 'item', baseId: 'cap', tier: 1, rarity: 'uncommon' },
      },
    },
  },
  {
    name: 'inventory-after-turn-in',
    message: {
      tag: 'inventory',
      payload: {
        coins: 172,
        equipped: [],
        bag: [{ place: 0, item: { id: CAP_ID, baseId: 'cap', tier: 3, rarity: 'rare', affixes: [{ affixId: 'guard', value: 5 }], requiredLevel: 13 } }],
        rewarded: [{ kind: 'item', baseId: 'cap', tier: 3, rarity: 'rare' }],
      },
    },
  },
  {
    name: 'inventory-after-trophy',
    message: { tag: 'inventory', payload: { coins: 100, equipped: [], bag: [], pickedUp: { kind: 'trophy', monsterKind: 'skeleton-warrior' } } },
  },
  {
    name: 'inventory-after-coins',
    message: { tag: 'inventory', payload: { coins: 140, equipped: [], bag: [], pickedUp: { kind: 'coins', amount: 40 } } },
  },
  {
    name: 'goods',
    message: {
      tag: 'goods',
      payload: { carrierId: SHOPKEEPER_ID, day: 20817, goods: [{ id: SWORD_ID, baseId: 'sword', tier: 1, rarity: 'common', affixes: [], requiredLevel: 1 }] },
    },
  },
  {
    name: 'chest',
    message: {
      tag: 'chest',
      payload: {
        carrierId: CHEST_ID,
        shelves: 2,
        items: [
          { shelf: 0, place: 3, item: WORN_SWORD },
          { shelf: 1, place: 23, item: FIREWORKS },
        ],
      },
    },
  },
  { name: 'chest-unavailable', message: { tag: 'chest', payload: { carrierId: CHEST_ID, shelves: 0, items: [], unavailable: true } } },
  {
    name: 'loot',
    message: { tag: 'loot', payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'item', baseId: 'cap', tier: 2, rarity: 'uncommon' } } },
  },
  {
    name: 'loot-set-piece',
    message: {
      tag: 'loot',
      payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'item', baseId: 'cap', tier: 3, rarity: 'epic', line: 'healer' } },
    },
  },
  {
    name: 'loot-trophy',
    message: {
      tag: 'loot',
      payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'trophy', monsterKind: 'skeleton-warrior' }, from: { x: 31, z: -12 } },
    },
  },
  {
    name: 'loot-coins',
    message: { tag: 'loot', payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'coins', amount: 120 }, from: { x: 31, z: -12 } } },
  },
  {
    name: 'loot-stack',
    message: {
      tag: 'loot',
      payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'item', baseId: 'fireworks', tier: 1, rarity: 'common', count: 5 }, shared: true },
    },
  },
  {
    name: 'loot-shared',
    message: {
      tag: 'loot',
      payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'item', baseId: 'cap', tier: 2, rarity: 'uncommon' }, shared: true },
    },
  },
  {
    name: 'loot-thrown',
    message: {
      tag: 'loot',
      payload: {
        lootId: LOOT_ID,
        x: 31.5,
        z: -12.25,
        contents: { kind: 'item', baseId: 'cap', tier: 2, rarity: 'uncommon' },
        shared: true,
        from: { x: 32.25, z: -11.5, entityId: PLAYER_ID },
      },
    },
  },
  {
    name: 'loot-thrown-from-hand',
    message: {
      tag: 'loot',
      payload: {
        lootId: LOOT_ID,
        x: 31.5,
        z: -12.25,
        contents: { kind: 'item', baseId: 'sword', tier: 1, rarity: 'rare' },
        shared: true,
        from: { x: 32.25, z: -11.5, entityId: PLAYER_ID, hand: 'mainHand' },
      },
    },
  },
  {
    name: 'loot-scattered',
    message: {
      tag: 'loot',
      payload: { lootId: LOOT_ID, x: 31.5, z: -12.25, contents: { kind: 'item', baseId: 'cap', tier: 4, rarity: 'rare' }, from: { x: 31, z: -12 } },
    },
  },
  { name: 'lootGone', message: { tag: 'lootGone', payload: { lootId: LOOT_ID } } },
  { name: 'lootGone-taken', message: { tag: 'lootGone', payload: { lootId: LOOT_ID, taken: true } } },
  { name: 'leave', message: { tag: 'leave', payload: { entityId: PLAYER_ID, leftGame: true } } },
  { name: 'leave-crumbled', message: { tag: 'leave', payload: { entityId: 'monster:8', leftGame: false, crumbled: true } } },
  { name: 'leave-hatched', message: { tag: 'leave', payload: { entityId: 'monster:8', leftGame: false, hatched: true } } },
  { name: 'leave-fed', message: { tag: 'leave', payload: { entityId: 'monster:9', leftGame: false, fedId: 'monster:3' } } },
  {
    name: 'leave-through-door',
    message: { tag: 'leave', payload: { entityId: OTHER_PLAYER_ID, leftGame: false, door: { sector: 'EdariaSquare', doorId: 'to-edarialibrary' } } },
  },
  {
    name: 'progression',
    message: {
      tag: 'progression',
      payload: {
        level: 12,
        experience: 812.5,
        role: 'fighter',
        spec: 'fighter-blades',
        talents: [
          { talentId: 'strike', rank: 2 },
          { talentId: 'cleave', rank: 1 },
        ],
        bar: [{ abilityId: 'cleave' }, {}, {}, {}, {}],
      },
    },
  },
  {
    name: 'progression-mystic',
    message: {
      tag: 'progression',
      payload: {
        level: 6,
        experience: 0,
        role: 'mystic',
        talents: [
          { talentId: 'ward', rank: 2 },
          { talentId: 'sense-the-fallen', rank: 1 },
        ],
        bar: [{ abilityId: 'ward' }, {}, {}, {}, {}],
      },
    },
  },
  { name: 'progression-no-role', message: { tag: 'progression', payload: { level: 1, experience: 40, talents: [], bar: [{}, {}, {}, {}, {}] } } },
  { name: 'levelUp', message: { tag: 'levelUp', payload: { entityId: OTHER_PLAYER_ID, level: 5 } } },
  { name: 'noExperience', message: { tag: 'noExperience', payload: { monsterKind: 'wolf' } } },
  { name: 'fight', message: { tag: 'fight', payload: { on: true } } },
  {
    name: 'quests',
    message: {
      tag: 'quests',
      payload: { active: [{ questId: 'follow-through-task', progress: [2] }], done: ['fighter-trial'], bounties: [] },
    },
  },
  {
    name: 'quests-bounties',
    message: {
      tag: 'quests',
      payload: {
        active: [{ questId: BOUNTY_ID, progress: [1], definition: BOUNTY }],
        done: ['bounty:168000:AutumnWood:ghost:driveOff'],
        bounties: [BOUNTY, { day: 168000, land: 'AutumnWood', monsterKind: 'ghost', objective: 'driveOff', count: 10, reward: { coins: 120, gear: 1 } }],
      },
    },
  },
  {
    name: 'quests-handled',
    message: {
      tag: 'quests',
      payload: { active: [{ questId: 'smoke-for-the-swarm', progress: [1], handled: ['thing:EarlySummer/smudge-pot-1'] }], done: [], bounties: [] },
    },
  },
  { name: 'quests-empty', message: { tag: 'quests', payload: { active: [], done: [], bounties: [] } } },
  {
    name: 'quests-coin-only-bounty',
    message: {
      tag: 'quests',
      payload: {
        active: [],
        done: [],
        bounties: [{ day: 168000, land: 'AutumnWood', monsterKind: 'ghost', objective: 'driveOff', count: 10, reward: { coins: 120 } }],
      },
    },
  },
  { name: 'questOffer', message: { tag: 'questOffer', payload: { offerId: 7, fromName: 'Ida', questId: 'follow-through-task' } } },
  { name: 'questOffer-bounty', message: { tag: 'questOffer', payload: { offerId: 8, fromName: 'Ida', questId: BOUNTY_ID, definition: BOUNTY } } },
  { name: 'questShared', message: { tag: 'questShared', payload: { reached: 2 } } },
  { name: 'questShared-none', message: { tag: 'questShared', payload: { reached: 0 } } },
  { name: 'questShareAnswer', message: { tag: 'questShareAnswer', payload: { questId: 'follow-through-task', name: 'Mira', outcome: 'took' } } },
  { name: 'questShareAnswer-log-full', message: { tag: 'questShareAnswer', payload: { questId: BOUNTY_ID, name: 'Mira', outcome: 'logFull' } } },
  {
    name: 'questShareAnswer-bounties-taken',
    message: { tag: 'questShareAnswer', payload: { questId: BOUNTY_ID, name: 'Mira', outcome: 'bountiesTaken' } },
  },
  { name: 'bountiesRanOut', message: { tag: 'bountiesRanOut', payload: { count: 2 } } },
  {
    name: 'seenGround',
    message: {
      tag: 'seenGround',
      payload: {
        lands: [
          { sector: 'BlossomMeadow', cells: '4AHwA/gH+AfwA+ABAAA=' },
          { sector: 'BeeFields', cells: '/38=' },
        ],
      },
    },
  },
  { name: 'seenGround-none', message: { tag: 'seenGround', payload: { lands: [] } } },
  { name: 'condition', message: { tag: 'condition', payload: { entityId: 'monster:7', condition: 'hurt' } } },
  {
    name: 'outfit',
    message: {
      tag: 'outfit',
      payload: {
        entityId: OTHER_PLAYER_ID,
        outfit: [
          { slot: 'mainHand', baseId: 'dagger', tier: 1 },
          { slot: 'chest', baseId: 'tunic', tier: 3 },
        ],
      },
    },
  },
  {
    name: 'outfit-set-piece',
    message: {
      tag: 'outfit',
      payload: {
        entityId: OTHER_PLAYER_ID,
        outfit: [
          { slot: 'offHand', baseId: 'moonstone', tier: 1 },
          { slot: 'head', baseId: 'cap', tier: 3, line: 'healer' },
        ],
      },
    },
  },
  { name: 'outfit-empty', message: { tag: 'outfit', payload: { entityId: OTHER_PLAYER_ID, outfit: [] } } },
  { name: 'posture', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { pose: 'lying' } } } },
  { name: 'posture-seated', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { pose: 'seated', seat: BENCH_SEAT } } } },
  {
    name: 'posture-seated-turned',
    message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { pose: 'seated', seat: BENCH_SEAT, turn: 3 } } },
  },
  { name: 'posture-sitting-turned', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { pose: 'sitting', facing: 135, turn: 1 } } } },
  { name: 'posture-sheathed', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { sheathed: true } } } },
  { name: 'posture-attacking', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { attacking: true } } } },
  { name: 'posture-standing', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: {} } } },
  { name: 'posture-left-seat', message: { tag: 'posture', payload: { entityId: OTHER_PLAYER_ID, posture: { pose: 'sitting', facing: 270 }, exit: 5 } } },
  {
    name: 'posture-own-seated',
    message: { tag: 'posture', payload: { entityId: PLAYER_ID, posture: { pose: 'seated', seat: BENCH_SEAT }, entry: 5, placementRevision: 6 } },
  },
  { name: 'posture-own-left-seat', message: { tag: 'posture', payload: { entityId: PLAYER_ID, posture: {}, exit: 2, placementRevision: 7 } } },
  {
    name: 'emoted',
    message: {
      tag: 'emoted',
      payload: { entityId: OTHER_PLAYER_ID, emoteId: 'wave', line: { name: 'Aurel', target: { id: PLAYER_ID, kind: 'player', name: 'Mira' } } },
    },
  },
  {
    name: 'emoted-at-an-elite',
    message: {
      tag: 'emoted',
      payload: {
        entityId: OTHER_PLAYER_ID,
        emoteId: 'cheer',
        line: { name: 'Aurel', target: { id: 'monster:7', kind: 'monster', name: 'Ghost', trait: 'stony' } },
      },
    },
  },
  { name: 'emoted-untargeted', message: { tag: 'emoted', payload: { entityId: OTHER_PLAYER_ID, emoteId: 'pushups', line: { name: 'Aurel' } } } },
  { name: 'emoted-out-of-earshot', message: { tag: 'emoted', payload: { entityId: OTHER_PLAYER_ID, emoteId: 'wave' } } },
  {
    name: 'moved-swap',
    message: {
      tag: 'moved',
      payload: { move: 'swap', actorId: PLAYER_ID, targetId: OTHER_PLAYER_ID, actorTo: { x: 12.5, z: 8.25 }, targetTo: { x: 11.75, z: 8.5 } },
    },
  },
  { name: 'moved-push', message: { tag: 'moved', payload: { move: 'push', actorId: OTHER_PLAYER_ID, targetId: PLAYER_ID, targetTo: { x: 13.25, z: 9 } } } },
  { name: 'held', message: { tag: 'held', payload: { targetId: FALLEN_PLAYER_ID, holderId: OTHER_PLAYER_ID } } },
  { name: 'held-taken', message: { tag: 'held', payload: { targetId: FALLEN_PLAYER_ID, holderId: OTHER_PLAYER_ID, taken: true } } },
  { name: 'held-let-go', message: { tag: 'held', payload: { targetId: FALLEN_PLAYER_ID } } },
  { name: 'placed', message: { tag: 'placed', payload: { x: 11.75, z: 8.5, facing: 292.5, placementRevision: 8 } } },
  { name: 'followed', message: { tag: 'followed', payload: { name: 'Lyra', on: true } } },
  { name: 'followed-stopped', message: { tag: 'followed', payload: { name: 'Lyra', on: false } } },
  { name: 'vitals', message: { tag: 'vitals', payload: { entityId: 'monster:7', health: 0.42 } } },
  {
    name: 'nearbyVitals',
    message: {
      tag: 'nearbyVitals',
      payload: {
        dreamers: [
          { entityId: FALLEN_PLAYER_ID, health: 0 },
          { entityId: OTHER_PLAYER_ID, health: 0.63 },
        ],
      },
    },
  },
  { name: 'nearbyVitals-none', message: { tag: 'nearbyVitals', payload: { dreamers: [] } } },
  { name: 'threat', message: { tag: 'threat', payload: { monsterId: 'monster:7', status: 2, share: 108, targetId: PLAYER_ID } } },
  { name: 'threat-off-the-table', message: { tag: 'threat', payload: { monsterId: 'monster:7', status: 0, targetId: OTHER_PLAYER_ID } } },
  { name: 'hunters', message: { tag: 'hunters', payload: { monsterIds: ['monster:7', 'monster:12'] } } },
  { name: 'hunters-none', message: { tag: 'hunters', payload: { monsterIds: [] } } },
  { name: 'effects', message: { tag: 'effects', payload: { entityId: PLAYER_ID, effects: [{ effectId: 'braced', seconds: 3.25 }] } } },
  {
    name: 'effects-mystic',
    message: {
      tag: 'effects',
      payload: {
        entityId: PLAYER_ID,
        effects: [
          { effectId: 'warded', seconds: 11.5 },
          { effectId: 'veiled', seconds: 4 },
        ],
      },
    },
  },
  {
    name: 'effects-on-a-nightmare',
    message: {
      tag: 'effects',
      payload: {
        entityId: 'monster:7',
        effects: [
          { effectId: 'weakened', seconds: 7.75 },
          { effectId: 'bound', seconds: 2.5 },
        ],
      },
    },
  },
  {
    name: 'effects-on-an-elite',
    message: { tag: 'effects', payload: { entityId: 'monster:7', effects: [{ effectId: 'stony' }, { effectId: 'weakened', seconds: 7.75 }] } },
  },
  { name: 'effects-none', message: { tag: 'effects', payload: { entityId: 'monster:7', effects: [] } } },
  { name: 'blow', message: { tag: 'blow', payload: { attackerId: PLAYER_ID, targetId: 'monster:7', hit: true } } },
  { name: 'blow-miss', message: { tag: 'blow', payload: { attackerId: 'monster:7', targetId: PLAYER_ID, hit: false } } },
  { name: 'blow-evaded', message: { tag: 'blow', payload: { attackerId: PLAYER_ID, targetId: 'monster:7', hit: false, evaded: true } } },
  { name: 'blow-off-hand', message: { tag: 'blow', payload: { attackerId: PLAYER_ID, targetId: 'monster:7', hit: true, hand: 'offHand' } } },
  {
    name: 'blow-told-critical-shielded',
    message: { tag: 'blow', payload: { attackerId: PLAYER_ID, targetId: 'monster:7', hit: true, amount: 31, absorbed: 15, crit: true } },
  },
  { name: 'blow-told-absorbed', message: { tag: 'blow', payload: { attackerId: 'monster:7', targetId: PLAYER_ID, hit: true, amount: 0, absorbed: 9 } } },
  { name: 'blow-told-parried', message: { tag: 'blow', payload: { attackerId: 'monster:7', targetId: PLAYER_ID, hit: false, avoided: 'parry' } } },
  { name: 'blowFlung', message: { tag: 'blowFlung', payload: { attackerId: 'monster:7', targetId: PLAYER_ID, seconds: 0.94 } } },
  { name: 'ability', message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'lunge', targetId: 'monster:7' } } },
  { name: 'ability-dream-bolt', message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'dream-bolt', targetId: 'monster:7' } } },
  {
    name: 'ability-dream-bolt-evaded',
    message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'dream-bolt', targetId: 'monster:7', evaded: true } },
  },
  { name: 'ability-on-self', message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'brace' } } },
  {
    name: 'ability-channel-start',
    message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'deep-mend', targetId: OTHER_PLAYER_ID, phase: 'start', seconds: 1.5 } },
  },
  {
    name: 'ability-channel-under-way',
    message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'deep-mend', targetId: OTHER_PLAYER_ID, phase: 'channel', seconds: 0.5 } },
  },
  {
    name: 'ability-channel-done',
    message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'deep-mend', targetId: OTHER_PLAYER_ID, phase: 'done' } },
  },
  { name: 'ability-channel-broken', message: { tag: 'ability', payload: { entityId: PLAYER_ID, abilityId: 'deep-mend', phase: 'broken' } } },
  { name: 'cooldowns', message: { tag: 'cooldowns', payload: { globalSeconds: 0.5, cooldowns: [{ abilityId: 'brace', seconds: 14.5 }] } } },
  { name: 'cooldowns-none', message: { tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [] } } },
  {
    name: 'cooldowns-with-moves',
    message: { tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { swapSeconds: 7.5, pushSeconds: 2.25 } } },
  },
  { name: 'cooldowns-push-only', message: { tag: 'cooldowns', payload: { globalSeconds: 0.5, cooldowns: [], moves: { pushSeconds: 4 } } } },
  { name: 'cooldowns-follow-only', message: { tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [], moves: { followSeconds: 3.5 } } } },
  {
    name: 'raising',
    message: {
      tag: 'raising',
      payload: { targetId: FALLEN_PLAYER_ID, healerIds: [PLAYER_ID, OTHER_PLAYER_ID], state: 'holding', progress: 0.25, seconds: 2.25 },
    },
  },
  {
    name: 'handling',
    message: { tag: 'handling', payload: { entityId: PLAYER_ID, thingId: 'thing:EarlySummer/smudge-pot-1', verb: 'light', state: 'begun' } },
  },
  {
    name: 'raising-paused',
    message: {
      tag: 'raising',
      payload: { targetId: FALLEN_PLAYER_ID, healerIds: [PLAYER_ID, OTHER_PLAYER_ID], state: 'holding', progress: 0.25, seconds: 2.75, pausedSeconds: [0, 1] },
    },
  },
  { name: 'mend', message: { tag: 'mend', payload: { targetId: OTHER_PLAYER_ID } } },
  { name: 'mend-told-critical', message: { tag: 'mend', payload: { targetId: OTHER_PLAYER_ID, amount: 15, crit: true, overheal: 4 } } },
  { name: 'landed-harm', message: { tag: 'landed', payload: { targetId: 'monster:7', kind: 'harm', amount: 52, crit: true, absorbed: 3 } } },
  { name: 'landed-heal', message: { tag: 'landed', payload: { targetId: PLAYER_ID, kind: 'heal', amount: 3, overheal: 1 } } },
  { name: 'poolOfLight', message: { tag: 'poolOfLight', payload: { id: 'pool-2', x: 9, z: 4.5, radius: 2, seconds: 3.25 } } },
  { name: 'poolOfLight-ended', message: { tag: 'poolOfLight', payload: { id: 'pool-2', x: 9, z: 4.5, radius: 2, seconds: 0 } } },
  { name: 'firework', message: { tag: 'firework', payload: { x: 9, z: 4.5, seed: -1640531527 } } },
  {
    name: 'sensed',
    message: {
      tag: 'sensed',
      payload: {
        bearings: [
          { name: 'Ida', x: 31.5, z: -12.25 },
          { name: 'Mira', x: 2, z: 40.75 },
        ],
      },
    },
  },
  { name: 'sensed-none', message: { tag: 'sensed', payload: { bearings: [] } } },
  { name: 'tide', message: { tag: 'tide', payload: { sector: 'AestasHeart', x: 61.5, z: 218.8, meters: 14.5, to: 13 } } },
  {
    name: 'telegraph',
    message: {
      tag: 'telegraph',
      payload: { id: 'telegraph-4', casterId: 'monster:3', kind: 'wail', x: 9, z: 4.5, heading: 135, seconds: 1.25, totalSeconds: 2.5 },
    },
  },
  {
    name: 'telegraph-reach',
    message: {
      tag: 'telegraph',
      payload: { id: 'telegraph-6', casterId: 'monster:3', kind: 'charge', x: 9, z: 4.5, heading: 135, reach: 5.25, seconds: 2.5, totalSeconds: 2.5 },
    },
  },
  {
    name: 'telegraph-lanes',
    message: {
      tag: 'telegraph',
      payload: {
        id: 'telegraph-7',
        casterId: 'monster:3',
        kind: 'wave',
        x: 61.5,
        z: 218.8,
        heading: 0,
        reach: 13,
        lanes: [0, 2, 3],
        seconds: 0,
        totalSeconds: 4.2,
        ran: 1.25,
      },
    },
  },
  { name: 'budOutcome', message: { tag: 'budOutcome', payload: { id: 'telegraph-5', outcome: 'opened' } } },
  { name: 'bossMoment', message: { tag: 'bossMoment', payload: { bossId: 'monster:3', moment: 'call' } } },
  { name: 'notice', message: { tag: 'notice', payload: { monsterId: 'monster:3' } } },
  { name: 'adminSay', message: { tag: 'adminSay', payload: { text: 'Server restart in 5 minutes' } } },
  {
    name: 'sessionToken',
    message: { tag: 'sessionToken', payload: { token: 'tok-abc', expiresInSeconds: 2_592_000 } },
  },
  { name: 'sessionRevoked', message: { tag: 'sessionRevoked', payload: { revoked: true } } },
  { name: 'otherSessions', message: { tag: 'otherSessions', payload: { count: 2 } } },
  { name: 'otherSessionsRevoked', message: { tag: 'otherSessionsRevoked', payload: { revoked: true, count: 2 } } },
];
