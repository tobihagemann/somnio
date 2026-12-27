import { onTestFinished, vi } from 'vitest';

/** What was painted on one canvas: the text, each filled rect with its color and its width, and the color of each filled path. */
interface Painted {
  texts: { text: string; color: string }[];
  fills: { color: string; left: number; top: number; width: number }[];
  shapes: string[];
}

/** Records what every canvas made from here on is painted with, since happy-dom paints nothing. `vi.restoreAllMocks` ends it, and the paths happy-dom has none of either go with the test. */
export function recordCanvases(): (canvas: HTMLCanvasElement) => Painted {
  if (!('Path2D' in globalThis)) {
    globalThis.Path2D = class {
      moveTo() {}
      lineTo() {}
      closePath() {}
    } as unknown as typeof Path2D;
    onTestFinished(() => void Reflect.deleteProperty(globalThis, 'Path2D'));
  }
  const recorded = new WeakMap<HTMLCanvasElement, { painted: Painted; context: object }>();
  const of = (canvas: HTMLCanvasElement) => {
    const known = recorded.get(canvas);
    if (known !== undefined) return known;
    const painted: Painted = { texts: [], fills: [], shapes: [] };
    const recording = {
      canvas,
      fillStyle: '',
      createRadialGradient: () => ({ addColorStop() {} }),
      measureText: (text: string) => ({ width: 8 * text.length }),
      fillText(text: string) {
        painted.texts.push({ text, color: this.fillStyle });
      },
      fillRect(left: number, top: number, width: number) {
        painted.fills.push({ color: this.fillStyle, left, top, width });
      },
      fill() {
        painted.shapes.push(this.fillStyle);
      },
    };
    // Whatever else is drawn, as the maps are on canvases of their own, does nothing here.
    const context = new Proxy(recording, { get: (own, name) => (name in own ? own[name as keyof typeof own] : () => undefined) });
    const made = { painted, context };
    recorded.set(canvas, made);
    return made;
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return of(this).context as never;
  });
  return (canvas) => of(canvas).painted;
}
