/** The game's fixed numbers. Lengths are meters. */
export const SOMNIO_CONSTANTS = {
  /** How wide a dreamer is to another dreamer and to a nightmare: in contact, reach, strikes, and abilities. */
  playerRadius: 0.3,
  /** How wide a dreamer is to what stands still, the world and the NPCs, and an NPC to a dreamer who walks by: as deep as the largest head as drawn, so a dreamer passes where they look able to and no head goes into a wall they face. */
  playerSlimRadius: 0.2,
  /** How wide an NPC is to a nightmare and to a dreamer's Shade. */
  npcRadius: 0.3,
  /** A dreamer's height: what stands no lower than this over the floor is over their head. */
  bodyHeight: 0.87,
  /** How much narrower than the body the path between two reported positions is sampled. */
  pathTolerance: 0.01,
  /** The largest rise or drop between two walk surfaces a body takes in one step. */
  maxStepHeight: 0.3,
  /** How far a door's trigger reaches out from its anchor: deeper than a body's radius, shallower than the arrival offset. */
  doorTriggerDepth: 0.58,
  /** How far from a carrier, an NPC or a fixture's placement center, a dreamer can act on it and keep its panel open. */
  speakingDistance: 2,
  /** How far outside a door's trigger the server still accepts a `useDoor`. */
  doorUseSlack: 1.0,

  maxSectorNPCs: 4096,
  maxSectorMonsterSpawns: 4096,
  /** Cap on one monster spawn's `maxAlive`. */
  maxSpawnAlive: 16,
  /** Cap on the points of one monster spawn's route. */
  maxSpawnRoutePoints: 32,
  /** Cap on one monster spawn's own respawn time, an hour. */
  maxSpawnRespawnSeconds: 3600,
  /** The seconds a named elite may stay away once it is driven off, at the least and at the most. */
  namedRespawnSeconds: { min: 600, max: 900 },
  /** The graphemes an NPC line, greeting or step, is written to, in every language, so its bubble keeps to about four lines. */
  npcDialogLineGraphemes: 100,
  /** What each `$name` in an NPC line counts toward `npcDialogLineGraphemes`. */
  npcDialogNameGraphemes: 12,
  /** Cap on the steps one NPC says when asked. */
  maxNPCDialogSteps: 32,
  /** How soon after its last line an NPC says the next step to the dreamer it spoke to, when they ask before that line has been read. */
  npcDialogSkipFloorSeconds: 1,
  /** How long after greeting a dreamer an NPC does not greet them again, however often they come back while they stay in its space. */
  npcGreetingPauseSeconds: 30,
  /** An outdoor sector narrower than this would let the camera see past its neighbor. */
  minOutdoorSectorExtent: 16,

  speechBubbleWidthPixels: 176,
  speechBubbleFontSize: 13.5,
  /** A line's reading time, which its bubble lasts and an NPC waits out: the base plus a second per `speechReadGraphemesPerSecond` graphemes, at least the minimum. */
  speechReadBaseSeconds: 1,
  speechReadGraphemesPerSecond: 15,
  speechReadMinSeconds: 3,

  /**
   * Byte cap on a `.somnio-sector` file, checked before parsing — the count caps only fire
   * after the whole input is parsed.
   */
  maxSectorFileBytes: 16 * 1024 * 1024,
} as const;
