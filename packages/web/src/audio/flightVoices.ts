/**
 * The wings of the nightmares that fly: one loop for each living flier drawn near the player, at its
 * body as drawn, louder the nearer it is, so a crowd adds up to a swarm by itself. A flier with a
 * travel loop crossfades to it while it moves over the ground and back once it holds still.
 */
import { clamp } from '@somnio/core';
import type { Flight, MonsterKindId, Point } from '@somnio/core';
import { Fader } from './fader';
import type { Listener } from './hearing';
import { MANIFEST_FRAME_RATE } from './soundClips';
import type { HttpSoundClips, SoundClip } from './soundClips';
import { dbGain } from './soundSettings';

const FULL_METERS = 2;
const SILENT_METERS = 12;
const PAN_SPAN_METERS = 3;
const PAN_LIMIT = 0.85;
/** The time constant the level and the pan ease toward where the flier is drawn with. */
const FOLLOW_SECONDS = 0.04;
const MOST_VOICES = 8;
/** How fast a voice fades in as it starts, and out as it ends but by a fall. */
const FLIGHT_FADE_SECONDS = 0.2;
/** How far from 1 a voice's playback rate may lie, held for its life. */
const RATE_SPREAD = 0.02;
/** Travel above this smoothed ground speed, in m/s, and hover again below the other, which keeps a flier easing to a stop from flickering. */
const TRAVEL_SPEED = 0.5;
const HOVER_SPEED = 0.3;
const TRAVEL_FADE_SECONDS = 0.15;
const SPEED_SMOOTHING_SECONDS = 0.1;
/** A step longer than these in time or ground is a jump, such as a respawn, rather than a speed. */
const JUMP_SECONDS = 0.25;
const JUMP_METERS = 1;
/** A crowd's wings are held to the power of this many close voices. */
const CROWD_VOICES = 3;
/** An attack's dive bends the loop up by this much over the seconds before its strike, and back after it. */
const DIVE_RATE = 1.12;
const DIVE_LEAD_SECONDS = 0.29;
const DIVE_BACK_SECONDS = 0.065;

/** A nightmare drawn standing this frame. */
export interface Sighting {
  entityId: string;
  monsterKind: MonsterKindId;
}

interface Loop {
  buffer: AudioBuffer;
  clip: SoundClip & { loop: { start: number; end: number } };
}

/**
 * The fliers' voices. The scene says each frame which nightmares stand drawn (`sight`), and each
 * frame `update` keeps a voice for each of the nearest `MOST_VOICES` fliers within hearing, and
 * starts one only once its loops are decoded and while an effect may start. A voice no longer kept fades out, and a fall
 * runs its wings down by its kind's `stop` into the fall clip. These voices are this layer's alone:
 * it stops them on those, and `silence` stops them all, which the engine calls on a hide, as the
 * session ends, and at a door.
 */
export class FlightVoices {
  private readonly context: BaseAudioContext;
  private readonly bus: AudioNode;
  private readonly clips: Pick<HttpSoundClips, 'buffer' | 'clip'>;
  private readonly flights: Partial<Record<MonsterKindId, Flight>>;
  private readonly random: () => number;
  private sightings: readonly Sighting[] = [];
  private readonly living = new Map<string, FlightVoice>();
  private readonly ending = new Set<FlightVoice>();

  constructor(
    context: BaseAudioContext,
    bus: AudioNode,
    clips: Pick<HttpSoundClips, 'buffer' | 'clip'>,
    flights: Partial<Record<MonsterKindId, Flight>>,
    random: () => number,
  ) {
    this.context = context;
    this.bus = bus;
    this.clips = clips;
    this.flights = flights;
    this.random = random;
  }

  /** The entities a voice sounds for, as the debug read reports them. */
  get voiced(): string[] {
    return [...this.living.keys()];
  }

  sight(sightings: readonly Sighting[]): void {
    this.sightings = sightings;
  }

  update(listener: Listener, locate: (entityId: string) => Point | undefined, audible: boolean): void {
    const now = this.context.currentTime;
    const near = this.sightings
      .flatMap((sighting) => {
        const flight = this.flights[sighting.monsterKind];
        const at = flight === undefined ? undefined : locate(sighting.entityId);
        if (flight === undefined || at === undefined) return [];
        const distance = Math.hypot(at.x - listener.position.x, at.z - listener.position.z);
        return distance < SILENT_METERS ? [{ entityId: sighting.entityId, flight, distance }] : [];
      })
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MOST_VOICES);
    const kept = new Set(near.map(({ entityId }) => entityId));
    for (const [entityId, voice] of this.living) {
      if (kept.has(entityId)) continue;
      voice.stop(now, FLIGHT_FADE_SECONDS);
      this.end(entityId, voice);
    }
    if (audible) for (const { entityId, flight } of near) if (!this.living.has(entityId)) this.start(entityId, flight, now);
    const voices = [...this.living.values(), ...this.ending];
    let power = 0;
    for (const voice of voices) {
      if (now >= voice.endAt) {
        this.ending.delete(voice);
        continue;
      }
      voice.follow(listener, locate(voice.entityId), now);
      power += (voice.amplitude * voice.envelope(now)) ** 2;
    }
    const scale = Math.sqrt(CROWD_VOICES / Math.max(CROWD_VOICES, power));
    for (const voice of voices) voice.level(scale, now);
  }

  /** The flier's fall starts `landsIn` from now and lasts `fallSeconds`: its wings run down from its start until its kind's `stop` into it. */
  fall(entityId: string, landsIn: number, fallSeconds: number): void {
    const voice = this.living.get(entityId);
    if (voice === undefined) return;
    const now = this.context.currentTime;
    const from = now + landsIn;
    voice.runDown(from, from + Math.max(voice.flight.stop * fallSeconds, FLIGHT_FADE_SECONDS), now);
    this.end(entityId, voice);
  }

  /** The flier's attack strikes `landsIn` from now, and its dive bends its wings. */
  dive(entityId: string, landsIn: number): void {
    const now = this.context.currentTime;
    this.living.get(entityId)?.dive(now + landsIn, now);
  }

  silence(): void {
    const now = this.context.currentTime;
    for (const voice of [...this.living.values(), ...this.ending]) voice.stop(now, FLIGHT_FADE_SECONDS);
    this.living.clear();
    this.ending.clear();
  }

  private start(entityId: string, flight: Flight, now: number): void {
    const hover = this.loop(flight.hover);
    const travel = flight.travel === undefined ? undefined : this.loop(flight.travel);
    if (hover === undefined || (flight.travel !== undefined && travel === undefined)) return;
    const rate = 1 + (this.random() * 2 - 1) * RATE_SPREAD;
    const loops = travel === undefined ? [hover] : [hover, travel];
    this.living.set(entityId, new FlightVoice(this.context, this.bus, entityId, flight, loops, rate, this.random(), now));
  }

  /** The loop decoded, or `undefined` while it decodes, which asking starts. */
  private loop(clipId: string): Loop | undefined {
    const buffer = this.clips.buffer(clipId);
    const clip = this.clips.clip(clipId);
    if (buffer === undefined || clip?.loop === undefined) return undefined;
    return { buffer, clip: { ...clip, loop: clip.loop } };
  }

  private end(entityId: string, voice: FlightVoice): void {
    this.living.delete(entityId);
    this.ending.add(voice);
  }
}

/** One flier's wings: its loops in step, each through its own mix, then its fade, its level by distance, and its pan. */
class FlightVoice {
  readonly entityId: string;
  readonly flight: Flight;
  amplitude = 0;
  endAt = Infinity;
  private readonly sources: AudioBufferSourceNode[];
  private readonly mixes: { fader: Fader; level: number }[];
  private readonly fade: Fader;
  private readonly distance: GainNode;
  private readonly panner: StereoPannerNode;
  private readonly rate: number;
  private lastPosition: Point | undefined;
  private last: { at: Point; time: number } | undefined;
  private speed = 0;
  private travelling = false;

  constructor(context: BaseAudioContext, bus: AudioNode, entityId: string, flight: Flight, loops: Loop[], rate: number, phase: number, now: number) {
    this.entityId = entityId;
    this.flight = flight;
    this.rate = rate;
    this.panner = context.createStereoPanner();
    this.distance = context.createGain();
    this.distance.gain.value = 0;
    this.fade = new Fader(context.createGain(), 0, now);
    this.fade.node.connect(this.distance).connect(this.panner).connect(bus);
    this.fade.rampTo(1, now, FLIGHT_FADE_SECONDS);
    this.mixes = loops.map((loop, index) => {
      const level = dbGain(loop.clip.gain);
      const fader = new Fader(context.createGain(), index === 0 ? level : 0, now);
      fader.node.connect(this.fade.node);
      return { fader, level };
    });
    this.sources = loops.map((loop, index) => {
      const source = context.createBufferSource();
      source.buffer = loop.buffer;
      source.loop = true;
      source.loopStart = loop.clip.loop.start / MANIFEST_FRAME_RATE;
      source.loopEnd = loop.clip.loop.end / MANIFEST_FRAME_RATE;
      source.playbackRate.value = rate;
      source.connect(this.mixes[index]!.fader.node);
      source.start(now, source.loopStart + phase * (source.loopEnd - source.loopStart));
      return source;
    });
    this.sources[0]!.onended = () => this.panner.disconnect();
  }

  /** The level of its fade at context time `time`, from 0 to 1. */
  envelope(time: number): number {
    return this.fade.levelAt(time);
  }

  /** Follows the flier where it is drawn, or where it was last drawn once it is gone. */
  follow(listener: Listener, at: Point | undefined, now: number): void {
    const where = at ?? this.lastPosition;
    if (where === undefined) return;
    this.lastPosition = where;
    const dx = where.x - listener.position.x;
    const dz = where.z - listener.position.z;
    this.amplitude = clamp((SILENT_METERS - Math.hypot(dx, dz)) / (SILENT_METERS - FULL_METERS), 0, 1);
    const side = (dx * listener.right.x + dz * listener.right.z) / PAN_SPAN_METERS;
    this.panner.pan.setTargetAtTime(clamp(side, -PAN_LIMIT, PAN_LIMIT), now, FOLLOW_SECONDS);
    if (this.mixes.length > 1) this.travelBySpeed(where, now);
  }

  /** Eases its level toward its amplitude, `scale` of it in a crowd. */
  level(scale: number, now: number): void {
    this.distance.gain.setTargetAtTime(this.amplitude * scale, now, FOLLOW_SECONDS);
  }

  /** Fades it out to end `seconds` from now, or at the end it already has where that comes sooner. */
  stop(now: number, seconds: number): void {
    const end = now + seconds;
    if (end >= this.endAt) return;
    this.fade.rampTo(0, now, seconds);
    this.end(end);
  }

  /** Holds it until `from`, then fades it out to end at `until`. */
  runDown(from: number, until: number, now: number): void {
    this.fade.cutAt(until, now, until - from);
    this.end(until);
  }

  dive(strikeAt: number, now: number): void {
    for (const source of this.sources) {
      source.playbackRate.setValueAtTime(this.rate, Math.max(now, strikeAt - DIVE_LEAD_SECONDS));
      source.playbackRate.linearRampToValueAtTime(this.rate * DIVE_RATE, strikeAt);
      source.playbackRate.linearRampToValueAtTime(this.rate, strikeAt + DIVE_BACK_SECONDS);
    }
  }

  private end(at: number): void {
    this.endAt = at;
    for (const source of this.sources) source.stop(at);
  }

  /**
   * Crossfades between its hover and travel loops by its ground speed as drawn, smoothed. A second
   * sample at the same audio time keeps the first, so the next step is measured over the time that
   * passed rather than read as a step made in none.
   */
  private travelBySpeed(at: Point, now: number): void {
    const last = this.last;
    if (last !== undefined && now <= last.time) return;
    if (last !== undefined) {
      const seconds = now - last.time;
      const meters = Math.hypot(at.x - last.at.x, at.z - last.at.z);
      if (seconds < JUMP_SECONDS && meters < JUMP_METERS) this.speed += (meters / seconds - this.speed) * Math.min(1, seconds / SPEED_SMOOTHING_SECONDS);
    }
    this.last = { at, time: now };
    const travelling = this.travelling ? this.speed > HOVER_SPEED : this.speed > TRAVEL_SPEED;
    if (travelling === this.travelling) return;
    this.travelling = travelling;
    this.mixes.forEach(({ fader, level }, index) => fader.rampTo(index === (travelling ? 1 : 0) ? level : 0, now, TRAVEL_FADE_SECONDS));
  }
}
