/**
 * What things of the land sound like as dreamers handle them: the sounds of each change, timed by the
 * movement between its two models, from the dreamer's first move until the last of them is over.
 */
import type { CueId, ModelMovement, MovementSound, Point, SoundRegistry } from '@somnio/core';
import type { VoiceHandle } from '@/audio/soundEngine';

/** How far ahead a sound of a thing handled is booked, so it starts on its moment rather than on a frame. */
const HANDLE_SOUND_AHEAD_SECONDS = 0.1;

/** Where the sounds of what is handled go. */
export interface HandlingSoundSink {
  /** What a thing handled and its change sound like, by the movement between its two models. */
  readonly movements: SoundRegistry['movements'];
  /** Has sounds that are still to come read, so none is dropped as its moment comes. */
  prewarm(cues: readonly CueId[]): void;
  /** A sound of a thing handled, `landsIn` seconds from now: at the hands of the dreamer handling it, or at or off the thing. */
  handled(cue: CueId, from: { subject: string } | { at: Point }, landsIn: number): VoiceHandle | undefined;
  /** Whether a sound asked for now could start. */
  audible(): boolean;
}

/** Who changes what: the dreamer handling it or the sleeper a curtain is drawn for, the thing or that curtain's placement, and where it stands in the space. */
interface Handling {
  entityId: string;
  thingId: string;
  at: Point;
}

/** What a dreamer handling a thing is heard by, from the beginning until the last sound of it. */
interface HeardHandling extends Handling {
  /** When the movement sets out, on the same count as its sounds. */
  start: number;
  /** When the movement is over, on that count. */
  over: number;
  /** When its times count from, on the scene's clock; `undefined` for a change that waits to be done. */
  startedAt: number | undefined;
  /** What is still to sound. */
  sounds: readonly MovementSound[];
  voices: VoiceHandle[];
  /** Whether the thing is done, so nothing breaks it off any more. */
  done: boolean;
  /** Whether what is still to sound may: a sound could start as it began, and nothing silenced it since (`silence`). */
  audible: boolean;
}

export class HandlingSounds {
  /** The scene's clock, in seconds. */
  private readonly clock: () => number;
  private readonly sink: () => HandlingSoundSink | undefined;
  private heard: HeardHandling[] = [];

  constructor(clock: () => number, sink: () => HandlingSoundSink | undefined) {
    this.clock = clock;
    this.sink = sink;
  }

  /**
   * Has a change sound from here on: all of it to the `own` dreamer whose thing changes, and to anyone else
   * what is not marked `own`. Its times count from now where it `runs`. Otherwise it waits, and its movement
   * sets out as the dreamer is done (`finish`). Played `backward`, it has its sounds at their times for that.
   */
  hear(
    handling: Handling,
    { stem, start, seconds }: ModelMovement,
    { own, runs, done = false, backward = false }: { own: boolean; runs: boolean; done?: boolean; backward?: boolean },
  ): void {
    const sink = this.sink();
    const sounds = (sink?.movements[stem] ?? []).filter((sound) => own || !sound.own).map((sound) => (backward ? { ...sound, at: sound.back! } : sound));
    sink?.prewarm(sounds.map(({ cue }) => cue));
    this.heard.push({
      ...handling,
      start,
      over: start + seconds,
      startedAt: runs ? this.clock() : undefined,
      sounds,
      voices: [],
      done,
      audible: sink?.audible() === true,
    });
  }

  /** Whether the dreamer is at the thing and its change waits until they are done with it. */
  waitsForDone(entityId: string, thingId: string): boolean {
    return this.heard.some((heard) => heard.thingId === thingId && heard.entityId === entityId && heard.startedAt === undefined);
  }

  /** The dreamer is done with what they handle, whose sounds run on, from now on where they waited for it. */
  finish(entityId: string): void {
    const heard = this.underHands(entityId);
    if (heard === undefined) return;
    heard.done = true;
    heard.startedAt ??= this.clock() - heard.start;
  }

  /** The dreamer lets go of what they handle, which falls silent. Answers the thing's id, `undefined` where they handled none. */
  breakOff(entityId: string): string | undefined {
    const heard = this.underHands(entityId);
    if (heard === undefined) return undefined;
    for (const voice of heard.voices) voice.stop();
    this.heard.splice(this.heard.indexOf(heard), 1);
    return heard.thingId;
  }

  private underHands(entityId: string): HeardHandling | undefined {
    return this.heard.find((heard) => heard.entityId === entityId && !heard.done);
  }

  /** Marks all that is still to sound silent. */
  silence(): void {
    for (const heard of this.heard) heard.audible = false;
  }

  clear(): void {
    this.heard = [];
  }

  /** Books each sound shortly before its moment. A stalled tab plays none still to come of a movement, which it ends at once, but what sounds after one is over. */
  tick(stalled: boolean): void {
    for (const heard of this.heard) {
      if (stalled) heard.sounds = heard.sounds.filter(({ at }) => at > heard.over);
      const { startedAt } = heard;
      if (startedAt === undefined) continue;
      const landsIn = ({ at }: MovementSound): number => startedAt + at - this.clock();
      for (const sound of heard.sounds) {
        if (!heard.audible || landsIn(sound) > HANDLE_SOUND_AHEAD_SECONDS) continue;
        const from = sound.atThing ? { at: { x: heard.at.x, z: heard.at.z - sound.north } } : { subject: heard.entityId };
        const voice = this.sink()?.handled(sound.cue, from, Math.max(0, landsIn(sound)));
        if (voice !== undefined) heard.voices.push(voice);
      }
      heard.sounds = heard.sounds.filter((sound) => landsIn(sound) > HANDLE_SOUND_AHEAD_SECONDS);
    }
    this.heard = this.heard.filter(({ done, sounds }) => !done || sounds.length > 0);
  }
}
