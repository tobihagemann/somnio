import { NO_QUESTS } from '@somnio/core';
import type { Account, Character, Chest, Inventory, People, QuestLog } from '@somnio/core';
import type {
  AccountRepository,
  CharacterRepository,
  ItemRepository,
  IssuedSession,
  LoadedQuests,
  QuestRepository,
  ResolvedSession,
  RevokedSessions,
  SessionRepository,
} from '@somnio/data';

/**
 * Shared repository doubles. Most answer the "do nothing" contract; the account, character, and
 * quest stubs take an overridable fixture, and the account and session stubs record call counts. A
 * double only one suite drives stays private beside that suite.
 */
export class StubAccountRepository implements AccountRepository {
  /**
   * Exact, case-sensitive lookup where the Postgres repository matches `LOWER(NORMALIZE(...))`.
   * Deliberately not reimplemented: a second copy of the rule could agree with itself while
   * disagreeing with the column. The integration suite covers the predicate.
   */
  private readonly accountsByEmail: ReadonlyMap<string, Account>;
  findByEmailCallCount = 0;

  constructor(accountsByEmail: ReadonlyMap<string, Account> = new Map()) {
    this.accountsByEmail = accountsByEmail;
  }

  create(_email: string, _passwordHash: string): Promise<Account> {
    return Promise.reject(new Error('StubAccountRepository: create is not used by these tests'));
  }

  findByEmail(email: string): Promise<Account | undefined> {
    this.findByEmailCallCount += 1;
    return Promise.resolve(this.accountsByEmail.get(email));
  }

  findById(): Promise<Account | undefined> {
    return Promise.resolve(undefined);
  }
}

export class StubCharacterRepository implements CharacterRepository {
  private readonly charactersByAccount: ReadonlyMap<string, Character[]>;

  constructor(charactersByAccount: ReadonlyMap<string, Character[]> = new Map()) {
    this.charactersByAccount = charactersByAccount;
  }

  create(_accountId: string, _name: string, _people: People, _starterInventory: Inventory): Promise<Character> {
    throw new Error('StubCharacterRepository: create is not used by these tests');
  }

  findByAccount(accountId: string): Promise<Character[]> {
    return Promise.resolve(this.charactersByAccount.get(accountId) ?? []);
  }

  findByName(): Promise<Character | undefined> {
    return Promise.resolve(undefined);
  }

  snapshot(_character: Character): Promise<boolean> {
    return Promise.resolve(false);
  }

  persistCheckpoint(_character: Character, _inventory: Inventory): Promise<boolean> {
    return Promise.resolve(false);
  }

  delete(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

export class StubItemRepository implements ItemRepository {
  load(): Promise<Inventory> {
    return Promise.resolve({ coins: 0, equipped: {}, bag: [] });
  }

  loadChest(_accountId: string): Promise<Chest> {
    return Promise.resolve({ shelves: 1, items: [] });
  }

  loadWorn(_characterIds: readonly string[]): Promise<Map<string, Inventory['equipped']>> {
    return Promise.resolve(new Map<string, Inventory['equipped']>());
  }
}

export class StubQuestRepository implements QuestRepository {
  private readonly loaded: LoadedQuests;

  constructor(loaded: LoadedQuests = { quests: NO_QUESTS, retired: 0 }) {
    this.loaded = loaded;
  }

  load(): Promise<LoadedQuests> {
    return Promise.resolve(this.loaded);
  }

  replace(_characterId: string, _quests: QuestLog): Promise<void> {
    return Promise.resolve();
  }
}

/**
 * In-memory session store that actually issues, resolves, and revokes. Keyed by the raw token
 * rather than a digest so a test can assert against what it handed out. The call counts exist
 * so a handler test can assert a guard fired *before* the lookup: the response alone is the same
 * either way.
 */
export class StubSessionRepository implements SessionRepository {
  private readonly issued = new Map<string, { accountId: string; expiresAt: Date }>();
  private nextTokenNumber = 0;
  redeemCallCount = 0;
  revokeCallCount = 0;

  /** Tokens minted, including any later revoked or expired away. */
  get issuedCount(): number {
    return this.nextTokenNumber;
  }

  issue(accountId: string, lifetimeSeconds: number): Promise<IssuedSession> {
    return Promise.resolve(this.mint(accountId, new Date(Date.now() + lifetimeSeconds * 1000)));
  }

  redeem(token: string): Promise<ResolvedSession | undefined> {
    this.redeemCallCount += 1;
    const entry = this.issued.get(token);
    if (entry === undefined || entry.expiresAt.getTime() <= Date.now()) return Promise.resolve(undefined);
    return Promise.resolve({ accountId: entry.accountId, expiresAt: entry.expiresAt });
  }

  revoke(token: string, accountId: string): Promise<boolean> {
    this.revokeCallCount += 1;
    const entry = this.issued.get(token);
    if (entry === undefined || entry.accountId !== accountId) return Promise.resolve(false);
    this.issued.delete(token);
    return Promise.resolve(true);
  }

  revokeAllAndReissue(accountId: string, heldToken: string | undefined): Promise<RevokedSessions> {
    const now = Date.now();
    let ended = 0;
    let heldExpiry: Date | undefined;
    for (const [token, entry] of this.issued) {
      if (entry.accountId !== accountId) continue;
      this.issued.delete(token);
      if (entry.expiresAt.getTime() <= now) continue;
      if (token === heldToken) heldExpiry = entry.expiresAt;
      else ended += 1;
    }
    return Promise.resolve({ ended, reissued: heldExpiry === undefined ? undefined : this.mint(accountId, heldExpiry) });
  }

  countAllExcept(accountId: string, heldToken: string | undefined): Promise<number> {
    const now = Date.now();
    const others = [...this.issued].filter(([token, entry]) => entry.accountId === accountId && token !== heldToken && entry.expiresAt.getTime() > now);
    return Promise.resolve(others.length);
  }

  deleteExpired(asOf: Date): Promise<number> {
    let count = 0;
    for (const [token, entry] of this.issued) {
      if (entry.expiresAt.getTime() <= asOf.getTime()) {
        this.issued.delete(token);
        count += 1;
      }
    }
    return Promise.resolve(count);
  }

  isStored(token: string): boolean {
    return this.issued.has(token);
  }

  plant(token: string, accountId: string, expiresAt: Date): void {
    this.issued.set(token, { accountId, expiresAt });
  }

  private mint(accountId: string, expiresAt: Date): IssuedSession {
    this.nextTokenNumber += 1;
    const token = `stub-token-${this.nextTokenNumber}`;
    this.issued.set(token, { accountId, expiresAt });
    return { token, expiresAt };
  }
}

/** A session repository whose redemption blocks until released, holding one connection mid-handler. */
export class HeldSessionRepository extends StubSessionRepository {
  private release: () => void = () => {};
  private markReached: () => void = () => {};
  /** Declared after `markReached`: field initializers run in order, and this one assigns it. */
  readonly reached = new Promise<void>((resolve) => {
    this.markReached = resolve;
  });

  override async redeem(token: string) {
    this.markReached();
    await new Promise<void>((resolve) => {
      this.release = resolve;
    });
    return super.redeem(token);
  }

  releaseHandler(): void {
    this.release();
  }
}

/** Distinguishable from a real database error, so a degraded-path test cannot pass on an unrelated throw. */
export class RepositoryFailure extends Error {
  constructor() {
    super('rigged repository failure');
    this.name = 'RepositoryFailure';
  }
}

/**
 * A session repository whose every operation throws — the degraded-database branch, where the
 * `catch` in each handler is the only thing that turns the throw into a frame the client can act
 * on.
 */
export const failingSessionRepository: SessionRepository = {
  issue: () => Promise.reject(new RepositoryFailure()),
  redeem: () => Promise.reject(new RepositoryFailure()),
  revoke: () => Promise.reject(new RepositoryFailure()),
  revokeAllAndReissue: () => Promise.reject(new RepositoryFailure()),
  countAllExcept: () => Promise.reject(new RepositoryFailure()),
  deleteExpired: () => Promise.reject(new RepositoryFailure()),
};

export function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: crypto.randomUUID(),
    passwordHash: '',
    email: 'tester@example.invalid',
    createdAt: new Date(),
    ...overrides,
  };
}
