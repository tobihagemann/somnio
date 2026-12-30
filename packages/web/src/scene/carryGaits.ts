import * as THREE from 'three';

/**
 * How a dreamer goes with what their hands hold. A body's own gaits go with empty hands. `clips` turn the parts of the
 * body above the hips in each gait, each part `<bone>_<number>`, and `pairs` names the parts that go with each pair of
 * hands (`carryPair`).
 */
export interface CarryGaits {
  readonly clips: readonly THREE.AnimationClip[];
  readonly pairs: Readonly<Record<string, readonly string[]>>;
}

/** The name `CarryGaits.pairs` has for what two hands hold, each `undefined` for one that goes as an empty hand does. */
export function carryPair(main: string | undefined, off: string | undefined): string {
  return `${main ?? ''}+${off ?? ''}`;
}

/** The pair of two empty hands, which go as the body's own gaits have them. */
export const EMPTY_HANDS = carryPair(undefined, undefined);

/**
 * `gait` with the turns of `parts` from `turns` in place of its own on their bones. All else, the hips and the legs
 * above all, is the gait's own tracks, so the feet stand where they stood, and one body's gait costs no keys twice.
 */
export function joinGait(gait: THREE.AnimationClip, turns: THREE.AnimationClip, parts: readonly string[]): THREE.AnimationClip {
  const carried = parts.map((part) => {
    const track = turns.tracks.find(({ name }) => name === `${part}.quaternion`);
    if (track === undefined) throw new Error(`${turns.name} turns no ${part}`);
    return new THREE.QuaternionKeyframeTrack(`${part.slice(0, part.lastIndexOf('_'))}.quaternion`, track.times, track.values);
  });
  const names = new Set(carried.map(({ name }) => name));
  return new THREE.AnimationClip(gait.name, gait.duration, [...gait.tracks.filter(({ name }) => !names.has(name)), ...carried]);
}

/** Joins each body's gaits with the parts for a pair of hands as a dreamer first goes with it, once for every body of a model, which share its clips. */
export class JoinedGaits {
  private readonly joined = new WeakMap<THREE.AnimationClip, Map<string, THREE.AnimationClip>>();

  /** `clip` as it goes with `pair`: itself where the pair has no parts, or the clip is no gait. */
  with(clip: THREE.AnimationClip, pair: string, { clips, pairs }: CarryGaits): THREE.AnimationClip {
    const parts = pairs[pair];
    const turns = parts === undefined ? undefined : clips.find(({ name }) => name === clip.name);
    if (parts === undefined || turns === undefined) return clip;
    const byPair = this.joined.get(clip) ?? new Map<string, THREE.AnimationClip>();
    this.joined.set(clip, byPair);
    const known = byPair.get(pair);
    if (known !== undefined) return known;
    const joined = joinGait(clip, turns, parts);
    byPair.set(pair, joined);
    return joined;
  }
}
