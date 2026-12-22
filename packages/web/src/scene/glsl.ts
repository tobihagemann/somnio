/**
 * A number as a GLSL float, rounded to four decimals, so one under 0.00005 would read as 0. This module
 * stays free of three, as the ground's does, since the workers load both.
 */
export const glslFloat = (value: number): string => value.toFixed(4);
