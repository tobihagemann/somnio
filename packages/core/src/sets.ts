import type { Role } from '@somnio/protocol';
import type { Equipment, SetTier, Tier } from './items.ts';

/** Everything a role's set can change, each read where its ability or effect lands. */
export interface SetBonuses {
  /** The share of Cleave's damage on each nightmare it strikes. */
  cleaveShare: number;
  /** The seconds Brace's `braced` lasts beyond its own. */
  bracedSeconds: number;
  /** The share of Lunge's cooldown that runs. */
  lungeCooldown: number;
  /** The Balance each Lunge gives back. */
  lungeBalance: number;
  /** The seconds Renewal's `renewing` lasts beyond its own. */
  renewingSeconds: number;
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
}

/** What a dreamer with no step of a set reached has: nothing changed. */
export const NO_SET_BONUSES: SetBonuses = {
  cleaveShare: 1,
  bracedSeconds: 0,
  lungeCooldown: 1,
  lungeBalance: 0,
  renewingSeconds: 0,
  deepMendChannel: 1,
  radianceHeal: 1,
  wardAbsorb: 1,
  boltHarm: 1,
  bindWeakens: false,
};

/** One step of a set: the pieces of it worn that reach it, the catalog key of what it does, and the bonuses it sets. */
export interface SetStep {
  pieces: number;
  textKey: string;
  sets: Partial<SetBonuses>;
}

/** The steps of each role's sets, the same for each of its sets, in the order they are reached. Each bonus is set by one step alone. */
export const SET_BONUSES: Record<Role, readonly SetStep[]> = {
  fighter: [
    { pieces: 2, textKey: 'Cleave strikes each nightmare a fifth harder.', sets: { cleaveShare: 1.2 } },
    { pieces: 4, textKey: 'Brace lasts 2 s longer.', sets: { bracedSeconds: 2 } },
    { pieces: 6, textKey: "Lunge's cooldown is a third shorter, and each Lunge gives back 10 Balance.", sets: { lungeCooldown: 2 / 3, lungeBalance: 10 } },
  ],
  healer: [
    { pieces: 2, textKey: 'Renewal lasts 4 s longer.', sets: { renewingSeconds: 4 } },
    { pieces: 4, textKey: "Deep Mend's channel is a third shorter.", sets: { deepMendChannel: 2 / 3 } },
    { pieces: 6, textKey: 'Radiance heals a third more.', sets: { radianceHeal: 4 / 3 } },
  ],
  mystic: [
    { pieces: 2, textKey: 'Ward holds a quarter more.', sets: { wardAbsorb: 1.25 } },
    { pieces: 4, textKey: 'Dream-Bolt harms a fifth more.', sets: { boltHarm: 1.2 } },
    { pieces: 6, textKey: 'Bind also Weakens its nightmare.', sets: { bindWeakens: true } },
  ],
};

/** The pieces a set's title counts to, its last step's, though up to one in each armor and jewelry slot can be worn. */
const SET_SIZE = 6;

/** The catalog key of the title of each role's set at each tier, its one placeholder the pieces worn. */
export const SET_TITLE_KEYS: Record<Role, Record<SetTier, string>> = {
  fighter: { 1: 'The Dawn Watch (%1$@/6)', 3: 'The Crypt Warden (%1$@/6)' },
  healer: { 1: 'The First Garden (%1$@/6)', 3: 'The Votive Flame (%1$@/6)' },
  mystic: { 1: 'The Green Oracle (%1$@/6)', 3: 'The Marsh Witch (%1$@/6)' },
};

/** How many worn pieces are of the line's set at the tier, up to one in each armor and jewelry slot. */
export function setPieces(equipment: Equipment, line: Role, tier: Tier): number {
  return Object.values(equipment).filter((item) => item?.line === line && item.tier === tier).length;
}

/** How many pieces of the line's set at the tier its title counts as worn: those worn, up to `SET_SIZE`, so nine read as 6/6. */
export function shownSetPieces(equipment: Equipment, line: Role, tier: Tier): number {
  return Math.min(SET_SIZE, setPieces(equipment, line, tier));
}

/**
 * The tier of the role's set whose steps count: the one with the most pieces worn, the higher on a
 * tie. None for a dreamer with no role or wearing no piece of their line.
 */
export function countingSetTier(equipment: Equipment, role: Role | undefined): SetTier | undefined {
  if (role === undefined) return undefined;
  const tiers = Object.values(equipment).flatMap((item) => (item?.line === role ? [item.tier] : []));
  const pieces = (tier: SetTier) => tiers.filter((worn) => worn === tier).length;
  return tiers.reduce<SetTier | undefined>(
    (counting, tier) => (counting === undefined || pieces(tier) > pieces(counting) || (pieces(tier) === pieces(counting) && tier > counting) ? tier : counting),
    undefined,
  );
}

/** The bonuses of every step the pieces worn of the role's counting set (`countingSetTier`) reach; none for a dreamer with no role or no piece of their line. */
export function setBonusesOf(equipment: Equipment, role: Role | undefined): SetBonuses {
  const tier = countingSetTier(equipment, role);
  if (role === undefined || tier === undefined) return NO_SET_BONUSES;
  const pieces = setPieces(equipment, role, tier);
  return SET_BONUSES[role].reduce<SetBonuses>((bonuses, step) => (pieces >= step.pieces ? { ...bonuses, ...step.sets } : bonuses), NO_SET_BONUSES);
}
