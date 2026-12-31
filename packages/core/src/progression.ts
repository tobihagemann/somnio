import { ROLES } from '@somnio/protocol';
import type { Service, Role, Spec } from '@somnio/protocol';
import type { BaseItemId } from './items.ts';
import type { LevelProgress } from './levels.ts';
import type { QuestId } from './quests.ts';
import type { Bars } from './specs.ts';
import type { HeldTalent } from './talents.ts';

/** The quest each master gives a dreamer with no role. Only its turn-in makes the role theirs. */
export const TRIAL_QUESTS: Record<Role, QuestId> = { fighter: 'fighter-trial', healer: 'healer-trial', mystic: 'mystic-trial' };

/** What a trial gives besides its role, common: the Healer their Moonstone, and the Mystic a focus. */
export const TRIAL_REWARDS: Partial<Record<Role, BaseItemId>> = { healer: 'moonstone', mystic: 'wand' };

/**
 * What a dreamer has grown into: their level and the experience gathered since it (`LevelProgress`),
 * the role a master made theirs for good, the path in use, every talent they hold, in the role's
 * tree and in each path's, and each bar they began. The rules read it only through the build in use
 * (`activeBuild`).
 */
export interface Progression extends LevelProgress {
  role: Role | undefined;
  spec: Spec | undefined;
  talents: HeldTalent[];
  bars: Bars;
}

/** Where every dreamer starts: the first level, no role, no path, no talent, and no bar begun. */
export const NO_PROGRESSION: Progression = { level: 1, experience: 0, role: undefined, spec: undefined, talents: [], bars: {} };

const ROLE_LABEL_KEYS: Record<Role, string> = { fighter: 'Fighter', healer: 'Healer', mystic: 'Mystic' };

/** The catalog key of a role's display name. */
export function roleLabelKey(role: Role): string {
  return ROLE_LABEL_KEYS[role];
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

/** Each role's master by name, as their hall's sector names them: who gives the role's trial and takes back its talents. */
export const MASTER_NAMES: Record<Role, string> = { fighter: 'Pugnax', healer: 'Sana', mystic: 'Tacita' };

/** The role a master teaches; `undefined` for a service that is no master's. */
export function masterRole(service: 'fighterMaster' | 'healerMaster' | 'mysticMaster'): Role;
export function masterRole(service: Service): Role | undefined;
export function masterRole(service: Service): Role | undefined {
  switch (service) {
    case 'fighterMaster':
      return 'fighter';
    case 'healerMaster':
      return 'healer';
    case 'mysticMaster':
      return 'mystic';
    case 'shopkeeper':
    case 'bountyBoard':
    case 'smith':
    case 'market':
    case 'chest':
      return undefined;
  }
}
