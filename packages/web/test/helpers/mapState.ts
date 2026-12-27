import { onTestFinished, vi } from 'vitest';
import { NO_QUESTS, NO_SEEN_GROUND, OUTDOOR_SPACE_ID, reveal } from '@somnio/core';
import type { Point, SeenGround } from '@somnio/core';
import { committedSectors } from '@/splash/sectors';
import type { MapState } from '@/ui/mapPainter';

const LANDS = committedSectors().filter(({ kind }) => kind === 'outdoor');

/** The ground seen from these points of the space outdoors. */
export function seenFrom(...points: Point[]): SeenGround {
  return points.reduce<SeenGround>((seen, point) => reveal(seen, LANDS, point).seen, NO_SEEN_GROUND);
}

/** The player in the town, alone and away from its people and doors, with nothing explored and no quest, but for `rest`. */
export function stateOf(rest: Partial<MapState> = {}): MapState {
  return {
    spaceId: OUTDOOR_SPACE_ID,
    seen: NO_SEEN_GROUND,
    quests: NO_QUESTS,
    role: undefined,
    people: 'vigils',
    entities: new Map(),
    sensed: [],
    loot: new Map(),
    hunters: new Set(),
    self: { at: { x: 24, z: 24 }, facing: 0 },
    night: 0,
    ...rest,
  };
}

/** How wide a recorded canvas takes every letter to be, in px. */
export const LETTER_PIXELS = 9;

export interface Op {
  name: string;
  args: unknown[];
}

/** The calls on a canvas's context, in their order. */
export type CanvasOps = Op[] & { canvas: HTMLCanvasElement };

/** Gives every canvas made from here on a context that records the calls on it, and hands back each canvas's record in the order the contexts were asked for. */
export function recordedContexts(): CanvasOps[] {
  const contexts = new Map<HTMLCanvasElement, object>();
  const records: CanvasOps[] = [];
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const known = contexts.get(this);
    if (known !== undefined) return known as never;
    const ops: CanvasOps = Object.assign([], { canvas: this });
    records.push(ops);
    const own: Record<string, unknown> = { canvas: this };
    const context = new Proxy(own, {
      get: (held, name: string) =>
        name in held
          ? held[name]
          : (...args: unknown[]) => {
              ops.push({ name, args });
              if (name === 'measureText') return { width: String(args[0]).length * LETTER_PIXELS };
              return name.startsWith('create') ? { addColorStop() {} } : undefined;
            },
      set: (held, name: string, value) => {
        held[name] = value;
        if (name === 'globalCompositeOperation') ops.push({ name, args: [value] });
        return true;
      },
    });
    contexts.set(this, context);
    return context as never;
  });
  onTestFinished(() => spy.mockRestore());
  return records;
}

/** Stands in for the browser's images, which load as the test says, a map's picture by its name and any other by its URL, and lists the maps' pictures asked for. */
export function heldPictures() {
  const asked = new Map<string, () => Promise<void>>();
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | undefined;

      set src(url: string) {
        asked.set(url, async () => {
          this.onload?.();
          await Promise.resolve();
        });
      }

      decode(): Promise<void> {
        return Promise.resolve();
      }
    },
  );
  onTestFinished(() => void vi.unstubAllGlobals());
  return {
    asked: () => [...asked.keys()].map((url) => /^\/assets\/Maps\/(\w+)\.webp$/.exec(url)?.[1]).filter((name) => name !== undefined && name !== 'cloud'),
    load: (picture: string) => asked.get(picture.startsWith('/') ? picture : `/assets/Maps/${picture}.webp`)!(),
  };
}
