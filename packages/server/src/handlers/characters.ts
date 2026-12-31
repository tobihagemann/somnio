import { SOMNIO_PROTOCOL_CONSTANTS, utf8ByteLength } from '@somnio/protocol';
import type { CharacterResult, CreateCharacterMessage, DeleteCharacterMessage, SelectCharacterMessage } from '@somnio/protocol';
import { isPeople, nextLastSeen, withBountyLands } from '@somnio/core';
import type { Character, Inventory } from '@somnio/core';
import { CharacterNameTakenError, compareCharacters, validateCharacterName } from '@somnio/data';
import type { ConnectionActor } from '../connection/connectionActor.ts';
import type { ConnectionDependencies } from '../connection/dependencies.ts';
import type { ConnectionOutbox } from '../connection/outbox.ts';
import type { Logger } from '../logging.ts';
import type { LoadedWorld } from '../sectors/sectorCache.ts';
import { outfitOf } from '../world/outfit.ts';
import type { WorldRouter } from '../world/worldRouter.ts';
import { starterInventory } from './starterInventory.ts';

/** Sends the account's characters to a player back from the world. `false` when they cannot be read. */
export async function handleListCharacters(accountId: string, connection: ConnectionActor, dependencies: ConnectionDependencies): Promise<boolean> {
  try {
    await sendCharacters(connection.outbox, await dependencies.characters.findByAccount(accountId), dependencies);
    return true;
  } catch (error) {
    dependencies.logger.error({ error: String(error) }, 'character list failed');
    return false;
  }
}

/**
 * The unique-constraint race maps to `nameExists`; there is no pre-check. A character created is
 * answered with the account's characters, then `ok`.
 */
export async function handleCreateCharacter(
  message: CreateCharacterMessage,
  accountId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): Promise<void> {
  const outbox = connection.outbox;
  const logger = dependencies.logger;
  if (message.name.length === 0 || utf8ByteLength(message.name) > SOMNIO_PROTOCOL_CONSTANTS.maxIdentifierUTF8Bytes || !isPeople(message.people)) {
    sendCharacterResult(outbox, 'failure', logger);
    return;
  }
  if (validateCharacterName(message.name) !== undefined) {
    sendCharacterResult(outbox, 'nameNotAllowed', logger);
    return;
  }
  try {
    const characters = await dependencies.characters.findByAccount(accountId);
    if (characters.length >= SOMNIO_PROTOCOL_CONSTANTS.maxCharactersPerAccount) {
      sendCharacterResult(outbox, 'full', logger);
      return;
    }
    const created = await dependencies.characters.create(accountId, message.name, message.people, starterInventory());
    await sendCharacters(outbox, [...characters, created].sort(compareCharacters), dependencies);
    sendCharacterResult(outbox, 'ok', logger);
  } catch (error) {
    if (error instanceof CharacterNameTakenError) {
      sendCharacterResult(outbox, 'nameExists', logger);
      return;
    }
    logger.error({ error: String(error) }, 'character creation failed');
    sendCharacterResult(outbox, 'failure', logger);
  }
}

export async function handleSelectCharacter(
  message: SelectCharacterMessage,
  accountId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): Promise<void> {
  let character: Character | undefined;
  try {
    character = (await dependencies.characters.findByAccount(accountId)).find((candidate) => candidate.id === message.characterId);
  } catch (error) {
    dependencies.logger.error({ error: String(error) }, 'character list failed');
  }
  if (character === undefined) {
    sendCharacterResult(connection.outbox, 'failure', dependencies.logger);
    return;
  }
  await joinCharacter(character, accountId, connection, dependencies);
}

/** A character deleted is answered with the account's characters left, then `ok`. */
export async function handleDeleteCharacter(
  message: DeleteCharacterMessage,
  accountId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): Promise<void> {
  const outbox = connection.outbox;
  const logger = dependencies.logger;
  try {
    const characters = await dependencies.characters.findByAccount(accountId);
    // Checked against the list first, because an id that is not a UUID makes Postgres throw on the `uuid` column.
    if (!characters.some((character) => character.id === message.characterId) || !(await dependencies.characters.delete(accountId, message.characterId))) {
      sendCharacterResult(outbox, 'failure', logger);
      return;
    }
    dependencies.worldRouter.forgetDeparture(message.characterId);
    await sendCharacters(
      outbox,
      characters.filter((character) => character.id !== message.characterId),
      dependencies,
    );
    sendCharacterResult(outbox, 'ok', logger);
  } catch (error) {
    logger.error({ error: String(error) }, 'character deletion failed');
    sendCharacterResult(outbox, 'failure', logger);
  }
}

/**
 * Joins the world as `character`: its inventory with the account's chest (`withChest`) and its quest
 * log, then its `last_seen` written, then the attach. The write makes a resume find it played last, and
 * lets the snapshot's stale-write guard accept a corrected spawn. Its `last_seen` follows the stored one
 * by `nextLastSeen`, so a host clock stepped back since the last save cannot leave the join and every
 * checkpoint after it skipped as stale. What the character carried as they last left the world runs on
 * from there, by the time away. `false`, answered `characterResult(failure)`, leaves the player
 * choosing.
 *
 * A bounty held that the world no longer sets, of a kind this build does not know or one its land
 * no longer keeps, is given up: the log without it is written before the attach, which tells the
 * player how many ran out. A failed write fails the join, so the notice follows a landed write and
 * the next join finds nothing more to give up.
 */
export async function joinCharacter(
  character: Character,
  accountId: string,
  connection: ConnectionActor,
  dependencies: ConnectionDependencies,
): Promise<boolean> {
  const outbox = connection.outbox;
  const logger = dependencies.logger;
  try {
    const inventory = await withChest(await dependencies.items.load(character.id), accountId, dependencies);
    const loaded = await dependencies.quests.load(character.id);
    const spawn = resolvedSpawn(character, dependencies.worldRouter);
    const space = dependencies.worldRouter.space(spawn.space)!;
    const { log: quests, retired } = withBountyLands(loaded.quests, space.bountyLands);
    const joined: Character = { ...character, ...spawn, quests, lastSeen: nextLastSeen(character.lastSeen, new Date()) };
    if (loaded.retired + retired > 0) await dependencies.quests.replace(character.id, quests);
    try {
      await dependencies.characters.snapshot(joined);
    } catch (error) {
      logger.warn({ error: String(error), name: character.name, spawn: `${spawn.position.x},${spawn.position.z}` }, 'failed to persist the join');
    }
    const transient = dependencies.worldRouter.takeReturning(character.id);
    space.attach(joined, inventory, outbox, dependencies.worldClock.currentWorldSeconds(), connection.locale, transient, loaded.retired + retired);
    connection.markAttached(character.id, spawn.space, accountId);
    dependencies.worldRouter.characterJoined(accountId, character);
    logger.info({ name: character.name, space: spawn.space }, 'player joined');
    return true;
  } catch (error) {
    logger.error({ error: String(error) }, 'join failed');
    sendCharacterResult(outbox, 'failure', logger);
    return false;
  }
}

/**
 * The inventory with the account's chest. A failed read of the chest is logged and swallowed, and the
 * inventory then has none, so that one row this build cannot decode locks none of the account's
 * characters out, and no save touches the chest.
 */
async function withChest(inventory: Inventory, accountId: string, { items, logger }: Pick<ConnectionDependencies, 'items' | 'logger'>): Promise<Inventory> {
  try {
    return { ...inventory, chest: await items.loadChest(accountId) };
  } catch (error) {
    logger.error({ error: String(error), account_id: accountId }, 'chest read failed');
    return inventory;
  }
}

/**
 * Where the character joins: the saved place when a player can stand there and walk away from it, else
 * the starter sector's spawn. That heals the `(0, 0)` sentinel of a character never played, a space the
 * world no longer has, and a row left inside geometry, or shut in by it, by a content change.
 */
export function resolvedSpawn(character: Character, worldRouter: WorldRouter): LoadedWorld['starterSpawn'] {
  if (worldRouter.space(character.space)?.hasWayOut(character.position) === true) return character;
  return worldRouter.world.starterSpawn;
}

/**
 * The account's characters, each with their level, what they wear, and where they would join now, which the
 * client loads the models for ahead of the join. A failed read of what they wear is logged and swallowed: every
 * character is then listed with nothing on.
 */
export async function sendCharacters(
  outbox: ConnectionOutbox,
  characters: readonly Character[],
  { items, worldRouter, logger }: Pick<ConnectionDependencies, 'items' | 'worldRouter' | 'logger'>,
): Promise<void> {
  let worn = new Map<string, Inventory['equipped']>();
  try {
    worn = await items.loadWorn(characters.map((character) => character.id));
  } catch (error) {
    logger.warn({ error: String(error) }, 'outfits read failed');
  }
  outbox.sendEncoded(
    {
      tag: 'characters',
      payload: {
        characters: characters.map((character) => {
          const { space, position } = resolvedSpawn(character, worldRouter);
          return {
            id: character.id,
            name: character.name,
            people: character.people,
            ...(character.progression.role === undefined ? {} : { role: character.progression.role }),
            level: character.progression.level,
            outfit: outfitOf({ equipped: worn.get(character.id) ?? {} }),
            place: { spaceId: space, ...position },
          };
        }),
      },
    },
    logger,
  );
}

function sendCharacterResult(outbox: ConnectionOutbox, result: CharacterResult, logger: Logger): void {
  outbox.sendEncoded({ tag: 'characterResult', payload: { result } }, logger);
}
