/**
 * The place's ambience and music: a looping bed and a streamed track for the place the player stands
 * in, by day and by night, and the title alone over the pre-login screens.
 *
 * Each frame `update` reconciles what the place and the time want against the voices sounding, each
 * with its own fader. Beds are keyed by their clip, so a bed still fading out comes back when its
 * clip is wanted again. A track plays on through a crossing into a place that wants its clip at that
 * hour, and any other arrival or crossing starts the new place's track afresh. A track the manifest
 * gives no loop plays once. The frame that finds it ended rests its clip, a place's for a random
 * while and the title's until the place layer stops, and the clip waits out its rest wherever it is
 * wanted. Nothing is driven by a stored timer or a completion: a decode, an element's `play()`, and
 * its end only mark a voice ready or done, and the next frame decides whether it sounds.
 */
import type { DayAndNight, SoundRegistry } from '@somnio/core';
import { Fader } from './fader';
import { FailureLedger, MANIFEST_FRAME_RATE } from './soundClips';
import type { HttpSoundClips } from './soundClips';
import type { SoundEngine, SoundGraph } from './soundEngine';
import { dbGain } from './soundSettings';

const ARRIVAL_FADE_SECONDS = 2;
const CROSSING_FADE_SECONDS = 3;
const DAYLIGHT_FADE_SECONDS = 4;
/** How long after an arrival or a crossing the place's music starts. */
const MUSIC_DELAY_SECONDS = 5;
/** How long a place's track that played to its end rests before it plays again, at random between the two. */
const REST_SECONDS = { least: 180, most: 360 };
/** `MediaError.MEDIA_ERR_DECODE`: the file arrived and is broken. */
const MEDIA_ERR_DECODE = 3;
/** How long a voice no longer wanted waits for its replacement to start before it fades out anyway. */
const REPLACEMENT_WAIT_SECONDS = 2;

/** A place's ambience or music voice: its clip, its fader's level, and whether it fades in, holds, or fades out, with a track's element's time and pause. */
export interface PlaceVoiceState {
  clipId: string;
  gain: number;
  fade: 'in' | 'steady' | 'out';
  currentTime?: number;
  paused?: boolean;
}

interface WantedBed {
  clipId: string;
  fadeIn: number;
  fadeOut: number;
}

interface WantedTrack {
  clipId: string;
  startsAt: number;
  /** 0 to start at full level, or the seconds it fades in over. */
  rise: number;
  fadeOut: number;
}

/** The pre-login screens' soundscape: the registry's title, with no bed. */
export const TITLE = Symbol('title');
/** The soundscape the place layer plays: the title, or the place the player stands in by its id. */
export type Soundscape = typeof TITLE | string;

/** What a soundscape plays: a place's bed and track, or the title's track and no bed. */
interface SoundscapeSounds {
  ambience: DayAndNight | undefined;
  music: DayAndNight;
}

interface Wanted {
  soundscape: Soundscape;
  day: boolean;
  bed: WantedBed | undefined;
  track: WantedTrack;
}

/** A voice no longer wanted: since when, how long it fades out, and when its fade ends once it has begun. */
interface Retirement {
  since: number;
  seconds: number;
  fadeEndsAt: number | undefined;
}

interface PlaceVoice {
  clipId: string;
  fader: Fader;
  level: number;
  /** When, on the audio clock, the fader's rise ends. */
  risenAt: number;
  retirement: Retirement | undefined;
}

interface Bed extends PlaceVoice {
  source: AudioBufferSourceNode;
}

type TrackState = 'pending' | 'settled' | 'risen' | 'blocked' | 'paused' | 'failed';

/**
 * How a track's failure, an element's `error` or a refusal of its `play()`, is met. `NotAllowedError`
 * is blocked until the next press. `MEDIA_ERR_DECODE` is permanent, the one failure no later try gets
 * past. Every other failure is tried again `RETRY_AFTER_MS` later, an unknown one included.
 * `MEDIA_ERR_SRC_NOT_SUPPORTED` is retried too: the HTML spec reports a read that fails before any
 * data with it, and since the rendition was chosen by `canPlayType`, it is far likelier a failed read
 * than a file the browser cannot play. An `AbortError` that
 * reaches here is one the page did not cause, since every pause, play, and disposal supersedes the
 * `play()` it aborts first.
 */
function trackFailure(error: unknown): 'blocked' | 'permanent' | 'retry' {
  if (error instanceof DOMException) return error.name === 'NotAllowedError' ? 'blocked' : 'retry';
  return (error as { code?: unknown } | null)?.code === MEDIA_ERR_DECODE ? 'permanent' : 'retry';
}

interface Track extends PlaceVoice {
  element: HTMLAudioElement;
  source: MediaElementAudioSourceNode;
  state: TrackState;
  /** Counts `play()` calls and pauses, so an answer to a superseded `play()` is ignored. */
  attempt: number;
}

export class PlaceSound {
  private readonly engine: SoundEngine;
  private readonly registry: SoundRegistry;
  private readonly createElement: () => HTMLAudioElement;
  private readonly random: () => number;
  private readonly bedClipIds: string[];
  private wanted: Wanted | undefined;
  private readonly beds = new Map<string, Bed>();
  private tracks: Track[] = [];
  /** Until when, on the page's clock in seconds, each clip whose track played to its end rests. */
  private readonly rests = new Map<string, number>();
  /** When each clip whose track failed may be tried again, on the page's clock in ms from the failure. */
  private readonly failures: FailureLedger;

  constructor(
    engine: SoundEngine,
    registry: SoundRegistry,
    options: { createElement?: () => HTMLAudioElement; now?: () => number; random?: () => number } = {},
  ) {
    this.engine = engine;
    this.registry = registry;
    this.createElement = options.createElement ?? (() => new Audio());
    this.random = options.random ?? Math.random;
    this.failures = new FailureLedger(options.now ?? (() => performance.now()));
    this.bedClipIds = [...new Set(Object.values(registry.places).flatMap((place) => [place.ambience.day, place.ambience.night]))];
    engine.onUnlock(() => this.retryBlocked());
  }

  /**
   * Each frame: the soundscape the player hears, or `undefined` for none, whether the sun is up, and
   * the page's clock in seconds. A current track that has ended is let go before the frame's want
   * changes, so a track that ends in the frame a crossing or an hour change comes still rests its clip.
   */
  update(soundscape: Soundscape | undefined, day: boolean, now: number): void {
    const graph = this.engine.graph;
    const clips = this.engine.clips;
    if (graph === undefined || clips === undefined) return;
    const ended = this.tracks.find((track) => this.isCurrent(track) && track.element.ended);
    if (ended !== undefined) this.finish(ended, now);
    this.want(soundscape, day, now);
    const audible = this.engine.placeAudible();
    this.updateBeds(graph, clips, audible, now);
    this.updateTracks(graph, clips, audible, now);
    for (const clipId of this.bedClipIds) {
      if (clipId !== this.wanted?.bed?.clipId && !this.beds.has(clipId)) clips.release(clipId);
    }
  }

  /** Pauses every track, current and retiring, once a hidden tab's sound has faded out. The next frame back plays what it still wants. */
  pause(): void {
    for (const track of this.tracks) {
      if (track.state !== 'blocked' && track.state !== 'failed') this.pauseTrack(track);
    }
  }

  /** Stops every voice and lets every clip's rest go, so the next arrival, or the title, starts afresh. */
  stop(): void {
    this.wanted = undefined;
    this.rests.clear();
    for (const bed of this.beds.values()) this.disposeBed(bed);
    for (const track of this.tracks) disposeTrack(track);
    this.tracks = [];
  }

  debugState(): PlaceVoiceState[] {
    const at = this.engine.graph?.context.currentTime ?? 0;
    return [
      ...[...this.beds.values()].map((bed) => voiceState(bed, at)),
      ...this.tracks.map((track) => ({ ...voiceState(track, at), currentTime: track.element.currentTime, paused: track.element.paused })),
    ];
  }

  private want(soundscape: Soundscape | undefined, day: boolean, now: number): void {
    const sounds = soundscape === undefined ? undefined : this.soundsOf(soundscape);
    if (soundscape === undefined || sounds === undefined) {
      this.wanted = undefined;
      return;
    }
    const wanted = this.wanted;
    if (wanted === undefined || wanted.soundscape !== soundscape) {
      const bed = bedOf(sounds, day);
      const track = ofTime(sounds.music, day);
      const delay = soundscape === TITLE ? 0 : MUSIC_DELAY_SECONDS;
      this.wanted = {
        soundscape,
        day,
        bed:
          bed === undefined
            ? undefined
            : { clipId: bed, fadeIn: wanted?.bed === undefined ? ARRIVAL_FADE_SECONDS : CROSSING_FADE_SECONDS, fadeOut: CROSSING_FADE_SECONDS },
        track:
          wanted?.track.clipId === track
            ? wanted.track
            : { clipId: track, startsAt: this.restedAt(track, now + delay), rise: 0, fadeOut: CROSSING_FADE_SECONDS },
      };
      return;
    }
    if (wanted.day === day) return;
    wanted.day = day;
    const bed = bedOf(sounds, day);
    if (bed !== undefined && bed !== wanted.bed?.clipId) wanted.bed = { clipId: bed, fadeIn: DAYLIGHT_FADE_SECONDS, fadeOut: DAYLIGHT_FADE_SECONDS };
    const track = ofTime(sounds.music, day);
    if (track === wanted.track.clipId) return;
    // Before the deadline nothing plays yet, so the new hour's track keeps it, a rest the old clip waits out included.
    // Either way the track also waits out its own clip's rest.
    const startsAt = this.restedAt(track, wanted.track.startsAt);
    wanted.track =
      now < wanted.track.startsAt
        ? { ...wanted.track, clipId: track, startsAt }
        : { ...wanted.track, clipId: track, startsAt, rise: DAYLIGHT_FADE_SECONDS, fadeOut: DAYLIGHT_FADE_SECONDS };
  }

  private soundsOf(soundscape: Soundscape): SoundscapeSounds | undefined {
    if (soundscape !== TITLE) return this.registry.places[soundscape];
    const title = this.registry.title;
    return title === undefined ? undefined : { ambience: undefined, music: { day: title, night: title } };
  }

  /** `at`, or later while the clip rests. */
  private restedAt(clipId: string, at: number): number {
    return Math.max(at, this.rests.get(clipId) ?? at);
  }

  /**
   * Rests the clip of the current track, which played to its end, and lets the track go. A place's
   * clip rests a random while, and the title until the place layer stops, so it plays once a
   * login visit. The wanted track waits out the rest, and plays whole once it is over.
   */
  private finish(track: Track, now: number): void {
    const wanted = this.wanted!;
    const rest = wanted.soundscape === TITLE ? Infinity : now + REST_SECONDS.least + this.random() * (REST_SECONDS.most - REST_SECONDS.least);
    this.rests.set(track.clipId, rest);
    wanted.track = { ...wanted.track, startsAt: rest, rise: 0 };
    disposeTrack(track);
    this.tracks = this.tracks.filter((other) => other !== track);
  }

  private updateBeds(graph: SoundGraph, clips: HttpSoundClips, audible: boolean, now: number): void {
    const at = graph.context.currentTime;
    const wanted = this.wanted?.bed;
    if (wanted !== undefined) {
      const bed = this.beds.get(wanted.clipId);
      if (bed === undefined) {
        const buffer = clips.buffer(wanted.clipId);
        const clip = clips.clip(wanted.clipId);
        if (audible && buffer !== undefined && clip !== undefined) {
          const source = graph.context.createBufferSource();
          source.buffer = buffer;
          source.loop = true;
          if (clip.loop !== undefined) {
            source.loopStart = clip.loop.start / MANIFEST_FRAME_RATE;
            source.loopEnd = clip.loop.end / MANIFEST_FRAME_RATE;
          }
          const fader = new Fader(graph.context.createGain(), 0, at);
          const level = dbGain(clip.gain);
          fader.rampTo(level, at, wanted.fadeIn);
          source.connect(fader.node).connect(graph.ambience);
          source.start(at);
          this.beds.set(wanted.clipId, { clipId: wanted.clipId, fader, level, risenAt: at + wanted.fadeIn, retirement: undefined, source });
        }
      } else if (bed.retirement !== undefined) {
        bed.fader.rampTo(bed.level, at, wanted.fadeIn);
        bed.risenAt = at + wanted.fadeIn;
        bed.retirement = undefined;
      }
    }
    const replaced = wanted === undefined || this.beds.has(wanted.clipId);
    for (const bed of this.beds.values()) {
      if (bed.clipId === wanted?.clipId) continue;
      if (retire(bed, wanted?.fadeOut ?? CROSSING_FADE_SECONDS, replaced, now, at)) this.disposeBed(bed);
    }
  }

  private updateTracks(graph: SoundGraph, clips: HttpSoundClips, audible: boolean, now: number): void {
    const at = graph.context.currentTime;
    const wanted = this.wanted?.track;
    const due = wanted !== undefined && now >= wanted.startsAt && this.failures.mayTry(wanted.clipId) ? wanted : undefined;
    let current = due === undefined ? undefined : this.tracks.find((track) => this.isCurrent(track));
    if (due !== undefined && current === undefined && audible) {
      const clip = clips.clip(due.clipId);
      if (clip !== undefined) {
        current = this.startTrack(graph, due, clip.url, dbGain(clip.gain), clip.loop !== undefined);
        this.tracks.push(current);
      }
    }
    if (due !== undefined && current !== undefined) this.followCurrent(current, due, audible, at);
    const replaced = due === undefined || current?.state === 'risen';
    this.tracks = this.tracks.filter((track) => {
      const lives = track === current ? track.state !== 'failed' : this.followRetiring(track, wanted?.fadeOut, replaced, now, at);
      if (!lives) disposeTrack(track);
      return lives;
    });
  }

  /** The current track rises the frame after its `play()` settles, and plays again after a pause. */
  private followCurrent(track: Track, wanted: WantedTrack, audible: boolean, at: number): void {
    if (track.state === 'paused' && audible) {
      this.playTrack(track, at);
    } else if (track.state === 'settled' && !audible) {
      this.pauseTrack(track);
    } else if (track.state === 'settled') {
      track.fader.rampTo(track.level, at, wanted.rise);
      track.risenAt = at + wanted.rise;
      track.state = 'risen';
    }
  }

  /** Whether a track no longer wanted lives on: one not sounding now goes at once, and one sounding fades out. */
  private followRetiring(track: Track, fadeOut: number | undefined, replaced: boolean, now: number, at: number): boolean {
    if (track.state !== 'risen') return false;
    return !retire(track, fadeOut ?? CROSSING_FADE_SECONDS, replaced, now, at);
  }

  private isCurrent(track: Track): boolean {
    return track.retirement === undefined && track.clipId === this.wanted?.track.clipId;
  }

  private startTrack(graph: SoundGraph, wanted: WantedTrack, url: string, level: number, loops: boolean): Track {
    const element = this.createElement();
    element.loop = loops;
    element.preload = 'auto';
    element.src = url;
    const source = graph.context.createMediaElementSource(element);
    const at = graph.context.currentTime;
    const fader = new Fader(graph.context.createGain(), 0, at);
    source.connect(fader.node).connect(graph.music);
    const track: Track = {
      clipId: wanted.clipId,
      fader,
      level,
      risenAt: Infinity,
      retirement: undefined,
      element,
      source,
      state: 'pending',
      attempt: 0,
    };
    element.addEventListener('error', () => this.failTrack(track, element.error));
    this.playTrack(track, at);
    return track;
  }

  /** Plays the track with its fader shut until a frame after `play()` settles finds it still wanted. */
  private playTrack(track: Track, at: number): void {
    track.attempt += 1;
    const attempt = track.attempt;
    track.state = 'pending';
    track.risenAt = Infinity;
    track.fader.set(0, at);
    track.element.play().then(
      () => {
        if (track.attempt === attempt) track.state = 'settled';
      },
      (error: unknown) => {
        if (track.attempt === attempt) this.failTrack(track, error);
      },
    );
  }

  private pauseTrack(track: Track): void {
    track.attempt += 1;
    track.state = 'paused';
    track.element.pause();
  }

  /**
   * Meets a track's failure as `trackFailure` says. A failed track is let go, and only the current
   * one's clip waits to be tried again, so a retiring element's failure never silences its clip's
   * replacement.
   */
  private failTrack(track: Track, error: unknown): void {
    if (track.state === 'failed') return;
    const failure = trackFailure(error);
    if (failure === 'blocked') {
      track.state = 'blocked';
      return;
    }
    track.attempt += 1;
    track.state = 'failed';
    if (this.isCurrent(track)) this.failures.fail(track.clipId, failure === 'retry', error);
  }

  /** Within a press: plays again each track the browser refused before one, and lets go of those no longer wanted. */
  private retryBlocked(): void {
    const graph = this.engine.graph;
    if (graph === undefined) return;
    this.tracks = this.tracks.filter((track) => {
      if (track.state !== 'blocked') return true;
      if (this.isCurrent(track)) {
        this.playTrack(track, graph.context.currentTime);
        return true;
      }
      disposeTrack(track);
      return false;
    });
  }

  private disposeBed(bed: Bed): void {
    bed.source.stop(this.engine.graph?.context.currentTime);
    bed.source.disconnect();
    bed.fader.node.disconnect();
    this.beds.delete(bed.clipId);
    this.engine.clips?.release(bed.clipId);
  }
}

function ofTime(clips: DayAndNight, day: boolean): string {
  return day ? clips.day : clips.night;
}

function bedOf(sounds: SoundscapeSounds, day: boolean): string | undefined {
  return sounds.ambience === undefined ? undefined : ofTime(sounds.ambience, day);
}

/**
 * Marks a voice no longer wanted and fades it out once its replacement sounds, at once without one,
 * or after a wait for one that does not start. Answers whether the fade has ended.
 */
function retire(voice: PlaceVoice, seconds: number, replaced: boolean, now: number, at: number): boolean {
  voice.retirement ??= { since: now, seconds, fadeEndsAt: undefined };
  const retirement = voice.retirement;
  if (retirement.fadeEndsAt === undefined && (replaced || now >= retirement.since + REPLACEMENT_WAIT_SECONDS)) {
    voice.fader.rampTo(0, at, retirement.seconds);
    retirement.fadeEndsAt = at + retirement.seconds;
  }
  return retirement.fadeEndsAt !== undefined && at >= retirement.fadeEndsAt;
}

function disposeTrack(track: Track): void {
  track.attempt += 1;
  track.element.pause();
  track.element.removeAttribute('src');
  track.element.load();
  track.source.disconnect();
  track.fader.node.disconnect();
}

function voiceState(voice: PlaceVoice, at: number): PlaceVoiceState {
  return { clipId: voice.clipId, gain: voice.fader.levelAt(at), fade: voice.retirement !== undefined ? 'out' : at < voice.risenAt ? 'in' : 'steady' };
}
