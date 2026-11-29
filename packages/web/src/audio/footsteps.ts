/**
 * Where a stepping body's feet come down: at the contacts of the gait clip it plays, on the floor
 * the ground is painted with under it.
 */
import type { FootstepSounds, FootstepSurface, Point } from '@somnio/core';
import { sampleGroundField } from '@/scene/groundField';
import type { GroundField } from '@/scene/groundField';
import { GROUND_MATERIAL_IDS, groundMaterialChannel } from '@/scene/groundMaterials';
import type { GroundMaterialId } from '@/scene/groundMaterials';

const FOOTSTEP_SURFACE: Record<GroundMaterialId, FootstepSurface> = {
  'grass-meadow': 'grass',
  'forest-floor': 'grass',
  'dirt-path': 'grass',
  'cobble-town': 'stone',
  'stone-arena': 'stone',
  'wood-warm': 'wood',
  'leaf-litter': 'grass',
};

/** The fractions of the clip at which the body's feet come down, or `undefined` for a body that steps silently or a clip that is no gait. */
export function footContacts(footsteps: FootstepSounds, characterModelId: string, clip: string): readonly number[] | undefined {
  return footsteps.models.includes(characterModelId) && Object.hasOwn(footsteps.contacts, clip) ? footsteps.contacts[clip] : undefined;
}

/** How many contacts a clip looping on from `from` to `to`, as fractions of it, passed: past its end and round again when `to` is less. */
export function contactsPassed(contacts: readonly number[], from: number, to: number): number {
  return contacts.filter((contact) => (from <= to ? from <= contact && contact < to : from <= contact || contact < to)).length;
}

/** What a foot at `at` comes down on: the heaviest floor material of its sector's field there, or the sector's background before its field arrives. */
export function footstepSurface(field: GroundField | undefined, backgroundMaterialId: string, at: Point): FootstepSurface {
  // A background with no recipe draws the first, as the field does.
  if (field === undefined) return FOOTSTEP_SURFACE[GROUND_MATERIAL_IDS[groundMaterialChannel(backgroundMaterialId) ?? 0]!];
  const weights = sampleGroundField(field, at.x, at.z);
  let heaviest = 0;
  for (let channel = 1; channel < GROUND_MATERIAL_IDS.length; channel += 1) if (weights[channel]! > weights[heaviest]!) heaviest = channel;
  return FOOTSTEP_SURFACE[GROUND_MATERIAL_IDS[heaviest]!];
}
