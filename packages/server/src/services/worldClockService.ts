import { hourOfDay, worldSecondsAtWallTime } from '@somnio/core';

/**
 * The in-game clock, read from the wall clock so world midnight falls on every full UTC hour and a
 * restart keeps the time. `devWorldHour` shifts it once, at construction, so the world reads that
 * hour then and runs on from there.
 */
export class WorldClockService {
  private readonly wallNow: () => number;
  private readonly shiftSeconds: number;

  constructor(devWorldHour?: number, wallNow: () => number = () => Date.now()) {
    this.wallNow = wallNow;
    // `hourOfDay` wraps any span into one day, so the shift only ever runs the clock forward.
    this.shiftSeconds = devWorldHour === undefined ? 0 : hourOfDay((devWorldHour - hourOfDay(worldSecondsAtWallTime(wallNow()))) * 3600) * 3600;
  }

  currentWorldSeconds(): number {
    return worldSecondsAtWallTime(this.wallNow()) + this.shiftSeconds;
  }
}
