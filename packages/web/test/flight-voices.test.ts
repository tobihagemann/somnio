import { describe, expect, it } from 'vitest';
import type { Flight, MonsterKindId, Point } from '@somnio/core';
import { FlightVoices } from '@/audio/flightVoices';
import type { Sighting } from '@/audio/flightVoices';
import type { Listener } from '@/audio/hearing';
import type { SoundClip } from '@/audio/soundClips';
import { FakeAudioContext } from './helpers/fakeAudio';
import type { FakeAudioParam, FakeBufferSource, FakeGainNode, FakeNode, FakeStereoPannerNode } from './helpers/fakeAudio';

const LOOP_FRAMES = 480_000;
const START = 10;
const FLIGHTS: Partial<Record<MonsterKindId, Flight>> = {
  'field-bee': { hover: 'bee-hover', travel: 'bee-travel', stop: 0.25 },
  'lantern-moth': { hover: 'moth-hover', travel: undefined, stop: 0.5 },
};
const LISTENER: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };

/** Fliers over a fake context whose loops are decoded but for those `undecoded` names; `rolls` are the random draws, each voice taking its rate and then its phase. */
function flying(options: { undecoded?: string[]; rolls?: number[] } = {}) {
  const context = new FakeAudioContext();
  context.currentTime = START;
  const bus = context.createGain();
  const asked: string[] = [];
  const clip = (gain: number): SoundClip => ({ url: '', gain, start: 0, impact: 0, loop: { start: 0, end: LOOP_FRAMES } });
  const clips = {
    buffer: (clipId: string) => {
      asked.push(clipId);
      return options.undecoded?.includes(clipId) === true ? undefined : ({ file: clipId, duration: 10 } as unknown as AudioBuffer);
    },
    clip: (clipId: string) => clip(clipId === 'bee-travel' ? -3 : 0),
  };
  const rolls = [...(options.rolls ?? [])];
  const flights = new FlightVoices(context.asContext(), bus as unknown as AudioNode, clips, FLIGHTS, () => rolls.shift() ?? 0.5);
  const places = new Map<string, Point>();
  const fly = (entries: [string, MonsterKindId, number, number?][], audible = true) => {
    places.clear();
    for (const [entityId, , x, z = 0] of entries) places.set(entityId, { x, z });
    flights.sight(entries.map(([entityId, monsterKind]): Sighting => ({ entityId, monsterKind })));
    flights.update(LISTENER, (entityId) => places.get(entityId), audible);
  };
  return { context, bus, flights, fly, asked };
}

function only<Node extends FakeNode>(nodes: Set<FakeNode>): Node {
  expect(nodes.size).toBe(1);
  return [...nodes][0] as Node;
}

/** A voice's nodes from its first source: its mix, its fade, its level by distance, and its pan. */
function voiceOf(source: FakeBufferSource) {
  const mix = only<FakeGainNode>(source.outputs);
  const fade = only<FakeGainNode>(mix.outputs);
  const distance = only<FakeGainNode>(fade.outputs);
  return { mix, fade, distance, panner: only<FakeStereoPannerNode>(distance.outputs) };
}

const dB = (value: number): number => 10 ** (value / 20);

describe('the fliers’ wings', () => {
  it('starts one voice for each flier with loops within hearing while an effect may start, each at its own phase and rate, fading in over 0.2 s', () => {
    const { context, bus, fly, asked } = flying({ undecoded: ['moth-hover'], rolls: [0, 0.25, 1, 0.75] });
    fly([['wolf', 'wolf', 1]], true);
    expect(context.sources).toEqual([]);
    fly([['moth', 'lantern-moth', 1]], true);
    expect(context.sources).toEqual([]);
    expect(asked).toContain('moth-hover');
    fly([['bee', 'field-bee', 1]], false);
    expect(context.sources).toEqual([]);

    fly([['bee', 'field-bee', 1]]);
    const [hover, travel] = context.sources;
    expect(hover!.buffer!.file).toBe('bee-hover');
    expect(travel!.buffer!.file).toBe('bee-travel');
    for (const source of [hover!, travel!]) {
      expect(source.loop).toBe(true);
      expect([source.loopStart, source.loopEnd]).toEqual([0, LOOP_FRAMES / 48_000]);
      expect(source.playbackRate.value).toBeCloseTo(0.98, 9);
      expect(source.startTime).toBe(START);
      expect(source.offset).toBeCloseTo(0.25 * (LOOP_FRAMES / 48_000), 9);
    }
    const { mix, fade, panner } = voiceOf(hover!);
    expect(only(panner.outputs)).toBe(bus);
    expect(mix.gain.automated).toBe(1);
    expect(only<FakeGainNode>(travel!.outputs).gain.automated).toBe(0);
    expect(fade.gain.valueAt(START)).toBe(0);
    expect(fade.gain.valueAt(START + 0.1)).toBeCloseTo(0.5, 9);
    expect(fade.gain.valueAt(START + 0.2)).toBe(1);

    fly([
      ['bee', 'field-bee', 1],
      ['other', 'field-bee', 2],
    ]);
    expect(context.sources.slice(2).map((source) => source.playbackRate.value)).toEqual([1.02, 1.02]);
    expect(context.sources[2]!.offset).toBeCloseTo(0.75 * (LOOP_FRAMES / 48_000), 9);
  });

  it('is whole to 2 m and silent from 12 m, panned by the screen-right offset over 3 m within ±0.85, each eased over 40 ms', () => {
    const { context, fly } = flying();
    const at = (seconds: number, x: number, z = 0) => {
      context.currentTime = START + seconds;
      fly([['bee', 'field-bee', x, z]]);
    };
    /** Where a parameter has settled a second on. */
    const settled = (param: FakeAudioParam) => param.valueAt(context.currentTime + 1);
    at(0, 1.5);
    const { distance, panner } = voiceOf(context.sources[0]!);
    expect(distance.gain.events.at(-1)).toEqual({ kind: 'target', value: 1, time: START, constant: 0.04 });
    expect(distance.gain.valueAt(START + 0.04)).toBeCloseTo(1 - Math.exp(-1), 9);
    expect(panner.pan.valueAt(START + 0.04)).toBeCloseTo(0.5 * (1 - Math.exp(-1)), 9);
    expect(settled(panner.pan)).toBeCloseTo(0.5, 9);
    at(1, -7);
    expect(settled(distance.gain)).toBeCloseTo(0.5, 9);
    expect(settled(panner.pan)).toBeCloseTo(-0.85, 9);
    at(2, 0, 11);
    expect(settled(distance.gain)).toBeCloseTo(0.1, 9);
    expect(settled(panner.pan)).toBeCloseTo(0, 9);
  });

  it('holds a crowd to the power of three close voices', () => {
    const crowd = (count: number): [string, MonsterKindId, number][] => Array.from({ length: count }, (_, index) => [`bee-${index}`, 'field-bee', 1]);
    for (const [count, level] of [
      [3, 1],
      [5, Math.sqrt(3 / 5)],
    ] as const) {
      const { context, fly } = flying();
      fly(crowd(count));
      context.currentTime = START + 0.2;
      fly(crowd(count));
      expect(voiceOf(context.sources[0]!).distance.gain.valueAt(START + 1.2)).toBeCloseTo(level, 9);
    }
  });

  it('keeps the nearest eight, fading out over 0.2 s a flier no longer sighted, beyond hearing, or past the eight', () => {
    const { context, fly } = flying();
    const nine: [string, MonsterKindId, number][] = Array.from({ length: 9 }, (_, index) => [`bee-${index}`, 'field-bee', index + 1]);
    fly(nine);
    expect(new Set(context.sources.map((source) => voiceOf(source).panner)).size).toBe(8);
    expect(context.sources.every((source) => source.stopTime === undefined)).toBe(true);

    context.currentTime = START + 1;
    fly([
      ['bee-0', 'field-bee', 0.5],
      ...nine.slice(2, 9).map(([id, kind, x]): [string, MonsterKindId, number] => [id, kind, x - 0.5]),
      ['bee-1', 'field-bee', 13],
    ]);
    const ended = (index: number) => context.sources.slice(index * 2, index * 2 + 2);
    for (const source of ended(1)) {
      expect(source.stopTime).toBeCloseTo(START + 1.2, 9);
      expect(voiceOf(ended(1)[0]!).fade.gain.valueAt(START + 1.1)).toBeCloseTo(0.5, 9);
    }
    expect(context.sources.slice(16).map((source) => source.buffer!.file)).toEqual(['bee-hover', 'bee-travel']);

    context.currentTime = START + 2;
    fly(nine.slice(0, 1));
    for (const source of context.sources.slice(4)) expect(source.stopTime).toBeCloseTo(START + 2.2, 9);
    expect(context.sources[0]!.stopTime).toBeUndefined();
  });

  it('crossfades to the travel loop over 0.15 s once the flier moves faster than 0.5 m/s, and back below 0.3 m/s', () => {
    const { context, fly } = flying();
    const at = (seconds: number, x: number) => {
      context.currentTime = START + seconds;
      fly([['bee', 'field-bee', x]]);
    };
    at(0, 1);
    const [hover, travel] = context.sources.map((source) => only<FakeGainNode>(source.outputs));
    for (let step = 1; step <= 5; step += 1) at(step * 0.1, 1 + step * 0.04);
    expect(hover!.gain.automated).toBe(1);
    for (let step = 1; step <= 5; step += 1) at(0.5 + step * 0.1, 1.2 + step * 0.1);
    expect(travel!.gain.valueAt(context.currentTime + 0.15)).toBeCloseTo(dB(-3), 9);
    expect(hover!.gain.valueAt(context.currentTime + 0.15)).toBe(0);
    const crossfaded = travel!.gain.events.at(-1)!.time;
    at(1.1, 1.74);
    at(1.2, 1.78);
    expect(travel!.gain.events.at(-1)!.time).toBe(crossfaded);
    for (let step = 1; step <= 5; step += 1) at(1.2 + step * 0.1, 1.78);
    expect(hover!.gain.valueAt(context.currentTime + 0.15)).toBe(1);
    expect(travel!.gain.valueAt(context.currentTime + 0.15)).toBe(0);
  });

  it('measures a flier’s speed from its first sample at an audio time, a second at the same time changing nothing', () => {
    const { context, fly } = flying();
    const at = (seconds: number, x: number) => {
      context.currentTime = START + seconds;
      fly([['bee', 'field-bee', x]]);
    };
    at(0, 1);
    const travel = only<FakeGainNode>(context.sources[1]!.outputs);
    at(0.1, 1.02);
    at(0.1, 1.06);
    expect(travel.gain.events).toHaveLength(1);
    at(0.2, 1.08);
    expect(travel.gain.valueAt(context.currentTime + 0.15)).toBeCloseTo(dB(-3), 9);
  });

  it('reads no speed from a step too long in ground or time, as a flier respawned or seen again after a pause', () => {
    for (const [seconds, x] of [
      [0.1, 2],
      [0.25, 1.9],
    ] as const) {
      const { context, fly } = flying();
      const at = (elapsed: number, to: number) => {
        context.currentTime = START + elapsed;
        fly([['bee', 'field-bee', to]]);
      };
      at(0, 1);
      const travel = only<FakeGainNode>(context.sources[1]!.outputs);
      at(seconds, x);
      at(seconds + 0.1, x);
      expect(travel.gain.events, `${x - 1} m over ${seconds} s`).toHaveLength(1);
    }
  });

  it('starts no voice for a flier until both its loops are decoded', () => {
    const { context, fly, asked } = flying({ undecoded: ['bee-travel'] });
    fly([['bee', 'field-bee', 1]]);
    expect(asked).toEqual(['bee-hover', 'bee-travel']);
    expect(context.sources).toEqual([]);
  });

  it('lets go of its pan once its wings have ended', () => {
    const { context, fly, flights, bus } = flying();
    fly([['bee', 'field-bee', 1]]);
    const { panner } = voiceOf(context.sources[0]!);
    flights.silence();
    expect(only(panner.outputs)).toBe(bus);
    context.sources[0]!.end();
    expect(panner.outputs.size).toBe(0);
  });

  it('runs the wings down from the fall’s start until its stop into the fall clip, and bends them up into an attack’s strike', () => {
    const { context, fly, flights } = flying();
    fly([['bee', 'field-bee', 1]]);
    const [hover, travel] = context.sources;
    context.currentTime = START + 1;
    flights.dive('bee', 0.5);
    for (const source of [hover!, travel!]) {
      expect(source.playbackRate.valueAt(START + 1.21)).toBe(1);
      expect(source.playbackRate.valueAt(START + 1.5)).toBeCloseTo(1.12, 9);
      expect(source.playbackRate.valueAt(START + 1.565)).toBe(1);
    }

    flights.fall('bee', 0.3, 1.2);
    const { fade } = voiceOf(hover!);
    expect(fade.gain.valueAt(START + 1.3)).toBe(1);
    expect(fade.gain.valueAt(START + 1.45)).toBeCloseTo(0.5, 9);
    expect(fade.gain.valueAt(START + 1.6)).toBeCloseTo(0, 9);
    expect(hover!.stopTime).toBeCloseTo(START + 1.6, 9);
    fly([]);
    expect(hover!.stopTime).toBeCloseTo(START + 1.6, 9);
  });

  it('silences every voice over 0.2 s, one fading out sooner keeping its end', () => {
    const { context, fly, flights } = flying();
    fly([
      ['bee', 'field-bee', 1],
      ['moth', 'lantern-moth', 2],
    ]);
    fly([['moth', 'lantern-moth', 2]]);
    context.currentTime = START + 0.1;
    flights.silence();
    for (const [index, end] of [START + 0.2, START + 0.2, START + 0.3].entries()) expect(context.sources[index]!.stopTime).toBeCloseTo(end, 9);
    expect(flights.voiced).toEqual([]);
  });
});
