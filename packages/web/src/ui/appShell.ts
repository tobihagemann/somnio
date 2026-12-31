import {
  MOVE_ALLOWANCE_SECONDS,
  OUTDOOR_SPACE_ID,
  bundledModelRegistry,
  bundledSoundRegistry,
  clamp,
  heading,
  hourOfDay,
  isMoveKind,
  pointAhead,
  poolShare,
  sunIsUp,
} from '@somnio/core';
import type { AbilityId, Point } from '@somnio/core';
import { ConnectionController, GameplaySession, MAX_TICK_ELAPSED_MS, TAP_SLOP_PX } from '@/client';
import type { CharacterRequest, OverlayKind, ServiceCarrier } from '@/client';
import { assertNever } from '@somnio/protocol';
import type { CharacterResult, RegisterResult, SeatRef, Service } from '@somnio/protocol';
import { GameplayTransport, browserSocketFactory, resolveGameplayURL } from '@/transport';
import type { GameplaySocketFactory } from '@/transport';
import type * as THREE from 'three';
import { MAX_TICK_DELTA } from '@/scene/animation';
import { scaleForZoomFactor, worldMovement } from '@/scene/cameraRig';
import { turnShares } from '@/scene/dayNightSun';
import { DETAIL_STEPS, DetailGovernor } from '@/scene/detail';
import { WorldScene, createWorldRenderer, sizeWorldRenderer, watchViewport } from '@/scene/worldScene';
import type { PressTarget } from '@/scene/worldScene';
import { paintBubbles } from '@/scene/bubbleLayer';
import { LIVE_PORTRAIT_SLOTS, PORTRAIT_SLOTS, portraitViewport, visiblePart } from '@/scene/portraits';
import type { LivePortraitSlot, PageRect, PortraitSlot } from '@/scene/portraits';
import { HttpModelAssets } from '@/scene/modelAssets';
import { ModelPlan } from '@/scene/modelPlan';
import { canvasWidthMeasurer } from '@/scene/speechBubbleText';
import { SplashDirector } from '@/splash/director';
import { DreamerStage } from '@/splash/dreamerStage';
import { committedSectors } from '@/splash/sectors';
import { BUTTON_CUES, SoundEngine, VISIBILITY_FADE_SECONDS } from '@/audio/soundEngine';
import { PlaceSound, TITLE } from '@/audio/placeSound';
import { GameSounds } from '@/audio/gameSounds';
import { readSoundSettings, writeSoundSettings } from '@/audio/soundSettings';
import type { SoundSettings } from '@/audio/soundSettings';
import { catalogTables, currentLocale, renderChatLine, resolveLocale, setLocale, t } from '@/i18n';
import { soundButtons } from './buttonSounds';
import { EdgeCursor } from './edgeCursor';
import { cursorFor, hideFist, preloadCursors, showFist } from './cursors';
import type { CursorName } from './cursors';
import { FallenNotice } from './fallenNotice';
import { FallVeil } from './fallVeil';
import { followKeyboard } from './keyboardInset';
import { LoadingCover, LoadingNote } from './loadingCover';
import { PortraitHoles } from './portraitHoles';
import type { PortraitPlace } from './portraitHoles';
import { QuestOfferPrompt } from './questOfferPrompt';
import { followScrollFades } from './scrollFade';
import { SensedMarkers } from './sensedMarkers';
import { FrameStats } from './frameStats';
import type { FramePart } from './frameStats';
import { readDisplaySettings, writeDisplaySettings } from './displaySettings';
import type { DisplaySettings } from './displaySettings';
import { prepareMapMarks } from './mapMarks';
import type { MapState } from './mapPainter';
import { GameHUD, WINDOW_KEYS } from './hud';
import { AUTORUN_KEY, CHAIN_TARGET_KEY, GAZE_LOCK_KEY, PICKUP_KEY, WALK_KEY } from './belt';
import { EMOTE_WHEEL_KEY, EmoteWheel, SHEATHE_KEYS, SIT_KEY, emoteChoices } from './emoteWheel';
import type { EmoteChoice, EmotePlace } from './emoteWheel';
import type { HUDClock, HUDWindowId } from './hud';
import type { NearbyView } from './nearbyFrames';
import type { ScreenPortrait, StageScreen } from './dreamerScreens';
import { BlockingNotices, Overlays } from './overlays';
import { ServicePanel } from './servicePanel';
import type { FramedEntity, FramedTargetOfTarget } from './unitFrames';
import type { Tip } from './hudTooltip';
import { PlaceBand } from './placeBand';
import { placeName } from './placeNames';
import { boardTip, sightTip } from './sightText';
import { screenOccluders, viewportPoint } from './occluders';
import { element, prefersReducedMotion, setHidden } from './dom';

/**
 * The key pressed, in lower case, unless Alt, Ctrl, or Cmd is held with it, since those presses are
 * the browser's or the system's. Shift is no modifier here, so a key held with Shift does what it does alone,
 * but for Tab, which it turns around, and M (`isMutePress`).
 */
function plainKey(event: KeyboardEvent): string | undefined {
  return event.metaKey || event.ctrlKey || event.altKey ? undefined : event.key.toLowerCase();
}

/** Whether a key goes to a control that takes keys itself, as a focused button, a field, or an item row does. */
function onControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, input, select, textarea, [tabindex]') !== null;
}

/** Whether the press is Shift+M, which mutes and unmutes the sound wherever the world or the Options overlay has the keyboard. M alone opens the big map. */
function isMutePress(event: KeyboardEvent): boolean {
  return event.shiftKey && plainKey(event) === 'm';
}

/** The Keyboard Lock API, which Chromium offers and the DOM typings lack. */
interface KeyboardLock {
  lock(codes: readonly string[]): Promise<void>;
  unlock(): void;
}

/** The fullscreen request's keyboard lock, which Firefox and Safari offer and the DOM typings lack. */
type KeyboardLockFullscreenOptions = FullscreenOptions & { keyboardLock?: 'browser' | 'none' };

/** The window a plain key opens and closes, if any. */
function windowOnKey(key: string): HUDWindowId | undefined {
  return (Object.keys(WINDOW_KEYS) as (keyof typeof WINDOW_KEYS)[]).find((id) => WINDOW_KEYS[id].includes(key));
}

/**
 * Composition root: canvas, DOM overlays, controller, session, and every browser-host concern.
 *
 * Those concerns are the reason this file exists as its own layer rather than being folded into the
 * controller: a hidden tab, a lost window focus, Esc colliding with fullscreen, and a resize that
 * must not change how much world is visible are all *host* problems, not gameplay ones.
 */

export interface AppShellOptions {
  container: HTMLElement;
  /** Overridable so a test can force the no-WebGL path. */
  capabilities?: { hasWebGL: boolean };
  /**
   * Skips creating the `WebGLRenderer` and starting the frame loop, while still installing the host
   * handlers. That split is what lets the browser-specific behavior — Esc routing, visibility loss,
   * the resize invariant — be driven headlessly, where no WebGL context can be created at all.
   */
  startRendering?: boolean;
  /**
   * Overridable so a test can drive real wire frames all the way into the DOM. The socket is the
   * right seam for that rather than the controller: an overlay the controller presents correctly but
   * never repaints is only observable in the DOM, so the DOM has to be downstream of the fake.
   */
  socketFactory?: GameplaySocketFactory;
  /** Overridable so a test can hear the game through a fake context, since happy-dom has no Web Audio. */
  createAudioContext?: () => AudioContext | undefined;
}

/**
 * A live WebGL2 context is the only honest test. Feature-detecting the constructor is not enough:
 * `WebGL2RenderingContext` exists in browsers that then refuse to create a context (blocklisted
 * driver, disabled in settings), and the failure mode without this check is a blank black canvas
 * with no explanation.
 *
 * **WebGL2 specifically**, with no WebGL1 fallback arm, because `WebGLRenderer` asks for exactly
 * `'webgl2'` and throws when it cannot get one — three.js dropped its WebGL1 path in r163. Accepting a
 * WebGL1-only host here would pass this gate and then throw out of the `WorldScene` constructor,
 * escaping before any notice could be presented: a blank page and one console line, which is the
 * outcome this function exists to replace.
 */
function detectWebGL(): boolean {
  try {
    return document.createElement('canvas').getContext('webgl2') !== null;
  } catch {
    return false;
  }
}

/** A new audio context, or `undefined` where Web Audio is unavailable, which leaves the game silent. */
function browserAudioContext(): AudioContext | undefined {
  if (typeof AudioContext === 'undefined') return undefined;
  try {
    return new AudioContext();
  } catch {
    return undefined;
  }
}

/** The camera's screen-right along the ground, which its fixed yaw never turns, so a sound is panned by where it is on screen. */
const SCREEN_RIGHT: Point = { x: worldMovement(1, 0).dx, z: worldMovement(1, 0).dz };

/** How often where and in what the player stands is saved for their next resume, besides as they leave the page. */
const DREAMER_SAVED_EVERY_MS = 5000;

/** The presses inside which a browser lets the page start its sound. A touch is activated on its release. */
const UNLOCKING_EVENTS = ['pointerdown', 'pointerup', 'click', 'keydown'] as const;

/** The services whose panel stands the Character window beside it, or gives way to it: a trader buys from the bag, the chest takes from it, and the smith repairs what is worn. */
const BAG_SERVICES: ReadonlySet<Service | undefined> = new Set(['shopkeeper', 'smith', 'chest']);

function pairsWithBag(carrier: ServiceCarrier | undefined): boolean {
  return BAG_SERVICES.has(carrier?.service);
}

/** The pre-login cards, any of which lets the title play once shown. The game menu and the overlays it opens are left out, since a resume at page load shows them over no card. */
const TITLE_CARDS: ReadonlySet<OverlayKind['kind']> = new Set(['login', 'registration', 'characters', 'newCharacter', 'deleteCharacter']);

/** The screen each overlay over the stage shows. The question before a delete leaves the dreamer standing there. */
const STAGE_SCREENS: Partial<Record<OverlayKind['kind'], 'dreamers' | 'newDreamer'>> = {
  characters: 'dreamers',
  newCharacter: 'newDreamer',
  deleteCharacter: 'dreamers',
};

/** How long a finger's tap on a sight shows what it says. */
const SIGHT_SHOWN_MS = 5000;

/** Past this on the page either way, a sight's tip stands by the pointer rather than over all of it. */
const LARGE_SIGHT_PX = 200;

/** What of the land may have a tip. */
type SpeakingTarget = Extract<PressTarget, { kind: 'sight' | 'fixture' }>;

/** A phone held upright, which is asked to turn: a tablet upright has room to play, and a phone on its side plays. */
export const UPRIGHT_PHONE_QUERY = '(pointer: coarse) and (orientation: portrait) and (max-width: 600px)';

/**
 * One wake of a hidden tab's timer walks at most this much time, what the server's allowance holds,
 * so that wake's reports fit it. They arrive together, as a stalled connection's do, so a stall on
 * top of them leaves less room before a correction.
 */
const MAX_CATCH_UP_MS = MOVE_ALLOWANCE_SECONDS * 1000;

/**
 * What the registration overlay says for each failing register result. Thunks rather than
 * constants so `t` runs after the locale resolves, and so each key sits in a literal `t('...')`
 * the catalog test's source scan can find.
 */
const REGISTRATION_ERROR_TEXT: Record<Exclude<RegisterResult, 'ok'>, () => string> = {
  emailExists: () => t('Another account already uses that email.'),
  failure: () => t('Registration failed.'),
  throttled: () => t('Too many attempts. Wait a little before trying again.'),
};

/** A pointer's place on the page, in CSS pixels. */
type PagePoint = Pick<PointerEvent, 'clientX' | 'clientY'>;

function pagePoint({ clientX, clientY }: PagePoint): PagePoint {
  return { clientX, clientY };
}

/** What the New Dreamer form says for each failing result of a create. */
const NEW_CHARACTER_ERROR_TEXT: Record<Exclude<CharacterResult, 'ok'>, () => string> = {
  nameExists: () => t('Another dreamer already has that name.'),
  nameNotAllowed: () => t('That name uses characters Somnio does not allow.'),
  full: () => t('Delete a dreamer to make room for a new one.'),
  failure: () => t('Could not create the dreamer. Try again.'),
};

/** What Your Dreamers says when a dreamer could not be played or deleted. */
const CHARACTER_ERROR_TEXT: Record<Exclude<CharacterRequest, 'create'>, () => string> = {
  select: () => t('Could not enter the world. Try again.'),
  delete: () => t('Could not delete the dreamer. Try again.'),
};

export class AppShell {
  readonly controller: ConnectionController;
  readonly session: GameplaySession;
  readonly scene: WorldScene | undefined;
  /** The reel behind the pre-login screens; there is none without a scene to play it on. */
  readonly splash: SplashDirector | undefined;
  /** The Library behind the screens that choose and make a dreamer, which takes turns with the reel (`drawSplash`). */
  private readonly dreamerStage: DreamerStage | undefined;
  readonly hud: GameHUD;
  readonly servicePanel: ServicePanel;
  /** Where on the page each live portrait is drawn. */
  private readonly portraitPlaces: Record<LivePortraitSlot, HTMLElement>;
  readonly fallenNotice: FallenNotice;
  /** Over the world and the HUD while the player's own body is dressed on entering a space. */
  private readonly loadingCover: LoadingCover;
  private readonly questOfferPrompt: QuestOfferPrompt;
  private readonly sensedMarkers = new SensedMarkers();
  private readonly fallVeil = new FallVeil();
  /** The emotes and the moves on the target, round the cursor while E is held. */
  private readonly emoteWheel: EmoteWheel;
  private readonly edgeCursor: EdgeCursor;
  readonly overlays: Overlays;
  readonly notices: BlockingNotices;
  /** What the last frames cost, for `window.somnio.frameStats()`. */
  readonly frameStats = new FrameStats();

  private readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  /** The speech bubbles, painted over the world and under the panels. */
  private readonly bubbleCanvas: HTMLCanvasElement;
  private bubbleContext: CanvasRenderingContext2D | null = null;
  /** Where each bubble is painted opaque before it is laid on the bubble layer at its opacity. */
  private readonly bubbleScratch: HTMLCanvasElement;
  private bubbleScratchContext: CanvasRenderingContext2D | null = null;
  /** Dims the world under the pre-login screens, or its edges alone over the stage, and keeps the pointer from it. */
  private readonly splashVeil: HTMLElement;
  /** How dark the reel or the stage is between two pictures. */
  private readonly splashDip: HTMLElement;
  private shownDipOpacity = 0;
  /** What lies over the portraits on the screens over the stage: the veil and each panel's own fill. */
  private readonly screenHoles: Record<'veil' | 'dreamers' | 'newDreamer', PortraitHoles>;
  /** What the scene lays out over the canvas, which a portrait covers as its panel does: the speech bubbles and the markers of the sensed fallen. */
  private readonly speechHoles: PortraitHoles;
  /** The wordmark over every pre-login screen, with the line a silent resume reports under it. */
  private readonly splashWordmark: HTMLElement;
  private readonly wordmarkImage: HTMLImageElement;
  private readonly wordmarkStatus: HTMLElement;
  /** Under the wordmark, while a resume waits for the models where the dreamer stands. */
  private readonly resumeLoading: LoadingNote;
  private readonly transport: GameplayTransport;
  readonly sound: SoundEngine;
  readonly placeSound: PlaceSound;
  /** The place each sector lies in, which the place's ambience and music follow. */
  private readonly soundPlaces: Record<string, string>;
  /** The sector the place's sound follows, held across a door until the new space's body is placed. */
  private soundSector: string | undefined;
  /** The volume settings, kept per browser. */
  private soundSettings: SoundSettings;
  /** What of the HUD the player keeps on the screen, kept per browser. */
  private displaySettings: DisplaySettings = readDisplaySettings();
  /** Whether the session's sound plays: from the world first shown to the player until the session ends. */
  private soundLive = false;
  /** Whether the pre-login screens hear the title: once a pre-login card has shown, so a resume at page load, which shows none, hears none. */
  private hearsTitle = false;
  /** The timer that pauses a hidden tab's sound once it has faded out. */
  private soundPause: ReturnType<typeof setTimeout> | undefined;
  /** Where the scene draws a body a sound sounds at. */
  private readonly locateSubject = (subject: string): Point | undefined => this.scene?.groundPositionOf(subject);
  /** Whether the primary pointer is coarse, a finger, which leaves no cursor over the world to face. */
  private readonly coarsePointer: boolean;
  private readonly offersFullscreen: boolean;
  private renderer: THREE.WebGLRenderer | undefined;
  /** Says over the world the name of each place the player enters. */
  private readonly placeBand = new PlaceBand({
    say: (sector, onShown) => this.hud.showPlace(placeName(sector), onShown),
    drop: () => this.hud.dropPlace(),
    cut: () => this.hud.cutPlace(),
  });
  private readonly detail = new DetailGovernor();
  private hoveringHUD = false;
  /** Whether a render pass is running, and whether a call during it asked for one more. */
  private rendering = false;
  private renderAgain = false;
  /** The carrier whose panel the last render pass found open and paired with the bag (`BAG_SERVICES`), and whether it found room for the Character window beside a carrier's open panel, and the panel stepped aside for that window, so the next one sees each change. */
  private lastPairedId: string | undefined;
  private lastBeside = false;
  private lastSteppedAside = false;
  private lastFrameMs: number | undefined;
  /** When a frame last asked to save where and in what the player stands. */
  private dreamerSavedMs = 0;
  /** The timer that ticks the session while the tab is hidden, since a hidden tab draws no frames. */
  private hiddenTicker: ReturnType<typeof setInterval> | undefined;
  /** The timestamp of the last tick that timer ran. */
  private hiddenTickMs = 0;
  /** What of the land a mouse rests on that may say something, and the sight a finger tapped, shown until `untilMs`. */
  private pointedAt: SpeakingTarget | undefined;
  private tappedSight: { on: SpeakingTarget; at: PagePoint | undefined; untilMs: number } | undefined;
  /** Where the last press landed on the play field, for the tip of a sight a finger taps. */
  private tapPoint: PagePoint | undefined;
  /** The pointer of the press in progress on the play field: a mouse's left button, a finger, or a pen. */
  private pressPointerId: number | undefined;
  /** Where on the page that pointer is while its button is down. */
  private pressPoint: PagePoint | undefined;
  /** Where that press landed, until it wanders past a tap's slop. */
  private pressLanded: PagePoint | undefined;
  /** Every pointer whose left button, finger, or pen is down on the play field, by id. */
  private readonly downPointers = new Map<number, PagePoint>();
  /** How far apart the two pinching pointers were at the last step, while a pinch lasts. */
  private pinchSpan: number | undefined;
  /** Where on the page the cursor was last over the play field. */
  private cursorPoint: PagePoint | undefined;
  /** Where on the page a mouse rests, over the play field or not, or `undefined` once it left the page or a finger or a pen took over. */
  private mousePoint: PagePoint | undefined;
  /** Whether the next tick takes what a mouse points at again. */
  private pointedDue = true;
  /** The cursor the play field shows. */
  private shownCursor: CursorName = 'point';
  /** Where on the page any pointer was last seen, where E opens the wheel. */
  private lastPointer: { x: number; y: number } | undefined;
  /** Ends the shell's hold on the page when it aborts. */
  private readonly lifetime = new AbortController();

  constructor(options: AppShellOptions) {
    setLocale(resolveLocale());
    this.container = options.container;
    const capabilities = options.capabilities ?? { hasWebGL: detectWebGL() };

    this.canvas = element('canvas', { className: 'cursor-point', attributes: { id: 'somnio-canvas' } });
    this.bubbleCanvas = element('canvas', { attributes: { id: 'somnio-bubbles' } });
    this.bubbleScratch = element('canvas');
    this.transport = new GameplayTransport(options.socketFactory ?? browserSocketFactory);
    this.soundSettings = readSoundSettings();
    const soundRegistry = bundledSoundRegistry();
    this.sound = new SoundEngine({
      registry: soundRegistry,
      settings: this.soundSettings,
      createContext: options.createAudioContext ?? browserAudioContext,
    });
    this.placeSound = new PlaceSound(this.sound, soundRegistry);
    this.soundPlaces = soundRegistry.sectors;

    // The scene is built before the controller so it can be passed in as the render surface rather
    // than assigned afterwards. It is skipped entirely when the host cannot render it, and the
    // controller falls back to the no-op surface — so the blocking notice below is the only thing
    // the player sees, instead of a WebGL error thrown from a constructor.
    const registry = bundledModelRegistry();
    const reducedMotion = prefersReducedMotion();
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.coarsePointer = coarsePointer;
    this.offersFullscreen = 'requestFullscreen' in this.container;
    this.scene = capabilities.hasWebGL ? new WorldScene(new HttpModelAssets(registry), registry, this.aspect(), reducedMotion) : undefined;
    if (this.scene !== undefined) {
      const scene = this.scene;
      scene.coarsePointer = coarsePointer;
      // First of all, so the bodies are on their way while the rest of the page is built.
      if (options.startRendering ?? true) scene.streamModels(new ModelPlan(committedSectors, registry));
      scene.spreadSectors = true;
      // The splash shares the scene, so its moments reach the engine too, whose live gate keeps them silent.
      scene.setSoundSink(new GameSounds(this.sound, soundRegistry, (entityId) => scene.soundSubject(entityId)));
    }
    this.splash =
      this.scene === undefined
        ? undefined
        : new SplashDirector(this.scene, registry, canvasWidthMeasurer(), {
            reducedMotion,
            attached: () => this.attached,
          });
    this.dreamerStage = this.scene === undefined ? undefined : new DreamerStage(this.scene, registry, { reducedMotion, attached: () => this.attached });

    this.controller = new ConnectionController({
      transport: this.transport,
      ...(this.scene === undefined ? {} : { renderSurface: this.scene }),
      registry,
      resolveURL: () => resolveGameplayURL(window.location),
      locale: currentLocale(),
    });

    this.session = new GameplaySession({
      controller: this.controller,
      send: (message) => this.transport.send(message),
      coarsePointer,
      equipSounds: soundRegistry.equip,
    });

    this.hud = new GameHUD(
      {
        onSubmitChat: (text) => {
          const taken = this.session.submitChat(text);
          this.render();
          return taken;
        },
        onChatFocusChange: (focused) => {
          this.controller.setChatInputFocused(focused);
          if (focused) this.closeEmoteWheel(false);
        },
        onTellPurse: () => {
          this.session.tellPurse();
          this.render();
        },
        onEquip: (itemId, slot) => this.session.equip(itemId, slot),
        onUnequip: (slot) => this.session.unequip(slot),
        onMoveItem: (itemId, place) => this.session.moveItem(itemId, place),
        onDropItem: (itemId, at) => this.dropItem(itemId, at),
        onDropCoins: (amount) => this.session.dropCoins(amount, this.cursorFacing),
        onUseItem: (itemId) => this.session.useItem(itemId),
        onSell: (itemId) => this.session.sell(itemId),
        onPutInChest: (itemId, at) => this.session.putInChest(itemId, at?.shelf ?? this.servicePanel.chestShelf, at?.place),
        onTakeFromChest: (itemId, place) => this.session.takeFromChest(itemId, place),
        onRefused: () => this.sound.play('ui-error'),
        onToggleWalk: () => this.session.toggleWalk(),
        onToggleGazeLock: () => this.session.toggleGazeLock(),
        onNextTarget: () => this.session.cycleTarget(1, undefined, (entityId) => this.onScreen(entityId)),
        onPickUp: () => this.queuePickup(),
        onToggleEngage: () => this.toggleEngage(),
        onUseAbility: (abilityId) => this.useAbility(abilityId),
        onSpendTalent: (talentId) => this.session.spendTalent(talentId),
        onSetBar: (places) => this.session.setBar(places),
        onPressPlayer: (name) => this.session.pressPlayerName(name),
        onPressOwnFrame: () => this.session.pressOwnFrame(),
        onPressNearby: (entityId) => this.session.selectEntity(entityId),
        onClearTarget: () => this.session.clearTarget(),
        onShareQuest: (questId) => this.session.shareQuest(questId),
        onAbandonQuest: (questId) => this.session.abandonQuest(questId),
        onOpenSettings: () => this.present({ kind: 'gameMenu' }),
        onEmote: (choice) => this.chooseEmote(choice),
        onWindowOpened: (id) => this.windowOpened(id),
        onWindowClosed: () => this.render(),
        onPlayerToggledWindow: (_id, open) => this.sound.play(open ? 'ui-open' : 'ui-close'),
        stick: {
          onPush: (heading, gait) => this.session.pushStick(heading, gait),
          onRest: () => this.session.endStick(),
          onLift: (walkOn) => this.session.liftStick(walkOn),
        },
        onHoverChange: (hovering) => {
          this.hoveringHUD = hovering;
        },
        carrierName: (carrierId) => this.session.carrierName(carrierId),
      },
      { tables: catalogTables, locale: currentLocale(), coarse: coarsePointer, signal: this.lifetime.signal },
    );

    this.servicePanel = new ServicePanel(
      {
        onAcceptQuest: (questId) => this.session.acceptQuest(questId),
        onTurnInQuest: (questId) => this.session.turnInQuest(questId),
        onResetTalents: () => this.session.resetTalents(),
        onChooseSpec: (spec) => this.session.chooseSpec(spec),
        onBuy: (itemId) => this.session.buy(itemId),
        onBuyBack: (itemId) => this.session.buyBack(itemId),
        onBuyWare: (baseId, count) => this.session.buyWare(baseId, count),
        onRepair: (itemId) => this.session.repair(itemId),
        onBuyShelf: (shelf) => this.session.buyShelf(shelf),
        onOpenBag: () => this.openBag(true),
        onClose: () => this.closeCarrierPanel(),
        onSettled: () => this.session.closeServicePanel(),
        carrierName: (carrierId) => this.session.carrierName(carrierId),
      },
      coarsePointer,
    );
    this.fallenNotice = new FallenNotice(() => this.session.wake());
    this.questOfferPrompt = new QuestOfferPrompt(
      (offerId, take) => this.session.answerQuestOffer(offerId, take),
      (carrierId) => this.session.carrierName(carrierId),
    );
    this.hud.standUnderTarget(this.questOfferPrompt.root);
    this.hud.standCarrierPanel(this.servicePanel.root);
    this.hud.standFallenNotice(this.fallenNotice.root);
    this.hud.showSmallMap(this.displaySettings.smallMap);
    this.portraitPlaces = { ...this.hud.portraits, carrier: this.servicePanel.portrait };
    this.loadingCover = new LoadingCover([this.hud.root], () => this.scene?.retryEntry());

    this.overlays = new Overlays({
      // The overlay stays up until the world actually arrives: `submitLogin` does not touch
      // `presentedOverlay` and `handleEnterSpace` is what clears it. Dismissing on submit instead
      // leaves nothing on screen for a rejected password to return to.
      onLogin: (credentials) => {
        this.controller.beginSession({ kind: 'login', credentials });
        // Rendered at once, so the last failure leaves the card before any answer to this attempt arrives.
        this.render();
      },
      onRegister: (form) => {
        this.overlays.showRegistrationError(undefined);
        this.controller.register(form);
      },
      onShowOverlay: (overlay) => this.present(overlay),
      onResume: () => this.present(undefined),
      onDismissOverlay: () => this.dismissOverlay(),
      onCancelRegistration: () => this.cancelRegistration(),
      onLeaveGame: () => this.controller.leaveGame(),
      // `logOut` is a complete recovery path — it revokes, clears storage, tears down, shows the
      // splash, and presents login as its last statement. Presenting again here would fire
      // `onOverlayChanged` twice for one click, running `letGo` and a full `render()` twice.
      //
      // Log Out starts a new login visit, so the title plays afresh on the login card.
      onLogOut: () => {
        this.controller.logOut();
        this.placeSound.stop();
      },
      onRetryLoading: () => this.scene?.retryEntry(),
      onChooseCharacter: (characterId) => this.controller.prepareCharacter(characterId),
      onPlay: (characterId) => {
        this.overlays.dreamers.showError(undefined);
        this.controller.selectCharacter(characterId);
      },
      onCreateCharacter: (name, people) => this.controller.createCharacter(name, people),
      onCancelNewCharacter: () => this.cancelNewCharacter(),
      // Back on Your Dreamers at once; the list without the dreamer, or the reason it stayed, follows.
      onDeleteCharacter: (characterId) => {
        this.overlays.dreamers.showError(undefined);
        this.controller.deleteCharacter(characterId);
        this.present({ kind: 'characters' });
      },
      // Closes the menu, so the chat line that answers is in view.
      onLogOutOtherBrowsers: () => {
        this.controller.logOutOtherBrowsers();
        this.present(undefined);
      },
      onRetryConnection: () => {
        this.present(undefined);
        this.controller.beginSession();
      },
      onToggleFullscreen: () => this.toggleFullscreen(),
      offersFullscreen: this.offersFullscreen,
      soundSettings: () => this.soundSettings,
      onSoundSettings: (settings) => this.changeSoundSettings(settings),
      displaySettings: () => this.displaySettings,
      onDisplaySettings: (settings) => {
        this.displaySettings = settings;
        writeDisplaySettings(settings);
        this.hud.showSmallMap(settings.smallMap);
      },
      coarse: coarsePointer,
    });

    this.notices = new BlockingNotices();
    this.emoteWheel = new EmoteWheel();
    this.edgeCursor = new EdgeCursor(this.lifetime.signal);

    this.splashDip = element('div', { className: 'splash-dip' });
    this.splashVeil = element('div', { className: 'splash-veil' });
    this.screenHoles = {
      veil: new PortraitHoles(this.splashVeil),
      dreamers: new PortraitHoles(this.overlays.dreamers.panel),
      newDreamer: new PortraitHoles(this.overlays.newDreamer.panel),
    };
    this.speechHoles = new PortraitHoles(this.bubbleCanvas, this.sensedMarkers.root);
    this.wordmarkImage = element('img', {
      className: 'splash-wordmark__image',
      attributes: { alt: t('Somnio'), src: '/assets/Branding/somnio-wordmark.png' },
    });
    this.wordmarkStatus = element('p', { className: 'splash-wordmark__status' });
    this.resumeLoading = new LoadingNote(() => this.scene?.retryEntry());
    this.splashWordmark = element('div', { className: 'splash-wordmark', children: [this.wordmarkImage, this.wordmarkStatus, this.resumeLoading.root] });
    this.container.classList.add('somnio-prelogin');
    this.hud.setShown(false);

    this.container.append(
      this.canvas,
      this.fallVeil.ground,
      this.bubbleCanvas,
      this.sensedMarkers.root,
      this.splashVeil,
      this.splashDip,
      this.fallVeil.lids,
      this.hud.root,
      this.emoteWheel.root,
      this.loadingCover.root,
      this.overlays.root,
      this.notices.root,
      this.splashWordmark,
      this.edgeCursor.root,
    );
    this.controller.onDreamerForgotten = () => this.hud.forgetDreamer();
    this.controller.onChatLinesChanged = () => this.render();
    this.controller.onPlayersChanged = () => this.render();
    this.controller.onOtherSessionsChanged = () => this.render();
    this.controller.onSessionStatusChanged = () => this.render();
    this.controller.onSplashShown = () => this.endStage();
    // The form is the one credential surface the controller cannot reach, so it clears through here.
    this.controller.onSessionIdentityEnded = () => this.overlays.clearCredentialForms();
    this.controller.onOverlayChanged = (overlay) => {
      // The gate reads `presentedOverlay`, so a held press has to go the moment an overlay appears —
      // otherwise a press held when the menu opens resumes steering when it closes. Autorun and the
      // pickup queue end with it, so neither walks on once it closes, nor does a thumb on the stick.
      if (overlay !== undefined) {
        this.endPress();
        this.hud.letGoOfStick();
        this.session.letGo();
        this.session.endAutorun();
        this.session.clearPickupQueue();
      }
      this.render();
    };
    this.session.onStateChanged = () => this.render();
    this.session.onSightTapped = (sightId) => {
      this.tappedSight = { on: { kind: 'sight', sightId }, at: this.tapPoint, untilMs: performance.now() + SIGHT_SHOWN_MS };
    };
    this.session.onQuestNews = (news) => this.hud.showQuestNews(news);
    this.session.onInterfaceSound = (cue) => this.sound.play(cue);
    this.session.onBalanceGivenBack = () => this.hud.flashBalanceGivenBack();
    this.session.onExperienceGained = (gathered, rose) => this.hud.showExperience(gathered, rose, this.session.progression.role, this.session.progression.spec);
    this.session.onTalentsReset = (pointsToSpend) => this.hud.showTalentsReset(pointsToSpend);
    this.session.onPathTaken = (taken) => this.hud.showPathTaken(taken);
    this.session.onGearWorn = (worn) => this.hud.showGearWorn(worn);
    this.controller.onLevelUp = () => this.render();
    // On success the controller has already switched the presented overlay back to login, which
    // `submitRegistration` pre-filled with the credentials just created. The failures leave the
    // registration overlay up carrying the reason.
    this.controller.onRegistrationOutcome = (result) => {
      this.overlays.showRegistrationError(result === 'ok' ? undefined : REGISTRATION_ERROR_TEXT[result]());
      this.render();
    };
    this.controller.onCharacterRequestSent = () => this.render();
    // A created dreamer's list has already brought Your Dreamers back, so the form only has to be emptied.
    this.controller.onCharacterOutcome = (request, result) => {
      if (request === 'create') {
        if (result === 'ok') this.overlays.newDreamer.clear();
        else this.overlays.newDreamer.showError(NEW_CHARACTER_ERROR_TEXT[result]());
      } else if (result !== 'ok') {
        this.overlays.dreamers.showError(CHARACTER_ERROR_TEXT[request]());
      }
      this.render();
    };

    if (!capabilities.hasWebGL) {
      this.notices.showWebGLUnavailable();
      return;
    }

    this.installHostHandlers();
    if (options.startRendering ?? true) this.startRenderer();
    // A stored token resumes silently — that is the whole point of the feature, and it is what makes
    // a refresh mid-session survive. Only when there is nothing to resume from does the login form
    // appear. `resumeStoredSession` returns false when the store is empty or the token has locally
    // expired, so an aged-out token still lands on the form rather than a pointless round trip.
    //
    // The resume branch *clears* the overlay rather than merely not presenting one. The controller
    // starts at `{ kind: 'login' }`, and leaving that set makes "silent" mean "unpainted so far":
    // any repaint during the resume presents it, and the `alreadyLoggedIn` retry deliberately
    // sets `sessionStatus`, which is exactly such a repaint. The player would see a focused login
    // card flash over a session that is resuming fine.
    if (this.controller.resumeStoredSession()) {
      this.present(undefined);
    } else {
      this.present({ kind: 'login' });
    }
  }

  /**
   * Ends the shell's hold on the page: its and its HUD's window and document listeners, the viewport
   * watcher, and their timers, and nothing else. The hidden-tab ticker stops without catching up,
   * which would run gameplay. The live page's shell lasts as long as the page and never calls it.
   */
  dispose(): void {
    this.lifetime.abort();
    clearInterval(this.hiddenTicker);
    this.hiddenTicker = undefined;
    clearTimeout(this.soundPause);
    this.soundPause = undefined;
  }

  private get attached(): boolean {
    return this.controller.connectionState === 'attached';
  }

  /** Whether a screen over the stage shows, or the stage gives way to the world being joined from it. */
  private get overStage(): boolean {
    if (this.controller.inWorld) return false;
    return this.attached ? this.dreamerStage?.on === true : this.stageScreen !== undefined;
  }

  /** The screen over the stage that shows, or whose dreamer a delete is asked about. */
  private get stageScreen(): 'dreamers' | 'newDreamer' | undefined {
    const overlay = this.controller.presentedOverlay;
    return overlay === undefined ? undefined : STAGE_SCREENS[overlay.kind];
  }

  private aspect(): number {
    const width = this.container.clientWidth || window.innerWidth || 1;
    const height = this.container.clientHeight || window.innerHeight || 1;
    return width / height;
  }

  private installHostHandlers(): void {
    const signal = this.lifetime.signal;
    watchViewport(
      this.container,
      () => {
        this.handleResize();
        // Room for the windows beside a carrier's panel decides whether a panel paired with the bag stands
        // aside, or the Character window opens beside it.
        this.render();
      },
      signal,
    );
    this.askToTurnWhileUpright();
    followScrollFades(this.container, signal);
    if (this.coarsePointer) followKeyboard(this.container, (inset) => this.hud.setKeyboard(inset), signal);

    // Captured on the document, so a press on the login card's controls lets the sound start too.
    for (const type of UNLOCKING_EVENTS) document.addEventListener(type, () => this.sound.unlock(), { capture: true, signal });

    soundButtons((cue) => this.sound.play(cue), signal);
    this.sound.prewarm(BUTTON_CUES);

    // Fullscreen is never entered automatically, since a browser that cannot lock Esc takes the key to
    // leave fullscreen. The player enters it by the Options toggle or Alt+Enter.
    window.addEventListener(
      'keydown',
      (event) => {
        // Every Esc is prevented, since Safari's keyboard lock holds only one the page prevents. A held
        // Esc is how the player leaves a locked fullscreen, so its repeats take no further step.
        if (event.key === 'Escape') {
          event.preventDefault();
          if (!event.repeat) this.handleEscape();
          return;
        }
        // Alt+Enter enters and leaves fullscreen, as in many games, since the browser keeps F11 for its own.
        // It is the page's, not the world's, so it works under an overlay too, though not in the chat field.
        if (event.key === 'Enter' && event.altKey && !event.ctrlKey && !event.metaKey && !event.repeat && !this.controller.isChatInputFocused) {
          event.preventDefault();
          this.toggleFullscreen();
          return;
        }
        // Shift+M is not the world's alone, so it works under the Options overlay too, though never in a text field.
        if (isMutePress(event) && !event.repeat && this.hearsMuteKey(event.target)) {
          event.preventDefault();
          this.toggleMute();
          return;
        }
        // Tab cycles the nightmares on screen while the world has the keys, so the focus never walks from
        // the world into the HUD, a held Tab's repeats included. From a focused control it moves the focus.
        if (plainKey(event) === 'tab') {
          if (!this.worldHasKeys || onControl(event.target)) return;
          event.preventDefault();
          if (!event.repeat) this.session.cycleTarget(event.shiftKey ? -1 : 1, this.cursorGround, (entityId) => this.onScreen(entityId));
          return;
        }
        if (event.repeat || !this.worldHasKeys) return;
        // Enter opens the chat, unless a control has the keyboard and takes Enter itself, as a focused button or an item row does.
        if (event.key === 'Enter') {
          if (onControl(event.target) || !this.controller.inWorld) return;
          event.preventDefault();
          this.hud.openChat();
          return;
        }
        const key = plainKey(event);
        if (key === undefined) return;
        const windowId = windowOnKey(key);
        if (event.code === 'Digit1') this.toggleEngage();
        else if (key === GAZE_LOCK_KEY) this.session.toggleGazeLock();
        else if (key === WALK_KEY) this.session.toggleWalk();
        else if (key === PICKUP_KEY) this.queuePickup();
        else if (key === AUTORUN_KEY) {
          if (this.session.takeMovement('autorun')) this.session.startAutorun(this.cursorGround);
        } else if (key === CHAIN_TARGET_KEY) this.session.chainTarget(this.cursorGround, (entityId) => this.onScreen(entityId));
        else if (key === EMOTE_WHEEL_KEY) this.openEmoteWheel();
        else if (key === SIT_KEY) {
          if (this.session.takeMovement('press')) this.session.sitOrStand();
        } else if (SHEATHE_KEYS.includes(key)) this.session.toggleSheathe();
        else if (windowId !== undefined && !isMutePress(event)) this.hud.toggleWindow(windowId);
        else this.useAbilityOnKey(event.code);
      },
      { signal },
    );
    // Letting go of E does the emote the pointer points at, if the world still has the keyboard.
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key.toLowerCase() === EMOTE_WHEEL_KEY) this.closeEmoteWheel(this.worldHasKeys);
      },
      { signal },
    );
    window.addEventListener(
      'pointermove',
      (event) => {
        this.lastPointer = { x: event.clientX, y: event.clientY };
        this.emoteWheel.pointAt(event.clientX, event.clientY);
      },
      { signal },
    );

    for (const type of ['pointermove', 'pointerdown'] as const) {
      window.addEventListener(
        type,
        (event) => {
          this.mousePoint = event.pointerType === 'mouse' ? pagePoint(event) : undefined;
          this.pointedDue = true;
        },
        { signal },
      );
    }
    document.documentElement.addEventListener(
      'pointerleave',
      () => {
        this.mousePoint = undefined;
        this.pointedDue = true;
      },
      { signal },
    );
    for (const type of ['focus', 'blur'] as const) {
      window.addEventListener(
        type,
        () => {
          this.pointedDue = true;
        },
        { signal },
      );
    }

    document.addEventListener('fullscreenchange', () => this.followFullscreenKeys(), { signal });

    // A `pointerup` missed while hidden would leave a press held and the character steering on
    // return, so a hidden tab lets go of every press. A path walks on, ticked by a timer, since
    // `requestAnimationFrame` does not fire in a hidden tab.
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'hidden') {
          this.closeEmoteWheel(false);
          this.forgetDownPointers();
          this.hud.letGoOfStick();
          this.session.handleVisibilityLoss();
          this.session.endAutorun();
          this.startHiddenTicks();
          this.hideSound();
        } else {
          this.stopHiddenTicks();
          this.lastFrameMs = undefined;
          this.splash?.replayShot();
          this.showSound();
        }
      },
      { signal },
    );
    window.addEventListener('pagehide', () => this.controller.rememberDreamer(), { signal });
    // Safari fires no event for a 2D canvas that a lost GPU process left blank, but it does for the world's canvas. That event is passed on to every canvas of the HUD.
    this.canvas.addEventListener(
      'webglcontextrestored',
      () => {
        for (const canvas of this.hud.root.querySelectorAll('canvas')) canvas.dispatchEvent(new Event('contextrestored'));
      },
      { signal },
    );
    // A page loaded in a hidden tab, as a remembered session can be, starts quiet as a hide would leave it.
    if (document.visibilityState === 'hidden') this.hideSound();
    window.addEventListener(
      'blur',
      () => {
        this.closeEmoteWheel(false);
        this.forgetDownPointers();
        this.hud.letGoOfStick();
        this.session.handleVisibilityLoss();
      },
      { signal },
    );

    this.canvas.addEventListener('pointermove', (event) => {
      this.faceCursorUnder(event);
      // The chat's faded lines let the pointer through to the world, so resting on them is seen here.
      this.hud.revealChatAt(event.clientX, event.clientY);
    });

    // A wheel event over the HUD scrolls it; only the bare play field zooms.
    this.canvas.addEventListener(
      'wheel',
      (event) => {
        if (this.hoveringHUD) return;
        event.preventDefault();
        if (this.session.applyScrollZoom(event.deltaY, event.deltaMode)) {
          this.scene?.applyZoomFactor(this.session.zoom.factor);
        }
      },
      { passive: false },
    );

    // A long press on a touch screen would open the browser's menu over the play field.
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    // Pressing the play field blurs the chat input, or R keeps going into the text box after the
    // player looks back at the world.
    this.canvas.addEventListener('pointerdown', (event) => {
      this.hud.chatInput.blur();
      if (event.button === 2 && event.pointerType === 'mouse') this.pressSecondary(event);
      else if (event.button === 0) this.pressPrimary(event);
    });
    // A mouse button pressed while another is down fires no `pointerdown`, only a move naming it.
    this.canvas.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      if (event.button === 2 && (event.buttons & 2) !== 0) this.pressSecondary(event);
      else if (event.button === 0 && (event.buttons & 1) !== 0 && !this.downPointers.has(event.pointerId)) this.pressPrimary(event);
    });
    // A pointer is up when its left button is. On the window, because that can happen over a panel
    // or outside the page, and on a move as well: with another button still down, the left one
    // coming up fires no `pointerup`.
    const followDownPointer = (event: PointerEvent, leftIsUp: boolean): void => {
      if (!this.downPointers.has(event.pointerId)) return;
      if (leftIsUp) this.downPointers.delete(event.pointerId);
      else this.downPointers.set(event.pointerId, pagePoint(event));
      if (this.pinchSpan !== undefined) this.followPinch();
      if (event.pointerId !== this.pressPointerId) return;
      this.pressPoint = pagePoint(event);
      if (this.pressLanded !== undefined && Math.hypot(event.clientX - this.pressLanded.clientX, event.clientY - this.pressLanded.clientY) > TAP_SLOP_PX) {
        this.pressLanded = undefined;
        this.session.steer();
      }
      if (!leftIsUp) return;
      this.endPress();
      this.session.release(this.groundUnder(event));
    };
    window.addEventListener('pointerup', (event) => followDownPointer(event, true), { signal });
    window.addEventListener('pointermove', (event) => followDownPointer(event, (event.buttons & 1) === 0), { signal });
    window.addEventListener(
      'pointercancel',
      (event) => {
        this.downPointers.delete(event.pointerId);
        if (this.pinchSpan !== undefined) this.followPinch();
        if (event.pointerId !== this.pressPointerId) return;
        this.endPress();
        this.session.letGo();
      },
      { signal },
    );
  }

  /**
   * A right press of a mouse: on a body it makes it the target without walking; on the ground, the
   * player's own body's and a sight's included, it clears the target. On anything else, such as a drop, a
   * thing, or a door, it does nothing.
   */
  private pressSecondary(event: PointerEvent): void {
    if (this.controller.loadingCovered) return;
    const target = this.pressTargetUnder(event);
    if (target?.kind === 'entity') this.session.selectEntity(target.entityId);
    else if (target === undefined || target.kind === 'ground' || target.kind === 'sight') this.session.clearTarget();
  }

  /** A press of a mouse's left button, a finger, or a pen. With Shift, a mouse's press on a nightmare queues it instead. */
  private pressPrimary(event: PointerEvent): void {
    if (this.controller.loadingCovered) return;
    this.tappedSight = undefined;
    this.tapPoint = pagePoint(event);
    // A primary pointer begins a new gesture, so any pointer still recorded as down lost its `pointerup`.
    if (event.isPrimary && this.downPointers.size > 0) {
      this.forgetDownPointers();
      this.session.letGo();
    }
    this.downPointers.set(event.pointerId, pagePoint(event));
    if (this.downPointers.size > 1) {
      this.beginPinch();
      return;
    }
    this.pressPointerId = event.pointerId;
    this.pressPoint = pagePoint(event);
    this.pressLanded = this.pressPoint;
    // A press with no move before it still records where it lands, which a freed facing on a mouse turns to.
    this.faceCursorUnder(event);
    const target = this.pressTargetUnder(event);
    // A finger's or a pen's press takes over the player's movement and acts only as it resolves, so a
    // slide steers instead, and one a second finger turns into a pinch leaves everything as it is.
    const resolvesLater = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (target !== undefined && !resolvesLater && !this.session.takeMovementToPress(target)) return;
    if (target?.kind === 'loot' && !resolvesLater) showFist(event.pointerType);
    switch (target?.kind) {
      case undefined:
        return;
      case 'entity':
        // A finger or a pen has no right press, so it selects by resting on the body instead.
        if (resolvesLater) this.session.holdEntity(target.entityId, performance.now());
        else if (event.shiftKey && this.controller.entities.get(target.entityId)?.kind === 'monster') this.session.queueEntity(target.entityId);
        else this.session.pressEntity(target.entityId);
        return;
      case 'loot':
      case 'fixture':
      case 'thing':
      case 'seat':
      case 'door':
        if (resolvesLater) this.session.holdPress(target, performance.now());
        else this.session.pressOn(target);
        return;
      case 'sight': {
        // A mouse reads a sight by resting on it, so its press walks there as a press on the ground would.
        const ground = resolvesLater ? undefined : this.groundUnder(event);
        if (resolvesLater) this.session.holdPress(target, performance.now());
        else if (ground !== undefined) this.session.pressGround(ground, performance.now());
        return;
      }
      case 'ground':
        if (resolvesLater) this.session.holdGround(target.point, performance.now());
        else this.session.pressGround(target.point, performance.now());
        return;
    }
  }

  private endPress(): void {
    if (this.pressPointerId !== undefined) hideFist();
    this.pressPointerId = undefined;
    this.pressPoint = undefined;
    this.pressLanded = undefined;
  }

  /**
   * A second pointer down. The press in progress lets go, so a tap walks nowhere and a steer stops
   * where the player stands rather than following a finger that is now pinching. Neither finger
   * walks again until both are up.
   */
  private beginPinch(): void {
    if (this.pressPointerId !== undefined) {
      this.endPress();
      this.session.letGo();
    }
    this.pinchSpan = this.spanOfDownPointers();
  }

  /** Zooms by how far the first two pointers down moved apart since the last step, and ends the pinch once none is down. */
  private followPinch(): void {
    if (this.downPointers.size === 0) {
      this.pinchSpan = undefined;
      return;
    }
    const span = this.spanOfDownPointers();
    if (span === undefined || this.pinchSpan === undefined) {
      this.pinchSpan = span ?? this.pinchSpan;
      return;
    }
    if (span > 0 && this.pinchSpan > 0 && this.session.applyPinchZoom(span / this.pinchSpan)) {
      this.scene?.applyZoomFactor(this.session.zoom.factor);
    }
    this.pinchSpan = span;
  }

  /** How far apart on the page the first two pointers down are, or `undefined` with fewer than two. */
  private spanOfDownPointers(): number | undefined {
    const [first, second] = this.downPointers.values();
    if (first === undefined || second === undefined) return undefined;
    return Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
  }

  /** Forgets every pointer down, whose `pointerup` a hidden page or a lost window never sees. */
  private forgetDownPointers(): void {
    this.downPointers.clear();
    this.pinchSpan = undefined;
    this.endPress();
  }

  /**
   * The camera, the bodies, and the windows move under a pointer that rests, so what the cursor aims
   * at and where a held press points on the ground are taken again before each tick. What a mouse
   * points at asks the page what stands under it, which lays the page out a time more in the frame, so
   * it is taken at once only after the mouse, the focus, or the connection changed, and else before
   * every second tick.
   */
  private followPointer(): void {
    if (this.pointedDue) this.showPointed(this.pointedTarget());
    this.pointedDue = !this.pointedDue;
    this.showWorldTip();
    if (this.cursorPoint !== undefined) this.faceCursorUnder(this.cursorPoint);
    const ground = this.pressPoint === undefined ? undefined : this.groundUnder(this.pressPoint);
    if (ground !== undefined) this.session.moveHold(ground);
  }

  /** What a mouse points at in the world: nothing off the play field, under a part of the HUD or an overlay standing over it, or while the window has no focus. */
  private pointedTarget(): PressTarget | undefined {
    const at = this.mousePoint;
    if (at === undefined || !document.hasFocus() || document.elementFromPoint(at.clientX, at.clientY) !== this.canvas) return undefined;
    return this.pressTargetUnder(at);
  }

  /** Shows what a mouse points at: by the cursor what a left press does there, and by its name a body. */
  private showPointed(target: PressTarget | undefined): void {
    const entityId = target?.kind === 'entity' ? target.entityId : undefined;
    this.scene?.showPointed(entityId);
    if (target?.kind === 'sight' || target?.kind === 'fixture') this.pointedAt = target;
    else this.pointedAt = target?.kind === 'seat' && target.sightId !== undefined ? { kind: 'sight', sightId: target.sightId } : undefined;
    const cursor = cursorFor(
      target,
      entityId === undefined ? undefined : this.controller.entities.get(entityId)?.kind,
      target?.kind === 'fixture' ? this.fixtureService(target.carrierId) : undefined,
    );
    this.canvas.classList.replace(`cursor-${this.shownCursor}`, `cursor-${cursor}`);
    this.shownCursor = cursor;
  }

  /**
   * Shows, over where it is drawn, what a sight says that a mouse rests on or a finger tapped, or what the
   * bounty board says that a mouse rests on. A press puts it away. While slot 1 acts, what of the world
   * a mouse passes over keeps quiet, so only a tap brings its tip up over a fight. What a map says is asked
   * first, in a fight too, since the HUD has this one tip for them all.
   */
  private showWorldTip(): void {
    if (this.hud.showMapTip()) return;
    if (this.tappedSight !== undefined && performance.now() >= this.tappedSight.untilMs) this.tappedSight = undefined;
    const pointedAt = this.session.engaged ? undefined : this.pointedAt;
    const pointed = this.pressPointerId === undefined ? (pointedAt ?? this.tappedSight?.on) : undefined;
    const at = pointedAt === undefined ? this.tappedSight?.at : this.mousePoint;
    const box = pointed === undefined ? undefined : this.pageBoxOf(pointed, at);
    this.hud.showWorldTip(box === undefined ? undefined : this.worldTip(pointed!), box);
  }

  private fixtureService(carrierId: string): Service | undefined {
    return this.controller.world?.fixtures.find(({ id }) => id === carrierId)?.fixture.service;
  }

  /** What a sight says, and the bounty board. No other fixture says anything. */
  private worldTip(on: SpeakingTarget): Tip | undefined {
    const { world } = this.controller;
    if (on.kind === 'fixture') {
      return this.fixtureService(on.carrierId) === 'bountyBoard' ? boardTip(this.session.quests, Date.now()) : undefined;
    }
    const placed = world?.sights.find(({ id }) => id === on.sightId);
    const foot = placed === undefined ? undefined : this.pagePointOfGround(placed.position);
    if (world === undefined || placed === undefined || foot === undefined) return undefined;
    const way = (facing: number): number => {
      const ahead = this.pagePointOfGround(pointAhead(placed.position, heading(facing), 1)) ?? foot;
      return (Math.atan2(ahead.y - foot.y, ahead.x - foot.x) * 180) / Math.PI;
    };
    return sightTip(placed, way, world.landLevels, this.session.progression.level);
  }

  /** Where on the page a sight or a fixture is drawn, in CSS pixels: of one as large as a wreck, only what lies under the pointer `at`, so its tip stands by it. */
  private pageBoxOf(on: SpeakingTarget, at: PagePoint | undefined): { left: number; top: number; width: number; height: number } | undefined {
    const box = on.kind === 'sight' ? this.scene?.viewportBoxOfSight(on.sightId) : this.scene?.viewportBoxOfFixture(on.carrierId);
    const from = this.pagePointAt(box && { x: box.left, y: box.top });
    const to = this.pagePointAt(box && { x: box.right, y: box.bottom });
    if (from === undefined || to === undefined) return undefined;
    if (at !== undefined && Math.max(to.x - from.x, to.y - from.y) > LARGE_SIGHT_PX)
      return { left: at.clientX - 8, top: at.clientY - 8, width: 16, height: 48 };
    return { left: from.x, top: from.y, width: to.x - from.x, height: to.y - from.y };
  }

  /** Where on the page a sight says what it has to under a mouse or a tap, in CSS pixels, for an agent: `undefined` for one not drawn, silent, or covered at every point tried. */
  pagePointOfSight(id: string): { x: number; y: number } | undefined {
    const box = this.scene?.viewportBoxOfSight(id);
    if (box === undefined) return undefined;
    for (const down of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      for (const across of [0.5, 0.35, 0.65, 0.2, 0.8]) {
        const point = { x: box.left + (box.right - box.left) * across, y: box.top + (box.bottom - box.top) * down };
        const picked = this.scene?.pressTargetAt(point.x, point.y);
        if ((picked?.kind === 'sight' || picked?.kind === 'seat') && picked.sightId === id) return this.pagePointAt(point);
      }
    }
    return undefined;
  }

  /** Where on the page an entity's body is drawn, in CSS pixels: the inverse of `entityUnder`, for an agent that has to click one. */
  pagePointOf(entityId: string): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointFor(entityId));
  }

  /** Where on the page a drop's name or model is drawn, in CSS pixels, for an agent that has to press it. */
  pagePointOfLoot(lootId: string, part: 'label' | 'model'): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfLoot(lootId, part));
  }

  /** Where on the page a fixture's model is drawn, in CSS pixels, for an agent that has to press it. */
  pagePointOfFixture(carrierId: string): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfFixture(carrierId));
  }

  /** Where on the page a thing a quest asks the player to handle is drawn, in CSS pixels, for an agent that has to press it. */
  pagePointOfThing(thingId: string): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfThing(thingId));
  }

  /** Where on the page a place to sit is drawn, in CSS pixels, for an agent that has to press it. */
  pagePointOfSeat(seat: SeatRef): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfSeat(seat));
  }

  /** Where on the page a door's press region is drawn, in CSS pixels, for an agent that has to press it. */
  pagePointOfDoor(sector: string, doorId: string): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfDoor(sector, doorId));
  }

  /** Where on the page a point of the space is drawn on the ground, in CSS pixels: the inverse of `groundUnder`, for an agent that has to tap there. */
  pagePointOfGround(position: Point): { x: number; y: number } | undefined {
    return this.pagePointAt(this.scene?._viewportPointOfGround(position));
  }

  /** Whether an entity's body is drawn on the canvas. */
  private onScreen(entityId: string): boolean {
    const point = this.pagePointOf(entityId);
    const rect = this.canvas.getBoundingClientRect();
    return point !== undefined && point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  }

  /** A point in normalized device coordinates, on the page in CSS pixels. */
  private pagePointAt(point: { x: number; y: number } | undefined): { x: number; y: number } | undefined {
    if (point === undefined) return undefined;
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
  }

  /**
   * Keeps where the pointer is over the play field, and turns a player whose facing is free toward
   * what the cursor points at. A held facing takes no pick, since nothing reads it.
   */
  private faceCursorUnder(pointer: PagePoint): void {
    this.cursorPoint = pagePoint(pointer);
    if (this.session.facesCursor) this.session.faceCursorAt(this.facingPointUnder(pointer));
  }

  /** What the player faces under the pointer: a body's feet, the ground, or nothing over their own body. */
  private facingPointUnder(pointer: PagePoint): Point | undefined {
    const point = this.viewportPointOf(pointer);
    return point === undefined ? undefined : this.scene?.cursorFacingAt(point.x, point.y);
  }

  /** What a throw with no drag of its own goes toward: what lies under a fine pointer's last place over the world, and nothing for a finger. */
  private get cursorFacing(): Point | undefined {
    return this.coarsePointer || this.cursorPoint === undefined ? undefined : this.facingPointUnder(this.cursorPoint);
  }

  /**
   * Throws an item toward what lies where a drag let it go over the world. From the item card, with
   * no drag, it throws toward `cursorFacing`, and else the way the player faces.
   */
  private dropItem(itemId: string, at: PagePoint | undefined): void {
    if (at === undefined) {
      this.session.dropItem(itemId, this.cursorFacing);
      return;
    }
    // The cursor now rests there, so the next tick faces a freed player toward it again.
    this.cursorPoint = pagePoint(at);
    this.session.dropItem(itemId, this.facingPointUnder(at));
  }

  /** Where the pointer is over the canvas, in normalized device coordinates. */
  private viewportPointOf(pointer: PagePoint): { x: number; y: number } | undefined {
    return viewportPoint(this.canvas.getBoundingClientRect(), pointer.clientX, pointer.clientY);
  }

  /** What a press at the pointer lands on, if anything. */
  private pressTargetUnder(pointer: PagePoint): PressTarget | undefined {
    const point = this.viewportPointOf(pointer);
    return point === undefined ? undefined : this.scene?.pressTargetAt(point.x, point.y);
  }

  /** The ground drawn under the cursor's last place over the play field, if any. */
  private get cursorGround(): Point | undefined {
    return this.cursorPoint === undefined ? undefined : this.groundUnder(this.cursorPoint);
  }

  /** The ground drawn under the pointer, if any. */
  private groundUnder(pointer: PagePoint): Point | undefined {
    const point = this.viewportPointOf(pointer);
    const hit = point === undefined ? undefined : this.scene?.groundPointAt(point.x, point.y);
    return hit === undefined ? undefined : { x: hit.x, z: hit.z };
  }

  /**
   * Escape, case for case. Collapsing the overlay arm to "dismiss to
   * nothing" gets three of them wrong: backing out of registration or a version skew has to land on
   * the login form, and About and Options have to land on whatever they were opened from.
   */
  private handleEscape(): void {
    // The wheel E holds open closes first, choosing nothing.
    if (this.emoteWheel.isOpen) {
      this.closeEmoteWheel(false);
      return;
    }
    // Chat comes first and returns immediately: with the field focused, Esc closes it and hands the
    // keyboard back to the world rather than opening the game menu on top of it.
    if (this.controller.isChatInputFocused) {
      this.hud.closeChat();
      return;
    }
    const overlay = this.controller.presentedOverlay;
    if (overlay === undefined) {
      // Nothing to resume to without a session, so Esc is inert rather than opening a menu whose
      // Resume would drop the player onto the splash.
      if (this.controller.connectionState === 'disconnected' && !this.controller.awaitingModels) return;
      // What the loading cover hides stays as it is, so only the menu opens over it.
      if (this.controller.loadingCovered) {
        this.present({ kind: 'gameMenu' });
        return;
      }
      // An open chat closes first, focused or not. What the HUD has open closes next, one thing at a
      // time, then a quest's page in a carrier's panel gives way to its list, then the panel, since what
      // stands open is what the player means to put away.
      if (this.hud.chatOpen) {
        this.hud.closeChat();
        return;
      }
      if (this.hud.escape() || this.servicePanel.back() || this.closeCarrierPanel()) return;
      // A walk under way stops next, then the target clears, and only then does the menu open. A press
      // held on the ground that has taken over the walk is the player walking on purpose, so Escape
      // passes over it to the target. A finger's or a pen's still to resolve has changed nothing.
      if (!this.session.groundPressHeld && this.session.stopWalk()) return;
      if (this.session.target !== undefined) {
        this.session.clearTarget();
        return;
      }
      this.present({ kind: 'gameMenu' });
      return;
    }
    switch (overlay.kind) {
      case 'login':
      case 'characters':
        return;
      case 'registration':
        this.cancelRegistration();
        return;
      case 'newCharacter':
        this.cancelNewCharacter();
        return;
      case 'deleteCharacter':
        this.present({ kind: 'characters' });
        return;
      case 'updateRequired':
        this.present({ kind: 'login' });
        return;
      case 'about':
      case 'options':
      case 'logOutOtherBrowsers':
        this.dismissOverlay();
        return;
      case 'gameMenu':
        this.present(undefined);
        return;
      default:
        assertNever(overlay, 'overlay kind');
    }
  }

  /** `cancelRegistration`: back out to login, dropping the inline error so a reopened form is clean. */
  private cancelRegistration(): void {
    this.overlays.showRegistrationError(undefined);
    this.present({ kind: 'login' });
  }

  /** Back out to Your Dreamers, dropping the inline error so a reopened form is clean. */
  private cancelNewCharacter(): void {
    this.overlays.newDreamer.showError(undefined);
    this.present({ kind: 'characters' });
  }

  /**
   * Backs out to the game menu, the only place About, Options, and Log Out Other Browsers open
   * from. Shared by their close buttons and their Esc rows, so closing Options returns to the menu
   * instead of dropping the player into the world. The menu opens only over a session or a resume
   * under way. Whatever ends either presents a card of its own, the login card or the update notice,
   * so a resume still pending at page load returns to the menu rather than flashing the login card.
   */
  private dismissOverlay(): void {
    this.present({ kind: 'gameMenu' });
  }

  /**
   * Both calls return a Promise that *rejects* when the request is denied — a permissions policy, a
   * kiosk lockdown, an element detached between click and call. `void` discards the value but not
   * the rejection, so an unhandled one would surface as `unhandledrejection` noise on a button that
   * simply did nothing. A denied toggle is not an error worth reporting, so it is swallowed here.
   */
  private toggleFullscreen(): void {
    if (!this.offersFullscreen) return;
    // Firefox and Safari lock Esc by this request itself.
    const options: KeyboardLockFullscreenOptions = { keyboardLock: 'browser' };
    const request = document.fullscreenElement === null ? this.container.requestFullscreen(options) : document.exitFullscreen();
    request.catch(() => {});
  }

  /**
   * Locks Esc by the Keyboard Lock API, Chromium's way, while the game holds fullscreen, so a tap walks
   * its Escape ladder and a long press leaves fullscreen, as the browser's notice says. A refused lock
   * leaves Esc to the browser, and the fullscreen F11 enters is the browser's, which no page can lock.
   */
  private followFullscreenKeys(): void {
    const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
    if (document.fullscreenElement === this.container) keyboard?.lock(['Escape']).catch(() => {});
    else keyboard?.unlock();
  }

  /** Whether the world or the Options overlay has the keyboard, and no text field, the chat's included, has it. */
  private hearsMuteKey(target: EventTarget | null): boolean {
    if (target instanceof Element && target.matches('textarea, input:not([type="checkbox"]):not([type="range"])')) return false;
    if (this.nothingOverWorld) return !this.controller.loadingCovered;
    return !this.notices.standing && this.controller.presentedOverlay?.kind === 'options';
  }

  /** Mutes or unmutes, and with the Options overlay open its Mute follows. */
  private toggleMute(): void {
    this.changeSoundSettings({ ...this.soundSettings, muted: !this.soundSettings.muted });
    if (this.controller.presentedOverlay?.kind === 'options') this.overlays.showSoundSettings(this.soundSettings);
  }

  /** Keeps the settings for this browser and plays by them at once. */
  private changeSoundSettings(settings: SoundSettings): void {
    this.soundSettings = settings;
    writeSoundSettings(settings);
    this.sound.setSettings(settings);
  }

  /**
   * Shows the turn-sideways card while the phone is upright. Turning it resizes the page, which takes
   * the card away, and the game is there as it was left, but for the stick, which the card covers.
   */
  private askToTurnWhileUpright(): void {
    const upright = window.matchMedia?.(UPRIGHT_PHONE_QUERY).matches ?? false;
    this.notices.setUpright(upright);
    if (upright) this.endStick();
  }

  /** Ends the stick's walk, with a thumb on it or without, as something covers it. */
  private endStick(): void {
    this.hud.letGoOfStick();
    this.session.endStick();
  }

  private handleResize(): void {
    this.askToTurnWhileUpright();
    const { width, height } = this.viewportSize();
    this.sizeRenderer();
    this.bubbleCanvas.width = Math.round(width * window.devicePixelRatio);
    this.bubbleCanvas.height = Math.round(height * window.devicePixelRatio);
    this.splash?.setViewport(width, height);
    this.hud.setViewport(width, height);
    // Holds the vertical world extent constant and lets aspect drive width, so a bigger window
    // magnifies rather than reveals. This is the MMO-fairness contract, not a rendering detail.
    this.scene?.setViewportSize(width || 1, height || 1);
  }

  private viewportSize(): { width: number; height: number } {
    return { width: this.container.clientWidth || window.innerWidth, height: this.container.clientHeight || window.innerHeight };
  }

  private sizeRenderer(): void {
    const { width, height } = this.viewportSize();
    if (this.renderer !== undefined) sizeWorldRenderer(this.renderer, width, height, DETAIL_STEPS[this.detail.step]!.maxPixelRatio);
  }

  private startRenderer(): void {
    const scene = this.scene;
    if (scene === undefined) return;
    this.renderer = createWorldRenderer(this.canvas);
    if (!this.coarsePointer) preloadCursors();
    prepareMapMarks();
    // Counted over the whole frame, the sun's capture and the portraits' renders with the world's.
    this.renderer.info.autoReset = false;
    this.bubbleContext = this.bubbleCanvas.getContext('2d');
    this.bubbleScratchContext = this.bubbleScratch.getContext('2d');
    this.handleResize();
    // First load has no bundled assets to fall back on, so the loading state is the difference
    // between "loading" and "apparently broken".
    this.notices.setLoading(true);
    void scene
      .prewarm(this.renderer)
      .finally(() => this.notices.setLoading(false))
      .then(() => this.pumpFrames());
  }

  /**
   * The single frame loop for the whole client.
   *
   * It always runs, because the splash and the day/night tint have to draw before there is any
   * session at all; the prediction tick is gated separately, on the connection being up. One
   * timestamp feeds both the tick and the draw, so a frame can never draw a position the tick has
   * not computed.
   */
  private pumpFrames(): void {
    const step = (timestamp: number): void => {
      this.onFrame(timestamp);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** A hidden tab's sound goes quiet at once and fades out, and pauses once the fade has run. */
  private hideSound(): void {
    this.sound.setVisible(false);
    this.scene?.silenceSoundInFlight();
    clearTimeout(this.soundPause);
    this.soundPause = setTimeout(() => this.pauseHiddenSound(), VISIBILITY_FADE_SECONDS * 1000);
  }

  /** A return before the fade has run cancels the pause, so the context never leaves `running`. */
  private showSound(): void {
    clearTimeout(this.soundPause);
    this.soundPause = undefined;
    this.sound.setVisible(true);
  }

  private pauseHiddenSound(): void {
    this.soundPause = undefined;
    this.placeSound.pause();
    const context = this.sound.graph?.context;
    // A return while the suspend is under way finds the context still running, so it resumes here once the suspend lands.
    void context?.suspend().then(() => (document.visibilityState === 'visible' ? context.resume() : undefined));
  }

  /** The session's sound is live once the world has opened, so the reel and the cards play no effect, and stops as the session ends. */
  private followSessionSound(inWorld: boolean): void {
    if (inWorld === this.soundLive) return;
    this.soundLive = inWorld;
    this.sound.setLive(inWorld);
    if (inWorld) void this.sound.clips?.prewarmEffects();
    else this.placeSound.stop();
  }

  /**
   * Each frame the place's ambience and music follow the sector the player stands in and the sun,
   * and before the session's sound is live the title plays once `hearsTitle` holds. A door's new space names no
   * sector until its body is placed, so the last one holds until then and the place crossfades rather than falling silent.
   */
  private followPlace(nowMs: number): void {
    this.soundSector = this.soundLive ? (this.controller.world?.predictedSector ?? this.soundSector) : undefined;
    const overlay = this.controller.presentedOverlay?.kind;
    this.hearsTitle ||= !this.soundLive && overlay !== undefined && TITLE_CARDS.has(overlay);
    const worldSeconds = this.controller.worldSecondsNow();
    const place = this.soundSector === undefined ? undefined : this.soundPlaces[this.soundSector];
    const soundscape = this.soundLive ? place : this.hearsTitle ? TITLE : undefined;
    this.placeSound.update(soundscape, worldSeconds === undefined || sunIsUp(hourOfDay(worldSeconds)), nowMs / 1000);
  }

  /** Each frame the sound hears from the player's own body as drawn, and each body sounds where the scene draws it. */
  private followListener(scene: WorldScene): void {
    const self = this.controller.selfId;
    const position = self === undefined ? undefined : scene.groundPositionOf(self);
    if (position === undefined) return;
    this.sound.update({ position, right: SCREEN_RIGHT, self }, this.locateSubject);
  }

  /**
   * Ticks the session while the tab is hidden. A hidden tab's timers wake about once a second, and
   * Chrome's about once a minute after five minutes, so each wake catches up on the time it slept.
   */
  private startHiddenTicks(): void {
    this.hiddenTickMs = performance.now();
    this.tickSession(this.hiddenTickMs);
    this.hiddenTicker = setInterval(() => this.catchUpHiddenTicks(), MAX_TICK_ELAPSED_MS);
  }

  /** Walks the time since the timer's last tick, which the first frame would clamp to one tick, so the frames take over from where the player stands now. */
  private stopHiddenTicks(): void {
    if (this.hiddenTicker === undefined) return;
    clearInterval(this.hiddenTicker);
    this.hiddenTicker = undefined;
    this.catchUpHiddenTicks();
  }

  /**
   * Walks the time since the last tick in ticks of 0.1 s, each reported as a drawn tab reports, but
   * at most `MAX_CATCH_UP_MS` of it. What a wake leaves short of a whole tick walks on the next.
   */
  private catchUpHiddenTicks(): void {
    const now = performance.now();
    let tickMs = Math.max(this.hiddenTickMs, now - MAX_CATCH_UP_MS);
    while (tickMs + MAX_TICK_ELAPSED_MS <= now) {
      tickMs += MAX_TICK_ELAPSED_MS;
      this.tickSession(tickMs);
    }
    this.hiddenTickMs = tickMs;
  }

  private tickSession(timestamp: number): void {
    if (this.controller.connectionState === 'disconnected') {
      this.showPointed(undefined);
      this.pointedDue = true;
      return;
    }
    this.followPointer();
    this.session.runTick(timestamp);
  }

  private onFrame(timestamp: number): void {
    let partStart = performance.now();
    const lap = (): number => {
      const now = performance.now();
      const ms = now - partStart;
      partStart = now;
      return ms;
    };
    this.renderer?.info.reset();
    this.tickSession(timestamp);
    const session = lap();
    const delta = this.lastFrameMs === undefined ? 0 : (timestamp - this.lastFrameMs) / 1000;
    this.lastFrameMs = timestamp;
    if (this.scene !== undefined) this.settleDetail(this.scene, delta * 1000);
    // Before the world is on screen the card and the wordmark cover it, so the staged bubbles keep clear of them.
    const splashCovering = this.controller.inWorld ? [] : [this.overlays.presentedCard, this.wordmarkImage];
    const covering = [...this.hud.occluders, this.servicePanel.root, this.fallenNotice.root, this.questOfferPrompt.root, ...splashCovering]
      .filter((node) => node !== undefined)
      .map((node) => node.getBoundingClientRect());
    const canvasRect = this.canvas.getBoundingClientRect();
    // Read with the panels', so a frame lays the page out once.
    const bodyPage = this.hud.bodyPage.getBoundingClientRect();
    const carrierPanel = this.servicePanel.root.getBoundingClientRect();
    const hudPortraits = LIVE_PORTRAIT_SLOTS.map((slot) => {
      const rect = this.portraitPlaces[slot].getBoundingClientRect();
      const within = slot === 'body' ? bodyPage : slot === 'carrier' ? carrierPanel : undefined;
      return { slot, rect, shown: within === undefined ? rect : visiblePart(rect, within) };
    });
    const shownOf = (wanted: LivePortraitSlot): PageRect => hudPortraits.find(({ slot }) => slot === wanted)!.shown;
    this.hud.openHoles(shownOf('body'), shownOf('carrier'));
    const screenPortraits = this.overStage ? this.overlays[this.stageScreen ?? 'dreamers'].portraits : undefined;
    const portraitRects = screenPortraits === undefined ? hudPortraits : this.screenPortraits(screenPortraits, canvasRect);
    const stageRoom = this.stageRoom(canvasRect);
    const { scene: stillScene } = this;
    const still = stillScene === undefined || !this.hud.shown ? undefined : this.hud.nearby.stillDue(stillScene);
    const stillRect = still?.ring.getBoundingClientRect();
    this.fallVeil.follow(canvasRect, canvasRect.height / (2 * scaleForZoomFactor(this.session.zoom.factor)), portraitRects);
    this.hud.openLowHealthEdge(canvasRect, portraitRects);
    this.speechHoles.open(portraitRects, canvasRect);
    this.scene?.setScreenOccluders(screenOccluders(canvasRect, covering));
    const layout = lap();
    this.tickEmotePlaces();
    this.edgeCursor.draw();
    this.tickHUD(performance.now());
    this.followNearby(performance.now());
    this.hud.followStick(this.session.stickLocked);
    this.fallVeil.tick(performance.now());
    this.fallVeil.setNight(this.nightShare());
    this.fallenNotice.tick(performance.now());
    this.loadingCover.tick(performance.now());
    this.renderJoinWait(performance.now());
    this.questOfferPrompt.tick(performance.now());
    this.servicePanel.tick();
    const hud = lap();
    const dipOpacity = this.drawSplash(clamp(delta, 0, MAX_TICK_DELTA), stageRoom);
    if (dipOpacity !== this.shownDipOpacity) {
      this.shownDipOpacity = dipOpacity;
      this.splashDip.style.opacity = String(dipOpacity);
    }
    if (this.scene !== undefined) {
      this.scene.unseen = this.controller.loadingCovered || this.notices.standing || dipOpacity === 1;
      this.scene.tick(clamp(delta, 0, MAX_TICK_DELTA));
    }
    if (this.scene !== undefined) this.followListener(this.scene);
    this.followPlace(performance.now());
    // The player's body starts and ends dressing, and the models finish warming, with no frame from the server to
    // repaint for, as on a resume, so the cover and the HUD come and go in the frame that draws them.
    this.controller.settleLoadingCover(this.session.inFight);
    this.controller.settleJoin();
    if (timestamp - this.dreamerSavedMs >= DREAMER_SAVED_EVERY_MS) {
      this.dreamerSavedMs = timestamp;
      this.controller.rememberDreamer();
    }
    if (this.controller.loadingCovered !== this.loadingCover.shown || this.hud.shown !== this.hudShown) this.render();
    const scene = lap();
    if (this.scene !== undefined && this.renderer !== undefined) {
      this.scene.drawCaptures(this.renderer);
      this.renderer.render(this.scene.scene, this.scene.camera);
      const world = lap();
      const subjects: Partial<Record<PortraitSlot, string>> =
        screenPortraits === undefined
          ? {
              own: this.controller.selfId,
              target: this.session.target,
              targetOfTarget: this.session.targetThreat?.targetId,
              carrier: this.session.servicePanel?.id,
              body: this.controller.selfId,
              nearby: still?.entityId,
            }
          : Object.fromEntries(screenPortraits.map(({ slot, body }) => [slot, this.dreamerStage?.placedOf(body)]));
      for (const slot of PORTRAIT_SLOTS) this.scene.setPortraitSubject(slot, subjects[slot]);
      const ratio = this.renderer.getPixelRatio();
      const stillViewport = stillRect === undefined ? undefined : portraitViewport(stillRect, canvasRect, ratio);
      this.scene.drawPortraits(
        this.renderer,
        [
          ...portraitRects.flatMap(({ slot, rect, shown }) => {
            const viewport = portraitViewport(rect, canvasRect, ratio);
            const scissor = portraitViewport(shown, canvasRect, ratio);
            return viewport === undefined || scissor === undefined ? [] : [{ slot, viewport, scissor }];
          }),
          ...(stillViewport === undefined ? [] : [{ slot: 'nearby' as const, viewport: stillViewport, scissor: stillViewport }]),
        ],
        this.hud.bodyTurn(performance.now()),
      );
      // The canvas holds what was drawn on it only until this task ends.
      if (stillViewport !== undefined && !this.renderer.getContext().isContextLost())
        still?.keepStill(this.canvas, stillViewport, this.scene.holdsHeadUp(still.entityId));
      const portraits = lap();
      const placed = this.scene.placedBubbles();
      // Hidden while it holds no bubble, so a frame without one pays nothing for its mask.
      setHidden(this.bubbleCanvas, placed.bubbles.length === 0);
      if (placed.bubbles.length > 0) paintBubbles(this.bubbleContext, this.bubbleScratchContext, placed, this.bubbleCanvas);
      const self = this.controller.selfId === undefined ? undefined : this.controller.entities.get(this.controller.selfId);
      this.sensedMarkers.render(this.controller.inWorld ? this.scene.placedMarkers() : undefined, canvasRect, self?.position);
      const overlays = lap();
      this.recordFrame(this.renderer, delta * 1000, { session, layout, hud, scene, world, portraits, overlays });
    }
    // Deliberately not re-rendering the DOM here beyond what moves with time or the camera: the HUD's
    // clock, its seconds left on cooldowns and effects, and its tip, the open wheel's and Emotes
    // window's moves, the chat's fading, the fallen notice's countdown, the loading cover's word that
    // the world is still loading, and the sensed markers. The one full render here is the cover's and
    // the HUD's coming and going above. The controller's and the session's state hooks cover every
    // other path that changes what the rest shows.
  }

  /**
   * Draws what plays behind the pre-login screens this frame, and answers how dark it is: the Library
   * behind the screens that choose, make, and delete a dreamer, else the reel. This is the one place
   * that decides which, so the two never draw in one frame, and neither draws once a session is attached.
   */
  private drawSplash(delta: number, room: PageRect | undefined): number {
    const { splash, dreamerStage: stage } = this;
    if (splash === undefined || stage === undefined) return 0;
    const kind = this.attached ? undefined : this.stageScreen;
    if (kind !== undefined) {
      const screen: StageScreen = this.overlays[kind];
      splash.halt();
      stage.update(delta, {
        dreamers: this.controller.characters ?? [],
        chosen: screen.chosenBody,
        turnDegrees: screen.turnDegrees(performance.now()),
        viewport: this.viewportSize(),
        room,
      });
      return stage.dipOpacity;
    }
    if (stage.on && (!this.attached || this.controller.inWorld)) this.endStage();
    // A resume goes from the dark straight into the world. The reel is not staged meanwhile, since its models
    // would load ahead of the player's own.
    const { presentedOverlay, inWorld } = this.controller;
    if (!inWorld && presentedOverlay === undefined && splash.currentShotId === undefined && !stage.on) return 1;
    splash.update(delta);
    return stage.on ? stage.dipOpacity : splash.dipOpacity;
  }

  /** Gives the scene back to the reel, from its first shot. */
  private endStage(): void {
    this.dreamerStage?.leave();
    this.splash?.restart();
  }

  /** What the screen over the stage leaves free of the canvas, or `undefined` while none that leaves room shows. */
  private stageRoom(canvas: PageRect): PageRect | undefined {
    const screen = this.stageScreen;
    if (screen === undefined || this.controller.presentedOverlay?.kind === 'deleteCharacter') return undefined;
    const { left, top, width, height } = this.overlays[screen].room.getBoundingClientRect();
    return { left: left - canvas.left, top: top - canvas.top, width, height };
  }

  /** The portraits on a screen over the stage, each cut to what its part of the panel shows of it, with the veil and the panel's fill open over them. */
  private screenPortraits(portraits: readonly ScreenPortrait[], canvas: PageRect): PortraitPlace[] {
    const places = portraits.map(({ slot, place, within }) => {
      const rect = place.getBoundingClientRect();
      return { slot, rect, shown: visiblePart(rect, within.getBoundingClientRect()) };
    });
    const screen = this.stageScreen ?? 'dreamers';
    this.screenHoles.veil.open(places, canvas);
    this.screenHoles[screen].open(places, this.overlays[screen].panel.getBoundingClientRect());
    return places;
  }

  /**
   * Draws at the step of detail this device keeps up with. Only frames in the world are judged: the
   * reel's wide shots, each building its lands whole at the cut, say nothing about play. A reel shown after
   * a session still draws at the step play settled on.
   */
  private settleDetail(scene: WorldScene, intervalMs: number): void {
    const drawn = this.detail.step;
    this.detail.frame(intervalMs, this.controller.inWorld && !scene.changingSpace);
    if (this.detail.step === drawn) return;
    scene.setDetail(DETAIL_STEPS[this.detail.step]!);
    this.fallVeil.setFullDetail(this.detail.step === 0);
    this.sizeRenderer();
  }

  /**
   * Renders the open wheel and Emotes window again each frame. A move's cooldown runs out and its
   * seconds count down with no frame from the server, and a target's fall repaints nothing.
   */
  private tickEmotePlaces(): void {
    const wheelOpen = this.emoteWheel.isOpen;
    const windowOpen = this.hud.isWindowOpen('emotes');
    if (!wheelOpen && !windowOpen) return;
    const places = this.emotePlaces();
    if (wheelOpen) this.emoteWheel.render(places);
    if (windowOpen) this.hud.renderEmotes(places);
  }

  /** Keeps what the frame cost and what it drew, skipping the first frame, which has no interval to time. */
  private recordFrame(renderer: THREE.WebGLRenderer, intervalMs: number, parts: Record<FramePart, number>): void {
    if (intervalMs === 0) return;
    const { width, height } = renderer.domElement;
    this.frameStats.record({
      intervalMs,
      parts,
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      programs: renderer.info.programs?.length ?? 0,
      canvas: { width, height, pixelRatio: renderer.getPixelRatio() },
      detailStep: this.detail.step,
    });
  }

  /**
   * Every overlay change goes through the controller's setter, whose `onOverlayChanged` hook lets
   * go of a held press and repaints, so a controller-initiated overlay gets exactly what a
   * DOM-initiated one does.
   */
  private present(overlay: OverlayKind | undefined): void {
    this.controller.presentedOverlay = overlay;
  }

  private framed(entityId: string | undefined): FramedEntity | undefined {
    const entity = entityId === undefined ? undefined : this.controller.entities.get(entityId);
    if (entity === undefined) return undefined;
    const threat = this.session.targetThreat;
    const cast = this.session.castOf(entity.id);
    return {
      entity,
      health: this.session.healthShareOf(entity),
      effects: this.session.effectsOf(entity.id),
      channel: this.session.channelOf(entity.id),
      raise: this.session.raiseOf(entity.id),
      threat,
      cast: cast === undefined ? undefined : { kind: cast.kind, startedAtMs: cast.endsAtMs - cast.totalSeconds * 1000, endsAtMs: cast.endsAtMs },
      targetOfTarget: this.targetOfTarget(threat?.targetId),
    };
  }

  /** Whom the target is after, while they stand in view. */
  private targetOfTarget(entityId: string | undefined): FramedTargetOfTarget | undefined {
    const entity = entityId === undefined ? undefined : this.controller.entities.get(entityId);
    return entity === undefined ? undefined : { entity, health: this.session.healthShareOf(entity) };
  }

  /** How far night has fallen where the player stands, 0 to 1. Rooms under a roof keep their light at every hour. */
  private nightShare(): number {
    return this.controller.world?.underSky === true ? this.nightOutdoors() : 0;
  }

  /** How far night has fallen outdoors, 0 to 1, wherever the player stands. */
  private nightOutdoors(): number {
    const worldSeconds = this.controller.worldSecondsNow();
    return worldSeconds === undefined ? 0 : turnShares(hourOfDay(worldSeconds)).night;
  }

  /** Follows where the player stands before the HUD says anything, so a name held back is never said once they have left its place. */
  private tickHUD(nowMs: number): void {
    const { inWorld, loadingCovered, world } = this.controller;
    // Behind the loading cover they are nowhere yet, since a name said there would go unseen.
    const sector = loadingCovered ? undefined : world?.predictedSector;
    if (!inWorld) this.placeBand.forget();
    else {
      const place = sector === undefined ? undefined : { sector, room: world?.spaceId !== OUTDOOR_SPACE_ID };
      this.placeBand.follow(place, this.hud.isWindowOpen('map'), nowMs);
    }
    this.hud.tick(nowMs, this.clock(), this.mapState(), loadingCovered);
  }

  /** What the maps show, or `undefined` while the player is placed nowhere, as from a door until their body arrives in the space behind it. */
  private mapState(): MapState | undefined {
    const { world, entities, selfId, selfPeople } = this.controller;
    const self = selfId === undefined ? undefined : entities.get(selfId);
    if (world === undefined || self === undefined) return undefined;
    const { seenGround, quests, progression, sensed, loot, hunters } = this.session;
    return {
      spaceId: world.spaceId,
      seen: seenGround,
      quests,
      role: progression.role,
      people: selfPeople,
      entities,
      sensed,
      loot,
      hunters,
      self: { at: self.position, facing: self.facing },
      night: this.nightOutdoors(),
    };
  }

  /** Hands the HUD the other dreamers as they stand round the player, once the player stands somewhere. */
  private followNearby(nowMs: number): void {
    const { entities, selfId, world } = this.controller;
    const self = selfId === undefined ? undefined : entities.get(selfId);
    if (self === undefined || world?.predictedSector === undefined) return;
    const dreamers = new Map<string, Point>();
    for (const [id, { kind, position }] of entities) if (kind === 'peer') dreamers.set(id, position);
    const framed: NearbyView['framed'] = (entityId) => {
      const entity = entities.get(entityId)!;
      return { entity, health: this.session.healthShareOf(entity), effects: this.session.effectsOf(entityId) };
    };
    this.hud.followNearby({ from: self.position, sector: world.predictedSector, spaceId: world.spaceId, dreamers, framed, target: this.session.target }, nowMs);
  }

  /** The world's time now, and the place the player stands in, for the HUD's clock. */
  private clock(): HUDClock {
    const sector = this.controller.world?.predictedSector;
    return { worldSeconds: this.controller.worldSecondsNow(), place: sector === undefined ? undefined : placeName(sector) };
  }

  /**
   * Whether the world has the keyboard, which the belt's keys and the emote keys need. It does not
   * under an overlay or the loading cover (`gateIsOpen`), or while the chat field has focus, where
   * those keys are typed. Nor does it behind a blocking notice, such as the turn-sideways card, or
   * while the models load under the loading notice, since a resumed player may already be placed then.
   */
  private get worldHasKeys(): boolean {
    return this.scene?.warming !== true && !this.notices.standing && this.session.predictor.gateIsOpen() && !this.controller.isChatInputFocused;
  }

  /**
   * Opens the emotes round the cursor, or round the player's body as it is drawn while no pointer has
   * been seen, their facing held as it is until the wheel closes.
   */
  private openEmoteWheel(): void {
    const selfId = this.controller.selfId;
    const body = selfId === undefined ? undefined : this.pagePointOf(selfId);
    if (body === undefined || this.emoteWheel.isOpen) return;
    this.session.holdFacing(true);
    this.emoteWheel.open(this.lastPointer ?? body, this.emotePlaces());
  }

  /** What the wheel and the Emotes window offer now: the emotes for how the player's own body stands, then the moves on the dreamer they target. */
  private emotePlaces(): EmotePlace[] {
    const target = this.session.target === undefined ? undefined : this.controller.entities.get(this.session.target);
    const states = this.session.moveStates();
    return emoteChoices(this.session.ownPosture, this.session.attacking, {
      targetName: target?.kind === 'peer' ? target.name : undefined,
      holding: this.session.holding,
      following: this.session.followsLeader,
      state: (kind) => states[kind],
      follow: states.follow,
      nowMs: performance.now(),
    });
  }

  /**
   * Closes the wheel, doing the emote it points at when `choose` says so. The facing is let go only
   * after the emote is asked for, so the report it sends carries the facing held.
   */
  private closeEmoteWheel(choose: boolean): void {
    if (!this.emoteWheel.isOpen) return;
    const choice = this.emoteWheel.close();
    if (choose && choice !== undefined) this.chooseEmote(choice);
    this.session.holdFacing(false);
  }

  /**
   * Does what a choice on the wheel or in a finger's Emotes window names. Every choice but Sheathe,
   * Draw, and Stop following takes over the player's movement, Follow for itself. Stop following is
   * itself the follower's input. While the stick is held, no choice that would take it does anything.
   */
  private chooseEmote(choice: EmoteChoice): void {
    if (choice === 'sheathe' || choice === 'draw') {
      this.session.toggleSheathe();
      return;
    }
    if (choice === 'stopFollowing') {
      this.session.stopFollowing();
      return;
    }
    if (!this.session.takeMovement(choice === 'follow' ? 'follow' : 'press')) return;
    if (choice === 'stand') this.session.standUp();
    else if (choice === 'follow') this.session.startFollow();
    else if (isMoveKind(choice)) this.session.moveOn(choice);
    else if (choice === 'letGo') this.session.releaseHold();
    else this.session.emote(choice);
  }

  /** Keys 2 to 6 use the abilities on the places of the bar, slots 2 to 6, or put the ability picked up in the book there. */
  private useAbilityOnKey(code: string): void {
    const key = /^Digit([2-6])$/.exec(code)?.[1];
    if (key === undefined || this.hud.placePicked(Number(key) - 2)) return;
    const abilityId = this.session.bar[Number(key) - 2];
    if (abilityId !== undefined) this.useAbility(abilityId);
  }

  /** Slot 1's button or the 1 key, which take over the player's movement first, unless the stick walks them. */
  private toggleEngage(): void {
    this.session.takeMovementToAct();
    this.session.toggleEngage();
  }

  /** An ability's slot or key, which take over the player's movement first, unless the stick walks them. */
  private useAbility(abilityId: AbilityId): void {
    this.session.takeMovementToAct();
    this.session.useAbility(abilityId);
  }

  /** G or the pickup orb, which take over the player's movement for the pickup queue first. A held stick keeps it, and the session then picks up only what lies in reach. */
  private queuePickup(): void {
    this.session.takeMovement('pickup');
    this.session.queuePickup();
  }

  /**
   * Pushes controller and session state into the DOM. Cheap enough to run per frame. A call made
   * while a pass runs, by a window it opens or closes or by a panel it closes, runs one pass more
   * once that pass ends.
   */
  render(): void {
    if (this.rendering) {
      this.renderAgain = true;
      return;
    }
    this.rendering = true;
    try {
      do {
        this.renderAgain = false;
        this.renderPass();
      } while (this.renderAgain);
    } finally {
      this.rendering = false;
    }
  }

  /**
   * A window opening where it does not fit beside a carrier's panel ends that panel, as the two take
   * turns, but for the Character window where the panel pairs with the bag (`BAG_SERVICES`), which stands in
   * for the panel while that stays open. The big map and a finger's Talents cover the stick, whose walk ends with a thumb on
   * it or without, since nothing on the screen could stop it then.
   */
  private windowOpened(id: HUDWindowId): void {
    if (id === 'map' || id === 'talents') this.endStick();
    const carrier = this.session.servicePanel;
    if (carrier !== undefined && !this.hud.fitsBeside(id, carrier) && !(id === 'character' && pairsWithBag(carrier))) {
      this.session.closeServicePanel();
    }
    this.render();
  }

  /** Opens the Character window on its bag, which a trader buys from and the chest takes from, `byPlayer` when the player asked for it. */
  private openBag(byPlayer = false): void {
    this.hud.openWindow('character', byPlayer);
    this.hud.showCharacterTab('items');
  }

  /** The player closing a carrier's panel. Reports whether one was open. */
  private closeCarrierPanel(): boolean {
    if (this.session.servicePanel === undefined) return false;
    this.session.closeServicePanel(true);
    return true;
  }

  /** Whether nothing stands over the world, neither an overlay nor a blocking notice such as the turn-sideways card. */
  private get nothingOverWorld(): boolean {
    return this.controller.presentedOverlay === undefined && !this.notices.standing;
  }

  /**
   * Whether the HUD shows: once the player stands in the world, but not while the models load under
   * the loading notice. A resume may already have placed the player by then, and a hidden HUD takes
   * no key behind the notice.
   */
  private get hudShown(): boolean {
    return this.controller.inWorld && this.scene?.warming !== true;
  }

  /**
   * Each frame shows, while a join waits for its models, that the world is loading: on Your Dreamers, or
   * under the wordmark for a resume.
   */
  private renderJoinWait(nowMs: number): void {
    const { awaitingModels, presentedOverlay } = this.controller;
    this.overlays.dreamers.renderLoading(awaitingModels && presentedOverlay !== undefined, nowMs);
    this.resumeLoading.render(awaitingModels && presentedOverlay === undefined, nowMs);
  }

  private renderPass(): void {
    const overlay = this.controller.presentedOverlay;
    this.overlays.present(overlay);
    this.overlays.renderCharacters(this.controller.characters, this.controller.awaitingCharacterAnswer);
    // Everything pre-login gives way in the frame the player's own body first appears, not at
    // `enterSpace`, which comes a little before it and on every later join as well.
    const inWorld = this.controller.inWorld;
    setHidden(this.splashVeil, inWorld);
    setHidden(this.splashDip, inWorld);
    setHidden(this.splashWordmark, inWorld);
    this.container.classList.toggle('somnio-prelogin', !inWorld);
    this.container.classList.toggle('somnio-stage', this.overStage);
    this.hud.setShown(this.hudShown);
    const covered = this.controller.loadingCovered;
    // The world first opens as its cover lowers, or at once with no cover, and nothing of it sounds before.
    // While a cover stands or a join waits, no effect is loaded beside the models waited for.
    const opening = !this.soundLive;
    this.followSessionSound(inWorld && (!covered || !opening));
    this.sound.clips?.holdPrewarm(covered || this.controller.awaitingModels);
    // A press held as the cover rises lets go, so it does not steer on once the cover lowers.
    if (covered && !this.loadingCover.shown) {
      this.forgetDownPointers();
      this.session.letGo();
    }
    this.loadingCover.render(covered, performance.now(), this.nothingOverWorld, opening);
    // The wheel follows how the player's own body stands and what they target, and closes, choosing nothing, once the world loses the keyboard.
    const emotePlaces = this.emotePlaces();
    if (this.worldHasKeys) this.emoteWheel.render(emotePlaces);
    else this.closeEmoteWheel(false);
    this.overlays.setLogOutOtherBrowsersShown(inWorld && this.controller.offersLogOutOtherBrowsers);
    // The last failure says why on the login card, and a silent resume's retry under the wordmark.
    const sessionStatus = this.controller.sessionStatus;
    const status = inWorld || sessionStatus === undefined ? undefined : renderChatLine(sessionStatus, catalogTables, currentLocale());
    this.overlays.showLoginStatus(overlay?.kind === 'login' ? status : undefined);
    this.wordmarkStatus.textContent = overlay === undefined ? (status ?? '') : '';
    const selfId = this.controller.selfId;
    const self = selfId === undefined ? undefined : this.controller.entities.get(selfId);
    const target = this.session.target === undefined ? undefined : this.controller.entities.get(this.session.target);
    // The player's own body is missing from each `enterSpace` until its `entity` arrives.
    const ownPoolShare = poolShare(this.session.energy.healthCurrent, this.session.energy.healthMax);
    this.hud.renderPools(this.session.energy, self === undefined ? ownPoolShare : this.session.healthShareOf(self));
    this.scene?.setOwnLevel(this.session.progression.level);
    this.scene?.showTargetHealth(target === undefined ? undefined : this.session.healthShareOf(target));
    const near = [...this.session.nearbyHealth.keys()].flatMap((id) => this.controller.entities.get(id) ?? []);
    this.scene?.showNearbyHealth(new Map(near.map((entity) => [entity.id, this.session.healthShareOf(entity)])));
    this.hud.renderWalk(this.session.walking);
    this.hud.renderGazeLock(!this.session.facingFree);
    this.hud.renderSlotOne(this.session.engaged, this.session.engageAction(), target?.condition === 'fallen', this.session.attackRefusal());
    this.hud.renderAbilities(this.session.abilitySlots());
    this.hud.renderProgression(this.session.progression);
    this.hud.renderSelf({
      name: this.controller.selfDisplayName,
      people: this.controller.selfPeople,
      role: this.session.progression.role,
      spec: this.session.progression.spec,
      level: this.session.progression.level,
      condition: self?.condition ?? 'hale',
      targeted: selfId !== undefined && this.session.target === selfId,
      effects: this.session.effectsOf(selfId),
      channel: this.session.channelOf(selfId),
      raise: this.session.raiseOf(selfId),
      heldBy: this.session.holderOf(selfId),
    });
    this.hud.renderShade(this.session.shade);
    this.hud.renderLowHealth(this.session.energy.healthMax > 0 ? ownPoolShare : undefined, this.session.fallen);
    // Once a panel that pairs with the bag has been open a pass, a Character window open where it cannot stand beside the
    // panel can only have been brought in for it, since the panel showing closes it there.
    const carrier = this.session.servicePanel;
    const pairedId = pairsWithBag(carrier) ? carrier?.id : undefined;
    const pairedBefore = pairedId !== undefined && pairedId === this.lastPairedId;
    const beside = carrier !== undefined && this.hud.fitsBeside('character', carrier);
    const steppedAside = pairedBefore && this.hud.isWindowOpen('character') && !beside;
    this.servicePanel.render(carrier, {
      progression: this.session.progression,
      people: this.controller.selfPeople,
      dreamerName: this.controller.selfDisplayName,
      quests: this.session.quests,
      inventory: this.session.inventory,
      tradeLocked: this.session.tradeLocked(),
      buyBack: this.session.buyBackItems,
      beside,
      steppedAside,
      inFight: this.session.inFight,
      goods: this.session.goods,
      chest: this.session.chest,
    });
    this.hud.setCarrierPanelOpen(steppedAside ? undefined : carrier);
    // With room for both, such a panel stands the Character window beside it: as it opens, and as
    // the window widens again with it closed.
    const widened = beside && !this.lastBeside && !this.hud.isWindowOpen('character');
    if (pairedId !== undefined && beside && (!pairedBefore || widened)) this.openBag();
    // The panel closed, by walking off, a door, or another window, while the Character window stood in for it.
    if (pairedId === undefined && this.lastSteppedAside && this.hud.isWindowOpen('character')) this.hud.closeWindow('character');
    this.lastSteppedAside = steppedAside;
    this.lastPairedId = pairedId;
    this.lastBeside = beside;
    // The fallen notice takes the target frame's place while the player lies fallen.
    const framing = inWorld && !this.session.fallen;
    this.hud.renderTarget(framing ? this.framed(this.session.target) : undefined, this.session.gazeLocked, this.session.progression.level);
    this.hud.renderFallen(this.session.fallen);
    this.fallenNotice.render({ fallen: this.session.fallen, raise: this.session.raiseOf(selfId) }, performance.now());
    this.fallVeil.render({ space: this.controller.world, fallen: self === undefined ? undefined : this.session.fallen }, performance.now());
    this.questOfferPrompt.render(
      inWorld ? this.session.questOffer() : undefined,
      this.session.quests,
      this.session.progression.level,
      this.session.progression.role,
      this.controller.selfDisplayName,
      performance.now(),
    );
    this.hud.renderChat(this.controller.chatHistory);
    this.hud.renderPlayers(this.controller.players, { own: this.controller.selfDisplayName, target: target?.name });
    this.hud.renderCharacter(this.session.inventory, this.session.progression, this.controller.selfPeople, {
      carrier: carrier?.service === 'shopkeeper' ? 'shop' : carrier?.service === 'chest' ? 'chest' : undefined,
      chest: carrier?.service === 'chest' && typeof this.session.chest === 'object' ? this.session.chest : undefined,
      inFight: this.session.inFight,
      fallen: this.session.fallen,
      underSky: this.controller.world?.underSky,
    });
    this.hud.renderTalents({
      progression: this.session.progression,
      bonuses: this.session.setBonuses,
      inFight: this.session.inFight,
      unplaced: this.session.unplacedAbility,
    });
    this.hud.renderQuests(this.session.quests, this.session.progression.level, this.session.progression.role);
    this.hud.renderEmotes(emotePlaces);
    this.tickHUD(performance.now());
  }
}
