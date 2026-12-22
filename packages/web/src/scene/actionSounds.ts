/**
 * What a dreamer does in their people's voice: which one-shot and which pose, and the beat of its clip
 * the voice starts on. The recordings hold every later accent of the clip, so each sounds once.
 */
import type * as THREE from 'three';
import type { ActionVoice } from '@somnio/core';
import type { Pose } from '@somnio/protocol';
import type { VoiceHandle } from '@/audio/soundEngine';
import { PUSH_CONTACT_SECONDS } from './animation';
import type { OneShot } from './animation';

export const ONE_SHOT_VOICES: Partial<Record<OneShot, ActionVoice>> = { cheer: 'cheer', shove: 'push' };
export const POSE_VOICES: Partial<Record<Pose, ActionVoice>> = { laughing: 'laugh', crying: 'cry' };

/** Seconds into its clip each voice starts: a cheer on the first sweep of its arms, a laugh and a cry on the body's first shake. */
const VOICE_BEATS: Record<ActionVoice, number> = { cheer: 2 / 24, laugh: 0.42, cry: 0.75, push: PUSH_CONTACT_SECONDS };

/** How fast a voice falls silent as its action is cut. */
const VOICE_CUT_SECONDS = 0.01;

/** One voice, from the start of its action until the action ends. */
export class Utterance {
  readonly voice: ActionVoice;
  private time: number;
  /** Whether it has nothing left to say: its beat has passed, heard or not, or it was hushed before it. */
  private spent = false;
  private handle: VoiceHandle | undefined;

  constructor(voice: ActionVoice, action: THREE.AnimationAction) {
    this.voice = voice;
    this.time = action.time;
  }

  /** Follows the action's clip, and speaks as it passes the beat; without a `speak`, a beat passed stays silent. */
  follow(action: THREE.AnimationAction, speak: (() => VoiceHandle | undefined) | undefined): void {
    const from = this.time;
    this.time = action.time;
    const beat = VOICE_BEATS[this.voice];
    if (this.spent || !(from < beat && beat <= this.time)) return;
    this.spent = true;
    this.handle = speak?.();
  }

  /** Lets a beat still to come pass in silence. */
  hush(): void {
    this.spent = true;
  }

  cut(): void {
    this.handle?.stop(VOICE_CUT_SECONDS);
  }
}
