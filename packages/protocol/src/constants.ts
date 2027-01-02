/**
 * The wire protocol's fixed numbers, pinned to literals by the protocol codec suite so a value
 * cannot drift with the tests still green.
 */
export const SOMNIO_PROTOCOL_CONSTANTS = {
  /**
   * The client holds the one the server sends to strict equality: a mismatch in either direction rejects the
   * connection rather than degrading it. Bump it when the wire breaks.
   */
  helloVersion: 51,
  maxFrameLength: 1 << 20,

  /** UTF-8 byte cap for `email` on login/registration, for a character's name, for item ids, and for the record ids inside a sector. */
  maxIdentifierUTF8Bytes: 64,
  /** UTF-8 byte cap for `password`. */
  maxPasswordUTF8Bytes: 128,
  /** Minimum UTF-8 byte floor for a registration password. */
  minPasswordUTF8Bytes: 8,
  /** UTF-8 byte cap for chat and admin-say text. */
  maxSayUTF8Bytes: 256,
  /**
   * UTF-8 cap for `redeemSession`/`revokeSession` tokens. A base64url 256-bit token is 43
   * characters, so this is headroom; the point is that a tampered or oversized value in
   * `localStorage` is refused here instead of costing a round trip.
   */
  maxSessionTokenUTF8Bytes: 256,
  /** UTF-8 byte cap for a runtime entity id or a carrier id, which for an NPC or a fixture embeds its sector's name. */
  maxEntityIdUTF8Bytes: 320,
  /**
   * UTF-8 byte cap for a sector's name, which is also an interior's space id. It keeps
   * `fixture:<sector>/<id>`, the longer of a fixture's and an NPC's carrier ids, inside
   * `maxEntityIdUTF8Bytes` with a record id at the identifier cap, and no sector file reaches it: a
   * 255-byte file name leaves 241 for the stem of a `.somnio-sector`.
   */
  maxSectorNameUTF8Bytes: 247,
  /**
   * UTF-8 byte cap for a quest's id. A bounty's names its day, its land's sector, the kind of
   * nightmare, and what it asks (`bounty:<day>:<land>:<kind>:<objective>`), which at the longest a
   * day, a sector name, and a kind id can be comes to 339 bytes.
   */
  maxQuestIdUTF8Bytes: 352,

  /** Bound on the absolute value of any coordinate, in meters. */
  maxCoordinateMeters: 10_000,
  /** Bound on a sector's width and depth, in meters. */
  maxSectorExtentMeters: 512,
  maxSectorPlacements: 4096,
  /** The most lanes a boss's beach has. */
  maxTelegraphLanes: 8,
  maxSectorBlockers: 4096,
  maxSectorDoors: 4096,
  maxSectorFixtures: 4096,
  maxSectorThings: 4096,
  maxSectorSights: 256,
  /** The ground marks of one sector, and the points of all of them together, both capped before any mark is decoded. */
  maxSectorGroundMarks: 512,
  maxSectorGroundPoints: 8192,
  /**
   * How wide every ground mark's edge fades, centered on the edge. One constant rather than a value
   * per mark, so no mark can be painted with a hard edge.
   */
  markFeatherMeters: 0.6,
  /** The most the noise that breaks a mark's edge moves it, past the feather. */
  markEdgeNoiseMeters: 0.375,
  /** The widest a stroke mark may be painted, either side of its line; a small sector caps it lower. */
  maxMarkStrokeRadiusMeters: 10,
  /** The most Healers who hold one raise at once, which bounds the list a `raising` frame names. */
  maxRaiseHealers: 32,
  /** The most items a dreamer's bag holds, which bounds the bag an `inventory` frame carries. */
  maxBagItems: 24,
  /** The most items one stack holds, which bounds the count an item carries. */
  maxStack: 20,
  /** The most places one seat offers, those of a seat that runs round something, as a well's step does, which bounds the place a seat names. */
  maxSeatPlaces: 24,
  /** The most entries one place of a seat has, a one-place seat's ring of eight, which bounds the entry a `stand` names. */
  maxSeatEntries: 8,
  /** The quarter turns of a whole turn, which bounds the turn a sitter's body takes on the spot, counted from the way they sat. */
  seatTurns: 4,
  /** The most items the shopkeeper holds for a dreamer to buy back, which bounds the list an `inventory` frame carries. */
  maxBuyBackItems: 24,
  /** The most goods a trader shows a dreamer a day, which bounds the list a `goods` frame carries. */
  maxDayGoods: 6,
  /** The most shelves an account's chest has, and the places of each, which bound the items a `chest` frame carries. */
  maxChestShelves: 5,
  chestShelfPlaces: 24,
  /** The most quests a dreamer holds at once, which bounds the held quests a `quests` frame carries. */
  maxActiveQuests: 10,
  /** The most objectives one quest asks for, generous over the three the most asks for now. */
  maxQuestObjectives: 8,
  /** The most things one held quest names as handled, generous over the five the most asks for now. */
  maxHandledThings: 32,
  /** The most arms one signpost has. */
  maxSightArms: 8,
  /** The most further placements one thing changes with it, generous over the three a sluice wets. */
  maxThingAlso: 16,
  /** The most turned-in quests a `quests` frame names, generous over the quests there are. */
  maxDoneQuests: 256,
  /** How many bounties a day chooses for a dreamer, which are all they take that day. */
  maxBounties: 3,
  /** The most stat lines an item carries, generous over the four a rare item rolls. */
  maxItemAffixes: 8,
  /** The most talents a `progression` frame carries, generous over the talents there are. */
  maxTalents: 128,
  /** The places of a bar, one for each of slots 2 to 6: a `progression` frame and a `setBar` carry every one. */
  barPlaces: 5,
  /** The most effects an `effects` frame carries, generous over the effects there are. */
  maxEntityEffects: 32,
  /** The most cooldowns a `cooldowns` frame carries, generous over the abilities there are. */
  maxAbilityCooldowns: 32,
  /** The most fallen dreamers a `sensed` frame points to; the server sends the nearest. */
  maxSensedBearings: 32,
  /** The most lands a `seenGround` frame carries, generous over the lands there are. */
  maxSeenLands: 128,
  /**
   * The most bytes one land's explored cells take, over the 5,000 of a land `maxSectorExtentMeters` wide and
   * deep. As many lands as a frame carries, each with this many, stay under `maxFrameLength`.
   */
  maxSeenCellsBytes: 5120,
  /** The most dreamers a `nearbyVitals` frame carries; the server sends the nearest. */
  maxNearbyVitals: 128,
  /** The most nightmares a `hunters` frame names. */
  maxHunters: 64,
  /** The most characters one account holds, which bounds the list a `characters` frame carries. */
  maxCharactersPerAccount: 4,
  /** The most entities one `moves` frame carries; the server splits a larger batch across frames. */
  maxMovesPerFrame: 256,

  /**
   * Slack the WebSocket-layer frame ceiling keeps above the encoder guard, so an oversized
   * message throws at encode time rather than the receiver hard-closing.
   */
  frameSizeSlack: 64,
} as const;

/** The highest level a dreamer reaches, which bounds every level a frame carries. */
export const LEVEL_CAP = 30;

/** The WebSocket-layer frame ceiling (`ws`'s `maxPayload`): the encoder guard plus the slack. */
export const MAX_WIRE_FRAME_SIZE = SOMNIO_PROTOCOL_CONSTANTS.maxFrameLength + SOMNIO_PROTOCOL_CONSTANTS.frameSizeSlack;

/**
 * UTF-8 byte length. `String.prototype.length` counts UTF-16 code units, so it disagrees
 * with every byte cap above the moment a field carries a non-ASCII character (an umlaut is
 * one code unit but two UTF-8 bytes; an emoji is two code units but four bytes). Every
 * cap check must route through here.
 */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Truncates `value` to at most `maxBytes` UTF-8 bytes without splitting a character.
 * `TextDecoder` in non-fatal mode would emit a replacement character for a severed
 * sequence, so the cut is walked back to a code-point boundary instead.
 */
export function truncateToUTF8Bytes(value: string, maxBytes: number): string {
  const encoded = new TextEncoder().encode(value);
  if (encoded.length <= maxBytes) return value;
  let end = maxBytes;
  // 0b10xxxxxx marks a UTF-8 continuation byte; walk back off one to land on a lead byte.
  while (end > 0 && (encoded[end]! & 0xc0) === 0x80) end -= 1;
  return new TextDecoder().decode(encoded.subarray(0, end));
}
