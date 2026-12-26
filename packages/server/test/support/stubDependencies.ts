import type { ModelRegistry, Sector } from '@somnio/core';
import type { ItemRepository, SessionRepository } from '@somnio/data';
import { DEFAULT_CARD_DEADLINE_MS, DEFAULT_LOGIN_DEADLINE_MS } from '../../src/config.ts';
import { AttemptLimiter, PRELOGIN_BUDGETS } from '../../src/connection/attemptLimiter.ts';
import type { AttemptKind } from '../../src/connection/attemptLimiter.ts';
import type { ConnectionDependencies } from '../../src/connection/dependencies.ts';
import { FRAME_BUDGETS } from '../../src/connection/frameLimits.ts';
import type { FrameKind } from '../../src/connection/frameLimits.ts';
import type { Logger } from '../../src/logging.ts';
import { WorldClockService } from '../../src/services/worldClockService.ts';
import { WorldRouter } from '../../src/world/worldRouter.ts';
import { testLogger } from './logger.ts';
import { NO_CRITS, makeWorld } from './sectorFactory.ts';
import { StubAccountRepository, StubCharacterRepository, StubItemRepository, StubQuestRepository, StubSessionRepository } from './stubRepositories.ts';

export function enabledAttemptLimiter(): AttemptLimiter<AttemptKind> {
  return new AttemptLimiter({ enabled: true, logger: testLogger(), budgets: PRELOGIN_BUDGETS });
}

/** 2026-12-01T00:30Z, which the world clock reads as noon. */
export const NOON_WALL_MS = Date.UTC(2026, 11, 1, 0, 30);

export interface StubDependencyOptions {
  logger?: Logger;
  outboxHighWatermark?: number;
  sessions?: SessionRepository;
  sectors?: readonly Sector[];
  /** The registry of the router built when `worldRouter` is not given; the test registry unless given. */
  registry?: ModelRegistry | undefined;
  characters?: StubCharacterRepository;
  items?: ItemRepository;
  quests?: StubQuestRepository;
  accounts?: StubAccountRepository;
  /**
   * The epoch wall clock the world clock reads, and the bounty board of the router built when
   * `worldRouter` is not given; defaults to a moment that reads noon.
   */
  wallNow?: () => number;
  worldRouter?: WorldRouter;
  /** The clock of the router built when `worldRouter` is not given, monotonic milliseconds. */
  now?: (() => number) | undefined;
  /** Defaults to a disabled limiter, so a suite that never asks for the limit is never throttled. */
  attemptLimiter?: AttemptLimiter<AttemptKind>;
  /** Defaults to a disabled limiter, like `attemptLimiter`. */
  accountLimiter?: AttemptLimiter<AttemptKind>;
  /** Defaults to a disabled limiter over the frame budgets, like `attemptLimiter`. */
  frameLimiter?: AttemptLimiter<FrameKind>;
  loginDeadlineMs?: number;
  cardDeadlineMs?: number;
}

/**
 * A fully-stubbed `ConnectionDependencies` over a world of the starter sector alone. `sectors` and
 * `characters` are overridable together because a join into another sector needs both.
 */
export function makeStubConnectionDependencies(options: StubDependencyOptions = {}): ConnectionDependencies {
  const logger = options.logger ?? testLogger();
  const characters = options.characters ?? new StubCharacterRepository();
  const wallNow = options.wallNow ?? (() => NOON_WALL_MS);
  const worldClock = new WorldClockService(undefined, wallNow);
  const worldRouter =
    options.worldRouter ??
    WorldRouter.create(makeWorld(options.sectors, options.registry), characters, logger, logger, options.now, wallNow, () => worldClock.currentWorldSeconds(), {
      critRandom: NO_CRITS,
    });
  return {
    accounts: options.accounts ?? new StubAccountRepository(),
    characters,
    items: options.items ?? new StubItemRepository(),
    quests: options.quests ?? new StubQuestRepository(),
    sessions: options.sessions ?? new StubSessionRepository(),
    worldRouter,
    worldClock,
    attemptLimiter: options.attemptLimiter ?? new AttemptLimiter({ enabled: false, logger, budgets: PRELOGIN_BUDGETS }),
    accountLimiter: options.accountLimiter ?? new AttemptLimiter({ enabled: false, logger, budgets: PRELOGIN_BUDGETS }),
    frameLimiter: options.frameLimiter ?? new AttemptLimiter({ enabled: false, logger, budgets: FRAME_BUDGETS }),
    outboxHighWatermark: options.outboxHighWatermark ?? 1024,
    loginDeadlineMs: options.loginDeadlineMs ?? DEFAULT_LOGIN_DEADLINE_MS,
    cardDeadlineMs: options.cardDeadlineMs ?? DEFAULT_CARD_DEADLINE_MS,
    logger,
  };
}
