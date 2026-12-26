import type { LandLevels, SectorView, Sight } from '@somnio/protocol';
import type { Point } from './geometry.ts';
import { heading } from './heading.ts';
import type { Heading } from './heading.ts';
import { objectModel } from './modelRegistry.ts';
import type { ModelRegistry } from './modelRegistry.ts';
import { monsterKind } from './monsterKinds.ts';
import { sectorPointInSpace } from './sector.ts';
import type { Sector } from './sector.ts';

/** A sight where its placement stands in its sector's space, and, on a signpost, where each arm points. */
export interface PlacedSight {
  id: string;
  sight: Sight;
  position: Point;
  /** Each arm: the land it names, by its sector, and the way its board points in the space. */
  arms: { land: string; facing: Heading }[];
}

/** The id a sight of the sector goes by on the client: no frame carries it. */
export function sightId(sectorName: string, id: string): string {
  return `sight:${sectorName}/${id}`;
}

/** The sector's sights where they stand. The decoder holds each, and each arm, to a placement of the sector. */
export function placedSights(sector: SectorView, registry: ModelRegistry): PlacedSight[] {
  const placementOf = (id: string) => sector.placements.find((candidate) => candidate.id === id);
  return sector.sights.flatMap((sight) => {
    const placement = placementOf(sight.placement);
    if (placement === undefined) return [];
    const arms = (sight.arms ?? []).flatMap(({ placement: board, land }) => {
      const drawn = placementOf(board);
      const points = drawn === undefined ? undefined : objectModel(registry, drawn.modelId)?.points;
      return drawn === undefined || points === undefined ? [] : [{ land, facing: heading(points + drawn.yaw) }];
    });
    return [{ id: sightId(sector.name, sight.id), sight, position: sectorPointInSpace(sector, placement), arms }];
  });
}

/** The levels at home in each land the sector's signposts name, of every nightmare its spawns keep: none for a land that keeps none. */
export function landLevels(sector: SectorView, sectors: readonly Sector[]): LandLevels[] {
  const lands = new Set(sector.sights.flatMap(({ arms = [] }) => arms.map(({ land }) => land)));
  return [...lands].flatMap((land) => {
    const levels = (sectors.find(({ name }) => name === land)?.monsterSpawns ?? []).map(({ kind }) => monsterKind(kind).level);
    return levels.length === 0 ? [] : [{ land, lowest: Math.min(...levels), highest: Math.max(...levels) }];
  });
}
