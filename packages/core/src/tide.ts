import { clamp, rectCenter } from './geometry.ts';
import type { Point, Rect } from './geometry.ts';
import type { LanesArea } from './monsterKinds.ts';

/** How far behind its front a wave's water still catches whoever steps into it. */
const WAVE_BACK_METERS = 0.65;
/** How far past the beach's north end a wave runs before it is spent. */
const WAVE_OUT_METERS = 0.6;
/** How many lanes over the nearest dry one may lie and still be walked to while the wave warns. */
const LANES_IN_REACH = 2;

/** Where the boss of a beach rests, which its lanes are laid round: `northMeters` from the north side of its chamber, `area`, in the middle. */
export function beachSpot(beach: LanesArea, area: Rect): Point {
  return { x: rectCenter(area).x, z: area.z + beach.northMeters };
}

/** How many meters of sand the tide leaves, `seconds` after it stood at `from` on its way to `to`. */
export function tideAt(from: number, to: number, metersPerSecond: number, seconds: number): number {
  const way = to - from;
  return from + clamp(metersPerSecond * seconds, 0, Math.abs(way)) * Math.sign(way);
}

/** How far down the beach a wave's front stands `seconds` after it broke at the tide line, `reach` meters down it. */
export function waveFront(reach: number, metersPerSecond: number, seconds: number): number {
  return reach - metersPerSecond * seconds;
}

/** How long a wave that broke `reach` meters down the beach rolls until it has run out past its north end. */
export function waveSeconds(reach: number, metersPerSecond: number): number {
  return (reach + WAVE_OUT_METERS) / metersPerSecond;
}

/**
 * Whether a wave whose front moved from `before` to `front` meters down the beach catches a dreamer
 * standing `along` meters down it: its water has reached them and is not past them yet, so stepping in
 * behind it is safe. As it breaks, `before` is `Infinity`, and it catches whoever stands in the sea.
 */
export function waveReaches(front: number, before: number, along: number): boolean {
  return along >= front && along <= before + WAVE_BACK_METERS;
}

/**
 * The `count` lanes a wave leaves dry, by how many `dreamers` stand in each: never the lane most of
 * them stand in, no two side by side, and of what is left as few dreamers as can be more than
 * `LANES_IN_REACH` lanes from one, drawn by `roll`, a number in `[0, 1)`.
 */
export function dryLanes(dreamers: readonly number[], count: number, roll: () => number): number[] {
  const crowded = dreamers.indexOf(Math.max(...dreamers));
  const choices = apart(
    dreamers.map((_, lane) => lane).filter((lane) => lane !== crowded),
    count,
  );
  const cutOff = (dry: readonly number[]): number =>
    dreamers.reduce((sum, standing, lane) => (dry.some((other) => Math.abs(other - lane) <= LANES_IN_REACH) ? sum : sum + standing), 0);
  const fewest = Math.min(...choices.map(cutOff));
  const best = choices.filter((dry) => cutOff(dry) === fewest);
  return best[Math.floor(roll() * best.length)]!;
}

/** The lanes of the beach that are not among the `dry`. */
export function floodedLanes({ lanes }: LanesArea, dry: readonly number[]): number[] {
  return Array.from({ length: lanes }, (_, lane) => lane).filter((lane) => !dry.includes(lane));
}

/** Every choice of `count` of the ascending `lanes`, no two of them side by side. */
function apart(lanes: readonly number[], count: number): number[][] {
  if (count === 0) return [[]];
  return lanes.flatMap((lane) =>
    apart(
      lanes.filter((other) => other > lane + 1),
      count - 1,
    ).map((rest) => [lane, ...rest]),
  );
}
