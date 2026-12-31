import { afterEach, describe, expect, it, vi } from 'vitest';
import { OUTDOOR_SPACE_ID, SPEECH_PACE, SpeechPace, commonInstance, placedSeats } from '@somnio/core';
import type { Character, Inventory, ModelRegistry, PlacedSeat, Sector } from '@somnio/core';
import type { GoodsMessage, SomnioMessage } from '@somnio/protocol';
import { AttemptLimiter } from '../src/connection/attemptLimiter.ts';
import { CLOSE_PROTOCOL_ERROR, ConnectionActor } from '../src/connection/connectionActor.ts';
import type { ConnectionState } from '../src/connection/connectionActor.ts';
import { FRAME_BUDGETS, FRAME_LIMITS } from '../src/connection/frameLimits.ts';
import { ConnectionOutbox } from '../src/connection/outbox.ts';
import { interiorSector } from '../../core/test/support/worldFixture.ts';
import { COINS, CUDGEL, GHOST, MOONSTONE, RESPAWN_MS, WAND, carrying, energy, progression, payloads, wearing } from './support/combat.ts';
import { collectMessages, recordingOutbox } from './support/frames.ts';
import { testLogger } from './support/logger.ts';
import { SEATED_REGISTRY, attachPlayer, makeDoor, makeMonsterSpawn, makeNPC, makeSector, makeSectorLine } from './support/sectorFactory.ts';
import { makeStubConnectionDependencies } from './support/stubDependencies.ts';

const move = { x: 10, z: 20, facing: 1, gait: 'run', placementRevision: 0 } as const;
const moves = { moves: [{ id: 'peer', ...move }] };
const leave = { entityId: 'peer', leftGame: true };
const seenGround = { lands: [{ sector: 'Graveyard', cells: 'AQ==' }] };
const nearbyVitals = { dreamers: [{ entityId: 'peer', health: 0.5 }] };
const hunters = { monsterIds: ['monster:1'] };
const entity = {
  id: 'npc:EdariaLibrary/libus',
  kind: 'npc',
  characterModelId: 'libus',
  name: 'Libus',
  radius: 0.3,
  x: 10,
  z: 12,
  facing: 0,
  gait: 'jog',
  condition: 'hale',
} as const;
const register = {
  email: 'info@example.com',
  password: 'p',
  passwordRepeat: 'p',
};
const characterId = crypto.randomUUID();
const sessionToken = { token: 'tok', expiresInSeconds: 2_592_000 };

const cases: { label: string; message: SomnioMessage; state: ConnectionState['kind'] }[] = [
  { label: 'pre-login moves', message: { tag: 'moves', payload: moves }, state: 'awaitingLogin' },
  { label: 'pre-login entity', message: { tag: 'entity', payload: entity }, state: 'awaitingLogin' },
  {
    label: 'pre-login hello',
    message: { tag: 'hello', payload: { protocolVersion: 1 } },
    state: 'awaitingLogin',
  },
  { label: 'pre-login leave', message: { tag: 'leave', payload: leave }, state: 'awaitingLogin' },
  { label: 'pre-login move', message: { tag: 'move', payload: move }, state: 'awaitingLogin' },
  { label: 'pre-login clientSay', message: { tag: 'clientSay', payload: { text: 'Hallo Welt', kind: 'say' } }, state: 'awaitingLogin' },
  { label: 'pre-login swap', message: { tag: 'swap', payload: { targetId: 'peer' } }, state: 'awaitingLogin' },
  { label: 'pre-login push', message: { tag: 'push', payload: { targetId: 'peer' } }, state: 'awaitingLogin' },
  { label: 'pre-login drag', message: { tag: 'drag', payload: { on: true, targetId: 'peer' } }, state: 'awaitingLogin' },
  { label: 'pre-login follow', message: { tag: 'follow', payload: { on: true, leaderId: 'peer' } }, state: 'awaitingLogin' },
  { label: 'pre-login equip', message: { tag: 'equip', payload: { itemId: CUDGEL.id } }, state: 'awaitingLogin' },
  { label: 'pre-login unequip', message: { tag: 'unequip', payload: { slot: 'mainHand' } }, state: 'awaitingLogin' },
  { label: 'pre-login moveItem', message: { tag: 'moveItem', payload: { itemId: CUDGEL.id, place: 5 } }, state: 'awaitingLogin' },
  { label: 'pre-login dropItem', message: { tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 90 } }, state: 'awaitingLogin' },
  { label: 'pre-login dropCoins', message: { tag: 'dropCoins', payload: { amount: 10, heading: 90 } }, state: 'awaitingLogin' },
  { label: 'pre-login pickUp', message: { tag: 'pickUp', payload: { lootId: 'loot-1' } }, state: 'awaitingLogin' },
  { label: 'pre-login useItem', message: { tag: 'useItem', payload: { itemId: CUDGEL.id } }, state: 'awaitingLogin' },
  { label: 'pre-login interact', message: { tag: 'interact', payload: { carrierId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login target', message: { tag: 'target', payload: { targetId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login engage', message: { tag: 'engage', payload: { on: true } }, state: 'awaitingLogin' },
  { label: 'pre-login useAbility', message: { tag: 'useAbility', payload: { abilityId: 'brace' } }, state: 'awaitingLogin' },
  {
    label: 'pre-login useDoor',
    message: { tag: 'useDoor', payload: { sector: 'EdariaLibrary', doorId: 'exit' } },
    state: 'awaitingLogin',
  },
  { label: 'pre-login acceptQuest', message: { tag: 'acceptQuest', payload: { carrierId: entity.id, questId: 'fighter-trial' } }, state: 'awaitingLogin' },
  { label: 'pre-login turnInQuest', message: { tag: 'turnInQuest', payload: { carrierId: entity.id, questId: 'fighter-trial' } }, state: 'awaitingLogin' },
  { label: 'pre-login abandonQuest', message: { tag: 'abandonQuest', payload: { questId: 'fighter-trial' } }, state: 'awaitingLogin' },
  { label: 'pre-login shareQuest', message: { tag: 'shareQuest', payload: { questId: 'restless-graves' } }, state: 'awaitingLogin' },
  { label: 'pre-login answerQuestOffer', message: { tag: 'answerQuestOffer', payload: { offerId: 1, take: true } }, state: 'awaitingLogin' },
  { label: 'pre-login spendTalent', message: { tag: 'spendTalent', payload: { talentId: 'strike' } }, state: 'awaitingLogin' },
  { label: 'pre-login resetTalents', message: { tag: 'resetTalents', payload: { carrierId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login buy', message: { tag: 'buy', payload: { carrierId: entity.id, itemId: 'dagger' } }, state: 'awaitingLogin' },
  { label: 'pre-login sell', message: { tag: 'sell', payload: { carrierId: entity.id, itemId: CUDGEL.id } }, state: 'awaitingLogin' },
  { label: 'pre-login buyBack', message: { tag: 'buyBack', payload: { carrierId: entity.id, itemId: CUDGEL.id } }, state: 'awaitingLogin' },
  { label: 'pre-login askGoods', message: { tag: 'askGoods', payload: { carrierId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login buyWare', message: { tag: 'buyWare', payload: { carrierId: entity.id, baseId: 'fireworks', count: 1 } }, state: 'awaitingLogin' },
  { label: 'pre-login repair', message: { tag: 'repair', payload: { carrierId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login openChest', message: { tag: 'openChest', payload: { carrierId: entity.id } }, state: 'awaitingLogin' },
  { label: 'pre-login putInChest', message: { tag: 'putInChest', payload: { carrierId: entity.id, itemId: CUDGEL.id, shelf: 0 } }, state: 'awaitingLogin' },
  { label: 'pre-login takeFromChest', message: { tag: 'takeFromChest', payload: { carrierId: entity.id, itemId: CUDGEL.id } }, state: 'awaitingLogin' },
  { label: 'pre-login buyShelf', message: { tag: 'buyShelf', payload: { carrierId: entity.id, shelf: 1 } }, state: 'awaitingLogin' },
  { label: 'pre-login wake', message: { tag: 'wake', payload: {} }, state: 'awaitingLogin' },
  { label: 'pre-login leaveGame', message: { tag: 'leaveGame', payload: {} }, state: 'awaitingLogin' },
  {
    label: 'post-attach login',
    message: { tag: 'login', payload: { email: 'n', password: 'p' } },
    state: 'attached',
  },
  { label: 'post-attach register', message: { tag: 'register', payload: register }, state: 'attached' },
  { label: 'post-attach moves', message: { tag: 'moves', payload: moves }, state: 'attached' },
  { label: 'post-attach entity', message: { tag: 'entity', payload: entity }, state: 'attached' },
  { label: 'post-attach leave', message: { tag: 'leave', payload: leave }, state: 'attached' },
  {
    label: 'pre-login progression',
    message: { tag: 'progression', payload: { level: 2, experience: 0, talents: [], bar: [{}, {}, {}, {}, {}] } },
    state: 'awaitingLogin',
  },
  {
    label: 'post-attach progression',
    message: { tag: 'progression', payload: { level: 2, experience: 0, talents: [], bar: [{}, {}, {}, {}, {}] } },
    state: 'attached',
  },
  { label: 'post-attach levelUp', message: { tag: 'levelUp', payload: { entityId: 'peer', level: 2 } }, state: 'attached' },
  { label: 'post-attach noExperience', message: { tag: 'noExperience', payload: { monsterKind: 'wolf' } }, state: 'attached' },
  { label: 'post-attach condition', message: { tag: 'condition', payload: { entityId: 'peer', condition: 'fallen' } }, state: 'attached' },
  { label: 'post-attach outfit', message: { tag: 'outfit', payload: { entityId: 'peer', outfit: [] } }, state: 'attached' },
  {
    label: 'post-attach loot',
    message: { tag: 'loot', payload: { lootId: 'loot-1', x: 10, z: 12, contents: { kind: 'item', baseId: 'dagger', tier: 1, rarity: 'common' } } },
    state: 'attached',
  },
  { label: 'post-attach lootGone', message: { tag: 'lootGone', payload: { lootId: 'loot-1' } }, state: 'attached' },
  { label: 'post-attach goods', message: { tag: 'goods', payload: { carrierId: entity.id, day: 1, goods: [] } }, state: 'attached' },
  { label: 'post-attach chest', message: { tag: 'chest', payload: { carrierId: entity.id, shelves: 1, items: [] } }, state: 'attached' },
  { label: 'post-attach firework', message: { tag: 'firework', payload: { x: 10, z: 12, seed: 1 } }, state: 'attached' },
  { label: 'post-attach vitals', message: { tag: 'vitals', payload: { entityId: 'peer', health: 0.5 } }, state: 'attached' },
  { label: 'post-attach blow', message: { tag: 'blow', payload: { attackerId: 'peer', targetId: 'monster:1', hit: true } }, state: 'attached' },
  { label: 'post-attach effects', message: { tag: 'effects', payload: { entityId: 'peer', effects: [] } }, state: 'attached' },
  { label: 'post-attach ability', message: { tag: 'ability', payload: { entityId: 'peer', abilityId: 'brace' } }, state: 'attached' },
  { label: 'pre-login cooldowns', message: { tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [] } }, state: 'awaitingLogin' },
  { label: 'post-attach cooldowns', message: { tag: 'cooldowns', payload: { globalSeconds: 0, cooldowns: [] } }, state: 'attached' },
  {
    label: 'post-attach raising',
    message: { tag: 'raising', payload: { targetId: 'player', healerIds: ['peer'], state: 'holding', progress: 0, seconds: 6 } },
    state: 'attached',
  },
  { label: 'post-attach mend', message: { tag: 'mend', payload: { targetId: 'player' } }, state: 'attached' },
  {
    label: 'pre-login moved',
    message: { tag: 'moved', payload: { move: 'push', actorId: 'peer', targetId: 'player', targetTo: { x: 10, z: 21 } } },
    state: 'awaitingLogin',
  },
  {
    label: 'post-attach moved',
    message: { tag: 'moved', payload: { move: 'swap', actorId: 'peer', targetId: 'player', actorTo: { x: 10, z: 21 }, targetTo: { x: 10, z: 20 } } },
    state: 'attached',
  },
  { label: 'pre-login held', message: { tag: 'held', payload: { targetId: 'player', holderId: 'peer', taken: true } }, state: 'awaitingLogin' },
  { label: 'post-attach held', message: { tag: 'held', payload: { targetId: 'player' } }, state: 'attached' },
  { label: 'pre-login placed', message: { tag: 'placed', payload: { x: 10, z: 21, facing: 0, placementRevision: 1 } }, state: 'awaitingLogin' },
  { label: 'post-attach placed', message: { tag: 'placed', payload: { x: 10, z: 21, facing: 0, placementRevision: 1 } }, state: 'attached' },
  { label: 'post-attach followed', message: { tag: 'followed', payload: { name: 'peer', on: true } }, state: 'attached' },
  {
    label: 'post-attach questOffer',
    message: { tag: 'questOffer', payload: { offerId: 1, fromName: 'peer', questId: 'restless-graves' } },
    state: 'attached',
  },
  { label: 'post-attach questShared', message: { tag: 'questShared', payload: { reached: 1 } }, state: 'attached' },
  {
    label: 'post-attach questShareAnswer',
    message: { tag: 'questShareAnswer', payload: { questId: 'restless-graves', name: 'peer', outcome: 'took' } },
    state: 'attached',
  },
  { label: 'post-attach bountiesRanOut', message: { tag: 'bountiesRanOut', payload: { count: 1 } }, state: 'attached' },
  { label: 'pre-login seenGround', message: { tag: 'seenGround', payload: seenGround }, state: 'awaitingLogin' },
  { label: 'pre-login nearbyVitals', message: { tag: 'nearbyVitals', payload: nearbyVitals }, state: 'awaitingLogin' },
  { label: 'pre-login hunters', message: { tag: 'hunters', payload: hunters }, state: 'awaitingLogin' },
  { label: 'post-attach seenGround', message: { tag: 'seenGround', payload: seenGround }, state: 'attached' },
  { label: 'post-attach nearbyVitals', message: { tag: 'nearbyVitals', payload: nearbyVitals }, state: 'attached' },
  { label: 'post-attach hunters', message: { tag: 'hunters', payload: hunters }, state: 'attached' },
  {
    label: 'pre-login revokeSession',
    message: { tag: 'revokeSession', payload: { token: 'tok' } },
    state: 'awaitingLogin',
  },
  { label: 'pre-login revokeOtherSessions', message: { tag: 'revokeOtherSessions', payload: {} }, state: 'awaitingLogin' },
  {
    label: 'post-attach redeemSession',
    message: { tag: 'redeemSession', payload: { token: 'tok' } },
    state: 'attached',
  },
  {
    label: 'pre-login sessionToken',
    message: { tag: 'sessionToken', payload: sessionToken },
    state: 'awaitingLogin',
  },
  {
    label: 'post-attach sessionToken',
    message: { tag: 'sessionToken', payload: sessionToken },
    state: 'attached',
  },
  {
    label: 'pre-login sessionRevoked',
    message: { tag: 'sessionRevoked', payload: { revoked: true } },
    state: 'awaitingLogin',
  },
  {
    label: 'post-attach sessionRevoked',
    message: { tag: 'sessionRevoked', payload: { revoked: true } },
    state: 'attached',
  },
  { label: 'pre-login otherSessions', message: { tag: 'otherSessions', payload: { count: 1 } }, state: 'awaitingLogin' },
  { label: 'post-attach otherSessions', message: { tag: 'otherSessions', payload: { count: 1 } }, state: 'attached' },
  {
    label: 'pre-login otherSessionsRevoked',
    message: { tag: 'otherSessionsRevoked', payload: { revoked: true, count: 1 } },
    state: 'awaitingLogin',
  },
  {
    label: 'post-attach otherSessionsRevoked',
    message: { tag: 'otherSessionsRevoked', payload: { revoked: true, count: 1 } },
    state: 'attached',
  },
  { label: 'pre-login createCharacter', message: { tag: 'createCharacter', payload: { name: 'Ida', people: 'vigils' } }, state: 'awaitingLogin' },
  { label: 'pre-login selectCharacter', message: { tag: 'selectCharacter', payload: { characterId } }, state: 'awaitingLogin' },
  { label: 'pre-login deleteCharacter', message: { tag: 'deleteCharacter', payload: { characterId } }, state: 'awaitingLogin' },
  { label: 'post-attach createCharacter', message: { tag: 'createCharacter', payload: { name: 'Ida', people: 'vigils' } }, state: 'attached' },
  { label: 'post-attach selectCharacter', message: { tag: 'selectCharacter', payload: { characterId } }, state: 'attached' },
  { label: 'post-attach deleteCharacter', message: { tag: 'deleteCharacter', payload: { characterId } }, state: 'attached' },
  { label: 'pre-login characters', message: { tag: 'characters', payload: { characters: [] } }, state: 'awaitingLogin' },
  { label: 'post-attach characterResult', message: { tag: 'characterResult', payload: { result: 'ok' } }, state: 'attached' },
  { label: 'choosing login', message: { tag: 'login', payload: { email: 'n', password: 'p' } }, state: 'authenticated' },
  { label: 'choosing register', message: { tag: 'register', payload: register }, state: 'authenticated' },
  { label: 'choosing redeemSession', message: { tag: 'redeemSession', payload: { token: 'tok' } }, state: 'authenticated' },
  { label: 'choosing move', message: { tag: 'move', payload: move }, state: 'authenticated' },
  { label: 'choosing clientSay', message: { tag: 'clientSay', payload: { text: 'Hallo Welt', kind: 'say' } }, state: 'authenticated' },
  { label: 'choosing swap', message: { tag: 'swap', payload: { targetId: 'peer' } }, state: 'authenticated' },
  { label: 'choosing push', message: { tag: 'push', payload: { targetId: 'peer' } }, state: 'authenticated' },
  { label: 'choosing drag', message: { tag: 'drag', payload: { on: false } }, state: 'authenticated' },
  { label: 'choosing follow', message: { tag: 'follow', payload: { on: false } }, state: 'authenticated' },
  { label: 'choosing target', message: { tag: 'target', payload: {} }, state: 'authenticated' },
  { label: 'choosing engage', message: { tag: 'engage', payload: { on: true } }, state: 'authenticated' },
  { label: 'choosing useAbility', message: { tag: 'useAbility', payload: { abilityId: 'brace' } }, state: 'authenticated' },
  { label: 'choosing useDoor', message: { tag: 'useDoor', payload: { sector: 'EdariaLibrary', doorId: 'exit' } }, state: 'authenticated' },
  { label: 'choosing wake', message: { tag: 'wake', payload: {} }, state: 'authenticated' },
  { label: 'choosing characters', message: { tag: 'characters', payload: { characters: [] } }, state: 'authenticated' },
  { label: 'choosing characterResult', message: { tag: 'characterResult', payload: { result: 'ok' } }, state: 'authenticated' },
  {
    label: 'choosing moved',
    message: { tag: 'moved', payload: { move: 'push', actorId: 'peer', targetId: 'player', targetTo: { x: 10, z: 21 } } },
    state: 'authenticated',
  },
  { label: 'choosing held', message: { tag: 'held', payload: { targetId: 'player', holderId: 'peer' } }, state: 'authenticated' },
  { label: 'choosing placed', message: { tag: 'placed', payload: { x: 10, z: 21, facing: 0, placementRevision: 1 } }, state: 'authenticated' },
  { label: 'choosing seenGround', message: { tag: 'seenGround', payload: seenGround }, state: 'authenticated' },
  { label: 'choosing nearbyVitals', message: { tag: 'nearbyVitals', payload: nearbyVitals }, state: 'authenticated' },
  { label: 'choosing hunters', message: { tag: 'hunters', payload: hunters }, state: 'authenticated' },
  {
    label: 'choosing enterSpace',
    message: { tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId: 'player', people: 'vigils', worldSeconds: 0, placementRevision: 0 } },
    state: 'authenticated',
  },
];

/**
 * Close-enforcement sentinel for `ConnectionActor.dispatch`: every state-illegal tag must close
 * 1002. The keep-open branches run the real handlers and are covered by their own suites.
 */
describe('ConnectionActor.dispatch', () => {
  it.each(cases)('closes with protocolError for $label', async ({ message, state }) => {
    const connection = new ConnectionActor(makeStubConnectionDependencies());
    if (state === 'authenticated') connection.markAuthenticated(crypto.randomUUID());
    if (state === 'attached') connection.markAttached('player', 'EdariaLibrary', crypto.randomUUID());
    const decision = await connection.dispatch(message);
    expect(decision).toEqual({ kind: 'close', code: CLOSE_PROTOCOL_ERROR, reason: 'frame validation failed' });
  });
});

/**
 * The keep-open branches of an attached connection, one verb each. The space's own suites call
 * its handlers directly, so only this shows that a frame reaches the handler it names.
 */
describe('an attached connection', () => {
  // Pugnax's committed id, since the trial and the task he gives name him by it.
  const PUGNAX = 'npc:EdariaFighterHall/pugnax';
  const MERCUS = 'npc:EdariaFighterHall/mercus';
  const MARKET = 'npc:EdariaFighterHall/market';
  const CHEST = 'fixture:EdariaFighterHall/chest';
  const FIREWORK = commonInstance('fireworks');
  const HEALER: Partial<Character> = { progression: progression('healer', { touch: 1 }), energy: energy({ healthCurrent: 50 }) };
  const TRIAL_PASSED: Partial<Character> = { quests: { active: [{ questId: 'fighter-trial', progress: [1] }], done: [], bounties: [] } };
  const TRIAL_HELD: Partial<Character> = { quests: { active: [{ questId: 'fighter-trial', progress: [0] }], done: [], bounties: [] } };
  const GRAVES_HELD: Partial<Character> = { quests: { active: [{ questId: 'restless-graves', progress: [0] }], done: [], bounties: [] } };
  const ERRAND_HELD: Partial<Character> = { quests: { active: [{ questId: 'newcomer-errand', progress: [0, 0, 0, 0, 0] }], done: [], bounties: [] } };

  afterEach(() => vi.restoreAllMocks());

  /** A dreamer beside Pugnax, Mercus, the market keeper, and a chest, with a hurt dreamer holding Libus's errand in a Moonstone's reach. */
  function attached(character: Partial<Character>, inventory: Inventory, overrides: Partial<Sector> = {}) {
    const npcs = [
      makeNPC('pugnax', { x: 10, z: 8 }, {}, 'fighterMaster'),
      makeNPC('mercus', { x: 8.6, z: 9.5 }, {}, 'shopkeeper'),
      makeNPC('market', { x: 9, z: 8.2 }, {}, 'market'),
    ];
    const placements = [{ id: 'chest-1', modelId: 'board', x: 11.2, z: 8.6, yaw: 0, elevation: 0 }];
    const fixtures = [{ id: 'chest', placement: 'chest-1', service: 'chest' as const }];
    const sectors = [makeSector('EdariaFighterHall', { npcs, placements, fixtures, ...overrides })];
    const dependencies = makeStubConnectionDependencies({ sectors });
    const space = dependencies.worldRouter.space(OUTDOOR_SPACE_ID)!;
    const connection = new ConnectionActor(dependencies);
    const { sent } = recordingOutbox(connection.outbox);
    const { entityId } = attachPlayer(space, { x: 10, z: 9.5 }, 'dreamer', { outbox: connection.outbox, character, inventory });
    connection.markAttached(entityId, OUTDOOR_SPACE_ID, crypto.randomUUID());
    const hurtOutbox = recordingOutbox();
    const hurt = attachPlayer(space, { x: 10.6, z: 9.5 }, 'hurt', {
      outbox: hurtOutbox.outbox,
      character: { energy: energy({ healthCurrent: 50 }), ...ERRAND_HELD },
    });
    return {
      connection,
      dependencies,
      space,
      sent,
      own: () => space.snapshotForPlayer(entityId)!,
      hurt: () => space.snapshotForPlayer(hurt.entityId)!.character,
      hurtId: hurt.entityId,
      hurtSent: hurtOutbox.sent,
    };
  }

  type Attached = Awaited<ReturnType<typeof attached>>;

  it.each<[string, Partial<Character>, Inventory, (a: Attached) => SomnioMessage, (a: Attached) => unknown, unknown]>([
    ['an equip', {}, carrying({ bag: [CUDGEL] }), () => ({ tag: 'equip', payload: { itemId: CUDGEL.id } }), (a) => a.own().inventory, wearing(CUDGEL)],
    ['an unequip', {}, wearing(CUDGEL), () => ({ tag: 'unequip', payload: { slot: 'mainHand' } }), (a) => a.own().inventory, carrying({ bag: [CUDGEL] })],
    [
      'a move in the bag',
      {},
      carrying({ bag: [CUDGEL] }),
      () => ({ tag: 'moveItem', payload: { itemId: CUDGEL.id, place: 5 } }),
      (a) => a.own().inventory.bag,
      [{ place: 5, item: CUDGEL }],
    ],
    [
      'a drop to the ground',
      {},
      carrying({ worn: [CUDGEL] }),
      () => ({ tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 0 } }),
      (a) => a.own().inventory,
      carrying(),
    ],
    [
      'a throw of coins',
      {},
      carrying({ coins: COINS }),
      () => ({ tag: 'dropCoins', payload: { amount: 40, heading: 0 } }),
      (a) => a.own().inventory,
      carrying({ coins: 60 }),
    ],
    [
      'a use of an ability',
      { progression: progression('fighter', { brace: 1 }) },
      carrying(),
      () => ({ tag: 'useAbility', payload: { abilityId: 'brace' } }),
      (a) => a.own().character.energy.spiritCurrent,
      85,
    ],
    [
      'a quest taken on',
      {},
      carrying(),
      () => ({ tag: 'acceptQuest', payload: { carrierId: PUGNAX, questId: 'fighter-trial' } }),
      (a) => a.own().character.quests.active,
      [{ questId: 'fighter-trial', progress: [0] }],
    ],
    [
      'a quest turned in',
      TRIAL_PASSED,
      carrying(),
      () => ({ tag: 'turnInQuest', payload: { carrierId: PUGNAX, questId: 'fighter-trial' } }),
      (a) => a.own().character.progression.role,
      'fighter',
    ],
    [
      'a quest given up',
      TRIAL_HELD,
      carrying(),
      () => ({ tag: 'abandonQuest', payload: { questId: 'fighter-trial' } }),
      (a) => a.own().character.quests.active,
      [],
    ],
    [
      'a quest shared',
      GRAVES_HELD,
      carrying(),
      () => ({ tag: 'shareQuest', payload: { questId: 'restless-graves' } }),
      (a) => payloads(a.hurtSent, 'questOffer').map(({ questId }) => questId),
      ['restless-graves'],
    ],
    [
      'a quest shared taken on',
      {},
      carrying(),
      (a) => {
        a.space.handleShareQuest('newcomer-errand', a.hurtId);
        // The world's first offer.
        return { tag: 'answerQuestOffer', payload: { offerId: 1, take: true } };
      },
      (a) => a.own().character.quests.active.map(({ questId }) => questId),
      ['newcomer-errand'],
    ],
    [
      'a talent spent',
      { progression: progression('fighter', { strike: 1 }, { level: 2 }) },
      carrying(),
      () => ({ tag: 'spendTalent', payload: { talentId: 'toughening' } }),
      (a) => a.own().character.progression.talents,
      [
        { talentId: 'strike', rank: 1 },
        { talentId: 'toughening', rank: 1 },
      ],
    ],
    [
      'the talents reset',
      { progression: progression('fighter', { strike: 1, toughening: 1 }, { level: 2 }) },
      carrying({ coins: COINS }),
      () => ({ tag: 'resetTalents', payload: { carrierId: PUGNAX } }),
      (a) => a.own().character.progression.talents,
      [{ talentId: 'strike', rank: 1 }],
    ],
    [
      'a request for the goods of the day',
      {},
      carrying(),
      () => ({ tag: 'askGoods', payload: { carrierId: MERCUS } }),
      (a) => payloads(a.sent, 'goods').map(({ carrierId }) => carrierId),
      [MERCUS],
    ],
    [
      'a purchase',
      {},
      carrying({ coins: 1000 }),
      (a) => {
        a.space.handleAskGoods(MERCUS, a.own().character.id);
        const [{ goods }] = payloads(a.sent, 'goods') as [GoodsMessage];
        return { tag: 'buy', payload: { carrierId: MERCUS, itemId: goods.at(-1)!.id } };
      },
      (a) => payloads(a.sent, 'inventory').flatMap(({ trade }) => trade?.kind ?? []),
      ['bought'],
    ],
    [
      'a sale',
      {},
      carrying({ coins: COINS, bag: [CUDGEL] }),
      () => ({ tag: 'sell', payload: { carrierId: MERCUS, itemId: CUDGEL.id } }),
      (a) => a.own().inventory,
      carrying({ coins: 101 }),
    ],
    [
      'a buy-back',
      {},
      carrying({ coins: COINS, bag: [CUDGEL, WAND] }),
      (a) => {
        a.space.handleSell(MERCUS, CUDGEL.id, a.own().character.id);
        a.space.handleSell(MERCUS, WAND.id, a.own().character.id);
        return { tag: 'buyBack', payload: { carrierId: MERCUS, itemId: CUDGEL.id } };
      },
      (a) => a.own().inventory,
      carrying({ coins: COINS + 40, bag: [CUDGEL] }),
    ],
    [
      'a firework lit',
      {},
      carrying({ bag: [FIREWORK] }),
      () => ({ tag: 'useItem', payload: { itemId: FIREWORK.id } }),
      (a) => payloads(a.hurtSent, 'firework').length,
      1,
    ],
    [
      'a purchase at the market',
      {},
      carrying({ coins: COINS }),
      () => ({ tag: 'buyWare', payload: { carrierId: MARKET, baseId: 'fireworks', count: 3 } }),
      (a) => a.own().inventory.bag.map(({ item }) => item.count),
      [3],
    ],
    [
      'a repair',
      {},
      carrying({ coins: COINS, worn: [{ ...CUDGEL, wear: 100 }] }),
      () => ({ tag: 'repair', payload: { carrierId: MERCUS, itemId: CUDGEL.id } }),
      (a) => a.own().inventory,
      carrying({ coins: COINS - 2, worn: [CUDGEL] }),
    ],
    [
      'a chest opened',
      {},
      carrying(),
      () => ({ tag: 'openChest', payload: { carrierId: CHEST } }),
      (a) => payloads(a.sent, 'chest'),
      [{ carrierId: CHEST, shelves: 0, items: [], unavailable: true }],
    ],
    [
      'an item put in the chest',
      {},
      { ...carrying({ bag: [CUDGEL] }), chest: { shelves: 2, items: [] } },
      () => ({ tag: 'putInChest', payload: { carrierId: CHEST, itemId: CUDGEL.id, shelf: 1, place: 4 } }),
      (a) => a.own().inventory,
      { ...carrying(), chest: { shelves: 2, items: [{ shelf: 1, place: 4, item: CUDGEL }] } },
    ],
    [
      'an item taken from the chest',
      {},
      { ...carrying(), chest: { shelves: 1, items: [{ shelf: 0, place: 4, item: CUDGEL }] } },
      () => ({ tag: 'takeFromChest', payload: { carrierId: CHEST, itemId: CUDGEL.id, place: 7 } }),
      (a) => a.own().inventory,
      { ...carrying(), bag: [{ place: 7, item: CUDGEL }], chest: { shelves: 1, items: [] } },
    ],
    [
      'a shelf of the chest bought',
      {},
      { ...carrying({ coins: 500 }), chest: { shelves: 1, items: [] } },
      () => ({ tag: 'buyShelf', payload: { carrierId: CHEST, shelf: 1 } }),
      (a) => a.own().inventory,
      { ...carrying(), chest: { shelves: 2, items: [] } },
    ],
    [
      'a swap',
      {},
      carrying(),
      (a) => {
        a.space.handleTarget(a.hurtId, a.own().character.id);
        return { tag: 'swap', payload: { targetId: a.hurtId } };
      },
      (a) => a.own().character.position,
      { x: 10.6, z: 9.5 },
    ],
  ])('takes %s to the space', async (_label, character, inventory, message, read, expected) => {
    const a = attached(character, inventory);
    expect(read(a)).not.toEqual(expected);
    expect(await a.connection.dispatch(message(a))).toEqual({ kind: 'keepOpen' });
    a.space.step(0.05);
    expect(read(a)).toEqual(expected);
  });

  it("saves the dropper's checkpoint without the item through the router the moment it is thrown", async () => {
    const a = attached({}, carrying({ worn: [CUDGEL] }));
    const persistCheckpoint = vi.spyOn(a.dependencies.characters, 'persistCheckpoint');
    expect(await a.connection.dispatch({ tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 0 } })).toEqual({ kind: 'keepOpen' });
    expect(persistCheckpoint.mock.calls).toEqual([[expect.objectContaining({ id: a.own().character.id }), carrying()]]);
  });

  it('takes a pick-up to the space, which puts the item back in the bag under a new id', async () => {
    const a = attached({}, carrying({ bag: [CUDGEL] }));
    a.space.handleDropItem(CUDGEL.id, 0, a.own().character.id);
    expect(a.own().inventory.bag).toEqual([]);
    expect(await a.connection.dispatch({ tag: 'pickUp', payload: { lootId: 'loot-1' } })).toEqual({ kind: 'keepOpen' });
    expect(a.own().inventory.bag).toEqual([{ place: 0, item: { ...CUDGEL, id: expect.not.stringMatching(CUDGEL.id) } }]);
  });

  it('takes a swap naming a dreamer other than the one selected to the space, which moves no one', async () => {
    const a = attached({}, carrying());
    const selected = attachPlayer(a.space, { x: 10, z: 10.1 }, 'selected');
    a.space.handleTarget(selected.entityId, a.own().character.id);
    expect(await a.connection.dispatch({ tag: 'swap', payload: { targetId: a.hurtId } })).toEqual({ kind: 'keepOpen' });
    expect([a.own().character.position, a.hurt().position, a.space.positionOf(selected.entityId)]).toEqual([
      { x: 10, z: 9.5 },
      { x: 10.6, z: 9.5 },
      { x: 10, z: 10.1 },
    ]);
  });

  it('takes a target to the space, which sends its health back', async () => {
    const a = attached({}, carrying());
    expect(await a.connection.dispatch({ tag: 'target', payload: { targetId: a.hurtId } })).toEqual({ kind: 'keepOpen' });
    expect(payloads(await collectMessages(a.connection.outbox), 'vitals')).toEqual([{ entityId: a.hurtId, health: 0.49 }]);
  });

  it('takes Mend to the space, which mends the target', async () => {
    const a = attached(HEALER, wearing(MOONSTONE));
    expect(await a.connection.dispatch({ tag: 'target', payload: { targetId: a.hurtId } })).toEqual({ kind: 'keepOpen' });
    expect(await a.connection.dispatch({ tag: 'engage', payload: { on: true } })).toEqual({ kind: 'keepOpen' });
    a.space.step(0.05);
    expect(a.hurt().energy.healthCurrent).toBe(60);
  });

  /** The space runs on the machine's clock here, and a nightmare takes its respawn time to appear. */
  it('takes Attack to the space, which swings at the target in front', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const a = attached({}, carrying(), { monsterSpawns: [makeMonsterSpawn({ x: 10, z: 10.2 })] });
    now.mockReturnValue(RESPAWN_MS);
    a.space.step(0);

    expect(await a.connection.dispatch({ tag: 'target', payload: { targetId: GHOST } })).toEqual({ kind: 'keepOpen' });
    expect(await a.connection.dispatch({ tag: 'engage', payload: { on: true } })).toEqual({ kind: 'keepOpen' });
    a.space.step(0);

    const swings = payloads(await collectMessages(a.connection.outbox), 'blow').filter((blow) => blow.attackerId !== GHOST);
    expect(swings).toMatchObject([{ targetId: GHOST }]);
  });
});

/**
 * The frames that fan out to other players spend their account's budget, here on one clock with the
 * space's, which the test advances. Past the budget a frame is dropped, and nobody else hears of it.
 */
describe('the frame budgets of an attached account', () => {
  function budgeted(sectors: Sector[], registry?: ModelRegistry) {
    const clock = { ms: 0 };
    const frameLimiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const dependencies = makeStubConnectionDependencies({ sectors, registry, frameLimiter, now: () => clock.ms });
    const worldRouter = dependencies.worldRouter;
    const space = worldRouter.space(OUTDOOR_SPACE_ID)!;
    /** A connection attached as a dreamer at `at`, for `accountId` or a fresh account. */
    const connect = (at: { x: number; z: number }, inventory: Inventory = carrying(), accountId: string = crypto.randomUUID()) => {
      const connection = new ConnectionActor(dependencies);
      const { entityId } = attachPlayer(space, at, 'dreamer', { outbox: connection.outbox, inventory });
      expect(worldRouter.register(connection, accountId)).toBe(true);
      connection.markAttached(entityId, OUTDOOR_SPACE_ID, accountId);
      return { connection, entityId, accountId };
    };
    return { clock, dependencies, space, connect };
  }

  async function dispatchAll(connection: ConnectionActor, messages: readonly SomnioMessage[]): Promise<void> {
    for (const message of messages) expect(await connection.dispatch(message)).toEqual({ kind: 'keepOpen' });
  }

  const say = (text: string): SomnioMessage => ({ tag: 'clientSay', payload: { text, kind: 'say' } });

  it('delivers a listener at most a burst of lines from a thousand sent at once, and never overflows their outbox', async () => {
    const b = budgeted([makeSector('Field')]);
    const speaker = b.connect({ x: 5, z: 5 });
    const overflowed = vi.fn();
    const listenerOutbox = new ConnectionOutbox(b.dependencies.outboxHighWatermark, overflowed);
    attachPlayer(b.space, { x: 6, z: 5 }, 'listener', { outbox: listenerOutbox });
    await dispatchAll(
      speaker.connection,
      Array.from({ length: 1000 }, (_, line) => say(`line ${line}`)),
    );
    expect(overflowed).not.toHaveBeenCalled();
    expect(payloads(await collectMessages(listenerOutbox), 'serverSay')).toHaveLength(FRAME_LIMITS.speech.burst);
  });

  it('lets every line and emote the client paces through among standing up and taking a seat, which spend none of the speech budget', async () => {
    const b = budgeted([makeSector('Field')]);
    const speaker = b.connect({ x: 5, z: 5 });
    const listener = recordingOutbox();
    attachPlayer(b.space, { x: 6, z: 5 }, 'listener', { outbox: listener.outbox });
    const seat: SomnioMessage = { tag: 'takeSeat', payload: { seat: { sector: 'Field', placementId: 'chair-1', place: 0 } } };
    const pace = new SpeechPace(0);
    const paced = [...Array<number>(SPEECH_PACE.burst).fill(0), ...Array.from({ length: 20 }, (_, second) => (second + 1) * 1000)].filter((at) =>
      pace.spend(at),
    );
    for (const [index, at] of paced.entries()) {
      b.clock.ms = at;
      const said: SomnioMessage = index % 2 === 0 ? say(`line ${index}`) : { tag: 'emote', payload: { emoteId: 'wave' } };
      await dispatchAll(speaker.connection, [said, { tag: 'stand', payload: {} }, seat]);
    }
    expect(payloads(listener.sent, 'serverSay')).toHaveLength(Math.ceil(paced.length / 2));
    expect(payloads(listener.sent, 'emoted')).toHaveLength(Math.floor(paced.length / 2));
  });

  it('answers a door past the budget doorRefused, and moves no one', async () => {
    const town = [
      makeSector('Town', makeDoor('inside', { x: 10, z: 10 }, { sector: 'Hall', door: 'exit' })),
      interiorSector('Hall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' })),
    ];
    const b = budgeted(town);
    const walker = b.connect({ x: 10, z: 9.7 });
    const nowhere = { sector: 'Town', doorId: 'cellar' };
    await dispatchAll(
      walker.connection,
      Array.from({ length: FRAME_LIMITS.transfer.burst }, () => ({ tag: 'useDoor', payload: nowhere }) as const),
    );
    expect(await walker.connection.dispatch({ tag: 'useDoor', payload: { sector: 'Town', doorId: 'inside' } })).toEqual({ kind: 'keepOpen' });
    expect(b.space.snapshotForPlayer(walker.entityId)?.character.position).toEqual({ x: 10, z: 9.7 });
    expect(payloads(await collectMessages(walker.connection.outbox), 'doorRefused').at(-1)).toEqual({ sector: 'Town', doorId: 'inside' });
  });

  it('shows a viewer no change of hands past the items budget', async () => {
    const b = budgeted([makeSector('Field')]);
    const dreamer = b.connect({ x: 5, z: 5 }, carrying({ bag: [CUDGEL] }));
    const viewer = recordingOutbox();
    attachPlayer(b.space, { x: 6, z: 5 }, 'viewer', { outbox: viewer.outbox });
    const wear: SomnioMessage = { tag: 'equip', payload: { itemId: CUDGEL.id } };
    const putAway: SomnioMessage = { tag: 'unequip', payload: { slot: 'mainHand' } };
    const shuffle: SomnioMessage = { tag: 'moveItem', payload: { itemId: CUDGEL.id, place: 3 } };
    const sheathe: SomnioMessage = { tag: 'sheathe', payload: {} };
    await dispatchAll(
      dreamer.connection,
      Array.from({ length: 40 }, (_, frame) => [wear, shuffle, putAway, sheathe][frame % 4]!),
    );
    // Of the 20 admitted, each wear and each shuffle of the worn cudgel back into the bag changes the hands, and each sheathe the posture.
    expect(payloads(viewer.sent, 'outfit')).toHaveLength(10);
    expect(payloads(viewer.sent, 'posture')).toHaveLength(5);
  });

  it('shows a viewer no turn past the turn budget, which leaves the stand after it its own', async () => {
    const b = budgeted([makeSector('Field')]);
    const dreamer = b.connect({ x: 5, z: 5 });
    const viewer = recordingOutbox();
    attachPlayer(b.space, { x: 6, z: 5 }, 'viewer', { outbox: viewer.outbox });
    const turn = (quarters: number): SomnioMessage => ({ tag: 'turn', payload: { quarters } });
    await dispatchAll(dreamer.connection, [{ tag: 'emote', payload: { emoteId: 'sit' } }]);
    await dispatchAll(dreamer.connection, [...Array.from({ length: 30 }, (_, frame) => turn(frame % 2 === 0 ? 1 : 0)), { tag: 'stand', payload: {} }]);
    const turned = Array.from({ length: FRAME_LIMITS.turn.burst }, (_, frame) => ({ pose: 'sitting', turn: frame % 2 === 0 ? 1 : undefined }));
    expect(payloads(viewer.sent, 'posture').map(({ posture }) => ({ pose: posture.pose, turn: posture.turn }))).toEqual([
      { pose: 'sitting', turn: undefined },
      ...turned,
      { pose: undefined, turn: undefined },
    ]);
  });

  it('shows a viewer no stand-up or sitting down past the posture budget, which leaves the turn after it its own', async () => {
    const field = makeSector('Field', { placements: [{ id: 'stool-1', modelId: 'stool', x: 5, z: 5, yaw: 0, elevation: 0 }] });
    const [stool] = placedSeats(field, SEATED_REGISTRY) as [PlacedSeat];
    const b = budgeted([field], SEATED_REGISTRY);
    const sitter = b.connect(stool.entries[0]!.point);
    const viewer = recordingOutbox();
    attachPlayer(b.space, { x: 7, z: 5 }, 'viewer', { outbox: viewer.outbox });
    b.space.handleTakeSeat(stool.ref, sitter.entityId);
    const sat = viewer.sent.length;
    const takeSeat: SomnioMessage = { tag: 'takeSeat', payload: { seat: stool.ref } };
    await dispatchAll(sitter.connection, [
      ...Array.from({ length: 30 }, (_, frame): SomnioMessage => (frame % 2 === 0 ? { tag: 'stand', payload: {} } : takeSeat)),
      { tag: 'turn', payload: { quarters: 1 } },
    ]);
    const shown = payloads(viewer.sent.slice(sat), 'posture').filter(({ entityId }) => entityId === sitter.entityId);
    const swapped = Array.from({ length: FRAME_LIMITS.posture.burst }, (_, frame) => (frame % 2 === 0 ? {} : { pose: 'seated', seat: stool.ref }));
    expect(shown.map(({ posture }) => posture)).toEqual([...swapped, { pose: 'seated', seat: stool.ref, turn: 1 }]);
  });

  it('spends one budget across the bag and the ground, so past it no throw or pick-up reaches a viewer', async () => {
    const b = budgeted([makeSector('Field')]);
    const dreamer = b.connect({ x: 5, z: 5 }, carrying({ bag: [CUDGEL, WAND] }));
    const viewer = recordingOutbox();
    attachPlayer(b.space, { x: 6, z: 5 }, 'viewer', { outbox: viewer.outbox });
    const gear = Array.from({ length: FRAME_LIMITS.items.burst - 1 }, (_, frame): SomnioMessage =>
      frame % 2 === 0 ? { tag: 'equip', payload: { itemId: WAND.id } } : { tag: 'unequip', payload: { slot: 'offHand' } },
    );
    await dispatchAll(dreamer.connection, [
      ...gear,
      { tag: 'dropItem', payload: { itemId: CUDGEL.id, heading: 90 } },
      { tag: 'pickUp', payload: { lootId: 'loot-1' } },
    ]);
    expect(payloads(viewer.sent, 'loot')).toHaveLength(1);
    expect(payloads(viewer.sent, 'lootGone')).toEqual([]);
  });

  it('drops a move past the budget without a correction, leaving the dreamer where the last accepted one put them', async () => {
    const b = budgeted([makeSector('Field')]);
    const dreamer = b.connect({ x: 5, z: 5 });
    await dispatchAll(
      dreamer.connection,
      Array.from(
        { length: FRAME_LIMITS.move.burst + 1 },
        (_, step) => ({ tag: 'move', payload: { x: 5 + 0.01 * (step + 1), z: 5, facing: 90, gait: 'jog', placementRevision: 0 } }) as const,
      ),
    );
    expect(b.space.snapshotForPlayer(dreamer.entityId)?.character.position).toEqual({ x: 5 + 0.01 * FRAME_LIMITS.move.burst, z: 5 });
    expect(payloads(await collectMessages(dreamer.connection.outbox), 'correction')).toEqual([]);
  });

  /**
   * A walker heading east and turning north at a corner, whose 74 reports of a 7.4 s stall and the
   * corner's waypoint all arrive at once. The allowance holds 7.5 m, and the stall stays short of it
   * because the allowance's own comparison has no tolerance.
   */
  it("admits a walker's reports a stall bunched, up to what the allowance accepts", async () => {
    const b = budgeted([makeSector('Field')]);
    const dreamer = b.connect({ x: 2, z: 10 });
    b.clock.ms += 7400;
    const reports: SomnioMessage[] = [];
    let at = { x: 2, z: 10 };
    for (let report = 1; report <= 74; report += 1) {
      if (report === 38) reports.push({ tag: 'move', payload: { x: at.x + 0.05, z: at.z, facing: 90, gait: 'walk', placementRevision: 0 } });
      at = report <= 37 ? { x: at.x + 0.1, z: at.z } : report === 38 ? { x: at.x + 0.05, z: at.z - 0.05 } : { x: at.x, z: at.z - 0.1 };
      reports.push({ tag: 'move', payload: { ...at, facing: report <= 37 ? 90 : 180, gait: 'walk', placementRevision: 0 } });
    }
    await dispatchAll(dreamer.connection, reports);
    expect(b.space.snapshotForPlayer(dreamer.entityId)?.character.position).toEqual(at);
    expect(payloads(await collectMessages(dreamer.connection.outbox), 'correction')).toEqual([]);
  });

  /** A viewer in West sees Middle but not East, so each crossing of the Middle-East border shows them an entity or a leave. */
  it('bounds what stepping back and forth across a sector border shows a viewer to the move budget', async () => {
    const b = budgeted(makeSectorLine());
    const dreamer = b.connect({ x: 39.99, z: 10 });
    const viewer = recordingOutbox();
    attachPlayer(b.space, { x: 1, z: 10 }, 'viewer', { outbox: viewer.outbox });
    const joined = viewer.sent.length;
    await dispatchAll(
      dreamer.connection,
      Array.from(
        { length: 1000 },
        (_, step) => ({ tag: 'move', payload: { x: step % 2 === 0 ? 40.01 : 39.99, z: 10, facing: 90, gait: 'jog', placementRevision: 0 } }) as const,
      ),
    );
    const shown = viewer.sent
      .slice(joined)
      .filter(
        (message) =>
          (message.tag === 'entity' && message.payload.id === dreamer.entityId) || (message.tag === 'leave' && message.payload.entityId === dreamer.entityId),
      );
    expect(shown).toHaveLength(FRAME_LIMITS.move.burst);
  });

  it('keeps the budget a connection spent for the account, through other accounts coming and going, on its next connection', async () => {
    const b = budgeted([makeSector('Field')]);
    const listenerOutbox = recordingOutbox();
    attachPlayer(b.space, { x: 6, z: 5 }, 'listener', { outbox: listenerOutbox.outbox });
    const first = b.connect({ x: 5, z: 5 });
    await dispatchAll(
      first.connection,
      Array.from({ length: FRAME_LIMITS.speech.burst }, (_, line) => say(`line ${line}`)),
    );
    await first.connection.drainForShutdown();
    for (let other = 0; other < 3; other += 1) {
      const passing = b.connect({ x: 4, z: 5 });
      await dispatchAll(passing.connection, [say('passing by')]);
      await passing.connection.drainForShutdown();
    }
    const again = b.connect({ x: 5, z: 5 }, carrying(), first.accountId);
    await dispatchAll(again.connection, [say('still here?')]);
    expect(payloads(listenerOutbox.sent, 'serverSay').map((line) => line.text)).not.toContain('still here?');
    expect(payloads(listenerOutbox.sent, 'serverSay').filter((line) => line.text === 'passing by')).toHaveLength(3);
  });
});
