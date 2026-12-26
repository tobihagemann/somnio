import { COMPANION_KINDS, allModelEntries, distance, modelForCharacter } from '@somnio/core';
import type { ModelRegistry, Point } from '@somnio/core';
import type { ModelPlan } from './modelPlan';

/** How often the models still to come are put in order again, and how far the view moves before each is measured afresh. */
const MODEL_ORDER = { everyMs: 500, movedMeters: 4 } as const;

/** Where in the models' order come the hands' models and the companions, which anyone in view may bring, and what no committed land shows. */
const MODEL_METERS = { anyone: 25, last: 1e6 } as const;

/** The order the models still to come load in, by how far off each counts as the player moves through the world. */
export class ModelOrder {
  /** How far off each model of the committed world is on foot. */
  readonly plan: ModelPlan;
  private readonly registry: ModelRegistry;
  /** When the models were last put in order, and for what. */
  private last: { space: string; entering: boolean; atMs: number } | undefined;
  /** How far off each was as they were last measured (`metersOnFoot`), from where. */
  private measured: { space: string; at: Point; meters: ReadonlyMap<string, number> } | undefined;

  constructor(plan: ModelPlan, registry: ModelRegistry) {
    this.plan = plan;
    this.registry = registry;
  }

  /** Has the next frame put the models in order again. */
  restart(): void {
    this.last = undefined;
  }

  /**
   * By stem, how far off each model counts from `at` in the space: on foot, or by what in the space waits for
   * it (`awaited`) where that is nearer. While `entering` a world nothing is seen of yet, only the awaited
   * ones are in it. `undefined` while the last order still stands, which it does for a while in the same
   * space. `awaited` is read only for a new order.
   */
  next(space: string, at: Point, entering: boolean, nowMs: number, awaited: Iterable<{ stem: string; away: number }>): ReadonlyMap<string, number> | undefined {
    const { last } = this;
    if (last !== undefined && last.space === space && last.entering === entering && nowMs - last.atMs < MODEL_ORDER.everyMs) {
      // Read once the first requests are under way and nothing of the world is seen, since it takes longer than a frame has.
      if (entering) this.plan.read();
      return undefined;
    }
    this.last = { space, entering, atMs: nowMs };
    const meters = new Map<string, number>(entering ? [] : this.metersOnFoot(space, at));
    for (const { stem, away } of awaited) meters.set(stem, Math.min(away, meters.get(stem) ?? Infinity));
    return meters;
  }

  /** By stem, how far off every model of the pack is on foot, measured afresh once the view has moved a way. */
  private metersOnFoot(space: string, at: Point): ReadonlyMap<string, number> {
    const { measured } = this;
    if (measured?.space === space && distance(at, measured.at) <= MODEL_ORDER.movedMeters) return measured.meters;
    const meters = this.plan.metersFrom(space, at);
    const anyone = [...this.registry.handModels.map(({ stem }) => stem), ...COMPANION_KINDS.map((kind) => modelForCharacter(this.registry, kind)?.stem)];
    for (const stem of anyone) if (stem !== undefined) meters.set(stem, Math.min(MODEL_METERS.anyone, meters.get(stem) ?? Infinity));
    for (const { stem } of allModelEntries(this.registry)) if (!meters.has(stem)) meters.set(stem, MODEL_METERS.last);
    this.measured = { space, at, meters };
    return meters;
  }
}
