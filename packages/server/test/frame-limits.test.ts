import { describe, expect, it } from 'vitest';
import { SPEECH_PACE, SpeechPace } from '@somnio/core';
import { AttemptLimiter } from '../src/connection/attemptLimiter.ts';
import { FRAME_BUDGETS, FRAME_KINDS } from '../src/connection/frameLimits.ts';
import { testLogger } from './support/logger.ts';

describe('the share budget', () => {
  it('lets four shares through at once, then one every 5 s, and spends nothing of the speech budget', () => {
    const clock = { ms: 0 };
    const limiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const share = (): boolean => limiter.admit(FRAME_KINDS.shareQuest!, 'alice');
    expect([share(), share(), share(), share(), share()]).toEqual([true, true, true, true, false]);
    clock.ms = 4999;
    expect(share()).toBe(false);
    clock.ms = 5000;
    expect([share(), share()]).toEqual([true, false]);
    expect(Array.from({ length: SPEECH_PACE.burst }, () => limiter.admit('speech', 'alice'))).not.toContain(false);
  });
});

describe('the posture budget', () => {
  it('lets eight swaps, pushes, drags, and stand-ups through between them, then one a second', () => {
    const clock = { ms: 0 };
    const limiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const tags = ['swap', 'push', 'drag', 'stand'] as const;
    const admit = (frame: number): boolean => limiter.admit(FRAME_KINDS[tags[frame % tags.length]!]!, 'alice');
    expect(Array.from({ length: 9 }, (_, frame) => admit(frame))).toEqual([...Array<boolean>(8).fill(true), false]);
    clock.ms = 999;
    expect(admit(0)).toBe(false);
    clock.ms = 1000;
    expect([admit(1), admit(2)]).toEqual([true, false]);
  });
});

describe('the items budget', () => {
  it('lets twenty talents spent, resets, paths taken, items worn, coins dropped, repairs, and fireworks through between them, then one each 200 ms', () => {
    const clock = { ms: 0 };
    const limiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const tags = ['spendTalent', 'resetTalents', 'chooseSpec', 'equip', 'dropCoins', 'repair', 'useItem'] as const;
    const admit = (frame: number): boolean => limiter.admit(FRAME_KINDS[tags[frame % tags.length]!]!, 'alice');
    expect(Array.from({ length: 21 }, (_, frame) => admit(frame))).toEqual([...Array<boolean>(20).fill(true), false]);
    clock.ms = 200;
    expect([admit(0), admit(1)]).toEqual([true, false]);
  });
});

describe('the speech budget', () => {
  /** A player who sends as fast as the client lets them: a burst, a line a second, a pause, and a burst again. */
  function sentAsTheClientPaces(): number[] {
    const tries = [
      ...Array<number>(SPEECH_PACE.burst).fill(0),
      ...Array.from({ length: 20 }, (_, second) => (second + 1) * 1000),
      ...Array<number>(SPEECH_PACE.burst).fill(40_000),
    ];
    const pace = new SpeechPace(0);
    return tries.filter((at) => pace.spend(at));
  }

  /** How many of the lines sent are refused when the network holds every line sent up to `heldUntil` and delivers them together then. */
  function refusedWhenHeldUntil(heldUntil: number): number {
    const clock = { ms: 0 };
    const limiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const arrivals = sentAsTheClientPaces().map((at) => Math.max(at, heldUntil));
    return arrivals.filter((at) => {
      clock.ms = at;
      return !limiter.admit('speech', 'alice');
    }).length;
  }

  it('lets through every line the client let the player send, bunched by up to 8 s, and not past that', () => {
    expect(sentAsTheClientPaces()).toHaveLength(36);
    expect(refusedWhenHeldUntil(0)).toBe(0);
    expect(refusedWhenHeldUntil(8000)).toBe(0);
    expect(refusedWhenHeldUntil(12_000)).toBe(4);
  });
});

describe('the chest budget', () => {
  it('lets a full bag put in and as many more requests of the chest through at once, then ten a second', () => {
    const clock = { ms: 0 };
    const limiter = new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: FRAME_BUDGETS, now: () => clock.ms });
    const tags = ['openChest', 'putInChest', 'takeFromChest', 'buyShelf'] as const;
    const admit = (frame: number): boolean => limiter.admit(FRAME_KINDS[tags[frame % tags.length]!]!, 'alice');
    expect(Array.from({ length: 41 }, (_, frame) => admit(frame))).toEqual([...Array<boolean>(40).fill(true), false]);
    clock.ms = 100;
    expect([admit(0), admit(1)]).toEqual([true, false]);
  });
});
