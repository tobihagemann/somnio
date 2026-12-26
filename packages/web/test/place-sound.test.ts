import { describe, expect, it, vi } from 'vitest';
import type { SoundRegistry } from '@somnio/core';
import { PlaceSound, TITLE } from '@/audio/placeSound';
import type { Soundscape } from '@/audio/placeSound';
import { SoundEngine } from '@/audio/soundEngine';
import { DEFAULT_SOUND_SETTINGS } from '@/audio/soundSettings';
import { FakeAudioContext, FakeMediaElement, serveAudioPack } from './helpers/fakeAudio';
import type { FakeBufferSource, FakeGainNode } from './helpers/fakeAudio';

const BED_FRAMES = 480_000;

function bed(clipId: string, gain = 0): unknown {
  return {
    kind: 'ambience',
    renditions: [{ file: `${clipId}.mp3`, codec: 'mp3', rate: 48_000, channels: 2, frames: BED_FRAMES, gain }],
    loop: { start: 4800, end: 470_400 },
  };
}

function track(clipId: string, gain = 0): unknown {
  return {
    kind: 'music',
    renditions: [{ file: `${clipId}.mp3`, codec: 'mp3', rate: 48_000, channels: 2, frames: 4_800_000, gain }],
    loop: { start: 0, end: 4_800_000 },
  };
}

/** A track the manifest gives no loop, which plays once. */
function once(clipId: string): unknown {
  return { kind: 'music', renditions: [{ file: `${clipId}.mp3`, codec: 'mp3', rate: 48_000, channels: 2, frames: 4_800_000, gain: 0 }] };
}

const MANIFEST = {
  version: 1,
  clips: {
    'ambience-square': bed('ambience-square', -2),
    'ambience-square-night': bed('ambience-square-night'),
    'ambience-woods': bed('ambience-woods'),
    'ambience-crypt': bed('ambience-crypt'),
    'ambience-chamber': bed('ambience-chamber'),
    'ambience-rooms': bed('ambience-rooms'),
    'ambience-meadows': bed('ambience-meadows'),
    'ambience-meadows-night': bed('ambience-meadows-night'),
    'music-square-day': track('music-square-day', -4),
    'music-square-night': track('music-square-night'),
    'music-woods-day': track('music-woods-day'),
    'music-woods-night': track('music-woods-night'),
    'music-grave': track('music-grave'),
    'music-rooms': track('music-rooms'),
    'music-meadows-day': once('music-meadows-day'),
    'music-meadows-night': once('music-meadows-night'),
    'music-title': once('music-title'),
  },
};

const REGISTRY: SoundRegistry = {
  cues: {},
  equip: {},
  blades: [],
  monsters: {},
  flights: {},
  falls: {},
  movements: {},
  footsteps: { models: [], contacts: {}, grounds: {}, bodies: {}, silent: [] },
  title: 'music-title',
  places: {
    square: { ambience: { day: 'ambience-square', night: 'ambience-square-night' }, music: { day: 'music-square-day', night: 'music-square-night' } },
    woods: { ambience: { day: 'ambience-woods', night: 'ambience-woods' }, music: { day: 'music-woods-day', night: 'music-woods-night' } },
    crypt: { ambience: { day: 'ambience-crypt', night: 'ambience-crypt' }, music: { day: 'music-grave', night: 'music-grave' } },
    chamber: { ambience: { day: 'ambience-chamber', night: 'ambience-chamber' }, music: { day: 'music-grave', night: 'music-grave' } },
    rooms: { ambience: { day: 'ambience-rooms', night: 'ambience-rooms' }, music: { day: 'music-rooms', night: 'music-rooms' } },
    meadows: {
      ambience: { day: 'ambience-meadows', night: 'ambience-meadows-night' },
      music: { day: 'music-meadows-day', night: 'music-meadows-night' },
    },
    pasture: { ambience: { day: 'ambience-meadows', night: 'ambience-meadows' }, music: { day: 'music-meadows-day', night: 'music-meadows-day' } },
  },
  sectors: { Square: 'square', NorthWood: 'woods', AutumnWood: 'woods', Crypt: 'crypt', BurialChamber: 'chamber', Hall: 'rooms' },
};

const dB = (value: number): number => 10 ** (value / 20);
const SQUARE_BED = dB(-2);
const SQUARE_DAY_TRACK = dB(-4);

/**
 * A place layer over a running, live engine, its clock at 0 on both the page and the audio clock,
 * and the pack's manifest read. `frame` moves both clocks to `t` and runs a frame there, and a test
 * moves the page's clock alone (`clock.ms`) for time that passes with no frame. A track that plays
 * to its end rests halfway between its least and most, unless `random` says otherwise.
 */
async function placeSound(options: { held?: string[]; random?: () => number } = {}) {
  const context = new FakeAudioContext();
  for (const file of options.held ?? []) context.heldDecodes.add(file);
  const asked = serveAudioPack(MANIFEST);
  const engine = new SoundEngine({ registry: REGISTRY, settings: DEFAULT_SOUND_SETTINGS, createContext: () => context.asContext() });
  const elements: FakeMediaElement[] = [];
  const clock = { ms: 0 };
  const place = new PlaceSound(engine, REGISTRY, {
    createElement: () => {
      const element = new FakeMediaElement();
      elements.push(element);
      return element.asElement();
    },
    now: () => clock.ms,
    random: options.random ?? (() => 0.5),
  });
  context.setState('running');
  engine.setLive(true);
  const clips = engine.clips!;
  await vi.waitFor(() => expect(clips.clip('ambience-square')).toBeDefined());

  const frame = (soundscape: Soundscape | undefined, day: boolean, t: number): void => {
    context.currentTime = t;
    clock.ms = t * 1000;
    place.update(soundscape, day, t);
  };
  /** A frame, then another at the same moment once the bed it asked for has decoded. */
  const frameDecoded = async (placeId: string, day: boolean, t: number): Promise<void> => {
    frame(placeId, day, t);
    const clipId = day ? REGISTRY.places[placeId]!.ambience.day : REGISTRY.places[placeId]!.ambience.night;
    await vi.waitFor(() => expect(clips.buffer(clipId)).toBeDefined());
    frame(placeId, day, t);
  };
  const bedSources = (clipId: string): FakeBufferSource[] => context.sources.filter((source) => source.buffer?.file === `${clipId}.mp3`);
  const bedFader = (clipId: string): FakeGainNode => {
    const sources = bedSources(clipId);
    expect(sources).toHaveLength(1);
    return [...sources[0]!.outputs][0] as FakeGainNode;
  };
  const trackFader = (element: FakeMediaElement): FakeGainNode =>
    [...context.mediaSources.find((source) => source.mediaElement === element)!.outputs][0] as FakeGainNode;
  /** Arrives at `placeId` at 0 and lets its music start at 5. */
  const arrive = async (placeId: string, day = true): Promise<FakeMediaElement> => {
    await frameDecoded(placeId, day, 0);
    frame(placeId, day, 5);
    const element = elements.at(-1)!;
    await element.allow();
    frame(placeId, day, 5);
    return element;
  };
  return { context, engine, clips, asked, place, elements, clock, frame, frameDecoded, bedSources, bedFader, trackFader, arrive };
}

describe('PlaceSound arriving and crossing', () => {
  it('fades the place’s bed in over 2 s on arrival and starts its music 5 s later at full level', async () => {
    const { place, elements, frame, frameDecoded, bedSources, bedFader, trackFader } = await placeSound();
    await frameDecoded('square', true, 0);
    const [source] = bedSources('ambience-square');
    expect(source!.startTime).toBe(0);
    expect(source!.loop).toBe(true);
    const fader = bedFader('ambience-square').gain;
    expect(fader.valueAt(0)).toBe(0);
    expect(fader.valueAt(1)).toBeCloseTo(SQUARE_BED / 2, 9);
    expect(fader.valueAt(2)).toBeCloseTo(SQUARE_BED, 9);

    frame('square', true, 4.9);
    expect(elements).toHaveLength(0);
    frame('square', true, 5);
    const [element] = elements;
    expect(element!.src).toBe('/assets/Audio/music-square-day.mp3');
    expect(element!.loop).toBe(true);
    expect(element!.plays).toBe(1);
    expect(trackFader(element!).gain.automated).toBe(0);
    await element!.allow();
    frame('square', true, 5.02);
    expect(trackFader(element!).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
    expect(place.debugState()).toEqual([
      { clipId: 'ambience-square', gain: expect.closeTo(SQUARE_BED, 9) as number, fade: 'steady' },
      { clipId: 'music-square-day', gain: expect.closeTo(SQUARE_DAY_TRACK, 9) as number, fade: 'steady', currentTime: 0, paused: false },
    ]);
  });

  it('loops a bed between its points in 48 kHz frames on a 44.1 kHz context', async () => {
    const { context, frameDecoded, bedSources } = await placeSound();
    await frameDecoded('woods', true, 0);
    const [source] = bedSources('ambience-woods');
    expect(context.sampleRate).toBe(44_100);
    expect(source!.loop).toBe(true);
    expect(source!.loopStart).toBe(0.1);
    expect(source!.loopEnd).toBe(9.8);
  });

  it('crossfades the beds over 3 s through a door, fades the music out at once, and starts the new place’s music 5 s after the crossing', async () => {
    const { clips, elements, frame, frameDecoded, bedSources, bedFader, trackFader, arrive } = await placeSound();
    const squareTrack = await arrive('square');
    await frameDecoded('woods', true, 20);
    const squareBed = bedFader('ambience-square').gain;
    const woodsBed = bedFader('ambience-woods').gain;
    expect(squareBed.valueAt(21.5)).toBeCloseTo(SQUARE_BED / 2, 9);
    expect(woodsBed.valueAt(21.5)).toBeCloseTo(0.5, 9);
    expect(trackFader(squareTrack).gain.valueAt(21.5)).toBeCloseTo(SQUARE_DAY_TRACK / 2, 9);

    frame('woods', true, 22.9);
    expect(bedSources('ambience-square')[0]!.stopTime).toBeUndefined();
    frame('woods', true, 23);
    expect(bedSources('ambience-square')[0]!.stopTime).toBe(23);
    expect(clips.buffer('ambience-square')).toBeUndefined();
    expect(squareTrack.paused).toBe(true);
    expect(squareTrack.src).toBe('');

    frame('woods', true, 24.9);
    expect(elements).toHaveLength(1);
    frame('woods', true, 25);
    expect(elements).toHaveLength(2);
    expect(elements[1]!.src).toBe('/assets/Audio/music-woods-day.mp3');
  });

  it('fades a bed and a track steady for a minute out from their levels at a crossing, and reads them there', async () => {
    const { context, place, frame, frameDecoded, bedFader, trackFader, arrive } = await placeSound();
    const squareTrack = await arrive('square');
    frame('square', true, 60);
    await frameDecoded('woods', true, 62);
    const squareBed = bedFader('ambience-square').gain;
    for (const [fader, level] of [
      [squareBed, SQUARE_BED],
      [trackFader(squareTrack).gain, SQUARE_DAY_TRACK],
    ] as const) {
      expect(fader.valueAt(62.03)).toBeCloseTo(level * 0.99, 9);
      expect(fader.valueAt(63.5)).toBeCloseTo(level / 2, 9);
      expect(fader.valueAt(65)).toBe(0);
    }
    context.currentTime = 63.5;
    expect(place.debugState()).toEqual([
      { clipId: 'ambience-square', gain: expect.closeTo(SQUARE_BED / 2, 9) as number, fade: 'out' },
      { clipId: 'ambience-woods', gain: expect.closeTo(0.5, 9) as number, fade: 'in' },
      { clipId: 'music-square-day', gain: expect.closeTo(SQUARE_DAY_TRACK / 2, 9) as number, fade: 'out', currentTime: 0, paused: false },
    ]);
  });

  it('plays a track two places share on through crossings between them, at full level, while their beds crossfade over 3 s', async () => {
    const { place, elements, frame, frameDecoded, bedSources, bedFader, trackFader, arrive } = await placeSound();
    const crypt = await arrive('crypt');
    const fader = trackFader(crypt).gain;
    const automation = [...fader.events];
    crypt.currentTime = 42;
    await frameDecoded('chamber', true, 20);
    expect(bedFader('ambience-crypt').gain.valueAt(21.5)).toBeCloseTo(0.5, 9);
    expect(bedFader('ambience-chamber').gain.valueAt(21.5)).toBeCloseTo(0.5, 9);
    for (const t of [21.5, 23, 25, 30]) frame('chamber', true, t);
    expect(bedSources('ambience-crypt')[0]!.stopTime).toBe(23);

    crypt.currentTime = 52;
    await frameDecoded('crypt', true, 40);
    for (const t of [43, 45, 50]) frame('crypt', true, t);
    expect(bedSources('ambience-chamber')[0]!.stopTime).toBe(43);
    expect(elements).toEqual([crypt]);
    expect(crypt.plays).toBe(1);
    expect(crypt.src).toBe('/assets/Audio/music-grave.mp3');
    expect(fader.events).toEqual(automation);
    expect(fader.valueAt(50)).toBe(1);
    expect(place.debugState().at(-1)).toEqual({ clipId: 'music-grave', gain: 1, fade: 'steady', currentTime: 52, paused: false });
  });

  it('keeps the deadline of a track not started yet through a crossing into a place that plays it too', async () => {
    const { elements, frame, frameDecoded, trackFader } = await placeSound();
    await frameDecoded('crypt', true, 0);
    await frameDecoded('chamber', true, 3);
    frame('chamber', true, 4.9);
    expect(elements).toHaveLength(0);
    frame('chamber', true, 5);
    expect(elements.map((element) => element.src)).toEqual(['/assets/Audio/music-grave.mp3']);
    await elements[0]!.allow();
    frame('chamber', true, 5);
    expect(trackFader(elements[0]!).gain.automated).toBe(1);
    frame('chamber', true, 8.1);
    expect(elements).toHaveLength(1);
  });

  it('never brings back a track fading out, so a place that plays it again starts it afresh 5 s after the crossing', async () => {
    const { elements, frame, frameDecoded, trackFader, arrive } = await placeSound();
    const crypt = await arrive('crypt');
    crypt.currentTime = 42;
    await frameDecoded('square', true, 20);
    await frameDecoded('chamber', true, 21);
    expect(trackFader(crypt).gain.valueAt(21.5)).toBeCloseTo(0.5, 9);
    frame('chamber', true, 23);
    expect(crypt.src).toBe('');

    frame('chamber', true, 25.9);
    expect(elements).toHaveLength(1);
    frame('chamber', true, 26);
    const chamber = elements[1]!;
    expect(chamber.src).toBe('/assets/Audio/music-grave.mp3');
    expect(chamber.currentTime).toBe(0);
    await chamber.allow();
    frame('chamber', true, 26);
    expect(trackFader(chamber).gain.automated).toBe(1);
  });

  it('holds the old bed while the new one decodes, fading it out 2 s on, and fades the new one in once it decodes', async () => {
    const { context, clips, frame, bedFader, arrive } = await placeSound({ held: ['ambience-woods.mp3'] });
    await arrive('square');
    frame('woods', true, 10);
    frame('woods', true, 11.9);
    const squareBed = bedFader('ambience-square').gain;
    expect(squareBed.valueAt(11.9)).toBeCloseTo(SQUARE_BED, 9);
    frame('woods', true, 12);
    expect(squareBed.valueAt(13.5)).toBeCloseTo(SQUARE_BED / 2, 9);

    context.finishDecode('ambience-woods.mp3');
    await vi.waitFor(() => expect(clips.buffer('ambience-woods')).toBeDefined());
    frame('woods', true, 14);
    expect(squareBed.valueAt(14)).toBeGreaterThan(0);
    const woodsBed = bedFader('ambience-woods').gain;
    expect(woodsBed.valueAt(14)).toBe(0);
    expect(woodsBed.valueAt(15.5)).toBeCloseTo(0.5, 9);
    expect(woodsBed.valueAt(17)).toBeCloseTo(1, 9);
  });

  it('frees a bed whose decode finishes after the player has left its place', async () => {
    const { context, clips, asked, frame, bedSources } = await placeSound({ held: ['ambience-square.mp3'] });
    frame('square', true, 0);
    frame('woods', true, 1);
    context.finishDecode('ambience-square.mp3');
    await vi.waitFor(() => expect(clips.buffer('ambience-square')).toBeDefined());
    frame('woods', true, 1.1);
    expect(bedSources('ambience-square')).toHaveLength(0);
    expect(asked.filter((url) => url.endsWith('/ambience-square.mp3'))).toHaveLength(1);
    expect(clips.buffer('ambience-square')).toBeUndefined();
  });

  it('changes nothing across a border between two sectors of one place', async () => {
    const { context, place, elements, frame, arrive } = await placeSound();
    await arrive(REGISTRY.sectors['NorthWood']!);
    frame(REGISTRY.sectors['NorthWood'], true, 10);
    const before = place.debugState();
    frame(REGISTRY.sectors['AutumnWood'], true, 11);
    frame(REGISTRY.sectors['AutumnWood'], true, 20);
    expect(context.sources).toHaveLength(1);
    expect(context.sources[0]!.stopTime).toBeUndefined();
    expect(elements).toHaveLength(1);
    expect(place.debugState()).toEqual(before);
    expect(before.map((voice) => voice.fade)).toEqual(['steady', 'steady']);
  });

  it('keeps one bed for a place left and returned to while its decode was pending', async () => {
    const { context, clips, frame, bedSources } = await placeSound({ held: ['ambience-square.mp3'] });
    frame('square', true, 0);
    frame('woods', true, 1);
    frame('square', true, 2);
    context.finishDecode('ambience-square.mp3');
    await vi.waitFor(() => expect(clips.buffer('ambience-square')).toBeDefined());
    frame('square', true, 2.1);
    frame('square', true, 2.2);
    expect(bedSources('ambience-square')).toHaveLength(1);
    expect(bedSources('ambience-woods')).toHaveLength(0);
  });

  it('brings a bed still fading out back from its level, and its old fade never stops it', async () => {
    const { frame, frameDecoded, bedSources, bedFader, arrive } = await placeSound();
    await arrive('square');
    await frameDecoded('woods', true, 10);
    const squareBed = bedFader('ambience-square').gain;
    frame('square', true, 11.5);
    expect(squareBed.valueAt(11.5)).toBeCloseTo(SQUARE_BED / 2, 9);
    expect(squareBed.valueAt(13)).toBeCloseTo((SQUARE_BED * 3) / 4, 9);
    expect(squareBed.valueAt(14.5)).toBeCloseTo(SQUARE_BED, 9);
    frame('square', true, 13);
    frame('square', true, 15);
    expect(bedSources('ambience-square')).toHaveLength(1);
    expect(bedSources('ambience-square')[0]!.stopTime).toBeUndefined();
    expect(bedSources('ambience-woods')[0]!.stopTime).toBe(15);
  });
});

describe('PlaceSound by day and night', () => {
  it('crossfades the bed and the music to the night’s over 4 s, both of each playing at once', async () => {
    const { elements, frame, frameDecoded, bedSources, bedFader, trackFader, arrive } = await placeSound();
    const dayTrack = await arrive('square');
    await frameDecoded('square', false, 20);
    const nightTrack = elements[1]!;
    expect(nightTrack.src).toBe('/assets/Audio/music-square-night.mp3');
    expect(trackFader(dayTrack).gain.valueAt(20)).toBeCloseTo(SQUARE_DAY_TRACK, 9);
    await nightTrack.allow();
    frame('square', false, 20);

    for (const [fader, level] of [
      [bedFader('ambience-square').gain, SQUARE_BED],
      [trackFader(dayTrack).gain, SQUARE_DAY_TRACK],
    ] as const) {
      expect(fader.valueAt(20)).toBeCloseTo(level, 9);
      expect(fader.valueAt(22)).toBeCloseTo(level / 2, 9);
    }
    for (const fader of [bedFader('ambience-square-night').gain, trackFader(nightTrack).gain]) {
      expect(fader.valueAt(20)).toBe(0);
      expect(fader.valueAt(22)).toBeCloseTo(0.5, 9);
      expect(fader.valueAt(24)).toBeCloseTo(1, 9);
    }

    frame('square', false, 23.9);
    expect(dayTrack.paused).toBe(false);
    frame('square', false, 24);
    expect(bedSources('ambience-square')[0]!.stopTime).toBe(24);
    expect(dayTrack.src).toBe('');
    expect(nightTrack.paused).toBe(false);
  });

  it('starts the night’s track at the deadline, at full level, when the sun sets during the wait', async () => {
    const { elements, frame, frameDecoded, trackFader } = await placeSound();
    await frameDecoded('square', true, 0);
    frame('square', false, 2);
    frame('square', false, 4.9);
    expect(elements).toHaveLength(0);
    frame('square', false, 5);
    expect(elements.map((element) => element.src)).toEqual(['/assets/Audio/music-square-night.mp3']);
    await elements[0]!.allow();
    frame('square', false, 5);
    expect(trackFader(elements[0]!).gain.automated).toBe(1);
  });

  it('changes nothing at sunset in a place whose day and night sound alike', async () => {
    const { context, place, elements, frame, arrive } = await placeSound();
    await arrive('rooms');
    frame('rooms', true, 10);
    const before = place.debugState();
    frame('rooms', false, 11);
    frame('rooms', false, 20);
    expect(context.sources).toHaveLength(1);
    expect(elements).toHaveLength(1);
    expect(place.debugState()).toEqual(before);
  });
});

describe('PlaceSound playing once', () => {
  it('plays a track the manifest gives no loop once, lets the bed carry its rest, and plays it again whole once the rest is over', async () => {
    const { place, elements, frame, bedSources, trackFader, arrive } = await placeSound({ random: () => 0.25 });
    const first = await arrive('meadows');
    expect(first.loop).toBe(false);
    first.end(140);
    frame('meadows', true, 140);
    expect(first.src).toBe('');
    expect(bedSources('ambience-meadows')[0]!.stopTime).toBeUndefined();
    expect(place.debugState()).toEqual([{ clipId: 'ambience-meadows', gain: 1, fade: 'steady' }]);

    frame('meadows', true, 364.9);
    expect(elements).toHaveLength(1);
    frame('meadows', true, 365);
    const again = elements[1]!;
    expect(again.src).toBe('/assets/Audio/music-meadows-day.mp3');
    await again.allow();
    frame('meadows', true, 365);
    expect(trackFader(again).gain.automated).toBe(1);
  });

  it('waits out a rest wherever its track is wanted, while a place whose track is not resting starts it 5 s after the crossing', async () => {
    const { elements, frame, frameDecoded, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    meadows.end(140);
    frame('meadows', true, 140);
    await frameDecoded('woods', true, 150);
    frame('woods', true, 155);
    expect(elements.map((element) => element.src)).toEqual(['', '/assets/Audio/music-woods-day.mp3']);

    await frameDecoded('meadows', true, 160);
    frame('meadows', true, 409.9);
    expect(elements).toHaveLength(2);
    frame('meadows', true, 410);
    expect(elements[2]!.src).toBe('/assets/Audio/music-meadows-day.mp3');
  });

  it('waits out a rest through sunset, and then plays the night’s track at full level', async () => {
    const { elements, frame, frameDecoded, bedFader, trackFader, arrive } = await placeSound();
    const day = await arrive('meadows');
    day.end(140);
    frame('meadows', true, 140);
    await frameDecoded('meadows', false, 200);
    expect(bedFader('ambience-meadows-night').gain.valueAt(204)).toBeCloseTo(1, 9);
    frame('meadows', false, 409.9);
    expect(elements).toHaveLength(1);
    frame('meadows', false, 410);
    const night = elements[1]!;
    expect(night.src).toBe('/assets/Audio/music-meadows-night.mp3');
    await night.allow();
    frame('meadows', false, 410);
    expect(trackFader(night).gain.automated).toBe(1);
  });

  it('never plays an ended track again on a return from a hide that came before a frame found it ended', async () => {
    const { engine, place, elements, frame, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    meadows.end(140);
    engine.setVisible(false);
    place.pause();
    engine.setVisible(true);
    frame('meadows', true, 150);
    expect(meadows.plays).toBe(1);
    expect(meadows.src).toBe('');
    expect(elements).toHaveLength(1);
  });
});

describe('PlaceSound resting a clip', () => {
  it.each([
    ['a crossing', 'woods', true],
    ['sunset', 'meadows', false],
  ] as const)('rests a track that ends in the frame %s comes', async (_label, to, day) => {
    const { elements, frame, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    meadows.end(140);
    frame(to, day, 140);
    frame('meadows', day, 150);
    frame('meadows', day, 409.9);
    expect(elements).toHaveLength(1);
    frame('meadows', day, 410);
    expect(elements.at(-1)!.src).toBe(`/assets/Audio/music-meadows-${day ? 'day' : 'night'}.mp3`);
  });

  it('rests nothing for a track that ends while it fades out, so the place it left plays it again 5 s after a return', async () => {
    const { elements, frame, frameDecoded, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    await frameDecoded('woods', true, 100);
    meadows.end(101);
    frame('woods', true, 101);
    frame('woods', true, 105);
    expect(elements.map((element) => element.src)).toEqual(['', '/assets/Audio/music-woods-day.mp3']);

    await frameDecoded('meadows', true, 110);
    frame('meadows', true, 115);
    expect(elements.at(-1)!.src).toBe('/assets/Audio/music-meadows-day.mp3');
  });

  it('rests a clip wherever it is wanted, a place sharing it after a detour included', async () => {
    const { elements, frame, frameDecoded, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    meadows.end(140);
    frame('meadows', true, 140);
    await frameDecoded('woods', true, 150);
    frame('woods', true, 155);
    await frameDecoded('pasture', true, 160);
    frame('pasture', true, 409.9);
    expect(elements).toHaveLength(2);
    frame('pasture', true, 410);
    expect(elements.at(-1)!.src).toBe('/assets/Audio/music-meadows-day.mp3');
  });

  it('waits out a rest for a change of hour that comes after the deadline', async () => {
    const { elements, frame, frameDecoded, arrive } = await placeSound();
    const meadows = await arrive('meadows');
    meadows.end(140);
    frame('meadows', true, 140);
    await frameDecoded('woods', true, 150);
    await frameDecoded('meadows', false, 300);
    frame('meadows', false, 305);
    expect(elements.at(-1)!.src).toBe('/assets/Audio/music-meadows-night.mp3');
    await elements.at(-1)!.allow();
    frame('meadows', false, 305);

    frame('meadows', true, 350);
    frame('meadows', true, 409.9);
    expect(elements.filter((element) => element.src === '/assets/Audio/music-meadows-day.mp3')).toHaveLength(0);
    frame('meadows', true, 410);
    expect(elements.at(-1)!.src).toBe('/assets/Audio/music-meadows-day.mp3');
  });

  it('plays a track again whole after its rest, though it first rose over a sunrise', async () => {
    const { elements, frame, frameDecoded, trackFader, arrive } = await placeSound();
    await arrive('meadows', false);
    await frameDecoded('meadows', true, 50);
    const day = elements.at(-1)!;
    await day.allow();
    frame('meadows', true, 50);
    expect(trackFader(day).gain.valueAt(52)).toBeCloseTo(0.5, 9);

    day.end(200);
    frame('meadows', true, 200);
    frame('meadows', true, 470);
    const again = elements.at(-1)!;
    expect(again).not.toBe(day);
    await again.allow();
    frame('meadows', true, 470);
    expect(trackFader(again).gain.automated).toBe(1);
  });
});

describe('PlaceSound before login', () => {
  it('plays the title at once while the session is not live, once, and never again while the pre-login screens stay', async () => {
    const { engine, place, elements, frame, trackFader } = await placeSound();
    engine.setLive(false);
    frame(TITLE, true, 0);
    const title = elements[0]!;
    expect(title.src).toBe('/assets/Audio/music-title.mp3');
    expect(title.loop).toBe(false);
    await title.allow();
    frame(TITLE, true, 0.02);
    expect(trackFader(title).gain.automated).toBe(1);

    title.end(131);
    frame(TITLE, false, 131);
    frame(TITLE, true, 10_000);
    expect(title.src).toBe('');
    expect(elements).toHaveLength(1);
    expect(place.debugState()).toEqual([]);

    place.stop();
    frame(TITLE, true, 10_001);
    expect(elements.map((element) => element.src)).toEqual(['', '/assets/Audio/music-title.mp3']);
  });

  it('fades the title out over 3 s as the world’s first place takes over, fading its bed in over 2 s and its music 5 s later', async () => {
    const { elements, frame, frameDecoded, bedFader, trackFader } = await placeSound();
    frame(TITLE, true, 0);
    const title = elements[0]!;
    await title.allow();
    frame(TITLE, true, 0);
    await frameDecoded('square', true, 10);
    expect(trackFader(title).gain.valueAt(11.5)).toBeCloseTo(0.5, 9);
    expect(bedFader('ambience-square').gain.valueAt(11)).toBeCloseTo(SQUARE_BED / 2, 9);
    frame('square', true, 13);
    expect(title.src).toBe('');
    frame('square', true, 15);
    expect(elements[1]!.src).toBe('/assets/Audio/music-square-day.mp3');
  });
});

describe('PlaceSound hidden', () => {
  it('pauses both tracks of a crossfade on a hide, and on return plays only the one still wanted', async () => {
    const { engine, place, elements, frame, frameDecoded, trackFader, arrive } = await placeSound();
    const dayTrack = await arrive('square');
    await frameDecoded('square', false, 20);
    const nightTrack = elements[1]!;
    await nightTrack.allow();
    frame('square', false, 21);

    engine.setVisible(false);
    frame('square', false, 21.1);
    place.pause();
    expect([dayTrack.paused, nightTrack.paused]).toEqual([true, true]);
    frame('square', false, 30);
    expect([dayTrack.plays, nightTrack.plays]).toEqual([1, 1]);

    engine.setVisible(true);
    frame('square', false, 40);
    expect(dayTrack.src).toBe('');
    expect(nightTrack.plays).toBe(2);
    expect(trackFader(nightTrack).gain.automated).toBe(0);
    await nightTrack.allow();
    frame('square', false, 40);
    expect(nightTrack.paused).toBe(false);
    expect(elements).toHaveLength(2);
  });

  it('starts no music while hidden, even past its deadline, and starts it on return', async () => {
    const { engine, elements, frame, frameDecoded } = await placeSound();
    await frameDecoded('square', true, 0);
    engine.setVisible(false);
    frame('square', true, 6);
    expect(elements).toHaveLength(0);
    engine.setVisible(true);
    frame('square', true, 7);
    expect(elements).toHaveLength(1);
  });

  it('plays the track again on a return before the context has suspended', async () => {
    const { context, engine, place, frame, trackFader, arrive } = await placeSound();
    const element = await arrive('square');
    engine.setVisible(false);
    place.pause();
    expect(element.paused).toBe(true);
    engine.setVisible(true);
    expect(context.state).toBe('running');
    frame('square', true, 10);
    expect(element.plays).toBe(2);
    expect(element.paused).toBe(false);
    expect(trackFader(element).gain.automated).toBe(0);
    await element.allow();
    frame('square', true, 10.02);
    expect(trackFader(element).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
  });

  it('plays a track again on return when a hide paused it while its play() was pending', async () => {
    const { engine, place, elements, frame, frameDecoded, trackFader } = await placeSound();
    await frameDecoded('square', true, 0);
    frame('square', true, 5);
    const element = elements[0]!;
    expect(element.plays).toBe(1);
    engine.setVisible(false);
    place.pause();
    await Promise.resolve();

    engine.setVisible(true);
    frame('square', true, 6);
    expect(element.plays).toBe(2);
    await element.allow();
    frame('square', true, 6.02);
    expect(trackFader(element).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
  });

  it('holds a track paused whose superseded play() succeeds late during a hide, and plays it again on return', async () => {
    const { engine, place, elements, frame, frameDecoded, trackFader } = await placeSound();
    await frameDecoded('square', true, 0);
    frame('square', true, 5);
    const element = elements[0]!;
    element.keepsSuperseded = true;
    engine.setVisible(false);
    place.pause();
    await element.allowLate();
    expect(element.paused).toBe(true);

    engine.setVisible(true);
    frame('square', true, 6);
    expect(element.plays).toBe(2);
    expect(trackFader(element).gain.automated).toBe(0);
    await element.allow();
    frame('square', true, 6.02);
    expect(element.paused).toBe(false);
    expect(trackFader(element).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
  });

  it('tries a track that failed while hidden again 10 s after its failure, not on the first frame back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { engine, place, elements, clock, frame, arrive } = await placeSound();
      const element = await arrive('square');
      engine.setVisible(false);
      frame('square', true, 10);
      place.pause();
      clock.ms = 100_000;
      element.fail(2);

      engine.setVisible(true);
      frame('square', true, 105);
      expect(element.src).toBe('');
      expect(elements).toHaveLength(1);
      frame('square', true, 109.9);
      expect(elements).toHaveLength(1);
      frame('square', true, 110);
      expect(elements).toHaveLength(2);
    } finally {
      warn.mockRestore();
    }
  });

  it('fades the music out with the tab before it pauses, when it is the only sound', async () => {
    const { context, engine, place, elements, frame } = await placeSound({ held: ['ambience-square.mp3'] });
    frame('square', true, 0);
    frame('square', true, 5);
    const element = elements[0]!;
    await element.allow();
    frame('square', true, 5);
    expect(context.sources).toHaveLength(0);
    engine.setVisible(false);
    const visibility = (engine.graph!.visibility as unknown as FakeGainNode).gain;
    frame('square', true, 5.15);
    expect(visibility.valueAt(5.15)).toBeCloseTo(0.5, 9);
    expect(element.paused).toBe(false);
    frame('square', true, 5.3);
    expect(visibility.valueAt(5.3)).toBe(0);
    place.pause();
    expect(element.paused).toBe(true);
  });
});

describe('PlaceSound refused and failed', () => {
  it('plays a track the browser refused again inside the next press, and lets it go once its place has changed', async () => {
    const retried = await placeSound();
    await retried.frameDecoded('square', true, 0);
    retried.frame('square', true, 5);
    const element = retried.elements[0]!;
    await element.refuse('NotAllowedError');
    retried.frame('square', true, 6);
    expect(element.plays).toBe(1);
    retried.engine.unlock();
    expect(element.plays).toBe(2);
    await element.allow();
    retried.frame('square', true, 6.1);
    expect(retried.trackFader(element).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);

    const abandoned = await placeSound();
    await abandoned.frameDecoded('square', true, 0);
    abandoned.frame('square', true, 5);
    const refused = abandoned.elements[0]!;
    await refused.refuse('NotAllowedError');
    abandoned.frame('woods', true, 6);
    abandoned.engine.unlock();
    expect(refused.plays).toBe(1);
    expect(refused.src).toBe('');
  });

  it('never sounds a track whose play() settles after its place has changed', async () => {
    const { elements, frame, frameDecoded, trackFader } = await placeSound();
    await frameDecoded('square', true, 0);
    frame('square', true, 5);
    const element = elements[0]!;
    const fader = trackFader(element).gain;
    frame('woods', true, 6);
    await element.allow();
    frame('woods', true, 6.1);
    frame('woods', true, 10);
    expect(element.paused).toBe(true);
    expect(element.src).toBe('');
    expect(fader.events.every((event) => event.value === 0)).toBe(true);
  });

  it.each<[string, 'retry' | 'permanent' | 'blocked', (element: FakeMediaElement) => Promise<void> | void]>([
    ['MEDIA_ERR_ABORTED', 'retry', (element) => element.fail(1)],
    ['MEDIA_ERR_NETWORK', 'retry', (element) => element.fail(2)],
    ['MEDIA_ERR_DECODE', 'permanent', (element) => element.fail(3)],
    ['MEDIA_ERR_SRC_NOT_SUPPORTED, as a read that failed before any data', 'retry', (element) => element.fail(4)],
    ['NotAllowedError', 'blocked', (element) => element.refuse('NotAllowedError')],
    ['an AbortError the page did not cause', 'retry', (element) => element.refuse('AbortError')],
    ['NotSupportedError', 'retry', (element) => element.refuse('NotSupportedError')],
    ['an unknown error', 'retry', (element) => element.reject(new Error('unknown'))],
  ])('meets a track’s %s as %s', async (_failure, outcome, fail) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { engine, elements, frame, frameDecoded, trackFader } = await placeSound();
      await frameDecoded('square', true, 0);
      frame('square', true, 5);
      const failed = elements[0]!;
      await fail(failed);
      frame('square', true, 6);
      frame('square', true, 14.9);
      expect(elements).toHaveLength(1);
      expect(failed.src).toBe(outcome === 'blocked' ? '/assets/Audio/music-square-day.mp3' : '');

      frame('square', true, 15);
      switch (outcome) {
        case 'retry': {
          expect(elements).toHaveLength(2);
          const retried = elements[1]!;
          expect(retried.src).toBe('/assets/Audio/music-square-day.mp3');
          await retried.allow();
          frame('square', true, 15.02);
          expect(trackFader(retried).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
          retried.fail(2);
          expect(warn).toHaveBeenCalledOnce();
          break;
        }
        case 'permanent':
          frame('square', true, 60);
          expect(elements).toHaveLength(1);
          expect(warn).toHaveBeenCalledOnce();
          expect(warn.mock.calls[0]![0]).toContain('music-square-day');
          break;
        case 'blocked':
          frame('square', true, 60);
          expect(elements).toHaveLength(1);
          expect(failed.plays).toBe(1);
          engine.unlock();
          expect(failed.plays).toBe(2);
          expect(warn).not.toHaveBeenCalled();
          break;
      }
    } finally {
      warn.mockRestore();
    }
  });

  it('keeps a track at full level when an element of its clip retiring before it fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const { place, elements, frame, trackFader, arrive } = await placeSound();
      const retiring = await arrive('square');
      frame('square', false, 20);
      frame('square', true, 20.5);
      const current = elements[2]!;
      expect(current.src).toBe('/assets/Audio/music-square-day.mp3');
      await current.allow();
      frame('square', true, 20.6);
      expect(
        place
          .debugState()
          .filter((voice) => voice.clipId === 'music-square-day')
          .map((voice) => voice.fade),
      ).toEqual(['out', 'in']);

      retiring.fail(2);
      for (const t of [21, 22, 26]) frame('square', true, t);
      expect(retiring.src).toBe('');
      expect(elements).toHaveLength(3);
      expect(current.paused).toBe(false);
      expect(trackFader(current).gain.automated).toBeCloseTo(SQUARE_DAY_TRACK, 9);
      expect(place.debugState().at(-1)).toMatchObject({ clipId: 'music-square-day', fade: 'steady' });
    } finally {
      warn.mockRestore();
    }
  });
});

describe('PlaceSound as the session ends', () => {
  it('stops every voice mid-crossfade, and the next arrival starts afresh', async () => {
    const { clips, place, elements, frame, frameDecoded, bedSources, arrive } = await placeSound();
    const squareTrack = await arrive('square');
    await frameDecoded('woods', true, 10);
    frame('woods', true, 11);

    place.stop();
    expect(bedSources('ambience-square')[0]!.stopTime).toBe(11);
    expect(bedSources('ambience-woods')[0]!.stopTime).toBe(11);
    expect(squareTrack.paused).toBe(true);
    expect(squareTrack.src).toBe('');
    expect(place.debugState()).toEqual([]);
    expect(clips.buffer('ambience-woods')).toBeUndefined();

    frame(undefined, true, 12);
    expect(place.debugState()).toEqual([]);
    await frameDecoded('woods', true, 30);
    frame('woods', true, 34.9);
    expect(elements).toHaveLength(1);
    expect(bedSources('ambience-woods')).toHaveLength(2);
  });
});
