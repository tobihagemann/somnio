import { describe, expect, it } from 'vitest';
import { WORLD_TIME_RATE, calendarFromWorldSeconds, hourOfDay, sunIsUp, worldSecondsAtWallTime } from '../src/worldClock.ts';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 28 * DAY;
const YEAR = 12 * MONTH;

describe('world clock', () => {
  it('runs a world day in a real hour', () => {
    expect(WORLD_TIME_RATE).toBe(24);
  });

  it('reads midnight on the first day of year 500 at 2026-12-01T00:00Z', () => {
    expect(calendarFromWorldSeconds(worldSecondsAtWallTime(Date.UTC(2026, 11, 1)))).toEqual({ year: 500, month: 1, day: 1, hour: 0, minute: 0, second: 0 });
  });

  it.each([
    ['2026-12-01T00:00:00Z', 0],
    ['2026-12-01T00:15:00Z', 6],
    ['2026-12-01T00:30:00Z', 12],
    ['2026-12-01T00:55:00Z', 22],
    ['2026-12-01T01:00:00Z', 0],
    ['2031-07-19T17:00:00Z', 0],
    ['2031-07-19T17:45:00Z', 18],
    ['2019-03-04T08:15:00Z', 6],
  ])('reads the hour of the day at %s as %s', (wall, hour) => {
    expect(hourOfDay(worldSecondsAtWallTime(Date.parse(wall)))).toBeCloseTo(hour, 9);
  });

  it('turns a real hour into the next world day', () => {
    const midnight = worldSecondsAtWallTime(Date.UTC(2026, 11, 1, 1));
    expect(calendarFromWorldSeconds(midnight)).toEqual({ year: 500, month: 1, day: 2, hour: 0, minute: 0, second: 0 });
    expect(calendarFromWorldSeconds(midnight - 1)).toEqual({ year: 500, month: 1, day: 1, hour: 23, minute: 59, second: 59 });
  });

  it.each([
    [0, { year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 0 }],
    [59.9, { year: 0, month: 1, day: 1, hour: 0, minute: 0, second: 59 }],
    [HOUR - 1, { year: 0, month: 1, day: 1, hour: 0, minute: 59, second: 59 }],
    [DAY - 1, { year: 0, month: 1, day: 1, hour: 23, minute: 59, second: 59 }],
    [DAY, { year: 0, month: 1, day: 2, hour: 0, minute: 0, second: 0 }],
    [MONTH - 1, { year: 0, month: 1, day: 28, hour: 23, minute: 59, second: 59 }],
    [MONTH, { year: 0, month: 2, day: 1, hour: 0, minute: 0, second: 0 }],
    [YEAR - 1, { year: 0, month: 12, day: 28, hour: 23, minute: 59, second: 59 }],
    [YEAR, { year: 1, month: 1, day: 1, hour: 0, minute: 0, second: 0 }],
  ])('reads world second %s as its calendar date', (worldSeconds, expected) => {
    expect(calendarFromWorldSeconds(worldSeconds)).toEqual(expected);
  });

  it('gives the hour of the day as a fraction, wrapping at midnight', () => {
    const noon = 500 * YEAR + 12 * HOUR;
    expect(hourOfDay(noon)).toBe(12);
    expect(hourOfDay(noon + 90 * MINUTE)).toBe(13.5);
    expect(hourOfDay(noon + 12 * HOUR)).toBe(0);
    expect(hourOfDay(noon + 12 * HOUR - 1)).toBeCloseTo(24 - 1 / 3600, 9);
  });

  it.each([
    [5.99, false],
    [6, true],
    [21.99, true],
    [22, false],
    [0, false],
  ])('has the sun up at hour %s: %s', (hour, up) => {
    expect(sunIsUp(hour)).toBe(up);
  });
});
