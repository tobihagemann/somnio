import { SOMNIO_PROTOCOL_CONSTANTS, assertNever, isClientOnlyMessage } from '@somnio/protocol';
import type {
  CharacterResult,
  CharacterSummaryMessage,
  ItemPiece,
  JoiningDreamer,
  Condition,
  EnterSpaceMessage,
  EntityKind,
  LeaveMessage,
  Locale,
  LoginResult,
  Outfit,
  Posture,
  PostureMessage,
  RegisterResult,
  PlacementsMessage,
  SectorMessage,
  SomnioMessage,
} from '@somnio/protocol';
import { bodyPeople, bundledModelRegistry, heading, isEliteTraitId, isPeople, peopleBody, worldSecondsAt, isNamedEliteId } from '@somnio/core';
import type { ModelRegistry, People, WorldClockReading, WorldEntityKind } from '@somnio/core';
import type { GameplayTransport, GameplayTransportEvent } from '@/transport';
import { SessionStore } from './sessionStore';
import type { ChatLine } from './chatLine';
import { ClientWorld, drivenOff } from './clientWorld';
import type { ClientEntity } from './clientWorld';
import { noopRenderSurface } from './renderSurface';
import type { WorldRenderSurface } from './renderSurface';
import { defaultWalkRasterizer } from './walkRasterizer';

/**
 * Chat lines kept in memory. Well past a panel's worth of scrollback, and far short of where the
 * per-append rebuild cost starts to bite.
 */
const MAX_RETAINED_CHAT_LINES = 500;

/**
 * Names retained in the online roster. Far above any real occupancy, and low enough that
 * the per-append collating sort stays cheap.
 */
const MAX_ROSTER_NAMES = 500;

/**
 * What still counts between asking to leave the game and the list that answers. Everything else the
 * server had under way by then belongs to the world left behind.
 */
const HEARD_WHILE_LEAVING: ReadonlySet<SomnioMessage['tag']> = new Set([
  'characters',
  'sessionToken',
  'sessionRevoked',
  'otherSessions',
  'otherSessionsRevoked',
]);

/**
 * The tags the controller hands to the gameplay half.
 *
 * Naming the subset as a type makes the ownership split compiler-enforced instead of
 * comment-enforced: the gameplay dispatcher's switch is exhaustive over exactly these, so
 * routing another tag here without handling it fails to build.
 */
export type GameplayMessage = Extract<
  SomnioMessage,
  {
    tag:
      | 'moves'
      | 'correction'
      | 'doorRefused'
      | 'serverSay'
      | 'energy'
      | 'inventory'
      | 'goods'
      | 'chest'
      | 'loot'
      | 'lootGone'
      | 'progression'
      | 'noExperience'
      | 'fight'
      | 'quests'
      | 'questOffer'
      | 'questShared'
      | 'questShareAnswer'
      | 'bountiesRanOut'
      | 'seenGround'
      | 'blow'
      | 'blowFlung'
      | 'raising'
      | 'handling'
      | 'mend'
      | 'landed'
      | 'poolOfLight'
      | 'firework'
      | 'vitals'
      | 'nearbyVitals'
      | 'threat'
      | 'hunters'
      | 'effects'
      | 'ability'
      | 'cooldowns'
      | 'sensed'
      | 'tide'
      | 'telegraph'
      | 'budOutcome'
      | 'bossMoment'
      | 'notice'
      | 'emoted'
      | 'moved'
      | 'held'
      | 'followed'
      | 'placed'
      | 'adminSay';
  }
>;

/** How a `posture` frame says the server moved a dreamer on or off a seat (see `PostureMessage`). */
export type SeatMove = Omit<PostureMessage, 'entityId' | 'posture'>;

export type ConnectionState = 'disconnected' | 'awaitingHello' | 'awaitingLoginResult' | 'awaitingEnterSpace' | 'attached';

/** Strict equality at the gate means either direction is a rejection. */
export type VersionSkew = 'clientOutdated' | 'serverOutdated';

export type OverlayKind =
  | { kind: 'login' }
  | { kind: 'registration' }
  | { kind: 'characters' }
  | { kind: 'newCharacter' }
  | { kind: 'deleteCharacter'; character: CharacterSummaryMessage }
  | { kind: 'about' }
  | { kind: 'updateRequired'; skew: VersionSkew }
  | { kind: 'options' }
  | { kind: 'gameMenu' }
  | { kind: 'logOutOtherBrowsers' };

export interface LoginCredentials {
  email: string;
  password: string;
  /** The login form's "Remember password" box; gates session-token issuance. */
  rememberMe: boolean;
}

/** The registration form's fields, in `RegisterMessage` shape. */
export interface RegistrationForm {
  email: string;
  password: string;
  passwordRepeat: string;
}

/** What Your Dreamers or New Dreamer last asked of the server: answered by a `characterResult`, or by `enterSpace` for a select that joins. */
export type CharacterRequest = 'create' | 'select' | 'delete';

/**
 * How a connection attempt intends to authenticate.
 *
 * One tagged value rather than a set of optional parameters or fields: every combination it can
 * express is one the wire can carry, so a form cannot be queued without the credentials that
 * authenticate it, and a plain login cannot silently inherit a registration it never asked for.
 */
export type AuthIntent = { kind: 'resume' } | { kind: 'login'; credentials: LoginCredentials } | { kind: 'register'; form: RegistrationForm };

export interface ConnectionControllerOptions {
  transport: GameplayTransport;
  renderSurface?: WorldRenderSurface;
  sessionStore?: SessionStore;
  /** What the sectors' placements collide by; the same registry the renderer loads models from. */
  registry?: ModelRegistry;
  /** Bounded retry budget for the `alreadyLoggedIn` refresh race. */
  maxResumeRetries?: number;
  resolveURL?: () => string;
  /** The language the page reads in, which NPCs speak to the player in; English unless given. */
  locale?: Locale;
  /** The wall clock the world clock runs on from each `enterSpace`. */
  wallNow?: () => number;
}

/**
 * The connection half of the client: authentication, session management, and the inbound dispatch.
 *
 * The controller owns the state the UI renders from — including `presentedOverlay` and
 * `isChatInputFocused`, the two predicates gameplay input depends on. That ownership
 * is deliberate: both are settled before any DOM exists, and the DOM layer calls explicit methods
 * on the controller rather than the controller reaching into the DOM.
 */
export class ConnectionController {
  connectionState: ConnectionState = 'disconnected';
  isChatInputFocused = false;

  private overlay: OverlayKind | undefined = { kind: 'login' };

  /**
   * An accessor rather than a plain field, because the controller presents overlays the DOM layer
   * never asked for — `badCredentials` and `alreadyLoggedIn` returning to the login form, a version
   * skew replacing it. A plain field left those assignments correct but invisible: the state said
   * "login overlay" while the DOM kept showing whatever the last render painted, which reads as the
   * dialog having closed on a rejected password. Notifying on write means no site can present an
   * overlay and forget to repaint.
   */
  get presentedOverlay(): OverlayKind | undefined {
    return this.overlay;
  }

  set presentedOverlay(overlay: OverlayKind | undefined) {
    this.overlay = overlay;
    this.onOverlayChanged?.(overlay);
  }

  onOverlayChanged: ((overlay: OverlayKind | undefined) => void) | undefined;

  entities = new Map<string, ClientEntity>();
  players: string[] = [];
  selfId: string | undefined;
  /** The player's own people, from the last `enterSpace`; `undefined` for one this client does not know. */
  selfPeople: People | undefined;
  selfDisplayName = '';
  world: ClientWorld | undefined;
  /**
   * Whether the player's own body has been placed since the last teardown. Every later join clears
   * the entities before the body returns, so a flag read off the entities would bring the splash
   * back for the length of every door.
   */
  inWorld = false;
  /**
   * Where the loading cover stands for the space last entered: armed at `enterSpace`, placed with the
   * player's own body, and down once that body is drawn in all they wear among all that stands round
   * them. A piece put on in play then pops in as anyone's does, and the cover is `raised` again in the
   * space only over a player who has outrun their connection (`settleLoadingCover`).
   */
  private cover: 'armed' | 'placed' | 'raised' | 'down' = 'down';
  /**
   * How many other browsers could still resume this account: the login's or resume's `otherSessions`,
   * and 0 once they are logged out. Nothing can add to it while this one is in the world, so it needs
   * no refresh.
   */
  otherSessionCount = 0;
  /**
   * Whether the game menu offers Log Out Other Browsers. A connection holding a token always gets it,
   * since a copy of that token shares its session and so never shows in the count. Without a token,
   * the action can end only what the count shows.
   */
  get offersLogOutOtherBrowsers(): boolean {
    return this.otherSessionCount > 0 || this.heldToken !== undefined;
  }
  /** The account's characters while the player chooses one on the card, the one played last first; unset off the card. */
  characters: readonly CharacterSummaryMessage[] | undefined;
  /**
   * The world clock as the last `enterSpace` set it, and when on the page's clock it arrived. The
   * wire carries no other time, so the client runs it on from there at `WORLD_TIME_RATE`.
   */
  worldClock: WorldClockReading | undefined;

  private status: ChatLine | undefined;

  /**
   * Why the last login, resume, or connection failed, or that a resume is retrying, for the login
   * card or the wordmark to say. It clears on the next attempt or the join. The chat is kept apart: it
   * takes a line only where a session ended in the world, and that line stays. Notifying on write, like
   * `presentedOverlay`, so no site has to count on a later write to repaint it.
   */
  get sessionStatus(): ChatLine | undefined {
    return this.status;
  }

  set sessionStatus(status: ChatLine | undefined) {
    this.status = status;
    this.onSessionStatusChanged?.();
  }

  onSessionStatusChanged: (() => void) | undefined;

  readonly sessionStore: SessionStore;
  readonly renderSurface: WorldRenderSurface;

  private readonly transport: GameplayTransport;
  private readonly registry: ModelRegistry;
  /** One worker computes the walk rasters of every space the session enters. */
  private readonly walkRasterizer = defaultWalkRasterizer();
  private readonly resolveURL: () => string;
  private readonly maxResumeRetries: number;
  private readonly locale: Locale;
  private readonly wallNow: () => number;
  private credentials: LoginCredentials | undefined;
  /** Set between `register` being submitted and its `registerResult` arriving. */
  private pendingRegistration: RegistrationForm | undefined;
  /** Set while a `redeemSession` is in flight, so `alreadyLoggedIn` can be retried. */
  private resumingWithToken: string | undefined;
  /**
   * The token the server holds for this connection: the one a resume redeemed, or the last `sessionToken`
   * taken. Kept apart from `sessionStore`, which another tab can overwrite with another account's.
   */
  private heldToken: string | undefined;
  private resumeAttempts = 0;
  /**
   * The card's request in flight. One at a time: a second `selectCharacter` reaching a player already
   * in the world is a frame the server closes on, so a double click on Play would end the session.
   */
  private characterRequest: CharacterRequest | undefined;
  /** Whether the player asked to leave the game and the list that answers has not arrived. */
  private leaving = false;
  /**
   * The join that waits for the models round where the player will stand (`settleJoin`): the choice of a
   * character, or a resume. A dreamer in the world is open to attack, so none joins while their player would
   * still wait for those models.
   */
  private joining: { join: () => void } | undefined;
  /** The dreamer last prepared, by their character's id (`prepareCharacter`). */
  private beforePlayer: string | undefined;
  /** Bumped by every explicit authentication, so a resume scheduled before it cannot still fire. */
  private authGeneration = 0;
  private chatLines: ChatLine[] = [];
  /** The dreamer the chat lines are of, whom a dropped connection does not forget. */
  private playedId: string | undefined;
  /** How many chat lines there were as the connection last went. Those after them are the next login's, whoever it plays. */
  private linesAtDrop = 0;

  constructor(options: ConnectionControllerOptions) {
    this.transport = options.transport;
    this.renderSurface = options.renderSurface ?? noopRenderSurface;
    this.sessionStore = options.sessionStore ?? new SessionStore();
    this.registry = options.registry ?? bundledModelRegistry();
    this.resolveURL = options.resolveURL ?? (() => '/ws');
    this.maxResumeRetries = options.maxResumeRetries ?? 3;
    this.locale = options.locale ?? 'en';
    this.wallNow = options.wallNow ?? (() => Date.now());
  }

  /**
   * Whether the loading cover hides the world: the player's own body placed in the space and not yet
   * drawn in all they wear, or what they could see round them still to come, so on entering they never
   * see themselves undressed or the place bare.
   */
  get loadingCovered(): boolean {
    return this.coverStands && !this.entryDrawn;
  }

  private get coverStands(): boolean {
    return this.cover === 'placed' || this.cover === 'raised';
  }

  private get entryDrawn(): boolean {
    return this.renderSurface.ownBodyDressed() && this.renderSurface.surroundingsDrawn();
  }

  /**
   * Lowers the cover once the player's own body and what stands round them are drawn, and raises it
   * again over a player walking up to an obstacle whose model is still to come, which only a slow
   * connection lets happen. In a fight (`inFight`) a cover raised again comes down and none is raised,
   * since the fight would go on behind it. Called each frame, since no frame from the server says a body
   * is dressed or a model is here.
   */
  settleLoadingCover(inFight: boolean): void {
    if (this.cover === 'raised' && inFight) this.cover = 'down';
    else if (this.coverStands && this.entryDrawn) this.cover = 'down';
    else if (this.cover === 'down' && this.inWorld && !inFight && this.renderSurface.unseenObstacleNear()) this.cover = 'raised';
  }

  get chatHistory(): readonly ChatLine[] {
    return this.chatLines;
  }

  /**
   * Structured append, so the locale is resolved at render time rather than baked in here.
   *
   * The history is bounded. Every append triggers a full scrollback rebuild in the DOM
   * (`renderChat` replaces the whole subtree), so an unbounded history makes the cost per message
   * grow with the session — and chat is peer-driven with no server-side rate limit, so one
   * scripted client sending in a loop would otherwise lock up every other player's tab.
   */
  appendChat(line: ChatLine): void {
    this.chatLines.push(line);
    if (this.chatLines.length > MAX_RETAINED_CHAT_LINES) {
      this.chatLines.splice(0, this.chatLines.length - MAX_RETAINED_CHAT_LINES);
    }
    this.onChatLinesChanged?.();
  }

  onChatLinesChanged: (() => void) | undefined;

  /**
   * Opens a connection. Explicitly supplied credentials always win; a stored session token is
   * redeemed only on a credential-free resume. State is set before the transport starts so the
   * server's immediate `hello` cannot race the assignment.
   *
   * The precedence matters and is not cosmetic. Preferring the token would mean that on a shared
   * browser, someone typing *their own* email and password gets signed into whoever last ticked
   * "Remember password" — their credentials never reach the wire, and the card they land on lists
   * the other account's characters. So an explicit login also clears the store: the
   * user just told us which account they want, and leaving a foreign token behind would hijack the
   * next login too.
   *
   * The clear is **unconditional**, not gated on `rememberMe`. Gating it there would leave the store
   * populated in exactly the case where a foreign token is most dangerous: tick "Remember password",
   * mistype your own password, and nothing clears it — the failure branch below only clears while
   * resuming — so the next reload redeems the previous user's token and signs you in as them. Ticking
   * the box asks for *this* account to be remembered, which is a replacement, not an addition. There
   * is nothing to lose by clearing early: a successful login's `sessionToken` frame repopulates the
   * store moments later, and if issuance fails there is no session worth remembering anyway.
   *
   * An explicit login is **authoritative** over every other authentication input, not just the
   * token. It abandons whatever attempt is already in flight rather than being dropped, and it sets
   * all three inputs — credentials, stored token, queued registration — from the intent it was
   * handed. That is why authentication arrives as one `AuthIntent` rather than as fields the caller
   * assigns beforehand: a field survives the teardown and is read first by `sendAuth`, so an
   * ordinary login could otherwise inherit a registration form it never queued and create an account
   * instead of signing in. A single tagged intent makes that unrepresentable rather than merely
   * unreachable. Only a `resume` intent may no-op on a live connection.
   *
   * The reachable case is not exotic: the `alreadyLoggedIn` resume retry repaints the DOM and leaves
   * a focused login card over a resuming session, and canceling the registration overlay returns to
   * that same card without ending the socket. Both leave a user typing credentials into a form while
   * this method's state guard is closed.
   */
  connect(intent: AuthIntent): void {
    if (intent.kind === 'resume') {
      if (this.connectionState !== 'disconnected') {
        // A registration queued while a socket was already open must not ride out the next hello
        // and silently re-issue, so the pending form is dropped rather than held.
        this.pendingRegistration = undefined;
        return;
      }
      this.resumingWithToken = this.sessionStore.load()?.token;
    } else {
      if (this.connectionState !== 'disconnected') this.teardown();
      // Derived here rather than by the caller, so a registration cannot reach the wire without the
      // credentials it authenticates with — the two travel as one intent or not at all.
      this.credentials = intent.kind === 'register' ? { email: intent.form.email, password: intent.form.password, rememberMe: false } : intent.credentials;
      this.pendingRegistration = intent.kind === 'register' ? intent.form : undefined;
      this.sessionStore.clear();
      this.resumingWithToken = undefined;
      // Retires any resume still scheduled. A pending retry fires credential-free, which drops the
      // queued registration — so without this an explicit login or sign-up landing inside the
      // retry window has its own authentication input erased by an attempt it superseded.
      this.authGeneration += 1;
    }
    // Not reset here: `scheduleResume` re-enters through this method, so zeroing the counter on
    // every attempt would make the `alreadyLoggedIn` retry budget unreachable and the client would
    // reconnect forever. `beginSession` is the one entry point that zeroes it; `register` goes
    // straight to `connect` and deliberately does not.
    this.connectionState = 'awaitingHello';
    this.transport.connect(this.resolveURL(), (event) => this.handleTransportEvent(event));
  }

  /**
   * Starts a fresh connection attempt from a user action, resetting the bounded-retry budget.
   *
   * Separate from `connect` because the retry path re-enters `connect` itself: a reset inside
   * `connect` is a reset on every retry, which is the same as no bound at all.
   */
  beginSession(intent: AuthIntent = { kind: 'resume' }): void {
    this.resumeAttempts = 0;
    this.sessionStatus = undefined;
    this.connect(intent);
  }

  /** Resumes from a stored token with no typed credentials, e.g. on page load after a refresh. */
  resumeStoredSession(): boolean {
    const session = this.sessionStore.load();
    if (session === undefined) return false;
    // Held from here on, so leaving the game while the models load forgets the token as it does in the world.
    this.resumingWithToken = session.token;
    this.joinOncePrepared(this.sessionStore.dreamer(), () => this.beginSession({ kind: 'resume' }));
    return true;
  }

  /** Whether the player waits for the models round where they will stand before they join. */
  get awaitingModels(): boolean {
    return this.joining !== undefined;
  }

  /** Joins once what the player will see as the dreamer is here, at once where nothing is known of them. */
  private joinOncePrepared(dreamer: JoiningDreamer | undefined, join: () => void): void {
    this.renderSurface.prepareJoin(dreamer, true);
    this.joining = { join };
    this.settleJoin();
  }

  /** Sends the join that waits for its models once they are here. Called each frame, since no frame from the server says a model is here. */
  settleJoin(): void {
    if (this.joining === undefined || !this.renderSurface.joinPrepared()) return;
    const { join } = this.joining;
    this.joining = undefined;
    join();
  }

  /** Keeps where the player stands, and in what, beside their remembered session, for the next resume to load the models before it joins. */
  rememberDreamer(): void {
    const self = this.selfId === undefined ? undefined : this.entities.get(this.selfId);
    if (!this.inWorld || self?.people === undefined || this.world === undefined || this.heldToken === undefined || !this.sessionStore.holds(this.heldToken))
      return;
    const outfit = (self.outfit ?? []).filter((piece): piece is ItemPiece => piece.baseId !== undefined);
    this.sessionStore.saveDreamer({ people: self.people, outfit, place: { spaceId: this.world.spaceId, ...self.position } });
  }

  /**
   * Opens a connection that authenticates by creating the account rather than logging in. The
   * credentials are pre-filled from the same form so the login overlay the `ok` path returns to
   * is already populated.
   */
  register(form: RegistrationForm): void {
    this.sessionStatus = undefined;
    this.connect({ kind: 'register', form });
  }

  /**
   * Drops everything this client holds *about the departing player*: the stored token while it is
   * the one this connection holds or resumes with (see `SessionStore.holds`), the typed
   * credentials, any queued registration, the chat scrollback and display name, and — through
   * `onSessionIdentityEnded` — both credential forms' own field values.
   *
   * One method rather than a clear per call site, because these surfaces outlive the connection by
   * design and each has a different lifetime: `sessionStore` is persistent, `credentials` survives
   * a teardown so a reconnect can re-authenticate, and the form fields live as long as the page.
   * A surface missed here is not visible in the UI — the next person sees a login card that looks
   * empty of session state while `sendAuth` still has enough to authenticate as the last one.
   *
   * The scrollback belongs here and not in `teardown`, and the distinction is the whole reason
   * these are two methods. Ending a *session identity* is deliberate — Log Out, or a revoke
   * from the server — and the next person at a shared browser must not read the previous player's
   * conversation once they log in. A teardown is not deliberate: it also covers a dropped
   * connection, whose `connectionLost` line the player who logs back in still finds there.
   */
  private endSessionIdentity(): void {
    const ownToken = this.heldToken ?? this.resumingWithToken;
    if (ownToken !== undefined) this.sessionStore.forget(ownToken);
    this.credentials = undefined;
    this.pendingRegistration = undefined;
    this.resumingWithToken = undefined;
    this.heldToken = undefined;
    this.forgetDreamer();
    this.sessionStatus = undefined;
    this.onSessionIdentityEnded?.();
  }

  /**
   * What one dreamer said, heard, and was called, which the next one played starts without. It goes as the
   * player leaves them, or, after a dropped connection, as another dreamer joins, since the same one coming
   * back finds it all. A resume may join another: a second tab may have stored another account's token, or
   * another dreamer may have been played last elsewhere.
   */
  private forgetDreamer(saidSince: ChatLine[] = []): void {
    this.chatLines = saidSince;
    this.selfDisplayName = '';
    this.playedId = undefined;
    this.onDreamerForgotten?.();
    this.onChatLinesChanged?.();
  }

  /** What the interface keeps of one dreamer that the controller cannot reach, a line typed and not sent. */
  onDreamerForgotten: (() => void) | undefined;

  /**
   * Leave Game: out of the world and back on Your Dreamers, still logged in, on the same connection. The
   * screen comes at once and the list with the server's answer, once the dreamer is saved. The request
   * goes last, since the server takes no frame of the world's after it. Before the login is answered
   * there is no account to choose a dreamer of, so a resume given up that early logs out.
   */
  leaveGame(): void {
    if (this.connectionState !== 'attached' && this.connectionState !== 'awaitingEnterSpace') {
      this.logOut();
      return;
    }
    this.forgetWorld();
    this.forgetDreamer();
    this.leaving = true;
    this.connectionState = 'awaitingEnterSpace';
    this.transport.send({ tag: 'leaveGame', payload: {} });
    this.renderSurface.showSplash();
    this.onSplashShown?.();
    this.presentedOverlay = { kind: 'characters' };
  }

  /** Log Out: revoke the token server-side, then drop every credential and tear down. */
  logOut(): void {
    const held = this.heldToken;
    // Both post-login states, not `attached` alone. The server accepts `revokeSession` from the moment the
    // connection is registered, and Log Out stands on Your Dreamers, before any `enterSpace`. Gating on
    // `attached` alone would skip the revoke there while still clearing the store below — leaving a token
    // that stays redeemable for its full lifetime with nothing left to revoke it.
    const canRevoke = this.connectionState === 'attached' || this.connectionState === 'awaitingEnterSpace';
    if (held !== undefined && canRevoke) {
      this.transport.send({ tag: 'revokeSession', payload: { token: held } });
    }
    // Cleared regardless of whether the revoke was sent or landed. A UI that still claimed a
    // session after a failed revoke would be lying about state it cannot observe.
    //
    // Logging out before the connection is registered leaves the row alive server-side until it
    // expires, because the server protocol-error-closes a `revokeSession` sent that early. Keeping
    // the token to revoke later was considered and rejected: it would mean an explicit Log Out did
    // not log the player out, which is a worse failure than an unreferenced row. The dropped copy
    // was the only one in existence, so nothing can redeem it — the cost is a stale row that
    // `CheckpointService`'s expiry sweep collects, not a live credential.
    this.endSessionIdentity();
    this.teardown();
    this.renderSurface.showSplash();
    this.onSplashShown?.();
    this.presentedOverlay = { kind: 'login' };
  }

  /** Whether the card waits for the server's answer to a request, or for its list, so its buttons hold still. */
  get awaitingCharacterAnswer(): boolean {
    return this.characterRequest !== undefined || this.leaving;
  }

  createCharacter(name: string, people: People): void {
    this.sendCharacterRequest('create', { tag: 'createCharacter', payload: { name, people } });
  }

  /** The dreamer the player has before them on Your Dreamers is likely played next, so what they will see loads while the player looks at them. */
  prepareCharacter(characterId: string | undefined): void {
    this.beforePlayer = characterId;
    this.renderSurface.prepareJoin(
      this.characters?.find(({ id }) => id === characterId),
      false,
    );
  }

  /** Asks to join as the character once what they will see there is here. The card holds still meanwhile, as for any request. */
  selectCharacter(characterId: string): void {
    if (this.characters === undefined || this.characterRequest !== undefined) return;
    this.characterRequest = 'select';
    this.joinOncePrepared(
      this.characters.find(({ id }) => id === characterId),
      () => this.transport.send({ tag: 'selectCharacter', payload: { characterId } }),
    );
    this.onCharacterRequestSent?.();
  }

  deleteCharacter(characterId: string): void {
    this.sendCharacterRequest('delete', { tag: 'deleteCharacter', payload: { characterId } });
  }

  /** Sent only from the card, the one state the server accepts the verbs in, and one at a time. */
  private sendCharacterRequest(request: CharacterRequest, message: SomnioMessage): void {
    if (this.characters === undefined || this.characterRequest !== undefined) return;
    this.characterRequest = request;
    this.transport.send(message);
    this.onCharacterRequestSent?.();
  }

  /** Fires when the card's request goes out, so its buttons hold still until the answer. */
  onCharacterRequestSent: (() => void) | undefined;

  /** Reports the server's answer to the card's request, for the card or the New Dreamer form to say. */
  onCharacterOutcome: ((request: CharacterRequest, result: CharacterResult) => void) | undefined;

  /**
   * Ends every other browser's remembered session, and every copy of this one's. The server replaces
   * the token this connection holds and sends the new one as a `sessionToken` before its answer.
   * Sent only while attached, the one place the game menu offers it.
   */
  logOutOtherBrowsers(): void {
    if (this.connectionState !== 'attached') return;
    this.transport.send({ tag: 'revokeOtherSessions', payload: {} });
  }

  onOtherSessionsChanged: (() => void) | undefined;

  /** Fires each time the splash replaces the world, so the owner can start over what plays on it. */
  onSplashShown: (() => void) | undefined;

  setChatInputFocused(focused: boolean): void {
    this.isChatInputFocused = focused;
    if (focused) this.onGateClosed?.();
  }

  /**
   * Hook the input layer installs to let go of a held press when the chat input takes focus.
   * Routing focus through this method, rather than letting the DOM own a local flag, keeps focus
   * gain letting go on the production path.
   */
  onGateClosed: (() => void) | undefined;

  private handleTransportEvent(event: GameplayTransportEvent): void {
    switch (event.kind) {
      case 'message':
        this.dispatch(event.message);
        return;
      case 'connectFailed':
        this.reportSessionFailure({ kind: 'serverUnreachable' });
        this.endSessionWithRecovery();
        return;
      case 'decodeFailed':
        this.reportSessionFailure({ kind: 'errorCode', code: String(event.error) });
        this.endSessionWithRecovery();
        return;
      case 'unexpectedBinaryFrame':
        this.reportSessionFailure({ kind: 'errorCode', code: 'unexpected_binary_frame' });
        this.endSessionWithRecovery();
        return;
      case 'peerEOF':
        this.reportSessionFailure({ kind: 'connectionLost' });
        this.endSessionWithRecovery();
        return;
      default:
        assertNever(event, 'transport event');
    }
  }

  /**
   * Authentication and session frames belong here; gameplay frames are forwarded to
   * `onGameplayMessage`. Splitting ownership explicitly is what keeps a tag from ending up
   * owned by neither half.
   */
  onGameplayMessage: ((message: GameplayMessage) => void) | undefined;

  dispatch(message: SomnioMessage): void {
    // A client-only tag arriving inbound is a hard error.
    if (isClientOnlyMessage(message)) {
      this.reportSessionFailure({ kind: 'errorCode', code: 'client_only_tag' });
      this.endSessionWithRecovery();
      return;
    }

    if (this.leaving && !HEARD_WHILE_LEAVING.has(message.tag)) return;

    switch (message.tag) {
      case 'hello':
        this.handleHello(message.payload.protocolVersion);
        return;
      case 'loginResult':
        this.handleLoginResult(message.payload.result);
        return;
      case 'registerResult':
        this.handleRegisterResult(message.payload.result);
        return;
      case 'characters':
        this.handleCharacters(message.payload.characters);
        return;
      case 'characterResult':
        this.handleCharacterResult(message.payload.result);
        return;
      case 'sessionToken': {
        // Taken only when this client asked for one at login, or in place of the token this
        // connection holds, which Log Out Other Browsers replaces. Saving whatever arrives would let
        // a future issuance change — or a compromised server — plant a 30-day credential on a
        // machine whose user deliberately left "Remember password" unticked.
        const replaced = this.heldToken;
        if (replaced === undefined && this.credentials?.rememberMe !== true) return;
        this.heldToken = message.payload.token;
        // A replacement is saved only over its own token: another tab may since have stored another
        // account's, which this one must not sign that tab's next visit out of.
        if (replaced !== undefined && !this.sessionStore.holds(replaced)) return;
        // Reported rather than swallowed: the player asked to be remembered, and a storage refusal is
        // otherwise discovered only on the next visit, as an unexplained login form. The line is a
        // *report*, not a failure — the session itself is fine, which is why nothing here tears down.
        if (!this.sessionStore.save(message.payload.token, message.payload.expiresInSeconds)) {
          this.appendChat({ kind: 'credentialSaveFailed' });
        }
        return;
      }
      case 'sessionRevoked':
        // The server has retired this token, so the identity it authenticated is over here too —
        // the same surfaces `logOut` drops, for the same reason.
        this.endSessionIdentity();
        return;
      case 'otherSessions':
        this.otherSessionCount = message.payload.count;
        this.onOtherSessionsChanged?.();
        return;
      case 'otherSessionsRevoked':
        // Unlike `sessionRevoked`, the identity here stays: this connection's token was replaced, not ended.
        if (message.payload.revoked) {
          this.otherSessionCount = 0;
          this.onOtherSessionsChanged?.();
        }
        this.appendChat(message.payload.revoked ? { kind: 'loggedOutOtherBrowsers', count: message.payload.count } : { kind: 'logOutOtherBrowsersFailed' });
        return;
      case 'enterSpace':
        this.handleEnterSpace(message.payload);
        return;
      case 'sector':
        this.handleSector(message.payload);
        return;
      case 'placements':
        this.handlePlacements(message.payload);
        return;
      case 'entity':
        this.handleEntity(message);
        return;
      case 'leave':
        this.handleLeave(message.payload);
        return;
      case 'condition':
        this.handleCondition(message.payload.entityId, message.payload.condition);
        return;
      case 'levelUp':
        this.handleLevelUp(message.payload.entityId, message.payload.level);
        return;
      case 'outfit':
        this.handleOutfit(message.payload.entityId, message.payload.outfit);
        return;
      case 'posture':
        this.handlePosture(message.payload);
        return;
      case 'moves':
      case 'correction':
      case 'doorRefused':
      case 'serverSay':
      case 'energy':
      case 'inventory':
      case 'goods':
      case 'chest':
      case 'loot':
      case 'lootGone':
      case 'progression':
      case 'noExperience':
      case 'fight':
      case 'quests':
      case 'questOffer':
      case 'questShared':
      case 'questShareAnswer':
      case 'bountiesRanOut':
      case 'seenGround':
      case 'blow':
      case 'blowFlung':
      case 'raising':
      case 'handling':
      case 'mend':
      case 'landed':
      case 'poolOfLight':
      case 'firework':
      case 'vitals':
      case 'nearbyVitals':
      case 'threat':
      case 'hunters':
      case 'effects':
      case 'ability':
      case 'cooldowns':
      case 'sensed':
      case 'tide':
      case 'telegraph':
      case 'budOutcome':
      case 'bossMoment':
      case 'notice':
      case 'emoted':
      case 'moved':
      case 'held':
      case 'followed':
      case 'placed':
      case 'adminSay':
        this.onGameplayMessage?.(message);
        return;
      default:
        // Exhaustiveness guard: a TypeScript switch silently ignores an unhandled tag without this.
        assertNever(message, 'inbound dispatch');
    }
  }

  private handleHello(protocolVersion: number): void {
    if (this.connectionState !== 'awaitingHello') {
      this.reportSessionFailure({ kind: 'errorCode', code: 'unexpected_hello' });
      this.endSessionWithRecovery();
      return;
    }
    // Strict equality: a bump rejects clients rather than degrading
    // them, so a newer *or* older server is a rejection.
    if (protocolVersion !== SOMNIO_PROTOCOL_CONSTANTS.helloVersion) {
      const skew: VersionSkew = protocolVersion > SOMNIO_PROTOCOL_CONSTANTS.helloVersion ? 'clientOutdated' : 'serverOutdated';
      this.teardown();
      this.presentedOverlay = { kind: 'updateRequired', skew };
      return;
    }
    this.connectionState = 'awaitingLoginResult';
    this.sendAuth();
  }

  private sendAuth(): void {
    // Registration outranks both other paths, and the token especially: a stored token
    // authenticates an account that by definition does not exist yet, so redeeming one here would
    // answer `badCredentials` and the account would never be created. This ordering is the only
    // thing that decides it.
    const registration = this.pendingRegistration;
    if (registration !== undefined) {
      this.transport.send({ tag: 'register', payload: registration });
      return;
    }
    // Safe above the credentials branch only because `connect` clears `resumingWithToken` whenever
    // it was handed explicit credentials — the token is set solely on the credential-free resume
    // path. Setting it unconditionally here would make a typed login redeem a stored token instead.
    if (this.resumingWithToken !== undefined) {
      this.transport.send({ tag: 'redeemSession', payload: { token: this.resumingWithToken, locale: this.locale } });
      return;
    }
    const credentials = this.credentials;
    if (credentials === undefined) {
      this.teardown();
      this.presentedOverlay = { kind: 'login' };
      return;
    }
    this.transport.send({
      tag: 'login',
      payload: {
        email: credentials.email,
        password: credentials.password,
        // Request-gated: omitted entirely unless the user opted in, which is what keeps the
        // server from volunteering a new tag to a client that never asked for one.
        ...(credentials.rememberMe ? { requestSessionToken: true } : {}),
        locale: this.locale,
      },
    });
  }

  private handleLoginResult(result: LoginResult): void {
    switch (result) {
      case 'ok':
        this.connectionState = 'awaitingEnterSpace';
        if (this.resumingWithToken !== undefined) this.heldToken = this.resumingWithToken;
        return;
      case 'alreadyLoggedIn':
        this.handleAlreadyLoggedIn();
        return;
      case 'badCredentials': {
        // Expired, unknown, and revoked tokens are all reported as bad credentials, so a
        // probing client learns nothing about which. Forget the token resumed with and fall back
        // to the password form.
        const resumedWith = this.resumingWithToken;
        if (resumedWith !== undefined) {
          this.sessionStore.forget(resumedWith);
          this.resumingWithToken = undefined;
        }
        // The *client* does know which case this was, even though the server deliberately does not
        // say: a rejection during a resume is a dead token, not a wrong password. Reporting
        // "Bad credentials." there would tell a returning player their password is wrong when they
        // never typed one.
        this.reportSessionFailure(resumedWith !== undefined ? { kind: 'sessionExpired' } : { kind: 'badCredentials' });
        this.teardown();
        this.presentedOverlay = { kind: 'login' };
        return;
      }
      case 'throttled':
        // Only a typed login is throttled, so there is no stored token to drop. The password may
        // well be right, so the line says to wait rather than that it is wrong.
        this.reportSessionFailure({ kind: 'throttled' });
        this.teardown();
        this.presentedOverlay = { kind: 'login' };
        return;
      default:
        assertNever(result, 'login result');
    }
  }

  /**
   * Every outcome ends the socket — the account either exists now or does not, and either way this
   * connection has nothing left to authenticate. Only `ok` returns to the login overlay; the
   * failures leave the registration overlay up so the form can be corrected or sent again in place.
   */
  private handleRegisterResult(result: RegisterResult): void {
    this.pendingRegistration = undefined;
    this.teardown();
    switch (result) {
      case 'ok':
        this.presentedOverlay = { kind: 'login' };
        break;
      case 'emailExists':
      case 'failure':
      case 'throttled':
        break;
      default:
        assertNever(result, 'register result');
    }
    this.onRegistrationOutcome?.(result);
  }

  /**
   * Shows the card. The list arrives after a password login, after a resume that joined no character,
   * as the player leaves the game, and ahead of the `ok` of a create or a delete. Presenting the card
   * closes the form or confirmation the request came from. A resume left before its own list arrived is
   * sent two, and the second, which answers nothing, leaves whatever stands over the card by then.
   */
  private handleCharacters(characters: readonly CharacterSummaryMessage[]): void {
    const answers = this.leaving || this.characterRequest !== undefined;
    this.leaving = false;
    this.characters = characters;
    const over = this.presentedOverlay?.kind;
    if (answers || (over !== 'newCharacter' && over !== 'deleteCharacter')) this.presentedOverlay = { kind: 'characters' };
  }

  /** A chosen character answers with its `enterSpace` instead, so a select is answered here only when it failed. */
  private handleCharacterResult(result: CharacterResult): void {
    const request = this.characterRequest;
    if (request === undefined) return;
    this.characterRequest = undefined;
    if (request === 'select') this.prepareCharacter(this.beforePlayer);
    this.onCharacterOutcome?.(request, result);
  }

  /**
   * Reports the registration verdict to the overlay layer. It is a hook rather than a rendered
   * chat line because the overlay is where the player is looking.
   */
  onRegistrationOutcome: ((result: RegisterResult) => void) | undefined;

  /**
   * A refresh can open the resumed connection before the previous socket's cleanup has
   * unregistered the account, so login legitimately answers `alreadyLoggedIn` for a moment.
   * A bounded retry rides that out; the alternative — token-authorized session takeover — would
   * add a whole server-side eviction path for a race that resolves itself in milliseconds.
   */
  private handleAlreadyLoggedIn(): void {
    if (this.resumingWithToken !== undefined && this.resumeAttempts < this.maxResumeRetries) {
      this.resumeAttempts += 1;
      this.transport.disconnect();
      this.connectionState = 'disconnected';
      // Announced rather than silent: the retry usually resolves in milliseconds, but when the
      // previous socket is slow to unwind the player is left looking at a dead screen with no idea
      // anything is happening.
      this.reportSessionFailure({ kind: 'reconnecting' });
      this.scheduleResume();
      return;
    }
    this.reportSessionFailure({ kind: 'alreadyLoggedIn' });
    this.teardown();
    this.presentedOverlay = { kind: 'login' };
  }

  /** Says it on the login card, and in the chat too where it ended a session in the world. Any other failure is over once the player gets into the world. */
  private reportSessionFailure(line: ChatLine): void {
    this.sessionStatus = line;
    if (this.connectionState === 'attached') this.appendChat(line);
  }

  /** Overridable so tests drive the retry without real timers. */
  scheduleResume: () => void = () => {
    const generation = this.authGeneration;
    setTimeout(() => {
      if (generation !== this.authGeneration) return;
      this.connect({ kind: 'resume' });
    }, 250);
  };

  /**
   * The first frame of every join, a door transfer included. Everything held about the space
   * being left goes before the new one's sectors and entities start to arrive.
   */
  private handleEnterSpace(payload: EnterSpaceMessage): void {
    if (this.playedId !== undefined && this.playedId !== payload.selfId) this.forgetDreamer(this.chatLines.slice(this.linesAtDrop));
    this.playedId = payload.selfId;
    this.entities.clear();
    this.players = [];
    this.selfId = payload.selfId;
    this.selfPeople = isPeople(payload.people) ? payload.people : undefined;
    this.world = new ClientWorld(payload.spaceId, this.registry, this.walkRasterizer);
    this.renderSurface.enterSpace(this.world);
    this.cover = 'armed';
    this.renderSurface.setClock(payload.worldSeconds);
    this.worldClock = { worldSeconds: payload.worldSeconds, atMs: this.wallNow() };
    this.connectionState = 'attached';
    this.characters = undefined;
    this.characterRequest = undefined;
    this.sessionStatus = undefined;
    this.presentedOverlay = undefined;
    this.onSpaceEntered?.(payload.placementRevision);
  }

  /** Fires as a join begins, with the placement revision the player's reports start from. */
  onSpaceEntered: ((placementRevision: number) => void) | undefined;

  /** The world's time now, run on the wall clock from the last `enterSpace`; `undefined` before the first. */
  worldSecondsNow(): number | undefined {
    return this.worldClock === undefined ? undefined : worldSecondsAt(this.worldClock, this.wallNow());
  }

  private handleSector({ sector, outdoorDoorIds, landLevels }: SectorMessage): void {
    const world = this.world;
    if (world === undefined) return;
    world.addSector(sector, outdoorDoorIds, landLevels);
    const self = this.selfId === undefined ? undefined : this.entities.get(this.selfId);
    if (self !== undefined) world.follow(self.position, this.renderSurface);
    this.onSectorArrived?.();
  }

  /** Placements of a sector as a fight left them, for the world and, where the sector is drawn, on the surface. */
  private handlePlacements({ sector, placements }: PlacementsMessage): void {
    this.world?.changePlacements(sector, placements);
    this.renderSurface.changePlacements(sector, placements);
  }

  /** Fires when a sector arrives, so the owner can mark the fixtures and the things it holds. */
  onSectorArrived: (() => void) | undefined;

  /**
   * Fires as the world is left for good, by every teardown and by Leave Game, so the owner can drop per-session state the controller does not
   * hold — the predictor's clocks and pending door, and the input sampler's held bits.
   */
  onTeardown: (() => void) | undefined;

  /**
   * Fires when a session identity ends, so the owner can drop the credential-bearing surfaces the
   * controller does not hold — the login form's field values and its "Remember password" state.
   * Separate from `onTeardown`, which fires on every transport drop and must leave a retry able to
   * re-authenticate.
   */
  onSessionIdentityEnded: (() => void) | undefined;

  /**
   * Fires when an entity is placed, removed, or driven off, so the owner can drop the glide it was
   * drawing that entity along, and let go of a target no longer there to act on.
   */
  onEntityReset: ((entityId: string) => void) | undefined;

  /** Fires when another dreamer in view leaves it, with the `leave` that said so, which names the door when they took one. */
  onPeerLeft: ((leave: LeaveMessage) => void) | undefined;

  private handleEntity(message: Extract<SomnioMessage, { tag: 'entity' }>): void {
    const payload = message.payload;
    const kind = entityKind(payload.kind, payload.id === this.selfId);
    // The player's own name arrives only on their own `entity` frame; without it their chat lines
    // render with an empty sender.
    if (kind === 'player') this.selfDisplayName = payload.name;
    // A dreamer is drawn in their people's body, and in the placeholder for a people this build does not know.
    // Any other body is its model, a people's when it is one, so an NPC in a people's body is dressed and scaled as a dreamer is.
    const known = payload.people !== undefined && isPeople(payload.people) ? payload.people : undefined;
    const body = payload.kind === 'player' ? (known === undefined ? undefined : peopleBody(this.registry, known)) : payload.characterModelId;
    const people = payload.kind === 'player' || body === undefined ? known : bodyPeople(this.registry, body);
    const entity: ClientEntity = {
      id: payload.id,
      kind,
      characterModelId: body ?? '',
      people,
      name: payload.name,
      radius: payload.radius,
      position: { x: payload.x, z: payload.z },
      facing: heading(payload.facing),
      gait: payload.gait,
      condition: payload.condition,
      level: payload.level,
      service: payload.service,
      outfit: payload.outfit,
      posture: payload.posture,
      rank: payload.rank,
      trait: payload.trait !== undefined && isEliteTraitId(payload.trait) ? payload.trait : undefined,
      named: payload.named !== undefined && isNamedEliteId(payload.named) ? payload.named : undefined,
      ...(payload.ownerId === undefined ? {} : { ownerId: payload.ownerId }),
    };
    this.entities.set(entity.id, entity);
    this.onEntityReset?.(entity.id);
    // The sectors around the player go up before the player does, so the surface reveals the new
    // space with its ground already under the character.
    if (kind === 'player') this.world?.follow(entity.position, this.renderSurface);
    this.renderSurface.placeEntity(entity);
    if (payload.summonedBy !== undefined) this.renderSurface.showSummoned(entity.id);
    // Before the roster push below, whose repaint is what shows the world in place of the splash,
    // or the cover over it while the body is still being dressed.
    if (kind === 'player') {
      this.inWorld = true;
      if (this.cover === 'armed') this.cover = 'placed';
    }
    if (
      (kind === 'peer' || kind === 'player') &&
      !this.players.includes(entity.name) &&
      // The roster dedupes by name while `leave` removes only the name an entity currently carries,
      // so re-announcing one entity under fresh names appends without ever removing, and each
      // append re-runs a collating sort and a full panel rebuild. Occupancy has no legitimate
      // reason to approach the cap.
      this.players.length < MAX_ROSTER_NAMES
    ) {
      this.players.push(entity.name);
      // `numeric` + `sensitivity: 'base'` is the Finder-style collation the roster uses. A bare
      // `localeCompare` is locale-aware but neither numeric nor base-sensitive, so `Held10` would
      // sort before `Held2`.
      this.players.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
      this.onPlayersChanged?.();
    }
  }

  /**
   * Fires whenever the online roster changes.
   *
   * Without it the players panel only refreshes when something *else* forces a render — a chat
   * line, an energy frame — so a peer who joins quietly is missing from the list, and its count
   * footer disagrees with the characters visibly standing there.
   */
  onPlayersChanged: (() => void) | undefined;

  /** The band anyone's health stands in, sent when it changes. Of everyone but the player and the target, it is the only word. */
  private handleCondition(entityId: string, condition: Condition): void {
    const entity = this.entities.get(entityId);
    if (entity === undefined) return;
    const changed = { ...entity, condition };
    this.entities.set(entityId, changed);
    this.renderSurface.updateCondition(entityId, condition);
    if (drivenOff(changed)) this.onEntityReset?.(entityId);
    if (entityId === this.selfId) this.onSelfConditionChanged?.(condition);
    else this.onConditionChanged?.(entityId, condition);
  }

  /** The level a dreamer rose to, sent to everyone who sees them, which shows on them and recolors a target frame framing them. */
  private handleLevelUp(entityId: string, level: number): void {
    const entity = this.entities.get(entityId);
    if (entity === undefined) return;
    this.entities.set(entityId, { ...entity, level });
    this.renderSurface.showLevelUp(entityId);
    this.onLevelUp?.();
  }

  /** Fires after a dreamer in view rose a level. */
  onLevelUp: (() => void) | undefined;

  /** What a dreamer wears and holds, sent when it changes. */
  private handleOutfit(entityId: string, outfit: Outfit): void {
    const entity = this.entities.get(entityId);
    if (entity === undefined) return;
    this.entities.set(entityId, { ...entity, outfit });
    this.renderSurface.updateOutfit(entityId, outfit);
  }

  /** How a dreamer's body stands, sent when it changes: one sent empty is kept as none, as an `entity` frame leaves it out for a dreamer standing with drawn hands. */
  private handlePosture({ entityId, posture: sent, ...seatMove }: PostureMessage): void {
    const entity = this.entities.get(entityId);
    if (entity === undefined) return;
    const posture = Object.keys(sent).length === 0 ? undefined : sent;
    this.entities.set(entityId, { ...entity, posture });
    this.renderSurface.updatePosture(entityId, posture);
    this.onPostureChanged?.(entityId, entity.posture, posture, seatMove);
  }

  /**
   * Fires when anyone's posture changes, with what it was, what it is now, and how the server moved
   * them on or off a seat: for a frame leaving one the index of the entry it stood them up onto, and
   * for the player's own the placement revision and the entry they count as having come from. So the
   * owner can follow the player's own and see a place taken. The frame is the controller's, so it
   * never reaches `onGameplayMessage`.
   */
  onPostureChanged: ((entityId: string, previous: Posture | undefined, next: Posture | undefined, seatMove: SeatMove) => void) | undefined;

  /**
   * Fires when the player's own condition changes, so the owner can act on a fall at once. A
   * fallen dreamer's pools do not recover, so no other frame would come to repaint for.
   */
  onSelfConditionChanged: ((condition: Condition) => void) | undefined;

  /** Fires when the condition of anyone in view but the player changes, after the entity holds it. */
  onConditionChanged: ((entityId: string, condition: Condition) => void) | undefined;

  /**
   * Dropping `leave` leaves departed peers rendered forever, which is why it is called out as
   * an easy tag to miss. A nightmare whose `leave` carries `crumbled` crumbles on screen before it goes, an
   * egg whose `leave` carries `hatched` breaks open and fades, a summon that fed its boss feeds it on
   * screen and fades, and any other nightmare fades out, its lie over, out of view, or gone from the
   * space standing, as a Shade does as it falls or is sent away.
   */
  private handleLeave(leave: LeaveMessage): void {
    const { entityId, leftGame, crumbled, hatched, fedId } = leave;
    if (entityId === this.selfId && leftGame) {
      // The server ended *our* session, so the world on screen is dead. Recovering rather than
      // tearing down bare: this arrives while attached, so a bare teardown would leave the last
      // rendered frame up with Esc inert and only a reload as the way out.
      this.endSessionWithRecovery();
      return;
    }
    const leaving = this.entities.get(entityId);
    if (leaving === undefined) return;
    this.entities.delete(entityId);
    this.onEntityReset?.(entityId);
    if (crumbled === true) this.renderSurface.crumbleEntity(entityId);
    else if (hatched === true) this.renderSurface.hatchEntity(entityId);
    else if (fedId !== undefined) this.renderSurface.feedEntity(entityId, fedId);
    else if (leaving.kind === 'monster' || leaving.kind === 'summon') this.renderSurface.fadeEntity(entityId);
    else this.renderSurface.removeEntity(entityId);
    if (leaving.kind === 'peer') {
      this.players = this.players.filter((name) => name !== leaving.name);
      this.onPlayersChanged?.();
      // A peer walking out of view or through a door leaves with `leftGame: false`; only a real
      // disconnect is a "left the game" event.
      if (leftGame) this.appendChat({ kind: 'left', playerName: leaving.name });
      this.onPeerLeft?.(leave);
    }
  }

  /**
   * Ends a session that failed on its own, leaving the player somewhere they can act.
   *
   * `teardown` alone is not enough for a *terminal* failure. Once attached there is no overlay up,
   * so a bare teardown leaves the last frame of a dead world on screen with no dialog — and Esc is
   * deliberately inert while disconnected, because a game menu whose Resume button leads nowhere is
   * worse than none. The player's only way out would be reloading the page.
   *
   * The browser presents the login overlay directly rather than routing through the game menu: it is
   * the same surface `logOut` and the `alreadyLoggedIn` retry already use, so this needs no new
   * UI, and the splash replaces the frozen world behind it. A cause the caller reported first shows
   * on that card.
   */
  private endSessionWithRecovery(): void {
    this.teardown();
    // The forms have to be emptied too, not just the in-memory credentials. This path returns the
    // player to the login card without any action on their part — a server restart is enough — and
    // `clearCredentialForms` is what keeps the departing player's password from sitting in a
    // `type="password"` input for whoever opens that card next on a shared browser. `logOut` and
    // `sessionRevoked` reach it through `endSessionIdentity`; the failure paths did not.
    this.onSessionIdentityEnded?.();
    this.renderSurface.showSplash();
    this.onSplashShown?.();
    this.presentedOverlay = { kind: 'login' };
  }

  /** Drops the world and everything in it, whether the connection goes with it or the player goes back to choose a dreamer. */
  private forgetWorld(): void {
    this.onTeardown?.();
    this.inWorld = false;
    this.cover = 'down';
    this.entities.clear();
    this.players = [];
    this.selfId = undefined;
    this.selfPeople = undefined;
    this.world = undefined;
    this.worldClock = undefined;
    this.characters = undefined;
    this.characterRequest = undefined;
    this.joining = undefined;
    this.renderSurface.prepareJoin(undefined, false);
  }

  private teardown(): void {
    this.transport.disconnect();
    this.linesAtDrop = this.chatLines.length;
    this.forgetWorld();
    this.connectionState = 'disconnected';
    this.leaving = false;
    this.otherSessionCount = 0;
    this.resumingWithToken = undefined;
    this.heldToken = undefined;
    // Cleared here, not only on `connect`'s early-return branch — that branch runs only when a
    // socket was already open, i.e. never after a teardown. Left set, a registration submitted
    // against an unreachable server survives to the next login and re-issues `register` instead,
    // answering `emailExists` for an account the player already has.
    //
    // The credentials go with it — for a login as much as a registration. On a `register` intent
    // both are derived from one form by `connect` and only mean anything together, so dropping the
    // form alone leaves `sendAuth` holding credentials for an account that does not exist. But the
    // login case is worse rather than milder: a `resume` intent is documented credential-free, and
    // `sendAuth` falls back to whatever `credentials` still holds, so a pair surviving a teardown
    // makes the next resume silently re-authenticate as the departing player. The `updateRequired`
    // card's only control is "Try Again", which is exactly that resume — on a shared machine the
    // next person clicks one button and lands in the previous player's account. Clearing
    // unconditionally makes both cases fall to the credential-free branch and the login card.
    this.credentials = undefined;
    this.pendingRegistration = undefined;
  }
}

/** Wire entity kind plus "is this us" to a render kind: another player is a `peer`. */
function entityKind(kind: EntityKind, isSelf: boolean): WorldEntityKind {
  switch (kind) {
    case 'player':
      return isSelf ? 'player' : 'peer';
    case 'npc':
      return 'npc';
    case 'monster':
      return 'monster';
    case 'summon':
      return 'summon';
    default:
      // Exhaustive rather than falling through to `monster`: an added wire kind reaching an
      // unguarded fallback here would silently render as a monster — no name plaque, monster
      // collision, monster speech routing — with every suite green.
      return assertNever(kind, 'entity kind');
  }
}
