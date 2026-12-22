import { describe, expect, it } from 'vitest';
import type { CueId, FootstepSurface, SoundCue } from '@somnio/core';
import { DragVoices } from '@/audio/dragVoices';
import type { Listener } from '@/audio/hearing';
import type { SoundClip } from '@/audio/soundClips';
import { FakeAudioContext, only } from './helpers/fakeAudio';
import type { FakeBufferSource, FakeGainNode, FakeStereoPannerNode } from './helpers/fakeAudio';

const START = 10;
const FRAME = 0.01;
const TAKE_SECONDS = 1.15;
const LISTENER: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
const CUES: Partial<Record<CueId, SoundCue>> = Object.fromEntries(
  (['grass', 'stone', 'wood'] as const).map((surface) => [
    `action-drag-${surface}`,
    { clips: [`${surface}-1`, `${surface}-2`], vary: 'pitch' } satisfies SoundCue,
  ]),
);

/** A holder and a fallen body on their rope along x over a fake context. `rolls` are the random draws, 0.5 once spent. */
function dragging(options: { gap?: number; rolls?: number[]; heldId?: string } = {}) {
  const context = new FakeAudioContext();
  context.currentTime = START;
  const bus = context.createGain();
  const clip: SoundClip = { url: '', gain: 0, start: 0, impact: 0, loop: undefined };
  const clips = { buffer: (file: string) => ({ file, duration: TAKE_SECONDS }) as unknown as AudioBuffer, clip: () => clip };
  const rolls = [...(options.rolls ?? [])];
  const voices = new DragVoices(
    context.asContext(),
    bus as unknown as AudioNode,
    clips,
    CUES,
    () => rolls.shift() ?? 0.5,
    () => {},
  );
  const heldId = options.heldId ?? 'fallen';
  const drag = { held: 0, holder: options.gap ?? 1.2, surface: 'grass' as FootstepSurface, on: true };
  const frame = (): void => {
    context.currentTime += FRAME;
    voices.sight(drag.on ? [{ heldId, surface: drag.surface }] : []);
    voices.update(LISTENER, () => ({ x: drag.held, z: 0 }), true);
  };
  /** Walks the holder `meters` on at `speed`, the body following once the rope is taut. */
  const walk = (meters: number, speed = 1): void => {
    const frames = Math.round(meters / speed / FRAME);
    for (let step = 0; step < frames; step += 1) {
      drag.holder += meters / frames;
      drag.held = Math.max(drag.held, drag.holder - 1.2);
      frame();
    }
  };
  const wait = (seconds: number): void => {
    for (let step = Math.round(seconds / FRAME); step > 0; step -= 1) frame();
  };
  const files = (): string[] => context.sources.map((source) => source.buffer!.file);
  frame();
  return { context, drag, frame, walk, wait, files };
}

/** A take's nodes: its rise and its fall, then its pull's level, its level by distance, and its pan. */
function takeOf(source: FakeBufferSource) {
  const rise = only<FakeGainNode>(source.outputs);
  const fall = only<FakeGainNode>(rise.outputs);
  const level = only<FakeGainNode>(fall.outputs);
  const distance = only<FakeGainNode>(level.outputs);
  return { rise, fall, level, distance, panner: only<FakeStereoPannerNode>(distance.outputs) };
}

describe('the scrape of the fallen dragged', () => {
  it('is silent while the slack rope pays out, and starts as the body first moves', () => {
    const { files, walk } = dragging({ gap: 0.7 });
    walk(0.45);
    expect(files()).toEqual([]);
    walk(0.3);
    expect(files()).toHaveLength(1);
  });

  it('starts a take as the body moves and every half meter after, taking turns between the pair', () => {
    const { context, walk, files } = dragging({ rolls: [0] });
    walk(1.4);
    expect(files()).toEqual(['grass-1', 'grass-2', 'grass-1']);
    const [first, second, third] = context.sources.map(({ startTime }) => startTime!);
    expect(second! - first!).toBeCloseTo(0.5, 1);
    expect(third! - second!).toBeCloseTo(0.5, 1);
  });

  it('ends at half a meter with no take of its own', () => {
    const { walk, wait, files } = dragging();
    walk(0.5);
    wait(1);
    expect(files()).toHaveLength(1);
  });

  it('changes takes at once on another floor, and counts its half meter from there', () => {
    const { drag, walk, files } = dragging({ rolls: [0] });
    walk(0.3);
    drag.surface = 'stone';
    walk(0.4);
    expect(files().map((file) => file.split('-')[0])).toEqual(['grass', 'stone']);
  });

  it('crosses two takes at equal power over 0.32 s, the second starting up to 80 ms into its recording', () => {
    const { context, walk } = dragging({ rolls: [0, 0.5, 0.5, 0, 0.5, 0.5, 1] });
    walk(0.9);
    const [first, second] = context.sources as [FakeBufferSource, FakeBufferSource];
    expect(first.offset).toBe(0);
    expect(second.offset).toBeCloseTo(0.08, 9);
    const from = second.startTime!;
    expect(first.stopTime).toBeCloseTo(from + 0.32, 9);
    for (const share of [0, 0.25, 0.5, 0.75, 1]) {
      const [out, into] = [takeOf(first).fall.gain.valueAt(from + 0.32 * share), takeOf(second).rise.gain.valueAt(from + 0.32 * share)];
      expect(out ** 2 + into ** 2).toBeCloseTo(1, 9);
    }
    expect(takeOf(first).fall.gain.valueAt(from + 0.32)).toBeCloseTo(0, 9);
  });

  it('holds one level through a pull and draws another for the next, each take at its own pitch', () => {
    // A take's draws: the take, its pitch, its level, and, for one that goes on, where it starts.
    const { context, walk, wait } = dragging({ rolls: [0, 1, 1, 0, 0, 0, 0, 0, 0.5, 0] });
    walk(0.8);
    wait(0.5);
    walk(0.3);
    const [first, second, next] = context.sources as [FakeBufferSource, FakeBufferSource, FakeBufferSource];
    expect(takeOf(second).level).toBe(takeOf(first).level);
    expect(takeOf(first).level.gain.valueAt(first.startTime!)).toBeCloseTo(10 ** (1.5 / 20), 9);
    expect(takeOf(next).level.gain.valueAt(next.startTime!)).toBeCloseTo(10 ** (-1.5 / 20), 9);
    expect(first.playbackRate.value).toBeCloseTo(2 ** (1 / 12), 9);
    expect(second.playbackRate.value).toBeCloseTo(2 ** (-1 / 12), 9);
  });

  it.each([0.2, 0.35, 0.5])('leaves no gap in a pull at %f m/s, slower than its takes last', (speed) => {
    const { context, walk } = dragging();
    walk(speed * 5, speed);
    expect(context.sources.length).toBeGreaterThan(4);
    context.sources.slice(1).forEach((source, index) => {
      const before = context.sources[index]!;
      expect(before.startTime! + TAKE_SECONDS - before.offset! - source.startTime!).toBeGreaterThan(0.25);
    });
  });

  it('rides out a tenth of a second between two pulls, and falls silent within 10 ms once the body rests or is let go', () => {
    const { context, drag, walk, wait, frame } = dragging();
    walk(0.2);
    wait(0.1);
    walk(0.2);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]!.stopTime).toBeUndefined();
    wait(0.15);
    const rested = context.sources[0]!;
    expect(rested.stopTime! - context.currentTime).toBeLessThanOrEqual(0.01);
    expect(takeOf(rested).level.gain.valueAt(rested.stopTime!)).toBe(0);

    walk(0.2);
    drag.on = false;
    frame();
    expect(context.sources[1]!.stopTime).toBeCloseTo(context.currentTime + 0.01, 9);
  });

  it('makes no scrape of a correction', () => {
    const { drag, wait, files } = dragging();
    drag.held += 0.8;
    wait(0.5);
    expect(files()).toEqual([]);
  });

  it('is heard at the body, and centered at full level at the player’s own', () => {
    const far = dragging();
    far.drag.held = 12;
    far.drag.holder = 13.2;
    far.wait(0.5);
    far.walk(0.1);
    const { distance, panner } = takeOf(far.context.sources[0]!);
    expect(distance.gain.value).toBeCloseTo(0.5, 1);
    expect(panner.pan.value).toBe(0.7);

    const own = dragging({ heldId: 'me' });
    own.drag.held = 12;
    own.drag.holder = 13.2;
    own.wait(0.5);
    own.walk(0.1);
    expect(takeOf(own.context.sources[0]!).distance.gain.value).toBe(1);
    expect(takeOf(own.context.sources[0]!).panner.pan.value).toBe(0);
  });
});
