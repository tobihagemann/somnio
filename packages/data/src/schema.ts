import type { ColumnType, Generated } from 'kysely';

// The Postgres schema, as the migrations create it. `Generated<>` marks columns Postgres fills
// (defaults and the generated `*_normalized` columns), so inserts may omit them. Positions are meters
// in the character's space; facing is degrees, 0 = south, 90 = east.

export interface AccountsTable {
  id: string;
  password_hash: string;
  email: string;
  email_normalized: Generated<string>;
  created_at: Generated<Date>;
  /** How many shelves the chest of the account's characters has, from 1 to 5. */
  chest_shelves: Generated<number>;
}

export interface CharactersTable {
  id: string;
  account_id: string;
  name: string;
  name_normalized: Generated<string>;
  people: string;
  space: string;
  position_x: number;
  position_z: number;
  facing: number;
  health_current: number;
  health_max: number;
  balance_current: number;
  balance_max: number;
  spirit_current: number;
  spirit_max: number;
  last_seen: Date;
  name_skeleton: string;
  role: string | null;
  coins: number;
  level: number;
  /** The experience gathered since reaching `level`. */
  experience: number;
  /** The path in use, from level 10. */
  spec: string | null;
  /** The ground explored, a sector's name to its cells as base64: written as JSON text, read back parsed. */
  seen_ground: ColumnType<unknown, string, string>;
}

/** A talent a character holds, at the rank they hold it. */
export interface CharacterTalentsTable {
  character_id: string;
  talent_id: string;
  rank: number;
}

/** A place of a bar a character began, by its key (`own`, or a path's id): the ability it holds, or none. */
export interface CharacterBarsTable {
  character_id: string;
  bar_key: string;
  place: number;
  ability_id: string | null;
}

/** One of a character's counts toward a likelier drop: `rare`, or `set:` and a boss's kind. A count with no row is 0. */
export interface CharacterLuckTable {
  character_id: string;
  key: string;
  misses: number;
}

/**
 * One item. A character's is worn in `equipped_slot`, or lies at `bag_place` in their bag, exactly one
 * of the two set. An account's lies at `chest_place` in the chest its characters share, and is no
 * character's.
 */
export interface ItemsTable {
  id: string;
  character_id: string | null;
  account_id: string | null;
  base_id: string;
  tier: number;
  rarity: string;
  /** The role whose set the item is a piece of, set exactly on an epic. */
  line: string | null;
  /** The rolled affixes as `[{affixId, value}]`: written as JSON text, read back parsed. */
  affixes: ColumnType<unknown, string, string>;
  equipped_slot: string | null;
  bag_place: number | null;
  /** The place in the chest, counted from 0 through each shelf in turn. */
  chest_place: number | null;
  /** The level a dreamer must reach to put the item on, from 1 to 30. */
  required_level: number;
  /** The condition worn off, in percent. */
  wear: Generated<number>;
  /** How many the stack holds, 1 for an item that does not stack. */
  count: Generated<number>;
}

/** A quest a character holds (`active`) or turned in (`done`), at `place` in the list of its state. */
export interface CharacterQuestsTable {
  character_id: string;
  quest_id: string;
  state: string;
  place: number;
  /** What was done toward each objective, set while `active`: written as JSON text, read back parsed. */
  progress: ColumnType<unknown, string | null, string | null>;
  /** The things of the land handled for it, by id, set for a quest held that has any: written as JSON text, read back parsed. */
  handled: ColumnType<unknown, string | null, string | null>;
  /** A bounty's generated definition, set for a bounty alone: written as JSON text, read back parsed. */
  definition: ColumnType<unknown, string | null, string | null>;
}

/** One of a character's bounties of the day, taken or not, at `place` among them. */
export interface CharacterBountiesTable {
  character_id: string;
  place: number;
  /** What the bounty is, as it was chosen: written as JSON text, read back parsed. */
  definition: ColumnType<unknown, string, string>;
}

export interface SessionsTable {
  token_digest: string;
  account_id: string;
  created_at: Generated<Date>;
  expires_at: Date;
}

export interface Database {
  accounts: AccountsTable;
  characters: CharactersTable;
  character_talents: CharacterTalentsTable;
  character_bars: CharacterBarsTable;
  character_luck: CharacterLuckTable;
  items: ItemsTable;
  character_quests: CharacterQuestsTable;
  character_bounties: CharacterBountiesTable;
  sessions: SessionsTable;
}
