import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectionController, SessionStore, noopRenderSurface } from '@/client';
import type { AuthIntent, SessionStorageLike, WorldRenderSurface } from '@/client';
import { GameplayTransport } from '@/transport';
import { SOMNIO_PROTOCOL_CONSTANTS, decodeSomnioMessage, encodeSomnioMessage } from '@somnio/protocol';
import type { CharacterSummaryMessage, EntityMessage, Locale, Outfit, SomnioMessage } from '@somnio/protocol';
import { fakeSocketFactory } from './helpers/fakeSocket';
import type { FakeSocket } from './helpers/fakeSocket';
import { bodyPeople, peopleBody } from '@somnio/core';
import { TEST_REGISTRY, interiorSector, outdoorSector } from '../../core/test/support/worldFixture.ts';
import { enterSpaceFrame, entityFrame, makeDoor, outfit, sectorFrame } from './helpers/worldFixture';

/** In-memory storage so the session tests never touch a real `localStorage`. */
class MemoryStorage implements SessionStorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

/**
 * A store that hands out its object, answers reads, and rejects every write.
 *
 * This is the shape the constructor's `try` cannot catch: `QuotaExceededError`, a storage-blocking
 * extension, and Safari's cross-site-tracking prevention inside a frame all permit the property
 * access and then throw from the method. `?.` guards an absent store, not a throwing one.
 */
class WriteRejectingStorage implements SessionStorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(): void {
    throw new Error('QuotaExceededError');
  }
  removeItem(): void {
    throw new Error('QuotaExceededError');
  }
}

function peer(overrides: Partial<EntityMessage> = {}): SomnioMessage {
  return entityFrame({ id: 'peer', name: 'Peer', ...overrides });
}

interface Rig {
  controller: ConnectionController;
  socket: () => FakeSocket;
  storage: SessionStorageLike;
  sentTags: () => string[];
  deliver: (message: SomnioMessage) => void;
}

/**
 * The last frame the socket sent, as the raw envelope on the wire. The decoder reads a key sent as
 * `null` as absent, so only the raw JSON shows whether an optional key was left out.
 */
function lastSentEnvelope(rig: Rig): { tag: string; payload: Record<string, unknown> } {
  return JSON.parse(rig.socket().sent.at(-1)!) as { tag: string; payload: Record<string, unknown> };
}

function makeRig(options: { storage?: SessionStorageLike; renderSurface?: WorldRenderSurface; locale?: Locale; wallNow?: () => number } = {}): Rig {
  const { factory, latest } = fakeSocketFactory();
  const transport = new GameplayTransport(factory);
  const storage = options.storage ?? new MemoryStorage();
  const controller = new ConnectionController({
    transport,
    sessionStore: new SessionStore(storage),
    resolveURL: () => 'ws://test/ws',
    registry: TEST_REGISTRY,
    ...(options.renderSurface === undefined ? {} : { renderSurface: options.renderSurface }),
    ...(options.locale === undefined ? {} : { locale: options.locale }),
    ...(options.wallNow === undefined ? {} : { wallNow: options.wallNow }),
  });
  // Retries are driven explicitly in the retry test rather than through real timers.
  controller.scheduleResume = () => {};
  return {
    controller,
    socket: latest,
    storage,
    sentTags: () => latest().sent.map((frame) => decodeSomnioMessage(frame).tag),
    deliver: (message) => latest().deliverText(encodeSomnioMessage(message)),
  };
}

function hello(version: number = SOMNIO_PROTOCOL_CONSTANTS.helloVersion): SomnioMessage {
  return { tag: 'hello', payload: { protocolVersion: version } };
}

describe('connection state machine', () => {
  let rig: Rig;

  beforeEach(() => {
    rig = makeRig();
  });

  it('walks disconnected to attached in order', () => {
    expect(rig.controller.connectionState).toBe('disconnected');

    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false },
    });
    expect(rig.controller.connectionState).toBe('awaitingHello');

    rig.socket().open();
    rig.deliver(hello());
    expect(rig.controller.connectionState).toBe('awaitingLoginResult');

    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    expect(rig.controller.connectionState).toBe('awaitingEnterSpace');

    rig.deliver(enterSpaceFrame());
    expect(rig.controller.connectionState).toBe('attached');
    expect(rig.controller.selfId).toBe('self');
    expect(rig.controller.world?.spaceId).toBe('outdoors');
  });

  /**
   * `enterSpace` is the attach marker and the first frame of a join. A frame that arrives ahead
   * of it has no space to belong to, and must not be what attaches the client.
   */
  it('attaches on enterSpace, not on a sector that precedes it', () => {
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });

    rig.deliver(sectorFrame(outdoorSector('EdariaSquare', { x: 0, z: 0 })));
    expect(rig.controller.connectionState).toBe('awaitingEnterSpace');
    expect(rig.controller.world).toBeUndefined();

    rig.deliver(enterSpaceFrame());
    expect(rig.controller.connectionState).toBe('attached');
  });

  /**
   * A door transfer must clear everything held about the space being left, or entities and peers
   * of the old space stay alive alongside the new one.
   */
  it('clears the old space on a door transfer and stays attached', () => {
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(sectorFrame(outdoorSector('EdariaSquare', { x: 0, z: 0 })));
    rig.deliver(peer());
    expect(rig.controller.entities.size).toBe(1);
    expect(rig.controller.players).toEqual(['Peer']);

    rig.deliver(enterSpaceFrame('EdariaInn'));

    expect(rig.controller.connectionState).toBe('attached');
    expect(rig.controller.entities.size).toBe(0);
    expect(rig.controller.players).toEqual([]);
    expect(rig.controller.world?.spaceId).toBe('EdariaInn');
    expect(rig.controller.world?.collision.sectors).toEqual([]);
  });
});

/** Between authentication and the world, the player chooses on the card. */
describe('the character card', () => {
  const ida: CharacterSummaryMessage = { id: 'ida', name: 'Ida', people: 'umbrae', level: 1, outfit: [], place: { spaceId: 'EdariaInn', x: 3, z: 4 } };
  const saibot: CharacterSummaryMessage = {
    id: 'saibot',
    name: 'Saibot',
    people: 'vigils',
    role: 'fighter',
    level: 9,
    outfit: [{ slot: 'mainHand', baseId: 'sword', tier: 1 }],
    place: { spaceId: 'outdoors', x: 10, z: 10 },
  };
  let rig: Rig;
  let outcomes: string[];
  let wall: { ms: number };

  beforeEach(() => {
    wall = { ms: 1_700_000_000_000 };
    rig = makeRig({ wallNow: () => wall.ms });
    outcomes = [];
    rig.controller.onCharacterOutcome = (request, result) => void outcomes.push(`${request} ${result}`);
    rig.controller.connect({ kind: 'login', credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
  });

  it("shows the account's characters and chooses none of them itself", () => {
    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });

    expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
    expect(rig.controller.characters).toEqual([saibot, ida]);
    expect(rig.sentTags().at(-1)).toBe('login');
  });

  it('joins as the character played, and leaves the card behind at the join', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });

    rig.controller.selectCharacter('ida');
    expect(lastSentEnvelope(rig)).toEqual({ tag: 'selectCharacter', payload: { characterId: 'ida' } });
    expect(rig.controller.awaitingCharacterAnswer).toBe(true);

    rig.deliver(enterSpaceFrame());
    expect(rig.controller.presentedOverlay).toBeUndefined();
    expect(rig.controller.characters).toBeUndefined();
    expect(rig.controller.awaitingCharacterAnswer).toBe(false);
  });

  /** Every join names the player's people, so the HUD's own frame never depends on the card having been shown. */
  it("takes the player's own people from each join, and runs the world clock on from the join", () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
      rig.controller.selectCharacter('ida');
      expect(rig.controller.worldSecondsNow()).toBeUndefined();
      rig.deliver({ tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId: 'ida', people: 'umbrae', worldSeconds: 3600, placementRevision: 0 } });
      expect(rig.controller.selfPeople).toBe('umbrae');

      // A people this client does not know is named nowhere.
      rig.deliver({ tag: 'enterSpace', payload: { spaceId: 'EdariaInn', selfId: 'ida', people: 'somnia', worldSeconds: 3600, placementRevision: 0 } });
      expect(rig.controller.selfPeople).toBeUndefined();
      // Twenty-four world seconds to each wall second: a world hour every 150 s. The page's own clock stands still meanwhile, as through a laptop's sleep.
      wall.ms += 150_000;
      expect(rig.controller.worldSecondsNow()).toBe(7200);
    } finally {
      now.mockRestore();
    }
  });

  /** The rig on the card, over a surface that has what the player will see as `prepared` says and is told where they may join. */
  function preparing(prepared: { here: boolean }): { rig: Rig; asked: unknown[] } {
    const asked: unknown[] = [];
    const surface = { ...noopRenderSurface, joinPrepared: () => prepared.here, prepareJoin: (...place: unknown[]) => void asked.push(place) };
    const waiting = makeRig({ renderSurface: surface });
    waiting.controller.connect({ kind: 'login', credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false } });
    waiting.socket().open();
    waiting.deliver(hello());
    waiting.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    waiting.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    return { rig: waiting, asked };
  }

  /** A dreamer in the world is open to attack, so none joins while their player would see the loading cover alone. */
  it('joins only once what the player will see where the character stands is here, the one before them loading ahead of the choice', () => {
    const prepared = { here: false };
    const { rig: waiting, asked } = preparing(prepared);
    waiting.controller.prepareCharacter('saibot');
    expect(asked).toEqual([[saibot, false]]);

    waiting.controller.selectCharacter('ida');
    waiting.controller.settleJoin();
    expect(asked.at(-1)).toEqual([ida, true]);
    expect([waiting.sentTags(), waiting.controller.awaitingModels, waiting.controller.awaitingCharacterAnswer]).toEqual([['login'], true, true]);

    prepared.here = true;
    waiting.controller.settleJoin();
    waiting.controller.settleJoin();
    expect([waiting.sentTags(), waiting.controller.awaitingModels, waiting.controller.awaitingCharacterAnswer]).toEqual([
      ['login', 'selectCharacter'],
      false,
      true,
    ]);

    // Refused, it goes on loading what the one before the player will see.
    waiting.deliver({ tag: 'characterResult', payload: { result: 'failure' } });
    expect(asked.at(-1)).toEqual([saibot, false]);
  });

  it('joins no more once the player logged out or the socket closed while the models loaded', () => {
    for (const end of [(waiting: Rig) => waiting.controller.logOut(), (waiting: Rig) => waiting.socket().deliverClose()]) {
      const prepared = { here: false };
      const { rig: waiting, asked } = preparing(prepared);
      waiting.controller.selectCharacter('ida');
      end(waiting);
      prepared.here = true;
      waiting.controller.settleJoin();
      expect([waiting.sentTags().includes('selectCharacter'), waiting.controller.awaitingModels, asked.at(-1)]).toEqual([false, false, [undefined, false]]);
    }
  });

  /** A second select reaching a player already in the world is a frame the server closes on. */
  it('sends one request at a time, and none off the card', () => {
    rig.controller.selectCharacter('ida');
    expect(rig.sentTags().at(-1)).toBe('login');

    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    rig.controller.selectCharacter('ida');
    rig.controller.selectCharacter('ida');
    rig.controller.deleteCharacter('saibot');
    expect(rig.sentTags().filter((tag) => tag !== 'login')).toEqual(['selectCharacter']);

    rig.deliver(enterSpaceFrame());
    rig.controller.selectCharacter('saibot');
    expect(rig.sentTags().filter((tag) => tag !== 'login')).toEqual(['selectCharacter']);
  });

  it('keeps the player on the card when a choice fails, free to choose again', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [saibot] } });
    rig.controller.selectCharacter('saibot');

    rig.deliver({ tag: 'characterResult', payload: { result: 'failure' } });

    expect(outcomes).toEqual(['select failure']);
    expect(rig.controller.connectionState).toBe('awaitingEnterSpace');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
    rig.controller.selectCharacter('saibot');
    expect(rig.sentTags().filter((tag) => tag === 'selectCharacter')).toHaveLength(2);
  });

  /** A request the socket closed under would otherwise hold the next card's buttons for good. */
  it('forgets a request whose socket closed, so the card of the next login asks again', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    rig.controller.selectCharacter('ida');
    rig.socket().deliverClose();

    rig.controller.connect({ kind: 'login', credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });
    expect(rig.controller.awaitingCharacterAnswer).toBe(false);

    rig.controller.selectCharacter('ida');
    expect(rig.sentTags()).toEqual(['login', 'selectCharacter']);
  });

  it('creates a character and returns to the card listing it', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [] } });
    rig.controller.presentedOverlay = { kind: 'newCharacter' };

    rig.controller.createCharacter('Ida', 'umbrae');
    expect(lastSentEnvelope(rig)).toEqual({ tag: 'createCharacter', payload: { name: 'Ida', people: 'umbrae' } });

    rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
    rig.deliver({ tag: 'characterResult', payload: { result: 'ok' } });
    expect(outcomes).toEqual(['create ok']);
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
    expect(rig.controller.characters).toEqual([ida]);
  });

  it('leaves the New Dreamer form up when the server refuses the name', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [] } });
    rig.controller.presentedOverlay = { kind: 'newCharacter' };
    rig.controller.createCharacter('Saibot', 'vigils');

    rig.deliver({ tag: 'characterResult', payload: { result: 'nameExists' } });

    expect(outcomes).toEqual(['create nameExists']);
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'newCharacter' });
  });

  it('deletes a character', () => {
    rig.deliver({ tag: 'characters', payload: { characters: [saibot, ida] } });

    rig.controller.deleteCharacter('ida');
    expect(lastSentEnvelope(rig)).toEqual({ tag: 'deleteCharacter', payload: { characterId: 'ida' } });

    rig.deliver({ tag: 'characters', payload: { characters: [saibot] } });
    rig.deliver({ tag: 'characterResult', payload: { result: 'ok' } });
    expect(outcomes).toEqual(['delete ok']);
    expect(rig.controller.characters).toEqual([saibot]);
  });
});

describe('the render surface during a join', () => {
  function joined(): { rig: Rig; calls: string[] } {
    const calls: string[] = [];
    const rig = makeRig({
      renderSurface: {
        ...noopRenderSurface,
        enterSpace: (world) => calls.push(`enterSpace:${world.spaceId}`),
        setClock: (worldSeconds) => calls.push(`setClock:${worldSeconds}`),
        addSector: (sector, outdoorDoorIds = []) => calls.push(['addSector', sector.name, ...outdoorDoorIds].join(':')),
        removeSector: (name) => calls.push(`removeSector:${name}`),
        placeEntity: (placed) => calls.push(`placeEntity:${placed.id}`),
      },
    });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    return { rig, calls };
  }

  /**
   * The outgoing space is held on screen until the player is placed, so the sectors have to be
   * up before the player is: placing first would reveal the new space with no ground in it.
   */
  it('holds the sectors until the player is placed, then draws them ahead of the player', () => {
    const { rig, calls } = joined();

    rig.deliver(enterSpaceFrame('outdoors', 14_515_243_200));
    rig.deliver(sectorFrame(outdoorSector('South', { x: 0, z: 0 })));
    rig.deliver(sectorFrame(outdoorSector('North', { x: 0, z: -20 })));
    expect(calls).toEqual(['enterSpace:outdoors', 'setClock:14515243200']);

    rig.deliver(entityFrame());

    expect(calls.slice(2)).toEqual(['addSector:South', 'addSector:North', 'placeEntity:self']);
    expect(rig.controller.world?.predictedSector).toBe('South');
  });

  it('draws a neighboring sector that arrives after the player, and leaves a distant one held', () => {
    const { rig, calls } = joined();
    rig.deliver(enterSpaceFrame());
    rig.deliver(sectorFrame(outdoorSector('South', { x: 0, z: 0 })));
    rig.deliver(entityFrame());
    calls.length = 0;

    rig.deliver(sectorFrame(outdoorSector('Far', { x: 0, z: -40 })));
    rig.deliver(sectorFrame(outdoorSector('North', { x: 0, z: -20 })));

    expect(calls).toEqual(['addSector:North']);
    expect(rig.controller.world?.collision.sectors).toHaveLength(3);
  });

  it('hands the scene the doors of a room that its frame says open to the outdoors', () => {
    const { rig, calls } = joined();
    rig.deliver(enterSpaceFrame('Hall'));
    rig.deliver(sectorFrame(interiorSector('Hall', makeDoor('exit', { x: 5, z: 9 }, { sector: 'Town', door: 'inside' })), ['exit']));
    rig.deliver(entityFrame({ x: 5, z: 5 }));

    expect(calls.slice(2)).toEqual(['addSector:Hall:exit', 'placeEntity:self']);
  });
});

describe('version gate is strict equality', () => {
  it.each([
    [SOMNIO_PROTOCOL_CONSTANTS.helloVersion + 1, 'clientOutdated'],
    [SOMNIO_PROTOCOL_CONSTANTS.helloVersion - 1, 'serverOutdated'],
  ])('rejects protocol version %i as %s', (version, skew) => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();

    rig.deliver(hello(version));

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'updateRequired', skew });
  });

  it('accepts the matching version', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    expect(rig.controller.connectionState).toBe('awaitingLoginResult');
  });
});

describe('tick gating lifecycle', () => {
  /**
   * The failure to guard against is a tick that keeps running past
   * teardown, so both halves are asserted: `enterSpace` opens the gate, and teardown closes it.
   *
   * `connectionState` *is* the gate — `AppShell.onFrame` reads exactly this before calling
   * `runTick`, and the app shell owns the single `requestAnimationFrame` loop that drives the tick
   * and the draw from one timestamp. Asserting a separate flag instead would report a safety
   * property nothing in production consults.
   */
  it('opens on enterSpace and closes on teardown', () => {
    const rig = makeRig();
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    // Not yet ticking, and distinguishable from the closed state below: the join is still in flight.
    expect(rig.controller.connectionState).toBe('awaitingEnterSpace');

    rig.deliver(enterSpaceFrame());
    expect(rig.controller.connectionState).toBe('attached');

    rig.socket().deliverClose();
    expect(rig.controller.connectionState).toBe('disconnected');
  });
});

describe('session-token request gating', () => {
  /**
   * The invariant that spares a `helloVersion` bump: the field is omitted entirely unless the user
   * opted in, so a server never volunteers a tag the client did not ask for.
   */
  it('omits requestSessionToken when the user did not opt in', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());

    const login = lastSentEnvelope(rig);
    expect(login.tag).toBe('login');
    expect('requestSessionToken' in login.payload).toBe(false);
  });

  it('sets requestSessionToken when the user opted in', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
    rig.socket().open();
    rig.deliver(hello());

    const login = lastSentEnvelope(rig);
    expect(login.payload.requestSessionToken).toBe(true);
  });

  it('stores an issued token and redeems it on the next connect', () => {
    const storage = new MemoryStorage();
    const first = makeRig({ storage });
    first.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: true },
    });
    first.socket().open();
    first.deliver(hello());
    first.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    first.deliver({ tag: 'sessionToken', payload: { token: 'tok-abc', expiresInSeconds: 2_592_000 } });

    const resumed = makeRig({ storage });
    resumed.controller.connect({ kind: 'resume' });
    resumed.socket().open();
    resumed.deliver(hello());

    const frame = lastSentEnvelope(resumed);
    expect(frame.tag).toBe('redeemSession');
    expect(frame.payload.token).toBe('tok-abc');
  });

  /** NPCs speak to the player in the language the server is told, and it is told on every way in. */
  it("names the page's language on a login and on a resume, and English when it was given none", () => {
    const storage = new MemoryStorage();
    const login = makeRig({ storage, locale: 'de' });
    login.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
    login.socket().open();
    login.deliver(hello());
    expect(lastSentEnvelope(login)).toMatchObject({ tag: 'login', payload: { locale: 'de' } });
    login.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    login.deliver({ tag: 'sessionToken', payload: { token: 'tok-abc', expiresInSeconds: 2_592_000 } });

    const resumed = makeRig({ storage, locale: 'de' });
    resumed.controller.connect({ kind: 'resume' });
    resumed.socket().open();
    resumed.deliver(hello());
    expect(lastSentEnvelope(resumed)).toMatchObject({ tag: 'redeemSession', payload: { token: 'tok-abc', locale: 'de' } });

    const unset = makeRig();
    unset.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    unset.socket().open();
    unset.deliver(hello());
    expect(lastSentEnvelope(unset).payload.locale).toBe('en');
  });
});

describe('token failure and revocation', () => {
  /**
   * A rolled-back pre-token server cannot be distinguished from a token-capable one, so any
   * failure during redemption has to mean "token unusable" and degrade to the password form.
   */
  it('discards the token and falls back to the login form on a rejected redeem', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'stale', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    // Resumed with no credentials, which is the only path that redeems a token.
    expect(rig.controller.resumeStoredSession()).toBe(true);
    rig.socket().open();
    rig.deliver(hello());
    expect(rig.sentTags().at(-1)).toBe('redeemSession');
    rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } });

    expect(storage.getItem('somnio.sessionToken')).toBeNull();
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    // "Bad credentials." would tell a returning player their password is wrong when they never
    // typed one; the client knows this was a resume even though the server does not say so.
    expect(rig.controller.sessionStatus).toEqual({ kind: 'sessionExpired' });
  });

  /**
   * Typing credentials claims the machine for that account, so the stored token goes even when
   * "Remember password" is ticked and even when the password turns out to be wrong.
   *
   * The store cannot tell whose token it holds, so "keep it, the password rejection says nothing
   * about the token" is only safe when the token belongs to the same person. On a shared browser it
   * does not: tick the box, mistype, reload, and the previous user's token is redeemed. Clearing
   * costs a returning player one retyped password after a typo; keeping costs an account takeover.
   */
  it('clears the stored token when a password login is rejected, even with rememberMe', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'keep', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'wrong', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } });

    expect(storage.getItem('somnio.sessionToken')).toBeNull();
    // And the message is the password one, not the session one: this was never a resume.
    expect(rig.controller.sessionStatus).toEqual({ kind: 'badCredentials' });
  });

  /**
   * The same clear on the success path, which is what stops a failed server-side issuance from
   * leaving the *previous* user's token in place: `LoginHandler.issueToken` logs and swallows its
   * errors, so a successful login can legitimately produce no `sessionToken` frame at all.
   */
  it('clears the stored token on an explicit login that is never replaced', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'foreign', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'correct-horse', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });

    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });

  /**
   * The precedence that keeps a shared browser from signing the second user into the first user's
   * account: typed credentials are what reach the wire, and the foreign token is discarded rather
   * than left to hijack the next login too.
   */
  it('prefers typed credentials over a stored token and clears the store', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'alice', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'bobpass', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());

    const frame = lastSentEnvelope(rig);
    expect(frame.tag).toBe('login');
    expect(frame.payload.email).toBe('bob@example.com');
    // `rememberMe: false` also has to remove a credential a previous session left behind.
    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });

  /** An unsolicited token is not persisted, so declining "Remember password" cannot be overridden. */
  it('ignores a sessionToken frame the client did not request', () => {
    const storage = new MemoryStorage();
    const rig = makeRig({ storage });
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'sessionToken', payload: { token: 'unasked', expiresInSeconds: 60 } });

    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });

  /**
   * Logout has to leave no working credential behind. Storage is cleared even if the revoke
   * never lands, because a UI claiming a dead session is the fail-open direction.
   */
  it('sends revokeSession on logOut and clears storage regardless', () => {
    const storage = new MemoryStorage();
    const rig = makeRig({ storage });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 100 } });

    rig.controller.logOut();

    expect(rig.sentTags()).toContain('revokeSession');
    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });

  describe('leaving the game', () => {
    const TOKEN = 'somnio.sessionToken';
    const ida = { id: 'ida', name: 'Ida', people: 'umbrae', level: 1, outfit: [], place: { spaceId: 'EdariaInn', x: 3, z: 4 } };

    /** A remembered login playing in the world, with a line heard. */
    function inWorld() {
      const storage = new MemoryStorage();
      const rig = makeRig({ storage });
      rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
      rig.socket().open();
      rig.deliver(hello());
      rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 100 } });
      rig.deliver({ tag: 'otherSessions', payload: { count: 1 } });
      rig.deliver(enterSpaceFrame());
      rig.deliver(entityFrame({ name: 'Alice' }));
      rig.controller.appendChat({ kind: 'connectionLost' });
      rig.socket().sent.length = 0;
      return { rig, storage };
    }

    it('goes back to Your Dreamers on the same connection, still remembered, and plays another from there', () => {
      const { rig, storage } = inWorld();
      rig.controller.leaveGame();

      expect(rig.sentTags()).toEqual(['leaveGame']);
      expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
      expect(rig.controller.characters).toBeUndefined();
      expect(rig.controller.awaitingCharacterAnswer).toBe(true);
      expect(rig.controller.inWorld).toBe(false);
      expect(rig.controller.entities.size).toBe(0);
      expect(rig.controller.chatHistory).toEqual([]);
      expect(rig.controller.selfDisplayName).toBe('');

      rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
      expect(rig.controller.characters).toEqual([ida]);
      expect(rig.controller.awaitingCharacterAnswer).toBe(false);
      expect(storage.getItem(TOKEN)).not.toBeNull();

      rig.controller.selectCharacter('ida');
      rig.deliver(enterSpaceFrame());
      rig.deliver(entityFrame({ name: 'Ida' }));
      expect(rig.controller.selfDisplayName).toBe('Ida');
      expect(rig.controller.presentedOverlay).toBeUndefined();
      expect(rig.controller.otherSessionCount).toBe(1);
      expect(rig.controller.offersLogOutOtherBrowsers).toBe(true);
    });

    /** A door taken and a line said as the player left cross the request on the wire. */
    it('lets nothing of the world left behind back in before the list, but keeps a token replaced meanwhile and hears the other browsers logged out', () => {
      const { rig } = inWorld();
      rig.controller.leaveGame();
      rig.deliver(enterSpaceFrame('EdariaInn'));
      rig.deliver(entityFrame());
      rig.deliver({ tag: 'leave', payload: { entityId: 'self', leftGame: true } });
      rig.deliver({ tag: 'sessionToken', payload: { token: 'fresh', expiresInSeconds: 60 } });
      rig.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: true, count: 1 } });

      expect(rig.controller.otherSessionCount).toBe(0);
      expect(rig.controller.connectionState).toBe('awaitingEnterSpace');
      expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
      expect(rig.controller.entities.size).toBe(0);
      expect(rig.controller.sessionStore.load()?.token).toBe('fresh');
    });

    it('ends the login as ever when the player logs out before the list arrives', () => {
      const { rig, storage } = inWorld();
      rig.controller.leaveGame();
      rig.controller.logOut();
      expect(rig.sentTags()).toEqual(['leaveGame', 'revokeSession']);
      expect(storage.getItem(TOKEN)).toBeNull();
      expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
      expect(rig.controller.awaitingCharacterAnswer).toBe(false);
    });

    it('asks for the list from a resume the player leaves before it joined', () => {
      const storage = new MemoryStorage();
      storage.setItem(TOKEN, JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
      const rig = makeRig({ storage });
      rig.controller.connect({ kind: 'resume' });
      rig.socket().open();
      rig.deliver(hello());
      rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      rig.controller.leaveGame();
      rig.deliver({ tag: 'otherSessions', payload: { count: 2 } });
      rig.deliver(enterSpaceFrame());
      rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
      expect(lastSentEnvelope(rig)).toEqual({ tag: 'leaveGame', payload: {} });
      expect(rig.controller.otherSessionCount).toBe(2);
      expect(rig.controller.connectionState).toBe('awaitingEnterSpace');
      expect(rig.controller.characters).toEqual([ida]);
      expect(storage.getItem(TOKEN)).not.toBeNull();
    });

    /** A resume that joins no one is sent its list unasked, which crosses the request on the wire. */
    it.each([{ kind: 'newCharacter' }, { kind: 'deleteCharacter', character: ida }] as const)(
      'leaves $kind opened since standing over a second list, and closes it for the answer to a request',
      (over) => {
        const { rig } = inWorld();
        rig.controller.leaveGame();
        rig.deliver({ tag: 'characters', payload: { characters: [] } });
        rig.controller.presentedOverlay = over;
        rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
        expect([rig.controller.presentedOverlay, rig.controller.characters]).toEqual([over, [ida]]);

        rig.controller.createCharacter('Ada', 'vigils');
        rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
        expect(rig.controller.presentedOverlay).toEqual({ kind: 'characters' });
      },
    );

    describe('and what is kept of a dreamer, their chat and a line typed and not sent', () => {
      const LOST = { kind: 'connectionLost' } as const;

      function played() {
        const { rig } = inWorld();
        const forgotten = vi.fn();
        rig.controller.onDreamerForgotten = forgotten;
        return { rig, forgotten, lost: () => rig.controller.chatHistory.filter(({ kind }) => kind === LOST.kind).length };
      }

      /** Drops the connection and joins `selfId` on the next one. */
      function comeBack({ rig }: ReturnType<typeof played>, intent: AuthIntent, selfId: string): void {
        rig.socket().deliverClose();
        rig.controller.connect(intent);
        rig.socket().open();
        rig.deliver(hello());
        rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
        if (intent.kind === 'login') rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
        rig.deliver({ tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId, people: 'vigils', worldSeconds: 0, placementRevision: 0 } });
      }

      it.each<[string, AuthIntent]>([
        ['a resume', { kind: 'resume' }],
        ['a login', { kind: 'login', credentials: { email: 'b@example.com', password: 'c', rememberMe: false } }],
      ])('keeps it as %s after a dropped connection joins the same dreamer, and forgets it as another joins', (_label, intent) => {
        const p = played();
        comeBack(p, intent, 'self');
        expect(p.forgotten).not.toHaveBeenCalled();
        expect(p.lost()).toBeGreaterThan(0);

        comeBack(p, intent, 'other');
        expect(p.forgotten).toHaveBeenCalledOnce();
        expect(p.lost()).toBe(0);
      });

      it('keeps what was said on the card for whoever is played next', () => {
        const { rig, lost } = played();
        rig.controller.leaveGame();
        rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
        rig.controller.appendChat(LOST);
        rig.deliver(enterSpaceFrame());
        expect(lost()).toBe(1);
      });

      it('keeps what a login after a dropped connection says of itself, whoever it plays', () => {
        const { rig, lost } = played();
        rig.socket().deliverClose();
        rig.controller.connect({ kind: 'login', credentials: { email: 'b@example.com', password: 'c', rememberMe: true } });
        rig.socket().open();
        rig.deliver(hello());
        rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
        vi.spyOn(rig.controller.sessionStore, 'save').mockReturnValue(false);
        rig.deliver({ tag: 'sessionToken', payload: { token: 'new', expiresInSeconds: 100 } });
        rig.deliver({ tag: 'characters', payload: { characters: [ida] } });
        expect(lost()).toBeGreaterThan(0);
        rig.deliver({ tag: 'enterSpace', payload: { spaceId: 'outdoors', selfId: 'other', people: 'vigils', worldSeconds: 0, placementRevision: 0 } });
        expect(rig.controller.chatHistory).toEqual([{ kind: 'credentialSaveFailed' }]);
      });

      it('keeps it through a door', () => {
        const { rig, forgotten, lost } = played();
        rig.deliver(enterSpaceFrame('EdariaInn'));
        expect([forgotten.mock.calls.length, lost()]).toEqual([0, 1]);
      });

      it.each([
        ['leaves the game', (controller: ConnectionController) => controller.leaveGame()],
        ['logs out', (controller: ConnectionController) => controller.logOut()],
      ])('forgets it at once as the player %s', (_label, leave) => {
        const { rig, forgotten, lost } = played();
        leave(rig.controller);
        expect([forgotten.mock.calls.length, lost()]).toEqual([1, 0]);
      });
    });
  });

  it('sends revokeOtherSessions on logOutOtherBrowsers while attached', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.controller.logOutOtherBrowsers();
    expect(rig.sentTags()).not.toContain('revokeOtherSessions');

    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.controller.logOutOtherBrowsers();
    expect(lastSentEnvelope(rig)).toEqual({ tag: 'revokeOtherSessions', payload: {} });
  });

  /** This browser's token is replaced rather than ended, so unlike after `sessionRevoked` it stays remembered and in the world. */
  it('reports otherSessionsRevoked in chat and keeps the session under its replaced token', () => {
    const storage = new MemoryStorage();
    const rig = makeRig({ storage });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame());
    rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 100 } });
    const lines = rig.controller.chatHistory.length;

    rig.deliver({ tag: 'sessionToken', payload: { token: 'fresh', expiresInSeconds: 100 } });
    rig.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: true, count: 2 } });

    expect(rig.controller.chatHistory.slice(lines)).toEqual([{ kind: 'loggedOutOtherBrowsers', count: 2 }]);
    expect(rig.controller.sessionStore.load()?.token).toBe('fresh');
    expect(rig.controller.presentedOverlay).toBeUndefined();
    expect(rig.controller.inWorld).toBe(true);
  });

  /** A resume carries no credentials, so only the token it holds lets this browser keep the one Log Out Other Browsers replaces it with. */
  it('saves the token that replaces a resumed session over the one it held', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.connect({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame());

    rig.deliver({ tag: 'sessionToken', payload: { token: 'fresh', expiresInSeconds: 60 } });
    rig.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: true, count: 0 } });

    expect(rig.controller.sessionStore.load()?.token).toBe('fresh');
    expect(rig.controller.inWorld).toBe(true);
  });

  /** Another tab may log another account in with "Remember password" while this one plays. */
  it.each([
    ['a replacement token arrives', true, (rig: Rig) => rig.deliver({ tag: 'sessionToken', payload: { token: 'fresh', expiresInSeconds: 60 } })],
    ['the player logs out', true, (rig: Rig) => rig.controller.logOut()],
    ['the server revokes this session', true, (rig: Rig) => rig.deliver({ tag: 'sessionRevoked', payload: { revoked: true } })],
    ['the resumed token is rejected', false, (rig: Rig) => rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } })],
  ] as const)("leaves another tab's stored token in place when %s", (_, attach, act) => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.connect({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    if (attach) {
      rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      rig.deliver(enterSpaceFrame());
    }
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'other-account', expiresAt: Date.now() + 60_000 }));

    act(rig);

    expect(rig.controller.sessionStore.load()?.token).toBe('other-account');
  });

  it('revokes the token this session holds on Log Out, not one another tab stored', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.connect({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'other-account', expiresAt: Date.now() + 60_000 }));

    rig.controller.logOut();

    expect(lastSentEnvelope(rig)).toEqual({ tag: 'revokeSession', payload: { token: 'tok' } });
  });

  /** Nothing can add to the count while attached, so only a revoke or the end of the session changes it. */
  it('keeps the count of other sessions through a door and drops it with the session', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver({ tag: 'otherSessions', payload: { count: 2 } });
    rig.deliver(enterSpaceFrame('EdariaInn'));
    expect(rig.controller.otherSessionCount).toBe(2);

    rig.socket().deliverClose();
    expect(rig.controller.otherSessionCount).toBe(0);
  });

  it('keeps the count when the revoke fails', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver({ tag: 'otherSessions', payload: { count: 2 } });
    rig.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: false, count: 0 } });
    expect(rig.controller.otherSessionCount).toBe(2);
  });

  it('reports a failed otherSessionsRevoked as its own chat line', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver({ tag: 'otherSessionsRevoked', payload: { revoked: false, count: 0 } });
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'logOutOtherBrowsersFailed' });
  });

  it('drops a locally expired token rather than presenting it', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'old', expiresAt: Date.now() - 1000 }));
    expect(new SessionStore(storage).load()).toBeUndefined();
    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });

  it('treats corrupt storage as no session', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', 'not json');
    expect(new SessionStore(storage).load()).toBeUndefined();
  });
});

/**
 * A throwing store must not escape into the client.
 *
 * There is nothing to catch it anywhere downstream: the raw `onmessage` in `transport/socket.ts`
 * has no `try`, `handleText`'s covers only the decode, and there is no `window.onerror` or
 * `unhandledrejection` handler in `packages/web/src` or `index.html`. So each of these three writes reaches
 * the player as a different failure — a console-only exception, a dead Log In button, or a blank
 * page — with no assertion failing anywhere.
 */
describe('a storage backend that rejects writes', () => {
  it('reports a failed token save as a chat line rather than throwing out of dispatch', () => {
    const rig = makeRig({ storage: new WriteRejectingStorage() });
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });

    expect(() => rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 60 } })).not.toThrow();
    // The `credentialSaveFailed` line: "Remember password" was
    // ticked and nothing was remembered, which the player would otherwise learn on their next visit.
    expect(rig.controller.chatHistory.map((line) => line.kind)).toContain('credentialSaveFailed');
    // The session itself is unaffected — a save failure is a report, not a teardown.
    expect(rig.controller.connectionState).toBe('awaitingEnterSpace');
  });

  it('says nothing when the save was never asked for', () => {
    // `rememberMe` unticked means no `save` call at all, so a store that would have refused one
    // must not produce a line about a credential the player did not ask to keep.
    const rig = makeRig({ storage: new WriteRejectingStorage() });
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 60 } });

    expect(rig.controller.chatHistory.map((line) => line.kind)).not.toContain('credentialSaveFailed');
  });

  it('still opens the socket when the login-submit clear throws', () => {
    // `connect` clears the store *synchronously* before starting the transport, so an escaping
    // throw here aborts before the socket opens and the Log In button silently does nothing.
    const rig = makeRig({ storage: new WriteRejectingStorage() });

    expect(() =>
      rig.controller.connect({
        kind: 'login',
        credentials: { email: 'a@example.com', password: 'b', rememberMe: true },
      }),
    ).not.toThrow();
    expect(rig.controller.connectionState).toBe('awaitingHello');
    expect(rig.sentTags()).toEqual([]);
    rig.socket().open();
    rig.deliver(hello());
    expect(rig.sentTags()).toEqual(['login']);
  });

  it('reads an unreadable store as no session', () => {
    // The constructor's `try` covers the property access only; an engine may answer it and then
    // reject `getItem`. `resumeStoredSession` runs at module top level, where a throw is a blank page.
    const store = new SessionStore({
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {},
      removeItem: () => {},
    });

    expect(store.load()).toBeUndefined();
  });

  it('reports whether a save landed', () => {
    // The no-store case (a sandboxed iframe, site data blocked) reports `false` through the same
    // return and is not reachable from here: passing `undefined` takes the constructor's default
    // argument, which is happy-dom's working `localStorage`.
    expect(new SessionStore(new MemoryStorage()).save('tok', 60)).toBe(true);
    expect(new SessionStore(new WriteRejectingStorage()).save('tok', 60)).toBe(false);
  });
});

describe('duplicate-login race on refresh', () => {
  /**
   * A refresh can open the resumed socket before the previous one has unregistered, so login
   * legitimately answers `alreadyLoggedIn` for a moment. The bounded retry rides that out
   * instead of surfacing the error to a user who did nothing wrong.
   */
  it('retries a token resume on alreadyLoggedIn rather than surfacing it', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    let resumes = 0;
    rig.controller.scheduleResume = () => {
      resumes += 1;
    };

    rig.controller.connect({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'alreadyLoggedIn' } });

    expect(resumes).toBe(1);
    // The race itself must not surface as "Already logged in." — that would be wrong, since the
    // player is not. A "Reconnecting..." line is shown instead so a slow unwind is not a dead screen.
    expect(rig.controller.sessionStatus).toEqual({ kind: 'reconnecting' });
    expect(storage.getItem('somnio.sessionToken')).not.toBeNull();
  });

  /**
   * Driven with a **positive** budget and a real reconnect per retry, which is the only shape that
   * catches a counter reset on re-entry: with `maxResumeRetries: 0` the comparison fails on the first
   * response and the counter never has to advance, so an implementation that zeroes it every attempt
   * passes while looping forever in production.
   */
  it('gives up after the retry budget and surfaces alreadyLoggedIn', () => {
    const storage = new MemoryStorage();
    const { factory, latest } = fakeSocketFactory();
    const budget = 2;
    const controller = new ConnectionController({
      transport: new GameplayTransport(factory),
      sessionStore: new SessionStore(storage),
      resolveURL: () => 'ws://test/ws',
      maxResumeRetries: budget,
    });
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));

    let resumes = 0;
    const alreadyLoggedIn = (): void => {
      latest().open();
      latest().deliverText(encodeSomnioMessage(hello()));
      latest().deliverText(encodeSomnioMessage({ tag: 'loginResult', payload: { result: 'alreadyLoggedIn' } }));
    };
    controller.scheduleResume = () => {
      resumes += 1;
      controller.connect({ kind: 'resume' });
      alreadyLoggedIn();
    };

    controller.resumeStoredSession();
    alreadyLoggedIn();

    // Exactly `budget` retries, then the give-up path — not an unbounded reconnect loop.
    expect(resumes).toBe(budget);
    expect(controller.sessionStatus).toEqual({ kind: 'alreadyLoggedIn' });
    expect(controller.presentedOverlay).toEqual({ kind: 'login' });
  });

  it('resumes once what the player will see where they last stood is here, saved beside a session remembered', () => {
    const storage = new MemoryStorage();
    const first = makeRig({ storage });
    first.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: true } });
    first.socket().open();
    first.deliver(hello());
    first.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    first.deliver(enterSpaceFrame());
    first.deliver(entityFrame());
    first.controller.rememberDreamer();
    expect(first.controller.sessionStore.dreamer()).toBeUndefined();
    first.deliver({ tag: 'sessionToken', payload: { token: 'kept', expiresInSeconds: 3600 } });
    first.controller.rememberDreamer();
    const { x, z } = first.controller.entities.get('self')!.position;

    const prepared = { here: false };
    const asked: unknown[] = [];
    const surface = { ...noopRenderSurface, joinPrepared: () => prepared.here, prepareJoin: (...place: unknown[]) => void asked.push(place) };
    const next = makeRig({ storage, renderSurface: surface });
    expect(next.controller.resumeStoredSession()).toBe(true);
    expect(asked).toEqual([[{ people: 'vigils', outfit: [], place: { spaceId: 'outdoors', x, z } }, true]]);
    expect([next.controller.connectionState, next.controller.awaitingModels]).toEqual(['disconnected', true]);
    prepared.here = true;
    next.controller.settleJoin();
    expect([next.controller.connectionState, next.controller.awaitingModels]).toEqual(['awaitingHello', false]);

    const left = makeRig({ storage, renderSurface: { ...surface, joinPrepared: () => false } });
    left.controller.resumeStoredSession();
    left.controller.leaveGame();
    expect([left.controller.sessionStore.load(), left.controller.sessionStore.dreamer()]).toEqual([undefined, undefined]);
  });

  it.each([
    ['no JSON', '{"people":'],
    ['null', 'null'],
    ['one with no place', JSON.stringify({ people: 'vigils', outfit: [] })],
    ['one at no point', JSON.stringify({ people: 'vigils', outfit: [], place: { spaceId: 'outdoors', x: 'here', z: 1 } })],
  ])('resumes at once with %s stored for the dreamer, as with none', (_, stored) => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'kept', expiresAt: Date.now() + 60_000 }));
    const dreamer = { people: 'vigils', outfit: [], place: { spaceId: 'outdoors', x: 1, z: 1 } };
    storage.setItem('somnio.sessionDreamer', JSON.stringify(dreamer));
    expect(new SessionStore(storage).dreamer()).toEqual(dreamer);

    storage.setItem('somnio.sessionDreamer', stored);
    const asked: unknown[] = [];
    const { controller } = makeRig({ storage, renderSurface: { ...noopRenderSurface, prepareJoin: (...place: unknown[]) => void asked.push(place) } });
    expect(controller.resumeStoredSession()).toBe(true);
    expect([asked, controller.connectionState]).toEqual([[[undefined, true]], 'awaitingHello']);
  });

  /**
   * The account-takeover shape the *unconditional* store clear does not reach on its own, because
   * the clear sits below `connect`'s state guard.
   *
   * The retry announces itself by setting `sessionStatus`, which repaints the DOM and reveals the login card
   * over the resuming session; a second user types their own credentials into it. By then
   * `scheduleResume` has re-entered `connect`, so the state is no longer `disconnected` — and a
   * guard that returns there discards the credentials *and* skips the clear, leaving the first
   * user's token to redeem. Typing takes longer than the 250 ms retry delay, so this is the ordinary
   * ordering rather than a narrow race.
   */
  it('lets an explicit login override a resume already in flight', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'foreign', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });

    rig.controller.resumeStoredSession();
    rig.socket().open();
    expect(rig.controller.connectionState).not.toBe('disconnected');

    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'hunter2', rememberMe: true },
    });

    // The foreign token is gone and the typed credentials are what reach the wire.
    expect(storage.getItem('somnio.sessionToken')).toBeNull();
    rig.socket().open();
    rig.deliver(hello());
    expect(rig.sentTags()).toContain('login');
    expect(rig.sentTags()).not.toContain('redeemSession');
  });

  /** The credential-free half stays a no-op, so the retry cannot stack connections on itself. */
  it('ignores a credential-free connect while one is already in flight', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false },
    });
    const socketBefore = rig.socket();

    rig.controller.connect({ kind: 'resume' });

    expect(rig.socket()).toBe(socketBefore);
    expect(rig.controller.connectionState).toBe('awaitingHello');
  });

  /** Registration re-enters `connect` with credentials, so the form it just queued must survive. */
  it('keeps a queued registration when it supersedes a connection in flight', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'resume' });
    rig.socket().open();

    rig.controller.register({
      email: 'new@example.com',
      password: 'hunter2',
      passwordRepeat: 'hunter2',
    });
    rig.socket().open();
    rig.deliver(hello());

    expect(rig.sentTags()).toContain('register');
  });

  /**
   * A login must never inherit a registration form it did not queue.
   *
   * `sendAuth` reads `pendingRegistration` before both other credentials, and canceling the
   * registration overlay returns to the login card without ending the socket — so a form left
   * behind by an abandoned Sign Up is still live when the next login is typed. On a shared browser
   * that form carries the previous person's email and password, so the wire would carry an
   * account-creation request the current user never made while leaving them unauthenticated.
   */
  it('sends the typed login rather than an abandoned registration form', () => {
    const rig = makeRig();
    rig.controller.register({
      email: 'abandoned@example.com',
      password: 'hunter2',
      passwordRepeat: 'hunter2',
    });
    rig.socket().open();
    // The overlay is canceled, which returns to the login card but leaves the socket open — so the
    // state guard below is closed when the credentials arrive.
    expect(rig.controller.connectionState).not.toBe('disconnected');

    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'correct-horse', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());

    expect(rig.sentTags()).toContain('login');
    expect(rig.sentTags()).not.toContain('register');
    const login = rig
      .socket()
      .sent.map((frame) => JSON.parse(frame) as SomnioMessage)
      .at(-1);
    if (login?.tag !== 'login') throw new Error('expected a login frame');
    expect(login.payload.email).toBe('bob@example.com');
  });

  /**
   * The teardown clear, which the register-result path cannot pin: `handleRegisterResult` clears the
   * form itself before calling `teardown`, so that route passes with the teardown clear deleted.
   * Driving a terminal transport event instead reaches the clear directly.
   */
  it('drops a queued registration when the connection fails before the result arrives', () => {
    const rig = makeRig();
    rig.controller.register({
      email: 'interrupted@example.com',
      password: 'hunter2',
      passwordRepeat: 'hunter2',
    });
    rig.socket().open();
    rig.socket().deliverClose();

    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'correct-horse', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());

    expect(rig.sentTags()).toContain('login');
    expect(rig.sentTags()).not.toContain('register');
  });
});

describe('a throttled login', () => {
  /** "Bad credentials." here would tell a player with the right password that it is wrong. */
  it('reports the wait rather than bad credentials and returns to the login overlay', () => {
    const rig = makeRig();
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'right', rememberMe: false },
    });
    // Cleared so the assertion below sees the handler present the overlay, not the initial one.
    rig.controller.presentedOverlay = undefined;
    rig.socket().open();
    rig.deliver(hello());

    rig.deliver({ tag: 'loginResult', payload: { result: 'throttled' } });

    expect(rig.controller.sessionStatus).toEqual({ kind: 'throttled' });
    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
  });
});

describe('inbound direction check', () => {
  it('treats a client-only tag arriving inbound as a hard error', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());

    rig.deliver({ tag: 'clientSay', payload: { text: 'echo', kind: 'say' } });

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.sessionStatus).toEqual({ kind: 'errorCode', code: 'client_only_tag' });
  });
});

describe('leave removes a departed peer', () => {
  function withPeer(): Rig {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(peer());
    return rig;
  }

  /** Dropping `leave` leaves peers rendered forever — an easy tag to miss. */
  it('removes the entity and the roster row', () => {
    const rig = withPeer();
    expect(rig.controller.players).toEqual(['Peer']);

    rig.deliver({ tag: 'leave', payload: { entityId: 'peer', leftGame: true } });

    expect(rig.controller.entities.has('peer')).toBe(false);
    expect(rig.controller.players).toEqual([]);
  });

  /** A peer that walks out of view or through a door is still in the game, so only a disconnect is announced. */
  it.each([
    [true, [{ kind: 'left', playerName: 'Peer' }]],
    [false, []],
  ] as const)('with leftGame %s adds %j to the scrollback', (leftGame, lines) => {
    const rig = withPeer();
    const before = rig.controller.chatHistory.length;

    rig.deliver({ tag: 'leave', payload: { entityId: 'peer', leftGame } });

    expect(rig.controller.entities.has('peer')).toBe(false);
    expect(rig.controller.chatHistory.slice(before)).toEqual(lines);
  });

  it.each(['npc', 'monster'] as const)('announces nothing when a %s leaves', (kind) => {
    const rig = withPeer();
    rig.deliver(entityFrame({ id: `${kind}:1`, kind, name: 'Libus' }));
    const before = rig.controller.chatHistory.length;

    rig.deliver({ tag: 'leave', payload: { entityId: `${kind}:1`, leftGame: true } });

    expect(rig.controller.entities.has(`${kind}:1`)).toBe(false);
    expect(rig.controller.chatHistory.slice(before)).toEqual([]);
  });
});

describe('the loading cover', () => {
  /** A player placed in a space, over a surface that says what of it is drawn as `drawn` does. */
  function placed(drawn: { body: boolean; surroundings: boolean; obstacleUnseen: boolean }): Rig {
    const rig = makeRig({
      renderSurface: {
        ...noopRenderSurface,
        ownBodyDressed: () => drawn.body,
        surroundingsDrawn: () => drawn.surroundings,
        unseenObstacleNear: () => drawn.obstacleUnseen,
      },
    });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame());
    return rig;
  }

  it.each([
    { body: false, surroundings: true },
    { body: true, surroundings: false },
  ])('stands over an entry until the body and what stands round it are drawn, from %j', (missing) => {
    const drawn = { ...missing, obstacleUnseen: false };
    const { controller } = placed(drawn);
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(true);
    // A fight does not show a place still bare.
    controller.settleLoadingCover(true);
    expect(controller.loadingCovered).toBe(true);

    Object.assign(drawn, { body: true, surroundings: true });
    controller.settleLoadingCover(false);
    // A piece put on, or a model still to come further off, raises it no more.
    Object.assign(drawn, { body: false, surroundings: false });
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(false);
  });

  it('rises over a player walking up to an obstacle still to come, out of a fight alone, until what stands round them is drawn', () => {
    const drawn = { body: true, surroundings: true, obstacleUnseen: false };
    const { controller } = placed(drawn);
    controller.settleLoadingCover(false);

    Object.assign(drawn, { surroundings: false, obstacleUnseen: true });
    controller.settleLoadingCover(true);
    expect(controller.loadingCovered).toBe(false);
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(true);

    drawn.obstacleUnseen = false;
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(true);
    drawn.surroundings = true;
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(false);
  });

  it('goes down as a fight begins behind it where it rose over a player on foot, and rises again after the fight', () => {
    const drawn = { body: true, surroundings: true, obstacleUnseen: false };
    const { controller } = placed(drawn);
    controller.settleLoadingCover(false);
    Object.assign(drawn, { surroundings: false, obstacleUnseen: true });
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(true);

    controller.settleLoadingCover(true);
    expect(controller.loadingCovered).toBe(false);
    controller.settleLoadingCover(false);
    expect(controller.loadingCovered).toBe(true);
  });
});

describe('what a dreamer wears', () => {
  function joined(renderSurface: Partial<WorldRenderSurface> = {}): Rig {
    const rig = makeRig({ renderSurface: { ...noopRenderSurface, ...renderSurface } });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    return rig;
  }

  it('keeps the outfit a peer joined with, and draws it on them once it changes', () => {
    const drawn: unknown[] = [];
    const rig = joined({ updateOutfit: (entityId, worn) => drawn.push([entityId, worn]) });
    rig.deliver(peer({ outfit: outfit({ mainHand: 'sword' }) }));
    expect(rig.controller.entities.get('peer')?.outfit).toEqual(outfit({ mainHand: 'sword' }));

    const changed = [...outfit({ offHand: 'moonstone' }), { slot: 'chest' as const, baseId: 'tunic', tier: 3 }];
    rig.deliver({ tag: 'outfit', payload: { entityId: 'peer', outfit: changed } });

    expect(rig.controller.entities.get('peer')?.outfit).toEqual(changed);
    expect(drawn).toEqual([['peer', changed]]);
  });

  it("draws a dreamer in their people's body, and in the placeholder for a people this build does not know", () => {
    const rig = joined();
    rig.deliver(peer({ people: 'sopors' }));
    expect(rig.controller.entities.get('peer')).toMatchObject({ people: 'sopors', characterModelId: peopleBody(TEST_REGISTRY, 'sopors') });

    rig.deliver(peer({ people: 'somnia' }));
    expect(rig.controller.entities.get('peer')).toMatchObject({ people: undefined, characterModelId: '' });
  });

  it("dresses an NPC in a people's body as a dreamer of that people, and one in a model of its own as no people", () => {
    const drawn: unknown[] = [];
    const rig = joined({ placeEntity: (entity) => drawn.push([entity.id, entity.people, entity.outfit]) });
    const outfit: Outfit = [{ slot: 'chest', wearId: 'apron' }];
    const npc = (id: string, characterModelId: string): SomnioMessage => ({
      tag: 'entity',
      payload: { id, kind: 'npc', characterModelId, name: id, radius: 0.3, x: 10, z: 10, facing: 0, gait: 'walk', condition: 'hale', outfit },
    });
    rig.deliver(npc('npc:Bakery/baker', 'hero'));
    rig.deliver(npc('npc:Bakery/ghost', 'ghost'));
    expect(drawn).toEqual([
      ['npc:Bakery/baker', bodyPeople(TEST_REGISTRY, 'hero'), outfit],
      ['npc:Bakery/ghost', undefined, outfit],
    ]);
    expect(bodyPeople(TEST_REGISTRY, 'hero')).toBe('vigils');
  });
});

describe('how a dreamer stands', () => {
  function joined(renderSurface: Partial<WorldRenderSurface> = {}): Rig {
    const rig = makeRig({ renderSurface: { ...noopRenderSurface, ...renderSurface } });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    return rig;
  }

  it('keeps the posture a peer joined with, draws each change, and tells the owner what it was and is', () => {
    const drawn: unknown[] = [];
    const told: unknown[] = [];
    const rig = joined({ updatePosture: (entityId, posture) => drawn.push([entityId, posture]) });
    rig.controller.onPostureChanged = (entityId, previous, next) => told.push([entityId, previous, next]);
    const gameplay: string[] = [];
    rig.controller.onGameplayMessage = (message) => gameplay.push(message.tag);
    rig.deliver(peer({ posture: { pose: 'sitting', facing: 0 } }));
    expect(rig.controller.entities.get('peer')?.posture).toEqual({ pose: 'sitting', facing: 0 });

    rig.deliver({ tag: 'posture', payload: { entityId: 'peer', posture: { sheathed: true } } });

    expect(rig.controller.entities.get('peer')?.posture).toEqual({ sheathed: true });
    expect(drawn).toEqual([['peer', { sheathed: true }]]);
    expect(told).toEqual([['peer', { pose: 'sitting', facing: 0 }, { sheathed: true }]]);

    // One sent empty, a dreamer standing with drawn hands, is kept as none.
    rig.deliver({ tag: 'posture', payload: { entityId: 'peer', posture: {} } });
    expect(rig.controller.entities.get('peer')?.posture).toBeUndefined();
    expect(drawn.at(-1)).toStrictEqual(['peer', undefined]);
    expect(told.at(-1)).toStrictEqual(['peer', { sheathed: true }, undefined]);
    // The frame is the controller's; an emote goes on to the session.
    rig.deliver({ tag: 'emoted', payload: { entityId: 'peer', emoteId: 'wave' } });
    expect(gameplay).toEqual(['emoted']);
  });

  it('ignores the posture of a body not in view', () => {
    const drawn: unknown[] = [];
    const rig = joined({ updatePosture: (entityId) => drawn.push(entityId) });
    rig.controller.onPostureChanged = (entityId) => drawn.push(entityId);

    rig.deliver({ tag: 'posture', payload: { entityId: 'peer', posture: { pose: 'lying' } } });

    expect(drawn).toEqual([]);
  });
});

describe('an elite', () => {
  it('keeps its rank and its trait when this build knows it, and neither for an ordinary nightmare', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', rank: 'elite', trait: 'stony' }));
    rig.deliver(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Ghost', rank: 'elite', trait: 'frozen' }));
    rig.deliver(entityFrame({ id: 'monster:3', kind: 'monster', name: 'Ghost' }));
    expect(rig.controller.entities.get('monster:1')).toMatchObject({ rank: 'elite', trait: 'stony' });
    expect(rig.controller.entities.get('monster:2')).toMatchObject({ rank: 'elite', trait: undefined });
    expect(rig.controller.entities.get('monster:3')).toMatchObject({ rank: undefined, trait: undefined });
  });
});

describe('a level', () => {
  it('keeps the level a dreamer or a nightmare comes into view at, and the one a levelUp names, and none for an NPC', () => {
    const rig = makeRig();
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ level: 3 }));
    rig.deliver(entityFrame({ id: 'monster:1', kind: 'monster', name: 'Ghost', level: 2 }));
    rig.deliver(entityFrame({ id: 'npc:EdariaLibrary/libus', kind: 'npc', characterModelId: 'libus', name: 'Libus' }));
    rig.deliver({ tag: 'levelUp', payload: { entityId: 'self', level: 4 } });
    expect(['self', 'monster:1', 'npc:EdariaLibrary/libus'].map((id) => rig.controller.entities.get(id)?.level)).toEqual([4, 2, undefined]);
  });

  it('shows a level risen on the dreamer and asks for a repaint, which recolors a target frame framing them', () => {
    const shown: string[] = [];
    const rig = makeRig({ renderSurface: { ...noopRenderSurface, showLevelUp: (entityId) => shown.push(entityId) } });
    let repaints = 0;
    rig.controller.onLevelUp = () => {
      repaints += 1;
    };
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ id: 'peer-1', kind: 'player', name: 'Mira', level: 3 }));
    rig.deliver({ tag: 'levelUp', payload: { entityId: 'peer-1', level: 4 } });
    // One no longer in view is nothing to show.
    rig.deliver({ tag: 'levelUp', payload: { entityId: 'peer-2', level: 9 } });
    expect([shown, repaints]).toEqual([['peer-1'], 1]);
  });
});

describe('a minion a boss calls up', () => {
  it('is shown arriving at its call once it stands, and one that comes into view plainly', () => {
    const shown: string[][] = [];
    const rig = makeRig({
      renderSurface: {
        ...noopRenderSurface,
        placeEntity: (entity) => shown.push(['placed', entity.id]),
        showSummoned: (minionId) => shown.push(['summoned', minionId]),
      },
    });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Skeleton', summonedBy: 'monster:1' }));
    rig.deliver(entityFrame({ id: 'monster:3', kind: 'monster', name: 'Skeleton' }));
    expect(shown).toEqual([
      ['placed', 'monster:2'],
      ['summoned', 'monster:2'],
      ['placed', 'monster:3'],
    ]);
  });

  it('crumbles once its boss gives its fight up, feeds the boss a leave names, where any other nightmare that leaves fades, fallen or standing, and any other body is removed', () => {
    const shown: string[][] = [];
    const rig = makeRig({
      renderSurface: {
        ...noopRenderSurface,
        removeEntity: (entityId) => shown.push(['removed', entityId]),
        crumbleEntity: (entityId) => shown.push(['crumbled', entityId]),
        fadeEntity: (entityId) => shown.push(['faded', entityId]),
        feedEntity: (entityId, fedId) => shown.push(['fed', entityId, fedId]),
      },
    });
    rig.controller.connect({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ id: 'monster:2', kind: 'monster', name: 'Skeleton' }));
    rig.deliver(entityFrame({ id: 'monster:3', kind: 'monster', name: 'Skeleton', condition: 'fallen' }));
    rig.deliver(entityFrame({ id: 'monster:4', kind: 'monster', name: 'Skeleton' }));
    rig.deliver(entityFrame({ id: 'monster:5', kind: 'monster', name: 'Nurse Bee' }));
    rig.deliver(entityFrame({ id: 'npc:Square/wirt', kind: 'npc', name: 'Wirt' }));
    rig.deliver({ tag: 'leave', payload: { entityId: 'monster:2', leftGame: false, crumbled: true } });
    rig.deliver({ tag: 'leave', payload: { entityId: 'monster:5', leftGame: false, fedId: 'monster:1' } });
    rig.deliver({ tag: 'leave', payload: { entityId: 'monster:3', leftGame: false } });
    rig.deliver({ tag: 'leave', payload: { entityId: 'monster:4', leftGame: false } });
    rig.deliver({ tag: 'leave', payload: { entityId: 'npc:Square/wirt', leftGame: false } });
    expect(shown).toEqual([
      ['crumbled', 'monster:2'],
      ['fed', 'monster:5', 'monster:1'],
      ['faded', 'monster:3'],
      ['faded', 'monster:4'],
      ['removed', 'npc:Square/wirt'],
    ]);
    expect(rig.controller.entities.has('monster:2')).toBe(false);
  });
});

describe('registration', () => {
  let rig: Rig;

  beforeEach(() => {
    rig = makeRig();
  });

  function register(): void {
    rig.controller.register({
      email: 'wanda@example.invalid',
      password: 'hunter22',
      passwordRepeat: 'hunter22',
    });
    rig.socket().open();
    rig.deliver(hello());
  }

  it('authenticates with a register frame carrying the form, not a login', () => {
    register();
    expect(rig.sentTags()).toEqual(['register']);
    const sent = JSON.parse(rig.socket().sent[0]!) as { payload: Record<string, unknown> };
    expect(sent.payload).toEqual({
      email: 'wanda@example.invalid',
      password: 'hunter22',
      passwordRepeat: 'hunter22',
    });
  });

  /**
   * A stored token authenticates an account that by definition does not exist yet, so redeeming
   * one here would answer `badCredentials` and the account would never be created.
   */
  it('ignores a stored session token', () => {
    // Written through the store rather than as hand-rolled JSON, so the fixture cannot drift from
    // the storage key and quietly turn this case into an assertion about an empty store.
    new SessionStore(rig.storage).save('stored', 600);
    expect(new SessionStore(rig.storage).load()?.token).toBe('stored');
    register();
    expect(rig.sentTags()).toEqual(['register']);
  });

  it('returns to the login overlay on success and reports the outcome', () => {
    const outcomes: string[] = [];
    rig.controller.onRegistrationOutcome = (outcome) => outcomes.push(outcome);
    rig.controller.presentedOverlay = { kind: 'registration' };
    register();
    rig.deliver({ tag: 'registerResult', payload: { result: 'ok' } });
    expect(outcomes).toEqual(['ok']);
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    expect(rig.controller.connectionState).toBe('disconnected');
  });

  it.each(['emailExists', 'failure', 'throttled'] as const)('leaves the registration overlay up on result %s', (result) => {
    const outcomes: string[] = [];
    rig.controller.onRegistrationOutcome = (outcome) => outcomes.push(outcome);
    rig.controller.presentedOverlay = { kind: 'registration' };
    register();
    rig.deliver({ tag: 'registerResult', payload: { result } });
    expect(outcomes).toEqual([result]);
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'registration' });
    expect(rig.controller.connectionState).toBe('disconnected');
  });

  /**
   * The pending form is dropped rather than held, so it cannot ride out the *next* hello and
   * silently re-issue a registration the player never asked for a second time.
   */
  it('does not re-issue the registration on a later connect', () => {
    register();
    rig.deliver({ tag: 'registerResult', payload: { result: 'ok' } });
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'wanda@example.com', password: 'hunter22', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    expect(rig.sentTags()).toEqual(['login']);
  });
});

describe('roster changes notify the UI', () => {
  /**
   * The players panel re-renders off this hook alone. Without it the roster is only refreshed when
   * something else forces a render, so a peer who joins without saying anything stays invisible in
   * the list while standing in plain sight.
   */
  function attached(rig: Rig): void {
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'greta@example.com', password: 'hunter22', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
  }

  it('reports a peer arriving and leaving', () => {
    const rig = makeRig();
    attached(rig);
    let notifications = 0;
    rig.controller.onPlayersChanged = () => (notifications += 1);

    rig.deliver(peer({ name: 'Tobi' }));
    expect(notifications).toBe(1);
    expect(rig.controller.players).toEqual(['Tobi']);

    rig.deliver({ tag: 'leave', payload: { entityId: 'peer', leftGame: true } });
    expect(notifications).toBe(2);
    expect(rig.controller.players).toEqual([]);
  });

  /** A re-sent entity frame for a peer already listed is not a roster change. */
  it('stays quiet when the same peer is re-announced', () => {
    const rig = makeRig();
    attached(rig);
    rig.deliver(peer({ name: 'Tobi' }));
    let notifications = 0;
    rig.controller.onPlayersChanged = () => (notifications += 1);
    rig.deliver(peer({ name: 'Tobi' }));
    expect(notifications).toBe(0);
  });

  /** NPCs and monsters are not players and must not move the count. */
  it('ignores NPC and monster arrivals', () => {
    const rig = makeRig();
    attached(rig);
    let notifications = 0;
    rig.controller.onPlayersChanged = () => (notifications += 1);
    for (const kind of ['npc', 'monster'] as const) rig.deliver(entityFrame({ id: `${kind}:1`, kind, name: 'Libus' }));
    expect(notifications).toBe(0);
    expect(rig.controller.players).toEqual([]);
  });
});

/**
 * A terminal transport failure has to leave the player somewhere they can act.
 *
 * Once attached there is no overlay up, so a bare teardown leaves a frozen world on screen and Esc
 * is deliberately inert while disconnected — the only way out would be reloading the page. Asserting
 * the chat line alone would not catch that: the line is appended either way.
 */
describe('terminal transport failures present a recovery surface', () => {
  function attach(rig: Rig): void {
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'a@example.com', password: 'b', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
  }

  it('returns to the login overlay when the connection drops mid-session', () => {
    const rig = makeRig();
    attach(rig);
    expect(rig.controller.presentedOverlay).toBeUndefined();

    rig.socket().deliverClose();

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    expect(rig.controller.chatHistory.at(-1)).toEqual({ kind: 'connectionLost' });
  });

  it('returns to the login overlay when a binary frame terminates the session', () => {
    const rig = makeRig();
    attach(rig);

    rig.socket().deliverBinary();

    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
  });

  /**
   * The dispatch-side terminal branches need the same recovery as the transport-side ones. They are
   * reached while *attached*, so a bare teardown leaves the last rendered frame of a dead world on
   * screen — and Esc is deliberately inert while disconnected, which leaves a page reload as the
   * only way out.
   */
  it('returns to the login overlay when the server ends this session with leave', () => {
    const rig = makeRig();
    attach(rig);

    rig.deliver({ tag: 'leave', payload: { entityId: 'self', leftGame: true } });

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
  });

  /** Only a departure ends the session; a `leave` that takes an entity out of view is not one, whoever it names. */
  it('stays attached when a leave naming this player is not a departure', () => {
    const rig = makeRig();
    attach(rig);

    rig.deliver({ tag: 'leave', payload: { entityId: 'self', leftGame: false } });

    expect(rig.controller.connectionState).toBe('attached');
    expect(rig.controller.presentedOverlay).toBeUndefined();
  });

  it('returns to the login overlay when the server delivers a sector past the extent cap', () => {
    const rig = makeRig();
    attach(rig);

    rig.deliver(sectorFrame(outdoorSector('EdariaSquare', { x: 0, z: 0 }, { size: { width: 4096, depth: 4096 } })));

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    expect(rig.controller.chatHistory.at(-1)?.kind).toBe('errorCode');
  });
});

describe('transport failures reach the recovery surface', () => {
  /**
   * A socket that errors before it opens (the server is down) and a malformed inbound frame must both
   * say why *and* recover. Without the recovery the tab sits in `awaitingHello` forever, and because a credential-free
   * `connect` no-ops on a live state, even the retry button cannot get out.
   */
  it('recovers when the socket fails before it opens', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false },
    });

    rig.socket().deliverError();

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    expect(rig.controller.sessionStatus).toEqual({ kind: 'serverUnreachable' });
  });

  it('recovers when a malformed frame arrives mid-session', () => {
    const rig = makeRig();
    rig.controller.connect({
      kind: 'login',
      credentials: { email: 'saibot@example.com', password: 'hunter2', rememberMe: false },
    });
    rig.socket().open();

    rig.socket().deliverText('{ not json');

    expect(rig.controller.connectionState).toBe('disconnected');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
    expect(rig.controller.sessionStatus?.kind).toBe('errorCode');
  });
});

describe('the player names themselves by their character', () => {
  /**
   * The login's email names the account, not the dreamer, and a token resume has none at all, so
   * the self `entity` frame is the one authoritative source. Without it every line the player sends
   * renders with the wrong sender, or an empty one.
   */
  it('takes the display name from the self entity frame', () => {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.resumeStoredSession();
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    expect(rig.controller.selfDisplayName).toBe('');
    rig.deliver(enterSpaceFrame());

    rig.deliver(entityFrame({ name: 'Resumed' }));

    expect(rig.controller.selfDisplayName).toBe('Resumed');
    expect(rig.controller.entities.get('self')?.kind).toBe('player');
  });
});

describe('chat scrollback is bounded', () => {
  /**
   * The history is bounded because `renderChat` replaces the whole scrollback
   * subtree on every append, so per-message cost grows with history. Chat is peer-driven with no
   * server-side rate limit, so an unbounded history is a denial of service on every other player's
   * tab rather than untidiness.
   */
  it('drops the oldest lines past the retention cap', () => {
    const rig = makeRig();
    const overCap = 520;

    for (let index = 0; index < overCap; index += 1) {
      rig.controller.appendChat({ kind: 'adminBroadcast', message: `line-${index}` });
    }

    expect(rig.controller.chatHistory.length).toBe(500);
    // The *oldest* went, not the newest: trimming the wrong end would keep the length correct while
    // discarding what the player just saw arrive.
    expect(rig.controller.chatHistory.at(0)).toEqual({
      kind: 'adminBroadcast',
      message: `line-${overCap - 500}`,
    });
    expect(rig.controller.chatHistory.at(-1)).toEqual({
      kind: 'adminBroadcast',
      message: `line-${overCap - 1}`,
    });
  });
});

describe('the session store refuses a tampered token', () => {
  /**
   * The store's own cap, distinct from the decoder's cap on the inbound `sessionToken` frame: this
   * one guards a value that was already written and then edited in storage, which no wire check can
   * see. Left unguarded, `resumeStoredSession` reports success, no login overlay is presented, and
   * `encodeSomnioMessage` throws an oversized frame that `send` swallows — leaving the tab in
   * `awaitingLoginResult` with no world, no form, and no error.
   */
  it('clears an over-cap token instead of resuming with it', () => {
    const storage = new MemoryStorage();
    const oversized = 'a'.repeat(SOMNIO_PROTOCOL_CONSTANTS.maxSessionTokenUTF8Bytes + 1);
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: oversized, expiresAt: Date.now() + 60_000 }));
    const store = new SessionStore(storage);

    expect(store.load()).toBeUndefined();
    // Self-healing, not merely refusing: a token that can never be used must not sit in storage
    // failing the same check on every page load.
    expect(storage.getItem('somnio.sessionToken')).toBeNull();
  });
});

describe('end of session identity', () => {
  it('drops the typed credentials, not only the stored token', () => {
    const rig = makeRig();
    let formCleared = 0;
    rig.controller.onSessionIdentityEnded = () => {
      formCleared += 1;
    };
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'alice@example.com', password: 'alice-secret', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver({ tag: 'sessionToken', payload: { token: 'alice-token', expiresInSeconds: 60 } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ name: 'Alice' }));

    // Set from the player's own entity, so it names the departing player.
    expect(rig.controller.selfDisplayName).toBe('Alice');

    rig.controller.logOut();

    expect(formCleared).toBe(1);
    expect(rig.controller.sessionStore.load()).toBeUndefined();
    expect(rig.controller.selfDisplayName).toBe('');

    // The wire is the observable that matters: a resume after logout must not be able to
    // re-authenticate as the departing player, which is what a surviving `credentials` would do.
    rig.controller.beginSession({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    const frames = rig.socket().sent.map((frame) => JSON.parse(frame) as { tag: string });
    expect(frames.some((frame) => frame.tag === 'login')).toBe(false);
    expect(frames.some((frame) => frame.tag === 'redeemSession')).toBe(false);
  });

  it('ends the identity when the server revokes the session', () => {
    const rig = makeRig();
    let formCleared = 0;
    rig.controller.onSessionIdentityEnded = () => {
      formCleared += 1;
    };
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'bob@example.com', password: 'bob-secret', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver({ tag: 'sessionToken', payload: { token: 'bob-token', expiresInSeconds: 60 } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(entityFrame({ name: 'Bob' }));

    rig.deliver({ tag: 'sessionRevoked', payload: { revoked: true } });

    expect(formCleared).toBe(1);
    expect(rig.controller.sessionStore.load()).toBeUndefined();
    // The rest of what the identity carried, on the one path that reaches `endSessionIdentity`
    // *without* a following `teardown`: everything asserted below is cleared by that method alone
    // here, where `logOut` would have had teardown clear it a moment later anyway.
    expect(rig.controller.chatHistory).toEqual([]);
    expect(rig.controller.selfDisplayName).toBe('');
  });

  it('drops a queued registration on teardown, with no later clear to mask it', () => {
    const rig = makeRig();
    rig.controller.register({
      email: 'carol@example.invalid',
      password: 'carol-secret',
      passwordRepeat: 'carol-secret',
    });
    rig.socket().open();
    // A terminal transport event, so `teardown` is the only thing that can clear the form —
    // `handleRegisterResult` clears it before its own teardown, and a credentialed retry would
    // clear it a second time, either of which would mask the loss of that clear.
    rig.socket().deliverClose();
    rig.controller.beginSession({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());

    const tags = rig.sentTags();
    expect(tags).not.toContain('register');
  });

  it('does not re-issue a queued registration after an explicit logout', () => {
    // End-to-end, and attributed carefully: `logOut` calls `endSessionIdentity` *and* then
    // `teardown`, and both clear `pendingRegistration`, so this pins the outcome rather than either
    // line. Removing `endSessionIdentity`'s clear alone leaves the suite green — teardown covers it
    // on every path that can reach `sendAuth`, which is why the redundancy is invisible. It stays as
    // defense for the `sessionRevoked` path, which ends the identity with the socket still live.
    const rig = makeRig();
    rig.controller.register({
      email: 'dora@example.invalid',
      password: 'dora-secret',
      passwordRepeat: 'dora-secret',
    });
    rig.socket().open();
    rig.controller.logOut();

    rig.controller.beginSession({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());

    const tags = rig.sentTags();
    expect(tags).not.toContain('register');
  });

  it('does not redeem the resumed token again after an explicit logout', () => {
    // `resumingWithToken` is read by `sendAuth` before `credentials`, so a copy surviving the logout
    // would re-authenticate the departing player even with the store cleared. Same attribution
    // caveat as above: `teardown` clears the field too, and the store clear alone would already
    // starve the retry, so this pins the outcome and not one particular line.
    const storage = new MemoryStorage();
    const rig = makeRig({ storage });
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'eve-token', expiresAt: Date.now() + 60_000 }));

    rig.controller.beginSession();
    rig.socket().open();
    // Left mid-resume on purpose: the redeem is in flight, so `resumingWithToken` is populated.
    rig.deliver(hello());
    expect(rig.sentTags()).toContain('redeemSession');

    rig.controller.logOut();

    rig.controller.beginSession({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());
    const tags = rig.sentTags();
    expect(tags).not.toContain('redeemSession');
  });

  /**
   * Log Out stands on Your Dreamers, which shows before any `enterSpace`. The server accepts `revokeSession`
   * from registration onward, so a gate that only fired on `attached` would skip the revoke before the first
   * `enterSpace` while still clearing the store — leaving a token alive for its full lifetime with nothing
   * left that could revoke it.
   */
  it('revokes the token when leaving before the space arrives, not only once attached', () => {
    const rig = makeRig();

    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'ida@example.com', password: 'hunter2-long', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    // Issued during the session — `connect` clears the store on an explicit login, so a token
    // seeded beforehand would not survive to be revoked.
    rig.deliver({ tag: 'sessionToken', payload: { token: 'hop-token', expiresInSeconds: 2_592_000 } });
    // Authenticated but still waiting on the space.
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });

    rig.controller.logOut();

    expect(rig.sentTags()).toContain('revokeSession');
  });

  /**
   * A teardown from a *login* has to drop the credentials too, not just a pending registration.
   * `resume` is documented credential-free and `sendAuth` falls back to whatever `credentials`
   * still holds, so a surviving pair makes the next resume silently re-authenticate the departing
   * player — and the `updateRequired` card's only control is exactly that resume.
   */
  it('does not re-authenticate the previous player when a login teardown is retried', () => {
    const rig = makeRig();

    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'ida@example.com', password: 'hunter2-long', rememberMe: false },
    });
    rig.socket().open();
    // Version skew tears the session down and presents the update card.
    rig.deliver(hello(SOMNIO_PROTOCOL_CONSTANTS.helloVersion + 1));

    // "Try Again" — a credential-free resume, which must not find Ida's password still in hand.
    rig.controller.beginSession({ kind: 'resume' });
    rig.socket().open();
    rig.deliver(hello());

    expect(rig.sentTags()).not.toContain('login');
  });

  it('stores the lifetime the server issued, not a substitute', () => {
    // A wrong lifetime has no symptom until it bites: too short and the browser drops a live
    // token, too long and it keeps offering a dead one, and either way the only thing the player
    // sees is a resume that answers `badCredentials`.
    const storage = new MemoryStorage();
    const rig = makeRig({ storage });
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'ivan@example.com', password: 'ivan-secret', rememberMe: true },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });

    const before = Date.now();
    rig.deliver({ tag: 'sessionToken', payload: { token: 'ivan-token', expiresInSeconds: 2_592_000 } });

    const stored = rig.controller.sessionStore.load();
    expect(stored?.token).toBe('ivan-token');
    expect(stored!.expiresAt - before).toBeGreaterThanOrEqual(2_592_000 * 1000 - 1000);
  });

  it('clears the chat scrollback, which the next person at a shared browser would read', () => {
    const rig = makeRig();
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'frank@example.com', password: 'frank-secret', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    // A line the controller owns. Peer and NPC speech is forwarded to the session rather than
    // appended here, so a `serverSay` would not reach this scrollback in a controller-only rig.
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
    rig.deliver(peer());
    rig.deliver({ tag: 'leave', payload: { entityId: 'peer', leftGame: true } });
    expect(rig.controller.chatHistory.length).toBeGreaterThan(0);

    rig.controller.logOut();

    expect(rig.controller.chatHistory).toEqual([]);
    expect(rig.controller.selfDisplayName).toBe('');
  });
});

describe('an explicit authentication retires a resume already scheduled', () => {
  // The one place the real 250 ms timer is driven. Every other retry test replaces
  // `scheduleResume`, which is exactly why the generation counter it guards went unpinned: a
  // synchronous stand-in never gives the comparison two competing authentications to arbitrate.
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function rigWithRealTimer(storage: MemoryStorage): Rig {
    const { factory, latest } = fakeSocketFactory();
    const transport = new GameplayTransport(factory);
    const controller = new ConnectionController({
      transport,
      sessionStore: new SessionStore(storage),
      resolveURL: () => 'ws://test/ws',
    });
    return {
      controller,
      socket: latest,
      storage,
      sentTags: () => latest().sent.map((frame) => decodeSomnioMessage(frame).tag),
      deliver: (message) => latest().deliverText(encodeSomnioMessage(message)),
    };
  }

  it('does not let the superseded resume erase a sign-up queued inside its window', () => {
    // A registration, not a login, because that is where the damage is observable: a credential-free
    // resume that reaches `connect` finds the socket already live and takes the early return, whose
    // first act is to drop `pendingRegistration`. The sign-up then leaves as a `login` for an
    // account that was never created.
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'stale', expiresAt: Date.now() + 60_000 }));
    const rig = rigWithRealTimer(storage);

    rig.controller.beginSession();
    rig.socket().open();
    rig.deliver(hello());
    // Schedules the 250 ms resume and returns to `disconnected`, leaving the card usable.
    rig.deliver({ tag: 'loginResult', payload: { result: 'alreadyLoggedIn' } });

    rig.controller.register({
      email: 'grace@example.invalid',
      password: 'grace-secret',
      passwordRepeat: 'grace-secret',
    });
    rig.socket().open();

    // The superseded resume fires. It must not touch the attempt that replaced it.
    vi.advanceTimersByTime(250);

    rig.deliver(hello());
    const frames = rig.socket().sent.map((frame) => JSON.parse(frame) as { tag: string });
    expect(frames.some((frame) => frame.tag === 'register')).toBe(true);
    expect(frames.some((frame) => frame.tag === 'login')).toBe(false);
  });
});

describe('a torn-down registration does not become a login', () => {
  /**
   * The version gate is the reachable trigger and it is not hypothetical: production runs protocol
   * 2 while this branch is on 3, so a skewed `hello` is what every player meets until the server
   * ships. `teardown` drops the queued form; the credentials `connect` derived *from* that form
   * must go with it, or the retry authenticates as an account the server never created and the
   * player is told their own password is wrong.
   */
  it('returns to the login card after a version-skewed sign-up rather than sending login', () => {
    const rig = makeRig();
    rig.controller.register({
      email: 'judy@example.invalid',
      password: 'judy-secret',
      passwordRepeat: 'judy-secret',
    });
    rig.socket().open();
    // A server one protocol version behind, which is what tears the attempt down.
    rig.deliver(hello(SOMNIO_PROTOCOL_CONSTANTS.helloVersion - 1));

    // "Try Again" on the update-required card: a credential-free resume.
    rig.controller.beginSession();
    rig.socket().open();
    rig.deliver(hello());

    const tags = rig.sentTags();
    expect(tags).not.toContain('login');
    expect(tags).not.toContain('register');
    expect(rig.controller.presentedOverlay).toEqual({ kind: 'login' });
  });
});

describe('the online roster is bounded', () => {
  it('stops growing when a peer re-announces one entity under fresh names', () => {
    // The roster dedupes by name and `leave` removes only the name an entity currently carries, so
    // a server re-announcing one entity grows it without limit — each append re-sorting and
    // rebuilding the panel until the tab locks up.
    const rig = makeRig();
    rig.controller.beginSession({
      kind: 'login',
      credentials: { email: 'heidi@example.com', password: 'heidi-secret', rememberMe: false },
    });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());

    // Literals on both sides, as the sibling `MAX_RETAINED_CHAT_LINES` test does. Driving the
    // constant + 50 and asserting the constant reads the same symbol twice, so the assertion
    // holds for any value it takes — including one small enough to truncate a busy
    // roster. (That symmetry is also why the constant needs no export.)
    for (let index = 0; index < 550; index += 1) rig.deliver(peer({ name: `Peer${index}` }));

    expect(rig.controller.players.length).toBe(500);
  });
});

/**
 * The panels are hidden until the player stands in the world, so the login card says why an attempt
 * failed. Read from `sessionStatus`, since the chat takes no line of a login that failed.
 */
describe('the status the login card and the splash say', () => {
  function login(rig: Rig): void {
    rig.controller.beginSession({ kind: 'login', credentials: { email: 'ida@example.com', password: 'hunter2-long', rememberMe: true } });
  }

  function answered(rig: Rig): void {
    rig.socket().open();
    rig.deliver(hello());
  }

  function resuming(): Rig {
    const storage = new MemoryStorage();
    storage.setItem('somnio.sessionToken', JSON.stringify({ token: 'tok', expiresAt: Date.now() + 60_000 }));
    const rig = makeRig({ storage });
    rig.controller.resumeStoredSession();
    answered(rig);
    return rig;
  }

  it.each([
    ['badCredentials', { kind: 'badCredentials' }],
    ['throttled', { kind: 'throttled' }],
    ['alreadyLoggedIn', { kind: 'alreadyLoggedIn' }],
  ] as const)('says a login answered %s', (result, line) => {
    const rig = makeRig();
    login(rig);
    answered(rig);
    rig.deliver({ tag: 'loginResult', payload: { result } });
    expect(rig.controller.sessionStatus).toEqual(line);
  });

  it('says a session expired when a resume is refused', () => {
    const rig = resuming();
    rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } });
    expect(rig.controller.sessionStatus).toEqual({ kind: 'sessionExpired' });
  });

  it('says a resume is reconnecting while it retries', () => {
    const rig = resuming();
    rig.deliver({ tag: 'loginResult', payload: { result: 'alreadyLoggedIn' } });
    expect(rig.controller.sessionStatus).toEqual({ kind: 'reconnecting' });
  });

  it.each([
    ['an unreachable server', (rig: Rig) => rig.socket().deliverError(), { kind: 'serverUnreachable' }],
    ['a dropped connection', (rig: Rig) => (rig.socket().open(), rig.socket().deliverClose()), { kind: 'connectionLost' }],
    ['a malformed frame', (rig: Rig) => (rig.socket().open(), rig.socket().deliverText('{ not json')), { kind: 'errorCode' }],
  ] as const)('says %s', (_label, fail, line) => {
    const rig = makeRig();
    login(rig);
    fail(rig);
    expect(rig.controller.sessionStatus).toMatchObject(line);
  });

  it('clears the status on the next attempt, a sign-up, and the world arriving', () => {
    const rig = makeRig();
    const failed = (): void => {
      login(rig);
      answered(rig);
      rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } });
      expect(rig.controller.sessionStatus).toBeDefined();
    };
    failed();
    login(rig);
    expect(rig.controller.sessionStatus).toBeUndefined();

    failed();
    rig.controller.register({ email: 'ida@example.com', password: 'hunter2-long', passwordRepeat: 'hunter2-long' });
    expect(rig.controller.sessionStatus).toBeUndefined();

    login(rig);
    answered(rig);
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    // Standing in for a resume's retry, whose status the join answers.
    rig.controller.sessionStatus = { kind: 'reconnecting' };
    rig.deliver(enterSpaceFrame());
    expect(rig.controller.sessionStatus).toBeUndefined();
  });

  it('leaves the failed logins before the world out of its chat, and keeps in it why the world was left', () => {
    const rig = makeRig();
    const enter = (): void => {
      login(rig);
      answered(rig);
      rig.deliver({ tag: 'loginResult', payload: { result: 'badCredentials' } });
      login(rig);
      rig.socket().deliverError();
      login(rig);
      answered(rig);
      rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
      rig.deliver(enterSpaceFrame());
    };
    enter();
    expect(rig.controller.chatHistory).toEqual([]);

    rig.socket().deliverClose();
    enter();
    expect(rig.controller.chatHistory).toEqual([{ kind: 'connectionLost' }]);
  });

  /** A refused save arrives after a login that went through, so it is no reason the login failed. */
  it('says nothing when a remembered token cannot be saved', () => {
    const rig = makeRig({ storage: new WriteRejectingStorage() });
    login(rig);
    answered(rig);
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver({ tag: 'sessionToken', payload: { token: 'tok', expiresInSeconds: 60 } });
    expect(rig.controller.chatHistory.map((line) => line.kind)).toContain('credentialSaveFailed');
    expect(rig.controller.sessionStatus).toBeUndefined();
  });
});

describe('the splash and the world', () => {
  function attach(rig: Rig): void {
    rig.controller.beginSession({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().open();
    rig.deliver(hello());
    rig.deliver({ tag: 'loginResult', payload: { result: 'ok' } });
    rig.deliver(enterSpaceFrame());
  }

  it('tells the owner each time the splash replaces the world', () => {
    const rig = makeRig();
    let shown = 0;
    rig.controller.onSplashShown = () => {
      shown += 1;
    };

    attach(rig);
    rig.controller.logOut();
    expect(shown).toBe(1);

    rig.controller.beginSession({ kind: 'login', credentials: { email: 'a@example.com', password: 'b', rememberMe: false } });
    rig.socket().deliverError();
    expect(shown).toBe(2);
  });

  /** Every join clears the entities before the player's body returns, so a door must not read as leaving the world. */
  it('counts the player in the world from their own body on, through every later join, until the session ends', () => {
    const rig = makeRig();
    attach(rig);
    expect(rig.controller.inWorld).toBe(false);

    rig.deliver(entityFrame());
    expect(rig.controller.inWorld).toBe(true);

    rig.deliver(enterSpaceFrame('EdariaInn'));
    expect(rig.controller.inWorld).toBe(true);
    rig.deliver(peer());
    rig.deliver(entityFrame());
    expect(rig.controller.inWorld).toBe(true);

    rig.socket().deliverClose();
    expect(rig.controller.inWorld).toBe(false);
  });
});
