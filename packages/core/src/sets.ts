import type { Role, Spec } from '@somnio/protocol';
import type { AbilityId } from './abilities.ts';
import { effectSeconds } from './effects.ts';
import type { EffectId } from './effects.ts';
import { countingEquipment } from './items.ts';
import type { Equipment, SetTier, Tier } from './items.ts';

/** Everything a set can change, each read where its ability, effect, or rule lands. */
export interface SetBonuses {
  /** The share of Cleave's damage on each nightmare it strikes. */
  cleaveShare: number;
  /** The seconds each effect the wearer's abilities put on lasts beyond its own. */
  longerSeconds: Partial<Record<EffectId, number>>;
  /** The seconds each ability's cooldown is shorter. */
  readySooner: Partial<Record<AbilityId, number>>;
  /** The share of Lunge's cooldown that runs. */
  lungeCooldown: number;
  /** The share of Lunge's Spirit it costs. */
  lungeCost: number;
  /** The share of Deep Mend's channel that runs. */
  deepMendChannel: number;
  /** The share of Radiance's heal that lands. */
  radianceHeal: number;
  /** The share of Ward's shield that holds. */
  wardAbsorb: number;
  /** The share of Dream-Bolt's harm that lands. */
  boltHarm: number;
  /** Whether a Bind also puts `weakened` on its nightmare. */
  bindWeakens: boolean;
  /** Whether the wearer's first swing at each nightmare lands without a roll. */
  firstSwingLands: boolean;
  /** The Spirit each nightmare the wearer shares driven off gives them back. */
  driveOffSpirit: number;
  /** Every how many swings of slot 1 that land one hits twice as hard; 0 for none. */
  doubledEvery: number;
  /** The share of its harm the wearer's first swing of slot 1 after each Lunge lands for. */
  lungeSwing: number;
  /** The Spirit each dreamer the wearer's Shield Wall covered gets back as it ends. */
  wallEndSpirit: number;
  /** Whether each nightmare the wearer hits while their own Shield Wall holds on them turns on them for as long as it holds. */
  wallTurnsStruck: boolean;
  /** The seconds each blow the wearer's Shield Wall softens takes off its cooldown. */
  wallSoftenSeconds: number;
  /** The seconds of Shield Wall a Challenge of the wearer's also raises; 0 for none. */
  challengeWallSeconds: number;
  /** The Balance each nightmare a Challenge of the wearer's turns gives them. */
  challengeBalance: number;
  /** Whether the first swing of each hand in each Flurry lands without a roll. */
  flurryFirstSwingsLand: boolean;
  /** The seconds each Lunge takes off Flurry's cooldown. */
  lungeReadiesFlurry: number;
  /** The Balance each Flurry gives the wearer as it begins. */
  flurryBalance: number;
  /** Every how many touches of slot 1's mend one costs no Spirit; 0 for none. */
  freeTouchEvery: number;
  /** The share the first touch of slot 1's mend on a dreamer below half their Health mends. */
  lowFirstTouch: number;
  /** The health a second, for `lingerSeconds`, each touch of slot 1's mend goes on mending as a short Renewal; 0 for none. */
  lingerHealth: number;
  lingerSeconds: number;
  /** The Spirit Shared Light gives back for each dreamer it mends who was below half their Health. */
  sharedLightSpirit: number;
  /** Whether Shared Light also starts a Renewal on its recipient. */
  sharedLightRenews: boolean;
  /** The seconds of Renewal Radiance starts on each dreamer it mends; 0 for none. */
  radianceRenewSeconds: number;
  /** How many dreamers more Shared Light finds beside its target. */
  sharedLightMore: number;
  /** Whether Moonstrike lands without a roll. */
  moonstrikeLands: boolean;
  /** The seconds of Renewal Moonstrike starts on each dreamer it mends; 0 for none. */
  moonstrikeRenewSeconds: number;
  /** Every how many Moonstrikes one costs no Spirit; 0 for none. */
  freeMoonstrikeEvery: number;
  /** The share of Moonlit Edge's mend that lands. */
  moonlitEdgeMend: number;
  /** Whether a swing of slot 1 that lands gives back all the Balance it cost, not part. */
  swingRefund: boolean;
  /** The harm each hit of slot 1 adds while a Renewal is on the wearer. */
  renewedSwingDamage: number;
  /** The share of Moonstrike's mend every other standing dreamer within `MOONSTRIKE_AROUND_METERS` of the wearer is mended by; 0 for none. */
  moonstrikeAround: number;
  /** The Spirit the wearer gets back as a Ward of theirs breaks. */
  wardBreakSpirit: number;
  /** Whether the wearer's first Dream-Bolt at each nightmare costs no Spirit. */
  firstBoltFree: boolean;
  /** Whether a Creeping Dark costs no Spirit while another of the wearer's still holds. */
  secondDarkFree: boolean;
  /** Whether a nightmare driven off under the wearer's Creeping Dark gives back the Spirit it cost. */
  darkKillRefund: boolean;
  /** Whether a Bind of the wearer's that runs its time on a standing nightmare gives back the Spirit it cost. */
  bindRefund: boolean;
  /** The seconds longer the wearer's Creeping Dark on a nightmare holds for each Dream-Bolt of theirs that lands on it. */
  boltDarkSeconds: number;
  /** The seconds sooner Call Shade is ready after the wearer's Shade falls. */
  shadeCallSooner: number;
  /** The harm the Ward the wearer's Shade meets each fight behind takes; 0 for none. */
  shadeWard: number;
  /** The share of the harm of the Shade's first strike at each nightmare. */
  shadeFirstStrike: number;
  /** The share of the harm of each strike of the Shade's. */
  shadeHarm: number;
  /** Whether the wearer's Shade takes no harm from the ground a boss marks. */
  shadeIgnoresMarks: boolean;
  /** The share of its shield a Ward the wearer puts up while their Shade stands holds. */
  shadeStandsWard: number;
}

/** What a dreamer with no step of a set reached has: nothing changed. */
export const NO_SET_BONUSES: SetBonuses = {
  cleaveShare: 1,
  longerSeconds: {},
  readySooner: {},
  lungeCooldown: 1,
  lungeCost: 1,
  deepMendChannel: 1,
  radianceHeal: 1,
  wardAbsorb: 1,
  boltHarm: 1,
  bindWeakens: false,
  firstSwingLands: false,
  driveOffSpirit: 0,
  doubledEvery: 0,
  lungeSwing: 1,
  wallEndSpirit: 0,
  wallTurnsStruck: false,
  wallSoftenSeconds: 0,
  challengeWallSeconds: 0,
  challengeBalance: 0,
  flurryFirstSwingsLand: false,
  lungeReadiesFlurry: 0,
  flurryBalance: 0,
  freeTouchEvery: 0,
  lowFirstTouch: 1,
  lingerHealth: 0,
  lingerSeconds: 0,
  sharedLightSpirit: 0,
  sharedLightRenews: false,
  radianceRenewSeconds: 0,
  sharedLightMore: 0,
  moonstrikeLands: false,
  moonstrikeRenewSeconds: 0,
  freeMoonstrikeEvery: 0,
  moonlitEdgeMend: 1,
  swingRefund: false,
  renewedSwingDamage: 0,
  moonstrikeAround: 0,
  wardBreakSpirit: 0,
  firstBoltFree: false,
  secondDarkFree: false,
  darkKillRefund: false,
  bindRefund: false,
  boltDarkSeconds: 0,
  shadeCallSooner: 0,
  shadeWard: 0,
  shadeFirstStrike: 1,
  shadeHarm: 1,
  shadeIgnoresMarks: false,
  shadeStandsWard: 1,
};

/** How far from a Moonblade wearing The Votive Flame's last step, center to center, Moonstrike mends every other dreamer. */
export const MOONSTRIKE_AROUND_METERS = 5;

/** One step of a set: the pieces of it worn that reach it, the catalog key of what it does, and the bonuses it sets. */
export interface SetStep {
  pieces: number;
  textKey: string;
  sets: Partial<SetBonuses>;
}

/** The line of steps a set gives: its role's own, read by a dreamer of the role with no path, or one of the role's paths'. */
export type SetLine = Role | Spec;

/**
 * The steps of each set, by its tier and the line that reads them, each line's in the order they are
 * reached. A dreamer with no path reads the role's line and one with a path that path's, so a role's
 * set gives each of its paths steps of its own. The first tier's steps for a role strengthen what its
 * trial and first talents give, since a dreamer wearing spring's set may not own Cleave or Lunge.
 * Each bonus is set by one step of a line alone, as are the seconds of each effect in `longerSeconds`
 * and of each ability in `readySooner`.
 */
export const SET_BONUSES: Record<SetTier, Record<SetLine, readonly SetStep[]>> = {
  1: {
    fighter: [
      { pieces: 2, textKey: 'Your first swing at each nightmare always lands.', sets: { firstSwingLands: true } },
      { pieces: 4, textKey: 'Driving off a nightmare gives back 15 Spirit.', sets: { driveOffSpirit: 15 } },
      { pieces: 6, textKey: 'Every fifth swing that lands hits twice as hard.', sets: { doubledEvery: 5 } },
    ],
    'fighter-tank': [
      { pieces: 2, textKey: 'Shield Wall is ready 10 s sooner.', sets: { readySooner: { 'shield-wall': 10 } } },
      { pieces: 4, textKey: 'As Shield Wall ends, everyone it covered gets 10 Spirit back.', sets: { wallEndSpirit: 10 } },
      { pieces: 6, textKey: 'While Shield Wall holds, every nightmare you hit turns on you.', sets: { wallTurnsStruck: true } },
    ],
    'fighter-blades': [
      { pieces: 2, textKey: 'Flurry is ready 6 s sooner.', sets: { readySooner: { flurry: 6 } } },
      { pieces: 4, textKey: 'The first swing of each hand in a Flurry always lands.', sets: { flurryFirstSwingsLand: true } },
      { pieces: 6, textKey: 'Flurry lasts 2 s longer.', sets: { longerSeconds: { flurrying: 2 } } },
    ],
    healer: [
      { pieces: 2, textKey: 'Every third touch of Mend costs no Spirit.', sets: { freeTouchEvery: 3 } },
      { pieces: 4, textKey: 'The first touch on a dreamer below half Health mends twice as much.', sets: { lowFirstTouch: 2 } },
      { pieces: 6, textKey: 'Each touch of Mend goes on mending 2 Health a second for 3 s.', sets: { lingerHealth: 2, lingerSeconds: 3 } },
    ],
    'healer-mender': [
      { pieces: 2, textKey: 'Renewal lasts 4 s longer.', sets: { longerSeconds: { renewing: 4 } } },
      { pieces: 4, textKey: "Deep Mend's channel is a third shorter.", sets: { deepMendChannel: 2 / 3 } },
      { pieces: 6, textKey: 'Shared Light gives back 3 Spirit for each dreamer it finds below half Health.', sets: { sharedLightSpirit: 3 } },
    ],
    'healer-warden': [
      { pieces: 2, textKey: 'Moonstrike always lands.', sets: { moonstrikeLands: true } },
      { pieces: 4, textKey: 'Moonstrike also starts a Renewal for 3 s on the dreamer it mends.', sets: { moonstrikeRenewSeconds: 3 } },
      { pieces: 6, textKey: 'Moonlit Edge mends by half of a swing, not 40%.', sets: { moonlitEdgeMend: 1.25 } },
    ],
    mystic: [
      { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
      { pieces: 4, textKey: 'When your Ward breaks, 8 Spirit come back to you.', sets: { wardBreakSpirit: 8 } },
      { pieces: 6, textKey: 'Your first Dream-Bolt at each nightmare costs no Spirit.', sets: { firstBoltFree: true } },
    ],
    'mystic-shadow': [
      { pieces: 2, textKey: 'Creeping Dark lasts 3 s longer.', sets: { longerSeconds: { 'creeping-dark': 3 } } },
      { pieces: 4, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
      { pieces: 6, textKey: 'A second Creeping Dark costs no Spirit while the first still holds.', sets: { secondDarkFree: true } },
    ],
    'mystic-summoner': [
      { pieces: 2, textKey: 'After your Shade falls, you can call it 10 s sooner.', sets: { shadeCallSooner: 10 } },
      { pieces: 4, textKey: 'Your Shade meets each fight behind a Ward that holds 10 harm.', sets: { shadeWard: 10 } },
      { pieces: 6, textKey: "Your Shade's first strike at each nightmare hits twice as hard.", sets: { shadeFirstStrike: 2 } },
    ],
  },
  2: {
    fighter: [
      { pieces: 2, textKey: 'Lunge is ready 3 s sooner.', sets: { readySooner: { lunge: 3 } } },
      { pieces: 4, textKey: 'Cleave is ready half a second sooner.', sets: { readySooner: { cleave: 0.5 } } },
      { pieces: 6, textKey: 'Your first swing after a Lunge hits twice as hard.', sets: { lungeSwing: 2 } },
    ],
    'fighter-tank': [
      { pieces: 2, textKey: 'Challenge is ready 5 s sooner.', sets: { readySooner: { challenge: 5 } } },
      { pieces: 4, textKey: 'Shield Wall lasts 4 s longer.', sets: { longerSeconds: { 'shield-walled': 4 } } },
      { pieces: 6, textKey: 'Each nightmare your Challenge turns on you gives you 20 Balance.', sets: { challengeBalance: 20 } },
    ],
    'fighter-blades': [
      { pieces: 2, textKey: 'Lunge is ready 3 s sooner.', sets: { readySooner: { lunge: 3 } } },
      { pieces: 4, textKey: 'As a Flurry begins, you get 40 Balance back.', sets: { flurryBalance: 40 } },
      { pieces: 6, textKey: 'Every sixth swing that lands hits twice as hard.', sets: { doubledEvery: 6 } },
    ],
    healer: [
      { pieces: 2, textKey: 'Radiance is ready 5 s sooner.', sets: { readySooner: { radiance: 5 } } },
      { pieces: 4, textKey: 'Deep Mend is ready 2 s sooner.', sets: { readySooner: { 'deep-mend': 2 } } },
      { pieces: 6, textKey: 'Radiance also starts a Renewal for 5 s on everyone it mends.', sets: { radianceRenewSeconds: 5 } },
    ],
    'healer-mender': [
      { pieces: 2, textKey: 'Shared Light is ready 2 s sooner.', sets: { readySooner: { 'shared-light': 2 } } },
      { pieces: 4, textKey: 'Radiance is ready 4 s sooner.', sets: { readySooner: { radiance: 4 } } },
      { pieces: 6, textKey: 'Shared Light finds one more dreamer.', sets: { sharedLightMore: 1 } },
    ],
    'healer-warden': [
      { pieces: 2, textKey: 'Moonstrike is ready 1 s sooner.', sets: { readySooner: { moonstrike: 1 } } },
      { pieces: 4, textKey: 'Renewal lasts 4 s longer.', sets: { longerSeconds: { renewing: 4 } } },
      { pieces: 6, textKey: 'Every third Moonstrike costs no Spirit.', sets: { freeMoonstrikeEvery: 3 } },
    ],
    mystic: [
      { pieces: 2, textKey: 'Dream-Bolt is ready 1 s sooner.', sets: { readySooner: { 'dream-bolt': 1 } } },
      { pieces: 4, textKey: 'Weaken lasts 3 s longer.', sets: { longerSeconds: { weakened: 3 } } },
      { pieces: 6, textKey: 'A Bind that runs its time gives you back the Spirit it cost.', sets: { bindRefund: true } },
    ],
    'mystic-shadow': [
      { pieces: 2, textKey: 'Weaken lasts 3 s longer.', sets: { longerSeconds: { weakened: 3 } } },
      { pieces: 4, textKey: 'Dream-Bolt harms a sixth more.', sets: { boltHarm: 7 / 6 } },
      { pieces: 6, textKey: 'Each Dream-Bolt makes your Creeping Dark last 2 s longer.', sets: { boltDarkSeconds: 2 } },
    ],
    'mystic-summoner': [
      { pieces: 2, textKey: 'Recall Shade is ready 4 s sooner.', sets: { readySooner: { 'recall-shade': 4 } } },
      { pieces: 4, textKey: 'Your Shade strikes a tenth harder.', sets: { shadeHarm: 1.1 } },
      { pieces: 6, textKey: 'While your Shade stands, your Ward holds a third more.', sets: { shadeStandsWard: 4 / 3 } },
    ],
  },
  3: {
    fighter: [
      { pieces: 2, textKey: 'Cleave strikes each nightmare a fifth harder.', sets: { cleaveShare: 1.2 } },
      { pieces: 4, textKey: 'Brace lasts 2 s longer.', sets: { longerSeconds: { braced: 2 } } },
      { pieces: 6, textKey: "Lunge's cooldown is a third shorter, and it costs half the Spirit.", sets: { lungeCooldown: 2 / 3, lungeCost: 0.5 } },
    ],
    'fighter-tank': [
      { pieces: 2, textKey: 'Brace lasts 2 s longer.', sets: { longerSeconds: { braced: 2 } } },
      { pieces: 4, textKey: 'Each blow Shield Wall softens readies it 1 s sooner.', sets: { wallSoftenSeconds: 1 } },
      { pieces: 6, textKey: 'Challenge also raises Shield Wall for 2 s.', sets: { challengeWallSeconds: 2 } },
    ],
    'fighter-blades': [
      { pieces: 2, textKey: 'Cleave strikes each nightmare a fifth harder.', sets: { cleaveShare: 1.2 } },
      { pieces: 4, textKey: "Lunge's cooldown is a third shorter, and it costs half the Spirit.", sets: { lungeCooldown: 2 / 3, lungeCost: 0.5 } },
      { pieces: 6, textKey: 'Each Lunge readies Flurry 3 s sooner.', sets: { lungeReadiesFlurry: 3 } },
    ],
    healer: [
      { pieces: 2, textKey: 'Renewal lasts 4 s longer.', sets: { longerSeconds: { renewing: 4 } } },
      { pieces: 4, textKey: "Deep Mend's channel is a third shorter.", sets: { deepMendChannel: 2 / 3 } },
      { pieces: 6, textKey: 'Radiance heals a third more.', sets: { radianceHeal: 4 / 3 } },
    ],
    'healer-mender': [
      { pieces: 2, textKey: 'Radiance heals a third more.', sets: { radianceHeal: 4 / 3 } },
      { pieces: 4, textKey: 'Shared Light is ready 3 s sooner.', sets: { readySooner: { 'shared-light': 3 } } },
      { pieces: 6, textKey: 'Shared Light also starts a Renewal on your target.', sets: { sharedLightRenews: true } },
    ],
    'healer-warden': [
      { pieces: 2, textKey: 'A swing that lands gives back all the Balance it cost.', sets: { swingRefund: true } },
      { pieces: 4, textKey: 'While a Renewal is on you, your swings land 3 harder.', sets: { renewedSwingDamage: 3 } },
      { pieces: 6, textKey: 'Moonstrike mends every dreamer within 5 m of you for half as much.', sets: { moonstrikeAround: 0.5 } },
    ],
    mystic: [
      { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
      { pieces: 4, textKey: 'Dream-Bolt harms a fifth more.', sets: { boltHarm: 1.2 } },
      { pieces: 6, textKey: 'Bind also Weakens its nightmare.', sets: { bindWeakens: true } },
    ],
    'mystic-shadow': [
      { pieces: 2, textKey: 'Dream-Bolt harms a fifth more.', sets: { boltHarm: 1.2 } },
      { pieces: 4, textKey: 'Bind also Weakens its nightmare.', sets: { bindWeakens: true } },
      { pieces: 6, textKey: 'A nightmare driven off under your Creeping Dark gives you back the Spirit it cost.', sets: { darkKillRefund: true } },
    ],
    'mystic-summoner': [
      { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
      { pieces: 4, textKey: 'Your Shade strikes a fifth harder.', sets: { shadeHarm: 1.2 } },
      { pieces: 6, textKey: 'Your Shade takes no harm from the ground a boss marks.', sets: { shadeIgnoresMarks: true } },
    ],
  },
};

/** The pieces a set counts to as worn, its last step's, though up to one in each armor and jewelry slot can be worn. */
export const SET_SIZE = 6;

/** The catalog key of the title of each role's set at each tier, its name. */
export const SET_TITLE_KEYS: Record<Role, Record<SetTier, string>> = {
  fighter: { 1: 'The Dawn Watch', 2: 'The Salt Corsair', 3: 'The Crypt Warden' },
  healer: { 1: 'The First Garden', 2: 'The Turning Tide', 3: 'The Votive Flame' },
  mystic: { 1: 'The Green Oracle', 2: 'The Broken Moon', 3: 'The Marsh Witch' },
};

/** How many worn pieces are of the line's set at the tier, up to one in each armor and jewelry slot. */
export function setPieces(equipment: Equipment, line: Role, tier: Tier): number {
  return Object.values(equipment).filter((item) => item?.line === line && item.tier === tier).length;
}

/** How many pieces of the line's set at the tier count as worn: those worn, up to `SET_SIZE`, so nine read as six. */
export function shownSetPieces(equipment: Equipment, line: Role, tier: Tier): number {
  return Math.min(SET_SIZE, setPieces(equipment, line, tier));
}

/**
 * The tier of the role's set whose steps count for a dreamer of the role and level: the one with the
 * most pieces worn that count at their level (`countingEquipment`), the higher on a tie. None for a
 * dreamer with no role or wearing no such piece of their line.
 */
export function countingSetTier(equipment: Equipment, { role, level }: { role: Role | undefined; level: number }): SetTier | undefined {
  if (role === undefined) return undefined;
  const tiers = Object.values(countingEquipment(equipment, level)).flatMap((item) => (item?.line === role ? [item.tier] : []));
  const pieces = (tier: SetTier) => tiers.filter((worn) => worn === tier).length;
  return tiers.reduce<SetTier | undefined>(
    (counting, tier) => (counting === undefined || pieces(tier) > pieces(counting) || (pieces(tier) === pieces(counting) && tier > counting) ? tier : counting),
    undefined,
  );
}

/**
 * The line of a set's steps a reader is shown: the line of their path where the set is of their
 * role and they have one, else the set's role's own.
 */
export function setLineFor(line: Role, reader: { role: Role | undefined; spec: Spec | undefined }): SetLine {
  return reader.role === line && reader.spec !== undefined ? reader.spec : line;
}

/**
 * The bonuses of every step a dreamer of the role, path, and level reaches with the pieces of the
 * role's counting set (`countingSetTier`) they wear that count at their level (`countingEquipment`).
 * The steps are those of the line of the path in use, or the role's own while they have none. None
 * for a dreamer with no role or no such piece of their line. It is the one reading of a dreamer's
 * set, so none leaves out their level or their path.
 */
export function countingSetBonuses(equipment: Equipment, reader: { role: Role | undefined; spec: Spec | undefined; level: number }): SetBonuses {
  const { role, spec, level } = reader;
  const tier = countingSetTier(equipment, reader);
  if (role === undefined || tier === undefined) return NO_SET_BONUSES;
  const pieces = setPieces(countingEquipment(equipment, level), role, tier);
  return SET_BONUSES[tier][setLineFor(role, { role, spec })].reduce<SetBonuses>(
    (bonuses, step) => (pieces >= step.pieces ? withStep(bonuses, step) : bonuses),
    NO_SET_BONUSES,
  );
}

/** The bonuses with those a step sets, its seconds by effect and by ability beside those of the steps before it. */
function withStep(bonuses: SetBonuses, { sets }: SetStep): SetBonuses {
  return {
    ...bonuses,
    ...sets,
    longerSeconds: { ...bonuses.longerSeconds, ...sets.longerSeconds },
    readySooner: { ...bonuses.readySooner, ...sets.readySooner },
  };
}

/** The seconds an effect put on at the rank given lasts, longer by the set bonuses given (`longerSeconds`). */
export function effectSecondsFor(effectId: EffectId, rank: number, bonuses: SetBonuses): number {
  return effectSeconds(effectId, rank) + (bonuses.longerSeconds[effectId] ?? 0);
}
