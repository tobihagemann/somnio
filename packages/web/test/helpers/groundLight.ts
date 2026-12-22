/**
 * The light open ground takes under full night, as luminance: the moon (intensity 1, `0xb4c6ff`,
 * from `(-0.2, 1, 0.3)` normalized) and the sky's fill (1.05, `0x7088c8`), worked out by hand so a
 * wrong floor cannot pass by grading itself.
 */
export const NIGHT_GROUND_LIGHT = 0.8039844525143245;

/** Linear Rec. 709 luminance, written out rather than read from the code under test. */
export function luminance(color: { r: number; g: number; b: number }): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}
