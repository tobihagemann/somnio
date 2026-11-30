import { describe, expect, it } from 'vitest';
import { calendarFromWorldSeconds, hourOfDay, worldSecondsAtWallTime } from '@somnio/core';
import { WorldClockService } from '../src/services/worldClockService.ts';

describe('WorldClockService', () => {
  it('reads the world clock off the wall clock as it runs', () => {
    const wall = { ms: Date.UTC(2026, 11, 1, 0, 15) };
    const clock = new WorldClockService(undefined, () => wall.ms);
    expect(clock.currentWorldSeconds()).toBe(worldSecondsAtWallTime(wall.ms));
    wall.ms = Date.UTC(2026, 11, 1, 1);
    expect(calendarFromWorldSeconds(clock.currentWorldSeconds())).toEqual({ year: 500, month: 1, day: 2, hour: 0, minute: 0, second: 0 });
  });

  it.each([
    [23, Date.UTC(2026, 11, 1, 0, 30)],
    [3, Date.UTC(2026, 11, 1, 0, 30)],
    [12, Date.UTC(2026, 11, 1, 0, 30)],
    [6.5, Date.UTC(2026, 11, 1, 0, 59)],
  ])('reads dev world hour %s at boot and runs on from it', (devWorldHour, bootMs) => {
    const wall = { ms: bootMs };
    const clock = new WorldClockService(devWorldHour, () => wall.ms);
    const atBoot = clock.currentWorldSeconds();
    expect(hourOfDay(atBoot)).toBeCloseTo(devWorldHour, 9);
    expect(atBoot).toBeGreaterThanOrEqual(worldSecondsAtWallTime(bootMs));
    wall.ms += 150_000;
    expect(clock.currentWorldSeconds() - atBoot).toBeCloseTo(3600, 6);
  });
});
