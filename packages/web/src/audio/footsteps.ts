/**
 * Where a stepping body's feet come down: at the contacts of the gait clip it plays, on the floor
 * the ground is painted with under it.
 */
import type { FootstepSounds, FootstepSurface, GroundSurface, Point } from '@somnio/core';
import { sampleGroundField } from '@/scene/groundField';
import type { GroundField } from '@/scene/groundField';
import { GROUND_MATERIAL_IDS, GROUND_USES, isFloorMaterialId } from '@/scene/groundMaterials';

/** The fractions of the clip at which the body's feet come down, or `undefined` for a body that steps silently or a clip that is no gait. */
export function footContacts(footsteps: FootstepSounds, characterModelId: string, clip: string): readonly number[] | undefined {
  const contacts = footsteps.bodies[characterModelId]?.contacts ?? (footsteps.models.includes(characterModelId) ? footsteps.contacts : undefined);
  return contacts !== undefined && Object.hasOwn(contacts, clip) ? contacts[clip] : undefined;
}

/**
 * Which of the contacts a clip looping on from `from` to `to`, as fractions of it, passed: past its end
 * and round again when `to` is less. Of several passed in one slow frame it is the one that bears most by
 * `gains`, since feet that come down together are heard as one.
 */
export function footDown(contacts: readonly number[], gains: readonly number[] | undefined, from: number, to: number): number | undefined {
  let down: number | undefined;
  for (const [index, contact] of contacts.entries()) {
    const passed = from <= to ? from <= contact && contact < to : from <= contact || contact < to;
    if (passed && (down === undefined || (gains?.[index] ?? 0) > (gains?.[down] ?? 0))) down = index;
  }
  return down;
}

/** The floor whose takes a person's footstep plays on a surface, and a fallen one's scrape: water has none, and sounds as grass. */
export function footstepOn(surface: GroundSurface): FootstepSurface {
  return surface === 'water' ? 'grass' : surface;
}

/** What a foot at `at` comes down on: the heaviest floor material of its sector's field there, or the sector's background before its field arrives. */
export function groundSurface(field: GroundField | undefined, backgroundMaterialId: string, at: Point): GroundSurface {
  // A background with no recipe draws the first, as the field does.
  if (field === undefined) return GROUND_USES[isFloorMaterialId(backgroundMaterialId) ? backgroundMaterialId : GROUND_MATERIAL_IDS[0]].footstep;
  const weights = sampleGroundField(field, at.x, at.z);
  let heaviest = 0;
  for (let index = 1; index < GROUND_MATERIAL_IDS.length; index += 1) if (weights[index]! > weights[heaviest]!) heaviest = index;
  return GROUND_USES[GROUND_MATERIAL_IDS[heaviest]!].footstep;
}
