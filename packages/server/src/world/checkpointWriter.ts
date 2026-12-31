import type { CharacterRepository } from '@somnio/data';
import type { Logger } from '../logging.ts';
import type { PlayerCheckpoint } from './spaceActor.ts';

/** Which writer saved a checkpoint, as its failure record names it. */
export const CHECKPOINT_ORIGINS = ['periodic', 'disconnect', 'drop'] as const;
export type CheckpointOrigin = (typeof CHECKPOINT_ORIGINS)[number];

/** Who asked for a checkpoint, and the space it was taken in. */
export interface CheckpointContext {
  origin: CheckpointOrigin;
  space: string;
}

/**
 * Writes a checkpoint through `persistCheckpoint`'s single transaction. Three writers save a
 * player's checkpoint: the periodic pass (`'periodic'`) and a throw to the ground (`'drop'`), both
 * through `CheckpointSaves`, and a disconnect's exit path (`'disconnect'`). Each snapshot's
 * `lastSeen` is strictly later than the player's last one, and the `last_seen` guard skips any write
 * no newer than the row. So whichever order they commit in, the newest snapshot stands, and no
 * character row lands beside another snapshot's inventory. A failed write is logged and swallowed, so
 * no writer's caller sees it.
 */
export async function persistPlayerCheckpoint(
  snapshot: PlayerCheckpoint,
  characters: CharacterRepository,
  logger: Logger,
  context: CheckpointContext,
): Promise<void> {
  try {
    await characters.persistCheckpoint(snapshot.character, snapshot.inventory);
  } catch (error) {
    logger.error({ error: String(error), character_id: snapshot.character.id, ...context }, 'failed to persist player snapshot');
  }
}

interface PendingSave {
  snapshot: PlayerCheckpoint;
  context: CheckpointContext;
  /** Resolves through `end`, once this snapshot, or one that took its place, is written, fails, or is dropped. */
  ended: Promise<void>;
  end: () => void;
}

interface CheckpointLane {
  /** The latest snapshot asked for while a write is in flight, which replaces any asked for before it. */
  pending: PendingSave | undefined;
  /** Settles once no write is in flight and none is pending. */
  settled: Promise<void>;
}

/**
 * The saves of the dreamers in the world, periodic ones and those a throw to the ground asks for, at
 * most one in flight per character, keyed by character id so every space a dreamer passes through
 * shares one lane. A save asked for while one is in flight waits in a single pending slot, which a
 * later request replaces, and is written once the one in flight settles, failed or not. So a loop of
 * throws and pick-ups queues at most two writes per dreamer rather than one per frame.
 *
 * An account is let go only once its character's lane is settled (`settle`). The account's chest is
 * saved with whichever character plays, and the `last_seen` guard compares a character's row with that
 * character alone, so a write still under way then could put an older chest over the one the account's
 * next character has read. One the pool's timeouts gave up on may still commit, which
 * `CharacterRepository.findByAccount` waits for before the next join where it writes the chest.
 */
export class CheckpointSaves {
  private readonly lanes = new Map<string, CheckpointLane>();
  private readonly characters: CharacterRepository;
  private readonly logger: Logger;

  constructor(characters: CharacterRepository, logger: Logger) {
    this.characters = characters;
    this.logger = logger;
  }

  /**
   * Writes the snapshot now, or once the write in flight for the character settles. The promise
   * resolves once this snapshot, or a newer one that took its place, is written, fails, or is dropped
   * by `settle`. It does not wait for the lane to be idle, which a dreamer who throws without a pause
   * could put off for good. Never awaited by gameplay.
   */
  request(snapshot: PlayerCheckpoint, context: CheckpointContext): Promise<void> {
    const id = snapshot.character.id;
    const lane = this.lanes.get(id);
    const pending = lane?.pending === undefined ? pendingSave(snapshot, context) : { ...lane.pending, snapshot, context };
    if (lane !== undefined) lane.pending = pending;
    else {
      const fresh: CheckpointLane = { pending, settled: Promise.resolve() };
      this.lanes.set(id, fresh);
      fresh.settled = this.drain(id, fresh);
    }
    return pending.ended;
  }

  /** Drops the character's pending snapshot and resolves once the write in flight has settled, whoever asked for either. */
  async settle(characterId: string): Promise<void> {
    const lane = this.lanes.get(characterId);
    if (lane === undefined) return;
    lane.pending?.end();
    lane.pending = undefined;
    await lane.settled;
  }

  private async drain(id: string, lane: CheckpointLane): Promise<void> {
    while (lane.pending !== undefined) {
      const { snapshot, context, end } = lane.pending;
      lane.pending = undefined;
      await persistPlayerCheckpoint(snapshot, this.characters, this.logger, context);
      end();
    }
    this.lanes.delete(id);
  }
}

function pendingSave(snapshot: PlayerCheckpoint, context: CheckpointContext): PendingSave {
  let end = (): void => {};
  const ended = new Promise<void>((resolve) => (end = resolve));
  return { snapshot, context, ended, end };
}
