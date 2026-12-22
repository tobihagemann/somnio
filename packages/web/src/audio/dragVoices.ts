/**
 * The fallen dragged over the ground: a scrape at the body for as long as it moves as drawn, made of
 * overlapping takes on the floor under it.
 */
import { distance } from '@somnio/core';
import type { CueId, FootstepSurface, Point, SoundCue } from '@somnio/core';
import { Fader } from './fader';
import { hearingOf } from './hearing';
import type { Listener } from './hearing';
import { MANIFEST_FRAME_RATE } from './soundClips';
import type { HttpSoundClips, SoundClip } from './soundClips';
import type { ScheduledCue } from './soundEngine';
import { dbGain } from './soundSettings';
import { pickTake, variation } from './variation';

/** How far a body is dragged over one floor before its next take. */
const STROKE_METERS = 0.5;
/** How long two takes overlap, at equal power, where the first has as much left. */
const CROSSFADE_SECONDS = 0.32;
const CROSSFADE_STEPS = 8;
/** How far into its recording a take that goes on from another may start. */
const STROKE_OFFSET_SECONDS = 0.08;
/** How fast a scrape falls silent once its body rests or is let go. */
const CUT_SECONDS = 0.01;
/** A body slower than this, in m/s, lies still. */
const MOVING_SPEED = 0.1;
/** How long a body lies still before it rests, so that a report of its next move coming late does not break a pull. */
const REST_SECONDS = 0.12;
/** A step longer than these in time or ground is a jump, such as a correction, rather than a pull. */
const JUMP_SECONDS = 0.25;
const JUMP_METERS = 0.5;

/** A fallen dreamer held on a rope and drawn lying this frame, and the floor under them. */
export interface Drag {
  heldId: string;
  surface: FootstepSurface | undefined;
}

/**
 * The drags' voices. The scene says each frame which bodies lie on a rope (`sight`), and each frame
 * `update` follows them as drawn. A pull is read off the body moving. The scene does not know where a
 * rope bends round a corner, so the distance between the two bodies cannot tell a taut rope from a
 * slack one.
 */
export class DragVoices {
  private readonly context: BaseAudioContext;
  private readonly bus: AudioNode;
  private readonly clips: Pick<HttpSoundClips, 'buffer' | 'clip'>;
  private readonly cues: Partial<Record<CueId, SoundCue>>;
  private readonly random: () => number;
  /** Notes each take for the engine's debug read. */
  private readonly noteScheduled: (cue: ScheduledCue) => void;
  private drags: readonly Drag[] = [];
  private readonly held = new Map<string, HeldBody>();

  constructor(
    context: BaseAudioContext,
    bus: AudioNode,
    clips: Pick<HttpSoundClips, 'buffer' | 'clip'>,
    cues: Partial<Record<CueId, SoundCue>>,
    random: () => number,
    noteScheduled: (cue: ScheduledCue) => void,
  ) {
    this.context = context;
    this.bus = bus;
    this.clips = clips;
    this.cues = cues;
    this.random = random;
    this.noteScheduled = noteScheduled;
  }

  sight(drags: readonly Drag[]): void {
    this.drags = drags;
  }

  update(listener: Listener, locate: (entityId: string) => Point | undefined, audible: boolean): void {
    const now = this.context.currentTime;
    const seen = new Set<string>();
    for (const { heldId, surface } of this.drags) {
      const at = locate(heldId);
      if (at === undefined) continue;
      seen.add(heldId);
      const body = this.held.get(heldId) ?? new HeldBody();
      this.held.set(heldId, body);
      body.follow(at, now);
      const heard = hearingOf(listener, heldId, at);
      if (body.moving && audible && surface !== undefined) this.scrape(body, surface, heard.pan, now);
      if (!body.moving) {
        body.pull?.stop(now);
        body.pull = undefined;
      }
      body.pull?.hear(heard);
    }
    for (const [heldId, body] of this.held) {
      if (seen.has(heldId)) continue;
      body.pull?.stop(now);
      this.held.delete(heldId);
    }
  }

  /** Stops every scrape. The next `update` follows a body still dragged afresh, and scrapes again only while an effect may start. */
  silence(): void {
    const now = this.context.currentTime;
    for (const body of this.held.values()) body.pull?.stop(now);
    this.held.clear();
  }

  private scrape(body: HeldBody, surface: FootstepSurface, pan: number, now: number): void {
    if (body.pull !== undefined && !body.pull.due(surface, body.meters, now)) return;
    const cueId = `action-drag-${surface}` as const;
    const cue = this.cues[cueId];
    if (cue === undefined) return;
    const clipId = pickTake(cue.clips, body.lastTake, this.random);
    const buffer = this.clips.buffer(clipId);
    const clip = this.clips.clip(clipId);
    if (buffer === undefined || clip === undefined) return;
    const { rate, db } = variation(cue.vary, this.random);
    body.pull ??= new Pull(this.context, this.bus, db, now);
    const offset = body.pull.sounding(now) ? this.random() * STROKE_OFFSET_SECONDS : 0;
    body.pull.stroke({ buffer, clip, rate, offset, surface }, now);
    body.lastTake = clipId;
    body.meters = 0;
    this.noteScheduled({ cueId, clipId, startAt: now, landsAt: now, rate, gainDb: clip.gain + body.pull.db, pan });
  }
}

/** A body on a rope: whether it moves, and how far since its last take. */
class HeldBody {
  moving = false;
  meters = 0;
  lastTake: string | undefined;
  pull: Pull | undefined;
  private movedAt = -Infinity;
  private last: { at: Point; time: number } | undefined;

  follow(at: Point, now: number): void {
    const last = this.last;
    // A second frame at one audio time waits for the next, so no step is read as made in no time.
    if (last !== undefined && now <= last.time) return;
    this.last = { at, time: now };
    if (last === undefined) return;
    const seconds = now - last.time;
    const meters = distance(at, last.at);
    if (seconds < JUMP_SECONDS && meters < JUMP_METERS && meters / seconds > MOVING_SPEED) {
      this.meters += meters;
      this.movedAt = now;
    }
    this.moving = now - this.movedAt < REST_SECONDS;
    if (!this.moving) this.meters = 0;
  }
}

interface Take {
  buffer: AudioBuffer;
  clip: SoundClip;
  rate: number;
  /** Seconds past the clip's manifest `start` it plays from. */
  offset: number;
  surface: FootstepSurface;
}

/**
 * One pull's scrape. Each take runs through two fades of its own into the chain the pull's takes
 * share: the pull's level, held until it stops, then the level by distance, then the pan.
 */
class Pull {
  /** dB off its takes' level. */
  readonly db: number;
  private readonly context: BaseAudioContext;
  private readonly level: Fader;
  private readonly distance: GainNode;
  private readonly panner: StereoPannerNode;
  private stopped = false;
  private current: { source: AudioBufferSourceNode; fall: GainNode; endAt: number; surface: FootstepSurface } | undefined;

  constructor(context: BaseAudioContext, bus: AudioNode, db: number, now: number) {
    this.context = context;
    this.db = db;
    this.level = new Fader(context.createGain(), dbGain(db), now);
    this.distance = context.createGain();
    this.panner = context.createStereoPanner();
    this.level.node.connect(this.distance).connect(this.panner).connect(bus);
  }

  sounding(now: number): boolean {
    return this.current !== undefined && now < this.current.endAt;
  }

  /** Whether the next take is due: on another floor, past `STROKE_METERS`, or once the last has no more than the overlap left, as in a slow pull. */
  due(surface: FootstepSurface, meters: number, now: number): boolean {
    const current = this.current;
    return current === undefined || surface !== current.surface || meters > STROKE_METERS || now >= current.endAt - CROSSFADE_SECONDS;
  }

  /** Starts a take now, crossfading from the one before where it still sounds. */
  stroke({ buffer, clip, rate, offset, surface }: Take, now: number): void {
    const before = this.current;
    const overlap = before === undefined ? 0 : Math.min(CROSSFADE_SECONDS, before.endAt - now);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    // A take's rise and its fall ride gains of their own, since a floor crossed within the overlap starts the fall before the rise is done.
    const rise = this.context.createGain();
    const fall = this.context.createGain();
    source.connect(rise).connect(fall).connect(this.level.node);
    const level = dbGain(clip.gain);
    if (before !== undefined && overlap > 0) {
      fadeAtEqualPower(rise.gain, 'in', level, now, overlap);
      fadeAtEqualPower(before.fall.gain, 'out', 1, now, overlap);
      before.source.stop(now + overlap);
    } else {
      rise.gain.setValueAtTime(level, now);
    }
    const from = clip.start / MANIFEST_FRAME_RATE + offset;
    source.onended = () => {
      fall.disconnect();
      if (this.stopped) this.panner.disconnect();
    };
    source.start(now, from);
    this.current = { source, fall, endAt: now + (buffer.duration - from) / rate, surface };
  }

  hear(heard: { gain: number; pan: number }): void {
    this.distance.gain.value = heard.gain;
    this.panner.pan.value = heard.pan;
  }

  stop(now: number): void {
    this.stopped = true;
    this.level.rampTo(0, now, CUT_SECONDS);
    this.current?.source.stop(now + CUT_SECONDS);
  }
}

/** Fades a gain between nothing and `level` along a quarter sine, so that two takes crossing keep their summed power. */
function fadeAtEqualPower(gain: AudioParam, way: 'in' | 'out', level: number, now: number, seconds: number): void {
  const at = (share: number): number => level * Math.sin(((way === 'in' ? share : 1 - share) * Math.PI) / 2);
  gain.setValueAtTime(at(0), now);
  for (let step = 1; step <= CROSSFADE_STEPS; step += 1) gain.linearRampToValueAtTime(at(step / CROSSFADE_STEPS), now + (seconds * step) / CROSSFADE_STEPS);
}
