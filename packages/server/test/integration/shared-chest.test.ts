import { isDeepStrictEqual } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EQUIP_SLOTS, SOMNIO_PROTOCOL_CONSTANTS } from '@somnio/protocol';
import { OUTDOOR_SPACE_ID, SHARED_LOOT_SECONDS, commonInstance, countOf, knownItem, ownedItems, seededSequence, wearOf } from '@somnio/core';
import type { Character, Chest, Inventory, ItemInstance } from '@somnio/core';
import { PostgresAccountRepository, PostgresCharacterRepository, PostgresItemRepository } from '@somnio/data';
import type { SomnioDatabase } from '@somnio/data';
import { bagOf } from '../../../core/test/support/items.ts';
import { ConnectionActor } from '../../src/connection/connectionActor.ts';
import { joinCharacter } from '../../src/handlers/characters.ts';
import { payloads } from '../support/combat.ts';
import { recordingOutbox } from '../support/frames.ts';
import { attachPlayer, makeNPC, makeSector, makeWorld } from '../support/sectorFactory.ts';
import { RepositoryFailure } from '../support/stubRepositories.ts';
import { emailFor, makeDatabaseDependencies, startDatabase, uniqueName } from './support/harness.ts';
import type { DatabaseHarness } from './support/harness.ts';

const MERCUS = 'npc:Field/mercus';
const MARKET = 'npc:Field/market';
const CHEST = 'fixture:Field/chest';
const FIELD = makeSector('Field', {
  npcs: [makeNPC('mercus', { x: 5, z: 4 }, {}, 'shopkeeper'), makeNPC('market', { x: 4, z: 4 }, {}, 'market')],
  placements: [{ id: 'chest-1', modelId: 'board', x: 6, z: 4, yaw: 0, elevation: 0 }],
  fixtures: [{ id: 'chest', placement: 'chest-1', service: 'chest' }],
});
/** In speaking distance of the shopkeeper, the market keeper, and the chest. */
const AT_MERCUS = { x: 5, z: 5 };
const NOTHING: Inventory = { coins: 0, equipped: {}, bag: [] };
const EMPTY_CHEST: Chest = { shelves: 1, items: [] };

let harness: DatabaseHarness;

beforeAll(async () => {
  harness = await startDatabase();
});
afterAll(async () => {
  await harness.stop();
});

/** Lets every settled write's continuation run, however many awaits deep. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

interface ParkedWrite {
  land: () => Promise<void>;
  fail: () => void;
}

/**
 * Writes each checkpoint only once the test lands it by hand, so it can be as late as the test likes.
 * One that lands is compared at once with the rows it left, and what differs is noted in `wrong`,
 * since a writer's caller never sees a failure.
 */
class LateCharacterRepository extends PostgresCharacterRepository {
  readonly parked: ParkedWrite[] = [];
  readonly wrong: string[] = [];
  landed = 0;
  private readonly rows: SomnioDatabase;

  constructor(db: SomnioDatabase) {
    super(db);
    this.rows = db;
  }

  override persistCheckpoint(character: Character, inventory: Inventory): Promise<boolean> {
    return new Promise((resolve, reject) => {
      this.parked.push({
        land: async () => {
          try {
            const written = await super.persistCheckpoint(character, inventory);
            if (!written) this.wrong.push(`the save of ${character.name} was skipped as stale`);
            else if (!isDeepStrictEqual(await savedInventory(this.rows, character.id), inventory)) this.wrong.push(`the rows of ${character.name} differ`);
            this.landed += 1;
            resolve(written);
          } catch (error) {
            this.wrong.push(String(error));
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        },
        fail: () => reject(new RepositoryFailure()),
      });
    });
  }
}

/** What the character carries as saved, with their account's chest. */
async function savedInventory(db: SomnioDatabase, characterId: string): Promise<Inventory> {
  const items = new PostgresItemRepository(db);
  const { account_id: accountId } = await db.selectFrom('characters').select('account_id').where('id', '=', characterId).executeTakeFirstOrThrow();
  return { ...(await items.load(characterId)), chest: await items.loadChest(accountId) };
}

/** A field with a shopkeeper, a market keeper, and a chest, over a repository whose checkpoints land late, and an account with two characters. */
async function field(kits: readonly [Inventory, Inventory], chest: Chest) {
  const clock = { ms: 0 };
  const characters = new LateCharacterRepository(harness.db);
  const dependencies = makeDatabaseDependencies(harness.db, undefined, { world: makeWorld([FIELD]), characters, now: () => clock.ms });
  const router = dependencies.worldRouter;
  const space = router.space(OUTDOOR_SPACE_ID)!;

  /** An account of characters who stand at the shopkeeper, each with their kit, saved as a character played before is. */
  const createAccount = async (kitted: readonly Inventory[], withChest: Chest) => {
    const account = await new PostgresAccountRepository(harness.db).create(emailFor(uniqueName('chest')), 'unused-hash');
    const saved = new PostgresCharacterRepository(harness.db);
    const ids: string[] = [];
    for (const kit of kitted) {
      const created = await saved.create(account.id, uniqueName('chest'), 'vigils', NOTHING);
      await saved.persistCheckpoint({ ...created, space: OUTDOOR_SPACE_ID, position: AT_MERCUS, lastSeen: new Date() }, { ...kit, chest: withChest });
      ids.push(created.id);
    }
    return { accountId: account.id, ids };
  };
  const { accountId, ids } = await createAccount(kits, chest);

  /** Whether the account could log in now. It is left as it was. */
  const isFree = () => {
    const free = router.register(new ConnectionActor(dependencies), accountId);
    if (free) router.unregister(accountId);
    return free;
  };

  const join = async (id: string) => {
    const connection = new ConnectionActor(dependencies);
    const { sent } = recordingOutbox(connection.outbox);
    expect(router.register(connection, accountId)).toBe(true);
    const character = (await characters.findByAccount(accountId)).find((each) => each.id === id)!;
    expect(await joinCharacter(character, accountId, connection, dependencies)).toBe(true);
    const inventory = () => space.snapshotForPlayer(id)!.inventory;
    return { id, connection, sent, inventory };
  };

  return { clock, characters, router, space, accountId, ids, createAccount, isFree, join };
}

describe("an account's next character, after one whose last save failed", () => {
  it.each([
    ['with a periodic save under way and slow', false],
    ['with a periodic save waiting behind a slow one of a throw', true],
  ])('reads the chest only once that is over, %s, and their own saves land', async (_label, waiting) => {
    const [stored, brought, thrown] = [commonInstance('sword'), commonInstance('tunic'), commonInstance('dagger')];
    const chest: Chest = { shelves: 2, items: [{ shelf: 0, place: 0, item: stored }] };
    const f = await field(
      [
        { ...NOTHING, bag: bagOf([thrown]) },
        { ...NOTHING, bag: bagOf([brought]) },
      ],
      chest,
    );
    const leaver = await f.join(f.ids[0]!);
    if (waiting) f.space.handleDropItem(thrown.id, 90, leaver.id);
    const pass = f.router.checkpointAll();
    const left = leaver.connection.drainForShutdown();
    await settle();
    expect([f.characters.parked.length, f.isFree()]).toEqual([1, false]);
    await f.characters.parked.shift()!.land();
    await settle();
    expect([f.characters.parked.length, f.isFree()]).toEqual([1, false]);
    f.characters.parked.shift()!.fail();
    await Promise.all([left, pass]);

    const next = await f.join(f.ids[1]!);
    expect(next.inventory().chest).toEqual(chest);
    f.space.handlePutInChest(CHEST, brought.id, 1, 5, next.id);
    const nextPass = f.router.checkpointAll();
    expect(f.characters.parked).toHaveLength(1);
    await f.characters.parked.shift()!.land();
    await nextPass;
    expect(f.characters.wrong).toEqual([]);
    expect(await savedInventory(harness.db, next.id)).toEqual({
      ...NOTHING,
      chest: { shelves: 2, items: [...chest.items, { shelf: 1, place: 5, item: brought }] },
    });
    expect((await savedInventory(harness.db, leaver.id)).bag).toEqual(waiting ? [] : bagOf([thrown]));
  });
});

/** What an item is, whatever id it goes by: ids change as items are thrown, taken, and stacked. */
function contentKey(item: ItemInstance): string {
  return JSON.stringify([item.baseId, item.tier, item.rarity, item.line ?? null, item.affixes, item.requiredLevel, wearOf(item)]);
}

/** How many of each content there are. */
class Tally {
  private readonly counts = new Map<string, number>();

  add(items: readonly ItemInstance[], sign: 1 | -1 = 1): this {
    for (const item of items) this.counts.set(contentKey(item), (this.counts.get(contentKey(item)) ?? 0) + sign * countOf(item));
    return this;
  }

  toString(): string {
    return JSON.stringify([...this.counts].filter(([, count]) => count !== 0).sort(([a], [b]) => (a < b ? -1 : 1)));
  }
}

const everythingIn = (inventory: Inventory): ItemInstance[] => [...ownedItems(inventory), ...(inventory.chest?.items ?? []).map(({ item }) => item)];

describe('an item', () => {
  const ACTIONS = 400;

  /**
   * Two characters of one account take turns at the shopkeeper, the market, and the chest beside a
   * friend of another account, and do at random whatever moves an item, while the checkpoints land
   * late and in any order between the accounts. The tally is kept from what was brought in or bought
   * and what is known to have gone: the fireworks lit, what a throw left lying too long, and what the
   * shopkeeper held for someone who left him.
   */
  it.each([1, 2, 3])('is neither lost nor doubled by any run of puts, takes, throws, sales, and switches of character (seed %i)', async (seed) => {
    const random = seededSequence(seed);
    const pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(random() * from.length)];
    const newItem = (): ItemInstance => {
      const made = commonInstance(pick(['sword', 'tunic', 'cap', 'fireworks'] as const)!);
      if (made.baseId === 'fireworks') return { ...made, count: 2 + Math.floor(random() * 19) };
      const wear = Math.floor(random() * 4) * 30;
      return { ...made, rarity: 'rare', affixes: [{ affixId: 'health', value: 1 + Math.floor(random() * 5) }], ...(wear === 0 ? {} : { wear }) };
    };
    const kit = (count: number): Inventory => ({ ...NOTHING, coins: 1_000_000, bag: bagOf(Array.from({ length: count }, newItem)) });
    const kits = [kit(10), kit(6)] as const;
    const f = await field(kits, EMPTY_CHEST);
    const friendKit = kit(4);
    const friendAccount = await f.createAccount([friendKit], EMPTY_CHEST);
    const friendCharacter = (await f.characters.findByAccount(friendAccount.accountId))[0]!;
    const friend = { id: friendCharacter.id, ...recordingOutbox() };
    attachPlayer(f.space, AT_MERCUS, friendCharacter.name, {
      outbox: friend.outbox,
      character: friendCharacter,
      inventory: { ...friendKit, chest: EMPTY_CHEST },
    });

    const tally = new Tally().add([...kits, friendKit].flatMap(everythingIn));
    const lying = new Map<string, ItemInstance>();
    let sold: ItemInstance[] = [];
    let shelves = 1;
    let playing = await f.join(f.ids[0]!);
    let absent = await savedInventory(harness.db, f.ids[1]!);
    let pass: Promise<void> | undefined;
    const broken: string[] = [];
    const inventoryOf = (id: string) => f.space.snapshotForPlayer(id)!.inventory;
    const landOne = async () => {
      await f.characters.parked.splice(Math.floor(random() * f.characters.parked.length), 1)[0]?.land();
      await settle();
    };
    const leaveTheShop = () => {
      tally.add(sold, -1);
      sold = [];
    };
    const anyone = () => pick([playing.id, friend.id])!;
    /** Has the playing dreamer ask for something, and answers whether that changed what they carry or keep. */
    const asks = (request: (id: string) => void): boolean => {
      const before = playing.inventory();
      request(playing.id);
      return playing.inventory() !== before;
    };
    const shelf = () => Math.floor(random() * shelves);
    const place = () => Math.floor(random() * SOMNIO_PROTOCOL_CONSTANTS.chestShelfPlaces);

    /** Each answers whether it did anything. */
    const actions: Record<string, () => boolean | Promise<boolean>> = {
      buyGood: () => {
        f.space.handleAskGoods(MERCUS, playing.id);
        const good = pick(payloads(playing.sent, 'goods').at(-1)!.goods)!;
        const done = everythingIn(playing.inventory()).length < 30 && asks((id) => f.space.handleBuy(MERCUS, good.id, id));
        if (done) tally.add([knownItem(good)!]);
        return done;
      },
      buyWare: () => {
        const count = 1 + Math.floor(random() * SOMNIO_PROTOCOL_CONSTANTS.maxStack);
        const done = everythingIn(playing.inventory()).length < 30 && asks((id) => f.space.handleBuyWare(MARKET, 'fireworks', count, id));
        if (done) tally.add([{ ...commonInstance('fireworks'), count }]);
        return done;
      },
      light: () => {
        const item = pick(playing.inventory().bag)?.item;
        const done = item !== undefined && asks((id) => f.space.handleUseItem(item.id, id));
        if (done) tally.add([commonInstance('fireworks')], -1);
        return done;
      },
      put: () => {
        const item = pick(playing.inventory().bag)?.item;
        return item !== undefined && asks((id) => f.space.handlePutInChest(CHEST, item.id, shelf(), place(), id));
      },
      moveInChest: () => {
        const item = pick(playing.inventory().chest!.items)?.item;
        return item !== undefined && asks((id) => f.space.handlePutInChest(CHEST, item.id, shelf(), place(), id));
      },
      take: () => {
        const item = pick(playing.inventory().chest!.items)?.item;
        return item !== undefined && asks((id) => f.space.handleTakeFromChest(CHEST, item.id, undefined, id));
      },
      buyShelf: () => {
        const done = random() < 0.2 && asks((id) => f.space.handleBuyShelf(CHEST, shelves, id));
        if (done) shelves += 1;
        return done;
      },
      throwDown: () => {
        const id = anyone();
        const item = pick(ownedItems(inventoryOf(id)));
        if (item === undefined) return false;
        const seen = payloads(friend.sent, 'loot').length;
        f.space.handleDropItem(item.id, random() * 360, id);
        for (const { lootId } of payloads(friend.sent, 'loot').slice(seen)) lying.set(lootId, item);
        return payloads(friend.sent, 'loot').length > seen;
      },
      pickUp: () => {
        const lootId = pick([...lying.keys()]);
        if (lootId === undefined) return false;
        f.space.handlePickUp(lootId, anyone());
        return payloads(friend.sent, 'lootGone').some((gone) => gone.lootId === lootId) && lying.delete(lootId);
      },
      expire: () => {
        if (random() > 0.3 || lying.size === 0) return false;
        f.clock.ms += SHARED_LOOT_SECONDS * 1000;
        f.space.step(0);
        tally.add([...lying.values()], -1);
        lying.clear();
        return true;
      },
      wear: () => {
        const id = anyone();
        const before = inventoryOf(id);
        const item = pick(ownedItems(before));
        if (item === undefined) return false;
        const slot = EQUIP_SLOTS.find((worn) => before.equipped[worn] === item);
        if (slot === undefined) f.space.handleEquip(item.id, undefined, id);
        else f.space.handleUnequip(slot, id);
        return inventoryOf(id) !== before;
      },
      sell: () => {
        const item = pick(playing.inventory().bag)?.item;
        if (item === undefined) return false;
        f.space.handleSell(MERCUS, item.id, playing.id);
        if (playing.inventory().bag.some((bagged) => bagged.item.id === item.id)) return false;
        sold.push(item);
        tally.add(sold.splice(0, Math.max(0, sold.length - SOMNIO_PROTOCOL_CONSTANTS.maxBuyBackItems)), -1);
        return true;
      },
      buyBack: () => {
        const item = pick(sold);
        if (item === undefined) return false;
        const before = playing.inventory();
        f.space.handleBuyBack(MERCUS, item.id, playing.id);
        if (playing.inventory() === before) return false;
        sold = sold.filter((held) => held !== item);
        return true;
      },
      checkpoint: () => {
        if (pass !== undefined) return false;
        pass = f.router.checkpointAll().finally(() => (pass = undefined));
        return true;
      },
      land: async () => {
        const landed = f.characters.landed;
        await landOne();
        return f.characters.landed > landed;
      },
      switchCharacter: async () => {
        if (random() > 0.4) return false;
        let left = false;
        const leaving = playing.connection.drainForShutdown().finally(() => (left = true));
        leaveTheShop();
        await settle();
        while (!left) {
          if (f.isFree()) broken.push('the account was let go before its last save had landed');
          await landOne();
        }
        await leaving;
        const leaver = playing.id;
        playing = await f.join(f.ids.find((id) => id !== leaver)!);
        absent = await savedInventory(harness.db, leaver);
        return true;
      },
    };

    const counts = Object.fromEntries(Object.keys(actions).map((name) => [name, 0]));
    const check = (when: string, inventories: readonly Inventory[]) => {
      const live = new Tally().add([...inventories.flatMap(everythingIn), ...lying.values(), ...sold]);
      if (live.toString() !== tally.toString()) broken.push(`${when}: ${live.toString()} for ${tally.toString()}`);
      if (inventories.some(({ chest }) => chest !== undefined && chest.shelves !== shelves)) broken.push(`${when}: a shelf bought is missing`);
    };
    for (let step = 0; step < ACTIONS && broken.length === 0; step += 1) {
      const name = pick(Object.keys(actions))!;
      if (await actions[name]!()) counts[name]! += 1;
      check(`step ${step}, ${name}`, [playing.inventory(), withoutChest(absent), withoutChest(inventoryOf(friend.id))]);
    }
    expect(broken).toEqual([]);

    // Everything settled and saved, then read again.
    const left = playing.connection.drainForShutdown();
    leaveTheShop();
    const lastPass = f.router.checkpointAll();
    await settle();
    while (f.characters.parked.length > 0) await landOne();
    await Promise.all([left, lastPass, pass]);
    const [first, second, third] = [
      await savedInventory(harness.db, f.ids[0]!),
      await savedInventory(harness.db, f.ids[1]!),
      await savedInventory(harness.db, friend.id),
    ];
    check('at the end, as saved', [first, withoutChest(second), withoutChest(third)]);
    expect([broken, f.characters.wrong]).toEqual([[], []]);
    expect(Object.entries(counts).filter(([, count]) => count === 0)).toEqual([]);

    expect(await f.characters.delete(f.accountId, f.ids[0]!)).toBe(true);
    expect((await savedInventory(harness.db, f.ids[1]!)).chest).toEqual(second.chest);
  });
});

/** The inventory alone, for a tally that counts the chest by another. */
function withoutChest({ coins, equipped, bag }: Inventory): Inventory {
  return { coins, equipped, bag };
}
