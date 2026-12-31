import type { ClientSayMessage, SomnioMessage } from '@somnio/protocol';
import { worldSecondsAtWallTime } from '@somnio/core';
import type { Character } from '@somnio/core';
import { postgresNormalizedKey } from '@somnio/data';
import type { CharacterRepository } from '@somnio/data';
import type { ConnectionActor } from '../connection/connectionActor.ts';
import { encodeOrWarn } from '../connection/encodeFrame.ts';
import type { Logger } from '../logging.ts';
import type { LoadedWorld } from '../sectors/sectorCache.ts';
import { CheckpointSaves } from './checkpointWriter.ts';
import { Departures } from './departures.ts';
import { PersonalDrops } from './personalDrops.ts';
import { SpaceActor, offerIds } from './spaceActor.ts';
import type { SpaceActorOptions } from './spaceActor.ts';
import type { DoorVoice, PlayerCheckpoint, PlayerTransient } from './spaceActor.ts';

/** The surface of the router the admin dispatcher consumes, so its tests can substitute a stub. */
export interface AdminWorldRouter {
  loggedInPlayerCount(): number;
  kickByCharacterName(name: string): boolean;
  broadcastToAllConnections(message: SomnioMessage): void;
}

interface LoggedInEntry {
  actor: ConnectionActor;
  /** The character in the world, and the `postgresNormalizedKey` of its name; absent while the account is on the character card, until a character joins. */
  joined: { characterId: string; nameKey: string } | undefined;
}

/**
 * Cross-space router: one `SpaceActor` per space of the world plus the logged-in connections
 * keyed by account (one character per account).
 */
export class WorldRouter implements AdminWorldRouter {
  readonly world: LoadedWorld;
  private readonly spaceActors: Map<string, SpaceActor>;
  private readonly loggedIn = new Map<string, LoggedInEntry>();
  private readonly personalDrops: PersonalDrops;
  private readonly checkpointSaves: CheckpointSaves;
  private readonly departures: Departures;
  private readonly logger: Logger;

  private constructor(
    world: LoadedWorld,
    spaceActors: Map<string, SpaceActor>,
    personalDrops: PersonalDrops,
    checkpointSaves: CheckpointSaves,
    departures: Departures,
    logger: Logger,
  ) {
    this.world = world;
    this.spaceActors = spaceActors;
    this.personalDrops = personalDrops;
    this.checkpointSaves = checkpointSaves;
    this.departures = departures;
    this.logger = logger;
  }

  /**
   * `now`, monotonic milliseconds, is every space's clock and the departures'. `wallNow`, epoch
   * milliseconds, is the clock every space reads the bounty board's day from, and `worldSeconds`
   * the world clock every space reads the hours of its monster spawns from. Every space hands out
   * quest offer ids from one counter, so an answer sent before a door never settles an offer made
   * after it.
   */
  static create(
    world: LoadedWorld,
    characters: CharacterRepository,
    logger: Logger,
    spaceLogger: Logger = logger,
    now: () => number = () => performance.now(),
    wallNow: () => number = () => Date.now(),
    worldSeconds: () => number = () => worldSecondsAtWallTime(wallNow()),
    rolls: Pick<SpaceActorOptions, 'critRandom'> = {},
  ): WorldRouter {
    const actors = new Map<string, SpaceActor>();
    const personalDrops = new PersonalDrops();
    const checkpointSaves = new CheckpointSaves(characters, logger);
    const newOfferId = offerIds();
    for (const id of world.spaces.keys()) {
      const requestDropSave = (snapshot: PlayerCheckpoint): void => void checkpointSaves.request(snapshot, { origin: 'drop', space: id });
      actors.set(id, new SpaceActor(world, id, { logger: spaceLogger, personalDrops, requestDropSave, now, wallNow, worldSeconds, newOfferId, ...rolls }));
    }
    return new WorldRouter(world, actors, personalDrops, checkpointSaves, new Departures(now), logger);
  }

  /** Prepares every space's ground for the nightmares' ways (`SpaceActor.prepareWays`). */
  prepareWays(): void {
    for (const space of this.spaceActors.values()) space.prepareWays();
  }

  space(id: string): SpaceActor | undefined {
    return this.spaceActors.get(id);
  }

  /**
   * Reserves the account for the connection, before anything of it is read: a join that read
   * first could load rows a departing connection's checkpoint is about to replace. `false` when
   * the account is already registered; the caller answers `alreadyLoggedIn`.
   */
  register(actor: ConnectionActor, accountId: string): boolean {
    if (this.loggedIn.has(accountId)) return false;
    this.loggedIn.set(accountId, { actor, joined: undefined });
    return true;
  }

  /**
   * Records the character that joined the world, whose name `kickByCharacterName` matches and
   * whose drops `characterLeft` takes away. Until then the entry matches no kick.
   */
  characterJoined(accountId: string, character: Pick<Character, 'id' | 'name'>): void {
    const entry = this.loggedIn.get(accountId);
    if (entry !== undefined) entry.joined = { characterId: character.id, nameKey: postgresNormalizedKey(character.name) };
  }

  /** The connection whose character is in the world as `characterId`, a player's entity id. */
  connectionOf(characterId: string): ConnectionActor | undefined {
    return [...this.loggedIn.values()].find((entry) => entry.joined?.characterId === characterId)?.actor;
  }

  /**
   * The account's character has left the world, and every drop from nightmares lying for it, in any
   * space, goes with it. Every follow of it ends too, with no one told. The same connection may bring the
   * character back, and a follow still recorded would then tell the leader of the end of a follow they
   * never heard of in this visit.
   */
  characterLeft(accountId: string): void {
    const entry = this.loggedIn.get(accountId);
    if (entry?.joined === undefined) return;
    this.personalDrops.forget(entry.joined.characterId);
    entry.joined = undefined;
    for (const { actor } of this.loggedIn.values()) if (actor.following?.leader === entry.actor) actor.following = undefined;
  }

  /** The account leaves the router, its character first. */
  unregister(accountId: string): void {
    this.characterLeft(accountId);
    this.loggedIn.delete(accountId);
  }

  /** Drops the character's pending save and resolves once the one in flight has settled, which an account waits for before it leaves the router. */
  settleCheckpointSaves(characterId: string): Promise<void> {
    return this.checkpointSaves.settle(characterId);
  }

  /** Keeps what the character carried as they left the world, for their return. */
  departed(characterId: string, transient: PlayerTransient): void {
    this.departures.leave(characterId, transient);
  }

  /** Forgets what a deleted character carried as they left the world, since they never return. */
  forgetDeparture(characterId: string): void {
    this.departures.forget(characterId);
  }

  /** What the returning character carried as they left, run on by the time away, or a first join's start (`NO_TRANSIENT`) when no departure of theirs is kept. */
  takeReturning(characterId: string): PlayerTransient {
    return this.departures.takeReturning(characterId);
  }

  /** Logged-in *and attached* connections, so the post-register / pre-attach window is excluded. */
  loggedInPlayerCount(): number {
    let count = 0;
    for (const entry of this.loggedIn.values()) {
      if (entry.actor.state.kind === 'attached') count += 1;
    }
    return count;
  }

  /** Disconnects every logged-in connection whose cached name matches; the connection's own exit path unregisters it. */
  kickByCharacterName(name: string): boolean {
    const needle = postgresNormalizedKey(name);
    let kicked = false;
    for (const entry of [...this.loggedIn.values()]) {
      if (entry.joined?.nameKey !== needle) continue;
      entry.actor.disconnectForAdminKick();
      kicked = true;
    }
    return kicked;
  }

  /**
   * The full checkpoint of every player in the world as the pass begins, through the guarded
   * transaction, one at a time. Each snapshot is taken as its turn comes, in whichever space the player
   * stands by then, and a player who has left the world meanwhile is passed over, since their exit
   * path writes them. A turn waits for at most two writes, one in flight already and its own, whose
   * statements the pool's timeouts bound.
   */
  async checkpointAll(): Promise<void> {
    for (const playerId of [...this.spaceActors.values()].flatMap((space) => space.playerIds())) await this.checkpointPlayer(playerId);
  }

  private async checkpointPlayer(playerId: string): Promise<void> {
    for (const [spaceId, space] of this.spaceActors) {
      const snapshot = space.snapshotForPlayer(playerId);
      if (snapshot !== undefined) return this.checkpointSaves.request(snapshot, { origin: 'periodic', space: spaceId });
    }
  }

  runTickAcrossSpaces(elapsedSeconds: number): void {
    for (const space of this.spaceActors.values()) space.step(elapsedSeconds);
  }

  /** A line said in a space, and a yell carried one door further into each space beyond. */
  say(spaceId: string, entityId: string, message: ClientSayMessage): void {
    const yell = this.spaceActors.get(spaceId)?.handleSay(message, entityId);
    if (yell === undefined) return;
    const bySpace = new Map<string, DoorVoice[]>();
    for (const voice of yell.voices) bySpace.set(voice.spaceId, [...(bySpace.get(voice.spaceId) ?? []), voice]);
    for (const [target, voices] of bySpace) this.spaceActors.get(target)?.hearThroughDoors(yell.utterance, voices);
  }

  flushMoves(): void {
    for (const space of this.spaceActors.values()) space.flushMoves();
  }

  /** Encode once and fan out to every attached connection; the attach gate keeps an `adminSay` from landing ahead of `loginResult`. */
  broadcastToAllConnections(message: SomnioMessage): void {
    const frame = encodeOrWarn(message, this.logger);
    if (frame === undefined) return;
    for (const entry of [...this.loggedIn.values()]) {
      if (entry.actor.state.kind === 'attached') entry.actor.outbox.send(frame);
    }
  }

  /**
   * Shutdown drain: every logged-in connection snapshots, broadcasts its leave, and flushes its outbox.
   * Each unregisters its own account. One the drain stops waiting for keeps its account, since its
   * last write may still be under way.
   */
  async drainAll(): Promise<void> {
    await Promise.all([...this.loggedIn.values()].map((entry) => entry.actor.drainForShutdown()));
  }
}
