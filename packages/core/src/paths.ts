import type { Scaled } from './effects.ts';

/**
 * The numbers of the paths' passives and of their trees' talents, each read where its rule acts,
 * on the server and in the client's tips alike. Every number is provisional, tuned in play.
 */
export const PATHS = {
  /** Stand Fast, the Shieldbearer's: while a shield is held, the share of threat raised and of harm taken. */
  standFast: { threat: 2, harmTaken: 0.85 },
  /** Broad Wall: the meters Shield Wall reaches further at each rank. */
  broadWallMetersPerRank: 2,
  /** Carrying Voice: the meters Challenge reaches further at each rank. */
  carryingVoiceMetersPerRank: 3,
  /** Dig In: the Spirit each blow taken while braced gives back. */
  digInSpirit: 4,
  /** Stand Between: the share of a dreamer's harm a Shieldbearer within `meters` of them, center to center, takes in their place at each rank. */
  standBetween: { sharePerRank: 0.2, meters: 3 },
  /** Last Stand: how long after it holds a fall off it is ready again. */
  lastStandSeconds: 120,
  /** Rousing Wall: the Balance Shield Wall gives each dreamer it covers. */
  rousingWallBalance: 20,

  /** Second Blade, the Twinblade's: the share of its own swing's damage an off-hand weapon strikes for. */
  offHandDamageShare: 0.35,
  /** Alternating Hands: the share of its Balance the off-hand swing after a main-hand swing that landed costs, at each rank. */
  alternatingHandsCost: { atRank1: 0.5, perRank: -0.5 } satisfies Scaled,
  /** Running Start: the seconds of Flurry a Lunge starts as it arrives, at each rank. */
  runningStartSeconds: { atRank1: 1.5, perRank: 1.5 } satisfies Scaled,
  /** Single-Minded: the harm each hit in a row on one nightmare adds, up to `most`. */
  singleMinded: { perHit: 1, most: 2 },
  /** Unbroken: the seconds each nightmare driven off in a Flurry adds to it, at each rank. */
  unbrokenSeconds: { atRank1: 2, perRank: 1 } satisfies Scaled,
  /** Finishing Blows: the share of its health below which a nightmare is struck by both hands at once. */
  finishingBlowsBelow: 0.2,
  /** Heat of Battle: the Critical Strike, in percent, the Twinblade's swings and strikes gain in a Flurry, past the cap. */
  heatOfBattleCrit: 10,

  /** Mercy, the Moonmender's: below this share of their Health, a dreamer is mended by `heal` of Mend, Deep Mend, and Renewal. */
  mercy: { below: 0.5, heal: 1.2 },
  /** Far Light: the meters Mend and every mending ability reach further at each rank. */
  farLightMetersPerRank: 2,
  /** Afterglow: the seconds of Renewal Shared Light and Deep Mend leave behind, at each rank. */
  afterglowSeconds: { atRank1: 3, perRank: 2 } satisfies Scaled,
  /** Swift Light: below this share of their Health, Deep Mend lands on a dreamer at once, ready again after `seconds`. */
  swiftLight: { below: 1 / 3, seconds: 20 },
  /** Swift Return: how far off, center to center, the Moonmender raises the fallen from, and at its second rank the share of Health the raised stand up with. */
  swiftReturn: { meters: 5, healthFraction: 0.5 },
  /** Full Moon: how far from the target, center to center, Shared Light mends every dreamer. */
  fullMoonMeters: 6,
  /** Pool of Light: the light Shared Light leaves on the ground, its seconds, how far from its middle it reaches, center to center, and the health a second it mends. */
  poolOfLight: { seconds: 6, meters: 2, healthPerSecond: 5 },

  /** Moonlit Edge, the Moonblade's: the share of a swing's harm that mends the most hurt dreamer within `meters`, center to center. */
  moonlitEdge: { share: 0.4, meters: 12 },
  /** Wide Moonlight: the share of Moonlit Edge's mend each further dreamer is mended by. */
  wideMoonlightShare: 0.5,
  /** Rising Moon: the seconds each swing that lands takes off Moonstrike's cooldown, at each rank. */
  risingMoonSeconds: { atRank1: 1, perRank: 0.5 } satisfies Scaled,
  /** Silver Skin: the most of a shield what Moonstrike mends past full Health becomes. */
  silverSkinShield: 15,
  /** Strength in Need: while a dreamer within `meters` is below `below` of their Health, the share faster swings come at each rank, the pause between them divided by one and it. */
  strengthInNeed: { below: 0.5, meters: 12, faster: { atRank1: 0.15, perRank: 0.1 } satisfies Scaled },
  /** Renewing Blows: the seconds each swing that lands adds to the Moonblade's Renewals within `meters`, at each rank. */
  renewingBlows: { seconds: { atRank1: 0.5, perRank: 0.5 } satisfies Scaled, meters: 12 },
  /** Last Light: once a dreamer within `meters` falls below `below` of their Health, Moonstrike is ready, at most once every `seconds`. */
  lastLight: { below: 0.25, meters: 12, seconds: 30 },
  /** Heavy Moon: the swings in a row that land after which the next Moonstrike costs no Spirit. */
  heavyMoonSwings: 3,

  /** Nightfall, the Nightweaver's: the share of Dream-Bolt's harm on a nightmare under the caster's Creeping Dark. */
  nightfallHarm: 2.6,
  /** Unseen Hand: the share of the threat Creeping Dark's harm raises, at each rank. */
  unseenHandThreat: { atRank1: 0.5, perRank: -0.5 } satisfies Scaled,
  /** Wandering Dark: how far from a nightmare driven off, center to center, Creeping Dark moves on to another. */
  wanderingDarkMeters: 4,
  /** Split Bolt: the share of Dream-Bolt's harm the second nightmare under the caster's Creeping Dark takes. */
  splitBoltShare: 0.5,
  /** Gift of the Dark: the seconds of Creeping Dark for each Spirit it gives its caster, at each rank. */
  giftOfTheDarkSeconds: { atRank1: 3, perRank: -1 } satisfies Scaled,
  /** Shared Secret: the Spirit each hit on a nightmare under the Nightweaver's Creeping Dark gives back to its dreamer, at each rank. */
  sharedSecretSpiritPerRank: 1,

  /** The Shadecaller's Shade. */
  shade: {
    /** Its share of its owner's maximum Health. */
    healthShare: 1.2,
    /** Its strike's harm at the first level, grown by `darkHarm`. */
    damage: 90,
    /** The seconds between its strikes. */
    strikeSeconds: 1.5,
    /** How far behind its owner it is set beside them again. */
    catchUpMeters: 15,
    /** The seconds out of a fight in which it heals whole. */
    healSeconds: 8,
    /** The share of a boss's marked area's harm it takes. */
    markedAreaShare: 0.25,
    /** The seconds after its fall in which Call Shade is ready again. */
    callAgainSeconds: 30,
    /** How near its owner it comes to stand. */
    besideMeters: 1.2,
  },
  /** Shared Ward: the share of a Ward on the Shadecaller that shields their Shade too, at each rank. */
  sharedWardShare: { atRank1: 0.5, perRank: 0.5 } satisfies Scaled,
  /** Parting Grip: the seconds the nightmares fighting a recalled Shade stay where they stand, at each rank. */
  partingGripSeconds: { atRank1: 1.5, perRank: 1.5 } satisfies Scaled,
  /** Giving Shade: the Spirit each strike of the Shade that lands gives its owner. */
  givingShadeSpirit: 1,
  /** Defiant Shade: the share of threat the Shade's harm raises. */
  defiantShadeThreat: 2,
  /** Leaping Shade: how far from the nightmare its owner targets, center to center, the Shade leaps to it, at each rank. */
  leapingShadeMeters: { atRank1: 6, perRank: 4 } satisfies Scaled,
  /** Last Farewell: how far from a fallen Shade, center to center, every nightmare is Weakened, and for how long, at each rank. */
  lastFarewell: { meters: 3, seconds: { atRank1: 4, perRank: 4 } satisfies Scaled },
  /** In Your Place: how far from its owner, center to center, the Shade takes a blow that would fell them. */
  inYourPlaceMeters: 6,
} as const;
