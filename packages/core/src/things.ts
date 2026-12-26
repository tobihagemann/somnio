import { SOMNIO_PROTOCOL_CONSTANTS, requireEntityIds } from '@somnio/protocol';
import type { SectorView, Thing, ThingAlso, ThingVerb } from '@somnio/protocol';
import type { Point } from './geometry.ts';
import { SOMNIO_CONSTANTS } from './constants.ts';
import { objectModel } from './modelRegistry.ts';
import type { ModelRegistry } from './modelRegistry.ts';
import { heldQuest, isQuestId, objectiveGoal, quest } from './quests.ts';
import type { ActiveQuest, QuestLog, QuestObjective } from './quests.ts';
import type { ReachTarget } from './reach.ts';
import { sectorPointInSpace } from './sector.ts';

/**
 * Things of the land a quest asks a dreamer to do something to: a lamp to light, a well to dig out.
 * What is done to one is done for that dreamer alone and kept with the quest, so every rule here reads
 * a dreamer's quest log, and the client draws a thing from the same log the server judges it by.
 */

/**
 * How long each verb takes. A verb that `kneels` is done down on the knees, its time counting the
 * way down, and any other standing, with a reach of the hand that comes again while it lasts.
 */
export const HANDLING: Record<ThingVerb, { seconds: number; kneels?: true }> = {
  light: { seconds: 1.2 },
  douse: { seconds: 1.2 },
  open: { seconds: 2.4 },
  dig: { seconds: 3.2, kneels: true },
  ring: { seconds: 1 },
  pick: { seconds: 1.2 },
  brush: { seconds: 3, kneels: true },
  turn: { seconds: 2.4 },
  cut: { seconds: 1.2 },
  set: { seconds: 2.6, kneels: true },
  search: { seconds: 2.8, kneels: true },
};

/** How near a dreamer's center has to come to what a thing's model takes up on the ground: at arm's length from it. */
export const HANDLE_REACH_METERS = 0.7;

/** How near a walk steps up to it: as near as a body comes to what blocks it. */
const HANDLE_STANCE_METERS = SOMNIO_CONSTANTS.playerRadius + 0.05;

/** Every placement the thing changes once done, its own first, each with the model it is drawn as then and when its change sets out. */
export function thingChanges({ placement, doneModelId, also = [] }: Thing): ThingAlso[] {
  return doneModelId === undefined ? [] : [{ placement, doneModelId, after: 0 }, ...also];
}

/**
 * A thing by its id, where it stands in its sector's space, and as what a dreamer reaches for: what
 * its model blocks there, or its footprint where it blocks nothing.
 */
export interface PlacedThing extends ReachTarget {
  id: string;
  sector: string;
  thing: Thing;
  position: Point;
}

/** The id a thing of the sector goes by on the wire and in a quest log. */
export function thingId(sectorName: string, id: string): string {
  return `thing:${sectorName}/${id}`;
}

/** The sector's things where they stand. The decoder holds each to a placement of the sector. */
export function placedThings(sector: SectorView, registry: ModelRegistry): PlacedThing[] {
  return sector.things.flatMap((thing) => {
    const placement = sector.placements.find((candidate) => candidate.id === thing.placement);
    if (placement === undefined) return [];
    const position = sectorPointInSpace(sector, placement);
    const rule = objectModel(registry, placement.modelId);
    const { width, depth } = rule?.footprint ?? { width: 0, depth: 0 };
    const extent = rule !== undefined && rule.colliders.length > 0 ? rule.colliders : [{ x: -width / 2, z: -depth / 2, width, depth }];
    const reached = { transform: { ...position, yaw: placement.yaw }, extent, reach: HANDLE_REACH_METERS, stance: HANDLE_STANCE_METERS };
    return [{ id: thingId(sector.name, thing.id), sector: sector.name, thing, position, ...reached }];
  });
}

/** Where a thing stands for a dreamer: `open` while a quest asks them to handle it, `done` once they have, and `scenery` otherwise (`thingStanding`). */
export type ThingStanding = 'scenery' | 'open' | 'done';

/** Whether the objective asks for the group of things the thing is one of. */
function asksFor(objective: QuestObjective, sector: string, { group }: Thing): boolean {
  return (objective.kind === 'handle' || objective.kind === 'lead') && objective.sector === sector && objective.things === group;
}

/**
 * How the thing stands for the dreamer with the log. Once a quest that asked for its group is turned in, every
 * thing of the group is done, one the dreamer never handled included. One with no verb is done only while a
 * quest held has met its objective, so a gate that fell shut for a dreamer stands open again after the telling.
 */
export function thingStanding(log: QuestLog, sector: string, thing: Thing): ThingStanding {
  let done = false;
  const id = thingId(sector, thing.id);
  for (const held of log.active) {
    for (const [index, objective] of heldQuest(held).objectives.entries()) {
      if (!asksFor(objective, sector, thing)) continue;
      const met = (held.progress[index] ?? 0) >= objectiveGoal(objective);
      if (thing.verb === undefined ? met : held.handled?.includes(id) === true) done = true;
      else if (thing.verb !== undefined && !met) return 'open';
    }
  }
  if (done) return 'done';
  const turnedIn =
    thing.verb !== undefined &&
    log.done.some((questId) => isQuestId(questId) && quest(questId).objectives.some((objective) => asksFor(objective, sector, thing)));
  return turnedIn ? 'done' : 'scenery';
}

/** The log with the thing handled: for each quest held that asks for it and does not have it yet, one more toward its objective. The log itself where none does. */
export function withHandled(log: QuestLog, sector: string, thing: Thing): QuestLog {
  if (thingStanding(log, sector, thing) !== 'open') return log;
  const id = thingId(sector, thing.id);
  const active = log.active.map((held): ActiveQuest => {
    if (held.handled?.includes(id) === true) return held;
    let counted = false;
    const progress = heldQuest(held).objectives.map((objective, index) => {
      const before = held.progress[index] ?? 0;
      if (objective.kind !== 'handle' || !asksFor(objective, sector, thing) || before >= objectiveGoal(objective)) return before;
      counted = true;
      return before + 1;
    });
    return counted ? { ...held, progress, handled: [...(held.handled ?? []), id] } : held;
  });
  return { ...log, active };
}

/** The things a stored row names as handled for a quest, read as the wire reads them, or `undefined` for anything else. */
export function storedThings(raw: unknown): string[] | undefined {
  try {
    return requireEntityIds({ handled: raw }, 'handled', 'row', SOMNIO_PROTOCOL_CONSTANTS.maxHandledThings);
  } catch {
    return undefined;
  }
}

/** Whether the dreamer with the log has done every thing of the group in the sector, as they have the pots whose smoke calms a comb. */
export function groupDone(log: QuestLog, sector: SectorView, group: string): boolean {
  const things = sector.things.filter((thing) => thing.group === group);
  return things.length > 0 && things.every((thing) => thingStanding(log, sector.name, thing) === 'done');
}
