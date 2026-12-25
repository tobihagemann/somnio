import { ABILITIES } from '@somnio/core';
import type { AbilityId, EffectId } from '@somnio/core';
import type { Spec } from '@somnio/protocol';
import type { SlotOneLook } from './belt';

/**
 * The pictures of what a dreamer can do, from the asset pack's `UI/Abilities/`, where
 * `Scripts/bundle-web-assets.sh` names each one. A talent that works by itself keeps its glyph
 * (`hudIcons.ts`).
 */
export const ABILITY_PICTURES: Record<AbilityId, string> = {
  cleave: '/assets/UI/Abilities/cleave.png',
  challenge: '/assets/UI/Abilities/challenge.png',
  brace: '/assets/UI/Abilities/brace.png',
  lunge: '/assets/UI/Abilities/lunge.png',
  rally: '/assets/UI/Abilities/rally.png',
  'deep-mend': '/assets/UI/Abilities/deep-mend.png',
  renewal: '/assets/UI/Abilities/renewal.png',
  radiance: '/assets/UI/Abilities/radiance.png',
  calm: '/assets/UI/Abilities/calm.png',
  ward: '/assets/UI/Abilities/ward.png',
  weaken: '/assets/UI/Abilities/weaken.png',
  bind: '/assets/UI/Abilities/bind.png',
  'dream-bolt': '/assets/UI/Abilities/dream-bolt.png',
  veil: '/assets/UI/Abilities/veil.png',
  'shield-wall': '/assets/UI/Abilities/shield-wall.png',
  flurry: '/assets/UI/Abilities/flurry.png',
  'shared-light': '/assets/UI/Abilities/shared-light.png',
  moonstrike: '/assets/UI/Abilities/moonstrike.png',
  'creeping-dark': '/assets/UI/Abilities/creeping-dark.png',
  'call-shade': '/assets/UI/Abilities/call-shade.png',
  'recall-shade': '/assets/UI/Abilities/recall-shade.png',
};

/** Slot 1's picture for what it does at the target. */
export const SLOT_ONE_PICTURES: Record<SlotOneLook, string> = {
  attack: '/assets/UI/Abilities/attack.png',
  mend: '/assets/UI/Abilities/mend.png',
  raise: '/assets/UI/Abilities/raise.png',
};

/** What each path is shown by where a dreamer chooses one. */
export const PATH_PICTURES: Record<Spec, string> = {
  'fighter-tank': ABILITY_PICTURES.brace,
  'fighter-blades': SLOT_ONE_PICTURES.attack,
  'healer-mender': ABILITY_PICTURES['deep-mend'],
  'healer-warden': SLOT_ONE_PICTURES.mend,
  'mystic-shadow': ABILITY_PICTURES.veil,
  'mystic-summoner': ABILITY_PICTURES['call-shade'],
};

/** The ability that puts each effect on its holder. An elite's trait, a boss's fight state, and what a talent gives have none. */
const EFFECT_ABILITIES = new Map<EffectId, AbilityId>(
  (Object.keys(ABILITIES) as AbilityId[]).flatMap((abilityId) => {
    const { does } = ABILITIES[abilityId];
    return 'effectId' in does ? [[does.effectId, abilityId] as const] : [];
  }),
);

/** The picture of the ability an effect comes from, or `undefined` for one that comes from none. */
export function effectPicture(effectId: EffectId): string | undefined {
  const abilityId = EFFECT_ABILITIES.get(effectId);
  return abilityId === undefined ? undefined : ABILITY_PICTURES[abilityId];
}
