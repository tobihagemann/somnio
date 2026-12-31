import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { SoundRegistry } from '@somnio/core';
import { GameSounds } from '@/audio/gameSounds';
import { falloff, hearing } from '@/audio/hearing';
import type { Listener } from '@/audio/hearing';
import { BUTTON_CUES, SoundEngine } from '@/audio/soundEngine';
import { DEFAULT_SOUND_SETTINGS, levelGain, readSoundSettings, writeSoundSettings } from '@/audio/soundSettings';
import type { SoundSettings } from '@/audio/soundSettings';
import { FIREWORK_BURSTS_AT } from '@/scene/fireworks';
import { FakeAudioContext, serveAudioPack, only } from './helpers/fakeAudio';
import type { FakeBufferSource, FakeGainNode, FakeStereoPannerNode } from './helpers/fakeAudio';

function sfx(clipId: string, impact: number, gain = 0): unknown {
  return {
    kind: 'sfx',
    renditions: ['webm', 'mp3'].map((extension) => ({
      file: `${clipId}.${extension}`,
      codec: extension === 'webm' ? 'opus' : 'mp3',
      rate: 48_000,
      channels: 1,
      frames: 48_000,
      gain,
    })),
    impact,
  };
}

const MANIFEST = {
  version: 1,
  clips: {
    'swing-1': sfx('swing-1', 4800),
    'swing-2': sfx('swing-2', 4800),
    'swing-3': sfx('swing-3', 4800),
    'block-wood-1': sfx('block-wood-1', 9600, -1),
    'mend-tick-1': sfx('mend-tick-1', 0),
    'ui-open-2': sfx('ui-open-2', 16_322),
    'ui-press': sfx('ui-press', 0),
    'ui-release': sfx('ui-release', 0),
    'drag-1': sfx('drag-1', 0),
    'fall-cut-1': { ...(sfx('fall-cut-1', 2400) as object), start: 2400 },
    'flight-bee': {
      kind: 'ambience',
      renditions: [{ file: 'flight-bee.mp3', codec: 'mp3', rate: 48_000, channels: 1, frames: 480_000, gain: 0 }],
      loop: { start: 0, end: 480_000 },
    },
    'ambience-town': {
      kind: 'ambience',
      renditions: [{ file: 'ambience-town.mp3', codec: 'mp3', rate: 48_000, channels: 2, frames: 960_000, gain: 0 }],
      loop: { start: 0, end: 960_000 },
    },
  },
};

const REGISTRY: SoundRegistry = {
  cues: {
    swing: { clips: ['swing-1', 'swing-2', 'swing-3'], vary: 'pitch' },
    'block-wood': { clips: ['block-wood-1'], vary: 'pitch' },
    'ability-mend-tick': { clips: ['mend-tick-1'], vary: 'level' },
    'ui-open': { clips: ['ui-open-2'], vary: 'none' },
  },
  equip: {},
  blades: [],
  monsters: {},
  flights: { 'field-bee': { hover: 'flight-bee', travel: undefined, stop: 0.25 } },
  falls: {},
  movements: {},
  footsteps: { models: [], contacts: {}, grounds: {}, bodies: {}, silent: [] },
  title: undefined,
  places: {},
  sectors: {},
};

/** The same with what a button sounds, which most tests leave out, as they count the reads. */
const WITH_BUTTONS: SoundRegistry = {
  ...REGISTRY,
  cues: { ...REGISTRY.cues, 'ui-press': { clips: ['ui-press'], vary: 'none' }, 'ui-release': { clips: ['ui-release'], vary: 'none' } },
};

const START = 10;

/** An engine over the fake context at `START`, every effect decoded, the context running and the engine live unless asked otherwise. */
async function engineWith(
  options: {
    registry?: SoundRegistry;
    settings?: SoundSettings;
    random?: () => number;
    running?: boolean;
    prewarm?: boolean;
    durations?: Record<string, number>;
  } = {},
) {
  const context = new FakeAudioContext();
  Object.assign(context.durations, options.durations);
  context.currentTime = START;
  const asked = serveAudioPack(MANIFEST);
  const engine = new SoundEngine({
    registry: options.registry ?? REGISTRY,
    settings: options.settings ?? DEFAULT_SOUND_SETTINGS,
    createContext: () => context.asContext(),
    random: options.random ?? (() => 0.5),
  });
  if (options.prewarm ?? true) await engine.clips!.prewarmEffects();
  if (options.running ?? true) context.setState('running');
  engine.setLive(true);
  return { engine, context, asked };
}

function faderOf(source: FakeBufferSource): FakeGainNode {
  return only<FakeGainNode>(source.outputs);
}

function placingOf(source: FakeBufferSource): { gain: FakeGainNode; panner: FakeStereoPannerNode } {
  const gain = only<FakeGainNode>(faderOf(source).outputs);
  return { gain, panner: only<FakeStereoPannerNode>(gain.outputs) };
}

function graphOf(engine: SoundEngine): Record<'master' | 'visibility' | 'effects' | 'ambience' | 'music', FakeGainNode> {
  return engine.graph as unknown as Record<'master' | 'visibility' | 'effects' | 'ambience' | 'music', FakeGainNode>;
}

const dB = (value: number): number => 10 ** (value / 20);
const SEMITONE = 2 ** (1 / 12);

describe('SoundEngine takes', () => {
  it('never plays a multi-take cue’s last take again, and plays a single-take cue twice', async () => {
    const { engine, context } = await engineWith({ random: () => 0 });
    for (let play = 0; play < 6; play += 1) expect(engine.play('swing').status).toBe('playing');
    const files = context.sources.map((source) => source.buffer!.file);
    expect(new Set(files).size).toBeGreaterThan(1);
    for (let index = 1; index < files.length; index += 1) expect(files[index]).not.toBe(files[index - 1]);

    expect(engine.play('block-wood').status).toBe('playing');
    expect(engine.play('block-wood').status).toBe('playing');
    expect(context.sources.slice(-2).map((source) => source.buffer!.file)).toEqual(['block-wood-1.mp3', 'block-wood-1.mp3']);
  });

  it('varies each play within its cue’s range: pitch by a semitone and level by 1.5 dB, level alone, or not at all', async () => {
    let roll = 0;
    const { engine } = await engineWith({ random: () => roll });
    const played = (cue: 'swing' | 'ability-mend-tick' | 'ui-open') => {
      engine.play(cue);
      const { rate, gainDb } = engine.debugState().scheduled.at(-1)!;
      return { rate, gainDb };
    };
    for (const [value, sign] of [
      [0, -1],
      [1, 1],
    ] as const) {
      roll = value;
      const pitch = played('swing');
      expect(pitch.rate).toBeCloseTo(SEMITONE ** sign, 9);
      expect(pitch.gainDb).toBeCloseTo(1.5 * sign, 9);
      expect(played('ability-mend-tick')).toEqual({ rate: 1, gainDb: expect.closeTo(1.5 * sign, 9) as number });
      expect(played('ui-open')).toEqual({ rate: 1, gainDb: 0 });
    }
  });
});

describe('SoundEngine timing', () => {
  it('starts a cue so its impact lands on the moment at its rate, an interface or fromStart cue at the moment, and one already due now at the matching offset', async () => {
    const { engine, context } = await engineWith({ random: () => 1 });
    const impactSeconds = 9600 / 48_000;

    engine.play('block-wood', { landsIn: 0.5 });
    const landing = context.sources.at(-1)!;
    expect(landing.playbackRate.value).toBeCloseTo(SEMITONE, 9);
    expect(landing.startTime).toBeCloseTo(START + 0.5 - impactSeconds / SEMITONE, 9);
    expect(landing.offset).toBe(0);
    expect(faderOf(landing).gain.automated).toBeCloseTo(dB(-1 + 1.5), 9);

    engine.play('ui-open', { landsIn: 0.2 });
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(START + 0.2, 9);
    engine.play('block-wood', { landsIn: 0.3, fromStart: true });
    expect(context.sources.at(-1)!.startTime).toBeCloseTo(START + 0.3, 9);

    engine.play('block-wood', { landsIn: 0.1 });
    const late = context.sources.at(-1)!;
    expect(late.startTime).toBe(START);
    expect(late.offset).toBeCloseTo(impactSeconds - 0.1 * SEMITONE, 9);
  });

  it('plays a take from its manifest start, fading in over 1 ms there, so its impact there lands on the moment, and sets a play off its level by its gain', async () => {
    const { engine, context } = await engineWith({
      registry: { ...REGISTRY, cues: { ...REGISTRY.cues, 'body-fall': { clips: ['fall-cut-1'], vary: 'none' } } },
    });
    engine.play('body-fall', { landsIn: 0.5 });
    const cut = context.sources.at(-1)!;
    expect(cut.startTime).toBeCloseTo(START + 0.5, 9);
    expect(cut.offset).toBeCloseTo(2400 / 48_000, 9);
    const fadeIn = only<FakeGainNode>(cut.outputs).gain;
    expect(fadeIn.valueAt(START + 0.5)).toBe(0);
    expect(fadeIn.valueAt(START + 0.5005)).toBeCloseTo(0.5, 9);
    expect(fadeIn.valueAt(START + 0.501)).toBe(1);

    engine.play('ability-mend-tick', { gainDb: -16 });
    expect(engine.debugState().scheduled.at(-1)!.gainDb).toBeCloseTo(-16, 9);
    expect(faderOf(context.sources.at(-1)!).gain.automated).toBeCloseTo(dB(-16), 9);
  });

  it('cancels a voice stopped before its start, fades one stopped while playing, and leaves one that has ended', async () => {
    const { engine, context } = await engineWith();
    const early = engine.play('block-wood', { landsIn: 2 });
    const earlySource = context.sources.at(-1)!;
    expect(early.status).toBe('scheduled');
    early.stop();
    expect(early.status).toBe('stopped');
    expect(earlySource.stopTime!).toBeLessThan(earlySource.startTime!);
    expect(faderOf(earlySource).outputs.size).toBe(0);

    const playing = engine.play('ability-mend-tick');
    const playingSource = context.sources.at(-1)!;
    context.currentTime = START + 0.25;
    expect(playing.status).toBe('playing');
    playing.stop(0.2);
    const fader = faderOf(playingSource).gain;
    expect(fader.valueAt(START + 0.25)).toBeCloseTo(1, 9);
    expect(fader.valueAt(START + 0.35)).toBeCloseTo(0.5, 9);
    expect(fader.valueAt(START + 0.45)).toBe(0);
    expect(playingSource.stopTime).toBeCloseTo(START + 0.45, 9);

    const ended = engine.play('ui-open');
    const endedSource = context.sources.at(-1)!;
    context.currentTime = START + 2;
    expect(ended.status).toBe('ended');
    const automation = [...faderOf(endedSource).gain.events];
    ended.stop();
    expect(endedSource.stopTime).toBeUndefined();
    expect(faderOf(endedSource).gain.events).toEqual(automation);
  });

  it('stops every effect voice, scheduled or playing, on a hide and as the session ends', async () => {
    for (const end of [(engine: SoundEngine) => engine.setVisible(false), (engine: SoundEngine) => engine.setLive(false)]) {
      const { engine, context } = await engineWith();
      const playing = engine.play('ability-mend-tick');
      const scheduled = engine.play('block-wood', { landsIn: 2 });
      const [playingSource, scheduledSource] = context.sources;
      context.currentTime = START + 0.1;
      expect([playing.status, scheduled.status]).toEqual(['playing', 'scheduled']);

      end(engine);
      expect([playing.status, scheduled.status]).toEqual(['stopped', 'stopped']);
      expect(faderOf(playingSource!).gain.valueAt(START + 0.18)).toBe(0);
      expect(playingSource!.stopTime).toBeCloseTo(START + 0.18, 9);
      expect(scheduledSource!.stopTime!).toBeLessThan(scheduledSource!.startTime!);
    }
  });

  it('cuts a voice so it fades out to end the given seconds from now', async () => {
    const { engine, context } = await engineWith({ durations: { 'ui-open-2.mp3': 3 } });
    const cast = engine.play('ui-open');
    const source = context.sources.at(-1)!;
    expect(source.stopTime).toBeUndefined();
    context.currentTime = START + 0.5;
    cast.cutIn(1.5);
    const fader = faderOf(source).gain;
    expect(fader.valueAt(START + 1.9)).toBeCloseTo(1, 9);
    expect(fader.valueAt(START + 1.96)).toBeCloseTo(0.5, 9);
    expect(fader.valueAt(START + 2)).toBe(0);
    expect(source.stopTime).toBeCloseTo(START + 2, 9);
    context.currentTime = START + 1.99;
    expect(cast.status).toBe('playing');
    context.currentTime = START + 2;
    expect(cast.status).toBe('ended');
  });

  it('keeps the end a cut voice has when it is stopped nearer to it than the fade', async () => {
    const { engine, context } = await engineWith({ durations: { 'ui-open-2.mp3': 3 } });
    const cast = engine.play('ui-open');
    const source = context.sources.at(-1)!;
    context.currentTime = START + 0.5;
    cast.cutIn(1.5);
    context.currentTime = START + 1.96;
    cast.stop();
    const fader = faderOf(source).gain;
    expect(fader.valueAt(START + 1.98)).toBeCloseTo(0.25, 9);
    expect(fader.valueAt(START + 2)).toBe(0);
    expect(source.stopTime).toBeCloseTo(START + 2, 9);
  });
});

describe('SoundEngine hearing', () => {
  it('is whole within 4 m, silent from 20 m, smooth between, and panned by the screen-right offset over 12 m within ±0.7', () => {
    const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: undefined };
    expect(falloff(4)).toBe(1);
    expect(falloff(8)).toBeCloseTo(0.84375, 9);
    expect(falloff(12)).toBeCloseTo(0.5, 9);
    expect(falloff(20)).toBe(0);
    expect(falloff(30)).toBe(0);
    expect(hearing(listener, { x: 3, z: 0 })).toEqual({ gain: 1, pan: 0.25 });
    expect(hearing(listener, { x: -6, z: 0 })).toEqual({ gain: 0.95703125, pan: -0.5 });
    expect(hearing(listener, { x: 12, z: 0 }).pan).toBe(0.7);
    expect(hearing(listener, { x: 0, z: 25 })).toEqual({ gain: 0, pan: 0 });
  });

  it('keeps a positional voice’s level and pan on its subject and the listener as they move, and its last place once the subject is gone', async () => {
    const { engine, context } = await engineWith();
    const places = new Map([
      ['wolf', { x: 2, z: 0 }],
      ['me', { x: 0, z: 0 }],
    ]);
    const locate = (subject: string) => places.get(subject);
    const listenerAt = (x: number): Listener => ({ position: { x, z: 0 }, right: { x: 1, z: 0 }, self: 'me' });
    engine.update(listenerAt(0), locate);

    engine.play('swing', { subject: 'wolf' });
    const { gain, panner } = placingOf(context.sources.at(-1)!);
    expect(gain.gain.value).toBe(1);
    expect(panner.pan.value).toBeCloseTo(2 / 12, 9);

    places.set('wolf', { x: 12, z: 0 });
    engine.update(listenerAt(0), locate);
    expect(gain.gain.value).toBeCloseTo(0.5, 9);
    expect(panner.pan.value).toBe(0.7);

    engine.update(listenerAt(12), locate);
    expect(gain.gain.value).toBe(1);
    expect(panner.pan.value).toBe(0);

    places.delete('wolf');
    engine.update(listenerAt(-12), locate);
    expect(gain.gain.value).toBe(0);
    expect(panner.pan.value).toBe(0.7);

    places.set('me', { x: 30, z: 0 });
    engine.play('swing', { subject: 'me' });
    const own = placingOf(context.sources.at(-1)!);
    expect(own.gain.gain.value).toBe(1);
    expect(own.panner.pan.value).toBe(0);

    const panners = context.panners.length;
    engine.play('ui-open', { subject: 'wolf' });
    expect(context.panners.length).toBe(panners);
    expect(only(faderOf(context.sources.at(-1)!).outputs)).toBe(engine.graph!.effects);
  });

  it('hears a voice at a point from there, and stops it with the bodies’ as the player leaves the space', async () => {
    const { engine, context } = await engineWith();
    const listenerAt = (x: number): Listener => ({ position: { x, z: 0 }, right: { x: 1, z: 0 }, self: 'me' });
    engine.update(listenerAt(0), () => undefined);
    const voice = engine.play('swing', { at: { x: 12, z: 0 } });
    const centered = engine.play('swing');
    const { gain, panner } = placingOf(context.sources[0]!);
    expect([gain.gain.value, panner.pan.value]).toEqual([expect.closeTo(0.5, 9), 0.7]);
    engine.update(listenerAt(12), () => undefined);
    expect([gain.gain.value, panner.pan.value]).toEqual([1, 0]);
    engine.silenceSpace();
    expect([voice.status, centered.status]).toEqual(['stopped', 'playing']);
  });

  it('hears a firework launch and burst from where it stands, fainter farther off and not at all past 20 m', async () => {
    const registry: SoundRegistry = {
      ...REGISTRY,
      cues: {
        ...REGISTRY.cues,
        'firework-launch': { clips: ['block-wood-1'], vary: 'level' },
        'firework-burst': { clips: ['swing-1', 'swing-2'], vary: 'pitch' },
      },
    };
    const { engine, context } = await engineWith({ registry });
    const sounds = new GameSounds(engine, registry, () => undefined);
    const heardAt = (x: number): number[] => {
      engine.update({ position: { x, z: 0 }, right: { x: 1, z: 0 }, self: 'me' }, () => undefined);
      const before = context.sources.length;
      sounds.fireworkLit({ x: 0, z: 0 }, FIREWORK_BURSTS_AT);
      return context.sources.slice(before).map((source) => placingOf(source).gain.gain.value);
    };
    const [near, far, beyond] = [heardAt(3), heardAt(12), heardAt(21)];
    expect(near).toEqual([1, 1, 1, 1]);
    expect(far.every((gain) => gain > 0 && gain < 1)).toBe(true);
    expect([far.length, beyond]).toEqual([4, [0, 0, 0, 0]]);
    expect(
      engine
        .debugState()
        .scheduled.slice(0, 4)
        .map(({ cueId, landsAt }) => [cueId, landsAt - START]),
    ).toEqual([
      ['firework-launch', 0],
      ['firework-burst', expect.closeTo(0.8, 9)],
      ['firework-burst', expect.closeTo(1.3, 9)],
      ['firework-burst', expect.closeTo(1.7, 9)],
    ]);
  });

  it('holds a subject never located silent, before the listener is known too, and lets it be heard once it is located', async () => {
    const { engine, context } = await engineWith();
    const places = new Map<string, { x: number; z: number }>();
    const locate = (subject: string) => places.get(subject);
    const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };

    engine.play('swing', { subject: 'wolf' });
    const early = placingOf(context.sources.at(-1)!);
    expect(early.gain.gain.value).toBe(0);
    engine.update(listener, locate);
    expect(early.gain.gain.value).toBe(0);
    engine.play('swing', { subject: 'wolf' });
    const late = placingOf(context.sources.at(-1)!);
    expect(late.gain.gain.value).toBe(0);

    places.set('wolf', { x: 2, z: 0 });
    engine.update(listener, locate);
    for (const { gain, panner } of [early, late]) {
      expect(gain.gain.value).toBe(1);
      expect(panner.pan.value).toBeCloseTo(2 / 12, 9);
    }
  });

  it('cancels, on leaving a space, a positional voice whose source starts later, and keeps an interface voice', async () => {
    const { engine, context } = await engineWith();
    const swing = engine.play('swing', { subject: 'wolf', landsIn: 3 });
    const swingSource = context.sources.at(-1)!;
    const open = engine.play('ui-open');
    const openSource = context.sources.at(-1)!;
    expect(swingSource.startTime!).toBeGreaterThan(START);

    engine.silenceSpace();
    expect(swing.status).toBe('stopped');
    expect(swingSource.stopTime!).toBeLessThan(swingSource.startTime!);
    expect(open.status).toBe('playing');
    expect(openSource.stopTime).toBeUndefined();

    engine.silenceEffects();
    expect(open.status).toBe('stopped');
  });
});

describe('SoundEngine gate', () => {
  it('starts the fliers’ wings only while an effect may start, and stops them on a hide, as the session ends, and at a door', async () => {
    for (const end of [
      (engine: SoundEngine) => engine.setVisible(false),
      (engine: SoundEngine) => engine.setLive(false),
      (engine: SoundEngine) => engine.silenceSpace(),
    ]) {
      const { engine, context } = await engineWith();
      const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
      const fly = () => {
        engine.flights!.sight([{ entityId: 'bee', monsterKind: 'field-bee' }]);
        engine.update(listener, () => ({ x: 1, z: 0 }));
      };
      fly();
      await vi.waitFor(() => expect(engine.clips!.buffer('flight-bee')).toBeDefined());
      engine.setLive(false);
      fly();
      expect(context.sources).toHaveLength(0);

      engine.setLive(true);
      fly();
      const wings = only<FakeBufferSource>(new Set(context.sources));
      expect(engine.debugState().flights).toEqual(['bee']);
      end(engine);
      expect(wings.stopTime).toBeCloseTo(START + 0.2, 9);
      expect(engine.debugState().flights).toEqual([]);
    }
  });

  it('drags the fallen only while an effect may start, and stops on a hide, as the session ends, and at a door', async () => {
    const cues: SoundRegistry['cues'] = { 'action-drag-grass': { clips: ['drag-1'], vary: 'pitch' } };
    const { engine, context } = await engineWith({ registry: { ...REGISTRY, cues } });
    const files = (): string[] => context.sources.map((source) => source.buffer!.file);
    const listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
    let x = 0;
    /** Pulls the body for a tenth of a second at walking pace. */
    const pull = (): void => {
      for (let frame = 0; frame < 10; frame += 1) {
        context.currentTime += 0.01;
        x += 0.01;
        engine.drags!.sight([{ heldId: 'fallen', surface: 'grass' }]);
        engine.update(listener, () => ({ x, z: 0 }));
      }
    };
    engine.setLive(false);
    pull();
    expect(files()).toEqual([]);

    engine.setLive(true);
    pull();
    expect(files()).toEqual(['drag-1.mp3']);
    expect(engine.debugState().scheduled.map(({ cueId }) => cueId)).toEqual(['action-drag-grass']);
    for (const stop of [() => engine.silenceSpace(), () => engine.setVisible(false), () => engine.setLive(false)]) {
      engine.setVisible(true);
      engine.setLive(true);
      pull();
      const scrape = context.sources.findLast((source) => source.buffer!.file === 'drag-1.mp3')!;
      expect(scrape.stopTime).toBeUndefined();
      stop();
      expect(scrape.stopTime).toBeCloseTo(context.currentTime + 0.01, 9);
    }
  });

  it('schedules nothing while not live, hidden, or suspended, and after the context runs plays a fresh cue and none from before', async () => {
    const { engine, context } = await engineWith({ running: false });
    expect(engine.play('swing').status).toBe('skipped');
    context.setState('running');
    engine.setLive(false);
    expect(engine.play('swing').status).toBe('skipped');
    engine.setLive(true);
    engine.setVisible(false);
    expect(engine.play('swing').status).toBe('skipped');
    expect(context.sources).toHaveLength(0);

    engine.setVisible(true);
    expect(engine.play('ui-open').status).toBe('playing');
    expect(context.sources.map((source) => source.buffer!.file)).toEqual(['ui-open-2.mp3']);
  });

  it('opens the place layer while not live, so the title sounds before login, and shuts it while hidden or suspended', async () => {
    const { engine, context } = await engineWith({ running: false });
    engine.setLive(false);
    expect(engine.placeAudible()).toBe(false);
    context.setState('running');
    expect(engine.placeAudible()).toBe(true);
    expect(engine.audible()).toBe(false);
    engine.setVisible(false);
    expect(engine.placeAudible()).toBe(false);
  });

  it('sounds a button before login too, once the context runs, from a decode asked for ahead', async () => {
    const { engine, context, asked } = await engineWith({ registry: WITH_BUTTONS, prewarm: false, running: false });
    engine.setLive(false);
    engine.prewarm(BUTTON_CUES);
    await vi.waitFor(() => expect(context.decoded).toHaveLength(2));
    expect(asked).toEqual(['/assets/Audio/audio.json', '/assets/Audio/ui-press.mp3', '/assets/Audio/ui-release.mp3']);
    expect(engine.play('ui-press').status).toBe('skipped');
    context.setState('running');
    expect(engine.play('ui-press').status).toBe('playing');
    expect(engine.play('ui-open').status).toBe('skipped');
  });

  /** Leave Game's own button comes up in the moment its click ends the session. */
  it("lets a button's sound play out as the session ends", async () => {
    const { engine } = await engineWith({ registry: WITH_BUTTONS });
    const [release, swing] = [engine.play('ui-release'), engine.play('swing')];
    engine.setLive(false);
    expect([release.status, swing.status]).toEqual(['playing', 'stopped']);
  });

  it('opens again on a return before the context suspends, with no statechange', async () => {
    const { engine, context } = await engineWith();
    engine.setVisible(false);
    context.currentTime = START + 0.1;
    engine.setVisible(true);
    expect(context.state).toBe('running');
    expect(engine.audible()).toBe(true);
    expect(engine.play('swing').status).toBe('playing');
  });

  it('resumes the context a long hide suspended on return, and opens once it runs', async () => {
    const { engine, context } = await engineWith();
    engine.setVisible(false);
    context.currentTime = START + 0.3;
    await context.suspend();
    expect(context.state).toBe('suspended');

    engine.setVisible(true);
    expect(engine.audible()).toBe(false);
    await vi.waitFor(() => expect(context.state).toBe('running'));
    expect(engine.audible()).toBe(true);
    expect(engine.play('swing').status).toBe('playing');
  });

  it('skips a cue whose take is not decoded yet and starts its decode, which starts no voice', async () => {
    const { engine, context, asked } = await engineWith({ prewarm: false });
    expect(engine.play('block-wood').status).toBe('skipped');
    await vi.waitFor(() => expect(engine.clips!.buffer('block-wood-1')).toBeDefined());
    expect(asked).toContain('/assets/Audio/block-wood-1.mp3');
    expect(context.sources).toHaveLength(0);
    expect(engine.play('block-wood').status).toBe('playing');
  });

  it('drops a released bed’s buffer, which a later ask decodes again', async () => {
    const { engine, asked } = await engineWith({ prewarm: false });
    const clips = engine.clips!;
    clips.buffer('ambience-town');
    await vi.waitFor(() => expect(clips.buffer('ambience-town')).toBeDefined());
    clips.release('ambience-town');
    expect(clips.buffer('ambience-town')).toBeUndefined();
    await vi.waitFor(() => expect(clips.buffer('ambience-town')).toBeDefined());
    expect(asked.filter((url) => url.endsWith('/ambience-town.mp3'))).toHaveLength(2);
  });
});

describe('SoundEngine reading the pack', () => {
  it("reads the manifest past the browser's cache, and asks for a rendition under the hash it names", async () => {
    const renditions = [{ file: 'block-wood-1.mp3', codec: 'mp3', gain: 0, hash: 'abc123def456' }];
    const hashed = { ...MANIFEST, clips: { ...MANIFEST.clips, 'block-wood-1': { kind: 'sfx', renditions } } };
    const asked = serveAudioPack(hashed);
    const served = globalThis.fetch;
    const caches = new Map<string, RequestCache | undefined>();
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      caches.set(url, init?.cache);
      return served(url);
    });
    const context = new FakeAudioContext();
    const engine = new SoundEngine({ registry: REGISTRY, settings: DEFAULT_SOUND_SETTINGS, createContext: () => context.asContext(), now: () => 0 });
    engine.clips!.buffer('block-wood-1');
    engine.clips!.buffer('mend-tick-1');
    await vi.waitFor(() => expect(asked).toHaveLength(3));
    expect(asked).toEqual(['/assets/Audio/audio.json', '/assets/Audio/block-wood-1.mp3?h=abc123def456', '/assets/Audio/mend-tick-1.mp3']);
    expect(caches.get('/assets/Audio/audio.json')).toBe('no-cache');
  });

  /** A running, live engine over a pack whose fetches of `failing` files fail while it holds them, on a page clock the test moves. */
  function flakyPack() {
    const failing = new Set<string>();
    const asked: string[] = [];
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      const file = url.slice(url.lastIndexOf('/') + 1);
      if (failing.has(file)) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(new Response(file === 'audio.json' ? JSON.stringify(MANIFEST) : file));
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    const clock = { ms: 0 };
    const context = new FakeAudioContext();
    context.currentTime = START;
    const engine = new SoundEngine({ registry: REGISTRY, settings: DEFAULT_SOUND_SETTINGS, createContext: () => context.asContext(), now: () => clock.ms });
    context.setState('running');
    engine.setLive(true);
    const fetchesOf = (file: string): number => asked.filter((url) => url.endsWith(`/${file}`)).length;
    return { engine, context, failing, clock, warn, fetchesOf };
  }

  it('reads a manifest the network failed again 10 s later, warning once, and plays from it then', async () => {
    const { engine, failing, clock, warn, fetchesOf } = flakyPack();
    failing.add('audio.json');
    expect(engine.play('block-wood').status).toBe('skipped');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    clock.ms = 9_999;
    engine.play('block-wood');
    await vi.waitFor(() => expect(fetchesOf('audio.json')).toBe(1));

    failing.delete('audio.json');
    clock.ms = 10_000;
    engine.play('block-wood');
    await vi.waitFor(() => expect(engine.clips!.buffer('block-wood-1')).toBeDefined());
    expect(fetchesOf('audio.json')).toBe(2);
    expect(engine.play('block-wood').status).toBe('playing');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('fetches a clip the network failed again 10 s later, and never again one the browser cannot decode', async () => {
    const { engine, context, failing, clock, warn, fetchesOf } = flakyPack();
    failing.add('block-wood-1.mp3');
    context.undecodable.add('mend-tick-1.mp3');
    engine.play('block-wood');
    engine.play('ability-mend-tick');
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));

    failing.delete('block-wood-1.mp3');
    clock.ms = 9_999;
    engine.play('block-wood');
    clock.ms = 60_000;
    engine.play('ability-mend-tick');
    engine.play('block-wood');
    await vi.waitFor(() => expect(engine.clips!.buffer('block-wood-1')).toBeDefined());
    expect(fetchesOf('block-wood-1.mp3')).toBe(2);
    expect(fetchesOf('mend-tick-1.mp3')).toBe(1);
    expect(engine.play('block-wood').status).toBe('playing');
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('starts no further effect while its prewarming is held, and goes on with the rest once it is let go', async () => {
    const { engine, context, fetchesOf } = flakyPack();
    const effects = [...new Set(Object.values(REGISTRY.cues).flatMap((cue) => cue.clips))].map((clipId) => `${clipId}.mp3`);
    const asked = (): number => effects.filter((file) => fetchesOf(file) > 0).length;
    void engine.clips!.prewarmEffects();
    engine.clips!.holdPrewarm(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(asked()).toBeLessThanOrEqual(4);

    engine.clips!.holdPrewarm(false);
    await vi.waitFor(() => expect(context.decoded.toSorted()).toEqual(effects.toSorted()));
  });

  it('prewarms the effects again once a read the network failed may be tried, with no cue asking', async () => {
    const { engine, context, failing, clock, warn, fetchesOf } = flakyPack();
    const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
    const effects = [...new Set(Object.values(REGISTRY.cues).flatMap((cue) => cue.clips))].map((clipId) => `${clipId}.mp3`);
    failing.add('audio.json');
    void engine.clips!.prewarmEffects();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(fetchesOf('audio.json')).toBe(1);

    failing.delete('audio.json');
    failing.add('block-wood-1.mp3');
    clock.ms = 9_999;
    engine.update(listener, () => undefined);
    expect(fetchesOf('audio.json')).toBe(1);
    clock.ms = 10_000;
    engine.update(listener, () => undefined);
    expect(fetchesOf('audio.json')).toBe(2);
    await vi.waitFor(() => expect(context.decoded.toSorted()).toEqual(effects.filter((file) => file !== 'block-wood-1.mp3').toSorted()));
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));

    failing.delete('block-wood-1.mp3');
    clock.ms = 19_999;
    engine.update(listener, () => undefined);
    expect(fetchesOf('block-wood-1.mp3')).toBe(1);
    clock.ms = 20_000;
    engine.update(listener, () => undefined);
    await vi.waitFor(() => expect(context.decoded).toContain('block-wood-1.mp3'));
    expect(engine.debugState().scheduled).toEqual([]);
  });

  it('prewarms again for a read the network failed while another was waiting to be tried again', async () => {
    const { engine, context, failing, clock, warn } = flakyPack();
    const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
    const served = globalThis.fetch;
    const failLate = new Map<string, () => void>();
    vi.stubGlobal('fetch', (url: string) => {
      const file = url.slice(url.lastIndexOf('/') + 1);
      return ['mend-tick-1.mp3', 'ui-open-2.mp3'].includes(file) && !failLate.has(file)
        ? new Promise((_resolve, reject) => failLate.set(file, () => reject(new TypeError('Failed to fetch'))))
        : served(url);
    });
    failing.add('block-wood-1.mp3');
    void engine.clips!.prewarmEffects();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    clock.ms = 5_000;
    failLate.get('mend-tick-1.mp3')!();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
    clock.ms = 7_000;
    failLate.get('ui-open-2.mp3')!();
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(3));
    failing.delete('block-wood-1.mp3');

    clock.ms = 10_000;
    engine.update(listener, () => undefined);
    await vi.waitFor(() => expect(context.decoded).toContain('block-wood-1.mp3'));
    expect(context.decoded).not.toContain('mend-tick-1.mp3');
    clock.ms = 15_000;
    engine.update(listener, () => undefined);
    await vi.waitFor(() => expect(context.decoded).toContain('mend-tick-1.mp3'));
    expect(context.decoded).not.toContain('ui-open-2.mp3');
    clock.ms = 17_000;
    engine.update(listener, () => undefined);
    await vi.waitFor(() => expect(context.decoded).toContain('ui-open-2.mp3'));
  });
});

describe('SoundEngine reading the effects four at a time', () => {
  /** A running engine over a pack whose clip fetches are held until the test serves or fails them, on a page clock the test moves. */
  function heldPack() {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => warn.mockRestore());
    const held = new Map<string, (served: boolean) => void>();
    const asked: string[] = [];
    const reads = { now: 0, most: 0 };
    vi.stubGlobal('fetch', (url: string) => {
      const file = url.slice(url.lastIndexOf('/') + 1);
      if (file === 'audio.json') return Promise.resolve(new Response(JSON.stringify(MANIFEST)));
      asked.push(file);
      reads.now += 1;
      reads.most = Math.max(reads.most, reads.now);
      return new Promise((resolve, reject) =>
        held.set(file, (served) => {
          reads.now -= 1;
          held.delete(file);
          if (served) resolve(new Response(file));
          else reject(new TypeError('Failed to fetch'));
        }),
      );
    });
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const clock = { ms: 0 };
    const context = new FakeAudioContext();
    const engine = new SoundEngine({ registry: REGISTRY, settings: DEFAULT_SOUND_SETTINGS, createContext: () => context.asContext(), now: () => clock.ms });
    const listener: Listener = { position: { x: 0, z: 0 }, right: { x: 1, z: 0 }, self: 'me' };
    return {
      warn,
      held,
      reads,
      clock,
      context,
      engine,
      frame: () => engine.update(listener, () => undefined),
      readsOf: (file: string): number => asked.filter((asked) => asked === file).length,
      answer: async (file: string, served: boolean, then: () => void): Promise<void> => {
        held.get(file)!(served);
        await vi.waitFor(then);
      },
    };
  }

  it('reads no more than four effects at once, however many retries fall due while reads are under way', async () => {
    const { warn, held, reads, clock, context, engine, frame, readsOf, answer } = heldPack();

    void engine.clips!.prewarmEffects();
    await vi.waitFor(() => expect([...held.keys()]).toEqual(['swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3', 'block-wood-1.mp3']));
    await answer('swing-1.mp3', false, () => expect(held.has('mend-tick-1.mp3')).toBe(true));
    clock.ms = 3_000;
    await answer('swing-2.mp3', false, () => expect(held.has('ui-open-2.mp3')).toBe(true));
    clock.ms = 6_000;
    await answer('swing-3.mp3', false, () => expect(warn).toHaveBeenCalledTimes(3));
    expect(held.size).toBe(3);

    // A reader is free, so the first retry is read at once.
    clock.ms = 10_000;
    frame();
    await vi.waitFor(() => expect(readsOf('swing-1.mp3')).toBe(2));
    // Every reader is busy, so each later retry waits for one to finish.
    clock.ms = 13_000;
    frame();
    await new Promise((resolve) => setTimeout(resolve));
    expect(readsOf('swing-2.mp3')).toBe(1);
    await answer('block-wood-1.mp3', true, () => expect(readsOf('swing-2.mp3')).toBe(2));
    clock.ms = 16_000;
    frame();
    await new Promise((resolve) => setTimeout(resolve));
    expect(readsOf('swing-3.mp3')).toBe(1);
    await answer('mend-tick-1.mp3', true, () => expect(readsOf('swing-3.mp3')).toBe(2));
    for (const file of ['ui-open-2.mp3', 'swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3']) await answer(file, true, () => expect(context.decoded).toContain(file));
    expect(reads.most).toBe(4);
  });

  it('reads a due retry with a free reader while the reads ahead of it in the queue are still under way', async () => {
    const { held, clock, context, frame, readsOf, answer, engine } = heldPack();

    void engine.clips!.prewarmEffects();
    await vi.waitFor(() => expect([...held.keys()]).toEqual(['swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3', 'block-wood-1.mp3']));
    await answer('block-wood-1.mp3', false, () => expect(held.has('mend-tick-1.mp3')).toBe(true));
    await answer('mend-tick-1.mp3', true, () => expect(held.has('ui-open-2.mp3')).toBe(true));
    await answer('ui-open-2.mp3', true, () => expect(context.decoded).toContain('ui-open-2.mp3'));
    expect([...held.keys()]).toEqual(['swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3']);

    // The swings, ahead of it in the queue, are still being read, so the free reader passes over them to the retry.
    clock.ms = 10_000;
    frame();
    await vi.waitFor(() => expect(readsOf('block-wood-1.mp3')).toBe(2));
    expect([...held.keys()]).toEqual(['swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3', 'block-wood-1.mp3']);
    expect(['swing-1.mp3', 'swing-2.mp3', 'swing-3.mp3'].map(readsOf)).toEqual([1, 1, 1]);
  });
});

describe('SoundEngine mix', () => {
  it('sets the buses from the settings, ambience 6 dB and music 12 dB under, and ramps them to new settings', async () => {
    const { engine, context } = await engineWith();
    const graph = graphOf(engine);
    expect(graph.master.gain.automated).toBe(1);
    expect(graph.ambience.gain.automated).toBeCloseTo(dB(-6), 9);
    expect(graph.music.gain.automated).toBeCloseTo(dB(-12), 9);

    engine.setSettings({ master: 0.5, music: 0, ambience: 1, effects: 0.25, muted: false });
    expect(graph.master.gain.automated).toBe(1);
    context.currentTime = START + 0.05;
    expect(graph.master.gain.automated).toBeCloseTo(0.1, 9);
    expect(graph.music.gain.automated).toBe(0);
    expect(graph.ambience.gain.automated).toBeCloseTo(dB(-6), 9);
    expect(graph.effects.gain.automated).toBeCloseTo(dB(-30), 9);

    engine.setSettings({ ...DEFAULT_SOUND_SETTINGS, muted: true });
    context.currentTime = START + 0.1;
    expect(graph.master.gain.automated).toBeCloseTo(0, 9);
  });

  it('ramps a bus from the level it holds a minute after its last change, and reads an idle bus at that level', async () => {
    const { engine, context } = await engineWith();
    const graph = graphOf(engine);
    engine.setSettings({ ...DEFAULT_SOUND_SETTINGS, master: 0.5 });
    context.currentTime = START + 60;
    expect(engine.debugState().gains!.master).toBeCloseTo(0.1, 9);

    engine.setSettings(DEFAULT_SOUND_SETTINGS);
    expect(graph.master.gain.valueAt(START + 60.025)).toBeCloseTo(0.55, 9);
    expect(graph.master.gain.valueAt(START + 60.05)).toBe(1);
    engine.setVisible(false);
    expect(graph.visibility.gain.valueAt(START + 60.15)).toBeCloseTo(0.5, 9);
    expect(graph.visibility.gain.valueAt(START + 60.3)).toBe(0);
    context.currentTime = START + 60.15;
    expect(engine.debugState().gains).toMatchObject({ master: 1, visibility: expect.closeTo(0.5, 9) as number });
  });

  it('fades the tab out and back on the visibility node alone, so a return keeps the saved mix', async () => {
    for (const settings of [
      { ...DEFAULT_SOUND_SETTINGS, master: 0.4 },
      { ...DEFAULT_SOUND_SETTINGS, master: 0.4, muted: true },
    ]) {
      const { engine, context } = await engineWith({ settings });
      const graph = graphOf(engine);
      const saved = settings.muted ? 0 : levelGain(0.4);
      engine.setVisible(false);
      context.currentTime = START + 0.3;
      expect(graph.visibility.gain.automated).toBe(0);
      expect(graph.master.gain.automated).toBeCloseTo(saved, 9);
      engine.setVisible(true);
      context.currentTime = START + 0.6;
      expect(graph.visibility.gain.automated).toBeCloseTo(1, 9);
      expect(graph.master.gain.automated).toBeCloseTo(saved, 9);
      expect(engine.debugState().gains!.master).toBeCloseTo(saved, 9);
    }
  });
});

describe('sound settings', () => {
  it('round-trip through storage, refuse junk field by field, and map a level to −40..0 dB with 0 silent', () => {
    const items = new Map<string, string>();
    const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => void items.set(key, value) };
    expect(readSoundSettings(storage)).toEqual(DEFAULT_SOUND_SETTINGS);
    const settings = { master: 0.4, music: 0, ambience: 0.7, effects: 1, muted: true };
    writeSoundSettings(settings, storage);
    expect(items.has('somnio.sound')).toBe(true);
    expect(readSoundSettings(storage)).toEqual(settings);

    items.set('somnio.sound', 'not json');
    expect(readSoundSettings(storage)).toEqual(DEFAULT_SOUND_SETTINGS);
    items.set('somnio.sound', JSON.stringify({ master: 2, music: 'loud', ambience: 0.3, effects: null, muted: 'yes' }));
    expect(readSoundSettings(storage)).toEqual({ ...DEFAULT_SOUND_SETTINGS, ambience: 0.3 });

    expect(levelGain(0)).toBe(0);
    expect(levelGain(0.5)).toBeCloseTo(dB(-20), 9);
    expect(levelGain(1)).toBe(1);
  });

  it('keep the settings for the session when storage throws on every access', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
    try {
      expect(readSoundSettings()).toEqual(DEFAULT_SOUND_SETTINGS);
      const settings = { master: 0.2, music: 0.5, ambience: 0.5, effects: 0.8, muted: true };
      writeSoundSettings(settings);
      expect(readSoundSettings()).toEqual(settings);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
