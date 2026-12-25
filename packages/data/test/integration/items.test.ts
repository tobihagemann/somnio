import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newItemId, commonInstance, setPieceItem } from '@somnio/core';
import type { Character, Inventory, ItemInstance } from '@somnio/core';
import { PostgresAccountRepository } from '../../src/repositories/accounts.ts';
import { PostgresCharacterRepository } from '../../src/repositories/characters.ts';
import { RepositoryDecodingError } from '../../src/repositories/errors.ts';
import { bagOf } from '../../../core/test/support/items.ts';
import { PostgresItemRepository } from '../../src/repositories/items.ts';
import { startDatabase } from './support/harness.ts';
import type { DatabaseHarness } from './support/harness.ts';

const NOTHING: Inventory = { coins: 0, equipped: {}, bag: [] };

describe('item repository', () => {
  let harness: DatabaseHarness;
  let accounts: PostgresAccountRepository;
  let characters: PostgresCharacterRepository;
  let items: PostgresItemRepository;
  let counter = 0;

  async function newCharacter(inventory: Inventory = NOTHING): Promise<Character> {
    counter += 1;
    const account = await accounts.create(`item-owner-${counter}@example.com`, 'h');
    return characters.create(account.id, `Owner ${counter}`, 'vigils', inventory);
  }

  /** Stores the inventory through a checkpoint, as the server saves it. */
  async function checkpoint(character: Character, inventory: Inventory): Promise<void> {
    counter += 1;
    expect(await characters.persistCheckpoint({ ...character, lastSeen: new Date(character.lastSeen.getTime() + counter * 1000) }, inventory)).toBe(true);
  }

  beforeAll(async () => {
    harness = await startDatabase();
    accounts = new PostgresAccountRepository(harness.db);
    characters = new PostgresCharacterRepository(harness.db);
    items = new PostgresItemRepository(harness.db);
  });

  afterAll(async () => {
    await harness.stop();
  });

  it('saves and reloads the coins, the items worn in their slots with their affixes and the level each requires, shoulders among them, a bracelet on each bracelet slot, and the bag at its places', async () => {
    const character = await newCharacter();
    const [first, second, third] = [newItemId(), newItemId(), newItemId()].sort();
    const dagger: ItemInstance = { ...commonInstance('dagger'), id: first! };
    const cap: ItemInstance = { ...commonInstance('cap'), id: second! };
    const tunic: ItemInstance = { ...commonInstance('tunic'), id: third! };
    const sword: ItemInstance = {
      ...commonInstance('sword'),
      rarity: 'rare',
      affixes: [
        { affixId: 'damage', value: 2 },
        { affixId: 'swing-speed', value: 5 },
        { affixId: 'steadiness', value: 12 },
      ],
      requiredLevel: 6,
    };
    const amulet: ItemInstance = { ...commonInstance('amulet'), rarity: 'uncommon', affixes: [{ affixId: 'spirit', value: 4 }] };
    const bracelet = commonInstance('bracelet');
    const secondBracelet: ItemInstance = { ...commonInstance('bracelet'), rarity: 'uncommon', affixes: [{ affixId: 'mend-depth', value: 2 }] };
    const shoulders: ItemInstance = {
      ...commonInstance('shoulders'),
      tier: 3,
      rarity: 'uncommon',
      affixes: [{ affixId: 'guard', value: 5 }],
      requiredLevel: 30,
    };
    const inventory: Inventory = {
      coins: 137,
      equipped: { mainHand: sword, neck: amulet, head: cap, shoulders, bracelet1: bracelet, bracelet2: secondBracelet },
      bag: [
        { place: 3, item: tunic },
        { place: 17, item: dagger },
      ],
    };
    await checkpoint(character, inventory);
    expect(await items.load(character.id)).toEqual(inventory);
  });

  it('saves and reloads a weapon in each hand', async () => {
    const character = await newCharacter();
    const inventory: Inventory = { coins: 0, equipped: { mainHand: commonInstance('sword'), offHand: commonInstance('dagger') }, bag: [] };
    await checkpoint(character, inventory);
    expect(await items.load(character.id)).toEqual(inventory);
  });

  it('saves and reloads a set piece with its line', async () => {
    const character = await newCharacter();
    const wimple: ItemInstance = { id: newItemId(), ...setPieceItem('cap', 3, 'healer', 1) };
    const inventory: Inventory = { coins: 0, equipped: { head: wimple }, bag: [] };
    await checkpoint(character, inventory);
    expect(await items.load(character.id)).toEqual(inventory);
  });

  it('loads a set piece saved with rolled lines, one no longer known included, without them, and saves it so', async () => {
    const character = await newCharacter();
    const wimple: ItemInstance = { id: newItemId(), ...setPieceItem('cap', 3, 'healer', 1) };
    await checkpoint(character, { coins: 0, equipped: { head: wimple }, bag: [] });
    await sql`UPDATE items SET affixes = ${JSON.stringify([
      { affixId: 'health', value: 14 },
      { affixId: 'retired-line', value: 3 },
    ])}::jsonb WHERE id = ${wimple.id}`.execute(harness.db);
    const loaded = await items.load(character.id);
    expect(loaded.equipped.head).toEqual(wimple);
    await checkpoint(character, loaded);
    const { rows } = await sql<{ affixes: unknown }>`SELECT affixes FROM items WHERE id = ${wimple.id}`.execute(harness.db);
    expect(rows).toEqual([{ affixes: [] }]);
  });

  it('replaces the items with each checkpoint, an empty one included', async () => {
    const character = await newCharacter({ coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) });
    const moonstone = commonInstance('moonstone');
    await checkpoint(character, { coins: 40, equipped: { offHand: moonstone }, bag: [] });
    expect(await items.load(character.id)).toEqual({ coins: 40, equipped: { offHand: moonstone }, bag: [] });
    await checkpoint(character, NOTHING);
    expect(await items.load(character.id)).toEqual(NOTHING);
  });

  it('rolls a checkpoint back when an item in it fails, leaving the stored items as they were', async () => {
    const kept: Inventory = { coins: 100, equipped: {}, bag: bagOf([commonInstance('cudgel')]) };
    const character = await newCharacter(kept);
    // One id twice violates the primary key after the old rows are deleted and the coins written.
    const twice = commonInstance('dagger');
    await expect(
      characters.persistCheckpoint(
        { ...character, lastSeen: new Date() },
        {
          coins: 5,
          equipped: {},
          bag: [
            { place: 0, item: twice },
            { place: 1, item: twice },
          ],
        },
      ),
    ).rejects.toThrow();
    expect(await items.load(character.id)).toEqual(kept);
  });

  it('loads what each of two characters wears apart, with none of what lies in their bags', async () => {
    const sword = commonInstance('sword');
    const wimple: ItemInstance = { id: newItemId(), ...setPieceItem('cap', 3, 'healer', 1) };
    const tunic = commonInstance('tunic');
    const armed = await newCharacter({ coins: 0, equipped: { mainHand: sword, head: wimple }, bag: bagOf([commonInstance('dagger')]) });
    const clothed = await newCharacter({ coins: 0, equipped: { chest: tunic }, bag: bagOf([commonInstance('boots')]) });
    await newCharacter({ coins: 0, equipped: { mainHand: commonInstance('cudgel') }, bag: [] });
    expect(await items.loadWorn([armed.id, clothed.id])).toEqual(
      new Map([
        [armed.id, { mainHand: sword, head: wimple }],
        [clothed.id, { chest: tunic }],
      ]),
    );
  });

  it('loads nothing worn for no characters', async () => {
    expect(await items.loadWorn([])).toEqual(new Map());
  });

  it.each([
    [
      'two items worn in one slot',
      sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, required_level, equipped_slot)
      SELECT gen_random_uuid(), id, 'dagger', 1, 'common', '[]', 1, 'mainHand' FROM characters WHERE name = 'Odd'`,
    ],
    ['coins below zero', sql`UPDATE characters SET coins = -1 WHERE name = 'Odd'`],
    ['a tier past the fifth', sql`UPDATE items SET tier = 6 FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    ['no required level', sql`UPDATE items SET required_level = NULL FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    [
      'a required level below the first',
      sql`UPDATE items SET required_level = 0 FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
    [
      'a required level past the cap',
      sql`UPDATE items SET required_level = 31 FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
    ['an unknown rarity', sql`UPDATE items SET rarity = 'legendary' FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    ['an epic without a line', sql`UPDATE items SET rarity = 'epic' FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    ['a line on an item not epic', sql`UPDATE items SET line = 'healer' FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    [
      'an unknown line',
      sql`UPDATE items SET rarity = 'epic', line = 'rogue' FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
    ['an unknown slot', sql`UPDATE items SET equipped_slot = 'charm' FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`],
    [
      'a bag place past the bag',
      sql`UPDATE items SET equipped_slot = NULL, bag_place = 24 FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
    [
      'two items at one bag place',
      sql`INSERT INTO items (id, character_id, base_id, tier, rarity, affixes, required_level, bag_place)
      SELECT gen_random_uuid(), id, 'dagger', 1, 'common', '[]', 1, place FROM characters, (VALUES (5), (5)) AS places (place) WHERE name = 'Odd'`,
    ],
    [
      'an item both worn and in the bag',
      sql`UPDATE items SET bag_place = 0 FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
    [
      'an item neither worn nor in the bag',
      sql`UPDATE items SET equipped_slot = NULL FROM characters WHERE characters.id = items.character_id AND characters.name = 'Odd'`,
    ],
  ])('refuses %s through the constraints', async (_label, corrupt) => {
    const account = await accounts.create(`odd-${crypto.randomUUID().slice(0, 6)}@example.com`, 'h');
    await characters.create(account.id, 'Odd', 'vigils', { coins: 0, equipped: { mainHand: commonInstance('cudgel') }, bag: [] });
    await expect(corrupt.execute(harness.db)).rejects.toThrow();
    await sql`DELETE FROM characters WHERE name = 'Odd'`.execute(harness.db);
  });

  it.each([
    ['a base', sql`UPDATE items SET base_id = 'lantern'`],
    ['an affix', sql`UPDATE items SET affixes = '[{"affixId": "luck", "value": 3}]'`],
    ['a value that is no whole number', sql`UPDATE items SET affixes = '[{"affixId": "damage", "value": 1.5}]'`],
    ['an item worn in a slot its base does not fit', sql`UPDATE items SET equipped_slot = 'head'`],
    ['a bracelet worn round the neck', sql`UPDATE items SET base_id = 'bracelet', equipped_slot = 'neck'`],
    ['a set piece at a tier no set is made at', sql`UPDATE items SET base_id = 'cap', tier = 2, equipped_slot = 'head', rarity = 'epic', line = 'healer'`],
    ['a set piece of a base no set is made of', sql`UPDATE items SET tier = 3, rarity = 'epic', line = 'healer'`],
  ])('throws on %s it does not know', async (_label, corrupt) => {
    const character = await newCharacter({ coins: 0, equipped: { mainHand: commonInstance('cudgel') }, bag: [] });
    await sql`${corrupt} WHERE character_id = ${character.id}`.execute(harness.db);
    await expect(items.load(character.id)).rejects.toThrow(RepositoryDecodingError);
    await expect(items.loadWorn([character.id])).rejects.toThrow(RepositoryDecodingError);
  });
});
