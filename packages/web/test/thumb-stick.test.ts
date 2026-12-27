import { describe, expect, it, vi } from 'vitest';
import { STICK_ZONE, ThumbStick } from '@/ui/thumbStick';

/**
 * A finger's stick on its own, against `happy-dom`: what it tells of a thumb by where that thumb is, and
 * where its rim and knob then stand. What the walk does with it is in `gameplay-session.test.ts` and
 * `ui.test.ts`.
 */

/** A stick whose square's left top corner lies at 100, 200 on the page, pressed at points of that square. */
function stickAt() {
  const told: (string | [number, string])[] = [];
  const stick = new ThumbStick({
    onPush: (heading, gait) => told.push([Math.round(heading), gait]),
    onRest: () => told.push('rest'),
    onLift: (walkOn) => told.push(walkOn ? 'walks on' : 'stands'),
  });
  vi.spyOn(stick.root, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 200, STICK_ZONE, STICK_ZONE));
  const pointer = (type: string, x: number, y: number, pointerId = 5): void => {
    stick.root.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: 'touch', button: 0, clientX: 100 + x, clientY: 200 + y }));
  };
  const base = stick.root.querySelector<HTMLElement>('.hud-stick__base')!;
  const knob = stick.root.querySelector<HTMLElement>('.hud-stick__knob')!;
  const read = (node: HTMLElement, ...names: ('left' | 'top')[]): number[] => names.map((name) => Number.parseFloat(node.style[name]));
  /** Where the rim's middle and the knob's stand in the square. */
  const stands = () => {
    const [left = 0, top = 0] = read(base, 'left', 'top');
    const [x = 0, y = 0] = knob.style.translate.split(' ').map(Number.parseFloat);
    return { rim: [left, top], knob: [left + x, top + y] };
  };
  const looks = (): string[] => [...stick.root.classList].slice(1).map((name) => name.replace('hud-stick--', ''));
  return { stick, told, pointer, stands, looks };
}

const MIDDLE = STICK_ZONE / 2;
/** The rim's radius. */
const RIM = 56;

describe("a finger's stick", () => {
  it('stands its rim where the thumb lands, inside its square, and in its middle for one that lands near it', () => {
    const { pointer, stands } = stickAt();
    const landed = ([x, y]: [number, number]) => {
      pointer('pointerdown', x, y);
      const at = stands();
      pointer('pointerup', x, y);
      return at;
    };
    expect(landed([62, 110])).toEqual({ rim: [62, 110], knob: [62, 110] });
    expect(landed([MIDDLE + 20, MIDDLE])).toEqual({ rim: [MIDDLE, MIDDLE], knob: [MIDDLE + 20, MIDDLE] });
    expect(landed([20, 110]).rim).toEqual([62, 110]);
    expect(stands()).toEqual({ rim: [MIDDLE, MIDDLE], knob: [MIDDLE, MIDDLE] });
  });

  it('keeps the knob under the thumb out to the rim, and on it past that', () => {
    const { pointer, stands } = stickAt();
    pointer('pointerdown', MIDDLE, MIDDLE);
    const knobs = [10, RIM, 2 * RIM].map((far) => {
      pointer('pointermove', MIDDLE - far, MIDDLE);
      return stands().knob;
    });
    expect(knobs).toEqual([
      [MIDDLE - 10, MIDDLE],
      [MIDDLE - RIM, MIDDLE],
      [MIDDLE - RIM, MIDDLE],
    ]);
  });

  it('tells a rest in the middle, a jog under 0.55 of the rim, and a run from there, the way the screen shows the world', () => {
    const { pointer, told } = stickAt();
    pointer('pointerdown', MIDDLE, MIDDLE);
    for (const share of [0.13, 0.14, 0.54, 0.55, 0.1]) pointer('pointermove', MIDDLE, MIDDLE - RIM * share);
    // Up on the yawed screen is neither north nor west.
    expect(told).toEqual(['rest', [215, 'jog'], [215, 'jog'], [215, 'run'], 'rest']);
    told.length = 0;
    pointer('pointermove', MIDDLE + RIM, MIDDLE);
    pointer('pointermove', MIDDLE, MIDDLE + RIM);
    expect(told).toEqual([
      [125, 'run'],
      [35, 'run'],
    ]);
  });

  it('walks on for a thumb that lifts on the dashed ring, and stands for one inside it or in the middle', () => {
    const { pointer, told, looks } = stickAt();
    const lifted = (share: number): unknown[] => {
      pointer('pointerdown', MIDDLE, MIDDLE);
      pointer('pointermove', MIDDLE + RIM * share, MIDDLE);
      const ready = looks().includes('ready');
      pointer('pointerup', MIDDLE + RIM * share, MIDDLE);
      return [ready, told.splice(0).at(-1), looks()];
    };
    expect(lifted(1.6)).toEqual([true, 'walks on', ['locked']]);
    expect(lifted(1.59)).toEqual([false, 'stands', []]);
    expect(lifted(0)).toEqual([false, 'rest', []]);
  });

  it('walks on or stands by where the thumb lifts, not where it last moved', () => {
    const { pointer, told } = stickAt();
    const lifted = (moved: number, up: number): unknown => {
      pointer('pointerdown', MIDDLE, MIDDLE);
      pointer('pointermove', MIDDLE + RIM * moved, MIDDLE);
      pointer('pointerup', MIDDLE + RIM * up, MIDDLE);
      return told.splice(0).at(-1);
    };
    expect([lifted(1.62, 1.58), lifted(1.58, 1.62)]).toEqual(['stands', 'walks on']);
  });

  it('shows the walk that goes on until it ends, or the thumb lands again', () => {
    const { stick, pointer, told, looks, stands } = stickAt();
    const walkOn = (): void => {
      pointer('pointerdown', MIDDLE, MIDDLE);
      pointer('pointermove', MIDDLE, MIDDLE + 2 * RIM);
      pointer('pointerup', MIDDLE, MIDDLE + 2 * RIM);
    };
    walkOn();
    stick.followLocked(true);
    expect([looks(), stands().knob]).toEqual([['locked'], [MIDDLE, MIDDLE + RIM]]);
    stick.followLocked(false);
    expect([looks(), stands().knob]).toEqual([[], [MIDDLE, MIDDLE]]);
    walkOn();
    told.length = 0;
    pointer('pointerdown', MIDDLE, MIDDLE);
    expect([looks(), told]).toEqual([['held'], ['rest']]);
  });

  it.each<[string, (made: ReturnType<typeof stickAt>) => void]>([
    ['the browser takes the touch', ({ pointer }) => pointer('pointercancel', MIDDLE + 2 * RIM, MIDDLE)],
    ['the touch is lost', ({ pointer }) => pointer('lostpointercapture', MIDDLE + 2 * RIM, MIDDLE)],
    ['it is let go of', ({ stick }) => stick.letGo()],
  ])('rests, past the ring too, where %s, and hears nothing more of that thumb', (_label, lose) => {
    const made = stickAt();
    const { pointer, told, looks } = made;
    pointer('pointerdown', MIDDLE, MIDDLE);
    pointer('pointermove', MIDDLE + 2 * RIM, MIDDLE);
    told.length = 0;
    lose(made);
    pointer('pointermove', MIDDLE, MIDDLE + RIM);
    pointer('pointerup', MIDDLE, MIDDLE + RIM);
    expect([told, looks()]).toEqual([['rest'], []]);
  });

  it('follows one thumb at a time', () => {
    const { pointer, told } = stickAt();
    pointer('pointerdown', MIDDLE, MIDDLE);
    pointer('pointerdown', MIDDLE + RIM, MIDDLE, 6);
    pointer('pointermove', MIDDLE + RIM, MIDDLE, 6);
    pointer('pointerup', MIDDLE + RIM, MIDDLE, 6);
    expect(told).toEqual(['rest']);
  });
});
