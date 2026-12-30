/**
 * The sound engine: the buses every sound plays through, the gate that says when one may start, and
 * the effects it schedules on the audio clock.
 *
 * master (the saved mix and Mute) → visibility (1, or 0 while the tab is hidden) → destination, with the
 * effects, ambience, and music buses feeding master. A sound starts only while the tab is visible and the
 * context running, and an effect, but for a button's (`BUTTON_CUES`), only while the engine is live as well,
 * each read on every call. A sound asked for otherwise is dropped, never queued, and nothing that completes
 * later (a decode, a resume) starts one.
 */
import type { CueId, Point, SoundRegistry } from '@somnio/core';
import { DragVoices } from './dragVoices';
import { Fader } from './fader';
import { FlightVoices } from './flightVoices';
import { CENTERED, hearing } from './hearing';
import type { Listener } from './hearing';
import { HttpSoundClips, MANIFEST_FRAME_RATE } from './soundClips';
import { dbGain, levelGain } from './soundSettings';
import type { SoundSettings } from './soundSettings';
import { pickTake, variation } from './variation';

const AMBIENCE_BUS_DB = -6;
const MUSIC_BUS_DB = -12;
/** How fast a cast or an effect fades out when it is stopped or cut. */
const CAST_FADE = 0.08;
/** How fast a take played from past its first frame fades in, so its cut does not click. */
const CUT_FADE_IN = 0.001;
/** How long a hidden tab's sound takes to fade out, and a returning one's to fade back. */
export const VISIBILITY_FADE_SECONDS = 0.3;
/** A short ramp, so a slider's move changes the level at once without a click. */
const SETTINGS_RAMP_SECONDS = 0.05;
/**
 * A button going down and coming up. The player pushes buttons before login as well, so these need no
 * live engine, and the end of a session a button brings about never cuts them off.
 */
export const BUTTON_CUES = ['ui-press', 'ui-release'] as const satisfies readonly CueId[];
/** How many scheduled cues the debug read keeps. */
const SCHEDULED_KEPT = 32;

type VoiceStatus = 'skipped' | 'scheduled' | 'playing' | 'ended' | 'stopped';
const MIX_BUSES = ['master', 'effects', 'ambience', 'music'] as const;
type Bus = (typeof MIX_BUSES)[number] | 'visibility';

/** A sound asked for, in seconds from now, so no caller reads the audio clock. */
export interface VoiceHandle {
  readonly status: VoiceStatus;
  /** Cancels a voice not started yet, fades out one playing, never past the end it already has, and does nothing once it has ended. */
  stop(fadeSeconds?: number): void;
  /** Holds the level, then fades out so the voice ends `seconds` from now. */
  cutIn(seconds: number): void;
}

export interface SoundRequest {
  /** Seconds from now to the moment the sound belongs to: where its impact lands, or where it starts with `fromStart`. */
  landsIn?: number;
  /** Starts the clip at the moment rather than landing its impact there. */
  fromStart?: boolean;
  /**
   * The entity it sounds at, faded by distance and panned, and silent until it is located. With neither this
   * nor `at`, it plays centered at full level.
   */
  subject?: string;
  /** Where it sounds instead, for one at no entity's body. */
  at?: Point;
  /** dB off the take's level. */
  gainDb?: number;
}

export interface SoundGraph {
  context: AudioContext;
  master: GainNode;
  visibility: GainNode;
  effects: GainNode;
  ambience: GainNode;
  music: GainNode;
}

/** A cue the engine scheduled, in context seconds, as the debug read reports it. */
export interface ScheduledCue {
  cueId: CueId;
  clipId: string;
  startAt: number;
  landsAt: number;
  rate: number;
  gainDb: number;
  pan: number;
}

/** What the engine's debug read reports. */
export interface SoundEngineState {
  live: boolean;
  hidden: boolean;
  running: boolean;
  gains: Record<Bus, number> | undefined;
  scheduled: ScheduledCue[];
  /** The entities a flight voice sounds for. */
  flights: string[];
}

export interface SoundEngineOptions {
  registry: SoundRegistry;
  settings: SoundSettings;
  /** The context, or `undefined` where Web Audio is unavailable, which leaves the engine silent. */
  createContext: () => AudioContext | undefined;
  random?: () => number;
  /** The page clock in milliseconds, which times a failed read of the pack until it is tried again. */
  now?: () => number;
}

const SKIPPED: VoiceHandle = {
  status: 'skipped',
  stop: () => undefined,
  cutIn: () => undefined,
};

const UNHEARD = { gain: 0, pan: 0 };

export class SoundEngine {
  readonly graph: SoundGraph | undefined;
  readonly clips: HttpSoundClips | undefined;
  /** The fliers' wings, which play through the effects bus under the effects' gates. */
  readonly flights: FlightVoices | undefined;
  /** The scrapes of the fallen dragged, which play through the effects bus under the effects' gates. */
  readonly drags: DragVoices | undefined;
  private readonly buses: Record<Bus, Fader> | undefined;
  private readonly registry: SoundRegistry;
  private readonly random: () => number;
  private live = false;
  private visible = true;
  private readonly voices = new Set<Voice>();
  private readonly lastClips = new Map<CueId, string>();
  private readonly scheduled: ScheduledCue[] = [];
  private readonly unlockListeners: (() => void)[] = [];
  private listener: Listener | undefined;
  private locate: (subject: string) => Point | undefined = () => undefined;

  constructor(options: SoundEngineOptions) {
    this.registry = options.registry;
    this.random = options.random ?? Math.random;
    const context = options.createContext();
    if (context === undefined) {
      console.warn('Web Audio is unavailable; the game plays silent');
      return;
    }
    const graph = busGraph(context);
    this.graph = graph;
    this.clips = new HttpSoundClips(options.registry, context, options.now ?? (() => performance.now()));
    this.flights = new FlightVoices(context, graph.effects, this.clips, options.registry.flights, this.random);
    this.drags = new DragVoices(context, graph.effects, this.clips, options.registry.cues, this.random, (cue) => this.keepScheduled(cue));
    const levels = busLevels(options.settings);
    const now = context.currentTime;
    this.buses = {
      master: new Fader(graph.master, levels.master, now),
      visibility: new Fader(graph.visibility, 1, now),
      effects: new Fader(graph.effects, levels.effects, now),
      ambience: new Fader(graph.ambience, levels.ambience, now),
      music: new Fader(graph.music, levels.music, now),
    };
  }

  /** Whether an effect asked for now may start. */
  audible(): boolean {
    return this.live && this.placeAudible();
  }

  /** Whether a place voice may start now: `audible` without the live gate, so the title sounds over the pre-login screens. */
  placeAudible(): boolean {
    return this.graph !== undefined && this.visible && this.graph.context.state === 'running';
  }

  /** Live from the player's body placed until the session ends; going out of it stops every effect but a button's. */
  setLive(live: boolean): void {
    this.live = live;
    if (!live) this.silenceEffects();
  }

  /** Starts decoding every take of cues that will be asked for, ahead of the rest of the prewarming. */
  prewarm(cues: readonly CueId[]): void {
    for (const cueId of cues) for (const clipId of this.registry.cues[cueId]?.clips ?? []) this.clips?.buffer(clipId);
  }

  /** Hiding stops every effect but a button's and fades the whole mix out; showing fades it back and resumes the context. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    if (this.graph === undefined || this.buses === undefined) return;
    const context = this.graph.context;
    this.buses.visibility.rampTo(visible ? 1 : 0, context.currentTime, VISIBILITY_FADE_SECONDS);
    if (!visible) this.silenceEffects();
    else if (context.state === 'suspended') void context.resume();
  }

  setSettings(settings: SoundSettings): void {
    if (this.graph === undefined || this.buses === undefined) return;
    const now = this.graph.context.currentTime;
    const levels = busLevels(settings);
    for (const bus of MIX_BUSES) this.buses[bus].rampTo(levels[bus], now, SETTINGS_RAMP_SECONDS);
  }

  /** Called synchronously inside a press: resumes a suspended context, then lets whatever waits on a press retry. */
  unlock(): void {
    const context = this.graph?.context;
    if (context === undefined) return;
    if (context.state === 'suspended') void context.resume();
    for (const listener of this.unlockListeners) listener();
  }

  /** Adds what `unlock` retries within a press, such as a media element whose `play()` was refused. */
  onUnlock(listener: () => void): void {
    this.unlockListeners.push(listener);
  }

  /**
   * Plays a cue's take, picked so it never repeats the cue's last when it has another, and varied by the
   * cue's `vary`. The take plays from its manifest `start`, fading in there. Its impact lands `landsIn` from
   * now, and a cue whose impact would fall before now starts now that far into the clip. An interface cue,
   * and one asked `fromStart`, starts at the moment instead. A cue asked for while the engine cannot play is
   * skipped, as is one whose take is not decoded yet, which starts the take's decode. A button's needs no
   * live engine, only a visible tab and a running context.
   */
  play(cueId: CueId, request: SoundRequest = {}): VoiceHandle {
    const cue = this.registry.cues[cueId];
    const ofButton = (BUTTON_CUES as readonly CueId[]).includes(cueId);
    if (this.graph === undefined || this.clips === undefined || cue === undefined || !(ofButton ? this.placeAudible() : this.audible())) return SKIPPED;
    const clipId = pickTake(cue.clips, this.lastClips.get(cueId), this.random);
    const buffer = this.clips.buffer(clipId);
    const clip = this.clips.clip(clipId);
    if (buffer === undefined || clip === undefined) return SKIPPED;
    this.lastClips.set(cueId, clipId);
    const { rate, db } = variation(cue.vary, this.random);
    const gainDb = clip.gain + db + (request.gainDb ?? 0);
    const interfaceCue = cueId.startsWith('ui-');
    const now = this.graph.context.currentTime;
    const landsAt = now + (request.landsIn ?? 0);
    const due = landsAt - (interfaceCue || request.fromStart === true ? 0 : (clip.impact - clip.start) / MANIFEST_FRAME_RATE / rate);
    const startAt = Math.max(due, now);
    const voice = new Voice(this.graph.context, this.graph.effects, buffer, rate, dbGain(gainDb), interfaceCue ? undefined : request.subject, request.at);
    const heard = this.heard(voice);
    voice.hear(heard);
    voice.start(startAt, clip.start / MANIFEST_FRAME_RATE + (startAt - due) * rate, clip.start > 0);
    if (!ofButton) this.voices.add(voice);
    this.keepScheduled({ cueId, clipId, startAt, landsAt, rate, gainDb, pan: heard.pan });
    return voice;
  }

  /**
   * Each frame: where the player hears from and where each subject stands. Every voice at a body, the
   * fliers' wings, and the scrapes of the dragged follow their bodies by it. It also tries the pack's
   * failed reads again once they may be.
   */
  update(listener: Listener, locate: (subject: string) => Point | undefined): void {
    this.listener = listener;
    this.locate = locate;
    this.clips?.keepWarm();
    for (const voice of this.voices) {
      if (voice.status === 'ended' || voice.status === 'stopped') this.voices.delete(voice);
      else voice.hear(this.heard(voice));
    }
    this.flights?.update(listener, locate, this.audible());
    this.drags?.update(listener, locate, this.audible());
  }

  /** Stops every effect voice, scheduled or playing, the fliers' wings and the scrapes of the dragged included. A button's plays out (`BUTTON_CUES`). */
  silenceEffects(fadeSeconds = CAST_FADE): void {
    for (const voice of this.voices) voice.stop(fadeSeconds);
    this.voices.clear();
    this.flights?.silence();
    this.drags?.silence();
  }

  /** Stops every voice that sounds at a body or a point, scheduled or playing, as the player leaves the space they were asked for in. */
  silenceSpace(fadeSeconds = CAST_FADE): void {
    for (const voice of this.voices) {
      if (voice.subject === undefined && voice.lastPosition === undefined) continue;
      voice.stop(fadeSeconds);
      this.voices.delete(voice);
    }
    this.flights?.silence();
    this.drags?.silence();
  }

  /** The debug read: whether the engine can play, the bus levels, the last cues it scheduled, and the fliers a wing loop sounds for. */
  debugState(): SoundEngineState {
    const graph = this.graph;
    const buses = this.buses;
    const now = graph?.context.currentTime ?? 0;
    return {
      live: this.live,
      hidden: !this.visible,
      running: graph?.context.state === 'running',
      gains:
        buses === undefined
          ? undefined
          : {
              master: buses.master.levelAt(now),
              visibility: buses.visibility.levelAt(now),
              effects: buses.effects.levelAt(now),
              ambience: buses.ambience.levelAt(now),
              music: buses.music.levelAt(now),
            },
      scheduled: [...this.scheduled],
      flights: this.flights?.voiced ?? [],
    };
  }

  private keepScheduled(cue: ScheduledCue): void {
    this.scheduled.push(cue);
    if (this.scheduled.length > SCHEDULED_KEPT) this.scheduled.shift();
  }

  /**
   * A voice at no body and no point, or at the player's own body, plays centered at full level. A subject gone from view
   * is heard where it was last located. One never located, or asked for before the listener is known,
   * is silent until it is.
   */
  private heard(voice: Voice): { gain: number; pan: number } {
    const { subject } = voice;
    if (subject === undefined ? voice.lastPosition === undefined : subject === this.listener?.self) return CENTERED;
    if (this.listener === undefined) return UNHEARD;
    const at = (subject === undefined ? undefined : this.locate(subject)) ?? voice.lastPosition;
    if (at === undefined) return UNHEARD;
    voice.lastPosition = at;
    return hearing(this.listener, at);
  }
}

class Voice implements VoiceHandle {
  readonly subject: string | undefined;
  lastPosition: Point | undefined;
  private readonly context: BaseAudioContext;
  private readonly source: AudioBufferSourceNode;
  private readonly fader: Fader;
  private readonly placing: { gain: GainNode; panner: StereoPannerNode } | undefined;
  private readonly output: AudioNode;
  private readonly duration: number;
  private readonly rate: number;
  private startAt = Infinity;
  private endAt = Infinity;
  private stopped = false;

  constructor(context: BaseAudioContext, bus: AudioNode, buffer: AudioBuffer, rate: number, level: number, subject: string | undefined, at: Point | undefined) {
    this.context = context;
    this.subject = subject;
    this.lastPosition = at;
    this.duration = buffer.duration;
    this.rate = rate;
    this.source = context.createBufferSource();
    this.source.buffer = buffer;
    this.source.playbackRate.value = rate;
    this.fader = new Fader(context.createGain(), level, context.currentTime);
    if (subject === undefined && at === undefined) {
      this.output = this.fader.node;
    } else {
      this.placing = { gain: context.createGain(), panner: context.createStereoPanner() };
      this.output = this.fader.node.connect(this.placing.gain).connect(this.placing.panner);
    }
    this.output.connect(bus);
    this.source.onended = () => this.output.disconnect();
  }

  get status(): VoiceStatus {
    if (this.stopped) return 'stopped';
    const now = this.context.currentTime;
    return now < this.startAt ? 'scheduled' : now < this.endAt ? 'playing' : 'ended';
  }

  /** Starts the clip `offset` seconds of the clip in, at context time `startAt`, fading in there where it is `cut`, through a gain of its own that nothing else moves. */
  start(startAt: number, offset: number, cut: boolean): void {
    this.startAt = startAt;
    this.endAt = startAt + (this.duration - offset) / this.rate;
    if (cut) {
      const fadeIn = this.context.createGain();
      fadeIn.gain.setValueAtTime(0, startAt);
      fadeIn.gain.linearRampToValueAtTime(1, startAt + CUT_FADE_IN / this.rate);
      this.source.connect(fadeIn).connect(this.fader.node);
    } else {
      this.source.connect(this.fader.node);
    }
    this.source.start(startAt, offset);
  }

  hear(heard: { gain: number; pan: number }): void {
    if (this.placing === undefined) return;
    this.placing.gain.gain.value = heard.gain;
    this.placing.panner.pan.value = heard.pan;
  }

  stop(fadeSeconds = CAST_FADE): void {
    const status = this.status;
    if (status === 'ended' || status === 'stopped') return;
    this.stopped = true;
    const now = this.context.currentTime;
    if (status === 'scheduled') {
      this.source.stop(now);
      this.output.disconnect();
      return;
    }
    // Never past the end the voice already has: a second `source.stop` replaces the time a `cutIn` set.
    const fade = Math.min(fadeSeconds, this.endAt - now);
    this.fader.rampTo(0, now, fade);
    this.source.stop(now + fade);
  }

  cutIn(seconds: number): void {
    const status = this.status;
    if (status === 'ended' || status === 'stopped') return;
    const now = this.context.currentTime;
    const end = now + Math.max(seconds, 0);
    if (end <= this.startAt) {
      this.stop();
      return;
    }
    this.fader.cutAt(end, now, CAST_FADE);
    this.source.stop(end);
    this.endAt = Math.min(this.endAt, end);
  }
}

function busGraph(context: AudioContext): SoundGraph {
  const gainInto = (destination: AudioNode): GainNode => {
    const node = context.createGain();
    node.connect(destination);
    return node;
  };
  const visibility = gainInto(context.destination);
  const master = gainInto(visibility);
  return { context, master, visibility, effects: gainInto(master), ambience: gainInto(master), music: gainInto(master) };
}

/** The gain `settings` give each bus. The visibility bus is not among them, so a return restores exactly this mix. */
function busLevels(settings: SoundSettings): Record<(typeof MIX_BUSES)[number], number> {
  return {
    master: settings.muted ? 0 : levelGain(settings.master),
    effects: levelGain(settings.effects),
    ambience: levelGain(settings.ambience) * dbGain(AMBIENCE_BUS_DB),
    music: levelGain(settings.music) * dbGain(MUSIC_BUS_DB),
  };
}
