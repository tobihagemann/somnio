/**
 * Where a stepping body's feet come down: at the contacts of the gait clip it plays, on the floor
 * the ground is painted with under it.
 */
import type { FootstepSounds, FootstepSurface, Point } from '@somnio/core';
import { sampleGroundField } from '@/scene/groundField';
import type { GroundField } from '@/scene/groundField';
import { GROUND_MATERIAL_IDS, GROUND_USES, isGroundMaterialId } from '@/scene/groundMaterials';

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
  if (field === undefined) return GROUND_USES[isGroundMaterialId(backgroundMaterialId) ? backgroundMaterialId : GROUND_MATERIAL_IDS[0]].footstep;
  const weights = sampleGroundField(field, at.x, at.z);
  let heaviest = 0;
  for (let index = 1; index < GROUND_MATERIAL_IDS.length; index += 1) if (weights[index]! > weights[heaviest]!) heaviest = index;
  return GROUND_USES[GROUND_MATERIAL_IDS[heaviest]!].footstep;
}
